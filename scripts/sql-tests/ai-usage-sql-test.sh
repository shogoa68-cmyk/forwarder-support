#!/usr/bin/env bash
# AI の使った量と料金の記録（docs/sql/ai-usage.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って実際に流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/ai-usage-sql-test.sh
#   ※ 本物の Supabase ではない。RLS・権限・冪等の論理を確かめるもの。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
DB="aiusage_test_$$"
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
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"
as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | tail -1; }
err() { sed -E 's/^ERROR:  (permission denied|new row violates row-level security).*/\1/'; }
check "サーバー（service_role）は書ける" "1" "$(as service_role x "with i as (insert into public.ai_usage_log (action,result,used_by,model,input_tokens,output_tokens,cost_usd,rows) values ('read','ok','member@example.com','claude-opus-5-5',3000,1000,0.032,5) returning 1) select count(*) from i")"
as service_role x "insert into public.ai_usage_log (action,result,used_by,input_tokens,output_tokens,cache_read,cost_usd,rows,created_at) values
  ('readText','ok','b@example.com',1000,500,200,0.01,3, now()),
  ('read','refused','member@example.com',500,10,0,0.0022,0, now()),
  ('read','ok','b@example.com',100,10,0,0.0006,1, now() - interval '70 days')" >/dev/null
check "メンバーは画面から書けない（偽の記録を入れられない）" "permission denied" "$(as authenticated member@example.com "insert into public.ai_usage_log (action) values ('read')" | err)"
check "メンバーは記録を書き換えられない" "permission denied" "$(as authenticated member@example.com "update public.ai_usage_log set cost_usd=0" | err)"
check "メンバーは自分の記録だけ読める" "2" "$(as authenticated member@example.com "select count(*) from public.ai_usage_log")"
check "管理者はチーム全員の記録を読める" "4" "$(as authenticated admin@example.com "select count(*) from public.ai_usage_log")"
check "メンバーでない人は読めない" "0" "$(as authenticated mallory@example.com "select count(*) from public.ai_usage_log")"
check "未ログイン(anon)は表を触れない" "permission denied" "$(as anon x "select count(*) from public.ai_usage_log" | err)"
check "今月：回数・成功・行数" "3|2|8" "$(as authenticated member@example.com "select (j->'month'->>'n')||'|'||(j->'month'->>'ok')||'|'||(j->'month'->>'rows') from (select public.ai_usage_summary() j) x")"
check "今月：読んだ量（キャッシュ込み）と書いた量" "4700|1510" "$(as authenticated member@example.com "select (j->'month'->>'in')||'|'||(j->'month'->>'out') from (select public.ai_usage_summary() j) x")"
check "今月：料金（失敗した回も含む）" "0.044200" "$(as authenticated member@example.com "select public.ai_usage_summary()->'month'->>'usd'")"
check "今月：自分の分" "2|0.034200" "$(as authenticated member@example.com "select (j->'mine'->>'n')||'|'||(j->'mine'->>'usd') from (select public.ai_usage_summary() j) x")"
check "今日の分" "3" "$(as authenticated member@example.com "select public.ai_usage_summary()->'today'->>'n'")"
check "全期間の料金" "0.044800" "$(as authenticated member@example.com "select public.ai_usage_summary()->'all'->>'usd'")"
check "今月の内訳：画像・文" "2|1" "$(as authenticated member@example.com "select (j->'byAction'->'read'->>'n')||'|'||(j->'byAction'->'readText'->>'n') from (select public.ai_usage_summary() j) x")"
check "今月の内訳：人ごと（料金の多い順・管理者）" "member@example.com" "$(as authenticated admin@example.com "select public.ai_usage_summary()->'byUser'->0->>'who'")"
check "メンバーには人ごとの内訳を返さない" "0|false" "$(as authenticated member@example.com "select jsonb_array_length(j->'byUser')||'|'||(j->>'admin') from (select public.ai_usage_summary() j) x")"
check "管理者の印" "true" "$(as authenticated admin@example.com "select public.ai_usage_summary()->>'admin'")"
check "管理者の集計：今月の人×機能（同じ人・同じ機能はまとめる）" "2" "$(as authenticated admin@example.com "select jsonb_array_length(public.ai_usage_admin()->'rows')")"
check "管理者の集計：6 か月の推移（最後が今月）" "6|3" "$(as authenticated admin@example.com "select jsonb_array_length(j->'months')||'|'||(j->'months'->5->>'n') from (select public.ai_usage_admin() j) x")"
check "管理者の集計：月を選べる" "$(date -d '-70 days' +%Y-%m)" "$(as authenticated admin@example.com "select public.ai_usage_admin('$(date -d '-70 days' +%Y-%m)')->>'month'")"
check "管理者の集計：変な月は今月" "$(TZ=Asia/Tokyo date +%Y-%m)" "$(as authenticated admin@example.com "select public.ai_usage_admin('2026-13; drop')->>'month'")"
check "メンバーは管理者の集計を呼べない" "admin" "$(as authenticated member@example.com "select public.ai_usage_admin()->>'error'")"
check "上限の確認：チームと本人の今月" "0.044200|0.034200" "$(as service_role x "select (j->>'team')||'|'||(j->>'mine') from (select public.ai_usage_budget('member@example.com') j) x")"
check "上限の確認は画面から呼べない" "permission denied" "$(as authenticated member@example.com "select public.ai_usage_budget('member@example.com')" | err)"
check "合計はメンバーだけ" "member" "$(as authenticated mallory@example.com "select public.ai_usage_summary()->>'error'")"
check "合計は未ログインでは呼べない" "permission denied" "$(as anon x "select public.ai_usage_summary()" | err)"
check "メンバーは記録を消せない（0 行）" "0" "$(as authenticated member@example.com "with d as (delete from public.ai_usage_log returning 1) select count(*) from d")"
check "管理者は消せる" "4" "$(as authenticated admin@example.com "with d as (delete from public.ai_usage_log returning 1) select count(*) from d")"
check "空のときも合計を返す" "0|0" "$(as authenticated member@example.com "select (j->'month'->>'n')||'|'||(j->'month'->>'usd') from (select public.ai_usage_summary() j) x")"
check "AI トレーナーの質問（ask）も書ける" "1" "$(as service_role x "with i as (insert into public.ai_usage_log (fn,action,result,used_by,model,input_tokens,output_tokens,cost_usd) values ('ai-trainer','ask','ok','member@example.com','claude-opus-5-5',2000,300,0.014) returning 1) select count(*) from i")"
check "今月の内訳：AI トレーナー" "1" "$(as authenticated member@example.com "select public.ai_usage_summary()->'byAction'->'ask'->>'n'")"
check "もう一度流しても安全（ask は残る）" "1" "$($PSQL -At -f "$ROOT/docs/sql/ai-usage.sql" >/dev/null && $PSQL -At -c "select count(*) from public.ai_usage_log where action='ask'")"
check "名刺の読み取り（readCard）も書ける" "1" "$(as service_role x "with i as (insert into public.ai_usage_log (fn,action,result,used_by,model,input_tokens,output_tokens,cost_usd,rows) values ('ai-ocr','readCard','ok','member@example.com','claude-opus-5-5',1500,200,0.01,1) returning 1) select count(*) from i")"
check "お知らせの日付の読み取り（readDates）も書ける" "1" "$(as service_role x "with i as (insert into public.ai_usage_log (fn,action,result,used_by,model,input_tokens,output_tokens,cost_usd,rows) values ('ai-ocr','readDates','ok','member@example.com','claude-opus-5-5',1500,200,0.01,1) returning 1) select count(*) from i")"
check "ルート・貨物の読み取り（readRoute）も書ける" "1" "$(as service_role x "with i as (insert into public.ai_usage_log (fn,action,result,used_by,model,input_tokens,output_tokens,cost_usd,rows) values ('ai-ocr','readRoute','ok','member@example.com','claude-opus-5-5',1200,300,0.01,8) returning 1) select count(*) from i")"
check "リマークの読み取り（readRemarks）も書ける" "1" "$(as service_role x "with i as (insert into public.ai_usage_log (fn,action,result,used_by,model,input_tokens,output_tokens,cost_usd,rows) values ('ai-ocr','readRemarks','ok','member@example.com','claude-opus-5-5',1200,300,0.01,8) returning 1) select count(*) from i")"
check "HS コードの推測（guessHs）も書ける" "1" "$(as service_role x "with i as (insert into public.ai_usage_log (fn,action,result,used_by,model,input_tokens,output_tokens,cost_usd,rows) values ('ai-ocr','guessHs','ok','member@example.com','claude-opus-5-5',600,300,0.01,3) returning 1) select count(*) from i")"
check "英訳の下書き（translateJe）も書ける" "1" "$(as service_role x "with i as (insert into public.ai_usage_log (fn,action,result,used_by,model,input_tokens,output_tokens,cost_usd,rows) values ('ai-ocr','translateJe','ok','member@example.com','claude-opus-5-5',600,300,0.01,3) returning 1) select count(*) from i")"
check "船積の書類（readShipDoc）も書ける" "1" "$(as service_role x "with i as (insert into public.ai_usage_log (fn,action,result,used_by,model,input_tokens,output_tokens,cost_usd,rows) values ('ai-ocr','readShipDoc','ok','member@example.com','claude-opus-5-5',600,300,0.01,3) returning 1) select count(*) from i")"
check "知らない種類は入らない" "check" "$($PSQL -At -c "insert into public.ai_usage_log (action) values ('other')" 2>&1 | grep -o 'check' | head -1)"

echo "$PASS 項目 OK / $FAIL 件 NG"; [ "$FAIL" = 0 ]
