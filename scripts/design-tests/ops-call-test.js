// 📞 電話メモ（js/quote/ops-call.js）：3 行の欄・チャットの 📞 カード・次にやることを作業カードに
//   node scripts/design-tests/ops-call-test.js   （W=390 でスマホ幅・SHOT=<フォルダ> で写真）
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
  const { ctx, p, errs } = await open(W390 ? { phone: true } : {});
  const click = (sel) => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  const txt = sel => p.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
  const SHOT = process.env.SHOT; if (SHOT) fs.mkdirSync(SHOT, { recursive: true });
  const shot = async n => { if (SHOT) await p.screenshot({ path: path.join(SHOT, n + '.png') }); };
  const setVal = (sel, v) => p.evaluate(([sel, v]) => { const e = document.querySelector(sel); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, [sel, v]);

  // ① 部品：文の形
  const rt = await p.evaluate(() => { const b = window.OpsCall.compose({ dir: 'out', tm: '14:05', who: 'X社 山田様', dec: '本船が1日遅れ\n搬入は 12/27 まで OK', next: '搬入日の変更を連絡', due: '2026-12-26', byName: '鈴木', card: true }); return { b, p: window.OpsCall.parse(b), n: window.OpsCall.parse('ふつうのメモ') }; });
  ok('文の形：1 行目が「📞 電話メモ（かけた・14:05）」', /^📞 電話メモ（かけた・14:05）\n相手：X社 山田様\n決まったこと：本船が1日遅れ\n搬入は/.test(rt.b), rt.b);
  ok('文の形：読み戻すと同じ（決まったことの 2 行目・期限・担当・作業カード）', rt.p && rt.p.dir === 'out' && rt.p.who === 'X社 山田様' && rt.p.dec === '本船が1日遅れ\n搬入は 12/27 まで OK' && rt.p.next === '搬入日の変更を連絡' && /12\/26/.test(rt.p.due) && rt.p.by === '鈴木' && rt.p.card === true, rt.p);
  ok('文の形：ふつうのメモは電話メモとして読まない', rt.n === null);

  // ② 作業の進み具合の見出しから
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  if (W390) ok('スマホ：下の帯に［📞 電話］', await p.evaluate(() => { const b = document.querySelector('#opmPhBar [data-ocall="open"]'); return !!b && b.dataset.t === 'q:B1' && b.getBoundingClientRect().height >= 36; }));
  else ok('PC：見出しに［📞 電話メモ］', await p.evaluate(() => { const b = document.getElementById('opmHeadCall'); return !!b && !b.hidden && b.dataset.t === 'q:B1' && b.getBoundingClientRect().width > 40; }));
  await click(W390 ? '#opmPhBar [data-ocall="open"]' : '#opmHeadCall'); await p.waitForTimeout(300);
  ok('押すと電話メモの窓（作業の進み具合より上）', await p.evaluate(() => { const m = document.getElementById('oclModal'); return !!m && !m.hidden && +getComputedStyle(m).zIndex > (+getComputedStyle(document.getElementById('opmModal')).zIndex || 0)   /* Design 63：案件の画面は窓でなくページ（z-index: auto） */; }));
  ok('見出しに案件名', /輸出FCL案件/.test(await txt('#oclSub') || ''), await txt('#oclSub'));
  ok('受けた／かけた（既定は受けた）・時刻は今', await p.evaluate(() => { const on = document.querySelector('#oclModal .ocl-seg-b.is-on'); return !!on && on.dataset.v === 'in' && /^\d{2}:\d{2}$/.test(document.getElementById('oclTm').value); }));
  ok('相手の候補にお客様（X社）', /X社/.test(await txt('#oclChips') || ''), await txt('#oclChips'));
  ok('次にやることが空の間は、期限・担当・作業カードを出さない', await p.evaluate(() => document.getElementById('oclNextOpt').hidden));
  await click('#oclSave'); await p.waitForTimeout(200);
  ok('何も書かずに［残す］→ 案内だけ（残さない）', /決まったこと/.test(await txt('#oclErr') || '') && !(await p.evaluate(() => (window.__db.ops_chat || []).length)), await txt('#oclErr'));
  await click('#oclChips .ocl-chip'); await p.waitForTimeout(100);
  ok('候補を押すと「だれと」に入る', (await p.inputValue('#oclWho')) === 'X社');
  await click('#oclModal [data-ocl="dir"][data-v="out"]');
  await setVal('#oclDec', '本船が1日遅れる\n搬入は12/27まで大丈夫'); await setVal('#oclNext', 'ドレージに搬入日の変更を連絡'); await p.waitForTimeout(100);
  ok('次にやることを書くと、期限・担当・［☑ 作業カードにする］が出る', await p.evaluate(() => { const b = document.getElementById('oclNextOpt'); return !b.hidden && !!b.querySelector('[data-ocl="due"]') && !!b.querySelector('select[data-f="by"]') && !!b.querySelector('input[data-f="card"]:checked'); }));
  ok('担当の既定は自分', await p.evaluate(() => document.querySelector('#oclNextOpt select[data-f="by"]').value === 'me@x.com'));
  await click('#oclNextOpt [data-ocl="due"]:nth-of-type(2)'); await p.waitForTimeout(100);
  ok('［明日］で期限が明日に', await p.evaluate(() => document.querySelector('#oclNextOpt input[data-f="due"]').value === window.__iso(1)));
  await shot((W390 ? 'phone' : 'pc') + '-1-電話メモの欄');
  if (W390) ok('スマホ：下からのシート（画面の下にくっつく）', await p.evaluate(() => { const r = document.querySelector('#oclModal .ocl-box').getBoundingClientRect(); return Math.abs(r.bottom - innerHeight) < 2 && r.width >= innerWidth - 1; }));
  await click('#oclSave'); await p.waitForTimeout(800);
  let d = await p.evaluate(() => window.__db);
  const note = (d.ops_chat || []).find(r => r.kind === 'note');
  ok('残すと案件のチャットに社内メモ（note）', !!note && note.target === 'q:B1' && /^📞 電話メモ（かけた・\d{2}:\d{2}）\n相手：X社\n決まったこと：本船が1日遅れる\n搬入は12\/27まで大丈夫\n次にやること：ドレージに搬入日の変更を連絡\n期限：.+\n担当：自分\n作業カード：入れました$/.test(note.body), note && note.body);
  ok('窓が閉じる', await p.evaluate(() => document.getElementById('oclModal').hidden));
  const st = await p.evaluate(() => { const r = window.__db.quote_presets.find(x => x.id === 'B1'); const v = r.data.fields['qf-ops']; return v ? JSON.parse(v) : null; });
  const step = st && (st.s || []).find(x => x.l === 'ドレージに搬入日の変更を連絡');
  ok('次にやることが作業カード（期限・担当・📞 の印）に入る', !!step && step.due === await p.evaluate(() => window.__iso(1)) && step.who === 'me@x.com' && /X社/.test(step.ph || ''), step);
  ok('作業の一覧に出て「📞 電話メモから」の札', await p.evaluate(() => [...document.querySelectorAll('#opmBody .opm-step, #opmBody .opm-tlc')].some(li => /ドレージに搬入日の変更を連絡/.test(li.textContent) && !!li.querySelector('.opm-b-ph'))));

  // ③ チャットで見る
  await p.evaluate(() => window.OpsMail ? 0 : 0);
  await p.evaluate(() => { const b = document.querySelector('#opmTabs [data-v="mail"]'); b && b.click();   /* Design 63：チャットは案件の画面のタブ */ }); await p.waitForTimeout(700);
  ok('チャットの一覧に「📱 かけた」の札と要約', await p.evaluate(() => { const ix = document.querySelector('#omcIdx .omc-ix.is-note'); return !!ix && /かけた/.test(ix.textContent) && /電話メモ/.test(ix.textContent) && /X社/.test(ix.textContent) && /→ ドレージ/.test(ix.textContent) && !!ix.querySelector('.omc-av.is-call'); }), await txt('#omcIdx'));
  await click('#omcIdx .omc-ix.is-note'); await p.waitForTimeout(300);
  ok('読む欄は 📞 のカード（相手・決まったこと・次にやること・☑ 作業カードに入れました）', await p.evaluate(() => { const li = document.querySelector('#omcList .omc-m.is-call'); if (!li) return false; const t = li.textContent; return /電話をかけた/.test(t) && /X社/.test(t) && /搬入は12\/27まで大丈夫/.test(t) && /ドレージに搬入日の変更を連絡/.test(t) && /作業カードに入れました/.test(t) && li.querySelector('.ocl-dl').children.length === 3; }), await txt('#omcList .omc-m.is-call'));
  ok('自分のメモには ✕（消せる）', !!(await p.$('#omcList .omc-m.is-call .omc-del')));
  await shot((W390 ? 'phone' : 'pc') + '-2-チャットの電話メモ');

  // ④ チャットのメモ欄の左の［📞 電話メモ］・Esc は電話メモだけ閉じる・書きかけが戻る
  if (W390) { await p.evaluate(() => { const b = document.querySelector('#omcModal [data-omc="back"]'); b && b.click(); }); await p.waitForTimeout(300); }
  ok('メモ欄の左に［📞 電話メモ］', await p.evaluate(() => { const b = document.querySelector('#omcSend [data-ocall="open"]'); if (!b) return false; const r = b.getBoundingClientRect(); return r.width >= 40 && r.height >= 40; }), await p.evaluate(() => { const b = document.querySelector('#omcSend [data-ocall="open"]'); return b ? b.getBoundingClientRect().toJSON() : null; }));
  if (!W390) await shot('pc-3-メモ欄のボタン');
  await click('#omcSend [data-ocall="open"]'); await p.waitForTimeout(300);
  ok('チャットからも開く（同じ案件）', await p.evaluate(() => !document.getElementById('oclModal').hidden) && /輸出FCL案件/.test(await txt('#oclSub') || ''));
  await setVal('#oclDec', '書類は明日送る');
  await p.evaluate(() => document.getElementById('oclDec').blur());
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok('Esc で電話メモを閉じても、後ろのチャットは閉じない', await p.evaluate(() => document.getElementById('oclModal').hidden && !document.getElementById('omcModal').hidden));
  await click('#omcSend [data-ocall="open"]'); await p.waitForTimeout(300);
  ok('開き直すと書きかけが戻る', (await p.inputValue('#oclDec')) === '書類は明日送る' && /書きかけ/.test(await txt('#oclBody .ocl-restored') || ''));
  await click('#oclSave'); await p.waitForTimeout(600);
  ok('次にやることが無ければメモだけ（作業は増えない）', await p.evaluate(() => { const n = window.__db.ops_chat.filter(r => r.kind === 'note'); const s = JSON.parse(window.__db.quote_presets.find(x => x.id === 'B1').data.fields['qf-ops']).s; return n.length === 2 && /決まったこと：書類は明日送る$/.test(n[1].body) && s.filter(x => x.ph).length === 1; }));
  ok('残すとすぐチャットに出る', await p.evaluate(() => [...document.querySelectorAll('#omcIdx .omc-ix.is-note')].length === 2));
  ok('書きかけは消える', await p.evaluate(() => !JSON.parse(localStorage.getItem('opsCallDraft_v1') || '{}')['q:B1']));
  await p.evaluate(() => { const b = document.querySelector('#omcModal [data-omc="close"]'); b && b.click(); }); await p.waitForTimeout(200);

  // ⑤ 受注前の見積：作業カードは作らず、メモだけ
  await p.evaluate(() => window.OpsCall.open('q:B3', '下書き案件')); await p.waitForTimeout(300);
  await setVal('#oclNext', '見積を出し直す'); await p.waitForTimeout(100);
  ok('受注前の見積は「作業カードが無いので、メモだけ」', /メモだけ残ります/.test(await txt('#oclNextOpt') || '') && !(await p.$('#oclNextOpt input[data-f="card"]')), await txt('#oclNextOpt'));
  await click('#oclSave'); await p.waitForTimeout(600);
  ok('受注前の見積でもメモは残る（作業カードの行なし）', await p.evaluate(() => { const n = window.__db.ops_chat.find(r => r.target === 'q:B3'); return !!n && /次にやること：見積を出し直す/.test(n.body) && !/作業カード：/.test(n.body); }));

  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();
  await b.close(); srv.close();
  console.log(fails ? '\n❌ NG ' + fails + ' 件' : '\n✅ すべて OK');
  process.exit(fails ? 1 : 0);
})();
