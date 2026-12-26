// 💡 メールの頼みごとから新しい作業の候補（ops-mail-in の ai.tsk → js/quote/ops-mail.js taskHtml → ops-progress.js opsMailTaskAdd）
//   node scripts/design-tests/mail-task-test.js   （W=390 でスマホ幅・SHOT=<フォルダ> で写真）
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

  const W390 = W < 600;
  const Q = 'その際倉庫のスタッフさんに車両を積みこんだ業者の車載車の写真を撮ってもらい小職へお送りいただけますでしょうか？';
  const mail = (id, target, known, ai) => ({ id, target, kind: 'mail', body: '来週月曜日12/28午後2時に〇〇倉庫から荷主様の引き取り業者が車両をお引き取りされますが、' + Q, created_by: 'yamada@cust.jp', created_at: new Date().toISOString(),
    mail: { from: 'yamada@cust.jp', name: '山田', subject: '車両の引き取りについて', date: new Date().toISOString(), known, files: [] }, ai });
  const tsk = [{ l: '倉庫に積み込み車両の写真撮影ができるか確認する', nx: '撮れたら写真を受け取り、依頼した人へ送る', due: '2026-12-28', dn: '12/28 14:00 の引き取りより前', q: Q },
    { l: '引き取り業者の名前を確認する', q: Q }];
  const oc = [mail('T1', 'q:B1', true, { v: 1, sum: '12/28 の引き取り時に車載車の写真がほしい', dls: [], steps: [], chg: [], tsk }), mail('T2', 'q:B3', true, { v: 1, sum: '写真の依頼', dls: [], steps: [], chg: [], tsk: [tsk[0]] })];
  const { ctx, p, errs } = await open(Object.assign(W390 ? { phone: true } : {}, { oc }));
  const click = (sel) => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  const txt = sel => p.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
  const SHOT = process.env.SHOT; if (SHOT) fs.mkdirSync(SHOT, { recursive: true });
  const shot = async (n, sel) => { if (!SHOT) return; const e = sel ? await p.$(sel) : null; if (e) await e.screenshot({ path: path.join(SHOT, n + '.png') }); else await p.screenshot({ path: path.join(SHOT, n + '.png') }); };
  const opsOf = id => p.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); const v = r && r.data.fields['qf-ops']; return v ? JSON.parse(v) : null; }, id);
  const readMail = async () => { await p.evaluate(() => { const ix = document.querySelector('#omcIdx .omc-ix'); ix && ix.click(); }); await p.waitForTimeout(300); };

  // ① 受注した案件のチャット：メールの下に候補
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(600);
  await p.evaluate(() => { const b = document.querySelector('#opmTabs [data-v="mail"]'); b && b.click();   /* Design 63：チャットは案件の画面のタブ */ }); await p.waitForTimeout(800);
  await readMail();
  const box = '#omcList .omc-mts';
  ok('メールの下に「💡 新しい作業の候補」', /新しい作業の候補/.test(await txt(box) || ''), await txt('#omcList'));
  ok('候補：作業の名前・期限（言い方と日付）・続き・根拠', await p.evaluate(Q => { const li = document.querySelector('#omcList .omc-mt'); if (!li) return false; const t = li.textContent; return /倉庫に積み込み車両の写真撮影ができるか確認する/.test(t) && /12\/28 14:00 の引き取りより前（12\/28）/.test(t) && /続き：撮れたら写真を受け取り、依頼した人へ送る/.test(t) && t.includes(Q); }, Q), await txt('#omcList .omc-mt'));
  ok('自動では作業カードに入れない（候補だけ）', await p.evaluate(() => { const v = window.__db.quote_presets.find(x => x.id === 'B1').data.fields['qf-ops']; return !v || !JSON.parse(v).s.some(x => x.ml); }));
  ok('［＋ 作業に足す］［いらない］と［☑ 続きも作業にする］', await p.evaluate(() => { const li = document.querySelector('#omcList .omc-mt'); return !!li.querySelector('[data-omc="mtadd"]') && !!li.querySelector('[data-omc="mtdrop"]') && !!li.querySelector('.omc-mt-wnx:checked'); }));
  ok('続きの無い候補には［続きも作業にする］を出さない', await p.evaluate(() => { const li = document.querySelectorAll('#omcList .omc-mt')[1]; return !!li && !li.querySelector('.omc-mt-wnx') && !!li.querySelector('[data-omc="mtadd"]'); }));
  if (W390) ok('スマホ：ボタンは 44px 以上', await p.evaluate(() => document.querySelector('#omcList .omc-mt [data-omc="mtadd"]').getBoundingClientRect().height >= 44));
  await shot((W390 ? 'phone' : 'pc') + '-1-候補', box);

  // ② ［＋ 作業に足す］：作業と続き（つないで）・期限・✉ の札
  await click('#omcList .omc-mt [data-omc="mtadd"]'); await p.waitForTimeout(800);
  let st = await opsOf('B1');
  const a = st && st.s.find(x => x.l === '倉庫に積み込み車両の写真撮影ができるか確認する'), nx = st && st.s.find(x => x.l === '撮れたら写真を受け取り、依頼した人へ送る');
  ok('足すと作業カードに作業（期限・根拠・差出人）', !!a && a.due === '2026-12-28' && a.ml && a.ml.c === 'T1' && a.ml.i === 0 && a.ml.q === Q && a.ml.f === '山田' && a.ml.dn === '12/28 14:00 の引き取りより前', a);
  ok('続きの作業も足し、前の作業につなぐ', !!nx && Array.isArray(nx.pre) && nx.pre[0] === (a && a.id), nx);
  ok('保存の記録に「✉ 業務：メール（山田）の頼みごとから作業…」', await p.evaluate(() => (window.__db.quote_comments || []).some(c => /✉ 業務：メール（山田）の頼みごとから作業「倉庫に積み込み車両の写真撮影ができるか確認する」と続きの/.test(c.body))));
  ok('候補は「✓ 作業カードに足しました」に変わる', /作業カードに足しました/.test(await txt('#omcList .omc-mt') || '') && !(await p.$('#omcList .omc-mt.is-added [data-omc="mtadd"]')), await txt('#omcList .omc-mt'));
  await shot((W390 ? 'phone' : 'pc') + '-2-足したあと', box);

  // ③ ［いらない］→［候補に戻す］（作業カードの st.tx に覚える＝チームで同じ）
  await click('#omcList .omc-mt:nth-child(2) [data-omc="mtdrop"]'); await p.waitForTimeout(700);
  st = await opsOf('B1');
  ok('［いらない］で作業カードに覚える（作業は増えない）', Array.isArray(st.tx) && st.tx.includes('T1#1') && !st.s.some(x => x.l === '引き取り業者の名前を確認する'), st.tx);
  ok('「いらないにしました」と［候補に戻す］', /いらないにしました/.test(await txt('#omcList .omc-mt:nth-child(2)') || '') && !!(await p.$('#omcList .omc-mt:nth-child(2) [data-omc="mtundo"]')));
  await click('#omcList .omc-mt:nth-child(2) [data-omc="mtundo"]'); await p.waitForTimeout(700);
  st = await opsOf('B1');
  ok('［候補に戻す］でまた選べる', !st.tx.includes('T1#1') && !!(await p.$('#omcList .omc-mt:nth-child(2) [data-omc="mtadd"]')));
  // 続きを足さない
  await p.evaluate(() => { const c = document.querySelector('#omcList .omc-mt:nth-child(2) .omc-mt-wnx'); if (c) c.checked = false; });
  await click('#omcList .omc-mt:nth-child(2) [data-omc="mtadd"]'); await p.waitForTimeout(700);
  st = await opsOf('B1');
  ok('2 つ目も足せる（続き無し）', st.s.filter(x => x.ml).length === 3 && !!st.s.find(x => x.l === '引き取り業者の名前を確認する' && x.ml.i === 1 && !x.due));
  await p.evaluate(() => { const b = document.querySelector('#omcModal [data-omc="close"]'); b && b.click(); }); await p.waitForTimeout(300);

  // ④ 作業の一覧に「✉ メールから」の札
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(600);
  ok('作業の一覧に「✉ メールから：12/28 14:00 の引き取りより前」の札', await p.evaluate(() => [...document.querySelectorAll('#opmBody .opm-step, #opmBody .opm-tlc')].some(li => /倉庫に積み込み車両の写真撮影ができるか確認する/.test(li.textContent) && /メールから：12\/28 14:00 の引き取りより前/.test((li.querySelector('.opm-b-ml') || {}).textContent || ''))));
  await shot((W390 ? 'phone' : 'pc') + '-3-作業カード');
  await p.evaluate(() => { const c = document.querySelector('#opmModal [data-opm="close"]'); c && c.click(); }); await p.waitForTimeout(300);

  // ⑤ 受注前の見積（作業カードが無い）：候補は出すが足せない
  await p.evaluate(() => window.OpsMail && window.OpsMail.open ? window.OpsMail.open('q:B3', '下書き案件') : (window.opsMailOpen && window.opsMailOpen('q:B3', '下書き案件'))); await p.waitForTimeout(800);
  await readMail();
  ok('受注前の見積：「受注して作業カードができると足せます」（ボタンなし）', /受注して作業カード/.test(await txt('#omcList .omc-mt') || '') && !(await p.$('#omcList .omc-mt [data-omc="mtadd"]')), await txt('#omcList'));

  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();
  await b.close(); srv.close();
  console.log(fails ? '\n❌ NG ' + fails + ' 件' : '\n✅ すべて OK');
  process.exit(fails ? 1 : 0);
})();
