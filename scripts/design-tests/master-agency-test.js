// 船会社の代理店（js/master-agency.js）：代理店の詳細「🚢 代理している船会社」・肩書きの自動作成・船会社の側の「日本での代理店」・
// リンク集のカード／小窓・見積のサブコン見出しの札・リンク集の「代理店」関係の取り込み（管理者だけ）の試験。
// 偽の Supabase（master-twin-test.js と同じ作り）。実サーバーには接続しない。
//   node scripts/design-tests/master-agency-test.js（THEME=1 で Industry・W=390 でスマホ幅・OUT=フォルダ で画面を保存）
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
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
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
    const ctx = await b.newContext({ viewport: { width: +(process.env.W || 1400), height: +(process.env.H || 900) }, locale: 'ja-JP' });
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
            if (st.op === 'select') { window.__sel = window.__sel || {}; window.__sel[t] = (window.__sel[t] || 0) + 1; }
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

  const L = '[船会社の代理店] ';
  {
    const { ctx, p, errs } = await open(true, { legacy: {}, role: 'admin' });
    await p.evaluate(async () => {
      const V = (f, v) => window.__db.master_votes.push({ field: f, value: v, voter_email: 's@example.com' });
      ['SITC', 'KMTC', 'ダイトーコーポレーション', '日新（横浜）', 'テスト運送'].forEach(v => V('sv', v));
      const D = (v, d) => window.__db.master_details.push({ field: 'sv', value: v, details: d });
      D('SITC', { svTypes: ['FCL CARRIER'] });
      D('KMTC', { svTypes: ['FCL CARRIER'], hqCountry: 'KR' });
      D('ダイトーコーポレーション', { svTypes: ['FCL CARRIER', '船会社代理店'], contacts: [{ name: '田中', phone: '03-1111-2222', email: 'tanaka@daito.example' }] });
      D('日新（横浜）', { svTypes: ['通関業者'] });
      window.__db.carrier_relations = [
        { id: 'r1', carrier_a: 'SITC', carrier_b: 'ダイトーコーポレーション', label: '代理店' },
        { id: 'r2', carrier_a: '日新（横浜）', carrier_b: 'SITC', label: '横浜代理店（輸入）' },
        { id: 'r3', carrier_a: '内外トランスライン', carrier_b: 'NAIGAI TRANS LINES', label: '表記違い' },
      ];
      window._myRole = 'admin';
      await statsLoadMasterCache(); await mdLoadCloud();
      window.__toasts = []; const t0 = window.quoteShowToast; window.quoteShowToast = function (m) { window.__toasts.push(String(m)); return t0 && t0.apply(this, arguments); };
    });
    const det = v => p.evaluate(v => ((window.__db.master_details.find(r => r.field === 'sv' && r.value === v) || {}).details) || null, v);
    await p.evaluate(() => { switchCategory('master', document.querySelector('[onclick*="switchCategory(\'master"]')); }); await p.waitForTimeout(1000);
    await p.evaluate(() => statsMasterSetFilter('sv')); await p.waitForTimeout(300);

    // 船会社の本社の国
    await p.evaluate(() => statsToggleMasterDetail('sv', 'SITC')); await p.waitForTimeout(500);
    ok(L + 'サブコンの詳細の「会社の詳細」に本社の国・代理している船会社の欄', await p.evaluate(() => { const m = document.getElementById('mdDetailModal'); const c = m.querySelector('#md_hqCountry'), a = m.querySelector('#md_agencyOf'); return !!c && !!a && c.closest('.mt-panel').dataset.mt === 'company' && a.closest('.mt-panel').dataset.mt === 'company'; }));
    ok(L + '種別の候補に「船会社代理店」', await p.evaluate(() => /船会社代理店/.test(document.querySelector('#mdDetailModal .master-detail-tags').textContent)));
    await p.fill('#md_hqCountry', '中国（CN）');
    await p.evaluate(() => statsSaveMasterDetail('sv', 'SITC')); await p.waitForTimeout(600);
    ok(L + '本社の国は国コードで保存（種別は消えない）', (await det('SITC')).hqCountry === 'CN' && (await det('SITC')).svTypes[0] === 'FCL CARRIER', await det('SITC'));
    await p.evaluate(() => statsCloseMasterDetail({ force: true }));

    // 取り込みボタン（管理者・未取り込みの代理店関係 2 件）
    await p.evaluate(() => statsToggleMasterDetail('sv', 'ダイトーコーポレーション')); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('#mdDetailModal .mt-tab[data-mt="company"]'); t && t.click(); });
    ok(L + '管理者には［リンク集の代理店関係から取り込む（2 件）］（表記違いは数えない）', await p.evaluate(() => { const b = document.querySelector('#mdDetailModal .ma-ag-import'); return !!b && !b.hidden && /（2 件）/.test(b.textContent); }));
    // 行を足す：SITC 日本総代理店／KMTC 地域 大阪・神戸／自分自身（入れても保存しない）／SITC の重複
    const addRow = async (carrier, role, scope) => {
      await p.evaluate(() => document.querySelector('#mdDetailModal .ma-ag-add').click());
      const i = await p.evaluate(() => document.querySelectorAll('#mdDetailModal .ma-ag-row').length - 1);
      const row = `#mdDetailModal .ma-ag-row >> nth=${i}`;
      await p.locator(row).locator('.ma-ag-carrier').fill(carrier);
      await p.locator(row).locator('.ma-ag-role').selectOption(role);
      if (scope) await p.locator(row).locator('.ma-ag-scope').fill(scope);
    };
    await addRow('SITC', 'general');
    await addRow('KMTC', 'area', '大阪・神戸');
    await addRow('ダイトーコーポレーション', 'general');
    await addRow('SITC', 'general');
    await p.waitForTimeout(200);
    const pv = await p.evaluate(() => document.querySelector('#mdDetailModal .ma-ag-preview').textContent);
    ok(L + '肩書きの見本：中国船会社 SITC の日本総代理店／韓国船会社 KMTC の大阪・神戸の代理店', /中国船会社 SITC の日本総代理店/.test(pv) && /韓国船会社 KMTC の大阪・神戸の代理店/.test(pv), pv);
    ok(L + '行に船会社の国が出る', await p.evaluate(() => /中国/.test(document.querySelectorAll('#mdDetailModal .ma-ag-country')[0].textContent)));
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, '1-代理店の詳細.png') });
    await p.evaluate(() => statsSaveMasterDetail('sv', 'ダイトーコーポレーション')); await p.waitForTimeout(700);
    const dd = await det('ダイトーコーポレーション');
    ok(L + '保存：2 件だけ（自分自身・重複は入れない）・担当者・種別はそのまま', Array.isArray(dd.agencyOf) && dd.agencyOf.length === 2 && dd.agencyOf[0].carrier === 'SITC' && dd.agencyOf[0].role === 'general' && !dd.agencyOf[0].scope && dd.agencyOf[1].carrier === 'KMTC' && dd.agencyOf[1].scope === '大阪・神戸' && dd.contacts.length === 1 && dd.svTypes.length === 2, dd);
    ok(L + 'maAgencyTitle／maAgentsOf', await p.evaluate(() => maAgencyTitle(maAgencyOf('ダイトーコーポレーション')[0]) === '中国船会社 SITC の日本総代理店' && maAgentsOf('SITC').map(a => a.agent).join() === 'ダイトーコーポレーション' && maAgentsOf('テスト運送').length === 0));
    await p.evaluate(() => statsCloseMasterDetail({ force: true }));

    // 船会社の側：日本での代理店（読むだけ）
    await p.evaluate(() => statsToggleMasterDetail('sv', 'SITC')); await p.waitForTimeout(500);
    await p.evaluate(() => { const t = document.querySelector('#mdDetailModal .mt-tab[data-mt="company"]'); t && t.click(); });
    ok(L + '船会社の詳細に「日本での代理店：ダイトーコーポレーション」', await p.evaluate(() => { const e = document.querySelector('#mdDetailModal .master-detail-agents'); return !!e && /日本総代理店：ダイトーコーポレーション/.test(e.textContent); }));
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, '2-船会社の詳細.png') });
    await p.evaluate(() => statsSaveMasterDetail('sv', 'SITC')); await p.waitForTimeout(500);
    ok(L + '船会社を保存しても代理店の一覧は details に入らない', !('_agents' in (await det('SITC'))) && !(await det('SITC')).agencyOf);
    await p.evaluate(() => statsCloseMasterDetail({ force: true }));

    // リンク集のカード・小窓
    ok(L + 'リンク集のカード（船会社）：日本の代理店と電話', await p.evaluate(() => { const h = maBmTileHtml('SITC'); return /日本の代理店/.test(h) && /ダイトーコーポレーション/.test(h) && /03-1111-2222/.test(h); }));
    ok(L + 'リンク集のカード（代理店）：代理している船会社', await p.evaluate(() => { const h = maBmTileHtml('ダイトーコーポレーション'); return /代理している船会社/.test(h) && /SITC 日本総代理店/.test(h) && /KMTC 大阪・神戸の代理店/.test(h); }));
    ok(L + 'リンク集のカード：関係の無い会社には何も出さない', await p.evaluate(() => maBmTileHtml('テスト運送') === ''));
    ok(L + '小窓：代理店なら船会社のリンク集へのボタン', await p.evaluate(() => /bmShowForCarrier\('SITC'/.test(maBmPopHtml('ダイトーコーポレーション'))));

    // 見積のサブコン見出しの札
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(800);
    const setSv = async v => { await p.evaluate(v => { const el = document.querySelector('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual]) [data-field="sv"]'); el.scrollIntoView({ block: 'center' }); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, v); await p.waitForTimeout(600); };
    const hdrChip = () => p.evaluate(() => { const e = document.querySelector('#tableBody tr.subcon-group-header .sv-hdr-agency'); return e && !e.hidden ? e.textContent : ''; });
    await setSv('ダイトーコーポレーション');
    ok(L + '見積の見出し（代理店）：「🚢 SITC 日本総代理店 ほか1」', (await hdrChip()) === '🚢 SITC 日本総代理店 ほか1', await hdrChip());
    if (process.env.OUT) { await p.evaluate(() => { const s = document.querySelector('#e2Steps [data-e2s="4"]'); s && s.click(); }); await p.waitForTimeout(500); await p.evaluate(() => document.querySelector('#tableBody tr.subcon-group-header').scrollIntoView({ block: 'center' })); await p.screenshot({ path: path.join(process.env.OUT, '3-見積の見出し.png') }); }
    await setSv('SITC');
    ok(L + '見積の見出し（船会社）：「日本の代理店：ダイトーコーポレーション」', (await hdrChip()) === '日本の代理店：ダイトーコーポレーション', await hdrChip());
    await setSv('テスト運送');
    ok(L + '見積の見出し：関係の無い会社には出さない', (await hdrChip()) === '');

    // リンク集の「代理店」関係の取り込み（SITC⇔ダイトーは取り込み済みとみなし、日新（横浜）だけ残る）
    ok(L + '取り込み済みの関係は数えない', await p.evaluate(async () => (await maPendingRels()).map(r => r.id).join() === 'r2'));
    await p.evaluate(() => { maOpenRelImport(); });
    await p.waitForSelector('.confirm-dialog .ma-imp-row');
    ok(L + '取り込み画面：立場は「輸入の代理店」・範囲は「横浜」、どちらが代理店かを推し量る（船会社でない方）', await p.evaluate(() => { const r = document.querySelector('.ma-imp-row'); return r.querySelector('.ma-imp-role').value === 'import' && r.querySelector('.ma-imp-scope').value === '横浜' && r.querySelector('.ma-imp-dir').value === '日新（横浜）' && r.querySelector('.ma-imp-on').checked; }));
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, '4-取り込み.png') });
    await p.click('.confirm-dialog .confirm-actions button:not(.btn-cancel)'); await p.waitForTimeout(800);
    const dn = await det('日新（横浜）');
    ok(L + '取り込むと代理店の側に入る（種別は消えない）・元の関係は消さない', dn && dn.agencyOf && dn.agencyOf[0].carrier === 'SITC' && dn.agencyOf[0].role === 'import' && dn.agencyOf[0].scope === '横浜' && dn.svTypes[0] === '通関業者' && await p.evaluate(() => window.__db.carrier_relations.length === 3), dn);
    ok(L + '船会社の日本の代理店は 2 社（総代理店が先）', await p.evaluate(() => maAgentsOf('SITC').map(a => a.agent + ':' + maRoleText(a)).join('／') === 'ダイトーコーポレーション:日本総代理店／日新（横浜）:横浜の輸入の代理店'), await p.evaluate(() => maAgentsOf('SITC').map(a => a.agent + ':' + maRoleText(a)).join('／')));
    ok(L + 'もう取り込むものが無い', await p.evaluate(async () => (await maPendingRels()).length === 0));
    // メンバーには取り込みを出さない
    await p.evaluate(() => { window._myRole = 'member'; });
    ok(L + 'メンバーには取り込みを出さない', await p.evaluate(async () => { window.__db.carrier_relations.push({ id: 'r4', carrier_a: 'KMTC', carrier_b: 'テスト運送', label: '代理店' }); window.bmEnsureRelLoaded && await window.bmEnsureRelLoaded(true); return (await maPendingRels()).length === 0; }));
    ok(L + 'JS エラーなし', errs.length === 0, errs);
    await ctx.close();
  }
  console.log(out.join('\n'));
  console.log(out.some(l => l.startsWith('FAIL')) ? 'NG' : 'OK');
  await b.close(); srv.close();
  process.exit(out.some(l => l.startsWith('FAIL')) ? 1 : 0);
})();
