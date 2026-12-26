// 業界ニュースの「記事に出てくる日付」（📅 12/15（あと N 日））の試験。ブラウザ不要：
//   node scripts/design-tests/news-effdate-test.js
// industry-news.js の effDate を取り出して動かす（今日は 2026-12-01 に固定）。
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../../フォワーダー支援/js/industry-news.js'), 'utf8');
function grab(name) {
  const i = src.indexOf('function ' + name + '(');
  let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}') { d--; if (!d) break; } }
  return src.slice(i, j + 1);
}
const line = re => (src.match(re) || [''])[0];
const RealDate = Date;
class FakeDate extends RealDate { constructor(...a) { super(...(a.length ? a : [2026, 11, 1, 10, 0, 0])); } static now() { return new RealDate(2026, 11, 1, 10).getTime(); } }
const effDate = new Function('Date', line(/const DAY = \d+;/) + '\n' + line(/const dayNum = s => .*;/) + '\n' + grab('effDate') + '\nreturn effDate;')(FakeDate);
const art = t => ({ title: t, summary: '', points: [], sales_angle: '', pub_date: '2026-12-01' });
let ng = 0;
const chk = (n, c, x) => { console.log((c ? 'OK   ' : 'NG   ') + n + (c ? '' : ' → ' + JSON.stringify(x))); if (!c) ng++; };
let e = effDate(art('12月15日から新しい運賃'));
chk('「12月15日から」は 12/15（あと 14 日）', e && e.label === '12/15' && e.days === 14, e);
// 意地悪テスト（2026-12-18）
e = effDate(art('１２月１５日から新しい運賃'));
chk('全角の「１２月１５日」も 12/15（以前は日付として読まなかった）', e && e.label === '12/15', e);
e = effDate(art('12月31日まで受付、11月31日に開始'));
chk('ない日付「11月31日」は使わない（以前は 12/1 になった）', e && e.label === '12/31', e);
console.log(ng ? `\n${ng} 件 NG` : '\nすべて OK');
process.exit(ng ? 1 : 0);
