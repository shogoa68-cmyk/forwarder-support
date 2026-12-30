// 📦 進行管理：🗺 時間の線＝🚉 駅の線（チェックポイントを駅にした路線図・上の小さな路線・いまの区間だけ開く／ops-progress.js tlHtml／css/ops-timeline.css）
//   node scripts/design-tests/ops-timeline-test.js   （W=390／SHOT=画像のパス で画面を撮る）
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

  async function open(opts) {
    opts = opts || {};
    const ctx = await b.newContext({ viewport: { width: W, height: 1000 }, locale: 'ja-JP' });
    if (process.env.CLASSIC) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: false, doc: false })); } catch (e) {} });
    await ctx.addInitScript(missing => {
      window.__missing = missing || [];
      try { localStorage.setItem('fwd.uiMode', 'detail'); if (!window.__noTl) localStorage.setItem('opsStepView_v1', 'tl'); } catch (e) {}
      const iso = d => { const t = new Date(); t.setDate(t.getDate() + d); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
      const mk = (id, ct, status, follower, extra) => Object.assign({
        id, name: '案件' + id, status, customer: 'X社', created_by: 'tanaka@x.com', owner_email: 'tanaka@x.com',
        updated_at: '2026-11-' + ct + 'T00:00:00Z', ref: 'R-' + id,
        data: { fields: Object.assign({ 'qf-ref': 'R-' + id, 'qf-status': status }, follower ? { 'qf-follower': follower } : {}), rows: [] },
      }, extra || {});
      const fresh = new Date().toISOString();
      const db = {
        quote_presets: [
          mk('B1', '10', '受注', '', { name: '輸出FCL案件' }),
          mk('B2', '11', '受注', '', { name: '輸入AIR案件' }),
          mk('B3', '12', '下書き中', '', { name: '下書き案件' }),
          mk('B4', '13', '受注', '', { name: '編集中の受注', locked_by: 'tanaka@x.com', locked_at: fresh }),
        ],
        allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }, { email: 'tanaka@x.com', role: 'member', member_no: 2 }, { email: 'suzuki@x.com', role: 'member', member_no: 3 }],
        user_profiles: [{ email: 'me@x.com', display_name: '自分' }, { email: 'tanaka@x.com', display_name: '田中' }, { email: 'suzuki@x.com', display_name: '鈴木' }],
        quote_comments: [], quote_preset_links: [], ops_guides: [{ key: 'ブッキング確定(b/k番号の受領)', label: '', body: '船会社のサイトで確定を見る\nブッキング番号を控える\n確認書を保存する' }, { key: 'ブッキング確定(b/k番号の受領)#n', label: '', body: '週末は確定が遅れる' }], master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      Object.assign(db.quote_presets[0].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });
      window.__iso = iso;
      window.__db = db; window.__writes = [];
      const isLocked = r => r.locked_by && r.locked_by !== 'me@x.com' && (Date.now() - new Date(r.locked_at).getTime()) < 90000;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null };
        const api = {
          select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, is() { return api; }, ilike() { return api; },
          gte() { return api; }, lte() { return api; }, neq() { return api; }, contains() { return api; }, range() { return api; }, or() { return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; },
          in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          upsert(o) { st.op = 'insert'; st.payload = o; return api; }, insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; }, delete() { st.op = 'delete'; return api; },
          single() { st.single = true; return api; }, maybeSingle() { st.single = true; return api; },
          then(res, rej) {
            if (window.__missing.includes(t)) return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation "public.' + t + '" does not exist' } }).then(res, rej);
            const rows = (db[t] = db[t] || []);
            let data = null;
            if (st.op === 'insert') {
              const made = [].concat(st.payload).map(o => Object.assign({ id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), created_by: 'me@x.com', updated_by: 'me@x.com', uploaded_by: 'me@x.com' }, JSON.parse(JSON.stringify(o))));
              made.forEach(r => rows.push(r)); data = st.single ? made[0] : made;
              window.__writes.push({ t, op: 'insert', payload: JSON.parse(JSON.stringify(st.payload)) });
            } else if (st.op === 'delete') { data = rows.filter(r => st.filters.every(f => f(r))).map(r => ({ id: r.id })); db[t] = rows.filter(r => !st.filters.every(f => f(r))); }
            else if (st.op === 'update') {
              const hit = rows.filter(r => st.filters.every(f => f(r)) && !(t === 'quote_presets' && isLocked(r)));   // 編集ロック中は RLS で 0 行
              hit.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
              data = hit.map(r => ({ id: r.id }));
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
        storage: { from: bk => ({ upload: async (path, f) => { (window.__obj = window.__obj || []).push({ bk, path, size: f && f.size }); return { error: null }; }, remove: async ps => { window.__obj = (window.__obj || []).filter(o => !ps.includes(o.path)); return { error: null }; }, createSignedUrls: async () => ({ data: [], error: null }), createSignedUrl: async (path, sec, o) => { (window.__signed = window.__signed || []).push({ path, dl: !!(o && o.download) }); return { data: { signedUrl: 'http://127.0.0.1:1/' + path }, error: null }; } }) },
      };
      window.supabase = { createClient: () => client };
    }, opts.missing || []);
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.setDefaultTimeout(10000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1500);
    await p.evaluate(() => window.qpShowDashboard && window.qpShowDashboard()); await p.waitForTimeout(1500);
    return { ctx, p, errs };
  }

  const chip = (p, nm) => p.evaluate(nm => {
    const c = [...document.querySelectorAll('#qpdListWrap .cloud-card')].find(c => c.querySelector('.cloud-card-links') && c.querySelector('.cloud-card-links').dataset.lid === nm);
    const e = c && c.querySelector('.ops-chip'); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null;
  }, nm);
  const ops = (p, id) => p.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); const v = r && r.data.fields['qf-ops']; return v ? JSON.parse(v) : null; }, id);
  const steps = p => p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-step')].map(li => ({ l: li.querySelector('.opm-step-l') ? li.querySelector('.opm-step-l').textContent : '', d: li.classList.contains('is-done'), next: li.classList.contains('is-next'), by: (li.querySelector('.opm-done-by') || {}).textContent || '' })));
  const click = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); e && e.click(); return !!e; }, sel);

  const { ctx, p, errs } = await open();
  const setv = (sel, v) => p.evaluate(([sel, v]) => { const i = document.querySelector(sel); if (!i) return false; i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); return true; }, [sel, v]);
  const iso = n => p.evaluate(n => window.__iso(n), n);
  const md = s => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(s); return (+m[1]) + '/' + (+m[2]); };
  const tlIdx = re => p.evaluate(src => (b => b ? +b.closest('.opm-tlc').dataset.i : -1)([...document.querySelectorAll('#opmModal .opm-tlc .opm-tlc-l')].find(b => new RegExp(src).test(b.textContent))), re.source);
  // 線の上の並び（駅は「⛳名前」・作業は名前）。たたんだ区間の作業は出ない
  const tlOrder = () => p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-rt > li')].flatMap(li => li.classList.contains('opm-tld') ? ['⛳' + li.querySelector('.opm-tld-l').textContent.replace(/^⛳\s*/, '')] : [...li.querySelectorAll('.opm-tlc-l')].map(b => b.textContent.replace(/^次/, ''))));
  const posOf = (o, re) => o.findIndex(t => re.test(t));
  // その作業の次にある駅の名前（区間＝どの駅の手前か）。最後の区間は「そのあと」
  const segOf = re => p.evaluate(src => { const b = [...document.querySelectorAll('#opmModal .opm-rt .opm-tlc-l')].find(b => new RegExp(src).test(b.textContent)); let li = b && b.closest('.opm-rt-seg'); if (!li) return null; for (let n = li.nextElementSibling; n; n = n.nextElementSibling) if (n.classList.contains('opm-tld')) return n.querySelector('.opm-tld-l').textContent.replace(/^⛳\s*/, '').replace(/ ✓ 通過$/, ''); return 'そのあと'; }, re.source);
  const openAll = async () => { if (await p.evaluate(() => { const b = document.querySelector('#opmModal [data-opm="rtall"]'); return !!b && b.getAttribute('aria-pressed') !== 'true'; })) { await click(p, '#opmModal [data-opm="rtall"]'); await p.waitForTimeout(250); } };
  // Design 63：作業カードは［作業］タブで開く。時間の線を見る試験なので、閉じたら［予定］タブ（縦の線）へ戻る
  const toPlan = async () => { if (await p.evaluate(() => (document.querySelector('#opmTabs .opm-tab.is-on') || {}).dataset.v !== 'plan')) { await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(250); } };
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(600);
  await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(300);
  ok('［予定］タブで時間の線（縦の線）が選ばれている（Design 63）', await p.evaluate(() => { const b = document.querySelector('#opmModal .opm-pv-tl'); return !!b && b.classList.contains('is-on'); }));
  ok('時間の線のときは表（.opm-steps）を出さず、線（.opm-tl）を出す', await p.evaluate(() => !document.querySelector('#opmModal .opm-steps') && !!document.querySelector('#opmModal .opm-tl')));
  ok('日付がまだ無いうちは、駅（チェックポイント）は点線の丸でふだんの順番（CY オープン → SI → VGM → CY カット → ETD）に並ぶ', await p.evaluate(() => { const L = [...document.querySelectorAll('#opmModal .opm-rt > .opm-tld')]; const n = L.map(l => l.querySelector('.opm-tld-l').textContent); const ix = re => n.findIndex(t => re.test(t)); return L.length >= 5 && L.every(l => l.classList.contains('is-none')) && ix(/CY オープン/) < ix(/SI カット/) && ix(/SI カット/) < ix(/VGM/) && ix(/VGM/) < ix(/CY カット/) && ix(/CY カット/) < ix(/ETD/); }));
  ok('上に小さな路線（駅の丸）が駅の数だけある', await p.evaluate(() => document.querySelectorAll('#opmModal .opm-rtm .opm-rtm-b').length === document.querySelectorAll('#opmModal .opm-rt > .opm-tld').length));
  ok('チェックポイントの［✎ 名前］［＋ 前に作業］［＋ 後に作業］は［⋯］の中（帯の下に並べない）', await p.evaluate(() => { const t = document.querySelector('#opmModal .opm-rt > .opm-tld'); const m = t && t.querySelector('.opm-tld-more .opm-menu'); return !!m && m.hidden && !!m.querySelector('[data-opm="dlrename"]') && !!m.querySelector('[data-opm="tlinsdk"][data-p="before"]') && !!m.querySelector('[data-opm="tlinsdk"][data-p="after"]'); }));
  await openAll();
  // 日付を入れる：CY カット（バンニングとつながる）・SI カット（過ぎた）・ブッキング確定の期限
  await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(200);
  const dCy = await iso(3), dSi = await iso(-2), dBk = await iso(8);
  await setv('#opmModal .opm-dl-d[data-i="1"]', dCy); await p.waitForTimeout(400);
  await setv('#opmModal .opm-dl-d[data-i="2"]', dSi); await p.waitForTimeout(400);
  await click(p, '#opmModal [data-opm="drclose"]'); await p.waitForTimeout(200); await toPlan(); await openAll();
  const bk = await tlIdx(/ブッキング確定/);
  ok('時間の線の作業カードにも期限の欄がある', bk >= 0 && await p.evaluate(i => !!document.querySelector('#opmModal .opm-tlc[data-i="' + i + '"] .opm-due'), bk));
  await setv('#opmModal .opm-tlc[data-i="' + bk + '"] .opm-due', dBk); await p.waitForTimeout(500);
  { const o = await tlOrder(); ok('日付のある駅は日付の順（SI カット → CY カット）', posOf(o, /^⛳SI カット/) >= 0 && posOf(o, /^⛳SI カット/) < posOf(o, /^⛳CY カット/), o); }
  ok('チェックポイントとつないだ作業（バンニング）は、その駅（CY カット）の手前の区間', (await segOf(/バンニング/)) === 'CY カット', await segOf(/バンニング/));
  ok('期限を入れた作業（ブッキング確定・CY カットより後）は、CY カットより後ろの区間へ移る', await (async () => { const o = await tlOrder(); return posOf(o, /ブッキング確定/) > posOf(o, /^⛳CY カット/); })());
  ok('過ぎた駅（SI カット）は赤（is-over）', await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-rt > .opm-tld')].some(l => /SI カット/.test(l.textContent) && l.classList.contains('is-over'))));
  ok('今日の印（▲ 今日）が線の途中に入る', await p.evaluate(() => { const L = [...document.querySelectorAll('#opmModal .opm-rt li')]; const n = L.findIndex(l => l.classList.contains('opm-rt-now')); return n > 0 && n < L.length - 1; }));
  ok('日付の無い作業に「日付なし」の札を出さない（1 行の作業）', await p.evaluate(() => !document.querySelector('#opmModal .opm-rt .opm-tlt.is-und') && !/日付なし（前の作業のあと）/.test(document.querySelector('#opmModal .opm-rt').textContent)));
  ok('やり方の頭は「次」の作業だけ（ほかの作業の箱は 1 行）', await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-rt .opm-tlc-how')].every(h => h.closest('.opm-tlc').classList.contains('is-next')) && !([...document.querySelectorAll('#opmModal .opm-tlc')].find(c => /ブッキング確定/.test(c.textContent)) || { querySelector: () => 1 }).querySelector('.opm-tlc-how')));
  // 作業名を押すと右の引き出しに作業カード
  await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-tlc-l')].find(b => /ブッキング確定/.test(b.textContent)).click()); await p.waitForTimeout(400);
  ok('作業名を押すと［作業］タブでその作業のカードが開く（Design 63）', await p.evaluate(() => (document.querySelector('#opmTabs .opm-tab.is-on') || {}).dataset.v === 'work' && !document.getElementById('opmDrawer').hidden && /ブッキング確定/.test((document.querySelector('#opmModal .opm-step.is-open') || {}).textContent || '')));
  await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(300);
  // 締め切りの帯を押すと予定の編集
  await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-tld-b')].find(b => /CY カット/.test(b.textContent)).click()); await p.waitForTimeout(400);
  ok('締め切りの帯を押すと、予定の編集を開いてその行へ', await p.evaluate(() => !!document.querySelector('#opmModal .opm-dl-row.opm-flash')));
  await click(p, '#opmModal [data-opm="drclose"]'); await p.waitForTimeout(200); await toPlan();
  // ⛳ CY カットの［⋯］→［＋ 前に作業を足す］
  const n0 = await p.evaluate(() => document.querySelectorAll('#opmModal .opm-tlc').length);
  await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-rt > .opm-tld')].find(l => /CY カット/.test(l.textContent)).querySelector('[data-opm="tlinsdk"][data-p="before"]').click()); await p.waitForTimeout(300);
  ok('［＋ 前に作業を足す］で追加の欄が開き、「⛳ CY カット の前に挟みます」', await p.evaluate(() => !!document.getElementById('opmAddIn') && /CY カット の前に挟みます/.test((document.querySelector('#opmModal .opm-add-due') || {}).textContent || '')));
  await p.fill('#opmAddIn', 'コンテナの写真をもらう'); await click(p, '#opmModal [data-opm="add"]'); await p.waitForTimeout(600); await openAll();
  ok('足した作業は CY カットの手前の区間に入る', (await segOf(/コンテナの写真をもらう/)) === 'CY カット' && await p.evaluate(() => document.querySelectorAll('#opmModal .opm-tlc').length) === n0 + 1);
  ok('保存された作業にも期限が入っている（CY カットの日付）', await p.evaluate(d => { const r = window.__db.quote_presets.find(x => x.id === 'B1'); const st = JSON.parse(r.data.fields['qf-ops']); const x = st.s.find(s => s.l === 'コンテナの写真をもらう'); return !!x && x.due === d; }, dCy));
  ok('足したあとは「挟みます」が消える', await p.evaluate(() => !document.querySelector('#opmModal .opm-add-due')));
  // 済みにすると段に ✓
  const ci = await tlIdx(/コンテナの写真をもらう/);
  await p.evaluate(i => document.querySelector('#opmModal .opm-tlc[data-i="' + i + '"] .opm-chk').click(), ci); await p.waitForTimeout(400);
  ok('関所（SI カット）より後ろの作業も、確かめずに済みにできる', await p.evaluate(() => !document.querySelector('.confirm-overlay')));
  ok('済みにした作業のチェック欄は緑で ✓', await p.evaluate(() => { const c = [...document.querySelectorAll('#opmModal .opm-tlc')].find(c => /コンテナの写真をもらう/.test(c.textContent)); const b = c && c.querySelector('.opm-chk'); const g = e => { const m = (getComputedStyle(e).backgroundColor.match(/\d+/g) || []).map(Number); return m.length >= 3 && (m.length < 4 || m[3] > 0) && m[1] > m[0] + 40 && m[1] > m[2] + 20; }; return !!b && b.textContent === '✓' && (g(b) || (!!b.firstElementChild && g(b.firstElementChild))); }));   // 指の端末は中の四角（Design 64）
  ok('済みにした作業は同じ区間のまま「✓ 済み」', (await segOf(/コンテナの写真をもらう/)) === 'CY カット' && await p.evaluate(() => { const c = [...document.querySelectorAll('#opmModal .opm-tlc')].find(c => /コンテナの写真をもらう/.test(c.textContent)); return !!c && c.classList.contains('is-done') && c.querySelector('.opm-chk').getAttribute('aria-checked') === 'true'; }));
  // ⛩ 締め切りの関所（2026-12）：つないだ作業が済むまで、後ろの段の作業は止まる
  const card = re => p.evaluate(src => { const c = [...document.querySelectorAll('#opmModal .opm-tlc')].find(c => new RegExp(src).test(c.querySelector('.opm-tlc-l').textContent)); return c ? { cls: c.className, t: c.textContent } : null; }, re.source);
  ok('いちばん早いまだ済んでいない関所（SI カット）の駅に「🔒 前の作業 あと 1 件」（Design 64）', await p.evaluate(() => { const b = [...document.querySelectorAll('#opmModal .opm-tld')].find(b => /SI カット/.test(b.textContent)); return !!b && b.classList.contains('is-gate-now') && /🔒 前の作業 あと 1 件/.test(b.textContent); }));
  ok('関所より後ろの作業（バンニング）は止まっている（🔒・SI カットを通るまで）', await p.evaluate(() => { const c = [...document.querySelectorAll('#opmModal .opm-tlc')].find(c => /バンニング/.test(c.textContent)); return !!c && c.classList.contains('is-blocked') && !!c.querySelector('.opm-tlc-lock') && /SI カット/.test(c.title); }));
  ok('止まっている数は駅に 1 回だけ（作業ごとの「○○ 待ち」の札は出さない）', await p.evaluate(() => !document.querySelector('#opmModal .opm-rt .opm-tlt.is-blk') && /先 \d+ 件待ち/.test(([...document.querySelectorAll('#opmModal .opm-rt > .opm-tld.is-gate-now')][0] || {}).textContent || '')));
  ok('関所につないだ作業（SI の提出）は止まらない', await (async () => { const c = await card(/SI（船積指示）の提出/); return !!c && !/is-blocked/.test(c.cls); })());
  await click(p, '#opmTabs [data-v="work"]'); await p.waitForTimeout(250);
  ok('「⛳ ここで止まっています」の帯（SI カット・あとの N 件が待っています・Design 63）', await p.evaluate(() => { const b = document.querySelector('#opmModal .opm-band.is-gate'); return !!b && /SI カット/.test(b.textContent) && /あとの \d+ 件が待っています/.test(b.textContent); }));
  await toPlan();
  ok('「次」の作業は止まっていない作業', await p.evaluate(() => { const c = document.querySelector('#opmModal .opm-tlc.is-next'); return !!c && !c.classList.contains('is-blocked'); }));
  await p.evaluate(i => document.querySelector('#opmModal .opm-tlc[data-i="' + i + '"] .opm-chk').click(), await tlIdx(/SI（船積指示）の提出/)); await p.waitForTimeout(500);
  { const c = await card(/バンニング/);
    await click(p, '#opmTabs [data-v="work"]'); await p.waitForTimeout(250);
    ok('SI の提出を済ませると関所は CY カットへ移り、バンニングは動ける', !!c && !/is-blocked/.test(c.cls) && await p.evaluate(() => /CY カット/.test((document.querySelector('#opmModal .opm-band.is-gate') || {}).textContent || ''))); }
  await toPlan();
  await openAll();
  ok('CY カットより後ろの作業（ブッキング確定）は CY カットを通るまで止まる', await p.evaluate(() => { const c = [...document.querySelectorAll('#opmModal .opm-tlc')].find(c => /ブッキング確定/.test(c.textContent)); return !!c && c.classList.contains('is-blocked') && /CY カット/.test(c.title); }));
  await click(p, '#opmTabs [data-v="work"]'); await p.waitForTimeout(300);
  ok('表の［⋯］に「コアポイントにする」は出さない（関所に置き換え）', await p.evaluate(() => !/コアポイントにする/.test(document.getElementById('opmBody').innerHTML)));
  await click(p, '#opmTabs [data-v="plan"]'); await click(p, '#opmModal .opm-pv-tl'); await p.waitForTimeout(300); await openAll();
  // 時間の線の［⋯］：名前を変える・削除（2026-12）
  const ri = await tlIdx(/コンテナの写真をもらう/);
  ok('作業の箱に［⋯］（名前を変える・担当・複製・削除。上へ／下へは無い）', await p.evaluate(i => { const m = document.querySelector('#opmModal .opm-tlc[data-i="' + i + '"] .opm-tlc-more .opm-menu'); const t = m ? [...m.querySelectorAll('button')].map(b => b.textContent) : []; return t.includes('名前を変える') && t.includes('担当を変える') && t.includes('複製する') && t.includes('削除') && !t.includes('上へ'); }, ri));
  await p.evaluate(i => { document.querySelector('#opmModal .opm-tlc[data-i="' + i + '"] .opm-tlc-more [data-opm="menu"]').click(); }, ri); await p.waitForTimeout(150);
  ok('［⋯］を押すとメニューが開く', await p.evaluate(i => !document.querySelector('#opmModal .opm-tlc[data-i="' + i + '"] .opm-tlc-more .opm-menu').hidden, ri));
  await p.evaluate(i => { document.querySelector('#opmModal .opm-tlc[data-i="' + i + '"] [data-opm="rename"]').click(); }, ri); await p.waitForTimeout(200);
  await p.evaluate(() => { const i = document.querySelector('#opmModal .opm-tlc .opm-rename'); i.value = '写真を受け取る'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }); await p.waitForTimeout(500);
  ok('「名前を変える」でその場で直せる（保存される）', await p.evaluate(() => JSON.parse(window.__db.quote_presets.find(x => x.id === 'B1').data.fields['qf-ops']).s.some(s => s.l === '写真を受け取る')));
  const di = await tlIdx(/写真を受け取る/);
  await p.evaluate(i => { document.querySelector('#opmModal .opm-tlc[data-i="' + i + '"] [data-opm="del"]').click(); }, di); await p.waitForTimeout(300);
  await p.evaluate(() => { const b = document.querySelector('.confirm-overlay .confirm-actions .btn-danger, .confirm-overlay .confirm-actions .btn-primary'); b && b.click(); }); await p.waitForTimeout(600);
  ok('「削除」で確かめてから消える（保存からも消える）', await p.evaluate(() => !JSON.parse(window.__db.quote_presets.find(x => x.id === 'B1').data.fields['qf-ops']).s.some(s => s.l === '写真を受け取る') && ![...document.querySelectorAll('#opmModal .opm-tlc-l')].some(b => /写真を受け取る/.test(b.textContent))));
  // 🗂 記録に書いたもの（やりとり）の札：時間の線・表の両方
  await p.evaluate(() => { const b = [...document.querySelectorAll('#opmModal .opm-tlc-l')].find(b => /ブッキング依頼/.test(b.textContent)); (window.__db.ops_notes = window.__db.ops_notes || []).push({ id: 'n1', target: 'q:B1', step_id: b.dataset.id, body: '電話で確認済み', created_by: 'me@x.com', created_at: new Date().toISOString() }); });
  await click(p, '#opmModal [data-opm="close"]'); await p.waitForTimeout(300);
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(700); await toPlan(); await openAll();
  const recOf = () => p.evaluate(() => { const c = [...document.querySelectorAll('#opmModal .opm-tlc, #opmModal .opm-step')].find(c => /ブッキング依頼/.test(c.textContent)); const r = c && c.querySelector('.opm-rec'); return r ? r.textContent : null; });
  ok('時間の線：記録に書いた作業に札「💬 1」', /💬 1/.test((await recOf()) || ''), await recOf());
  await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-tlc')].find(c => /ブッキング依頼/.test(c.textContent)).querySelector('.opm-rec').click()); await p.waitForTimeout(600);
  ok('札を押すと作業カードが開き、記録に「電話で確認済み」', await p.evaluate(() => !document.getElementById('opmDrawer').hidden && /電話で確認済み/.test(document.getElementById('opmDrawer').textContent)));
  await click(p, '#opmModal [data-opm="drclose"]'); await p.waitForTimeout(200); await toPlan();
  await click(p, '#opmTabs [data-v="work"]'); await p.waitForTimeout(300);
  ok('表：同じ作業に札「💬 1」', /💬 1/.test((await recOf()) || ''), await recOf());
  await click(p, '#opmTabs [data-v="plan"]'); await click(p, '#opmModal .opm-pv-tl'); await p.waitForTimeout(300); await openAll();
  // ⛳ チェックポイントの前・後（2026-12）
  const opsB1 = () => p.evaluate(() => JSON.parse(window.__db.quote_presets.find(x => x.id === 'B1').data.fields['qf-ops']));
  const tldBtn = (re, pp) => p.evaluate(([src, pp]) => { const li = [...document.querySelectorAll('#opmModal .opm-tld')].find(b => new RegExp(src).test(b.querySelector('.opm-tld-l').textContent)); const b = li && li.querySelector('[data-opm="tlinsdk"][data-p="' + pp + '"]'); if (b) b.click(); return !!b; }, [re.source, pp]);
  const addStep = async v => { await p.evaluate(v => { document.getElementById('opmAddIn').value = v; document.querySelector('#opmModal [data-opm="add"]').click(); }, v); await p.waitForTimeout(600); await openAll(); };
  ok('チェックポイントの［⋯］に［＋ 前に作業］［＋ 後に作業］', await tldBtn(/CY カット/, 'after'));
  await p.waitForTimeout(300);
  ok('追加の欄に「⛳ CY カット の後に挟みます」', await p.evaluate(() => /CY カット の後に挟みます/.test((document.querySelector('#opmModal .opm-add-due.is-dk') || {}).textContent || '')));
  await addStep('入庫票の入手');
  { const o = await opsB1(), cy = o.dl.find(d => d.k === 'cy_cut'), x = o.s.find(s => s.l === '入庫票の入手');
    ok('後に足した作業は CY カットに「後」でつながる（日付はそろえない）', !!x && x.dk === cy.id && x.dkp === 'after' && !x.due, x); }
  const order = tlOrder;
  { const o = await order(), k = posOf(o, /^⛳CY カット/); ok('時間の線で、後の作業はチェックポイントのすぐ下（次の区間の先頭）', k >= 0 && /入庫票の入手/.test(o[k + 1] || ''), o); }
  { const c = await card(/入庫票の入手/); ok('後の作業はチェックポイントを通るまで止まる（🔒）', !!c && /is-blocked/.test(c.cls), c); }
  await tldBtn(/CY カット/, 'before'); await p.waitForTimeout(300);
  await addStep('保険の手配');
  { const o = await opsB1(), cy = o.dl.find(d => d.k === 'cy_cut'), x = o.s.find(s => s.l === '保険の手配');
    ok('前に足した作業は「前」でつながり、期限はチェックポイントの日付', !!x && x.dk === cy.id && !x.dkp && x.due === cy.d, x); }
  ok('前の作業はチェックポイント（CY カット）の手前の区間', (await segOf(/保険の手配/)) === 'CY カット', await segOf(/保険の手配/));
  if (process.env.SHOT) {   // SHOT=a.png → a.png（いまの区間だけ）と a-all.png（すべて開く）
    await p.evaluate(() => { const dr = document.getElementById('opmDrawer'); if (dr) dr.style.display = 'none'; document.querySelectorAll('.opm-dr-scrim, .opm-drawer-scrim').forEach(e => e.style.display = 'none'); document.querySelectorAll('.toast, #toast').forEach(t => t.remove()); });
    const shot = async f => { await p.evaluate(() => { const t = document.querySelector('#opmModal .opm-pv'); let s = t; while (s && !(s.scrollHeight > s.clientHeight + 5 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement; if (s) s.scrollTop = 0; }); await p.waitForTimeout(200); await p.locator('#opmModal .opm-box').screenshot({ path: f }); };
    await click(p, '#opmModal [data-opm="rtall"]'); await p.waitForTimeout(300); await shot(process.env.SHOT);
    await openAll(); await shot(process.env.SHOT.replace(/\.png$/, '-all.png'));
    await p.evaluate(() => { const dr = document.getElementById('opmDrawer'); if (dr) dr.style.display = ''; }); }
  // 作業カードで前／後を切り替える
  await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-tlc-l')].find(b => /入庫票の入手/.test(b.textContent)).click()); await p.waitForTimeout(500);
  ok('作業カードに［前（〜までに）｜後（〜のあとで）］', await p.evaluate(() => { const g = document.querySelector('#opmDrawer .opc-dkp'); return !!g && g.querySelector('[data-v="after"]').getAttribute('aria-pressed') === 'true'; }));
  await p.evaluate(() => document.querySelector('#opmDrawer .opc-dkp [data-v="before"]').click()); await p.waitForTimeout(500);
  { const o = await opsB1(), x = o.s.find(s => s.l === '入庫票の入手'), cy = o.dl.find(d => d.k === 'cy_cut'); ok('［前］にすると「前」になり、期限がチェックポイントの日付にそろう', !!x && !x.dkp && x.due === cy.d, x); }
  await click(p, '#opmModal [data-opm="drclose"]'); await p.waitForTimeout(200); await toPlan();
  // 日付のある作業カードをチェックポイントに変える
  await p.evaluate(() => { const b = document.querySelector('#opmModal [data-opm="addclose"], #opmModal .opm-add-x'); b && b.click(); }); await p.waitForTimeout(200);
  ok('線の上に［＋ 作業］（追加の欄が閉じているとき）', await click(p, '#opmModal .opm-rt-acts [data-opm="addopen"]') || await p.evaluate(() => !!document.getElementById('opmAddIn'))); await p.waitForTimeout(300);
  await addStep('デバン作業');
  const dv0 = await tlIdx(/デバン作業/);
  await setv('#opmModal .opm-tlc[data-i="' + dv0 + '"] .opm-due', await iso(20)); await p.waitForTimeout(500); await openAll();
  const dv = await tlIdx(/デバン作業/);
  ok('日付のある作業の［⋯］に「⛳ チェックポイントにする」', await p.evaluate(i => !!document.querySelector('#opmModal .opm-tlc[data-i="' + i + '"] [data-opm="tocp"]'), dv));
  ok('チェックポイントにつないだ作業には出さない', await p.evaluate(i => !document.querySelector('#opmModal .opm-tlc[data-i="' + i + '"] [data-opm="tocp"]'), await tlIdx(/保険の手配/)));
  const dvDue = (await opsB1()).s.find(s => s.l === 'デバン作業').due;
  await p.evaluate(i => document.querySelector('#opmModal .opm-tlc[data-i="' + i + '"] [data-opm="tocp"]').click(), dv); await p.waitForTimeout(300);
  await p.evaluate(() => { const b = document.querySelector('.confirm-overlay .confirm-actions .btn-primary, .confirm-overlay .confirm-actions .btn-danger'); b && b.click(); }); await p.waitForTimeout(600);
  { const o = await opsB1(); ok('作業カードは消え、同じ名前・日付のチェックポイントになる', !o.s.some(s => s.l === 'デバン作業') && o.dl.some(d => d.k === 'free' && d.l === 'デバン作業' && d.d === dvDue), o.dl); }
  ok('時間の線に「デバン作業」の駅', await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-tld-l')].some(l => /デバン作業/.test(l.textContent))));
  // ⛳ チェックポイントの名前を変える（2026-12・ユーザー「チェックポイントの名前が変更できない」）
  const renameVia = async (sel, v, key) => { await p.evaluate(s => document.querySelector(s).click(), sel); await p.waitForTimeout(200);
    const where = await p.evaluate(() => { const i = document.querySelector('#opmModal .opm-dl-rename'); return i ? (i.closest('.opm-dl-row') ? 'row' : i.closest('.opm-tld') ? 'band' : 'other') : 'none'; });
    await p.evaluate(([v, key]) => { const i = document.querySelector('#opmModal .opm-dl-rename'); i.value = v; i.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); }, [v, key]); await p.waitForTimeout(500); return where; };
  const cyId = (await opsB1()).dl.find(d => d.k === 'cy_cut').id;
  ok('チェックポイントの帯に［✎ 名前］', await p.evaluate(id => !!document.querySelector('#opmModal .opm-tld[data-dl="' + id + '"] [data-opm="dlrename"]'), cyId));
  await renameVia('#opmModal .opm-tld[data-dl="' + cyId + '"] [data-opm="dlrename"]', 'CY 搬入（バンニング後）', 'Enter');
  ok('名前を変えると保存され、帯の名前も変わる（種類はそのまま）', await p.evaluate(id => { const d = JSON.parse(window.__db.quote_presets.find(x => x.id === 'B1').data.fields['qf-ops']).dl.find(d => d.id === id); return d.k === 'cy_cut' && d.l === 'CY 搬入（バンニング後）' && /CY 搬入（バンニング後）/.test(document.querySelector('#opmModal .opm-tld[data-dl="' + id + '"] .opm-tld-l').textContent); }, cyId));
  ok('上の小さな路線の名前も新しい名前', await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-rtm-b span')].some(s => /CY 搬入/.test(s.textContent))));
  await renameVia('#opmModal .opm-tld[data-dl="' + cyId + '"] [data-opm="dlrename"]', 'ちがう名前', 'Escape');
  ok('Esc でやめると変わらない', (await opsB1()).dl.find(d => d.id === cyId).l === 'CY 搬入（バンニング後）');
  await renameVia('#opmModal .opm-tld[data-dl="' + cyId + '"] [data-opm="dlrename"]', '', 'Enter');
  ok('空にすると元の種類の名前（CY カット）に戻る', await p.evaluate(id => { const d = JSON.parse(window.__db.quote_presets.find(x => x.id === 'B1').data.fields['qf-ops']).dl.find(d => d.id === id); return !d.l && /CY カット/.test(document.querySelector('#opmModal .opm-tld[data-dl="' + id + '"] .opm-tld-l').textContent); }, cyId));
  await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(400);
  const dvId = (await opsB1()).dl.find(d => d.l === 'デバン作業').id;
  ok('チェックポイントの編集の［⋯］に「名前を変える」', await p.evaluate(id => !!document.querySelector('#opmModal .opm-dl-row[data-dl="' + id + '"] [data-opm="dlrename"]'), dvId));
  await p.evaluate(id => document.querySelector('#opmModal .opm-dl-row[data-dl="' + id + '"] [data-opm="menu"]').click(), dvId); await p.waitForTimeout(150);
  const dvWhere = await renameVia('#opmModal .opm-dl-row[data-dl="' + dvId + '"] [data-opm="dlrename"]', 'デバン日', 'Enter');
  ok('編集の行の［⋯］から変えると、名前の欄はその行に出る（裏の時間の線ではない・スマホで見えなかった不具合）', dvWhere === 'row', dvWhere);
  ok('編集の行からも名前を変えられる', (await opsB1()).dl.find(d => d.id === dvId).l === 'デバン日');
  await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(300);
  // Design 63：［表］は［作業］タブ、［時間の線］は［予定］タブの「縦の線」（切り替えのボタンはタブに置き換えた）
  await click(p, '#opmTabs [data-v="work"]'); await p.waitForTimeout(300);
  ok('［作業］タブは今までの表', await p.evaluate(() => !!document.querySelector('#opmModal .opm-steps .opm-step') && !document.querySelector('#opmModal .opm-tl')));
  await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(300);
  ok('［予定］タブは時間の線（作業の表は出さない）', await p.evaluate(() => !!document.querySelector('#opmModal .opm-tl') && !document.querySelector('#opmModal .opm-steps')));
  ok('予定の見せ方［縦の線｜横の図｜チェックポイント］', await p.evaluate(() => ['tl', 'zu', 'dl'].every(v => !!document.querySelector('#opmModal .opm-pv-' + v)) && document.querySelector('#opmModal .opm-pv-tl').classList.contains('is-on')));
  await click(p, '#opmModal .opm-pv-zu'); await p.waitForTimeout(300);
  await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-msi63 .opm-ms-it.is-step')].find(b => /ブッキング確定/.test(b.textContent)).click()); await p.waitForTimeout(400);
  ok('横の図の作業を押すと、作業のタブでその作業のカードを開く', await p.evaluate(() => (document.querySelector('#opmTabs .opm-tab.is-on') || {}).dataset.v === 'work' && /ブッキング確定/.test((document.querySelector('#opmModal .opm-step.is-open') || {}).textContent || '')));
  await click(p, '#opmTabs [data-v="plan"]'); await p.waitForTimeout(200); await click(p, '#opmModal .opm-pv-tl'); await p.waitForTimeout(300);
  // ⛳ 通過の判定（2026-12・ユーザー「前行程が完了していて予定の日付が過ぎたら通過」）：前の作業が済んでも、日付が過ぎるまでは通過にしない
  { const r = await p.evaluate(() => {
      const T = window.__opsTest, iso = window.__iso, today = iso(0);
      const mk = (d, done, extra) => ({ dl: [Object.assign({ id: 'c1', k: 'etd', d }, extra || {})], s: [{ id: 'a', l: '前の作業', dk: 'c1', d: done }, { id: 'b', l: '後の作業', dk: 'c1', dkp: 'after', d: false }] });
      const st1 = mk(iso(3), true), st2 = mk(iso(0), true), st3 = mk(iso(-1), true), st4 = mk(iso(-1), false), st5 = mk('', true), st6 = mk(iso(3), false, { ok: true });
      return { future: T.dlState(st1, st1.dl[0], today), today: T.dlState(st2, st2.dl[0], today), past: T.dlState(st3, st3.dl[0], today), pastUndone: T.dlState(st4, st4.dl[0], today),
        undated: T.dlState(st5, st5.dl[0], today), manual: T.dlState(st6, st6.dl[0], today),
        aftWait: !!T.blockedBy(st1, st1.s[1]), aftFree: !T.blockedBy(st3, st3.s[1]) };
    });
    ok('前の作業が済んでも日付がまだ先なら通過にしない（ready）', r.future === 'ready', r);
    ok('予定日の当日もまだ通過にしない（過ぎた翌日から）', r.today === 'ready', r);
    ok('前の作業が済み・日付が過ぎたら通過（met）', r.past === 'met', r);
    ok('日付が過ぎても前の作業が済んでいなければ通過にしない（over）', r.pastUndone === 'over', r);
    ok('日付のないチェックポイントは、今までどおり前の作業が済めば通過', r.undated === 'met', r);
    ok('手で［済み］にしたチェックポイントはすぐ通過', r.manual === 'met', r);
    ok('後の作業は、チェックポイントの日付が過ぎて通過するまで止まる', r.aftWait && r.aftFree, r); }
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();
  // 自動テスト（webdriver）で何も覚えていなければ表のまま＝今までの試験に影響しない
  const o2 = await (async () => { const c = await b.newContext({ viewport: { width: W, height: 900 } }); await c.addInitScript(() => { window.__noTl = 1; }); return c; })();
  await o2.close();
  console.log(fails ? '\n' + fails + ' 件失敗' : '\nすべて成功');
  await b.close(); srv.close();
  process.exit(fails ? 1 : 0);
})();
