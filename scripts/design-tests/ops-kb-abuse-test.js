// 進行管理の「📥 メール・メモ・要約から取り込む」の手順書・顧客カルテの読み取り（opsParseKb）の意地悪テスト（2026-12-25）：ブラウザなしで動かす。
//   ①「状態：未完了」「状態：未済み」を「解決済み」と読んでいた → 「未〜」は未解決
//   ② 発生日が全角（「２０２６年１２月３日」）だと日付が空 → 全角・半角をそろえてから読む
//   ③ 行頭が「・作業名：」（中黒のすぐ後ろに空白なし）だと手順書として読まず、作業として読んでいた → 欄として読む
//   ④「どう解決した：未解決。」（句点つき）がそのまま解決策に入っていた → 空にする
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = { document: { getElementById: () => null, addEventListener() {}, readyState: 'complete' }, setTimeout() {}, console };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../フォワーダー支援/js/quote/ops-import.js'), 'utf8'), ctx);
const K = s => ctx.opsParseKb(s, '2026-12-25');
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n, JSON.stringify(x)); } };
const st = s => (K('見出し：A\n状態：' + s).cases[0] || {}).status;
// ① 状態
for (const s of ['未完了', '未済み', '未解決', '対応中', '解決していない']) ok(`状態「${s}」は未解決`, st(s) === 'open', st(s));
for (const s of ['解決済み', '完了', '済み', '対応済み']) ok(`状態「${s}」は解決済み`, st(s) === 'resolved', st(s));
// ② 全角の発生日
const c1 = K('【ブロック３】顧客カルテ\n発生日：２０２６年１２月３日\n見出し：本船遅延').cases[0] || {};
ok('全角の発生日を読む', c1.date === '2026-12-03', c1);
ok('半角の発生日は今までどおり', (K('発生日：12/3\n見出し：A').cases[0] || {}).date === '2026-12-03', K('発生日：12/3\n見出し：A'));
ok('ない日付（12/40）は空', (K('発生日：12/40\n見出し：A').cases[0] || {}).date === '', K('発生日：12/40\n見出し：A'));
// ③ 中黒の箇条書き
for (const b of ['・', '•', '・ ', '- ']) {
  const r = K(`${b}作業名：搬入\n${b}手順：CYへ持ち込む`);
  ok(`「${b}作業名：」を手順書として読む`, r.guides.length === 1 && r.guides[0].name === '搬入' && r.guides[0].steps === 'CYへ持ち込む' && !r.rest.trim(), r);
}
const r2 = K('作業名：搬入\n手順：\n・CYへ持ち込む\n・受領を確認');
ok('手順の中の「・」の行は手順の文として残す', (r2.guides[0] || {}).steps === '・CYへ持ち込む\n・受領を確認', r2);
ok('「・保険の手配をお願いします」は作業として残す', K('・保険の手配をお願いします').rest === '・保険の手配をお願いします', K('・保険の手配をお願いします'));
// ④ 未解決。
ok('「どう解決した：未解決。」は解決策を空に', (K('見出し：A\nどう解決した：未解決。').cases[0] || {}).how === '', K('見出し：A\nどう解決した：未解決。'));
ok('ふつうの解決策は残す', (K('見出し：A\nどう解決した：船を変えた').cases[0] || {}).how === '船を変えた', K('見出し：A\nどう解決した：船を変えた'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
