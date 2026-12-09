// 品名がマスターに無い明細行の［＋ マスターに登録］／［📨 登録を申請］の近道（新画面 ④ 費用）
//   node scripts/design-tests/master-reg-shortcut-test.js   （THEME=classic で現行）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html'); r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const th = process.env.THEME;
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=v2${th ? '&theme=' + th : ''}`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('fbFabHintDone_v1', '1'); localStorage.setItem('quoteRemarkSheetSeen_v1', '1'); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => { try { window.qpNewQuote(); } catch (e) {} }); await p.waitForTimeout(1200);
  await p.evaluate(() => { const b = document.querySelector('[data-e2s="4"]'); b && b.click(); }); await p.waitForTimeout(500);
  // 偽のマスター：状態・承認制・保存を差し替える
  await p.evaluate(() => {
    window.__st = 'none'; window.__appr = false; window.__saved = [];
    window.statsMasterState = () => window.__st;
    window.statsIsApprovalOn = () => window.__appr;
    window.statsEnsureMaster = async (f, v) => { window.__saved.push(['ensure', f, v]); };
    window.mdSave = async (f, v, d) => { window.__saved.push(['save', f, v, d]); };
    window.mdGet = () => null;
    const tr = [...document.querySelectorAll('#tableBody tr[id^="row-"]')].find(t => !t.dataset.virtual && !t.dataset.type);
    window.__id = tr.id.replace('row-', '');
    const set = (f, v) => { const e = document.getElementById(f + '-' + window.__id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
    set('nm', 'LSS 40'); set('un', "40'GP"); set('pq', '1'); set('pp', '450');
  });
  await p.waitForTimeout(300);
  const st = () => p.evaluate(() => { const tr = document.getElementById('row-' + window.__id); const b = tr.querySelector('.ca-reg'); const r = b && b.getBoundingClientRect(); return b ? { hidden: b.hidden, vis: !!r && r.width > 0, text: b.textContent, dis: b.disabled } : null; });
  ok('マスターにある品名（印なし）には出ない', (await st()).hidden, await st());
  // 印を付ける（マスターに無い名前）
  const mark = async on => { await p.evaluate(on => { const i = document.getElementById('nm-' + window.__id); i.classList.toggle('name-unregistered', on); i.dispatchEvent(new Event('input', { bubbles: true })); }, on); await p.waitForTimeout(200); };
  await mark(true);
  let s = await st();
  ok('マスターに無い品名には［＋ マスターに登録］が項目名の後ろに出る', !s.hidden && s.vis && /マスターに登録/.test(s.text), s);
  // 行の［⋯］にも
  const menu = await p.evaluate(async () => { const tr = document.getElementById('row-' + window.__id); tr.querySelector('.row-acts-hint').click(); await new Promise(r => setTimeout(r, 150)); const t = [...document.querySelectorAll('.ca-menu .ca-mi')].map(x => x.textContent); document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return t; });
  ok('行の［⋯］にも「品名をマスターに登録」', menu.some(t => /品名をマスターに登録/.test(t)), menu);
  // 押す → 確認画面 → 登録
  await p.evaluate(() => document.querySelector('#row-' + window.__id + ' .ca-reg').click());
  await p.waitForSelector('.confirm-dialog', { timeout: 4000 });
  const txt = await p.evaluate(() => document.querySelector('.confirm-dialog').textContent);
  ok('確認画面（uiConfirm）が出る：品名と一緒に保存するもの', /LSS 40/.test(txt) && /マスターに登録しますか/.test(txt) && /単位「40'GP」/.test(txt), txt);
  await p.click('.confirm-dialog .confirm-actions button:not(.btn-cancel)'); await p.waitForTimeout(400);
  const saved = await p.evaluate(() => window.__saved);
  ok('登録すると品名のマスターと詳細（単位）を保存', saved.some(x => x[0] === 'ensure' && x[1] === 'nm' && x[2] === 'LSS 40') && saved.some(x => x[0] === 'save' && x[2] === 'LSS 40' && x[3].defaultUnit === "40'GP"), saved);
  // やめる → 保存しない
  await p.evaluate(() => { window.__saved = []; document.querySelector('#row-' + window.__id + ' .ca-reg').click(); });
  await p.waitForSelector('.confirm-dialog'); await p.click('.confirm-dialog .btn-cancel'); await p.waitForTimeout(300);
  ok('「やめる」なら何も保存しない', (await p.evaluate(() => window.__saved.length)) === 0);
  // サブコン（別名）が入っている行：品名の登録だけをする（サブコンの登録・別名の確認は出さない）
  await p.evaluate(() => {
    window.__saved = [];
    const orig = window.nameCanon;
    window.nameCanon = (f, v) => (f === 'sv' && v === 'テスト陸送') ? 'テスト陸送株式会社' : (orig ? orig(f, v) : v);
    const e = document.getElementById('sv-' + window.__id); e.value = 'テスト陸送'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await mark(true);
  await p.evaluate(() => document.querySelector('#row-' + window.__id + ' .ca-reg').click());
  await p.waitForSelector('.confirm-dialog', { timeout: 4000 });
  const t3 = await p.evaluate(() => document.querySelector('.confirm-dialog').textContent);
  ok('サブコンのある行でも、確認画面は品名の登録だけ（サブコンを出さない）', /品名「LSS 40」/.test(t3) && !/サブコン/.test(t3), t3);
  await p.click('.confirm-dialog .confirm-actions button:not(.btn-cancel)'); await p.waitForTimeout(400);
  const saved3 = await p.evaluate(() => window.__saved);
  ok('サブコンはマスターに登録しない（品名だけ）', saved3.some(x => x[1] === 'nm') && !saved3.some(x => x[1] === 'sv'), saved3);
  await p.evaluate(() => { const e = document.getElementById('sv-' + window.__id); e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); });
  // 承認制のメンバー
  await p.evaluate(() => { window.__appr = true; }); await mark(true);
  s = await st();
  ok('承認制のメンバーは［📨 登録を申請］', !s.hidden && /登録を申請/.test(s.text) && !s.dis, s);
  await p.evaluate(() => document.querySelector('#row-' + window.__id + ' .ca-reg').click());
  await p.waitForSelector('.confirm-dialog');
  const t2 = await p.evaluate(() => document.querySelector('.confirm-dialog').textContent);
  ok('申請の確認画面', /申請しますか/.test(t2), t2);
  await p.click('.confirm-dialog .btn-cancel'); await p.waitForTimeout(200);
  // 申請中
  await p.evaluate(() => { window.__st = 'pending'; }); await mark(true);
  s = await st();
  ok('申請中は押せない［📨 申請中］', !s.hidden && /申請中/.test(s.text) && s.dis, s);
  const menu2 = await p.evaluate(async () => { const tr = document.getElementById('row-' + window.__id); tr.querySelector('.row-acts-hint').click(); await new Promise(r => setTimeout(r, 150)); const t = [...document.querySelectorAll('.ca-menu .ca-mi')].map(x => x.textContent); document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return t; });
  ok('申請中は［⋯］に出さない', !menu2.some(t => /マスター/.test(t)), menu2);
  // 登録されたら消える
  await p.evaluate(() => { window.__st = 'master'; }); await mark(false);
  ok('登録済みになると消える', (await st()).hidden);
  ok('JS エラーなし', !errs.length, errs);
  console.log(fails ? `FAIL ${fails}` : 'ALL PASS');
  await b.close(); srv.close(); process.exitCode = fails ? 1 : 0;
})();
