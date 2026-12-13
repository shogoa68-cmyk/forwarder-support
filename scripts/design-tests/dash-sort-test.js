// 見積ダッシュボードの並び替え：更新日・作成日それぞれ「新しい順／古い順」の確認。偽の Supabase で案件を並べる。
//   node scripts/design-tests/dash-sort-test.js   （THEME=classic で現行）
//   created_at 列がまだ無い環境（SQL 未適用）でも一覧が出て、作成日の並びは更新の記録で代用することも確かめる。
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const th = process.env.THEME;

  async function run(noCreatedCol) {
    const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
    await ctx.addInitScript(({ th, noCreatedCol }) => {
      try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('forwarderTheme_v1', JSON.stringify(th === 'classic' ? { site: false, doc: false } : { site: true, doc: true })); } catch (e) {}
      // 作成日：A が最古・C が最新／更新日：B が最古・A が最新（並びが別々になるように）
      const mk = (id, upd, crt, ed) => {
        const r = { id, name: '案件' + id, status: '下書き中', customer: 'X社', person: '山田', created_by: 'me@x.com', owner_email: 'me@x.com', updated_at: upd, ref: 'REF-' + id,
          editors: ed || [{ email: 'me@x.com', at: upd, count: 1 }], tags: [], data: { rows: [], fields: { 'qf-status': '下書き中', 'qf-customer': 'X社', 'qf-ref': 'REF-' + id } } };
        if (!noCreatedCol) r.created_at = crt;
        return r;
      };
      const rows = [
        mk('A', '2026-12-10T00:00:00+00:00', '2026-11-01T00:00:00+00:00', [{ email: 'me@x.com', at: '2026-12-10T00:00:00Z', count: 3 }, { email: 'me@x.com', at: '2026-11-01T00:00:00Z', count: 1 }]),
        mk('B', '2026-12-01T00:00:00+00:00', '2026-11-20T00:00:00+00:00', [{ email: 'me@x.com', at: '2026-12-01T00:00:00Z', count: 1 }, { email: 'me@x.com', at: '2026-11-20T00:00:00Z', count: 1 }]),
        mk('C', '2026-12-05T00:00:00+00:00', '2026-12-05T00:00:00+00:00'),
        mk('D', '2026-12-08T00:00:00+00:00', '2026-11-10T00:00:00+00:00', [{ email: 'me@x.com', at: '2026-12-08T00:00:00Z', count: 2 }, { email: 'me@x.com', at: '2026-11-10T00:00:00Z', count: 1 }]),
      ];
      const db = { quote_presets: rows, quote_preset_links: [], allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }], user_profiles: [], quote_comments: [], synonym_groups: [], alias_rules: [], master_votes: [], master_details: [], organizations: [], teams: [], org_members: [], team_members: [] };
      window.__presetSelects = [];
      const qb = t => { const st = { f: [], cols: '' }; const api = { select(c) { st.cols = String(c || ''); if (t === 'quote_presets') window.__presetSelects.push(st.cols); return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; }, gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
        eq(k, v) { st.f.push(r => r[k] === v); return api; }, in(k, vs) { st.f.push(r => vs.includes(r[k])); return api; }, upsert() { return api; }, insert() { return api; }, update() { return api; }, delete() { return api; }, single() { return api; }, maybeSingle() { return api; },
        then(res, rej) {
          if (noCreatedCol && t === 'quote_presets' && /created_at/.test(st.cols)) return Promise.resolve({ data: null, error: { code: '42703', message: 'column quote_presets.created_at does not exist' } }).then(res, rej);
          const data = (db[t] || []).filter(r => st.f.every(f => f(r))).map(r => Object.assign({}, r)); return Promise.resolve({ data, error: null }).then(res, rej); } }; return api; };
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() {} };
      const user = { email: 'me@x.com', user_metadata: { full_name: 'Me' } };
      window.supabase = { createClient: () => ({ from: qb, rpc: n => Promise.resolve({ data: n === 'get_my_role' ? 'admin' : null, error: null }), channel: () => ch, removeChannel() {}, storage: { from: () => ({}) }, auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } } }) };
    }, { th, noCreatedCol });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1800);
    const tag = noCreatedCol ? '［列なし］' : '';
    const order = () => p.$$eval('#qpdListWrap .cloud-card', cs => cs.map(c => (c.textContent.match(/REF-([A-D])/) || [])[1] || '?').join(''));
    const sortBy = async v => { await p.evaluate(v => { const s = document.getElementById('qpdSort'); s.value = v; s.dispatchEvent(new Event('change')); }, v); await p.waitForTimeout(400); };

    ok(tag + '並び替えの選択肢に 4 つ（更新日・作成日 × 新しい順・古い順）', await p.$$eval('#qpdSort option', os => { const t = os.map(o => o.value + ':' + o.textContent).join('|'); return /updated:更新日（新しい順）/.test(t) && /updated_asc:更新日（古い順）/.test(t) && /created:作成日（新しい順）/.test(t) && /created_asc:作成日（古い順）/.test(t); }));
    ok(tag + '既定は更新日の新しい順（A D C B）', (await order()) === 'ADCB', await order());
    await sortBy('updated_asc');
    ok(tag + '更新日の古い順（B C D A）', (await order()) === 'BCDA', await order());
    await sortBy('created');
    // 列なしのときは更新の記録（editors）のいちばん古い日時で代用：A=11/01 D=11/10 B=11/20 C=12/05 → 列ありと同じ並び
    ok(tag + '作成日の新しい順（C B D A）', (await order()) === 'CBDA', await order());
    ok(tag + '作成日で並べているときはカードの日時が「作成 …」', await p.$$eval('#qpdListWrap .cloud-card .cloud-card-who', es => es.length > 0 && es.every(e => /作成 \d\d\/\d\d/.test(e.textContent))));
    await sortBy('created_asc');
    ok(tag + '作成日の古い順（A D B C）', (await order()) === 'ADBC', await order());
    await p.evaluate(() => window.qpdSetView && window.qpdSetView('list')); await p.waitForTimeout(400);
    ok(tag + 'リスト表示でも日時が「作成 …」', await p.$$eval('#qpdListWrap .qpd-row-ts', es => es.length > 0 && es.every(e => /^作成 /.test(e.textContent))));
    await p.evaluate(() => window.qpdSetView && window.qpdSetView('card')); await sortBy('updated');
    ok(tag + '更新日に戻すと日時も更新日（「作成」が付かない）', await p.$$eval('#qpdListWrap .cloud-card .cloud-card-who', es => es.length > 0 && es.every(e => !/作成/.test(e.textContent))));
    if (noCreatedCol) ok(tag + '列が無いと分かったら、次からは created_at を付けずに取る', await p.evaluate(() => { const s = window.__presetSelects.filter(c => /owner_email/.test(c)); return s.length >= 2 && /created_at/.test(s[0]) && !/created_at/.test(s[s.length - 1]); }));
    else ok(tag + '一覧は created_at も取っている', await p.evaluate(() => window.__presetSelects.some(c => /owner_email/.test(c) && /created_at/.test(c))));
    ok(tag + 'ページのエラーなし', errs.length === 0, errs);
    await ctx.close();
  }
  await run(false);
  await run(true);
  await b.close(); srv.close();
  console.log(fails ? `\n${fails} 件失敗` : '\nすべて成功');
  process.exit(fails ? 1 : 0);
})();
