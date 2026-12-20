// 📜 旧フォーマットの見積（案件タグ「旧フォーマット取込」）を見積ダッシュボードで「古い紙」の見た目にする（css/old-quote-look.css・cloud.js／quote-week.js の is-oldfmt）
//   node scripts/design-tests/old-quote-look-test.js   （W=390 でスマホ幅・SHOT=<フォルダ> で写真）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const th = undefined, W = +process.env.W || 1400, SHOT = process.env.SHOT;
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  async function run(noCreatedCol) {
    const ctx = await b.newContext({ viewport: { width: W, height: 860 }, deviceScaleFactor: 1, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
    await ctx.addInitScript(({ th, noCreatedCol }) => {
      try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('forwarderTheme_v1', JSON.stringify(th === 'classic' ? { site: false, doc: false } : { site: true, doc: true })); } catch (e) {}
      // 作成日：A が最古・C が最新／更新日：B が最古・A が最新（並びが別々になるように）
      const mk = (id, upd, crt, ed) => {
        const r = { id, name: '案件' + id, status: '下書き中', customer: 'X社', person: '山田', created_by: 'me@x.com', owner_email: 'me@x.com', updated_at: upd, ref: 'REF-' + id,
          editors: ed || [{ email: 'me@x.com', at: upd, count: 1 }], tags: [], data: { rows: [], fields: { 'qf-status': '下書き中', 'qf-customer': 'X社', 'qf-ref': 'REF-' + id } } };
        if (!noCreatedCol) r.created_at = crt;
        return r;
      };
      const rows0 = [
        mk('A', '2026-12-10T00:00:00+00:00', '2026-11-01T00:00:00+00:00', [{ email: 'me@x.com', at: '2026-12-10T00:00:00Z', count: 3 }, { email: 'me@x.com', at: '2026-11-01T00:00:00Z', count: 1 }]),
        mk('B', '2026-12-01T00:00:00+00:00', '2026-11-20T00:00:00+00:00', [{ email: 'me@x.com', at: '2026-12-01T00:00:00Z', count: 1 }, { email: 'me@x.com', at: '2026-11-20T00:00:00Z', count: 1 }]),
        mk('C', '2026-12-05T00:00:00+00:00', '2026-12-05T00:00:00+00:00'),
        mk('D', '2026-12-08T00:00:00+00:00', '2026-11-10T00:00:00+00:00', [{ email: 'me@x.com', at: '2026-12-08T00:00:00Z', count: 2 }, { email: 'me@x.com', at: '2026-11-10T00:00:00Z', count: 1 }]),
      ];
      const rows = rows0.map((r, i) => Object.assign(r, { name: ['ハイフォン向け 海上輸送', '上海向け LCL', '台北向け 自動車', 'バンコク向け 航空'][i], tags: i % 2 === 0 ? ['旧フォーマット取込'] : [], status: i === 2 ? '受注' : '下書き中', data: { rows: [], fields: Object.assign({}, r.data.fields, { 'qf-case-name': ['ハイフォン向け 海上輸送', '上海向け LCL', '台北向け 自動車', 'バンコク向け 航空'][i], 'qf-tags-data': JSON.stringify(i % 2 === 0 ? ['旧フォーマット取込'] : []), 'qf-status': i === 2 ? '受注' : '下書き中', 'qf-won-past': i === 2 ? '1' : '', 'qf-due': i < 2 ? (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })() : '' }) } }));
      const db = { quote_presets: rows, quote_preset_links: [], allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }], user_profiles: [], quote_comments: [], synonym_groups: [], alias_rules: [], master_votes: [], master_details: [], organizations: [], teams: [], org_members: [], team_members: [] };
      window.__presetSelects = [];
      const qb = t => { const st = { f: [], cols: '' }; const api = { select(c) { st.cols = String(c || ''); if (t === 'quote_presets') window.__presetSelects.push(st.cols); return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; }, gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
        eq(k, v) { st.f.push(r => r[k] === v); return api; }, in(k, vs) { st.f.push(r => vs.includes(r[k])); return api; }, upsert() { return api; }, insert() { return api; }, update() { return api; }, delete() { return api; }, single() { return api; }, maybeSingle() { return api; },
        then(res, rej) {
          if (noCreatedCol && t === 'quote_presets' && /created_at/.test(st.cols)) return Promise.resolve({ data: null, error: { code: '42703', message: 'column quote_presets.created_at does not exist' } }).then(res, rej);
          const data = (db[t] || []).filter(r => st.f.every(f => f(r))).map(r => Object.assign({}, r)); return Promise.resolve({ data, error: null }).then(res, rej); } }; return api; };
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() {} };
      const user = { email: 'me@x.com', user_metadata: { full_name: 'Me' } };
      window.supabase = { createClient: () => ({ from: qb, rpc: n => Promise.resolve({ data: n === 'get_my_role' ? 'admin' : null, error: null }), channel: () => ch, removeChannel() {}, storage: { from: () => ({}) }, auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } } }) };
    }, { th, noCreatedCol });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1800);

    const info = await p.evaluate(() => [...document.querySelectorAll('#qpdListWrap .cloud-card')].map(c => ({ t: (c.querySelector('.cc3-title') || c).textContent.trim().slice(0, 12), old: c.classList.contains('is-oldfmt'), bg: getComputedStyle(c).backgroundColor, ff: getComputedStyle(c).fontFamily, lbl: getComputedStyle(c, '::before').content })));
    const olds = info.filter(x => x.old).map(x => x.t).sort().join('|'), news = info.filter(x => !x.old);
    ok('札「旧フォーマット取込」のカード 2 枚だけに目印', info.length === 4 && /ハイフォン/.test(olds) && /台北/.test(olds) && news.length === 2, info);
    ok('旧フォーマットのカードは古い紙の色', info.filter(x => x.old).every(x => x.bg === 'rgb(241, 230, 204)'), info.map(x => x.bg));
    ok('旧フォーマットのカードは明朝の文字', info.filter(x => x.old).every(x => /Serif|Mincho/i.test(x.ff)), info.map(x => x.ff));
    ok('右上に「📜 旧書式」の札', info.filter(x => x.old).every(x => /旧書式/.test(x.lbl)));
    ok('ほかのカードはいつもの見た目のまま', news.every(x => x.bg !== 'rgb(241, 230, 204)' && !/旧書式/.test(x.lbl) && !/Mincho/.test(x.ff)), news);
    ok('受注の旧フォーマットは COMPLETE のハンコが茶色', await p.evaluate(() => { const c = [...document.querySelectorAll('#qpdListWrap .cloud-card.is-oldfmt')].find(c => /台北/.test(c.textContent)); const s = c && c.querySelector('.cc-stamp'); return !s || getComputedStyle(s).color === 'rgb(122, 75, 30)'; }));
    if (W < 600) ok('スマホ幅で横にはみ出さない', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    if (SHOT) { fs.mkdirSync(SHOT, { recursive: true }); await p.evaluate(() => { document.querySelectorAll('header, .app-header, .site-header, .top-tabs, .main-tabs').forEach(e => e.style.position = 'static'); }); await (await p.$('#qpdListWrap')).screenshot({ path: path.join(SHOT, '旧フォーマットのカード' + (W < 600 ? '-スマホ' : '') + '.png') }); }
    await p.evaluate(() => window.qpdSetView('week')); await p.waitForTimeout(500);
    const wk = await p.evaluate(() => [...document.querySelectorAll('#qwkRoot .qwk-card')].map(c => ({ ref: (c.querySelector('.qwk-ref') || {}).textContent, old: c.classList.contains('is-oldfmt'), bg: getComputedStyle(c).backgroundColor })));
    ok('週表示：旧フォーマット（REF-A）のカードだけ古い紙', wk.some(x => x.ref === 'REF-A' && x.old && x.bg === 'rgb(241, 230, 204)') && wk.some(x => x.ref === 'REF-B' && !x.old), wk);
    await p.evaluate(() => window.qpdSetView('list')); await p.waitForTimeout(500);
    const rows = await p.evaluate(() => [...document.querySelectorAll('#qpdListWrap .qpd-row')].map(r => ({ t: r.textContent, old: r.classList.contains('is-oldfmt'), bg: getComputedStyle(r).backgroundColor })));
    ok('リスト表示：旧フォーマットの 2 行だけ古い紙', rows.length === 4 && rows.filter(x => x.old).length === 2 && rows.filter(x => x.old).every(x => x.bg === 'rgb(241, 230, 204)') && rows.filter(x => x.old).every(x => /REF-[AC]/.test(x.t)), rows);
    if (SHOT) await (await p.$('#qpdListWrap')).screenshot({ path: path.join(SHOT, '旧フォーマットのリスト' + (W < 600 ? '-スマホ' : '') + '.png') });
    ok('画面のエラーなし', errs.length === 0, errs);
    await ctx.close();
  }
  await run(false);
  await b.close(); srv.close();
  console.log(fails ? fails + ' 件の失敗' : 'すべて OK'); process.exit(fails ? 1 : 0);
})();
