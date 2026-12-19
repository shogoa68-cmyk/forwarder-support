// 進行管理タブ Design 53（案A）の試験：一覧の期限の列・行の色・担当なし・［次を完了］の元に戻す・方向で分ける・絞り込み・
// チェックリストの締め切りの帯・作業 1 行の［⋯］・「← 見積もりに戻る」の出し分け・レギュラーの「作業が未記録」。
// 使い方：node scripts/design-tests/ops-list53-test.js（W=390 でスマホ幅・CLASSIC=1 で現行のテーマ・OUT=<dir> で画面を撮る）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = process.env.ROOT || path.resolve(__dirname, '../..');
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

  async function open(opts) {
    opts = opts || {};
    const ctx = await b.newContext({ viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
    if (process.env.CLASSIC) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: false, doc: false })); } catch (e) {} });
    // Design 61：進行管理は開くと「📅 週」。この試験は一覧の表示で確かめる（その日のうちは覚える動きを使う）
    await ctx.addInitScript(() => { try { const t = new Date(); localStorage.setItem('opsView_v1', JSON.stringify({ d: t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'), v: 'list' })); } catch (e) {} });
    await ctx.addInitScript(missing => {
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
          mk('B5', '14', '受注', '', { name: '上海向け 機械部品', customer: '株式会社サンプル商事' }),
          mk('B6', '15', '受注', '', { name: 'ベトナム向け 建材', customer: 'テスト物産' }),
        ],
        ops_jobs: [
          { id: 'J1', kind: 'spot', title: '展示会の機材 返送', customer: 'イベント社', status: 'active', updated_at: '2026-11-20T00:00:00Z', created_by: 'me@x.com', data: { dir: 'import', mode: '航空（AIR）', coreId: 'IMP2611001-00' } },
          { id: 'J2', kind: 'regular', title: '毎月の部品 定期便', customer: 'X社', status: 'active', updated_at: '2026-11-21T00:00:00Z', created_by: 'me@x.com', data: { dir: 'export', mode: '海上（LCL）', ships: [{ id: 'S1', label: '11月便', date: '2026-11-10', billed: true }, { id: 'S2', label: '12月便', date: '2026-12-08' }] } },
        ],
        ops_guides: [], ops_notes: [], ops_files: [], cp_watch_targets: [], calendar_holidays: [],
        allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }, { email: 'tanaka@x.com', role: 'member', member_no: 2 }, { email: 'suzuki@x.com', role: 'member', member_no: 3 }],
        user_profiles: [{ email: 'me@x.com', display_name: '自分' }, { email: 'tanaka@x.com', display_name: '田中' }, { email: 'suzuki@x.com', display_name: '鈴木' }],
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      Object.assign(db.quote_presets[0].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });
      Object.assign(db.quote_presets[4].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[5].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（LCL）' });
      window.__iso = iso;
      window.__db = db; window.__writes = [];
      const isLocked = r => r.locked_by && r.locked_by !== 'me@x.com' && (Date.now() - new Date(r.locked_at).getTime()) < 90000;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null };
        const api = {
          select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; },
          gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; },
          in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          upsert(o) { st.op = 'insert'; st.payload = o; return api; }, insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; }, delete() { st.op = 'delete'; return api; },
          single() { st.single = true; return api; }, maybeSingle() { st.single = true; return api; },
          then(res, rej) {
            if (window.__missing.includes(t)) return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation "public.' + t + '" does not exist' } }).then(res, rej);
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert') {
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), created_by: 'me@x.com', updated_by: 'me@x.com', uploaded_by: 'me@x.com' }, JSON.parse(JSON.stringify(o))));
              made.forEach(r => rows.push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (st.op === 'delete') { data = rows.filter(r => st.filters.every(f => f(r))).map(r => ({ id: r.id })); db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)) && !(t === 'quote_presets' && isLocked(r)));   // 編集ロック中は RLS で 0 行
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              data = hit.map(r => JSON.parse(JSON.stringify(r)));   // select('*') のように行ぜんぶを返す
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
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() { return Promise.resolve(); }, presenceState() { return {}; } };
      const user = { email: 'me@x.com', user_metadata: { full_name: '自分' } };
      const client = {
        from: qb, rpc: name => Promise.resolve({ data: name === 'get_my_role' ? 'admin' : (name === 'quote_acquire_lock' ? 'OK' : null), error: null }), channel: () => ch, removeChannel() {},
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } },
        storage: { from: bk => ({ upload: async (path, f) => { (window.__obj = window.__obj || []).push({ bk, path, size: f && f.size }); return { error: null }; }, remove: async ps => { window.__obj = (window.__obj || []).filter(o => !ps.includes(o.path)); return { error: null }; }, createSignedUrls: async () => ({ data: [], error: null }), createSignedUrl: async (path, sec, o) => { (window.__signed = window.__signed || []).push({ path, dl: !!(o && o.download) }); return { data: { signedUrl: 'http://127.0.0.1:1/' + path }, error: null }; } }) },
      };
      window.supabase = { createClient: () => client };
    }, opts.missing || []);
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

  const OUT = process.env.OUT || '';
  const shot = async (n, loc) => { if (!OUT) return; const f = OUT + '/' + n + '-' + W + '.png'; if (loc) await p.locator(loc).first().screenshot({ path: f }); else await p.screenshot({ path: f }); };
  const rowOf = t => p.evaluate(t => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes(t)); return r ? { t: r.textContent.replace(/\s+/g, ' '), cls: r.className } : null; }, t);
  await p.evaluate(() => { window.__opsUndoMs = 1500; });
  // B1：2 つ目の作業の期限を今日に（期限の列・橙の行）
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(400);
  await p.evaluate(d => { const i = document.querySelector('#opmModal .opm-step .opm-due[data-i="1"]'); i.value = d; i.dispatchEvent(new Event('change', { bubbles: true })); }, await p.evaluate(() => window.__iso(0))); await p.waitForTimeout(500);
  // チェックリスト（Design 53 の 5・6）
  ok('左右 2 列：左に作業・右の列に「📅 予定」（締め切りの編集の表は隠す・Design 61）', await p.evaluate(() => { const st = document.querySelector('#opmModal .opm-main .opm-steps'), pl = document.querySelector('#opmModal .opm-side .opm-plan'); if (!st || !pl || document.querySelector('#opmModal .opm-dl-body')) return false; if (innerWidth <= 600) return !!document.querySelector('#opmModal .opm-ptabs [data-v="plan"]') && pl.getClientRects().length === 0; return pl.getBoundingClientRect().left >= st.getBoundingClientRect().right; }));
  ok('作業の行：☑・作業名・期限（未定）・担当なし・［⋯］', await p.evaluate(() => { const li = document.querySelectorAll('#opmModal .opm-step')[3]; return !!li && /未定/.test(li.querySelector('.opm-step-due').textContent) && /担当なし/.test(li.querySelector('.opm-step-who').textContent) && !!li.querySelector('[data-opm="menu"]') && !li.querySelector('.opm-tools'); }));
  ok('期限を入れた作業は「11/30 今日」の形', await p.evaluate(() => /今日/.test(document.querySelectorAll('#opmModal .opm-step')[1].querySelector('.opm-step-due').textContent)));
  // Design 61 段階 2：見出しの右＝進み具合・［＋ 追加 ▾］・［📘 手順書］・［⋯］・［✕］（スマホは下に固定の［＋ 追加］［📘 手順書］［⋯］とタブ）
  if (W > 600) {
    ok('見出しの右に 進み具合→［＋ 追加 ▾］→［📘 手順書］→［⋯］→［✕］', await p.evaluate(() => { const q = s => document.querySelector('#opmModal .opm-head ' + s); const xs = ['.opm-head-prog', '#opmHeadAdd', '.opm-head-man', '.opm-head-more', '.opm-x'].map(q); return xs.every(Boolean) && xs.every((e, k) => !k || e.getBoundingClientRect().left >= xs[k - 1].getBoundingClientRect().right - 1); }));
    await p.evaluate(() => document.querySelector('#opmHeadAdd [data-opm="menu"]').click()); await p.waitForTimeout(200);
    ok('［＋ 追加 ▾］の中に 作業を追加・メール・メモから読み取る・締め切りを追加', await p.evaluate(() => { const m = document.querySelector('#opmHeadAdd .opm-menu'); return !m.hidden && ['addopen', 'import', 'dladdopen'].every(a => !!m.querySelector('[data-opm="' + a + '"]')); }));
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    ok('作業の表の上の文字リンク・下の追加欄は出さない', await p.evaluate(() => !document.querySelector('#opmModal .opm-imp-link, #opmModal .opm-add-link') && !document.getElementById('opmAddIn')));
  } else {
    ok('スマホ：見出しのボタンは隠し、下に固定の［＋ 追加］［📘 手順書］［⋯］（48px）', await p.evaluate(() => { const hb = document.getElementById('opmHeadAdd'); const bs = [...document.querySelectorAll('#opmPhBar > .opm-btn, #opmPhBar > .opm-ph-w > .opm-btn')]; return hb.getClientRects().length === 0 && bs.length === 3 && bs.every(b => b.getBoundingClientRect().height >= 48); }));
    ok('スマホ：タブ［☑ 作業｜📅 予定｜✉️］・最初は作業', await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-ptab')].map(b => b.dataset.v).join() === 'work,plan,mail' && document.querySelector('#opmModal .opm-ptab.is-on').dataset.v === 'work'));
    await p.evaluate(() => document.querySelector('#opmModal .opm-ptab[data-v="plan"]').click()); await p.waitForTimeout(250);
    ok('スマホ：［📅 予定］で予定の箱だけ（作業の表は隠す）', await p.evaluate(() => document.querySelector('#opmModal .opm-plan').getClientRects().length > 0 && document.querySelector('#opmModal .opm-steps').getClientRects().length === 0 && document.querySelector('#opmModal .opm-sbox-mail').getClientRects().length === 0));
    await p.evaluate(() => document.querySelector('#opmModal .opm-ptab[data-v="work"]').click()); await p.waitForTimeout(250);
  }
  ok('説明文は「?」の中（最初は出さない）', await p.evaluate(() => !document.querySelector('#opmModal .opm-note')));
  await p.evaluate(() => document.querySelector('#opmModal [data-opm="help"]').click()); await p.waitForTimeout(200);
  ok('「?」で説明が出る', await p.evaluate(() => !!document.querySelector('#opmModal .opm-note')));
  ok('基幹 ID・手がかりは下に畳む', await p.evaluate(() => { const d = document.querySelector('#opmModal details.opm-more'); return !!d && !d.open && !!d.querySelector('.oid-sec'); }));
  await p.evaluate(() => document.querySelector('#opmModal [data-opm="dltoggle"]').click()); await p.waitForTimeout(300);
  ok('［編集］で締め切りの表が開き、空の日付は「未定」', await p.evaluate(() => getComputedStyle(document.querySelector('#opmModal .opm-dl-body')).display !== 'none' && [...document.querySelectorAll('#opmModal .opm-dl-row .opm-dw.is-empty .opm-dw-un')].some(e => getComputedStyle(e).display !== 'none')));
  await shot('checklist', '#opmModal .opm-box');
  await p.evaluate(() => document.querySelectorAll('#opmModal .opm-step [data-opm="menu"]')[2].click()); await p.waitForTimeout(200);
  const menu = await p.evaluate(() => { const m = document.querySelector('#opmModal .opm-menu:not([hidden])'); return m ? [...m.querySelectorAll('button')].map(b => b.textContent) : null; });
  ok('［⋯］：詳細を開く／名前を変える／期限を変える／担当を変える／コアポイント／上へ／下へ／複製する／削除', !!menu && menu.join('|') === '詳細を開く|名前を変える|期限を変える|担当を変える|🏐 コアポイントにする（ボールは相手側）|上へ|下へ|複製する|削除', menu);
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok('Esc はまず［⋯］だけ閉じる', await p.evaluate(() => !document.querySelector('#opmModal .opm-menu:not([hidden])') && !document.getElementById('opmModal').hidden));
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  // 一覧
  await p.evaluate(() => window.opsGoTab('active')); await p.waitForTimeout(1200);
  ok('上部：［↻］［＋ 進行を作る］・［見積ダッシュボードへ］なし・説明は「?」', await p.evaluate(() => !!document.querySelector('#opsRoot .opt-head [data-opt="reload"]') && !!document.querySelector('#opsRoot .opt-head [data-opt="new"]') && !document.querySelector('#opsRoot .opt-head [data-opt="dash"]') && document.querySelector('#opsRoot .opt-lead').hidden));
  ok('数字の箱「今日・明日」', await p.evaluate(() => [...document.querySelectorAll('#opsRoot .opt-tile')].some(t => /今日・明日/.test(t.textContent))));
  if (W > 1100) ok('列の見出し（期限・案件・進み具合・次の作業・担当）', await p.evaluate(() => { const h = document.querySelector('#opsRoot .opt-lhead'); return !!h && getComputedStyle(h).display !== 'none' && /期限.*案件.*進み具合.*次の作業・担当/.test(h.textContent); }));
  let r1 = await rowOf('R-B1');
  ok('期限が今日の行は橙（is-soon）・期限の列に「今日」', r1 && /is-soon/.test(r1.cls) && /今日/.test(r1.t), r1);
  ok('担当の無い作業は「担当なし」', r1 && /担当なし/.test(r1.t), r1);
  ok('ボタンは 3 つの枠［✓ 次を完了］［開く］［⋯］・［⋯］の中に［💼 見積を開く］（Design 61）', await p.evaluate(async () => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('R-B1')); const okb = !!r.querySelector('.opt-a1 [data-opt="next"]') && r.querySelector('[data-opt="list"]').textContent === '開く' && !!r.querySelector('[data-opt="rmore"]') && !r.querySelector('.opt-acts > [data-opt="quote"]'); r.querySelector('[data-opt="rmore"]').click(); await new Promise(f => setTimeout(f, 200)); const r2 = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('R-B1')); const m = r2.querySelector('.opt-rmenu [data-opt="quote"]'); document.body.click(); await new Promise(f => setTimeout(f, 200)); return okb && !!m && /見積を開く/.test(m.textContent) && !document.querySelector('#opsRoot .opt-rmenu'); }));
  if (W > 600) ok('最後の行の［⋯］の小窓が一覧の下で切れない（中身なしは「ほかの操作はありません」）', await p.evaluate(async () => { const rs = [...document.querySelectorAll('#opsRoot .opt-row')]; const res = [];
    for (const k of [0, rs.length - 1]) { const r = [...document.querySelectorAll('#opsRoot .opt-row')][k]; r.querySelector('[data-opt="rmore"]').click(); await new Promise(f => setTimeout(f, 200));
      const m = document.querySelector('#opsRoot .opt-rmenu'); const b = m.getBoundingClientRect(); const pts = [[b.left + 20, b.top + 10], [b.left + 20, b.bottom - 10]];
      res.push(m.children.length > 0 && pts.every(([x, y]) => { const h = document.elementFromPoint(x, y); return h && m.contains(h); }));
      document.body.click(); await new Promise(f => setTimeout(f, 200)); }
    return res.every(Boolean); }));
  if (W > 600) ok('進み具合の棒は全部同じ長さ', await p.evaluate(() => { const w = [...document.querySelectorAll('#opsRoot .opt-pbar')].map(b => Math.round(b.getBoundingClientRect().width)); return w.length >= 3 && w.every(x => x === w[0]); }));
  ok('レギュラーは「便 2（進行中 2）」と 1 つ目の枠に［＋ 便］（Design 61）', await p.evaluate(() => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.dataset.src === 'regular'); return !!r && /便 2（進行中 2）/.test(r.textContent) && r.querySelector('.opt-a1 [data-opt="ship"]').textContent === '＋ 便'; }));
  ok('お客様名は行の先頭に大きく（.opt-cust）', await p.evaluate(() => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('上海向け')); const c = r && r.querySelector('.opt-cust'); return !!c && /株式会社サンプル商事/.test(c.textContent) && parseFloat(getComputedStyle(c).fontSize) >= 15 && parseFloat(getComputedStyle(c).fontSize) > parseFloat(getComputedStyle(r.querySelector('.opt-t .opt-ttl')).fontSize) && !/サンプル商事/.test(r.querySelector('.opt-main small').textContent); }));
  ok('基幹REF# は案件の 2 行目に灰の字（REF# IMP…／未入力は「REF# 未入力」を押せる・橙の札はなし・Design 61）', await p.evaluate(() => { const rs = [...document.querySelectorAll('#opsRoot .opt-row')]; const j = rs.find(x => x.textContent.includes('展示会の機材')); const o = rs.find(x => x.textContent.includes('上海向け')); const f = j && j.querySelector('.opt-meta .opt-meta-ref'); return !!f && /REF# IMP2611001-00/.test(f.textContent) && !f.classList.contains('is-empty') && !!o.querySelector('.opt-meta button.opt-meta-ref.is-empty') && !o.querySelector('.opt-ref.is-empty') && !o.querySelector('.opt-custrow .opt-ref') && !/🆔/.test(j.querySelector('.opt-main small').textContent); }));
  // 未入力の REF# はその場で入力できる（形が違えば入力を続ける・正しければ保存して札に変わる）
  await p.evaluate(() => { const o = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('上海向け')); o.querySelector('button.opt-meta-ref.is-empty').click(); }); await p.waitForTimeout(200);
  ok('「REF# 未入力」を押すと入力欄が開いて焦点が入る', await p.evaluate(() => { const i = document.querySelector('#opsRoot .opt-ref-in'); return !!i && document.activeElement === i; }));
  const pre = await p.evaluate(() => { const i = document.querySelector('#opsRoot .opt-ref-in'); return { v: i.value, ph: i.placeholder, hint: (i.parentElement.querySelector('.oid-fmt') || {}).textContent || '' }; });
  ok('入力の型：輸出の案件は先頭に EXP が入り、例と形の案内が出る', pre.v === 'EXP' && /EXP2612345-00/.test(pre.ph) && /枝番2桁/.test(pre.hint), pre);
  await p.evaluate(() => { window.__cpq = []; window.CyberPort = Object.assign({}, window.CyberPort, { tradesSearch: async q => { window.__cpq.push(q.keyword); await new Promise(r => setTimeout(r, 150)); return { data: q.keyword === 'EXP2611999-00' ? [{ tradeNo: 'EXP_2026112000000001', tradeName: 'EXP2611999-00' }] : [] }; } }); });
  await p.fill('#opsRoot .opt-ref-in', 'ABC'); await p.press('#opsRoot .opt-ref-in', 'Enter'); await p.waitForTimeout(400);
  ok('形が違う番号は保存せず、入力を続ける', await p.evaluate(() => !!document.querySelector('#opsRoot .opt-ref-in') && !window.__db.quote_presets.find(r => r.id === 'B5').data.fields['qf-core-ref']));
  await p.fill('#opsRoot .opt-ref-in', ''); await p.type('#opsRoot .opt-ref-in', 'exp261199900');
  await shot('ref-mask', '#opsRoot .opt-ref-edit');
  ok('入力の型：打つと「-」が自動で入る', await p.evaluate(() => document.querySelector('#opsRoot .opt-ref-in').value === 'EXP2611999-00'));
  await p.fill('#opsRoot .opt-ref-in', 'exp2611999-00'); await p.press('#opsRoot .opt-ref-in', 'Enter'); await p.waitForTimeout(900);
  ok('正しい番号は保存して札に変わる', await p.evaluate(() => { const o = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('上海向け')); const f = o && o.querySelector('.opt-meta-ref'); return !document.querySelector('#opsRoot .opt-ref-in') && !!f && !f.classList.contains('is-empty') && /REF# EXP2611999-00/.test(f.textContent) && window.__db.quote_presets.find(r => r.id === 'B5').data.fields['qf-core-ref'] === 'EXP2611999-00'; }));
  ok('保存した番号は、サイバーポートで取引を自動で照合して「🛰 取引あり」', await p.evaluate(() => { const o = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('上海向け')); const m = o && o.querySelector('.opt-cpm'); return window.__cpq.includes('EXP2611999-00') && !!m && m.classList.contains('is-ok') && /取引あり/.test(m.textContent); }));
  await shot('ref-cpmark', '#opsRoot .opt-row:has(.opt-cpm)');
  await p.evaluate(() => { const o = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('ベトナム向け')); o.querySelector('button.opt-meta-ref.is-empty').click(); }); await p.waitForTimeout(200);
  await p.press('#opsRoot .opt-ref-in', 'Escape'); await p.waitForTimeout(200);
  ok('Esc で入力をやめる（保存しない）', await p.evaluate(() => !document.querySelector('#opsRoot .opt-ref-in') && !window.__db.quote_presets.find(r => r.id === 'B6').data.fields['qf-core-ref']));
  ok('編集中の案件は「REF# 未入力」を押せない（文字だけ）', await p.evaluate(() => { const o = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('編集中の受注')); return !o || (!!o.querySelector('span.opt-meta-ref.is-empty') && !o.querySelector('button.opt-meta-ref')); }));
  // 件名をその場で直す（2026-12）：見積の案件＝案件名だけ（頭の R-B1 は残す）・進行＝名前
  ok('件名は押せる字（.opt-ttl-b）・編集中の案件は押せない', await p.evaluate(() => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('R-B1')); const lk = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('編集中の受注')); return !!r.querySelector('button.opt-ttl-b[data-opt="ttledit"]') && (!lk || (!lk.querySelector('button.opt-ttl-b') && !!lk.querySelector('b.opt-ttl'))); }));
  await p.evaluate(() => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('R-B1')); r.querySelector('.opt-ttl-b').click(); }); await p.waitForTimeout(200);
  const te = await p.evaluate(() => { const i = document.querySelector('#opsRoot .opt-ttl-in'); return i ? { v: i.value, f: document.activeElement === i, pre: (document.querySelector('#opsRoot .opt-ttl-pre') || {}).textContent } : null; });
  ok('押すと入力欄に変わり、焦点が入る・頭の見積番号は入力の外（R-B1 /）・中身は案件名', !!te && te.f && te.v === '輸出FCL案件' && te.pre === 'R-B1 /', te);
  await p.press('#opsRoot .opt-ttl-in', 'Escape'); await p.waitForTimeout(200);
  ok('Esc でやめる（保存しない）', await p.evaluate(() => !document.querySelector('#opsRoot .opt-ttl-in') && !window.__db.quote_presets.find(r => r.id === 'B1').data.fields['qf-case-name']));
  await p.evaluate(() => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('R-B1')); r.querySelector('.opt-ttl-b').click(); }); await p.waitForTimeout(200);
  await p.fill('#opsRoot .opt-ttl-in', 'LOT36 東京→釜山 FCL'); await shot('ttl-edit', '#opsRoot .opt-row:has(.opt-ttl-in)'); await p.press('#opsRoot .opt-ttl-in', 'Enter'); await p.waitForTimeout(900);
  const tq = await p.evaluate(() => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('R-B1')); return { f: window.__db.quote_presets.find(r => r.id === 'B1').data.fields['qf-case-name'], ref: window.__db.quote_presets.find(r => r.id === 'B1').data.fields['qf-ref'], t: r && r.querySelector('.opt-ttl').textContent, open: !!document.querySelector('#opsRoot .opt-ttl-in') }; });
  ok('Enter で保存：案件名（qf-case-name）だけ変わり、件名は「R-B1 / 新しい名前」', tq.f === 'LOT36 東京→釜山 FCL' && tq.ref === 'R-B1' && tq.t === 'R-B1 / LOT36 東京→釜山 FCL' && !tq.open, tq);
  await p.evaluate(() => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('展示会の機材')); r.querySelector('.opt-ttl-b').click(); }); await p.waitForTimeout(200);
  await p.fill('#opsRoot .opt-ttl-in', '   '); await p.click('#opsRoot .opt-ttl-edit [data-opt="ttlsave"]'); await p.waitForTimeout(400);
  ok('進行の名前は空にできない（入力を続ける）', await p.evaluate(() => !!document.querySelector('#opsRoot .opt-ttl-in') && window.__db.ops_jobs.find(j => j.id === 'J1').title === '展示会の機材 返送'));
  await p.fill('#opsRoot .opt-ttl-in', '展示会の機材 返送（上海）'); await p.click('#opsRoot .opt-ttl-edit [data-opt="ttlsave"]'); await p.waitForTimeout(900);
  ok('［保存］で進行の名前（ops_jobs.title）を直す', await p.evaluate(() => !document.querySelector('#opsRoot .opt-ttl-in') && window.__db.ops_jobs.find(j => j.id === 'J1').title === '展示会の機材 返送（上海）' && [...document.querySelectorAll('#opsRoot .opt-row .opt-ttl')].some(e => e.textContent === '展示会の機材 返送（上海）')));
  ok('「未着手」の文字は出さない', await p.evaluate(() => !/未着手/.test(document.getElementById('opsRoot').textContent)));
  // ［次を完了］→ 元に戻す
  await p.evaluate(() => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('R-B1')); r.querySelector('[data-opt="next"]').click(); });
  await p.waitForTimeout(300);
  const band = await p.evaluate(() => (document.querySelector('#opsRoot .opt-undo') || {}).textContent || '');
  ok('次を完了 → 行の下に「元に戻す（数え下げ）」の帯', /R-B1『ブッキング依頼』を完了しました/.test(band) && /元に戻す（\d）/.test(band), band);
  await shot('undo');
  const saved = () => p.evaluate(() => { const r = window.cloudGetAllRows().find(r => r.id === 'B1'); try { return JSON.parse(r.data.fields['qf-ops'] || '{}').s.filter(x => x.d).length; } catch (e) { return 0; } });
  ok('取り消せる間は保存しない', (await saved()) === 0);
  ok('行の見た目はすぐ 1/8', /1\/8/.test((await rowOf('R-B1')).t));
  await p.evaluate(() => document.querySelector('#opsRoot [data-opt="undo"]').click()); await p.waitForTimeout(300);
  ok('［元に戻す］で 0/8 に戻り、保存しない', /0\/8/.test((await rowOf('R-B1')).t) && (await saved()) === 0);
  await p.evaluate(() => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('R-B1')); r.querySelector('[data-opt="next"]').click(); });
  await p.waitForTimeout(400);
  await p.evaluate(() => { const r = [...document.querySelectorAll('#opsRoot .opt-row')].find(x => x.textContent.includes('R-B5')); r.querySelector('[data-opt="next"]').click(); });
  await p.waitForTimeout(800);
  ok('別の行の［次を完了］で、前の分はその場で保存', (await saved()) === 1);
  await p.waitForTimeout(2200);
  ok('時間がたつと保存し、帯は消える', await p.evaluate(() => { const r = window.cloudGetAllRows().find(r => r.id === 'B5'); try { return JSON.parse(r.data.fields['qf-ops']).s.filter(x => x.d).length === 1; } catch (e) { return false; } }) && await p.evaluate(() => !document.querySelector('#opsRoot .opt-undo')));
  ok('申し送りに 1 行（保存したときだけ）', await p.evaluate(() => (window.__db.quote_comments || []).filter(c => /ブッキング依頼/.test(c.body || '')).length >= 1));
  // 方向で絞る・分ける
  await p.evaluate(() => { const s = document.getElementById('optDir'); s.value = 'imp'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(300);
  const imp = await p.evaluate(() => [...document.querySelectorAll('#opsRoot .opt-row')].map(r => r.textContent));
  ok('方向：輸入 で輸入の進行だけ', imp.length >= 1 && imp.every(t => /輸入/.test(t)), imp.length);
  await p.evaluate(() => { const s = document.getElementById('optDir'); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(200);
  await p.evaluate(() => { const s = document.getElementById('optSort'); s.value = 'dir'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(300);
  const heads = await p.evaluate(() => [...document.querySelectorAll('#opsRoot .opt-dir-h')].map(h => h.textContent));
  ok('並び順「輸出・輸入で分ける」で 📤 輸出 N件／📥 輸入 N件 の束', heads.length >= 2 && /📤 輸出 \d+件/.test(heads[0]) && /📥 輸入 \d+件/.test(heads[1]), heads);
  await shot('dir');
  await p.evaluate(() => { const s = document.getElementById('optSort'); s.value = 'due'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(200);
  await p.evaluate(() => { const s = document.getElementById('optWho'); s.value = 'none'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(300);
  ok('担当：担当なし で担当の無い進行だけ', await p.evaluate(() => [...document.querySelectorAll('#opsRoot .opt-row')].every(r => /担当なし/.test(r.textContent))));
  await p.evaluate(() => { const s = document.getElementById('optWho'); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(200);
  if (W <= 600) {
    ok('スマホ：絞り込みは 1 つのボタン、シートで開く', await p.evaluate(() => getComputedStyle(document.querySelector('#opsRoot .opt-fs')).display === 'none' && getComputedStyle(document.querySelector('#opsRoot .opt-fs-btn')).display !== 'none'));
    await p.evaluate(() => document.querySelector('#opsRoot [data-opt="fs"]').click()); await p.waitForTimeout(300);
    ok('シートに種類・方向・担当・期限', await p.evaluate(() => { const f = document.querySelector('#opsRoot .opt-fs'); return getComputedStyle(f).position === 'fixed' && !!f.querySelector('#optDir') && !!f.querySelector('#optWho') && !!f.querySelector('[data-opt="src"]'); }));
    await shot('sheet');
    await p.evaluate(() => document.querySelector('#opsRoot [data-opt="fsclose"]').click()); await p.waitForTimeout(200);
    ok('スマホ：案件名は 2 行まで（番号だけにしない）', await p.evaluate(() => { const b = document.querySelector('#opsRoot .opt-row .opt-t b'); return getComputedStyle(b).whiteSpace !== 'nowrap'; }));
  }
  // 「← 見積もりに戻る」：上段ナビから開いたときは出さない・見積から来たら出す
  // 見積へ戻るボタン：いつもの #backToQuoteFab か、戻り先が見積の #retNavBtn（return-nav.js）のどちらか
  const fabVis = () => p.evaluate(() => { const vis = f => !!f && !f.hidden && getComputedStyle(f).display !== 'none'; const r = document.getElementById('retNavBtn'); return vis(document.getElementById('backToQuoteFab')) || (vis(r) && document.body.dataset.retTo === 'quote'); });
  await p.evaluate(() => window.switchCategory('bookmark', document.querySelector('.cat-btn[aria-controls="tab-bookmark"]'))); await p.waitForTimeout(400);
  await p.evaluate(() => { window.switchCategory('ops', document.querySelector('.cat-btn[aria-controls="tab-ops"]')); window.retNavClear && window.retNavClear(); }); await p.waitForTimeout(500);
  ok('ほかの画面から開いたときは「← 見積もりに戻る」を出さない', !(await fabVis()));
  // 2026-12 シンプル化：「← 見積に戻る」は見積の入力中（ダッシュボードではない）から来たときだけ（上のタブ［見積］で戻れるため）
  await p.evaluate(() => window.switchCategory('quote', document.querySelector('.cat-btn[aria-controls="tab-quote-make"]'))); await p.waitForTimeout(500);
  await p.evaluate(() => { window.qpNewQuote && window.qpNewQuote(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.switchCategory('ops', document.querySelector('.cat-btn[aria-controls="tab-ops"]'))); await p.waitForTimeout(500);
  ok('見積の入力中から開いたときは「← 見積に戻る」を出す', await fabVis());
  // レギュラー：請求済みなのに作業 0 の過去の便
  await p.evaluate(() => window.opsOpenJob('J2')); await p.waitForTimeout(500);
  ok('レギュラー：請求済みの過去の便で作業 0 なら「作業が未記録」', await p.evaluate(() => /作業が未記録/.test(document.getElementById('ojModal').textContent)));
  ok('ページのエラーなし', !errs.length, errs);
  console.log(fails ? 'FAIL=' + fails : 'ALL PASS');
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
