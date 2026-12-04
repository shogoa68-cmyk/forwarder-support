// 画面の中のボタンで別の画面へ移ったときの「← ○○に戻る」（js/return-nav.js）の試験。
//   node scripts/design-tests/return-nav-test.js   （THEME=classic・W=390 も）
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
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const out = [];
  const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));
  const W = +(process.env.W || 1400);
  const ctx = await b.newContext({ viewport: { width: W, height: 800 }, locale: 'ja-JP' });
  if (process.env.THEME !== 'classic') await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(URL); await p.waitForTimeout(1600);

  const active = () => p.evaluate(() => (document.querySelector('.tab-content.active') || {}).id);
  const nav = cat => p.evaluate(c => { const bt = document.querySelector('.cat-btn[onclick*="switchCategory(\'' + c + '\'"]'); bt.click(); }, cat);
  // 画面の中に「別の画面へ移るボタン」を置き、本物のマウスで押す
  const jumpBtn = async (tab, cat) => {
    await p.evaluate(({ tab, cat }) => {
      document.querySelectorAll('.__jump').forEach(x => x.remove());
      const host = document.getElementById(tab);
      const sp = document.createElement('div'); sp.className = '__jump'; sp.style.height = '2600px'; host.appendChild(sp);
      const bt = document.createElement('button'); bt.className = '__jump'; bt.id = '__jb'; bt.textContent = 'jump';
      bt.style.cssText = 'position:fixed;top:200px;right:20px;z-index:99999';
      bt.onclick = () => window.switchCategory(cat, document.querySelector('.cat-btn[onclick*="switchCategory(\'' + cat + '\'"]'));
      document.body.appendChild(bt);
    }, { tab, cat });
  };
  const btn = () => p.evaluate(() => { const x = document.getElementById('retNavBtn'); if (!x) return null; const r = x.getBoundingClientRect(); return { t: x.textContent, vis: !x.hidden && getComputedStyle(x).display !== 'none' && r.width > 0, bottom: innerHeight - r.bottom }; });

  // 1. ナビで計算 → 画面の中のボタンでマニュアルへ
  await nav('calc'); await p.waitForTimeout(200);
  const fromTab = await active();
  await jumpBtn(fromTab, 'manual');
  await p.evaluate(() => window.scrollTo(0, 500)); await p.waitForTimeout(100);
  const y0 = await p.evaluate(() => scrollY);
  await p.click('#__jb'); await p.waitForTimeout(300);
  ok('ボタンでマニュアルへ移る', (await active()) === 'tab-manual', await active());
  let bb = await btn();
  ok('「← 計算に戻る」が出る', bb && bb.vis && /計算に戻る/.test(bb.t), bb);
  ok('ボタンは画面内', bb && bb.bottom >= 0, bb);
  // 2. 戻る
  await p.click('#retNavBtn'); await p.waitForTimeout(400);
  ok('元の画面に戻る', (await active()) === fromTab, await active());
  const y1 = await p.evaluate(() => scrollY);
  ok('元のスクロール位置に戻る', Math.abs(y1 - y0) < 5, { y0, y1 });
  bb = await btn(); ok('戻ったらボタンは消える', !bb || !bb.vis, bb);

  // 3. ナビで移動したときは出さない／覚えていた戻り先を捨てる
  await nav('manual'); await p.waitForTimeout(200);
  bb = await btn(); ok('ナビの移動では出さない', !bb || !bb.vis, bb);
  await nav('calc'); await p.waitForTimeout(200);
  await jumpBtn(await active(), 'manual'); await p.click('#__jb'); await p.waitForTimeout(200);
  await nav('glossary'); await p.waitForTimeout(200);
  bb = await btn(); ok('ナビで別の画面へ移ると消える', !bb || !bb.vis, bb);
  ok('戻り先は空', (await p.evaluate(() => window.retNavState().length)) === 0);

  // 4. 何段か飛んでも順に戻れる（計算 → マニュアル → 用語集）
  await nav('calc'); await p.waitForTimeout(200);
  await jumpBtn(await active(), 'manual'); await p.click('#__jb'); await p.waitForTimeout(200);
  await jumpBtn('tab-manual', 'glossary'); await p.click('#__jb'); await p.waitForTimeout(200);
  bb = await btn(); ok('2 段目は「マニュアルに戻る」', bb && /マニュアルに戻る/.test(bb.t), bb);
  await p.click('#retNavBtn'); await p.waitForTimeout(300);
  ok('1 つ戻るとマニュアル', (await active()) === 'tab-manual', await active());
  bb = await btn(); ok('次は「計算に戻る」', bb && bb.vis && /計算に戻る/.test(bb.t), bb);
  await p.click('#retNavBtn'); await p.waitForTimeout(300);
  ok('もう 1 つ戻ると計算', (await active()) === fromTab, await active());

  // 5. 小タブ（計算の「お金」＝rate）から飛んで戻ると、その小タブ
  const rateOk = await p.evaluate(() => { const sb = document.querySelector('#sub-calc .tab-btn[onclick*="switchTab(\'rate\'"]'); if (!sb) return false; sb.click(); return true; });
  if (rateOk) {
    await p.waitForTimeout(200);
    await jumpBtn('tab-rate', 'manual'); await p.click('#__jb'); await p.waitForTimeout(200);
    await p.click('#retNavBtn'); await p.waitForTimeout(300);
    ok('小タブに戻る', (await active()) === 'tab-rate', await active());
  }
  // 6. 小タブどうしの切り替えは覚えない（同じ画面の中）
  await p.evaluate(() => window.switchTab('calc')); await p.waitForTimeout(150);
  bb = await btn(); ok('同じ画面の小タブの切り替えでは出さない', !bb || !bb.vis, bb);

  // 7. 戻り先が見積のときは「← 見積もりに戻る」と重ねない
  await p.evaluate(() => { const bt = document.querySelector('.cat-btn[aria-controls="tab-quote-make"]'); bt.click(); }); await p.waitForTimeout(800);
  await jumpBtn('tab-quote-make', 'manual'); await p.click('#__jb'); await p.waitForTimeout(300);
  bb = await btn(); ok('見積から飛ぶと「見積に戻る」系の 1 つ', bb && bb.vis && /に戻る/.test(bb.t), bb);
  const fabVis = await p.evaluate(() => { const f = document.getElementById('backToQuoteFab'); return f && !f.hidden && getComputedStyle(f).display !== 'none'; });
  ok('いつもの「見積もりに戻る」は重ねない', !fabVis, fabVis);
  await p.click('#retNavBtn'); await p.waitForTimeout(400);
  ok('見積へ戻る', (await active()) === 'tab-quote-make', await active());

  ok('エラーなし', errs.length === 0, errs.slice(0, 3));
  await b.close(); srv.close();
  out.forEach(l => console.log(l));
  const f = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - f}/${out.length} PASS`);
  process.exit(f ? 1 : 0);
})();
