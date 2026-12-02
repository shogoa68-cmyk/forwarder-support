-- ============================================================
-- 📩 メール取込：記録の「対応状況」を、定期作業（AI）が合言葉つきで更新するための入口
-- Supabase の SQL Editor で実行（何度実行しても安全＝冪等）
-- 前提：docs/sql/email-import-unread.sql・email-import-feedback.sql・email-rule-proposals.sql を先に実行済みであること
--       （合言葉の確かめ email_export_token_ok を使う）。未実行でもアプリ・定期作業の読み取りは動く（状態が変わらないだけ）。
--
-- 何をするか：読めなかった行（email_import_unread）と評価の記録（email_import_feedback）の status / note を書き換える。
--   status = 'handled'（対応済み＝直した・もう読める）／'ignored'（対応しない＝要相談のまま見送る など）／'new'（未対応に戻す）
--   対応済みの形がまた記録されると、従来どおり自動で 'new' に戻る（email_unread_record／email_feedback_record）。
--   いつ変えたかは status_at に残る（画面から管理者が直接変えたときは残らない）。
-- 書き換えられるのは status・note・status_at だけ。形（shape）や回数は変えない。表を直接書く権限は増やさない。
-- ============================================================

alter table public.email_import_unread   add column if not exists status_at timestamptz;
alter table public.email_import_feedback add column if not exists status_at timestamptz;

-- items = [{ "table":"unread|feedback", "shape":"数字を 9 に伏せた形", "status":"handled|ignored|new", "note":"任意・200 字まで",
--            "kind":"ok|ignore|fix（feedback のとき任意＝省くと全種類）", "hint":"任意", "sv":"任意（省くと全サブコン）" }]
-- 返り値：{"updated": 書き換えた行数, "missed": 当てはまる記録が無かった項目の数, "skipped": 形が不正で飛ばした項目の数}
-- 合言葉が違う・配列でないときは {}（何もしない）。1 回に最大 100 項目。
create or replace function public.email_import_mark(p_token text, items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  it jsonb; tb text; s text; st text; nt text; k text; n integer;
  upd integer := 0; miss integer := 0; skip integer := 0; cnt integer := 0;
begin
  if not email_export_token_ok(p_token) then return '{}'::jsonb; end if;
  if jsonb_typeof(coalesce(items, 'null'::jsonb)) <> 'array' then return '{}'::jsonb; end if;
  for it in select * from jsonb_array_elements(items) loop
    exit when cnt >= 100;
    cnt := cnt + 1;
    if jsonb_typeof(it) <> 'object' then skip := skip + 1; continue; end if;
    tb := it ->> 'table';
    s  := btrim(regexp_replace(coalesce(it ->> 'shape', ''), '\s+', ' ', 'g'));
    st := it ->> 'status';
    nt := case when it ? 'note' then left(btrim(coalesce(it ->> 'note', '')), 200) end;
    k  := it ->> 'kind';
    if tb not in ('unread', 'feedback') or st not in ('new', 'handled', 'ignored')
       or length(s) not between 1 and 160
       or (k is not null and k not in ('ok', 'ignore', 'fix'))
       or coalesce(nt, '') ~ '@' or coalesce(nt, '') ~* 'https?://' then
      skip := skip + 1; continue;
    end if;
    if tb = 'unread' then
      update public.email_import_unread
         set status = st, note = coalesce(nt, note), status_at = now()
       where shape = s;
    else
      update public.email_import_feedback f
         set status = st, note = coalesce(nt, f.note), status_at = now()
       where f.shape = s
         and (k is null or f.kind = k)
         and (not (it ? 'hint') or f.hint = btrim(regexp_replace(coalesce(it ->> 'hint', ''), '\s+', ' ', 'g')))
         and (not (it ? 'sv')   or f.sv   = btrim(regexp_replace(coalesce(it ->> 'sv', ''), '\s+', ' ', 'g')));
    end if;
    get diagnostics n = row_count;
    if n = 0 then miss := miss + 1; else upd := upd + n; end if;
  end loop;
  return jsonb_build_object('updated', upd, 'missed', miss, 'skipped', skip);
end $$;
revoke all on function public.email_import_mark(text, jsonb) from public;
grant execute on function public.email_import_mark(text, jsonb) to anon, authenticated;
