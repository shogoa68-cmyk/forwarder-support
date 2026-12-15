// 明細テーブルの「品名順」の並べ替え（サブコン／パターンの見出し・表全体の［⋯］→ 並び替え）の確認
//   node scripts/design-tests/sort-name-test.js   （EDITOR=v2 で新画面・THEME=classic で現行）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const v2 = process.env.EDITOR === 'v2', th = process.env.THEME;
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=${v2 ? 'v2' : 'v1'}${th ? '&theme=' + th : ''}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('fbFabHintDone_v1', '1'); localStorage.setItem('quoteRemarkSheetSeen_v1', '1'); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => { try { window.qpNewQuote(); } catch (e) {} }); await p.waitForTimeout(1200);
  if (v2) { await p.evaluate(() => { const b = document.querySelector('[data-e2s="4"]'); b && b.click(); }); await p.waitForTimeout(500); }
  // 行（とリマーク）の並び：品名、リマークは「※文」
  const order = sv => p.evaluate(sv => [...document.querySelectorAll('#tableBody tr:not([data-virtual])')].filter(t => t.dataset.type !== 'subtotal').filter(t => {
    if (!sv) return true;
    if (t.dataset.type === 'remark') { const par = document.getElementById('row-' + t.dataset.parentId); return par && par.querySelector('[data-field="sv"]')?.value === sv; }
    return t.querySelector('[data-field="sv"]')?.value === sv;
  }).map(t => t.dataset.type === 'remark' ? '※' + (t.querySelector('textarea,input[type="text"]')?.value || '') : (t.querySelector('[data-field="nm"]')?.value || '(空)')), sv);

  // 準備：A運輸に 5 行（空の品名・小文字・日本語・数字を含む）＋ THC の下にリマーク、B海運に 2 行
  await p.evaluate(() => {
    const set = (id, f, v) => { const e = document.getElementById(`${f}-${id}`); if (e) { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); } };
    const first = [...document.querySelectorAll('#tableBody tr:not([data-virtual])')].filter(t => !t.dataset.type)[0].id.replace('row-', '');
    const data = [['A運輸', 'THC'], ['A運輸', ''], ['A運輸', 'しょるい代'], ['A運輸', 'b/l fee'], ['A運輸', 'Doc 10'], ['A運輸', 'Doc 9'], ['A運輸', 'CFS'], ['B海運', 'ZZ'], ['B海運', 'AA']];
    let id = first; window.__ids = {};
    data.forEach((d, i) => {
      if (i > 0) id = String(window.addRowAfter(id));
      set(id, 'sv', d[0]); set(id, 'nm', d[1]); set(id, 'pq', '1'); set(id, 'pp', '100');
      window.__ids[d[1] || '(空)'] = id;
    });
    window.renderSubconGroups();
  });
  await p.waitForTimeout(300);
  const thcId = await p.evaluate(() => window.__ids.THC);
  const hasRemark = await p.evaluate(id => { if (typeof window.insertRemarkRow !== 'function') return false; window.insertRemarkRow(id); return true; }, thcId);
  if (hasRemark) await p.evaluate(id => { const r = document.querySelector(`#tableBody tr[data-type="remark"][data-parent-id="${id}"]`); const i = r && r.querySelector('textarea,input[type="text"]'); if (i) { i.value = 'THCの注'; i.dispatchEvent(new Event('input', { bubbles: true })); } }, thcId);
  await p.waitForTimeout(300);
  console.log('before', JSON.stringify(await order('A運輸')));
  await p.waitForTimeout(1000);   // 入力の分の「元に戻す」の記録が済むのを待つ（人の操作の間合い）

  // 見出しの入口
  if (v2) {
    await p.click('#tableBody tr.subcon-group-header .gb-more'); await p.waitForTimeout(150);
    const its = await p.$$eval('#gbMenu .gb-mi', a => a.map(x => x.textContent));
    ok('新画面：サブコン見出しの［⋯］に「品名の順に並べる」がある', its.some(t => /品名の順に並べる/.test(t)), its);
    await p.evaluate(() => [...document.querySelectorAll('#gbMenu .gb-mi')].find(x => /品名の順/.test(x.textContent)).click());
  } else {
    ok('サブコン見出しに「⇅品名」ボタンがある', await p.evaluate(() => !!document.querySelector('#tableBody tr.subcon-group-header .subcon-group-sort-name')));
    await p.evaluate(() => [...document.querySelectorAll('#tableBody tr.subcon-group-header')].find(h => h.dataset.svLabel === 'A運輸').querySelector('.subcon-group-sort-name').click());
  }
  await p.waitForTimeout(400);
  const exp = ['b/l fee', 'CFS', 'Doc 9', 'Doc 10', 'THC'].concat(hasRemark ? ['※THCの注'] : []).concat(['しょるい代', '(空)']);
  const got = await order('A運輸');
  ok('A運輸の中が品名順（大小文字を区別しない・数字は数の大きさ・英語→日本語・空は最後・リマークは親と一緒）', JSON.stringify(got) === JSON.stringify(exp), got);
  ok('B海運は動かない', JSON.stringify(await order('B海運')) === JSON.stringify(['ZZ', 'AA']), await order('B海運'));

  await p.waitForTimeout(1000);
  // 表全体の［⋯］→ 並び替え…
  ok('表全体の「並び替え…」に「品名順」がある', await p.evaluate(() => !!document.querySelector('.sort-type-select option[value="name"]')));
  await p.evaluate(() => { const s = document.querySelector('.sort-type-select'); s.value = 'name'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.waitForTimeout(400);
  ok('表全体で品名順にすると B海運の中も AA→ZZ', JSON.stringify(await order('B海運')) === JSON.stringify(['AA', 'ZZ']), await order('B海運'));
  ok('A運輸の中は品名順のまま', JSON.stringify(await order('A運輸')) === JSON.stringify(exp), await order('A運輸'));
  // 元に戻す（Ctrl+Z）：並べ替える前の並びへ戻る
  await p.waitForTimeout(800);
  await p.evaluate(() => { document.activeElement && document.activeElement.blur(); });
  await p.evaluate(() => (typeof window.undoQuote === 'function' ? window.undoQuote() : document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))));
  await p.waitForTimeout(600);
  ok('元に戻す（Ctrl+Z）で表全体の並べ替えの前（B海運は ZZ→AA）に戻る', JSON.stringify(await order('B海運')) === JSON.stringify(['ZZ', 'AA']), await order('B海運'));
  ok('ページのエラーなし', !errs.length, errs);
  console.log(fails ? `\n${fails} 件失敗` : '\nすべて合格');
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
