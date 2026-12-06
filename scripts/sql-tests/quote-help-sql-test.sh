#!/usr/bin/env bash
# 見積のヘルプの表（docs/sql/quote-help.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/quote-help-sql-test.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
DB="quotehelp_test_$$"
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
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.jwt() to anon, authenticated;
grant execute on function public.is_team_member() to anon, authenticated;
insert into public.allowed_emails values ('a@example.com','member'), ('b@example.com','member'), ('c@example.com','member');
alter default privileges in schema public grant all on tables to anon, authenticated;
SQL

for i in 1 2; do $PSQL -f "$ROOT/docs/sql/quote-help.sql" >/dev/null; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"

as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | tail -1; }
asx() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | grep -m1 '^ERROR' || true; }
asx() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | grep -m1 '^ERROR' || true; }
okq() { if grep -q 'ERROR'; then echo "ERR"; else echo "OK"; fi; }
err() { sed -E 's/^ERROR:  (permission denied|new row violates row-level security policy|duplicate key value|not allowed|requester cannot take own request|help request is closed|login required).*/\1/'; }

check "発信できる・発信した人はサーバーが決める" "a@example.com|open|" "$(as authenticated a@example.com "insert into public.quote_help (preset_id,note,requester,status,helper) values ('p1','  通関の書類を見てほしい  ','b@example.com','done','b@example.com') returning requester||'|'||status||'|'||coalesce(helper,'')")"
check "ひと言の前後の空白は外す" "通関の書類を見てほしい" "$(as authenticated a@example.com "select note from public.quote_help where preset_id='p1'")"
check "同じ案件に 2 件目は出せない" "duplicate key value" "$(as authenticated b@example.com "insert into public.quote_help (preset_id) values ('p1')" | err)"
check "別の案件なら出せる" "OK" "$(as authenticated b@example.com "insert into public.quote_help (preset_id) values ('p2')" | okq)"
check "ほかのメンバーも読める" "2" "$(as authenticated c@example.com "select count(*) from public.quote_help")"
check "発信した本人は自分のヘルプを手伝えない" "requester cannot take own request" "$(asx authenticated a@example.com "update public.quote_help set status='taken' where preset_id='p1'" | err)"
check "ほかの人は名乗り出られる（手伝う人は本人）" "taken|b@example.com" "$(as authenticated b@example.com "update public.quote_help set status='taken', helper='c@example.com' where preset_id='p1' returning status||'|'||helper")"
check "ほかの人は横取りできない" "not allowed" "$(asx authenticated c@example.com "update public.quote_help set status='taken' where preset_id='p1'" | err)"
check "手伝う人以外は解決にできない" "not allowed" "$(asx authenticated b@example.com "update public.quote_help set status='done' where preset_id='p1'" | err)"
check "手伝う人は手伝いをやめられる" "open|" "$(as authenticated b@example.com "update public.quote_help set status='open' where preset_id='p1' returning status||'|'||coalesce(helper,'')")"
check "もう一度名乗り出る" "taken" "$(as authenticated c@example.com "update public.quote_help set status='taken' where preset_id='p1' returning status")"
check "発信した人はひと言を直せる（手伝う人は残る）" "急ぎ|c@example.com" "$(as authenticated a@example.com "update public.quote_help set note='急ぎ' where preset_id='p1' returning note||'|'||helper")"
check "発信した人が解決にする" "done|c@example.com|true" "$(as authenticated a@example.com "update public.quote_help set status='done' where preset_id='p1' returning status||'|'||helper||'|'||(closed_at is not null)")"
check "閉じたヘルプは変えられない" "help request is closed" "$(asx authenticated a@example.com "update public.quote_help set status='open' where preset_id='p1'" | err)"
check "解決のあとは同じ案件に新しく出せる" "OK" "$(as authenticated a@example.com "insert into public.quote_help (preset_id) values ('p1')" | okq)"
check "発信した人は取り下げられる" "cancelled" "$(as authenticated b@example.com "update public.quote_help set status='cancelled' where preset_id='p2' returning status")"
check "消せない" "permission denied" "$(as authenticated a@example.com "delete from public.quote_help" | err)"
check "メンバーでない人は 0 件" "0" "$(as authenticated mallory@example.com "select count(*) from public.quote_help")"
check "メンバーでない人は発信できない" "new row violates row-level security policy" "$(as authenticated mallory@example.com "insert into public.quote_help (preset_id) values ('p9')" | err)"
check "未ログイン(anon)は読めない" "permission denied" "$(as anon a@example.com "select count(*) from public.quote_help" | err)"
check "長すぎるひと言は拒否" "ERR" "$(as authenticated c@example.com "insert into public.quote_help (preset_id,note) values ('p3', repeat('a',301))" | okq)"

echo "$PASS 項目 OK / $FAIL 件 NG"; [ "$FAIL" = 0 ]
