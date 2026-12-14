// 依頼の文からルート・貨物を入れる：❓ 足りない情報（お客様に聞くこと）と聞き返しの文（js/quote/route-ai.js missingInfo／missDraft）。
//   架空データ・外部接続なし。node scripts/design-tests/missing-info-test.js   （既定は Industry・新画面／CLASSIC=1／EDITOR=v1／W=390・SHOT=<フォルダ> で画面写真）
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
  const q = process.env.EDITOR === 'v1' ? '?editor=v1' : '?editor=v2';
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html${q}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: +(process.env.W || 1400), height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(cl => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify(cl ? { site: false, doc: false } : { site: true, doc: true })); } catch (e) {} }, !!process.env.CLASSIC);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); p.setDefaultTimeout(10000);
  const out = []; const ok = (n, c, d) => { const l = (c ? "PASS " : "FAIL ") + n + (c ? "" : " → " + JSON.stringify(d)); out.push(l); console.error(l); };
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(1000);
  await p.evaluate(() => { const s2 = document.querySelector('#e2Steps [data-e2s="2"]'); if (s2) s2.click(); else window.openQuoteSectionFromDigest('section-cond'); }); await p.waitForTimeout(400);

  // 入口

  // 何も入っていない案件で、関数だけで判定
  const keys = (res, text, by) => p.evaluate(a => window.routeAiMissing(a[0], a[1], a[2]).map(x => x.k), [res, text, by]);
  const k0 = await keys({}, '見積をお願いします。', 'ai');
  ok('何も無い：基本の 7 項目（貿易条件・方法・出発地・到着地・品名・危険品・時期）', ['inco', 'mode', 'from', 'to', 'cargo', 'haz', 'date'].every(k => k0.includes(k)) && k0.length === 7, k0);
  const full = { incoterms: 'FOB', mode: 'fcl', pol: 'TOKYO', pod: 'BUSAN', cargo: '機械部品', hazmat: 'none', containers: [{ type: '40HC', count: '1' }] };
  ok('そろっている：何も出ない', (await keys(full, '12月上旬に出荷予定です。', 'ai')).length === 0, await keys(full, '12月上旬に出荷予定です。', 'ai'));
  ok('時期：「上旬」「ETD」「Dec 10」などがあれば聞かない', !(await keys(full, 'ETD 12/20 希望', 'ai')).includes('date') && !(await keys(full, 'cargo ready Dec 10', 'ai')).includes('date') && (await keys(full, 'よろしくお願いします', 'ai')).includes('date'));
  ok('危険品：文に「一般貨物」「非危険」「UN1993」があれば聞かない', !(await keys(Object.assign({}, full, { hazmat: '' }), '一般貨物です。12月上旬', 'ai')).includes('haz') && (await keys(Object.assign({}, full, { hazmat: '' }), '12月上旬', 'ai')).includes('haz'));
  ok('FCL でコンテナが無い：種類と本数を聞く', (await keys(Object.assign({}, full, { containers: [] }), '12月上旬', 'ai')).includes('cont'));
  const kl = await keys(Object.assign({}, full, { mode: 'lcl', containers: [] }), '12月上旬', 'ai');
  ok('LCL で荷姿が無い：個数・重さ・大きさを聞く（コンテナは聞かない）', ['pcs', 'kg', 'size'].every(k => kl.includes(k)) && !kl.includes('cont'), kl);
  const kl2 = await keys(Object.assign({}, full, { mode: 'air', containers: [], packages: [{ pkg: 'カートン', qty: '3', l: '50', w: '40', h: '30', kgEach: '', kgTotal: '60' }] }), '12月上旬', 'ai');
  ok('航空で荷姿がそろっている：個数・重さ・大きさは聞かない', !kl2.some(k => ['pcs', 'kg', 'size'].includes(k)), kl2);
  const kd = await keys(Object.assign({}, full, { incoterms: 'DDP' }), '12月上旬', 'ai');
  ok('DDP：配送先の住所と関税・消費税の扱いを聞く', kd.includes('deliv') && kd.includes('duty'), kd);
  ok('DDP でも配送先が読めていれば住所は聞かない', !(await keys(Object.assign({}, full, { incoterms: 'DDP', deliveries: [{ place: 'Hanoi', country: 'VN' }] }), '12月上旬 関税は元払い', 'ai')).some(k => k === 'deliv' || k === 'duty'));
  ok('EXW：集荷先の住所を聞く', (await keys(Object.assign({}, full, { incoterms: 'EXW' }), '12月上旬', 'ai')).includes('pickup'));
  ok('CIF：保険の金額を聞く・インボイスの話があれば聞かない', (await keys(Object.assign({}, full, { incoterms: 'CIF' }), '12月上旬', 'ai')).includes('ins') && !(await keys(Object.assign({}, full, { incoterms: 'CIF' }), '12月上旬 インボイス金額は USD 20,000', 'ai')).includes('ins'));
  ok('危険品：SDS と UN 番号を聞く・SDS があれば聞かない', (await keys(Object.assign({}, full, { hazmat: 'dg' }), '12月上旬', 'ai')).includes('sds') && !(await keys(Object.assign({}, full, { hazmat: 'dg' }), '12月上旬 SDS 添付します', 'ai')).includes('sds'));
  ok('出発地は集荷地だけでもよい', !(await keys(Object.assign({}, full, { pol: '', pickups: [{ place: '川崎市', country: 'JP' }] }), '12月上旬', 'ai')).includes('from'));

  // 画面：AI を使わずに読む → 確認画面の先頭に一覧と聞き返しの文
  await p.evaluate(() => window.routeAiOpen()); await p.waitForTimeout(200);
  await p.evaluate(() => { const ta = document.getElementById('raText'); ta.value = 'LCL でお見積りをお願いします。TOKYO から BUSAN まで。'; ta.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-ra="rule"]').click(); });
  await p.waitForTimeout(200);
  const v1 = await p.evaluate(() => ({ items: [...document.querySelectorAll('#raMiss .ra-miss-it')].map(li => li.dataset.mk), first: document.getElementById('raBody').firstElementChild && document.getElementById('raBody').querySelector('.ra-desc + .ra-miss') !== null,
    text: document.getElementById('raMissText').value, sub: !!document.querySelector('#raMiss .ra-miss-it[data-mk="cargo"] .ra-miss-sub'), n: document.querySelector('#raMiss .ra-miss-n').textContent }));
  ok('画面：確認画面に「足りない情報」の一覧（説明の次・表の前）', v1.first && ['inco', 'cargo', 'haz', 'date', 'pcs', 'kg', 'size'].every(k => v1.items.includes(k)) && !v1.items.includes('mode') && !v1.items.includes('from'), v1);
  ok('画面：AI を使わずに読んだときは「読んでいない項目」と添える', v1.sub, v1);
  ok('画面：聞き返しの文（日本語）に番号つきで並ぶ', /^お世話になっております/.test(v1.text) && /1\. 貿易条件/.test(v1.text) && /よろしくお願いいたします。$/.test(v1.text), v1.text);
  await p.evaluate(() => document.querySelector('#raMiss .ra-miss-it[data-mk="inco"] .ra-miss-ck').click()); await p.waitForTimeout(100);
  const t2 = await p.evaluate(() => document.getElementById('raMissText').value);
  ok('画面：チェックを外すと文から消え、番号を振り直す', !/貿易条件（インコタームズ/.test(t2) && /1\. 品名/.test(t2), t2);
  await p.evaluate(() => document.querySelector('#raMiss [data-lang="en"]').click()); await p.waitForTimeout(100);
  const t3 = await p.evaluate(() => ({ v: document.getElementById('raMissText').value, sel: document.querySelector('#raMiss [data-lang="en"]').getAttribute('aria-selected') }));
  ok('画面：English に切り替えると英語の文', /^Thank you for your inquiry/.test(t3.v) && /Commodity/.test(t3.v) && !/Incoterms/.test(t3.v) && t3.sel === 'true', t3);
  await p.evaluate(() => document.querySelectorAll('#raMiss .ra-miss-ck').forEach(c => { if (c.checked) c.click(); })); await p.waitForTimeout(100);
  ok('画面：全部外すとコピーは押せない', await p.evaluate(() => document.getElementById('raMissCopy').disabled && document.getElementById('raMissText').value === ''));
  await p.evaluate(() => document.querySelectorAll('#raMiss .ra-miss-ck').forEach(c => c.click())); await p.waitForTimeout(100);
  ok('画面：入れるボタンは今までどおり', await p.evaluate(() => /チェックした \d+ 項目を入れる/.test(document.getElementById('raApply').textContent)));
  if (process.env.SHOT) { await p.evaluate(() => document.querySelector('#raMiss [data-lang="ja"]').click()); await p.waitForTimeout(100); await p.screenshot({ path: path.join(process.env.SHOT, '足りない情報-' + (process.env.W ? 'スマホ' : 'PC') + '.png') }); }
  // 戻って読み直すと作り直す
  await p.evaluate(() => { document.querySelector('[data-ra="back"]').click(); }); await p.waitForTimeout(100);
  await p.evaluate(() => { const ta = document.getElementById('raText'); ta.value = 'FOB 条件、FCL 40HC×1 で TOKYO から BUSAN まで。品名は機械部品、一般貨物。12月上旬出荷。'; ta.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-ra="rule"]').click(); });
  await p.waitForTimeout(200);
  const v2 = await p.evaluate(() => ({ items: [...document.querySelectorAll('#raMiss .ra-miss-it')].map(li => li.dataset.mk), ok: !!document.querySelector('#raMiss.is-ok') }));
  ok('読み直すと一覧も作り直す（品名だけ残る＝AI を使わずに読むと品名は読まない）', v2.items.join() === 'cargo', v2);
  await p.evaluate(() => window.routeAiClose());
  ok('エラーなし', errs.length === 0, errs);
  await b.close(); srv.close();
  const fails = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - fails}/${out.length} PASS`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
