// 🧪 テスト運用（2026-12・js/quote/ops-test.js）：札を付ける・検索・まとめの［👍／👎］・完了したらレポート・外す・SQL 未実行
// 使い方：node scripts/design-tests/ops-test-run-test.js（W=390 でスマホ幅・OUT=<dir> で写真）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = process.env.ROOT || path.resolve(__dirname, '../..');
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
    // Design 61：進行管理は開くと「📅 週」。この試験は一覧の表示で確かめる（その日のうちは覚える動きを使う）
    await ctx.addInitScript(() => { try { const t = new Date(); localStorage.setItem('opsView_v1', JSON.stringify({ d: t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'), v: 'list' })); } catch (e) {} });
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
          mk('B5', '14', '受注', '', { name: '上海向け 機械部品', customer: '株式会社サンプル商事' }),
          mk('B6', '15', '受注', '', { name: 'ベトナム向け 建材', customer: 'テスト物産' }),
        ],
        ops_jobs: [
          { id: 'J1', kind: 'spot', title: '展示会の機材 返送', customer: 'イベント社', status: 'active', updated_at: '2026-11-20T00:00:00Z', created_by: 'me@x.com', data: { dir: 'import', mode: '航空（AIR）', coreId: 'IMP2611001-00' } },
          { id: 'J2', kind: 'regular', title: '毎月の部品 定期便', customer: 'X社', status: 'active', updated_at: '2026-11-21T00:00:00Z', created_by: 'me@x.com', data: { dir: 'export', mode: '海上（LCL）', ships: [{ id: 'S1', label: '11月便', date: '2026-11-10', billed: true }, { id: 'S2', label: '12月便', date: '2026-12-08' }] } },
        ],
        ops_guides: [], ops_notes: [], ops_files: [], cp_watch_targets: [], calendar_holidays: [],
        allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }, { email: 'tanaka@x.com', role: 'member', member_no: 2 }, { email: 'suzuki@x.com', role: 'member', member_no: 3 }],
        user_profiles: [{ email: 'me@x.com', display_name: '自分' }, { email: 'tanaka@x.com', display_name: '田中' }, { email: 'suzuki@x.com', display_name: '鈴木' }],
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      Object.assign(db.quote_presets[0].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      // 👥 関係者の材料（B1）
      db.quote_presets[0].customer = 'サンプル商事';
      Object.assign(db.quote_presets[0].data.fields, { 'qf-person': '山田', 'qf-follower': 'suzuki@x.com', 'qf-via': JSON.stringify({ k: 'via', v: '同業フォワード' }),
        'z2-routes-data': JSON.stringify([{ carrier: 'ONE' }]), 'qf-cp-keys': JSON.stringify({ 1: { cr: 'MAERSK', bk: 'BK1' } }),
        'qf-ship-docs': JSON.stringify({ 1: { si: { shipper: { name: 'サンプル商事 株式会社' }, consignee: { name: 'SHANGHAI BUYER CO., LTD.' } } } }) });
      db.quote_presets[0].data.rows = [
        { _type: 'data', cells: ['海上運賃', '', 'ONE'] }, { _type: 'data', cells: ['通関', '', 'みなと通関'] }, { _type: 'data', cells: ['横持ち', '', 'みなと通関'] },
        { _type: 'data', cells: ['現地費用', '', 'Shanghai Agent'] }, { _type: 'data', cells: ['', '', ''] }];
      db.ops_chat = [
        { id: 'M1', target: 'q:B1', kind: 'mail', body: 'お世話になります', mail: { from: 'yamada@sample.co.jp', name: '山田 太郎', subject: '出荷の件' }, created_at: '2026-12-20T01:00:00Z' },
        { id: 'M2', target: 'q:B1', kind: 'mail', body: '追加です', mail: { from: 'sato@sample.co.jp', name: '佐藤', subject: 'Re: 出荷の件' }, created_at: '2026-12-21T01:00:00Z' },
        { id: 'M3', target: 'q:B1', kind: 'mail', body: 'quote', mail: { from: 'ops@shanghai-agent.cn', name: 'Lily', subject: 'Arrival' }, created_at: '2026-12-22T01:00:00Z' },
        { id: 'M4', target: 'q:B1', kind: 'mail', body: 'hi', mail: { from: 'someone@gmail.com', name: 'Unknown', subject: 'hello' }, created_at: '2026-12-22T02:00:00Z' },
        { id: 'M5', target: 'q:B1', kind: 'mail', body: '送りました', mail: { from: 'tanaka@x.com', name: '田中', subject: 'Re: 出荷の件' }, created_at: '2026-12-23T01:00:00Z' },
        { id: 'C1', target: 'q:B1', kind: 'chat', body: 'メモ', created_by: 'me@x.com', created_at: '2026-12-23T02:00:00Z' },
      ];
      db.ops_mailboxes = [{ target: 'q:B1', token: 'abcdefghij', address: 'c-abcdefghij@example.com', roles: {}, summary: { v: 1, at: '2026-12-23T03:00:00.000Z', n: 5, by: 'auto', headline: '出荷の準備中', done: ['ブッキング確定'], wait: ['SI 待ち'], next: ['請求書を送る'] } }];
      db.quote_presets[0].data.fields['qf-ops'] = JSON.stringify({ v: 1, tpl: 'export-fcl', s: [{ id: 'a1', l: 'ブッキング', d: true, at: '2026-12-20T00:00:00Z' }, { id: 'a2', l: '請求書の送付', d: false, ml: '✉ メールから' }], tx: ['倉庫の写真'] });
      window.__report = { ok: true, mails: { mail: 5, sent: 1, note: 0, ai: 5, first: '2026-12-20T01:00:00Z', last: '2026-12-23T01:00:00Z' }, tsk: 3,
        chg: { ai: 10, ai_date: 4, ai_task: 6, undone: 1, edited: 2, human: 5, human_only: 3 },
        items: [{ item: '📅 ETD（出港予定日）', from: '', to: '2026-12-25', q: 'ETD 12/25', ng: 'undo' }, { item: '☑ SI の提出', from: '', to: '済み', q: 'SI 送りました', ng: 'edit' }],
        sums: [{ target: 'q:B1', by: 'auto', n: '5', human: false }], votes: { up: 3, down: 1, notes: ['ETA が古いまま'] },
        usage: { mailAi: { n: 5, usd: 0.003 }, mailSummary: { n: 5, usd: 0.0029 }, mailAsk: { n: 1, usd: 0.002 } }, usage_est: { mailAi: { n: 2, usd: 0.0012 } } };
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });
      Object.assign(db.quote_presets[4].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[5].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（LCL）' });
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
            if (t === 'ops_chat' && st.op === 'select') window.__chatReads = (window.__chatReads || 0) + 1;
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
              data = hit.map(r => JSON.parse(JSON.stringify(r)));   // select('*') のように行ぜんぶを返す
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
        from: qb, rpc: (name, args) => { if (name === 'ops_test_report') { (window.__rpc = window.__rpc || []).push(args); if (window.__missing.includes('ops_test_cases')) return Promise.resolve({ data: null, error: { message: 'function ops_test_report does not exist' } }); return Promise.resolve({ data: window.__report, error: null }); } return Promise.resolve({ data: name === 'get_my_role' ? 'admin' : (name === 'quote_acquire_lock' ? 'OK' : null), error: null }); }, channel: () => ch, removeChannel() {},
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } },
        storage: { from: bk => ({ upload: async (path, f) => { (window.__obj = window.__obj || []).push({ bk, path, size: f && f.size }); return { error: null }; }, remove: async ps => { window.__obj = (window.__obj || []).filter(o => !ps.includes(o.path)); return { error: null }; }, createSignedUrls: async () => ({ data: [], error: null }), createSignedUrl: async (path, sec, o) => { (window.__signed = window.__signed || []).push({ path, dl: !!(o && o.download) }); return { data: { signedUrl: 'http://127.0.0.1:1/' + path }, error: null }; } }) },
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

  const { ctx, p, errs } = await open();
  const OUT = process.env.OUT || '';
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(800);
  const menu = () => p.evaluate(() => [...document.querySelectorAll('#opmHeadMenu [data-opm]')].map(b => b.dataset.opm + ':' + b.textContent.trim()));
  let m = await menu();
  ok('［⋯］に「🧪 テスト運用の案件にする」', m.some(x => /^testtoggle:🧪 テスト運用の案件にする/.test(x)), m);
  ok('札を付ける前はレポートの項目なし', !m.some(x => /^testreport/.test(x)), m);
  await p.evaluate(() => document.querySelector('#opmHeadMenu [data-opm="testtoggle"]').click()); await p.waitForTimeout(800);
  ok('ops_test_cases に q:B1（案件名つき）', await p.evaluate(() => (window.__db.ops_test_cases || []).some(r => r.key === 'q:B1' && /輸出FCL案件/.test(r.title))), await p.evaluate(() => window.__db.ops_test_cases));
  ok('案件の題の横に「🧪 テスト」', await p.evaluate(() => { const c = document.querySelector('#opmTitle + .otr-chip'); return !!c && /テスト/.test(c.textContent); }));
  m = await menu();
  ok('付けたあとは「📊 テスト運用のレポート（途中経過）」と「外す」', m.some(x => /^testreport:📊 テスト運用のレポート（途中経過）/.test(x)) && m.some(x => /^testtoggle:🧪 テスト運用から外す/.test(x)), m);
  // まとめの［👍／👎］（メール・チャットのタブ）
  await p.evaluate(() => { const b = document.querySelector('#opmModal .opm-tab[data-v="mail"]'); b && b.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => { const d = document.querySelector('#omcSum details, details.omc-sum-in'); if (d) d.open = true; }); await p.waitForTimeout(200);
  ok('テストの案件のまとめに［👍 役に立った］［👎 ずれている］', await p.evaluate(() => { const v = document.querySelector('.otr-vote'); return !!v && /役に立った/.test(v.textContent) && /ずれている/.test(v.textContent); }));
  await p.evaluate(() => document.querySelector('.otr-vote [data-otv="-1"]').click()); await p.waitForTimeout(400);
  ok('👎 を押すとひとことの欄', await p.evaluate(() => !!document.querySelector('.otr-vote input')));
  await p.evaluate(() => { const i = document.querySelector('.otr-vote input'); i.value = 'ETA が古い'; document.querySelector('.otr-vote [data-otv="note"]').click(); }); await p.waitForTimeout(400);
  ok('ops_summary_votes に 👎＋ひとこと（まとめの版つき）', await p.evaluate(() => (window.__db.ops_summary_votes || []).some(r => r.target === 'q:B1' && r.vote === -1 && r.note === 'ETA が古い' && r.sum_at === '2026-12-23T03:00:00.000Z')), await p.evaluate(() => window.__db.ops_summary_votes));
  if (OUT) { const v = p.locator('.otr-vote').first(); if (await v.count()) await v.screenshot({ path: OUT + '/vote-' + W + '.png' }); }
  // 検索：「テスト」
  await p.evaluate(() => { const b = document.querySelector('#opmModal .opm-tab[data-v="work"]'); b && b.click(); }); await p.waitForTimeout(300);
  await p.evaluate(() => { if (window.switchTab) window.switchTab('ops'); }); await p.waitForTimeout(300);
  const hits = await p.evaluate(async () => { const i = document.getElementById('opmLeftQ') || document.getElementById('optQ'); if (!i) return null; i.value = 'テスト'; i.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 400)); return [...document.querySelectorAll(document.getElementById('opmLeftQ') ? '#opmLeft .opm-li' : '#tab-ops .opt-row')].map(e => e.dataset.key); });
  ok('「テスト」で探すと札の付いた案件（q:B1）が出て、ほかの受注（q:B2）は出ない', !!hits && hits.includes('q:B1') && !hits.includes('q:B2'), hits);
  const hits2 = await p.evaluate(async () => { const i = document.getElementById('opmLeftQ') || document.getElementById('optQ'); i.value = 'test'; i.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 400)); const k = [...document.querySelectorAll(document.getElementById('opmLeftQ') ? '#opmLeft .opm-li' : '#tab-ops .opt-row')].map(e => e.dataset.key); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return k; });
  ok('「test」でも出る', !!hits2 && hits2.includes('q:B1') && !hits2.includes('q:B2'), hits2);
  ok('一覧の行にも「🧪 テスト」', await p.evaluate(() => { const li = document.querySelector('#opmLeft .opm-li[data-key="q:B1"], #tab-ops .opt-row[data-key="q:B1"]'); return !!li && !!li.querySelector('.otr-chip'); }));
  // 完了 → レポートを自動で作る
  await p.evaluate(() => { const b = [...document.querySelectorAll('#opmModal .opm-chk[data-opm="toggle"]')].find(x => x.getAttribute('aria-checked') === 'false'); b && b.click(); }); await p.waitForTimeout(800);
  await p.evaluate(() => { const b = document.querySelector('.confirm-dialog .confirm-ok, .confirm-dialog button.is-pri, .confirm-dialog [data-ok]'); b && b.click(); }); await p.waitForTimeout(2600);
  const row = await p.evaluate(() => (window.__db.ops_test_cases || []).find(r => r.key === 'q:B1'));
  ok('すべて済んだら、レポートを 1 回作って ops_test_cases.report に残す', !!(row && row.report && row.report.all && row.report.srv && row.report.srv.ok), row && row.report ? Object.keys(row.report) : row);
  ok('レポートの宛先は q:B1', await p.evaluate(() => (window.__rpc || []).some(a => a.p_targets && a.p_targets[0] === 'q:B1')));
  ok('作業の数字：メールから足した 1・いらない 1', !!(row && row.report && row.report.steps.fromMail === 1 && row.report.steps.dropped === 1), row && row.report && row.report.steps);
  ok('完了の知らせ［開く］', await p.evaluate(() => { const t = document.querySelector('.otr-toast'); return !!t && /レポートを作りました/.test(t.textContent); }));
  const n1 = await p.evaluate(() => (window.__rpc || []).length);
  await p.evaluate(() => window.opsRefreshUi && window.opsRefreshUi()); await p.waitForTimeout(2200);
  ok('2 回目は作らない（もう report がある）', await p.evaluate(() => (window.__rpc || []).length) === n1);
  await p.evaluate(() => document.querySelector('.otr-toast [data-a="open"]').click()); await p.waitForTimeout(800);
  const txt = await p.evaluate(() => { const b = document.getElementById('otrBody'); return b ? b.textContent.replace(/\s+/g, ' ') : ''; });
  ok('レポート：① そのまま 7 回（70%）・元に戻した 1・人が直した 2', /70% がそのまま/.test(txt) && /7 回（70%）/.test(txt), txt.slice(0, 400));
  ok('レポート：② 👍 3・👎 1・ひとこと', /👍 3/.test(txt) && /👎 1/.test(txt) && /ETA が古いまま/.test(txt));
  ok('レポート：③ 合計（推定の 2 回を含む）と円の目安・推定の注記', /\$0\.0091/.test(txt) && /円/.test(txt) && /2 回分は、案件の名札が付く前/.test(txt), (txt.match(/\$[0-9.]+/g) || []));
  ok('レポート：完了したときのレポートと書く', /完了したときのレポート/.test(txt));
  if (OUT) await p.locator('#otrModal .otr-box').screenshot({ path: OUT + '/report-' + W + '.png' });
  ok('はみ出さない', await p.evaluate(() => { const s = document.getElementById('otrBody'); return !!s && s.scrollWidth <= s.clientWidth + 1; }));
  const copied = await p.evaluate(() => window.opsTestReportText((window.__db.ops_test_cases || []).find(r => r.key === 'q:B1').report));
  ok('文としてコピーの中身（3 つの見出し）', /① 作業カード・予定の更新/.test(copied) && /② まとめ/.test(copied) && /③ AI の使った量/.test(copied), copied);
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok('Esc でレポートだけ閉じる（裏の案件の画面は開いたまま）', await p.evaluate(() => document.getElementById('otrModal').hidden && !document.getElementById('opmModal').hidden));
  // 外す
  await p.evaluate(() => { const b = document.querySelector('#opmModal .opm-head-mb'); b && b.click(); }); await p.waitForTimeout(200);
  await p.evaluate(() => document.querySelector('#opmHeadMenu [data-opm="testtoggle"]').click()); await p.waitForTimeout(500);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-dialog button')].find(x => /外す/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(600);
  ok('外すと行が消え、題の札も消える', await p.evaluate(() => !(window.__db.ops_test_cases || []).some(r => r.key === 'q:B1') && !document.querySelector('#opmTitle + .otr-chip')));
  ok('ページのエラーなし', !errs.length, errs);
  await ctx.close();
  // SQL を流していないとき
  {
    const o = await open({ missing: ['ops_test_cases', 'ops_summary_votes'] });
    await o.p.evaluate(() => window.opsOpen('B1')); await o.p.waitForTimeout(800);
    await o.p.evaluate(() => { const b = document.querySelector('#opmHeadMenu [data-opm="testtoggle"]'); b && b.click(); }); await o.p.waitForTimeout(600);
    const m2 = await o.p.evaluate(() => [...document.querySelectorAll('#opmHeadMenu [data-opm]')].map(b => b.dataset.opm));
    ok('SQL 未実行：テストの項目は出さない（または押しても止まらない）', !m2.includes('testreport'), m2);
    ok('SQL 未実行：ページのエラーなし', !o.errs.length, o.errs);
    await o.ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? 'FAILS: ' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
