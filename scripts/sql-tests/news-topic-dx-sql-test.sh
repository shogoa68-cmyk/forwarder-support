#!/usr/bin/env bash
# docs/sql/news-topic-dx.sql（取り込み済みの記事に「DX・サイバーポート」を付け直す）を使い捨ての PostgreSQL で確かめる。記事は架空の文。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
DB="dx_test_$$"; createdb "$DB"; trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
export PGDATABASE="$DB"
PASS=0; FAIL=0
check() { if [ "$2" = "$3" ]; then PASS=$((PASS+1)); else FAIL=$((FAIL+1)); echo "✗ NG: $1（期待=$2 実際=$3）"; fi; }
$PSQL <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
create extension if not exists pgcrypto;
create table public.news_articles (id uuid primary key default gen_random_uuid(), title text not null, summary text not null default '',
  points jsonb not null default '[]', sales_angle text not null default '', topics text[] not null default '{}', updated_at timestamptz);
insert into public.news_articles (title, summary, topics) values
 ('港のサイバーポート連携が拡大', '', array['港湾・ターミナル']),                 -- 題名 → 先頭
 ('運賃の話', '書類の電子化を進める', array['運賃・市況']),                       -- まとめ → 後ろ
 ('人事の話', 'AI で配船を最適化', array['人事・その他']),                       -- 人事・その他は外す
 ('三つある', 'ペーパーレス化', array['運賃・市況','航路・サービス','港湾・ターミナル']), -- いっぱい → 3 つ目と入れ替え
 ('MAIL と CHAIN の話', 'EMAIL で連絡', array['物流・倉庫']),                    -- 英字の一部の AI は当てない
 ('関係ない話', '船の竣工', array['造船・船舶']),
 ('もう付いている', 'DX', array['DX・サイバーポート']);
SQL
for i in 1 2; do $PSQL -f "$ROOT/docs/sql/news-topic-dx.sql" >/dev/null; done
q() { $PSQL -At -c "select array_to_string(topics, ',') from public.news_articles where title='$1'"; }
check "題名にあれば先頭" "DX・サイバーポート,港湾・ターミナル" "$(q '港のサイバーポート連携が拡大')"
check "まとめにあれば後ろ" "運賃・市況,DX・サイバーポート" "$(q '運賃の話')"
check "人事・その他は外す" "DX・サイバーポート" "$(q '人事の話')"
check "3 つあれば 3 つ目と入れ替え" "運賃・市況,航路・サービス,DX・サイバーポート" "$(q '三つある')"
check "英字の一部の AI は当てない" "物流・倉庫" "$(q 'MAIL と CHAIN の話')"
check "関係ない記事はそのまま" "造船・船舶" "$(q '関係ない話')"
check "付いている記事はそのまま" "DX・サイバーポート" "$(q 'もう付いている')"
check "2 回流しても控えは 4 件" "4" "$($PSQL -At -c 'select count(*) from public.news_topic_backup_dx')"
$PSQL -c "update public.news_articles a set topics = b.topics_before from public.news_topic_backup_dx b where a.id = b.id;"
check "元に戻せる" "港湾・ターミナル|人事・その他" "$(q '港のサイバーポート連携が拡大')|$(q '人事の話')"
echo "$PASS 項目 OK / $FAIL 件 NG"; [ "$FAIL" = 0 ]
