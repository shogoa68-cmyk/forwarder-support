// 📨 見積の段階のメールから見積の空いている欄へ自動で入れる（js/quote/mail-quote-fill.js）：
//   お客様・自社のメールだけ入れる・空いている欄だけ・料金は入れず［📥 見積に取り込む］の案内・元に戻す・記録の保存・閲覧中は入れない。
//   架空データ・外部接続なし（Supabase は偽物）。node scripts/design-tests/mail-quote-fill-test.js   （W=390 でスマホ幅）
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
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=v2`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const W = +(process.env.W || 1400);
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); p.setDefaultTimeout(10000);
  const out = []; const ok = (n, c, d) => { const l = (c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)); out.push(l); console.error(l); };
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(1000);
  await p.evaluate(async () => { if (typeof window.lazyAll === 'function') await window.lazyAll(); });

  // 偽物：開いている見積の id・Supabase の ops_chat・差出人の判定
  await p.evaluate(() => {
    const q1 = { incoterms: 'FOB', incotermsPlace: '', direction: 'export', mode: 'fcl', pol: 'TOKYO', polCountry: 'JP', via: '', pod: 'HAIPHONG', podCountry: 'VN', carrier: '',
      pickups: [], deliveries: [], cargo: '自動車部品', hs: '', hazmat: 'none', containers: [{ type: '40HC', count: '2' }],
      packages: [{ pkg: 'パレット', qty: '10', l: '110', w: '110', h: '150', kgEach: '', kgTotal: '5000' }], totals: { pieces: '10', kg: '5000', cbm: '18.15' },
      requests: [{ text: '12/25 までに見積を回答する', kind: 'due', due: '2099-12-25' }] };
    const qSv = { incoterms: 'CIF', direction: 'import', mode: 'lcl', pol: 'SHANGHAI', pod: 'OSAKA', cargo: 'ちがう品名', hs: '1234.56', containers: [], packages: [], pickups: [], deliveries: [], totals: {}, requests: [] };
    window.__rows = [
      { id: 'm1', target: 'q:P1', kind: 'mail', body: 'FOB Tokyo、Haiphong 向け 40HQ 2本でお見積をお願いします。', created_at: '2026-12-19T01:00:00Z', mail: { from: 'buyer@cust.jp', name: 'お客様の田中', subject: '見積依頼' }, ai: { v: 1, kind: 'quote', sum: '見積依頼', price: false, q: q1, dls: [], steps: [] } },
      { id: 'm2', target: 'q:P1', kind: 'mail', body: 'CIF の運賃は USD 300 です。', created_at: '2026-12-19T02:00:00Z', mail: { from: 'sales@subcon.jp', name: '業者', subject: 'RE: 見積依頼' }, ai: { v: 1, kind: 'quote', sum: '料金の回答', price: true, q: qSv, dls: [], steps: [] } },
      { id: 'm3', target: 'q:P1', kind: 'mail', body: 'HS 9999.99', created_at: '2026-12-19T03:00:00Z', mail: { from: 'who@free.com', name: '？', subject: 'x' }, ai: { v: 1, kind: 'quote', sum: '？', price: false, q: { hs: '9999.99' }, dls: [], steps: [] } },
    ];
    window.__queries = [];
    const chain = (rows) => { const c = { _f: {}, select() { return c; }, eq(k, v) { c._f[k] = v; return c; }, order() { return c; }, limit() { window.__queries.push(Object.assign({}, c._f)); return Promise.resolve({ data: rows.filter(r => r.target === c._f.target && r.kind === c._f.kind), error: null }); } }; return c; };
    window.cloudGetClient = () => ({ from: (t) => chain(t === 'ops_chat' ? window.__rows : []) });
    window.cloudLoadedId = () => 'P1';
    window.cloudIsLockedByOther = () => null;
    window.__view = false; window.quoteIsViewMode = () => window.__view;
    const WHO = { 'buyer@cust.jp': { role: 'contact', field: 'customer', company: 'お客様A', auto: true }, 'sales@subcon.jp': { role: 'contact', field: 'sv', company: '業者B', auto: true }, 'who@free.com': { role: '', field: '', auto: false } };
    window.OpsSender = Object.assign({}, window.OpsSender || {}, { whoIn: (ml) => Object.assign({ warn: [] }, WHO[ml.from] || { auto: false }) });
    window.__eiText = null; window.eiOpenWithText = (t, o) => { window.__eiText = { t, o }; };
    // 人が先に入れていた値（上書きしないことを確かめる）
    const cargo = document.getElementById('cond-cargo'); cargo.value = '人が入れた品名'; cargo.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('qf-mail-fill').value = '';
  });

  // 閲覧中は入れない
  await p.evaluate(async () => { window.__view = true; await window.mqfCheck(true); await window.mqfCheck(true); });
  ok('閲覧中は入れない（料金の案内だけ出る）', await p.evaluate(() => !/^FOB/.test(document.getElementById('cond-incoterms').value) && !window.mqfState().last && window.mqfState().price.join() === 'm2'), await p.evaluate(() => window.mqfState()));
  ok('開いている見積の、届いたメールだけを読む', await p.evaluate(() => window.__queries.length > 0 && window.__queries.every(q => q.target === 'q:P1' && q.kind === 'mail')), await p.evaluate(() => window.__queries));

  // 編集できるようになったら入れる
  await p.evaluate(async () => { window.__view = false; await window.mqfCheck(true); });
  await p.waitForTimeout(400);
  const f = await p.evaluate(() => ({ inco: document.getElementById('cond-incoterms').value, dir: document.getElementById('cond-direction').value, mode: document.getElementById('cond-mode').value,
    pol: document.getElementById('z2Pol').value, pod: document.getElementById('z2Pod').value, cargo: document.getElementById('cond-cargo').value, hs: document.getElementById('cond-hs').value,
    cont: window.getContainerEntries(), m: window.getCargoMetrics(), reqs: typeof window.crqList === 'function' ? window.crqList().map(x => x.t) : null, st: window.mqfState() }));
  ok('お客様のメール：貿易条件・向き・モード・港・コンテナを入れる', /^FOB/.test(f.inco) && f.dir === 'export' && f.mode === '海上（FCL）' && f.pol === 'TOKYO' && f.pod === 'HAIPHONG' && f.cont.length === 1 && f.cont[0].count === 2, f);
  ok('サイズ：荷姿の表に入る（1 個の重さは合計÷個数）', f.m.packingCount === 1 && Math.round(f.m.kg) === 5000 && Math.abs(f.m.cbm - 18.15) < 0.01, f.m);
  ok('人が入れた品名は上書きしない', f.cargo === '人が入れた品名', f.cargo);
  if (process.env.SHOT) { await p.evaluate(() => { const s = document.querySelector('#e2Steps [data-e2s="2"]'); if (s) s.click(); }); await p.waitForTimeout(400); await p.screenshot({ path: process.env.SHOT }); }
  ok('サブコンのメールの条件（CIF・HS など）は入れない', f.hs === '' && !/^CIF/.test(f.inco), f);
  ok('送信元を確かめられないメールは入れない', f.hs !== '9999.99', f.hs);
  ok('依頼されていることにも入る', !f.reqs || f.reqs.some(t => /12\/25 までに見積を回答する/.test(t)), f.reqs);
  ok('記録：入れたのはお客様の m1 だけ（ほかは読み直すたびに確かめる）', f.st.rec.done.includes('m1') && !f.st.rec.done.includes('m2') && !f.st.rec.done.includes('m3') && f.st.last && f.st.last.mids.join() === 'm1', f.st.rec);
  ok('記録は隠し項目 #qf-mail-fill（案件と一緒に保存）', await p.evaluate(() => /"m1"/.test(document.getElementById('qf-mail-fill').value) && 'qf-mail-fill' in (window.gatherAllData().fields || {})));
  ok('知らせ：「メールから N 項目を入れました」と［元に戻す］', await p.evaluate(() => { const b = document.getElementById('mqfBar'); return !!b && !b.hidden && /メールから/.test(b.textContent) && !!b.querySelector('[data-mqf="undo"]') && b.getClientRects().length > 0; }));
  ok('料金の回答：［📥 見積に取り込む］の案内（料金は入れない）', await p.evaluate(() => !!document.querySelector('#mqfBar .is-price [data-mqf="imp"][data-id="m2"]')));
  ok('状態：m1＝入れた・m2・m3 は入れない', await p.evaluate(() => [window.mqfStatus('q:P1', 'm1'), window.mqfStatus('q:P1', 'm2'), window.mqfStatus('q:P1', 'm3')].join()) === 'done,skip,hold', await p.evaluate(() => [window.mqfStatus('q:P1', 'm1'), window.mqfStatus('q:P1', 'm2'), window.mqfStatus('q:P1', 'm3')]));
  ok('チャットの見出しの文：読んだ条件を短く', await p.evaluate(() => /FOB/.test(window.mqfText(window.__rows[0].ai.q)) && /40HC×2/.test(window.mqfText(window.__rows[0].ai.q)) && /5000kg/.test(window.mqfText(window.__rows[0].ai.q))));
  // もう一度確かめても、同じメールは入れ直さない
  await p.evaluate(async () => { await window.mqfCheck(true); });
  ok('同じメールは 2 回入れない（荷姿が増えない）', await p.evaluate(() => window.getCargoMetrics().packingCount === 1));

  // 料金の回答を取り込む
  await p.evaluate(() => document.querySelector('#mqfBar [data-mqf="imp"][data-id="m2"]').click()); await p.waitForTimeout(200);
  const ei = await p.evaluate(() => ({ ei: window.__eiText, seen: window.mqfState().rec.seen, price: window.mqfState().price }));
  ok('［📥 見積に取り込む］：いつものメール取込を本文入りで開く（サブコン名つき）・案内は消える', ei.ei && /USD 300/.test(ei.ei.t) && ei.ei.o.sv === '業者B' && ei.seen.includes('m2') && !ei.price.length, ei);

  // 元に戻す
  await p.evaluate(() => document.querySelector('#mqfBar [data-mqf="undo"]').click()); await p.waitForTimeout(500);
  const u = await p.evaluate(() => ({ inco: document.getElementById('cond-incoterms').value, pol: document.getElementById('z2Pol').value, cont: window.getContainerEntries(), pk: window.getCargoMetrics().packingCount, cargo: document.getElementById('cond-cargo').value, rec: window.mqfState().rec, bar: document.getElementById('mqfBar').hidden }));
  ok('元に戻す：入れる前に戻る（人の品名は残る）', !/^FOB/.test(u.inco) && u.pol === '' && u.pk === 0 && u.cargo === '人が入れた品名' && u.bar, u);
  ok('元に戻す：そのメールはもう自動では入れない（記録は残る）', u.rec.undo.includes('m1') && u.rec.done.includes('m1') && u.rec.seen.includes('m2'), u.rec);
  await p.evaluate(async () => { await window.mqfCheck(true); });
  ok('元に戻したあと、確かめ直しても入れ直さない', await p.evaluate(() => !/^FOB/.test(document.getElementById('cond-incoterms').value) && window.mqfStatus('q:P1', 'm1') === 'undo'));

  // 入れたあとに人がほかの欄を直したら［元に戻す］は出さない
  await p.evaluate(async () => {
    window.__rows.push({ id: 'm4', target: 'q:P1', kind: 'mail', body: 'HS は 8708.99 です。', created_at: '2026-12-19T04:00:00Z', mail: { from: 'buyer@cust.jp', name: 'お客様の田中', subject: 'HS' }, ai: { v: 1, kind: 'quote', sum: 'HS', price: false, q: { hs: '8708.99', containers: [], packages: [], pickups: [], deliveries: [], totals: {}, requests: [] }, dls: [], steps: [] } });
    await window.mqfCheck(true);
  });
  ok('新しいメールの分だけ入れる（HS）', await p.evaluate(() => document.getElementById('cond-hs').value === '8708.99' && window.mqfState().last.mids.join() === 'm4'));
  // 🔧 意地悪チェック（2026-12）：入れたあとにボタンで変えた所（ステータス）があれば、［元に戻す］で巻き戻さない
  const st0 = await p.evaluate(() => document.getElementById('qf-status').value);
  await p.evaluate(() => setQuoteStatus(document.getElementById('qf-status').value === '提示済み' ? '情報待ち' : '提示済み')); await p.waitForTimeout(300);
  const st1 = await p.evaluate(() => document.getElementById('qf-status').value);
  await p.evaluate(() => { const b = document.querySelector('#mqfBar [data-mqf="undo"]'); if (b) b.click(); }); await p.waitForTimeout(400);
  const ub = await p.evaluate(() => ({ st: document.getElementById('qf-status').value, hs: document.getElementById('cond-hs').value, undoBtn: !!document.querySelector('#mqfBar [data-mqf="undo"]'), txt: document.getElementById('mqfBar').textContent }));
  ok('ボタンで変えたあとの［元に戻す］はステータスを巻き戻さず、使えない案内（Ctrl+Z）に変わる', st1 !== st0 && ub.st === st1 && ub.hs === '8708.99' && !ub.undoBtn && /Ctrl\+Z/.test(ub.txt), { st0, st1, ub });
  await p.evaluate(() => { const s = document.querySelector('#e2Steps [data-e2s="2"]'); if (s) s.click(); }); await p.waitForTimeout(300);
  const vis = await p.evaluate(() => { const el = [...document.querySelectorAll('#tab-quote-make input[type="text"][id]:not([readonly]):not([disabled])')].find(x => x.getClientRects().length && !x.closest('#mqfBar')); return el ? el.id : ''; });
  await p.fill('#' + vis, '人が直した'); await p.waitForTimeout(200);
  ok('人がほかの欄を直したら［元に戻す］は出さない（Ctrl+Z の案内）', await p.evaluate(() => !document.querySelector('#mqfBar [data-mqf="undo"]') && /Ctrl\+Z/.test(document.getElementById('mqfBar').textContent)));

  // スマホ幅：画面の中に収まる
  if (W <= 600) ok('スマホ：知らせが画面の幅に収まる', await p.evaluate(() => { const r = document.getElementById('mqfBar').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }));

  ok('画面のエラーなし', !errs.length, errs);
  await b.close(); srv.close();
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log((fail ? '❌ ' : '✅ ') + 'mail-quote-fill：' + (out.length - fail) + ' 件 OK / ' + fail + ' 件 NG');
  process.exit(fail ? 1 : 0);
})();
