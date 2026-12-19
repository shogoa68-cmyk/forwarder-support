// 📚 サイバーポート帳票の「すべての項目」（js/cp-all-fields.js）：船積依頼書（UL040）と輸入指図書（UL270）
//   よく使う欄 → 畳んだ全項目・探す・入力した項目だけ・☆固定・チームの件数・コンテナ（VGM・搬出／返却）・保存（doc.cp）
//   node scripts/design-tests/cp-all-fields-test.js     （THEME=classic で現行・W=390 でスマホ幅）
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
  const W = Number(process.env.W) || 1400;
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript((classic) => { try { if (classic) localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: false, doc: false })); localStorage.removeItem('cpFieldPins_v1'); } catch (e) {} }, process.env.THEME === 'classic');
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  await p.evaluate(() => { window.__saved = []; });

  ok('部品が読み込まれている', await p.evaluate(() => !!window.CpAll && typeof window.CpAll.countUsage === 'function'));
  ok('チームの件数を数える（同じ帳票の同じ欄は 1 回）', await p.evaluate(() => {
    const u = window.CpAll.countUsage([{ cp: { 'a.b': 'x', 'n[0].c': '1', 'n[1].c': '2' } }, { cp: { 'a.b': 'y', 'z': ' ' } }]);
    return u['a.b'] === 2 && u['n[].c'] === 1 && !u.z;
  }));

  // ---------- 船積依頼書 ----------
  const SI = { shipper: { name: 'ABC', address: '' }, consignee: { name: 'XYZ', address: '' }, notify: { name: '', address: '' }, vessel: 'ONE APUS', voyage: '012E', bookingNo: 'BK1',
    goods: [{ description: 'PARTS', packages: '1', packageType: 'CS', grossKg: '10', cbm: '1' }], containers: [{ no: 'CSQU3054383', seal: 'S1', size: '40HC' }], total: {},
    cp: { 'cargoTransfer.cyCutAt': '2026-12-20T12:00' } };
  await p.evaluate((d) => window.sdaOpen({ title: 'SI 試験', doc: { si: d, at: '2026-12-18T10:00:00Z' }, usage: { 'invoice.orderNo': 3, 'contract.paymentMethod': 1 },
    onSave: async (doc, ty) => { window.__saved.push({ doc, ty }); return true; } }), SI);
  await p.waitForFunction(() => !!document.querySelector('#cpaAll'), null, { timeout: 8000 }).catch(() => {});
  ok('一覧（data/cp-fields.js）を読み込んで「📚 すべての項目」が出る', await p.evaluate(() => !!window.CP_FIELDS && !!document.querySelector('#cpaAll')));
  ok('よく使う項目（CY カット・インコタームズ）が出る', await p.evaluate(() => !!document.querySelector('[data-cp="cargoTransfer.cyCutAt"]') && !!document.querySelector('[data-cp="contract.incoterms"]')));
  ok('保存済みの値が欄に入る（日時）', await p.evaluate(() => document.querySelector('[data-cp="cargoTransfer.cyCutAt"]').value === '2026-12-20T12:00'));
  ok('コンテナの表に VGM の列', await p.evaluate(() => /VGM/.test(document.querySelectorAll('.sda-tbl')[1].querySelector('thead').textContent) &&
    !!document.querySelector('[data-cp="containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[0].containerVerifiedGrossMass.verifiedGrossMass.weight"]')));
  ok('チームで 2 件以上の欄は「⭐ よく使う」に出る（1 件は出ない）', await p.evaluate(() => {
    const sec = Array.from(document.querySelectorAll('.cpa-sec')).find(s => /チームでよく使う/.test(s.textContent));
    return !!sec && !!sec.querySelector('[data-cp="invoice.orderNo"]') && /チーム 3 件/.test(sec.textContent) && !sec.querySelector('[data-cp="contract.paymentMethod"]');
  }));
  ok('全項目の件数を出す', await p.evaluate(() => /全 \d{3} 欄/.test(document.getElementById('cpaCount').textContent)));
  ok('まとまりは畳んで始まる', await p.evaluate(() => { const g = document.querySelectorAll('details.cpa-grp'); return g.length > 10 && Array.from(g).every(d => !d.open); }));

  // 開く → 中身を描く
  await p.evaluate(() => { const s = document.querySelector('details.cpa-grp[data-cpa-g="dangerousGoods"] > summary') || document.querySelector('details.cpa-grp > summary'); s.click(); });
  await p.waitForTimeout(300);
  ok('まとまりを開くと欄が出る', await p.evaluate(() => { const d = document.querySelector('details.cpa-grp[open]'); return !!d && d.querySelectorAll('[data-cp]').length > 3; }));
  ok('基本の欄と重なる項目は入れられない（上の基本の欄で）', await p.evaluate(() => {
    const d = document.querySelector('details.cpa-grp[data-cpa-g="shipper"] > summary'); if (d) d.click();
    const el = document.querySelector('#cpaAll [data-cp="shipper.companyName"]'); return !!el && el.disabled;
  }));

  // 探す
  await p.fill('.cpa-q', 'インボイス'); await p.waitForTimeout(400);
  ok('探すと当てはまる欄だけ出る', await p.evaluate(() => { const els = document.querySelectorAll('#cpaBody [data-cp]'); return els.length > 0 && Array.from(els).every(e => /invoice|インボイス/i.test(e.dataset.cp + e.closest('label').textContent)); }));
  const target = await p.evaluate(() => document.querySelector('#cpaBody [data-cp^="invoice."]:not([disabled])')?.dataset.cp);
  if (target) { await p.fill(`#cpaBody [data-cp="${target}"]`, 'INV-001'); await p.waitForTimeout(200); }
  ok('入れた値が doc.cp に入る', await p.evaluate((t) => window.sdaState().doc.cp[t] === 'INV-001' || /date/i.test(t), target), target);
  ok('入力中も焦点が残る', await p.evaluate(() => !!document.activeElement && !!document.activeElement.dataset.cp));
  await p.fill('.cpa-q', ''); await p.waitForTimeout(200);
  await p.check('.cpa-only-ck'); await p.waitForTimeout(300);
  ok('「入力した項目だけ」で入れた欄が並ぶ', await p.evaluate(() => { const els = document.querySelectorAll('#cpaBody [data-cp]'); return els.length >= 2 && Array.from(els).every(e => e.value); }));
  await p.uncheck('.cpa-only-ck'); await p.waitForTimeout(200);

  // ☆ 固定
  await p.fill('.cpa-q', 'SCAC'); await p.waitForTimeout(300);
  await p.fill('.cpa-q', '船荷証券 発行'); await p.waitForTimeout(300);
  const pinPat = await p.evaluate(() => { const b = document.querySelector('#cpaBody [data-cpa-pin]'); if (!b) return null; b.click(); return b.dataset.cpaPin; });
  await p.waitForTimeout(300);
  ok('☆ で固定すると端末に残り「よく使う」に出る', !!pinPat && await p.evaluate((pt) => {
    const o = JSON.parse(localStorage.getItem('cpFieldPins_v1') || '{}');
    const sec = Array.from(document.querySelectorAll('.cpa-sec')).find(s => /チームでよく使う/.test(s.textContent));
    return (o.si || []).includes(pt) && !!sec && !!sec.querySelector('[data-cpa-pin="' + pt + '"].is-on');
  }, pinPat), pinPat);

  // VGM を入れて保存
  const vgm = '[data-cp="containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[0].containerVerifiedGrossMass.verifiedGrossMass.weight"]';
  await p.fill(vgm, '12345'); await p.waitForTimeout(150);
  await p.click('[data-sda="save"]'); await p.waitForTimeout(600);
  const s1 = await p.evaluate(() => window.__saved[0]);
  ok('保存で cp（VGM・インボイス・CY カット）が渡る（type si）', s1 && s1.ty === 'si' && s1.doc.cp['cargoTransfer.cyCutAt'] === '2026-12-20T12:00' &&
    s1.doc.cp['containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[0].containerVerifiedGrossMass.verifiedGrossMass.weight'] === '12345', s1 && s1.doc.cp);
  ok('SI の基本の内容も残る', s1 && s1.doc.vessel === 'ONE APUS' && s1.doc.containers.length === 1);

  // ---------- 輸入指図書 ----------
  await p.evaluate(() => window.sdaOpen({ type: 'ii', title: '輸入 試験', doc: null, onSave: async (doc, ty) => { window.__saved.push({ doc, ty }); return true; } }));
  await p.waitForFunction(() => !!document.querySelector('#cpaAll'), null, { timeout: 8000 }).catch(() => {});
  ok('輸入指図書は書類を選ばず、入れる画面から開く', await p.evaluate(() => window.sdaState().step === 'review' && !!document.querySelector('.sda-review.is-one') && !document.querySelector('.sda-src')));
  ok('見出し・段が輸入指図書', await p.evaluate(() => /輸入指図書/.test(document.getElementById('sdaModal').textContent) && /入れる・確かめる/.test(document.getElementById('sdaSteps').textContent)));
  ok('よく使う 4 つのまとまり（会社・本船・貨物・D/O）', await p.evaluate(() => ['関係する会社', '本船・港', '貨物', 'D/O・通関'].every(h => Array.from(document.querySelectorAll('.cpa-sec h4')).some(x => x.textContent.indexOf(h) === 0))));
  await p.fill('[data-cp="billOfLadingDetail.blNo"]', 'ONEYTYO123');
  await p.fill('[data-cp="vessel.vesselName"]', 'ONE APUS');
  await p.fill('[data-cp="containerWithAllDetailsAll.containerWithAllDetails[0].container.containerNo"]', 'CSQU3054383');
  await p.fill('[data-cp="loadedContainerPickups[0].dueAt"]', '2026-12-25T17:00'); await p.waitForTimeout(150);
  await p.fill('[data-cp="emptyContainerReturns[0].detentionFreeTime"]', '7'); await p.waitForTimeout(150);
  ok('搬出・返却の行にも同じコンテナ番号が入る', await p.evaluate(() => { const c = window.sdaState().doc.cp; return c['loadedContainerPickups[0].containerNo'] === 'CSQU3054383' && c['emptyContainerReturns[0].containerNo'] === 'CSQU3054383'; }));
  await p.click('[data-cpa-add="containerWithAllDetailsAll.containerWithAllDetails"]'); await p.waitForTimeout(250);
  ok('コンテナの行を足せる', await p.evaluate(() => !!document.querySelector('[data-cp="containerWithAllDetailsAll.containerWithAllDetails[1].container.containerNo"]')));
  ok('足したあとも入れた値が残る', await p.evaluate(() => document.querySelector('[data-cp="billOfLadingDetail.blNo"]').value === 'ONEYTYO123'));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.click('[data-sda="save"]'); await p.waitForTimeout(600);
  const s2 = await p.evaluate(() => window.__saved[1]);
  ok('保存で type ii・cp が渡る', s2 && s2.ty === 'ii' && s2.doc.cp['billOfLadingDetail.blNo'] === 'ONEYTYO123' && s2.doc.cp['emptyContainerReturns[0].detentionFreeTime'] === '7', s2);
  ok('保存すると閉じる', await p.evaluate(() => document.getElementById('sdaModal').hidden));
  // 保存済みを開く
  await p.evaluate((d) => window.sdaOpen({ type: 'ii', doc: { ii: d, iiAt: '2026-12-19T01:00:00Z', si: { vessel: 'X' } }, onSave: async () => true }), s2.doc);
  await p.waitForFunction(() => !!document.querySelector('#cpaAll'), null, { timeout: 8000 }).catch(() => {});
  ok('保存済みの輸入指図書を開ける（値・保存日時）', await p.evaluate(() => document.querySelector('[data-cp="billOfLadingDetail.blNo"]').value === 'ONEYTYO123' && /保存済み/.test(document.querySelector('.sda-form-h').textContent)));
  if (W <= 600) ok('スマホ幅でも横にはみ出さない', await p.evaluate(() => document.getElementById('sdaModal').scrollWidth <= window.innerWidth + 1));
  await p.evaluate(() => window.sdaClose(true));

  // 進行管理の入口（ソース）
  const ops = fs.readFileSync(path.join(root, 'フォワーダー支援/js/quote/ops-progress.js'), 'utf8');
  ok('進行管理に輸入指図書の入口・書き込み', /data-oid="iiread"/.test(ops) && /ImportInstructions/.test(ops) && /shipDocUsage/.test(ops));

  ok('ページのエラーなし', errs.length === 0, errs);
  await b.close(); srv.close();
  console.log(out.join('\n'));
  const ng = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`\n${ng ? '❌' : '✅'} ${out.length - ng} PASS / ${ng} FAIL`);
  process.exit(ng ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
