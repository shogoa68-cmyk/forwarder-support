// 見た目の決まりを当てた続き（css/ui-apply-2.css・段階 3・2026-12）の試験。
//   ヘッダー（⭐ が黄色い札でない・スマホは名前を出さずアバターだけ）・ページの見出しの大きさ・見積ダッシュボード（幅・読込のボタン・新しい見積の箱）・
//   進行管理（主ボタンは 1 つ）・スマホで下のメニューがある画面に「← 戻る」を出さない。偽の Supabase で案件を並べる（ops-list53-test と同じ形）。
// 使い方: node scripts/design-tests/ui-apply2-test.js   （W=390 でスマホ幅）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' → ' + JSON.stringify(d) : '')); } };
const FAKE = (missing => {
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
});

(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?theme=industry&home=1`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const W = Number(process.env.W) || 1400, phone = W <= 600;
  async function page(empty) {
    const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP', isMobile: phone, hasTouch: phone });
    await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); localStorage.setItem('fwd.uiMode', 'detail'); localStorage.removeItem('opsView_v1'); } catch (e) {} });
    await ctx.addInitScript(FAKE, []);
    if (empty) await ctx.addInitScript(() => { window.__db.quote_presets.length = 0; window.__db.ops_jobs.length = 0; });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(8000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1500);
    p.tab = async t => { await p.evaluate(t => window.switchTab(t), t); await p.waitForTimeout(900); };
    return { p, ctx };
  }
  const { p, ctx } = await page(false);
  ok('Industry で動いている', await p.evaluate(() => document.documentElement.classList.contains('theme-industry')));

  // ヘッダー
  const hd = await p.evaluate(() => { const s = document.getElementById('hdrBmQuickBtn'); const n = document.querySelector('.header .hdr-acct-name'); const t = document.querySelector('.header .header-main h1');
    return { bg: s && getComputedStyle(s).backgroundColor, shown: s && !s.hidden, name: n ? getComputedStyle(n).display : null, tw: t.scrollWidth, tcw: t.clientWidth }; });
  ok('ヘッダー：⭐ よく使う は黄色い札でない（暗い地にうすい白）', hd.shown && !/255, 2\d\d, 1\d\d/.test(hd.bg), hd);
  if (phone) {
    ok('スマホ：アカウントは名前を出さずアバターだけ', hd.name === 'none', hd);
    ok('スマホ：アプリの名前が切れない', hd.tw <= hd.tcw + 1, hd);
  } else ok('PC：アカウントの名前は出る', hd.name !== 'none', hd);

  // ページの見出し
  const sizes = {};
  for (const [t, sel] of [['home', '#tab-home .hm-head h2'], ['quote-make', '#qpDashboard .qpd-title'], ['ops', '#tab-ops .opt-head-t h2'], ['bookmark', '#tab-bookmark .bm-page-title'], ['glossary', '#tab-glossary .gl-head h2'], ['allfeat', '#tab-allfeat .af-head h2']]) {
    await p.tab(t); if (t === 'quote-make') { await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(900); }
    sizes[t] = await p.evaluate(s => { const e = document.querySelector(s); return e ? getComputedStyle(e).fontSize : null; }, sel);
  }
  const want = phone ? '20px' : '24px';
  ok('ページの見出しの大きさがそろっている（' + want + '）', Object.values(sizes).every(v => v === want), sizes);

  // 見積ダッシュボード
  await p.tab('quote-make'); await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1200);
  const qd = await p.evaluate(() => { const d = document.getElementById('qpDashboard'); const ld = document.querySelector('#qpdListWrap .btn-preset-load'); const nc = document.querySelector('#qpDashboard .qpd-newcard'); const c = document.querySelector('#qpdListWrap .cloud-card');
    const h = document.querySelector('#qpDashboard .qpd-title'), m = document.getElementById('dtMoreBtn');
    return { w: d.getBoundingClientRect().width, load: ld && getComputedStyle(ld).backgroundColor, ncBorder: nc && getComputedStyle(nc).borderTopStyle, cardR: c && getComputedStyle(c).borderRadius,
      sameRow: h && m ? Math.abs(h.getBoundingClientRect().top + h.getBoundingClientRect().height / 2 - (m.getBoundingClientRect().top + m.getBoundingClientRect().height / 2)) < 12 : null }; });
  ok('見積ダッシュボード：横幅は 1184px まで', qd.w <= 1184.5, qd);
  ok('見積ダッシュボード：［読込］は青い主ボタン', qd.load === 'rgb(47, 95, 179)', qd);
  ok('見積ダッシュボード：［新しい見積を作る］は点線でない白い箱', qd.ncBorder === 'solid', qd);
  ok('見積ダッシュボード：カードは角丸 8px', qd.cardR === '8px', qd);
  ok('見積ダッシュボード：［⋯］は見出しと同じ行', qd.sameRow === true, qd);
  if (phone) {
    const tb = await p.evaluate(() => { const bs = [...document.querySelectorAll('#dtBar > :not(#dtSearchSlot)')].filter(e => e.offsetParent); const cut = bs.map(e => e.querySelector('button,select') || e).filter(x => x.scrollWidth > x.clientWidth + 2).map(x => x.textContent.trim().slice(0, 8)); const hint = document.querySelector('#dtPrio .dt-pr-hint'); return { n: bs.length, cut, hint: hint ? getComputedStyle(hint).display : null }; });
    ok('スマホ：探す欄の下の道具は文字が切れない', tb.n > 0 && tb.cut.length === 0, tb);
    // 進行の帯：長い名前のボタン（締め切り48時間以内・期限切れ）でも 1 文字ずつ縦に折り返さない（2026-12 iPhone で縦長になった）
    const band = await p.evaluate(() => { const b = document.getElementById('opsBand'); const bs = b.querySelectorAll('.ops-band-b'); const mk = t => { const x = bs[0].cloneNode(true); x.innerHTML = t + ' <b>3</b>'; bs[0].after(x); }; mk('📅 締め切り48時間以内'); mk('⚠ 期限切れ'); return [...b.querySelectorAll('.ops-band-b')].map(e => Math.round(e.getBoundingClientRect().height)); });
    ok('スマホ：進行の帯のボタンは 1 行のまま（縦に伸びない）', band.length >= 3 && band.every(h => h <= 48), band);
    ok('スマホ：優先度の説明は出さない（はみ出さない）', tb.hint === null || tb.hint === 'none', tb);
  }
  if (phone) {
    await p.tab('ops'); await p.tab('home');
    const rn = await p.evaluate(() => { const r = document.getElementById('retNavBtn'); return r ? { hidden: r.hidden, disp: getComputedStyle(r).display } : null; });
    ok('スマホ：ホームでは浮かぶ「← 戻る」を出さない', !rn || rn.hidden || rn.disp === 'none', rn);
  }
  // 短い名前のボタン・見出しが 1〜2 文字ずつ縦に折り返さない（2026-12・点検で見つけた所）
  // 3 文字以上の文字が、1 行あたり 2.5 文字以下で 2 行以上に割れていたら「縦に折り返した」とみなす
  const VERT = () => { const out = []; for (const e of document.querySelectorAll('button,a,[role=tab],[class*=chip],[class*=btn],select,label,th')) {
    const rc = e.getBoundingClientRect(); if (rc.width < 2 || rc.height < 2) continue; const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const txt = (e.innerText || e.textContent || '').trim().replace(/\s+/g, ' '); if (!txt || txt.length > 30) continue;
    const tw = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n, bad = 0;
    while ((n = tw.nextNode())) { const t = n.textContent.trim(); if (t.length < 3) continue; const rg = document.createRange(); rg.selectNodeContents(n); const ls = new Set([...rg.getClientRects()].filter(x => x.width > 0).map(x => Math.round(x.top))).size; if (ls >= 2 && t.length / ls <= 2.5) bad = ls; }
    if (bad) out.push(txt.slice(0, 16) + ' (' + (typeof e.className === 'string' && e.className || e.tagName) + ')'); } return [...new Set(out)]; };
  const clickTxt = (sel, re) => p.evaluate(([sel, re]) => { const b = [...document.querySelectorAll(sel)].find(x => x.offsetParent && new RegExp(re).test(x.textContent)); if (b) b.click(); return !!b; }, [sel, re]);
  const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await p.tab('filing'); await p.evaluate(() => document.querySelectorAll('#tab-filing details').forEach(d => { d.open = true; })); await p.waitForTimeout(300);
  let v = await p.evaluate(VERT);
  ok('ファイリング：早見表の国名などが縦に折り返さない', v.length === 0, v);
  await p.tab('ops'); await clickTxt('#tab-ops button', '一覧'); await p.waitForTimeout(600); await p.evaluate(() => { const b = [...document.querySelectorAll('#tab-ops .opt-go')].find(x => x.offsetParent); if (b) b.click(); }); await p.waitForTimeout(900);   // Design 63：行の［›］で開く
  const opm = await p.evaluate(() => !!document.querySelector('#opmModal')); v = await p.evaluate(VERT);
  ok('作業カード：ボタンが縦に折り返さない', opm && v.length === 0, { opm, v });
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); await p.evaluate(() => { const m = document.getElementById('opmModal'); if (m) m.remove(); });
  await p.tab('quote-make'); await p.evaluate(() => window.openEmailImport && openEmailImport()); await p.waitForTimeout(700);
  const eiOpen = await p.evaluate(() => { const s = document.getElementById('eiSteps'); return !!(s && s.offsetParent); }); v = await p.evaluate(VERT);
  ok('メール取込：段（貼る・確かめる・入れる）が縦に折り返さない', eiOpen && v.length === 0, { eiOpen, v });
  await p.evaluate(() => { const m = document.getElementById('emailImportModal'); if (m) m.style.display = 'none'; });
  await p.tab('stats');
  const stTabs = await p.evaluate(() => [...document.querySelectorAll('#tab-stats .stats-tab-btn')].filter(b => b.offsetParent).map(b => b.textContent.trim()));
  const stBad = [];
  for (const t of stTabs) { await clickTxt('#tab-stats .stats-tab-btn', '^' + esc(t)); await p.waitForTimeout(500); (await p.evaluate(VERT)).forEach(x => stBad.push(t + '：' + x)); }
  if (!stTabs.length) (await p.evaluate(VERT)).forEach(x => stBad.push(x));   // スマホは別の切り替え（いまの画面だけ見る）
  ok('実績：表の見出し・切り替えが縦に折り返さない（' + (stTabs.length || 1) + ' 画面）', stBad.length === 0, stBad);
  ok('ページのエラーなし', p.errs.length === 0, p.errs);
  await ctx.close();

  // 進行管理：何も無いとき、主ボタン（塗り）は 1 つ
  const e = await page(true);
  await e.p.tab('ops'); await e.p.waitForTimeout(600);
  const em = await e.p.evaluate(() => [...document.querySelectorAll('#tab-ops .opt-empty button')].filter(x => x.offsetParent).map(x => getComputedStyle(x).backgroundColor));
  ok('進行管理：何も無いときの塗りのボタンは 1 つ', em.length >= 2 && em.filter(c => c === 'rgb(47, 95, 179)' || c === 'rgb(36, 74, 140)').length === 1, em);
  await e.ctx.close();

  await b.close(); srv.close();
  console.log(`\n${pass} 件成功・${fail} 件失敗`);
  process.exit(fail ? 1 : 0);
})();
