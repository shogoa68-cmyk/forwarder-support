// 🖼 案件チャット：本文に貼られた画像（インライン画像）を本文の場所に出す／［🤖 AI で読む］（js/quote/ops-mail.js・2026-12）
//   node scripts/design-tests/mail-inline-img-test.js   （W=390 でスマホ幅・SHOT=<png> で画面を撮る）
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
  // ✍ 宛先の札（2026-12）：札のアドレスを「, 」でつないで読む／札を外して入れ直す
  const chipVal = (pg, k) => pg.evaluate(k => [...document.querySelectorAll('#omcComp [data-chips="' + k + '"] .omc-chip-t')].map(b => b.childNodes[0].textContent).join(', '), k);
  const setAddr = async (pg, k, v) => {
    await pg.evaluate(k => { let x; while ((x = document.querySelector('#omcComp [data-chips="' + k + '"] [data-omc="chipx"]'))) x.click(); }, k);
    await pg.fill('#omcComp [data-cfq="' + k + '"]', v); await pg.press('#omcComp [data-cfq="' + k + '"]', 'Enter');
  };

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
      if (arg.as) db.app_settings = arg.as;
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
          upsert(o) { st.op = 'insert'; st.payload = o; return api; }, insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; }, delete() { st.op = 'delete'; return api; },
          single() { st.single = true; return api; }, maybeSingle() { st.single = true; return api; },
          then(res, rej) {
            if (window.__missing.includes(t)) return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation "public.' + t + '" does not exist' } }).then(res, rej);
            if ((window.__fail || []).includes(t)) return Promise.resolve({ data: null, error: { message: 'TypeError: Load failed' } }).then(res, rej);   // 電波が切れた・ログインの更新中
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert') {
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), created_by: 'me@x.com', updated_by: 'me@x.com', uploaded_by: 'me@x.com' }, JSON.parse(JSON.stringify(o))));
              if (t === 'ops_mailboxes') made.forEach(r => { if (rows.some(x => x.target === r.target)) { r.__dup = 1; } r.token = 'k7f3q9x2ab'; r.active = true; r.trusted = []; r.ai_off = false; });
              if (made.some(r => r.__dup)) return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate' } }).then(res, rej);
              made.forEach(r => rows.push(r)); data = st.single ? made[0] : made;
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
    }, { missing: opts.missing || [], md: opts.md || [], oc: opts.oc || null, qc: opts.qc || null, as: opts.as || null });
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

  const Q = await open(W < 600 ? { phone: true } : undefined); const P = Q.p;
  const T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
  const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  await P.evaluate(() => {
    window.CLOUD_CONFIG.opsMailDomain = 'fwd-mail.com';
    // 本物の画像（青い四角）を署名つき URL の代わりに返す
    const cv = document.createElement('canvas'); cv.width = 800; cv.height = 400; const g = cv.getContext('2d'); g.fillStyle = '#2b6cb0'; g.fillRect(0, 0, 800, 400); g.fillStyle = '#fff'; g.font = '48px sans-serif'; g.fillText('BOOKING  ABC MARU', 60, 220);
    const url = cv.toDataURL('image/png');
    const cl = window.cloudGetClient(), sf = cl.storage.from.bind(cl.storage);
    window.__signedMany = [];
    cl.storage.from = bk => Object.assign(sf(bk), { createSignedUrls: async (ps) => { window.__signedMany.push(ps.slice()); return { data: ps.map(p => ({ path: p, signedUrl: url })), error: null }; } });
    const now = new Date().toISOString();
    window.__db.ops_mailboxes = [{ token: 'k7f3q9x2ab', target: 'q:B1', active: true, trusted: ['aoki@a-sha.co.jp'], ai_off: false, roles: {} }];
    window.__db.ops_chat = [
      { id: 'M1', target: 'q:B1', kind: 'mail', body: 'ブッキングの画面を貼ります。\n[cid:image001.png@01db]\nよろしくお願いします。\n青木\n[cid:image009.png@01db]', created_by: 'aoki@a-sha.co.jp', created_at: now,
        mail: { from: 'aoki@a-sha.co.jp', name: '青木', subject: 'ブッキング画面', known: true, auth: { ok: true, spf: 'pass' }, quoted: '前のメール [cid:image003.png@01db]',
          files: [{ n: 'image001.png', s: 52000, t: 'image/png', p: 'q_B1/202612/u/i1_image001.png', inl: 1, cid: 'image001.png@01db', d: [800, 400], h: 'aa' },
                  { n: 'photo.jpg', s: 90000, t: 'image/jpeg', p: 'q_B1/202612/u/i2_photo.jpg', inl: 1, d: [800, 400], h: 'bb' },
                  { n: 'SI.pdf', s: 12000, t: 'application/pdf', p: 'q_B1/202612/u/1_SI.pdf' }] } },
    ];
    window.__imgReq = [];
    const of = window.fetch;
    window.fetch = async (u, init) => {
      if (!String(u).includes('/functions/v1/ops-mail-in')) return of(u, init);
      const b = JSON.parse(init.body); window.__imgReq.push(b);
      const ocr = { t: 'VESSEL\tABC MARU\nETD\t12/24', s: 'ブッキング画面・ABC MARU・ETD 12/24', k: 'table', at: new Date().toISOString(), by: 'me@x.com' };
      return new Response(JSON.stringify({ ok: true, ocr }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
  });
  await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(1200);
  if (W < 600) { await C('#omcModal .omc-ix[data-id="M1"]'); await P.waitForTimeout(800); }   // スマホは一覧から 1 通を開く
  const M = '#omcList .omc-m[data-id="M1"]';
  ok('本文の [cid:] の所に画像が出る（文字の印は出さない）', await P.evaluate(M => { const b = document.querySelector(M + ' .omc-body'); return !!b && !!b.querySelector('.omc-img img[data-omc-img="q_B1/202612/u/i1_image001.png"]') && !/\[cid:/.test(b.textContent) && b.textContent.indexOf('貼ります') < b.textContent.indexOf('よろしく'); }, M));
  ok('画像の位置：「貼ります」と「よろしく」の間', await P.evaluate(M => { const b = document.querySelector(M + ' .omc-body'), fig = b.querySelector('.omc-img'); const before = document.createRange(); before.setStart(b, 0); before.setEndBefore(fig); return /貼ります/.test(before.toString()) && !/よろしく/.test(before.toString()); }, M));
  ok('保存していない画像（署名のロゴ）の印は「保存していません」の札', await P.evaluate(M => { const x = document.querySelectorAll(M + ' .omc-body .omc-img-x'); return x.length === 1 && /保存していません/.test(x[0].textContent); }, M));
  ok('印の無い画像は本文の下に「🖼 本文に貼られた画像」', /本文に貼られた画像/.test(await T(M + ' .omc-imgs') || '') && !!(await P.$(M + ' .omc-imgs img[data-omc-img$="photo.jpg"]')));
  ok('画像は添付の一覧に出さない（PDF だけ）', await P.evaluate(M => { const l = document.querySelector(M + ' .omc-files'); return !!l && /SI\.pdf/.test(l.textContent) && !/image001|photo\.jpg/.test(l.textContent); }, M));
  ok('画像が読み込まれる（署名つき URL をまとめて 1 回）', await P.evaluate(M => [...document.querySelectorAll(M + ' img[data-omc-img]')].every(i => i.complete && i.naturalWidth === 800), M) && (await P.evaluate(() => window.__signedMany.length)) === 1, await P.evaluate(() => window.__signedMany));
  ok('画像は枠からはみ出さない（幅は本文の欄の中）', await P.evaluate(M => { const b = document.querySelector(M + ' .omc-body').getBoundingClientRect(); return [...document.querySelectorAll(M + ' .omc-img-b')].every(x => { const r = x.getBoundingClientRect(); return r.width > 50 && r.right <= b.right + 1 && r.height <= 362; }); }, M));
  ok('一覧の札は 📎（PDF があるので）', /📎/.test(await T('#omcModal .omc-ix[data-id="M1"]') || ''));
  // 引用の中の [cid:] は 🖼 に
  await C(M + ' [data-omc="quote"]'); await P.waitForTimeout(300);
  ok('引用の中の [cid:] も 🖼 に', await P.evaluate(M => { const q = document.querySelector(M + ' .omc-quoted'); return !!q && !/\[cid:/.test(q.textContent) && !!q.querySelector('.omc-img-x'); }, M));
  // 押すと大きく（新しいタブで開く＝openFile）
  ok('画像を押すと大きく（openFile）', await P.evaluate(M => { const b = document.querySelector(M + ' .omc-body .omc-img-b'); return b.dataset.omc === 'file' && b.dataset.i === '0'; }, M));
  // 🤖 AI で読む
  ok('画像ごとに［🤖 AI で読む］（PDF には無い）', (await P.evaluate(M => document.querySelectorAll(M + ' [data-omc="imgai"]').length, M)) === 2);
  await C(M + ' .omc-body [data-omc="imgai"]'); await P.waitForTimeout(400);
  ok('押すと確認の窓（画像の中の名前は伏せられない）', /伏せられません/.test(await T('.confirm-overlay') || ''), await T('.confirm-overlay'));
  await P.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /読む/.test(x.textContent)); b && b.click(); }); await P.waitForTimeout(700);
  ok('受け口に op=imgread（メールの id と画像の番号）', JSON.stringify(await P.evaluate(() => window.__imgReq)) === JSON.stringify([{ op: 'imgread', id: 'M1', i: 0 }]), await P.evaluate(() => window.__imgReq));
  ok('読んだ要点と文字を画像の下に（開いた状態）', await P.evaluate(M => { const d = document.querySelector(M + ' .omc-body .omc-ocr'); return !!d && d.open && /ABC MARU・ETD 12\/24/.test(d.querySelector('summary').textContent) && /VESSEL/.test(d.querySelector('.omc-ocr-t').textContent); }, M));
  ok('［📋 文字をコピー］', !!(await P.$(M + ' .omc-body [data-omc="ocrcopy"]')));
  await C(M + ' .omc-imgs [data-omc="imgai"]'); await P.waitForTimeout(500);
  ok('2 枚目からは確認なしで読む', !(await P.$('.confirm-overlay')) && (await P.evaluate(() => window.__imgReq.length)) === 2, await P.evaluate(() => window.__imgReq));
  // 開き直す（サーバーが表に書いた結果を出す）・古いサーバー（op を知らない）
  await P.evaluate(() => { const f = window.__db.ops_chat[0].mail.files; f[0].ocr = null; f[1].ocr = { t: 'CNTR 40HQ', s: 'コンテナの写真・40HQ', k: 'photo', by: 'tanaka@x.com' }; window.fetch = async () => new Response(JSON.stringify({ ok: false, error: 'bad_input' }), { status: 400, headers: { 'Content-Type': 'application/json' } }); });
  await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
  if (W < 600) { await C('#omcModal .omc-ix[data-id="M1"]'); await P.waitForTimeout(600); }
  ok('開き直すと表に残った結果を出す（読ませた人つき）', await P.evaluate(M => { const d = document.querySelector(M + ' .omc-imgs .omc-ocr'); return !!d && /40HQ/.test(d.textContent) && /田中/.test(d.textContent); }, M));
  await P.evaluate(() => { window.__toasts = []; const o = window.quoteShowToast; window.quoteShowToast = (m, k) => { window.__toasts.push(m); return o && o(m, k); }; });
  await C(M + ' .omc-body [data-omc="imgai"]'); await P.waitForTimeout(500);
  ok('サーバーが古いときは「入れ直してください」', (await P.evaluate(() => window.__toasts)).some(t => /古い/.test(t)), await P.evaluate(() => window.__toasts));
  // この機能より前に届いたメール（画像は残っていない）は「残っていません・元のメールで」と読める札
  await P.evaluate(() => { window.__db.ops_chat.push({ id: 'M0', target: 'q:B1', kind: 'mail', body: 'switch SITC schedule\n[cid:62c9744a-5019]\nThank you.', created_by: 'aoki@a-sha.co.jp', created_at: '2026-12-22T10:30:10Z',
    mail: { from: 'aoki@a-sha.co.jp', name: '青木', subject: '古いメール', known: true, auth: { ok: true }, files: [] } }); });
  await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
  await C('#omcModal .omc-ix[data-id="M0"]'); await P.waitForTimeout(600);
  ok('前に届いたメールは「画像（残っていません・元のメールで見てください）」', /残っていません・元のメールで見てください/.test(await T('#omcList .omc-m[data-id="M0"] .omc-body .omc-img-x.is-old') || ''), await T('#omcList .omc-m[data-id="M0"] .omc-body'));
  // 🖼 添付で届いた画像も本文の下に絵で出す（2026-12）
  await P.evaluate(() => {
    const cv = document.createElement('canvas'); cv.width = 40; cv.height = 40; cv.getContext('2d').fillRect(0, 0, 40, 40);
    const tiny = cv.toDataURL('image/png'), cl = window.cloudGetClient(), from0 = cl.storage.from;
    cl.storage.from = bk => { const o = from0(bk), m0 = o.createSignedUrls; return Object.assign(o, { createSignedUrls: async ps => { const r = await m0(ps); r.data.forEach(x => { if (/tiny/.test(x.path)) x.signedUrl = tiny; }); return r; } }); };
    const t0 = new Date(Date.now() + 1000).toISOString(), t1 = new Date(Date.now() + 2000).toISOString();
    const A = (n, s, i) => ({ n, s, t: 'image/png', p: 'q_B1/202612/v/' + i + '_' + n });
    window.__db.ops_chat.push(
      { id: 'MA0', target: 'q:B1', kind: 'mail', body: '署名つきのメール', created_by: 'aoki@a-sha.co.jp', created_at: t0,
        mail: { from: 'aoki@a-sha.co.jp', name: '青木', subject: '前のメール', known: true, auth: { ok: true }, files: [A('sig.png', 40796, 1)] } },
      { id: 'MA1', target: 'q:B1', kind: 'mail', body: '画面を送ります。', created_by: 'aoki@a-sha.co.jp', created_at: t1,
        mail: { from: 'aoki@a-sha.co.jp', name: '青木', subject: '添付の画像', known: true, auth: { ok: true }, files: [A('image001.png', 72819, 2), A('logo.png', 900, 3), A('tiny.png', 20000, 4), A('sig.png', 40796, 5), { n: 'IV.pdf', s: 30000, t: 'application/pdf', p: 'q_B1/202612/v/6_IV.pdf' }] } });
  });
  await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
  const MA = '#omcList .omc-m[data-id="MA1"]';
  ok('一覧の札：画像の数「🖼 2」と 📎（PDF）', await P.evaluate(() => { const s = document.querySelector('#omcModal .omc-ix[data-id="MA1"]'); return !!s && /🖼 2/.test(s.querySelector('.omc-ix-img').textContent) && /📎/.test(s.textContent); }), await T('#omcModal .omc-ix[data-id="MA1"]'));
  ok('一覧の札：前のメール（署名の画像 1 枚）は「🖼 1」で 📎 は出さない', await P.evaluate(() => { const s = document.querySelector('#omcModal .omc-ix[data-id="MA0"]'); return !!s && /🖼 1/.test(s.textContent) && !s.querySelector('.omc-ix-clip'); }), await T('#omcModal .omc-ix[data-id="MA0"]'));
  await C('#omcModal .omc-ix[data-id="MA1"]'); await P.waitForTimeout(900);
  ok('添付の画像を本文の下に「🖼 添付の画像」で絵に（小さいロゴ・前のメールと同じ画像は出さない）', await P.evaluate(MA => { const b = document.querySelector(MA + ' .omc-imgs'); if (!b) return false; const ps = [...b.querySelectorAll('img[data-omc-img]')].map(i => i.dataset.omcImg); return /添付の画像/.test(b.textContent) && ps.some(p => /image001/.test(p)) && !ps.some(p => /logo|sig/.test(p)); }, MA), await T(MA + ' .omc-imgs'));
  ok('読んでみて小さかった画像（40×40）は隠し、枚数を直す', await P.evaluate(MA => { const b = document.querySelector(MA + ' .omc-imgs'); const f = b && b.querySelector('img[data-omc-img*="tiny"]'); return !!f && f.closest('figure').hidden && getComputedStyle(f.closest('figure')).display === 'none' && /1 枚/.test(b.querySelector('.omc-imgs-n').textContent); }, MA), await T(MA + ' .omc-imgs'));
  ok('添付の一覧には名前が残る（［🤖 AI で読む］は絵の下にだけ）', await P.evaluate(MA => { const l = document.querySelector(MA + ' .omc-files'); const im = document.querySelector(MA + ' .omc-imgs figure:not([hidden])'); return !!l && /image001\.png/.test(l.textContent) && /IV\.pdf/.test(l.textContent) && !l.querySelector('button[data-i="0"] ~ [data-omc="imgai"]') && !!im && !!im.querySelector('[data-omc="imgai"][data-i="0"]'); }, MA));
  ok('添付の画像を押すと大きく（openFile・元の番号）', await P.evaluate(MA => { const x = document.querySelector(MA + ' .omc-imgs .omc-img-b'); return !!x && x.dataset.omc === 'file' && x.dataset.i === '0'; }, MA));
  ok('添付の画像は欄の中に収まる', await P.evaluate(MA => { const b = document.querySelector(MA + ' .omc-body').getBoundingClientRect(); return [...document.querySelectorAll(MA + ' .omc-imgs figure:not([hidden]) .omc-img-b')].every(x => { const r = x.getBoundingClientRect(); return r.width > 50 && r.right <= b.right + 1 && r.height <= 262; }); }, MA));
  if (W >= 600) { await C('#omcModal .omc-ix[data-id="MA0"]'); await P.waitForTimeout(600); } else { await C('#omcModal .omc-ix[data-id="MA0"]'); await P.waitForTimeout(600); }
  ok('前のメールでは同じ画像（sig.png）を出す', !!(await P.$('#omcList .omc-m[data-id="MA0"] .omc-imgs img[data-omc-img$="sig.png"]')));
  if (process.env.SHOT) { await C('#omcModal .omc-ix[data-id="MA1"]'); await P.waitForTimeout(800); }
  if (process.env.SHOT) { await P.evaluate(M => document.querySelector(M).scrollIntoView(), MA); await P.waitForTimeout(300); await P.screenshot({ path: process.env.SHOT }); }
  ok('ページのエラーなし', Q.errs.length === 0, Q.errs);
  await Q.ctx.close();
  await b.close(); srv.close();
  console.log(fails ? '\n❌ NG ' + fails + ' 件' : '\n✅ すべて OK');
  process.exit(fails ? 1 : 0);
})();
