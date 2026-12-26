// 🌳 進行管理の「系譜」（お客様 › ご担当者 › 輸出入 › 輸送モード › 港のペア › 品名のツリー）
//   受注した案件のカードの札・ひな形（輸出 FCL／輸入 AIR）・チェック（日時と名前の記録・申し送り）・期限・追加／名前変更／並べ替え／削除・
//   上部の帯（進行中・期限切れ）・一覧・編集中の案件は見るだけ・コピーで引き継がない・編集画面の保存で消えない、を確かめる。
//   node scripts/design-tests/ops-progress-test.js   （CLASSIC=1 で現行／W=390 でスマホ幅）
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
    if (process.env.CLASSIC) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: false, doc: false })); } catch (e) {} });
    await ctx.addInitScript(() => {
      try { localStorage.setItem('fwd.uiMode', 'detail');  } catch (e) {}
      const iso = d => { const t = new Date(); t.setDate(t.getDate() + d); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
      const mk = (id, ct, status, follower, extra) => Object.assign({
        id, name: '案件' + id, status, customer: 'X社', created_by: 'tanaka@x.com', owner_email: 'tanaka@x.com',
        updated_at: '2026-11-' + ct + 'T00:00:00Z', ref: 'R-' + id,
        data: { fields: Object.assign({ 'qf-ref': 'R-' + id, 'qf-status': status }, follower ? { 'qf-follower': follower } : {}), rows: [] },
      }, extra || {});
      const F = (o) => o;
      const db = {
        quote_presets: [
          mk('A1', '10', '受注', '', { name: '案件A1', customer: 'X社', person: '山田', pol: 'TOKYO', pod: 'HONG KONG', data: { fields: { 'qf-ref': 'R-A1', 'qf-status': '受注', 'qf-case-name': '香港向け部品', 'qf-core-ref': 'EXP2612001', 'cond-mode': '海上（FCL）', 'cond-cargo': '自動車部品', 'cond-direction': 'export', z2Pod: 'HONG KONG' }, rows: [] } }),
          mk('A2', '11', '受注', '', { name: '案件A2', customer: 'X社', person: '山田 様', pol: 'TOKYO', pod: 'HONG KONG', data: { fields: { 'qf-ref': 'R-A2', 'qf-status': '受注', 'qf-case-name': '香港向け部品2', 'cond-mode': '海上（FCL）', 'cond-cargo': '自動車部品', 'cond-direction': 'export', z2Pod: 'HONG KONG' }, rows: [] } }),
          mk('A3', '12', '受注', '', { name: '案件A3', customer: 'X社', person: '佐藤', pol: 'NARITA', pod: 'SHANGHAI', data: { fields: { 'qf-ref': 'R-A3', 'qf-status': '受注', 'qf-case-name': '上海向け', 'cond-mode': '航空（AIR）', 'cond-cargo': '電子部品', 'cond-direction': 'export', z2Pod: 'SHANGHAI', 'cond-zone3-on': 'true', z3Place: '蘇州工場' }, rows: [] } }),
          mk('A4', '13', '受注', '', { name: '案件A4', customer: 'Y社', data: { fields: { 'qf-ref': 'R-A4', 'qf-status': '受注', 'qf-case-name': 'Y社の案件', 'cond-mode': '海上（LCL）' }, rows: [] } }),
          mk('A5', '14', '失注', '', { name: '案件A5', customer: 'X社', person: '山田', pol: 'TOKYO', pod: 'HONG KONG', data: { fields: { 'qf-ref': 'R-A5', 'qf-status': '失注', 'qf-case-name': '失注の案件', 'cond-mode': '海上（FCL）', 'cond-cargo': '自動車部品', z2Pod: 'HONG KONG' }, rows: [] } }),
        ],
        allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }],
        user_profiles: [{ email: 'me@x.com', display_name: '自分' }],
        ops_jobs: [{ id: 'J1', kind: 'spot', status: 'active', title: 'スポットの進行', customer: 'Y社', preset_id: null, data: { dir: 'import', mode: '航空（AIR）', route: 'BANGKOK → NARITA', note: '', charges: [], ships: [], st: { v: 1, tpl: 'gen', s: [{ id: 'x1', l: '手配', d: false }] } }, updated_at: '2026-11-20T00:00:00Z' }],
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      window.__iso = iso; try { localStorage.removeItem('opsLineage_v2'); } catch (e) {}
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
  await p.evaluate(() => window.opsGoTab('active')); await p.waitForTimeout(800);
  ok('［🌳 系譜］のボタンがある（Design 63：「ほかの見方 ▾」の中）', await p.evaluate(() => { const m = document.querySelector('#opsRoot [data-opt="vmore"]'); if (!m) return false; m.click(); const ok = !!document.querySelector('#opsRoot .opt-vmenu [data-opt="view"][data-v="tree"]'); document.querySelector('#opsRoot [data-opt="vmore"]').click(); return ok; }));
  await p.evaluate(() => (document.querySelector('#opsRoot [data-opt="view"][data-v="tree"]') || (document.querySelector('#opsRoot [data-opt="vmore"]').click(), document.querySelector('#opsRoot [data-opt="view"][data-v="tree"]'))).click()   /* Design 63：月・系譜・負担は「ほかの見方 ▾」の中 */); await p.waitForTimeout(400);
  const top = () => p.evaluate(() => [...document.querySelectorAll('#opsRoot .oln-root > .oln-node > .oln-d > .oln-s')].map(s => s.querySelector('.oln-l').textContent + ':' + s.querySelector('.oln-n').textContent));
  ok('段の並び（お客様 › ご担当者 › 輸出入 › 輸送モード › 港のペア › 品名）', await p.evaluate(() => [...document.querySelectorAll('#opsRoot .oln-chip')].map(c => c.textContent.replace(/[◀▶✕]/g, '').trim()).join('|') === '🏢 お客様|👤 ご担当者|↔ 輸出入|🚢 輸送モード|⚓ 港のペア|📦 品名'));
  let T = await top();
  ok('1 段目はお客様（件数の多い順）・失注は進行だけでは出さない', T.join() === 'X社:3件,Y社:2件', T);
  ok('件数とパターンの数', await p.evaluate(() => /5件 · パターン 4 種類/.test(document.querySelector('#opsRoot .oln-sum').textContent)), await p.evaluate(() => document.querySelector('#opsRoot .oln-sum').textContent));
  await p.evaluate(() => document.querySelector('#opsRoot [data-opt="linopen"][data-v="1"]').click()); await p.waitForTimeout(300);
  if (process.env.OUT0) await p.locator('#opsRoot').screenshot({ path: process.env.OUT0 });
  const leafs = await p.evaluate(() => [...document.querySelectorAll('#opsRoot .oln-cases')].map(u => { const path = []; let n = u.closest('.oln-node'); while (n) { path.unshift(n.querySelector(':scope > .oln-d > .oln-s .oln-l').textContent); n = n.parentElement.closest('.oln-node'); } return path.join(' > ') + ' = ' + u.querySelectorAll('.oln-case').length; }));
  ok('X社 > 山田（様は外す） > 輸出 > FCL > TOKYO → HONG KONG > 自動車部品 に 2 件', leafs.includes('X社 > 山田 > 輸出 > 海上（FCL） > TOKYO → HONG KONG > 自動車部品 = 2'), leafs);
  ok('港のペアは積み地 → 揚げ地', leafs.includes('X社 > 佐藤 > 輸出 > 航空（AIR） > NARITA → SHANGHAI > 電子部品 = 1'), leafs);
  ok('空の値は（未設定）・スポットは区間から', leafs.includes('Y社 > （未設定） > 輸入 > 航空（AIR） > BANGKOK → NARITA > （未設定） = 1') && leafs.includes('Y社 > （未設定） > （未設定） > 海上（LCL） > （未設定） > （未設定） = 1'), leafs);
  ok('葉の行に状態・名前・開くボタン', await p.evaluate(() => { const c = document.querySelector('#opsRoot .oln-case'); return !!c.querySelector('.oln-st') && !!c.querySelector('.oln-ct') && !!c.querySelector('[data-opt="list"],[data-opt="job"]'); }));
  // 件名をその場で直す（2026-12）：系譜の行の件名を押す → 入力欄 → Enter で保存
  ok('系譜の行に基幹 REF# の札（入っている案件は #番号）', await p.evaluate(() => [...document.querySelectorAll('#opsRoot .oln-case .o-reftag:not(.is-empty)')].some(t => t.textContent === '#EXP2612001')));
  if (process.env.LINREFSHOT) await p.locator('#opsRoot .oln-cases:has(.o-reftag:not(.is-empty))').first().screenshot({ path: process.env.LINREFSHOT });
  ok('REF# が無い案件は「REF# 未入力」', await p.evaluate(() => !!document.querySelector('#opsRoot .oln-case .o-reftag.is-empty')));
  ok('系譜の件名は押せる字（.oln-ct.opt-ttl-b）', await p.evaluate(() => !!document.querySelector('#opsRoot .oln-case button.oln-ct.opt-ttl-b[data-opt="ttledit"]')));
  const lc = await p.evaluate(() => { const b = document.querySelector('#opsRoot .oln-case button.oln-ct[data-src="quote"]'); const id = decodeURIComponent(b.dataset.id); b.click(); return id; }); await p.waitForTimeout(300);
  ok('押すと系譜の行で入力欄に変わる', await p.evaluate(() => { const i = document.querySelector('#opsRoot .oln-case .opt-ttl-in'); return !!i && document.activeElement === i; }));
  if (process.env.TTLSHOT) { await p.evaluate(() => document.querySelector('#opsRoot .opt-ttl-in').closest('.oln-cases').scrollIntoView({ block: 'center' })); await p.locator('#opsRoot .oln-cases:has(.opt-ttl-in)').screenshot({ path: process.env.TTLSHOT }); }
  await p.fill('#opsRoot .opt-ttl-in', 'LOT36 合わせ出荷'); await p.press('#opsRoot .opt-ttl-in', 'Enter'); await p.waitForTimeout(900);
  ok('Enter で案件名を保存し、系譜の件名も変わる', await p.evaluate(id => { const r = window.cloudGetAllRows().find(r => r.id === id); return !document.querySelector('#opsRoot .opt-ttl-in') && r.data.fields['qf-case-name'] === 'LOT36 合わせ出荷' && [...document.querySelectorAll('#opsRoot .oln-ct')].some(e => / \/ LOT36 合わせ出荷$/.test(e.textContent)); }, lc));
  await p.evaluate(() => document.querySelector('#opsRoot .oln-case [data-opt="list"]').click()); await p.waitForTimeout(500);
  ok('［☑ 開く］でチェックリスト', await p.evaluate(() => !document.getElementById('opmModal').hidden));
  ok('作業の進み具合の見出しに REF# の札', await p.evaluate(() => !!document.querySelector('#opmRef .o-reftag') && !/#|REF#/.test((document.getElementById('opmTitle').textContent + ' ' + document.getElementById('opmSub').textContent))), await p.evaluate(() => document.getElementById('opmRef').innerHTML));
  if (process.env.REFSHOT) await p.locator('#opmModal .opm-head').screenshot({ path: process.env.REFSHOT });
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  // 対象を「すべての見積」に
  await p.evaluate(() => document.querySelector('#opsRoot [data-opt="linscope"][data-v="all"]').click()); await p.waitForTimeout(300);
  T = await top();
  ok('すべての見積にすると失注の案件も入る', T.join() === 'X社:4件,Y社:2件', T);
  ok('対象は端末に保存', await p.evaluate(() => JSON.parse(localStorage.getItem('opsLineage_v2')).scope === 'all'));
  // 段の入れ替え
  for (const i of [3, 2, 1]) { await p.evaluate(i => document.querySelector('#opsRoot [data-opt="linmv"][data-i="' + i + '"][data-d="-1"]').click(), i); await p.waitForTimeout(250); }
  T = await top();
  ok('◀ で輸送モードを先頭に', T.join() === '海上（FCL）:3件,航空（AIR）:2件,海上（LCL）:1件', T);
  await p.evaluate(() => document.querySelector('#opsRoot [data-opt="lindel"][data-i="0"]').click()); await p.waitForTimeout(300);
  ok('✕ で段を外す', await p.evaluate(() => document.querySelectorAll('#opsRoot .oln-chip').length === 5));
  await p.evaluate(() => { const s = document.getElementById('olnAdd'); s.value = 'inco'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(300);
  ok('＋ 段を足す（貿易条件）', await p.evaluate(() => /貿易条件/.test([...document.querySelectorAll('#opsRoot .oln-chip')].pop().textContent)));
  await p.evaluate(() => { const s = document.getElementById('olnAdd'); s.value = 'title'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(300);
  ok('＋ 段を足す（案件名）', await p.evaluate(() => /案件名/.test([...document.querySelectorAll('#opsRoot .oln-chip')].pop().textContent)));
  await p.evaluate(() => document.querySelectorAll('#opsRoot details.oln-d').forEach(d => { d.open = true; }));
  const tl = await p.evaluate(() => [...document.querySelectorAll('#opsRoot .oln-s')].filter(s => s.querySelector('.oln-lv').textContent === '📝').map(s => s.querySelector('.oln-l').textContent));
  ok('案件名の段に案件名（REF# は付けない）', tl.includes('香港向け部品') && tl.includes('上海向け') && tl.includes('スポットの進行') && !tl.some(t => /R-A/.test(t)), tl);
  ok('案件名の段は端末に保存', await p.evaluate(() => JSON.parse(localStorage.getItem('opsLineage_v2')).lv.includes('title')));
  await p.evaluate(() => document.querySelector('#opsRoot [data-opt="linreset"]').click()); await p.waitForTimeout(300);
  ok('元の並びに戻す', (await top()).join() === 'X社:4件,Y社:2件');
  // 検索
  await p.evaluate(() => { const q = document.getElementById('optQ'); q.value = '電子'; q.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(300);
  ok('検索で絞ると当てはまる枝が開く', await p.evaluate(() => { const c = [...document.querySelectorAll('#opsRoot .oln-case')]; return c.length === 1 && c[0].offsetParent !== null; }));
  if (process.env.OUT) await p.locator('#opsRoot').screenshot({ path: process.env.OUT });
  // 完了を隠す（2026-12）：作業がすべて終わった進行を系譜から外す
  await p.evaluate(() => { const q = document.getElementById('optQ'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('#opsRoot [data-opt="linscope"][data-v="ops"]').click()); await p.waitForTimeout(300);
  await p.evaluate(() => { window.__db.ops_jobs.push({ id: 'J2', kind: 'spot', status: 'active', title: '終わったスポット', customer: 'Z社', preset_id: null, data: { dir: 'export', mode: '海上（FCL）', route: 'TOKYO → BUSAN', note: '', charges: [], ships: [], st: { v: 1, tpl: 'gen', s: [{ id: 'y1', l: '手配', d: true }] } }, updated_at: '2026-11-21T00:00:00Z' }); });
  await p.evaluate(() => document.querySelector('#opsRoot [data-opt="reload"]').click()); await p.waitForTimeout(800);
  T = await top();
  ok('隠さないときは完了の案件も出る', T.includes('Z社:1件'), T);
  ok('［☐ 完了を隠す］のボタンがある（既定は OFF）', await p.evaluate(() => { const b = document.querySelector('#opsRoot [data-opt="linhidedone"]'); return !!b && b.getAttribute('aria-pressed') === 'false'; }));
  await p.evaluate(() => document.querySelector('#opsRoot [data-opt="linhidedone"]').click()); await p.waitForTimeout(300);
  T = await top();
  ok('押すと完了の案件が消える・ほかは残る', !T.some(t => /^Z社/.test(t)) && T.join() === 'X社:3件,Y社:2件', T);
  ok('ボタンは ON・隠した件数を出す', await p.evaluate(() => { const b = document.querySelector('#opsRoot [data-opt="linhidedone"]'); return b.getAttribute('aria-pressed') === 'true' && /完了を隠す（1件）/.test(b.textContent); }));
  ok('件数の合計も完了を除く', await p.evaluate(() => /^5件/.test(document.querySelector('#opsRoot .oln-sum').textContent)));
  ok('完了を隠すは端末に保存', await p.evaluate(() => JSON.parse(localStorage.getItem('opsLineage_v2')).hideDone === true));
  if (process.env.HIDESHOT) await p.locator('#opsRoot .oln-head').screenshot({ path: process.env.HIDESHOT });
  await p.evaluate(() => document.querySelector('#opsRoot [data-opt="linhidedone"]').click()); await p.waitForTimeout(300);
  ok('もう一度押すと完了の案件が戻る', (await top()).includes('Z社:1件'));
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();
  await b.close(); srv.close();
  console.log(fails ? 'FAIL=' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();

