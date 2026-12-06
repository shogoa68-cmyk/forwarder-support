-- ============================================================================
-- 業界ニュース：取り込み済みの記事に、テーマ「DX・サイバーポート」を付け直す（2026-12・1 回だけ流す）
-- ----------------------------------------------------------------------------
-- 使い方：Supabase の SQL Editor にこのファイル全体を貼って Run。何度流しても安全（付いている記事は飛ばす）。
-- 判定：題名・3 行まとめ・要点・営業での使い方 に、次の言葉があれば DX の記事とみなす（本文は見ない＝広すぎるため）。
--   サイバーポート／Cyber Port／DX／デジタル／電子化／ペーパーレス／システム連携・導入・新システム／
--   データ連携・データ共有／ブロックチェーン／AI・人工知能／API／EDI／IoT／NACCS／電子 B/L・電子船荷証券／オンライン化
-- 付け方：
--   ・題名に言葉がある記事 → 「DX・サイバーポート」をいちばん先頭（＝その記事の主なテーマ）にする
--   ・まとめ・要点だけにある記事 → 後ろに足す（テーマは 3 つまで。いっぱいなら 3 つ目と入れ替え）
--   ・「人事・その他」は、ほかのテーマが付くので外す
-- 元のテーマは表 news_topic_backup_dx に控える（いちばん下の「元に戻す」で戻せる）。
-- ============================================================================

create table if not exists public.news_topic_backup_dx (
  id            uuid primary key,
  topics_before text[] not null,
  changed_at    timestamptz not null default now()
);
alter table public.news_topic_backup_dx enable row level security;   -- 方針なし＝画面からは読めない・書けない
revoke all on public.news_topic_backup_dx from anon, authenticated;

with kw as (
  select '(サイバーポート|サイバー・ポート|デジタル|電子化|ペーパーレス|システム連携|システム導入|新システム|データ連携|データ共有|ブロックチェーン|人工知能|電子船荷証券|電子B/L|電子Ｂ／Ｌ|オンライン化|(^|[^A-Za-z])(DX|AI|API|EDI|IoT|NACCS)([^A-Za-z]|$))' as re
), hit as (
  select a.id, a.topics,
         (a.title ~ kw.re or a.title ~* 'cyber ?port') as in_title,
         array_remove(a.topics, '人事・その他') as rest
  from public.news_articles a, kw
  where not ('DX・サイバーポート' = any(a.topics))
    and ( (a.title || ' ' || a.summary || ' ' || a.points::text || ' ' || a.sales_angle) ~ kw.re
       or (a.title || ' ' || a.summary || ' ' || a.points::text || ' ' || a.sales_angle) ~* 'cyber ?port')
), bk as (
  insert into public.news_topic_backup_dx (id, topics_before)
  select id, topics from hit
  on conflict (id) do nothing
  returning id
)
update public.news_articles a
   set topics = case
         when h.in_title then array['DX・サイバーポート'] || h.rest[1:2]
         when cardinality(h.rest) < 3 then h.rest || array['DX・サイバーポート']
         else h.rest[1:2] || array['DX・サイバーポート'] end,
       updated_at = now()
  from hit h
 where a.id = h.id;

-- 結果の確かめ（件数だけ）：
select count(*) as "DX・サイバーポートの記事" from public.news_articles where 'DX・サイバーポート' = any(topics);

-- ----------------------------------------------------------------------------
-- 元に戻す（必要なときだけ、下の 2 行の先頭の -- を外して流す）
-- update public.news_articles a set topics = b.topics_before, updated_at = now() from public.news_topic_backup_dx b where a.id = b.id;
-- delete from public.news_topic_backup_dx;
-- ----------------------------------------------------------------------------
