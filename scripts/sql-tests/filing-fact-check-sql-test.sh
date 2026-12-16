#!/usr/bin/env bash
# ファイリングルールの AI ファクトチェックの結果（docs/sql/filing-fact-check.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って実際に流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/filing-fact-check-sql-test.sh
#   ※ 本物の Supabase ではない。RLS・権限・冪等の論理を確かめるもの。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
DB="factcheck_test_$$"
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
insert into public.allowed_emails values ('admin@example.com','admin'), ('member@example.com','member'), ('b@example.com','member');
alter default privileges in schema public grant all on tables to anon, authenticated;
do $$ begin if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if; end $$;
grant usage on schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
SQL

for i in 1 2; do $PSQL -f "$ROOT/docs/sql/ai-usage.sql" >/dev/null; done
$PSQL -f "$ROOT/docs/sql/ai-usage.sql" >/dev/null
for i in 1 2; do $PSQL -f "$ROOT/docs/sql/filing-fact-check.sql" >/dev/null; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"
as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | tail -1; }
err() { sed -E 's/^ERROR:  (permission denied|new row violates row-level security|new row for relation "fact_checks" violates check constraint).*/\1/'; }
check "管理者は自分の名前で書ける（だれ・日時は自動）" "admin@example.com|t" "$(as authenticated admin@example.com "with i as (insert into public.fact_checks (model,cost_usd,result) values ('claude-opus-5-5',1.08,'{\"topics\":[]}') returning checked_by, checked_at is not null) select * from i")"
check "メンバーは書けない" "new row violates row-level security" "$(as authenticated member@example.com "insert into public.fact_checks (result) values ('{}')" | err)"
check "管理者でも他人の名前では書けない" "new row violates row-level security" "$(as authenticated admin@example.com "insert into public.fact_checks (checked_by,result) values ('member@example.com','{}')" | err)"
check "チームの人はだれでも読める" "1" "$(as authenticated member@example.com "select count(*) from public.fact_checks where page='filing'")"
check "チーム外の人は読めない" "0" "$(as authenticated stranger@example.com "select count(*) from public.fact_checks")"
check "ログインしていない人は読めない" "permission denied" "$(as anon x "select count(*) from public.fact_checks" | err)"
check "メンバーは消せない（0 行）" "1" "$(as authenticated member@example.com "delete from public.fact_checks; select count(*) from public.fact_checks")"
check "おかしなページ名は入らない" "new row for relation \"fact_checks\" violates check constraint" "$(as authenticated admin@example.com "insert into public.fact_checks (page,result) values ('Bad Page!','{}')" | err)"
check "使った量の記録に factCheck（チームの分＝人は空）を書ける" "1" "$(as service_role x "with i as (insert into public.ai_usage_log (action,result,used_by,cost_usd) values ('factCheck','ok','',0.5) returning 1) select count(*) from i")"
check "チームの今月の額に入り、人の額には入らない" "t|t" "$(as service_role x "select (public.ai_usage_budget('admin@example.com')->>'team')::numeric >= 0.5, (public.ai_usage_budget('admin@example.com')->>'mine')::numeric = 0")"
echo "$PASS 項目 OK / $FAIL 件 NG"
[ "$FAIL" = 0 ]
