// 有効期間（サーチャージ）をまとめて変える（js/quote/bulk-valid.js）。
//   node scripts/design-tests/bulk-valid-test.js   （EDITOR=v1 で旧画面・OUT=<dir> で写真）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const v1 = process.env.EDITOR === 'v1';
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=${v1 ? 'v1' : 'v2'}`;
  const OUT = process.env.OUT;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(v => { try { localStorage.setItem('fbFabHintDone_v1', '1'); localStorage.setItem('fwd.editorV2', v ? '0' : '1'); } catch (e) {} }, v1);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('dialog', d => d.accept());
  await p.goto(URL); await p.waitForTimeout(700);
  await p.evaluate(() => window.qpNewQuote && window.qpNewQuote()); await p.waitForTimeout(800);
  if (!v1) { await p.evaluate(() => window.editorV2Go(4, true)); await p.waitForTimeout(300); }
  else { await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); window.qpShowEditor && window.qpShowEditor(); }); await p.waitForTimeout(600); }
  await p.evaluate(() => {
    document.getElementById('qf-date').value = '2026-12-01';
    const vu = document.getElementById('qf-valid-until'); if (vu) vu.value = '2026-12-31';
    const rows = [['海上運賃', 'ocean', '1000'], ['BAF', 'surcharge', '80'], ['EBS', 'surcharge', '50'], ['LSS', 'surcharge', '30']];
    rows.forEach((v, i) => { if (i) window.addRow(); const trs = [...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')]; const tr = trs[trs.length - 1]; const f = (n, x) => { const e = tr.querySelector(`[data-field="${n}"]`); if (!e) return; e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }; f('nm', v[0]); f('cat', v[1]); f('pq', '1'); f('pc', 'USD'); f('bc', 'USD'); f('pp', v[2]); });
  });
  await p.waitForTimeout(900);
  const vals = () => p.evaluate(() => [...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')].map(tr => (tr.querySelector('[data-field="vf"]').value || '') + '~' + (tr.querySelector('[data-field="vt"]').value || '')));
  const chk = idx => p.evaluate(ix => { const trs = [...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')]; ix.forEach(i => { const c = trs[i].querySelector('.row-select-chk'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); }, idx);

  if (!v1) {
    // 1) 何も選ばず、表の上の［⋯］→ サーチャージの行ぜんぶ
    await p.click('#caMoreBtn'); await p.waitForTimeout(150);
    const mi = await p.evaluate(() => [...document.querySelectorAll('.ca-menu .ca-mi')].map(x => x.textContent));
    ok('表の上の［⋯］に「サーチャージの有効期間をまとめて変える（3行）」', mi.some(t => t === '📅 サーチャージの有効期間をまとめて変える（3行）'), mi);
    await p.evaluate(() => [...document.querySelectorAll('.ca-menu .ca-mi')].find(x => /有効期間/.test(x.textContent)).click()); await p.waitForTimeout(150);
  } else {
    await chk([1]); await p.waitForTimeout(150);
    await p.click('#ctxBulkToggle'); await p.waitForTimeout(150);
    ok('旧画面：［⚙ 一括設定］に「有効期間」の段', await p.isVisible('#bulkValidBtn'));
    await p.evaluate(() => { [...document.querySelectorAll('#tableBody .row-select-chk')].forEach(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); });
    await p.click('#bulkValidBtn'); await p.waitForTimeout(150);
  }
  ok('窓が開く（サーチャージ 3 行）', await p.evaluate(() => { const e = document.getElementById('bulkValidPop'); return !!e && /サーチャージ 3 行/.test(e.querySelector('b').textContent); }));
  if (v1) ok('旧画面：サーチャージ以外は飛ばすと書いてある', await p.evaluate(() => /以外の 1 行は飛ばします/.test(document.querySelector('#bulkValidPop .ca-ask-note').textContent)));
  if (OUT) await p.screenshot({ path: OUT + '/bulk-valid-pop' + (v1 ? '-v1' : '') + '.png' });
  // 終了日を空 → 月末
  await p.fill('#bulkValidPop .ca-vp-f', '2026-12-05');
  await p.click('#bulkValidPop [data-bv="ok"]'); await p.waitForTimeout(700);
  let v = await vals();
  ok('サーチャージ 3 行に入る（終了日は月末）・海上運賃は入らない', v[0] === '~' && v.slice(1).every(x => x === '2026-12-05~2026-12-31'), v);
  ok('窓は閉じる', await p.evaluate(() => !document.getElementById('bulkValidPop')));
  if (!v1) ok('新画面：行の 📅 札も 12/5〜12/31', await p.evaluate(() => [...document.querySelectorAll('#tableBody tr.ca-row .ca-valid')].filter(x => !x.hidden).map(x => x.textContent).every(t => t === '📅 12/5〜12/31')));
  // 元に戻す（1 回で全部）
  await p.waitForTimeout(700);
  await p.evaluate(() => quoteUndo());
  await p.waitForTimeout(700);
  v = await vals();
  ok('元に戻す 1 回で全部戻る', v.every(x => x === '~'), v);

  // 2) 選んだ行だけ（新画面：帯［⋯ そのほか］）
  if (!v1) {
    await chk([0, 2]); await p.waitForTimeout(200);
    await p.click('#caSel [data-cs="more"]'); await p.waitForTimeout(150);
    await p.evaluate(() => [...document.querySelectorAll('.ca-menu .ca-mi')].find(x => /有効期間/.test(x.textContent)).click()); await p.waitForTimeout(150);
    ok('帯［⋯ そのほか］：選んだ行のうちサーチャージ 1 行・1 行は飛ばす', await p.evaluate(() => { const e = document.getElementById('bulkValidPop'); return /サーチャージ 1 行/.test(e.querySelector('b').textContent) && /以外の 1 行は飛ばします/.test(e.querySelector('.ca-ask-note').textContent); }));
    await p.click('#bulkValidPop [data-bv="quote"]');
    ok('［見積の有効期限に合わせる］＝発行日〜有効期限', await p.evaluate(() => document.querySelector('#bulkValidPop .ca-vp-f').value === '2026-12-01' && document.querySelector('#bulkValidPop .ca-vp-t').value === '2026-12-31'));
    await p.click('#bulkValidPop [data-bv="ok"]'); await p.waitForTimeout(600);
    v = await vals();
    ok('選んだサーチャージ（EBS）だけに入る', v[0] === '~' && v[1] === '~' && v[2] === '2026-12-01~2026-12-31' && v[3] === '~', v);
    ok('選んだ行から入れたあとは、チェックが外れて帯が消える', await p.evaluate(() => !document.querySelector('#tableBody .row-select-chk:checked') && document.getElementById('caSel').hidden));
  }
  // 3) 終了日が開始日より前は入れない
  await p.evaluate(() => window.openBulkValid(document.body, { all: true })); await p.waitForTimeout(100);
  await p.fill('#bulkValidPop .ca-vp-f', '2026-12-20'); await p.fill('#bulkValidPop .ca-vp-t', '2026-12-10');
  await p.click('#bulkValidPop [data-bv="ok"]'); await p.waitForTimeout(300);
  ok('終了日が開始日より前なら入れない（窓に注意）', await p.evaluate(() => !!document.getElementById('bulkValidPop') && /前です/.test(document.querySelector('#bulkValidPop .ca-ask-note').textContent)));
  // 4) 過去の期間 → 期間外になる、期間を消すと戻る
  await p.fill('#bulkValidPop .ca-vp-f', '2026-01-01'); await p.fill('#bulkValidPop .ca-vp-t', '2026-01-31');
  await p.click('#bulkValidPop [data-bv="ok"]'); await p.waitForTimeout(600);
  ok('過去の期間を入れると、サーチャージ 3 行が期間外（合計から外れる）', await p.evaluate(() => [...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')].slice(1).every(tr => tr.dataset.outRange === '1')));
  await p.evaluate(() => window.openBulkValid(document.body, { all: true })); await p.waitForTimeout(100);
  await p.click('#bulkValidPop [data-bv="clear"]'); await p.waitForTimeout(600);
  v = await vals();
  ok('［期間を消す］で全部消え、期間外も外れる', v.every(x => x === '~') && await p.evaluate(() => ![...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')].some(tr => tr.dataset.outRange === '1')), v);
  // 5) ［1ヶ月］［2ヶ月］［3ヶ月］（開始日から N ヶ月・開始日が空なら今月 1 日から）
  ok('月数の計算（12/1→1ヶ月 12/31・3ヶ月 2/28・12/15→1/14・1/31→1ヶ月 2/27）', await p.evaluate(() => {
    const a = window.validAddMonths;
    return a('2026-12-01', 1).to === '2026-12-31' && a('2026-12-01', 2).to === '2027-01-31' && a('2026-12-01', 3).to === '2027-02-28'
      && a('2026-12-15', 1).to === '2027-01-14' && a('2027-01-31', 1).to === '2027-02-27' && /-01$/.test(a('', 1).from);
  }));
  await p.evaluate(() => window.openBulkValid(document.body, { all: true })); await p.waitForTimeout(100);
  ok('まとめての窓に［1ヶ月］［2ヶ月］［3ヶ月］', await p.evaluate(() => [...document.querySelectorAll('#bulkValidPop [data-vm]')].map(x => x.textContent).join(',') === '1ヶ月,2ヶ月,3ヶ月'));
  await p.fill('#bulkValidPop .ca-vp-f', '2026-12-01');
  await p.click('#bulkValidPop [data-vm="3"]');
  ok('［3ヶ月］で終了が 2027-02-28', await p.evaluate(() => document.querySelector('#bulkValidPop .ca-vp-t').value === '2027-02-28'));
  await p.click('#bulkValidPop [data-vm="2"]');
  ok('続けて［2ヶ月］で終了が 2027-01-31（開始は同じ）', await p.evaluate(() => document.querySelector('#bulkValidPop .ca-vp-f').value === '2026-12-01' && document.querySelector('#bulkValidPop .ca-vp-t').value === '2027-01-31'));
  if (OUT) await p.screenshot({ path: OUT + '/bulk-valid-months' + (v1 ? '-v1' : '') + '.png' });
  await p.click('#bulkValidPop [data-bv="ok"]'); await p.waitForTimeout(600);
  v = await vals();
  ok('まとめて入る（2026-12-01〜2027-01-31）', v.slice(1).every(x => x === '2026-12-01~2027-01-31'), v);
  if (!v1) {
    // 1 行の窓（行の［📅］）
    await p.evaluate(() => { const tr = [...document.querySelectorAll('#tableBody tr.ca-row')][1]; window.caAskValid(tr); }); await p.waitForTimeout(150);
    ok('1 行の窓にも［1ヶ月］［2ヶ月］［3ヶ月］', await p.evaluate(() => document.querySelectorAll('.ca-valid-pop:not(.bulk-valid-pop) [data-vm]').length === 3));
    await p.click('.ca-valid-pop [data-vm="1"]'); await p.waitForTimeout(400);
    if (OUT) await p.screenshot({ path: OUT + '/row-valid-months.png' });
    v = await vals();
    ok('1 行の［1ヶ月］で、その行だけ 2026-12-01〜2026-12-31', v[1] === '2026-12-01~2026-12-31' && v[2] === '2026-12-01~2027-01-31', v);
    await p.keyboard.press('Escape');
  }
  // 6) 保存データにも入る
  await p.evaluate(() => window.bulkApplyValid('2026-12-01', '2026-12-31', { all: true }));
  ok('保存データ（gatherAllData）にも入る', await p.evaluate(() => JSON.stringify(gatherAllData()).includes('2026-12-31')));
  ok('ページのエラーなし', errs.length === 0, errs);
  console.log(fails ? `${fails} FAIL` : 'ALL PASS');
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
