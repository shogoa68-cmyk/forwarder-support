// 🏠 ホーム画面と「すべての機能」（js/home.js・Design 51 案A）
//   起動でホーム・上段 4 つ／スマホは下のタブ・数字のカード・マイ機能（最初の 6 つ・追加・小タブ・外す・元に戻す・並べ替え・保存）・
//   すべての機能（18 個・7 カテゴリ・検索）・数字の箱の絞り込み・編集中はサイドピーク・アカウントの並びを読む・表が無いとき、を確かめる。
//   node scripts/design-tests/home-test.js   （CLASSIC=1 で現行／W=390 でスマホ幅）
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

  async function open(opts) {
    opts = opts || {};
    const ctx = await b.newContext({ viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
    if (process.env.CLASSIC) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: false, doc: false })); } catch (e) {} });
    await ctx.addInitScript(o => { window.__opts = o; }, opts);
    await ctx.addInitScript(() => {
      try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('fwd.home', '1'); if (window.__homeLs) localStorage.setItem('fwd.home_v1', window.__homeLs); } catch (e) {}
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
          mk('B5', '14', '提出済み', '', { name: '提示した案件' }),
          mk('B6', '15', '改定中', '', { name: '改定中の案件' }),
          mk('B4', '13', '受注', '', { name: '編集中の受注', locked_by: 'tanaka@x.com', locked_at: fresh }),
        ],
        allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }, { email: 'tanaka@x.com', role: 'member', member_no: 2 }, { email: 'suzuki@x.com', role: 'member', member_no: 3 }],
        user_profiles: [{ email: 'me@x.com', display_name: '自分' }, { email: 'tanaka@x.com', display_name: '田中' }, { email: 'suzuki@x.com', display_name: '鈴木' }],
        user_home: (window.__opts && window.__opts.homeRow) ? [window.__opts.homeRow] : [],
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      Object.assign(db.quote_presets[0].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });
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
            if (t === 'user_home' && window.__opts && window.__opts.noTable) return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation "user_home" does not exist' } }).then(res, rej);
            if (t === 'user_home' && st.op === 'insert') { db.user_home = [JSON.parse(JSON.stringify(st.payload))]; window.__writes.push({ t, op: 'upsert' }); return Promise.resolve({ data: null, error: null }).then(res, rej); }
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert') {
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, JSON.parse(JSON.stringify(o))));
              made.forEach(r => rows.push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (st.op === 'delete') { db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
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
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() { return Promise.resolve(); }, presenceState() { return {}; } };
      const user = { email: 'me@x.com', user_metadata: { full_name: '自分' } };
      const client = {
        from: qb, rpc: name => Promise.resolve({ data: name === 'get_my_role' ? 'admin' : (name === 'quote_acquire_lock' ? 'OK' : null), error: null }), channel: () => ch, removeChannel() {},
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } },
        storage: { from: () => ({ upload: async () => ({ error: null }), remove: async () => ({ error: null }), createSignedUrls: async () => ({ data: [], error: null }) }) },
      };
      window.supabase = { createClient: () => client };
    });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.setDefaultTimeout(10000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
    return { ctx, p, errs };
  }


  const st = p => p.evaluate(() => window.homeState());
  const act = p => p.evaluate(() => (document.querySelector('.tab-content.active') || {}).id);
  const tiles = p => p.evaluate(() => [...document.querySelectorAll('#hmTiles .hm-tile[data-key]')].map(t => t.dataset.key));
  const num = (p, a) => p.evaluate(a => { const e = document.querySelector('#homeRoot [data-hm="' + a + '"] b'); return e ? e.textContent : null; }, a);
  const click = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);
  const phone = W <= 600;
  const shot = async (p, n) => { if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'home-' + n + '-' + W + '.png'), fullPage: true }); };

  let { ctx, p, errs } = await open();
  ok('起動するとホームが出る', (await act(p)) === 'tab-home', await act(p));
  if (!phone) {
    const nav = await p.evaluate(() => [...document.querySelectorAll('.cat-nav > *')].filter(e => e.offsetParent !== null).map(e => e.textContent.trim()));
    ok('上段は 4 つ（ホーム・見積・進行管理・すべての機能）', JSON.stringify(nav) === JSON.stringify(['ホーム', '見積', '進行管理', 'すべての機能']), nav);
    ok('ホームのボタンが選択中', await p.evaluate(() => document.getElementById('hmNavHome').classList.contains('hm-on')));
  } else {
    ok('スマホは上段ナビを隠し、下に 4 つのタブ', await p.evaluate(() => document.querySelector('.cat-nav').offsetParent === null && getComputedStyle(document.getElementById('homeTabbar')).display === 'flex'));
    ok('下のタブは 60px', await p.evaluate(() => document.getElementById('homeTabbar').getBoundingClientRect().height) === 60);
  }
  ok('見積：作業中 2（下書き中＋改定中）', (await num(p, 'qwork')) === '2', await num(p, 'qwork'));
  ok('見積：返事待ち 1', (await num(p, 'qwait')) === '1', await num(p, 'qwait'));
  if (!phone) ok('見積：今月の受注 3', (await num(p, 'qwon')) === '3', await num(p, 'qwon'));
  if (!phone) ok('進行管理：進行中 3', (await num(p, 'oactive')) === '3', await num(p, 'oactive'));
  ok('進行管理：期限切れ 0（灰）', (await num(p, 'oover')) === '0' && await p.evaluate(() => document.querySelector('#homeRoot [data-hm="oover"]').classList.contains('is-zero')));
  ok('最初のマイ機能は 6 つ（この順）', JSON.stringify(await tiles(p)) === '["calc","bookmark","vessel","cost","stats","share"]', await tiles(p));
  ok('最後に［＋ 機能を追加］', await p.evaluate(() => !!document.querySelector('#hmTiles .hm-add')));
  ok('最初の案内の帯が出る', await p.evaluate(() => !!document.querySelector('#homeRoot .hm-intro')));
  ok('アカウントに最初の並びを保存（user_home）', await p.evaluate(() => (window.__db.user_home[0] || {}).items && window.__db.user_home[0].items.length === 6));
  await shot(p, 'home');
  await click(p, '#homeRoot [data-hm="introx"]'); await p.waitForTimeout(700);
  ok('案内を閉じると出ない・アカウントに記録', await p.evaluate(() => !document.querySelector('#homeRoot .hm-intro') && window.__db.user_home[0].intro_done === true));

  // タイルを押して開く
  await click(p, '#hmTiles .hm-tile[data-key="calc"]'); await p.waitForTimeout(400);
  ok('「計算」のタイル → 計算の画面', (await act(p)) === 'tab-calc', await act(p));
  if (!phone) ok('ほかの画面ではナビの「すべての機能」が選択中', await p.evaluate(() => document.getElementById('hmNavAll').classList.contains('hm-on') && !document.getElementById('hmNavHome').classList.contains('hm-on')));

  // すべての機能
  // すべての機能は画面を切り替えず、その場で開閉するパネル
  if (!phone) await click(p, '#hmNavAll'); else await click(p, '#homeTabbar [data-hm-tab="all"]');
  await p.waitForTimeout(300);
  ok('ナビのボタンでパネルが開く（画面は計算のまま）', await p.evaluate(() => window.homeAllOpen() && !document.getElementById('afPanel').hidden) && (await act(p)) === 'tab-calc', await act(p));
  ok('パネルは画面の中に収まる', await p.evaluate(() => { const r = document.getElementById('afPanel').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1; }));
  if (!phone) ok('開いている間はナビの「すべての機能」が選択中・aria-expanded', await p.evaluate(() => { const b = document.getElementById('hmNavAll'); return b.classList.contains('hm-on') && b.getAttribute('aria-expanded') === 'true'; }));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok('Esc で閉じる', await p.evaluate(() => !window.homeAllOpen() && document.getElementById('afPanel').hidden));
  if (!phone) await click(p, '#hmNavAll'); else await click(p, '#homeTabbar [data-hm-tab="all"]');
  await p.waitForTimeout(200);
  await p.mouse.click(phone ? 10 : 6, phone ? 40 : 990); await p.waitForTimeout(200);
  ok('外側（暗い所）を押すと閉じる', await p.evaluate(() => !window.homeAllOpen()));
  if (!phone) await click(p, '#hmNavAll'); else await click(p, '#homeTabbar [data-hm-tab="all"]');
  await p.waitForTimeout(200);
  await click(p, '#afClose'); await p.waitForTimeout(200);
  ok('✕ で閉じる', await p.evaluate(() => !window.homeAllOpen()));
  if (!phone) { await click(p, '#hmNavAll'); await p.waitForTimeout(200); await click(p, '#hmNavAll'); await p.waitForTimeout(200);
    ok('もう一度ボタンを押すと閉じる', await p.evaluate(() => !window.homeAllOpen())); }
  await p.evaluate(() => window.homeOpenAll()); await p.waitForTimeout(300);
  ok('すべての機能：18 個', await p.evaluate(() => document.querySelectorAll('#allfeatRoot .af-ft').length) === 18, await p.evaluate(() => document.querySelectorAll('#allfeatRoot .af-ft').length));
  ok('カテゴリは 7 つ（この順）', JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('#allfeatRoot .af-cat h3')].map(h => h.firstChild.textContent))) === JSON.stringify(['計算', '本船・航路・サイバーポート', '料金・チャージ', '書類・通関・Booking', '情報共有', '管理・実績', 'ヘルプ']));
  ok('ホームにある機能は「✓ ホームにあり」', await p.evaluate(() => document.querySelector('[data-af-toggle="calc"]').textContent.includes('ホームにあり') && document.querySelector('[data-af-toggle="master"]').textContent.includes('ホームに追加')));
  ok('画面で隠している小タブ（BL記載事項など）は出さない', await p.evaluate(() => !document.querySelector('[data-af-toggle="docs/blrules"]') && !!document.querySelector('[data-af-toggle="vessel/cycut"]')));
  await shot(p, 'all');
  await p.fill('#hmAllQ', 'CUT'); await p.waitForTimeout(200);
  const hitCut = await p.evaluate(() => [...document.querySelectorAll('#allfeatRoot .af-ft b')].map(b => b.textContent));
  ok('検索「CUT」→ 本船・航路', JSON.stringify(hitCut) === '["本船・航路"]', hitCut);
  await p.fill('#hmAllQ', 'ほけん'); await p.waitForTimeout(200);
  const hitIns = await p.evaluate(() => [...document.querySelectorAll('#allfeatRoot .af-ft b')].map(b => b.textContent));
  ok('検索「ほけん」→ 計算・知識・参考', hitIns.includes('知識・参考') && hitIns.includes('計算'), hitIns);
  await p.fill('#hmAllQ', 'ぶっきんぐ'); await p.waitForTimeout(200);
  const hitBk = await p.evaluate(() => [...document.querySelectorAll('#allfeatRoot .af-ft b')].map(b => b.textContent));
  ok('検索はひらがな・カタカナを区別しない（ぶっきんぐ → Booking/SI）', JSON.stringify(hitBk) === '["Booking/SI"]', hitBk);
  await p.fill('#hmAllQ', ''); await p.waitForTimeout(200);
  await click(p, '[data-af-toggle="vessel/cycut"]'); await p.waitForTimeout(300);
  ok('小タブ「CY OPEN/CUT」を足すと ✓', await p.evaluate(() => document.querySelector('[data-af-toggle="vessel/cycut"]').textContent === '✓') && (await st(p)).items.includes('vessel/cycut'));
  await click(p, '[data-af-toggle="master"]'); await p.waitForTimeout(300);
  await click(p, '[data-af-toggle="master"]'); await p.waitForTimeout(300);
  ok('「✓ ホームにあり」をもう一度押すと外れる＋［元に戻す］', !(await st(p)).items.includes('master') && await p.evaluate(() => !document.getElementById('hmUndo').hidden));
  await click(p, '#hmUndo button'); await p.waitForTimeout(300);
  ok('元に戻すと戻る', (await st(p)).items.includes('master'));
  await click(p, '[data-af-open="docs"]'); await p.waitForTimeout(300);
  ok('機能のカード本体を押すとその機能が開く', (await act(p)) === 'tab-bldo', await act(p));
  ok('機能を開くとパネルは閉じる', await p.evaluate(() => !window.homeAllOpen() && document.getElementById('afPanel').hidden));

  // ホームで小タブのタイル
  await p.evaluate(() => window.homeOpen()); await p.waitForTimeout(400);
  ok('小タブのタイルは親の名前つき', await p.evaluate(() => { const t = document.querySelector('#hmTiles [data-key="vessel/cycut"]'); return !!t && t.textContent.includes('CY OPEN/CUT') && t.textContent.includes('本船・航路'); }));
  await click(p, '#hmTiles [data-key="vessel/cycut"]'); await p.waitForTimeout(400);
  ok('小タブのタイル → その小タブが開く', (await act(p)) === 'tab-cycut', await act(p));

  // 並べ替え・外す
  await p.evaluate(() => window.homeOpen()); await p.waitForTimeout(300);
  await click(p, '#homeRoot [data-hm="edit"]'); await p.waitForTimeout(200);
  ok('編集の状態：濃い帯・✕・⠿', await p.evaluate(() => !!document.querySelector('.hm-editbar') && document.querySelectorAll('#hmTiles .hm-tx').length === document.querySelectorAll('#hmTiles .hm-tile[data-key]').length && !!document.querySelector('.hm-grip')));
  await shot(p, 'edit');
  await p.focus('#hmTiles .hm-tile[data-key="calc"]'); await p.keyboard.press('Alt+ArrowRight'); await p.waitForTimeout(200);
  ok('Alt＋→ で並べ替え', JSON.stringify((await tiles(p)).slice(0, 2)) === '["bookmark","calc"]', await tiles(p));
  ok('並べ替えたあとも焦点が同じタイル', await p.evaluate(() => document.activeElement && document.activeElement.dataset.key === 'calc'));
  // ドラッグ
  const box = async k => p.evaluate(k => { const r = document.querySelector('#hmTiles [data-key="' + k + '"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, k);
  const a = await box('stats'), bb = await box('bookmark');
  await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(a.x - 20, a.y, { steps: 3 }); await p.mouse.move(bb.x, bb.y, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(300);
  ok('ドラッグで並べ替え（実績を見る → 先頭へ）', (await tiles(p))[0] === 'stats', await tiles(p));
  await click(p, '#hmTiles .hm-tx[data-hm-x="share"]'); await p.waitForTimeout(300);
  ok('✕ で外す＋［元に戻す］', !(await tiles(p)).includes('share') && await p.evaluate(() => !document.getElementById('hmUndo').hidden));
  await click(p, '#hmTiles [data-key="cost"]'); await p.waitForTimeout(200);
  ok('編集中はタイルを押しても開かない', (await act(p)) === 'tab-home');
  await click(p, '#homeRoot [data-hm="editdone"]'); await p.waitForTimeout(700);
  ok('完了で編集をやめる・アカウントに保存', !(await st(p)).edit && await p.evaluate(() => JSON.stringify(window.__db.user_home[0].items) === JSON.stringify(window.homeState().items)));

  // 数字の箱 → 絞り込み
  await click(p, '#homeRoot [data-hm="qwait"]'); await p.waitForTimeout(1500);
  ok('「返事待ち」→ 見積の一覧（提示済みで絞り込み）', (await act(p)) === 'tab-quote-make' && await p.evaluate(() => document.getElementById('tab-quote-make').classList.contains('qp-dash') && document.querySelectorAll('#qpdListWrap .cloud-card').length === 1), await p.evaluate(() => document.querySelectorAll('#qpdListWrap .cloud-card').length));
  if (!phone) ok('見積の画面ではナビの「見積」が選択中', await p.evaluate(() => document.querySelector('.cat-btn[aria-controls="tab-quote-make"]').classList.contains('hm-on')));
  await p.evaluate(() => window.homeOpen()); await p.waitForTimeout(300);
  await click(p, '#homeRoot [data-hm="oover"]'); await p.waitForTimeout(400);
  ok('「期限切れ」→ 進行管理', (await act(p)) === 'tab-ops', await act(p));

  // 編集中：リンク集のタイル → サイドピーク（PC）／スマホは下のタブを隠す
  await p.evaluate(() => { window.switchCategory('quote', document.querySelector('.cat-btn[aria-controls="tab-quote-make"]')); window.qpNewQuote && window.qpNewQuote(); }); await p.waitForTimeout(1200);
  if (!phone) {
    await p.evaluate(() => window.homeOpenFeature('bookmark')); await p.waitForTimeout(500);
    ok('見積の編集中は、リンク集をサイドピークで開く', await p.evaluate(() => window.peekState().open && window.peekState().id === 'tab-bookmark' && document.getElementById('tab-quote-make').classList.contains('active')));
    await p.evaluate(() => window.peekClose());
  } else {
    ok('見積の編集中は下のタブを出さない', await p.evaluate(() => getComputedStyle(document.getElementById('homeTabbar')).display === 'none'));
  }
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();

  // アカウントに保存済みの並びを読む
  ({ ctx, p, errs } = await open({ homeRow: { items: ['manual', 'ref/insurance'], intro_done: true } }));
  ok('アカウントの並びを読む（別の端末と同じ）', JSON.stringify(await tiles(p)) === '["manual","ref/insurance"]' && !(await p.evaluate(() => !!document.querySelector('.hm-intro'))), await tiles(p));
  await ctx.close();

  // 表が無い（SQL 未実行）
  ({ ctx, p, errs } = await open({ noTable: true }));
  ok('表が無くても動く（この端末に保存）', JSON.stringify(await tiles(p)) === '["calc","bookmark","vessel","cost","stats","share"]' && (await st(p)).remote === 'missing', await st(p));
  await p.evaluate(() => window.homeAdd('master')); await p.waitForTimeout(300);
  ok('この端末に保存（localStorage）', await p.evaluate(() => JSON.parse(localStorage.getItem('fwd.home_v1')).items.includes('master')));
  ok('ページのエラーなし（表なし）', errs.length === 0, errs);
  await ctx.close();

  await b.close(); srv.close();
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})();
