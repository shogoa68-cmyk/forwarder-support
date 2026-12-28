// 進行管理の［📇 案件の情報］の「👥 関係者」（2026-12）：6 つの組（お客様・取引のかたち・サブコン／代理店・船会社・メールの相手・社内）
// 使い方：node scripts/design-tests/ops-parties-test.js（W=390 でスマホ幅・OUT=<dir> で写真）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = process.env.ROOT || path.resolve(__dirname, '../..');
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0;
  const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const W = parseInt(process.env.W || '1400', 10);

  async function open(opts) {
    opts = opts || {};
    const ctx = await b.newContext({ viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
    if (process.env.CLASSIC) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: false, doc: false })); } catch (e) {} });
    // Design 61：進行管理は開くと「📅 週」。この試験は一覧の表示で確かめる（その日のうちは覚える動きを使う）
    await ctx.addInitScript(() => { try { const t = new Date(); localStorage.setItem('opsView_v1', JSON.stringify({ d: t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'), v: 'list' })); } catch (e) {} });
    await ctx.addInitScript(missing => {
      window.__missing = missing || [];
      try { localStorage.setItem('fwd.uiMode', 'detail');  } catch (e) {}
      const iso = d => { const t = new Date(); t.setDate(t.getDate() + d); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
      const mk = (id, ct, status, follower, extra) => Object.assign({
        id, name: '案件' + id, status, customer: 'X社', created_by: 'tanaka@x.com', owner_email: 'tanaka@x.com',
        updated_at: '2026-11-' + ct + 'T00:00:00Z', ref: 'R-' + id,
        data: { fields: Object.assign({ 'qf-ref': 'R-' + id, 'qf-status': status }, follower ? { 'qf-follower': follower } : {}), rows: [] },
      }, extra || {});
      const fresh = new Date().toISOString();
      const db = {
        quote_presets: [
          mk('B1', '10', '受注', '', { name: '輸出FCL案件' }),
          mk('B2', '11', '受注', '', { name: '輸入AIR案件' }),
          mk('B3', '12', '下書き中', '', { name: '下書き案件' }),
          mk('B4', '13', '受注', '', { name: '編集中の受注', locked_by: 'tanaka@x.com', locked_at: fresh }),
          mk('B5', '14', '受注', '', { name: '上海向け 機械部品', customer: '株式会社サンプル商事' }),
          mk('B6', '15', '受注', '', { name: 'ベトナム向け 建材', customer: 'テスト物産' }),
        ],
        ops_jobs: [
          { id: 'J1', kind: 'spot', title: '展示会の機材 返送', customer: 'イベント社', status: 'active', updated_at: '2026-11-20T00:00:00Z', created_by: 'me@x.com', data: { dir: 'import', mode: '航空（AIR）', coreId: 'IMP2611001-00' } },
          { id: 'J2', kind: 'regular', title: '毎月の部品 定期便', customer: 'X社', status: 'active', updated_at: '2026-11-21T00:00:00Z', created_by: 'me@x.com', data: { dir: 'export', mode: '海上（LCL）', ships: [{ id: 'S1', label: '11月便', date: '2026-11-10', billed: true }, { id: 'S2', label: '12月便', date: '2026-12-08' }] } },
        ],
        ops_guides: [], ops_notes: [], ops_files: [], cp_watch_targets: [], calendar_holidays: [],
        allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }, { email: 'tanaka@x.com', role: 'member', member_no: 2 }, { email: 'suzuki@x.com', role: 'member', member_no: 3 }],
        user_profiles: [{ email: 'me@x.com', display_name: '自分' }, { email: 'tanaka@x.com', display_name: '田中' }, { email: 'suzuki@x.com', display_name: '鈴木' }],
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      Object.assign(db.quote_presets[0].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      // 👥 関係者の材料（B1）
      db.quote_presets[0].customer = 'サンプル商事';
      Object.assign(db.quote_presets[0].data.fields, { 'qf-person': '山田', 'qf-follower': 'suzuki@x.com', 'qf-via': JSON.stringify({ k: 'via', v: '同業フォワード' }),
        'z2-routes-data': JSON.stringify([{ carrier: 'ONE' }]), 'qf-cp-keys': JSON.stringify({ 1: { cr: 'MAERSK', bk: 'BK1' } }),
        'qf-ship-docs': JSON.stringify({ 1: { si: { shipper: { name: 'サンプル商事 株式会社' }, consignee: { name: 'SHANGHAI BUYER CO., LTD.' } } } }) });
      db.quote_presets[0].data.rows = [
        { _type: 'data', cells: ['海上運賃', '', 'ONE'] }, { _type: 'data', cells: ['通関', '', 'みなと通関'] }, { _type: 'data', cells: ['横持ち', '', 'みなと通関'] },
        { _type: 'data', cells: ['現地費用', '', 'Shanghai Agent'] }, { _type: 'data', cells: ['', '', ''] }];
      db.ops_chat = [
        { id: 'M1', target: 'q:B1', kind: 'mail', body: 'お世話になります', mail: { from: 'yamada@sample.co.jp', name: '山田 太郎', subject: '出荷の件' }, created_at: '2026-12-20T01:00:00Z' },
        { id: 'M2', target: 'q:B1', kind: 'mail', body: '追加です', mail: { from: 'sato@sample.co.jp', name: '佐藤', subject: 'Re: 出荷の件' }, created_at: '2026-12-21T01:00:00Z' },
        { id: 'M3', target: 'q:B1', kind: 'mail', body: 'quote', mail: { from: 'ops@shanghai-agent.cn', name: 'Lily', subject: 'Arrival' }, created_at: '2026-12-22T01:00:00Z' },
        { id: 'M4', target: 'q:B1', kind: 'mail', body: 'hi', mail: { from: 'someone@gmail.com', name: 'Unknown', subject: 'hello' }, created_at: '2026-12-22T02:00:00Z' },
        { id: 'M5', target: 'q:B1', kind: 'mail', body: '送りました', mail: { from: 'tanaka@x.com', name: '田中', subject: 'Re: 出荷の件' }, created_at: '2026-12-23T01:00:00Z' },
        { id: 'C1', target: 'q:B1', kind: 'chat', body: 'メモ', created_by: 'me@x.com', created_at: '2026-12-23T02:00:00Z' },
      ];
      db.ops_mailboxes = [{ target: 'q:B1', address: 'c-abcdefghij@example.com', roles: { '@sample.co.jp': 'customer:consignee' } }];
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });
      Object.assign(db.quote_presets[4].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[5].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（LCL）' });
      window.__iso = iso;
      window.__db = db; window.__writes = [];
      const isLocked = r => r.locked_by && r.locked_by !== 'me@x.com' && (Date.now() - new Date(r.locked_at).getTime()) < 90000;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null };
        const api = {
          select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; },
          gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; },
          in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          upsert(o) { st.op = 'insert'; st.payload = o; return api; }, insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; }, delete() { st.op = 'delete'; return api; },
          single() { st.single = true; return api; }, maybeSingle() { st.single = true; return api; },
          then(res, rej) {
            if (t === 'ops_chat' && st.op === 'select') window.__chatReads = (window.__chatReads || 0) + 1;
            if (window.__missing.includes(t)) return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation "public.' + t + '" does not exist' } }).then(res, rej);
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert') {
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), created_by: 'me@x.com', updated_by: 'me@x.com', uploaded_by: 'me@x.com' }, JSON.parse(JSON.stringify(o))));
              made.forEach(r => rows.push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (st.op === 'delete') { data = rows.filter(r => st.filters.every(f => f(r))).map(r => ({ id: r.id })); db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)) && !(t === 'quote_presets' && isLocked(r)));   // 編集ロック中は RLS で 0 行
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              data = hit.map(r => JSON.parse(JSON.stringify(r)));   // select('*') のように行ぜんぶを返す
              window.__writes.push({ t, op: 'update', n: hit.length });
            } else {
              data = rows.filter(r => st.filters.every(f => f(r))).map(r => JSON.parse(JSON.stringify(r)));
              if (st.single) data = data[0] || null;
            }
            return Promise.resolve({ data, error: null }).then(res, rej);
          },
        };
        return api;
      };
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() { return Promise.resolve(); }, presenceState() { return {}; } };
      const user = { email: 'me@x.com', user_metadata: { full_name: '自分' } };
      const client = {
        from: qb, rpc: name => Promise.resolve({ data: name === 'get_my_role' ? 'admin' : (name === 'quote_acquire_lock' ? 'OK' : null), error: null }), channel: () => ch, removeChannel() {},
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } },
        storage: { from: bk => ({ upload: async (path, f) => { (window.__obj = window.__obj || []).push({ bk, path, size: f && f.size }); return { error: null }; }, remove: async ps => { window.__obj = (window.__obj || []).filter(o => !ps.includes(o.path)); return { error: null }; }, createSignedUrls: async () => ({ data: [], error: null }), createSignedUrl: async (path, sec, o) => { (window.__signed = window.__signed || []).push({ path, dl: !!(o && o.download) }); return { data: { signedUrl: 'http://127.0.0.1:1/' + path }, error: null }; } }) },
      };
      window.supabase = { createClient: () => client };
    }, opts.missing || []);
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.setDefaultTimeout(10000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1500);
    return { ctx, p, errs };

  }
  const { ctx, p, errs } = await open();
  const OUT = process.env.OUT || '';
  // マスター（お客様・サブコン・代理店）は作り物で：サンプル商事・みなと通関・Shanghai Agent（代理店）・ONE
  await p.evaluate(() => {
    const M = { customer: { 'サンプル商事': { email: '', details: { contacts: [{ name: '山田', email: 'yamada@sample.co.jp' }] } } }, sv: { 'みなと通関': {}, 'ONE': {} }, agent: { 'Shanghai Agent': {} } };
    const get = (f, v) => (M[f] && M[f][v]) ? Object.assign({ value: v }, M[f][v]) : null;
    window.mdGet = get; window.mdGetCanon = get;
    window.mdGetAll = f => Object.keys(M[f] || {}).map(v => Object.assign({ value: v }, M[f][v]));
    if (window.OpsSender && window.OpsSender.reset) window.OpsSender.reset();
    window.statsIsAgent = v => v === 'Shanghai Agent';
    window.__mdOpened = null; window.mdShowDetailPopup = (f, v) => { window.__mdOpened = [f, v]; };
  });
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  await p.evaluate(() => { const b = document.querySelector('#opmModal .opm-tab[data-v="info"]'); b && b.click(); }); await p.waitForTimeout(1200);
  const G = sel => p.evaluate(s => { const e = document.querySelector('#opmModal .opm-ibox-who ' + s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
  const cust = await G('.opm-pl-cust');
  ok('お客様：名前・ご担当（山田 様）', /サンプル商事/.test(cust || '') && /ご担当：山田 様/.test(cust || ''), cust);
  ok('お客様の立場：メールの画面で決めた立場（コンサイニー）が SI・向きより先', /コンサイニー/.test(cust || '') && !/シッパー/.test((cust || '').split('SI の')[0]), cust);
  ok('お客様：SI の荷送人・荷受人の名前も出す', /SI の荷送人/.test(cust || '') && /SHANGHAI BUYER/.test(cust || ''), cust);
  const via = await G('.opm-pl-via');
  ok('取引のかたち：↳ 同業者経由・経由：同業フォワード', /同業者経由/.test(via || '') && /経由：同業フォワード/.test(via || ''), via);
  const sv = await G('.opm-pl-sv');
  ok('サブコン・代理店：明細の会社を重なりなく（みなと通関 2 行）', /みなと通関/.test(sv || '') && /明細 2 行/.test(sv || '') && (sv.match(/みなと通関/g) || []).length === 1, sv);
  ok('代理店が先頭・代理店はマスターの代理店で開く', await p.evaluate(() => { const li = document.querySelector('#opmModal .opm-pl-sv li'); const b = li && li.querySelector('[data-opm="mdopen"]'); return !!b && b.dataset.v === 'Shanghai Agent' && b.dataset.f === 'agent'; }));
  const cr = await G('.opm-pl-cr');
  ok('船会社：手がかりの MAERSK と見積の航路の ONE', /MAERSK/.test(cr || '') && /ONE/.test(cr || '') && /手がかり/.test(cr || '') && /見積の航路/.test(cr || ''), cr);
  ok('マスターに無い会社は「未登録」・押せない', await p.evaluate(() => { const li = [...document.querySelectorAll('#opmModal .opm-pl-cr li')].find(x => /MAERSK/.test(x.textContent)); return !!li && !li.querySelector('[data-opm="mdopen"]') && /未登録/.test(li.textContent); }));
  const ml = await G('.opm-pl-mail');
  ok('メールの相手：同じ会社（sample.co.jp）は 1 つにまとめて 2 通・2 人・札はお客様・コンサイニー', /2 通/.test(ml || '') && /コンサイニー/.test(ml || '') && /山田/.test(ml || '') && /佐藤/.test(ml || ''), ml);
  ok('メールの相手：分からない差出人は「❓ 未登録」・社内の人は入れない', /未登録/.test(ml || '') && /someone@gmail\.com/.test(ml || '') && !/田中/.test(ml || ''), ml);
  const tm = await G('.opm-pl-team');
  ok('社内：フォロー（鈴木）・見積を作った（田中）・メールを送った（田中）', /鈴木/.test(tm || '') && /フォロー/.test(tm || '') && /田中/.test(tm || '') && /見積を作った/.test(tm || '') && /メールを送った/.test(tm || ''), tm);
  await p.evaluate(() => document.querySelector('#opmModal .opm-pl-cust [data-opm="mdopen"]').click()); await p.waitForTimeout(200);
  ok('名前を押すとマスターの詳細（お客様・サンプル商事）', JSON.stringify(await p.evaluate(() => window.__mdOpened)) === JSON.stringify(['customer', 'サンプル商事']));
  {
    const n0 = await p.evaluate(() => window.__chatReads || 0);
    await p.evaluate(() => document.querySelector('#opmModal .opm-tab[data-v="work"]').click()); await p.waitForTimeout(300);
    await p.evaluate(() => document.querySelector('#opmModal .opm-tab[data-v="info"]').click()); await p.waitForTimeout(600);
    const n1 = await p.evaluate(() => window.__chatReads || 0);
    ok('読み込み：情報のタブを開き直しても ops_chat を読み直さない（数えたときのメールを使う）', n1 === n0 && /2 通/.test(await G('.opm-pl-mail') || ''), { n0, n1 });
  }
  ok('はみ出さない', await p.evaluate(() => { const s = document.querySelector('#opmModal .opm-ibox-who'); return !!s && s.scrollWidth <= s.clientWidth + 1; }));
  if (OUT) await p.locator('#opmModal .opm-ibox-who').screenshot({ path: OUT + '/parties-' + W + '.png' });
  ok('ページのエラーなし', !errs.length, errs);
  await ctx.close(); await b.close(); srv.close();
  console.log(fails ? 'FAILS: ' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
