// 案（パターン）ごとの集荷地・配送先：切り替えで欄が入れ替わる・欄の下の案内・保存→復元・御見積書の併記で案ごとの場所。架空データ・外部接続なし。
//   node scripts/design-tests/pattern-places-test.js   （既定は Industry／CLASSIC=1 で現行／EDITOR=v1 で旧画面／W=390）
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
  await p.waitForTimeout(300);
  ok('出発地側・到着地側の場所の欄が入力できる', await p.evaluate(() => !document.getElementById('z1Place').disabled && !document.getElementById('z3Place').disabled));
  await p.evaluate(() => window.setTransport('fcl'));
  await setPlaces(['川崎市', '日本', 'ハノイ', 'ベトナム']);
  ok('案が 1 つのときは、欄の下の案内を出さない', (await notes()).join('') === '', await notes());

  // LCL案を足す（FCL案の場所を引き継ぐ）
  await p.evaluate(() => window.addModePattern('lcl')); await p.waitForTimeout(400);
  ok('LCL案は、元の案の集荷地・配送先を引き継ぐ', (await places()) === '川崎市|日本|ハノイ|ベトナム', await places());
  let n = await notes();
  ok('案が 2 つになると、欄の下に「この集荷地は「LCL案」の値です」', /集荷地は「LCL案」/.test(n[0]) && /配送先は「LCL案」/.test(n[1]), n);
  await setPlaces(['大阪市', '日本', 'ホーチミン', 'ベトナム']);

  await p.evaluate(() => window.switchPackingPattern(0)); await p.waitForTimeout(400);
  ok('FCL案に戻すと、FCL案の場所（川崎市→ハノイ）に戻る', (await places()) === '川崎市|日本|ハノイ|ベトナム', await places());
  ok('案内も「FCL案」に変わる', /「FCL案」/.test((await notes())[0]), await notes());
  await p.evaluate(() => window.switchPackingPattern(1)); await p.waitForTimeout(400);
  ok('LCL案に切り替えると、LCL案の場所（大阪市→ホーチミン）', (await places()) === '大阪市|日本|ホーチミン|ベトナム', await places());

  // 保存→復元
  const data = await p.evaluate(() => JSON.parse(JSON.stringify(window.gatherAllData())));
  const pats = JSON.parse(data.fields['cond-packing-patterns']).patterns;
  ok('保存データの各案に places が入る', pats[0].places && pats[0].places.z1Place === '川崎市' && pats[1].places.z3Place === 'ホーチミン', pats.map(x => x.places));
  await p.evaluate(() => window.qpNewQuote && window.qpNewQuote()); await p.waitForTimeout(600);
  await p.evaluate(d => window._applyQuoteData(d), data); await p.waitForTimeout(800);
  ok('開き直すと、いまの案（LCL案）の場所が入っている', (await places()) === '大阪市|日本|ホーチミン|ベトナム', await places());
  await p.evaluate(() => window.switchPackingPattern(0)); await p.waitForTimeout(400);
  ok('開き直したあと FCL案へ切り替えても場所が戻る', (await places()) === '川崎市|日本|ハノイ|ベトナム', await places());

  // 御見積書の併記：案ごとの場所で出力し、終わると元に戻す
  const views = await p.evaluate(() => {
    const r = [];
    [0, 1].forEach(i => window.withPatternView(i, () => { const c = window.getConditions(); r.push((c.origin || '') + ' → ' + (c.dest || '')); }));
    return r;
  });
  ok('出力（getConditions）は案ごとの集荷地・配送先になる', /川崎市/.test(views[0]) && /ハノイ/.test(views[0]) && /大阪市/.test(views[1]) && /ホーチミン/.test(views[1]), views);
  ok('出力のあと、画面の欄は元の案（FCL案）の値のまま', (await places()) === '川崎市|日本|ハノイ|ベトナム', await places());
  const pdf = await p.evaluate(() => { try { if (typeof window.buildQuoteDocHtml === 'function') return window.buildQuoteDocHtml(); } catch (e) { return 'ERR ' + e.message; } return null; });
  if (pdf != null) ok('御見積書の HTML を作れる', !/^ERR/.test(pdf), pdf.slice(0, 120));

  // 旧い案（places なし）は、いまの値のまま
  await p.evaluate(() => {
    const el = document.getElementById('cond-packing-patterns');
    const d = JSON.parse(el.value); d.patterns.forEach(x => delete x.places); d.activeIdx = 0; el.value = JSON.stringify(d);
  });
  const d2 = await p.evaluate(() => { const g = JSON.parse(JSON.stringify(window.gatherAllData())); return g; });
  const pp2 = JSON.parse(d2.fields['cond-packing-patterns']); pp2.patterns.forEach(x => delete x.places); d2.fields['cond-packing-patterns'] = JSON.stringify(pp2);
  await p.evaluate(d => window._applyQuoteData(d), d2); await p.waitForTimeout(700);
  const before = await places();
  await p.evaluate(() => window.switchPackingPattern(1)); await p.waitForTimeout(400);
  ok('場所を持たない旧い案に切り替えても、欄は消えない', (await places()) === before, { before, after: await places() });

  ok('エラーなし', errs.length === 0, errs);
  console.log(out.join('\n'));
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - fail}/${out.length} PASS`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
