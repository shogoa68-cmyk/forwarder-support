// 🧩 ローカルチャージの型（船会社 × 港・2026-12・js/quote/lc-pattern.js）
//   過去の見積から自動の型・チームの型として保存・単価のずれ・育成中・諸チャージ管理の一覧
//   node scripts/design-tests/lc-pattern-test.js   （THEME=1 で Industry／W=390 でスマホ幅／OUT=dir でスクショ）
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
    const cell = (cat, sv, nm, un, pp, ccy) => { const c = Array(34).fill(''); c[1] = cat; c[2] = sv; c[4] = nm; c[5] = '1'; c[6] = un || 'B/L'; c[7] = '1'; c[8] = ccy || 'JPY'; c[9] = ccy || 'JPY'; c[10] = pp == null ? '' : String(pp); c[11] = ''; return c; };
    const R = (cat, sv, nm, un, pp, ccy) => ({ _type: 'data', cells: cell(cat, sv, nm, un, pp, ccy) });
    const mk = (id, name, f, upd, rws) => ({ id, name, status: '提示済み', customer: null, transport_mode: f['cond-mode'] || null, incoterms: null, pol: f['z2Pol'] || null, pod: f['z2Pod'] || null,
      created_by: 'me@x.com', owner_email: 'me@x.com', updated_at: upd, ref: 'R-' + id, data: { fields: Object.assign({ 'qf-ref': 'R-' + id }, f), rows: rws || [], _rowFormat: 'v3-mixed-rows' } });
    const EXP = { 'cond-direction': 'export', 'cond-mode': '海上（FCL）', 'z2Pol': 'YOKOHAMA', 'z2Pod': 'VANCOUVER' };
    const base = (thc, extra) => [R('ocean', 'ONE', 'O/F', "20'GP", 1000, 'USD'), R('export-local', 'ONE', 'SEAL', 'CNTR', 1300), R('export-local', 'ONE', 'THC 20', "20'GP", thc)].concat(extra || []);
    const DOC = R('export-local', 'ONE', 'DOC FEE', 'B/L', 4600), AMS = R('export-local', 'ONE', 'AMS', 'B/L', 30, 'USD');
    window.__mkNew = () => mk('A6', '案件A6', Object.assign({}, EXP), '2026-12-20T00:00:00Z', base(41000, [DOC]));
    const db = {
      quote_presets: [
        mk('A1', '案件A1', Object.assign({}, EXP), '2026-10-01T00:00:00Z', base(37000, [DOC, AMS])),
        mk('A2', '案件A2', Object.assign({}, EXP), '2026-10-05T00:00:00Z', base(37000, [DOC])),
        mk('A3', '案件A3', Object.assign({}, EXP, { 'z2Pol': '横浜' }), '2026-11-01T00:00:00Z', base(37000, [DOC, AMS])),
        mk('A3c', '案件A3 のコピー', Object.assign({}, EXP), '2026-11-02T00:00:00Z', base(37000, [DOC, AMS])),
        mk('A4', '案件A4', Object.assign({}, EXP), '2026-11-10T00:00:00Z', base(37000)),
        mk('A5', '案件A5', Object.assign({}, EXP), '2026-12-01T00:00:00Z', base(39000)),
        mk('H1', '博多1', Object.assign({}, EXP, { 'z2Pol': 'HAKATA' }), '2026-12-01T00:00:00Z', base(36000)),
        mk('J1', 'JCT1', Object.assign({}, EXP), '2026-12-01T00:00:00Z', [R('export-local', 'JCT', 'B/L FEE', 'B/L', 5000)]),
        mk('J2', 'JCT2', Object.assign({}, EXP), '2026-12-02T00:00:00Z', [R('export-local', 'JCT', 'B/L FEE', 'B/L', 5000)]),
        mk('J3', 'JCT3', Object.assign({}, EXP), '2026-12-03T00:00:00Z', [R('export-local', 'JCT', 'B/L FEE', 'B/L', 5000), R('ocean', 'JCT', 'O/F', "20'GP", 900, 'USD')]),
        mk('CUR', 'いまの見積', { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' }, '2026-12-10T00:00:00Z', []),
      ],
      local_charge_patterns: [],
      quote_preset_links: [], allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }], user_profiles: [], quote_comments: [],
      master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
    };
    window.__db = db;
    const qb = t => {
      const st = { filters: [], op: null, payload: null };
      const api = {
        select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; },
        gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
        eq(k, v) { st.filters.push(r => r[k] === v); return api; }, in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
        insert(o) { st.op = 'insert'; st.payload = o; return api; }, upsert() { return api; }, update(o) { st.op = 'update'; st.payload = o; return api; }, delete() { st.op = 'delete'; return api; },
        single() { st.single = true; return api; }, maybeSingle() { st.single = true; return api; },
        then(res, rej) {
          db[t] = db[t] || [];
          if (st.op === 'insert') { [].concat(st.payload).forEach(o => db[t].push(Object.assign({ id: 'P' + (db[t].length + 1), created_at: new Date().toISOString() }, o))); return Promise.resolve({ data: null, error: null }).then(res, rej); }
          if (st.op === 'update') { db[t].filter(r => st.filters.every(f => f(r))).forEach(r => Object.assign(r, st.payload)); return Promise.resolve({ data: null, error: null }).then(res, rej); }
          if (st.op === 'delete') { db[t] = db[t].filter(r => !st.filters.every(f => f(r))); return Promise.resolve({ data: null, error: null }).then(res, rej); }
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
  const setF = (id, v) => ev(([i, x]) => { const e = document.getElementById(i); e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]);

  // 数え方
  const A = await ev(() => { const r = window.lcpAggregate(window.__db.quote_presets, 'CUR'); const g = r.groups.get('export|ONE|YOKOHAMA'); return { carriers: Array.from(r.carriers), n: g && g.n, items: g && g.list.map(i => ({ nm: i.nm, k: i.k, pp: i.pp, always: i.always })), hakata: (r.groups.get('export|ONE|HAKATA') || {}).n, jct: !!r.groups.get('export|JCT|YOKOHAMA') }; });
  const it = nm => (A.items || []).find(i => i.nm === nm) || {};
  ok('船会社＝海上運賃の行に 2 件以上出る会社（ONE は入り、JCT は 1 件だけなので入らない）', A.carriers.includes('ONE') && !A.carriers.includes('JCT'), A.carriers);
  ok('JCT のローカルチャージは型にしない', !A.jct, A.jct);
  ok('「〜のコピー」は元と同じ 1 件・横浜と YOKOHAMA は同じ港（ONE × YOKOHAMA は 5 件）', A.n === 5, A.n);
  ok('SEAL は 5/5 で「いつも」', it('SEAL').k === 5 && it('SEAL').always, it('SEAL'));
  ok('単価はいちばん新しい見積の値（THC 20 は 39,000）', it('THC 20').pp === 39000, it('THC 20'));
  ok('AMS は 2/5 で「ときどき」', it('AMS').k === 2 && !it('AMS').always, it('AMS'));
  ok('DOC FEE は 3/5 で「いつも」', it('DOC FEE').k === 3 && it('DOC FEE').always, it('DOC FEE'));
  ok('博多は 1 件（育成中）', A.hakata === 1, A.hakata);

  // ① 帯
  ok('船会社と積み港が無いあいだは帯を出さない', await ev(() => { const b = document.getElementById('lcpBar'); return !b || b.hidden; }), null);
  await setF('z2Pol', 'YOKOHAMA'); await setF('z2Carrier', 'ONE');
  await ev(() => window.lcpRefresh()); await p.waitForTimeout(1200);
  const bar = () => ev(() => { const b = document.getElementById('lcpBar'); return b && !b.hidden ? b.textContent : ''; });
  ok('帯：「ONE × YOKOHAMA の輸出ローカルチャージ」と「過去の見積 5 件から自動」', /ONE × YOKOHAMA の輸出ローカルチャージ/.test(await bar()) && /過去の見積 5 件から自動/.test(await bar()), await bar());
  ok('帯は「よく使ったサブコン」の帯の下（またはゾーンの下）にある', await ev(() => { const b = document.getElementById('lcpBar'); const a = document.getElementById('dsBar') || document.getElementById('zoneBuilder'); return !!(a && b && a.nextElementSibling === b); }), null);
  if (process.env.OUT) { await ev(() => document.getElementById('lcpBar').scrollIntoView({ block: 'center' })); await p.waitForTimeout(200); await (await p.$('#lcpBar')).screenshot({ path: path.join(process.env.OUT, 'lcp-bar-auto.png') }); }
  ok('帯の中身が横にはみ出さない', await ev(() => [...document.querySelectorAll('#lcpBar .lcp-band')].every(b => b.scrollWidth <= b.clientWidth + 1 && [...b.querySelectorAll('.lcp-btn')].every(x => x.getBoundingClientRect().right <= b.getBoundingClientRect().right + 1))), await ev(() => [...document.querySelectorAll('#lcpBar .lcp-band')].map(b => [b.scrollWidth, b.clientWidth])));
  ok('［＋ まとめて入れる（3）］（いつもの 3 項目）', /まとめて入れる（3）/.test(await bar()), await bar());
  await ev(() => document.querySelector('#lcpBar [data-lcp-act="insert"]').click()); await p.waitForTimeout(900);
  const rows = await ev(() => [...document.querySelectorAll('#tableBody tr:not([data-virtual])')].map(tr => { const id = (tr.id || '').replace('row-', ''); const g = k => (document.getElementById(k + '-' + id) || {}).value || ''; return { sv: g('sv'), nm: g('nm'), cat: g('cat'), un: g('un'), pp: (tr.querySelector('[data-field="pp"]') || {}).value || '' }; }).filter(r => r.nm));
  const row = nm => rows.find(r => r.nm === nm) || {};
  ok('入れた行：SEAL・THC 20・DOC FEE（AMS は入れない）', !!row('SEAL').nm && !!row('THC 20').nm && !!row('DOC FEE').nm && !row('AMS').nm, rows);
  ok('サブコンは ONE・カテゴリは輸出ローカルチャージ', row('SEAL').sv === 'ONE' && row('SEAL').cat === 'export-local', row('SEAL'));
  ok('仕入単価は型の単価（THC 20 = 39000）', String(row('THC 20').pp).replace(/,/g, '') === '39000', row('THC 20'));
  await ev(() => window.lcpRefresh()); await p.waitForTimeout(500);
  ok('入れたあとは帯が「✓ 入力済み」になる', /入力済み/.test(await bar()) && !/まとめて入れる/.test(await bar()), await bar());

  // ② 中身の窓 → チームの型として保存
  await ev(() => document.querySelector('#lcpBar [data-lcp-act="open"]').click()); await p.waitForTimeout(400);
  const mtext = () => ev(() => { const m = document.getElementById('lcpModal'); return m ? m.textContent : ''; });
  ok('窓：項目と出た割合（SEAL 5/5・AMS ときどき）', /SEAL/.test(await mtext()) && /5\/5/.test(await mtext()) && /ときどき/.test(await mtext()), await mtext());
  ok('入れ済みの項目は「入力済み」で選べない', await ev(() => { const tr = [...document.querySelectorAll('#lcpModal tbody tr')].find(t => /SEAL/.test(t.textContent)); return !!tr && tr.querySelector('.lcp-chk').disabled && /入力済み/.test(tr.textContent); }), null);
  if (process.env.OUT) await (await p.$('#lcpModal .lcp-modal')).screenshot({ path: path.join(process.env.OUT, 'lcp-modal.png') });
  await ev(() => document.querySelector('#lcpModal [data-lcp-act="edit"]').click()); await p.waitForTimeout(200);
  ok('保存の画面：単価を直せる欄が出る', await ev(() => document.querySelectorAll('#lcpModal .lcp-pp-in').length >= 3), null);
  await ev(() => document.querySelector('#lcpModal [data-lcp-act="save"]').click()); await p.waitForTimeout(800);
  const saved = await ev(() => JSON.parse(JSON.stringify(window.__db.local_charge_patterns)));
  ok('チームの型が 1 件保存される（export・ONE・YOKOHAMA・3 項目・AMS なし）', saved.length === 1 && saved[0].direction === 'export' && saved[0].carrier === 'ONE' && saved[0].port === 'YOKOHAMA' && saved[0].items.length === 3 && !saved[0].items.some(i => i.nm === 'AMS'), saved);
  ok('保存した人が記録される', saved[0] && saved[0].created_by === 'me@x.com' && saved[0].updated_by === 'me@x.com', saved[0]);
  await ev(() => document.querySelector('#lcpModal [data-lcp-act="close"]').click());
  await ev(() => window.lcpRefresh()); await p.waitForTimeout(500);
  ok('帯が「✓ チームの型」になる', /チームの型/.test(await bar()), await bar());

  // 新しい見積で単価が変わると ⚠
  await ev(() => { window.__db.local_charge_patterns[0].updated_at = '2026-12-15T00:00:00Z'; const l = window.__db.quote_presets.concat([window.__mkNew()]); window.lcpSetPresets(l); }); await p.waitForTimeout(400);
  await ev(() => window.lcpRefresh()); await p.waitForTimeout(400);
  ok('新しい見積の単価と違うと帯に「⚠ 1 項目の単価が新しい見積と違います」', /⚠ 1 項目の単価が新しい見積と違います/.test(await bar()), await bar());
  await ev(() => document.querySelector('#lcpBar [data-lcp-act="open"]').click()); await p.waitForTimeout(300);
  ok('窓に「見積では 12/20 に ¥41,000」と［この値にする］', /見積では 12\/20 に ¥41,000/.test(await mtext()), await mtext());
  await ev(() => document.querySelector('#lcpModal [data-lcp-act="use-drift"]').click()); await p.waitForTimeout(200);
  ok('［この値にする］で単価の欄が 41000 になる', await ev(() => [...document.querySelectorAll('#lcpModal .lcp-pp-in')].some(i => i.value === '41000')), null);
  await ev(() => document.querySelector('#lcpModal [data-lcp-act="save"]').click()); await p.waitForTimeout(800);
  ok('保存するとチームの型の THC 20 が 41000 になる（件数は 1 件のまま）', await ev(() => window.__db.local_charge_patterns.length === 1 && window.__db.local_charge_patterns[0].items.find(i => i.nm === 'THC 20').pp === 41000), await ev(() => window.__db.local_charge_patterns));
  await ev(() => document.getElementById('lcpModal') && document.querySelector('#lcpModal [data-lcp-act="close"]').click());

  // 育成中
  await setF('z2Pol', 'HAKATA'); await ev(() => window.lcpRefresh()); await p.waitForTimeout(500);
  ok('博多：「🌱 育成中」「あと 2 件で型になります」', /育成中/.test(await bar()) && /あと 2 件で型になります/.test(await bar()), await bar());
  if (process.env.OUT) await (await p.$('#lcpBar')).screenshot({ path: path.join(process.env.OUT, 'lcp-bar-grow.png') });
  await setF('z2Pol', 'YOKOHAMA');
  await setF('z2Carrier', 'JCT'); await ev(() => { [...document.querySelectorAll('#tableBody [data-field="sv"]')].forEach(e => { if (e.value === 'ONE') { e.value = 'X'; } }); window.lcpRefresh(); }); await p.waitForTimeout(500);
  ok('船会社でない会社（JCT）だけのときは帯を出さない', await ev(() => { const b = document.getElementById('lcpBar'); return !b || b.hidden; }), await bar());

  // ③ 一覧
  await ev(() => window.lcpOpenList()); await p.waitForTimeout(800);
  const ltext = () => ev(() => { const m = document.getElementById('lcpListModal'); return m ? m.textContent : ''; });
  ok('一覧：ONE × YOKOHAMA（✓ チーム）と ONE × HAKATA（育成中）', /ONE × YOKOHAMA/.test(await ltext()) && /✓ チーム/.test(await ltext()) && /ONE × HAKATA/.test(await ltext()) && /育成中/.test(await ltext()), await ltext());
  ok('一覧：チームの型が先、育成中が後', await ev(() => { const t = document.getElementById('lcpListBody').textContent; return t.indexOf('YOKOHAMA') < t.indexOf('HAKATA'); }), null);
  if (process.env.OUT) await (await p.$('#lcpListModal .lcp-modal')).screenshot({ path: path.join(process.env.OUT, 'lcp-list.png') });
  await ev(() => document.querySelector('#lcpListBody [data-lcp-l="open"]').click()); await p.waitForTimeout(300);
  await ev(() => document.querySelector('#lcpModal [data-lcp-act="edit"]').click()); await p.waitForTimeout(200);
  await ev(() => document.querySelector('#lcpModal [data-lcp-act="delete"]').click()); await p.waitForTimeout(300);
  ok('［🗑 チームの型をやめる］は確認が出る', await ev(() => !!document.querySelector('.confirm-overlay')), null);
  await ev(() => document.querySelector('.confirm-overlay .btn-danger').click()); await p.waitForTimeout(800);
  ok('確認すると消える', await ev(() => window.__db.local_charge_patterns.length === 0), await ev(() => window.__db.local_charge_patterns));
  ok('諸チャージ管理に［🧩 ローカルチャージの型］のボタン', await ev(() => !!document.getElementById('lcpOpenListBtn')), null);

  ok('画面のエラーなし', errs.length === 0, errs);
  await b.close(); srv.close();
  console.log(fails ? `\n${fails} 件失敗` : '\nすべて成功');
  process.exit(fails ? 1 : 0);
})();
