#!/usr/bin/env node
/**
 * name-proposals.js — 名寄せ（表記ゆれ）の AI の案を作るための読み取り・送信（AI / 開発者用）
 *
 * 使い方：
 *   NAME_EXPORT_TOKEN=… node scripts/name-proposals.js fetch 出力.json     … マスター・別名・使われている表記を読んで保存
 *   NAME_EXPORT_TOKEN=… node scripts/name-proposals.js post 案.json [--dry] … 案を送る（案の表にだけ書く）
 *   node scripts/name-proposals.js check 案.json                           … 送る前の形の確認だけ（通信しない）
 *
 *   案.json ＝ [{ "field": "customer|sv|port|nm", "canonical": "まとめる先の名前", "aliases": ["表記A", …],
 *                "reason": "理由（短く）", "confidence": "high|medium|low" }, …]
 *
 *   ・出力.json・案.json にはお客様名などが入る。リポジトリの中には置かない（スクラッチの場所に作る）
 *   ・SUPABASE_URL / SUPABASE_ANON_KEY を省略すると cloud-config.js の公開値を使う
 *   ・マスター・別名そのものは書き換えない。採用するかどうかは、アプリの「表記ゆれチェック」で管理者が決める
 */
'use strict';
const fs = require('fs'), path = require('path');

const FIELDS = ['customer', 'sv', 'port', 'nm'];
const norm = s => String(s == null ? '' : s).replace(/\s/g, '').toLowerCase();

function cloudConfig() {
  try {
    const t = fs.readFileSync(path.join(__dirname, '..', 'フォワーダー支援', 'js', 'quote', 'cloud-config.js'), 'utf8');
    const u = (t.match(/url\s*:\s*['"]([^'"]+)['"]/) || [])[1] || '';
    const k = (t.match(/publishableKey\s*:\s*['"]([^'"]+)['"]/) || [])[1] || '';
    return { u, k };
  } catch (e) { return { u: '', k: '' }; }
}

// 送る前の確認（サーバー側でも同じ検査をする。ここでは理由つきで知らせる）
function check(list) {
  const bad = [];
  if (!Array.isArray(list)) return ['案は配列にしてください'];
  list.forEach((p, i) => {
    const at = i + ': ';
    if (!p || typeof p !== 'object') return bad.push(at + '形が違います');
    if (!FIELDS.includes(p.field)) bad.push(at + 'field は customer / sv / port / nm のどれか');
    const c = String(p.canonical || '').trim();
    if (!c || c.length > 120) bad.push(at + 'canonical（まとめる先）が無い／長すぎます');
    if (!Array.isArray(p.aliases) || !p.aliases.length || p.aliases.length > 10) bad.push(at + 'aliases は 1〜10 個の配列');
    else {
      const rest = p.aliases.map(a => String(a || '').trim()).filter(a => a && norm(a) !== norm(c));
      if (!rest.length) bad.push(at + 'まとめる先と違う表記がありません');
      if (p.aliases.some(a => !String(a || '').trim() || String(a).length > 120)) bad.push(at + '空・長すぎる表記があります');
    }
    if (p.confidence != null && !['high', 'medium', 'low'].includes(p.confidence)) bad.push(at + 'confidence は high / medium / low');
    const s = c + ' ' + (p.aliases || []).join(' ') + ' ' + String(p.reason || '');
    if (/@|https?:\/\//i.test(s)) bad.push(at + 'メールアドレス・URL は入れません');
  });
  return bad;
}

async function rpc(fn, body) {
  const cc = cloudConfig();
  const url = (process.env.SUPABASE_URL || cc.u).replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || cc.k;
  const token = process.env.NAME_EXPORT_TOKEN || '';
  if (!url || !key || !token) throw new Error('SUPABASE_URL / SUPABASE_ANON_KEY / NAME_EXPORT_TOKEN を設定してください（NAME_EXPORT_TOKEN は docs/sql/name-proposals.sql に入れた合言葉）');
  const res = await fetch(url + '/rest/v1/rpc/' + fn, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: 'Bearer ' + key },
    body: JSON.stringify(Object.assign({ p_token: token }, body)),
  });
  if (!res.ok) throw new Error('通信に失敗しました：HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
  return res.json();
}

async function main() {
  const [cmd, file] = process.argv.slice(2).filter(a => !a.startsWith('--'));
  if (cmd === 'fetch') {
    if (!file) throw new Error('出力先のファイルを指定してください');
    const d = await rpc('name_merge_export', { p_limit: 800 });
    if (!d || !d.masters) throw new Error('何も返ってきませんでした（合言葉が違う／SQL が未実行）');
    fs.writeFileSync(file, JSON.stringify(d, null, 1));
    const by = k => FIELDS.map(f => f + ' ' + (d[k] || []).filter(x => x.field === f).length).join('・');
    console.log('保存しました：' + file);
    console.log('  マスター：' + by('masters'));
    console.log('  別名グループ：' + by('groups'));
    console.log('  使われている表記：' + by('used'));
    console.log('  これまでの案：' + (d.proposals || []).length + ' 件・別物と決めた組：' + (d.dismissed || []).length + ' 件');
    return;
  }
  if (cmd === 'check' || cmd === 'post') {
    if (!file) throw new Error('案のファイルを指定してください');
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    const bad = check(list);
    if (bad.length) { console.error('送れない案があります：\n' + bad.join('\n')); process.exitCode = 1; return; }
    if (cmd === 'check' || process.argv.includes('--dry')) { console.log('確認のみ：' + list.length + ' 件（送っていません）'); return; }
    let added = 0;
    for (let i = 0; i < list.length; i += 50) added += Number(await rpc('name_merge_propose', { items: list.slice(i, i + 50) })) || 0;
    console.log('案を送りました：' + list.length + ' 件中 ' + added + ' 件が新しい案（残りは同じ案がすでにある／採用・却下済み）');
    return;
  }
  console.log('使い方：node scripts/name-proposals.js fetch 出力.json ／ post 案.json [--dry] ／ check 案.json');
}

if (require.main === module) main().catch(e => { console.error(e && e.message ? e.message : e); process.exitCode = 1; });
module.exports = { check };
