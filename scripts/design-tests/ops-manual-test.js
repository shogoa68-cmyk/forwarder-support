// 📦 進行管理：📘 作業手順書（Design 60 段階 3・ops-progress.js manualBuild／manualPaperHtml）
//   node scripts/design-tests/ops-manual-test.js   （CLASSIC=1／W=390・OUT=画像のパス で手順書を撮る）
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
      // 手順書の元になる記録：X社の輸出 FCL 3 件（ブッキング依頼を CY カットの 5・4・6 日前に済み）・Y社 1 件
      const mkSt = (cy, doneOff, irr) => {
        const add = (d, n) => { const t = new Date(d + 'T00:00:00'); t.setDate(t.getDate() + n); return t.toISOString(); };
        const s = [
          { id: 'a1', l: 'ブッキング依頼', d: true, at: add(cy, -doneOff), by: 'me@x.com', due: cy, dk: 'd1', k: 'exts', sv: '○○運送' },
          { id: 'a2', l: 'ブッキング確定（B/K 番号の受領）', d: false, at: '', by: '', due: '', pre: ['a1'] },
          { id: 'a3', l: 'バンニング・CY 搬入の手配', d: false, at: '', by: '', due: '' },
        ];
        if (irr) s.push({ id: 'a9', l: '本船の変更', k: 'irr', ir: '本船の満載で 1 週後ろへ', d: true, at: add(cy, -1), by: 'me@x.com', due: '' });
        return JSON.stringify({ v: 1, tpl: 'exp-fcl', s, dl: [{ id: 'd1', k: 'cy_cut', d: cy, g: 0 }] });
      };
      [['M1', '2026-11-10', 5, true], ['M2', '2026-11-20', 4, false], ['M3', '2026-12-01', 6, true]].forEach(([id, cy, off, irr]) => {
        const r = mk(id, '2' + id.slice(1), '受注', '', { name: '過去の' + id });
        Object.assign(r.data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）', 'qf-ops': mkSt(cy, off, irr) });
        db.quote_presets.push(r);
      });
      { const r = mk('M4', '24', '受注', '', { name: 'Y社の案件', customer: 'Y社' }); Object.assign(r.data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）', 'qf-ops': mkSt('2026-11-15', 9, false) }); db.quote_presets.push(r); }
      db.ops_files = [{ id: 'f1', target: 'g:ブッキング依頼#f', step_id: 'sample', storage_path: '202612/1_a_bk.pdf', file_name: 'ブッキング依頼書の見本.pdf', file_size: 1200, mime_type: 'application/pdf', uploaded_by: 'me@x.com', created_at: fresh }];
      db.ops_guides = [
        { key: 'ブッキング依頼', label: 'ブッキング依頼', body: '1. 船会社を確認\n2. Web で予約', updated_by: 'me@x.com', updated_at: fresh },
        { key: 'ブッキング依頼|c:x社', label: 'x', body: 'X社は 40HC 指定', updated_by: 'me@x.com', updated_at: fresh },
        { key: 'ブッキング依頼|s:○○運送#n', label: 'x', body: '金曜の午後は月曜扱い', updated_by: 'me@x.com', updated_at: fresh },
        { key: 'ブッキング依頼#p', label: 'x', body: 'ONE ブッキング https://example.com/one', updated_by: 'me@x.com', updated_at: fresh },
      ];
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '海上（FCL）' });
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

  const chip = (p, nm) => p.evaluate(nm => {
    const c = [...document.querySelectorAll('#qpdListWrap .cloud-card')].find(c => c.querySelector('.cloud-card-links') && c.querySelector('.cloud-card-links').dataset.lid === nm);
    const e = c && c.querySelector('.ops-chip'); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null;
  }, nm);
  const ops = (p, id) => p.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); const v = r && r.data.fields['qf-ops']; return v ? JSON.parse(v) : null; }, id);
  const steps = p => p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-step')].map(li => ({ l: li.querySelector('.opm-step-l') ? li.querySelector('.opm-step-l').textContent : '', d: li.classList.contains('is-done'), next: li.classList.contains('is-next'), by: (li.querySelector('.opm-done-by') || {}).textContent || '' })));
  const click = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);

  const { ctx, p, errs } = await open();
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(600);
  ok('チェックリストの見出しに［📘 手順書］', await p.evaluate(() => !!document.querySelector('#opmModal [data-opm="manual"]')));
  await p.evaluate(() => document.querySelector('#opmModal [data-opm="manual"]').click()); await p.waitForTimeout(800);
  ok('手順書が開く（ひな形＝輸出 FCL・お客様＝X社）', await p.evaluate(() => !document.getElementById('opsManual').hidden && /輸出・海上（FCL）/.test(document.querySelector('.omn-title').textContent) && /X社/.test(document.querySelector('.omn-title').textContent)));
  ok('社内用の注意と「X社の… 3 件の記録から」（Y社は入らない）', await p.evaluate(() => /社内用/.test(document.querySelector('.omn-int').textContent) && /3 件の記録から/.test(document.querySelector('.omn-meta').textContent)), await p.evaluate(() => document.querySelector('.omn-meta').textContent));
  const d = await p.evaluate(() => window.opsManualData());
  const bk = d.steps.find(s => s.l === 'ブッキング依頼');
  ok('流れはひな形の順（最初はブッキング依頼）', d.steps[0].l === 'ブッキング依頼' && d.steps.length >= 8, d.steps.map(s => s.l));
  ok('「いつ」は CY カットの 5 日前（3 件の平均・早い 6 日／遅い 4 日）', bk && bk.when && bk.when.avg === -5 && /CY カットの 5 日前/.test(bk.when.text) && /早い 6 日前／遅い 4 日前/.test(bk.when.text), bk && bk.when);
  ok('流れの日数「CY カット −5日」', bk && bk.when.short === 'CY カット −5日');
  ok('だれ＝サブコン（○○運送）', bk && bk.who === 'サブコン（○○運送）', bk && bk.who);
  ok('やり方：チーム共通の手順・X社だけ・○○運送だけの注意点・使うページ', bk && ['all', 'c', 's'].every(sc => bk.how.some(h => h.scope === sc)) && bk.how.some(h => h.kind === 'p'), bk && bk.how);
  ok('前の作業（ブッキング確定 ← ブッキング依頼）', d.steps.find(s => /ブッキング確定/.test(s.l)).pre.includes('ブッキング依頼'));
  ok('よくあるイレギュラー（3 件中 2 件）', d.irrs.length === 1 && d.irrs[0].n === 2 && /満載/.test(d.irrs[0].ir[0]), d.irrs);
  ok('書類の見本が手順書に出る', await p.evaluate(() => /ブッキング依頼書の見本\.pdf/.test(document.querySelector('.omn-step').textContent)));
  ok('用紙に作業ごとの中身（使うページはリンク）', await p.evaluate(() => document.querySelectorAll('.omn-step').length >= 8 && !!document.querySelector('.omn-step a[href="https://example.com/one"]')));
  // お客様を外す → 全お客様（4 件）・お客様だけのやり方は出ない
  await p.evaluate(() => document.querySelector('[data-omn="nocust"]').click()); await p.waitForTimeout(400);
  const d2 = await p.evaluate(() => window.opsManualData());
  ok('お客様を外すと全お客様の 4 件・「X社だけ」は出ない', d2.srcs.length === 4 && !d2.steps[0].how.some(h => h.scope === 'c'), d2.srcs.length);
  // 載せるもの：イレギュラーを外す
  await p.evaluate(() => { const c = document.querySelector('[data-inc="irr"]'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(300);
  ok('「よくあるイレギュラー」を外すと出ない', await p.evaluate(() => !document.querySelector('.omn-irr')));
  // 印刷：左の欄は印刷しない
  await p.emulateMedia({ media: 'print' });
  await p.evaluate(() => document.body.classList.add('omn-printing'));
  ok('印刷では左の欄とチェックリストを出さない', await p.evaluate(() => getComputedStyle(document.querySelector('.omn-side')).display === 'none' && getComputedStyle(document.getElementById('opmModal')).display === 'none'));
  await p.evaluate(() => document.body.classList.remove('omn-printing')); await p.emulateMedia({ media: 'screen' });
  if (process.env.OUT) { await p.evaluate(() => { document.querySelector('[data-inc="irr"]').click(); }); await p.evaluate(() => { const i = document.getElementById('omnCust'); i.value = 'X社'; i.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(400); await p.screenshot({ path: process.env.OUT }); }
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok('Esc は手順書だけ閉じる（チェックリストは開いたまま）', await p.evaluate(() => document.getElementById('opsManual').hidden && !document.getElementById('opmModal').hidden));
  await p.evaluate(() => document.querySelector('#opmModal [data-opm="close"]').click()); await p.waitForTimeout(300);
  // 進行管理のタブからも開ける
  await p.evaluate(() => window.switchCategory && window.switchCategory('ops')); await p.waitForTimeout(800);
  await p.evaluate(() => document.querySelector('#tab-ops [data-opt="hmore"]').click()); await p.waitForTimeout(300);
  ok('進行管理のタブの［⋯］に［📘 作業手順書］（Design 61）', await p.evaluate(() => !!document.querySelector('#tab-ops .opt-hmenu [data-opt="manual"]')));
  await p.evaluate(() => document.querySelector('#tab-ops [data-opt="manual"]').click()); await p.waitForTimeout(600);
  ok('タブから開くと全お客様で開く', await p.evaluate(() => !document.getElementById('opsManual').hidden && !document.getElementById('omnCust').value));
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();
  await b.close(); srv.close();
  console.log(fails ? fails + ' 件 FAIL' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
