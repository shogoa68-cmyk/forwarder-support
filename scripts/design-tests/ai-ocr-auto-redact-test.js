// 🤖 AI に送る前の自動黒塗り（js/quote/ai-ocr.js findSensitive／scanLine・2026-12）
//   文字の入った PDF を本物の pdf.js で開き、社名・人名・連絡先・住所・番号が自動で塗られ、料金の行は塗られないことを確かめる。
//   PDF はこの試験の中で Chromium の page.pdf() で作る。pdf.js は手元の pdfjs-dist 3.11.174 の build フォルダを PDFJS=<dir> で渡す
//   （無ければ /tmp/pdfjs/package/build・node_modules/pdfjs-dist/build を探す。見つからなければ本物の pdf.js の試験は飛ばす）
//   node scripts/design-tests/ai-ocr-auto-redact-test.js   （THEME=1 で Industry・W=390 でスマホ幅）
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
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const out = [];
  const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));

  // 試験用の見積書 PDF（文字入り）
  const mk = await (await b.newContext()).newPage();
  await mk.setContent(`<html><body style="font-family:sans-serif;font-size:14px;padding:30px">
    <h1>御見積書</h1>
    <p>株式会社テスト物流 御中</p><p>山田 太郎 様</p>
    <p>見積番号: Q-2026-0123</p>
    <p>〒105-0001 東京都港区虎ノ門1-2-3</p>
    <p>TEL: 03-1234-5678　FAX 03-1234-5679</p>
    <p>Email: taro@example.co.jp　https://example.co.jp/q</p>
    <p>ABC Logistics Co., Ltd.</p>
    <p>お客様各位　仕様は別紙のとおり</p>
    <table border="1" cellpadding="4"><tr><th>項目</th><th>通貨</th><th>単価</th></tr>
      <tr><td>OCEAN FREIGHT</td><td>USD</td><td>1,200</td></tr><tr><td>THC</td><td>JPY</td><td>34,900</td></tr></table>
    <p>担当: 鈴木</p></body></html>`);
  const pdfBuf = await mk.pdf({ format: 'A4' });
  await mk.context().close();

  const W = Number(process.env.W) || 1400;
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript((theme) => { try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('forwarderTheme_v1', JSON.stringify(theme ? { site: true, doc: true } : { site: false, doc: false })); } catch (e) {} }, !!process.env.THEME);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1') && !(pdfjsDir && /cdnjs\.cloudflare\.com\/ajax\/libs\/pdf\.js\//.test(u.href)), r => r.abort());
  if (pdfjsDir) await ctx.route(/cdnjs\.cloudflare\.com\/ajax\/libs\/pdf\.js\//, r => { const f = path.join(pdfjsDir, r.request().url().split('/').pop()); return fs.existsSync(f) ? r.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(f) }) : r.abort(); });
  await ctx.route('**/functions/v1/ai-ocr', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ready: false, reason: 'disabled' }) }));
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.setDefaultTimeout(15000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(600);
  await p.evaluate(() => { window.cloudGetClient = () => ({ auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) }, rpc: async () => ({ data: null, error: { message: 'x' } }) }); });

  // ---- 1 行の文字から探す（scanLine）----
  await p.evaluate(() => window.aiOcrOpen(''));
  const sc = await p.evaluate(() => {
    const f = (t) => window.aiOcrDebug.scanLine(t).map(m => m.kind + ':' + t.slice(m.s, m.e));
    return {
      tel: f('TEL: 03-1234-5678'), bare: f('お問合せ 06-6123-4567 まで'), mail: f('mail a.b@ex.co.jp'), co: f('株式会社テスト物流 御中'),
      en: f('From ABC Logistics Co., Ltd.'), hon: f('山田太郎様'), hon2: f('担当：ABC 山田 太郎 様'), shiyou: f('仕様は同様です お客様各位'), no: f('見積番号：Q-2026-0123'),
      addr: f('東京都港区虎ノ門1-2-3 5F'), price: f('OCEAN FREIGHT USD 1,200 / THC JPY 34,900'), zip: f('〒105-0001'),
    };
  });
  ok('電話：TEL の後ろの番号だけ', JSON.stringify(sc.tel) === '["tel:03-1234-5678"]', sc.tel);
  ok('電話：見出しの無い番号も', JSON.stringify(sc.bare) === '["tel:06-6123-4567"]', sc.bare);
  ok('メールアドレス', JSON.stringify(sc.mail) === '["mail:a.b@ex.co.jp"]', sc.mail);
  ok('社名（株式会社〜）と御中', sc.co.length === 1 && /株式会社テスト物流/.test(sc.co[0]), sc.co);
  ok('英語の社名（Co., Ltd.）', sc.en.some(x => /ABC Logistics Co\., Ltd/.test(x)), sc.en);
  ok('人名＋様', JSON.stringify(sc.hon) === '["hon:山田太郎様"]', sc.hon);
  ok('人名＋様（姓と名の間に空白があっても名前ごと）', sc.hon2.some(x => /山田 太郎 様/.test(x)), sc.hon2);
  ok('「仕様」「同様」「お客様」は塗らない', sc.shiyou.length === 0, sc.shiyou);
  ok('見積番号は番号の部分だけ', JSON.stringify(sc.no) === '["no:Q-2026-0123"]', sc.no);
  ok('住所（都道府県＋市区町村〜）', sc.addr.length === 1 && /^addr:東京都港区虎ノ門1-2-3/.test(sc.addr[0]), sc.addr);
  ok('郵便番号', JSON.stringify(sc.zip) === '["zip:〒105-0001"]', sc.zip);
  ok('料金の行は塗らない', sc.price.length === 0, sc.price);
  const kn = await p.evaluate(() => { const i = document.getElementById('qf-customer'); const old = i ? i.value : ''; if (i) i.value = 'ゼットロジ'; const r = window.aiOcrDebug.scanLine('宛先 ゼットロジ 東京支店').map(m => m.kind); if (i) i.value = old; return r; });
  ok('アプリが知っている社名（いまの案件のお客様）も塗る', kn.includes('co'), kn);

  // ---- 本物の pdf.js で文字入り PDF を開く ----
  if (!pdfjsDir) { out.push('SKIP 本物の pdf.js が見つからないため、PDF を開く試験は飛ばしました（PDFJS=<pdfjs-dist/build> を渡してください）'); }
  else {
    await p.waitForFunction(() => !!window.pdfjsLib, null, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async (b64) => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const f = new File([bin], 'q.pdf', { type: 'application/pdf' });
      const inp = document.getElementById('aoFile'); const dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files; inp.dispatchEvent(new Event('change'));
      for (let i = 0; i < 100 && !(window.aiOcrDebug.auto() && document.getElementById('aoCanvas').width > 10 && !document.getElementById('aoEdit').hidden); i++) await new Promise(r => setTimeout(r, 100));
      const auto = window.aiOcrDebug.auto() || [];
      const mid = (a) => [Math.round(a.x + a.w / 2), Math.round(a.y + a.h / 2)];
      const px = (a) => window.aiOcrDebug.pixel(...mid(a)).slice(0, 3).join();
      return { auto, blacks: auto.map(px), panel: document.getElementById('aoAuto').textContent };
    }, pdfBuf.toString('base64'));
    const kinds = new Set(r.auto.map(a => a.kind)), texts = r.auto.map(a => a.text).join(' | ');
    ok('PDF：自動で塗る所が見つかる（社名・宛名・番号・郵便番号・住所・電話・メール・URL・担当）', ['co', 'hon', 'no', 'zip', 'addr', 'tel', 'mail', 'url', 'att'].every(k => kinds.has(k)), { kinds: [...kinds], texts });
    ok('PDF：料金の表（品名・金額）は塗らない', !/OCEAN|FREIGHT|34,900|1,200|THC/.test(texts), texts);
    ok('PDF：「お客様各位」「仕様」は塗らない', !/お客様|仕様/.test(texts), texts);
    ok('PDF：「山田 太郎 様」は名前ごと塗る', /山田 太郎 様/.test(texts), texts);
    ok('PDF：見つけた所は画像の上で黒くなっている', r.blacks.length > 0 && r.blacks.every(x => x === '0,0,0'), r.blacks);
    ok('PDF：「自動で N か所を黒く塗りました」と内訳が出る', new RegExp('自動で ' + r.auto.length + ' か所').test(r.panel) && /社名/.test(r.panel) && /電話・FAX/.test(r.panel), r.panel);
    // 1 か所だけ外す → そこは元の絵に戻る・↩ 戻すでまた塗られる
    const t = await p.evaluate(async () => {
      const a = window.aiOcrDebug.auto(); const i = a.findIndex(x => x.kind === 'mail');
      const c = a[i], mx = Math.round(c.x + c.w / 2), my = Math.round(c.y + c.h / 2);
      // 黒い四角の中でも、文字の無い所は白に戻るはず：四角の端（上 1px）を見る
      document.querySelector('#aoModal details') && (document.querySelector('#aoModal details').open = true);
      const ck = document.querySelector('#aoModal .ao-auto-ck[data-i="' + i + '"]');
      ck.checked = false; ck.dispatchEvent(new Event('change', { bubbles: true }));
      const off = window.aiOcrDebug.pixel(c.x + 1, c.y + 1).slice(0, 3).join(), onAfter = window.aiOcrDebug.auto()[i].on;
      const stillOpen = document.querySelector('#aoModal details').open, panel = document.getElementById('aoAuto').textContent;
      document.querySelector('#aoModal [data-ao="undo"]').click();
      const back = window.aiOcrDebug.pixel(c.x + 1, c.y + 1).slice(0, 3).join();
      document.querySelector('#aoModal [data-ao="autoNone"]').click();
      const none = window.aiOcrDebug.auto().every(x => !x.on), np = document.getElementById('aoAuto').textContent;
      document.querySelector('#aoModal [data-ao="autoAll"]').click();
      const all = window.aiOcrDebug.auto().every(x => x.on);
      return { off, onAfter, stillOpen, panel, back, none, np, all };
    });
    ok('PDF：チェックを外すと、その所は塗らない', t.off !== '0,0,0' && t.onAfter === false && /外した所 1/.test(t.panel), t);
    ok('PDF：外したあとも一覧は開いたまま', t.stillOpen, t);
    ok('PDF：↩ 戻すで、外したのを取り消せる', t.back === '0,0,0', t);
    ok('PDF：［すべて外す］［すべて塗る］', t.none && /自動で 0 か所/.test(t.np) && t.all, t);
    // 切り抜いても自動の黒塗りは残る・手で塗った所も残る
    const c2 = await p.evaluate(() => {
      const a = window.aiOcrDebug.auto(); const m = a.find(x => x.kind === 'mail');
      window.aiOcrDebug.applyRect('crop', m.x - 20, m.y - 20, m.w + 200, m.h + 40);
      const k = window.aiOcrDebug.pixel(20 + Math.round(m.w / 2), 20 + Math.round(m.h / 2)).slice(0, 3).join();
      const sz = window.aiOcrDebug.size();
      window.aiOcrDebug.applyRect('black', sz[0] - 60, 0, 50, 20);
      const hb = window.aiOcrDebug.pixel(sz[0] - 30, 10).slice(0, 3).join();
      const out = document.querySelectorAll('#aoModal .ao-auto-list li.is-out').length;
      return { k, sz, hb, out, n: a.length };
    });
    ok('PDF：切り抜いても、自動で塗った所は黒いまま', c2.k === '0,0,0', c2);
    ok('PDF：切り抜いたあとに手で塗った所も黒い', c2.hb === '0,0,0', c2);
    ok('PDF：切り抜きの外になった所は「切り抜きの外」', c2.out > 0 && c2.out < c2.n, c2);
    // マウスを一覧に置くと画像のその場所を示す
    const hi = await p.evaluate(() => { const li = document.querySelector('#aoModal .ao-auto-list li:not(.is-out)'); li.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); const h = document.getElementById('aoHi'); return !h.hidden && parseFloat(h.style.width) > 0; });
    ok('PDF：一覧にマウスを置くと、画像のその場所に枠', hi);
  }

  if (process.env.SHOT) { await p.evaluate(() => { const d = document.querySelector('#aoModal details'); if (d) d.open = true; document.querySelector('#aoModal [data-ao="reset"]').click(); }); await p.screenshot({ path: process.env.SHOT }); }
  // ---- 文字の無い PDF（スキャン）・画像は「自動では塗れません」----
  const none = await p.evaluate(async () => {
    const real = window.pdfjsLib;
    window.pdfjsLib = { version: 'x', GlobalWorkerOptions: { workerSrc: 'x' }, getDocument: () => ({ promise: Promise.resolve({ numPages: 1, getPage: async () => ({
      getViewport: ({ scale }) => ({ width: 400 * scale, height: 200 * scale, scale, transform: [scale, 0, 0, -scale, 0, 200 * scale] }),
      render: ({ canvasContext: c, viewport: v }) => ({ promise: (async () => { c.fillStyle = '#ccc'; c.fillRect(0, 0, v.width, v.height); })() }),
      getTextContent: async () => ({ items: [] }),
    }) }) }) };
    window.aiOcrClose(); window.aiOcrOpen('');
    const f = new File([new Uint8Array([37, 80, 68, 70])], 's.pdf', { type: 'application/pdf' });
    const inp = document.getElementById('aoFile'); const dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files; inp.dispatchEvent(new Event('change'));
    await new Promise(r => setTimeout(r, 400));
    const scan = document.getElementById('aoAuto').textContent;
    window.pdfjsLib = real;
    const c = document.createElement('canvas'); c.width = 300; c.height = 200; window.aiOcrDebug.setCanvas(c);
    window.aiOcrClose(); window.aiOcrOpen('');
    const cv = document.createElement('canvas'); cv.width = 300; cv.height = 200;
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    const fi = new File([blob], 'a.png', { type: 'image/png' });
    const dt2 = new DataTransfer(); dt2.items.add(fi); inp.files = dt2.files; inp.dispatchEvent(new Event('change'));
    await new Promise(r => setTimeout(r, 500));
    return { scan, img: document.getElementById('aoAuto').textContent, auto: window.aiOcrDebug.auto() };
  });
  ok('文字の無い PDF は「文字が入っていないため、自動では塗れません」', /文字が入っていない/.test(none.scan), none.scan);
  ok('画像は「写真・画像は自動では塗れません」', /写真・画像は自動では塗れません/.test(none.img) && none.auto.length === 0, none);
  ok('画面のエラーなし', errs.length === 0, errs);

  out.forEach(l => console.log(l));
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`${out.filter(l => l.startsWith('PASS')).length} PASS / ${fail} FAIL`);
  await b.close(); srv.close();
  process.exit(fail ? 1 : 0);
})();
