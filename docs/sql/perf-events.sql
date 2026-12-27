-- ============================================================
-- ⏱ アプリの速さの記録（名前なし）— 2026-12
-- ------------------------------------------------------------
-- 目的：実際に使っている端末で、起動・画面の切り替え・固まった操作に何ミリ秒かかったかを記録し、
--       遅くなった所に気づく（js/perf-track.js・週 1 回の速さの点検）。
-- 決まり：
--   ・だれの操作かは記録しない（email・ユーザー ID の列は無い）。端末の種類（pc/tab/phone）と
--     だれの操作か（human/agent/test/unknown＝人の名前ではない）だけ。
--   ・記録するのは「どの画面・何の種類・何ミリ秒」だけ。見積・メールの中身は記録しない。
--   ・書くのは perf_record() だけ（チームメンバーのみ・1 回 100 件まで）。
--   ・読むのは管理者だけ、しかも集計の関数 perf_summary() だけ。
--   ・90 日より古い記録は perf_purge() が消す（pg_cron で毎日）。
-- 前提：is_team_member() と get_my_role()（allowed_emails.role）が作成済み。
-- 何度流しても安全（冪等）。
-- ============================================================

create table if not exists public.perf_events (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  dev     text not null default 'pc',      -- pc / tab / phone
  actor   text not null default 'unknown', -- human / agent / test / unknown
  kind    text not null,                   -- boot（起動）/ tab（画面の切り替え）/ long（固まった処理）/ slow（押してから反応まで遅かった操作）
  screen  text not null default '',        -- 画面（タブの id）
  name    text not null default '',        -- 細かい種類（boot＝dcl/load、tab＝first/again、slow＝click/keydown など）
  ms      int  not null default 0
);
alter table public.perf_events drop constraint if exists perf_events_kind_chk;
alter table public.perf_events add constraint perf_events_kind_chk check (kind in ('boot','tab','long','slow'));
alter table public.perf_events drop constraint if exists perf_events_dev_chk;
alter table public.perf_events add constraint perf_events_dev_chk check (dev in ('pc','tab','phone'));
alter table public.perf_events drop constraint if exists perf_events_actor_chk;
alter table public.perf_events add constraint perf_events_actor_chk check (actor in ('human','agent','test','unknown'));
create index if not exists perf_events_at_idx on public.perf_events (at);

alter table public.perf_events enable row level security;
revoke all on table public.perf_events from public, anon, authenticated;
revoke all on sequence public.perf_events_id_seq from public, anon, authenticated;

-- 書き込み（チームメンバーだけ・まとめて最大 100 件）
create or replace function public.perf_record(p_dev text, p_actor text, p_events jsonb)
returns int
language plpgsql security definer set search_path = public as $$
declare
  e jsonb; n int := 0; k text;
  act text := case when p_actor in ('human','agent','test') then p_actor else 'unknown' end;
  dv  text := case when p_dev in ('pc','tab','phone') then p_dev else 'pc' end;
begin
  if not coalesce(is_team_member(), false) then raise exception 'not a team member'; end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' then return 0; end if;
  if jsonb_array_length(p_events) > 100 then raise exception 'too many events'; end if;
  for e in select * from jsonb_array_elements(p_events) loop
    k := e->>'k';
    if k not in ('boot','tab','long','slow') then continue; end if;
    insert into public.perf_events (dev, actor, kind, screen, name, ms)
    values (
      dv, act, k,
      left(regexp_replace(coalesce(e->>'s', ''), '[^A-Za-z0-9_:.-]', '', 'g'), 40),
      left(regexp_replace(coalesce(e->>'n', ''), '[^A-Za-z0-9_:.-]', '', 'g'), 40),
      greatest(0, least(600000, coalesce((e->>'ms')::numeric, 0)))::int
    );
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.perf_record(text, text, jsonb) from public, anon;
grant execute on function public.perf_record(text, text, jsonb) to authenticated;

-- 集計（管理者だけ。週 1 回の点検は Supabase の管理画面側から表を直接集計する）：p_since 以降、種類×画面×細かい種類×端末ごとの件数と 50%・90%・最大（ミリ秒）。
-- p_actors（見る相手）は既定で人と「分からない」（AI とテストの操作を混ぜない）。
create or replace function public.perf_summary(p_since timestamptz default now() - interval '7 days',
                                               p_actors text[] default array['human','unknown'])
returns jsonb
language plpgsql security definer stable set search_path = public as $$
declare r jsonb;
begin
  if coalesce(get_my_role(), '') <> 'admin' then raise exception 'admin only'; end if;
  select coalesce(jsonb_agg(x order by x->>'kind', (x->>'n')::int desc), '[]'::jsonb) into r from (
    select jsonb_build_object(
      'kind', kind, 'screen', screen, 'name', name, 'dev', dev, 'n', count(*),
      'p50', round(percentile_cont(0.5) within group (order by ms))::int,
      'p90', round(percentile_cont(0.9) within group (order by ms))::int,
      'max', max(ms)) as x
    from public.perf_events
    where at >= p_since and (coalesce(array_length(p_actors, 1), 0) = 0 or actor = any(p_actors))
    group by kind, screen, name, dev
  ) q;
  return r;
end $$;
revoke all on function public.perf_summary(timestamptz, text[]) from public, anon;
grant execute on function public.perf_summary(timestamptz, text[]) to authenticated;

-- 90 日より古い記録を消す
create or replace function public.perf_purge() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.perf_events where at < now() - interval '90 days';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.perf_purge() from public, anon, authenticated;

do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'purge-perf-events';
  perform cron.schedule('purge-perf-events', '25 3 * * *', $c$select public.perf_purge();$c$);
exception when others then
  raise notice '掃除の予約は未設定です（pg_cron が無い）：%', sqlerrm;
end $$;

-- 元に戻す（やめるとき）：
--   select cron.unschedule('purge-perf-events');
--   drop function if exists public.perf_summary(timestamptz, text[]);
--   drop function if exists public.perf_record(text, text, jsonb);
--   drop function if exists public.perf_purge();
--   drop table if exists public.perf_events;
