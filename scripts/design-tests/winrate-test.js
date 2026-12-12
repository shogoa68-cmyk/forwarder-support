// 受注分析（stats.js _renderWinRate）：判定の根拠（件数→案件一覧・95% の幅・歩留まり注意の理由・自動判定のまとめ）
// 使い方: node scripts/design-tests/winrate-test.js   （THEME=1 で Industry）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ok  ' + n); } else { fail++; console.log('  NG  ' + n + (d ? '  → ' + d : '')); } };
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'ja-JP' });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);

  // 疑似の案件：明細 1 行（仕入 cost・売 bill・JPY）から粗利率が決まる
  const cells = (cost, bill) => { const c = new Array(34).fill(''); c[1] = 'other'; c[4] = '海上運賃'; c[5] = '1'; c[6] = 'BL'; c[7] = '1'; c[8] = 'JPY'; c[9] = 'JPY'; c[10] = String(cost); c[11] = String(bill); return c; };
  const day = n => new Date(Date.now() - n * 86400000).toISOString();
  let k = 0;
  const mk = (customer, status, cost, bill, opt) => ({ id: 'c' + (++k), name: '案件' + k, customer, status, transport_mode: '海上輸送', updated_at: day(opt && opt.upd || 3), created_by: 'a@x',
    data: { fields: Object.assign({ 'qf-customer': customer, 'qf-first-presented': day(opt && opt.sent || 5) }, opt && opt.f || {}), rows: [{ _type: 'data', cells: cells(cost, bill) }] } });
  const rows = [];
  for (let i = 0; i < 12; i++) rows.push(mk('良客' + (i % 3), i < 8 ? '受注' : '失注', 90000, 100000));   // 粗利 10%：12 件中 8 受注
  for (let i = 0; i < 12; i++) rows.push(mk('高値客' + (i % 3), i < 2 ? '受注' : '失注', 80000, 100000, { f: { 'qf-lost-reason': '価格が高かった' } }));   // 粗利 20%：12 件中 2 受注
  for (let i = 0; i < 6; i++) rows.push(mk('当て馬商事', i < 1 ? '受注' : '提示済み', 95000, 100000));   // 6 件中 1 受注 → 歩留まり注意
  rows.push(mk('放置商事', '提示済み', 90000, 100000, { sent: 90, upd: 90 }));   // 90 日前に提示したまま
  await p.evaluate(r => { window.cloudGetAllRows = () => r; window.cloudPreviewPreset = id => { window.__previewed = id; }; }, rows);
  await p.evaluate(() => { const b = document.querySelector('.cat-btn[aria-controls="tab-stats"]'); switchCategory('stats', b); });
  await p.waitForTimeout(600);
  await p.evaluate(() => statsSetPane('winrate')); await p.waitForTimeout(500);
  const txt = await p.evaluate(() => document.getElementById('statsPane-winrate').innerText);

  ok('「読み取れること（自動判定・根拠つき）」が出る', /読み取れること/.test(txt), txt.slice(0, 200));
  ok('粗利率の帯：いちばん高い帯（8〜12%）と低い帯（15%以上）を、件数つきで示す', /8〜12%.*受注率がいちばん高く.*62%.*13 件中 8 件/.test(txt) && /15%以上.*がいちばん低く.*17%/.test(txt), txt.match(/粗利率 .{0,120}/));
  ok('差が偶然の範囲かどうか（95% の幅）を添える', /偶然の範囲かもしれません|差ははっきりしています/.test(txt));
  ok('歩留まり注意のお客様と根拠（提示 5 件以上・全体の半分未満）', /歩留まり注意のお客様 1 社.*当て馬商事/.test(txt) && /根拠：提示 6 件中 受注 1 件＝17%。全体 \d+% の半分/.test(txt), txt.match(/根拠：提示.{0,80}/));
  ok('提示から 60 日以上たった結果待ちを知らせる', /60 日以上たっても「結果待ち」のままの案件が 1 件/.test(txt));
  ok('失注理由のいちばん多いものを根拠つきで示す', /いちばん多いのは「価格が高かった」/.test(txt));
  ok('受注率の下に 95% の幅が出る', await p.evaluate(() => document.querySelectorAll('#statsPane-winrate .wr-ci').length > 5));
  ok('★ がいちばん受注率の高い帯に付く', await p.evaluate(() => [...document.querySelectorAll('#statsPane-winrate tr')].some(tr => /8〜12%/.test(tr.textContent) && tr.querySelector('.wr-star'))));

  // 件数を押すと、もとの案件の一覧
  const btn = p.locator('#statsPane-winrate tr', { hasText: '8〜12%' }).first().locator('.wr-drill').nth(1);   // 受注の列
  await btn.click(); await p.waitForTimeout(300);
  const pop = await p.evaluate(() => { const e = document.querySelector('.wr-drill-pop'); return e ? { head: e.querySelector('.stats-usage-pop-head').textContent, n: e.querySelectorAll('.stats-usage-pop-item').length, meta: e.querySelector('.stats-usage-pop-meta').textContent } : null; });
  ok('受注の件数を押すと、その 8 件の案件一覧が出る（状態・お客様・粗利・提示日）', pop && pop.n === 8 && /粗利率：8〜12%・受注（8件）/.test(pop.head) && /受注/.test(pop.meta) && /粗利 10\.0%/.test(pop.meta), JSON.stringify(pop));
  await p.locator('.wr-drill-pop .stats-usage-pop-item').first().click(); await p.waitForTimeout(200);
  ok('一覧の案件を押すとプレビューが開く', !!(await p.evaluate(() => window.__previewed)));
  // 絞り込み（輸出入）を変えても壊れない
  await p.evaluate(() => statsWrSet('sort', 'low')); await p.waitForTimeout(200);
  ok('並び替えても根拠の表示は残る', /根拠：提示 6 件中/.test(await p.evaluate(() => document.getElementById('statsPane-winrate').innerText)));
  ok('ページエラーなし', errs.length === 0, JSON.stringify(errs));
  await b.close(); srv.close();
  console.log(`\n${pass} 項目 OK / ${fail} 件 NG`); process.exit(fail ? 1 : 0);
})();
