// 📈 使われ方の記録（js/ux-track.js）と 📊 分析（js/ux-analysis.js）の確認。偽の Supabase で、
// お知らせ（止められない・役立て方と匿名の説明）・押した記録・入力の記録（中身は残さない）・名前の伏せ字・画面の記録・まとめて送る・止める・SQL 未実行・分析画面を確かめる。
//   node scripts/design-tests/ux-track-test.js   （W=390 でスマホ幅）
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
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP', hasTouch: mobile, isMobile: mobile });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('fwd.uxTrackTest', '1'); localStorage.setItem('fwd.uxTrack', 'off'); localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {}
    const ME = 'me@x.com';
    window.__rpc = []; window.__uxMissing = false;
    const SUM = { since: '2026-11-01', screen: '', events: 120, sessions: 9,
      screens: [{ screen: 'quote-make:edit', views: 20, sessions: 8, medianSec: 95.5, phone: 3 }, { screen: 'ops', views: 6, sessions: 4, medianSec: 30, phone: 0 }],
      firstClicks: [{ key: '#e2Next', label: '次へ', area: '#e2Nav', n: 7 }], visitsWithClick: 15, visits: 20,
      topClicks: [{ key: '#qadMode', label: '保存', area: '#saveToolbar', n: 30, sessions: 8 }], clickKeys: ['#qadMode', '#e2Next'],
      inputs: [{ key: '#qf-customer', label: 'お客様名称', area: '', n: 12, redo: 5 }],
      flows: [{ from: 'quote-make:edit', to: 'ops', n: 4 }], steps: { '1': 9, '2': 7, '3': 5, '4': 4, '5': 2 } };
    const qb = () => { const api = new Proxy({}, { get: (o, k) => k === 'then' ? (res => Promise.resolve({ data: [], error: null }).then(res)) : () => api }); return api; };
    const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() {} };
    const user = { email: ME, user_metadata: { full_name: '自分' } };
    const rpc = (n, a) => {
      if (n === 'get_my_role') return Promise.resolve({ data: 'admin', error: null });
      if (n === 'ux_record') { window.__rpc.push(a); return Promise.resolve(window.__uxMissing ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.ux_record' } } : { data: a.p_events.length, error: null }); }
      if (n === 'ux_summary') { window.__sumArgs = a; return Promise.resolve({ data: SUM, error: null }); }
      return Promise.resolve({ data: null, error: null });
    };
    window.supabase = { createClient: () => ({ from: qb, rpc, channel: () => ch, removeChannel() {}, storage: { from: () => ({}) }, auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } } }) };
  });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.uxTrack && window.uxTrack.state().enabled, null, { timeout: 10000 }).catch(() => {});
  await p.waitForTimeout(2500);
  const st = await p.evaluate(() => window.uxTrack.state());
  ok('ログイン中は記録が動く', st.enabled, st);
  ok('以前の「止める」の保存値があっても記録する', st.enabled && await p.evaluate(() => localStorage.getItem('fwd.uxTrack') === null));
  ok('お知らせが 1 回出る', await p.locator('#uxNotice').isVisible());
  const nt = await p.evaluate(() => document.getElementById('uxNotice').textContent);
  ok('お知らせに役立て方と匿名の説明がある', /何に役立てるか/.test(nt) && /名前なし（匿名）/.test(nt) && /記録しません/.test(nt), nt);
  ok('お知らせに「止める」ボタンは無い', await p.evaluate(() => document.querySelectorAll('#uxNotice button').length === 1 && !document.querySelector('#uxNotice [data-ux="off"]')));
  await p.click('#uxNotice [data-ux="ok"]');
  ok('「わかりました」で閉じ、二度と出さない', await p.evaluate(() => !document.getElementById('uxNotice') && localStorage.getItem('fwd.uxNotice_v1') === '1'));
  const ev = () => p.evaluate(() => [].concat(...window.uxTrack.queue().map(b => b.e)));
  ok('画面に来た記録（view）がある', await p.evaluate(() => [].concat(...window.uxTrack.queue().map(b => b.e)).concat(...window.__rpc.map(a => a.p_events)).some(e => e.k === 'view')));

  // 試験用の部品：欄（data-field）・お客様の一覧の中のボタン・数字の入ったボタン
  await p.evaluate(() => {
    const box = document.createElement('div'); box.id = 'uxTestBox'; box.style.cssText = 'position:fixed;top:200px;left:20px;z-index:99999;background:#fff;padding:8px';
    box.innerHTML = '<input id="uxT1" data-field="pp" style="width:120px"> <input id="uxT2" placeholder="例）山田"> ' +
      '<div class="cloud-card"><button type="button" class="uxt-cust">ひみつ商事</button></div> <button type="button" id="uxT3">進行を作る 12件</button>';
    document.body.appendChild(box);
  });
  await p.fill('#uxT1', '123456'); await p.press('#uxT1', 'Tab');
  await p.fill('#uxT2', '田中一郎'); await p.press('#uxT2', 'Tab');
  await p.click('.uxt-cust'); await p.waitForTimeout(450); await p.click('#uxT3');
  const evs = await ev(), js = JSON.stringify(evs);
  const inp = evs.find(e => e.k === 'input' && e.x === '#uxT1');
  ok('入力は欄の名前だけ（仕入単価）', inp && inp.l === '仕入単価', inp);
  ok('入力した中身は残さない', !/123456|田中一郎/.test(js), js);
  const c1 = evs.find(e => e.k === 'click' && e.x === 'button.uxt-cust');
  ok('一覧の中のボタンは文字を残さない', c1 && c1.l === '' && !/ひみつ商事/.test(js), c1);
  const c3 = evs.find(e => e.k === 'click' && e.x === '#uxT3');
  ok('ボタンの数字は 9 に伏せる', c3 && c3.l === '進行を作る 99件', c3);
  const n0 = evs.length;
  await p.evaluate(() => document.getElementById('uxT3').click());
  ok('プログラムからの click は数えない', (await ev()).length === n0);

  // まとめて送る
  const r1 = await p.evaluate(() => window.uxTrack.flush());
  const sent = await p.evaluate(() => window.__rpc);
  ok('まとめて ux_record へ送る', r1 === true && sent.length >= 1 && sent[0].p_events.length > 0, sent.length);
  ok('送る中身にメール・入力の値が無い', !/me@x\.com|123456|田中一郎|ひみつ商事/.test(JSON.stringify(sent)));
  ok('送った分は手元から消える', (await p.evaluate(() => window.uxTrack.state().queued)) === 0);
  ok('sid は名前と結び付かない乱数', /^[A-Za-z0-9_-]{8,40}$/.test(sent[0].p_sid) && sent[0].p_dev === (mobile ? 'phone' : 'pc'), sent[0]);

  // ☰ のメニュー・止める
  await p.evaluate(() => window.uxTrack._tick());
  ok('☰ に「使い方の記録」がある', await p.evaluate(() => { const b = document.getElementById('uxInfoBtn'); return !!b && !b.hidden && /記録について/.test(b.textContent); }));
  ok('管理者にはアカウントに「使われ方の分析」', await p.evaluate(() => { const b = document.getElementById('uxAnalysisBtn'); return !!b && !b.hidden; }));
  await p.evaluate(() => document.getElementById('uxInfoBtn').click());
  ok('☰ の項目で説明をもう一度読める', await p.locator('#uxNotice').isVisible());
  await p.click('#uxNotice [data-ux="ok"]');
  ok('説明を閉じても記録は続く', await p.evaluate(() => window.uxTrack.state().enabled));
  ok('止める入口は無い', await p.evaluate(() => !window.uxTrack.setOn && !document.getElementById('uxToggleBtn')));

  // 分析の画面
  await p.evaluate(() => { window._myRole = 'admin'; window.uxAnalysisOpen(); });
  await p.waitForTimeout(600);
  const an = await p.evaluate(() => { const m = document.getElementById('uxModal'); return { open: !!m && !m.hidden, txt: m ? m.textContent : '' }; });
  ok('分析の画面が開く', an.open, an);
  ok('最初に押したもの・よく押すもの・入れ直しが出る', /次へ/.test(an.txt) && /保存/.test(an.txt) && /お客様名称/.test(an.txt), an.txt.slice(0, 300));
  ok('ステップの到達が出る', /ステップ/.test(an.txt));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok('Esc で閉じる', await p.evaluate(() => { const m = document.getElementById('uxModal'); return !m || m.hidden; }));
  await p.evaluate(() => { window._myRole = 'member'; window.uxAnalysisOpen(); });
  await p.waitForTimeout(200);
  ok('管理者でなければ開かない', await p.evaluate(() => { const m = document.getElementById('uxModal'); return !m || m.hidden; }));

  // SQL が未実行
  await p.click('#uxT3');
  await p.evaluate(() => { window.__uxMissing = true; return window.uxTrack.flush(); });
  const st3 = await p.evaluate(() => window.uxTrack.state());
  ok('SQL が未実行なら記録をやめる', st3.missing && !st3.enabled && st3.queued === 0, st3);
  ok('ページのエラーなし', errs.length === 0, errs);
  console.log(fails ? `NG ${fails} 件` : 'ALL PASS');
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
