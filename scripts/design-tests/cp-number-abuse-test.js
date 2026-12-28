// サイバーポート画面の番号の入力の意地悪テスト（2026-12-28）：ブラウザなしで動かす。
//   コンテナの状況・本船の動静・追いかけの手がかりは、入力を CyberPort.normalizeNo で整えてから送る。
//   ①全角の番号（「ＭＳＫＵ１２３４５６７」「ＪＰＴＹＯ」）が全角のまま残り、コンテナ番号と分からない・港コードが「形が違う」になっていた
//   ②「MSKU 123456-7」「MSKU-1234567」（確認の数字の前にハイフン）がコンテナ番号と分からず、B/L 番号として送っていた
//   ③全角のハイフン（－）が残っていた
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '../../フォワーダー支援/js');
const ctx = { console }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'integrations/cyberport.js'), 'utf8'), ctx);
const N = ctx.CyberPort.normalizeNo;
// cp-test.js の予備の normalizeNo（CyberPort が無いとき）も同じ結果か
const src = fs.readFileSync(path.join(root, 'cp-test.js'), 'utf8');
const m = src.match(/function normalizeNo\(raw\) \{[\s\S]*?\n  \}/);
const N2 = m ? vm.runInNewContext('(' + m[0] + ')') : null;
let pass = 0, fail = 0;
const eq = (n, a, b) => { if (a === b) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n, JSON.stringify(a), '期待', JSON.stringify(b)); } };
const cases = [
  ['全角のコンテナ番号', 'ＭＳＫＵ１２３４５６７', 'MSKU1234567'],
  ['確認の数字の前にハイフン', 'MSKU 123456-7', 'MSKU1234567'],
  ['英字の後ろにハイフン', 'MSKU-1234567', 'MSKU1234567'],
  ['全角のハイフン', 'ＭＳＫＵ１２３４５６－７', 'MSKU1234567'],
  ['全角の港コード', 'ＪＰＴＹＯ', 'JPTYO'],
  ['小文字・空白（今までどおり）', 'oney tyogf8748400', 'ONEYTYOGF8748400'],
  ['B/L のハイフンは残す', 'ABC-12345-678', 'ABC-12345-678'],
  ['全角の B/L のハイフンも半角で残す', 'ＡＢＣ－１２３４５', 'ABC-12345'],
  ['今までどおり「OCL1 HKG-H26OR1E」', 'OCL1 HKG-H26OR1E', 'OCL1HKG-H26OR1E'],
  ['今までどおり「 ecu1 4089549　」', ' ecu1 4089549　', 'ECU14089549'],
  ['空', '　', ''],
  ['null', null, ''],
];
cases.forEach(([n, i, o]) => eq('CyberPort：' + n, N(i), o));
if (N2) cases.forEach(([n, i, o]) => eq('cp-test.js の予備：' + n, N2(i), o)); else { fail++; console.log('✗ cp-test.js の normalizeNo が見つからない'); }
// コンテナの状況の照会で、コンテナ番号として送るか
let last = null;
ctx.CyberPort.get = function (p, q) { last = { p, q }; return Promise.resolve({}); };
ctx.CyberPort.colinsContainers('import', 'MSKU 123456-7', {});
eq('「MSKU 123456-7」はコンテナ番号として送る', last.q.containerNo, 'MSKU1234567');
ctx.CyberPort.colinsContainers('import', 'ＭＳＫＵ１２３４５６７', {});
eq('全角でもコンテナ番号として送る', last.q.containerNo, 'MSKU1234567');
ctx.CyberPort.colinsContainers('export', 'BKG-001', {});
eq('ブッキング番号はそのまま（ハイフンつき）', JSON.stringify(last.q.bookingNoList), '["BKG-001"]');
ctx.CyberPort.colinsVessels('import', 'ｊｐｔｙｏ', {});
eq('全角の港コードは半角で送る', last.p.endsWith('/JPTYO'), true);
// 航海番号・本船名は全角をそろえて送る（cp-test.js liveColinsVessels）
eq('航海番号は normalizeNo を通す', /var voy = window\.CyberPort\.normalizeNo\(inVal\('cptVoyage'\)\)/.test(src), true);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
