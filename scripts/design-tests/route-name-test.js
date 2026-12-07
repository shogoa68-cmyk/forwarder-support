// 航路の名前（追加・直す箱の欄）の試験。 node scripts/design-tests/route-name-test.js （既定は Industry／CLASSIC=1 で現行／W=390 でスマホ幅／EDITOR=v1 で旧画面）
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
  await add('ONE', 'YOKOHAMA', 'HONG KONG'); await p.waitForTimeout(300);
  const data = () => p.evaluate(() => JSON.parse(document.getElementById('z2-routes-data').value));
  const vis = sel => p.evaluate(s => { const e = document.querySelector(s); return !!(e && e.getClientRects().length && getComputedStyle(e).display !== 'none'); }, sel);
  ok('航路が 1 本で箱を閉じている間は名前の欄は見えない', !(await vis('#z2RlBox .z2-rl-name')));
  ok('名前の欄に id は無い（案件の項目として保存されない）', await p.evaluate(() => !document.querySelector('#z2RlBox .z2-rl-name').id));
  // ✎ 直す：いまの名前（空）が出る → 入れて直す
  await p.evaluate(() => window.editRouteEntry(0)); await p.waitForTimeout(250);
  ok('直す箱に名前の欄が出る', await vis('#z2RlBox .z2-rl-name'));
  ok('直す箱の名前は空（まだ名前なし）', await p.evaluate(() => document.querySelector('#z2RlBox .z2-rl-name').value === ''));
  await p.fill('#z2RlBox .z2-rl-name', 'FCL直行案');
  await p.evaluate(() => window.addRouteEntry()); await p.waitForTimeout(250);
  let d = await data();
  ok('直すと名前（plan）が保存される', d[0].plan === 'FCL直行案', d[0]);
  ok('カードの見出しに名前が出る', await p.evaluate(() => document.querySelector('#z2RouteList .z2-rcard').textContent.includes('FCL直行案')));
  // もう一度直す：いまの名前が入っている・キャンセルで変わらない
  await p.evaluate(() => window.editRouteEntry(0)); await p.waitForTimeout(250);
  ok('直す箱にいまの名前が入る', await p.evaluate(() => document.querySelector('#z2RlBox .z2-rl-name').value === 'FCL直行案'));
  await p.fill('#z2RlBox .z2-rl-name', '変えたけどやめる');
  await p.evaluate(() => window.routeAddCancel()); await p.waitForTimeout(250);
  d = await data();
  ok('キャンセルすると名前は変わらない', d[0].plan === 'FCL直行案', d[0].plan);
  // 名前を消して直すと名前なしに
  await p.evaluate(() => window.editRouteEntry(0)); await p.waitForTimeout(250);
  await p.fill('#z2RlBox .z2-rl-name', '');
  await p.press('#z2RlBox .z2-rl-name', 'Enter'); await p.waitForTimeout(250);
  d = await data();
  ok('名前を空にして Enter で直すと名前なし', d[0].plan === '' && d.length === 1, d);
  // 追加：名前つきで登録・次の追加では空
  await p.evaluate(() => window.routeAddOpen()); await p.waitForTimeout(250);
  ok('追加の箱にも名前の欄（空）', await vis('#z2RlBox .z2-rl-name') && await p.evaluate(() => document.querySelector('#z2RlBox .z2-rl-name').value === ''));
  await p.fill('#z2RlBox .z2-rl-name', 'LCL案');
  await add('MAERSK', 'TOKYO', 'BUSAN'); await p.waitForTimeout(250);
  d = await data();
  ok('追加した航路に名前が入る', d.length === 2 && d[1].plan === 'LCL案', d.map(r => r.plan));
  await p.evaluate(() => window.routeAddOpen()); await p.waitForTimeout(200);
  ok('登録したあと名前の欄は空に戻る', await p.evaluate(() => document.querySelector('#z2RlBox .z2-rl-name').value === ''));
  ok('ページエラーなし', errs.length === 0, errs);
  console.log(fails ? `\n${fails} 件 FAIL` : '\n全項目 PASS');
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
