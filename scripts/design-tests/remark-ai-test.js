// リマーク（条件・免責）を AI で読む（js/quote/remark-ai.js・2026-12）の試験。
//   node scripts/design-tests/remark-ai-test.js   （THEME=1 で Industry、EDITOR=v2 で新しい画面、W=390 でスマホ幅）
//   AI の Edge Function（ai-ocr）は page.route で偽の返事を返す（外部には送らない）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
const out = [];
process.on('unhandledRejection', e => { console.log(out.join('\n')); console.log('ERROR ' + (e && e.message)); process.exit(1); });
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const v2 = process.env.EDITOR === 'v2';
  const W = +(process.env.W || 1400);
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html` + (v2 ? '?editor=v2' : '');
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));
  const ctx = await b.newContext({ viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {} });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  // 偽の Edge Function（ai-ocr）
  const sent = []; let mode = { ready: false, reply: null };
  await ctx.route(u => /\/functions\/v1\/ai-ocr/.test(u.href), async r => {
    let body = {}; try { body = JSON.parse(r.request().postData() || '{}'); } catch (e) {}
    sent.push(body);
    if (body.action === 'status') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ready: mode.ready, reason: mode.ready ? 'ok' : 'disabled', model: 'claude-opus-5-5' }) });
    if (body.action === 'readRemarks') {
      if (mode.reply === 'bad_action') return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'bad_action', message: '使えない操作です' }) });
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mode.reply) });
    }
    return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'bad_action' }) });
  });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(600);
  // ログイン中に見せる（ai-ocr の post はセッションを見る）
  await p.evaluate(() => { window.cloudGetClient = () => ({ auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) } }); });
  const Wt = ms => p.waitForTimeout(ms);
  const toasts = () => p.evaluate(() => [...document.querySelectorAll('#toast-container .toast, .toast')].map(t => t.textContent).join(' | '));

  ok('入口のボタン「🤖 AI でリマークを読む」が道具の行にある', await p.evaluate(() => { const r = document.getElementById('rsTools'); return !!r && !!r.querySelector('#rmaBtn'); }));
  ok('道具の行の既存のボタン（選んだ文をプリセットに・候補を探す）もそのまま', await p.evaluate(() => !!document.getElementById('rsMakeBtn') && !!document.getElementById('rsCandBtn')));

  // ---- AI が使えないとき：AI を使わずに文を分ける ----
  await p.evaluate(() => document.getElementById('rmaBtn').click()); await Wt(500);
  ok('ボタンで読み取りの画面が開く', await p.evaluate(() => !document.getElementById('rmaModal').hidden && !!document.getElementById('rmaText')));
  ok('AI が使えないときは「AI で読む」「画像・PDF から読む」は押せず、案内が出る', await p.evaluate(() => document.getElementById('rmaAi').disabled && document.getElementById('rmaImg').disabled && /AI を使わずに文を分ける/.test(document.getElementById('rmaStatus').textContent)));
  await p.evaluate(() => {
    const ta = document.getElementById('rmaText');
    ta.value = 'お世話になっております。\nFree time: 7 days at destination.\n危険品は MSDS を事前にご提出ください。\nTEL: 03-1234-5678\ntaro@example.com\nよろしくお願いいたします。';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-rma="rule"]').click();
  }); await Wt(200);
  let rows = await p.$$eval('#rmaModal .rma-ja', els => els.map(e => e.value));
  ok('AI を使わずに分けると、挨拶・連絡先を除いた文が候補になる', rows.length === 2 && rows.includes('Free time: 7 days at destination.') && rows.includes('危険品は MSDS を事前にご提出ください。'), rows);
  await p.evaluate(() => document.querySelector('[data-rma="back"]').click()); await Wt(150);
  ok('「‹ 戻る」で貼り付けた文が残っている', await p.evaluate(() => /Free time/.test(document.getElementById('rmaText').value)));
  await p.evaluate(() => window.remarkAiClose());

  // ---- AI で読む（文） ----
  mode.ready = true;
  mode.reply = { ok: true, usage: { model: 'claude-opus-5-5', input: 700, output: 120, total: 820, usd: 0.01 }, unreadable: ['判読できない一文'], items: [
    { ja: 'スペース・機材の状況により、料金は変わる場合があります。', en: 'Rates are subject to space and equipment availability.', kind: 'space', audience: 'customer' },
    { ja: '仕向地でのフリータイムは7日間です。超過後はデマレージUSD 100/日がかかります。', en: 'Free time: 7 days at destination. Demurrage USD 100/day thereafter.', kind: 'freetime', audience: 'customer' },
    { ja: '請求書発行後30日以内にお支払いください。', en: 'Payment within 30 days of invoice.', kind: 'payment', audience: 'internal' },
    { ja: '既に入っている条件です。', en: '', kind: 'other', audience: 'customer' },
  ] };
  await p.evaluate(() => { const ta = document.getElementById('remarkTextarea'); ta.value = '既に入っている条件です。'; ta.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.evaluate(() => { const ai = window.aiOcrStatus; return ai && ai(true); });
  await p.evaluate(() => window.remarkAiOpen()); await Wt(600);
  ok('AI が使えるときは「AI で読む」が押せる', await p.evaluate(() => !document.getElementById('rmaAi').disabled && !document.getElementById('rmaImg').disabled));
  // 送る前の確認（チェックなし → 送らない）
  await p.evaluate(() => { window.__uc = 'nocheck'; window.uiConfirm = async (o) => { window.__ucContent = o.content ? o.content.textContent : ''; if (window.__uc === 'check') o.content.querySelector('.ei-ai-ck').checked = true; return true; }; });
  await p.evaluate(() => {
    const ta = document.getElementById('rmaText');
    ta.value = 'Dear Mr. Yamada,\nYAMATO LOGI quote conditions:\nRates are subject to space and equipment availability.\nContact: taro@example.com TEL 03-1234-5678';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await p.evaluate(() => { const ta = document.getElementById('remarkTextarea'); });
  // サブコンの名前（明細のサブコン欄）を 1 つ入れておく＝伏せる対象
  await p.evaluate(() => { const sv = document.querySelector('#tableBody input[data-field="sv"]'); if (sv) { sv.value = 'YAMATO LOGI'; } });
  const before = sent.filter(x => x.action === 'readRemarks').length;
  await p.evaluate(() => document.getElementById('rmaAi').click()); await Wt(500);
  ok('送る前の確認にチェックが無ければ送らない', sent.filter(x => x.action === 'readRemarks').length === before, sent.length);
  await p.evaluate(() => { window.__uc = 'check'; document.getElementById('rmaAi').click(); }); await Wt(900);
  const req = sent.filter(x => x.action === 'readRemarks').pop() || {};
  ok('action=readRemarks で文を送る', req.action === 'readRemarks' && typeof req.text === 'string', req);
  ok('送る文はメール・電話・サブコンの名前を伏せている', !!req.text && !/taro@example\.com/.test(req.text) && !/03-1234-5678/.test(req.text) && !/YAMATO LOGI/.test(req.text) && /<mail>/.test(req.text) && /<社名>/.test(req.text), req.text);
  ok('確認の画面に伏せた文を見せている', await p.evaluate(() => /<mail>/.test(window.__ucContent || '')));
  rows = await p.$$eval('#rmaModal .rma-item', els => els.map(e => ({ t: e.querySelector('.rma-ja').value, on: e.querySelector('input[type=checkbox]').checked, tags: e.querySelector('.rma-tags').textContent })));
  ok('確認画面に AI の結果が並ぶ（4 件）', rows.length === 4, rows);
  ok('お客様向けの条件は最初からチェック', rows[0].on && rows[1].on, rows);
  ok('社内向けの条件は最初はチェックなし（札つき）', !rows[2].on && /社内向け/.test(rows[2].tags), rows[2]);
  ok('リマーク欄に同じ文があればチェックなし（入力済みの札）', !rows[3].on && /入力済み/.test(rows[3].tags), rows[3]);
  ok('種類の札（フリータイムなど）が出る', /フリータイム/.test(rows[1].tags), rows[1].tags);
  ok('英文を英訳辞書に登録するチェックが出る', await p.evaluate(() => !!document.getElementById('rmaDict')));
  ok('読み取れなかった部分を出す', await p.evaluate(() => /判読できない一文/.test(document.getElementById('rmaBody').textContent)));
  ok('適用のボタンにチェックした件数が出る', await p.evaluate(() => /2 件/.test(document.getElementById('rmaApply').textContent)));
  // 文を直し、英訳辞書にも登録して入れる
  await p.evaluate(() => {
    window.__je = []; window.jeAdd = async (j, e) => { window.__je.push([j, e]); return true; };
    const ja = document.querySelectorAll('#rmaModal .rma-ja')[0]; ja.value = '料金はスペース・機材の状況により変わる場合があります。'; ja.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('rmaDict').checked = true;
    document.getElementById('rmaApply').click();
  }); await Wt(400);
  const remark = await p.evaluate(() => document.getElementById('remarkTextarea').value);
  ok('チェックした文（直した文）がリマーク欄の最後に入る', /既に入っている条件です。\n料金はスペース・機材の状況により変わる場合があります。\n仕向地でのフリータイムは7日間です/.test(remark), remark);
  ok('社内向け・入力済みの文は入らない（同じ文を重ねない）', !/30日以内/.test(remark) && (remark.match(/既に入っている条件です/g) || []).length === 1, remark);
  ok('英訳辞書に英文を登録する', await p.evaluate(() => window.__je.length === 2 && window.__je[0][1] === 'Rates are subject to space and equipment availability.'));
  ok('入れたら画面を閉じて知らせる', await p.evaluate(() => document.getElementById('rmaModal').hidden) && /2 件/.test(await toasts()), await toasts());

  // ---- サーバー側が古いとき ----
  mode.reply = 'bad_action';
  await p.evaluate(() => window.remarkAiOpen()); await Wt(400);
  await p.evaluate(() => { const ta = document.getElementById('rmaText'); ta.value = 'Free time 7 days'; ta.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('rmaAi').click(); }); await Wt(800);
  ok('サーバー側の部品が古いときは「入れ直す必要があります」と出す', /入れ直す/.test(await toasts()), await toasts());
  await p.evaluate(() => window.remarkAiClose());

  // ---- 画像・PDF から読む ----
  mode.reply = { ok: true, items: [{ ja: '保険は含まれておりません。', en: 'Insurance is not included.', kind: 'insurance', audience: 'customer' }], unreadable: [], usage: null };
  await p.evaluate(() => window.remarkAiOpen()); await Wt(500);
  await p.evaluate(() => document.getElementById('rmaImg').click()); await Wt(500);
  ok('「画像・PDF から読む」で画像の画面がリマーク用に開く', await p.evaluate(() => document.getElementById('aoModal').classList.contains('open') && /リマーク/.test(document.getElementById('aoTitle').textContent) && document.getElementById('rmaModal').hidden));
  // 画像を置いて、確認にチェックして送る
  await p.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 400; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 200); g.fillStyle = '#000'; g.fillText('Insurance not included', 10, 50);
    window.aiOcrDebug.setCanvas(c);
    document.querySelectorAll('#aoModal .ao-ck').forEach(x => { x.checked = true; x.dispatchEvent(new Event('change', { bubbles: true })); });
  }); await Wt(300);
  await p.evaluate(() => document.getElementById('aoSend').click()); await Wt(900);
  const imgReq = sent.filter(x => x.action === 'readRemarks').pop() || {};
  ok('画像は action=readRemarks で送る（JPEG）', !!imgReq.image && imgReq.mediaType === 'image/jpeg', Object.keys(imgReq));
  ok('画像の結果がリマークの確認画面に出る', await p.evaluate(() => !document.getElementById('rmaModal').hidden && [...document.querySelectorAll('#rmaModal .rma-ja')].some(t => /保険は含まれて/.test(t.value)) && /画像から/.test(document.getElementById('rmaBody').textContent)));
  await p.evaluate(() => window.remarkAiClose());
  // 料金の明細の「画像を AI で読む」はいつもどおり（リマーク用の題名が残らない）
  await p.evaluate(() => window.aiOcrOpen('')); await Wt(300);
  ok('ふつうの「画像を AI で読む」に戻すと題名も元どおり', await p.evaluate(() => document.getElementById('aoTitle').textContent === '📷 画像を AI で読む'));
  await p.evaluate(() => window.aiOcrClose());

  // ---- 閲覧中は開かない ----
  await p.evaluate(() => { window.__iv = window.quoteIsViewMode; window.quoteIsViewMode = () => true; window.remarkAiOpen(); });
  ok('閲覧中は開かない', await p.evaluate(() => document.getElementById('rmaModal').hidden));
  await p.evaluate(() => { window.quoteIsViewMode = window.__iv; });

  ok('ページのエラーなし', !errs.length, errs);
  console.log(out.join('\n')); console.log('FAIL=' + out.filter(x => x.startsWith('FAIL')).length + ' / ' + out.length);
  await b.close(); srv.close();
})();
