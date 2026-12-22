// 👀 ✍ 返信中の人をほかのメンバーに知らせる（2026-12・js/quote/ops-replying.js＋ops-mail.js の rplPaint／rplGuard／rplMine）
//   Presence（作り物のチャンネル）で「見ています」「返信を書いています」、表 ops_mail_replying で「Outlook で返信中」、
//   同じメールに返信しようとしたら確かめる。表が無い（SQL の前）ときも壊れない
//   node scripts/design-tests/ops-replying-test.js   （W=390 でスマホ）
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
      window.__chs = []; window.__pres = {}; window.__tracks = []; window.__sends = []; window.__removed = [];
      const mkCh = (name, cfg) => { const c = { name, cfg, hs: [], on(ev, f, cb) { c.hs.push({ ev, f: f || {}, cb }); if (typeof cb === 'function') (window.__rt = window.__rt || []).push({ f, cb }); return c; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return c; },
        track(m) { window.__tracks.push({ name, m: JSON.parse(JSON.stringify(m)) }); return Promise.resolve(); }, untrack() { window.__tracks.push({ name, m: null }); return Promise.resolve(); }, unsubscribe() {},
        send(o) { window.__sends.push({ name, o }); return Promise.resolve(); }, presenceState() { return window.__pres[name] || {}; } }; window.__chs.push(c); return c; };
      window.__fire = (name, ev, sub) => window.__chs.filter(c => c.name === name).forEach(c => c.hs.filter(h => h.ev === ev && (!sub || h.f.event === sub)).forEach(h => h.cb({})));
      const user = { email: 'me@x.com', user_metadata: { full_name: '自分' } };
      const client = {
        from: qb, rpc: (name, a) => { (window.__rpc = window.__rpc || []).push({ name, a }); if (name === 'ops_chat_handled') { const v = a && a.p_undo ? null : { by: 'me@x.com', at: new Date().toISOString(), how: 'button' }; const r = (db.ops_chat || []).find(x => x.id === (a && a.p_id)); if (r) { r.handled = v; r.urgent_ack = v; } return Promise.resolve({ data: v, error: null }); } return Promise.resolve({ data: name === 'get_my_role' ? 'admin' : (name === 'quote_acquire_lock' ? 'OK' : null), error: null }); }, channel: (n, cfg) => mkCh(n, cfg), removeChannel(c) { window.__removed.push(c && c.name); },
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
  const oc = [
    { id: 'M1', target: 'q:B1', kind: 'mail', body: 'ブッキングをお願いします。', created_by: 'rahul@agent.in', created_at: ago(60), mail: { from: 'rahul@agent.in', name: 'Rahul', subject: 'Booking request', to: ['c-k7f3q9x2ab@fwd-mail.com'], cc: [], known: true, files: [] } },
    { id: 'M2', target: 'q:B1', kind: 'mail', body: '見積をお願いします。', created_by: 'yamada@cust.jp', created_at: ago(30), mail: { from: 'yamada@cust.jp', name: '山田', subject: '見積のお願い', to: ['c-k7f3q9x2ab@fwd-mail.com'], cc: [], known: true, files: [] } },
  ];
  const ph = W < 600, L = ph ? '（スマホ）' : '（PC）';
  const CH = 'ops-rpl-q_B1';
  async function run(missing) {
    const A = await open({ phone: ph, oc, missing: missing ? ['ops_mail_replying'] : [] });
    const P = A.p, M = missing ? '［表なし］' : '';
    const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
    const has = sel => P.evaluate(sel => !!document.querySelector(sel), sel);
    const vis = sel => P.evaluate(sel => { const e = document.querySelector(sel); return !!e && !e.hidden && !!e.getClientRects().length; }, sel);
    const txt = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.trim() : ''; }, sel);
    const pres = async o => { await P.evaluate(([n, o]) => { window.__pres[n] = o; window.__fire(n, 'presence', 'sync'); }, [CH, o]); await P.waitForTimeout(150); };
    await P.evaluate(() => {
      window.CLOUD_CONFIG.opsMailDomain = 'fwd-mail.com';
      window.__db.ops_mailboxes = [{ token: 'k7f3q9x2ab', target: 'q:B1', active: true, trusted: [], ai_off: false }];
      window.__db.ops_mail_senders = [{ email: 'me@x.com', local: 'me', name: '自分', cc_addr: 'me@x.com' }];
      window.__db.ops_mail_replying = [];
      try { localStorage.removeItem('omcOlPend_v1'); } catch (e) {}
    });
    await P.evaluate(() => { const b = document.querySelector('.cat-btn[aria-controls="tab-ops"]'); window.switchCategory('ops', b); }); await P.waitForTimeout(1500);
    await P.evaluate(() => window.opsOpen('B1')); await P.waitForTimeout(1500);
    await P.evaluate(sel => document.querySelector(sel).click(), ph ? '.opm-ptab-chat' : '#opmHeadChat'); await P.waitForTimeout(1500);
    ok('ops-replying.js が読み込まれている' + L + M, await P.evaluate(() => !!window.OpsReplying));
    ok('開くと案件ごとのチャンネルに入る（自分のアドレスで）' + L + M, await P.evaluate(n => window.__chs.some(c => c.name === n && c.cfg.config.presence.key === 'me@x.com'), CH));
    ok('入ったら「書いていない」状態を送る' + L + M, await P.evaluate(n => window.__tracks.some(t => t.name === n && t.m && t.m.email === 'me@x.com' && t.m.comp === ''), CH));
    ok('ほかにだれもいなければ見出しに何も出ない' + L + M, !(await vis('#omcWho')));
    // ほかの人が見ている
    await pres({ 'me@x.com': [{ email: 'me@x.com', name: '自分', comp: '' }], 'tanaka@x.com': [{ email: 'tanaka@x.com', name: '田中', comp: '' }] });
    ok('👀 田中さんも見ています' + L + M, /👀 田中さんも見ています/.test(await txt('#omcWho')) && await vis('#omcWho'), await txt('#omcWho'));
    ok('自分は出さない' + L + M, !/自分さん/.test(await txt('#omcWho')));
    // 田中さんが M1 に返信を書く・鈴木さんが新しいメール
    await pres({ 'tanaka@x.com': [{ email: 'tanaka@x.com', name: '田中', comp: 'M1', at: Date.now() }], 'suzuki@x.com': [{ email: 'suzuki@x.com', name: '鈴木', comp: 'new', at: Date.now() }] });
    await C('#omcIdx .omc-ix[data-id="M1"]'); await P.waitForTimeout(300);
    ok('M1 に「✍ 田中さんが返信を書いています」' + L + M, /✍ 田中さんが返信を書いています/.test(await txt('#omcList .omc-m[data-id="M1"] .omc-rpl')), await txt('#omcList .omc-m[data-id="M1"] .omc-rpl'));
    ok('一覧の M1 の行に「✍ 返信中」' + L + M, (await txt('#omcIdx .omc-ix[data-id="M1"] .omc-ix-rpl')) === '✍ 返信中' && !(await vis('#omcIdx .omc-ix[data-id="M2"] .omc-ix-rpl')));
    ok('見出しに「✍ 鈴木さんが新しいメールを書いています」' + L + M, /鈴木さんが新しいメールを書いています/.test(await txt('#omcWho')) && /田中さん・鈴木さんも見ています/.test(await txt('#omcWho')), await txt('#omcWho'));
    // 同じメールへ返信 → 確かめる
    const replyBtn = ph ? '#omcList .omc-m[data-id="M1"] .omc-reply [data-omc="reply"]' : '#omcList .omc-m[data-id="M1"] [data-omc="olreply"]';
    await C(replyBtn); await P.waitForTimeout(300);
    ok('同じメールに返信しようとすると確かめる' + L + M, /田中さんが返信中です。続けますか？/.test(await txt('.confirm-overlay .confirm-title')), await txt('.confirm-overlay .confirm-title'));
    await C('.confirm-overlay .btn-cancel'); await P.waitForTimeout(300);
    ok('［やめる］なら書き始めない' + L + M, !(await has('#omcComp .omc-ed')) && await P.evaluate(() => { const p = document.getElementById('omcOlPop'); return !p || p.hidden; }));
    await C(replyBtn); await P.waitForTimeout(300);
    await C('.confirm-overlay .btn-primary'); await P.waitForTimeout(700);
    if (ph) {
      ok('［続けて返信する］で書く欄が開く' + L + M, await has('#omcComp .omc-ed'));
      ok('書き始めたら「M1 に返信中」を送る（1 回だけ）' + L + M, await P.evaluate(n => window.__tracks.filter(t => t.name === n && t.m && t.m.comp === 'M1').length === 1, CH));
      await P.evaluate(() => { const e = document.querySelector('#omcComp .omc-ed'); e && e.focus(); }); await P.keyboard.type('承知しました。'); await P.waitForTimeout(800);
      ok('文字を打っても送り直さない' + L + M, await P.evaluate(n => window.__tracks.filter(t => t.name === n).length, CH) === await P.evaluate(n => window.__tracks.filter(t => t.name === n).length, CH) && await P.evaluate(n => window.__tracks.filter(t => t.name === n && t.m && t.m.comp === 'M1').length === 1, CH));
      await C('#omcComp [data-omc="ccancel"]'); await P.waitForTimeout(800);
      ok('書くのをやめたら「書いていない」を送る' + L + M, await P.evaluate(n => { const l = window.__tracks.filter(t => t.name === n && t.m); return l[l.length - 1].m.comp === ''; }, CH));
    } else {
      ok('［続けて返信する］で Outlook の窓が出る' + L + M, await P.evaluate(() => { const p = document.getElementById('omcOlPop'); return !!p && !p.hidden; }));
      await P.evaluate(() => { window.addEventListener('click', e => { if (e.target.closest && e.target.closest('#oolGo')) e.preventDefault(); }, true); });
      await C('#oolGo'); await P.waitForTimeout(500);
      if (!missing) {
        ok('Outlook を開くと表に自分の札を書く' + L, await P.evaluate(() => window.__db.ops_mail_replying.some(r => r.msg_id === 'M1' && r.email === 'me@x.com' && r.target === 'q:B1')));
        ok('ほかの人に読み直しの合図（broadcast）を送る' + L, await P.evaluate(n => window.__sends.some(s => s.name === n && s.o.type === 'broadcast' && s.o.event === 'ol'), CH));
      }
      ok('自分の札は「⏳ Outlook で返信中」と［やめた］' + L + M, /Outlook で返信中/.test(await txt('#omcList .omc-m[data-id="M1"] .omc-olwait')) && /やめた/.test(await txt('#omcList .omc-m[data-id="M1"] .omc-olwait [data-omc="olundo"]')));
      await C('#omcList .omc-m[data-id="M1"] [data-omc="olundo"]'); await P.waitForTimeout(400);
      if (!missing) ok('［やめた］で表の自分の札を消す' + L, await P.evaluate(() => !window.__db.ops_mail_replying.some(r => r.msg_id === 'M1' && r.email === 'me@x.com')));
    }
    // ほかの人が Outlook で返信中（表）→ 合図で読み直す
    await P.evaluate(() => { const t = new Date(Date.now() - 5 * 60e3); window.__db.ops_mail_replying.push({ target: 'q:B1', msg_id: 'M2', email: 'suzuki@x.com', name: '鈴木', subj: 'Re: 見積のお願い', at: t.toISOString() }, { target: 'q:B1', msg_id: 'M1', email: 'tanaka@x.com', name: '田中', subj: 'Re: Booking request', at: new Date(Date.now() - 45 * 60e3).toISOString() }); });
    await P.evaluate(n => window.__fire(n, 'broadcast', 'ol'), CH); await P.waitForTimeout(400);
    await C('#omcIdx .omc-ix[data-id="M2"]'); await P.waitForTimeout(300);
    const hhmm = await P.evaluate(() => { const d = new Date(Date.now() - 5 * 60e3); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); });
    if (!missing) {
      ok('M2 に「✉ 鈴木さんが Outlook で返信中（時刻〜）」' + L, (await txt('#omcList .omc-m[data-id="M2"] .omc-rpl')).includes('✉ 鈴木さんが Outlook で返信中（' + hhmm + '〜）'), await txt('#omcList .omc-m[data-id="M2"] .omc-rpl'));
      ok('30 分より前の札は出さない' + L, !/Outlook/.test(await txt('#omcList .omc-m[data-id="M1"] .omc-rpl')), await txt('#omcList .omc-m[data-id="M1"] .omc-rpl'));
      ok('一覧の M2 の行に「✉ 返信中」' + L, (await txt('#omcIdx .omc-ix[data-id="M2"] .omc-ix-rpl')) === '✉ 返信中');
      // 対応済みになったら出さない
      await P.evaluate(() => { const r = window.__db.ops_chat.find(x => x.id === 'M2'); r.handled = { by: 'suzuki@x.com', at: new Date().toISOString(), how: 'mail' }; });
      await C('[data-omc="close"]'); await P.waitForTimeout(300);
      await P.evaluate(sel => document.querySelector(sel).click(), ph ? '.opm-ptab-chat' : '#opmHeadChat'); await P.waitForTimeout(1500);
      await C('#omcIdx .omc-ix[data-id="M2"]'); await P.waitForTimeout(300);
      ok('「✓ 対応した」のメールには返信中を出さない' + L, !(await vis('#omcList .omc-m[data-id="M2"] .omc-rpl')));
    } else {
      ok('表が無くても何も出ず、こわれない' + L + M, !(await vis('#omcList .omc-m[data-id="M2"] .omc-rpl')));
    }
    if (process.env.SHOT && !missing) {
      await pres({ 'tanaka@x.com': [{ email: 'tanaka@x.com', name: '田中', comp: 'M1', at: Date.now() }] });
      await P.evaluate(() => { window.__db.ops_mail_replying = [{ target: 'q:B1', msg_id: 'M1', email: 'suzuki@x.com', name: '鈴木', subj: 'x', at: new Date().toISOString() }]; });
      await P.evaluate(n => window.__fire(n, 'broadcast', 'ol'), CH); await P.waitForTimeout(400);
      await C('#omcIdx .omc-ix[data-id="M1"]'); await P.waitForTimeout(400);
      await P.screenshot({ path: process.env.SHOT });
    }
    // 閉じたらチャンネルを抜ける
    await C('[data-omc="close"]'); await P.waitForTimeout(300);
    ok('閉じたらチャンネルを抜ける' + L + M, await P.evaluate(n => window.__removed.includes(n), CH));
    ok('ページのエラーなし' + L + M, !A.errs.length, A.errs);
    await A.ctx.close();
  }
  await run(false);
  await run(true);
  await b.close(); srv.close();
  console.log(fails ? '❌ NG ' + fails + ' 件' : '✅ すべて OK');
  process.exit(fails ? 1 : 0);
})();
