// 🤝 👀 同じ案件を 2 人が同時に直しても消えない・開いている人の札・だれかが保存したら最新に
//   （2026-12・ユーザーの選択「A＋B」・js/quote/ops-merge.js／ops-presence.js／ops-progress.js save・saveJob・presOnSaved）
//   ほかの人の保存は、作り物の DB（window.__db）を書きかえて作る。Presence・broadcast は作り物のチャンネル。
//   node scripts/design-tests/ops-concurrent-test.js   （W=390 でスマホ）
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
    const ctx = await b.newContext(opts && opts.phone ? { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, locale: 'ja-JP', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' } : { viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
    if (process.env.CLASSIC) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: false, doc: false })); } catch (e) {} });
    await ctx.addInitScript(arg => {
      const missing = arg.missing;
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
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: arg.md || [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      if (arg.oc) db.ops_chat = arg.oc;
      if (arg.qc) db.quote_comments = arg.qc;
      Object.assign(db.quote_presets[0].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });
      window.__iso = iso;
      window.__db = db; window.__writes = [];
      const isLocked = r => r.locked_by && r.locked_by !== 'me@x.com' && (Date.now() - new Date(r.locked_at).getTime()) < 90000;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null };
        const api = {
          select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; }, like(k, pat) { const pre = String(pat).replace(/%$/, ''); st.filters.push(r => String(r[k] || '').startsWith(pre)); return api; },
          gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; },
          in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          upsert(o, opt) { st.op = 'insert'; st.payload = o; st.conf = opt && opt.onConflict; return api; }, insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; }, delete() { st.op = 'delete'; return api; },
          single() { st.single = true; return api; }, maybeSingle() { st.single = true; return api; },
          then(res, rej) {
            if (window.__missing.includes(t)) return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation "public.' + t + '" does not exist' } }).then(res, rej);
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert') {
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), created_by: 'me@x.com', updated_by: 'me@x.com', uploaded_by: 'me@x.com' }, JSON.parse(JSON.stringify(o))));
              if (t === 'ops_mailboxes') made.forEach(r => { if (rows.some(x => x.target === r.target)) { r.__dup = 1; } r.token = 'k7f3q9x2ab'; r.active = true; r.trusted = []; r.ai_off = false; });
              if (made.some(r => r.__dup)) return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate' } }).then(res, rej);
              if (st.conf) { const ks = st.conf.split(','); made.forEach(r => { db[t] = (db[t] || []).filter(x => !ks.every(k => x[k] === r[k])); }); }
              made.forEach(r => db[t].push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (st.op === 'delete') { data = rows.filter(r => st.filters.every(f => f(r))).map(r => ({ id: r.id })); db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)) && !(t === 'quote_presets' && isLocked(r)));   // 編集ロック中は RLS で 0 行
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              data = hit.map(r => (t === 'ops_jobs' ? JSON.parse(JSON.stringify(r)) : { id: r.id }));   // 本物の select('*') は行を丸ごと返す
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
      window.__chs = []; window.__pres = {}; window.__tracks = []; window.__sends = []; window.__removed = [];
      const mkCh = (name, cfg) => { const c = { name, cfg, hs: [], on(ev, f, cb) { c.hs.push({ ev, f: f || {}, cb }); if (typeof cb === 'function') (window.__rt = window.__rt || []).push({ f, cb }); return c; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return c; },
        track(m) { window.__tracks.push({ name, m: JSON.parse(JSON.stringify(m)) }); return Promise.resolve(); }, untrack() { window.__tracks.push({ name, m: null }); return Promise.resolve(); }, unsubscribe() {},
        send(o) { window.__sends.push({ name, o }); return Promise.resolve(); }, presenceState() { return window.__pres[name] || {}; } }; window.__chs.push(c); return c; };
      window.__fire = (name, ev, sub) => window.__chs.filter(c => c.name === name).forEach(c => c.hs.filter(h => h.ev === ev && (!sub || h.f.event === sub)).forEach(h => h.cb({})));
      const user = { email: 'me@x.com', user_metadata: { full_name: '自分' } };
      const client = {
        from: qb, rpc: (name, a) => { (window.__rpc = window.__rpc || []).push({ name, a }); if (name === 'ops_chat_handled') { const v = a && a.p_undo ? null : { by: 'me@x.com', at: new Date().toISOString(), how: 'button' }; const r = (db.ops_chat || []).find(x => x.id === (a && a.p_id)); if (r) { r.handled = v; r.urgent_ack = v; } return Promise.resolve({ data: v, error: null }); } return Promise.resolve({ data: name === 'get_my_role' ? 'admin' : (name === 'quote_acquire_lock' ? 'OK' : null), error: null }); }, channel: (n, cfg) => mkCh(n, cfg), removeChannel(c) { window.__removed.push(c && c.name); },
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } },
        storage: { from: bk => ({ upload: async (path, f) => { (window.__obj = window.__obj || []).push({ bk, path, size: f && f.size }); return { error: null }; }, remove: async ps => { window.__obj = (window.__obj || []).filter(o => !ps.includes(o.path)); return { error: null }; }, createSignedUrls: async () => ({ data: [], error: null }), download: async path => ({ data: new Blob(['x'], { type: 'application/pdf' }), error: null }), createSignedUrl: async (path, sec, o) => { (window.__signed = window.__signed || []).push({ path, dl: !!(o && o.download) }); return { data: { signedUrl: 'http://127.0.0.1:1/' + path }, error: null }; } }) },
      };
      window.supabase = { createClient: () => client };
    }, { missing: opts.missing || [], md: opts.md || [], oc: opts.oc || null, qc: opts.qc || null });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message + ' @ ' + String(e.stack).split('\n').slice(1,9).join(' | ')));
    p.setDefaultTimeout(10000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1500);
    return { ctx, p, errs };
  }





  // ---- ① 純粋な関数（ops-merge.js）----
  const OM = require(path.join(root, 'フォワーダー支援/js/quote/ops-merge.js'));
  {
    const st = () => ({ v: 1, tpl: 'exp-fcl', s: [{ id: 'a', l: 'ブッキング', d: false, due: '' }, { id: 'b', l: '書類', d: false, due: '' }, { id: 'c', l: '通関', d: false, due: '' }], dl: [{ id: 'd1', k: 'etd', d: '', g: 0 }], mx: ['m1'] });
    let b0 = st(), A = st(), B = st();
    A.s[1].d = true; A.mx.push('m2'); B.dl[0].d = '2027-01-14'; B.mx.push('m3');
    let r = OM.mergeSt(b0, B, A);
    ok('重ねる：相手の ✓ と自分の日付が両方残る', r.value.s[1].d === true && r.value.dl[0].d === '2027-01-14' && !r.conflicts.length, r.value);
    ok('重ねる：AI が入れたメールの印（mx）は両方', ['m1', 'm2', 'm3'].every(x => r.value.mx.includes(x)), r.value.mx);
    A = st(); B = st(); A.dl[0].d = '2027-01-12'; B.dl[0].d = '2027-01-14';
    r = OM.mergeSt(st(), B, A);
    ok('同じ所を違う値に → ぶつかり 1 件（既定は自分）', r.conflicts.length === 1 && r.value.dl[0].d === '2027-01-14', r);
    ok('ぶつかりで相手を選ぶ', OM.mergeSt(st(), B, A, { pick: () => 't' }).value.dl[0].d === '2027-01-12');
    A = st(); B = st(); A.s.push({ id: 'e', l: '追加A' }); B.s.splice(0, 1);
    ok('相手が足した作業は残り、自分が消した作業は消える', OM.mergeSt(st(), B, A).value.s.map(x => x.id).join(',') === 'b,c,e');
    A = st(); B = st(); A.s[2].due = '2027-01-01'; B.s.splice(2, 1);
    ok('自分が消した作業でも、相手が直していれば残す', OM.mergeSt(st(), B, A).value.s.some(x => x.id === 'c'));
    A = st(); A.s.forEach(x => { x.id = 'A' + x.id; }); A.s[0].d = true; B = st(); B.s.forEach(x => { x.id = 'B' + x.id; }); B.s[1].d = true;
    r = OM.mergeSt(null, B, A, { tpl: () => { const t = st(); t.s.forEach(x => { x.id = 'T' + x.id; }); return t; } });
    ok('まだ保存していないひな形どうし：名前で id をそろえて重ねる（作業が倍にならない）', r.value.s.length === 3 && r.value.s[0].d && r.value.s[1].d && r.value.s[0].id === 'Aa', r.value.s);
  }

  const ph = W < 600, L = ph ? '（スマホ）' : '（PC）';
  const ops = (P, id) => P.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); const v = r && r.data.fields['qf-ops']; return v ? JSON.parse(v) : null; }, id);
  // ほかの人（田中さん）が保存した、を作る
  const other = (P, id, fn) => P.evaluate(([id, fn]) => {
    const r = window.__db.quote_presets.find(x => x.id === id), o = JSON.parse(r.data.fields['qf-ops']);
    new Function('o', fn)(o);
    r.data.fields['qf-ops'] = JSON.stringify(o); r.owner_email = 'tanaka@x.com'; r.updated_at = new Date(Date.now() + 1000).toISOString();
  }, [id, fn]);
  const saved = (P, key) => P.evaluate(key => window.__chs.filter(c => c.name === 'ops-cases').forEach(c => c.hs.filter(h => h.ev === 'broadcast').forEach(h => h.cb({ payload: { key, by: 'tanaka@x.com', name: '田中' } }))), key);
  // 作業は名前で探す（済みにすると並びが変わるため）
  const iOf = (P, l) => P.evaluate(l => { const li = [...document.querySelectorAll('#opmModal .opm-step')].find(li => li.querySelector('.opm-step-l').textContent.includes(l)); return li ? li.dataset.i : null; }, l);
  const setDue = async (P, l, v) => { const i = await iOf(P, l); return P.evaluate(([i, v]) => { const e = document.querySelector('#opmModal .opm-due[data-i="' + i + '"]'); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); return !!e; }, [i, v]); };
  const stepsAll = P => P.evaluate(() => [...document.querySelectorAll('#opmModal .opm-step')].map(li => ({ l: li.querySelector('.opm-step-l').textContent, d: li.classList.contains('is-done'), fl: li.classList.contains('ui-flash') })));
  const st1 = async (P, l) => (await stepsAll(P)).find(x => x.l.includes(l)) || {};
  const sv = (o, l) => o.s.find(x => x.l.includes(l)) || {};
  const S = l => 'o.s.find(x => x.l.includes(' + JSON.stringify(l) + '))';

  const A = await open({ phone: ph });
  const P = A.p;
  const txt = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; }, sel);
  const vis = sel => P.evaluate(sel => { const e = document.querySelector(sel); return !!e && !e.hidden && !!e.getClientRects().length; }, sel);
  await P.evaluate(() => { window.__db.ops_jobs = [{ id: 'J1', kind: 'spot', title: 'スポット案件', customer: 'Y社', status: 'active', preset_id: null, created_by: 'me@x.com', updated_by: 'me@x.com', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', data: { dir: 'export', mode: '海上（FCL）', note: '' } }]; });
  await P.evaluate(() => { const b = document.querySelector('.cat-btn[aria-controls="tab-ops"]'); window.switchCategory('ops', b); }); await P.waitForTimeout(1800);
  ok('ops-merge.js・ops-presence.js が読み込まれている' + L, await P.evaluate(() => !!window.OpsMerge && !!window.OpsPresence));
  await P.evaluate(() => window.opsOpen('B1')); await P.waitForTimeout(1200);
  ok('案件を開くと ops-cases に「q:B1 を開いている」を送る' + L, await P.evaluate(() => window.__tracks.some(t => t.name === 'ops-cases' && t.m && t.m.key === 'q:B1' && t.m.email === 'me@x.com')));
  ok('ほかにだれもいなければ札は出ない' + L, !(await vis('#opmPeers')));
  // 最初の保存（ひな形 → 保存）
  await P.evaluate(() => document.querySelector('#opmModal .opm-chk[data-i="0"]').click()); await P.waitForTimeout(800);
  let o = await ops(P, 'B1');
  ok('最初の保存（ブッキング依頼を済みに）' + L, !!o && sv(o, 'ブッキング依頼').d === true, o && o.s);
  ok('保存したら「q:B1 を保存した」と知らせる（中身は送らない）' + L, await P.evaluate(() => window.__sends.some(s => s.name === 'ops-cases' && s.o.event === 'saved' && s.o.payload.key === 'q:B1' && !('st' in s.o.payload))));
  // ② A：田中さんが 3 つ目を済みにして保存 → 自分は知らずに 2 つ目の期限を入れる
  await other(P, 'B1', S('SI') + '.d = true; ' + S('SI') + '.by = "tanaka@x.com";');
  await setDue(P, 'ブッキング確定', '2027-01-20'); await P.waitForTimeout(900);
  o = await ops(P, 'B1');
  ok('A：田中さんの ✓ が消えない（以前は消えていた）' + L, sv(o, 'SI').d === true && sv(o, 'SI').by === 'tanaka@x.com', sv(o, 'SI'));
  ok('A：自分の期限も入る・自分の ✓ も残る' + L, sv(o, 'ブッキング確定').due === '2027-01-20' && sv(o, 'ブッキング依頼').d === true, o.s);
  ok('A：保存のあと、画面にも田中さんの ✓ が出る' + L, (await st1(P, 'SI')).d === true);
  // ③ 同じ欄がぶつかる → 窓で選ぶ（自分）
  await other(P, 'B1', S('ブッキング確定') + '.due = "2027-01-25";');
  await setDue(P, 'ブッキング確定', '2027-01-28'); await P.waitForTimeout(700);
  const ttl = await txt('.confirm-overlay .confirm-title');
  ok('同じ欄がぶつかると窓が出る（だれが）' + L, /田中 さんも同じところを直していました/.test(ttl), ttl);
  const rows = await P.evaluate(() => [...document.querySelectorAll('.confirm-overlay .omg-row')].map(f => f.textContent.replace(/\s+/g, ' ')));
  ok('窓に「作業「…」の期限」と両方の値' + L, rows.length === 1 && /の期限/.test(rows[0]) && rows[0].includes('2027-01-25') && rows[0].includes('2027-01-28'), rows);
  ok('既定は「あなたの値」' + L, await P.evaluate(() => document.querySelector('.confirm-overlay .omg-opt input[value="m"]').checked));
  await P.evaluate(() => document.querySelector('.confirm-overlay .btn-primary').click()); await P.waitForTimeout(800);
  ok('［選んだとおりに保存］で自分の値' + L, sv(await ops(P, 'B1'), 'ブッキング確定').due === '2027-01-28');
  // ④ ぶつかる → ［田中さんの値にそろえる］
  await other(P, 'B1', S('ブッキング確定') + '.due = "2027-02-01"; ' + S('輸出通関') + '.d = true;');
  await setDue(P, 'ブッキング確定', '2027-02-05'); await P.waitForTimeout(700);
  await P.evaluate(() => document.querySelector('.confirm-overlay .btn-cancel').click()); await P.waitForTimeout(800);
  o = await ops(P, 'B1');
  ok('［田中さんの値にそろえる］で相手の値・ほかの変更は残る' + L, sv(o, 'ブッキング確定').due === '2027-02-01' && sv(o, '輸出通関').d === true, o.s);
  ok('画面も相手の値にそろう' + L, await P.evaluate(i => document.querySelector('#opmModal .opm-due[data-i="' + i + '"]').value, await iOf(P, 'ブッキング確定')) === '2027-02-01');
  // ⑤ B：札
  await P.evaluate(() => { window.__pres['ops-cases'] = { 'me@x.com': [{ email: 'me@x.com', name: '自分', key: 'q:B1' }], 'tanaka@x.com': [{ email: 'tanaka@x.com', name: '田中', key: 'q:B1' }], 'suzuki@x.com': [{ email: 'suzuki@x.com', name: '鈴木', key: 'q:B2' }] }; window.__fire('ops-cases', 'presence', 'sync'); });
  await P.waitForTimeout(200);
  ok('B：見出しに「👀 田中 さんも開いています」（ほかの案件の人・自分は出さない）' + L, (await vis('#opmPeers')) && /👀 田中 さんも開いています/.test(await txt('#opmPeers')) && !/鈴木|自分/.test(await txt('#opmPeers')), await txt('#opmPeers'));
  await P.evaluate(() => { window.__pres['ops-cases']['suzuki@x.com'] = [{ email: 'suzuki@x.com', name: '鈴木', key: 'q:B1' }]; window.__fire('ops-cases', 'presence', 'sync'); });
  await P.waitForTimeout(200);
  ok('B：2 人なら「ほか 1 人」' + L, /ほか 1 人も開いています/.test(await txt('#opmPeers')), await txt('#opmPeers'));
  const pw = await P.evaluate(() => { const e = document.getElementById('opmPeers'), r = e.getBoundingClientRect(); return { r: r.right, w: window.innerWidth }; });
  ok('B：札が画面の右へはみ出さない' + L, pw.r <= pw.w + 1, pw);
  // ⑥ B：田中さんが保存 → 知らせで最新に
  await other(P, 'B1', S('本船出港') + '.d = true;');
  await saved(P, 'q:B1'); await P.waitForTimeout(800);
  let s = await st1(P, '本船出港');
  ok('B：知らせが来たら読み直して画面に田中さんの ✓' + L, s.d === true, s);
  ok('B：変わった作業を光らせる' + L, s.fl === true, s);
  ok('B：「↻ 田中さんが「…」を更新しました」と知らせる' + L, await P.evaluate(() => [...document.querySelectorAll('.quote-toast, .toast, [class*="toast"]')].some(e => /↻ 田中 さんが「/.test(e.textContent))));
  // ⑦ 入力中は読み直さない → 入力を終えたら読み直す
  await other(P, 'B1', S('B/L') + '.d = true;');
  const fi = await iOf(P, '請求書');
  await P.evaluate(i => document.querySelector('#opmModal .opm-due[data-i="' + i + '"]').focus(), fi);
  await saved(P, 'q:B1'); await P.waitForTimeout(600);
  ok('入力中は描き直さない（入力欄が消えない）' + L, (await st1(P, 'B/L')).d === false && await P.evaluate(i => !!document.activeElement && document.activeElement.matches('.opm-due[data-i="' + i + '"]'), fi));
  await P.evaluate(() => document.activeElement.blur()); await P.waitForTimeout(900);
  ok('入力を終えたら読み直す' + L, (await st1(P, 'B/L')).d === true);
  await other(P, 'B1', S('バンニング') + '.d = true;'); await saved(P, 'q:B2'); await P.waitForTimeout(500);
  ok('ほかの案件の知らせでは読み直さない' + L, (await st1(P, 'バンニング')).d === false);
  // ⑧ 閉じたら「開いていない」
  await P.evaluate(() => document.querySelector('#opmModal [data-opm="close"]').click()); await P.waitForTimeout(700);
  ok('閉じたら開いている案件を空に' + L, await P.evaluate(() => { const l = window.__tracks.filter(t => t.name === 'ops-cases' && t.m); return l[l.length - 1].m.key === ''; }));
  // ⑨ 見積なしの進行（ops_jobs）
  await P.evaluate(() => window.opsReloadJobs()); await P.waitForTimeout(500);
  await P.evaluate(() => window.opsOpenJobSteps('J1')); await P.waitForTimeout(1000);
  ok('進行を開くと「j:J1 を開いている」' + L, await P.evaluate(() => { const l = window.__tracks.filter(t => t.name === 'ops-cases' && t.m); return l[l.length - 1].m.key === 'j:J1'; }));
  await P.evaluate(() => document.querySelector('#opmModal .opm-chk[data-i="0"]').click()); await P.waitForTimeout(900);
  const job = () => P.evaluate(() => window.__db.ops_jobs[0]);
  let j = await job();
  ok('進行：最初の保存' + L, j.data.st && sv(j.data.st, 'ブッキング依頼').d === true, j.data.st && j.data.st.s);
  // 田中さんが基本情報のメモと 3 つ目の ✓ を保存
  await P.evaluate(() => { const r = window.__db.ops_jobs[0]; r.data = JSON.parse(JSON.stringify(r.data)); r.data.note = '田中のメモ'; r.data.st.s.find(x => x.l.includes('SI')).d = true; r.updated_by = 'tanaka@x.com'; r.updated_at = new Date(Date.now() + 2000).toISOString(); });
  await setDue(P, 'ブッキング確定', '2027-03-01'); await P.waitForTimeout(900);
  j = await job();
  if (process.env.DBG) console.log(await P.evaluate(() => ({ ov: (document.querySelector('.confirm-overlay') || {}).textContent, w: window.__writes.filter(w => w.t === 'ops_jobs') })));
  ok('進行：田中さんのメモと ✓ が消えない・自分の期限も入る' + L, j.data.note === '田中のメモ' && sv(j.data.st, 'SI').d === true && sv(j.data.st, 'ブッキング確定').due === '2027-03-01' && sv(j.data.st, 'ブッキング依頼').d === true, { note: j.data.note, s: j.data.st.s });
  await P.evaluate(() => { const r = window.__db.ops_jobs[0]; r.data = JSON.parse(JSON.stringify(r.data)); r.data.st.s.find(x => x.l.includes('輸出通関')).d = true; r.updated_at = new Date(Date.now() + 3000).toISOString(); });
  await saved(P, 'j:J1'); await P.waitForTimeout(800);
  ok('進行：知らせで読み直して田中さんの ✓' + L, (await st1(P, '輸出通関')).d === true);
  ok('ページのエラーなし' + L, !A.errs.length, A.errs);
  await A.ctx.close();
  await b.close(); srv.close();
  console.log(fails ? '❌ NG ' + fails + ' 件' : '✅ すべて OK');
  process.exit(fails ? 1 : 0);
})();
