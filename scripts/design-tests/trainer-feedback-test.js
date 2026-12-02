// 🎓 AI トレーナーから ご意見・要望／不具合 を送る入口の試験（送信はしない・フォームが開くまで）
//   node scripts/design-tests/trainer-feedback-test.js   （THEME=classic／W=390 も）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(x))); };
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const theme = process.env.THEME === 'classic' ? '?theme=classic' : '';
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html${theme}`;
  const W = +process.env.W || 1400;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  await ctx.route('**/functions/v1/ai-trainer', async (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    if (body.action === 'status') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ready: true }) });
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, answer: '右上の「PDF」を押します。', chapters: [], lesson: '', usage: { model: 'claude-opus-5-5', input: 1500, output: 200, cacheRead: 0, cacheWrite: 0, total: 1700, usd: 0.01 }, logged: true }) });
  });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  const fbOpen = () => p.evaluate(() => { const o = document.getElementById('fbOverlay'); return !!o && getComputedStyle(o).display !== 'none' && o.classList.contains('open') || (o && o.offsetParent !== null); });

  await p.evaluate(() => window.trainerOpen('ask'));
  await p.waitForTimeout(300);
  ok('パネルに「ご意見・要望を送る」「不具合を伝える」', await p.evaluate(() => !!document.querySelector('#trnPanel [data-trn="idea"]') && !!document.querySelector('#trnPanel [data-trn="bug"]')), null);
  await p.click('#trnPanel [data-trn="idea"]');
  await p.waitForTimeout(300);
  ok('ご意見：パネルが閉じてアイデアのフォームが開く', await p.evaluate(() => document.getElementById('trnPanel').hidden && /アイデア/.test(document.getElementById('fbHeadTitle').textContent) && window.fbIsIdeaMode()), null);
  ok('フォームが見えている', await fbOpen(), null);
  await p.evaluate(() => window.closeFeedback && window.closeFeedback());
  await p.waitForTimeout(200);

  await p.evaluate(() => window.trainerOpen('ask'));
  await p.click('#trnPanel [data-trn="bug"]');
  await p.waitForTimeout(300);
  ok('不具合：バグ報告のフォームが開く', await p.evaluate(() => !window.fbIsIdeaMode() && document.querySelector('#fbForm input[name="fbCategory"][value="バグ報告"]').checked), null);
  await p.evaluate(() => window.closeFeedback && window.closeFeedback());
  await p.waitForTimeout(200);

  await p.evaluate(() => window.trainerAsk('保存のしかたが分からない'));
  await p.waitForTimeout(800);
  ok('答えの下に「解決しなかったら → ご意見・要望として送る」', await p.evaluate(() => !!document.querySelector('#trnLog .trn-ai [data-trn-fb]')), null);
  await p.click('#trnLog [data-trn-fb]');
  await p.waitForTimeout(400);
  const why = await p.evaluate(() => document.getElementById('fbIdeaWhy').value);
  ok('質問の文が「困っていること」に下書きされる', /保存のしかたが分からない/.test(why) && /AI トレーナー/.test(why), why);
  ok('下書きは自分で直せる（入力欄）', await p.evaluate(() => !document.getElementById('fbIdeaWhy').readOnly), null);
  await p.evaluate(() => window.closeFeedback && window.closeFeedback());
  await p.waitForTimeout(200);

  // ---- 使った量（トークン）----
  await p.evaluate(() => {
    window.CLOUD_CONFIG = Object.assign({}, window.CLOUD_CONFIG, { url: window.CLOUD_CONFIG?.url || 'https://example.supabase.co', publishableKey: 'pk' });
    window.cloudGetClient = () => ({ auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) },
      rpc: async (n) => n === 'ai_usage_summary' ? { data: { ok: true, today: { n: 1, usd: 0.01 }, month: { n: 3, usd: 0.05 }, mine: { n: 2, usd: 0.03 }, all: { n: 9, usd: 0.2, rows: 4 }, byAction: { ask: { n: 2, usd: 0.02 }, read: { n: 1, usd: 0.03 } }, byUser: [] }, error: null } : { data: null, error: { message: 'x' } } });
  });
  await p.evaluate(() => window.trainerAsk('PDF の出し方は？'));
  await p.waitForTimeout(900);
  const use = await p.evaluate(() => [...document.querySelectorAll('#trnLog .trn-use')].map(e => e.textContent));
  ok('答えの下にその回のトークン数と料金の目安', use.some(t => /1,700 トークン/.test(t) && /\$/.test(t)), use);
  ok('この画面の合計を数える', await p.evaluate(() => window.trainerUsage().n === 1 && window.trainerUsage().total === 1700), null);
  await p.click('#trnPanel [data-trn-tab="usage"]');
  await p.waitForTimeout(500);
  const u = await p.evaluate(() => document.getElementById('trnUsage').innerText);
  ok('「📊 使った量」タブ：今回の分', /1 回/.test(u) && /1,700 トークン/.test(u), u);
  ok('「📊 使った量」タブ：AI トレーナーの今月の合計（チーム全体）', /2 回/.test(u), u);
  ok('「📊 使った量」タブ：AI 全体の内訳（OCR も含む）', /AI 全体の料金/.test(u) && /AI トレーナー/.test(u), u);
  ok('ページのエラーなし', !errs.length, errs);
  console.log(`\ntrainer-feedback: PASS=${pass} FAIL=${fail}`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
