// 🏷 差出人のラベル（2026-12・チームで共有・js/quote/ops-labels.js）の試験。偽の Supabase（mail-addr-test.js と同じ作り）。
//   node scripts/design-tests/ops-labels-test.js（THEME=1・W=390・OUT=<dir> で写真）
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
      if (!opts.noRules) db.ops_mail_addr_rules = [];
      if (!opts.noLabels) db.ops_mail_labels = [];
      window.__db = db;
      const gv = (r, k) => { const m = /^(\w+)->>(\w+)$/.exec(k); return m ? (r[m[1]] || {})[m[2]] : r[k]; };
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null, opts: null, one: false, range: null };
        const api = {
          select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, or() { return api; },
          is() { return api; }, ilike() { return api; }, gte() { return api; }, lte() { return api; },
          range(a, z) { st.range = [a, z]; return api; },
          eq(k, v) { st.filters.push(r => gv(r, k) === v); return api; },
          in(k, vs) { st.filters.push(r => vs.includes(gv(r, k))); return api; },
          match(o) { st.filters.push(r => Object.keys(o).every(k => r[k] === o[k])); return api; },
          upsert(o, opts) { st.op = 'upsert'; st.payload = o; st.opts = opts; return api; },
          insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; },
          delete() { st.op = 'delete'; return api; },
          single() { st.one = true; return api; }, maybeSingle() { st.one = true; return api; },
          then(res, rej) {
            if (st.op === 'select') { window.__sel = window.__sel || {}; window.__sel[t] = (window.__sel[t] || 0) + 1; }
            // 申請テーブルは承認制の試験のときだけ存在する（無いときは未作成のエラー＝従来の動き）
            if ((t === 'master_requests' || t === 'stats_exclusions' || (t === 'ops_mail_addr_rules' && opts.noRules) || (t === 'ops_mail_labels' && opts.noLabels)) && !db[t]) return Promise.resolve({ data: null, error: { message: 'relation "' + t + '" does not exist' } }).then(res, rej);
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
        from: qb, rpc: (name, a) => { if (name === 'ops_mail_addr_stats') { window.__rpc = (window.__rpc || 0) + 1; return Promise.resolve(opts.noRpc ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } } : { data: db.__stats || [], error: null }); } if (name === 'master_move_kind') { let n = 0; (db.master_attachments || []).forEach(r => { if (r.field === a.p_from && r.value === a.p_value) { r.field = a.p_to; n++; } }); (db.master_news || []).forEach(r => { if (r.field === a.p_from && r.name === a.p_value) { r.field = a.p_to; n++; } }); return Promise.resolve({ data: { moved: n }, error: null }); } return Promise.resolve({ data: name === 'get_my_role' ? (opts.role || 'member') : null, error: null }); }, channel: () => ch, removeChannel() {}, storage: { from: () => ({}) },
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


  const T0 = '2026-12-10T01:00:00Z', T1 = '2026-12-14T03:00:00Z';
  const seedMail = p => p.evaluate(async ({ T0, T1 }) => {
    const db = window.__db;
    db.master_votes.push({ field: 'customer', value: 'Cust Co', voter_email: 's@example.com' }, { field: 'sv', value: '国内運送', voter_email: 's@example.com' });
    db.master_details.push({ field: 'customer', value: 'Cust Co', details: { contacts: [{ name: '太郎', email: 'taro@cust.co.jp' }] } });
    db.app_settings = [{ key: 'own_mail', value: { domains: ['jctyo.co.jp'], addrs: [] } }];
    db.ops_mailboxes = [{ token: 'abcdefghij', target: 'q:11111111-1111-1111-1111-111111111111', active: true, trusted: ['x@trusted.biz'] }];
    db.quote_presets = [{ id: '11111111-1111-1111-1111-111111111111', name: '見積A', customer: 'Cust Co', ref: 'Q-1' }];
    const tg = 'q:11111111-1111-1111-1111-111111111111';
    db.ops_chat = [
      { id: 'm1', target: tg, kind: 'mail', created_at: T1, body: 'Dear team\nplease find\n\nBest regards\nSean O\nLinklog Co., Ltd.\nTel 03-1234-5678\nseano@linklog.com', mail: { from: 'seano@linklog.com', name: 'Sean O', to: ['s-aoki@jctyo.co.jp'], cc: ['mike@linklog.com', 'c-abcdefghij@fsupport-jct-ops.com'] } },
      { id: 'm2', target: tg, kind: 'mail', created_at: T0, body: 'hi', mail: { from: 'taro@cust.co.jp', name: '太郎', to: ['c-abcdefghij@fsupport-jct-ops.com'], cc: ['hanako@cust.co.jp'] } },
      { id: 'm3', target: tg, kind: 'mail', created_at: T0, body: 'yo', mail: { from: 'someone@gmail.com', name: 'Someone', to: [], cc: [] } },
      { id: 's1', target: tg, kind: 'sent', created_at: T1, body: 'reply', mail: { from: 'yamada@fsupport-jct-ops.com', to: ['seano@linklog.com'], cc: [] } },
    ];
    const S = (addr, name, nf, nt, last) => ({ addr, name, n_from: nf, n_to: nt, last_at: last, targets: [tg] });
    db.__stats = [S('seano@linklog.com', 'Sean O', 1, 1, T1), S('mike@linklog.com', null, 0, 1, T1), S('taro@cust.co.jp', '太郎', 1, 0, T0), S('hanako@cust.co.jp', null, 0, 1, T0),
      S('someone@gmail.com', 'Someone', 1, 0, T0), S('s-aoki@jctyo.co.jp', null, 0, 1, T1), S('yamada@fsupport-jct-ops.com', null, 0, 0, T1)];
    await statsLoadMasterCache(); await mdLoadCloud();
    window.__toasts = []; const t0 = window.quoteShowToast; window.quoteShowToast = function (m) { window.__toasts.push(String(m)); return t0 && t0.apply(this, arguments); };
  }, { T0, T1 });
  const go = async p => {
    await p.evaluate(() => { switchCategory('master', document.querySelector('[onclick*="switchCategory(\'master"]')); }); await p.waitForTimeout(800);
    await p.evaluate(() => masterSetPane('mailaddr')); await p.waitForTimeout(1200);
  };
  const cnt = (p, k) => p.evaluate(k => { const b = document.querySelector('#statsPane-mailaddr .maddr-chip[data-f="' + k + '"] span'); return b ? +b.textContent : -1; }, k);
  const rowOf = (p, a) => p.evaluate(a => { const r = document.querySelector('#statsPane-mailaddr .maddr-row[data-a="' + a + '"]'); return r ? r.textContent : ''; }, a);
  const click = async (p, sel) => { await p.evaluate(s => { const e = document.querySelector(s); if (!e) throw new Error('なし: ' + s); e.click(); }, sel); await p.waitForTimeout(500); };

  const L = '[ラベル] ';
  const labels = p => p.evaluate(() => (window.__db.ops_mail_labels || []).map(r => r.addr + '=' + r.label + ':' + r.color).sort().join(','));
  const toasts = p => p.evaluate(() => window.__toasts.join(' / '));

  // 言葉のチェック（相手を評価・否定する言葉は付けない）
  {
    const { ctx, p, errs } = await open(false, { legacy: {} });
    ok(L + '役割・担当の言葉は付けられる', await p.evaluate(() => ['決裁者', '経理', '通関担当', 'ブッキング窓口', '請求書の宛先', 'Decision maker', '英語で連絡'].every(w => !OpsLabels.isBad(w))));
    ok(L + '相手を評価・否定する言葉は止める', await p.evaluate(() => ['返事が遅い', '要注意', 'NG', 'ブラック', '危険', '怪しい人', '面倒', 'しつこい', 'クレーマー', '使えない', 'slow reply', 'rude'].every(w => OpsLabels.isBad(w))));
    ok(L + 'JS エラーなし（未ログイン）', errs.length === 0, errs);
    await ctx.close();
  }

  // メールアドレスの画面で付ける・絞る・外す
  {
    const { ctx, p, errs } = await open(true, { legacy: {}, role: 'admin' });
    await seedMail(p);
    await go(p); await p.waitForTimeout(400);
    ok(L + '行に［🏷 ＋］', await p.evaluate(() => !!document.querySelector('.maddr-row[data-a="seano@linklog.com"] .oml-add')));
    await click(p, '.maddr-row[data-a="seano@linklog.com"] .oml-add');
    ok(L + '押すと小窓（入力・色・範囲・注意書き）', await p.evaluate(() => { const x = document.getElementById('omlPop'); return !!x && !!x.querySelector('#omlIn') && x.querySelectorAll('.oml-col').length === 6 && !!x.querySelector('input[name="omlSc"][value="dom"]') && /評価・否定する言葉は付けないでください/.test(x.textContent) && /チームのみんなに見えます/.test(x.textContent); }));
    ok(L + '例の文は役割の言葉だけ（「返事が遅い」などは出さない）', await p.evaluate(() => { const i = document.getElementById('omlIn'); return /決裁者/.test(i.placeholder) && !/遅い|要注意/.test(document.getElementById('omlPop').textContent + i.placeholder); }));
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'labels-pop.png') });
    // 否定の言葉は保存しない
    await p.fill('#omlIn', '返事が遅い');
    await click(p, '#omlPop [data-oml="save"]');
    ok(L + '否定の言葉は保存しない・やさしい一言', (await labels(p)) === '' && /評価・否定する言葉は付けられません/.test(await toasts(p)), await toasts(p));
    // @ドメインに青で
    await p.fill('#omlIn', '決裁者');
    await click(p, '#omlPop [data-oml="col"][data-c="blue"]');
    await p.check('#omlPop input[name="omlSc"][value="dom"]');
    await click(p, '#omlPop [data-oml="save"]'); await p.waitForTimeout(400);
    ok(L + '［付ける］で表に入る（@ドメイン・青）', (await labels(p)) === '@linklog.com=決裁者:blue', await labels(p));
    ok(L + '同じ会社の人みんなの行に札', await p.evaluate(() => ['seano@linklog.com', 'mike@linklog.com'].every(a => /決裁者/.test((document.querySelector('.maddr-row[data-a="' + a + '"] .oml-chips') || {}).textContent || '')) && !document.querySelector('.maddr-row[data-a="taro@cust.co.jp"] .oml-chips')));
    ok(L + '小窓にも「@linklog.com の人みんな」と出る', await p.evaluate(() => /@linklog\.com の人みんな/.test((document.getElementById('omlPop') || {}).textContent || '')));
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ok(L + 'Esc で閉じる', await p.evaluate(() => !document.getElementById('omlPop')));
    // フリーメールはアドレスだけ・Enter で付ける
    await click(p, '.maddr-row[data-a="someone@gmail.com"] .oml-add');
    ok(L + 'フリーメールは「@ドメインの人みんな」を出さない', await p.evaluate(() => !document.querySelector('#omlPop input[name="omlSc"]')));
    ok(L + 'よく使う言葉の候補に「決裁者」', await p.evaluate(() => !!document.querySelector('#omlPop [data-oml="sug"][data-l="決裁者"]')));
    await p.fill('#omlIn', '経理'); await p.press('#omlIn', 'Enter'); await p.waitForTimeout(500);
    ok(L + 'Enter で付ける（アドレスだけ・灰）', (await labels(p)) === '@linklog.com=決裁者:blue,someone@gmail.com=経理:gray', await labels(p));
    await p.mouse.click(5, 5); await p.waitForTimeout(200);
    ok(L + '外を押すと閉じる', await p.evaluate(() => !document.getElementById('omlPop')));
    // 絞り込み・検索
    ok(L + 'ラベルの絞り込みの札が出る', await p.evaluate(() => document.querySelectorAll('.ma-lbl-filter [data-ma="lbl"]').length === 2));
    await click(p, '.ma-lbl-filter [data-l="決裁者"]');
    ok(L + 'ラベルで絞る', await p.evaluate(() => [...document.querySelectorAll('.maddr-row')].map(x => x.dataset.a).sort().join(',') === 'mike@linklog.com,seano@linklog.com'));
    await click(p, '.ma-lbl-filter [data-l="決裁者"]');
    await p.fill('#maddrQ', '経理'); await p.waitForTimeout(300);
    ok(L + 'ラベルの言葉でも探せる', await p.evaluate(() => [...document.querySelectorAll('.maddr-row')].map(x => x.dataset.a).join(',') === 'someone@gmail.com'));
    await p.fill('#maddrQ', ''); await p.waitForTimeout(300);
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'labels-maddr.png') });
    // チャットにも出る
    await p.evaluate(() => window.opsMailOpen('q:11111111-1111-1111-1111-111111111111', '見積A')); await p.waitForTimeout(1500);
    ok(L + 'チャットの一覧の行に札', await p.evaluate(() => [...document.querySelectorAll('#omcModal .omc-ix')].some(x => /決裁者/.test(x.textContent) && /Sean/.test(x.textContent))),
      await p.evaluate(() => [...document.querySelectorAll('#omcModal .omc-ix')].map(x => x.textContent).join(' | ')));
    await p.evaluate(() => { const x = [...document.querySelectorAll('#omcModal .omc-ix')].find(x => /Sean/.test(x.textContent)); x && x.click(); }); await p.waitForTimeout(500);
    ok(L + '読む欄の差出人の横に札と［🏷］', await p.evaluate(() => { const h = [...document.querySelectorAll('#omcModal .omc-m-h')].find(x => /Sean/.test(x.textContent)); return !!h && /決裁者/.test(h.textContent) && !!h.querySelector('.oml-add'); }));
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'labels-chat.png') });
    await p.evaluate(() => { const h = [...document.querySelectorAll('#omcModal .omc-m-h')].find(x => /Sean/.test(x.textContent)); h.querySelector('.oml-add').click(); }); await p.waitForTimeout(400);
    await p.evaluate(() => document.querySelector('#omlPop [data-oml="del"]').click()); await p.waitForTimeout(600);
    ok(L + '✕ で外すと表から消え、チャットの札も消える', (await labels(p)) === 'someone@gmail.com=経理:gray' && await p.evaluate(() => ![...document.querySelectorAll('#omcModal .omc-m-h')].some(x => /決裁者/.test(x.textContent))), await labels(p));
    ok(L + 'JS エラーなし（管理者）', errs.length === 0, errs);
    await ctx.close();
  }

  // 見るだけの人
  {
    const { ctx, p, errs } = await open(true, { legacy: {}, role: 'viewer' });
    await seedMail(p);
    await p.evaluate(() => { window.__db.ops_mail_labels.push({ id: 'l1', addr: 'seano@linklog.com', label: '窓口', color: 'green' }); });
    await p.waitForFunction(() => window._myRole === 'viewer', null, { timeout: 5000 }).catch(() => {});
    await go(p); await p.waitForTimeout(400);
    ok(L + '見るだけの人にも札は見える', /窓口/.test(await rowOf(p, 'seano@linklog.com')));
    await click(p, '.maddr-row[data-a="seano@linklog.com"] .oml-add');
    ok(L + '見るだけの人は付けられない・外せない', await p.evaluate(() => { const x = document.getElementById('omlPop'); return !!x && !x.querySelector('#omlIn') && !x.querySelector('[data-oml="del"]') && /見るだけ/.test(x.textContent); }));
    ok(L + 'JS エラーなし（見るだけ）', errs.length === 0, errs);
    await ctx.close();
  }

  // 表がまだのとき
  {
    const { ctx, p, errs } = await open(true, { legacy: {}, role: 'admin', noLabels: true });
    await seedMail(p);
    await go(p); await p.waitForTimeout(400);
    ok(L + '表がまだのときは［🏷］を出さない', await p.evaluate(() => document.querySelectorAll('.maddr-row').length === 6 && !document.querySelector('.oml-add') && OpsLabels.missing));
    ok(L + 'JS エラーなし（表なし）', errs.length === 0, errs);
    await ctx.close();
  }

  await b.close(); srv.close();
  console.log(out.join('\n'));
  const ng = out.filter(l => l.startsWith('FAIL')).length;
  console.log('\n' + (ng ? '❌' : '✅') + ' ops-labels：' + (out.length - ng) + ' 件 OK / ' + ng + ' 件 NG');
  process.exit(ng ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
