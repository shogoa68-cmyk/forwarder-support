// 📥 進行管理：メール・メモから作業・締め切りを追加（決まりで読む／AI で読む）
//   node scripts/design-tests/ops-import-test.js   （CLASSIC=1 で現行／W=390 でスマホ幅）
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

  {
    const { ctx, p, errs } = await open();
    await goTab(p);
    const st = () => p.evaluate(() => JSON.parse(window.__db.quote_presets.find(r => r.id === 'B1').data.fields['qf-ops'] || 'null'));
    // ---- 決まりで読む（ブラウザだけ） ----
    const pure = await p.evaluate(() => window.opsParseTasks('CY CUT：12/5（金）12:00\nSI CUT 12/4、VGM CUT 12/4 17:00\nETD: Dec 8 / ETA: 2026年12月20日\n・インボイスを 12/3 までにご送付ください。\n・保険の手配をお願いいたします。\nよろしくお願いいたします。', '2026-12-01').map(x => [x.kind, x.type, x.name, x.date, x.note].join('|')));
    ok('決まりで読む：CY CUT・SI CUT・VGM・ETD・ETA の日付', ['deadline|cy_cut||2026-12-05|12:00', 'deadline|si_cut||2026-12-04|', 'deadline|vgm_cut||2026-12-04|17:00', 'deadline|etd||2026-12-08|', 'deadline|eta||2026-12-20|'].every(s => pure.includes(s)), pure);
    ok('決まりで読む：「までに」「お願いします」をやることに', pure.includes('task||インボイスを送付|2026-12-03|') && pure.includes('task||保険の手配||'), pure);
    ok('あいさつは拾わない', pure.length === 7, pure);
    const yr = await p.evaluate(() => window.opsParseTasks('CY OPEN 1/3', '2026-12-20')[0].date);
    ok('年の無い日付は先の日（12 月に 1/3 → 来年）', yr === '2027-01-03', yr);

    await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
    ok('チェックリストに［📥 メール・メモから追加］', await dom(p, () => !!document.querySelector('#opmModal [data-opm="import"]')));
    await clickSel(p, '#opmModal [data-opm="import"]'); await p.waitForTimeout(200);
    ok('押すと貼り付けの画面', await dom(p, () => !document.getElementById('opiModal').hidden && !!document.getElementById('opiText')));
    await clickSel(p, '#opiModal [data-opi="rule"]'); await p.waitForTimeout(200);
    ok('空のまま読むと読まない', await dom(p, () => !!document.getElementById('opiText')));
    await p.evaluate(() => { const t = document.getElementById('opiText'); t.value = 'CY CUT：' + window.__iso(5).slice(5).replace('-', '/') + ' 12:00\nSI CUT ' + window.__iso(4).slice(5).replace('-', '/') + '\n・保険の手配をお願いいたします。\n・通関書類の確認'; });
    await clickSel(p, '#opiModal [data-opi="rule"]'); await p.waitForTimeout(200);
    const rows = await dom(p, () => [...document.querySelectorAll('#opiModal .opi-row')].map(r => ({ on: r.querySelector('[data-f=on]').checked, kt: r.querySelector('[data-f=kt]').value, tg: r.querySelector('.opi-tg').textContent })));
    ok('読んだ結果の一覧（締め切り 2・作業 1）', rows.length === 3 && rows[0].kt === 'cy_cut' && rows[1].kt === 'si_cut' && rows[2].kt === 'task', rows);
    ok('同じ種類の締め切りがあれば「日付を入れる」', /CY カット.*日付を入れる/.test(rows[0].tg), rows);
    ok('足すボタンに件数', await dom(p, () => document.querySelector('#opiModal [data-opi="apply"]').textContent === '3 件を取り込む'));
    // 作業を外して、締め切りだけ足す
    await p.evaluate(() => { const c = document.querySelectorAll('#opiModal .opi-row [data-f=on]')[2]; c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); });
    ok('チェックを外すと件数が減る', await dom(p, () => document.querySelector('#opiModal [data-opi="apply"]').textContent === '2 件を取り込む'));
    await clickSel(p, '#opiModal [data-opi="apply"]'); await p.waitForTimeout(900);
    let s1 = await st();
    const cy = s1 && s1.dl.find(d => d.k === 'cy_cut'), si = s1 && s1.dl.find(d => d.k === 'si_cut');
    ok('CY カットに日付が入り、メモに時刻', cy && cy.d === await p.evaluate(() => window.__iso(5)) && cy.note === '12:00', cy);
    ok('SI カットに日付', si && si.d === await p.evaluate(() => window.__iso(4)), si);
    const lk = s1 && s1.s.find(x => x.dk === (cy || {}).id);
    ok('つないだ作業（バンニング）の期限もそろう', lk && lk.due === cy.d, lk);
    ok('外した作業は足さない', s1 && !s1.s.some(x => x.l.includes('保険')), s1 && s1.s.map(x => x.l));
    ok('画面は閉じ、申し送りに 1 行', await dom(p, () => document.getElementById('opiModal').hidden && (window.__db.quote_comments || []).some(c => /メール・メモから/.test(c.body || c.text || JSON.stringify(c)))));

    // ---- AI で読む ----
    await p.evaluate(() => {
      window.aiOcrStatus = async () => ({ ready: true });
      window.__aiSent = null;
      window.aiOcrPost = async (b) => { window.__aiSent = b; return { ok: true, items: [{ kind: 'task', type: '', name: '原産地証明の手配', date: window.__iso(3), note: '' }, { kind: 'deadline', type: 'free', name: '検査の立ち会い', date: window.__iso(6), note: '10:00' }], usage: null }; };
    });
    await clickSel(p, '#opmModal [data-opm="import"]'); await p.waitForTimeout(200);
    ok('開き直すと前の文は残らない', await dom(p, () => document.getElementById('opiText').value === ''));
    await p.evaluate(() => { document.getElementById('opiText').value = '山田様\n原産地証明をお願いします。taro@example.com'; });
    await clickSel(p, '#opiModal [data-opi="ai"]');
    await p.waitForSelector('.confirm-dialog');
    const pv = await dom(p, () => document.querySelector('.confirm-dialog pre').textContent);
    ok('送る前に伏せた文を見せる（メール・宛名を伏せる）', !pv.includes('taro@example.com') && !pv.includes('山田'), pv);
    await confirmOk(p, 'AI で読む（外部に送る）');
    ok('チェックが無いと送らない', await dom(p, () => window.__aiSent === null));
    await clickSel(p, '#opiModal [data-opi="ai"]');
    await p.waitForSelector('.confirm-dialog');
    await p.evaluate(() => { document.querySelector('.confirm-dialog .ei-ai-ck').checked = true; });
    await confirmOk(p, 'AI で読む（外部に送る）');
    const sent = await dom(p, () => window.__aiSent);
    ok('readTasks で今日の日付つきで送る', sent && sent.action === 'readTasks' && /^\d{4}-\d{2}-\d{2}$/.test(sent.today) && !sent.text.includes('taro@'), sent);
    const ai = await dom(p, () => [...document.querySelectorAll('#opiModal .opi-row')].map(r => r.querySelector('[data-f=kt]').value + '|' + ((r.querySelector('[data-f=name]') || {}).value || '')));
    ok('AI の結果が一覧に（作業・自由な締め切り）', ai.join() === 'task|原産地証明の手配,free|検査の立ち会い', ai);
    await clickSel(p, '#opiModal [data-opi="apply"]'); await p.waitForTimeout(900);
    s1 = await st(); const iso3 = await p.evaluate(() => window.__iso(3));
    ok('作業が足される（期限つき）', s1.s.some(x => x.l === '原産地証明の手配' && x.due === iso3), s1.s.map(x => x.l + ':' + x.due));
    ok('自由な名前の締め切りが足される', s1.dl.some(d => d.k === 'free' && d.l === '検査の立ち会い' && d.note === '10:00'), s1.dl);
    // ---- Esc はこの画面だけ閉じる ----
    await clickSel(p, '#opmModal [data-opm="import"]'); await p.waitForTimeout(200);
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ok('Esc はこの画面だけ閉じる（チェックリストは開いたまま）', await dom(p, () => document.getElementById('opiModal').hidden && !document.getElementById('opmModal').hidden));
    // ---- 編集中の案件では出さない ----
    await p.evaluate(() => window.opsOpen('B4')); await p.waitForTimeout(400);
    ok('他の人が編集中の案件には出さない（［＋ 追加 ▾］ごと隠す）', await dom(p, () => document.getElementById('opmHeadAdd').hidden && !document.querySelector('#opmPhBar [data-opm="import"]') && !document.querySelector('#opmBody [data-opm="import"]')));
    ok('ページのエラーなし', !errs.length, errs);
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? '\n' + fails + ' 件の失敗' : '\nすべて合格');
  process.exit(fails ? 1 : 0);
})();
