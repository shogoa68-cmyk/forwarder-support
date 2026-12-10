// 全体リマークを過去の案件から流用（js/quote/remark-reuse.js・2026-12）の試験。
//   node scripts/design-tests/remark-reuse-test.js   （THEME=1 で Industry、EDITOR=v2 で新しい画面、W=390 でスマホ幅）
//   チームの案件の一覧は window.cloudGetAllRows を差し替えて渡す（通信なし）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
const out = [];
process.on('unhandledRejection', e => { console.log(out.join('\n')); console.log('ERROR ' + (e && e.message)); process.exit(1); });
(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const v2 = process.env.EDITOR === 'v2';
  const W = +(process.env.W || 1400); const phone = W <= 600;
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html` + (v2 ? '?editor=v2' : '');
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));
  const ctx = await b.newContext({ viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {} });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => window.qpNewQuote()); await p.waitForTimeout(800);
  const Wt = ms => p.waitForTimeout(ms);
  const toasts = () => p.evaluate(() => [...document.querySelectorAll('#toast-container .toast, .toast')].map(t => t.textContent).join(' | '));

  // 偽のチームの案件（架空）
  await p.evaluate(() => {
    const mk = (id, upd, f) => ({ id, name: f['qf-ref'] || '', updated_at: upd, data: { fields: f } });
    window.__rows = [
      mk('a1', '2026-11-01T00:00:00Z', { 'qf-ref': '01-261101-001', 'qf-customer': '株式会社サンプル商事', 'qf-case-name': 'サンプル商事 ベトナム向け', z2Pol: 'YOKOHAMA', z2Pod: 'HO CHI MINH', 'cond-mode': '海上（FCL）', remarkTextarea: '本見積は有効期限内の船積みに限ります。\n仕向地でのフリータイムは7日間です。\n既に入っている条件です。' }),
      mk('a2', '2026-10-01T00:00:00Z', { 'qf-ref': '01-261001-002', 'qf-customer': 'サンプル商事', 'qf-case-name': 'サンプル商事 タイ向け', z2Pol: 'TOKYO', z2Pod: 'BANGKOK', 'cond-mode': '海上（LCL）', remarkTextarea: 'LCL は CFS 搬入日の確認が必要です。' }),
      mk('b1', '2026-12-01T00:00:00Z', { 'qf-ref': '02-261201-003', 'qf-customer': 'ほかの会社', 'qf-case-name': 'ほかの会社 米国向け', z2Pod: 'LOS ANGELES', 'cond-mode': '航空（AIR）', remarkTextarea: 'AMS 申告が必要です。' }),
      mk('c1', '2026-12-02T00:00:00Z', { 'qf-ref': '03-261202-004', 'qf-customer': 'サンプル商事', 'qf-case-name': 'リマークなし', remarkTextarea: '' }),
    ];
    window.cloudGetAllRows = () => window.__rows.slice();
    const set = (id, v) => { const el = document.getElementById(id); if (el) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } };
    set('qf-customer', 'サンプル商事');
    const ta = document.getElementById('remarkTextarea'); ta.value = '既に入っている条件です。'; ta.dispatchEvent(new Event('input', { bubbles: true }));
  });

  ok('入口のボタン「📋 過去の案件から流用」が道具の行にある', await p.evaluate(() => !!document.querySelector('#rsTools #rruBtn')));
  await p.evaluate(() => document.getElementById('rruBtn').click()); await Wt(400);
  ok('ボタンで流用の画面が開く', await p.evaluate(() => !document.getElementById('rruModal').hidden));
  let items = await p.$$eval('#rruModal .rru-item', els => els.map(e => e.dataset.id));
  ok('既定は「同じお客様だけ」（株式会社の有無を無視して一致）・リマークのない案件は出さない', items.join(',') === 'a1,a2', items);
  ok('同じお客様の札が付く', await p.evaluate(() => document.querySelectorAll('#rruModal .rru-tag').length === 2));
  ok('一覧に案件名と番号を出す', await p.evaluate(() => /サンプル商事 ベトナム向け/.test(document.getElementById('rruBody').textContent) && /01-261101-001/.test(document.getElementById('rruBody').textContent)));
  await p.evaluate(() => { const c = document.getElementById('rruSame'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); }); await Wt(150);
  items = await p.$$eval('#rruModal .rru-item', els => els.map(e => e.dataset.id));
  ok('「同じお客様だけ」を外すと、ほかのお客様の案件も出る（同じお客様が先）', items.join(',') === 'a1,a2,b1', items);
  await p.evaluate(() => { const q = document.getElementById('rruQ'); q.value = 'AMS'; q.dispatchEvent(new Event('input', { bubbles: true })); }); await Wt(300);
  items = await p.$$eval('#rruModal .rru-item', els => els.map(e => e.dataset.id));
  ok('リマークの言葉で探せる', items.join(',') === 'b1', items);
  await p.evaluate(() => { const q = document.getElementById('rruQ'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); }); await Wt(300);

  // 案件を選ぶ
  await p.evaluate(() => document.querySelector('#rruModal .rru-item[data-id="a1"]').click()); await Wt(200);
  const lines = await p.$$eval('#rruModal .rru-lines li', els => els.map(e => ({ t: e.querySelector('span').textContent, on: e.querySelector('input').checked, dup: !!e.querySelector('.rru-dup') })));
  ok('選んだ案件のリマークが 1 行ずつ出る', lines.length === 3, lines);
  ok('リマーク欄にすでにある行は「入力済み」でチェックなし・ほかはチェック済み', lines[2].dup && !lines[2].on && lines[0].on && lines[1].on, lines);
  if (phone) ok('スマホは選ぶと一覧から詳細へ切り替わる', await p.evaluate(() => document.querySelector('#rruModal .rru-box').classList.contains('is-detail') && getComputedStyle(document.querySelector('.rru-left')).display === 'none'));
  ok('下のボタンに選んだ行数', await p.evaluate(() => /選んだ 2 行/.test(document.querySelector('[data-rru="add"]').textContent)));
  // 2 行目を外して足す
  await p.evaluate(() => { const c = document.querySelectorAll('#rruModal [data-rru-line]')[1]; c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); }); await Wt(100);
  await p.evaluate(() => document.querySelector('[data-rru="add"]').click()); await Wt(300);
  let val = await p.evaluate(() => document.getElementById('remarkTextarea').value);
  ok('選んだ行だけをリマーク欄の最後に足す', val === '既に入っている条件です。\n本見積は有効期限内の船積みに限ります。', val);
  ok('足すと画面が閉じて知らせる', await p.evaluate(() => document.getElementById('rruModal').hidden) && /1 行を足しました/.test(await toasts()));

  // 同じ行は重ねない
  await p.evaluate(() => window.remarkReuseOpen()); await Wt(300);
  await p.evaluate(() => document.querySelector('#rruModal .rru-item[data-id="a1"]').click()); await Wt(150);
  await p.evaluate(() => document.querySelector('[data-rru="all"]').click()); await Wt(100);
  await p.evaluate(() => document.querySelector('[data-rru="add"]').click()); await Wt(300);
  val = await p.evaluate(() => document.getElementById('remarkTextarea').value);
  ok('すべて選んでも、すでにある行は重ねない', val.split('\n').length === 3 && /フリータイム/.test(val), val);

  // 全文で置き換える（確認でやめる → そのまま／置き換える → 置き換わる）
  await p.evaluate(() => window.remarkReuseOpen()); await Wt(300);
  await p.evaluate(() => document.querySelector('#rruModal .rru-item[data-id="a2"]').click()); await Wt(150);
  await p.evaluate(() => { window.__uiC = window.uiConfirm; window.uiConfirm = async o => { window.__ucT = o.title; return false; }; document.querySelector('[data-rru="replace"]').click(); }); await Wt(200);
  ok('置き換えは確認を出し、やめるとそのまま', await p.evaluate(() => /置き換え/.test(window.__ucT || '') && document.getElementById('remarkTextarea').value.split('\n').length === 3 && !document.getElementById('rruModal').hidden));
  await p.evaluate(() => { window.uiConfirm = async () => true; document.querySelector('[data-rru="replace"]').click(); }); await Wt(300);
  val = await p.evaluate(() => document.getElementById('remarkTextarea').value);
  ok('置き換えると、その案件のリマーク全文になる', val === 'LCL は CFS 搬入日の確認が必要です。', val);
  await p.evaluate(() => { window.uiConfirm = window.__uiC; });

  // Esc で閉じる
  await p.evaluate(() => window.remarkReuseOpen()); await Wt(300);
  await p.keyboard.press('Escape'); await Wt(150);
  ok('Esc で閉じる', await p.evaluate(() => document.getElementById('rruModal').hidden));

  // 閲覧中は開かない
  await p.evaluate(() => { window.__qv = window.quoteIsViewMode; window.quoteIsViewMode = () => true; window.remarkReuseOpen(); }); await Wt(200);
  ok('閲覧中は開かず案内する', await p.evaluate(() => document.getElementById('rruModal').hidden) && /閲覧中/.test(await toasts()));
  await p.evaluate(() => { window.quoteIsViewMode = window.__qv; });

  // いま開いている案件は出さない
  await p.evaluate(() => { window.__cl = window.cloudLoadedId; window.cloudLoadedId = () => 'a1'; window.remarkReuseOpen(); }); await Wt(300);
  items = await p.$$eval('#rruModal .rru-item', els => els.map(e => e.dataset.id));
  ok('いま開いている案件は一覧に出さない', !items.includes('a1') && items.includes('a2'), items);
  await p.evaluate(() => { window.cloudLoadedId = window.__cl; window.remarkReuseClose(); });

  ok('ページのエラーなし', !errs.length, errs);
  console.log(out.join('\n'));
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - fail}/${out.length} PASS`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
