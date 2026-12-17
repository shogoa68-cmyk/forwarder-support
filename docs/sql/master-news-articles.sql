-- 業界ニュースの記事を、お客様・サブコン・代理店の「ニュース」に紐づける（2026-12）
-- 実行方法: Supabase ダッシュボード → SQL Editor に貼り付けて Run（何度実行しても同じ結果になる）
-- 前提: master-news.sql・master-agent.sql・industry-news.sql（news_articles）を実行済み
--
-- ① master_news.article_id：業界ニュースの記事（news_articles.id）から「📌 ニュースに残す」したときの記事の id。
--    人が書いたニュースは空。残すのは見出し・日付・記事の id だけ（有料記事の本文・要約は写さない）。
--    同じ会社に同じ記事を 2 回残さない（部分一意索引）。記事が消えても残したニュースは残す（外部キーは付けない）。
-- ② master_news_dismiss：候補に出た記事を「✕ 関係ない」にした記録（会社ごと・記事ごと）。チームで共有し、候補に二度と出さない。

alter table public.master_news add column if not exists article_id uuid;
create unique index if not exists uq_master_news_article on public.master_news (field, name, article_id) where article_id is not null;

create table if not exists public.master_news_dismiss (
  id           uuid        primary key default gen_random_uuid(),
  field        text        not null check (field in ('sv', 'customer', 'agent')),
  name         text        not null,
  article_id   uuid        not null,
  dismissed_by text,
  created_at   timestamptz not null default now(),
  unique (field, name, article_id)
);
alter table public.master_news_dismiss enable row level security;
grant select, insert, delete on public.master_news_dismiss to authenticated;

drop policy if exists "team members can read master_news_dismiss" on public.master_news_dismiss;
create policy "team members can read master_news_dismiss" on public.master_news_dismiss
  for select using (is_team_member());
drop policy if exists "team members can insert master_news_dismiss" on public.master_news_dismiss;
create policy "team members can insert master_news_dismiss" on public.master_news_dismiss
  for insert with check (is_team_member() and dismissed_by = (auth.jwt() ->> 'email'));
drop policy if exists "team members can delete master_news_dismiss" on public.master_news_dismiss;
create policy "team members can delete master_news_dismiss" on public.master_news_dismiss
  for delete using (is_team_member());

-- 閲覧だけの人（viewer）は書けない（write-guards.sql を流してあるときだけ・他の表と同じ）
do $$
begin
  if to_regprocedure('public.can_write_team_data()') is not null then
    execute 'drop policy if exists "viewer_readonly_insert" on public.master_news_dismiss';
    execute 'create policy "viewer_readonly_insert" on public.master_news_dismiss as restrictive for insert to authenticated with check (public.can_write_team_data())';
    execute 'drop policy if exists "viewer_readonly_delete" on public.master_news_dismiss';
    execute 'create policy "viewer_readonly_delete" on public.master_news_dismiss as restrictive for delete to authenticated using (public.can_write_team_data())';
  end if;
end $$;

-- マスターの種類を変える関数（master-agent.sql の master_move_kind）を、記事の紐づけに合わせて差し替える
--   ・移す先に同じ記事がもう残してあれば、移す元の方を消してから移す（同じ記事が 2 つにならない・一意索引で止まらない）
--   ・「関係ない」の記録も一緒に移す
create or replace function public.master_move_kind(p_from text, p_to text, p_value text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare n_att int := 0; n_news int := 0;
begin
  if not (public.is_team_member() and public.get_my_role() = 'admin') then
    raise exception 'admin only';
  end if;
  if p_from not in ('sv','agent','customer') or p_to not in ('sv','agent','customer') or p_from = p_to or coalesce(trim(p_value), '') = '' then
    raise exception 'bad args';
  end if;
  update public.master_attachments set field = p_to where field = p_from and value = p_value;
  get diagnostics n_att = row_count;
  delete from public.master_news a where a.field = p_from and a.name = p_value and a.article_id is not null
    and exists (select 1 from public.master_news b where b.field = p_to and b.name = p_value and b.article_id = a.article_id);
  update public.master_news set field = p_to where field = p_from and name = p_value;
  get diagnostics n_news = row_count;
  delete from public.master_news_dismiss a where a.field = p_from and a.name = p_value
    and exists (select 1 from public.master_news_dismiss b where b.field = p_to and b.name = p_value and b.article_id = a.article_id);
  update public.master_news_dismiss set field = p_to where field = p_from and name = p_value;
  return jsonb_build_object('attachments', n_att, 'news', n_news);
end;
$$;

notify pgrst, 'reload schema';
