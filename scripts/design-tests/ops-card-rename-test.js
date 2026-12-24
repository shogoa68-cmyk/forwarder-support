// 📦 進行管理：作業カードの上の名前を押すと、その場で名前を直せる（ops-progress.js cardRename）
//   node scripts/design-tests/ops-card-rename-test.js   （W=390 でスマホ幅・SHOT=<png> で写真）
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
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), created_by: 'me@x.com', updated_by: 'me@x.com', uploaded_by: 'me@x.com' }, JSON.parse(JSON.stringify(o))));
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
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1500);
    return { ctx, p, errs };
  }

  const ops = (p, id) => p.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); const v = r && r.data.fields['qf-ops']; return v ? JSON.parse(v) : null; }, id);
  const click = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  const { ctx, p, errs } = await open();
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  let q = await ops(p, 'B1');
  if (!q) { await p.evaluate(() => { const t = document.querySelector('#opmModal .opm-chk'); t && t.click(); }); await p.waitForTimeout(400); await p.evaluate(() => { const t = document.querySelector('#opmModal .opm-chk'); t && t.click(); }); await p.waitForTimeout(600); q = await ops(p, 'B1'); }
  const sid = await p.evaluate(() => { const b = document.querySelector('#opmModal .opm-step [data-opm="card"]'); return b && b.dataset.id; });
  const nameOf = async () => { const r = await ops(p, 'B1'); const x = r && r.s.find(s => s.id === sid); return x && x.l; };
  const before = await p.evaluate(sid => { const b = document.querySelector('#opmModal .opm-step [data-opm="card"][data-id="' + sid + '"]'); return b && b.textContent.replace(/^次/, ''); }, sid);
  await click(p, '#opmModal .opm-step [data-opm="card"][data-id="' + sid + '"]'); await p.waitForTimeout(500);
  const nb = await p.evaluate(() => { const b = document.querySelector('#opmModal .opm-card .opc-head-t .opc-name-b'); if (!b) return null; const r = b.getBoundingClientRect(); return { t: b.textContent, ic: !!b.querySelector('.opc-name-ic'), vis: r.width > 0 && r.height > 0, icVis: (() => { const i = b.querySelector('.opc-name-ic'); return !!i && getComputedStyle(i).display !== 'none' && i.getBoundingClientRect().width > 0; })() }; });
  ok('作業カードの上の名前がボタンになっている', !!nb && nb.vis, nb);
  ok('名前の横に ✎ がいつも見える', !!nb && nb.icVis, nb);
  ok('ボタンの字は作業名＋✎', !!nb && nb.t.replace('✎', '') === before, { nb, before });
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  // ① 押す → 入力欄 → Enter で保存
  await p.click('#opmModal .opm-card .opc-name-b'); await p.waitForTimeout(200);
  ok('押すと入力欄になり、文字が選ばれている', await p.evaluate(() => { const i = document.activeElement; return !!i && i.classList.contains('opc-name-in') && i.selectionEnd - i.selectionStart === i.value.length; }));
  await p.keyboard.type('ブッキング依頼（変更）'); await p.keyboard.press('Enter'); await p.waitForTimeout(600);
  ok('Enter で名前が保存される', (await nameOf()) === 'ブッキング依頼（変更）', await nameOf());
  ok('カードの見出しも新しい名前', await p.evaluate(() => { const b = document.querySelector('#opmModal .opm-card .opc-name-b b'); return b && b.textContent; }) === 'ブッキング依頼（変更）');
  ok('一覧の作業名も新しい名前', await p.evaluate(sid => { const b = document.querySelector('#opmModal .opm-step [data-opm="card"][data-id="' + sid + '"]'); return !!b && /ブッキング依頼（変更）/.test(b.textContent); }, sid));
  ok('カードは開いたまま', await p.evaluate(() => !!document.querySelector('#opmModal .opm-card')));
  // ② Esc でやめる（カード・窓は閉じない）
  await p.click('#opmModal .opm-card .opc-name-b'); await p.waitForTimeout(200);
  await p.keyboard.type('やめる名前'); await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  ok('Esc では保存しない', (await nameOf()) === 'ブッキング依頼（変更）', await nameOf());
  ok('Esc でもカードと窓は閉じない', await p.evaluate(() => !!document.querySelector('#opmModal .opm-card') && getComputedStyle(document.getElementById('opmModal')).display !== 'none'));
  // ③ 外を押すと保存
  await p.click('#opmModal .opm-card .opc-name-b'); await p.waitForTimeout(200);
  await p.keyboard.type('外を押して保存'); await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(600);
  ok('外へ移ると保存される', (await nameOf()) === '外を押して保存', await nameOf());
  // ④ 空にしたら元のまま
  await p.click('#opmModal .opm-card .opc-name-b'); await p.waitForTimeout(200);
  await p.keyboard.press('Delete'); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
  ok('空にしたら元の名前のまま', (await nameOf()) === '外を押して保存', await nameOf());
  // ⑤ 一覧の［⋯］の「名前を変える」は今までどおり
  ok('［⋯］の「名前を変える」も残っている', await p.evaluate(() => !!document.querySelector('#opmModal .opm-step .opm-menu [data-opm="rename"]')));
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();
  await b.close(); srv.close();
  console.log(fails ? fails + ' 件 FAIL' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
