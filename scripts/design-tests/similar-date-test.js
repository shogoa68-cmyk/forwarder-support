// 類似案件から取り込んだ行の目印［📥 類似案件から］を押すと「いつの情報か」を出す（2026-12）
//   ① 引用元で「✓ 入力完了」を押した日 → ② 無ければ引用元の見積を提示した日 → ③ 無ければ発行日
//   node scripts/design-tests/similar-date-test.js   （EDITOR=v1 で旧画面・THEME=classic も）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html'); r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const v1 = process.env.EDITOR === 'v1', th = process.env.THEME;
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=${v1 ? 'v1' : 'v2'}${th ? '&theme=' + th : ''}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('fbFabHintDone_v1', '1'); localStorage.setItem('quoteRemarkSheetSeen_v1', '1'); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => { try { window.qpNewQuote(); } catch (e) {} }); await p.waitForTimeout(1200);
  if (!v1) { await p.evaluate(() => { const b = document.querySelector('[data-e2s="4"]'); b && b.click(); }); await p.waitForTimeout(500); }
  await p.evaluate(() => {
    const cells = () => { const c = [false]; for (let i = 0; i < 40; i++) c.push(''); return c; };
    const now = new Date().toISOString();
    const rows = [
      ['完了あり', { imp: { k: 'case', at: now, from: 'A案件', done: '2026-10-05T03:00:00Z', pres: '2026-10-20T01:00:00Z', issued: '2026-10-19' }, srcDoneAt: '2026-10-05T03:00:00Z', srcFrom: 'A案件' }],
      ['提示日だけ', { imp: { k: 'case', at: now, from: 'B案件', pres: '2026-11-03T05:00:00Z', issued: '2026-11-01' } }],
      ['発行日だけ', { imp: { k: 'case', at: now, from: 'C案件', issued: '2026-09-15' } }],
      ['記録なし', { imp: { k: 'case', at: now, from: 'D案件', issued: '' } }],
      ['旧い行（引用元の完了だけ）', { imp: { k: 'case', at: now, from: 'E案件' }, srcDoneAt: '2026-08-08T02:00:00Z', srcFrom: 'E案件' }],
      ['旧い行（何もなし）', { imp: { k: 'case', at: now, from: 'F案件' } }],
    ];
    window.appendQuoteRows(rows.map(([nm, o]) => Object.assign({ _type: 'data', cells: cells() }, o)));
    const trs = [...document.querySelectorAll('#tableBody tr.row-imported')];
    trs.forEach((tr, i) => { const n = tr.querySelector('[data-field="nm"]'); n.value = rows[i][0]; n.dispatchEvent(new Event('input', { bubbles: true })); });
    if (window.renderSubconGroups) window.renderSubconGroups();
  });
  await p.waitForTimeout(600);
  const open = async nm => {
    await p.evaluate(({ nm, v1 }) => { const tr = [...document.querySelectorAll('#tableBody tr.row-imported')].find(t => t.querySelector('[data-field="nm"]').value === nm); tr.querySelector(v1 ? '.row-imp-tag' : '.ca-imp').click(); }, { nm, v1 });
    await p.waitForSelector('.confirm-dialog', { timeout: 4000 });
    const t = await p.evaluate(() => document.querySelector('.confirm-dialog').textContent);
    await p.click('.confirm-dialog .btn-cancel'); await p.waitForTimeout(300);
    return t;
  };
  let t = await open('完了あり');
  ok('入力完了の日があればその日（提示日より優先）', /引用元で入力完了にした日：2026\/10\/5/.test(t) && !/提示した日/.test(t), t);
  ok('確認画面の見出しは「いつの情報？」・ボタンは［閉じる］［目印を外す］', /いつの情報/.test(t) && /閉じる/.test(t) && /目印を外す/.test(t), t);
  t = await open('提示日だけ'); ok('入力完了が無ければ見積を提示した日', /引用元の見積を提示した日：2026\/11\/3/.test(t), t);
  t = await open('発行日だけ'); ok('提示日も無ければ見積書の発行日', /引用元の見積書の発行日：2026\/9\/15/.test(t), t);
  t = await open('記録なし'); ok('どれも無ければ「記録はありません」', /入力完了・提示日の記録はありません/.test(t), t);
  t = await open('旧い行（引用元の完了だけ）'); ok('前からある行も、引用元の入力完了（data-src-done-at）を出す', /入力完了にした日：2026\/8\/8/.test(t), t);
  t = await open('旧い行（何もなし）'); ok('前に取り込んだ行で記録が無いとき', /この機能より前に取り込んだ行/.test(t), t);
  const still = await p.evaluate(() => document.querySelectorAll('#tableBody tr.row-imported').length);
  ok('［閉じる］では目印は消えない', still === 6, still);
  // 自分で入力完了にしても、引用元の入力完了の日は目印に残る
  await p.evaluate(() => { const tr = [...document.querySelectorAll('#tableBody tr.row-imported')].find(t => t.querySelector('[data-field="nm"]').value === '完了あり'); window.toggleRowDone(tr.querySelector('.row-done-btn')); });
  t = await open('完了あり'); ok('自分で入力完了を押したあとも引用元の日が出る', /入力完了にした日：2026\/10\/5/.test(t), t);
  const title = await p.evaluate(v1 => { const tr = [...document.querySelectorAll('#tableBody tr.row-imported')].find(t => t.querySelector('[data-field="nm"]').value === '提示日だけ'); return tr.querySelector(v1 ? '.row-imp-tag' : '.ca-imp').title; }, v1);
  ok('吹き出し（title）にも日付', /提示した日：2026\/11\/3/.test(title), title);
  // 保存して開き直しても日付の元が残る
  const d = await p.evaluate(() => window.gatherAllData());
  await p.evaluate(d => { window.qpNewQuote(); window._applyQuoteData(d); if (window.renderSubconGroups) window.renderSubconGroups(); }, d);
  await p.waitForTimeout(800);
  t = await open('提示日だけ'); ok('保存・開き直し後も提示日が出る', /提示した日：2026\/11\/3/.test(t), t);
  // 目印を外す操作は従来どおり
  await p.evaluate(v1 => { const tr = [...document.querySelectorAll('#tableBody tr.row-imported')].find(t => t.querySelector('[data-field="nm"]').value === '発行日だけ'); tr.querySelector(v1 ? '.row-imp-tag' : '.ca-imp').click(); }, v1);
  await p.waitForSelector('.confirm-dialog'); await p.click('.confirm-dialog .confirm-actions button:not(.btn-cancel)'); await p.waitForTimeout(400);
  const n = await p.evaluate(() => document.querySelectorAll('#tableBody tr.row-imported').length);
  ok('［目印を外す］で外せる', n === 5, n);
  ok('JS エラーなし', !errs.length, errs);
  console.log(fails ? `FAIL ${fails}` : 'ALL PASS');
  await b.close(); srv.close(); process.exitCode = fails ? 1 : 0;
})();
