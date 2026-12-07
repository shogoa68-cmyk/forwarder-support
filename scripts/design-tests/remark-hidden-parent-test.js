// 「👁 見積書に出さない」にした明細の下のリマーク（子リマーク）は、御見積書・プレビュー・Excel/CSV・メール本文に出さない。架空データ・外部接続なし。
//   node scripts/design-tests/remark-hidden-parent-test.js        （THEME=1 で Industry）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {} });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); p.setDefaultTimeout(10000);
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(1200);
  const ids = () => p.evaluate(() => [...document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])')].map(t => t.id.replace('row-', '')));
  await p.evaluate(() => { window.addRow(); }); await p.waitForTimeout(300);
  const [A, B] = await ids();
  const set = (id, f, v) => p.evaluate(([i, v]) => { const el = document.getElementById(i); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, [f + '-' + id, String(v)]);
  await set(A, 'nm', 'PICK UP'); await set(A, 'pq', '1'); await set(A, 'pp', '350');
  await set(B, 'nm', 'THC'); await set(B, 'pq', '1'); await set(B, 'pp', '1000');
  // 両方の明細の下にリマークを付ける
  await p.evaluate(([a, b]) => {
    window.insertRemarkRow(a); window.insertRemarkRow(b);
    const rs = [...document.querySelectorAll('#tableBody tr[data-type="remark"]')];
    const put = (tr, v) => { const i = tr.querySelector('.remark-row-input'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
    rs.forEach(tr => put(tr, tr.dataset.parentId === String(a) ? 'HIDDENNOTE-A' : 'VISIBLENOTE-B'));
  }, [A, B]);
  await p.waitForTimeout(300);
  const pids = await p.evaluate(() => [...document.querySelectorAll('#tableBody tr[data-type="remark"]')].map(t => t.dataset.parentId));
  ok('リマーク 2 行がそれぞれの明細に付いている', pids.length === 2 && pids.includes(String(A)) && pids.includes(String(B)), pids);
  const pdfText = () => p.evaluate(() => { const d = document.createElement('div'); d.innerHTML = window.buildQuoteDocHTML(); return d.textContent; });
  let t = await pdfText();
  ok('非表示にする前は両方のリマークが御見積書に出る', t.includes('HIDDENNOTE-A') && t.includes('VISIBLENOTE-B'));
  // A を 👁 見積書に出さない
  await p.evaluate(id => window.toggleRowHideQuoteById('row-' + id), A); await p.waitForTimeout(300);
  const hid = await p.evaluate(() => window.collectAllRows().filter(r => r._type === 'remark').map(r => [r.text, !!r._hideQuote]));
  ok('collectAllRows：非表示の明細のリマークだけ _hideQuote', JSON.stringify(hid) === JSON.stringify([['HIDDENNOTE-A', true], ['VISIBLENOTE-B', false]]), hid);
  t = await pdfText();
  ok('御見積書：非表示の明細のリマークは出ない・もう一方は出る', !t.includes('HIDDENNOTE-A') && t.includes('VISIBLENOTE-B') && !t.includes('PICK UP'));
  // メール本文
  await p.evaluate(() => { window.__clip = ''; navigator.clipboard.writeText = s => { window.__clip = s; return Promise.resolve(); }; });
  await p.evaluate(() => window.copyQuoteEmail()); await p.waitForTimeout(400);
  const mail = await p.evaluate(() => window.__clip || '');
  ok('メール本文：非表示の明細のリマークは出ない', !!mail && !mail.includes('HIDDENNOTE-A') && mail.includes('VISIBLENOTE-B'), mail.slice(0, 300));
  // 社内チェック表（プレビュー）
  await p.evaluate(() => window.openPreviewDirect && window.openPreviewDirect()); await p.waitForTimeout(600);
  const pv = await p.evaluate(() => (document.getElementById('previewOverlay') || {}).textContent || '');
  ok('プレビュー：非表示の明細のリマークは出ない', !pv.includes('HIDDENNOTE-A') && pv.includes('VISIBLENOTE-B'));
  await p.evaluate(() => window.closePreview && window.closePreview());
  // 戻すと出る
  await p.evaluate(id => window.toggleRowHideQuoteById('row-' + id), A); await p.waitForTimeout(300);
  t = await pdfText();
  ok('明細を見積書に戻すとリマークも戻る', t.includes('HIDDENNOTE-A'));
  // 保存して開き直したあと（以前はここで親とのつながりが消え、非表示の明細のリマークが出ていた）
  await p.evaluate(() => { const d = window.gatherAllData(); window._applyQuoteData(JSON.parse(JSON.stringify(d))); });
  await p.waitForTimeout(500);
  const pids2 = await p.evaluate(() => [...document.querySelectorAll('#tableBody tr[data-type="remark"]')].map(t => [t.querySelector('.remark-row-input').value, !!t.dataset.parentId]));
  ok('開き直したあともリマークは明細につながっている', pids2.length === 2 && pids2.every(x => x[1]), pids2);
  const [A2] = await ids();
  await p.evaluate(id => window.toggleRowHideQuoteById('row-' + id), A2); await p.waitForTimeout(300);
  t = await pdfText();
  ok('開き直したあと：非表示の明細のリマークは御見積書に出ない', !t.includes('HIDDENNOTE-A') && t.includes('VISIBLENOTE-B'));
  // 明細に付けていないリマーク（表の先頭）は、開き直しても明細につながらない
  await p.evaluate(() => { const d = window.gatherAllData(); d.rows.unshift({ _type: 'remark', text: 'TOPNOTE', internal: false, child: 0 }); window._applyQuoteData(d); });
  await p.waitForTimeout(500);
  const top = await p.evaluate(() => { const tr = [...document.querySelectorAll('#tableBody tr[data-type="remark"]')].find(t => t.querySelector('.remark-row-input').value === 'TOPNOTE'); return tr ? (tr.dataset.parentId || '') : null; });
  ok('明細に付けていないリマークはつながらない', top === '', top);
  ok('JS エラーなし', errs.length === 0, errs);
  await b.close(); srv.close();
  console.log('\nFAIL=' + fails); process.exit(fails ? 1 : 0);
})();
