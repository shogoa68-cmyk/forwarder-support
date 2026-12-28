// 🔔 メンション（js/mentions.js）の確認。偽の Supabase（team_mentions のサーバー側の決まりも少し再現）で、
// ヘッダーの［🔔 N］・一覧・見たことにする・「@」の候補と Enter・申し送りから送る・新しく届いたときの知らせ・開くと「見た」・SQL 未実行を確かめる。
//   node scripts/design-tests/mentions-test.js   （W=390 でスマホ幅・MISSING=1 で SQL 未実行・SHOT=<dir> で画像）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const W = +(process.env.W || 1400), mobile = W <= 600, missing = !!process.env.MISSING, SHOT = process.env.SHOT || '';
  if (SHOT) fs.mkdirSync(SHOT, { recursive: true });
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP', hasTouch: mobile, isMobile: mobile, deviceScaleFactor: SHOT ? 2 : 1 });
  await ctx.addInitScript(({ missing }) => {
    try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {}
    const ME = 'me@x.com';
    const ago = m => new Date(Date.now() - m * 60000).toISOString();
    const mk = (id, extra) => Object.assign({ id, name: '案件' + id, status: '下書き中', customer: 'X社', person: '山田', editors: [{ email: ME, at: '2026-11-10T00:00:00Z', count: 1 }], created_by: ME, owner_email: ME, updated_at: '2026-11-10T00:00:00Z', ref: 'R-' + id, tags: [], data: { rows: [], fields: { 'qf-status': '下書き中', 'qf-customer': 'X社', 'qf-case-name': '見積' + id } } }, extra || {});
    const db = window.__db = {
      quote_presets: [mk('1'), mk('2')], quote_preset_links: [],
      allowed_emails: [{ email: ME, role: 'member', member_no: 1 }, { email: 'tanaka@x.com', role: 'member', member_no: 2 }, { email: 'sato@x.com', role: 'member', member_no: 3 }, { email: 'satoh2@x.com', role: 'viewer', member_no: 4 }],
      user_profiles: [{ email: 'tanaka@x.com', display_name: '田中' }, { email: ME, display_name: '自分' }, { email: 'sato@x.com', display_name: '佐藤' }, { email: 'satoh2@x.com', display_name: '佐藤太郎' }],
      quote_comments: [], synonym_groups: [], alias_rules: [], master_votes: [], master_details: [], organizations: [], teams: [], org_members: [], team_members: [],
      team_mentions: [
        { id: 'm1', to_email: ME, from_email: 'tanaka@x.com', src: 'comment', target: '1', ref_id: null, label: '見積1', snippet: '@自分 さん、通関の書類を見てください', created_at: ago(30), seen_at: null },
        { id: 'm2', to_email: ME, from_email: 'sato@x.com', src: 'chat', target: 'q:2', ref_id: 'c9', label: '見積2', snippet: '@自分 ブッキング取れました', created_at: ago(90), seen_at: null },
        { id: 'm0', to_email: ME, from_email: 'sato@x.com', src: 'chat', target: 'q:2', ref_id: 'c1', label: '見積2', snippet: '前のもの', created_at: ago(2000), seen_at: ago(1900) },
        { id: 'mo', to_email: ME, from_email: 'sato@x.com', src: 'chat', target: 'q:2', ref_id: 'c0', label: '見積2', snippet: '20 日前', created_at: ago(20 * 1440), seen_at: ago(20 * 1440) },
        { id: 'mx', to_email: 'tanaka@x.com', from_email: ME, src: 'chat', target: 'q:2', ref_id: 'c2', label: '見積2', snippet: 'ほかの人あて', created_at: ago(10), seen_at: null },
      ],
    };
    window.__q = [];
    let seq = 0;
    const qb = t => {
      const st = { op: 'select', f: [], patch: null, ins: null, ret: false, one: false, desc: false, lim: 0 };
      const api = {
        select() { st.ret = true; return api; }, not() { return api; }, ilike() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; }, upsert() { return api; }, delete() { return api; },
        order(k, o) { st.desc = !(o && o.ascending); st.ok = k; return api; }, limit(n) { st.lim = n; return api; },
        single() { st.one = true; return api; }, maybeSingle() { st.one = true; return api; },
        eq(k, v) { st.f.push(r => String(r[k]) === String(v)); return api; }, in(k, vs) { st.f.push(r => vs.includes(r[k])); return api; },
        is(k, v) { st.f.push(r => (r[k] == null) === (v == null)); return api; }, gte(k, v) { st.f.push(r => String(r[k]) >= String(v)); return api; },
        insert(v) { st.op = 'insert'; st.ins = Array.isArray(v) ? v : [v]; return api; },
        update(v) { st.op = 'update'; st.patch = v; return api; },
        then(res, rej) {
          const done = x => Promise.resolve(x).then(res, rej);
          if (t === 'team_mentions') window.__q.push(st.op);
          if (t === 'team_mentions' && missing) return done({ data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.team_mentions' in the schema cache" } });
          const tbl = db[t] = db[t] || [];
          if (st.op === 'insert') {
            const out = [];
            for (const v of st.ins) {
              let row = Object.assign({ id: 'n' + (++seq), created_at: new Date().toISOString() }, v);
              if (t === 'team_mentions') {
                if (row.to_email === ME) return done({ data: null, error: { message: 'cannot mention yourself' } });
                if (st.ret) return done({ data: null, error: { message: 'new row violates row-level security policy' } });   // ほかの人あては返り値を読めない
                row.from_email = ME; row.seen_at = null;
              }
              tbl.push(row); out.push(row);
            }
            return done({ data: st.ret ? out : null, error: null });
          }
          const mine = t === 'team_mentions' ? (r => r.to_email === ME) : (() => true);
          if (st.op === 'update') {
            const hit = tbl.filter(r => mine(r) && st.f.every(f => f(r)));
            hit.forEach(r => Object.assign(r, st.patch));
            return done({ data: st.ret ? hit.map(r => Object.assign({}, r)) : null, error: null });
          }
          let out = tbl.filter(r => mine(r) && st.f.every(f => f(r))).map(r => Object.assign({}, r));
          if (st.ok) out.sort((a, b) => (String(a[st.ok]) < String(b[st.ok]) ? -1 : 1) * (st.desc ? -1 : 1));
          if (st.lim) out = out.slice(0, st.lim);
          return done({ data: st.one ? (out[0] || null) : out, error: null });
        } };
      return api; };
    const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() {} };
    const user = { email: ME, user_metadata: { full_name: '自分' } };
    window.supabase = { createClient: () => ({ from: qb, rpc: n => Promise.resolve({ data: n === 'get_my_role' ? 'member' : null, error: null }), channel: () => ch, removeChannel() {}, storage: { from: () => ({}) }, auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } } }) };
  }, { missing });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL + (mobile ? '?home=1' : ''), { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.cloudCurrentEmail && window.cloudCurrentEmail(), null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(2500);
  const toasts = () => p.evaluate(() => Array.from(document.querySelectorAll('#toast-container .toast')).map(t => t.textContent));

  if (missing) {
    const st = await p.evaluate(() => ({ hidden: !document.getElementById('hdrMentionBtn') || document.getElementById('hdrMentionBtn').hidden, s: window.mentionState() }));
    ok('SQL 未実行：🔔 は出さない', st.hidden && st.s.missing, st);
    const n = await p.evaluate(() => window.mentionNotify({ src: 'comment', target: '1', body: '@田中 見て' }));
    ok('SQL 未実行：送っても 0 件・準備がまだと 1 回だけ知らせる', n === 0 && (await toasts()).some(t => /サーバーの準備/.test(t)), await toasts());
    ok('ページのエラーなし', !errs.length, errs);
    await b.close(); srv.close(); console.log(fails ? 'FAIL ' + fails : 'ALL PASS'); process.exit(fails ? 1 : 0);
  }

  // ① ヘッダーの［🔔 2］と、初めての端末のまとめの知らせ
  const bell = await p.evaluate(() => { const b = document.getElementById('hdrMentionBtn'); return b && { hidden: b.hidden, text: b.textContent, vis: !!(b.offsetWidth || b.offsetHeight) }; });
  ok('ヘッダーに［🔔 2］（自分あて・まだ見ていない分だけ）', bell && !bell.hidden && /🔔/.test(bell.text) && /2/.test(bell.text) && bell.vis, bell);
  ok('初めての端末：たまっている分を 1 回だけ知らせる', (await toasts()).some(t => /メンションが 2 件/.test(t)), await toasts());
  ok('読むのは自分あて・まだ見ていない分だけ（select）', await p.evaluate(() => window.__q.filter(x => x === 'select').length >= 1), await p.evaluate(() => window.__q));

  // ② 一覧
  await p.click('#hdrMentionBtn'); await p.waitForTimeout(300);
  const pop = await p.evaluate(() => { const el = document.getElementById('mtnPop'); return el && { hidden: el.hidden, n: el.querySelectorAll('.mtn-i').length, text: el.textContent, mark: el.querySelectorAll('.mtn-i-b mark').length }; });
  ok('一覧に 2 件（だれから・どこで・本文）', pop && !pop.hidden && pop.n === 2 && /田中/.test(pop.text) && /申し送り/.test(pop.text) && /案件チャット/.test(pop.text) && /見積1/.test(pop.text), pop);
  ok('本文の「@自分」に印', pop && pop.mark === 2, pop);
  if (SHOT) await p.screenshot({ path: path.join(SHOT, (mobile ? 'スマホ' : 'PC') + '-一覧.png') });
  await p.click('#mtnPop [data-mtn-a="seen"][data-id="m2"]'); await p.waitForTimeout(300);
  const after = await p.evaluate(() => ({ text: document.getElementById('hdrMentionBtn').textContent, n: document.querySelectorAll('#mtnPop .mtn-i').length, seen: !!window.__db.team_mentions.find(r => r.id === 'm2').seen_at }));
  ok('［見たことにする］で 1 件に・サーバーにも記録', /1/.test(after.text) && after.n === 1 && after.seen, after);
  await p.click('#mtnPop [data-mtn-a="tab"][data-v="recent"]'); await p.waitForTimeout(400);
  const rec = await p.evaluate(() => ({ n: document.querySelectorAll('#mtnPop .mtn-i').length, seen: document.querySelectorAll('#mtnPop .mtn-i.is-seen').length }));
  ok('「最近 14 日」は見たものも出す（古いもの・ほかの人あては出さない）', rec.n === 3 && rec.seen === 2, rec);
  await p.click('#mtnPop [data-mtn-a="tab"][data-v="new"]');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);

  // ③ 本文から相手を探す
  const parsed = await p.evaluate(() => {
    const L = ['me@x.com', 'tanaka@x.com', 'sato@x.com', 'satoh2@x.com'];
    return {
      a: window.mentionParse('@田中 さん と ＠佐藤太郎 さん', L).sort(),
      b: window.mentionParse('@佐藤さん', L),
      c: window.mentionParse('連絡先 foo@tanaka.jp まで', L),
      d: window.mentionParse('@みんな 見てください', L).sort(),
      e: window.mentionParse('@自分 メモ', L),
    };
  });
  ok('長い名前から先に探す（@佐藤太郎 は 佐藤 にしない）・全角の＠も', JSON.stringify(parsed.a) === JSON.stringify(['satoh2@x.com', 'tanaka@x.com']), parsed);
  ok('「@佐藤さん」は 佐藤', JSON.stringify(parsed.b) === JSON.stringify(['sato@x.com']), parsed);
  ok('メールアドレスの @ は数えない', parsed.c.length === 0, parsed);
  ok('@みんな＝自分以外の全員', parsed.d.length === 3 && !parsed.d.includes('me@x.com'), parsed);
  ok('自分あては送らない', parsed.e.length === 0, parsed);

  // ④ 申し送りで「@」→ 候補 → Enter で入れる（送らない）→ 送るとメンション
  await p.click('#hdrMentionBtn'); await p.waitForTimeout(300);
  await p.click('#mtnPop [data-mtn-a="go"][data-id="m1"]'); await p.waitForTimeout(1500);
  const seenM1 = await p.evaluate(() => !!window.__db.team_mentions.find(r => r.id === 'm1').seen_at);
  ok('［開く］で見積の申し送りへ移り、そのメンションは「見た」に', seenM1 && /🔔$/.test((await p.evaluate(() => document.getElementById('hdrMentionBtn').textContent)).trim()), seenM1);
  const inp = '#cpChatInput';
  const vis = await p.evaluate(s => { const e = document.querySelector(s); return !!(e && (e.offsetWidth || e.offsetHeight)); }, inp);
  ok('申し送りの入力欄が出ている', vis, vis);
  await p.click(inp); await p.keyboard.type('お願いします @た');
  await p.waitForTimeout(300);
  const loose = await p.evaluate(() => Array.from(document.querySelectorAll('#mtnAc .mtn-ac-n')).map(x => x.textContent));
  ok('読み（@た）で絞れないときは全員を出す', loose.includes('@田中') && loose.includes('@佐藤') && !loose.includes('@自分'), loose);
  await p.keyboard.press('Backspace'); await p.keyboard.type('田');
  await p.waitForTimeout(400);
  const ac = await p.evaluate(() => { const d = document.getElementById('mtnAc'); return d && { hidden: d.hidden, items: Array.from(d.querySelectorAll('.mtn-ac-i .mtn-ac-n')).map(x => x.textContent) }; });
  ok('「@田」で候補は 田中 だけ', ac && !ac.hidden && ac.items.length === 1 && ac.items[0] === '@田中', ac);
  if (SHOT) await p.screenshot({ path: path.join(SHOT, (mobile ? 'スマホ' : 'PC') + '-候補.png') });
  const before = await p.evaluate(() => window.__db.quote_comments.length);
  await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  const v1 = await p.evaluate(s => ({ v: document.querySelector(s).value, n: window.__db.quote_comments.length, hid: document.getElementById('mtnAc').hidden }), inp);
  ok('Enter で「@田中 」が入る（申し送りは送らない）', v1.v === 'お願いします @田中 ' && v1.n === before && v1.hid, v1);
  await p.keyboard.type('書類を確認してください @');
  await p.waitForTimeout(300);
  const ac2 = await p.evaluate(() => Array.from(document.querySelectorAll('#mtnAc .mtn-ac-n')).map(x => x.textContent));
  ok('「@」だけで全員＋@みんな', ac2.includes('@みんな') && ac2.includes('@佐藤'), ac2);
  if (process.env.DBG) console.log(await p.evaluate(() => ({ act: document.activeElement && document.activeElement.id, ac: document.getElementById('mtnAc').hidden })));
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  if (process.env.DBG) console.log(await p.evaluate(() => ({ act: document.activeElement && document.activeElement.id, ac: document.getElementById('mtnAc').hidden })));
  const escOk = await p.evaluate(() => ({ ac: document.getElementById('mtnAc').hidden, modal: !!document.querySelector('#cloudPreviewModal') && getComputedStyle(document.querySelector('#cloudPreviewModal')).display !== 'none' }));
  ok('Esc は候補だけ閉じる（窓は閉じない）', escOk.ac && escOk.modal, escOk);
  await p.keyboard.press('Backspace');
  await p.evaluate(() => window.cpPostComment()); await p.waitForTimeout(800);
  const sent = await p.evaluate(() => window.__db.team_mentions.filter(r => r.id.startsWith('n')).map(r => ({ to: r.to_email, src: r.src, target: r.target, label: r.label, sn: r.snippet })));
  ok('送ると田中さんあてに 1 件（申し送り・見積 1・案件名・本文の頭）', sent.length === 1 && sent[0].to === 'tanaka@x.com' && sent[0].src === 'comment' && sent[0].target === '1' && sent[0].label === '見積1' && /@田中/.test(sent[0].sn), sent);
  ok('送った人に「知らせました」', (await toasts()).some(t => /田中 さんに知らせました/.test(t)), await toasts());

  // ⑤ 新しく届いた → トースト
  await p.evaluate(() => window.__db.team_mentions.push({ id: 'm3', to_email: 'me@x.com', from_email: 'tanaka@x.com', src: 'chat', target: 'q:1', ref_id: 'c3', label: '見積1', snippet: '@自分 至急', created_at: new Date().toISOString(), seen_at: null }));
  await p.evaluate(() => window.mentionRefresh()); await p.waitForTimeout(300);
  ok('新しく届いたら「田中 さんから」と知らせる', (await toasts()).some(t => /田中 さんから：案件チャット「見積1」/.test(t)), await toasts());
  ok('［🔔 1］', /1/.test(await p.evaluate(() => document.getElementById('hdrMentionBtn').textContent)), null);
  await p.evaluate(() => window.mentionRefresh()); await p.waitForTimeout(300);
  ok('同じものは 2 回知らせない', (await toasts()).filter(t => /田中 さんから/.test(t)).length === 1, await toasts());

  ok('ページのエラーなし', !errs.length, errs);
  await b.close(); srv.close();
  console.log(fails ? 'FAIL ' + fails : 'ALL PASS'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
