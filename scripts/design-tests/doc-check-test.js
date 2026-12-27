// 🔍 書類の食い違いチェック（js/quote/doc-check.js・2026-12）
//   node scripts/design-tests/doc-check-test.js   （W=390 でスマホ幅・SHOT=<フォルダ> で写真）
//   AI（ai-ocr）は偽物の応答。PDF の文字は pdf.js の偽物（window.__pdfText）で渡す
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');

const AI = { reqs: [], doc: () => ({}) };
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
  // ✍ 宛先の札（2026-12）：札のアドレスを「, 」でつないで読む／札を外して入れ直す
  const chipVal = (pg, k) => pg.evaluate(k => [...document.querySelectorAll('#omcComp [data-chips="' + k + '"] .omc-chip-t')].map(b => b.childNodes[0].textContent).join(', '), k);
  const setAddr = async (pg, k, v) => {
    await pg.evaluate(k => { let x; while ((x = document.querySelector('#omcComp [data-chips="' + k + '"] [data-omc="chipx"]'))) x.click(); }, k);
    await pg.fill('#omcComp [data-cfq="' + k + '"]', v); await pg.press('#omcComp [data-cfq="' + k + '"]', 'Enter');
  };

  async function open(opts) {
    opts = opts || {};
    const ctx = await b.newContext(opts && opts.phone ? { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, locale: 'ja-JP', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' } : { viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
    // パソコンの返信・新規は Outlook で開く（2026-12・ops-outlook.js）。ここではアプリから送る作り（スマホ・⋯ の予備と同じ）を試すので、Outlook の判定を止める
    await ctx.addInitScript(() => { window.__olPC = false; });
    if (process.env.CLASSIC) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: false, doc: false })); } catch (e) {} });
    await ctx.addInitScript(arg => {
      const missing = arg.missing;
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
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: arg.md || [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      if (arg.oc) db.ops_chat = arg.oc;
      if (arg.qc) db.quote_comments = arg.qc;
      if (arg.as) db.app_settings = arg.as;
      Object.assign(db.quote_presets[0].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });
      window.__iso = iso;
      window.__db = db; window.__writes = [];
      const isLocked = r => r.locked_by && r.locked_by !== 'me@x.com' && (Date.now() - new Date(r.locked_at).getTime()) < 90000;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null };
        const api = {
          select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is(k, v) { if (v === null) st.filters.push(r => r[k] == null); return api; }, ilike() { return api; }, like(k, pat) { const pre = String(pat).replace(/%$/, ''); st.filters.push(r => String(r[k] || '').startsWith(pre)); return api; },
          gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; },
          in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          upsert(o, oc) { st.op = 'insert'; st.payload = o; st.oc = oc && oc.onConflict; return api; }, insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; }, delete() { st.op = 'delete'; return api; },
          single() { st.single = true; return api; }, maybeSingle() { st.single = true; return api; },
          then(res, rej) {
            if (window.__missing.includes(t)) return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation "public.' + t + '" does not exist' } }).then(res, rej);
            if ((window.__fail || []).includes(t)) return Promise.resolve({ data: null, error: { message: 'TypeError: Load failed' } }).then(res, rej);   // 電波が切れた・ログインの更新中
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert' && st.oc) {
              const ks = st.oc.split(','), made = [];
              [].concat(st.payload).forEach(o => { const ex = rows.find(r => ks.every(k => r[k] === o[k])); if (ex) { Object.assign(ex, JSON.parse(JSON.stringify(o)), { updated_at: new Date().toISOString() }); made.push(ex); } else { const r = Object.assign({ id: 'd' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), created_by: 'me@x.com' }, JSON.parse(JSON.stringify(o))); rows.push(r); made.push(r); } });
              window.__writes.push({ t, op: 'upsert', payload: JSON.parse(JSON.stringify(st.payload)) });
              return Promise.resolve({ data: made.map(r => JSON.parse(JSON.stringify(r))), error: null }).then(res, rej);
            }
            if (st.op === 'insert') {
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), created_by: 'me@x.com', updated_by: 'me@x.com', uploaded_by: 'me@x.com' }, JSON.parse(JSON.stringify(o))));
              if (t === 'ops_mailboxes') made.forEach(r => { if (rows.some(x => x.target === r.target)) { r.__dup = 1; } r.token = 'k7f3q9x2ab'; r.active = true; r.trusted = []; r.ai_off = false; });
              if (made.some(r => r.__dup)) return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate' } }).then(res, rej);
              made.forEach(r => rows.push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (st.op === 'delete') { data = rows.filter(r => st.filters.every(f => f(r))).map(r => ({ id: r.id })); db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)) && !(t === 'quote_presets' && isLocked(r)));   // 編集ロック中は RLS で 0 行
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              if (t === 'ops_mail_docs') hit.forEach(r => { r.moved_by = r.moved_at ? (r.moved_by || 'me@x.com') : null; });   // サーバーのトリガーの代わり
              data = t === 'ops_mail_docs' ? hit.map(r => JSON.parse(JSON.stringify(r))) : hit.map(r => ({ id: r.id }));
              window.__writes.push({ t, op: 'update', n: hit.length });
            } else {
              data = rows.filter(r => st.filters.every(f => f(r))).map(r => JSON.parse(JSON.stringify(r)));
              if (t === 'ops_mail_docs') data.forEach(r => { const c = (db.ops_chat || []).find(x => x.id === r.chat_id); r.ops_chat = c ? { target: c.target } : null; });
              if (st.single) data = data[0] || null;
            }
            return Promise.resolve({ data, error: null }).then(res, rej);
          },
        };
        return api;
      };
      const ch = { on(ev, f, cb) { if (typeof cb === 'function') (window.__rt = window.__rt || []).push({ f, cb }); return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() { return Promise.resolve(); }, presenceState() { return {}; } };
      const user = { email: 'me@x.com', user_metadata: { full_name: '自分' } };
      const client = {
        from: qb, rpc: (name, a) => { (window.__rpc = window.__rpc || []).push({ name, a }); if (name === 'ops_chat_handled') { const v = a && a.p_undo ? null : { by: 'me@x.com', at: new Date().toISOString(), how: 'button' }; const r = (db.ops_chat || []).find(x => x.id === (a && a.p_id)); if (r) { r.handled = v; r.urgent_ack = v; } return Promise.resolve({ data: v, error: null }); } return Promise.resolve({ data: name === 'get_my_role' ? 'admin' : (name === 'quote_acquire_lock' ? 'OK' : null), error: null }); }, channel: () => ch, removeChannel() {},
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } },
        storage: { from: bk => ({ upload: async (path, f) => { (window.__obj = window.__obj || []).push({ bk, path, size: f && f.size }); return { error: null }; }, remove: async ps => { window.__obj = (window.__obj || []).filter(o => !ps.includes(o.path)); return { error: null }; }, createSignedUrls: async () => ({ data: [], error: null }), download: async path => { const f = (window.__files || {})[path]; return { data: f ? await f() : new Blob(['x'], { type: 'application/pdf' }), error: null }; }, createSignedUrl: async (path, sec, o) => { (window.__signed = window.__signed || []).push({ path, dl: !!(o && o.download) }); return { data: { signedUrl: 'http://127.0.0.1:1/' + path }, error: null }; } }) },
      };
      window.supabase = { createClient: () => client };
    }, { missing: opts.missing || [], md: opts.md || [], oc: opts.oc || null, qc: opts.qc || null, as: opts.as || null });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    // 偽の pdf.js：ファイルの中身（文字）を鍵に、ページの文字を返す
    await ctx.addInitScript(() => {
      window.pdfjsLib = { version: 'x', GlobalWorkerOptions: { workerSrc: 'x' }, getDocument: ({ data }) => ({ promise: (async () => {
        const key = new TextDecoder().decode(data); const lines = (window.__pdfText || {})[key] || [];
        return { numPages: 1, getPage: async () => ({ getViewport: ({ scale }) => ({ width: 600 * scale, height: 800 * scale, scale, transform: [scale, 0, 0, -scale, 0, 800 * scale] }), render: () => ({ promise: Promise.resolve() }),
          getTextContent: async () => ({ items: lines.flatMap((l, i) => String(l).split('\t').map((s, j) => ({ str: s, transform: [10, 0, 0, 10, 20 + j * 300, 780 - i * 14], width: s.length * 5, height: 10 }))) }) }) };
      })() }) };
    });
    await ctx.route('**/functions/v1/ai-ocr', async (r) => {
      const body = JSON.parse(r.request().postData() || '{}');
      AI.reqs.push(body);
      const send = (j) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(j) });
      if (body.action === 'status') return send({ ok: true, ready: true, reason: '' });
      if (body.action === 'usage') return send({ ok: true, rows: [] });
      if (body.action !== 'docCheck') return send({ ok: false, error: 'bad_action', message: 'x' });
      const U = { model: 'claude-sonnet-5-5', input: 3000, output: 500, cacheRead: 0, cacheWrite: 0, total: 3500, usd: 0.011 };
      if (body.op === 'same') return send({ ok: true, items: body.pairs.map((p, i) => ({ i, verdict: /MOTOR VEHICLE/i.test(p.a + p.b) ? 'same' : 'different', reason: /MOTOR VEHICLE/i.test(p.a + p.b) ? '中古車の言いかえ' : '品物が違う' })), usage: U });
      return send({ ok: true, doc: AI.doc(body), model: body.strong ? 'claude-opus-5-5' : 'claude-sonnet-5-5', usage: U });
    });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.setDefaultTimeout(10000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1500);
    return { ctx, p, errs };
  }


  const ago = d => new Date(Date.now() - d * 864e5).toISOString();
  const mail = (id, days, files, extra) => Object.assign({ id, target: 'q:B1', kind: 'mail', body: '書類をお送りします。', created_by: 'yamada@cust.jp', created_at: ago(days), files_gone: false,
    mail: { from: 'yamada@cust.jp', name: '山田', to: ['tanaka@x.com'], cc: [], subject: '書類の件 ' + id, date: ago(days), files, known: true } }, extra || {});
  const pf = (n, t) => ({ n, s: 120000, t: t || 'application/pdf', p: 'q_B1/202612/u/' + n });
  const oc = [mail('M1', 3, [pf('inv.pdf'), pf('pl.pdf')]), mail('M2', 2, [pf('bl_draft.pdf'), pf('scan.jpg', 'image/jpeg')]), mail('M3', 1, [pf('bl_v2.pdf')])];
  const dd = (id, chat, fidx, label, name, days, ref) => ({ id, chat_id: chat, fidx, label, ref: ref || '', note: '', name, size: 120000, path: 'q_B1/202612/u/' + name, sender: '山田 <yamada@cust.jp>', mail_at: ago(days), created_at: ago(days), removed_at: null });
  const seedDocs = [dd('D1', 'M1', 0, 'インボイス', 'inv.pdf', 3), dd('D2', 'M1', 1, 'パッキングリスト', 'pl.pdf', 3), dd('D3', 'M2', 0, 'B/L', 'bl_draft.pdf', 2), dd('D5', 'M2', 1, 'S/I', 'scan.jpg', 2), dd('D4', 'M3', 0, 'B/L', 'bl_v2.pdf', 1)];
  const PDF = {
    INV: ['COMMERCIAL INVOICE', 'SHIPPER\tINVOICE NO. INV-001', 'ABC TRADING CO., LTD.', '1-2-3 MINATO TOKYO JAPAN', 'TEL 03-1234-5678', '', 'CONSIGNEE', 'XYZ IMPORT LLC', '100 MAIN ST HANOI VIETNAM', '', 'DESCRIPTION\tQTY\tUNIT PRICE\tAMOUNT', 'USED MOTOR VEHICLE TOYOTA\t1 UNIT\tUSD 5,000.00\tUSD 5,000.00', 'TOTAL AMOUNT USD 5,000.00', 'GROSS WEIGHT 1,250.00 KGS'],
    PL: ['PACKING LIST', 'SHIPPER', 'ABC TRADING CO., LTD.', '1-2-3 MINATO TOKYO JAPAN', '', 'CONSIGNEE', 'XYZ IMPORT LLC', '100 MAIN ST HANOI VIETNAM', '', 'USED CAR TOYOTA\t1 UNIT\t1,250.0 KGS\t12.5 M3', 'INVOICE NO. INV-001'],
    BL1: ['BILL OF LADING\tB/L NO. ONEU123', 'SHIPPER', 'ABC TRADING CO., LTD.', '1-2-3 MINATO TOKYO JAPAN', '', 'CONSIGNEE', 'TO ORDER', '', 'VESSEL ONE HARMONY 012W', 'ABCU1234565 / SEAL S1', 'USED MOTOR VEHICLE TOYOTA\t1 UNIT\t1,350 KGS'],
    BL2: ['BILL OF LADING\tB/L NO. ONEU123', 'SHIPPER', 'ABC TRADING CO., LTD.', '1-2-3 MINATO TOKYO JAPAN', '', 'CONSIGNEE', 'TO ORDER', '', 'VESSEL ONE HARMONY 012W', 'ABCU1234565 / SEAL S2', 'USED MOTOR VEHICLE TOYOTA\t1 UNIT\t1,250 KGS'],
  };
  // 偽の AI：書類の種類と文から欄を返す（伏せた札は書き写す）
  const party = (text, h) => { if (!text) return ''; const ls = text.split('\n'); const i = ls.findIndex(l => l.trim() === h); return i < 0 ? '' : ls.slice(i + 1, i + 3).filter(l => l.trim()).join('\n'); };
  const blank = () => ({ docNo: '', invoiceNo: '', bookingNo: '', blNo: '', shipper: '', consignee: '', notify: '', carrier: '', vessel: '', voyage: '', placeOfReceipt: '', pol: '', pod: '', placeOfDelivery: '', incoterms: '', origin: '', marks: '', goods: [], containers: [], total: { packages: '', packageType: '', gross: '', net: '', weightUnit: '', cbm: '', cbmUnit: '' }, unreadable: [] });
  AI.doc = (b) => {
    const t = b.text || '', d = blank(), g = (desc, gross, cbm) => ({ description: desc, hs: '870323', packages: '1', packageType: 'UNIT', qty: '', qtyUnit: '', gross, net: '', weightUnit: 'KG', cbm: cbm || '', cbmUnit: cbm ? 'M3' : '' });
    d.shipper = party(t, 'SHIPPER'); d.consignee = party(t, 'CONSIGNEE');
    if (b.images) { d.docNo = 'SI-9'; d.goods = [g('USED MOTOR VEHICLE TOYOTA', '1250')]; d.bookingNo = 'BK1'; return d; }
    if (b.kind === 'インボイス') { d.docNo = 'INV-001'; d.goods = [g('USED MOTOR VEHICLE TOYOTA', '1250')]; }
    else if (b.kind === 'パッキングリスト') { d.invoiceNo = 'INV-001'; d.goods = [g('USED CAR TOYOTA', '1250.0', '12.5')]; }
    else if (b.kind === 'B/L') { d.docNo = 'ONEU123'; d.vessel = 'ONE HARMONY'; d.voyage = '012W'; const s2 = /SEAL S2/.test(t); d.goods = [g('USED MOTOR VEHICLE TOYOTA', s2 ? '1250' : '1350')]; d.containers = [{ no: 'ABCU1234565', seal: s2 ? 'S2' : 'S1', size: '40HC' }]; }
    return d;
  };
  async function setup() {
    const o = await open({ oc: JSON.parse(JSON.stringify(oc)) });
    await o.p.evaluate(a => {
      window.__db.ops_mailboxes = [{ token: 'k7f3q9x2ab', target: 'q:B1', active: true, trusted: [] }]; window.__db.ops_mail_docs = a.docs; window.__db.ops_doc_fields = []; window.__db.ops_doc_checks = []; window.__olPC = false;
      window.__pdfText = a.pdf; window.__files = {};
      const txt = k => async () => new Blob([k], { type: 'application/pdf' });
      window.__files['q_B1/202612/u/inv.pdf'] = txt('INV'); window.__files['q_B1/202612/u/pl.pdf'] = txt('PL'); window.__files['q_B1/202612/u/bl_draft.pdf'] = txt('BL1'); window.__files['q_B1/202612/u/bl_v2.pdf'] = txt('BL2');
      window.__files['q_B1/202612/u/scan.jpg'] = () => new Promise(res => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 300); g.fillStyle = '#000'; g.fillText('SHIPPING INSTRUCTION', 20, 30); c.toBlob(b => res(b), 'image/png'); });
      window.__toasts = []; const t0 = window.quoteShowToast; window.quoteShowToast = (m, t, ms) => { window.__toasts.push(String(m)); return t0 && t0(m, t, ms); };
    }, { docs: JSON.parse(JSON.stringify(seedDocs)), pdf: PDF });
    await o.p.evaluate(() => window.opsOpen('B1')); await o.p.waitForTimeout(500);
    await o.p.evaluate(() => { const e = document.querySelector('#opmTabs [data-v="mail"]'); e && e.click();   /* Design 63：チャットは案件の画面のタブ */ }); await o.p.waitForTimeout(700);
    await o.p.evaluate(() => { const b = document.querySelector('#omcTabs [data-v="docs"]'); b && b.click(); }); await o.p.waitForTimeout(400);
    return o;
  }
  const { p, errs, ctx } = await setup();
  const txt = sel => p.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
  const check = ids => p.evaluate(ids => { document.querySelectorAll('#omcList .dck-cb').forEach(c => { const on = ids.includes(c.getAttribute('data-dck-id')); if (c.checked !== on) c.click(); }); }, ids);
  const confirmOk = async () => { await p.waitForSelector('.confirm-overlay', { timeout: 8000 }); await p.evaluate(() => { const o = document.querySelector('.confirm-overlay'); o.querySelectorAll('.dck-ok').forEach(c => { c.checked = true; }); o.querySelector('.btn-primary').click(); }); };
  const reads = () => AI.reqs.filter(r => r.action === 'docCheck' && r.op === 'read');

  // ① 書類タブの部品
  ok('書類タブに「🔍 書類の食い違いを調べる」の帯', /書類の食い違いを調べる/.test(await txt('#omcList [data-dck-bar]') || ''), await txt('#omcList .odoc-tab'));
  ok('書類ごとに［比べる］のチェック（5 通）', await p.evaluate(() => document.querySelectorAll('#omcList .dck-cb').length) === 5);
  ok('選ぶ前は［食い違いを調べる］を押せない', await p.evaluate(() => document.querySelector('#omcList .dck-go').disabled));
  ok('B/L が 2 版あるので［🔍 前の版と比べる］', await p.evaluate(() => !!document.querySelector('#omcList .odoc-grp[data-l="B/L"] [data-odoc="dcprev"]')));

  // ② 伏せる・戻す・比べる（プログラム）
  const pure = await p.evaluate(lines => {
    const D = window.DocCheck, m = D.maskText(lines.join('\n'), { invoice: true, names: { co: [], pp: [] } });
    const back = D.unmask({ a: m.text, b: ['〈会社①〉'] }, m.map);
    return { t: m.text, n: m.n, back: back.a, arr: back.b[0],
      party: [D.normParty('ABC TRADING CO., LTD.\nTOKYO').name === D.normParty('ABC Trading Co Ltd\n1-2-3 Minato').name, D.normParty('ABC TRADING').name === D.normParty('XYZ IMPORT').name],
      pkg: [D.normPkg('CTNS'), D.normPkg('cartons'), D.normPkg('PALLETS')],
      cmp: D.compare([{ id: 'a', label: 'インボイス', fields: { goods: [{ description: 'BOLT', gross: '100', weightUnit: 'KG', packages: '10', packageType: 'CTNS' }], containers: [] } },
        { id: 'b', label: 'B/L', fields: { goods: [{ description: 'BOLT', gross: '220.46', weightUnit: 'LB', packages: '10', packageType: 'CARTONS' }], containers: [] } }], {}).rows.map(r => r.k + ':' + r.status) };
  }, PDF.INV);
  ok('伏せる：会社名・住所・電話・金額が文から消える', !/ABC TRADING|XYZ IMPORT|MINATO|03-1234-5678|5,000/.test(pure.t) && /〈会社①〉/.test(pure.t) && /〈金額〉/.test(pure.t), pure.t);
  ok('伏せる：品名・重量・書類番号は残す', /USED MOTOR VEHICLE TOYOTA/.test(pure.t) && /1,250\.00 KGS/.test(pure.t) && /INV-001/.test(pure.t), pure.t);
  // 2026-12 意地悪チェックで見つけた漏れ（大文字の社名・横のマスの社名・人名・都道府県なしの住所・表の金額）
  const leak = await p.evaluate(() => {
    const D = window.DocCheck, mk = (t, o) => D.maskText(t, Object.assign({ invoice: true, names: { co: [], pp: [] } }, o || {})).text;
    return {
      t: [mk('MARKS: ABC TRADING CO., LTD. OSAKA'), mk('Remarks: deliver to XYZ LOGISTICS INC. warehouse'), mk('Consignee\tSHANGHAI ABC IMPORT & EXPORT CO.,LTD\tNO.8 HUAIHAI RD'),
        mk('Contact: Mr. John Smith'), mk('Attn John Smith'), mk('担当 鈴木'), mk('山田太郎さん'), mk('大阪市北区梅田1-1-1'), mk('1-2-3 Umeda Kita-ku Osaka'),
        mk('Description\tQty\tUnit Price\tAmount\nWIDGET\t100 PCS\t12.5\t1250'), mk('INVOICE TOTAL: 12500')].join('\n'),
      keep: [mk('TOTAL: 100 CTNS / 1,200 KGS / 5.5 CBM'), mk('HS CODE 8471.30'), mk('Description\tHS Code\tQty\tAmount\nWIDGET\t8471.30\t10\t1250.00'), mk('皆さんへ'), mk('仕様書のとおり'), mk('Please pay attention to the marks')].join('\n'),
    };
  });
  ok('伏せる：大文字の社名・横のマスの社名・敬称や担当の人名・都道府県なしの住所・表の金額も伏せる',
    !/ABC TRADING|XYZ LOGISTICS|SHANGHAI ABC|HUAIHAI|John|Smith|鈴木|山田|梅田|Umeda|12\.5|1250|12500/.test(leak.t), leak.t);
  ok('伏せる：個数・重量・容積・HS コード・ふつうの言葉は残す',
    /100 CTNS \/ 1,200 KGS \/ 5\.5 CBM/.test(leak.keep) && /HS CODE 8471\.30/.test(leak.keep) && /WIDGET\t8471\.30\t10\t〈金額〉/.test(leak.keep) && /皆さんへ/.test(leak.keep) && /仕様書のとおり/.test(leak.keep) && /attention to the marks/.test(leak.keep), leak.keep);
  ok('戻す：札を元の名前に戻す（文・配列の中も）', /ABC TRADING CO\., LTD\./.test(pure.back) && pure.arr === 'ABC TRADING CO., LTD.', pure.back);
  ok('会社名の書き方の違い（CO., LTD.／Co Ltd・大文字小文字）は同じ会社とみなす', pure.party[0] && !pure.party[1], pure.party);
  ok('荷姿の言い方（CTNS／cartons）をそろえる', pure.pkg.join() === 'CTN,CTN,PLT', pure.pkg);
  ok('重量の単位（LB→kg）をそろえて比べる・同じ品名は合っている', pure.cmp.includes('gross:ok') && pure.cmp.includes('goods:ok') && pure.cmp.includes('pkgs:ok'), pure.cmp);

  // ③ インボイス・パッキングリスト・B/L を比べる（文字のある PDF）
  await check(['D1', 'D2', 'D3']); await p.waitForTimeout(150);
  ok('3 通選ぶと［食い違いを調べる（3 通）］', /3 通/.test(await txt('#omcList .dck-go') || '') && await p.evaluate(() => !document.querySelector('#omcList .dck-go').disabled));
  await p.evaluate(() => document.querySelector('#omcList .dck-go').click());
  await p.waitForSelector('.confirm-overlay', { timeout: 8000 });
  const pv = await txt('.confirm-overlay');
  ok('送る前の確認：伏せた数を出す（会社名・住所・金額）と確認 2 つ・精度の高い AI の選択', /会社名 \d+・住所 \d+/.test(pv) && /金額 [1-9]/.test(pv) && await p.evaluate(() => document.querySelectorAll('.confirm-overlay .dck-ok').length === 2 && !!document.querySelector('.confirm-overlay .dck-strong')), pv);
  ok('送る前の確認：伏せたあとの文を見られる（本当の名前は無い）', await p.evaluate(() => { const pre = [...document.querySelectorAll('.confirm-overlay .dck-pv-doc pre')].map(x => x.textContent).join('\n'); return pre.length > 0 && !/ABC TRADING|XYZ IMPORT/.test(pre) && /〈会社①〉/.test(pre); }));
  await confirmOk();
  await p.waitForSelector('#dckModal:not([hidden])', { timeout: 12000 }); await p.waitForTimeout(300);
  const rq = reads();
  ok('AI へは 3 通とも文で送る（Sonnet・社名・住所・電話・金額は伏せた）', rq.length === 3 && rq.every(r => r.text && !r.images && !r.strong && !/ABC TRADING|XYZ IMPORT|MINATO|03-1234-5678|5,000|HANOI/.test(r.text)), rq.map(r => (r.text || '').slice(0, 80)));
  ok('AI へ書類の種類の札を添える', rq.map(r => r.kind).join() === 'インボイス,パッキングリスト,B/L', rq.map(r => r.kind));
  const fld = await p.evaluate(() => window.__db.ops_doc_fields);
  ok('読んだ欄を書類ごとに保存（札を元の名前に戻してから）', fld.length === 3 && fld.every(f => f.how === 'text') && fld.some(f => /^ABC TRADING CO\., LTD\./.test(f.fields.shipper)), fld.map(f => f.fields.shipper));
  const rowSt = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#dckModal .dck-r')].map(r => [r.querySelector('.dck-rl').textContent.replace(/^[^\p{L}]+/u, '').replace(/🤖.*$/, '').trim(), r.className.match(/is-(ok|minor|diff|ask|one)/)[1]])));
  ok('結果：総重量の食い違い（B/L だけ 1,350 kg）', rowSt['総重量'] === 'diff', rowSt);
  ok('結果：荷受人の食い違い（B/L は TO ORDER）', rowSt['荷受人'] === 'diff', rowSt);
  ok('結果：荷送人・インボイス番号は合っている', rowSt['荷送人'] === 'ok' && rowSt['インボイス番号'] === 'ok', rowSt);
  ok('結果：品名の言いかえ（USED CAR）は AI に聞いて「書き方の違い」', rowSt['品名'] === 'minor' && /中古車の言いかえ/.test(await txt('#dckModal .dck-r.is-minor .dck-ai') || ''), rowSt);
  ok('同じ意味かの問いも伏せて送る（Haiku 用の op:same）', AI.reqs.some(r => r.op === 'same' && r.pairs.length === 1 && !/ABC/.test(JSON.stringify(r.pairs))));
  ok('結果：食い違いが上に並ぶ・違う文字に印（mark）', await p.evaluate(() => { const r = [...document.querySelectorAll('#dckModal .dck-r')]; return r[0].classList.contains('is-diff') && !!document.querySelector('#dckModal .dck-r.is-diff mark'); }));
  ok('結果：上に「⚠ 食い違い 2」と選んでほしい数', /⚠ 食い違い 2/.test(await txt('#dckModal .dck-sum') || '') && /あと 2 件/.test(await txt('#dckModal .dck-sum') || ''), await txt('#dckModal .dck-sum'));
  let chk = await p.evaluate(() => window.__db.ops_doc_checks);
  ok('見比べた記録を残す（書類・食い違いの数）', chk.length === 1 && chk[0].target === 'q:B1' && chk[0].doc_ids.join() === 'D1,D2,D3' && chk[0].summary.diff === 2, chk);
  await p.evaluate(() => [...document.querySelectorAll('#dckModal .dck-r')].find(r => /荷受人/.test(r.textContent)).querySelector('[data-dck="ok"]').click()); await p.waitForTimeout(300);
  await p.evaluate(() => [...document.querySelectorAll('#dckModal .dck-r')].find(r => /総重量/.test(r.textContent)).querySelector('[data-dck="ask"]').click()); await p.waitForTimeout(300);
  chk = await p.evaluate(() => window.__db.ops_doc_checks);
  ok('［問題なし］［相手に確認する］をだれが選んだか残す', chk[0].decisions.consignee && chk[0].decisions.consignee.v === 'ok' && chk[0].decisions.consignee.by === 'me@x.com' && chk[0].decisions.gross.v === 'ask' && chk[0].summary.okd === 2, chk[0]);
  const mt = await p.evaluate(() => (document.getElementById('dckMailTx') || {}).value || '');
  ok('［相手に確認する］で確認の文（日本語と英語）', /総重量/.test(mt) && /Gross weight/.test(mt) && /1,350/.test(mt), mt);
  ok('すべて選ぶと「食い違いはすべて確かめました」', /すべて確かめました/.test(await txt('#dckModal .dck-sum') || ''));
  if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, (W < 600 ? 'phone' : 'pc') + '-result.png') });
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok('Esc で結果の窓だけ閉じる', await p.evaluate(() => document.getElementById('dckModal').hidden && !document.getElementById('omcModal').hidden));
  ok('書類タブに前回の結果（⚠ 食い違い 2・確かめ済み）', /前回/.test(await txt('#omcList [data-dck-bar]') || '') && /食い違い 2/.test(await txt('#omcList [data-dck-bar]') || '') && /確かめ済み/.test(await txt('#omcList [data-dck-bar]') || ''), await txt('#omcList [data-dck-bar]'));
  ok('読んだ書類に「🔍 読み取り済み」', await p.evaluate(() => document.querySelectorAll('#omcList .dck-read').length) === 3);
  if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, (W < 600 ? 'phone' : 'pc') + '-tab.png') });

  // ④ 前の版と比べる：読んでいない第 2 版だけ読む
  const n0 = reads().length;
  await p.evaluate(() => document.querySelector('#omcList .odoc-grp[data-l="B/L"] [data-odoc="dcprev"]').click());
  await confirmOk();
  await p.waitForSelector('#dckModal:not([hidden])', { timeout: 12000 }); await p.waitForTimeout(300);
  ok('前の版と比べる：読んでいない第 2 版だけを AI へ（1 通）', reads().length === n0 + 1);
  const r2 = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#dckModal .dck-r')].map(r => [r.querySelector('.dck-rl').textContent.replace(/^[^\p{L}]+/u, '').trim(), r.className.match(/is-(ok|minor|diff|ask|one)/)[1]])));
  ok('前の版と比べる：シール番号と総重量の変更が見える', r2['シール番号'] === 'diff' && r2['総重量'] === 'diff' && r2['コンテナ番号'] === 'ok', r2);
  ok('前の版と比べる：見出しは第1版・第2版', /第1版/.test(await txt('#dckModal thead') || '') && /第2版/.test(await txt('#dckModal thead') || ''));
  await p.evaluate(() => document.querySelector('#dckModal [data-dck="close"]').click()); await p.waitForTimeout(200);

  // ⑤ 同じ書類をもう一度：AI に送らない
  const n1 = reads().length;
  await check(['D1', 'D3']); await p.evaluate(() => document.querySelector('#omcList .dck-go').click());
  await p.waitForSelector('#dckModal:not([hidden])', { timeout: 8000 }); await p.waitForTimeout(200);
  ok('読み取り済みの書類だけなら、確認も AI も無しですぐ結果', reads().length === n1 && !(await p.$('.confirm-overlay')));
  await p.evaluate(() => document.querySelector('#dckModal [data-dck="close"]').click()); await p.waitForTimeout(200);

  // ⑥ 画像（スキャン）の書類：黒く塗る画面を通してから送る
  await check(['D1', 'D5']); await p.evaluate(() => document.querySelector('#omcList .dck-go').click());
  await p.waitForSelector('.confirm-overlay', { timeout: 8000 });
  ok('送る前の確認：画像の書類は黒く塗る画面を開くと説明', /画像・スキャンの書類 1 通/.test(await txt('.confirm-overlay') || '') && /黒く塗る画面/.test(await txt('.confirm-overlay') || ''));
  await confirmOk();
  await p.waitForSelector('#aoModal.open', { timeout: 8000 }); await p.waitForTimeout(600);
  ok('黒く塗る画面：書類の名前・説明・最初から「⬛ 黒く塗る」', /書類を AI で読む前に黒く塗る/.test(await txt('#aoTitle') || '') && /scan\.jpg/.test(await txt('#aoTitle') || '') && /金額/.test(await txt('#aoSub') || '') && await p.evaluate(() => document.querySelector('#aoModal [data-t="black"]').getAttribute('aria-pressed') === 'true'));
  ok('黒く塗る画面：確認の 3 つ目は「外部の AI に送ってよいこと」', /金額の欄は黒く塗った/.test(await txt('#aoModal .ao-check') || ''));
  await p.evaluate(() => { window.aiOcrDebug.applyRect('black', 10, 10, 120, 40); document.querySelectorAll('#aoModal .ao-ck').forEach(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); });
  await p.waitForTimeout(200);
  await p.evaluate(() => document.getElementById('aoSend').click());
  await p.waitForSelector('#dckModal:not([hidden])', { timeout: 12000 }); await p.waitForTimeout(200);
  const ir = reads().slice(-1)[0];
  ok('画像の書類は黒く塗った画像で送る（文は送らない）', ir && ir.images && ir.images.length === 1 && !ir.text && ir.kind === 'S/I', ir && Object.keys(ir));
  ok('画像で読んだ書類は見出しに「🖼 画像で読んだ」', /画像で読んだ/.test(await txt('#dckModal thead') || ''));
  const mem = await p.evaluate(() => JSON.parse(localStorage.getItem('docCheckMask_v1') || '{}'));
  ok('塗った場所を同じ書式（札＋差出人のドメイン）で覚える', !!(mem['S/I|cust.jp'] && mem['S/I|cust.jp'].pages && mem['S/I|cust.jp'].pages[1] && mem['S/I|cust.jp'].pages[1].length === 1), mem);
  await p.evaluate(() => document.querySelector('#dckModal [data-dck="close"]').click()); await p.waitForTimeout(200);
  // 覚えた場所を次の同じ書式で先に塗る
  await p.evaluate(() => { window.__db.ops_doc_fields = window.__db.ops_doc_fields.filter(f => f.doc_id !== 'D5'); window.DocCheck._reset(); });
  await p.evaluate(() => document.dispatchEvent(new CustomEvent('opsdocs'))); await p.waitForTimeout(300);
  await check(['D1', 'D5']); await p.evaluate(() => document.querySelector('#omcList .dck-go').click());
  await confirmOk();
  await p.waitForSelector('#aoModal.open', { timeout: 8000 }); await p.waitForTimeout(600);
  ok('同じ書式の次の書類は、覚えた場所を先に黒く塗る', await p.evaluate(() => { const px = window.aiOcrDebug.pixel(40, 25); return px && px[0] < 20 && px[1] < 20 && px[2] < 20; }));
  await p.evaluate(() => document.querySelector('#aoModal [data-ao="close"]').click()); await p.waitForTimeout(600);
  ok('黒く塗る画面を閉じたら、その書類は送らない', /読みませんでした/.test((await p.evaluate(() => window.__toasts)).join('|')));

  ok('画面のエラーなし', errs.length === 0, errs);
  await ctx.close(); await b.close(); srv.close();
  console.log(fails ? '❌ ' + fails + ' 件 NG' : '✅ すべて OK');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
