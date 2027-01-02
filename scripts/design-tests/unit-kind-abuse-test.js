// 単位の表記ゆれの判定 quoteUnitKind（意地悪テスト・2026-12-30）：物量の「→見積」「反映」が、行の単位を見て数量を入れる。
//   ① 「per R/T」「@CBM」「R/Tあたり」「毎 kg」：単価の書き方の頭・後ろの言葉で、同じ単位なのに入らなかった
//   ② 「R/T（W/M）」「W/M or R/T」「CBM/M3」：同じ単位の書き方を 2 つ並べると入らなかった
//   ③ 違う単位どうし（「C/W kg」「CBM・kg」）・複合単位（「R/T/日」「kg/個」）は今までどおり入れない
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '../../フォワーダー支援');
const noop = () => {};
const el = () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false }, addEventListener: noop, setAttribute: noop, appendChild: noop, querySelectorAll: () => [], querySelector: () => null });
const ctx = { console, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
  document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, createElement: el, readyState: 'complete', body: el(), documentElement: el() },
  addEventListener: noop, navigator: { userAgent: '' }, location: { search: '', href: '' } };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'shared/storage.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'js/quote/constants.js'), 'utf8'), ctx);
const K = s => ctx.quoteUnitKind(s);
let pass = 0, fail = 0;
const eq = (s, want) => { const got = K(s); if (got === want) { pass++; console.log('✓ 「' + s + '」→ ' + want); } else { fail++; console.log('✗ 「' + s + '」→ ' + got + '（期待 ' + want + '）'); } };

// 今までどおり読めるもの
[['R/T', 'rt'], ['W/M', 'rt'], ['ＲＴ', 'rt'], ['C/W', 'cw'], ['KGS', 'kg'], ['m³', 'cbm'], ['㎥', 'cbm'], ['ケース', 'pcs']].forEach(a => eq(...a));
// ① 頭・後ろの言葉
[['per R/T', 'rt'], ['PER W/M', 'rt'], ['Per CBM', 'cbm'], ['@CBM', 'cbm'], ['＠ R/T', 'rt'], ['R/Tあたり', 'rt'], ['R/T当たり', 'rt'],
 ['毎 kg', 'kg'], ['/ per KG', 'kg'], ['per C/W', 'cw'], ['per CTN', 'pcs'], ['CBM毎', 'cbm']].forEach(a => eq(...a));
// ② 同じ単位の書き方を 2 つ
[['R/T（W/M）', 'rt'], ['R/T(W/M)', 'rt'], ['W/M or R/T', 'rt'], ['CBM/M3', 'cbm'], ['M3（CBM）', 'cbm'], ['KG/KGS', 'kg'], ['PKG/CTN', 'pcs']].forEach(a => eq(...a));
// ③ 入れないもの
[['C/W kg', null], ['CBM・kg', null], ['R/T/日', null], ['kg/個', null], ['R/T/DAY', null], ['AWB/日/KGS', null], ['per', null], ['@', null],
 ['あたり', null], ['', null], ['   ', null], ['PERIOD', null], ['SET', null], ['20GP', null], ['x'.repeat(5000), null], ['RT'.repeat(3000), null]].forEach(a => eq(...a));
// 型が違う値でも落ちない
[[null, null], [undefined, null], [0, null]].forEach(a => eq(...a));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
