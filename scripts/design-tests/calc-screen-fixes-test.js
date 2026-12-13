// 計算（サイズ）画面の 10 件の直し（2026-12-13 画面チェック）を確かめる。
//   node scripts/design-tests/calc-screen-fixes-test.js          （1440px）
//   W=390 node scripts/design-tests/calc-screen-fixes-test.js     （スマホ幅）
// 確かめること：
//   1 結果を出したあとに ① を変えると、古い結果はコピー・見積もりへに使えない
//   2 ［見積もりへ］は、開いている見積の「社内メモ」へ（確認つき）。見積が無ければ何も入れない。全体リマークには入れない
//   3 結果の箱を押すと、下の帯の［コピー］［見積へ］の対象が変わる。帯のボタンに文字がある
//   4 バンニングに「国内陸送あり」の目安（20ft 21,500 kg）が並ぶ
//   5 個数が空・0・小数の行は知らせて、欄を赤くする
//   6 割る数 5,000 は「Express 5,000」（IATA と書かない）
//   7 LCL が 1 RT 未満なら「最低 1 RT」の注意
//   8 荷姿「その他」の文字は、結果の中で HTML として動かない
//   9 使い方の説明は、今の画面（① ② ③・社内メモ）に合っている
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
  const W = parseInt(process.env.W || '1440', 10), phone = W <= 600;
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fail = 0;
  const ok = (n, c, d) => { if (!c) fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  const goCalc = () => p.evaluate(() => switchCategory('calc', document.querySelector('.cat-btn[aria-controls="tab-calc"]')));
  await p.evaluate(() => localStorage.removeItem('calcB.primary_v1'));
  await goCalc(); await p.waitForTimeout(500);
  const calc = async () => { await p.evaluate(() => calcB.run()); await p.waitForTimeout(300); };
  const lastToast = () => p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).pop() || '');

  // 6) 割る数の名前
  await p.evaluate(() => { calcB.setRows([{ l: 60, w: 40, h: 30, weight: 5, qty: 1 }]); const d = document.getElementById('cbDiv'); d.value = '5000'; });
  await calc();
  const n6 = await p.evaluate(() => document.querySelector('#cbResGrid [data-cb-box="air"] .cb-box-name').textContent);
  ok('割る数 5,000 の箱の名前は「Express 5,000」', /Express 5,000/.test(n6) && !/IATA/.test(n6), n6);
  await p.evaluate(() => { document.getElementById('cbDiv').value = '6000'; }); await calc();
  ok('割る数 6,000 の箱の名前は「IATA 6,000」', /IATA 6,000/.test(await p.evaluate(() => document.querySelector('#cbResGrid [data-cb-box="air"] .cb-box-name').textContent)), null);

  // 7) LCL 最低 1 RT
  const w7 = await p.evaluate(() => document.querySelector('#cbResGrid [data-cb-box="lcl"] .cb-box-why').textContent);
  ok('LCL が 1 RT 未満なら「最低 1 RT（ミニマム）」の注意', /最低 1 RT/.test(w7), w7);

  // 5) 個数が空・小数
  await p.evaluate(() => calcB.setRows([{ l: 60, w: 40, h: 30, weight: 5, qty: '' }, { l: 50, w: 50, h: 50, weight: 10, qty: '1.5' }, { l: 40, w: 40, h: 40, weight: 3, qty: 2 }]));
  await calc();
  const r5 = await p.evaluate(() => ({ echo: document.getElementById('cbEcho').textContent, bad: [...document.querySelectorAll('#cbRows [data-cb="qty"]')].map(i => i.classList.contains('cb-bad')) }));
  ok('個数が空・小数の行は「直して計算しました」と出る', /個数が空・0・小数/.test(r5.echo) && /行1（1 個で計算）/.test(r5.echo) && /行2（1 個で計算）/.test(r5.echo), r5);
  ok('その個数の欄だけ赤くなる', r5.bad.join() === 'true,true,false', r5);

  // 1) 古い結果
  await p.evaluate(() => calcB.setRows([{ l: 60, w: 40, h: 30, weight: 5, qty: 1 }])); await calc();
  const before = await p.evaluate(() => ({ note: document.getElementById('cbStaleNote').hidden, dis: [...document.querySelectorAll('#cbResGrid [data-cb-act]')].some(b => b.disabled) }));
  ok('計算した直後は「古い」の知らせなし・ボタンは押せる', before.note && !before.dis, before);
  await p.evaluate(() => { const q = document.querySelector('#cbRows [data-cb="qty"]'); q.value = '5'; q.dispatchEvent(new Event('input', { bubbles: true })); });
  const r1 = await p.evaluate(() => ({ note: !document.getElementById('cbStaleNote').hidden, dis: [...document.querySelectorAll('#cbResGrid [data-cb-act]')].every(b => b.disabled),
    dock: document.querySelector('#cbDock [data-cb-dock="copy"]').classList.contains('is-stale') }));
  ok('個数を変えると「もう一度［計算する］」の知らせが出る', r1.note, r1);
  ok('古い結果のコピー・見積もりへは押せない', r1.dis, r1);
  ok('下の帯のコピー・見積へも「古い」になる', r1.dock, r1);
  await p.evaluate(() => { window.__sentStale = 0; document.querySelector('#cbDock [data-cb-dock="quote"]').click(); });
  await p.waitForTimeout(200);
  ok('古いまま帯の［見積へ］を押すと、もう一度計算するよう知らせる', /もう一度［計算する］/.test(await lastToast()), await lastToast());
  await p.evaluate(() => { const u = document.getElementById('cbUnit'); u.value = 'mm'; u.dispatchEvent(new Event('change', { bubbles: true })); });
  await calc();
  const r1b = await p.evaluate(() => ({ note: document.getElementById('cbStaleNote').hidden, dis: [...document.querySelectorAll('#cbResGrid [data-cb-act]')].some(b => b.disabled), echo: document.getElementById('cbEcho').textContent }));
  ok('計算し直すと「古い」が消えて押せる（新しい個数 5 個で計算）', r1b.note && !r1b.dis && /5 個/.test(r1b.echo), r1b);
  await p.evaluate(() => { const u = document.getElementById('cbUnit'); u.value = 'cm'; u.dispatchEvent(new Event('change', { bubbles: true })); });
  ok('単位を変えても「古い」になる', await p.evaluate(() => !document.getElementById('cbStaleNote').hidden), null);
  await calc();

  // 3) 箱を押して帯の対象を変える
  await p.evaluate(() => document.querySelector('#cbResGrid [data-cb-box="cbm"] .cb-box-name').click()); await p.waitForTimeout(100);
  const r3 = await p.evaluate(() => ({ prim: document.querySelector('#cbResGrid .cb-box.is-primary')?.dataset.cbBox, ls: localStorage.getItem('calcB.primary_v1'),
    labels: [...document.querySelectorAll('#cbDock .cb-icon')].map(b => b.textContent) }));
  ok('容積の箱を押すと、それが選んでいる結果になる（端末に覚える）', r3.prim === 'cbm' && r3.ls === 'cbm', r3);
  ok('下の帯のボタンに「コピー」「見積へ」の文字', r3.labels.join('|') === '📋コピー|📝見積へ', r3);
  await p.evaluate(() => { window.__clip = null; navigator.clipboard.writeText = t => { window.__clip = t; return Promise.resolve(); }; document.querySelector('#cbDock [data-cb-dock="copy"]').click(); });
  await p.waitForTimeout(200);
  ok('帯の［コピー］は選んだ容積の結果をコピーする', /CBM|m³|才/.test(await p.evaluate(() => window.__clip || '')) && /容積・才数/.test(await lastToast()), { clip: await p.evaluate(() => window.__clip), t: await lastToast() });
  // 実重量の無い行だけだと航空 CW は出ない → 帯は結果のある箱を使う
  await p.evaluate(() => { localStorage.setItem('calcB.primary_v1', 'air'); calcB.setRows([{ l: 60, w: 40, h: 30, weight: '', qty: 1 }]); });
  await calc();
  await p.evaluate(() => { window.__clip = null; document.querySelector('#cbDock [data-cb-dock="copy"]').click(); }); await p.waitForTimeout(200);
  ok('選んでいる結果が出ていないときは、出ている結果をコピーする', !!(await p.evaluate(() => window.__clip)), await lastToast());

  // 2) 見積が開いていないと何も入れない
  await p.evaluate(() => calcB.setRows([{ l: 60, w: 40, h: 30, weight: 5, qty: 1 }])); await calc();
  const rem0 = await p.evaluate(() => document.getElementById('remarkTextarea')?.value || '');
  await p.evaluate(() => document.querySelector('#lcl-result .calc-history-entry .btn-send-to-quote').click()); await p.waitForTimeout(300);
  ok('見積を開いていないと「開いている見積がありません」', /開いている見積がありません/.test(await lastToast()), await lastToast());
  ok('そのとき計算の画面のまま', await p.evaluate(() => document.getElementById('tab-calc').classList.contains('active')), null);

  // 2) 見積を開いて送る → 確認 → 社内メモへ（全体リマークは変わらない）
  await p.evaluate(() => switchCategory('quote', document.querySelector('.cat-btn[aria-controls="tab-quote-make"]'))); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(700);
  await p.evaluate(() => { document.getElementById('qf-customer').value = 'テスト商事'; document.getElementById('qf-memo').value = '前からのメモ'; });
  await goCalc(); await p.waitForTimeout(400);
  await p.evaluate(() => document.querySelector('#lcl-result .calc-history-entry .btn-send-to-quote').click()); await p.waitForTimeout(300);
  const dlg = await p.evaluate(() => ({ t: document.querySelector('.confirm-dialog .confirm-title')?.textContent || '', body: document.querySelector('.confirm-dialog')?.textContent || '' }));
  ok('入れる前に「この見積の社内メモに入れますか？」と聞く', /社内メモに入れますか/.test(dlg.t), dlg);
  ok('確認に入れる先（お客様名）と「お客様向けには出ない」が出る', /テスト商事/.test(dlg.body) && /お客様向けの見積書・メールには出ません/.test(dlg.body), dlg);
  await p.evaluate(() => document.querySelector('.confirm-dialog .btn-cancel').click()); await p.waitForTimeout(300);
  ok('「やめる」なら社内メモは変わらない', await p.evaluate(() => document.getElementById('qf-memo').value) === '前からのメモ', null);
  await p.evaluate(() => document.querySelector('#lcl-result .calc-history-entry .btn-send-to-quote').click()); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('.confirm-dialog .btn-primary').click()); await p.waitForTimeout(500);
  const r2 = await p.evaluate(() => ({ memo: document.getElementById('qf-memo').value, rem: document.getElementById('remarkTextarea')?.value || '', quote: document.getElementById('tab-quote-make').classList.contains('active') }));
  ok('社内メモの最後に計算結果が入る（前のメモは残る）', /^前からのメモ\n\n/.test(r2.memo) && /RT/.test(r2.memo), r2);
  ok('お客様向けの全体リマークには入れない', r2.rem === rem0, r2);
  ok('入れたあと見積の画面へ移る', r2.quote, r2);
  ok('入れた先を知らせる', /テスト商事」の社内メモに計算結果を入れました/.test(await lastToast()), await lastToast());

  // 8) 荷姿「その他」の文字は HTML として動かない
  await goCalc(); await p.waitForTimeout(300);
  await p.evaluate(() => calcB.setRows([{ l: 60, w: 40, h: 30, weight: 5, qty: 1, packing: 'その他', packingOther: '<b id="pkx">大</b>' }]));
  await calc();
  await p.evaluate(() => { calcB.stack('van'); document.getElementById('cbStackRun').click(); }); await p.waitForTimeout(1200);
  const r8 = await p.evaluate(() => ({ el: !!document.getElementById('pkx'), txt: /<b id="pkx">大<\/b>/.test((document.getElementById('air-result')?.textContent || '') + (document.getElementById('van-result')?.textContent || '')) }));
  ok('荷姿「その他」の文字は、そのまま文字で出る（タグとして動かない）', !r8.el && r8.txt, r8);

  // 4) バンニング：国内陸送の目安
  await p.evaluate(() => calcB.setRows([{ l: 100, w: 100, h: 100, weight: 1000, qty: 25 }]));
  await p.evaluate(() => { calcB.stack('van'); document.getElementById('cbStackRun').click(); }); await p.waitForTimeout(1500);
  const r4 = await p.evaluate(() => document.getElementById('van-result').textContent);
  ok('バンニングに「国内陸送あり」の目安が並ぶ', /国内陸送あり/.test(r4), r4.slice(0, 400));
  ok('20ft 25,000 kg は「陸送の目安超え」', /陸送の目安超え/.test(r4), r4.slice(0, 400));
  ok('上限は海上だけの値という脚注（21,500 kg）', /海上だけ（ISO）/.test(r4) && /21,500 kg/.test(r4), r4.slice(-300));

  // 9) 使い方
  const help = await p.evaluate(() => document.querySelector('#tab-calc details.tab-help').textContent);
  ok('使い方は ① ② ③ の流れで書いてある', /① 貨物/.test(help) && /② 結果/.test(help) && /③ 積んでみる/.test(help), help.slice(0, 200));
  ok('使い方：［見積もりへ］は社内メモへ（古い「特記事項・補足」の説明は無い）', /社内メモ/.test(help) && !/特記事項・補足/.test(help), null);

  if (phone) {
    const pv = await p.evaluate(() => ({ hint: getComputedStyle(document.querySelector('#tab-calc .cb-pick-hint')).display, acts: getComputedStyle(document.querySelector('#cbResGrid .cb-box-acts')).display }));
    ok('スマホ：「結果を押すと対象になる」の一言が出る', pv.hint !== 'none' && pv.acts === 'none', pv);
  }
  ok('横にはみ出さない', await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), null);
  ok('ページのエラーなし', errs.length === 0, errs);
  await b.close(); srv.close();
  console.log(fail ? `FAIL=${fail}` : 'ALL PASS');
  process.exit(fail ? 1 : 0);
})();
