-- ============================================================
-- 📖 用語集：AI の下書きの印と、ファクトチェック（⭕ 合っている／❌ 間違いがある）
--
-- ・docs/sql/glossary.sql のあとに、Supabase の SQL Editor で実行する（何度流しても安全）。
-- ・AI の下書きは Edge Function「news-ask」の {action:'term'} が作る（使った量は ai_usage_log に残る＝
--   docs/sql/ai-usage.sql をもう一度流して「term」を足す）。
-- ・glossary_terms.ai_draft＝AI が作成を支援した用語（一度付いたら外れない）。ai_model＝使ったモデル。
-- ・glossary_checks＝用語ごと・人ごとに 1 行の確認（⭕＝ok／❌＝ng・ひと言のメモ）。
--   読める＝チームメンバー全員／書ける・直す・消す＝本人だけ（閲覧のみの人は書けない）。
--   だれの確認かと日時は、トリガーがサーバーで決める（画面からごまかせない）。
-- ============================================================
alter table public.glossary_terms add column if not exists ai_draft boolean not null default false;
alter table public.glossary_terms add column if not exists ai_model text not null default '';

-- 一度 AI の印が付いた用語は、直しても印を外さない（人が書き直しても「AI が支援した」ことは残す）
create or replace function public.glossary_terms_ai_keep()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.ai_draft then new.ai_draft := true; if coalesce(new.ai_model, '') = '' then new.ai_model := old.ai_model; end if; end if;
  new.ai_model := left(coalesce(new.ai_model, ''), 60);
  return new;
end; $$;
drop trigger if exists glossary_terms_ai_keep on public.glossary_terms;
create trigger glossary_terms_ai_keep before update on public.glossary_terms
  for each row execute function public.glossary_terms_ai_keep();

create table if not exists public.glossary_checks (
  id          uuid primary key default gen_random_uuid(),
  term_id     uuid not null references public.glossary_terms(id) on delete cascade,
  user_email  text not null default '',
  verdict     text not null check (verdict in ('ok', 'ng')),
  note        text not null default '' check (length(note) <= 300),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists glossary_checks_one on public.glossary_checks (term_id, user_email);

create or replace function public.glossary_checks_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
declare me text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if tg_op = 'INSERT' then
    new.user_email := me; new.created_at := now();
  else
    new.user_email := old.user_email; new.term_id := old.term_id; new.created_at := old.created_at;
  end if;
  new.note := btrim(coalesce(new.note, ''));
  new.updated_at := now();
  return new;
end; $$;
drop trigger if exists glossary_checks_stamp on public.glossary_checks;
create trigger glossary_checks_stamp before insert or update on public.glossary_checks
  for each row execute function public.glossary_checks_stamp();

alter table public.glossary_checks enable row level security;
revoke all on public.glossary_checks from anon, authenticated;
grant select, insert, delete on public.glossary_checks to authenticated;
grant update (verdict, note) on public.glossary_checks to authenticated;

drop policy if exists glossary_checks_read on public.glossary_checks;
create policy glossary_checks_read on public.glossary_checks for select to authenticated
  using (public.is_team_member());
drop policy if exists glossary_checks_insert on public.glossary_checks;
create policy glossary_checks_insert on public.glossary_checks for insert to authenticated
  with check (public.is_team_member() and coalesce(public.get_my_role(), 'member') <> 'viewer');
drop policy if exists glossary_checks_update on public.glossary_checks;
create policy glossary_checks_update on public.glossary_checks for update to authenticated
  using (public.is_team_member() and coalesce(public.get_my_role(), 'member') <> 'viewer' and user_email = lower(coalesce(auth.jwt() ->> 'email', '')))
  with check (public.is_team_member() and coalesce(public.get_my_role(), 'member') <> 'viewer' and user_email = lower(coalesce(auth.jwt() ->> 'email', '')));
drop policy if exists glossary_checks_delete on public.glossary_checks;
create policy glossary_checks_delete on public.glossary_checks for delete to authenticated
  using (public.is_team_member() and user_email = lower(coalesce(auth.jwt() ->> 'email', '')));

-- AI 用の使った量（ai_usage_log）に「term」を足す（ai-usage.sql を実行済みのとき）
do $$ begin
  if to_regclass('public.ai_usage_log') is not null then
    alter table public.ai_usage_log drop constraint if exists ai_usage_log_action_check;
    alter table public.ai_usage_log add constraint ai_usage_log_action_check check (action in ('read', 'readText', 'ask', 'readCard', 'term'));
  end if;
end $$;
