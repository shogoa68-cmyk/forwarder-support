// サブコンを航路につなぐ・見積書に航路の名前・PDF のファイル名の試験。 node scripts/design-tests/sv-route-link-test.js （既定は Industry／CLASSIC=1 で現行／W=390 でスマホ幅／EDITOR=v1 で旧画面）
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
  const v2 = process.env.EDITOR !== 'v1';
  await p.evaluate(() => { if (typeof window.editorV2Go === 'function') window.editorV2Go(2, true); window.setTransport('fcl'); }); await p.waitForTimeout(300);
  await add('ONE', 'YOKOHAMA', 'HONG KONG'); await p.waitForTimeout(200);
  await p.evaluate(() => { window.routeAddOpen(); document.querySelector('#z2RlBox .z2-rl-mode').value = 'air'; }); await add('NH CARGO', 'NARITA', 'HONG KONG'); await p.waitForTimeout(250);
  const rids = await p.evaluate(() => JSON.parse(document.getElementById('z2-routes-data').value).map(r => r.rid));
  if (v2) await p.evaluate(() => window.editorV2Go(4, true)); await p.waitForTimeout(300);
  await p.evaluate(() => {
    const set = (id, f, v) => { const e = document.getElementById(`${f}-${id}`); if (e) { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); } };
    const first = [...document.querySelectorAll('#tableBody tr:not([data-virtual])')].filter(t => !t.dataset.type)[0].id.replace('row-', '');
    const data = [['ONE', 'OCEAN FREIGHT', '1000', 'YOKOHAMA → HONG KONG'], ['NH CARGO', 'AIR FREIGHT', '3000', 'NARITA → HONG KONG'], ['C通関', 'CUSTOMS', '200', '']];
    let id = first;
    data.forEach((d, i) => { if (i > 0) id = String(window.addRowAfter(id)); set(id, 'sv', d[0]); set(id, 'nm', d[1]); set(id, 'pq', '1'); set(id, 'pp', d[2]); });
    window.renderSubconGroups(); window.updateTotals();
  });
  await p.waitForTimeout(400);
  const out = () => p.evaluate(() => { const o = {}; document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(t => { const n = t.querySelector('[data-field="nm"]').value; o[n] = t.dataset.outReason || ''; }); return o; });
  const hdr = sv => `[...document.querySelectorAll('#tableBody tr.subcon-group-header')].find(h => h.dataset.svLabel === ${JSON.stringify(sv)})`;
  let o = await out();
  ok('つなぐ前は全部の行が見積書に出る', !o['OCEAN FREIGHT'] && !o['AIR FREIGHT'] && !o['CUSTOMS'], o);
  if (v2) {
    await p.evaluate(s => eval(s).querySelector('.gb-more').click(), hdr('NH CARGO')); await p.waitForTimeout(200);
    ok('サブコン見出しの［⋯］に「航路につなぐ」', await p.evaluate(() => [...document.querySelectorAll('#gbMenu .gb-mi')].some(b => b.textContent.includes('航路につなぐ'))));
    await p.evaluate(() => [...document.querySelectorAll('#gbMenu .gb-mi')].find(b => b.textContent.includes('航路につなぐ')).click()); await p.waitForTimeout(200);
  } else {
    await p.evaluate(() => window.svRouteOpen('NH CARGO', document.querySelector('#tableBody'))); await p.waitForTimeout(200);
  }
  ok('吹き出しは航路 2 本のチェック（複数選べる）', await p.evaluate(() => document.querySelectorAll('#ptrPop input[type=checkbox]').length === 2));
  ok('キャリアが同じ航路に「キャリアが同じ」の印', await p.evaluate(() => [...document.querySelectorAll('#ptrPop .ptr-opt')].filter(l => l.querySelector('.ptr-hint')).map(l => l.querySelector('.ptr-nm').textContent).join() === 'NH CARGO · NARITA → HONG KONG'));
  await p.evaluate(rid => { document.querySelector(`#ptrPop input[value="${rid}"]`).checked = true; document.querySelector('#ptrPop .ptr-ok').click(); }, rids[1]); await p.waitForTimeout(300);
  await p.evaluate(rid => window.svRouteSet('ONE', [rid]), rids[0]);
  await p.evaluate(r => window.svRouteSet('C通関', r), rids); await p.waitForTimeout(400);
  o = await out();
  ok('採用していない AIR の航路につないだサブコンの行は外れる・採用中の航路のサブコンと両方につないだサブコンは出る', o['AIR FREIGHT'] === 'route' && !o['OCEAN FREIGHT'] && !o['CUSTOMS'], o);
  ok('サブコン見出しに札（採用中＝緑・未採用＝灰・ほか N）', await p.evaluate(([a, b2, c]) => { const A = eval(a), B = eval(b2), C = eval(c); return !!(A.querySelector('.ptr-chip.is-on') && B.querySelector('.ptr-chip.is-off') && B.classList.contains('ptr-off') && C.querySelector('.ptr-chip.is-on') && C.querySelector('.ptr-chip').textContent.includes('ほか1')); }, [hdr('ONE'), hdr('NH CARGO'), hdr('C通関')]));
  ok('札は見える（Industry でも透明にならない）', await p.evaluate(s => getComputedStyle(eval(s).querySelector('.ptr-chip')).opacity === '1', hdr('ONE')));
  await p.evaluate(() => window.adoptRoute(1)); await p.waitForTimeout(500);
  o = await out();
  ok('AIR の航路を採用 → AIR の行が出て ONE の行が外れる・通関は出たまま', !o['AIR FREIGHT'] && o['OCEAN FREIGHT'] === 'route' && !o['CUSTOMS'], o);
  // パターンのつなぎが優先
  await p.evaluate(() => { const t = [...document.querySelectorAll('#tableBody tr[id^="row-"]')].find(t => t.querySelector('[data-field="nm"]').value === 'OCEAN FREIGHT'); const e = t.querySelector('[data-field="pt"]'); e.value = 'YOKOHAMA → HONG KONG'; e.dispatchEvent(new Event('change', { bubbles: true })); window.renderSubconGroups(); });
  await p.evaluate(rid => window.ptRouteSet('YOKOHAMA → HONG KONG', rid), rids[1]); await p.waitForTimeout(400);
  o = await out();
  ok('パターンを採用中の航路につなぐと、サブコンのつなぎより優先して出る', !o['OCEAN FREIGHT'], o);
  await p.evaluate(() => window.ptRouteSet('YOKOHAMA → HONG KONG', '')); await p.waitForTimeout(400);
  // パターンにつなぎが無いときは、サブコンのつなぎを引き継ぐ
  o = await out();
  ok('パターンのつなぎを外すと、サブコンの航路（未採用）を引き継いで外れる', o['OCEAN FREIGHT'] === 'route', o);
  const ptHdr = `[...document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern')].find(h => h.dataset.ptKey === 'YOKOHAMA → HONG KONG')`;
  ok('パターン見出しに「サブコンの航路」を引き継いだ札（点線・未採用）', await p.evaluate(s => { const h = eval(s); const c = h && h.querySelector('.ptr-chip'); return !!c && c.classList.contains('is-inherit') && c.classList.contains('is-off') && c.textContent.includes('サブコンの航路') && h.classList.contains('ptr-off'); }, ptHdr), await p.evaluate(s => { const h = eval(s); return h && h.outerHTML.slice(0, 300); }, ptHdr));
  await p.evaluate(s => eval(s).querySelector('.ptr-chip').click(), ptHdr); await p.waitForTimeout(200);
  ok('引き継いでいるパターンの吹き出しに「何も選ばない間は、サブコンの航路を引き継ぎます」', await p.evaluate(() => { const pp = document.getElementById('ptrPop'); return !!pp && pp.textContent.includes('サブコンの航路') && pp.textContent.includes('引き継ぎます') && !!pp.querySelector('.ptr-inh'); }));
  await p.evaluate(() => window.ptRouteClose());
  await p.evaluate(() => window.adoptRoute(0)); await p.waitForTimeout(500);
  o = await out();
  ok('サブコンの航路を採用すると、引き継いだパターンの行も出る（札は緑）', !o['OCEAN FREIGHT'] && await p.evaluate(s => !!eval(s).querySelector('.ptr-chip.is-inherit.is-on'), ptHdr), o);
  await p.evaluate(() => window.adoptRoute(1)); await p.waitForTimeout(400);
  await p.evaluate(() => window.ptRouteSet('YOKOHAMA → HONG KONG', 'zz-gone')); await p.waitForTimeout(400);
  o = await out();
  ok('パターンのつないだ航路が消されていると、サブコンのつなぎを引き継ぐ', o['OCEAN FREIGHT'] === 'route' && await p.evaluate(s => !!eval(s).querySelector('.ptr-chip.is-inherit'), ptHdr), o);
  await p.evaluate(() => window.ptRouteSet('YOKOHAMA → HONG KONG', '')); await p.waitForTimeout(300);
  // 保存と復元
  const saved = await p.evaluate(() => JSON.stringify(window.gatherAllData()));
  ok('つなぎは案件の項目（qf-sv-routes）として保存される', (JSON.parse(saved).fields['qf-sv-routes'] || '').includes(rids[1]), JSON.parse(saved).fields['qf-sv-routes']);
  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(600);
  ok('新規にするとつなぎは空', await p.evaluate(() => !window.ptRouteHasLinks()));
  await p.evaluate(s => window._applyQuoteData(JSON.parse(s)), saved); await p.waitForTimeout(1500);
  o = await out();
  ok('開き直すとつなぎ・札・外れる行が戻る', o['OCEAN FREIGHT'] === 'route' && await p.evaluate(() => !!document.querySelector('#tableBody tr.subcon-group-header .ptr-chip')), o);
  // 見積書に採用中の航路の名前・ファイル名
  await p.evaluate(() => { window.prompt = () => 'AIR急送案'; const i = JSON.parse(document.getElementById('z2-routes-data').value).findIndex(r => r.carrier === 'NH CARGO'); window.editRoutePlan(i); }); await p.waitForTimeout(300);
  ok('ファイル名に採用中の航路の名前', await p.evaluate(() => window.__qd.defaultTitle().includes('AIR急送案')), await p.evaluate(() => window.__qd.defaultTitle()));
  const doc = await p.evaluate(() => window.buildQuoteDocHTML());
  ok('御見積書の航路の行に航路の名前', /qd-route-plan[^>]*>AIR急送案</.test(doc));
  await p.evaluate(() => window.__qd.savePatternNames(false));
  ok('「案の名前」を OFF にすると御見積書に出さない', !/qd-route-plan/.test(await p.evaluate(() => window.buildQuoteDocHTML())));
  await p.evaluate(() => window.__qd.savePatternNames(true));
  ok('ページエラーなし', errs.length === 0, errs);
  console.log(fails ? `\n${fails} 件 FAIL` : '\n全項目 PASS');
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
