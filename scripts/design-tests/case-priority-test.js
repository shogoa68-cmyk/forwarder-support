// ⭐ 案件の優先度（自分だけ・js/quote/case-priority.js）の確認。偽の Supabase（user_case_priority＝本人の行だけ）で、
// ステータスの下のチップ・件数・絞り込み・並び順・カードの札・「⋯」から付ける／外す・端末からの移し替え・保存失敗・SQL 未実行を確かめる。
//   node scripts/design-tests/case-priority-test.js   （THEME=classic で現行・W=390 でスマホ幅・MISSING=1 で SQL 未実行・OUT=<dir> で画像）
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
    const rows = [mk('1', '下書き中', { updated_at: '2026-11-01T00:00:00Z' }), mk('2', '下書き中', { updated_at: '2026-11-12T00:00:00Z' }), mk('3', '改定中', { updated_at: '2026-11-05T00:00:00Z' }), mk('5', '提出済み', { updated_at: '2026-11-08T00:00:00Z' })];
    // この端末に付けていた優先度（表ができたらアカウントへ移る）
    if (!sessionStorage.getItem('__seeded')) { localStorage.setItem('fwd.casePrio_v1', JSON.stringify({ '5': 3 })); sessionStorage.setItem('__seeded', '1'); }
    const ago = m => new Date(Date.now() - m * 60000).toISOString();
    const db = window.__db = {
      quote_presets: rows, quote_preset_links: [], allowed_emails: [{ email: ME, role: 'member', member_no: 1 }],
      user_profiles: [{ email: 'tanaka@x.com', display_name: '田中' }, { email: ME, display_name: '自分' }],
      quote_comments: [], synonym_groups: [], alias_rules: [], master_votes: [], master_details: [], organizations: [], teams: [], org_members: [], team_members: [],
      quote_help: [],
      user_case_priority: [{ user_id: 'u-me', preset_id: '1', priority: 1 }, { user_id: 'u-me', preset_id: '3', priority: 2 }, { user_id: 'u-other', preset_id: '2', priority: 1 }],
    };
    let seq = 0;
    const qb = t => {
      const st = { op: 'select', f: [], patch: null, ins: null, ret: false, up: null };
      const api = {
        select() { st.ret = true; return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; }, gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; }, single() { return api; }, maybeSingle() { return api; }, upsert(v) { st.op = 'upsert'; st.up = Array.isArray(v) ? v : [v]; return api; }, delete() { st.op = 'delete'; return api; },
        eq(k, v) { st.f.push(r => String(r[k]) === String(v)); return api; }, in(k, vs) { st.f.push(r => vs.includes(r[k])); return api; },
        insert(v) { st.op = 'insert'; st.ins = Array.isArray(v) ? v : [v]; return api; },
        update(v) { st.op = 'update'; st.patch = v; return api; },
        then(res, rej) {
          const done = x => Promise.resolve(x).then(res, rej);
          if (t === 'user_case_priority' && window.__prioFail && st.op !== 'select') return done({ data: null, error: { message: 'network down' } });
          if (t === 'user_case_priority' && missing) return done({ data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.user_case_priority' in the schema cache" } });
          const tbl = db[t] = db[t] || [];
          const mine = t === 'user_case_priority' ? (r => r.user_id === 'u-me') : (() => true);   // RLS：本人の行だけ
          if (st.op === 'upsert') {
            for (const v of st.up) { const ex = tbl.find(r => mine(r) && r.preset_id === v.preset_id); if (ex) ex.priority = v.priority; else tbl.push({ user_id: 'u-me', preset_id: v.preset_id, priority: v.priority }); }
            return done({ data: null, error: null });
          }
          if (st.op === 'delete') {
            const keep = tbl.filter(r => !(mine(r) && st.f.every(f => f(r)))); db[t] = keep;
            return done({ data: null, error: null });
          }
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
          return done({ data: tbl.filter(r => mine(r) && st.f.every(f => f(r))).map(r => Object.assign({}, r)), error: null });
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
  await p.waitForTimeout(1800);
  const shot = async n => { if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'prio-' + (th || 'industry') + (mobile ? '-sp' : '') + '-' + n + '.png') }); };
  const vis = s => p.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none'; }, s);
  const cardTitles = () => p.evaluate(() => [...document.querySelectorAll('#qpdListWrap .cloud-card')].map(c => { const t = c.querySelector('.cc3-title'); return t ? t.textContent.trim() : ''; }).filter(Boolean));
  const chipText = () => p.evaluate(() => { const b = document.getElementById('dtPrio'); return b ? b.innerText.replace(/\s+/g, ' ').trim() : ''; });
  const clickChip = v => p.evaluate(v => document.querySelector('#dtPrio [data-dt-pr="' + v + '"]').click(), v);

  if (missing) {
    ok('SQL 未実行：チップは出る（この端末の優先度で数える）', await vis('#dtPrio') && /高\s*0/.test(await chipText()) && /低\s*1/.test(await chipText()), await chipText());
    await p.evaluate(() => { window.casePrioSet('1', 1); }); await p.waitForTimeout(500);
    const ls = await p.evaluate(() => JSON.parse(localStorage.getItem('fwd.casePrio_v1') || '{}'));
    ok('SQL 未実行：この端末に保存し、「この端末に保存」と知らせる', ls['1'] === 1 && ls['5'] === 3 && await p.evaluate(() => /この端末に保存/.test(document.body.innerText)), ls);
    ok('SQL 未実行：カードに札が出る', (await cardTitles()).some(t => /^高見積1/.test(t)), await cardTitles());
    ok('JS エラーなし', errs.length === 0, errs);
    console.log(fails ? 'NG' : 'OK'); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
  }

  // ① 置き場所と件数
  const pos = await p.evaluate(() => { const c = document.getElementById('dtChips'), r = document.getElementById('dtPrio'); return !!(c && r && c.nextElementSibling === r); });
  ok('ステータスのチップの直下に優先度のチップ', pos);
  ok('件数：高1・中1・低1（この端末の分を移した）・なし1', /優先度\s*高\s*1\s*中\s*1\s*低\s*1\s*なし\s*1/.test(await chipText()), await chipText());
  const db1 = await p.evaluate(() => ({ rows: window.__db.user_case_priority.filter(r => r.user_id === 'u-me').map(r => r.preset_id + ':' + r.priority).sort(), ls: localStorage.getItem('fwd.casePrio_v1') }));
  ok('この端末に付けていた優先度はアカウントへ移り、端末からは消える', db1.rows.join(',') === '1:1,3:2,5:3' && db1.ls === null, db1);
  ok('ほかの人の優先度は混ざらない（案件 2 は「なし」）', await p.evaluate(() => window.casePrioOf('2') === 0));
  const titles = await cardTitles();
  ok('カードの案件名の前に札（高・中・低）・付けていない案件には出ない', titles.some(t => /^高見積1/.test(t)) && titles.some(t => /^中見積3/.test(t)) && titles.some(t => /^低見積5/.test(t)) && titles.some(t => /^見積2/.test(t)), titles);
  await shot('row');

  // ② 絞り込み
  await clickChip(1); await p.waitForTimeout(400);
  let t2 = await cardTitles();
  ok('［高］を押すと高の案件だけ', t2.length === 1 && /見積1/.test(t2[0]), t2);
  ok('道具の下に「優先度：高 ✕」・チップは押された状態', await p.evaluate(() => /優先度：高/.test(document.getElementById('dtSelTags').innerText) && document.querySelector('#dtPrio [data-dt-pr="1"]').classList.contains('is-on')));
  ok('絞り込み中でも各チップの件数は変わらない（優先度の条件だけ外して数える）', /高\s*1\s*中\s*1\s*低\s*1\s*なし\s*1/.test(await chipText()), await chipText());
  await clickChip(1); await p.waitForTimeout(400);
  ok('もう一度押すと外れる', (await cardTitles()).length === 4);
  await clickChip(0); await p.waitForTimeout(400);
  t2 = await cardTitles();
  ok('［なし］で付けていない案件だけ', t2.length === 1 && /見積2/.test(t2[0]), t2);
  await p.evaluate(() => document.querySelector('#dtSelTags [data-dt-prx]').click()); await p.waitForTimeout(400);
  ok('「優先度：なし ✕」で外れる', (await cardTitles()).length === 4 && !(await p.evaluate(() => document.querySelector('#dtPrio .is-on'))));
  await clickChip(2); await p.waitForTimeout(300);
  await p.evaluate(() => window.qpdResetAllFilters()); await p.waitForTimeout(400);
  ok('「絞り込みをすべて解除」でも外れる', (await cardTitles()).length === 4 && !(await p.evaluate(() => document.querySelector('#dtPrio .is-on'))));
  await clickChip(3); await p.waitForTimeout(300);
  await p.evaluate(() => { const t = document.querySelector('#qpdStats .qpd-stat[onclick*="提出済み"]'); t && t.click(); }); await p.waitForTimeout(400);
  const t3 = await cardTitles();
  ok('ほかの絞り込みと併用（提示済み＋低 → 見積5 だけ・チップの件数も提示済みの中で数える）', t3.length === 1 && /見積5/.test(t3[0]) && /高\s*0\s*中\s*0\s*低\s*1\s*なし\s*0/.test(await chipText()), [t3, await chipText()]);
  await p.evaluate(() => window.qpdResetAllFilters()); await p.waitForTimeout(300);

  // ③ 並び順
  ok('並び順に「優先度の高い順」', await p.evaluate(() => !!document.querySelector('#qpdSort option[value="prio"]')));
  await p.evaluate(() => { const s = document.getElementById('qpdSort'); s.value = 'prio'; s.dispatchEvent(new Event('change')); }); await p.waitForTimeout(400);
  ok('高 → 中 → 低 → なし の順（同じなら更新が新しい順）', (await cardTitles()).map(t => t.replace(/^[高中低]/, '')).join(',') === '見積1,見積3,見積5,見積2', await cardTitles());
  await p.evaluate(() => { const s = document.getElementById('qpdSort'); s.value = 'updated'; s.dispatchEvent(new Event('change')); }); await p.waitForTimeout(300);
  ok('ふだんの並び（更新が新しい順）は優先度に左右されない', (await cardTitles()).map(t => t.replace(/^[高中低]/, '')).join(',') === '見積2,見積5,見積3,見積1', await cardTitles());

  // ④ 「⋯」から付ける・外す
  const mh = await p.evaluate(() => { const d = document.createElement('div'); d.innerHTML = window.casePrioMenuHtml(encodeURIComponent('3')); return { n: d.querySelectorAll('.cp-mi').length, on: (d.querySelector('.cp-mi.is-on') || {}).textContent }; });
  ok('カードの「⋯」に 高・中・低・なし（いまの優先度が押された状態）', mh.n === 4 && mh.on === '中', mh);
  ok('カードの「⋯」のメニューの中に入っている', await p.evaluate(() => [...document.querySelectorAll('#qpdListWrap .cloud-menu-panel')].some(x => x.querySelectorAll('.cp-mi').length === 4)));
  await p.evaluate(() => { const c = [...document.querySelectorAll('#qpdListWrap .cloud-card')].find(c => /見積2/.test(c.textContent)); [...c.querySelectorAll('.cp-mi')].find(b => b.textContent === '高').click(); }); await p.waitForTimeout(600);
  ok('「⋯」の［高］で保存・札が出る・件数が変わる', await p.evaluate(() => window.__db.user_case_priority.some(r => r.user_id === 'u-me' && r.preset_id === '2' && r.priority === 1)) && (await cardTitles()).some(t => /^高見積2/.test(t)) && /高\s*2/.test(await chipText()), await chipText());
  await p.evaluate(() => { window.casePrioSet('2', 0); }); await p.waitForTimeout(500);
  ok('［なし］で外れる（自分の行を消す）', await p.evaluate(() => !window.__db.user_case_priority.some(r => r.user_id === 'u-me' && r.preset_id === '2')) && (await cardTitles()).some(t => /^見積2/.test(t)));
  await p.evaluate(() => { window.__prioFail = true; window.casePrioSet('2', 3); }); await p.waitForTimeout(700);
  ok('保存できなかったときは元に戻し、知らせる', await p.evaluate(() => window.casePrioOf('2') === 0 && /優先度を保存できませんでした/.test(document.body.innerText)) && (await cardTitles()).some(t => /^見積2/.test(t)));
  await p.evaluate(() => { window.__prioFail = false; });
  // 一覧（リスト表示）にも札
  await p.evaluate(() => window.qpdSetView('list')); await p.waitForTimeout(400);
  ok('リスト表示の行にも札', await p.evaluate(() => [...document.querySelectorAll('#qpdListWrap .cp-mark')].map(x => x.textContent).sort().join('') === '中低高'));
  await p.evaluate(() => window.qpdSetView('card')); await p.waitForTimeout(300);
  if (mobile) ok('スマホ：チップは 44px', await p.evaluate(() => document.querySelector('#dtPrio .dt-pr').getBoundingClientRect().height >= 43));
  if (process.env.OUT) { await p.evaluate(() => { const c = [...document.querySelectorAll('#qpdListWrap .cloud-card')].find(c => /見積3/.test(c.textContent)); c.querySelector('.cloud-menu-btn').click(); }); await p.waitForTimeout(300); await p.evaluate(() => { const m = document.querySelector('.cloud-menu-panel:not([hidden]) .cp-menu'); m && m.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(200); }
  await shot('done');
  ok('JS エラーなし', errs.length === 0, errs);
  console.log(fails ? 'NG' : 'OK'); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
