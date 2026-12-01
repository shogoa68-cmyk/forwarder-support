#!/usr/bin/env bash
# 業界ニュース分析のチームの質問と答え（docs/sql/news-questions.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って実際に流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/news-questions-sql-test.sh
#   ※ 本物の Supabase ではない。RLS・権限・合言葉・冪等の論理を確かめるもの。記事は架空の文。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
DB="newsq_test_$$"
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

$PSQL -f "$ROOT/docs/sql/industry-news.sql" >/dev/null
for i in 1 2; do $PSQL -f "$ROOT/docs/sql/news-questions.sql" >/dev/null; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"
as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | tail -1; }
err() { sed -E 's/^ERROR:  (permission denied|new row violates row-level security).*/\1/'; }
Q1="00000000-0000-4000-8000-0000000000a1"; Q2="00000000-0000-4000-8000-0000000000a2"; Q3="00000000-0000-4000-8000-0000000000a3"
check "サーバー（service_role）は書ける" "$Q1" "$(as service_role x "insert into public.news_questions (id,question,answer,asked_by,model,input_tokens,output_tokens,cost_usd) values ('$Q1','東南アジア航路の動きは？','答え','member@example.com','claude-opus-5-5',10000,1000,0.06) returning id")"
as service_role x "insert into public.news_questions (id,question,answer,asked_by,input_tokens,output_tokens,cache_read,cost_usd,created_at) values ('$Q2','運賃は？','答え2','b@example.com',2000,500,1000,0.02, now()), ('$Q3','昔の質問','答え3','b@example.com',100,10,0,0.001, now() - interval '70 days')" >/dev/null
check "メンバーは画面から書けない（偽の答えを入れられない）" "permission denied" "$(as authenticated member@example.com "insert into public.news_questions (question,answer) values ('q','偽の答え')" | err)"
check "メンバーは答えを書き換えられない" "permission denied" "$(as authenticated member@example.com "update public.news_questions set answer='x'" | err)"
check "メンバーはチーム全員の質問を読める" "3" "$(as authenticated member@example.com "select count(*) from public.news_questions")"
check "メンバーでない人は読めない" "0" "$(as authenticated mallory@example.com "select count(*) from public.news_questions")"
check "未ログイン(anon)は表を触れない" "permission denied" "$(as anon x "select count(*) from public.news_questions" | err)"
check "他人の質問は消せない（0 行）" "0" "$(as authenticated member@example.com "with d as (delete from public.news_questions where id='$Q2' returning 1) select count(*) from d")"
check "合計：今月の件数とトークン（読んだ量はキャッシュ込み）" "2|13000|1500" "$(as authenticated member@example.com "select (j->'month'->>'n')||'|'||(j->'month'->>'in')||'|'||(j->'month'->>'out') from (select public.news_question_usage() j) x")"
check "合計：全期間の料金" "0.081000" "$(as authenticated member@example.com "select public.news_question_usage()->'all'->>'usd'")"
check "合計はメンバーだけ" "member" "$(as authenticated mallory@example.com "select public.news_question_usage()->>'error'")"
check "合計は未ログインでは呼べない" "permission denied" "$(as anon x "select public.news_question_usage()" | err)"
check "自分の質問は消せる" "1" "$(as authenticated member@example.com "with d as (delete from public.news_questions where id='$Q1' returning 1) select count(*) from d")"
check "管理者は他人の質問も消せる" "1" "$(as authenticated admin@example.com "with d as (delete from public.news_questions where id='$Q2' returning 1) select count(*) from d")"
check "質問が空は入らない" "check" "$($PSQL -At -c "insert into public.news_questions (question) values ('  ')" 2>&1 | grep -o 'check' | head -1)"

echo "$PASS 項目 OK / $FAIL 件 NG"; [ "$FAIL" = 0 ]
