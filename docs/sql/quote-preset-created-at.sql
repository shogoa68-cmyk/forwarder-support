-- =====================================================================
-- quote_presets：作成日時（created_at）の列を追加
-- =====================================================================
-- 目的：
--   ・ダッシュボードの並び替えに「作成日（新しい順／古い順）」を足すため、
--     案件を作った日時を持つ列を用意する（今までは updated_at しか無かった）。
--
-- 既存の案件について：
--   ・本当の作成日時は残っていないため、分かる範囲でいちばん古い日時
--     （更新者の履歴 editors の最古の at と updated_at の早いほう）を入れる。
--   ・これから作る案件は、既定値 now() で正しい作成日時が入る。
--
-- 実行方法：
--   Supabase ダッシュボード → SQL Editor に貼り付けて Run。
--   （何度流しても安全なように IF NOT EXISTS / where created_at is null で冪等化）
--
-- 前提：
--   ・既存テーブル public.quote_presets が存在すること
--   ・アプリ（cloud.js）は列が無いあいだも動く（作成日の並びは更新日で代用）
-- =====================================================================

-- 1) created_at 列（まずは空で足す＝既存行に「今」が入らないように）------
alter table public.quote_presets
  add column if not exists created_at timestamptz;

comment on column public.quote_presets.created_at is
  '案件を作った日時。列を足す前の案件は、更新の記録のいちばん古い日時（だいたいの作成日）';

-- 2) 既存案件のだいたいの作成日時 ---------------------------------------
update public.quote_presets p
set created_at = least(
  coalesce(p.updated_at, now()),
  coalesce((
    select min((e ->> 'at')::timestamptz)
    from jsonb_array_elements(case when jsonb_typeof(p.editors) = 'array' then p.editors else '[]'::jsonb end) e
    where (e ->> 'at') ~ '^\d{4}-\d{2}-\d{2}'
  ), coalesce(p.updated_at, now()))
)
where p.created_at is null;

-- 3) これから作る案件は自動で入る ---------------------------------------
alter table public.quote_presets
  alter column created_at set default now();

-- 一覧の「作成日順」用の索引
create index if not exists quote_presets_created_at_idx
  on public.quote_presets (created_at desc);
