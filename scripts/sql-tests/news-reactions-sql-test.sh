#!/usr/bin/env bash
# 業界ニュース分析の記事へのフィードバック（docs/sql/news-reactions.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って実際に流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/industry-news-sql-test.sh
#   ※ 本物の Supabase ではない。RLS・権限・合言葉・冪等の論理を確かめるもの。記事は架空の文。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
DB="newsrx_test_$$"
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
SQL

$PSQL -f "$ROOT/docs/sql/industry-news.sql" >/dev/null
for i in 1 2; do $PSQL -f "$ROOT/docs/sql/news-reactions.sql" >/dev/null; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"
as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | tail -1; }
err() { sed -E 's/^ERROR:  (permission denied|new row violates row-level security).*/\1/'; }
A1="00000000-0000-4000-8000-000000000001"; A2="00000000-0000-4000-8000-000000000002"; A3="00000000-0000-4000-8000-000000000003"
$PSQL -c "insert into public.news_articles (id,file_id,pub_date,title) values ('$A1','f1','2026-11-27','記事1'),('$A2','f2','2026-11-20','記事2'),('$A3','f3','2026-01-01','昔の記事')" >/dev/null

check "メンバーは押せる（自分の名前で入る）" "member@example.com" "$(as authenticated Member@Example.com "insert into public.news_reactions (article_id,kind,user_email) values ('$A1','useful','someone@else.com') returning user_email")"
check "同じ記事・同じ種類は 1 人 1 回" "duplicate" "$(as authenticated member@example.com "insert into public.news_reactions (article_id,kind,user_email) values ('$A1','useful','x')" | grep -o duplicate | head -1)"
as authenticated member@example.com "insert into public.news_reactions (article_id,kind,user_email,note) values ('$A1','talked','x','  △△商事に話した  ')" >/dev/null
as authenticated member@example.com "insert into public.news_reactions (article_id,kind,user_email,note) values ('$A2','skip','x','メモ')" >/dev/null
as authenticated b@example.com "insert into public.news_reactions (article_id,kind,user_email) values ('$A1','useful','x'),('$A1','watch','x'),('$A3','useful','x')" >/dev/null
check "メモは前後の空白を外す" "△△商事に話した" "$($PSQL -At -c "select note from public.news_reactions where kind='talked'")"
check "💼 以外のメモは捨てる" "" "$($PSQL -At -c "select coalesce(note,'') from public.news_reactions where kind='skip'")"
check "種類は 4 つだけ" "check" "$(as authenticated member@example.com "insert into public.news_reactions (article_id,kind,user_email) values ('$A1','love','x')" | grep -o check | head -1)"
check "メモは 200 字まで" "check" "$(as authenticated member@example.com "insert into public.news_reactions (article_id,kind,user_email,note) values ('$A2','talked','x',repeat('あ',201))" | grep -o check | head -1)"
check "メンバーでない人は押せない" "new row violates row-level security" "$(as authenticated mallory@example.com "insert into public.news_reactions (article_id,kind,user_email) values ('$A1','watch','x')" | err)"
check "未ログイン(anon)は表を触れない" "permission denied" "$(as anon x "select count(*) from public.news_reactions" | err)"
check "自分の反応だけ見える（だれが押したかは他人に見えない）" "3|2" "$(as authenticated member@example.com "select count(*) from public.news_reactions")|$(as authenticated b@example.com "select count(*) from public.news_reactions where article_id='$A1'")"
check "他人の反応は消せない（0 行）" "0" "$(as authenticated b@example.com "with d as (delete from public.news_reactions where kind='talked' returning 1) select count(*) from d")"
check "他人のメモは書き換えられない（0 行）" "0" "$(as authenticated b@example.com "with u as (update public.news_reactions set note='x' where kind='talked' returning 1) select count(*) from u")"
check "自分のメモは直せる" "大口のお客様に話した" "$(as authenticated member@example.com "update public.news_reactions set note='大口のお客様に話した' where article_id='$A1' and kind='talked'" >/dev/null; $PSQL -At -c "select note from public.news_reactions where kind='talked'")"
check "メモ以外（種類・記事）は書き換えられない" "permission denied" "$(as authenticated member@example.com "update public.news_reactions set kind='watch' where kind='talked'" | err)"
check "集計：人数だけ（記事1 の 👍 は 2 人）" "2" "$(as authenticated member@example.com "select x->>'n' from jsonb_array_elements(public.news_reaction_summary(null)->'counts') x where x->>'a'='$A1' and x->>'k'='useful'")"
check "集計に名前（メール）は入らない" "f" "$(as authenticated member@example.com "select public.news_reaction_summary(null)::text like '%example.com%'")"
check "お客様に話したメモは名前なしで共有" "大口のお客様に話した" "$(as authenticated b@example.com "select public.news_reaction_summary(null)->'talked'->0->>'note'")"
check "期間で絞る（昔の記事は数えない）" "f" "$(as authenticated member@example.com "select public.news_reaction_summary('2026-11-01')::text like '%$A3%'")"
check "集計はメンバーだけ" "member" "$(as authenticated mallory@example.com "select public.news_reaction_summary(null)->>'error'")"
check "集計は未ログインでは呼べない" "permission denied" "$(as anon x "select public.news_reaction_summary(null)" | err)"
check "自分の反応は外せる" "1" "$(as authenticated member@example.com "with d as (delete from public.news_reactions where article_id='$A1' and kind='useful' returning 1) select count(*) from d")"
check "記事を消すと反応も消える" "0" "$(as authenticated admin@example.com "delete from public.news_articles where id='$A3'" >/dev/null; $PSQL -At -c "select count(*) from public.news_reactions where article_id='$A3'")"

echo "$PASS 項目 OK / $FAIL 件 NG"; [ "$FAIL" = 0 ]
