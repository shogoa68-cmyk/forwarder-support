// 📦 進行管理：期限のある作業は、期限の早い順に自動で並ぶ（ops-progress.js sortSteps）
//   node scripts/design-tests/ops-sort-test.js   （CLASSIC=1 で現行／W=390 でスマホ幅）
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

  const chip = (p, nm) => p.evaluate(nm => {
    const c = [...document.querySelectorAll('#qpdListWrap .cloud-card')].find(c => c.querySelector('.cloud-card-links') && c.querySelector('.cloud-card-links').dataset.lid === nm);
    const e = c && c.querySelector('.ops-chip'); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null;
  }, nm);
  const ops = (p, id) => p.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); const v = r && r.data.fields['qf-ops']; return v ? JSON.parse(v) : null; }, id);
  const steps = p => p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-step')].map(li => ({ l: li.querySelector('.opm-step-l') ? li.querySelector('.opm-step-l').textContent : '', d: li.classList.contains('is-done'), next: li.classList.contains('is-next'), by: (li.querySelector('.opm-done-by') || {}).textContent || '' })));
  const click = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);

  const { ctx, p, errs } = await open();
  const setv = (sel, v) => p.evaluate(([sel, v]) => { const i = document.querySelector(sel); if (!i) return false; i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); return true; }, [sel, v]);
  const iso = n => p.evaluate(n => window.__iso(n), n);
  const names = () => p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-step .opm-step-l')].map(b => b.textContent.replace(/^次/, '')));
  const idxOf = async re => (await names()).findIndex(n => new RegExp(re).test(n));
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  const before = await names();
  ok('最初はひな形の順（期限なし）', before.length >= 6, before);
  const last = before.length - 1, lastName = before[last], firstName = before[0];
  // 最後の作業に一番早い期限、2 番目の作業に遅い期限
  await setv('#opmModal .opm-step .opm-due[data-i="' + last + '"]', await iso(2)); await p.waitForTimeout(500);
  await setv('#opmModal .opm-step .opm-due[data-i="1"]', await iso(10)); await p.waitForTimeout(600);
  let n = await names();
  ok('期限のある作業は期限の早い順に並ぶ（早い期限の作業が前へ）', n[1] === lastName && n[last] === before[1], n);
  ok('期限のない作業の位置は変わらない', n[0] === firstName && n[2] === before[2] && n[3] === before[3], n);
  let o = await ops(p, 'B1');
  ok('並べ替えた順番で保存される', o.s[1].l === lastName && o.s[last].l === before[1], o.s.map(x => x.l));
  ok('「次」の作業は並べ替えたあとの順で決まる', await p.evaluate(() => document.querySelector('#opmModal .opm-step.is-next .opm-step-l').textContent.includes(document.querySelectorAll('#opmModal .opm-step .opm-step-l')[0].textContent.replace(/^次/, ''))));
  ok('期限のある作業は ⠿ ではなく 📅（つかめない）', await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-step')].every(li => { const due = li.querySelector('.opm-due') && li.querySelector('.opm-due').value, g = li.querySelector('.opm-grip'); return due ? g.classList.contains('is-auto') && !g.dataset.i : !g.classList.contains('is-auto'); })));
  ok('期限のある作業のメニューに「上へ／下へ」は無く、自動の案内', await p.evaluate(() => { const li = [...document.querySelectorAll('#opmModal .opm-step')][1]; return !li.querySelector('[data-opm="up"]') && /自動で並びます/.test(li.querySelector('.opm-menu').textContent); }));
  // 期限を変えると並び直す
  const i2 = await idxOf(lastName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  await setv('#opmModal .opm-step .opm-due[data-i="' + i2 + '"]', await iso(20)); await p.waitForTimeout(600);
  n = await names();
  ok('期限を遅くすると後ろへ並び直す', n[1] === before[1] && n[last] === lastName, n);
  // 同じ期限は今までの順のまま
  await setv('#opmModal .opm-step .opm-due[data-i="' + last + '"]', await iso(10)); await p.waitForTimeout(600);
  n = await names();
  ok('同じ期限は今までの順（安定）', n[1] === before[1] && n[last] === lastName, n);
  // 済ませた作業は一番下へ送る
  await p.evaluate(() => document.querySelector('#opmModal .opm-chk[data-i="1"]').click()); await p.waitForTimeout(600);
  n = await names();
  ok('済ませた作業は一番下へ', n[last] === before[1] && n[1] === before[2], n);
  await p.evaluate(() => document.querySelector('#opmModal .opm-chk[data-i="0"]').click()); await p.waitForTimeout(600);
  n = await names();
  ok('2 つ目に済ませた作業も下へ（済んだもの同士は今までの順）', n[last - 1] === firstName && n[last] === before[1], n);
  ok('済んだ作業は下にまとまる（チェックの並び）', await p.evaluate(() => { const d = [...document.querySelectorAll('#opmModal .opm-step')].map(li => li.classList.contains('is-done')); return d.indexOf(true) === d.length - 2 && d.slice(-2).every(Boolean); }));
  o = await ops(p, 'B1');
  ok('済んだ作業を下に送った順で保存', o.s[last].l === before[1] && o.s[last].d && o.s[last - 1].d, o.s.map(x => x.l));
  ok('済んだ作業は ✓ の印でつかめない・メニューに案内', await p.evaluate(() => { const li = [...document.querySelectorAll('#opmModal .opm-step')].pop(); const g = li.querySelector('.opm-grip'); return g && g.classList.contains('is-auto') && !g.dataset.i && !li.querySelector('[data-opm="up"]') && /一番下にまとめて/.test(li.querySelector('.opm-menu').textContent); }));
  // 完了を取り消すと、まだの作業の並びへ戻る
  await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-chk')].pop().click()); await p.waitForTimeout(600);
  n = await names();
  ok('完了を取り消すと、済んだ作業より上へ戻る', n.indexOf(before[1]) < n.indexOf(firstName) && n[last] === firstName, n);
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();
  await b.close(); srv.close();
  console.log(fails ? fails + ' 件 FAIL' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
