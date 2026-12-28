#!/usr/bin/env bash
# メンションの表（docs/sql/team-mentions.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/team-mentions-sql-test.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
DB="mentions_test_$$"
createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
export PGDATABASE="$DB"
TMPE="$(mktemp)"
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
insert into public.allowed_emails values ('a@example.com','member'), ('b@example.com','member'), ('c@example.com','viewer');
alter default privileges in schema public grant all on tables to anon, authenticated;
SQL

for i in 1 2; do $PSQL -f "$ROOT/docs/sql/team-mentions.sql" >/dev/null 2>"$TMPE" || { cat "$TMPE"; exit 1; }; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"

as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | grep -v "^CONTEXT\|^LINE\|^ *\^" | tail -1; }
okq() { if grep -q 'ERROR'; then echo "ERR"; else echo "OK"; fi; }
err() { sed -E 's/^ERROR:  (permission denied|new row violates row-level security policy|not a team member|cannot mention yourself|login required).*/\1/'; }

check "メンションを入れられる（返り値なし＝画面と同じ）" "OK" "$(as authenticated a@example.com "insert into public.team_mentions (to_email,from_email,src,target,label,snippet) values ('B@Example.com','c@example.com','chat','q:1','案件1','@B さん 見てください')" | okq)"
check "書いた人はサーバーが決める・相手は小文字にそろえる" "a@example.com|b@example.com" "$(as authenticated b@example.com "select from_email||'|'||to_email from public.team_mentions where target='q:1'")"
as authenticated a@example.com "insert into public.team_mentions (to_email,src,target,seen_at) values ('b@example.com','comment','p1',now())" >/dev/null
check "見た日時は入れられない（いつも未読で入る）" "t" "$(as authenticated b@example.com "select seen_at is null from public.team_mentions where target='p1'")"
check "書いた人は返り値を読めない（ほかの人あてを読めない）" "new row violates row-level security policy" "$(as authenticated a@example.com "insert into public.team_mentions (to_email,src,target) values ('b@example.com','chat','q:2') returning id" | err)"
check "自分あては入れられない" "cannot mention yourself" "$(as authenticated a@example.com "insert into public.team_mentions (to_email,src,target) values ('a@example.com','chat','q:1')" | err)"
check "名簿にいない人あては入れられない" "not a team member" "$(as authenticated a@example.com "insert into public.team_mentions (to_email,src,target) values ('x@example.com','chat','q:1')" | err)"
check "メンバーでない人は入れられない" "new row violates row-level security policy" "$(as authenticated mallory@example.com "insert into public.team_mentions (to_email,src,target) values ('b@example.com','chat','q:1')" | err)"
check "anon は入れられない" "permission denied" "$(as anon a@example.com "insert into public.team_mentions (to_email,src,target) values ('b@example.com','chat','q:1')" | err)"
check "種類は chat／comment だけ" "ERR" "$(as authenticated a@example.com "insert into public.team_mentions (to_email,src,target) values ('b@example.com','mail','q:1')" | okq)"
check "相手は自分あてを読める" "2" "$(as authenticated b@example.com "select count(*) from public.team_mentions")"
check "書いた人もほかの人あては読めない" "0" "$(as authenticated a@example.com "select count(*) from public.team_mentions")"
check "ほかのメンバーは読めない" "0" "$(as authenticated c@example.com "select count(*) from public.team_mentions")"
check "相手は「見た」にできる" "2" "$(as authenticated b@example.com "with u as (update public.team_mentions set seen_at=now() returning 1) select count(*) from u")"
check "「見た」以外の列は変わらない" "案件1|a@example.com" "$(as authenticated b@example.com "update public.team_mentions set label='書き換え', from_email='z@example.com' where target='q:1' returning label||'|'||from_email")"
check "ほかの人は「見た」にできない（0 件）" "0" "$(as authenticated a@example.com "with u as (update public.team_mentions set seen_at=null returning 1) select count(*) from u")"
check "ほかの人は消せない（0 件）" "0" "$(as authenticated a@example.com "with d as (delete from public.team_mentions returning 1) select count(*) from d")"
check "相手は自分あてを消せる" "1" "$(as authenticated b@example.com "with d as (delete from public.team_mentions where target='p1' returning 1) select count(*) from d")"
$PSQL -c "alter table public.team_mentions disable trigger trg_team_mentions_upd; update public.team_mentions set created_at = now() - interval '100 days'; alter table public.team_mentions enable trigger trg_team_mentions_upd" >/dev/null
check "90 日より古いものは掃除で消える" "1" "$($PSQL -At -c "select public.team_mentions_purge()")"
check "画面からは掃除を呼べない" "permission denied" "$(as authenticated a@example.com "select public.team_mentions_purge()" | err)"

echo "PASS $PASS / FAIL $FAIL"
[ "$FAIL" = 0 ]
