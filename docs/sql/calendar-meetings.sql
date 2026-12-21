-- 📅 カレンダーの「🗓 面談」予定（2026-12）
-- お客様・サブコン・代理店との面談の予定をチームで共有する。1 件＝1 回の面談。
-- 実行方法: Supabase ダッシュボード → SQL Editor に貼り付けて Run（何度実行しても同じ結果になる）
-- 前提: is_team_member()（チームメンバー判定）が作成済みであること
--
-- masters：つなぐマスター（何社でも）。JSON の配列 [{"field":"customer"|"sv"|"agent","name":"マスターの代表名"}]
-- method：やり方（visit＝訪問／come＝来社／online＝オンライン／phone＝電話／other＝その他・空も可）
-- start_time／end_time：始まりと終わりの時刻（任意。空なら終日の予定）
-- 面談のあとの記録は master_news（種類 meeting＝🤝 面談）に書く。予定と記録は「同じ会社・同じ日」でつなげて見せる（列は持たない）

create table if not exists public.calendar_meetings (
  id          uuid        primary key default gen_random_uuid(),
  meet_date   date        not null,
  start_time  time,
  end_time    time,
  title       text        not null,
  method      text        check (method is null or method in ('visit', 'come', 'online', 'phone', 'other')),
  place       text,
  attendees   text,          -- 当社の出席者（自由に書く）
  note        text,
  masters     jsonb       not null default '[]'::jsonb,
  color       text,
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_by  text,
  updated_at  timestamptz not null default now()
);
create index if not exists idx_cal_meet_date on public.calendar_meetings (meet_date);
create index if not exists idx_cal_meet_masters on public.calendar_meetings using gin (masters);

alter table public.calendar_meetings enable row level security;
grant select, insert, update, delete on public.calendar_meetings to authenticated;

drop policy if exists "team select cal_meet" on public.calendar_meetings;
create policy "team select cal_meet" on public.calendar_meetings
  for select using (public.is_team_member());
drop policy if exists "team insert cal_meet" on public.calendar_meetings;
create policy "team insert cal_meet" on public.calendar_meetings
  for insert with check (public.is_team_member());
drop policy if exists "team update cal_meet" on public.calendar_meetings;
create policy "team update cal_meet" on public.calendar_meetings
  for update using (public.is_team_member()) with check (public.is_team_member());
drop policy if exists "team delete cal_meet" on public.calendar_meetings;
create policy "team delete cal_meet" on public.calendar_meetings
  for delete using (public.is_team_member());
