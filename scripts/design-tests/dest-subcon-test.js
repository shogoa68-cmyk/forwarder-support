// 仕向地（POD）からサブコンを提案する（2026-12・js/quote/dest-subcon.js）
//   サブコン見出しの［🕘 過去の明細］・入力中の行に合わせる（追従）・英語名／ふりがなでの会社名検索
//   node scripts/design-tests/dest-subcon-test.js   （THEME=1 で Industry／EDITOR=v1 で旧画面／W=390 でスマホ幅／OUT=dir でスクショ）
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
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=${process.env.EDITOR === 'v1' ? 'v1' : 'v2'}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0;
  const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };

  const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'ja-JP' });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {}
    const cell = (cat, sv, nm) => { const c = Array(34).fill(''); c[1] = cat; c[2] = sv; c[4] = nm; c[5] = '1'; c[6] = 'CNTR'; c[7] = '1'; c[8] = 'JPY'; c[9] = 'JPY'; c[10] = '100'; c[11] = '120'; return c; };
    const R = (cat, sv, nm) => ({ _type: 'data', cells: cell(cat, sv, nm || 'X') });
    const mk = (id, f, upd, rws) => ({ id, name: '案件' + id, status: '下書き中', customer: null, transport_mode: f['cond-mode'] || null, incoterms: null, pol: f['z2Pol'] || null, pod: f['z2Pod'] || null,
      created_by: 'me@x.com', owner_email: 'me@x.com', updated_at: upd, ref: 'R-' + id, data: { fields: Object.assign({ 'qf-ref': 'R-' + id }, f), rows: rws || [], _rowFormat: 'v3-mixed-rows' } });
    const EXP = { 'cond-direction': 'export', 'cond-mode': '海上（FCL）', 'z2Pol': 'TOKYO' };
    const recent = '2026-11-10T00:00:00Z', old = '2023-01-10T00:00:00Z';
    const db = {
      quote_presets: [
        mk('H1', Object.assign({ 'z2Pod': 'HAIPHONG' }, EXP), recent, [R('ocean', 'ONE'), R('surcharge', 'ONE', 'BAF'), R('overseas', 'VN Agent'), R('customs-import', 'VN Customs'), R('domestic', 'JP Truck'), R('customs-export', 'JP Customs')]),
        mk('H2', Object.assign({ 'z2Pod': 'Haiphong, Vietnam' }, EXP), recent, [R('ocean', 'ONE'), R('overseas', 'VN Agent'), R('domestic', 'JP Truck')]),
        mk('H3', Object.assign({ 'z2Pod': 'HAIPHONG' }, EXP), old, [R('ocean', 'Evergreen'), R('overseas', 'Old Agent')]),
        mk('H4', Object.assign({}, EXP, { 'z2Pod': 'HO CHI MINH' }), recent, [R('overseas', 'HCM Agent'), R('ocean', 'Wan Hai')]),
        mk('IM', { 'cond-direction': 'import', 'cond-mode': '海上（FCL）', 'z2Pol': 'HAIPHONG', 'z2Pod': 'HAIPHONG' }, recent, [R('import-local', 'Import Only Co')]),
        mk('AIR', { 'cond-direction': 'export', 'cond-mode': '航空（AIR）', 'z2Pod': 'HAIPHONG' }, recent, [R('air', 'Air Line X')]),
        mk('CUR', Object.assign({}, EXP, { 'z2Pod': '' }), '2026-12-01T00:00:00Z', [R('overseas', 'Self Agent')]),
        mk('SG', Object.assign({ 'z2Pod': 'SINGAPORE' }, EXP), recent, [R('overseas', 'SG Agent')]),
      ],
      quote_preset_links: [], allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }], user_profiles: [], quote_comments: [],
      master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
    };
    window.__db = db;
    const qb = t => {
      const st = { filters: [] };
      const api = {
        select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; },
        gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
        eq(k, v) { st.filters.push(r => r[k] === v); return api; }, in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
        insert() { return api; }, upsert() { return api; }, update() { return api; }, delete() { return api; },
        single() { st.single = true; return api; }, maybeSingle() { st.single = true; return api; },
        then(res, rej) {
          let data = (db[t] || []).filter(r => st.filters.every(f => f(r))).map(r => Object.assign({}, r));
          if (st.single) data = data[0] || null;
          return Promise.resolve({ data, error: null }).then(res, rej);
        },
      };
      return api;
    };
    const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() {} };
    const user = { email: 'me@x.com', user_metadata: { full_name: 'Me' } };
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
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  const W = +(process.env.W || 1400);
  await p.setViewportSize({ width: W, height: 1000 });
  const ev = (f, a) => p.evaluate(f, a);
  await ev(() => window.cloudLoadPreset && window.cloudLoadPreset('CUR')); await p.waitForTimeout(1500);
  await ev(() => window.qpDockAction && window.qpDockAction()); await p.waitForTimeout(800);
  if (process.env.EDITOR !== 'v1') { await ev(() => { const b = document.querySelector('[data-e2s="2"]'); b && b.click(); }); await p.waitForTimeout(500); }
  await ev(() => { window.setDirection('export'); window.setTransport('fcl'); }); await p.waitForTimeout(300);
  ok('POD が空のあいだは帯を出さない', await ev(() => { const b = document.getElementById('dsBar'); return !b || b.hidden; }), null);

  // 計算だけの確認
  await ev(() => { const e = document.getElementById('z2Pod'); e.value = 'HAIPHONG'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  const res = await ev(() => { const r = window.dsCompute(window.__db.quote_presets); return JSON.parse(JSON.stringify(r)); });
  const names = role => ((res.roles || {})[role] || []).map(x => x.name);
  ok('船会社：ONE が先頭（同じ港 2 件）', names('carrier')[0] === 'ONE', res.roles);
  ok('港の書き方の違い（Haiphong, Vietnam）も同じ港として数える', ((res.roles.carrier || [])[0] || {}).exact === 2, res.roles.carrier);
  ok('古い案件の会社（Evergreen）は最近の会社より後ろ', names('carrier').indexOf('Evergreen') > names('carrier').indexOf('ONE'), names('carrier'));
  ok('同じ国（ベトナム）の別の港の会社も候補に入る（点数は低め）', names('carrier').includes('Wan Hai') && names('dest').includes('HCM Agent') && names('dest').indexOf('HCM Agent') > names('dest').indexOf('VN Agent'), res.roles);
  ok('到着地側：VN Agent が先頭', names('dest')[0] === 'VN Agent', names('dest'));
  ok('輸入通関：VN Customs', names('customs')[0] === 'VN Customs', names('customs'));
  ok('日本側の作業（JP Truck・JP Customs）は出さない', !JSON.stringify(res.roles).match(/JP Truck|JP Customs/), res.roles);
  ok('輸入の案件の会社は輸出の見積に出さない', !JSON.stringify(res.roles).includes('Import Only Co'), res.roles);
  ok('航空の案件の航空会社は海上の見積に出さない', !JSON.stringify(res.roles).includes('Air Line X'), res.roles);
  ok('いま開いている案件そのもの（Self Agent）は数えない', !JSON.stringify(res.roles).includes('Self Agent'), res.roles);
  ok('別の国（シンガポール）の会社は出さない', !JSON.stringify(res.roles).includes('SG Agent'), res.roles);

  // ① ルートの下の帯
  await ev(() => window.dsRefresh()); await p.waitForTimeout(1500);
  const bar = () => ev(() => { const b = document.getElementById('dsBar'); return b && !b.hidden ? b.textContent : ''; });
  ok('帯が出て、場所（HAIPHONG・ベトナム）と会社が並ぶ', /HAIPHONG（ベトナム）/.test(await bar()) && /ONE/.test(await bar()) && /VN Agent/.test(await bar()), await bar());
  ok('帯はゾーンの下にある', await ev(() => { const z = document.getElementById('zoneBuilder'), b = document.getElementById('dsBar'); return !!(z && b && z.nextElementSibling === b); }), null);
  if (process.env.OUT) { await ev(() => document.getElementById('dsBar').scrollIntoView({ block: 'center' })); await p.waitForTimeout(200); await (await p.$('#dsBar')).screenshot({ path: path.join(process.env.OUT, 'ds-bar.png') }); }
  const clickChip = (sel, name) => ev(([s, n]) => { const b = [...document.querySelectorAll(s + ' .ds-chip')].find(x => x.querySelector('.ds-chip-name').textContent === n); if (!b) return false; b.click(); return true; }, [sel, name]);
  const carVisible = await ev(() => { const c = document.getElementById('z2Carrier'); return !!(c && c.offsetParent !== null && !c.disabled && !c.value); });
  ok('船会社のチップを押せる', await clickChip('#dsBar', 'ONE'), null);
  await p.waitForTimeout(700);
  if (carVisible) ok('押すとキャリア欄に入る', await ev(() => document.getElementById('z2Carrier').value === 'ONE'), await ev(() => document.getElementById('z2Carrier').value));
  else ok('キャリア欄が見えないときは費用の表に枠をつくる', await ev(() => [...document.querySelectorAll('#tableBody [data-field="sv"]')].some(e => e.value === 'ONE')), null);
  await ev(() => window.dsRefresh()); await p.waitForTimeout(500);
  ok('入れた会社は「✓ 使用中」になる', await ev(() => { const b = [...document.querySelectorAll('#dsBar .ds-chip')].find(x => x.querySelector('.ds-chip-name').textContent === 'ONE'); return !!(b && b.disabled && /使用中/.test(b.textContent)); }), null);

  // ② ［＋ サブコンを追加］の吹き出し
  await ev(() => window.openAddSubconFrame(document.body)); await p.waitForTimeout(600);
  const pop = await ev(() => { const x = document.querySelector('#sfPop .ds-pop'); return x ? x.textContent : ''; });
  ok('吹き出しにも「この仕向地でよく使った」候補が出る', /HAIPHONG/.test(pop) && /VN Agent/.test(pop), pop);
  if (process.env.OUT) await (await p.$('#sfPop')).screenshot({ path: path.join(process.env.OUT, 'ds-pop.png') });
  ok('吹き出しのチップを押せる', await clickChip('#sfPop', 'VN Agent'), null);
  await p.waitForTimeout(800);
  ok('押すと費用の表に VN Agent の枠ができ、吹き出しは閉じる', await ev(() => !document.getElementById('sfPop') && [...document.querySelectorAll('#tableBody [data-field="sv"]')].some(e => e.value === 'VN Agent')), null);
  ok('その枠のカテゴリは「海外作業」（overseas）', await ev(() => { const e = [...document.querySelectorAll('#tableBody [data-field="sv"]')].find(x => x.value === 'VN Agent'); const tr = e && e.closest('tr'); const c = tr && tr.querySelector('[data-field="cat"]'); return !!c && c.value === 'overseas'; }), null);

  // 輸入に変えると、輸出の会社は外れる
  await ev(() => window.setDirection('import')); await p.waitForTimeout(300);
  const res2 = await ev(() => JSON.parse(JSON.stringify(window.dsCompute(window.__db.quote_presets))));
  ok('輸入に切り替えると、輸入の案件の会社（Import Only Co）だけになる', JSON.stringify(res2.roles).includes('Import Only Co') && !JSON.stringify(res2.roles).includes('VN Agent'), res2.roles);

  ok('画面のエラーなし', errs.length === 0, errs);
  await b.close(); srv.close();
  console.log(fails ? `\n${fails} 件失敗` : '\nすべて成功');
  process.exit(fails ? 1 : 0);
})();
