// 📄 SI（船積依頼書）を AI で読む（js/ship-doc-ai.js）：書類を選ぶ → 送る前の確認 → readShipDoc → 確かめて直す → 保存（onSave）
// Edge Function「ai-ocr」は偽物。実際の AI・Supabase には接続しない。
//   node scripts/design-tests/ship-doc-ai-test.js     （THEME=classic で現行・W=390 でスマホ幅）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');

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
  const W = Number(process.env.W) || 1400;
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript((classic) => { try { if (classic) localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: false, doc: false })); } catch (e) {} }, process.env.THEME === 'classic');
  const state = { mode: 'disabled', reqs: [], oldServer: false };
  const DOC = {
    shipper: { name: 'ABC TRADING CO., LTD.', address: '1-2-3 MINATO, TOKYO' },
    consignee: { name: 'XYZ IMPORTS INC.', address: 'LOS ANGELES, CA' },
    notify: { name: 'SAME AS CONSIGNEE', address: '' },
    carrier: 'ONE', vessel: 'ONE APUS', voyage: '012E', bookingNo: 'TYOA12345600', blNo: '',
    placeOfReceipt: 'TOKYO CY', pol: 'TOKYO', pod: 'LOS ANGELES', placeOfDelivery: 'LOS ANGELES CY', finalDestination: '', freightTerm: 'prepaid',
    goods: [
      { marks: 'XYZ\nLA', description: 'MACHINE PARTS', packages: '10', packageType: 'CASES', grossKg: '1200.5', cbm: '8.2', hs: '8483.40' },
      { marks: '', description: 'SPARE PARTS', packages: '5', packageType: 'CASES', grossKg: '300', cbm: '2', hs: '' },
    ],
    containers: [
      { no: 'CSQU3054383', seal: 'SL001', size: '40HC', packages: '10', grossKg: '1200.5', cbm: '8.2' },
      { no: 'ABCU1234567', seal: 'SL002', size: '20GP', packages: '5', grossKg: '300', cbm: '2' },
    ],
    total: { packages: '15', packageType: 'CASES', grossKg: '1600', cbm: '10.2' },
    checks: [{ field: 'voyage', reason: '数字がかすれている' }],
    unreadable: ['手書きの追記'],
  };
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  await ctx.route('**/functions/v1/ai-ocr', async (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    state.reqs.push(body);
    const send = (j) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(j) });
    if (body.action === 'status') return send({ ok: true, ready: state.mode === 'ready', reason: state.mode === 'ready' ? '' : 'disabled' });
    if (body.action === 'usage') return send({ ok: true, rows: [] });
    if (state.oldServer) return send({ ok: false, error: 'bad_action', message: 'x' });
    return send({ ok: true, doc: DOC, usage: { model: 'x', input: 3000, output: 600, cacheRead: 0, cacheWrite: 0, total: 3600, usd: 0.03 }, logged: true });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  await p.evaluate(() => {
    const cli = { auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) }, from: () => ({ select() { return this; }, eq() { return this; }, gte() { return this; }, order() { return Promise.resolve({ data: [], error: null }); }, then(f) { return Promise.resolve({ data: [], error: null }).then(f); } }), rpc: async () => ({ data: null, error: { message: 'x' } }) };
    window.cloudGetClient = () => cli; window.SupabaseClient = cli; window.cloudCurrentEmail = () => 'me@example.com';
    window.__toasts = []; const o = window.quoteShowToast; window.quoteShowToast = (m, t, ms) => { window.__toasts.push(String(m)); return o && o(m, t, ms); };
    window.__saved = [];
  });

  ok('部品が読み込まれている', await p.evaluate(() => typeof window.sdaOpen === 'function' && typeof window.sdaCtnOk === 'function'));
  ok('コンテナ番号の検査数字（正しい番号）', await p.evaluate(() => window.sdaCtnOk('CSQU3054383')));
  ok('コンテナ番号の検査数字（まちがい）', await p.evaluate(() => !window.sdaCtnOk('ABCU1234567') && !window.sdaCtnOk('ABC123')));
  const opsSrc = fs.readFileSync(path.join(root, 'フォワーダー支援/js/quote/ops-progress.js'), 'utf8');
  ok('進行管理の基幹 ID の欄に入口がある', /data-oid="sdread"/.test(opsSrc) && /sdaOpen/.test(opsSrc));

  const openIt = () => p.evaluate(() => window.sdaOpen({ label: '輸出', title: 'テスト案件', onSave: async (d) => { window.__saved.push(d); return true; } }));
  await openIt(); await p.waitForTimeout(400);
  ok('画面が開く（① 書類を選ぶ）', await p.evaluate(() => !document.getElementById('sdaModal').hidden && /書類を選ぶ/.test(document.querySelector('#sdaSteps .is-on')?.textContent || '')));
  ok('見出しに案件名', await p.evaluate(() => /テスト案件/.test(document.getElementById('sdaSub').textContent)));
  ok('準備中の帯が出る', await p.evaluate(() => !document.getElementById('sdaStatus').hidden));

  await p.click('[data-sda="read"]'); await p.waitForTimeout(300);
  ok('何も選ばずに読むと案内だけ', !state.reqs.some(r => r.action === 'readShipDoc') && await p.evaluate(() => window.__toasts.some(t => /PDF・画像を選ぶ/.test(t))));

  const TEXT = 'SHIPPER: ABC TRADING CO., LTD.\nCONSIGNEE: XYZ IMPORTS INC.\nVESSEL: ONE APUS 012E\nCONTAINER: CSQU3054383';
  await p.evaluate(() => { const d = document.querySelector('#sdaBody details'); if (d) d.open = true; });
  await p.fill('#sdaText', TEXT);
  await p.click('[data-sda="read"]'); await p.waitForTimeout(500);
  ok('準備中は送らない', !state.reqs.some(r => r.action === 'readShipDoc'));

  state.mode = 'ready'; await p.evaluate(async () => { await window.aiOcrStatus(true); });
  await p.click('[data-sda="read"]'); await p.waitForTimeout(600);
  ok('送る前の確認に「伏せずに送る」とチェック 2 つ', await p.evaluate(() => { const o = document.querySelector('.confirm-overlay'); return !!o && /伏せずに/.test(o.textContent) && o.querySelectorAll('.sda-ck').length === 2; }));
  await p.evaluate(() => document.querySelector('.confirm-overlay .btn-primary').click()); await p.waitForTimeout(400);
  ok('チェックが無いと送らない', !state.reqs.some(r => r.action === 'readShipDoc'));
  await p.click('[data-sda="read"]'); await p.waitForTimeout(600);
  await p.evaluate(() => { const o = document.querySelector('.confirm-overlay'); o.querySelectorAll('.sda-ck').forEach(c => { c.checked = true; }); o.querySelector('.btn-primary').click(); }); await p.waitForTimeout(900);
  const sent = state.reqs.find(r => r.action === 'readShipDoc');
  ok('readShipDoc を docType si・文で送る', sent && sent.docType === 'si' && /ONE APUS/.test(sent.text) && !sent.images, sent);

  ok('② 確かめるへ進む', await p.evaluate(() => window.sdaState().step === 'review' && /確かめる/.test(document.querySelector('#sdaSteps .is-on').textContent)));
  ok('左に元の文', await p.evaluate(() => /CSQU3054383/.test(document.querySelector('.sda-src')?.textContent || '')));
  ok('会社名・本船が欄に入る', await p.evaluate(() => document.querySelector('[data-p="shipper.name"]').value === 'ABC TRADING CO., LTD.' && document.querySelector('[data-p="vessel"]').value === 'ONE APUS'));
  ok('運賃の支払いは選択で PREPAID', await p.evaluate(() => document.querySelector('select[data-p="freightTerm"]').value === 'prepaid'));
  ok('要確認の欄（航海番号）に印と理由', await p.evaluate(() => { const l = document.querySelector('[data-p="voyage"]').closest('.sda-f'); return l.classList.contains('is-check') && /かすれ/.test(l.textContent); }));
  ok('見出しに「確かめる 1 か所」', await p.evaluate(() => /確かめる 1 か所/.test(document.querySelector('.sda-form-h').textContent)));
  ok('貨物 2 行・コンテナ 2 行', await p.evaluate(() => document.querySelectorAll('.sda-tbl')[0].querySelectorAll('tbody tr').length === 2 && document.querySelectorAll('.sda-tbl')[1].querySelectorAll('tbody tr').length === 2));
  ok('検査数字の合わないコンテナ番号に印', await p.evaluate(() => {
    const a = document.querySelector('[data-p="containers[0].no"]').closest('td'), c = document.querySelector('[data-p="containers[1].no"]').closest('td');
    return !a.classList.contains('is-check') && c.classList.contains('is-check');
  }));
  ok('行の合計と合計欄のずれ（重量）を知らせる', await p.evaluate(() => /総重量/.test(document.querySelector('.sda-warn')?.textContent || '')));
  ok('読めなかった部分を出す', await p.evaluate(() => /手書き/.test(document.querySelector('.sda-unread')?.textContent || '')));
  ok('使った量を出す', await p.evaluate(() => /トークン|\$|円/.test(document.querySelector('.sda-form-h').textContent)));

  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  // 直す
  await p.fill('[data-p="total.grossKg"]', '1500.5'); await p.press('[data-p="total.grossKg"]', 'Tab'); await p.waitForTimeout(300);
  ok('合計を直しても次の欄へ焦点が進む', await p.evaluate(() => (document.activeElement?.dataset?.p || '') !== ''));
  ok('合計を直すとずれの知らせが消える', await p.evaluate(() => !document.querySelector('.sda-warn') || !/総重量/.test(document.querySelector('.sda-warn').textContent)));
  await p.fill('[data-p="containers[1].no"]', 'MSCU1234566'); await p.press('[data-p="containers[1].no"]', 'Tab'); await p.waitForTimeout(300);
  ok('直したコンテナ番号は印が消える', await p.evaluate(() => !document.querySelector('[data-p="containers[1].no"]').closest('td').classList.contains('is-check')));
  await p.fill('[data-p="vessel"]', 'ONE APUS II');
  const before = await p.evaluate(() => window.sdaState().doc.goods.length);
  await p.click('[data-sda="addgoods"]'); await p.waitForTimeout(200);
  ok('貨物の行を足せる', await p.evaluate((n) => window.sdaState().doc.goods.length === n + 1, before));
  await p.evaluate(() => { const bs = document.querySelectorAll('.sda-tbl')[0].querySelectorAll('[data-sda="delrow"]'); bs[bs.length - 1].click(); }); await p.waitForTimeout(200);
  ok('貨物の行を消せる', await p.evaluate((n) => window.sdaState().doc.goods.length === n, before));
  ok('直した値が残る（行の追加・削除のあとも）', await p.evaluate(() => document.querySelector('[data-p="vessel"]').value === 'ONE APUS II' && window.sdaState().doc.total.grossKg === '1500.5'));

  // 保存せずに閉じる → 確認
  await p.click('#sdaFoot [data-sda="close"]'); await p.waitForTimeout(400);
  ok('直したまま閉じると確認が出る', await p.evaluate(() => /保存せずに閉じますか/.test(document.querySelector('.confirm-overlay')?.textContent || '')));
  await p.evaluate(() => { const o = document.querySelector('.confirm-overlay'); const c = Array.from(o.querySelectorAll('button')).find(b => !b.classList.contains('btn-primary') && !b.classList.contains('btn-danger')) ; (c || o.querySelector('button')).click(); }); await p.waitForTimeout(300);
  ok('取り消すと画面は開いたまま', await p.evaluate(() => !document.getElementById('sdaModal').hidden));

  await p.click('[data-sda="save"]'); await p.waitForTimeout(600);
  const sv = await p.evaluate(() => window.__saved[0]);
  ok('保存で onSave に直した内容が渡る', sv && sv.vessel === 'ONE APUS II' && sv.containers[1].no === 'MSCU1234566' && sv.total.grossKg === '1500.5', sv && { v: sv.vessel, c: sv.containers });
  ok('保存すると閉じる', await p.evaluate(() => document.getElementById('sdaModal').hidden));

  // 保存済みを開く → いきなり ② 確かめる
  await p.evaluate((d) => window.sdaOpen({ title: '保存済み', doc: { si: d, at: '2026-12-14T10:20:00Z' }, onSave: async () => true }), sv); await p.waitForTimeout(400);
  ok('保存済みは ② 確かめるから開く（保存日時つき）', await p.evaluate(() => window.sdaState().step === 'review' && /保存済み（2026-12-14 10:20）/.test(document.querySelector('.sda-form-h').textContent)));
  ok('保存済みは元の書類が無いと案内', await p.evaluate(() => /読み直す/.test(document.querySelector('.sda-src').textContent)));
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok('直していなければ Esc ですぐ閉じる', await p.evaluate(() => document.getElementById('sdaModal').hidden));

  // 画像（PNG）を選ぶ → images で送る
  const png = path.join(os.tmpdir(), 'sda-test.png');
  fs.writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  await openIt(); await p.waitForTimeout(300);
  await p.setInputFiles('#sdaFile', png); await p.waitForTimeout(800);
  ok('画像を選ぶと「1 ページを送ります」', await p.evaluate(() => /1 ページを送ります/.test(document.querySelector('.sda-file')?.textContent || '')));
  const n0 = state.reqs.filter(r => r.action === 'readShipDoc').length;
  await p.click('[data-sda="read"]'); await p.waitForTimeout(600);
  await p.evaluate(() => { const o = document.querySelector('.confirm-overlay'); o.querySelectorAll('.sda-ck').forEach(c => { c.checked = true; }); o.querySelector('.btn-primary').click(); }); await p.waitForTimeout(900);
  const s2 = state.reqs.filter(r => r.action === 'readShipDoc')[n0];
  ok('画像は images（JPEG・base64）で送る', s2 && Array.isArray(s2.images) && s2.images.length === 1 && s2.images[0].mediaType === 'image/jpeg' && s2.images[0].image.length > 50 && !s2.text, s2 && { n: (s2.images || []).length, t: s2.images && s2.images[0].mediaType });
  ok('左に元の画像', await p.evaluate(() => !!document.querySelector('.sda-src .sda-page img')));
  await p.evaluate(() => window.sdaClose(true)); await p.waitForTimeout(200);

  // 古いサーバー
  state.oldServer = true;
  await openIt(); await p.waitForTimeout(300);
  await p.evaluate(() => { const d = document.querySelector('#sdaBody details'); if (d) d.open = true; });
  await p.fill('#sdaText', TEXT);
  await p.click('[data-sda="read"]'); await p.waitForTimeout(600);
  await p.evaluate(() => { const o = document.querySelector('.confirm-overlay'); o.querySelectorAll('.sda-ck').forEach(c => { c.checked = true; }); o.querySelector('.btn-primary').click(); }); await p.waitForTimeout(900);
  ok('サーバーが古いと「ai-ocr を入れ直して」', await p.evaluate(() => window.__toasts.some(t => /入れ直して/.test(t)) && window.sdaState().step === 'input'));
  if (W <= 600) ok('スマホ幅でも画面に収まる（横にはみ出さない）', await p.evaluate(() => document.getElementById('sdaModal').scrollWidth <= window.innerWidth + 1));
  await p.evaluate(() => window.sdaClose(true));

  ok('ページのエラーなし', errs.length === 0, errs);
  await b.close(); srv.close();
  console.log(out.join('\n'));
  const ng = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`\n${ng ? '❌' : '✅'} ${out.length - ng} PASS / ${ng} FAIL`);
  process.exit(ng ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
