// 取り込み機能（テキスト／PDF／画像 AI／類似案件）で入れた行の目印
//   node scripts/design-tests/import-mark-test.js   （THEME=classic・EDITOR=v1 で旧画面・W=390 でスマホの一覧）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html'); r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const v1 = process.env.EDITOR === 'v1', th = process.env.THEME, W = +process.env.W || 1400, phone = W <= 600;
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=${v1 ? 'v1' : 'v2'}${th ? '&theme=' + th : ''}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('fbFabHintDone_v1', '1'); localStorage.setItem('quoteRemarkSheetSeen_v1', '1'); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => { try { window.qpNewQuote(); } catch (e) {} }); await p.waitForTimeout(1200);
  if (!v1) { await p.evaluate(() => { const b = document.querySelector('[data-e2s="4"]'); b && b.click(); }); await p.waitForTimeout(500); }
  // 手で入れた行
  await p.evaluate(() => {
    const id = [...document.querySelectorAll('#tableBody tr:not([data-virtual])')].filter(t => !t.dataset.type)[0].id.replace('row-', '');
    const e = document.getElementById('nm-' + id); e.value = '手入力の行'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
  });
  // ① テキストで取り込む
  const insert = async (text, kind) => {
    await p.evaluate(({ text, kind }) => { window.openEmailImport(); document.getElementById('eiText').value = text; if (kind) window.eiSetSrcKind(kind); window.eiParse(); }, { text, kind });
    await p.waitForTimeout(400);
    await p.evaluate(() => window.eiInsertRows()); await p.waitForTimeout(500);
  };
  await insert('海上運賃 USD 1,200 /20GP\nTHC ¥33,000 /20GP');
  // ② PDF から（文字を取り出したあと）
  await insert('通関料 ¥11,800 /件', 'pdf');
  // ③ 画像を AI で読んだもの
  await insert('ドレー ¥45,000 /台', 'ocr');
  // ④ 類似案件から追加した行
  await p.evaluate(() => {
    const cells = [false]; for (let i = 0; i < 40; i++) cells.push('');
    window.appendQuoteRows([{ _type: 'data', cells, imp: { k: 'case', at: new Date().toISOString(), from: 'ABC商事 前回案件' } }]);
    const tr = document.getElementById('tableBody').lastElementChild; const n = tr.querySelector('[data-field="nm"]'); n.value = '前回の行'; n.dispatchEvent(new Event('input', { bubbles: true }));
    if (window.renderSubconGroups) window.renderSubconGroups();
  });
  await p.waitForTimeout(600);
  const read = () => p.evaluate(({ v1, phone }) => {
    const rows = [...document.querySelectorAll('#tableBody tr[id^="row-"]')].filter(t => !t.dataset.virtual && !t.dataset.type);
    if (phone) return rows.map(t => ({ nm: t.querySelector('[data-field="nm"]').value, tag: '' })).concat([{ mobile: [...document.querySelectorAll('#mcList .mc2-imp, #mcList .mc-tag')].map(x => x.textContent) }]);
    return rows.map(t => { const g = t.querySelector(v1 ? '.row-imp-tag' : '.ca-imp'); const r = g && g.getBoundingClientRect(); return { nm: t.querySelector('[data-field="nm"]').value, tag: g && r.width > 0 ? g.textContent : '', title: g ? g.title : '' }; });
  }, { v1, phone });
  let rs = await read();
  if (!phone) {
    const by = n => rs.find(x => x.nm === n) || {};
    ok('手で入れた行には目印なし', !by('手入力の行').tag, by('手入力の行'));
    ok('テキストで取り込んだ行に「📥 テキスト取込」', /テキスト取込/.test(by('海上運賃').tag) && /テキスト取込/.test(by('THC').tag), [by('海上運賃'), by('THC')]);
    ok('PDF から取り込んだ行に「📥 PDF取込」', /PDF取込/.test(by('通関料').tag), by('通関料'));
    ok('画像を AI で読んだ行に「📥 画像（AI）取込」', /画像（AI）取込/.test(by('ドレー').tag), by('ドレー'));
    ok('類似案件から追加した行に「📥 類似案件から」（吹き出しに案件名）', /類似案件から/.test(by('前回の行').tag) && /ABC商事 前回案件/.test(by('前回の行').title), by('前回の行'));
    ok('吹き出しに取り込んだ日時と外し方', /取り込んだ行：/.test(by('THC').title) && /目印を外せます/.test(by('THC').title), by('THC').title);
  } else {
    const m = rs[rs.length - 1].mobile;
    ok('スマホの一覧にも目印', m.filter(t => /📥/.test(t)).length >= 5, m);
  }
  // 保存 → 開き直しても残る
  const saved = await p.evaluate(() => { const d = window.gatherAllData(); return { n: d.rows.filter(r => r.imp).length, k: d.rows.filter(r => r.imp).map(r => r.imp.k), d }; });
  ok('保存データに目印（imp）が入る', saved.n === 5 && saved.k.join() === 'mail,mail,pdf,ocr,case', saved.k);
  await p.evaluate(d => { window.qpNewQuote(); window._applyQuoteData(d); if (window.renderSubconGroups) window.renderSubconGroups(); }, saved.d);
  await p.waitForTimeout(800);
  const again = await p.evaluate(() => [...document.querySelectorAll('#tableBody tr.row-imported')].length);
  ok('開き直しても目印が残る', again === 5, again);
  if (!phone) {
    // 押すと確認して外せる
    await p.evaluate(v1 => { const tr = [...document.querySelectorAll('#tableBody tr.row-imported')].find(t => t.querySelector('[data-field="nm"]').value === 'THC'); window.__thc = tr.id; tr.querySelector(v1 ? '.row-imp-tag' : '.ca-imp').click(); }, v1);
    await p.waitForSelector('.confirm-dialog', { timeout: 4000 });
    const ct = await p.evaluate(() => document.querySelector('.confirm-dialog').textContent);
    ok('押すと確認画面（目印を外しますか）', /取り込みの目印を外しますか/.test(ct) && /行の中身は変わりません/.test(ct), ct);
    await p.click('.confirm-dialog .confirm-actions button:not(.btn-cancel)'); await p.waitForTimeout(400);
    const after = await p.evaluate(v1 => { const tr = document.getElementById(window.__thc); return { cls: tr.classList.contains('row-imported'), tag: !!tr.querySelector(v1 ? '.row-imp-tag' : '.ca-imp'), save: window.gatherAllData().rows.filter(r => r.imp).length }; }, v1);
    ok('外すと目印が消え、保存データからも消える', !after.cls && !after.tag && after.save === 4, after);
  }
  ok('JS エラーなし', !errs.length, errs);
  console.log(fails ? `FAIL ${fails}` : 'ALL PASS');
  await b.close(); srv.close(); process.exitCode = fails ? 1 : 0;
})();
