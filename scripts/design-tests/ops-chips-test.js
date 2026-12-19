// 🔎 進行管理：いまの絞り込みをチップで見せる（2026-12・ops-progress.js chipsBar）
// 使い方：node scripts/design-tests/ops-chips-test.js（W=390 でスマホ幅・SHOT=<png> でチップを撮る）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = process.env.ROOT || path.resolve(__dirname, '../..');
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
          mk('B5', '14', '受注', '', { name: '上海向け 機械部品', customer: '株式会社サンプル商事' }),
          mk('B6', '15', '受注', '', { name: 'ベトナム向け 建材', customer: 'テスト物産' }),
        ],
        ops_jobs: [
          { id: 'J1', kind: 'spot', title: '展示会の機材 返送', customer: 'イベント社', status: 'active', updated_at: '2026-11-20T00:00:00Z', created_by: 'me@x.com', data: { dir: 'import', mode: '航空（AIR）', coreId: 'IMP2611001-00' } },
          { id: 'J2', kind: 'regular', title: '毎月の部品 定期便', customer: 'X社', status: 'active', updated_at: '2026-11-21T00:00:00Z', created_by: 'me@x.com', data: { dir: 'export', mode: '海上（LCL）', ships: [{ id: 'S1', label: '11月便', date: '2026-11-10', billed: true }, { id: 'S2', label: '12月便', date: '2026-12-08' }] } },
        ],
        ops_guides: [], ops_notes: [], ops_files: [], cp_watch_targets: [], calendar_holidays: [],
        allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }, { email: 'tanaka@x.com', role: 'member', member_no: 2 }, { email: 'suzuki@x.com', role: 'member', member_no: 3 }],
        user_profiles: [{ email: 'me@x.com', display_name: '自分' }, { email: 'tanaka@x.com', display_name: '田中' }, { email: 'suzuki@x.com', display_name: '鈴木' }],
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      Object.assign(db.quote_presets[0].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });
      Object.assign(db.quote_presets[4].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[5].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（LCL）' });
      const S = (l, o) => Object.assign({ id: 's' + Math.random().toString(36).slice(2, 8), l, d: false, at: '', by: '', due: '' }, o || {});
      const ago = new Date(Date.now() - 2 * 864e5).toISOString();
      db.quote_presets[0].data.fields['qf-ops'] = JSON.stringify({ s: [S('ブッキング', { d: true, by: 'tanaka@x.com', at: ago }), S('SI 提出', { who: 'tanaka@x.com', due: iso(-1) }), S('通関', { who: 'tanaka@x.com', due: iso(1), w: 'wait', wn: '税関' }), S('B/L', { who: 'suzuki@x.com', due: iso(3) })] });
      db.quote_presets[4].data.fields['qf-ops'] = JSON.stringify({ s: [S('ブッキング', { who: 'tanaka@x.com', due: iso(0) }), S('請求', { who: 'tanaka@x.com' })] });
      db.quote_presets[5].data.fields['qf-ops'] = JSON.stringify({ s: [S('ブッキング', { who: 'suzuki@x.com', due: iso(5), w: 'doing' }), S('通関', {})] });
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
              data = hit.map(r => JSON.parse(JSON.stringify(r)));   // select('*') のように行ぜんぶを返す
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

  const { ctx, p, errs } = await open();
  await p.evaluate(() => window.opsGoTab && window.opsGoTab('active')); await p.waitForTimeout(1200);
  const sel = (id, v) => p.evaluate(([id, v]) => { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]);
  const chips = () => p.evaluate(() => [...document.querySelectorAll('#opsRoot .opt-chip')].map(c => c.textContent.replace(/\s+/g, '')));
  const rows = () => p.evaluate(() => document.querySelectorAll('#opsRoot .opt-row').length);
  ok('絞り込みが無いときはチップを出さない', await p.evaluate(() => !document.querySelector('#opsRoot .opt-chips')));
  const n0 = await rows();
  await sel('optWho', 'm:suzuki@x.com'); await p.waitForTimeout(300);
  ok('担当で絞ると「担当：鈴木」のチップ', JSON.stringify(await chips()) === JSON.stringify(['担当：鈴木✕']), await chips());
  ok('チップが 1 つのときは［すべて解除］を出さない', await p.evaluate(() => !document.querySelector('#opsRoot .opt-chips-clr')));
  await sel('optDir', 'exp'); await p.waitForTimeout(300);
  await p.evaluate(() => { const q = document.getElementById('optQ'); q.value = 'ベトナム'; q.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(300);
  await sel('optSort', 'who'); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('#opsRoot [data-opt="src"][data-src="quote"]').click()); await p.waitForTimeout(300);
  const c2 = await chips();
  ok('種類・方向・担当・検索・並びのチップ', JSON.stringify(c2) === JSON.stringify(['種類：見積から✕', '方向：輸出✕', '担当：鈴木✕', '検索：「ベトナム」✕', '並び：担当ごとに分ける✕']), c2);
  if (process.env.SHOT) await p.locator('#opsRoot .opt-bar').evaluate(e => e.parentElement.scrollIntoView());
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT, clip: await p.evaluate(() => { const a = document.querySelector('#opsRoot .opt-tiles').getBoundingClientRect(), z = document.querySelector('#opsRoot .opt-list') || document.querySelector('#opsRoot .opt-chips'); const b2 = z.getBoundingClientRect(); return { x: 0, y: a.top + scrollY - 8, width: innerWidth, height: Math.min(b2.top + scrollY + 160, a.top + scrollY + 520) - (a.top + scrollY - 8) }; }) });
  await p.evaluate(() => document.querySelector('#opsRoot .opt-chip-q').click()); await p.waitForTimeout(300);
  ok('検索のチップの ✕ で検索の文字が消える', await p.evaluate(() => document.getElementById('optQ').value === '' && !document.querySelector('#opsRoot .opt-chip-q')));
  await p.evaluate(() => document.querySelector('#opsRoot .opt-chip-who').click()); await p.waitForTimeout(300);
  ok('担当のチップの ✕ で担当の選択が「すべて」に戻る', await p.evaluate(() => document.getElementById('optWho').value === ''));
  await p.evaluate(() => document.querySelector('#opsRoot [data-opt="f"][data-f="over"]').click()); await p.waitForTimeout(300);
  ok('数字の箱（期限切れ）を押すと「表示：期限切れ」のチップ', (await chips()).includes('表示：期限切れ✕'), await chips());
  await p.evaluate(() => document.querySelector('#opsRoot .opt-chips-clr').click()); await p.waitForTimeout(300);
  ok('［すべて解除］で全部外れて、もとの件数に戻る', await p.evaluate(() => !document.querySelector('#opsRoot .opt-chips') && document.getElementById('optSort').value === 'due' && document.getElementById('optDir').value === '') && await rows() === n0, { n0, n: await rows() });
  await sel('optWho', 'm:suzuki@x.com'); await sel('optDir', 'imp'); await p.waitForTimeout(200);
  await p.evaluate(() => document.querySelector('#opsRoot [data-opt="view"][data-v="week"]').click()); await p.waitForTimeout(400);
  ok('週の表示では効いている条件（方向）だけチップに出す', JSON.stringify(await chips()) === JSON.stringify(['方向：輸入✕']), await chips());
  if (W <= 600) ok('スマホ：チップが画面からはみ出さない', await p.evaluate(() => [...document.querySelectorAll('#opsRoot .opt-chip')].every(c => c.getBoundingClientRect().right <= innerWidth + 1)));
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close(); await b.close(); srv.close();
  console.log(fails ? 'FAIL=' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
