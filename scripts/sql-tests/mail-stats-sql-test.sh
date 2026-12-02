#!/usr/bin/env bash
# 📨 メールの統計（docs/sql/mail-stats.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って実際に流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/mail-stats-sql-test.sh
#   ※ 本物の Supabase ではない。RLS・権限・形の確認・冪等の論理を確かめるもの。メールは架空。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
DB="mailstats_test_$$"
createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
export PGDATABASE="$DB"
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); }
ng()  { FAIL=$((FAIL+1)); echo "✗ NG: $1"; }
check() { if [ "$2" = "$3" ]; then ok; else ng "$1（期待=$2 実際=$3）"; fi; }

$PSQL <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $f$ select nullif(current_setting('request.jwt.claims', true),'')::jsonb $f$;
create table public.allowed_emails (email text primary key, role text);
create function public.is_team_member() returns boolean language sql security definer stable as
  $f$ select exists (select 1 from public.allowed_emails where email = lower(coalesce(auth.jwt() ->> 'email',''))) $f$;
create function public.get_my_role() returns text language sql security definer stable as
  $f$ select role from public.allowed_emails where email = lower(coalesce(auth.jwt() ->> 'email','')) $f$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.jwt() to anon, authenticated;
grant execute on function public.is_team_member(), public.get_my_role() to anon, authenticated;
insert into public.allowed_emails values ('admin@example.com','admin'), ('member@example.com','member'), ('viewer@example.com','viewer');
alter default privileges in schema public grant all on tables to anon, authenticated;
SQL

for i in 1 2; do $PSQL -f "$ROOT/docs/sql/mail-stats.sql" >/dev/null; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"
as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | tail -1; }
err() { sed -E 's/^ERROR:  (permission denied|new row violates row-level security).*/\1/'; }
H1=$(printf 'a%.0s' {1..64}); H2=$(printf 'b%.0s' {1..64}); H3=$(printf 'c%.0s' {1..64}); CV=$(printf '1%.0s' {1..64})
NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ)
item() { echo "{\"m\":\"$1\",\"c\":\"$CV\",\"b\":\"営業部\",\"t\":\"$NOW\",\"d\":\"$2\",\"s\":\"$3\",\"n\":1,\"k\":[\"exp2611234-00\"],\"g\":$4}"; }

R=$(as authenticated Member@Example.com "select public.mail_log_import('[$(item $H1 in agent.example.com '["見積"]'),$(item $H2 out shipper.example.co.jp '[]')]'::jsonb)")
check "取り込み：2 件追加" "true|2|0|0" "$(echo "$R" | $PSQL -At -c "select (x->>'ok')||'|'||(x->>'added')||'|'||(x->>'updated')||'|'||(x->>'skipped') from (select '$R'::jsonb x) s")"
check "取り込んだ人は本人（小文字）・番号は大文字にそろう" "member@example.com|{EXP2611234-00}" "$($PSQL -At -c "select imported_by||'|'||keys::text from public.mail_log where msg_hash='$H1'")"
R=$(as authenticated member@example.com "select public.mail_log_import('[$(item $H1 in agent.example.com '["トラブル"]')]'::jsonb)")
check "同じメールはまとめる（分類は新しい方）" "0|1|{トラブル}|2" "$(echo "$R" | $PSQL -At -c "select (x->>'added')||'|'||(x->>'updated') from (select '$R'::jsonb x) s")|$($PSQL -At -c "select categories::text from public.mail_log where msg_hash='$H1'")|$($PSQL -At -c "select count(*) from public.mail_log")"
check "メールアドレスの入った相手は入れない" "1" "$(as authenticated member@example.com "select public.mail_log_import('[$(item $H3 in 'jim@agent.example.com' '[]')]'::jsonb)->>'skipped'")"
check "空白の入った番号（件名の文など）は入れない" "1" "$(as authenticated member@example.com "select public.mail_log_import('[{\"m\":\"$H3\",\"b\":\"営業部\",\"t\":\"$NOW\",\"d\":\"in\",\"s\":\"a.jp\",\"k\":[\"RE: hello world\"]}]'::jsonb)->>'skipped'")"
check "@ の入った分類は入れない" "1" "$(as authenticated member@example.com "select public.mail_log_import('[{\"m\":\"$H3\",\"b\":\"営業部\",\"t\":\"$NOW\",\"d\":\"in\",\"s\":\"a.jp\",\"g\":[\"x@y.com\"]}]'::jsonb)->>'skipped'")"
check "ハッシュでない ID は入れない" "1" "$(as authenticated member@example.com "select public.mail_log_import('[{\"m\":\"<abc@mail.example.com>\",\"b\":\"営業部\",\"t\":\"$NOW\",\"d\":\"in\"}]'::jsonb)->>'skipped'")"
check "受信／送信以外は入れない" "1" "$(as authenticated member@example.com "select public.mail_log_import('[{\"m\":\"$H3\",\"b\":\"営業部\",\"t\":\"$NOW\",\"d\":\"x\"}]'::jsonb)->>'skipped'")"
check "未来の日時は入れない" "1" "$(as authenticated member@example.com "select public.mail_log_import('[{\"m\":\"$H3\",\"b\":\"営業部\",\"t\":\"2099-01-01T00:00:00Z\",\"d\":\"in\"}]'::jsonb)->>'skipped'")"
check "形の合わない行があっても、ほかの行は入る（社内は internal）" "1|1|1" "$(as authenticated member@example.com "select public.mail_log_import('[{\"m\":\"bad\",\"b\":\"営業部\",\"t\":\"$NOW\",\"d\":\"in\"},$(item $H3 in internal '[]')]'::jsonb)->>'skipped'")|$($PSQL -At -c "select count(*) from public.mail_log where msg_hash='$H3'")|$($PSQL -At -c "select count(*) from public.mail_log where sender_domain='internal'")"
check "閲覧のみの人は取り込めない" "viewer" "$(as authenticated viewer@example.com "select public.mail_log_import('[]'::jsonb)->>'error'")"
check "メンバーでない人は取り込めない" "member" "$(as authenticated mallory@example.com "select public.mail_log_import('[]'::jsonb)->>'error'")"
check "未ログインは呼べない" "permission denied" "$(as anon x "select public.mail_log_import('[]'::jsonb)" | err)"
check "1 回 1000 件まで" "too_many" "$(as authenticated member@example.com "select public.mail_log_import((select jsonb_agg('{}'::jsonb) from generate_series(1,1001)))->>'error'")"
check "表へ直接は書けない" "permission denied" "$(as authenticated member@example.com "insert into public.mail_log (msg_hash,mailbox,received_at,direction) values ('$(printf 'd%.0s' {1..64})','x',now(),'in')" | err)"
check "直接は書き換えられない" "permission denied" "$(as authenticated member@example.com "update public.mail_log set sender_domain='x.jp'" | err)"
check "メンバーは読める" "3" "$(as authenticated member@example.com "select count(*) from public.mail_log")"
check "メンバーでない人は読めない" "0" "$(as authenticated mallory@example.com "select count(*) from public.mail_log")"
check "未ログインは読めない" "permission denied" "$(as anon x "select count(*) from public.mail_log" | err)"
check "消すのは管理者だけ（メンバーは不可）" "admin|3" "$(as authenticated member@example.com "select public.mail_log_delete('営業部')->>'error'")|$($PSQL -At -c "select count(*) from public.mail_log")"
check "管理者は取り込み先ごとに消せる" "3|0" "$(as authenticated admin@example.com "select public.mail_log_delete('営業部')->>'deleted'")|$($PSQL -At -c "select count(*) from public.mail_log")"

echo "$PASS 項目 OK / $FAIL 件 NG"; [ "$FAIL" = 0 ]
