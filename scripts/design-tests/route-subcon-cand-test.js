// 「＋ サブコンを追加」の「ルートで入力したサブコンから選ぶ」に、採用していない航路（検討中）・使用不可の航路のサブコンも出す（2026-12）
//   node scripts/design-tests/route-subcon-cand-test.js   （THEME=classic・EDITOR=v1・W=390）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const th = process.env.THEME, ed = process.env.EDITOR || 'v2', W = +(process.env.W || 1400);
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=${ed}${th ? '&theme=' + th : ''}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const ctx = await b.newContext({ viewport: { width: W, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.sfEmpty', '1'); localStorage.setItem('fbFabHintDone_v1', '1'); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('dialog', d => d.accept());
  await p.goto(URL); await p.waitForTimeout(700);
  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(700);
  // 航路 4 本：ONE（検討中）・MSC（採用）・Yang Ming（検討中）・HMM（使用不可）＋ MSC をもう 1 本（検討中・重ねない）
  await p.evaluate(() => {
    window.appendRouteEntries([
      { carrier: 'Ocean Network Express', pol: 'KOBE', pod: 'VALENCIA' },
      { carrier: 'MSC', pol: 'KOBE', pod: 'VALENCIA' },
      { carrier: 'Yang Ming', pol: 'KOBE', pod: 'VALENCIA' },
      { carrier: 'HMM', pol: 'KOBE', pod: 'VALENCIA', ng: true, ngReason: '寄港しない' },
      { carrier: 'MSC', pol: 'TOKYO', pod: 'VALENCIA' },
    ]);
  });
  await p.waitForTimeout(300);
  await p.evaluate(() => window.adoptRoute(1)); await p.waitForTimeout(300);
  const rs = await p.evaluate(() => window.routeSubcons().map(x => x.name + ':' + (x.rst || 'adopt')));
  ok('採用・検討中・使用不可の航路のサブコンが全部出る（採用が先・同じ会社は 1 つ）', JSON.stringify(rs) === JSON.stringify(['MSC:adopt', 'Ocean Network Express:cand', 'Yang Ming:cand', 'HMM:ng']), rs);
  if (ed === 'v2') await p.evaluate(() => window.editorV2Go(4, true));
  await p.evaluate(() => window.updateFrameHint && window.updateFrameHint()); await p.waitForTimeout(200);
  const chips = () => p.evaluate(() => [...document.querySelectorAll('#sfHint .sf-rt-chip, #sfPop .sf-rt-chip')].map(c => ({ n: c.querySelector('.sf-rt-name').textContent, st: (c.querySelector('.sf-rt-st') || {}).textContent || '', dis: c.disabled })));
  let c = await chips();
  ok('案内カードに 4 社のボタン', c.length === 4, c);
  ok('採用していない航路の会社に「検討中」、使用不可に「使用不可」の札', c.find(x => x.n === 'MSC').st === '' && c.find(x => x.n === 'Yang Ming').st === '検討中' && c.find(x => x.n === 'HMM').st === '使用不可', c);
  ok('「すべて追加」の件数＝3社', /3社/.test(await p.evaluate(() => (document.querySelector('#sfHint .sf-rt-all') || {}).textContent || '')));
  // 検討中の会社のボタンで枠ができる
  await p.evaluate(() => [...document.querySelectorAll('#sfHint .sf-rt-chip')].find(x => /Yang Ming/.test(x.textContent)).click()); await p.waitForTimeout(400);
  ok('検討中の会社（Yang Ming）の枠ができる', await p.evaluate(() => [...document.querySelectorAll('#tableBody [data-field="sv"]')].some(e => e.value === 'Yang Ming')));
  // 吹き出しでは追加済みになる
  await p.evaluate(() => { const b = document.querySelector('.sf-add-btn, [onclick*="openAddSubconFrame"], #e2CostBar .e2-primary'); if (window.openAddSubconFrame) window.openAddSubconFrame(b || document.body); }); await p.waitForTimeout(300);
  c = await p.evaluate(() => [...document.querySelectorAll('#sfPop .sf-rt-chip')].map(c => ({ n: c.querySelector('.sf-rt-name').textContent, dis: c.disabled, st: (c.querySelector('.sf-rt-st') || {}).textContent || '' })));
  ok('「＋ サブコンを追加」の吹き出しにも 4 社・Yang Ming は追加済み', c.length === 4 && c.find(x => x.n === 'Yang Ming').dis && c.find(x => x.n === 'Ocean Network Express').st === '検討中', c);
  ok('エラーなし', !errs.length, errs);
  await b.close(); srv.close();
  console.log(fails ? `FAIL=${fails}` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
