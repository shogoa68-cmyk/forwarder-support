// 🔗 案件をリンク（URL）でメンバーに渡す（js/case-link.js・ops-progress.js の［⋯］「この案件のリンクをコピー」）
//   node scripts/design-tests/case-link-test.js   （W=390 も・SHOT=<png> でスマホの帯を撮る）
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
    const ctx = await b.newContext(opts.phone ? Object.assign({}, require('playwright').devices['iPhone 13'], { locale: 'ja-JP' }) : { viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
    if (opts.phone) await ctx.addInitScript(() => { navigator.share = async o => { window.__shared = o; }; });
    await ctx.addInitScript(() => { window.__clip = ''; try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__clip = t; } } }); } catch (e) {} });
    if (opts.nologin) await ctx.addInitScript(() => { window.__noLogin = true; });
    if (process.env.CLASSIC) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: false, doc: false })); } catch (e) {} });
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
        ],
        allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }, { email: 'tanaka@x.com', role: 'member', member_no: 2 }, { email: 'suzuki@x.com', role: 'member', member_no: 3 }],
        user_profiles: [{ email: 'me@x.com', display_name: '自分' }, { email: 'tanaka@x.com', display_name: '田中' }, { email: 'suzuki@x.com', display_name: '鈴木' }],
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      Object.assign(db.quote_presets[0].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });
      { const r5 = mk('B5', '14', '受注', '', { name: '名前だけ案件', ref: '' }); delete r5.data.fields['qf-ref']; r5.data.fields['qf-case-name'] = '横浜→ドバイ 自動車'; db.quote_presets.push(r5); }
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
            if (window.__missing.includes(t)) return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation "public.' + t + '" does not exist' } }).then(res, rej);
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert') {
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), token: 'tok' + Math.random().toString(36).slice(2) + 'abcdefghijklmnop', views: 0, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), created_by: 'me@x.com', updated_by: 'me@x.com', uploaded_by: 'me@x.com' }, JSON.parse(JSON.stringify(o))));
              made.forEach(r => rows.push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (st.op === 'delete') { data = rows.filter(r => st.filters.every(f => f(r))).map(r => ({ id: r.id })); db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)) && !(t === 'quote_presets' && isLocked(r)));   // 編集ロック中は RLS で 0 行
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              data = t === 'ops_ms_shares' ? hit.map(r => JSON.parse(JSON.stringify(r))) : hit.map(r => ({ id: r.id }));
              window.__writes.push({ t, op: 'update', n: hit.length, payload: JSON.parse(JSON.stringify(st.payload)) });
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
        auth: { getSession: () => Promise.resolve({ data: { session: window.__noLogin ? null : { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } },
        storage: { from: bk => ({ upload: async (path, f) => { (window.__obj = window.__obj || []).push({ bk, path, size: f && f.size }); return { error: null }; }, remove: async ps => { window.__obj = (window.__obj || []).filter(o => !ps.includes(o.path)); return { error: null }; }, createSignedUrls: async () => ({ data: [], error: null }), createSignedUrl: async (path, sec, o) => { (window.__signed = window.__signed || []).push({ path, dl: !!(o && o.download) }); return { data: { signedUrl: 'http://127.0.0.1:1/' + path }, error: null }; } }) },
      };
      window.supabase = { createClient: () => client };
    }, opts.missing || []);
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.setDefaultTimeout(10000);
    await p.goto(URL + (opts.phone ? '?home=1' : '') + (opts.hash || ''), { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(opts.wait || 3500);
    return { ctx, p, errs };
  }


  const click = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  // ① 見積から始まった受注案件（B1）のリンクを開くと、進行管理の案件画面が開く
  {
    const { ctx, p, errs } = await open({ hash: '#case=q:B1', wait: 5000 });
    const st = await p.evaluate(() => ({ hash: location.hash, ops: document.getElementById('tab-ops') && document.getElementById('tab-ops').classList.contains('active'), modal: !!document.getElementById('opmModal') && !document.getElementById('opmModal').hidden, pend: window.caseLinkPending() }));
    ok('#case=q:B1（受注）で開くと進行管理の案件画面が開く', st.ops && st.modal, st);
    ok('開いたあと、アドレスの #case= は外れ、控えも消える', !/case=/.test(st.hash) && !st.pend, st);
    const ttl = await p.evaluate(() => (document.querySelector('#opmModal') || {}).textContent || '');
    ok('開いた案件は B1（輸出FCL案件）', /輸出FCL案件/.test(ttl));
    // 検索ワードのコピーの帯（REF# が先）
    const bar = await p.evaluate(() => { const e = document.getElementById('clWord'); return e && !e.hidden ? e.querySelector('.cl-word-b').textContent : ''; });
    ok('リンクで開くと［📋 REF#「R-B1」をコピー］の帯が出る', /REF#「R-B1」/.test(bar), bar);
    await click(p, '#clWord .cl-word-b'); await p.waitForTimeout(300);
    ok('帯を押すと REF# がコピーされ、帯は消える', (await p.evaluate(() => window.__clip)) === 'R-B1' && await p.evaluate(() => document.getElementById('clWord').hidden));
    // ［⋯］にリンクのコピー
    await p.evaluate(() => document.querySelector('#opmModal [data-opm="headmore"]').click()); await p.waitForTimeout(200);
    const it = await p.evaluate(() => { const b = document.querySelector('#opmHeadMenu [data-opm="caselink"]'); return b ? b.textContent : ''; });
    ok('案件の［⋯］に「🔗 この案件のリンクをコピー」', /この案件のリンクをコピー/.test(it), it);
    await click(p, '#opmHeadMenu [data-opm="caselink"]'); await p.waitForTimeout(300);
    const clip = await p.evaluate(() => window.__clip);
    ok('押すと q:B1 のリンクがコピーされる（今のページのアドレス＋#case=）', /\/index\.html#case=q%3AB1$/.test(clip), clip);
    ok('メニューは閉じる', await p.evaluate(() => document.getElementById('opmHeadMenu').hidden));
    // 同じタブでリンクを貼った（hashchange）：下書きの B3 は見積画面
    await p.evaluate(() => { location.hash = '#case=q:B3'; }); await p.waitForTimeout(2500);
    const st2 = await p.evaluate(() => ({ quote: document.getElementById('tab-quote-make').classList.contains('active'), id: window.cloudLoadedId && window.cloudLoadedId() }));
    ok('同じタブで #case=q:B3（受注前）に変えると見積画面で B3 が開く', st2.quote && st2.id === 'B3', st2);
    ok('見積画面で開いたときも帯が出る（REF#「R-B3」）', await p.evaluate(() => { const e = document.getElementById('clWord'); return !!e && !e.hidden && /R-B3/.test(e.textContent); }));
    // REF# が無い案件は案件名
    await p.evaluate(() => { location.hash = '#case=q:B5'; }); await p.waitForTimeout(2500);
    const w5 = await p.evaluate(() => { const e = document.getElementById('clWord'); return e && !e.hidden ? e.querySelector('.cl-word-b').textContent : ''; });
    ok('REF# が無い案件は案件名「横浜→ドバイ 自動車」', /案件名「横浜→ドバイ 自動車」/.test(w5), w5);
    await p.evaluate(() => { location.hash = '#case=q:B3'; }); await p.waitForTimeout(2500);
    // 見積画面の帯に［🔗 リンク］
    const qb = await p.evaluate(() => { const b = document.getElementById('qmCaseLink'); return b ? { hidden: b.hidden, t: b.textContent } : null; });
    ok('見積画面の上の帯に［🔗 リンク］が出る（保存済みの見積）', !!qb && !qb.hidden && /リンク/.test(qb.t), qb);
    await p.evaluate(() => { window.__clip = ''; document.getElementById('qmCaseLink').click(); }); await p.waitForTimeout(300);
    ok('［🔗 リンク］で q:B3 のリンクがコピーされる', /#case=q%3AB3$/.test(await p.evaluate(() => window.__clip)));
    // 新しい見積（まだ番号なし）では出さない
    await p.evaluate(() => window.quoteHandOff && window.quoteHandOff()); await p.waitForTimeout(300);
    await p.evaluate(() => window.qpNewQuote && window.qpNewQuote()); await p.waitForTimeout(800);
    ok('新しい見積（まだ保存していない）では［🔗 リンク］を出さない', await p.evaluate(() => { const b = document.getElementById('qmCaseLink'); return !b || b.hidden; }));
    // おかしな値は無視
    await p.evaluate(() => { location.hash = '#case=%3Cscript%3E'; }); await p.waitForTimeout(500);
    ok('おかしな #case= は何もしない', !(await p.evaluate(() => window.caseLinkPending())));
    ok('caseLinkShare：番号が無いと作らない', (await p.evaluate(() => window.caseLinkShare(''))) === 'none');
    ok('エラーなし', !errs.length, errs);
    await ctx.close();
  }
  // ② 見積なしの進行・見つからない進行
  {
 const { ctx, p, errs } = await open({ wait: 3000 });
    await p.evaluate(() => { const f = window.quoteShowToast; window.quoteShowToast = function (m) { (window.__toasts = window.__toasts || []).push(String(m)); return f.apply(this, arguments); }; location.hash = '#case=j:NOPE'; }); await p.waitForTimeout(2500);
    const t = await p.evaluate(() => (window.__toasts || []).join(' / '));
    ok('見つからない進行のリンクは「進行が見つかりません」', /見つかりません/.test(t), t.slice(0, 200));
    await p.evaluate(() => { window.__toasts = []; location.hash = '#case=q:NOPE'; }); await p.waitForTimeout(2500);
    const t2 = await p.evaluate(() => (window.__toasts || []).join(' / '));
    ok('見つからない見積のリンクは知らせが出る', /見つかりません|ありません|読み込めません|失敗/.test(t2), t2.slice(0, 300));
    ok('エラーなし（j:）', !errs.length, errs);
    await ctx.close();
  }
  // ③ ログインしていないときは控えておき、ログインしたら開く
  {
    const { ctx, p, errs } = await open({ hash: '#case=q:B1', nologin: true, wait: 4000 });
    const pend = await p.evaluate(() => window.caseLinkPending());
    ok('ログイン前：リンクを控える（q:B1）・アドレスからは外す', pend === 'q:B1' && !/case=/.test(await p.evaluate(() => location.hash)), pend);
    ok('ログイン前：案件画面は開かない', await p.evaluate(() => !document.getElementById('opmModal') || document.getElementById('opmModal').hidden));
    // ログインして戻ってきた（同じタブの読み直し・sessionStorage は残る）
    await p.evaluate(() => { window.__noLogin = false; });
    await p.addInitScript(() => { window.__noLogin = false; });
    await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForTimeout(5000);
    const st = await p.evaluate(() => ({ modal: !!document.getElementById('opmModal') && !document.getElementById('opmModal').hidden, pend: window.caseLinkPending() }));
    ok('ログインしたあと（読み直し）に控えた案件が開く', st.modal && !st.pend, st);
    ok('エラーなし（ログイン前）', !errs.length, errs);
    await ctx.close();
  }
  // ④ スマホは共有メニュー
  {
    const { ctx, p, errs } = await open({ phone: true, hash: '#case=q:B1', wait: 5000 });
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
    await p.evaluate(() => document.querySelector('#opmModal [data-opm="headmore"]').click()); await p.waitForTimeout(200);
    const it = await p.evaluate(() => { const b = document.querySelector('#opmHeadMenu [data-opm="caselink"]'); return b ? b.textContent : ''; });
    ok('スマホ：［⋯］は「📤 この案件のリンクを送る」', /リンクを送る/.test(it), it);
    await click(p, '#opmHeadMenu [data-opm="caselink"]'); await p.waitForTimeout(300);
    const sh = await p.evaluate(() => window.__shared);
    ok('スマホ：共有メニューにリンクと案件名', !!sh && /#case=q%3AB1$/.test(sh.url) && /輸出FCL案件/.test(sh.title || ''), sh);
    ok('エラーなし（スマホ）', !errs.length, errs);
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? '\n' + fails + ' 件の失敗' : '\nすべて合格');
  process.exit(fails ? 1 : 0);
})();
