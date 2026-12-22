// 🚢 船会社のスケジュール遵守率（ops-progress.js の origStamp／opsSchedRecords・js/quote/ops-sched-rel.js・統計「🚢 船会社の遵守率」）
//   作業カードの ETD・ETA に「オリジナル」を控える・日付を直しても変わらない・［オリジナルを今の日付にする］・
//   変更履歴からオリジナルを拾う・COLINS の実績／作業の済みを実際の日にする・前後 1 日・同じ本船は 1 回・航空と推定は数えない・統計の表示。
//   node scripts/design-tests/sched-rel-test.js   （W=390 でスマホ幅・SHOT=<png> で統計の画面・SHOT2=<png> で作業カードの予定を撮る）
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
    if (opts.nowatch) await ctx.addInitScript(() => { window.__nowatch = 1; });
    if (process.env.CLASSIC) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: false, doc: false })); } catch (e) {} });
    await ctx.addInitScript(() => {
      try { localStorage.setItem('fwd.uiMode', 'detail');  } catch (e) {}
      const iso = d => { const t = new Date(); t.setDate(t.getDate() + d); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
      const mk = (id, ct, status, follower, extra) => Object.assign({
        id, name: '案件' + id, status, customer: 'X社', created_by: 'tanaka@x.com', owner_email: 'tanaka@x.com',
        updated_at: '2026-11-' + ct + 'T00:00:00Z', ref: 'R-' + id,
        data: { fields: Object.assign({ 'qf-ref': 'R-' + id, 'qf-status': status }, follower ? { 'qf-follower': follower } : {}), rows: [] },
      }, extra || {});
      const st = (tpl, dl, s) => JSON.stringify({ tpl, s: s || [], dl });
      const add = (id, name, dir, mode, ops, keys, extra) => { const r = mk(id, '14', '受注', '', Object.assign({ name }, extra || {})); Object.assign(r.data.fields, { 'cond-direction': dir, 'cond-mode': mode }, ops ? { 'qf-ops': ops } : {}, keys ? { 'qf-cp-keys': JSON.stringify(keys) } : {}); return r; };
      const ONE = { 1: { cr: 'ONE', vs: 'ONE HARMONY 012E' } };
      const db = {
        quote_presets: [
          // 輸出：オリジナル 11/20 → 今 11/23、COLINS の出港実績 11/22 → +2 日（遅れ）
          add('B1', '輸出ONE', 'export', '海上（FCL）', st('exp-fcl', [{ id: 'd1', k: 'etd', d: '2026-11-23', o: '2026-11-20' }], [{ id: 's1', l: '本船出港', d: false, dk: 'd1' }]), ONE),
          // 同じ本船・同じオリジナル → 1 回と数える
          add('B9', '輸出ONE（同じ本船）', 'export', '海上（FCL）', st('exp-fcl', [{ id: 'd1', k: 'etd', d: '2026-11-23', o: '2026-11-20' }]), ONE),
          // 輸入：作業カードに控えが無い → 変更履歴（11/9 → 11/10）からオリジナル 11/9、実績 11/10 → +1 日（遵守）
          add('B5', '輸入ONE', 'import', '海上（FCL）', st('imp-fcl', [{ id: 'd5', k: 'eta', d: '2026-11-10' }]), ONE),
          // 実績なし・作業が済み → 最後の予定日を実際とする（オリジナル 11/18＝遵守）
          add('B10', '輸出EVERGREEN', 'export', '海上（LCL）', st('exp-lcl', [{ id: 'd1', k: 'etd', d: '2026-11-18', o: '2026-11-18' }], [{ id: 's1', l: '本船出港', d: true, dk: 'd1' }]), { 1: { cr: 'Evergreen' } }),
          // 推定（この仕組みの前から）・履歴なし → 数えない
          add('B11', '古い案件', 'export', '海上（FCL）', st('exp-fcl', [{ id: 'd1', k: 'etd', d: '2026-11-15', o: '2026-11-15', oq: 1 }], [{ id: 's1', l: '本船出港', d: true, dk: 'd1' }]), ONE),
          // 航空は数えない
          add('B12', '航空', 'export', '航空（AIR）', st('exp-air', [{ id: 'd1', k: 'etd', d: '2026-11-18', o: '2026-11-10' }], [{ id: 's1', l: '搭載・出発', d: true, dk: 'd1' }])),
          // まだ出港していない
          add('B13', '輸出まだ', 'export', '海上（FCL）', st('exp-fcl', [{ id: 'd1', k: 'etd', d: '2099-01-10', o: '2099-01-05' }]), ONE),
          // カードで日付を入れる試験用（まだ保存していない）
          add('B20', '新しい輸出', 'export', '海上（FCL）', null, ONE),
        ],
        allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }],
        user_profiles: [{ email: 'me@x.com', display_name: '自分' }],
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
        ops_change_log: [{ id: 'h1', target: 'q:B5', kind: 'edit', item: '📅 ETA（入港予定日）', v_from: '11/9', v_to: '11/10', created_at: '2026-11-05T01:00:00Z' }],
        ops_jobs: [],
      };
      const V = (k, val) => ({ k, scope: 's', label: 'l', val, cat: 'date' });
      db.cp_watch_targets = [
        { preset_id: 'B1', source: 'case', direction: 'export', trace: true, snapshot: [V('v:A|1:pol:atd', '2026-11-22 14:05')] },
        { preset_id: 'B9', source: 'case', direction: 'export', trace: true, snapshot: [V('v:A|1:pol:atd', '2026-11-22 14:05')] },
        { preset_id: 'B5', source: 'case', direction: 'import', trace: true, snapshot: [V('v:B|2:pod:ata', '2026-11-10 06:30')] },
      ];
      window.__iso = iso;
            window.__iso = iso;
      window.__db = db; window.__writes = [];
      const isLocked = r => r.locked_by && r.locked_by !== 'me@x.com' && (Date.now() - new Date(r.locked_at).getTime()) < 90000;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null };
        const api = {
          select() { return api; }, like() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; },
          gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; },
          in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          upsert(o) { st.op = 'insert'; st.payload = o; return api; }, insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; }, delete() { st.op = 'delete'; return api; },
          single() { st.single = true; return api; }, maybeSingle() { st.single = true; return api; },
          then(res, rej) {
            if (t === 'cp_watch_targets' && !db[t]) return Promise.resolve({ data: null, error: { code: 'PGRST205', message: 'Could not find the table cp_watch_targets' } }).then(res, rej);
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert') {
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, JSON.parse(JSON.stringify(o))));
              made.forEach(r => rows.push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (st.op === 'delete') { db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)) && !(t === 'quote_presets' && isLocked(r)));   // 編集ロック中は RLS で 0 行
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              data = t === 'ops_jobs' ? hit.map(r => JSON.parse(JSON.stringify(r))) : hit.map(r => ({ id: r.id }));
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


  const ops = (p, id) => p.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); const v = r && r.data.fields['qf-ops']; return v ? JSON.parse(v) : null; }, id);
  const { ctx, p, errs } = await open();
  await p.evaluate(() => window.lazyLoad && window.lazyLoad('ops')); await p.waitForTimeout(800);

  // ① 純粋な引き継ぎ
  const st1 = await p.evaluate(() => {
    const a = window.opsOrigStamp({ dl: [{ id: 'x', k: 'etd', d: '2026-12-20' }, { id: 'y', k: 'cy_cut', d: '2026-12-18' }] }, null);
    const b = window.opsOrigStamp({ dl: [{ id: 'x', k: 'etd', d: '2026-12-23' }] }, a);
    const c = window.opsOrigStamp({ dl: [{ id: 'x', k: 'etd', d: '2026-12-23' }] }, { dl: [{ id: 'x', k: 'etd', d: '2026-12-21' }] });
    return { a: a.dl.map(x => x.o || ''), b: b.dl[0].o, c: [c.dl[0].o, c.dl[0].oq] };
  });
  ok('初めて入った ETD をオリジナルにする（CY カットなどは控えない）', st1.a[0] === '2026-12-20' && st1.a[1] === '', st1);
  ok('日付を直してもオリジナルは前の保存から引き継ぐ', st1.b === '2026-12-20', st1);
  ok('この仕組みより前からあった日付は「推定」の印', st1.c[0] === '2026-12-21' && st1.c[1] === 1, st1);

  // ② 作業カードで日付を入れる → 直す
  await p.evaluate(() => window.opsOpen('B20')); await p.waitForTimeout(500);
  await p.evaluate(() => { const b = document.querySelector('#opmModal [data-opm="dltoggle"]'); b && b.click(); }); await p.waitForTimeout(300);   // 📅 予定の編集を開く
  const setD = (v) => p.evaluate(v => { const e = [...document.querySelectorAll('#opmModal .opm-dl-d')].find(e => /ETD/.test(e.getAttribute('aria-label') || '')); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
  await setD('2026-12-20'); await p.waitForTimeout(700);
  let o20 = await ops(p, 'B20'); let e20 = o20 && o20.dl.find(x => x.k === 'etd');
  ok('カードで ETD を入れるとオリジナルを控える', !!e20 && e20.o === '2026-12-20' && !e20.oq, e20);
  await setD('2026-12-23'); await p.waitForTimeout(700);
  o20 = await ops(p, 'B20'); e20 = o20 && o20.dl.find(x => x.k === 'etd');
  ok('日付を直してもオリジナルは 12/20 のまま', !!e20 && e20.d === '2026-12-23' && e20.o === '2026-12-20', e20);
  const lbl = await p.evaluate(() => { const e = [...document.querySelectorAll('#opmModal .opm-dl-orig')]; return e.map(x => x.textContent); });
  ok('締め切りの行に「オリジナル 12/20・+3日」', lbl.some(t => /オリジナル 12\/20・\+3日/.test(t)), lbl);
  if (process.env.SHOT2) await p.screenshot({ path: process.env.SHOT2 });
  await setD('2026-12-24'); await p.waitForTimeout(700);
  const hist = await p.evaluate(() => window.__db.ops_change_log.filter(x => x.target === 'q:B20').map(x => x.v_from + '→' + x.v_to));
  ok('変更は 🕘 変更履歴に残る', hist.includes('12/20→12/23') && hist.includes('12/23→12/24'), hist);
  const mi = await p.evaluate(() => { const m = document.querySelector('#opmModal [data-opm="dlorig"]'); return m ? m.textContent : ''; });
  ok('［⋯］に「オリジナルを今の日付（12/24）にする」', /オリジナルを今の日付（12\/24）にする/.test(mi), mi);
  await p.evaluate(() => document.querySelector('#opmModal [data-opm="dlorig"]').click()); await p.waitForTimeout(700);
  o20 = await ops(p, 'B20'); e20 = o20 && o20.dl.find(x => x.k === 'etd');
  ok('押すとオリジナルが 12/24 になる', !!e20 && e20.o === '2026-12-24', e20);
  await p.evaluate(() => { const x = document.querySelector('#opmModal [data-opm="close"]'); x && x.click(); }); await p.waitForTimeout(200);

  // ③ 集計
  const R = await p.evaluate(async () => { const d = await window.opsSchedRecords({ force: true }); const a = window.schedRelAgg(d.recs, { period: 'all', dir: 'all' }); return { recs: d.recs.map(r => [r.id, r.k, r.carrier, r.orig, r.origSrc, r.act, r.actSrc]), a: JSON.parse(JSON.stringify(a, (k, v) => k === 'recs' ? undefined : v)) }; });
  const one = R.a.rows.find(g => g.carrier === 'ONE'), ev = R.a.rows.find(g => /evergreen/i.test(g.carrier));
  ok('変更履歴からオリジナルを拾う（B5 → 11/9）', R.recs.some(r => r[0] === 'B5' && r[3] === '2026-11-09' && r[4] === 'log'), R.recs);
  ok('COLINS の実績を実際の日にする', R.recs.some(r => r[0] === 'B1' && r[5] === '2026-11-22' && r[6] === 'colins'), R.recs);
  ok('作業が済みなら最後の予定日を実際の日にする', R.recs.some(r => r[0] === 'B10' && r[5] === '2026-11-18' && r[6] === 'done'), R.recs);
  ok('航空は数えない', !R.recs.some(r => r[0] === 'B12'), R.recs);
  ok('ONE：出港 1 件（同じ本船は 1 回）・+2 日＝遅れ', !!one && one.etd.n === 1 && one.etd.late === 1 && one.etd.rate === 0 && one.etd.lateAvg === 2, one);
  ok('ONE：入港 1 件・+1 日＝遵守（前後 1 日）', !!one && one.eta.n === 1 && one.eta.on === 1 && one.eta.rate === 100, one);
  ok('Evergreen：出港 1 件・遵守', !!ev && ev.etd.n === 1 && ev.etd.rate === 100, ev);
  ok('件数が 5 未満は参考（few）', !!one && one.few === true, one);
  ok('推定だけ（履歴なし）はオリジナル不明・まだの便は待ち', R.a.noOrig >= 1 && R.a.pending >= 1, R.a);
  const R2 = await p.evaluate(async () => { const d = await window.opsSchedRecords(); return window.schedRelAgg(d.recs, { period: 'all', dir: 'import' }).rows.map(g => [g.carrier, g.etd.n, g.eta.n]); });
  ok('輸入だけに絞る', R2.length === 1 && R2[0][0] === 'ONE' && R2[0][1] === 0 && R2[0][2] === 1, R2);
  const early = await p.evaluate(() => window.schedRelAgg([{ k: 'etd', carrier: 'X', orig: '2026-11-20', act: '2026-11-17', target: 't', leg: '', dir: 'export' }], {}).rows[0].etd);
  ok('1 日より早いのも外れ（早すぎ）', early.early === 1 && early.rate === 0, early);

  // ④ 統計の画面
  await p.evaluate(() => { if (window.switchTab) window.switchTab('stats'); }); await p.waitForTimeout(800);
  if (W <= 600) {   // スマホは「集計を選ぶ」のシートから
    await p.evaluate(() => { const b = document.querySelector('[data-go]') && document.getElementById('smPick'); b && b.click(); }); await p.waitForTimeout(300);
    const has = await p.evaluate(() => { const b = document.querySelector('#smSheet [data-pane="schedrel"]'); if (b) b.click(); return !!b; });
    ok('スマホ：集計を選ぶシートに「船会社の遵守率」', has);
    await p.waitForTimeout(1500);
  } else await p.evaluate(() => window.statsSetPane('schedrel'));
  await p.waitForTimeout(1500);
  const ui = await p.evaluate(() => { const pn = document.getElementById('statsPane-schedrel'); return { h: (pn.querySelector('h3') || {}).textContent || '', rows: [...pn.querySelectorAll('.sr-row')].map(r => r.dataset.c), foot: (pn.querySelector('.sr-foot') || {}).textContent || '' }; });
  ok('統計に「🚢 船会社のスケジュール遵守率」', /船会社のスケジュール遵守率/.test(ui.h), ui);
  ok('船会社の行（ONE・Evergreen）', ui.rows.includes('ONE') && ui.rows.some(c => /evergreen/i.test(c)), ui);
  await p.evaluate(() => { const s = document.getElementById('srPeriod'); s.value = 'all'; s.dispatchEvent(new Event('change')); }); await p.waitForTimeout(200);
  await p.evaluate(() => document.querySelector('#statsPane-schedrel .sr-row[data-c="ONE"]').click()); await p.waitForTimeout(200);
  const det = await p.evaluate(() => [...document.querySelectorAll('#statsPane-schedrel .sr-dt tbody tr')].map(t => t.textContent.replace(/\s+/g, ' ')));
  ok('行を押すと便の一覧（本船・オリジナル・実際・ずれ）', det.length === 2 && det.some(t => /ONE HARMONY 012E/.test(t) && /\+2日/.test(t)), det);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  ok('画面より横に広がらない', wide, W);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT, fullPage: false });
  await p.evaluate(() => document.querySelector('#statsPane-schedrel .sr-open').click()); await p.waitForTimeout(500);
  const opened = await p.evaluate(() => !document.getElementById('opmModal').hidden);
  ok('案件を押すと作業カードが開く', opened);
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();
  await b.close(); srv.close();
  console.log(fails ? 'FAIL=' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
