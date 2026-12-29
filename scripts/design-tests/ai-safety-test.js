// ⚠ AI を使うときの注意：マニュアルの章・各 AI 機能の画面の 1 行の注意・章を読む小窓（2026-12）
//   node scripts/design-tests/ai-safety-test.js   （THEME=1 で Industry・W=390 でスマホ幅）
//   ・章（id ai-safety）がある／AI を使う場所の表に 27 の機能が並ぶ（章の一覧に足したら、ここの数も直す）
//   ・各 AI 機能のプログラムに「📘 AI を使うときの注意」のリンクがある（AI 機能を足したら、ここの表にも足す）
//   ・リンクを押すと、作業中の画面を閉じずに、いちばん上に章の小窓が出る（Esc・✕ で小窓だけ閉じる・［マニュアルで開く］で画面ごと移る）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const APP = path.join(ROOT, 'フォワーダー支援');
// AI を使う機能と、注意のリンクを置いたファイル（数＝そのファイルに置いたリンクの最小数）
const PLACES = [
  ['index.html', 3, '危険品の SDS 取込・メール取込の貼る画面・不具合報告の「AI用にコピー」'],
  ['js/quote/email-import.js', 3, 'メール取込（AI が読んだ行・ルールの案・送る前の確認）'],
  ['js/quote/ai-ocr.js', 1, '画像を AI で読む'],
  ['js/trainer.js', 1, 'AI トレーナー'],
  ['js/industry-news.js', 3, '業界ニュース（質問・記事の詳細・?）'],
  ['js/cp-news.js', 1, 'サイバーポートの最新情報の質問'],
  ['js/cal-ai.js', 3, 'お知らせから日付を読む'],
  ['js/quote/ops-import.js', 2, '進行管理の作業・締め切りを AI で読む'],
  ['js/quote/remark-ai.js', 2, 'リマークを AI で読む'],
  ['js/quote/route-ai.js', 2, '依頼のメールから条件を AI で読む'],
  ['js/quote/hs-ai.js', 1, 'HS コードの AI 推測'],
  ['js/quote/ja-en-dict.js', 2, '英訳辞書の AI 下書き'],
  ['js/glossary.js', 1, '用語集の AI 下書き'],
  ['js/master-card.js', 1, '名刺を AI で読む'],
];

(async () => {
  const out = [];
  const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));

  // ① プログラムにリンクが置いてあるか（画面を開かなくても確かめられる分）
  const miss = PLACES.filter(([f, n]) => ((fs.readFileSync(path.join(APP, f), 'utf8').match(/class="man-link ai-safe-link" data-man="ai-safety"/g) || []).length) < n);
  ok('AI を使う 14 ファイルすべてに「📘 AI を使うときの注意」のリンク', !miss.length, miss.map(x => x[0] + '（' + x[2] + '）'));

  const srv = http.createServer((q, r) => {
    const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: Number(process.env.W) || 1400, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript((theme) => { try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('forwarderTheme_v1', JSON.stringify(theme ? { site: true, doc: true } : { site: false, doc: false })); } catch (e) {} }, !!process.env.THEME);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage();
  process.on('unhandledRejection', (e) => { console.log(out.join('\n')); console.log('ERROR ' + (e && e.message || e).split('\n')[0]); process.exit(1); });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);

  // ② 章
  const chap = await p.evaluate(() => (window.manualChapters ? window.manualChapters() : []).find(c => c.id === 'ai-safety'));
  ok('マニュアルに「AI を使うときの注意」の章がある', !!chap && /AI を使うときの注意/.test(chap.title), chap && chap.title);
  ok('章に 6 つの約束と「アプリは伏せ字をしません」', !!chap && /自分の目で確かめる/.test(chap.html) && /送ってはいけない/.test(chap.html) && /伏せ字をしません/.test(chap.html), null);
  ok('章の「AI を使う場所」の表に 27 の機能（HS コード・名刺・英訳・用語集・お知らせ・キャンセル規定・まとめに質問・食い違いも）', !!chap && (chap.html.slice(chap.html.indexOf('使う場所'), chap.html.indexOf('守ってほしい')).match(/<li>/g) || []).length === 27 && /まとめに質問/.test(chap.html) && /食い違いを調べる/.test(chap.html) && /キャンセル規定/.test(chap.html) && /HS コード/.test(chap.html) && /名刺/.test(chap.html) && /英訳辞書/.test(chap.html) && /用語集/.test(chap.html) && /お知らせ/.test(chap.html), chap && (chap.html.slice(chap.html.indexOf('使う場所'), chap.html.indexOf('守ってほしい')).match(/<li>/g) || []).length);
  ok('06・12・14 章から章へのリンク', await p.evaluate(() => ['import', 'help', 'industry-news'].every(id => /data-man="ai-safety"/.test((window.manualChapters().find(c => c.id === id) || {}).html || ''))), null);

  const peekOpen = () => p.evaluate(() => { const m = document.getElementById('manPeek'); return !!m && m.getClientRects().length > 0 && /AI を使うときの注意/.test(m.textContent); });
  const vis = (sel) => p.evaluate((s) => { const m = document.querySelector(s); return !!m && !m.hidden && getComputedStyle(m).display !== 'none' && m.getClientRects().length > 0; }, sel);
  // リンクを押す → 小窓が出る・下の画面は開いたまま → Esc で小窓だけ閉じる
  async function checkLink(name, linkSel, modalSel) {
    const has = await p.evaluate((s) => { const a = document.querySelector(s); return !!a && a.getClientRects().length > 0; }, linkSel);
    ok(name + '：注意とリンクが見える', has, linkSel);
    if (!has) return;
    await p.click(linkSel); await p.waitForTimeout(250);
    ok(name + '：押すと章の小窓が出て、作業中の画面は開いたまま', (await peekOpen()) && (await vis(modalSel)), { peek: await peekOpen(), modal: await vis(modalSel) });
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ok(name + '：Esc で小窓だけ閉じる', !(await peekOpen()) && (await vis(modalSel)), { peek: await peekOpen(), modal: await vis(modalSel) });
  }

  // メール取込（① 貼る）
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(700);
  await p.evaluate(() => window.openEmailImport()); await p.waitForTimeout(400);
  ok('メール取込：伏せ字をしない旨の注意', await p.evaluate(() => /伏せ字をしません/.test(document.querySelector('#emailImportBox .ei-ai-warn')?.textContent || '')), null);
  await checkLink('メール取込', '#emailImportBox .ei-ai-warn .ai-safe-link', '#emailImportBox');
  await p.evaluate(() => window.closeEmailImport && window.closeEmailImport()); await p.waitForTimeout(300);

  // 画像を AI で読む
  await p.evaluate(() => window.aiOcrOpen && window.aiOcrOpen()); await p.waitForTimeout(400);
  // 注意は画像を選んだあとの「送る前の確認」に出る（画像なしでは隠れている）ので、置いてあることだけ確かめる
  ok('画像を AI で読む：送る前の確認に注意とリンク', await p.evaluate(() => /まちがえる/.test(document.querySelector('#aoModal .ai-safe-note')?.textContent || '') && !!document.querySelector('#aoModal .ai-safe-note .ai-safe-link')), null);
  await p.evaluate(() => window.aiOcrClose && window.aiOcrClose()); await p.waitForTimeout(200);

  // お知らせから日付を読む
  await p.evaluate(() => window.calAiOpen && window.calAiOpen()); await p.waitForTimeout(400);
  await checkLink('お知らせから日付を読む', '#caiModal .ai-safe-link', '#caiModal');
  await p.evaluate(() => window.calAiClose && window.calAiClose()); await p.waitForTimeout(200);

  // AI トレーナー（✕ で閉じる・［マニュアルで開く］で画面ごと移る）
  await p.evaluate(() => window.trainerOpen && window.trainerOpen('ask')); await p.waitForTimeout(400);
  await checkLink('AI トレーナー', '#trnPanel .trn-note .ai-safe-link', '#trnPanel');
  if (!(await vis('#trnPanel'))) await p.evaluate(() => window.trainerOpen('ask'));
  await p.click('#trnPanel .trn-note .ai-safe-link'); await p.waitForTimeout(250);
  await p.click('#manPeek .man-peek-x'); await p.waitForTimeout(150);
  ok('✕ で小窓が閉じる', !(await peekOpen()), null);
  await p.click('#trnPanel .trn-note .ai-safe-link'); await p.waitForTimeout(250);
  await p.click('#manPeek [data-peek="full"]'); await p.waitForTimeout(500);
  ok('［マニュアルで開く］でマニュアルの画面にその章が出る', await p.evaluate(() => !document.getElementById('manPeek') && document.getElementById('tab-manual')?.classList.contains('active') && /AI を使うときの注意/.test(document.getElementById('manMain')?.textContent || '')), null);

  ok('JS エラーなし', errs.length === 0, errs);
  console.log(out.join('\n'));
  const f = out.filter(s => s.startsWith('FAIL')).length;
  console.log(`ai-safety: PASS=${out.length - f} FAIL=${f}`);
  await b.close(); srv.close(); process.exit(f ? 1 : 0);
})();
