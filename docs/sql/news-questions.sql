-- ============================================================
-- 📰 業界ニュース分析：チームの質問と答えを残す（「💬 質問する」の履歴）
--
-- ・docs/sql/industry-news.sql の後に、Supabase の SQL Editor で実行する（何度流しても安全）。
-- ・書き込むのは Edge Function「news-ask」だけ（サーバーの鍵 service_role で書く）。
--   画面（メンバー）からは書けない＝AI が本当に答えた内容だけが残る。
-- ・読めるのはチームメンバー全員。消せるのは聞いた本人と管理者。
-- ・トークン（AI が読んだ・書いた文字の量）と、その料金の目安（米ドル）も一緒に残す。
-- ・答えは業界紙の記事をもとにしているので、この表にだけ置く（リポジトリには入れない）。
-- ・org_id は将来のマルチテナント用（いまは null）。
-- ============================================================
create table if not exists public.news_questions (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid,
  question       text not null check (length(btrim(question)) > 0 and length(question) <= 600),
  answer         text not null default '' check (length(answer) <= 5000),
  sources        jsonb not null default '[]'::jsonb,   -- 根拠にした記事の id（文字の配列）
  followups      jsonb not null default '[]'::jsonb,   -- 続けて聞けそうな質問（文字の配列）
  asked_by       text not null default '',             -- 聞いた人（メール・小文字）
  model          text not null default '',             -- 答えた AI のモデル
  input_tokens   integer not null default 0,           -- 読んだ量（キャッシュから読んだ分は含まない）
  output_tokens  integer not null default 0,           -- 書いた量
  cache_read     integer not null default 0,           -- キャッシュから読んだ量
  cache_write    integer not null default 0,           -- キャッシュに書いた量
  cost_usd       numeric(12,6),                        -- 料金の目安（米ドル・分からないモデルは null）
  created_at     timestamptz not null default now()
);
create index if not exists news_questions_created on public.news_questions (created_at desc);

alter table public.news_questions enable row level security;
revoke all on public.news_questions from anon, authenticated;
grant select, delete on public.news_questions to authenticated;

drop policy if exists news_questions_read on public.news_questions;
create policy news_questions_read on public.news_questions for select to authenticated
  using (public.is_team_member());
drop policy if exists news_questions_delete on public.news_questions;
create policy news_questions_delete on public.news_questions for delete to authenticated
  using (public.is_team_member() and (asked_by = lower(coalesce(auth.jwt() ->> 'email', '')) or coalesce(public.get_my_role(), 'member') = 'admin'));

-- トークンと料金の合計（今月・全期間）。一覧は本文なしで読むので、合計はここで数える。
create or replace function public.news_question_usage()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare m jsonb; a jsonb;
begin
  if not public.is_team_member() then return jsonb_build_object('ok', false, 'error', 'member'); end if;
  select jsonb_build_object('n', count(*), 'in', coalesce(sum(input_tokens + cache_read + cache_write), 0), 'out', coalesce(sum(output_tokens), 0), 'usd', coalesce(sum(cost_usd), 0))
    into m from public.news_questions where created_at >= date_trunc('month', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
  select jsonb_build_object('n', count(*), 'in', coalesce(sum(input_tokens + cache_read + cache_write), 0), 'out', coalesce(sum(output_tokens), 0), 'usd', coalesce(sum(cost_usd), 0))
    into a from public.news_questions;
  return jsonb_build_object('ok', true, 'month', m, 'all', a);
end $$;
revoke all on function public.news_question_usage() from public, anon;
grant execute on function public.news_question_usage() to authenticated;

-- Edge Function（サーバーの鍵 service_role）が書き込めるように。
-- 新しい Supabase のプロジェクトでは、新しい表に service_role の権限が自動で付かないことがあるため、明示して付ける。
grant select, insert, update, delete on public.news_questions to service_role;
