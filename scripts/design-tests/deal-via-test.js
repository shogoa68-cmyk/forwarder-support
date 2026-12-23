// 取引のかたち（この見積だけ）［🤝 業務委託｜↳ 同業者経由｜🏭 直接］＋💬 直接の打診あり（js/quote/deal-via.js）と、見積カードの出し方（cloud.js）
//   node scripts/design-tests/deal-via-test.js   （THEME=1 で Industry・W=390 でスマホ幅・SHOT=<png の頭> で写真）
// お客様マスターは偽物（window.mdGet などを差し替え）。実サーバーには接続しない。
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
  const W = +(process.env.W || 1400);
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP', deviceScaleFactor: process.env.SHOT ? 2 : 1 });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  const out = [];
  const ok = (n, c, x) => { const l = (c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(x)); out.push(l); console.log(l); };
  const wait = ms => p.waitForTimeout(ms || 400);

  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await wait(800);
  await p.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;}' });
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await wait(1000);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await wait(500);
  await p.evaluate(() => { if (window.editorV2Go) { window.editorV2Go(1, true); window.sbRefresh && window.sbRefresh(); } }); await wait(300);
  // 偽のお客様マスター
  await p.evaluate(() => {
    const M = {
      '山田商事': { field: 'customer', value: '山田商事', details: { dealType: '荷主（直接）', via: 'ABCフォワーディング', contractType: '業務委託' } },
      '川口物産': { field: 'customer', value: '川口物産', details: { dealType: '荷主（直接）', via: 'XYZロジ' } },
      '直販工業': { field: 'customer', value: '直販工業', details: { dealType: '荷主（直接）' } },
      'ABCフォワーディング': { field: 'customer', value: 'ABCフォワーディング', details: { dealType: '同業者（フォワーダー・代理店）' } },
      'XYZロジ': { field: 'customer', value: 'XYZロジ', details: { dealType: '同業者（フォワーダー・代理店）' } },
    };
    const get = (f, v) => f === 'customer' ? (M[String(v || '').trim()] || null) : null;
    window.mdGet = get; window.mdGetCanon = get;
    window.mdGetAll = f => f === 'customer' ? Object.values(M) : [];
  });
  const st = () => p.evaluate(() => {
    const bar = document.getElementById('qfViaBar');
    const on = bar && bar.querySelector('[data-k].is-on');
    return { open: !!(bar && bar.classList.contains('is-open')), vis: !!(bar && bar.offsetParent), k: on ? on.dataset.k : '', name: document.getElementById('qfViaName').value,
      offer: document.getElementById('qfViaOffer').checked, note: document.getElementById('qfViaNote').textContent, h: document.getElementById('qf-via').value,
      inCust: !!(bar && bar.closest('.ci-cell-cust')) };
  });
  const setCust = async v => { await p.fill('#qf-customer', v); await p.press('#qf-customer', 'Tab'); await wait(300); };

  // 1) 経由の無いお客様：欄は閉じていて「＋ 経由する同業者」だけ
  await setCust('直販工業');
  let s = await st();
  ok('お客様名称の欄の下に「取引のかたち」の欄がある', s.inCust, s);
  ok('経由の無いお客様は閉じていて、隠し項目は空', !s.open && s.h === '', s);

  // 2) マスターで業務委託の同業者を経由するお客様 → 業務委託で始まる
  await setCust('山田商事');
  s = await st();
  ok('マスターが業務委託なら［🤝 業務委託］で始まり、同業者の名前が入る', s.open && s.vis && s.k === 'itaku' && s.name === 'ABCフォワーディング', s);
  ok('隠し項目にマスターからの値（auto）が入る', JSON.parse(s.h || '{}').k === 'itaku' && JSON.parse(s.h).auto === 1, s.h);
  ok('「お客様マスターから入れました」と出る', /マスター/.test(s.note), s);

  // 3) 通常の経由のお客様 → 同業者経由
  await setCust('川口物産');
  s = await st();
  ok('契約形態が無い経由のお客様は［↳ 同業者経由］・名前が入れ替わる', s.k === 'via' && s.name === 'XYZロジ', s);

  // 4) この見積だけ業務委託にする（スポット）
  await p.click('#qfViaBar [data-k="itaku"]'); await wait(200);
  s = await st();
  ok('押すとこの見積だけ業務委託になり、auto が外れる', s.k === 'itaku' && JSON.parse(s.h).k === 'itaku' && !JSON.parse(s.h).auto && JSON.parse(s.h).v === 'XYZロジ', s.h);

  // 5) 直接の打診あり
  await p.click('#qfViaOffer'); await wait(200);
  s = await st();
  ok('［💬 直接の打診あり］で o=1', JSON.parse(s.h).o === 1 && s.offer, s.h);

  // 6) 直接にする → 打診は外れ、元の経由先は残る
  await p.click('#qfViaBar [data-k="direct"]'); await wait(200);
  s = await st();
  ok('［🏭 直接］で k=direct・元の経由先が残る・打診ありは外れる', JSON.parse(s.h).k === 'direct' && JSON.parse(s.h).v === 'XYZロジ' && !JSON.parse(s.h).o && !s.offer, s.h);
  ok('直接のときは名前の欄が「元の経由先」になる', await p.evaluate(() => document.querySelector('.qf-via-name > span').textContent) === '元の経由先');
  ok('業務委託から直接にすると、契約の確認の案内が出る', await p.evaluate(() => /契約の取り決め/.test(document.body.innerText)));

  // 7) 人が決めた値は、お客様を変えても上書きしない
  await setCust('山田商事');
  s = await st();
  ok('人が決めたあとにお客様を変えても、この見積の値はそのまま', JSON.parse(s.h).k === 'direct', s.h);

  // 8) 保存データに入り、開き直すと戻る
  const saved = await p.evaluate(() => window.gatherAllData ? window.gatherAllData() : null);
  ok('保存データ（fields）に qf-via が入る', saved && saved.fields && JSON.parse(saved.fields['qf-via'] || '{}').k === 'direct', saved && saved.fields && saved.fields['qf-via']);
  await p.evaluate(d => { const c = JSON.parse(JSON.stringify(d)); c.fields['qf-via'] = ''; window._applyQuoteData(c); }, saved); await wait(900);
  s = await st();
  ok('空の見積（今までの見積）を開くと、マスターどおり（業務委託）を見せ、隠し項目は空のまま', s.k === 'itaku' && s.h === '' && /マスターのとおり/.test(s.note), s);
  await p.evaluate(d => window._applyQuoteData(d), saved); await wait(900);
  s = await st();
  ok('保存した見積を開くと［🏭 直接］に戻る', s.k === 'direct' && s.name === 'XYZロジ', s);

  // 9) カードの出し方
  const card = await p.evaluate(() => {
    const L = i => window.quoteViaLineHtml(window.quoteViaOf({ 'qf-via': i }, '川口物産'));
    return {
      old: L(''),
      itaku: L(JSON.stringify({ k: 'itaku', v: 'XYZロジ' })),
      via: L(JSON.stringify({ k: 'via', v: 'XYZロジ', o: 1 })),
      direct: L(JSON.stringify({ k: 'direct', v: 'XYZロジ' })),
      none: window.quoteViaOf({ 'qf-via': '' }, '直販工業'),
      chip: window.quoteCustomerDealChip('川口物産', JSON.stringify({ k: 'via', v: 'XYZロジ', o: 1 })),
      chipOld: window.quoteCustomerDealChip('川口物産'),
    };
  });
  ok('今までの見積（空）は今までどおり「↳ 経由：XYZロジ」', /↳ 経由：XYZロジ/.test(card.old) && !/is-itaku|直接/.test(card.old), card.old);
  ok('業務委託は「↳ 業務委託：XYZロジ」', /↳ 業務委託：XYZロジ/.test(card.itaku), card.itaku);
  ok('打診ありは「💬 直接の打診あり」の札', /💬 直接の打診あり/.test(card.via), card.via);
  ok('直接は「🏭 直接 ・元 XYZロジ経由」', /🏭 直接/.test(card.direct) && /元 XYZロジ経由/.test(card.direct), card.direct);
  ok('経由の無いお客様は何も出さない', card.none === null, card.none);
  ok('一覧の札にも 💬 が付き、title に打診あり', /cloud-via-offer/.test(card.chip) && /直接の打診あり/.test(card.chip) && !/cloud-via-offer/.test(card.chipOld), card.chip);

  if (process.env.SHOT) {
    await p.evaluate(() => { document.querySelectorAll('[class*="toast"]').forEach(e => e.remove()); document.getElementById('qfViaBar').scrollIntoView({ block: 'center' }); });
    await p.click('#qfViaBar [data-k="itaku"]'); await p.click('#qfViaOffer'); await wait(300);
    await p.evaluate(() => document.querySelectorAll('[class*="toast"]').forEach(e => e.remove()));
    const el = await p.$('.ci-cell-cust');
    await el.screenshot({ path: process.env.SHOT + '-input.png' });
    await p.click('#qfViaBar [data-k="direct"]'); await wait(300);
    await p.evaluate(() => document.querySelectorAll('[class*="toast"]').forEach(e => e.remove()));
    await el.screenshot({ path: process.env.SHOT + '-direct.png' });
  }
  ok('JS エラーなし', !errs.length, errs);
  await b.close(); srv.close();
  const fails = out.filter(l => l.startsWith('FAIL')).length; console.log('\nFAIL=' + fails); process.exit(fails ? 1 : 0);
})();
