// ⏱ 週 1 回の速さの点検（2026-12）
// 手元の画面（束ねる前の 1 本ずつの形）を、スマホ並みに遅くした CPU（4 倍遅く）で測り、基準（docs/perf-baseline.json）と比べる。
//   ① 起動：ページを開いてから部品がそろうまで（DOMContentLoaded）… スマホ幅 390px・5 回の真ん中
//   ② 入力：見積の明細 50 行で単価を 1 つ打ったときの待ち時間 … 30 回の真ん中
//   ③ 画面の切り替え：12 画面を 2 回目に開いたとき … 2 回測って速い方
// 基準より 20% 以上、かつ 30 ミリ秒以上遅くなった所を「遅くなった」と出す（終了コード 1）。
// 測る箱の混み具合でぶれるため、遅く出た種類だけ最大 2 回測り直し、いちばん速い値で比べる。
//   node scripts/perf-check.js            … 測って比べる（JSON=<ファイル> で結果を書き出す）
//   node scripts/perf-check.js --update   … 測った値を新しい基準にする（直して速くなったとき・測る機械が変わったとき）
//   ONLY=boot,type,tabs で一部だけ。
// 測る機械によって数字は変わる。基準は同じ環境（Claude の作業用の箱）で取ったものと比べること。
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const ROOT = path.resolve(__dirname, '..');
const BASE = path.join(ROOT, 'docs', 'perf-baseline.json');
const ONLY = (process.env.ONLY || 'boot,type,tabs').split(',');
const TABS = ['home', 'quote-make', 'ops', 'master', 'stats', 'bookmark', 'calc', 'industry', 'news', 'allfeat', 'calendar', 'filing'];
const SLOWER = 1.2, MIN_MS = 30;
const med = a => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };

(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  const newCtx = async (W) => {
    const ctx = await b.newContext({ viewport: { width: W, height: W < 600 ? 844 : 900 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('fbFabHintDone_v1', '1'); } catch (e) {} });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    return ctx;
  };
  const errs = [];
  const measure = async (only) => {
  const m = {};
  if (only.includes('boot')) {
    const xs = [];
    for (let i = 0; i < 5; i++) {
      const ctx = await newCtx(390); const p = await ctx.newPage();
      const c = await ctx.newCDPSession(p); await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await p.goto(URL, { waitUntil: 'load' });
      xs.push(await p.evaluate(() => Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd)));
      await ctx.close();
    }
    m['起動（スマホ幅・DCL）'] = med(xs);
  }

  if (only.includes('type')) {
    const ctx = await newCtx(1480); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 120)));
    await p.goto(URL); await p.waitForTimeout(800);
    await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(800);
    await p.evaluate(() => { if (window.editorV2Go) window.editorV2Go(4, true); }); await p.waitForTimeout(500);
    await p.evaluate(async () => {
      for (let i = 0; i < 50; i++) {
        if (i) window.addRow();
        const trs = [...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')]; const tr = trs[trs.length - 1];
        const f = (n, x) => { const e = tr.querySelector(`[data-field="${n}"]`); if (!e) return; e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
        f('sv', 'SV' + (i % 3)); f('nm', '項目' + i); f('pq', '2'); f('pp', '1000'); f('mk', '100');
      }
    });
    await p.waitForTimeout(1500);
    const c = await ctx.newCDPSession(p); await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const lat = [];
    for (let k = 0; k < 30; k++) {
      lat.push(await p.evaluate(k => { const tr = [...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')][5 + (k % 30)]; const e = tr.querySelector('[data-field="pp"]'); const t = performance.now(); e.value = String(1100 + k); e.dispatchEvent(new Event('input', { bubbles: true })); void document.body.offsetHeight; return performance.now() - t; }, k));
      await p.waitForTimeout(150);
    }
    m['入力（明細50行・1文字）'] = Math.round(med(lat));
    await ctx.close();
  }

  if (only.includes('tabs')) {
    const best = {};
    for (let run = 0; run < 2; run++) {
      const ctx = await newCtx(1480); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 120)));
      await p.goto(URL, { waitUntil: 'load' }); await p.waitForTimeout(4000);
      const c = await ctx.newCDPSession(p); await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      for (const pass of [1, 2]) for (const t of TABS) {
        const ms = await p.evaluate(async t => { const t0 = performance.now(); try { window.switchTab(t); } catch (e) { return -1; } void document.body.offsetHeight; await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); return performance.now() - t0; }, t);
        if (pass === 2) best[t] = Math.min(best[t] == null ? Infinity : best[t], Math.round(ms));
        await p.waitForTimeout(500);
      }
      await ctx.close();
    }
    for (const t of TABS) m['切り替え：' + t] = best[t];
  }
  return m;
  };
  const catOf = k => /^起動/.test(k) ? 'boot' : /^入力/.test(k) ? 'type' : 'tabs';
  let base = {}; try { base = JSON.parse(fs.readFileSync(BASE, 'utf8')); } catch (e) {}
  const bv = base.values || {};
  const isSlow = (k, v) => bv[k] != null && v >= bv[k] * SLOWER && v - bv[k] >= MIN_MS;
  const m = await measure(ONLY);
  // 測る箱の混み具合で 2〜5 割ぶれることがあるので、遅く出た種類だけ最大 2 回測り直して速い方を使う
  if (!process.argv.includes('--update')) {
    for (let retry = 0; retry < 2; retry++) {
      const cats = [...new Set(Object.keys(m).filter(k => isSlow(k, m[k])).map(catOf))];
      if (!cats.length) break;
      const m2 = await measure(cats);
      for (const k in m2) if (m2[k] < m[k]) m[k] = m2[k];
    }
  }
  await b.close(); srv.close();

  const env = { cpus: os.cpus().length, model: (os.cpus()[0] || {}).model || '' };
  if (process.argv.includes('--update')) {
    let old = {}; try { old = JSON.parse(fs.readFileSync(BASE, 'utf8')).values || {}; } catch (e) {}
    fs.writeFileSync(BASE, JSON.stringify({ at: new Date().toISOString().slice(0, 10), env, values: Object.assign(old, m) }, null, 2) + '\n');
    console.log('基準を更新しました:', BASE);
  }
  if (process.argv.includes('--update')) { try { base = JSON.parse(fs.readFileSync(BASE, 'utf8')); } catch (e) {} }
  const bv2 = base.values || {};
  const rows = Object.keys(m).map(k => {
    const now = m[k], was = bv2[k];
    const slow = was != null && now >= was * SLOWER && now - was >= MIN_MS;
    return { name: k, now, base: was == null ? null : was, ratio: was ? Math.round(now / was * 100) : null, slow };
  });
  const slow = rows.filter(r => r.slow);
  console.log(`⏱ 速さの点検（CPU 4 倍遅く・ミリ秒）基準 ${base.at || 'なし'}`);
  rows.forEach(r => console.log(`${r.slow ? '⚠ ' : '  '}${r.name}: ${r.now}${r.base != null ? `（基準 ${r.base}・${r.ratio}%）` : '（基準なし）'}`));
  if (errs.length) console.log('画面のエラー:', [...new Set(errs)].slice(0, 5));
  if (base.env && base.env.cpus !== env.cpus) console.log(`※ 基準を取った機械（CPU ${base.env.cpus}）と今の機械（CPU ${env.cpus}）が違うため、比べる目安が狂うことがあります。`);
  console.log(slow.length ? `\n⚠ 基準より 20% 以上遅くなった所が ${slow.length} か所あります。` : '\n✓ 遅くなった所はありません。');
  if (process.env.JSON) fs.writeFileSync(process.env.JSON, JSON.stringify({ at: new Date().toISOString(), env, base: base.at || null, rows, errs: [...new Set(errs)] }, null, 2));
  process.exit(slow.length ? 1 : 0);
})();
