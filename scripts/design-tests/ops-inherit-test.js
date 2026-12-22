// 🧬 進行管理：作業の並びを前の便・似た過去の案件から引き継ぐ（2026-12）
//   node scripts/design-tests/ops-inherit-test.js   （W=390 でスマホ幅・SHOT=写真のフォルダ）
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
          mk('B1', '10', '受注', '', { name: '新しい輸出', customer: 'X社' }),
          mk('B5', '05', '受注', '', { name: '前の輸出', customer: 'X社' }),
          mk('B6', '06', '受注', '', { name: 'ほかの客の輸出', customer: 'Y社' }),
          mk('B7', '07', '受注', '', { name: '輸入AIR', customer: 'X社' }),
          mk('B8', '08', '受注', '', { name: 'Z社の輸出', customer: 'Z社' }),
          mk('B9', '09', '受注', '', { name: '帯を閉じる案件', customer: 'W社' }),
        ],
        allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }, { email: 'tanaka@x.com', role: 'member', member_no: 2 }, { email: 'suzuki@x.com', role: 'member', member_no: 3 }],
        user_profiles: [{ email: 'me@x.com', display_name: '自分' }, { email: 'tanaka@x.com', display_name: '田中' }, { email: 'suzuki@x.com', display_name: '鈴木' }],
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      db.quote_presets.forEach(r => { r.data.fields['cond-direction'] = 'export'; r.data.fields['cond-mode'] = '海上（FCL）'; r.data.fields.z1Place = 'TOKYO'; r.data.fields.z3Place = 'BANGKOK'; });
      Object.assign(db.quote_presets[3].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });
      db.quote_presets[2].data.fields.z3Place = 'BUSAN';
      // B5：X社 東京→バンコク。原産地証明を足し、B/L を消し、担当・前後のつなぎ・締め切り・イレギュラー・済み・期限あり
      const B5 = { v: 1, tpl: 'exp-fcl', s: [
        { id: 'a1', l: 'ブッキング依頼', d: true, at: '2026-11-01T00:00:00Z', by: 'tanaka@x.com', due: '2026-11-01', who: 'tanaka@x.com' },
        { id: 'a2', l: 'ブッキング確定（B/K 番号の受領）', d: true, at: '2026-11-02T00:00:00Z', by: 'tanaka@x.com', due: '2026-11-02', w: 'doing' },
        { id: 'a3', l: '原産地証明の取得', d: false, at: '', by: '', due: '2026-11-05', who: 'suzuki@x.com', ln: [{ u: 'https://example.com/co', t: '申請', by: 'x', at: 'y' }] },
        { id: 'a4', l: 'バンニング・CY 搬入の手配', d: false, at: '', by: '', due: '', sv: 'B運送', dk: 'dcy' },
        { id: 'a5', l: 'SI（船積指示）の提出', d: false, at: '', by: '', due: '', pre: ['a3'], who: 'gone@x.com', core: 1 },
        { id: 'a6', l: '輸出通関', d: false, at: '', by: '', due: '' },
        { id: 'a7', l: '本船出港', d: false, at: '', by: '', due: '', dk: 'detd' },
        { id: 'a8', l: '雨でバンニング延期', d: false, at: '', by: '', due: '', k: 'irr', ia: '2026-11-03T00:00:00Z' },
        { id: 'a9', l: '請求書の発行', d: false, at: '', by: '', due: '' },
      ], dl: [{ id: 'dcy', k: 'cy_cut', l: '', d: '2026-11-10', note: 'メモ', g: 0 }, { id: 'detd', k: 'etd', l: '', d: '2026-11-15', note: '', g: 0, o: '2026-11-14' }, { id: 'dfr', k: 'free', l: 'くん蒸締切', d: '2026-11-08', note: '', g: 0 }],
        ws: { ln: [{ u: 'https://example.com/ws' }] } };
      db.quote_presets[1].data.fields['qf-ops'] = JSON.stringify(B5);
      // B6：Y社 東京→釜山。くん蒸を足した
      const B6 = { v: 1, tpl: 'exp-fcl', s: ['ブッキング依頼', 'くん蒸の手配', 'ブッキング確定（B/K 番号の受領）', 'バンニング・CY 搬入の手配', 'SI（船積指示）の提出', '輸出通関', '本船出港', 'B/L の発行・送付', '請求書の発行'].map((l, i) => ({ id: 'b' + i, l, d: i < 2, at: '', by: '', due: '' })) };
      db.quote_presets[2].data.fields['qf-ops'] = JSON.stringify(B6);
      // B7：輸入 AIR（ひな形が違うので候補に出ない）
      db.quote_presets[3].data.fields['qf-ops'] = JSON.stringify({ v: 1, tpl: 'imp-air', s: [{ id: 'c1', l: '航空の特別な作業', d: true, at: '', by: '', due: '' }] });
      // 🔁 レギュラー R1：前の便で「保険の手配」を足した
      const shSt = { v: 1, tpl: 'exp-fcl', s: [
        { id: 'r1', l: 'ブッキング依頼', d: true, at: '2026-12-01T00:00:00Z', by: 'me@x.com', due: '2026-12-01', who: 'tanaka@x.com' },
        { id: 'r2', l: '保険の手配', d: true, at: '2026-12-02T00:00:00Z', by: 'me@x.com', due: '', who: 'suzuki@x.com' },
        { id: 'r3', l: '輸出通関', d: false, at: '', by: '', due: '2026-12-04', pre: ['r2'] },
        { id: 'r4', l: '請求書の発行', d: false, at: '', by: '', due: '' },
      ], dl: [{ id: 'dx', k: 'etd', l: '', d: '2026-12-06', note: '', g: 0 }] };
      const oldSt = { v: 1, tpl: 'exp-fcl', s: [{ id: 'o1', l: '古い便の作業', d: true, at: '', by: '', due: '' }] };
      db.ops_jobs = [
        { id: 'R1', kind: 'regular', status: 'active', title: 'A社 毎月便', customer: 'A社', preset_id: null, created_by: 'me@x.com', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-12-03T00:00:00Z',
          data: { dir: 'export', mode: '海上（FCL）', route: 'TOKYO → SHANGHAI', note: '', charges: [], ships: [{ id: 'shOld', label: '11/3 便', date: '2026-11-03', billed: true, note: '', st: oldSt, at: '2026-11-03T00:00:00Z' }, { id: 'sh1', label: '12/3 便', date: '2026-12-03', billed: false, note: '', st: shSt, at: '2026-12-03T00:00:00Z' }] } },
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


  const Q = (p, id) => p.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); const v = r.data.fields['qf-ops']; return v ? JSON.parse(v) : null; }, id);
  const J = p => p.evaluate(() => JSON.parse(JSON.stringify(window.__db.ops_jobs || [])));
  const dom = (p, fn, a) => p.evaluate(fn, a);
  const clickSel = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); if (e) e.click(); return !!e; }, sel);
  const confirmOk = async (p, label) => { await p.waitForSelector('.confirm-dialog'); await p.evaluate(l => { const b = [...document.querySelectorAll('.confirm-dialog button')].find(x => x.textContent.trim().includes(l)); b.click(); }, label); await p.waitForTimeout(800); };
  const shot = async (p, n) => { if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, n + '-' + W + '.png'), deviceScaleFactor: 2 }); };
  const noWide = p => p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-inh, #opmInhPick .opm-inh-box, #opsInhBar')].filter(e => e.offsetParent || e.getClientRects().length).every(e => e.getBoundingClientRect().right <= innerWidth + 1));

  const { ctx, p, errs } = await open();
  await p.waitForFunction(() => typeof window.opsOpen === 'function' && typeof window.opsInheritSt === 'function', null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(600);

  // ① 新しい案件 B1：似た過去の案件（同じお客様・同じ航路の B5）を黄色い帯に出す
  await dom(p, () => window.opsOpen('B1')); await p.waitForTimeout(600);
  const ban = await dom(p, () => { const b = document.querySelector('#opmModal .opm-inh'); return b ? b.textContent : ''; });
  ok('帯が出る（似た過去の案件があります）', /似た過去の案件があります/.test(ban), ban);
  ok('いちばん似ているのは同じお客様・同じ航路の B5', /前の輸出/.test(ban) && /同じお客様・同じ航路/.test(ban), ban);
  ok('帯にひな形からの違い（＋1 −1）', /＋1 −1/.test(ban), ban);
  ok('帯が画面からはみ出さない', await noWide(p));
  await shot(p, '1-banner');
  await clickSel(p, '#opmModal [data-opm="inhuse"]'); await p.waitForTimeout(900);
  const s1 = await Q(p, 'B1');
  const L1 = s1 && s1.s.map(x => x.l);
  ok('B5 の並びが写る（足した作業・消した作業・並び）', s1 && JSON.stringify(L1) === JSON.stringify(['ブッキング依頼', 'ブッキング確定（B/K 番号の受領）', '原産地証明の取得', 'バンニング・CY 搬入の手配', 'SI（船積指示）の提出', '輸出通関', '本船出港', '請求書の発行']), L1);
  ok('イレギュラーの作業は写さない', s1 && !s1.s.some(x => x.k === 'irr' || /雨で/.test(x.l)));
  ok('済みの印・期限・状態は写さない', s1 && s1.s.every(x => !x.d && !x.due && !x.at && !x.by && !x.w));
  const g = l => s1.s.find(x => x.l === l) || {};
  ok('担当・相手（サブコン）・コアポイントは写す', g('ブッキング依頼').who === 'tanaka@x.com' && g('原産地証明の取得').who === 'suzuki@x.com' && g('バンニング・CY 搬入の手配').sv === 'B運送' && g('SI（船積指示）の提出').core === 1);
  ok('もうチームにいない人の担当は空にする', !g('SI（船積指示）の提出').who);
  ok('前後のつなぎを新しい作業どうしでつなぎ直す', JSON.stringify(g('SI（船積指示）の提出').pre) === JSON.stringify([g('原産地証明の取得').id]) && !s1.s.some(x => /^a\d$/.test(x.id)), g('SI（船積指示）の提出'));
  ok('リンクは写す', (g('原産地証明の取得').ln || []).length === 1 && g('原産地証明の取得').ln[0].u === 'https://example.com/co');
  const dls = (s1 && s1.dl) || [];
  ok('締め切りは種類だけ写す（日付・メモ・オリジナルは空）', dls.length === 3 && dls.every(x => !x.d && !x.note && !x.o) && dls.some(x => x.k === 'free' && x.l === 'くん蒸締切'), dls);
  ok('締め切りと作業のつなぎも写す', !!g('バンニング・CY 搬入の手配').dk && dls.find(x => x.id === g('バンニング・CY 搬入の手配').dk).k === 'cy_cut' && dls.find(x => x.id === g('本船出港').dk).k === 'etd');
  ok('ワークスペースは写さない', s1 && !s1.ws);
  ok('写した印（元の案件）が残る', s1 && s1.inh && s1.inh.k === 'q:B5' && /前の輸出/.test(s1.inh.t), s1 && s1.inh);
  ok('写したあとは帯が消える', await dom(p, () => !document.querySelector('#opmModal .opm-inh')));
  ok('元の B5 は変わらない', (await Q(p, 'B5')).s.length === 9);
  await clickSel(p, '#opmModal [data-opm="close"]'); await p.waitForTimeout(300);

  // ② 選ぶ画面：Z社の B8 で、ほかの案件（B6）を選ぶ
  await dom(p, () => window.opsOpen('B8')); await p.waitForTimeout(600);
  ok('お客様が違っても、同じ航路の案件があれば帯が出る', await dom(p, () => !!document.querySelector('#opmModal .opm-inh')));
  await clickSel(p, '#opmModal [data-opm="inhpick"]'); await p.waitForTimeout(400);
  const pk = await dom(p, () => ({ open: !document.querySelector('#opmInhPick').hidden, items: [...document.querySelectorAll('#opmInhPick .opm-inh-c')].map(b => b.dataset.k), pv: document.querySelector('#opmInhPv').textContent }));
  ok('選ぶ画面が開く', pk.open);
  ok('同じ輸出入・輸送モードの案件だけ（輸入 AIR は出ない）', pk.items.includes('q:B5') && pk.items.includes('q:B6') && pk.items.includes('q:B1') && !pk.items.includes('q:B7') && !pk.items.includes('q:B8'), pk.items);
  await shot(p, '2-picker');
  await dom(p, () => { const i = document.querySelector('#opmInhQ'); i.value = '釜山'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await dom(p, () => { const i = document.querySelector('#opmInhQ'); i.value = 'busan'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(200);
  const pk2 = await dom(p, () => [...document.querySelectorAll('#opmInhPick .opm-inh-c')].map(b => b.dataset.k));
  ok('港で探せる', JSON.stringify(pk2) === JSON.stringify(['q:B6']), pk2);
  const pv = await dom(p, () => ({ add: [...document.querySelectorAll('#opmInhPv .opm-inh-add')].length, txt: document.querySelector('#opmInhPv').textContent }));
  ok('右に写したときの並び（足した作業に印）', pv.add === 1 && /くん蒸の手配/.test(pv.txt), pv);
  ok('選ぶ画面が画面からはみ出さない', await noWide(p));
  await clickSel(p, '#opmInhOk'); await p.waitForTimeout(900);
  const s8 = await Q(p, 'B8');
  ok('選んだ B6 の並びが写る', s8 && s8.s.length === 9 && s8.s[1].l === 'くん蒸の手配' && s8.s.every(x => !x.d) && s8.inh.k === 'q:B6', s8 && s8.s.map(x => x.l));
  await clickSel(p, '#opmModal [data-opm="close"]'); await p.waitForTimeout(300);

  // ③ 帯を閉じる：もう一度開いても出ない
  await dom(p, () => window.opsOpen('B9')); await p.waitForTimeout(500);
  await clickSel(p, '#opmModal [data-opm="inhno"]'); await p.waitForTimeout(700);
  ok('［このまま］で帯が消える', await dom(p, () => !document.querySelector('#opmModal .opm-inh')));
  const s9 = await Q(p, 'B9');
  ok('閉じた印を保存（ひな形のまま）', s9 && s9.inh && s9.inh.no === 1 && s9.s.length === 8, s9);
  await clickSel(p, '#opmModal [data-opm="close"]'); await p.waitForTimeout(300);
  await dom(p, () => window.opsOpen('B9')); await p.waitForTimeout(500);
  ok('開き直しても帯は出ない', await dom(p, () => !document.querySelector('#opmModal .opm-inh')));
  // ④ ⋯ のメニューから作り直す（記録のある案件は確かめてから）
  ok('⋯ のメニューに「過去の案件の並びで作り直す…」', await dom(p, () => !!document.querySelector('#opmHeadMenu [data-opm="inhpick"]')));
  await clickSel(p, '#opmModal [data-opm="close"]'); await p.waitForTimeout(300);
  await dom(p, () => window.opsOpen('B5')); await p.waitForTimeout(500);
  ok('記録のある案件には帯を出さない', await dom(p, () => !document.querySelector('#opmModal .opm-inh')));
  await clickSel(p, '#opmHeadMenu [data-opm="inhpick"]'); await p.waitForTimeout(400);
  await dom(p, () => { const b = document.querySelector('#opmInhPick .opm-inh-c[data-k="q:B6"]'); b && b.click(); }); await p.waitForTimeout(200);
  await clickSel(p, '#opmInhOk'); await p.waitForTimeout(400);
  const cf = await dom(p, () => (document.querySelector('.confirm-dialog') || {}).textContent || '');
  ok('済みの印があるときは「消えます」と確かめる', /入れ替えますか/.test(cf) && /済みの印・期限は消えます/.test(cf), cf);
  await confirmOk(p, '入れ替える');
  const s5 = await Q(p, 'B5');
  ok('入れ替えても、ワークスペースは今の案件のまま', s5 && s5.s.length === 9 && s5.s[1].l === 'くん蒸の手配' && s5.ws && s5.ws.ln.length === 1, s5);
  await clickSel(p, '#opmModal [data-opm="close"]'); await p.waitForTimeout(300);

  // ⑤ 🔁 レギュラーの［＋ 便を追加］：前の便（12/3 便）の並びで始める
  await dom(p, () => window.opsOpenJob('R1')); await p.waitForTimeout(600);
  await clickSel(p, '#ojBody [data-oj="shipadd"]'); await p.waitForTimeout(900);
  let js = await J(p); let r1 = js.find(j => j.id === 'R1'); let ns = r1.data.ships[2];
  ok('便が足される', r1.data.ships.length === 3, r1.data.ships.map(s => s.label));
  ok('新しい便は前の便（日付が新しい 12/3 便）の並び', ns && JSON.stringify(ns.st.s.map(x => x.l)) === JSON.stringify(['ブッキング依頼', '保険の手配', '輸出通関', '請求書の発行']), ns && ns.st.s.map(x => x.l));
  ok('新しい便は済み・期限が空、担当・つなぎは写る', ns && ns.st.s.every(x => !x.d && !x.due) && ns.st.s[1].who === 'suzuki@x.com' && JSON.stringify(ns.st.s[2].pre) === JSON.stringify([ns.st.s[1].id]));
  ok('締め切りは種類だけ（日付なし）', ns && ns.st.dl.length === 1 && ns.st.dl[0].k === 'etd' && !ns.st.dl[0].d);
  ok('前の便から写した印', ns && ns.st.inh && ns.st.inh.k === 'j:R1:sh1' && ns.st.inh.t === '12/3 便', ns && ns.st.inh);
  const bar = await dom(p, () => { const b = document.querySelector('#opsInhBar'); return b && !b.hidden ? b.textContent : ''; });
  ok('お知らせに［いつものひな形にする］', /前の便「12\/3 便」と同じ並び/.test(bar) && /いつものひな形にする/.test(bar), bar);
  ok('お知らせが画面からはみ出さない', await noWide(p));
  await shot(p, '3-ship');
  await clickSel(p, '#opsInhBar .ops-inh-bar-b'); await p.waitForTimeout(900);
  js = await J(p); r1 = js.find(j => j.id === 'R1'); ns = r1.data.ships[2];
  ok('［いつものひな形にする］で、その便をひな形に戻す', ns && ns.st.s.length === 8 && ns.st.s[0].l === 'ブッキング依頼' && ns.st.s[7].l === '請求書の発行' && ns.st.inh && ns.st.inh.no === 1, ns && ns.st.s.map(x => x.l));
  ok('ほかの便は変わらない', r1.data.ships[1].st.s.length === 4 && r1.data.ships[1].st.s[0].d === true);
  // ⑥ 輸出入・輸送モードを変えた取引は、いつものひな形から
  await p.evaluate(() => { const j = window.__db.ops_jobs.find(x => x.id === 'R1'); j.data.mode = '航空（AIR）'; });
  await dom(p, () => window.opsOpenJob && window.opsRenderTab && window.opsRenderTab());
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();
  await b.close(); srv.close();
  console.log(fails ? '\n' + fails + ' 件 失敗' : '\nすべて合格');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
