// 単価の扱い（あえて¥0／実費／PS／必要時／参考／概算）を付けた行は、行の詳細を閉じていても項目名の後ろに札が出る
//   node scripts/design-tests/price-opt-tags-test.js   （THEME=classic・W=390 でスマホの一覧）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html'); r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const th = process.env.THEME, W = +process.env.W || 1400, phone = W <= 600;
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=v2${th ? '&theme=' + th : ''}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('fbFabHintDone_v1', '1'); localStorage.setItem('quoteRemarkSheetSeen_v1', '1'); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => { try { window.qpNewQuote(); } catch (e) {} }); await p.waitForTimeout(1200);
  await p.evaluate(() => { const b = document.querySelector('[data-e2s="4"]'); b && b.click(); }); await p.waitForTimeout(500);
  // 6 行つくる
  await p.evaluate(() => {
    const set = (id, f, v) => { const e = document.getElementById(`${f}-${id}`); if (!e) return; e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
    let id = [...document.querySelectorAll('#tableBody tr:not([data-virtual])')].filter(t => !t.dataset.type)[0].id.replace('row-', '');
    window.__ids = [];
    ['THC', 'DOC', 'PS FEE', 'DEMURRAGE', 'REF', 'TRUCK', 'ZERO'].forEach((nm, i) => {
      if (i) id = String(window.addRowAfter(id));
      window.__ids.push(id); set(id, 'sv', 'A運輸'); set(id, 'nm', nm); set(id, 'pq', '1'); set(id, 'pp', i === 6 ? '0' : '1000');
    });
  });
  await p.waitForTimeout(400);
  const btn = ['', 'actual-cost-btn', 'profit-share-btn', 'cond-charge-btn', 'ref-info-btn', 'est-btn', 'zero-confirm-btn'];
  await p.evaluate(btn => { btn.forEach((c, i) => { if (!c) return; const tr = document.getElementById('row-' + window.__ids[i]); tr.querySelector('.' + c).click(); }); }, btn);
  await p.waitForTimeout(600);
  const exp = ['', '実費', 'PS', '必要時', '参考', '概算', 'あえて¥0'];
  if (!phone) {
    const tags = await p.evaluate(() => window.__ids.map(id => { const tr = document.getElementById('row-' + id); return { open: tr.classList.contains('ca-open'), t: [...tr.querySelectorAll('.ca-badges .ca-opt')].map(x => { const r = x.getBoundingClientRect(); return r.width > 0 ? x.textContent : '(hidden)'; }) }; }));
    ok('行の詳細は閉じたまま', tags.every(x => !x.open), tags);
    ok('何も付けていない行には札なし', tags[0].t.length === 0, tags[0]);
    exp.forEach((e, i) => { if (i) ok(`「${e}」の行は項目名の後ろに札「${e}」`, tags[i].t.length === 1 && tags[i].t[0] === e, tags[i]); });
    const tip = await p.evaluate(() => document.querySelector('#row-' + window.__ids[1] + ' .ca-opt').title);
    ok('札の説明（吹き出し）に意味と外し方', /別途精算/.test(tip) && /さらに/.test(tip), tip);
    // 外すと消える
    await p.evaluate(() => document.querySelector('#row-' + window.__ids[4] + ' .ref-info-btn').click()); await p.waitForTimeout(300);
    ok('外すと札が消える', (await p.evaluate(() => document.querySelectorAll('#row-' + window.__ids[4] + ' .ca-opt').length)) === 0);
    // 2 つ重ねる
    await p.evaluate(() => document.querySelector('#row-' + window.__ids[3] + ' .est-btn').click()); await p.waitForTimeout(300);
    const two = await p.evaluate(() => [...document.querySelectorAll('#row-' + window.__ids[3] + ' .ca-opt')].map(x => x.textContent));
    ok('2 つ付けると札も 2 つ', two.join() === '必要時,概算', two);
  } else {
    await p.waitForTimeout(400);
    const m = await p.evaluate(() => [...document.querySelectorAll('#mcList .mc2-opt')].map(x => x.textContent));
    ok('スマホの一覧にも札', ['実費', 'PS', '必要時', '参考', '概算', 'あえて¥0'].every(e => m.includes(e)), m);
  }
  ok('JS エラーなし', !errs.length, errs);
  console.log(fails ? `FAIL ${fails}` : 'ALL PASS');
  await b.close(); srv.close(); process.exitCode = fails ? 1 : 0;
})();
