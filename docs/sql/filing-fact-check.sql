-- ============================================================
-- 🔎 ファイリングルールの AI ファクトチェック（2026-12）
--   「📡 ファイリングルール」タブで、管理者が AI（ウェブ検索つき）に記載を確かめさせた結果と実行日を残す。
--   画面：フォワーダー支援/js/filing-factcheck.js ／ AI：Edge Function ai-ocr の action:'factCheck'
--   ・だれでも（チームメンバー）結果と実行日を見られる。書けるのは管理者だけ（自分の名前で）。
--   ・使った量はチームの分として ai_usage_log に記録（used_by は空・action='factCheck'）。
--   何度流しても同じ結果になる形（冪等）。
-- ============================================================
create table if not exists public.fact_checks (
  id          bigserial primary key,
  page        text not null default 'filing' check (page ~ '^[a-z][a-z0-9_-]{1,40}$'),   -- どのページか（今は filing だけ）
  checked_at  timestamptz not null default now(),
  checked_by  text not null default lower(coalesce(auth.jwt() ->> 'email', '')),
  model       text not null default '',
  cost_usd    numeric(10,4),
  result      jsonb not null default '{}'::jsonb   -- {topics:[{key,name,summary,items:[{regime,field,page,verdict,finding,fix,sources}],error}], counts:{ok,changed,unclear}}
);
create index if not exists fact_checks_page_at on public.fact_checks (page, checked_at desc);

alter table public.fact_checks enable row level security;
drop policy if exists fact_checks_read on public.fact_checks;
create policy fact_checks_read on public.fact_checks for select to authenticated using (public.is_team_member());
drop policy if exists fact_checks_insert on public.fact_checks;
create policy fact_checks_insert on public.fact_checks for insert to authenticated
  with check (coalesce(public.get_my_role(), 'member') = 'admin' and checked_by = lower(coalesce(auth.jwt() ->> 'email', '')));
drop policy if exists fact_checks_delete on public.fact_checks;
create policy fact_checks_delete on public.fact_checks for delete to authenticated using (coalesce(public.get_my_role(), 'member') = 'admin');
revoke all on public.fact_checks from anon;
grant select, insert, delete on public.fact_checks to authenticated;
grant usage, select on sequence public.fact_checks_id_seq to authenticated;

-- 使った量の記録に「factCheck」を足す（ai-usage.sql と同じ一覧）
alter table public.ai_usage_log drop constraint if exists ai_usage_log_action_check;
alter table public.ai_usage_log add constraint ai_usage_log_action_check check (action in ('read', 'readText', 'ask', 'readCard', 'term', 'readDates', 'readRoute', 'readRemarks', 'readTasks', 'guessHs', 'translateJe', 'readShipDoc', 'readCancel', 'mailAi', 'mailSummary', 'newsAsk', 'factCheck'));
