// 見積もりテーブルの数の欄への貼り付け（計算式・カンマ・全角）の試験。ブラウザ不要：
//   node scripts/design-tests/formula-paste-test.js
// ui.js の safeEvalExpr と pasteNumberValue を取り出して動かす。
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../../フォワーダー支援/js/quote/ui.js'), 'utf8');
function grab(name) {
  const i = src.indexOf('function ' + name + '(');
  if (i < 0) return '';
  let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}') { d--; if (!d) break; } }
  return src.slice(i, j + 1);
}
const { safeEvalExpr, pasteNumberValue } = new Function(grab('safeEvalExpr') + '\n' + grab('pasteNumberValue') +
  '\nreturn { safeEvalExpr, pasteNumberValue: typeof pasteNumberValue === "function" ? pasteNumberValue : null };')();
let ng = 0;
const chk = (n, c, x) => { console.log((c ? 'OK   ' : 'NG   ') + n + (c ? '' : ' → ' + JSON.stringify(x))); if (!c) ng++; };
// 今までどおり
chk('式「=1200+300」は 1500', safeEvalExpr('=1200+300') === 1500);
chk('幅「1,000-1,500」は式にしない', safeEvalExpr('1,000-1,500') === null);
chk('日付「2026-11-24」は式にしない', safeEvalExpr('2026-11-24') === null);
// 意地悪テスト（2026-12-15）
chk('日付「12-11-2026」（日-月-年）は式にしない（以前は -2025 になった）', safeEvalExpr('12-11-2026') === null, safeEvalExpr('12-11-2026'));
chk('日付「11/24/2026」（月/日/年）は式にしない（以前は 0.00018… になった）', safeEvalExpr('11/24/2026') === null, safeEvalExpr('11/24/2026'));
chk('全角の式「１２００＋３００」も 1500', safeEvalExpr('１２００＋３００') === 1500, safeEvalExpr('１２００＋３００'));
chk('全角の「＝１２００＊１．１」も 1320', safeEvalExpr('＝１２００＊１．１') === 1320, safeEvalExpr('＝１２００＊１．１'));
chk('貼り付け：全角の「１，２００」は 1200 として入る', !!pasteNumberValue && pasteNumberValue('１，２００') && pasteNumberValue('１，２００').value === 1200, pasteNumberValue && pasteNumberValue('１，２００'));
chk('貼り付け：全角の「１２００」は 1200 として入る', !!pasteNumberValue && pasteNumberValue('１２００') && pasteNumberValue('１２００').value === 1200, pasteNumberValue && pasteNumberValue('１２００'));
chk('貼り付け：「1,200」は 1200（式ではないので知らせない）', !!pasteNumberValue && pasteNumberValue('1,200') && pasteNumberValue('1,200').value === 1200 && !pasteNumberValue('1,200').expr, pasteNumberValue && pasteNumberValue('1,200'));
chk('貼り付け：式「100*3」は 300（式として知らせる）', !!pasteNumberValue && pasteNumberValue('100*3') && pasteNumberValue('100*3').value === 300 && pasteNumberValue('100*3').expr, pasteNumberValue && pasteNumberValue('100*3'));
chk('貼り付け：「USD 1,200/20GP」「12-11-2026」は入れない（ブラウザに任せる）', !!pasteNumberValue && pasteNumberValue('USD 1,200/20GP') === null && pasteNumberValue('12-11-2026') === null, pasteNumberValue && [pasteNumberValue('USD 1,200/20GP'), pasteNumberValue('12-11-2026')]);
console.log(ng ? `\n${ng} 件 NG` : '\nすべて OK');
process.exit(ng ? 1 : 0);
