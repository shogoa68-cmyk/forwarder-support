// ✉ 進行管理のワークスペース：メールで共有されたリンクを拾う・名前を付けて残す・🔖 BOOKMARK へ（ops-progress.js wsMlHtml）
//   node scripts/design-tests/ops-ws-maillinks-test.js   （W=390 でスマホ幅／SHOT=<dir> で写真）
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
    const ctx = await b.newContext({ viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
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
      db.quote_presets[0].data.fields['qf-cp-keys'] = JSON.stringify({ '1': { bk: 'ONEYTYOD1234500', vs: 'ONE HARMONY 025E', cr: 'ONE' } });
      // 🛰 サイバーポートの欄：基幹 ID・AI で読んだ SI・追いかけの名簿（取引番号で追う）
      db.quote_presets[0].data.fields['qf-core-ref'] = 'EXP2612015-00';
      db.quote_presets[0].data.fields['qf-ship-docs'] = JSON.stringify({ '1': { si: { shipper: { name: 'ABC商事' }, containers: [{ no: 'ONEU1234567' }], goods: [] }, at: '2026-12-14T03:00:00Z', by: 'me@x.com' } });
      db.cp_watch_targets = [{ id: 'w1', source: 'trade', trade_no: 'EXP_20261201_0042', title: 'EXP2612015-00', direction: 'export', trace: true, state: 'active', last_checked_at: '2026-12-16T22:05:00Z',
        snapshot: [{ k: 'v:ONE HARMONY:pol:atd', val: '2026-12-16 10:00', scope: '本船' }, { k: 'v:ONE HARMONY:pod:eta', val: '2027-01-02', scope: '本船' },
          { k: 'c:ONEU1234567:customs', val: '許可' }, { k: 'c:ONEU1234567:emptyOut', val: '2026-12-10' }, { k: 'c:ONEU1234567:delivAct', val: '2026-12-12' }, { k: 'c:ONEU1234567:gateIn', val: '2026-12-13' }, { k: 'c:ONEU1234567:shipDate', val: '2026-12-16' },
          { k: 'c:ONEU7654321:emptyOut', val: '2026-12-11' }, { k: 'c:ONEU7654321:delivAct', val: '2026-12-15' }, { k: 'c:ONEU7654321:gateIn', val: null }] }];
      db.quote_presets[1].data.fields['qf-core-ref'] = 'IMP2612001-00';
      db.quote_presets[1].data.fields['qf-cp-keys'] = JSON.stringify({ '1': { bl: 'ONEYBL000111', ctn: 'TCLU1111111' } });
      db.ops_jobs = [
        { id: 'J1', kind: 'spot', title: 'スポット輸出', customer: 'Y社', status: 'active', preset_id: null, updated_at: '2026-11-15T00:00:00Z', data: { dir: 'export', mode: '海上（FCL）', charges: [], ships: [] } },
        { id: 'J2', kind: 'regular', title: '毎月の定期便', customer: 'Z社', status: 'active', preset_id: null, updated_at: '2026-11-16T00:00:00Z', data: { dir: 'export', mode: '海上（FCL）', charges: [], ships: [{ id: 'S1', label: '11月便', date: '2026-11-01', billed: false, note: '', st: { v: 1, tpl: 'gen', s: [{ id: 'a1', l: '手配', d: false }] } }] } },
      ];
      db.ops_files = []; db.ops_notes = []; db.ops_guides = [];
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
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), created_by: 'me@x.com', updated_by: 'me@x.com', uploaded_by: 'me@x.com' }, t === 'ops_files' ? { file_size: 48213 } : {}, JSON.parse(JSON.stringify(o))));
              made.forEach(r => rows.push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (st.op === 'delete') { data = rows.filter(r => st.filters.every(f => f(r))).map(r => ({ id: r.id })); db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)) && !(t === 'quote_presets' && isLocked(r)));   // 編集ロック中は RLS で 0 行
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              data = hit.map(r => t === 'ops_jobs' ? JSON.parse(JSON.stringify(r)) : ({ id: r.id }));   // 本物は select('*') で行全体を返す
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
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() { return Promise.resolve(); }, presenceState() { return {}; } };
      const user = { email: 'me@x.com', user_metadata: { full_name: '自分' } };
      const client = {
        from: qb, rpc: name => Promise.resolve({ data: name === 'get_my_role' ? 'admin' : (name === 'quote_acquire_lock' ? 'OK' : null), error: null }), channel: () => ch, removeChannel() {},
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } },
        storage: { from: bk => ({ upload: async (path, f) => { (window.__obj = window.__obj || []).push({ bk, path, size: f && f.size }); return { error: null }; }, remove: async ps => { window.__obj = (window.__obj || []).filter(o => !ps.includes(o.path)); return { error: null }; }, createSignedUrls: async () => ({ data: [], error: null }), download: async path => ({ data: new Blob(['x'], { type: 'application/pdf' }), error: null }), createSignedUrl: async (path, sec, o) => { (window.__signed = window.__signed || []).push({ path, dl: !!(o && o.download) }); return { data: { signedUrl: 'http://127.0.0.1:1/' + path }, error: null }; } }) },
      };
      window.supabase = { createClient: () => client };
    }, opts.missing || []);
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message + ' @ ' + String(e.stack || '').split('\n').slice(1, 3).join(' | ')));
    p.setDefaultTimeout(10000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1500);
    return { ctx, p, errs };
  }


  const click = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  const ops = (p, id) => p.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); const v = r && r.data.fields['qf-ops']; return v ? JSON.parse(v) : null; }, id);
  const { ctx, p, errs } = await open();
  const shot = async nm => { if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, nm + '.png') }); };
  const isPh = W <= 600;
  await p.evaluate(() => {
    const m = (id, at, from, name, subj, body, extra) => Object.assign({ id, target: 'q:B1', kind: 'mail', body, created_by: from, created_at: at, mail: { from, name, subject: subj, quoted: '前のメール https://quoted.example.com/old-link' } }, extra || {});
    window.__db.ops_chat = [
      m('m1', '2026-12-10T01:00:00Z', 'yamada@abc-trading.co.jp', '山田', 'ブッキングの件',
        'ブッキングはこちらから確認できます。\nhttps://ecomm.one-line.com/one-ecom/booking/detail?bk=ONEYTYOD1234500。\n資料：https://drive.google.com/file/d/1UHpCeL-1QAKEnIyRtlvm/view%3E\n\n山田 太郎\nABC商事\n〒108-0023 東京都港区<https://www.google.com/maps/search/108-0023+%E6%9D%B1%E4%BA%AC>\nhttps://www.abc-trading.co.jp/\nhttps://www.linkedin.com/company/abc'),
      m('m2', '2026-12-11T01:00:00Z', 'yamada@abc-trading.co.jp', '山田', 'Re: ブッキングの件',
        '本船動静：https://nam12.safelinks.protection.outlook.com/?url=https%3A%2F%2Fvessel-schedule-service.com%2Fevergreen%2Fvessel-schedule%3Ftab%3D2&data=abc\n資料（再送）：https://drive.google.com/file/d/1UHpCeL-1QAKEnIyRtlvm/view'),
      { id: 's1', target: 'q:B1', kind: 'sent', body: '共有エクセルです https://company.sharepoint.com/:x:/r/運賃計算.xlsx', created_by: 'me@x.com', created_at: '2026-12-12T01:00:00Z', mail: { subject: 'Re: ブッキングの件' } },
      { id: 'o1', target: 'q:B2', kind: 'mail', body: 'ほかの案件 https://other.example.com/x', created_by: 'z@z.com', created_at: '2026-12-12T01:00:00Z', mail: { from: 'z@z.com' } },
    ];
    window.__db.bookmarks = [{ id: 'bk1', label: 'ONE ブッキング', url: 'https://ecomm.one-line.com/one-ecom/top', carrier: 'ONE', carrier_type: 'FCL', function: 'ブッキング' },
      { id: 'bk2', label: 'Evergreen 動静', url: 'https://vessel-schedule-service.com/evergreen/vessel-schedule?tab=2', carrier: 'EVERGREEN', carrier_type: 'FCL', function: 'スケジュール' }];
  });
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  await click(p, isPh ? '#opmPhBar [data-opm="ws"]' : '#opmModal .opm-head-ws'); await p.waitForTimeout(800);
  const list = () => p.evaluate(() => [...document.querySelectorAll('#opmDrawer .opw-ml-list:not(.is-noise) .opw-ml a.opw-a')].map(a => a.href));
  let L = await list();
  ok('「✉ メールで共有されたリンク」の箱が リンク の区画にある', await p.evaluate(() => !!document.querySelector('#opmDrawer .opw-sec[aria-label="リンク"] .opw-ml-box')));
  ok('役に立ちそうなリンク 4 件（ブッキング・資料・動静・共有エクセル）', L.length === 4, L);
  ok('safelinks は元の URL に戻す', L.includes('https://vessel-schedule-service.com/evergreen/vessel-schedule?tab=2'), L);
  ok('末尾の 。 や %3E（>）は外し、同じ資料は 1 つにまとめる', L.filter(u => /drive\.google/.test(u)).length === 1 && L.some(u => /1UHpCeL-1QAKEnIyRtlvm\/view$/.test(u)) && L.some(u => /bk=ONEYTYOD1234500$/.test(u)), L);
  ok('前のメールの引用・ほかの案件のメールのリンクは拾わない', !L.some(u => /quoted\.example|other\.example/.test(u)), L);
  ok('署名の会社トップ・住所の地図・LinkedIn は「よけたもの」', await p.evaluate(() => /よけたもの 3 件/.test(document.querySelector('#opmDrawer .opw-ml-foot').textContent)));
  const meta = await p.evaluate(() => [...document.querySelectorAll('#opmDrawer .opw-ml .opw-ml-meta')].map(e => e.textContent));
  ok('だれのメールか・日付・件名・回数が出る（送ったメールは「が送ったメール」）', meta.some(t => /山田のメール/.test(t) && /2 回/.test(t)) && meta.some(t => /が送ったメール/.test(t)), meta);
  ok('チームの BOOKMARK にある URL は「🔖 BOOKMARK 済み」', await p.evaluate(() => [...document.querySelectorAll('#opmDrawer .opw-ml')].some(li => /vessel-schedule-service/.test(li.textContent) && !!li.querySelector('.opw-bm-done'))));
  await click(p, '#opmDrawer [data-opm="wsmlnoise"]'); await p.waitForTimeout(200);
  const why = await p.evaluate(() => [...document.querySelectorAll('#opmDrawer .opw-ml-list.is-noise .opw-ml-why')].map(e => e.textContent).sort().join('|'));
  ok('よけたものを見ると理由つき（SNS・会社のトップページ・住所の地図）', why === 'SNS|会社のトップページ|住所の地図（署名）', why);
  await p.evaluate(() => { const s = document.querySelector('#opmDrawer .opw-sec[aria-label="リンク"]'); s && s.scrollIntoView({ block: 'start' }); });
  await shot('ml-' + (isPh ? 'phone' : 'pc'));
  // 名前を付けて残す
  await p.evaluate(() => { const li = [...document.querySelectorAll('#opmDrawer .opw-ml')].find(l => /one-line/.test(l.textContent)); li.querySelector('[data-opm="wsmlname"]').click(); }); await p.waitForTimeout(200);
  ok('［🏷 名前を付けて残す］で名前と種類の欄（種類は URL から目安＝ブッキング）', await p.evaluate(() => { const s = document.querySelector('#opmDrawer .opw-ml-kd'); return !!document.querySelector('#opmDrawer .opw-ml-ren') && s && s.value === 'bk'; }));
  await p.fill('#opmDrawer .opw-ml-ren', 'ONE のブッキング'); await p.press('#opmDrawer .opw-ml-ren', 'Enter'); await p.waitForTimeout(600);
  let o = await ops(p, 'B1');
  ok('残すと ws.ln に保存（名前・種類・メールから・共有した人）', o && o.ws && o.ws.ln.length === 1 && o.ws.ln[0].t === 'ONE のブッキング' && o.ws.ln[0].k === 'bk' && o.ws.ln[0].src === 'mail' && o.ws.ln[0].mf === 'yamada@abc-trading.co.jp', o && o.ws);
  L = await list();
  ok('残したリンクはメールの箱から消え、上の一覧に「✉ メールから」つきで並ぶ', L.length === 3 && await p.evaluate(() => /✉ メールから/.test(document.querySelector('#opmDrawer .opw-llist:not(.opw-ml-list) .opw-l').textContent)), L);
  // ✕ で出さない
  await p.evaluate(() => { const li = [...document.querySelectorAll('#opmDrawer .opw-ml')].find(l => /sharepoint/.test(l.textContent)); li.querySelector('[data-opm="wsmlhide"]').click(); }); await p.waitForTimeout(600);
  o = await ops(p, 'B1');
  ok('✕ はこの案件の ws.lnx に控えて出さない', o.ws.lnx && o.ws.lnx.length === 1 && /sharepoint/.test(o.ws.lnx[0]) && (await list()).length === 2, o.ws);
  await click(p, '#opmDrawer [data-opm="wsmlunhide"]'); await p.waitForTimeout(600);
  o = await ops(p, 'B1');
  ok('「✕ で出さないことにした N 件を戻す」で戻る', !o.ws.lnx && (await list()).length === 3, o.ws);
  await p.evaluate(() => { const s = document.querySelector('#opmDrawer .opw-sec[aria-label="リンク"]'); s && s.scrollIntoView({ block: 'start' }); });
  await shot('kept-' + (isPh ? 'phone' : 'pc'));
  // 🔖 BOOKMARK へ
  await p.evaluate(() => { const li = document.querySelector('#opmDrawer .opw-llist:not(.opw-ml-list) .opw-l'); li.querySelector('[data-opm="wsbm"]').click(); }); await p.waitForTimeout(300);
  const bm = await p.evaluate(() => ({ open: document.getElementById('bmAddModal').classList.contains('open'), label: document.getElementById('bmFormLabel').value, url: document.getElementById('bmFormUrl').value, car: document.getElementById('bmFormCarrier').value, fn: document.getElementById('bmFormFunction').value, lock: document.getElementById('bmFormCarrier').readOnly }));
  ok('［🔖］でチームの BOOKMARK 登録の窓が、名前・URL・会社の目安（同じサイトの BOOKMARK から ONE）・機能つきで開く', bm.open && bm.label === 'ONE のブッキング' && /bk=ONEYTYOD1234500/.test(bm.url) && bm.car === 'ONE' && bm.fn === 'ブッキング' && !bm.lock, bm);
  await shot('bm-' + (isPh ? 'phone' : 'pc'));
  await p.evaluate(() => saveBm()); await p.waitForTimeout(1200);
  ok('保存すると bookmarks に入り、リンクの横が「🔖 BOOKMARK 済み」になる', await p.evaluate(() => window.__db.bookmarks.length === 3 && !!document.querySelector('#opmDrawer .opw-llist:not(.opw-ml-list) .opw-l .opw-bm-done')));
  // 見積なしの進行（レギュラー＝便ごとのチャットも取引全体で拾う）
  await p.evaluate(() => { document.querySelector('#opmModal [data-opm="close"]').click(); }); await p.waitForTimeout(300);
  await p.evaluate(() => { window.__db.ops_chat.push({ id: 'j1', target: 'j:J2:S1', kind: 'mail', body: 'CY 予約 https://cy.example.co.jp/reserve?id=9', created_by: 'cy@cy.jp', created_at: '2026-12-13T00:00:00Z', mail: { from: 'cy@cy.jp', name: 'CY 係' } }, { id: 'j2', target: 'j:J20', kind: 'mail', body: 'ちがう https://wrong.example.com/a', created_by: 'x@x.jp', created_at: '2026-12-13T00:00:00Z', mail: {} }); });
  await p.evaluate(() => window.__opsTest.openJobSteps('J2', 'S1')); await p.waitForTimeout(600);
  await click(p, isPh ? '#opmPhBar [data-opm="ws"]' : '#opmModal .opm-head-ws'); await p.waitForTimeout(800);
  L = await list();
  ok('レギュラーは便のチャットのリンクも拾い、id が似たほかの進行（J20）は拾わない', L.length === 1 && /cy\.example/.test(L[0]), L);
  ok('画面のエラーなし', !errs.length, errs);
  await ctx.close(); await b.close(); srv.close();
  console.log(fails ? '\n' + fails + ' 件失敗' : '\nすべて成功');
  process.exit(fails ? 1 : 0);
})();
