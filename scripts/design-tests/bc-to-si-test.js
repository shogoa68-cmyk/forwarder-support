// 📋 ブッキング確認書から SI を作る（js/ship-doc-ai.js の src:'bc'）：BC を読む → SI の空いている欄に入れる・違う欄は選ぶ → 日付を締め切りへ → 保存
// Edge Function「ai-ocr」は偽物。実際の AI・Supabase には接続しない。
//   node scripts/design-tests/bc-to-si-test.js     （THEME=classic で現行・W=390 でスマホ幅）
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
  const BC = { carrier: 'ONE', vessel: 'ONE APUS', voyage: '015E', bookingNo: 'TYOA99999900', placeOfReceipt: '', pol: 'TOKYO', pod: 'LOS ANGELES', placeOfDelivery: '', finalDestination: 'CHICAGO', freightTerm: 'collect',
    shipperName: 'ABC TRADING', commodity: 'MACHINE PARTS', pickupDepot: 'OHI VANPOOL', returnCy: 'OHI CY', note: '',
    equipment: [{ size: '40HC', qty: '2' }], dates: { siCut: '2026-12-24', cyCut: '2026-12-25', vgmCut: '2026-12-25', cyOpen: '', etd: '2026-12-28', eta: '' },
    checks: [{ field: 'dates.cyCut', reason: '年が書いていない' }], unreadable: [] };
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  await ctx.route('**/functions/v1/ai-ocr', async (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    state.reqs.push(body);
    const send = (j) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(j) });
    if (body.action === 'status') return send({ ok: true, ready: state.mode === 'ready', reason: state.mode === 'ready' ? '' : 'disabled' });
    if (body.action === 'usage') return send({ ok: true, rows: [] });
    if (state.oldServer) return send({ ok: false, error: 'bad_action', message: 'x' });
    if (body.docType === 'bc') return send({ ok: true, doc: BC, usage: { model: 'x', input: 2000, output: 300, cacheRead: 0, cacheWrite: 0, total: 2300, usd: 0.01 }, logged: true });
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


  const sendOk = async () => {
    await p.click('[data-sda="read"]'); await p.waitForTimeout(600);
    await p.evaluate(() => { const o = document.querySelector('.confirm-overlay'); o.querySelectorAll('.sda-ck').forEach(c => { c.checked = true; }); o.querySelector('.btn-primary').click(); }); await p.waitForTimeout(900);
  };
  state.mode = 'ready'; await p.evaluate(async () => { await window.aiOcrStatus(true); });
  const opsSrc = fs.readFileSync(path.join(root, 'フォワーダー支援/js/quote/ops-progress.js'), 'utf8');
  ok('進行管理に入口［ブッキング確認書］がある', /data-oid="bcread"/.test(opsSrc) && /src: a === 'bcread'/.test(opsSrc));

  // ① SI がまだ無いとき：BC から作る
  await p.evaluate(() => { window.__dates = []; window.sdaOpen({ src: 'bc', title: 'テスト案件', onSave: async (d) => { window.__saved.push(d); return true; }, canDates: () => '', onDates: (it) => { window.__dates.push(it); return it.length; } }); });
  await p.waitForTimeout(300);
  ok('見出しが「ブッキング確認書から SI を作る」', await p.evaluate(() => /ブッキング確認書から SI を作る/.test(document.getElementById('sdaTitle').textContent)));
  ok('読む書類の選択で BC が選ばれている', await p.evaluate(() => document.querySelector('.sda-seg[data-v="bc"]').classList.contains('is-on')));
  await p.evaluate(() => { const d = document.querySelector('#sdaBody details'); if (d) d.open = true; });
  await p.fill('#sdaText', 'BOOKING CONFIRMATION TYOA99999900 ONE APUS 015E');
  await sendOk();
  const s1 = state.reqs.filter(r => r.action === 'readShipDoc').pop();
  ok('docType bc で送る', s1 && s1.docType === 'bc', s1);
  ok('確かめる画面へ・空の欄に入る', await p.evaluate(() => window.sdaState().step === 'review' && document.querySelector('[data-p="vessel"]').value === 'ONE APUS' && document.querySelector('[data-p="bookingNo"]').value === 'TYOA99999900' && document.querySelector('[data-p="shipper.name"]').value === 'ABC TRADING'));
  ok('品名は貨物の 1 行目に', await p.evaluate(() => window.sdaState().doc.goods[0].description === 'MACHINE PARTS'));
  ok('運賃は COLLECT', await p.evaluate(() => document.querySelector('select[data-p="freightTerm"]').value === 'collect'));
  ok('「BC から」の印', await p.evaluate(() => document.querySelector('[data-p="vessel"]').closest('.sda-f').classList.contains('is-bcfill')));
  ok('コンテナの種類と本数・搬入先を控えに', await p.evaluate(() => { const t = document.querySelector('.sda-bc').textContent; return /40HC × 2/.test(t) && /OHI CY/.test(t) && /OHI VANPOOL/.test(t); }));
  ok('コンテナ行は作らない', await p.evaluate(() => window.sdaState().doc.containers.length === 0));
  ok('締め切りの日付を出す', await p.evaluate(() => /2026\/12\/24/.test(document.querySelector('.sda-bc-dates').textContent)));
  await p.click('[data-sda="bcdates"]'); await p.waitForTimeout(200);
  const ds = await p.evaluate(() => window.__dates[0]);
  ok('［締め切りに入れる］で種類つきの日付を渡す', ds && ds.length === 4 && ds.some(x => x.dl === 'si_cut' && x.date === '2026-12-24') && ds.some(x => x.dl === 'etd'), ds);
  await p.click('[data-sda="save"]'); await p.waitForTimeout(500);
  const sv = await p.evaluate(() => window.__saved[0]);
  ok('保存すると BC の控えも一緒に', sv && sv.bookingNo === 'TYOA99999900' && sv.bc && sv.bc.equipment[0].qty === '2' && sv.bc.dates.cyCut === '2026-12-25', sv && sv.bc);

  // ② SI がもうあるとき：上書きしない・違いを出す
  const SI = { shipper: { name: 'ABC TRADING CO., LTD.', address: 'TOKYO' }, consignee: { name: 'XYZ', address: '' }, notify: { name: '', address: '' }, carrier: 'ONE', vessel: 'ONE APUS', voyage: '012E', bookingNo: '', blNo: '', placeOfReceipt: '', pol: 'TOKYO', pod: 'LOS ANGELES', placeOfDelivery: '', finalDestination: '', freightTerm: 'prepaid', goods: [], containers: [], total: {}, checks: [], unreadable: [] };
  await p.evaluate((si) => window.sdaOpen({ src: 'bc', title: 'SI あり', doc: { si, at: '2026-12-20T01:00:00Z' }, onSave: async (d) => { window.__saved.push(d); return true; }, canDates: () => 'この案件のチェックリストを開いているときに入れられます', onDates: () => 0 }), SI);
  await p.waitForTimeout(300);
  ok('SI があっても BC から開くと ① 書類を選ぶ', await p.evaluate(() => window.sdaState().step === 'input'));
  await p.evaluate(() => { const d = document.querySelector('#sdaBody details'); if (d) d.open = true; });
  await p.fill('#sdaText', 'BOOKING CONFIRMATION');
  await sendOk();
  ok('入っている航海番号は上書きしない', await p.evaluate(() => document.querySelector('[data-p="voyage"]').value === '012E'));
  ok('違う所の一覧（航海番号・運賃）', await p.evaluate(() => { const t = document.querySelector('.sda-bc-diff')?.textContent || ''; return /航海番号/.test(t) && /015E/.test(t) && /運賃の支払い/.test(t); }));
  ok('会社名の「CO., LTD.」の有無だけの違いは違いにしない', await p.evaluate(() => !('shipper.name' in window.sdaState().bcDiff)));
  ok('日付の要確認に印', await p.evaluate(() => /年が書いていない/.test(document.querySelector('.sda-bc-dates li.is-check')?.textContent || '')));
  ok('空いていたブッキング番号は入る', await p.evaluate(() => document.querySelector('[data-p="bookingNo"]').value === 'TYOA99999900'));
  ok('違う欄に黄色の印と「BC では」', await p.evaluate(() => { const l = document.querySelector('[data-p="voyage"]').closest('.sda-f'); return l.classList.contains('is-bcdiff') && /BC では「015E」/.test(l.textContent); }));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.click('[data-sda="bcuse"][data-bcp="voyage"]'); await p.waitForTimeout(200);
  ok('［BC にする］で入れ替わる', await p.evaluate(() => document.querySelector('[data-p="voyage"]').value === '015E' && !('voyage' in window.sdaState().bcDiff)));
  await p.evaluate(() => { let b; while ((b = document.querySelector('[data-sda="bckeep"]'))) b.click(); }); await p.waitForTimeout(200);
  ok('［いまのまま］で運賃は prepaid のまま', await p.evaluate(() => document.querySelector('select[data-p="freightTerm"]').value === 'prepaid' && !document.querySelector('.sda-bc-diff')));
  ok('チェックリストが開いていないと締め切りボタンは押せない・理由つき', await p.evaluate(() => { const b = document.querySelector('[data-sda="bcdates"]'); return b && b.disabled && /チェックリストを開いている/.test(document.querySelector('.sda-bc-dates').textContent); }));
  ok('BC の要確認は対応する欄へ', await p.evaluate(() => window.sdaState().doc.checks.some(c => /^BC：/.test(c.reason))));
  ok('足元に［ブッキング確認書から足す］', await p.evaluate(() => !!document.querySelector('#sdaFoot [data-sda="rebc"]')));
  ok('ページのエラーなし（偽の保存先が足りないものは除く）', errs.filter(e => !/is not a function/.test(e)).length === 0, errs);

  out.forEach(l => console.log(l));
  const nf = out.filter(l => l.startsWith('FAIL')).length;
  console.log((nf ? '❌ ' : '✅ ') + (out.length - nf) + ' / ' + out.length);
  await b.close(); srv.close(); process.exit(nf ? 1 : 0);
})();
