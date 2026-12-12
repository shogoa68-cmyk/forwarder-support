// パターン別の見積書に「参考」などの行が混ざらない（航路未採用・表示条件外の行は、参考でもその案には出さない）。架空データ・外部接続なし。
//   node scripts/design-tests/pattern-ref-test.js   （既定 Industry／CLASSIC=1／EDITOR=v1／W=390）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html` + (process.env.EDITOR === 'v2' ? '?editor=v2' : '');
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: +(process.env.W || 1400), height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(cl => { try { localStorage.setItem('fbFabHintDone_v1', '1'); localStorage.setItem('forwarderTheme_v1', JSON.stringify(cl ? { site: false, doc: false } : { site: true, doc: true })); } catch (e) {} }, !!process.env.CLASSIC);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); let dialogs = 0; p.on('dialog', d => { dialogs++; d.accept(); }); p.setDefaultTimeout(10000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[aria-controls="tab-quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(1200);
  await p.evaluate(() => {
    window.setTransport('fcl');
    window.appendRouteEntries([{ pol: 'TOKYO', pod: 'HAIPHONG', carrier: 'ONE', enabled: true }, { pol: 'NARITA', pod: 'HAIPHONG', carrier: 'NH', enabled: true, mode:'air' }]);
    const mk = (sv, nm, pp, pt) => {
      window.addRow();
      const trs = [...document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])')];
      const tr = trs[trs.length - 1]; const id = tr.id.replace('row-', '');
      const s = (f, v) => { const el = document.getElementById(f + '-' + id); if (!el) return; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
      s('sv', sv); s('nm', nm); s('pq', '1'); s('pp', String(pp)); s('mk', '0'); if (pt) s('pt', pt);
      return id;
    };
    window.__ids = {
      A: mk('X社', 'ITEMA', 1000),
      R1: mk('X社', 'REFHIDE', 100),
      N1: mk('X社', 'NORMHIDE', 100),
      R2: mk('Z社', 'REFROUTE', 200, 'PTR'),
      N2: mk('Z社', 'NORMROUTE', 200, 'PTR'),
    };
    ['R1','R2'].forEach(k => window.toggleRefInfo(window.__ids[k]));
    renderSubconGroups();
  });
  await p.waitForTimeout(500);
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  await p.evaluate(() => window.addModePattern('lcl')); await p.waitForTimeout(400);
  // パターン PTR を 2 本目の航路（NH）につなぐ。FCL案は ONE を採用、LCL案は NH を採用
  await p.evaluate(() => {
    const rids = JSON.parse(document.getElementById('z2-routes-data').value).map(r => r.rid);
    window.ptRouteSet('PTR', rids[1]);
    window.qcmbSetRoute(0, rids[0], null); window.qcmbSetRoute(1, rids[1], null);
    window.switchPackingPattern(0);
  });
  await p.waitForTimeout(400);
  // FCL案だけ REFHIDE・NORMHIDE を見積書に出さない
  await p.evaluate(() => { [window.__ids.R1, window.__ids.N1].forEach(id => { const b = document.querySelector('#row-' + id + ' .row-hidequote-btn'); b && b.click(); }); });
  await p.waitForTimeout(300);
  // 表示条件：輸送モードが FCL のときだけ出す「参考」の行（LCL案は AIR の航路を採用しているのでモードは AIR）
  await p.evaluate(() => {
    window.switchPackingPattern(1);
    window.addRow();
    const trs = [...document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])')];
    const id = trs[trs.length - 1].id.replace('row-', '');
    const s = (f, v) => { const el = document.getElementById(f + '-' + id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    s('sv', 'W社'); s('nm', 'REFCOND'); s('pq', '1'); s('pp', '50'); s('mk', '0');
    window.toggleRefInfo(id);
    document.getElementById('cn-' + id).value = JSON.stringify({ k: 'mode', o: 'eq', a: '海上（FCL）', b: '' });
    window.__ids.R4 = id;
    window.recomputeRowValidity(); renderSubconGroups();
  });
  await p.waitForTimeout(400);
  const view = i => p.evaluate(i => window.withPatternView(i, () => {
    const o = {}; collectAllRows().filter(r => r._type === 'data' && r.name).forEach(r => { o[r.name] = r._hideQuote ? 'hide' : 'show'; }); return o;
  }), i);
  const v0 = await view(0), v1 = await view(1);
  ok('FCL案：航路を採用していない「参考」の行は出さない（参考でない行と同じ）', v0.REFROUTE === 'hide' && v0.NORMROUTE === 'hide', v0);
  ok('LCL案：航路を採用しているので「参考」の行も出る', v1.REFROUTE === 'show' && v1.NORMROUTE === 'show', v1);
  ok('案ごとに見積書に出さないにした「参考」の行は、その案だけ出さない', v0.REFHIDE === 'hide' && v1.REFHIDE === 'show', { v0, v1 });
  ok('表示条件（モードが FCL）の「参考」の行は、FCL案では出し、AIR になる LCL案では出さない', v0.REFCOND === 'show' && v1.REFCOND === 'hide', { v0: v0.REFCOND, v1: v1.REFCOND });
  ok('出力のあとは、開いている案（LCL案）の判定に戻る', await p.evaluate(() => document.getElementById('row-' + window.__ids.R4).dataset.outReason === 'condition' && !document.getElementById('row-' + window.__ids.R2).dataset.outRange));
  // サーチャージの適用期間外は、「参考」なら従来どおり出す（参考提示）
  await p.evaluate(() => {
    window.addRow();
    const trs = [...document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])')];
    const id = trs[trs.length - 1].id.replace('row-', '');
    const s = (f, v) => { const el = document.getElementById(f + '-' + id); if (!el) return; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    s('sv', 'W社'); s('nm', 'REFPERIOD'); s('pq', '1'); s('pp', '70'); s('mk', '0'); s('cat', 'surcharge'); s('vf', '2020-01-01'); s('vt', '2020-01-31');
    window.toggleRefInfo(id);
    window.recomputeRowValidity();
  });
  await p.waitForTimeout(300);
  const v2 = await view(1);
  ok('サーチャージの適用期間外で「参考」の行は、従来どおり参考として出す', v2.REFPERIOD === 'show', v2);
  const plain = await p.evaluate(() => { const o = {}; collectAllRows().filter(r => r._type === 'data' && r.name).forEach(r => { o[r.name] = r._hideQuote ? 'hide' : 'show'; }); return o; });
  ok('案を指定しない出力（いまの案＝LCL案）でも同じ', plain.REFROUTE === 'show' && plain.REFCOND === 'hide' && plain.REFPERIOD === 'show', plain);
  await p.evaluate(() => window.switchPackingPattern(0)); await p.waitForTimeout(400);
  const plain0 = await p.evaluate(() => { const o = {}; collectAllRows().filter(r => r._type === 'data' && r.name).forEach(r => { o[r.name] = r._hideQuote ? 'hide' : 'show'; }); return o; });
  ok('FCL案を開いて出すと、航路未採用の「参考」の行は出ず、表示条件に合う行は出る', plain0.REFROUTE === 'hide' && plain0.REFCOND === 'show' && plain0.REFPERIOD === 'show', plain0);
  ok('ページエラーなし', !errs.length, errs);
  await b.close(); srv.close(); console.log(fails ? `\nFAIL=${fails}` : '\nALL PASS'); process.exit(fails ? 1 : 0);
})();
