// 🧩 案ごとの「航路 × サブコンの組み合わせ」：表で選ぶ → 案ごとの合計・見積書（1 案／並べて）に効く。架空データ・外部接続なし。
//   node scripts/design-tests/case-combo-test.js   （既定は Industry／CLASSIC=1 で現行／EDITOR=v2 で新画面／W=390）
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
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html` + (process.env.EDITOR === 'v2' ? '?editor=v2' : '');
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: +(process.env.W || 1400), height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(cl => { try { localStorage.setItem('fbFabHintDone_v1', '1'); localStorage.setItem('forwarderTheme_v1', JSON.stringify(cl ? { site: false, doc: false } : { site: true, doc: true })); } catch (e) {} }, !!process.env.CLASSIC);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); p.setDefaultTimeout(10000);
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[aria-controls="tab-quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(1200);

  // 準備：航路 2 本・サブコン 3 社（各 1 行）・FCL案と LCL案
  await p.evaluate(() => {
    window.setTransport('fcl');
    window.appendRouteEntries([{ pol: 'TOKYO', pod: 'HAIPHONG', carrier: 'ONE', enabled: true }, { pol: 'TOKYO', via: 'BUSAN', pod: 'HAIPHONG', carrier: 'HMM', enabled: true }]);
    const mk = (sv, nm, pp) => {
      window.addRow();
      const trs = [...document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])')];
      const id = trs[trs.length - 1].id.replace('row-', '');
      const s = (f, v) => { const el = document.getElementById(f + '-' + id); if (!el) return; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
      s('sv', sv); s('nm', nm); s('pq', '1'); s('pp', String(pp)); s('mk', '0');
    };
    // 最初の空の行を使わずに足す
    mk('国内陸送A社', 'ITEMA 陸送', 10000); mk('乙仲B社', 'ITEMB 通関', 20000); mk('海外C社', 'ITEMC 配送', 40000);
    if (typeof renderSubconGroups === 'function') renderSubconGroups();
  });
  await p.waitForTimeout(500);
  await p.evaluate(() => window.addModePattern('lcl')); await p.waitForTimeout(400);
  await p.evaluate(() => window.caseComboOpen()); await p.waitForTimeout(200);
  const info = () => p.evaluate(() => ({
    open: !document.getElementById('qcmbModal').hidden,
    cols: document.querySelectorAll('#qcmbModal .qcmb-colh').length,
    routes: document.querySelectorAll('#qcmbModal tr.qcmb-route').length,
    svs: [...document.querySelectorAll('#qcmbModal tr.qcmb-sv .qcmb-rname')].map(e => e.textContent),
  }));
  let I = await info();
  ok('🧩 を開くと、案 2 列・航路 2 行・サブコン 3 行の表が出る', I.open && I.cols === 2 && I.routes === 2 && I.svs.filter(n => !/未設定/.test(n)).length === 3, I);

  const keyOf = name => p.evaluate(n => [...document.querySelectorAll('#tableBody tr.subcon-group-header')].find(h => h.dataset.svLabel === n).dataset.svKey, name);
  const kB = await keyOf('乙仲B社'), kC = await keyOf('海外C社');
  const clickGrp = (i, k) => p.evaluate(([i, k]) => { const c = [...document.querySelectorAll('#qcmbModal [data-qcmb-grp]')].find(x => +x.dataset.qcmbGrp === i && x.dataset.key === k); c.click(); }, [i, k]);
  const tot = () => p.evaluate(() => window.calcPatternTotals().map(t => Math.round(t.costJPY)));
  ok('最初はどちらの案も 3 社を含む（仕入 70,000）', JSON.stringify(await tot()) === '[70000,70000]', await tot());

  // 開いていない案（FCL案＝0）で B社を外す → 合計だけ変わり、いまの画面（LCL案）は変わらない
  await clickGrp(0, kB); await p.waitForTimeout(150);
  ok('開いていない案で B社を外すと、その案の合計から外れる', JSON.stringify(await tot()) === '[50000,70000]', await tot());
  ok('いま開いている案の画面には影響しない', await p.evaluate(k => !_excludedGroups.has(k), kB));
  // 開いている案（LCL案＝1）で C社を外す → 画面のグループも除外になる
  await clickGrp(1, kC); await p.waitForTimeout(150);
  ok('開いている案で C社を外すと、画面のグループも「見積書から外す」になる', await p.evaluate(k => _excludedGroups.has(k), kC) && JSON.stringify(await tot()) === '[50000,30000]', await tot());
  ok('表の合計の行にも反映される', await p.evaluate(() => [...document.querySelectorAll('#qcmbModal .qcmb-sum .qcmb-sell')].length === 2));

  // 航路：FCL案は HMM（2 本目）、LCL案は ONE（1 本目）
  const rids = await p.evaluate(() => JSON.parse(document.getElementById('z2-routes-data').value || '[]').map(r => r.rid).filter(Boolean));
  const pickRoute = (i, k) => p.evaluate(([i, k]) => { const r = [...document.querySelectorAll('#qcmbModal [data-qcmb-route]')].filter(x => +x.dataset.qcmbRoute === i)[k]; r.click(); }, [i, k]);
  await pickRoute(0, 1); await pickRoute(1, 0); await p.waitForTimeout(150);
  const enabled = () => p.evaluate(() => JSON.parse(document.getElementById('z2-routes-data').value).map(r => r.enabled !== false));
  ok('開いている案（LCL）は 1 本目（ONE）を採用', JSON.stringify(await enabled()) === '[true,false]', await enabled());
  const selNow = await p.evaluate(() => { const r = [...document.querySelectorAll('#qcmbModal [data-qcmb-route]')]; return r.filter(x => x.checked).map(x => x.dataset.qcmbRoute + ':' + [...r].filter(y => y.dataset.qcmbRoute === x.dataset.qcmbRoute).indexOf(x)).join(','); });
  ok('表の選択が案ごとに残る', selNow.split(',').sort().join(',') === '0:1,1:0', selNow);

  // 案を切り替えると、その案の組み合わせになる
  await p.evaluate(() => { window.caseComboClose(); window.switchPackingPattern(0); }); await p.waitForTimeout(400);
  ok('FCL案に切り替えると、B社が外れ C社は含まれる', await p.evaluate(([b, c]) => _excludedGroups.has(b) && !_excludedGroups.has(c), [kB, kC]));
  ok('FCL案に切り替えると、2 本目（HMM）が採用になる', JSON.stringify(await enabled()) === '[false,true]', await enabled());

  // 見積書：この案だけ
  await p.evaluate(() => window.caseComboOpen()); await p.waitForTimeout(150);
  await p.evaluate(() => document.querySelector('#qcmbModal [data-qcmb="one"][data-i="1"]').click()); await p.waitForTimeout(1500);
  const goOn = async () => { await p.evaluate(() => { const g = document.getElementById('pvWarnGuide'); const b = g && [...g.querySelectorAll('button')].find(x => /このまま出力/.test(x.textContent)); if (b) b.click(); }); await p.waitForTimeout(1500); };
  const doc = () => p.evaluate(() => (document.getElementById('qdPreview') || {}).textContent || '');
  await goOn();
  let D = await doc();
  ok('「この案で出す」（LCL案）＝A社・B社の明細だけの見積書', /ITEMA/.test(D) && /ITEMB/.test(D) && !/ITEMC/.test(D), D.slice(0, 200));
  ok('その案に切り替わり、並べて出す設定は外れる', await p.evaluate(() => document.getElementById('qf-multi-out').value === '0'));
  await p.evaluate(() => { const c = document.getElementById('qdClose'); c && c.click(); }); await p.waitForTimeout(600);

  // 見積書：並べて
  await p.evaluate(() => window.caseComboOpen()); await p.waitForTimeout(150);
  await p.evaluate(() => document.querySelector('#qcmbModal [data-qcmb="all"]').click()); await p.waitForTimeout(600); await goOn();
  D = await doc();
  const parts = await p.evaluate(() => [...document.querySelectorAll('#qdPreview .qd-page, #qdPreview .qd-sheet')].map(e => e.textContent));
  ok('「全部の案を並べて出す」＝両方の案が見積書に出る', /FCL案/.test(D) && /LCL案/.test(D), D.slice(0, 200));
  ok('並べた見積書の中で、FCL案は C社あり・B社なし／LCL案は B社あり・C社なし', parts.length >= 2 ? (/ITEMC/.test(parts[0]) && !/ITEMB/.test(parts[0]) && /ITEMB/.test(parts[1]) && !/ITEMC/.test(parts[1])) : (/ITEMB/.test(D) && /ITEMC/.test(D)), parts.map(x => x.slice(0, 80)));
  await p.evaluate(() => { const c = document.getElementById('qdClose'); c && c.click(); }); await p.waitForTimeout(600);

  // 保存データに残る
  const pats = await p.evaluate(() => { gatherAllData(); return JSON.parse(document.getElementById('cond-packing-patterns').value); });
  const pp = Array.isArray(pats) ? pats : (pats.patterns || []);
  ok('保存データ（案）に、サブコンの含む/外すと航路の採用が入る', pp.length === 2 && pp[0].groupExcludeLinks && pp[0].groupExcludeLinks[kB] === true && pp[1].groupExcludeLinks[kC] === true && pp[0].routeLinks[rids[1]] === true && pp[1].routeLinks[rids[0]] === true, pp.map(x => [x.groupExcludeLinks, x.routeLinks]));

  // メニューの入口・Esc
  ok('案の「⋯」に「航路とサブコンの組み合わせ」がある', await p.evaluate(() => { const b = document.querySelector('#qtyPatternBar .qpat-more'); if (!b) return false; b.click(); const has = !!document.querySelector('#qpatPop [data-qpat-act="cmb"]'); document.querySelector('#qpatPop [data-qpat-act="cmb"]')?.click(); return has; }));
  await p.waitForTimeout(150);
  ok('メニューから開ける', await p.evaluate(() => !document.getElementById('qcmbModal').hidden));
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  ok('Esc で閉じる', await p.evaluate(() => document.getElementById('qcmbModal').hidden));
  ok('JS エラーなし', !errs.length, errs);
  await b.close(); srv.close(); console.log(fails ? `\nFAIL=${fails}` : '\nALL PASS'); process.exit(fails ? 1 : 0);
})();
