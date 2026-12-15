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
  action         text not null default 'read' check (action in ('read', 'readText', 'ask', 'readCard', 'term', 'readDates', 'readRoute', 'readRemarks', 'readTasks', 'guessHs', 'translateJe', 'readShipDoc', 'readCancel', 'mailAi', 'mailSummary')),   -- read＝画像／readText＝文／ask＝AI トレーナーの質問／readCard＝名刺／term＝用語集の下書き／readDates＝お知らせの日付の読み取り／readRoute＝依頼の文からルート・貨物／readRemarks＝見積・取引条件からリマーク／readTasks＝進行管理の作業・締め切りの読み取り／guessHs＝貨物名から HS コードの推測／translateJe＝英訳辞書の下書き／readShipDoc＝船積の書類（輸出 SI など）の読み取り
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
alter table public.ai_usage_log add constraint ai_usage_log_action_check check (action in ('read', 'readText', 'ask', 'readCard', 'term', 'readDates', 'readRoute', 'readRemarks', 'readTasks', 'guessHs', 'translateJe', 'readShipDoc', 'readCancel', 'mailAi', 'mailSummary'));
create index if not exists ai_usage_log_created on public.ai_usage_log (created_at desc);

alter table public.ai_usage_log enable row level security;
revoke all on public.ai_usage_log from anon, authenticated;
grant select, delete on public.ai_usage_log to authenticated;
-- 書き込むのは Edge Function（サーバーの鍵 service_role）。この表の権限を service_role に明示する
-- （2026-12 まで service_role に INSERT が無く、記録が 1 件も残っていなかった＝関数のログに logged:false）
grant select, insert on public.ai_usage_log to service_role;

drop policy if exists ai_usage_log_read on public.ai_usage_log;
create policy ai_usage_log_read on public.ai_usage_log for select to authenticated
  using (public.is_team_member());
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
  today jsonb; month jsonb; mine jsonb; total jsonb; by_action jsonb; by_user jsonb;
begin
  if not public.is_team_member() then return jsonb_build_object('ok', false, 'error', 'member'); end if;
  execute 'select ' || agg || ' from public.ai_usage_log where created_at >= $1' into today using t0;
  execute 'select ' || agg || ' from public.ai_usage_log where created_at >= $1' into month using m0;
  execute 'select ' || agg || ' from public.ai_usage_log where created_at >= $1 and used_by = $2' into mine using m0, me;
  execute 'select ' || agg || ' from public.ai_usage_log' into total;
  select coalesce(jsonb_object_agg(action, j), '{}'::jsonb) into by_action from (
    select action, jsonb_build_object('n', count(*), 'usd', coalesce(sum(cost_usd), 0)) j
      from public.ai_usage_log where created_at >= m0 group by action) x;
  select coalesce(jsonb_agg(j order by usd desc), '[]'::jsonb) into by_user from (
    select jsonb_build_object('who', used_by, 'n', count(*), 'usd', coalesce(sum(cost_usd), 0)) j, coalesce(sum(cost_usd), 0) usd
      from public.ai_usage_log where created_at >= m0 group by used_by) y;
  return jsonb_build_object('ok', true, 'today', today, 'month', month, 'mine', mine, 'all', total, 'byAction', by_action, 'byUser', by_user);
end $$;
revoke all on function public.ai_usage_summary() from public, anon;
grant execute on function public.ai_usage_summary() to authenticated;
