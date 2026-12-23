// 📈 傾向（js/stats-trend.js・実績を見る「📈 傾向」）：期間（今月〜全期間・日付を選ぶ）・見積日で数える（無ければ作った日）・
//   数える［見積ぜんぶ｜受注だけ｜両方］・輸出と輸入・輸送モード・相手の国／港（輸入は積み地）・品物（似た名前をまとめる）・
//   行を押して絞り込み・前の期間と比べる・月ごとの件数・数字を押すと案件の一覧。
//   node scripts/design-tests/trend-test.js   （W=390 でスマホ幅・SHOT=<png> で画面を撮る）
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
  let fails = 0;
  const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
  const W = parseInt(process.env.W || '1400', 10);

  const ctx = await b.newContext({ viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {}
    // 今月の 1 日から m か月前の d 日
    const ago = (m, d) => { const t = new Date(); const x = new Date(t.getFullYear(), t.getMonth() - m, d || 10); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
    let n = 0;
    const q = (o) => { n++; const f = Object.assign({ 'qf-status': o.status || '提示済み', 'cond-direction': o.dir || '', 'cond-mode': o.mode || '', 'cond-cargo': o.cargo || '' }, o.qdate ? { 'qf-date': o.qdate } : {}, o.pod ? { z2Pod: o.pod } : {}, o.pol ? { z2Pol: o.pol } : {});
      return { id: 'T' + n, name: '見積' + n, status: o.status || '提示済み', customer: 'X社', created_by: 'me@x.com', owner_email: 'me@x.com', pod: o.pod || '', pol: o.pol || '',
        created_at: (o.created || o.qdate || ago(0, 2)) + 'T01:00:00Z', updated_at: new Date().toISOString(), data: { fields: f, rows: [] } }; };
    const rows = [
      // 今月：輸出 3（中国 2・ベトナム 1）・輸入 1（積み地 シャンハイ＝中国）
      q({ qdate: ago(0, 1), dir: 'export', mode: '海上（FCL）', pod: 'SHANGHAI', cargo: 'ワイン', status: '受注' }),
      q({ qdate: ago(0, 1), dir: 'export', mode: '海上（FCL）', pod: 'QINGDAO', cargo: '日本酒（常温）' }),
      q({ qdate: ago(0, 1), dir: 'export', mode: '海上（LCL）', pod: 'HAIPHONG', cargo: '家具' }),
      q({ qdate: ago(0, 1), dir: 'import', mode: '航空（AIR）', pol: 'SHANGHAI', pod: 'YOKOHAMA', cargo: '機械部品' }),
      // 見積日が無い → 作った日（2 か月前）で数える
      q({ created: ago(2, 5), dir: 'export', mode: '海上（FCL）', pod: 'GENOA', cargo: 'ミネラルウォーター', status: '受注' }),
      // 見積日（4 か月前）が作った日（今月）より優先
      q({ qdate: ago(4, 3), created: ago(0, 1), dir: 'export', mode: '海上（FCL）', pod: 'JEBEL ALI', cargo: '自動車（新品）', status: '失注' }),
      // 8 か月前（半年の外・前の期間＝半年前の中）
      q({ qdate: ago(8, 3), dir: 'export', mode: '海上（FCL）', pod: 'SHANGHAI', cargo: 'ビール' }),
      // 輸出入が未入力・港が未入力
      q({ qdate: ago(1, 3), mode: '国内手配のみ', status: '下書き中' }),
    ];
    const db = {
      quote_presets: rows,
      allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }],
      user_profiles: [{ email: 'me@x.com', display_name: '自分' }],
      quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [], ops_jobs: [],
    };
      window.__db = db; window.__writes = [];
      const isLocked = r => r.locked_by && r.locked_by !== 'me@x.com' && (Date.now() - new Date(r.locked_at).getTime()) < 90000;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null };
        const api = {
          select() { return api; }, like() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; },
          gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; },
          in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          upsert(o) { st.op = 'insert'; st.payload = o; return api; }, insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; }, delete() { st.op = 'delete'; return api; },
          single() { st.single = true; return api; }, maybeSingle() { st.single = true; return api; },
          then(res, rej) {
            if (t === 'cp_watch_targets' && !db[t]) return Promise.resolve({ data: null, error: { code: 'PGRST205', message: 'Could not find the table cp_watch_targets' } }).then(res, rej);
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert') {
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, JSON.parse(JSON.stringify(o))));
              made.forEach(r => rows.push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (st.op === 'delete') { db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)) && !(t === 'quote_presets' && isLocked(r)));   // 編集ロック中は RLS で 0 行
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              data = t === 'ops_jobs' ? hit.map(r => JSON.parse(JSON.stringify(r))) : hit.map(r => ({ id: r.id }));
              window.__writes.push({ t, op: 'update', n: hit.length });
            } else {
              data = rows.filter(r => st.filters.every(f => f(r))).map(r => JSON.parse(JSON.stringify(r)));
              if (st.single) data = data[0] || null;
            }
            return Promise.resolve({ data, error: null }).then(res, rej);
          },
        };
        return api;
      };
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, unsubscribe() {}, send() { return Promise.resolve(); }, presenceState() { return {}; } };
      const user = { email: 'me@x.com', user_metadata: { full_name: '自分' } };
      const client = {
        from: qb, rpc: name => Promise.resolve({ data: name === 'get_my_role' ? 'admin' : (name === 'quote_acquire_lock' ? 'OK' : null), error: null }), channel: () => ch, removeChannel() {},
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signInWithOAuth() { return Promise.resolve({}); }, signOut() { return Promise.resolve({}); } },
        storage: { from: () => ({ upload: async () => ({ error: null }), remove: async () => ({ error: null }), createSignedUrls: async () => ({ data: [], error: null }) }) },
      };
      window.supabase = { createClient: () => client };
    });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1500);
  await p.evaluate(() => { const btn = document.querySelector('.cat-btn[aria-controls="tab-stats"]'); window.switchCategory('stats', btn); }); await p.waitForTimeout(800);
  await p.evaluate(W => { if (W <= 600 && window.smOpenPane) window.smOpenPane('trend'); else window.statsSetPane('trend'); }, W); await p.waitForTimeout(400);

  const txt = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ') : null; }, sel);
  const kv = () => p.evaluate(() => [...document.querySelectorAll('#statsPane-trend .trd-kv')].map(e => e.innerText.replace(/\s+/g, '')));
  const card = i => p.evaluate(i => { const e = document.querySelectorAll('#statsPane-trend .trd-card')[i]; return e ? e.innerText.replace(/\s+/g, ' ') : ''; }, i);
  const rowsOf = i => p.evaluate(i => [...document.querySelectorAll('#statsPane-trend .trd-card')[i].querySelectorAll('tbody tr')].map(tr => [...tr.cells].map(c => (c.querySelector('.trd-pick,.trd-n') || c).innerText.split('\n')[0].trim())), i);

  ok('サブタブ「📈 傾向」があり、選ぶと中身が出る', await p.evaluate(() => !!document.getElementById('statsTabBtn-trend') && document.getElementById('statsTabBtn-trend').classList.contains('is-active') && !!document.querySelector('#statsPane-trend .trd-tool')));
  const k1 = await kv();
  ok('半年（既定）：見積 7 件・受注 2 件（8 か月前は入らない／見積日の無いものは作った日）', k1[0] === '7件' && k1[1] === '2件', k1);
  const dir = await rowsOf(0);
  ok('輸出と輸入：輸出 5・輸入 1・未入力 1', JSON.stringify(dir.map(r => [r[0], r[1]])) === JSON.stringify([['輸出', '5'], ['輸入', '1'], ['未入力', '1']]), dir);
  const place = await rowsOf(2);
  ok('相手の国：中国 3（輸入は積み地 SHANGHAI で中国）が一番上', place[0][0] === '中国' && place[0][1] === '3', place);
  const cargo = await rowsOf(3);
  ok('品物：ワイン・日本酒を「お酒・飲料」にまとめる', cargo.some(r => r[0] === 'お酒・飲料' && r[1] === '2'), cargo);
  ok('上の「期間」（ほかのタブ用）は隠す', await p.evaluate(() => getComputedStyle(document.getElementById('statsPeriod')).display === 'none'));
  ok('両方を並べる：受注・受注率の列がある', await p.evaluate(() => /受注率/.test(document.querySelector('#statsPane-trend .trd-card thead').innerText)));

  // 今月
  await p.click('#statsPane-trend [data-period="month"]'); await p.waitForTimeout(150);
  const k2 = await kv();
  ok('今月：見積 4 件（見積日が 4 か月前のものは今月に入らない）', k2[0] === '4件', k2);

  // 全期間
  await p.click('#statsPane-trend [data-period="all"]'); await p.waitForTimeout(150);
  ok('全期間：見積 8 件・前の期間とは比べない（チェックが押せない）', (await kv())[0] === '8件' && await p.evaluate(() => document.getElementById('trdCmp').disabled));

  // 日付を選ぶ
  await p.evaluate(() => { const t = new Date(); const s = new Date(t.getFullYear(), t.getMonth() - 2, 1), e = new Date(t.getFullYear(), t.getMonth() - 1, 0);
    const f = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const a = document.getElementById('trdFrom'); a.value = f(s); a.dispatchEvent(new Event('change', { bubbles: true }));
    const b = document.getElementById('trdTo'); b.value = f(e); b.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.waitForTimeout(150);
  const k3 = await kv();
  ok('日付を選ぶ（2 か月前の 1 か月）：見積 1 件（作った日で数えた分）', k3[0] === '1件', k3);

  // 半年に戻して絞り込み
  await p.click('#statsPane-trend [data-period="half"]'); await p.waitForTimeout(150);
  await p.click('#statsPane-trend .trd-card:nth-of-type(1) .trd-pick[data-v="export"]'); await p.waitForTimeout(150);
  ok('輸出を押すと絞り込み：見積 5 件・チップが出る', (await kv())[0] === '5件' && /輸出/.test(await txt('#statsPane-trend .trd-filters')), await kv());
  const mode = await rowsOf(1);
  ok('絞り込み中のモード：FCL 4・LCL 1（航空は輸入なので出ない）', mode.some(r => r[0] === '海上（FCL）' && r[1] === '4') && !mode.some(r => /航空/.test(r[0])), mode);
  await p.click('#statsPane-trend [data-unf="dir"]'); await p.waitForTimeout(150);
  ok('✕で絞り込みを外す', (await kv())[0] === '7件');

  // 受注だけ
  await p.click('#statsPane-trend [data-count="won"]'); await p.waitForTimeout(150);
  const place2 = await rowsOf(2);
  ok('受注だけ：国の表は受注のある国だけ（中国 1・イタリア 1）', place2.filter(r => !/未入力|ほか/.test(r[0])).length === 2, place2);

  // 港に切り替え
  await p.click('#statsPane-trend [data-count="both"]'); await p.click('#statsPane-trend [data-place="port"]'); await p.waitForTimeout(150);
  const ports = await rowsOf(2);
  ok('［港］で港ごと（SHANGHAI 2）', ports.some(r => r[0] === 'SHANGHAI' && r[1] === '2'), ports);

  // 入力のまま
  await p.click('#statsPane-trend [data-cg="0"]'); await p.waitForTimeout(150);
  ok('品物［入力のまま］でまとめない', !(await rowsOf(3)).some(r => r[0] === 'お酒・飲料'));

  // 前の期間
  ok('前の期間の列がある（半年）', await p.evaluate(() => /前の期間/.test(document.querySelector('#statsPane-trend .trd-card thead').innerText)));

  // 月ごと
  ok('月ごとの件数：6 か月ぶんの棒', await p.evaluate(() => document.querySelectorAll('#statsPane-trend .trd-mcol').length === 6));

  // 数字を押すと一覧
  await p.click('#statsPane-trend .trd-kv .wr-drill'); await p.waitForTimeout(200);
  ok('数字を押すと案件の一覧が出る（7 件）', await p.evaluate(() => { const e = document.querySelector('.wr-drill-pop'); return !!e && /7件/.test(e.innerText); }));

  if (process.env.SHOT) { await p.evaluate(() => window.statsHideUsage && window.statsHideUsage()); await p.click('#statsPane-trend [data-cg="1"]'); await p.click('#statsPane-trend [data-place="country"]'); await p.waitForTimeout(200); await p.screenshot({ path: process.env.SHOT, fullPage: true }); }

  // はみ出し（スマホ）
  ok('横にはみ出さない', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), await p.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]));
  ok('エラーなし', !errs.length, errs);

  await b.close(); srv.close();
  console.log(fails ? `\n${fails} 件 失敗` : '\nすべて成功');
  process.exit(fails ? 1 : 0);
})();
