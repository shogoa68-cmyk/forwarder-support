// 新しい画面の左のステップの「!」（必須が欠けている印）の再発防止（偽の Supabase・外部接続なし）。
//   ①新しい見積を作った直後は、どのステップにも「!」が無い（前の案件で開いたステップの記録が残っていた）
//   ②入力中のステップには「!」を出さず、離れたあとに必須が欠けていれば出す
//   ③別の案件を開くと記録を消して ① から始まる
//   node scripts/design-tests/e2-step-marks-test.js        （THEME=classic で現行）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { try { return require('playwright-core'); } catch (e2) { return require('playwright'); } } })();
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
async function start(opts = {}) {
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ME = 'me@x.com';
  async function newCtx(o = {}) {
    const ctx = await b.newContext({ viewport: o.viewport || { width: 1400, height: 900 }, locale: 'ja-JP' });
    await ctx.addInitScript(({ ME, seed }) => {
      try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {}
      if (seed && seed.__theme) {}
      window.__delay = 0; window.__log = [];
      const db = window.__db = { quote_presets: seed || [] };
      let idn = 100;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null, single: false };
        const api = {
          select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, or() { return api; }, is() { return api; }, ilike() { return api; },
          gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, filter() { return api; }, lt() { return api; }, gt() { return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; }, in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; }, insert(o) { st.op = 'insert'; st.payload = o; return api; }, delete() { st.op = 'delete'; return api; }, upsert(o) { st.op='upsert'; st.payload=o; return api; },
          single() { st.single = true; return api; }, maybeSingle() { st.single = true; return api; },
          then(res, rej) {
            const run = () => {
              const rows = (db[t] = db[t] || []);
              let data = null;
              window.__log.push(t + ':' + st.op);
              if (st.op === 'update') { data = rows.filter(r => st.filters.every(f => f(r))); data.forEach(r => { Object.assign(r, JSON.parse(JSON.stringify(st.payload))); r.updated_at = new Date().toISOString(); }); }
              else if (st.op === 'delete') { db[t] = rows.filter(r => !st.filters.every(f => f(r))); data = []; }
              else if (st.op === 'insert' || st.op === 'upsert') { const arr = Array.isArray(st.payload) ? st.payload : [st.payload]; data = arr.map(p => { const r = Object.assign({ id: 'n' + (idn++), updated_at: new Date().toISOString() }, JSON.parse(JSON.stringify(p))); rows.push(r); return r; }); if (st.single) data = data[0]; }
              else { data = rows.filter(r => st.filters.every(f => f(r))); if (st.single) data = data[0] || null; }
              return { data, error: null };
            };
            const d = (t === 'quote_presets' && st.op !== 'select') ? window.__delay : 0;
            return new Promise(r => setTimeout(() => r(run()), d)).then(res, rej);
          },
        };
        return api;
      };
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() { return Promise.resolve(); }, presenceState() { return {}; } };
      const user = { id: 'u1', email: ME, user_metadata: { full_name: 'Me' } };
      const client = {
        from: qb, channel: () => ch, removeChannel() {},
        rpc: (name) => Promise.resolve({ data: name === 'get_my_role' ? 'admin' : name === 'quote_acquire_lock' ? 'OK' : name === 'quote_renew_lock' ? true : null, error: null }),
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } },
        storage: { from: () => ({ upload: async () => ({ error: null }), remove: async () => ({ error: null }), createSignedUrls: async () => ({ data: [], error: null }), list: async()=>({data:[],error:null}) }) },
      };
      window.supabase = { createClient: () => client };
    }, { ME, seed: o.seed });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    return ctx;
  }
  async function openPage(ctx, q = '') {
    const p = await ctx.newPage();
    p.__errs = []; p.on('pageerror', e => p.__errs.push(e.message));
    p.on('dialog', d => { p.__dialogs = (p.__dialogs || []); p.__dialogs.push(d.message()); d.accept(); });
    p.setDefaultTimeout(10000);
    await p.goto(URL + q, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
    return p;
  }
  return { b, srv, newCtx, openPage, URL, close: async () => { await b.close(); srv.close(); } };
}

// 2026-11 の QA で見つかった「古い日付のまま出力できる」「外貨の行に課税の印」の再発防止（偽の Supabase・外部接続なし）。
//   ①コピーした案件は、発行日＝今日・有効期限＝今月末・提出期限なし（日付でない有効期限はそのまま）
//   ②出力前の確認ガイドに、過ぎた有効期限・発行日より前の有効期限・30 日より前の発行日・未来の受信日を出す
//   ③外貨で請求する行に「課税」が付いていたら確認ガイドで知らせ、御見積書に「*」を付けない

let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
(async () => {
  const H = await start();
  const ctx = await H.newCtx({ seed: [{ id: 'c1', name: '案件c1', status: '受注', created_by: 'me@x.com', owner_email: 'me@x.com', tags: [], editors: [],
    updated_at: '2026-01-01T00:00:00Z', data: { fields: { 'qf-ref': 'R-1' }, rows: [] } }] });
  if (process.env.THEME) await ctx.addInitScript(t => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify(t === 'classic' ? { site: false, doc: false } : { site: true, doc: true })); } catch (e) {} }, process.env.THEME);
  const p = await H.openPage(ctx, '?editor=v2');
  const marks = () => p.evaluate(() => ({ warn: [...document.querySelectorAll('#e2Steps [data-e2s].is-warn')].map(b => b.dataset.e2s),
    on: (document.querySelector('#e2Steps [data-e2s].is-on') || {}).dataset?.e2s }));
  const goStep = n => p.evaluate(n => document.querySelector('#e2Steps [data-e2s="' + n + '"]').click(), n);

  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(600);
  let m = await marks();
  ok('① 新しい見積を作った直後は「!」が無い', m.warn.length === 0 && m.on === '1', m);
  await goStep(2); await p.waitForTimeout(200); await goStep(4); await p.waitForTimeout(300);
  m = await marks();
  ok('② 離れた ①・② には「!」、入力中の ④ には出さない', m.warn.join(',') === '1,2' && m.on === '4', m);
  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(600);
  m = await marks();
  ok('① もう一度新しい見積を作ると、記録が消えて「!」が無い・① から始まる', m.warn.length === 0 && m.on === '1', m);
  await goStep(3); await p.waitForTimeout(200);
  p.evaluate(() => { window.cloudLoadPreset('c1'); }); await p.waitForTimeout(800);
  const dlg = await p.evaluate(() => { const b = document.querySelector('#qpLeaveConfirm.open .qplc-discard'); if (b) b.click(); return !!b; });
  await p.waitForTimeout(1200);
  m = await marks();
  ok('③ 別の案件を開くと「!」が無い・① から始まる', m.warn.length === 0 && m.on === '1', Object.assign(m, { dlg }));

  ok('ページエラーなし', p.__errs.length === 0, p.__errs);
  await H.close();
  console.log(fails ? fails + ' 件 FAIL' : '全項目 PASS');
  process.exit(fails ? 1 : 0);
})();
