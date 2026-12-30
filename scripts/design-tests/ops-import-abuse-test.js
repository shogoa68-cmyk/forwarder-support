// 進行管理の「📥 メール・メモから追加」の決まりで読む部分（opsParseTasks）の意地悪テスト（2026-12-24）：ブラウザなしで動かす。
//   日本語のメールによくある全角の数字・記号（「ＣＹ　ＣＵＴ：１２／２７」「SIカット １２月２６日」）で、
//   締め切りの言葉や日付を読めず、日付が空のまま／何も拾わなかった → 全角・半角をそろえてから読む
//   あわせて「CY CUT:12/27」（半角のコロンのすぐ後ろ）の日付も読めていなかった → 読む
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = { document: { getElementById: () => null, addEventListener() {}, readyState: 'complete' }, setTimeout() {}, console };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../フォワーダー支援/js/quote/ops-import.js'), 'utf8'), ctx);
const T = '2026-12-24';
const P = s => ctx.opsParseTasks(s, T);
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n, JSON.stringify(x)); } };
const one = (s, type, date, note) => { const r = P(s); const x = r[0] || {}; ok(`「${s}」→ ${type} ${date}${note ? ' ' + note : ''}`, r.length >= 1 && x.type === type && x.date === date && (!note || x.note === note), r.map(y => [y.kind, y.type, y.name, y.date, y.note])); };
// 今までどおり
one('CY CUT：12/27 12:00', 'cy_cut', '2026-12-27', '12:00');
one('ETD 1/5', 'etd', '2027-01-05');
one('CY CUT:12/27', 'cy_cut', '2026-12-27');   // 半角のコロンのすぐ後ろの日付（以前は読めなかった）
ok('時刻の「10:12/5」の一部を日付と読まない', !(P('ETD 10:12/5')[0] || {}).date, P('ETD 10:12/5'));
// 全角
one('ＣＹ　ＣＵＴ：１２／２７　１２：００', 'cy_cut', '2026-12-27', '12:00');
one('SIカット １２月２６日', 'si_cut', '2026-12-26');
one('ETD：１月５日', 'etd', '2027-01-05');
one('VGM 12／26', 'vgm_cut', '2026-12-26');
one('ＥＴＡ　２０２７年１月１０日', 'eta', '2027-01-10');
const t = P('書類を１２月２６日までにご送付ください')[0] || {};
ok('全角の日付の「〜までに」の作業：日付を読み、名前に日付を残さない', t.kind === 'task' && t.date === '2026-12-26' && !/[１２0-9]/.test(t.name || ''), t);
ok('元の文（src）は貼ったままの文字', (P('ＣＹ　ＣＵＴ：１２／２７')[0] || {}).src === 'ＣＹ　ＣＵＴ：１２／２７', P('ＣＹ　ＣＵＴ：１２／２７'));
// ない日付・おかしな日付は日付を入れない
ok('「CY CUT 2/30」（ない日付）は日付を空にする', (P('CY CUT 2/30')[0] || {}).date === '', P('CY CUT 2/30'));
ok('「ETA １３／４０」は日付を空にする', (P('ETA １３／４０')[0] || {}).date === '', P('ETA １３／４０'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
