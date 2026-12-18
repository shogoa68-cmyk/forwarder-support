// 見た目の決まり（css/ui-kit.css・css/ui-apply.css）を今の画面へ当てたことの試験（2026-12）。
//   箱の四すみの線が無い・主ボタン/チップの形・使い方の札・「← 戻る」が 1 つだけ・横幅の上限。
// 使い方: node scripts/design-tests/ui-apply-test.js   （W=390 でスマホ幅）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' → ' + JSON.stringify(d) : '')); } };
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?theme=industry`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const W = Number(process.env.W) || 1400;
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  ok('Industry で動いている', await p.evaluate(() => document.documentElement.classList.contains('theme-industry')));
  ok('ui-kit の値が読み込まれている', await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ui-pri').trim().toLowerCase() === '#2f5fb3'));

  await p.evaluate(() => window.switchTab('incoterms')); await p.waitForTimeout(400);
  const card = await p.evaluate(() => { const c = document.querySelector('#tab-incoterms .card'); const cs = getComputedStyle(c); return { after: getComputedStyle(c, '::after').content, r: cs.borderRadius, bg: cs.backgroundColor }; });
  ok('箱（.card）に四すみの線が無い', card.after === 'none', card);
  ok('箱は角丸 8px・白い地', card.r === '8px' && card.bg === 'rgb(255, 255, 255)', card);
  const pri = await p.evaluate(() => { const e = document.querySelector('#tab-incoterms .btn-primary'); const cs = getComputedStyle(e); return { r: cs.borderRadius, bg: cs.backgroundColor, after: getComputedStyle(e, '::after').content }; });
  ok('主ボタンは青・角丸 8px・線なし', pri.r === '8px' && pri.bg === 'rgb(47, 95, 179)' && pri.after === 'none', pri);
  const help = await p.evaluate(() => { const s = document.querySelector('#tab-incoterms .tab-help > summary'); return { txt: getComputedStyle(s, '::after').content, fs: getComputedStyle(s).fontSize }; });
  ok('使い方の帯は［？ この画面の使い方］の札', /この画面の使い方/.test(help.txt) && help.fs === '0px', help);

  await p.evaluate(() => window.switchTab('bookmark')); await p.waitForTimeout(500);
  const bm = await p.evaluate(() => { const a = document.getElementById('bmAddBtn'); a.hidden = false; const h = document.getElementById('bmHistBtn'); h.hidden = false; const ca = getComputedStyle(a), ch = getComputedStyle(h); const chip = document.querySelector('#bmTypeChips .bm-chip'); return { addBg: ca.backgroundColor, histBg: ch.backgroundColor, histColor: ch.color, chipR: chip ? getComputedStyle(chip).borderRadius : null }; });
  ok('リンク集：［＋ 追加］だけ塗りの主ボタン', bm.addBg === 'rgb(47, 95, 179)' && bm.histBg === 'rgb(255, 255, 255)' && bm.histColor === 'rgb(47, 95, 179)', bm);
  ok('リンク集：チップは丸', bm.chipR === null || parseFloat(bm.chipR) >= 16, bm);

  await p.evaluate(() => window.switchTab('master')); await p.waitForTimeout(600);
  const ms = await p.evaluate(() => { const c = document.querySelector('#tab-master .master-filter-chip'); const t = document.querySelector('#tab-master .stats-tab-btn.is-active'); return { chipR: c ? getComputedStyle(c).borderRadius : null, tab: t ? getComputedStyle(t).borderRadius : null, w: document.getElementById('tab-master').getBoundingClientRect().width }; });
  ok('マスター：チップは丸', ms.chipR === null || parseFloat(ms.chipR) >= 16, ms);
  ok('マスター：横幅は 1280px まで', ms.w <= 1280.5, ms);

  // 「← 戻る」は 1 つだけ（戻り先つきのボタンが出ていれば［← 見積もりに戻る］は出さない）
  const backs = await p.evaluate(async () => {
    const r = document.getElementById('retNavBtn'), f = document.getElementById('backToQuoteFab');
    if (!r || !f) return { skip: true };
    r.hidden = false; r.textContent = '← テストに戻る'; f.hidden = false;
    await new Promise(res => setTimeout(res, 50));
    const vis = e => { const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden'; };
    return { ret: vis(r), fab: vis(f) };
  });
  ok('「← 戻る」が 2 つ重ならない', backs.skip || (backs.ret && !backs.fab), backs);
  ok('ページのエラーなし', errs.length === 0, errs.slice(0, 3));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
