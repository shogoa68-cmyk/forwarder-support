// 2026-12 の QA（2 回目・計算）で見つかった不具合の再発防止（偽の Supabase・外部接続なし）。
//   ①関税：¥100,000 × 4.1% は ¥4,100（小数の誤差で ¥4,000 にならない）
//   ②計算タブ：寸法・重量が足りない行を黙って合計から外さない（知らせる）
//   ③荷姿のマイナスの値で合計が減らない（0 として数える）
//   ④最低料金の判定：3 × 1.15 ＝ 3.45 は「従量」（小数の誤差で MIN にならない）
//   node scripts/design-tests/qa-round2-test.js   （THEME=1 で Industry／EDITOR=v2 で新画面）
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

let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
(async () => {
  const H = await start();
  const ctx = await H.newCtx({ seed: [] });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  const p = await H.openPage(ctx, process.env.EDITOR === 'v2' ? '?editor=v2' : '');
  p.__toasts = [];
  await p.exposeFunction('__toastLog', m => p.__toasts.push(m));
  await p.evaluate(() => { const o = window.quoteShowToast; window.quoteShowToast = function (m) { try { window.__toastLog(String(m)); } catch (e) {} return o && o.apply(this, arguments); }; });

  // ④ MIN
  const mk = await p.evaluate(() => [window.minAppliedKind(3, 1.15, 3.45), window.minAppliedKind(3, 1.15, 3.46), window.minAppliedKind(0.1 * 3, 1, 0.3)]);
  ok('④ 3×1.15 と最低 3.45 は従量、3.46 は MIN、0.1×3 と 0.3 は従量', mk[0] === 'rate' && mk[1] === 'min' && mk[2] === 'rate', mk);

  // ① 関税
  await p.evaluate(() => window.switchCategory && window.switchCategory('calc', document.querySelector('.cat-btn[aria-controls="tab-calc"]')));
  await p.waitForTimeout(500);
  const duty = await p.evaluate(() => {
    document.getElementById('duty-cif').value = '100000';
    document.getElementById('duty-rate').value = '4.1';
    document.getElementById('duty-extra').value = '0';
    window.calcDuty();
    const t = document.getElementById('duty-result').textContent;
    const m = t.match(/関税 \(4\.1%\)\s*¥([\d,]+)/);
    const c = t.match(/消費税（国税 7\.8%）\s*¥([\d,]+)/);
    return { duty: m && m[1], cons: c && c[1], t: t.slice(0, 160) };
  });
  ok('① ¥100,000 × 4.1% の関税は ¥4,100', duty.duty === '4,100', duty);
  ok('① 消費税（国税 7.8%）は ¥8,100（課税標準 104,000 × 7.8% ＝ 8,112 → 100 円未満切り捨て）', duty.cons === '8,100', duty);

  // ② 航空 CW：寸法の無い行を知らせる
  p.__toasts.length = 0;
  const air = await p.evaluate(() => {
    const wrap = document.getElementById('air-rows-wrap');
    while (wrap.querySelectorAll('.calc-multi-row').length < 2) window.addCalcRow('air');
    const rows = wrap.querySelectorAll('.calc-multi-row');
    const set = (r, o) => Object.entries(o).forEach(([k, v]) => { r.querySelector('[data-key="' + k + '"]').value = v; });
    set(rows[0], { l: 100, w: 100, h: 100, weight: 50, qty: 1 });
    set(rows[1], { l: 100, w: '', h: 100, weight: 500, qty: 1 });
    window.calcAirCW();
    return document.getElementById('air-result').textContent.slice(0, 120);
  });
  await p.waitForTimeout(200);
  ok('② 航空 CW：幅の無い行 2 は合計に入れないことを知らせる', p.__toasts.some(m => /行2/.test(m) && /合計に入れていません/.test(m)), p.__toasts);
  p.__toasts.length = 0;
  await p.evaluate(() => {
    const wrap = document.getElementById('lcl-rows-wrap');
    while (wrap.querySelectorAll('.calc-multi-row').length < 2) window.addCalcRow('lcl');
    const rows = wrap.querySelectorAll('.calc-multi-row');
    const set = (r, o) => Object.entries(o).forEach(([k, v]) => { const el = r.querySelector('[data-key="' + k + '"]'); if (el) el.value = v; });
    set(rows[0], { l: 100, w: 100, h: 100, weight: 50, qty: 1 });
    set(rows[1], { l: -100, w: 100, h: 100, weight: 50, qty: 1 });
    window.calcLclRT();
  });
  await p.waitForTimeout(200);
  ok('② LCL RT：マイナスの寸法の行 2 を知らせる', p.__toasts.some(m => /行2/.test(m)), p.__toasts);
  p.__toasts.length = 0;
  await p.evaluate(() => {
    const wrap = document.getElementById('lcl-rows-wrap');
    const rows = wrap.querySelectorAll('.calc-multi-row');
    rows[1].querySelectorAll('[data-key]').forEach(el => { if (['l','w','h','weight'].includes(el.dataset.key)) el.value = ''; });
    window.calcLclRT();
  });
  await p.waitForTimeout(200);
  ok('② 何も入れていない行は知らせない', !p.__toasts.some(m => /合計に入れていません/.test(m)), p.__toasts);

  // ② calc-b の入力控え
  const cb = await p.evaluate(() => {
    if (!window.calcB) return null;
    window.calcB.setRows([{ l: 50, w: 50, h: 50, weight: 20, qty: 1 }, { l: 50, w: '', h: 50, weight: 20, qty: 1 }, { l: 40, w: 40, h: 40, weight: '', qty: 1 }]);
    window.calcB.run();
    const e = document.getElementById('cbEcho');
    return { t: e.textContent, warn: e.classList.contains('cb-echo-warn') };
  });
  ok('② 計算（案B）：寸法の足りない行 2・実重量の無い行 3 を入力の控えに出す',
    cb && cb.warn && /行2 は長さ・幅・高さ/.test(cb.t) && /行3 は実重量が無い/.test(cb.t), cb);

  // ③ 荷姿のマイナス
  await p.evaluate(() => window.switchCategory && window.switchCategory('quote-make', document.querySelector('.cat-btn[aria-controls="tab-quote-make"]')));
  await p.waitForTimeout(300);
  await p.evaluate(() => { window.qpNewQuote && window.qpNewQuote(); });
  await p.waitForTimeout(800);
  const m3 = await p.evaluate(() => {
    window.addPackingRowsBulk([{ pkg: 'CTN', qty: 2, l: 100, w: 100, h: 100, kg: 100 }, { pkg: 'CTN', qty: -5, l: 100, w: 100, h: 100, kg: 100 }, { pkg: 'CTN', qty: 1, l: 100, w: -100, h: 100, kg: -50 }]);
    const m = window.getCargoMetrics();
    return { cbm: m.cbm, kg: m.kg, qty: m.qty };
  });
  ok('③ マイナスの個数・寸法・重量は 0 として数える（2 CBM・200 kg・個数はマイナスの行を除いて 3 個）', Math.abs(m3.cbm - 2) < 1e-6 && Math.abs(m3.kg - 200) < 1e-6 && m3.qty === 3, m3);

  ok('ページエラーなし', p.__errs.length === 0, p.__errs);
  await H.close();
  console.log(fails ? fails + ' 件 FAIL' : '全項目 PASS');
  process.exit(fails ? 1 : 0);
})();
