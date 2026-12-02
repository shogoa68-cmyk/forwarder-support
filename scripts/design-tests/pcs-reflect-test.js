// 物量の「→ 費用に数量を入れる」で、個数（荷姿の数）を単位が 個・PCS・PKG・CTN などの行へ入れる（2026-11）
//   node scripts/design-tests/pcs-reflect-test.js   （THEME=classic|quiet・EDITOR=v1・W=390）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const th = process.env.THEME, ed = process.env.EDITOR || 'v2', W = +(process.env.W || 1440);
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=${ed}${th ? '&theme=' + th : ''}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const ctx = await b.newContext({ viewport: { width: W, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('fbFabHintDone_v1', '1'); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(URL); await p.waitForTimeout(700);
  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(700);

  // 1) 単位の判定
  const kinds = await p.evaluate(() => ['個', 'PCS', 'pcs', 'PKG', 'PKGS', 'Ｐｋｇ', 'pkg(s)', 'PACKAGE', 'CTN', 'CTNS', 'Carton', 'カートン', 'CASE', 'C/S', 'ケース', '箱', 'BOX', '個口', 'PLT', 'PALLET', 'JOB', 'R/T', 'KG', '20GP'].map(u => [u, window.quoteUnitKind(u)]));
  const exp = { '個': 'pcs', 'PCS': 'pcs', 'pcs': 'pcs', 'PKG': 'pcs', 'PKGS': 'pcs', 'Ｐｋｇ': 'pcs', 'pkg(s)': 'pcs', 'PACKAGE': 'pcs', 'CTN': 'pcs', 'CTNS': 'pcs', 'Carton': 'pcs', 'カートン': 'pcs', 'CASE': 'pcs', 'C/S': 'pcs', 'ケース': 'pcs', '箱': 'pcs', 'BOX': 'pcs', '個口': 'pcs', 'PLT': null, 'PALLET': null, 'JOB': null, 'R/T': 'rt', 'KG': 'kg', '20GP': null };
  const bad = kinds.filter(([u, k]) => exp[u] !== k);
  ok('個・PCS・PKG・CTN・CASE・箱・個口（全角・大小・複数形も）は「個数」の単位・PLT と JOB は対象外', !bad.length, bad);

  // 2) 荷姿・貨物明細に 2 行（12 個＋10 個＝22 個）
  await p.evaluate(() => { addPackingRow(); addPackingRow(); }); await p.waitForTimeout(300);
  await p.evaluate(() => {
    const trs = [...document.querySelectorAll('#cargoDetailBody tr')];
    [[12, 50], [10, 30]].forEach(([q, kg], i) => {
      const set = (sel, v) => { const e = trs[i].querySelector(sel); if (!e) return; e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
      set('.cd-qty input', q); const d = [...trs[i].querySelectorAll('.cd-dim input')]; [40, 30, 20].forEach((v, k) => { d[k].value = v; d[k].dispatchEvent(new Event('input', { bubbles: true })); }); set('.cd-kg input', kg);
    });
  });
  await p.waitForTimeout(400);
  ok('合計の行に「個数 22」と［→見積］', await p.evaluate(() => document.getElementById('cdTotQtyReflect').textContent === '22' && !!document.querySelector('.cd-metric-pcs .cd-reflect-btn')));

  // 3) 費用の明細（単位がいろいろ）
  const units = ['個', 'PKG', 'CTNS', 'ケース', 'R/T', 'JOB', 'PLT'];
  if (ed === 'v2') await p.evaluate(() => window.editorV2Go(4, true));
  const ids = await p.evaluate(us => {
    const all = () => [...document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])')];
    for (let i = all().length; i < us.length; i++) window.addRow();
    return all().map((tr, i) => {
      const id = tr.id.replace('row-', '');
      const n = document.getElementById('nm-' + id); if (n) { n.value = '項目' + i; n.dispatchEvent(new Event('input', { bubbles: true })); }
      const u = document.getElementById('un-' + id); u.value = us[i]; u.dispatchEvent(new Event('change', { bubbles: true }));
      const q = document.getElementById('pq-' + id); q.value = '1'; q.dispatchEvent(new Event('input', { bubbles: true }));
      return id;
    });
  }, units);
  await p.waitForTimeout(300);
  const pq = () => p.evaluate(ids => ids.map(i => document.getElementById('pq-' + i).value), ids);

  // 4) 新画面：③の［→ 費用に数量を入れる ▾］のメニューから / 旧画面：合計の行の［→見積］
  if (ed === 'v2') {
    await p.evaluate(() => window.editorV2Go(3, true)); await p.waitForTimeout(400);
    const items = await p.evaluate(() => { const r = document.getElementById('sbReflect'); if (!r) return null; r.click(); return [...document.querySelectorAll('.sb-menu button, .sb-menu [role=menuitem], .sb-pop button')].map(x => x.textContent.trim()); });
    ok('新画面：［→ 費用に数量を入れる ▾］に「個数を入れる」', items && items.some(t => /個数を入れる/.test(t)), items);
    await p.evaluate(() => { const x = [...document.querySelectorAll('.sb-menu button, .sb-menu [role=menuitem], .sb-pop button')].find(x => /個数を入れる/.test(x.textContent)); x && x.click(); });
    ok('新画面：荷姿の見出しの合計に「個数 22」', await p.evaluate(() => /個数 22/.test(document.getElementById('sbPackHead')?.textContent || '')));
  } else {
    await p.evaluate(() => document.querySelector('.cd-metric-pcs .cd-reflect-btn').click());
  }
  await p.waitForTimeout(300);
  let v = await pq();
  ok('個・PKG・CTNS・ケースの行に 22 が入る', [0, 1, 2, 3].every(i => v[i] === '22'), v);
  ok('R/T・JOB・PLT の行は変わらない', [4, 5, 6].every(i => v[i] === '1'), v);

  // 5) 右パネルの物量情報の「総個数」にも［→見積］
  ok('右パネルの「総個数」に［→見積］', await p.evaluate(() => { if (typeof window.renderQuoteCargoInfo === 'function') window.renderQuoteCargoInfo(); return !!document.querySelector('.qsp-reflect-btn[onclick*="pcs"]'); }));

  // 6) 個数だけ（寸法・重量なし）でも入る
  await p.evaluate(ids => ids.forEach(i => { document.getElementById('pq-' + i).value = '1'; }), ids);
  await p.evaluate(() => { _lastCargoMetrics = { rt: 0, cw: 0, cbm: 0, kg: 0, qty: 5 }; window.reflectToQuote('pcs'); }); await p.waitForTimeout(200);
  v = await pq();
  ok('寸法・重量が無くても個数だけで入る', v[0] === '5' && v[1] === '5' && v[4] === '1', v);

  ok('エラーなし', !errs.length, errs);
  await b.close(); srv.close();
  console.log(fails ? `FAIL=${fails}` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
