#!/usr/bin/env bash
# ⏱ 速さの記録（docs/sql/perf-events.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/perf-events-sql-test.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
DB="perf_test_$$"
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
insert into public.allowed_emails values ('admin@example.com','admin'), ('member@example.com','member');
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
SQL

for i in 1 2; do $PSQL -f "$ROOT/docs/sql/perf-events.sql" >/dev/null; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"
as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | grep -v '^CONTEXT' | tail -1; }
err() { sed -E 's/^ERROR:  (permission denied|not a team member|admin only|too many events).*/\1/'; }

EV='[{"k":"boot","s":"home","n":"dcl","ms":1200},{"k":"tab","s":"filing","n":"first","ms":550},{"k":"tab","s":"filing","n":"again","ms":250},
     {"k":"long","s":"quote-make:edit","n":"","ms":320},{"k":"slow","s":"ops","n":"click","ms":410},{"k":"bogus","s":"x","ms":1},
     {"k":"tab","s":"a@b.com ひみつ","n":"x y","ms":9999999}]'
check "メンバーは書ける（知らない種類は捨てる）" "6" "$(as authenticated member@example.com "select public.perf_record('pc','human','$EV'::jsonb)")"
check "画面名の記号・日本語は消す" "ab.com" "$($PSQL -At -c "select screen from public.perf_events where screen like 'ab%'")"
check "大きすぎる時間は 600000 で止める" "600000" "$($PSQL -At -c "select max(ms) from public.perf_events")"
check "人の名前（メール）の列は無い" "0" "$($PSQL -At -c "select count(*) from information_schema.columns where table_name='perf_events' and column_name ~ '(email|user)'")"
check "知らない端末・名乗りはそろえる" "pc|unknown" "$(as authenticated member@example.com "select public.perf_record('tv','bot','[{\"k\":\"boot\",\"n\":\"load\",\"ms\":5}]'::jsonb)" >/dev/null; $PSQL -At -c "select dev||'|'||actor from public.perf_events where name='load'")"
check "メンバーでない人は書けない" "not a team member" "$(as authenticated mallory@example.com "select public.perf_record('pc','human','[]'::jsonb)" | err)"
check "未ログインは呼べない" "permission denied" "$(as anon x "select public.perf_record('pc','human','[]'::jsonb)" | err)"
check "1 回 100 件まで" "too many events" "$(as authenticated member@example.com "select public.perf_record('pc','human',(select jsonb_agg(jsonb_build_object('k','boot')) from generate_series(1,101)))" | err)"
check "表を直接読めない" "permission denied" "$(as authenticated admin@example.com "select count(*) from public.perf_events" | err)"
check "表へ直接書けない" "permission denied" "$(as authenticated member@example.com "insert into public.perf_events (kind) values ('boot')" | err)"
check "集計は管理者だけ" "admin only" "$(as authenticated member@example.com "select public.perf_summary()" | err)"
check "集計：filing の切り替え（first）" "1|550" "$(as authenticated admin@example.com "select (select x->>'n'||'|'||(x->>'p90') from jsonb_array_elements(public.perf_summary()) x where x->>'screen'='filing' and x->>'name'='first')")"
as authenticated member@example.com "select public.perf_record('pc','agent','[{\"k\":\"boot\",\"s\":\"home\",\"n\":\"dcl\",\"ms\":99}]'::jsonb)" >/dev/null
check "集計は既定で AI の操作を混ぜない" "1" "$(as authenticated admin@example.com "select (select x->>'n' from jsonb_array_elements(public.perf_summary()) x where x->>'screen'='home' and x->>'name'='dcl')")"
$PSQL -c "update public.perf_events set at = now() - interval '91 days' where name='load'" >/dev/null
check "90 日より古い記録を消す" "1" "$($PSQL -At -c "select public.perf_purge()")"
check "掃除はふつうの人は呼べない" "permission denied" "$(as authenticated admin@example.com "select public.perf_purge()" | err)"

echo "PASS $PASS 件 / FAIL $FAIL 件"
[ "$FAIL" = 0 ]
