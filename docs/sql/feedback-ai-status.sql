-- ============================================================
-- 【任意】AI（Claude）が不具合報告の状態を「対応中」「解決済み」に変えられるようにする
-- 前提：feedback-reports.sql と feedback-ai-export.sql を実行済み（合言葉は feedback_export_keys の同じ値を使う）
-- Supabase の SQL Editor で実行（何度流しても安全）。
--
-- できること（これ以外はできない）：
--   ・未対応（open）→ 対応中（in_progress）
--   ・未対応／対応中 → 解決済み（resolved）
--   ・対応メモ（response）の末尾に「🤖 AI（日時）：ひと言」を足す（人が書いたメモは消さない・500 字まで）
-- できないこと：確認待ち・対応しない・解決済みの報告を変える／報告の本文・やりとり・添付を変える／消す
-- 合言葉が漏れたら feedback-ai-export.sql の update で差し替えれば、読み取りもこれも即無効になる。
-- やめるときは：drop function public.feedback_ai_set_status(text, bigint, text, text);
-- ============================================================

create or replace function public.feedback_ai_set_status(p_token text, p_report_no bigint, p_status text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare ok boolean; cur text; nid uuid; note text;
begin
  select (length(token) >= 32 and token = p_token) into ok from public.feedback_export_keys where id = 1;
  if not coalesce(ok, false) then return jsonb_build_object('ok', false, 'error', 'token'); end if;
  if p_status not in ('in_progress', 'resolved') then return jsonb_build_object('ok', false, 'error', 'status'); end if;
  select id, coalesce(status, 'open') into nid, cur from public.feedbacks where report_no = p_report_no for update;
  if nid is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if cur = p_status then return jsonb_build_object('ok', true, 'status', cur, 'changed', false); end if;
  if not ((cur = 'open') or (cur = 'in_progress' and p_status = 'resolved')) then
    return jsonb_build_object('ok', false, 'error', 'locked', 'status', cur);   -- 確認待ち・対応しない・解決済みは人が決める
  end if;
  note := nullif(left(btrim(coalesce(p_note, '')), 500), '');
  update public.feedbacks
     set status = p_status,
         response = case when note is null then response
                         else coalesce(nullif(response, '') || E'\n', '') || '🤖 AI（' || to_char(now() at time zone 'Asia/Tokyo', 'MM/DD HH24:MI') || '）：' || note end
   where id = nid;
  return jsonb_build_object('ok', true, 'status', p_status, 'changed', true, 'from', cur);
end; $$;

revoke all on function public.feedback_ai_set_status(text, bigint, text, text) from public;
grant execute on function public.feedback_ai_set_status(text, bigint, text, text) to anon, authenticated;
