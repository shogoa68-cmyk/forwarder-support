// 明細テーブルをテキストでコピー（文章／表の形・全体／サブコン／パターン／選んだ行）の確認
//   node scripts/design-tests/table-copy-test.js   （THEME=classic で現行・EDITOR=v1 で旧画面・W=390 でスマホ幅）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html'); r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const v1 = process.env.EDITOR === 'v1', th = process.env.THEME, W = +process.env.W || 1400;
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=${v1 ? 'v1' : 'v2'}${th ? '&theme=' + th : ''}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP', permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('fbFabHintDone_v1', '1'); localStorage.setItem('quoteRemarkSheetSeen_v1', '1'); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => { try { window.qpNewQuote(); } catch (e) {} }); await p.waitForTimeout(1200);
  if (!v1) { await p.evaluate(() => { const b = document.querySelector('[data-e2s="4"]'); b && b.click(); }); await p.waitForTimeout(500); }
  await p.evaluate(() => { window.__fx = window.toJPY; window.toJPY = (a, c) => c === 'USD' ? a * 150 : a; });

  // 準備：A運輸に 3 行（パターン「KOBE→KOLKATA」2 行＋見積書に出さない 1 行）、B海運に 1 行（課税・備考）
  await p.evaluate(() => {
    const set = (id, f, v) => { const e = document.getElementById(`${f}-${id}`); if (!e) return; if (e.type === 'checkbox') e.checked = !!v; else e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
    document.getElementById('qf-ref').value = '05-261201-001';
    const first = [...document.querySelectorAll('#tableBody tr:not([data-virtual])')].filter(t => !t.dataset.type)[0].id.replace('row-', '');
    const data = [['A運輸', '海上運賃20', '2000', '300', 'USD', 'KOBE→KOLKATA', ''], ['A運輸', 'THC 20', '33000', '0', 'JPY', 'KOBE→KOLKATA', ''], ['A運輸', 'LSS 20', '225', '0', 'USD', 'KOBE→KOLKATA', ''], ['B海運', 'TRUCKING', '800', '200', 'JPY', '', '時間指定は別途']];
    let id = first; window.__ids = [];
    data.forEach((d, i) => {
      if (i > 0) id = String(window.addRowAfter(id));
      window.__ids.push(id);
      set(id, 'sv', d[0]); set(id, 'nm', d[1]); set(id, 'pq', '1'); set(id, 'pc', d[4]); set(id, 'bc', d[4]); set(id, 'pp', d[2]); set(id, 'mk', d[3]); set(id, 'pt', d[5]); set(id, 'nt', d[6]);
      set(id, 'un', i < 3 ? "20'GP" : 'JOB');
    });
    window.renderSubconGroups();
  });
  await p.waitForTimeout(400);
  await p.evaluate(() => { const id = window.__ids[2]; document.querySelector('#row-' + id + ' .row-hidequote-btn').click(); const t = document.getElementById('tx-' + window.__ids[3]); if (t && !t.checked) t.click(); });
  await p.waitForTimeout(400);
  const clip = () => p.evaluate(() => navigator.clipboard.readText());

  // ① 「⋯」メニューの入口
  const tb = await p.evaluate(() => [...document.querySelectorAll('#tbMenuMore .tb-menu-item')].map(b => b.textContent.replace(/\s+/g, ' ').trim()).filter(t => /明細を/.test(t)));
  ok('①「⋯」メニューに「明細をテキストでコピー」「明細を表の形でコピー」がある', tb.length === 2 && /テキスト/.test(tb[0]) && /表の形/.test(tb[1]), tb);
  await p.evaluate(() => document.querySelector('#tbMenuMore [onclick*="format:\'text\'"]').click()); await p.waitForTimeout(300);
  let c = await clip();
  console.log(c);
  ok('見出し【明細】＋見積番号・社内用の注意', /^【明細】05-261201-001/.test(c) && /社内用：仕入と利益を含みます/.test(c), c.split('\n').slice(0, 3));
  ok('サブコンの見出し ■ と、パターンの見出し ◆（行数つき）', /■ A運輸/.test(c) && /◆ KOBE→KOLKATA（3行）/.test(c) && /■ B海運/.test(c), c);
  ok('外貨の明細：仕入・乗せ幅・売・小計（円換算）・粗利', c.includes("・海上運賃20　1 × 20'GP　仕入 USD 2,000 ＋300 → 売 USD 2,300　小計 USD 2,300") && /≈¥345,000/.test(c) && /粗利 300/.test(c), c);
  ok('見積書に出さない行は札つきで載せる（合計には入れない旨も書く）', /LSS 20.*［見積書に出さない］/.test(c) && /合計に入れていません/.test(c), c);
  ok('課税の行は ＊・備考は ※', /・TRUCKING＊/.test(c) && /※時間指定は別途/.test(c) && /＊＝課税/.test(c), c);
  // 合計：売 = 2300*150 + 33000 + 1000 = 379,000 / 仕入 = 2000*150 + 33000 + 800 = 333,800
  ok('合計（JPY 換算）：売・仕入・粗利（見積書に出さない行は除く）', /合計（JPY 換算）：売 ¥379,000※・仕入 ¥333,800※・粗利 11\.9%/.test(c), c.split('\n').filter(l => /合計/.test(l)));
  ok('サブコンの見出しに小計（A運輸＝売 ¥378,000）', /■ A運輸.*売 ¥378,000/.test(c), c.split('\n').find(l => /■ A運輸/.test(l)));

  // ② 表の形（タブ区切り）
  await p.evaluate(() => document.querySelector('#tbMenuMore [onclick*="format:\'tsv\'"]').click()); await p.waitForTimeout(300);
  c = await clip();
  const L = c.split('\n'); const hi = L.findIndex(l => l.startsWith('サブコン\t'));
  ok('② 表の形：見出しの行（タブ区切り）', hi > 0 && L[hi].split('\t').includes('仕入単価') && L[hi].split('\t').includes('粗利率'), L[hi]);
  const r1 = (L[hi + 1] || '').split('\t');
  ok('数字はカンマなし（Excel で数として扱える）', r1[0] === 'A運輸' && r1[3] === '海上運賃20' && r1[7] === '2000' && r1[11] === '2300' && r1[14] === '345000', r1);
  ok('明細 4 行＋合計の行', L.slice(hi + 1).filter(Boolean).length === 5 && /^\t\t\t合計/.test(L[L.length - 1]), L.slice(hi));

  // ③ 選んだ行だけ
  await p.evaluate(() => window.quoteTableCopy({ format: 'text', rows: [document.getElementById('row-' + window.__ids[1]), document.getElementById('row-' + window.__ids[3])] })); await p.waitForTimeout(300);
  c = await clip();
  ok('③ 選んだ行だけ（範囲の名前つき）', /【明細：選んだ 2 行】/.test(c) && /THC 20/.test(c) && /TRUCKING/.test(c) && !/海上運賃20/.test(c), c);

  if (!v1) {
    // ④ サブコン見出しの［⋯］
    const openGb = async (sel) => { await p.evaluate(s => { const h = document.querySelector(s); h.querySelector('.gb-more').click(); }, sel); await p.waitForTimeout(200); return p.evaluate(() => [...document.querySelectorAll('#gbMenu .gb-mi')].map(b => b.textContent.trim())); };
    const pickGb = async (re) => { await p.evaluate(src => { const r = new RegExp(src); [...document.querySelectorAll('#gbMenu .gb-mi')].find(b => r.test(b.textContent)).click(); }, re.source); await p.waitForTimeout(300); };
    const sel = '#tableBody tr.subcon-group-header[data-sv-label="B海運"]';
    const m = await openGb(sel);
    ok('④ サブコン見出しの［⋯］に「このサブコンをテキストでコピー」「表の形でコピー」', m.some(t => /このサブコンをテキストでコピー/.test(t)) && m.some(t => /表の形でコピー/.test(t)), m);
    await pickGb(/このサブコンをテキストでコピー/);
    c = await clip();
    ok('そのサブコンの明細だけ', /【明細：B海運】/.test(c) && /TRUCKING/.test(c) && !/A運輸/.test(c), c);
    // パターン見出し
    const pm = await openGb('#tableBody tr.subcon-subgroup-header.is-pattern');
    ok('⑤ パターン見出しの［⋯］に「このパターンをテキストでコピー」', pm.some(t => /このパターンをテキストでコピー/.test(t)), pm);
    await pickGb(/このパターンをテキストでコピー/);
    c = await clip();
    ok('そのパターンの明細だけ', /【明細：A運輸 ／ KOBE→KOLKATA】/.test(c) && /THC 20/.test(c) && !/TRUCKING/.test(c), c);
    // 費用の操作バーの［⋯］
    if (W > 600) {
      const bm = await p.evaluate(async () => { const b = document.getElementById('caMoreBtn'); if (!b) return null; b.click(); await new Promise(r => setTimeout(r, 150)); const t = [...document.querySelectorAll('.ca-menu .ca-mi')].map(x => x.textContent.trim()); document.body.click(); return t; });
      ok('⑥ 費用の操作バーの［⋯］にもコピーがある', bm && bm.some(t => /明細をテキストでコピー/.test(t)) && bm.some(t => /明細を表の形でコピー/.test(t)), bm);
    }
  }
  // 明細が無いとき
  const empty = await p.evaluate(async () => { window.__t = []; const o = window.quoteShowToast; window.quoteShowToast = (m) => window.__t.push(m); await window.quoteTableCopy({ rows: [] }); window.quoteShowToast = o; return window.__t; });
  ok('コピーする明細が無いときは案内', empty.length === 1 && /コピーする明細がありません/.test(empty[0]), empty);
  ok('JS エラーなし', !errs.length, errs);
  console.log(fails ? `FAIL ${fails}` : 'ALL PASS');
  await b.close(); srv.close(); process.exitCode = fails ? 1 : 0;
})();
