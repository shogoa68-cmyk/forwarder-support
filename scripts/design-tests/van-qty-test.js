// バンニング計算（複数品種）の「個数が空の行」の試験。ブラウザ不要：
//   node scripts/design-tests/van-qty-test.js
// 個数が空の行は 1 個として計算するのに、以前は品種別内訳に「× 0個」と出ていた。
const fs = require('fs'), vm = require('vm'), path = require('path');
const B = path.join(__dirname, '../../フォワーダー支援/');
const noop = () => {};
const val = v => ({ value: v });
function run(rows) {
  const result = { style: {}, entries: [], querySelectorAll: () => result.entries, insertBefore(e) { result.entries.unshift(e); }, firstChild: null };
  const ids = { 'van-unit': val('cm'), 'van-no-stack': { checked: false }, 'van-result': result,
    'van-rows-wrap': { querySelectorAll: () => rows.map(r => ({ querySelector: sel => { const k = (sel.match(/data-key="([^"]+)"/) || [])[1]; return k in r ? val(String(r[k])) : null; } })) } };
  const doc = { addEventListener: noop, getElementById: id => ids[id] || null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {} }), body: {}, readyState: 'complete' };
  const toasts = [];
  // ブラウザと同じく window ＝ いちばん外側（window.SharedCalc を SharedCalc として読めるように）
  const ctx = vm.createContext({ addEventListener: noop, document: doc, location: { search: '' }, matchMedia: () => ({ matches: false, addEventListener: noop }),
    console, localStorage: { getItem: () => null, setItem: noop }, setTimeout, clearTimeout, navigator: {}, performance,
    quoteShowToast: m => toasts.push(m), requestAnimationFrame: noop });
  vm.runInContext('var window = this;', ctx);
  const win = ctx;
  for (const f of ['shared/calc.js', 'js/vanning3d.js', 'js/calculator.js']) vm.runInContext(fs.readFileSync(B + f, 'utf8'), ctx, { filename: f });
  win.Vanning3D.mountPreview = noop;
  vm.runInContext('calcVanning()', ctx);
  return { html: (result.entries[0] && result.entries[0].innerHTML) || '', toasts };
}
let ng = 0;
const chk = (n, c, x) => { console.log((c ? 'OK   ' : 'NG   ') + n + (c ? '' : ' → ' + String(x).slice(0, 400))); if (!c) ng++; };
const strip = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const r = run([{ l: 100, w: 100, h: 100, weight: 10, qty: '' }, { l: 50, w: 50, h: 50, weight: 5, qty: '3' }]);
const t = strip(r.html);
chk('個数が空の行は「× 1個」（計算と同じ 1 個）と出す・「× 0個」は出さない', /品種1[^品]*× 1個/.test(t) && !/× 0個/.test(t), t.match(/品種1.{0,120}/) || r.toasts);
chk('個数を入れた行はそのまま「× 3個」', /品種2[^品]*× 3個/.test(t), t.match(/品種2.{0,120}/));
// 寸法が 0・マイナスの行は計算から外す。そのときは、ほかの計算（航空 CW・LCL RT）と同じく外した行を知らせる（以前は黙って外していた）
const r2 = run([{ l: -100, w: 100, h: 100, weight: 5, qty: 3 }, { l: 100, w: 100, h: 100, weight: 5, qty: 2 }]);
chk('寸法がマイナスの行を外したときは「行1 は…合計に入れていません」と知らせる', r2.toasts.some(m => /行1 は/.test(m)), r2.toasts);
const r3 = run([{ l: 100, w: 100, h: 100, weight: 5, qty: 2 }, { l: '', w: '', h: '', weight: '', qty: '' }]);
chk('何も入れていない行は黙って飛ばす（知らせない）', !r3.toasts.some(m => /合計に入れていません/.test(m)), r3.toasts);
console.log(ng ? `\n${ng} 件 NG` : '\nすべて OK');
process.exit(ng ? 1 : 0);
