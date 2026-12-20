// 見積の明細で 1 文字打ったとき、画面全体の見た目を計算し直さないこと（2026-12・軽量化 D）。
//   以前は cost-a.css の `.quote-cmdbar:has(> .ca-sel:not([hidden])) > :not(.ca-sel)` のせいで、表のどこかの文字が変わるたびに
//   body の中の全部の部品の見た目を計算し直していた（50 行で 1 文字打つと、スマホ相当で約 0.5 秒）。
//   右の「費用のツリー」（#qspSectionDigest）が見えているかを毎回 getClientRects() で確かめていたのも、その場で配置の計算をさせていた。
//   node scripts/design-tests/type-perf-test.js   （W=390 でも）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const W = +process.env.W || 1400;
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fbFabHintDone_v1', '1'); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(URL); await p.waitForTimeout(700);
  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(800);
  await p.evaluate(() => { if (window.editorV2Go) window.editorV2Go(4, true); }); await p.waitForTimeout(300);
  await p.evaluate(() => { for (let i = 0; i < 20; i++) { if (i) window.addRow(); const trs = [...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')]; const tr = trs[trs.length - 1]; const f = (n, x) => { const e = tr.querySelector(`[data-field="${n}"]`); if (!e) return; e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }; f('sv', 'SV' + (i % 3)); f('nm', '項目' + i); f('pq', '2'); f('pp', '1000'); f('mk', '100'); } });
  await p.waitForTimeout(1200);
  const total = await p.evaluate(() => document.getElementsByTagName('*').length);

  // 1 文字打つ間のブラウザの記録（見た目の計算のやり直し）を取る
  const c = await ctx.newCDPSession(p);
  const ev = []; c.on('Tracing.dataCollected', d => ev.push(...d.value));
  await c.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline.invalidationTracking', transferMode: 'ReportEvents' });
  for (let k = 0; k < 3; k++) {
    await p.evaluate(async k => { const tr = [...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')][4 + k]; const e = tr.querySelector('[data-field="pp"]'); e.value = String(1200 + k); e.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); }, k);
    await p.waitForTimeout(200);
  }
  const done = new Promise(r => c.once('Tracing.tracingComplete', r)); await c.send('Tracing.end'); await done;
  const wide = ev.filter(e => /StyleInvalidatorInvalidationTracking/.test(e.name) && /subtree/.test(((e.args || {}).data || {}).reason || '') && /^(BODY|HTML|TABLE|TBODY|DIV id='app'|DIV id='tab-quote-make')/.test((((e.args || {}).data || {}).nodeName || '')))
    .map(e => ({ node: e.args.data.nodeName.slice(0, 30), sel: (e.args.data.selectors || []).map(s => s.selector).join(' ; ').slice(0, 160) }));
  ok('1 文字打っても、画面全体（body・表）の見た目をまとめて計算し直さない', wide.length === 0, wide.slice(0, 4));
  const recalc = ev.filter(e => e.name === 'UpdateLayoutTree' && e.ph === 'X').map(e => (e.args && (e.args.elementCount || (e.args.endData || {}).elementCount)) || 0);
  const maxEl = Math.max(0, ...recalc);
  ok(`1 回の見た目の計算で扱う部品が全体の 3 割未満（最大 ${maxEl} 個／全体 ${total} 個）`, maxEl < total * 0.3, { maxEl, total });
  const calls = await p.evaluate(async () => {
    const d = document.getElementById('qspSectionDigest'); if (!d || d.getClientRects().length) return 'open';
    let n = 0; const orig = d.getClientRects; d.getClientRects = function () { n++; return orig.call(this); };
    const tr = [...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')][9]; const e = tr.querySelector('[data-field="pp"]'); e.value = '1333'; e.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 200)); delete d.getClientRects; return n;
  });
  ok('費用のツリーが閉じているとき、見えるかを毎回その場の配置の計算（getClientRects）で確かめない', calls === 0 || calls === 'open', calls);

  // 選んだ行の帯：選んでいる間は操作の行の代わりに出る（:has() をやめてクラスにした）
  const selOn = await p.evaluate(async () => {
    const chk = document.querySelector('#tableBody tr.ca-row .row-select-chk'); if (!chk) return null;
    chk.checked = true; chk.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 250));
    const s = document.getElementById('caSel'), bar = s && s.parentElement, main = document.querySelector('#tableWrap .quote-cmdbar .cmdbar-main');
    const r = { sel: !!s && !!s.getClientRects().length, cls: !!bar && bar.classList.contains('ca-sel-open'), mainHidden: !main || !main.getClientRects().length };
    chk.checked = false; chk.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 250));
    r.after = { cls: !!bar && bar.classList.contains('ca-sel-open'), mainBack: !main || !!main.getClientRects().length };
    return r;
  });
  ok('行を選ぶと帯が出て、操作の行は隠れる', selOn && selOn.sel && selOn.cls && selOn.mainHidden, selOn);
  ok('選択を外すと操作の行が戻る', selOn && !selOn.after.cls && selOn.after.mainBack, selOn);

  // 閉じている間に変えた明細も、右の引き出しを開くと費用のツリーに出る
  if (W >= 1000) {
    await p.evaluate(() => { const tr = [...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')][2]; const e = tr.querySelector('[data-field="nm"]'); e.value = 'あとで見える品名'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
    await p.waitForTimeout(300);
    await p.evaluate(() => window.qrcOpen('digest'));
    await p.waitForTimeout(600);
    const dig = await p.evaluate(() => { const d = document.getElementById('qspSectionDigest'); return d ? { vis: !!d.getClientRects().length, has: d.textContent.includes('あとで見える品名'), stale: d.dataset.stale } : null; });
    ok('右の引き出しを開くと、閉じている間の変更が費用のツリーに出る', dig && dig.vis && dig.has, dig);
  }
  ok('ページのエラーなし', errs.length === 0, errs.slice(0, 3));
  console.log(fails ? 'FAIL=' + fails : 'すべて合格');
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
