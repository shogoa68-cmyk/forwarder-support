-- ============================================================
-- 🔔 メンバーどうしのメンション（@名前）の知らせ（2026-12）
-- 実行方法: Supabase ダッシュボード → SQL Editor に貼り付けて Run（何度流しても同じ結果になる）
-- 前提: is_team_member()（チームメンバー判定）と allowed_emails が作成済み
--
-- 案件チャットの書き込み（ops_chat の note）・見積の申し送り（quote_comments）に「@名前」を書くと、
-- 画面（js/mentions.js）が、書いた本文の保存のあとに、相手 1 人につき 1 行をここへ入れる。
-- 相手はヘッダーの 🔔 で件数・一覧を見て、押すとその場所へ飛ぶ（ブラウザの通知も出せる）。
--
-- 守り：
--   入れる … チームメンバーだけ。書いた人（from_email）・日時はサーバーが決める（他人の名前では送れない）。
--            相手（to_email）は名簿（allowed_emails）にいる人だけ・自分あては入れない。
--   読む   … 自分あてだけ（ほかの人あてのメンションは見えない）
--   変える … 自分あての「見た」（seen_at）だけ。ほかの列は変えられない
--   消す   … 自分あてだけ
--   90 日より古いものは team_mentions_purge() が消す（pg_cron で毎日）。
-- 通信量：画面は「自分あて・まだ見ていない分」を小さな列だけ読む（1 分ごと・裏のタブは 5 分ごと）。
-- ============================================================

create extension if not exists pgcrypto;

create table if not exists public.team_mentions (
  id          uuid        primary key default gen_random_uuid(),
  to_email    text        not null check (length(to_email) between 3 and 200),
  from_email  text        not null default '',
  src         text        not null check (src in ('chat', 'comment')),   -- chat＝案件チャットの書き込み／comment＝見積の申し送り
  target      text        not null check (length(target) between 1 and 200),   -- chat＝案件チャットの target（q:… / j:…）／comment＝見積の id
  ref_id      text        check (ref_id is null or length(ref_id) <= 80),   -- 書き込みの id（あれば）
  label       text        not null default '' check (length(label) <= 120),   -- 案件の名前（一覧に出す）
  snippet     text        not null default '' check (length(snippet) <= 300),   -- 本文の頭
  created_at  timestamptz not null default now(),
  seen_at     timestamptz
);
create index if not exists idx_team_mentions_to on public.team_mentions (to_email, seen_at, created_at desc);

-- 入れる：書いた人・日時はサーバーが決める。相手は名簿にいる人・自分以外
create or replace function public.team_mentions_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare me text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if me = '' then raise exception 'login required'; end if;
  new.from_email := me;
  new.to_email   := lower(btrim(coalesce(new.to_email, '')));
  if new.to_email = me then raise exception 'cannot mention yourself'; end if;
  if not exists (select 1 from public.allowed_emails a where lower(a.email) = new.to_email) then
    raise exception 'not a team member';
  end if;
  new.created_at := now();
  new.seen_at    := null;
  new.label      := left(btrim(coalesce(new.label, '')), 120);
  new.snippet    := left(btrim(coalesce(new.snippet, '')), 300);
  return new;
end $$;
drop trigger if exists trg_team_mentions_ins on public.team_mentions;
create trigger trg_team_mentions_ins before insert on public.team_mentions
  for each row execute function public.team_mentions_before_insert();

-- 変える：「見た」だけ（ほかの列は元のまま）
create or replace function public.team_mentions_before_update() returns trigger language plpgsql as $$
begin
  new.id := old.id; new.to_email := old.to_email; new.from_email := old.from_email; new.src := old.src;
  new.target := old.target; new.ref_id := old.ref_id; new.label := old.label; new.snippet := old.snippet;
  new.created_at := old.created_at;
  if new.seen_at is not null and new.seen_at > now() then new.seen_at := now(); end if;
  return new;
end $$;
drop trigger if exists trg_team_mentions_upd on public.team_mentions;
create trigger trg_team_mentions_upd before update on public.team_mentions
  for each row execute function public.team_mentions_before_update();

alter table public.team_mentions enable row level security;
revoke all on public.team_mentions from anon;
revoke truncate, references, trigger on public.team_mentions from authenticated;
grant select, insert, update, delete on public.team_mentions to authenticated;

drop policy if exists "read own mentions" on public.team_mentions;
create policy "read own mentions" on public.team_mentions for select to authenticated
  using (to_email = lower(coalesce(auth.jwt() ->> 'email', '')));
drop policy if exists "team members can mention" on public.team_mentions;
create policy "team members can mention" on public.team_mentions for insert to authenticated
  with check (public.is_team_member());
drop policy if exists "mark own mentions seen" on public.team_mentions;
create policy "mark own mentions seen" on public.team_mentions for update to authenticated
  using (to_email = lower(coalesce(auth.jwt() ->> 'email', '')))
  with check (to_email = lower(coalesce(auth.jwt() ->> 'email', '')));
drop policy if exists "delete own mentions" on public.team_mentions;
create policy "delete own mentions" on public.team_mentions for delete to authenticated
  using (to_email = lower(coalesce(auth.jwt() ->> 'email', '')));

-- 掃除：90 日より古いもの
create or replace function public.team_mentions_purge() returns integer
language sql security definer set search_path = public as $$
  with d as (delete from public.team_mentions where created_at < now() - interval '90 days' returning 1)
  select count(*)::int from d
$$;
revoke all on function public.team_mentions_purge() from public, anon, authenticated;

do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'purge-team-mentions';
  perform cron.schedule('purge-team-mentions', '35 3 * * *', $c$select public.team_mentions_purge();$c$);
exception when others then
  raise notice '掃除の予約は未設定です（pg_cron が無い）：%', sqlerrm;
end $$;

-- 元に戻す（やめるとき）：
--   select cron.unschedule('purge-team-mentions');
--   drop function if exists public.team_mentions_purge();
--   drop table if exists public.team_mentions;
--   drop function if exists public.team_mentions_before_insert();
--   drop function if exists public.team_mentions_before_update();
