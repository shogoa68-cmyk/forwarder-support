// 🧰 進行管理：案件ごとのワークスペース（ファイル・リンク・船会社のページ・作業カードのもの／ops-progress.js wsHtml）
//   node scripts/design-tests/ops-workspace-test.js   （CLASSIC=1 で現行／W=390 でスマホ幅／SHOT=<dir> で写真）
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
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });
      db.quote_presets[0].data.fields['qf-cp-keys'] = JSON.stringify({ '1': { bk: 'ONEYTYOD1234500', vs: 'ONE HARMONY 025E', cr: 'ONE' } });
      // 🛰 サイバーポートの欄：基幹 ID・AI で読んだ SI・追いかけの名簿（取引番号で追う）
      db.quote_presets[0].data.fields['qf-core-ref'] = 'EXP2612015-00';
      db.quote_presets[0].data.fields['qf-ship-docs'] = JSON.stringify({ '1': { si: { shipper: { name: 'ABC商事' }, containers: [{ no: 'ONEU1234567' }], goods: [] }, at: '2026-12-14T03:00:00Z', by: 'me@x.com' } });
      db.cp_watch_targets = [{ id: 'w1', source: 'trade', trade_no: 'EXP_20261201_0042', title: 'EXP2612015-00', direction: 'export', trace: true, state: 'active', last_checked_at: '2026-12-16T22:05:00Z',
        snapshot: [{ k: 'v:ONE HARMONY:pol:atd', val: '2026-12-16 10:00', scope: '本船' }, { k: 'v:ONE HARMONY:pod:eta', val: '2027-01-02', scope: '本船' },
          { k: 'c:ONEU1234567:customs', val: '許可' }, { k: 'c:ONEU1234567:emptyOut', val: '2026-12-10' }, { k: 'c:ONEU1234567:delivAct', val: '2026-12-12' }, { k: 'c:ONEU1234567:gateIn', val: '2026-12-13' }, { k: 'c:ONEU1234567:shipDate', val: '2026-12-16' },
          { k: 'c:ONEU7654321:emptyOut', val: '2026-12-11' }, { k: 'c:ONEU7654321:delivAct', val: '2026-12-15' }, { k: 'c:ONEU7654321:gateIn', val: null }] }];
      db.quote_presets[1].data.fields['qf-core-ref'] = 'IMP2612001-00';
      db.quote_presets[1].data.fields['qf-cp-keys'] = JSON.stringify({ '1': { bl: 'ONEYBL000111', ctn: 'TCLU1111111' } });
      db.ops_jobs = [
        { id: 'J1', kind: 'spot', title: 'スポット輸出', customer: 'Y社', status: 'active', preset_id: null, updated_at: '2026-11-15T00:00:00Z', data: { dir: 'export', mode: '海上（FCL）', charges: [], ships: [] } },
        { id: 'J2', kind: 'regular', title: '毎月の定期便', customer: 'Z社', status: 'active', preset_id: null, updated_at: '2026-11-16T00:00:00Z', data: { dir: 'export', mode: '海上（FCL）', charges: [], ships: [{ id: 'S1', label: '11月便', date: '2026-11-01', billed: false, note: '', st: { v: 1, tpl: 'gen', s: [{ id: 'a1', l: '手配', d: false }] } }] } },
      ];
      db.ops_files = []; db.ops_notes = []; db.ops_guides = [];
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
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), created_by: 'me@x.com', updated_by: 'me@x.com', uploaded_by: 'me@x.com' }, t === 'ops_files' ? { file_size: 48213 } : {}, JSON.parse(JSON.stringify(o))));
              made.forEach(r => rows.push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (st.op === 'delete') { data = rows.filter(r => st.filters.every(f => f(r))).map(r => ({ id: r.id })); db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)) && !(t === 'quote_presets' && isLocked(r)));   // 編集ロック中は RLS で 0 行
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              data = hit.map(r => t === 'ops_jobs' ? JSON.parse(JSON.stringify(r)) : ({ id: r.id }));   // 本物は select('*') で行全体を返す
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
        storage: { from: bk => ({ upload: async (path, f) => { (window.__obj = window.__obj || []).push({ bk, path, size: f && f.size }); return { error: null }; }, remove: async ps => { window.__obj = (window.__obj || []).filter(o => !ps.includes(o.path)); return { error: null }; }, createSignedUrls: async () => ({ data: [], error: null }), download: async path => ({ data: new Blob(['x'], { type: 'application/pdf' }), error: null }), createSignedUrl: async (path, sec, o) => { (window.__signed = window.__signed || []).push({ path, dl: !!(o && o.download) }); return { data: { signedUrl: 'http://127.0.0.1:1/' + path }, error: null }; } }) },
      };
      window.supabase = { createClient: () => client };
    }, opts.missing || []);
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message + ' @ ' + String(e.stack || '').split('\n').slice(1, 3).join(' | ')));
    p.setDefaultTimeout(10000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1500);
    return { ctx, p, errs };
  }


  const click = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  const ops = (p, id) => p.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); const v = r && r.data.fields['qf-ops']; return v ? JSON.parse(v) : null; }, id);
  const { ctx, p, errs } = await open();
  const shot = async nm => { if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, nm + '.png') }); };
  const fileIn = async (sel, files) => { const h = await p.$(sel); await h.setInputFiles(files); await p.waitForTimeout(600); };
  const mkFile = (name, text) => ({ name, mimeType: /xlsx$/.test(name) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf', buffer: Buffer.from(text || 'x') });
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  const isPh = W <= 600;
  ok('チェックリストに［🧰 ワークスペース］（スマホは下の帯の［🧰］）', await p.evaluate(ph => !!document.querySelector(ph ? '#opmPhBar [data-opm="ws"]' : '#opmModal .opm-head-ws'), isPh));
  await click(p, isPh ? '#opmPhBar [data-opm="ws"]' : '#opmModal .opm-head-ws'); await p.waitForTimeout(500);
  ok('押すと右の引き出しにワークスペースが開く', await p.evaluate(() => { const d = document.getElementById('opmDrawer'); return !d.hidden && d.dataset.key === 'ws' && /ワークスペース/.test(d.querySelector('.opm-dr-head').textContent); }));
  ok('5 つの区画（サイバーポート・ファイル・リンク・船会社のページ・作業カードのもの）', await p.evaluate(() => [...document.querySelectorAll('#opmDrawer .opw-sec h4')].map(h => h.firstChild.textContent.trim()).join('|')) === '🛰 サイバーポート|📄 ファイル|🔗 リンク|🚢 船会社のページ|🗂 作業カードに付けたもの');
  // ---- リンク ----
  await click(p, '#opmDrawer [data-opm="wsaddopen"]'); await p.waitForTimeout(200);
  await p.fill('#opmDrawer .opw-ln-u', 'https://ecomm.one-line.com/one-ecom/booking'); await p.fill('#opmDrawer .opw-ln-t', 'ONE のブッキング画面');
  await p.selectOption('#opmDrawer .opw-ln-k', 'bk');
  await click(p, '#opmDrawer [data-opm="wslnadd"]'); await p.waitForTimeout(600);
  let o = await ops(p, 'B1');
  ok('リンクは案件の qf-ops の ws.ln に保存（名前・種類・だれ）', o && o.ws && o.ws.ln.length === 1 && o.ws.ln[0].t === 'ONE のブッキング画面' && o.ws.ln[0].k === 'bk' && o.ws.ln[0].by === 'me@x.com', o && o.ws);
  ok('保存しても作業のチェックリストはそのまま', o && Array.isArray(o.s) && o.s.length >= 6, o && o.s && o.s.length);
  await click(p, '#opmDrawer [data-opm="wsaddopen"]'); await p.waitForTimeout(200);
  await p.fill('#opmDrawer .opw-ln-u', '共有はこちら https://company.sharepoint.com/:x:/r/運賃計算.xlsx と https://ecomm.one-line.com/one-ecom/booking');
  await p.press('#opmDrawer .opw-ln-u', 'Enter'); await p.waitForTimeout(600);
  o = await ops(p, 'B1');
  ok('文の中の URL を取り出し、同じ URL は重ねない（Enter でも追加）', o.ws.ln.length === 2, o.ws.ln);
  ok('種類は URL から自動（SharePoint → エクセル・共有ファイル）', o.ws.ln[1].k === 'xl', o.ws.ln[1]);
  const kinds = await p.evaluate(() => [...document.querySelectorAll('#opmDrawer .opw-l .opw-kd')].map(e => e.textContent));
  ok('一覧は種類の順（ブッキング → エクセル）に札つきで並ぶ', kinds.join('|') === 'ブッキング|エクセル・共有ファイル', kinds);
  ok('リンクは新しいタブで開く（noopener）', await p.evaluate(() => [...document.querySelectorAll('#opmDrawer .opw-l a.opw-a')].every(a => a.target === '_blank' && /noopener/.test(a.rel))));
  await p.evaluate(() => { const s = document.querySelector('#opmDrawer .opw-kd-sel[data-k="1"]'); s.value = 'doc'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(500);
  o = await ops(p, 'B1');
  ok('種類はあとから選び直せる', o.ws.ln[1].k === 'doc', o.ws.ln[1]);
  await click(p, '#opmDrawer [data-opm="wsren"][data-k="1"]'); await p.waitForTimeout(200);
  await p.fill('#opmDrawer .opw-ren', '運賃計算（共有）'); await p.press('#opmDrawer .opw-ren', 'Enter'); await p.waitForTimeout(500);
  o = await ops(p, 'B1');
  ok('［✎］で名前を変えられる', o.ws.ln[1].t === '運賃計算（共有）', o.ws.ln[1]);
  ok('いまのワークスペースは引き出しに開いたまま', await p.evaluate(() => document.getElementById('opmDrawer').dataset.key === 'ws'));
  // ---- ファイル ----
  await fileIn('#opmDrawer .opw-f-in', [mkFile('バンニング計画.xlsx', 'v1')]);
  let fl = await p.evaluate(() => window.__db.ops_files.map(f => ({ t: f.target, s: f.step_id, n: f.file_name })));
  ok('ファイルは ops_files に target＝q:<案件>・step_id＝ws で置く（SQL 不要）', fl.length === 1 && fl[0].t === 'q:B1' && fl[0].s === 'ws' && fl[0].n === 'バンニング計画.xlsx', fl);
  ok('保存領域（ops-files）にも置く', await p.evaluate(() => (window.__obj || []).some(o => o.bk === 'ops-files')));
  ok('一覧にファイル名・置いた人', await p.evaluate(() => { const f = document.querySelector('#opmDrawer .opw-f'); return !!f && /バンニング計画\.xlsx/.test(f.textContent) && /自分/.test(f.textContent); }));
  await p.evaluate(() => { window.__db.ops_files.forEach(f => { f.created_at = '2026-12-01T00:00:00Z'; }); });
  await fileIn('#opmDrawer .opw-rep-in', [mkFile('手元で直した.xlsx', 'v2')]);
  fl = await p.evaluate(() => window.__db.ops_files.map(f => f.file_name));
  ok('［⟳ 差し替え］は元の名前のまま新しい版として置く', fl.length === 2 && fl.every(n => n === 'バンニング計画.xlsx'), fl);
  ok('一覧は 1 行のまま「前の版 1」', await p.evaluate(() => document.querySelectorAll('#opmDrawer .opw-f').length === 1 && /前の版 1/.test(document.querySelector('#opmDrawer .opw-f').textContent)));
  await p.evaluate(() => { const a = window.__db.ops_files; a[1].created_at = '2026-12-02T00:00:00Z'; });
  await fileIn('#opmDrawer .opw-f-in', [mkFile('バンニング計画.xlsx', 'v3')]);
  fl = await p.evaluate(() => window.__db.ops_files.map(f => f.created_at));
  ok('同じ名前をもう一度置くと、1 つ前の版だけ残す（いちばん古い版は消す）', fl.length === 2 && !fl.includes('2026-12-01T00:00:00Z'), fl);
  await click(p, '#opmDrawer [data-opm="wsver"]'); await p.waitForTimeout(200);
  ok('「前の版」を押すと前の版が開く（保存・消すつき）', await p.evaluate(() => document.querySelectorAll('#opmDrawer .opw-vers li').length === 1 && !!document.querySelector('#opmDrawer .opw-vers [data-opm="wsfdl"]')));
  await p.evaluate(() => { const c0 = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__dlName = this.download; return; } return c0.call(this); }; });
  await click(p, '#opmDrawer .opw-f [data-opm="wsfdl"]'); await p.waitForTimeout(300);
  ok('［⬇ 保存］は元の名前で保存する署名つきリンク', await p.evaluate(() => (window.__signed || []).some(s => s.dl) && window.__dlName === 'バンニング計画.xlsx'));
  await fileIn('#opmDrawer .opw-f-in', [mkFile('INV.pdf', 'p')]);
  ok('別の名前のファイルは別の行（新しい順）', await p.evaluate(() => [...document.querySelectorAll('#opmDrawer .opw-f .opw-f-name span')].map(e => e.textContent).join('|')) === 'INV.pdf|バンニング計画.xlsx');
  ok('見出しのボタンに数（リンク 2＋ファイル 2）', isPh ? await p.evaluate(() => /🧰 4/.test(document.querySelector('#opmPhBar [data-opm="ws"]').textContent)) : await p.evaluate(() => document.getElementById('opmWsN').textContent.trim() === '4'));
  // ---- 船会社のページ（自動） ----
  const trk = await p.evaluate(() => { const s = document.querySelector('#opmDrawer .opw-auto'); return s ? s.textContent : ''; });
  ok('手がかり（ONE・ブッキング番号・本船名）から追跡・動静のリンクが並ぶ', /ONE/.test(trk) && /ONEYTYOD1234500/.test(trk) && /本船/.test(trk), trk.slice(0, 200));
  // ---- 作業カードのもの ----
  await p.evaluate(() => { window.__db.ops_files.push({ id: 'fx1', target: 'q:B1', step_id: 'STEPID', storage_path: 'x/y.pdf', file_name: 'BLドラフト.pdf', file_size: 10, uploaded_by: 'me@x.com', created_at: '2026-12-03T00:00:00Z' }); });
  const sid = await p.evaluate(() => { const r = window.__db.quote_presets[0]; const st = JSON.parse(r.data.fields['qf-ops']); const x = st.s[1]; x.ln = [{ u: 'https://example.com/cy', t: 'CY の搬入予約', by: 'me@x.com', at: '' }]; window.__db.ops_files.forEach(f => { if (f.step_id === 'STEPID') f.step_id = x.id; }); r.data.fields['qf-ops'] = JSON.stringify(st); const cr = (window.cloudGetAllRows ? window.cloudGetAllRows() : []).find(q => q.id === 'B1'); if (cr) cr.data.fields['qf-ops'] = r.data.fields['qf-ops']; return x.id; });
  await p.evaluate(() => { document.querySelector('#opmModal [data-opm="close"]').click(); }); await p.waitForTimeout(300);
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  await click(p, isPh ? '#opmPhBar [data-opm="ws"]' : '#opmModal .opm-head-ws'); await p.waitForTimeout(600);
  const stp = await p.evaluate(() => [...document.querySelectorAll('#opmDrawer .opw-steps li')].map(l => l.textContent.replace(/\s+/g, ' ')));
  ok('作業カードのリンク・添付もまとめて見える（どの作業か付き）', stp.length === 2 && stp.some(t => /CY の搬入予約/.test(t)) && stp.some(t => /BLドラフト\.pdf/.test(t)) && stp.every(t => /「/.test(t)), stp);
  ok('ワークスペースのファイルは作業カードの添付には混ざらない', await p.evaluate(() => !/バンニング計画/.test(document.querySelector('#opmDrawer .opw-steps').textContent)));
  await p.evaluate(() => document.querySelectorAll('.toast, .quote-toast, [class*="toast"]').forEach(e => { if (e.closest('#opmModal')) return; e.style.display = 'none'; }));
  await shot('ws-' + (isPh ? 'phone' : 'pc'));
  await p.evaluate(() => { const s = document.querySelector('#opmDrawer .opw-auto'); s && s.scrollIntoView({ block: 'start' }); });
  await shot('ws-' + (isPh ? 'phone' : 'pc') + '-2');
  await click(p, '#opmDrawer .opw-from'); await p.waitForTimeout(400);
  ok('「作業名」を押すとその作業カードが開く', await p.evaluate(sid => document.getElementById('opmDrawer').dataset.key === 'c:' + sid, sid));
  // ---- ひな形から作り直してもリンクは残る ----
  await p.evaluate(() => { window.uiConfirm = async () => true; });
  await p.evaluate(() => { const b = document.querySelector('#opmModal [data-opm="reset"]'); b && b.click(); }); await p.waitForTimeout(600);
  o = await ops(p, 'B1');
  ok('ひな形から作り直してもワークスペースのリンクは残る', o && o.ws && o.ws.ln.length === 2, o && o.ws);
  // ---- 一覧の札 ----
  await p.evaluate(() => { document.querySelector('#opmModal [data-opm="close"]').click(); }); await p.waitForTimeout(300);
  await p.evaluate(() => window.opsGoTab && window.opsGoTab('active')); await p.waitForTimeout(1200);
  await click(p, '#tab-ops [data-opt="view"][data-v="list"]'); await p.waitForTimeout(600);
  const chipTx = await p.evaluate(() => { const c = document.querySelector('#tab-ops .opt-ws'); return c ? c.textContent.trim() : ''; });
  ok('進行管理の一覧の行に「🧰 4」の札', chipTx === '🧰 4', chipTx);
  await click(p, '#tab-ops .opt-ws'); await p.waitForTimeout(800);
  ok('札を押すとチェックリストとワークスペースが開く', await p.evaluate(() => !document.getElementById('opmModal').hidden && document.getElementById('opmDrawer').dataset.key === 'ws'));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok('Esc でワークスペースだけ閉じる', await p.evaluate(() => !document.getElementById('opmModal').hidden && document.getElementById('opmDrawer').hidden));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  // ---- 見積なしの進行 ----
  const linkJob = async () => {
    await click(p, '#opmDrawer [data-opm="wsaddopen"]'); await p.waitForTimeout(200);
    await p.fill('#opmDrawer .opw-ln-u', 'https://www.maersk.com/tracking'); await p.press('#opmDrawer .opw-ln-u', 'Enter'); await p.waitForTimeout(600);
  };
  await p.evaluate(() => window.opsOpenJob ? null : null);
  await p.evaluate(() => { const b = [...document.querySelectorAll('#tab-ops .opt-row')].find(r => /スポット輸出/.test(r.textContent)); return b; });
  await p.evaluate(() => window.__opsTest && window.__opsTest.openJobSteps ? window.__opsTest.openJobSteps('J1') : null);
  const hasHook = await p.evaluate(() => !!(window.__opsTest && window.__opsTest.openJobSteps));
  if (hasHook) {
    await click(p, isPh ? '#opmPhBar [data-opm="ws"]' : '#opmModal .opm-head-ws'); await p.waitForTimeout(400);
    await linkJob();
    const j1 = await p.evaluate(() => window.__db.ops_jobs.find(j => j.id === 'J1').data);
    ok('スポットの進行のリンクは ops_jobs の data.ws に保存', j1.ws && j1.ws.ln.length === 1 && j1.ws.ln[0].k === 'trk', j1.ws);
    await fileIn('#opmDrawer .opw-f-in', [mkFile('スポット.xlsx', 's')]);
    ok('スポットのファイルは target＝j:<進行>', await p.evaluate(() => window.__db.ops_files.some(f => f.target === 'j:J1' && f.step_id === 'ws')));
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    await p.evaluate(() => window.__opsTest.openJobSteps('J2', 'S1')); await p.waitForTimeout(400);
    await click(p, isPh ? '#opmPhBar [data-opm="ws"]' : '#opmModal .opm-head-ws'); await p.waitForTimeout(400);
    ok('レギュラーは便から開いても「この取引（全部の便）」', await p.evaluate(() => /この取引（全部の便）/.test(document.querySelector('#opmDrawer .opm-dr-head').textContent)));
    await fileIn('#opmDrawer .opw-f-in', [mkFile('定期便.xlsx', 'r')]);
    ok('レギュラーのファイルは便ではなく取引（target＝j:<進行>）に置く', await p.evaluate(() => window.__db.ops_files.some(f => f.target === 'j:J2' && f.step_id === 'ws') && !window.__db.ops_files.some(f => f.target === 'j:J2:S1')));
    await linkJob();
    const j2 = await p.evaluate(() => window.__db.ops_jobs.find(j => j.id === 'J2').data);
    ok('レギュラーのリンクは data.ws（便の st ではない）', j2.ws && j2.ws.ln.length === 1 && !(j2.ships[0].st.ws), j2.ws);
  } else ok('試験用の入口 window.__opsTest.openJobSteps がある', false);
  // ---- 🛰 サイバーポートの欄（状態と入口だけ） ----
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  await p.evaluate(() => { const m = document.getElementById('opmModal'); if (m && !m.hidden) { const c = m.querySelector('[data-opm="close"]'); c && c.click(); } });
  await p.evaluate(() => {
    window.uiConfirm = async () => true; window.__cpCalls = [];
    window.CyberPort = {
      tradesSearch: async q => { window.__cpCalls.push('search'); return { data: [{ tradeNo: 'EXP_20261201_0042', tradeName: 'EXP2612015-00', tradeType: 'Export' }] }; },
      get: async path => { window.__cpCalls.push(path); if (/GetCreatable/.test(path)) return { data: [{ reportCode: 'SI', reportName: '船積依頼書', apiPath: '/API/v2/ShippingInstructions' }] }; return { data: [] }; },
      reportKeys: async k => { window.__cpCalls.push(k.dry ? 'dry' : 'write'); return k.dry ? { changed: ['本船名： → ONE HARMONY'], existing: false } : { changed: ['本船名'], logged: true }; },
    };
  });
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  await click(p, isPh ? '#opmPhBar [data-opm="ws"]' : '#opmModal .opm-head-ws'); await p.waitForTimeout(800);
  const cpTx = await p.evaluate(() => { const s = document.querySelector('#opmDrawer .opw-cp'); return s ? s.textContent.replace(/\s+/g, ' ') : ''; });
  ok('🛰 欄：基幹 ID・追跡中・取引番号・最後の自動確認', /EXP2612015-00/.test(cpTx) && /追跡中/.test(cpTx) && /取引番号 EXP_20261201_0042/.test(cpTx) && /最後の自動確認/.test(cpTx), cpTx.slice(0, 300));
  const ms = await p.evaluate(() => [...document.querySelectorAll('#opmDrawer .opw-ms')].map(e => e.className.replace('opw-ms ', '') + ':' + e.textContent.replace(/\s+/g, '')));
  ok('出港＝実績（12/16 ✓）・入港＝予定（1/2）・空コン返却＝まだ', ms.length === 3 && /is-done:出港12\/16✓実績/.test(ms[0]) && /is-plan:入港1\/2予定/.test(ms[1]) && /is-none:空コン返却—/.test(ms[2]), ms);
  ok('帳票：SI は読み取り済み（荷主）・船積依頼書はまだ', /SI（AI で読んだもの） ?荷主 ABC商事/.test(cpTx) && /読み取り済み/.test(cpTx) && /まだ提出していません/.test(cpTx), cpTx);
  ok('管理者には［📝 SI を書き込む］', await p.evaluate(() => !!document.querySelector('#opmDrawer .opw-cp [data-opm="wscp"][data-a="write"]')));
  ok('［SI を開く・直す］は今の SI の読み取り（sdread）を呼ぶ', await p.evaluate(() => { const b = document.querySelector('#opmDrawer .opw-cp [data-oid="sdread"]'); return !!b && !!b.closest('.oid-sec[data-oid-kind="case"][data-oid-id="B1"]'); }));
  await click(p, '#opmDrawer .opw-cp [data-a="check"]'); await p.waitForTimeout(800);
  ok('［サイバーポートで確認］でワークスペースを閉じ、チェックリスト下の欄で取引を確認', await p.evaluate(() => document.getElementById('opmDrawer').hidden && document.querySelector('#opmBody .opm-more').open && /EXP_20261201_0042/.test((document.querySelector('#opmBody .oid-pane') || {}).textContent || '')));
  await click(p, isPh ? '#opmPhBar [data-opm="ws"]' : '#opmModal .opm-head-ws'); await p.waitForTimeout(500);
  await click(p, '#opmDrawer .opw-cp [data-a="write"]'); await p.waitForTimeout(1000);
  ok('［SI を書き込む］で帳票を調べ、書き込みの欄（管理者）を開く', await p.evaluate(() => !!document.querySelector('#opmBody .oid-repw [data-oid="repw"]') && window.__cpCalls.some(c => /GetCreatable/.test(c))));
  await click(p, '#opmBody .oid-repw [data-oid="repw"]'); await p.waitForTimeout(1200);
  const sub = await p.evaluate(() => { const v = window.__db.quote_presets[0].data.fields['qf-cp-sub']; return v ? JSON.parse(v) : null; });
  ok('提出したら、だれ・いつを案件データ（qf-cp-sub）に控える', sub && sub['1'] && sub['1'].si && sub['1'].si.by === 'me@x.com' && !!sub['1'].si.at, sub);
  await click(p, isPh ? '#opmPhBar [data-opm="ws"]' : '#opmModal .opm-head-ws'); await p.waitForTimeout(500);
  ok('ワークスペースに「提出済み」と提出した人', await p.evaluate(() => { const t = document.querySelector('#opmDrawer .opw-cp').textContent; return /提出済み/.test(t) && /自分 が提出/.test(t); }));
  await p.evaluate(() => { const s = document.querySelector('#opmDrawer .opw-cp'); s && s.scrollIntoView({ block: 'start' }); });
  await shot('ws-cp-' + (isPh ? 'phone' : 'pc'));
  await p.evaluate(() => { window._myRole = 'member'; }); await click(p, '#opmDrawer [data-opm="wscp"][data-a="check"]'); await p.waitForTimeout(400);
  await click(p, isPh ? '#opmPhBar [data-opm="ws"]' : '#opmModal .opm-head-ws'); await p.waitForTimeout(400);
  ok('管理者でなければ［SI を書き込む］は出ない', await p.evaluate(() => !!document.querySelector('#opmDrawer .opw-cp') && !document.querySelector('#opmDrawer .opw-cp [data-a="write"]')));
  await click(p, '#opmDrawer .opw-cp [data-a="ids"]'); await p.waitForTimeout(400);
  ok('［基幹 ID・手がかりを直す］でチェックリスト下の基幹 ID の欄へ', await p.evaluate(() => document.getElementById('opmDrawer').hidden && document.activeElement && document.activeElement.classList.contains('oid-in')));
  await p.evaluate(() => { window._myRole = 'admin'; const c = document.querySelector('#opmModal [data-opm="close"]'); c && c.click(); }); await p.waitForTimeout(300);
  // ---- 📦 コンテナ追跡 ----
  await p.evaluate(() => { const c = document.querySelector('#opmModal [data-opm="close"]'); c && c.click(); }); await p.waitForTimeout(300);
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  await click(p, isPh ? '#opmPhBar [data-opm="ws"]' : '#opmModal .opm-head-ws'); await p.waitForTimeout(600);
  const cts = await p.evaluate(() => [...document.querySelectorAll('#opmDrawer .opw-ctn')].map(c => ({ no: c.querySelector('.opw-ctn-no').textContent, ok: c.querySelectorAll('.opw-step.is-ok').length, now: (c.querySelector('.opw-step.is-now') || {}).textContent || '', f: (c.querySelector('.opw-ctn-f') || {}).textContent || '' })));
  ok('📦 コンテナ追跡：写しのコンテナが 2 本（番号・通関）', cts.length === 2 && /ONEU1234567通関 許可/.test(cts[0].no) && /ONEU7654321/.test(cts[1].no), cts);
  ok('輸出は 空コン搬出→搬入→ゲートイン→船積（最後に済んだ所に日付）', /船積 12\/16/.test(cts[0].now) && cts[0].ok === 3 && /船積 済み ✓/.test(cts[0].f) && /搬入 12\/15/.test(cts[1].now) && cts[1].ok === 1, cts);
  ok('コンテナごとに船会社（ONE）の追跡リンク', /ONE で追跡/.test(cts[0].f) && await p.evaluate(() => [...document.querySelectorAll('#opmDrawer .opw-ctn a')].every(a => a.target === '_blank' && /noopener/.test(a.rel))), cts);
  ok('ふだんは COLINS に問い合わせない（写しだけ）', await p.evaluate(() => !window.__cpCalls.some(c => c === 'colins')));
  await p.evaluate(() => { window.CyberPort.colinsContainers = async (dir, no) => { window.__cpCalls.push('colins'); window.__colinsAsk = (window.__colinsAsk || []).concat([dir + ':' + no]); return { data: no === 'ONEU7654321' ? [{ container: { containerNo: 'ONEU7654321' }, emptyContainerPickup: { actualAt: '2026-12-11' }, loadedContainerDelivery: { actualAt: '2026-12-15' }, gateInDate: '2026-12-17' }] : [] }; }; });
  await click(p, '#opmDrawer [data-opm="wsctn"]'); await p.waitForTimeout(800);
  const after = await p.evaluate(() => ({ ask: window.__colinsAsk, now: [...document.querySelectorAll('#opmDrawer .opw-ctn')].map(c => (c.querySelector('.opw-step.is-now') || {}).textContent || ''), meta: document.querySelector('#opmDrawer .opw-ctns').textContent }));
  ok('［🔄 今すぐ調べる］は輸出でコンテナ番号ごとに COLINS を読み、表示を新しくする', after.ask && after.ask.join('|') === 'export:ONEU1234567|export:ONEU7654321' && /ゲートイン 12\/17/.test(after.now[1]) && /COLINS で調べた結果/.test(after.meta), after);
  ok('今すぐ調べても案件データには書かない', await p.evaluate(() => !/12-17/.test(JSON.stringify(window.__db.quote_presets[0].data.fields))));
  await p.evaluate(() => { const c = document.querySelector('#opmModal [data-opm="close"]'); c && c.click(); }); await p.waitForTimeout(300);
  await p.evaluate(() => window.opsOpen('B2')); await p.waitForTimeout(500);
  await click(p, isPh ? '#opmPhBar [data-opm="ws"]' : '#opmModal .opm-head-ws'); await p.waitForTimeout(500);
  const imp = await p.evaluate(() => { const s = document.querySelector('#opmDrawer .opw-ctns'); return s ? s.textContent : ''; });
  ok('写しが無いコンテナ（手がかりの番号）は「まだ COLINS の情報がありません」', /TCLU1111111/.test(imp) && /まだ COLINS の情報がありません/.test(imp), imp);
  await p.evaluate(() => { const iso = window.__iso; window.CyberPort.colinsContainers = async (dir, no) => { window.__colinsAsk2 = dir + ':' + no; return { data: [{ container: { containerNo: 'TCLU1111111' }, containerStatus: { customClearanceStatus: '許可' }, loadedContainerPickup: { availableAt: iso(-3), actualAt: iso(-1), dueAt: iso(-2) }, gateOutDate: iso(-1), emptyContainerReturn: { dueAt: iso(1) } }] }; }; });
  await click(p, '#opmDrawer [data-opm="wsctn"]'); await p.waitForTimeout(800);
  const imp2 = await p.evaluate(() => { const c = document.querySelector('#opmDrawer .opw-ctn'); return { ask: window.__colinsAsk2, steps: [...c.querySelectorAll('.opw-step')].map(e => e.textContent.replace(/ .*/, '') + (e.classList.contains('is-ok') ? '+' : e.classList.contains('is-now') ? '*' : '-')).join(','), dl: [...c.querySelectorAll('.opw-ctn-dl')].map(e => e.className + ':' + e.textContent) }; });
  ok('輸入は 搬出可能→搬出→ゲートアウト→空コン返却・返却期限が近いと橙（搬出済みなら搬出期限は出さない）', imp2.ask === 'import:TCLU1111111' && imp2.steps === '搬出可能+,搬出+,ゲートアウト*,空コン返却-' && imp2.dl.length === 1 && /is-near:返却期限/.test(imp2.dl[0]), imp2);
  await p.evaluate(() => { const s = document.querySelector('#opmDrawer .opw-cp'); s && s.scrollIntoView({ block: 'start' }); });
  await shot('ws-ctn-imp-' + (isPh ? 'phone' : 'pc'));
  await p.evaluate(() => { const c = document.querySelector('#opmModal [data-opm="close"]'); c && c.click(); }); await p.waitForTimeout(300);
  await p.evaluate(() => { const r = window.__db.quote_presets[1]; delete r.data.fields['qf-core-ref']; if (window.cloudGetAllRows) { const x = (window.cloudGetAllRows() || []).find(y => y.id === 'B2'); if (x && x.data && x.data.fields) delete x.data.fields['qf-core-ref']; } });
  await p.evaluate(() => window.opsOpen('B2')); await p.waitForTimeout(500);
  await click(p, isPh ? '#opmPhBar [data-opm="ws"]' : '#opmModal .opm-head-ws'); await p.waitForTimeout(500);
  ok('基幹 ID の無い案件は「基幹 ID がまだありません」＋［基幹 ID を入れる ›］', await p.evaluate(() => { const s = document.querySelector('#opmDrawer .opw-cp'); return !!s && /基幹 ID がまだありません/.test(s.textContent) && !!s.querySelector('[data-a="ids"]') && !s.querySelector('.opw-mss'); }));
  ok('画面のエラーなし', !errs.length, errs);
  await ctx.close(); await b.close(); srv.close();
  console.log(fails ? '\n' + fails + ' 件失敗' : '\nすべて成功');
  process.exit(fails ? 1 : 0);
})();
