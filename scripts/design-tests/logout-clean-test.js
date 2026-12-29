// ログアウトしたら、ログイン中に見た情報を画面とこの端末から消す（2026-12・js/logout-clean.js・cloud.js cloudLogout）。
//   偽の Supabase（phone-layout-sweep と同じ形）に、ログアウトで SIGNED_OUT を送る作りを足して確かめる：
//   ①［ログアウト］でページが読み直され、見ていた案件名が画面から消える・控え（localStorage／sessionStorage／IndexedDB）が消え、画面の好みは残る
//   ②この端末だけの下書きがあると、ログアウトの前に件数つきで確かめる（やめる→ログインのまま・ログアウトする→下書きも消える）
//   ③ほかのタブでログアウトした（SIGNED_OUT が届いた）ときも読み直して控えを消す（下書きは残す）
// 使い方: node scripts/design-tests/logout-clean-test.js
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'phone-layout-sweep.js'), 'utf8');
const FAKE = eval(src.slice(src.indexOf('const FAKE = ') + 13, src.indexOf('// 画面の中を調べる')).trim().replace(/;$/, ''));
// ログアウトの状態（fake.out）をページの読み直しのあとも覚え、signOut で SIGNED_OUT を送る
const AUTH = () => {
  const orig = window.supabase.createClient, cbs = [];
  const out = () => localStorage.getItem('fake.out') === '1';
  const user = { id: 'u1', email: 'me@x.com', user_metadata: { full_name: '自分' } };
  window.__fireOut = () => { localStorage.setItem('fake.out', '1'); cbs.slice().forEach(cb => cb('SIGNED_OUT', null)); };
  window.supabase = { createClient: (...a) => {
    const c = orig(...a);
    c.auth = {
      getSession: () => Promise.resolve({ data: { session: out() ? null : { user } } }),
      onAuthStateChange(cb) { cbs.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
      signInWithOAuth() { return Promise.resolve({}); },
      signOut() { window.__signOuts = (window.__signOuts || 0) + 1; window.__fireOut(); return Promise.resolve({ error: null }); },
    };
    return c;
  } };
};
let fail = 0;
const ok = (l, c) => { console.log((c ? '✓ ' : '✗ ') + l); if (!c) fail++; };

(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?theme=industry`;
  const b = await chromium.launch({ args: ['--no-sandbox'] });
  const W = Number(process.env.W) || 1400;
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(FAKE, []);
  await ctx.addInitScript(AUTH);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  const loginAgain = async () => { if (!/^http/.test(p.url())) await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.evaluate(() => localStorage.removeItem('fake.out')); await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500); };
  const seed = () => p.evaluate(async () => {
    localStorage.setItem('opsMailReadCache_v1', '{"me@x.com":{"q:B1":1}}');
    localStorage.setItem('fwd.quoteOwner_v1', '{"name":"輸出FCL案件"}');
    localStorage.setItem('omcOlPend_v1', '{"q:B1":{"s":"件名"}}');
    localStorage.setItem('omcDrafts_v1', JSON.stringify({ 'q:B1': { at: Date.now(), cl: 1, subject: 'クラウドに写した下書き' } }));
    localStorage.setItem('quoteColVis_v1', '{"keep":1}');   // 画面の好み（残す）
    sessionStorage.setItem('rsUses_v1', '{"rows":[1]}');
    await new Promise(res => { const q = indexedDB.open('fwdQuoteListCache', 1); q.onupgradeneeded = () => q.result.createObjectStore('lists'); q.onsuccess = () => { q.result.close(); res(); }; q.onerror = res; });
  });
  const state = () => p.evaluate(async () => ({
    loggedIn: typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn(),
    text: document.body.innerText,
    ls: Object.keys(localStorage), ss: Object.keys(sessionStorage),
    idb: indexedDB.databases ? (await indexedDB.databases()).map(d => d.name) : [],
    nav: performance.getEntriesByType('navigation')[0].name,
  }));

  // ① ［ログアウト］
  await loginAgain();
  await p.evaluate(() => window.switchTab && window.switchTab('ops')); await p.evaluate(() => window.lazyLoad && window.lazyLoad('ops')).catch(() => {}); await p.waitForTimeout(3000);
  let s = await state();
  ok('ログイン中は進行管理に案件名が見えている', s.loggedIn && /サンプル商事/.test(s.text));
  await seed();
  await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }), p.evaluate(() => window.cloudLogout())]);
  await p.waitForTimeout(2500);
  s = await state();
  ok('ログアウトでページが読み直され、ログインしていない', !s.loggedIn);
  ok('見ていた案件名が画面から消えた', !/サンプル商事/.test(s.text));
  ok('読み直したアドレスに # が付かない', !/#/.test(s.nav));
  ok('新着メールの読んだ記録・タブの印・Outlook の返信中が消えた', !['opsMailReadCache_v1', 'fwd.quoteOwner_v1', 'omcOlPend_v1'].some(k => s.ls.includes(k)));
  ok('クラウドに写したメールの下書きの控えが消えた', !s.ls.includes('omcDrafts_v1'));
  ok('sessionStorage の控え（リマークの使用記録）が消えた', !s.ss.includes('rsUses_v1'));
  ok('見積一覧の控え（IndexedDB）が消えた', !s.idb.includes('fwdQuoteListCache'));
  ok('画面の好み（列の表示）は残る', s.ls.includes('quoteColVis_v1'));

  // ② 下書きがあるとき
  await loginAgain();
  await p.evaluate(() => localStorage.setItem('quoteIdleDrafts_v1', JSON.stringify({ B1: { at: Date.now(), by: 'me@x.com', data: { fields: {} } } })));
  p.evaluate(() => window.cloudLogout());
  await p.waitForSelector('.confirm-overlay', { state: 'visible' }).catch(() => {});
  const dlg = await p.evaluate(() => { const o = document.querySelector('.confirm-overlay'); return o ? o.innerText : ''; });
  ok('下書きがあると、ログアウトの前に件数つきで確かめる', /見積の未保存の下書き 1件/.test(dlg));
  await p.evaluate(() => { const bt = [...document.querySelectorAll('.confirm-overlay button')].find(x => /やめる/.test(x.textContent)); bt && bt.click(); });
  await p.waitForTimeout(800);
  s = await state();
  ok('［やめる］ならログインのまま・下書きも残る', s.loggedIn && s.ls.includes('quoteIdleDrafts_v1') && !(await p.evaluate(() => window.__signOuts)));
  p.evaluate(() => window.cloudLogout());
  await p.waitForSelector('.confirm-overlay', { state: 'visible' }).catch(() => {});
  await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }), p.evaluate(() => { const bt = [...document.querySelectorAll('.confirm-overlay button')].find(x => /ログアウトする/.test(x.textContent)); bt && bt.click(); })]);
  await p.waitForTimeout(2000);
  s = await state();
  ok('［ログアウトする］で下書きも消えて読み直す', !s.loggedIn && !s.ls.includes('quoteIdleDrafts_v1'));

  // ③ ほかのタブでログアウトした
  await loginAgain();
  await p.evaluate(() => window.switchTab && window.switchTab('ops')); await p.evaluate(() => window.lazyLoad && window.lazyLoad('ops')).catch(() => {}); await p.waitForTimeout(3000);
  await seed();
  await p.evaluate(() => localStorage.setItem('quoteIdleDrafts_v1', JSON.stringify({ B1: { at: Date.now(), by: 'me@x.com', data: { fields: {} } } })));
  await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }), p.evaluate(() => window.__fireOut())]);
  await p.waitForTimeout(2500);
  s = await state();
  ok('ほかのタブでログアウト：読み直して案件名が消える', !s.loggedIn && !/サンプル商事/.test(s.text));
  ok('ほかのタブでログアウト：控えは消え、下書きは残る', !s.ls.includes('opsMailReadCache_v1') && !s.idb.includes('fwdQuoteListCache') && s.ls.includes('quoteIdleDrafts_v1'));

  const bad = errs.filter(e => !/Failed to fetch|NetworkError|net::/.test(e));
  ok('ページのエラーなし' + (bad.length ? '：' + bad.slice(0, 3).join(' / ') : ''), !bad.length);
  await b.close(); srv.close();
  console.log(fail ? `\n✗ ${fail} 件 失敗` : '\n✓ すべて成功');
  process.exit(fail ? 1 : 0);
})();
