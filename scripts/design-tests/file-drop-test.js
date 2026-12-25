// 📥 PDF・画像のドラッグ&ドロップ（js/file-drop.js と各画面の受け口）
//   取り込みの入口・メール取込・荷姿の取り込み・画像を AI で読む・お知らせを AI で読む・キャンセル規定・SI を AI で読む
//   ドロップは DataTransfer に File を入れた DragEvent を送って試す。PDF の部品（CDN）は読まないので、PDF の中身までは読まない。
//   node scripts/design-tests/file-drop-test.js     （W=390 でスマホ幅）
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
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  await p.evaluate(() => {
    window.__toasts = []; const o = window.quoteShowToast; window.quoteShowToast = (m, t, ms) => { window.__toasts.push(String(m)); return o && o(m, t, ms); };
    // PDF の文字の取り出しは偽物（pdf.js は CDN のため試験では読めない）
    window.__pdfCalls = [];
    window.pkiExtractPdfLines = async (f) => { window.__pdfCalls.push(f.name); return { lines: [['OCEAN FREIGHT', 'USD', '1200', '/40HQ']] }; };
    // 1×1 の PNG
    const c = document.createElement('canvas'); c.width = 40; c.height = 30; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 40, 30);
    window.__png = c.toDataURL('image/png');
    // 落とす：dragover → drop（受け口の中の要素へ）
    window.__drop = async (sel, name, type, opts) => {
      const el = document.querySelector(sel); if (!el) return { err: 'no el ' + sel };
      let f;
      if (type === 'image/png') { const blob = await (await fetch(window.__png)).blob(); f = new File([blob], name, { type }); }
      else f = new File(['%PDF-1.4 test'], name, { type });
      const dt = new DataTransfer(); dt.items.add(f);
      if (opts && opts.second) dt.items.add(new File(['x'], 'b.pdf', { type: 'application/pdf' }));
      const ov = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt });
      el.dispatchEvent(ov);
      const over = { prevented: ov.defaultPrevented, cls: !!document.querySelector('.fdrop-over'), hint: !!document.querySelector('.fdrop-hint.is-on'), hintText: (document.querySelector('.fdrop-hint') || {}).textContent || '' };
      const dr = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
      el.dispatchEvent(dr);
      over.dropPrevented = dr.defaultPrevented;
      over.after = !!document.querySelector('.fdrop-over') || !!document.querySelector('.fdrop-hint.is-on');
      return over;
    };
  });
  const wait = (ms) => p.waitForTimeout(ms || 300);
  const resetCalls = () => p.evaluate(() => { window.__pdfCalls = []; window.__toasts = []; });

  ok('受け口の部品が読み込まれている', await p.evaluate(() => typeof window.fileDropKind === 'function' && Array.isArray(window.fileDropZones) && window.fileDropZones.length >= 7), await p.evaluate(() => (window.fileDropZones || []).map(z => z.sel)));

  // ---------- 受け口が無い所 ----------
  let r = await p.evaluate(() => window.__drop('body', 'a.pdf', 'application/pdf'));
  ok('窓が開いていない所では受けない（ブラウザに任せる）', r.prevented === false && !r.cls, r);

  // ---------- ① 取り込みの入口 ----------
  await p.evaluate(() => { document.getElementById('importChooser').classList.add('open'); });
  r = await p.evaluate(() => window.__drop('#importChooser .ic-opt', '見積.pdf', 'application/pdf'));
  ok('入口：上に持ってくると点線と札', r.prevented && r.cls && r.hint && /PDF/.test(r.hintText), r);
  ok('入口：落とすと札が消える', r.dropPrevented && !r.after, r);
  await wait(500);
  ok('入口：PDF は文字を取り出してメール取込へ', await p.evaluate(() => window.__pdfCalls[0] === '見積.pdf' && document.getElementById('emailImportModal').classList.contains('open') && !document.getElementById('importChooser').classList.contains('open') && /OCEAN FREIGHT/.test(document.getElementById('eiText').value)), await p.evaluate(() => ({ c: window.__pdfCalls, t: document.getElementById('eiText') && document.getElementById('eiText').value })));
  await p.evaluate(() => { window.closeEmailImport && window.closeEmailImport(); });

  // 違う種類のファイル
  await resetCalls();
  await p.evaluate(() => { document.getElementById('importChooser').classList.add('open'); });
  r = await p.evaluate(() => window.__drop('#importChooser .ic-box', 'memo.txt', 'text/plain'));
  await wait();
  ok('入口：読めない種類は知らせて読まない', await p.evaluate(() => !window.__pdfCalls.length && window.__toasts.some(t => /読み込めます/.test(t))), await p.evaluate(() => window.__toasts));

  // 画像 → 画像を AI で読む
  await resetCalls();
  r = await p.evaluate(() => window.__drop('#importChooser .ic-box', 'photo.png', 'image/png'));
  await wait(900);
  ok('入口：画像は「画像を AI で読む」を開いて読み込む', await p.evaluate(() => document.getElementById('aoModal') && document.getElementById('aoModal').classList.contains('open') && !document.getElementById('aoEdit').hidden && !document.getElementById('importChooser').classList.contains('open')), await p.evaluate(() => ({ ao: !!document.getElementById('aoModal'), edit: document.getElementById('aoEdit') && document.getElementById('aoEdit').hidden, t: window.__toasts })));

  // ---------- ② 画像を AI で読む（開いている窓に別の画像を落とす） ----------
  await p.evaluate(() => { document.getElementById('aoEdit').hidden = true; });
  r = await p.evaluate(() => window.__drop('#aoModal .ao-pick', 'photo2.png', 'image/png'));
  await wait(700);
  ok('AI で読む：窓に落とすと読み込む', r.prevented && await p.evaluate(() => !document.getElementById('aoEdit').hidden), r);
  ok('AI で読む：ドラッグ&ドロップの一言がある', await p.evaluate(() => /ドラッグ&ドロップ/.test(document.getElementById('aoPick').textContent)));
  await p.evaluate(() => { const x = document.querySelector('#aoModal [data-ao="close"]'); if (x) x.click(); });
  // 書類のチェック（読む書類が決まっている）では受けない
  await p.evaluate(() => { window.aiOcrOpen('', { target: 'doccheck', onResult() {}, onCancel() {} }); });
  await wait(500);
  r = await p.evaluate(() => window.__drop('#aoModal .ao-box', 'x.png', 'image/png'));
  ok('AI で読む：書類のチェックのときは受けない', r.prevented === false, r);
  await p.evaluate(() => { const x = document.querySelector('#aoModal [data-ao="close"]'); if (x) x.click(); });

  // ---------- ③ メール取込の「① 貼る」 ----------
  await resetCalls();
  await p.evaluate(() => { window.openEmailImport(); document.getElementById('eiText').value = ''; window.eiGoStep && window.eiGoStep('paste'); });
  await wait();
  r = await p.evaluate(() => window.__drop('#eiText', '料金表.pdf', 'application/pdf', { second: true }));
  await wait(500);
  ok('メール取込：貼る画面に PDF を落とすと貼る欄に入れて解析', r.prevented && await p.evaluate(() => window.__pdfCalls[0] === '料金表.pdf' && /OCEAN FREIGHT/.test(document.getElementById('eiText').value)), await p.evaluate(() => window.__pdfCalls));
  ok('メール取込：2 つ落とすと 1 つ目だけと知らせる', await p.evaluate(() => window.__toasts.some(t => /1 つずつ/.test(t))), await p.evaluate(() => window.__toasts));
  await p.evaluate(() => { window.closeEmailImport && window.closeEmailImport(); });

  // ---------- ④ 荷姿の取り込み ----------
  await resetCalls();
  await p.evaluate(() => window.openPackingImport());
  await wait();
  r = await p.evaluate(() => window.__drop('#pkiText', 'PL.pdf', 'application/pdf'));
  await wait(300);
  ok('荷姿：PDF を落とすと読み取りに進む（試験では PDF の部品が無いと知らせる）', r.prevented && r.cls && await p.evaluate(() => window.__toasts.some(t => /PDF解析ライブラリ/.test(t))), await p.evaluate(() => window.__toasts));
  r = await p.evaluate(() => window.__drop('#pkiText', 'p.png', 'image/png'));
  await wait();
  ok('荷姿：画像は読めないと知らせる', await p.evaluate(() => window.__toasts.some(t => /PDF を読み込めます/.test(t))), await p.evaluate(() => window.__toasts));
  await p.evaluate(() => window.closePackingImport());

  // ---------- ⑤ お知らせを AI で読む（カレンダー） ----------
  await resetCalls();
  await p.evaluate(() => window.calAiOpen && window.calAiOpen());
  await wait(400);
  r = await p.evaluate(() => window.__drop('#caiText', 'お知らせ.pdf', 'application/pdf'));
  await wait(400);
  ok('お知らせ：PDF を落とすと読み込む', r.prevented && await p.evaluate(() => { const s = window.calAiState(); return !!s && !!s.file && s.file.name === 'お知らせ.pdf'; }), await p.evaluate(() => { const s = window.calAiState(); return s && s.file && s.file.name; }));
  await p.evaluate(() => window.calAiClose && window.calAiClose());

  // ---------- ⑥ キャンセル規定 ----------
  await resetCalls();
  await p.evaluate(() => window.cpolOpenEditor && window.cpolOpenEditor({ carrier: 'TEST LINE' }));
  await wait(300);
  ok('キャンセル規定：ドラッグ&ドロップの一言がある', await p.evaluate(() => /ドラッグ&ドロップ/.test(document.querySelector('#cpolModal .cpol-filebar').textContent)));
  r = await p.evaluate(() => window.__drop('#cpolText', '規定.png', 'image/png'));
  await wait(600);
  ok('キャンセル規定：画像を落とすと読み込む', r.prevented && await p.evaluate(() => window.cpolDebug.state() && window.cpolDebug.state().fileName === '規定.png'), await p.evaluate(() => window.cpolDebug.state() && window.cpolDebug.state().fileName));

  // ---------- ⑦ SI を AI で読む ----------
  await p.evaluate(() => { const m = document.getElementById('cpolModal'); m && m.classList.remove('open'); });
  await p.evaluate(() => window.sdaOpen && window.sdaOpen({ type: 'si', title: 'テスト' }));
  await wait(400);
  r = await p.evaluate(() => window.__drop('#sdaModal .sda-alt', 'si.png', 'image/png'));
  await wait(600);
  ok('SI：点線の枠の外（窓の中）に落としても読み込む', r.prevented && await p.evaluate(() => { const s = window.sdaState(); return !!s && !!s.file && s.file.name === 'si.png'; }), r);

  ok('ページのエラーが無い', !errs.length, errs);
  console.log(out.join('\n'));
  const fails = out.filter(x => x.startsWith('FAIL')).length;
  console.log(`\n${out.length - fails}/${out.length} PASS`);
  await b.close(); srv.close();
  process.exit(fails ? 1 : 0);
})();
