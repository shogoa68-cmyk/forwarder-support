// 軽量化（2026-12・第 4 段）：js/has-flags.js の目印（body.hf-…）を id で直接引く形にしても、
// 以前の document.querySelector の答えと同じになるか。
//   node scripts/design-tests/has-flags-fast-test.js
// ・ホーム／見積／マスター／進行管理／業界ニュース／すべての機能／計算 を開いたとき、プレビュー・御見積書を開いたとき、
//   それぞれ body の目印が以前のセレクタの答えとそろう
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
const OLD = {
  'hf-pv': '#previewOverlay.open', 'hf-scpv': '#scPreviewOverlay:not([hidden])', 'hf-tq': '#tab-quote-make.active',
  'hf-qd': '#quoteDocOverlay.open', 'hf-pvdoc': '#previewBox.layout-doc', 'hf-cmp': '#compareOverlay.open',
  'hf-tm': '#tab-master.active', 'hf-cb': '#tab-calc.cb-on.active', 'hf-mback': '#tab-master.active #masterBackBar:not([hidden])',
  'hf-mbackany': '#masterBackBar:not([hidden])', 'hf-mmreg': '#masterNewModal.mm-reg', 'hf-memo': '#qfMemoFloat:not([hidden])',
  'hf-ccsheet': '.cc-root.cc-has-sheet, .cc-root[data-view="form"]', 'hf-t-ops': '#tab-ops.active', 'hf-t-industry': '#tab-industry.active',
  'hf-t-home': '#tab-home.active', 'hf-t-allfeat': '#tab-allfeat.active',
};
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  for (const W of [1440, 390]) {
    const ctx = await b.newContext({ viewport: { width: W, height: 900 } });
    await ctx.addInitScript(() => { Object.defineProperty(navigator, 'webdriver', { get: () => false }); try { localStorage.setItem('fbFabHintDone_v1', '1'); } catch (e) {} });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
    await p.goto(BASE); await p.waitForTimeout(1500);
    const check = async (label) => {
      await p.waitForTimeout(150);
      const d = await p.evaluate((OLD) => { window.hasFlagsSync(); const out = []; for (const k in OLD) { const want = !!document.querySelector(OLD[k]); const got = document.body.classList.contains(k); if (want !== got) out.push(k + ' want=' + want); } return out; }, OLD);
      ok(W + 'px：' + label + ' の目印が以前と同じ', d.length === 0, d);
    };
    for (const t of ['home', 'quote-make', 'master', 'ops', 'industry', 'allfeat', 'calc']) { await p.evaluate(t => switchTab(t), t); await check('「' + t + '」'); }
    await p.evaluate(() => switchTab('quote-make'));
    await p.evaluate(() => { const o = document.getElementById('previewOverlay'); if (o) o.classList.add('open'); });
    await check('プレビューを開いた形');
    await p.evaluate(() => { const o = document.getElementById('previewOverlay'); if (o) o.classList.remove('open'); const q = document.getElementById('quoteDocOverlay'); if (q) q.classList.add('open'); });
    await check('御見積書を開いた形');
    await p.evaluate(() => { const q = document.getElementById('quoteDocOverlay'); if (q) q.classList.remove('open'); });
    ok(W + 'px：エラーが出ない', errs.length === 0, errs);
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? `\n${fails} 件失敗` : '\nすべて合格');
  process.exit(fails ? 1 : 0);
})();
