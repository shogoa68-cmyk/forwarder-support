-- ============================================================
-- 📈 使われ方の記録（操作ログ・名前なし）— 2026-12
-- ------------------------------------------------------------
-- 目的：画面のどこを押したか・どの欄に入力したか・どの画面へ移ったかを
--       名前なしで記録し、UI の改善に使う（js/ux-track.js・js/ux-analysis.js）。
-- 決まり：
--   ・だれの操作かは記録しない（email・ユーザー ID の列は無い）。
--     1 回のページの開き直しごとに変わる番号（sid）だけを持つ。
--   ・入力した中身（金額・お客様名・文章）は記録しない。欄の名前だけ。
--   ・書くのは ux_record() だけ（チームメンバーのみ・1 回 200 件まで・数字は 9 に置き換える）。
--   ・読むのは管理者だけ、しかも集計の関数 ux_summary() だけ（1 件ずつの記録は誰も読めない）。
--   ・90 日より古い記録は ux_purge() が消す（pg_cron で毎日）。
--   ・だれの操作か（actor）を 1 つ持つ（2026-12-13 追加）：human（人）／agent（AI）／test（自動テスト）／
--     unknown（分からない＝この列を足す前の記録と、古い画面から送られた記録）。人の名前ではない。
--     分析は既定で human と unknown を見る（AI とテストの操作を、初心者のつまずきの集計に混ぜないため）。
--     この列を足す版にするときは、このファイルをもう一度丸ごと流せばよい（冪等）。
-- 前提：is_team_member() と get_my_role()（allowed_emails.role）が作成済み。
-- 何度流しても安全（冪等）。
-- ============================================================

create table if not exists public.ux_events (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  sid     text not null,                 -- ページを開くたびに変わる乱数（人とは結び付かない）
  dev     text not null default 'pc',    -- pc / tab / phone
  visit   int  not null default 0,       -- そのページの中で何回目の画面か
  t_ms    int  not null default 0,       -- ページを開いてからの経過（ミリ秒）
  kind    text not null,                 -- view / click / input / step
  screen  text not null default '',      -- 画面（タブの id など）
  area    text not null default '',      -- 画面の中の場所（セクションの id など）
  ekey    text not null default '',      -- 部品の目印（id・data-field・関数名など）
  label   text not null default ''       -- 部品の名前（ボタンの文字・欄の名前）
);
alter table public.ux_events drop constraint if exists ux_events_kind_chk;
alter table public.ux_events add constraint ux_events_kind_chk check (kind in ('view','click','input','step'));
alter table public.ux_events drop constraint if exists ux_events_dev_chk;
alter table public.ux_events add constraint ux_events_dev_chk check (dev in ('pc','tab','phone'));
create index if not exists ux_events_at_idx on public.ux_events (at);
create index if not exists ux_events_sid_idx on public.ux_events (sid, visit, t_ms);

-- だれの操作か（2026-12-13）。今までの記録は unknown になる
alter table public.ux_events add column if not exists actor text not null default 'unknown';
alter table public.ux_events drop constraint if exists ux_events_actor_chk;
alter table public.ux_events add constraint ux_events_actor_chk check (actor in ('human','agent','test','unknown'));

alter table public.ux_events enable row level security;
-- 直接の読み書きは誰にもさせない（関数だけ）
revoke all on table public.ux_events from public, anon, authenticated;
revoke all on sequence public.ux_events_id_seq from public, anon, authenticated;

-- 文字のそろえ方：長さを切る・数字を 9 に・メール／URL らしいものは捨てる
create or replace function public.ux_clean(p text, n int) returns text
language sql immutable as $$
  select case
    when p is null then ''
    when p ~* '(@|https?://|www\.)' then ''
    else left(regexp_replace(regexp_replace(p, '[0-9０-９]', '9', 'g'), '\s+', ' ', 'g'), n)
  end
$$;

-- 目印（id・関数名など）は数字を残す（画面の部品の名前で、入力の中身ではない）
create or replace function public.ux_clean_key(p text, n int) returns text
language sql immutable as $$
  select case
    when p is null then ''
    when p ~* '(@|https?://|www\.)' then ''
    else left(regexp_replace(p, '\s+', ' ', 'g'), n)
  end
$$;

-- 書き込み（チームメンバーだけ・まとめて最大 200 件）
-- p_actor：human／agent／test（それ以外・省略は unknown）。p_actor を送らない古い画面からの記録は unknown。
-- 引数の違う古い ux_record(text, text, jsonb) が残ると、呼ぶ側の窓口（PostgREST）がどちらを呼ぶか決められないので消す
drop function if exists public.ux_record(text, text, jsonb);
create or replace function public.ux_record(p_sid text, p_dev text, p_events jsonb, p_actor text default 'unknown')
returns int
language plpgsql security definer set search_path = public as $$
declare
  e jsonb; n int := 0; k text;
  act text := case when p_actor in ('human','agent','test') then p_actor else 'unknown' end;
begin
  if not coalesce(is_team_member(), false) then raise exception 'not a team member'; end if;
  if p_sid is null or p_sid !~ '^[A-Za-z0-9_-]{8,40}$' then raise exception 'bad sid'; end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' then return 0; end if;
  if jsonb_array_length(p_events) > 200 then raise exception 'too many events'; end if;
  for e in select * from jsonb_array_elements(p_events) loop
    k := e->>'k';
    if k not in ('view','click','input','step') then continue; end if;
    insert into public.ux_events (sid, dev, visit, t_ms, kind, screen, area, ekey, label, actor)
    values (
      p_sid,
      case when p_dev in ('pc','tab','phone') then p_dev else 'pc' end,
      greatest(0, least(100000, coalesce((e->>'v')::int, 0))),
      greatest(0, least(2000000000, coalesce((e->>'t')::bigint, 0)))::int,
      k,
      public.ux_clean(e->>'s', 60),
      public.ux_clean(e->>'a', 60),
      public.ux_clean_key(e->>'x', 80),
      public.ux_clean(e->>'l', 60),
      act
    );
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.ux_record(text, text, jsonb, text) from public, anon;
grant execute on function public.ux_record(text, text, jsonb, text) to authenticated;

-- 集計（管理者だけ）：p_since 以降・p_screen（空＝すべて）・p_actors（見る相手。空・null＝すべて）
-- 既定は人と「分からない」（AI とテストの操作を混ぜない）。古い画面は p_actors を送らないので既定になる。
drop function if exists public.ux_summary(timestamptz, text);
create or replace function public.ux_summary(p_since timestamptz default now() - interval '30 days', p_screen text default '',
                                             p_actors text[] default array['human','unknown'])
returns jsonb
language plpgsql security definer stable set search_path = public as $$
declare
  r jsonb;
  scr text := coalesce(p_screen, '');
  acts text[] := coalesce(p_actors, '{}');
begin
  if coalesce(get_my_role(), '') <> 'admin' then raise exception 'admin only'; end if;
  with ev as (
    select * from public.ux_events where at >= p_since
      and (cardinality(acts) = 0 or actor = any(acts))
  ), vis as (               -- 画面に来た 1 回ずつ（sid × visit）
    select sid, visit, min(screen) filter (where kind = 'view') as screen,
           min(t_ms) as t0, max(t_ms) as t1, min(dev) as dev
    from ev group by sid, visit
  ), vis2 as (
    select v.*, lead(t0) over (partition by sid order by visit) as tnext,
           lead(screen) over (partition by sid order by visit) as nxt
    from vis v where screen is not null
  ), sel as (               -- 見る画面の中の記録
    select e.* from ev e join vis2 v using (sid, visit)
    where scr = '' or v.screen = scr
  ), firsts as (            -- 画面に来て最初に押したもの
    select distinct on (sid, visit) sid, visit, ekey, label, area
    from sel where kind = 'click' order by sid, visit, t_ms
  )
  select jsonb_build_object(
    'since', p_since,
    'screen', scr,
    'actors', to_jsonb(acts),
    'actorCounts', coalesce((select jsonb_object_agg(actor, n) from (
        select actor, count(*) as n from public.ux_events where at >= p_since group by actor) q), '{}'::jsonb),
    'events', (select count(*) from sel),
    'sessions', (select count(distinct sid) from sel),
    'screens', coalesce((select jsonb_agg(x order by x->>'views' desc) from (
        select jsonb_build_object('screen', screen, 'views', count(*), 'sessions', count(distinct sid),
               'medianSec', round((percentile_cont(0.5) within group (order by greatest(coalesce(tnext, t1) - t0, 0)) / 1000.0)::numeric, 1),
               'phone', count(*) filter (where dev = 'phone')) as x
        from vis2 group by screen) q), '[]'::jsonb),
    'firstClicks', coalesce((select jsonb_agg(x order by (x->>'n')::int desc) from (
        select jsonb_build_object('key', ekey, 'label', max(label), 'area', max(area), 'n', count(*)) as x
        from firsts group by ekey order by count(*) desc limit 15) q), '[]'::jsonb),
    'visitsWithClick', (select count(*) from firsts),
    'visits', (select count(*) from vis2 where scr = '' or screen = scr),
    'topClicks', coalesce((select jsonb_agg(x order by (x->>'n')::int desc) from (
        select jsonb_build_object('key', ekey, 'label', max(label), 'area', max(area), 'n', count(*), 'sessions', count(distinct sid)) as x
        from sel where kind = 'click' group by ekey order by count(*) desc limit 40) q), '[]'::jsonb),
    'clickKeys', coalesce((select jsonb_agg(distinct ekey) from sel where kind = 'click'), '[]'::jsonb),
    'inputs', coalesce((select jsonb_agg(x order by (x->>'n')::int desc) from (
        select jsonb_build_object('key', ekey, 'label', max(label), 'area', max(area), 'n', count(*),
               'redo', count(*) - count(distinct (sid, visit))) as x
        from sel where kind = 'input' group by ekey order by count(*) desc limit 40) q), '[]'::jsonb),
    'flows', coalesce((select jsonb_agg(x order by (x->>'n')::int desc) from (
        select jsonb_build_object('from', screen, 'to', nxt, 'n', count(*)) as x
        from vis2 where nxt is not null and nxt <> screen and (scr = '' or screen = scr)
        group by screen, nxt order by count(*) desc limit 20) q), '[]'::jsonb),
    'steps', coalesce((select jsonb_object_agg(label, n) from (
        select ekey as label, count(distinct sid) as n from ev where kind = 'step' group by ekey) q), '{}'::jsonb)
  ) into r;
  return r;
end $$;
revoke all on function public.ux_summary(timestamptz, text, text[]) from public, anon;
grant execute on function public.ux_summary(timestamptz, text, text[]) to authenticated;

-- 90 日より古い記録を消す
create or replace function public.ux_purge() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.ux_events where at < now() - interval '90 days';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.ux_purge() from public, anon, authenticated;

-- 毎日 3:20（UTC）に掃除（pg_cron が使えない環境では、この節だけ飛ばしてよい）
do $$ begin
  create extension if not exists pg_cron;
exception when others then
  raise notice 'pg_cron を有効にできませんでした（Database → Extensions でオンにしてから、もう一度この節を流してください）';
end $$;
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'purge-ux-events';
  perform cron.schedule('purge-ux-events', '20 3 * * *', $c$select public.ux_purge();$c$);
exception when others then
  raise notice '掃除の予約は未設定です（pg_cron が無い）：%', sqlerrm;
end $$;

-- 元に戻す（やめるとき）：
--   drop function if exists public.ux_summary(timestamptz, text, text[]);
--   drop function if exists public.ux_record(text, text, jsonb, text);
--   drop function if exists public.ux_purge();
--   drop function if exists public.ux_clean(text, int);
--   drop function if exists public.ux_clean_key(text, int);
--   drop table if exists public.ux_events;
