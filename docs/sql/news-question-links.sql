-- 業界ニュースの「💬 質問する」の質問と答え（news_questions）を、お客様・サブコン・代理店のマスターに紐づける（2026-12）
-- 実行方法: Supabase ダッシュボード → SQL Editor に貼り付けて Run（何度実行しても同じ結果になる）
-- 前提: news-questions.sql（news_questions）・master-news-articles.sql（master_news_dismiss・master_move_kind）を実行済み
--
-- 1 件＝「この質問は、この会社のため」という印。1 つの質問を何社にも付けられる。
-- 紐づけは質問の文とは別に、アプリの中だけで保存する（お客様の名前は AI に送らない）。
-- 質問が消えたら、その紐づけも一緒に消える（on delete cascade）。

create table if not exists public.news_question_links (
  id           uuid        primary key default gen_random_uuid(),
  question_id  uuid        not null references public.news_questions(id) on delete cascade,
  field        text        not null check (field in ('customer', 'sv', 'agent')),
  name         text        not null check (length(btrim(name)) > 0 and length(name) <= 200),
  linked_by    text,
  created_at   timestamptz not null default now(),
  unique (question_id, field, name)
);
create index if not exists idx_news_question_links_name on public.news_question_links (field, name);

alter table public.news_question_links enable row level security;
grant select, insert, delete on public.news_question_links to authenticated;

drop policy if exists "team members can read news_question_links" on public.news_question_links;
create policy "team members can read news_question_links" on public.news_question_links
  for select using (is_team_member());
drop policy if exists "team members can insert news_question_links" on public.news_question_links;
create policy "team members can insert news_question_links" on public.news_question_links
  for insert with check (is_team_member() and linked_by = (auth.jwt() ->> 'email'));
drop policy if exists "team members can delete news_question_links" on public.news_question_links;
create policy "team members can delete news_question_links" on public.news_question_links
  for delete using (is_team_member());

-- 閲覧だけの人（viewer）は書けない（write-guards.sql を流してあるときだけ・他の表と同じ）
do $$
begin
  if to_regprocedure('public.can_write_team_data()') is not null then
    execute 'drop policy if exists "viewer_readonly_insert" on public.news_question_links';
    execute 'create policy "viewer_readonly_insert" on public.news_question_links as restrictive for insert to authenticated with check (public.can_write_team_data())';
    execute 'drop policy if exists "viewer_readonly_delete" on public.news_question_links';
    execute 'create policy "viewer_readonly_delete" on public.news_question_links as restrictive for delete to authenticated using (public.can_write_team_data())';
  end if;
end $$;

-- マスターの種類を変える関数（master_move_kind）を差し替え、質問の紐づけも一緒に動かす（master-news-articles.sql の版＋紐づけ）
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
  delete from public.news_question_links a where a.field = p_from and a.name = p_value
    and exists (select 1 from public.news_question_links b where b.field = p_to and b.name = p_value and b.question_id = a.question_id);
  update public.news_question_links set field = p_to where field = p_from and name = p_value;
  return jsonb_build_object('attachments', n_att, 'news', n_news);
end;
$$;

notify pgrst, 'reload schema';
