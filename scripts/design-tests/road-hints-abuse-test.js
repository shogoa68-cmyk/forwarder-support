// 国内陸送の注意点（③ 貨物・物量の 🚚 の帯）の意地悪テスト（2026-12-23）：ブラウザなしで road-hints.js を動かす。
//   ① 個数を 0 にした荷姿の行（今回は出さない荷姿）でも、その寸法・重さで「必須」の注意が出ていた → 0 個の行は見ない
//   ② 長さだけ入れて幅が空の行（1000cm × 空）を「幅 10m（2.5m 超）」と読んでいた → 幅が空なら幅の注意は出さない
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '../../フォワーダー支援');
const els = {};
const el = (id, value) => (els[id] = { id, value: value == null ? '' : value });
const ctx = {
  document: { getElementById: id => els[id] || null, readyState: 'complete', addEventListener() {} },
  setTimeout() {}, setInterval() {}, console,
};
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'data/road-rules.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'js/quote/road-hints.js'), 'utf8'), ctx);
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n, JSON.stringify(x)); } };
const setPack = rows => el('cond-packing-data', JSON.stringify(rows));
const trigs = () => ctx.rdhTargets().map(x => x.trig);
el('cond-zone1-on', 'true'); el('cond-mode', '海上（LCL）');

setPack([{ pkg: '木箱', qty: '2', l: '300', w: '280', h: '250', kg: '12000' }]);
let t = trigs();
ok('ふつうの大きい荷姿：幅・高さ・重さの注意が出る', t.includes('wide') && t.includes('tall') && t.includes('heavyPiece'), t);

setPack([{ pkg: '木箱', qty: '0', l: '300', w: '280', h: '250', kg: '12000' }]);
t = trigs();
ok('個数 0 の行の寸法・重さでは注意を出さない', !t.includes('wide') && !t.includes('tall') && !t.includes('heavyPiece'), t);

setPack([{ pkg: '木箱', qty: '0', l: '300', w: '280', h: '250', kg: '12000' }, { pkg: 'カートン', qty: '5', l: '50', w: '40', h: '30', kg: '10' }]);
t = trigs();
ok('0 個の行と小さい荷姿：大きい荷姿の注意は出ない', !t.includes('wide') && !t.includes('heavyPiece'), t);

setPack([{ pkg: '鋼材', qty: '', l: '300', w: '280', h: '100', kg: '500' }]);
ok('個数が空の行（1 個として数える）は見る', trigs().includes('wide'), trigs());

setPack([{ pkg: '鋼材', qty: '1', l: '1000', w: '', h: '100', kg: '500' }]);
t = trigs();
ok('長さ 10m・幅が空：長さの注意は出る', t.includes('long'), t);
ok('長さ 10m・幅が空：「幅 10m」とは読まない', !t.includes('wide'), ctx.rdhTargets().map(x => x.why));

setPack([{ pkg: '機械', qty: '1', l: '', w: '300', h: '100', kg: '500' }]);
ok('幅だけ 3m を入れた行は幅の注意が出る', trigs().includes('wide'), trigs());

setPack([{ pkg: '箱', qty: '1', l: '-300', w: '-280', h: '-250', kg: '-12000' }]);
t = trigs();
ok('マイナスの寸法・重さでは注意を出さない', !t.includes('wide') && !t.includes('tall') && !t.includes('long') && !t.includes('heavyPiece'), t);

setPack([{ pkg: '箱', qty: '-3', l: '300', w: '280', h: '250', kg: '12000' }]);
ok('個数がマイナスの行（0 個）は見ない', !trigs().includes('wide'), trigs());
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
