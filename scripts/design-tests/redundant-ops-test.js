// むだな操作を減らす（2026-12・アプリのシンプル化・使われ方の記録 ux_events から）の試験：
//  ① 出力前の確認：同じ見積で確認事項が同じなら 2 回目から窓を出さない ② 急ぎメールの小窓は［チャットで開く］で閉じる
//  ③ チェックリストに［‹］［›］（一覧の前／次の案件）④ 行の［⋯］に必要時のみ・参考・実費・備考
//  ⑤ 選んだ行の帯に［✓ 入力完了］＋3 行続けて押すと案内 ⑥ メール取込に［すべて開く］
// 使い方：node scripts/design-tests/redundant-ops-test.js（W=390 でスマホ幅・OUT=<dir> で写真）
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
        from: qb, rpc: name => Promise.resolve({ data: name === 'get_my_role' ? 'admin' : (name === 'quote_acquire_lock' ? 'OK' : null), error: null }), channel: () => ch, removeChannel() {},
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
  const shot = async (pg, n, loc) => { if (!OUT) return; const f = OUT + '/' + n + '-' + W + '.png'; if (loc) await pg.locator(loc).first().screenshot({ path: f }); else await pg.screenshot({ path: f }); };

  // ---- ③ 進行管理：チェックリストの［‹］［›］ ----
  {
    const { ctx, p, errs } = await open();
    await p.evaluate(() => { try { const t = new Date(); localStorage.setItem('opsView_v1', JSON.stringify({ d: '', v: 'list' })); } catch (e) {} });
    await p.evaluate(() => window.opsGoTab('active')); await p.waitForTimeout(1500);
    const keys = await p.evaluate(() => [...document.querySelectorAll('#opsRoot [data-opt="list"][data-id], #opsRoot [data-opt="job"][data-id]')].filter(b => b.getClientRects().length).map(b => b.dataset.opt + '|' + b.dataset.id).filter((k, i, a) => a.indexOf(k) === i));
    ok('③ 一覧に［開く］が 2 件以上', keys.length >= 2, keys);
    await p.evaluate(() => [...document.querySelectorAll('#opsRoot [data-opt="list"][data-id], #opsRoot [data-opt="job"][data-id]')].find(b => b.getClientRects().length).click());
    await p.waitForTimeout(900);
    // Design 63：PC の広い画面は左に一覧を出すので［‹］［›］は隠す。左の一覧をしまうと［‹］［›］が出る
    if (W >= 1100) { ok('③ 広い画面は左に一覧（［‹］［›］は隠す）', await p.evaluate(() => !!document.querySelector('#opmModal .opm-li.is-on') && document.getElementById('opmNav').getClientRects().length === 0)); await p.evaluate(() => document.querySelector('#opmModal [data-opm="lhide"]').click()); await p.waitForTimeout(400); }
    const n1 = await p.evaluate(() => { const n = document.getElementById('opmNav'); return n && { hidden: n.hidden, t: n.textContent, prev: n.querySelector('[data-opm="navprev"]').disabled, next: n.querySelector('[data-opm="navnext"]').disabled, title: (document.getElementById('opmTitle').textContent + ' ' + document.getElementById('opmSub').textContent) + document.getElementById('opmRef').textContent, vis: !!n.getClientRects().length }; });
    ok('③ 一覧から開くと見出しに［‹］［›］と「1 / N」・最初は［‹］が押せない', n1 && !n1.hidden && n1.vis && /1 \/ \d+/.test(n1.t) && n1.prev && !n1.next, n1);
    await shot(p, 'opm-nav', '#opmModal .opm-head');
    await p.click('#opmNav [data-opm="navnext"]'); await p.waitForTimeout(900);
    const n2 = await p.evaluate(() => { const n = document.getElementById('opmNav'); return { open: !document.getElementById('opmModal').hidden, t: n.textContent, prev: n.querySelector('[data-opm="navprev"]').disabled, title: (document.getElementById('opmTitle').textContent + ' ' + document.getElementById('opmSub').textContent) + document.getElementById('opmRef').textContent }; });
    ok('③［›］で次の案件のチェックリストに変わる（2 / N・［‹］が押せる）', n2.open && /2 \/ \d+/.test(n2.t) && !n2.prev && n2.title !== n1.title, { n1, n2 });
    await p.keyboard.press('Alt+ArrowLeft'); await p.waitForTimeout(900);
    ok('③ Alt+← で前の案件へ戻る', await p.evaluate(() => /1 \/ \d+/.test(document.getElementById('opmNav').textContent)));
    await p.evaluate(() => { const b = document.querySelector('#opmModal [data-opm="lshow"]'); if (b) b.click(); window.opsGoTab(); }); await p.waitForTimeout(400);   // 左の一覧を戻して閉じる
    // ② 急ぎメールの小窓
    await p.evaluate(() => { const b = document.getElementById('hdrUrgentBtn'); if (b) { b.hidden = false; b.click(); } });
    await p.waitForTimeout(300);
    const hasPop = await p.evaluate(() => { const x = document.getElementById('ourgPop'); return !!x && !x.hidden; });
    ok('② 急ぎメールの小窓が開く', hasPop);
    await p.evaluate(() => { window.opsMailOpen = () => { window.__chatOpened = true; }; const x = document.getElementById('ourgPop'); const b = document.createElement('button'); b.type = 'button'; b.dataset.omc = 'open'; b.dataset.t = 'q:B1'; b.textContent = 'チャットで開く ›'; x.appendChild(b); b.click(); });
    await p.waitForTimeout(200);
    ok('②［チャットで開く ›］を押すと、急ぎメールの小窓は閉じる', await p.evaluate(() => document.getElementById('ourgPop').hidden));
    ok('③② JS エラーなし', !errs.length, errs);
    await ctx.close();
  }

  // ---- ①④⑤⑥ 見積の入力 ----
  {
    const ctx = await b.newContext({ viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
    await ctx.addInitScript(() => { try { localStorage.setItem('fbFabHintDone_v1', '1'); localStorage.setItem('fwd.editorV2', '1'); } catch (e) {} });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('dialog', d => d.accept());
    await p.goto(URL + '?editor=v2'); await p.waitForTimeout(800);
    await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(800);
    await p.evaluate(() => window.editorV2Go(4, true)); await p.waitForTimeout(300);
    await p.evaluate(() => {
      const rows = [['ONE', '海上運賃', '2', '20GP', 'USD', '1000'], ['ONE', 'THC', '2', '20GP', 'JPY', '35000'], ['ONE', 'DOC', '1', 'BL', 'JPY', '5000'], ['山田運送', '国内陸送', '1', '台', 'JPY', '45000']];
      rows.forEach((v, i) => { if (i) window.addRow(); const trs = [...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')]; const tr = trs[trs.length - 1]; const f = (n, x) => { const e = tr.querySelector(`[data-field="${n}"]`); if (!e) return; e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }; f('sv', v[0]); f('nm', v[1]); f('pq', v[2]); f('un', v[3]); f('pc', v[4]); f('bc', v[4]); f('pp', v[5]); f('mk', '100'); });
    });
    await p.waitForTimeout(700);
    // ④⑤ は PC の明細（スマホ幅は明細がカードの形で、行の［⋯］・選んだ行の帯が別の作り）
    if (W >= 700) {
    // ④ 行の［⋯］
    const menuOf = async i => { await p.evaluate(i => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[i]; tr.querySelector('.row-acts-hint').click(); }, i); await p.waitForTimeout(150); return p.evaluate(() => [...document.querySelectorAll('.ca-menu .ca-mi')].map(x => x.textContent)); };
    let m = await menuOf(1);
    ok('④ 行の［⋯］に「必要時のみ請求にする」「参考にする」「実費にする」「備考を直下の行に入れる」', ['必要時のみ請求にする', '参考にする（合計に入れない）', '実費にする', '📝 備考を直下の行に入れる'].every(t => m.includes(t)), m);
    await shot(p, 'row-menu', '.ca-menu');
    await p.evaluate(() => [...document.querySelectorAll('.ca-menu .ca-mi')].find(x => x.textContent === '必要時のみ請求にする').click()); await p.waitForTimeout(300);
    ok('④［⋯］の「必要時のみ請求にする」で、詳細を開かずにその行が必要時のみになる', await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[1]; return tr.classList.contains('row-conditional') && !tr.classList.contains('ca-open'); }));
    m = await menuOf(1);
    ok('④ 付けたあとの［⋯］は「✓ 必要時のみ請求（外す）」', m.includes('✓ 必要時のみ請求（外す）'), m);
    await p.keyboard.press('Escape'); await p.evaluate(() => document.body.click());
    // ⑤ 3 行続けて入力完了 → 案内
    await p.evaluate(() => { window.__toasts = []; const o = window.quoteShowToast; window.quoteShowToast = (m, ...a) => { window.__toasts.push(m); return o && o(m, ...a); }; });
    for (const i of [0, 1, 2]) { await p.locator('#tableBody tr.ca-row').nth(i).locator('[data-ca="done"], .row-done-btn').filter({ visible: true }).first().click(); await p.waitForTimeout(150); }
    const t5 = await p.evaluate(() => window.__toasts.slice());
    ok('⑤ 1 行ずつ 3 行続けて［入力完了］を押すと「行を選ぶとまとめてできます」と 1 回知らせる', t5.filter(x => /まとめてできます/.test(x)).length === 1, t5);
    // 選んだ行の帯の［✓ 入力完了］
    await p.evaluate(() => { document.querySelectorAll('#tableBody tr.ca-row').forEach(tr => { if (tr.dataset.done === '1') tr.querySelector('.row-done-btn').click(); }); });
    await p.evaluate(() => { [0, 1, 3].forEach(i => { const c = document.querySelectorAll('#tableBody tr.ca-row')[i].querySelector('.row-select-chk'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); });
    await p.waitForTimeout(300);
    ok('⑤ 選んだ行の帯に［✓ 入力完了］', await p.evaluate(() => { const b = document.querySelector('#caSel [data-cs="done"]'); return !!b && !!b.getClientRects().length; }));
    await shot(p, 'sel-bar', '#caSel');
    await p.click('#caSel [data-cs="done"]'); await p.waitForTimeout(300);
    ok('⑤［✓ 入力完了］で選んだ 3 行だけまとめて入力完了', await p.evaluate(() => [...document.querySelectorAll('#tableBody tr.ca-row')].map(tr => tr.dataset.done === '1').join() === 'true,true,false,true'));
    await p.evaluate(() => window.clearRowSelection && window.clearRowSelection()); await p.waitForTimeout(200);
    }
    // ① 出力前の確認（お客様が空なので確認事項が出る）
    const g1 = await p.evaluate(() => { window.__go = 0; return window.preOutputValidationGate('PDF 出力', () => { window.__go++; }); });
    const shown1 = await p.evaluate(() => document.getElementById('pvWarnGuide').style.display !== 'none');
    ok('① 1 回目は確認の窓が出る', g1 === false && shown1, { g1, shown1 });
    await p.evaluate(() => window.pvWarnGuideSkip()); await p.waitForTimeout(150);
    ok('①［このまま出力］で進む', await p.evaluate(() => window.__go === 1));
    const g2 = await p.evaluate(() => window.preOutputValidationGate('PDF 出力', () => {}));
    const shown2 = await p.evaluate(() => document.getElementById('pvWarnGuide').style.display !== 'none');
    ok('① 2 回目（確認事項が同じ）は窓を出さずに進む', g2 === true && !shown2, { g2, shown2 });
    await p.evaluate(() => { const e = document.getElementById('qf-valid-until'); e.value = '2020-01-01'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
    const g3 = await p.evaluate(() => window.preOutputValidationGate('PDF 出力', () => {}));
    ok('① 確認事項が増えたら、また窓を出す', g3 === false && await p.evaluate(() => document.getElementById('pvWarnGuide').style.display !== 'none'));
    await p.evaluate(() => window.pvWarnGuideClose());
    ok('①④⑤ JS エラーなし', !errs.length, errs);
    await ctx.close();
  }

  // ---- ⑥ メール取込の［すべて開く］ ----
  {
    const ctx = await b.newContext({ viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
    await ctx.addInitScript(() => { try { localStorage.setItem('fbFabHintDone_v1', '1'); localStorage.setItem('fwd.editorV2', '1'); } catch (e) {} });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.goto(URL + '?editor=v2'); await p.waitForTimeout(800);
    await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(800);
    await p.evaluate(() => window.openEmailImport()); await p.waitForTimeout(300);
    await p.evaluate(() => { const ta = document.getElementById('eiText') || document.querySelector('#emailImportModal textarea'); ta.value = 'Ocean Freight USD 1,000 / 20GP\nTHC JPY 35,000 / 20GP\nDOC FEE JPY 5,000 / BL\nDrayage JPY 45,000 / truck'; ta.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.evaluate(() => window.eiParse()); await p.waitForTimeout(800);
    const has = await p.evaluate(() => { const b = document.querySelector('#emailImportModal .ei-all-btn'); return { b: !!b && !!b.getClientRects().length, n: document.querySelectorAll('#eiReviewWrap .ei-table .ei-tog').length }; });
    ok('⑥ メール取込の読み取り結果に［▸ すべて開く］', has.b && has.n >= 2, has);
    await shot(p, 'ei-all', '#eiRightHead');
    await p.click('#emailImportModal .ei-all-btn'); await p.waitForTimeout(150);
    ok('⑥［すべて開く］でどの行も開く・ボタンは［▾ すべて閉じる］', await p.evaluate(() => [...document.querySelectorAll('#eiReviewWrap .ei-table .ei-tog')].every(b => b.closest('tr').classList.contains('ei-open')) && /すべて閉じる/.test(document.querySelector('.ei-all-btn').textContent)));
    await p.click('#emailImportModal .ei-all-btn'); await p.waitForTimeout(150);
    ok('⑥ もう一度押すとどの行も閉じる', await p.evaluate(() => [...document.querySelectorAll('#eiReviewWrap .ei-table .ei-tog')].every(b => !b.closest('tr').classList.contains('ei-open'))));
    ok('⑥ JS エラーなし', !errs.length, errs);
    await ctx.close();
  }

  await b.close(); srv.close();
  console.log(fails ? `\n${fails} 件失敗` : '\nすべて合格');
  process.exit(fails ? 1 : 0);
})();
