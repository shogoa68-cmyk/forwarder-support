// ✉ Outlook で返信（2026-12・js/quote/ops-outlook.js＋ops-mail.js の olOpen／olWaitHtml／olCheck／olBandHtml）
//   パソコン：返信・新規は Outlook（mailto）で開く。CC に案件のアドレス・自分は外す・案内の一文・長い本文は切る・⏳→✓ 対応した
//   スマホ：いつもはアプリ。宛先が多い（6 人以上）ときだけ Outlook の入り口
//   node scripts/design-tests/ops-outlook-test.js   （W=390 でスマホ）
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





  const ago = m => new Date(Date.now() - m * 60e3).toISOString();
  const many = ['a1@agent.in', 'a2@agent.in', 'a3@agent.in', 'a4@agent.in', 'a5@agent.in', 'a6@agent.in'];
  const longBody = Array.from({ length: 40 }, (_, i) => (i + 1) + '行目：ブッキングの件、ETD と CY カットを教えてください。よろしくお願いします。').join('\n');
  const oc = [
    { id: 'M1', target: 'q:B1', kind: 'mail', body: longBody, created_by: 'rahul@agent.in', created_at: ago(60), mail: { from: 'rahul@agent.in', name: 'Rahul', subject: 'Booking request', to: ['c-k7f3q9x2ab@fwd-mail.com'], cc: many.concat(['me@x.com', 'tanaka@x.com']), known: true, files: [], qdrop: true } },
    // 📋 引用の全文の試験用：同じ会社（agent.in）との前のやりとり 2 通と、ほかの会社が入ったメール 1 通
    { id: 'M0', target: 'q:B1', kind: 'mail', body: '前のやりとり：CY は大井です。', created_by: 'rahul@agent.in', created_at: ago(300), mail: { from: 'rahul@agent.in', name: 'Rahul', subject: 'Booking request', to: ['c-k7f3q9x2ab@fwd-mail.com'], cc: ['a1@agent.in'], known: true, files: [] } },
    { id: 'S0', target: 'q:B1', kind: 'sent', body: '自社から送った返事です。', created_by: 'me@x.com', created_at: ago(200), mail: { from: 'c-k7f3q9x2ab@fwd-mail.com', name: '自社', subject: 'Re: Booking request', to: ['rahul@agent.in'], cc: [], foot: '――署名――', files: [] } },
    { id: 'MX', target: 'q:B1', kind: 'mail', body: 'ほかの会社のメール（入れない）', created_by: 'yamada@cust.jp', created_at: ago(250), mail: { from: 'yamada@cust.jp', name: '山田', subject: '別件', to: ['c-k7f3q9x2ab@fwd-mail.com'], cc: ['rahul@agent.in'], known: true, files: [] } },
    { id: 'M2', target: 'q:B1', kind: 'mail', body: '見積をお願いします。', created_by: 'yamada@cust.jp', created_at: ago(30), mail: { from: 'yamada@cust.jp', name: '山田', subject: '見積のお願い', to: ['c-k7f3q9x2ab@fwd-mail.com'], cc: [], known: true, files: [] } },
  ];
  const ph = W < 600, L = ph ? '（スマホ）' : '（PC）';
  const A = await open({ phone: ph, oc });
  const P = A.p;
  const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  const has = sel => P.evaluate(sel => !!document.querySelector(sel), sel);
  const txt = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.trim() : ''; }, sel);
  await P.evaluate(() => {
    window.CLOUD_CONFIG.opsMailDomain = 'fwd-mail.com';
    window.__db.ops_mailboxes = [{ token: 'k7f3q9x2ab', target: 'q:B1', active: true, trusted: [], ai_off: false }];
    window.__db.ops_mail_senders = [{ email: 'me@x.com', local: 'me', name: '自分' }];
    window.__db.ops_mail_html = [{ chat_id: 'M1', html: '<p><b>重要：</b><span style="color:#ff0000">赤い字</span></p><table><tr><td>CNTR</td></tr></table><script>alert(1)</script>' }];   // 🎨 文字飾り（受け口が置く）
    window.__db.app_settings = [{ key: 'mail_brand', value: { company: '株式会社テスト' } }, { key: 'own_mail', value: { domains: ['x.com', 'jct.co.jp'], addrs: [] } }];
    try { localStorage.removeItem('omcOlPend_v1'); localStorage.removeItem('omcOlAddr_v1'); localStorage.removeItem('omcOlNote_v1'); localStorage.removeItem('omcOlFont_v1'); } catch (e) {}
  });
  await P.evaluate(() => { const b = document.querySelector('.cat-btn[aria-controls="tab-ops"]'); window.switchCategory('ops', b); }); await P.waitForTimeout(1500);
  await P.evaluate(() => window.opsOpen('B1')); await P.waitForTimeout(1500);
  const openChat = async () => { await P.evaluate(sel => document.querySelector(sel).click(), '#opmTabs [data-v="mail"]'); await P.waitForTimeout(1500); await P.evaluate(() => window.opsOwnMailLoad && window.opsOwnMailLoad(true)); await P.waitForTimeout(400); };
  await openChat();
  ok('ops-outlook.js が読み込まれている' + L, await P.evaluate(() => !!window.OpsOutlook));
  await C('#omcIdx .omc-ix[data-id="M1"]'); await P.waitForTimeout(300);
  const M1 = '#omcList .omc-m[data-id="M1"]', M2 = '#omcList .omc-m[data-id="M2"]';

  if (!ph) {
    const lab = await txt(M1 + ' .omc-reply [data-omc="olreply"]');
    ok('PC：［✉ Outlook で全員に返信（8 人）］が主ボタン', /Outlook で全員に返信（8 人）/.test(lab) && await has(M1 + ' .omc-reply .omc-ol.omc-act-pri'), lab);
    ok('PC：［↩ 返信］［↩↩ 全員に返信］は見える列に無い', !(await has(M1 + ' .omc-reply [data-omc="reply"]')) && !(await has(M1 + ' .omc-reply [data-omc="replyall"]')));
    ok('PC：［➡ 転送］は残る', await has(M1 + ' .omc-reply [data-omc="fwd"]'));
    ok('PC：⋯ の中に「アプリで返信」「アプリで全員に返信」', await has(M1 + ' .omc-more [data-omc="reply"]') && await has(M1 + ' .omc-more [data-omc="replyall"]'));
    ok('PC：［✉ 新規（Outlook）］', (await txt('#omcNewBtn')) === '✉ 新規（Outlook）', await txt('#omcNewBtn'));
    // まずはコピーできないブラウザの動き（いままでどおりリンクに引用の最初の数行）
    await P.evaluate(() => { window.__olCopy = false; window.__olCopied = null; window.__olCopyHook = q => { window.__olCopied = q; }; });
    await C(M1 + ' [data-omc="olreply"]'); await P.waitForTimeout(300);
    ok('PC：押すと確かめる窓が出る', await P.evaluate(() => { const p = document.getElementById('omcOlPop'); return !!p && !p.hidden && /Outlook で全員に返信/.test(p.textContent); }));
    ok('窓：Outlook のアドレスが未登録なら入力欄', await has('#oolAddr'));
    const href = () => P.evaluate(() => document.getElementById('oolGo').getAttribute('href'));
    const parse = h => { const u = new (require('url').URL)(h.replace(/^mailto:/, 'http://x/')); return { to: decodeURIComponent(u.pathname.slice(1)), cc: u.searchParams.get('cc') || '', subject: u.searchParams.get('subject') || '', body: u.searchParams.get('body') || '', len: h.length }; };
    let h = parse(await href());
    ok('リンク：宛先は差出人', h.to === 'rahul@agent.in', h.to);
    ok('リンク：CC に案件のアドレス（先頭）', h.cc.split(',')[0] === 'c-k7f3q9x2ab@fwd-mail.com', h.cc);
    ok('リンク：CC に元の CC の人（6 人）＋社内のほかの人', many.every(a => h.cc.includes(a)) && h.cc.includes('tanaka@x.com'), h.cc);
    ok('リンク：自分（ログインのアドレス）は CC に入らない', !h.cc.includes('me@x.com'), h.cc);
    ok('リンク：件名は Re: 元の件名', h.subject === 'Re: Booking request', h.subject);
    ok('リンク：本文に案内の一文（案件のアドレス入り）', /全員に返信.*c-k7f3q9x2ab@fwd-mail\.com/.test(h.body), h.body.slice(0, 120));
    ok('リンク：長いメールは引用を途中で切り、全体は 1,900 文字以内', h.len <= 1900 && /以下 省略/.test(h.body) && /1行目/.test(h.body), h.len);
    // 会社のアドレスを登録 → 保存・CC から外す
    await P.evaluate(() => { document.getElementById('oolAddr').value = 'Tanaka@x.com'; });
    await C('[data-ool="addr"]'); await P.waitForTimeout(400);
    ok('登録：ops_mail_senders.cc_addr に保存', await P.evaluate(() => (window.__db.ops_mail_senders.find(r => r.email === 'me@x.com') || {}).cc_addr === 'tanaka@x.com'));
    h = parse(await href());
    ok('登録：自分の会社アドレスは CC から外れる・入力欄は消える', !h.cc.includes('tanaka@x.com') && !(await has('#oolAddr')), h.cc);
    // 案内の一文を外す
    await C('[data-ool="note"]'); await P.waitForTimeout(150);
    h = parse(await href());
    ok('案内の一文を外せる', !/全員に返信/.test(h.body), h.body.slice(0, 80));
    await C('[data-ool="note"]'); await P.waitForTimeout(150);
    // CC の人を外す
    await P.evaluate(() => { const i = document.querySelector('#omcOlPop [data-ool-cc="0"]'); i.click(); }); await P.waitForTimeout(150);
    h = parse(await href());
    ok('CC の人のチェックを外すとリンクから外れる（案件のアドレスは外せない）', !h.cc.includes('a1@agent.in') && h.cc.includes('c-k7f3q9x2ab@fwd-mail.com') && !(await has('#omcOlPop .ool-cc.is-case input')), h.cc);
    // Outlook を開く（実際には移動しない）
    await P.evaluate(() => { window.addEventListener('click', e => { if (e.target.closest && e.target.closest('#oolGo')) e.preventDefault(); }, true); });
    await C('#oolGo'); await P.waitForTimeout(400);
    ok('コピーできないブラウザでは、引用はリンクに入れたまま（コピーしない）', await P.evaluate(() => !window.__olCopied));
    ok('開いたら窓は閉じる', await P.evaluate(() => document.getElementById('omcOlPop').hidden));
    ok('⏳ Outlook で返信中 の札', /Outlook で返信中/.test(await txt(M1 + ' .omc-olwait')));
    // 📋 引用の全文をコピー（コピーできるブラウザ）
    await P.evaluate(() => { window.__olCopy = true; window.__olCopied = null; });
    await C(M1 + ' [data-omc="olreply"]'); await P.waitForTimeout(300);
    h = parse(await href());
    ok('コピー：リンクの本文に引用を入れない（貼ったときに二重にならない）', !/元のメッセージ|1行目/.test(h.body) && /全員に返信/.test(h.body), h.body.slice(0, 200));
    ok('コピー：窓に「全文をコピー・いちばん下で Ctrl+V」の説明と［📋 引用をコピー］', /全文.*Ctrl\+V/.test(await txt('#omcOlPop .ool-qcopy')) && /前のやりとり 2 通/.test(await txt('#omcOlPop .ool-qcopy')) && await has('#omcOlPop [data-ool="qcopy"]'), await txt('#omcOlPop .ool-qcopy'));
    await C('#oolGo'); await P.waitForTimeout(400);
    const q = await P.evaluate(() => window.__olCopied);
    ok('コピー：［Outlook を開く］で全文をコピー（40 行目まで）', !!q && /1行目/.test(q.text) && /40行目/.test(q.text), q && q.text.length);
    ok('コピー：見出し（差出人・送信日時・宛先・CC・件名）入り', !!q && /差出人: Rahul <rahul@agent\.in>/.test(q.text) && /宛先: /.test(q.text) && /CC: .*a1@agent\.in/.test(q.text) && /件名: Booking request/.test(q.text));
    ok('コピー：同じ会社との前のやりとり（届いた・送った＋署名）も新しい順に入る', !!q && q.n === 3 && q.text.indexOf('自社から送った返事') < q.text.indexOf('CY は大井') && /――署名――/.test(q.text), q && q.n);
    ok('コピー：ほかの会社が入ったメールは入れない', !!q && !/ほかの会社のメール/.test(q.text));
    ok('コピー：書式つき（HTML）でも入る（Outlook と同じ灰色の線）', !!q && /border-top:solid #e1e1e1/.test(q.html) && /<b>差出人:<\/b>/.test(q.html));
    ok('コピー：終わったらお知らせ（いちばん下で Ctrl+V）', await P.evaluate(() => /いちばん下で Ctrl\+V/.test(document.body.textContent)));
    ok('文字飾り：届いたメールの書式つきの版を使う（太字・色・表）', !!q && /<b>重要：<\/b>/.test(q.html) && /color:\s*(#ff0000|rgb\(255, 0, 0\))/i.test(q.html) && /<table/.test(q.html) && !/<script|alert\(1\)/.test(q.html), q && q.html.slice(0, 400));
    ok('文字飾り：文字（text）の版は今までどおり', !!q && /1行目/.test(q.text) && !/赤い字/.test(q.text));
    ok('引用の文字：既定は 游ゴシック 11pt', !!q && /Yu Gothic/.test(q.html) && /font-size:11pt/.test(q.html), q && q.html.slice(0, 120));
    // 引用の文字を選ぶ（この端末に覚える）
    await C(M1 + ' [data-omc="olreply"]'); await P.waitForTimeout(300);
    ok('引用の文字：窓にフォントと大きさの選択', await has('#omcOlPop select[data-ool-font="k"]') && await has('#omcOlPop select[data-ool-font="s"]'));
    await P.selectOption('#omcOlPop select[data-ool-font="k"]', 'msp'); await P.selectOption('#omcOlPop select[data-ool-font="s"]', '10.5'); await P.waitForTimeout(150);
    await P.evaluate(() => { window.__olCopied = null; }); await C('#omcOlPop [data-ool="qcopy"]'); await P.waitForTimeout(300);
    const q2 = await P.evaluate(() => window.__olCopied);
    ok('引用の文字：選んだ MS P ゴシック 10.5pt でコピー（中身は同じ）', !!q2 && /MS PGothic/.test(q2.html) && /font-size:10\.5pt/.test(q2.html) && /border-top:solid #e1e1e1/.test(q2.html) && q2.text === q.text, q2 && q2.html.slice(0, 120));
    ok('引用の文字：この端末に覚える', await P.evaluate(() => { const v = JSON.parse(localStorage.getItem('omcOlFont_v1') || '{}'); return v.k === 'msp' && v.s === '10.5'; }));
    await C('[data-ool="close"]'); await P.waitForTimeout(150);
    await C(M1 + ' [data-omc="olreply"]'); await P.waitForTimeout(300);
    ok('引用の文字：次に開いても選んだまま', await P.evaluate(() => document.querySelector('#omcOlPop select[data-ool-font="k"]').value === 'msp' && document.querySelector('#omcOlPop select[data-ool-font="s"]').value === '10.5'));
    await C('[data-ool="close"]'); await P.waitForTimeout(150);
    // 📜 長いラリー：返信元＋前の 5 通は全文、それより前は 1 行の要点（古い順）・機密は並べない
    await P.evaluate(() => {
      const ago = m => new Date(Date.now() - m * 60e3).toISOString();
      for (let i = 1; i <= 9; i++) window.__db.ops_chat.push({ id: 'R' + i, target: 'q:B1', kind: 'mail', body: 'Dear Sir,\nラリー' + i + '通目の本文です。\n詳細は以下。', created_by: 'rahul@agent.in', created_at: ago(1000 + i * 60),
        ai: i === 8 ? { sum: 'AIの要点：8通目はCYの変更' } : i === 5 ? { skip: 'confidential' } : null,
        mail: { from: 'rahul@agent.in', name: 'Rahul', subject: i === 7 ? '【社外秘】価格' : 'Booking request', to: ['c-k7f3q9x2ab@fwd-mail.com'], cc: [], known: true, files: [] } });
    });
    await C('[data-omc="close"]'); await P.waitForTimeout(300);
    await openChat();
    await C('#omcIdx .omc-ix[data-id="M1"]'); await P.waitForTimeout(300);
    await C(M1 + ' [data-omc="olreply"]'); await P.waitForTimeout(300);
    ok('長いラリー：窓に「それより前の N 通は 1 行の要点」', /前のやりとり 5 通も・それより前の \d+ 通は 1 行の要点/.test(await txt('#omcOlPop .ool-qcopy')), await txt('#omcOlPop .ool-qcopy'));
    await P.evaluate(() => { window.__olCopied = null; }); await C('#omcOlPop [data-ool="qcopy"]'); await P.waitForTimeout(300);
    const q3 = await P.evaluate(() => window.__olCopied) || { text: '', html: '' };
    const full = (q3.text.match(/^件名: /gm) || []).length;
    ok('長いラリー：全文は返信元＋前の 5 通（見出し 6 つ）', q3.n === 6 && full === 6, q3.n + '/' + full);
    ok('長いラリー：それより前は要点の見出しと説明の一文', /これより前のやりとり（要点・古い順）/.test(q3.text) && /1 通 1 行の要点にしています/.test(q3.text) && /これより前のやりとり/.test(q3.html), q3.text.slice(-600));
    const dig = q3.text.slice(q3.text.indexOf('これより前のやりとり'));
    ok('長いラリー：要点は AI の要点か、あいさつを飛ばした最初の 1 行・古い順', /AIの要点：8通目はCYの変更/.test(dig) && !/ラリー8通目/.test(dig) && /Rahul：ラリー9通目の本文です。/.test(dig) && !/Dear Sir/.test(dig) && dig.indexOf('ラリー9通目') < dig.indexOf('ラリー4通目'), dig);
    ok('長いラリー：機密の印のあるメールは要点に並べない', !/ラリー5通目|ラリー7通目|社外秘/.test(dig), dig);
    ok('長いラリー：全文に入れた分は要点に重ねない', !/ラリー1通目/.test(dig) && /ラリー1通目/.test(q3.text.slice(0, q3.text.indexOf('これより前のやりとり'))), dig);
    await C('[data-ool="close"]'); await P.waitForTimeout(150);
    // Esc は窓だけ閉じる
    await C('#omcNewBtn'); await P.waitForTimeout(300);
    ok('新規：窓が出る（宛先は空・CC は案件のアドレス）', await P.evaluate(() => { const p = document.getElementById('omcOlPop'); return !p.hidden && /新しいメール/.test(p.textContent); }) && parse(await href()).to === '', parse(await href()));
    await P.keyboard.press('Escape'); await P.waitForTimeout(200);
    ok('Esc は窓だけ閉じ、チャットは開いたまま', await P.evaluate(() => document.getElementById('omcOlPop').hidden && !document.getElementById('omcModal').hidden));
    // 自分の Outlook から返信が案件のアドレスに届く → ✓ 対応した
    await P.evaluate(() => { window.__db.ops_chat.push({ id: 'M9', target: 'q:B1', kind: 'mail', body: 'ETD は 1/10 です。', created_by: 'tanaka@x.com', created_at: new Date().toISOString(), mail: { from: 'tanaka@x.com', name: '田中', subject: 'RE: Booking request', to: ['rahul@agent.in'], cc: ['c-k7f3q9x2ab@fwd-mail.com'], known: true, files: [] } }); });
    await C('[data-omc="close"]'); await P.waitForTimeout(300);
    await openChat();
    await C('#omcIdx .omc-ix[data-id="M1"]'); await P.waitForTimeout(500);
    ok('届いたら ops_chat_handled を呼ぶ', await P.evaluate(() => (window.__rpc || []).some(r => r.name === 'ops_chat_handled' && r.a.p_id === 'M1')));
    ok('⏳ の札が消え、✓ 対応した になる', !(await has(M1 + ' .omc-olwait')) && /対応/.test(await txt(M1 + ' .omc-done')), await txt(M1 + ' .omc-done'));
    // ⋯ のアプリで返信 → アプリの書く欄
    await C(M2 + ' .omc-more summary'); await C('#omcIdx .omc-ix[data-id="M2"]'); await P.waitForTimeout(200);
    ok('M2（宛先 1 人）は［✉ Outlook で返信］', /Outlook で返信$/.test(await txt(M2 + ' [data-omc="olreply"]')), await txt(M2 + ' [data-omc="olreply"]'));
    await C(M2 + ' .omc-more [data-omc="reply"]'); await P.waitForTimeout(600);
    ok('⋯ の「アプリで返信」でアプリの書く欄が開く', await has('#omcComp .omc-ed'));
    // 書く欄で宛先を 6 人以上に → 帯
    await P.evaluate(() => { const i = document.querySelector('#omcComp [data-cfq="cc"]'); i.focus(); });
    await P.keyboard.type('b1@v.com, b2@v.com, b3@v.com, b4@v.com, b5@v.com,'); await P.waitForTimeout(400);
    ok('書く欄：宛先・CC が 6 人以上で Outlook を勧める帯', /6 人/.test(await txt('#omcRcpt .omc-olband')), await txt('#omcRcpt .omc-olband'));
    await C('#omcRcpt [data-omc="olcomp"]'); await P.waitForTimeout(300);
    h = parse(await href());
    ok('帯から開くと、書いた宛先・CC が入る', h.to === 'yamada@cust.jp' && h.cc.includes('b5@v.com') && h.cc.includes('c-k7f3q9x2ab@fwd-mail.com'), h);
    await C('[data-ool="close"]');
  } else {
    ok('スマホ：［↩ 返信］がある', await has(M2 + ' .omc-reply [data-omc="reply"]'));
    ok('スマホ：宛先 1 人のメールに Outlook の入り口は無い', !(await has(M2 + ' [data-omc="olreply"]')));
    ok('スマホ：宛先が多い（8 人）メールには小さな［✉ Outlook］', await has(M1 + ' .omc-reply [data-omc="olreply"].omc-ol-sm') && await has(M1 + ' .omc-reply [data-omc="reply"]'));
    ok('スマホ：［✉ 新規］はアプリ', (await txt('#omcNewBtn')) === '✉ 新規');
    await C(M1 + ' [data-omc="olreply"]'); await P.waitForTimeout(300);
    const box = await P.evaluate(() => { const r = document.querySelector('#omcOlPop .ool-box').getBoundingClientRect(); return { w: r.width, b: Math.round(r.bottom), vh: innerHeight, sw: document.documentElement.scrollWidth }; });
    ok('スマホ：窓は下から出て、画面からはみ出さない', box.w <= 390 && box.b <= box.vh && box.sw <= 390, box);
    await P.screenshot({ path: '/tmp/ool-phone.png' });
    await C('[data-ool="close"]');
  }
  if (process.env.SHOT && !ph) { await C(M1 + ' [data-omc="olreply"]'); await P.waitForTimeout(300); await P.screenshot({ path: process.env.SHOT }); }
  ok('ページのエラーなし' + L, !A.errs.length, A.errs);
  await A.ctx.close();
  await b.close(); srv.close();
  console.log(fails ? '❌ NG ' + fails + ' 件' : '✅ すべて OK');
  process.exit(fails ? 1 : 0);
})();
