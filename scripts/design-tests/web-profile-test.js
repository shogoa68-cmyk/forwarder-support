// 🌐 お客様のホームページから事業・特徴を集める（js/web-profile.js）の試験。
// 偽の Supabase（master-grow-test.js と同じ作り）と偽の AI（aiOcrPost を差し替え）。実サーバー・AI には接続しない。
//   node scripts/design-tests/web-profile-test.js（THEME=1 で Industry・W=390 でスマホ幅・SHOT=写真.png で写真）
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
  const ME = 's@example.com';
  const seed = {
    master_votes: [
      { field: 'customer', value: 'テスト商事', voter_email: ME },
      { field: 'customer', value: 'サンプル工業', voter_email: ME },
    ],
    synonym_groups: [], alias_rules: [], quote_presets: [], ops_chat: [],
    master_details: [
      { field: 'customer', value: 'テスト商事', details: { website: 'https://www.test-shoji.example', location: '東京都千代田区' } },
      { field: 'customer', value: 'サンプル工業', details: {} },
    ],
  };
  const legacy = {};
  async function open(loggedIn, opts = {}) {
    const ctx = await b.newContext({ viewport: { width: +(process.env.W || 1400), height: +(process.env.H || 900) }, locale: 'ja-JP' });
    if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
    if (process.env.QUIET) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ quiet: true })); } catch (e) {} });
    await ctx.addInitScript(({ seed, legacy, loggedIn, ME, opts }) => {
      try {
        localStorage.setItem('fwd.uiMode', 'detail');
        Object.entries(legacy).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v)));
        if (opts.backup) localStorage.setItem('masterLocalBackup_v1', JSON.stringify(opts.backup));
      } catch (e) {}
      if (!loggedIn) return;
      const db = JSON.parse(JSON.stringify(seed));
      if (opts.approval) db.master_requests = [];
      if (opts.excl) db.stats_exclusions = [];
      window.__db = db;
      const qb = t => {
        const st = { op: 'select', filters: [], payload: null, opts: null, one: false, range: null };
        const api = {
          select() { return api; }, order() { return api; }, limit() { return api; }, not() { return api; }, or() { return api; },
          is() { return api; }, ilike() { return api; }, gte() { return api; }, lte() { return api; },
          range(a, z) { st.range = [a, z]; return api; },
          eq(k, v) { st.filters.push(r => r[k] === v); return api; },
          in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
          match(o) { st.filters.push(r => Object.keys(o).every(k => r[k] === o[k])); return api; },
          upsert(o, opts) { st.op = 'upsert'; st.payload = o; st.opts = opts; return api; },
          insert(o) { st.op = 'insert'; st.payload = o; return api; },
          update(o) { st.op = 'update'; st.payload = o; return api; },
          delete() { st.op = 'delete'; return api; },
          single() { st.one = true; return api; }, maybeSingle() { st.one = true; return api; },
          then(res, rej) {
            if (st.op === 'select') { window.__sel = window.__sel || {}; window.__sel[t] = (window.__sel[t] || 0) + 1; }
            // 申請テーブルは承認制の試験のときだけ存在する（無いときは未作成のエラー＝従来の動き）
            if ((t === 'master_requests' || t === 'stats_exclusions') && !db[t]) return Promise.resolve({ data: null, error: { message: 'relation "' + t + '" does not exist' } }).then(res, rej);
            const rows = (db[t] = db[t] || []);
            // 1 行でも不正（制約違反）なら、まとめて書いた分も全体が失敗する（Postgres と同じ）
            if (opts.badKey && (st.op === 'upsert' || st.op === 'insert') && [].concat(st.payload).some(o => [o.canonical, o.value, o.from_value].includes(opts.badKey) || (o.aliases || []).includes(opts.badKey))) return Promise.resolve({ data: null, error: { message: 'violates check constraint' } }).then(res, rej);
            if (opts.failDetailWrites && t === 'master_details' && st.op !== 'select') return Promise.resolve({ data: null, error: { message: 'new row violates row-level security policy' } }).then(res, rej);
            let data = null;
            if (st.op === 'upsert' || st.op === 'insert') {
              [].concat(st.payload).forEach(o => {
                const keys = ((st.opts && st.opts.onConflict) || '').split(',').filter(Boolean);
                const i = keys.length ? rows.findIndex(r => keys.every(k => r[k] === o[k])) : -1;
                if (i >= 0) Object.assign(rows[i], o); else rows.push(Object.assign({ id: 'id' + Math.random().toString(36).slice(2) }, o));
              });
            } else if (st.op === 'delete') {
              db[t] = rows.filter(r => !st.filters.every(f => f(r)));
            } else if (st.op === 'update') {
              rows.filter(r => st.filters.every(f => f(r))).forEach(r => Object.assign(r, st.payload));
            } else {
              data = rows.filter(r => st.filters.every(f => f(r)));
              if (st.range) data = data.slice(st.range[0], st.range[1] + 1);
              if (st.one) data = data[0] || null;
            }
            return Promise.resolve({ data, error: null }).then(res, rej);
          },
        };
        return api;
      };
      const ch = { on() { return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; }, track() { return Promise.resolve(); }, untrack() { return Promise.resolve(); }, presenceState() { return {}; }, unsubscribe() { return Promise.resolve(); }, send() { return Promise.resolve(); } };
      const user = { email: ME, user_metadata: { full_name: 'S' } };
      const client = {
        from: qb, rpc: name => Promise.resolve({ data: name === 'get_my_role' ? (opts.role || 'member') : null, error: null }), channel: () => ch, removeChannel() {}, storage: { from: () => ({}) },
        auth: { getSession: () => Promise.resolve({ data: { session: { user } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signOut: () => Promise.resolve({}), signInWithOAuth: () => Promise.resolve({}) },
      };
      window.supabase = { createClient: () => client };
    }, { seed, legacy: (opts.legacy !== undefined ? opts.legacy : legacy), loggedIn, ME, opts });
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage();
    const errs = [], dlg = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('dialog', d => { dlg.push(d.message()); d.accept(); });
    p.setDefaultTimeout(10000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
    await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1000);
    await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(1200);
    await p.evaluate(async () => { if (window.statsLoadMasterCache) await window.statsLoadMasterCache(); if (window.arRefreshDatalist) window.arRefreshDatalist(); });
    // 詳細ポップアップはタブ形式：隠れているタブの中の入力欄を操作するときは、先にそのタブを開く
    for (const m of ['fill', 'click', 'selectOption']) {
      const orig = p[m].bind(p);
      p[m] = async (sel, ...r) => {
        if (typeof sel === 'string' && sel.includes('#md')) {
          await p.evaluate(s => { const e = document.querySelector(s); const pn = e && e.closest('.mt-panel'); if (pn && pn.hidden) { const t = document.querySelector('#mdDetailModal .mt-tab[data-mt="' + pn.dataset.mt + '"]'); t && t.click(); } }, sel).catch(() => {});
        }
        return orig(sel, ...r);
      };
    }
    return { ctx, p, errs, dlg };
  }

  const W = +(process.env.W || 1400), PH = W <= 600;
  const L = '[🌐 ホームページ' + (PH ? '・スマホ' : '') + '] ';
  const PROF = { site: 'https://www.test-shoji.example', matched: 'yes', matchNote: '会社概要の社名が同じ', industry: '自動車部品の商社', business: '自動車の部品を仕入れて、東南アジアの工場へ届けている。', products: ['ブレーキ部品', '金型'],
    features: ['1965 年創業', 'ISO 9001 を取得'], trade: ['タイ・ベトナムに拠点'], logistics: ['重い部品が多い'], location: '東京都千代田区', enName: 'Test Shoji Co., Ltd.',
    sources: [{ title: '会社概要', url: 'https://www.test-shoji.example/company' }, { title: 'bad', url: 'javascript:alert(1)' }] };
  async function fakeAi(p, prof) {
    await p.evaluate((prof) => {
      window.__aiCalls = []; window.__confirm = [];
      window.aiOcrStatus = async () => ({ ready: true });
      window.aiOcrPost = async (body) => { window.__aiCalls.push(body); await new Promise(r => setTimeout(r, 200)); return { ok: true, profile: prof, usage: { usd: 0.02 } }; };
      window.uiConfirm = async (o) => { window.__confirm.push({ title: o.title, text: o.content ? o.content.textContent : '' }); return true; };
    }, prof);
  }
  {
    const { ctx, p, errs } = await open(true, { legacy: {}, role: 'admin' });
    await fakeAi(p, PROF);
    await p.evaluate(() => window.statsToggleMasterDetail('customer', 'テスト商事')); await p.waitForTimeout(800);
    const st = await p.evaluate(() => { const b = document.querySelector('#mdDetailModal .wp-box'); const pn = b && b.closest('.mt-panel');
      return b ? { panel: pn && pn.dataset.mt, first: pn && pn.firstElementChild === b, txt: b.textContent, biz: !!document.querySelector('#md_business'), feat: !!document.querySelector('#md_features'), bizPanel: document.querySelector('#md_business').closest('.mt-panel').dataset.mt } : null; });
    ok(L + '詳細の「会社の詳細」タブのいちばん上に箱（事業内容・特徴の欄もそのタブ）', !!st && st.panel === 'company' && st.first && /ホームページから調べる/.test(st.txt) && /test-shoji\.example/.test(st.txt) && st.biz && st.feat && st.bizPanel === 'company', st);
    await p.evaluate(() => { const t = document.querySelector('#mdDetailModal .mt-tab[data-mt="company"]'); t && t.click(); });
    await p.evaluate(() => document.querySelector('#mdDetailModal .wp-go').click()); await p.waitForTimeout(80);
    const busy = await p.evaluate(() => document.querySelector('#mdDetailModal .wp-go').disabled && /読んでいます/.test(document.querySelector('#mdDetailModal .wp-box').textContent));
    ok(L + '調べている間はボタンを押せず「読んでいます」', busy, busy);
    await p.waitForTimeout(800);
    const sent = await p.evaluate(() => ({ calls: window.__aiCalls, conf: window.__confirm }));
    ok(L + '送る前に確かめる窓（送るのは会社名と URL だけ）', sent.conf.length === 1 && /テスト商事/.test(sent.conf[0].text) && /test-shoji/.test(sent.conf[0].text), sent.conf);
    ok(L + 'AI に送るのは action・会社名・URL だけ', sent.calls.length === 1 && JSON.stringify(Object.keys(sent.calls[0]).sort()) === JSON.stringify(['action', 'name', 'site']) && sent.calls[0].action === 'webProfile' && sent.calls[0].site === 'https://www.test-shoji.example', sent.calls);
    const box = await p.evaluate(() => { const b = document.querySelector('#mdDetailModal .wp-box'); return { items: [...b.querySelectorAll('.wp-item')].map(x => ({ what: x.querySelector('.wp-what').textContent, btn: x.querySelector('button').textContent, val: x.querySelector('.wp-val').textContent })), match: (b.querySelector('.wp-match') || {}).className, links: [...b.querySelectorAll('.wp-src a')].map(a => a.getAttribute('href')), all: !!b.querySelector('.wp-all') }; });
    const w = (k) => box.items.find(x => x.what === k);
    ok(L + '候補：事業内容（業種つき）・特徴（海外・物流も）・メイン商材・英語名称', !!w('事業内容') && /^【自動車部品の商社】/.test(w('事業内容').val) && !!w('特徴・強み') && /（海外）タイ/.test(w('特徴・強み').val) && /（物流）重い/.test(w('特徴・強み').val) && w('メイン商材').val === 'ブレーキ部品、金型' && !!w('英語名称'), box.items);
    ok(L + '同じ値の欄（所在地）・入っているウェブサイトは候補にしない', !w('所在地') && !w('ウェブサイト'), box.items);
    ok(L + '「この会社の公式サイトと確かめました」と出典（安全なリンクだけ）', /is-ok/.test(box.match) && box.links.length === 1 && box.links[0] === 'https://www.test-shoji.example/company', box);
    ok(L + '空いている欄にまとめて入れるボタン', box.all, box);
    const cached = await p.evaluate(() => (window.__db.master_details.find(r => r.value === 'テスト商事').details.webProfile || {}));
    ok(L + '調べた結果はチームで残す（details.webProfile・日付つき）', cached.business === PROF.business && !!cached.at && cached.askedSite === 'https://www.test-shoji.example', cached);
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
    // 入れる
    await p.evaluate(() => { const it = [...document.querySelectorAll('#mdDetailModal .wp-item')].find(x => /事業内容/.test(x.textContent)); it.querySelector('button').click(); });
    const r1 = await p.evaluate(() => ({ v: document.querySelector('#md_business').value, saved: window.__db.master_details.find(r => r.value === 'テスト商事').details.business || '', dirty: !document.querySelector('#mdDetailModal .mt-dirty').hidden, left: [...document.querySelectorAll('#mdDetailModal .wp-item .wp-what')].map(x => x.textContent) }));
    ok(L + '［入れる］で入力欄に入る（保存はまだ・編集中の印）', /東南アジア/.test(r1.v) && !r1.saved && r1.dirty, r1);
    ok(L + '入れた候補は箱から消える', !r1.left.includes('事業内容'), r1.left);
    await p.evaluate(() => document.querySelector('#mdDetailModal .wp-all').click());
    const r2 = await p.evaluate(() => ({ f: document.querySelector('#md_features').value, g: document.querySelector('#md_mainGoods').value, e: document.querySelector('#md_enName').value }));
    ok(L + 'まとめて入れる（特徴・メイン商材・英語名称）', /1965/.test(r2.f) && r2.g === 'ブレーキ部品、金型' && r2.e === 'Test Shoji Co., Ltd.', r2);
    await p.evaluate(() => window.statsSaveMasterDetail('customer', 'テスト商事')); await p.waitForTimeout(800);
    const saved = await p.evaluate(() => window.__db.master_details.find(r => r.value === 'テスト商事').details);
    ok(L + '［保存］で事業内容・特徴が残り、調べた結果（webProfile）も消えない', /東南アジア/.test(saved.business) && /ISO/.test(saved.features) && !!saved.webProfile, saved);
    // 開き直すと前の結果が出る（もう一度払わない）
    await p.evaluate(() => window.statsToggleMasterDetail('customer', 'テスト商事')); await p.waitForTimeout(800);
    const again = await p.evaluate(() => { const b = document.querySelector('#mdDetailModal .wp-box'); return { go: b.querySelector('.wp-go').textContent, items: b.querySelectorAll('.wp-item').length, txt: b.textContent, calls: window.__aiCalls.length }; });
    ok(L + '開き直すと前に調べた結果（日付）・入れた候補は出ない・AI は呼ばない', /もう一度調べる/.test(again.go) && again.items === 0 && /調べた結果/.test(again.txt) && /入れられる候補はありません/.test(again.txt) && again.calls === 1, again);
    // 今の値と違えば［書きかえる］
    await p.evaluate(() => { const el = document.querySelector('#md_mainGoods'); el.value = '食品'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.evaluate(() => { const b = document.querySelector('#mdDetailModal .wp-box'); b.querySelector('.wp-go'); });
    await p.evaluate(() => window.statsCloseMasterDetail({ force: true })); await p.waitForTimeout(300);
    // お客様カード
    await p.evaluate(() => window.customerCardOpen && window.customerCardOpen('テスト商事')); await p.waitForTimeout(600);
    const cc = await p.evaluate(() => { const m = document.getElementById('ccdModal'); return m ? { txt: m.textContent, btn: !!m.querySelector('[data-ccd="web"]') } : null; });
    ok(L + 'お客様カードの「マスター」に事業内容・特徴・メイン商材と［🌐］ボタン', !!cc && /事業内容/.test(cc.txt) && /東南アジア/.test(cc.txt) && /特徴・強み/.test(cc.txt) && /ISO/.test(cc.txt) && cc.btn, cc && cc.txt.slice(0, 200));
    if (process.env.SHOT) { await p.evaluate(() => { const s = [...document.querySelectorAll('#ccdModal .ccd-sec h4')].find(h => /マスター/.test(h.textContent)); s && s.scrollIntoView(); }); await p.screenshot({ path: process.env.SHOT.replace(/\.png$/, '-カード.png') }); }
    await p.evaluate(() => document.querySelector('#ccdModal [data-ccd="web"]').click()); await p.waitForTimeout(1500);
    const jump = await p.evaluate(() => { const m = document.getElementById('mdDetailModal'); const t = m && m.querySelector('.mt-tab.is-on'); return { open: !!m, tab: t && t.dataset.mt, box: !!(m && m.querySelector('.wp-box')) }; });
    ok(L + 'カードの［🌐］でマスターの詳細を「会社の詳細」タブで開く', jump.open && jump.tab === 'company' && jump.box, jump);
    ok(L + 'ページのエラーなし', !errs.length, errs);
    await ctx.close();
  }
  {
    // ウェブサイトが空の会社・見つからなかったとき・今の値があるとき
    const { ctx, p, errs } = await open(true, { legacy: {}, role: 'member' });
    await fakeAi(p, { site: '', matched: 'no', matchNote: '同じ名前の会社が複数ある', industry: '', business: '', products: [], features: [], trade: [], logistics: [], location: '', enName: '', sources: [] });
    await p.evaluate(() => window.statsToggleMasterDetail('customer', 'サンプル工業')); await p.waitForTimeout(800);
    const t0 = await p.evaluate(() => document.querySelector('#mdDetailModal .wp-box').textContent);
    ok(L + 'URL が空なら「会社名で公式サイトを探す」と説明', /欄が空なので、会社名で公式サイトを探して/.test(t0), t0);
    await p.evaluate(() => document.querySelector('#mdDetailModal .wp-go').click()); await p.waitForTimeout(900);
    const r = await p.evaluate(() => ({ calls: window.__aiCalls, conf: window.__confirm[0].text, b: document.querySelector('#mdDetailModal .wp-box').innerHTML }));
    ok(L + 'URL が空のまま送る（確認の窓で「別の会社のこともある」）', r.calls[0].site === '' && /別の会社のこともあります/.test(r.conf), r);
    ok(L + '見つからないときは赤い札だけで候補を出さない', /is-no/.test(r.b) && !/wp-item/.test(r.b), r.b);
    await fakeAi(p, Object.assign({}, PROF, { site: 'https://sample.example', matched: 'maybe', location: '大阪府大阪市' }));
    await p.evaluate(() => { const el = document.querySelector('#md_location'); el.value = '大阪府堺市'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.evaluate(() => document.querySelector('#mdDetailModal .wp-go').click()); await p.waitForTimeout(900);
    const m = await p.evaluate(() => { const b = document.querySelector('#mdDetailModal .wp-box'); const it = [...b.querySelectorAll('.wp-item')].find(x => /所在地/.test(x.textContent)); return { maybe: !!b.querySelector('.wp-match.is-maybe'), site: !![...b.querySelectorAll('.wp-what')].find(x => x.textContent === 'ウェブサイト'), btn: it && it.querySelector('button').textContent, cur: it && it.querySelector('.wp-cur').textContent }; });
    ok(L + '「はっきりしない」は黄色の札・空のウェブサイトは候補に出す', m.maybe && m.site, m);
    ok(L + '今の値と違う欄は［書きかえる］（今の値も見せる）', m.btn === '書きかえる' && /堺市/.test(m.cur), m);
    await p.evaluate(() => { const it = [...document.querySelectorAll('#mdDetailModal .wp-item')].find(x => /所在地/.test(x.textContent)); it.querySelector('button').click(); });
    ok(L + '［書きかえる］で置きかわる', (await p.evaluate(() => document.querySelector('#md_location').value)) === '大阪府大阪市', null);
    // 見つからない → 中身は出さない。サブコンには箱を出さない
    await p.evaluate(() => window.statsCloseMasterDetail({ force: true }));
    ok(L + 'ページのエラーなし（2）', !errs.length, errs);
    await ctx.close();
  }
  await b.close(); srv.close();
  out.forEach(l => console.log(l));
  const ng = out.filter(l => l.startsWith('FAIL')).length;
  console.log((ng ? '❌ ' : '✅ ') + (out.length - ng) + '/' + out.length);
  process.exit(ng ? 1 : 0);
})();
