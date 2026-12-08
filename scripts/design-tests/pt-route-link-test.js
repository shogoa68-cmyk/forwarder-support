// 明細のパターンを航路につなぐ試験。 node scripts/design-tests/pt-route-link-test.js （既定は Industry／CLASSIC=1 で現行／W=390 でスマホ幅／EDITOR=v1 で旧画面）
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
    data.forEach((d, i) => { if (i > 0) id = String(window.addRowAfter(id)); set(id, 'sv', d[0]); set(id, 'nm', d[1]); set(id, 'pq', '1'); set(id, 'pp', d[2]); set(id, 'pt', d[3]); });
    window.renderSubconGroups(); window.updateTotals();
  });
  await p.waitForTimeout(400);
  const out = () => p.evaluate(() => { const o = {}; document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(t => { const n = t.querySelector('[data-field="nm"]').value; o[n] = t.dataset.outReason || ''; }); return o; });
  const pvNames = () => p.evaluate(() => window.collectAllRows().filter(r => r._type === 'data' && !r._outRange).map(r => r.name));
  let o = await out();
  ok('つなぐ前は全部の行が見積書に出る', !o['OCEAN FREIGHT'] && !o['AIR FREIGHT'] && !o['CUSTOMS'], o);
  // メニュー（新画面）またはそのまま開く
  if (v2) {
    await p.evaluate(() => { const h = [...document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern')].find(h => h.dataset.ptKey === 'NARITA → HONG KONG'); h.querySelector('.gb-more').click(); }); await p.waitForTimeout(200);
    ok('パターン見出しの［⋯］に「航路につなぐ」', await p.evaluate(() => [...document.querySelectorAll('#gbMenu .gb-mi')].some(b => b.textContent.includes('航路につなぐ'))));
    await p.evaluate(() => [...document.querySelectorAll('#gbMenu .gb-mi')].find(b => b.textContent.includes('航路につなぐ')).click()); await p.waitForTimeout(200);
  } else {
    await p.evaluate(() => window.ptRouteOpen('NARITA → HONG KONG', document.querySelector('#tableBody'))); await p.waitForTimeout(200);
  }
  ok('吹き出しに航路 2 本（チェックで複数選べる）', await p.evaluate(() => document.querySelectorAll('#ptrPop .ptr-opt input[type="checkbox"]').length === 2));
  ok('名前が同じ航路に「名前が同じ」の印', await p.evaluate(() => [...document.querySelectorAll('#ptrPop .ptr-opt')].filter(l => l.querySelector('.ptr-hint')).map(l => l.querySelector('.ptr-nm').textContent).join() === 'NH CARGO · NARITA → HONG KONG'));
  await p.evaluate(rid => { document.querySelector(`#ptrPop input[value="${rid}"]`).checked = true; document.querySelector('#ptrPop .ptr-ok').click(); }, rids[1]); await p.waitForTimeout(400);
  await p.evaluate(() => window.ptRouteOpen('YOKOHAMA → HONG KONG', document.querySelector('#tableBody'))); await p.waitForTimeout(150);
  await p.evaluate(rid => { document.querySelector(`#ptrPop input[value="${rid}"]`).checked = true; document.querySelector('#ptrPop .ptr-ok').click(); }, rids[0]); await p.waitForTimeout(400);
  o = await out();
  ok('採用していない AIR の航路につないだ行は外れる（航路未採用）・採用中の航路の行は出る', o['AIR FREIGHT'] === 'route' && !o['OCEAN FREIGHT'] && !o['CUSTOMS'], o);
  ok('出力（collectAllRows）から外れる', JSON.stringify((await pvNames()).sort()) === JSON.stringify(['CUSTOMS', 'OCEAN FREIGHT']), await pvNames());
  ok('パターン見出しに札（採用中＝緑・未採用＝灰）', await p.evaluate(() => { const h = k => [...document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern')].find(h => h.dataset.ptKey === k); return h('YOKOHAMA → HONG KONG').querySelector('.ptr-chip.is-on') && h('NARITA → HONG KONG').querySelector('.ptr-chip.is-off') && h('NARITA → HONG KONG').classList.contains('ptr-off'); }));
  // 採用を切り替える
  await p.evaluate(() => window.adoptRoute(1)); await p.waitForTimeout(500);
  o = await out();
  ok('AIR の航路を採用 → AIR の行が出て、FCL の行が外れる', !o['AIR FREIGHT'] && o['OCEAN FREIGHT'] === 'route' && !o['CUSTOMS'], o);
  ok('見積のモードも航空（AIR）', await p.evaluate(() => document.getElementById('cond-mode').value) === '航空（AIR）');
  ok('札も切り替わる', await p.evaluate(() => { const h = k => [...document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern')].find(h => h.dataset.ptKey === k); return !!(h('NARITA → HONG KONG').querySelector('.ptr-chip.is-on') && h('YOKOHAMA → HONG KONG').querySelector('.ptr-chip.is-off')); }));
  // 案（物量パターン）ごとに採用を変える → 併記の出力は案ごとに明細が変わる
  await p.evaluate(() => { window.prompt = () => '案2'; window.addPackingPattern(); }); await p.waitForTimeout(300);
  await p.evaluate(() => window.adoptRoute(0)); await p.waitForTimeout(400);
  const byView = await p.evaluate(() => [0, 1].map(i => window.withPatternView(i, () => window.collectAllRows().filter(r => r._type === 'data' && !r._outRange).map(r => r.name).sort().join(','))));
  ok('案1＝AIR の明細・案2＝FCL の明細で出力される', byView[0] === 'AIR FREIGHT,CUSTOMS' && byView[1] === 'CUSTOMS,OCEAN FREIGHT', byView);
  o = await out();
  ok('出力が終わると画面は案2のまま（FCL の明細が出る）', !o['OCEAN FREIGHT'] && o['AIR FREIGHT'] === 'route', o);
  // 複数の航路につなぐ（どれかを採用していれば出す）
  await p.evaluate(() => window.ptRouteOpen('NARITA → HONG KONG', document.querySelector('#tableBody'))); await p.waitForTimeout(150);
  ok('吹き出しはいまのつなぎにチェックが入っている', await p.evaluate(rid => document.querySelector(`#ptrPop input[value="${rid}"]`).checked, rids[1]));
  await p.evaluate(rid => { document.querySelector(`#ptrPop input[value="${rid}"]`).checked = true; document.querySelector('#ptrPop .ptr-ok').click(); }, rids[0]); await p.waitForTimeout(400);
  ok('2 本につないだ（ptRouteLinksOf）', JSON.stringify((await p.evaluate(() => window.ptRouteLinksOf('NARITA → HONG KONG'))).sort()) === JSON.stringify(rids.slice(0, 2).sort()));
  ok('保存は配列（1 本だけのパターンは文字列のまま）', await p.evaluate(() => { const j = JSON.parse(document.getElementById('qf-pt-routes').value);  return Array.isArray(j['nhcargo||NARITA → HONG KONG']) && typeof j['one||YOKOHAMA → HONG KONG'] === 'string'; }));
  o = await out();
  ok('FCL を採用中でも、FCL にもつないだ AIR の行は出る', !o['AIR FREIGHT'] && !o['OCEAN FREIGHT'], o);
  ok('札に「ほか1」・採用中', await p.evaluate(() => { const c = [...document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern')].find(h => h.dataset.ptKey === 'NARITA → HONG KONG').querySelector('.ptr-chip'); return c.classList.contains('is-on') && c.textContent.includes('ほか1'); }));
  await p.evaluate(() => window.adoptRoute(1)); await p.waitForTimeout(400);
  o = await out();
  ok('AIR を採用しても出る（FCL だけのパターンは外れる）', !o['AIR FREIGHT'] && o['OCEAN FREIGHT'] === 'route', o);
  await p.evaluate(() => window.adoptRoute(0)); await p.waitForTimeout(400);
  // 1 本に戻す
  await p.evaluate(rid => window.ptRouteSet('NARITA → HONG KONG', rid), rids[1]); await p.waitForTimeout(400);
  ok('1 本に戻すと文字列で保存', await p.evaluate(() => typeof JSON.parse(document.getElementById('qf-pt-routes').value)['nhcargo||NARITA → HONG KONG'] === 'string'));
  o = await out();
  ok('1 本に戻すと、FCL 採用中は AIR の行が外れる', o['AIR FREIGHT'] === 'route', o);
  // 航路を消すと外さない
  await p.evaluate(() => window.removeRouteEntry(1)); await p.waitForTimeout(500);
  o = await out();
  ok('つないだ航路を消すと、その行は外さない・札は「つないだ航路がありません」', !o['AIR FREIGHT'] && await p.evaluate(() => !![...document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern')].find(h => h.dataset.ptKey === 'NARITA → HONG KONG').querySelector('.ptr-chip.is-missing')), o);
  // つなぎを外す
  await p.evaluate(() => window.ptRouteSet('YOKOHAMA → HONG KONG', '')); await p.waitForTimeout(300);
  ok('つなぎを外すと札が消える', await p.evaluate(() => !([...document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern')].find(h => h.dataset.ptKey === 'YOKOHAMA → HONG KONG').querySelector('.ptr-chip'))));
  // 保存と復元
  await p.evaluate(() => window.ptRouteSet('YOKOHAMA → HONG KONG', JSON.parse(document.getElementById('z2-routes-data').value)[0].rid)); await p.waitForTimeout(200);
  const saved = await p.evaluate(() => JSON.stringify(window.gatherAllData()));
  ok('つなぎは案件の項目（qf-pt-routes）として保存される', JSON.parse(saved).fields['qf-pt-routes'].includes('YOKOHAMA'), JSON.parse(saved).fields['qf-pt-routes']);
  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(600);
  ok('新規にするとつなぎは空', await p.evaluate(() => !window.ptRouteHasLinks()));
  await p.evaluate(s => window._applyQuoteData(JSON.parse(s)), saved); await p.waitForTimeout(1500);
  ok('開き直すとつなぎと札が戻る', await p.evaluate(() => window.ptRouteHasLinks() && !!document.querySelector('#tableBody .ptr-chip')));
  // ---- サブコン × パターンごとの設定（同じ名前のパターンでもサブコンが違えば別） ----
  if (v2) await p.evaluate(() => window.editorV2Go(2, true)); await p.waitForTimeout(200);
  await p.evaluate(() => { window.routeAddOpen(); document.querySelector('#z2RlBox .z2-rl-mode').value = 'air'; }); await add('NH CARGO', 'NARITA', 'HONG KONG'); await p.waitForTimeout(250);
  if (v2) await p.evaluate(() => window.editorV2Go(4, true)); await p.waitForTimeout(250);
  const rids2 = await p.evaluate(() => JSON.parse(document.getElementById('z2-routes-data').value).map(r => r.rid));
  await p.evaluate(() => {
    const set = (id, f, v) => { const e = document.getElementById(`${f}-${id}`); if (e) { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); } };
    const last = [...document.querySelectorAll('#tableBody tr[id^="row-"]')].filter(t => !t.dataset.virtual && !t.dataset.type).pop().id.replace('row-', '');
    const id = String(window.addRowAfter(last));
    set(id, 'sv', 'B社'); set(id, 'nm', 'B FREIGHT'); set(id, 'pq', '1'); set(id, 'pp', '500'); set(id, 'pt', 'YOKOHAMA → HONG KONG');
    window.renderSubconGroups(); window.updateTotals();
  });
  await p.waitForTimeout(400);
  const adoptedIdx = await p.evaluate(() => JSON.parse(document.getElementById('z2-routes-data').value).findIndex(r => r.enabled));
  ok('準備：採用中は ONE の航路', adoptedIdx === 0, adoptedIdx);
  // ONE のパターンは ONE の航路（採用中）、B社の同じ名前のパターンは NH（未採用）
  await p.evaluate(([a, b]) => { window.ptRouteSet('YOKOHAMA → HONG KONG', a, 'ONE'); window.ptRouteSet('YOKOHAMA → HONG KONG', b, 'B社'); }, [rids2[0], rids2[1]]); await p.waitForTimeout(400);
  o = await out();
  ok('同じ名前のパターンでも、サブコンごとに別の航路につなげる（ONE は出る・B社 は外れる）', !o['OCEAN FREIGHT'] && o['B FREIGHT'] === 'route', o);
  ok('保存のキーは「サブコン||パターン」', await p.evaluate(() => { const j = JSON.parse(document.getElementById('qf-pt-routes').value); return Object.keys(j).includes('one||YOKOHAMA → HONG KONG') && Object.keys(j).includes('b社||YOKOHAMA → HONG KONG'); }));
  ok('見出しの札もサブコンごと（ONE＝採用中・B社＝未採用）', await p.evaluate(() => { const hs = [...document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern')].filter(h => h.dataset.ptKey === 'YOKOHAMA → HONG KONG'); const by = k => hs.find(h => h.dataset.svKey === k); return !!(by('one') && by('one').querySelector('.ptr-chip.is-on') && by('b社') && by('b社').querySelector('.ptr-chip.is-off')); }));
  await p.evaluate(() => { const h = [...document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern')].find(h => h.dataset.ptKey === 'YOKOHAMA → HONG KONG' && h.dataset.svKey === 'b社'); window.ptRouteOpen('YOKOHAMA → HONG KONG', h.querySelector('.ptr-chip') || h); }); await p.waitForTimeout(200);
  ok('吹き出しの題にサブコン名・いまのつなぎはそのサブコンの分', await p.evaluate(rid => { const pp = document.getElementById('ptrPop'); return !!pp && pp.querySelector('.ptr-sv').textContent === 'B社' && pp.querySelector(`input[value="${rid}"]`).checked && pp.querySelectorAll('input:checked').length === 1; }, rids2[1]));
  await p.evaluate(rid => { document.querySelector(`#ptrPop input[value="${rid}"]`).checked = false; document.querySelector('#ptrPop .ptr-ok').click(); }, rids2[1]); await p.waitForTimeout(400);
  o = await out();
  ok('B社のつなぎを外しても ONE のつなぎは残る', !o['B FREIGHT'] && await p.evaluate(() => JSON.parse(document.getElementById('qf-pt-routes').value)['one||YOKOHAMA → HONG KONG'] !== undefined), o);
  // 以前の形（パターン名だけ）は両方のサブコンに効き、どちらかを変えると、もう片方へ写してから分ける
  await p.evaluate(rid => { const el = document.getElementById('qf-pt-routes'); el.value = JSON.stringify({ 'YOKOHAMA → HONG KONG': rid }); window.recomputeRowValidity && window.recomputeRowValidity(); window.updateTotals(); }, rids2[1]); await p.waitForTimeout(400);
  o = await out();
  ok('以前の形（名前だけ）は両方のサブコンに効く', o['OCEAN FREIGHT'] === 'route' && o['B FREIGHT'] === 'route', o);
  await p.evaluate(rid => window.ptRouteSet('YOKOHAMA → HONG KONG', rid, 'ONE'), rids2[0]); await p.waitForTimeout(400);
  o = await out();
  ok('ONE だけ変えると、B社は以前の設定のまま（キーは分かれる）', !o['OCEAN FREIGHT'] && o['B FREIGHT'] === 'route' && await p.evaluate(() => { const j = JSON.parse(document.getElementById('qf-pt-routes').value); return j['YOKOHAMA → HONG KONG'] === undefined && !!j['b社||YOKOHAMA → HONG KONG']; }), o);
  // サブコンの枠を複製するとつなぎも写る
  await p.evaluate(() => window.duplicateSubconGroup('one', 'ONE2')); await p.waitForTimeout(500);
  ok('サブコンの枠を複製すると、パターンのつなぎも写る', await p.evaluate(() => !!JSON.parse(document.getElementById('qf-pt-routes').value)['one2||YOKOHAMA → HONG KONG']));
  ok('ページエラーなし', errs.length === 0, errs);
  console.log(fails ? `\n${fails} 件 FAIL` : '\n全項目 PASS');
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
