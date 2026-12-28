-- ============================================================
-- 🧪 テスト運用（2026-12・ユーザーの依頼「案件にテストのラベルを付け、完了したらレポート」）
--
-- ① ops_test_cases     … 🧪 テストの札を付けた案件（1 案件 1 行）と、完了したときに作ったレポート
-- ② ops_summary_votes  … 📝 まとめへの［👍 役に立った／👎 ずれている］（人ごと・まとめの版ごとに 1 つ）
-- ③ ai_usage_log.target … AI の使った量に「どの案件の分か」の名札（受け口 ops-mail-in が書く）
-- ④ ops_test_report()   … 案件のレポートの数字をサーバーで数えて返す（中身の文は返さない＝通信量が小さい）
--
-- ・Supabase の SQL Editor で実行する（何度流しても安全）。
-- ・前提：is_team_member()・get_my_role()・ops_chat・ops_change_log・ops_mailboxes・ai_usage_log が作成済み。
-- ============================================================

-- ---------- ① テストの札 ----------
create table if not exists public.ops_test_cases (
  key         text        primary key check (key ~ '^[qj]:[0-9a-f-]{36}$'),   -- 案件：q:<見積 id>／j:<進行 id>
  title       text        not null default '' check (length(title) <= 200),  -- 付けたときの案件名（一覧に無いときの表示用）
  on_by       text,
  on_at       timestamptz not null default now(),
  report      jsonb,       -- 完了したときに作ったレポート（数字だけ）
  report_at   timestamptz,
  report_by   text
);
create or replace function public.ops_test_cases_touch() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.on_by := lower(coalesce(auth.jwt() ->> 'email', ''));
    new.on_at := now();
  else
    new.key := old.key; new.on_by := old.on_by; new.on_at := old.on_at;
  end if;
  if new.report is distinct from (case when tg_op = 'UPDATE' then old.report else null end) then
    new.report_by := lower(coalesce(auth.jwt() ->> 'email', ''));
    new.report_at := case when new.report is null then null else now() end;
  end if;
  return new;
end $$;
drop trigger if exists trg_ops_test_cases_touch on public.ops_test_cases;
create trigger trg_ops_test_cases_touch before insert or update on public.ops_test_cases
  for each row execute function public.ops_test_cases_touch();
alter table public.ops_test_cases enable row level security;
revoke all on public.ops_test_cases from anon;
grant select, insert, update, delete on public.ops_test_cases to authenticated;
drop policy if exists "otc select" on public.ops_test_cases;
create policy "otc select" on public.ops_test_cases for select to authenticated using (public.is_team_member());
drop policy if exists "otc insert" on public.ops_test_cases;
create policy "otc insert" on public.ops_test_cases for insert to authenticated with check (public.is_team_member());
drop policy if exists "otc update" on public.ops_test_cases;
create policy "otc update" on public.ops_test_cases for update to authenticated using (public.is_team_member()) with check (public.is_team_member());
drop policy if exists "otc delete" on public.ops_test_cases;
create policy "otc delete" on public.ops_test_cases for delete to authenticated using (public.is_team_member());

-- ---------- ② まとめの 👍／👎 ----------
create table if not exists public.ops_summary_votes (
  id          uuid        primary key default gen_random_uuid(),
  target      text        not null check (length(target) between 3 and 200),   -- ops_chat の target（分納は j:<id>:<便>）
  sum_at      text        not null default '' check (length(sum_at) <= 40),     -- どの版のまとめか（summary.at）
  vote        smallint    not null check (vote in (1, -1)),
  note        text        not null default '' check (length(note) <= 300),      -- 👎 のとき「どこがずれていた」
  created_by  text,
  created_at  timestamptz not null default now()
);
create unique index if not exists uq_ops_summary_votes on public.ops_summary_votes (target, sum_at, created_by);
create index if not exists idx_ops_summary_votes_target on public.ops_summary_votes (target);
create or replace function public.ops_summary_votes_touch() returns trigger language plpgsql as $$
begin
  new.created_by := lower(coalesce(auth.jwt() ->> 'email', ''));
  new.created_at := now();
  return new;
end $$;
drop trigger if exists trg_ops_summary_votes_touch on public.ops_summary_votes;
create trigger trg_ops_summary_votes_touch before insert or update on public.ops_summary_votes
  for each row execute function public.ops_summary_votes_touch();
alter table public.ops_summary_votes enable row level security;
revoke all on public.ops_summary_votes from anon;
grant select, insert, update, delete on public.ops_summary_votes to authenticated;
drop policy if exists "osv select" on public.ops_summary_votes;
create policy "osv select" on public.ops_summary_votes for select to authenticated using (public.is_team_member());
drop policy if exists "osv insert" on public.ops_summary_votes;
create policy "osv insert" on public.ops_summary_votes for insert to authenticated with check (public.is_team_member());
drop policy if exists "osv update" on public.ops_summary_votes;
create policy "osv update" on public.ops_summary_votes for update to authenticated
  using (public.is_team_member() and created_by = lower(coalesce(auth.jwt() ->> 'email', ''))) with check (public.is_team_member());
drop policy if exists "osv delete" on public.ops_summary_votes;
create policy "osv delete" on public.ops_summary_votes for delete to authenticated
  using (public.is_team_member() and created_by = lower(coalesce(auth.jwt() ->> 'email', '')));

-- ---------- ③ AI の使った量に案件の名札 ----------
alter table public.ai_usage_log add column if not exists target text check (target is null or length(target) <= 200);
create index if not exists idx_ai_usage_log_target on public.ai_usage_log (target) where target is not null;

-- ---------- ④ レポートの数字 ----------
-- p_targets：案件のメールの宛先（q:<id>・j:<id>・j:<id>:<便> など）。p_from／p_to：数える期間（null＝すべて）。
-- 名札（target）の無い古い AI の記録は、その案件のメールが届いた時刻から 90 秒以内のものを「たぶんこの案件」として数える（est）。
create or replace function public.ops_test_report(p_targets text[], p_from timestamptz default null, p_to timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  f timestamptz := coalesce(p_from, '-infinity'); t timestamptz := coalesce(p_to, 'infinity');
  mails jsonb; chg jsonb; items jsonb; sums jsonb; votes jsonb; usage jsonb; usage_est jsonb; tsk int;
begin
  if not public.is_team_member() then return jsonb_build_object('ok', false, 'error', 'member'); end if;
  if p_targets is null or array_length(p_targets, 1) is null or array_length(p_targets, 1) > 40 then
    return jsonb_build_object('ok', false, 'error', 'targets');
  end if;

  select jsonb_build_object(
      'mail', count(*) filter (where kind = 'mail'), 'sent', count(*) filter (where kind = 'sent'), 'note', count(*) filter (where kind = 'note'),
      'ai', count(*) filter (where kind = 'mail' and ai is not null),
      'first', min(created_at), 'last', max(created_at)),
    coalesce(sum(case when jsonb_typeof(ai -> 'tsk') = 'array' then jsonb_array_length(ai -> 'tsk') else 0 end), 0)
    into mails, tsk
    from public.ops_chat where target = any(p_targets) and created_at between f and t;

  -- AI の書き込み：あとで［元に戻す］された／7 日以内に人が同じ項目を直した、を数える
  with a as (
    select l.*,
      exists (select 1 from public.ops_change_log u where u.target = l.target and u.item = l.item and u.kind = 'undo' and u.created_at > l.created_at) as undone,
      exists (select 1 from public.ops_change_log e where e.target = l.target and e.item = l.item and e.kind = 'edit' and e.created_at > l.created_at and e.created_at < l.created_at + interval '7 days') as edited
    from public.ops_change_log l where l.target = any(p_targets) and l.kind = 'ai' and l.created_at between f and t
  )
  select jsonb_build_object(
      'ai', (select count(*) from a), 'ai_date', (select count(*) from a where item like '📅%'), 'ai_task', (select count(*) from a where item not like '📅%'),
      'undone', (select count(*) from a where undone), 'edited', (select count(*) from a where edited and not undone),
      'human', (select count(*) from public.ops_change_log h where h.target = any(p_targets) and h.kind = 'edit' and h.created_at between f and t),
      'human_only', (select count(*) from public.ops_change_log h where h.target = any(p_targets) and h.kind = 'edit' and h.created_at between f and t
                       and not exists (select 1 from public.ops_change_log x where x.target = h.target and x.item = h.item and x.kind = 'ai' and x.created_at < h.created_at))),
    coalesce((select jsonb_agg(jsonb_build_object('item', item, 'from', v_from, 'to', v_to, 'q', left(q, 120), 'at', created_at, 'ng', case when undone then 'undo' when edited then 'edit' else '' end) order by created_at)
              from (select * from a where undone or edited order by created_at limit 30) z), '[]'::jsonb)
    into chg, items;

  select coalesce(jsonb_agg(jsonb_build_object('target', target, 'by', summary ->> 'by', 'n', summary ->> 'n', 'at', summary ->> 'at',
           'human', (summary ? 'human') and jsonb_typeof(summary -> 'human') = 'object', 'headline', left(coalesce(summary ->> 'headline', ''), 120))), '[]'::jsonb)
    into sums from public.ops_mailboxes where target = any(p_targets) and summary is not null;

  select jsonb_build_object('up', count(*) filter (where vote = 1), 'down', count(*) filter (where vote = -1),
           'notes', coalesce(jsonb_agg(left(note, 120)) filter (where note <> ''), '[]'::jsonb))
    into votes from public.ops_summary_votes where target = any(p_targets) and created_at between f and t;

  select coalesce(jsonb_object_agg(action, jsonb_build_object('n', n, 'usd', usd, 'in', i, 'out', o)), '{}'::jsonb) into usage from (
    select action, count(*) n, round(coalesce(sum(cost_usd), 0), 6) usd, coalesce(sum(input_tokens + cache_read + cache_write), 0) i, coalesce(sum(output_tokens), 0) o
      from public.ai_usage_log where target = any(p_targets) and created_at between f and t group by action) u;

  select coalesce(jsonb_object_agg(action, jsonb_build_object('n', n, 'usd', usd)), '{}'::jsonb) into usage_est from (
    select action, count(*) n, round(coalesce(sum(cost_usd), 0), 6) usd
      from public.ai_usage_log g
     where g.target is null and g.fn = 'ops-mail-in' and g.created_at between f and t
       and exists (select 1 from public.ops_chat m where m.target = any(p_targets) and m.kind in ('mail', 'sent')
                     and m.created_at between g.created_at - interval '90 seconds' and g.created_at)
     group by action) e;

  return jsonb_build_object('ok', true, 'mails', mails, 'tsk', tsk, 'chg', chg, 'items', items, 'sums', sums, 'votes', votes,
                            'usage', usage, 'usage_est', usage_est);
end $$;
revoke all on function public.ops_test_report(text[], timestamptz, timestamptz) from public, anon;
grant execute on function public.ops_test_report(text[], timestamptz, timestamptz) to authenticated;
