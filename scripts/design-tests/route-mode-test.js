// 航路ごとの輸送モードの試験。 node scripts/design-tests/route-mode-test.js （既定は Industry／CLASSIC=1 で現行／W=390 でスマホ幅／EDITOR=v1 で旧画面）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
let fails = 0; const ok = (n, c, x) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(x))); };
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const q = process.env.EDITOR === 'v1' ? '?editor=v1' : '?editor=v2';
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html${q}`;
  const W = +(process.env.W || 1500);
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(cl => { try { localStorage.setItem('fwd.uiMode', 'detail'); if (!cl) localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} }, !!process.env.CLASSIC);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1200);
  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(800);
  const add = (c, pol, pod) => p.evaluate(([c, pol, pod]) => { document.getElementById('z2Carrier').value = c; document.getElementById('z2Pol').value = pol; document.getElementById('z2Pod').value = pod; window.addRouteEntry(); }, [c, pol, pod]);
  await p.evaluate(() => { if (typeof window.editorV2Go === 'function') window.editorV2Go(2, true); }); await p.waitForTimeout(300);
  await p.evaluate(() => { if (typeof window.editorV2Go === 'function') window.editorV2Go(2, true); }); await p.waitForTimeout(300);
  const data = () => p.evaluate(() => JSON.parse(document.getElementById('z2-routes-data').value));
  const mode = () => p.evaluate(() => document.getElementById('cond-mode').value);
  await p.evaluate(() => { const s = document.getElementById('cond-incoterms'); s.value = s.options[2].value; s.dispatchEvent(new Event('change', { bubbles: true })); window.setTransport('fcl'); }); await p.waitForTimeout(200);
  await add('ONE', 'YOKOHAMA', 'HONG KONG'); await p.waitForTimeout(250);
  let d = await data();
  ok('最初の航路は、いまの見積のモード（FCL）を持つ', d[0].mode === 'fcl', d[0]);
  ok('カードの見出しに「FCL」の札', await p.evaluate(() => (document.querySelector('#z2RouteList .z2-rcard .z2-rc-mode') || {}).textContent === 'FCL'));
  // 追加の箱：モードの初期値はいまのモード → AIR にして登録
  await p.evaluate(() => window.routeAddOpen()); await p.waitForTimeout(200);
  ok('追加の箱にモードの欄（初期値はいまのモード）', await p.evaluate(() => document.querySelector('#z2RlBox .z2-rl-mode').value === 'fcl'));
  await p.evaluate(() => { const m = document.querySelector('#z2RlBox .z2-rl-mode'); m.value = 'air'; });
  await add('NH CARGO', 'NARITA', 'HONG KONG'); await p.waitForTimeout(250);
  d = await data();
  ok('2 本目は AIR・採用はまだ 1 本目', d[1].mode === 'air' && d[0].adopt === 'adopt' && d[1].adopt !== 'adopt', d.map(r => [r.mode, r.adopt]));
  ok('採用していない航路のモードでは見積のモードは変わらない', await mode() === '海上（FCL）', await mode());
  // 採用を切り替えるとモードが変わる
  await p.evaluate(() => window.adoptRoute(1)); await p.waitForTimeout(250);
  ok('AIR の航路を採用 → 見積のモードが航空（AIR）', await mode() === '航空（AIR）', await mode());
  await p.evaluate(() => window.adoptRoute(0)); await p.waitForTimeout(250);
  ok('FCL の航路を採用 → 海上（FCL）に戻る', await mode() === '海上（FCL）', await mode());
  // ② ルートのモードのボタンを押す → 採用中の航路のモードも直る
  await p.evaluate(() => { const g = document.getElementById('seaAirBtns').closest('.cond-prim-group'); g && g.classList.remove('cf-hide'); document.getElementById('seaAirBtns').scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(150);
  const shown = await p.evaluate(() => { const b = document.querySelector('#seaAirBtns .cond-prim-btn[data-transport="lcl"]'); return !!(b && b.getClientRects().length); });
  if (shown) {
    await p.click('#seaAirBtns .cond-prim-btn[data-transport="lcl"]'); await p.waitForTimeout(300);
    d = await data();
    ok('モードのボタンで LCL → 採用中の航路も LCL・ほかの航路は AIR のまま', d[0].mode === 'lcl' && d[1].mode === 'air' && await mode() === '海上（LCL）', d.map(r => r.mode));
  } else {
    await p.evaluate(() => { const b = document.querySelector('#seaAirBtns .cond-prim-btn[data-transport="lcl"]'); b.click(); });
    ok('（ボタンが見えない画面）プログラムの切替では航路のモードは変えない', (await data())[0].mode === 'fcl');
    await p.evaluate(() => { window.setTransport('fcl'); });
  }
  // ✎ 直す：モードの欄にいまの値 → RO/RO に直す（採用していない航路なので見積は変わらない）
  const before = await mode();
  await p.evaluate(() => window.editRouteEntry(1)); await p.waitForTimeout(250);
  ok('直す箱にその航路のモード（AIR）', await p.evaluate(() => document.querySelector('#z2RlBox .z2-rl-mode').value === 'air'));
  await p.evaluate(() => { document.querySelector('#z2RlBox .z2-rl-mode').value = 'roro'; window.addRouteEntry(); }); await p.waitForTimeout(250);
  d = await data();
  ok('直すとモードが RO/RO に・見積のモードはそのまま', d[1].mode === 'roro' && await mode() === before, [d[1].mode, await mode()]);
  // 採用中の航路のモードを直すと、見積のモードもすぐ変わる
  await p.evaluate(() => { window.editRouteEntry(0); document.querySelector('#z2RlBox .z2-rl-mode').value = 'air'; window.addRouteEntry(); }); await p.waitForTimeout(250);
  ok('採用中の航路を AIR に直す → 見積のモードも航空（AIR）', await mode() === '航空（AIR）', await mode());
  await p.evaluate(() => { window.editRouteEntry(0); document.querySelector('#z2RlBox .z2-rl-mode').value = 'fcl'; window.addRouteEntry(); }); await p.waitForTimeout(250);
  await p.evaluate(() => { window.editRouteEntry(1); document.querySelector('#z2RlBox .z2-rl-mode').value = 'air'; window.addRouteEntry(); }); await p.waitForTimeout(250);
  // 案（物量パターン）ごとに採用する航路を変えると、案の切替でモードも変わる
  await p.evaluate(() => { window.prompt = () => '案2'; window.addPackingPattern(); }); await p.waitForTimeout(300);
  await p.evaluate(() => window.adoptRoute(1)); await p.waitForTimeout(250);
  ok('案2で AIR の航路を採用 → 航空', await mode() === '航空（AIR）', await mode());
  await p.evaluate(() => window.switchPackingPattern(0)); await p.waitForTimeout(300);
  ok('案1へ切り替え → 案1で採用の FCL の航路のモード', await mode() === '海上（FCL）', await mode());
  await p.evaluate(() => window.switchPackingPattern(1)); await p.waitForTimeout(300);
  ok('案2へ戻す → 航空', await mode() === '航空（AIR）', await mode());
  ok('案のタブの色も航路のモード（案1＝FCL・案2＝AIR）', await p.evaluate(() => { const c = [...document.querySelectorAll('#qtyPatternBar .qpat-chip')]; return c[0].classList.contains('is-fcl') && c[1].classList.contains('is-air'); }));
  const views = await p.evaluate(() => (window.getOutputPatternViews() || []).map(v => v.mode));
  ok('御見積書の案の併記は、モードの違う 2 案として出る', views.join(',') === 'fcl,air', views);
  const pdfMode = await p.evaluate(() => window.withPatternView(0, () => document.getElementById('cond-mode').value));
  ok('出力の案1は海上（FCL）・終わると元（航空）に戻る', pdfMode === '海上（FCL）' && await mode() === '航空（AIR）', [pdfMode, await mode()]);
  // 検索用の列：全部の航路のモード
  const conds = await p.evaluate(() => window.quoteCaseConds(window.gatherAllData().fields).modes);
  ok('検索用のモードに FCL と AIR の両方', conds.includes('海上（FCL）') && conds.includes('航空（AIR）'), conds);
  // 保存と復元
  const saved = await p.evaluate(() => JSON.stringify(window.gatherAllData()));
  await p.evaluate(s => { window.qpNewQuote(); }, saved); await p.waitForTimeout(500);
  await p.evaluate(s => window._applyQuoteData(JSON.parse(s)), saved); await p.waitForTimeout(600);
  d = await data();
  ok('保存して開き直してもモードが残る', d[0].mode === 'fcl' && d[1].mode === 'air', d.map(r => r.mode));
  ok('ページエラーなし', errs.length === 0, errs);
  console.log(fails ? `\n${fails} 件 FAIL` : '\n全項目 PASS');
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
