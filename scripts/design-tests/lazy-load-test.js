// 軽量化 C 案（2026-12）：あとから読む組（js/lazy-load.js・index.html の <script type="text/plain" data-lazy>）
//   node scripts/design-tests/lazy-load-test.js
// ・起動したときは組を読んでいない（DOMContentLoaded の時点で window.MANUAL・COUNTRY_RULES が無い）
// ・画面が出たあと、すべての組を読み終わる・エラーが出ない
// ・あとから読む画面（国別の注意点・ファイリング・マニュアル・用語集・業界ニュース・作業フォルダ・サイバーポート・ニュース・進行管理）を開くと中身が出る
// ・進行管理を読んだあと、保存のつなぎ（cloudSaveCurrent の包み）ができている
// ・読み終わる前に開いた画面は「読み込み中…」を出し、読み終わったら中身に変わる（init を呼ぶ）
// ・#view= でその画面から始めても中身が出る
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  let slow = null;   // この正規表現に合うファイルは 2.5 秒遅らせて返す
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split('?')[0]); const f = path.join(root, u);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    const go = () => { r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); };
    if (slow && slow.test(u)) setTimeout(go, 2500); else go();
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  async function page(hash) {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false });
      try { localStorage.setItem('fbFabHintDone_v1', '1'); } catch (e) {}
      document.addEventListener('DOMContentLoaded', () => { window.__atDcl = { manual: !!window.MANUAL, rules: !!window.COUNTRY_RULES }; });
    });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
    await p.goto(BASE + (hash || ''), { waitUntil: 'domcontentloaded' });
    return { ctx, p, errs };
  }
  const text = (p, t) => p.evaluate(t => { const e = document.getElementById('tab-' + t); return e ? e.innerText.trim() : null; }, t);

  // ① ふつうに起動
  {
    const { ctx, p, errs } = await page('');
    await p.waitForFunction(() => window.lazyAll, null, { timeout: 15000 });
    await p.evaluate(() => window.lazyAll());
    const dcl = await p.evaluate(() => window.__atDcl);
    ok('起動したとき（DOMContentLoaded）はマニュアル・国別のデータをまだ読んでいない', dcl && !dcl.manual && !dcl.rules, dcl);
    const st = await p.evaluate(() => window.lazyState());
    ok('画面が出たあと、すべての組を読み終わる（' + Object.keys(st).length + ' 組）', Object.keys(st).length >= 9 && Object.values(st).every(v => v === 'done'), st);
    ok('窓口がそろう（CountryRules・manualOpen・initGlossaryTab・initIndustryNewsTab・salesKitOpen・mlkMount）',
      await p.evaluate(() => !!window.CountryRules && ['manualOpen', 'initGlossaryTab', 'initIndustryNewsTab', 'salesKitOpen', 'mlkMount', 'initWorkFolderTab', 'initCpTestTab', 'initNewsTab', 'filingOpen', 'initOpsTab', 'opsCardHtml', 'opsHomeCounts', 'opsMailOpen'].every(n => typeof window[n] === 'function')));
    for (const t of ['countryrules', 'filing', 'manual', 'glossary', 'industry', 'workfolder', 'cptest', 'news', 'ops']) {
      await p.evaluate(t => switchTab(t), t); await p.waitForTimeout(600);
      const s = await text(p, t);
      const w = await p.evaluate(t => !!document.querySelector('#tab-' + t + ' .lazy-wait'), t);
      // 作業フォルダはログインしていないと自分の「読み込み中…」のまま（元から）なので、字数は見ない
      ok('「' + t + '」を開くと中身が出る（' + (s || '').length + ' 字）', s && !w && (t === 'workfolder' || s.length > 20), (s || '').slice(0, 80));
    }
    ok('進行管理を読んだあと、保存のつなぎ（cloudSaveCurrent の包み）ができている', await p.evaluate(() => !!(window.cloudSaveCurrent && window.cloudSaveCurrent.__opsWrapped)));
    ok('エラーが出ない', errs.length === 0, errs);
    await ctx.close();
  }
  // ② 読み終わる前に開く（データを 2.5 秒遅らせる）
  {
    slow = /data\/(country-rules|manual)\.js$|lazy-(country|manual)\.js$/;
    const { ctx, p, errs } = await page('');
    await p.waitForFunction(() => typeof window.switchTab === 'function' && window.lazyTab, null, { timeout: 15000 });
    await p.waitForTimeout(200);
    await p.evaluate(() => switchTab('countryrules')); await p.waitForTimeout(100);
    const w = await text(p, 'countryrules');
    ok('読み終わる前に開くと「読み込み中…」', /読み込み中…/.test(w || ''), w);
    await p.waitForFunction(() => window.lazyState().country === 'done', null, { timeout: 15000 }); await p.waitForTimeout(500);
    const s = await text(p, 'countryrules');
    ok('読み終わったら中身に変わる（' + (s || '').length + ' 字）', s && s.length > 100 && !/読み込み中…/.test(s), (s || '').slice(0, 80));
    ok('エラーが出ない（遅らせたとき）', errs.length === 0, errs);
    slow = null; await ctx.close();
  }
  // ③ #view= でその画面から始める
  for (const t of ['manual', 'countryrules', 'ops']) {
    const { ctx, p, errs } = await page('#view=' + t);
    await p.waitForFunction(() => window.lazyAll, null, { timeout: 15000 });
    await p.evaluate(() => window.lazyAll()); await p.waitForTimeout(600);
    const s = await text(p, t);
    ok('#view=' + t + ' で始めても中身が出る（' + (s || '').length + ' 字）', s && s.length > (t === 'ops' ? 20 : 100) && !/読み込み中…/.test(s), (s || '').slice(0, 80));
    ok('#view=' + t + '：エラーが出ない', errs.length === 0, errs);
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? `\n${fails} 件失敗` : '\nすべて合格');
  process.exit(fails ? 1 : 0);
})();
