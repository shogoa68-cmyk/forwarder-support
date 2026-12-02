-- ============================================================
-- ⚙️ チームの設定（app_settings）— いまは「📇 名刺を AI で読む」の利用開始の確認（ai_card_gate）だけに使う
--
-- ・Supabase の SQL Editor で実行する（何度流しても安全）。
-- ・1 行＝1 つの設定（key）。中身は value（jsonb）。
-- ・読めるのはチームメンバー全員。書けるのは管理者だけ（作る・直す・消す）。
-- ・最後に直した人・日時はトリガーがサーバー側で決める（画面からごまかせない）。
-- ・ai_card_gate の value の形：{"items": {"<確認の id>": {"by": "メール", "at": "日時"}, …}}
--     確認の一覧（id）は supabase/functions/ai-ocr/logic.ts の CARD_GATE_IDS と、画面の js/master-card.js の GATE と同じ。
--     Edge Function「ai-ocr」は、すべての id がそろっているときだけ名刺の読み取り（readCard）を受け付ける（画面の鍵とは別に、サーバーでも止める）。
-- ============================================================
create table if not exists public.app_settings (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]{1,62}$'),
  value       jsonb not null default '{}'::jsonb,
  updated_by  text not null default '',
  updated_at  timestamptz not null default now()
);

alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
grant select, insert, update, delete on public.app_settings to authenticated;

drop policy if exists app_settings_read on public.app_settings;
create policy app_settings_read on public.app_settings for select to authenticated
  using (public.is_team_member());
drop policy if exists app_settings_insert on public.app_settings;
create policy app_settings_insert on public.app_settings for insert to authenticated
  with check (public.is_team_member() and coalesce(public.get_my_role(), 'member') = 'admin');
drop policy if exists app_settings_update on public.app_settings;
create policy app_settings_update on public.app_settings for update to authenticated
  using (public.is_team_member() and coalesce(public.get_my_role(), 'member') = 'admin')
  with check (public.is_team_member() and coalesce(public.get_my_role(), 'member') = 'admin');
drop policy if exists app_settings_delete on public.app_settings;
create policy app_settings_delete on public.app_settings for delete to authenticated
  using (public.is_team_member() and coalesce(public.get_my_role(), 'member') = 'admin');

-- 最後に直した人・日時はサーバーが決める
create or replace function public.app_settings_stamp() returns trigger language plpgsql as $$
begin
  new.updated_by := lower(coalesce(auth.jwt() ->> 'email', ''));
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists app_settings_stamp on public.app_settings;
create trigger app_settings_stamp before insert or update on public.app_settings
  for each row execute function public.app_settings_stamp();
