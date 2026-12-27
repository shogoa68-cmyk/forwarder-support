// 🌱 進行管理：スポットからレギュラーに育てる（便1に引き継ぎ）・便ごとの基幹 REF#（2026-12）
//   node scripts/design-tests/ops-grow-test.js   （W=390 でスマホ幅・SHOT=写真のパス）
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
      // B1：見積で 1 回目の出荷を進めていた（作業 2 つ済み・ETD の締め切りあり）
      const nid = () => 's' + Math.random().toString(36).slice(2, 8);
      const st1 = { v: 1, tpl: 'exp-fcl', s: [{ id: nid(), l: 'ブッキング', d: true, at: '2026-11-20T00:00:00Z', by: 'tanaka@x.com', due: '' }, { id: nid(), l: 'SI（船積指示）の送付', d: true, at: '2026-11-22T00:00:00Z', by: 'tanaka@x.com', due: '' }, { id: nid(), l: '請求書の発行', d: false, at: '', by: '', due: '' }], dl: [{ id: nid(), k: 'etd', d: '2026-11-28' }] };
      db.quote_presets[0].data.fields['qf-ops'] = JSON.stringify(st1);
      // ⚡ スポット（見積なし）S1・B2 に紐づくスポット S2
      const stS = { v: 1, tpl: 'gen', s: [{ id: nid(), l: '手配', d: true, at: '2026-12-01T00:00:00Z', by: 'me@x.com', due: '' }, { id: nid(), l: '請求', d: false, at: '', by: '', due: '' }], dl: [{ id: nid(), k: 'etd', d: '2026-12-05' }] };
      db.ops_jobs = [
        { id: 'S1', kind: 'spot', status: 'active', title: '部品のスポット', customer: 'Y社', preset_id: null, created_by: 'me@x.com', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-02T00:00:00Z',
          data: { dir: 'export', mode: '海上（FCL）', route: 'TOKYO → BUSAN', note: '', charges: [{ id: 'c1', name: 'OCEAN FREIGHT', qty: 1, unit: "20'GP", ccy: 'USD', price: 300 }], ships: [], st: stS, coreId: 'EXP2612777-00', coreRefAi: { 1: { v: 'EXP2612777-00', mid: 'm0', how: 'mail', from: 'Y社', subj: 'Re: EXP2612777-00' } }, cpKeys: { 1: { bl: 'BL123' } } } },
        { id: 'S2', kind: 'spot', status: 'active', title: '輸入AIR案件', customer: 'X社', preset_id: 'B2', created_by: 'me@x.com', created_at: '2026-12-03T00:00:00Z', updated_at: '2026-12-03T00:00:00Z',
          data: { dir: 'import', mode: '航空（AIR）', route: '', note: '', charges: [], ships: [], st: JSON.parse(JSON.stringify(stS)), coreId: 'IMP2612888-00' } },
      ];
      db.ops_chat = []; db.ops_change_log = [];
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
  const confirmOk = async (p, label) => { await p.waitForSelector('.confirm-dialog'); await p.evaluate(l => { const b = [...document.querySelectorAll('.confirm-dialog button')].find(x => x.textContent.trim().includes(l)); b.click(); }, label); await p.waitForTimeout(800); };
  const confirmText = p => p.evaluate(() => (document.querySelector('.confirm-dialog') || {}).textContent || '');
  const goTab = async p => { await p.evaluate(() => document.querySelector('.cat-btn[aria-controls="tab-ops"]').click()); await p.waitForTimeout(700); };
  const toasts = p => p.evaluate(() => [...document.querySelectorAll('.toast, .qt-toast, [class*="toast"]')].map(t => t.textContent).join(' '));
  const setShipRef = async (p, sel, v) => { await p.evaluate(([sel, v]) => { const i = document.querySelector(sel); i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, v]); await p.waitForTimeout(600); };

  {
    const { ctx, p, errs } = await open();
    await goTab(p);
    // ---- ① 見積で進めていたスポット（B1）をレギュラーに：作業と REF# を「便1」に ----
    await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
    await clickSel(p, '#opmModal [data-opm="regular"]');
    const ct = await confirmText(p);
    ok('確かめの窓に「便1（元のスポット）として引き継ぎ」（2/3 済み）', /2\/3 済み/.test(ct) && /便1（元のスポット）/.test(ct), ct);
    await confirmOk(p, 'レギュラーにする');
    let js = await J(p);
    const r1 = js.find(j => j.preset_id === 'B1');
    const sh1 = r1 && r1.data.ships[0];
    ok('レギュラーができ、便が 1 つ（便1・元のスポット）', r1 && r1.kind === 'regular' && r1.data.ships.length === 1 && sh1.label === '便1' && sh1.from === 'spot', r1 && r1.data.ships);
    ok('便1 に見積の作業（済み 2 つ）をそのまま', sh1 && sh1.st.s.filter(x => x.d).length === 2 && sh1.st.s.length === 3, sh1 && sh1.st);
    ok('便1 の日付＝ETD（11/28）', sh1 && sh1.date === '2026-11-28', sh1 && sh1.date);
    ok('基幹 REF# は便1 へ（取引全体には入れない）', sh1 && sh1.coreId === 'EXP2612001-00' && !r1.data.coreId, { sh: sh1 && sh1.coreId, job: r1 && r1.data.coreId });
    ok('育った印（grewFrom: quote）', r1 && r1.data.grewFrom && r1.data.grewFrom.from === 'quote', r1 && r1.data.grewFrom);
    const q1 = await dom(p, () => JSON.parse(window.__db.quote_presets[0].data.fields['qf-ops']).s.filter(x => x.d).length);
    ok('見積の記録はそのまま残す', q1 === 2, q1);
    await dom(p, () => { const m = document.getElementById('opmModal'); if (m && !m.hidden) { const x = m.querySelector('[data-opm="close"]'); x && x.click(); } });
    await dom(p, () => window.opsOpenJob(encodeURIComponent(window.__db.ops_jobs.find(j => j.preset_id === 'B1').id))); await p.waitForTimeout(500);
    const jv = await dom(p, () => ({ grew: (document.querySelector('#ojBody .oj-grew') || {}).textContent || '', from: !!document.querySelector('#ojBody .oj-ship-from'), ref: (document.querySelector('#ojBody .oj-ship-ref input') || {}).value }));
    ok('画面に「🌱 見積で始めたスポットから育ったレギュラー」', /育ったレギュラー/.test(jv.grew), jv);
    ok('便の行に「🌱 元のスポット」と REF# の欄（EXP2612001-00）', jv.from && jv.ref === 'EXP2612001-00', jv);
    // 📖 やり方の「この案件だけ」（2026-12）：見積から作ったレギュラーは、もとの見積と同じ key（q:<見積 id>）＝見積で書いたやり方がどの便にも出る
    const kk = await dom(p, () => { const j = window.__db.ops_jobs.find(x => x.preset_id === 'B1'); window.__opsTest.openJobSteps(j.id, j.data.ships[0].id); const A = window.opsImportApi; return { k: A.guideKeyFor({ l: 'ブッキング' }, 'k', ''), nm: A.guideScopeName({ l: 'ブッキング' }, 'k') }; });
    ok('見積から作ったレギュラーの「この案件だけ」は見積の key（|k:q:B1）', kk.k === 'ブッキング|k:q:B1' && kk.nm === 'この案件', kk);
    await dom(p, () => { const m = document.getElementById('opmModal'); if (m && !m.hidden) { const x = m.querySelector('[data-opm="close"]'); x && x.click(); } });
    await dom(p, () => window.opsOpenJob(encodeURIComponent(window.__db.ops_jobs.find(j => j.preset_id === 'B1').id))); await p.waitForTimeout(500);   // Design 63：作業の画面を開くと基本情報の窓は閉じるので、開き直す
    // ---- ④ 便ごとの REF#：便を足して入れる・重なり・向きの違いは断る ----
    await clickSel(p, '#ojBody [data-oj="shipadd"]'); await p.waitForTimeout(600);
    js = await J(p);
    const sh2 = js.find(j => j.preset_id === 'B1').data.ships.find(x => x.from !== 'spot');
    ok('［＋ 便を追加］の便には作った時刻（at）', sh2 && /T/.test(sh2.at || ''), sh2);
    const sel2 = '#ojBody input[data-oj-s="' + sh2.id + '"][data-k="coreId"]';
    await setShipRef(p, sel2, 'EXP2612001-00');
    ok('同じ取引の便1 と同じ番号は断る', /同じ取引の「便1/.test(await toasts(p)) && !(await J(p)).find(j => j.preset_id === 'B1').data.ships.find(x => x.id === sh2.id).coreId);
    await setShipRef(p, sel2, 'IMP2612002-00');
    ok('向き（輸出なのに IMP）が違えば断る', /輸出です/.test(await toasts(p)));
    await setShipRef(p, sel2, 'exp2612002-00');
    js = await J(p);
    ok('便2 に REF#（大文字にそろえる）', js.find(j => j.preset_id === 'B1').data.ships.find(x => x.id === sh2.id).coreId === 'EXP2612002-00');
    await setShipRef(p, sel2, 'EXP2612777-00');
    ok('ほかの進行（スポット S1）の番号は断る', /部品のスポット/.test(await toasts(p)));
    if (process.env.SHOT) { await p.waitForTimeout(300); await dom(p, () => document.querySelectorAll('.toast, .qt-toast, [class*="toast"]').forEach(t => t.remove())); await p.screenshot({ path: process.env.SHOT }); }
    await clickSel(p, '#ojModal [data-oj="close"]'); await p.waitForTimeout(300);
    const row = await dom(p, () => { const li = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => /機械部品/.test(x.textContent)); return li ? { t: li.textContent, grew: !!li.querySelector('.opt-grew') } : null; });
    ok('一覧の行に 🌱 と、いまの便の REF#', row && row.grew && /REF# EXP26120(01|02)-00/.test(row.t), row && row.t.slice(0, 200));
    ok('案件チャットの見出しの REF# もいまの便（opsRefIds）', await dom(p, () => { const j = window.__db.ops_jobs.find(x => x.preset_id === 'B1'); const v = window.opsRefIds('j:' + j.id); return v && v.length === 1 && /^EXP26120(01|02)-00$/.test(v[0]); }));

    // ---- ② 見積なしの ⚡ スポット（S1）を同じ進行のままレギュラーへ ----
    await dom(p, () => window.opsOpenJob('S1')); await p.waitForTimeout(400);
    ok('スポットの画面に［🔁 レギュラーに育てる］', await dom(p, () => !!document.querySelector('#ojBody [data-oj="grow"]')));
    await clickSel(p, '#ojBody [data-oj="grow"]');
    const ct2 = await confirmText(p);
    ok('確かめの窓：アドレス・チャットはそのまま／便1 へ', /そのまま/.test(ct2) && /便1/.test(ct2), ct2);
    await confirmOk(p, 'レギュラーに育てる');
    js = await J(p);
    const g = js.find(j => j.id === 'S1');
    ok('同じ進行（id S1）のまま kind regular', g && g.kind === 'regular' && js.filter(j => j.title === '部品のスポット').length === 1, g && g.kind);
    ok('作業・REF#・🤖 の印を便1 へ、取引全体の st・coreId は消す', g && g.data.ships.length === 1 && g.data.ships[0].st.s.length === 2 && g.data.ships[0].coreId === 'EXP2612777-00' && g.data.ships[0].refAi && g.data.ships[0].refAi[1] && !g.data.st && !g.data.coreId && !g.data.coreRefAi, g && g.data);
    ok('料金の控え・手がかりはそのまま', g && g.data.charges.length === 1 && g.data.cpKeys && g.data.cpKeys[1].bl === 'BL123');
    const kk2 = await dom(p, () => { window.__opsTest.openJobSteps('S1', window.__db.ops_jobs.find(x => x.id === 'S1').data.ships[0].id); const k = window.opsImportApi.guideKeyFor({ l: 'ブッキング' }, 'k', '#n'.slice(1)); const m = document.getElementById('opmModal'); const x = m && m.querySelector('[data-opm="close"]'); x && x.click(); return k; });
    ok('スポットから育てたレギュラーの「この案件だけ」は同じ進行の key（|k:j:S1）', kk2 === 'ブッキング|k:j:S1#n', kk2);
    await dom(p, () => window.opsOpenJob('S1')); await p.waitForTimeout(500);   // Design 63：作業の画面を開くと基本情報の窓は閉じるので、開き直す
    ok('便1 の日付＝ETD（12/5）・grewFrom spot', g && g.data.ships[0].date === '2026-12-05' && g.data.grewFrom.from === 'spot');
    ok('変更履歴に「進行の種類 スポット → レギュラー」', await dom(p, () => (window.__db.ops_change_log || []).some(r => r.target === 'j:S1' && r.item === '進行の種類' && /レギュラー/.test(r.v_to))));
    const jv2 = await dom(p, () => ({ ai: !!document.querySelector('#ojBody .oj-ship-ref.is-ai'), undo: !!document.querySelector('#ojBody [data-oj="shiprefundo"]') }));
    ok('便1 の REF# に 🤖（メールから読んだ）と［元に戻す］', jv2.ai && jv2.undo, jv2);
    if (process.env.SHOT2) { await p.waitForTimeout(300); await dom(p, () => document.querySelectorAll('.toast, .qt-toast, [class*="toast"]').forEach(t => t.remove())); await p.screenshot({ path: process.env.SHOT2 }); }
    await clickSel(p, '#ojBody [data-oj="shiprefundo"]'); await p.waitForTimeout(600);
    js = await J(p);
    const g2 = js.find(j => j.id === 'S1').data.ships[0];
    ok('［元に戻す］で番号を外し、もう入れない番号に', !g2.coreId && (g2.refRej || []).includes('EXP2612777-00'), g2);
    await clickSel(p, '#ojModal [data-oj="close"]'); await p.waitForTimeout(300);

    // ---- ③ 見積（B2）に紐づくスポットが 1 件：一覧の ⋯ から育てる ----
    // Design 63：行の ⋯ は無くし、案件の画面の見出しの ⋯ から
    await dom(p, () => { const li = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => /輸入AIR案件/.test(x.textContent)); li.querySelector('.opt-go').click(); }); await p.waitForTimeout(500);
    await clickSel(p, '#opmModal [data-opm="headmore"]'); await p.waitForTimeout(200);
    ok('案件の ⋯ に［🔁 レギュラーに育てる］', await dom(p, () => !!document.querySelector('#opmHeadMenu [data-opm="grow"]')));
    await clickSel(p, '#opmHeadMenu [data-opm="grow"]');
    await confirmOk(p, 'レギュラーに育てる');
    js = await J(p);
    const g3 = js.find(j => j.id === 'S2');
    ok('見積に紐づいたスポット（S2）もレギュラーに（見積とのつながりは残す）', g3 && g3.kind === 'regular' && g3.preset_id === 'B2' && g3.data.ships[0].coreId === 'IMP2612888-00', g3);
    await clickSel(p, '#ojModal [data-oj="close"]'); await p.waitForTimeout(300);

    // ---- ⑤ メールから REF# を、いまの便へ（便を作る前のメールは読まない） ----
    await dom(p, () => {
      const j = window.__db.ops_jobs.find(x => x.preset_id === 'B1'), sh2 = j.data.ships.find(x => x.from !== 'spot');
      sh2.coreId = '';
      j.data.ships.find(x => x.from === 'spot').st.s.forEach(x => { x.d = true; });   // 便1 は済み → いまの便＝便2
      const old = new Date(new Date(sh2.at).getTime() - 864e5).toISOString(), nw = new Date(Date.now() + 1000).toISOString();
      window.__db.ops_chat.push({ id: 'm1', target: 'j:' + j.id, kind: 'sent', body: '前の便です', mail: { subject: 'EXP2612555-00 のご案内', from: 'me@x.com' }, created_at: old });
      window.__db.ops_chat.push({ id: 'm2', target: 'j:' + j.id, kind: 'sent', body: '今回の REF# は EXP2612556-00 です。\n> EXP2612001-00', mail: { subject: 'ブッキングのご案内', from: 'me@x.com' }, created_at: nw });
    });
    await dom(p, () => window.opsReloadJobs()); await p.waitForTimeout(600);
    const n = await dom(p, () => window.opsRefSync());
    js = await J(p);
    const j5 = js.find(j => j.preset_id === 'B1'), s5 = j5.data.ships.find(x => x.from !== 'spot');
    ok('メールの REF# をいまの便（便2）に 🤖 で入れる（便より前のメールは読まない）', n >= 1 && s5.coreId === 'EXP2612556-00' && s5.refAi && s5.refAi[1] && s5.refAi[1].mid === 'm2', { n, ship: s5 });
    ok('取引全体の REF# には入れない', !j5.data.coreId, j5.data.coreId);
    ok('ページのエラーなし', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- 分納が 2 件ある見積の進行は、育てる入口を出さない ----
  {
    const { ctx, p, errs } = await open();
    await dom(p, () => { window.__db.ops_jobs.push({ id: 'S3', kind: 'spot', status: 'active', title: '輸入AIR案件（分納2）', customer: 'X社', preset_id: 'B2', created_by: 'me@x.com', created_at: '2026-12-04T00:00:00Z', updated_at: '2026-12-04T00:00:00Z', data: { dir: 'import', mode: '', route: '', note: '', charges: [], ships: [], split: 2 } }); window.__db.ops_jobs.find(x => x.id === 'S2').data.split = 1; });
    await goTab(p);
    await dom(p, () => window.opsReloadJobs()); await p.waitForTimeout(500);
    await dom(p, () => window.opsOpenJob('S2')); await p.waitForTimeout(400);
    ok('分納が 2 件のときは［🔁 レギュラーに育てる］を出さない', await dom(p, () => !document.querySelector('#ojBody [data-oj="grow"]')));
    ok('ページのエラーなし（分納）', errs.length === 0, errs);
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? 'FAIL=' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
