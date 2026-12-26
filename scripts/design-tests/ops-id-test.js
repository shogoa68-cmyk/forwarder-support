// 🆔 進行管理：基幹 ID（＝サイバーポートの取引番号）で見積・進行・サイバーポートをつなぐ（ops-progress.js）
//   ID の保存・重複の拒否・往復の 2 つの欄・サイバーポートで確認→追いかけの登録・取引番号での自動チェック・一覧の検索、を確かめる。
//   node scripts/design-tests/ops-id-test.js   （CLASSIC=1 で現行／W=390 でスマホ幅）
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
    if (opts.nowatch) await ctx.addInitScript(() => { window.__nowatch = 1; });
    await ctx.addInitScript(role => { window.__role = role || 'admin'; }, opts.role || 'admin');
    if (process.env.CLASSIC) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: false, doc: false })); } catch (e) {} });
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
        quote_comments: [], quote_preset_links: [], master_requests: [], master_votes: [{ field: 'sv', value: 'OCEAN NETWORK EXPRESS', voter_email: 'me@x.com' }], synonym_groups: [], master_details: [{ field: 'sv', value: 'OCEAN NETWORK EXPRESS', details: { svTypes: ['FCL CARRIER'] }, updated_by: 'me@x.com', updated_at: '2026-11-01T00:00:00Z' }], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      Object.assign(db.quote_presets[0].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });

      const V = (k, val) => ({ k, scope: 's', label: 'l', val, cat: 'date' });
      const ex = (id, name, f, extra2) => { const r = mk(id, '14', '受注', '', Object.assign({ name }, extra2 || {})); Object.assign(r.data.fields, f); db.quote_presets.push(r); };
      ex('B5', '輸入FCL案件', { 'cond-direction': 'import', 'cond-mode': '海上（FCL）' });
      ex('B6', '往復案件', { 'cond-direction': 'export_import', 'cond-mode': '海上（FCL）' });
      ex('B7', 'スポットの見積', { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      ex('B8', '編集中の輸出', { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' }, { locked_by: 'tanaka@x.com', locked_at: new Date().toISOString() });
      db.cp_watch_targets = [
        { preset_id: 'B1', source: 'case', direction: 'export', trace: true, snapshot: [V('v:A|1:pol:etd', '2026-11-20 10:00'), V('v:A|1:pol:atd', '2026-11-20 14:05'), V('v:A|1:pod:ata', null)] },
        { preset_id: 'B5', source: 'case', direction: 'import', trace: true, snapshot: [V('v:B|2:pol:atd', '2026-11-01 09:00'), V('v:B|2:pod:ata', '2026-11-10 06:30'), V('c:AAAU1234567:retAct', '2026-11-15 10:00'), V('c:BBBU7654321:retAct', null)] },
        { preset_id: 'B6', source: 'case', direction: 'import', trace: true, snapshot: [V('v:C|3:pol:atd', '2026-11-02 09:00'), V('v:C|3:pod:ata', '2026-11-12 08:00'), V('v:C|3:tr0pod:ata', '2026-11-13 08:00')] },
        { preset_id: 'B7', source: 'case', direction: 'export', trace: true, snapshot: [V('v:D|4:pol:atd', '2026-11-18 20:00')] },
        { preset_id: 'B8', source: 'case', direction: 'export', trace: true, snapshot: [V('v:E|5:pol:atd', '2026-11-18 20:00')] },
        { preset_id: 'T1', source: 'trade', direction: 'export', trace: true, snapshot: [V('v:F|6:pol:atd', '2026-11-18 20:00')] },
      ];
      db.ops_jobs = [{ id: 'J1', kind: 'spot', title: 'スポット輸出', customer: 'Y社', status: 'active', preset_id: 'B7', updated_at: '2026-11-15T00:00:00Z', data: { dir: 'export', mode: '海上（FCL）', charges: [], ships: [] } }];
      ex('B9', 'ID輸出案件', { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      db.ops_jobs.push({ id: 'J2', kind: 'spot', title: 'ID付きスポット', customer: 'Z社', status: 'active', preset_id: null, updated_at: '2026-11-16T00:00:00Z', data: { dir: 'export', mode: '海上（FCL）', coreId: 'EXP2611100-00', cpKeys: { 1: { bk: 'USEDBK0001' } }, charges: [], ships: [] } });
      db.cp_watch_targets.push({ preset_id: 'TJ2', source: 'trade', trade_no: 'EXP2611100-00', direction: 'export', trace: true, state: 'active', snapshot: [V('v:G|7:pol:atd', '2026-11-19 09:15')] });
      if (window.__nowatch) { delete db.cp_watch_targets; }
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
            if (t === 'cp_watch_targets' && !db[t]) return Promise.resolve({ data: null, error: { code: 'PGRST205', message: 'Could not find the table cp_watch_targets' } }).then(res, rej);
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert') {
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, JSON.parse(JSON.stringify(o))));
              made.forEach(r => rows.push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (st.op === 'delete') { db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)) && !(t === 'quote_presets' && isLocked(r)));   // 編集ロック中は RLS で 0 行
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              data = t === 'ops_jobs' ? hit.map(r => JSON.parse(JSON.stringify(r))) : hit.map(r => ({ id: r.id }));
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
        from: qb, rpc: name => Promise.resolve({ data: name === 'get_my_role' ? window.__role : (name === 'quote_acquire_lock' ? 'OK' : null), error: null }), channel: () => ch, removeChannel() {},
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

  const chip = (p, nm) => p.evaluate(nm => {
    const c = [...document.querySelectorAll('#qpdListWrap .cloud-card')].find(c => c.querySelector('.cloud-card-links') && c.querySelector('.cloud-card-links').dataset.lid === nm);
    const e = c && c.querySelector('.ops-chip'); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null;
  }, nm);
  const ops = (p, id) => p.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); const v = r && r.data.fields['qf-ops']; return v ? JSON.parse(v) : null; }, id);
  const steps = p => p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-step')].map(li => ({ l: li.querySelector('.opm-step-l') ? li.querySelector('.opm-step-l').textContent : '', d: li.classList.contains('is-done'), next: li.classList.contains('is-next'), by: (li.querySelector('.opm-done-by') || {}).textContent || '' })));
  const click = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);



  const { ctx, p, errs } = await open();
  await p.evaluate(() => {   // サイバーポートの問い合わせを差し替える
    window.__cpCalls = [];
    window.CyberPort = Object.assign({}, window.CyberPort, {
      tradesSearch: async q => { window.__cpCalls.push(['search', q]); return { data: q.keyword === 'EXP2611303-00' ? [{ tradeNo: 'EXP_2026111602062021', tradeName: 'EXP2611303-00', tradeType: 'Export', tradeStatus: 'Ongoing', blNo: '' }] : [] }; },
      get: async path => { window.__cpCalls.push(['get', path]); return { data: [{ container: { containerNo: 'MSCU1234567' } }] }; },
    });
  });
  await p.evaluate(() => window.opsAutoSync()); await p.waitForTimeout(1200);
  // ---- スポットの進行：基幹 ID（取引番号）の追跡で自動チェック ----
  const j2 = await p.evaluate(() => window.__db.ops_jobs.find(j => j.id === 'J2').data.st);
  const j2d = j2 && j2.s.find(x => /本船出港/.test(x.l));
  ok('見積とつながらないスポットの進行も、基幹 ID の追跡で自動チェック', !!j2d && j2d.d && /09:15/.test(j2d.src), j2d);
  // ---- 見積の案件：ID を入れる（Design 63：番号の欄は［📇 案件の情報］タブ）----
  const setId = (sel, v) => p.evaluate(([sel, v]) => { const i = document.querySelector(sel); i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, v]);
  // 形のチェック・向きのチェック
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(400); await p.evaluate(() => { const t = document.querySelector('#opmTabs [data-v="info"]'); if (t) t.click(); }); await p.waitForTimeout(200);
  await setId('#opmModal .oid-in[data-oid-n="1"]', 'EXP26113'); await p.waitForTimeout(500);
  await setId('#opmModal .oid-in[data-oid-n="1"]', 'EXP2613303-00'); await p.waitForTimeout(500);
  await setId('#opmModal .oid-in[data-oid-n="1"]', 'IMP2611303-05'); await p.waitForTimeout(500);
  const f1 = await p.evaluate(() => window.__db.quote_presets.find(r => r.id === 'B1').data.fields['qf-core-ref'] || '');
  ok('形が違う番号（桁が足りない・13 月）と、向きの違う番号（輸出の案件に IMP）は保存しない', f1 === '', f1);
  // REF# がまだ無くても、手がかり（ブッキング番号など）と SI の欄は出て、保存できる（2026-12）
  const nr = await p.evaluate(() => { const b = document.querySelector('#opmModal .oid-keys[data-oid-n="1"]'); return b ? { noref: b.classList.contains('is-noref'), t: b.textContent, k: b.querySelectorAll('.oid-k').length, sd: !!document.querySelector('#opmModal [data-oid="sdread"][data-n="1"]') } : null; });
  ok('REF# が空でも手がかりの欄（5 つ）と［SI を AI で読む］が出る・「REF# が未定でも入れられます」', !!nr && nr.noref && nr.k === 5 && nr.sd && /未定でも/.test(nr.t), nr);
  await setId('#opmModal .oid-k[data-k="bk"]', 'nrbk 001'); await p.waitForTimeout(700);
  const nk = await p.evaluate(() => { const r = window.__db.quote_presets.find(r => r.id === 'B1'); return { keys: JSON.parse(r.data.fields['qf-cp-keys'] || '{}'), ref: r.data.fields['qf-core-ref'] || '', v: (document.querySelector('#opmModal .oid-k[data-k="bk"]') || {}).value }; });
  ok('REF# が空のまま手がかりを保存できる（REF# は空のまま）', nk.keys['1'] && nk.keys['1'].bk === 'NRBK001' && nk.ref === '' && nk.v === 'NRBK001', nk);
  if (process.env.NRSHOT) { await p.evaluate(() => { const d = document.querySelector('#opmModal details.opm-more'); if (d) d.open = true; document.querySelectorAll('.toast,[class*=toast]').forEach(t => { t.style.display = 'none'; }); document.querySelector('#opmModal .oid-sec').scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(300); await p.screenshot({ path: process.env.NRSHOT }); }
  await click(p, '#opmModal [data-opm="close"]'); await p.waitForTimeout(200);
  await p.evaluate(() => window.opsOpen('B9')); await p.waitForTimeout(500); await p.evaluate(() => { const t = document.querySelector('#opmTabs [data-v="info"]'); if (t) t.click(); }); await p.waitForTimeout(200);
  const sec = await p.evaluate(() => { const s = document.querySelector('#opmModal .oid-sec'); return s ? { n: s.querySelectorAll('.oid-in').length, t: s.textContent } : null; });
  ok('チェックリストに「🆔 基幹 ID・サイバーポート」の欄（片道は 1 つ）', !!sec && sec.n === 1, sec);
  await setId('#opmModal .oid-in[data-oid-n="1"]', ' exp2611303ー00 '); await p.waitForTimeout(800);
  const f9 = await p.evaluate(() => window.__db.quote_presets.find(r => r.id === 'B9').data.fields['qf-core-ref']);
  ok('ID は空白を除き、大文字・半角のハイフンにそろえて保存（qf-core-ref）', f9 === 'EXP2611303-00', f9);
  const auto9 = await p.evaluate(() => ({ calls: window.__cpCalls.filter(c => c[0] === 'search' && c[1].keyword === 'EXP2611303-00').length, pane: (document.querySelector('#opmModal .oid-pane') || {}).textContent || '' }));
  ok('入れた直後に、サイバーポートで取引を自動で照合して確認の欄を開く', auto9.calls >= 1 && /EXP_2026111602062021/.test(auto9.pane), auto9);
  const st9 = await p.evaluate(() => (document.querySelector('#opmModal .oid-st') || {}).textContent || '');
  ok('まだ追いかけていない ID には「サイバーポート未登録」', /未登録/.test(st9), st9);
  // 入力の型：枝番の「-」を自動で入れる・案内
  const mk = await p.evaluate(() => {
    const i = document.querySelector('#opmModal .oid-in[data-oid-n="1"]'); const typ = v => { i.value = v; i.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' })); return i.value; };
    const r = { a: typ('exp2612345'), b: typ('EXP261234500'), c: typ('EXP2612345-007'), hint: (document.querySelector('#opmModal .oid-fmt') || {}).textContent || '' };
    r.d = typ('EXP2613'); r.hint2 = (document.querySelector('#opmModal .oid-fmt') || {}).textContent || '';
    i.value = 'EXP2611303-00'; i.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' })); return r; });
  ok('入力の型：7 桁目のあとに「-」を自動で入れ、枝番は 2 桁まで・大文字にそろえる', mk.a === 'EXP2612345-' && mk.b === 'EXP2612345-00' && mk.c === 'EXP2612345-00' && /形は合って/.test(mk.hint), mk);
  ok('入力の型：月が 13 などのときは案内で知らせる', /月（01〜12）/.test(mk.hint2), mk.hint2);
  // 重複
  await click(p, '#opmModal [data-opm="close"]'); await p.waitForTimeout(200);
  await p.evaluate(() => window.opsOpen('B5')); await p.waitForTimeout(400); await p.evaluate(() => { const t = document.querySelector('#opmTabs [data-v="info"]'); if (t) t.click(); }); await p.waitForTimeout(200);
  await setId('#opmModal .oid-in[data-oid-n="1"]', 'EXP2611303-00'); await p.waitForTimeout(600);
  const f5 = await p.evaluate(() => window.__db.quote_presets.find(r => r.id === 'B5').data.fields['qf-core-ref'] || '');
  ok('ほかの案件と同じ ID は保存しない', f5 === '', f5);
  await click(p, '#opmModal [data-opm="close"]'); await p.waitForTimeout(200);
  // 往復は 2 つ
  await p.evaluate(() => window.opsOpen('B6')); await p.waitForTimeout(400); await p.evaluate(() => { const t = document.querySelector('#opmTabs [data-v="info"]'); if (t) t.click(); }); await p.waitForTimeout(200);
  const legs = await p.evaluate(() => [...document.querySelectorAll('#opmModal .oid-l')].map(x => x.textContent));
  ok('往復の案件は往路（輸出）・復路（輸入）の 2 つの欄', legs.length === 2 && /往路輸出/.test(legs[0]) && /復路輸入/.test(legs[1]), legs);
  await setId('#opmModal .oid-in[data-oid-n="2"]', 'IMP2611411-01'); await p.waitForTimeout(600);
  const f6 = await p.evaluate(() => window.__db.quote_presets.find(r => r.id === 'B6').data.fields);
  ok('復路の ID は qf-core-ref2 に保存', f6['qf-core-ref2'] === 'IMP2611411-01' && !f6['qf-core-ref'], f6['qf-core-ref2']);
  await click(p, '#opmModal [data-opm="close"]'); await p.waitForTimeout(200);
  // ---- サイバーポートで確認 → 追いかける ----
  await p.evaluate(() => window.opsOpen('B9')); await p.waitForTimeout(400); await p.evaluate(() => { const t = document.querySelector('#opmTabs [data-v="info"]'); if (t) t.click(); }); await p.waitForTimeout(200);
  // 手がかりはアプリに保存する（自分で入れたブッキング番号）
  await setId('#opmModal .oid-k[data-k="bk"]', ' ngosj0416 2965 '); await p.waitForTimeout(700);
  const ck = await p.evaluate(() => JSON.parse(window.__db.quote_presets.find(r => r.id === 'B9').data.fields['qf-cp-keys'] || '{}'));
  ok('手がかり（ブッキング番号）はアプリの案件に保存（qf-cp-keys・空白を除き大文字）', ck['1'] && ck['1'].bk === 'NGOSJ04162965', ck);
  await setId('#opmModal .oid-k[data-k="ctn"]', 'ABC123'); await p.waitForTimeout(500);
  const ck2 = await p.evaluate(() => JSON.parse(window.__db.quote_presets.find(r => r.id === 'B9').data.fields['qf-cp-keys'] || '{}'));
  ok('形の違うコンテナ番号は保存しない', !ck2['1'].ctn, ck2);
  await p.evaluate(() => window.opsOpen('B9')); await p.waitForTimeout(300); await p.evaluate(() => { const t = document.querySelector('#opmTabs [data-v="info"]'); if (t) t.click(); }); await p.waitForTimeout(200);
  await click(p, '#opmModal [data-oid="check"]'); await p.waitForTimeout(800);
  const bkv = await p.evaluate(() => (document.querySelector('#opmModal .oid-pane [data-k="bk"]') || {}).value);
  ok('確認の欄にはアプリに保存したブッキング番号が入る', bkv === 'NGOSJ04162965', bkv);
  const pane = await p.evaluate(() => { const x = document.querySelector('#opmModal .oid-pane'); return x ? { t: x.textContent, dir: (x.querySelector('[data-k="dir"]') || {}).value, ctn: (x.querySelector('[data-k="ctn"]') || {}).value } : null; });
  ok('基幹 ID は取引名で照合して見つかり、取引番号・向き（輸出）・コンテナ番号が入る', !!pane && /EXP_2026111602062021/.test(pane.t) && pane.dir === 'export' && pane.ctn === 'MSCU1234567', pane);
  // ---- 📄 取引の帳票（読み取りだけ）----
  ok('確認の欄に［帳票を調べる］', await p.evaluate(() => !!document.querySelector('#opmModal .oid-rep [data-oid="reports"]')));
  await p.evaluate(() => {
    const g0 = window.CyberPort.get;
    window.CyberPort.get = async (path, q) => {
      if (/Reports\/GetCreatable/.test(path)) { window.__cpCalls.push(['get', path]); return { data: [{ reportCode: 'BKR', reportName: 'ブッキング依頼書', apiPath: '/API/v2/Reports/BookingRequests', unit: 'Bl' }, { reportCode: 'PL', reportName: 'パッキングリスト', apiPath: '/API/v2/Reports/PackingLists', unit: 'Ul' }, { reportCode: 'SI', reportName: '船積依頼書', apiPath: '/API/v2/Reports/ShippingInstructions', unit: 'Bl' }] }; }
      if (/Reports\/GetList/.test(path)) { window.__cpCalls.push(['get', path]); return { data: [{ inReport: { reportId: 'R1', reportNo: 1, reportType: { reportCode: 'BKR', reportName: 'ブッキング依頼書', apiPath: '/API/v2/Reports/BookingRequests' } }, applyType: 'NEW', isEditing: true, updated: { at: '2026-12-08T10:00:00' } }] }; }
      return g0(path, q);
    };
  });
  await click(p, '#opmModal .oid-rep [data-oid="reports"]'); await p.waitForTimeout(700);
  const rep = await p.evaluate(() => { const x = document.querySelector('#opmModal .oid-rep'); return x ? { t: x.textContent, lis: [...x.querySelectorAll('li')].map(l => l.textContent), paths: window.__cpCalls.filter(c => /Reports/.test(c[1] || '')).map(c => c[1]) } : null; });
  ok('帳票：作れる種類とすでにある帳票を読む（組織 ID は画面から付けない）', !!rep && rep.paths.includes('/API/v2/Trades/Reports/GetCreatable/EXP_2026111602062021') && rep.paths.includes('/API/v2/Trades/Reports/GetList/EXP_2026111602062021'), rep && rep.paths);
  ok('帳票：すでにある帳票（名前・初回・編集中）', !!rep && /ブッキング依頼書/.test(rep.lis[0]) && /初回/.test(rep.lis[0]) && /編集中/.test(rep.lis[0]), rep && rep.lis);
  ok('帳票：番号を書ける帳票が先に並び、書ける項目の札が付く', !!rep && /ブッキング依頼書/.test(rep.lis[1]) && /船積依頼書/.test(rep.lis[2]) && /パッキングリスト/.test(rep.lis[3]) && /コンテナ番号/.test(rep.lis[2]) && !/本船/.test(rep.lis[3]), rep && rep.lis);
  // ---- 📝 帳票の提出で番号を書き込む（管理者だけ）----
  const role0 = await p.evaluate(() => window._myRole);
  await p.evaluate(() => { window._myRole = 'member'; });
  await click(p, '#opmModal .oid-rep [data-oid="reports"]'); await p.waitForTimeout(500);
  ok('書き込み：メンバーには［番号を書き込む］を出さない', await p.evaluate(() => !document.querySelector('#opmModal [data-oid="repw"]')));
  await p.evaluate(() => {
    window._myRole = 'admin'; window.__rk = []; window.__ucf = null;
    window.CyberPort.reportKeys = async (o) => { window.__rk.push(o); return o.dry ? { ok: true, dry: true, existing: null, changed: ['本船名：X', 'ブッキング番号：NGOSJ04162965'] } : { ok: true, reportId: 'NEWR', created: true, changed: ['本船名：X', 'ブッキング番号：NGOSJ04162965'], logged: true }; };
    window.__uc0 = window.uiConfirm; window.uiConfirm = async (o) => { window.__ucf = o; return true; };
  });
  await click(p, '#opmModal .oid-rep [data-oid="reports"]'); await p.waitForTimeout(500);
  const rw = await p.evaluate(() => { const x = document.querySelector('#opmModal .oid-repw'); return x ? { t: x.textContent, opts: [...x.querySelectorAll('.oid-repw-type option')].map(o => o.value) } : null; });
  ok('書き込み：管理者には［番号を書き込む］と、書き込める帳票（SI・ブッキング依頼書）', !!rw && rw.opts.join() === 'si,bkr' && /NGOSJ04162965/.test(rw.t), rw);
  await click(p, '#opmModal [data-oid="repw"]'); await p.waitForTimeout(700);
  const rk = await p.evaluate(() => ({ calls: window.__rk, cf: window.__ucf && window.__ucf.lines, done: (document.querySelector('#opmModal .oid-repw .oid-ok') || {}).textContent || '' }));
  ok('書き込み：先に確認だけ（dry）→ 確認の画面に変わる項目 → 本番の書き込み', rk.calls.length === 2 && rk.calls[0].dry === true && !rk.calls[1].dry && rk.calls[1].tradeNo === 'EXP_2026111602062021' && rk.calls[1].bookingNo === 'NGOSJ04162965' && rk.cf.some(l => /ブッキング番号/.test(l)), rk);
  ok('書き込み：終わったら「提出しました」', /提出しました/.test(rk.done), rk.done);
  // ---- 📄 AI で読んだ SI の中身も一緒に書き込む（船積依頼書だけ）----
  ok('書き込み：AI で読んだ SI が無いときは「SI の内容も」の欄を出さない', await p.evaluate(() => !document.querySelector('#opmModal .oid-repw-si')));
  await p.evaluate(() => {
    const si = { shipper: { name: 'ACME TRADING CO., LTD.', address: '1-1 MINATO TOKYO' }, consignee: { name: 'XYZ INC.', address: '' }, notify: { name: '', address: '' },
      vessel: 'ONE HARMONY', voyage: '012E', pol: 'TOKYO', pod: 'LOS ANGELES', goods: [{ marks: 'N/M', desc: 'MACHINE PARTS', pkgs: 10, pkgType: 'CT', kg: 1000, cbm: 2.5 }], containers: [{ no: 'MSCU1234566', seal: 'S1', size: '40HC' }] };
    const f = JSON.stringify({ 1: { si, at: '2026-12-14T01:00:00Z', by: 'x' } });
    window.__db.quote_presets.find(r => r.id === 'B9').data.fields['qf-ship-docs'] = f;
    if (typeof window.cloudGetAllRows === 'function') { const r = window.cloudGetAllRows().find(x => x.id === 'B9'); if (r) r.data.fields['qf-ship-docs'] = f; }
    window.__rk = []; window.__ucf = null; window.__uc1 = window.uiConfirm; window.uiConfirm = async (o) => { window.__ucf = o; return true; };
    window._myRole = 'admin';
  });
  await click(p, '#opmModal .oid-rep [data-oid="reports"]'); await p.waitForTimeout(500);
  const sib = await p.evaluate(() => { const x = document.querySelector('#opmModal .oid-repw-si'); const b = document.querySelector('#opmModal [data-oid="repw"]'); return x ? { t: x.textContent, on: x.querySelector('input').checked, btn: b && b.textContent } : null; });
  ok('書き込み：AI で読んだ SI があれば「SI の内容も書き込む」（最初からチェック・貨物とコンテナの数）', !!sib && sib.on && /貨物の行 1/.test(sib.t) && /コンテナ 1/.test(sib.t) && /SI の内容/.test(sib.btn), sib);
  await click(p, '#opmModal [data-oid="repw"]'); await p.waitForTimeout(700);
  const rs = await p.evaluate(() => ({ calls: window.__rk, title: window.__ucf && window.__ucf.title }));
  ok('書き込み：SI の中身（si）を dry と本番の両方に付けて送り、確認の題も SI 用', rs.calls.length === 2 && rs.calls.every(c => c.si && c.si.shipper.name === 'ACME TRADING CO., LTD.' && c.si.containers[0].no === 'MSCU1234566') && /SI/.test(rs.title || ''), rs);
  await p.evaluate(() => { window.__rk = []; const c = document.querySelector('#opmModal .oid-repw-sick'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.waitForTimeout(300);
  const sib2 = await p.evaluate(() => { const x = document.querySelector('#opmModal .oid-repw-sick'); const b = document.querySelector('#opmModal [data-oid="repw"]'); return { on: x && x.checked, btn: b && b.textContent }; });
  ok('書き込み：チェックを外すとボタンは「番号を書き込む」に戻る', sib2.on === false && !/SI の内容/.test(sib2.btn || ''), sib2);
  await click(p, '#opmModal [data-oid="repw"]'); await p.waitForTimeout(700);
  const rs2 = await p.evaluate(() => window.__rk);
  ok('書き込み：チェックを外すと si は送らない', rs2.length >= 1 && rs2.every(c => !c.si), rs2);
  await p.evaluate(() => { const s = document.querySelector('#opmModal .oid-repw-type'); s.value = 'bkr'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.waitForTimeout(300);
  ok('書き込み：ブッキング依頼書を選ぶと「SI の内容」の欄は消える', await p.evaluate(() => !document.querySelector('#opmModal .oid-repw-si') && document.querySelector('#opmModal .oid-repw-type').value === 'bkr'));
  await p.evaluate(() => { window.uiConfirm = window.__uc1; });
  await p.evaluate((r) => { window._myRole = r; window.uiConfirm = window.__uc0; }, role0);
  await click(p, '#opmModal [data-oid="watch"]'); await p.waitForTimeout(900);
  const w = await p.evaluate(() => window.__db.cp_watch_targets.find(t => t.trade_no === 'EXP_2026111602062021'));
  ok('追いかけの名簿に取引として入る（source=trade・本当の取引番号・名前は基幹 ID・コンテナ）', !!w && w.source === 'trade' && w.title === 'EXP2611303-00' && w.direction === 'export' && w.container_nos[0] === 'MSCU1234567' && w.trace === true, w);
  ok('名簿にもアプリのブッキング番号が入る', !!w && w.booking_no === 'NGOSJ04162965', w && w.booking_no);
  await setId('#opmModal .oid-k[data-k="bk"]', 'NGOSJ04169999'); await p.waitForTimeout(800);
  const w2 = await p.evaluate(() => window.__db.cp_watch_targets.find(t => t.trade_no === 'EXP_2026111602062021'));
  ok('追いかけ中に手がかりを直すと、名簿の手がかりもそろう', !!w2 && w2.booking_no === 'NGOSJ04169999', w2 && w2.booking_no);
  const st9b = await p.evaluate(() => (document.querySelector('#opmModal .oid-st') || {}).textContent || '');
  ok('登録後は「🛰 追跡中」', /追跡中/.test(st9b), st9b);
  await p.evaluate(() => document.querySelector('#opmTabs [data-v="work"]').click()); await p.waitForTimeout(200);
  ok('「サイバーポートで追跡中」の案内が出る', await p.evaluate(() => !!document.querySelector('#opmModal .opm-auto')));
  await p.evaluate(() => document.querySelector('#opmTabs [data-v="info"]').click()); await p.waitForTimeout(200);
  // ---- 🔎 船会社のトラッキング・本船の動静への近道 ----
  const trk = await p.evaluate(() => { const x = document.querySelector('#opmModal .oid-trk'); return x ? { t: x.textContent, a: [...x.querySelectorAll('a')].map(a => ({ h: a.href, t: a.textContent, c: a.getAttribute('data-cg-copy'), tg: a.target })) } : null; });
  ok('コンテナ番号の頭文字（MSCU）から船会社を推測し、近道を出す', !!trk && /MSC/.test(trk.t) && /頭文字から推測/.test(trk.t), trk && trk.t);
  ok('貨物の追跡：ブッキング・コンテナごとのリンク（MSC は番号をコピー）', !!trk && trk.a.some(a => /NGOSJ04169999/.test(a.t) && /msc\.com/.test(a.h) && a.c === 'NGOSJ04169999') && trk.a.some(a => /MSCU1234567/.test(a.t)), trk && trk.a);
  ok('本船の動静：船会社の本船スケジュール・VSS・東洋信号へのリンク（新しいタブ）', !!trk && trk.a.some(a => /本船スケジュール/.test(a.t)) && trk.a.some(a => /vessel-schedule-service\.com\/msc/.test(a.h)) && trk.a.some(a => /toyoshingo/.test(a.h)) && trk.a.every(a => a.tg === '_blank'), trk && trk.a.map(a => a.t));
  await setId('#opmModal .oid-k[data-k="vs"]', ' one  harmony 012e '); await p.waitForTimeout(600);
  await p.evaluate(() => { const s = document.querySelector('#opmModal .oid-k[data-k="cr"]'); s.value = 'ONE'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(700);
  const ck3 = await p.evaluate(() => JSON.parse(window.__db.quote_presets.find(r => r.id === 'B9').data.fields['qf-cp-keys'] || '{}'));
  ok('本船名・船会社も手がかりとして保存（本船名は大文字・空白をそろえる）', ck3['1'] && ck3['1'].vs === 'ONE HARMONY 012E' && ck3['1'].cr === 'ONE' && ck3['1'].bk === 'NGOSJ04169999', ck3);
  const trk2 = await p.evaluate(() => { const x = document.querySelector('#opmModal .oid-trk'); return x ? { t: x.textContent, a: [...x.querySelectorAll('a')].map(a => ({ h: a.href, t: a.textContent, c: a.getAttribute('data-cg-copy') })) } : null; });
  ok('入力した船会社（ONE）が推測より優先され、番号を URL で渡す', !!trk2 && /入力した船会社/.test(trk2.t) && trk2.a.some(a => /one-line\.com/.test(a.h) && /NGOSJ04169999/.test(a.h) && !a.c), trk2 && trk2.a);
  ok('本船スケジュールのリンクは、開くときに本船名をコピー', !!trk2 && trk2.a.some(a => /本船スケジュール/.test(a.t) && a.c === 'ONE HARMONY 012E'), trk2 && trk2.a);
  // ---- 船会社はマスター（サブコンのキャリア種別）から引用・自由入力・未登録は登録／申請 ----
  const crOpts = await p.evaluate(() => [...document.querySelectorAll('#oidCrList option')].map(o => o.value));
  ok('船会社の欄の候補はマスター（サブコン・キャリア種別）から', crOpts.includes('OCEAN NETWORK EXPRESS') && await p.evaluate(() => document.querySelector('#opmModal .oid-k[data-k="cr"]').getAttribute('list') === 'oidCrList'), crOpts);
  await setId('#opmModal .oid-k[data-k="cr"]', 'OCEAN NETWORK EXPRESS'); await p.waitForTimeout(700);
  const t3 = await p.evaluate(() => { const x = document.querySelector('#opmModal .oid-trk'); return { a: [...x.querySelectorAll('a')].map(a => a.href), mark: (document.querySelector('#opmModal .oid-cr-mark') || {}).textContent || '' }; });
  ok('マスターの正式名（OCEAN NETWORK EXPRESS）でも ONE のトラッキングにつながる・未登録の印は出ない', t3.a.some(h => /one-line\.com/.test(h)) && !t3.mark, t3);
  await setId('#opmModal .oid-k[data-k="cr"]', 'kaiun line'); await p.waitForTimeout(700);
  const t4 = await p.evaluate(() => ({ mark: (document.querySelector('#opmModal .oid-cr-mark') || {}).textContent || '', bm: !!document.querySelector('#opmModal [data-oid="crbm"]'), t: document.querySelector('#opmModal .oid-trk').textContent }));
  ok('マスターに無い名前も自由に入力できる（保存・大文字はそのまま）', (await p.evaluate(() => JSON.parse(window.__db.quote_presets.find(r => r.id === 'B9').data.fields['qf-cp-keys'])['1'].cr)) === 'kaiun line');
  ok('未登録の船会社は「⚠ マスターに未登録」＋［☆ マスターに登録］（管理者）', /マスターに未登録/.test(t4.mark) && /マスターに登録/.test(t4.mark), t4.mark);
  ok('トラッキングの URL が無い船会社は、リンク集のボタンと案内', t4.bm && /アプリにまだ登録がありません/.test(t4.t), t4);
  await click(p, '#opmModal [data-oid="crreg"]'); await p.waitForTimeout(900);
  const reg = await p.evaluate(() => ({ v: window.__db.master_votes.some(v => v.field === 'sv' && v.value === 'kaiun line'), d: (window.__db.master_details.find(d => d.field === 'sv' && d.value === 'kaiun line') || {}).details, mark: (document.querySelector('#opmModal .oid-cr-mark') || {}).textContent || '' }));
  ok('管理者は即マスター登録（サブコン・FCL CARRIER の種別つき）・印が消える', reg.v && reg.d && reg.d.svTypes && reg.d.svTypes.includes('FCL CARRIER') && !reg.mark, reg);
  await click(p, '#opmModal [data-opm="close"]'); await p.waitForTimeout(200);
  // 自動確認の結果が入ったら、取引番号で結び付けてチェック
  await p.evaluate(() => { window.__db.cp_watch_targets.find(t => t.trade_no === 'EXP_2026111602062021').snapshot = [{ k: 'v:H|8:pol:atd', val: '2026-11-20 07:40', cat: 'date' }]; });
  await p.evaluate(() => window.opsAutoSync()); await p.waitForTimeout(1200);
  const o9 = await ops(p, 'B9'), d9 = o9 && o9.s.find(x => /本船出港/.test(x.l));
  ok('取引名（基幹 ID）で結び付けた追跡の実績で、案件の「本船出港」に自動チェック', !!d9 && d9.d && /07:40/.test(d9.src), d9);
  // 見つからない番号
  await p.evaluate(() => window.opsOpen('B5')); await p.waitForTimeout(400); await p.evaluate(() => { const t = document.querySelector('#opmTabs [data-v="info"]'); if (t) t.click(); }); await p.waitForTimeout(200);
  await setId('#opmModal .oid-in[data-oid-n="1"]', 'IMP2611999-00'); await p.waitForTimeout(700);
  await click(p, '#opmModal [data-oid="check"]'); await p.waitForTimeout(600);
  const err = await p.evaluate(() => (document.querySelector('#opmModal .oid-pane.is-err') || {}).textContent || '');
  ok('見つからない番号は案内を出す', /見つかりませんでした/.test(err), err);
  // ---- 見つからない番号は、管理者がサイバーポートに取引を作れる（書き込み）----
  ok('（管理者）見つからないときは［🛰 サイバーポートに取引を作る］', await p.evaluate(() => !!document.querySelector('#opmModal .oid-pane [data-oid="cpcreate"]')));
  await p.evaluate(() => {
    window.__confirms = []; window.uiConfirm = async o => { window.__confirms.push(o); return true; };
    window.CyberPort.tradeCreate = async o => { window.__cpCalls.push(['create', o]); return { ok: true, tradeNo: 'IMP_20261207000009', data: { tradeNo: 'IMP_20261207000009' } }; };
  });
  await click(p, '#opmModal [data-oid="cpcreate"]'); await p.waitForTimeout(800);
  const cr = await p.evaluate(() => ({ calls: window.__cpCalls.filter(c => c[0] === 'create'), conf: window.__confirms[0], pane: (document.querySelector('#opmModal .oid-pane') || {}).textContent || '', watch: !!document.querySelector('#opmModal .oid-pane [data-oid="watch"]') }));
  ok('取引を作る前に確認（取引名・種別・消せないこと）', !!cr.conf && cr.conf.lines.join().includes('IMP2611999-00') && /輸入/.test(cr.conf.lines.join()) && /消せません/.test(cr.conf.irreversible || ''), cr.conf);
  ok('取引名＝基幹 REF#・種別＝輸入（Import）で作る', cr.calls.length === 1 && cr.calls[0][1].tradeName === 'IMP2611999-00' && cr.calls[0][1].tradeType === 'Import', cr.calls);
  ok('作ったあとは取引番号を出し、そのまま［この取引を追いかける］へ', /IMP_20261207000009/.test(cr.pane) && cr.watch, cr.pane);
  // 同じ取引があった（409）→ 照合し直す
  await setId('#opmModal .oid-in[data-oid-n="1"]', 'IMP2611888-00'); await p.waitForTimeout(700);
  await p.evaluate(() => { window.CyberPort.tradeCreate = async () => { const e = new Error('ある'); e.code = 'exists'; e.tradeNo = 'IMP_X'; throw e; }; });
  await click(p, '#opmModal [data-oid="cpcreate"]'); await p.waitForTimeout(800);
  const again = await p.evaluate(() => window.__cpCalls.filter(c => c[0] === 'search' && c[1].keyword === 'IMP2611888-00').length);
  ok('同じ取引がすでにあると言われたら、照合し直す', again >= 2, again);
  // 確認でやめたら作らない
  await p.evaluate(() => { window.uiConfirm = async () => false; window.__made = 0; window.CyberPort.tradeCreate = async () => { window.__made++; return {}; }; });
  await click(p, '#opmModal [data-oid="cpcreate"]'); await p.waitForTimeout(400);
  ok('確認で「やめる」なら取引を作らない', await p.evaluate(() => window.__made === 0));
  await click(p, '#opmModal [data-opm="close"]'); await p.waitForTimeout(200);
  // ---- 進行の画面の ID 欄 ----
  await p.evaluate(() => window.opsOpenJob('J2')); await p.waitForTimeout(500);
  const jsec = await p.evaluate(() => { const s = document.querySelector('#ojModal .oid-sec'); return s ? { v: s.querySelector('.oid-in').value, st: (s.querySelector('.oid-st') || {}).textContent } : null; });
  ok('進行の画面にも ID の欄（EXP2611100-00・追跡中）', !!jsec && jsec.v === 'EXP2611100-00' && /追跡中/.test(jsec.st), jsec);
  await p.evaluate(() => { const b = document.querySelector('#ojModal [data-oj="close"]'); b && b.click(); });
  // ---- 一覧の検索 ----
  await p.evaluate(() => window.opsGoTab('all')); await p.waitForTimeout(800);
  await p.evaluate(() => { const i = document.getElementById('optQ'); i.value = 'exp2611303ー00'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(300);
  const rows = await p.evaluate(() => [...document.querySelectorAll('#opsRoot .opt-row')].map(r => r.textContent.replace(/\s+/g, ' ')));
  ok('進行管理の一覧は基幹 ID で探せる・REF# の札が出る', rows.length === 1 && /ID輸出案件/.test(rows[0]) && /REF# EXP2611303-00/.test(rows[0]), rows);
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();
  {
    const r = await open({ nowatch: true });
    await r.p.evaluate(() => window.opsAutoSync()); await r.p.waitForTimeout(600);
    await r.p.evaluate(() => window.opsOpen('B9')); await r.p.waitForTimeout(500); await r.p.evaluate(() => { const t = document.querySelector('#opmTabs [data-v="info"]'); if (t) t.click(); }); await r.p.waitForTimeout(200);
    const t = await r.p.evaluate(() => (document.querySelector('#opmModal .oid-sec') || {}).textContent || '');
    ok('名簿の表が無いときは案内を出す（壊れない）', /cp-watch\.sql/.test(t), t.slice(0, 120));
    ok('（表なし）ページのエラーなし', r.errs.length === 0, r.errs);
    await r.ctx.close();
  }
  // ---- メンバー（承認制）は申請になる ----
  {
    const r = await open({ role: 'member' });
    await r.p.evaluate(() => window.opsOpen('B1')); await r.p.waitForTimeout(400); await r.p.evaluate(() => { const t = document.querySelector('#opmTabs [data-v="info"]'); if (t) t.click(); }); await r.p.waitForTimeout(200);
    await r.p.evaluate(() => { const i = document.querySelector('#opmModal .oid-in'); i.value = 'EXP2611399-00'; i.dispatchEvent(new Event('change', { bubbles: true })); }); await r.p.waitForTimeout(700);
    await r.p.evaluate(() => { const i = document.querySelector('#opmModal .oid-k[data-k="cr"]'); i.value = 'NEW LINE'; i.dispatchEvent(new Event('change', { bubbles: true })); }); await r.p.waitForTimeout(700);
    const mk = await r.p.evaluate(() => (document.querySelector('#opmModal .oid-cr-mark') || {}).textContent || '');
    ok('（メンバー）未登録の船会社は［📨 マスター登録を申請］', /マスター登録を申請/.test(mk), mk);
    await r.p.evaluate(() => document.querySelector('#opmModal [data-oid="crreg"]').click()); await r.p.waitForTimeout(900);
    const rq = await r.p.evaluate(() => ({ req: window.__db.master_requests.find(x => x.field === 'sv' && x.value === 'NEW LINE'), vote: window.__db.master_votes.some(v => v.value === 'NEW LINE'), mark: (document.querySelector('#opmModal .oid-cr-mark') || {}).textContent || '' }));
    ok('（メンバー）申請が出る（直接は登録しない）・「申請中」の印', !!rq.req && rq.req.status === 'pending' && !rq.vote && /申請中/.test(rq.mark), rq);
    await r.p.evaluate(() => { window.CyberPort = Object.assign({}, window.CyberPort, { tradesSearch: async () => ({ data: [] }), tradeCreate: async () => { window.__made = 1; return {}; } }); });
    await r.p.evaluate(() => document.querySelector('#opmModal [data-oid="check"]').click()); await r.p.waitForTimeout(700);
    const mp = await r.p.evaluate(() => ({ btn: !!document.querySelector('#opmModal [data-oid="cpcreate"]'), t: (document.querySelector('#opmModal .oid-pane') || {}).textContent || '' }));
    ok('（メンバー）取引を作るボタンは出ず、管理者に頼む案内', !mp.btn && /管理者だけ/.test(mp.t), mp);
    ok('（メンバー）ページのエラーなし', r.errs.length === 0, r.errs);
    await r.ctx.close();
  }
  // ---- 🆔 メールから基幹 REF# を読む（2026-12・空なら自動で入れる・🤖 の印） ----
  {
    const r = await open();
    const P = r.p, F = (id, k) => P.evaluate(([id, k]) => window.__db.quote_presets.find(x => x.id === id).data.fields[k] || '', [id, k]);
    ok('REF# の形だけを拾う（件名・本文・全角も・引用より後は読まない）', JSON.stringify(await P.evaluate(() => window.opsRefsInMail('Re: 【ＥＸＰ２６１２１０１－００】ご案内', 'REF:IMP2612104-01 と EXP2612345-0 と XEXP2612200-001\n> EXP2612999-00'))) === JSON.stringify(['EXP2612101-00', 'IMP2612104-01']),
      await P.evaluate(() => window.opsRefsInMail('Re: 【ＥＸＰ２６１２１０１－００】ご案内', 'REF:IMP2612104-01 と EXP2612345-0 と XEXP2612200-001\n> EXP2612999-00')));
    await P.evaluate(() => {
      const at = new Date().toISOString(), sent = (id, target, subject, body) => ({ id, target, kind: 'sent', body, mail: { subject, from: 'me@x.com', name: '自分' }, created_at: at });
      window.__db.ops_chat = [
        sent('S1', 'q:B1', 'Re: 【EXP2612101-00】ブッキングのご案内', 'いつもお世話になっております。'),
        sent('S2', 'q:B5', 'EXP2612102-00 のご案内', ''),
        sent('S3', 'q:B6', '往復のご案内', '往路 EXP2612103-00 / 復路 IMP2612104-01'),
        { id: 'M1', target: 'q:B2', kind: 'mail', body: '', mail: { subject: 'IMP2612105-00', from: 'who@free.example', name: '誰か', known: false, auth: { ok: false } }, created_at: at },
        sent('S4', 'q:B9', '件名', 'EXP2611100-00'),
        sent('S5', 'q:B7', 'ありがとうございます', 'ありがとうございます\n> EXP2612106-00'),
        sent('S6', 'q:B3', 'EXP2612107-00', ''),
      ];
    });
    const n = await P.evaluate(() => window.opsRefSync());
    ok('メールから：REF# が空の案件に、件名の番号を入れる（qf-core-ref・🤖 の根拠つき）', (await F('B1', 'qf-core-ref')) === 'EXP2612101-00' && JSON.parse(await F('B1', 'qf-core-ref-ai'))['1'].mid === 'S1', await F('B1', 'qf-core-ref-ai'));
    ok('メールから：往復は向きで往路（EXP）・復路（IMP）に分ける', (await F('B6', 'qf-core-ref')) === 'EXP2612103-00' && (await F('B6', 'qf-core-ref2')) === 'IMP2612104-01');
    ok('メールから：向きの違う番号（輸入の案件に EXP）は入れない', (await F('B5', 'qf-core-ref')) === '');
    ok('メールから：だれか分からない差出人のメールからは入れない', (await F('B2', 'qf-core-ref')) === '');
    ok('メールから：ほかの進行で使っている番号は入れない', (await F('B9', 'qf-core-ref')) === '');
    ok('メールから：引用の部分（> …）の番号は読まない', (await F('B7', 'qf-core-ref')) === '');
    ok('メールから：受注でない見積には入れない', (await F('B3', 'qf-core-ref')) === '');
    ok('メールから：入れた数を返す（3 か所）', n === 3, n);
    await P.evaluate(() => window.opsOpen('B1')); await P.waitForTimeout(500); await P.evaluate(() => { const t = document.querySelector('#opmTabs [data-v="info"]'); if (t) t.click(); }); await P.waitForTimeout(200);
    ok('［情報］タブに 🤖・番号の欄の見出しに「🤖 メールから読んだ REF#・確認待ち」（Design 63）', await P.evaluate(() => !!document.querySelector('#opmTabs [data-v="info"] .opm-tab-ai')) && /メールから読んだ REF#/.test(await P.evaluate(() => (document.querySelector('#opmModal .opm-ibox-ids > h4') || {}).textContent || '')));
    await P.evaluate(() => { const d = document.querySelector('#opmModal details.opm-more'); if (d && !d.open) d.querySelector('summary').click(); }); await P.waitForTimeout(300);
    const ai = await P.evaluate(() => (document.querySelector('#opmModal .oid-ai') || {}).textContent || '');
    ok('チェックリストの基幹 ID の欄に「🤖 チャットから送ったメール（自分）から読みました」［✓ 確かめた］［元に戻す］', /🤖 チャットから送ったメール（自分）から読みました/.test(ai) && /確かめた/.test(ai) && /元に戻す/.test(ai), ai);
    if (process.env.REFAISHOT) { await P.evaluate(() => { const h = [...document.querySelectorAll('b,h2,h3,strong')].find(e => /予定の編集/.test(e.textContent)); let n = h; while (n && n.parentElement && n.parentElement.id !== 'opmModal' && getComputedStyle(n).position !== 'fixed' && getComputedStyle(n).position !== 'absolute') n = n.parentElement; if (n) n.style.display = 'none'; }); await P.setViewportSize({ width: 1800, height: 1000 }); await P.waitForTimeout(300); await P.evaluate(() => document.querySelector('#opmModal details.opm-more').scrollIntoView({ block: 'start' })); await P.waitForTimeout(200); await P.locator('#opmModal details.opm-more').screenshot({ path: process.env.REFAISHOT }).catch(e => console.log('写真なし', e.message.split('\n')[0])); }
    await P.evaluate(() => document.querySelector('#opmModal [data-oid="aiundo"]').click()); await P.waitForTimeout(700);
    ok('［元に戻す］で空に戻し、その番号は「入れない番号」に', (await F('B1', 'qf-core-ref')) === '' && JSON.parse(await F('B1', 'qf-core-ref-ai')).rej.includes('EXP2612101-00'), await F('B1', 'qf-core-ref-ai'));
    await P.evaluate(() => window.opsRefSync()); await P.waitForTimeout(300);
    ok('元に戻した番号は、同じメールからもう入れない', (await F('B1', 'qf-core-ref')) === '');
    await P.evaluate(() => { window.__db.ops_chat.push({ id: 'S7', target: 'q:B1', kind: 'sent', body: 'EXP2612108-00', mail: { subject: '訂正', from: 'me@x.com', name: '自分' }, created_at: new Date().toISOString() }); });
    await P.evaluate(() => window.opsRefSync()); await P.waitForTimeout(500);
    ok('別の番号のメールが来れば、それは入れる', (await F('B1', 'qf-core-ref')) === 'EXP2612108-00');
    await P.evaluate(() => { const i = document.querySelector('#opmModal .oid-in'); i.value = 'EXP2612109-00'; i.dispatchEvent(new Event('change', { bubbles: true })); }); await P.waitForTimeout(900);
    ok('人が番号を直すと 🤖 の印は外れる', (await F('B1', 'qf-core-ref')) === 'EXP2612109-00' && !JSON.parse(await F('B1', 'qf-core-ref-ai') || '{}')['1'] && !(await P.$('#opmModal .oid-ai')), await F('B1', 'qf-core-ref-ai'));
    await P.evaluate(() => window.opsRefSync()); await P.waitForTimeout(300);
    ok('人の番号は上書きしない', (await F('B1', 'qf-core-ref')) === 'EXP2612109-00');
    ok('（メールから REF#）ページのエラーなし', r.errs.length === 0, r.errs);
    await r.ctx.close();
  }
  // ---- 🔢 メールから手がかり（B/L・ブッキング・コンテナ・本船・船会社）を読む（2026-12・空なら自動・🤖 の印） ----
  {
    const r = await open();
    const P = r.p, K = (id) => P.evaluate(id => { const f = window.__db.quote_presets.find(x => x.id === id).data.fields; return { k: JSON.parse(f['qf-cp-keys'] || '{}'), ai: JSON.parse(f['qf-cp-keys-ai'] || '{}') }; }, id);
    const cs = await P.evaluate(() => window.opsCtnsInMail('コンテナ CSQU3054383', 'MSKU 123456-5 と TGHU7654321（チェック数字が違う）\n> ONEU0001111'));
    ok('コンテナ番号：形とチェック数字で拾う（空白・- も・引用は読まない）', JSON.stringify(cs) === JSON.stringify(['CSQU3054383', 'MSKU1234565']), cs);
    await P.evaluate(() => {
      const at = new Date().toISOString();
      const mail = (id, target, keys, body, extra) => ({ id, target, kind: 'mail', body: body || '', mail: Object.assign({ subject: 'ブッキング確定のご案内', from: 'tanaka@carrier.example', name: '船会社 田中', known: true }, extra || {}), ai: keys ? { v: 1, sum: '', dls: [], steps: [], keys } : null, created_at: at });
      window.__db.ops_chat = [
        mail('K1', 'q:B1', { g: -1, bk: 'BKA0012345', bl: 'ONEYTYOA12345', vs: 'ONE HARMONY 012E', cr: 'Ocean Network Express', ctn: ['CSQU3054383'] }, 'コンテナ MSKU1234565 も追加です'),
        mail('K2', 'q:B6', { g: -1, bk: 'BKX0000001' }),
        mail('K3', 'q:B6', { g: 1, bk: 'BKB0000002' }),
        mail('K4', 'q:B5', { g: -1, bl: 'BLA1111111' }), mail('K5', 'q:B5', { g: -1, bl: 'BLB2222222' }),
        mail('K6', 'q:B9', { g: -1, bk: 'USEDBK0001', cr: 'UNKNOWN LINE', vs: 'EVER GIVEN 001W' }),
        mail('K7', 'q:B7', { g: -1, bk: 'BKC0000003' }, '', { known: false, auth: { ok: false } }),
      ];
    });
    const n = await P.evaluate(() => window.opsKeysSync());
    const b1 = await K('B1');
    ok('手がかり：空の欄に AI の番号・本船・船会社（マスターの名前）・コンテナ（本文の分も）を入れる', b1.k['1'].bk === 'BKA0012345' && b1.k['1'].bl === 'ONEYTYOA12345' && b1.k['1'].vs === 'ONE HARMONY 012E' && b1.k['1'].cr === 'OCEAN NETWORK EXPRESS' && b1.k['1'].ctn === 'CSQU3054383 MSKU1234565', b1.k);
    ok('手がかり：欄ごとに 🤖 の印と根拠（どのメール）', ['bk', 'bl', 'vs', 'cr', 'ctn'].every(f => b1.ai['1'][f] && b1.ai['1'][f].mid === 'K1'), b1.ai);
    const b6 = await K('B6');
    ok('手がかり：往復は向きの分かるメールだけ（復路＝2）', !(b6.k['1'] && b6.k['1'].bk) && b6.k['2'] && b6.k['2'].bk === 'BKB0000002', b6.k);
    ok('手がかり：同じ欄に違う候補が 2 つなら入れない', !((await K('B5')).k['1']), (await K('B5')).k);
    const b9 = await K('B9');
    ok('手がかり：ほかの案件で使っている番号・マスターに無い船会社は入れない（本船は入れる）', b9.k['1'] && !b9.k['1'].bk && !b9.k['1'].cr && b9.k['1'].vs === 'EVER GIVEN 001W', b9.k);
    ok('手がかり：だれか分からない差出人のメールからは入れない', !((await K('B7')).k['1']));
    ok('手がかり：入れた数（B1 5・B6 1・B9 1）', n === 7, n);
    await P.evaluate(() => window.opsOpen('B1')); await P.waitForTimeout(500); await P.evaluate(() => { const t = document.querySelector('#opmTabs [data-v="info"]'); if (t) t.click(); }); await P.waitForTimeout(200);
    ok('番号の欄の見出しに「🤖 メールから読んだ手がかり・確認待ち」', /メールから読んだ手がかり/.test(await P.evaluate(() => (document.querySelector('#opmModal .opm-ibox-ids > h4') || {}).textContent || '')));
    await P.evaluate(() => { const d = document.querySelector('#opmModal details.opm-more'); if (d && !d.open) d.querySelector('summary').click(); }); await P.waitForTimeout(300);
    const ui = await P.evaluate(() => ({ line: (document.querySelector('#opmModal .oid-kai-line') || {}).textContent || '', bots: document.querySelectorAll('#opmModal .oid-keys .oid-kai').length }));
    ok('手がかりの欄：見出しに 🤖（5 つ）と「メール（船会社 田中）から読んで入れました［✓ 確かめた］［元に戻す］」', ui.bots === 5 && /メール（船会社 田中）から読んで入れました/.test(ui.line) && /確かめた/.test(ui.line) && /元に戻す/.test(ui.line), ui);
    if (process.env.KEYSHOT) { await P.evaluate(() => { const h = [...document.querySelectorAll('b,h2,h3,strong')].find(e => /予定の編集/.test(e.textContent)); let n = h; while (n && n.parentElement && n.parentElement.id !== 'opmModal' && getComputedStyle(n).position !== 'fixed' && getComputedStyle(n).position !== 'absolute') n = n.parentElement; if (n) n.style.display = 'none'; }); await P.setViewportSize({ width: 1800, height: 1100 }); await P.waitForTimeout(300); await P.evaluate(() => document.querySelector('#opmModal .oid-keys').scrollIntoView({ block: 'center' })); await P.waitForTimeout(200); await P.locator('#opmModal .oid-keys').first().screenshot({ path: process.env.KEYSHOT }).catch(e => console.log('写真なし', e.message.split('\n')[0])); }
    // 人が 1 つの欄を直す → その欄の印だけ外れる
    await P.evaluate(() => { const i = document.querySelector('#opmModal .oid-k[data-k="bk"]'); i.value = 'BKHUMAN0001'; i.dispatchEvent(new Event('change', { bubbles: true })); }); await P.waitForTimeout(800);
    let x = await K('B1');
    ok('人が欄を直すと、その欄の 🤖 だけ外れる', x.k['1'].bk === 'BKHUMAN0001' && !x.ai['1'].bk && x.ai['1'].bl, x.ai);
    // コンテナ：🤖 で入れたままの欄には、新しいメールの番号を足す
    await P.evaluate(() => { window.__db.ops_chat.push({ id: 'K8', target: 'q:B1', kind: 'sent', body: '追加のコンテナ TGHU7654320 です', mail: { subject: '追加', from: 'me@x.com', name: '自分' }, created_at: new Date().toISOString() }); });
    await P.evaluate(() => window.opsKeysSync()); await P.waitForTimeout(400);
    x = await K('B1');
    ok('コンテナ：🤖 で入れたままの欄には新しい番号を足す（10 本まで）', x.k['1'].ctn === 'CSQU3054383 MSKU1234565 TGHU7654320' && x.ai['1'].ctn.v === x.k['1'].ctn, x);
    ok('人の値（ブッキング番号）は上書きしない', x.k['1'].bk === 'BKHUMAN0001');
    await P.evaluate(() => document.querySelector('#opmModal [data-oid="kaiundo"]').click()); await P.waitForTimeout(800);
    x = await K('B1');
    ok('［元に戻す］で 🤖 の欄を空に戻し、その値は「入れない値」に（人の値は残る）', x.k['1'].bk === 'BKHUMAN0001' && !x.k['1'].bl && !x.k['1'].ctn && !x.k['1'].vs && !x.ai['1'] && x.ai.rej.bl.includes('ONEYTYOA12345') && x.ai.rej.ctn.includes('MSKU1234565'), x);
    await P.evaluate(() => window.opsKeysSync()); await P.waitForTimeout(400);
    x = await K('B1');
    ok('元に戻した値は、同じメールからもう入れない', !x.k['1'].bl && !x.k['1'].ctn && !x.k['1'].vs, x.k);
    await P.evaluate(() => { const d = window.__db.quote_presets.find(q => q.id === 'B9'); window.opsOpen('B9'); }); await P.waitForTimeout(500); await P.evaluate(() => { const t = document.querySelector('#opmTabs [data-v="info"]'); if (t) t.click(); }); await P.waitForTimeout(200);
    await P.evaluate(() => { const d = document.querySelector('#opmModal details.opm-more'); if (d && !d.open) d.querySelector('summary').click(); }); await P.waitForTimeout(300);
    await P.evaluate(() => document.querySelector('#opmModal [data-oid="kaiok"]').click()); await P.waitForTimeout(700);
    x = await K('B9');
    ok('［✓ 確かめた］で印だけ外す（値は残る）', x.k['1'].vs === 'EVER GIVEN 001W' && !x.ai['1'], x);
    ok('見積の画面の隠し項目に印の欄がある（保存しても消えない）', await P.evaluate(() => !!document.getElementById('qf-cp-keys-ai') && !!document.getElementById('qf-core-ref-ai') && !!document.getElementById('qf-cp-sub')));
    ok('（メールから手がかり）ページのエラーなし', r.errs.length === 0, r.errs);
    await r.ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? 'FAIL=' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
