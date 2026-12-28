// 🔗 進行管理：マイルストーンを社外の関係者にリンクで見せる（js/quote/ops-share.js・ms.html・docs/sql/ops-ms-share.sql）
//   node scripts/design-tests/ops-share-test.js   （W=390・OUT=画像のフォルダ で画面を撮る）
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
    await p.goto(URL + (opts.phone ? '?home=1' : ''), { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1500);
    return { ctx, p, errs };
  }

  const click = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  const OUT = process.env.OUT || '';
  if (OUT) fs.mkdirSync(OUT, { recursive: true });

  const { ctx, p, errs } = await open();
  const setv = (sel, v) => p.evaluate(([sel, v]) => { const i = document.querySelector(sel); if (!i) return false; i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); return true; }, [sel, v]);
  const iso = n => p.evaluate(n => window.__iso(n), n);
  await p.evaluate(() => window.lazyLoad && window.lazyLoad('ops')).catch(() => {}); await p.waitForTimeout(300);
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  ok('ops-share.js が読み込まれている', await p.evaluate(() => typeof window.opsShareOpen === 'function' && !!window.__opsShareApi));
  // 日付を入れる（CY カット＝3 日後・SI カット＝2 日前）
  await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(200);
  await setv('#opmModal .opm-dl-d[data-i="1"]', await iso(3)); await p.waitForTimeout(500);
  await setv('#opmModal .opm-dl-d[data-i="2"]', await iso(-2)); await p.waitForTimeout(500);
  // ［⋯］に入口
  await p.evaluate(() => document.querySelector('#opmModal [data-opm="headmore"]').click()); await p.waitForTimeout(200);
  ok('見出しの［⋯］に「🔗 関係者に見せるリンク」', await p.evaluate(() => !![...document.querySelectorAll('#opmHeadMenu [data-opm="share"]')].find(b => /関係者に見せるリンク/.test(b.textContent))));
  await click(p, '#opmHeadMenu [data-opm="share"]'); await p.waitForTimeout(500);
  ok('リンクの窓が開く・まだリンクは無い', await p.evaluate(() => !document.getElementById('ossModal').hidden && /まだリンクはありません/.test(document.getElementById('ossBody').textContent)));
  // 名前なしでは作らない
  await click(p, '#ossModal button[type="submit"]'); await p.waitForTimeout(300);
  ok('相手の名前が空なら作らない', await p.evaluate(() => !(window.__db.ops_ms_shares || []).length));
  await p.fill('#ossLabel', 'お客様 山田様'); await click(p, '#ossModal button[type="submit"]'); await p.waitForTimeout(600);
  const row = await p.evaluate(() => (window.__db.ops_ms_shares || [])[0]);
  ok('リンクを作ると表に 1 行（相手の名前・写し・期限）', !!row && row.label === 'お客様 山田様' && row.target === 'q:B1' && !!row.snap && !!row.expires_at, row);
  const cy = row && row.snap.items.find(x => /CY カット/.test(x.l));
  ok('写し：CY カットに日付・英語の名前', !!cy && cy.d === await iso(3) && cy.en === 'CY cut-off' && cy.cut === true, row && row.snap.items);
  const sj = JSON.stringify(row && row.snap);
  ok('写しにお客様名・担当者・REF 番号（見積番号）・案件名は入らない', !/X社|tanaka|田中|R-B1|輸出FCL案件/.test(sj), sj);
  ok('写し：期限＝最後の日付の 30 日あと（日本時間の終わり）', !!row && row.expires_at === (await p.evaluate(n => { const t = new Date(); t.setDate(t.getDate() + n); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }, 33)) + 'T23:59:59+09:00', row && row.expires_at);
  ok('写し：輸出 FCL', !!row && row.snap.mode.d === 'exp' && row.snap.mode.t === 'FCL', row && row.snap.mode);
  ok('窓にリンク（ms.html#合言葉）・コピー・相手の画面・止める', await p.evaluate(tok => { const i = document.querySelector('#ossModal .oss-url input'); return !!i && i.value.endsWith('ms.html#' + tok) && !!document.querySelector('#ossModal [data-oss="copy"]') && !!document.querySelector('#ossModal [data-oss="stop"]') && !!document.querySelector('#ossModal .oss-url a[target="_blank"]'); }, row && row.token));
  if (OUT) await p.locator('#ossModal .oss-box').screenshot({ path: path.join(OUT, 'link-window' + (W <= 600 ? '-phone' : '') + '.png') });
  // 日付を変えると写しが自動で新しくなる
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok('Esc でリンクの窓だけ閉じる', await p.evaluate(() => document.getElementById('ossModal').hidden && !document.getElementById('opmModal').hidden));
  await p.evaluate(() => { if (!document.querySelector('#opmModal .opm-dl-d[data-i="1"]')) document.querySelector('#opmTabs [data-v="plan"]').click(); }); await p.waitForTimeout(200);
  await setv('#opmModal .opm-dl-d[data-i="1"]', await iso(5)); await p.waitForTimeout(2000);
  const row2 = await p.evaluate(() => window.__db.ops_ms_shares[0]);
  ok('日付を直して保存すると、写しも新しい日付になる', !!row2.snap.items.find(x => /CY カット/.test(x.l) && x.d === row2.snap.items.find(y => /CY カット/.test(y.l)).d) && row2.snap.items.find(x => /CY カット/.test(x.l)).d === await iso(5), row2.snap.items);
  const nUpd = await p.evaluate(() => window.__writes.filter(w => w.t === 'ops_ms_shares' && w.op === 'update').length);
  await p.evaluate(() => window.opsShareSync()); await p.waitForTimeout(800);
  ok('中身が同じなら書き直さない', await p.evaluate(() => window.__writes.filter(w => w.t === 'ops_ms_shares' && w.op === 'update').length) === nUpd);
  // お客様の作業（外部）は載る・自社の作業は載らない・担当者名は載らない
  const sn = await p.evaluate(() => {
    const st = JSON.parse(JSON.stringify(window.__db.quote_presets.find(r => r.id === 'B1').data.fields['qf-ops'] ? JSON.parse(window.__db.quote_presets.find(r => r.id === 'B1').data.fields['qf-ops']) : null));
    return st;
  });
  ok('（準備）チェックリストが保存されている', !!sn && Array.isArray(sn.s));
  await p.evaluate(() => document.querySelector('#opmModal [data-opm="close"]').click()); await p.waitForTimeout(200);
  const snap2 = await p.evaluate(iso2 => {
    const r = window.cloudGetAllRows().find(r => r.id === 'B1'), st = JSON.parse(r.data.fields['qf-ops']);
    st.s[0].k = 'extc'; st.s[0].due = iso2; st.s[0].who = 'tanaka@x.com'; delete st.s[0].dk;
    st.s[1].due = iso2; st.s[1].who = 'tanaka@x.com'; delete st.s[1].dk; delete st.s[1].k;
    r.data.fields['qf-ops'] = JSON.stringify(st);
    return { snap: window.__opsShareApi.snap('q:B1', {}), l0: st.s[0].l, l1: st.s[1].l };
  }, await iso(7));
  ok('お客様の作業（外部）は期限つきで載る（お客様の作業の印）', snap2.snap.items.some(x => x.l === snap2.l0.replace(/^【(往路|復路)】/, '') && x.kind === 'c'), snap2);
  ok('自社の作業（通常）は載らない', !snap2.snap.items.some(x => x.l === snap2.l1.replace(/^【(往路|復路)】/, '')), snap2);
  ok('担当者の名前は載らない', !/tanaka|田中/.test(JSON.stringify(snap2.snap)));
  ok('案件名は「案件名も出す」のときだけ', !snap2.snap.title && await p.evaluate(() => { const r = window.cloudGetAllRows().find(r => r.id === 'B1'); r.data.fields['qf-case-name'] = 'テスト案件'; return window.__opsShareApi.snap('q:B1', { title: true }).title === 'テスト案件' && !window.__opsShareApi.snap('q:B1', {}).title; }));
  // 止める
  await p.evaluate(() => window.opsShareOpen('q:B1')); await p.waitForTimeout(500);
  await click(p, '#ossModal [data-oss="stop"]'); await p.waitForTimeout(300);
  ok('止めるときは確かめる', await p.evaluate(() => !!document.querySelector('.confirm-overlay')));
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(b => /止める/.test(b.textContent)); b && b.click(); }); await p.waitForTimeout(500);
  ok('止めると revoked_at が入り、「止めたリンク」に移る', await p.evaluate(() => !!window.__db.ops_ms_shares[0].revoked_at && !document.querySelector('#ossModal .oss-list:not(.oss-old .oss-list) [data-oss="stop"]') && /止めたリンク/.test(document.getElementById('ossBody').textContent)));
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();

  // スマホ（iPhone・指で操作）：［⋯］から開ける・キーボードをいきなり出さない・［📤 送る］・押す所は 44px（2026-12 ユーザー「スマホだとうまく操作できない」）
  { const o = await open({ phone: true }), q = o.p;
    await q.evaluate(() => window.lazyLoad && window.lazyLoad('ops')).catch(() => {}); await q.waitForTimeout(300);
    await q.evaluate(() => window.opsOpen('B1')); await q.waitForTimeout(600);
    await q.tap('#opmPhBar [aria-label="そのほかの操作"]'); await q.waitForTimeout(300);
    await q.tap('#opmPhBar [data-opm="share"]'); await q.waitForTimeout(700);
    ok('スマホ：下の［⋯］から窓が開く・入力欄に勝手にキーボードを出さない', await q.evaluate(() => !document.getElementById('ossModal').hidden && document.activeElement && document.activeElement.id !== 'ossLabel'));
    ok('スマホ：作る欄が説明より上', await q.evaluate(() => document.querySelector('#ossModal .oss-new').getBoundingClientRect().top < document.querySelector('#ossModal .oss-lead').getBoundingClientRect().top));
    await q.tap('#ossLabel'); await q.keyboard.type('代理店 ABC'); await q.tap('#ossModal button[type=submit]'); await q.waitForTimeout(900);
    const hs = await q.evaluate(() => [...document.querySelectorAll('#ossModal .oss-url .opm-btn, #ossModal .oss-meta .opm-link')].map(b => [b.textContent.trim(), Math.round(b.getBoundingClientRect().height)]));
    ok('スマホ：作ったリンクに［📤 送る］［📋 コピー］［相手の画面］［＋30日］［止める］・どれも 44px 以上', hs.length === 5 && /送る/.test(hs[0][0]) && hs.every(h => h[1] >= 44), hs);
    await q.tap('#ossModal [data-oss="share"]'); await q.waitForTimeout(300);
    ok('スマホ：［📤 送る］で共有メニューにリンクを渡す', await q.evaluate(() => !!window.__shared && /ms\.html#tok/.test(window.__shared.url)));
    ok('スマホ：窓が画面からはみ出さない', await q.evaluate(() => { const r = document.querySelector('#ossModal .oss-box').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0; }));
    if (OUT) await q.screenshot({ path: path.join(OUT, 'link-window-iphone.png') });
    ok('（スマホ）ページのエラーなし', o.errs.length === 0, o.errs);
    await o.ctx.close(); }

  // 表がまだ無いとき
  { const o = await open({ missing: ['ops_ms_shares'] });
    await o.p.evaluate(() => window.lazyLoad && window.lazyLoad('ops')).catch(() => {}); await o.p.waitForTimeout(300);
    await o.p.evaluate(() => window.opsOpen('B1')); await o.p.waitForTimeout(400);
    await o.p.evaluate(() => window.opsShareOpen('q:B1')); await o.p.waitForTimeout(500);
    ok('表がまだ無いときは「サーバー側の準備がまだ」', await o.p.evaluate(() => /サーバー側の準備がまだ/.test(document.getElementById('ossBody').textContent)));
    ok('（表なし）ページのエラーなし', o.errs.length === 0, o.errs);
    await o.ctx.close(); }

  // 公開ページ ms.html
  { const ctx2 = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
    const d = n => { const t = new Date(); t.setDate(t.getDate() + n); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
    const snap = { v: 1, co: '株式会社テスト', coEn: 'Test Co., Ltd.', ids: ['EXP2612045-01'], title: '', pol: 'TOKYO', pod: 'LOS ANGELES', two: false, mode: { d: 'exp', t: 'FCL' },
      items: [{ d: d(-4), l: 'CY オープン', en: 'CY open', g: 0, kind: 'dl', met: true, cut: false }, { d: d(-1), l: 'SI カット', en: 'SI cut-off', g: 0, kind: 'dl', met: false, cut: true },
        { d: d(1), l: 'CY カット', en: 'CY cut-off', g: 0, kind: 'dl', met: false, cut: true }, { d: d(1), l: '輸出許可書の送付', en: '', g: 0, kind: 'c', met: false, cut: true },
        { d: d(4), l: 'ETD（出港予定日）', en: 'ETD (estimated departure)', g: 0, kind: 'dl', met: false, cut: false }, { d: '', l: 'VGM カット', en: 'VGM cut-off', g: 0, kind: 'dl', met: false, cut: true },
        { d: d(-2), l: 'デバン日', en: '', g: 0, kind: 'dl', met: false, rdy: true, cut: false }, { d: d(6), l: '配送日', en: '', g: 0, kind: 'dl', met: false, rdy: true, cut: false }] };
    const bodies = [];
    await ctx2.route(u => !u.href.startsWith('http://127.0.0.1'), r => {
      if (/\/rest\/v1\/rpc\/ops_ms_share_view$/.test(r.request().url())) {
        const body = JSON.parse(r.request().postData() || '{}'); bodies.push(body);
        const good = body.p_token === 'goodtoken_abcdefghijklmnop';
        return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(good ? { ok: true, snap, snap_at: new Date().toISOString(), expires_at: d(34) + 'T23:59:59+09:00' } : { ok: false }) });
      }
      return r.abort();
    });
    const P = URL.replace('index.html', 'ms.html');
    const pg = await ctx2.newPage(); const e2 = []; pg.on('pageerror', e => e2.push(e.message));
    await pg.goto(P + '#goodtoken_abcdefghijklmnop'); await pg.waitForTimeout(800);
    const t = await pg.evaluate(() => document.body.innerText);
    ok('公開ページ：合言葉は本文（POST）で送る', bodies.length >= 1 && bodies[0].p_token === 'goodtoken_abcdefghijklmnop', bodies);
    ok('公開ページ：自社名・REF#・揚げ地・輸出 FCL', /株式会社テスト/.test(t) && /EXP2612045-01/.test(t) && /LOS ANGELES/.test(t) && /輸出 FCL/.test(t), t);
    ok('公開ページ：次＝CY カット（明日）', /次：CY カット .*明日/.test(t), t);
    ok('公開ページ：過ぎた SI カットは「期日を過ぎています」、済みは「✓ 済み」', /期日を過ぎています/.test(t) && /✓ 済み/.test(t), t);
    { const it = re => pg.evaluate(src => { const e = [...document.querySelectorAll('.it')].find(e => new RegExp(src).test(e.textContent)); return e ? e.textContent : ''; }, re.source);
      const a = await it(/デバン日/), z = await it(/配送日/);
      ok('公開ページ：前の作業が済んだチェックポイントは、日付が過ぎたら「✓ 済み」・まだ先なら済みにしない（rdy）', /✓ 済み/.test(a) && !/済み/.test(z), [a, z]); }
    ok('公開ページ：お客様の作業の印・日付未定の欄', /お客様の作業/.test(t) && /日付未定[\s\S]*VGM カット/.test(t), t);
    ok('公開ページ：今日の位置に印', await pg.evaluate(() => !!document.querySelector('ol.tl li.is-today')));
    ok('公開ページ：検索に出ない（noindex）', await pg.evaluate(() => /noindex/.test((document.querySelector('meta[name="robots"]') || {}).content || '')));
    ok('公開ページ：横にはみ出さない', await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    if (OUT) await pg.screenshot({ path: path.join(OUT, 'page-ja' + (W <= 600 ? '-phone' : '') + '.png'), fullPage: true });
    await pg.click('#lang'); await pg.waitForTimeout(200);
    const te = await pg.evaluate(() => document.body.innerText);
    ok('English：Shipment schedule・CY cut-off・訳の無い作業名は日本語のまま', /Test Co\., Ltd\./.test(te) && /CY cut-off/.test(te) && /Next/.test(te) && /輸出許可書の送付/.test(te) && /Customer action/.test(te) && /Export FCL/.test(te), te);
    if (OUT) await pg.screenshot({ path: path.join(OUT, 'page-en' + (W <= 600 ? '-phone' : '') + '.png'), fullPage: true });
    const pg2 = await ctx2.newPage();
    await pg2.goto(P + '#badtoken_abcdefghijklmnopq'); await pg2.waitForTimeout(800);
    ok('止めた・期限切れ・まちがいのリンクは「使えません」', /使えません|no longer available/.test(await pg2.evaluate(() => document.body.innerText)));
    ok('公開ページのエラーなし', e2.length === 0, e2);
    await ctx2.close(); }

  await b.close(); srv.close();
  console.log(fails ? fails + ' 件 FAIL' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
