// 🚚 国内陸送の注意点の原稿・作り直し・見直しの見張り（scripts/build-road-rules.js）の試験。通信なし。
//   node scripts/road-rules-tests/road-rules-test.js
const fs = require('fs'), path = require('path'), os = require('os');
const B = require('../build-road-rules.js');
let FAIL = 0; const ok = (n, c, d) => { if (!c) FAIL++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
const { errs, j } = B.load();
ok('いまの原稿に誤りがない', errs.length === 0, errs);
ok('data/road-rules.js は原稿と同じ', fs.readFileSync(B.OUT, 'utf8') === B.render(j));
const data = B.buildData(j);
ok('全項目に出典（e-Gov のリンク）', data.every(x => x.src.length && x.src.every(s => /^https:\/\//.test(s.url))));
// 壊れた原稿
const tmp = path.join(os.tmpdir(), 'rr-' + process.pid + '.json');
const bad = JSON.parse(JSON.stringify(j));
bad.items[0].src = ['nolaw']; bad.items[1].level = 'xx'; bad.items[2].checked = '2026/1/1'; bad.items.push(Object.assign({}, bad.items[3])); bad.laws.doko.lawId = 'bad';
fs.writeFileSync(tmp, JSON.stringify(bad));
const e2 = B.load(tmp).errs.join('\n'); fs.unlinkSync(tmp);
ok('無い法律・level・日付・id の重なり・lawId を見つける', /laws にありません/.test(e2) && /level/.test(e2) && /checked/.test(e2) && /重なって/.test(e2) && /lawId/.test(e2), e2);
// 古い項目
const s = B.staleItems(j, 180, '2030-01-01');
ok('日付を進めると古い項目として出る', s.length === j.items.length && s[0].days > 180, s.length);
ok('今日はすべて新しい', B.staleItems(j, 180).length === 0);
// 改正の読み取り（e-Gov 法令 API v2 の形の例）
const resp = { law_info: { law_id: 'X' }, revisions: [
  { law_revision_id: 'a', amendment_promulgate_date: '2025-06-01', amendment_enforcement_date: '2026-04-01', amendment_law_title: '旧い改正' },
  { law_revision_id: 'b', amendment_promulgate_date: '2026-11-20', amendment_enforcement_date: '2027-04-01', amendment_law_title: '新しい改正' },
  { law_revision_id: 'c', amendment_promulgate_date: '2026-11-20', amendment_enforcement_date: '2027-04-01', amendment_law_title: '新しい改正' }] };
const list = B.amendDates(resp);
ok('改正の日付を読む', list.length === 3, list);
const nw = B.newAmendments(list, '2026-10-01');
ok('見直しの日より後の改正だけ・重なりは 1 件', nw.length === 1 && nw[0].title === '新しい改正', nw);
ok('施行が後なら公布が前でも拾う', B.newAmendments(list, '2026-01-01').length === 2);
// 通信の差し替え
(async () => {
  const one = { laws: { a: j.laws.doko, b: j.laws.doro }, items: [Object.assign({}, j.items[0], { src: ['a'] })] };
  const r = await B.checkAmend(one, async (u) => u.includes(j.laws.doro.lawId) ? { ok: false, status: 503 } : { ok: true, json: async () => resp });
  ok('改正あり・関係する項目つき', r[0].news.length >= 1 && r[0].items[0] === j.items[0].id, r[0]);
  ok('取れない法律はエラーとして返す（止まらない）', r[1].error === 'HTTP 503', r[1]);
  const r2 = await B.checkAmend(one, async () => ({ ok: true, json: async () => ({ foo: 1 }) }));
  ok('形が違う応答は「読み取れませんでした」', /読み取れません/.test(r2[0].error), r2[0]);
  console.log(FAIL ? 'FAIL ' + FAIL : 'ALL PASS'); process.exit(FAIL ? 1 : 0);
})();
