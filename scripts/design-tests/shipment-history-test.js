// 🚢 過去の出荷記録（shipment-history.js）：基幹システムの CSV（Shift_JIS）を読む・列の当てはめ・確かめ（新しく／上書き／変わらない／飛ばす・
// 気になる行・マスターに無い名前）・取り込む・もう一度入れても増えない・取り消す・一覧の絞り込み・マスター詳細の「📂 案件」タブの「🚢 過去の出荷」。
// 偽の Supabase（master-cases-test.js と同じ作り）。実サーバーには接続しない。CSV の中身は架空。
//   node scripts/design-tests/shipment-history-test.js（THEME=1 で Industry・W=390 でスマホ幅・OUT=<dir> で写真）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');

// 架空の CSV（Shift_JIS・基幹システムの書き出しと同じ並び：コンテナ 3 組・品物１/２・最後に合計の「Z」行）
const CSV_SJIS = Buffer.from('am9iIyxzZXJ2aWNli+aVqiyCqItxLJHjl52TWCyU9Y1sLINWg2KDcIFbLINSg5ODVINDg2qBWyyRRInvjtAsjvOCr5JuLJDPkm4sideCqILrgrWSbiyUepGXkm4sj2+NYJP6LIvGlrGSU5OWLJZmiNWP8IyPLINSg5ODZYNpg1SDQ4NZLINeg0ODdiyWe5CULINSg5ODZYNpg1SDQ4NZLINeg0ODdiyWe5CULINSg5ODZYNpg1SDQ4NZLINeg0ODdiyWe5CULJWBksqVaSyK64yvlWksj8GWaJZALJVplaiCUCyVaZWoglEsR1csTTMsQ1cNCkVYUDI1MDIwMDEsQ1kvQ1ksg2WDWINnibuKd4qUjq6J747QLEFCQyBMT0dJU1RJQ1MgQ08uLENOLFRFU1QgQ0hFTSBDTy4sQlVZRVIgT05FIExURC4sU0lUQ4Fpg2WDWINnikOJXoFqLFlPS09IQU1BIENZLCJZT0tPSEFNQSxKQVBBTiIsIldVSEFOLCBDSElOQSIsV1VIQU4gQ1ksMjAyNTAyMTQsjlKTYyxDSUYsNDAsSEMsMiwyMCxHUCwxLCwsMCwxLDAsMCyDdINGg4uDZywsIjExLDM1MCIsMjQuMDY4LDANCkVYUDI1MDUwMDIsQ1kvQ1ksg2WDWINnibuKd4qUjq6J747QLE5JTCwsVEVTVCBDSEVNIENPLixCVVlFUiBUV08gTFRELixXQU4gSEFJIExJTkVTLFlPS09IQU1BIENZLCJZT0tPSEFNQSxKQVBBTiIsIkhVQU5HUFUsIENISU5BIixIVUFOR1BVIENZLDIwMjUvNS84LI2yk6EsLDIwLEdQLDEsLCwwLCwsMCwwLDEsMCyDjYFbg4ssg3iDi4NnLDM0MDAsOS40NjUsMA0KRVhQMjYxMTAwMyxDWS9DWSyDZYNYg2eJu4p3KIqUKSxOSUwsLFRFU1QgQ0hFTSBDTy4sQlVZRVIgVFdPIExURC4sV0FOIEhBSSBMSU5FUyxZT0tPSEFNQSBDWSwiWU9LT0hBTUEsSkFQQU4iLCJIVUFOR1BVLCBDSElOQSIsSFVBTkdQVSBDWSwyMDI2MDExNyyNspOhLENJRiw0MCxIQywxLCwsMCwsLDAsMSwwLDAsg3SDRoOLg2csLDAsMCwwDQpaLCwsLCwsLCwsLCwsMCwsLCwsMCwsLDAsLCwwLCwsLCwsIjE0LDc1MCIsMzMuNTMzLDANCg==', 'base64');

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
  const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));
  const W = +(process.env.W || 1400), PHONE = W <= 600;

  const ME = 's@example.com';
  const seed = {
    master_votes: [
      { field: 'customer', value: 'テスト化学株式会社', voter_email: ME }, { field: 'sv', value: 'SITC', voter_email: ME },
      { field: 'sv', value: 'WAN HAI LINES', voter_email: ME }, { field: 'sv', value: 'テスト海運', voter_email: ME },
    ],
    synonym_groups: [{ id: 'g1', field: 'customer', canonical: 'テスト化学株式会社', aliases: ['テスト化学(株)'] }, { id: 'g2', field: 'sv', canonical: 'テスト海運', aliases: ['22AA'] }],
    master_details: [
      { id: 'm-cust', field: 'customer', value: 'テスト化学株式会社', details: { location: '東京' } },
      { id: 'm-sitc', field: 'sv', value: 'SITC', details: {} },
    ],
    alias_rules: [], ops_jobs: [], master_case_links: [],
    // 見積：q1 は基幹 REF# が EXP2502001-00（-00 を外すと job# と同じ＝自動でつながる）・q2 は REF# なし（同じお客様・荷おろし地・出港の前＝手でつなぐ候補）
    quote_presets: [
      { id: 'q1', name: '横浜→武漢 フェルト', customer: 'テスト化学株式会社', pol: 'YOKOHAMA', pod: 'WUHAN', status: '受注', created_at: '2025-01-20T01:00:00Z', updated_at: '2025-01-20T01:00:00Z', data: { fields: { 'qf-core-ref': 'EXP2502001-00', 'qf-status': '受注' }, rows: [] } },
      { id: 'q2', name: '横浜→黄埔 ロール', customer: 'テスト化学株式会社', pol: 'YOKOHAMA', pod: 'HUANGPU', status: '提示済み', created_at: '2025-04-20T01:00:00Z', updated_at: '2025-04-20T01:00:00Z', data: { fields: {}, rows: [] } },
      // q4 は旧フォーマットで今日取り込んだ見積（created_at は取り込んだ日・見積日 2025-12-25・有効期限 2026-01-31）→ EXP2611003（出港 2026-01-17）の候補
      { id: 'q4', name: '2512001-00_テスト化学', customer: 'テスト化学株式会社', pol: 'YOKOHAMA', pod: 'HUANGPU', status: '提示済み', created_at: '2026-12-20T06:00:00Z', updated_at: '2026-12-20T06:00:00Z', data: { fields: { 'qf-date': '2025-12-25', 'qf-valid-until': '2026-01-31', 'qf-tags-data': '["旧フォーマット取込"]' }, rows: [] } },
      { id: 'q3', name: 'ほかの会社の見積', customer: 'ほかの会社', pol: 'TOKYO', pod: 'BUSAN', status: '提示済み', created_at: '2024-01-01T01:00:00Z', updated_at: '2024-01-01T01:00:00Z', data: { fields: {}, rows: [] } },
    ],
    // すでに入っている 1 件（同じ job# を CSV で上書きする）
    shipment_history: [{ id: 'h0', job_no: 'EXP2502001', dir: 'export', customer: 'テスト化学株式会社', staff: '前の担当', pol: 'YOKOHAMA,JAPAN', pod: 'WUHAN, CHINA', etd: '2025-02-14', containers: [], goods: ['フェルト'], batch_id: 'old' }],
    shipment_import_batches: [],
  };

  async function open(opts = {}) {
    const ctx = await b.newContext({ viewport: { width: W, height: +(process.env.H || 900) }, locale: 'ja-JP' });
    if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
    await ctx.addInitScript(({ seed, ME, opts }) => {
      try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {}
      const db = JSON.parse(JSON.stringify(seed));
      if (opts.noShip) { delete db.shipment_history; delete db.shipment_import_batches; }
      if (opts.ship) db.shipment_history = opts.ship;
      if (opts.jobs) db.ops_jobs = opts.jobs;
      window.__db = db;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null, opts: null, one: false, range: null };
        const api = {
          select(cols) { if (opts.noQCol && /quote_id/.test(cols || '')) st.colErr = true; if (opts.noXCol && /,eta,/.test(cols || '')) st.xErr = true; return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, or() { return api; },
          neq(k, v) { st.filters.push(r => r[k] !== v); return api; },
          is() { return api; }, ilike() { return api; }, gte() { return api; }, lte() { return api; },
          range(a, z) { st.range = [a, z]; return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; },
          in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          upsert(o, op) { st.op = 'upsert'; st.payload = o; st.opts = op; return api; },
          insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; },
          delete() { st.op = 'delete'; return api; },
          single() { st.one = true; return api; }, maybeSingle() { st.one = true; return api; },
          then(res, rej) {
            if (st.xErr || (opts.noXCol && (st.op === 'upsert' || st.op === 'insert') && [].concat(st.payload).some(o => o && 'eta' in o))) return Promise.resolve({ data: null, error: { code: '42703', message: 'column shipment_history.eta does not exist' } }).then(res, rej);
            if (st.colErr || (opts.noQCol && st.op === 'update' && st.payload && 'quote_id' in st.payload)) return Promise.resolve({ data: null, error: { code: '42703', message: 'column shipment_history.quote_id does not exist' } }).then(res, rej);
            if (/^shipment_/.test(t) && !db[t]) return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation "public.' + t + '" does not exist' } }).then(res, rej);
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'upsert' || st.op === 'insert') {
              [].concat(st.payload).forEach(o => {
                const keys = ((st.opts && st.opts.onConflict) || '').split(',').filter(Boolean);
                const i = keys.length ? rows.findIndex(r => keys.every(k => r[k] === o[k])) : -1;
                const v = JSON.parse(JSON.stringify(o));
                // 本物の保存先（jsonb）と同じく、コンテナの中の項目を「短い名前→あいうえお順」（n, size, type）に並べ替えて持つ
                if (Array.isArray(v.containers)) v.containers = v.containers.map(c => Object.keys(c).sort((a, z) => a.length - z.length || (a < z ? -1 : 1)).reduce((x, k) => { x[k] = c[k]; return x; }, {}));
                if (t === 'shipment_import_batches') v.created_at = new Date(Date.now() + rows.length).toISOString();
                if (i >= 0) Object.assign(rows[i], v); else rows.push(Object.assign({ id: 'id' + Math.random().toString(36).slice(2) }, v));
              });
            } else if (st.op === 'delete') {
              db[t] = rows.filter(r => !st.filters.every(f => f(r)));
            } else if (st.op === 'update') {
              rows.filter(r => st.filters.every(f => f(r))).forEach(r => Object.assign(r, st.payload));
            } else {
              data = JSON.parse(JSON.stringify(rows.filter(r => st.filters.every(f => f(r)))));
              if (st.range) data = data.slice(st.range[0], st.range[1] + 1);
              if (st.one) data = data[0] || null;
            }
            return Promise.resolve({ data, error: null }).then(res, rej);
          },
        };
        return api;
      };
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, presenceState() { return {}; }, unsubscribe() { return Promise.resolve(); }, send() { return Promise.resolve(); } };
      const user = { email: ME, user_metadata: { full_name: 'S' } };
      const client = {
        from: qb, rpc: name => Promise.resolve({ data: name === 'get_my_role' ? 'admin' : null, error: null }), channel: () => ch, removeChannel() {}, storage: { from: () => ({}) },
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signOut: () => Promise.resolve({}), signInWithOAuth: () => Promise.resolve({}) },
      };
      window.supabase = { createClient: () => client };
    }, { seed, ME, opts });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('dialog', d => d.accept());
    p.setDefaultTimeout(10000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1200);
    await p.evaluate(async () => { if (window.lazyLoad) await window.lazyLoad('sales'); if (window.statsLoadMasterCache) await window.statsLoadMasterCache(); if (window.mdLoadCloud) await window.mdLoadCloud(); if (window.synLoadCloud) await window.synLoadCloud(); if (window.nameCacheClear) nameCacheClear(); });
    await p.evaluate(() => { switchCategory('master', document.querySelector('[onclick*="switchCategory(\'master"]')); }); await p.waitForTimeout(800);
    await p.evaluate(() => { window.__toasts = []; const t0 = window.quoteShowToast; window.quoteShowToast = function (m) { window.__toasts.push(String(m)); return t0 && t0.apply(this, arguments); }; });
    return { ctx, p, errs };
  }
  const showPane = async p => {
    if (PHONE) await p.evaluate(() => { const b = document.querySelector('#mmHome [data-go="ship"]'); if (b) b.click(); else masterSetPane('ship'); });
    else await p.evaluate(() => masterSetPane('ship'));
    await p.waitForTimeout(600);
  };
  const putCsv = async (p, name) => { await p.setInputFiles('#statsPane-ship .shp-file', { name: name || '基幹_輸出.csv', mimeType: 'text/csv', buffer: CSV_SJIS }); await p.waitForTimeout(500); };
  const tiles = p => p.evaluate(() => [...document.querySelectorAll('#statsPane-ship .shp-tile')].map(t => t.querySelector('b').textContent + t.querySelector('span').textContent));
  const L = '[過去の出荷] ';

  {
    const { ctx, p, errs } = await open();
    // 読む部品
    const parsed = await p.evaluate(() => {
      const t = shpParseCsv('a,b\r\n"x,1","y""z"\r\n\r\n1,2');
      const h = ['job#', 'お客', '船会社', '積地', '荷おろし地', '出港日', 'コンテナサイズ', 'タイプ', '本数', 'コンテナサイズ', 'タイプ', '本数', '品物１', '品物２', 'GW', 'M3'];
      const m = shpAutoMap(h);
      return { t, m: m.map, ctn: m.ctn };
    });
    ok(L + 'CSV を読む（「"」で囲んだカンマ・"" ・空の行）', JSON.stringify(parsed.t) === JSON.stringify([['a', 'b'], ['x,1', 'y"z'], ['1', '2']]), parsed.t);
    ok(L + '見出しで列を当てはめる（job#・お客・船会社・積地・荷おろし地・出港日・品物１/２・GW・M3）', parsed.m.job_no === 0 && parsed.m.customer === 1 && parsed.m.carrier === 2 && parsed.m.pol === 3 && parsed.m.pod === 4 && parsed.m.etd === 5 && parsed.m.goods1 === 12 && parsed.m.goods2 === 13 && parsed.m.gw === 14 && parsed.m.m3 === 15, parsed.m);
    ok(L + 'コンテナの組（サイズ・タイプ・本数）を 2 組見つける', JSON.stringify(parsed.ctn) === JSON.stringify([{ size: 6, type: 7, n: 8 }, { size: 9, type: 10, n: 11 }]), parsed.ctn);
    await showPane(p);
    ok(L + 'マスター管理にタブ「📥 過去の出荷記録」', PHONE ? await p.evaluate(() => !!document.querySelector('#statsPane-ship.is-active')) : await p.evaluate(() => /過去の出荷記録/.test(document.getElementById('masterTabBtn-ship').textContent) && document.getElementById('statsPane-ship').classList.contains('is-active')));
    ok(L + '見出し・［＋ CSV を取り込む］・落とす場所・すでにある 1 件の一覧', await p.evaluate(() => { const s = document.getElementById('statsPane-ship'); return /過去の出荷記録/.test(s.querySelector('h3').textContent) && !!s.querySelector('[data-shp="pick"].ui-btn') && !!s.querySelector('.shp-drop') && s.querySelectorAll('.shp-t tbody tr').length === 1; }));
    await putCsv(p);
    ok(L + 'Shift_JIS と見分けて読む・3 行＋合計の行', await p.evaluate(() => /Shift_JIS/.test(document.querySelector('.shp-imp-meta').textContent) && /4 行/.test(document.querySelector('.shp-imp-meta').textContent)), await p.evaluate(() => document.querySelector('.shp-imp-meta') && document.querySelector('.shp-imp-meta').textContent));
    ok(L + '件数：新しく 2・上書き 1・変わらない 0・飛ばす 1（合計の「Z」行）', JSON.stringify(await tiles(p)) === JSON.stringify(['2新しく入る', '1上書きする', '0変わらない', '1飛ばす行']), await tiles(p));
    ok(L + '気になる行：出港日が job# の年月と離れている・重さ容積が 0', await p.evaluate(() => { const t = document.querySelector('.shp-sec.is-warn').textContent; return /EXP2611003/.test(t) && /job# の年月（2026 年 11 月）/.test(t) && /重さ・容積が 0/.test(t); }));
    ok(L + 'マスターに無い名前：代理店 ABC LOGISTICS CO.（別名で書いたお客様・登録済みの船会社は出ない）', await p.evaluate(() => { const t = document.querySelector('.shp-sec.is-names').textContent; return /ABC LOGISTICS CO\./.test(t) && !/テスト化学/.test(t) && !/WAN HAI/.test(t) && !/>SITC</.test(document.querySelector('.shp-sec.is-names').innerHTML); }), await p.evaluate(() => (document.querySelector('.shp-sec.is-names') || {}).textContent));
    ok(L + '入る形：船会社「SITC（テスト海運）」を船会社と代理店に分ける・コンテナ 40\'HC×2・20\'GP×1', await p.evaluate(() => { const r = document.querySelector('.shp-prev tbody tr').textContent; return /SITC（テスト海運）/.test(r) && /40'HC×2・20'GP×1/.test(r); }));
    ok(L + '［取り込む（3 件）］', await p.evaluate(() => /取り込む（3 件）/.test(document.querySelector('[data-shp="go"]').textContent) && !document.querySelector('[data-shp="go"]').disabled));
    if (process.env.OUT) { await p.evaluate(() => document.querySelector('.shp-imp').scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -70)); await p.waitForTimeout(200); await p.screenshot({ path: path.join(process.env.OUT, 'ship-check' + (PHONE ? '-phone' : '') + '.png') }); }
    // 輸出入を変えると数え直す
    await p.click('[data-shp="dir"][data-v="import"]'); await p.waitForTimeout(200);
    ok(L + '［すべて輸入］にすると入る形の輸出入が「輸入」', await p.evaluate(() => /輸入/.test(document.querySelector('.shp-prev tbody tr').children[1].textContent)));
    await p.click('[data-shp="dir"][data-v="auto"]'); await p.waitForTimeout(200);
    // 取り込む
    await p.click('[data-shp="go"]'); await p.waitForTimeout(800);
    const db = await p.evaluate(() => window.__db);
    const h = db.shipment_history, e1 = h.find(r => r.job_no === 'EXP2502001'), e2 = h.find(r => r.job_no === 'EXP2505002'), e3 = h.find(r => r.job_no === 'EXP2611003');
    ok(L + '3 件になる（合計の行は入らない）', h.length === 3 && !h.some(r => r.job_no === 'Z'), h.map(r => r.job_no));
    ok(L + '上書き：担当が CSV の値・輸出', e1 && e1.staff === '山田' && e1.dir === 'export', e1);
    ok(L + '1 件目の中身：船会社 SITC／代理店 テスト海運・出港日・数字のカンマ・本数 3・5 TEU・品名', e1 && e1.carrier === 'SITC' && e1.carrier_agent === 'テスト海運' && e1.etd === '2025-02-14' && e1.gw === 11350 && e1.m3 === 24.068 && e1.ctn_count === 3 && e1.teu === 5 && JSON.stringify(e1.goods) === '["フェルト"]' && e1.agent === 'ABC LOGISTICS CO.' && e1.pol === 'YOKOHAMA,JAPAN', e1);
    ok(L + '2 件目：NIL は空・2025/5/8 の日付・危険品・品名 2 つ', e2 && e2.agent == null && e2.etd === '2025-05-08' && e2.cargo_kind === 'dg' && JSON.stringify(e2.goods) === '["ロール","ベルト"]', e2);
    ok(L + '3 件目：重さ・容積が 0 なら空（不明）', e3 && e3.gw == null && e3.m3 == null && e3.cw == null, e3);
    ok(L + '元の行を控える（見出し → 値）', e1 && e1.raw && e1.raw['job#'] === 'EXP2502001' && e1.raw['本数#2'] === '1', e1 && e1.raw);
    ok(L + '取り込んだ回を記録（新しく 2・上書き 1・上書き前の中身）', db.shipment_import_batches.length === 1 && db.shipment_import_batches[0].n_new === 2 && db.shipment_import_batches[0].n_upd === 1 && db.shipment_import_batches[0].prev[0].staff === '前の担当', db.shipment_import_batches);
    ok(L + '一覧に 3 件・コンテナの合計', await p.evaluate(() => document.querySelectorAll('#statsPane-ship .shp-t tbody tr').length === 3 && /5 本（8 TEU）/.test(document.querySelector('.shp-count').textContent)), await p.evaluate(() => document.querySelector('.shp-count').textContent));
    ok(L + 'お知らせ', await p.evaluate(() => window.__toasts.some(t => /3 件取り込みました/.test(t))), await p.evaluate(() => window.__toasts));
    const links = await p.evaluate(() => [...document.querySelectorAll('#statsPane-ship .shp-t .shp-mlink')].map(a => a.dataset.mf + ':' + a.dataset.mv + ':' + a.textContent));
    ok(L + 'マスターにある名前はリンク（お客様・船会社。別名「テスト化学(株)」は正式名で開く）・無い名前（ABC LOGISTICS CO.）はリンクにしない',
      links.includes('customer:テスト化学株式会社:テスト化学株式会社') && links.includes('sv:SITC:SITC') && links.includes('sv:WAN HAI LINES:WAN HAI LINES') && !links.some(l => /ABC LOGISTICS/.test(l)), links);
    await p.evaluate(() => [...document.querySelectorAll('#statsPane-ship .shp-t .shp-mlink')].find(a => a.dataset.mv === 'SITC').click()); await p.waitForTimeout(500);
    ok(L + 'リンクを押すとマスターの詳細（サブコン SITC）が開く', await p.evaluate(() => { const m = document.getElementById('mdDetailModal'); return !!m && /SITC/.test(m.querySelector('h3').textContent); }), await p.evaluate(() => { const m = document.getElementById('mdDetailModal'); return m && m.querySelector('h3').textContent; }));
    await p.evaluate(() => statsCloseMasterDetail()); await p.waitForTimeout(200);
    // 💼 見積とつなぐ
    const qcell = job => p.evaluate(j => { const tr = document.querySelector('#statsPane-ship .shp-t tr[data-job="' + j + '"]'); return tr ? tr.querySelector('.shp-qc').textContent : null; }, job);
    ok(L + '見積：基幹 REF#「EXP2502001-00」の見積と job# EXP2502001 が自動でつながる', /横浜→武漢 フェルト/.test(await qcell('EXP2502001')) && /REF# で自動/.test(await qcell('EXP2502001')), await qcell('EXP2502001'));
    ok(L + '見積：REF# の無い行は［＋ 見積につなぐ］', /見積につなぐ/.test(await qcell('EXP2505002')), await qcell('EXP2505002'));
    // 💡 見積日と出港日からの候補
    const props = await p.evaluate(() => shpProposals());
    ok(L + '候補：EXP2505002 ↔ q2（見積日から 18 日）・EXP2611003 ↔ 旧フォーマットの q4（見積日 12/25→出港 1/17・有効期限の中・取り込んだ日ではなく見積日で比べる）・自動でつながった行は出さない',
      props.length === 2 && props.some(x => x.job === 'EXP2505002' && x.quote === 'q2' && x.days === 18) && props.some(x => x.job === 'EXP2611003' && x.quote === 'q4' && x.inValid && x.old && x.days === 23) && !props.some(x => x.job === 'EXP2502001'), props);
    ok(L + '一覧の上に「💡 見積とのつながりの候補 2 件」・旧フォーマットの札・［すべてつなぐ］', await p.evaluate(() => { const d = document.querySelector('#statsPane-ship .shp-sugg'); return !!d && /候補 2 件/.test(d.querySelector('summary').textContent) && /旧フォーマット/.test(d.textContent) && /有効期限の中/.test(d.textContent) && !!d.querySelector('[data-shp="sall"]'); }));
    if (process.env.OUT) { await p.evaluate(() => document.querySelector('#statsPane-ship .shp-sugg').scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -70)); await p.waitForTimeout(200); await p.screenshot({ path: path.join(process.env.OUT, 'ship-sugg' + (PHONE ? '-phone' : '') + '.png') }); }
    await p.click('#statsPane-ship .shp-sugg [data-shp="sno"][data-job="EXP2505002"]'); await p.waitForTimeout(200);
    ok(L + '［ちがう］でその候補を出さない（この端末で覚える）', await p.evaluate(() => shpProposals().length === 1 && /shpQSuggNo_v1/.test(Object.keys(localStorage).join()) && document.querySelectorAll('#statsPane-ship .shp-sugg-l > li').length === 1));
    await p.click('#statsPane-ship .shp-sugg [data-shp="sgo"]'); await p.waitForTimeout(500);
    ok(L + '［つなぐ］で保存（EXP2611003 → q4）・候補が消える・行に見積のリンク', await p.evaluate(() => window.__db.shipment_history.find(r => r.job_no === 'EXP2611003').quote_id === 'q4' && !document.querySelector('#statsPane-ship .shp-sugg')) && /2512001-00/.test(await qcell('EXP2611003')), await qcell('EXP2611003'));
    await p.click('#statsPane-ship tr[data-job="EXP2505002"] [data-shp="qpick"]'); await p.waitForTimeout(300);
    const cands = await p.evaluate(() => [...document.querySelectorAll('#shpQPick .shp-qp-item')].map(b => b.querySelector('b').textContent + '｜' + (b.querySelector('small') || {}).textContent));
    ok(L + '候補：同じお客様・荷おろし地・出港の前 2 か月以内の「横浜→黄埔 ロール」がいちばん上・ほかの会社の見積は出ない', cands.length >= 1 && /横浜→黄埔 ロール/.test(cands[0]) && /同じお客様/.test(cands[0]) && /荷おろし地/.test(cands[0]) && /前 2 か月/.test(cands[0]) && !cands.some(c => /ほかの会社/.test(c)), cands);
    await p.fill('#shpQPick .shp-qp-q', 'ほかの'); await p.waitForTimeout(200);
    ok(L + '探す欄に入れると、すべての見積から探す', await p.evaluate(() => [...document.querySelectorAll('#shpQPick .shp-qp-item b')].map(b => b.textContent).join() === 'ほかの会社の見積'));
    await p.fill('#shpQPick .shp-qp-q', ''); await p.waitForTimeout(200);
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'ship-qpick' + (PHONE ? '-phone' : '') + '.png') });
    await p.click('#shpQPick .shp-qp-item[data-id="q2"]'); await p.waitForTimeout(500);
    const linked = await p.evaluate(() => window.__db.shipment_history.find(r => r.job_no === 'EXP2505002'));
    ok(L + '選ぶと保存（quote_id＝q2）・窓が閉じる・行に見積のリンクと［外す］', linked.quote_id === 'q2' && await p.evaluate(() => !document.getElementById('shpQPick')) && /横浜→黄埔 ロール/.test(await qcell('EXP2505002')) && /外す/.test(await qcell('EXP2505002')), [linked.quote_id, await qcell('EXP2505002')]);
    const badges = await p.evaluate(() => { const qs = cloudGetAllRows(); return ['q1', 'q2', 'q3'].map(id => shpQuoteBadgeHtml(qs.find(q => q.id === id))); });
    ok(L + '見積の札「🚢 出荷記録あり」：q1（自動）・q2（手）に出る・q3 には出ない', /出荷記録あり/.test(badges[0]) && /出荷記録あり/.test(badges[1]) && !badges[2], badges);
    await p.evaluate(() => { if (window.cloudRerenderDash) cloudRerenderDash(); }); await p.waitForTimeout(400);
    ok(L + '見積ダッシュボードのカードにも札が出る', await p.evaluate(() => document.querySelectorAll('.shp-qbadge').length >= 2), await p.evaluate(() => document.querySelectorAll('.shp-qbadge').length));
    if (process.env.OUT) { await p.evaluate(() => document.querySelector('#statsPane-ship .shp-list').scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -70)); await p.waitForTimeout(200); await p.screenshot({ path: path.join(process.env.OUT, 'ship-qlink' + (PHONE ? '-phone' : '') + '.png') }); }
    await p.click('#statsPane-ship tr[data-job="EXP2505002"] [data-shp="qoff"]'); await p.waitForTimeout(300);
    await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /外す/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(500);
    ok(L + '［外す］で quote_id が空・また［＋ 見積につなぐ］', await p.evaluate(() => window.__db.shipment_history.find(r => r.job_no === 'EXP2505002').quote_id == null) && /見積につなぐ/.test(await qcell('EXP2505002')));
    // 絞り込み
    await p.fill('#statsPane-ship .shp-q', 'WUHAN'); await p.waitForTimeout(400);
    ok(L + '探す：WUHAN で 1 件（入力欄は焦点のまま）', await p.evaluate(() => document.querySelectorAll('#statsPane-ship .shp-t tbody tr').length === 1 && document.activeElement && document.activeElement.classList.contains('shp-q')));
    await p.fill('#statsPane-ship .shp-q', ''); await p.waitForTimeout(400);
    await p.selectOption('#statsPane-ship .shp-f[data-f="year"]', '2026'); await p.waitForTimeout(200);
    ok(L + '年：2026 で 1 件', await p.evaluate(() => document.querySelectorAll('#statsPane-ship .shp-t tbody tr').length === 1));
    await p.selectOption('#statsPane-ship .shp-f[data-f="year"]', ''); await p.waitForTimeout(200);
    if (process.env.OUT) { await p.evaluate(() => document.querySelector('#statsPane-ship .shp-list').scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -70)); await p.waitForTimeout(200); await p.screenshot({ path: path.join(process.env.OUT, 'ship-list' + (PHONE ? '-phone' : '') + '.png') }); }
    // もう一度同じ CSV
    await putCsv(p);
    ok(L + 'もう一度入れると：新しく 0・上書き 0・変わらない 3・［取り込む］は押せない', JSON.stringify(await tiles(p)) === JSON.stringify(['0新しく入る', '0上書きする', '3変わらない', '1飛ばす行']) && await p.evaluate(() => document.querySelector('[data-shp="go"]').disabled), await tiles(p));
    ok(L + '前回の当てはめを覚えている', await p.evaluate(() => /前回の当てはめ/.test(document.querySelector('.shp-imp-meta').textContent)));
    // 列の当てはめを手で変える
    await p.evaluate(() => { document.querySelector('.shp-map-box').open = true; });
    await p.selectOption('.shp-map[data-key="staff"]', '-1'); await p.waitForTimeout(300);
    ok(L + '列の当てはめで「業務担当」を使わない → 上書き 3（担当が空になるため）', JSON.stringify(await tiles(p)) === JSON.stringify(['0新しく入る', '3上書きする', '0変わらない', '1飛ばす行']), await tiles(p));
    await p.click('[data-shp="cancel"]'); await p.waitForTimeout(200);
    ok(L + '［やめる］で確かめの箱が消える', await p.evaluate(() => !document.querySelector('.shp-imp') && !!document.querySelector('.shp-drop')));
    // 取り消す
    await p.evaluate(() => { const d = document.querySelector('.shp-batches'); if (d) d.open = true; });
    ok(L + '取り込んだ回 1・［この回を取り消す］', await p.evaluate(() => /取り込んだ回 1/.test(document.querySelector('.shp-batches summary').textContent) && !!document.querySelector('[data-shp="undo"]')));
    await p.click('[data-shp="undo"]'); await p.waitForTimeout(400);
    await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /取り消す/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(800);
    const db2 = await p.evaluate(() => window.__db);
    ok(L + '取り消すと：新しく入った 2 件が消え、上書きした 1 件が前の担当に戻る', db2.shipment_history.length === 1 && db2.shipment_history[0].staff === '前の担当' && !!db2.shipment_import_batches[0].undone_at, db2.shipment_history);
    // もう一度取り込んで、マスターの詳細を見る
    await putCsv(p); await p.click('[data-shp="go"]'); await p.waitForTimeout(800);
    await p.evaluate(() => { if (window.statsMasterSetFilter) statsMasterSetFilter('customer'); statsToggleMasterDetail('customer', 'テスト化学株式会社'); }); await p.waitForTimeout(500);
    await p.evaluate(() => { const t = document.querySelector('#mdDetailModal .mt-tab[data-mt="jobs"]'); t && t.click(); }); await p.waitForTimeout(800);
    ok(L + 'お客様の「📂 案件」に「🚢 過去の出荷」3 件（別名「テスト化学(株)」の分も）', await p.evaluate(() => { const s = document.querySelector('#mdDetailModal .shp-mlk'); return !!s && !s.hidden && document.querySelectorAll('#mdDetailModal .shp-mi').length === 3 && /出荷3件/.test(s.querySelector('.mlk-tile').textContent.replace(/\s/g, '')); }), await p.evaluate(() => { const s = document.querySelector('#mdDetailModal .shp-mlk'); return s && s.outerHTML.slice(0, 300); }));
    ok(L + 'まとめ：コンテナ 5 本（8 TEU）・よく出るルート・品名', await p.evaluate(() => { const s = document.querySelector('#mdDetailModal .shp-mlk').textContent; return /5本（8 TEU）/.test(s.replace(/\s(?=本)/g, '')) && /YOKOHAMA,JAPAN → HUANGPU, CHINA/.test(s) && /フェルト/.test(s); }), await p.evaluate(() => document.querySelector('#mdDetailModal .shp-mlk').textContent));
    if (process.env.OUT) { await p.evaluate(() => document.querySelector('#mdDetailModal .shp-mlk').scrollIntoView({ block: 'start' })); await p.waitForTimeout(200); await p.screenshot({ path: path.join(process.env.OUT, 'ship-master' + (PHONE ? '-phone' : '') + '.png') }); }
    await p.evaluate(() => { const c = document.querySelector('#mdDetailModal [data-mt-close], #mdDetailModal .mt-close'); if (c) c.click(); else if (window.statsCloseMasterDetail) statsCloseMasterDetail(); }); await p.waitForTimeout(300);
    await p.evaluate(() => statsToggleMasterDetail('sv', 'SITC')); await p.waitForTimeout(500);
    await p.evaluate(() => { const t = document.querySelector('#mdDetailModal .mt-tab[data-mt="jobs"]'); t && t.click(); }); await p.waitForTimeout(800);
    ok(L + 'サブコン SITC：1 件・立場「船会社」', await p.evaluate(() => document.querySelectorAll('#mdDetailModal .shp-mi').length === 1 && /船会社/.test(document.querySelector('#mdDetailModal .shp-mi .shp-mroles').textContent)), await p.evaluate(() => { const s = document.querySelector('#mdDetailModal .shp-mlk'); return s && [s.hidden, s.textContent.slice(0, 200)]; }));
    ok(L + 'ページのエラーなし', !errs.length, errs);
    await ctx.close();
  }
  {
    const { ctx, p, errs } = await open({ noQCol: true });
    await showPane(p);
    ok(L + '（つなぐ欄がまだ無い本番）一覧は出る・自動のつなぎは出る・［＋ 見積につなぐ］は出さない', await p.evaluate(() => document.querySelectorAll('#statsPane-ship .shp-t tbody tr').length === 1 && !document.querySelector('[data-shp="qpick"]')));
    ok(L + '（つなぐ欄なし）ページのエラーなし', !errs.length, errs);
    await ctx.close();
  }
  {
    const { ctx, p, errs } = await open({ noShip: true });
    await showPane(p);
    ok(L + '表がまだ無いときは SQL の案内', await p.evaluate(() => /shipment-history\.sql/.test(document.getElementById('statsPane-ship').textContent)));
    ok(L + '（表なし）ページのエラーなし', !errs.length, errs);
    await ctx.close();
  }

  {
    // お客様カード・営業資料（2026-12）：過去の出荷記録を数える
    const ago = d => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
    const mk = (i, d, pod, cust) => ({ id: 's' + i, job_no: 'EXP' + i, dir: 'export', customer: cust || 'テスト化学株式会社', pol: 'YOKOHAMA', pod, carrier: 'SITC', agent: 'ABC LOGISTICS CO.', etd: ago(d), containers: [{ size: '40', type: 'HC', n: 1 }], ctn_count: 1, teu: 2, goods: ['フェルト'] });
    const ship = [mk(1, 400, 'SHANGHAI'), mk(2, 450, 'SHANGHAI'), mk(3, 500, 'SHANGHAI'),
      mk(4, 190, 'HUANGPU'), mk(5, 220, 'HUANGPU'), mk(6, 250, 'HUANGPU', 'テスト化学(株)'), mk(7, 280, 'HUANGPU'), mk(8, 310, 'HUANGPU'), mk(9, 340, 'HUANGPU'), mk(10, 150, 'HUANGPU'),
      mk(11, 30, 'BUSAN', 'ほかの会社')];
    const day = d => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
    const step = (l, o) => Object.assign({ id: 'x' + Math.random().toString(36).slice(2), l, d: false, at: '', by: '', due: '' }, o || {});
    const jobs = [
      { id: 'j1', kind: 'spot', title: '横浜→黄埔 フェルト', customer: 'テスト化学株式会社', status: 'active', preset_id: null, data: { st: { s: [
        step('ブッキング', { d: true, at: day(-10) + 'T09:00:00Z', due: day(-12) }),
        step('書類の差し替え', { k: 'irr', ir: 'インボイスの品名ちがいで再発行', ia: day(-3) + 'T09:00:00Z' }),
        step('S/I を送る', { due: day(-2) }),
      ] } } },
      { id: 'j2', kind: 'spot', title: '横浜→上海 ロール', customer: 'テスト化学(株)', status: 'done', preset_id: null, data: { st: { s: [
        step('通関', { d: true, at: day(-40) + 'T09:00:00Z', due: day(-41) }),
        step('検査で搬出が遅れた', { k: 'irr', d: true, ia: day(-45) + 'T09:00:00Z' }),
      ] } } },
      { id: 'j3', kind: 'spot', title: 'ほかの会社の進行', customer: 'ほかの会社', status: 'active', preset_id: null, data: { st: { s: [step('S/I', { due: day(-5) })] } } },
    ];
    const { ctx, p, errs } = await open({ ship, jobs });
    const C = '[お客様カード] ';
    await p.evaluate(() => customerCardOpen('テスト化学株式会社')); await p.waitForTimeout(1200);
    const st = await p.evaluate(() => shpCustomerStats('テスト化学株式会社'));
    ok(C + '数える：10 件（別名の分も・ほかの会社は数えない）・10 本・20 TEU', st && st.n === 10 && st.ctn === 10 && st.teu === 20, st && [st.n, st.ctn, st.teu]);
    ok(C + '直近 6 か月 1 件・その前 6 件／直近 12 か月 7 件・その前 3 件', st && st.last6 === 1 && st.prev6 === 6 && st.last12 === 7 && st.prev12 === 3, st && [st.last6, st.prev6, st.last12, st.prev12]);
    ok(C + '出荷の間隔（中央値）30 日・最後の出荷 150 日前', st && st.medGap === 30 && st.sinceLast === 150, st && [st.medGap, st.sinceLast]);
    ok(C + '減っているルート：YOKOHAMA → SHANGHAI（3 → 0）', st && st.routesDown.length === 1 && st.routesDown[0].label === 'YOKOHAMA → SHANGHAI' && st.routesDown[0].prev === 3 && st.routesDown[0].now === 0, st && st.routesDown);
    ok(C + 'カードに「🚢 出荷の実績（基幹システム）」の欄・12 本の棒', await p.evaluate(() => { const s = document.querySelector('#ccdBody .ccd-shp'); return !!s && /出荷10 件/.test(s.textContent.replace(/\s(?=10)/, '')) && s.querySelectorAll('.ccd-bar').length === 12 && /YOKOHAMA → HUANGPU/.test(s.textContent) && /SITC/.test(s.textContent) && /フェルト/.test(s.textContent); }), await p.evaluate(() => { const s = document.querySelector('#ccdBody .ccd-shp'); return s && s.textContent.slice(0, 200); }));
    ok(C + '船会社 SITC はマスターの詳細へのリンク', await p.evaluate(() => !!document.querySelector('#ccdBody .ccd-shp .shp-mlink[data-mv="SITC"]')));
    const fs = await p.evaluate(() => [...document.querySelectorAll('#ccdBody .ccd-find li b')].map(b => b.textContent));
    ok(C + '気づき：出荷が減っている・しばらく出荷がない・減っているルート（見積が 3 件あるので「出荷のわりに見積が少ない」は出さない）', ['出荷が減っている', 'しばらく出荷がない', '減っているルート'].every(t => fs.some(f => f.includes(t))) && !fs.some(f => f.includes('出荷のわりに見積が少ない')), fs);
    if (process.env.OUT) { await p.evaluate(() => document.querySelector('#ccdBody .ccd-find').scrollIntoView({ block: 'start' })); await p.waitForTimeout(200); await p.screenshot({ path: path.join(process.env.OUT, 'card-find' + (PHONE ? '-phone' : '') + '.png') }); await p.evaluate(() => document.querySelector('#ccdBody .ccd-shp').scrollIntoView({ block: 'start' })); await p.waitForTimeout(200); await p.screenshot({ path: path.join(process.env.OUT, 'card-ship' + (PHONE ? '-phone' : '') + '.png') }); }
    const os = await p.evaluate(() => typeof opsCustomerSummary === 'function' ? opsCustomerSummary('テスト化学株式会社') : null);
    ok(C + '進行：3 件（受注の見積 1・見積なしの進行 2（別名の分も）・ほかの会社は数えない）・進行中 2・済み 1', os && os.cases === 3 && os.active === 2 && os.done === 1 && os.noQuote === 2, os && [os.cases, os.active, os.done, os.noQuote]);
    ok(C + '期限切れの作業 1 件・イレギュラー 2 件（未完了 1）・期限より遅れて済んだ作業 2 件中 2 件', os && os.overdue === 1 && os.irr.length === 2 && os.irrOpen === 1 && os.doneDue === 2 && os.late === 2, os && [os.overdue, os.irr.length, os.irrOpen, os.doneDue, os.late]);
    ok(C + 'カードに「🗂 進行管理（作業カード）」・イレギュラーの中身・進行中の案件', await p.evaluate(() => { const s = document.querySelector('#ccdBody .ccd-ops'); return !!s && /書類の差し替え/.test(s.textContent) && /インボイスの品名ちがいで再発行/.test(s.textContent) && /検査で搬出が遅れた/.test(s.textContent) && s.querySelectorAll('[data-ccd="ops"]').length === 2; }), await p.evaluate(() => { const s = document.querySelector('#ccdBody .ccd-ops'); return s ? s.textContent.slice(0, 300) : document.getElementById('ccdBody').textContent.slice(0, 300); }));
    const fs2 = await p.evaluate(() => [...document.querySelectorAll('#ccdBody .ccd-find li b')].map(b => b.textContent));
    ok(C + '気づき：期限切れの作業・済んでいないイレギュラー・カルテに残っていない', ['期限切れの作業 1 件', '済んでいないイレギュラー 1 件', 'イレギュラーがカルテに残っていません'].every(t => fs2.some(f => f.includes(t))), fs2);
    if (process.env.OUT) { await p.evaluate(() => document.querySelector('#ccdBody .ccd-ops').scrollIntoView({ block: 'start' })); await p.waitForTimeout(200); await p.screenshot({ path: path.join(process.env.OUT, 'card-ops' + (PHONE ? '-phone' : '') + '.png') }); }
    await p.click('#ccdBody [data-ccd="ops"]'); await p.waitForTimeout(1000);
    ok(C + '進行中の案件を押すと、カードを閉じて進行管理でその案件を開く', await p.evaluate(() => document.getElementById('ccdModal').hidden && typeof opsTargetIsOpen === 'function' && opsTargetIsOpen('j:j1')), await p.evaluate(() => [document.getElementById('ccdModal').hidden, typeof opsTargetIsOpen === 'function' && opsTargetIsOpen('j:j1')]));
    await p.evaluate(() => customerCardOpen('テスト化学株式会社')); await p.waitForTimeout(600);
    await p.evaluate(() => document.querySelector('#ccdBody .ccd-shp .shp-mlink[data-mv="SITC"]').click()); await p.waitForTimeout(500);
    ok(C + 'リンクを押すとカードを閉じてマスターの詳細（SITC）を開く', await p.evaluate(() => document.getElementById('ccdModal').hidden && !!document.getElementById('mdDetailModal') && /SITC/.test(document.querySelector('#mdDetailModal h3').textContent)));
    await p.evaluate(() => statsCloseMasterDetail());
    const cust = await p.evaluate(() => salesKitDocHtml('テスト化学株式会社', 'cust'));
    ok(C + '営業資料（お客様に渡す版）に「お運びした実績」10 件・10 本・20 TEU', /お運びした実績/.test(cust) && /<b>10 件<\/b>/.test(cust) && /コンテナ 10 本・20 TEU/.test(cust), cust.slice(0, 300));
    const int = await p.evaluate(() => salesKitDocHtml('テスト化学株式会社', 'int'));
    ok(C + '営業資料（社内版）に「出荷の実績（基幹システム）」・減っているルート', /出荷の実績（基幹システム）/.test(int) && /減っているルート/.test(int) && /YOKOHAMA → SHANGHAI/.test(int));
    const gaps = await p.evaluate(() => salesKitModel('テスト化学株式会社').gaps.map(g => g.t));
    ok(C + '足りないデータから「実際に運んだ量」が消える', !gaps.some(g => /運んだ量/.test(g)), gaps);
    const facts = await p.evaluate(() => salesKitFacts('テスト化学株式会社'));
    ok(C + 'AI に渡す材料に「実際にお運びした量」（社名は伏せる）', /実際にお運びした量/.test(facts) && !/テスト化学/.test(facts), facts);
    const none = await p.evaluate(() => { const g = salesKitModel('ほかの会社2'); return g ? g.gaps.map(x => x.t) : []; });
    ok(C + '記録の無いお客様は「出荷の記録がありません」と出す', none.some(g => /出荷の記録/.test(g)), none);
    ok(C + 'ページのエラーなし', !errs.length, errs);
    await ctx.close();
  }

  // 🚢 輸入の CSV（2026-12）：「客」「コンテナタイプ」の見出し・入港日（ETA）・本船名・HBL#・MBL#・搬入確認番号（FCL は頭の SCAC で船会社）
  const IMP_CSV = Buffer.from([
    'JOB#,搬入確認番号,コンサイニー,シッパー,客,POL,POD,コンテナサイズ,コンテナタイプ,本数,サービス区分,ETA,本船名,HBL#,MBL#,営業担当,Carrier名,POR,POD配送地,モード,貿易条件,GW,M3,CW,件数,,',
    'IMP2501007,DAW124124683,TEST IMPORTER CO,TEST SHIPPER SRL,テスト化学株式会社,"GENOVA, ITALY","TOKYO,JAPAN",,,0,CFS/CFS,20250125,MOL EXPLORER,411EXM1130-0009888,24309518,GSC,,GENOA CFS,"YOKOHAMA,JAPAN CFS",輸入SEA,FOB,20.5,1,0,1,60939,15824',
    'IMP2602001,ONEYGOAF12345678,TEST IMPORTER CO,TEST SHIPPER SRL,テスト化学株式会社,"GENOVA, ITALY","TOKYO,JAPAN",40,HC,1,CY/CY,20260310,ONE GEORGE WASHINGTON,JPYOK/000560,ONEYGOAF12345678,GSC,,,,輸入SEA,FOB,8000,30,0,1,,',
    'IMP2603002,22AA000123,TEST IMPORTER CO,TEST SHIPPER SRL,テスト化学株式会社,"BUSAN, KOREA","OSAKA,JAPAN",20,GP,2,CY/CY,20260402,TEST VOYAGER,JPOSA/000111,ABC123,GSC,,,,輸入SEA,CIF,9000,20,0,1,,',
  ].join('\r\n'), 'utf8');
  {
    const I = '[輸入] ';
    const { ctx, p, errs } = await open();
    await showPane(p);
    const conv = await p.evaluate(csv => { const t = shpParseCsv(csv); const m = shpAutoMap(t[0]); const c = shpConvert(t[0], t.slice(1), m, { dir: 'auto' }); return { map: m.map, ctn: m.ctn, items: c.items.map(x => ({ rec: x.rec, warn: x.warn })) }; }, IMP_CSV.toString('utf8'));
    const H = IMP_CSV.toString('utf8').split('\r\n')[0].split(',');
    ok(I + '見出し「客」をお客様・ETA・本船名・HBL#・MBL#・搬入確認番号・POD配送地（配送地）を当てはめる', H[conv.map.customer] === '客' && H[conv.map.eta] === 'ETA' && H[conv.map.vessel] === '本船名' && H[conv.map.hbl] === 'HBL#' && H[conv.map.mbl] === 'MBL#' && H[conv.map.entry_no] === '搬入確認番号' && H[conv.map.del] === 'POD配送地' && H[conv.map.pod] === 'POD', conv.map);
    ok(I + '「コンテナタイプ」の列もタイプとして組にする', conv.ctn.length === 1 && H[conv.ctn[0].type] === 'コンテナタイプ', conv.ctn);
    const [a, b2, c2] = conv.items.map(x => x.rec);
    ok(I + 'IMP で始まる job# は輸入・入港日・本船名・HBL#・MBL# が入る', a.dir === 'import' && a.eta === '2025-01-25' && a.etd == null && a.vessel === 'MOL EXPLORER' && a.hbl === '411EXM1130-0009888' && a.mbl === '24309518', a);
    ok(I + '混載（CFS）は搬入確認番号の頭（DAW）を船会社にしない', !a.carrier && !a.carrier_code, a);
    ok(I + 'FCL は頭の SCAC で船会社：ONEY→ONE・22AA（サブコンマスターの別名）→テスト海運', b2.carrier_code === 'ONEY' && b2.carrier === 'ONE' && c2.carrier_code === '22AA' && c2.carrier === 'テスト海運' && b2.teu === 2 && c2.containers[0].type === 'GP', [b2.carrier, b2.carrier_code, c2.carrier, c2.carrier_code]);
    ok(I + '入港日があれば「出港日がありません」と言わない', conv.items.every(x => !x.warn.some(w => /出港日がありません|出港日・入港日/.test(w))), conv.items.map(x => x.warn));
    await p.setInputFiles('#statsPane-ship .shp-file', { name: '基幹_輸入.csv', mimeType: 'text/csv', buffer: IMP_CSV }); await p.waitForTimeout(500);
    await p.click('#statsPane-ship [data-shp="go"]'); await p.waitForTimeout(900);
    const saved = await p.evaluate(() => window.__db.shipment_history.filter(r => /^IMP/.test(r.job_no)).map(r => ({ j: r.job_no, eta: r.eta, c: r.carrier, code: r.carrier_code, v: r.vessel, from: 'carrier_from_code' in r })));
    ok(I + '取り込むと 3 件・入港日・SCAC・本船が保存される（内部の印は保存しない）', saved.length === 3 && saved.some(r => r.j === 'IMP2602001' && r.eta === '2026-03-10' && r.c === 'ONE' && r.code === 'ONEY') && saved.every(r => !r.from), saved);
    const imRow = await p.evaluate(() => { const tr = document.querySelector('#statsPane-ship tr[data-job="IMP2602001"]'); return tr ? tr.textContent : ''; });
    ok(I + '一覧：日付は入港日（「入港」の札）・SCAC は名前とちがうときだけ・本船・HBL/MBL', /2026\/03\/10/.test(imRow) && /入港/.test(imRow) && /SCAC ONEY/.test(imRow) && /本船 ONE GEORGE WASHINGTON/.test(imRow) && /HBL JPYOK\/000560/.test(imRow), imRow);
    await p.fill('#statsPane-ship .shp-q', 'JPOSA/000111'); await p.waitForTimeout(400);
    ok(I + 'HBL# で探せる', await p.evaluate(() => [...document.querySelectorAll('#statsPane-ship .shp-t tbody tr')].map(t => t.dataset.job).join() === 'IMP2603002'));
    await p.fill('#statsPane-ship .shp-q', ''); await p.waitForTimeout(300);
    await p.selectOption('#statsPane-ship .shp-f[data-f="dir"]', 'import'); await p.waitForTimeout(200);
    ok(I + '輸入で絞ると 3 件・入港日の新しい順', await p.evaluate(() => [...document.querySelectorAll('#statsPane-ship .shp-t tbody tr')].map(t => t.dataset.job).join() === 'IMP2603002,IMP2602001,IMP2501007'), await p.evaluate(() => [...document.querySelectorAll('#statsPane-ship .shp-t tbody tr')].map(t => t.dataset.job).join()));
    ok(I + '年の選び方に入港日の年（2025）も入る', await p.evaluate(() => [...document.querySelectorAll('#statsPane-ship .shp-f[data-f="year"] option')].some(o => o.value === '2025')));
    if (process.env.OUT) { await p.evaluate(() => document.querySelector('#statsPane-ship .shp-list').scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -70)); await p.waitForTimeout(200); await p.screenshot({ path: path.join(process.env.OUT, 'ship-import' + (PHONE ? '-phone' : '') + '.png') }); }
    ok(I + 'ページのエラーなし', !errs.length, errs);
    await ctx.close();
  }
  {
    const I = '[輸入・SQL ⑶ の前] ';
    const { ctx, p, errs } = await open({ noXCol: true });
    await showPane(p);
    ok(I + '入港日などの列がまだ無くても一覧は出る', await p.evaluate(() => document.querySelectorAll('#statsPane-ship .shp-t tbody tr').length >= 1));
    await p.setInputFiles('#statsPane-ship .shp-file', { name: '基幹_輸入.csv', mimeType: 'text/csv', buffer: IMP_CSV }); await p.waitForTimeout(500);
    await p.click('#statsPane-ship [data-shp="go"]'); await p.waitForTimeout(900);
    const saved = await p.evaluate(() => window.__db.shipment_history.filter(r => /^IMP/.test(r.job_no)).map(r => Object.keys(r).filter(k => ['eta', 'vessel', 'hbl', 'mbl', 'entry_no', 'carrier_code'].includes(k)).length));
    ok(I + '取り込める（新しい列は外して入れる）', saved.length === 3 && saved.every(n => n === 0), saved);
    ok(I + 'ページのエラーなし', !errs.length, errs);
    await ctx.close();
  }

  // 🔧 意地悪チェック（2026-12）：入れ直し・合計の行・日付・本数・便ごとの REF# で見積とつなぐ
  {
    const { ctx, p, errs } = await open();
    await showPane(p); await putCsv(p);
    await p.click('#statsPane-ship [data-shp="go"]'); await p.waitForTimeout(800);
    await putCsv(p);
    const t2 = await tiles(p);
    ok(L + '同じ CSV をもう一度入れると「変わらない」（コンテナのある記録も上書きにしない）', t2[0] === '0新しく入る' && t2[1] === '0上書きする' && t2[2] === '3変わらない', t2);
    const c = await p.evaluate(() => {
      const H = ['job#', 'お客', '船会社', '積地', '荷おろし地', '出港日', 'コンテナサイズ', 'タイプ', '本数'];
      const rows = [
        ['合計 3件', '', '', '', '', '', '', '', ''],
        ['EXP2502011', 'A', 'SITC', 'YOKOHAMA', 'WUHAN', '25/02/14', '40', 'HC', '2本'],
        ['EXP2502012', 'A', 'SITC', 'YOKOHAMA', 'WUHAN', 'R7.2.14', '20', 'GP', '1.5'],
        ['EXP2502013', 'A', 'SITC', 'YOKOHAMA', 'WUHAN', '令和7年2月15日', '20', 'GP', '1'],
        ['EXP2502014', 'A', 'SITC', 'YOKOHAMA', 'WUHAN', 'H31/4/30', '20', 'GP', '1'],
      ];
      const r = shpConvert(H, rows, shpAutoMap(H), { dir: 'auto' });
      const by = j => (r.items.find(x => x.rec.job_no === j) || {}).rec || {};
      const w = j => (r.items.find(x => x.rec.job_no === j) || {}).warn || [];
      return { jobs: r.items.map(x => x.rec.job_no), skip: r.skipped.map(x => x.why), d1: by('EXP2502011').etd, n1: by('EXP2502011').ctn_count, d2: by('EXP2502012').etd, n2: by('EXP2502012').ctn_count, w2: w('EXP2502012').join('／'), d3: by('EXP2502013').etd, d4: by('EXP2502014').etd };
    });
    ok(L + '「合計 3件」のような日本語の入った行は飛ばす', !c.jobs.includes('合計 3件') && c.skip.some(x => /日本語/.test(x)), c);
    ok(L + '年 2 けた（25/02/14）・和暦（R7.2.14・令和7年2月15日・H31/4/30）の日付を読む', c.d1 === '2025-02-14' && c.d2 === '2025-02-14' && c.d3 === '2025-02-15' && c.d4 === '2019-04-30', c);
    ok(L + '本数「2本」は 2・「1.5」は 15 にせず 2 本＋気になる行に出す', c.n1 === 2 && c.n2 === 2 && /整数ではありません/.test(c.w2), c);
    ok(L + 'ページのエラーなし（入れ直し・読み方）', !errs.length, errs);
    await ctx.close();
  }
  {
    // 便ごとの基幹 REF#：レギュラーの進行（元の見積 q2・便2 の REF# が EXP2505002）があれば、見積の欄に無くても q2 とつなぐ
    const jobs = [{ id: 'j1', kind: 'regular', status: 'active', title: '横浜→黄埔 ロール', preset_id: 'q2', created_at: '2025-04-21T00:00:00Z', data: { ships: [{ id: 's1', label: '便1', coreId: 'EXP2504009-00' }, { id: 's2', label: '便2', coreId: 'EXP2505002-00' }] } }];
    const { ctx, p, errs } = await open({ jobs });
    await p.evaluate(async () => { if (window.lazyLoad) await window.lazyLoad('ops'); if (window.opsLoadJobs) await window.opsLoadJobs(); });
    await showPane(p); await putCsv(p);
    await p.click('#statsPane-ship [data-shp="go"]'); await p.waitForTimeout(800);
    const lk = await p.evaluate(() => { const r = (window.__db.shipment_history || []).find(x => x.job_no === 'EXP2505002'); const l = r && shpLinkOf(r); return { jobs: (window.opsJobsAll ? opsJobsAll() : []).length, q: l && l.q ? l.q.id : null, how: l && l.how, ships: shpShipsOfQuote('q2').map(x => x.job_no) }; });
    ok(L + 'レギュラーの便の REF# でも出荷記録と見積がつながる（REF# で自動）', lk.q === 'q2' && lk.how === 'auto' && lk.ships.includes('EXP2505002'), lk);
    ok(L + 'ページのエラーなし（便の REF#）', !errs.length, errs);
    await ctx.close();
  }

  await b.close(); srv.close();
  console.log(out.join('\n'));
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - fail}/${out.length} PASS`);
  process.exit(fail ? 1 : 0);
})();
