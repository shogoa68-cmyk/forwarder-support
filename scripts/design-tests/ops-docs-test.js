// 📎 添付の書類の札・版・全部の案件から探す（js/quote/ops-docs.js・2026-12）
//   node scripts/design-tests/ops-docs-test.js   （W=390 でスマホ幅・SHOT=<フォルダ> で写真）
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
              data = hit.map(r => ({ id: r.id }));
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
        storage: { from: bk => ({ upload: async (path, f) => { (window.__obj = window.__obj || []).push({ bk, path, size: f && f.size }); return { error: null }; }, remove: async ps => { window.__obj = (window.__obj || []).filter(o => !ps.includes(o.path)); return { error: null }; }, createSignedUrls: async () => ({ data: [], error: null }), download: async path => ({ data: new Blob(['x'], { type: 'application/pdf' }), error: null }), createSignedUrl: async (path, sec, o) => { (window.__signed = window.__signed || []).push({ path, dl: !!(o && o.download) }); return { data: { signedUrl: 'http://127.0.0.1:1/' + path }, error: null }; } }) },
      };
      window.supabase = { createClient: () => client };
    }, { missing: opts.missing || [], md: opts.md || [], oc: opts.oc || null, qc: opts.qc || null, as: opts.as || null });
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

  const ago = d => new Date(Date.now() - d * 864e5).toISOString();
  const mail = (id, days, files, extra) => Object.assign({ id, target: 'q:B1', kind: 'mail', body: '書類をお送りします。', created_by: 'yamada@cust.jp', created_at: ago(days), files_gone: days > 7,
    mail: { from: 'yamada@cust.jp', name: '山田', to: ['tanaka@x.com'], cc: [], subject: '書類の件 ' + id, date: ago(days), files, known: true } }, extra || {});
  const pf = (n, t) => ({ n, s: 120000, t: t || 'application/pdf', p: 'q_B1/202612/u/' + n });
  const oc = [
    mail('M1', 10, [pf('inv_v1.pdf')]),
    mail('M3', 9, [pf('old.xlsx', 'application/vnd.ms-excel')]),
    mail('M2', 2, [pf('Invoice_rev2.pdf'), pf('logo.png', 'image/png'), pf('BL_draft.pdf'), pf('photo.jpg', 'image/jpeg')]),
  ];
  const seedDocs = [{ id: 'D1', chat_id: 'M1', fidx: 0, label: 'インボイス', ref: '', note: '', name: 'inv_v1.pdf', size: 120000, path: 'q_B1/202612/u/inv_v1.pdf', mail_at: ago(10), created_at: ago(9), removed_at: null }];
  async function setup(opts) {
    const o = await open(Object.assign({ oc: JSON.parse(JSON.stringify(oc)) }, opts || {}));
    await o.p.evaluate(d => { window.__db.ops_mailboxes = [{ token: 'k7f3q9x2ab', target: 'q:B1', active: true, trusted: [] }]; window.__db.ops_mail_docs = d; window.__olPC = false; }, opts && opts.noDocs ? [] : JSON.parse(JSON.stringify(seedDocs)));
    await o.p.evaluate(() => window.opsOpen('B1')); await o.p.waitForTimeout(500);
    await o.p.evaluate(() => { const e = document.querySelector('#opmModal .omc-bar [data-omc="open"]'); e && e.click(); }); await o.p.waitForTimeout(700);
    return o;
  }
  const { p, errs, ctx } = await setup();
  const txt = sel => p.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
  const click = sel => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  const sel = id => p.evaluate(id => { if (window.opsMailSelect) window.opsMailSelect(id); }, id);

  ok('タブに［📎 書類 1］', /📎 書類\s*1/.test(await txt('#omcTabs') || ''), await txt('#omcTabs'));
  await sel('M1'); await p.waitForTimeout(200);
  ok('札のある書類は 7 日を過ぎても消えない（押せる・📌 インボイス）', await p.evaluate(() => { const li = document.querySelector('#omcList .omc-m[data-id="M1"] .omc-files li'); return !!li && !li.classList.contains('is-gone') && !!li.querySelector('[data-omc="file"]') && /📌.*インボイス/.test(li.textContent); }), await txt('#omcList .omc-m[data-id="M1"] .omc-files'));
  await sel('M3'); await p.waitForTimeout(200);
  ok('札の無い 7 日を過ぎたファイルは今までどおり消えた扱い（札のボタンも出さない）', await p.evaluate(() => { const li = document.querySelector('#omcList .omc-m[data-id="M3"] .omc-files li'); return !!li && li.classList.contains('is-gone') && !li.querySelector('[data-odoc]'); }));
  await sel('M2'); await p.waitForTimeout(200);
  const chips = await p.evaluate(() => [...document.querySelectorAll('#omcList .omc-m[data-id="M2"] .omc-files li')].map(li => li.textContent.replace(/\s+/g, ' ')));
  ok('候補：Invoice_rev2.pdf →「インボイス？」', chips.some(t => /Invoice_rev2/.test(t) && /インボイス？/.test(t)), chips);
  ok('候補：BL_draft.pdf →「B/L？」', chips.some(t => /BL_draft/.test(t) && /B\/L？/.test(t)), chips);
  ok('候補：photo.jpg →「写真？」', chips.some(t => /photo\.jpg/.test(t) && /写真？/.test(t)), chips);
  ok('PNG（logo.png）は候補なし・［🏷 札］だけ', chips.some(t => /logo\.png/.test(t) && /🏷 札/.test(t) && !/？/.test(t)), chips);
  ok('suggest の決まり：A/N・パッキング・見積・請求書・何も無い', await p.evaluate(() => { const s = window.OpsDocs.suggest; return s('ARRIVAL NOTICE.pdf') === 'A/N' && s('PL_123.xlsx') === 'パッキングリスト' && s('御見積書.pdf') === '見積' && s('請求書_12月.pdf') === '請求書' && s('document.pdf') === '' && s('HBL-77.pdf') === 'B/L' && s('booking confirmation.pdf') === 'ブッキング'; }));

  await p.evaluate(() => { const li = [...document.querySelectorAll('#omcList .omc-m[data-id="M2"] .omc-files li')].find(l => /Invoice_rev2/.test(l.textContent)); li.querySelector('[data-odoc="quick"]').click(); }); await p.waitForTimeout(400);
  let docs = await p.evaluate(() => window.__db.ops_mail_docs);
  ok('候補を押すと札にして保存（chat_id・fidx・名前・置き場・差出人）', docs.some(d => d.chat_id === 'M2' && d.fidx === 0 && d.label === 'インボイス' && d.name === 'Invoice_rev2.pdf' && d.path === 'q_B1/202612/u/Invoice_rev2.pdf' && /yamada@cust\.jp/.test(d.sender) && d.removed_at === null), docs);
  ok('同じ札の 2 つ目は「第2版・最新」', /第2版・最新/.test(await txt('#omcList .omc-m[data-id="M2"] .omc-files') || ''), await txt('#omcList .omc-m[data-id="M2"] .omc-files'));
  await sel('M1'); await p.waitForTimeout(200);
  ok('前のものは「第1版」（最新ではない）', await p.evaluate(() => { const t = document.querySelector('#omcList .omc-m[data-id="M1"] .omc-files').textContent; return /第1版/.test(t) && !/最新/.test(t); }));
  await sel('M2'); await p.waitForTimeout(200);

  // 小窓で札を付ける（種類・書類番号・メモ）
  await p.evaluate(() => { const li = [...document.querySelectorAll('#omcList .omc-m[data-id="M2"] .omc-files li')].find(l => /BL_draft/.test(l.textContent)); li.querySelector('[data-odoc="edit"]').click(); }); await p.waitForTimeout(250);
  ok('［🏷］で小窓が開き、候補の「B/L」が選ばれている', await p.evaluate(() => { const p = document.getElementById('odocPop'); return !!p && /BL_draft/.test(p.textContent) && /B\/L/.test((p.querySelector('.odoc-k.is-on') || {}).textContent || ''); }));
  ok('小窓に「7 日で消えずに残り」の説明', /7 日で消えずに残り/.test(await txt('#odocPop') || ''));
  if (W < 600) ok('スマホ幅は下から出るシート', await p.evaluate(() => document.getElementById('odocPop').classList.contains('is-sheet')));
  await p.fill('#odocRef', 'BL-001'); await p.fill('#odocNote', 'ドラフト'); await click('#odocPop [data-odoc="save"]'); await p.waitForTimeout(400);
  docs = await p.evaluate(() => window.__db.ops_mail_docs);
  ok('保存：B/L・書類番号・メモ', docs.some(d => d.chat_id === 'M2' && d.fidx === 2 && d.label === 'B/L' && d.ref === 'BL-001' && d.note === 'ドラフト'), docs);
  ok('保存すると小窓が閉じる', !(await p.$('#odocPop')));
  // ほかの言葉の札
  await p.evaluate(() => { const li = [...document.querySelectorAll('#omcList .omc-m[data-id="M2"] .omc-files li')].find(l => /photo\.jpg/.test(l.textContent)); li.querySelector('[data-odoc="edit"]').click(); }); await p.waitForTimeout(250);
  await p.fill('#odocLabel', '衛生証明書'); await click('#odocPop [data-odoc="save"]'); await p.waitForTimeout(400);
  ok('自由な言葉の札（衛生証明書）も付けられる', (await p.evaluate(() => window.__db.ops_mail_docs)).some(d => d.fidx === 3 && d.label === '衛生証明書'));
  // Esc で小窓だけ閉じる
  await p.evaluate(() => { const li = [...document.querySelectorAll('#omcList .omc-m[data-id="M2"] .omc-files li')].find(l => /logo\.png/.test(l.textContent)); li && li.querySelector('[data-odoc="edit"]') && li.querySelector('[data-odoc="edit"]').click(); }); await p.waitForTimeout(200);
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok('Esc で小窓だけ閉じる（チャットは開いたまま）', !(await p.$('#odocPop')) && await p.evaluate(() => !document.getElementById('omcModal').hidden));

  // 📎 書類のタブ
  await click('#omcTabs [data-v="docs"]'); await p.waitForTimeout(300);
  ok('書類タブ：残している書類 4 件', /残している書類 4 件/.test(await txt('#omcList .odoc-tab') || ''), await txt('#omcList .odoc-tab'));
  ok('書類タブ：インボイスは 2 版・新しい版が上で「最新」', await p.evaluate(() => { const g = document.querySelector('#omcList .odoc-grp[data-l="インボイス"]'); if (!g) return false; const v = [...g.querySelectorAll('.odoc-v')]; return v.length === 2 && /Invoice_rev2/.test(v[0].textContent) && /第2版/.test(v[0].textContent) && /最新/.test(v[0].textContent) && /inv_v1/.test(v[1].textContent) && /第1版/.test(v[1].textContent); }));
  ok('書類タブ：B/L は書類番号とメモ', /BL-001/.test(await txt('#omcList .odoc-grp[data-l="B/L"]') || '') && /ドラフト/.test(await txt('#omcList .odoc-grp[data-l="B/L"]') || ''));
  ok('書類タブ：札のないファイル（あと N 日で消えます）に logo.png', /logo\.png/.test(await txt('#omcList .odoc-sec-free') || '') && /あと \d 日で消えます/.test(await txt('#omcList .odoc-sec-free') || ''), await txt('#omcList .odoc-sec-free'));
  ok('書類タブ：消えたファイルは畳んだ一覧（old.xlsx）', /old\.xlsx/.test(await txt('#omcList .odoc-lost') || ''));
  await click('#omcList .odoc-fchip[data-l="B/L"]'); await p.waitForTimeout(150);
  ok('札で絞り込み：B/L だけ', await p.evaluate(() => { const vis = [...document.querySelectorAll('#omcList .odoc-grp')].filter(g => !g.hidden).map(g => g.getAttribute('data-l')); return vis.length === 1 && vis[0] === 'B/L' && document.querySelector('#omcList .odoc-sec-free').hidden; }));
  await click('#omcList .odoc-fchip[data-l=""]'); await p.waitForTimeout(150);
  await p.fill('#omcList [data-odoc-q]', 'rev2'); await p.waitForTimeout(150);
  ok('検索：「rev2」で Invoice_rev2 だけ', await p.evaluate(() => [...document.querySelectorAll('#omcList [data-s]')].filter(li => !li.hidden).map(li => li.textContent).join('|').match(/rev2/) && [...document.querySelectorAll('#omcList [data-s]')].filter(li => !li.hidden).length === 1));
  await p.evaluate(() => document.dispatchEvent(new CustomEvent('opsdocs'))); await p.waitForTimeout(200);
  ok('描き直しても検索の言葉とカーソルは残る', await p.evaluate(() => { const q = document.querySelector('#omcList [data-odoc-q]'); return q && q.value === 'rev2' && document.activeElement === q && [...document.querySelectorAll('#omcList [data-s]')].filter(li => !li.hidden).length === 1; }));
  await p.fill('#omcList [data-odoc-q]', 'zzz'); await p.waitForTimeout(150);
  ok('検索：合うものが無ければ「この条件の書類はありません」', await p.evaluate(() => !document.querySelector('#omcList .odoc-none').hidden));
  await p.fill('#omcList [data-odoc-q]', ''); await p.waitForTimeout(100);
  await p.evaluate(() => { const b = [...document.querySelectorAll('#omcList .odoc-grp[data-l="インボイス"] [data-omc="histgo"]')][0]; b.click(); }); await p.waitForTimeout(300);
  ok('［元のメール ›］でやりとりのタブのそのメールへ', await p.evaluate(() => !!document.querySelector('#omcTabs [data-v="chat"].is-on') && !!document.querySelector('#omcList .omc-m.is-sel[data-id="M2"]')));

  // 札を外す：7 日より前（M1）→ 確かめて removed_at、7 日以内（M2）→ 行を消す
  await sel('M1'); await p.waitForTimeout(200);
  await click('#omcList .omc-m[data-id="M1"] [data-odoc="edit"]'); await p.waitForTimeout(200);
  await click('#odocPop [data-odoc="remove"]'); await p.waitForTimeout(300);
  ok('7 日を過ぎた書類の札を外すときは確かめる', /札を外しますか/.test(await txt('.confirm-dialog') || ''), await txt('.confirm-dialog'));
  await click('.confirm-dialog .btn-danger'); await p.waitForTimeout(400);
  docs = await p.evaluate(() => window.__db.ops_mail_docs);
  ok('外す（7 日を過ぎた）：行は残して removed_at（受け口が次の片付けで消す）', docs.some(d => d.id === 'D1' && d.removed_at), docs.filter(d => d.id === 'D1'));
  ok('外したあと、そのファイルは消えた扱い', await p.evaluate(() => document.querySelector('#omcList .omc-m[data-id="M1"] .omc-files li').classList.contains('is-gone')));
  await sel('M2'); await p.waitForTimeout(200);
  await p.evaluate(() => { const li = [...document.querySelectorAll('#omcList .omc-m[data-id="M2"] .omc-files li')].find(l => /photo\.jpg/.test(l.textContent)); li.querySelector('[data-odoc="edit"]').click(); }); await p.waitForTimeout(200);
  await click('#odocPop [data-odoc="remove"]'); await p.waitForTimeout(400);
  docs = await p.evaluate(() => window.__db.ops_mail_docs);
  ok('外す（7 日以内）：確かめずに行を消す（ファイルは 7 日で消える）', !(await p.$('.confirm-dialog')) && !docs.some(d => d.chat_id === 'M2' && d.fidx === 3), docs);
  ok('インボイスは 1 版だけになり「第N版」を出さない', await p.evaluate(() => { const t = [...document.querySelectorAll('#omcList .omc-m[data-id="M2"] .omc-files li')].find(l => /Invoice_rev2/.test(l.textContent)).textContent; return /インボイス/.test(t) && !/第\d版/.test(t); }));

  // 全部の案件から探す
  ok('ヘッダーに［📎 書類］', await p.evaluate(() => { const b = document.getElementById('hdrDocsBtn'); return !!b && !b.hidden; }));
  await p.evaluate(() => { const ov = document.getElementById('omcModal'); const x = ov.querySelector('[data-omc="close"]'); x && x.click(); }); await p.waitForTimeout(200);
  await p.evaluate(() => window.__db.ops_mail_docs.push({ id: 'D9', chat_id: 'M1', fidx: 0, label: 'インボイス', ref: '', note: '', name: 'inv_v0.pdf', size: 1, path: 'x/inv_v0.pdf', mail_at: new Date(Date.now() - 30 * 864e5).toISOString(), created_at: new Date().toISOString(), removed_at: null }));
  await click('#hdrDocsBtn'); await p.waitForTimeout(500);
  ok('［📎 書類］で全部の案件の書類の窓（案件名つき）', await p.evaluate(() => { const b = document.getElementById('odocSearch'); return !!b && !b.hidden && /輸出FCL案件|q:B1/.test(b.textContent) && /BL_draft/.test(b.textContent); }), await txt('#odocSearch'));
  ok('ふだんは最新の版だけ（古い版は隠す）', await p.evaluate(() => { const li = [...document.querySelectorAll('#odocSearch li[data-s]')]; const old = li.find(l => /inv_v0/.test(l.textContent)); return !!old && old.hidden && li.some(l => /Invoice_rev2/.test(l.textContent) && !l.hidden); }));
  await click('#odocSearch [data-odoc="oldv"]'); await p.waitForTimeout(150);
  ok('［古い版も出す］で古い版も', await p.evaluate(() => { const old = [...document.querySelectorAll('#odocSearch li[data-s]')].find(l => /inv_v0/.test(l.textContent)); return !!old && !old.hidden; }));
  await p.fill('#odocSearch [data-odoc-q]', 'bl-001'); await p.waitForTimeout(150);
  ok('全部の窓：書類番号で探せる', await p.evaluate(() => { const v = [...document.querySelectorAll('#odocSearch li[data-s]')].filter(l => !l.hidden); return v.length === 1 && /BL_draft/.test(v[0].textContent); }));
  await click('#odocSearch li[data-s]:not([hidden]) [data-odoc="dl"]'); await p.waitForTimeout(300);
  ok('全部の窓：ファイルを押すと期限つきの URL', await p.evaluate(() => (window.__signed || []).some(s => /BL_draft/.test(s.path))));
  await click('#odocSearch li[data-s]:not([hidden]) [data-odoc="chat"]'); await p.waitForTimeout(800);
  ok('［チャットで見る ›］でその案件のチャットの［📎 書類］', await p.evaluate(() => !document.getElementById('omcModal').hidden && document.getElementById('odocSearch').hidden && !!document.querySelector('#omcTabs [data-v="docs"].is-on') && !!document.querySelector('#omcList .odoc-tab')));
  ok('ページのエラーなし', !errs.length, errs);
  if (process.env.SHOT) {
    const dir = process.env.SHOT; fs.mkdirSync(dir, { recursive: true });
    await p.evaluate(() => window.__db.ops_mail_docs.forEach(d => { if (d.id === 'D1') d.removed_at = null; }));
    await p.evaluate(() => { document.querySelector('#omcModal [data-omc="close"]').click(); }); await p.waitForTimeout(200);
    await p.evaluate(() => window.OpsDocs._reset());
    await p.evaluate(() => { const e = document.querySelector('#opmModal .omc-bar [data-omc="open"]'); e && e.click(); }); await p.waitForTimeout(700);
    await sel('M2'); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(dir, (W < 600 ? 'スマホ' : 'PC') + '-メールの添付と札.png') });
    await p.evaluate(() => { const li = [...document.querySelectorAll('#omcList .omc-m[data-id="M2"] .omc-files li')].find(l => /photo\.jpg/.test(l.textContent)); li.querySelector('[data-odoc="edit"]').click(); }); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(dir, (W < 600 ? 'スマホ' : 'PC') + '-札を付ける小窓.png') });
    await p.keyboard.press('Escape');
    await click('#omcTabs [data-v="docs"]'); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(dir, (W < 600 ? 'スマホ' : 'PC') + '-書類のタブ.png') });
    await p.evaluate(() => { document.querySelector('#omcModal [data-omc="close"]').click(); }); await p.waitForTimeout(200);
    await click('#hdrDocsBtn'); await p.waitForTimeout(500);
    await click('#odocSearch [data-odoc="oldv"]'); await p.waitForTimeout(150);
    await p.screenshot({ path: path.join(dir, (W < 600 ? 'スマホ' : 'PC') + '-全部の案件から探す.png') });
  }
  await ctx.close();

  // 表がまだ無いとき：札のボタンを出さず、今までどおり
  { const o = await setup({ missing: ['ops_mail_docs'] });
    await o.p.evaluate(() => window.opsMailSelect && window.opsMailSelect('M2')); await o.p.waitForTimeout(200);
    ok('表が無いとき：札のボタンを出さない', await o.p.evaluate(() => !document.querySelector('#omcList [data-odoc]')));
    ok('表が無いとき：7 日を過ぎた添付は今までどおり消えた扱い', await o.p.evaluate(() => { window.opsMailSelect('M1'); return true; }) && await o.p.evaluate(() => new Promise(r => setTimeout(() => r(document.querySelector('#omcList .omc-m[data-id="M1"] .omc-files li').classList.contains('is-gone')), 200))));
    ok('表が無いとき：ページのエラーなし', !o.errs.length, o.errs);
    await o.ctx.close(); }

  await b.close(); srv.close();
  console.log(fails ? '\n' + fails + ' 件 失敗' : '\nすべて成功');
  process.exit(fails ? 1 : 0);
})();
