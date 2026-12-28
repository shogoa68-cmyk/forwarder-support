// 📦 進行管理：1 つの見積から複数の進行（分納）・料金固定のレギュラー・ルートの会社のブックマーク
//   node scripts/design-tests/ops-split-test.js   （CLASSIC=1 で現行／W=390 でスマホ幅）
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
    // Design 61：進行管理は開くと「📅 週」。この試験は一覧の表示で確かめる（その日のうちは覚える動きを使う）
    await ctx.addInitScript(() => { try { const t = new Date(); localStorage.setItem('opsView_v1', JSON.stringify({ d: t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'), v: 'list' })); } catch (e) {} });
    if (opts.noJobs) await ctx.addInitScript(() => { window.__noJobs = true; });
    if (opts.uniq) await ctx.addInitScript(() => { window.__uniq = true; });
    await ctx.addInitScript(() => { window.__opsUndoMs = 300; });
    await ctx.addInitScript(() => {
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
      Object.assign(db.quote_presets[0].data.fields, { 'qf-case-name': '機械部品', 'qf-core-ref': 'EXP2612001-00', z1DefaultSc: 'ヤマト運輸', 'z2-routes-data': JSON.stringify([{ carrier: 'ONE', pol: 'TOKYO', pod: 'BANGKOK', enabled: true }, { carrier: 'MSC', enabled: false, ng: true }]) });
      db.quote_presets[0].pol = 'TOKYO'; db.quote_presets[0].pod = 'BANGKOK';
      const cells = (nm, qty, un, ccy, bp) => { const c = []; c[4] = nm; c[5] = String(qty); c[6] = un; c[9] = ccy; c[11] = String(bp); return { _type: 'data', cells: c }; };
      db.quote_presets[1].data.rows = [cells('AIR FREIGHT', 100, 'KG', 'USD', 3.5), cells('THC', 1, 'AWB', 'JPY', 5000), cells('空の行', 1, '', 'JPY', 0)];
      db.bookmarks = [{ id: 'bm1', carrier: 'ONE', label: 'ONE トラッキング', url: 'https://example.com/one', function: 'tracking' }, { id: 'bm2', carrier: 'ONE', label: 'ONE スケジュール', url: 'https://example.com/one-s' }, { id: 'bm3', carrier: 'MSC', label: 'MSC', url: 'https://example.com/msc' }];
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
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert' && t === 'ops_jobs' && window.__uniq && [].concat(st.payload).some(o => o.preset_id && rows.some(r => r.preset_id === o.preset_id))) {
              return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "uq_ops_jobs_preset"' } }).then(res, rej);
            }
            if (st.op === 'insert') {
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, JSON.parse(JSON.stringify(o))));
              made.forEach(r => rows.push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (t === 'ops_jobs' && window.__noJobs) {
              return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation "public.ops_jobs" does not exist' } }).then(res, rej);
            } else if (st.op === 'delete') { data = rows.filter(r => st.filters.every(f => f(r))).map(r => ({ id: r.id })); db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)) && !(t === 'quote_presets' && isLocked(r)));   // 編集ロック中は RLS で 0 行
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              data = hit.map(r => JSON.parse(JSON.stringify(r)));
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
        storage: { from: () => ({ upload: async () => ({ error: null }), remove: async () => ({ error: null }), createSignedUrls: async () => ({ data: [], error: null }) }) },
      };
      window.supabase = { createClient: () => client };
    });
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


  const J = p => p.evaluate(() => JSON.parse(JSON.stringify(window.__db.ops_jobs || [])));
  const dom = (p, fn, a) => p.evaluate(fn, a);
  const clickSel = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); if (e) e.click(); return !!e; }, sel);
  const confirmOk = async (p, label) => { await p.waitForSelector('.confirm-dialog'); await p.evaluate(l => { const b = [...document.querySelectorAll('.confirm-dialog button')].find(x => x.textContent.trim() === l); b.click(); }, label); await p.waitForTimeout(700); };
  const goTab = async p => { await p.evaluate(() => document.querySelector('.cat-btn[aria-controls="tab-ops"]').click()); await p.waitForTimeout(600); };

  {
    const { ctx, p, errs } = await open();
    await goTab(p);
    // ---- 見積のチェックリストから「分納に分ける」 ----
    await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
    const ent = await dom(p, () => ({ split: !!document.querySelector('#opmModal [data-opm="split"]'), reg: !!document.querySelector('#opmModal [data-opm="regular"]') }));
    ok('見積のチェックリストに［分納に分ける］［レギュラーにする］', ent.split && ent.reg, ent);
    // 管理番号のコピー（チェックリストの見出しの下）
    await p.evaluate(() => { window.__copied = []; window.copyRefNumber = (r) => window.__copied.push(r); });
    ok('チェックリストの見出しの下に管理番号のコピー', await dom(p, () => (document.querySelector('#opmSub .ref-copy-mini') || {}).dataset?.ref === 'R-B1'));
    await clickSel(p, '#opmSub .ref-copy-mini'); await p.waitForTimeout(150);
    ok('押すと「R-B1」をコピーし、チェックリストは開いたまま', await dom(p, () => window.__copied.join() === 'R-B1' && !document.getElementById('opmModal').hidden));
    // ルートの会社のリンク（Design 63：［📇 案件の情報］タブ）
    await clickSel(p, '#opmTabs [data-v="info"]'); await p.waitForTimeout(500);
    const bm = await dom(p, () => { const s = document.querySelector('#opmModal .opm-bm'); return s ? { t: s.textContent.replace(/\s+/g, ' '), chips: [...s.querySelectorAll('.opm-bm-chip')].map(a => a.textContent + '|' + a.getAttribute('href')) } : null; });
    ok('見積のチェックリストに「ルートの会社のリンク」（出発地側 ヤマト運輸・幹線輸送 ONE）', bm && bm.t.includes('ヤマト運輸') && bm.t.includes('ONE'), bm);
    ok('ONE のブックマークがチップで出る（新しいタブのリンク）', bm && bm.chips.some(c => c.startsWith('ONE トラッキング|https://example.com/one')), bm);
    ok('ルートの会社のリンクは［情報］タブのワークスペースに 1 つだけ（同じものを 2 つ並べない）', await dom(p, () => { const v = [...document.querySelectorAll('#opmModal .opm-bm')].filter(e => e.getClientRects().length > 0); return v.length === 1 && !!v[0].closest('#opmDrawer .opw-sec'); }));
    ok('使用不可の航路（MSC）は出さない', bm && !bm.t.includes('MSC'), bm);
    ok('ブックマークの無い会社は「まだブックマークがありません」', bm && bm.t.includes('まだブックマークがありません'), bm);
    // 先に 1 つ作業を済ませておく（分納1 に引き継がれるか）
    await clickSel(p, '#opmTabs [data-v="work"]'); await p.waitForTimeout(300);
    await clickSel(p, '#opmModal .opm-chk'); await p.waitForTimeout(600);
    await dom(p, () => { window.__sm = []; window.opsMailSplitMove = (f, t, o) => { window.__sm.push([f, t, o && o.title]); return Promise.resolve({ ok: true }); }; });
    await clickSel(p, '#opmModal [data-opm="split"]');
    await confirmOk(p, '分納に分ける');
    let js = await J(p);
    {
      const sm = await dom(p, () => window.__sm), j1x = js.find(j => j.data && j.data.split === 1);
      ok('📦 分納にすると、見積のアドレスとチャットを分納1 へ移す（q:見積 → j:分納1）', j1x && sm.length === 1 && sm[0][0] === 'q:B1' && sm[0][1] === 'j:' + j1x.id && /分納1/.test(sm[0][2]), sm);
      const s1 = await dom(p, () => window.opsSplit1Of('B1'));
      ok('opsSplit1Of：分納にした見積の分納1 を返す', j1x && s1 && s1.id === j1x.id, s1);
      ok('opsSplit1Of：分納でない見積は null', (await dom(p, () => window.opsSplit1Of('B2'))) === null);
    }
    ok('分納1・分納2 の 2 件ができる（見積に紐づく）', js.length === 2 && js.every(j => j.preset_id === 'B1' && j.kind === 'spot'), js.map(j => [j.title, j.preset_id]));
    const j1 = js.find(j => j.data.split === 1), j2 = js.find(j => j.data.split === 2);
    ok('名前は「機械部品（分納1）」「（分納2）」', j1 && j1.title === '機械部品（分納1）' && j2 && j2.title === '機械部品（分納2）', js.map(j => j.title));
    ok('分納1 は済んだ作業と基幹 REF# を引き継ぐ', j1 && j1.data.st.s.filter(s => s.d).length === 1 && j1.data.coreId === 'EXP2612001-00', j1 && { d: j1.data.st.s.filter(s => s.d), c: j1.data.coreId });
    ok('分納2 はひな形から・REF# なし', j2 && !j2.data.st.s.some(s => s.d) && !j2.data.coreId && j2.data.st.s.length > 3, j2 && j2.data);
    ok('区間・輸出入・モードを写す', j2 && j2.data.route === 'TOKYO → BANGKOK' && j2.data.dir === 'export' && j2.data.mode === '海上（FCL）', j2 && j2.data);
    ok('申し送りに 1 行', await dom(p, () => window.__db.quote_comments.some(c => c.preset_id === 'B1' && /分納/.test(c.body))));
    await p.waitForTimeout(400);
    ok('作ったあと分納2 の画面が開く', await dom(p, () => !document.getElementById('ojModal').hidden && document.getElementById('ojTitle').textContent.includes('分納2')));
    const jm = await dom(p, () => { const b = document.getElementById('ojBody'); return { sibs: b.querySelectorAll('.oj-sib').length, add: !!b.querySelector('[data-oj="split"]'), bm: (b.querySelector('.opm-bm') || {}).textContent || '' }; });
    ok('進行の画面に兄弟の一覧（2 件）と［＋ 同じ見積から分納を追加］', jm.sibs === 2 && jm.add, jm);
    ok('進行の画面にもルートの会社のリンク（ONE）', jm.bm.includes('ONE トラッキング'), jm.bm);
    // 進行の画面から 3 つ目
    await clickSel(p, '#ojModal [data-oj="split"]'); await p.waitForTimeout(800);
    js = await J(p);
    ok('［＋ 同じ見積から分納を追加］で分納3（確認なし）', js.length === 3 && js.some(j => j.data.split === 3 && j.title === '機械部品（分納3）'), js.map(j => j.title));
    // 📦 分納の読み分け（2026-12）：分納1 に届いたメールの AI の結果を、分納ごとに入れる
    {
      const js3 = await J(p), a1 = js3.find(j => j.data.split === 1), a2 = js3.find(j => j.data.split === 2), a3 = js3.find(j => j.data.split === 3);
      const s2 = a2.data.st.s.find(x => !x.d && a1.data.st.s.some(y => y.l === x.l && !y.d)), lbl = s2 && s2.l, s1 = a1.data.st.s.find(x => x.l === lbl);
      const row = { id: 'fam-c1', target: 'j:' + a1.id, kind: 'mail', created_at: new Date().toISOString(), body: 'x', mail: { from: 'yamada@cust.jp', name: '山田', subject: '分納の件' },
        ai: { v: 1, sum: '分納2 の CY カット', fam: { self: 1, ns: [1, 2, 3] }, chg: [],
          dls: [{ k: 'cy_cut', g: -1, d: '2026-12-22', t: '', q: '分納2 は 12/22', sp: '2' }, { k: 'eta', g: -1, d: '2027-01-05', t: '', q: '全部 1/5', sp: 'all' }, { k: 'etd', g: -1, d: '2026-12-26', t: '', q: 'ETD 12/26', sp: '?' }],
          steps: s1 ? [{ id: s1.id, l: s1.l, a: 'done', q: '分納2 の分は済み', sp: '2' }] : [] } };
      await dom(p, r => { window.__db.ops_chat = [r]; }, row);
      const n = await dom(p, r => window.opsAiApplyNow(r), row); await p.waitForTimeout(600);
      const js4 = await J(p), b1 = js4.find(j => j.id === a1.id), b2 = js4.find(j => j.id === a2.id), b3 = js4.find(j => j.id === a3.id);
      const dlOf = (j, k) => ((j.data.st.dl || []).find(x => x.k === k) || {}).d || '';
      ok('📦 分納の読み分け：分納2 の話は分納2 だけ・全部の話は全部へ', n > 0 && dlOf(b2, 'cy_cut') === '2026-12-22' && dlOf(b1, 'cy_cut') !== '2026-12-22' && dlOf(b3, 'cy_cut') !== '2026-12-22' && [b1, b2, b3].every(j => dlOf(j, 'eta') === '2027-01-05'), { n, b1: dlOf(b1, 'cy_cut'), b2: dlOf(b2, 'cy_cut'), eta: [b1, b2, b3].map(j => dlOf(j, 'eta')) });
      ok('📦 分納の読み分け：作業は同じ名前の作業へ（分納2 の「' + lbl + '」が済み・分納1 は変えない）', !s1 || (b2.data.st.s.find(x => x.l === lbl) || {}).d === true && !(b1.data.st.s.find(x => x.id === s1.id) || {}).d, lbl);
      ok('📦 分納の読み分け：分からない ETD はどこにも入れない', [b1, b2, b3].every(j => dlOf(j, 'etd') !== '2026-12-26'));
      ok('📦 分納の読み分け：入れた印（mx）は入れた分納にだけ', (b2.data.st.mx || []).includes('fam-c1') && (b1.data.st.mx || []).includes('fam-c1') && (b3.data.st.mx || []).includes('fam-c1'));
      // あとから人が「分納3」と決める → 分納3 だけに入る
      await dom(p, () => { window.__db.ops_chat[0].mail.famSet = { d2: { to: '3', by: 'me@x.com', at: new Date().toISOString() } }; });
      await dom(p, () => window.opsAiApplyNow(window.__db.ops_chat[0])); await p.waitForTimeout(600);
      const js5 = await J(p), c1 = js5.find(j => j.id === a1.id), c3 = js5.find(j => j.id === a3.id);
      ok('📦 分納の読み分け：人が選んだ ? は、その分納にだけ入る', dlOf(c3, 'etd') === '2026-12-26' && dlOf(c1, 'etd') !== '2026-12-26' && (c3.data.st.mx || []).includes('fam-c1~d2'));
      // チャットの表示：札と［分納N に入れる］
      await dom(p, () => { window.__db.ops_chat[0].mail.famSet = {}; });
      await dom(p, id => window.opsMailOpen('j:' + id, '分納1'), a1.id); await p.waitForTimeout(1200);
      const ch = await dom(p, () => { const b = document.querySelector('#omcModal .omc-ai'); return b ? { t: b.textContent, pick: b.querySelectorAll('[data-omc="famset"]').length } : null; });
      ok('📦 チャット：分納の札（分納2・全部の分納・どの分納か分かりません）と［分納N に入れる］', ch && /📦 分納2/.test(ch.t) && /全部の分納/.test(ch.t) && /どの分納か分かりません/.test(ch.t) && ch.pick === 5, ch);
      if (process.env.SHOT) { await dom(p, () => { const s = document.createElement('style'); s.textContent = '.toast,#toast,.toast-wrap{display:none!important}'; document.head.appendChild(s); }); await p.screenshot({ path: process.env.SHOT }); }
      await dom(p, () => { const x = document.querySelector('#omcModal [data-omc="close"]'); x && x.click(); window.__db.ops_chat = []; }); await p.waitForTimeout(300);
    }
    ok('進行の画面にも見積の管理番号のコピー（見出しの下・紐付けの欄）', await dom(p, () => [...document.querySelectorAll('#ojModal .ref-copy-mini')].filter(b => b.dataset.ref === 'R-B1').length >= 1));
    await clickSel(p, '#ojModal [data-oj="close"]'); await p.waitForTimeout(300);
    // ---- 一覧：見積の見出しの下にまとまる ----
    await dom(p, () => window.opsGoTab()); await p.waitForTimeout(500);   // 案件の画面を閉じて一覧へ（Design 63）
    {
      const rc = await dom(p, () => { window.__copied = []; const row = [...document.querySelectorAll('#opsRoot .opt-row')].find(r => r.textContent.includes('輸入AIR案件')); const b = row && row.querySelector('.ref-copy-mini'); if (b) b.click(); return { has: !!b, ref: b && b.dataset.ref, grp: !!document.querySelector('#opsRoot .opt-grp .ref-copy-mini'), open: !document.getElementById('opmModal').hidden }; });
      ok('一覧の行・見積の見出しに管理番号のコピー（押しても行は開かない）', rc.has && rc.ref === 'R-B2' && rc.grp && !rc.open && (await dom(p, () => window.__copied.join())) === 'R-B2', rc);
    }
    const L = await dom(p, () => {
      const items = [...document.querySelectorAll('#opsRoot .opt-list > li')].map(li => ({ c: li.className, t: li.textContent.replace(/\s+/g, ' ') }));
      return items;
    });
    const gi = L.findIndex(x => x.c.includes('opt-grp'));
    ok('一覧に見積の見出し（分納 3件・進行中 3）', gi >= 0 && L[gi].t.includes('分納 3件') && L[gi].t.includes('進行中 3'), L[gi]);
    ok('見出しのすぐ下に分納 3 件（字下げ）', gi >= 0 && L.slice(gi + 1, gi + 4).every(x => x.c.includes('is-child')), L.slice(gi, gi + 4).map(x => x.c));
    ok('行に「📦 分納N/3」の札', L.filter(x => /分納[123]\/3/.test(x.t)).length === 3, L.map(x => x.t.slice(0, 60)));
    ok('見積そのものの行は出ない（輸出FCL案件の「見積から」の行なし）', !L.some(x => x.c.includes('opt-row') && !x.c.includes('is-child') && x.t.includes('機械部品') && !x.t.includes('分納')), L.map(x => x.t.slice(0, 50)));
    // 見出しの［＋ 分納］
    await clickSel(p, '#opsRoot .opt-grp [data-opt="split"]'); await p.waitForTimeout(900);
    js = await J(p);
    ok('見出しの［＋ 分納］で分納4', js.some(j => j.data.split === 4), js.map(j => j.title));
    await clickSel(p, '#ojModal [data-oj="close"]'); await p.waitForTimeout(300);
    // 見積のチェックリストは分納の一覧になる
    await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
    const ql = await dom(p, () => { const s = document.querySelector('#opmModal .opm-split'); return s ? { t: s.textContent, n: s.querySelectorAll('.opm-split-i').length, entry: s.classList.contains('is-entry') } : null; });
    ok('見積のチェックリストの上に「分納 4 件に分かれています」と一覧', ql && !ql.entry && ql.n === 4 && ql.t.includes('分納 4 件'), ql);
    await clickSel(p, '#opmModal .opm-split-i [data-opm="openjob"]'); await p.waitForTimeout(500);
    ok('一覧の［開く］でその分納の進行が開く', await dom(p, () => !document.getElementById('ojModal').hidden && document.getElementById('opmModal').hidden));
    await clickSel(p, '#ojModal [data-oj="close"]'); await p.waitForTimeout(300);
    // ［案件を開く］（新着・申し送り）：見積と進行があれば進行を優先（2026-12・ユーザー「見積と進行がある場合は進行を優先で開いて」）
    await p.evaluate(() => window.opsOpenTarget('q:B1')); await p.waitForTimeout(600);
    ok('案件を開く（分納のある見積）：見積ではなく分納1 の作業の進み具合', await dom(p, () => { const j1 = window.__db.ops_jobs.find(j => j.preset_id === 'B1' && j.data && j.data.split === 1); return !!j1 && window.opsTargetIsOpen('j:' + j1.id) && window.opsTargetGoesOps('q:B1'); }));
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    await p.evaluate(() => { const o = document.querySelector('#opmModal .opm-x'); if (o && !document.getElementById('opmModal').hidden) o.click(); }); await p.waitForTimeout(300);
    // ダッシュボードの札
    const card = await dom(p, () => { const d = document.createElement('div'); d.innerHTML = window.opsCardHtml(window.cloudGetAllRows().find(r => r.id === 'B1')); return d.textContent.replace(/\s+/g, ' '); });
    ok('見積カードの札は分納のまとめ（分納 4件・完了 0）', card.includes('分納 4件') && card.includes('完了 0'), card);
    // ---- 📦 分納 1・2 をまとめて「分納1+2」に（2026-12・ユーザーの選択「新しい進行を作る」）----
    {
      await dom(p, () => { window.__smg = []; window.opsMailSplitMerge = (f, t) => { window.__smg.push([f, t]); return Promise.resolve({ ok: true, moved: 3, box: true }); }; });
      let jb = await J(p);
      const s1 = jb.find(j => j.preset_id === 'B1' && j.data.split === 1), s2 = jb.find(j => j.preset_id === 'B1' && j.data.split === 2);
      // 手がかり・締め切りを入れておく（写るか）
      await dom(p, ([a, b2]) => { const db = window.__db.ops_jobs; const x = db.find(j => j.id === a), y = db.find(j => j.id === b2); x.data.cpKeys = { 1: { bk: 'BK111', ctn: 'TCLU1234567' } }; y.data.cpKeys = { 1: { bl: 'BL222', ctn: 'TCLU7654321 TCLU1234567' } }; x.data.coreId = 'EXP2612001-00'; }, [s1.id, s2.id]);
      await dom(p, () => window.opsReloadJobs()); await p.waitForTimeout(600);
      // Design 63：行の［⋯］は無くし、合わせ出荷は案件の画面の見出しの［⋯］
      const menu = await dom(p, id => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.querySelector('[data-opt="job"][data-id="' + encodeURIComponent(id) + '"]')); if (!r) return 'norow'; r.querySelector('[data-opt="job"]').click(); return 'ok'; }, s1.id); await p.waitForTimeout(500);
      await clickSel(p, '#opmModal [data-opm="headmore"]'); await p.waitForTimeout(200);
      ok('分納の案件の［⋯］に「📦 ほかの分納とまとめる（合わせ出荷）」', menu === 'ok' && await dom(p, () => !!document.querySelector('#opmHeadMenu [data-opm="splitmerge"]')), menu);
      await clickSel(p, '#opmHeadMenu [data-opm="splitmerge"]'); await p.waitForSelector('.confirm-dialog .osm-pick');
      const pk = await dom(p, ([a, b2]) => { const c = id => document.querySelector('.osm-ck[value="' + id + '"]'); const r0 = { n: document.querySelectorAll('.osm-ck').length, a: c(a).checked, b: c(b2).checked }; c(b2).click(); r0.title = document.querySelector('.osm-title').value; return r0; }, [s1.id, s2.id]);
      ok('まとめる窓：分納の一覧（押した分納だけ選んだ状態）・名前は「〜（分納5（1+2））」', pk.n === 4 && pk.a && !pk.b && /（分納5（1\+2））$/.test(pk.title), pk);
      if (process.env.PKSHOT) await p.locator('.confirm-dialog').screenshot({ path: process.env.PKSHOT });
      await confirmOk(p, 'まとめる'); await p.waitForTimeout(600);
      jb = await J(p);
      const nj = jb.find(j => j.data && j.data.splitLbl === '1+2'), o1 = jb.find(j => j.id === s1.id), o2 = jb.find(j => j.id === s2.id);
      ok('新しい進行「分納5（1+2）」（split 5・まとめた元を記録・見積に紐づく）', !!nj && nj.kind === 'spot' && nj.preset_id === 'B1' && nj.data.split === 5 && nj.data.mergedFrom.map(m => m.split).join() === '1,2' && /（分納5（1\+2））$/.test(nj.title), nj);
      ok('手がかり：番号は空いている所だけ・コンテナは足し合わせる・REF# も写す', !!nj && nj.data.cpKeys[1].bk === 'BK111' && nj.data.cpKeys[1].bl === 'BL222' && nj.data.cpKeys[1].ctn === 'TCLU1234567 TCLU7654321' && nj.data.coreId === 'EXP2612001-00', nj && nj.data.cpKeys);
      ok('チェックリストはひな形から（済みの記録は引き継がない）', !!nj && nj.data.st.s.length > 0 && nj.data.st.s.every(x => !x.d), nj && nj.data.st.s.filter(x => x.d).length);
      ok('まとめた分納 1・2 はしまう（archived・mergedInto）', o1.status === 'archived' && o2.status === 'archived' && o1.data.mergedInto === nj.id && o2.data.mergedInto === nj.id, [o1.status, o2.status]);
      const smg = await dom(p, () => window.__smg);
      ok('メール：分納 1・2 のチャットを新しい進行へ（op splitmerge）', smg.length === 1 && smg[0][0].join() === 'j:' + s1.id + ',j:' + s2.id && smg[0][1] === 'j:' + nj.id, smg);
      ok('まとめたら新しい進行の作業の進み具合が開く', await dom(p, () => !document.getElementById('opmModal').hidden && /分納5（1\+2）/.test(document.getElementById('opmModal').textContent)));
      if (process.env.SMSHOT) await p.screenshot({ path: process.env.SMSHOT });
      await clickSel(p, '#opmModal [data-opm="close"]'); await p.waitForTimeout(300);
      const rows = await dom(p, () => [...document.querySelectorAll('#opsRoot .opt-row')].map(x => x.textContent));
      ok('一覧：分納 1・2 は消え、札「📦 分納5（1+2）」の行', rows.some(t => /📦 分納5（1\+2）/.test(t)) && !rows.some(t => /分納1\/|分納2\//.test(t)), rows.map(t => t.slice(0, 50)));
      const m1 = await dom(p, () => window.opsSplit1Of('B1'));
      ok('見積のアドレスの行き先（opsSplit1Of）は、分納1 を含む「分納5（1+2）」', m1 && m1.id === nj.id, m1);
      // 前に「1+2」で作った進行（題も前の形）も札は「分納5（1+2）」・系譜の名前は（分納5（1+2））を外してまとめる
      const nm = await dom(p, () => [window.opsSplitNameOf && window.opsSplitNameOf({ data: { split: 3, splitLbl: '1+2' } }), window.opsSplitNameOf && window.opsSplitNameOf({ data: { split: 4 } })]);
      ok('分納の呼び名：まとめた進行は「分納3（1+2）」・ふつうは「分納4」', nm[0] === '分納3（1+2）' && nm[1] === '分納4', nm);
      // チャットの札の呼び名：まとめる前の「分納2」の話は、いま受け持つ進行の名前を添える（2026-12）
      const fn = await dom(p, (id) => [window.opsFamName('j:' + id, '2'), window.opsFamName('j:' + id, '5'), window.opsFamName('j:' + id, '9')], nj.id);
      ok('チャットの札：まとめる前の分納2 →「分納2→分納5（1+2）」・まとめた進行は「分納5（1+2）」', fn[0] === '分納2→分納5（1+2）' && fn[1] === '分納5（1+2）' && fn[2] === '分納9', fn);
    }
    // ---- レギュラー（料金固定） ----
    await p.evaluate(() => window.opsOpen('B2')); await p.waitForTimeout(400);
    await dom(p, () => { window.__sm = []; });
    await clickSel(p, '#opmModal [data-opm="regular"]');
    await confirmOk(p, 'レギュラーにする');
    js = await J(p);
    const rg = js.find(j => j.preset_id === 'B2');
    ok('レギュラーの進行ができる（見積に紐づく）', rg && rg.kind === 'regular', rg);
    ok('見積の売単価を料金の控えに写す（0 円の行は除く）', rg && rg.data.charges.length === 2 && rg.data.charges[0].name === 'AIR FREIGHT' && rg.data.charges[0].ccy === 'USD' && rg.data.charges[0].price === 3.5 && rg.data.charges[0].qty === 100, rg && rg.data.charges);
    {   // 🔁 レギュラーにしたら、見積のアドレスとチャットもレギュラーの進行へ（2026-12・ユーザーの選択 A）
      const sm = await dom(p, () => window.__sm);
      ok('🔁 レギュラーにすると、見積のアドレスとチャットをレギュラーの進行へ移す（q:B2 → j:レギュラー）', rg && sm.length === 1 && sm[0][0] === 'q:B2' && sm[0][1] === 'j:' + rg.id, sm);
      const m = await dom(p, () => window.opsSplit1Of('B2'));
      ok('opsSplit1Of：レギュラーの見積はレギュラーの進行（kind regular）', rg && m && m.id === rg.id && m.kind === 'regular', m);
      const s1 = await dom(p, () => window.opsSplit1Of('B1'));
      ok('opsSplit1Of：分納の見積は kind split', s1 && s1.kind === 'split', s1);
    }
    ok('レギュラーの見積では［＋ 分納］を出さない', await dom(p, () => !document.querySelector('#ojBody [data-oj="split"]')));
    ok('ページのエラーなし', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- 保存先の SQL（ops-jobs-split.sql）が未実行：2 件目で断られて案内 ----
  {
    const { ctx, p, errs } = await open({ uniq: true });
    await goTab(p);
    await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(400);
    await clickSel(p, '#opmModal [data-opm="split"]');
    await confirmOk(p, '分納に分ける');
    const js = await J(p);
    const toast = await dom(p, () => [...document.querySelectorAll('.toast, .qt-toast, [class*="toast"]')].map(t => t.textContent).join(' '));
    ok('（SQL 未実行）分納1 だけ作られ、案内が出る', js.length === 1 && /ops-jobs-split\.sql/.test(toast), { n: js.length, toast });
    ok('（SQL 未実行）ページのエラーなし', errs.length === 0, errs);
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? 'FAIL=' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
