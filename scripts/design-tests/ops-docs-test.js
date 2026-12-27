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
    await o.p.evaluate(() => { const e = document.querySelector('#opmTabs [data-v="mail"]'); e && e.click();   /* Design 63：チャットは案件の画面のタブ */ }); await o.p.waitForTimeout(700);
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

  // 🚚 移し替え（まだ／済み・移した人・移し先）
  await click('#omcTabs [data-v="docs"]'); await p.waitForTimeout(300);
  ok('移し替え：書類タブに「まだ移し替えていない書類 4 件」と［まとめて移し替えた］', /まだ移し替えていない書類 4 件/.test(await txt('#omcList .odoc-mvbar') || '') && !!(await p.$('#omcList .odoc-mvbar [data-odoc="move"]')), await txt('#omcList .odoc-mvbar'));
  ok('移し替え：版ごとに「🚚 まだ移し替えていない」と［✓ 移し替えた］', await p.evaluate(() => [...document.querySelectorAll('#omcList .odoc-v')].every(li => /まだ移し替えていない/.test(li.textContent) && li.querySelector('[data-odoc="move"]'))));
  await click('#omcList .odoc-grp[data-l="B/L"] [data-odoc="move"]'); await p.waitForTimeout(250);
  ok('移し替え：小窓に移し先の欄と「移した人と日時を記録」', !!(await p.$('#odocPop #odocTo')) && /移した人/.test(await txt('#odocPop') || '') && /7 日後/.test(await txt('#odocPop') || ''));
  await p.fill('#odocTo', '\\\\fs01\\輸出\\R-B1'); await click('#odocPop [data-odoc="movesave"]'); await p.waitForTimeout(400);
  docs = await p.evaluate(() => window.__db.ops_mail_docs);
  ok('移し替え：保存すると moved_at・移し先（移した人はサーバー）', docs.some(d => d.label === 'B/L' && d.moved_at && d.moved_to === '\\\\fs01\\輸出\\R-B1' && d.moved_by === 'me@x.com'), docs.filter(d => d.label === 'B/L'));
  ok('移し替え：書類タブに「✓ 移し替え済み」・移した人・移し先・あと 7 日', await p.evaluate(() => { const t = document.querySelector('#omcList .odoc-grp[data-l="B/L"]').textContent; return /✓ 移し替え済み/.test(t) && /自分/.test(t) && /fs01/.test(t) && /あと 7 日で消えます/.test(t) && !!document.querySelector('#omcList .odoc-grp[data-l="B/L"] [data-odoc="unmove"]'); }), await txt('#omcList .odoc-grp[data-l="B/L"]'));
  ok('移し替え：残りは「3 件」', /まだ移し替えていない書類 3 件/.test(await txt('#omcList .odoc-mvbar') || ''));
  ok('移し替え：移し先はこの端末に覚える', await p.evaluate(() => localStorage.getItem('opsDocsMovedTo_v1') === '\\\\fs01\\輸出\\R-B1'));
  await click('#omcList [data-odoc="todo"]'); await p.waitForTimeout(150);
  ok('移し替え：［まだのものだけ］で済みを隠す', await p.evaluate(() => document.querySelector('#omcList .odoc-grp[data-l="B/L"]').hidden && !document.querySelector('#omcList .odoc-grp[data-l="インボイス"]').hidden));
  await click('#omcList [data-odoc="todo"]'); await p.waitForTimeout(150);
  await click('#omcList .odoc-grp[data-l="B/L"] [data-odoc="unmove"]'); await p.waitForTimeout(400);
  ok('移し替え：［まだに戻す］で moved_at・移した人を消す', (await p.evaluate(() => window.__db.ops_mail_docs)).some(d => d.label === 'B/L' && !d.moved_at && !d.moved_by) && /まだ移し替えていない書類 4 件/.test(await txt('#omcList .odoc-mvbar') || ''));
  await click('#omcList .odoc-mvbar [data-odoc="move"]'); await p.waitForTimeout(250);
  ok('移し替え：まとめての小窓に「4 件の書類」・前の移し先が入っている', /4 件の書類/.test(await txt('#odocPop') || '') && (await p.inputValue('#odocTo')) === '\\\\fs01\\輸出\\R-B1');
  await click('#odocPop [data-odoc="movesave"]'); await p.waitForTimeout(400);
  ok('移し替え：まとめて 4 件とも済み・「すべて移し替え済み」', (await p.evaluate(() => window.__db.ops_mail_docs)).filter(d => !d.removed_at).every(d => d.moved_at) && /すべて移し替え済み/.test(await txt('#omcList .odoc-mvbar') || ''), await txt('#omcList .odoc-mvbar'));
  await click('#omcTabs [data-v="chat"]'); await p.waitForTimeout(200); await sel('M2'); await p.waitForTimeout(200);
  ok('移し替え：メールの添付の札にも「✓ 移し替え済み」', /✓ 移し替え済み/.test(await txt('#omcList .omc-m[data-id="M2"] .omc-files') || ''));
  // アプリのファイルを消したあと（purged_at・gone の印）
  await p.evaluate(() => { const d = window.__db.ops_mail_docs.find(x => x.chat_id === 'M2' && x.fidx === 2); d.purged_at = new Date().toISOString(); const m = window.__db.ops_chat.find(x => x.id === 'M2'); m.mail.files[2].gone = 1; });
  await p.evaluate(() => { document.querySelector('#omcModal [data-omc="close"]').click(); }); await p.waitForTimeout(200);
  await p.evaluate(() => { const e = document.querySelector('#opmTabs [data-v="mail"]'); e && e.click();   /* Design 63：チャットは案件の画面のタブ */ }); await p.waitForTimeout(700);
  await sel('M2'); await p.waitForTimeout(200);
  ok('移し替え：消したファイルは「移し替え済みのため、アプリのファイルは消しました（移し先）」', await p.evaluate(() => { const li = [...document.querySelectorAll('#omcList .omc-m[data-id="M2"] .omc-files li')].find(l => /BL_draft/.test(l.textContent)); return !!li && li.classList.contains('is-gone') && /移し替え済みのため/.test(li.textContent) && /fs01/.test(li.textContent); }));
  // 元に戻す（以下の試験のため）
  await p.evaluate(() => { window.__db.ops_mail_docs.forEach(d => { d.moved_at = null; d.moved_by = null; d.moved_to = ''; d.purged_at = null; }); delete window.__db.ops_chat.find(x => x.id === 'M2').mail.files[2].gone; });
  await p.evaluate(() => { document.querySelector('#omcModal [data-omc="close"]').click(); }); await p.waitForTimeout(200);
  await p.evaluate(() => { const e = document.querySelector('#opmTabs [data-v="mail"]'); e && e.click();   /* Design 63：チャットは案件の画面のタブ */ }); await p.waitForTimeout(700);

  // 💾 社内サーバーへ保存（既定はオフ・管理者がオンにすると PC の Chrome・Edge にボタン）
  await click('#omcTabs [data-v="docs"]'); await p.waitForTimeout(300);
  ok('社内サーバー：設定がオフの間はボタンを出さない', !(await p.$('#omcList [data-odoc="srvsave"]')));
  ok('社内サーバー：管理者には［⚙ 移し先の設定］', !!(await p.$('#omcList [data-odoc="srvcfg"]')));
  // 作り物のフォルダ（File System Access API の代わり）
  await p.evaluate(() => {
    const mkDir = (name) => { const files = {}, dirs = {}; return { kind: 'directory', name, files, dirs,
      queryPermission: async () => 'granted', requestPermission: async () => 'granted',
      getDirectoryHandle: async (n, o) => { if (!dirs[n]) { if (!(o && o.create)) throw new DOMException('nf', 'NotFoundError'); dirs[n] = mkDir(n); } return dirs[n]; },
      getFileHandle: async (n, o) => { if (!(n in files)) { if (!(o && o.create)) throw new DOMException('nf', 'NotFoundError'); files[n] = null; } return { createWritable: async () => ({ write: async b => { files[n] = b && b.size; }, close: async () => {} }) }; } }; };
    window.__root = mkDir('輸出'); window.__root.files; window.__root.dirs;
    window.showDirectoryPicker = async () => { window.__picked = (window.__picked || 0) + 1; return window.__root; };
  });
  await click('#omcList [data-odoc="srvcfg"]'); await p.waitForTimeout(400);
  ok('社内サーバー：設定の小窓（稟議のあとでオンに）', /稟議/.test(await txt('#odocPop') || '') && !!(await p.$('#odocCfgOn')));
  await p.check('#odocCfgOn'); await p.fill('#odocCfgName', '社内サーバー'); await p.fill('#odocCfgPath', '\\\\fs01\\共有\\輸出');
  await click('#odocPop [data-odoc="cfgsave"]'); await p.waitForTimeout(400);
  ok('社内サーバー：チームの設定 doc_move に保存', await p.evaluate(() => { const r = (window.__db.app_settings || []).find(x => x.key === 'doc_move'); return !!r && r.value.on === true && r.value.path === '\\\\fs01\\共有\\輸出' && r.value.sub === 'case'; }));
  if (!(await p.evaluate(() => matchMedia('(pointer: coarse)').matches))) {
    ok('社内サーバー：オンにすると［💾 社内サーバーへ保存］', !!(await p.$('#omcList .odoc-grp[data-l="B/L"] [data-odoc="srvsave"]')) && !!(await p.$('#omcList .odoc-mvbar [data-odoc="srvsave"]')));
    await click('#omcList .odoc-grp[data-l="B/L"] [data-odoc="srvsave"]'); await p.waitForTimeout(800);
    const saved = await p.evaluate(() => { const d = window.__root.dirs; const k = Object.keys(d)[0]; return k ? { k, files: Object.keys(d[k].files) } : null; });
    ok('社内サーバー：初回はフォルダを選び、案件のフォルダにファイルを書き込む', !!saved && /輸出FCL案件/.test(saved.k) && saved.files.includes('BL_draft.pdf') && (await p.evaluate(() => window.__picked)) === 1, saved);
    docs = await p.evaluate(() => window.__db.ops_mail_docs);
    ok('社内サーバー：書き込んだら「移し替えた」（移し先＝場所＋案件のフォルダ＋ファイル名）', docs.some(d => d.label === 'B/L' && d.moved_at && /^\\\\fs01\\共有\\輸出\\.*輸出FCL案件.*\\BL_draft\.pdf$/.test(d.moved_to)), docs.filter(d => d.label === 'B/L').map(d => d.moved_to));
    await click('#omcList .odoc-mvbar [data-odoc="srvsave"]'); await p.waitForTimeout(1000);
    ok('社内サーバー：2 回目はフォルダを選び直さない・まとめて保存', (await p.evaluate(() => window.__picked)) === 1 && (await p.evaluate(() => window.__db.ops_mail_docs.filter(d => !d.removed_at).every(d => d.moved_at))));
  } else ok('社内サーバー：スマホ（指の端末）はオンでもボタンを出さない', !(await p.$('#omcList [data-odoc="srvsave"]')));
  await p.evaluate(() => { window.__db.app_settings = []; window.__db.ops_mail_docs.forEach(d => { d.moved_at = null; d.moved_by = null; d.moved_to = ''; }); });
  await p.evaluate(() => { document.querySelector('#omcModal [data-omc="close"]').click(); }); await p.waitForTimeout(200);
  await p.evaluate(() => window.OpsDocs.loadCfg(true));
  await p.evaluate(() => { const e = document.querySelector('#opmTabs [data-v="mail"]'); e && e.click();   /* Design 63：チャットは案件の画面のタブ */ }); await p.waitForTimeout(700);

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

  // 全体の書類（ヘッダーの［📎 書類］・全部の案件をまたいで探す窓）は外した（2026-12 ユーザー「書類は案件の中で。全体は不要」）
  ok('ヘッダーに［📎 書類］を出さない', await p.evaluate(() => !document.getElementById('hdrDocsBtn')));
  await click('#omcTabs [data-v="docs"]'); await p.waitForTimeout(300);
  ok('案件の［📎 書類］に［ほかの案件もさがす］を出さない', await p.evaluate(() => !document.querySelector('[data-odoc="search"]') && !document.getElementById('odocSearch')));
  // メールを書く画面の［📎 添付］にも書類の札（2026-12・ユーザー「設定したラベルはメール作成画面の添付でも反映させて」）
  await p.evaluate(() => { const b = document.querySelector('#omcTabs [data-v]:not([data-v="docs"])'); b && b.click(); }); await p.waitForTimeout(300);
  // 7 日を過ぎた第 1 版（inv_v1）の札を戻して、チャットを開き直す（外したときに画面で付けた「消えた」印を消すため）
  await p.evaluate(() => { window.__db.ops_mail_docs.forEach(d => { if (d.id === 'D1') d.removed_at = null; }); document.querySelector('#omcModal [data-omc="close"]').click(); }); await p.waitForTimeout(200);
  await p.evaluate(() => window.OpsDocs._reset());
  await p.evaluate(() => { const e = document.querySelector('#opmTabs [data-v="mail"]'); e && e.click();   /* Design 63：チャットは案件の画面のタブ */ }); await p.waitForTimeout(700);
  await click('#omcNewBtn'); await p.waitForTimeout(300);
  await click('#omcComp [data-omc="attpick"]'); await p.waitForTimeout(200);
  ok('書く画面の添付：届いたファイルに書類の札（B/L BL-001）', await p.evaluate(() => { const li = [...document.querySelectorAll('#omcComp .omc-att-pick li')].find(l => /BL_draft/.test(l.textContent)); return !!li && !!li.querySelector('.omc-att-tag .odoc-att-tag') && /B\/L BL-001/.test(li.querySelector('.omc-att-tag').textContent); }), await txt('#omcComp .omc-att-menu'));
  ok('書く画面の添付：札を付けたものが先頭・札の無いものは札なし', await p.evaluate(() => { const li = [...document.querySelectorAll('#omcComp .omc-att-pick li')]; const fi = li.findIndex(l => !l.querySelector('.omc-att-tag')); return li.length > 1 && !!li[0].querySelector('.omc-att-tag') && fi > 0 && li.slice(fi).every(l => !l.querySelector('.omc-att-tag')); }));
  ok('書く画面の添付：2 つ以上ある書類は版も（第2版・最新／第1版）', await p.evaluate(() => { const t = n => ([...document.querySelectorAll('#omcComp .omc-att-pick li')].find(l => n.test(l.textContent)) || {}).textContent || ''; return /インボイス.*第2版・最新/.test(t(/Invoice_rev2/)) && /インボイス.*第1版/.test(t(/inv_v1/)) && !/第\d版/.test(t(/BL_draft/)); }), await txt('#omcComp .omc-att-menu'));
  if (process.env.SHOT) { const dir = process.env.SHOT; fs.mkdirSync(dir, { recursive: true }); await p.screenshot({ path: path.join(dir, (W < 600 ? 'スマホ' : 'PC') + '-書く画面の添付と札.png') }); }
  await p.evaluate(() => { const li = [...document.querySelectorAll('#omcComp .omc-att-pick li')].find(l => /BL_draft/.test(l.textContent)); li.querySelector('[data-omc="attmail"]').click(); }); await p.waitForTimeout(200);
  ok('書く画面の添付：付けた添付の札（件名の下）にも書類の札', await p.evaluate(() => { const c = [...document.querySelectorAll('#omcComp .omc-att-card')].find(l => /BL_draft/.test(l.textContent)); return !!c && /B\/L BL-001/.test((c.querySelector('.omc-att-tag') || {}).textContent || ''); }), await txt('#omcComp .omc-att-list'));
  await p.evaluate(() => { const b = document.querySelector('#omcComp [data-omc="ccancel"]'); b && b.click(); }); await p.waitForTimeout(200);
  await p.evaluate(() => { const b = document.querySelector('.confirm-dialog .confirm-ok, .confirm-dialog [data-ok]'); b && b.click(); }); await p.waitForTimeout(200);
  ok('ページのエラーなし', !errs.length, errs);
  if (process.env.SHOT) {
    const dir = process.env.SHOT; fs.mkdirSync(dir, { recursive: true });
    await p.evaluate(() => window.__db.ops_mail_docs.forEach(d => { if (d.id === 'D1') d.removed_at = null; }));
    await p.evaluate(() => { document.querySelector('#omcModal [data-omc="close"]').click(); }); await p.waitForTimeout(200);
    await p.evaluate(() => window.OpsDocs._reset());
    await p.evaluate(() => { const e = document.querySelector('#opmTabs [data-v="mail"]'); e && e.click();   /* Design 63：チャットは案件の画面のタブ */ }); await p.waitForTimeout(700);
    await sel('M2'); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(dir, (W < 600 ? 'スマホ' : 'PC') + '-メールの添付と札.png') });
    await p.evaluate(() => { const li = [...document.querySelectorAll('#omcList .omc-m[data-id="M2"] .omc-files li')].find(l => /photo\.jpg/.test(l.textContent)); li.querySelector('[data-odoc="edit"]').click(); }); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(dir, (W < 600 ? 'スマホ' : 'PC') + '-札を付ける小窓.png') });
    await p.keyboard.press('Escape');
    await click('#omcTabs [data-v="docs"]'); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(dir, (W < 600 ? 'スマホ' : 'PC') + '-書類のタブ.png') });
  }
  await ctx.close();

  // スマホ（指の端末）：社内サーバーの設定がオンでも［💾 保存］は出さない（今までの形）
  { const o = await setup({ phone: true, as: [{ key: 'doc_move', value: { on: true, name: '社内サーバー', path: 'x', sub: 'case' } }] });
    await o.p.evaluate(() => { window.showDirectoryPicker = async () => null; });
    await o.p.evaluate(() => window.OpsDocs.loadCfg(true));
    await o.p.evaluate(() => { const b = document.querySelector('#omcTabs [data-v="docs"]'); b && b.click(); }); await o.p.waitForTimeout(400);
    ok('スマホ：設定がオンでも［💾 社内サーバーへ保存］は出さない', await o.p.evaluate(() => !!document.querySelector('#omcList .odoc-tab') && !document.querySelector('#omcList [data-odoc="srvsave"]') && !!document.querySelector('#omcList [data-odoc="move"]')));
    ok('スマホ：ページのエラーなし', !o.errs.length, o.errs);
    await o.ctx.close(); }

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
