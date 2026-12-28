// 💬 案件チャットの入り口（2026-12）：スマホのヘッダーの ✉ 件数・作業カードの［💬 チャット N］・スマホのタブ・進行管理の一覧の札・見積ダッシュボードのカードの札
//   ほかの画面に移っても裏に開いたままの案件を、✉ 新着の［チャットで開く ›］で開き直す
//   node scripts/design-tests/chat-entry-test.js
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');

(async () => {
  const root = '/home/user/forwarder-support';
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
          upsert(o) { st.op = 'insert'; st.payload = o; return api; }, insert(o) { st.op = 'insert'; st.payload = o; return api; },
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




  const now = new Date().toISOString();
  const oc = [
    { id: 'M1', target: 'q:B1', kind: 'mail', body: 'ブッキングの件、ETD を教えてください。', created_by: 'yamada@cust.jp', created_at: now, mail: { from: 'yamada@cust.jp', name: '山田', subject: 'Re: ブッキング', known: true, files: [] } },
    { id: 'M2', target: 'q:B1', kind: 'note', body: '確認します', created_by: 'me@x.com', created_at: now },
    { id: 'M3', target: 'q:B1', kind: 'mail', body: '至急お願いします。', created_by: 'yamada@cust.jp', created_at: now, mail: { from: 'yamada@cust.jp', name: '山田', subject: '至急 ETD', known: true, files: [] } },
  ];
  for (const ph of [true, false]) {
    const L = ph ? '（スマホ）' : '（PC）';
    const A = await open({ phone: ph, oc });
    const P = A.p;
    await P.evaluate(() => { window.CLOUD_CONFIG.opsMailDomain = 'fwd-mail.com'; window.__db.ops_mailboxes = [{ token: 'k7f3q9x2ab', target: 'q:B1', active: true, trusted: [], ai_off: false }]; });
    await P.waitForTimeout(2500);
    const hb = await P.evaluate(() => { const b = document.getElementById('hdrNewMailBtn'); if (!b || b.hidden) return null; return { t: b.innerText.replace(/\s+/g, ' ').trim(), before: getComputedStyle(b, '::before').content, fs: parseFloat(getComputedStyle(b).fontSize) }; });
    ok('ヘッダーの新着メールは件数つき' + L, !!hb && /^✉( 新着)? 2$/.test(hb.t) && hb.fs > 9 && (hb.before === 'none' || hb.before === 'normal'), hb);
    if (ph) ok('スマホは「✉ 2」の短い形（📣 にならない）', hb && hb.t === '✉ 2', hb);
    const dc = await P.evaluate(() => { const b = document.querySelector('.ccc-chat-open[data-t="q:B1"]'); const r = b && b.getBoundingClientRect(); return b ? { hidden: b.hidden, t: b.textContent, w: r.width } : null; });
    ok('見積ダッシュボード：メールのある見積のカードに［💬 チャット N ›］' + L, !!dc && !dc.hidden && /チャット 2/.test(dc.t) && dc.w > 40, dc);
    ok('見積ダッシュボード：メールの無い見積には出さない' + L, await P.evaluate(() => { const b = document.querySelector('.ccc-chat-open[data-t="q:B2"]'); return !b || b.hidden; }));
    await P.evaluate(() => document.querySelector('.ccc-chat-open[data-t="q:B1"]').click()); await P.waitForTimeout(1200);
    ok('見積ダッシュボード：押すとチャットの画面' + L, await P.evaluate(() => { const m = document.getElementById('omcModal'); return !!m && !m.hidden; }));
    await P.evaluate(() => { const x = document.querySelector('#omcModal [data-omc="close"]'); x && x.click(); }); await P.waitForTimeout(400);
    await P.evaluate(() => { const b = document.querySelector('.cat-btn[aria-controls="tab-ops"]'); window.switchCategory('ops', b); }); await P.waitForTimeout(1800);
    await P.evaluate(() => { const b = document.querySelector('[data-opt="view"][data-v="list"]'); b && b.click(); }); await P.waitForTimeout(1200);
    const lc = await P.evaluate(() => [...document.querySelectorAll('.opt-chat')].map(e => e.dataset.t + ':' + e.textContent));
    ok('進行管理の一覧：メールのある案件だけ［💬 チャット 3］' + L, lc.length === 1 && lc[0] === 'q:B1:💬 チャット 3', lc);
    await P.evaluate(() => document.querySelector('.opt-chat').click()); await P.waitForTimeout(1200);
    ok('進行管理の一覧：札を押すとチャットの画面' + L, await P.evaluate(() => { const m = document.getElementById('omcModal'); return !!m && !m.hidden; }));
    await P.evaluate(() => { const x = document.querySelector('#omcModal [data-omc="close"]'); x && x.click(); }); await P.waitForTimeout(400);
    await P.evaluate(() => window.opsOpen('B1')); await P.waitForTimeout(1800);
    // Design 63：チャットは案件の画面のタブ［💬 メール・チャット 3］（スマホは［メール 3］）
    const cb = await P.evaluate(() => { const t = document.querySelector('#opmTabs [data-v="mail"]'); return t ? { t: t.textContent.replace(/\s+/g, ' ').trim(), n: (t.querySelector('.opm-tab-n') || {}).textContent } : null; });
    ok('案件の画面：タブ［メール・チャット］に件数 3' + L, !!cb && cb.n === '3' && /メール/.test(cb.t), cb);
    await P.evaluate(() => document.querySelector('#opmTabs [data-v="mail"]').click()); await P.waitForTimeout(1500);
    ok('タブを押すと、案件の画面の中にチャット' + L, await P.evaluate(() => { const m = document.getElementById('omcModal'); return !!m && !m.hidden && m.classList.contains('is-dock') && !!m.closest('#opmBody') && /輸出FCL案件|R-B1/.test(document.getElementById('omcSub').textContent); }), await P.evaluate(() => document.getElementById('omcSub').textContent));
    // 案件を開いたまま（メールのタブ）ほかの画面へ移り、ヘッダーの ✉ 新着から同じ案件の［チャットで開く ›］（2026-12・以前は裏の案件のタブだけ変わり、何も見えなかった）
    await P.evaluate(() => { window.__db.ops_chat.push({ id: 'M9', target: 'q:B1', kind: 'mail', body: 'もう一通', created_by: 'yamada@cust.jp', created_at: new Date(Date.now()+5000).toISOString(), mail: { from: 'yamada@cust.jp', name: '山田', subject: '追加', known: true, files: [] } }); });
    await P.evaluate(() => document.querySelector('.cat-btn[aria-controls="tab-quote-make"]')?.click() || window.switchCategory('quote-make', document.querySelector('.cat-btn[aria-controls="tab-quote-make"]'))); await P.waitForTimeout(1200);
    await P.evaluate(() => window.opsNewRefresh && window.opsNewRefresh(true)); await P.waitForTimeout(2000);
    await P.evaluate(() => document.getElementById('hdrNewMailBtn').click()); await P.waitForTimeout(800);
    await P.evaluate(() => { const b=document.querySelector('#onewPop [data-onew-a="tab"][data-v="old"]'); if (!document.querySelector('#onewPop [data-onew-a="open"]') && b) b.click(); }); await P.waitForTimeout(500);
    await P.click('#onewPop [data-onew-a="open"][data-t="q:B1"]'); await P.waitForTimeout(2000);
    const st = await P.evaluate(() => { const m = document.getElementById('omcModal'); const r = m && m.getBoundingClientRect(); return { tab: document.querySelector('.tab-content.active')?.id, omc: !!m && !m.hidden, visible: !!r && r.width > 0 && r.height > 0, dock: m && m.classList.contains('is-dock') }; });
    ok('案件を開いたままほかの画面へ移っても、新着の［チャットで開く ›］でチャットが見える' + L, st.tab === 'tab-ops' && st.omc && st.visible, st);
    ok('ページのエラーなし' + L, !A.errs.length, A.errs);
    await A.ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? '❌ NG ' + fails + ' 件' : '✅ すべて OK');
  process.exit(fails ? 1 : 0);
})();
