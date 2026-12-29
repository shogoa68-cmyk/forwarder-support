// ✉️ 進行管理：案件のメールアドレスと「💬 案件のチャット」（ops-mail.js・メール連携 第 1 段）
//   node scripts/design-tests/ops-mail-test.js   （CLASSIC=1 で現行／W=390 でスマホ幅）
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

  const { ctx, p, errs } = await open();
  const click = (sel) => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  const txt = sel => p.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
  const db = () => p.evaluate(() => window.__db);

  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  ok('案件の画面に［💬 メール・チャット］のタブ（Design 63）', /メール・チャット/.test(await txt('#opmTabs [data-v="mail"]') || ''), await txt('#opmTabs [data-v="mail"]'));
  ok('チャットの帯・右の列の箱は無くした（タブ 1 つに・Design 63）', await p.evaluate(() => !document.querySelector('#opmModal .opm-side .opm-sbox-mail')));
  ok('まだ何もない案件はタブに件数を出さない', await p.evaluate(() => { const n = document.querySelector('#opmTabs [data-v="mail"] .opm-tab-n'); return !n || !/[1-9]/.test(n.textContent); }));

  await click('#opmTabs [data-v="mail"]'); await p.waitForTimeout(400);
  ok('タブを押すとチャットが案件の画面の中に出る（窓を重ねない・Design 63）', await p.evaluate(() => { const m = document.getElementById('omcModal'); return !!m && !m.hidden && m.classList.contains('is-dock') && !!m.closest('#opmModal'); }));
  ok('案件の画面の中でも広く出る（細い引き出しにしない）', await p.evaluate(() => { const b = document.querySelector('#omcModal .omc-box').getBoundingClientRect(); return innerWidth < 760 || (b.width > 600 || Math.abs((b.left + b.right) / 2 - innerWidth / 2) < 4); }),
    await p.evaluate(() => { const b = document.querySelector('#omcModal .omc-box').getBoundingClientRect(); return [b.left, b.width, innerWidth]; }));
  ok('見出しに案件名', /輸出FCL案件/.test(await txt('#omcSub') || ''), await txt('#omcSub'));
  ok('見出しに基幹 REF#（まだ無い案件は「REF# 未入力」・件名には混ぜない）', /REF# 未入力/.test(await txt('#omcRef') || '') && !/REF#/.test(await txt('#omcSub') || ''), await txt('#omcRef'));
  ok('アドレスが無ければ［✉️ アドレスを発行］', !!(await p.$('#omcAddr [data-omc="issue"]')));
  ok('空のときの案内（📭 まだメールはありません）', /まだメールはありません/.test(await txt('#omcList') || ''), await txt('#omcList'));

  // ドメイン未設定で発行 → 準備中（本番の設定はドメイン入りなので、試験では空にする）
  await p.evaluate(() => { window.CLOUD_CONFIG.opsMailDomain = ''; });
  await click('#omcAddr [data-omc="issue"]'); await p.waitForTimeout(400);
  let d = await db();
  ok('発行すると表 ops_mailboxes に案件の行（合言葉はサーバー）', (d.ops_mailboxes || []).length === 1 && d.ops_mailboxes[0].target === 'q:B1' && !('token' in (await p.evaluate(() => window.__writes.filter(w => w.t === 'ops_mailboxes')[0].payload))), d.ops_mailboxes);
  ok('ドメインが未設定なら「アドレスの準備中」', /準備中/.test(await txt('#omcAddr') || ''), await txt('#omcAddr'));

  // ドメインを設定して開き直す
  await p.evaluate(() => { window.CLOUD_CONFIG.opsMailDomain = 'fwd-mail.com'; });
  await click('#opmTabs [data-v="work"]'); await p.waitForTimeout(200);
  await click('#opmTabs [data-v="mail"]'); await p.waitForTimeout(400);
  ok('アドレス c-<合言葉>@<ドメイン> を表示', (await txt('#omcAddrV')) === 'c-k7f3q9x2ab@fwd-mail.com', await txt('#omcAddrV'));
  ok('［📋 コピー］と［止める］', !!(await p.$('#omcAddr [data-omc="copy"]')) && !!(await p.$('#omcCfg [data-omc="active"][data-v="0"]')));
  await click('#omcAddr [data-omc="copy"]'); await p.waitForTimeout(200);
  ok('コピーすると「コピーしました」', /コピーしました/.test(await txt('#omcAddr') || ''));
  ok('AI：案件ごとの［この案件は AI に読ませない］', /AI が読みます/.test(await txt('#omcCfg .omc-aioff') || '') && !!(await p.$('#omcCfg [data-omc="aioff"][data-v="1"]')), await txt('#omcCfg .omc-aioff'));
  await click('#omcCfg [data-omc="aioff"]'); await p.waitForTimeout(400);
  ok('AI：押すと ai_off を保存し「🔒 AI に読ませていません」', (await db()).ops_mailboxes[0].ai_off === true && /AI に読ませていません/.test(await txt('#omcCfg .omc-aioff') || ''), await txt('#omcCfg .omc-aioff'));
  await click('#omcCfg [data-omc="aioff"]'); await p.waitForTimeout(400);
  ok('AI：［AI に読ませる］で元に戻る', (await db()).ops_mailboxes[0].ai_off === false);

  // 書き込み
  await p.fill('#omcIn', 'お客様に電話で確認済み'); await click('#omcSend [data-omc="send"]'); await p.waitForTimeout(400);
  d = await db();
  ok('書き込みは表 ops_chat に note で入る', (d.ops_chat || []).some(r => r.kind === 'note' && r.body === 'お客様に電話で確認済み' && r.target === 'q:B1'), d.ops_chat);
  ok('書き込みが一覧に出て、入力欄は空に', /お客様に電話で確認済み/.test(await txt('#omcList') || '') && (await p.inputValue('#omcIn')) === '');
  ok('自分の書き込みには ✕', !!(await p.$('#omcList .omc-m.is-note.is-mine .omc-del')));
  await p.fill('#omcIn', '   '); await click('#omcSend [data-omc="send"]'); await p.waitForTimeout(200);
  ok('空の書き込みは送らない', (await db()).ops_chat.length === 1);

  // メールが届いた（Realtime）
  const mail = (id, from, known, extra) => Object.assign({ id, target: 'q:B1', kind: 'mail', body: 'ブッキング確定しました。\nhttps://example.com/bk', created_by: from, created_at: new Date().toISOString(),
    mail: { from, name: '山田', to: ['tanaka@x.com', 'c-k7f3q9x2ab@fwd-mail.com'], cc: [], subject: 'Re: ブッキング', date: '2026-12-09T01:00:00.000Z', quoted: '2026年12月8日 田中 <t@x>:\n> 前のメール', files: [{ n: 'inv.pdf', s: 2048, t: 'application/pdf', p: 'q_B1/202612/u/1_inv.pdf' }], skipped: [{ n: 'big.zip', why: 'large' }], known } }, extra || {});
  await p.evaluate(m => { window.__db.ops_chat.push(m); (window.__rt || []).forEach(r => r.cb({ new: m })); }, mail('M1', 'yamada@cust.jp', true));
  await p.waitForTimeout(300);
  ok('届いたメールがすぐ一覧に出る（Realtime）', /ブッキング確定しました/.test(await txt('#omcList') || ''));
  // 新しい順（最新が上・2026-12 ユーザーの要望）。書く欄は一覧の上
  ok('並び：新しい順（届いたメールが先頭・前の書き込みはその下）', await p.evaluate(() => { const a = [...document.querySelectorAll('#omcList .omc-m')]; return a.length === 2 && a[0].classList.contains('is-mail') && a[1].classList.contains('is-note'); }));
  ok('並び：書く欄は一覧の上', await p.evaluate(() => !!(document.getElementById('omcSend').compareDocumentPosition(document.getElementById('omcList')) & Node.DOCUMENT_POSITION_FOLLOWING)));
  ok('一覧は外へスクロールを逃がさない（overscroll-behavior: contain）', await p.evaluate(() => getComputedStyle(document.getElementById('omcList')).overscrollBehaviorY === 'contain'));
  ok('差出人・件名・宛先（案件のアドレスは出さない）', await p.evaluate(() => { const m = document.querySelector('#omcList .omc-m.is-mail'); return /山田/.test(m.querySelector('.omc-who').textContent) && /Re: ブッキング/.test(m.querySelector('.omc-subj').textContent) && !/c-k7f3q9x2ab/.test(m.querySelector('.omc-flow').textContent); }));
  // 誰から → 誰宛（2026-12）：差出人の札 → 宛先の札（自社の人は名簿の名前）・向きの札
  ok('誰から→誰宛：差出人の札 → 宛先（自社：田中）の札と「📥 社外から」', await p.evaluate(() => { const f = document.querySelector('#omcList .omc-m.is-mail .omc-flow'); if (!f) return false; const ch = [...f.querySelectorAll('.omc-fc')]; return ch.length === 2 && ch[0].classList.contains('is-from') && /→/.test(f.querySelector('.omc-arrow').textContent) && /自社：田中/.test(ch[1].textContent) && ch[1].classList.contains('is-team') && /社外から/.test(f.querySelector('.omc-dir').textContent); }), await txt('#omcList .omc-m.is-mail .omc-flow'));
  ok('誰から→誰宛：「宛先：」の文字の行は出さない（札に置き換え）', !(await p.$('#omcList .omc-m.is-mail .omc-cc')));
  ok('本文の URL はリンク', !!(await p.$('#omcList .omc-m.is-mail .omc-body a[href="https://example.com/bk"]')));
  ok('引用は畳んで始まる', !(await p.$('#omcList .omc-quoted')) && /引用を表示/.test(await txt('#omcList .omc-q-tog') || ''));
  await click('#omcList [data-omc="quote"]'); await p.waitForTimeout(150);
  ok('押すと引用が出る', /前のメール/.test(await txt('#omcList .omc-quoted') || ''));
  ok('添付は名前と大きさ・保存しなかったものは理由', /inv\.pdf/.test(await txt('#omcList .omc-files') || '') && /大きすぎて/.test(await txt('#omcList .omc-files .is-skip') || ''));
  await click('#omcList [data-omc="file"]'); await p.waitForTimeout(300);
  ok('添付を押すと期限つきの URL を作って開く', await p.evaluate(() => (window.__signed || []).some(s => s.path === 'q_B1/202612/u/1_inv.pdf')));
  ok('知っている差出人には「未確認」の印なし', !(await p.$('#omcList .omc-m.is-mail.is-unk')));
  ok('メールには ✕（消す）が無い', !(await p.$('#omcList .omc-m.is-mail .omc-del')));

  await p.evaluate(m => { window.__db.ops_chat.push(m); (window.__rt || []).forEach(r => r.cb({ new: m })); }, mail('M2', 'evil@bad.jp', false, { body: '至急ご確認ください' }));
  await p.waitForTimeout(300);
  ok('知らない差出人は「❓ だれか分かりません」と注意', /だれか分かりません/.test(await txt('#omcList .omc-m.is-unk .omc-wc') || '') && /だれから届いたか分かりません/.test(await txt('#omcList .omc-m.is-unk .omc-unk') || ''));
  await p.evaluate(m => { (window.__rt || []).forEach(r => r.cb({ new: m })); }, mail('M2', 'evil@bad.jp', false));
  await p.waitForTimeout(200);
  ok('同じ行が二度届いても 1 つだけ', (await p.$$('#omcList .omc-m.is-mail')).length === 2);
  await p.evaluate(m => { (window.__rt || []).forEach(r => r.cb({ new: m })); }, mail('X9', 'a@b.jp', true, { target: 'q:B2' }));
  await p.waitForTimeout(200);
  ok('ほかの案件の行は出さない', (await p.$$('#omcList .omc-m.is-mail')).length === 2);

  // 7 日を過ぎた添付は押せない・既出の引用は保存していない旨
  await p.evaluate(m => { window.__db.ops_chat.push(m); (window.__rt || []).forEach(r => r.cb({ new: m })); },
    mail('M5', 'yamada@cust.jp', true, { created_at: new Date(Date.now() - 8 * 864e5).toISOString() }));
  await p.waitForTimeout(250);
  ok('7 日を過ぎた添付は「保存期間が過ぎた」・押せない', await p.evaluate(() => { const li = document.querySelector('#omcList .omc-m[data-id="M5"] .omc-files li.is-gone'); return !!li && /保存期間（7 日）/.test(li.textContent) && !li.querySelector('[data-omc="file"]'); }));
  await p.evaluate(m => { window.__db.ops_chat.push(m); (window.__rt || []).forEach(r => r.cb({ new: m })); },
    (() => { const m = mail('M6', 'yamada@cust.jp', true, { files_gone: true }); m.mail.quoted = ''; m.mail.qdrop = true; return m; })());
  await p.waitForTimeout(250);
  ok('消した印（files_gone）があれば、新しくても押せない', await p.evaluate(() => !!document.querySelector('#omcList .omc-m[data-id="M6"] .omc-files li.is-gone')));
  ok('既出の引用は「保存していません」と出す（引用のボタンなし）', await p.evaluate(() => { const m = document.querySelector('#omcList .omc-m[data-id="M6"]'); return /保存していません/.test(m.querySelector('.omc-qdrop').textContent) && !m.querySelector('[data-omc="quote"]'); }));
  ok('新しいメールの添付は押せるまま', !!(await p.$('#omcList .omc-m[data-id="M1"] [data-omc="file"]')));

  // 信頼する（確認の画面で OK）
  await click('#omcList .omc-m.is-unk [data-omc="trust"]'); await p.waitForTimeout(300);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /信頼する/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(400);
  d = await db();
  ok('信頼するとアドレスに trusted が入り、印が消える', JSON.stringify(d.ops_mailboxes[0].trusted) === '["evil@bad.jp"]' && !(await p.$('#omcList .omc-m.is-unk')), d.ops_mailboxes[0].trusted);

  // ---------- 📤 チャットからメールを送る（ops-mail-send・2026-12） ----------
  await p.evaluate(() => {
    window.__sendReq = []; window.__sendReply = null; const of = window.fetch;
    window.fetch = async (u, init) => {
      if (!String(u).includes('/functions/v1/ops-mail-send')) return of(u, init);
      const b = JSON.parse(init.body); window.__sendReq.push(b);
      if (window.__sendReply) return new Response(JSON.stringify(window.__sendReply.body), { status: window.__sendReply.status });
      const row = { id: 'S' + window.__sendReq.length, target: b.target, kind: 'sent', body: b.body, created_by: 'me@x.com', created_at: new Date().toISOString(), mail: Object.assign({ from: 'jibun@fwd-mail.com', name: '自分（JCT）', to: b.to, cc: b.cc, subject: b.subject, n: b.to.length + b.cc.length, foot: '――\n署名テスト' }, b.files ? { files: b.files.map((f, i) => ({ n: f.n || 'inv.pdf', s: 10, t: 'application/pdf', p: f.p || 'out/q_B1/x/' + i })) } : {}, b.quote ? { quoted: '2026年12月13日(日) 10:00 山田 <yamada@cust.jp>:\n> 元の本文' } : {}, b.html ? { html: b.html } : {}, b.bcc ? { bcc: b.bcc } : {}) };
      return new Response(JSON.stringify({ ok: true, row, left: { mine: 39, team: 89 } }), { status: 200 });
    };
  });
  ok('送信：［✉ メールを送る］が出る（アドレスあり・受け取り中）', await p.evaluate(() => { const b = document.querySelector('#omcNewBtn'); return !!b && !b.hidden; }));
  ok('送信：届いたメールに［↩ このメールに返信］', !!(await p.$('#omcList .omc-m[data-id="M1"] [data-omc="reply"]')));
  await click('#omcNewBtn'); await p.waitForTimeout(300);
  ok('送信：送信用の名前が無いと、先に名前を決める欄', !!(await p.$('#omcComp #omcSName')) && /@fwd-mail\.com/.test(await txt('#omcComp .omc-sloc') || ''), await txt('#omcComp'));
  await p.fill('#omcSName', '自分（JCT）'); await p.fill('#omcSLocal', 'jibun'); await click('#omcComp [data-omc="ssave"]'); await p.waitForTimeout(400);
  d = await db();
  ok('送信：名前は ops_mail_senders に保存（自分のログインのメール）', (d.ops_mail_senders || []).some(r => r.email === 'me@x.com' && r.local === 'jibun' && r.name === '自分（JCT）'), d.ops_mail_senders);
  ok('送信：送信元と「返事はこのチャットに」が出る', /自分（JCT）/.test(await txt('#omcComp .omc-from') || '') && /jibun@fwd-mail\.com/.test(await txt('#omcComp .omc-from') || '') && /このチャットに並びます/.test(await txt('#omcComp .omc-from') || ''));
  await click('#omcComp [data-omc="csend"]'); await p.waitForTimeout(200);
  ok('送信：宛先が空なら送らずに案内', /宛先を入れてください/.test(await txt('#omcComp .omc-comp-err') || '') && (await p.evaluate(() => window.__sendReq.length)) === 0);
  await click('#omcList .omc-m[data-id="M1"] [data-omc="reply"]'); await p.waitForTimeout(300);
  ok('送信：返信は宛先・件名が入る', (await chipVal(p, 'to')) === 'yamada@cust.jp' && (await p.inputValue('#omcComp [data-cf="subject"]')) === 'Re: ブッキング');
  ok('送信：宛先の候補にチャットの社外のアドレス（自分たちのドメインは出さない）', await p.evaluate(() => { const v = [...document.querySelectorAll('#omcAddrList option')].map(o => o.value); return v.includes('yamada@cust.jp') && !v.some(x => /fwd-mail\.com$/.test(x)); }));
  ok('引用：返信では「前のメールを引用する」が最初からオン', await p.evaluate(() => { const c = document.getElementById('omcQuote'); return !!c && c.checked; }) && /「&gt;」付き|「>」付き/.test(await txt('#omcComp .omc-qopt') || ''), await txt('#omcComp .omc-qopt'));
  ok('引用：書く欄の下に元のメッセージ（差出人・件名・本文）を灰色で見せる', /元のメッセージ/.test(await txt('#omcComp .omc-qv') || '') && /差出人: 山田 <yamada@cust\.jp>/.test(await txt('#omcComp .omc-qv') || '') && /件名: (Re: )?ブッキング/.test(await txt('#omcComp .omc-qv') || ''), await txt('#omcComp .omc-qv'));
  await p.fill('#omcComp [data-cf="body"]', 'ご連絡ありがとうございます。'); await click('#omcComp [data-omc="csend"]'); await p.waitForTimeout(300);
  ok('送信：送る前に確認（取り消せない旨）', /このメールを送りますか/.test(await txt('.confirm-overlay') || '') && /取り消せません/.test(await txt('.confirm-overlay') || ''), await txt('.confirm-overlay'));
  ok('引用：送る前の確認に「前のメールの引用を付けます」', /前のメールの引用を付けます/.test(await txt('.confirm-overlay') || ''), await txt('.confirm-overlay'));
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /送信する/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(500);
  const sr = await p.evaluate(() => window.__sendReq[0]);
  ok('送信：関数に案件・宛先・件名・本文・返信元を渡す', sr && sr.target === 'q:B1' && JSON.stringify(sr.to) === '["yamada@cust.jp"]' && sr.re === 'M1' && sr.body === 'ご連絡ありがとうございます。', sr);
  ok('送信：送ったメールが「📤 送信」で並び、欄は閉じる', /が送信/.test(await txt('#omcList .omc-m.is-sent') || '') && await p.evaluate(() => { const f = document.querySelector('#omcList .omc-m.is-sent .omc-flow'); return !!f && [...f.querySelectorAll('.omc-fc')].some(c => c.title === 'yamada@cust.jp') && /自社から/.test(f.querySelector('.omc-dir').textContent) && f.querySelector('.omc-fc.is-from').classList.contains('is-team'); }) && (await p.evaluate(() => document.getElementById('omcComp').hidden)), await txt('#omcList .omc-m.is-sent'));
  ok('送信：送ったメールには ✕（消す）が無い', !(await p.$('#omcList .omc-m.is-sent .omc-del')));
  ok('引用：関数に quote:true を渡す', sr && sr.quote === true, sr);
  ok('引用：送ったメールに「↩ 付けた前のメールの引用」（畳んで・本文は汚さない）', /付けた前のメールの引用/.test(await txt('#omcList .omc-m.is-sent .omc-q-sent summary') || '') && !(await p.evaluate(() => document.querySelector('#omcList .omc-m.is-sent .omc-q-sent').open)) && !/元の本文/.test(await p.evaluate(() => document.querySelector('#omcList .omc-m.is-sent .omc-body') ? document.querySelector('#omcList .omc-m.is-sent .omc-body').textContent : '')));
  await click('#omcList .omc-m[data-id="M1"] [data-omc="reply"]'); await p.waitForTimeout(300);
  await p.click('#omcQuote'); await p.waitForTimeout(150);
  ok('引用：チェックを外すと説明が消える', await p.evaluate(() => !document.getElementById('omcQuote').checked) && !(await p.$('#omcComp .omc-q-pv')));
  await p.fill('#omcComp [data-cf="body"]', '引用なし'); await click('#omcComp [data-omc="csend"]'); await p.waitForTimeout(300);
  ok('引用：外したら確認にも出さない', !/前のメールの引用/.test(await txt('.confirm-overlay') || ''));
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /送信する/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(500);
  { const r = await p.evaluate(() => window.__sendReq[window.__sendReq.length - 1]); ok('引用：外したら quote を渡さない', r && r.body === '引用なし' && r.quote === undefined, r); }
  // ✍ 書く欄を Outlook に近づける（2026-12）：書式の帯・札・BCC・転送・ショートカット・自動の下書き
  {
    await click('#omcList .omc-m[data-id="M1"] [data-omc="reply"]'); await p.waitForTimeout(300);
    ok('書式：道具の帯（太字・文字の色・箇条書き・リンク）と本文の欄', !!(await p.$('#omcComp .omc-tb [data-c="bold"]')) && !!(await p.$('#omcComp .omc-tb [data-p="color"]')) && !!(await p.$('#omcComp .omc-tb [data-c="insertUnorderedList"]')) && !!(await p.$('#omcComp .omc-tb [data-c="link"]')) && await p.evaluate(() => document.querySelector('#omcComp .omc-ed').isContentEditable));
    await p.click('#omcComp .omc-ed'); await p.keyboard.type('よろしく'); await p.keyboard.press('Shift+Home');
    await p.click('#omcComp .omc-tb [data-c="bold"]'); await p.waitForTimeout(100);
    ok('書式：選んで［B］で太字・ボタンが押された見た目', /<b>よろしく<\/b>|font-weight: ?bold/.test(await p.evaluate(() => document.querySelector('#omcComp .omc-ed').innerHTML)) && await p.evaluate(() => document.querySelector('#omcComp .omc-tb [data-c="bold"]').classList.contains('is-on')), await p.evaluate(() => document.querySelector('#omcComp .omc-ed').innerHTML));
    await p.keyboard.press('End');
    await p.evaluate(() => { const ed = document.querySelector('#omcComp .omc-ed'); const dt = new DataTransfer(); dt.setData('text/html', '<table><tr><td onclick="x()">A</td><td>B</td></tr></table><img src="x" onerror="alert(1)"><script>alert(2)</script>'); ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
    await p.waitForTimeout(150);
    { const h = await p.evaluate(() => document.querySelector('#omcComp .omc-ed').innerHTML);
      ok('貼り付け：表はそのまま・画像・スクリプト・onclick は外す', /<table/.test(h) && />A<\/td>/.test(h) && !/onclick|onerror|<img|<script/.test(h), h); }
    await click('#omcComp [data-omc="bcctog"]'); await p.waitForTimeout(150);
    await p.fill('#omcComp [data-cfq="bcc"]', 'boss@x.com;'); await p.waitForTimeout(100);
    if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, 'editor-reply' + (W < 760 ? '-phone' : '') + '.png') });   // 画面の写真（SHOT=フォルダ）
    ok('BCC：［BCC］で欄が出て、「;」で札になる', (await chipVal(p, 'bcc')) === 'boss@x.com' && (await p.inputValue('#omcComp [data-cfq="bcc"]')) === '');
    await p.fill('#omcComp [data-cfq="cc"]', 'Tanaka <TANAKA@x.com>'); await p.press('#omcComp [data-cfq="cc"]', 'Enter');
    ok('札：Enter で札にする', /TANAKA@x\.com|tanaka@x\.com/i.test(await chipVal(p, 'cc')), await chipVal(p, 'cc'));
    await p.fill('#omcComp [data-cfq="cc"]', 'わるい'); await p.press('#omcComp [data-cfq="cc"]', 'Enter');
    ok('札：形のおかしいアドレスは赤い札', !!(await p.$('#omcComp [data-chips="cc"] .omc-chip.is-bad')));
    await p.focus('#omcComp [data-cfq="cc"]'); await p.keyboard.press('Backspace'); await p.waitForTimeout(80);
    ok('札：空の欄で Backspace を押すと最後の札を直せる', (await p.inputValue('#omcComp [data-cfq="cc"]')) === 'わるい' && !(await p.$('#omcComp [data-chips="cc"] .omc-chip.is-bad')), [await p.inputValue('#omcComp [data-cfq="cc"]'), await chipVal(p, 'cc')]);
    await p.fill('#omcComp [data-cfq="cc"]', '');
    await p.focus('#omcComp .omc-ed'); await p.keyboard.press('Control+Enter'); await p.waitForTimeout(300);
    ok('ショートカット：Ctrl＋Enter で送る前の確認（BCC も出る）', /BCC：boss@x\.com/.test(await txt('.confirm-overlay') || ''), await txt('.confirm-overlay'));
    await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /送信する/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(500);
    { const r = await p.evaluate(() => window.__sendReq[window.__sendReq.length - 1]);
      ok('書式：送ったメールはチャットでも書式のまま・BCC も出す', await p.evaluate(() => [...document.querySelectorAll('#omcList .omc-m.is-sent')].some(li => li.querySelector('.omc-body.is-html table') && /BCC：boss@x\.com/.test(li.textContent))));
      ok('書式：関数に bcc・html（きれいにしたもの）・文字だけの本文を渡す', r && JSON.stringify(r.bcc) === '["boss@x.com"]' && /<b>よろしく<\/b>|font-weight/.test(r.html || '') && /<table/.test(r.html || '') && /^よろしく/.test(r.body) && /A\tB/.test(r.body), r); }
    // ➡ 転送
    ok('転送：届いたメールに［➡ 転送］', !!(await p.$('#omcList .omc-m[data-id="M2"] [data-omc="fwd"]')));
    await click('#omcList .omc-m[data-id="M2"] [data-omc="fwd"]'); await p.waitForTimeout(300);
    if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, 'editor-forward' + (W < 760 ? '-phone' : '') + '.png') });
    ok('転送：宛先は空・件名は FW:・本文に元のメール・届いた添付を最初から付ける', (await chipVal(p, 'to')) === '' && /^FW: /.test(await p.inputValue('#omcComp [data-cf="subject"]')) && /Original Message/.test(await txt('#omcComp .omc-ed') || '') && /差出人:/.test(await txt('#omcComp .omc-ed') || '') && /inv\.pdf/.test(await txt('#omcComp .omc-att-list') || '') && /転送を書く/.test(await txt('#omcComp .omc-comp-h') || ''), [await p.inputValue('#omcComp [data-cf="subject"]'), await txt('#omcComp .omc-att-list')]);
    // ⤢ 広げる・Esc で下書きを残して閉じる・自動の下書き
    await click('#omcComp [data-omc="cmax"]'); await p.waitForTimeout(100);
    ok('広げる：［⤢ 広げる］で書く欄が画面いっぱい', await p.evaluate(() => { const c = document.getElementById('omcComp'); return c.classList.contains('is-max') && getComputedStyle(c).position === 'fixed'; }));
    await p.focus('#omcComp [data-cf="subject"]'); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ok('Esc：書く欄だけ閉じる（チャットは開いたまま・下書きを残す）', await p.evaluate(() => document.getElementById('omcComp').hidden && !document.getElementById('omcModal').hidden));
    ok('自動の下書き：この端末に残す', await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('omcDrafts_v1') || '{}')['q:B1']; return !!d && d.k === 'f:M2'; }));
    await click('#omcList .omc-m[data-id="M2"] [data-omc="fwd"]'); await p.waitForTimeout(250);
    ok('自動の下書き：もう一度［➡ 転送］で続きから', /^FW: /.test(await p.inputValue('#omcComp [data-cf="subject"]')) && /Original Message/.test(await txt('#omcComp .omc-ed') || ''));
    await click('#omcComp [data-omc="ccancel"]'); await p.waitForTimeout(150);
    ok('自動の下書き：✕（捨てる）で消える', await p.evaluate(() => !JSON.parse(localStorage.getItem('omcDrafts_v1') || '{}')['q:B1']));
  }
  { const n = await p.evaluate(() => window.__sendReq.length); await click('#omcNewBtn'); await p.waitForTimeout(250);
    ok('引用：新しく書くメールには引用の欄が無い', !(await p.$('#omcComp #omcQuote'))); await click('#omcComp [data-omc="ccancel"]'); await p.waitForTimeout(150); void n; }
  await p.evaluate(() => { window.__sendReply = { status: 502, body: { ok: false, error: 'domain_unverified' } }; });
  await click('#omcNewBtn'); await p.waitForTimeout(250);
  await setAddr(p, 'to', 'sato@cust2.jp'); await p.fill('#omcComp [data-cf="subject"]', 'お見積'); await p.fill('#omcComp [data-cf="body"]', '本文');
  await click('#omcComp [data-omc="csend"]'); await p.waitForTimeout(250);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /送信する/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(500);
  ok('送信：失敗したら理由を日本語で（入力は残す）', /送信用ドメインの確認/.test(await txt('#omcComp .omc-comp-err') || '') && (await chipVal(p, 'to')) === 'sato@cust2.jp', await txt('#omcComp .omc-comp-err'));
  await click('#omcComp [data-omc="ccancel"]'); await p.waitForTimeout(150);
  ok('送信：［やめる］で閉じる', await p.evaluate(() => document.getElementById('omcComp').hidden));
  // ↩↩ 全員に返信（Outlook と同じ）
  ok('全員に返信：ほかの宛先がいるメールに［↩↩ 全員に返信］', !!(await p.$('#omcList .omc-m[data-id="M1"] [data-omc="replyall"]')));
  await click('#omcList .omc-m[data-id="M1"] [data-omc="replyall"]'); await p.waitForTimeout(300);
  ok('全員に返信：差出人は宛先、ほかの人は CC（案件のアドレスは外す）', (await chipVal(p, 'to')) === 'yamada@cust.jp' && (await chipVal(p, 'cc')) === 'tanaka@x.com' && /全員に返信を書く/.test(await txt('#omcComp .omc-comp-h') || ''), await chipVal(p, 'cc'));
  ok('全員に返信：宛先・CC を札で出す', /yamada@cust\.jp/.test(await txt('#omcComp [data-chips="to"]') || '') && /tanaka@x\.com/.test(await txt('#omcComp [data-chips="cc"]') || ''), await txt('#omcComp .omc-cfs'));
  await click('#omcComp [data-omc="ccancel"]'); await p.waitForTimeout(150);
  { const r = await p.evaluate(() => window.opsReplyAll({ from: 'A@cust.jp', to: ['c-k7f3q9x2ab@fwd-mail.com', 'me@x.com', 'b@cust.jp', 'jibun@fwd-mail.com'], cc: ['B@cust.jp', 'c@sv.jp', 'boss@jctyo.co.jp', 'd@sv.jp'] }, { domain: 'fwd-mail.com', self: ['me@x.com', 'boss@jctyo.co.jp'], max: 3 }));
    ok('全員に返信：自分・自分の会社アドレス・受け取り用ドメイン・重なりを外し、上限を超えたら外した数', JSON.stringify(r) === JSON.stringify({ to: ['a@cust.jp'], cc: ['b@cust.jp', 'c@sv.jp'], cut: 1 }), r); }
  { const r = await p.evaluate(() => window.opsReplyAll({ from: 'a@cust.jp', to: ['c-k7f3q9x2ab@fwd-mail.com'], cc: [] }, { domain: 'fwd-mail.com', self: ['me@x.com'] }));
    ok('全員に返信：ほかの人がいなければ CC は空（ボタンも出さない）', r.cc.length === 0); }

  // 🏢 受け取った人が不審に思わないように（会社名・署名と案内文・本人の会社アドレスを CC・2026-12）
  ok('会社名：送ったメールの署名・案内文は畳んで出す', /署名・案内文/.test(await txt('#omcList .omc-m.is-sent .omc-foot-pv summary') || '') && !(await p.evaluate(() => document.querySelector('#omcList .omc-m.is-sent .omc-foot-pv').open)));
  await click('#omcNewBtn'); await p.waitForTimeout(250);
  ok('会社名：まだ決まっていないと案内（会社名・会社のアドレス）', /会社名がまだ決まっていません/.test(await txt('#omcComp .omc-from') || '') && /会社のメールアドレス/.test(await txt('#omcComp .omc-from') || ''), await txt('#omcComp .omc-from'));
  await click('#omcComp [data-omc="bedit"]'); await p.waitForTimeout(200);
  ok('会社名：［🏢 会社名・署名］で設定の欄（既定の文が見本に出る）', !!(await p.$('#omcBCo')) && /案件連絡用アドレス/.test(await p.getAttribute('#omcBFoot', 'placeholder') || ''));
  await p.fill('#omcBCo', '株式会社テスト'); await click('#omcComp [data-omc="bsave"]'); await p.waitForTimeout(400);
  { const br = await p.evaluate(() => (window.__db.app_settings || []).filter(x => x.key === 'mail_brand').pop());
    ok('会社名：チームの設定 mail_brand に保存（署名・CC は既定でオン）', br && br.value.company === '株式会社テスト' && br.value.sig === true && br.value.cc === true && br.value.footer === '', br); }
  ok('会社名：送信元の名前に会社名・署名の見本', /自分（JCT）（株式会社テスト）/.test(await txt('#omcComp .omc-from b') || '') && /株式会社テスト/.test(await p.evaluate(() => document.querySelector('#omcComp .omc-foot-pv pre').textContent)), await txt('#omcComp .omc-from'));
  await click('#omcComp [data-omc="sedit"][data-v="1"]'); await p.waitForTimeout(200);
  await p.fill('#omcSCc', 'fwd@fwd-mail.com'); await click('#omcComp [data-omc="ssave"]'); await p.waitForTimeout(300);
  ok('会社のアドレス：受け取り用のドメインは使えない', !((await db()).ops_mail_senders || []).some(r => r.cc_addr));
  await p.fill('#omcSCc', ' Jibun@JCTYO.co.jp '); await click('#omcComp [data-omc="ssave"]'); await p.waitForTimeout(400);
  ok('会社のアドレス：送信用の名前と一緒に保存', ((await db()).ops_mail_senders || []).some(r => r.email === 'me@x.com' && r.cc_addr === 'jibun@jctyo.co.jp'), (await db()).ops_mail_senders);
  ok('会社のアドレス：自動で CC に入ると出る・署名に会社のアドレス', /＋ CC：jibun@jctyo\.co\.jp（自動）/.test(await txt('#omcComp .omc-from') || '') && /jibun@jctyo\.co\.jp/.test(await p.evaluate(() => document.querySelector('#omcComp .omc-foot-pv pre').textContent)) && !/会社名がまだ/.test(await txt('#omcComp .omc-from') || ''), await txt('#omcComp .omc-from'));
  // 🌐 署名・引用の言葉［日本語｜English］（2026-12）
  ok('英語：書く欄に［日本語｜English］・自動で日本語（届いたメールが日本語）', /日本語/.test(await txt('#omcComp .omc-lang') || '') && await p.evaluate(() => document.querySelector('#omcComp .omc-lang [data-v="ja"]').classList.contains('is-on')) && /自動：この案件に届いたメールが日本語/.test(await txt('#omcComp .omc-lang') || ''), await txt('#omcComp .omc-lang'));
  await click('#omcComp [data-omc="lang"][data-v="en"]'); await p.waitForTimeout(150);
  ok('英語：［English］で署名の見本が英語・送信元は半角のかっこ', /This email is sent from the project mailbox of 株式会社テスト/.test(await p.evaluate(() => document.querySelector('#omcComp .omc-foot-pv pre').textContent)) && /自分（JCT） \(株式会社テスト\)/.test(await txt('#omcComp .omc-from b') || '') && !/自動：/.test(await txt('#omcComp .omc-lang') || ''), [await txt('#omcComp .omc-from b'), await txt('#omcComp .omc-lang')]);
  await click('#omcComp [data-omc="bedit"]'); await p.waitForTimeout(200);
  await p.evaluate(() => { const d = document.querySelector('#omcComp .omc-ben'); if (d) d.open = true; });
  await p.fill('#omcBCoEn', 'Test Co., Ltd.'); await click('#omcComp [data-omc="bsave"]'); await p.waitForTimeout(400);
  { const br = await p.evaluate(() => (window.__db.app_settings || []).filter(x => x.key === 'mail_brand').pop());
    ok('英語：英語の会社名を mail_brand に保存（英語のひな形は空なら入れない）', br && br.value.companyEn === 'Test Co., Ltd.' && !('footerEn' in br.value) && br.value.company === '株式会社テスト', br); }
  // 📥 送ったメールの写し（BCC）をチームのバックアップへ（2026-12）
  // （偽物の DB は upsert で行を足すので、開き直す前に最後の 1 行だけ残す＝本物は key で 1 行）
  await p.evaluate(() => { const a = window.__db.app_settings || [], last = a.filter(x => x.key === 'mail_brand').pop(); window.__db.app_settings = a.filter(x => x.key !== 'mail_brand').concat(last ? [last] : []); });
  await click('#omcComp [data-omc="bedit"]'); await p.waitForTimeout(200);
  await p.fill('#omcBArc', 'fwd@fwd-mail.com'); await click('#omcComp [data-omc="bsave"]'); await p.waitForTimeout(300);
  ok('写し：受け取り用のドメインは写しの先にできない', !((await p.evaluate(() => (window.__db.app_settings || []).filter(x => x.key === 'mail_brand').pop())).value.archive) && !!(await p.$('#omcBArc')));
  await p.fill('#omcBArc', ' Backup@Corp.jp '); await click('#omcComp [data-omc="bsave"]'); await p.waitForTimeout(400);
  { const br = await p.evaluate(() => (window.__db.app_settings || []).filter(x => x.key === 'mail_brand').pop());
    ok('写し：写しの先を mail_brand に保存（ほかの設定はそのまま）', br && br.value.archive === 'backup@corp.jp' && br.value.companyEn === 'Test Co., Ltd.', br); }
  ok('写し：書く欄に「📥 写し（BCC）」を出す', /📥 写し（BCC）：backup@corp\.jp/.test(await txt('#omcComp .omc-from') || ''), await txt('#omcComp .omc-from'));
  ok('英語：英語の会社名が名前・署名に', /自分（JCT） \(Test Co\., Ltd\.\)/.test(await txt('#omcComp .omc-from b') || '') && /project mailbox of Test Co\., Ltd\./.test(await p.evaluate(() => document.querySelector('#omcComp .omc-foot-pv pre').textContent)), await txt('#omcComp .omc-from b'));
  await p.evaluate(() => { window.__sendReply = null; });
  await setAddr(p, 'to', 'tom@agent.com'); await p.fill('#omcComp [data-cf="subject"]', 'Booking'); await p.fill('#omcComp [data-cf="body"]', 'Please find the booking.');
  if (process.env.SHOT_EN) { await p.evaluate(() => { const e = document.querySelector('#omcComp .omc-lang'); e && e.scrollIntoView({ block: 'start' }); }); await p.waitForTimeout(150); await (await p.$('#omcComp')).screenshot({ path: process.env.SHOT_EN }); }
  await click('#omcComp [data-omc="csend"]'); await p.waitForTimeout(250);
  ok('英語：送る前の確認に「署名と案内文（英語）」', /署名と案内文を付けます（英語）/.test(await txt('.confirm-overlay') || '') && /Test Co\., Ltd\./.test(await txt('.confirm-overlay') || ''), await txt('.confirm-overlay'));
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /送信する/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(500);
  { const r = await p.evaluate(() => window.__sendReq[window.__sendReq.length - 1]); ok('英語：関数に lang:"en" を渡す', r && r.lang === 'en' && r.subject === 'Booking', r); }
  ok('英語：文の言葉の見当（日本語／英語／分からない）', JSON.stringify(await p.evaluate(() => [window.opsMailTextLang('ブッキングの件、承知しました。'), window.opsMailTextLang('Dear Tom,\nPlease find attached the booking confirmation.'), window.opsMailTextLang('OK'), window.opsMailTextLang('Thanks a lot for your kind support.\n-- \n株式会社テスト 山田 太郎')])) === '["ja","en","","en"]');
  await click('#omcNewBtn'); await p.waitForTimeout(250);
  ok('英語：次に開くと自動に戻る（日本語）', await p.evaluate(() => { const b = document.querySelector('#omcComp .omc-lang [data-v="ja"]'); return !!b && b.classList.contains('is-on'); }), await txt('#omcComp'));
  await click('#omcComp [data-omc="ccancel"]'); await p.waitForTimeout(150);

  // 📎 送るメールにファイルを付ける（2026-12）
  await p.evaluate(() => { window.__sendReply = null; window.__obj = []; });
  await click('#omcNewBtn'); await p.waitForTimeout(250);
  // 📎 Outlook に近づけた添付（2026-12）：道具の帯の先頭に［📎 添付 ▾］→ メニュー（このパソコンから／この案件に届いたファイル）
  ok('添付：道具の帯の先頭に［📎 添付 ▾］（メニューは閉じて始まる）', await p.evaluate(() => { const tb = document.querySelector('#omcComp .omc-tb'); return !!tb && tb.firstElementChild && tb.firstElementChild.matches('.omc-att-btn[data-omc="attpick"]'); }) && !(await p.$('#omcComp .omc-att-menu')));
  await click('#omcComp [data-omc="attpick"]'); await p.waitForTimeout(150);
  ok('添付：メニューに［💻 このパソコンから選ぶ…］と「📨 この案件に届いたファイル（2）」', !!(await p.$('#omcComp .omc-att-menu [data-omc="attpc"]')) && /この案件に届いたファイル（2）/.test(await txt('#omcComp .omc-att-menu') || ''), await txt('#omcComp .omc-att-menu'));
  await p.click('#omcComp [data-cf="subject"]'); await p.waitForTimeout(150);
  ok('添付：メニューの外を押すと閉じる', !(await p.$('#omcComp .omc-att-menu')));
  await p.setInputFiles('#omcAttIn', [{ name: '見積書.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1') }, { name: 'tool.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') }]);
  await p.waitForTimeout(400);
  const ob = await p.evaluate(() => window.__obj || []);
  ok('添付：パソコンのファイルを保存領域 ops-mail の out/<案件>/ に置く（危ない種類は置かない）', ob.length === 1 && ob[0].bk === 'ops-mail' && /^out\/q_B1\/[^/]+\/1_\.pdf$|^out\/q_B1\/[^/]+\/1_file\.pdf$/.test(ob[0].path), ob);
  ok('添付：一覧に名前・大きさ・合計（.exe は付かない）', /見積書\.pdf/.test(await txt('#omcComp .omc-att-list') || '') && /1 個 ・ 6 B ／ 20 MB/.test(await txt('#omcComp .omc-att-row') || '') && !/tool\.exe/.test(await txt('#omcComp .omc-att-list') || ''), await txt('#omcComp .omc-att-list'));
  await p.setInputFiles('#omcAttIn', [{ name: 'big.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(10 * 1048576 + 10) }]); await p.waitForTimeout(300);
  ok('添付：10MB を超えるファイルは付けない', (await p.evaluate(() => window.__obj.length)) === 1 && !/big\.pdf/.test(await txt('#omcComp .omc-att-list') || ''));
  ok('添付：付けたファイルは件名のすぐ下に札（種類の印 PDF・合計）', await p.evaluate(() => { const r = document.querySelector('#omcComp .omc-cfs .omc-att-row'); return !!r && /PDF/.test(r.querySelector('.omc-ft').textContent) && /1 個/.test(r.querySelector('.omc-att-sum').textContent); }), await txt('#omcComp .omc-att-row'));
  await click('#omcComp [data-omc="attpick"]'); await p.waitForTimeout(150);
  ok('添付：届いた添付の一覧（名前・差出人）', /inv\.pdf/.test(await txt('#omcComp .omc-att-pick') || '') && /山田/.test(await txt('#omcComp .omc-att-pick') || ''), await txt('#omcComp .omc-att-pick'));
  await click('#omcComp [data-omc="attmail"]'); await p.waitForTimeout(150);
  ok('添付：届いた添付を選ぶと一覧に入る', /inv\.pdf/.test(await txt('#omcComp .omc-att-list') || '') && /届いた添付/.test(await txt('#omcComp .omc-att-list') || '') && (await p.evaluate(() => document.querySelector('#omcComp [data-omc="attmail"]').getAttribute("aria-checked"))) === 'true');
  await setAddr(p, 'to', 'sato@cust2.jp'); await p.fill('#omcComp [data-cf="subject"]', '書類'); await p.fill('#omcComp [data-cf="body"]', '書類をお送りします。');
  await click('#omcComp [data-omc="csend"]'); await p.waitForTimeout(250);
  ok('添付：送る前の確認に付けたファイル', /添付：見積書\.pdf、inv\.pdf（2 個/.test(await txt('.confirm-overlay') || ''), await txt('.confirm-overlay'));
  ok('会社名：送る前の確認に会社名つきの送信元・自動の CC・署名', /送信元：自分（JCT）（株式会社テスト）/.test(await txt('.confirm-overlay') || '') && /自動で CC：jibun@jctyo\.co\.jp/.test(await txt('.confirm-overlay') || '') && /署名と案内文を付けます/.test(await txt('.confirm-overlay') || ''), await txt('.confirm-overlay'));
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /送信する/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(500);
  { const r = await p.evaluate(() => window.__sendReq[window.__sendReq.length - 1]);
    ok('添付：関数へ置いた場所と届いた添付の指定を渡す', r && JSON.stringify(r.files) === JSON.stringify([{ k: 'up', p: ob[0].path, n: '見積書.pdf' }, { k: 'mail', id: 'M2', i: 0 }]), r && r.files); }
  ok('添付：送ったメールに付けたファイルが並ぶ（押すと開ける）', /見積書\.pdf/.test(await txt('#omcList .omc-m.is-sent .omc-files') || '') && !!(await p.$('#omcList .omc-m.is-sent .omc-files [data-omc="file"]')), await txt('#omcList .omc-m.is-sent'));
  ok('添付：送ったあとは置いたファイルを消さない', (await p.evaluate(() => window.__obj.length)) === 1);
  await click('#omcNewBtn'); await p.waitForTimeout(250);
  await p.setInputFiles('#omcAttIn', [{ name: 'a.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('x') }, { name: 'b.pdf', mimeType: 'application/pdf', buffer: Buffer.from('y') }]); await p.waitForTimeout(400);
  ok('添付：書き直すと新しい場所に置く', (await p.evaluate(() => window.__obj.length)) === 3 && (await p.evaluate(() => window.__obj[1].path.split('/')[2] !== window.__obj[0].path.split('/')[2])));
  await click('#omcComp .omc-att-list li:first-child [data-omc="attx"]'); await p.waitForTimeout(200);
  ok('添付：✕ で外すと置いたファイルも消す', (await p.evaluate(() => window.__obj.length)) === 2 && !/a\.xlsx/.test(await txt('#omcComp .omc-att-list') || ''));
  await click('#omcComp [data-omc="ccancel"]'); await p.waitForTimeout(200);
  ok('添付：［やめる］で置いたファイルを消す', (await p.evaluate(() => window.__obj.length)) === 1);
  // Excel など、ブラウザで見られない種類は新しいタブを開かず、元の名前でダウンロード（2026-12）
  await p.evaluate(m => { window.__db.ops_chat.push(m); (window.__rt || []).forEach(r => r.cb({ new: m })); }, mail('MX', 'yamada@cust.jp', true, { body: 'パッキングリストです', mail: { from: 'yamada@cust.jp', name: '山田', to: ['c-k7f3q9x2ab@fwd-mail.com'], cc: [], subject: 'PL', date: '2026-12-09T02:00:00.000Z', files: [{ n: 'パッキングリスト.xlsx', s: 4096, t: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', p: 'q_B1/202612/x/1_file.xlsx' }] } }));
  await p.waitForTimeout(300);
  await ctx.route('http://127.0.0.1:1/**', r => r.fulfill({ status: 200, headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="x.xlsx"' }, body: 'x' }));   // 本物と同じく「保存してね」と返す
  { const pages0 = ctx.pages().length;
    await click('#omcList .omc-m[data-id="MX"] [data-omc="file"]'); await p.waitForTimeout(400);
    ok('Excel の添付：タブを開かず、元の名前でダウンロードする URL を作る', await p.evaluate(() => (window.__signed || []).some(s => s.path === 'q_B1/202612/x/1_file.xlsx' && s.dl)) && ctx.pages().length === pages0 && !!(await p.$('#omcModal:not([hidden])')), await p.evaluate(() => window.__signed)); }

  // 🖼 PNG は後ろへ（2026-12）：署名のロゴの PNG が先に並んで書類が埋もれないように。元の番号（data-i）はそのまま
  await p.evaluate(m => { window.__db.ops_chat.push(m); (window.__rt || []).forEach(r => r.cb({ new: m })); }, mail('MP', 'yamada@cust.jp', true, { body: 'SI です', mail: { from: 'yamada@cust.jp', name: '山田', to: ['c-k7f3q9x2ab@fwd-mail.com'], cc: [], subject: 'SI', date: '2026-12-09T03:00:00.000Z', files: [
    { n: 'image001.png', s: 900, t: 'image/png', p: 'q_B1/202612/p/1_image001.png' }, { n: 'SI.pdf', s: 3000, t: 'application/pdf', p: 'q_B1/202612/p/2_SI.pdf' },
    { n: 'image002.PNG', s: 800, t: 'image/png', p: 'q_B1/202612/p/3_image002.png' }, { n: 'PL.xlsx', s: 2000, t: 'application/octet-stream', p: 'q_B1/202612/p/4_PL.xlsx' }, { n: 'photo.jpg', s: 5000, t: 'image/jpeg', p: 'q_B1/202612/p/5_photo.jpg' }] } }));
  await p.waitForTimeout(300);
  { const r = await p.evaluate(() => [...document.querySelectorAll('#omcList .omc-m[data-id="MP"] .omc-files [data-omc="file"]')].map(b => b.textContent.replace('📎 ', '') + '#' + b.dataset.i).join(','));
    ok('PNG は後ろへ：届いたメールの添付は書類（PDF・Excel・JPG）が先、PNG はあと（番号は元のまま）', r === 'SI.pdf#1,PL.xlsx#3,photo.jpg#4,image001.png#0,image002.PNG#2', r); }
  ok('PNG が 2 つまではたたまない', !(await p.$('#omcList .omc-m[data-id="MP"] .omc-png-fold')));
  await p.evaluate(m => { window.__db.ops_chat.push(m); (window.__rt || []).forEach(r => r.cb({ new: m })); }, mail('MQ', 'yamada@cust.jp', true, { body: 'RE: RE:', mail: { from: 'yamada@cust.jp', name: '山田', to: ['c-k7f3q9x2ab@fwd-mail.com'], cc: [], subject: 'RE', date: '2026-12-09T03:30:00.000Z', files:
    ['image001.png', 'image002.png', 'BL.pdf', 'image003.png', 'image004.png'].map((n, i) => ({ n, s: 100, t: /pdf/.test(n) ? 'application/pdf' : 'image/png', p: 'q_B1/202612/q/' + (i + 1) + '_' + n })) } }));
  await p.waitForTimeout(300);
  ok('PNG が 3 つ以上は「🖼 PNG 画像 N 個」にたたむ（書類は外に見える・押すと開く）', await p.evaluate(() => {
    const u = document.querySelector('#omcList .omc-m[data-id="MQ"] .omc-files'); if (!u) return false;
    const d = u.querySelector('.omc-png-fold details'), first = u.querySelector(':scope > li [data-omc="file"]');
    return !!d && !d.open && /PNG 画像 4 個/.test(d.querySelector('summary').textContent) && first && /BL\.pdf/.test(first.textContent) && d.querySelectorAll('[data-omc="file"]').length === 4;
  }), await txt('#omcList .omc-m[data-id="MQ"] .omc-files'));
  await click('#omcNewBtn'); await p.waitForTimeout(250);
  await click('#omcComp [data-omc="attpick"]'); await p.waitForTimeout(150);
  { const r = await p.evaluate(() => [...document.querySelectorAll('#omcComp .omc-att-pick .omc-att-pn b')].map(b => b.textContent));
    const lastDoc = Math.max(...['SI.pdf', 'PL.xlsx', 'photo.jpg', 'inv.pdf', 'BL.pdf'].map(n => r.indexOf(n))), firstPng = Math.min(...r.map((n, i) => /\.png$/i.test(n) ? i : 99));
    ok('PNG は後ろへ：［📎 添付］の「この案件に届いたファイル」も PNG はいちばん後ろ', firstPng > lastDoc && r.indexOf('SI.pdf') < r.indexOf('inv.pdf'), r); }
  await click('#omcComp [data-omc="ccancel"]'); await p.waitForTimeout(200);

  // 自分の書き込みを消す
  await click('#omcList .omc-m.is-note .omc-del'); await p.waitForTimeout(300);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /消す/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(400);
  ok('自分の書き込みを消せる', !(await db()).ops_chat.some(r => r.kind === 'note') && !(await p.$('#omcList .omc-m.is-note')));

  // Esc はチャットだけ閉じる（チェックリストは開いたまま）
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok('Esc でチャットだけ閉じる', await p.evaluate(() => document.getElementById('omcModal').hidden && !document.getElementById('opmModal').hidden));
  ok('閉じるとタブの件数が更新（12＝送ったメールも数える・英語の 1 通・Excel の 1 通・PNG の 2 通も）', (await txt('#opmTabs [data-v="mail"] .opm-tab-n')) === '12', await txt('#opmTabs [data-v="mail"]'));
  ok('Esc のあとは前のタブ（作業）に戻る（Design 63）', await p.evaluate(() => (document.querySelector('#opmTabs .opm-tab.is-on') || {}).dataset.v === 'work'));

  // 止める → また受け取る
  await p.evaluate(() => { document.querySelector('#opmTabs [data-v="work"]').click(); document.querySelector('#opmTabs [data-v="mail"]').click(); }); await p.waitForTimeout(400);
  await click('#omcCfg [data-omc="active"][data-v="0"]'); await p.waitForTimeout(300);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /止める/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(400);
  ok('止めると「止めています」と［また受け取る］', (await db()).ops_mailboxes[0].active === false && /止めています/.test(await txt('#omcAddr') || ''));
  await click('#omcAddr [data-omc="active"][data-v="1"]'); await p.waitForTimeout(400);
  ok('［また受け取る］で戻る', (await db()).ops_mailboxes[0].active === true && !!(await p.$('#omcAddrV')));
  await click('#omcModal [data-omc="close"]'); await p.waitForTimeout(200);

  // 未知の差出人の件数が帯に出る（別の案件・最初から未確認のメールがある）
  await p.evaluate(() => { window.__db.ops_chat.push({ id: 'M3', target: 'q:B2', kind: 'mail', body: 'x', created_at: new Date().toISOString(), mail: { from: 'z@z.jp', known: false } }); });
  await click('#opmModal [data-opm="close"]'); await p.waitForTimeout(200);
  await p.evaluate(() => window.opsOpen('B2')); await p.waitForTimeout(600);
  ok('タブに「⚠1」（未確認の差出人 1）', (await txt('#opmTabs [data-v="mail"] .opm-tab-unk')) === '⚠1', await txt('#opmTabs [data-v="mail"]'));
  await click('#opmModal [data-opm="close"]'); await p.waitForTimeout(200);
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();

  // 表がまだ無い（SQL 未実行）
  const m2 = await open({ missing: ['ops_chat', 'ops_mailboxes'] });
  await m2.p.evaluate(() => window.opsOpen('B1')); await m2.p.waitForTimeout(500);
  await m2.p.evaluate(() => { document.querySelector('#opmTabs [data-v="work"]').click(); document.querySelector('#opmTabs [data-v="mail"]').click(); }); await m2.p.waitForTimeout(400);
  ok('SQL 未実行は「サーバー側の準備がまだ」・書き込めない', await m2.p.evaluate(() => /サーバー側の準備/.test(document.getElementById('omcList').textContent) && document.getElementById('omcIn').disabled && !document.querySelector('#omcAddr [data-omc="issue"]')));
  ok('ページのエラーなし（SQL 未実行）', m2.errs.length === 0, m2.errs);
  await m2.ctx.close();

  // ---------- 🤖 第 2 段：AI がメールから読んだことを作業カードへ（js/quote/ops-ai.js・ops-progress.js aiSync） ----------
  {
    const A = await open();
    const P = A.p;
    const T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
    const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
    const opsOf = id => P.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); const v = r && r.data.fields['qf-ops']; return v ? JSON.parse(v) : null; }, id);
    const aiMail = (id, known, ai, extra) => Object.assign({ id, target: 'q:B1', kind: 'mail', body: 'ブッキング確定しました。CY カットは 12/18 です。', created_by: 'yamada@cust.jp', created_at: new Date().toISOString(),
      mail: { from: 'yamada@cust.jp', name: '山田', subject: 'Re: ブッキング', date: '2026-12-13T01:00:00.000Z', known, files: [] }, ai }, extra || {});
    await P.evaluate(m => { window.__db.ops_chat = [m]; }, aiMail('A1', true, { v: 1, sum: 'ブッキング確定・CY カット 12/18', dls: [{ k: 'cy_cut', g: -1, d: '2026-12-18', t: '', q: 'CY カットは 12/18 です。' }], steps: [] }));
    await P.evaluate(() => window.opsAiSync()); await P.waitForTimeout(500);
    let st = await opsOf('B1');
    const cut = st && (st.dl || []).find(x => x.k === 'cy_cut');
    ok('AI：届いた結果を自動で作業カードへ（締め切り・🤖 札・根拠）', !!cut && cut.d === '2026-12-18' && cut.ai && cut.ai.q === 'CY カットは 12/18 です。' && cut.ai.f === '山田' && st.mx.includes('A1'), st && st.dl);
    ok('AI：保存の記録に「🤖 業務：メール（山田）から AI が…」', await P.evaluate(() => (window.__db.quote_comments || []).some(c => /🤖 業務：メール（山田）から AI が CY カットを 12\/18 に/.test(c.body))), await P.evaluate(() => (window.__db.quote_comments || []).map(c => c.body)));
    // 済みにする作業（保存された st の作業 id で）
    const sid = st.s[0].id, slabel = st.s[0].l;
    await P.evaluate(m => { window.__db.ops_chat.push(m); }, aiMail('A2', true, { v: 1, sum: 'x', dls: [], steps: [{ id: sid, a: 'done', wn: '', q: 'ブッキング確定しました。' }] }));
    await P.evaluate(() => window.opsAiSync()); await P.waitForTimeout(500);
    st = await opsOf('B1');
    const s0 = st.s.find(x => x.id === sid);
    ok('AI：作業を済みに（AI の印）', s0 && s0.d && s0.by === 'auto:ai' && s0.ai && s0.ai.a === 'done', s0);
    // 未確認の差出人は自動では入れない
    await P.evaluate(m => { window.__db.ops_chat.push(m); }, aiMail('A3', false, { v: 1, sum: '振込先の変更', dls: [{ k: 'cy_open', g: -1, d: '2026-12-15', t: '', q: 'CY カットは 12/18 です。' }], steps: [] }));
    await P.evaluate(() => window.opsAiSync()); await P.waitForTimeout(500);
    st = await opsOf('B1');
    ok('AI：未確認の差出人のメールは自動では入れない', !st.mx.includes('A3') && !(st.dl.find(x => x.k === 'cy_open') || {}).d);
    // チェックリストに 🤖 札・根拠・元に戻す
    await P.evaluate(() => window.opsOpen('B1')); await P.waitForTimeout(600);
    await C('#opmTabs [data-v="plan"]'); await P.waitForTimeout(200);
    ok('AI：締め切りの行に 🤖 札', !!(await P.$('#opmModal .opm-dl-row .opm-ai-tag')));
    await C('#opmTabs [data-v="work"]'); await P.waitForTimeout(200);
    ok('AI：済みにした作業にも 🤖 札', !!(await P.$('#opmModal .opm-step .opm-ai-tag')));
    await C('#opmTabs [data-v="plan"]'); await P.waitForTimeout(200);
    await C('#opmModal .opm-dl-row .opm-ai-tag'); await P.waitForTimeout(200);
    ok('AI：札を押すと根拠（メールの文・差出人）', /CY カットは 12\/18 です。/.test(await T('#opmModal .opm-ai-pop') || '') && /山田/.test(await T('#opmModal .opm-ai-pop') || ''), await T('#opmModal .opm-ai-pop'));
    await C('#opmModal .opm-ai-pop [data-opm="aiundo"]'); await P.waitForTimeout(500);
    st = await opsOf('B1');
    ok('AI：［元に戻す］で日付が戻る（札も消える）', !(st.dl.find(x => x.k === 'cy_cut') || {}).d && !(st.dl.find(x => x.k === 'cy_cut') || {}).ai);
    await C('#opmTabs [data-v="work"]'); await P.waitForTimeout(200);
    await C('#opmModal .opm-step .opm-ai-tag'); await P.waitForTimeout(200);
    await C('#opmModal .opm-ai-pop [data-opm="aiok"]'); await P.waitForTimeout(500);
    st = await opsOf('B1');
    ok('AI：［✓ 確認した］で札だけ外す（済みのまま）', st.s.find(x => x.id === sid).d && !st.s.find(x => x.id === sid).ai);
    // 📅 作業の期限（2026-12）：札「🤖 期限」・根拠・元に戻す
    { const tgt = st.s.find(x => !x.dk && !x.d && !x.due);
      await P.evaluate(m => { window.__db.ops_chat.push(m); }, aiMail('A2d', true, { v: 1, sum: 'x', dls: [], steps: [{ id: tgt.id, a: 'due', wn: '', due: '2026-12-19', q: 'ブッキング確定しました。' }] }));
      await P.evaluate(() => window.opsAiSync(true)); await P.waitForTimeout(700);
      st = await opsOf('B1');
      ok('AI 期限：作業の期限に入れる（札 aid）', st.s.find(x => x.id === tgt.id).due === '2026-12-19' && st.s.find(x => x.id === tgt.id).aid.how === 'due', st.s.find(x => x.id === tgt.id));
      await P.evaluate(() => window.opsOpen('B1')); await P.waitForTimeout(600);
      await C('#opmTabs [data-v="work"]'); await P.waitForTimeout(200);
      const tagSel = '#opmModal .opm-step .opm-ai-tag.is-due';
      ok('AI 期限：作業に「🤖 期限」の札', /🤖 期限/.test(await T(tagSel) || ''), await T(tagSel));
      await C(tagSel); await P.waitForTimeout(200);
      ok('AI 期限：押すと「期限を 12/19 にしました」と根拠', /期限を 12\/19 にしました/.test(await T('#opmModal .opm-ai-pop') || '') && /ブッキング確定しました/.test(await T('#opmModal .opm-ai-pop') || ''), await T('#opmModal .opm-ai-pop'));
      await C('#opmModal .opm-ai-pop [data-opm="aiundo"]'); await P.waitForTimeout(500);
      st = await opsOf('B1');
      ok('AI 期限：［元に戻す］で期限が空に戻る', !st.s.find(x => x.id === tgt.id).due && !st.s.find(x => x.id === tgt.id).aid);
      if (!(await P.$('#opmModal .opm-dl-row'))) { await C('#opmTabs [data-v="plan"]'); await P.waitForTimeout(200); } }
    // チャット：入れたもの・未確認の［反映する］
    await P.evaluate(() => { document.querySelector('#opmTabs [data-v="work"]').click(); document.querySelector('#opmTabs [data-v="mail"]').click(); }); await P.waitForTimeout(500);
    ok('AI：チャットに要点と「作業カードに入れました」', /ブッキング確定・CY カット 12\/18/.test(await T('#omcList .omc-m[data-id="A1"] .omc-ai') || '') && /入れました/.test(await T('#omcList .omc-m[data-id="A1"] .omc-ai') || ''), await T('#omcList .omc-m[data-id="A1"] .omc-ai'));
    ok('AI：未確認の差出人は「自動では入れていません」と［反映する］', /自動では入れていません/.test(await T('#omcList .omc-m[data-id="A3"] .omc-ai') || '') && !!(await P.$('#omcList .omc-m[data-id="A3"] [data-omc="aiapply"]')));
    await C('#omcList .omc-m[data-id="A3"] [data-omc="aiapply"]'); await P.waitForTimeout(300);
    await P.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /反映する/.test(x.textContent)); b && b.click(); }); await P.waitForTimeout(700);
    { const okc = /入れました/.test(await T('#omcList .omc-m[data-id="A3"] .omc-ai') || ''), tc = await T('#omcList .omc-m[data-id="A3"] .omc-ai');
      await C('#opmTabs [data-v="plan"]'); await P.waitForTimeout(300);
      ok('AI：［反映する］（確認のあと）で入る', await P.evaluate(() => !!document.querySelector('#opmModal .opm-dl-row .opm-ai-tag')) && okc, tc);
      await C('#opmTabs [data-v="mail"]'); await P.waitForTimeout(500); }
    // AI の結果が後から届いた（Realtime の UPDATE）
    await P.evaluate(m => { window.__db.ops_chat.push(m); (window.__rt || []).forEach(r => r.cb({ new: JSON.parse(JSON.stringify(m)) })); }, aiMail('A4', true, null));
    await P.waitForTimeout(250);
    await P.evaluate(() => { const m = window.__db.ops_chat.find(x => x.id === 'A4'); m.ai = { v: 1, sum: 'VGM の締め切り', dls: [{ k: 'vgm_cut', g: -1, d: '2026-12-17', t: '', q: 'CY カットは 12/18 です。' }], steps: [] }; (window.__rt || []).forEach(r => r.cb({ new: JSON.parse(JSON.stringify(m)) })); });
    await P.waitForTimeout(900);
    st = await opsOf('B1');
    ok('AI：あとから届いた結果も表示し、作業カードへ入れる', /VGM の締め切り/.test(await T('#omcList .omc-m[data-id="A4"] .omc-ai') || '') && (st.dl.find(x => x.k === 'vgm_cut') || {}).d === '2026-12-17', st.dl);
    // 続けて 2 通の結果が届いた（1 通目の取り込み中に 2 通目）→ 2 通とも入り、表示も「入れました」になる（2026-12：以前は 2 通目が「入れています…」のまま残った）
    await P.evaluate(() => {
      const mk = (id, k, d) => ({ id, target: 'q:B1', kind: 'mail', body: 'x', created_by: 'yamada@cust.jp', created_at: new Date().toISOString(), mail: { from: 'yamada@cust.jp', name: '山田', subject: 'Re', date: '2026-12-13T01:00:00.000Z', known: true, files: [] }, ai: null });
      const a = mk('A5'), b = mk('A6');
      window.__db.ops_chat.push(a, b);
      (window.__rt || []).forEach(r => { r.cb({ new: JSON.parse(JSON.stringify(a)) }); r.cb({ new: JSON.parse(JSON.stringify(b)) }); });
    });
    await P.waitForTimeout(250);
    await P.evaluate(() => {
      const set = (id, k, d) => { const m = window.__db.ops_chat.find(x => x.id === id); m.ai = { v: 1, sum: k, dls: [{ k, g: -1, d, t: '', q: 'x' }], steps: [] }; (window.__rt || []).forEach(r => r.cb({ new: JSON.parse(JSON.stringify(m)) })); };
      set('A5', 'cfs_cut', '2026-12-16'); set('A6', 'cy_open', '2026-12-14');
    });
    await P.waitForTimeout(1500);
    st = await opsOf('B1');
    ok('AI：続けて届いた 2 通とも作業カードへ入る', st.mx.includes('A5') && st.mx.includes('A6'), st.mx);
    ok('AI：続けて届いても、どちらも「入れました」の表示になる（入れています…が残らない）', /入れました/.test(await T('#omcList .omc-m[data-id="A5"] .omc-ai') || '') && /入れました/.test(await T('#omcList .omc-m[data-id="A6"] .omc-ai') || ''), [await T('#omcList .omc-m[data-id="A5"] .omc-ai'), await T('#omcList .omc-m[data-id="A6"] .omc-ai')]);
    // チャットを閉じている間に結果が届いた → 開いたときにすぐ入れる
    await C('#omcModal [data-omc="close"]'); await P.waitForTimeout(200);
    await P.evaluate(() => { window.__db.ops_chat.push({ id: 'A7', target: 'q:B1', kind: 'mail', body: 'x', created_by: 'yamada@cust.jp', created_at: new Date().toISOString(), mail: { from: 'yamada@cust.jp', name: '山田', subject: 'Re', date: '2026-12-13T01:00:00.000Z', known: true, files: [] }, ai: { v: 1, sum: 'ドア', dls: [{ k: 'door', g: -1, d: '2026-12-19', t: '', q: 'x' }], steps: [] } }); });
    await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(1200);
    st = await opsOf('B1');
    ok('AI：チャットを開いたとき、まだ入れていない結果をすぐ入れて「入れました」', st.mx.includes('A7') && /入れました/.test(await T('#omcList .omc-m[data-id="A7"] .omc-ai') || ''), await T('#omcList .omc-m[data-id="A7"] .omc-ai'));
    // 作業カードの無い案件（受注前の見積）は「入れています…」と出さない
    await C('#omcModal [data-omc="close"]'); await P.waitForTimeout(200);
    await P.evaluate(() => { window.__db.ops_chat.push({ id: 'A8', target: 'q:B3', kind: 'mail', body: 'x', created_by: 'yamada@cust.jp', created_at: new Date().toISOString(), mail: { from: 'yamada@cust.jp', name: '山田', subject: 'Re', date: '2026-12-13T01:00:00.000Z', known: true, files: [] }, ai: { v: 1, sum: '見積', dls: [{ k: 'cy_cut', g: -1, d: '2026-12-19', t: '', q: 'x' }], steps: [] } }); });
    await P.evaluate(() => window.opsMailOpen('q:B3', '下書き案件')); await P.waitForTimeout(1200);
    ok('AI：作業カードの無い案件は「まだ作業カードが無い」と出す', /作業カード（受注後の業務）が無い/.test(await T('#omcList .omc-m[data-id="A8"] .omc-ai') || ''), await T('#omcList .omc-m[data-id="A8"] .omc-ai'));
    await C('#omcModal [data-omc="close"]'); await P.waitForTimeout(200);
    ok('ページのエラーなし（AI）', A.errs.length === 0, A.errs);
    await A.ctx.close();
  }

  // ---------- ⚠ 打ち間違いの対策（2026-12）：おかしな日付は候補・訂正のメールで AI の値を戻す ----------
  {
    const A = await open();
    const P = A.p;
    const T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
    const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
    const opsOf = id => P.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); const v = r && r.data.fields['qf-ops']; return v ? JSON.parse(v) : null; }, id);
    const mail = (id, ai) => ({ id, target: 'q:B1', kind: 'mail', body: 'x', created_by: 'yamada@cust.jp', created_at: new Date().toISOString(),
      mail: { from: 'yamada@cust.jp', name: '山田', subject: 'Re: ブッキング', date: '2026-12-13T01:00:00.000Z', known: true, files: [] }, ai });
    await P.evaluate(m => { window.__db.ops_chat = [m]; }, mail('O1', { v: 1, sum: 'ブッキング確定', dls: [{ k: 'etd', g: -1, d: '2026-12-20', t: '', q: 'ETD は 12/20 です。' }, { k: 'cy_cut', g: -1, d: '2026-12-28', t: '', q: 'CY カットは 12/28 です。' }], steps: [] }));
    await P.evaluate(() => window.opsAiSync()); await P.waitForTimeout(600);
    let st = await opsOf('B1');
    const etd = st && st.dl.find(x => x.k === 'etd'), cut = st && st.dl.find(x => x.k === 'cy_cut');
    ok('打ち間違い：ふつうの日付（ETD）は入る', etd && etd.d === '2026-12-20' && etd.ai, etd);
    ok('打ち間違い：ETD より後のカットは入れずに候補（理由つき）', cut && !cut.d && cut.aic && cut.aic.d === '2026-12-28' && /ETD（12\/20）より後/.test(cut.aic.why), cut);
    await P.evaluate(() => window.opsOpen('B1')); await P.waitForTimeout(600);
    await C('#opmTabs [data-v="plan"]'); await P.waitForTimeout(300);
    ok('打ち間違い：「予定」に「🤖 メールの日付の候補 1」', /メールの日付の候補 1/.test(await T('#opmBody') || ''), await T('#opmBody'));
    if (!(await P.$('#opmModal .opm-dl-row'))) { await C('#opmTabs [data-v="plan"]'); await P.waitForTimeout(200); }
    const cand = await T('#opmModal .opm-dl-cand.is-odd');
    ok('打ち間違い：締め切りの行に ⚠ の理由と［こちらにする］', /12\/28/.test(cand || '') && /ETD（12\/20）より後になります/.test(cand || '') && /打ち間違い/.test(cand || '') && !!(await P.$('#opmModal .opm-dl-cand.is-odd [data-opm="aitake"]')), cand);
    if (process.env.SHOT) { const el = await P.$('#opmModal .opm-dl-cand.is-odd'); await el.scrollIntoViewIfNeeded(); await P.waitForTimeout(200); await P.screenshot({ path: process.env.SHOT + '/odd-date.png' }); }
    await P.evaluate(() => { document.querySelector('#opmTabs [data-v="work"]').click(); document.querySelector('#opmTabs [data-v="mail"]').click(); }); await P.waitForTimeout(600);
    ok('打ち間違い：チャットにも「入れずに候補にしました」', /入れずに候補にしました/.test(await T('#omcList .omc-m[data-id="O1"] .omc-ai') || ''), await T('#omcList .omc-m[data-id="O1"] .omc-ai'));
    await C('#omcModal [data-omc="close"]'); await P.waitForTimeout(200);
    // 訂正のメール：AI が入れた ETD を取り消す
    await P.evaluate(m => { window.__db.ops_chat.push(m); }, mail('O2', { v: 1, sum: 'ETD の訂正', dls: [], steps: [], fix: { on: 1, q: '先ほどの ETD は誤りでした。', dls: [{ k: 'etd', g: -1, q: '先ほどの ETD は誤りでした。' }], steps: [] } }));
    await P.evaluate(() => window.opsAiSync(true)); await P.waitForTimeout(700);
    st = await opsOf('B1');
    ok('訂正：AI が入れた ETD を元に戻す', !(st.dl.find(x => x.k === 'etd') || {}).d, st.dl.find(x => x.k === 'etd'));
    // 人が入れた日付には ⚠ の知らせ
    await P.evaluate(() => window.opsOpen('B1')); await P.waitForTimeout(500);
    if (!(await P.$('#opmModal .opm-dl-row'))) { await C('#opmTabs [data-v="plan"]'); await P.waitForTimeout(200); }
    { const eid = st.dl.find(x => x.k === 'etd').id;
      await P.evaluate(eid => { const i = document.querySelector('#opmModal .opm-dl-row[data-dl="' + eid + '"] .opm-dl-d'); i.value = '2026-12-22'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }, eid);
      await P.waitForTimeout(600); }
    await P.evaluate(m => { window.__db.ops_chat.push(m); }, mail('O3', { v: 1, sum: 'ETD の訂正', dls: [], steps: [], fix: { on: 1, q: 'ETD 12/22 は打ち間違いでした。', dls: [{ k: 'etd', g: -1, q: 'ETD 12/22 は打ち間違いでした。' }], steps: [] } }));
    await P.evaluate(() => window.opsAiSync(true)); await P.waitForTimeout(700);
    st = await opsOf('B1');
    const e2 = st.dl.find(x => x.k === 'etd');
    ok('訂正：人の日付は変えず ⚠ の知らせ', e2.d === '2026-12-22' && e2.aiw, e2);
    if (!(await P.$('#opmModal .opm-dl-row'))) { await C('#opmTabs [data-v="plan"]'); await P.waitForTimeout(200); }
    ok('訂正：締め切りの行に「⚠ 訂正のメール」の札', /訂正のメール/.test(await T('#opmModal .opm-dl-row .opm-ai-tag.is-warn') || ''));
    await C('#opmModal .opm-dl-row .opm-ai-tag.is-warn'); await P.waitForTimeout(200);
    ok('訂正：札を押すと根拠と［✓ 確かめた］', /打ち間違いでした/.test(await T('#opmModal .opm-ai-pop.is-warn') || '') && !!(await P.$('#opmModal .opm-ai-pop.is-warn [data-opm="aiwok"]')), await T('#opmModal .opm-ai-pop.is-warn'));
    if (process.env.SHOT) { const el = await P.$('#opmModal .opm-ai-pop.is-warn'); await el.scrollIntoViewIfNeeded(); await P.waitForTimeout(200); await P.screenshot({ path: process.env.SHOT + '/fix-warn.png' }); }
    await C('#opmModal .opm-ai-pop.is-warn [data-opm="aiwok"]'); await P.waitForTimeout(500);
    st = await opsOf('B1');
    ok('訂正：［✓ 確かめた］で知らせが消える', !st.dl.find(x => x.k === 'etd').aiw);
    ok('ページのエラーなし（打ち間違い）', A.errs.length === 0, A.errs);
    await A.ctx.close();
  }

  // ---------- 👤 差出人の判定（js/quote/ops-sender.js） ----------
  {
    const A = await open({ md: [{ field: 'customer', value: 'X社', details: { contacts: [{ name: '山田 太郎', email: 'yamada@cust.jp' }] } }, { field: 'sv', value: 'Y運送', details: { contacts: [{ name: '佐藤', email: 'sato@y-unso.jp' }] } }] });
    const P = A.p;
    const T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
    const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
    const OK = { spf: 'pass', dkim: 'pass', dmarc: 'pass', ok: true }, NG = { spf: 'fail', dkim: 'none', dmarc: 'fail', ok: false }, UNK = { spf: '', dkim: '', dmarc: '', ok: false };
    const ml = (id, from, name, auth, extra) => Object.assign({ id, target: 'q:B1', kind: 'mail', body: '本文 ' + id, created_by: from, created_at: new Date().toISOString(),
      mail: { from, name, subject: '件名', date: '2026-12-13T01:00:00.000Z', known: false, files: [], auth } }, extra || {});
    await P.evaluate(rows => { window.__db.ops_chat = rows; }, [
      ml('W1', 'yamada@cust.jp', '山田', OK), ml('W2', 'kato@cust.jp', '加藤', OK), ml('W3', 'tanaka@x.com', '田中', OK), ml('W4', 'yamada@cust.jp', '山田', NG),
      ml('W5', 'yamada@evil.jp', '山田 太郎', OK), ml('W6', 'who@free.example', '誰か', UNK), ml('W7', 'sato@y-unso.jp', '佐藤', UNK), ml('W8', 's-aoki@jctyo.co.jp', '青木', OK), ml('W9', 'yamada@cust.jp', '山田', OK, { ai: { v: 1, skip: 'confidential', sum: '', dls: [], steps: [] } }),
      ml('W10', 'yamada@cust-jp.com', '山田', OK), ml('W11', 'yamada@cust.jp', '山田', OK), ml('W12', 'yamada@cust.jp', '山田', OK, { body: '弊社の振込先が変更になりました。' }),
      ml('W13', 'friend@other.jp', '友', Object.assign({}, NG, { src: 'arc' }))]);
    await P.evaluate(() => { window.__db.ops_chat.find(x => x.id === 'W13').mail.known = true; });
    await P.evaluate(() => { const r = window.__db.ops_chat.find(x => x.id === 'W11'); r.mail.replyTo = ['pay@evil.example']; const b = (window.__db.ops_mailboxes || [])[0]; if (b) b.trusted = ['friend@other.jp']; });
    await P.evaluate(() => { try { localStorage.setItem('omcView_v1', 'all'); } catch (e) {} });   // この組は「すべて」で見る（左右に分ける試験は後ろで）
    await P.evaluate(() => window.opsOpen('B1')); await P.waitForTimeout(600);
    await P.evaluate(() => { document.querySelector('#opmTabs [data-v="work"]').click(); document.querySelector('#opmTabs [data-v="mail"]').click(); }); await P.waitForTimeout(600);
    const wc = id => T('#omcList .omc-m[data-id="' + id + '"] .omc-wl');
    ok('差出人：マスターの担当者（お客様・輸出の案件はシッパーの目安）', /シッパー ・ X社 山田 太郎 様/.test(await wc('W1') || '') && /お客様/.test(await T('#omcList .omc-m[data-id="W1"] .omc-wl > .omc-av.is-cust') || '') && /送信元 OK/.test(await wc('W1') || ''), await wc('W1'));
    ok('差出人：同じドメインの会社（担当者は未登録）', /X社の方（加藤・担当者は未登録）/.test(await wc('W2') || ''), await wc('W2'));
    ok('差出人：自社のメンバー（丸い印「🏢 自社」）', /自社/.test(await T('#omcList .omc-m[data-id="W3"] .omc-wl > .omc-av.is-team') || ''), await wc('W3'));
    ok('差出人：送信元の確認に失敗は ⛔ と注意', /送信元の確認に失敗/.test(await wc('W4') || '') && !!(await P.$('#omcList .omc-m[data-id="W4"] .omc-unk.is-spoof')));
    ok('差出人：名前は担当者なのにアドレスが違う → なりすましの注意', /なりすましの可能性/.test(await T('#omcList .omc-m[data-id="W5"] .omc-unk.is-spoof') || ''), await T('#omcList .omc-m[data-id="W5"]'));
    ok('差出人：だれか分からない・送信元を確かめられない', /だれか分かりません/.test(await wc('W6') || '') && /送信元を確かめられません/.test(await wc('W6') || ''));
    ok('差出人：問題の無いメールには注意を出さない', !(await P.$('#omcList .omc-m[data-id="W1"].is-unk')) && !(await P.$('#omcList .omc-m[data-id="W3"].is-unk')));
    const unk = id => T('#omcList .omc-m[data-id="' + id + '"]');
    ok('なりすまし①：似たドメインに注意', /cust\.jp」とよく似ています/.test(await unk('W10') || '') && !!(await P.$('#omcList .omc-m[data-id="W10"].is-unk')), await unk('W10'));
    ok('なりすまし②：返信先が別の会社なら注意', /pay@evil\.example」に届く/.test(await unk('W11') || ''), await unk('W11'));
    ok('なりすまし③：振込先の変更は本物の担当者でも赤い注意', /振込先・口座の変更/.test(await T('#omcList .omc-m[data-id="W12"] .omc-unk.is-pay') || '') && !!(await P.$('#omcList .omc-m[data-id="W12"].is-unk')));
    ok('なりすまし④：信頼したアドレスでも送信元の確認に不合格なら「分からない」', /確認に通っていない/.test(await unk('W13') || '') && /だれか分かりません/.test(await wc('W13') || ''), await unk('W13'));
    // ↩↩ 全員に返信：お客様とサブコンが混ざると警告
    {
      await P.evaluate(() => {
        if (!(window.__db.ops_mailboxes || []).length) window.__db.ops_mailboxes = [{ target: 'q:B1', token: 'k7f3q9x2ab', active: true, trusted: ['friend@other.jp'], ai_off: false }];
        if (!(window.__db.ops_mail_senders || []).length) window.__db.ops_mail_senders = [{ email: 'me@x.com', local: 'jibun', name: '自分' }];
        window.__db.ops_chat.push({ id: 'W14', target: 'q:B1', kind: 'mail', body: '本文 W14', created_by: 'yamada@cust.jp', created_at: new Date().toISOString(),
          mail: { from: 'yamada@cust.jp', name: '山田', to: ['c-k7f3q9x2ab@fsupport-jct-ops.com', 'kato@cust.jp'], cc: ['sato@y-unso.jp', 'me@x.com'], subject: '件名', date: '2026-12-13T01:00:00.000Z', known: false, files: [], auth: { spf: 'pass', dkim: 'pass', dmarc: 'pass', ok: true } } });
      });
      await P.evaluate(() => { document.querySelector('#omcModal [data-omc="close"]').click(); }); await P.waitForTimeout(200);
      await P.evaluate(() => { document.querySelector('#opmTabs [data-v="work"]').click(); document.querySelector('#opmTabs [data-v="mail"]').click(); }); await P.waitForTimeout(600);
      const canRA = !!(await P.$('#omcList .omc-m[data-id="W14"] [data-omc="replyall"]'));
      ok('🔀 混在：一覧の行に札「🔀 混在」（混ざっていないメールには出さない）', /🔀 混在/.test(await T('#omcIdx .omc-ix[data-id="W14"]') || '') && !/混在/.test(await T('#omcIdx .omc-ix[data-id="W1"]') || ''), await T('#omcIdx .omc-ix[data-id="W14"]'));
      ok('🔀 混在：引用の中のアドレスでも見分ける', await P.evaluate(() => { const r = window.opsMailMixOf({ id: 'zq', kind: 'mail', mail: { from: 'yamada@cust.jp', to: [], cc: [], quoted: '2026年12月1日 佐藤 <sato@y-unso.jp>:\n> 原価は 100' } }); return !!r && r.inQuote === true; }) && await P.evaluate(() => window.opsMailMixOf({ id: 'zn', kind: 'mail', mail: { from: 'yamada@cust.jp', to: ['kato@cust.jp'], cc: [] } }) === null));
      ok('全員に返信：（差出人の試験）ボタンがある', canRA, await T('#omcList .omc-m[data-id="W14"] .omc-reply'));
      if (canRA) {
        await C('#omcList .omc-m[data-id="W14"] [data-omc="replyall"]'); await P.waitForTimeout(400);
        const cv = await chipVal(P, 'cc');
        ok('全員に返信：CC に元の宛先・CC（自分は外す）', cv === 'kato@cust.jp, sato@y-unso.jp', cv);
        ok('全員に返信：お客様とサブコンが混ざると赤い警告', /お客様（X社）とサブコン（Y運送）/.test(await T('#omcComp .omc-mix') || ''), await T('#omcComp #omcRcpt'));
        ok('全員に返信：ひとりずつ「お客様：X社」「サブコン：Y運送」の札', /サブコン：Y運送/.test(await T('#omcComp .omc-chip.is-sv') || '') && /お客様：X社/.test(await T('#omcComp .omc-chip.is-cust') || ''), await T('#omcComp .omc-cfs'));
        ok('🔀 混在：返信元のメールにお客様と業者の両方 → 赤い帯と［引用を外す］（引用の橙の警告は重ねない）', /返信元のメールに、お客様（X社）とサブコン（Y運送）の両方が入っています/.test(await T('#omcComp .omc-mix.is-thread') || '') && !!(await P.$('#omcComp .omc-mix.is-thread [data-omc="qoff"]')) && !(await P.$('#omcComp .omc-mix.is-quote')), await T('#omcComp #omcRcpt'));
        if (process.env.SHOT_MIX) { await P.evaluate(() => { const e = document.querySelector('#omcComp #omcRcpt'); e && e.scrollIntoView({ block: 'center' }); }); await P.waitForTimeout(150); await P.screenshot({ path: process.env.SHOT_MIX }); }
        await C('#omcComp .omc-mix.is-thread [data-omc="qoff"]'); await P.waitForTimeout(200);
        ok('引用：［引用を外す］でチェックが外れ、帯は「引用は外しています」に', await P.evaluate(() => !document.getElementById('omcQuote').checked) && /引用は外しています/.test(await T('#omcComp .omc-mix.is-thread') || '') && !(await P.$('#omcComp .omc-mix.is-thread [data-omc="qoff"]')) && !!(await P.$('#omcComp .omc-mix:not(.is-thread)')), await T('#omcComp #omcRcpt'));
        await setAddr(P, 'cc', 'kato@cust.jp'); await P.waitForTimeout(150);
        ok('全員に返信：サブコンを外すと宛先の警告が消える（入力のたびに更新・返信元の帯は残る）', !(await P.$('#omcComp .omc-mix:not(.is-thread)')) && !!(await P.$('#omcComp .omc-mix.is-thread')) && /kato@cust\.jp/.test(await T('#omcComp [data-chips="cc"]') || ''));
        await P.click('#omcQuote'); await P.waitForTimeout(150);
        await setAddr(P, 'cc', 'kato@cust.jp, sato@y-unso.jp'); await P.fill('#omcComp [data-cf="body"]', '本文');
        await C('#omcComp [data-omc="csend"]'); await P.waitForTimeout(300);
        const cf = await T('.confirm-overlay');
        ok('全員に返信：送る前の確認にも混ざっている警告と札', /お客様（X社）とサブコン（Y運送）/.test(cf || '') && /sato@y-unso\.jp（サブコン：Y運送）/.test(cf || ''), cf);
        ok('🔀 混在：送る前の確認に「返信元のメールに…両方が入っています」', /🔀 返信元のメールにお客様（X社）とサブコン（Y運送）の両方が入っています/.test(cf || ''), cf);
        await P.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => !/送信する/.test(x.textContent)); b && b.click(); }); await P.waitForTimeout(200);
        await C('#omcComp [data-omc="ccancel"]'); await P.waitForTimeout(150);
      }
    }
    // 🙋｜🤝 お客様と代理店で分けて見る（PC は左右 2 列）
    {
      const sides = await P.evaluate(() => ['W1', 'W7', 'W14', 'W6', 'W3'].map(id => window.opsMailSidesOf(window.__db.ops_chat.find(x => x.id === id), 'q:B1').join('+')));
      ok('分ける：お客様／サブコン／両方（混在）／未分類（自社だけ・分からない）', JSON.stringify(sides) === JSON.stringify(['cust', 'sv', 'cust+sv', '', '']), sides);
      if (W < 1000) {   // 狭い画面（W=390 など）：左右に並べるは出さず、タブで分ける
        ok('狭い画面：［左右に並べる］は出さず［すべて］［お客様］［代理店］［未分類］', !(await P.$('#omcSides [data-v="split"]')) && /お客様/.test(await T('#omcSides [data-v="cust"]') || '') && !!(await P.$('#omcSides [data-v="none"]')), await T('#omcSides'));
        await C('#omcSides [data-v="sv"]'); await P.waitForTimeout(300);
        const only = await P.evaluate(() => [...document.querySelectorAll('#omcList .omc-m')].map(x => x.dataset.id));
        ok('狭い画面：タブで代理店だけ', only.includes('W7') && !only.includes('W1'), only);
        await C('#omcSides [data-v="all"]'); await P.waitForTimeout(200);
      } else {
      // 📖 一覧と読む欄（2026-12・案B。「左右に並べる」を置き換え）
      ok('分ける：上に［すべて］［お客様］［サブコン］［未分類］（代理店のメールが無いときは［代理店］を出さない・［左右に並べる］は無くした）', !(await P.$('#omcSides [data-v="split"]')) && !(await P.$('#omcSides [data-v="agent"]')) && /お客様/.test(await T('#omcSides [data-v="cust"]') || '') && /🚚 サブコン/.test(await T('#omcSides [data-v="sv"]') || '') && !!(await P.$('#omcSides [data-v="none"]')), await T('#omcSides'));
      ok('読む欄：左に一覧（1 通 1 行・新しい順）、右に選んだ 1 通だけ', await P.evaluate(() => { const ix = [...document.querySelectorAll('#omcIdx .omc-ix')], li = [...document.querySelectorAll('#omcList .omc-ul > li.omc-m')]; const vis = li.filter(x => getComputedStyle(x).display !== 'none'); return document.querySelector('#omcModal .omc-box').classList.contains('is-read') && ix.length === li.length && vis.length === 1 && vis[0].dataset.id === ix.find(x => x.classList.contains('is-sel')).dataset.id; }));
      await C('#omcIdx .omc-ix[data-id="W7"]'); await P.waitForTimeout(250);
      ok('読む欄：一覧の行を押すと、そのメールが右に出る', await P.evaluate(() => { const v = [...document.querySelectorAll('#omcList .omc-ul > li.omc-m')].filter(x => getComputedStyle(x).display !== 'none'); return v.length === 1 && v[0].dataset.id === 'W7' && document.querySelector('#omcIdx .omc-ix[data-id="W7"]').getAttribute('aria-current') === 'true'; }));
      ok('読む欄：一覧の行に差出人・件名・出だしと、お客様／サブコンの丸い印', /サブコン/.test(await T('#omcIdx .omc-ix[data-id="W7"] > .omc-av.is-sv') || '') && /お客様/.test(await T('#omcIdx .omc-ix[data-id="W1"] > .omc-av.is-cust') || '') && !!(await P.$('#omcIdx .omc-ix[data-id="W7"] .omc-ix-pv')), await T('#omcIdx .omc-ix[data-id="W7"]'));
      // 👤 丸い印（2026-12・案D）：一覧の行の左と読む欄の差出人の左。差出人の側の札は一覧に出さない（丸い印で見える）
      ok('丸い印：一覧の行の左（40px の丸＋下に言葉）・差出人の側の札は出さない', await P.evaluate(() => { const r = document.querySelector('#omcIdx .omc-ix[data-id="W7"]'), av = r && r.querySelector(':scope > .omc-av'), b = av && av.querySelector('b'); const rb = b && b.getBoundingClientRect(), rt = r.querySelector('.omc-ix-r1').getBoundingClientRect(); return !!b && Math.round(rb.width) === 40 && Math.round(rb.height) === 40 && rb.right < rt.left && !r.querySelector('.omc-ix-pv .omc-ix-tag.is-sv'); }));
      ok('丸い印：だれか分からない差出人は「❓ 未分類」', /未分類/.test(await T('#omcIdx .omc-ix[data-id="W6"] > .omc-av.is-none') || ''), await T('#omcIdx .omc-ix[data-id="W6"]'));
      ok('丸い印：読む欄の差出人の左（48px）・宛先の行の札は種類を除いた名前だけ', await P.evaluate(() => { const w = document.querySelector('#omcList .omc-m[data-id="W7"] .omc-wl'), b = w && w.querySelector(':scope > .omc-av.is-sv b'), f = w && w.querySelector('.omc-fc.is-from'); const rb = b && b.getBoundingClientRect(), rn = w.querySelector('.omc-who').getBoundingClientRect(); return !!b && Math.round(rb.width) === 48 && rb.right < rn.left && !!f && f.classList.contains('is-plain') && !/サブコン：/.test(f.textContent); }));
      ok('読む欄：操作（↩ 返信など）は見出しの下に 1 列', await P.evaluate(() => { const a = document.querySelector('#omcList .omc-m[data-id="W7"] .omc-acts'); return !!a && !!a.querySelector('[data-omc="reply"]') && a.compareDocumentPosition(document.querySelector('#omcList .omc-m[data-id="W7"] .omc-body')) & Node.DOCUMENT_POSITION_FOLLOWING; }));
      await C('#omcSides [data-v="sv"]'); await P.waitForTimeout(300);
      const only = await P.evaluate(() => [...document.querySelectorAll('#omcList .omc-m')].map(x => x.dataset.id));
      ok('タブ：代理店だけ（お客様だけのメールは出さない）', only.includes('W7') && only.includes('W14') && !only.includes('W1') && !(await P.$('#omcList .omc-cols')), only);
      await C('#omcList .omc-m[data-id="W7"] [data-omc="reply"]'); await P.waitForTimeout(300);
      await setAddr(P, 'to', 'yamada@cust.jp'); await P.waitForTimeout(150);
      ok('送る欄：代理店側のメールへの返信にお客様だけを入れると警告', /サブコン側のメールへの返信ですが.*お客様（X社）/.test(await T('#omcComp .omc-mix.is-side') || ''), await T('#omcComp #omcRcpt'));
      // Design 62：返信を書くと元のメールは 1 行に畳む・下書きを残して閉じる
      ok('Design 62：返信を書くあいだ、返信するメールは点線の 1 行（［開く ▾］）', await P.evaluate(() => { const li = document.querySelector('#omcList .omc-m[data-id="W7"]'); const o = li && li.querySelector('.omc-orig1'); return !!o && getComputedStyle(o).display !== 'none' && getComputedStyle(li.querySelector('.omc-body')).display === 'none'; }));
      await C('#omcList .omc-m[data-id="W7"] [data-omc="origtog"]'); await P.waitForTimeout(200);
      ok('Design 62：［開く ▾］で元のメールを開ける', await P.evaluate(() => getComputedStyle(document.querySelector('#omcList .omc-m[data-id="W7"] .omc-body')).display !== 'none'));
      await P.fill('#omcComp [data-cf="body"]', Array.from({ length: 80 }, (_, i) => (i + 1) + ' 行目の長いメールの本文です。').join('\n')); await P.waitForTimeout(200);
      await P.evaluate(() => { const r = document.querySelector('#omcModal .omc-rpane'); r.scrollTop = 0; }); await P.waitForTimeout(100);
      ok('長いメールでも［📤 送信］［下書き］が画面の中に見える（下の帯を貼り付け）', await P.evaluate(() => { const b = document.querySelector('#omcComp [data-omc="csend"]').getBoundingClientRect(), p = document.querySelector('#omcModal .omc-rpane').getBoundingClientRect(); return b.height > 0 && b.bottom <= p.bottom + 1 && b.top >= p.top; }),
        await P.evaluate(() => [document.querySelector('#omcComp [data-omc="csend"]').getBoundingClientRect().bottom, document.querySelector('#omcModal .omc-rpane').getBoundingClientRect().bottom]));
      if (process.env.LONGSHOT) await P.locator('#omcModal .omc-box').screenshot({ path: process.env.LONGSHOT });
      await P.fill('#omcComp [data-cf="body"]', '下書きのテスト'); await P.waitForTimeout(100);
      await C('#omcComp .omc-comp-acts [data-omc="cdraft"]'); await P.waitForTimeout(200);
      ok('Design 62：［下書き］で書く欄を閉じる', await P.evaluate(() => document.getElementById('omcComp').hidden));
      // 📝 下書きを見つけやすく（2026-12）：一覧の上の帯・元のメールの札・読む欄のボタン・別のメールに返信するときは確かめる
      ok('下書き：一覧のいちばん上に「📝 下書き」の帯（相手・件名・［続きを書く］［捨てる］）', await P.evaluate(() => { const b = document.querySelector('#omcIdx > .omc-draft-bar'); return !!b && b === document.getElementById('omcIdx').firstElementChild && /への返信/.test(b.textContent) && !!b.querySelector('[data-omc="dresume"]') && !!b.querySelector('[data-omc="ddrop"]'); }), await T('#omcIdx .omc-draft-bar'));
      ok('下書き：元のメールの行に「📝 下書き」の札', /下書き/.test(await T('#omcIdx .omc-ix[data-id="W7"] .omc-ix-tag.is-draft') || ''));
      await C('#omcIdx .omc-ix[data-id="W7"]'); await P.waitForTimeout(200);
      ok('下書き：元のメールを開くと［📝 下書きの続きを書く］', !!(await P.$('#omcList .omc-m[data-id="W7"] [data-omc="dresume"]')));
      await C('#omcSides [data-v="all"]'); await P.waitForTimeout(200);
      await C('#omcIdx .omc-ix[data-id="W1"]'); await P.waitForTimeout(200);
      await C('#omcList .omc-m[data-id="W1"] [data-omc="reply"]'); await P.waitForTimeout(300);
      ok('下書き：別のメールで［↩ 返信］すると黙って消さずに確かめる', /書きかけの下書き/.test(await T('.confirm-overlay .confirm-title') || ''), await T('.confirm-overlay'));
      await C('.confirm-overlay .btn-cancel'); await P.waitForTimeout(250);
      ok('下書き：［やめる］なら下書きは残る（書く欄は開かない）', await P.evaluate(() => document.getElementById('omcComp').hidden && !!document.querySelector('#omcIdx .omc-draft-bar') && JSON.parse(localStorage.getItem('omcDrafts_v1') || '{}')['q:B1'].k === 'r:W7'));
      await C('#omcIdx .omc-draft-bar [data-omc="dresume"]'); await P.waitForTimeout(300);
      ok('下書き：帯の［続きを書く］で続きから（帯は隠れる）', (await P.evaluate(() => document.querySelector('#omcComp .omc-ed').innerText.trim())) === '下書きのテスト' && !(await P.$('#omcIdx .omc-draft-bar')));
      if (process.env.DRAFTSHOT) { await C('#omcComp .omc-comp-acts [data-omc="cdraft"]'); await P.waitForTimeout(250); await P.locator('#omcModal .omc-box').screenshot({ path: process.env.DRAFTSHOT }); await C('#omcIdx .omc-draft-bar [data-omc="dresume"]'); await P.waitForTimeout(300); }
      await C('#omcComp .omc-comp-acts [data-omc="cdraft"]'); await P.waitForTimeout(200);
      await C('#omcSides [data-v="sv"]'); await P.waitForTimeout(300);
      await C('#omcList .omc-m[data-id="W7"] [data-omc="reply"]'); await P.waitForTimeout(250);
      ok('Design 62：もう一度［↩ 返信］で下書きの続きから', (await P.evaluate(() => document.querySelector('#omcComp .omc-ed').innerText.trim())) === '下書きのテスト' && (await chipVal(P, 'to')) === 'yamada@cust.jp');
      ok('Design 62：一覧の上に［✉ 新規］・見出しに ⚙', await P.evaluate(() => !!document.querySelector('#omcModal .omc-lhead #omcNewBtn') && !!document.querySelector('#omcModal .omc-head #omcCfg [data-omc="cfg"]')));
      ok('Design 62：新着は数字だけの赤い丸（「新着」の文字なし）', await P.evaluate(() => [...document.querySelectorAll('#omcSides .omc-side-new')].every(x => /^\d+$/.test(x.textContent))));
      ok('サブコンの丸い印は青（紫は代理店）', await P.evaluate(() => getComputedStyle(document.querySelector('#omcIdx .omc-ix[data-id="W7"] > .omc-av.is-sv > i')).color === 'rgb(23, 92, 211)'));
      ok('Design 62：一覧の状態の札は 1 行に 1 つまで', await P.evaluate(() => [...document.querySelectorAll('#omcIdx .omc-ix')].every(x => x.querySelectorAll('.omc-ix-r1 .omc-ix-tag').length <= 1)));
      await C('#omcComp [data-omc="ccancel"]'); await P.waitForTimeout(150);
      await P.setViewportSize({ width: 700, height: 800 }); await P.waitForTimeout(300);
      await C('#omcSides [data-v="all"]'); await P.waitForTimeout(200);
      ok('狭い画面（759px まで）：一覧だけ → 押すと全文・［‹ 一覧へ］で戻る', await P.evaluate(() => { const bx = document.querySelector('#omcModal .omc-box'); return bx.classList.contains('is-one') && getComputedStyle(document.querySelector('#omcModal .omc-rpane')).display === 'none'; }));
      await C('#omcIdx .omc-ix[data-id="W1"]'); await P.waitForTimeout(250);
      ok('狭い画面：押すと全文（一覧は隠れる）', await P.evaluate(() => getComputedStyle(document.querySelector('#omcModal .omc-lpane')).display === 'none' && !document.getElementById('omcRbar').hidden && getComputedStyle(document.querySelector('#omcList .omc-m[data-id="W1"]')).display !== 'none'));
      { const o = await P.evaluate(() => [...document.querySelectorAll('#omcIdx .omc-ix')].map(x => x.dataset.id)), i = o.indexOf('W1');
        ok('狭い画面：「N / 件数」と［∧］［∨］', new RegExp('^' + (i + 1) + ' / ' + o.length + '$').test(await T('#omcRbar .omc-pos') || ''), await T('#omcRbar'));
        await C('#omcRbar [data-omc="prev"]'); await P.waitForTimeout(200);
        ok('狭い画面：［∧］で一覧の 1 つ上のメールへ', await P.evaluate(id => document.querySelector('#omcIdx .omc-ix.is-sel').dataset.id === id, o[i - 1]), o);
        await C('#omcRbar [data-omc="next"]'); await P.waitForTimeout(200);
        ok('狭い画面：［∨］で下へ戻る', await P.evaluate(() => document.querySelector('#omcIdx .omc-ix.is-sel').dataset.id === 'W1')); }
      // 👆 端でもう一度引っ張って前後のメールへ（2026-12・上下だけ）：いちばん下で上へ＝次・いちばん上で下へ＝前。途中・少しだけ・横では動かない
      { const o = await P.evaluate(() => [...document.querySelectorAll('#omcIdx .omc-ix')].map(x => x.dataset.id)), i = o.indexOf('W1');
        const edge = w => P.evaluate(w => { for (let el = document.getElementById('omcList'); el; el = el.parentElement) { if (el.scrollHeight > el.clientHeight + 1) el.scrollTop = w === 'bot' ? el.scrollHeight : w === 'mid' ? Math.max(5, (el.scrollHeight - el.clientHeight) / 2) : 0; if (el.id === 'omcModal') break; } }, w);
        const sw = (x0, y0, x1, y1, peek) => P.evaluate(([x0, y0, x1, y1, peek]) => {
          const el = document.querySelector('#omcList .omc-m[data-id="' + document.querySelector('#omcIdx .omc-ix.is-sel').dataset.id + '"]') || document.getElementById('omcList');
          const tp = (x, y) => new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
          const fire = (type, x, y) => el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [tp(x, y)], changedTouches: [tp(x, y)] }));
          fire('touchstart', x0, y0); fire('touchmove', (x0 + x1) / 2, (y0 + y1) / 2); fire('touchmove', x1, y1);
          const t = document.getElementById('omcPull'), r = peek ? (t ? t.textContent : '') : '';
          fire('touchend', x1, y1); return r;
        }, [x0, y0, x1, y1, !!peek]);
        const selId = () => P.evaluate(() => document.querySelector('#omcIdx .omc-ix.is-sel').dataset.id);
        await edge('top');
        const tip = await sw(200, 250, 200, 400, true); await P.waitForTimeout(250);
        ok('狭い画面：いちばん上でもう一度下へ引っ張ると前のメール（札「離すと前のメール」）', (await selId()) === o[i - 1] && /離すと前のメール/.test(tip), [await selId(), tip]);
        await edge('bot');
        const tip2 = await sw(200, 500, 200, 350, true); await P.waitForTimeout(250);
        ok('狭い画面：いちばん下でもう一度上へ引っ張ると次のメールへ戻る（札「離すと次のメール」）', (await selId()) === 'W1' && /離すと次のメール/.test(tip2), [await selId(), tip2]);
        await edge('top'); await sw(200, 250, 200, 290); await P.waitForTimeout(250);
        ok('狭い画面：少しだけ引っ張っても移らない', (await selId()) === 'W1');
        await edge('top'); await sw(100, 300, 300, 330); await P.waitForTimeout(250);
        ok('狭い画面：左右に払っても移らない（上下だけ）', (await selId()) === 'W1');
        // 長いメール（1 つ上のメールを長くして試す）：途中では上へ引っ張っても移らない・いちばん下まで読んでから引っ張ると次へ
        await C('#omcRbar [data-omc="prev"]'); await P.waitForTimeout(200);
        await P.evaluate(id => { const m = document.querySelector('#omcList .omc-m[data-id="' + id + '"]'); const d = document.createElement('div'); d.id = 'pullTall'; d.style.height = '2400px'; m.appendChild(d); }, o[i - 1]);
        await edge('mid'); await sw(200, 500, 200, 300); await P.waitForTimeout(250);
        ok('狭い画面：長いメールの途中では上へ引っ張っても移らない（ふつうのスクロール）', (await selId()) === o[i - 1], await selId());
        await edge('mid'); await sw(200, 250, 200, 450); await P.waitForTimeout(250);
        ok('狭い画面：長いメールの途中では下へ引っ張っても移らない', (await selId()) === o[i - 1], await selId());
        await P.evaluate(() => { const d = document.getElementById('pullTall'); if (d) d.remove(); });
        await P.evaluate(id => { const m = document.querySelector('#omcList .omc-m[data-id="' + id + '"]'); const d = document.createElement('div'); d.id = 'pullTall'; d.style.height = '2400px'; m.appendChild(d); }, o[i - 1]);
        await edge('bot'); await sw(200, 500, 200, 350); await P.waitForTimeout(250);
        ok('狭い画面：長いメールもいちばん下まで読んでから引っ張ると次へ', (await selId()) === 'W1', await selId());
        await P.evaluate(() => { const d = document.getElementById('pullTall'); if (d) d.remove(); });
        const canMid = await P.evaluate(() => { for (let el = document.getElementById('omcList'); el; el = el.parentElement) { if (el.scrollHeight > el.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return true; if (el.id === 'omcModal') break; } return false; });
        if (canMid) { await edge('mid'); await sw(200, 250, 200, 450); await P.waitForTimeout(250); ok('狭い画面：本文の途中では下へ引っ張っても移らない（ふつうのスクロール）', (await selId()) === 'W1'); }
        if (i === o.length - 1) { await edge('bot'); await sw(200, 500, 200, 330); await P.waitForTimeout(250); ok('狭い画面：最後のメールで上へ引っ張っても何も起きない', (await selId()) === 'W1'); }
        ok('狭い画面：引っ張ったあと本文の位置が元に戻り、札も消える', await P.evaluate(() => new Promise(r => setTimeout(() => { const t = document.getElementById('omcPull'); r(!document.getElementById('omcList').style.transform && (!t || !t.classList.contains('is-on'))); }, 260)))); }
      await C('#omcRbar [data-omc="back"]'); await P.waitForTimeout(250);
      ok('狭い画面：［‹ 一覧へ］で一覧に戻る', await P.evaluate(() => getComputedStyle(document.querySelector('#omcModal .omc-lpane')).display !== 'none' && document.getElementById('omcRbar').hidden));
      await P.setViewportSize({ width: W, height: 800 }); await P.waitForTimeout(300);
      ok('広げると一覧と読む欄の 2 列に戻る', await P.evaluate(() => !document.querySelector('#omcModal .omc-box').classList.contains('is-one') && getComputedStyle(document.querySelector('#omcModal .omc-lpane')).display !== 'none' && getComputedStyle(document.querySelector('#omcModal .omc-rpane')).display !== 'none'));
      await P.evaluate(() => localStorage.setItem('omcView_v1', 'all'));
      await P.evaluate(() => { document.querySelector('#omcModal [data-omc="close"]').click(); }); await P.waitForTimeout(200);
      await P.evaluate(() => { document.querySelector('#opmTabs [data-v="work"]').click(); document.querySelector('#opmTabs [data-v="mail"]').click(); }); await P.waitForTimeout(500);
      }
    }
    ok('AI：機密の印で渡さなかったメールは「🔒 … AI には渡していません」', /機密の印.*渡していません/.test(await T('#omcList .omc-m[data-id="W9"] .omc-ai') || ''), await T('#omcList .omc-m[data-id="W9"]'));
    // 担当者として登録
    await C('#omcList .omc-m[data-id="W6"] [data-omc="reg"]'); await P.waitForTimeout(200);
    ok('登録：会社の選択肢と名前（メールの名前）', !!(await P.$('#omcRegC option[value="X社"]')) && (await P.evaluate(() => document.getElementById('omcRegN').value)) === '誰か');
    await P.evaluate(() => { const n = document.getElementById('omcRegN'); n.value = '誰かさん'; }); await C('#omcList [data-omc="regsave"]'); await P.waitForTimeout(700);
    const md = await P.evaluate(() => window.__db.master_details.filter(x => x.field === 'customer' && x.value === 'X社').pop());   // 試験の偽物は upsert を足すだけなので、最後の行
    ok('登録：マスターの担当者にメールを足す', !!md && md.details.contacts.some(c => c.email === 'who@free.example' && c.name === '誰かさん'), md);
    ok('登録：その場で「🙋 お客様」の丸い印と「X社 誰かさん」と分かる', /X社 誰かさん/.test(await wc('W6') || '') && !!(await P.$('#omcList .omc-m[data-id="W6"] .omc-wl > .omc-av.is-cust')), await wc('W6'));
    // 自社として登録（会社のドメインごと・チームの設定 app_settings）
    ok('自社：登録の前は「だれか分かりません」', /だれか分かりません/.test(await wc('W8') || ''), await wc('W8'));
    await C('#omcList .omc-m[data-id="W8"] [data-omc="reg"]'); await P.waitForTimeout(200);
    ok('自社：種類に「自社」がある', !!(await P.$('#omcRegF option[value="own"]')));
    await P.evaluate(() => { const f = document.getElementById('omcRegF'); f.value = 'own'; f.dispatchEvent(new Event('change', { bubbles: true })); }); await P.waitForTimeout(200);
    ok('自社：［@jctyo.co.jp の人はみんな自社］［このアドレスだけ］', /@jctyo\.co\.jp の人はみんな自社/.test(await T('#omcList .omc-reg') || '') && !!(await P.$('#omcList input[name="omcRegOwn"][value="addr"]')), await T('#omcList .omc-reg'));
    await C('#omcList [data-omc="regsave"]'); await P.waitForTimeout(700);
    const own = await P.evaluate(() => (window.__db.app_settings || []).filter(x => x.key === 'own_mail').pop());
    ok('自社：チームの設定に会社のドメインを入れる', !!own && JSON.stringify(own.value.domains) === '["jctyo.co.jp"]', own);
    ok('自社：その場で「🏢 自社」の丸い印と「青木」と分かり、注意が消える', /青木/.test(await wc('W8') || '') && !!(await P.$('#omcList .omc-m[data-id="W8"] .omc-wl > .omc-av.is-team')) && !(await P.$('#omcList .omc-m[data-id="W8"].is-unk')), await T('#omcList .omc-m[data-id="W8"]'));
    // マスターに無い会社をその場で登録（2026-12）：承認制のメンバーは申請・管理者は登録して担当者も入れる
    // 承認制のメンバー＝申請
    await P.evaluate(() => { window.__reqLog = []; window.__orgAppr = window.statsIsApprovalOn; window.__orgReq = window.statsMasterRequest; window.statsIsApprovalOn = () => true; window.statsMasterRequest = async (f, v, _x, o) => { window.__reqLog.push({ f, v, o }); return true; }; });
    const NW = await P.evaluate(() => { const b = document.querySelector('#omcList .omc-m [data-omc="reg"]'); return b ? b.dataset.id : ''; });
    const NWA = await P.evaluate(id => (window.__db.ops_chat.find(x => x.id === id) || { mail: {} }).mail.from, NW);
    await C('#omcList .omc-m[data-id="' + NW + '"] [data-omc="reg"]'); await P.waitForTimeout(200);
    ok('新しい会社：会社の選択に「＋ マスターに無い会社を登録…」', !!(await P.$('#omcRegC option[value="__newco"]')), [NW, await P.evaluate(() => (document.querySelector('#omcList .omc-reg') || {}).outerHTML)]);
    await P.evaluate(() => { const c = document.getElementById('omcRegC'); c.value = '__newco'; c.dispatchEvent(new Event('change', { bubbles: true })); }); await P.waitForTimeout(200);
    ok('新しい会社：会社名の欄が出て、署名・ドメインから下書き', await P.evaluate(() => { const i = document.getElementById('omcRegCo'); return !!i && i.value.length > 0; }), await P.evaluate(() => (document.getElementById('omcRegCo') || {}).value));
    await P.evaluate(() => { for (const [id, v] of [['omcRegCo', 'アザー商事'], ['omcRegN', '友田']]) { const i = document.getElementById(id); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); } }); await P.waitForTimeout(200);
    if (process.env.NCSHOT) { try { await P.evaluate(id => { const x = document.querySelector('#omcIdx .omc-ix[data-id="' + id + '"]'); if (x) x.click(); }, NW); await P.waitForTimeout(300); await P.evaluate(() => { const r = document.querySelector('#omcList .omc-reg'); if (r) r.scrollIntoView({ block: 'center' }); }); await P.waitForTimeout(200); const b = await P.$('#omcModal .omc-box'); if (b) await b.screenshot({ path: process.env.NCSHOT, timeout: 5000 }); } catch (e) { console.log('写真なし', e.message.split('\n')[0]); } }
    ok('新しい会社：承認制のメンバーはボタンが［📨 申請する］・打った名前は残る', /申請する/.test(await T('#omcList .omc-reg [data-omc="regsave"]') || '') && (await P.evaluate(() => document.getElementById('omcRegCo').value)) === 'アザー商事', await T('#omcList .omc-reg'));
    await C('#omcList [data-omc="regsave"]'); await P.waitForTimeout(500);
    const rq = await P.evaluate(() => window.__reqLog);
    ok('新しい会社：申請に会社名と担当者（メール・名前）を入れる', rq.length === 1 && rq[0].v === 'アザー商事' && rq[0].o.details.contacts[0].email === NWA && rq[0].o.details.contacts[0].name === '友田', rq);
    await P.evaluate(() => { window.statsIsApprovalOn = window.__orgAppr; window.statsMasterRequest = window.__orgReq; });
    // 管理者＝その場で登録
    await C('#omcList .omc-m[data-id="' + NW + '"] [data-omc="reg"]'); await P.waitForTimeout(200);
    await P.evaluate(() => { const c = document.getElementById('omcRegC'); c.value = '__newco'; c.dispatchEvent(new Event('change', { bubbles: true })); }); await P.waitForTimeout(200);
    await P.evaluate(() => { document.getElementById('omcRegCo').value = 'アザー商事'; document.getElementById('omcRegN').value = '友田'; });
    await C('#omcList [data-omc="regsave"]'); await P.waitForTimeout(800);
    const nm = await P.evaluate(() => window.__db.master_details.filter(x => x.field === 'customer' && x.value === 'アザー商事').pop());
    ok('新しい会社：管理者はマスターに登録して担当者も入れる', !!nm && nm.details.contacts.some(c => c.email === NWA && c.name === '友田'), nm);
    // AI の自動反映：だれか分かる＋送信元を確認済みだけ
    const aiOf = q => ({ v: 1, sum: 's', dls: [{ k: 'cy_cut', g: -1, d: '2026-12-18', t: '', q }], steps: [] });
    await P.evaluate(() => { document.querySelector('#omcModal [data-omc="close"]').click(); document.querySelector('#opmModal [data-opm="close"]').click(); });
    await P.waitForTimeout(300);
    await P.evaluate(r => { window.__db.ops_chat = r; }, [ml('X1', 'sato@y-unso.jp', '佐藤', UNK, { ai: aiOf('本文 X1') }), ml('X2', 'yamada@cust.jp', '山田', NG, { ai: aiOf('本文 X2') })]);
    await P.evaluate(() => window.opsAiSync()); await P.waitForTimeout(500);
    let st = await P.evaluate(() => { const v = window.__db.quote_presets.find(x => x.id === 'B1').data.fields['qf-ops']; return v ? JSON.parse(v) : { mx: [] }; });
    ok('AI：送信元を確かめられない・失敗したメールは自動では入れない', !(st.mx || []).includes('X1') && !(st.mx || []).includes('X2'), st.mx);
    await P.evaluate(r => { window.__db.ops_chat.push(r); }, ml('X3', 'yamada@cust.jp', '山田', OK, { ai: aiOf('本文 X3') }));
    await P.evaluate(() => window.opsAiSync()); await P.waitForTimeout(500);
    st = await P.evaluate(() => JSON.parse(window.__db.quote_presets.find(x => x.id === 'B1').data.fields['qf-ops']));
    ok('AI：担当者で送信元を確認済みのメールは自動で入れる', (st.mx || []).includes('X3') && (st.dl.find(x => x.k === 'cy_cut') || {}).d === '2026-12-18', st.mx);
    ok('ページのエラーなし（差出人）', A.errs.length === 0, A.errs);
    await A.ctx.close();
  }

  // ✉️ 見積画面の「申し送り」にもメール（見積の段階・2026-12）
  {
    const Q = await open({ md: [{ field: 'sv', value: 'Y運送', details: { contacts: [{ name: '佐藤', email: 'sato@y-unso.jp' }] } }],
      oc: [{ id: 'QM1', target: 'q:B3', kind: 'mail', body: '20ft 1本 USD 300 です。', created_by: 'sato@y-unso.jp', created_at: '2026-12-10T01:00:00Z',
        mail: { from: 'sato@y-unso.jp', name: '佐藤', subject: '見積回答', to: ['me@x.com', 'c-k7f3q9x2ab@fwd-mail.com'], cc: ['tanaka@x.com', 'z1@other.jp', 'z2@other.jp', 'z3@other.jp', 'z4@other.jp'], auth: { spf: 'pass', dkim: 'pass', dmarc: 'pass', ok: true } } }],
      qc: [{ id: 'C1', preset_id: 'B3', body: '先に AIR も聞く', created_by: 'tanaka@x.com', created_at: '2026-12-09T00:00:00Z' },
        { id: 'C2', preset_id: 'B3', body: '回答そろった', created_by: 'tanaka@x.com', created_at: '2026-12-11T00:00:00Z' }] });
    const P = Q.p, T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
    const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
    await P.evaluate(() => { window.CLOUD_CONFIG.opsMailDomain = 'fwd-mail.com'; });
    await P.evaluate(() => window.cloudLoadPreset('B3')); await P.waitForTimeout(2500);
    await P.evaluate(() => window.qspSetTab('chat')); await P.waitForTimeout(800);
    ok('見積：申し送りに［✉️ アドレスを発行］の帯', !!(await P.$('#qspMailStrip [data-omc="qissue"]')), await T('#qspMailStrip'));
    const order = await P.evaluate(() => [...document.querySelectorAll('#qspChatList .cp-chat-item')].map(e => e.classList.contains('cp-chat-item--mail') ? 'M' : e.querySelector('.cp-chat-body').textContent));
    ok('見積：届いたメールを申し送りと時間の順に並べる（新しい順）', JSON.stringify(order) === JSON.stringify(['回答そろった', 'M', '先に AIR も聞く']), order);
    ok('見積：書く欄は一覧の上（新しい順なので最新のすぐそば）', await P.evaluate(() => { const i = document.querySelector('#qspPane-chat .qsp-chat-input-row'), l = document.getElementById('qspChatList'); return !!i && !!(i.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING) && getComputedStyle(l).overscrollBehaviorY === 'contain'; }));
    // 案件プレビュー（一覧から開く）の「💬 チャット」も新しい順
    await P.evaluate(() => window.cloudPreviewPreset('B3')); await P.waitForTimeout(1200);
    await P.evaluate(() => window.cpSwitchRightPane('chat')); await P.waitForTimeout(600);
    const cpOrder = await P.evaluate(() => [...document.querySelectorAll('#cpChatList .cp-chat-item .cp-chat-body')].map(e => e.textContent));
    ok('プレビュー：申し送りは新しい順・書く欄は上', JSON.stringify(cpOrder) === JSON.stringify(['回答そろった', '先に AIR も聞く']) && await P.evaluate(() => !!(document.querySelector('#cpPane_chat .cp-chat-input-row').compareDocumentPosition(document.getElementById('cpChatList')) & Node.DOCUMENT_POSITION_FOLLOWING)), cpOrder);
    await P.evaluate(() => window.closeCloudPreview()); await P.waitForTimeout(300);
    ok('見積：申し送りの 1 行に「誰から → 誰宛 ほか N 人」', /サブコン：Y運送.*→ 👤 自社 ほか 5 人/.test(await T('#qspChatList .cp-chat-item--mail .cp-chat-metatext') || '') || /サブコン：Y運送.*→ 👤 \S+ ほか 5 人/.test(await T('#qspChatList .cp-chat-item--mail .cp-chat-metatext') || ''), await T('#qspChatList .cp-chat-item--mail .cp-chat-metatext'));
    ok('見積：メールは差出人（マスターの担当者）と件名', /サブコン：Y運送/.test(await T('#qspChatList .cp-chat-item--mail') || '') && /見積回答/.test(await T('#qspChatList .cp-chat-item--mail') || ''), await T('#qspChatList .cp-chat-item--mail'));
    await C('#qspMailStrip [data-omc="qissue"]'); await P.waitForTimeout(500);
    const mb = await P.evaluate(() => window.__db.ops_mailboxes || []);
    ok('見積：発行すると q:<見積の id> のアドレス（受注後も同じ）', mb.length === 1 && mb[0].target === 'q:B3', mb);
    ok('見積：帯にアドレスと［📋 コピー］［開く］', (await T('#qspMailStrip .omc-qs-v')) === 'c-k7f3q9x2ab@fwd-mail.com' && !!(await P.$('#qspMailStrip [data-omc="qcopy"]')) && /メール 1 件/.test(await T('#qspMailStrip [data-omc="open"]') || ''), await T('#qspMailStrip'));
    await P.evaluate(() => window.quoteModeEdit()); await P.waitForTimeout(800);
    await C('#qspChatList .cp-chat-mailbtn'); await P.waitForTimeout(600);
    ok('誰から→誰宛：CC は「CC」の後ろに 4 人まで・残りは「ほか N 人」（押すと出る）', await P.evaluate(() => { const c = document.querySelector('#omcList .omc-m.is-mail .omc-flow-cc'); if (!c) return false; const shown = [...c.querySelectorAll(':scope > .omc-fc')]; const more = c.querySelector('details.omc-fmore'); return shown.length === 4 && !!more && /ほか 1 人/.test(more.querySelector('summary').textContent) && more.querySelectorAll('.omc-fc').length === 1; }), await T('#omcList .omc-m.is-mail .omc-flow'));
    ok('誰から→誰宛：サブコンからのメールは「🚚 サブコン」の丸い印と「Y運送」・自社の宛先は 👤', await P.evaluate(() => { const f = document.querySelector('#omcList .omc-m.is-mail .omc-flow'); return !!f && f.querySelector('.omc-fc.is-from').classList.contains('is-sv') && /Y運送/.test(f.querySelector('.omc-fc.is-from').textContent) && !!f.parentNode.querySelector(':scope > .omc-av.is-sv') && !!f.querySelector('.omc-fc.is-team') && /社外から/.test(f.querySelector('.omc-dir').textContent); }), await T('#omcList .omc-m.is-mail .omc-flow'));
    ok('見積：メールを押すとチャットの画面', await P.evaluate(() => !document.getElementById('omcModal').hidden));
    ok('見積：開いている見積のメールに［📥 見積に取り込む］（サブコンの明細として）', !!(await P.$('#omcList [data-omc="eimp"]')) && /Y運送/.test(await T('#omcList .omc-imp') || ''), await T('#omcList .omc-imp'));
    await C('#omcList [data-omc="eimp"]'); await P.waitForTimeout(600);
    const ei = await P.evaluate(() => ({ chat: !document.getElementById('omcModal').hidden, open: document.getElementById('emailImportModal').classList.contains('open'), text: document.getElementById('eiText').value, sv: document.getElementById('emailImportBox').classList.contains('ei-sv-ctx'), step: document.getElementById('emailImportBox').dataset.eiStep }));
    ok('見積：取り込むとメール取込の「① 貼る」に本文が入る（読み取りは人が押す）', !ei.chat && ei.open && /件名：見積回答/.test(ei.text) && /USD 300/.test(ei.text) && ei.step === 'paste', ei);
    ok('見積：サブコンと分かればサブコン専用の入口', ei.sv, ei);
    await P.evaluate(() => window.closeEmailImport()); await P.waitForTimeout(200);
    await P.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await P.waitForTimeout(1500);
    const cc = await P.evaluate(() => { const b = document.querySelector('#qpdListWrap .cloud-card-chat[data-cid="B3"] .ccc-count'); return b ? b.textContent : null; });
    ok('見積：一覧のカードの申し送りにメールの数', /申し送り 2 ・ ✉ 1/.test(cc || ''), cc);
    await P.evaluate(() => document.querySelector('#qpdListWrap .cloud-card-chat[data-cid="B3"] .ccc-toggle').click()); await P.waitForTimeout(600);
    ok('一覧のカード：申し送りを開くとアドレスの帯', (await T('#qpdListWrap .cloud-card-chat[data-cid="B3"] .ccc-mailstrip .omc-qs-v')) === 'c-k7f3q9x2ab@fwd-mail.com', await T('#qpdListWrap .cloud-card-chat[data-cid="B3"] .ccc-mailstrip'));
    ok('一覧のカード：届いたメールが並ぶ', !!(await P.$('#qpdListWrap .cloud-card-chat[data-cid="B3"] .ccc-list .cp-chat-mailbtn')));
    await P.evaluate(() => document.querySelector('#qpdListWrap .cloud-card-chat[data-cid="B1"] .ccc-toggle').click()); await P.waitForTimeout(600);
    ok('一覧のカード：アドレスがまだ無い見積は［✉️ アドレスを発行］', !!(await P.$('#qpdListWrap .cloud-card-chat[data-cid="B1"] .ccc-mailstrip [data-omc="qissue"]')), await T('#qpdListWrap .cloud-card-chat[data-cid="B1"] .ccc-mailstrip'));
    await P.evaluate(() => document.querySelector('#qpdListWrap .cloud-card-chat[data-cid="B3"] .ccc-expand').click()); await P.waitForTimeout(600);
    ok('一覧のカード：拡大表示にもアドレスの帯', !!(await P.$('#cccModal .ccc-mailstrip .omc-qs-v')));
    await P.evaluate(() => document.querySelector('#cccModal .cp-chat-mailbtn').click()); await P.waitForTimeout(600);
    ok('一覧のカード：メールを押すと拡大表示を閉じてチャットの画面', await P.evaluate(() => !document.getElementById('cccModal') && !document.getElementById('omcModal').hidden));
    await P.keyboard.press('Escape'); await P.waitForTimeout(200);
    ok('一覧のカード：Esc でチャットの画面を閉じられる', await P.evaluate(() => document.getElementById('omcModal').hidden));
    ok('ページのエラーなし（見積のメール）', Q.errs.length === 0, Q.errs);
    await Q.ctx.close();
  }

  // 📝 まとめ・🕘 変更履歴（2026-12）
  {
    const Q = await open(); const P = Q.p;
    const T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
    const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
    const logs = () => P.evaluate(() => (window.__db.ops_change_log || []).map(r => ({ kind: r.kind, item: r.item, from: r.v_from, to: r.v_to, chat: r.chat_id, q: r.q, src: r.src, target: r.target })));
    await P.evaluate(() => {
      window.CLOUD_CONFIG.opsMailDomain = 'fwd-mail.com';
      window.__db.ops_mailboxes = [{ token: 'k7f3q9x2ab', target: 'q:B1', active: true, trusted: [], ai_off: false,
        summary: { v: 1, at: '2026-12-14T09:00:00Z', n: 1, by: 'auto', headline: 'CY カット 12/18・SI 待ち', done: ['ブッキング確定'], wait: ['山田様からの SI'], next: ['12/18 までに搬入'] } }];
      window.__db.ops_chat = [{ id: 'H1', target: 'q:B1', kind: 'mail', body: 'ブッキング確定しました。CY カットは 12/18 です。ETD は 12/20 に変わりました。', created_by: 'yamada@cust.jp', created_at: new Date().toISOString(),
        mail: { from: 'yamada@cust.jp', name: '山田', subject: 'Re: ブッキング', date: '2026-12-13T01:00:00.000Z', known: true, files: [] },
        ai: { v: 1, sum: 'ブッキング確定・ETD 変更', dls: [{ k: 'cy_cut', g: -1, d: '2026-12-18', t: '', q: 'CY カットは 12/18 です。' }], steps: [], chg: [{ i: 'ETD', f: '12/18', t: '12/20', q: 'ETD は 12/20 に変わりました。' }] } }];
    });
    await P.evaluate(() => window.opsAiSync()); await P.waitForTimeout(600);
    let L = await logs();
    ok('変更履歴：AI が作業カードへ入れたら記録（🤖・根拠のメール・根拠の文・差出人）', L.some(r => r.kind === 'ai' && /CY/.test(r.item) && r.from === '' && r.to === '12/18' && r.chat === 'H1' && r.q === 'CY カットは 12/18 です。' && r.src === '山田' && r.target === 'q:B1'), L);
    await P.evaluate(() => window.opsOpen('B1')); await P.waitForTimeout(500);
    await C('#opmModal .opm-chk[data-opm="toggle"][data-i="0"]'); await P.waitForTimeout(600);
    L = await logs();
    ok('変更履歴：人が作業を済みにしたら記録（✏・未着手→済み）', L.some(r => r.kind === 'edit' && /^☑ /.test(r.item) && r.from === '未着手' && r.to === '済み'), L);
    await C('#opmModal [data-opm="close"]'); await P.waitForTimeout(300);
    await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
    ok('まとめ：見出しは一言の 1 行だけ（押すとまとめタブ）', /📝 まとめ/.test(await T('#omcSum') || '') && /CY カット 12\/18・SI 待ち/.test(await T('#omcSum')) && !/決まったこと/.test(await T('#omcSum')) && !!(await P.$('#omcSum .omc-sum-go[data-v="sum"]')) && await P.evaluate(() => document.getElementById('omcSum').getBoundingClientRect().height < 60), await T('#omcSum'));
    ok('まとめ：タブは［📝 まとめ｜やりとり｜…］・最初はやりとり', /📝 まとめ/.test(await T('#omcTabs [data-v="sum"]') || '') && await P.evaluate(() => document.querySelector('#omcTabs .omc-tab.is-on').dataset.v === 'chat'));
    await C('#omcSum .omc-sum-go'); await P.waitForTimeout(300);
    ok('まとめタブ：一言・決まったこと・待っていること・次にやること', /CY カット 12\/18・SI 待ち/.test(await T('#omcList .omc-sumt') || '') && /決まったこと\s*ブッキング確定/.test(await T('#omcList')) && /待っていること\s*山田様からの SI/.test(await T('#omcList')) && /次にやること\s*12\/18 までに搬入/.test(await T('#omcList')) && await P.evaluate(() => document.querySelector('#omcTabs .omc-tab.is-on').dataset.v === 'sum'), await T('#omcList'));
    ok('まとめタブ：見ている間は書く欄を隠す・見出しの 1 行を押すとやりとりへ戻る形', await P.evaluate(() => getComputedStyle(document.getElementById('omcSend')).display === 'none') && !!(await P.$('#omcSum .omc-sum-go[data-v="chat"]')));
    ok('まとめ：AI のまとめと分かる注意・［↻ 作り直す］', /AI のまとめです/.test(await T('#omcList')) && !!(await P.$('#omcList [data-omc="summake"]')));
    await C('#omcTabs [data-omc="tab"][data-v="chat"]'); await P.waitForTimeout(300);
    ok('メール：AI が読んだ変更を出す（✏ ETD：12/18 → 12/20）', /✏ ETD：12\/18 → 12\/20/.test(await T('#omcList .omc-m.is-mail .omc-ai') || ''), await T('#omcList .omc-m.is-mail .omc-ai'));
    ok('タブ：［やりとり｜🕘 履歴 N］', /やりとり/.test(await T('#omcTabs') || '') && /🕘 履歴\s*3/.test(await T('#omcTabs') || ''), await T('#omcTabs'));
    await C('#omcTabs [data-omc="tab"][data-v="hist"]'); await P.waitForTimeout(400);
    const H = await T('#omcList');
    ok('変更履歴：AI・人・メールに書いてあった変更が並ぶ', /🤖 AI/.test(H) && /✏ 人/.test(H) && /✉ メール/.test(H) && /ETD：12\/18 → 12\/20/.test(H) && /作業カードには入れていません/.test(H), H);
    ok('変更履歴：見ているあいだは書く欄を隠す', await P.evaluate(() => getComputedStyle(document.getElementById('omcSend')).display === 'none'));
    await C('#omcList [data-omc="histgo"][data-id="H1"]'); await P.waitForTimeout(300);
    ok('変更履歴：［元のメールを見る］でやりとりへ戻り、そのメールを光らせる', await P.evaluate(() => { const li = document.querySelector('#omcList .omc-m[data-id="H1"]'); return !!li && li.classList.contains('is-flash') && document.querySelector('#omcTabs .omc-tab.is-on').dataset.v === 'chat'; }));
    // ✎ まとめの手直し（2026-12）
    await C('#omcTabs [data-omc="tab"][data-v="sum"]'); await P.waitForTimeout(300);
    ok('手直し：まとめに［✎ 直す］', !!(await P.$('#omcList [data-omc="sumedit"]')));
    await C('#omcList [data-omc="sumedit"]'); await P.waitForTimeout(200);
    ok('手直し：押すと一言と 3 つの欄（いまの内容入り）', await P.evaluate(() => { const g = k => document.querySelector('#omcList [data-sumf="' + k + '"]'); return !!g('headline') && /CY カット 12\/18/.test(g('headline').value) && /ブッキング確定/.test(g('done').value) && !!g('wait') && !!g('next') && document.activeElement === g('headline'); }));
    await P.fill('#omcList [data-sumf="headline"]', 'ETD 12/20・SI 待ち');
    await P.fill('#omcList [data-sumf="done"]', 'ブッキング確定\n・ETD は 12/20\n\n');
    await P.evaluate(() => window.opsMailSidesOf && document.dispatchEvent(new CustomEvent('ops:hist', { detail: { target: 'q:B1' } }))); await P.waitForTimeout(400);
    ok('手直し：直している間に画面が描き直されても、打った文は消えない', await P.evaluate(() => document.querySelector('#omcList [data-sumf="headline"]').value === 'ETD 12/20・SI 待ち'));
    await C('#omcList [data-omc="sumsave"]'); await P.waitForTimeout(500);
    const sm1 = await P.evaluate(() => window.__db.ops_mailboxes[0].summary);
    ok('手直し：保存すると summary に人の版（human・だれ・いつ）と、直す前の AI の版（ai0）', sm1.headline === 'ETD 12/20・SI 待ち' && JSON.stringify(sm1.done) === JSON.stringify(['ブッキング確定', 'ETD は 12/20']) && sm1.human && sm1.human.by === 'me@x.com' && !!sm1.human.at && sm1.human.headline === 'ETD 12/20・SI 待ち' && sm1.ai0 && /CY カット 12\/18/.test(sm1.ai0.headline) && sm1.keep === false, sm1);
    ok('手直し：画面に ✎ と「自分が手直し」・引き継ぐ旨', /✎/.test(await T('#omcList .omc-sumt-hl') || '') && /自分が手直し/.test(await T('#omcList') || '') && /引き継ぎます/.test(await T('#omcList') || ''), await T('#omcList'));
    ok('手直し：🕘 履歴に「📝 まとめ」の人の変更', (await logs()).some(r => r.kind === 'edit' && r.item === '📝 まとめ' && /CY カット/.test(r.from) && r.to === 'ETD 12/20・SI 待ち'), await logs());
    await P.evaluate(() => { window.uiConfirm = async () => true; });
    await C('#omcList [data-omc="sumunedit"]'); await P.waitForTimeout(500);
    const sm2 = await P.evaluate(() => window.__db.ops_mailboxes[0].summary);
    ok('手直し：［手直しをやめる］で AI の版に戻り、human・ai0 を消す', /CY カット 12\/18/.test(sm2.headline) && !sm2.human && !sm2.ai0 && !(await P.$('#omcList [data-omc="sumunedit"]')), sm2);
    await C('#omcList [data-omc="sumedit"]'); await P.waitForTimeout(200);
    await C('#omcList [data-omc="sumcancel"]'); await P.waitForTimeout(200);
    ok('手直し：［やめる］で欄を閉じ、何も変えない', !(await P.$('#omcList .omc-sum-ed')) && JSON.stringify(await P.evaluate(() => window.__db.ops_mailboxes[0].summary)) === JSON.stringify(sm2));
    // 💬 まとめに質問（2026-12）：聞いた人の画面にだけ答え・根拠のメール・［📌 メモとして残す］
    {
      await P.evaluate(() => {
        window.__askReq = []; const of = window.fetch; window.__ofAsk = of;
        window.fetch = async (u, init) => {
          if (!String(u).includes('/functions/v1/ops-mail-in')) return of(u, init);
          const bd = JSON.parse(init.body); window.__askReq.push(bd);
          if (bd.q === '失敗') return new Response(JSON.stringify({ ok: false, error: 'ai_off', message: 'この案件のメールは AI に読ませない設定です' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
          return new Response(JSON.stringify({ ok: true, answer: 'はい、12/13 のメールでブッキングは確定しています。', found: true, refs: ['H1', 'ZZ'], n: 1, at: new Date().toISOString() }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        };
        document.querySelector('#omcTabs [data-omc="tab"][data-v="sum"]').click();
      });
      await P.waitForTimeout(100);
      ok('質問：まとめの中に「💬 まとめに質問」の欄と［聞く］・伏せて送る旨', !!(await P.$('#omcList #omcAskQ')) && !!(await P.$('#omcList [data-omc="ask"]')) && /名前・会社名は伏せて送ります/.test(await T('#omcList') || ''), await T('#omcList'));
      await P.click('#omcAskQ'); await P.keyboard.type('ブッキングは取れた？');
      await P.evaluate(() => document.dispatchEvent(new CustomEvent('ops:hist', { detail: { target: 'q:B1' } }))); await P.waitForTimeout(300);
      ok('質問：打っている間に描き直されても、打った文と焦点は消えない', await P.evaluate(() => { const i = document.getElementById('omcAskQ'); return !!i && i.value === 'ブッキングは取れた？' && document.activeElement === i; }));
      const n0 = await P.evaluate(() => (window.__db.ops_chat || []).length);
      await P.keyboard.press('Enter'); await P.waitForTimeout(500);
      ok('質問：Enter で関数に頼む（op=ask・この案件・質問の文）', JSON.stringify(await P.evaluate(() => window.__askReq)) === JSON.stringify([{ op: 'ask', target: 'q:B1', q: 'ブッキングは取れた？' }]), await P.evaluate(() => window.__askReq));
      const A = await T('#omcList .omc-ask-a');
      ok('質問：答え（Q と A）と「あなたの画面にだけ」の注意を出す', /Q\. ブッキングは取れた？/.test(A || '') && /ブッキングは確定/.test(A || '') && /あなたの画面にだけ/.test(A || ''), A);
      ok('質問：もとにしたメールを札で出す（無い id は出さない）', await P.evaluate(() => { const b = [...document.querySelectorAll('#omcList .omc-ask-ref')]; return b.length === 1 && b[0].dataset.id === 'H1' && /Re: ブッキング/.test(b[0].textContent); }));
      if (process.env.ASK_SHOT) await P.screenshot({ path: process.env.ASK_SHOT });   // 💬 質問の答えの写真（ASK_SHOT=<png>）
      ok('質問：答えは保存しない（チャットの行は増えない）', (await P.evaluate(() => (window.__db.ops_chat || []).length)) === n0);
      ok('質問：聞いたあとは欄を空に', await P.evaluate(() => document.getElementById('omcAskQ').value === ''));
      await C('#omcList [data-omc="asksave"]'); await P.waitForTimeout(500);
      const nt = await P.evaluate(() => (window.__db.ops_chat || []).filter(r => r.kind === 'note').map(r => r.body));
      ok('質問：［📌 メモとして残す］で質問と答えを社内の書き込みに', nt.some(b => /💬 AI に質問：ブッキングは取れた？/.test(b) && /🤖 答え（AI/.test(b) && /ブッキングは確定/.test(b)) && /メモに残しました/.test(await T('#omcList') || ''), nt);
      await C('#omcList .omc-ask-ref[data-id="H1"]'); await P.waitForTimeout(300);
      ok('質問：もとにしたメールを押すと、そのメールを光らせる', await P.evaluate(() => { const li = document.querySelector('#omcList .omc-m[data-id="H1"]'); return !!li && li.classList.contains('is-flash'); }));
      await C('#omcTabs [data-omc="tab"][data-v="sum"]'); await P.waitForTimeout(300);
      await P.fill('#omcAskQ', '失敗'); await C('#omcList [data-omc="ask"]'); await P.waitForTimeout(500);
      ok('質問：断られたら前の答えは残し、打った文も残す', /ブッキングは確定/.test(await T('#omcList .omc-ask-a') || '') && (await P.evaluate(() => document.getElementById('omcAskQ').value)) === '失敗');
      await C('#omcList [data-omc="askclear"]'); await P.waitForTimeout(200);
      ok('質問：［消す］で答えを消す', !(await P.$('#omcList .omc-ask-a')));
      await P.evaluate(() => { window.fetch = window.__ofAsk; });
    }
    // 📝 まとめから作業カードへ（2026-12）：1 行ごとに［＋ 作業カードへ］→ 新しい作業として足す／いまの作業の記録に書く
    {
      await C('#omcTabs [data-omc="tab"][data-v="sum"]'); await P.waitForTimeout(300);
      const card = await P.evaluate(() => window.opsSumCard('q:B1'));
      ok('作業カードへ：受注した案件は書ける（作業の一覧あり）', card.ok && card.steps.length > 0, card);
      ok('作業カードへ：1 行ごとに［＋ 作業カードへ］', (await P.$$('#omcList .omc-sumt-add')).length === 3, await P.$$eval('#omcList .omc-sumt-add', x => x.length));
      await C('#omcList .omc-sumt-sec.is-next .omc-sumt-add'); await P.waitForTimeout(200);
      ok('作業カードへ：次にやることは［☑ 新しい作業として足す］が先・期限「12/18」も入れる・記録に書く作業を選べる', await P.evaluate(() => {
        const pp = document.querySelector('#omcList .omc-sumt-pop'); if (!pp) return false;
        const bs = [...pp.querySelectorAll('button.opm-btn')];
        return bs[0].dataset.omc === 'sumtnew' && bs[0].classList.contains('opm-btn-pri') && /期限「12\/18」/.test(pp.textContent) && pp.querySelector('[data-sumdue]').checked && pp.querySelectorAll('[data-sumpick] option').length > 1;
      }));
      if (process.env.SUMT_SHOT) await P.screenshot({ path: process.env.SUMT_SHOT });   // 📝 まとめタブの写真（SUMT_SHOT=<png>）
      await C('#omcList [data-omc="sumtnew"]'); await P.waitForTimeout(600);
      const ops1 = await P.evaluate(() => JSON.parse(window.__db.quote_presets.find(x => x.id === 'B1').data.fields['qf-ops']));
      const y = (ops1.s || []).find(x => x.sm);
      ok('作業カードへ：足した作業に「まとめから」の印（文・組・時刻）と期限', !!y && y.l === '12/18 までに搬入' && y.sm.k === 'next' && y.sm.t === '12/18 までに搬入' && /-12-18$/.test(y.due) && !y.d, y);
      ok('作業カードへ：足した行は「✓ 作業に足しました」（もう押せない）', /✓ 作業に足しました/.test(await T('#omcList .omc-sumt-sec.is-next') || '') && !(await P.$('#omcList .omc-sumt-sec.is-next .omc-sumt-add')), await T('#omcList .omc-sumt-sec.is-next'));
      ok('作業カードへ：同じ 1 行は 2 回足さない', (await P.evaluate(() => window.opsSumTaskAdd('q:B1', { t: '12/18 までに搬入', k: 'next' }))) === '' && (await P.evaluate(() => JSON.parse(window.__db.quote_presets.find(x => x.id === 'B1').data.fields['qf-ops']).s.filter(x => x.sm).length)) === 1);
      await C('#omcList .omc-sumt-sec.is-done .omc-sumt-add'); await P.waitForTimeout(200);
      ok('作業カードへ：決まったことは［記録に書く］が先', await P.evaluate(() => { const bs = [...document.querySelectorAll('#omcList .omc-sumt-pop button.opm-btn')]; return bs[0].dataset.omc === 'sumtnote' && bs[0].classList.contains('opm-btn-pri'); }));
      const sid = await P.evaluate(() => { const o = [...document.querySelectorAll('#omcList [data-sumpick] option')].find(x => x.value); return o ? o.value : ''; });
      await P.selectOption('#omcList [data-sumpick]', sid); await P.focus('#omcList [data-sumpick]');
      await P.evaluate(() => document.dispatchEvent(new CustomEvent('ops:hist', { detail: { target: 'q:B1' } }))); await P.waitForTimeout(300);
      ok('作業カードへ：作業を選んでいる間に描き直されても、選んだ作業は残る', (await P.evaluate(() => document.querySelector('#omcList [data-sumpick]').value)) === sid);
      await C('#omcList [data-omc="sumtnote"]'); await P.waitForTimeout(500);
      const nts = await P.evaluate(() => (window.__db.ops_notes || []).map(n => ({ t: n.target, s: n.step_id, b: n.body })));
      ok('作業カードへ：選んだ作業の記録（やりとり）に「📝 まとめから（決まったこと）：…」', nts.some(n => n.t === 'q:B1' && n.s === sid && n.b === '📝 まとめから（決まったこと）：ブッキング確定'), nts);
      ok('作業カードへ：書いた行は「✓ 記録に書きました（作業名）」', /✓ 記録に書きました/.test(await T('#omcList .omc-sumt-sec.is-done') || ''), await T('#omcList .omc-sumt-sec.is-done'));
      await C('#omcList .omc-sumt-sec.is-wait .omc-sumt-add'); await P.waitForTimeout(200);
      await C('#omcList [data-omc="sumtnote"]'); await P.waitForTimeout(300);
      ok('作業カードへ：作業を選ばずに［記録に書く］なら書かない', (await P.evaluate(() => (window.__db.ops_notes || []).length)) === nts.length && !!(await P.$('#omcList .omc-sumt-pop')));
      await C('#omcList [data-omc="sumtx"]'); await P.waitForTimeout(200);
      ok('作業カードへ：［やめる］で閉じる', !(await P.$('#omcList .omc-sumt-pop')));
      // 受注前の見積（作業カードが無い）
      await C('#omcModal [data-omc="close"]'); await P.waitForTimeout(200);
      await P.evaluate(() => { window.__db.ops_mailboxes.push({ token: 'b3tok00000', target: 'q:B3', active: true, trusted: [], ai_off: false, summary: { v: 1, at: '2026-12-14T09:00:00Z', n: 1, by: 'auto', headline: '見積の相談中', done: [], wait: ['お客様の返事'], next: ['料金を出す'] } }); });
      await P.evaluate(() => window.opsMailOpen('q:B3', '下書き案件')); await P.waitForTimeout(900);
      await C('#omcTabs [data-omc="tab"][data-v="sum"]'); await P.waitForTimeout(300);
      ok('作業カードへ：受注前の見積は［＋］を出さず「受注して作業カードができると」', !(await P.$('#omcList .omc-sumt-add')) && /受注して作業カードができると/.test(await T('#omcList .omc-sumt-nocard') || ''), await T('#omcList'));
      await C('#omcModal [data-omc="close"]'); await P.waitForTimeout(200);
      await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
    }
    // ［📝 まとめを作る］（まだまとめが無い）
    await P.evaluate(() => {
      window.__db.ops_mailboxes[0].summary = null; window.__sumReq = [];
      const of = window.fetch;
      window.fetch = async (u, init) => {
        if (!String(u).includes('/functions/v1/ops-mail-in')) return of(u, init);
        window.__sumReq.push(JSON.parse(init.body));
        const summary = { v: 1, at: new Date().toISOString(), n: 1, by: 'me@x.com', headline: '作り直したまとめ', done: [], wait: [], next: ['お客様へ連絡'] };
        window.__db.ops_mailboxes[0].summary = summary;
        return new Response(JSON.stringify({ ok: true, result: 'ok', summary }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
    });
    await C('#omcModal [data-omc="close"]'); await P.waitForTimeout(200);
    await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
    ok('まとめ：まだ無ければ灰の 1 行と［📝 まとめを作る］', /(まだまとめはありません|メールが 2 通以上届くと、AI がまとめます)/.test(await T('#omcSum') || '') && !!(await P.$('#omcSum [data-omc="summake"]')), await T('#omcSum'));
    await C('#omcSum [data-omc="summake"]'); await P.waitForTimeout(600);
    ok('まとめ：押すと関数に頼んで（op=summary・この案件）、できたまとめを出す（作った人つき）', (await P.evaluate(() => JSON.stringify(window.__sumReq))) === JSON.stringify([{ op: 'summary', target: 'q:B1' }]) && /作り直したまとめ/.test(await T('#omcSum') || '') && /自分が作成/.test(await T('#omcList') || ''), await T('#omcSum'));
    // 📦 分納にした見積（2026-12）：アドレスが見積に残っていれば［分納1 へ移す］、移したあとは「分納1 で扱います」
    {
      await C('#omcModal [data-omc="close"]'); await P.waitForTimeout(200);
      await P.evaluate(() => {
        window.__s1 = window.opsSplit1Of; window.opsSplit1Of = async pid => pid === 'B1' ? { id: 'J-S1', title: '輸出FCL案件（分納1）' } : null;
        window.__spReq = []; const of2 = window.fetch; window.__of2 = of2;
        window.fetch = async (u, init) => {
          if (!String(u).includes('/functions/v1/ops-mail-in')) return of2(u, init);
          const bd = JSON.parse(init.body); window.__spReq.push(bd);
          return new Response(JSON.stringify({ ok: true, box: true, moved: 3, fail: 0 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        };
        window.uiConfirm = async () => true;
      });
      await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
      const ad = await T('#omcAddr');
      ok('分納：見積のチャットに「📦 分納になりました」と［アドレスとチャットを分納1 へ移す］', /分納になりました/.test(ad || '') && !!(await P.$('#omcAddr [data-omc="s1move"]')), ad);
      await C('#omcAddr [data-omc="s1move"]'); await P.waitForTimeout(900);
      ok('分納：押すと関数に頼む（op=splitmove・見積→分納1）', (await P.evaluate(() => JSON.stringify(window.__spReq))) === JSON.stringify([{ op: 'splitmove', from: 'q:B1', to: 'j:J-S1' }]), await P.evaluate(() => window.__spReq));
      ok('分納：移したあとは分納1 のチャットが開く', /分納1/.test(await T('#omcSub') || ''), await T('#omcSub'));
      // 移したあと（見積にアドレスが無い）は発行ボタンを出さず、分納1 へ案内
      await P.evaluate(() => { window.__bxKeep = window.__db.ops_mailboxes.splice(0); });
      await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
      ok('分納：見積にアドレスが無ければ［アドレスを発行］ではなく［分納1 のチャットを開く］', !(await P.$('#omcAddr [data-omc="issue"]')) && !!(await P.$('#omcAddr [data-omc="s1open"]')) && /分納1/.test(await T('#omcAddr') || ''), await T('#omcAddr'));
      const qs = await P.evaluate(async () => { await window.opsMailQuoteLoad('q:B1'); return window.opsMailQuoteStripHtml('q:B1', 'x'); });
      ok('分納：見積の申し送りの帯も「分納1 で扱います」（発行ボタンなし）', /分納1/.test(qs) && /qs1open/.test(qs) && !/qissue/.test(qs), qs);
      // 🔁 レギュラー（見積をつないだ進行も同じ）：呼び方が「進行」になる（2026-12）
      await P.evaluate(() => { window.__db.ops_mailboxes.push(...(window.__bxKeep || [])); window.opsSplit1Of = async pid => pid === 'B1' ? { id: 'J-R1', title: '毎月便', kind: 'regular' } : null; });
      await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
      const adR = await T('#omcAddr');
      ok('レギュラー：見積のチャットに「🔁 レギュラーの進行になりました」と［アドレスとチャットを進行 へ移す］', /レギュラーの進行になりました/.test(adR || '') && /進行 へ移す/.test(adR || '') && !/分納/.test(adR || '') && !!(await P.$('#omcAddr [data-omc="s1move"]')), adR);
      await P.evaluate(() => { window.opsSplit1Of = async pid => pid === 'B1' ? { id: 'J-L1', title: 'スポット便', kind: 'link' } : null; });
      const qsL = await P.evaluate(async () => { await window.opsMailQuoteLoad('q:B1'); return window.opsMailQuoteStripHtml('q:B1', 'x'); });
      ok('つないだ進行：申し送りの帯は「🔗 進行とつなぎました」［進行 へ移す］', /進行とつなぎました/.test(qsL) && /qs1move/.test(qsL) && !/分納/.test(qsL), qsL);
      await P.evaluate(() => { window.opsSplit1Of = window.__s1; window.fetch = window.__of2; });
      await C('#omcModal [data-omc="close"]'); await P.waitForTimeout(200);
    }
    // 📂 案件を開く（2026-12・ユーザー「チャットから案件に飛べるように」）：見出しの案件名の横（窓で開いたとき。案件の画面のタブの中では出さない＝Design 63）
    {
      await P.evaluate(() => { window.__ot = []; window.__oot = window.opsOpenTarget; window.__oio = window.opsTargetIsOpen; window.opsOpenTarget = t => { window.__ot.push(t); return Promise.resolve(true); }; window.opsTargetIsOpen = () => false; });
      await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件', { noCase: true })); await P.waitForTimeout(700);
      const cb = await P.evaluate(() => { const b = document.getElementById('omcCase'), r = b.getBoundingClientRect(); return { on: !b.hidden && r.width > 0, t: b.textContent, inHead: !!b.closest('.omc-head-t') }; });
      ok('案件を開く：見出しの案件名の横に［📂 案件を開く ›］', cb.on && cb.inHead && /案件を開く/.test(cb.t), cb);
      if (process.env.CJSHOT) { await P.screenshot({ path: process.env.CJSHOT }); process.exit(0); }
      await C('#omcCase'); await P.waitForTimeout(300);
      ok('案件を開く：押すとチャットを閉じて、その案件を開く（q:B1）', (await P.evaluate(() => document.getElementById('omcModal').hidden && window.__ot.join() === 'q:B1')), await P.evaluate(() => window.__ot));
      await P.evaluate(() => { window.__ot = []; window.opsTargetIsOpen = () => true; });
      await P.evaluate(() => window.opsMailOpen('j:J1', '進行', { noCase: true })); await P.waitForTimeout(700);
      await C('#omcCase'); await P.waitForTimeout(300);
      ok('案件を開く：その案件の画面から開いたチャットなら、閉じて戻るだけ（開き直さない）', (await P.evaluate(() => document.getElementById('omcModal').hidden && window.__ot.length === 0)));
      await P.evaluate(() => { window.opsOpenTarget = window.__oot; window.opsTargetIsOpen = window.__oio; });
    }
    // AI に読ませない案件
    await P.evaluate(() => { window.__db.ops_mailboxes[0].ai_off = true; });
    await C('#omcModal [data-omc="close"]'); await P.waitForTimeout(200);
    await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
    ok('まとめ：「AI に読ませない」案件は作らない（その旨を出す）', /AI のまとめは止めています（⚙ から）/.test(await T('#omcSum') || ''), await T('#omcSum'));
    // 変更履歴の表がまだ無い
    await P.evaluate(() => { window.__missing.push('ops_change_log'); });
    await C('#omcModal [data-omc="close"]'); await P.waitForTimeout(200);
    await P.evaluate(() => { window.__db.ops_chat[0].ai.chg = []; window.opsMailOpen('q:B1', '輸出FCL案件'); }); await P.waitForTimeout(900);
    await C('#omcTabs [data-omc="tab"][data-v="hist"]'); await P.waitForTimeout(400);
    ok('変更履歴：表がまだ無いときは案内（SQL ⑤）', /⑤ を実行すると記録が始まります/.test(await T('#omcList') || ''), await T('#omcList'));
    ok('ページのエラーなし（まとめ・変更履歴）', Q.errs.length === 0, Q.errs);
    await Q.ctx.close();
  }

  // 🔀 別の案件のメールかもしれない（2026-12）
  {
    const Q = await open(); const P = Q.p;
    const T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
    const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
    const okBtn = () => P.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /^(移す|OK)$/.test(x.textContent.trim())); b && b.click(); return !!b; });
    await P.evaluate(() => {
      window.CLOUD_CONFIG.opsMailDomain = 'fwd-mail.com';
      window.__db.ops_mailboxes = [{ token: 'k7f3q9x2ab', target: 'q:B1', active: true, trusted: [], ai_off: false }];
      const now = new Date().toISOString();
      const ai = { v: 1, sum: '搬入日の問い合わせ', dls: [{ k: 'cy_cut', g: -1, d: '2026-12-18', t: '', q: 'EXP2612999-00 の件、搬入日を教えてください。' }], steps: [] };
      window.__db.ops_chat = [
        { id: 'X1', target: 'q:B1', kind: 'mail', body: 'EXP2612999-00 の件、搬入日を教えてください。', created_by: 'yamada@cust.jp', created_at: now,
          mail: { from: 'yamada@cust.jp', name: '山田', subject: 'Re: ブッキング', known: true, files: [], stray: { why: ['ref'], refs: [{ no: 'EXP2612999-00', t: 'q:B2' }] } }, ai },
        { id: 'X2', target: 'q:B1', kind: 'mail', body: '新しく大阪から釜山へ出したいです。', created_by: 'yamada@cust.jp', created_at: now,
          mail: { from: 'yamada@cust.jp', name: '山田', subject: '新規お見積依頼', known: true, files: [], stray: { why: ['old'], refs: [], st: '失注', days: 3 } } },
        { id: 'X3', target: 'q:B1', kind: 'mail', body: 'ふつうのメール', created_by: 'yamada@cust.jp', created_at: now,
          mail: { from: 'yamada@cust.jp', name: '山田', subject: 'Re: ブッキング', known: true, files: [] }, ai: { v: 1, sum: 'x', dls: [], steps: [], other: { why: '別区間の新しい依頼', q: 'ふつうのメール' } } },
        { id: 'X4', target: 'q:B1', kind: 'mail', body: '移してきたメール', created_by: 'sato@cust.jp', created_at: now,
          mail: { from: 'sato@cust.jp', name: '佐藤', subject: 'x', known: true, files: [], moved: { from: 'q:B2', by: 'tanaka@x.com', at: now } } },
      ];
      window.__inReq = [];
      const of = window.fetch;
      window.fetch = async (u, init) => {
        if (!String(u).includes('/functions/v1/ops-mail-in')) return of(u, init);
        const b = JSON.parse(init.body); window.__inReq.push(b);
        const r = window.__db.ops_chat.find(x => x.id === b.id);
        if (b.op === 'strayok') { r.mail = Object.assign({}, r.mail, b.undo ? {} : { strayOk: { by: 'me@x.com', at: new Date().toISOString() } }); if (b.undo) delete r.mail.strayOk;
          return new Response(JSON.stringify({ ok: true, mail: r.mail }), { status: 200 }); }
        r.target = b.to; r.mail = Object.assign({}, r.mail, { moved: { from: 'q:B1', by: 'me@x.com', at: new Date().toISOString() } }); delete r.mail.stray;
        return new Response(JSON.stringify({ ok: true, target: b.to, mail: r.mail }), { status: 200 });
      };
    });
    await P.evaluate(() => window.opsAiSync()); await P.waitForTimeout(600);
    ok('別の案件：印のあるメールは AI の自動反映を止める', await P.evaluate(() => window.opsAiApplied('q:B1', 'X1') !== true && window.opsAiApplied('q:B1', 'X3') !== true));
    ok('別の案件：OpsSender.strayHold（印あり・AI の判断・確かめた・移した）', await P.evaluate(() => { const H = window.OpsSender.strayHold; return H({ mail: { stray: { why: ['ref'] } } }) && H({ mail: {}, ai: { other: { why: 'x' } } }) && !H({ mail: { stray: {}, strayOk: {} } }) && !H({ mail: { stray: {}, moved: {} } }) && !H({ mail: {} }); }));
    await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
    const S1 = await T('#omcList .omc-m[data-id="X1"] .omc-stray');
    ok('別の案件：番号の理由と移す先の案件名（［「輸入AIR案件」へ移す］）', /別の案件のメールかもしれません/.test(S1 || '') && /EXP2612999-00/.test(S1) && /輸入AIR案件/.test(S1) && !!(await P.$('#omcList .omc-m[data-id="X1"] [data-omc="smove"][data-to="q:B2"]')), S1);
    ok('別の案件：AI の欄は「自動では入れていません」と［反映する］', /別の案件のメールかもしれないため、自動では入れていません/.test(await T('#omcList .omc-m[data-id="X1"] .omc-ai') || ''), await T('#omcList .omc-m[data-id="X1"] .omc-ai'));
    ok('別の案件：終わった案件に新しい件名（失注）', /この案件は「失注」です/.test(await T('#omcList .omc-m[data-id="X2"] .omc-stray') || ''), await T('#omcList .omc-m[data-id="X2"] .omc-stray'));
    ok('別の案件：AI の判断（理由と根拠）', /AI：別区間の新しい依頼/.test(await T('#omcList .omc-m[data-id="X3"] .omc-stray') || '') && /「ふつうのメール」/.test(await T('#omcList .omc-m[data-id="X3"] .omc-stray') || ''));
    ok('別の案件：移してきたメールに「どこから・だれが」', /「[^」]*輸入AIR案件」のチャットから移しました（田中/.test(await T('#omcList .omc-m[data-id="X4"] .omc-moved') || ''), await T('#omcList .omc-m[data-id="X4"] .omc-moved'));
    ok('別の案件：印の無いメールにも［🔀 別の案件へ移す］', !!(await P.$('#omcList .omc-m[data-id="X4"] .omc-mv [data-omc="spick"]')) && !(await P.$('#omcList .omc-m[data-id="X1"] .omc-mv [data-omc="spick"]')));
    // ✓ この案件で合っている
    await C('#omcList .omc-m[data-id="X2"] [data-omc="sok"]'); await P.waitForTimeout(500);
    ok('合っている：関数に op=strayok を頼み、印が「確かめました」に変わる', (await P.evaluate(() => JSON.stringify(window.__inReq[0]))) === JSON.stringify({ op: 'strayok', id: 'X2' }) && /自分 が「この案件で合っている」と確かめました/.test(await T('#omcList .omc-m[data-id="X2"] .omc-moved.is-ok') || '') && !(await P.$('#omcList .omc-m[data-id="X2"] .omc-stray')), await T('#omcList .omc-m[data-id="X2"]'));
    await C('#omcList .omc-m[data-id="X2"] [data-omc="sokundo"]'); await P.waitForTimeout(500);
    ok('合っている：取り消すと印が戻る', !!(await P.$('#omcList .omc-m[data-id="X2"] .omc-stray')));
    // 🔀 移す（候補から）
    await C('#omcList .omc-m[data-id="X1"] [data-omc="smove"][data-to="q:B2"]'); await P.waitForTimeout(300);
    ok('移す：確かめる（移した先で AI が読み直す）', /このメールを「[^」]*輸入AIR案件」へ移しますか/.test(await T('.confirm-overlay') || '') && /AI がもう一度読みます/.test(await T('.confirm-overlay') || ''), await T('.confirm-overlay'));
    await okBtn(); await P.waitForTimeout(600);
    ok('移す：関数に op=move・移す先を頼み、このチャットから消える', (await P.evaluate(() => JSON.stringify(window.__inReq[window.__inReq.length - 1]))) === JSON.stringify({ op: 'move', id: 'X1', to: 'q:B2' }) && !(await P.$('#omcList .omc-m[data-id="X1"]')));
    // ほかの案件を選んで移す
    await C('#omcList .omc-m[data-id="X4"] [data-omc="spick"]'); await P.waitForTimeout(600);
    const pk = await T('#omcList .omc-m[data-id="X4"] .omc-pick');
    ok('選んで移す：案件の一覧（いまの案件は出さない）', /輸入AIR案件/.test(pk || '') && /下書き案件/.test(pk) && !/輸出FCL案件/.test(pk), pk);
    await C('#omcList .omc-m[data-id="X4"] .omc-pick [data-omc="smove"][data-to="q:B3"]'); await P.waitForTimeout(300);
    await okBtn(); await P.waitForTimeout(600);
    ok('選んで移す：選んだ案件へ移す', (await P.evaluate(() => JSON.stringify(window.__inReq[window.__inReq.length - 1]))) === JSON.stringify({ op: 'move', id: 'X4', to: 'q:B3' }) && !(await P.$('#omcList .omc-m[data-id="X4"]')));
    ok('ページのエラーなし（別の案件）', Q.errs.length === 0, Q.errs);
    await Q.ctx.close();
  }

  // 🙏 お礼・了解だけのメールの畳みは 2026-12 にやめた（大事なメールを見落とさないため）＝既定では畳まない・新着に数える
  {
    const Q = await open(); const P = Q.p;
    const T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
    await P.evaluate(() => {
      window.CLOUD_CONFIG.opsMailDomain = 'fwd-mail.com';
      window.__db.ops_mailboxes = [{ token: 'k7f3q9x2ab', target: 'q:B1', active: true, trusted: [], ai_off: false }];
      const t = m => new Date(Date.now() - m * 60e3).toISOString();
      const M = (id, body, mins, mail, ai) => ({ id, target: 'q:B1', kind: 'mail', body, created_by: 'yamada@cust.jp', created_at: t(mins), mail: Object.assign({ from: 'yamada@cust.jp', name: '山田', subject: 'Re: ブッキング', known: true, files: [] }, mail || {}), ai: ai || null });
      window.__db.ops_chat = [
        M('A0', 'ブッキングをお願いします。', 50),
        M('A1', 'ありがとうございます。承知しました。', 40, { ack: { w: 'ありがと' } }),
        M('A2', 'Well received with thanks.', 30, {}, { v: 1, sum: 'お礼', dls: [], steps: [], ack: true }),
        M('A5', '了解です。', 20, { ack: { w: '了解' }, ackSet: { v: 'yes', by: 'me@x.com', at: new Date().toISOString() } }),
      ];
    });
    ok('お礼の畳みをやめた：isAck はいつも false（言葉・AI・手で決めたものでも）', await P.evaluate(() => { const I = window.OpsSender.isAck; return !I({ ack: { w: 'x' } }) && !I({}, { ack: true }) && !I({ ackSet: { v: 'yes' } }); }));
    await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
    const ids = await P.evaluate(() => [...document.querySelectorAll('#omcIdx .omc-ix[data-id]')].map(x => x.dataset.id));
    ok('お礼の畳みをやめた：一覧に全部出て、畳みの行・札・説明が無い', JSON.stringify(ids) === JSON.stringify(['A5', 'A2', 'A1', 'A0']) && !(await P.$('#omcIdx .omc-ix-ack')) && !/🙏 お礼/.test(await T('#omcIdx') || '') && !(await P.$('#omcList .omc-ack')), [ids, await T('#omcIdx')]);
    ok('お礼の畳みをやめた：いちばん新しいメール（お礼でも）を選ぶ', await P.evaluate(() => document.querySelector('#omcIdx .omc-ix.is-sel').dataset.id === 'A5'));
    ok('お礼の畳みをやめた：［⋯］に「お礼・了解だけにする」を出さない', !(await P.$('#omcList [data-omc="ackset"]')));
    ok('ページのエラーなし（お礼の畳みをやめた）', Q.errs.length === 0, Q.errs);
    await Q.ctx.close();
  }

  // （戻すとき用）window.OPS_ACK_FOLD = true のときだけ、前の畳みが動く
  {
    const Q = await open(); const P = Q.p;
    await P.evaluate(() => { window.OPS_ACK_FOLD = true; });
    const T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
    const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
    await P.evaluate(() => {
      window.CLOUD_CONFIG.opsMailDomain = 'fwd-mail.com';
      window.__db.ops_mailboxes = [{ token: 'k7f3q9x2ab', target: 'q:B1', active: true, trusted: [], ai_off: false }];
      const t = m => new Date(Date.now() - m * 60e3).toISOString();
      const M = (id, body, mins, mail, ai) => ({ id, target: 'q:B1', kind: 'mail', body, created_by: 'yamada@cust.jp', created_at: t(mins), mail: Object.assign({ from: 'yamada@cust.jp', name: '山田', subject: 'Re: ブッキング', known: true, files: [] }, mail || {}), ai: ai || null });
      window.__db.ops_chat = [
        M('A0', 'ブッキングをお願いします。ETD 12/20 です。', 50),
        M('A1', 'ありがとうございます。承知しました。', 40, { ack: { w: 'ありがと' } }),
        M('A2', 'Well received with thanks.', 30, {}, { v: 1, sum: 'お礼', dls: [], steps: [], ack: true }),
        M('A3', 'ありがとうございます。', 20, { ack: { w: 'ありがと' }, files: [{ n: 'inv.pdf', s: 10, p: 'x' }] }),
        M('A4', '本船が決まりました。', 10),
      ];
      window.__inReq = [];
      const of = window.fetch;
      window.fetch = async (u, init) => {
        if (!String(u).includes('/functions/v1/ops-mail-in')) return of(u, init);
        const b = JSON.parse(init.body); window.__inReq.push(b);
        const r = window.__db.ops_chat.find(x => x.id === b.id);
        r.mail = Object.assign({}, r.mail); if (b.v === 'auto') delete r.mail.ackSet; else r.mail.ackSet = { v: b.v, by: 'me@x.com', at: new Date().toISOString() };
        return new Response(JSON.stringify({ ok: true, mail: r.mail }), { status: 200 });
      };
    });
    ok('お礼：OpsSender.isAck（言葉・AI・添付／急ぎ／手で決めたもの）', await P.evaluate(() => { const I = window.OpsSender.isAck; return I({ ack: { w: 'x' } }) && I({}, { ack: true }) && !I({ ack: { w: 'x' }, files: [{}] }) && !I({ ack: { w: 'x' }, urg: { w: '至急' } }) && !I({ ack: { w: 'x' }, ackSet: { v: 'no' } }) && I({ ackSet: { v: 'yes' } }) && !I({}); }));
    await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
    const ids = await P.evaluate(() => [...document.querySelectorAll('#omcIdx .omc-ix[data-id]')].map(x => x.dataset.id));
    ok('お礼：一覧では畳んで 1 行（添付のあるものは畳まない）', JSON.stringify(ids) === JSON.stringify(['A4', 'A3', 'A0']) && /お礼・了解だけのメール 2 通/.test(await T('#omcIdx .omc-ix-ack') || ''), [ids, await T('#omcIdx .omc-ix-ack')]);
    ok('お礼：いちばん新しいふつうのメールを選ぶ', await P.evaluate(() => document.querySelector('#omcIdx .omc-ix.is-sel').dataset.id === 'A4'));
    await C('#omcIdx .omc-ix-ack'); await P.waitForTimeout(250);
    ok('お礼：押すと開き、札「🙏 お礼」', (await P.evaluate(() => document.querySelectorAll('#omcIdx .omc-ix[data-id]').length)) === 5 && /🙏 お礼/.test(await T('#omcIdx .omc-ix[data-id="A1"]') || ''));
    await C('#omcIdx .omc-ix[data-id="A1"]'); await P.waitForTimeout(250);
    ok('お礼：読む欄に「畳んでいます」と［お礼ではない］', /お礼・了解だけのメールとして畳んでいます/.test(await T('#omcList .omc-m[data-id="A1"] .omc-ack') || '') && /「ありがと」/.test(await T('#omcList .omc-m[data-id="A1"] .omc-ack') || ''), await T('#omcList .omc-m[data-id="A1"] .omc-ack'));
    await C('#omcList .omc-m[data-id="A1"] [data-omc="ackset"]'); await P.waitForTimeout(400);
    ok('お礼：［お礼ではない］で関数に op=ack・v=no を頼み、ふつうのメールに戻る', (await P.evaluate(() => JSON.stringify(window.__inReq[0]))) === JSON.stringify({ op: 'ack', id: 'A1', v: 'no' }) && !(await P.$('#omcList .omc-m[data-id="A1"] .omc-ack')) && /お礼・了解だけのメール 1 通/.test(await T('#omcIdx .omc-ix-ack') || ''));
    await C('#omcList .omc-m[data-id="A1"] [data-omc="ackset"][data-v="yes"]'); await P.waitForTimeout(400);
    ok('お礼：ふつうのメールの［⋯］から「お礼・了解だけにする」', (await P.evaluate(() => JSON.stringify(window.__inReq[1]))) === JSON.stringify({ op: 'ack', id: 'A1', v: 'yes' }) && /自分 が「お礼・了解だけ」にしました/.test(await T('#omcList .omc-m[data-id="A1"] .omc-ack') || ''), await T('#omcList .omc-m[data-id="A1"] .omc-ack'));
    ok('ページのエラーなし（お礼）', Q.errs.length === 0, Q.errs);
    await Q.ctx.close();
  }

  // 🔑 PPAP：鍵付き ZIP の札・パスワードのお知らせのメールの札（2026-12）
  {
    const Q = await open(); const P = Q.p;
    const T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
    const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
    await P.evaluate(() => {
      window.CLOUD_CONFIG.opsMailDomain = 'fwd-mail.com';
      window.__db.ops_mailboxes = [{ token: 'k7f3q9x2ab', target: 'q:B1', active: true, trusted: [], ai_off: false }];
      const t = m => new Date(Date.now() - m * 60e3).toISOString();
      const M = (id, body, mins, mail, ai) => ({ id, target: 'q:B1', kind: 'mail', body, created_by: 'yamada@cust.jp', created_at: t(mins), mail: Object.assign({ from: 'yamada@cust.jp', name: '山田', subject: '書類送付', known: true, files: [] }, mail || {}), ai: ai || null });
      window.__db.ops_chat = [
        M('Z1', '書類をお送りします。パスワードは別途お送りします。', 20, { files: [{ n: 'docs.zip', s: 2048, t: 'application/zip', p: 'q_B1/202612/u/1_docs.zip', enc: 1 }] }),
        M('Z2', '【パスワード】\nQw7#zz91', 10, { subject: '【パスワード通知】書類送付', pw: { w: 'パスワード' } }, { v: 1, skip: 'pw', sum: '', dls: [], steps: [] }),
      ];
    });
    await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
    ok('PPAP：一覧のパスワードのメールに札「🔑 パスワード」', /🔑 パスワード/.test(await T('#omcIdx .omc-ix[data-id="Z2"]') || ''), await T('#omcIdx .omc-ix[data-id="Z2"]'));
    ok('PPAP：一覧の鍵付き ZIP のメールに 🔒📎', /🔒📎/.test(await T('#omcIdx .omc-ix[data-id="Z1"]') || ''), await T('#omcIdx .omc-ix[data-id="Z1"]'));
    await C('#omcIdx .omc-ix[data-id="Z2"]'); await P.waitForTimeout(250);
    ok('PPAP：読む欄に「パスワードのお知らせ・AI には渡していません」', /パスワードのお知らせのメールです/.test(await T('#omcList .omc-m[data-id="Z2"] .omc-pw') || '') && /パスワードのお知らせのメールのため、AI には渡していません/.test(await T('#omcList .omc-m[data-id="Z2"]') || ''));
    await C('#omcIdx .omc-ix[data-id="Z1"]'); await P.waitForTimeout(250);
    ok('PPAP：鍵付き ZIP の添付に札「🔒 鍵付き ZIP・AI は中身を読めません」', /🔒 鍵付き ZIP・AI は中身を読めません/.test(await T('#omcList .omc-m[data-id="Z1"] .omc-files li.is-enc') || ''), await T('#omcList .omc-m[data-id="Z1"] .omc-files'));
    ok('PPAP：札が添付の枠からはみ出さない', await P.evaluate(() => { const li = document.querySelector('#omcList .omc-m[data-id="Z1"] .omc-files li.is-enc'), t = li && li.querySelector('.omc-f-lock'); if (!t) return false; const a = li.getBoundingClientRect(), b = t.getBoundingClientRect(); return b.right <= a.right + 1 && b.bottom <= a.bottom + 1; }));
    if (process.env.SHOT) { await P.screenshot({ path: process.env.SHOT + '-zip.png' }); await C('#omcIdx .omc-ix[data-id="Z2"]'); await P.waitForTimeout(250); await P.screenshot({ path: process.env.SHOT + '-pw.png' }); }
    ok('ページのエラーなし（PPAP）', Q.errs.length === 0, Q.errs);
    await Q.ctx.close();
  }

  // スマホ（指）でメールを送れる（2026-12・「スマホでメールのメッセージがスクロールできない」）
  {
    const longBody = Array.from({ length: 60 }, (_, i) => 'メール本文の ' + (i + 1) + ' 行目です。').join('\n');
    const oc = Array.from({ length: 4 }, (_, i) => ({ id: 'TM' + i, target: 'q:B3', kind: 'mail', body: longBody, created_by: 'a@b.jp', created_at: new Date(Date.UTC(2026, 11, 2, i)).toISOString(), mail: { from: 'a@b.jp', name: 'A', subject: '件名' + i, to: ['tanaka@x.com'], quoted: '> 引用\n'.repeat(40) } }));
    const Q = await open({ oc, phone: true }); const P = Q.p;
    const cdp = await P.context().newCDPSession(P);
    const st = () => P.evaluate(() => ({ box: document.querySelector('#omcModal .omc-box').scrollTop, doc: document.scrollingElement.scrollTop }));
    const swipe = async sel => {
      const r = await P.evaluate(sel => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: Math.max(Math.min(b.top + b.height / 2, innerHeight - 130), 100) }; }, sel);
      const t = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: r.x, y }] });
      await t('touchStart', r.y); for (let i = 1; i <= 10; i++) { await t('touchMove', r.y - i * 12); await P.waitForTimeout(16); } await t('touchEnd', 0);
      await P.waitForTimeout(400);
    };
    await P.evaluate(() => window.opsMailOpen('q:B3', '見積')); await P.waitForTimeout(1500);
    ok('スマホ：開いても書く欄にカーソルを入れない（キーボードでメールが隠れない）', await P.evaluate(() => document.activeElement && document.activeElement.id !== 'omcIn'));
    ok('スマホ：開いているあいだ後ろのページを止める（html.omc-lock）', await P.evaluate(() => document.documentElement.classList.contains('omc-lock')));
    let s0 = await st(); await swipe('#omcModal .omc-head-t'); let s1 = await st();
    { const can = await P.evaluate(() => { const bx = document.querySelector('#omcModal .omc-box'); return bx.scrollHeight > bx.clientHeight + 4; });
      ok('スマホ：見出しの上で指を動かしても後ろのページは動かない（一覧が長ければ画面ごと流れる）', (can ? s1.box > s0.box : true) && s1.doc === s0.doc, { s0, s1, can }); }
    ok('スマホ：開くとまず一覧（1 通 1 行）', await P.evaluate(() => document.querySelectorAll('#omcIdx .omc-ix').length === 4 && getComputedStyle(document.querySelector('#omcModal .omc-rpane')).display === 'none'));
    await P.evaluate(() => document.querySelector('#omcIdx .omc-ix').click()); await P.waitForTimeout(300);
    s0 = await st(); await swipe('#omcList .omc-m.is-mail.is-sel .omc-body'); s1 = await st();
    ok('スマホ：メールの本文の上で指を動かすと流れる', s1.box > s0.box && s1.doc === s0.doc, { s0, s1 });
    ok('スマホ：引用の中にもう 1 つのスクロールを作らない', await P.evaluate(() => { const q = document.querySelector('#omcList .omc-quoted'); return !q || getComputedStyle(q).overflowY === 'visible'; }));
    ok('スマホ：見出し（✕）は上に残る', await P.evaluate(() => { const h = document.querySelector('#omcModal .omc-head'), bx = document.querySelector('#omcModal .omc-box'); return Math.abs(h.getBoundingClientRect().top - bx.getBoundingClientRect().top) < 2; }));
    await P.evaluate(() => document.querySelector('#omcModal [data-omc="close"]').click()); await P.waitForTimeout(300);
    ok('スマホ：閉じると後ろのページの止めを外す', await P.evaluate(() => !document.documentElement.classList.contains('omc-lock')));
    ok('ページのエラーなし（スマホの指）', Q.errs.length === 0, Q.errs);
    await Q.ctx.close();
  }


  // ---------- 🔥 急ぎの対応を求めるメール（js/quote/ops-urgent.js） ----------
  {
    const now = new Date().toISOString();
    const U = (id, from, extra) => Object.assign({ id, target: 'q:B1', kind: 'mail', body: '本文 ' + id, created_by: from, created_at: now,
      mail: { from, name: '差出人' + id, subject: '件名' + id, date: now, known: true, files: [] } }, extra || {});
    const A = await open({ oc: [
      U('U1', 'yamada@cust.jp', { mail: { from: 'yamada@cust.jp', name: '山田', subject: 'SI の件', date: now, known: true, files: [], urg: { w: '本日中' } } }),
      U('U2', 'sato@cust.jp', { ai: { v: 1, sum: 'VGM', dls: [], steps: [], urg: { why: 'VGM を送る', by: '2026-12-15', q: '本日中に VGM をお送りください' } } }),
      U('U3', 'tanaka@x.com', { mail: { from: 'tanaka@x.com', name: '田中', subject: '社内', date: now, known: true, files: [], urg: { w: '至急' } } }),
      U('U4', 'kato@cust.jp', { mail: { from: 'kato@cust.jp', name: '加藤', subject: '済み', date: now, known: true, files: [], urg: { w: '至急' } }, urgent_ack: { by: 'tanaka@x.com', at: now } }),
      U('U5', 'ito@cust.jp'),
    ] });
    const P = A.p;
    const T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
    const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
    await P.evaluate(() => window.opsUrgentRefresh()); await P.waitForTimeout(400);
    ok('急ぎ：ヘッダーに［🔥 急ぎ 2］（自社の人・対応済み・急ぎでないメールは数えない）', (await T('#hdrUrgentBtn')) === '🔥 急ぎ 2' && await P.evaluate(() => !document.getElementById('hdrUrgentBtn').hidden), await T('#hdrUrgentBtn'));
    await C('#hdrUrgentBtn'); await P.waitForTimeout(400);
    const pop = await T('#ourgPop');
    ok('急ぎ：一覧に件名・差出人・理由（言葉／🤖 AI の理由と期限・根拠）', /SI の件/.test(pop || '') && /「本日中」と書かれています/.test(pop || '') && /🤖 VGM を送る（期限 12\/15）/.test(pop || '') && /本日中に VGM をお送りください/.test(pop || '') && !/社内|済み/.test(pop || ''), pop);
    ok('急ぎ：通知の許可がまだなら［🔔 パソコンに通知する］', /パソコンに通知する/.test(pop || '') || await P.evaluate(() => typeof Notification !== 'function' || Notification.permission !== 'default'), pop);
    await C('#ourgPop .ourg-i[data-id="U1"] [data-ourg="ack"]'); await P.waitForTimeout(400);
    ok('急ぎ：［対応した］で関数を呼び、一覧と数から外す', (await T('#hdrUrgentBtn')) === '🔥 急ぎ 1' && !(await P.$('#ourgPop .ourg-i[data-id="U1"]')), await T('#hdrUrgentBtn'));
    await P.keyboard.press('Escape'); await P.waitForTimeout(150);
    ok('急ぎ：Esc で一覧を閉じる', await P.evaluate(() => document.getElementById('ourgPop').hidden));
    // 新しく届いた急ぎはブラウザ通知（許可済みのとき・同じメールは 1 回）
    await P.evaluate(n => {
      window.__notes = [];
      window.Notification = function (t, o) { window.__notes.push({ t, b: o && o.body }); this.close = () => {}; };
      window.Notification.permission = 'granted';
      window.__db.ops_chat.push({ id: 'U6', target: 'q:B1', kind: 'mail', body: 'x', created_by: 'z@cust.jp', created_at: new Date().toISOString(), mail: { from: 'z@cust.jp', name: '鈴木', subject: 'カット変更', date: n, known: true, files: [], urg: { w: 'ASAP' } } });
    }, now);
    await P.evaluate(() => window.opsUrgentRefresh()); await P.waitForTimeout(300);
    await P.evaluate(() => window.opsUrgentRefresh()); await P.waitForTimeout(300);
    const notes = await P.evaluate(() => window.__notes);
    ok('急ぎ：新しく届いた急ぎのメールでブラウザ通知（1 回だけ・案件名つき）', notes.length === 1 && /カット変更/.test(notes[0].t) && /鈴木/.test(notes[0].b) && /ASAP/.test(notes[0].b), notes);
    // チャット：メールに 🔥 の札・［対応した］・対応済みの表示、帯の数
    await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(1200);
    ok('急ぎ：チャットのメールに 🔥 の札（理由・根拠・［対応した］）', /🔥 急ぎ：VGM を送る（期限 12\/15）/.test(await T('#omcList .omc-m[data-id="U2"] .omc-urg') || '') && !!(await P.$('#omcList .omc-m[data-id="U2"].is-urg [data-omc="urgack"]')), await T('#omcList .omc-m[data-id="U2"]'));
    ok('急ぎ：対応済みのメールは「○○が対応済み」と［戻す］', /田中 が対応/.test(await T('#omcList .omc-m[data-id="U4"] .omc-urg.is-ack') || '') && !!(await P.$('#omcList .omc-m[data-id="U4"] [data-omc="urgundo"]')), await T('#omcList .omc-m[data-id="U4"] .omc-urg'));
    ok('急ぎ：自社の人のメール・急ぎでないメールには札なし', !(await P.$('#omcList .omc-m[data-id="U3"] .omc-urg')) && !(await P.$('#omcList .omc-m[data-id="U5"] .omc-urg')));
    await C('#omcList .omc-m[data-id="U2"] [data-omc="urgack"]'); await P.waitForTimeout(400);
    ok('急ぎ：チャットで［対応した］を押すと「対応済み」に', !!(await P.$('#omcList .omc-m[data-id="U2"] .omc-urg.is-ack')) && !(await P.$('#omcList .omc-m[data-id="U2"].is-urg')));
    ok('ページのエラーなし（急ぎ）', A.errs.length === 0, A.errs);
    await A.ctx.close();
  }

  // ---------- ✉ 新着メール（js/quote/ops-newmail.js） ----------
  {
    const ago = m => new Date(Date.now() - m * 60e3).toISOString();
    const N = (id, target, from, at, extra) => Object.assign({ id, target, kind: 'mail', body: '本文 ' + id, created_by: from, created_at: at,
      mail: { from, name: '差出人' + id, subject: '件名' + id, date: at, known: true, files: [] } }, extra || {});
    const oc = [
      N('N5', 'q:B2', 'old@cust.jp', ago(3 * 24 * 60)),
      N('N1', 'q:B1', 'yamada@cust.jp', ago(60)),
      N('N3', 'q:B2', 'sato@cust.jp', ago(45)),
      N('N4', 'q:B1', 'tanaka@x.com', ago(40)),
      N('N2', 'q:B1', 'ito@cust.jp', ago(30), { mail: { from: 'ito@cust.jp', name: '差出人N2', subject: '件名N2', date: ago(30), known: true, files: [{ n: 'image001.png', s: 72000, t: 'image/png' }, { n: 'logo.png', s: 900, t: 'image/png' }] } }),
      N('N8', 'q:B1', 'kimura@cust.jp', ago(20), { handled: { by: 'tanaka@x.com', at: ago(10), how: 'reply' } }),
    ];
    const A = await open({ oc });
    const P = A.p;
    const T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
    const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
    await P.evaluate(() => window.opsNewRefresh()); await P.waitForTimeout(500);
    ok('新着：ヘッダーに［✉ 新着 3］（自社の人・対応済み・2 日より前のメールは数えない）', (await T('#hdrNewMailBtn')) === '✉ 新着 3' && await P.evaluate(() => !document.getElementById('hdrNewMailBtn').hidden), await T('#hdrNewMailBtn'));
    ok('新着：はじめて使ったときの基準の時刻をサーバーに残す', await P.evaluate(() => (window.__db.ops_mail_reads || []).some(r => r.target === '*base' && r.email === 'me@x.com')));
    await P.waitForTimeout(300);
    ok('新着：ダッシュボードのカードに札「✉ 新着 2」', (await T('.cloud-card-chat[data-cid="B1"] .onew-chip')) === '✉ 新着 2' && (await T('.cloud-card-chat[data-cid="B2"] .onew-chip')) === '✉ 新着 1', [await T('.cloud-card-chat[data-cid="B1"] .onew-chip'), await T('.cloud-card-chat[data-cid="B2"] .onew-chip')]);
    await C('#hdrNewMailBtn'); await P.waitForTimeout(400);
    const pop = await T('#onewPop');
    ok('新着：一覧は案件ごと（通数・最新の件名と差出人・［チャットで開く］）', /2 通/.test(pop || '') && /件名N2/.test(pop || '') && /差出人N2/.test(pop || '') && /1 通/.test(pop || '') && /件名N3/.test(pop || '') && !/件名N4|件名N5/.test(pop || '') && (await P.$$('#onewPop .onew-i')).length === 2, pop);
    ok('新着：画像付きのメールは件名の後ろに「🖼 1」（ロゴくらいの小さい画像は数えない）', (await T('#onewPop .onew-i[data-t="q:B1"] .onew-img')) === '🖼 1' && !(await P.$('#onewPop .onew-i[data-t="q:B2"] .onew-img')), await T('#onewPop .onew-i[data-t="q:B1"]'));
    ok('新着：通知は［急ぎだけ］が既定', await P.evaluate(() => document.querySelector('#onewPop [data-onew-a="mode"][data-v="urgent"]').getAttribute('aria-pressed') === 'true'));
    await C('#onewPop .onew-i[data-t="q:B1"] [data-onew-a="open"]'); await P.waitForTimeout(1500);
    ok('新着：チャットに「ここから上が新しいメール（2 通）」の線（いちばん古い新着の下）', await P.evaluate(() => { const l = document.querySelector('#omcList .omc-newline'); return !!l && /2 通/.test(l.textContent) && l.previousElementSibling && l.previousElementSibling.dataset.id === 'N1'; }), await T('#omcList .omc-newline'));
    ok('新着：開くと読んだことになり、数から外れる', (await T('#hdrNewMailBtn')) === '✉ 新着 1' && await P.evaluate(() => (window.__db.ops_mail_reads || []).some(r => r.target === 'q:B1' && r.email === 'me@x.com')), await T('#hdrNewMailBtn'));
    await P.evaluate(() => document.querySelector('#omcModal [data-omc="close"]').click()); await P.waitForTimeout(300);
    await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(1200);
    ok('新着：読んだあとに開き直すと線は出ない', !(await P.$('#omcList .omc-newline')));
    ok('対応：チームが返信したメールに「✓ 田中 が対応（…・返信）」と［取り消す］', /✓ 田中 が対応（.*・返信）/.test(await T('#omcList .omc-m[data-id="N8"] .omc-done') || '') && !!(await P.$('#omcList .omc-m[data-id="N8"] [data-omc="undone"]')), await T('#omcList .omc-m[data-id="N8"] .omc-done'));
    ok('対応：まだのメールには［✓ 対応した］（自社の人のメールには出さない）', !!(await P.$('#omcList .omc-m[data-id="N2"] [data-omc="done"]')) && !(await P.$('#omcList .omc-m[data-id="N4"] .omc-done')));
    await C('#omcList .omc-m[data-id="N2"] [data-omc="done"]'); await P.waitForTimeout(400);
    ok('対応：［✓ 対応した］で関数を呼び「自分 が対応」に', await P.evaluate(() => (window.__rpc || []).some(r => r.name === 'ops_chat_handled' && r.a.p_id === 'N2' && !r.a.p_undo)) && /✓ 自分 が対応/.test(await T('#omcList .omc-m[data-id="N2"] .omc-done') || ''), await T('#omcList .omc-m[data-id="N2"] .omc-done'));
    await P.evaluate(() => document.querySelector('#omcModal [data-omc="close"]').click()); await P.waitForTimeout(300);
    // 「新着ぜんぶ」のときだけ、急ぎでない新着もブラウザ通知
    await P.evaluate(() => {
      window.__notes = [];
      window.Notification = function (t, o) { window.__notes.push({ t, b: o && o.body }); this.close = () => {}; };
      window.Notification.permission = 'granted';
    });
    await C('#hdrNewMailBtn'); await P.waitForTimeout(300);
    await C('#onewPop [data-onew-a="mode"][data-v="all"]'); await P.waitForTimeout(100);
    await P.evaluate(() => {
      const n = new Date().toISOString();
      window.__db.ops_chat.push({ id: 'N6', target: 'q:B2', kind: 'mail', body: 'x', created_by: 'k@cust.jp', created_at: n, mail: { from: 'k@cust.jp', name: '木村', subject: '書類の件', date: n, known: true, files: [] } });
      window.__db.ops_chat.push({ id: 'N7', target: 'q:B2', kind: 'mail', body: 'x', created_by: 'k@cust.jp', created_at: n, mail: { from: 'k@cust.jp', name: '木村', subject: '至急の件', date: n, known: true, files: [], urg: { w: '至急' } } });
    });
    await P.evaluate(() => window.opsNewRefresh()); await P.waitForTimeout(300);
    await P.evaluate(() => window.opsNewRefresh()); await P.waitForTimeout(300);
    const notes = await P.evaluate(() => window.__notes);
    ok('新着：［新着ぜんぶ］なら新着メールも通知（1 回だけ・急ぎは急ぎの通知に任せる）', notes.filter(x => /新着メール/.test(x.t)).length === 1 && /書類の件/.test(notes.find(x => /新着メール/.test(x.t)).t) && !notes.some(x => /新着メール：至急の件/.test(x.t)), notes);
    await C('#onewPop [data-onew-a="readall"]'); await P.waitForTimeout(400);
    ok('新着：［全部読んだことにする］で数が消える（最近読んだを見返せるよう［✉］は残す）', (await T('#hdrNewMailBtn')) === '✉' && await P.evaluate(() => document.getElementById('hdrNewMailBtn').classList.contains('is-zero')) && (await T('.cloud-card-chat[data-cid="B2"] .onew-chip')) === '', await T('#hdrNewMailBtn'));
    // 📖 最近読んだ・未読に戻す（2026-12）
    if (!(await P.evaluate(() => !document.getElementById('onewPop').hidden))) await C('#hdrNewMailBtn');
    await P.waitForTimeout(200);
    await C('#onewPop [data-onew-a="tab"][data-v="old"]'); await P.waitForTimeout(200);
    { const o = await T('#onewPop .onew-old') || '';
      ok('最近読んだ：既読にしたメールが新しい順（自社の人のメールは出さない）', /至急の件/.test(o) && /件名N2/.test(o) && /件名N1/.test(o) && !/件名N4/.test(o) && await P.evaluate(() => { const ids = [...document.querySelectorAll('#onewPop .onew-o')].map(x => x.dataset.id); return ids.indexOf('N2') < ids.indexOf('N1'); }), o);
      ok('最近読んだ：対応済みの印（だれ・どうやって）と届いた・読んだ時刻', /✓ 対応済み（田中・返信）/.test(await T('#onewPop .onew-o[data-id="N8"]') || '') && /届いた .* 読んだ /.test(await T('#onewPop .onew-o[data-id="N1"]') || ''), await T('#onewPop .onew-o[data-id="N8"]')); }
    await C('#onewPop .onew-o[data-id="N1"] [data-onew-a="unread"]'); await P.waitForTimeout(400);
    ok('未読に戻す：新着に戻り、サーバーに印（!<id>）を残す', (await T('#hdrNewMailBtn')) === '✉ 新着 1' && await P.evaluate(() => (window.__db.ops_mail_reads || []).some(r => r.target === '!N1' && r.email === 'me@x.com')) && !(await P.$('#onewPop .onew-o[data-id="N1"]')), await T('#hdrNewMailBtn'));
    await P.evaluate(() => window.opsNewRefresh()); await P.waitForTimeout(400);
    ok('未読に戻す：読み直しても新着のまま', (await T('#hdrNewMailBtn')) === '✉ 新着 1' && (await T('.cloud-card-chat[data-cid="B1"] .onew-chip')) === '✉ 新着 1');
    // 📂 案件を開く（2026-12・ユーザーの選択「案件の画面だけ開く」）
    //   受注前の見積は見積の入力画面（B1 を「提示済」にして試す）
    await P.evaluate(() => { window.__loaded = []; window.cloudLoadPreset = id => { window.__loaded.push(decodeURIComponent(id)); }; window.__gar = window.cloudGetAllRows; window.cloudGetAllRows = () => window.__gar().map(r => r.id === 'B1' ? Object.assign({}, r, { status: '提示済', data: Object.assign({}, r.data, { fields: Object.assign({}, (r.data && r.data.fields) || {}, { 'qf-status': '提示済' }) }) }) : r); });
    if (await P.evaluate(() => !document.getElementById('onewPop').hidden)) await C('#hdrNewMailBtn');
    await C('#hdrNewMailBtn');
    await P.waitForTimeout(200);
    ok('案件を開く：最近読んだの行にも［📂 案件を開く ›］', !!(await P.$('#onewPop .onew-o [data-onew-a="case"]')));
    await C('#onewPop [data-onew-a="tab"][data-v="new"]'); await P.waitForTimeout(200);
    ok('案件を開く：新着の行に［📂 案件を開く ›］（見積は「見積の入力画面を開きます」）', /見積の入力画面/.test(await P.evaluate(() => { const b = document.querySelector('#onewPop .onew-i[data-t="q:B1"] [data-onew-a="case"]'); return b ? b.title + b.textContent : ''; })));
    await C('#onewPop .onew-i[data-t="q:B1"] [data-onew-a="case"]'); await P.waitForTimeout(400);
    ok('案件を開く：見積を開き、一覧を閉じ、読んだことにはしない', await P.evaluate(() => window.__loaded.join() === 'B1' && document.getElementById('onewPop').hidden) && (await T('#hdrNewMailBtn')) === '✉ 新着 1', [await P.evaluate(() => window.__loaded), await T('#hdrNewMailBtn')]);
    ok('案件を開く：見つからない進行は知らせるだけ', (await P.evaluate(() => window.opsOpenTarget('j:nope'))) === false);
    // 受注して進行中の見積は、進行管理の作業の進み具合へ（2026-12・ユーザー「進行中の案件なら進行管理の画面へ」）
    ok('案件を開く（受注前）：行き先は見積の入力画面', await P.evaluate(() => window.opsTargetGoesOps('q:B1') === false));
    await P.evaluate(() => { window.cloudGetAllRows = window.__gar; window.__loaded = []; });
    ok('案件を開く（受注）：説明は「進行管理で作業の進み具合を開きます」', await P.evaluate(() => window.opsTargetGoesOps('q:B1') === true && window.opsTargetGoesOps('j:x') === true));
    await P.evaluate(() => window.opsOpenTarget('q:B1')); await P.waitForTimeout(500);
    ok('案件を開く（受注）：見積の画面ではなく進行管理の作業の進み具合', await P.evaluate(() => window.__loaded.length === 0 && !document.getElementById('opmModal').hidden && !!document.querySelector('.cat-btn[aria-controls="tab-ops"].active, .cat-btn[aria-controls="tab-ops"][aria-selected="true"], .cat-btn[aria-controls="tab-ops"][aria-pressed="true"]') && window.opsTargetIsOpen('q:B1')), await P.evaluate(() => ({ l: window.__loaded, m: !document.getElementById('opmModal').hidden })));
    await P.evaluate(() => document.querySelector('#opmModal .opm-x').click()); await P.waitForTimeout(300);
    await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(1200);
    ok('未読に戻す：その案件を開くと、また読んだことになる', (await T('#hdrNewMailBtn')) === '✉');
    await P.evaluate(() => document.querySelector('#omcModal [data-omc="close"]').click()); await P.waitForTimeout(300);
    ok('ページのエラーなし（新着）', A.errs.length === 0, A.errs);
    await A.ctx.close();
    // 表がまだ無いとき：この端末に残す
    const B = await open({ oc, missing: ['ops_mail_reads'] });
    await B.p.evaluate(() => window.opsNewRefresh()); await B.p.waitForTimeout(500);
    ok('新着（表なし）：数えられる', (await B.p.evaluate(() => document.getElementById('hdrNewMailBtn').textContent)) === '✉ 新着 3');
    await B.p.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await B.p.waitForTimeout(1500);
    ok('新着（表なし）：読んだ記録はこの端末に残す', await B.p.evaluate(() => { const o = JSON.parse(localStorage.getItem('opsMailRead_v1') || '{}'); return !!o['q:B1'] && !!o['*base']; }) && (await B.p.evaluate(() => document.getElementById('hdrNewMailBtn').textContent)) === '✉ 新着 1');
    ok('ページのエラーなし（新着・表なし）', B.errs.length === 0, B.errs);
    await B.ctx.close();
    // 自社のドメインのメール（自分たちが Outlook から CC で送ったもの）は、チャットを開く前から新着に数えない（2026-12・開き直すと新着に戻っていた）
    {
      const O = await open({ oc: oc.concat([N('N9', 'q:B1', 's-yamada@own.co.jp', ago(15))]), as: [{ key: 'own_mail', value: { domains: ['own.co.jp'], addrs: [] } }] });
      await O.p.evaluate(() => window.opsNewRefresh()); await O.p.waitForTimeout(500);
      ok('自社のドメイン：チャットを開く前から新着に数えない', (await O.p.evaluate(() => document.getElementById('hdrNewMailBtn').textContent)) === '✉ 新着 3', await O.p.evaluate(() => document.getElementById('hdrNewMailBtn').textContent));
      await O.ctx.close();
    }
    // 読んだ記録を読み込めなかった・0 件で返ってきたとき（2026-12・既読のメールが何度も新着に戻っていた）
    const D = await open({ oc }); const DP = D.p;
    const DT = () => DP.evaluate(() => document.getElementById('hdrNewMailBtn').textContent);
    await DP.evaluate(() => window.opsNewRefresh()); await DP.waitForTimeout(500);
    await DP.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await DP.waitForTimeout(1500);
    await DP.evaluate(() => document.querySelector('#omcModal [data-omc="close"]').click()); await DP.waitForTimeout(300);
    ok('既読の控え：読んだら 1 通に', (await DT()) === '✉ 新着 1', await DT());
    // 開き直したら（サーバーの記録が 0 件で返る＝ログインの切り替わり途中など）
    await DP.reload(); await DP.waitForTimeout(800);
    await DP.evaluate(() => window.opsNewRefresh()); await DP.waitForTimeout(500);
    ok('既読の控え：サーバーが 0 件でも、読んだメールは新着に戻らない', (await DT()) === '✉ 新着 1', await DT());
    ok('既読の控え：書けていなかった分をサーバーに書き直す', await DP.evaluate(() => (window.__db.ops_mail_reads || []).some(r => r.target === 'q:B1' && r.email === 'me@x.com')));
    // 読み込みが失敗したとき（電波が切れた）
    await DP.addInitScript(() => { window.__fail = ['ops_mail_reads']; });
    await DP.reload(); await DP.waitForTimeout(800);
    await DP.evaluate(() => window.opsNewRefresh()); await DP.waitForTimeout(500);
    ok('既読の控え：読み込みに失敗しても、読んだメールは新着に戻らない', (await DT()) === '✉ 新着 1', await DT());
    ok('既読の控え：読み込みに失敗したとき、基準の時刻を書き換えない', await DP.evaluate(() => !(window.__db.ops_mail_reads || []).some(r => r.target === '*base')));
    await DP.evaluate(() => { window.__fail = []; });
    // 控えも無い端末で読み込みに失敗したら、どこまで読んだか分かるまで新着を出さない
    await DP.evaluate(() => { localStorage.removeItem('opsMailReadCache_v1'); window.__fail = ['ops_mail_reads']; });
    await DP.reload(); await DP.waitForTimeout(800);
    await DP.evaluate(() => window.opsNewRefresh()); await DP.waitForTimeout(500);
    ok('既読の控え：何も分からない間は新着を出さない（全部が新着に戻らない）', !/新着 [1-9]/.test(await DT()), await DT());
    await DP.evaluate(() => { window.__fail = []; }); await DP.evaluate(() => window.opsNewRefresh()); await DP.waitForTimeout(500);
    ok('既読の控え：読み込めたら数える', (await DT()) === '✉ 新着 3', await DT());
    ok('ページのエラーなし（既読の控え）', D.errs.length === 0, D.errs);
    await D.ctx.close();
  }

  // 🎭 この案件での役（2026-12・ops_mailboxes.roles）
  {
    const Q = await open({ md: [{ field: 'customer', value: 'A社', details: { contacts: [{ name: '青木', email: 'aoki@a-sha.co.jp' }] } }] }); const P = Q.p;
    const T = sel => P.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
    const C = sel => P.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
    await P.evaluate(() => {
      window.CLOUD_CONFIG.opsMailDomain = 'fwd-mail.com';
      window.__db.ops_mailboxes = [{ token: 'k7f3q9x2ab', target: 'q:B1', active: true, trusted: [], ai_off: false, roles: {} }];
      window.__db.ops_chat = [{ id: 'R1', target: 'q:B1', kind: 'mail', body: '空きはありますか', created_by: 'aoki@a-sha.co.jp', created_at: new Date().toISOString(),
        mail: { from: 'aoki@a-sha.co.jp', name: '青木', subject: '船の空き', known: true, files: [], auth: { spf: 'pass', dkim: 'pass', dmarc: 'pass', ok: true } } }];
    });
    await P.evaluate(() => window.opsMailOpen('q:B1', '輸出FCL案件')); await P.waitForTimeout(900);
    ok('役：関係者でないときの注意に［🎭 この案件での役を決める］', /この案件のお客様・サブコンに、この会社が入っていません/.test(await T('#omcList .omc-m[data-id="R1"] .omc-warns') || '') && !!(await P.$('#omcList .omc-m[data-id="R1"] .omc-warns [data-omc="role"]')));
    ok('役：⋯ の中にも［🎭 この案件での役を変える］', !!(await P.$('#omcList .omc-m[data-id="R1"] .omc-more [data-omc="role"]')));
    await C('#omcList .omc-m[data-id="R1"] .omc-more [data-omc="role"]'); await P.waitForTimeout(300);
    ok('役：お客様・代理店・サブコンを選ぶ欄（このアドレスだけ／@ドメインの人みんな）', await P.evaluate(() => { const f = document.querySelector('#omcList .omc-m[data-id="R1"] .omc-role'); return !!f && f.querySelectorAll('.omc-role-b [data-omc="roleset"]').length === 3 && f.querySelectorAll('.omc-role-st [data-omc="roleset"]').length === 5 && /@a-sha\.co\.jp の人みんな/.test(f.textContent); }));
    await P.evaluate(() => { document.querySelector('#omcModal input[name="omcRoleSc"][value="dom"]').checked = true; });
    await C('#omcList .omc-m[data-id="R1"] .omc-role [data-omc="roleset"][data-f="sv"]'); await P.waitForTimeout(500);
    ok('役：ドメインごとに保存（ops_mailboxes.roles）', await P.evaluate(() => JSON.stringify(window.__db.ops_mailboxes[0].roles)) === JSON.stringify({ '@a-sha.co.jp': 'sv' }), await P.evaluate(() => window.__db.ops_mailboxes[0].roles));
    const tx = await T('#omcList .omc-m[data-id="R1"] .omc-flow');
    ok('役：丸い印が「🚚 サブコン」・札が「A社…（この案件で指定）」、関係者の注意は消える', /A社 青木/.test(tx || '') && !!(await P.$('#omcList .omc-m[data-id="R1"] .omc-wl > .omc-av.is-sv')) && /この案件で指定/.test(tx) && !/この会社が入っていません/.test(await T('#omcList .omc-m[data-id="R1"]') || ''), tx);
    await C('#omcList .omc-m[data-id="R1"] .omc-more [data-omc="role"]'); await P.waitForTimeout(300);
    await P.evaluate(() => { document.querySelector('#omcModal input[name="omcRoleSc"][value="addr"]').checked = true; });
    await C('#omcList .omc-m[data-id="R1"] .omc-role [data-omc="roleset"][data-f="customer:consignee"]'); await P.waitForTimeout(500);
    ok('役：お客様の立場（このアドレスだけ・前のドメインの決まりは外す）', await P.evaluate(() => JSON.stringify(window.__db.ops_mailboxes[0].roles)) === JSON.stringify({ 'aoki@a-sha.co.jp': 'customer:consignee' }) && /コンサイニー ・ A社 青木/.test(await T('#omcList .omc-m[data-id="R1"] .omc-flow') || '') && !!(await P.$('#omcList .omc-m[data-id="R1"] .omc-wl > .omc-av.is-cust')), await T('#omcList .omc-m[data-id="R1"] .omc-flow'));
    await C('#omcList .omc-m[data-id="R1"] .omc-more [data-omc="role"]'); await P.waitForTimeout(300);
    await C('#omcList .omc-m[data-id="R1"] .omc-role [data-omc="roleset"][data-f=""]'); await P.waitForTimeout(500);
    ok('役：［自動に戻す］で消える', await P.evaluate(() => JSON.stringify(window.__db.ops_mailboxes[0].roles)) === '{}' && /A社/.test(await T('#omcList .omc-m[data-id="R1"] .omc-flow') || '') && !!(await P.$('#omcList .omc-m[data-id="R1"] .omc-wl > .omc-av.is-cust')), [await P.evaluate(() => window.__db.ops_mailboxes[0].roles), await T('#omcList .omc-m[data-id="R1"] .omc-flow')]);
    ok('ページのエラーなし（役）', Q.errs.length === 0, Q.errs);
    await Q.ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? '\n❌ NG ' + fails + ' 件' : '\n✅ すべて OK');
  process.exit(fails ? 1 : 0);
})();
