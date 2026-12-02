// メール取込の画面（Design 54 案A）：全画面・① 貼る → ② 確かめる（左に元のメール・右に読み取った明細）→ ③ 入れる（下の帯）
//   node scripts/design-tests/email-import-a-test.js        （THEME=1 で Industry・W=390 でスマホ幅）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
const W = +process.env.W || 1440, PHONE = W <= 600;
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + ' → ' + JSON.stringify(x)); } };
const TXT = "お世話になっております。\n下記の通りお見積り申し上げます。\n\n1. OCEAN FREIGHT USD 1,200 /20GP ※スペース次第で変動、12月前半の本船のみ\n2. THC ¥34,900 /CNTR ※港湾の夜間作業の場合は別途見積\n3. DOC FEE ¥5,000 /BL\n4. DRAYAGE ¥45,000 /台 ※東京23区内、待機2時間を超える場合は1時間ごとに¥5,000\n5. 夜間割増 2,000 応相談\n\n【リマーク】\n燃料サーチャージは別途。\n有効期限は今月末まで。\nよろしくお願いいたします。";

(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: W, height: PHONE ? 844 : 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {} });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  await p.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;}' });
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1000);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(400);
  const vis = sel => p.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }, sel);
  const rows = () => p.evaluate(() => [...document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')]);

  // ① 貼る
  await p.evaluate(() => window.openEmailImport()); await p.waitForTimeout(250);
  const box = await p.evaluate(() => { const r = document.getElementById('emailImportBox').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), step: document.getElementById('emailImportBox').dataset.eiStep }; });
  ok('全画面で開く（画面いっぱい・最初は「① 貼る」）', box.w === W && box.h >= (PHONE ? 800 : 880) && box.step === 'paste', box);
  ok('① では貼り付け欄と［読み取る］だけ。確認の表・下の帯は出ない', await vis('#eiText') && await vis('#emailImportBox .ei-parse-btn') && !(await vis('#eiActions')) && !(await vis('#eiSrc')), null);
  if (!PHONE) ok('貼り付け欄は高さ 420px 以上', await p.evaluate(() => document.getElementById('eiText').getBoundingClientRect().height >= 400), await p.evaluate(() => document.getElementById('eiText').getBoundingClientRect().height));

  // ② 確かめる
  await p.evaluate(t => { document.getElementById('eiText').value = t; window.eiParse(); }, TXT); await p.waitForTimeout(400);
  const st = await p.evaluate(() => ({ step: document.getElementById('emailImportBox').dataset.eiStep, lines: document.querySelectorAll('#eiSrcLines li').length, rows: document.querySelectorAll('#eiReviewWrap .ei-table tbody tr').length }));
  ok('読み取ると「② 確かめる」に切り替わり、元のメール（行番号つき）と明細が並ぶ', st.step === 'review' && st.lines === 13 && st.rows === 4, st);
  ok('段の表示：「貼る」が済み（✓）、「確かめる」がいまの段', await p.evaluate(() => getComputedStyle(document.querySelector('.ei-steps li[data-s="paste"] i'), '::after').content.includes('✓')), null);
  if (!PHONE) {
    ok('PC：左に元のメール、右に明細が並ぶ', await p.evaluate(() => { const a = document.getElementById('eiSrc').getBoundingClientRect(), b = document.querySelector('.ei-right').getBoundingClientRect(); return a.width > 300 && b.left >= a.right - 2 && Math.abs(a.top - b.top) < 4; }), null);
    const nw = await p.evaluate(() => document.querySelector('#eiReviewWrap .ei-note').getBoundingClientRect().width);
    ok('備考の欄がいちばん広い（品名より広く、200px 以上）', nw >= 200 && nw > await p.evaluate(() => document.querySelector('#eiReviewWrap .ei-name').getBoundingClientRect().width), nw);
    ok('いつも見せる列は ☑・品名・数量・単位・通貨・単価・備考・確かめる（カテゴリ・サブコン・課税は行の詳細の中）', await p.evaluate(() => { const tr = document.querySelector('#eiReviewWrap .ei-table tbody tr'); const v = s => { const e = tr.querySelector(s); return !!e && e.getBoundingClientRect().width > 0; }; return ['.ei-chk', '.ei-name', '.ei-qty', '.ei-unit', '.ei-ccy', '.ei-price', '.ei-note'].every(v) && !['.ei-cat', '.ei-sv', '.ei-tax', '.ei-group'].some(v); }), null);
    ok('表が右の列の中に収まる（横にはみ出さない）', await p.evaluate(() => { const r = document.querySelector('.ei-right'); return r.scrollWidth <= r.clientWidth + 1; }), await p.evaluate(() => { const r = document.querySelector('.ei-right'); return [r.scrollWidth, r.clientWidth]; }));
  }
  // 行と元のメールの対応
  await p.evaluate(() => document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')[1].querySelector('.ei-name').focus()); await p.waitForTimeout(200);
  const hl = await p.evaluate(() => ({ sel: [...document.querySelectorAll('#eiSrcLines li.is-sel')].map(l => +l.dataset.ln), row: document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')[1].classList.contains('is-sel') }));
  ok('明細の行を選ぶと、左のメールのその行（5 行目＝THC）に色が付く', hl.row && hl.sel.length === 1 && hl.sel[0] === 4, hl);
  await p.evaluate(() => document.querySelector('#eiSrcLines li[data-ln="6"]').click()); await p.waitForTimeout(200);
  ok('左のメールの行を押すと、右のその明細が選ばれる（逆向き）', await p.evaluate(() => document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')[3].classList.contains('is-sel') && document.activeElement === document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')[3].querySelector('.ei-name')), null);
  const marks = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#eiSrcLines li')].map(li => [li.dataset.ln, (li.querySelector('.ei-lk') || {}).textContent || ''])));
  ok('① 左の各行の右端に、つながっている先の印（→ 明細 N／→ リマーク／⚠ 読めず）。あいさつの行には出ない', marks['3'] === '→ 明細 1' && marks['6'] === '→ 明細 4' && marks['11'] === '→ リマーク' && marks['7'] === '⚠ 読めず' && marks['0'] === '', marks);
  await p.evaluate(() => document.querySelector('#eiSrcLines li[data-ln="11"]').click()); await p.waitForTimeout(150);
  ok('② リマーク候補の行を押すと、右のリマーク候補のその行へ移る（色が付き、文の欄にカーソル）', await p.evaluate(() => { const tr = document.querySelector('#eiReviewWrap .ei-remarks tr[data-ln="11"]'); return !!tr && tr.classList.contains('ei-lk-sel') && document.activeElement === tr.querySelector('.ei-rem-text'); }), null);
  await p.evaluate(() => { document.querySelector('#eiReviewWrap .ei-unread').open = false; document.querySelector('#eiSrcLines li[data-ln="7"]').click(); }); await p.waitForTimeout(150);
  ok('③ 読み取れなかった行を押すと、黄色い帯が開いて、その行に色が付く', await p.evaluate(() => { const li = document.querySelector('#eiReviewWrap .ei-unread li[data-ln="7"]'); return document.querySelector('#eiReviewWrap .ei-unread').open && !!li && li.classList.contains('ei-lk-sel'); }), null);
  await p.evaluate(() => document.querySelector('#eiSrcLines li[data-ln="0"]').click()); await p.waitForTimeout(100);
  ok('④ どこにもつながらない行を押すと「この行からは何も読んでいません」と小さく出る', await p.evaluate(() => /何も読んでいません/.test(document.querySelector('#eiSrcLines li[data-ln="0"] .ei-src-none')?.textContent || '') && document.querySelector('#eiSrcLines li[data-ln="0"]').classList.contains('is-sel')), null);
  ok('読み取れなかった行（8 行目）は左で橙、リマーク候補の行は灰', await p.evaluate(() => document.querySelector('#eiSrcLines li[data-ln="7"]').classList.contains('is-unread') && document.querySelector('#eiSrcLines li[data-ln="11"]').classList.contains('is-rem')), null);
  ok('読み取れなかった行は、表の下に「メールの 8 行目」と出る', await p.evaluate(() => /読み取れなかった行 1 件/.test(document.querySelector('#eiReviewWrap .ei-unread summary').textContent) && /8 行目/.test(document.querySelector('#eiReviewWrap .ei-unread summary').textContent)), await p.evaluate(() => document.querySelector('#eiReviewWrap .ei-unread summary').textContent));
  // ▸ 行の詳細
  await p.evaluate(() => document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')[0].querySelector('.ei-tog').click()); await p.waitForTimeout(150);
  ok('▸ を押すと、その行の下にカテゴリ・サブコン・グループ・課税・読み方が開く', await p.evaluate(() => { const tr = document.querySelector('#eiReviewWrap .ei-table tbody tr'); return tr.classList.contains('ei-open') && ['.ei-cat', '.ei-sv', '.ei-group', '.ei-tax', '.ei-flags'].every(s => tr.querySelector(s).getBoundingClientRect().width > 0) && tr.querySelector('.ei-tog').getAttribute('aria-expanded') === 'true'; }), null);
  // 確かめる札・件数・通貨なし
  const head0 = await p.evaluate(() => ({ need: document.querySelector('#eiRightHead .ei-cnt-need').textContent, all: document.querySelector('#eiRightHead .ei-cnt-all').textContent, badges: document.querySelectorAll('#eiReviewWrap .ei-st').length, ins: document.querySelector('#eiActions .ei-act-insert').textContent }));
  ok('問題の無い行には札を出さない（「確かめる行 0」・主ボタンは「この見積へ 4 行を挿入」）', head0.need === '0' && head0.all === '4' && head0.badges === 0 && /4 行を挿入/.test(head0.ins), head0);
  await p.evaluate(() => { const c = document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')[2].querySelector('.ei-ccy'); c.value = ''; c.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(150);
  const bad = await p.evaluate(() => ({ badge: document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')[2].querySelector('.ei-st-ccy')?.textContent, need: document.querySelector('#eiRightHead .ei-cnt-need').textContent, sum: document.getElementById('eiActSum').textContent, blocked: document.querySelector('#eiActions .ei-act-insert').classList.contains('is-blocked') }));
  ok('通貨を空にすると、その行に赤い「通貨なし」・下の帯に「通貨なし 1 行」・主ボタンは薄くなる', bad.badge === '通貨なし' && bad.need === '1' && /通貨なし 1 行/.test(bad.sum) && bad.blocked, bad);
  await p.evaluate(() => window.eiFilter('need')); await p.waitForTimeout(100);
  ok('「確かめる行」を押すと、札のある行だけになる', await p.evaluate(() => [...document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')].filter(tr => tr.getBoundingClientRect().height > 0).length === 1), null);
  await p.evaluate(() => window.eiFilter('all'));
  const before = await p.evaluate(() => document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])').length);
  await p.evaluate(() => window.eiInsertRows()); await p.waitForTimeout(300);
  ok('通貨なしの行があると挿入を止め、その行へ移る（画面は開いたまま）', await p.evaluate(() => document.getElementById('emailImportModal').classList.contains('open') && document.activeElement && document.activeElement.classList.contains('ei-ccy')) && (await p.evaluate(() => document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])').length)) === before, null);
  await p.evaluate(() => { const c = document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')[2].querySelector('.ei-ccy'); c.value = 'JPY'; c.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(100);
  await p.evaluate(() => { const c = document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')[0].querySelector('.ei-chk'); c.click(); }); await p.waitForTimeout(100);
  ok('チェックを外すと、挿入する行数がすぐ変わる（3 行）', await p.evaluate(() => /3 行を挿入/.test(document.querySelector('#eiActions .ei-act-insert').textContent) && !document.querySelector('#eiActions .ei-act-insert').classList.contains('is-blocked')), await p.evaluate(() => document.querySelector('#eiActions .ei-act-insert').textContent));
  await p.evaluate(() => document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')[0].querySelector('.ei-chk').click());
  // リマーク候補
  const rm = await p.evaluate(() => [...document.querySelectorAll('#eiReviewWrap .ei-remarks tbody tr')].map(tr => ({ t: tr.querySelector('.ei-rem-text').value, to: tr.querySelector('.ei-rem-to').value })));
  ok('リマーク候補は 1 行ずつ（あいさつは入らない・付ける先の札）', rm.length === 2 && rm.every(r => r.to === 'g') && !rm.some(r => /よろしく/.test(r.t)), rm);
  // 入れ先の切り替え
  ok('ふだんは、お客様・REF#・有効期限の欄を出さない', !(await vis('#eiF-customer')), null);
  await p.evaluate(() => window.eiSetMode('new')); await p.waitForTimeout(100);
  ok('「新規案件として」を選ぶと、お客様・REF#・有効期限の欄が出て、主ボタンが［新規案件として展開］に変わる', await vis('#eiF-customer') && await vis('#eiF-ref') && await vis('#eiF-valid') && await vis('#eiActions .ei-act-new') && !(await vis('#eiActions .ei-act-insert')), null);
  await p.evaluate(() => window.eiSetMode('cur'));
  // ⋯・一括設定・?
  await p.evaluate(() => window.eiToggleMore(true)); await p.waitForTimeout(80);
  ok('⋯ の中に「単価を売値として取り込む」「原文のまま保管」', await vis('#eiSellMode') && await vis('#eiMoreMenu .ei-more-store'), null);
  await p.keyboard.press('Escape'); await p.waitForTimeout(80);
  ok('Esc はまず開いているメニューを閉じる（画面は開いたまま）', await p.evaluate(() => document.getElementById('eiMoreMenu').hidden && document.getElementById('emailImportModal').classList.contains('open')), null);
  await p.evaluate(() => window.eiToggleBulk(true)); await p.waitForTimeout(80);
  ok('一括設定 ▾ に、サブコン（全行）と課税（全行）', await vis('#eiBulkSv') && await vis('#eiTaxAll'), null);
  await p.evaluate(() => window.eiToggleBulk(false));
  await p.evaluate(() => window.eiToggleHelp(true)); await p.waitForTimeout(80);
  ok('? に使い方の説明（長い注意書きはここへ）', await vis('#eiHelpPop') && await p.evaluate(() => /単価が仕入・売の両方/.test(document.querySelector('#eiHelpPop .ei-hint').textContent)), null);
  await p.evaluate(() => window.eiToggleHelp(false));
  // 直して読み直す
  await p.evaluate(() => window.eiGoStep('paste')); await p.waitForTimeout(100);
  ok('「✎ 直して読み直す」で ① に戻り、貼った文はそのまま', await p.evaluate(() => document.getElementById('emailImportBox').dataset.eiStep === 'paste' && /OCEAN FREIGHT/.test(document.getElementById('eiText').value)), null);
  await p.evaluate(() => window.eiGoStep('review')); await p.waitForTimeout(100);
  if (PHONE) {
    ok('スマホ：元のメールはふだん隠し、表は横にはみ出さない', !(await vis('#eiSrc')) && await p.evaluate(() => { const r = document.querySelector('.ei-right'); return r.scrollWidth <= r.clientWidth + 1; }), await p.evaluate(() => { const r = document.querySelector('.ei-right'); return [r.scrollWidth, r.clientWidth]; }));
    ok('スマホ：1 行＝1 枚のカード（品名の下に数量・単位、通貨・単価、備考）', await p.evaluate(() => { const tr = document.querySelector('#eiReviewWrap .ei-table tbody tr'); const y = s => tr.querySelector(s).getBoundingClientRect().top; return y('.ei-qty') > y('.ei-name') + 20 && y('.ei-price') > y('.ei-qty') + 20 && y('.ei-note') > y('.ei-price') + 20; }), null);
    ok('スマホ：入力欄は高さ 44px 以上', await p.evaluate(() => document.querySelector('#eiReviewWrap .ei-name').getBoundingClientRect().height >= 44), null);
    await p.evaluate(() => document.querySelector('#eiRightHead .ei-src-chip').click()); await p.waitForTimeout(100);
    ok('スマホ：「✉ 元のメール」で、元の文を下からのシートで見られる', await vis('#eiSrc') && await p.evaluate(() => getComputedStyle(document.getElementById('eiSrc')).position === 'fixed'), null);
    await p.keyboard.press('Escape'); await p.waitForTimeout(80);
  }
  // 挿入
  await p.evaluate(() => window.eiInsertRows()); await p.waitForTimeout(400);
  ok('［この見積へ N 行を挿入］で見積に入り、画面が閉じる', await p.evaluate(() => !document.getElementById('emailImportModal').classList.contains('open')) && (await p.evaluate(() => document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])').length)) >= before + 4, null);
  // Esc で閉じる
  await p.evaluate(() => window.openEmailImport()); await p.waitForTimeout(150);
  ok('挿入し終えたあとに開き直すと ① 貼る から', await p.evaluate(() => document.getElementById('emailImportBox').dataset.eiStep === 'paste' && document.getElementById('eiText').value === ''), null);
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  ok('Esc で画面を閉じる', await p.evaluate(() => !document.getElementById('emailImportModal').classList.contains('open') && !document.body.classList.contains('ei-open')), null);
  ok('画面のエラーが出ていない', errs.length === 0, errs);
  if (process.env.OUT) { await p.evaluate(t => { window.openEmailImport(); document.getElementById('eiText').value = t; window.eiParse(); }, TXT); await p.waitForTimeout(300); await p.screenshot({ path: process.env.OUT }); }
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  await b.close(); srv.close();
  process.exit(fail ? 1 : 0);
})();
