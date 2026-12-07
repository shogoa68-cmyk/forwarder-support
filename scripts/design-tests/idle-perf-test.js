// 軽量化（2026-12）：何もしていない間に画面を書き換えない（書くたびに画面全体のスタイルの再計算になる）。
//   node scripts/design-tests/idle-perf-test.js
// ・見積入力（新画面）を開いたまま 5 秒待つ間、DOM の書き換え（属性・子要素）が 0 件
// ・御見積書の画面を開いている間は、後ろの見積入力の描画を止める（content-visibility: hidden）・閉じると戻る
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { Object.defineProperty(navigator, 'webdriver', { get: () => false }); try { localStorage.setItem('fbFabHintDone_v1', '1'); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(BASE); await p.waitForTimeout(1200);
  await p.evaluate(() => { switchCategory('quote', document.querySelector('.cat-btn[aria-controls="tab-quote-make"]')); qpNewQuote(); for (let i = 0; i < 10; i++) addRow(); });
  await p.waitForTimeout(2500);
  for (const step of [1, 3, 4]) {
    await p.evaluate(s => window.e2Go && e2Go(s), step); await p.waitForTimeout(1500);
    const muts = await p.evaluate(() => new Promise(res => {
      const seen = {};
      const mo = new MutationObserver(ms => ms.forEach(m => {
        const t = m.target.nodeType === 3 ? m.target.parentNode : m.target;
        if (t.closest && t.closest('#toast-container')) return;
        const k = m.type + ' ' + (m.attributeName || '') + ' ' + (t.id ? '#' + t.id : t.nodeName + '.' + String(t.className || '').split(' ')[0]);
        seen[k] = (seen[k] || 0) + 1;
      }));
      mo.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      setTimeout(() => { mo.disconnect(); res(seen); }, 5000);
    }));
    ok('ステップ' + step + '：何もしない 5 秒の間に画面を書き換えない', Object.keys(muts).length === 0, muts);
  }
  await p.evaluate(() => openQuoteDoc()); await p.waitForTimeout(800);
  ok('御見積書の画面を開いている間、後ろの見積入力の描画を止める', await p.evaluate(() => getComputedStyle(document.querySelector('body > .app')).contentVisibility === 'hidden'));
  await p.evaluate(() => { const c = document.getElementById('qdShowTotal'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.waitForTimeout(1000);
  ok('スイッチを切り替えると用紙が描き直される（御見積額が消える）', await p.evaluate(() => !/御見積額/.test(document.getElementById('qdPreview').textContent)));
  await p.evaluate(() => { const c = document.getElementById('qdShowTotal'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.evaluate(() => { const c = document.getElementById('qdShowTotal'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.waitForTimeout(1200);
  ok('続けて切り替えても、最後の設定の用紙になる（古い用紙で上書きしない）', await p.evaluate(() => !/御見積額/.test(document.getElementById('qdPreview').textContent)));
  await p.evaluate(() => { const c = document.getElementById('qdShowTotal'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.evaluate(() => document.getElementById('qdClose').click()); await p.waitForTimeout(500);
  ok('閉じると見積入力の描画が戻る', await p.evaluate(() => getComputedStyle(document.querySelector('body > .app')).contentVisibility === 'visible'));
  ok('JS エラーなし', !errs.length, errs);
  await b.close(); srv.close(); console.log(fails ? `\nFAIL=${fails}` : '\nALL PASS'); process.exit(fails ? 1 : 0);
})();
