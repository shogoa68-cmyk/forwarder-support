// ⚓ 進行管理：各案件の積出港（POL）・揚げ港（POD）（2026-12）
//   見積なしの進行に港の欄（作るとき・基本情報）・前の「区間」の文字から初めの値・見積から作る進行は見積のルートを写す・
//   一覧の行・作業の進み具合の見出し・チャットの見出しに「積出港 → 揚げ港」を確かめる。
//   node scripts/design-tests/ops-ports-test.js   （W=390 でスマホ幅・SHOT=<フォルダ> で写真）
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
      Object.assign(db.quote_presets[0].data.fields, { z2Pol: 'TOKYO', z2Pod: 'SHANGHAI' });
      db.ops_jobs = [{ id: 'OLD1', kind: 'spot', title: '前からのスポット', customer: 'X社', status: 'active', created_by: 'me@x.com', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z',
        data: { dir: 'export', mode: '海上（FCL）', route: 'KOBE → BUSAN', note: '', charges: [], ships: [], st: { v: 1, tpl: 'exp-fcl', s: [{ id: 'a1', l: 'ブッキング', d: false }] } } }];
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
  // 一覧の［開く］は作業の進み具合から開く（2026-12）。基本情報・料金は見出しの右端の［⚙］から
  const openBasic = async p => { if (await p.evaluate(() => { const o = document.getElementById('ojModal'); return !!o && !o.hidden; })) return; await clickSel(p, '#opmModal [data-opm="headmore"]'); await p.waitForTimeout(150); await clickSel(p, '#opmHeadMenu [data-opm="openjob"]'); await p.waitForTimeout(300); };   // Design 63：［⚙］は見出しの［⋯］の中
  const setVal = (p, sel, v) => p.evaluate(([sel, v]) => { const e = document.querySelector(sel); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, v]);
  const rowOf = (p, txt) => p.evaluate(txt => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes(txt)); return r ? r.textContent.replace(/\s+/g, ' ') : null; }, txt);
  const goTab = async p => { await p.evaluate(() => document.querySelector('.cat-btn[aria-controls="tab-ops"]').click()); await p.waitForTimeout(500); };

  {
    const { ctx, p, errs } = await open();
    await goTab(p);
    const shot = async n => { if (process.env.SHOT) { fs.mkdirSync(process.env.SHOT, { recursive: true }); await p.screenshot({ path: path.join(process.env.SHOT, n + (W < 600 ? '-phone' : '') + '.png') }); } };
    ok('見積の案件：一覧の行に「⚓ TOKYO → SHANGHAI」', ((await rowOf(p, '輸出FCL案件')) || '').includes('⚓ TOKYO → SHANGHAI'), await rowOf(p, '輸出FCL案件'));
    ok('前からの進行（区間の文字だけ）：一覧に「⚓ KOBE → BUSAN」', ((await rowOf(p, '前からのスポット')) || '').includes('⚓ KOBE → BUSAN'), await rowOf(p, '前からのスポット'));
    await shot('list');
    // ---- 作るときに港を入れる ----
    await clickSel(p, '#opsRoot [data-opt="new"]'); await p.waitForTimeout(200);
    ok('作る窓に積出港・揚げ港の欄（港の候補つき）', await dom(p, () => { const a = document.getElementById('ojNewPol'), b = document.getElementById('ojNewPod'); return !!a && !!b && a.getAttribute('list') === 'portSuggestions' && b.getAttribute('list') === 'portSuggestions'; }));
    await p.fill('#ojNewTitle', 'Y社 スポット');
    await p.fill('#ojNewPol', 'yokohama'); await p.fill('#ojNewPod', 'Los Angeles');
    await p.selectOption('#ojNewDir', 'export'); await p.selectOption('#ojNewMode', '海上（FCL）');
    await shot('create');
    await clickSel(p, '#ojNew [data-ojn="ok"]'); await p.waitForTimeout(700);
    let j = (await J(p)).find(x => x.title === 'Y社 スポット');
    ok('保存：data.pol／pod（大文字）と区間の文字', !!j && j.data.pol === 'YOKOHAMA' && j.data.pod === 'LOS ANGELES' && j.data.route === 'YOKOHAMA → LOS ANGELES', j && j.data);
    await openBasic(p);
    ok('基本情報に積出港・揚げ港の欄（値入り）', await dom(p, () => { const a = document.querySelector('#ojModal [data-oj-f="pol"]'), b = document.querySelector('#ojModal [data-oj-f="pod"]'); return !!a && !!b && a.value === 'YOKOHAMA' && b.value === 'LOS ANGELES'; }));
    ok('「区間」の自由欄はなくなった', await dom(p, () => !document.querySelector('#ojModal [data-oj-f="route"]')));
    await shot('basic');
    await setVal(p, '#ojModal [data-oj-f="pod"]', 'long beach'); await p.waitForTimeout(700);
    j = (await J(p)).find(x => x.title === 'Y社 スポット');
    ok('揚げ港を変えると保存・区間も作り直す', !!j && j.data.pod === 'LONG BEACH' && j.data.route === 'YOKOHAMA → LONG BEACH', j && j.data);
    await p.evaluate(() => { document.getElementById('ojModal').hidden = true; document.body.classList.remove('opm-open'); });
    await goTab(p); await p.waitForTimeout(300);
    ok('一覧の行に新しい港', ((await rowOf(p, 'Y社 スポット')) || '').includes('⚓ YOKOHAMA → LONG BEACH'), await rowOf(p, 'Y社 スポット'));
    // ---- 前からの進行：区間の文字から初めの値 → 片方だけ直しても、もう片方を残す ----
    await p.evaluate(() => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('前からのスポット')); r.querySelector('[data-opt="job"]').click(); }); await p.waitForTimeout(600);
    ok('案件の画面の 2 行目に「KOBE → BUSAN」', await dom(p, () => (document.getElementById('opmTitle').textContent + ' ' + document.getElementById('opmSub').textContent).includes('KOBE → BUSAN')), await dom(p, () => (document.getElementById('opmTitle').textContent + ' ' + document.getElementById('opmSub').textContent)));
    await shot('head');
    await openBasic(p);
    ok('区間の文字から初めの値（KOBE／BUSAN）', await dom(p, () => document.querySelector('#ojModal [data-oj-f="pol"]').value === 'KOBE' && document.querySelector('#ojModal [data-oj-f="pod"]').value === 'BUSAN'));
    await setVal(p, '#ojModal [data-oj-f="pol"]', 'OSAKA'); await p.waitForTimeout(700);
    j = (await J(p)).find(x => x.id === 'OLD1');
    ok('積出港だけ直しても揚げ港は残る', !!j && j.data.pol === 'OSAKA' && j.data.pod === 'BUSAN' && j.data.route === 'OSAKA → BUSAN', j && j.data);
    ok('ページのエラーなし', errs.length === 0, errs);
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? 'FAIL=' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
