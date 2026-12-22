// マスター詳細の［💾 保存］が iPhone で隠れない（キーボード・下のバーの裏に隠れていた不具合・2026-12）の試験。
//   キーボードは visualViewport の作り物で再現する。node scripts/design-tests/md-save-visible-test.js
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
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?home=1`;  // ?home=1：実際と同じ「下のタブ」を出す
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const out = [];
  const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));

  // クラウド（偽）の初期データ
  const ME = 's@example.com';
  const seed = {
    master_votes: [
      { field: 'carrier', value: 'ONE', voter_email: ME }, { field: 'nm', value: 'THC', voter_email: ME },
      { field: 'nm', value: '海上運賃', voter_email: ME }, { field: 'port', value: 'Yokohama', voter_email: ME },
      { field: 'sv', value: 'テスト運送', voter_email: ME },
    ],
    synonym_groups: [
      { id: 'g1', field: 'carrier', canonical: 'ONE', aliases: ['Ocean Network Express'] },
      { id: 'g2', field: 'nm', canonical: 'THC', aliases: ['Terminal Handling Charge', 'ターミナルハンドリングチャージ'] },
      { id: 'g3', field: 'port', canonical: 'Yokohama', aliases: ['横浜'] },
    ],
    master_details: [{ field: 'nm', value: 'THC', details: { defaultUnit: 'CNTR', defaultCat: 'export-local', enName: 'Terminal Handling Charge' } }],
    alias_rules: [{ id: 'r1', field: 'nm', from_value: 'O/F', to_value: '海上運賃' }],
  };
  // このブラウザにだけ残っている古いデータ（移行の対象）
  const legacy = {
    masterCandidates_v1: [{ field: 'nm', value: 'ローカル品名', votes: 1 }, { field: 'nm', value: 'THC', votes: 1 }],
    synonymGroups_v1: [{ id: 'l1', field: 'sv', canonical: 'ローカル運送', aliases: ['ﾛｰｶﾙ運送'] }],
    unitAlias_v1: [{ id: 'u1', canonical: 'CONTAINER', aliases: ['CNTR'] }],
    masterDetails_v1: [{ field: 'nm', value: 'ローカル品名', details: { defaultUnit: 'B/L' } }],
    aliasRules_v1: [{ id: 'l2', field: 'port', from_value: 'YKH', to_value: 'Yokohama' }],
    abbrevPairs_v1: [{ id: 'l3', field: 'carrier', abbrev: 'NTL', full: 'NAIGAI TRANS LINES' }],
    statsExclusions_v1: [{ field: 'nm', value: 'ローカル除外', created_at: '2026-01-01T00:00:00Z' }],
  };

  // opts.approval：申請テーブル（master_requests）を用意する＝承認制、opts.role：get_my_role() の結果
  async function open(loggedIn, opts = {}) {
    const ctx = await b.newContext({ viewport: { width: +(process.env.W || 390), height: +(process.env.H || 844) }, locale: 'ja-JP' });
    if (opts.init) await ctx.addInitScript(opts.init);
    if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
    if (process.env.QUIET) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ quiet: true })); } catch (e) {} });
    await ctx.addInitScript(({ seed, legacy, loggedIn, ME, opts }) => {
      try {
        localStorage.setItem('fwd.uiMode', 'detail');
        Object.entries(legacy).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v)));
        if (opts.backup) localStorage.setItem('masterLocalBackup_v1', JSON.stringify(opts.backup));
      } catch (e) {}
      if (!loggedIn) return;
      const db = JSON.parse(JSON.stringify(seed));
      if (opts.approval) db.master_requests = [];
      if (opts.excl) db.stats_exclusions = [];
      window.__db = db;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null, opts: null, one: false, range: null };
        const api = {
          select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, or() { return api; },
          is() { return api; }, ilike() { return api; }, gte() { return api; }, lte() { return api; },
          range(a, z) { st.range = [a, z]; return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; },
          in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          match(o) { st.filters.push(r => Object.keys(o).every(k => r[k] === o[k])); return api; },
          upsert(o, opts) { st.op = 'upsert'; st.payload = o; st.opts = opts; return api; },
          insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; },
          delete() { st.op = 'delete'; return api; },
          single() { st.one = true; return api; }, maybeSingle() { st.one = true; return api; },
          then(res, rej) {
            // 申請テーブルは承認制の試験のときだけ存在する（無いときは未作成のエラー＝従来の動き）
            if ((t === 'master_requests' || t === 'stats_exclusions') && !db[t]) return Promise.resolve({ data: null, error: { message: 'relation "' + t + '" does not exist' } }).then(res, rej);
            const rows = (db[t] = db[t] || []);
            // 1 行でも不正（制約違反）なら、まとめて書いた分も全体が失敗する（Postgres と同じ）
            if (opts.badKey && (st.op === 'upsert' || st.op === 'insert') && [].concat(st.payload).some(o => [o.canonical, o.value, o.from_value].includes(opts.badKey) || (o.aliases || []).includes(opts.badKey))) return Promise.resolve({ data: null, error: { message: 'violates check constraint' } }).then(res, rej);
            if (opts.failDetailWrites && t === 'master_details' && st.op !== 'select') return Promise.resolve({ data: null, error: { message: 'new row violates row-level security policy' } }).then(res, rej);
            let data = null;
            if (st.op === 'upsert' || st.op === 'insert') {
              [].concat(st.payload).forEach(o => {
                const keys = ((st.opts && st.opts.onConflict) || '').split(',').filter(Boolean);
                const i = keys.length ? rows.findIndex(r => keys.every(k => r[k] === o[k])) : -1;
                if (i >= 0) Object.assign(rows[i], o); else rows.push(Object.assign({ id: 'id' + Math.random().toString(36).slice(2) }, o));
              });
            } else if (st.op === 'delete') {
              db[t] = rows.filter(r => !st.filters.every(f => f(r)));
            } else if (st.op === 'update') {
              rows.filter(r => st.filters.every(f => f(r))).forEach(r => Object.assign(r, st.payload));
            } else {
              data = rows.filter(r => st.filters.every(f => f(r)));
              if (st.range) data = data.slice(st.range[0], st.range[1] + 1);
              if (st.one) data = data[0] || null;
            }
            return Promise.resolve({ data, error: null }).then(res, rej);
          },
        };
        return api;
      };
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, presenceState() { return {}; }, unsubscribe() { return Promise.resolve(); }, send() { return Promise.resolve(); } };
      const user = { email: ME, user_metadata: { full_name: 'S' } };
      const client = {
        from: qb, rpc: name => Promise.resolve({ data: name === 'get_my_role' ? (opts.role || 'member') : null, error: null }), channel: () => ch, removeChannel() {}, storage: { from: () => ({}) },
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signOut: () => Promise.resolve({}), signInWithOAuth: () => Promise.resolve({}) },
      };
      window.supabase = { createClient: () => client };
    }, { seed, legacy: (opts.legacy !== undefined ? opts.legacy : legacy), loggedIn, ME, opts });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage();
    const errs = [], dlg = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('dialog', d => { dlg.push(d.message()); d.accept(); });
    p.setDefaultTimeout(10000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1000);
    await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(1200);
    await p.evaluate(async () => { if (window.statsLoadMasterCache) await window.statsLoadMasterCache(); if (window.arRefreshDatalist) window.arRefreshDatalist(); });
    // 詳細ポップアップはタブ形式：隠れているタブの中の入力欄を操作するときは、先にそのタブを開く
    for (const m of ['fill', 'click', 'selectOption']) {
      const orig = p[m].bind(p);
      p[m] = async (sel, ...r) => {
        if (typeof sel === 'string' && sel.includes('#md')) {
          await p.evaluate(s => { const e = document.querySelector(s); const pn = e && e.closest('.mt-panel'); if (pn && pn.hidden) { const t = document.querySelector('#mdDetailModal .mt-tab[data-mt="' + pn.dataset.mt + '"]'); t && t.click(); } }, sel).catch(() => {});
        }
        return orig(sel, ...r);
      };
    }
    return { ctx, p, errs, dlg };
  }
  const vis = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden'; }, sel);
  seed.master_votes.push({ field: 'customer', value: 'テスト商事', voter_email: ME });
  seed.master_details.push({ field: 'customer', value: 'テスト商事', details: { furigana: 'てすとしょうじ' } });
  const W = +(process.env.W || 390), H = +(process.env.H || 844);
  // 作り物の visualViewport（キーボードが出ると見えている高さが縮む）
  const init = () => {
    const t = new EventTarget(); t.height = innerHeight; t.offsetTop = 0; t.width = innerWidth; t.scale = 1;
    Object.defineProperty(window, 'visualViewport', { get: () => t, configurable: true });
    window.__kb = (h, top) => { t.height = h; t.offsetTop = top || 0; t.dispatchEvent(new Event('resize')); };
  };
  const { p, errs } = await open(true, { role: 'admin', init });
  await p.evaluate(async () => { await statsLoadMasterCache(); switchCategory('master', document.querySelector('[onclick*="switchCategory(\'master"]')); });
  await p.waitForTimeout(800);
  // スマホの下のタブ（#homeTabbar）が出ている状態で開く（見積の入力中はタブが隠れるので、マスターの画面で確かめる）
  const tb = await p.evaluate(() => { document.body.classList.remove('hm-editing'); const e = document.getElementById('homeTabbar'); return e ? getComputedStyle(e).display : 'none'; });
  if (W <= 600) ok('（前提）下のタブが出ている', tb !== 'none', tb);
  await p.evaluate(() => window.statsToggleMasterDetail('customer', 'テスト商事')); await p.waitForTimeout(800);
  // 見出しの名前が 1 文字ずつ縦に並ばない（［🪪 お客様カード］「● 編集中」があっても・2026-12）
  const hd = await p.evaluate(() => { const d = document.querySelector('#mdDetailModal .mt-dirty'); if (d) d.hidden = false; const h = document.querySelector('#mdDetailModal .md-modal-head h3'); const r = h.getBoundingClientRect(); const x = document.querySelector('#mdDetailModal .md-modal-close').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), overX: r.right - parseFloat(getComputedStyle(h).paddingRight) > x.left + 1 && r.top < x.bottom }; });
  ok('見出しの名前が縦に割れない・✕ にかからない', hd.w >= 150 && hd.h <= 50 && !hd.overX, hd);
  await p.evaluate(() => { const d = document.querySelector('#mdDetailModal .mt-dirty'); if (d) d.hidden = true; });
  const save = () => p.evaluate(() => { const b = document.querySelector('#mdDetailModal .master-detail-save'); const r = b.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; const top = document.elementFromPoint(x, y); return { bottom: Math.round(r.bottom), top: Math.round(r.top), hit: !!top && (top === b || b.contains(top)) }; });
  let s = await save();
  ok('保存ボタンが画面の中に見える', s.top >= 0 && s.bottom <= H && s.hit, s);
  const fabs = await p.evaluate(() => ['retNavBtn', 'fbQuickFab', 'backToQuoteFab'].map(id => { const e = document.getElementById(id); return e ? getComputedStyle(e).display : 'none'; }));
  if (W <= 600) ok('浮かぶボタンは詳細の上に出ない', fabs.every(d => d === 'none'), fabs);
  // キーボードが出た（見えている高さ 844 → 500）
  await p.click('#mdDetailModal .md-modal-body input'); await p.evaluate(() => window.__kb(500, 0)); await p.waitForTimeout(200);
  s = await save();
  if (W <= 600) ok('キーボードが出ても保存ボタンは見えている範囲（500px）の中', s.bottom <= 500 && s.top >= 0 && s.hit, s);
  // 見えている範囲が下へずれた（iPhone が入力欄を見せるために画面を動かした）
  await p.evaluate(() => window.__kb(500, 120)); await p.waitForTimeout(200);
  s = await save();
  if (W <= 600) ok('見えている範囲がずれても、その下の端に保存ボタン', s.bottom <= 620 && s.top >= 120, s);
  await p.evaluate(h => window.__kb(h, 0), H); await p.waitForTimeout(200);
  s = await save();
  ok('キーボードを閉じると元に戻る（入力していなくても保存が見える）', (s.bottom <= H && s.bottom > H - 80 && s.hit) || W > 600, s);
  // PC 幅では何も変えない
  if (W > 600) ok('PC 幅では窓の高さを触らない', await p.evaluate(() => !document.querySelector('#mdDetailModal .md-modal').style.height));
  await p.evaluate(() => statsCloseMasterDetail()); await p.waitForTimeout(200);
  ok('閉じると浮かぶボタンの隠しが外れる', await p.evaluate(() => !document.body.classList.contains('md-modal-open')));
  if (W <= 600) ok('閉じると下のタブがまた出る', await p.evaluate(() => getComputedStyle(document.getElementById('homeTabbar')).display !== 'none'));
  ok('ページのエラーなし', errs.length === 0, errs.slice(0, 3));
  console.log(out.join('\n'));
  const nf = out.filter(x => x.startsWith('FAIL')).length;
  console.log(`\n${out.length - nf} passed, ${nf} failed`);
  await b.close(); srv.close(); process.exit(nf ? 1 : 0);
})();
