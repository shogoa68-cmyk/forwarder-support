// スマホ幅で見積の入力中に別の画面へ移ったとき、見積の下の固定ドック（［プレビュー｜PDF 出力｜保存］・#quoteActionDock）が
// 残らないことの試験（2026-12）。以前は［📡 事前申告 ›］（filingOpen）などで移ると、ドックが残って下のメニューを隠していた。
// 使い方: node scripts/design-tests/dock-leave-test.js   （W=1400 で PC 幅も）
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
  const W = Number(process.env.W) || 390;
  const ctx = await b.newContext({ viewport: { width: W, height: 844 }, locale: 'ja-JP' });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  const dock = () => p.evaluate(() => { const e = document.getElementById('quoteActionDock'); if (!e) return null; const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && e.getBoundingClientRect().height > 0; });
  await p.evaluate(() => { window.switchTab('quote-make'); window.qpShowEditor && window.qpShowEditor(); });
  await p.waitForTimeout(800);
  ok('見積の入力中はドックが出る', await dock() === true, await dock());
  for (const [name, fn] of [['filingOpen（事前申告）', () => window.filingOpen('US')], ['switchTab(ops)', () => window.switchTab('ops')], ['switchTab(calc)', () => window.switchTab('calc')]]) {
    await p.evaluate(() => { window.switchTab('quote-make'); window.qpShowEditor && window.qpShowEditor(); });
    await p.waitForTimeout(500);
    await p.evaluate(fn); await p.waitForTimeout(600);
    ok(name + ' で移ったらドックは出ない', await dock() === false, await dock());
  }
  await p.evaluate(() => { window.switchTab('quote-make'); window.qpShowEditor && window.qpShowEditor(); });
  await p.waitForTimeout(600);
  ok('見積へ戻るとドックがまた出る', await dock() === true, await dock());
  ok('ページのエラーなし', errs.length === 0, errs.slice(0, 3));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
