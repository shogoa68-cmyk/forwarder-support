-- ホーム画面の「マイ機能」の並び（アカウントごと・2026-11・js/home.js）
-- 1 人 1 行。本人の行だけ読める・書ける。何度流しても安全。
-- 未実行の間は、画面はこの端末（localStorage fwd.home_v1）に保存して動く。
create table if not exists public.user_home (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  items      jsonb not null default '[]'::jsonb,   -- 並び順の配列（例 ["calc","vessel/cycut"]）
  intro_done boolean not null default false,       -- 最初の案内の帯を閉じたか
  updated_at timestamptz not null default now()
);

alter table public.user_home enable row level security;

drop policy if exists user_home_own_select on public.user_home;
create policy user_home_own_select on public.user_home for select to authenticated using (user_id = auth.uid());
drop policy if exists user_home_own_insert on public.user_home;
create policy user_home_own_insert on public.user_home for insert to authenticated with check (user_id = auth.uid());
drop policy if exists user_home_own_update on public.user_home;
create policy user_home_own_update on public.user_home for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists user_home_own_delete on public.user_home;
create policy user_home_own_delete on public.user_home for delete to authenticated using (user_id = auth.uid());

-- 大きさの上限（タイルは 60 個まで）と更新日時
create or replace function public.user_home_guard() returns trigger language plpgsql as $$
begin
  if jsonb_typeof(new.items) <> 'array' or jsonb_array_length(new.items) > 60 then
    raise exception 'items must be an array of at most 60';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists user_home_guard on public.user_home;
create trigger user_home_guard before insert or update on public.user_home for each row execute function public.user_home_guard();

grant select, insert, update, delete on public.user_home to authenticated;
