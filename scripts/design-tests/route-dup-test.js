// 航路の複製の試験。 node scripts/design-tests/route-dup-test.js （既定は Industry／CLASSIC=1 で現行／W=390 でスマホ幅／EDITOR=v1 で旧画面）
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
  await add('ONE', 'YOKOHAMA', 'HONG KONG'); await p.waitForTimeout(300);
  await p.evaluate(() => { window.prompt = () => 'LCL常温'; window.editRoutePlan(0); window.openRouteSegs(0); document.querySelector('.z2-seg-add').click(); const c = document.querySelector('.z2-seg-carrier'); c.value = 'A社'; c.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.z2-seg-x').click(); }); await p.waitForTimeout(200);
  const data = () => p.evaluate(() => JSON.parse(document.getElementById('z2-routes-data').value));
  ok('カードに［⧉ 複製］のボタンが出る', await p.evaluate(() => !!document.querySelector('#z2RouteList .z2-rcard .z2-rc-dup')));
  // ⋯ メニューにも出る
  await p.evaluate(() => document.querySelector('#z2RouteList .z2-rc-more').click()); await p.waitForTimeout(150);
  ok('［⋯］のメニューに「⧉ 複製する」', await p.evaluate(() => [...document.querySelectorAll('.z2-rc-menu .z2-rc-mi')].some(b => b.textContent === '⧉ 複製する')));
  await p.evaluate(() => [...document.querySelectorAll('.z2-rc-menu .z2-rc-mi')].find(b => b.textContent === '⧉ 複製する').click()); await p.waitForTimeout(300);
  let d = await data();
  ok('複製すると航路が 2 本・複製は元の直後', d.length === 2 && d[1].pol === 'YOKOHAMA' && d[1].pod === 'HONG KONG' && d[1].carrier === 'ONE', d);
  ok('中身（区間）も写る・別の配列', d[1].segs && d[1].segs.length === 1 && d[1].segs[0].carrier === 'A社', d[1].segs);
  ok('案の名前は「（コピー）」付き', d[1].plan === 'LCL常温（コピー）', d[1].plan);
  ok('元は採用のまま・複製は採用しない', d[0].enabled !== false && d[0].adopt === 'adopt' && d[1].enabled === false && d[1].adopt === '', d.map(r => [r.enabled, r.adopt]));
  ok('rid は別', d[0].rid && d[1].rid && d[0].rid !== d[1].rid, d.map(r => r.rid));
  // カードのボタンで複製（2 回目は（コピー2））
  await p.evaluate(() => document.querySelector('#z2RouteList .z2-rcard[data-i="0"] .z2-rc-dup').click()); await p.waitForTimeout(300);
  d = await data();
  ok('ボタンでも複製でき、名前は「（コピー2）」', d.length === 3 && d[1].plan === 'LCL常温（コピー2）' && d[2].plan === 'LCL常温（コピー）', d.map(r => r.plan));
  // 複製を直しても元は変わらない
  await p.evaluate(() => { window.openRouteSegs(1); const c = document.querySelector('.z2-seg-carrier'); c.value = 'B社'; c.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.z2-seg-x').click(); }); await p.waitForTimeout(200);
  d = await data();
  ok('複製の区間を変えても元の区間は変わらない', d[0].segs[0].carrier === 'A社' && d[1].segs[0].carrier === 'B社', d.map(r => r.segs));
  // 複製を採用にすると元は未定へ
  await p.evaluate(() => window.adoptRoute(1)); await p.waitForTimeout(200);
  d = await data();
  ok('複製を採用にすると元は未定に戻る（採用は 1 本）', d.filter(r => r.adopt === 'adopt').length === 1 && d[1].adopt === 'adopt', d.map(r => r.adopt));
  // 案のない航路の複製は案なしのまま・使用不可は写る
  await add('MAERSK', 'TOKYO', 'BUSAN'); await p.waitForTimeout(200);
  await p.evaluate(() => { const n = JSON.parse(document.getElementById('z2-routes-data').value).length - 1; window.prompt = () => '寄港なし'; window.toggleRouteNg(n); window.duplicateRoute(n); }); await p.waitForTimeout(300);
  d = await data();
  const last = d[d.length - 1];
  ok('案の無い航路の複製は案なし・使用不可と理由は写る', last.carrier === 'MAERSK' && !last.plan && last.ng === true, last);
  ok('ページエラーなし', errs.length === 0, errs);
  console.log(fails ? `\n${fails} 件 FAIL` : '\n全項目 PASS');
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
