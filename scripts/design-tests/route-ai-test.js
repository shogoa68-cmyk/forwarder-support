// 依頼の文からルート・貨物を入れる（js/quote/route-ai.js）：入口・AI を使わずに読む・AI で読む（偽物）・伏せ字・確認画面・欄に入れる・置き換えない・航路があるとき追加・古いサーバー。
//   架空データ・外部接続なし。node scripts/design-tests/route-ai-test.js   （既定は Industry・新画面／CLASSIC=1／EDITOR=v1／W=390）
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
  const q = process.env.EDITOR === 'v1' ? '?editor=v1' : '?editor=v2';
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html${q}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: +(process.env.W || 1400), height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(cl => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify(cl ? { site: false, doc: false } : { site: true, doc: true })); } catch (e) {} }, !!process.env.CLASSIC);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); p.setDefaultTimeout(10000);
  const out = []; const ok = (n, c, d) => { const l = (c ? "PASS " : "FAIL ") + n + (c ? "" : " → " + JSON.stringify(d)); out.push(l); console.error(l); };
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(1000);
  await p.evaluate(() => { const s2 = document.querySelector('#e2Steps [data-e2s="2"]'); if (s2) s2.click(); else window.openQuoteSectionFromDigest('section-cond'); }); await p.waitForTimeout(400);

  // 入口
  ok('② ルートに［🤖 依頼の文からルート・貨物を入れる］が出る', await p.evaluate(() => { const b = document.querySelector('#raBar .ra-bar-btn'); return !!(b && b.getClientRects().length); }));
  ok('「⋯」メニューにも入口がある', await p.evaluate(() => !!document.querySelector('#tbMenuMore #raMenuItem')));
  ok('AI の準備がまだのとき、案内が出て［AI で読む］は押せない', await (async () => {
    await p.evaluate(() => { window.aiOcrStatus = async () => ({ ready: false, reason: 'disabled' }); window.routeAiOpen(); }); await p.waitForTimeout(300);
    return p.evaluate(() => document.getElementById('raModal').hidden === false && /準備中/.test(document.getElementById('raStatus').textContent) && document.getElementById('raAi').disabled);
  })());

  // AI を使わずに読む
  const RULE = '輸出の依頼です。川崎の工場で集荷し、TOKYO から HAIPHONG まで 40HC×2 でお願いします。DAP Hanoi。';
  await p.evaluate(t => { const ta = document.getElementById('raText'); ta.value = t; ta.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-ra="rule"]').click(); }, RULE);
  await p.waitForTimeout(200);
  const rule = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#raBody tr.ra-row')].map(tr => [tr.dataset.k, tr.querySelector('.ra-in') ? tr.querySelector('.ra-in').value : ''])));
  ok('AI なし：貿易条件・向き・モード・コンテナ・港を拾う', rule.inco === 'DAP' && rule.dir === 'export' && rule.mode === 'fcl' && rule.pol === 'TOKYO' && rule.pod === 'HAIPHONG' && rule.cont === '40HC', rule);
  ok('AI なし：「川崎の工場」は港にしない・「DAP Hanoi」の指定地は揚げ港にしない', !('via' in rule) && rule.pod !== 'HANOI', rule);
  ok('AI なし：指定地は社内メモの候補に入る', /指定地：Hanoi/.test(await p.evaluate(() => (document.querySelector('#raBody tr[data-k="memo"] textarea') || {}).value || '')));
  await p.evaluate(() => document.querySelector('[data-ra="apply"]').click()); await p.waitForTimeout(500);
  const f1 = await p.evaluate(() => ({ inco: document.getElementById('cond-incoterms').value, dir: document.getElementById('cond-direction').value, mode: document.getElementById('cond-mode').value,
    pol: document.getElementById('z2Pol').value, pod: document.getElementById('z2Pod').value, polC: document.getElementById('z2PolCountry').value, cont: window.getContainerEntries(), memo: document.getElementById('qf-memo').value, open: !document.getElementById('raModal').hidden }));
  ok('入れる：貿易条件・向き・モード・港・国が入る', /^DAP/.test(f1.inco) && f1.dir === 'export' && f1.mode === '海上（FCL）' && f1.pol === 'TOKYO' && f1.pod === 'HAIPHONG' && f1.polC === '日本', f1);
  ok('入れる：コンテナ 40HQ×2', f1.cont.length === 1 && f1.cont[0].type === "40'HQ" && f1.cont[0].count === 2, f1.cont);
  ok('入れる：社内メモに指定地を追記・画面は閉じる', /指定地：Hanoi/.test(f1.memo) && !f1.open, f1);
  ok('入れる：コンテナの本数の欄にも出る', await p.evaluate(() => (document.querySelector('.cc-chip[data-ctype="40\'HQ"] .cc-count') || {}).value === '2'));

  // AI で読む（偽物）
  await p.evaluate(() => {
    window.__sent = null;
    window.aiOcrStatus = async () => ({ ready: true });
    window.aiOcrPost = async (b) => { window.__sent = b; return { ok: true, usage: { total: 1500, usd: 0.01 }, route: {
      incoterms: 'CIF', incotermsPlace: '', direction: 'export', mode: 'fcl', pol: 'YOKOHAMA', polCountry: 'JP', via: '', pod: 'HO CHI MINH', podCountry: 'VN', carrier: 'ONE',
      pickups: [{ place: '川崎市', country: 'JP' }, { place: '厚木市', country: 'JP' }], deliveries: [{ place: 'Bac Ninh', country: 'VN' }],
      cargo: '自動車部品', hs: '8708.99', hazmat: 'dg', containers: [{ type: '20GP', count: '1' }],
      packages: [{ pkg: 'パレット', qty: '4', l: '110', w: '110', h: '150', kgEach: '', kgTotal: '2000' }], totals: { pieces: '', kg: '', cbm: '' }, notes: ['12月上旬出荷希望'], unclear: ['配送先の住所が不明'] } }; };
    window.uiConfirm = async (o) => { window.__preview = o.content.querySelector('pre').textContent; o.content.querySelector('.ei-ai-ck').checked = true; return true; };
    const c = document.getElementById('qf-customer'); c.value = 'テスト商事'; c.dispatchEvent(new Event('input', { bubbles: true }));
    window.routeAiOpen();
  });
  await p.waitForTimeout(300);
  await p.evaluate(() => { const ta = document.getElementById('raText'); ta.value = 'テスト商事 山田様\n川崎と厚木で集荷、横浜から HCM へ 20GP×1 CIF。mail: taro@example.com TEL 03-1234-5678'; ta.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('raAi').click(); });
  await p.waitForTimeout(600);
  const sent = await p.evaluate(() => window.__sent && window.__sent.text);
  ok('AI：送る文は action=readRoute・お客様名・宛名・メール・電話を伏せる', await p.evaluate(() => window.__sent && window.__sent.action === 'readRoute') && !/テスト商事|山田|example\.com|1234-5678/.test(sent) && /<社名>/.test(sent) && /<mail>/.test(sent) && /<tel>/.test(sent), sent);
  ok('AI：送る前に伏せた文を見せる', /<mail>/.test(await p.evaluate(() => window.__preview || '')));
  const rv = await p.evaluate(() => ({ rows: [...document.querySelectorAll('#raBody tr.ra-row')].map(tr => tr.dataset.k + (tr.classList.contains('is-on') ? '+' : '-')), unclear: document.getElementById('raBody').textContent.includes('配送先の住所が不明'), btn: document.getElementById('raApply').textContent }));
  ok('AI：空の欄はチェック済み・いまの値がある欄（港・コンテナ）はチェックしない・同じ値（向き・モード）は入れない', ['carrier+', 'pickups+', 'deliveries+', 'cargo+', 'hs+', 'hazmat+', 'pack+', 'memo+', 'pol-', 'pod-', 'cont-', 'dir-', 'mode-'].every(k => rv.rows.includes(k)), rv.rows);
  ok('AI：はっきりしないことを出す', rv.unclear);
  ok('AI：いまの値があるもの（貿易条件 DAP）は、最初はチェックしない', rv.rows.includes('inco-'), rv.rows);
  // 値を直すと、その項目は入れる対象になる
  await p.evaluate(() => { const i = document.querySelector('#raBody tr[data-k="cargo"] .ra-in'); i.value = '自動車部品（エンジン）'; i.dispatchEvent(new Event('change', { bubbles: true })); });
  // 港・コンテナは自分でチェックして置き換える
  await p.evaluate(() => ['pol', 'pod', 'cont'].forEach(k => { const c = document.querySelector('#raBody tr[data-k="' + k + '"] .ra-on'); if (c && !c.checked) c.click(); }));
  await p.evaluate(() => document.getElementById('raApply').click()); await p.waitForTimeout(600);
  const f2 = await p.evaluate(() => ({ inco: document.getElementById('cond-incoterms').value, z1: document.getElementById('z1Place').value, z1c: document.getElementById('z1Country').value, more: document.getElementById('z1PlacesMore').value,
    z3: document.getElementById('z3Place').value, zs: window.getTransportState(), cargo: document.getElementById('cond-cargo').value, hs: document.getElementById('cond-hs').value, haz: document.getElementById('cond-hazmat').value,
    pol: document.getElementById('z2Pol').value, pod: document.getElementById('z2Pod').value, car: document.getElementById('z2Carrier').value, cont: window.getContainerEntries(), memo: document.getElementById('qf-memo').value,
    origin: window.getConditions().origin }));
  ok('AI 入れる：貿易条件はチェックしていないので DAP のまま', /^DAP/.test(f2.inco), f2.inco);
  ok('AI 入れる：集荷地 2 か所（出発地側を ON・2 か所目は追加の行）', f2.zs.zone1On && f2.z1 === '川崎市' && f2.z1c === '日本' && /厚木市/.test(f2.more) && /川崎市, 日本 ／ 厚木市, 日本/.test(f2.origin), f2);
  ok('AI 入れる：配送先（到着地側を ON）', f2.zs.zone3On && f2.z3 === 'Bac Ninh', f2);
  ok('AI 入れる：チェックした港・キャリア（航路が無いので入力欄へ）', f2.pol === 'YOKOHAMA' && f2.pod === 'HO CHI MINH' && f2.car === 'ONE', f2);
  ok('AI 入れる：貨物名（直した値）・HS・区分', f2.cargo === '自動車部品（エンジン）' && f2.hs === '8708.99' && /危険品/.test(f2.haz), f2);
  ok('AI 入れる：コンテナは置き換え（20GP×1 だけ）', f2.cont.length === 1 && f2.cont[0].type === "20'GP" && f2.cont[0].count === 1, f2.cont);
  ok('AI 入れる：社内メモに追記（前の追記は残る）', /12月上旬出荷希望/.test(f2.memo) && /指定地：Hanoi/.test(f2.memo), f2.memo);
  const pk = await p.evaluate(() => { const d = document.getElementById('cond-packing-data'); try { return JSON.parse(d.value); } catch (e) { return d && d.value; } });
  ok('AI 入れる：荷姿（1 個の重さは合計÷個数）', Array.isArray(pk) && pk.some(x => x.pkg === 'パレット' && +x.qty === 4 && +x.kg === 500 && +x.l === 110), pk);

  // 航路があるときは、新しい航路として追加
  await p.evaluate(() => { if (typeof window.addRouteEntry === 'function') window.addRouteEntry(); });
  await p.waitForTimeout(200);
  const n0 = await p.evaluate(() => JSON.parse(document.getElementById('z2-routes-data').value || '[]').length);
  const added = await p.evaluate(() => window.routeAiApply({ pol: 'KOBE', pod: 'SHANGHAI' }));
  const n1 = await p.evaluate(() => JSON.parse(document.getElementById('z2-routes-data').value || '[]'));
  ok('航路があるとき：新しい航路として追加する', n0 >= 1 && n1.length === n0 + 1 && n1.some(r => r.pol === 'KOBE' && r.pod === 'SHANGHAI') && added >= 2, { n0, n1, added });

  // 古いサーバー（ルートを読めない）
  await p.evaluate(() => { window.aiOcrPost = async () => ({ ok: false, error: 'bad_action', message: '使えない操作です' }); window.routeAiOpen(); });
  await p.waitForTimeout(300);
  await p.evaluate(() => { const ta = document.getElementById('raText'); ta.value = 'TOKYO → BUSAN'; ta.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('raAi').click(); });
  await p.waitForTimeout(500);
  ok('古いサーバー：入れ直しが必要と案内し、確認画面には進まない', await p.evaluate(() => /入れ直す/.test(document.body.textContent) && !document.querySelector('#raBody .ra-tbl')));
  await p.evaluate(() => window.routeAiClose());

  // 新規見積の入口
  await p.evaluate(() => { window.cloudConfirmLeaveUnsaved = async () => 'discard'; window.quoteIsDirty = () => false; if (typeof window.qpNewQuoteChoose === 'function') window.qpNewQuoteChoose(); });
  await p.waitForTimeout(800);
  const nq = await p.evaluate(() => typeof window.qpNewQuoteChoose !== 'function' ? 'none' : !!document.querySelector('#nqOverlay [data-nq="fromtext"]'));
  ok('新規見積の入口に「依頼の文から作成」', nq === true, nq);
  if (nq === true) {
    await p.evaluate(() => document.querySelector('#nqOverlay [data-nq="fromtext"]').click()); await p.waitForTimeout(800);
    ok('「依頼の文から作成」：新しい見積を開いて読み取りの画面を出す', await p.evaluate(() => !document.getElementById('raModal').hidden && document.getElementById('cond-cargo').value === ''));
    await p.evaluate(() => window.routeAiClose());
  }
  ok('Esc でも閉じられる', await (async () => { await p.evaluate(() => window.routeAiOpen()); await p.waitForTimeout(150); await p.keyboard.press('Escape'); await p.waitForTimeout(150); return p.evaluate(() => document.getElementById('raModal').hidden); })());
  ok('エラーなし', errs.length === 0, errs);
  console.log(out.join('\n'));
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - fail}/${out.length} PASS`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
