-- 📰 業界ニュース分析：記事の既読・未読（ユーザーごと）と閲覧数
--   ・docs/sql/industry-news.sql の後に、Supabase の SQL Editor で実行する（何度流しても安全）。
--   ・だれが読んだかは本人にしか見えない（チームに見せるのは「閲覧 N 回・N 人」の数だけ＝news_read_summary）。
--   ・書き込みは関数 news_mark_read／news_mark_unread だけ（表へ直接は書けない＝人の名前・回数をごまかせない）。
--   ・同じ人が 30 分以内に開き直したときは、閲覧数を増やさない（数え過ぎを防ぐ）。
--   ・「未読に戻す」は既読の印を外すだけで、閲覧数は残る。

create table if not exists public.news_reads (
  article_id  uuid not null references public.news_articles(id) on delete cascade,
  user_email  text not null,
  is_read     boolean not null default true,
  views       integer not null default 0 check (views >= 0),
  first_at    timestamptz not null default now(),
  last_at     timestamptz,
  primary key (article_id, user_email)
);
create index if not exists news_reads_user on public.news_reads (user_email);

alter table public.news_reads enable row level security;
revoke all on public.news_reads from anon, authenticated;
grant select on public.news_reads to authenticated;

drop policy if exists news_reads_own_read on public.news_reads;
create policy news_reads_own_read on public.news_reads for select to authenticated
  using (public.is_team_member() and user_email = lower(coalesce(auth.jwt() ->> 'email', '')));

-- 既読にする。p_view=true（記事を開いた）なら閲覧数を 1 増やす（30 分以内の開き直しは数えない）。
--   p_view=false（「すべて既読にする」）は印だけ付け、閲覧数は増やさない。1 回 500 件まで。
create or replace function public.news_mark_read(p_ids uuid[], p_view boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me text := lower(coalesce(auth.jwt() ->> 'email', '')); n integer;
begin
  if not public.is_team_member() or me = '' then return jsonb_build_object('ok', false, 'error', 'member'); end if;
  if p_ids is null or cardinality(p_ids) = 0 then return jsonb_build_object('ok', true, 'n', 0); end if;
  if cardinality(p_ids) > 500 then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
  insert into public.news_reads as r (article_id, user_email, is_read, views, last_at)
    select a.id, me, true, case when p_view then 1 else 0 end, case when p_view then now() end
    from public.news_articles a where a.id = any(p_ids)
  on conflict (article_id, user_email) do update set
    is_read = true,
    views   = r.views + case when p_view and (r.last_at is null or r.last_at < now() - interval '30 minutes') then 1 else 0 end,
    last_at = case when p_view and (r.last_at is null or r.last_at < now() - interval '30 minutes') then now() else r.last_at end;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'n', n);
end $$;
revoke all on function public.news_mark_read(uuid[], boolean) from public, anon;
grant execute on function public.news_mark_read(uuid[], boolean) to authenticated;

-- 未読に戻す（既読の印だけ外す・閲覧数は残す）
create or replace function public.news_mark_unread(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if not public.is_team_member() or me = '' then return jsonb_build_object('ok', false, 'error', 'member'); end if;
  update public.news_reads set is_read = false where article_id = p_id and user_email = me;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.news_mark_unread(uuid) from public, anon;
grant execute on function public.news_mark_unread(uuid) to authenticated;

-- チーム全体の閲覧数（名前は出さない）。p_since より後の掲載日の記事が対象。
--   返す：{ ok, counts: [{a: 記事 id, v: 閲覧回数, u: 読んだ人数}] }
create or replace function public.news_read_summary(p_since date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team_member() then return jsonb_build_object('ok', false, 'error', 'member'); end if;
  return jsonb_build_object('ok', true, 'counts', coalesce((
    select jsonb_agg(jsonb_build_object('a', x.article_id, 'v', x.v, 'u', x.u))
    from (select r.article_id, sum(r.views)::int v, count(*) filter (where r.views > 0)::int u
          from public.news_reads r join public.news_articles a on a.id = r.article_id
          where p_since is null or a.pub_date >= p_since
          group by r.article_id) x), '[]'::jsonb));
end $$;
revoke all on function public.news_read_summary(date) from public, anon;
grant execute on function public.news_read_summary(date) to authenticated;
