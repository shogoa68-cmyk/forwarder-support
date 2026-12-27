// 📄 旧フォーマットの見積書から作成（js/quote/old-quote-import.js ＋ ai-ocr.js の target:'oldquote'）：
//   新しい見積を作る画面の入口 → 黒塗りの画面（旧見積の文・塗るから始まる）→ 本物の pdf.js で架空の旧見積 PDF を開いて自動で黒塗り →
//   readOldQuote で送る（偽のサーバー・ページはまとめて 1 回・4 ページまで）→ 頭書きの確認画面 → 見積に入れる（頭書き・ルート・タグ・社内メモ）→
//   いつもの取込の確認画面（売値として・案は 《》 のグループ）→ 挿入すると売単価だけ入る。
//   架空データ・外部接続なし。node scripts/design-tests/old-quote-import-test.js   （W=390 でスマホ幅・PDFJS=<pdfjs-dist/build>）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const pdfjsDir = [process.env.PDFJS, '/tmp/pdfjs/package/build', path.join(root, 'node_modules/pdfjs-dist/build')].find(d => d && fs.existsSync(path.join(d, 'pdf.min.js')));
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=v2`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const SHOTS = process.env.SHOTS || '';   // 画面の写真を置くフォルダ（任意）
  const shot = async (pg, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await pg.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
  const out = []; const ok = (n, c, d) => { const l = (c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)); out.push(l); console.error(l); };

  // 架空の旧フォーマットの見積書（2 ページ）
  const mk = await b.newPage();
  await mk.setContent(`<html><body style="font-family:sans-serif;font-size:14px">
    <h2 style="text-align:center">御 見 積 書</h2>
    <p>株式会社テスト商事 御中　山田 太郎 様</p><p>見積番号：OLD-2025-0042　見積日：2025年3月10日</p>
    <p>積地：東京 → 揚地：ハイフォン　40'HC × 2本　FOB</p>
    <table border="1" cellpadding="4"><tr><th>費目</th><th>単位</th><th>通貨</th><th>単価</th></tr>
      <tr><td>海上運賃</td><td>40HC</td><td>USD</td><td>1,500</td></tr><tr><td>THC</td><td>40HC</td><td>JPY</td><td>49,000</td></tr></table>
    <p>TEL: 03-1234-5678　担当: 鈴木</p>
    <div style="page-break-before:always"><p>備考：本見積の有効期限は 2025年3月31日 まで</p></div></body></html>`);
  const pdfBuf = await mk.pdf({ format: 'A4' });
  await mk.close();

  const W = Number(process.env.W) || 1400;
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1') && !(pdfjsDir && /cdnjs\.cloudflare\.com\/ajax\/libs\/pdf\.js\//.test(u.href)), r => r.abort());
  if (pdfjsDir) await ctx.route(/cdnjs\.cloudflare\.com\/ajax\/libs\/pdf\.js\//, r => { const f = path.join(pdfjsDir, r.request().url().split('/').pop()); return fs.existsSync(f) ? r.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(f) }) : r.abort(); });
  const reqs = [];
  const QUOTE = {
    head: { refNo: 'OLD-2025-0042', date: '2025-03-10', validUntil: '2025-03-31', subject: 'ハイフォン向け 海上輸送', customer: '', person: '' },
    route: { incoterms: 'FOB', incotermsPlace: '', direction: 'export', mode: 'fcl', pol: 'TOKYO', polCountry: 'JP', via: '', pod: 'HAIPHONG', podCountry: 'VN', carrier: '',
      pickups: [], deliveries: [], cargo: '', hs: '', hazmat: '', containers: [{ type: '40HC', count: '2' }], packages: [], totals: { pieces: '', kg: '', cbm: '' }, requests: [], notes: ['フリータイム 7 日'], unclear: ['揚げ港の国は推測'] },
    rows: [
      { name: '海上運賃', qty: '2', unit: '40HC', ccy: 'USD', price: '1500', amount: '', note: '', basis: 'amount', ifRequired: false, pct: '', pctOf: '', pattern: 'A案' },
      { name: 'THC', qty: '2', unit: '40HC', ccy: 'JPY', price: '49000', amount: '', note: '', basis: 'amount', ifRequired: false, pct: '', pctOf: '', pattern: 'A案' },
      { name: '通関料', qty: '1', unit: '件', ccy: 'JPY', price: '11800', amount: '', note: '', basis: 'amount', ifRequired: false, pct: '', pctOf: '', pattern: 'B案' },
    ],
    remarks: ['本見積の有効期限は 2025年3月31日 まで'], unreadable: ['手書きのメモ'],
  };
  await ctx.route('**/functions/v1/ai-ocr', async (r) => {
    const body = JSON.parse(r.request().postData() || '{}'); reqs.push(body);
    const send = (j) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(j) });
    if (body.action === 'status') return send({ ok: true, ready: true, reason: '', model: 'claude-opus-5-5' });
    if (body.action === 'readOldQuote') return send({ ok: true, quote: QUOTE, usage: { model: 'claude-opus-5-5', input: 9000, output: 1500, total: 10500, usd: 0.066 }, logged: true });
    return send({ ok: false, error: 'bad_action', message: 'x' });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  p.setDefaultTimeout(15000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => { window.cloudGetClient = () => ({ auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) }, rpc: async () => ({ data: null, error: { message: 'x' } }), from: (tb) => { if (tb === 'import_rule_sets') { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: window.__oqStore ? { rules: window.__oqStore } : null, error: null }), upsert: async (row) => { window.__oqUps = (window.__oqUps || 0) + 1; window.__oqStore = row.rules; return { error: null }; } }; return q; } const q = { select: () => q, eq: () => q, order: () => q, limit: () => q, in: () => q, maybeSingle: async () => ({ data: null, error: null }), then: (f) => Promise.resolve({ data: [], error: null }).then(f) }; return q; } });
    // チームでためた旧見積の読み取りルール（架空）：通関料 → 輸出通関料
    window.__oqStore = { v: 2, aliases: [{ from: '通関料', to: '輸出通関料', cat: '', n: 0 }, { from: 'B/L FEE', to: 'B/L 発行料', unit: 'BL', n: 3 }], ignore: [{ key: '小計9', shape: '小計\t9' }], ok: [] }; window.__toasts = []; const o = window.quoteShowToast; window.quoteShowToast = (m, t, ms) => { window.__toasts.push(String(m)); return o && o(m, t, ms); }; });

  // ① 入口（新しい見積を作る画面）
  await p.evaluate(() => window.qpNewQuoteChoose && window.qpNewQuoteChoose()); await p.waitForTimeout(400);
  await shot(p, '1-入口');
  ok('新しい見積を作る画面に「📄 旧フォーマットの見積書から作成」', await p.evaluate(() => { const c = document.querySelector('#nqOverlay [data-nq="oldpdf"]'); return !!(c && c.getClientRects().length && /旧フォーマット/.test(c.textContent)); }));
  if (W > 700) ok('PC：入口のカードは 2 列', await p.evaluate(() => getComputedStyle(document.querySelector('#nqOverlay .nq-cards')).gridTemplateColumns.split(' ').length === 2));
  await p.evaluate(() => { window.__newN = 0; const o = window.qpNewQuote; window.qpNewQuote = function () { window.__newN++; return o && o.apply(this, arguments); }; document.querySelector('#nqOverlay [data-nq="oldpdf"]').click(); });
  await p.waitForTimeout(800);
  const op = await p.evaluate(() => ({ open: document.getElementById('aoModal')?.classList.contains('open'), title: document.getElementById('aoTitle').textContent, sub: document.getElementById('aoSub').textContent,
    ck: [...document.querySelectorAll('#aoModal .ao-ck-t')].map(x => x.textContent), tool: document.querySelector('#aoModal .ao-tool[aria-pressed="true"]')?.dataset.t, newN: window.__newN }));
  ok('押すと空の見積を開き（1 回だけ）、黒塗りの画面が「旧フォーマットの見積書」で開く', op.open && /旧フォーマットの見積書/.test(op.title) && op.newN === 1, op);
  ok('確認の 3 つが旧見積の文（お客様名・自社の担当・過去の見積を送ってよいか）', /お客様の会社名/.test(op.ck[0]) && /自社の担当者名/.test(op.ck[1]) && /過去の見積書/.test(op.ck[2]), op.ck);
  ok('ページ全体を読むので「黒く塗る」から始まる', op.tool === 'black', op.tool);

  // ② 本物の pdf.js で開く（自動で黒塗り）→ 送る
  if (!pdfjsDir) { out.push('SKIP 本物の pdf.js が見つからないため、PDF を開く試験は飛ばしました（PDFJS=<pdfjs-dist/build>）'); await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 1100; window.aiOcrDebug.setCanvas(c); }); }
  else {
    await p.waitForFunction(() => !!window.pdfjsLib, null, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async (b64) => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const inp = document.getElementById('aoFile'); const dt = new DataTransfer(); dt.items.add(new File([bin], 'old.pdf', { type: 'application/pdf' })); inp.files = dt.files; inp.dispatchEvent(new Event('change'));
      for (let i = 0; i < 100 && !(window.aiOcrDebug.auto() && document.getElementById('aoCanvas').width > 10 && !document.getElementById('aoEdit').hidden); i++) await new Promise(r => setTimeout(r, 100));
      return { kinds: [...new Set((window.aiOcrDebug.auto() || []).map(a => a.kind))], texts: (window.aiOcrDebug.auto() || []).map(a => a.text).join(' | '), pager: !document.getElementById('aoPager').hidden };
    }, pdfBuf.toString('base64'));
    ok('PDF：お客様の社名（御中）・担当者（様）・電話は自動で黒く塗る', /株式会社テスト商事/.test(r.texts) && /山田 太郎 様/.test(r.texts) && r.kinds.includes('tel'), r);
    ok('PDF：料金の表・港・見積の見出しは塗らない', !/海上運賃|49,000|1,500|ハイフォン|御 見 積/.test(r.texts), r.texts);
    // 2 ページ目も開いて送る
    await p.evaluate(async () => { document.querySelector('#aoModal [data-ao="next"]').click(); for (let i = 0; i < 50 && !/2/.test(document.getElementById('aoPageNo').textContent); i++) await new Promise(r => setTimeout(r, 100)); await new Promise(r => setTimeout(r, 300)); });
  }
  await p.evaluate(() => { document.querySelector('#aoModal [data-ao="prev"]') && document.querySelector('#aoModal [data-ao="prev"]').click(); }); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelectorAll('#aoModal .ao-ck').forEach(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }));
  await shot(p, '2-黒塗り');
  ok('3 つの確認にチェックすると送れる', await p.evaluate(() => !document.getElementById('aoSend').disabled));
  await p.evaluate(() => document.getElementById('aoSend').click()); await p.waitForTimeout(1200);
  const sent = reqs.filter(x => x.action === 'readOldQuote');
  ok('読み取りルール：ためた言い換え・明細ではない行を AI にも渡す（よく使うものから）', sent[0] && sent[0].hints && sent[0].hints.aliases[0].from === 'B/L FEE' && sent[0].hints.aliases.some(a => a.from === '通関料' && a.to === '輸出通関料') && sent[0].hints.ignore[0] === '小計', sent[0] && sent[0].hints);
  ok('送るのは action=readOldQuote を 1 回だけ（ページはまとめて images に）', sent.length === 1 && Array.isArray(sent[0].images) && sent[0].images.length === (pdfjsDir ? 2 : 1) && sent[0].images.every(i => i.mediaType === 'image/jpeg' && i.image.length > 100), sent.map(s => ({ n: (s.images || []).length })));
  ok('読み取りの画面は閉じ、頭書きの確認画面が開く', await p.evaluate(() => !document.getElementById('aoModal').classList.contains('open') && document.getElementById('oqModal') && !document.getElementById('oqModal').hidden));

  // ③ 確認画面
  await p.evaluate(() => { const c = document.getElementById('oqCustomer'); c.blur(); }); await shot(p, '3-頭書きの確認');
  const rv = await p.evaluate(() => ({ ref: document.getElementById('oqRef').value, date: document.getElementById('oqDate').value, valid: document.getElementById('oqValid').value, subj: document.getElementById('oqSubject').value,
    cust: document.getElementById('oqCustomer').value, list: document.getElementById('oqCustomer').getAttribute('list'), body: document.getElementById('oqBody').textContent, sell: document.getElementById('oqSell').checked }));
  ok('確認画面：番号・見積日・有効期限・案件名が入っている', rv.ref === 'OLD-2025-0042' && rv.date === '2025-03-10' && rv.valid === '2025-03-31' && rv.subj === 'ハイフォン向け 海上輸送', rv);
  ok('確認画面：お客様は空（塗ったため）・マスターの候補から選べる', rv.cust === '' && rv.list === 'custSuggestions', rv);
  ok('確認画面：ルート（FOB・TOKYO・HAIPHONG・40HC×2）と明細 3 行・案の名前・読みにくい行・はっきりしないこと・料金の目安', /FOB/.test(rv.body) && /TOKYO/.test(rv.body) && /HAIPHONG/.test(rv.body) && /40HC×2/.test(rv.body) && /明細 3 行/.test(rv.body) && /A案・B案/.test(rv.body) && /手書きのメモ/.test(rv.body) && /揚げ港の国は推測/.test(rv.body) && /10,500 トークン/.test(rv.body), rv.body);
  ok('確認画面：「単価を売値として入れる」は最初からオン・タグの案内', rv.sell && /旧フォーマット取込/.test(rv.body), rv);
  if (W <= 600) ok('スマホ：入力欄は 1 列で横にはみ出さない', await p.evaluate(() => { const g = document.querySelector('#oqModal .oq-grid'); const box = document.querySelector('#oqModal .oq-box'); return getComputedStyle(g).gridTemplateColumns.split(' ').length === 1 && box.scrollWidth <= box.clientWidth + 1; }));

  // ④ 見積に入れる
  await p.evaluate(() => { const c = document.getElementById('oqCustomer'); c.value = 'テスト商事'; c.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('oqApply').click(); });
  await p.waitForTimeout(1200);
  const f = await p.evaluate(() => ({ recv: document.getElementById('qf-received').value, status: document.getElementById('qf-status').value, fp: document.getElementById('qf-first-presented').value,
    stBtn: document.querySelector('#qf-status-btns .qf-status-btn.active')?.dataset.status || '', vers: document.getElementById('qf-versions')?.value || '', respHint: (h => h && !h.hidden ? h.textContent : '')(document.getElementById('ciRespHint')), cust: document.getElementById('qf-customer').value, ref: document.getElementById('qf-ref').value, date: document.getElementById('qf-date').value, valid: document.getElementById('qf-valid-until').value,
    name: document.getElementById('qf-case-name').value, inco: document.getElementById('cond-incoterms').value, pol: document.getElementById('z2Pol').value, pod: document.getElementById('z2Pod').value,
    cont: window.getContainerEntries().filter(e => e.count > 0).map(e => e.type + '×' + e.count), tags: document.getElementById('qf-tags-data').value, memo: document.getElementById('qf-memo').value,
    oq: document.getElementById('oqModal').hidden, ei: document.getElementById('emailImportModal')?.classList.contains('open') }));
  ok('入れる：お客様・番号・見積日・有効期限・案件名', f.cust === 'テスト商事' && f.ref === 'OLD-2025-0042' && f.date === '2025-03-10' && f.valid === '2025-03-31' && f.name === 'ハイフォン向け 海上輸送', f);
  ok('入れる：依頼受信日は見積書の発行日（今日の自動の日付を上書き）', f.recv === '2025-03-10', f.recv);
  ok('入れる：ステータスは提示済み（ボタンも点く）', f.status === '提示済み' && f.stBtn === '提示済み', f);
  ok('入れる：初めて提示した日は見積書の発行日', (() => { const d = new Date(f.fp); return !isNaN(d) && d.getFullYear() === 2025 && d.getMonth() === 2 && d.getDate() === 10; })(), f.fp);
  ok('入れる：提示の版（履歴）は記録しない・「⏱ 受信から」の目安は出さない', !/"v"\s*:/.test(f.vers) && !f.respHint, f);
  ok('入れる：貿易条件・港・コンテナ（依頼の文と同じ入れ方）', /^FOB/.test(f.inco) && f.pol === 'TOKYO' && f.pod === 'HAIPHONG' && f.cont.join() === "40'HQ×2", f);
  ok('入れる：案件タグ「旧フォーマット取込」・前提は社内メモへ', /旧フォーマット取込/.test(f.tags) && /【旧フォーマットの見積書から】/.test(f.memo) && /フリータイム 7 日/.test(f.memo), f);
  ok('入れる：確認画面は閉じ、明細はいつもの取込の確認画面へ', f.oq && f.ei, f);
  const ei = await p.evaluate(() => ({ sell: document.getElementById('eiSellMode')?.checked, rows: [...document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')].filter(tr => tr.querySelector('.ei-name')).map(tr => [tr.querySelector('.ei-name').value, tr.querySelector('.ei-price')?.value, tr.querySelector('.ei-ccy')?.value, tr.querySelector('.ei-group')?.value]) }));
  await shot(p, '4-明細の確認');
  ok('取込の確認画面：「単価を売値として取り込む」がオン', ei.sell === true, ei);
  ok('取込の確認画面：3 行・単価・通貨・案はグループ（A案・B案）', ei.rows.length === 3 && ei.rows[0][1] === '1500' && ei.rows[0][2] === 'USD' && ei.rows[0][3] === 'A案' && ei.rows[2][3] === 'B案', ei.rows);
  const oqc = await p.evaluate(() => { const box = document.getElementById('emailImportBox'); return { oq: box.classList.contains('ei-oq-ctx'), sv: box.classList.contains('ei-sv-ctx'), rate: !!document.querySelector('#eiReviewWrap .ei-table.ei-has-rate'),
    svs: [...document.querySelectorAll('#eiReviewWrap .ei-sv')].map(x => x.value), learn: getComputedStyle(document.querySelector('#emailImportBox .ei-act-learn')).display !== 'none', rules: document.getElementById('eiRulesBtn')?.textContent, chip: document.getElementById('eiSvChip')?.textContent,
    sellVis: !!document.querySelector('#emailImportBox .ei-sellmode-label') && getComputedStyle(document.querySelector('#emailImportBox .ei-sellmode-label')).display !== 'none' }; });
  ok('取込の確認画面：旧見積用のルールつき（✅❌・［🧠 覚える］・ルールのボタン・札）。サブコン欄は空のまま', oqc.oq && !oqc.sv && oqc.rate && oqc.svs.every(v => v === '') && oqc.learn && /旧見積 の読み取りルール 3件/.test(oqc.rules) && /旧フォーマット/.test(oqc.chip), oqc);
  ok('取込の確認画面：ためた言い換えが効く（通関料 → 輸出通関料）', ei.rows[2][0] === '輸出通関料', ei.rows);
  await p.evaluate(() => window.eiToggleRules(true)); await p.waitForTimeout(300);
  await shot(p, '5-旧見積の読み取りルール');
  ok('ルールの引き出し：言い換えの一覧（直す・外す）が出る', await p.evaluate(() => { const rows = [...document.querySelectorAll('#eiSvCtx .ei-oq-rules .ir-row .ir-from')].map(x => x.value); return rows.includes('通関料') && rows.includes('B/L FEE') && !!document.querySelector('#eiSvCtx .ir-save'); }));
  await p.evaluate(() => window.eiToggleRules(false));
  // THC の品名を直して挿入 → 旧見積のルールとして自動で覚える
  await p.evaluate(() => { const tr = [...document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')].find(x => x.querySelector('.ei-name')?.value === 'THC'); const n = tr.querySelector('.ei-name'); n.value = 'THC（ターミナル費）'; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true })); window.__oqUps = 0;
    // 単位も直す：THC は 40HC（マスターに無い書き方）→ 40'HQ、輸出通関料は 件（マスターの単位）→ BL（読み違いの直し）
    const setU = (r, v) => { const u = r.querySelector('.ei-unit'); u.value = v; u.dispatchEvent(new Event('input', { bubbles: true })); u.dispatchEvent(new Event('change', { bubbles: true })); };
    setU(tr, "40'HQ");
    const tr3 = [...document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')].find(x => x.querySelector('.ei-name')?.value === '輸出通関料'); setU(tr3, 'BL');
    window.__ua = []; window.synAddAlias = async (f, a, c) => { window.__ua.push([f, a, c]); };
    window.__unitKnown = ['40HC', "40'HQ", '件', 'BL'].map(u => [u, [...document.querySelectorAll('#unit-list option')].some(o => o.value === u)]); });
  const offers = await p.evaluate(() => window.eiUnitAliasOffers());
  ok('単位：マスターに無い書き方（40HC）を、直したマスターの単位（40\'HQ）の別名の候補にする。マスターの単位どうしの直し（件→BL）は候補にしない', offers.length === 1 && offers[0].from === '40HC' && offers[0].to === "40'HQ", { offers, known: await p.evaluate(() => window.__unitKnown) });
  // 挿入すると売単価だけ入る
  await p.evaluate(() => { const b = [...document.querySelectorAll('#emailImportModal button')].find(x => /挿入/.test(x.textContent) && x.offsetParent && !/新規/.test(x.textContent)); window.__insBtn = b ? b.textContent.trim() : ''; b && b.click(); });
  await p.waitForTimeout(1000);
  const ins = await p.evaluate(() => [...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')].map(tr => { const g = (k) => { const el = tr.querySelector('[data-field="' + k + '"]'); return el ? el.value : null; }; return { nm: g('nm'), pp: g('pp'), bp: g('bp') }; }).filter(x => x.nm));
  ok('挿入：明細 3 行が入り、仕入は空・売単価に見積書の単価', ins.length >= 3 && ins.some(x => x.nm === '海上運賃' && x.bp === '1500' && !x.pp), { btn: await p.evaluate(() => window.__insBtn), ins });
  await p.waitForTimeout(900);
  const dlg = await p.evaluate(() => { const d = document.querySelector('.confirm-overlay .confirm-dialog'); return d ? { title: d.querySelector('.confirm-title')?.textContent, items: [...d.querySelectorAll('.ei-ua-item')].map(x => x.textContent) } : null; });
  await shot(p, '8-単位の別名を聞く');
  ok('挿入のあと「直した単位を、単位マスターの別名にしますか？」と聞く', dlg && /単位マスターの別名/.test(dlg.title) && dlg.items.length === 1 && /40HC/.test(dlg.items[0]) && /40'HQ/.test(dlg.items[0]), dlg);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(x => /別名にする|別名を申請/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(400);
  ok('自動で覚えたお知らせに、ルールの名前（旧フォーマットの見積書）が出る', await p.evaluate(() => window.__toasts.some(x => /「旧フォーマットの見積書」のルールとして自動で覚えました/.test(x)) && !window.__toasts.some(x => /null/.test(x))), await p.evaluate(() => window.__toasts.filter(x => /覚え/.test(x))));
  ok('「別名にする」で単位マスターに別名を足す（synAddAlias）', await p.evaluate(() => JSON.stringify(window.__ua) === JSON.stringify([['un', '40HC', "40'HQ"]])), await p.evaluate(() => window.__ua));
  const learned = await p.evaluate(() => ({ ups: window.__oqUps, al: (window.__oqStore.aliases || []).map(a => a.from + '>' + a.to + ':' + (a.n || 0)) }));
  ok('挿入：直した品名を旧見積のルールとして自動で覚える（表 import_rule_sets へ・使った回数も数える）', learned.ups >= 1 && learned.al.includes('THC>THC（ターミナル費）:0') && learned.al.some(a => /^通関料>輸出通関料:1$/.test(a)), learned);
  ok('ページのエラーなし', errs.length === 0, errs);

  // 📝 依頼の中身だけ（料金を読まない）
  reqs.length = 0;
  await ctx.unroute('**/functions/v1/ai-ocr');
  await ctx.route('**/functions/v1/ai-ocr', (r) => { const body = JSON.parse(r.request().postData() || '{}'); reqs.push(body); const send = (j) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(j) });
    if (body.action === 'status') return send({ ok: true, ready: true, reason: '', model: 'claude-opus-5-5' });
    if (body.action === 'readOldQuote') return send({ ok: true, brief: !!body.noRates, quote: Object.assign({}, QUOTE, { rows: body.noRates ? [] : QUOTE.rows }), usage: { model: 'claude-sonnet-5-5', input: 7000, output: 300, total: 7300, usd: 0.026 }, logged: true });
    return send({ ok: false, error: 'bad_action', message: 'x' }); });
  await p.evaluate(() => { const m = document.getElementById('emailImportModal'); if (m && m.classList.contains('open') && typeof window.closeEmailImport === 'function') window.closeEmailImport(); });
  await p.evaluate(() => window.oldQuoteImportOpen({ fromNew: true })); await p.waitForTimeout(600);
  const md0 = await p.evaluate(() => { const b = document.getElementById('aoOqMode'); return { vis: !!b && !b.hidden, on: b && b.querySelector('.is-on')?.dataset.m, note: document.getElementById('aoOqNote')?.textContent }; });
  ok('読み方の切り替え［料金も読む｜依頼の中身だけ］が出る（はじめは料金も読む）', md0.vis && md0.on === 'rates' && /料金の明細まで/.test(md0.note), md0);
  await p.evaluate(() => document.querySelector('#aoModal [data-ao="oqmode"][data-m="brief"]').click());
  const md1 = await p.evaluate(() => ({ on: document.querySelector('#aoOqMode .is-on')?.dataset.m, saved: localStorage.getItem('oqReadMode_v1'), note: document.getElementById('aoOqNote').textContent }));
  ok('「依頼の中身だけ」を選ぶと覚え、費用の目安が変わる', md1.on === 'brief' && md1.saved === 'brief' && /料金の表は読まない/.test(md1.note), md1);
  await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 1100; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 800, 1100); x.fillStyle = '#333'; x.font = '28px sans-serif'; x.fillText('御 見 積 書（旧フォーマット・架空）', 160, 120); window.aiOcrDebug.setCanvas(c); document.querySelectorAll('#aoModal .ao-ck').forEach(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); });
  await p.waitForTimeout(300);
  await p.evaluate(() => { const m = document.getElementById('aoOqMode'); m && m.scrollIntoView({ block: 'center' }); });
  await shot(p, '9-依頼の中身だけ');
  await p.evaluate(() => document.getElementById('aoSend').click());
  await p.waitForTimeout(1200);
  const bs = reqs.filter(x => x.action === 'readOldQuote');
  ok('依頼の中身だけ：noRates を付けて送り、料金の言い換えルールは渡さない', bs.length === 1 && bs[0].noRates === true && !bs[0].hints, bs.map(x => ({ n: x.noRates, h: !!x.hints })));
  const bv = await p.evaluate(() => ({ open: !document.getElementById('oqModal').hidden, body: document.getElementById('oqBody').textContent, btn: document.getElementById('oqApply').textContent, sell: !!document.getElementById('oqSell') }));
  ok('依頼の中身だけ：確認画面は「料金は読んでいません」・ボタンは［見積に入れる］・売値のチェックは無い', bv.open && /料金の表は読んでいません/.test(bv.body) && /料金なし/.test(bv.body) && /^見積に入れる/.test(bv.btn) && !bv.sell, bv);
  await p.evaluate(() => document.getElementById('oqApply').click()); await p.waitForTimeout(900);
  const bf = await p.evaluate(() => ({ tags: document.getElementById('qf-tags-data').value, memo: document.getElementById('qf-memo').value, ei: document.getElementById('emailImportModal')?.classList.contains('open') }));
  ok('依頼の中身だけ：札「旧フォーマット取込」「料金なし」・リマークは社内メモへ・明細の確認画面は出さない', /旧フォーマット取込/.test(bf.tags) && /料金なし/.test(bf.tags) && /【旧フォーマットの見積書のリマーク】/.test(bf.memo) && /2025年3月31日/.test(bf.memo) && !bf.ei, bf);
  await p.evaluate(() => localStorage.removeItem('oqReadMode_v1'));

  // 使える状態でないと送れない・サーバーが古いときの案内
  await p.evaluate(() => window.oldQuoteImportOpen({ fromNew: true })); await p.waitForTimeout(500);
  reqs.length = 0;
  await ctx.unroute('**/functions/v1/ai-ocr');
  await ctx.route('**/functions/v1/ai-ocr', (r) => { const body = JSON.parse(r.request().postData() || '{}'); reqs.push(body); r.fulfill({ status: body.action === 'status' ? 200 : 400, contentType: 'application/json', body: JSON.stringify(body.action === 'status' ? { ok: true, ready: true } : { ok: false, error: 'bad_action', message: '使えない操作です' }) }); });
  await p.evaluate(async () => { await window.aiOcrStatus(true); const c = document.createElement('canvas'); c.width = 800; c.height = 1100; window.aiOcrDebug.setCanvas(c); document.querySelectorAll('#aoModal .ao-ck').forEach(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); window.__toasts = []; document.getElementById('aoSend').click(); });
  await p.waitForTimeout(800);
  ok('サーバーの部品が古いときは「ai-ocr を入れ直す」案内・画面は開いたまま', await p.evaluate(() => document.getElementById('aoModal').classList.contains('open') && window.__toasts.some(t => /ai-ocr を入れ直す/.test(t))));
  await p.evaluate(() => window.aiOcrClose());
  await p.evaluate(() => window.aiOcrOpen('')); await p.waitForTimeout(300);
  ok('ふつうの「📷 画像を AI で読む」に戻すと、題・確認の文・道具も元どおり', await p.evaluate(() => /画像を AI で読む/.test(document.getElementById('aoTitle').textContent) && /宛先・差出人/.test(document.querySelector('#aoModal .ao-ck-t').textContent) && document.querySelector('#aoModal .ao-tool[aria-pressed="true"]').dataset.t === 'crop'));

  await b.close(); srv.close();
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log(out.join('\n'));
  console.log((fail ? '❌ ' : '✅ ') + (out.length - fail) + ' / ' + out.length + (W !== 1400 ? '（W=' + W + '）' : ''));
  process.exit(fail ? 1 : 0);
})();
