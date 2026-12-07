#!/usr/bin/env bash
# 案件の優先度（自分だけ）の表（docs/sql/case-priority.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/case-priority-sql-test.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
DB="caseprio_test_$$"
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
create function auth.uid() returns uuid language sql stable as \$f\$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid \$f\$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant select on auth.users to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
SQL

for i in 1 2; do $PSQL -f "$ROOT/docs/sql/case-priority.sql" >/dev/null; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"

as()  { $PSQL -At -c "set role $1; select set_config('request.jwt.claim.sub', '$2', false); $3" 2>&1 | tail -1; }
asx() { $PSQL -At -c "set role $1; select set_config('request.jwt.claim.sub', '$2', false); $3" 2>&1 | grep -m1 '^ERROR' || true; }
okq() { if grep -q 'ERROR'; then echo "ERR"; else echo "OK"; fi; }
err() { sed -E 's/^ERROR:  (permission denied|new row violates row-level security policy|duplicate key value|login required|too many priorities|new row for relation "user_case_priority" violates check constraint).*/\1/'; }

check "付けられる・持ち主はサーバーが決める（他人の id を書いても本人）" "$A|1" "$(as authenticated $A "insert into public.user_case_priority (user_id,preset_id,priority) values ('$B','p1',1) returning user_id||'|'||priority")"
check "高・中・低（1〜3）のほかは入らない" "new row for relation \"user_case_priority\" violates check constraint" "$(asx authenticated $A "insert into public.user_case_priority (preset_id,priority) values ('p2',4)" | err)"
check "同じ案件は upsert で上書き" "2" "$(as authenticated $A "insert into public.user_case_priority (preset_id,priority) values ('p1',2) on conflict (user_id,preset_id) do update set priority=excluded.priority returning priority")"
check "ほかの人は同じ案件に別の優先度を付けられる" "OK" "$(as authenticated $B "insert into public.user_case_priority (preset_id,priority) values ('p1',3)" | okq)"
check "自分の行だけ見える（A）" "p1:2" "$(as authenticated $A "select string_agg(preset_id||':'||priority, ',') from public.user_case_priority")"
check "自分の行だけ見える（B）" "p1:3" "$(as authenticated $B "select string_agg(preset_id||':'||priority, ',') from public.user_case_priority")"
check "ほかの人の行は直せない（0 行）" "0" "$($PSQL -At -c "set role authenticated; select set_config('request.jwt.claim.sub', '$B', false); with u as (update public.user_case_priority set priority=1 where user_id='$A' returning 1) select count(*) from u" 2>&1 | tail -1)"
check "ほかの人の行は消せない（0 行）" "0" "$($PSQL -At -c "set role authenticated; select set_config('request.jwt.claim.sub', '$B', false); with d as (delete from public.user_case_priority where user_id='$A' returning 1) select count(*) from d" 2>&1 | tail -1)"
check "A の優先度はそのまま" "2" "$(as authenticated $A "select priority from public.user_case_priority where preset_id='p1'")"
check "自分の行は消せる（＝なし に戻す）" "1" "$($PSQL -At -c "set role authenticated; select set_config('request.jwt.claim.sub', '$B', false); with d as (delete from public.user_case_priority where preset_id='p1' returning 1) select count(*) from d" 2>&1 | tail -1)"
check "ログインしていない人は読めない" "permission denied" "$(as anon '' "select count(*) from public.user_case_priority" | err)"
check "ログインしていない人は書けない" "permission denied" "$(asx anon '' "insert into public.user_case_priority (preset_id,priority) values ('p9',1)" | err)"
# 上限（3000 件）：B に 3000 件入れると 3001 件目は断る・既存の行の上書きは通る
$PSQL -q -c "select set_config('request.jwt.claim.sub', '$B', false); insert into public.user_case_priority (preset_id,priority) select 'x'||g, 1 from generate_series(1,3000) g" >/dev/null
check "上限の確認の準備（管理の操作で 3000 件）" "3000" "$($PSQL -At -c "select count(*) from public.user_case_priority where user_id='$B'")"
check "1 人 3000 件まで" "too many priorities" "$(asx authenticated $B "insert into public.user_case_priority (preset_id,priority) values ('y1',1)" | err)"
check "上限でも、すでにある案件の上書きはできる" "3" "$(as authenticated $B "insert into public.user_case_priority (preset_id,priority) values ('x1',3) on conflict (user_id,preset_id) do update set priority=excluded.priority returning priority")"

echo "PASS=$PASS FAIL=$FAIL"
[ "$FAIL" -eq 0 ]
