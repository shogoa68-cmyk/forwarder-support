-- =====================================================================
-- carrier_cancel_policies: 船会社のキャンセル規定（リンク集の会社カードに表示・2026-12）
-- =====================================================================
-- 目的：
--   船会社ごとのキャンセル規定（いつキャンセルしたら → いくらかかるか）をチームで共有する。
--   1 社に複数の規定を持てる（輸出／輸入、FCL／リーファーなど＝ scope で区別）。
--   原文（source_text）と、AI が作った表の下書きを人が直した内容（summary）を持つ。
--   status：'ai'＝AI の下書きのまま（人が確かめていない）／'confirmed'＝人が確かめた。
--   変更は carrier_cancel_policy_history にトリガーで自動で残る（だれが・いつ・前と後）。
--
-- 実行方法：Supabase ダッシュボード → SQL Editor に貼り付けて Run（何度流しても安全）。
-- 前提：チーム判定関数 public.is_team_member() があること。
-- =====================================================================

create table if not exists public.carrier_cancel_policies (
  id             uuid primary key default gen_random_uuid(),
  carrier        text not null,                 -- 会社名（リンク集の carrier と同じ書き方）
  scope          text,                          -- 当てはまる範囲（例：輸出 FCL・リーファー）
  effective_from date,                          -- 適用開始日
  source_text    text,                          -- 原文（貼り付けた文）
  source_url     text,                          -- 原文の場所（船会社のページ・http/https のみ画面で受け付け）
  summary        jsonb not null default '{}'::jsonb,   -- {summary, rows:[{when,fee,note}], notes:[], basis:[]}
  status         text not null default 'ai' check (status in ('ai', 'confirmed')),
  confirmed_by   text,
  confirmed_at   timestamptz,
  created_by     text,
  created_at     timestamptz not null default now(),
  updated_by     text,
  updated_at     timestamptz not null default now()
);
create index if not exists idx_cancel_pol_carrier on public.carrier_cancel_policies (carrier);

create table if not exists public.carrier_cancel_policy_history (
  id          uuid primary key default gen_random_uuid(),
  policy_id   uuid,
  carrier     text,
  action      text not null,                    -- INSERT / UPDATE / DELETE
  changed_by  text,
  changed_at  timestamptz not null default now(),
  old_data    jsonb,
  new_data    jsonb
);
create index if not exists idx_cancel_pol_hist on public.carrier_cancel_policy_history (policy_id, changed_at desc);

create or replace function public.log_cancel_policy_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare actor text;
begin
  actor := auth.jwt() ->> 'email';
  if (tg_op = 'INSERT') then
    new.created_by := coalesce(new.created_by, actor); new.updated_by := actor; new.updated_at := now();
    insert into public.carrier_cancel_policy_history (policy_id, carrier, action, changed_by, new_data)
      values (new.id, new.carrier, 'INSERT', actor, to_jsonb(new));
    return new;
  elsif (tg_op = 'UPDATE') then
    new.updated_by := actor; new.updated_at := now();
    insert into public.carrier_cancel_policy_history (policy_id, carrier, action, changed_by, old_data, new_data)
      values (new.id, new.carrier, 'UPDATE', actor, to_jsonb(old), to_jsonb(new));
    return new;
  else
    insert into public.carrier_cancel_policy_history (policy_id, carrier, action, changed_by, old_data)
      values (old.id, old.carrier, 'DELETE', actor, to_jsonb(old));
    return old;
  end if;
end $$;

drop trigger if exists trg_cancel_policy_ins_upd on public.carrier_cancel_policies;
create trigger trg_cancel_policy_ins_upd before insert or update on public.carrier_cancel_policies
  for each row execute function public.log_cancel_policy_change();
drop trigger if exists trg_cancel_policy_del on public.carrier_cancel_policies;
create trigger trg_cancel_policy_del after delete on public.carrier_cancel_policies
  for each row execute function public.log_cancel_policy_change();

grant select, insert, update, delete on public.carrier_cancel_policies to authenticated;
grant select on public.carrier_cancel_policy_history to authenticated;

alter table public.carrier_cancel_policies enable row level security;
alter table public.carrier_cancel_policy_history enable row level security;

drop policy if exists "team read cancel policies" on public.carrier_cancel_policies;
create policy "team read cancel policies" on public.carrier_cancel_policies
  for select using (public.is_team_member());
drop policy if exists "team write cancel policies" on public.carrier_cancel_policies;
create policy "team write cancel policies" on public.carrier_cancel_policies
  for all using (public.is_team_member()) with check (public.is_team_member());

-- 履歴は読むだけ（書くのはトリガー＝security definer だけ）
drop policy if exists "team read cancel policy history" on public.carrier_cancel_policy_history;
create policy "team read cancel policy history" on public.carrier_cancel_policy_history
  for select using (public.is_team_member());
