// 🔢 見積もり番号の自動採番：「新規見積を作成」「自由入力で保管」でも番号が付く／まだ保存していない新しい案件の番号は使い回す（連番を飛ばさない）。
// 偽の Supabase（メモリ上の表）を使う。実サーバーには接続しない。
//   node scripts/design-tests/new-quote-ref-test.js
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
  const out = [];
  const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)); out.push(line); console.log(line); };

  const ME = 's@example.com';
  // memberNo：発番ID（null＝未登録）。clockAt：ページの時計をこの時刻から始める（日付またぎの試験用）
  async function open({ memberNo = 5, clockAt = null } = {}) {
    const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, locale: 'ja-JP' });
    await ctx.addInitScript(({ ME, memberNo }) => {
      try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {}
      const db = { master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], quote_presets: [] };
      window.__db = db;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null, one: false, sel: false };
        const api = {
          select() { st.sel = true; return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, or() { return api; },
          is() { return api; }, ilike() { return api; }, gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; },
          in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          upsert(o) { st.op = 'upsert'; st.payload = o; return api; },
          insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; },
          delete() { st.op = 'delete'; return api; },
          single() { st.one = true; return api; }, maybeSingle() { st.one = true; return api; },
          then(res, rej) {
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert' || st.op === 'upsert') {
              const made = [].concat(st.payload).map(o => {
                const r = Object.assign({ id: 'id' + Math.random().toString(36).slice(2), updated_at: new Date().toISOString() }, JSON.parse(JSON.stringify(o)));
                rows.push(r); return r;
              });
              data = st.sel ? (st.one ? made[0] : made) : null;
            } else if (st.op === 'delete') {
              db[t] = rows.filter(r => !st.filters.every(f => f(r)));
            } else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)));
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              data = st.sel ? (st.one ? (hit[0] || null) : hit) : null;
            } else {
              data = rows.filter(r => st.filters.every(f => f(r)));
              if (st.one) data = data[0] || null;
            }
            return Promise.resolve({ data, error: null }).then(res, rej);
          },
        };
        return api;
      };
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, presenceState() { return {}; }, unsubscribe() { return Promise.resolve(); }, send() { return Promise.resolve(); } };
      const user = { email: ME, user_metadata: { full_name: 'S' } };
      const rpc = name => Promise.resolve({ data: name === 'get_my_role' ? 'member' : name === 'get_my_member_no' ? memberNo : name === 'quote_acquire_lock' ? 'OK' : null, error: null });
      const client = {
        from: qb, rpc, channel: () => ch, removeChannel() {}, storage: { from: () => ({}) },
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signOut: () => Promise.resolve({}), signInWithOAuth: () => Promise.resolve({}) },
      };
      window.supabase = { createClient: () => client };
    }, { ME, memberNo });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage();
    if (clockAt) await p.clock.install({ time: new Date(clockAt) });
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('dialog', d => d.accept());
    p.setDefaultTimeout(10000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
    return { ctx, p, errs };
  }
  const today = () => new Date().toLocaleDateString('sv', { timeZone: 'Asia/Tokyo' }).slice(2).replace(/-/g, '');
  const T = today();
  const refOf = p => p.inputValue('#qf-ref');
  const dash = async p => { await p.evaluate(() => window.qpShowDashboard()); await p.waitForTimeout(400); };
  // 新しい見積を作る（一覧の先頭の点線カード）→ 選ぶ画面の「一から作成」＝ qpNewQuote
  const newQuote = async p => {
    await dash(p);
    await p.evaluate(() => window.cloudListPresets && window.cloudListPresets(true)); await p.waitForTimeout(500);
    await p.click('#qpDashboard .qpd-newcard, #qpDashboard .qpd-welcome-btn'); await p.waitForTimeout(400);
    // 保存していない変更があると先に確認が出る → 「保存せずに進む」
    const discard = await p.$('#qpLeaveConfirm .qplc-discard');
    if (discard && await discard.isVisible()) { await discard.click(); await p.waitForTimeout(400); }
    await p.click('.nq-card[data-nq="blank"]'); await p.waitForTimeout(800);
  };
  const save = async p => {
    await p.fill('#qf-customer', 'テスト商事'); await p.fill('#qf-person', '山田');
    await p.evaluate(() => window.cloudSaveCurrent({ stay: true })); await p.waitForTimeout(1200);
  };

  // 1) 起動時の番号と「新規見積を作成」
  {
    const { ctx, p, errs } = await open();
    const r0 = await refOf(p);
    ok('起動時：番号が自動で付く（05-今日-001）', r0 === `05-${T}-001`, r0);
    await newQuote(p);
    const r1 = await refOf(p);
    ok('「新規見積を作成」：番号が付く（空のままにならない）', !!r1, r1);
    ok('起動時に付けたまだ保存していない番号を使い回す（001 のまま・連番が飛ばない）', r1 === `05-${T}-001`, r1);
    // 番号を入れたことで「未保存の変更あり」扱いになると、何も書いていないのに離れるときの確認が出てしまう
    const leave = await p.evaluate(() => Promise.race([
      window.cloudConfirmLeaveUnsaved('試験').then(v => (v === true ? 'go' : 'stop')),
      new Promise(r => setTimeout(() => r('asked'), 500)),
    ]));
    ok('新規見積を作成した直後は「未保存の変更」にならない（離れるときの確認が出ない）', leave === 'go', leave);
    await save(p);
    const saved = await p.evaluate(() => (window.__db.quote_presets[0] || {}).ref || ((window.__db.quote_presets[0] || {}).data || {}).fields?.['qf-ref']);
    ok('保存した案件に番号が入る', saved === `05-${T}-001`, saved);
    await newQuote(p);
    const r2 = await refOf(p);
    ok('保存したあとの「新規見積を作成」：次の番号（002）', r2 === `05-${T}-002`, r2);
    await newQuote(p);
    ok('保存せずにもう一度「新規見積を作成」：002 を使い回す', (await refOf(p)) === `05-${T}-002`, await refOf(p));
    // 手で書き換えた番号は使い回さない（新しく採番する）
    await p.fill('#qf-ref', 'MANUAL-1');
    await newQuote(p);
    const r3 = await refOf(p);
    ok('手で入れた番号は引き継がず、新しく採番する（003）', r3 === `05-${T}-003`, r3);
    // 保存済みの案件を開いてから新規 → 開いた案件の番号は使わない
    const id = await p.evaluate(() => window.__db.quote_presets[0].id);
    await p.evaluate(id => window.cloudLoadPreset(encodeURIComponent(id)), id); await p.waitForTimeout(1200);
    ok('保存済みの案件を開くと、その案件の番号が出る', (await refOf(p)) === `05-${T}-001`, await refOf(p));
    await newQuote(p);
    const r4 = await refOf(p);
    ok('保存済みの案件を開いたあとの「新規見積を作成」：その番号は使わず新しく採番（004）', r4 === `05-${T}-004`, r4);
    // 自動採番ボタン（番号の欄が空のとき）
    await p.fill('#qf-ref', '');
    await p.click('#qfRefAuto'); await p.waitForTimeout(300);
    ok('「自動採番」ボタン：番号が付く（005）', (await refOf(p)) === `05-${T}-005`, await refOf(p));
    await newQuote(p);
    ok('「自動採番」で付けたまだ保存していない番号も使い回す（005）', (await refOf(p)) === `05-${T}-005`, await refOf(p));
    // 2) 自由入力で保管
    await dash(p);
    // 「📝 自由入力で保管」（ダッシュボードの「⋯」メニューの中）と同じ処理を呼ぶ
    await p.evaluate(() => window.eiOpenStoreFromDashboard()); await p.waitForTimeout(500);
    await p.fill('#eiText', 'POL 横浜 / POD ロサンゼルス 40HC 1本'); await p.fill('#eiS-customer', 'テスト商事');
    await p.click('#emailImportBox .ei-store-btn'); await p.waitForTimeout(1500);
    const stored = await p.evaluate(() => { const r = window.__db.quote_presets[window.__db.quote_presets.length - 1]; return { ref: r.ref, f: r.data.fields['qf-ref'], n: window.__db.quote_presets.length }; });
    ok('「自由入力で保管」した案件にも番号が付く（まだ保存していない 005 を使う）', stored.f === `05-${T}-005` && stored.n === 2, stored);
    await newQuote(p);
    ok('保管のあとの「新規見積を作成」：次の番号（006）', (await refOf(p)) === `05-${T}-006`, await refOf(p));
    ok('ページのエラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  // 3) 発番ID がない（未登録）ときは何もしない
  {
    const { ctx, p, errs } = await open({ memberNo: null });
    ok('発番IDなし：起動時は番号を付けない', (await refOf(p)) === '', await refOf(p));
    await newQuote(p);
    ok('発番IDなし：「新規見積を作成」でも番号を付けない（空のまま・エラーなし）', (await refOf(p)) === '' && errs.length === 0, { ref: await refOf(p), errs });
    await ctx.close();
  }

  // 4) 日付が変わったら、前の日の番号は使い回さない
  {
    const { ctx, p, errs } = await open({ clockAt: '2026-11-29T23:58:00+09:00' });
    const r0 = await refOf(p);
    ok('日付またぎ：起動時は 11/29 の番号', r0 === '05-261129-001', r0);
    await p.clock.fastForward('05:00');   // 11/30 00:03
    await newQuote(p);
    const r1 = await refOf(p);
    ok('日付またぎ：翌日の「新規見積を作成」は前日の番号を使わず、その日の 001', r1 === '05-261130-001', r1);
    ok('日付またぎ：ページのエラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  await b.close(); srv.close();
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - fail}/${out.length} PASS`);
  process.exit(fail ? 1 : 0);
})();
