-- ローカルチャージの型（船会社 × 港）を「チームの型」として保存する表（2026-12）
--   js/quote/lc-pattern.js が読み書きする。自動の型（過去の見積から数えたもの）は保存せず、
--   ［✓ チームの型として保存］を押したときだけ 1 行できる。
--   direction : 'export'（積み港で分ける）／'import'（揚げ港で分ける）
--   carrier   : 船会社（そろえた名前・大文字）
--   port      : 港（そろえた名前・大文字）
--   items     : [{ nm, un, pc, pp, cat, k }]  項目・単位・仕入通貨・仕入単価・カテゴリ・出た見積数
--   登録・変更・削除はチームの人なら誰でも（2026-12 ユーザーの判断・諸チャージ管理と同じ）。
-- 何度流しても同じ結果になる。

create table if not exists public.local_charge_patterns (
  id          uuid primary key default gen_random_uuid(),
  direction   text not null check (direction in ('export', 'import')),
  carrier     text not null,
  port        text not null,
  items       jsonb not null default '[]'::jsonb,
  note        text,
  created_by  text,
  updated_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (direction, carrier, port)
);

alter table public.local_charge_patterns enable row level security;

drop policy if exists "team members can read local_charge_patterns"   on public.local_charge_patterns;
drop policy if exists "team members can insert local_charge_patterns" on public.local_charge_patterns;
drop policy if exists "team members can update local_charge_patterns" on public.local_charge_patterns;
drop policy if exists "team members can delete local_charge_patterns" on public.local_charge_patterns;

create policy "team members can read local_charge_patterns"   on public.local_charge_patterns for select using (is_team_member());
create policy "team members can insert local_charge_patterns" on public.local_charge_patterns for insert with check (is_team_member());
create policy "team members can update local_charge_patterns" on public.local_charge_patterns for update using (is_team_member()) with check (is_team_member());
create policy "team members can delete local_charge_patterns" on public.local_charge_patterns for delete using (is_team_member());
