#!/usr/bin/env bash
# サイバーポートへの書き込みの記録（docs/sql/cp-write-log.sql）を、使い捨ての PostgreSQL で確かめる。
#   使い方：bash scripts/sql-tests/cp-write-log-sql-test.sh（psql・createdb が使えること）
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
DB="cpwl_test_$$"
createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
export PGDATABASE="$DB"
PASS=0; FAIL=0
check() { if [ "$2" = "$3" ]; then PASS=$((PASS+1)); else FAIL=$((FAIL+1)); echo "✗ NG: $1（期待=$2 実際=$3）"; fi; }
$PSQL <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $f$ select nullif(current_setting('request.jwt.claims', true),'')::jsonb $f$;
create table public.allowed_emails (email text primary key, role text default 'member');
create function public.is_team_member() returns boolean language sql security definer stable as
  $f$ select exists (select 1 from public.allowed_emails where email = lower(coalesce(auth.jwt() ->> 'email',''))) $f$;
create function public.get_my_role() returns text language sql security definer stable as
  $f$ select role from public.allowed_emails where email = lower(coalesce(auth.jwt() ->> 'email','')) $f$;
grant usage on schema auth, public to anon, authenticated, service_role;
grant execute on all functions in schema auth, public to anon, authenticated, service_role;
insert into public.allowed_emails values ('admin@example.com','admin'), ('mem@example.com','member');
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
SQL
for i in 1 2; do $PSQL -f "$ROOT/docs/sql/cp-write-log.sql" >/dev/null; done
PASS=$((PASS+1))
as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | tail -1; }
$PSQL -c "set role service_role; insert into public.cp_write_log (who, op, trade_name, ok) values ('admin@example.com','trade_create','EXP1',true);" >/dev/null
check "service_role は書ける" "1" "$($PSQL -At -c 'select count(*) from public.cp_write_log')"
check "管理者は読める" "1" "$(as authenticated admin@example.com 'select count(*) from public.cp_write_log')"
check "メンバー（管理者でない）は読めない" "0" "$(as authenticated mem@example.com 'select count(*) from public.cp_write_log')"
check "メンバー外は読めない" "0" "$(as authenticated x@example.com 'select count(*) from public.cp_write_log')"
r=$(as authenticated admin@example.com "insert into public.cp_write_log (who, op) values ('x','y')" || true); [[ "$r" == *denied* ]] && PASS=$((PASS+1)) || { FAIL=$((FAIL+1)); echo "✗ NG: 管理者でも画面からは書けない ($r)"; }
r=$(as authenticated admin@example.com "update public.cp_write_log set ok=false" || true); [[ "$r" == *denied* ]] && PASS=$((PASS+1)) || { FAIL=$((FAIL+1)); echo "✗ NG: 直せない ($r)"; }
r=$(as authenticated admin@example.com "delete from public.cp_write_log" || true); [[ "$r" == *denied* ]] && PASS=$((PASS+1)) || { FAIL=$((FAIL+1)); echo "✗ NG: 消せない ($r)"; }
r=$(as anon x "select count(*) from public.cp_write_log" || true); [[ "$r" == *denied* ]] && PASS=$((PASS+1)) || { FAIL=$((FAIL+1)); echo "✗ NG: 未ログインは読めない ($r)"; }
echo "cp-write-log SQL 試験：$PASS 件合格 / $FAIL 件失敗"
[ "$FAIL" = 0 ]
