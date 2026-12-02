#!/usr/bin/env node
/**
 * mark-email-records.js — メール取込の記録（読めなかった行・評価）の「対応状況」を更新する（AI / 開発者用）
 *
 * 送り先は合言葉つきの RPC email_import_mark（docs/sql/email-import-mark.sql）。書き換えるのは status・note だけ。
 *
 * 使い方：
 *   EMAIL_EXPORT_TOKEN=… node scripts/mark-email-records.js 対応.json [--dry]
 *   対応.json ＝ [{ "table": "unread|feedback", "shape": "数字を 9 に伏せた形（fetch-email-unread.js --json の shape そのまま）",
 *                  "status": "handled|ignored|new", "note": "任意（200 字まで・例「解析を直した 2026-12-02」「要相談：1 行に金額 2 つ」）",
 *                  "kind": "ok|ignore|fix（feedback のとき任意）", "hint": "任意", "sv": "任意" }, ...]
 *     handled＝直した／もう読めると確かめた・ルールに入った　ignored＝対応しない（要相談のまま見送る など）　new＝未対応に戻す
 *   ・対応.json はリポジトリに置かない（スクラッチの場所に作り、終わったら消す）。結果は件数だけ表示する
 *   ・SUPABASE_URL / SUPABASE_ANON_KEY を省略すると cloud-config.js の公開値を使う
 */
'use strict';
const fs = require('fs'), path = require('path');

function cloudConfig() {
  try {
    const t = fs.readFileSync(path.join(__dirname, '..', 'フォワーダー支援', 'js', 'quote', 'cloud-config.js'), 'utf8');
    return { u: (t.match(/url\s*:\s*['"]([^'"]+)['"]/) || [])[1] || '', k: (t.match(/publishableKey\s*:\s*['"]([^'"]+)['"]/) || [])[1] || '' };
  } catch (e) { return { u: '', k: '' }; }
}
function check(list) {
  const bad = [];
  list.forEach((x, i) => {
    if (!x || typeof x !== 'object') return bad.push(i + ': 形が違います');
    if (!['unread', 'feedback'].includes(x.table)) bad.push(i + ': table は unread か feedback');
    if (!['handled', 'ignored', 'new'].includes(x.status)) bad.push(i + ': status は handled / ignored / new');
    if (!x.shape || String(x.shape).length > 160) bad.push(i + ': shape が無い／長すぎます');
    if (x.kind != null && !['ok', 'ignore', 'fix'].includes(x.kind)) bad.push(i + ': kind が違います');
    if (x.note != null && String(x.note).length > 200) bad.push(i + ': note は 200 字まで');
    if (/@|https?:\/\//i.test(String(x.note || ''))) bad.push(i + ': note にメールアドレス・URL は入れません');
  });
  return bad;
}
async function main() {
  const file = process.argv.slice(2).find(a => !a.startsWith('--'));
  if (!file) { console.log('使い方：node scripts/mark-email-records.js 対応.json [--dry]'); return; }
  const list = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(list)) throw new Error('対応.json は配列にしてください');
  const bad = check(list);
  if (bad.length) { console.error('送れない項目があります：\n' + bad.join('\n')); process.exitCode = 1; return; }
  const cnt = s => list.filter(x => x.status === s).length;
  if (process.argv.includes('--dry')) { console.log('確認のみ：' + list.length + ' 件（対応済み ' + cnt('handled') + '・対応しない ' + cnt('ignored') + '・未対応に戻す ' + cnt('new') + '）。送っていません'); return; }
  const cc = cloudConfig();
  const url = (process.env.SUPABASE_URL || cc.u).replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || cc.k;
  const token = process.env.EMAIL_EXPORT_TOKEN || '';
  if (!url || !key || !token) { console.log('SUPABASE_URL / SUPABASE_ANON_KEY / EMAIL_EXPORT_TOKEN を設定してください。'); return; }
  const tot = { updated: 0, missed: 0, skipped: 0 };
  for (let i = 0; i < list.length; i += 100) {
    const res = await fetch(url + '/rest/v1/rpc/email_import_mark', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: 'Bearer ' + key },
      body: JSON.stringify({ p_token: token, items: list.slice(i, i + 100) }),
    });
    if (!res.ok) {
      const t = (await res.text()).slice(0, 200);
      console.error('更新に失敗しました：HTTP ' + res.status + (res.status === 404 ? '（docs/sql/email-import-mark.sql が未実行の可能性）' : '') + ' ' + t);
      process.exitCode = 1; return;
    }
    const r = await res.json() || {};
    if (!('updated' in r)) { console.error('更新されませんでした（合言葉が違う可能性）。'); process.exitCode = 1; return; }
    tot.updated += r.updated || 0; tot.missed += r.missed || 0; tot.skipped += r.skipped || 0;
  }
  console.log('対応状況を更新しました：' + tot.updated + ' 行（当てはまる記録が無かった項目 ' + tot.missed + '・形が不正で飛ばした項目 ' + tot.skipped + '）');
}
main().catch(e => { console.error(e && e.message ? e.message : e); process.exitCode = 1; });
