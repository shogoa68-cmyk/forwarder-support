// 📘 AI を使うときの注意：マニュアルの章と、各 AI 機能の画面からのリンク・注意書き
//   node scripts/design-tests/ai-safety-test.js   （THEME=1 で Industry・W=390 でスマホ幅）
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
  const ctx = await b.newContext({ viewport: { width: Number(process.env.W) || 1400, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript((theme) => { try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('forwarderTheme_v1', JSON.stringify(theme ? { site: true, doc: true } : { site: false, doc: false })); } catch (e) {} }, !!process.env.THEME);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);

  const chap = await p.evaluate(() => (window.manualChapters ? window.manualChapters() : []).find(c => c.id === 'ai-safety'));
  ok('マニュアルに「AI を使うときの注意」の章がある', !!chap && /AI を使うときの注意/.test(chap.title), chap && chap.title);
  ok('章に 6 つの約束と「AI整形用プロンプト」の注意', !!chap && /自分の目で確かめる/.test(chap.html) && /送ってはいけない/.test(chap.html) && /伏せ字をしません/.test(chap.html), null);
  const shown = () => p.evaluate(() => document.getElementById('tab-manual')?.classList.contains('active') && /AI を使うときの注意/.test(document.querySelector('#manMain h1, #manMain h2')?.textContent || document.querySelector('#manMain')?.textContent || ''));

  // メール取込：AI整形用プロンプトの注意
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(700);
  await p.evaluate(() => window.openEmailImport()); await p.waitForTimeout(300);
  ok('メール取込：プロンプトのボタンの下に注意（外部の AI に貼る前に消す）', await p.evaluate(() => { const w = document.querySelector('#emailImportBox .ei-ai-warn'); return !!w && w.offsetParent !== null && /伏せ字をしない/.test(w.textContent); }), null);
  await p.evaluate(() => document.querySelector('#emailImportBox .ei-ai-warn .ai-safe-link').click()); await p.waitForTimeout(500);
  ok('リンクを押すと取込の画面を閉じてマニュアルの章を開く', await shown() && !(await p.evaluate(() => { const m = document.getElementById('emailImportModal'); return m && getComputedStyle(m).display !== 'none' && m.classList.contains('open'); })), null);

  // 画像を AI で読む
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(500);
  await p.evaluate(() => window.aiOcrOpen && window.aiOcrOpen()); await p.waitForTimeout(400);
  ok('画像を AI で読む：まちがえることがある注意とリンク', await p.evaluate(() => !!document.querySelector('#aoModal .ai-safe-note .ai-safe-link')), null);
  await p.evaluate(() => document.querySelector('#aoModal .ai-safe-link').click()); await p.waitForTimeout(500);
  ok('リンクを押すと画像の画面を閉じて章を開く', await shown() && !(await p.evaluate(() => document.getElementById('aoModal')?.classList.contains('open'))), null);

  // AI トレーナー
  await p.evaluate(() => window.trainerOpen && window.trainerOpen('ask')); await p.waitForTimeout(400);
  ok('AI トレーナー：注意とリンク', await p.evaluate(() => /まちがえる/.test(document.querySelector('#trnPanel .trn-note')?.textContent || '') && !!document.querySelector('#trnPanel .trn-note .ai-safe-link')), null);
  await p.evaluate(() => document.querySelector('#trnPanel .trn-note .ai-safe-link').click()); await p.waitForTimeout(500);
  ok('リンクを押すとトレーナーを閉じて章を開く', await shown() && (await p.evaluate(() => document.getElementById('trnPanel').hidden)), null);

  // そのほかの AI が絡む画面
  ok('危険品の AI 取り込み：注意とリンク', await p.evaluate(() => !!document.querySelector('.hz-ai-warn .ai-safe-link')), null);
  ok('不具合報告の「AI用にコピー」：注意とリンク', await p.evaluate(() => /お客様名/.test(document.querySelector('.fbr-ai-note')?.textContent || '') && !!document.querySelector('.fbr-ai-note .ai-safe-link')), null);
  await p.evaluate(() => window.switchCategory && window.switchCategory('industry')); await p.waitForTimeout(600);
  ok('業界ニュース分析：要約は AI が作ったという注意とリンク', await p.evaluate(() => /AI（Claude）/.test(document.querySelector('#tab-industry .in-ai-note')?.textContent || '') && !!document.querySelector('#tab-industry .in-ai-note .ai-safe-link')), null);
  const src = await p.evaluate(async () => (await (await fetch('js/quote/email-import.js')).text()));
  ok('AI からのルールの案・AI が読んだ行に注意がある（コード）', /AI が過去の評価から作った案/.test(src) && /AI が読んだ結果です/.test(src), null);
  ok('JS エラーなし', errs.length === 0, errs);
  console.log(out.join('\n'));
  const f = out.filter(s => s.startsWith('FAIL')).length;
  console.log(`ai-safety: PASS=${out.length - f} FAIL=${f}`);
  await b.close(); srv.close(); process.exit(f ? 1 : 0);
})();
