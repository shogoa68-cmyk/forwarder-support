// 👥 進行管理：メンバーごとの絞り込み・「担当ごとに分ける」・「👥 負担」の表示（2026-12・ops-progress.js whoOpts／loadHtml）
// 使い方：node scripts/design-tests/ops-load-test.js（W=390 でスマホ幅・SHOT=<png> で負担の表示を撮る）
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
  const opts = await p.evaluate(() => [...document.querySelectorAll('#optWho option')].map(o => o.value + '=' + o.textContent));
  ok('① 担当の選択欄にメンバーの名前と残りの作業の数', opts.includes('m:tanaka@x.com=👤 田中（4）') && opts.includes('m:suzuki@x.com=👤 鈴木（2）') && opts.some(o => o.startsWith('none=')), opts);
  await sel('optWho', 'm:suzuki@x.com'); await p.waitForTimeout(400);
  const rs = await p.evaluate(() => [...document.querySelectorAll('#opsRoot .opt-row')].map(r => r.textContent.replace(/\s+/g, ' ')));
  ok('① 鈴木で絞ると、鈴木の作業がある案件だけ', rs.length === 2 && rs.some(t => /輸出FCL案件/.test(t)) && rs.some(t => /ベトナム向け/.test(t)), rs);
  await sel('optWho', ''); await p.waitForTimeout(300);
  await sel('optSort', 'who'); await p.waitForTimeout(400);
  const hs = await p.evaluate(() => [...document.querySelectorAll('#opsRoot .opt-who-h')].map(h => h.textContent.replace(/\s+/g, ' ').trim()));
  ok('① 並び順「担当ごとに分ける」：次の作業の担当で束ね、担当なしは最後', hs.length >= 3 && /田中/.test(hs[0]) && /鈴木/.test(hs[1]) && /担当なし/.test(hs[hs.length - 1]), hs);
  if (process.env.SHOT2) { await p.evaluate(() => { const o = document.querySelector('#optWho'); }); await p.locator('#opsRoot').screenshot({ path: process.env.SHOT2 }); }
  ok('① 見出しに件数とこの人の残りの作業', /田中 2件 · この人の残りの作業 4/.test(hs[0]), hs[0]);
  await sel('optSort', 'due'); await p.waitForTimeout(300);
  await p.evaluate(() => (document.querySelector('#opsRoot [data-opt="view"][data-v="load"]') || (document.querySelector('#opsRoot [data-opt="vmore"]').click(), document.querySelector('#opsRoot [data-opt="view"][data-v="load"]'))).click()   /* Design 63：月・系譜・負担は「ほかの見方 ▾」の中 */); await p.waitForTimeout(500);
  const t = await p.evaluate(() => [...document.querySelectorAll('#opsRoot .old-t tbody tr')].map(r => [...r.children].map(c => c.textContent.replace(/\s+/g, ' ').trim())));
  ok('② 👥 負担：人ごとの 案件・残りの作業・返事待ち・7日で済ませた', JSON.stringify(t.find(r => /田中/.test(r[0]))) === JSON.stringify(['👤 田中', '2', '4', '⚠ 1', '1', '1']) && JSON.stringify(t.find(r => /鈴木/.test(r[0]))) === JSON.stringify(['👤 鈴木', '2', '2', '', '0', '0']), t);
  ok('② 担当なしの行（— で返事待ち・済ませた数は出さない）・期限切れの多い人が上', /担当なし/.test(t[t.length - 1][0]) && t[t.length - 1][4] === '—' && /田中/.test(t[0][0]), t);
  ok('② 期限の内訳の棒（期限切れ・今日明日・7日以内・それより先）', await p.evaluate(() => { const r = [...document.querySelectorAll('#opsRoot .old-t tbody tr')].find(x => /田中/.test(x.textContent)); return ['over', 'soon', 'later'].every(c => r.querySelector('.old-stk .old-' + c)); }));
  const heat = await p.evaluate(() => { const r = [...document.querySelectorAll('#opsRoot .old-heat tbody tr')].find(x => /田中/.test(x.textContent)); return r ? [...r.querySelectorAll('td')].map(c => c.textContent.trim()) : null; });
  ok('② 今週の山：田中は 期限切れ 1・今日 1・明日 1', !!heat && heat[0] === '⚠1' && heat[1] === '1' && heat[2] === '1', heat);
  if (process.env.SHOT) await p.locator('#opsRoot .old').screenshot({ path: process.env.SHOT });
  await p.evaluate(() => [...document.querySelectorAll('#opsRoot .old-t .old-go')].find(b => /鈴木/.test(b.textContent)).click()); await p.waitForTimeout(500);
  ok('② 名前を押すと一覧へ移り、その人で絞る', await p.evaluate(() => document.getElementById('optWho') && document.getElementById('optWho').value === 'm:suzuki@x.com' && document.querySelectorAll('#opsRoot .opt-row').length === 2 && !!document.querySelector('#opsRoot [data-opt="view"][data-v="list"].is-on')));
  await p.evaluate(() => (document.querySelector('#opsRoot [data-opt="view"][data-v="load"]') || (document.querySelector('#opsRoot [data-opt="vmore"]').click(), document.querySelector('#opsRoot [data-opt="view"][data-v="load"]'))).click()   /* Design 63：月・系譜・負担は「ほかの見方 ▾」の中 */); await p.waitForTimeout(400);
  await p.evaluate(() => document.querySelector('#opsRoot .old-heat td.h-over .old-go').click()); await p.waitForTimeout(500);
  ok('② 期限切れのマスを押すと、その人の期限切れの一覧', await p.evaluate(() => document.getElementById('optWho').value === 'm:tanaka@x.com' && document.querySelectorAll('#opsRoot .opt-row').length === 1));
  ok('表示の切り替えに［👥 負担］（Design 63：「ほかの見方 ▾」の中）', await p.evaluate(() => { const m = document.querySelector('#opsRoot [data-opt="vmore"]'); if (!m) return false; m.click(); const ok = !!document.querySelector('#opsRoot .opt-vmenu [data-opt="view"][data-v="load"]'); document.querySelector('#opsRoot [data-opt="vmore"]').click(); return ok; }));
  if (W <= 600) ok('スマホ：表示の切り替えのボタンが文字を 1 行のまま', await p.evaluate(() => [...document.querySelectorAll('#opsRoot .opt-view-b')].every(b => b.getClientRects().length === 0 || b.getBoundingClientRect().height <= 50)));
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close(); await b.close(); srv.close();
  console.log(fails ? 'FAIL=' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
