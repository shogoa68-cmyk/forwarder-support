// マニュアル「AI を使う」の組（2026-12）：利用レポート・推奨設定・社内規則のサンプル・専門家への相談のサンプル
//   node scripts/design-tests/ai-manual-test.js   （THEME=1 で Industry・W=390 でスマホ幅）
//   ・4 つの章がある／同じ組「AI を使う」に並ぶ
//   ・図（img/manual/*.svg）が読み込める・表が表として出る
//   ・サンプルの箱に［📋 コピー］があり、押すと中身がクリップボードに入る
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

(async () => {
  const out = [];
  const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));
  const srv = http.createServer((q, r) => {
    const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.svg') ? 'image/svg+xml' : 'text/html; charset=utf-8' });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const URL = `${base}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: Number(process.env.W) || 1400, height: 900 }, locale: 'ja-JP' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await ctx.addInitScript((theme) => { try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('forwarderTheme_v1', JSON.stringify(theme ? { site: true, doc: true } : { site: false, doc: false })); } catch (e) {} }, !!process.env.THEME);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage();
  process.on('unhandledRejection', (e) => { console.log(out.join('\n')); console.log('ERROR ' + (e && e.message || e).split('\n')[0]); process.exit(1); });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);

  const ids = ['ai-safety', 'ai-report', 'ai-settings', 'ai-rules', 'ai-advisors'];
  const chs = await p.evaluate((ids) => ids.map(id => (window.manualChapters() || []).find(c => c.id === id) || null), ids);
  ok('「AI を使う」の 5 章がそろっている', chs.every(Boolean), ids.filter((id, i) => !chs[i]));
  ok('5 章とも組「AI を使う」', chs.every(c => c && c.group === 'AI を使う'), chs.map(c => c && c.group));
  ok('注意の章から 4 つの章へのリンク', !!chs[0] && ['ai-report', 'ai-settings', 'ai-rules', 'ai-advisors'].every(id => chs[0].html.includes('data-man="' + id + '"')), null);
  ok('レポートに学習に使わない・30 日・料金の目安', !!chs[1] && /学習/.test(chs[1].html) && /30 日/.test(chs[1].html) && /<table>/.test(chs[1].html), null);
  ok('推奨設定に 3 つのスイッチとモデルの表', !!chs[2] && ['AI_OCR_ENABLED', 'AI_TRAINER_ENABLED', 'NEWS_ASK_ENABLED'].every(k => chs[2].html.includes(k)) && /Haiku/.test(chs[2].html), null);
  ok('社内規則のサンプル（規程のひな形と 5 つの約束）', !!chs[3] && (chs[3].html.match(/class="man-sample"/g) || []).length >= 2 && /第 ?1 ?条|第1条/.test(chs[3].html), null);
  ok('弁護士・税理士への相談のサンプル', !!chs[4] && /顧問弁護士への相談/.test(chs[4].html) && /税理士への相談/.test(chs[4].html) && /リバースチャージ/.test(chs[4].html), null);
  ok('公開するマニュアルに秘密の値らしきものが無い', chs.every(c => !c || !/sk-ant-|eyJhbGci/.test(c.html)), null);

  for (const [id, fig] of [['ai-safety', 'ai-flow'], ['ai-report', 'ai-flow'], ['ai-settings', 'ai-rollout']]) {
    await p.evaluate(i => window.manualOpen(i), id); await p.waitForTimeout(600);
    const w = await p.evaluate(async (fig) => { const im = document.querySelector('#manMain .man-fig img[src$="' + fig + '.svg"]'); if (!im) return -1; if (!im.complete) await new Promise(r => { im.onload = im.onerror = r; }); return im.naturalWidth; }, fig);
    ok(id + ' の図（' + fig + '）が読み込める', w > 0, w);
  }
  await p.evaluate(() => window.manualOpen('ai-report')); await p.waitForTimeout(500);
  const tbl = await p.evaluate(() => { const t = document.querySelector('#manMain .man-tbl table'); return t ? { th: t.querySelectorAll('thead th').length, tr: t.querySelectorAll('tbody tr').length } : null; });
  ok('レポートの表が表として出る（見出し＋行）', !!tbl && tbl.th >= 2 && tbl.tr >= 5, tbl);
  const W = Number(process.env.W) || 1400;
  const over = await p.evaluate(() => { const m = document.querySelector('#manMain'); return m ? m.scrollWidth - m.clientWidth : 0; });
  ok('本文が横にはみ出さない（幅 ' + W + '）', over <= 2, over);

  await p.evaluate(() => window.manualOpen('ai-rules')); await p.waitForTimeout(500);
  const btn = p.locator('#manMain .man-sample-copy').first();
  await btn.scrollIntoViewIfNeeded(); await btn.click(); await p.waitForTimeout(300);
  const clip = await p.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  const pre = await p.evaluate(() => document.querySelector('#manMain .man-sample pre').textContent);
  ok('［📋 コピー］でサンプルの中身がクリップボードに入る', clip.length > 100 && clip.trim() === pre.trim(), clip.slice(0, 40));
  ok('押したあと「✓ コピーしました」', /コピーしました/.test(await btn.textContent()), await btn.textContent());

  ok('ページのエラーなし', !errs.length, errs);
  console.log(out.join('\n'));
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`PASS=${out.length - fail} FAIL=${fail}`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
