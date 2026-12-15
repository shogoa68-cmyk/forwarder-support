// 品物別リマーク「🚗 自動車」（品名の言い方で自動で選ぶ・輸出の標準の文・🎯 おすすめの条件）の試験。
//   node scripts/design-tests/car-remark-test.js   （THEME=1 で Industry、EDITOR=v2 で新しい画面）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
const out = [];
process.on('unhandledRejection', e => { console.log(out.join('\n')); console.log('ERROR ' + (e && e.message)); process.exit(1); });
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const v2 = process.env.EDITOR === 'v2';
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html` + (v2 ? '?editor=v2' : '');
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));
  const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {} });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(600);
  if (!v2) { await p.evaluate(() => window.rmsOpen && window.rmsOpen()); await p.waitForTimeout(400); }
  const W = ms => p.waitForTimeout(ms);
  const setSel = (id, v) => p.evaluate(([id, v]) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]);
  const setIn = (id, v) => p.evaluate(([id, v]) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]);
  const sug = () => p.$$eval('#presetBtns .preset-btn-suggest', els => els.map(e => e.textContent.replace(/[✎✕]/g, '').trim()));

  // ---- 品名の言い方で当たるか（部品・CARGO などには当てない） ----
  const hits = await p.evaluate(() => {
    const d = window.rsCargoTypes().find(x => x.key === '自動車');
    const t = s => window.cargoTypeHit(d, s, '');
    return {
      yes: ['USED CAR', 'used cars', 'CAR', 'Car (TOYOTA PRIUS)', 'VEHICLE', 'MOTOR VEHICLES', 'Automobile', 'SUV', 'PICK-UP TRUCK', '中古車', '自動車', '乗用車 2台', '軽自動車', 'ＵＳＥＤ　ＣＡＲ'].filter(s => !t(s)),
      no: ['GENERAL CARGO', 'CARTON BOX', 'CARBON FIBER', 'CAR PARTS', 'USED CAR PARTS', 'AUTO SPARE PARTS', 'TIRES', '自動車部品', 'タイヤ', 'ミニカー', 'CARRIER BAG', 'SCARF', '衣類'].filter(s => t(s)),
      hs: window.cargoTypeHit(d, '', '8703.23') && window.cargoTypeHit(d, '', '870421') && !window.cargoTypeHit(d, '', '8708.29'),
    };
  });
  ok('同じ意味の言い方（CAR／USED CAR／VEHICLE／中古車…）で当たる', !hits.yes.length, hits.yes);
  ok('CARGO・CARTON・部品・タイヤなどには当たらない', !hits.no.length, hits.no);
  ok('HS コード 8702〜8704 でも当たる（8708＝部品は当たらない）', hits.hs);

  // ---- 品名を入れると区分が自動で選ばれる ----
  await setIn('cond-cargo', 'USED CAR (TOYOTA HIACE)'); await W(500);
  ok('品名「USED CAR」で区分「🚗 自動車」が自動で選ばれる', await p.evaluate(() => document.getElementById('remarkCargoSel').value === '自動車'));
  const btns = await p.$$eval('#presetBtns .preset-btn:not(.preset-btn-suggest)', els => els.map(e => e.textContent));
  ok('自動車の標準の文が 7 つ並ぶ', ['中古車の輸出通関', 'RoRo 船積み', 'コンテナ積み', '仕向国の輸入規制', 'BMSB', 'ロシア向け', '車両の状態'].every(l => btns.some(t => t.includes(l))), btns);

  // ---- 輸出のときだけ 🎯 おすすめ・モード／国で出し分け ----
  let s = await sug();
  ok('輸出入が未選択のうちはおすすめに出ない', !s.some(t => t.includes('輸出通関')), s);
  await p.evaluate(() => window.setDirection('export')); await setSel('cond-mode', '海上（RORO）'); await W(800);
  s = await sug();
  ok('輸出＋RoRo：輸出通関・RoRo・仕向国・状態がおすすめに出る', ['輸出通関', 'RoRo', '仕向国', '車両の状態'].every(l => s.some(t => t.includes(l))), s);
  ok('RoRo ではコンテナ積みは出ない', !s.some(t => t.includes('コンテナ積み')), s);
  ok('豪州・ロシアの文は国が合わないので出ない', !s.some(t => t.includes('BMSB') || t.includes('ロシア')), s);
  await setSel('cond-mode', '海上（FCL）'); await W(800);
  s = await sug();
  ok('FCL にするとコンテナ積みが出て RoRo は消える', s.some(t => t.includes('コンテナ積み')) && !s.some(t => t.includes('RoRo')), s);
  await setIn('z2PodCountry', 'オーストラリア'); await W(900);
  s = await sug(); ok('POD の国がオーストラリアなら BMSB 対策が出る', s.some(t => t.includes('BMSB')), s);
  await setIn('z2PodCountry', 'ロシア'); await W(900);
  s = await sug(); ok('POD の国がロシアならロシア向けの文が出る', s.some(t => t.includes('ロシア')) && !s.some(t => t.includes('BMSB')), s);
  await p.evaluate(() => window.setDirection('import')); await W(2600);
  s = await sug(); ok('輸入にすると自動車の輸出の文は出ない', !s.some(t => t.includes('輸出通関')), s);
  await p.evaluate(() => window.setDirection('export')); await W(2600);

  // ---- 押すと入る・英語 ----
  ok('おすすめを押すとリマーク欄に入る', await p.evaluate(() => { const b = [...document.querySelectorAll('#presetBtns .preset-btn-suggest')].find(x => x.textContent.includes('輸出通関')); b.click(); return document.getElementById('remarkTextarea').value.includes('輸出抹消仮登録証明書'); }));
  ok('英語出力では決まった英文になる', await p.evaluate(() => /Export customs clearance of used vehicles/.test(window.translateRemarkToEn(document.getElementById('remarkTextarea').value))));

  // ---- 自分で選んだ区分は上書きしない ----
  await p.evaluate(() => { const s = document.getElementById('remarkCargoSel'); s.value = '医療機器・健康効果'; s.dispatchEvent(new Event('change')); });
  await setIn('cond-cargo', 'USED CARS'); await W(400);
  ok('選び直した区分は品名を変えても上書きしない', await p.evaluate(() => document.getElementById('remarkCargoSel').value === '医療機器・健康効果'));

  ok('ページのエラーなし', !errs.length, errs);
  console.log(out.join('\n'));
  const f = out.filter(x => x.startsWith('FAIL')).length;
  console.log(`\n${out.length - f}/${out.length} PASS`);
  await b.close(); srv.close(); process.exit(f ? 1 : 0);
})();
