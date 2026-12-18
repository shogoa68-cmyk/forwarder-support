#!/usr/bin/env node
// 見た目の決まりの見本（docs/ui-kit/sample.html）の写真を撮る。OUT_DIR=<dir>（既定 docs/ui-kit/shots）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const OUT = process.env.OUT_DIR || path.join(root, 'docs', 'ui-kit', 'shots');
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/docs/ui-kit/sample.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  for (const [nm, vp] of [['pc', { width: 1400, height: 900 }], ['sp', { width: 390, height: 844 }]]) {
    const p = await b.newPage({ viewport: vp, deviceScaleFactor: 2 });
    await p.goto(URL); await p.waitForTimeout(300);
    for (const id of ['kit', 'bm', 'ms']) await (await p.$('#' + id)).screenshot({ path: path.join(OUT, `${nm}-${id}.png`) });
    await p.close();
  }
  await b.close(); srv.close();
})();
