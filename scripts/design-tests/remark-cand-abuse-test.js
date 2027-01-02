// 全体リマークの「🔎 よく書く文からプリセット候補を探す」（意地悪テスト・2026-12-31）：ブラウザなしで remark-suggest.js を読み、
//   過去の案件の全体リマークから候補を作る所に変な書き方の文を入れて確かめる。
//   ① 「1.5倍の割増…」「2.5t以上…」：行頭の番号と思って「1.」を外し「5倍の割増…」という別の文を候補に出していた
//   ② 「-18℃以下…」：行頭の「-」を箇条書きの印と思って外し、マイナスが消えていた
//   ③ 「① 本見積は…」「② 本見積は…」：丸数字の後ろに句点が無いと番号を外さず、同じ文が別の候補に分かれていた
//   ④ 「★」「◇」「▪」の箇条書きの印も外して同じ文としてまとめる
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '../../フォワーダー支援');
const noop = () => {};
const store = {};
const ctx = { console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: noop,
  localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, readyState: 'complete', createElement: () => ({}) },
  addEventListener: noop };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'js/quote/remark-suggest.js'), 'utf8'), ctx);
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n, JSON.stringify(x)); } };
const rowsOf = texts => texts.map((t, i) => ({ id: 'r' + i, data: { fields: { remarkTextarea: t } } }));
async function cands(texts) { ctx.cloudGetAllRows = () => rowsOf(texts); ctx.rsPresetPool = () => []; return (await ctx.rsCollectCandidates()).list; }

(async () => {
  let l = await cands(['1.5倍の割増料金がかかります（重量物）', '1.5倍の割増料金がかかります（重量物）', '1.5倍の割増料金がかかります（重量物）']);
  ok('「1.5倍の割増…」は候補の文が「1.5倍」のまま', l.length === 1 && /^1\.5倍の割増料金/.test(l[0].text), l);
  ok('候補の文は書いたままの全角の括弧（重量物）を残す', l.length === 1 && /（重量物）$/.test(l[0].text), l);
  l = await cands(['2.5t以上の貨物は重量物として扱います', '2.5t以上の貨物は重量物として扱います']);
  ok('「2.5t以上…」は「5t以上」にならない', l.length === 1 && /^2\.5t以上/.test(l[0].text), l);
  l = await cands(['-18℃以下での保管が必要な貨物は別途お見積り', '-18℃以下での保管が必要な貨物は別途お見積り']);
  ok('「-18℃以下…」のマイナスが消えない', l.length === 1 && /^-18℃以下/.test(l[0].text), l);
  ok('「℃」は「°C」に変わらない', l.length === 1 && l[0].text.includes('℃'), l);
  l = await cands(['-18℃以下での保管が必要な貨物は別途お見積り', '-20℃以下での保管が必要な貨物は別途お見積り', '18℃以下での保管が必要な貨物は別途お見積り']);
  ok('「-18℃」と「18℃」は別の文（マイナスの有無でまとめない）', l.length === 1 && l[0].n === 2 && /^-/.test(l[0].text), l);
  l = await cands(['- 本見積は燃料費の変動により改定する場合があります', '・本見積は燃料費の変動により改定する場合があります']);
  ok('「- 」「・」の箇条書きの印は今までどおり外して 1 つにまとめる', l.length === 1 && /^本見積は燃料費/.test(l[0].text) && l[0].n === 2, l);
  l = await cands(['① 本見積は燃料費の変動により改定する場合があります', '②本見積は燃料費の変動により改定する場合があります']);
  ok('「①」「②」（句点なし）の番号を外して同じ文としてまとめる', l.length === 1 && /^本見積は燃料費/.test(l[0].text) && l[0].n === 2, l);
  l = await cands(['1. 本見積は燃料費の変動により改定する場合があります', '（２）本見積は燃料費の変動により改定する場合があります']);
  ok('「1. 」「（２）」の番号は今までどおり外してまとめる', l.length === 1 && l[0].n === 2 && /^本見積は/.test(l[0].text), l);
  l = await cands(['・① 本見積は燃料費の変動により改定する場合があります', '★本見積は燃料費の変動により改定する場合があります', '◇ 本見積は燃料費の変動により改定する場合があります', '▪本見積は燃料費の変動により改定する場合があります']);
  ok('「★」「◇」「▪」の印も外して 1 つにまとめる', l.length === 1 && l[0].n === 4, l);
  l = await cands(['10kgを超える場合は別途お見積りとなります', '20kgを超える場合は別途お見積りとなります']);
  ok('数字だけ違う文は今までどおり 1 つにまとめる', l.length === 1 && l[0].n === 2, l);
  l = await cands(['=====================', '=====================']);
  ok('区切り線は候補にしない', l.length === 0, l);
  l = await cands(['', '   ', null]);
  ok('空・空白・無い値でも落ちない', Array.isArray(l) && l.length === 0, l);
  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
