// 社内メモの「常に前面」小窓（Document Picture-in-Picture）の試験（2026-12）
//   本物の PiP は自動操作できないため、requestWindow を別ウィンドウ（window.open）に差し替える。
//   小窓は 1 ページに 1 つまで＝新しく開くと前の小窓は閉じる、も再現する。
//   node scripts/design-tests/memo-pip-test.js   （THEME=1 Industry・EDITOR=v1）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
let fails = 0; const ok = (n, c, x) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(x))); };
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const ed = process.env.EDITOR || 'v2';
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=${ed}${process.env.THEME ? '&theme=' + process.env.THEME : ''}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 1500, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fbFabHintDone_v1', '1'); localStorage.removeItem('memoPipSize_v1'); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(800);

  // 未対応のブラウザ
  await p.evaluate(() => { window.__toasts = []; window.quoteShowToast = m => window.__toasts.push(m); try { Object.defineProperty(window, 'documentPictureInPicture', { value: undefined, configurable: true }); } catch (e) {} });
  await p.evaluate(() => window.memoPipToggle()); await p.waitForTimeout(200);
  ok('未対応のブラウザでは Chrome／Edge で使える旨の案内', await p.evaluate(() => window.__toasts.some(t => /Chrome|Edge/.test(t))));
  ok('「⋯」メニューに「社内メモを常に前面に出す」', await p.evaluate(() => /社内メモを常に前面/.test(document.querySelector('#tbMenuMore [data-memo-pip-btn]')?.textContent || '')));
  ok('付箋の見出しに［🪟 前面］', await p.evaluate(() => !!document.querySelector('#qfMemoFloatHead [data-memo-pip-btn]')));

  // PiP の代わり：別ウィンドウ（前の小窓は閉じる＝1 ページに 1 つ）
  await p.evaluate(() => {
    Object.defineProperty(window, 'documentPictureInPicture', { configurable: true, value: { requestWindow: async o => {
      const prev = window.__pipW; if (prev && !prev.closed) { prev.dispatchEvent(new Event('pagehide')); prev.close(); }
      const w = window.open('', '_blank', `width=${o.width},height=${o.height}`); w.document.open(); w.document.write('<!doctype html><html><head></head><body></body></html>'); w.document.close(); window.__pipW = w; return w;
    } } });
  });
  const memo = v => p.evaluate(v => { const m = document.getElementById('qf-memo'); m.value = v; m.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  await memo('神戸→ハイフォン 定期\n担当：田中さんへ確認済み');
  // 付箋を開いてから小窓へ
  await p.evaluate(() => window.toggleMemoFloat()); await p.waitForTimeout(150);
  const [pop] = await Promise.all([ctx.waitForEvent('page'), p.evaluate(() => document.querySelector('#qfMemoFloatHead [data-memo-pip-btn]').click())]);
  await p.waitForTimeout(400);
  ok('小窓が開き、メモの中身が出る', (await pop.evaluate(() => document.getElementById('mpTa').value)) === '神戸→ハイフォン 定期\n担当：田中さんへ確認済み');
  ok('見出しに案件名（1 行目）', /神戸→ハイフォン/.test(await pop.evaluate(() => document.getElementById('mpCase').textContent)));
  ok('「🔒 社内だけ」の札', /社内だけ/.test(await pop.evaluate(() => document.body.textContent)));
  ok('画面の中の付箋は閉じる（2 か所で打たない）', await p.evaluate(() => document.getElementById('qfMemoFloat').hasAttribute('hidden')));
  ok('入口のボタンが「開いている」表示', await p.evaluate(() => window.memoPipIsOpen() && document.querySelector('#tbMenuMore [data-memo-pip-btn]').getAttribute('aria-pressed') === 'true'));

  // 小窓で打つ → 元のメモへ
  await pop.evaluate(() => { const t = document.getElementById('mpTa'); t.value += '\n12/5 カット'; t.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.waitForTimeout(150);
  ok('小窓で打った文字が元のメモ欄に入る', /12\/5 カット$/.test(await p.evaluate(() => document.getElementById('qf-memo').value)));
  // 元のメモを変える → 小窓へ
  await memo('別の案件のメモ');
  await p.waitForTimeout(200);
  ok('元のメモを変えると小窓も変わる', (await pop.evaluate(() => document.getElementById('mpTa').value)) === '別の案件のメモ');
  // 閲覧中は読むだけ
  await p.evaluate(() => document.getElementById('tab-quote-make').classList.add('qmode-view')); await p.waitForTimeout(1200);
  ok('閲覧中は読むだけ・案内つき', await pop.evaluate(() => document.getElementById('mpTa').readOnly && /閲覧中/.test(document.getElementById('mpNote').textContent) && !document.getElementById('mpNote').hidden));
  await pop.evaluate(() => { const t = document.getElementById('mpTa'); t.value = 'XX'; t.dispatchEvent(new Event('input', { bubbles: true })); });
  ok('閲覧中は元のメモを書き換えない', (await p.evaluate(() => document.getElementById('qf-memo').value)) === '別の案件のメモ');
  await p.evaluate(() => document.getElementById('tab-quote-make').classList.remove('qmode-view')); await p.waitForTimeout(1200);
  ok('編集に戻ると書ける', await pop.evaluate(() => !document.getElementById('mpTa').readOnly && document.getElementById('mpNote').hidden));
  // ダッシュボードでは空・案内
  await p.evaluate(() => document.getElementById('tab-quote-make').classList.add('qp-dash')); await p.waitForTimeout(1200);
  ok('ダッシュボードでは「見積を開くと…」の案内・中身は空', await pop.evaluate(() => document.getElementById('mpTa').value === '' && /見積を開く/.test(document.getElementById('mpNote').textContent)));
  await p.evaluate(() => document.getElementById('tab-quote-make').classList.remove('qp-dash')); await p.waitForTimeout(1200);

  // 明細の小窓へ切り替え → その中にメモ欄が開く
  const [pop2] = await Promise.all([ctx.waitForEvent('page'), p.evaluate(() => window.quotePipToggle())]);
  await p.waitForTimeout(500);
  ok('明細の小窓を開くとメモの小窓は閉じる', await p.evaluate(() => !window.memoPipIsOpen() && window.quotePipIsOpen()));
  ok('明細の小窓の中にメモ欄が開いている', await pop2.evaluate(() => document.getElementById('pcMemo').open && document.getElementById('pcMemoTa').value === '別の案件のメモ'));
  await pop2.evaluate(() => { const t = document.getElementById('pcMemoTa'); t.value = '明細の小窓から'; t.dispatchEvent(new Event('input', { bubbles: true })); });
  ok('明細の小窓のメモ欄から元のメモへ書ける', (await p.evaluate(() => document.getElementById('qf-memo').value)) === '明細の小窓から');
  await pop2.evaluate(() => { document.getElementById('pcMemo').open = false; });
  const pages = ctx.pages().length;
  await p.evaluate(() => window.memoPipToggle()); await p.waitForTimeout(300);
  ok('明細の小窓が開いている間は、メモの小窓を新しく開かずメモ欄を開く', ctx.pages().length === pages && await pop2.evaluate(() => document.getElementById('pcMemo').open));
  await pop2.evaluate(() => document.getElementById('pcMemo').open = false); await p.waitForTimeout(100);
  ok('閉じたメモ欄の見出しに 1 行目の要約', /明細の小窓から/.test(await pop2.evaluate(() => document.getElementById('pcMemoPrev').textContent)));

  ok('エラーなし', !errs.length, errs);
  await b.close(); srv.close();
  console.log(fails ? `FAIL=${fails}` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
