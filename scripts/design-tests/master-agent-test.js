// 🌏 代理店（2026-12・マスターの 3 つ目の種類 'agent'）：マスターの一覧・詳細・登録、見積の明細のサブコン欄、［代理店へ移す］、差出人の札の試験。
// 偽の Supabase（master-twin-test.js と同じ作り）。実サーバーには接続しない。
//   node scripts/design-tests/master-agent-test.js（THEME=1 で Industry）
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
        from: qb, rpc: (name, a) => { if (name === 'master_move_kind') { let n = 0; (db.master_attachments || []).forEach(r => { if (r.field === a.p_from && r.value === a.p_value) { r.field = a.p_to; n++; } }); (db.master_news || []).forEach(r => { if (r.field === a.p_from && r.name === a.p_value) { r.field = a.p_to; n++; } }); return Promise.resolve({ data: { moved: n }, error: null }); } return Promise.resolve({ data: name === 'get_my_role' ? (opts.role || 'member') : null, error: null }); }, channel: () => ch, removeChannel() {}, storage: { from: () => ({}) },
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

  const L = '[代理店] ';
  const seedAgent = async p => p.evaluate(async () => {
    const V = (f, v) => window.__db.master_votes.push({ field: f, value: v, voter_email: 's@example.com' });
    V('agent', 'Global Agency Pte'); V('sv', '海外代理店A'); V('sv', '国内運送'); V('customer', 'ミス登録 Trading');
    window.__db.master_details.push({ field: 'customer', value: 'ミス登録 Trading', details: { docForm: 'simple', location: 'Hamburg', contacts: [{ name: 'Hans', email: 'hans@miss-tr.de' }] } });
    window.__db.master_details.push({ field: 'agent', value: 'Global Agency Pte', details: { location: 'Singapore', contacts: [{ name: 'Tan', email: 'tan@ga.sg' }] } });
    window.__db.master_details.push({ field: 'sv', value: '海外代理店A', details: { svTypes: ['海外代理店'], location: 'Bangkok', contacts: [{ name: 'Somchai', email: 'som@agent-a.co.th' }] } });
    window.__db.master_details.push({ field: 'sv', value: '国内運送', details: { svTypes: ['運送業者'], contacts: [{ name: '鈴木', email: 'suzuki@kokunai.jp' }] } });
    window.__db.synonym_groups.push({ id: 'ga', field: 'sv', canonical: '海外代理店A', aliases: ['Agent A Co.'] });
    window.__db.master_attachments = [{ id: 'at1', field: 'sv', value: '海外代理店A', file_name: 'rate.pdf', storage_path: 'x/rate.pdf', file_size: 10 }];
    window.__db.master_news = [{ id: 'n1', field: 'sv', name: '海外代理店A', title: '事務所移転', news_date: '2026-12-01' }];
    await statsLoadMasterCache(); await mdLoadCloud();
    window.__toasts = []; const t0 = window.quoteShowToast; window.quoteShowToast = function (m) { window.__toasts.push(String(m)); return t0 && t0.apply(this, arguments); };
  });
  {
    const { ctx, p, errs } = await open(true, { legacy: {}, role: 'admin' });
    await seedAgent(p);
    await p.waitForFunction(() => window._myRole === 'admin', null, { timeout: 5000 }).catch(() => {});
    await p.evaluate(() => { switchCategory('master', document.querySelector('[onclick*="switchCategory(\'master"]')); }); await p.waitForTimeout(1000);
    ok(L + 'マスターの種類の絞り込みに「代理店 1」', await p.evaluate(() => [...document.querySelectorAll('#statsPane-master .master-filter-chip')].some(b => /^代理店\s*1$/.test(b.textContent.trim()))),
      await p.evaluate(() => [...document.querySelectorAll('#statsPane-master .master-filter-chip')].map(b => b.textContent.trim())));
    await p.evaluate(() => statsMasterSetFilter('agent')); await p.waitForTimeout(300);
    ok(L + '代理店で絞ると代理店だけ（サブコンは出ない）', await p.evaluate(() => { const v = [...document.querySelectorAll('#statsPane-master tr[data-mvalue]')].map(t => t.dataset.mvalue); return v.includes('Global Agency Pte') && !v.includes('国内運送'); }));
    await p.evaluate(() => statsToggleMasterDetail('agent', 'Global Agency Pte')); await p.waitForTimeout(500);
    ok(L + '代理店の詳細：タブは 担当者｜📂 案件｜会社の詳細・エリア｜ニュース｜メモ・添付', await p.evaluate(() => [...document.querySelectorAll('#mdDetailModal .mt-tab')].map(b => b.firstChild.textContent.trim()).join('|') === '担当者|📂 案件|会社の詳細・エリア|ニュース|メモ・添付'),
      await p.evaluate(() => [...document.querySelectorAll('#mdDetailModal .mt-tab')].map(b => b.firstChild.textContent.trim())));
    ok(L + '代理店の詳細：住所・得意エリア・担当者の欄（サブコン種別は無い）', await p.evaluate(() => !!document.querySelector('#mdDetailModal #md_location') && !!document.querySelector('#mdDetailModal #md_areas') && !!document.querySelector('#mdDetailModal #md_contacts') && !document.querySelector('#mdDetailModal #md_svTypes') && document.querySelector('#md_location').value === 'Singapore'));
    ok(L + '代理店の詳細の［🔀 種類を変える］はお客様・サブコンへ（代理店へは出ない）', await p.evaluate(() => [...document.querySelectorAll('#mdDetailModal .master-detail-kind-to')].map(b => b.dataset.to).join(',') === 'customer,sv'));
    await p.fill('#md_location', 'Singapore 049315'); await p.evaluate(() => statsSaveMasterDetail('agent', 'Global Agency Pte')); await p.waitForTimeout(500);
    ok(L + '代理店の詳細を保存できる（field=agent）', await p.evaluate(() => (window.__db.master_details.find(r => r.field === 'agent' && r.value === 'Global Agency Pte') || {}).details.location === 'Singapore 049315'));
    await p.evaluate(() => statsCloseMasterDetail({ force: true }));
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'agent-list.png') });
    // 新規登録の種類
    ok(L + '新規登録の種類に「代理店」', await p.evaluate(async () => { statsMasterToggleRegister(); await new Promise(r => setTimeout(r, 300)); const s = document.querySelector('#masterNewField'); const has = !!s && [...s.options].some(o => o.value === 'agent' && /代理店/.test(o.textContent)); if (window.statsMasterCloseRegister) statsMasterCloseRegister(); return has; }));
    // 見積の明細のサブコン欄
    ok(L + 'サブコン欄の候補に代理店も出る（説明に「🌏 代理店」）', await p.evaluate(() => { const o = [...document.querySelectorAll('#svSuggestions option')].find(x => x.value === 'Global Agency Pte'); return !!o && /代理店/.test(o.label) && [...document.querySelectorAll('#svSuggestions option')].some(x => x.value === '国内運送'); }));
    ok(L + 'サブコン欄に入れた代理店は「未登録」にしない／statsIsAgent', await p.evaluate(() => statsMasterState('sv', 'Global Agency Pte') === 'master' && statsIsAgent('Global Agency Pte') && !statsIsAgent('国内運送') && statsMasterState('sv', 'ない会社') === 'none'));
    // 差出人の札（画面の表から）
    ok(L + '差出人：代理店の担当者は 🌏 代理店（紫）、サブコンは 🚚 サブコン', await p.evaluate(() => {
      OpsSender.reset(); const idx = OpsSender.current();
      const a = OpsSender.who({ from: 'tan@ga.sg' }, idx, {}), s = OpsSender.who({ from: 'suzuki@kokunai.jp' }, idx, {});
      const la = OpsSender.label(a), ls = OpsSender.label(s);
      return a.field === 'agent' && la.ic === '🌏' && la.cls === 'agent' && /^代理店：Global Agency Pte/.test(la.t) && s.field === 'sv' && ls.ic === '🚚' && ls.cls === 'sv' && /^サブコン：国内運送/.test(ls.t);
    }));
    ok(L + '差出人：案件のサブコン欄に代理店が入っていれば「この案件の関係者」', await p.evaluate(() => OpsSender.who({ from: 'tan@ga.sg' }, OpsSender.current(), { sv: ['Global Agency Pte'], canon: (f, v) => v }).inCase === true));
    // ［🌏 代理店へ移す］
    await p.evaluate(() => statsMasterSetFilter('sv')); await p.waitForTimeout(300);
    await p.evaluate(() => statsToggleMasterDetail('sv', '海外代理店A')); await p.waitForTimeout(500);
    ok(L + 'サブコンの詳細に［🔀 種類を変える］→［🌏 代理店へ移す］（管理者）', await p.evaluate(() => /代理店へ移す/.test((document.querySelector('#mdDetailModal .master-detail-kind-to[data-to="agent"]') || {}).textContent || '')));
    await p.evaluate(() => { document.querySelector('#mdDetailModal .master-detail-kind').open = true; document.querySelector('#mdDetailModal .master-detail-kind-to[data-to="agent"]').click(); }); await p.waitForTimeout(400);
    ok(L + '押すと確認が出る（移すもの・外すサブコン種別の説明）', await p.evaluate(() => { const d = document.querySelector('.confirm-dialog'); return !!d && /代理店へ移しますか/.test(d.textContent) && /別名 1 件/.test(d.textContent) && /サブコン種別（海外代理店）/.test(d.textContent); }));
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'agent-move-confirm.png') });
    await p.evaluate(() => document.querySelector('.confirm-dialog .btn-primary').click()); await p.waitForTimeout(1500);
    const db = await p.evaluate(() => window.__db);
    ok(L + '移すと代理店のマスターになり、サブコンからは外れる', db.master_votes.some(v => v.field === 'agent' && v.value === '海外代理店A') && !db.master_votes.some(v => v.field === 'sv' && v.value === '海外代理店A'), db.master_votes);
    const ad = (db.master_details.find(r => r.field === 'agent' && r.value === '海外代理店A') || {}).details || {};
    ok(L + '詳細（住所・担当者）が代理店へ写り、サブコン種別は写さない', ad.location === 'Bangkok' && (ad.contacts || [])[0] && ad.contacts[0].email === 'som@agent-a.co.th' && !ad.svTypes, ad);
    ok(L + '別名も代理店へ（サブコン側の別名のまとまりは外す）', db.synonym_groups.some(g => g.field === 'agent' && g.canonical === '海外代理店A' && (g.aliases || []).includes('Agent A Co.')) && !db.synonym_groups.some(g => g.field === 'sv' && g.canonical === '海外代理店A'), db.synonym_groups);
    ok(L + '添付ファイル・ニュースも代理店へ', db.master_attachments[0].field === 'agent' && db.master_news[0].field === 'agent');
    ok(L + '移したあとは代理店の一覧を開く・お知らせ', await p.evaluate(() => statsMasterFieldFilter && statsMasterFieldFilter() === 'agent' && window.__toasts.some(t => /代理店へ移しました/.test(t))));
    ok(L + '移した会社のメールも 🌏 代理店', await p.evaluate(() => { OpsSender.reset(); const w = OpsSender.who({ from: 'som@agent-a.co.th' }, OpsSender.current(), {}); return w.field === 'agent' && OpsSender.label(w).ic === '🌏'; }));
    // お客様で間違えて登録した会社を代理店へ（2026-12）
    await p.waitForTimeout(400);
    await p.evaluate(() => { statsMasterSetFilter('customer'); }); await p.waitForTimeout(300);
    await p.evaluate(() => statsToggleMasterDetail('customer', 'ミス登録 Trading')); await p.waitForTimeout(500);
    ok(L + 'お客様の詳細の［🔀 種類を変える］は代理店・サブコンへ', await p.evaluate(() => [...document.querySelectorAll('#mdDetailModal .master-detail-kind-to')].map(b => b.dataset.to).join(',') === 'sv,agent'));
    await p.evaluate(() => { document.querySelector('#mdDetailModal .master-detail-kind').open = true; document.querySelector('#mdDetailModal .master-detail-kind-to[data-to="agent"]').click(); }); await p.waitForTimeout(400);
    ok(L + 'お客様→代理店：確認（御見積書の形は移さない）', await p.evaluate(() => { const d = document.querySelector('.confirm-dialog'); return !!d && /お客様のマスターから外し、代理店のマスターとして登録/.test(d.textContent) && /御見積書の形/.test(d.textContent); }), await p.evaluate(() => (document.querySelector('.confirm-dialog') || {}).textContent));
    await p.evaluate(() => document.querySelector('.confirm-dialog .btn-primary').click()); await p.waitForTimeout(1500);
    const db2 = await p.evaluate(() => window.__db);
    const cd = (db2.master_details.find(r => r.field === 'agent' && r.value === 'ミス登録 Trading') || {}).details || {};
    ok(L + 'お客様→代理店：登録・詳細（担当者）が移り、お客様からは外れる・関数は customer→agent', db2.master_votes.some(v => v.field === 'agent' && v.value === 'ミス登録 Trading') && !db2.master_votes.some(v => v.field === 'customer' && v.value === 'ミス登録 Trading') && cd.location === 'Hamburg' && !cd.docForm && (cd.contacts || [])[0].email === 'hans@miss-tr.de' && !db2.master_details.some(r => r.field === 'customer' && r.value === 'ミス登録 Trading'), [cd, db2.master_votes.filter(v => v.value === 'ミス登録 Trading')]);
    ok(L + 'JS エラーなし', errs.length === 0, errs);
    await ctx.close();
  }
  // メンバーには［代理店へ移す］を出さない
  {
    const { ctx, p, errs } = await open(true, { legacy: {}, role: 'member' });
    await seedAgent(p);
    await p.evaluate(() => { switchCategory('master', document.querySelector('[onclick*="switchCategory(\'master"]')); }); await p.waitForTimeout(1000);
    await p.evaluate(() => statsToggleMasterDetail('sv', '海外代理店A')); await p.waitForTimeout(500);
    ok(L + 'メンバーには［🔀 種類を変える］を出さない', await p.evaluate(() => !!document.getElementById('mdDetailModal') && !document.querySelector('#mdDetailModal .master-detail-kind')));
    ok(L + 'JS エラーなし（メンバー）', errs.length === 0, errs);
    await ctx.close();
  }
  // 差出人の判定（純粋な関数）
  {
    const S = require(path.join(root, 'フォワーダー支援/js/quote/ops-sender.js'));
    const idx = S.build({ masters: { customer: [{ value: 'C', details: { contacts: [{ email: 'c@c.jp' }] } }], sv: [{ value: 'S', details: { contacts: [{ email: 's@s.jp' }] } }], agent: [{ value: 'A', details: { contacts: [{ email: 'a@a.sg' }] } }] } });
    const lb = f => S.label(S.who({ from: f }, idx, {}));
    ok(L + '[sender] 札は 🙋 お客様／🌏 代理店／🚚 サブコン', lb('c@c.jp').ic === '🙋' && lb('a@a.sg').ic === '🌏' && lb('a@a.sg').cls === 'agent' && lb('s@s.jp').ic === '🚚' && lb('s@s.jp').cls === 'sv');
    ok(L + '[sender] ドメインだけ一致でも代理店', S.who({ from: 'x@a.sg' }, idx, {}).field === 'agent' && S.who({ from: 'x@a.sg' }, idx, { sv: ['A'] }).inCase === true);
  }

  console.log(out.join('\n'));
  console.log(out.some(l => l.startsWith('FAIL')) ? 'NG' : 'OK');
  await b.close(); srv.close();
  process.exit(out.some(l => l.startsWith('FAIL')) ? 1 : 0);
})();
