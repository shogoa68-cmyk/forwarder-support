// 画面を移ったら、前の画面のメニュー・小窓を閉じる（app.js closeTransientPopups）の試験。
//   以前は、メニューの中の項目から別の画面へ移ったとき（統計の件数の一覧で案件を押す など）や、
//   プログラムから画面を移したときに、前の画面のメニューが出たまま残っていた。
// 使い方: node scripts/design-tests/nav-close-test.js   （THEME=1 で Industry・W=390 でスマホ幅）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' → ' + JSON.stringify(d) : '')); } };
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const W = Number(process.env.W) || 1400;
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  const shown = sel => p.evaluate(s => { const e = document.querySelector(s); if (!e || !e.isConnected) return false; const cs = getComputedStyle(e); return !e.hidden && cs.display !== 'none' && cs.visibility !== 'hidden'; }, sel);
  const active = () => p.evaluate(() => document.querySelector('.tab-content.active')?.id);

  // ① 統計：件数を押して出る案件の一覧 → 案件を押すと見積の画面へ移る。一覧は閉じ、案件のプレビュー（窓）は開いたまま
  const cells = (cost, bill) => { const c = new Array(34).fill(''); c[1] = 'other'; c[4] = '海上運賃'; c[5] = '1'; c[6] = 'BL'; c[7] = '1'; c[8] = 'JPY'; c[9] = 'JPY'; c[10] = String(cost); c[11] = String(bill); return c; };
  const day = n => new Date(Date.now() - n * 86400000).toISOString();
  const rows = [];
  for (let i = 0; i < 8; i++) rows.push({ id: 'c' + i, name: '案件' + i, customer: '客' + (i % 2), status: i < 5 ? '受注' : '失注', transport_mode: '海上輸送', updated_at: day(3), created_by: 'a@x', data: { fields: { 'qf-customer': '客' + (i % 2), 'qf-first-presented': day(5) }, rows: [{ _type: 'data', cells: cells(90000, 100000) }] } });
  await p.evaluate(r => {
    window.cloudGetAllRows = () => r;
    // 本物の cloudPreviewPreset と同じ順：読み込みを待って → 見積の画面へ移る → プレビューの窓を出す
    window.cloudPreviewPreset = async id => { await new Promise(res => setTimeout(res, 30)); window.switchTab('quote-make'); const m = document.getElementById('cloudPreviewModal'); if (m) m.style.display = 'flex'; window.__previewed = id; };
  }, rows);
  for (let k = 0; k < 3; k++) {
    await p.evaluate(() => { const m = document.getElementById('cloudPreviewModal'); if (m) m.style.display = 'none'; window.switchTab('stats'); window.statsSetPane('winrate'); });
    await p.waitForTimeout(400);
    const dr = p.locator('#statsPane-winrate .wr-drill:visible').first();
    if (await dr.count()) await dr.click(); else await p.evaluate(() => document.querySelector('#statsPane-winrate .wr-drill').click());
    await p.waitForTimeout(200);
    const opened = await shown('.wr-drill-pop');
    await p.locator('.wr-drill-pop .stats-usage-pop-item').first().click(); await p.waitForTimeout(250);
    ok(`[${k + 1} 回目] 統計の案件一覧から案件を押すと見積の画面へ移り、一覧は閉じる`, opened && (await active()) === 'tab-quote-make' && !(await shown('.wr-drill-pop')), { opened, tab: await active(), left: await shown('.wr-drill-pop') });
    ok(`[${k + 1} 回目] 案件のプレビュー（窓）は開いたまま`, await p.evaluate(() => getComputedStyle(document.getElementById('cloudPreviewModal')).display === 'flex'));
  }
  await p.evaluate(() => { document.getElementById('cloudPreviewModal').style.display = 'none'; });

  // ② ヘッダーのメニュー（アカウント ▾）を開いたまま、プログラムから画面を移す → 閉じる
  await p.evaluate(() => window.switchTab('calc')); await p.waitForTimeout(200);
  // ログインしていない試験なので、アカウント ▾ のボタンだけ見えるようにする（メニューの閉じ方を確かめるため）
  await p.evaluate(() => { const h = document.getElementById('cloudHeaderAuth'); if (h) h.hidden = false; const u = document.getElementById('hdrCloudUser'); if (u) u.style.display = ''; });
  await p.locator('#hdrAcctBtn').click(); await p.waitForTimeout(150);
  const menuOpen = await shown('#hdrAcctPanel');
  await p.evaluate(() => window.switchTab('rate')); await p.waitForTimeout(200);
  ok('アカウント ▾ のメニュー（2026-12 に ☰ をやめた）は、画面を移ると閉じる', menuOpen && !(await shown('#hdrAcctPanel')), { menuOpen });

  // ③ 同じ画面のまま（switchTab で同じ画面を指定）なら閉じない
  await p.locator('#hdrAcctBtn').click(); await p.waitForTimeout(150);
  await p.evaluate(() => window.switchTab('rate')); await p.waitForTimeout(150);
  ok('同じ画面を指定しただけ（画面が変わらない）ならメニューは閉じない', await shown('#hdrAcctPanel'));
  await p.locator('#hdrAcctBtn').click(); await p.waitForTimeout(100);

  // ④ 見積の「⋯」メニューを開いたまま別の画面へ移り、戻ってくると閉じている
  await p.evaluate(() => { window.switchTab('quote-make'); window.qpNewQuote && window.qpNewQuote(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.editorV2Go && window.editorV2Go(1, true)); await p.waitForTimeout(300);
  const more = p.locator('#tab-quote-make button:visible', { hasText: '⋯' }).first();
  let moreOpen = false;
  if (await more.count()) { await more.click(); await p.waitForTimeout(200); moreOpen = await shown('#tbMenuMore'); }
  await p.evaluate(() => window.switchTab('calc')); await p.waitForTimeout(200);
  await p.evaluate(() => window.switchTab('quote-make')); await p.waitForTimeout(300);
  ok('見積の ⋯ メニューは、別の画面へ移って戻ると閉じている', moreOpen && !(await shown('#tbMenuMore')), { moreOpen });

  // ⑤ 入力中の窓（暗い背景のある窓）は、画面を移しても勝手に閉じない
  await p.evaluate(() => {
    const bg = document.createElement('div'); bg.id = 'ncTestModal'; bg.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.4);display:flex;z-index:3000';
    bg.innerHTML = '<div class="box" style="margin:auto;background:#fff;padding:20px"><input id="ncTestIn"></div>';
    bg.addEventListener('click', e => { if (e.target === bg) bg.remove(); });
    document.body.appendChild(bg);
  });
  await p.fill('#ncTestIn', '入力中');
  await p.evaluate(() => window.switchTab('calc')); await p.waitForTimeout(200);
  ok('暗い背景のある窓は、画面を移しても閉じない', await shown('#ncTestModal'));
  await p.evaluate(() => document.getElementById('ncTestModal').remove());

  // ⑥ 「← 戻る」（return-nav）は、この合図をナビの押下と数えない
  ok('閉じる合図はナビを押したことにならない（印 __navClose 付き・isTrusted=false）', await p.evaluate(() => {
    let seen = null; const f = e => { seen = { flag: !!e.__navClose, trusted: e.isTrusted }; };
    document.addEventListener('mousedown', f, true); window.closeTransientPopups(); document.removeEventListener('mousedown', f, true);
    return !!seen && seen.flag && seen.trusted === false;
  }));

  ok('ページエラーなし', errs.length === 0, errs.slice(0, 3));
  await b.close(); srv.close();
  console.log(`\n${pass}/${pass + fail} PASS`); process.exit(fail ? 1 : 0);
})();
