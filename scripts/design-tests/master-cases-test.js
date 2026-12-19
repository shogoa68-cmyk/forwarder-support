// 📂 マスター ⇔ 見積・進行のつなぎ（master-cases.js）：マスター詳細の「📂 案件」タブ・絞り込み・外す・手でつなぐ・
// マスター管理の［🔗 つながっていない名前］の試験。つなぎを作るのはサーバー（docs/sql/master-case-links.sql）なので、ここでは表に用意した行を読む。
// 偽の Supabase（master-twin-test.js と同じ作り）。実サーバーには接続しない。
//   node scripts/design-tests/master-cases-test.js（THEME=1 で Industry・W=390 でスマホ幅・OUT=<dir> で写真）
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
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=v1`;  // 旧画面前提の試験（自動テストの既定が新画面になったため）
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
  // 📂 案件の試験データ
  seed.master_votes.push({ field: 'customer', value: 'ABC商事', voter_email: ME }, { field: 'customer', value: '空の会社', voter_email: ME }, { field: 'sv', value: 'XYZ運送', voter_email: ME });
  seed.master_details.push({ id: 'm-abc', field: 'customer', value: 'ABC商事', details: { location: '東京' } }, { id: 'm-empty', field: 'customer', value: '空の会社', details: {} }, { id: 'm-xyz', field: 'sv', value: 'XYZ運送', details: {} });
  const T = d => new Date(Date.now() - d * 864e5).toISOString();
  seed.quote_presets = [
    { id: 'q1', name: 'R-1 / 横浜→釜山 機械', ref: 'R-1', status: '受注', customer: 'ABC商事', pol: 'Yokohama', pod: 'Busan', transport_mode: '海上（FCL）', created_at: T(10), updated_at: T(2), data: { fields: {}, rows: [] } },
    { id: 'q2', name: 'R-2 / 東京→上海 部品', ref: 'R-2', status: '提示済み', customer: 'ABC商事 ', pol: 'Tokyo', pod: 'Shanghai', transport_mode: '海上（LCL）', created_at: T(400), updated_at: T(390), data: { fields: {}, rows: [] } },
    { id: 'q3', name: 'R-3 / ほかの会社', ref: 'R-3', status: '失注', customer: 'ほか商事', pol: 'Kobe', pod: 'Busan', transport_mode: '海上（FCL）', created_at: T(5), updated_at: T(5), data: { fields: {}, rows: [] } },
    { id: 'q4', name: 'R-4 / まだつないでいない見積', ref: 'R-4', status: '提示済み', customer: 'ABC商事（旧）', pol: 'Nagoya', pod: 'Busan', transport_mode: '航空', created_at: T(3), updated_at: T(3), data: { fields: {}, rows: [] } },
  ];
  seed.ops_jobs = [
    { id: 'j1', kind: 'spot', title: '機械の輸出（進行）', customer: 'ABC商事', status: 'active', preset_id: 'q1', created_at: T(9), updated_at: T(1), route: 'Yokohama → Busan' },
    { id: 'j2', kind: 'spot', title: 'スポットの輸入', customer: 'ABC商事', status: 'done', preset_id: null, created_at: T(30), updated_at: T(20), route: 'Shanghai → Tokyo', mode: '海上' },
  ];
  seed.master_case_links = [
    { id: 'l1', master_id: 'm-abc', preset_id: 'q1', job_id: null, role: 'customer', sv_roles: [], how: 'auto' },
    { id: 'l2', master_id: 'm-abc', preset_id: 'q2', job_id: null, role: 'customer', sv_roles: [], how: 'auto' },
    { id: 'l3', master_id: 'm-abc', preset_id: null, job_id: 'j2', role: 'customer', sv_roles: [], how: 'auto' },
    { id: 'l4', master_id: 'm-abc', preset_id: 'q3', job_id: null, role: 'customer', sv_roles: [], how: 'off' },
    { id: 'l5', master_id: 'm-xyz', preset_id: 'q1', job_id: null, role: 'sv', sv_roles: ['海上', '輸出ローカル'], how: 'auto' },
    { id: 'l6', master_id: 'm-xyz', preset_id: 'q3', job_id: null, role: 'sv', sv_roles: ['海上'], how: 'auto' },
  ];
  const UNLINKED = [
    { role: 'customer', name: 'ABC商事（旧）', n: 1, preset_ids: ['q4'], job_ids: [] },
    { role: 'sv', name: 'ＸＹＺ運送(株)', n: 2, preset_ids: ['q2', 'q4'], job_ids: [] },
    { role: 'customer', name: '新顔商事', n: 1, preset_ids: ['q3'], job_ids: [] },
    { role: 'sv', name: 'ニュー物流株式会社', n: 1, preset_ids: ['q1'], job_ids: [] },
  ];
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
    const ctx = await b.newContext({ viewport: { width: +(process.env.W || 1400), height: +(process.env.H || 900) }, locale: 'ja-JP' });
    if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
    if (process.env.QUIET) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ quiet: true })); } catch (e) {} });
    await ctx.addInitScript(({ seed, legacy, loggedIn, ME, opts, UNLINKED }) => {
      try {
        localStorage.setItem('fwd.uiMode', 'detail');
        Object.entries(legacy).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v)));
        if (opts.backup) localStorage.setItem('masterLocalBackup_v1', JSON.stringify(opts.backup));
      } catch (e) {}
      if (!loggedIn) return;
      const db = JSON.parse(JSON.stringify(seed));
      if (opts.approval) db.master_requests = [];
      if (opts.excl) db.stats_exclusions = [];
      if (opts.noLinks) delete db.master_case_links;
      window.__db = db;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null, opts: null, one: false, range: null };
        const api = {
          select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, or() { return api; },
          neq(k, v) { st.filters.push(r => r[k] !== v); return api; },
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
            if (st.op === 'select') { window.__sel = window.__sel || {}; window.__sel[t] = (window.__sel[t] || 0) + 1; }
            // 申請テーブルは承認制の試験のときだけ存在する（無いときは未作成のエラー＝従来の動き）
            if ((t === 'master_requests' || t === 'stats_exclusions' || t === 'master_case_links') && !db[t]) return Promise.resolve({ data: null, error: { message: 'relation "' + t + '" does not exist' } }).then(res, rej);
            const rows = (db[t] = db[t] || []);
            // 1 行でも不正（制約違反）なら、まとめて書いた分も全体が失敗する（Postgres と同じ）
            if (opts.badKey && (st.op === 'upsert' || st.op === 'insert') && [].concat(st.payload).some(o => [o.canonical, o.value, o.from_value].includes(opts.badKey) || (o.aliases || []).includes(opts.badKey))) return Promise.resolve({ data: null, error: { message: 'violates check constraint' } }).then(res, rej);
            if (opts.failDetailWrites && t === 'master_details' && st.op !== 'select') return Promise.resolve({ data: null, error: { message: 'new row violates row-level security policy' } }).then(res, rej);
            let data = null;
            if (st.op === 'upsert' || st.op === 'insert') {
              if (t === 'master_case_links' && st.op === 'insert' && [].concat(st.payload).some(o => rows.some(r => r.master_id === o.master_id && (r.preset_id || r.job_id) === (o.preset_id || o.job_id) && r.role === o.role))) return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key value' } }).then(res, rej);
              [].concat(st.payload).forEach(o => {
                const keys = ((st.opts && st.opts.onConflict) || '').split(',').filter(Boolean);
                const i = keys.length ? rows.findIndex(r => keys.every(k => r[k] === o[k])) : -1;
                if (i >= 0) Object.assign(rows[i], o); else rows.push(Object.assign({ id: 'id' + Math.random().toString(36).slice(2) }, o));
                // サーバーのしかけ（mcl_on_vote）のまね：お客様・サブコン・代理店の登録で詳細の行ができる
                if (t === 'master_votes' && ['customer', 'sv', 'agent'].includes(o.field) && db.master_details && !db.master_details.some(d => d.field === o.field && d.value === o.value)) db.master_details.push({ id: 'md-' + Math.random().toString(36).slice(2), field: o.field, value: o.value, details: {} });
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
        from: qb, rpc: name => Promise.resolve(name === 'mcl_unlinked' ? (db.master_case_links ? { data: UNLINKED.filter(u => !db.master_case_links.some(l => l.src_name === u.name) && !(db.synonym_groups || []).some(g => (g.aliases || []).includes(u.name)) && !(db.master_details || []).some(d => d.value === u.name)), error: null } : { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.mcl_unlinked' } }) : { data: name === 'get_my_role' ? (opts.role || 'member') : null, error: null }), channel: () => ch, removeChannel() {}, storage: { from: () => ({}) },
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signOut: () => Promise.resolve({}), signInWithOAuth: () => Promise.resolve({}) },
      };
      window.supabase = { createClient: () => client };
    }, { seed, legacy: (opts.legacy !== undefined ? opts.legacy : legacy), loggedIn, ME, opts, UNLINKED });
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

  const L = '[📂 案件] ';
  const tab = p => p.evaluate(() => { const t = document.querySelector('#mdDetailModal .mt-tab[data-mt="jobs"]'); t && t.click(); });
  const items = p => p.evaluate(() => [...document.querySelectorAll('#mdDetailModal .mlk-item')].map(li => li.dataset.type + ':' + li.dataset.id));
  {
    const { ctx, p, errs } = await open(true, { legacy: {}, role: 'admin' });
    await p.evaluate(async () => { await statsLoadMasterCache(); await mdLoadCloud(); if (window.cloudListPresets) await cloudListPresets(true);
      window.__toasts = []; const t0 = window.quoteShowToast; window.quoteShowToast = function (m) { window.__toasts.push(String(m)); return t0 && t0.apply(this, arguments); }; });
    ok(L + 'マスターの番号を読む（mdIdOf）', await p.evaluate(() => mdIdOf('customer', 'ABC商事') === 'm-abc' && mdIdOf('sv', 'XYZ運送') === 'm-xyz'));
    await p.evaluate(() => { switchCategory('master', document.querySelector('[onclick*="switchCategory(\'master"]')); }); await p.waitForTimeout(1000);
    await p.evaluate(() => statsMasterSetFilter('customer')); await p.waitForTimeout(300);
    ok(L + '中身の無い詳細の行は「＋ 詳細」のまま（番号だけの行）', await p.evaluate(() => { const r = document.querySelector('#statsPane-master tr[data-mvalue="空の会社"] .stats-master-detail-btn'); return !!r && /＋ 詳細/.test(r.textContent) && /📇 詳細/.test(document.querySelector('#statsPane-master tr[data-mvalue="ABC商事"] .stats-master-detail-btn').textContent); }));
    ok(L + '見出しに［🔗 つながっていない名前 4］', await p.evaluate(() => { const b = document.querySelector('.mlk-unl-btn'); return !!b && !b.hidden && /4/.test(b.querySelector('.n').textContent) && /つながっていない名前/.test(b.textContent); }), await p.evaluate(() => (document.querySelector('.mlk-unl-btn') || {}).textContent));
    // お客様の詳細
    await p.evaluate(() => statsToggleMasterDetail('customer', 'ABC商事')); await p.waitForTimeout(500);
    ok(L + 'お客様の詳細に「📂 案件」タブ（担当者の次）', await p.evaluate(() => { const t = [...document.querySelectorAll('#mdDetailModal .mt-tab')].map(b => b.dataset.mt); return t[1] === 'jobs'; }));
    await p.waitForTimeout(400); await tab(p); await p.waitForTimeout(300);
    ok(L + 'タブの要約に件数（3件）', await p.evaluate(() => /3件/.test(document.querySelector('#mdDetailModal .mt-tab[data-mt="jobs"] .mt-sum').textContent)));
    ok(L + '一覧：見積 2 件＋見積なしの進行 1 件（外した見積・ほかのお客様の見積は出ない）・新しい順', JSON.stringify(await items(p)) === JSON.stringify(['q:q1', 'j:j2', 'q:q2']), await items(p));
    ok(L + 'まとめ：見積 2・受注 1・受注率 100%・進行中 1', await p.evaluate(() => { const t = [...document.querySelectorAll('#mdDetailModal .mlk-tile')].map(x => x.textContent); return /見積2受注 1/.test(t[0].replace(/\s/g, '').replace('受注1', '受注 1')) || (/^見積2/.test(t[0].replace(/\s/g, '')) && /受注 1/.test(t[0]) && /100%/.test(t[1]) && /^進行中1/.test(t[2].replace(/\s/g, ''))); }), await p.evaluate(() => [...document.querySelectorAll('#mdDetailModal .mlk-tile')].map(x => x.textContent)));
    ok(L + 'よく出るルート（Yokohama → Busan など）', await p.evaluate(() => /Yokohama → Busan/.test(document.querySelector('#mdDetailModal .mlk-facts').textContent)));
    ok(L + '見積に進行の印（📦 進行中）', await p.evaluate(() => /進行中/.test(document.querySelector('#mdDetailModal .mlk-item[data-id="q1"] .mlk-job').textContent)));
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'mlk-customer.png') });
    // 絞り込み
    await p.selectOption('#mdDetailModal [data-mlk-f="status"]', 'won'); await p.waitForTimeout(200);
    ok(L + '状態「受注」で 1 件', JSON.stringify(await items(p)) === JSON.stringify(['q:q1']));
    await p.selectOption('#mdDetailModal [data-mlk-f="status"]', ''); await p.click('#mdDetailModal [data-mlk="view"][data-v="j"]'); await p.waitForTimeout(200);
    ok(L + '［進行］で見積なしの進行だけ', JSON.stringify(await items(p)) === JSON.stringify(['j:j2']));
    await p.click('#mdDetailModal [data-mlk="view"][data-v="all"]'); await p.selectOption('#mdDetailModal [data-mlk-f="period"]', 'y1'); await p.waitForTimeout(200);
    ok(L + '期間「1 年以内」で古い見積が消える', !(await items(p)).includes('q:q2'));
    await p.selectOption('#mdDetailModal [data-mlk-f="period"]', ''); await p.fill('#mdDetailModal [data-mlk-f="q"]', 'shanghai'); await p.waitForTimeout(200);
    ok(L + '文字で探す（港）・入力中も焦点が残る', JSON.stringify(await items(p)) === JSON.stringify(['j:j2', 'q:q2']) && await p.evaluate(() => document.activeElement && document.activeElement.dataset.mlkF === 'q'), await items(p));
    await p.fill('#mdDetailModal [data-mlk-f="q"]', ''); await p.waitForTimeout(200);
    // 外す
    p.once('dialog', d => d.accept());
    await p.evaluate(() => document.querySelector('#mdDetailModal .mlk-item[data-id="q2"] [data-mlk="unlink"]').click()); await p.waitForTimeout(300);
    await p.evaluate(() => { const b = document.querySelector('.confirm-overlay .confirm-ok, .confirm-overlay button.is-danger, .confirm-overlay [data-ok]'); if (b) b.click(); else { const bs = [...document.querySelectorAll('.confirm-overlay button')]; const x = bs.find(b => /外す/.test(b.textContent)); x && x.click(); } }); await p.waitForTimeout(500);
    ok(L + '✕ で外す：自動のつなぎは「つながない」（off）になり、一覧から消える', await p.evaluate(() => window.__db.master_case_links.find(l => l.id === 'l2').how === 'off') && !(await items(p)).includes('q:q2'));
    // 手でつなぐ
    await p.click('#mdDetailModal [data-mlk="add"]'); await p.waitForTimeout(300);
    await p.fill('#mdDetailModal [data-mlk-f="addQ"]', 'R-4'); await p.waitForTimeout(200);
    ok(L + '［＋ 案件をつなぐ］で候補（つないでいない見積）', await p.evaluate(() => [...document.querySelectorAll('#mdDetailModal .mlk-cand')].map(b => b.dataset.id).join() === 'q4'));
    await p.click('#mdDetailModal .mlk-cand[data-id="q4"]'); await p.waitForTimeout(500);
    ok(L + '選ぶと手のつなぎ（manual）が入り、一覧に「手でつないだ」', await p.evaluate(() => window.__db.master_case_links.some(l => l.master_id === 'm-abc' && l.preset_id === 'q4' && l.how === 'manual' && l.role === 'customer')) && await p.evaluate(() => /手でつないだ/.test((document.querySelector('#mdDetailModal .mlk-item[data-id="q4"]') || {}).textContent || '')));
    // 入力中の印（未保存）にならない
    ok(L + '案件タブの操作では「編集中（未保存）」にならない', await p.evaluate(() => !document.getElementById('mdDetailModal').dataset.mtDirty));
    await p.evaluate(() => statsCloseMasterDetail({ force: true })); await p.waitForTimeout(300);
    // サブコンの詳細
    await p.evaluate(() => statsMasterSetFilter('sv')); await p.waitForTimeout(300);
    await p.evaluate(() => statsToggleMasterDetail('sv', 'XYZ運送')); await p.waitForTimeout(500); await tab(p); await p.waitForTimeout(400);
    ok(L + 'サブコンの詳細にも「📂 案件」：役（海上・輸出ローカル）とお客様', await p.evaluate(() => { const w = document.querySelector('#mdDetailModal .mlk-wrap'); return /サブコンとしての役/.test(w.textContent) && /海上/.test(w.querySelector('.mlk-facts').textContent) && /どのお客様の案件か/.test(w.textContent) && /ABC商事/.test(w.textContent) && /ほか商事/.test(w.textContent); }));
    ok(L + 'サブコンの行に役の札', await p.evaluate(() => [...document.querySelectorAll('#mdDetailModal .mlk-item[data-id="q1"] .mlk-role')].map(x => x.textContent).join() === '海上,輸出ローカル'));
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'mlk-sv.png') });
    // 開く（見積の画面へ）
    await p.evaluate(() => { window.__opened = []; window.opsOpenTarget = t => { window.__opened.push(t); return true; }; });
    await p.evaluate(() => document.querySelector('#mdDetailModal .mlk-item[data-id="q1"] [data-mlk="open"]').click()); await p.waitForTimeout(600);
    ok(L + '［開く］で詳細を閉じて、その見積を開く', await p.evaluate(() => window.__opened.join() === 'q:q1' && (!document.getElementById('mdDetailModal') || document.getElementById('mdDetailModal').hidden)), await p.evaluate(() => window.__opened));
    // つながっていない名前
    await p.evaluate(() => { switchCategory('master', document.querySelector('[onclick*="switchCategory(\'master"]')); }); await p.waitForTimeout(500);
    await p.evaluate(() => mlkOpenUnlinked()); await p.waitForTimeout(500);
    ok(L + '［🔗 つながっていない名前］の窓：お客様の欄 2・サブコンの欄 2', await p.evaluate(() => { const m = document.getElementById('mlkUnlModal'); return !m.hidden && /お客様の欄 2/.test(m.textContent) && /サブコンの欄 2/.test(m.textContent) && /ABC商事（旧）/.test(m.textContent); }));
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'mlk-unlinked.png') });
    await p.evaluate(() => document.querySelector('#mlkUnlModal .mlk-urow [data-u="link"]').click()); await p.waitForTimeout(300);
    ok(L + 'つなぐ先を選ばずに押すと注意だけ', await p.evaluate(() => window.__toasts.some(t => /候補から選んで/.test(t))));
    await p.fill('#mlkUnlModal .mlk-upick', 'ABC商事');
    await p.evaluate(() => document.querySelector('#mlkUnlModal .mlk-urow [data-u="link"]').click()); await p.waitForTimeout(600);
    ok(L + '「この 1 件だけつなぐ」：手のつなぎ（元の名前つき）・一覧から消える', await p.evaluate(() => window.__db.master_case_links.some(l => l.src_name === 'ABC商事（旧）' && l.master_id === 'm-abc' && l.how === 'manual')) && await p.evaluate(() => !/ABC商事（旧）/.test(document.getElementById('mlkUnlModal').textContent)));
    await p.evaluate(() => document.querySelector('#mlkUnlModal [data-u="tab"][data-v="sv"]').click()); await p.waitForTimeout(200);
    ok(L + '別名のボタンは、選ぶ前は「〇〇の別名にする（名寄せ）」・案内に 2 つのボタンの違い', await p.evaluate(() => { const m = document.getElementById('mlkUnlModal'); return m.querySelector('[data-u="alias"]').textContent === '〇〇の別名にする（名寄せ）' && /名寄せ＝/.test(m.querySelector('.mlk-lead').textContent) && /この N 件だけつなぐ/.test(m.querySelector('.mlk-lead').textContent); }));
    await p.fill('#mlkUnlModal .mlk-upick', 'XYZ運送');
    ok(L + 'マスターを選ぶと「「XYZ運送」の別名にする（名寄せ）」になる', await p.evaluate(() => document.querySelector('#mlkUnlModal [data-u="alias"]').textContent === '「XYZ運送」の別名にする（名寄せ）'));
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'mlk-unlinked-picked.png') });
    await p.evaluate(() => document.querySelector('#mlkUnlModal .mlk-urow [data-u="alias"]').click()); await p.waitForTimeout(900);
    ok(L + '「別名にする」：選んだマスターの別名になる', await p.evaluate(() => (window.__db.synonym_groups || []).some(g => g.field === 'sv' && g.canonical === 'XYZ運送' && (g.aliases || []).includes('ＸＹＺ運送(株)'))), await p.evaluate(() => window.__db.synonym_groups));

    // ［＋ マスターに無い会社なら登録］：名前そのままで登録 → 詳細の行ができ、一覧から消える
    await p.evaluate(() => document.querySelector('#mlkUnlModal [data-u="tab"][data-v="customer"]').click()); await p.waitForTimeout(200);
    await p.evaluate(() => document.querySelector('#mlkUnlModal .mlk-urow [data-u="regopen"]').click()); await p.waitForTimeout(200);
    ok(L + '［＋ マスターに無い会社なら登録］で入力欄（種類＝お客様／代理店・会社名は元の名前）', await p.evaluate(() => { const f = document.querySelector('#mlkUnlModal .mlk-regform'); return !!f && [...f.querySelectorAll('.mlk-reg-kind option')].map(o => o.value).join() === 'customer,agent' && f.querySelector('.mlk-reg-v').value === '新顔商事'; }));
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'mlk-unlinked-reg.png') });
    await p.evaluate(() => document.querySelector('#mlkUnlModal [data-u="regsave"]').click()); await p.waitForTimeout(900);
    ok(L + '登録：お客様のマスターに入り（詳細の行ができ）一覧から消える', await p.evaluate(() => window.__db.master_votes.some(v => v.field === 'customer' && v.value === '新顔商事') && window.__db.master_details.some(d => d.field === 'customer' && d.value === '新顔商事') && !/新顔商事/.test(document.getElementById('mlkUnlModal').textContent)), await p.evaluate(() => window.__toasts.slice(-3)));
    // 会社名を直して登録 → 元の書き方を別名にする
    await p.evaluate(() => document.querySelector('#mlkUnlModal [data-u="tab"][data-v="sv"]').click()); await p.waitForTimeout(200);
    await p.evaluate(() => document.querySelector('#mlkUnlModal .mlk-urow [data-u="regopen"]').click()); await p.waitForTimeout(200);
    await p.fill('#mlkUnlModal .mlk-reg-v', 'ニュー物流');
    await p.evaluate(() => document.querySelector('#mlkUnlModal [data-u="regsave"]').click()); await p.waitForTimeout(1200);
    ok(L + '会社名を直して登録：直した名前で登録し、元の書き方を別名に', await p.evaluate(() => window.__db.master_votes.some(v => v.field === 'sv' && v.value === 'ニュー物流') && (window.__db.synonym_groups || []).some(g => g.field === 'sv' && g.canonical === 'ニュー物流' && (g.aliases || []).includes('ニュー物流株式会社'))), await p.evaluate(() => [window.__db.synonym_groups, window.__toasts.slice(-3)]));
    ok(L + 'JS エラーなし', errs.length === 0, errs);
    await ctx.close();
  }
  // SQL を実行する前（表が無い）
  {
    const { ctx, p, errs } = await open(true, { legacy: {}, noLinks: true });
    await p.evaluate(async () => { await statsLoadMasterCache(); await mdLoadCloud(); });
    await p.evaluate(() => { switchCategory('master', document.querySelector('[onclick*="switchCategory(\'master"]')); }); await p.waitForTimeout(800);
    await p.evaluate(() => statsMasterSetFilter('customer')); await p.waitForTimeout(300);
    await p.evaluate(() => statsToggleMasterDetail('customer', 'ABC商事')); await p.waitForTimeout(500); await tab(p); await p.waitForTimeout(400);
    ok(L + '[SQL 前] タブに「まだありません」の案内', await p.evaluate(() => /master_case_links/.test(document.querySelector('#mdDetailModal .mlk-wrap').textContent)));
    await p.evaluate(() => statsCloseMasterDetail({ force: true })); await p.evaluate(() => statsMasterSetFilter('sv')); await p.waitForTimeout(500);
    ok(L + '[SQL 前] つながっていない名前のボタンは出ない', await p.evaluate(() => [...document.querySelectorAll('.mlk-unl-btn')].every(b => b.hidden || !b.offsetParent)));
    ok(L + '[SQL 前] JS エラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  console.log(out.join('\n'));
  console.log(out.some(l => l.startsWith('FAIL')) ? 'NG' : 'OK');
  await b.close(); srv.close();
  process.exit(out.some(l => l.startsWith('FAIL')) ? 1 : 0);
})();
