// 🤖 お知らせから日付を読み取る（js/cal-ai.js）：伏せ字の確認 → readDates → 結果を直す → カレンダー／締め切りへ登録
// Edge Function「ai-ocr」と Supabase は偽物。実際の AI・Supabase には接続しない。
//   node scripts/design-tests/cal-ai-test.js     （THEME=classic で現行・W=390 でスマホ幅）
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
  const out = [];
  const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));
  const ctx = await b.newContext({ viewport: { width: Number(process.env.W) || 1400, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript((classic) => { try { if (classic) localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: false, doc: false })); } catch (e) {} }, process.env.THEME === 'classic');
  const state = { mode: 'disabled', reqs: [] };
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  await ctx.route('**/functions/v1/ai-ocr', async (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    state.reqs.push(body);
    const send = (j) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(j) });
    if (body.action === 'status') return send({ ok: true, ready: state.mode === 'ready', reason: state.mode === 'ready' ? '' : 'disabled' });
    return send({ ok: true, items: [
      { kind: 'partner', name: '年末年始休業', start: '2026-12-29', end: '2027-01-04', country: '', lane: '', amount: '', dl: '', note: '' },
      { kind: 'surcharge', name: 'GRI', start: '2027-01-15', end: '', country: '', lane: 'アジア→北米', amount: 'USD 300/20GP', dl: '', note: '' },
      { kind: 'overseas', name: '春節', start: '2027-02-06', end: '2027-02-12', country: 'CN', lane: '', amount: '', dl: '', note: '' },
      { kind: 'deadline', name: 'CY CUT', start: '2026-12-08', end: '', country: '', lane: '', amount: '', dl: 'cy_cut', note: '12:00' },
    ], unreadable: ['日付のない行'], usage: { model: 'x', input: 1000, output: 200, cacheRead: 0, cacheWrite: 0, total: 1200, usd: 0.01 }, logged: true });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  await p.evaluate(() => {
    window.__ins = []; window.__exist = { h: [{ source_type: 'overseas', country_code: 'CN', company_name: null, event_date: '2027-02-06', name: '春節' }], s: [] };
    const q = (tbl) => { const o = { select() { return o; }, gte() { return o; }, lte() { return Promise.resolve({ data: tbl === 'calendar_holidays' ? window.__exist.h : window.__exist.s, error: null }); }, insert(row) { window.__ins.push({ tbl, row }); return Promise.resolve({ error: null }); } }; return o; };
    const cli = { auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) }, from: q, rpc: async () => ({ data: null, error: { message: 'x' } }) };
    window.cloudGetClient = () => cli; window.SupabaseClient = cli; window.cloudCurrentEmail = () => 'me@example.com';
    window.__toasts = []; const o = window.quoteShowToast; window.quoteShowToast = (m, t, ms) => { window.__toasts.push(String(m)); return o && o(m, t, ms); };
  });

  ok('カレンダーに入口のボタンがある（ログインまで隠す）', await p.evaluate(() => { const b = document.getElementById('calAiBtn'); return !!b && b.hidden; }));
  ok('進行管理の締め切りの欄に入口の部品', /dlai/.test(fs.readFileSync(path.join(root, 'フォワーダー支援/js/quote/ops-progress.js'), 'utf8')));

  await p.evaluate(() => window.calAiOpen()); await p.waitForTimeout(400);
  ok('画面が開く', await p.evaluate(() => !document.getElementById('caiModal').hidden));
  ok('準備中の帯が出る', await p.evaluate(() => !document.getElementById('caiStatus').hidden));
  const TEXT = 'テスト運送株式会社 業務部\n山田 太郎 様\nTEL 03-1234-5678 / yamada@example.com\n誠に勝手ながら 12/29〜1/4 を年末年始休業とさせていただきます。';
  await p.fill('#caiText', TEXT);
  await p.fill('#caiFrom', 'テスト運送');
  await p.click('[data-cai="read"]'); await p.waitForTimeout(500);
  ok('準備中は送らない', !state.reqs.some(r => r.action === 'readDates'));

  state.mode = 'ready'; await p.evaluate(async () => { await window.aiOcrStatus(true); });
  await p.click('[data-cai="read"]'); await p.waitForTimeout(500);
  const pv = await p.evaluate(() => document.querySelector('.confirm-overlay .cai-pv pre')?.textContent || '');
  ok('送る前に伏せた文を見せる（電話・メール・宛名を伏せる）', pv && !/03-1234-5678|yamada@|山田 太郎/.test(pv) && /年末年始休業/.test(pv), pv);
  await p.evaluate(() => document.querySelector('.confirm-overlay .btn-primary').click()); await p.waitForTimeout(400);
  ok('確認のチェックが無いと送らない', !state.reqs.some(r => r.action === 'readDates'));
  await p.click('[data-cai="read"]'); await p.waitForTimeout(500);
  await p.evaluate(() => { document.querySelector('.confirm-overlay .cai-ck2').checked = true; document.querySelector('.confirm-overlay .btn-primary').click(); }); await p.waitForTimeout(900);
  const sent = state.reqs.find(r => r.action === 'readDates');
  ok('readDates を今日の日付つきで送る', sent && /^\d{4}-\d{2}-\d{2}$/.test(sent.today) && /年末年始/.test(sent.text), sent);
  ok('会社名は送らない', sent && !/テスト運送/.test(sent.text), sent && sent.text);

  const st = await p.evaluate(() => window.calAiState().items.map(i => ({ k: i.kind, on: i.on, c: i.company, dup: !!i.dup })));
  ok('4 件を確認画面に', st.length === 4, st);
  ok('協力会社の行に「だれから」の会社名が入る', st[0].c === 'テスト運送' && st[0].on, st[0]);
  ok('登録済み（春節 CN）はチェックを外す', st[2].on === false && st[2].dup, st[2]);
  ok('カレンダーから開いたら締め切りは既定で外す', st[3].on === false, st[3]);
  ok('読み取れなかった部分を出す', await p.evaluate(() => /日付のない行/.test(document.querySelector('.cai-unread')?.textContent || '')));
  ok('使った量を出す', await p.evaluate(() => /トークン/.test(document.querySelector('.cai-cost')?.textContent || '')));
  ok('締め切りの行は「チェックリストから」の理由', await p.evaluate(() => /チェックリスト/.test(document.querySelectorAll('.cai-row')[3].textContent)));
  ok('下の要約は「カレンダーへ 2 件」', await p.evaluate(() => /カレンダーへ 2 件/.test(document.getElementById('caiFoot').textContent)));

  // 会社名を消すと登録できない
  await p.evaluate(() => { const i = document.querySelector('.cai-row[data-i="0"] .cai-f-company'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); });
  ok('協力会社の名前が空なら ⚠', await p.evaluate(() => document.querySelector('.cai-row[data-i="0"]').classList.contains('is-bad')));
  await p.evaluate(() => { const i = document.querySelector('.cai-row[data-i="0"] .cai-f-company'); i.value = 'テスト運送'; i.dispatchEvent(new Event('change', { bubbles: true })); });

  await p.click('[data-cai="save"]'); await p.waitForTimeout(800);
  const ins = await p.evaluate(() => window.__ins);
  const hol = ins.find(x => x.tbl === 'calendar_holidays'), sur = ins.find(x => x.tbl === 'calendar_surcharges');
  ok('休業日を calendar_holidays へ（期間・会社名）', hol && hol.row.source_type === 'partner' && hol.row.company_name === 'テスト運送' && hol.row.end_date === '2027-01-04', hol);
  ok('サーチャージを calendar_surcharges へ（航路・金額）', sur && sur.row.surcharge_name === 'GRI' && sur.row.trade_lane === 'アジア→北米' && sur.row.amount_note === 'USD 300/20GP', sur);
  ok('登録済み・締め切りは送らない（2 件だけ）', ins.length === 2, ins);
  ok('登録後に閉じて知らせる', await p.evaluate(() => document.getElementById('caiModal').hidden && window.__toasts.some(t => /カレンダーに 2 件/.test(t))));

  // 進行管理から開いたとき
  await p.evaluate(() => { window.__dl = null; window.opsDlContext = () => ({ two: true, ro: false, types: [['cy_cut', 'CY カット'], ['etd', 'ETD'], ['free', '自由']], title: 'TEST' }); window.opsApplyDeadlines = (a) => { window.__dl = a; return a.length; }; window.calAiOpen({ target: 'ops' }); });
  await p.waitForTimeout(300);
  ok('進行管理から：会社の欄は出さない', await p.evaluate(() => !document.getElementById('caiFrom')));
  await p.fill('#caiText', 'CY CUT 12/8 12:00');
  await p.click('[data-cai="read"]'); await p.waitForTimeout(500);
  await p.evaluate(() => { document.querySelector('.confirm-overlay .cai-ck2').checked = true; document.querySelector('.confirm-overlay .btn-primary').click(); }); await p.waitForTimeout(900);
  const st2 = await p.evaluate(() => window.calAiState().items.map(i => ({ k: i.kind, on: i.on })));
  ok('進行管理から：締め切りだけ既定で選ぶ', st2[3].on && !st2[0].on && !st2[1].on, st2);
  ok('往復は往路／復路を選べる', await p.evaluate(() => !!document.querySelector('.cai-row[data-i="3"] .cai-f-leg')));
  await p.evaluate(() => { const s = document.querySelector('.cai-row[data-i="3"] .cai-f-leg'); s.value = '1'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.click('[data-cai="save"]'); await p.waitForTimeout(600);
  const dl = await p.evaluate(() => window.__dl);
  ok('締め切りを opsApplyDeadlines へ（種類・日付・復路）', dl && dl.length === 1 && dl[0].dl === 'cy_cut' && dl[0].date === '2026-12-08' && dl[0].g === 1, dl);

  // Esc で閉じる
  await p.evaluate(() => window.calAiOpen()); await p.waitForTimeout(200);
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok('Esc で閉じる', await p.evaluate(() => document.getElementById('caiModal').hidden));
  ok('画面のエラーなし', !errs.length, errs);

  console.log(out.join('\n'));
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log(fail ? `❌ ${fail} FAIL / ${out.length}` : `✅ ${out.length} OK`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
