// 進行管理の「基幹 REF#」の入力の型（意地悪テスト・2026-12-22）：ブラウザなしで ops-progress.js の部品だけを取り出して確かめる。
//   メールや画面からラベルや日付ごと貼ったとき（「REF# EXP2611303-00」「2026/11/30 EXP2611303-00」）、
//   以前は先頭の英字・前の数字を番号として読み、「REF2611303-00」「EXP2026113-02」のような別の番号になっていた
//   → 文の中に EXP／IMP＋数字があれば、そこから読む
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../../フォワーダー支援/js/quote/ops-progress.js'), 'utf8');
const a = src.indexOf('let ID_RE = '), b = src.indexOf('// 入力欄に型を当てる');
if (a < 0 || b < a) { console.log('✗ 取り出す場所が見つかりません'); process.exit(1); }
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src.slice(a, b) + '\nthis.idMask = idMask; this.idFmtHint = idFmtHint; this.idBlank = idBlank;', ctx);
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n, JSON.stringify(x)); } };
const m = s => ctx.idMask(s, true);
// 今までどおり
ok('ふつうに打った番号はそのまま', m('EXP2611303-00') === 'EXP2611303-00', m('EXP2611303-00'));
ok('全角・小文字・空白・長音もそろえる', m('ｅｘｐ　２６１１３０３ー００') === 'EXP2611303-00', m('ｅｘｐ　２６１１３０３ー００'));
ok('7 桁目のあとに「-」を自動で入れる', m('IMP261130300') === 'IMP2611303-00', m('IMP261130300'));
ok('打ちかけ（EXP26）はそのまま', m('EXP26') === 'EXP26', m('EXP26'));
ok('先頭の EXP だけは「まだ入れていない」扱い', ctx.idBlank(m('EXP')) === true);
ok('先頭が違う番号（EX2611303-00）は案内を出す', ctx.idFmtHint('EX2611303-00')[1] === 'is-ng', ctx.idFmtHint('EX2611303-00'));
// ラベル・日付ごと貼ったとき
ok('「REF# EXP2611303-00」を貼ると EXP2611303-00', m('REF# EXP2611303-00') === 'EXP2611303-00', m('REF# EXP2611303-00'));
ok('「基幹REF#：IMP2612001-01」を貼ると IMP2612001-01', m('基幹REF#：IMP2612001-01') === 'IMP2612001-01', m('基幹REF#：IMP2612001-01'));
ok('日付つき「2026/11/30 EXP2611303-00」を貼ると EXP2611303-00', m('2026/11/30 EXP2611303-00') === 'EXP2611303-00', m('2026/11/30 EXP2611303-00'));
ok('先に入っていた EXP の後ろに日付つきで貼っても EXP2611303-00', m('EXP2026/11/30 EXP2611303-00') === 'EXP2611303-00', m('EXP2026/11/30 EXP2611303-00'));
ok('「取引番号:exp2611303-00（往路）」も読める', m('取引番号:exp2611303-00（往路）') === 'EXP2611303-00', m('取引番号:exp2611303-00（往路）'));
ok('貼った番号は形の案内も「✓ 合っています」', ctx.idFmtHint('REF# EXP2611303-00')[1] === 'is-ok', ctx.idFmtHint('REF# EXP2611303-00'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
