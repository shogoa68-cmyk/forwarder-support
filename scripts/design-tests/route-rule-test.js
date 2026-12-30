// 「依頼の文から入れる」の AI を使わない読み取り（ruleParse）のコンテナの試験。ブラウザ不要：
//   node scripts/design-tests/route-rule-test.js
// 箱やパレットの寸法（120x100x150cm）や金額（USD 20 x 3）を、コンテナ（20GP×100 など）として読んでいた。
const fs = require('fs'), vm = require('vm'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../../フォワーダー支援/js/quote/route-ai.js'), 'utf8');
const noop = () => {};
const doc = { addEventListener: noop, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {} }), body: { appendChild: noop }, readyState: 'complete' };
const ctx = vm.createContext({ document: doc, console, localStorage: { getItem: () => null, setItem: noop }, setTimeout, navigator: {}, addEventListener: noop });
vm.runInContext('var window = this;', ctx);
vm.runInContext(src, ctx);
const p = ctx.routeAiRuleParse;
const cont = t => p(t).containers.map(c => c.type + '×' + c.count).join(' ');
let ng = 0;
const chk = (n, c, x) => { console.log((c ? 'OK   ' : 'NG   ') + n + (c ? '' : ' → ' + JSON.stringify(x))); if (!c) ng++; };
// 今までどおり読むもの
chk('「40HC x 2」は 40HC×2', cont('40HC x 2') === '40HC×2', cont('40HC x 2'));
chk("「20'GP×1 と 40HQ×2」", cont("20'GP×1 と 40HQ×2") === '20GP×1 40HC×2', cont("20'GP×1 と 40HQ×2"));
chk('「2 x 40HC」は 40HC×2', cont('2 x 40HC') === '40HC×2', cont('2 x 40HC'));
chk("「20' x 1, 40' x 3」は両方（読点・カンマのあとも）", cont("20' x 1, 40' x 3") === '20GP×1 40GP×3', cont("20' x 1, 40' x 3"));
chk('「40ft 1本」は 40GP×1', cont('40ft 1本') === '40GP×1', cont('40ft 1本'));
// 意地悪テスト（2026-12-16）：寸法・金額・重さをコンテナにしない
for (const t of ['パレット 120x100x150cm 3枚', '箱 140x120x100', '40×30×20 cm × 5 cartons', 'USD 20 x 3', '重量 1,240 x 2 kg']) {
  const r = p(t);
  chk('「' + t + '」はコンテナとして読まない（モードも FCL にしない）', !r.containers.length && r.mode !== 'fcl', [cont(t), r.mode]);
}
console.log(ng ? `\n${ng} 件 NG` : '\nすべて OK');
process.exit(ng ? 1 : 0);
