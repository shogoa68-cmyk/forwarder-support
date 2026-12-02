#!/usr/bin/env bash
# 業界ニュース分析の既読・未読と閲覧数（docs/sql/news-reads.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って実際に流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/industry-news-sql-test.sh
#   ※ 本物の Supabase ではない。RLS・権限・合言葉・冪等の論理を確かめるもの。記事は架空の文。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
DB="newsrd_test_$$"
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
for i in 1 2; do $PSQL -f "$ROOT/docs/sql/news-reads.sql" >/dev/null; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"
as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | tail -1; }
err() { sed -E 's/^ERROR:  (permission denied|new row violates row-level security).*/\1/'; }
A1="00000000-0000-4000-8000-000000000001"; A2="00000000-0000-4000-8000-000000000002"; A3="00000000-0000-4000-8000-000000000003"
$PSQL -c "insert into public.news_articles (id,file_id,pub_date,title) values ('$A1','f1','2026-11-27','記事1'),('$A2','f2','2026-11-20','記事2'),('$A3','f3','2026-01-01','昔の記事')" >/dev/null

check "開くと既読・閲覧 1 回（自分の名前で入る）" "member@example.com|true|1" "$(as authenticated Member@Example.com "select public.news_mark_read(array['$A1']::uuid[], true); select user_email||'|'||is_read||'|'||views from public.news_reads")"
check "30 分以内の開き直しは数えない" "1" "$(as authenticated member@example.com "select public.news_mark_read(array['$A1']::uuid[], true); select views from public.news_reads where article_id='$A1'")"
$PSQL -c "update public.news_reads set last_at = now() - interval '31 minutes'" >/dev/null
check "30 分たって開くと 1 増える" "2" "$(as authenticated member@example.com "select public.news_mark_read(array['$A1']::uuid[], true); select views from public.news_reads where article_id='$A1'")"
check "まとめて既読は閲覧に数えない（記事2 は 0 回）" "true|0|2" "$(as authenticated member@example.com "select public.news_mark_read(array['$A1','$A2']::uuid[], false); select is_read||'|'||views||'|' from public.news_reads where article_id='$A2'")$($PSQL -At -c "select views from public.news_reads where article_id='$A1'")"
check "未読に戻す（閲覧数は残る）" "false|2" "$(as authenticated member@example.com "select public.news_mark_unread('$A1'); select is_read||'|'||views from public.news_reads where article_id='$A1'")"
check "もう一度開くと既読に戻る" "t" "$(as authenticated member@example.com "select public.news_mark_read(array['$A1']::uuid[], true); select is_read from public.news_reads where article_id='$A1'")"
as authenticated b@example.com "select public.news_mark_read(array['$A1','$A3']::uuid[], true)" >/dev/null
check "自分の既読だけ見える" "2|2" "$(as authenticated member@example.com "select count(*) from public.news_reads")|$(as authenticated b@example.com "select count(*) from public.news_reads")"
check "表へ直接は書けない" "permission denied" "$(as authenticated member@example.com "insert into public.news_reads (article_id,user_email,views) values ('$A3','member@example.com',999)" | err)"
check "回数を直接書き換えられない" "permission denied" "$(as authenticated member@example.com "update public.news_reads set views=999" | err)"
check "集計：記事1 は 閲覧 3 回・2 人" "3|2" "$(as authenticated member@example.com "select (x->>'v')||'|'||(x->>'u') from jsonb_array_elements(public.news_read_summary(null)->'counts') x where x->>'a'='$A1'")"
check "集計：まとめて既読だけの記事は 0 人" "0|0" "$(as authenticated member@example.com "select (x->>'v')||'|'||(x->>'u') from jsonb_array_elements(public.news_read_summary(null)->'counts') x where x->>'a'='$A2'")"
check "集計に名前（メール）は入らない" "f" "$(as authenticated member@example.com "select public.news_read_summary(null)::text like '%example.com%'")"
check "期間で絞る（昔の記事は数えない）" "f" "$(as authenticated member@example.com "select public.news_read_summary('2026-11-01')::text like '%$A3%'")"
check "メンバーでない人は既読にできない" "member|0" "$(as authenticated mallory@example.com "select public.news_mark_read(array['$A2']::uuid[], true)->>'error'")|$($PSQL -At -c "select count(*) from public.news_reads where user_email='mallory@example.com'")"
check "集計はメンバーだけ" "member" "$(as authenticated mallory@example.com "select public.news_read_summary(null)->>'error'")"
check "未ログインは呼べない" "permission denied" "$(as anon x "select public.news_mark_read(array['$A1']::uuid[], true)" | err)"
check "1 回 500 件まで" "too_many" "$(as authenticated member@example.com "select public.news_mark_read(array(select gen_random_uuid() from generate_series(1,501)), false)->>'error'")"
check "無い記事の id は入らない" "2" "$(as authenticated member@example.com "select public.news_mark_read(array[gen_random_uuid()], true); select count(*) from public.news_reads")"
check "記事を消すと既読も消える" "0" "$($PSQL -c "delete from public.news_articles where id='$A3'" >/dev/null; $PSQL -At -c "select count(*) from public.news_reads where article_id='$A3'")"

echo "$PASS 項目 OK / $FAIL 件 NG"; [ "$FAIL" = 0 ]
