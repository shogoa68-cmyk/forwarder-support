// 🔁 メールのラリー数（ops-rally.js・2026-12）：お礼・了解だけ・別の案件らしいメールを除いて数える
//   node scripts/design-tests/ops-rally-test.js   （W=390 でスマホ幅）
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
    // パソコンの返信・新規は Outlook で開く（2026-12・ops-outlook.js）。ここではアプリから送る作り（スマホ・⋯ の予備と同じ）を試すので、Outlook の判定を止める
    await ctx.addInitScript(() => { window.__olPC = false; });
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

  // ---- 1. 判定（node で直接） ----
  const R = require(path.join(root, 'フォワーダー支援/js/quote/ops-rally.js'));
  ok('お礼だけの文は数えない', R.thanksOnly('Re: 件', '山田様\nお世話になっております。\n承知いたしました。\nよろしくお願いいたします。') === true);
  ok('日付・数字のある文は数える', R.thanksOnly('Re: 件', '承知しました。12/20 に搬入します。') === false);
  ok('頼みごとのある文は数える', R.thanksOnly('Re: 件', 'ありがとうございます。インボイスをご確認ください。') === false);
  ok('AI の thanks_only は数えない', R.judge({ kind: 'mail', mail: {}, ai: { ack: true } }).c === 'ack');
  ok('人が［お礼ではない］にしたら数える', R.judge({ kind: 'mail', mail: { ack: { w: '承知' }, ackSet: { v: 'no' } }, ai: {} }).c === 'count');
  ok('添付のあるお礼は数える', R.judge({ kind: 'mail', mail: { ack: { w: '拝受' }, files: [{ n: 'a.pdf' }] }, ai: {} }).c === 'count');
  ok('署名の画像（image001.png）だけの添付なら、お礼は数えない', R.judge({ kind: 'mail', mail: { ack: { w: '承知' }, files: [{ n: 'image001.png', t: 'image/png' }] }, ai: {} }).c === 'ack');
  ok('添付が本文の画像だけなら、お礼は数えない', R.judge({ kind: 'mail', mail: { ack: { w: '拝受' }, files: [{ n: 'logo.png', inl: 1 }] }, ai: {} }).c === 'ack');
  ok('別の案件らしいメール（🔀）は数えない・移したら数える', R.judge({ kind: 'mail', mail: { stray: { w: 1 } }, ai: {} }).c === 'stray' && R.judge({ kind: 'mail', mail: { stray: { w: 1 }, moved: { by: 'x' } }, ai: {} }).c === 'count');
  ok('チャットの書き込み（note）は数えない', R.judge({ kind: 'note', body: '電話した' }).c === 'skip');
  ok('送ったメール：「承知しました」だけは数えない・中身があれば数える', R.judge({ kind: 'sent', mail: { subject: 'Re: 件' }, body: '田中様\n承知しました。' }).c === 'ack' && R.judge({ kind: 'sent', mail: { subject: 'Re: 件' }, body: '田中様\n本船は 12/18 に博多へ到着しました。' }).c === 'count');
  const cs = R.count([
    { kind: 'mail', mail: {}, ai: { sum: 'x' } }, { kind: 'mail', mail: { ack: { w: '了解' } }, ai: {} }, { kind: 'sent', mail: {}, body: '本船を変更します。' },
    { kind: 'sent', mail: {}, body: 'ありがとうございます。' }, { kind: 'mail', mail: {}, ai: { other: { ref: 'R-9' } } }, { kind: 'note', body: 'メモ' }]);
  ok('数える：届いた 1・送った 1・お礼 2・別の案件 1', cs.n === 2 && cs.inN === 1 && cs.outN === 1 && cs.ack === 2 && cs.stray === 1, cs);
  ok('札の説明に内訳', /届いた 1 ・ 送った 1/.test(R.title(cs)) && /お礼・了解だけ 2 通/.test(R.title(cs)) && /別の案件らしいメール 1 通/.test(R.title(cs)), R.title(cs));

  // ---- 2. 画面 ----
  const now = Date.now(), at = m => new Date(now - m * 60e3).toISOString();
  const M = (id, kind, body, mail, ai, m) => ({ id, target: 'q:B1', kind, body, mail: Object.assign({ from: 'yamada@cust.jp', name: '山田', to: [], cc: [], subject: 'Re: ブッキング', files: [] }, mail || {}), ai: ai || null, created_by: 'yamada@cust.jp', created_at: at(m) });
  const oc = [
    M('A1', 'mail', 'ブッキングを 12/20 の本船で取りました。', {}, { sum: 'ブッキング', dls: [] }, 50),
    M('A2', 'mail', '承知しました。', { ack: { w: '承知' } }, null, 40),
    M('A3', 'sent', 'ありがとうございます。', { from: 'me@x.com' }, null, 30),
    M('A4', 'sent', 'インボイスを 12/18 までにお送りください。', { from: 'me@x.com' }, null, 20),
    M('A5', 'mail', '別の件の B/L です', { stray: { ref: 'R-9' } }, null, 10),
    M('A6', 'note', '電話で確認', null, null, 5),
    Object.assign(M('A7', 'mail', '了解です', { ack: { w: '了解' } }, null, 3), { target: 'q:B2' }),
  ];
  const { ctx: c2, p: p2, errs: e2 } = await open({ oc });
  await p2.evaluate(() => (window.lazyLoad ? window.lazyLoad('ops') : null)); await p2.waitForTimeout(800);
  await p2.evaluate(() => window.OpsRally && window.OpsRally.load(true)); await p2.waitForTimeout(800);
  const st = await p2.evaluate(() => { const m = window.OpsRally._map(); return { b1: m.get('q:B1'), b2: m.get('q:B2') }; });
  ok('案件ごとに数える（q:B1＝2 通・q:B2＝お礼だけ）', st.b1 && st.b1.n === 2 && st.b1.ack === 2 && st.b1.stray === 1 && st.b2 && st.b2.n === 0 && st.b2.ack === 1, st);
  await p2.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p2.waitForTimeout(1200);
  const card = await p2.evaluate(() => { const s = document.querySelector('[data-rally="q:B1"]'); const s2 = document.querySelector('[data-rally="q:B2"]'); return { t: s ? s.textContent.trim() : null, tip: s && s.firstElementChild ? s.firstElementChild.title : '', b2: s2 ? s2.textContent.trim() : null }; });
  ok('見積ダッシュボードのカードに「🔁 2」', card.t === '🔁 2' && /届いた 1 ・ 送った 1/.test(card.tip), card);
  ok('ラリーが 0 の見積には札を出さない', card.b2 === '' || card.b2 === null, card);
  await p2.evaluate(() => window.switchTab && window.switchTab('ops')); await p2.waitForTimeout(1500);
  await p2.evaluate(() => { const v = document.querySelector('#tab-ops [data-opt="view"][data-v="list"]'); v && v.click(); }); await p2.waitForTimeout(600);
  await p2.evaluate(() => window.opsChatCountReload && window.opsChatCountReload()); await p2.waitForTimeout(1000);
  const lst = await p2.evaluate(() => [...document.querySelectorAll('#tab-ops .ops-rally')].map(e => e.textContent.trim()));
  if (process.env.SHOT) { const el = await p2.$('#tab-ops .ops-rally'); if (el) { const bb = await el.boundingBox(); await p2.screenshot({ path: path.join(process.env.SHOT, 'rally-list' + (W < 760 ? '-phone' : '') + '.png'), clip: { x: 0, y: Math.max(0, bb.y - 120), width: W, height: 300 } }); } }
  ok('進行管理の一覧に「🔁 2」', lst.includes('🔁 2'), lst);
  await p2.evaluate(() => window.opsMailOpen && window.opsMailOpen('q:B1', '輸出FCL案件')); await p2.waitForTimeout(1200);
  const hd = await p2.evaluate(() => { const e = document.querySelector('#omcRally .ops-rally'); return e ? e.textContent.trim() : null; });
  ok('チャットの見出しに「🔁 ラリー 2」', hd === '🔁 ラリー 2', hd);
  if (process.env.SHOT) { await p2.screenshot({ path: path.join(process.env.SHOT, 'rally-chat' + (W < 760 ? '-phone' : '') + '.png') }); }
  ok('ページのエラーなし', !e2.length, e2);
  await c2.close();
  await b.close(); srv.close();
  console.log(fails ? fails + ' FAIL' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
