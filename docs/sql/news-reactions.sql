-- 📰 業界ニュース分析：記事へのフィードバック（👍 役に立った／👀 気になる／💼 お客様に話した／👎 関係ない）
--   ・docs/sql/industry-news.sql の後に、Supabase の SQL Editor で実行する（何度流しても安全）。
--   ・チームの関心を「人数だけ」で見せるため、だれが押したかは本人にしか見えない（集計は関数 news_reaction_summary だけ）。
--   ・「お客様に話した」のメモは、名前を付けずにチームで共有する（メモにお客様名を書くかは本人の判断）。
--   ・org_id は将来のマルチテナント用（いまは null）。

create table if not exists public.news_reactions (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid,
  article_id  uuid not null references public.news_articles(id) on delete cascade,
  user_email  text not null,
  kind        text not null check (kind in ('useful', 'watch', 'talked', 'skip')),
  note        text check (note is null or length(note) <= 200),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (article_id, user_email, kind)
);
create index if not exists news_reactions_article on public.news_reactions (article_id);

-- だれが押したかは、ログインしている本人のメールで決める（他人の名前では書けない）
create or replace function public.news_reactions_stamp() returns trigger language plpgsql as $$
begin
  if current_user in ('anon', 'authenticated') then
    new.user_email := lower(coalesce(auth.jwt() ->> 'email', ''));
    if tg_op = 'UPDATE' then
      new.article_id := old.article_id; new.kind := old.kind; new.created_at := old.created_at;
    end if;
  else
    new.user_email := lower(new.user_email);
  end if;
  if new.kind <> 'talked' then new.note := null; end if;
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists news_reactions_stamp on public.news_reactions;
create trigger news_reactions_stamp before insert or update on public.news_reactions
  for each row execute function public.news_reactions_stamp();

alter table public.news_reactions enable row level security;
revoke all on public.news_reactions from anon, authenticated;
grant select, insert, delete on public.news_reactions to authenticated;
grant update (note) on public.news_reactions to authenticated;

drop policy if exists news_reactions_own_read on public.news_reactions;
create policy news_reactions_own_read on public.news_reactions for select to authenticated
  using (public.is_team_member() and user_email = lower(coalesce(auth.jwt() ->> 'email', '')));
drop policy if exists news_reactions_own_insert on public.news_reactions;
create policy news_reactions_own_insert on public.news_reactions for insert to authenticated
  with check (public.is_team_member() and user_email = lower(coalesce(auth.jwt() ->> 'email', '')));
drop policy if exists news_reactions_own_update on public.news_reactions;
create policy news_reactions_own_update on public.news_reactions for update to authenticated
  using (public.is_team_member() and user_email = lower(coalesce(auth.jwt() ->> 'email', '')))
  with check (user_email = lower(coalesce(auth.jwt() ->> 'email', '')));
drop policy if exists news_reactions_own_delete on public.news_reactions;
create policy news_reactions_own_delete on public.news_reactions for delete to authenticated
  using (public.is_team_member() and user_email = lower(coalesce(auth.jwt() ->> 'email', '')));

-- チーム全体の集計（人数だけ・名前は出さない）。p_since より後の掲載日の記事が対象。
--   返す：{ counts: [{a: 記事 id, k: 種類, n: 人数}], talked: [{a: 記事 id, note: メモ, at: 日時}] }
create or replace function public.news_reaction_summary(p_since date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team_member() then return jsonb_build_object('ok', false, 'error', 'member'); end if;
  return jsonb_build_object(
    'ok', true,
    'counts', coalesce((
      select jsonb_agg(jsonb_build_object('a', x.article_id, 'k', x.kind, 'n', x.n))
      from (select r.article_id, r.kind, count(*) n from public.news_reactions r
            join public.news_articles a on a.id = r.article_id
            where p_since is null or a.pub_date >= p_since
            group by r.article_id, r.kind) x), '[]'::jsonb),
    'talked', coalesce((
      select jsonb_agg(jsonb_build_object('a', y.article_id, 'note', y.note, 'at', y.updated_at) order by y.updated_at desc)
      from (select r.article_id, r.note, r.updated_at from public.news_reactions r
            join public.news_articles a on a.id = r.article_id
            where r.kind = 'talked' and r.note is not null and (p_since is null or a.pub_date >= p_since)
            order by r.updated_at desc limit 200) y), '[]'::jsonb));
end $$;
revoke all on function public.news_reaction_summary(date) from public, anon;
grant execute on function public.news_reaction_summary(date) to authenticated;
