// ⤢ 案件チャットの「大きく表示」（2026-12・ユーザーの依頼「メールの確認画面を大きく表示させたい」・ops-mail.js paintBig／css/ops-mail.css）
//   node scripts/design-tests/mail-big-test.js   （W=390 でスマホ幅＝ボタンを出さない）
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

  const now = new Date().toISOString();
  const body = 'お世話になっております。\n\nブッキングを確定しました。\nCY CUT: 12/24\n\nよろしくお願いいたします。';
  const U = (id, t, from, nm, subj) => ({ id, target: t, kind: 'mail', body, created_by: from, created_at: now, mail: { from, name: nm, subject: subj, date: now, known: true, files: [] } });
  const { p, errs } = await open({ oc: [U('M1', 'q:B1', 'yamada@cust.jp', '山田', 'ブッキング確定'), U('M2', 'q:B1', 'sato@agent.com', 'Sato', 'Re: SI draft'), U('M3', 'q:B3', 'ito@cust.jp', '伊藤', '見積のお願い')] });
  const R = s => p.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width, h: b.height }; }, s);
  const isBig = () => p.evaluate(() => document.querySelector('#omcModal .omc-box').classList.contains('is-big'));
  const btnVis = () => p.evaluate(() => { const b = document.getElementById('omcBigBtn'); return !!b && b.offsetParent !== null; });
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector('#opmTabs [data-v="mail"]').click()); await p.waitForTimeout(800);
  await p.evaluate(() => { const x = document.querySelector('#omcIdx .omc-ix'); x && x.click(); }); await p.waitForTimeout(400);
  if (W < 760) {
    ok('スマホ幅：［⤢ 大きく表示］は出さない（もともと 1 通ずつ全体に出す）', !(await btnVis()));
    await p.evaluate(() => { try { localStorage.setItem('fwd.omcBig', '1'); } catch (e) {} });
    await p.evaluate(() => { const x = document.querySelector('#omcIdx .omc-ix'); x && x.click(); }); await p.waitForTimeout(300);
    ok('スマホ幅：覚えた形が「大きく」でも広げない', !(await isBig()));
  } else {
    const before = await R('#omcList');
    ok('案件の画面のタブの中に［⤢ 大きく表示］', await btnVis() && /大きく表示/.test(await p.textContent('#omcBigBtn')));
    await p.click('#omcBigBtn'); await p.waitForTimeout(300);
    const box = await R('#omcModal .omc-box'), after = await R('#omcList');
    ok('押すと箱が画面いっぱいに広がる', await isBig() && box.w > W * 0.9 && box.h > 900, box);
    ok('読む欄が広くなる', after.w > before.w + 250, [before.w, after.w]);
    ok('いちばん上に出る（ほかの部品の下に隠れない）', await p.evaluate(() => { const b = document.querySelector('#omcList').getBoundingClientRect(); const e = document.elementFromPoint(b.left + 40, b.top + 40); return !!e && !!e.closest('#omcModal'); }));
    ok('大きくしたときは案件名を見出しに出す', await p.evaluate(() => { const s = document.getElementById('omcSub'); return s.offsetParent !== null && /輸出FCL案件/.test(s.textContent); }));
    ok('ボタンは［⤡ 元に戻す］になる', /元に戻す/.test(await p.textContent('#omcBigBtn')) && (await p.getAttribute('#omcBigBtn', 'aria-pressed')) === 'true');
    await p.evaluate(() => { const x = document.querySelectorAll('#omcIdx .omc-ix')[1]; x && x.click(); }); await p.waitForTimeout(300);
    ok('別のメールを選んでも大きいまま', await isBig());
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    ok('Esc で元の大きさに戻る（案件の画面は閉じない）', !(await isBig()) && await p.evaluate(() => !document.getElementById('omcModal').hidden && !!document.querySelector('#opmModal.is-page:not([hidden])')));
    ok('戻すとこの端末に「ふつう」を覚える', await p.evaluate(() => localStorage.getItem('fwd.omcBig') === '0'));
    await p.click('#omcBigBtn'); await p.waitForTimeout(200);
    await p.evaluate(() => document.querySelector('#opmTabs [data-v="work"]').click()); await p.waitForTimeout(400);
    ok('ほかのタブへ移ると覆いを外す', !(await p.evaluate(() => document.documentElement.classList.contains('omc-big'))));
    await p.evaluate(() => document.querySelector('#opmTabs [data-v="mail"]').click()); await p.waitForTimeout(600);
    ok('次に開くと覚えた「大きく」で開く', await isBig());
    await p.click('#omcBigBtn'); await p.waitForTimeout(200);
    // 受注前の見積の窓（タブの中ではない）でも使える
    await p.evaluate(() => document.querySelector('#opmTabs [data-v="work"]').click()); await p.waitForTimeout(300);
    await p.evaluate(() => window.opsMailOpen('q:B3', '下書き案件', { noCase: true })); await p.waitForTimeout(800);
    const w0 = (await R('#omcModal .omc-box')).w;
    ok('見積の窓でも［⤢ 大きく表示］', await btnVis() && !(await p.evaluate(() => document.getElementById('omcModal').classList.contains('is-dock'))));
    await p.click('#omcBigBtn'); await p.waitForTimeout(300);
    ok('見積の窓も広がる', (await R('#omcModal .omc-box')).w > w0 + 100, [w0, (await R('#omcModal .omc-box')).w]);
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ok('見積の窓：1 回目の Esc は元の大きさに戻すだけ', !(await isBig()) && await p.evaluate(() => !document.getElementById('omcModal').hidden));
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ok('見積の窓：2 回目の Esc で閉じる', await p.evaluate(() => document.getElementById('omcModal').hidden && !document.documentElement.classList.contains('omc-big')));
  }
  ok('エラーなし', !errs.length, errs);
  console.log(fails ? fails + ' 件の失敗' : 'すべて通りました');
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
