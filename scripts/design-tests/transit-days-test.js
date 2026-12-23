// ⏱ 輸送日数（js/quote/ops-transit.js・統計「⏱ 輸送日数」・見積の T/T 欄の横の「実績」の札）
//   T/T の文字を日数に読む・作業カードの予定（オリジナル）と実際・過去の出荷記録・見積の T/T を航路×船会社で並べる・
//   統計の表示・行を押すと内訳・見積の T/T 欄の横の札を押すと T/T 欄に入る。
//   node scripts/design-tests/transit-days-test.js   （W=390 でスマホ幅・SHOT=<png> で統計の画面・SHOT2=<png> で見積の札を撮る）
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
      const add = (id, name, dir, mode, ops, keys, flds) => { const r = mk(id, '14', '受注', '', { name }); Object.assign(r.data.fields, { 'cond-direction': dir, 'cond-mode': mode }, ops ? { 'qf-ops': ops } : {}, keys ? { 'qf-cp-keys': JSON.stringify(keys) } : {}, flds || {}); return r; };
      const ONE = { 1: { cr: 'ONE', vs: 'ONE HARMONY 012E' } };
      const db = {
        quote_presets: [
          // 東京→上海・ONE：予定（オリジナル）3 日・実際 4 日
          add('C1', '輸出ONE-1', 'export', '海上（FCL）', st('exp-fcl', [{ id: 'd1', k: 'etd', d: '2026-11-20', o: '2026-11-20' }, { id: 'd2', k: 'eta', d: '2026-11-24', o: '2026-11-23' }]), { 1: { cr: 'ONE', vs: 'ONE APUS 001W' } }, { z2Pol: 'TOKYO', z2Pod: 'SHANGHAI' }),
          // 東京→上海・ONE：予定 3 日・実際 5 日（別の本船）
          add('C2', '輸出ONE-2', 'export', '海上（FCL）', st('exp-fcl', [{ id: 'd1', k: 'etd', d: '2026-12-02', o: '2026-12-01' }, { id: 'd2', k: 'eta', d: '2026-12-07', o: '2026-12-04' }]), { 1: { cr: 'ONE', vs: 'ONE BETA 002W' } }, { z2Pol: 'TOKYO', z2Pod: 'SHANGHAI' }),
          // 進行の無い見積：航路の T/T だけ（読めるもの・読めないもの）
          Object.assign(mk('C3', '14', '見積中'), { name: '見積T/T', data: { fields: { 'qf-ref': 'Q-3', 'cond-direction': 'export', 'z2-routes-data': JSON.stringify([
            { carrier: 'ONE', pol: 'TOKYO', pod: 'SHANGHAI', tt: '3~4日' },
            { carrier: 'SITC', pol: 'TOKYO', pod: 'SHANGHAI', tt: '平均5日' },
            { carrier: 'MSC', pol: 'YOKOHAMA', pod: 'MUNDRA', tt: 'YOKOHAMA→MUNDRA間 25-35日(平均27日), MUNDRA→ICD TKD 3-4日' }]) }, rows: [] } }),
          // 港が無い進行は数えない（件数だけ）
          add('C4', '港なし', 'export', '海上（FCL）', st('exp-fcl', [{ id: 'd1', k: 'etd', d: '2026-11-10', o: '2026-11-10' }, { id: 'd2', k: 'eta', d: '2026-11-14', o: '2026-11-14' }], [{ id: 's1', l: '本船出港', d: true, dk: 'd1' }, { id: 's2', l: '本船入港', d: true, dk: 'd2' }]), { 1: { cr: 'ONE' } }),
        ],
        shipment_history: [
          { id: 's1', job_no: 'EXP2610001', dir: 'export', customer: 'Y社', carrier: 'SITC', pol: 'TOKYO', pod: 'SHANGHAI', etd: '2026-10-01', eta: '2026-10-06', vessel: 'SITC A' },
          { id: 's2', job_no: 'EXP2610002', dir: 'export', customer: 'Y社', carrier: 'SITC', pol: 'TOKYO', pod: 'SHANGHAI', etd: '2026-10-08', eta: null, vessel: 'SITC B' },
        ],
        allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }],
        user_profiles: [{ email: 'me@x.com', display_name: '自分' }],
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
        ops_change_log: [], ops_jobs: [],
      };
      const V = (k, val) => ({ k, scope: 's', label: 'l', val, cat: 'date' });
      db.cp_watch_targets = [
        { preset_id: 'C1', source: 'case', direction: 'export', trace: true, snapshot: [V('v:A|1:pol:atd', '2026-11-20 10:00'), V('v:A|1:pod:ata', '2026-11-24 08:00')] },
        { preset_id: 'C2', source: 'case', direction: 'export', trace: true, snapshot: [V('v:A|1:pol:atd', '2026-12-02 10:00'), V('v:A|1:pod:ata', '2026-12-07 08:00')] },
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

  const { ctx, p, errs } = await open();
  await p.evaluate(() => window.lazyLoad && window.lazyLoad('ops')); await p.waitForTimeout(800);

  // ① T/T の文字を読む
  const P = await p.evaluate(() => ['13', '8~11', '8-9', '平均26日', '約48日', '12～13', '25-35日(平均27日)', '30(MONTREAL-(15)-VOUNCOVER-(15)-YOKOHAMA)', '14 days', '約2週間', '１４日',
    'YOKOHAMA→MUNDRA間 25-35日(平均27日), MUNDRA→ICD TKD 3-4日', 'YOK-BUS, 3~5日 OSLO', '', '0', '500'].map(s => { const t = window.transitParseTt(s); return t ? t.min + '-' + t.max : null; }));
  ok('T/T：数・範囲・平均・約・日・days を読む', JSON.stringify(P.slice(0, 11)) === JSON.stringify(['13-13', '8-11', '8-9', '26-26', '48-48', '12-13', '25-35', '30-30', '14-14', '14-14', '14-14']), P);
  ok('T/T：区間がいくつも書いてある・空・0・大きすぎは読まない', P.slice(11).every(x => x === null), P);

  // ② 元データに港
  const recs = await p.evaluate(async () => (await window.opsSchedRecords({ force: true })).recs.filter(r => /^C/.test(r.id)).map(r => [r.id, r.k, r.pol, r.pod, r.act, r.orig]));
  ok('作業カードの記録に積出港・揚げ港', recs.some(r => r[0] === 'C1' && r[2] === 'TOKYO' && r[3] === 'SHANGHAI'), recs);

  // ③ 集計
  const A = await p.evaluate(async () => { const d = await window.transitData({ force: true }); const a = window.transitAgg(d, { period: 'all', by: 'carrier' }); const b = window.transitAgg(d, { period: 'all', by: 'route' });
    const strip = x => JSON.parse(JSON.stringify(x, (k, v) => ['acts', 'cards', 'tts'].includes(k) ? (v || []).length : v)); return { a: strip(a), b: strip(b) }; });
  const one = A.a.rows.find(r => r.carrier === 'ONE' && r.pol === 'TOKYO'), sitc = A.a.rows.find(r => r.carrier === 'SITC');
  ok('ONE 東京→上海：実際 2 件・平均 4.5 日（4〜5）', !!one && one.act && one.act.n === 2 && one.act.avg === 4.5 && one.act.min === 4 && one.act.max === 5, one);
  ok('ONE：予定はカードのオリジナル 3 日（2 件）と見積の T/T 3〜4 日', !!one && one.card && one.card.avg === 3 && one.card.n === 2 && one.tt && one.tt.min === 3 && one.tt.max === 4, one);
  ok('ずれ＝実際の平均 − カードの予定（+1.5 日）', !!one && one.diff === 1.5, one);
  ok('SITC：過去の出荷記録（基幹）の実際 5 日・見積の T/T 5 日・入港日の無い行は数えない', !!sitc && sitc.act && sitc.act.n === 1 && sitc.act.avg === 5 && sitc.tt && sitc.tt.min === 5, sitc);
  ok('読めない T/T は数えず件数だけ', A.a.unreadTt === 1 && !A.a.rows.some(r => r.pod === 'MUNDRA'), A.a);
  ok('港の分からない便は数えず件数だけ', A.a.noPort >= 1, A.a);
  const rt = A.b.rows.find(r => r.pol === 'TOKYO' && r.pod === 'SHANGHAI');
  ok('航路だけでまとめる：東京→上海 実際 3 件', A.b.rows.length === 1 && !!rt && rt.act.n === 3 && rt.carrier === '', A.b.rows);
  const imp = await p.evaluate(async () => window.transitAgg(await window.transitData(), { period: 'all', dir: 'import' }).rows.length);
  ok('輸入だけに絞ると 0 件', imp === 0, imp);

  // ④ 統計の画面
  await p.evaluate(() => { if (window.switchTab) window.switchTab('stats'); }); await p.waitForTimeout(800);
  if (W <= 600) {
    await p.evaluate(() => { const b = document.getElementById('smPick'); b && b.click(); }); await p.waitForTimeout(300);
    const has = await p.evaluate(() => { const b = document.querySelector('#smSheet [data-pane="transit"]'); if (b) b.click(); return !!b; });
    ok('スマホ：集計を選ぶシートに「輸送日数」', has);
  } else {
    const btn = await p.evaluate(() => !!document.getElementById('statsTabBtn-transit'));
    ok('統計のタブに「⏱ 輸送日数」', btn);
    await p.evaluate(() => window.statsSetPane('transit'));
  }
  await p.waitForTimeout(1500);
  await p.evaluate(() => { const s = document.getElementById('ttPeriod'); if (s) { s.value = 'all'; s.dispatchEvent(new Event('change')); } }); await p.waitForTimeout(200);
  const ui = await p.evaluate(() => { const pn = document.getElementById('statsPane-transit'); return { h: (pn.querySelector('h3') || {}).textContent || '', rows: [...pn.querySelectorAll('.tt-row')].map(r => r.textContent.replace(/\s+/g, ' ')), foot: (pn.querySelector('.tt-foot') || {}).textContent || '' }; });
  ok('統計に「⏱ 航路ごとの輸送日数」', /航路ごとの輸送日数/.test(ui.h), ui);
  ok('行：TOKYO → SHANGHAI・ONE・4.5日・+1.5日', ui.rows.some(t => /TOKYO → SHANGHAI/.test(t) && /ONE/.test(t) && /4\.5日/.test(t) && /\+1\.5日/.test(t)), ui.rows);
  ok('下の注記に読めなかった T/T の件数', /読み取れなかった T\/T 1 件/.test(ui.foot), ui.foot);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT, fullPage: false });
  await p.evaluate(() => [...document.querySelectorAll('#statsPane-transit .tt-row')].find(r => /ONE/.test(r.textContent)).click()); await p.waitForTimeout(200);
  const det = await p.evaluate(() => [...document.querySelectorAll('#statsPane-transit .tt-detail h4')].map(h => h.textContent).concat([...document.querySelectorAll('#statsPane-transit .tt-dt tbody tr')].map(t => t.textContent.replace(/\s+/g, ' '))));
  ok('行を押すと内訳（実際・カードの予定・見積の T/T）', det.includes('実際にかかった日数') && det.includes('見積の T/T') && det.some(t => /ONE BETA 002W/.test(t) && /5日/.test(t)) && det.some(t => /3~4日/.test(t)), det);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  ok('画面より横に広がらない', wide, W);
  await p.evaluate(() => document.querySelector('#statsPane-transit .tt-open').click()); await p.waitForTimeout(500);
  ok('案件を押すと作業カードが開く', await p.evaluate(() => !document.getElementById('opmModal').hidden));
  await p.evaluate(() => { const x = document.querySelector('#opmModal [data-opm="close"]'); x && x.click(); }); await p.waitForTimeout(200);

  // ⑤ 見積の T/T 欄の横の札
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(800);
  await p.evaluate(() => { window.qpNewQuote && window.qpNewQuote(); }); await p.waitForTimeout(1200);
  await p.evaluate(() => { const b = document.getElementById('z2CarrierOptBtn'); b && !b.hidden && b.click(); }); await p.waitForTimeout(200);
  const setv = (id, v) => p.evaluate(([id, v]) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, [id, v]);
  await setv('z2Pol', 'TOKYO'); await setv('z2Pod', 'SHANGHAI'); await p.waitForTimeout(600);
  const c1 = await p.evaluate(() => { const c = document.getElementById('z2TtActual'); return c && !c.hidden ? c.textContent : ''; });
  ok('積出港・揚げ港を入れると「実績 平均 4.7日（3件・4〜5日）」（船会社を問わない）', /実績 平均 4\.7日（3件・4〜5日）/.test(c1), c1);
  await setv('z2Carrier', 'ONE'); await p.waitForTimeout(600);
  const c2 = await p.evaluate(() => { const c = document.getElementById('z2TtActual'); return c && !c.hidden ? c.textContent : ''; });
  ok('船会社を入れるとその船会社の実績（4.5日・2件）', /実績 平均 4\.5日（2件・4〜5日）/.test(c2), c2);
  if (process.env.SHOT2) { await p.evaluate(() => { const n = document.getElementById('e2Next'); n && n.click(); }); await p.waitForTimeout(800);
    await p.evaluate(() => { const b = document.getElementById('z2CarrierOptBtn'); b && !b.hidden && b.click(); }); await p.waitForTimeout(300);
    await p.evaluate(() => { const c = document.getElementById('z2TtActual'); c && c.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(200); await p.screenshot({ path: process.env.SHOT2 }); }
  await p.evaluate(() => document.getElementById('z2TtActual').click()); await p.waitForTimeout(200);
  ok('札を押すと T/T 欄に「4-5」', await p.evaluate(() => document.getElementById('z2Tt').value) === '4-5');
  await setv('z2Pod', 'BUSAN'); await p.waitForTimeout(600);
  ok('実績の無い航路では札を出さない', await p.evaluate(() => { const c = document.getElementById('z2TtActual'); return !c || c.hidden; }));
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();
  await b.close(); srv.close();
  console.log(fails ? 'FAIL=' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
