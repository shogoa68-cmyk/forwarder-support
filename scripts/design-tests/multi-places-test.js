// 集荷地・配送先を複数（2 か所目以降）：追加・入力・出力（getConditions／プレビュー／御見積書）・保存→復元・案ごと・ゾーン OFF・削除。架空データ・外部接続なし。
//   node scripts/design-tests/multi-places-test.js   （既定は Industry／CLASSIC=1 で現行／EDITOR=v1 で旧画面／W=390）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const q = process.env.EDITOR === 'v1' ? '?editor=v1' : '';
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html${q}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: +(process.env.W || 1400), height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(cl => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify(cl ? { site: false, doc: false } : { site: true, doc: true })); } catch (e) {} }, !!process.env.CLASSIC);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); p.setDefaultTimeout(10000);
  const out = []; const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(1200);

  const places = () => p.evaluate(() => ['z1Place', 'z1Country', 'z3Place', 'z3Country'].map(id => document.getElementById(id).value).join('|'));
  const setPlaces = (a) => p.evaluate(a => ['z1Place', 'z1Country', 'z3Place', 'z3Country'].forEach((id, i) => { const el = document.getElementById(id); el.value = a[i]; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }), a);
  const notes = () => p.evaluate(() => [1, 3].map(z => { const n = document.getElementById(`z${z}PlaceNote`); return n && !n.hidden ? n.textContent : ''; }));

  // 出発地側・到着地側を ON
  await p.evaluate(() => { ['zone1Btn', 'zone3Btn'].forEach(id => { const b = document.getElementById(id); if (b && b.getAttribute('aria-checked') !== 'true' && !b.classList.contains('active')) b.click(); }); });
  await p.evaluate(() => { const s2 = document.querySelector('#e2Steps [data-e2s="2"]'); if (s2) s2.click(); else window.openQuoteSectionFromDigest('section-cond'); }); await p.waitForTimeout(400);
  const st = () => p.evaluate(() => ({ more1: document.getElementById('z1PlacesMore').value, rows1: document.querySelectorAll('#z1PlacesList .zm-row').length, rows3: document.querySelectorAll('#z3PlacesList .zm-row').length, origin: window.getConditions().origin, dest: window.getConditions().dest }));
  ok('「＋ 集荷地を追加」「＋ 配送先を追加」が出る', await p.evaluate(() => { const a = document.getElementById('z1PlacesAdd'), b = document.getElementById('z3PlacesAdd'); return a && b && a.offsetParent && b.offsetParent && /集荷地/.test(a.textContent) && /配送先/.test(b.textContent) && !a.disabled; }));
  await p.evaluate(() => { const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }; set('z1Place', '川崎市'); set('z1Country', '日本'); set('z3Place', 'ハノイ'); set('z3Country', 'ベトナム'); });
  ok('1 か所だけのときは従来どおり', (await st()).origin === '川崎市, 日本', await st());
  await p.evaluate(() => document.getElementById('z1PlacesAdd').click()); await p.waitForTimeout(150);
  ok('追加すると 2 か所目の行が出て、国は 1 か所目を引き継ぐ', await p.evaluate(() => { const r = document.querySelector('#z1PlacesList .zm-row'); return r && r.querySelector('.zm-c').value === '日本' && document.activeElement === r.querySelector('.zm-p'); }));
  await p.keyboard.type('横浜市'); await p.waitForTimeout(100);
  await p.evaluate(() => document.getElementById('z1PlacesAdd').click()); await p.waitForTimeout(150);
  await p.keyboard.type('厚木市');
  let s1 = await st();
  ok('出力の集荷地は「／」で並ぶ', s1.origin === '川崎市, 日本 ／ 横浜市, 日本 ／ 厚木市, 日本', s1);
  ok('隠し項目に 2 か所目以降が入る', JSON.parse(s1.more1).length === 2, s1.more1);
  ok('入力中に行が作り直されない（焦点が残る）', await p.evaluate(() => document.activeElement && document.activeElement.classList.contains('zm-p') && document.activeElement.value === '厚木市'));
  await p.evaluate(() => document.getElementById('z3PlacesAdd').click()); await p.keyboard.type('ハイフォン');
  ok('配送先も複数にできる', (await st()).dest === 'ハノイ, ベトナム ／ ハイフォン, ベトナム', await st());
  const pv = await p.evaluate(() => { try { return typeof window.buildQuoteDocHtml === 'function' ? window.buildQuoteDocHtml() : ''; } catch (e) { return 'ERR ' + e.message; } });
  if (pv) ok('御見積書に 2 か所目の集荷地が出る', /横浜市/.test(pv) && /ハイフォン/.test(pv), pv.slice(0, 80));
  if (process.env.SHOT) { await p.evaluate(() => document.getElementById('zone1Card').scrollIntoView({block:'center'})); await p.waitForTimeout(200); await p.screenshot({ path: process.env.SHOT }); }
  ok('出発地側の見出しの要約に「ほか2か所」', await p.evaluate(() => /川崎市 ほか2か所/.test((document.querySelector('#zone1Card .rf-end-sum') || {}).textContent || '')), await p.evaluate(() => (document.querySelector('#zone1Card .rf-end-sum') || {}).textContent));
  // 保存→復元
  const data = await p.evaluate(() => JSON.parse(JSON.stringify(window.gatherAllData())));
  ok('保存データに z1PlacesMore が入る', /横浜市/.test(data.fields.z1PlacesMore || ''), data.fields.z1PlacesMore);
  await p.evaluate(() => window.qpNewQuote && window.qpNewQuote()); await p.waitForTimeout(600);
  ok('新規作成で 2 か所目以降は消える', (await st()).rows1 === 0, await st());
  await p.evaluate(d => window._applyQuoteData(d), data); await p.waitForTimeout(800);
  s1 = await st();
  ok('開き直すと 2 か所目以降の行が戻る', s1.rows1 === 2 && s1.rows3 === 1 && /厚木市/.test(s1.origin), s1);
  // 削除
  await p.evaluate(() => document.querySelectorAll('#z1PlacesList .zm-del')[0].click()); await p.waitForTimeout(150);
  s1 = await st();
  ok('✕ でその場所だけ外れる', s1.rows1 === 1 && s1.origin === '川崎市, 日本 ／ 厚木市, 日本', s1);
  // 案ごと
  await p.evaluate(() => window.setTransport('fcl'));
  await p.evaluate(() => window.addModePattern('lcl')); await p.waitForTimeout(400);
  ok('新しい案は 2 か所目以降も引き継ぐ', (await st()).rows1 === 1, await st());
  await p.evaluate(() => document.querySelectorAll('#z1PlacesList .zm-del')[0].click()); await p.waitForTimeout(150);
  ok('LCL案では 1 か所だけにできる', (await st()).origin === '川崎市, 日本', await st());
  await p.evaluate(() => window.switchPackingPattern(0)); await p.waitForTimeout(400);
  ok('FCL案に戻すと 2 か所目が戻る', /厚木市/.test((await st()).origin) && (await st()).rows1 === 1, await st());
  const views = await p.evaluate(() => { const r = []; [0, 1].forEach(i => window.withPatternView(i, () => r.push(window.getConditions().origin))); return r; });
  ok('案の併記の出力も案ごと', /厚木市/.test(views[0]) && !/厚木市/.test(views[1]), views);
  ok('併記のあと画面の行は元のまま', (await st()).rows1 === 1, await st());
  // ゾーン OFF
  await p.evaluate(() => document.getElementById('zone1Btn').click()); await p.waitForTimeout(200);
  ok('出発地側を OFF にすると追加の行も入力できない', await p.evaluate(() => [...document.querySelectorAll('#z1PlacesBox input:not([type=hidden])')].every(i => i.disabled)));
  // 類似案件プレビュー（cloud.js）の表示
  ok('エラーなし', errs.length === 0, errs);
  console.log(out.join('\n'));
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - fail}/${out.length} PASS`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
