// 📜 過去の受注（won-past.js）：旧フォーマットの見積は、受注にすると聞かずに「過去の受注」になる。
// 過去の受注は進行管理の対象にならず（ops-progress.js isTarget）・カードは COMPLETE「過去の受注」。偽の Supabase（shipment-history-test.js と同じ作り）。
//   node scripts/design-tests/won-past-test.js（THEME=1・W=390・OUT=<dir> で写真）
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
    synonym_groups: [{ id: 'g1', field: 'customer', canonical: 'テスト化学株式会社', aliases: ['テスト化学(株)'] }],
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
          select(cols) { if (opts.noQCol && /quote_id/.test(cols || '')) st.colErr = true; return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, or() { return api; },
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
            if (st.colErr || (opts.noQCol && st.op === 'update' && st.payload && 'quote_id' in st.payload)) return Promise.resolve({ data: null, error: { code: '42703', message: 'column shipment_history.quote_id does not exist' } }).then(res, rej);
            if (/^shipment_/.test(t) && !db[t]) return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation "public.' + t + '" does not exist' } }).then(res, rej);
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'upsert' || st.op === 'insert') {
              [].concat(st.payload).forEach(o => {
                const keys = ((st.opts && st.opts.onConflict) || '').split(',').filter(Boolean);
                const i = keys.length ? rows.findIndex(r => keys.every(k => r[k] === o[k])) : -1;
                const v = JSON.parse(JSON.stringify(o));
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
  const L = '[過去の受注] ';
  {
    const { ctx, p, errs } = await open();
    await p.evaluate(async () => { if (window.lazyLoad) await window.lazyLoad('ops'); });
    await p.evaluate(async () => { if (window.cloudListPresets) await cloudListPresets(true); }); await p.waitForTimeout(600);
    // ダッシュボードで q3（ふつう）を受注 → いつもどおり進行の対象
    await p.evaluate(() => cloudSetStatus('q3', '受注')); await p.waitForTimeout(500);
    ok(L + 'ふつうの見積は受注で進行の対象（opsSummaryOf がある）・印なし', await p.evaluate(() => { const q = window.__db.quote_presets.find(x => x.id === 'q3'); return q.status === '受注' && !q.data.fields['qf-won-past'] && !!opsSummaryOf(cloudGetAllRows().find(x => x.id === 'q3')); }));
    // ダッシュボードで q4（旧フォーマット）を受注 → 聞かずに過去の受注
    await p.evaluate(() => cloudSetStatus('q4', '受注')); await p.waitForTimeout(600);
    const q4 = await p.evaluate(() => { const q = window.__db.quote_presets.find(x => x.id === 'q4'); const r = cloudGetAllRows().find(x => x.id === 'q4'); return { st: q.status, wp: q.data.fields['qf-won-past'], tgt: !!opsSummaryOf(r), done: opsCaseComplete(r), dlg: !!document.querySelector('.confirm-overlay') }; });
    ok(L + '旧フォーマットは聞かずに受注・qf-won-past=1・進行の対象にならない・完了あつかい', q4.st === '受注' && q4.wp === '1' && !q4.tgt && q4.done && !q4.dlg, q4);
    await p.evaluate(() => { if (window.cloudRerenderDash) cloudRerenderDash(); }); await p.waitForTimeout(400);
    ok(L + 'ダッシュボードのカードに COMPLETE「過去の受注」', await p.evaluate(() => [...document.querySelectorAll('.cc-stamp.is-past')].some(s => /過去の受注/.test(s.textContent))));
    ok(L + '進行管理の対象：q4 は出ない・q3 は出る', await p.evaluate(() => { const ids = cloudGetAllRows().filter(r => opsSummaryOf(r)).map(r => r.id); return !ids.includes('q4') && ids.includes('q3'); }));
    // 印の無い古い受注（取り込んだあとにすでに受注にしていた見積）も旧フォーマットの札で過去あつかい
    ok(L + '印が無くても旧フォーマットの札なら過去あつかい', await p.evaluate(() => wonPastOf({ status: '受注', data: { fields: { 'qf-tags-data': '["旧フォーマット取込"]' } } }) && !wonPastOf({ status: '提示済み', data: { fields: { 'qf-tags-data': '["旧フォーマット取込"]' } } }) && !wonPastOf({ status: '受注', data: { fields: {} } })));
    // 編集画面：q2 に旧フォーマットの札を付けて開き、［受注］を押す
    await p.evaluate(() => { const q = window.__db.quote_presets.find(x => x.id === 'q2'); q.data.fields['qf-tags-data'] = '["旧フォーマット取込"]'; });
    await p.evaluate(async () => { await cloudListPresets(true); await cloudLoadPreset('q2'); }); await p.waitForTimeout(1200);
    await p.evaluate(() => setQuoteStatus('受注')); await p.waitForTimeout(400);
    ok(L + '編集画面の［受注］：聞かない・印が 1・ステータスの下に札「📜 過去の受注」', await p.evaluate(() => !document.querySelector('.confirm-overlay') && document.getElementById('qf-status').value === '受注' && document.getElementById('qf-won-past').value === '1' && /過去の受注/.test((document.getElementById('wpNote') || {}).textContent || '') && !document.getElementById('wpNote').hidden));
    await p.evaluate(() => { try { switchTab('quote-make'); } catch (e) {} }); await p.waitForTimeout(600);
    const asideSt = await p.evaluate(() => { const r = [...document.querySelectorAll('#sbAside .sb-row')].find(x => /ステータス/.test(x.textContent)); return r ? r.textContent.replace(/\s+/g, ' ') : '(no aside)'; });
    ok(L + '新しい画面の右の「この案件の状況」でもステータスが「受注（📜 過去）」', /受注（📜 過去）/.test(asideSt) || asideSt === '(no aside)', asideSt);
    if (process.env.OUT) { await p.evaluate(() => { try { switchTab('quote-make'); } catch (e) {} }); await p.waitForTimeout(600); await p.evaluate(() => document.getElementById('wpNote').scrollIntoView({ block: 'center' })); await p.waitForTimeout(200); await p.screenshot({ path: path.join(process.env.OUT, 'wonpast-note' + (PHONE ? '-phone' : '') + '.png') }); }
    const saved = await p.evaluate(() => { const d = gatherAllData(); return d.fields['qf-won-past']; });
    ok(L + '保存する中身に qf-won-past が入る', saved === '1', saved);
    await p.evaluate(() => setQuoteStatus('提示済み')); await p.waitForTimeout(300);
    ok(L + '受注でなくなると札は隠れる', await p.evaluate(() => document.getElementById('wpNote').hidden));
    // 🔧 意地悪チェック（2026-12）：札を外せる・コピーに札を写さない
    await p.evaluate(() => { if (window.quoteIsViewMode && quoteIsViewMode() && typeof quoteModeEdit === 'function') quoteModeEdit(); }); await p.waitForTimeout(800);
    await p.evaluate(() => setQuoteStatus('受注')); await p.waitForTimeout(300);
    ok(L + '［▶ 今の案件として進行を作る］のボタンが札の帯にある', await p.evaluate(() => !!document.querySelector('#wpNote:not([hidden]) [data-wp="now"]')));
    // 新しい画面では、右の「ステータス」の行を開くと札の帯とボタンが見える
    await p.evaluate(() => { const h = document.querySelector('.sb-row[data-k="status"] .sb-rh'); const rb = document.querySelector('.sb-row[data-k="status"] .sb-rb'); if (h && rb && rb.hidden) h.click(); }); await p.waitForTimeout(300);
    await p.evaluate(() => document.querySelector('#wpNote [data-wp="now"]').scrollIntoView({ block: 'center' })); await p.waitForTimeout(300);
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'won-past-now-' + W + '.png') });
    await p.click('#wpNote [data-wp="now"]'); await p.waitForTimeout(300);
    const cf = await p.$('.confirm-overlay .confirm-ok, .confirm-overlay [data-act="ok"], .confirm-overlay button.is-pri');
    if (cf) { await cf.click(); } else { await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /進行を作る/.test(x.textContent)); if (b) b.click(); }); }
    await p.waitForTimeout(400);
    ok(L + '押すと旧フォーマットの札・印が外れ、札の帯が消え、ふつうの受注（過去あつかいでない）', await p.evaluate(() => !/旧フォーマット取込/.test(document.getElementById('qf-tags-data').value) && document.getElementById('qf-won-past').value === '' && (!document.getElementById('wpNote') || document.getElementById('wpNote').hidden) && !wonPastOf({ status: '受注', data: { fields: { 'qf-tags-data': document.getElementById('qf-tags-data').value } } })));
    ok(L + '印（qf-won-past=1）が残っていても札が無ければ過去あつかいしない', await p.evaluate(() => !wonPastOf({ status: '受注', data: { fields: { 'qf-won-past': '1', 'qf-tags-data': '[]' } } })));
    ok(L + 'wonPastStripOldTag はほかのタグを残す', await p.evaluate(() => wonPastStripOldTag('["急ぎ","旧フォーマット取込"]') === '["急ぎ"]' && wonPastStripOldTag('["急ぎ"]') === '["急ぎ"]'));
    // ダッシュボードの［📋 コピー］：旧フォーマットの q4 をコピーしても札は写らない（コピーは新しい見積）
    const nBefore = await p.evaluate(() => window.__db.quote_presets.length);
    await p.evaluate(() => { window.__db.quote_presets.find(x => x.id === 'q4').tags = ['旧フォーマット取込']; });
    await p.evaluate(async () => { await cloudListPresets(true); await cloudDuplicatePreset('q4'); }); await p.waitForTimeout(800);
    const cp = await p.evaluate(n => { const q = window.__db.quote_presets.slice(n).find(x => /コピー/.test(x.name || '')); return q ? { tags: q.tags || [], f: q.data.fields['qf-tags-data'] || '', wp: q.data.fields['qf-won-past'] || '' } : null; }, nBefore);
    ok(L + 'コピーには旧フォーマットの札・過去の受注の印が写らない', !!cp && !cp.tags.some(t => /旧フォーマット/.test(t)) && !/旧フォーマット取込/.test(cp.f) && !cp.wp, cp);
    await p.evaluate(() => { cloudLoadPreset('q1'); }); await p.waitForTimeout(600);
    for (let i = 0; i < 3; i++) { const ov = await p.$('.confirm-overlay button'); if (!ov) break; await p.evaluate(() => { const bs = [...document.querySelectorAll('.confirm-overlay button')]; const b = bs.find(x => /破棄|保存しない|開く|続け|OK/.test(x.textContent)) || bs[bs.length - 1]; if (b) b.click(); }); await p.waitForTimeout(600); }
    await p.waitForTimeout(800);
    ok(L + '別の案件（q1・受注・旧フォーマットでない）を開くと印は空・札なし', await p.evaluate(() => document.getElementById('qf-won-past').value === '' && (!document.getElementById('wpNote') || document.getElementById('wpNote').hidden)));
    ok(L + 'ページのエラーなし', !errs.length, errs);
    await ctx.close();
  }

  await b.close(); srv.close();
  console.log(out.join('\n'));
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - fail}/${out.length} PASS`);
  process.exit(fail ? 1 : 0);
})();
