// ふりがな（英語名）の自動変換と「代表表記に揃える？」の置換が、2 つの名前の間で行ったり来たりしない試験（不具合報告 #9）。
//   キャリア欄で、旧キャリアのマスター「Yang Ming（英語名 YANG MING）」と、代表名「YANG MING」が別にあると、
//   「置換」で YANG MING にした直後に、英語名の一致で Yang Ming へ戻され、何度押しても揃わなかった。
//   node scripts/design-tests/furigana-pingpong-test.js   （THEME=1 Industry）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
let fails = 0; const ok = (n, c, x) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(x))); };
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 1500, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {} });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1200);
  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(800);
  // 作り物のマスター：旧キャリアのマスター「Sample Line」（英語名 SAMPLE LINE）／代表名は「SAMPLE LINE」
  await p.evaluate(() => {
    window.mdValueForFurigana = (f, v) => (f === 'carrier' && String(v).trim().toLowerCase() === 'sample line') ? 'Sample Line' : null;
    const orig = window.nameCanon;
    window.nameCanon = (f, v) => (f === 'carrier' && String(v).trim().toLowerCase() === 'sample line') ? 'SAMPLE LINE' : (orig ? orig(f, v) : v);
    window.__toasts = [];
    const ot = window.quoteShowToast; window.quoteShowToast = (m, ...a) => { window.__toasts.push(m); return ot && ot(m, ...a); };
    if (window.rfOpenCarrier) window.rfOpenCarrier();
  });
  const inp = await p.evaluate(() => { const i = document.getElementById('z2Carrier'); return !!i && i.getAttribute('list'); });
  ok('キャリア欄がある（候補 carriers-dl）', inp === 'carriers-dl', inp);
  const fire = v => p.evaluate(v => { const i = document.getElementById('z2Carrier'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }, v);
  // 代表名「SAMPLE LINE」を入れる → 英語名の一致で「Sample Line」へ戻してはいけない
  await fire('SAMPLE LINE'); await p.waitForTimeout(300);
  ok('代表名を入れたときは、英語名の一致で別の名前へ変えない', await p.evaluate(() => document.getElementById('z2Carrier').value) === 'SAMPLE LINE', await p.evaluate(() => document.getElementById('z2Carrier').value));
  // 「置換」を押して代表名にしたあとも、戻されない
  await fire('Sample Line'); await p.waitForTimeout(300);
  const btn = await p.evaluate(() => { const b = document.querySelector('.syn-suggest-apply'); if (!b) return null; const t = b.textContent; b.click(); return t; });
  ok('「Sample Line」には代表名へ揃える提案が出る', btn === '置換', btn);
  await p.waitForTimeout(300);
  ok('「置換」を押すと代表名のまま（行ったり来たりしない）', await p.evaluate(() => document.getElementById('z2Carrier').value) === 'SAMPLE LINE', await p.evaluate(() => document.getElementById('z2Carrier').value));
  ok('「ふりがなから変換しました」の通知が出ない', await p.evaluate(() => !window.__toasts.some(m => /ふりがなから/.test(m))), await p.evaluate(() => window.__toasts));
  // ふつうの変換（読みで打った）は従来どおり
  await p.evaluate(() => { window.mdValueForFurigana = (f, v) => (f === 'carrier' && v === 'さんぷるらいん') ? 'SAMPLE LINE' : null; });
  await fire('さんぷるらいん'); await p.waitForTimeout(300);
  ok('読みで入れたときは、従来どおりマスターの名前へ変換する', await p.evaluate(() => document.getElementById('z2Carrier').value) === 'SAMPLE LINE', await p.evaluate(() => document.getElementById('z2Carrier').value));
  ok('ページエラーなし', errs.length === 0, errs);
  console.log(fails ? `\n${fails} 件 FAIL` : '\n全項目 PASS');
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
