// ============================================================
// 🧹 古いファイルのお掃除係 Edge Function（Supabase / Deno）
//
// 役目：期限の過ぎたファイルを、保存領域（Storage）から **Storage の API で** 消す。
//   このプロジェクトでは SQL から storage.objects を直接消せない（Supabase の決まり）ため、
//   以前の pg_cron の削除（purge-quote-attachments など 4 つ）は毎回失敗していた。その代わり。
//   消す決まり（候補を探すのは SQL の storage_purge_pick・決まりは docs/sql/storage-purge.sql）：
//     ・見積の添付（quote-attachments）……… 14 日を過ぎたもの
//     ・不具合報告の写真・動画（feedback-attachments）……… 90 日を過ぎたもの
//     ・作業カードの添付（ops-files）……… 表に載らなかった残り（15 分以上前）
//     ・見積の一時ファイル（quote-temp）……… 期限切れ・3 時間 10 分を過ぎたもの・表に載らなかった残り
//   ファイルを消し終えたら、期限切れの表の行（quote_attachments・quote_temp_files）も消す（storage_purge_rows）。
//   作業フォルダ（期限なし）・メール添付（ops-mail-in が自分で消す）は対象外。
//
// 呼ばれ方：Supabase の pg_cron ＋ pg_net から 1 時間に 1 回（docs/sql/storage-purge.sql の storage_purge_call）。
//   ブラウザからは呼ばない。JWT の検証はオフで置き、代わりにヘッダー x-purge-secret の合言葉で確かめる。
//
// 必要な「秘密の設定」（Edge Functions → Secrets・リポジトリには絶対に書かない）
//   STORAGE_PURGE_SECRET … （任意）24 文字以上のランダムな文字列。Vault の storage_purge_secret と同じ値。
//     置かなければ、Vault の storage_purge_secret と比べる（storage_purge_check・こちらが標準）
//   ※ SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY は Supabase が自動で渡す
// 手順は docs/古いファイルの自動削除.md
// ============================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { MAX_ROUNDS, PICK_LIMIT, REMOVE_CHUNK, checkSecret, chunk, cleanSecret, groupByBucket } from './logic.ts';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const log = (o: Record<string, unknown>) => console.log(JSON.stringify(o));

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  // 合言葉の確かめ方は 2 通り：①Secrets の STORAGE_PURGE_SECRET（あればこちら）
  //   ②無ければ、データベースの Vault（storage_purge_secret）と比べる（storage_purge_check）＝合言葉が人の手を通らない
  const given = req.headers.get('x-purge-secret');
  let chk: 'ok' | 'not_configured' | 'bad_secret';
  if (cleanSecret(Deno.env.get('STORAGE_PURGE_SECRET'))) chk = checkSecret(Deno.env.get('STORAGE_PURGE_SECRET'), given);
  else if (!cleanSecret(given)) chk = 'bad_secret';
  else {
    const { data, error } = await admin.rpc('storage_purge_check', { p_secret: cleanSecret(given) });
    chk = error || data === null ? 'not_configured' : data === true ? 'ok' : 'bad_secret';
  }
  if (chk === 'not_configured') { console.error(JSON.stringify({ event: 'purge_not_configured' })); return json({ ok: false, error: 'not_configured' }, 503); }
  if (chk !== 'ok') return json({ ok: false, error: 'unauthorized' }, 401);

  const removed: Record<string, number> = {};
  let failed = false;
  // 候補を少しずつ受け取って消す（たまっていた分は、何回かの呼び出しで片づく）
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const { data, error } = await admin.rpc('storage_purge_pick', { p_limit: PICK_LIMIT });
    if (error) { log({ event: 'purge_pick_failed', message: String(error.message).slice(0, 200) }); failed = true; break; }
    const groups = groupByBucket(data || []);
    const buckets = Object.keys(groups);
    if (!buckets.length) break;
    let n = 0;
    for (const b of buckets) {
      for (const part of chunk(groups[b], REMOVE_CHUNK)) {
        const { error: re } = await admin.storage.from(b).remove(part);
        if (re) { log({ event: 'purge_remove_failed', bucket: b, message: String(re.message).slice(0, 200) }); failed = true; break; }
        removed[b] = (removed[b] || 0) + part.length; n += part.length;
      }
      if (failed) break;
    }
    if (failed || n < PICK_LIMIT) break;   // 候補が上限より少なければ、もう残っていない
  }
  // ファイルを消せたときだけ、期限切れの表の行も消す（消せなかったファイルは次の回に、行の無い残りとして拾う）
  let rows = 0;
  if (!failed) {
    const { data, error } = await admin.rpc('storage_purge_rows');
    if (error) { log({ event: 'purge_rows_failed', message: String(error.message).slice(0, 200) }); failed = true; }
    else rows = Number(data) || 0;
  }
  log({ event: 'purged', removed, rows, failed });
  return json({ ok: !failed, removed, rows }, failed ? 500 : 200);
});
