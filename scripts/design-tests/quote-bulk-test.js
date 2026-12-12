// 御見積書の画面の「出す航路」（未採用の航路も選べる・保存しない）と「📦 案・航路ごとに一括で出す」。架空データ・外部接続なし。
//   node scripts/design-tests/quote-bulk-test.js   （既定は Industry／CLASSIC=1 で現行／EDITOR=v2 で新画面／W=390）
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
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); p.setDefaultTimeout(10000);
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[aria-controls="tab-quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(1200);

  // 準備：航路 2 本・サブコン 3 社（各 1 行）・FCL案と LCL案
  await p.evaluate(() => {
    window.setTransport('fcl');
    window.appendRouteEntries([{ pol: 'TOKYO', pod: 'HAIPHONG', carrier: 'ONE', enabled: true }, { pol: 'TOKYO', via: 'BUSAN', pod: 'HAIPHONG', carrier: 'HMM', enabled: true }]);
    { const pr = window.prompt; window.prompt = () => '釜山経由案'; window.editRoutePlan(1); window.prompt = pr; }
    const mk = (sv, nm, pp) => {
      window.addRow();
      const trs = [...document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])')];
      const id = trs[trs.length - 1].id.replace('row-', '');
      const s = (f, v) => { const el = document.getElementById(f + '-' + id); if (!el) return; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
      s('sv', sv); s('nm', nm); s('pq', '1'); s('pp', String(pp)); s('mk', '0');
    };
    // 最初の空の行を使わずに足す
    mk('国内陸送A社', 'ITEMA 陸送', 10000); mk('乙仲B社', 'ITEMB 通関', 20000); mk('海外C社', 'ITEMC 配送', 40000);
    if (typeof renderSubconGroups === 'function') renderSubconGroups();
  });
  await p.waitForTimeout(500);
  await p.evaluate(() => window.addModePattern('lcl')); await p.waitForTimeout(400);
  await p.evaluate(() => { window.__prints = []; window.print = () => { window.__prints.push({ title: document.title, n: document.querySelectorAll('#qdPreview .qd-bulk-item').length, text: (document.getElementById('qdPreview') || {}).textContent || '' }); }; });
  const enabled = () => p.evaluate(() => JSON.parse(document.getElementById('z2-routes-data').value).map(r => r.enabled !== false));
  const before = await enabled();
  ok('準備：1 本目（ONE・直行）だけ採用', JSON.stringify(before) === '[true,false]', before);
  const goOn = async () => { await p.evaluate(() => { const g = document.getElementById('pvWarnGuide'); const b = g && [...g.querySelectorAll('button')].find(x => /このまま出力/.test(x.textContent)); if (b) b.click(); }); await p.waitForTimeout(1500); };
  const doc = () => p.evaluate(() => (document.getElementById('qdPreview') || {}).textContent || '');
  await p.evaluate(() => { document.getElementById('qf-multi-out').value = '0'; window.openQuotePreview(); }); await p.waitForTimeout(1500); await goOn();
  const S = await p.evaluate(() => ({ sec: !document.getElementById('qdRouteSec').hidden, opts: [...document.querySelectorAll('#qdRouteSel option')].map(o => ({ v: o.value, t: o.textContent, d: o.disabled })) }));
  ok('御見積書の画面に「出す航路」が出る（いま採用中＋航路 2 本）', S.sec && S.opts.length === 3 && S.opts[0].v === '' && /未採用/.test(S.opts[2].t), S);
  ok('最初は採用中の航路（直行）で出ている', !/BUSAN/.test(await doc()));
  const hmm = S.opts[2].v;
  await p.evaluate(rid => window.qdSetRoute(rid), hmm); await p.waitForTimeout(1500);
  let D = await doc();
  ok('未採用の航路（BUSAN 経由）を選ぶと、その航路で見積書が出る', /BUSAN/.test(D), D.slice(0, 300));
  ok('未採用の航路を選んだときは注意書きが出る', await p.evaluate(() => !document.getElementById('qdRouteNote').hidden && document.getElementById('qdRouteSec').classList.contains('is-override')));
  ok('案件の採用は変わらない', JSON.stringify(await enabled()) === JSON.stringify(before), await enabled());
  // 印刷（いつもの PDF 出力）も選んだ航路で
  await p.evaluate(() => document.getElementById('qdPrint').click()); await p.waitForTimeout(500);
  ok('PDF 出力も選んだ航路の内容', await p.evaluate(() => /BUSAN/.test(window.__prints[0].text)));
  // 案を並べて比べるときも、選んだ航路が全部の案に効く
  await p.evaluate(() => { const c = document.getElementById('qdMultiOut'); c.checked = true; c.dispatchEvent(new Event('change')); }); await p.waitForTimeout(1500);
  D = await doc();
  ok('案を並べて比べるときも選んだ航路で出る', (D.match(/BUSAN/g) || []).length >= 2, (D.match(/BUSAN/g) || []).length);
  await p.evaluate(() => { const c = document.getElementById('qdMultiOut'); c.checked = false; c.dispatchEvent(new Event('change')); }); await p.waitForTimeout(1200);
  // 航路につないだサブコンの明細：選んだ航路に合わせて出入りする
  await p.evaluate(() => document.getElementById('qdClose').click()); await p.waitForTimeout(400);
  await p.evaluate(rid => window.svRouteSet('海外C社', [rid]), hmm); await p.waitForTimeout(400);
  await p.evaluate(() => window.openQuotePreview()); await p.waitForTimeout(1500); await goOn();
  ok('HMM につないだ C社の明細は、いまの見積書（ONE 採用）には出ない', !/ITEMC/.test(await doc()));
  await p.evaluate(rid => window.qdSetRoute(rid), hmm); await p.waitForTimeout(1500);
  ok('出す航路を HMM にすると C社の明細が出る', /ITEMC/.test(await doc()));
  ok('画面の明細の「航路未採用」の判定は元のまま', await p.evaluate(() => { const tr = [...document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])')].find(t => /ITEMC/.test((t.querySelector('[data-field="nm"]') || {}).value || '')); return tr && tr.dataset.outRange === '1'; }));
  // 閉じて開き直すと「いま採用中」に戻る
  await p.evaluate(() => document.getElementById('qdClose').click()); await p.waitForTimeout(500);
  await p.evaluate(() => window.openQuotePreview()); await p.waitForTimeout(1500); await goOn();
  ok('閉じて開き直すと「いま採用中」に戻る', await p.evaluate(() => document.getElementById('qdRouteSel').value === '') && !/BUSAN/.test(await doc()));

  // 📦 一括で出す：1 つの PDF にまとめる（案 2 × 航路 2 ＝ 4 件）
  await p.evaluate(() => document.getElementById('qdBulkBtn').click()); await p.waitForTimeout(300);
  const B = await p.evaluate(() => ({ open: !document.getElementById('qdBulkModal').hidden, cases: document.querySelectorAll('[data-qdb-case]').length, routes: document.querySelectorAll('[data-qdb-route]').length, n: window.qdBulkPicked().length }));
  ok('一括の画面：案 2・航路 2 が並び、最初は案ごとの 2 件', B.open && B.cases === 2 && B.routes === 2 && B.n === 2, B);
  await p.evaluate(() => { document.querySelectorAll('[data-qdb-route]').forEach(c => c.click()); }); await p.waitForTimeout(150);
  ok('航路も選ぶと 案 × 航路 の 4 件', await p.evaluate(() => window.qdBulkPicked().length === 4 && /4 件/.test(document.querySelector('.qdb-count').textContent)));
  await p.evaluate(() => { window.__prints = []; document.querySelector('[data-qdb="go"]').click(); }); await p.waitForTimeout(600);
  let P = await p.evaluate(() => window.__prints);
  ok('1 回の印刷で 4 件の見積書（1 件ずつ改ページ）', P.length === 1 && P[0].n === 4 && /一括4件$/.test(P[0].title) && !/HMM|ONE|釜山/.test(P[0].title), P.map(x => [x.title, x.n]));
  ok('4 件のうち BUSAN 経由は 2 件分', (P[0].text.match(/BUSAN/g) || []).length >= 2, (P[0].text.match(/BUSAN/g) || []).length);
  await p.waitForTimeout(500);
  ok('印刷のあと、用紙は元の 1 件に戻る', await p.evaluate(() => document.querySelectorAll('#qdPreview .qd-bulk-item').length === 0 && document.querySelectorAll('#qdPreview .qd-page').length >= 1));
  ok('一括のあとも案件の採用は変わらない', JSON.stringify(await enabled()) === JSON.stringify(before), await enabled());

  // 1 件ずつ別の PDF（航路だけ選ぶ → 航路ごと 2 件）
  await p.evaluate(() => document.getElementById('qdBulkBtn').click()); await p.waitForTimeout(300);
  await p.evaluate(() => { document.querySelectorAll('[data-qdb-case]').forEach(c => c.click()); document.querySelectorAll('[data-qdb-route]').forEach(c => c.click()); document.querySelector('input[name="qdbHow"][value="each"]').click(); }); await p.waitForTimeout(150);
  ok('航路だけ選ぶと航路ごとの 2 件', await p.evaluate(() => window.qdBulkPicked().length === 2 && window.qdBulkPicked().every(x => x.caseIdx === null)));
  await p.evaluate(() => document.querySelector('[data-qdb="go"]').click()); await p.waitForTimeout(300);
  ok('1 件ずつの一覧に［印刷］が 2 つ', await p.evaluate(() => document.querySelectorAll('.qdb-each [data-qdb="print"]').length === 2));
  await p.evaluate(() => { window.__prints = []; document.querySelector('.qdb-each [data-qdb="print"][data-i="1"]').click(); }); await p.waitForTimeout(700);
  P = await p.evaluate(() => window.__prints);
  ok('2 件目を印刷：BUSAN 経由の 1 件だけ・ファイル名が分かれる', P.length === 1 && P[0].n === 1 && /BUSAN/.test(P[0].text) && /^釜山経由案_/.test(P[0].title) && !/HMM|BUSAN|TOKYO/.test(P[0].title), P.map(x => [x.title, x.n]));
  await p.evaluate(() => { window.__prints = []; document.querySelector('.qdb-each [data-qdb="print"][data-i="0"]').click(); }); await p.waitForTimeout(700);
  P = await p.evaluate(() => window.__prints);
  ok('名前の無い航路は、船会社・区間をファイル名に付けない（短いまま）', P.length === 1 && !/ONE|TOKYO|HAIPHONG|_$/.test(P[0].title) && P[0].title.length < 60, P.map(x => x.title));
  ok('印刷した行に ✓ が付き、数が進む', await p.evaluate(() => document.querySelectorAll('.qdb-each li.is-done').length === 2 && /2 \/ 2/.test(document.querySelector('.qdb-count').textContent)));
  await p.evaluate(() => document.querySelector('[data-qdb="close"]').click()); await p.waitForTimeout(200);
  ok('閉じられる', await p.evaluate(() => document.getElementById('qdBulkModal').hidden));
  ok('最後まで案件の採用は変わらない', JSON.stringify(await enabled()) === JSON.stringify(before), await enabled());
  ok('JS エラーなし', errs.length === 0, errs);
  await b.close(); srv.close();
  console.log('\n' + (fails ? 'FAIL=' + fails : 'ALL PASS')); process.exit(fails ? 1 : 0);
})();
