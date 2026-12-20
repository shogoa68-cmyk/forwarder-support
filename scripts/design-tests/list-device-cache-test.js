// ⚡ 見積一覧を端末（IndexedDB）に覚える（2026-12）：2 回目からは覚えた一覧をすぐ描き、本体は変わった案件だけ取る。ログアウトで消す。
//   偽の Supabase（案件 200 件・通信を記録）。同じブラウザの中で開き直して確かめる。
//   node scripts/design-tests/list-device-cache-test.js           （THEME=1 で Industry・W=390 でスマホ幅）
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
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html${process.env.Q||''}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0;
  const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };

  // links: [id, a, b, parent|null]  ／ 案件 P1(メイン)→S1→S2（孫）, P1→S3, P1—PEER（ただの関連）, X—Y（別の関連）
  async function mkCtx({ noParentCol = false, fillers = 0 } = {}) {
    const ctx = await b.newContext({ viewport: { width: +(process.env.W || 1400), height: 1000 }, locale: 'ja-JP' });
    if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
    await ctx.addInitScript(({ noParentCol, fillers }) => {
      try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {}
      const N = 200;
      const cell = (sv, nm, i) => { const c = Array(34).fill(''); c[1] = 'other'; c[2] = sv; c[4] = nm; c[5] = '1'; c[6] = 'CNTR'; c[7] = '1'; c[8] = 'JPY'; c[9] = 'JPY'; c[10] = String(1000 + i); c[11] = String(1200 + i); return c; };
      const mk = (id, ct) => ({ id, name: '案件' + id, status: '下書き中', customer: 'X社' + (ct % 7), created_by: 'me@x.com', owner_email: 'me@x.com', updated_at: new Date(Date.UTC(2026, 10, 1) + ct * 3600e3).toISOString(), ref: 'R-' + id, pol: 'TOKYO', pod: 'SHANGHAI', transport_mode: '海上（FCL）', data: { fields: { 'qf-ref': 'R-' + id, 'qf-customer': 'X社' + (ct % 7), 'z2Pol': 'TOKYO', 'z2Pod': 'SHANGHAI' }, _rowFormat: 'v3-mixed-rows', rows: Array.from({ length: 25 }, (_, i) => ({ _type: 'data', cells: cell('サブコン' + (i % 4), 'CHARGE' + i, i) })) } });
      const L = (id, a, b, parent, note) => ({ id, preset_a: a, preset_b: b, parent_id: parent || null, note: note || '', created_by: 'me@x.com' });
      const db = {
        quote_presets: Array.from({ length: N }, (_, i) => mk('C' + (i + 1), i)),
        quote_preset_links: [L('l1', 'C1', 'C2', 'C1', 'x'), L('l2', 'C3', 'C4', null)],
        allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }], user_profiles: [], quote_comments: [],
        master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      if (noParentCol) db.quote_preset_links.forEach(l => delete l.parent_id);
      if (location.hash === '#chg') { const r = db.quote_presets[4]; r.updated_at = new Date(Date.UTC(2026, 11, 20)).toISOString(); r.data.fields['qf-ref'] = 'R-CHANGED'; r.name = '変えた案件'; }
      window.__db = db;
      // 'a.eq.X,b.in.(P,Q)' / 'and(a.eq.X,b.eq.Y),and(...)' を解く
      const splitTop = s => { const out = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && d === 0) { out.push(cur); cur = ''; } else cur += ch; } if (cur) out.push(cur); return out; };
      const term = (t, r) => {
        const m = t.match(/^and\((.*)\)$/); if (m) return splitTop(m[1]).every(x => term(x, r));
        const k = t.match(/^([a-z_]+)\.(eq|in)\.(.*)$/); if (!k) return true;
        if (k[2] === 'eq') return r[k[1]] === k[3];
        return k[3].replace(/^\(|\)$/g, '').split(',').includes(r[k[1]]);
      };
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null, cols: '' };
        const api = {
          select(c) { st.cols = c || ''; return api; }, order() { return api; }, limit() { return api; }, not() { return api; },
          is() { return api; }, ilike() { return api; }, gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; },
          or(expr) { st.filters.push(r => splitTop(expr).some(x => term(x, r))); return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; },
          in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          upsert(o) { st.op = 'insert'; st.payload = o; return api; },
          insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; },
          delete() { st.op = 'delete'; return api; },
          single() { st.single = true; return api; }, maybeSingle() { st.single = true; return api; },
          then(res, rej) {
            const miss = { code: '42703', message: 'column quote_preset_links.parent_id does not exist' };
            const rows = (db[t] = db[t] || []);
            if (t === 'quote_preset_links' && noParentCol) {
              if (/parent_id/.test(st.cols) || (st.payload && JSON.stringify(st.payload).includes('parent_id')) || st.filters.some(f => { try { return f({ parent_id: 'q' }) && false; } catch (e) { return false; } }))
                return Promise.resolve({ data: null, error: miss }).then(res, rej);
              if (st.op === 'select' && st.__inParent) return Promise.resolve({ data: null, error: miss }).then(res, rej);
            }
            let data = null;
            if (st.op === 'insert') { const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2) }, JSON.parse(JSON.stringify(o)))); made.forEach(r => rows.push(r)); if (st.cols) data = st.single ? { id: made[0].id } : made.map(r => ({ id: r.id })); }
            else if (st.op === 'delete') { db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') { rows.filter(r => st.filters.every(f => f(r))).forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload)))); }
            else data = rows.filter(r => st.filters.every(f => f(r))).map(r => Object.assign({}, r));
            const t0 = performance.now();
            (window.__net = window.__net || []).push({ t0, table: t, op: st.op, cols: (st.cols || '').slice(0, 50), n: Array.isArray(data) ? data.length : (data ? 1 : 0), bytes: JSON.stringify(data || '').length, done: null });
            const rec = window.__net[window.__net.length - 1];
            const slow = t === 'quote_presets' && /^id,name,status/.test(st.cols) ? 1500 : 100;
            return new Promise(r => setTimeout(() => { rec.done = performance.now(); r({ data, error: null }); }, slow)).then(res, rej);
          },
        };
        const origIn = api.in; api.in = (k, vs) => { if (k === 'parent_id') st.__inParent = true; return origIn(k, vs); };
        return api;
      };
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() {} };
      const user = { email: 'me@x.com', user_metadata: { full_name: 'Me' } };
      const client = {
        from: qb, rpc: name => new Promise(r => setTimeout(r, 100)).then(() => ({ data: name === 'get_my_role' ? 'admin' : (name === 'quote_acquire_lock' ? 'OK' : null), error: null })), channel: () => ch, removeChannel() {},
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange(cb) { window.__authCb = cb; return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } },
        storage: { from: () => ({ upload: async () => ({ error: null }), remove: async () => ({ error: null }), createSignedUrls: async () => ({ data: [], error: null }) }) },
      };
      window.supabase = { createClient: () => client };
    }, { noParentCol, fillers });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    return ctx;
  }
  async function open(ctx, hash) {
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.setDefaultTimeout(10000);
    await p.goto(URL + (hash || ''), { waitUntil: 'domcontentloaded' });
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); });
    await p.waitForTimeout(300);
    await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard());
    return { p, errs };
  }
  const cards = p => p.evaluate(() => document.querySelectorAll('#qpdListWrap .cloud-card, #qpdListWrap .qpd-row').length);
  const net = p => p.evaluate(() => (window.__net || []).filter(n => n.table === 'quote_presets').map(n => ({ cols: n.cols, n: n.n, t0: n.t0, done: n.done })));
  const idbCount = p => p.evaluate(() => new Promise(res => { const q = indexedDB.open('fwdQuoteListCache', 1); q.onsuccess = () => { const db = q.result; try { const r = db.transaction('lists').objectStore('lists').count(); r.onsuccess = () => { res(r.result); db.close(); }; } catch (e) { res(-1); } }; q.onerror = () => res(-2); }));

  const ctx = await mkCtx();
  // ① 初めて：全部の本体を取る・そのあと端末に覚える
  let { p, errs } = await open(ctx);
  await p.waitForTimeout(2500);
  let n1 = await net(p);
  ok('① 初めては本体を全部取る（200 件 ÷ 40＝5 本）', n1.filter(n => n.cols === 'id,data').length === 5, n1.length);
  ok('① カードが描かれる', await cards(p) > 0, null);
  await p.waitForTimeout(3000);
  ok('① 端末に一覧を覚えた', await idbCount(p) === 1, await idbCount(p));
  ok('① 実行時エラーなし', !errs.length, errs);
  await p.close();

  // ② 開き直し：一覧の通信（1.5 秒かかる）を待たずに、覚えた一覧ですぐ描く・本体は取らない
  ({ p, errs } = await open(ctx));
  await p.waitForTimeout(700);
  let n2 = await net(p);
  const metaDone = n2.some(n => /^id,name,status/.test(n.cols) && n.done != null);
  const early = await cards(p);
  ok('② 一覧の通信が終わる前にカードが出ている', !metaDone && early > 0, { metaDone, early });
  ok('② 覚えた一覧を出している（cloudListFromDevice）', await p.evaluate(() => window.cloudListFromDevice && window.cloudListFromDevice()), null);
  await p.waitForTimeout(2500);
  n2 = await net(p);
  ok('② 本体は 1 件も取り直さない', n2.filter(n => n.cols === 'id,data').length === 0, n2.map(n => n.cols));
  ok('② 最新の一覧が届いたら、覚えた一覧の印は外れる', await p.evaluate(() => !window.cloudListFromDevice()), null);
  ok('② 全 200 件の本体がそろっている', await p.evaluate(() => { const r = window.cloudGetAllRows(); return r.length === 200 && r.every(x => x.data && x.data.fields); }), null);
  ok('② 実行時エラーなし', !errs.length, errs);
  await p.close();

  // ③ 1 件だけ変わった：その 1 件の本体だけ取る・描き直しで新しい名前が出る
  ({ p, errs } = await open(ctx, '#chg'));
  await p.waitForTimeout(3200);
  const n3 = (await net(p)).filter(n => n.cols === 'id,data');
  ok('③ 変わった 1 件だけ本体を取る', n3.length === 1 && n3[0].n === 1, n3);
  ok('③ 変わった案件の中身が新しい', await p.evaluate(() => { const r = window.cloudGetAllRows().find(x => x.id === 'C5'); return r && r.data.fields['qf-ref'] === 'R-CHANGED'; }), null);
  ok('③ 新しい中身（REF#）がカードに出る', await p.evaluate(() => document.getElementById('qpdListWrap').textContent.includes('R-CHANGED')), null);
  ok('③ 実行時エラーなし', !errs.length, errs);

  // ④ ログアウトすると端末に覚えた一覧を消す
  await p.waitForTimeout(3000);
  await p.evaluate(() => window.__authCb && window.__authCb('SIGNED_OUT', null));
  await p.waitForTimeout(500);
  ok('④ ログアウトで端末の一覧を消す', await idbCount(p) === 0, await idbCount(p));
  await p.close();
  await b.close(); srv.close();
  console.log(fails ? '失敗 ' + fails + ' 件' : 'すべて成功');
  process.exit(fails ? 1 : 0);
})();
