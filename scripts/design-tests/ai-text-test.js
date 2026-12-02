// 🤖 文を AI で読む（email-import.js eiAiRead）：読めなかった行だけ／文全体・送る前の伏せ字と確認・結果を確認画面へ
// Edge Function「ai-ocr」は偽物（page.route）。実際の AI・Supabase には接続しない。
//   node scripts/design-tests/ai-text-test.js     （THEME=1 で Industry・W=390 でスマホ幅）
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
  await ctx.addInitScript((theme) => { try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('forwarderTheme_v1', JSON.stringify(theme ? { site: true, doc: true } : { site: false, doc: false })); } catch (e) {} }, !!process.env.THEME);
  const state = { mode: 'disabled', reqs: [] };
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  await ctx.route('**/functions/v1/ai-ocr', async (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    state.reqs.push(body);
    const send = (status, j) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(j) });
    if (body.action === 'status') return send(200, { ok: true, ready: state.mode === 'ready', reason: state.mode === 'ready' ? '' : 'disabled', model: 'claude-opus-5-5' });
    return send(200, { ok: true, rows: [
      { name: '海上運賃', qty: '1', unit: '20GP', ccy: '', price: '1200', amount: '', note: '' },
      { name: 'DOC FEE', qty: '', unit: 'BL', ccy: 'JPY', price: '', amount: '5000', note: '' },
    ], remarks: ['書類代は別途'], unreadable: ['よめない行'], usage: { model: 'claude-opus-5-5', input: 1500, output: 500, cacheRead: 0, cacheWrite: 0, total: 2000, usd: 0.016 }, logged: true });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(900);
  await p.evaluate(() => { window.cloudGetClient = () => ({ auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) }, rpc: async (fn) => fn === 'ai_usage_summary' ? { data: { ok: true, today: { n: 1, usd: 0.01 }, month: { n: 4, usd: 0.12 }, mine: { n: 2, usd: 0.05 }, all: { n: 4, usd: 0.12, rows: 9 }, byAction: {}, byUser: [] }, error: null } : { data: null, error: { message: 'x' } } }); window.__toasts = []; const o = window.quoteShowToast; window.quoteShowToast = (m, t, ms) => { window.__toasts.push(String(m)); return o && o(m, t, ms); }; });

  const TEXT = 'テスト運送株式会社 営業部\n山田 太郎 様\nTEL 03-1234-5678 / yamada@example.com\nhttps://example.com/rate\nTHC ¥34,900 /BL\n海上運賃 1200 per 20GP\n〒100-0001 東京都千代田区';
  const items = () => p.evaluate(() => [...document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')].map(tr => ({ n: tr.querySelector('.ei-name').value, c: tr.querySelector('.ei-ccy').value, p: tr.querySelector('.ei-price').value, f: tr.querySelector('.ei-flags').textContent })));

  // 伏せ字
  const m = await p.evaluate((t) => window.eiAiMask(t), TEXT);
  ok('伏せ字：電話・メール・URL・郵便番号・宛名・社名の行を伏せる', !/03-1234-5678|yamada@|example\.com|100-0001|山田 太郎|テスト運送/.test(m) && /<tel>/.test(m) && /<mail>/.test(m) && /<url>/.test(m), m);
  ok('伏せ字：料金の行（金額・品名）は残す', /THC ¥34,900 \/BL/.test(m) && /海上運賃 1200 per 20GP/.test(m), m);

  await p.evaluate((t) => { window.openEmailImport(); document.getElementById('eiText').value = t; window.eiParse(); }, TEXT); await p.waitForTimeout(300);
  ok('「🤖 AI で読む」ボタンがある', await p.evaluate(() => !!document.querySelector('.ei-parse-bar .ei-ai-btn')));
  ok('読めなかった行の枠に「🤖 この N 行を AI で読む」', await p.evaluate(() => /AI で読む/.test(document.querySelector('#eiReviewWrap .ei-unread .ei-unread-ai')?.textContent || '')));
  let it = await items();
  ok('最初はルールで読めた行だけ', it.length === 1 && it[0].n === 'THC', it);

  // 準備中
  await p.evaluate(() => document.querySelector('#eiReviewWrap .ei-unread-ai').click()); await p.waitForTimeout(500);
  ok('準備中は送らない（確認画面も出さない）', !state.reqs.some(r => r.action === 'readText') && !(await p.evaluate(() => !!document.querySelector('.confirm-overlay'))), state.reqs);

  // 使える状態
  state.mode = 'ready';
  await p.evaluate(async () => { await window.aiOcrStatus(true); });
  await p.evaluate(() => document.querySelector('#eiReviewWrap .ei-unread-ai').click()); await p.waitForTimeout(400);
  const pv = await p.evaluate(() => document.querySelector('.confirm-overlay .ei-ai-preview pre')?.textContent || '');
  ok('料金：送る前の確認に、今月の料金の合計を出す', await p.evaluate(() => /今月 4 回/.test(document.querySelector('.confirm-overlay .ei-ai-cost')?.textContent || '')));
  ok('送る前に、送る文（伏せたもの）を見せる', /海上運賃 1200 per 20GP/.test(pv) && !/THC/.test(pv), pv);
  await p.evaluate(() => document.querySelector('.confirm-overlay .btn-primary').click()); await p.waitForTimeout(400);
  ok('確認にチェックが無いと送らない', !state.reqs.some(r => r.action === 'readText'), state.reqs);
  await p.evaluate(() => document.querySelector('#eiReviewWrap .ei-unread-ai').click()); await p.waitForTimeout(400);
  await p.evaluate(() => { document.querySelector('.confirm-overlay .ei-ai-ck').checked = true; document.querySelector('.confirm-overlay .btn-primary').click(); }); await p.waitForTimeout(800);
  const sent = state.reqs.find(r => r.action === 'readText');
  ok('読めなかった行だけを送る（読めた行・社名は送らない）', sent && /海上運賃/.test(sent.text) && !/THC|テスト運送/.test(sent.text), sent);
  it = await items();
  ok('AI の結果が確認画面に足される（読めた行は残る）', it.length === 3 && it[0].n === 'THC' && it.some(x => x.n === '海上運賃'), it);
  const sea = it.find(x => x.n === '海上運賃') || {};
  ok('料金：読んだあと、その回のトークンと料金を知らせる', await p.evaluate(() => window.__toasts.some(t => /2,000 トークン/.test(t) && /\$0\.016/.test(t))));
  ok('AI の行には「🤖AI」の印', /🤖AI/.test(sea.f || ''), sea);
  ok('通貨の無い行は、通貨を空にして「⚠通貨なし」（JPY と決めつけない）', sea.c === '' && /通貨なし/.test(sea.f), sea);
  const doc = it.find(x => x.n === 'DOC FEE') || {};
  ok('単価が無く金額だけのときは金額を単価に', Number(doc.p) === 5000 && doc.c === 'JPY', doc);
  ok('AI が読めなかった行は、また黄色い枠に出る', await p.evaluate(() => /よめない行/.test(document.querySelector('#eiReviewWrap .ei-unread')?.textContent || '')));
  ok('リマークも候補に入る', await p.evaluate(() => /書類代は別途/.test(document.getElementById('eiReviewWrap').innerHTML)));

  // 文全体
  state.reqs = [];
  await p.evaluate(() => document.querySelector('.ei-parse-bar .ei-ai-btn').click()); await p.waitForTimeout(400);
  await p.evaluate(() => { document.querySelector('.confirm-overlay .ei-ai-ck').checked = true; document.querySelector('.confirm-overlay .btn-primary').click(); }); await p.waitForTimeout(800);
  const sentAll = state.reqs.find(r => r.action === 'readText');
  ok('文全体：伏せた全文を送る', sentAll && /THC/.test(sentAll.text) && /<tel>/.test(sentAll.text) && !/03-1234-5678|yamada@/.test(sentAll.text), sentAll && sentAll.text);
  it = await items();
  ok('文全体：AI の結果で確認画面を作り直す', it.length === 2 && it.every(x => /🤖AI/.test(x.f)), it);
  // AI が読んだ行も、左の元のメールの行とつながる（品名・金額で行を探す）
  const lk = await p.evaluate(() => ({
    ln: [...document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')].map(tr => tr.dataset.ln || ''),
    mk: [...document.querySelectorAll('#eiSrcLines li[data-ln]')].map(li => (li.querySelector('.ei-lk')?.textContent || '')),
  }));
  ok('AI の行：品名・金額が元のメールにある行は、その行番号を持つ（海上運賃＝6 行目）', lk.ln[0] === '5', lk);
  ok('AI の行：元のメールに無い行は、行番号を持たない', lk.ln[1] === '', lk);
  ok('AI の行：左の元のメールに「→ 明細 1」の印', /明細\s*1/.test(lk.mk[5] || ''), lk.mk);
  await p.evaluate(() => document.querySelector('#eiSrcLines li[data-ln="5"]').click()); await p.waitForTimeout(200);
  ok('AI の行：左の行を押すと右の明細が選ばれる', await p.evaluate(() => document.querySelector('#eiReviewWrap .ei-table tbody tr')?.classList.contains('ei-row-sel') || document.activeElement?.closest('tr')?.dataset.ln === '5'));
  // 通貨が空の行は挿入を止める
  await p.evaluate(() => window.eiInsertRows()); await p.waitForTimeout(300);
  let nm0 = await p.evaluate(() => [...document.querySelectorAll('#tableBody input[data-field="nm"]')].map(i => i.value));
  ok('通貨が空の行があると挿入しない（通貨の欄に印）', !nm0.includes('DOC FEE') && await p.evaluate(() => document.querySelectorAll('#eiReviewWrap .ei-ccy.ei-need').length === 1), nm0);
  await p.evaluate(() => { const i = document.querySelector('#eiReviewWrap .ei-ccy.ei-need'); i.value = 'USD'; });
  // 挿入できる
  const before = await p.evaluate(() => document.querySelectorAll('#tableBody tr[id^="row-"], #tableBody tr.data-row').length);
  await p.evaluate(() => window.eiInsertRows && window.eiInsertRows()); await p.waitForTimeout(600);
  const names = await p.evaluate(() => [...document.querySelectorAll('#tableBody input[data-field="nm"]')].map(i => i.value));
  ok('挿入すると見積もりテーブルに入る', names.includes('海上運賃') && names.includes('DOC FEE'), { before, names });
  ok('画面のエラーが出ていない', errs.length === 0, errs);

  await b.close(); srv.close();
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log(out.join('\n')); console.log(`\n${out.length - fail} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
