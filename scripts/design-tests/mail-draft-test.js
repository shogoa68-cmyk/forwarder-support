// 📝 メールの下書きを見つけやすく・ほかの端末でも続きから（2026-12・ops-mail-drafts.js／ops-mail.js／ops-progress.js）
//   node scripts/design-tests/mail-draft-test.js   （W=390 でスマホ幅も）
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
    { id: 'M3', target: 'q:B1', kind: 'mail', body: '至急お願いします。', created_by: 'yamada@cust.jp', created_at: now, mail: { from: 'yamada@cust.jp', name: '山田', subject: '至急 ETD', known: true, files: [] } },
  ];
  const ph = W < 600, L = ph ? '（スマホ）' : '（PC）';
  // ① ほかの端末（スマホなど）で書いた下書きがクラウドにある
  const A = await open({ phone: ph, oc });
  const P = A.p;
  const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  const T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
  await P.evaluate(t => {
    window.CLOUD_CONFIG.opsMailDomain = 'fwd-mail.com';
    window.__db.ops_mailboxes = [{ token: 'k7f3q9x2ab', target: 'q:B1', active: true, trusted: [], ai_off: false }];
    window.__db.ops_mail_drafts = [{ email: 'me@x.com', target: 'q:B1', updated_at: new Date(t).toISOString(), draft: { k: 'r:M1', to: 'yamada@cust.jp', cc: '', bcc: '', subject: 'RE: Re: ブッキング', html: '<div>ETD は 12/25 です（スマホで書いた）</div>', body: 'ETD は 12/25 です（スマホで書いた）', side: 'cust', quote: true, att: 0, at: t } }];
  }, Date.now() - 5 * 60e3);
  await P.evaluate(() => window.OpsMailDrafts.pull(true)); await P.waitForTimeout(500);
  ok('クラウド：ほかの端末の下書きを、この端末に取り込む' + L, await P.evaluate(() => { const d = JSON.parse(localStorage.getItem('omcDrafts_v1') || '{}')['q:B1']; return !!d && d.k === 'r:M1' && d.cl === 1; }));
  // ② 進行管理の一覧と作業カードに「📝 下書き」
  await P.evaluate(() => { const b = document.querySelector('.cat-btn[aria-controls="tab-ops"]'); window.switchCategory('ops', b); }); await P.waitForTimeout(1800);
  await C('[data-opt="view"][data-v="list"]'); await P.waitForTimeout(1200);
  const lc = await P.evaluate(() => [...document.querySelectorAll('.opt-chat')].map(e => e.dataset.t + ':' + e.textContent));
  ok('進行管理の一覧：下書きのある案件の［💬 チャット］に「📝 下書き」' + L, lc.length === 1 && /^q:B1:💬 チャット 2📝 下書き$/.test(lc[0]), lc);
  if (process.env.SHOT) await P.screenshot({ path: process.env.SHOT + '-進行管理の一覧.png' });
  await P.evaluate(() => window.opsOpen('B1')); await P.waitForTimeout(1800);
  const cb = await P.evaluate(() => { const h = document.getElementById('opmHeadChat'), t = document.querySelector('.opm-ptab-chat'); const vis = e => !!e && !e.hidden && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; return { head: vis(h) ? h.textContent : null, tab: vis(t) ? t.textContent : null }; });
  if (ph) ok('スマホの作業カード：タブに 📝', cb.tab === '💬 チャット 2 📝', [cb, await P.evaluate(() => [localStorage.getItem('omcDrafts_v1'), document.querySelector('.opm-ptab-chat').dataset.t])]);
  else ok('PC の作業カード：上の［💬 チャット］に「📝 下書き」', cb.head === '💬 チャット 2📝 下書き', cb);
  if (process.env.SHOT) await P.screenshot({ path: process.env.SHOT + '-作業カード.png' });
  await P.evaluate(sel => document.querySelector(sel).click(), ph ? '.opm-ptab-chat' : '#opmHeadChat'); await P.waitForTimeout(1500);
  // ③ チャットの中：一覧の上の帯・元のメールの札
  ok('チャット：一覧のいちばん上に「📝 下書き」（相手・件名）' + L, /📝 下書き/.test(await T('#omcIdx .omc-draft-bar') || '') && /山田 への返信：RE: Re: ブッキング/.test(await T('#omcIdx .omc-draft-bar') || ''), await T('#omcIdx .omc-draft-bar'));
  ok('チャット：元のメールの行に「📝 下書き」の札' + L, /下書き/.test(await T('#omcIdx .omc-ix[data-id="M1"] .omc-ix-tag.is-draft') || ''));
  if (process.env.SHOT) await P.locator('#omcModal .omc-box').screenshot({ path: process.env.SHOT + '-チャット.png' });
  await C('#omcIdx .omc-draft-bar [data-omc="dresume"]'); await P.waitForTimeout(500);
  ok('チャット：［続きを書く］でほかの端末の下書きの続きから' + L, /スマホで書いた/.test(await P.evaluate(() => document.querySelector('#omcComp .omc-ed').innerText)) && await P.evaluate(() => document.querySelector('#omcModal .omc-box').classList.contains('is-comp')));
  // ④ 書き足すとクラウドへ写す
  await P.evaluate(() => { const e = document.querySelector('#omcComp .omc-ed'); e.innerHTML = '<div>ETD は 12/26 に変わりました</div>'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await P.waitForTimeout(3300);
  ok('クラウド：書き足した下書きをクラウドに写す（2 秒まとめて）' + L, await P.evaluate(() => { const r = (window.__db.ops_mail_drafts || []).filter(x => x.target === 'q:B1'); return r.length === 1 && /12\/26/.test(r[0].draft.body || '') && r[0].email === 'me@x.com' && !('cl' in r[0].draft); }), await P.evaluate(() => window.__db.ops_mail_drafts));
  // ⑤ 下書きを残して閉じる → 別のメールに返信しようとすると確かめる
  await C('#omcComp [data-omc="cdraft"]'); await P.waitForTimeout(300);
  ok('チャット：［下書き］で閉じると帯が戻る' + L, !!(await P.$('#omcIdx .omc-draft-bar')));
  await C('#omcIdx .omc-ix[data-id="M3"]'); await P.waitForTimeout(250);
  await C('#omcList .omc-m[data-id="M3"] [data-omc="reply"]'); await P.waitForTimeout(400);
  ok('チャット：別のメールに返信しようとすると黙って消さずに確かめる' + L, /書きかけの下書き/.test(await T('.confirm-overlay .confirm-title') || ''));
  await C('.confirm-overlay .confirm-actions button:not(.btn-cancel)'); await P.waitForTimeout(500);
  ok('チャット：［下書きを捨てて書く］で新しく書き始める（前の下書きは消える）' + L, await P.evaluate(() => document.querySelector('#omcModal .omc-box').classList.contains('is-comp')) && !/12\/26/.test(await P.evaluate(() => document.querySelector('#omcComp .omc-ed').innerText)));
  await P.waitForTimeout(300);
  ok('クラウド：捨てた下書きはクラウドからも消す' + L, await P.evaluate(() => !(window.__db.ops_mail_drafts || []).some(x => x.target === 'q:B1')));
  // ⑥ 帯の［捨てる］
  await P.evaluate(() => { const e = document.querySelector('#omcComp .omc-ed'); e.innerHTML = '<div>至急の件、了解しました</div>'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await P.waitForTimeout(200);
  await C('#omcComp [data-omc="cdraft"]'); await P.waitForTimeout(300);
  ok('チャット：新しい下書きは M3 への返信として帯に出る' + L, /至急 ETD/.test(await T('#omcIdx .omc-draft-bar') || '') && !!(await P.$('#omcIdx .omc-ix[data-id="M3"] .omc-ix-tag.is-draft')), await T('#omcIdx .omc-draft-bar'));
  await C('#omcIdx .omc-draft-bar [data-omc="ddrop"]'); await P.waitForTimeout(300);
  await C('.confirm-overlay .confirm-actions button:not(.btn-cancel)'); await P.waitForTimeout(500);
  ok('チャット：帯の［捨てる］で下書きが消える（この端末もクラウドも）' + L, !(await P.$('#omcIdx .omc-draft-bar')) && await P.evaluate(() => !JSON.parse(localStorage.getItem('omcDrafts_v1') || '{}')['q:B1'] && !(window.__db.ops_mail_drafts || []).some(x => x.target === 'q:B1')));
  ok('ページのエラーなし' + L, !A.errs.length, A.errs);
  await A.ctx.close();
  // ⑦ ほかの端末で送った（クラウドから消えた）下書きは、この端末からも消す／表がまだ無いときはこの端末だけで動く
  {
    const B = await open({ phone: ph, oc, missing: ['ops_mail_drafts'] });
    await B.p.evaluate(() => { localStorage.setItem('omcDrafts_v1', JSON.stringify({ 'q:B1': { k: 'n', subject: '表なし', body: 'x', at: Date.now() } })); });
    const r = await B.p.evaluate(() => window.OpsMailDrafts.pull(true));
    ok('表なし：エラーにせず、この端末の下書きはそのまま' + L, r === false && await B.p.evaluate(() => window.OpsMailDrafts.has('q:B1') && window.OpsMailDrafts._state.off === true));
    ok('ページのエラーなし（表なし）' + L, !B.errs.length, B.errs);
    await B.ctx.close();
    const D = await open({ phone: ph, oc });
    await D.p.evaluate(() => { localStorage.setItem('omcDrafts_v1', JSON.stringify({ 'q:B1': { k: 'n', subject: '送った', body: 'x', at: Date.now() - 60e3, cl: 1 }, 'q:B2': { k: 'n', subject: 'まだ写していない', body: 'y', at: Date.now() - 60e3 } })); window.__db.ops_mail_drafts = []; });
    await D.p.evaluate(() => window.OpsMailDrafts.pull(true)); await D.p.waitForTimeout(500);
    ok('ほかの端末で送った下書き（写し終えた印あり）はこの端末からも消す' + L, await D.p.evaluate(() => !window.OpsMailDrafts.has('q:B1')));
    ok('まだクラウドに写していない下書きは消さずに写す' + L, await D.p.evaluate(() => window.OpsMailDrafts.has('q:B2') && (window.__db.ops_mail_drafts || []).some(x => x.target === 'q:B2' && x.draft.subject === 'まだ写していない')));
    await D.ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? '❌ NG ' + fails + ' 件' : '✅ すべて OK');
  process.exit(fails ? 1 : 0);
})();
