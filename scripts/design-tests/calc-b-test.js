// 計算タブ 案B（Design 52）：① 貨物 1 回 → ② CW・RT・CBM を同時に／③ 積んでみる／お金の答えの箱／中央寄せ。
//   node scripts/design-tests/calc-b-test.js          （Industry・1440px）
//   THEME=classic node scripts/design-tests/calc-b-test.js
//   W=390 node scripts/design-tests/calc-b-test.js     （スマホ幅）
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
  const W = parseInt(process.env.W || '1440', 10), phone = W <= 600;
  const q = process.env.THEME === 'classic' ? '?theme=classic' : '';
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html${q}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fail = 0;
  const ok = (n, c, d) => { if (!c) fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  await p.evaluate(() => { localStorage.removeItem('calcB.primary_v1'); switchCategory('calc', document.querySelector('.cat-btn[aria-controls="tab-calc"]')); });
  await p.waitForTimeout(500);

  // 0) 組み立て・今のカードは隠す・小タブは出さない
  const s0 = await p.evaluate(() => ({
    root: !!document.getElementById('cbRoot'),
    cardsHidden: [...document.querySelectorAll('#tab-calc > .card')].every(c => getComputedStyle(c).display === 'none'),
    sub: getComputedStyle(document.getElementById('sub-calc')).display,
    seg: [...document.querySelectorAll('#cbRoot [data-cb-seg]')].map(b => b.textContent + (b.classList.contains('is-on') ? '*' : '')).join(','),
    ids: ['air-unit', 'air-divisor', 'air-rows-wrap', 'lcl-rows-wrap', 'cbm-rows-wrap', 'pal-rows-wrap', 'van-rows-wrap', 'pal-size', 'pal-max-height', 'van-no-stack', 'pal-result', 'van-result', 'air-result'].every(id => document.getElementById(id)),
    help: getComputedStyle(document.querySelector('#cbRoot details.tab-help')).display
  }));
  ok('新しい計算の画面ができる', s0.root, s0);
  ok('今の 5 つのカードは隠す', s0.cardsHidden, s0);
  ok('小タブ（サイズ／お金）は出さず、題の行のセグメント', s0.sub === 'none' && s0.seg === 'サイズ*,お金', s0);
  ok('今の入力欄・結果の入れ物の id は残っている', s0.ids, s0);
  ok('使い方は閉じている間は出さない', s0.help === 'none', s0);

  // 1) ① 貨物 → ② 結果（今の計算と同じ数字）
  await p.evaluate(() => {
    calcB.setRows([{ l: 60, w: 40, h: 30, weight: 5, qty: 1 }, { l: 120, w: 100, h: 110, weight: 150, qty: 2, stack: 'ng' }]);
  });
  await p.evaluate(() => (innerWidth <= 600 ? document.querySelector('[data-cb-dock="calc"]') : document.getElementById('cbCalc')).click());
  await p.waitForTimeout(400);
  const r1 = await p.evaluate(() => {
    const box = k => document.querySelector('#cbResGrid [data-cb-box="' + k + '"] .cb-box-val b')?.textContent;
    const last = id => [...document.querySelectorAll('#' + id + ' .calc-history-entry .calc-item.hl .calc-item-value')].pop()?.textContent || '';
    return { air: box('air'), lcl: box('lcl'), cbm: box('cbm'), airOld: last('air-result'), lclOld: last('lcl-result'), cbmOld: [...document.querySelectorAll('#cbm-result .calc-history-entry .calc-item.hl .calc-item-value')].map(x => x.textContent),
      shown: !document.getElementById('cbResult').hidden, rowsAir: document.querySelectorAll('#air-rows-wrap .calc-multi-row').length,
      echo: document.getElementById('cbEcho').textContent, primary: document.querySelector('#cbResGrid .cb-box.is-primary')?.dataset.cbBox,
      entries: document.querySelectorAll('#air-result .calc-history-entry').length };
  });
  ok('計算すると ② 結果が出る', r1.shown, r1);
  ok('今の行の数を ① に合わせる（2 行）', r1.rowsAir === 2, r1);
  ok('航空 CW の答えは今の計算と同じ', r1.airOld.indexOf(r1.air) === 0 && /kg/.test(r1.airOld), r1);
  ok('LCL RT の答えは今の計算と同じ（小数 4 桁の値）', parseFloat(r1.lclOld) === parseFloat(r1.lcl), r1);
  ok('容積（CBM）の答えは今の計算と同じ', r1.cbmOld.some(t => parseFloat(t) === parseFloat(r1.cbm) && /CBM/.test(t)), r1);
  ok('入力の控えは結果の下に 1 行', /入力：2 行・3 個/.test(r1.echo) && /実重量 計 305 kg/.test(r1.echo), r1);
  ok('主の箱は初めは航空 CW', r1.primary === 'air', r1);
  ok('計算し直しても内訳は最新の 1 件だけ', r1.entries === 1, r1);
  await p.evaluate(() => document.getElementById('cbCalc').click()); await p.waitForTimeout(200);
  ok('もう一度計算しても内訳は 1 件', await p.evaluate(() => document.querySelectorAll('#air-result .calc-history-entry').length) === 1, null);

  // 2) 行ごとの内訳・見積もりへ（主の箱を覚える）
  if (!phone) {
    await p.evaluate(() => document.getElementById('cbDetailBtn').click()); await p.waitForTimeout(150);
    ok('▸ 行ごとの内訳で今の結果カードが見える', await p.evaluate(() => !document.getElementById('cbDetail').hidden && document.getElementById('air-result').offsetHeight > 0), null);
  }
  await p.evaluate(() => { window.__sent = 0; window.sendCalcResultToQuote = function (btn) { window.__sent = btn.closest('.calc-result').id; }; });
  await p.evaluate(() => document.querySelector('[data-cb-act="quote"][data-kind="lcl"]').click()); await p.waitForTimeout(150);
  const r2 = await p.evaluate(() => ({ sent: window.__sent, ls: localStorage.getItem('calcB.primary_v1'), primary: document.querySelector('#cbResGrid .cb-box.is-primary')?.dataset.cbBox }));
  ok('［見積もりへ］は今のカードの［見積もりへ］を押す', r2.sent === 'lcl-result', r2);
  ok('最後に見積もりへを押した種類が主の箱（端末に覚える）', r2.ls === 'lcl' && r2.primary === 'lcl', r2);

  // 3) 見本の数字は「例 …」・クリア→元に戻す
  const ph = await p.evaluate(() => document.querySelector('#cbRows input[data-cb="l"]').placeholder);
  ok('見本の数字は「例 60」', ph === '例 60', ph);
  await p.evaluate(() => document.getElementById('cbClear').click()); await p.waitForTimeout(200);
  const r3 = await p.evaluate(() => ({ rows: calcB.rows().length, l: calcB.rows()[0].l, res: document.getElementById('cbResult').hidden, undo: !!document.querySelector('.toast .toast-action') }));
  ok('クリアで 1 行の空に戻り、結果を隠す（確認なし）', r3.rows === 1 && r3.l === '' && r3.res, r3);
  ok('クリアのあと「元に戻す」が出る', r3.undo, r3);
  await p.evaluate(() => document.querySelector('.toast .toast-action').click()); await p.waitForTimeout(250);
  ok('元に戻すで 2 行と結果が戻る', await p.evaluate(() => calcB.rows().length === 2 && !document.getElementById('cbResult').hidden), null);

  // 4) 行の追加・削除・その他の荷姿
  await p.evaluate(() => document.getElementById('cbAdd').click()); await p.waitForTimeout(100);
  ok('＋ 行を追加で 3 行', await p.evaluate(() => calcB.rows().length) === 3, null);
  await p.evaluate(() => [...document.querySelectorAll('#cbRows [data-cb-del]')].pop().click()); await p.waitForTimeout(100);
  ok('✕ で行を消す', await p.evaluate(() => calcB.rows().length) === 2, null);
  await p.evaluate(() => { const s = document.querySelector('#cbRows [data-cb="packing"]'); s.value = 'その他'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  ok('荷姿「その他」で入力欄が出る', await p.evaluate(() => !document.querySelector('#cbRows [data-cb="packingOther"]').hidden), null);

  // 5) ③ 積んでみる（パレット・コンテナ）
  await p.evaluate(() => { calcB.stack('pal'); document.getElementById('cbStackRun').click(); }); await p.waitForTimeout(1200);
  const r5 = await p.evaluate(() => ({ entry: !!document.querySelector('#pal-result .calc-history-entry'), vis: document.getElementById('pal-result').offsetHeight > 0, empty: document.getElementById('cbFigEmpty').hidden,
    palRows: document.querySelectorAll('#pal-rows-wrap .calc-multi-row').length, total: document.querySelector('#pal-rows-wrap [data-key="total"]').value, setIn: !!document.querySelector('#cbStack [data-cb-set="pal"] #pal-size') }));
  ok('パレットに積む：今のパレタイズの結果が右（下）に出る', r5.entry && r5.vis && r5.empty, r5);
  ok('パレタイズの総個数は ① の個数', r5.palRows === 2 && r5.total === '1', r5);
  ok('パレットの設定（大きさ）は ③ の中', r5.setIn, r5);
  await p.evaluate(() => { calcB.stack('van'); document.getElementById('cbStackRun').click(); }); await p.waitForTimeout(1500);
  const r6 = await p.evaluate(() => ({ entry: !!document.querySelector('#van-result .calc-history-entry'), vis: document.getElementById('van-result').offsetHeight > 0, pal: document.getElementById('pal-result').offsetHeight, ns: !!document.querySelector('#cbStack [data-cb-set="van"] #van-no-stack') }));
  ok('コンテナに積む：今のバンニングの結果が出る（パレットは隠れる）', r6.entry && r6.vis && r6.pal === 0, r6);
  ok('「全行を段積み不可」は ③ の中', r6.ns, r6);

  // 6) 中央寄せ・はみ出し
  const r7 = await p.evaluate(() => ({ w: Math.round(document.getElementById('tab-calc').getBoundingClientRect().width), sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
    nav: Math.round(document.querySelector('.cat-nav')?.getBoundingClientRect().width || 0) }));
  if (!phone) ok('計算の中身は最大 1040px で中央（ナビは幅いっぱい）', r7.w === 1040 && r7.nav > 1300, r7);
  ok('横にはみ出さない', r7.sw <= r7.cw + 1, r7);
  if (phone) {
    const d = await p.evaluate(() => { const r = document.getElementById('cbDock').getBoundingClientRect(); const f = document.getElementById('fbQuickFab')?.getBoundingClientRect(); return { show: getComputedStyle(document.getElementById('cbDock')).display, bottom: Math.round(innerHeight - r.bottom), fabAbove: !f || f.bottom <= r.top + 1 }; });
    ok('スマホ：［計算する］［📋］［📝］は下に固定の帯', d.show === 'flex', d);
    ok('スマホ：❓ は帯に重ならない', d.fabAbove, d);
  }

  // 7) お金
  await p.evaluate(() => document.querySelector('#cbRoot [data-cb-seg="money"]').click()); await p.waitForTimeout(400);
  const m0 = await p.evaluate(() => ({ act: document.getElementById('tab-rate').classList.contains('active'), seg: document.querySelector('.cb-root-money [data-cb-seg].is-on')?.textContent,
    btn: [...document.querySelectorAll('#tab-rate .cb-primary')].map(b => b.textContent), grid: getComputedStyle(document.querySelector('.cb-money-grid')).gridTemplateColumns.split(' ').length }));
  ok('［お金］で計算（お金）へ・セグメントはお金', m0.act && m0.seg === 'お金', m0);
  ok('主ボタンは「計算する」', m0.btn.length === 3 && m0.btn.every(t => t === '計算する'), m0);
  ok(phone ? 'スマホは 1 列' : '2 列の格子', m0.grid === (phone ? 1 : 2), m0);
  await p.evaluate(() => { document.getElementById('ins-fob').value = 1000000; document.getElementById('ins-freight').value = 50000; document.querySelector('.cb-m-ins .cb-primary').click();
    document.getElementById('duty-cif').value = 500000; document.querySelector('.cb-m-duty .cb-primary').click(); });
  await p.waitForTimeout(300);
  const m1 = await p.evaluate(() => ({ ins: document.querySelector('#cbAns-ins .cb-box-val b')?.textContent, duty: document.querySelector('#cbAns-duty .cb-box-val b')?.textContent,
    dutySub: document.querySelector('#cbAns-duty .cb-box-why')?.textContent, raw: getComputedStyle(document.getElementById('ins-result')).display }));
  ok('保険料の答え 3,465 円', m1.ins === '3,465', m1);
  ok('関税・消費税の答え 50,000 円（関税 0 円 ＋ 消費税 50,000 円）', m1.duty === '50,000' && /関税 0 円 ＋ 消費税 50,000 円/.test(m1.dutySub), m1);
  ok('今の結果の表は「内訳を見る」まで隠す', m1.raw === 'none', m1);
  await p.evaluate(() => document.querySelector('#cbAns-ins .cb-raw-btn').click()); await p.waitForTimeout(100);
  ok('「内訳を見る」で今の結果の表が出る', await p.evaluate(() => getComputedStyle(document.getElementById('ins-result')).display !== 'none'), null);
  await p.evaluate(() => document.querySelector('.cb-m-ins .cb-clear').click()); await p.waitForTimeout(100);
  ok('クリアで答えの箱も消える', await p.evaluate(() => document.getElementById('cbAns-ins').hidden), null);
  const m2 = await p.evaluate(() => ({ more: getComputedStyle(document.querySelector('.cb-duty-more')).display, one: !!document.querySelector('.cb-duty-note') }));
  ok('関税の注意書きは 1 行、詳しい 2 行は畳む', m2.one && m2.more === 'none', m2);
  await p.evaluate(() => document.querySelector('.cb-duty-note .cb-link').click());
  ok('「少額免税・簡易税率について ›」で開く', await p.evaluate(() => getComputedStyle(document.querySelector('.cb-duty-more')).display !== 'none'), null);
  if (!phone) ok('計算（お金）も最大 1040px', await p.evaluate(() => Math.round(document.getElementById('tab-rate').getBoundingClientRect().width)) === 1040, null);
  ok('横にはみ出さない（お金）', await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), null);
  await p.evaluate(() => document.querySelector('.cb-root-money [data-cb-seg="size"]').click()); await p.waitForTimeout(300);
  ok('［サイズ］で戻る', await p.evaluate(() => document.getElementById('tab-calc').classList.contains('active')), null);

  // 8) 使い方
  await p.evaluate(() => document.querySelector('#cbRoot [data-cb-howto]').click()); await p.waitForTimeout(150);
  ok('ℹ 使い方で説明が開く', await p.evaluate(() => { const d = document.querySelector('#cbRoot details.tab-help'); return d.open && getComputedStyle(d).display !== 'none'; }), null);

  ok('ページのエラーなし', errs.length === 0, errs);
  await b.close(); srv.close();
  console.log(fail ? `FAIL=${fail}` : 'ALL PASS');
  process.exit(fail ? 1 : 0);
})();
