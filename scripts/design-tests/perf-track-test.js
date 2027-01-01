// ⏱ 速さの記録（js/perf-track.js）の確認。偽の Supabase で、起動・画面の切り替え・固まった処理を記録し、
// 中身（入力した文字）を送らないこと・まとめて送ること・未ログインは送らないこと・SQL 未実行で止まることを確かめる。
//   node scripts/design-tests/perf-track-test.js   （W=390 でスマホ幅）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const W = +(process.env.W || 1400), mobile = W <= 600;
  const mk = async (opt) => {
    const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP', hasTouch: mobile, isMobile: mobile });
    await ctx.addInitScript((o) => {
      try { if (o.on) localStorage.setItem('fwd.perfTrackTest', '1'); } catch (e) {}
      window.__rpc = []; window.__perfMissing = !!o.missing;
      const qb = () => { const api = new Proxy({}, { get: (_, k) => k === 'then' ? (res => Promise.resolve({ data: [], error: null }).then(res)) : () => api }); return api; };
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() {} };
      const user = { email: 'me@x.com', user_metadata: { full_name: '自分' } };
      const rpc = (n, a) => {
        if (n === 'get_my_role') return Promise.resolve({ data: 'member', error: null });
        if (n === 'perf_record') { window.__rpc.push(a); return Promise.resolve(window.__perfMissing ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.perf_record' } } : { data: a.p_events.length, error: null }); }
        return Promise.resolve({ data: null, error: null });
      };
      const sess = o.out ? null : { user };
      window.supabase = { createClient: () => ({ from: qb, rpc, channel: () => ch, removeChannel() {}, storage: { from: () => ({}) }, auth: { getSession: () => Promise.resolve({ data: { session: sess } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } } }) };
    }, opt);
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
    await p.goto(URL, { waitUntil: 'load' });
    await p.waitForFunction(() => window.perfTrack, null, { timeout: 10000 });
    await p.waitForTimeout(1500);
    return { ctx, p, errs };
  };

  // ① ふだん（ログイン中）
  {
    const { ctx, p, errs } = await mk({ on: true });
    const st = await p.evaluate(() => window.perfTrack.state());
    ok('ログイン中・試験の印ありで記録が動く', st.enabled && st.loggedIn, st);
    let q = await p.evaluate(() => window.perfTrack.queue());
    ok('起動の時間（dcl・load）を記録', q.some(e => e.k === 'boot' && e.n === 'dcl' && e.ms > 0) && q.some(e => e.k === 'boot' && e.n === 'load'), q);
    ok('switchTab をいちばん外側で包んだ', await p.evaluate(() => !!window.switchTab.__perf));
    await p.evaluate(() => { window.switchTab('calc'); });
    await p.waitForTimeout(300);
    await p.evaluate(() => { window.switchTab('glossary'); });
    await p.waitForTimeout(300);
    await p.evaluate(() => { window.switchTab('calc'); });
    await p.waitForTimeout(300);
    q = await p.evaluate(() => window.perfTrack.queue());
    const tabs = q.filter(e => e.k === 'tab');
    ok('画面の切り替えを記録（初回 first・2 回目 again）', tabs.some(e => e.s === 'calc' && e.n === 'first') && tabs.some(e => e.s === 'calc' && e.n === 'again') && tabs.some(e => e.s === 'glossary'), tabs);
    // わざと 0.3 秒固める（入力欄に文字を入れたあと）
    await p.evaluate(() => { const i = document.createElement('input'); i.id = 'pfT'; document.body.appendChild(i); i.value = 'ひみつ商事 12345'; const t = performance.now(); while (performance.now() - t < 320) {} });
    await p.waitForTimeout(800);
    q = await p.evaluate(() => window.perfTrack.queue());
    ok('0.2 秒以上固まった処理（long）を記録', q.some(e => e.k === 'long' && e.ms >= 200), q.filter(e => e.k === 'long'));
    ok('記録は種類・画面・名前・ミリ秒・端末・名乗りだけ', q.every(e => Object.keys(e).sort().join() === 'a,d,k,ms,n,s'), q[0]);
    ok('入力した文字は記録に入らない', !JSON.stringify(q).includes('ひみつ') && !JSON.stringify(q).includes('12345'));
    ok('名乗りは自動操作なので agent', q.every(e => e.a === 'agent'), q.map(e => e.a));
    ok('端末の種類', q.every(e => e.d === (mobile ? 'phone' : 'pc')), q.map(e => e.d));
    // 確認の窓（confirm）を 1.5 秒開いたままにしても「遅い」と数えない（人が読んでいた時間のため）
    const before = q.length;
    const onDlg = async d => { await new Promise(r => setTimeout(r, 1500)); await d.accept(); };
    p.on('dialog', onDlg);
    await p.evaluate(() => { const b = document.createElement('button'); b.id = 'pfDlg'; b.textContent = 'x'; b.style.cssText = 'position:fixed;left:0;top:0;z-index:99999'; b.onclick = () => confirm('確認'); document.body.appendChild(b); });
    await p.click('#pfDlg');
    await p.waitForTimeout(2000);
    p.off('dialog', onDlg);
    q = await p.evaluate(() => window.perfTrack.queue());
    ok('確認の窓を開いていた時間は、固まった処理・遅い操作に数えない', q.slice(before).every(e => e.ms < 1000), q.slice(before));
    const n0 = q.length;
    const res = await p.evaluate(() => window.perfTrack.flush());
    const rpc = await p.evaluate(() => window.__rpc);
    ok('まとめて perf_record へ送る', res === true && rpc.length >= 1 && rpc.reduce((s, a) => s + a.p_events.length, 0) === n0, { res, rpc: rpc.length, n0 });
    ok('送る形は k・s・n・ms だけ（端末・名乗りは 1 回）', rpc[0].p_dev && rpc[0].p_actor && rpc[0].p_events.every(e => Object.keys(e).sort().join() === 'k,ms,n,s'), rpc[0]);
    ok('送ったら手元から消す', (await p.evaluate(() => window.perfTrack.queue())).length === 0);
    // 1 ページ 100 件まで
    await p.evaluate(() => { for (let i = 0; i < 150; i++) window.perfTrack.add('slow', 'x', 'click', 250); });
    ok('1 ページで 100 件まで', (await p.evaluate(() => window.perfTrack.state().pageCount)) === 100);
    ok('エラーなし', errs.length === 0, errs);
    await ctx.close();
  }
  // ② 自動テストで印が無いときは動かない
  {
    const { ctx, p } = await mk({ on: false });
    ok('自動テストで印が無いときは記録しない', await p.evaluate(() => !window.perfTrack.state().enabled && window.perfTrack.queue().length === 0));
    await ctx.close();
  }
  // ③ 未ログインはためるだけで送らない
  {
    const { ctx, p } = await mk({ on: true, out: true });
    const r = await p.evaluate(() => window.perfTrack.flush());
    ok('未ログインは送らない', r === false && (await p.evaluate(() => window.__rpc.length)) === 0);
    await ctx.close();
  }
  // ④ SQL 未実行なら止まる
  {
    const { ctx, p } = await mk({ on: true, missing: true });
    await p.evaluate(() => window.perfTrack.flush());
    const st = await p.evaluate(() => window.perfTrack.state());
    ok('SQL 未実行なら記録をやめ、ためた分を消す', st.missing && !st.enabled && st.queued === 0, st);
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? `\n${fails} 件失敗` : '\nすべて合格');
  process.exit(fails ? 1 : 0);
})();
