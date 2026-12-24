// 🤝 同業者の貸し借り（js/reciprocity.js）：実績を見る「🤝 同業者の貸し借り」とマスター詳細の「🤝 お互いさま」。
//   お客様としてもサブコンとしても出てくる会社だけ・同じ名前／「同じ会社」（twin）でまとめる・もらった（見積・受注・売上・粗利）と
//   出した（見積・受注・支払い）・札（つり合い／出している／もらっている）・比べるもの・期間・数字を押すと一覧・マスター詳細の欄。
//   node scripts/design-tests/reciprocity-test.js   （W=390 でスマホ幅・SHOT=<png> で画面を撮る・SHOT2=<png> でマスター詳細）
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

  const ctx = await b.newContext({ viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {}
    const ago = (m, d) => { const t = new Date(); const x = new Date(t.getFullYear(), t.getMonth() - m, d || 10); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
    // 明細 1 行：[種類, カテゴリ, サブコン, , 品名, 仕入数量, 単位, 請求数量, 仕入通貨, 請求通貨, 仕入単価, 請求単価]
    const row = (sv, pp, bp) => { const c = new Array(34).fill(''); c[1] = '海上運賃'; c[2] = sv; c[4] = 'O/F'; c[5] = '1'; c[6] = '式'; c[7] = '1'; c[8] = 'JPY'; c[9] = 'JPY'; c[10] = String(pp); c[11] = String(bp); return { _type: 'data', cells: c }; };
    let n = 0;
    const q = (o) => { n++; return { id: 'R' + n, name: '見積' + n, status: o.status || '提示済み', customer: o.cust, created_by: 'me@x.com', owner_email: 'me@x.com',
      created_at: (o.qdate || ago(0, 2)) + 'T01:00:00Z', updated_at: new Date().toISOString(),
      data: { fields: { 'qf-status': o.status || '提示済み', 'qf-date': o.qdate || ago(0, 2), 'qf-customer': o.cust }, rows: o.rows || [] } }; };
    const rows = [
      // シーブリッジ：お客様として 2 件（受注 1・売上 100,000・粗利 20,000）
      q({ cust: 'シーブリッジ', status: '受注', rows: [row('船会社A', 80000, 100000)] }),
      q({ cust: 'シーブリッジ', rows: [row('船会社A', 50000, 60000)] }),
      // シーブリッジ：サブコンとして 3 件（受注 2・支払い 30,000＋40,000）。1 件は 1 年半前
      q({ cust: '荷主X', status: '受注', rows: [row('シーブリッジ', 30000, 36000), row('船会社A', 10000, 12000)] }),
      q({ cust: '荷主Y', status: '受注', rows: [row('シーブリッジ', 40000, 50000)] }),
      q({ cust: '荷主Z', qdate: ago(18, 5), rows: [row('シーブリッジ', 1000, 2000)] }),
      // ABC：お客様「ABC物流株式会社」とサブコン「ABC物流」を「同じ会社」でつないだ → 1 社。もらった受注 2・出した受注 0
      q({ cust: 'ABC物流株式会社', status: '受注', rows: [row('船会社A', 10000, 15000)] }),
      q({ cust: 'ABC物流株式会社', status: '受注', rows: [row('船会社A', 10000, 15000)] }),
      q({ cust: '荷主X', rows: [row('ABC物流', 5000, 6000)] }),
      // 片方だけの会社（荷主X はお客様だけ・船会社A はサブコンだけ）は出さない
    ];
    const db = {
      quote_presets: rows,
      allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }],
      user_profiles: [{ email: 'me@x.com', display_name: '自分' }],
      quote_comments: [], quote_preset_links: [], master_votes: [{ field: 'customer', value: 'ABC物流株式会社', voter_email: 's@x.com' }, { field: 'sv', value: 'ABC物流', voter_email: 's@x.com' }, { field: 'customer', value: '荷主X', voter_email: 's@x.com' }], synonym_groups: [], master_details: [{ id: 'md1', field: 'customer', value: 'ABC物流株式会社', details: { twin: 'ABC物流' } }, { id: 'md2', field: 'sv', value: 'ABC物流', details: { twin: 'ABC物流株式会社' } }], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [], ops_jobs: [],
    };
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
  await p.evaluate(() => { const btn = document.querySelector('.cat-btn[aria-controls="tab-stats"]'); window.switchCategory('stats', btn); }); await p.waitForTimeout(800);
  await p.evaluate(W => { if (W <= 600 && window.smOpenPane) window.smOpenPane('rcp'); else window.statsSetPane('rcp'); }, W); await p.waitForTimeout(400);

  const kv = () => p.evaluate(() => [...document.querySelectorAll('#statsPane-rcp .trd-kv')].map(e => e.innerText.replace(/\s+/g, '')));
  const rowsT = () => p.evaluate(() => [...document.querySelectorAll('#statsPane-rcp .rcp-table tbody tr')].map(tr => [...tr.cells].map(c => c.innerText.replace(/\s+/g, ' ').trim())));

  ok('サブタブ「🤝 同業者の貸し借り」があり、選ぶと中身が出る', await p.evaluate(() => document.getElementById('statsTabBtn-rcp').classList.contains('is-active') && !!document.querySelector('#statsPane-rcp .rcp-table')));
  const k = await kv();
  ok('両方の役に出てくる会社は 2 社（片方だけの会社は出さない）', k[0] === '2社', k);
  let t = await rowsT();
  ok('表は 2 行：シーブリッジ と ABC物流株式会社（「同じ会社」でつないだ 2 つの名前を 1 社に）', t.length === 2 && t.some(r => /^シーブリッジ/.test(r[0])) && t.some(r => /^ABC物流株式会社/.test(r[0]) && /ABC物流/.test(r[0])), t);
  const sb = t.find(r => /^シーブリッジ/.test(r[0])) || [];
  ok('シーブリッジ（全期間）：もらった 見積 2・受注 1・売上 ¥100,000・粗利 ¥20,000', sb[1] === '2' && sb[2] === '1' && sb[3] === '¥100,000' && sb[4] === '¥20,000', sb);
  ok('シーブリッジ：出した 見積 3・受注 2・支払い ¥70,000（その会社の行の仕入だけ）', sb[5] === '3' && sb[6] === '2' && sb[7] === '¥70,000', sb);
  ok('シーブリッジ：受注の件数 1 対 2 → 📤 こちらが多く出している', /こちらが多く出している/.test(sb[8]), sb[8]);
  const abc = t.find(r => /^ABC/.test(r[0])) || [];
  ok('ABC：もらった受注 2・出した受注 0 → 📥 こちらが多くもらっている', abc[2] === '2' && abc[6] === '0' && /こちらが多くもらっている/.test(abc[8]), abc);

  await p.click('#statsPane-rcp [data-rbasis="amount"]'); await p.waitForTimeout(150);
  t = await rowsT();
  ok('受注の金額で比べる：シーブリッジ 売上 100,000 対 支払い 70,000 → 🤝 つり合い', /つり合い/.test((t.find(r => /^シーブリッジ/.test(r[0])) || [])[8]), t);
  await p.click('#statsPane-rcp [data-rbasis="quote"]'); await p.waitForTimeout(150);
  t = await rowsT();
  ok('見積の件数で比べる：シーブリッジ 2 対 3 → 🤝 つり合い', /つり合い/.test((t.find(r => /^シーブリッジ/.test(r[0])) || [])[8]), t);

  await p.click('#statsPane-rcp [data-rperiod="year1"]'); await p.waitForTimeout(150);
  t = await rowsT();
  ok('1年：1 年半前の見積は入らない（シーブリッジの出した見積 2）', (t.find(r => /^シーブリッジ/.test(r[0])) || [])[5] === '2', t);
  await p.click('#statsPane-rcp [data-rperiod="all"]'); await p.click('#statsPane-rcp [data-rbasis="won"]');
  await p.click('#statsPane-rcp [data-rsort="gave"]'); await p.waitForTimeout(150);
  t = await rowsT();
  ok('出しすぎの順：シーブリッジが上', /^シーブリッジ/.test(t[0][0]), t.map(r => r[0]));
  ok('上の「期間」（ほかのタブ用）は隠す', await p.evaluate(() => getComputedStyle(document.getElementById('statsPeriod')).display === 'none'));

  await p.click('#statsPane-rcp .rcp-table .wr-drill'); await p.waitForTimeout(200);
  ok('数字を押すと見積の一覧が出る', await p.evaluate(() => !!document.querySelector('.wr-drill-pop')));
  if (process.env.SHOT) { await p.evaluate(() => window.statsHideUsage && window.statsHideUsage()); await p.click('#statsPane-rcp [data-rsort="total"]'); await p.waitForTimeout(200); await (await p.$('#statsPane-rcp')).screenshot({ path: process.env.SHOT }); }
  ok('横にはみ出さない', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), await p.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]));
  await p.evaluate(() => window.statsHideUsage && window.statsHideUsage());

  // マスター詳細
  await p.evaluate(() => { switchCategory('master', document.querySelector('[onclick*="switchCategory(\'master"]')); }); await p.waitForTimeout(1000);
  const mdBox = async (field, name) => {
    await p.evaluate(() => { if (window.statsCloseMasterDetail) window.statsCloseMasterDetail(); }); await p.waitForTimeout(200);
    await p.evaluate(([f, v]) => statsToggleMasterDetail(f, v), [field, name]); await p.waitForTimeout(500);
    return p.evaluate(() => { const e = document.querySelector('#mdDetailModal .rcp-md'); return e ? { hidden: e.hidden, text: e.innerText.replace(/\s+/g, ' ') } : null; });
  };
  let m = await mdBox('customer', 'ABC物流株式会社');
  ok('マスター詳細（お客様 ABC物流株式会社）に「🤝 お互いさま」が出る', m && !m.hidden && /お互いさま/.test(m.text), m);
  ok('…もらった 見積 2・受注 2／出した 見積 1・受注 0・📥 もらっている', m && /見積 2 ・ 受注 2/.test(m.text) && /見積 1 ・ 受注 0/.test(m.text) && /こちらが多くもらっている/.test(m.text), m);
  if (process.env.SHOT2) { const el = await p.$('#mdDetailModal .md-modal'); await el.screenshot({ path: process.env.SHOT2 }); }
  m = await mdBox('sv', 'ABC物流');
  ok('サブコン側（ABC物流）から開いても同じ数字', m && !m.hidden && /見積 2 ・ 受注 2/.test(m.text), m);
  m = await mdBox('customer', '荷主X');
  ok('片方の役だけの会社（荷主X）には出さない', !m || m.hidden, m);
  ok('エラーなし', !errs.length, errs);

  await b.close(); srv.close();
  console.log(fails ? `\n${fails} 件 失敗` : '\nすべて成功');
  process.exit(fails ? 1 : 0);
})();
