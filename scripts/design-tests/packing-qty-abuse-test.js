// 荷姿・貨物明細の「個数」（意地悪テスト・2026-12-21）：ブラウザなしで conditions.js の関数だけを取り出して確かめる。
//   ① 個数を空にした行：見積書・コピーの文は「× 1」なのに、総容積・総重量は 0 で数えていた → 空は 1 個として数える
//   ② 個数がマイナス・小数：文は「-3個」「2.5」のまま、合計は 0・2 で数え、コピーの合計の個数はマイナスを引いていた
//      → 文も合計も、数えた個数（マイナスは 0・小数は切り捨て）にそろえる
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '../../フォワーダー支援');
const src = fs.readFileSync(path.join(root, 'js/quote/conditions.js'), 'utf8');
function grab(name) {
  const i = src.indexOf('function ' + name + '(');
  if (i < 0) return '';
  let d = 0;
  for (let k = src.indexOf('{', i); k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } }
}
const ctx = { window: {}, document: { getElementById: () => null } };
vm.createContext(ctx);
vm.runInContext('var window = this.window; ' + fs.readFileSync(path.join(root, 'shared/calc.js'), 'utf8') + '; var SharedCalc = window.SharedCalc;', ctx);
vm.runInContext(['_nn', '_nq', '_eqty', '_rowCbm', '_patternWeightCbm', '_packingEntriesText', '_cargoCopyBlock'].map(grab).join('\n'), ctx);
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n, JSON.stringify(x)); } };
const run = (fn, ...a) => { ctx.__a = a; return vm.runInContext(fn + '(...__a)', ctx); };

const blank = [{ pkg: 'パレット', qty: '', l: '100', w: '100', h: '100', kg: '500', stack: '可' }];
let m = run('_patternWeightCbm', blank);
ok('個数が空の行も 1 個として総容積に入る（1.000 CBM）', Math.abs(m.cbm - 1) < 1e-9, m);
ok('個数が空の行も 1 個として総重量に入る（500 kg）', m.kg === 500, m);
let t = run('_cargoCopyBlock', { entries: blank }, '海上（LCL）');
ok('コピーの文：個数が空の行は「1個」・合計にも 1 個・1.000 CBM・500 kg', /パレット　1個/.test(t) && /合計：1個　1\.000 CBM　500 kg/.test(t), t);
ok('見積書の文：個数が空の行は「× 1」', /^パレット × 1（/.test(run('_packingEntriesText', blank)), run('_packingEntriesText', blank));

const mix = [
  { pkg: '木箱', qty: '5', l: '50', w: '50', h: '50', kg: '10' },
  { pkg: 'カートン', qty: '-3', l: '30', w: '30', h: '30', kg: '2' },
  { pkg: 'ドラム', qty: '2.5', l: '', w: '', h: '', kg: '100' },
];
t = run('_cargoCopyBlock', { entries: mix }, '');
ok('コピーの文：マイナスの個数は「0個」（数えた個数にそろえる）', /カートン　0個/.test(t) && !/-3個/.test(t), t);
ok('コピーの文：小数の個数は切り捨てた「2個」', /ドラム　2個/.test(t), t);
ok('コピーの合計の個数はマイナスを引かない（5＋0＋2＝7個）', /合計：7個/.test(t), t);
const pe = run('_packingEntriesText', mix);
ok('見積書の文：マイナスは「× 0」・小数は「× 2」', /カートン × 0/.test(pe) && /ドラム × 2/.test(pe) && !/× -3/.test(pe), pe);
m = run('_patternWeightCbm', mix);
ok('合計の重量は 5×10＋0＋2×100＝250 kg（従来どおり）', m.kg === 250, m);

const zero = [{ pkg: '木箱', qty: '0', l: '50', w: '50', h: '50', kg: '10' }];
ok('個数 0 と打った行は 0 個のまま（空とは別）', run('_patternWeightCbm', zero).kg === 0 && /木箱　0個/.test(run('_cargoCopyBlock', { entries: zero }, '')), run('_cargoCopyBlock', { entries: zero }, ''));
const empty = [{ pkg: '', qty: '', l: '', w: '', h: '', kg: '' }];
ok('何も入っていない行は数えない', run('_patternWeightCbm', empty).kg === 0 && run('_cargoCopyBlock', { entries: empty }, '') === '');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
