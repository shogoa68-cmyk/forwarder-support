// 意地悪テスト：明細の「本数と連動」で、単位の書き方からコンテナの種類を読むところ（js/quote/ctn-link.js の ctnUnitTarget）
//   node scripts/design-tests/ctn-unit-abuse-test.js   （ブラウザ不要）
// 「per 20'GP」「40'HQあたり」「毎 40HC」「PER CNTR」「40フィートコンテナ」など、よくある書き方でも連動させる。
// 一方で「20'GP/日」（デマレージなど 1 日あたり）や「40'HQ RF」（種類が 2 つ）のような、本数とそろえてはいけない書き方は対象外のまま。
const fs = require('fs'), vm = require('vm'), path = require('path');
const noop = () => {};
const ctx = { console, setTimeout, clearTimeout, setInterval: () => 0,
  document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, readyState: 'complete' },
  addEventListener: noop };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../フォワーダー支援/js/quote/ctn-link.js'), 'utf8'), ctx);
const show = t => t ? (t.all ? 'all' : t.teu ? 'teu' : t.size + (t.kind || '*')) : '-';
let fail = 0, n = 0;
const ok = (u, want) => { n++; const got = show(ctx.ctnUnitTarget(u)); const p = got === want; if (!p) fail++; console.log((p ? 'PASS ' : 'FAIL ') + JSON.stringify(u) + ' → ' + got + (p ? '' : '（期待 ' + want + '）')); };

// これまでどおり読めるもの
ok("20'GP", '20GP'); ok("40' HC", '40HQ'); ok('40FT', '40*'); ok('45HC', '45HQ'); ok('VAN', 'all'); ok('CNTR', 'all'); ok('TEU', 'teu');
ok('２０’ＧＰ', '20GP'); ok("40'HQ.", '40HQ'); ok('20GP(SOC)', '20GP'); ok("/ 40'HC", '40HQ');
// 「あたり」「per」「毎」つき
ok("per 20'GP", '20GP'); ok("PER 40'HC", '40HQ'); ok("@40'HQ", '40HQ'); ok("40'HQあたり", '40HQ'); ok("20'GP当たり", '20GP');
ok("20'GP毎", '20GP'); ok('毎 40HC', '40HQ'); ok("each 20'", '20*'); ok("20'GPにつき", '20GP');
ok('PER CNTR', 'all'); ok('CNTR毎', 'all'); ok('per container', 'all'); ok('TEU毎', 'teu'); ok('per TEU', 'teu'); ok('TEUあたり', 'teu');
// 「コンテナ」「VAN」「SOC」が後ろに付く・フィート
ok('40フィート', '40*'); ok('20フィートコンテナ', '20*'); ok("40'HQ CNTR", '40HQ'); ok("20'GP CONTAINER", '20GP'); ok("20' DRY VAN", '20GP');
ok("20'GP SOC", '20GP'); ok("40'HQ COC", '40HQ'); ok('40ﾌｨｰﾄ HC', '40HQ'); ok("40'HQ/本", '40HQ'); ok("per 40'HQ コンテナ", '40HQ');
// フラットラックの「40FR」「20FL」（F を「フィート」と読んで外していた）
ok('40FR', '40FR'); ok('20FR', '20FR'); ok('40FL', '20FR'.replace('20','40')); ok('40F', '40*'); ok('40FTHC', '40HQ');
// 本数とそろえてはいけない書き方（対象外のまま）
ok("20'GP/日", '-'); ok("40'HQ/DAY", '-'); ok("20'GP/日あたり", '-'); ok("per 20'GP per day", '-'); ok("40'HQ RF", '-');
ok('B/L', '-'); ok('KG', '-'); ok('R/T', '-'); ok('PERIOD', '-'); ok('per day', '-'); ok('per B/L', '-'); ok("20'/40'", '-');
ok('', '-'); ok('   ', '-'); ok('毎', '-'); ok('あたり', '-'); ok('per', '-'); ok("20'GP×2", '-'); ok('CBM毎', '-');
console.log('\n' + (n - fail) + '/' + n + ' PASS');
process.exit(fail ? 1 : 0);
