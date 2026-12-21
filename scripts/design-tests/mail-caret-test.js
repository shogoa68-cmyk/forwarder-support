// ✍ メールを書いている途中にカーソルが本文の先頭へ飛ばない（2026-12・ops-mail.js renderComp／brandLoad）
//   以前は 1 分ごとの裏の読み込み（新着・急ぎ → 会社名・署名の読み直し）や添付の完了で書く欄を描き直すたびに、カーソルが本文の左上へ戻っていた
//   node scripts/design-tests/mail-caret-test.js   （W=390 でスマホ幅も）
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
  let fails = 0;
  const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const W = parseInt(process.env.W || '1400', 10);

  async function open(opts) {
    opts = opts || {};
    const ctx = await b.newContext(opts && opts.phone ? { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, locale: 'ja-JP', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' } : { viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
    if (process.env.CLASSIC) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: false, doc: false })); } catch (e) {} });
    await ctx.addInitScript(arg => {
      const missing = arg.missing;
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
        ],
        allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }, { email: 'tanaka@x.com', role: 'member', member_no: 2 }, { email: 'suzuki@x.com', role: 'member', member_no: 3 }],
        user_profiles: [{ email: 'me@x.com', display_name: '自分' }, { email: 'tanaka@x.com', display_name: '田中' }, { email: 'suzuki@x.com', display_name: '鈴木' }],
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: arg.md || [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      if (arg.oc) db.ops_chat = arg.oc;
      if (arg.qc) db.quote_comments = arg.qc;
      Object.assign(db.quote_presets[0].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });
      window.__iso = iso;
      window.__db = db; window.__writes = [];
      const isLocked = r => r.locked_by && r.locked_by !== 'me@x.com' && (Date.now() - new Date(r.locked_at).getTime()) < 90000;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null };
        const api = {
          select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; }, like(k, pat) { const pre = String(pat).replace(/%$/, ''); st.filters.push(r => String(r[k] || '').startsWith(pre)); return api; },
          gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; },
          in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          upsert(o, opt) { st.op = 'insert'; st.payload = o; st.conf = opt && opt.onConflict; return api; }, insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; }, delete() { st.op = 'delete'; return api; },
          single() { st.single = true; return api; }, maybeSingle() { st.single = true; return api; },
          then(res, rej) {
            if (window.__missing.includes(t)) return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation "public.' + t + '" does not exist' } }).then(res, rej);
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert') {
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), created_by: 'me@x.com', updated_by: 'me@x.com', uploaded_by: 'me@x.com' }, JSON.parse(JSON.stringify(o))));
              if (t === 'ops_mailboxes') made.forEach(r => { if (rows.some(x => x.target === r.target)) { r.__dup = 1; } r.token = 'k7f3q9x2ab'; r.active = true; r.trusted = []; r.ai_off = false; });
              if (made.some(r => r.__dup)) return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate' } }).then(res, rej);
              if (st.conf) { const ks = st.conf.split(','); made.forEach(r => { db[t] = (db[t] || []).filter(x => !ks.every(k => x[k] === r[k])); }); }
              made.forEach(r => db[t].push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (st.op === 'delete') { data = rows.filter(r => st.filters.every(f => f(r))).map(r => ({ id: r.id })); db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)) && !(t === 'quote_presets' && isLocked(r)));   // 編集ロック中は RLS で 0 行
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              data = hit.map(r => ({ id: r.id }));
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
      const ch = { on(ev, f, cb) { if (typeof cb === 'function') (window.__rt = window.__rt || []).push({ f, cb }); return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() { return Promise.resolve(); }, presenceState() { return {}; } };
      const user = { email: 'me@x.com', user_metadata: { full_name: '自分' } };
      const client = {
        from: qb, rpc: (name, a) => { (window.__rpc = window.__rpc || []).push({ name, a }); if (name === 'ops_chat_handled') { const v = a && a.p_undo ? null : { by: 'me@x.com', at: new Date().toISOString(), how: 'button' }; const r = (db.ops_chat || []).find(x => x.id === (a && a.p_id)); if (r) { r.handled = v; r.urgent_ack = v; } return Promise.resolve({ data: v, error: null }); } return Promise.resolve({ data: name === 'get_my_role' ? 'admin' : (name === 'quote_acquire_lock' ? 'OK' : null), error: null }); }, channel: () => ch, removeChannel() {},
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } },
        storage: { from: bk => ({ upload: async (path, f) => { (window.__obj = window.__obj || []).push({ bk, path, size: f && f.size }); return { error: null }; }, remove: async ps => { window.__obj = (window.__obj || []).filter(o => !ps.includes(o.path)); return { error: null }; }, createSignedUrls: async () => ({ data: [], error: null }), download: async path => ({ data: new Blob(['x'], { type: 'application/pdf' }), error: null }), createSignedUrl: async (path, sec, o) => { (window.__signed = window.__signed || []).push({ path, dl: !!(o && o.download) }); return { data: { signedUrl: 'http://127.0.0.1:1/' + path }, error: null }; } }) },
      };
      window.supabase = { createClient: () => client };
    }, { missing: opts.missing || [], md: opts.md || [], oc: opts.oc || null, qc: opts.qc || null });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message + ' @ ' + String(e.stack).split('\n').slice(1,3).join(' | ')));
    p.setDefaultTimeout(10000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1500);
    return { ctx, p, errs };
  }





  const now = new Date().toISOString(), ago = m => new Date(Date.now() - m * 60e3).toISOString();
  const oc = [
    { id: 'M1', target: 'q:B1', kind: 'mail', body: 'ブッキングの件、ETD を教えてください。', created_by: 'yamada@cust.jp', created_at: ago(30), mail: { from: 'yamada@cust.jp', name: '山田', subject: 'Re: ブッキング', known: true, files: [] } },
  ];
  const ph = W < 600, L = ph ? '（スマホ）' : '（PC）';
  const A = await open({ phone: ph, oc });
  const P = A.p;
  const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  await P.evaluate(() => {
    window.CLOUD_CONFIG.opsMailDomain = 'fwd-mail.com';
    window.__db.ops_mailboxes = [{ token: 'k7f3q9x2ab', target: 'q:B1', active: true, trusted: [], ai_off: false }];
    window.__db.ops_mail_senders = [{ email: 'me@x.com', local: 'me', name: '自分' }];
    window.__db.app_settings = [{ key: 'mail_brand', value: { company: '株式会社テスト' } }];
  });
  await P.evaluate(() => { const b = document.querySelector('.cat-btn[aria-controls="tab-ops"]'); window.switchCategory('ops', b); }); await P.waitForTimeout(1500);
  await P.evaluate(() => window.opsOpen('B1')); await P.waitForTimeout(1500);
  await P.evaluate(sel => document.querySelector(sel).click(), ph ? '.opm-ptab-chat' : '#opmHeadChat'); await P.waitForTimeout(1500);
  await P.evaluate(() => window.opsOwnMailLoad(true)); await P.waitForTimeout(400);   // 会社名・署名を読み終えておく
  await C('#omcIdx .omc-ix[data-id="M1"]'); await P.waitForTimeout(250);
  await C('#omcList .omc-m[data-id="M1"] [data-omc="reply"]'); await P.waitForTimeout(800);
  ok('返信の書く欄が開く' + L, !!(await P.$('#omcComp .omc-ed')));
  // 本文に 2 行打って、1 行目の途中にカーソルを置く
  await P.click('#omcComp .omc-ed');
  await P.keyboard.press('Control+Home');
  await P.keyboard.type('hello world');
  await P.keyboard.press('Enter');
  await P.keyboard.type('second line');
  await P.keyboard.press('ArrowUp'); await P.keyboard.press('End');
  for (let i = 0; i < 3; i++) await P.keyboard.press('ArrowLeft');
  const txt = () => P.evaluate(() => document.querySelector('#omcComp .omc-ed').innerText.split('\n').filter(Boolean).slice(0, 2).join('|'));
  // ① 会社名・署名が変わらない読み直し（1 分ごと）→ 書く欄を描き直さない
  const mark = await P.evaluate(() => { const h = document.querySelector('#omcComp .omc-comp-h'); h.__mark = 1; return 1; });
  await P.evaluate(() => window.opsOwnMailLoad(true)); await P.waitForTimeout(400);
  ok('会社名・署名が同じなら、1 分ごとの読み直しで書く欄を描き直さない' + L, mark && await P.evaluate(() => document.querySelector('#omcComp .omc-comp-h').__mark === 1));
  await P.keyboard.type('X');
  ok('読み直しのあとも、打った文字はカーソルの場所に入る' + L, (await txt()) === 'hello woXrld|second line', await txt());
  // ② 会社名・署名が変わった（書く欄を描き直す）→ カーソルは同じ場所のまま
  await P.evaluate(() => { window.__db.app_settings = [{ key: 'mail_brand', value: { company: '株式会社テスト2' } }]; });
  await P.evaluate(() => window.opsOwnMailLoad(true)); await P.waitForTimeout(400);
  ok('描き直しが起きた' + L, await P.evaluate(() => !document.querySelector('#omcComp .omc-comp-h').__mark));
  await P.keyboard.type('Y');
  ok('書く欄を描き直しても、カーソルは本文の先頭へ飛ばない' + L, (await txt()) === 'hello woXYrld|second line', await txt());
  // ③ 範囲を選んでいるとき（2 行目の「second」を選ぶ）→ 描き直しても選んだまま
  await P.keyboard.press('ArrowDown'); await P.keyboard.press('Home');
  for (let i = 0; i < 6; i++) await P.keyboard.press('Shift+ArrowRight');
  await P.evaluate(() => { window.__db.app_settings = [{ key: 'mail_brand', value: { company: '株式会社テスト3' } }]; });
  await P.evaluate(() => window.opsOwnMailLoad(true)); await P.waitForTimeout(400);
  ok('描き直しても、選んだ範囲はそのまま' + L, await P.evaluate(() => String(getSelection())) === 'second', await P.evaluate(() => String(getSelection())));
  await P.keyboard.type('2nd');
  ok('選んだ範囲に打つと置き換わる' + L, (await txt()) === 'hello woXYrld|2nd line', await txt());
  // ④ 件名の途中を直しているとき → 描き直してもカーソルは途中のまま（以前は末尾へ飛んだ）
  await P.click('#omcComp [data-cf="subject"]');
  await P.evaluate(() => { const i = document.querySelector('#omcComp [data-cf="subject"]'); i.setSelectionRange(3, 3); });
  await P.evaluate(() => { window.__db.app_settings = [{ key: 'mail_brand', value: { company: '株式会社テスト4' } }]; });
  await P.evaluate(() => window.opsOwnMailLoad(true)); await P.waitForTimeout(400);
  await P.keyboard.type('Z');
  ok('件名：描き直してもカーソルは途中のまま' + L, await P.evaluate(() => document.querySelector('#omcComp [data-cf="subject"]').value.slice(0, 4)) === 'Re:Z', await P.evaluate(() => document.querySelector('#omcComp [data-cf="subject"]').value));
  ok('ページのエラーなし' + L, !A.errs.length, A.errs);
  await A.ctx.close();
  await b.close(); srv.close();
  console.log(fails ? '❌ NG ' + fails + ' 件' : '✅ すべて OK');
  process.exit(fails ? 1 : 0);
})();
