#!/usr/bin/env bash
# チームの設定（docs/sql/app-settings.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って実際に流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/app-settings-sql-test.sh
#   ※ 本物の Supabase ではない。RLS・権限・冪等の論理を確かめるもの。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
DB="appsettings_test_$$"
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

for i in 1 2; do $PSQL -f "$ROOT/docs/sql/app-settings.sql" >/dev/null; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"
as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | tail -1; }
err() { sed -E 's/^ERROR:  (permission denied|new row violates row-level security).*/\1/'; }
V='{"items":{"owner":{"by":"admin@example.com","at":"2026-12-01T00:00:00Z"}}}'
check "メンバーは作れない（名刺の鍵を自分で外せない）" "new row violates row-level security" "$(as authenticated member@example.com "insert into public.app_settings (key,value) values ('ai_card_gate','$V')" | err)"
check "管理者は作れる" "1" "$(as authenticated admin@example.com "with i as (insert into public.app_settings (key,value) values ('ai_card_gate','$V') returning 1) select count(*) from i")"
check "直した人はサーバーが決める（偽れない）" "admin@example.com" "$(as authenticated admin@example.com "update public.app_settings set updated_by='x@evil' where key='ai_card_gate' returning updated_by")"
check "メンバーは読める" "1" "$(as authenticated member@example.com "select count(*) from public.app_settings")"
check "メンバーは書き換えられない（0 行）" "0" "$(as authenticated member@example.com "with u as (update public.app_settings set value='{}' where key='ai_card_gate' returning 1) select count(*) from u")"
check "メンバーは消せない（0 行）" "0" "$(as authenticated member@example.com "with d as (delete from public.app_settings returning 1) select count(*) from d")"
check "メンバーでない人は読めない" "0" "$(as authenticated mallory@example.com "select count(*) from public.app_settings")"
check "未ログイン(anon)は触れない" "permission denied" "$(as anon x "select count(*) from public.app_settings" | err)"
check "管理者は upsert で直せる" "t" "$(as authenticated admin@example.com "insert into public.app_settings (key,value) values ('ai_card_gate','{\"items\":{}}') on conflict (key) do update set value=excluded.value returning value->'items' = '{}'::jsonb")"
check "形の違う key は入らない" "check" "$(as authenticated admin@example.com "insert into public.app_settings (key) values ('Bad Key')" 2>&1 | grep -o 'check' | head -1)"
check "サーバー（service_role）は読める" "1" "$(as service_role x "select count(*) from public.app_settings where key='ai_card_gate'")"

echo "$PASS 項目 OK / $FAIL 件 NG"; [ "$FAIL" = 0 ]
