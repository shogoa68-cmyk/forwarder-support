-- 案件の優先度（自分だけの優先度・2026-12・js/quote/case-priority.js）
-- ダッシュボードで、案件ごとに 高（1）／中（2）／低（3）を付ける。付けていない案件は行を持たない（＝なし）。
-- 1 人 × 1 案件で 1 行。本人の行だけ読める・書ける（ほかのメンバーには見えない・チーム共有はしない）。
-- 実行方法: Supabase ダッシュボード → SQL Editor に貼り付けて Run（何度実行しても同じ結果になる）
-- 未実行の間は、画面はこの端末（localStorage fwd.casePrio_v1）に保存して動く。
-- 実行後にログインすると、この端末に付けていた優先度はアカウントへ移す（アカウントに無い分だけ）。

create table if not exists public.user_case_priority (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  preset_id  text not null check (length(preset_id) between 1 and 80),
  priority   smallint not null check (priority between 1 and 3),   -- 1＝高・2＝中・3＝低
  updated_at timestamptz not null default now(),
  primary key (user_id, preset_id)
);

alter table public.user_case_priority enable row level security;

drop policy if exists user_case_priority_own_select on public.user_case_priority;
create policy user_case_priority_own_select on public.user_case_priority for select to authenticated using (user_id = auth.uid());
drop policy if exists user_case_priority_own_insert on public.user_case_priority;
create policy user_case_priority_own_insert on public.user_case_priority for insert to authenticated with check (user_id = auth.uid());
drop policy if exists user_case_priority_own_update on public.user_case_priority;
create policy user_case_priority_own_update on public.user_case_priority for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists user_case_priority_own_delete on public.user_case_priority;
create policy user_case_priority_own_delete on public.user_case_priority for delete to authenticated using (user_id = auth.uid());

-- 持ち主はいつもログイン中の本人・更新日時はサーバーが決める・1 人 3000 件まで
create or replace function public.user_case_priority_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  new.user_id := auth.uid();
  new.updated_at := now();
  if tg_op = 'INSERT' and (select count(*) from public.user_case_priority where user_id = new.user_id and preset_id <> new.preset_id) >= 3000 then
    raise exception 'too many priorities (max 3000)';
  end if;
  return new;
end $$;
drop trigger if exists user_case_priority_guard on public.user_case_priority;
create trigger user_case_priority_guard before insert or update on public.user_case_priority
  for each row execute function public.user_case_priority_guard();

revoke all on public.user_case_priority from anon;
grant select, insert, update, delete on public.user_case_priority to authenticated;
