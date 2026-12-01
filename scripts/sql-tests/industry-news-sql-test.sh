#!/usr/bin/env bash
# 業界ニュース分析の表（docs/sql/industry-news.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って実際に流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/industry-news-sql-test.sh
#   ※ 本物の Supabase ではない。RLS・権限・合言葉・冪等の論理を確かめるもの。記事は架空の文。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
DB="news_test_$$"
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
SQL

TOKEN="test-token-0123456789-abcdefghij-XYZ"
# 合言葉を置き換えずに流す → 取り込みは拒否
$PSQL -f "$ROOT/docs/sql/industry-news.sql" >/dev/null
as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | tail -1; }
err() { sed -E 's/^ERROR:  (permission denied).*/\1/'; }
check "合言葉を置き換えずに流した状態では取り込めない" "token" "$(as anon x "select public.news_ingest('<長いランダム文字列>', '[]'::jsonb) ->> 'error'")"

sed "s/<長いランダム文字列>/$TOKEN/" "$ROOT/docs/sql/industry-news.sql" > /tmp/news-sql-$$.sql
for i in 1 2; do $PSQL -f /tmp/news-sql-$$.sql >/dev/null; done
$PSQL -f "$ROOT/docs/sql/industry-news.sql" >/dev/null   # 置き換え忘れで流し直しても合言葉は消えない
rm -f /tmp/news-sql-$$.sql
ok; echo "PASS SQL を何度流してもエラーなし（冪等）"

ART='[{"file_id":"f1","pub_date":"2026-11-27","edition":"デイリー版1面","section":"コンテナ","title":"A社、新航路を開設","summary":"1行目\n2行目\n3行目","points":["要点1","要点1","要点2"],"sales_angle":"ベトナム向けの提案に","importance":3,"topics":["航路・サービス","航路・サービス"],"companies":["A社","a社","B社"],"ports":["釜山","ハイフォン"],"routes":["日本―ベトナム"],"regions":["東南アジア"],"body":"本文です","url":"https://example.com/1"},
{"file_id":"f2","pub_date":"2026-11-27","title":"港湾の話","importance":9},
{"file_id":"","pub_date":"2026-11-27","title":"id なし"},
{"file_id":"f3","pub_date":"11/27","title":"日付が変"}]'
DIG='[{"pub_date":"2026-11-27","headline":"今日は航路の話題","bullets":["a","b"]}]'

check "合言葉が違うと取り込めない" "token" "$(as anon x "select public.news_ingest('wrong-token-wrong-token-wrong-token', '[]'::jsonb) ->> 'error'")"
check "正しい合言葉なら取り込める（記事 2・まとめ 1・飛ばした 2）" "2|1|2" "$(as anon x "select r->>'articles'||'|'||(r->>'digests')||'|'||(r->>'skipped') from (select public.news_ingest('$TOKEN', '$ART'::jsonb, '$DIG'::jsonb) r) z")"
check "同じ文字の重なりは除く（会社は大文字小文字も）" "A社,B社|要点1,要点2|航路・サービス" "$($PSQL -At -c "select array_to_string(companies, ',')||'|'||(select string_agg(x, ',') from jsonb_array_elements_text(points) x)||'|'||array_to_string(topics, ',') from public.news_articles where file_id='f1'")"
check "重要度は 1〜3 に収める" "3" "$($PSQL -At -c "select importance from public.news_articles where file_id='f2'")"
check "同じ file_id はもう一度入れても 1 件（上書き）" "1|A社、新航路を開設（続報）" "$(as anon x "select public.news_ingest('$TOKEN', '[{\"file_id\":\"f1\",\"pub_date\":\"2026-11-27\",\"title\":\"A社、新航路を開設（続報）\"}]'::jsonb)" >/dev/null; $PSQL -At -c "select count(*)||'|'||max(title) from public.news_articles where file_id='f1'")"
check "上書きで本文が空なら、前の本文を残す" "本文です" "$($PSQL -At -c "select body from public.news_articles where file_id='f1'")"
check "1 回に 101 件は拒否" "too_many" "$(as anon x "select public.news_ingest('$TOKEN', (select jsonb_agg(jsonb_build_object('file_id','x'||g,'pub_date','2026-11-27','title','t')) from generate_series(1,101) g)) ->> 'error'")"
check "取り込み済みの一覧（合言葉つき）" "[\"f1\", \"f2\"]|[\"2026-11-27\"]" "$(as anon x "select (r->'files')::text||'|'||(r->'digests')::text from (select public.news_known('$TOKEN', '2026-11-01') r) z")"
check "合言葉はヘッダー x-news-token でも受け取れる" "true" "$($PSQL -At -c "select set_config('request.headers', '{\"x-news-token\":\"$TOKEN\"}', false); set role anon; select public.news_known(null) ->> 'ok'" | tail -1)"
check "ヘッダーが違えば拒否" "token" "$($PSQL -At -c "select set_config('request.headers', '{\"x-news-token\":\"nope\"}', false); set role anon; select public.news_known(null) ->> 'error'" | tail -1)"
check "引数もヘッダーも無ければ拒否" "token" "$(as anon x "select public.news_known(null) ->> 'error'")"
check "取り込み済みの一覧も合言葉が違えば出さない" "token" "$(as anon x "select public.news_known('nope') ->> 'error'")"

MET='[{"file_id":"m1","pub_date":"2026-11-27","title":"運賃の記事","metrics":[{"name":"SCFI","route":"上海→東南アジア","value":"512.5","unit":"USD/TEU","date":"2026-11-21","change":"-3.2"},{"name":"","value":1},{"name":"だめ","value":"たかい"},"文字",{"name":"WCI","value":-1,"date":"11/21"}]}]'
as anon x "select public.news_ingest('$TOKEN', '$MET'::jsonb)" >/dev/null
check "運賃の数字：名前と数値の値があるものだけ残す（文字の値・名前なしは捨てる）" "2" "$($PSQL -At -c "select jsonb_array_length(metrics) from public.news_articles where file_id='m1'")"
check "運賃の数字：値は数・日付は形が正しいときだけ" "512.5|2026-11-21|-3.2|" "$($PSQL -At -c "select (metrics->0->>'value')||'|'||(metrics->0->>'date')||'|'||(metrics->0->>'change')||'|'||coalesce(metrics->1->>'date','') from public.news_articles where file_id='m1'")"
as anon x "select public.news_ingest('$TOKEN', '[{\"file_id\":\"m1\",\"pub_date\":\"2026-11-27\",\"title\":\"運賃の記事（続報）\"}]'::jsonb)" >/dev/null
check "数字なしで上書きしても、前の数字は残す" "2" "$($PSQL -At -c "select jsonb_array_length(metrics) from public.news_articles where file_id='m1'")"
check "13 件以上は 12 件まで" "12" "$(as anon x "select public.news_ingest('$TOKEN', (select jsonb_build_array(jsonb_build_object('file_id','m2','pub_date','2026-11-27','title','t','metrics',(select jsonb_agg(jsonb_build_object('name','X'||g,'value',g)) from generate_series(1,20) g)))))" >/dev/null; $PSQL -At -c "select jsonb_array_length(metrics) from public.news_articles where file_id='m2'")"
$PSQL -c "delete from public.news_articles where file_id in ('m1','m2')" >/dev/null

check "メンバーは記事を読める" "2" "$(as authenticated member@example.com "select count(*) from public.news_articles")"
check "メンバーはまとめを読める" "1" "$(as authenticated member@example.com "select count(*) from public.news_digests")"
check "メンバーでない人は 0 件" "0" "$(as authenticated mallory@example.com "select count(*) from public.news_articles")"
check "未ログイン(anon)は表を直接読めない" "permission denied" "$(as anon x "select count(*) from public.news_articles" | err)"
check "メンバーは直接書けない（insert）" "permission denied" "$(as authenticated member@example.com "insert into public.news_articles (file_id,pub_date,title) values ('z','2026-11-27','x')" | err)"
check "メンバーは直接書き換えられない（update）" "permission denied" "$(as authenticated member@example.com "update public.news_articles set title='x'" | err)"
check "合言葉の表は誰も読めない" "permission denied" "$(as authenticated admin@example.com "select token from public.news_ingest_keys" | err)"
check "メンバーは消せない（0 行）" "0" "$(as authenticated member@example.com "with d as (delete from public.news_articles returning 1) select count(*) from d")"
check "管理者は消せる" "1" "$(as authenticated admin@example.com "with d as (delete from public.news_articles where file_id='f2' returning 1) select count(*) from d")"
check "古い本文の掃除（1 年より前の本文だけ消す）" "0" "$($PSQL -At -c "select public.news_purge_bodies(365)")"
check "本文の掃除はメンバーからは呼べない" "permission denied" "$(as authenticated admin@example.com "select public.news_purge_bodies(0)" | err)"

echo "$PASS 項目 OK / $FAIL 件 NG"; [ "$FAIL" = 0 ]
