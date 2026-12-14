// 明細の統合 → 元に戻す（Ctrl+Z）／やり直し／案件を開き直す のあとも、［統合解除］が見えて押せるか（2026-12）
//   node scripts/design-tests/merge-undo-test.js   （EDITOR=v1 で旧画面）
// 以前は、元に戻す・やり直し・開き直しで表を組み直すと、統合の印（.row-merge-badge）が品名の欄の箱（.ca-name）の
// 外に取り残されて CSS で隠れ、［統合解除］が見えず押せなかった（新画面＝cost-a.js のとき）。
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const v1 = process.env.EDITOR === 'v1';
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html` + (v1 ? '?editor=v1' : '');
  const b = await chromium.launch(fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] } : {}).catch(() => chromium.launch());
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, locale: 'ja-JP' });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  const res = []; const ok = (n, c, d) => { res.push(!!c); console.log((c ? '✅ ' : '❌ ') + n + (c || d === undefined ? '' : ' → ' + d)); };
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(600);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(300);
  if (!v1) { await p.click('#e2Steps [data-e2s="4"]').catch(() => {}); await p.waitForTimeout(500); }
  await p.evaluate(() => { const n = document.querySelectorAll('#tableBody tr[id^="row-"]').length; for (let i = n; i < 4; i++) addRow(); });
  await p.waitForTimeout(300);
  await p.evaluate(() => {
    [...document.querySelectorAll('#tableBody tr[id^="row-"]')].filter(t => !t.dataset.type).forEach((t, i) => {
      const id = t.id.slice(4);
      const s = (f, v) => { const e = document.getElementById(f + '-' + id); if (e) { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); } };
      s('nm', '品' + (i + 1)); s('pq', 1); s('pp', 100 * (i + 1));
    });
  });
  await p.waitForTimeout(1200);
  const idOf = nm => p.evaluate(nm => { const t = [...document.querySelectorAll('#tableBody tr[id^="row-"]')].find(t => !t.dataset.type && document.getElementById('nm-' + t.id.slice(4))?.value === nm); return t ? t.id.slice(4) : null; }, nm);
  const merge = async names => { const ids = []; for (const n of names) ids.push(await idOf(n)); await p.evaluate(ids => mergeSelectedRows(ids), ids); await p.waitForTimeout(800); };
  const merged = () => p.evaluate(() => [...document.querySelectorAll('#tableBody tr[id^="row-"]')].filter(t => t.dataset.mergedInto).map(t => document.getElementById('nm-' + t.id.slice(4)).value).join(','));
  const btnVisible = async () => { const bs = await p.$$('.row-merge-undo-btn'); if (!bs.length) return false; for (const x of bs) if (!(await x.isVisible())) return false; return true; };
  const parentBadgeVisible = async () => { const x = await p.$('.row-merge-badge--parent'); return !!x && await x.isVisible(); };
  const clickUnmerge = async () => { const x = await p.$('.row-merge-undo-btn'); if (!x) return false; try { await x.click({ timeout: 2000 }); } catch (e) { return false; } await p.waitForTimeout(600); return true; };

  // ① 統合 → すぐ元に戻す → 統合が残っていない
  await merge(['品1', '品2']);
  ok('統合した直後は［統合解除］が見える', await btnVisible());
  await p.keyboard.press('Control+z'); await p.waitForTimeout(800);
  ok('元に戻すと統合が外れる', await merged() === '', await merged());

  // ② 統合 → 2 つ目の統合 → 元に戻す（1 つ目の統合が残る）→ 残った統合の［統合解除］が見えて押せる
  await merge(['品1', '品2']);
  await merge(['品3', '品4']);
  await p.keyboard.press('Control+z'); await p.waitForTimeout(800);
  ok('2 つ目だけ元に戻り、1 つ目の統合は残る', await merged() === '品2', await merged());
  ok('元に戻したあとも［統合解除］が見える', await btnVisible());
  ok('元に戻したあとも統合先の「🔗 N行を統合」が見える', await parentBadgeVisible());
  ok('［統合解除］を押せる', await clickUnmerge());
  ok('押すと統合が外れ、統合先の金額も戻る', await merged() === '' && await p.evaluate(id => document.getElementById('pp-' + id).value, await idOf('品1')) === '100', await merged());

  // ③ 統合 → 元に戻す → やり直し → ［統合解除］が見えて押せる
  await merge(['品1', '品2']);
  await p.keyboard.press('Control+z'); await p.waitForTimeout(800);
  await p.keyboard.press('Control+Shift+z'); await p.waitForTimeout(800);
  ok('やり直すと統合が戻る', await merged() === '品2', await merged());
  ok('やり直したあとも［統合解除］が見える', await btnVisible());
  ok('やり直したあとも［統合解除］を押せる', await clickUnmerge() && await merged() === '', await merged());

  // ④ 統合した案件を開き直す（保存データを読み込む）→ ［統合解除］が見えて押せる
  await merge(['品1', '品2']);
  await p.evaluate(() => { const d = gatherAllData(); window._applyQuoteData(d); });
  await p.waitForTimeout(1000);
  ok('開き直しても統合が残る', await merged() === '品2', await merged());
  ok('開き直したあとも［統合解除］が見える', await btnVisible());
  ok('開き直したあとも［統合解除］を押せる', await clickUnmerge() && await merged() === '', await merged());

  ok('JS エラーなし', errs.length === 0, JSON.stringify(errs));
  console.log(res.every(Boolean) ? '\nOK' : '\nNG'); await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
