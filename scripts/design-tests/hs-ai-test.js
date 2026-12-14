// 貨物名から HS コードを AI で推測する（js/quote/hs-ai.js）：ボタン・準備中・送る中身・候補・入れる・置き換え・閲覧中・古いサーバー・エラー。
//   架空データ・外部接続なし（AI は偽物）。node scripts/design-tests/hs-ai-test.js   （既定は Industry・新画面／CLASSIC=1／EDITOR=v1／W=390）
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
  const W = +(process.env.W || 1400);
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(cl => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify(cl ? { site: false, doc: false } : { site: true, doc: true })); } catch (e) {} }, !!process.env.CLASSIC);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(10000);
  const out = []; const ok = (n, c, d) => { const l = (c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)); out.push(l); console.error(l); };
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(900);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(1000);
  await p.evaluate(() => { const s3 = document.querySelector('#e2Steps [data-e2s="3"]'); if (s3) s3.click(); else window.openQuoteSectionFromDigest('section-cargo'); }); await p.waitForTimeout(400);

  // ボタン
  const btn = await p.evaluate(() => { const b = document.getElementById('hsAiBtn'), hs = document.getElementById('cond-hs'); return b && { next: b.previousElementSibling === hs, row: b.parentElement.classList.contains('cg-row'), vis: !!b.getClientRects().length, text: b.textContent }; });
  ok('HS コードの欄のすぐ右に［🤖 AI で推測］', btn && btn.next && btn.row && btn.vis && /AI で推測/.test(btn.text), btn);
  if (W <= 600) {
    const ov = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok('スマホ幅：ボタンを足しても横にはみ出さない', ov <= 1, ov);
  }

  // 準備中
  await p.evaluate(() => { window.aiOcrStatus = async () => ({ ready: false, reason: 'disabled' }); window.aiOcrStatusText = () => 'AI 読み取りはまだ使えない設定です'; document.getElementById('hsAiBtn').click(); });
  await p.waitForTimeout(300);
  ok('準備中：窓は開き、理由と WEBタリフへの近道を出す', await p.evaluate(() => !document.getElementById('hsaModal').hidden && /使えない設定/.test(document.getElementById('hsaBody').textContent) && !!document.querySelector('#hsaBody .hsa-link[href*="kanzei"]')));
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  ok('Esc で閉じる', await p.evaluate(() => document.getElementById('hsaModal').hidden));

  // 推測（偽物）
  await p.evaluate(() => {
    const c = document.getElementById('cond-cargo'); c.value = 'USB ケーブル'; c.dispatchEvent(new Event('input', { bubbles: true }));
    const cu = document.getElementById('qf-customer'); if (cu) { cu.value = 'テスト商事'; cu.dispatchEvent(new Event('input', { bubbles: true })); }
    window.aiOcrStatus = async () => ({ ready: true });
    window.__sent = null;
    window.aiOcrPost = async (b) => { window.__sent = b; await new Promise(r => setTimeout(r, 150)); return { ok: true, usage: { total: 750, usd: 0.008 },
      candidates: [{ hs: '8544.42', desc: '電気導体（接続子付き）', reason: '銅線にコネクターが付いている', confidence: 'mid' }, { hs: '8544.49', desc: 'その他の電気導体', reason: '接続子なしの場合', confidence: 'low' }],
      questions: ['コネクターは付いていますか'], note: '' }; };
    window.hsAiOpen();
  });
  await p.waitForTimeout(250);
  ok('開くと貨物名が入っている', await p.evaluate(() => document.getElementById('hsaCargo').value === 'USB ケーブル'));
  await p.evaluate(() => { document.getElementById('hsaDetail').value = '銅線・樹脂被覆'; document.getElementById('hsaGo').click(); });
  await p.waitForTimeout(40);
  ok('推測中は［推測する］を押せない', await p.evaluate(() => document.getElementById('hsaGo').disabled && /考えています/.test(document.getElementById('hsaOut').textContent)));
  await p.waitForTimeout(400);
  const sent = await p.evaluate(() => window.__sent);
  ok('送る中身：action=guessHs・貨物名・補足・向きだけ（お客様名は送らない）', sent && sent.action === 'guessHs' && sent.cargo === 'USB ケーブル' && sent.detail === '銅線・樹脂被覆' && 'dir' in sent && !JSON.stringify(sent).includes('テスト商事'), sent);
  const res = await p.evaluate(() => ({ codes: [...document.querySelectorAll('#hsaOut .hsa-code')].map(e => e.textContent), conf: [...document.querySelectorAll('#hsaOut .hsa-conf')].map(e => e.textContent), q: document.querySelector('#hsaOut .hsa-qs') && document.querySelector('#hsaOut .hsa-qs').textContent, disc: !!document.querySelector('#hsaOut .hsa-disc'), usage: (document.querySelector('#hsaOut .hsa-usage') || {}).textContent || '', detail: document.getElementById('hsaDetail').value }));
  ok('候補 2 件・確度の札・確かめたいこと・目安の注意・使った量', res.codes.join() === '8544.42,8544.49' && /有力/.test(res.conf[0]) && /目安/.test(res.conf[1]) && /コネクター/.test(res.q) && res.disc && /750/.test(res.usage), res);
  ok('推測のあとも補足の欄の文は残る', res.detail === '銅線・樹脂被覆', res.detail);
  ok('まだ欄には入れない（人が選ぶまで）', await p.evaluate(() => document.getElementById('cond-hs').value === ''));

  // 入れる
  await p.evaluate(() => { window.__ch = 0; document.getElementById('cond-hs').addEventListener('change', () => window.__ch++, { once: true }); document.querySelector('#hsaOut .hsa-apply[data-hs="8544.42"]').click(); });
  await p.waitForTimeout(200);
  const ap = await p.evaluate(() => ({ v: document.getElementById('cond-hs').value, ch: window.__ch, same: !!document.querySelector('#hsaOut .hsa-same'), other: (document.querySelector('#hsaOut .hsa-apply[data-hs="8544.49"]') || {}).textContent }));
  ok('［この番号を入れる］で HS の欄に入り change が出る', ap.v === '8544.42' && ap.ch === 1, ap);
  ok('入れた候補は「✓ 入力済み」・ほかは「置き換える」', ap.same && /置き換える/.test(ap.other || ''), ap);
  await p.evaluate(() => document.querySelector('#hsaOut .hsa-apply[data-hs="8544.49"]').click()); await p.waitForTimeout(150);
  ok('置き換えもできる', await p.evaluate(() => document.getElementById('cond-hs').value === '8544.49'));

  // 🤖 AI推定の札と見積書の注記（2026-12）
  await p.evaluate(() => window.hsAiClose()); await p.waitForTimeout(100);
  const tg = await p.evaluate(() => { const t = document.getElementById('hsAiTag'); return { ai: document.getElementById('cond-hs-ai').value, vis: !!(t && !t.hidden && t.getClientRects().length), flag: window.hsAiFlag(), cond: window.getConditions().hsAi }; });
  ok('AI で入れると欄の横に「🤖 AI推定」の札・控え・hsAi=true', tg.ai === '8544.49' && tg.vis && tg.flag && tg.cond === true, tg);
  await p.evaluate(() => { document.getElementById('qf-doc-en').value = '0'; window.openQuoteDoc(); }); await p.waitForTimeout(900);
  const jp = await p.evaluate(() => { const n = document.querySelector('#qdPreview .qd-hs-ai'); return n && n.parentElement.textContent; });
  ok('御見積書（日本語）：番号の横に「※AIによる推定（正式な分類は通関時に確定します）」', /8544\.49/.test(jp || '') && /※AIによる推定（正式な分類は通関時に確定します）/.test(jp || ''), jp);
  await p.evaluate(() => { window.closeQuoteDoc && window.closeQuoteDoc(); document.getElementById('qf-doc-en').value = '1'; window.openQuoteDoc(); }); await p.waitForTimeout(900);
  const en = await p.evaluate(() => (document.querySelector('#qdPreview .qd-hs-ai') || {}).textContent || '');
  ok('御見積書（英語）：「* Estimated by AI (…customs clearance)」', /\* Estimated by AI \(final classification to be confirmed at customs clearance\)/.test(en), en);
  await p.evaluate(() => { window.closeQuoteDoc && window.closeQuoteDoc(); document.getElementById('qf-doc-en').value = ''; }); await p.waitForTimeout(300);
  await p.evaluate(() => window.openPreviewDirect()); await p.waitForTimeout(700);
  const pv = await p.evaluate(() => { const m = document.getElementById('previewModal') || document.body; return /8544\.49　※AIによる推定（正式な分類は通関時に確定します）/.test(m.textContent); });
  ok('画面のプレビュー：HSコードの横に「※AIによる推定」', pv);
  await p.evaluate(() => { if (typeof window.closePreview === 'function') window.closePreview(); else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); }); await p.waitForTimeout(300);
  if (process.env.OUT) {
    await p.evaluate(() => window.openQuoteDoc()); await p.waitForTimeout(900);
    const el = await p.$('#qdPreview .qd-hs-ai'); if (el) { await el.scrollIntoViewIfNeeded(); await p.screenshot({ path: process.env.OUT + '/hs-ai-note-' + W + '.png' }); }
    await p.evaluate(() => window.closeQuoteDoc && window.closeQuoteDoc()); await p.waitForTimeout(300);
    await p.evaluate(() => document.getElementById('cond-hs').scrollIntoView({ block: 'center' })); await p.waitForTimeout(200);
    await p.screenshot({ path: process.env.OUT + '/hs-ai-tag-' + W + '.png' });
  }
  // 保存と開き直し
  const saved = await p.evaluate(() => { const d = window.gatherAllData ? window.gatherAllData() : null; return d && d.fields && d.fields['cond-hs-ai']; });
  ok('案件の保存データに控え（cond-hs-ai）が入る', saved === '8544.49', saved);
  await p.evaluate(() => { const d = window.gatherAllData(); document.getElementById('cond-hs-ai').value = ''; window.hsAiSync(); window._applyQuoteData(d); }); await p.waitForTimeout(400);
  ok('開き直しても札が出る', await p.evaluate(() => { const t = document.getElementById('hsAiTag'); return window.hsAiFlag() && t && !t.hidden; }));
  // ✓ 確かめた
  await p.evaluate(() => document.querySelector('#hsAiTag .hsa-tag-ok').click()); await p.waitForTimeout(150);
  ok('［✓ 確かめた］で札と注記が消える（番号はそのまま）', await p.evaluate(() => document.getElementById('hsAiTag').hidden && !window.getConditions().hsAi && document.getElementById('cond-hs').value === '8544.49' && document.getElementById('cond-hs-ai').value === ''));
  await p.evaluate(() => window.openQuoteDoc()); await p.waitForTimeout(900);
  ok('確かめたあとの御見積書には注記を出さない', await p.evaluate(() => !document.querySelector('#qdPreview .qd-hs-ai') && /8544\.49/.test(document.getElementById('qdPreview').textContent)));
  await p.evaluate(() => window.closeQuoteDoc && window.closeQuoteDoc()); await p.waitForTimeout(300);
  // 人が書き直したら消える
  await p.evaluate(() => window.hsAiApply('8544.42')); await p.waitForTimeout(100);
  ok('もう一度 AI で入れると札が戻る', await p.evaluate(() => window.hsAiFlag() && !document.getElementById('hsAiTag').hidden));
  await p.evaluate(() => { const e = document.getElementById('cond-hs'); e.value = '8544.42.000'; e.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(100);
  ok('人が番号を書き直すと札が消え、控えも消える', await p.evaluate(() => !window.hsAiFlag() && document.getElementById('hsAiTag').hidden && document.getElementById('cond-hs-ai').value === ''));
  await p.evaluate(() => { const e = document.getElementById('cond-hs'); e.value = '8544.42'; e.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(100);
  ok('同じ番号に戻しても AI の推定には戻さない', await p.evaluate(() => !window.hsAiFlag()));
  await p.evaluate(() => window.hsAiApply('8544.49')); await p.waitForTimeout(100);

  // 閲覧中
  await p.evaluate(() => { window.__vm = window.quoteIsViewMode; window.quoteIsViewMode = () => true; window.hsAiOpen(); });
  await p.waitForTimeout(200);
  await p.evaluate(() => document.getElementById('hsaGo').click()); await p.waitForTimeout(400);
  ok('閲覧中：入れるボタンは押せない・hsAiApply も入れない', await p.evaluate(() => [...document.querySelectorAll('#hsaOut .hsa-apply')].every(b => b.disabled) && window.hsAiApply('8544.42') === false && document.getElementById('cond-hs').value === '8544.49'));
  await p.evaluate(() => { window.quoteIsViewMode = window.__vm; window.hsAiClose(); });

  // 空・古いサーバー・エラー
  await p.evaluate(() => { window.hsAiOpen(); }); await p.waitForTimeout(150);
  await p.evaluate(() => { document.getElementById('hsaCargo').value = ''; window.__sent = null; document.getElementById('hsaGo').click(); }); await p.waitForTimeout(150);
  ok('貨物名が空なら送らず案内', await p.evaluate(() => window.__sent === null && /貨物名を入れて/.test(document.getElementById('hsaOut').textContent)));
  await p.evaluate(() => { window.aiOcrPost = async () => ({ ok: false, error: 'bad_action', message: '使えない操作です' }); document.getElementById('hsaCargo').value = 'タオル'; document.getElementById('hsaGo').click(); }); await p.waitForTimeout(200);
  ok('古いサーバー（bad_action）：入れ直しが必要と案内', await p.evaluate(() => /入れ直す必要/.test(document.getElementById('hsaOut').textContent)));
  await p.evaluate(() => { window.aiOcrPost = async () => ({ ok: false, error: 'rate_limited', message: '短い時間に続けて使われました' }); document.getElementById('hsaGo').click(); }); await p.waitForTimeout(200);
  ok('エラーはその文を出す', await p.evaluate(() => /短い時間/.test(document.getElementById('hsaOut').textContent)));
  await p.evaluate(() => document.getElementById('hsaModal').click()); await p.waitForTimeout(100);
  ok('外側を押すと閉じる', await p.evaluate(() => document.getElementById('hsaModal').hidden));

  if (process.env.OUT) {
    await p.evaluate(() => { window.aiOcrPost = async () => ({ ok: true, usage: { total: 750, usd: 0.008 }, candidates: [{ hs: '8544.42', desc: '電気導体（接続子付き）', reason: '銅線にコネクターが付いている', confidence: 'mid' }, { hs: '8544.49', desc: 'その他の電気導体', reason: '接続子なしの場合', confidence: 'low' }], questions: ['コネクターは付いていますか'], note: '' }); window.hsAiOpen(); });
    await p.waitForTimeout(200); await p.evaluate(() => { document.getElementById('hsaCargo').value = 'USB ケーブル'; document.getElementById('hsaGo').click(); }); await p.waitForTimeout(300);
    await p.screenshot({ path: process.env.OUT + '/hs-ai-' + W + '.png' });
  }
  ok('ページのエラーなし', errs.length === 0, errs);
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log((fail ? '❌ ' : '✅ ') + (out.length - fail) + ' / ' + out.length);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
