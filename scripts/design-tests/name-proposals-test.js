// 名寄せの AI の案（docs/sql/name-proposals.sql・js/drift-check.js・scripts/name-proposals.js）
//   ・送る前の確認（check）
//   ・表記ゆれチェックのカードに「AI からの案」が出る／採用で別名になり案が「採用」に／却下で消える／失敗したら案を残す
//   ・表が無い（SQL 未実行）・メンバーのときは出さない
// 使い方: node scripts/design-tests/name-proposals-test.js   （THEME=1 で Industry）
const { chromium } = require('playwright-core');
const http = require('http'), fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ok  ' + n); } else { fail++; console.log('  NG  ' + n + (d ? '  → ' + d : '')); } };
(async () => {
  // --- 送る前の確認（Node） ---
  const { check } = require(path.resolve(__dirname, '..', 'name-proposals.js'));
  ok('正しい案は通る', check([{ field: 'customer', canonical: '日本郵船', aliases: ['NYK'], reason: '英語の略称', confidence: 'high' }]).length === 0);
  ok('種別が違うと止める', check([{ field: 'un', canonical: 'CBM', aliases: ['M3'] }]).length === 1);
  ok('まとめる先と同じ表記だけなら止める', check([{ field: 'sv', canonical: 'ONE', aliases: [' one '] }]).length === 1);
  ok('メールアドレス・URL は止める', check([{ field: 'sv', canonical: 'A', aliases: ['B'], reason: 'https://x' }]).length === 1);
  ok('自信の値が違うと止める', check([{ field: 'sv', canonical: 'A', aliases: ['B'], confidence: 'sure' }]).length === 1);
  ok('配列でないと止める', check({}).length === 1);

  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'ja-JP' });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);

  const setup = () => p.evaluate(() => {
    window.cloudGetAllRows = () => [];
    window.cloudCurrentUser = () => ({ email: 'admin@x' });
    window._myRole = 'admin';
    window.statsAliasNeedsApproval = () => false;
    window.statsMastersReady = () => true;
    window.statsDriftInput = () => ({ customer: [], sv: [], port: [], nm: [], un: [] });
    window.arGetExclusions = () => [];
    window.statsGetMasters = () => [];
    window.__groups = []; window.__calls = []; window.__decided = []; window.__failAlias = false; window.__noTable = false;
    window.synGetGroups = f => window.__groups.filter(g => !f || g.field === f);
    window.synGetNormalizeMap = f => { const m = {}; window.__groups.filter(g => !f || g.field === f).forEach(g => (g.aliases || []).forEach(a => { m[a] = g.canonical; })); return m; };
    window.synAddAlias = async (field, alias, canonical) => {
      window.__calls.push([field, alias, canonical]);
      if (window.__failAlias) return;
      let g = window.__groups.find(x => x.field === field && x.canonical === canonical);
      if (!g) window.__groups.push(g = { field, canonical, aliases: [] });
      g.aliases.push(alias);
    };
    window.synRemoveAlias = async () => {};
    window.__props = [
      { id: 1, field: 'customer', canonical: '日本郵船', aliases: ['NYK', 'NYK LINE'], reason: '英語の略称・英語名', confidence: 'high', status: 'pending' },
      { id: 2, field: 'sv', canonical: 'ONE', aliases: ['OCEAN NETWORK EXPRESS'], reason: '正式名', confidence: 'medium', status: 'pending' },
      { id: 3, field: 'port', canonical: 'HO CHI MINH', aliases: ['HCM'], reason: '略称', confidence: 'low', status: 'pending' },
      { id: 4, field: 'port', canonical: 'PORT EVERGLADES', aliases: ['EVERGLADES', 'EVERGLADES, USA'], reason: 'PORT・国名の有無', confidence: 'high', status: 'pending' },
    ];
    window.__driftStore = [];
    window.cloudGetClient = () => ({
      from: t => {
        const o = {};
        if (t === 'name_merge_proposals') {
          o.select = () => o; o.eq = () => o; o.order = () => o;
          o.limit = () => Promise.resolve(window.__noTable ? { data: null, error: { message: 'relation "name_merge_proposals" does not exist' } } : { data: window.__props.filter(x => x.status === 'pending'), error: null });
          return o;
        }
        o.select = () => o; o.order = () => o; o.limit = () => Promise.resolve({ data: window.__driftStore.slice(), error: null });
        o.insert = rows => Promise.resolve((window.__driftStore.push(...rows), { error: null }));
        return o;
      },
      rpc: async (fn, a) => {
        if (fn !== 'name_merge_decide') return { data: null, error: { message: 'unknown' } };
        window.__decided.push([a.p_id, a.p_status]);
        const x = window.__props.find(y => y.id === a.p_id && y.status === 'pending');
        if (!x || window._myRole !== 'admin') return { data: false, error: null };
        x.status = a.p_status; return { data: true, error: null };
      },
    });
    let d = document.getElementById('driftCard');
    if (!d) { d = document.createElement('div'); d.id = 'driftCard'; d.className = 'drift-card'; document.body.prepend(d); }
  });
  await setup();
  await p.evaluate(() => window.driftDebug.run({ apply: false }));
  await p.evaluate(() => window.driftRenderCard());
  const card = await p.evaluate(() => document.getElementById('driftCard').textContent);
  ok('カードに「AI からの名寄せの案」が出る（4 件）', /AI からの名寄せの案/.test(card) && (await p.locator('#driftCard .drift-ai-item').count()) === 4, card.slice(0, 300));
  ok('理由と自信の札が出る', /英語の略称・英語名/.test(card) && /自信：高/.test(card) && /自信：低/.test(card));
  ok('「人が採用するまで何も変わりません」の説明がある', /人が採用するまで何も変わりません/.test(card));
  ok('件数のバッジに AI の案も数える', await p.evaluate(() => window.driftDebug.counts().ai === 4));
  if (process.env.SHOT) await p.locator('#driftCard').screenshot({ path: process.env.SHOT });

  // 採用
  await p.locator('#driftCard .drift-ai-item[data-ai-id="1"] .drift-ai-accept').click(); await p.waitForTimeout(500);
  const c1 = await p.evaluate(() => ({ calls: window.__calls, dec: window.__decided, st: window.__props[0].status, n: document.querySelectorAll('#driftCard .drift-ai-item').length, log: window.__driftStore.filter(e => e.kind === 'alias').length }));
  ok('採用すると、別名を 1 件ずつ登録する（NYK・NYK LINE → 日本郵船）', c1.calls.length === 2 && c1.calls.every(c => c[0] === 'customer' && c[2] === '日本郵船'), JSON.stringify(c1.calls));
  ok('採用すると、案が「採用」になりカードから消える', c1.st === 'accepted' && c1.n === 3, JSON.stringify(c1));
  ok('採用した別名は表記ゆれチェックの記録（元に戻せる一覧）に残る', c1.log === 2, JSON.stringify(c1));

  // 却下
  await p.locator('#driftCard .drift-ai-item[data-ai-id="2"] .drift-btn', { hasText: '却下' }).click(); await p.waitForTimeout(400);
  const c2 = await p.evaluate(() => ({ calls: window.__calls.length, st: window.__props[1].status, n: document.querySelectorAll('#driftCard .drift-ai-item').length }));
  ok('却下すると、別名は登録せず、案が「却下」になって消える', c2.calls === 2 && c2.st === 'rejected' && c2.n === 2, JSON.stringify(c2));

  // 登録に失敗したら案を残す
  await p.evaluate(() => { window.__failAlias = true; });
  await p.locator('#driftCard .drift-ai-item[data-ai-id="3"] .drift-ai-accept').click(); await p.waitForTimeout(500);
  const c3 = await p.evaluate(() => ({ st: window.__props[2].status, n: document.querySelectorAll('#driftCard .drift-ai-item').length }));
  ok('別名を登録できなかったときは、案を「採用」にせず残す', c3.st === 'pending' && c3.n === 2, JSON.stringify(c3));

  // まとめる先（軸）を選び直して採用する
  await p.evaluate(() => { window.__failAlias = false; window.__calls = []; });
  const opts = await p.evaluate(() => [...document.querySelectorAll('#driftCard .drift-ai-item[data-ai-id="4"] .drift-ai-canon option')].map(o => [o.value, o.selected]));
  ok('まとめる先の選択欄に案の名前が全部出て、AI の案が選ばれている', opts.length === 3 && opts[0][0] === 'PORT EVERGLADES' && opts[0][1], JSON.stringify(opts));
  const lbl = () => p.evaluate(() => document.querySelector('#driftCard .drift-ai-item[data-ai-id="4"] .drift-ai-accept').textContent);
  ok('採用ボタンは、まとめる先の名前入り（「PORT EVERGLADES」にまとめる）', (await lbl()) === '「PORT EVERGLADES」にまとめる', await lbl());
  await p.selectOption('#driftCard .drift-ai-item[data-ai-id="4"] .drift-ai-canon', 'EVERGLADES');
  ok('まとめる先を選び直すと、ボタンの文字も変わる（「EVERGLADES」にまとめる）', (await lbl()) === '「EVERGLADES」にまとめる', await lbl());
  await p.evaluate(() => window.driftRenderCard());   // 描き直しても選択を保つ
  ok('描き直しても選んだまとめる先が残る', await p.evaluate(() => document.querySelector('#driftCard .drift-ai-item[data-ai-id="4"] .drift-ai-canon').value === 'EVERGLADES'));
  await p.locator('#driftCard .drift-ai-item[data-ai-id="4"] .drift-ai-accept').click(); await p.waitForTimeout(500);
  const c4 = await p.evaluate(() => ({ calls: window.__calls, st: window.__props[3].status }));
  ok('選んだ名前（EVERGLADES）を軸に、ほかの 2 つを別名にする', c4.calls.length === 2 && c4.calls.every(c => c[2] === 'EVERGLADES') && c4.calls.some(c => c[1] === 'PORT EVERGLADES') && c4.calls.some(c => c[1] === 'EVERGLADES, USA') && c4.st === 'accepted', JSON.stringify(c4));

  // 表が無い（SQL 未実行）
  await setup();
  await p.evaluate(() => { window.__noTable = true; });
  await p.evaluate(() => window.driftDebug.loadAi()); await p.evaluate(() => window.driftRenderCard());
  ok('SQL 未実行のときは AI の案の欄を出さない（カードは動く）', await p.evaluate(() => window.driftDebug.ai() === false && !/AI からの名寄せの案/.test(document.getElementById('driftCard').textContent) && /表記ゆれチェック/.test(document.getElementById('driftCard').textContent)));

  // メンバーには出さない
  await p.evaluate(() => { window.__noTable = false; window._myRole = 'member'; });
  await p.evaluate(() => window.driftDebug.loadAi()); await p.evaluate(() => window.driftRenderCard());
  ok('メンバーには出さない（カードごと出ない）', await p.evaluate(() => document.getElementById('driftCard').innerHTML === ''));

  ok('画面のエラーなし', errs.length === 0, errs.join(' / '));
  console.log(`\nPASS ${pass} / FAIL ${fail}`);
  await b.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
