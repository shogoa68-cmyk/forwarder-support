// 📉 Supabase の通信量を減らす（2026-12）：✉ 新着・🔥 急ぎの 1 分ごとの確認は「新しい分だけ」・裏のタブでは 5 分に 1 回・
//   急ぎは新着の読み込みを使う（自分では読まない）・チームの設定は 10 分に 1 回・サブコン別行挿入は本体を使い回す
//   node scripts/design-tests/egress-poll-test.js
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
      const _now = Date.now.bind(Date); window.__off = 0; Date.now = () => _now() + window.__off;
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
        const st = { op: 'select', filters: [], payload: null, cols: '', gte: null, lim: null, ins: false };
        const api = {
          select(c) { if (st.op === 'select') st.cols = String(c || '*'); return api; }, order() { return api; }, limit(n) { st.lim = n; return api; }, not() { return api; }, is() { return api; }, ilike() { return api; }, like(k, pat) { const pre = String(pat).replace(/%$/, ''); st.filters.push(r => String(r[k] || '').startsWith(pre)); return api; },
          gte(k, v) { st.gte = v; return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; },
          in(k, vs) { st.ins = true; st.filters.push(r => vs.includes(r[k])); return api; },
          upsert(o) { st.op = 'insert'; st.payload = o; return api; }, insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; }, delete() { st.op = 'delete'; return api; },
          single() { st.single = true; return api; }, maybeSingle() { st.single = true; return api; },
          then(res, rej) {
            if (st.op === 'select') (window.__q = window.__q || []).push({ t, cols: st.cols, gte: st.gte, lim: st.lim, ins: st.ins, at: Date.now() });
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
  const M = (id, from, extra) => Object.assign({ id, target: 'q:B1', kind: 'mail', body: '本文 ' + id, created_by: from, created_at: now,
    mail: { from, name: '差出人' + id, subject: '件名' + id, date: now, known: true, files: [] } }, extra || {});
  const A = await open({ oc: [
    M('N1', 'yamada@cust.jp'),
    M('U1', 'sato@cust.jp', { mail: { from: 'sato@cust.jp', name: '佐藤', subject: 'SI の件', date: now, known: true, files: [], urg: { w: '本日中' } } }),
  ] });
  const P = A.p;
  const T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
  // 進行管理・メールの組（あとから読む）を読み終えるまで待つ
  await P.evaluate(() => window.lazyLoad && window.lazyLoad('ops')); await P.waitForTimeout(3500);
  const Q = () => P.evaluate(() => (window.__q || []).slice());
  const since = async at => (await Q()).filter(q => q.at >= at);
  const nowIn = () => P.evaluate(() => Date.now());
  const chatQ = qs => qs.filter(q => q.t === 'ops_chat' && /msplit/.test(q.cols));   // ✉ 新着の読み込み（ほかの画面の読み込みは数えない）
  const isFull = (q, ref) => q.lim === 1000 && q.gte && (ref - Date.parse(q.gte)) > 6 * 864e5;
  const isDiff = (q, ref) => q.lim === 300 && q.gte && (ref - Date.parse(q.gte)) <= 31 * 60e3;

  {
    const all = (await Q()).filter(q => q.t === 'ops_chat'), qs = chatQ(all);
    const t0 = await nowIn();
    ok('はじめの読み込みは直近 7 日を丸ごと（1 回）', qs.length >= 1 && isFull(qs[0], t0), qs);
    ok('✉ 新着・🔥 急ぎがヘッダーに出る（急ぎは新着の読み込みを使う）', (await T('#hdrNewMailBtn')) === '✉ 新着 2' && (await T('#hdrUrgentBtn')) === '🔥 急ぎ 1', [await T('#hdrNewMailBtn'), await T('#hdrUrgentBtn')]);
    ok('急ぎは自分では ops_chat を読まない（以前の急ぎだけの読み込みが無い）', all.every(q => !/^id,target,kind,created_at,mail,ai/.test(q.cols)), all.map(q => q.cols.slice(0, 40)));
    ok('AI の当てはめ・REF#・手がかりは mail を丸ごと（引用ごと）読まない', all.some(q => /m_from:mail->from/.test(q.cols)) && all.every(q => !(/(^|,)mail(,|$)/.test(q.cols) && /(^|,)(ai|body)(,|$)/.test(q.cols))), all.map(q => q.cols.slice(0, 60)));
  }
  // 1 分ごとの確認（見ている）：新しい分だけ・チームの設定は読まない
  {
    const at = await nowIn();
    await P.evaluate(() => window.opsNewRefresh({ tick: true })); await P.waitForTimeout(400);
    const qs = await since(at), cq = chatQ(qs);
    ok('1 分ごとの確認は前回より新しい分だけ（直近 30 分以内から・300 件まで）', cq.length === 1 && isDiff(cq[0], at), cq);
    ok('1 分ごとの確認でチームの設定（自社・信頼・ラベル）を読み直さない', !qs.some(q => q.t === 'app_settings' || q.t === 'ops_mail_addr_rules' || q.t === 'ops_mail_labels'), qs.map(q => q.t));
  }
  // 新しいメールが届く → 差分で拾い、新着・急ぎの数が増える
  {
    await P.evaluate(() => {
      window.__notes = [];
      window.Notification = function (t, o) { window.__notes.push({ t, b: o && o.body }); this.close = () => {}; };
      window.Notification.permission = 'granted';
      const n = new Date(Date.now()).toISOString();
      window.__db.ops_chat.push({ id: 'U2', target: 'q:B1', kind: 'mail', body: 'x', created_by: 'z@cust.jp', created_at: n, mail: { from: 'z@cust.jp', name: '鈴木', subject: 'カット変更', date: n, known: true, files: [], urg: { w: 'ASAP' } } });
    });
    const at = await nowIn();
    await P.evaluate(() => window.opsNewRefresh({ tick: true })); await P.waitForTimeout(500);
    ok('差分で新しいメールを拾い、新着・急ぎの数が増える', (await T('#hdrNewMailBtn')) === '✉ 新着 3' && (await T('#hdrUrgentBtn')) === '🔥 急ぎ 2', [await T('#hdrNewMailBtn'), await T('#hdrUrgentBtn')]);
    ok('急ぎの通知は新しく届いた 1 通だけ', (await P.evaluate(() => window.__notes)).filter(n => /急ぎ/.test(n.t)).length === 1, await P.evaluate(() => window.__notes));
    ok('このときも ops_chat の読み込みは 1 回だけ（急ぎの分の読み込みが無い）', chatQ(await since(at)).length === 1, chatQ(await since(at)));
  }
  // ［対応した］→ 急ぎの数が減り、読み直しても戻らない
  {
    await P.evaluate(() => window.opsUrgentAck('U2')); await P.waitForTimeout(400);
    await P.evaluate(() => window.opsNewRefresh({ tick: true })); await P.waitForTimeout(400);
    ok('［対応した］で急ぎが減り、次の確認でも戻らない', (await T('#hdrUrgentBtn')) === '🔥 急ぎ 1', await T('#hdrUrgentBtn'));
  }
  // 10 分たつと、見ている間は丸ごと読み直す（チームのだれかの［対応した］・案件の移動を拾う）
  {
    await P.evaluate(() => { window.__off += 11 * 60e3; const r = window.__db.ops_chat.find(x => x.id === 'U1'); r.urgent_ack = { by: 'tanaka@x.com', at: new Date().toISOString() }; r.handled = r.urgent_ack; });
    const at = await nowIn();
    await P.evaluate(() => window.opsNewRefresh({ tick: true })); await P.waitForTimeout(500);
    const qs = await since(at), cq = chatQ(qs);
    ok('10 分ごとに丸ごと読み直す', cq.length === 1 && isFull(cq[0], at), cq);
    ok('ほかの人の［対応した］が反映される（急ぎ 0・新着から外れる）', (await P.evaluate(() => document.getElementById('hdrUrgentBtn').hidden)) && (await T('#hdrNewMailBtn')) === '✉ 新着 1', [await T('#hdrUrgentBtn'), await T('#hdrNewMailBtn')]);
    ok('10 分たてばチームの設定も読み直す', qs.some(q => q.t === 'app_settings'), qs.map(q => q.t));
  }
  // 裏のタブ：5 分に 1 回・新しい分だけ
  {
    await P.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); });
    let at = await nowIn();
    await P.evaluate(() => window.opsNewRefresh({ tick: true })); await P.waitForTimeout(300);
    await P.evaluate(() => { window.__off += 60e3; }); await P.evaluate(() => window.opsNewRefresh({ tick: true })); await P.waitForTimeout(300);
    await P.evaluate(() => { window.__off += 60e3; }); await P.evaluate(() => window.opsNewRefresh({ tick: true })); await P.waitForTimeout(300);
    ok('裏のタブでは 1 分ごとの確認をしない（5 分たつまで読まない）', chatQ(await since(at)).length === 0, chatQ(await since(at)));
    await P.evaluate(() => { window.__off += 11 * 60e3; });
    at = await nowIn();
    await P.evaluate(() => window.opsNewRefresh({ tick: true })); await P.waitForTimeout(400);
    const qs = await since(at), cq = chatQ(qs);
    ok('裏のタブでは 5 分たったら新しい分だけ読む（丸ごとは読まない・既読の記録・設定も読まない）', cq.length === 1 && isDiff(cq[0], at) && !qs.some(q => q.t === 'ops_mail_reads' || q.t === 'app_settings'), qs);
    // 画面に戻った → 丸ごと読み直す
    await P.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); });
    at = await nowIn();
    await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(500);
    const cq2 = chatQ(await since(at));
    ok('画面に戻ったら丸ごと読み直す', cq2.length >= 1 && isFull(cq2[0], at), cq2);
  }
  // 一覧を開いたとき：前の丸ごとから 2 分以内なら新しい分だけ
  {
    const at = await nowIn();
    await P.evaluate(() => document.getElementById('hdrNewMailBtn').click()); await P.waitForTimeout(400);
    const cq = chatQ(await since(at));
    ok('一覧を開いたとき、直前に丸ごと読んでいれば新しい分だけ', cq.length === 1 && isDiff(cq[0], at), cq);
    await P.evaluate(() => document.getElementById('hdrNewMailBtn').click());
  }
  // 👷 サブコン別行挿入：本体は一覧の使い回し
  {
    await P.evaluate(() => window.cloudListPresets && window.cloudListPresets(true)); await P.waitForTimeout(800);
    const at = await nowIn();
    const r1 = await P.evaluate(async () => { const r = await window.siFetchAllPresets(); return r ? r.length : -1; });
    const qs = (await since(at)).filter(q => q.t === 'quote_presets');
    ok('サブコン別行挿入：全案件を取れる（4 件・本体つき）', r1 === 4 && await P.evaluate(async () => (await window.cloudAllPresetsWithData()).data.every(r => r.data && r.data.fields)), r1);
    ok('サブコン別行挿入：本体（data）を全件まとめて取らない（一覧で取った本体を使い回す）', qs.length >= 1 && !qs.some(q => /(^|,)data(,|$)/.test(q.cols) && !q.ins), qs);
    // 1 件が変わったら、その本体だけ取り直す
    await P.evaluate(() => { const r = window.__db.quote_presets[0]; r.updated_at = new Date().toISOString(); r.data.fields['qf-ref'] = 'R-B1-NEW'; });
    const at2 = await nowIn();
    const ref = await P.evaluate(async () => { const r = await window.cloudAllPresetsWithData(); return r.data.find(x => x.id === 'B1').data.fields['qf-ref']; });
    const q2 = (await since(at2)).filter(q => q.t === 'quote_presets' && /data/.test(q.cols));
    ok('サブコン別行挿入：変わった案件の本体だけ取り直す', ref === 'R-B1-NEW' && q2.length === 1 && q2[0].ins, { ref, q2 });
  }
  ok('画面のエラーなし', A.errs.length === 0, A.errs);
  await A.ctx.close();
  await b.close(); srv.close();
  console.log(fails ? '\n' + fails + ' 件 失敗' : '\nすべて合格');
  process.exit(fails ? 1 : 0);
})();
