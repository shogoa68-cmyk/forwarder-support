// 🆘 見積のヘルプ（js/quote/help-req.js）の確認。偽の Supabase（quote_help のサーバー側の決まりも再現）で、
// ダッシュボードの専用の 1 行・カードの印・手伝う・解決・ヘルプを求める・申し送りへの記録・見積の画面の札・SQL 未実行を確かめる。
//   node scripts/design-tests/help-req-test.js   （THEME=classic で現行・W=390 でスマホ幅・MISSING=1 で SQL 未実行・OUT=<dir> で画像）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const W = +(process.env.W || 1400), mobile = W <= 600, th = process.env.THEME, missing = !!process.env.MISSING;
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP', hasTouch: mobile, isMobile: mobile });
  await ctx.addInitScript(({ th, missing }) => {
    try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('forwarderTheme_v1', JSON.stringify(th === 'classic' ? { site: false, doc: false } : { site: true, doc: true })); } catch (e) {}
    const ME = 'me@x.com';
    const mk = (id, st, extra) => Object.assign({ id, name: '案件' + id, status: st, customer: 'X社', person: '山田', editors: [{ email: ME, at: '2026-11-10T00:00:00Z', count: 1 }], created_by: ME, owner_email: ME, updated_at: '2026-11-10T00:00:00Z', ref: 'R-' + id, tags: [], data: { rows: [], fields: { 'qf-status': st, 'qf-customer': 'X社', 'qf-case-name': '見積' + id } } }, extra || {});
    const rows = [mk('1', '下書き中'), mk('2', '下書き中'), mk('3', '改定中', { created_by: 'tanaka@x.com' }), mk('5', '提出済み')];
    const ago = m => new Date(Date.now() - m * 60000).toISOString();
    const db = window.__db = {
      quote_presets: rows, quote_preset_links: [], allowed_emails: [{ email: ME, role: 'member', member_no: 1 }],
      user_profiles: [{ email: 'tanaka@x.com', display_name: '田中' }, { email: ME, display_name: '自分' }],
      quote_comments: [], synonym_groups: [], alias_rules: [], master_votes: [], master_details: [], organizations: [], teams: [], org_members: [], team_members: [],
      quote_help: [
        { id: 'h3', preset_id: '3', requester: 'tanaka@x.com', note: '通関の書類を見てほしい', status: 'open', helper: null, created_at: ago(30) },
        { id: 'h5', preset_id: '5', requester: ME, note: '', status: 'taken', helper: 'tanaka@x.com', created_at: ago(120), taken_at: ago(60) },
        { id: 'hx', preset_id: '2', requester: 'tanaka@x.com', note: '古い', status: 'done', helper: ME, created_at: ago(900) },
      ],
    };
    let seq = 0;
    const qb = t => {
      const st = { op: 'select', f: [], patch: null, ins: null, ret: false };
      const api = {
        select() { st.ret = true; return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; }, gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; }, single() { return api; }, maybeSingle() { return api; }, upsert() { return api; }, delete() { return api; },
        eq(k, v) { st.f.push(r => String(r[k]) === String(v)); return api; }, in(k, vs) { st.f.push(r => vs.includes(r[k])); return api; },
        insert(v) { st.op = 'insert'; st.ins = Array.isArray(v) ? v : [v]; return api; },
        update(v) { st.op = 'update'; st.patch = v; return api; },
        then(res, rej) {
          const done = x => Promise.resolve(x).then(res, rej);
          if (t === 'quote_help' && missing) return done({ data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.quote_help' in the schema cache" } });
          const tbl = db[t] = db[t] || [];
          if (st.op === 'insert') {
            const out = [];
            for (const v of st.ins) {
              let row = Object.assign({}, v);
              if (t === 'quote_help') {
                if (tbl.some(h => h.preset_id === row.preset_id && (h.status === 'open' || h.status === 'taken'))) return done({ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } });
                row = { id: 'n' + (++seq), preset_id: row.preset_id, note: String(row.note || '').trim(), requester: ME, status: 'open', helper: null, created_at: new Date().toISOString() };
              }
              tbl.push(row); out.push(row);
            }
            return done({ data: st.ret ? out : null, error: null });
          }
          if (st.op === 'update') {
            const hit = tbl.filter(r => st.f.every(f => f(r)));
            for (const r of hit) {
              if (t === 'quote_help') {
                const p = st.patch;
                if (r.status === 'done' || r.status === 'cancelled') return done({ data: null, error: { message: 'help request is closed' } });
                if (r.requester === ME) { if (p.status === 'taken') return done({ data: null, error: { message: 'requester cannot take own request' } }); Object.assign(r, p); }
                else if (r.status === 'open' && p.status === 'taken') { r.status = 'taken'; r.helper = ME; }
                else if (r.status === 'taken' && r.helper === ME && p.status === 'open') { r.status = 'open'; r.helper = null; }
                else return done({ data: null, error: { message: 'not allowed' } });
              } else Object.assign(r, st.patch);
            }
            return done({ data: hit.map(r => Object.assign({}, r)), error: null });
          }
          return done({ data: tbl.filter(r => st.f.every(f => f(r))).map(r => Object.assign({}, r)), error: null });
        } };
      return api; };
    const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() {} };
    const user = { email: ME, user_metadata: { full_name: '自分' } };
    window.supabase = { createClient: () => ({ from: qb, rpc: n => Promise.resolve({ data: n === 'get_my_role' ? 'member' : null, error: null }), channel: () => ch, removeChannel() {}, storage: { from: () => ({}) }, auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } } }) };
  }, { th, missing });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1500);
  await p.evaluate(() => { window.helpReload && window.helpReload(); }); await p.waitForTimeout(1200);
  const shot = async n => { if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'help-' + (th || 'industry') + (mobile ? '-sp' : '') + '-' + n + '.png') }); };
  const confirmOk = async () => { await p.waitForSelector('.confirm-dialog .btn-primary'); await p.evaluate(() => document.querySelector('.confirm-dialog .btn-primary').click()); await p.waitForTimeout(500); };
  const confirmCancel = async () => { await p.waitForSelector('.confirm-dialog .btn-cancel'); await p.evaluate(() => document.querySelector('.confirm-dialog .btn-cancel').click()); await p.waitForTimeout(300); };
  const vis = s => p.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none'; }, s);

  if (missing) {
    ok('SQL 未実行：専用の 1 行は出ない', !(await vis('#hrRow')));
    ok('SQL 未実行：カードの「⋯」には「ヘルプを求める」が出る', await p.evaluate(() => /ヘルプを求める/.test(window.helpMenuHtml(encodeURIComponent('1')))));
    await p.evaluate(() => { window.helpAsk('1'); }); await p.waitForTimeout(600);
    ok('SQL 未実行：押すと「サーバー側の準備がまだ」と出る', await p.evaluate(() => /サーバー側の準備がまだ/.test(document.body.innerText)) && !(await p.$('.confirm-dialog')));
    ok('JS エラーなし', errs.length === 0, errs);
    console.log(fails ? 'NG' : 'OK'); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
  }

  const row = await p.evaluate(() => { const r = document.getElementById('hrRow'); return r && { hidden: r.hidden, items: r.querySelectorAll('.hr-item').length, label: r.querySelector('.hr-row-l').textContent, afterChips: !!document.getElementById('dtChips') && document.getElementById('dtChips').nextElementSibling === r, txt: r.innerText }; });
  ok('ダッシュボードに専用の 1 行（ステータスのチップの直下・求めている 1・対応中 1）', row && !row.hidden && row.items === 2 && /ヘルプ求む\s*1/.test(row.label) && /対応中 1/.test(row.label) && row.afterChips, row);
  ok('閉じたヘルプは出さない・発信者・案件名・ひと言を出す', row && !/古い/.test(row.txt) && /田中 さん/.test(row.txt) && /R-3 見積3/.test(row.txt) && /通関の書類を見てほしい/.test(row.txt), row && row.txt);
  ok('並びは「求めている」が先', await p.evaluate(() => { const it = [...document.querySelectorAll('#hrRow .hr-item')]; return it[0].classList.contains('is-open') && it[1].classList.contains('is-taken'); }));
  const cards = await p.evaluate(() => { const c3 = [...document.querySelectorAll('#qpdListWrap .cloud-card')].find(c => /見積3/.test(c.textContent)); const c5 = [...document.querySelectorAll('#qpdListWrap .cloud-card')].find(c => /見積5/.test(c.textContent)); const c1 = [...document.querySelectorAll('#qpdListWrap .cloud-card')].find(c => /見積1/.test(c.textContent));
    return { c3: c3 && c3.querySelector('.hr-chip') && c3.querySelector('.hr-chip').innerText, c5: c5 && c5.querySelector('.hr-chip') && c5.querySelector('.hr-chip').innerText, c1: !!(c1 && c1.querySelector('.hr-chip')) }; });
  ok('カードの印：田中さんのヘルプに［手伝う］・自分のヘルプに「田中 さんが対応中」と［解決］・ヘルプの無い案件には出ない', cards.c3 && /ヘルプ求む/.test(cards.c3) && /手伝う/.test(cards.c3) && cards.c5 && /田中 さんが対応中/.test(cards.c5) && /解決/.test(cards.c5) && !cards.c1, cards);
  await shot('row');

  // 手伝う（専用の 1 行から）
  await p.evaluate(() => document.querySelector('#hrRow .hr-item.is-open [data-hr="take"]').click());
  await confirmOk();
  await confirmCancel();   // 「案件を開きますか？」→ あとで
  await p.waitForTimeout(400);
  const t1 = await p.evaluate(() => ({ h: window.__db.quote_help.find(h => h.id === 'h3'), cm: window.__db.quote_comments.map(c => c.body) }));
  ok('［手伝う］で対応中になり、手伝う人はあなた・申し送りに記録', t1.h.status === 'taken' && t1.h.helper === 'me@x.com' && t1.cm.some(x => /🙋 自分 がヘルプを手伝います/.test(x)), t1);
  ok('1 行は「あなたが対応中」に変わり、［手伝いをやめる］が出る', await p.evaluate(() => { const it = [...document.querySelectorAll('#hrRow .hr-item')].find(x => /見積3/.test(x.textContent)); return !!it && /あなたが対応中/.test(it.textContent) && !!it.querySelector('[data-hr="release"]'); }));
  // 自分のヘルプを解決
  await p.evaluate(() => document.querySelector('#hrRow .hr-item.is-mine [data-hr="resolve"]').click());
  await confirmOk(); await p.waitForTimeout(400);
  const t2 = await p.evaluate(() => ({ h: window.__db.quote_help.find(h => h.id === 'h5'), cm: window.__db.quote_comments.map(c => c.body), items: document.querySelectorAll('#hrRow .hr-item').length }));
  ok('［解決］で閉じ、申し送りにお礼つきで記録・1 行から消える', t2.h.status === 'done' && t2.cm.some(x => /✅ ヘルプを解決にしました（田中 さん/.test(x)) && t2.items === 1, t2);

  // カードの「⋯」からヘルプを求める
  ok('カードの「⋯」：ヘルプの無い案件は「ヘルプを求める」', await p.evaluate(() => /🆘 ヘルプを求める/.test(window.helpMenuHtml(encodeURIComponent('1')))));
  await p.evaluate(() => { window.helpAsk('1'); });
  await p.waitForSelector('.confirm-dialog #hrNoteIn');
  await p.fill('.confirm-dialog #hrNoteIn', '  運賃の相場を教えてほしい  ');
  await confirmOk(); await p.waitForTimeout(500);
  const t3 = await p.evaluate(() => ({ h: window.__db.quote_help.find(h => h.preset_id === '1'), cm: window.__db.quote_comments.map(c => c.body), items: document.querySelectorAll('#hrRow .hr-item').length, card: (() => { const c = [...document.querySelectorAll('#qpdListWrap .cloud-card')].find(c => /見積1/.test(c.textContent)); return c && c.querySelector('.hr-chip') ? c.querySelector('.hr-chip').innerText : ''; })() }));
  ok('ヘルプを求めると、発信者はあなた・ひと言は前後の空白を外して保存・申し送りに記録', t3.h && t3.h.requester === 'me@x.com' && t3.h.note === '運賃の相場を教えてほしい' && t3.cm.some(x => x === '🆘 ヘルプを求めています：運賃の相場を教えてほしい'), t3);
  ok('1 行とカードに出る（あなたが発信・［解決］［取り下げ］）', t3.items === 2 && /あなたが発信/.test(t3.card) && /解決/.test(t3.card) && /取り下げ/.test(t3.card), t3);
  await p.evaluate(() => { window.helpAsk('1'); }); await p.waitForTimeout(600);
  ok('同じ案件にもう一度求めると「すでに」と案内（確認画面は出さない）', !(await p.$('.confirm-dialog')) && await p.evaluate(() => window.__db.quote_help.filter(h => h.preset_id === '1').length === 1 && /すでにヘルプを求めています/.test(document.body.innerText)));

  // 見積の画面の札と「⋯」
  await p.evaluate(() => { window.cloudLoadedId = () => '1'; }); await p.waitForTimeout(2600);
  const ed = await p.evaluate(() => { const tb = document.getElementById('hrTb'); const mi = document.querySelector('#tbHelpMi .tb-mi-title'); return { tb: tb && !tb.hidden ? tb.innerText : '', inBar: !!(tb && tb.closest('#saveToolbar')), mi: mi && mi.textContent }; });
  ok('見積の画面：上のバーに「ヘルプ求む」の札・「⋯」の項目は「解決にする」', /ヘルプ求む/.test(ed.tb) && ed.inBar && /解決にする/.test(ed.mi || ''), ed);
  await p.evaluate(() => { window.cloudLoadedId = () => '2'; }); await p.waitForTimeout(2600);
  ok('ヘルプの無い案件では札は出ず、「⋯」は「ヘルプを求める」', await p.evaluate(() => { const tb = document.getElementById('hrTb'); return (!tb || tb.hidden) && /ヘルプを求める/.test(document.querySelector('#tbHelpMi .tb-mi-title').textContent); }));

  // 取り下げ
  await p.evaluate(() => { window.helpCancel(window.helpState().list.find(h => h.preset_id === '1').id); });
  await confirmOk(); await p.waitForTimeout(400);
  ok('取り下げると閉じ、申し送りに記録', await p.evaluate(() => window.__db.quote_help.find(h => h.preset_id === '1').status === 'cancelled' && window.__db.quote_comments.some(c => c.body === '↩ ヘルプを取り下げました')));
  // 手伝いをやめる
  await p.evaluate(() => document.querySelector('#hrRow [data-hr="release"]').click());
  await confirmOk(); await p.waitForTimeout(400);
  ok('［手伝いをやめる］で「求めている」に戻る', await p.evaluate(() => { const h = window.__db.quote_help.find(h => h.id === 'h3'); return h.status === 'open' && !h.helper && !!document.querySelector('#hrRow [data-hr="take"]'); }));
  if (mobile) ok('スマホ：ボタンは 44px 以上・横にはみ出さない', await p.evaluate(() => { const bt = document.querySelector('#hrRow .hr-b'); return bt.getBoundingClientRect().height >= 44 && document.documentElement.scrollWidth <= innerWidth + 1; }));
  await shot('after');
  ok('JS エラーなし', errs.length === 0, errs);
  console.log(fails ? 'NG' : 'OK'); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
