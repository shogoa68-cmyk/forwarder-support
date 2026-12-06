// 🌍 国別の注意点を見積に出す（js/quote/country-hints.js）：POL／POD の国・向き・モードで項目を選ぶ／リマークに入れる／出力前の確認。
//   node scripts/design-tests/country-hints-test.js   （既定は Industry・新画面／CLASSIC=1／EDITOR=v1／W=390）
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
  const set = async (dir, pol, pod, mode) => {
    await p.evaluate(([dir, pol, pod, mode]) => {
      window.setDirection(dir);
      const f = (id, v) => { const el = document.getElementById(id); if (el) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } };
      f('z2PolCountry', pol); f('z2PodCountry', pod);
      const m = document.getElementById('cond-mode'); if (m) m.value = mode;
      window.cyhRefresh();
    }, [dir, pol, pod, mode]);
    await p.waitForTimeout(200);
  };

  ok('最初（国が無い）は帯を出さない', await p.evaluate(() => { const b = document.getElementById('cyhBar'); return !!b && b.hidden; }));
  await set('export', '日本', '米国', '海上（FCL）');
  const t1 = await p.evaluate(() => window.cyhTargets().map(t => ({ cc: t.cc, side: t.side, dirs: [...new Set(t.items.map(x => x.dir))], modes: [...new Set(t.items.flatMap(x => x.mode))] })));
  ok('輸出・日本→米国：米国（揚げ地）だけ・向きは to／both', t1.length === 1 && t1[0].cc === 'US' && t1[0].side === 'POD' && t1[0].dirs.every(d => d === 'to' || d === 'both'), t1);
  ok('海上なら sea の項目だけ', t1[0] && t1[0].modes.includes('sea'), t1);
  const air = await p.evaluate(() => { document.getElementById('cond-mode').value = '航空（AIR）'; return window.cyhTargets()[0].items.every(x => x.mode.includes('air')); });
  ok('航空にすると air の項目だけ', air);
  await p.evaluate(() => { document.getElementById('cond-mode').value = '海上（FCL）'; window.cyhRefresh(); });
  ok('帯に国名・必須の数・リマーク未記入が出る', await p.evaluate(() => { const b = document.getElementById('cyhBar'); return !b.hidden && /米国|アメリカ/.test(b.textContent) && /必須 \d/.test(b.textContent) && /リマーク未記入/.test(b.textContent); }));
  const g0 = await p.evaluate(() => window.cyhGateItems());
  ok('出力前の確認に「必須の注意点がリマークに入っていません」', g0.length === 1 && /必須/.test(g0[0].msg), g0);
  // 開いてリマークに入れる
  await p.evaluate(() => document.querySelector('#cyhBar [data-cyh="tog"]').click()); await p.waitForTimeout(150);
  ok('開くと項目が並ぶ（必須が先）', await p.evaluate(() => { const li = document.querySelectorAll('#cyhBar .cyh-it'); return li.length > 0 && li[0].classList.contains('lv-must'); }));
  if (v1) await p.evaluate(() => window.rmsOpen && window.rmsOpen());
  await p.evaluate(() => { window.quoteIsViewMode = () => false; document.getElementById('remarkTextarea').value = '既存の文'; });
  const btn = await p.evaluate(() => { const b = document.querySelector('#cyhBar [data-cyh="ins"]'); const t = b.closest('.cyh-rm').querySelector('.cyh-rm-t').textContent; b.click(); return t; });
  await p.waitForTimeout(150);
  ok('［＋ リマークに入れる］で例文がリマークの最後に入る', await p.evaluate(t => { const v = document.getElementById('remarkTextarea').value; return v.startsWith('既存の文\n') && v.endsWith(t); }, btn));
  ok('入れた項目は「✓ リマークに入っています」', await p.evaluate(() => /リマークに入っています/.test(document.getElementById('cyhBar').textContent)));
  const n1 = await p.evaluate(() => document.getElementById('remarkTextarea').value.length);
  await p.evaluate(() => { const b = document.querySelector('#cyhBar [data-cyh="insall"]'); if (b) b.click(); }); await p.waitForTimeout(150);
  await p.evaluate(() => { const b = document.querySelector('#cyhBar [data-cyh="insall"]'); if (b) b.click(); }); await p.waitForTimeout(150);
  const g1 = await p.evaluate(() => window.cyhGateItems());
  const v = await p.evaluate(() => document.getElementById('remarkTextarea').value);
  ok('「まとめて入れる」で必須の例文がそろい、確認の警告が消える', g1.length === 0 && v.length >= n1, g1);
  ok('同じ文は重ねて入れない', v.split('\n').length === new Set(v.split('\n')).size, v);
  // 輸入：積み地の国
  await set('import', 'ベトナム', '日本', '海上（FCL）');
  const t2 = await p.evaluate(() => window.cyhTargets().map(t => ({ cc: t.cc, side: t.side, dirs: [...new Set(t.items.map(x => x.dir))] })));
  ok('輸入・ベトナム→日本：ベトナム（積み地）・向きは from／both', t2.length === 1 && t2[0].cc === 'VN' && t2[0].side === 'POL' && t2[0].dirs.every(d => d === 'from' || d === 'both'), t2);
  // EU 加盟国
  await set('export', '日本', 'ドイツ', '海上（FCL）');
  ok('ドイツには EU 共通の項目も出る（ICS2 など）', await p.evaluate(() => window.cyhTargets()[0]?.items.some(x => x._from === 'EU')));
  ok('「詳しく見る」で国別の注意点のその国が開く', await (async () => {
    await p.evaluate(() => { const b = document.getElementById('cyhBar'); if (!b.classList.contains('is-open')) b.querySelector('[data-cyh="tog"]').click(); b.querySelector('[data-cyh="open"]').click(); }); await p.waitForTimeout(300);
    return p.evaluate(() => document.getElementById('tab-countryrules').classList.contains('active') && /ドイツ/.test(document.querySelector('.cyr-dh h3')?.textContent || ''));
  })());
  ok('JS エラーなし', errs.length === 0, errs);
  console.log(FAIL ? 'FAIL ' + FAIL : 'ALL PASS');
  await b.close(); srv.close(); process.exit(FAIL ? 1 : 0);
})();
