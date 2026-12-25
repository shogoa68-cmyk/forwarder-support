-- 🔍 書類の食い違いチェック（2026-12・js/quote/doc-check.js・ai-ocr の docCheck）
--   案件チャットの［📎 書類］で、札を付けた書類（インボイス・パッキングリスト・SI・B/L など）を選んで見比べる。
--   ① ai_usage_log の action に 'docCheck' を足す（使った量を記録し、人ごと・チームの月の上限に数える）
--   ② ops_doc_fields：AI が書類から読んだ「比べるための欄」を書類ごとに 1 つ覚える（同じ書類を何度も AI に送らない）。
--      中身は画面で伏せ字を元の名前に戻してから保存する（元の書類と同じくチームの中だけで見る）。書類の札を消すと一緒に消える
--   ③ ops_doc_checks：見比べた記録（どの書類を・いつ・だれが・食い違いの数・［問題なし］［相手に確認する］の判断）
--   ops-mail.sql の ⑰（ops_mail_docs）のあとに実行する（ai-usage-mail-ask.sql の 'mailAsk' も含む）。何度流しても同じ結果。
-- ================================================================
-- ①
alter table public.ai_usage_log drop constraint if exists ai_usage_log_action_check;
alter table public.ai_usage_log add constraint ai_usage_log_action_check check (action in ('read', 'readText', 'ask', 'readCard', 'term', 'readDates', 'readRoute', 'readRemarks', 'readTasks', 'guessHs', 'translateJe', 'readShipDoc', 'readCancel', 'mailAi', 'mailSummary', 'newsAsk', 'factCheck', 'salesPitch', 'readOldQuote', 'webProfile', 'mailAsk', 'docCheck'));

-- ②
create table if not exists public.ops_doc_fields (
  doc_id   uuid        primary key references public.ops_mail_docs (id) on delete cascade,
  fields   jsonb       not null default '{}'::jsonb check (pg_column_size(fields) <= 200000),
  how      text        not null default 'text' check (how in ('text', 'image', 'hand')),   -- text＝文字を伏せて送った／image＝黒く塗った画像を送った／hand＝人が直した
  model    text        not null default '' check (char_length(model) <= 60),
  read_by  text,
  read_at  timestamptz not null default now()
);
create or replace function public.ops_doc_fields_touch() returns trigger language plpgsql as $$
begin
  new.read_by := auth.jwt() ->> 'email'; new.read_at := now();
  return new;
end $$;
drop trigger if exists ops_doc_fields_touch on public.ops_doc_fields;
create trigger ops_doc_fields_touch before insert or update on public.ops_doc_fields for each row execute function public.ops_doc_fields_touch();

-- ③
create table if not exists public.ops_doc_checks (
  id          uuid        primary key default gen_random_uuid(),
  target      text        not null check (length(target) between 3 and 200),   -- 案件（ops_chat.target と同じ）
  doc_ids     uuid[]      not null check (cardinality(doc_ids) between 2 and 12),
  summary     jsonb       not null default '{}'::jsonb check (pg_column_size(summary) <= 20000),     -- {diff, minor, ok}
  same        jsonb       not null default '{}'::jsonb check (pg_column_size(same) <= 50000),        -- 言いかえの AI の判断（もう一度聞かないため）
  decisions   jsonb       not null default '{}'::jsonb check (pg_column_size(decisions) <= 50000),   -- {項目: {v:'ok'|'ask', by, at}}
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists idx_ops_doc_checks_target on public.ops_doc_checks (target, created_at desc);
create or replace function public.ops_doc_checks_touch() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.created_by := auth.jwt() ->> 'email'; new.created_at := now();
  else new.target := old.target; new.doc_ids := old.doc_ids; new.created_by := old.created_by; new.created_at := old.created_at; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists ops_doc_checks_touch on public.ops_doc_checks;
create trigger ops_doc_checks_touch before insert or update on public.ops_doc_checks for each row execute function public.ops_doc_checks_touch();

alter table public.ops_doc_fields enable row level security;
alter table public.ops_doc_checks enable row level security;
do $$
declare w text := case when to_regprocedure('public.can_write_team_data()') is not null then ' and public.can_write_team_data()' else '' end;
  t text;
begin
  foreach t in array array['ops_doc_fields', 'ops_doc_checks'] loop
    execute format('drop policy if exists "%s select" on public.%I', t, t);
    execute format('create policy "%s select" on public.%I for select to authenticated using (public.is_team_member())', t, t);
    execute format('drop policy if exists "%s insert" on public.%I', t, t);
    execute format('create policy "%s insert" on public.%I for insert to authenticated with check (public.is_team_member()%s)', t, t, w);
    execute format('drop policy if exists "%s update" on public.%I', t, t);
    execute format('create policy "%s update" on public.%I for update to authenticated using (public.is_team_member()%s) with check (public.is_team_member()%s)', t, t, w, w);
    execute format('drop policy if exists "%s delete" on public.%I', t, t);
    execute format('create policy "%s delete" on public.%I for delete to authenticated using (public.is_team_member()%s)', t, t, w);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
