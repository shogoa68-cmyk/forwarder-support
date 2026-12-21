// 🪪 お客様カード（js/customer-card.js ＋ stats.js statsCustomerProfile）
// 使い方: node scripts/design-tests/customer-card-test.js   （THEME=1 で Industry・W=390 でスマホ幅）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ok  ' + n); } else { fail++; console.log('  NG  ' + n + (d ? '  → ' + d : '')); } };
const W = +process.env.W || 1400;
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);

  const cells = (nm, cost, bill) => { const c = new Array(34).fill(''); c[1] = 'other'; c[4] = nm; c[5] = '1'; c[6] = 'BL'; c[7] = '1'; c[8] = 'JPY'; c[9] = 'JPY'; c[10] = String(cost); c[11] = String(bill); return c; };
  const day = n => new Date(Date.now() - n * 86400000).toISOString();
  let k = 0;
  const mk = (customer, status, cost, bill, opt) => ({ id: 'c' + (++k), name: '案件' + k, customer, status, transport_mode: '海上（FCL）', pol: 'YOKOHAMA', pod: 'HO CHI MINH', person: '山田', updated_at: day(opt && opt.upd || 3), created_by: 'a@x',
    data: { fields: Object.assign({ 'qf-customer': customer, 'qf-first-presented': day(opt && opt.sent || 5), 'qf-received': day((opt && opt.sent || 5) + 2).slice(0, 10) }, opt && opt.f || {}),
      rows: [{ _type: 'data', cells: cells('海上運賃', cost, bill) }, { _type: 'data', cells: cells('THC', 30000, 33000) }] } });
  const rows = [];
  for (let i = 0; i < 12; i++) rows.push(mk('良客' + (i % 3), i < 8 ? '受注' : '失注', 90000, 100000));
  for (let i = 0; i < 6; i++) rows.push(mk('当て馬商事', i < 1 ? '受注' : '提示済み', 98000, 100000, { f: { 'qf-inq-spec': '金額のみの問い合わせ', 'qf-inq-kind': '既存のお客様' } }));
  rows.push(mk('当て馬商事', '提示済み', 90000, 100000, { sent: 90, upd: 90 }));   // 90 日前に提示したまま
  rows.push(mk('当て馬商事', '失注', 90000, 100000, { f: { 'qf-lost-reason': '価格が高かった' } }));
  rows.push(mk('当て馬商事', '下書き中', 90000, 100000));
  await p.evaluate(r => {
    window.cloudGetAllRows = () => r; window.cloudPreviewPreset = id => { window.__previewed = id; };
    const DET = { dealType: '同業者（フォワーダー・代理店）', referrer: '紹介太郎', contacts: [{ name: '山田', dept: '物流部' }] };
    window.mdGetCanon = (f, v) => f === 'customer' && v === '当て馬商事' ? { details: DET } : null;
    window.statsMasterState = (f, v) => v === '当て馬商事' ? 'master' : 'none';
    window.crAll = () => [{ customer: '当て馬商事', level: 'strict', body: '書類は前日 17 時まで', status: 'active' }, { customer: '当て馬商事', level: 'memo', body: '請求書は PDF', status: 'active' }];
    window.crStats = () => ({ n: 2, strict: 1, stale: 0 });
    window.ccFor = c => c === '当て馬商事' ? [{ status: 'open', title: '書類の遅れ', occurred_on: '2026-11-01' }] : [];
    window.mnFor = () => [{ news_date: '2026-11-20', title: '事務所移転' }];
    window.crLoad = window.ccLoad = window.mnLoad = () => Promise.resolve();
  }, rows);

  const d = await p.evaluate(() => { const x = customerCardData('当て馬商事'); return { total: x.prof.total, sent: x.prof.sent, rate: x.prof.rate, watch: x.prof.watch, stale: x.prof.stale, items: x.prof.items.map(i => i.label), lost: x.prof.lost, f: x.findings.map(f => f.lv + ':' + f.t) }; });
  ok('案件数・提示後・受注（全期間・下書きも案件数に入る）', d.total === 9 && d.sent.n === 8 && d.sent.won === 1 && d.sent.lost === 1, JSON.stringify(d));
  ok('歩留まり注意（受注分析と同じ基準）', d.watch === true);
  ok('提示から 60 日以上の結果待ちを数える', d.stale === 1);
  ok('よく出る品目・失注理由', d.items.includes('海上運賃') && d.items.includes('THC') && d.lost[0].label === '価格が高かった', JSON.stringify(d));
  ok('気づき：歩留まり注意・採算・記録漏れ・厳守ルール・未解決の事例・金額のみ', ['warn:歩留まり注意', 'warn:採算要確認', 'warn:結果の記録漏れの疑い', 'warn:厳守の取引ルール 1 件', 'warn:未解決の事例 1 件', 'info:金額だけの問い合わせが多い'].every(t => d.f.includes(t)), JSON.stringify(d.f));
  ok('要注意が先に並ぶ', d.f.findIndex(x => x.startsWith('info')) > d.f.findIndex(x => x.startsWith('warn')));

  // 受注分析の表から開く
  await p.evaluate(() => { const b = document.querySelector('.cat-btn[aria-controls="tab-stats"]'); switchCategory('stats', b); });
  await p.waitForTimeout(500);
  await p.evaluate(w => { if (w <= 600 && typeof window.smOpenPane === 'function') window.smOpenPane('winrate'); else statsSetPane('winrate'); }, W); await p.waitForTimeout(400);
  if (W <= 600) { await p.evaluate(() => { const c = [...document.querySelectorAll('#statsPane-winrate .sm-wchips [data-i]')].find(b => /お客様/.test(b.textContent)); if (c) c.click(); }); await p.waitForTimeout(300); }
  const wrBtn = p.locator('#statsPane-winrate tr', { hasText: '当て馬商事' }).first().locator('.ccd-open-btn');
  ok('受注分析のお客様の行に［🪪 カード］', await wrBtn.count() === 1);
  await wrBtn.click(); await p.waitForTimeout(300);
  const m = await p.evaluate(() => { const e = document.getElementById('ccdModal'); return e && !e.hidden ? { head: document.getElementById('ccdHead').innerText, body: document.getElementById('ccdBody').innerText, deal: !!e.querySelector('.ccd-deal[data-deal="fwd"]'), r: e.querySelector('.ccd-box').getBoundingClientRect().toJSON() } : null; });
  ok('カードが開き、お客様名と取引形態が出る', m && /当て馬商事/.test(m.head) && m.deal, JSON.stringify(m && m.head));
  ok('実績の数字（受注率・95% の幅・全体との比較）', m && /受注率\s*13%/.test(m.body) && /95% の幅/.test(m.body) && /全体 \d+%/.test(m.body), m && m.body.slice(0, 400));
  ok('マスター（紹介元・担当者）とチームの記録（ルール・カルテ・ニュース）', m && /紹介太郎/.test(m.body) && /山田/.test(m.body) && /書類は前日 17 時まで/.test(m.body) && /書類の遅れ/.test(m.body) && /事務所移転/.test(m.body));
  ok('根拠つきの気づき', m && /提示 8 件中 受注 1 件＝13%/.test(m.body));
  ok('画面の中に収まる', m && m.r.left >= 0 && m.r.right <= W + 1 && m.r.bottom <= 1001, JSON.stringify(m && m.r));
  if (W <= 600) ok('スマホ幅は下から出るシート', m && m.r.bottom >= 999 && m.r.width >= W - 1, JSON.stringify(m && m.r));
  if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'customer-card' + (process.env.THEME ? '-ind' : '') + (W <= 600 ? '-ph' : '') + '.png') });

  // 直近の案件 → プレビュー（カードは閉じる）
  await p.locator('#ccdModal .ccd-case').first().click(); await p.waitForTimeout(200);
  ok('直近の案件を押すとプレビュー・カードは閉じる', !!(await p.evaluate(() => window.__previewed)) && await p.evaluate(() => document.getElementById('ccdModal').hidden));
  // Esc で閉じる
  await p.evaluate(() => customerCardOpen('当て馬商事')); await p.waitForTimeout(150);
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  ok('Esc で閉じる', await p.evaluate(() => document.getElementById('ccdModal').hidden));
  // 共有・印刷（2026-12）：PC は［🖨 印刷］＝カードだけを紙に出す
  await p.evaluate(() => { window.__ccdNoPrint = true; customerCardOpen('当て馬商事'); }); await p.waitForTimeout(150);
  const pb = await p.evaluate(() => { const b = document.querySelector('#ccdFoot [data-ccd="share"]'); return b && b.textContent; });
  ok('PC はカードの下に［🖨 印刷］', pb === '🖨 印刷', pb);
  await p.emulateMedia({ media: 'print' });
  const pr = await p.evaluate(() => {
    const m = document.getElementById('ccdModal'), box = m.querySelector('.ccd-box');
    const others = Array.from(document.body.children).filter(e => e !== m && getComputedStyle(e).display !== 'none').map(e => e.id || e.className).slice(0, 5);
    return { modal: getComputedStyle(m).display, pos: getComputedStyle(m).position, foot: getComputedStyle(document.getElementById('ccdFoot')).display, others, body: /当て馬商事/.test(box.innerText), tall: box.scrollHeight <= box.clientHeight + 2 };
  });
  ok('印刷ではカードだけ（ほかの画面・ボタンの段は出さない・途中で切れない）', pr.modal !== 'none' && pr.pos === 'static' && pr.foot === 'none' && pr.others.length === 0 && pr.body && pr.tall, JSON.stringify(pr));
  await p.emulateMedia({ media: 'screen' });
  await p.evaluate(() => customerCardClose()); await p.emulateMedia({ media: 'print' });
  ok('カードを閉じているときの印刷にはカードを出さない', await p.evaluate(() => getComputedStyle(document.getElementById('ccdModal')).display === 'none'));
  await p.emulateMedia({ media: 'screen' });
  // スマホ（指で操作・共有メニューあり）は［📤 共有・印刷］＝共有メニューに HTML ファイルを渡す
  await p.evaluate(() => {
    const mm = window.matchMedia.bind(window);
    window.matchMedia = q => q === '(pointer: coarse)' ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q);
    window.__shared = []; window.__canFiles = true;
    navigator.share = d => { window.__shared.push(d); return Promise.resolve(); };
    navigator.canShare = d => !d.files || window.__canFiles;
    customerCardOpen('当て馬商事');
  }); await p.waitForTimeout(150);
  ok('スマホは［📤 共有・印刷］', await p.evaluate(() => document.querySelector('#ccdFoot [data-ccd="share"]').textContent === '📤 共有・印刷'));
  await p.evaluate(() => document.querySelector('#ccdFoot [data-ccd="share"]').click()); await p.waitForTimeout(300);
  const sh = await p.evaluate(async () => { const d = window.__shared[0]; if (!d || !d.files) return { d: !!d }; const f = d.files[0]; const t = await f.text(); return { name: f.name, type: f.type, cust: /当て馬商事/.test(t), css: /\.ccd-tile|\.ccd-box/.test(t), btn: /<button/.test(t), title: d.title }; });
  if (process.env.SHOT) { const html = await p.evaluate(() => window.__shared[0].files[0].text()); const q = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }); await q.setContent(html); await q.screenshot({ path: process.env.SHOT, fullPage: true }); await q.close(); }
  ok('共有メニューに「お客様カード_名前_日付.html」を渡す（中身・見た目つき・ボタンは文字に）', /^お客様カード_当て馬商事_\d{8}\.html$/.test(sh.name || '') && sh.type === 'text/html' && sh.cust && sh.css && !sh.btn, JSON.stringify(sh));
  await p.evaluate(() => { window.__shared = []; window.__canFiles = false; document.querySelector('#ccdFoot [data-ccd="share"]').click(); }); await p.waitForTimeout(300);
  const st = await p.evaluate(() => { const d = window.__shared[0]; return d ? { files: !!d.files, text: d.text || '' } : null; });
  ok('ファイルを渡せない端末は文字で共有（受注率なども入る）', st && !st.files && /当て馬商事/.test(st.text) && /受注率/.test(st.text), JSON.stringify(st && st.text.slice(0, 120)));
  await p.evaluate(() => { window.__shared = []; window.__canFiles = true; navigator.share = () => Promise.reject(Object.assign(new Error('x'), { name: 'AbortError' })); document.body.classList.remove('ccd-printing'); document.querySelector('#ccdFoot [data-ccd="share"]').click(); }); await p.waitForTimeout(300);
  ok('共有メニューを閉じただけなら何もしない（印刷に進まない）', await p.evaluate(() => !document.body.classList.contains('ccd-printing') && !document.getElementById('ccdModal').hidden));
  await p.evaluate(() => customerCardClose());
  // 案件の無いお客様・未登録
  await p.evaluate(() => customerCardOpen('はじめて物産')); await p.waitForTimeout(150);
  const empty = await p.evaluate(() => document.getElementById('ccdBody').innerText);
  ok('案件の無いお客様は「まだありません」・未登録の気づき', /まだありません/.test(empty) && /マスターに未登録/.test(empty), empty.slice(0, 200));
  await p.evaluate(() => customerCardClose());

  // 見積入力：お客様欄の横に［🪪 カード］
  await p.evaluate(() => { const b = document.querySelector('.cat-btn[aria-controls="tab-quote-make"]'); switchCategory('quote', b); if (typeof qpNewQuote === 'function') qpNewQuote(); });
  await p.waitForTimeout(600);
  const qb = await p.evaluate(() => { const i = document.getElementById('qf-customer'); i.value = '当て馬商事'; qfRefreshCustomerDetailBtn(); const b = document.getElementById('qfCustomerCardBtn'); return b ? !b.hidden : null; });
  ok('見積入力のお客様欄に［🪪 カード］が出る', qb === true);
  await p.evaluate(() => document.getElementById('qfCustomerCardBtn').click()); await p.waitForTimeout(200);
  ok('押すとそのお客様のカード', await p.evaluate(() => !document.getElementById('ccdModal').hidden && /当て馬商事/.test(document.getElementById('ccdHead').textContent)));
  await p.evaluate(() => customerCardClose());
  const qb2 = await p.evaluate(() => { const i = document.getElementById('qf-customer'); i.value = ''; qfRefreshCustomerDetailBtn(); return document.getElementById('qfCustomerCardBtn').hidden; });
  ok('お客様名が空なら出さない', qb2 === true);
  ok('ページエラーなし', errs.length === 0, JSON.stringify(errs));
  await b.close(); srv.close();
  console.log(`\n${pass} 項目 OK / ${fail} 件 NG`); process.exit(fail ? 1 : 0);
})();
