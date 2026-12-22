// 📄 お客様ごとの営業資料（js/sales-kit.js ＋ customer-card.js ＋ stats.js statsCustomerProfile）
// 使い方: node scripts/design-tests/sales-kit-test.js   （THEME=1 で Industry・W=390 でスマホ幅・OUT=<フォルダ> で写真）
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
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP', deviceScaleFactor: process.env.OUT ? 2 : 1 });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.addInitScript(() => { try { localStorage.setItem('quoteIssuer_v1', JSON.stringify({ company: '見本フォワーディング株式会社' })); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);

  // 行：cat=1・nm=4・un=6・bc=9・pp=10・bp=11
  const cell = (cat, nm, un, ccy, cost, bill) => { const c = new Array(36).fill(''); c[1] = cat; c[4] = nm; c[5] = '1'; c[6] = un; c[7] = '1'; c[8] = ccy; c[9] = ccy; c[10] = String(cost); c[11] = String(bill); return c; };
  const day = n => new Date(Date.now() - n * 86400000).toISOString();
  let k = 0;
  const mk = (customer, status, ago, rows, f) => ({ id: 'c' + (++k), name: '案件' + k, customer, status, transport_mode: '海上（FCL）', pol: 'YOKOHAMA', pod: 'HO CHI MINH', person: '山田', updated_at: day(ago), created_by: 'a@x',
    data: { fields: Object.assign({ 'qf-customer': customer, 'qf-first-presented': day(ago), 'qf-received': day(ago + 1).slice(0, 10), 'cond-cargo': '自動車部品', 'cond-direction': 'export' }, f || {}),
      rows: rows.map(c => ({ _type: 'data', cells: c })) } });
  const R = [];
  // 当て馬商事：同じルートで 200 日前と 10 日前（海上運賃が 1200 → 1500 USD）
  R.push(mk('当て馬商事', '受注', 200, [cell('ocean', 'OCEAN FREIGHT', '40HQ', 'USD', 1000, 1200), cell('export-local', 'THC', '40HQ', 'JPY', 40000, 45000)]));
  R.push(mk('当て馬商事', '提示済み', 120, [cell('ocean', 'OCEAN FREIGHT', '40HQ', 'USD', 1100, 1300)]));
  R.push(mk('当て馬商事', '失注', 60, [cell('ocean', 'OCEAN FREIGHT', '40HQ', 'USD', 1100, 1400)]));
  R.push(mk('当て馬商事', '提示済み', 10, [cell('ocean', 'OCEAN FREIGHT', '40HQ', 'USD', 1300, 1500), cell('export-local', 'THC', '40HQ', 'JPY', 40000, 45000)]));
  R.push(mk('当て馬商事', '下書き中', 2, [cell('ocean', 'OCEAN FREIGHT', '40HQ', 'USD', 1, 2)]));
  // ほかのお客様：輸出通関・保険をよく使う
  for (let i = 0; i < 8; i++) R.push(mk('ほか商事' + i, '受注', 30 + i, [cell('ocean', 'OCEAN FREIGHT', '20GP', 'USD', 800, 900), cell('customs-export', '輸出通関料', 'BL', 'JPY', 9000, 12000), cell(i < 3 ? 'insurance' : 'other', i < 3 ? '貨物保険' : '書類', 'BL', 'JPY', 1000, 2000)]));
  await p.evaluate(rows => {
    window.cloudGetAllRows = () => rows;
    window.mdGetCanon = (f, v) => f === 'customer' && v === '当て馬商事' ? { details: { contacts: [{ name: '佐藤' }] } } : null;
    window.statsMasterState = (f, v) => v === '当て馬商事' ? 'master' : 'none';
    window.crAll = () => [{ customer: '当て馬商事', level: 'strict', body: '書類は前日 17 時まで', status: 'active' }];
    window.crStats = () => ({ n: 1, strict: 1, stale: 0 });
    window.ccFor = () => []; window.mnFor = () => [];
    window.crLoad = window.ccLoad = window.mnLoad = () => Promise.resolve();
    window.__skNoPrint = true;
    window.industryNews = Object.assign({}, window.industryNews || {}, { topicsFor: n => Promise.resolve({ state: 'ok', items: n !== '当て馬商事' ? [] : [
      { a: { title: 'ホーチミン港の混雑が続く', pub_date: '2026-12-10', summary: 'カトライ港でコンテナの滞留が続いている。', sales_angle: '早めのブッキングを勧める' }, why: 'よく使う港「HO CHI MINH」' },
      { a: { title: '当て馬商事が新工場', pub_date: '2026-12-05', summary: '社内向けの話題。' }, why: '社名「当て馬商事」が記事に出た' },
    ] }) });
  }, R);

  const m = await p.evaluate(() => { const x = salesKitModel('当て馬商事'); return { total: x.total, routes: x.routes.map(r => r.label), cargo: x.cargo.map(c => c.label), used: x.used, propose: x.propose.map(q => q.label), price: x.price.map(r => ({ route: r.route, n: r.n, items: r.items.map(i => i.nm + ':' + i.from + '→' + i.to) })), gaps: x.gaps.map(g => g.lv + ':' + g.t), ask: x.ask }; });
  ok('下書きを除いた件数・ルート・品名', m.total === 4 && m.routes[0] === 'YOKOHAMA → HO CHI MINH' && m.cargo[0] === '自動車部品', JSON.stringify(m));
  ok('使っているサービスと、ほかでよく使うのにまだ使っていないサービス（ご提案）', m.used.includes('海上輸送') && m.propose[0] === '輸出通関' && m.propose.includes('貨物保険'), JSON.stringify([m.used, m.propose]));
  ok('料金の動き：いちばん古い見積と新しい見積の単価（下書きは使わない）', m.price[0] && m.price[0].items.includes('OCEAN FREIGHT:1200→1500') && m.price[0].items.includes('THC:45000→45000') && m.price[0].n === 4, JSON.stringify(m.price));
  ok('足りないデータ：結果待ち・理由の無い失注・メイン商材・仕向国', ['need:結果待ちの見積 2 件', 'need:理由の無い失注・辞退 1 件', 'need:メイン商材が空欄', 'need:仕向国／輸入国が空欄'].every(t => m.gaps.includes(t)) && m.gaps.some(g => g.startsWith('later:会社紹介')), JSON.stringify(m.gaps));
  ok('次に聞くこと：結果待ちの見積の結果も', m.ask.some(a => /案件2/.test(a)) && m.ask.some(a => /メイン商材/.test(a)), JSON.stringify(m.ask));

  // お客様カードの［📄 営業資料を作る］から開く
  await p.evaluate(() => customerCardOpen('当て馬商事')); await p.waitForTimeout(250);
  const btn = p.locator('#ccdModal [data-ccd="sales"]');
  ok('お客様カードの下に［📄 営業資料を作る］', await btn.count() === 1);
  await btn.click(); await p.waitForTimeout(400);
  const v = await p.evaluate(() => { const e = document.getElementById('skModal'); const box = e.querySelector('.sk-box').getBoundingClientRect(); return { open: !e.hidden, card: document.getElementById('ccdModal').hidden, paper: document.getElementById('skPaper').innerText, side: document.getElementById('skSide').innerText, box: box.toJSON(), sw: document.querySelector('.sk-stage').scrollWidth, cw: document.querySelector('.sk-stage').clientWidth }; });
  ok('営業資料の窓が開き、お客様カードは閉じる', v.open && v.card);
  ok('お客様に渡す版：宛名・自社名・お取引・料金・ニュース・ご提案', /当て馬商事 御中/.test(v.paper) && /佐藤 様/.test(v.paper) && /見本フォワーディング株式会社/.test(v.paper) && /4 件/.test(v.paper) && /料金の動き/.test(v.paper) && /ホーチミン港の混雑/.test(v.paper) && /輸出通関/.test(v.paper), v.paper.slice(0, 600));
  ok('お客様に渡す版には利益・受注率・取引ルール・社名で選んだ記事を出さない', !/粗利|受注率|書類は前日|新工場|早めのブッキング/.test(v.paper), v.paper);
  ok('右に「この資料に足りないデータ」', /足りないデータ/.test(v.side) && /結果待ちの見積 2 件/.test(v.side) && /まだ記録する場所が無いもの/.test(v.side));
  ok('窓は画面の中・資料が横にはみ出さない', v.box.left >= 0 && v.box.right <= W + 1 && v.sw <= v.cw + 1, JSON.stringify([v.box, v.sw, v.cw]));
  if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'sales-kit-cust' + (W <= 600 ? '-ph' : '') + '.png') });

  // 載せるページを外す・ひとこと
  await p.locator('#skSide [data-sk-page="price"]').uncheck(); await p.waitForTimeout(150);
  ok('「料金の動き」を外すと資料から消える', await p.evaluate(() => !/料金の動き/.test(document.getElementById('skPaper').innerText)));
  await p.locator('#skNote').fill('来年の計画が決まりましたら、ご相談ください。'); await p.waitForTimeout(150);
  ok('担当者からのひとことが資料に出る', await p.evaluate(() => /来年の計画が決まりましたら/.test(document.getElementById('skPaper').innerText)));
  await p.locator('#skSide [data-sk-page="price"]').check();

  // ほかのお客様の事例（名前・金額を伏せる）
  const cs = await p.evaluate(() => { const x = salesKitModel('当て馬商事'); return x.cases.map(c => c.why); });
  ok('ほかのお客様の事例：同じ港の受注案件から 1 社 1 件・3 件まで', cs.length === 3 && /同じ HO CHI MINH 向け/.test(cs[0]) && /輸出通関/.test(cs[0]), JSON.stringify(cs));
  const pv = await p.evaluate(() => document.getElementById('skPaper').innerText);
  ok('お客様に渡す版に事例が出て、ほかのお客様の名前・金額は出ない', /ほかのお客様の事例/.test(pv) && /お名前・金額は伏せています/.test(pv) && !/ほか商事|900|12,000/.test(pv), pv.slice(-500));
  // AI に送る文：お客様の名前・ご担当者は伏せる
  const facts = await p.evaluate(() => salesKitFacts('当て馬商事'));
  ok('AI に送る文はお客様名を <社名> に・ご担当者の名前は送らない', /お客様：<社名>/.test(facts) && !/当て馬|佐藤|ほか商事/.test(facts) && /提案の候補/.test(facts), facts);
  // AI に書かせる（偽物の AI・確認の窓はチェックを入れて「送る」）
  await p.evaluate(() => {
    window.aiOcrStatus = () => Promise.resolve({ ready: true });
    window.uiConfirm = o => { const ck = o.content && o.content.querySelector('.ei-ai-ck'); if (ck) ck.checked = true; window.__sentFacts = o.content && o.content.querySelector('pre').textContent; return Promise.resolve(true); };
    window.aiOcrPost = b => { window.__aiBody = b; return Promise.resolve({ ok: true, pitch: { lead: '<社名> 様、いつもありがとうございます。', points: [{ title: '輸出通関もまとめて', text: '<社名> 様の輸出通関もお引き受けします。' }] } }); };
  });
  await p.locator('#skSide [data-sk="ai"]').click(); await p.waitForTimeout(300);
  const ai = await p.evaluate(() => ({ paper: document.getElementById('skPaper').innerText, body: window.__aiBody, lead: (document.querySelector('#skSide [data-sk-pitch="lead"]') || {}).value }));
  ok('AI の提案文が資料に入り、<社名> はお客様名に戻る', /当て馬商事 様、いつもありがとうございます/.test(ai.paper) && /輸出通関もまとめて/.test(ai.paper) && ai.body.action === 'salesPitch' && !/当て馬/.test(ai.body.facts) && ai.lead === '<社名> 様、いつもありがとうございます。', JSON.stringify(ai).slice(0, 400));
  await p.locator('#skSide [data-sk-pitch="text"]').first().fill('通関も一緒にお任せください。'); await p.waitForTimeout(150);
  ok('右の欄で直すと資料に出る', await p.evaluate(() => /通関も一緒にお任せください/.test(document.getElementById('skPaper').innerText)));
  if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'sales-kit-ai' + (W <= 600 ? '-ph' : '') + '.png') });
  await p.locator('#skSide [data-sk="ai-clear"]').click(); await p.waitForTimeout(150);
  ok('「AI の文をやめる」で決まった文に戻る', await p.evaluate(() => !/通関も一緒に/.test(document.getElementById('skPaper').innerText) && /輸出の通関手続きも、輸送と一緒に/.test(document.getElementById('skPaper').innerText)));

  // 社内の商談準備版
  await p.locator('#skModal [data-kind="int"]').click(); await p.waitForTimeout(200);
  const it = await p.evaluate(() => document.getElementById('skPaper').innerText);
  ok('社内版：受注率・取引ルール・結果待ち・社名の記事・次に聞くこと', /受注率/.test(it) && /書類は前日 17 時まで/.test(it) && /結果待ちの見積/.test(it) && /新工場/.test(it) && /次に聞くこと/.test(it) && /社内用/.test(it), it.slice(0, 500));
  if (process.env.OUT) { await p.evaluate(() => { document.querySelector('.sk-stage').scrollTop = 0; }); await p.screenshot({ path: path.join(process.env.OUT, 'sales-kit-int' + (W <= 600 ? '-ph' : '') + '.png') }); }

  // PDF にする：このページそのものを印刷し、印刷のときだけ資料以外を隠す（iPhone は見えない枠の印刷が効かないため）
  await p.evaluate(() => { window.__skNoPrint = false; window.__printed = null; window.print = () => { window.__printed = { mode: document.body.classList.contains('sk-print-mode'), title: document.title, host: (document.getElementById('skPrintHost') || {}).innerText || '' }; }; });
  await p.locator('#skPrintBtn').click(); await p.waitForTimeout(100);
  const pr = await p.evaluate(() => window.__printed);
  ok('［PDF にする］は押したその場で印刷を呼ぶ（資料だけ・題名にお客様名）', pr && pr.mode && /^商談準備_当て馬商事_/.test(pr.title) && /当て馬商事/.test(pr.host) && !/載せるページ/.test(pr.host), JSON.stringify(pr).slice(0, 300));
  await p.emulateMedia({ media: 'print' });
  const pmv = await p.evaluate(() => { const vis = el => !!el && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0; const h = document.getElementById('skPrintHost'); return { host: vis(h), modal: vis(document.getElementById('skModal')), app: vis(document.querySelector('.app')), bodyOv: getComputedStyle(document.body).overflow, paperW: h ? h.querySelector('.sk-doc') && getComputedStyle(h.querySelector('.sk-doc')).fontSize : '' }; });
  await p.emulateMedia({ media: 'screen' });
  ok("印刷では資料だけが出る（窓・画面は隠れる・1 ページで切れない）", pmv.host && !pmv.modal && !pmv.app && pmv.bodyOv === "visible", JSON.stringify(pmv));
  ok('画面では印刷用の資料は見えない', await p.evaluate(() => { const h = document.getElementById('skPrintHost'); return !h || getComputedStyle(h).display === 'none'; }));
  await p.evaluate(() => window.dispatchEvent(new Event('afterprint'))); await p.waitForTimeout(50);
  ok('印刷が終わると元に戻る（印刷用の資料を消す・題名を戻す）', await p.evaluate(() => !document.getElementById('skPrintHost') && !document.body.classList.contains('sk-print-mode') && !/^商談準備_/.test(document.title)));
  const html = await p.evaluate(() => salesKitDocHtml('当て馬商事', 'cust'));
  ok('お客様に渡す版の文書の題名', /<title>営業資料_当て馬商事_\d{4}-\d{2}-\d{2}<\/title>/.test(html));

  // スマホ（共有メニューのある指の端末）：［📤 共有・PDF］＝資料の HTML ファイルを共有メニューへ（iPhone の Claude アプリの中などは印刷の窓が出ないため・2026-12）
  ok('PC のボタンは［🖨️ PDF にする］', await p.evaluate(() => document.getElementById('skPrintBtn').textContent === '🖨️ PDF にする'));
  await p.evaluate(() => {
    const mm = window.matchMedia.bind(window);
    window.matchMedia = q => q === '(pointer: coarse)' ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q);
    window.__shared = []; window.__canFiles = true; window.__printed = null;
    navigator.share = d => { window.__shared.push(d); return Promise.resolve(); };
    navigator.canShare = d => !d.files || window.__canFiles;
    document.querySelector('[data-sk="kind"][data-kind="cust"]').click();
  }); await p.waitForTimeout(150);
  ok('スマホのボタンは［📤 共有・PDF］', await p.evaluate(() => document.getElementById('skPrintBtn').textContent === '📤 共有・PDF'));
  await p.locator('#skPrintBtn').click(); await p.waitForTimeout(300);
  const ssh = await p.evaluate(async () => { const d = window.__shared[0]; if (!d || !d.files) return { d: !!d }; const f = d.files[0]; const t = await f.text(); return { name: f.name, type: f.type, cust: /当て馬商事/.test(t), printed: !!window.__printed }; });
  ok('共有メニューに「営業資料_名前_日付.html」を渡す（印刷は呼ばない）', /^営業資料_当て馬商事_\d{4}-\d{2}-\d{2}\.html$/.test(ssh.name || '') && ssh.type === 'text/html' && ssh.cust && !ssh.printed, JSON.stringify(ssh));
  await p.evaluate(() => { window.__shared = []; window.__canFiles = false; document.getElementById('skPrintBtn').click(); }); await p.waitForTimeout(300);
  const stx = await p.evaluate(() => { const d = window.__shared[0]; return d ? { files: !!d.files, text: d.text || '' } : null; });
  ok('ファイルを渡せない端末は文字で共有', stx && !stx.files && /当て馬商事/.test(stx.text), JSON.stringify(stx && stx.text.slice(0, 100)));
  await p.evaluate(() => { window.__printed = null; navigator.share = () => Promise.reject(Object.assign(new Error('x'), { name: 'AbortError' })); document.getElementById('skPrintBtn').click(); }); await p.waitForTimeout(300);
  ok('共有メニューを閉じただけなら印刷に進まない', await p.evaluate(() => !window.__printed && !document.getElementById('skModal').hidden));
  await p.evaluate(() => { navigator.share = () => Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })); window.__canFiles = true; document.getElementById('skPrintBtn').click(); }); await p.waitForTimeout(300);
  ok('共有できなかったときは印刷へ', await p.evaluate(() => !!window.__printed));
  await p.evaluate(() => window.dispatchEvent(new Event('afterprint')));

  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  ok('Esc で閉じる', await p.evaluate(() => document.getElementById('skModal').hidden));
  // 見積の無いお客様
  await p.evaluate(() => salesKitOpen('はじめて物産')); await p.waitForTimeout(200);
  const e2 = await p.evaluate(() => ({ paper: document.getElementById('skPaper').innerText, side: document.getElementById('skSide').innerText }));
  ok('見積の無いお客様は表紙だけ・「見積がまだありません」「マスターに未登録」', /はじめて物産 御中/.test(e2.paper) && !/これまでのお取引/.test(e2.paper) && /見積がまだありません/.test(e2.side) && /マスターに未登録/.test(e2.side), JSON.stringify(e2).slice(0, 300));
  await p.evaluate(() => salesKitClose());
  ok('ページエラーなし', errs.length === 0, JSON.stringify(errs));
  await b.close(); srv.close();
  console.log(`\n${pass} 項目 OK / ${fail} 件 NG`); process.exit(fail ? 1 : 0);
})();
