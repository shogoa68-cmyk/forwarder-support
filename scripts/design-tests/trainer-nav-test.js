// 🎓 練習（ツアー）の画面の自動切り替え：「次へ」だけで最後まで進めるか（click: は代わりに押す・do: は画面を切り替える）
//   node scripts/design-tests/trainer-nav-test.js     （新画面・Industry）   EDITOR=v1 で旧画面
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(x))); };
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const v1 = process.env.EDITOR === 'v1';
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=${v1 ? 'v1' : 'v2'}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, locale: 'ja-JP' });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  const st = () => p.evaluate(() => ({ step: document.getElementById('trnBStep').textContent, text: document.getElementById('trnBText').textContent, dash: document.getElementById('tab-quote-make').classList.contains('qp-dash'), quote: document.getElementById('tab-quote-make').classList.contains('active'), e2: document.getElementById('tab-quote-make').getAttribute('data-e2'), miss: !document.getElementById('trnBMiss').hidden, active: window.trainerActive() }));
  const next = async (ms) => { await p.evaluate(() => document.querySelector('#trnBubble [data-tour="next"]').click()); await p.waitForTimeout(ms || 1000); };

  // 別の画面（マニュアル）から始めても、見積の一覧へ自動で移る
  await p.evaluate(() => document.querySelector('.cat-btn[aria-controls="tab-manual"]').click());
  await p.evaluate(() => window.trainerStartLesson('first-quote'));
  await p.waitForTimeout(700);
  let s = await st();
  ok('始めると見積の一覧（ダッシュボード）へ自動で移る', s.quote && s.dash && /^1 \//.test(s.step), s);
  await next(900);
  s = await st();
  ok('2 歩目は「次へ（代わりに押す）」の手順', /^2 \//.test(s.step) && await p.evaluate(() => /代わりに押す/.test(document.querySelector('#trnBubble [data-tour="next"]').textContent)), s);
  await next(1200);
  s = await st();
  ok('「次へ」で代わりに押す → 見積の入力画面が開いて 3 歩目へ（未ログインは「ログインせず試す」）', !s.dash && /^3 \//.test(s.step), s);
  await next(1200);
  s = await st();
  ok('4 歩目：① 基本（お客様の欄を囲む）' + (v1 ? '' : '・ステップ①に自動で切り替わる'), /^4 \//.test(s.step) && /お客様/.test(s.text) && !s.miss && (v1 || s.e2 === '1'), s);
  await next(); await next(1300);
  s = await st();
  ok('② ルートの手順へ進むと' + (v1 ? 'その場所へ移る' : '自動でステップ②に切り替わる'), /ルート/.test(s.text) && (v1 || s.e2 === '2') && !s.miss, s);
  const ringOnTarget = await p.evaluate(() => { const r = document.getElementById('trnRing').getBoundingClientRect(); return r.width > 20 && r.height > 10; });
  ok('② の場所が光る枠で囲まれている', ringOnTarget, null);
  // 残りを「次へ」だけで最後まで
  const n = await p.evaluate(() => window.manualLesson('first-quote').steps.length);
  const seen = [];
  for (let i = 0; i < n; i++) { s = await st(); if (!s.active) break; seen.push({ step: s.step, e2: s.e2, miss: s.miss }); await next(1300); }
  ok('「次へ」だけで最後まで進み、練習が終わる', !(await p.evaluate(() => window.trainerActive())), seen);
  if (!v1) ok('③④⑤ のステップにも自動で切り替わった', ['3', '4', '5'].every(k => seen.some(x => x.e2 === k)), seen);
  ok('途中で「見つかりません」が出なかった', seen.every(x => !x.miss), seen);
  // 戻るときは画面を切り替えない（いまの画面のまま）
  await p.evaluate(() => window.trainerStartLesson('first-quote'));
  await p.waitForTimeout(800);
  for (let i = 0; i < 6; i++) await next(1100);
  const before = await st();
  await p.evaluate(() => document.querySelector('#trnBubble [data-tour="prev"]').click()); await p.waitForTimeout(800);
  const after = await st();
  ok('「戻る」では画面を勝手に切り替えない', before.e2 === after.e2 && !after.dash, { before, after });
  await p.keyboard.press('Escape');
  ok('JS エラーなし', errs.length === 0, errs);
  console.log(`trainer-nav: PASS=${pass} FAIL=${fail}`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
