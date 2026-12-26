// Design 50 案A：ステップ④「費用」＝明細 1 行を 1 段（js/quote/cost-a.js）。
//   node scripts/design-tests/cost-a-test.js   （THEME=classic で現行・OUT=<dir> で写真）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const th = process.env.THEME;
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=v2${th ? '&theme=' + th : ''}`;
  const OUT = process.env.OUT;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('fbFabHintDone_v1', '1'); localStorage.setItem('fwd.editorV2', '1'); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('dialog', d => d.accept('5'));
  await p.goto(URL); await p.waitForTimeout(700);
  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(800);
  await p.evaluate(() => window.editorV2Go(4, true)); await p.waitForTimeout(300);
  await p.evaluate(() => {
    const rows = [['ONE', 'FCL案', '海上運賃', '2', '20GP', 'USD', '1000', '200', ''], ['ONE', 'FCL案', 'THC', '2', '20GP', 'JPY', '35000', '5000', '港で確認'], ['ONE', 'LCL案', 'LCL運賃', '3', 'RT', 'USD', '40', '10', ''], ['山田運送', '', '国内陸送', '1', '台', 'JPY', '45000', '5000', '']];
    rows.forEach((v, i) => { if (i) window.addRow(); const trs = [...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')]; const tr = trs[trs.length - 1]; const f = (n, x) => { const e = tr.querySelector(`[data-field="${n}"]`); if (!e) return; e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }; f('sv', v[0]); f('pt', v[1]); f('nm', v[2]); f('pq', v[3]); f('un', v[4]); f('pc', v[5]); f('bc', v[5]); f('pp', v[6]); f('mk', v[7]); f('nt', v[8]); });
    [...document.querySelectorAll('#tableBody tr.ca-row, #tableBody tr:not([data-virtual]):not([data-type])')][1].querySelector('.row-pending-btn').click();
  });
  await p.waitForTimeout(700);
  const rows = () => p.evaluate(() => [...document.querySelectorAll('#tableBody tr.ca-row')].map(tr => ({ h: Math.round(tr.getBoundingClientRect().height), nm: tr.querySelector('[data-field="nm"]').value })));
  const r0 = await rows();
  ok('④：明細の行は 1 段（高さ 40〜50px）', r0.length === 4 && r0.every(x => x.h >= 38 && x.h <= 52), r0);
  const cols = await p.evaluate(() => { const tr = document.querySelector('#tableBody tr.ca-row'); const x = s => { const e = tr.querySelector(s); return e ? Math.round(e.getBoundingClientRect().left) : null; }; return { nm: x('[data-field="nm"]'), pq: x('[data-field="pq"]'), pc: x('select[data-field="pc"]'), pp: x('[data-field="pp"]'), mk: x('[data-field="mk"]'), bp: x('[data-field="bp"]'), st: x('td.subtotal-cell'), pr: x('td.profit-cell'), more: x('.row-acts-hint') }; });
  ok('④：左から 項目名｜数量×単位｜仕入（左に通貨）｜＋乗せ幅｜売｜小計｜粗利｜⋯', ['nm', 'pq', 'pc', 'pp', 'mk', 'bp', 'st', 'pr', 'more'].every((k, i, a) => i === 0 || cols[a[i - 1]] < cols[k]), cols);
  ok('④：サブコン・パターン・備考・カテゴリ・課税・売の通貨は行に出さない（行の詳細の中）', await p.evaluate(() => { const tr = document.querySelector('#tableBody tr.ca-row'); return ['[data-field="sv"]', '[data-field="pt"]', '[data-field="nt"]', 'select.w-cat', '[data-field="tx"]', 'select[data-field="bc"]'].every(s => { const e = tr.querySelector(s); return !!e && !e.getClientRects().length; }); }));
  ok('④：備考は項目名の後ろに灰で「· 備考」・要調査は橙の札', await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[1]; return tr.querySelector('.ca-note').textContent === '· 港で確認' && /要調査/.test(tr.querySelector('.ca-badge.is-warn').textContent); }));
  ok('④：外貨の行は小計の下に「≈ ¥」', await p.evaluate(() => /≈¥360,000/.test(document.querySelector('#tableBody tr.ca-row td.subtotal-cell').textContent)));
  ok('④：列見出しは「仕入｜＋乗せ幅｜売」・「小計（売）」・「粗利」', await p.evaluate(() => { const t = document.querySelector('#quoteTable thead tr').textContent; return /仕入/.test(t) && /＋乗せ幅/.test(t) && /小計（売）/.test(t) && /粗利/.test(t); }));
  // 上の操作の行
  ok('上の操作の行：［＋ サブコンを追加］（主）［📦 チャージから追加］［⋯］・見出しの説明は出さない', await p.evaluate(() => { const v = s => { const e = document.querySelector(s); return !!e && !!e.getClientRects().length; }; return v('#tableWrap .quote-cmdbar [data-f="openAddSubconFrame"]') && /チャージから追加/.test(document.querySelector('#tableWrap .quote-cmdbar [data-f="lcOpenPicker"]').textContent) && v('#caMoreBtn') && !v('#e2CostBar') && !v('#tableWrap > .section-desc'); }));
  await p.click('#caMoreBtn'); await p.waitForTimeout(150);
  const bm = await p.evaluate(() => [...document.querySelectorAll('.ca-menu .ca-mi')].map(x => x.textContent));
  ok('［⋯］：すべて開く／閉じる・小計行・追加する位置・表の設定', ['すべて開く', 'すべて閉じる', '＝ 小計行を足す'].every(t => bm.includes(t)) && bm.some(t => /追加する位置/.test(t)) && bm.some(t => /表の設定/.test(t)), bm);
  await p.keyboard.press('Escape');
  // 行の詳細
  await p.evaluate(() => document.querySelectorAll('#tableBody tr.ca-row')[1].querySelector('td.qty-cell').click()); await p.waitForTimeout(200);
  ok('行の詳細：行の何もない所を押しても開かない', await p.evaluate(() => !document.querySelectorAll('#tableBody tr.ca-row')[1].classList.contains('ca-open')));
  await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[1]; tr.focus(); tr.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }); await p.waitForTimeout(150);
  ok('行の詳細：行で Enter を押しても開かない', await p.evaluate(() => !document.querySelectorAll('#tableBody tr.ca-row')[1].classList.contains('ca-open')));
  await p.evaluate(() => document.querySelectorAll('#tableBody tr.ca-row')[1].querySelector('[data-ca="tog"]').click()); await p.waitForTimeout(200);
  const d = await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[1]; const pn = tr.querySelector('.row-detail-panel'); const v = s => { const e = pn.querySelector(s); return !!e && !!e.getClientRects().length; }; return { open: tr.classList.contains('ca-open'), w: Math.round(pn.getBoundingClientRect().width), tw: Math.round(document.getElementById('tableBody').getBoundingClientRect().width), title: pn.querySelector('.ca-dtitle').textContent, note: v('[data-field="nt"]'), cat: v('select.w-cat'), tax: v('[data-field="tx"]'), bc: v('select[data-field="bc"]'), chips: [...pn.querySelectorAll('.ca-chip[data-ca-q]')].map(x => x.textContent), more: pn.querySelector('.ca-dmore').hidden }; });
  ok('行の詳細：［▸ 詳細］を押すと、行の下に全幅で開く', d.open && d.w >= d.tw - 4, d);
  ok('行の詳細：見出し「THC の詳細」・備考／カテゴリ／課税／売の通貨', d.title === 'THC の詳細' && d.note && d.cat && d.tax && d.bc, d);
  {
    const r = await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[1]; const sl = tr.querySelector('[data-ca-slot="tax"]'); const cb = sl.querySelector('[data-field="tx"]'); const a = sl.getBoundingClientRect(), c = cb.getBoundingClientRect(), t = sl.querySelector('span').getBoundingClientRect(); return { tag: sl.tagName, before: cb.checked, txt: [t.x + t.width / 2, t.y + t.height / 2], empty: [a.right - 4, c.y + c.height / 2], cbw: Math.round(c.width), box: [c.x + c.width / 2, c.y + c.height / 2] }; });
    await p.mouse.click(...r.txt); await p.mouse.click(...r.empty);
    const after1 = await p.evaluate(() => document.querySelectorAll('#tableBody tr.ca-row')[1].querySelector('[data-field="tx"]').checked);
    ok('課税：「課税」の文字・欄の空いた所を押しても切り替わらない', r.tag !== 'LABEL' && after1 === r.before && r.cbw <= 20, r);
    await p.mouse.click(...r.box);
    const after2 = await p.evaluate(() => document.querySelectorAll('#tableBody tr.ca-row')[1].querySelector('[data-field="tx"]').checked);
    ok('課税：チェック欄そのものを押すと切り替わる', after2 === !r.before);
    await p.mouse.click(...r.box);
  }
  ok('行の詳細：単価の扱い［0円で載せる］［MIN］［幅］［%］＋［さらに ▾］（閉じている）', JSON.stringify(d.chips) === JSON.stringify(['0円で載せる', 'MIN', '幅', '%']) && d.more, d.chips);
  await p.evaluate(() => document.querySelectorAll('#tableBody tr.ca-row')[1].querySelector('[data-ca="more"]').click()); await p.waitForTimeout(100);
  ok('行の詳細：［さらに］で 単価のオプション・貿易条件・表示条件・有効期間 が出る', await p.evaluate(() => { const pn = document.querySelectorAll('#tableBody tr.ca-row')[1].querySelector('.ca-dmore'); return !pn.hidden && !!pn.querySelector('.row-mode-btns') && !!pn.querySelector('.ic-group') && !!pn.querySelector('.cn-group') && !!pn.querySelector('.w-valid'); }));
  await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[1]; tr.querySelector('.ca-chip[data-ca-q="min-mode-btn"]').click(); }); await p.waitForTimeout(150);
  ok('行の詳細：［MIN］を押すと元の MIN ボタンと同じ（MIN の欄が使える・チップが主色）', await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[1]; return tr.querySelector('.ca-chip[data-ca-q="min-mode-btn"]').classList.contains('is-on'); }));
  await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[1]; tr.querySelector('.ca-chip[data-ca-q="min-mode-btn"]').click(); });
  // 詳細の中の欄を直すと、行の計算に効く（同じ <tr> の中なので）
  await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[1]; const t = tr.querySelector('[data-field="tx"]'); t.checked = true; t.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(200);
  ok('行の詳細の「課税」を ON にすると、項目名の先頭に「*」（計算・保存は従来どおり）', await p.evaluate(() => /^\*/.test(document.querySelectorAll('#tableBody tr.ca-row')[1].querySelector('[data-field="nm"]').value)));
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  ok('行の詳細：Esc で閉じる', await p.evaluate(() => !document.querySelector('#tableBody tr.ca-open')));
  // 行の［⋯］
  await p.evaluate(() => document.querySelectorAll('#tableBody tr.ca-row')[0].querySelector('.row-acts-hint').click()); await p.waitForTimeout(150);
  const rm = await p.evaluate(() => [...document.querySelectorAll('.ca-menu .ca-mi')].map(x => x.textContent));
  ok('行の［⋯］：行の詳細・複製・入力完了・要調査・見積書に出さない・削除', ['行の詳細', '⧉ 複製', '削除'].every(t => rm.includes(t)) && rm.some(t => /入力完了/.test(t)) && rm.some(t => /要調査/.test(t)) && rm.some(t => /見積書に出さない/.test(t)), rm);
  await p.evaluate(() => [...document.querySelectorAll('.ca-menu .ca-mi')].find(x => /入力完了/.test(x.textContent)).click()); await p.waitForTimeout(150);
  ok('入力完了は札にせず、項目名の後ろに緑の ✓', await p.evaluate(() => { const tr = document.querySelector('#tableBody tr.ca-row'); return !!tr.querySelector('.ca-done') && !tr.querySelector('.ca-badge'); }));
  // 見出し・小計・合計
  const g = await p.evaluate(() => {
    const v = e => !!e && !!e.getClientRects().length;
    const ptSub = [...document.querySelectorAll('#tableBody tr.subcon-pattern-subtotal')].filter(v).length;
    const grpSub = [...document.querySelectorAll('#tableBody tr.subcon-group-subtotal')].filter(v).length;
    const ph = document.querySelector('#tableBody tr.subcon-subgroup-header.is-pattern:not(.is-pt-solo)');
    return { ptSub, grpSub, ptn: ph && ph.querySelector('.ca-ptn').textContent, cat: v(ph && ph.querySelector('.pt-cat-inline')), cost: v(ph && ph.querySelector('.gb-m-c')), add: [...document.querySelectorAll('#tableBody .subcon-subtotal-add-btn')].some(v), total: (document.getElementById('caTotal') || {}).textContent, tfoot: v(document.querySelector('#quoteTable tfoot tr')) };
  });
  ok('小計：パターンが 2 つ以上のサブコン（ONE）だけパターンの小計・サブコン小計は出さない', g.ptSub === 2 && g.grpSub === 0, g);
  ok('パターン見出し：「· 2行」・（カテゴリなし）と仕入は出さない', g.ptn === '· 2行' && !g.cat && !g.cost, g);
  ok('小計の行の［＋ 行追加］は出さない', !g.add, g);
  ok('合計は薄い 1 行「合計（JPY 換算）… 売 ¥… · 仕入 ¥… · 粗利 …%」（濃い帯は出さない）', /合計（JPY 換算）/.test(g.total) && /売 ¥512,500/.test(g.total) && /粗利 \d+\.\d%/.test(g.total) && !g.tfoot, g);
  if (OUT) await p.screenshot({ path: path.join(OUT, 'cost-a-pc' + (th ? '-' + th : '') + '.png') });
  // パターン見出しの［⠿］でパターンごと並べ替え（同じサブコン内）
  const ptDrag = async (fromName, toName) => {
    const g = await p.evaluate(({ fromName, toName }) => { const hs = [...document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern')];
      const a = hs.find(h => h.textContent.includes(fromName)), t = hs.find(h => h.textContent.includes(toName)); if (!a || !t) return null;
      a.scrollIntoView({ block: 'center' }); const gr = a.querySelector('.subcon-subgroup-grip').getBoundingClientRect(), tr = t.getBoundingClientRect();
      return { ax: gr.x + gr.width / 2, ay: gr.y + gr.height / 2, tx: tr.x + 60, ty: tr.y + 3, vis: gr.width > 0, hit: document.elementFromPoint(gr.x + gr.width / 2, gr.y + gr.height / 2)?.classList.contains('subcon-subgroup-grip') }; }, { fromName, toName });
    if (!g) return null;
    await p.mouse.move(g.ax, g.ay); await p.mouse.down(); await p.mouse.move(g.ax, g.ay + 6, { steps: 3 }); await p.mouse.move(g.tx, g.ty, { steps: 10 }); await p.mouse.up(); await p.waitForTimeout(500);
    return g; };
  const ptOrder = () => p.evaluate(() => [...document.querySelectorAll('#tableBody tr.ca-row')].filter(tr => tr.querySelector('[data-field="sv"]').value === 'ONE').map(tr => tr.querySelector('[data-field="pt"]').value).join(','));
  const pg = await ptDrag('LCL案', 'FCL案'); const po = await ptOrder();
  ok('パターン見出しに［⠿］が見えて押せる', !!pg && pg.vis && pg.hit, pg);
  ok('［⠿］をドラッグすると、パターンごと並べ替わる（LCL案 → FCL案の前）', po === 'LCL案,FCL案,FCL案', po);
  await ptDrag('FCL案', 'LCL案');
  ok('もう一度ドラッグで元の並びに戻せる', (await ptOrder()) === 'FCL案,FCL案,LCL案', await ptOrder());
  // 選んだ行の帯
  await p.evaluate(() => [...document.querySelectorAll('#tableBody tr.ca-row .row-select-chk')].slice(0, 2).forEach(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })); await p.waitForTimeout(200);
  const sel = await p.evaluate(() => { const s = document.getElementById('caSel'); return { vis: !s.hidden && !!s.getClientRects().length, n: s.querySelector('.ca-sel-n').textContent, btns: [...s.querySelectorAll('button')].map(x => x.textContent), cm: !!document.querySelector('#tableWrap .quote-cmdbar .cmdbar-main').getClientRects().length }; });
  ok('選んだ行の帯：「2 行を選択」＋複製・別のサブコンへ移す・見積書に出さない・数量をまとめて変更・削除・選択を外す', sel.vis && sel.n === '2 行を選択' && ['⧉ 複製', '⇄ 別のサブコンへ移す', '見積書に出さない', '数量をまとめて変更', '削除', '✕ 選択を外す'].every(t => sel.btns.includes(t)) && !sel.cm, sel);
  if (OUT) await p.screenshot({ path: path.join(OUT, 'cost-a-select' + (th ? '-' + th : '') + '.png') });
  await p.evaluate(() => document.querySelector('#caSel [data-cs="qty"]').click()); await p.waitForTimeout(200);
  ok('数量をまとめて変更：選んだ 2 行の数量が 5 に', await p.evaluate(() => [...document.querySelectorAll('#tableBody tr.ca-row')].slice(0, 2).every(tr => tr.querySelector('[data-field="pq"]').value === '5')));
  ok('まとめての処理が終わると、チェックが外れて帯が消える（数量）', await p.evaluate(() => !document.querySelector('#tableBody .row-select-chk:checked') && document.getElementById('caSel').hidden));
  await p.evaluate(() => { document.querySelectorAll('#tableBody .row-select-chk:checked').forEach(c => { c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); }); [...document.querySelectorAll('#tableBody tr.ca-row .row-select-chk')].slice(0, 2).forEach(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); }); await p.waitForTimeout(250);
  await p.evaluate(() => document.querySelector('#caSel [data-cs="move"]').click()); await p.waitForTimeout(150);
  await p.fill('.ca-move-in', '新運送'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
  ok('別のサブコンへ移す：サブコン欄を書き換える（パターン名はそのまま）', await p.evaluate(() => { const t = [...document.querySelectorAll('#tableBody tr.ca-row')].filter(tr => tr.querySelector('[data-field="sv"]').value === '新運送'); return t.length === 2 && t.every(tr => tr.querySelector('[data-field="pt"]').value === 'FCL案'); }));
  ok('まとめての処理が終わると、チェックが外れる（別のサブコンへ移す）', await p.evaluate(() => !document.querySelector('#tableBody .row-select-chk:checked') && document.getElementById('caSel').hidden));
  await p.evaluate(() => { document.querySelectorAll('#tableBody .row-select-chk:checked').forEach(c => { c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); }); [...document.querySelectorAll('#tableBody tr.ca-row .row-select-chk')].slice(3, 4).forEach(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); }); await p.waitForTimeout(250);
  await p.evaluate(() => document.querySelector('#caSel [data-cs="done"]').click()); await p.waitForTimeout(300);
  ok('［✓ 入力完了］のあともチェックが外れる', await p.evaluate(() => !document.querySelector('#tableBody .row-select-chk:checked') && document.getElementById('caSel').hidden));
  await p.evaluate(() => { document.querySelectorAll('#tableBody .row-select-chk:checked').forEach(c => { c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); }); [...document.querySelectorAll('#tableBody tr.ca-row .row-select-chk')].slice(0, 2).forEach(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); }); await p.waitForTimeout(250);
  await p.evaluate(() => document.querySelector('#caSel [data-cs="qty"]').click()); await p.waitForTimeout(200);
  await p.evaluate(() => document.querySelector('#caSel [data-cs="clear"]') && document.querySelector('#caSel [data-cs="clear"]').click()); await p.waitForTimeout(150);
  ok('［✕ 選択を外す］で帯が消える', await p.evaluate(() => document.getElementById('caSel').hidden));
  // 保存データは変わらない（行の配列）
  ok('保存データ：行の項目はそのまま（gatherAllData の行数 4・品名あり）', await p.evaluate(() => { const d = window.gatherAllData(); const r = (d.rows || []).filter(x => x._type === 'data' || !x._type); return r.length >= 4; }));
  // Design 50r：項目名の欄は列いっぱい・行の［⋯］は枠つき 30px・「パターン」の文字なし・一括解除は［⋯］へ・カテゴリ未設定は「（なし）」
  const r50 = await p.evaluate(() => {
    const tr = document.querySelector('#tableBody tr.ca-row'); const nm = tr.querySelector('[data-field="nm"]'), cell = tr.querySelector('.ca-name');
    const hint = tr.querySelector('.row-acts-hint'), hs = getComputedStyle(hint);
    const leg = document.querySelector('#tableBody tr.subcon-subgroup-header .subcon-subgroup-leg');
    const rst = document.getElementById('doneResetBtn');
    return { nmW: Math.round(nm.getBoundingClientRect().width), cellW: Math.round(cell.getBoundingClientRect().width), hint: [Math.round(hint.getBoundingClientRect().width), Math.round(hint.getBoundingClientRect().height), hs.borderTopWidth],
      leg: leg ? getComputedStyle(leg, '::before').content : 'none', rst: !rst || !rst.getClientRects().length,
      cat0: tr.querySelector('select.w-cat option[value=""]').textContent };
  });
  ok('50r：項目名の欄は列いっぱい（最小 160px）', r50.nmW >= 160 && r50.nmW >= r50.cellW * 0.5, r50);
  ok('50r：行の［⋯］は枠つき 30px', r50.hint[0] === 30 && r50.hint[1] === 30 && r50.hint[2] !== '0px', r50.hint);
  ok('50r：パターン見出しに「パターン」の文字を出さない', r50.leg === 'none' || r50.leg === 'normal', r50.leg);
  ok('50r：カテゴリ未設定の選択肢は「（なし）」', r50.cat0 === '（なし）', r50.cat0);
  ok('50r：［↺ 一括解除］は上の行に出さない', r50.rst);
  await p.evaluate(() => document.getElementById('caMoreBtn').click()); await p.waitForTimeout(150);
  const mi50 = await p.evaluate(() => [...document.querySelectorAll('.ca-menu .ca-mi')].map(x => x.textContent));
  ok('50r：［⋯］に「入力完了をすべて外す（N行）」', mi50.some(t => /^入力完了をすべて外す（\d+行）$/.test(t)), mi50);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.ca-menu .ca-mi')].find(x => /入力完了をすべて外す/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(250);
  const cf = await p.evaluate(() => { const d = document.querySelector('.confirm-overlay, .confirm-dialog'); return d ? d.textContent : ''; });
  ok('50r：押すと確認（uiConfirm）', /入力完了をすべて外しますか/.test(cf), cf.slice(0, 80));
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-dialog button, .confirm-overlay button')].find(x => /すべて外す/.test(x.textContent)); b && b.click(); }); await p.waitForTimeout(300);
  ok('50r：確認すると入力完了がすべて外れる', await p.evaluate(() => !document.querySelector('#tableBody tr[data-done="1"]')));
  // 行の右端の［✓］（入力完了・いつも見える）
  const dv = await p.evaluate(() => { const rows = [...document.querySelectorAll('#tableBody tr.ca-row')]; return rows.length > 0 && rows.every(tr => { const b = tr.querySelector('td.handle-cell > .ca-done-btn'); const h = tr.querySelector('.row-acts-hint'); if (!b || !b.getClientRects().length) return false; const r = b.getBoundingClientRect(), hr = h.getBoundingClientRect(); return r.width >= 28 && r.right <= hr.left + 1 && Math.abs(r.top - hr.top) < 6; }); });
  ok('［✓］：全ての明細行の右端（［⋯］の左）にいつも見える', dv);
  await p.evaluate(() => document.querySelectorAll('#tableBody tr.ca-row')[0].querySelector('.ca-done-btn').click()); await p.waitForTimeout(200);
  ok('［✓］：押すと入力完了（緑・記録あり）・行の詳細は開かない', await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[0]; const b = tr.querySelector('.ca-done-btn'); return tr.dataset.done === '1' && !!tr.dataset.doneAt && b.classList.contains('is-on') && b.getAttribute('aria-pressed') === 'true' && /押すと外す/.test(b.title) && !tr.classList.contains('ca-open'); }));
  await p.evaluate(() => document.querySelectorAll('#tableBody tr.ca-row')[0].querySelector('.ca-done-btn').click()); await p.waitForTimeout(200);
  ok('［✓］：もう一度押すと外れる', await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[0]; return tr.dataset.done !== '1' && !tr.querySelector('.ca-done-btn').classList.contains('is-on'); }));
  // 行の詳細の開閉ボタン（項目名の左）
  ok('［▸ 詳細］：全ての明細行で項目名の左にいつも見える', await p.evaluate(() => [...document.querySelectorAll('#tableBody tr.ca-row')].every(tr => { const b = tr.querySelector('.ca-name > .ca-tog'), n = tr.querySelector('[data-field="nm"]'); return b && b.getClientRects().length && b.getBoundingClientRect().right <= n.getBoundingClientRect().left + 1 && /詳細/.test(b.textContent) && b.getAttribute('aria-expanded') === 'false'; })));
  await p.evaluate(() => document.querySelectorAll('#tableBody tr.ca-row')[1].querySelector('.ca-tog').click()); await p.waitForTimeout(200);
  ok('［▸ 詳細］：押すと行の詳細が開き、［▾ 閉じる］になる', await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[1]; const b = tr.querySelector('.ca-tog'); return tr.classList.contains('ca-open') && /閉じる/.test(b.textContent) && b.getAttribute('aria-expanded') === 'true' && !!tr.querySelector('.row-detail-panel').getClientRects().length; }));
  await p.evaluate(() => document.querySelectorAll('#tableBody tr.ca-row')[1].querySelector('.ca-tog').click()); await p.waitForTimeout(200);
  ok('［▾ 閉じる］：もう一度押すと閉じて［▸ 詳細］に戻る', await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[1]; return !tr.classList.contains('ca-open') && /詳細/.test(tr.querySelector('.ca-tog').textContent); }));
  await p.evaluate(() => document.querySelectorAll('#tableBody tr.ca-row')[1].querySelector('.ca-tog').click()); await p.waitForTimeout(150);
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  ok('Esc で閉じても［▸ 詳細］に戻る', await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[1]; return !tr.classList.contains('ca-open') && /詳細/.test(tr.querySelector('.ca-tog').textContent); }));
  // ［👁］（見積書に出さない・［✓］の左）
  ok('［👁］：全ての明細行で［✓］の左にいつも見える', await p.evaluate(() => [...document.querySelectorAll('#tableBody tr.ca-row')].every(tr => { const h = tr.querySelector('td.handle-cell > .ca-hide-btn'), d = tr.querySelector('.ca-done-btn'); if (!h || !h.getClientRects().length) return false; const a = h.getBoundingClientRect(), b = d.getBoundingClientRect(); return a.right <= b.left + 1 && Math.abs(a.top - b.top) < 6; })));
  await p.evaluate(() => document.querySelectorAll('#tableBody tr.ca-row')[0].querySelector('.ca-hide-btn').click()); await p.waitForTimeout(200);
  ok('［👁］：押すと見積書に出さない（🚫・行は薄く・行の詳細は開かない）', await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[0]; const b = tr.querySelector('.ca-hide-btn'); return tr.classList.contains('row-hidden-quote') && b.classList.contains('is-on') && b.textContent === '🚫' && tr.classList.contains('ca-mute') && !tr.classList.contains('ca-open'); }));
  await p.evaluate(() => document.querySelectorAll('#tableBody tr.ca-row')[0].querySelector('.ca-hide-btn').click()); await p.waitForTimeout(200);
  ok('［👁］：もう一度押すと見積書に出す', await p.evaluate(() => { const tr = document.querySelectorAll('#tableBody tr.ca-row')[0]; return !tr.classList.contains('row-hidden-quote') && tr.querySelector('.ca-hide-btn').textContent === '👁'; }));
  // サーチャージ（有効期間）：品名の欄に戻して隠さない・「📅 期間を設定」から期間の欄へ
  const vp = await p.evaluate(async () => {
    const tr = document.querySelectorAll('#tableBody tr.ca-row')[3]; const vis = e => !!e && !!e.getClientRects().length;
    const c = tr.querySelector('select[data-field="cat"]'); c.value = 'surcharge'; c.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 400));
    const chip = tr.querySelector('.ca-valid'); const r = { chip: vis(chip) && chip.textContent, inMore: !!tr.querySelector('.ca-dmore .w-valid') };
    chip.click(); await new Promise(r => setTimeout(r, 300));
    const pop = document.querySelector('.ca-valid-pop'); r.open = tr.classList.contains('ca-open'); r.pop = vis(pop); r.focus = document.activeElement && document.activeElement.classList.contains('ca-vp-f');
    const pf = pop.querySelector('.ca-vp-f'); pf.value = '2026-12-01'; pf.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 300));
    r.vf = tr.querySelector('[data-field="vf"]').value; r.focusT = document.activeElement && document.activeElement.classList.contains('ca-vp-t');
    const pt = pop.querySelector('.ca-vp-t'); pt.value = '2026-11-01'; pt.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 100));
    r.warn = /終了日が開始日より前/.test(pop.textContent);
    pt.value = '2026-12-31'; pt.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 300));
    r.vt = tr.querySelector('[data-field="vt"]').value;
    pop.querySelector('[data-x]').click(); r.closed = !document.querySelector('.ca-valid-pop');
    r.chip2 = tr.querySelector('.ca-valid').textContent; r.inMore2 = !!tr.querySelector('.ca-dmore .w-valid');
    window.caToggleDetail(tr, false); return r; });
  ok('サーチャージの行：有効期間は行の詳細の「さらに」の中（品名の欄に戻して隠さない）', vp.inMore && vp.inMore2, vp);
  ok('サーチャージの行：項目名の後ろに「📅 期間を設定」・押すと詳細を開かずにその場で期間の窓（開始の日付欄に焦点）', vp.chip === '📅 期間を設定' && !vp.open && vp.pop && vp.focus, vp);
  ok('窓で開始日を入れると行の期間に入り、終了の欄へ移る', vp.vf === '2026-12-01' && vp.focusT, vp);
  ok('終了日が開始日より前なら注意を出す', vp.warn, vp);
  ok('終了日も行に入り、［完了］で閉じる', vp.vt === '2026-12-31' && vp.closed, vp);
  ok('期間を入れると札が「📅 12/1〜12/31」になる', vp.chip2 === '📅 12/1〜12/31', vp);
  // パターンの入力（行の詳細のサブコン・パターン欄／見出しの［⋯］→ パターンを追加／選んだ行にパターンを付ける）
  const yr = () => p.evaluate(() => [...document.querySelectorAll('#tableBody tr.ca-row')].find(tr => tr.querySelector('[data-field="sv"]').value === '山田運送').id);
  const yid = await yr();
  const pd = await p.evaluate(async id => {
    const tr = document.getElementById(id); window.caToggleDetail(tr, true); await new Promise(r => setTimeout(r, 250));
    const vis = e => !!e && !!e.getClientRects().length && e.getBoundingClientRect().width > 60;
    const sv = tr.querySelector('.ca-f[data-ca-slot="sv"] input[data-field="sv"]'), pt = tr.querySelector('.ca-f[data-ca-slot="pt"] input[data-field="pt"]');
    const r = { sv: vis(sv) && sv.value, pt: vis(pt), list: pt && pt.getAttribute('list') };
    pt.value = '国内案'; pt.dispatchEvent(new Event('input', { bubbles: true })); pt.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 500));
    r.hdr = [...document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern')].some(h => /国内案/.test(h.textContent));
    const t2 = document.getElementById(id); window.caToggleDetail(t2, false); return r; }, yid);
  ok('行の詳細に「サブコン」「パターン」の欄（パターンは候補つき）', pd.sv === '山田運送' && pd.pt && pd.list === 'ptSuggestions', pd);
  ok('行の詳細でパターンを入れると、そのパターンの見出しができる', pd.hdr, pd);
  // サブコン見出しの［⋯］→「パターンを追加」
  const ap = await p.evaluate(async () => {
    const h = [...document.querySelectorAll('#tableBody tr.subcon-group-header')].find(x => /山田運送/.test(x.textContent));
    const before = document.querySelectorAll('#tableBody tr.ca-row').length;
    h.querySelector('.gb-more').click(); await new Promise(r => setTimeout(r, 200));
    const it = [...document.querySelectorAll('#gbMenu button, #gbMenu [role="menuitem"]')].find(b => /パターンを追加/.test(b.textContent));
    if (!it) return { item: false };
    it.click(); await new Promise(r => setTimeout(r, 200));
    const inp = document.querySelector('.ca-move-in'); const note = (document.querySelector('.ca-ask-note') || {}).textContent;
    const go = document.querySelector('.ca-move [data-go]'); go.click(); await new Promise(r => setTimeout(r, 150));
    const stillOpen = !!document.querySelector('.ca-move-in');
    inp.value = 'チャーター案'; go.click(); await new Promise(r => setTimeout(r, 500));
    const nr = [...document.querySelectorAll('#tableBody tr.ca-row')].filter(tr => tr.querySelector('[data-field="pt"]').value === 'チャーター案');
    return { item: true, note, stillOpen, added: document.querySelectorAll('#tableBody tr.ca-row').length - before, sv: nr.map(tr => tr.querySelector('[data-field="sv"]').value),
      hdr: [...document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern')].some(x => /チャーター案/.test(x.textContent)) }; });
  ok('サブコン見出しの［⋯］に「パターンを追加」・使っているパターンを案内', ap.item && /国内案/.test(ap.note || ''), ap);
  ok('パターンを追加：名前が空なら追加しない（吹き出しは残る）', ap.stillOpen, ap);
  ok('パターンを追加：そのサブコンにそのパターンの行が 1 行でき、見出しも出る', ap.added === 1 && ap.sv.length === 1 && ap.sv[0] === '山田運送' && ap.hdr, ap);
  // 選んだ行の帯の［🔖 パターンを付ける］
  const bp = await p.evaluate(async () => {
    const trs = [...document.querySelectorAll('#tableBody tr.ca-row')].filter(tr => tr.querySelector('[data-field="sv"]').value === '山田運送');
    trs.forEach(tr => { const c = tr.querySelector('.row-select-chk'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); await new Promise(r => setTimeout(r, 200));
    const btn = document.querySelector('#caSel [data-cs="pat"]'); const vis = !!btn && !!btn.getClientRects().length;
    btn.click(); await new Promise(r => setTimeout(r, 200));
    document.querySelector('.ca-move-in').value = 'まとめ案'; document.querySelector('.ca-move [data-go]').click(); await new Promise(r => setTimeout(r, 500));
    const ids = trs.map(t => t.id);
    const r = { vis, n: ids.length, all: ids.every(id => document.getElementById(id).querySelector('[data-field="pt"]').value === 'まとめ案') };
    if (window.clearRowSelection) window.clearRowSelection(); else document.querySelector('#caSel [data-cs="clear"]').click();
    return r; });
  ok('選んだ行の帯に［🔖 パターンを付ける］・選んだ行すべてに付く', bp.vis && bp.n >= 2 && bp.all, bp);
  // 7. スマホ（〜600px）：見出し＝名前・行数・売・［⋯］・［＋ 明細を追加］／1 行＝2 段のカード
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(600);
  const mc = await p.evaluate(() => {
    const L = document.getElementById('mcList'); const hd = L.querySelector('.mc2-sv'); const rows = [...L.querySelectorAll('.mc2-row')];
    const nx = hd && hd.nextElementSibling; let lastOfGrp = null; for (let e = hd.nextElementSibling; e && !e.classList.contains('mc2-sv'); e = e.nextElementSibling) lastOfGrp = e;
    return { vis: !!L.getClientRects().length, n: hd && hd.querySelector('.mc2-n').textContent, more: !!(hd && hd.querySelector('[data-gmore]')), add: !hd.querySelector('.mc2-add,[data-add]') && lastOfGrp && lastOfGrp.classList.contains('mc2-addrow') ? lastOfGrp.textContent : null,
      addH: lastOfGrp && Math.round(lastOfGrp.getBoundingClientRect().height), hdH: Math.round(hd.getBoundingClientRect().height), sum: hd.querySelector('.mc-sv-sum').textContent,
      top: rows[0] && rows[0].querySelector('.mc2-top .mc-nm').textContent, bot: rows[0] && rows[0].querySelector('.mc2-bot').textContent, yen: rows[0] && (rows[0].querySelector('.mc2-yen') || {}).textContent,
      tag: rows[1] && (rows[1].querySelector('.mc2-tag:not(.is-tax)') || {}).textContent, hmin: Math.min(...rows.map(r => r.getBoundingClientRect().height)) };
  });
    ok('スマホ：見出しは 1 段（名前・行数・売・［⋯］）・［＋ 明細を追加］はグループのいちばん下（44px）', mc.vis && /^\d+行$/.test(mc.n) && mc.more && mc.add === '＋ 明細を追加' && mc.addH >= 44 && mc.hdH <= 60, mc);
  ok('スマホ：見出しの金額は「売 ¥…」（JPY 換算・外貨があれば ※）・通貨別の内訳は出さない', /^売 ¥[\d,]+※$/.test(mc.sum) && !/USD/.test(mc.sum), mc.sum);
  ok('スマホ：1 行＝2 段（上段 項目名＋札・下段 数量 × 単位 ・ 売の小計）・44px 以上', mc.top && /×/.test(mc.bot) && /・/.test(mc.bot) && mc.tag === '要調査' && mc.hmin >= 44, mc);
  ok('スマホ：外貨の行は小計の下に ≈ 円', /^≈ ¥[\d,]+$/.test(mc.yen || ''), mc);
  ok('スマホ：各カードの右に［✓］（48px）・押すと入力完了／もう一度で外れる', await p.evaluate(async () => {
    const L = document.getElementById('mcList'); const b = L.querySelector('.mc2-line > .mc2-done'); if (!b) return false;
    const w = b.getBoundingClientRect().width; const id = b.dataset.done; b.click(); await new Promise(r => setTimeout(r, 400));
    const on = document.getElementById(id).dataset.done === '1' && !!document.querySelector('#mcList .mc2-done[data-done="' + id + '"].is-on') && !document.getElementById('mcSheet')?.classList.contains('open');
    document.querySelector('#mcList .mc2-done[data-done="' + id + '"]').click(); await new Promise(r => setTimeout(r, 400));
    return w >= 44 && on && document.getElementById(id).dataset.done !== '1'; }));
  ok('スマホ：各カードに［👁］（［✓］の左）・押すと見積書に出さない／もう一度で出す', await p.evaluate(async () => {
    const b = document.querySelector('#mcList .mc2-line > .mc2-hide'); if (!b || b.nextElementSibling?.className.indexOf('mc2-done') < 0) return false;
    const id = b.dataset.hide; b.click(); await new Promise(r => setTimeout(r, 400));
    const on = document.getElementById(id).classList.contains('row-hidden-quote') && !!document.querySelector('#mcList .mc2-hide[data-hide="' + id + '"].is-on');
    document.querySelector('#mcList .mc2-hide[data-hide="' + id + '"]').click(); await new Promise(r => setTimeout(r, 400));
    return on && !document.getElementById(id).classList.contains('row-hidden-quote'); }));
  ok('スマホ：見出しの［⋯］で見出しのメニュー（複製・注記・見積書から外す）', await p.evaluate(async () => { document.querySelector('#mcList [data-gmore]').click(); await new Promise(r => setTimeout(r, 200)); const m = document.getElementById('gbMenu'); const t = m && !m.hidden ? m.textContent : ''; document.body.click(); return /複製/.test(t) && /見積書から外す/.test(t); }));
  ok('スマホ：編集シートは 数量・単位 → 仕入 → 乗せ幅 → 売 → 備考 → カテゴリ の順', await p.evaluate(async () => {
    document.querySelector('#mcList .mc2-row').click(); await new Promise(r => setTimeout(r, 300));
    const y = id => document.getElementById(id).getBoundingClientRect().top;
    const r = y('mcs-pq') < y('mcs-pp') && y('mcs-pp') < y('mcs-mk') && y('mcs-mk') < y('mcs-bp') && y('mcs-bp') < y('mcs-nt') && y('mcs-nt') < y('mcs-cat');
    document.getElementById('mcsDone').click(); return r; }));
  await p.setViewportSize({ width: 1440, height: 900 }); await p.waitForTimeout(500);
  // ↓ 統合などで明細の中身が変わるため、ほかの確認が済んだあとで行う
  await p.evaluate(() => { document.querySelectorAll('#tableBody .row-select-chk:checked').forEach(c => { c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); }); [...document.querySelectorAll('#tableBody tr.ca-row .row-select-chk')].slice(0, 2).forEach(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); }); await p.waitForTimeout(250);
  // 旧画面の選択バーにあった操作（統合・保持・貼付・一括設定）
  ok('帯に［🔗 統合］［⋯ そのほか］・2 行選択中は統合を押せる', await p.evaluate(() => { const m = document.querySelector('#caSel [data-cs="merge"]'), o = document.querySelector('#caSel [data-cs="more"]'); return !!m && !!m.getClientRects().length && !m.disabled && !!o && !!o.getClientRects().length; }));
  await p.evaluate(() => document.querySelector('#caSel [data-cs="more"]').click()); await p.waitForTimeout(150);
  const sm = await p.evaluate(() => [...document.querySelectorAll('.ca-menu .ca-mi')].map(x => x.textContent));
  ok('［⋯ そのほか］：保持・貼り付け・カテゴリ／通貨／単位／乗せ幅をまとめて変える', ['保持', '貼り付け', 'カテゴリ', '通貨', '単位', '乗せ幅'].every(k => sm.some(t => t.includes(k))), sm);
  await p.evaluate(() => [...document.querySelectorAll('.ca-menu .ca-mi')].find(x => /単位をまとめて/.test(x.textContent)).click()); await p.waitForTimeout(150);
  await p.fill('.ca-move-in', 'CBM'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  ok('単位をまとめて変える：選んだ 2 行の単位が CBM に', await p.evaluate(() => [...document.querySelectorAll('#tableBody tr.ca-row')].slice(0, 2).every(tr => tr.querySelector('[data-field="un"]').value === 'CBM')));
  ok('まとめての処理が終わると、チェックが外れる（単位）', await p.evaluate(() => !document.querySelector('#tableBody .row-select-chk:checked') && document.getElementById('caSel').hidden));
  await p.evaluate(() => { document.querySelectorAll('#tableBody .row-select-chk:checked').forEach(c => { c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); }); [...document.querySelectorAll('#tableBody tr.ca-row .row-select-chk')].slice(0, 2).forEach(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); }); await p.waitForTimeout(250);
  await p.evaluate(() => document.querySelector('#caSel [data-cs="more"]').click()); await p.waitForTimeout(150);
  await p.evaluate(() => [...document.querySelectorAll('.ca-menu .ca-mi')].find(x => /カテゴリをまとめて/.test(x.textContent)).click()); await p.waitForTimeout(150);
  const catPick = await p.evaluate(() => { const b = [...document.querySelectorAll('.ca-menu .ca-mi')].filter(x => !x.disabled); const opt = [...document.getElementById('bulkCatSet').options].find(o => o.value && o.value !== '__none__' && o.textContent.trim() === b[b.length - 1].textContent); b[b.length - 1].click(); return opt ? opt.value : null; });
  await p.waitForTimeout(300);
  ok('カテゴリをまとめて変える：選んだ 2 行のカテゴリが変わる', !!catPick && await p.evaluate(v => [...document.querySelectorAll('#tableBody tr.ca-row')].slice(0, 2).every(tr => tr.querySelector('select.w-cat').value === v), catPick), catPick);
  ok('まとめての処理が終わると、チェックが外れる（カテゴリ）', await p.evaluate(() => !document.querySelector('#tableBody .row-select-chk:checked') && document.getElementById('caSel').hidden));
  await p.evaluate(() => { document.querySelectorAll('#tableBody .row-select-chk:checked').forEach(c => { c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); }); [...document.querySelectorAll('#tableBody tr.ca-row .row-select-chk')].slice(0, 2).forEach(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); }); await p.waitForTimeout(250);
  await p.evaluate(() => document.querySelector('#caSel [data-cs="merge"]').click()); await p.waitForTimeout(500);
  ok('［🔗 統合］：2 行が 1 行にまとまる（2 行目は統合済みの印）', await p.evaluate(() => document.querySelectorAll('#tableBody tr[data-merged-into]').length === 1));
  ok('［🔗 統合］のあともチェックが外れる', await p.evaluate(() => !document.querySelector('#tableBody .row-select-chk:checked') && document.getElementById('caSel').hidden));
  await p.evaluate(() => { document.querySelectorAll('#tableBody .row-select-chk:checked').forEach(c => { c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); }); const c = document.querySelectorAll('#tableBody tr.ca-row .row-select-chk')[3]; c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(200);
  ok('1 行だけ選んでいるときは［🔗 統合］は押せない', await p.evaluate(() => document.querySelector('#caSel [data-cs="merge"]').disabled));
  await p.evaluate(() => window.clearRowSelection && window.clearRowSelection()); await p.waitForTimeout(150);
  // 明細の下のリマーク行：線・枠・ラベルを減らした「注記」の 1 行
  await p.evaluate(() => { const tr = document.querySelector('#tableBody tr.ca-row'); window.insertRemarkRow(tr.id.replace('row-', ''), { text: '梱包倉庫搬入分のみ', noFocus: true }); window.insertRemarkRow(tr.id.replace('row-', ''), { text: '社内の確認事項', noFocus: true, internal: true }); });
  await p.waitForTimeout(200);
  const rmk = await p.evaluate(() => { const rs = [...document.querySelectorAll('#tableBody tr.remark-row')]; const cs = e => getComputedStyle(e); const r = rs.find(x => x.dataset.internal !== '1' && x.querySelector('.remark-row-input').value === '梱包倉庫搬入分のみ'), ri = rs.find(x => x.dataset.internal === '1'); const td = r.querySelector('td.remark-row-cell'), inp = r.querySelector('.remark-row-input'); return { n: rs.length, h: Math.round(r.getBoundingClientRect().height), bt: cs(td).borderTopWidth, bl: cs(r.querySelector('td')).borderLeftWidth, mk: cs(r.querySelector('.remark-row-marker')).fontSize, ib: cs(inp).borderTopColor, chk: cs(r.querySelector('td.check-cell')).visibility, tx: inp.value, it: cs(ri.querySelector('.remark-row-input')).fontStyle, ip: ri.dataset.internal }; });
  ok('リマーク行：上下の線・左の太い帯なし・高さ 30px 前後', rmk.n >= 2 && rmk.bt === '0px' && rmk.bl === '0px' && rmk.h <= 34, rmk);
  ok('リマーク行：「リマーク」の文字は出さず印だけ・入力欄はふだん枠なし・☐ は乗せたときだけ', rmk.mk === '0px' && /rgba\(0, 0, 0, 0\)/.test(rmk.ib) && rmk.chk === 'hidden' && rmk.tx === '梱包倉庫搬入分のみ', rmk);
  ok('社内メモのリマーク行は灰色の斜体（見積書に出ない）', rmk.it === 'italic' && rmk.ip === '1', rmk);
  // 旧い画面に戻すと、元の場所へ戻る
  await p.evaluate(() => window.editorV2Toggle()); await p.waitForTimeout(400);
  ok('旧い画面に戻すと、欄は元の場所（サブコンはカテゴリ欄・課税は課税の列）', await p.evaluate(() => { const tr = document.querySelector('#tableBody tr:not([data-virtual]):not([data-type])'); return !tr.classList.contains('ca-row') && !!tr.querySelector('td.catsv-cell [data-field="sv"]') && !!tr.querySelector('td.tax-cell [data-field="tx"]') && !!tr.querySelector('td.ccy-cell select[data-field="pc"]') && !tr.querySelector('.ca-name'); }));
  ok('JS エラーなし', errs.length === 0, errs);
  await b.close(); srv.close();
  console.log(fails ? `\n${fails} 件 FAIL` : '\nALL PASS'); process.exit(fails ? 1 : 0);
})();
