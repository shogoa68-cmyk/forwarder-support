#!/usr/bin/env bash
# ホーム画面のマイ機能の表（docs/sql/user-home.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/user-home-sql-test.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
DB="userhome_test_$$"
createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
export PGDATABASE="$DB"
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); }
ng()  { FAIL=$((FAIL+1)); echo "✗ NG: $1"; }
check() { if [ "$2" = "$3" ]; then ok; else ng "$1（期待=$2 実際=$3）"; fi; }
A=11111111-1111-1111-1111-111111111111
B=22222222-2222-2222-2222-222222222222

$PSQL <<SQL
do \$\$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end \$\$;
create schema auth;
create table auth.users (id uuid primary key);
insert into auth.users values ('$A'), ('$B');
create function auth.uid() returns uuid language sql stable as \$f\$ select nullif(nullif(current_setting('request.jwt.claims', true),'')::jsonb ->> 'sub','')::uuid \$f\$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
SQL

for i in 1 2; do $PSQL -f "$ROOT/docs/sql/user-home.sql" >/dev/null; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"

as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"sub\":\"$2\"}', false); $3" 2>&1 | grep -v '^CONTEXT' | tail -1; }
okq() { if grep -q 'ERROR'; then echo "ERR"; else echo "OK"; fi; }
err() { sed -E 's/^ERROR:  (permission denied|new row violates row-level security policy|items must be an array of at most 60).*/\1/'; }

check "本人は自分の行を作れる（user_id は自動）" "$A" "$(as authenticated $A "insert into public.user_home (items) values ('[\"calc\",\"vessel/cycut\"]') returning user_id")"
check "upsert で直せる" "OK" "$(as authenticated $A "insert into public.user_home (items, intro_done) values ('[\"stats\"]', true) on conflict (user_id) do update set items=excluded.items, intro_done=excluded.intro_done" | okq)"
check "直した内容が読める" "[\"stats\"]|true" "$(as authenticated $A "select items::text || '|' || intro_done from public.user_home")"
check "他人の行は見えない" "0" "$(as authenticated $B "select count(*) from public.user_home")"
check "他人の名前で行を作れない" "new row violates row-level security policy" "$(as authenticated $B "insert into public.user_home (user_id, items) values ('$A', '[]')" | err)"
check "他人の行は直せない（0 行）" "0" "$(as authenticated $B "with u as (update public.user_home set items='[]' returning 1) select count(*) from u")"
check "他人の行は消せない（0 行）" "0" "$(as authenticated $B "with d as (delete from public.user_home returning 1) select count(*) from d")"
check "配列でないものは拒否" "items must be an array of at most 60" "$(as authenticated $B "insert into public.user_home (items) values ('{}')" | err)"
check "61 個以上は拒否" "items must be an array of at most 60" "$(as authenticated $B "insert into public.user_home (items) select jsonb_agg(g::text) from generate_series(1,61) g" | err)"
check "未ログイン(anon)は読めない" "permission denied" "$(as anon $A "select count(*) from public.user_home" | err)"
check "本人は消せる" "1" "$(as authenticated $A "with d as (delete from public.user_home returning 1) select count(*) from d")"

echo "user-home-sql: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = 0 ]
