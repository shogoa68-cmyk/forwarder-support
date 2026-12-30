// ✉ 根拠のメールへ飛ぶ・元の画面へ戻る（2026-12・ユーザーの依頼「AI が日付を提案…根拠となったメールへジャンプ（元の画面に戻るも含め）」
//   ops-progress.js aiMailGo／aiMailBack・ops-mail.js opsMailGo／paintBack。node scripts/design-tests/ai-mail-jump-test.js（W=390 でスマホ）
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
      if (arg.ops) db.quote_presets[0].data.fields["qf-ops"] = JSON.stringify(arg.ops);
      Object.assign(db.quote_presets[0].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });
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
            if ((window.__fail || []).includes(t)) return Promise.resolve({ data: null, error: { message: 'TypeError: Load failed' } }).then(res, rej);   // 電波が切れた・ログインの更新中
            const rows = (db[t] = db[t] || []);
            let data = null;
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
    }, { missing: opts.missing || [], md: opts.md || [], oc: opts.oc || null, qc: opts.qc || null, as: opts.as || null, ops: opts.ops || null });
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

  const W390 = W < 600;
  const now = Date.now(), at = d => new Date(now - d * 60000).toISOString();
  const mail = (id, subj, body, min) => ({ id, target: 'q:B1', kind: 'mail', body, created_by: 'yamada@cust.jp', created_at: at(min),
    mail: { from: 'yamada@cust.jp', name: '山田', subject: subj, date: at(min), known: true, files: [] }, ai: { v: 1, sum: subj, dls: [], steps: [], chg: [] } });
  const oc = [
    mail('M1', 'CY カットのお知らせ', 'CY カットは 1/8 正午です。よろしくお願いします。', 300),
    mail('M2', 'ブッキングの件', 'ブッキングが取れました。', 200),
    mail('M3', '写真のお願い', '倉庫で写真を撮ってください。', 100),
    mail('M4', '別件', 'こちらは最新のメールです。', 10),
  ];
  const ops = {
    tpl: 'fcl-export',
    s: [
      { id: 's1', l: 'ブッキング', d: true, at: at(150), by: 'ai', src: 'メール（山田）から AI が判断', ai: { c: 'M2', q: 'ブッキングが取れました', f: '山田', at: at(200), s: 'ブッキングの件', a: 'done' } },
      { id: 's2', l: '倉庫に写真を頼む', d: false, ml: { c: 'M3', i: 0, q: '倉庫で写真を撮ってください', f: '山田', at: at(100), s: '写真のお願い' } },
      { id: 's3', l: '請求', d: false },
    ],
    dl: [
      { id: 'd1', k: 'cy_cut', d: '2027-01-08', ai: { c: 'M1', q: 'CY カットは 1/8 正午です', f: '山田', at: at(300), s: 'CY カットのお知らせ', prev: { d: '', note: '' } } },
      { id: 'd2', k: 'etd', d: '2027-01-10', aic: { c: 'M1', q: 'ETD は 1/12 です', f: '山田', at: at(300), s: 'CY カットのお知らせ', d: '2027-01-12' } },
    ],
  };
  const { ctx, p, errs } = await open(Object.assign(W390 ? { phone: true } : {}, { oc, ops }));
  const click = sel => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  const txt = sel => p.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
  const tab = () => p.evaluate(() => { const b = document.querySelector('#opmTabs [aria-selected="true"], #opmTabs .is-on'); return b ? b.dataset.v : ''; });
  const selMail = () => p.evaluate(() => { const l = document.querySelector('#omcList .omc-m.is-sel, #omcList .omc-m[aria-current="true"]'); return l ? l.dataset.id : ''; });
  const selId = () => p.evaluate(() => window.__omcSel ? window.__omcSel() : '');
  const SHOT = process.env.SHOT; if (SHOT) fs.mkdirSync(SHOT, { recursive: true });
  const shot = async n => { if (SHOT) await p.screenshot({ path: path.join(SHOT, (W390 ? 'phone-' : 'pc-') + n + '.png') }); };

  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(700);
  // ① 作業の 🤖 の札 → 根拠の小窓に［✉ 根拠のメールを見る］
  await p.evaluate(() => { if (document.querySelector('#opmTabs [data-v="work"]')) document.querySelector('#opmTabs [data-v="work"]').click(); }); await p.waitForTimeout(400);
  ok('作業の 🤖 の札がある', await click('#opmModal [data-opm="aiinfo"][data-kind="s"][data-id="s1"]'));
  await p.waitForTimeout(300);
  ok('根拠の小窓に［✉ 根拠のメールを見る］', !!(await p.$('#opmModal .opm-ai-pop [data-opm="aimail"][data-c="M2"]')), await txt('#opmModal .opm-ai-pop'));
  await shot('1-根拠の小窓');
  await p.evaluate(() => window.scrollTo(0, 0));
  await click('#opmModal .opm-ai-pop [data-opm="aimail"]'); await p.waitForTimeout(1200);
  ok('押すと［メール・チャット］タブへ', (await tab()) === 'mail', await tab());
  const selNow = () => p.evaluate(() => { const ix = document.querySelector('#omcIdx .omc-ix.is-sel, #omcIdx .omc-ix[aria-current="true"], #omcIdx .omc-ix[aria-selected="true"]'); const li = document.querySelector('#omcList .omc-m'); return (ix && ix.dataset.id) || (li && li.dataset.id) || ''; });
  ok('根拠のメール（M2）が選ばれて読む欄に出る', await p.evaluate(() => { const li = document.querySelector('#omcList .omc-m[data-id="M2"]'); return !!li && /ブッキングが取れました/.test(li.textContent); }), await selNow());
  const cur = () => p.evaluate(() => { const e = document.querySelector('#omcIdx [data-omc="sel"][aria-current="true"]'); return e ? e.dataset.id : ''; });
  ok('一覧でも M2 が選ばれている（最新の M4 ではなく）', (await cur()) === 'M2', await cur());
  ok('上に［‹ 作業に戻る（ブッキング）］の帯', /作業に戻る（ブッキング）/.test(await txt('#omcBack') || '') && await p.evaluate(() => !document.getElementById('omcBack').hidden), await txt('#omcBack'));
  ok('帯が画面に見えている（高さがあり、画面の中）', await p.evaluate(() => { const r = document.getElementById('omcBack').getBoundingClientRect(); const e = document.elementFromPoint(r.left + 30, r.top + r.height / 2); return r.height > 20 && r.bottom > 0 && r.top < innerHeight && !!e && !!e.closest('#omcBack'); }), await p.evaluate(() => { const r = document.getElementById('omcBack').getBoundingClientRect(); const e = document.elementFromPoint(r.left + 30, r.top + r.height / 2); return JSON.stringify(r) + ' ' + (e && (e.className + ' < ' + (e.parentNode && e.parentNode.className))); }));
  await shot('2-根拠のメール');
  // ② 戻る：作業のタブ・根拠の小窓が開いたまま
  await click('#omcBack [data-omc="goback"]'); await p.waitForTimeout(700);
  ok('［戻る］で作業のタブへ', (await tab()) === 'work', await tab());
  ok('根拠の小窓が開いたまま戻る', !!(await p.$('#opmModal .opm-ai-pop [data-opm="aimail"][data-c="M2"]')));
  ok('帯は消える', await p.evaluate(() => { const e = document.getElementById('omcBack'); return !e || e.hidden; }));
  await shot('3-戻ったあと');
  // ③ ✉ メールからの作業の札 → 直接メールへ → ブラウザの戻る
  ok('✉ メールからの札が押せる', !!(await p.$('#opmModal [data-opm="aimail"][data-kind="ml"][data-c="M3"]')));
  await click('#opmModal [data-opm="aimail"][data-kind="ml"]'); await p.waitForTimeout(1200);
  ok('M3 のメールを開く', (await tab()) === 'mail' && (await cur()) === 'M3', await cur());
  if (!W390) {
    await p.goBack(); await p.waitForTimeout(800);
    ok('ブラウザの戻るでも作業のタブへ戻る', (await tab()) === 'work', await tab());
  } else { await click('#omcBack [data-omc="goback"]'); await p.waitForTimeout(700); }
  // ④ 予定のチェックポイント（🤖・候補）
  await click('#opmTabs [data-v="plan"]'); await p.waitForTimeout(500);
  await p.evaluate(() => { const b = document.querySelector('#opmModal [data-opm="pv"][data-v="dl"]'); b && b.click(); }); await p.waitForTimeout(400);
  const hasDl = await click('#opmModal [data-opm="aiinfo"][data-kind="dl"][data-id="d1"]'); await p.waitForTimeout(300);
  ok('予定：チェックポイントの 🤖 の小窓に［✉ 根拠のメールを見る］', hasDl && !!(await p.$('#opmModal .opm-ai-pop [data-opm="aimail"][data-c="M1"]')));
  ok('予定：候補（🤖 メールでは）にも［✉ 根拠のメールを見る］', !!(await p.$('#opmModal .opm-dl-cand [data-opm="aimail"][data-c="M1"]')));
  await click('#opmModal .opm-ai-pop [data-opm="aimail"]'); await p.waitForTimeout(1200);
  ok('M1 のメールを開き、帯は「予定に戻る（CY カット）」', (await cur()) === 'M1' && /予定に戻る（CY カット）/.test(await txt('#omcBack') || ''), await txt('#omcBack'));
  await click('#omcBack [data-omc="goback"]'); await p.waitForTimeout(700);
  ok('戻ると予定のタブ・チェックポイントの小窓', (await tab()) === 'plan' && !!(await p.$('#opmModal .opm-ai-pop [data-c="M1"]')), await tab());
  // ⑤ 根拠のメールが無い（消された）
  await p.evaluate(() => { window.__db.ops_chat = window.__db.ops_chat.filter(r => r.id !== 'M1'); });
  await click('#opmModal .opm-ai-pop [data-opm="aimail"]'); await p.waitForTimeout(1200);
  ok('メールが無いときは知らせる（帯はそのまま・戻れる）', await p.evaluate(() => /根拠のメールが見つかりません/.test(document.body.textContent)) && await p.evaluate(() => !document.getElementById('omcBack').hidden));
  // ⑥ ふつうにタブを開いたときは帯を出さない
  await click('#omcBack [data-omc="goback"]'); await p.waitForTimeout(600);
  await click('#opmTabs [data-v="mail"]'); await p.waitForTimeout(900);
  ok('ふつうに開いたチャットには帯なし', await p.evaluate(() => { const e = document.getElementById('omcBack'); return !e || e.hidden; }));
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();
  await b.close(); srv.close();
  console.log(fails ? '\n❌ NG ' + fails + ' 件' : '\n✅ すべて OK');
  process.exit(fails ? 1 : 0);
})();
