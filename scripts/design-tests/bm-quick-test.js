// ⭐ よく使うリンク（ヘッダーのクイックアクセス・js/bm-quick.js）の試験。
// 偽の Supabase（メモリ上の表）を使う。実サーバーには接続しない。
//   node scripts/design-tests/bm-quick-test.js      （THEME=1 で Industry・W=390 でスマホ幅・SHOT=フォルダ で画面を保存）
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
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const out = [];
  const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));
  const W = Number(process.env.W) || 1400;
  const ME = 's@example.com';
  const seed = {
    bookmarks: [
      { id: 'b1', label: '輸出サーチャージ', url: 'https://one.example/sc', carrier: 'ONE', carrier_type: 'FCL', function: '輸出サーチャージ' },
      { id: 'b2', label: '輸出スケジュール', url: 'https://ntl.example/sch', carrier: 'NAIGAI TRANS LINES', carrier_type: 'LCL', function: 'スケジュール' },
      { id: 'b3', label: 'PORT TO PORT', url: 'https://one.example/p2p', carrier: 'ONE', carrier_type: 'FCL', function: 'スケジュール' },
      { id: 'b4', label: '追跡', url: 'https://msc.example/t', carrier: 'MSC', carrier_type: 'FCL', function: 'コンテナ追跡' },
      { id: 'b5', label: '運賃表', file_path: 'x/rate.pdf', file_name: 'rate.pdf', carrier: 'ECU Worldwide', carrier_type: 'LCL', function: 'レート' },
      { id: 'b6', label: '使われていないリンク', url: 'https://zzz.example', carrier: 'ZZZ', carrier_type: 'FCL', function: 'その他' },
      { id: 'b7', label: 'URL なし', url: 'javascript:alert(1)', carrier: 'BAD', function: 'その他' },
    ],
    bookmark_clicks: [],
  };
  // b1: 自分 5（チーム 9）、b2: 自分 0（チーム 7）、b3: 自分 2（チーム 3）、b4: チーム 1
  const counts = [{ bookmark_id: 'b1', total: 9, mine: 5 }, { bookmark_id: 'b2', total: 7, mine: 0 }, { bookmark_id: 'b3', total: 3, mine: 2 }, { bookmark_id: 'b4', total: 1, mine: 0 }];

  async function open(loggedIn) {
    const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
    if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
    await ctx.addInitScript(({ seed, counts, loggedIn, ME }) => {
      if (!loggedIn) return;
      const db = JSON.parse(JSON.stringify(seed));
      window.__db = db;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null, one: false };
        const api = {
          select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, or() { return api; },
          is() { return api; }, ilike() { return api; }, gte() { return api; }, lte() { return api; }, range() { return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; }, in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          match() { return api; }, upsert(o) { st.op = 'insert'; st.payload = o; return api; }, insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update() { st.op = 'update'; return api; }, delete() { st.op = 'delete'; return api; },
          single() { st.one = true; return api; }, maybeSingle() { st.one = true; return api; },
          then(res, rej) {
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert') [].concat(st.payload).forEach(o => rows.push(o));
            else if (st.op === 'select') { data = rows.filter(r => st.filters.every(f => f(r))); if (st.one) data = data[0] || null; }
            return Promise.resolve({ data, error: null }).then(res, rej);
          },
        };
        return api;
      };
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, presenceState() { return {}; }, unsubscribe() { return Promise.resolve(); }, send() { return Promise.resolve(); } };
      const user = { email: ME, user_metadata: { full_name: 'S' } };
      const client = {
        from: qb, rpc: name => Promise.resolve({ data: name === 'get_my_role' ? 'member' : name === 'bookmark_click_counts' ? counts : null, error: null }), channel: () => ch, removeChannel() {}, storage: { from: () => ({ createSignedUrl: () => Promise.resolve({ data: { signedUrl: 'https://signed.example/x' }, error: null }) }) },
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signOut: () => Promise.resolve({}), signInWithOAuth: () => Promise.resolve({}) },
      };
      window.supabase = { createClient: () => client };
    }, { seed, counts, loggedIn, ME });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('dialog', d => d.dismiss());
    p.setDefaultTimeout(10000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1500);
    return { ctx, p, errs };
  }
  const shot = async (p, name) => { if (process.env.SHOT) { fs.mkdirSync(process.env.SHOT, { recursive: true }); await p.screenshot({ path: path.join(process.env.SHOT, name + '.png') }); } };
  const secs = p => p.evaluate(() => [...document.querySelectorAll('#bmqList .bmq-sec')].map(s => ({ t: s.querySelector('h4').textContent, ids: [...s.querySelectorAll('.bmq-a')].map(a => a.dataset.bmClick) })));

  // 1) ログインしていないときはボタンを出さない
  {
    const { ctx, p, errs } = await open(false);
    await p.waitForTimeout(3500);
    ok('未ログインはボタンを出さない', await p.evaluate(() => { const b = document.getElementById('hdrBmQuickBtn'); return !b || b.hidden; }));
    ok('未ログインのエラーなし', !errs.length, errs);
    await ctx.close();
  }

  // 2) ログイン中
  {
    const { ctx, p, errs } = await open(true);
    await p.waitForFunction(() => { const b = document.getElementById('hdrBmQuickBtn'); return b && !b.hidden; }, null, { timeout: 8000 }).catch(() => {});
    ok('ログイン中はヘッダーに［⭐ よく使う］', await p.evaluate(() => { const b = document.getElementById('hdrBmQuickBtn'); return !!b && !b.hidden && b.closest('.header') !== null; }));
    const r = await p.evaluate(() => { const b = document.getElementById('hdrBmQuickBtn').getBoundingClientRect(); return { w: b.width, h: b.height, top: b.top }; });
    ok('ボタンが見える大きさ', r.w > 20 && r.h >= 28, r);
    await p.click('#hdrBmQuickBtn'); await p.waitForTimeout(500);
    ok('押すと小窓が開く', await p.evaluate(() => { const x = document.getElementById('bmqPop'); return x && !x.hidden; }));
    let S = await secs(p);
    ok('自分がよく使う＝自分の回数順（b1, b3）', JSON.stringify((S.find(s => /自分/.test(s.t)) || {}).ids) === '["b1","b3"]', S);
    ok('チームでよく使う＝残りをチームの回数順（b2, b4）', JSON.stringify((S.find(s => /チーム/.test(s.t)) || {}).ids) === '["b2","b4"]', S);
    ok('回数 0 のリンクは出さない', !S.some(s => s.ids.includes('b6')), S);
    ok('http/https 以外のリンクは出さない', !(await p.evaluate(() => !!document.querySelector('[data-bm-click="b7"]'))));
    ok('リンクは別のタブで開く', await p.evaluate(() => { const a = document.querySelector('#bmqList [data-bm-click="b1"]'); return a.target === '_blank' && /noopener/.test(a.rel) && a.href === 'https://one.example/sc'; }));
    if (W > 600) ok('PC は探す欄に焦点', await p.evaluate(() => document.activeElement && document.activeElement.id === 'bmqSearch'));
    await shot(p, 'bmq-open');

    // ピン留め
    await p.click('#bmqList [data-bmq-pin="b2"]'); await p.waitForTimeout(200);
    S = await secs(p);
    ok('☆ でピン留め→いちばん上「📌 ピン留め」', /ピン留め/.test(S[0].t) && JSON.stringify(S[0].ids) === '["b2"]', S);
    ok('ピンは他の欄に重ねて出さない', S.slice(1).every(s => !s.ids.includes('b2')), S);
    ok('ピン留めはこの端末に保存', await p.evaluate(() => localStorage.getItem('fwd.bmQuickPins_v1') === '["b2"]'));
    await p.click('#bmqList [data-bmq-pin="b2"]'); await p.waitForTimeout(200);
    ok('★ をもう一度押すと外れる', await p.evaluate(() => localStorage.getItem('fwd.bmQuickPins_v1') === '[]'));

    // 種類で絞る
    await p.click('#bmqChips [data-bmq-fn="スケジュール"]'); await p.waitForTimeout(200);
    S = await secs(p);
    ok('種類のチップで絞る（スケジュール＝b3, b2）', JSON.stringify(S.flatMap(s => s.ids).sort()) === '["b2","b3"]', S);
    await p.click('#bmqChips [data-bmq-fn=""]'); await p.waitForTimeout(200);

    // 探す
    await p.fill('#bmqSearch', 'ecu'); await p.waitForTimeout(200);
    S = await secs(p);
    ok('探す：回数 0 でも見つかる（ECU の運賃表＝ファイル）', S.length === 1 && JSON.stringify(S[0].ids) === '["b5"]', S);
    ok('ファイルは📎の印', await p.evaluate(() => !!document.querySelector('[data-bm-click="b5"] .bmq-file')));
    await p.fill('#bmqSearch', 'one'); await p.waitForTimeout(200);
    ok('探す：回数の多い順（b1, b3）', JSON.stringify((await secs(p))[0].ids) === '["b1","b3"]');
    await p.fill('#bmqSearch', 'ありえない名前'); await p.waitForTimeout(200);
    ok('見つからないときの案内', await p.evaluate(() => /見つかりませんでした/.test(document.getElementById('bmqList').textContent)));
    await p.fill('#bmqSearch', ''); await p.waitForTimeout(200);

    // クリックを記録する（既存の bookmark_clicks）・小窓は閉じる
    await p.evaluate(() => { window.open = () => null; document.querySelector('#bmqList [data-bm-click="b4"]').addEventListener('click', e => e.preventDefault()); });
    await p.click('#bmqList [data-bm-click="b4"]'); await p.waitForTimeout(500);
    ok('開いたクリックを記録する', await p.evaluate(() => (window.__db.bookmark_clicks || []).some(c => c.bookmark_id === 'b4')), await p.evaluate(() => window.__db.bookmark_clicks));
    ok('リンクを開いたら小窓を閉じる', await p.evaluate(() => document.getElementById('bmqPop').hidden));

    // Alt+B・Esc
    await p.keyboard.press('Alt+KeyB'); await p.waitForTimeout(400);
    ok('Alt+B で開く', await p.evaluate(() => !document.getElementById('bmqPop').hidden));
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ok('Esc で閉じる', await p.evaluate(() => document.getElementById('bmqPop').hidden));
    await p.keyboard.press('Alt+KeyB'); await p.waitForTimeout(400);
    await p.mouse.click(10, 300);   // スマホは下半分がシートなので、上のほうを押す await p.waitForTimeout(200);
    ok('外側を押すと閉じる', await p.evaluate(() => document.getElementById('bmqPop').hidden));

    // 画面の大きさ
    await p.click('#hdrBmQuickBtn'); await p.waitForTimeout(400);
    const box = await p.evaluate(() => { const r = document.getElementById('bmqPop').getBoundingClientRect(); return { l: r.left, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight }; });
    ok('小窓が画面からはみ出さない', box.l >= 0 && box.r <= box.w + 1, box);
    if (W <= 600) ok('スマホは下から出るシート', Math.abs(box.b - box.h) <= 2 && box.l <= 1, box);
    await shot(p, 'bmq-open2');
    // 「リンク集をすべて見る」
    await p.click('[data-bmq-a="all"]'); await p.waitForTimeout(800);
    ok('「リンク集をすべて見る」でリンク集を開く', await p.evaluate(() => { const t = document.getElementById('tab-bookmark'); return t && t.classList.contains('active'); }));
    ok('ページのエラーなし', !errs.length, errs);
    await ctx.close();
  }

  // 3) 見積の入力画面：今の案件の船会社のリンクを「🚢 この案件」に先に出す
  {
    const { ctx, p, errs } = await open(true);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(800);
    await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(1000);
    await p.evaluate(() => { window.getCarrierLinkData = () => [{ name: 'MSC', links: [{ bmId: 'b4', label: '追跡', url: 'https://msc.example/t', fn: 'コンテナ追跡', carrier: 'MSC' }] }]; });
    await p.waitForFunction(() => { const b = document.getElementById('hdrBmQuickBtn'); return b && !b.hidden; }, null, { timeout: 8000 }).catch(() => {});
    await p.click('#hdrBmQuickBtn'); await p.waitForTimeout(500);
    const S = await secs(p);
    ok('見積の入力画面は「🚢 この案件」が先頭', S.length && /この案件/.test(S[0].t) && JSON.stringify(S[0].ids) === '["b4"]', S);
    ok('この案件のリンクは下の欄に重ねない', S.slice(1).every(s => !s.ids.includes('b4')), S);
    await shot(p, 'bmq-case');
    ok('見積画面のエラーなし', !errs.length, errs);
    await ctx.close();
  }

  await b.close(); srv.close();
  console.log(out.join('\n'));
  const fail = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - fail}/${out.length} PASS`);
  process.exit(fail ? 1 : 0);
})();
