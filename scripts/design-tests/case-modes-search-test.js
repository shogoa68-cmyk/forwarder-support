// 1 つの案件に複数の輸送モード（案＝パターンごとの FCL／LCL／AIR）があるときの検索・絞り込みの確認。
//   node scripts/design-tests/case-modes-search-test.js   （CLASSIC=1 で現行のデザイン）
//   ・一覧の列（transport_mode／incoterms）は全部の案を「／」でつなぐ（constants.js quoteCaseConds）
//   ・ダッシュボード・新規見積の「似ている案件」・類似パネルは、どれかの案が当てはまれば当たり
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const classic = !!process.env.CLASSIC;
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(({ classic }) => {
    try { localStorage.setItem('forwarderTheme_v1', JSON.stringify(classic ? { site: false, doc: false } : { site: true, doc: true })); } catch (e) {}
    const pats = (active, list) => JSON.stringify({ activeIdx: active, patterns: list.map(x => Object.assign({ name: '', entries: [] }, x)) });
    const mk = (id, mode, inco, fields, col) => ({ id, name: '案件' + id, status: '下書き中', customer: 'X社', person: '山田', created_by: 'me@x.com', owner_email: 'me@x.com', updated_at: '2026-12-0' + id + 'T00:00:00Z', ref: 'R-' + id, tags: [],
      transport_mode: (col && col.mode) || mode, incoterms: (col && col.inco) || inco,
      data: { rows: [], fields: Object.assign({ 'qf-status': '下書き中', 'qf-customer': 'X社', 'cond-mode': mode, 'cond-incoterms': inco }, fields || {}) } });
    const rows = [
      // A：FCL案（開いていた案）＋AIR案。列は古いまま（開いていた案の FCL だけ）＝本体から全部の案で当たること
      mk('1', '海上（FCL）', 'FOB（本船渡し）', { 'cond-packing-patterns': pats(0, [{ name: 'FCL案', mode: 'fcl', incoterms: 'FOB（本船渡し）' }, { name: 'AIR案', mode: 'air', incoterms: 'FCA（運送人渡し）' }]) }),
      mk('2', '海上（FCL）', 'FOB（本船渡し）'),
      mk('3', '航空（AIR）', 'FCA（運送人渡し）'),
      mk('4', '海上（LCL）', 'CIF（運賃・保険料込み）'),
    ];
    const db = { master_votes: [], master_details: [], quote_presets: rows, quote_preset_links: [], allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }], user_profiles: [], quote_comments: [], synonym_groups: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [] };
    const qb = t => { const st = { f: [] }; const api = { select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
      ilike(k, v) { const w = String(v).replace(/^%|%$/g, ''); st.f.push(r => String(r[k] || '').includes(w)); window.__ilike = (window.__ilike || []).concat([[k, v]]); return api; },
      eq(k, v) { st.f.push(r => r[k] === v); return api; }, in(k, vs) { st.f.push(r => vs.includes(r[k])); return api; }, upsert() { return api; }, insert() { return api; }, update() { return api; }, delete() { return api; }, single() { return api; }, maybeSingle() { return api; },
      then(res, rej) { const data = (db[t] || []).filter(r => st.f.every(f => f(r))).map(r => Object.assign({}, r)); return Promise.resolve({ data, error: null }).then(res, rej); } }; return api; };
    const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() {} };
    const user = { email: 'me@x.com', user_metadata: { full_name: 'Me' } };
    window.supabase = { createClient: () => ({ from: qb, rpc: n => Promise.resolve({ data: n === 'get_my_role' ? 'admin' : null, error: null }), channel: () => ch, removeChannel() {}, storage: { from: () => ({}) }, auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } } }) };
  }, { classic });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1800);

  // ---- 共通の関数 ----
  const cc = await p.evaluate(() => {
    const P = (a, l) => JSON.stringify({ activeIdx: a, patterns: l });
    return {
      two: window.quoteCaseConds({ 'cond-mode': '海上（FCL）', 'cond-incoterms': 'FOB（本船渡し）', 'cond-packing-patterns': P(0, [{ mode: 'fcl', incoterms: 'FOB（本船渡し）' }, { mode: 'air', incoterms: 'FCA（運送人渡し）' }]) }),
      // AIR案を開いて保存したとき（画面の値は AIR 側）も同じ組み合わせになる
      twoAir: window.quoteCaseConds({ 'cond-mode': '航空（AIR）', 'cond-incoterms': 'FCA（運送人渡し）', 'cond-packing-patterns': P(1, [{ mode: 'fcl', incoterms: 'FOB（本船渡し）' }, { mode: 'air', incoterms: 'FCA（運送人渡し）' }]) }),
      one: window.quoteCaseConds({ 'cond-mode': '海上（LCL）', 'cond-incoterms': 'CIF', 'cond-packing-patterns': P(0, [{ mode: 'fcl' }]) }),
      noMode: window.quoteCaseConds({ 'cond-mode': '海上（FCL）', 'cond-incoterms': '', 'cond-packing-patterns': P(0, [{}, {}]) }),
      none: window.quoteCaseConds({}),
      has: [window.caseCondHas('海上（FCL）／航空（AIR）', '航空（AIR）'), window.caseCondHas('海上（FCL）', '航空（AIR）'), window.caseCondHas('', '')],
    };
  });
  ok('2 つの案（FCL・AIR）は「海上（FCL）／航空（AIR）」', cc.two.mode === '海上（FCL）／航空（AIR）', cc.two);
  ok('貿易条件も全部の案「FOB（本船渡し）／FCA（運送人渡し）」', cc.two.incoterms === 'FOB（本船渡し）／FCA（運送人渡し）', cc.two);
  ok('どの案を開いて保存しても同じ値', cc.twoAir.mode === cc.two.mode && cc.twoAir.incoterms === cc.two.incoterms, cc.twoAir);
  ok('案が 1 つだけなら画面の値そのまま', cc.one.mode === '海上（LCL）' && cc.one.incoterms === 'CIF', cc.one);
  ok('モードを指定していない案は画面の値（重ねない）', cc.noMode.mode === '海上（FCL）' && cc.noMode.incoterms === '', cc.noMode);
  ok('空の案件は空', cc.none.mode === '' && cc.none.incoterms === '', cc.none);
  ok('caseCondHas：どれかが一致で当たり', cc.has[0] === true && cc.has[1] === false && cc.has[2] === true, cc.has);

  // ---- ダッシュボードの絞り込み ----
  const shown = () => p.evaluate(() => window.cloudTagState().shown);
  const setSel = (id, v) => p.evaluate(([id, v]) => { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]);
  ok('最初は 4 件', (await shown()) === 4, await shown());
  const opts = await p.$$eval('#qpdFilterMode option', os => os.map(o => o.value).filter(Boolean));
  ok('モードの選択肢は 1 つずつ（つないだ値は出ない）', opts.join(',') === '海上（FCL）,海上（LCL）,航空（AIR）', opts);
  await setSel('qpdFilterMode', '航空（AIR）'); await p.waitForTimeout(400);
  ok('AIR で絞ると、AIR案を持つ FCL の案件も出る（2 件）', (await shown()) === 2, await shown());
  await setSel('qpdFilterMode', '海上（FCL）'); await p.waitForTimeout(400);
  ok('FCL で絞ると 2 件（同じ案件が両方に出る）', (await shown()) === 2, await shown());
  await setSel('qpdFilterMode', ''); await setSel('qpdFilterInco', 'FCA（運送人渡し）'); await p.waitForTimeout(400);
  ok('貿易条件 FCA で絞ると、AIR案の貿易条件でも当たる（2 件）', (await shown()) === 2, await shown());
  await setSel('qpdFilterInco', ''); await p.waitForTimeout(300);
  const tags = await p.evaluate(() => { const c = [...document.querySelectorAll('#qpdListWrap .cloud-card')].find(e => /案件1|R-1/.test(e.textContent)); return c ? [...c.querySelectorAll('.cloud-tag-mode')].map(t => t.textContent + ':' + t.dataset.m) : null; });
  ok('カードに輸送モードを全部並べる（FCL・AIR）', tags && tags.join(',') === '海上（FCL）:sea,航空（AIR）:air', tags);

  // ---- 新規見積の「似ている案件を参考に作成」----
  await p.evaluate(() => { window.cloudConfirmLeaveUnsaved = () => Promise.resolve(true); window.qpNewQuoteChoose(); }); await p.waitForTimeout(500);
  await p.click('#nqOverlay [data-nq="similar"]'); await p.waitForTimeout(300);
  const nqOpts = await p.$$eval('#nqMode option', os => os.map(o => o.value).filter(Boolean));
  ok('新規見積：モードの選択肢も 1 つずつ', nqOpts.join(',') === '海上（FCL）,海上（LCL）,航空（AIR）', nqOpts);
  await setSel('nqMode', '航空（AIR）'); await p.waitForTimeout(300);
  const nq = await p.$$eval('#nqList .nq-item .nq-name', e => e.map(x => x.textContent));
  ok('新規見積：AIR で絞ると、AIR案を持つ案件も出る', nq.length === 2 && nq.includes('案件1') && nq.includes('案件3'), nq);
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);

  // ---- 類似パネル（一覧の列で探す） ----
  const sq = await p.evaluate(() => [
    _sqCondHit('海上（FCL）／航空（AIR）', '航空（AIR）'), _sqCondHit('海上（FCL）', '航空（AIR）'), _sqCondHit('航空（AIR）', '海上（FCL）／航空（AIR）'),
    _sqScore({ transport_mode: '海上（FCL）／航空（AIR）' }, { mode: '航空（AIR）' }) > 0,
  ]);
  ok('類似パネル：どれかの案が一致すれば一致・点数も入る', sq.join(',') === 'true,false,true,true', sq);

  // ---- 画面で案を作って保存する値 ----
  const live = await p.evaluate(async () => {
    window.qpNewQuote(); await new Promise(r => setTimeout(r, 400));
    window.setTransport('fcl'); const inco = document.getElementById('cond-incoterms'); inco.value = 'FOB（本船渡し）'; inco.dispatchEvent(new Event('change', { bubbles: true }));
    window.addModePattern('air'); await new Promise(r => setTimeout(r, 300));
    const a = window.quoteCaseConds(window.gatherAllData().fields);
    window.switchPackingPattern(0); await new Promise(r => setTimeout(r, 300));
    const b = window.quoteCaseConds(window.gatherAllData().fields);
    return { a: a.mode, b: b.mode, cur: document.getElementById('cond-mode').value };
  });
  ok('画面：FCL案＋AIR案で「海上（FCL）／航空（AIR）」', live.a === '海上（FCL）／航空（AIR）', live);
  ok('画面：FCL案に戻して保存しても同じ値', live.b === live.a && live.cur === '海上（FCL）', live);

  ok('ページのエラーなし', errs.length === 0, errs);
  await b.close(); srv.close();
  console.log(fails ? `\n${fails} 件失敗` : '\nすべて PASS'); process.exit(fails ? 1 : 0);
})();
