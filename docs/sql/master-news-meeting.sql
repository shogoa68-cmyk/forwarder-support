-- マスターの「ニュース」に種類「🤝 面談」（meeting）を足す（2026-12）
-- 実行方法: Supabase ダッシュボード → SQL Editor に貼り付けて Run（何度実行しても同じ結果になる）
-- 前提: docs/sql/master-news.sql を実行済み（表 master_news がある）
-- 変えるのは「種類として入れてよい値」の決まり（check 制約）だけ。表・データ・権限は変えない。
alter table public.master_news drop constraint if exists master_news_kind_check;
alter table public.master_news add constraint master_news_kind_check check (kind in ('news', 'move', 'contact', 'org', 'terms', 'internal', 'meeting', 'other'));
