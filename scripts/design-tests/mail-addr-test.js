// ✉ 届いたメールアドレスの管理（2026-12・マスター管理のタブ・js/mail-addr.js）の試験。
// 偽の Supabase（master-twin-test.js と同じ作り）。実サーバーには接続しない。
//   node scripts/design-tests/mail-addr-test.js（THEME=1 で Industry・W=390 でスマホ幅・OUT=<dir> で写真）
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
            if ((t === 'master_requests' || t === 'stats_exclusions' || (t === 'ops_mail_addr_rules' && opts.noRules)) && !db[t]) return Promise.resolve({ data: null, error: { message: 'relation "' + t + '" does not exist' } }).then(res, rej);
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


  const L = '[メールアドレス] ';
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

  // 署名から会社名の下書き（純粋な関数）
  {
    const { ctx, p, errs } = await open(false, { legacy: {} });
    ok(L + '署名から会社らしい行を拾う', await p.evaluate(() => maddrPickCompanyLine('Thanks\n--\nTan\nGlobal Agency Pte. Ltd.\nTel: +65 1234', 'ga.sg') === 'Global Agency Pte. Ltd.' && maddrPickCompanyLine('よろしくお願いします\n山田\n株式会社テスト物流\n〒100-0001', 'test.co.jp') === '株式会社テスト物流' && maddrPickCompanyLine('hello only', 'x.com') === ''));
    ok(L + 'ドメインから会社名の下書き', await p.evaluate(() => maddrGuessFromDomain('cust-logistics.co.jp') === 'Cust Logistics' && maddrGuessFromDomain('linklog.com') === 'Linklog'));
    ok(L + 'ログインしていないと「ログインすると」', await p.evaluate(async () => { switchCategory('master', document.querySelector('[onclick*="switchCategory(\'master"]')); await new Promise(r => setTimeout(r, 500)); masterSetPane('mailaddr'); await new Promise(r => setTimeout(r, 500)); return /ログインすると/.test(document.getElementById('statsPane-mailaddr').textContent); }));
    ok(L + 'JS エラーなし（未ログイン）', errs.length === 0, errs);
    await ctx.close();
  }

  // 管理者
  {
    const { ctx, p, errs } = await open(true, { legacy: {}, role: 'admin' });
    await seedMail(p);
    await p.waitForFunction(() => window._myRole === 'admin', null, { timeout: 5000 }).catch(() => {});
    await go(p);
    ok(L + 'マスター管理に［✉ メールアドレス］のタブ', await p.evaluate(() => /メールアドレス/.test((document.getElementById('masterTabBtn-mailaddr') || {}).textContent || '') && document.getElementById('statsPane-mailaddr').classList.contains('is-active')));
    ok(L + 'アドレスを @ドメインごとに並べる（送信用のチームのアドレスは出さない）', await p.evaluate(() => {
      const g = [...document.querySelectorAll('#statsPane-mailaddr .maddr-grp')].map(x => x.dataset.d);
      const a = [...document.querySelectorAll('#statsPane-mailaddr .maddr-row')].map(x => x.dataset.a);
      return g.includes('linklog.com') && g.includes('cust.co.jp') && a.length === 6 && !a.includes('yamada@fsupport-jct-ops.com');
    }), await p.evaluate(() => document.getElementById('statsPane-mailaddr').textContent.slice(0, 400)));
    ok(L + '未登録のあるドメインが上', await p.evaluate(() => { const g = [...document.querySelectorAll('#statsPane-mailaddr .maddr-grp')].map(x => x.dataset.d); return g.indexOf('linklog.com') < g.indexOf('cust.co.jp'); }));
    ok(L + '数：未登録 3・お客様 2・自社 1', (await cnt(p, 'none')) === 3 && (await cnt(p, 'customer')) === 2 && (await cnt(p, 'own')) === 1 && (await cnt(p, 'all')) === 6,
      [await cnt(p, 'none'), await cnt(p, 'customer'), await cnt(p, 'own')]);
    ok(L + '担当者のアドレスは「🙋 お客様：Cust Co」', /お客様：Cust Co/.test(await rowOf(p, 'taro@cust.co.jp')));
    ok(L + '同じドメインの人は「担当者は未登録」＋［担当者として登録］', await p.evaluate(() => { const r = document.querySelector('.maddr-row[data-a="hanako@cust.co.jp"]'); return /担当者は未登録/.test(r.textContent) && !!r.querySelector('[data-ma="contact"]') && !r.querySelector('[data-ma="newco"]'); }));
    ok(L + '未登録の行に［担当者として登録］［＋ 新しい会社として登録］［✓ 信頼］［🙈 無視］［👤 自社］', await p.evaluate(() => { const r = document.querySelector('.maddr-row[data-a="seano@linklog.com"]'); return ['contact', 'newco', 'trust', 'ignore', 'own'].every(k => r.querySelector('[data-ma="' + k + '"]')); }));
    ok(L + 'フリーメールのドメインはまとめて登録しない', await p.evaluate(() => /フリーメール/.test(document.querySelector('.maddr-grp[data-d="gmail.com"] .maddr-gh').textContent) && !document.querySelector('.maddr-grp[data-d="gmail.com"] [data-ma="dnewco"]')));
    ok(L + '数を数えるのはサーバーの関数', await p.evaluate(() => (window.__rpc || 0) >= 1));
    // 案件
    await click(p, '.maddr-row[data-a="seano@linklog.com"] [data-ma="cases"]');
    ok(L + '［案件 N ▾］で案件の名前と［案件を見る］', await p.evaluate(() => { const c = document.querySelector('.maddr-row[data-a="seano@linklog.com"] .maddr-cases'); return !!c && /見積A/.test(c.textContent) && !!c.querySelector('[data-ma="case"]'); }));
    // 絞り込み・検索
    await click(p, '.maddr-chip[data-f="none"]');
    ok(L + '「未登録」で絞ると未登録だけ', await p.evaluate(() => [...document.querySelectorAll('.maddr-row')].map(x => x.dataset.a).sort().join(',') === 'mike@linklog.com,seano@linklog.com,someone@gmail.com'));
    await click(p, '.maddr-chip[data-f="all"]');
    await p.fill('#maddrQ', 'cust'); await p.waitForTimeout(300);
    ok(L + '検索（会社名・アドレス）', await p.evaluate(() => [...document.querySelectorAll('.maddr-row')].every(x => /cust/i.test(x.textContent)) && document.querySelectorAll('.maddr-row').length === 2 && document.activeElement.id === 'maddrQ'));
    await p.fill('#maddrQ', ''); await p.waitForTimeout(300);
    // 信頼
    await click(p, '.maddr-row[data-a="someone@gmail.com"] [data-ma="trust"]');
    ok(L + '［✓ 信頼］で表に入り、行に「✓ 信頼」・未登録から外れる', await p.evaluate(() => window.__db.ops_mail_addr_rules.some(r => r.addr === 'someone@gmail.com' && r.kind === 'trust')) && /✓ 信頼/.test(await rowOf(p, 'someone@gmail.com')) && (await cnt(p, 'none')) === 2 && (await cnt(p, 'trust')) === 1);
    ok(L + 'チーム全体の信頼はチャットの「知っている差出人」にも（window.__opsTeamTrust）', await p.evaluate(() => (window.__opsTeamTrust || []).includes('someone@gmail.com')));
    ok(L + '右の一覧「チーム全体で信頼」に出る・案件ごとの信頼・自社のドメインも出る', await p.evaluate(() => { const s = document.querySelector('.maddr-side').textContent; return /someone@gmail\.com/.test(s) && /x@trusted\.biz/.test(s) && /@jctyo\.co\.jp/.test(s); }));
    await click(p, '.maddr-side [data-ma="delrule"][data-v="someone@gmail.com"]');
    ok(L + '右の一覧の ✕ で信頼をやめる', await p.evaluate(() => !window.__db.ops_mail_addr_rules.length) && (await cnt(p, 'none')) === 3);
    // ドメインを無視
    await click(p, '.maddr-grp[data-d="linklog.com"] [data-ma="dignore"]');
    ok(L + '［@ドメイン を無視］で同じ会社の人がまとめて未登録から外れる', await p.evaluate(() => window.__db.ops_mail_addr_rules.some(r => r.addr === '@linklog.com' && r.kind === 'ignore')) && (await cnt(p, 'none')) === 1 && (await cnt(p, 'ignore')) === 2);
    await click(p, '.maddr-grp[data-d="linklog.com"] [data-ma="dunrule"]');
    ok(L + 'ドメインの無視をやめる', (await cnt(p, 'none')) === 3);
    // 案件ごとの信頼を外す
    await click(p, '.maddr-side [data-ma="delbox"]');
    ok(L + '案件ごとの信頼を ✕ で外す（ops_mailboxes.trusted）', await p.evaluate(() => window.__db.ops_mailboxes[0].trusted.length === 0));
    // 新しい会社として登録（ドメインごと・署名から下書き）
    await click(p, '.maddr-grp[data-d="linklog.com"] [data-ma="dnewco"]'); await p.waitForTimeout(500);
    ok(L + '［この会社を登録］で 2 人まとめての登録の欄・会社名は署名から下書き', await p.evaluate(() => { const f = document.querySelector('.maddr-grp[data-d="linklog.com"] > .maddr-form'); return !!f && document.getElementById('maddrFCo').value === 'Linklog Co., Ltd.' && /署名から/.test(f.textContent) && f.querySelectorAll('[data-mi]').length === 2; }),
      await p.evaluate(() => (document.getElementById('maddrFCo') || {}).value));
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'mail-addr-newco.png'), fullPage: false });
    await p.selectOption('#maddrFKind', 'sv'); await p.waitForTimeout(300);
    await p.fill('[data-mn="1"]', 'Mike');
    await click(p, '.maddr-form [data-ma="fsave"]'); await p.waitForTimeout(800);
    {
      const db = await p.evaluate(() => window.__db);
      const d = (db.master_details.find(r => r.field === 'sv' && r.value === 'Linklog Co., Ltd.') || {}).details || {};
      ok(L + '管理者は登録：サブコンのマスター＋担当者 2 人', db.master_votes.some(v => v.field === 'sv' && v.value === 'Linklog Co., Ltd.') && (d.contacts || []).length === 2 && d.contacts.some(c => c.email === 'mike@linklog.com' && c.name === 'Mike'), d);
    }
    ok(L + '登録したら 🚚 サブコン の札になる', /サブコン：Linklog Co\., Ltd\./.test(await rowOf(p, 'seano@linklog.com')) && (await cnt(p, 'sv')) === 2 && (await cnt(p, 'none')) === 1);
    // 担当者として登録
    await click(p, '.maddr-row[data-a="hanako@cust.co.jp"] [data-ma="contact"]');
    ok(L + '［担当者として登録］は会社を選べる（同じドメインの会社が先に選ばれている）', await p.evaluate(() => document.getElementById('maddrFCo').value === 'Cust Co' && document.getElementById('maddrFKind').value === 'customer'));
    ok(L + '会社の選択に「＋ マスターに無い会社を登録…」', await p.evaluate(() => !!document.querySelector('#maddrFCo option[value="__newco"]')));
    await p.evaluate(() => { const s = document.getElementById('maddrFCo'); s.value = '__newco'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(400);
    ok(L + '選ぶと会社名を書く欄（新しい会社として登録の形）に変わる', await p.evaluate(() => { const i = document.getElementById('maddrFCo'); return !!i && i.tagName === 'INPUT'; }), await p.evaluate(() => (document.querySelector('.maddr-form') || {}).textContent));
    await click(p, '.maddr-row[data-a="hanako@cust.co.jp"] [data-ma="contact"]');
    if (!(await p.evaluate(() => document.getElementById('maddrFCo') && document.getElementById('maddrFCo').tagName === 'SELECT'))) await click(p, '.maddr-row[data-a="hanako@cust.co.jp"] [data-ma="contact"]');
    await p.fill('#maddrFName', '花子'); await click(p, '.maddr-form [data-ma="fsave"]'); await p.waitForTimeout(600);
    ok(L + '担当者に入る（Cust Co の担当者 2 人）', await p.evaluate(() => (window.__db.master_details.find(r => r.field === 'customer' && r.value === 'Cust Co').details.contacts || []).some(c => c.email === 'hanako@cust.co.jp' && c.name === '花子')) && /お客様：Cust Co/.test(await rowOf(p, 'hanako@cust.co.jp')) && !/担当者は未登録/.test(await rowOf(p, 'hanako@cust.co.jp')));
    // 自社
    await click(p, '.maddr-row[data-a="someone@gmail.com"] [data-ma="own"]');
    ok(L + '［👤 自社］（管理者）で app_settings の own_mail に入る', await p.evaluate(() => window.__db.app_settings[0].value.addrs.includes('someone@gmail.com')) && (await cnt(p, 'own')) === 2);
    await click(p, '.maddr-side [data-ma="delown"][data-v="someone@gmail.com"]');
    ok(L + '右の一覧の ✕ で自社から外す', await p.evaluate(() => !window.__db.app_settings[0].value.addrs.includes('someone@gmail.com')));
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'mail-addr.png'), fullPage: true });
    ok(L + 'JS エラーなし（管理者）', errs.length === 0, errs);
    await ctx.close();
  }

  // 承認制のメンバー・関数と表がまだのとき
  {
    const { ctx, p, errs } = await open(true, { legacy: {}, role: 'member', approval: true, noRpc: true });
    await seedMail(p);
    await p.waitForFunction(() => window._myRole === 'member', null, { timeout: 5000 }).catch(() => {});
    await go(p);
    ok(L + '関数がまだでも、チャットを読んでここで数える（同じ 6 件）', await p.evaluate(() => document.querySelectorAll('.maddr-row').length === 6 && /SQL ⑫/.test(document.querySelector('.maddr-note').textContent)));
    ok(L + 'ここで数えても届いた数・宛先の数が合う', /届いた 1/.test(await rowOf(p, 'seano@linklog.com')) && /宛先・CC 1/.test(await rowOf(p, 'seano@linklog.com')));
    ok(L + 'メンバーには［👤 自社］を出さない', await p.evaluate(() => !document.querySelector('.maddr-row [data-ma="own"]') && !document.querySelector('[data-ma="down"]')));
    await click(p, '.maddr-row[data-a="someone@gmail.com"] [data-ma="newco"]'); await p.waitForTimeout(400);
    ok(L + '承認制のメンバーは［📨 申請する］', await p.evaluate(() => /申請する/.test(document.querySelector('.maddr-form [data-ma="fsave"]').textContent)));
    await p.fill('#maddrFCo', 'Someone Trading'); await p.selectOption('#maddrFKind', 'agent'); await p.waitForTimeout(300);
    await click(p, '.maddr-form [data-ma="fsave"]'); await p.waitForTimeout(800);
    {
      const rq = await p.evaluate(() => window.__db.master_requests);
      ok(L + '申請（代理店・担当者のアドレスつき）になる・マスターには入れない', rq.length === 1 && rq[0].field === 'agent' && rq[0].value === 'Someone Trading' && ((rq[0].details || {}).contacts || [])[0].email === 'someone@gmail.com'
        && !(await p.evaluate(() => window.__db.master_votes.some(v => v.value === 'Someone Trading'))), rq);
    }
    ok(L + '申請したアドレスに「📨 申請中」', /申請中/.test(await rowOf(p, 'someone@gmail.com')));
    ok(L + 'JS エラーなし（メンバー）', errs.length === 0, errs);
    await ctx.close();
  }
  {
    const { ctx, p, errs } = await open(true, { legacy: {}, role: 'admin', noRules: true });
    await seedMail(p);
    await go(p);
    await click(p, '.maddr-row[data-a="someone@gmail.com"] [data-ma="trust"]');
    ok(L + '表がまだのときは［信頼］で「SQL ⑫ がまだ」と知らせる', await p.evaluate(() => window.__toasts.some(t => /SQL ⑫/.test(t))));
    ok(L + 'JS エラーなし（表なし）', errs.length === 0, errs);
    await ctx.close();
  }

  await b.close(); srv.close();
  console.log(out.join('\n'));
  const ng = out.filter(l => l.startsWith('FAIL')).length;
  console.log('\n' + (ng ? '❌' : '✅') + ' mail-addr：' + (out.length - ng) + ' 件 OK / ' + ng + ' 件 NG');
  process.exit(ng ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
