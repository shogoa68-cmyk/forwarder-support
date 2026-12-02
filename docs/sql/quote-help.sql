-- 🆘 見積のヘルプ（進行中の見積を手伝ってほしいときに、ほかのメンバーへ知らせる）
-- 実行方法: Supabase ダッシュボード → SQL Editor に貼り付けて Run（何度実行しても同じ結果になる）
-- 前提: is_team_member()（チームメンバー判定）が作成済みであること
--
-- 1 つの案件に、進行中のヘルプは 1 件だけ（status = open／taken）。
--   open      … ヘルプを求めている（だれも名乗り出ていない）
--   taken     … だれかが「手伝う」と名乗り出た（helper）
--   done      … 発信した人が「解決」にした
--   cancelled … 発信した人が取り下げた
-- 書けるのはチームメンバーだけ。発信した人・手伝う人・日時はサーバーが決める（他人の名前では書けない）。
--   発信した人：ひと言の直し・解決・取り下げ（手伝う人を外して募集に戻すことも）
--   ほかの人  ：open → taken（自分が手伝う）だけ
--   手伝う人  ：taken → open（手伝いをやめる）だけ
-- 案件の本体（quote_presets）には書かないので、発信した人が編集中（ロック中）でも、ほかの人が名乗り出られる。
-- 画面は js/quote/help-req.js（ダッシュボードの専用の 1 行・案件カードの印・見積の画面の札・申し送りへの記録）。
-- この SQL を実行するまでは、ヘルプのボタンを押すと「サーバー側の準備がまだ」と出る（ほかの機能は動く）。

create extension if not exists pgcrypto;

create table if not exists public.quote_help (
  id          uuid        primary key default gen_random_uuid(),
  preset_id   text        not null check (length(preset_id) between 1 and 80),
  requester   text        not null,
  note        text        not null default '' check (length(note) <= 300),
  status      text        not null default 'open' check (status in ('open','taken','done','cancelled')),
  helper      text,
  created_at  timestamptz not null default now(),
  taken_at    timestamptz,
  closed_at   timestamptz,
  updated_at  timestamptz not null default now()
);
create unique index if not exists quote_help_one_active on public.quote_help (preset_id) where status in ('open','taken');
create index if not exists idx_quote_help_status on public.quote_help (status, created_at desc);

-- 発信：発信した人はログイン中の本人・状態は open・手伝う人は空
create or replace function public.quote_help_before_insert() returns trigger language plpgsql as $$
begin
  new.requester  := lower(coalesce(auth.jwt() ->> 'email', ''));
  if new.requester = '' then raise exception 'login required'; end if;
  new.status     := 'open';
  new.helper     := null;
  new.created_at := now();
  new.taken_at   := null;
  new.closed_at  := null;
  new.updated_at := now();
  new.note       := btrim(coalesce(new.note, ''));
  return new;
end $$;
drop trigger if exists trg_quote_help_ins on public.quote_help;
create trigger trg_quote_help_ins before insert on public.quote_help
  for each row execute function public.quote_help_before_insert();

-- 変更：だれが何をできるかをここで決める
create or replace function public.quote_help_before_update() returns trigger language plpgsql as $$
declare me text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  -- 変えられない列
  new.id := old.id; new.preset_id := old.preset_id; new.requester := old.requester; new.created_at := old.created_at;
  if old.status in ('done','cancelled') then raise exception 'help request is closed'; end if;
  if me = old.requester then
    -- 発信した人：ひと言・解決・取り下げ・募集に戻す
    if new.status not in ('open','taken','done','cancelled') then raise exception 'bad status'; end if;
    if new.status = 'taken' and old.status <> 'taken' then raise exception 'requester cannot take own request'; end if;
    if new.status = 'taken' then new.helper := old.helper; new.taken_at := old.taken_at; end if;
    if new.status = 'open' then new.helper := null; new.taken_at := null; end if;
    if new.status in ('done','cancelled') then new.helper := old.helper; new.taken_at := old.taken_at; new.closed_at := now(); end if;
    new.note := btrim(coalesce(new.note, ''));
  elsif old.status = 'open' and new.status = 'taken' then
    -- ほかの人：自分が手伝う
    new.helper := me; new.taken_at := now(); new.note := old.note; new.closed_at := null;
  elsif old.status = 'taken' and me = old.helper and new.status = 'open' then
    -- 手伝う人：手伝いをやめる
    new.helper := null; new.taken_at := null; new.note := old.note; new.closed_at := null;
  else
    raise exception 'not allowed';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_quote_help_upd on public.quote_help;
create trigger trg_quote_help_upd before update on public.quote_help
  for each row execute function public.quote_help_before_update();

alter table public.quote_help enable row level security;
revoke all on public.quote_help from anon;
revoke delete on public.quote_help from authenticated;   -- 記録は消さない（解決・取り下げで閉じる）
grant select, insert, update on public.quote_help to authenticated;

drop policy if exists "team members can read quote_help" on public.quote_help;
create policy "team members can read quote_help" on public.quote_help for select using (is_team_member());
drop policy if exists "team members can insert quote_help" on public.quote_help;
create policy "team members can insert quote_help" on public.quote_help for insert with check (is_team_member());
drop policy if exists "team members can update quote_help" on public.quote_help;
create policy "team members can update quote_help" on public.quote_help for update using (is_team_member()) with check (is_team_member());
