// 見積ダッシュボードの［📅 週］表示（js/quote/quote-week.js）。偽の Supabase で見積を並べて確かめる。
//   node scripts/design-tests/quote-week-test.js   （THEME=classic で現行・W=390 でスマホ幅・SHOT=<フォルダ> で写真）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const th = process.env.THEME, W = +process.env.W || 1400, SHOT = process.env.SHOT;
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', deviceScaleFactor: SHOT ? 2 : 1 });
  await ctx.addInitScript(({ th }) => {
    try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('forwarderTheme_v1', JSON.stringify(th === 'classic' ? { site: false, doc: false } : { site: true, doc: true })); } catch (e) {}
    const pad = n => (n < 10 ? '0' : '') + n, day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
    const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(10, 0, 0, 0); return d.toISOString(); };
    const now = new Date().toISOString();
    const mk = (id, status, cust, f, extra) => Object.assign({ id, name: '案件' + id, status, customer: cust, person: '山田', created_by: 'me@x.com', owner_email: 'me@x.com', updated_at: now, created_at: now, ref: 'Q-' + id,
      transport_mode: f.mode || '海上（FCL）', pol: f.pol || '', pod: f.pod || '', editors: [{ email: 'me@x.com', at: now, count: 1 }], tags: [],
      data: Object.assign({ rows: [], fields: Object.assign({ 'qf-status': status, 'qf-customer': cust, 'qf-ref': 'Q-' + id, 'cond-mode': f.mode || '海上（FCL）', 'cond-direction': f.dir || 'export' }, f.fields || {}) }, extra || {}) }, {});
    const rows = [
      mk('A01', '下書き中', 'アルファ商事', { pol: 'TOKYO', pod: 'LOS ANGELES', fields: { 'qf-due': day(-1), 'qf-follower': 'me@x.com' } }),        // 過ぎた提出期限
      mk('A02', '情報待ち', 'テスト物産', { mode: '航空', dir: 'import', pol: 'SHANGHAI', pod: 'NARITA', fields: { 'qf-due': day(0) } }),           // 今日の提出期限
      mk('A03', '提出済み', 'イベント社', { pol: 'YOKOHAMA', pod: 'SINGAPORE', fields: { 'qf-valid-until': day(0), 'qf-first-presented': iso(-30) } }), // 今日の有効期限
      mk('A04', '提出済み', 'サンプル工業', { pol: 'KOBE', pod: 'HO CHI MINH', fields: { 'qf-first-presented': iso(-6), 'qf-valid-until': day(40) } }), // 明日が返事の確認
      mk('A05', '改定中', 'テスト物産', { mode: '航空', pol: 'NARITA', pod: 'FRANKFURT', fields: { 'qf-due': day(2) } }),
      mk('A06', '提出済み', 'ガンマ化成', { pol: 'NAGOYA', pod: 'LAEM CHABANG', fields: { 'qf-valid-until': day(60) } }, { priceFollow: { due: day(2), note: '1月の料金' } }),
      mk('A07', 'ヨコヨコ提示', 'アルファ商事', { pol: 'TOKYO', pod: 'ROTTERDAM', fields: { 'qf-valid-until': day(5) } }),
      mk('A08', '下書き中', 'デルタ食品', { dir: 'import', pol: 'QINGDAO', pod: 'TOKYO', fields: { 'qf-due': day(5) } }),
      mk('A09', '下書き中', 'ゼータ物流', { pol: 'OSAKA', pod: 'BUSAN', fields: {} }),                                                         // 期限なし
      mk('A10', '受注', 'オメガ', { pol: 'TOKYO', pod: 'DUBAI', fields: { 'qf-due': day(1), 'qf-valid-until': day(1) } }),                     // 受注は出さない
      mk('A11', '提出済み', '古い社', { pol: 'TOKYO', pod: 'MANILA', fields: { 'qf-valid-until': day(-90) } }),                                  // 90 日前に切れた有効期限は帯に出さない
      mk('A12', '提出済み', 'ベータ電機', { pol: 'TOKYO', pod: 'BANGKOK', fields: { 'qf-valid-until': day(-3) } }),                              // 3 日前に切れた有効期限は帯へ
    ];
    const db = { quote_presets: rows, quote_preset_links: [], allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }], user_profiles: [], quote_comments: [], synonym_groups: [], alias_rules: [], master_votes: [], master_details: [], organizations: [], teams: [], org_members: [], team_members: [] };
    const qb = t => { const st = { f: [] }; const api = { select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; }, gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
      eq(k, v) { st.f.push(r => r[k] === v); return api; }, in(k, vs) { st.f.push(r => vs.includes(r[k])); return api; }, upsert() { return api; }, insert() { return api; }, update() { return api; }, delete() { return api; }, single() { return api; }, maybeSingle() { return api; },
      then(res, rej) { const data = (db[t] || []).filter(r => st.f.every(f => f(r))).map(r => JSON.parse(JSON.stringify(r))); return Promise.resolve({ data, error: null }).then(res, rej); } }; return api; };
    const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() {} };
    const user = { email: 'me@x.com', user_metadata: { full_name: 'Me' } };
    window.supabase = { createClient: () => ({ from: qb, rpc: n => Promise.resolve({ data: n === 'get_my_role' ? 'admin' : null, error: null }), channel: () => ch, removeChannel() {}, storage: { from: () => ({}) }, auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } } }) };
  }, { th });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1800);

  ok('はじめはカード表示（週ではない）', await p.evaluate(() => window.qpdGetView() === 'card' && !document.getElementById('qwkRoot') && document.querySelectorAll('#qpdListWrap .cloud-card').length > 0));
  ok('道具の行に［📅 週］がある', await p.evaluate(() => { const b = document.getElementById('dtWeekBtn'); return !!b && b.offsetParent !== null && b.getAttribute('aria-pressed') === 'false'; }));
  ok('表示の切り替えにも［📅 週］', await p.evaluate(() => !!document.getElementById('qpdViewWeek')));
  await p.click('#dtWeekBtn'); await p.waitForTimeout(400);
  ok('［📅 週］を押すと週表示', await p.evaluate(() => window.qpdGetView() === 'week' && !!document.getElementById('qwkRoot') && document.getElementById('dtWeekBtn').getAttribute('aria-pressed') === 'true'));
  ok('7 日の列が並び、先頭が今日', await p.evaluate(() => { const d = document.querySelectorAll('#qwkRoot .qwk-day'); return d.length === 7 && d[0].classList.contains('is-today'); }));
  const cardsOf = sel => p.$$eval(sel, cs => cs.map(c => (c.querySelector('.qwk-ref') || {}).textContent + ':' + [...c.classList].filter(k => /^is-/.test(k)).join(',')));
  const day0 = await cardsOf('#qwkRoot .qwk-day:nth-child(1) .qwk-card');
  ok('今日の列＝提出期限（A02）と有効期限（A03）', day0.includes('Q-A02:is-due') && day0.includes('Q-A03:is-val'), day0);
  ok('明日の列＝返事の確認（提示から 7 日・A04）', (await cardsOf('#qwkRoot .qwk-day:nth-child(2) .qwk-card')).includes('Q-A04:is-chk'));
  const d2 = await cardsOf('#qwkRoot .qwk-day:nth-child(3) .qwk-card');
  ok('あさって＝改定中の提出期限（A05）と料金更新の期限（A06）', d2.includes('Q-A05:is-due') && d2.includes('Q-A06:is-fol'), d2);
  ok('料金更新のメモがカードに出る', await p.evaluate(() => [...document.querySelectorAll('#qwkRoot .qwk-card.is-fol')].some(c => /1月の料金/.test(c.textContent))));
  const over = await cardsOf('#qwkRoot .qwk-over .qwk-card');
  ok('過ぎたもの＝提出期限切れ（A01）と 3 日前に切れた有効期限（A12）', over.length === 2 && over.some(s => /^Q-A01:.*is-over/.test(s)) && over.some(s => /^Q-A12:.*is-over/.test(s)), over);
  ok('受注の見積・90 日前に切れた有効期限は出さない', await p.evaluate(() => !/Q-A10|Q-A11/.test(document.getElementById('qwkRoot').textContent)));
  ok('期限なしの段に、提出期限のない下書き（ゼータ物流）', await p.evaluate(() => /ゼータ物流/.test((document.querySelector('#qwkRoot .qwk-nodue') || {}).textContent || '')));
  ok('カードに輸送モードと揚げ地', await p.evaluate(() => { const c = [...document.querySelectorAll('#qwkRoot .qwk-card')].find(c => /Q-A02/.test(c.textContent)); return c && /輸入 AIR/.test(c.querySelector('.qwk-mode').textContent) && c.querySelector('.qwk-pl-b').textContent === 'NARITA'; }));
  ok('担当（フォロー）が出る／いなければ「担当なし」', await p.evaluate(() => { const cs = [...document.querySelectorAll('#qwkRoot .qwk-card')]; const a = cs.find(c => /Q-A01/.test(c.textContent)), z = cs.find(c => /Q-A02/.test(c.textContent)); return a && !a.querySelector('.qwk-who.is-none') && z && !!z.querySelector('.qwk-who.is-none'); }));
  await p.click('#qwkRoot .qwk-kind[data-k="val"]'); await p.waitForTimeout(200);
  ok('種類のチップ（⏳ 有効期限）で絞ると有効期限だけ', await p.evaluate(() => { const cs = [...document.querySelectorAll('#qwkRoot .qwk-grid .qwk-card')]; return cs.length > 0 && cs.every(c => c.classList.contains('is-val')); }));
  await p.click('#qwkRoot .qwk-kind[data-k=""]'); await p.waitForTimeout(200);
  await p.click('#qwkRoot [data-qwk="nav"][data-d="1"]'); await p.waitForTimeout(200);
  ok('› で次の 7 日（今日の列が無くなる）', await p.evaluate(() => !document.querySelector('#qwkRoot .qwk-day.is-today')));
  await p.click('#qwkRoot [data-qwk="today"]'); await p.waitForTimeout(200);
  ok('［今週］で今日に戻る', await p.evaluate(() => !!document.querySelector('#qwkRoot .qwk-day:first-child.is-today')));
  await p.evaluate(() => { const s = document.getElementById('qpdSearch'); s.value = 'ガンマ'; s.dispatchEvent(new Event('input')); }); await p.waitForTimeout(700);
  ok('検索も効く（ガンマ化成だけ）', await p.evaluate(() => { const cs = [...document.querySelectorAll('#qwkRoot .qwk-card')]; return cs.length >= 1 && cs.every(c => /ガンマ化成/.test(c.textContent)); }));
  await p.evaluate(() => { const s = document.getElementById('qpdSearch'); s.value = ''; s.dispatchEvent(new Event('input')); }); await p.waitForTimeout(700);
  if (SHOT) { fs.mkdirSync(SHOT, { recursive: true }); await p.evaluate(() => window.scrollTo(0, 0)); await p.screenshot({ path: path.join(SHOT, (W < 600 ? '週表示-スマホ' : '週表示-PC') + '.png'), fullPage: true }); }
  if (W >= 600) {
    ok('スマホ幅でなければ 7 列が横に並ぶ', await p.evaluate(() => { const d = document.querySelectorAll('#qwkRoot .qwk-day'); return d[0].getBoundingClientRect().top === d[6].getBoundingClientRect().top; }));
  } else {
    ok('スマホ幅は 1 日 1 行の縦並び', await p.evaluate(() => { const d = document.querySelectorAll('#qwkRoot .qwk-day'); return d[6].getBoundingClientRect().top > d[0].getBoundingClientRect().top; }));
    ok('スマホ幅で横にはみ出さない', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), await p.evaluate(() => document.documentElement.scrollWidth));
  }
  await p.click('#dtWeekBtn'); await p.waitForTimeout(400);
  ok('もう一度押すとカード表示に戻る', await p.evaluate(() => window.qpdGetView() === 'card' && !document.getElementById('qwkRoot') && document.querySelectorAll('#qpdListWrap .cloud-card').length > 0));
  await p.evaluate(() => window.qpdSetView('list')); await p.evaluate(() => window.qpdToggleWeek()); await p.evaluate(() => window.qpdToggleWeek()); await p.waitForTimeout(300);
  ok('リストから週へ行って戻るとリスト', await p.evaluate(() => window.qpdGetView() === 'list'));
  await p.evaluate(() => window.qpdSetView('week')); await p.waitForTimeout(300);
  let opened = '';
  await p.exposeFunction('__opened', id => { opened = id; });
  await p.evaluate(() => { window.cloudLoadPreset = id => window.__opened(decodeURIComponent(id)); });
  await p.click('#qwkRoot .qwk-day:nth-child(1) .qwk-card'); await p.waitForTimeout(200);
  ok('カードを押すとその見積を開く', /^A0[23]$/.test(opened), opened);
  ok('ページのエラーなし', errs.length === 0, errs);
  await b.close(); srv.close();
  console.log(fails ? `\n${fails} 件失敗` : '\nすべて成功');
  process.exit(fails ? 1 : 0);
})();
