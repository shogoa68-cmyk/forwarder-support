// iPhone・iPad だけ viewport に maximum-scale=1 を足す（入力欄を押したときの自動拡大を止める）ことの試験（2026-12）。
// Android・PC では足さない（指での拡大まで止まるため）。使い方: node scripts/design-tests/ios-zoom-test.js
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' → ' + JSON.stringify(d) : '')); } };
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const cases = [
    ['iPhone', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, true],
    ['Android', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true }, false],
    ['PC', { viewport: { width: 1400, height: 900 } }, false],
  ];
  for (const [name, opt, want] of cases) {
    const ctx = await b.newContext({ ...opt, locale: 'ja-JP' });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(600);
    const c = await p.evaluate(() => document.querySelector('meta[name="viewport"]').content);
    ok(name + (want ? ' は maximum-scale=1 を足す' : ' は足さない'), /maximum-scale=1/.test(c) === want, c);
    ok(name + ' は width=device-width のまま', /width=device-width/.test(c), c);
    ok(name + ' ページのエラーなし', errs.length === 0, errs.slice(0, 3));
    await ctx.close();
  }
  // iPad（デスクトップ表示の UA）
  const ctx = await b.newContext({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', viewport: { width: 820, height: 1180 }, hasTouch: true });
  await ctx.addInitScript(() => { Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }); Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 }); });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); await p.goto(URL, { waitUntil: 'domcontentloaded' });
  ok('iPad（Mac 表示）も足す', /maximum-scale=1/.test(await p.evaluate(() => document.querySelector('meta[name="viewport"]').content)));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
