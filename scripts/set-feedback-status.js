#!/usr/bin/env node
/**
 * set-feedback-status.js — 不具合報告の状態を「対応中」「解決済み」に変える（AI 用）
 *   node scripts/set-feedback-status.js --report 9 --status in_progress [--note "fix-report-9 で直しました"]
 *   ・使えるのは docs/sql/feedback-ai-status.sql を Supabase で実行したあと（合言葉は FEEDBACK_EXPORT_TOKEN と同じ）
 *   ・変えられるのは 未対応→対応中、未対応／対応中→解決済み だけ。確認待ち・対応しない・解決済みは変えない
 *   ・メモは対応メモ（報告者にも見える）の末尾に「🤖 AI（日時）：…」で足す。報告の本文・お客様名・金額は書かない
 */
'use strict';
const path = require('path');
function arg(name, dflt) { const i = process.argv.indexOf(name); if (i < 0) return dflt; const v = process.argv[i + 1]; return v && !v.startsWith('--') ? v : true; }
async function main() {
  let cfgUrl = '', cfgKey = '';
  try {
    const cfg = require('fs').readFileSync(path.join(__dirname, '..', 'フォワーダー支援', 'js', 'quote', 'cloud-config.js'), 'utf8');
    cfgUrl = ((cfg.match(/url:\s*'([^']+)'/) || [])[1]) || '';
    cfgKey = ((cfg.match(/publishableKey:\s*'([^']+)'/) || [])[1]) || '';
  } catch (e) {}
  const url = (process.env.SUPABASE_URL || cfgUrl).replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || cfgKey;
  const token = process.env.FEEDBACK_EXPORT_TOKEN || '';
  const no = String(arg('--report', '')).replace(/^#/, '');
  const status = String(arg('--status', ''));
  const note = arg('--note', '');
  if (!/^\d+$/.test(no) || !['in_progress', 'resolved'].includes(status)) {
    console.error('使い方：node scripts/set-feedback-status.js --report 9 --status in_progress|resolved [--note "ひと言"]');
    process.exitCode = 2; return;
  }
  if (!url || !key || !token) { console.error('FEEDBACK_EXPORT_TOKEN を環境変数に設定してください'); process.exitCode = 1; return; }
  const res = await fetch(url + '/rest/v1/rpc/feedback_ai_set_status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: 'Bearer ' + key },
    body: JSON.stringify({ p_token: token, p_report_no: Number(no), p_status: status, p_note: note === true ? null : (note || null) }),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error(res.status === 404 ? '状態の変更口がまだありません（docs/sql/feedback-ai-status.sql を Supabase で実行してください）' : '変更に失敗しました：HTTP ' + res.status + ' ' + text.slice(0, 300));
    process.exitCode = 1; return;
  }
  let r = {}; try { r = JSON.parse(text); } catch (e) {}
  const label = { open: '未対応', in_progress: '対応中', resolved: '解決済み', need_info: '確認待ち', wontfix: '対応しない' };
  if (r.ok) console.log('#' + no + '：' + (r.changed ? (label[r.from] || r.from) + ' → ' + label[r.status] : 'すでに' + label[r.status]));
  else {
    const why = { token: '合言葉が違います', status: '状態の指定が違います', not_found: '報告が見つかりません', locked: 'いまの状態（' + (label[r.status] || r.status) + '）は人が決めるため変えません' }[r.error] || r.error;
    console.error('#' + no + '：変えませんでした（' + why + '）'); process.exitCode = 1;
  }
}
main().catch(e => { console.error(e && e.message ? e.message : e); process.exitCode = 1; });
