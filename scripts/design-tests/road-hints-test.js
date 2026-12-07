// 🚚 国内陸送の注意点（data/road-rules.js・js/quote/road-hints.js）：コンテナ・荷姿の寸法と重さ・危険品から項目を選ぶ／リマークに入れる。
//   node scripts/design-tests/road-hints-test.js   （既定は Industry・新画面／CLASSIC=1／EDITOR=v1／W=390）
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
  const v1 = process.env.EDITOR === 'v1';
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html${v1 ? '?editor=v1' : '?editor=v2'}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: +(process.env.W || 1400), height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(cl => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify(cl ? { site: false, doc: false } : { site: true, doc: true })); } catch (e) {} }, !!process.env.CLASSIC);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); p.setDefaultTimeout(10000);
  let FAIL = 0; const ok = (n, c, d) => { if (!c) FAIL++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(1000);
  const ids = () => p.evaluate(() => window.rdhTargets().map(x => x.id));
  const refresh = () => p.evaluate(() => window.rdhRefresh());

  ok('データが読み込まれている（20 項目前後・全項目に出典）', await p.evaluate(() => (window.ROAD_RULES || []).length >= 15 && window.ROAD_RULES.every(r => r.src && r.src.length && r.checked)));
  await refresh();
  ok('最初（何も入れていない）は帯を出さない', await p.evaluate(() => { const b = document.getElementById('rdhBar'); return !!b && b.hidden; }));
  ok('帯は物量情報の先頭にある', await p.evaluate(() => document.getElementById('volumeBody').firstElementChild.id === 'rdhBar'));

  // 背高コンテナ
  await p.evaluate(() => { window.setContainerChip("40'HC", 2); window.rdhRefresh(); });
  let t = await ids();
  ok("40'HC で「高さ 4.1m」（必須）と「特殊車両通行許可」（参考）が出る", t.includes('cnt-hc') && t.includes('cnt-tokusha'), t);
  ok('45ft の項目は出ない', !t.includes('cnt-45'), t);
  ok('帯に「必須 1」が出る', await p.evaluate(() => { const b = document.getElementById('rdhBar'); return !b.hidden && /国内陸送の注意点/.test(b.textContent) && /必須 1/.test(b.textContent); }));
  ok('陸送の区間が無いときは「国内の陸送の手配なし」', await p.evaluate(() => /国内の陸送の手配なし/.test(document.getElementById('rdhBar').textContent)));
  ok('陸送の区間が無いときは過積載の参考は出さない', !t.includes('overload'), t);
  await p.evaluate(() => { window.toggleZone(1); window.rdhRefresh(); });
  t = await ids();
  ok('出発地側を ON にすると区間名と過積載（参考）が出る', t.includes('overload') && await p.evaluate(() => /出発地側（集荷）/.test(document.getElementById('rdhBar').textContent)), t);

  // 1 本あたり重い
  await p.evaluate(() => { window.setContainerChip("40'HC", 1); });
  await p.evaluate(() => { window.addPackingRowsBulk([{ pkg: '機械', qty: 1, l: 520, w: 280, h: 260, kg: 12000 }]); window.rdhRefresh(); });
  t = await ids();
  ok('幅 2.8m で「幅 2.5m 超」（必須）', t.includes('pc-width'), t);
  ok('高さ 2.6m で「3.8m を超えるおそれ」（要注意）', t.includes('pc-height') && !t.includes('pc-height-over'), t);
  ok('1 個 12t で「重い貨物」', t.includes('pc-heavy'), t);
  const why = await p.evaluate(() => window.rdhTargets().find(x => x.id === 'pc-width').why);
  ok('当てはまった理由に寸法が出る', /2\.8m/.test(why), why);
  ok('必須が先に並ぶ', await p.evaluate(() => { const l = window.rdhTargets().map(x => x.level); return l.indexOf('must') < l.indexOf('caution') && l.lastIndexOf('must') < l.indexOf('info'); }));

  // 危険物：第 4 類と第 1 類（一緒に積めない）
  await p.evaluate(() => {
    window.setHazmatChip('危険品あり（クラス要確認）');
    document.getElementById('hz-entries-data').value = JSON.stringify([{ un: 'UN1263', cls: 'クラス3（引火性液体）', fireLaw: '第4類（引火性液体）' }, { un: 'UN1479', cls: 'クラス5.1（酸化性物質）', fireLaw: '第1類（酸化性固体）' }]);
    window.rdhRefresh();
  });
  t = await ids();
  ok('消防法の運搬の基準・トンネル・混載できない組み合わせが出る', t.includes('fire-carry') && t.includes('tunnel') && t.includes('fire-mix'), t);
  ok('消防法の類が入っていれば「類別が未選択」は出ない', !t.includes('fire-check'), t);
  await p.evaluate(() => { document.getElementById('hz-entries-data').value = JSON.stringify([{ cls: 'クラス3', fireLaw: '第4類（引火性液体）' }, { cls: 'クラス4.1', fireLaw: '第2類（可燃性固体）' }]); window.rdhRefresh(); });
  ok('第 2 類と第 4 類は一緒に積めるので混載の項目は出ない', !(await ids()).includes('fire-mix'));
  await p.evaluate(() => { document.getElementById('hz-entries-data').value = JSON.stringify([{ cls: 'クラス2.1（引火性ガス）' }]); window.rdhRefresh(); });
  t = await ids();
  ok('クラス 2 で高圧ガス・消防法の類が無いと「類別が未選択」', t.includes('gas') && t.includes('fire-check') && !t.includes('fire-carry'), t);

  // 開いてリマークに入れる
  await p.evaluate(() => document.querySelector('#rdhBar [data-rdh="tog"]').click()); await p.waitForTimeout(150);
  ok('開くと項目・理由・出典が並ぶ', await p.evaluate(() => { const b = document.getElementById('rdhBar'); return b.querySelectorAll('.rdh-it').length > 3 && /当てはまった理由/.test(b.textContent) && !!b.querySelector('.rdh-src a[href^="https://laws.e-gov.go.jp/"]'); }));
  if (v1) await p.evaluate(() => window.rmsOpen && window.rmsOpen());
  await p.evaluate(() => { window.quoteIsViewMode = () => false; document.getElementById('remarkTextarea').value = '既存の文'; });
  const txt = await p.evaluate(() => { const b = document.querySelector('#rdhBar [data-rdh="ins"]'); const t = b.closest('.rdh-rm').querySelector('.rdh-rm-t').textContent; b.click(); return t; });
  await p.waitForTimeout(150);
  ok('［＋ リマークに入れる］で例文がリマークの最後に入る', await p.evaluate(t => { const v = document.getElementById('remarkTextarea').value; return v.startsWith('既存の文\n') && v.endsWith(t); }, txt));
  ok('入れた項目は「✓ リマークに入っています」', await p.evaluate(() => /リマークに入っています/.test(document.getElementById('rdhBar').textContent)));
  for (let k = 0; k < 6; k++) {   // 残りの必須の例文を 1 件ずつ（まとめるボタンは 2 件以上のときだけ出る）
    const more = await p.evaluate(() => { const b = document.querySelector('#rdhBar .lv-must [data-rdh="ins"]') || document.querySelector('#rdhBar [data-rdh="insall"]'); if (b) b.click(); return !!b; });
    await p.waitForTimeout(120); if (!more) break;
  }
  const v = await p.evaluate(() => document.getElementById('remarkTextarea').value);
  ok('必須の例文がすべてリマークに入り「リマーク未記入」が消える', await p.evaluate(() => !/リマーク未記入/.test(document.getElementById('rdhBar').textContent)), v);
  ok('同じ文は重ねて入れない', v.split('\n').length === new Set(v.split('\n')).size, v);
  // 当てはまらない項目も表示
  await p.evaluate(() => document.querySelector('#rdhBar [data-rdh="all"]').click()); await p.waitForTimeout(150);
  ok('「当てはまらない項目も表示」で全項目の一覧になる', await p.evaluate(() => document.querySelectorAll('#rdhBar .rdh-it').length === window.ROAD_RULES.length));

  ok('JS エラーなし', errs.length === 0, errs);
  console.log(FAIL ? 'FAIL ' + FAIL : 'ALL PASS');
  await b.close(); srv.close(); process.exit(FAIL ? 1 : 0);
})();
