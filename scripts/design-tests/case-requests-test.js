// 🙋 依頼されていること（js/quote/case-requests.js ＋ route-ai.js の取り込み）：① 基本の一覧・追加／対応済み／期限／削除・
//   依頼の文から読む（AI なし・AI は偽物）→ 確認画面 → 一覧へ・同じ文は重ねない・保存データ・新規で空になる・閲覧中は触れない。
//   架空データ・外部接続なし。node scripts/design-tests/case-requests-test.js   （既定は Industry・新画面／CLASSIC=1／EDITOR=v1／W=390）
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
  const out = []; const ok = (n, c, d) => { const l = (c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)); out.push(l); console.error(l); };
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(1000);
  await p.evaluate(() => { const s1 = document.querySelector('#e2Steps [data-e2s="1"]'); if (s1) s1.click(); }); await p.waitForTimeout(300);

  const vis = sel => p.evaluate(s => { const e = document.querySelector(s); return !!(e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'); }, sel);
  ok('① 基本に「🙋 依頼されていること」の枠が出る', await vis('#crqBlock') && /依頼されていること/.test(await p.evaluate(() => document.getElementById('crqBlock').textContent)));
  ok('空のときは案内と［🤖 依頼の文から読み取る］', await p.evaluate(() => !!document.querySelector('#crqRoot .crq-empty [data-crq="src"]')));

  // 手で追加
  await p.evaluate(() => document.querySelector('#crqRoot [data-crq="add"]').click()); await p.waitForTimeout(150);
  await p.evaluate(() => { document.getElementById('crqAddText').value = '通関の費用も見積に含める'; document.getElementById('crqAddDue').value = '2026-12-20'; document.querySelector('#crqRoot [data-crq="addgo"]').click(); });
  await p.waitForTimeout(200);
  let list = await p.evaluate(() => window.crqList());
  ok('手で追加：一覧に入り、保存の隠し入力にも入る', list.length === 1 && list[0].t === '通関の費用も見積に含める' && list[0].k === 'svc' && list[0].due === '2026-12-20' && list[0].src === 'manual' && (await p.evaluate(() => JSON.parse(document.getElementById('qf-requests').value).length)) === 1, list);
  ok('件数の表示「未対応 1 件」・枠は注意の色', await p.evaluate(() => /未対応 1 件/.test(document.getElementById('crqSum').textContent) && document.getElementById('crqBlock').classList.contains('has-open')));
  ok('入れたら未保存の変更になる', await p.evaluate(() => typeof window.quoteIsDirty !== 'function' || window.quoteIsDirty()));
  // 同じ文は重ねない
  const dup = await p.evaluate(() => window.crqAdd([{ text: '通関の費用も 見積に含める' }]));
  ok('同じ文（空白の違いだけ）は重ねない', dup === 0 && (await p.evaluate(() => window.crqList().length)) === 1, dup);

  // 対応済み
  await p.evaluate(() => { const c = document.querySelector('#crqRoot .crq-row [data-crq="done"]'); c.click(); }); await p.waitForTimeout(200);
  list = await p.evaluate(() => window.crqList());
  ok('対応済みのチェック：記録され、行が済みの見た目・「すべて対応済み」', list[0].done === true && !!list[0].doneAt && await p.evaluate(() => document.querySelector('#crqRoot .crq-row').classList.contains('is-done') && /すべて対応済み/.test(document.getElementById('crqSum').textContent)), list);
  // 文を直す
  await p.evaluate(() => { const t = document.querySelector('#crqRoot .crq-row [data-crq="text"]'); t.value = '通関と保険の費用も含める'; t.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(150);
  ok('文を直すと保存される', (await p.evaluate(() => window.crqList()[0].t)) === '通関と保険の費用も含める');

  // 依頼の文から読む（AI なし）
  await p.evaluate(() => { window.aiOcrStatus = async () => ({ ready: false, reason: 'disabled' }); window.routeAiOpen(); }); await p.waitForTimeout(300);
  const RULE = 'いつもお世話になっております。\n東京から HAIPHONG まで 40HC×2 の輸出です。\n・12月15日までにご回答をお願いします。\n・FCL と LCL の両方の見積をお願いします。\n・原産地証明の手配も可能か教えてください。\nよろしくお願いいたします。';
  await p.evaluate(t => { const ta = document.getElementById('raText'); ta.value = t; ta.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-ra="rule"]').click(); }, RULE);
  await p.waitForTimeout(250);
  const rq = await p.evaluate(() => [...document.querySelectorAll('#raBody tr.ra-row')].filter(tr => /^req/.test(tr.dataset.k)).map(tr => ({ t: tr.querySelector('.ra-req-t').value, k: tr.querySelector('.ra-req-k').value, d: tr.querySelector('.ra-req-d').value, on: tr.classList.contains('is-on') })));
  ok('AI なし：確認画面に「依頼されていること」の欄が出る', await p.evaluate(() => /依頼されていること/.test(document.getElementById('raBody').textContent)) && rq.length >= 3, rq);
  ok('AI なし：期限の文は種類「回答・期限」と日付 12/15', rq.some(x => /12月15日/.test(x.t) && x.k === 'due' && /^\d{4}-12-15$/.test(x.d)), rq);
  ok('AI なし：FCL と LCL の両方＝比較・別案／原産地証明＝書類', rq.some(x => /両方/.test(x.t) && x.k === 'alt') && rq.some(x => /原産地/.test(x.t) && x.k === 'doc'), rq);
  ok('AI なし：あいさつ（よろしく・お世話）は拾わない', !rq.some(x => /よろしく|お世話/.test(x.t)), rq);
  await p.evaluate(() => document.getElementById('raApply').click()); await p.waitForTimeout(500);
  list = await p.evaluate(() => window.crqList());
  ok('入れる：一覧に足される（印は 🔍）', list.length === 1 + rq.length && list.slice(1).every(x => x.src === 'rule'), list);

  // AI で読む（偽物）
  await p.evaluate(() => {
    window.__sent = null;
    window.aiOcrStatus = async () => ({ ready: true });
    window.aiOcrPost = async (b) => { window.__sent = b; return { ok: true, route: { incoterms: '', direction: '', mode: '', pol: '', pod: '', pickups: [], deliveries: [], containers: [], packages: [], notes: [], unclear: [],
      requests: [{ text: '12月15日までにご回答をお願いします。', kind: 'due', due: '2026-12-15' }, { text: '保険の費用も含めてください', kind: 'svc', due: '' }] } }; };
    window.uiConfirm = async (o) => { if (o.content) { const c = o.content.querySelector('.ei-ai-ck'); if (c) c.checked = true; } return true; };
    window.routeAiOpen();
  });
  await p.waitForTimeout(300);
  await p.evaluate(() => { const ta = document.getElementById('raText'); ta.value = '保険の費用も含めてください。12月15日までにご回答をお願いします。'; ta.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('raAi').click(); });
  await p.waitForTimeout(600);
  ok('AI：今日の日付を送る', /^\d{4}-\d{2}-\d{2}$/.test(await p.evaluate(() => (window.__sent || {}).today || '')));
  const ar = await p.evaluate(() => [...document.querySelectorAll('#raBody tr.ra-row')].filter(tr => /^req/.test(tr.dataset.k)).map(tr => ({ t: tr.querySelector('.ra-req-t').value, on: tr.classList.contains('is-on'), cur: tr.querySelector('.ra-cur').textContent })));
  ok('AI：一覧にすでにある文は「入力済み」でチェックしない・新しい文はチェック', ar.length === 2 && !ar[0].on && /入力済み/.test(ar[0].cur) && ar[1].on, ar);
  await p.evaluate(() => document.getElementById('raApply').click()); await p.waitForTimeout(500);
  const after = await p.evaluate(() => window.crqList());
  ok('AI：入れると 1 件だけ足される（印は 🤖）', after.length === list.length + 1 && after[after.length - 1].src === 'ai' && after[after.length - 1].k === 'svc', after);
  ok('依頼だけを入れたときは ① 基本のまま', await p.evaluate(() => { const t = document.getElementById('tab-quote-make'); return !t.dataset.e2 || t.dataset.e2 === '1'; }));

  // 削除
  const before = after.length;
  await p.evaluate(() => { const rows = document.querySelectorAll('#crqRoot .crq-row'); rows[rows.length - 1].querySelector('[data-crq="del"]').click(); }); await p.waitForTimeout(200);
  ok('✕ で消える', (await p.evaluate(() => window.crqList().length)) === before - 1);

  // 案件の読み込み（crqSync）・新規で空
  await p.evaluate(() => { document.getElementById('qf-requests').value = JSON.stringify([{ id: 'x1', t: '別の案件の依頼', k: 'ask', due: '', done: false }]); window.crqSync(); }); await p.waitForTimeout(150);
  ok('読み込んだ値で描き直す（crqSync）', await p.evaluate(() => document.querySelectorAll('#crqRoot .crq-row').length === 1 && document.querySelector('#crqRoot .crq-text').value === '別の案件の依頼'));
  await p.evaluate(() => { if (window.cloudConfirmLeaveUnsaved) window.cloudConfirmLeaveUnsaved = async () => true; window.uiConfirm = async () => true; });
  await p.evaluate(() => window.qpNewQuote && window.qpNewQuote()); await p.waitForTimeout(1200);
  ok('新規作成で空に戻る', await p.evaluate(() => window.crqList().length === 0 && !!document.querySelector('#crqRoot .crq-empty')));

  // 閲覧中
  await p.evaluate(() => { window.crqAdd([{ text: '閲覧中のテスト', kind: 'other' }]); window.quoteIsViewMode = () => true; window.crqSync(); }); await p.waitForTimeout(150);
  ok('閲覧中は入力できない（✕・追加なし）', await p.evaluate(() => !document.querySelector('#crqRoot [data-crq="del"]') && !document.querySelector('#crqRoot [data-crq="add"]') && document.querySelector('#crqRoot .crq-text').readOnly));

  ok('ページのエラーなし', errs.length === 0, errs);
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log((fail ? '❌ ' : '✅ ') + (out.length - fail) + '/' + out.length);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
