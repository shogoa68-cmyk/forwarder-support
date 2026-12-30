// ⛓ 作業と予定（締め切り）をドラッグでつなぐ（PC だけ・ops-progress.js lkPress／lkHover／lkDrop）
//   node scripts/design-tests/ops-dl-dnd-test.js   （W=390 でスマホ幅＝ドラッグではつながらない）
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
    const ctx = await b.newContext(Object.assign({ viewport: { width: W, height: W <= 600 ? 844 : 1000 }, locale: 'ja-JP' }, W <= 600 ? { hasTouch: true, isMobile: true } : {}));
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
          select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; }, like(k, pat) { const pre = String(pat).replace(/%$/, ''); st.filters.push(r => String(r[k] || '').startsWith(pre)); return api; },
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
        storage: { from: bk => ({ upload: async (path, f) => { (window.__obj = window.__obj || []).push({ bk, path, size: f && f.size }); return { error: null }; }, remove: async ps => { window.__obj = (window.__obj || []).filter(o => !ps.includes(o.path)); return { error: null }; }, createSignedUrls: async () => ({ data: [], error: null }), download: async path => ({ data: new Blob(['x'], { type: 'application/pdf' }), error: null }), createSignedUrl: async (path, sec, o) => { (window.__signed = window.__signed || []).push({ path, dl: !!(o && o.download) }); return { data: { signedUrl: 'http://127.0.0.1:1/' + path }, error: null }; } }) },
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
  const stepOf = (o, re) => o.s.find(s => re.test(s.l));
  // fy＝落とす高さ（0＝上の端・1＝下の端）。sel が行の中の文字なら、行（[data-dl]／[data-i]）の高さで測る
  const center = (sel, fy) => p.evaluate(([sel, fy]) => { const e = document.querySelector(sel); if (!e) return null; const row = fy == null ? e : (e.closest('.opm-tld-b, .opm-dl-row, .opm-plan-r, .opm-tlc, .opm-step') || e); row.scrollIntoView({ block: fy == null ? 'nearest' : 'center' }); const r = e.getBoundingClientRect(), R = row.getBoundingClientRect(); return { x: r.left + r.width / 2, y: fy == null ? r.top + r.height / 2 : R.top + R.height * fy }; }, [sel, fy == null ? null : fy]);
  // Design 63：つなぐのは［📅 予定］のタブ。作業＝時間の線のカード（.opm-tlc）、予定＝右の列のチェックポイント（#opmDrawer .opm-dl-row）
  const stepSel = (re) => p.evaluate(src => { const re = new RegExp(src); { const ra = document.querySelector('#opmModal [data-opm="rtall"]'); if (ra && ra.getAttribute('aria-pressed') !== 'true') ra.click(); }   /* 駅の線：たたんだ区間も開く */ const li = [...document.querySelectorAll('#opmModal .opm-tlc')].find(l => re.test(l.querySelector('.opm-tlc-l').textContent)); return li ? '#opmModal .opm-tlc[data-i="' + li.dataset.i + '"] .opm-tlc-l' : null; }, re.source);
  const planSel = (re) => p.evaluate(src => { const re = new RegExp(src); const b = [...document.querySelectorAll('#opmDrawer .opm-dl-row[data-dl]')].find(b => re.test(b.querySelector('.opm-dl-l').textContent)); return b ? '#opmDrawer .opm-dl-row[data-dl="' + b.dataset.dl + '"] .opm-dl-l' : null; }, re.source);
  const workSel = (re) => p.evaluate(src => { const re = new RegExp(src); const li = [...document.querySelectorAll('#opmModal .opm-step')].find(l => re.test(l.querySelector('.opm-step-l').textContent)); return li ? '#opmModal .opm-step[data-i="' + li.dataset.i + '"]' : null; }, re.source);
  // fy：0.25＝上半分・0.75＝下半分（作業 → ⛳：上＝前・下＝後／⛳ → 作業：上＝作業は後・下＝作業は前）
  let shotN = 0;
  async function drag(from, to, peek, fy) {
    const a = await center(from); if (!a) return null;
    await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(a.x + 4, a.y + 4); await p.mouse.move(a.x + 8, a.y + 8); await p.waitForTimeout(30);
    const z = await center(to, fy);   // 押したとき（フォーカス）に中身が動くことがあるので、つかんでから測る
    if (!z) { await p.mouse.up(); return null; }
    for (let k = 1; k <= 8; k++) { await p.mouse.move(a.x + (z.x - a.x) * k / 8, a.y + (z.y - a.y) * k / 8); await p.waitForTimeout(20); }
    const seen = peek ? await p.evaluate(() => { const m = document.querySelector('.opm-lk-mark'), t = document.querySelector('#opmModal .is-lk-tgt'); return { tip: (document.querySelector('.opm-lk-tip') || {}).textContent || '', ghost: !!document.querySelector('.opm-lk-ghost'), tgt: !!t, zone: !!document.querySelector('#opmModal .is-lk-zone'), mark: m ? m.textContent : '', markTop: !!(m && m.classList.contains('is-top')), markAft: !!(m && m.classList.contains('is-aft')), markY: m ? m.getBoundingClientRect().top : null, tgtR: t ? (r => ({ top: r.top, bottom: r.bottom }))(t.getBoundingClientRect()) : null }; }) : null;
    if (peek && process.env.SHOT) await p.screenshot({ path: process.env.SHOT.replace(/\.png$/, '') + '-' + (++shotN) + '.png' });
    await p.mouse.up(); await p.waitForTimeout(600);
    return seen;
  }

  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  if (W <= 600) {
    await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(300);
    const side = await p.evaluate(() => { const s = document.querySelector('#opmDrawer .opm-dl-list'); return !!(s && s.getClientRects().length); });
    const ps = side ? await planSel(/SI カット/) : null, ss = await stepSel(/B\/L/);
    if (ps && ss) await drag(ps, ss);
    let o = await ops(p, 'B1');
    ok('スマホ幅ではドラッグでつながない（作業カードの選択欄のまま）', !o || !stepOf(o, /B\/L/).dk, o && stepOf(o, /B\/L/));
    const sx = (o, re) => (o && stepOf(o, re)) || {};
    // ---- 指のつまみ ⠿ で運ぶ（2026-12・ユーザー「つまみを作って動かせるように」） ----
    await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(300);
    const cdp = await ctx.newCDPSession(p);
    const T = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const tlc = re => p.evaluate(src => { const re = new RegExp(src); const li = [...document.querySelectorAll('#opmModal .opm-tlc')].find(l => re.test(l.querySelector('.opm-tlc-l').textContent)); return li ? '#opmModal .opm-tlc[data-i="' + li.dataset.i + '"]' : null; }, re.source);
    const tld = re => p.evaluate(src => { const re = new RegExp(src); const b = [...document.querySelectorAll('#opmModal .opm-tld')].find(b => re.test(b.querySelector('.opm-tld-l').textContent)); return b ? '#opmModal .opm-tld[data-dl="' + b.dataset.dl + '"] .opm-tld-b' : null; }, re.source);
    const pos = (sel, fy) => p.evaluate(([sel, fy]) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * fy, top: r.top, bottom: r.bottom }; }, [sel, fy]);
    let shotN = 0;
    async function tdrag(from, toSel, fy, peek) {   // from＝つかむ所の位置、toSel を押さえたあとに測って運ぶ
      await T('touchStart', from.x, from.y); await p.waitForTimeout(30);
      await T('touchMove', from.x - 3, from.y + 6); await T('touchMove', from.x - 6, from.y + 12); await p.waitForTimeout(30);
      const z = await pos(toSel, fy);
      for (let k = 1; k <= 8; k++) { await T('touchMove', from.x + (z.x - from.x) * k / 8, from.y + (z.y - from.y) * k / 8); await p.waitForTimeout(25); }
      const seen = peek ? await p.evaluate(() => { const t = document.querySelector('.opm-lk-tip'), m = document.querySelector('.opm-lk-mark'), g = document.querySelector('.opm-lk-ghost'); return { tip: t ? t.textContent : '', tipTouch: !!(t && t.classList.contains('is-touch')), tipR: t ? (r => ({ top: r.top, bottom: r.bottom, left: r.left, right: r.right }))(t.getBoundingClientRect()) : null, mark: m ? m.textContent : '', ghostR: g ? (r => ({ top: r.top, bottom: r.bottom }))(g.getBoundingClientRect()) : null }; }) : null;
      if (peek) seen.z = z;
      if (peek && process.env.SHOT) await p.screenshot({ path: process.env.SHOT.replace(/\.png$/, '') + '-phone-' + (++shotN) + '.png' });
      await T('touchEnd'); await p.waitForTimeout(500);
      return seen;
    }
    const gsel = (await tlc(/請求書/)) + ' .opm-tlc-grip';
    ok('指の端末：作業カードにつまみ ⠿ が出る', await p.evaluate(s => { const g = document.querySelector(s); return !!g && g.getClientRects().length > 0 && getComputedStyle(g).touchAction === 'none'; }, gsel));
    // カードの名前の所を指で動かしても、つながない（スクロールのまま）
    const nm = await pos((await tlc(/請求書/)) + ' .opm-tlc-l', 0.5);
    await T('touchStart', nm.x, nm.y); for (let k = 1; k <= 6; k++) { await T('touchMove', nm.x, nm.y - k * 20); await p.waitForTimeout(20); } await T('touchEnd'); await p.waitForTimeout(300);
    o = await ops(p, 'B1');
    ok('つまみ以外を指で動かしても、つながない', !sx(o, /請求書/).dk && await p.evaluate(() => !document.querySelector('.opm-lk-ghost')), sx(o, /請求書/));
    // つまみ → ETD の帯の下半分＝後（本船出港はすぐ上にある）
    await p.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center' }), await tld(/ETD/));
    let g0 = await pos((await tlc(/本船出港/)) + ' .opm-tlc-grip', 0.5);
    let seen = await tdrag(g0, await tld(/ETD/), 0.8, true);
    ok('運んでいる間：説明は画面の端に横長（指で隠れない）・「ETD の後」', seen && seen.tipTouch && /ETD.*の後/.test(seen.tip) && (seen.tipR.bottom < seen.z.y - 20 || seen.tipR.top > seen.z.y + 20), seen);
    ok('運んでいる間：影の札は指より上・入る場所の札が出る', seen && seen.ghostR && seen.ghostR.bottom < seen.z.y && /後/.test(seen.mark), seen);
    o = await ops(p, 'B1');
    const etd = (o ? o.dl : []).find(d => d.k === 'etd') || {};
    ok('つまみで ⛳ の下半分へ＝後でつながる', sx(o, /本船出港/).dk === etd.id && sx(o, /本船出港/).dkp === 'after', sx(o, /本船出港/));
    // つまみ → CY カットの上半分＝前（バンニングはもとから CY カットの前 → 下半分で後 → 上半分で前に戻す）
    await p.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center' }), await tld(/CY カット/));
    g0 = await pos((await tlc(/バンニング/)) + ' .opm-tlc-grip', 0.5);
    seen = await tdrag(g0, await tld(/CY カット/), 0.85, true);
    o = await ops(p, 'B1');
    const cyc = ((o ? o.dl : []).find(d => d.k === 'cy_cut') || {}).id;
    ok('前につながった作業を ⛳ の下半分へ＝後に変わる', sx(o, /バンニング/).dk === cyc && sx(o, /バンニング/).dkp === 'after', { s: sx(o, /バンニング/), seen });
    await p.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center' }), await tld(/CY カット/));
    g0 = await pos((await tlc(/バンニング/)) + ' .opm-tlc-grip', 0.5);
    seen = await tdrag(g0, await tld(/CY カット/), 0.15, true);
    o = await ops(p, 'B1');
    ok('つまみで ⛳ の上半分へ＝前に戻る', sx(o, /バンニング/).dk === cyc && !sx(o, /バンニング/).dkp, { s: sx(o, /バンニング/), seen });
    // 画面の下の端で止めると、自動でスクロールする
    await p.evaluate(() => { const b = document.querySelector('#opmModal .opm-body'); b.scrollTop = 0; });
    const g1 = await p.evaluate(() => { const g = [...document.querySelectorAll('#opmModal .opm-tlc-grip')].map(g => g.getBoundingClientRect()).find(r => r.width && r.top > 120 && r.bottom < innerHeight - 200); return g && { x: g.left + g.width / 2, y: g.top + g.height / 2 }; });
    const box = await p.evaluate(() => { const r = document.querySelector('#opmModal .opm-body').getBoundingClientRect(); return { top: r.top, bottom: Math.min(r.bottom, innerHeight) }; });
    await T('touchStart', g1.x, g1.y); await T('touchMove', g1.x, g1.y + 8); await T('touchMove', g1.x, box.bottom - 20); await p.waitForTimeout(700);
    const sc = await p.evaluate(() => document.querySelector('#opmModal .opm-body').scrollTop);
    await T('touchEnd'); await p.waitForTimeout(400);
    ok('下の端で止めると自動でスクロールする', sc > 60, sc);
    ok('運び終わると、影の札・説明・線は片づく', await p.evaluate(() => !document.querySelector('.opm-lk-ghost') && !document.querySelector('.opm-lk-tip') && !document.querySelector('.opm-lk-mark') && !document.body.classList.contains('opm-lk-dragging')));
    ok('ページのエラーなし', errs.length === 0, errs);
    await b.close(); srv.close(); console.log(fails ? `\n${fails} FAIL` : '\nALL PASS'); process.exit(fails ? 1 : 0);
  }
  // 予定に日付を入れる（CY カット＝5 日後）
  await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(300);
  const d5 = await iso(5);
  const cyIdx = await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-dl-row')].findIndex(r => /^CY カット/.test(r.querySelector('.opm-dl-l').textContent)));
  await setv('#opmModal .opm-dl-d[data-i="' + cyIdx + '"]', d5); await p.waitForTimeout(600);
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(300);   // 最後に予定を見ていたので予定のタブで開くが、念のため
  let o = await ops(p, 'B1');
  const cy = o.dl.find(d => d.k === 'cy_cut'), si = o.dl.find(d => d.k === 'si_cut');
  ok('はじめは「輸出通関」はどの予定ともつながっていない', !stepOf(o, /輸出通関/).dk, stepOf(o, /輸出通関/));

  // ① 作業（⠿）→ 予定
  const ord00 = JSON.stringify(o.s.map(s => s.l));
  let seen = await drag(await stepSel(/輸出通関/), await planSel(/CY カット/), true, 0.25);
  ok('運んでいる間：影の札・落とす先の青い枠・予定の箱の点線が出る', seen && seen.ghost && seen.tgt && seen.zone, seen);
  ok('落とす前に「CY カット の前にします・期限も M/D」と教える', seen && /CY カット/.test(seen.tip) && /の前/.test(seen.tip) && /にします/.test(seen.tip) && /期限/.test(seen.tip), seen);
  o = await ops(p, 'B1');
  ok('作業 → 予定：落とすとつながり、作業の期限が予定の日付になる', stepOf(o, /輸出通関/).dk === cy.id && stepOf(o, /輸出通関/).due === d5, stepOf(o, /輸出通関/));
  ok('影の札・説明は片づく', await p.evaluate(() => !document.querySelector('.opm-lk-ghost') && !document.querySelector('.opm-lk-tip') && !document.body.classList.contains('opm-lk-dragging')));
  ok('［元に戻す］の帯が出る', await p.evaluate(() => { const b = document.querySelector('#opmModal .opm-lk-undo'); return !!b && !b.hidden && /輸出通関/.test(b.textContent) && /CY カット/.test(b.textContent); }));
  ok('つながった作業が黄色く光る', await p.evaluate(() => document.querySelectorAll('#opmModal .opm-tlc.is-lk-hi').length >= 2 && !!document.querySelector('#opmDrawer .opm-dl-row.is-lk-hi')));
  ok('並べ替えは起きていない（つなぐだけ）', JSON.stringify(o.s.map(s => s.l)) === ord00, o.s.map(s => s.l));
  await click(p, '#opmModal .opm-lk-undo-b'); await p.waitForTimeout(600);
  o = await ops(p, 'B1');
  ok('［元に戻す］でつなぐ前に戻る（つなぎも期限も）', !stepOf(o, /輸出通関/).dk && !stepOf(o, /輸出通関/).due, stepOf(o, /輸出通関/));
  ok('戻したら帯は消える', await p.evaluate(() => { const b = document.querySelector('#opmModal .opm-lk-undo'); return !b || b.hidden; }));

  // ② 予定 → 作業（日付が未定の SI カット → 期限のない B/L）
  seen = await drag(await planSel(/SI カット/), await stepSel(/B\/L/), true, 0.75);
  ok('予定 → 作業：運んでいる間に作業の行が青く・説明が出る', seen && seen.tgt && /SI カット/.test(seen.tip), seen);
  o = await ops(p, 'B1');
  ok('予定 → 作業：落とすとつながる', stepOf(o, /B\/L/).dk === si.id, stepOf(o, /B\/L/));
  ok('運んだあとも予定のタブのまま（ほかへ移らない）', await p.evaluate(() => document.querySelector('#opmTabs .opm-tab.is-on').dataset.v === 'plan'));

  // ③ 期限で自動に並ぶ作業（📅）も、つなぐためにつかめる：CY カットにつながったバンニングを、未定の VGM カットへ
  const vgm = o.dl.find(d => d.k === 'vgm_cut');
  const vanSel = await stepSel(/バンニング/);
  ok('バンニングは CY カットとつながっている', !!vanSel && stepOf(o, /バンニング/).dk === cy.id, stepOf(o, /バンニング/));
  seen = await drag(vanSel, await planSel(/VGM カット/), true, 0.25);
  ok('つなぎ替えのときは「いまの CY カットからつなぎ替えます」と教える', seen && /つなぎ替え/.test(seen.tip), seen);
  o = await ops(p, 'B1');
  ok('📅 の作業もつなげる・未定の予定に作業の期限が入る', stepOf(o, /バンニング/).dk === vgm.id && o.dl.find(d => d.id === vgm.id).d === d5, { s: stepOf(o, /バンニング/), vgm: o.dl.find(d => d.id === vgm.id) });

  // ④ ちょっと押しただけ（動かさない）はつながない・並べ替え（⠿ を作業の中で動かす）は今までどおり
  const before = JSON.stringify((await ops(p, 'B1')).s.map(s => s.dk || ''));
  const pc = await center(await planSel(/ETD/)); await p.mouse.move(pc.x, pc.y); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(400);
  ok('予定の行を押しただけでは何もつながない', JSON.stringify((await ops(p, 'B1')).s.map(s => s.dk || '')) === before);
  await click(p, '#opmTabs [data-v="work"]'); await p.waitForTimeout(400);   // 並べ替えは作業のタブの ⠿ で
  const ord0 = (await ops(p, 'B1')).s.map(s => s.l);
  await drag((await workSel(/請求書/)) + ' .opm-grip', await workSel(/ブッキング確定/));
  const ord1 = (await ops(p, 'B1')).s.map(s => s.l);
  ok('⠿ を作業の中で動かすと、並べ替えになる（今までどおり）', ord1.indexOf('請求書の発行') < ord0.indexOf('請求書の発行') && !stepOf(await ops(p, 'B1'), /請求書/).dk, { ord0, ord1 });
  // ⑥ 落とす位置で前／後（2026-12）
  await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(400);
  o = await ops(p, 'B1');
  ok('予定 → 作業の下半分：作業は「前」（後の印は付かない）', stepOf(o, /B\/L/).dk === si.id && !stepOf(o, /B\/L/).dkp, stepOf(o, /B\/L/));
  // 作業 → チェックポイントの下半分＝後
  seen = await drag(await stepSel(/請求書/), await planSel(/ETD/), true, 0.75);
  ok('下半分：説明が「ETD の後」・入る場所の線は下の端・紫', seen && /ETD.*の後/.test(seen.tip) && !seen.markTop && seen.markAft && /後/.test(seen.mark) && seen.markY > (seen.tgtR.top + seen.tgtR.bottom) / 2, seen);
  ok('説明に「前にするには少し上へ」', seen && /「前」にするには、少し上へ/.test(seen.tip), seen && seen.tip);
  o = await ops(p, 'B1');
  const etd = o.dl.find(d => d.k === 'etd');
  ok('下半分に落とすと「後」でつながる（期限はそろえない）', stepOf(o, /請求書/).dk === etd.id && stepOf(o, /請求書/).dkp === 'after' && !stepOf(o, /請求書/).due, stepOf(o, /請求書/));
  ok('［元に戻す］の帯に「ETD の後にしました」', await p.evaluate(() => /ETD.*の後にしました/.test((document.querySelector('#opmModal .opm-lk-undo') || {}).textContent || '')));
  ok('時間の線でも ETD の後ろに並ぶ', await p.evaluate(() => { const L = [...document.querySelectorAll('#opmModal .opm-tl .opm-tld, #opmModal .opm-tl .opm-tlc')]; const a = L.findIndex(e => e.classList.contains('opm-tld') && /ETD/.test(e.textContent)), b = L.findIndex(e => e.classList.contains('opm-tlc') && /請求書/.test(e.textContent)); return a >= 0 && b > a; }));
  // 同じチェックポイントの上半分へ＝後 → 前に変える
  seen = await drag(await stepSel(/請求書/), await planSel(/ETD/), true, 0.25);
  ok('上半分：説明が「ETD の前」・「いまは後です。前に変えます」・線は上の端・青', seen && /ETD.*の前/.test(seen.tip) && /いまは「後」/.test(seen.tip) && seen.markTop && !seen.markAft && seen.markY < (seen.tgtR.top + seen.tgtR.bottom) / 2, seen);
  o = await ops(p, 'B1');
  ok('後 → 前に変わる', stepOf(o, /請求書/).dk === etd.id && !stepOf(o, /請求書/).dkp, stepOf(o, /請求書/));
  // 同じ側にもう一度＝何もしない
  seen = await drag(await stepSel(/請求書/), await planSel(/ETD/), true, 0.25);
  ok('同じ側にもう一度：「もう ETD の前です」で変わらない', seen && /もう.*ETD.*の前/.test(seen.tip) && !stepOf(await ops(p, 'B1'), /請求書/).dkp, seen && seen.tip);
  // 時間の線の ⛳（左）にも落とせる：下半分＝後
  const tld = re => p.evaluate(src => { const re = new RegExp(src); const b = [...document.querySelectorAll('#opmModal .opm-tld')].find(b => re.test(b.querySelector('.opm-tld-l').textContent)); return b ? '#opmModal .opm-tld[data-dl="' + b.dataset.dl + '"] .opm-tld-b' : null; }, re.source);
  seen = await drag(await stepSel(/本船出港/), await tld(/VGM カット/), true, 0.75);
  ok('時間の線の ⛳ にも落とせる（説明・線が出る）', seen && seen.tgt && /VGM カット.*の後/.test(seen.tip) && /後/.test(seen.mark), seen);
  o = await ops(p, 'B1');
  ok('時間の線の ⛳ の下半分＝後でつながる', stepOf(o, /本船出港/).dk === vgm.id && stepOf(o, /本船出港/).dkp === 'after', stepOf(o, /本船出港/));
  // 予定 → 作業の上半分＝作業は「後」
  seen = await drag(await planSel(/CY オープン/), await stepSel(/ブッキング確定/), true, 0.25);
  ok('予定 → 作業の上半分：線は作業の上の端・「作業は後」', seen && seen.markTop && /作業は「後」/.test(seen.mark) && /CY オープン.*の後/.test(seen.tip), seen);
  o = await ops(p, 'B1');
  ok('予定 → 作業の上半分：作業は「後」でつながる', stepOf(o, /ブッキング確定/).dkp === 'after' && stepOf(o, /ブッキング確定/).dk === o.dl.find(d => d.k === 'cy_open').id, stepOf(o, /ブッキング確定/));
  ok('線・説明は片づく', await p.evaluate(() => !document.querySelector('.opm-lk-mark') && !document.querySelector('.opm-lk-tip')));

  // ⑤ Esc で取り消し
  await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(400);
  const a = await center(await planSel(/ETD/)), z = await center(await stepSel(/輸出通関/));
  await p.mouse.move(a.x, a.y); await p.mouse.down(); for (let k = 1; k <= 6; k++) { await p.mouse.move(a.x + (z.x - a.x) * k / 6, a.y + (z.y - a.y) * k / 6); await p.waitForTimeout(20); }
  await p.keyboard.press('Escape'); await p.mouse.up(); await p.waitForTimeout(400);
  const escR = { dk: stepOf(await ops(p, 'B1'), /輸出通関/).dk || '', open: await p.evaluate(() => { const m = document.getElementById('opmModal'); return !!m && !m.hidden && getComputedStyle(m).display !== 'none'; }), ghost: await p.evaluate(() => !!document.querySelector('.opm-lk-ghost')) };
  ok('Esc を押すと取り消し（つながない・チェックリストは閉じない）', !escR.dk && escR.open && !escR.ghost, escR);

  ok('ページのエラーなし', errs.length === 0, errs);
  await b.close(); srv.close();
  console.log(fails ? `\n${fails} FAIL` : '\nALL PASS'); process.exit(fails ? 1 : 0);
})();
