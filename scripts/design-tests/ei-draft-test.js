// メール取込の確認作業の一時保存：解析結果・直した内容・✅❌・チェックを控え、開き直す（再読み込み）と「前回の続き」から再開できる
//   node scripts/design-tests/ei-draft-test.js        （THEME=1 で Industry・W=390 でスマホ幅）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
const W = +process.env.W || 1440, PHONE = W <= 600;
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + ' → ' + JSON.stringify(x)); } };
const TXT = "お見積り申し上げます。\n\n1. OCEAN FREIGHT USD 1,200 /20GP\n2. THC ¥34,900 /CNTR\n3. DOC FEE ¥5,000 /BL\n\n【リマーク】\n燃料サーチャージは別途。";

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
  const errs = [];
  const open = async () => {
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); p.setDefaultTimeout(8000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
    await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(300);
    return p;
  };
  const raw = p => p.evaluate(() => JSON.parse(localStorage.getItem('eiReviewDrafts_v1') || '{}'));
  let p = await open();
  await p.evaluate(() => localStorage.removeItem('eiReviewDrafts_v1'));
  await p.evaluate(() => window.openEmailImport()); await p.waitForTimeout(200);
  ok('控えが無いときは「前回の続き」の帯は出ない', await p.evaluate(() => document.getElementById('eiDraftBar').hidden));
  await p.evaluate(t => { document.getElementById('eiText').value = t; window.eiParse(); }, TXT); await p.waitForTimeout(1200);
  let d = await raw(p);
  ok('読み取ると自動で一時保存される（解析結果・貼った文）', Object.keys(d).length === 1 && Object.values(d)[0].n === 3 && /OCEAN FREIGHT/.test(Object.values(d)[0].text), Object.keys(d));
  ok('下の帯に［💾 一時保存］と保存の時刻', await p.evaluate(() => !!document.querySelector('#eiActions .ei-draft-btn') && /一時保存 \d\d:\d\d/.test(document.getElementById('eiDraftStamp').textContent)), await p.evaluate(() => document.getElementById('eiDraftStamp').textContent));
  // 確認作業：品名を直す・2 行目のチェックを外す・リマークの文を直す
  await p.evaluate(() => {
    const trs = document.querySelectorAll('#eiReviewWrap .ei-table tbody tr');
    const n = trs[0].querySelector('.ei-name'); n.value = 'O/F（直した）'; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true }));
    const c = trs[1].querySelector('.ei-chk'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true }));
    const r = document.querySelector('#eiReviewWrap .ei-rem-text'); r.value = '燃料サーチャージは別途（直した）'; r.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await p.waitForTimeout(1200);
  d = Object.values(await raw(p))[0];
  ok('直した内容も自動で控える（少しまとめて）', d && d.fields.includes('O/F（直した）') && d.fields.includes('燃料サーチャージは別途（直した）'), d && d.fields.slice(0, 12));
  await p.evaluate(() => document.querySelector('#eiActions .ei-draft-btn').click()); await p.waitForTimeout(200);
  ok('［💾 一時保存］を押すと知らせが出る', await p.evaluate(() => /一時保存しました/.test([...document.querySelectorAll('#toast-container .toast')].map(t => t.textContent).join('|'))));

  // ページを開き直す（再読み込み・編集モードが外れたあとなど）
  await p.close();
  p = await open();
  await p.evaluate(() => window.openEmailImport()); await p.waitForTimeout(200);
  const bar = await p.evaluate(() => { const b = document.getElementById('eiDraftBar'); return { hidden: b.hidden, text: b.textContent, step: document.getElementById('emailImportBox').dataset.eiStep }; });
  ok('開き直すと「前回の確認作業の続きがあります（日時・明細 3 行）」の帯', !bar.hidden && /前回の確認作業の続き/.test(bar.text) && /明細 3 行/.test(bar.text) && bar.step === 'paste', bar);
  await p.evaluate(() => document.querySelector('#eiDraftBar .ei-dr-go').click()); await p.waitForTimeout(400);
  const st = await p.evaluate(() => {
    const trs = [...document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')];
    return { step: document.getElementById('emailImportBox').dataset.eiStep, rows: trs.length, n0: trs[0].querySelector('.ei-name').value, edited: trs[0].dataset.edited, c1: trs[1].querySelector('.ei-chk').checked, c2: trs[2].querySelector('.ei-chk').checked,
      rem: document.querySelector('#eiReviewWrap .ei-rem-text').value, text: document.getElementById('eiText').value, bar: document.getElementById('eiDraftBar').hidden };
  });
  ok('［続きから再開］で「② 確かめる」の状態に戻る（明細 3 行・貼った文）', st.step === 'review' && st.rows === 3 && /OCEAN FREIGHT/.test(st.text) && st.bar, st);
  ok('直した品名・外したチェック・直したリマークも戻る（直した行は「修正済み」）', st.n0 === 'O/F（直した）' && st.edited === '1' && st.c1 === false && st.c2 === true && st.rem === '燃料サーチャージは別途（直した）', st);
  // 挿入すると控えは消える
  await p.evaluate(() => window.quoteModeEdit && window.quoteModeEdit()); await p.waitForTimeout(200);
  await p.evaluate(() => window.eiInsertRows()); await p.waitForTimeout(500);
  ok('挿入し終えたら一時保存の控えは消える', Object.keys(await raw(p)).length === 0, await raw(p));
  await p.evaluate(() => window.openEmailImport()); await p.waitForTimeout(200);
  ok('挿入のあと開いても「前回の続き」は出ない', await p.evaluate(() => document.getElementById('eiDraftBar').hidden));
  // 破棄
  await p.evaluate(t => { document.getElementById('eiText').value = t; window.eiParse(); }, TXT); await p.waitForTimeout(1200);
  await p.evaluate(() => window.closeEmailImport());
  await p.close();
  p = await open();
  await p.evaluate(() => window.openEmailImport()); await p.waitForTimeout(200);
  await p.evaluate(() => { window.uiConfirm = async () => true; document.querySelector('#eiDraftBar .ei-dr-x').click(); }); await p.waitForTimeout(200);
  ok('［破棄］で控えを消し、帯も消える', Object.keys(await raw(p)).length === 0 && await p.evaluate(() => document.getElementById('eiDraftBar').hidden));
  // サブコン専用の入口は別に控える
  await p.evaluate(t => { document.getElementById('eiText').value = t; window.eiParse(); }, TXT); await p.waitForTimeout(1200);
  await p.evaluate(() => window.closeEmailImport());
  await p.evaluate(() => { window.statsMasterState = () => 'master'; window.eiOpenForSubcon('テスト運送'); }); await p.waitForTimeout(200);
  ok('入口が違う（サブコン専用）ときは、通常の取込の控えを出さない', await p.evaluate(() => document.getElementById('eiDraftBar').hidden));
  ok('画面のエラーが出ていない', errs.length === 0, errs);
  await b.close(); srv.close();
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
