// 📥 進行管理：要約（NotebookLM など）から手順書・顧客カルテを取り込む
//   node scripts/design-tests/ops-kb-import-test.js   （CLASSIC=1 で現行／W=390 でスマホ幅）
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
    if (opts.noJobs) await ctx.addInitScript(() => { window.__noJobs = true; });
    if (opts.uniq) await ctx.addInitScript(() => { window.__uniq = true; });
    await ctx.addInitScript(() => { window.__opsUndoMs = 300; });
    await ctx.addInitScript(() => {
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
      Object.assign(db.quote_presets[0].data.fields, { 'qf-case-name': '機械部品', 'qf-core-ref': 'EXP2612001-00', z1DefaultSc: 'ヤマト運輸', 'z2-routes-data': JSON.stringify([{ carrier: 'ONE', pol: 'TOKYO', pod: 'BANGKOK', enabled: true }, { carrier: 'MSC', enabled: false, ng: true }]) });
      db.quote_presets[0].pol = 'TOKYO'; db.quote_presets[0].pod = 'BANGKOK';
      const cells = (nm, qty, un, ccy, bp) => { const c = []; c[4] = nm; c[5] = String(qty); c[6] = un; c[9] = ccy; c[11] = String(bp); return { _type: 'data', cells: c }; };
      db.quote_presets[1].data.rows = [cells('AIR FREIGHT', 100, 'KG', 'USD', 3.5), cells('THC', 1, 'AWB', 'JPY', 5000), cells('空の行', 1, '', 'JPY', 0)];
      db.bookmarks = [{ id: 'bm1', carrier: 'ONE', label: 'ONE トラッキング', url: 'https://example.com/one', function: 'tracking' }, { id: 'bm2', carrier: 'ONE', label: 'ONE スケジュール', url: 'https://example.com/one-s' }, { id: 'bm3', carrier: 'MSC', label: 'MSC', url: 'https://example.com/msc' }];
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
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert' && t === 'ops_jobs' && window.__uniq && [].concat(st.payload).some(o => o.preset_id && rows.some(r => r.preset_id === o.preset_id))) {
              return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "uq_ops_jobs_preset"' } }).then(res, rej);
            }
            if (st.op === 'insert') {
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, JSON.parse(JSON.stringify(o))));
              made.forEach(r => rows.push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (t === 'ops_jobs' && window.__noJobs) {
              return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation "public.ops_jobs" does not exist' } }).then(res, rej);
            } else if (st.op === 'delete') { data = rows.filter(r => st.filters.every(f => f(r))).map(r => ({ id: r.id })); db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)) && !(t === 'quote_presets' && isLocked(r)));   // 編集ロック中は RLS で 0 行
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              data = hit.map(r => JSON.parse(JSON.stringify(r)));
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


  const J = p => p.evaluate(() => JSON.parse(JSON.stringify(window.__db.ops_jobs || [])));
  const dom = (p, fn, a) => p.evaluate(fn, a);
  const clickSel = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); if (e) e.click(); return !!e; }, sel);
  const confirmOk = async (p, label) => { await p.waitForSelector('.confirm-dialog'); await p.evaluate(l => { const b = [...document.querySelectorAll('.confirm-dialog button')].find(x => x.textContent.trim() === l); b.click(); }, label); await p.waitForTimeout(700); };
  const goTab = async p => { await p.evaluate(() => document.querySelector('.cat-btn[aria-controls="tab-ops"]').click()); await p.waitForTimeout(600); };

  const KB = "━━━━━━━━━━━━━━━━\n【ブロック1：作業と締め切り】\n▼締め切り\nCY CUT：2026-12-05　12:00まで\nETD：2026-12-08\n▼やること\n・インボイスを 2026-12-03 までに送付してください\n━━━━━━━━━━━━━━━━\n【ブロック2：手順書の材料】\n**作業名：** ブッキング依頼\n**だれが：** 自社\n**手順：**\n1. 船会社のサイトで空きを確認\n2. ブッキング依頼書を送る\n**注意点：** 危険品は事前申請が要る\n**範囲：** チーム共通\n\n作業名：通関書類の準備（輸出）\nだれが：お客様\n手順：インボイスとパッキングリストを受け取る\n注意点：HSコードを確認する\n範囲：このお客様だけ\n━━━━━━━━━━━━━━━━\n【ブロック3：顧客カルテ】\n発生日：2026-11-20\n分類：書類\n見出し：インボイスの金額違い\n何が起きた：インボイスの金額がPLと合わず通関が止まった\nどう解決した：お客様に再発行してもらい、12/3までに再提出した\n次回どうすれば良いか：受け取ったらすぐ金額を照合する\n状態：解決済み\n";
  {
    const { ctx, p, errs } = await open();
    await goTab(p);
    const st = () => p.evaluate(() => JSON.parse(window.__db.quote_presets.find(r => r.id === 'B1').data.fields['qf-ops'] || 'null'));
    const kb = await p.evaluate(t => { const r = window.opsParseKb(t, '2026-12-01'); return { g: r.guides, c: r.cases, rest: r.rest }; }, KB);
    ok('要約の形：手順書 2 件', kb.g.length === 2 && kb.g[0].name === 'ブッキング依頼' && kb.g[1].scope === 'c' && kb.g[1].who === 'extc', kb.g);
    ok('要約の形：手順は番号つきの 2 行', /空きを確認[\s\S]*依頼書を送る/.test(kb.g[0].steps) && kb.g[0].notes.includes('危険品'), kb.g[0]);
    ok('要約の形：顧客カルテ 1 件', kb.c.length === 1 && kb.c[0].kind === 'doc' && kb.c[0].status === 'resolved' && kb.c[0].title === 'インボイスの金額違い', kb.c);
    ok('ブロック2・3 は作業・締め切りとして読まない', !/ブッキング|再提出/.test(kb.rest) && /CY CUT/.test(kb.rest), kb.rest);

    await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
    await clickSel(p, '#opmModal [data-opm="import"]'); await p.waitForTimeout(200);
    ok('プロンプトの欄（最初は畳む）', await dom(p, () => { const d = document.getElementById('opiNb'); return d && !d.open && /ブロック1/.test(d.querySelector('pre').textContent) && /ブロック3/.test(d.querySelector('pre').textContent); }));
    await p.evaluate(() => { window.__copied = ''; navigator.clipboard.writeText = async t => { window.__copied = t; }; document.querySelector('#opiNb summary').click(); });
    await clickSel(p, '#opiModal [data-opi="nbcopy"]'); await p.waitForTimeout(200);
    ok('［プロンプトをコピー］でプロンプトがコピーされる', await dom(p, () => window.__copied === window.opsNbPrompt && /作業名：/.test(window.__copied)));
    ok('貼った要約の形がプロンプトの形と同じ（読める）', await p.evaluate(() => /作業名：/.test(window.opsNbPrompt) && /次回どうすれば良いか：/.test(window.opsNbPrompt) && /使ってよい言葉：CY OPEN/.test(window.opsNbPrompt)));
    await p.evaluate(t => { document.getElementById('opiText').value = t; }, KB);
    await clickSel(p, '#opiModal [data-opi="rule"]'); await p.waitForTimeout(300);
    const sec = await dom(p, () => [...document.querySelectorAll('#opiModal .opi-sh')].map(h => h.textContent));
    ok('結果は 3 つの見出し（作業・締め切り／手順書／顧客カルテ）', sec.length === 3 && /作業・締め切り/.test(sec[0]) && /手順書/.test(sec[1]) && /顧客カルテ/.test(sec[2]), sec);
    ok('件数は全部で 6 件', await dom(p, () => document.querySelector('#opiModal [data-opi="apply"]').textContent === '6 件を取り込む'));
    const g = await dom(p, () => [...document.querySelectorAll('#opiModal [data-gk]')].map(r => ({ nm: r.querySelector('[data-f=name]').value, sc: r.querySelector('[data-f=scope]').value, tg: r.querySelector('.opi-tg').textContent, add: !!r.querySelector('[data-f=addstep]') })));
    ok('手順書の行：作業名・範囲', g.length === 2 && g[0].nm === 'ブッキング依頼' && g[0].sc === 'all' && g[1].sc === 'c', g);
    ok('出る先の説明', /手順を新しく保存/.test(g[0].tg) && /すべて/.test(g[0].tg), g[0].tg);
    ok('同じ名前の作業が無いときは「作業も追加」を選べる', g[1].add, g);
    const c = await dom(p, () => { const r = document.querySelector('#opiModal [data-ck]'); return { cu: r.querySelector('[data-f=cust]').value, kd: r.querySelector('[data-f=kind]').value, st: r.querySelector('[data-f=status]').value, tg: r.querySelector('.opi-tg').textContent }; });
    ok('顧客カルテの行：お客様は進行のお客様・案件番号', c.cu === 'X社' && c.kd === 'doc' && c.st === 'resolved' && /R-B1/.test(c.tg), c);
    // 作業も追加にチェック、範囲をサブコンにして名前空なら止まる
    await p.evaluate(() => { const r = document.querySelectorAll('#opiModal [data-gk]')[1]; const a = r.querySelector('[data-f=addstep]'); a.checked = true; a.dispatchEvent(new Event('change', { bubbles: true })); });
    await clickSel(p, '#opiModal [data-opi="apply"]'); await p.waitForTimeout(1200);
    const gd = await p.evaluate(() => JSON.parse(JSON.stringify(window.__db.ops_guides || [])));
    ok('手順書を保存（手順・注意点）', gd.some(x => /ブッキング依頼/.test(x.label) && /依頼書を送る/.test(x.body)) && gd.some(x => /ブッキング依頼・注意点/.test(x.label) && /危険品/.test(x.body)), gd.map(x => x.key + ':' + x.label));
    ok('お客様だけの手順書はお客様つきのキー', gd.some(x => /\|c:/.test(x.key) && /通関書類/.test(x.label) && /お客様：X社/.test(x.label)), gd.map(x => x.key));
    const cs = await p.evaluate(() => JSON.parse(JSON.stringify(window.__db.customer_cases || [])));
    ok('顧客カルテを保存', cs.length === 1 && cs[0].customer === 'X社' && cs[0].title === 'インボイスの金額違い' && cs[0].ref === 'R-B1' && cs[0].status === 'resolved' && /照合/.test(cs[0].improvement), cs);
    const s1 = await st();
    ok('締め切り（CY カット）も入る', s1 && s1.dl.some(d => d.k === 'cy_cut' && d.d === '2026-12-05'), s1 && s1.dl);
    ok('「作業も追加」で作業を足す（お客様の作業）', s1 && s1.s.some(x => x.l === '通関書類の準備（輸出）' && x.k === 'extc'), s1 && s1.s.map(x => x.l));
    ok('画面は閉じる', await dom(p, () => document.getElementById('opiModal').hidden));
    // もう一度同じ要約 → 手順は重ねない
    await clickSel(p, '#opmModal [data-opm="import"]'); await p.waitForTimeout(200);
    await p.evaluate(t => { document.getElementById('opiText').value = t; }, KB.split('【ブロック3')[0]);
    await clickSel(p, '#opiModal [data-opi="rule"]'); await p.waitForTimeout(300);
    ok('2 回目は「書き足す」と出る', await dom(p, () => /書き足す/.test(document.querySelector('#opiModal [data-gk] .opi-tg').textContent)));
    await clickSel(p, '#opiModal [data-opi="apply"]'); await p.waitForTimeout(1200);
    const gd2 = await p.evaluate(() => (window.__db.ops_guides || []).filter(x => /ブッキング依頼$/.test(x.label)).map(x => x.body));
    ok('同じ文は重ねない', gd2.length >= 1 && gd2.every(b => (b.match(/依頼書を送る/g) || []).length === 1), gd2);
    // AI で読む：手順書・カルテだけなら AI に送らない
    await p.evaluate(() => { window.aiOcrStatus = async () => ({ ready: true }); window.__aiSent = null; window.aiOcrPost = async b => { window.__aiSent = b; return { ok: true, items: [] }; }; });
    await clickSel(p, '#opmModal [data-opm="import"]'); await p.waitForTimeout(200);
    await p.evaluate(t => { document.getElementById('opiText').value = '【ブロック3：顧客カルテ】\n' + t.split('【ブロック3：顧客カルテ】')[1]; }, KB);
    await clickSel(p, '#opiModal [data-opi="ai"]'); await p.waitForTimeout(400);
    ok('手順書・カルテだけなら AI に送らずに読む', await dom(p, () => window.__aiSent === null && !!document.querySelector('#opiModal [data-ck]') && !document.querySelector('.confirm-dialog')));
    ok('ページのエラーなし', !errs.length, errs);
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? '\n' + fails + ' 件の失敗' : '\nすべて合格');
  process.exit(fails ? 1 : 0);
})();
