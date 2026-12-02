// 2026-12 の QA（1 回目）で直した 7 件の再発防止（偽の Supabase・外部接続なし）。
//   ★1-1 外貨へ換算した売単価は切り上げ（100 以上＝10 単位・100 未満＝小数 2 桁）。原価を下回らない
//   ★1-2 消費税は課税対象（円）の合計から 1 回だけ・1 円未満切り捨て。画面・御見積書・メール・プレビューで同じ
//   ★2-1 案件を開いた／新規にしたら「元に戻す」の履歴を空にする
//   ★2-2 閲覧中は Ctrl+Z／Y／D で表が変わらない
//   ★3-1 国際輸送の運賃に「課税」が付いていたら確認ガイドで知らせる
//   ★3-2 FCL で海上運賃の数量とコンテナの本数が合わなければ知らせる
//   ★4-1 幹線輸送のキャリア名を無害化してから画面に出す
//   ＋ 管理者が強制解放したら、60 秒たってからでも黙って編集権を取り直さない・保存もしない（利用者の報告）
//   node scripts/design-tests/qa-round1-test.js        （THEME=1 で Industry／EDITOR=v2 で新画面）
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
        rpc: (name, args) => window.__rpc ? window.__rpc(name, args) : Promise.resolve({ data: name === 'get_my_role' ? 'admin' : name === 'quote_acquire_lock' ? 'OK' : name === 'quote_renew_lock' ? true : null, error: null }),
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

let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
(async () => {
  const H = await start();
  const ctx = await H.newCtx({ seed: [{ id: 'p1', name: '前の案件', status: '下書き中', updated_at: new Date().toISOString(), owner_email: 'me@x.com', created_by: 'me@x.com',
    data: { fields: { 'qf-ref': 'OLD-1', 'qf-customer': '旧社' }, rows: [], _rowFormat: 'v3-mixed-rows' } }] });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  const p = await H.openPage(ctx, process.env.EDITOR === 'v2' ? '?editor=v2' : '');
  await p.evaluate(() => window.qpNewQuote && window.qpNewQuote()); await p.waitForTimeout(800);
  const fld = (k, v) => p.evaluate(([k, v]) => { const el = document.getElementById(k); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, [k, v]);
  await fld('qf-ref', 'R-1'); await fld('qf-customer', 'A社'); await fld('qf-person', '山田');
  const row = async (o) => p.evaluate(o => {
    window.addRow(); const trs = [...document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])')];
    let tr = trs.find(t => !t.querySelector('[data-field="nm"]').value) || trs[trs.length - 1]; const id = tr.id.slice(4);
    for (const [k, v] of Object.entries(o)) { const el = document.getElementById(k + '-' + id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
    return id;
  }, o);
  const del = id => p.evaluate(id => { const tr = document.getElementById('row-' + id); if (window.delRow) window.delRow(id); else tr && tr.remove(); }, id);
  const gate = async () => { await p.evaluate(() => { const g = document.getElementById('pvWarnGuide'); if (g) g.style.display = 'none'; window.preOutputValidationGate('PDF 出力（印刷）', () => {}); }); await p.waitForTimeout(300);
    return p.evaluate(() => [...document.querySelectorAll('#pvWarnGuideList .pv-wg-item')].map(li => li.textContent).join(' | ')); };

  // ★1-1 外貨の売単価の丸め
  await p.evaluate(() => { _fxRates.USD = 150; });
  const rA = await row({ cat: 'domestic', nm: 'A', un: 'BL', pq: '1', pc: 'JPY', pp: '10000', mk: '0' });
  await fld('bc-' + rA, 'USD'); await p.waitForTimeout(150);
  let bp = await p.evaluate(id => parseFloat(document.getElementById('bp-' + id).value), rA);
  ok('★1-1 ¥10,000 → USD 66.67（以前は 10 単位で切り捨てて 60＝原価割れ）', bp === 66.67, bp);
  await fld('pp-' + rA, '200000'); await p.waitForTimeout(150);
  bp = await p.evaluate(id => parseFloat(document.getElementById('bp-' + id).value), rA);
  ok('★1-1 ¥200,000 → USD 1,340（100 以上は 10 単位で切り上げ・原価 1,333.33 を下回らない）', bp === 1340, bp);
  await fld('pp-' + rA, '780'); await p.waitForTimeout(150);
  bp = await p.evaluate(id => parseFloat(document.getElementById('bp-' + id).value), rA);
  ok('★1-1 ¥780 → USD 5.2（小さい金額は 0 にならない）', bp === 5.2, bp);
  await del(rA); await p.waitForTimeout(200);

  // ★1-2 消費税（333 円の課税の行が 3 つ → 999 × 10% ＝ 99.9 → 99 円。以前は行ごと切り上げで 34×3＝102 円）
  const tx = [];
  for (let i = 0; i < 3; i++) {
    const id = await row({ cat: 'domestic', nm: '作業' + i, un: 'BL', pq: '1', pp: '333', mk: '0' });
    await p.evaluate(id => { const c = document.getElementById('tx-' + id); if (c && !c.checked) { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); } }, id);
    tx.push(id);
  }
  await p.waitForTimeout(300);
  const scr = await p.evaluate(() => { window.updateQuoteSummary && window.updateQuoteSummary(); return document.querySelector('#qspFin .qsp-tax-amt')?.textContent || ''; });
  ok('★1-2 画面の右パネル：消費税 ¥99', /¥99$/.test(scr.trim()), scr);
  const doc = await p.evaluate(() => { const d = document.createElement('div'); d.innerHTML = window.buildQuoteDocHTML(); const tr = [...d.querySelectorAll('tr')].find(t => /消費税|Consumption Tax/.test(t.textContent)); return tr ? tr.textContent : ''; });
  ok('★1-2 御見積書：消費税 ¥99', /¥99(?!\d)/.test(doc), doc);
  await p.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: t => { window.__clip = t; return Promise.resolve(); }, write: () => Promise.resolve() }, configurable: true }); window.copyQuoteEmail(); });
  await p.waitForTimeout(300);
  const mail = await p.evaluate(() => (window.__clip || '').split('\n').find(l => /消費税/.test(l)) || '');
  ok('★1-2 メール本文：消費税 99', /99(?!\d)/.test(mail) && !/102/.test(mail), mail);
  await p.evaluate(() => (window.openPreviewDirect || window.openPreview)()); await p.waitForTimeout(500);
  const pv = await p.evaluate(() => document.getElementById('pvTaxAmount')?.textContent || '');
  ok('★1-2 社内チェック表（プレビュー）：消費税 99', pv.replace(/[^\d]/g, '') === '99', pv);
  await p.evaluate(() => { window.closePreview && window.closePreview(); });
  for (const id of tx) await del(id);
  await p.waitForTimeout(200);

  // ★3-1／3-2 確認ガイド
  await fld('cond-mode', '海上（FCL）');
  await p.evaluate(() => { if (typeof setTransport === 'function') setTransport('fcl'); });
  const rO = await row({ cat: 'ocean', nm: 'OCEAN FREIGHT', un: "40'HC", pq: '1', pp: '100000', mk: '12000' });
  await p.evaluate(id => { const c = document.getElementById('tx-' + id); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }, rO);
  let g = await gate();
  ok('★3-1 海上運賃に「課税」が付いていたら知らせる', /国際輸送の運賃（海上・航空）に「課税」.*OCEAN FREIGHT/.test(g), g);
  const fcl = await p.evaluate(() => window.quoteIsFcl && window.quoteIsFcl());
  if (fcl) {
    await p.evaluate(() => { window.getContainerEntries = () => [{ type: "40'HC", count: 2 }]; });
    g = await gate();
    ok('★3-2 40\'HC×2 本なのに海上運賃が 1 なら知らせる', /海上運賃の数量が、物量情報のコンテナの本数と合っていません.*OCEAN FREIGHT（1 × 40'HC・物量は 2 本）/.test(g), g);
    await fld('pq-' + rO, '2'); await p.waitForTimeout(150);
    g = await gate();
    ok('★3-2 数量を 2 にすると知らせない', !/コンテナの本数と合っていません/.test(g), g);
  } else ok('★3-2 FCL として判定できる', false, fcl);

  // ★4-1 キャリア名の無害化
  await p.evaluate(() => { window.__xss = 0; });
  await fld('z2Carrier', 'ONE<img src=x onerror="window.__xss=1">');
  await p.evaluate(() => window.onZ2CarrierChange && window.onZ2CarrierChange()); await p.waitForTimeout(300);
  const x = await p.evaluate(() => ({ xss: window.__xss, img: !!document.querySelector('#z2CarrierLinks img') }));
  ok('★4-1 キャリア名に入れたタグは動かない', x.xss === 0 && !x.img, x);

  // ★2-1 案件を開いたら「元に戻す」の履歴を空にする
  await fld('qf-customer', 'B社'); await p.waitForTimeout(700);
  await fld('qf-customer', 'C社'); await p.waitForTimeout(700);
  await p.evaluate(() => { window.cloudLoadPreset('p1'); }); await p.waitForTimeout(700);   // 未保存の確認が出るので返事を待たない
  await p.evaluate(() => { const b = document.querySelector('.qplc-discard'); b && b.click(); });
  await p.waitForTimeout(1800);
  const um = await p.evaluate(() => { const u = document.getElementById('btnQuoteUndo'); return u ? u.disabled : null; });
  ok('★2-1 別の案件を開くと「元に戻す」は押せない（履歴を持ち越さない）', um === true, um);

  // ★2-2 閲覧中のショートカット
  const before = await p.evaluate(() => ({ c: document.getElementById('qf-customer').value, n: document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-virtual])').length }));
  await p.evaluate(() => { const f = document.querySelector('#tableBody [data-field="nm"]'); f && f.focus(); });
  for (const k of ['z', 'y', 'd']) await p.evaluate(k => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, bubbles: true, cancelable: true })), k);
  await p.waitForTimeout(400);
  const after = await p.evaluate(() => ({ c: document.getElementById('qf-customer').value, n: document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-virtual])').length, view: window.quoteIsViewMode && window.quoteIsViewMode() }));
  ok('★2-2 閲覧中は Ctrl+Z／Y／D で画面が変わらない', after.view === true && after.c === before.c && after.n === before.n && before.c === '旧社', { before, after });

  // 強制解放：60 秒を過ぎても取り直さない（裏のタブのハートビートが遅れた場合）
  const lockSetup = () => p.evaluate(() => {
    window.__lk = { renew: true, acquire: 'OK' };
    window.__rpc = (n) => Promise.resolve({ data: n === 'get_my_role' ? 'admin' : n === 'quote_acquire_lock' ? window.__lk.acquire : n === 'quote_renew_lock' ? window.__lk.renew : null, error: null });
  });
  const forceRelease = () => p.evaluate(() => {
    const r = window.__db.quote_presets.find(x => x.id === 'p1');
    r.force_released_from = 'me@x.com'; r.force_released_at = new Date(Date.now() + 1000).toISOString(); r.locked_by = null;
    window.__lk.renew = false; window.__lk.acquire = 'OK';   // 60 秒を過ぎたあとなので、取り直そうとすればサーバーは OK を返してしまう
  });
  await lockSetup();
  await p.evaluate(() => window.quoteModeEdit && window.quoteModeEdit()); await p.waitForTimeout(600);
  ok('強制解放：編集を始められる', await p.evaluate(() => window.quoteIsViewMode() === false));
  await forceRelease();
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(600);
  const t1 = await p.evaluate(() => ({ view: window.quoteIsViewMode(), toast: [...document.querySelectorAll('.toast, .quote-toast, [class*="toast"]')].map(e => e.textContent).join(' ') }));
  ok('強制解放：画面に戻ると閲覧モードになり、お知らせが出る（60 秒を過ぎても取り直さない）', t1.view === true && /編集権が解放されました/.test(t1.toast), t1);

  // 保存の直前にも確かめる
  await p.evaluate(() => { window.__lk.renew = true; window.__lk.acquire = 'OK'; const r = window.__db.quote_presets.find(x => x.id === 'p1'); r.force_released_from = null; r.force_released_at = null; });
  await p.evaluate(() => window.quoteModeEdit && window.quoteModeEdit()); await p.waitForTimeout(600);
  await fld('qf-customer', '保存されてはいけない'); await p.waitForTimeout(200);
  await forceRelease();
  const saved = await p.evaluate(() => window.quoteModeSaveDone());
  await p.waitForTimeout(400);
  const st = await p.evaluate(() => ({ view: window.quoteIsViewMode(), cust: window.__db.quote_presets.find(x => x.id === 'p1').data.fields['qf-customer'] }));
  ok('強制解放：保存しようとしても保存しない（案件は書き換わらず閲覧モードへ）', saved === false && st.view === true && st.cust === '旧社', { saved, st });

  // 自分の別タブがロックを外しただけ（強制解放ではない）なら、これまでどおり取り直して続ける
  await p.evaluate(() => { const r = window.__db.quote_presets.find(x => x.id === 'p1'); r.force_released_from = null; r.force_released_at = null; window.__lk.renew = true; window.__lk.acquire = 'OK'; });
  await p.evaluate(() => window.quoteModeEdit && window.quoteModeEdit()); await p.waitForTimeout(600);
  await p.evaluate(() => { window.__lk.renew = false; document.dispatchEvent(new Event('visibilitychange')); }); await p.waitForTimeout(600);
  ok('強制解放でないときは編集を続ける（取り直す）', await p.evaluate(() => window.quoteIsViewMode() === false));

  ok('ページエラーなし', p.__errs.length === 0, p.__errs);
  await H.close();
  console.log(fails ? fails + ' 件 FAIL' : '全項目 PASS');
  process.exit(fails ? 1 : 0);
})();
