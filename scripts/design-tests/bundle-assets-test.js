// 軽量化 E 案（2026-12）：公開のときに JS・CSS を束ねて縮めても（scripts/bundle-assets.js）、
// 画面の見た目と動きが元のまま同じかを確かめる。
//   ESBUILD=<esbuild のフォルダ> node scripts/design-tests/bundle-assets-test.js
//   （esbuild が無ければ npm i --prefix /tmp/esb esbuild@0.24.2 で入れて ESBUILD=/tmp/esb/node_modules/esbuild）
// ・束ねたあとの index.html は JS・CSS の読み込みが 15 本以下・あとから読む組（data-lazy）も組ごとに 1 本
// ・画面の部品（読み込みの札とコメント以外）は 1 文字も変わらない（スクリプトの中の安全確認）・index-src.html が残る
// ・読み込み後に、元と同じ名前の窓口（window のキー）がそろう・新しいエラーが出ない
// ・ホーム／見積／実績／マスター／進行管理／計算／リンク集を開いたときの全部品の見た目（22 項目）が元と同じ（PC 1440・スマホ 390）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync } = require('child_process');
(async () => {
  const repo = path.resolve(__dirname, '..', '..');
  const ESB = process.env.ESBUILD || (() => { try { return path.dirname(require.resolve('esbuild/package.json')); } catch (e) { return ''; } })();
  if (!ESB) { console.log('SKIP esbuild が見つかりません（ESBUILD=<パス> を渡してください）'); return; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-'));
  const APP = 'フォワーダー支援';
  fs.cpSync(path.join(repo, APP), path.join(tmp, APP), { recursive: true });
  const log = execFileSync('node', [path.join(repo, 'scripts', 'bundle-assets.js'), path.join(tmp, APP), '--esbuild', ESB]).toString();
  console.log(log.trim());

  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const built = fs.readFileSync(path.join(tmp, APP, 'index.html'), 'utf8');
  const nJs = (built.match(/<script src="(?:js|shared|data)\//g) || []).length;   // 最初に読むものだけ（あとから読む組は数えない）
  const nCss = (built.match(/<link rel="stylesheet" href="css\//g) || []).length;
  ok('束ねたあとの読み込みは 15 本以下（JS ' + nJs + '・CSS ' + nCss + '）', nJs + nCss <= 15, { nJs, nCss });
  const nLazy = (built.match(/data-lazy="[^"]+"[^>]*data-src="js\/lazy-[\w-]+\.js"/g) || []).length;
  const nLazyTags = (fs.readFileSync(path.join(repo, APP, 'index.html'), 'utf8').match(/data-lazy="/g) || []).length;
  ok('あとから読む組も組ごとに 1 本に束ねる（' + nLazyTags + ' 本 → ' + nLazy + ' 本）', nLazy > 0 && nLazy < nLazyTags, { nLazy, nLazyTags });
  ok('index-src.html（束ねる前の形）が残る', fs.existsSync(path.join(tmp, APP, 'index-src.html')));

  const PROPS = ['display', 'color', 'background-color', 'font-size', 'font-weight', 'font-family', 'padding-top', 'padding-left', 'margin-top', 'margin-left', 'width', 'height', 'border-top-width', 'border-top-color', 'grid-template-columns', 'flex-direction', 'position', 'visibility', 'opacity', 'gap', 'border-radius', 'box-shadow'];
  const TABS = ['home', 'quote-make', 'stats', 'master', 'ops', 'calc', 'bookmark'];
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  async function snap(root, w) {
    const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const ctx = await b.newContext({ viewport: { width: w, height: 900 } });
    await ctx.addInitScript(() => { Object.defineProperty(navigator, 'webdriver', { get: () => false }); const T = 1766100000000; Date.now = () => T; try { localStorage.setItem('fbFabHintDone_v1', '1'); } catch (e) {} });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
    await p.goto(`http://127.0.0.1:${srv.address().port}/${encodeURIComponent(APP)}/index.html`); await p.waitForTimeout(1500);
    await p.evaluate(() => window.lazyAll ? window.lazyAll() : null); await p.waitForTimeout(800);
    const keys = await p.evaluate(() => Object.keys(window).sort());
    const views = {};
    for (const t of TABS) {
      await p.evaluate(t => { try { switchTab(t); } catch (e) {} }, t); await p.waitForTimeout(600);
      views[t] = await p.evaluate(P => [...document.querySelectorAll('body *')].filter(e => !/^(SCRIPT|LINK|STYLE)$/.test(e.tagName))
        .map(e => { const s = getComputedStyle(e); return (e.id || String(e.className) || e.tagName) + ':' + P.map(k => s.getPropertyValue(k)).join(','); }), PROPS);
    }
    await ctx.close(); srv.close();
    return { errs, keys, views };
  }
  for (const w of [1440, 390]) {
    const a = await snap(repo, w), z = await snap(tmp, w);
    const A = new Set(a.keys), Z = new Set(z.keys);
    ok(w + 'px：窓口（window のキー）が同じ', a.keys.length === z.keys.length && a.keys.every(k => Z.has(k)),
      { onlyOrig: a.keys.filter(k => !Z.has(k)).slice(0, 10), onlyBundled: z.keys.filter(k => !A.has(k)).slice(0, 10) });
    const ae = new Set(a.errs);
    ok(w + 'px：新しいエラーが出ない', z.errs.every(e => ae.has(e)), z.errs.filter(e => !ae.has(e)));
    for (const t of TABS) {
      const x = a.views[t], y = z.views[t]; const diff = [];
      for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i] && diff.length < 3) diff.push([x[i], y[i]]);
      ok(w + 'px：「' + t + '」の全部品の見た目が同じ（' + x.length + ' 個）', x.length === y.length && !diff.length, diff);
    }
  }
  await b.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `\n${fails} 件失敗` : '\nすべて合格');
  process.exit(fails ? 1 : 0);
})();
