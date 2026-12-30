// パレタイズ計算の「計算できるパレット数の上限（60）」の試験。ブラウザ不要：
//   node scripts/design-tests/pallet-cap-test.js
// 箱が多くて 60 パレットを超えるとき、以前は「合計必要パレット数 60 パレット」と出し、
// 残りを「寸法が大きすぎる可能性」の積み残しとして知らせていた（本当は 60 パレットでは足りない）。
const fs = require('fs'), vm = require('vm'), path = require('path');
const B = path.join(__dirname, '../../フォワーダー支援/');
const noop = () => {};
const val = v => ({ value: v });
let toasts = [];
function makeDoc(rows, extra) {
  const ids = Object.assign({ 'pal-unit': val('mm'), 'pal-size': val('1100x1100'), 'pal-max-height': val('1500'), 'pal-max-weight': val('') }, extra || {});
  const result = { style: {}, entries: [], querySelectorAll: () => result.entries, insertBefore(e) { result.entries.unshift(e); }, firstChild: null };
  ids['pal-result'] = result;
  ids['pal-rows-wrap'] = { querySelectorAll: () => rows.map(r => ({ querySelector: sel => { const k = (sel.match(/data-key="([^"]+)"/) || [])[1]; return k in r ? val(String(r[k])) : null; } })) };
  return { ids, result, doc: { addEventListener: noop, getElementById: id => ids[id] || null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {} }), body: {}, readyState: 'complete' } };
}
function run(rows, extra) {
  const { doc, result } = makeDoc(rows, extra);
  toasts = [];
  const win = { addEventListener: noop, document: doc, location: { search: '' }, matchMedia: () => ({ matches: false, addEventListener: noop }) };
  win.window = win;
  const ctx = vm.createContext({ window: win, document: doc, console, localStorage: { getItem: () => null, setItem: noop }, setTimeout, clearTimeout, navigator: {}, performance,
    quoteShowToast: (m) => toasts.push(m) });
  for (const f of ['shared/calc.js', 'js/vanning3d.js', 'js/calculator.js']) vm.runInContext(fs.readFileSync(B + f, 'utf8'), ctx, { filename: f });
  win.Vanning3D.mountPreview = noop;   // 3D の描画はしない
  vm.runInContext('calcPalletize()', ctx);
  return (result.entries[0] && result.entries[0].innerHTML) || '';
}
let ng = 0;
const chk = (n, c, x) => { console.log((c ? 'OK   ' : 'NG   ') + n + (c ? '' : ' → ' + String(x).slice(0, 400))); if (!c) ng++; };
const strip = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

// 段積みできない箱 2,000 個：1 パレットに 1 段（約 19 個）しか載らないので 60 パレットでは足りない
let h = strip(run([{ l: 300, w: 200, h: 150, weight: 5, total: 2000, stack: 'ng' }]));
chk('60 パレットを超えるときは「60 パレット以上」と出す（60 パレットで足りるように見せない）', /60\s*パレット以上/.test(h), h.match(/合計必要パレット数[^。]{0,40}/));
chk('残りは「寸法が大きすぎる」ではなく、上限を超えて計算していないと知らせる', /60\s*パレットまで/.test(h) && !/寸法が大きすぎる品種/.test(h), h.match(/⚠️[^。]*。/));
// 上限に届かないときは従来どおり
h = strip(run([{ l: 300, w: 200, h: 150, weight: 5, total: 100, stack: 'ok' }]));
chk('上限に届かないときは従来どおり「N パレット」だけ', /合計必要パレット数\s*\d+\s*パレット/.test(h) && !/パレット以上/.test(h), h.match(/合計必要パレット数[^。]{0,40}/));
// 本当に大きすぎる箱は従来どおりの知らせ（上限の知らせは出さない）
h = strip(run([{ l: 300, w: 200, h: 150, weight: 5, total: 10, stack: 'ok' }, { l: 2000, w: 2000, h: 150, weight: 5, total: 3, stack: 'ok' }]));
chk('大きすぎる箱の積み残しは従来どおりの知らせ', /寸法が大きすぎる/.test(h) && !/パレットまで/.test(h), h.match(/⚠️[^。]*。/));
// 自分で入れたパレットの大きさが 0・マイナスのときは「パレットサイズを入力してください」（以前は「箱が大きすぎます」と出ていた）
run([{ l: 300, w: 200, h: 150, weight: 5, total: 10, stack: 'ok' }], { 'pal-size': val('custom'), 'pal-pw': val('0'), 'pal-pd': val('-1100') });
chk('パレットの大きさが 0・マイナスなら、大きさを入れるよう知らせる', toasts.some(t => /パレットサイズを入力/.test(t)) && !toasts.some(t => /大きすぎ/.test(t)), toasts);
// 寸法がマイナスの箱の行を外したときは知らせる（以前は黙って外していた）
run([{ l: -300, w: 200, h: 150, weight: 5, total: 10, stack: 'ok' }, { l: 300, w: 200, h: 150, weight: 5, total: 10, stack: 'ok' }]);
chk('寸法がマイナスの行を外したときは「行1 は…合計に入れていません」と知らせる', toasts.some(m => /行1 は/.test(m)), toasts);
console.log(ng ? `\n${ng} 件 NG` : '\nすべて OK');
process.exit(ng ? 1 : 0);
