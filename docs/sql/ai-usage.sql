-- ============================================================
-- 🔢 AI の使った量と料金の記録（📷 画像を AI で読む／🤖 文を AI で読む／🎓 AI トレーナーの質問）
--
-- ・Supabase の SQL Editor で実行する（何度流しても安全）。
-- ・書き込むのは Edge Function「ai-ocr」「ai-trainer」「news-ask」「ops-mail-in」（mailAi＝届いたメールを読む／mailSummary＝案件のまとめ）だけ（サーバーの鍵 service_role で書く）。
--   画面（メンバー）からは書けない＝実際に AI を呼んだ分だけが残る。
-- ・残すのは「量・料金・件数・使った人・日時」だけ。画像・文・読み取り結果・質問・答えは残さない。
-- ・料金は Anthropic の公開価格からの計算の目安（米ドル）。実際の請求は Claude Console で確認する。
-- ・読めるのはチームメンバー全員（合計は ai_usage_summary() で）。消せるのは管理者だけ。
-- ============================================================
create table if not exists public.ai_usage_log (
  id             uuid primary key default gen_random_uuid(),
  fn             text not null default 'ai-ocr',          -- どの機能か
  action         text not null default 'read' check (action in ('read', 'readText', 'ask', 'readCard', 'term', 'readDates', 'readRoute', 'readRemarks', 'readTasks', 'guessHs', 'translateJe', 'readShipDoc', 'readCancel', 'mailAi', 'mailSummary', 'newsAsk', 'factCheck', 'salesPitch', 'readOldQuote', 'webProfile')),   -- read＝画像／readText＝文／ask＝AI トレーナーの質問／readCard＝名刺／term＝用語集の下書き／readDates＝お知らせの日付の読み取り／readRoute＝依頼の文からルート・貨物／readRemarks＝見積・取引条件からリマーク／readTasks＝進行管理の作業・締め切りの読み取り／guessHs＝貨物名から HS コードの推測／translateJe＝英訳辞書の下書き／readShipDoc＝船積の書類（輸出 SI など）の読み取り
  result         text not null default 'ok',              -- ok／refused／too_long／bad_output（失敗でも料金はかかる）
  used_by        text not null default '',                -- 使った人（メール・小文字）
  model          text not null default '',
  input_tokens   integer not null default 0 check (input_tokens >= 0),
  output_tokens  integer not null default 0 check (output_tokens >= 0),
  cache_read     integer not null default 0 check (cache_read >= 0),
  cache_write    integer not null default 0 check (cache_write >= 0),
  cost_usd       numeric(12,6),                           -- 料金の目安（分からないモデルは null）
  rows           integer not null default 0 check (rows >= 0),   -- 読めた明細の行数
  created_at     timestamptz not null default now()
);
-- 前の版で作った表にも「ask」（AI トレーナー）・「term」（用語集の下書き）を足す（何度流しても安全）
alter table public.ai_usage_log drop constraint if exists ai_usage_log_action_check;
alter table public.ai_usage_log add constraint ai_usage_log_action_check check (action in ('read', 'readText', 'ask', 'readCard', 'term', 'readDates', 'readRoute', 'readRemarks', 'readTasks', 'guessHs', 'translateJe', 'readShipDoc', 'readCancel', 'mailAi', 'mailSummary', 'newsAsk', 'factCheck', 'salesPitch', 'readOldQuote', 'webProfile'));
create index if not exists ai_usage_log_created on public.ai_usage_log (created_at desc);

alter table public.ai_usage_log enable row level security;
revoke all on public.ai_usage_log from anon, authenticated;
grant select, delete on public.ai_usage_log to authenticated;
-- 書き込むのは Edge Function（サーバーの鍵 service_role）。この表の権限を service_role に明示する
-- （2026-12 まで service_role に INSERT が無く、記録が 1 件も残っていなかった＝関数のログに logged:false）
grant select, insert on public.ai_usage_log to service_role;

drop policy if exists ai_usage_log_read on public.ai_usage_log;
-- 2026-12：ほかの人の記録は管理者だけ。メンバーは自分の分だけ読める
create policy ai_usage_log_read on public.ai_usage_log for select to authenticated
  using (public.is_team_member() and (coalesce(public.get_my_role(), 'member') = 'admin' or used_by = lower(coalesce(auth.jwt() ->> 'email', ''))));
drop policy if exists ai_usage_log_delete on public.ai_usage_log;
create policy ai_usage_log_delete on public.ai_usage_log for delete to authenticated
  using (public.is_team_member() and coalesce(public.get_my_role(), 'member') = 'admin');

-- 合計（今日・今月・全期間）と、今月の内訳（画像／文／AI トレーナー・人ごと）。日付は日本時間で区切る
create or replace function public.ai_usage_summary()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  t0 timestamptz := date_trunc('day',   now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
  m0 timestamptz := date_trunc('month', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
  me text := lower(coalesce(auth.jwt() ->> 'email', ''));
  agg text := 'jsonb_build_object(''n'', count(*), ''ok'', count(*) filter (where result = ''ok''), ''rows'', coalesce(sum(rows), 0), ''in'', coalesce(sum(input_tokens + cache_read + cache_write), 0), ''out'', coalesce(sum(output_tokens), 0), ''usd'', coalesce(sum(cost_usd), 0))';
  today jsonb; month jsonb; mine jsonb; total jsonb; by_action jsonb; by_user jsonb; is_admin boolean;
begin
  if not public.is_team_member() then return jsonb_build_object('ok', false, 'error', 'member'); end if;
  execute 'select ' || agg || ' from public.ai_usage_log where created_at >= $1' into today using t0;
  execute 'select ' || agg || ' from public.ai_usage_log where created_at >= $1' into month using m0;
  execute 'select ' || agg || ' from public.ai_usage_log where created_at >= $1 and used_by = $2' into mine using m0, me;
  execute 'select ' || agg || ' from public.ai_usage_log' into total;
  select coalesce(jsonb_object_agg(action, j), '{}'::jsonb) into by_action from (
    select action, jsonb_build_object('n', count(*), 'usd', coalesce(sum(cost_usd), 0)) j
      from public.ai_usage_log where created_at >= m0 group by action) x;
  -- 人ごとは管理者だけ（2026-12・メンバーには自分の分＝mine だけ見せる）
  is_admin := coalesce(public.get_my_role(), 'member') = 'admin';
  if is_admin then
    select coalesce(jsonb_agg(j order by usd desc), '[]'::jsonb) into by_user from (
      select jsonb_build_object('who', used_by, 'n', count(*), 'usd', coalesce(sum(cost_usd), 0)) j, coalesce(sum(cost_usd), 0) usd
        from public.ai_usage_log where created_at >= m0 group by used_by) y;
  else
    by_user := '[]'::jsonb;
  end if;
  return jsonb_build_object('ok', true, 'today', today, 'month', month, 'mine', mine, 'all', total, 'byAction', by_action, 'byUser', by_user, 'admin', is_admin);
end $$;
revoke all on function public.ai_usage_summary() from public, anon;
grant execute on function public.ai_usage_summary() to authenticated;

-- ============================================================
-- 🤖 管理者用：月ごとの使用量（チーム管理の「🤖 AI の使用量」・2026-12）
--   p_month＝'YYYY-MM'（日本時間の月・空なら今月）。返すもの：
--   months＝ここ 6 か月の [{ym, n, usd}]（古い順）／rows＝その月の [{who, action, n, usd, tin, tout}]（人×機能）
--   上限（app_settings の ai_limits）は画面が app_settings から読む。
-- ============================================================
create or replace function public.ai_usage_admin(p_month text default '')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  cur timestamp := date_trunc('month', now() at time zone 'Asia/Tokyo');   -- 日本時間の「今月 1 日 0 時」（時差なしの時刻）
  m0 timestamp; m1 timestamp; months jsonb; rws jsonb;
begin
  if not public.is_team_member() or coalesce(public.get_my_role(), 'member') <> 'admin' then
    return jsonb_build_object('ok', false, 'error', 'admin');
  end if;
  if coalesce(p_month, '') ~ '^\d{4}-(0[1-9]|1[0-2])$' then m0 := to_date(p_month || '-01', 'YYYY-MM-DD')::timestamp; else m0 := cur; end if;
  m1 := m0 + interval '1 month';
  select coalesce(jsonb_agg(jsonb_build_object('ym', to_char(g, 'YYYY-MM'), 'n', coalesce(x.n, 0), 'usd', coalesce(x.usd, 0)) order by g), '[]'::jsonb) into months
    from generate_series(cur - interval '5 months', cur, interval '1 month') g
    left join (
      select date_trunc('month', created_at at time zone 'Asia/Tokyo') ym, count(*) n, sum(cost_usd) usd
        from public.ai_usage_log
        where created_at >= (cur - interval '5 months') at time zone 'Asia/Tokyo'
        group by 1) x on x.ym = g;
  select coalesce(jsonb_agg(jsonb_build_object('who', used_by, 'action', action, 'n', n, 'usd', usd, 'tin', tin, 'tout', tout) order by usd desc), '[]'::jsonb) into rws
    from (select used_by, action, count(*) n, coalesce(sum(cost_usd), 0) usd,
                 coalesce(sum(input_tokens + cache_read + cache_write), 0) tin, coalesce(sum(output_tokens), 0) tout
            from public.ai_usage_log
            where created_at >= m0 at time zone 'Asia/Tokyo' and created_at < m1 at time zone 'Asia/Tokyo'
            group by used_by, action) z;
  return jsonb_build_object('ok', true, 'month', to_char(m0, 'YYYY-MM'), 'months', months, 'rows', rws);
end $$;
revoke all on function public.ai_usage_admin(text) from public, anon;
grant execute on function public.ai_usage_admin(text) to authenticated;

-- ============================================================
-- 🧮 上限の確かめ用：今月（日本時間）のその人の合計とチーム全体の合計（米ドルの目安）
--   呼ぶのは Edge Function（service_role）だけ。上限そのものは app_settings の ai_limits
--   （{"team": 25, "user": 4, "users": {"メール": 金額}}・書けるのは管理者だけ＝app-settings.sql）
-- ============================================================
create or replace function public.ai_usage_budget(p_email text default '')
returns jsonb language sql stable security definer set search_path = public as $$
  with m as (select date_trunc('month', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo' m0)
  select jsonb_build_object(
    'team', coalesce((select sum(cost_usd) from public.ai_usage_log, m where created_at >= m.m0), 0),
    'mine', coalesce((select sum(cost_usd) from public.ai_usage_log, m where created_at >= m.m0 and used_by = lower(coalesce(p_email, ''))), 0));
$$;
revoke all on function public.ai_usage_budget(text) from public, anon, authenticated;
grant execute on function public.ai_usage_budget(text) to service_role;
