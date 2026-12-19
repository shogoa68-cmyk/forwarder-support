// マスターを見積とメールから育てる（js/master-grow.js）：マスター詳細の「💡 埋められる候補」の試験。
// 偽の Supabase（master-twin-test.js と同じ作り）。実サーバーには接続しない。
//   node scripts/design-tests/master-grow-test.js（THEME=1 で Industry・W=390 でスマホ幅）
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
  const F = (o) => Object.assign({ 'cond-direction': 'export', 'cond-mode': '海上（FCL）', 'cond-incoterms': 'FOB（本船渡し）' }, o);
  const row = (cat, sv, nm) => ({ _type: 'data', cells: [false, cat, sv, true, nm || '品名', '1', 'BL'] });
  const seed = {
    master_votes: [
      { field: 'customer', value: 'テスト商事', voter_email: ME },
      { field: 'sv', value: 'テスト通関', voter_email: ME },
      { field: 'sv', value: 'ABCライン', voter_email: ME },
    ],
    synonym_groups: [{ id: 'g1', field: 'customer', canonical: 'テスト商事', aliases: ['テスト商事株式会社'] }],
    master_details: [
      { field: 'customer', value: 'テスト商事', details: { contacts: [{ name: '山田 太郎', email: 'yamada@test-shoji.co.jp' }], location: '' } },
      { field: 'sv', value: 'ABCライン', details: { svTypes: ['FCL CARRIER'], areas: ['SEA'] } },
    ],
    alias_rules: [],
    quote_presets: [
      { id: 'q1', name: 'A', customer: 'テスト商事', person: '鈴木様', pod: 'HAIPHONG', transport_mode: '海上（FCL）', updated_at: '2026-12-01T00:00:00Z',
        data: { fields: F({ 'cond-cargo': '自動車部品' }), rows: [row('customs-export', 'テスト通関'), row('ocean', 'ABCライン'), row('ocean', 'テスト通関')] } },
      { id: 'q2', name: 'B', customer: 'テスト商事株式会社', person: '鈴木', pod: 'HO CHI MINH', transport_mode: '海上（FCL）', updated_at: '2026-12-02T00:00:00Z',
        data: { fields: F({ 'cond-cargo': '自動車部品' }), rows: [row('customs-export', 'テスト通関'), row('ocean', 'ABCライン')] } },
      { id: 'q3', name: 'C', customer: 'テスト商事', person: '山田 太郎', pod: 'LOS ANGELES', transport_mode: '海上（FCL）', updated_at: '2026-12-03T00:00:00Z',
        data: { fields: F({ 'cond-cargo': '金型' }), rows: [row('ocean', 'ABCライン')] } },
      { id: 'q4', name: 'D', customer: '別の会社', person: '田中', pod: 'BUSAN', data: { fields: F({}), rows: [] } },
    ],
    ops_chat: [
      { id: 'm1', kind: 'mail', created_at: '2026-12-10T01:00:00Z', mail: { from: 'yamada@test-shoji.co.jp', name: '山田 太郎' },
        body: 'お世話になっております。\n見積をお願いします。\n\n--\nテスト商事株式会社\n海外営業部 課長\n山田 太郎\nTEL: 03-1234-5678\nE-mail: yamada@test-shoji.co.jp\n〒100-0001 東京都千代田区千代田1-1 テストビル5F\nhttps://www.test-shoji.co.jp' },
      { id: 'm2', kind: 'mail', created_at: '2026-12-11T01:00:00Z', mail: { from: 'sato@test-shoji.co.jp', name: '佐藤 花子' },
        body: '承知しました。\n\n━━━━━━━━\nテスト商事株式会社\n物流課\n佐藤 花子\nTEL: 03-1234-9999\n━━━━━━━━' },
      { id: 'm3', kind: 'mail', created_at: '2026-12-11T02:00:00Z', mail: { from: 'x@gmail.com', name: '他人' }, body: 'hello\n--\nTEL: 090-0000-0000' },
    ],
  };
  const legacy = {};

  // opts.approval：申請テーブル（master_requests）を用意する＝承認制、opts.role：get_my_role() の結果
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

  const L = '[育てる] ';
  {
    const { ctx, p, errs } = await open(true, { legacy: {}, role: 'admin' });
    const cs = await p.evaluate(async () => (await window.mgCandidates('customer', 'テスト商事')).map(c => ({ kind: c.kind, key: c.key, label: c.label, value: c.value, text: c.text, id: c.id, src: c.src, fill: c.fill, contact: c.contact })));
    const find = (f) => cs.find(f);
    ok(L + '見積の「ご担当者」から担当者の候補（別名の案件も数える・様は外す）', !!find(c => c.kind === 'contact' && c.contact.name === '鈴木' && /見積 2件/.test(c.src)), cs);
    ok(L + '登録済みの担当者は見積から出さない', !find(c => c.kind === 'contact' && c.contact.name === '山田 太郎'), cs);
    ok(L + 'メイン商材＝よく出る貨物', !!find(c => c.key === 'mainGoods' && /^自動車部品/.test(c.value)), cs);
    ok(L + '仕向国＝輸出の POD の国', !!find(c => c.key === 'destCountry' && /ベトナム/.test(c.value) && /アメリカ|米国/.test(c.value)), cs);
    ok(L + '傾向（輸出・FCL・FOB）', !!find(c => c.key === 'tendency' && /輸出が中心/.test(c.value) && /海上 FCL が中心/.test(c.value) && /FOB/.test(c.value)), cs);
    ok(L + '署名から登録済みの担当者の空欄（電話・部署・役職）', !!find(c => c.kind === 'contactFill' && c.fill.phone === '03-1234-5678' && c.fill.title), cs);
    ok(L + '同じドメインの新しい人を担当者に追加', !!find(c => c.kind === 'contact' && c.contact.email === 'sato@test-shoji.co.jp' && c.contact.phone === '03-1234-9999'), cs);
    ok(L + 'gmail など他人のメールは拾わない', !cs.some(c => JSON.stringify(c).includes('090-0000-0000')), cs);
    ok(L + '会社の住所・ウェブサイトを署名から', !!find(c => c.key === 'location' && /千代田区/.test(c.value)) && !!find(c => c.key === 'website' && /test-shoji/.test(c.value)), cs);

    const sv = await p.evaluate(async () => (await window.mgCandidates('sv', 'テスト通関')).map(c => ({ kind: c.kind, value: c.value })));
    ok(L + 'サブコン：明細のカテゴリから種別（通関業者・FCL CARRIER）', sv.some(c => c.kind === 'tag' && c.value === '通関業者') && sv.some(c => c.kind === 'tag' && c.value === 'FCL CARRIER'), sv);
    ok(L + 'サブコン：船会社の役の相手の国を得意エリアに', sv.some(c => c.kind === 'area' && c.value === 'VN'), sv);
    const abc = await p.evaluate(async () => (await window.mgCandidates('sv', 'ABCライン')).map(c => ({ kind: c.kind, value: c.value })));
    ok(L + '登録済みの種別・カバー済みのエリア（東南アジア）は出さない', !abc.some(c => c.value === 'FCL CARRIER' || c.value === 'VN') && abc.some(c => c.value === 'US'), abc);

    // 画面：詳細を開くと候補の箱
    await p.evaluate(() => window.statsToggleMasterDetail('customer', 'テスト商事')); await p.waitForTimeout(1200);
    if (process.env.W && +process.env.W <= 600) {
      const closed = await p.evaluate(() => !document.querySelector('#mdDetailModal .mg-item') && /埋められる候補/.test(document.querySelector('#mdDetailModal .mg-box').textContent));
      ok(L + 'スマホは畳んで始める（件数だけ）', closed, null);
      if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT.replace(/\.png$/, '-畳んだ.png') });
      await p.evaluate(() => document.querySelector('#mdDetailModal .mg-toggle').click());
    }
    const box = await p.evaluate(() => { const b = document.querySelector('#mdDetailModal .mg-box'); return b ? { n: b.querySelectorAll('.mg-item').length, txt: b.textContent, first: b.parentElement.firstElementChild === b && b.parentElement.classList.contains('master-detail-form') } : null; });
    ok(L + '詳細の上に「💡 埋められる候補」の箱（いちばん上）', !!box && box.n >= 6 && /埋められる候補/.test(box.txt) && box.first, box);
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT, fullPage: false });
    // 入れる：メイン商材
    const r1 = await p.evaluate(() => { const it = [...document.querySelectorAll('#mdDetailModal .mg-item')].find(x => /メイン商材/.test(x.textContent)); it.querySelector('.mg-add').click(); return document.querySelector('#md_mainGoods').value; });
    ok(L + '［入れる］で入力欄に入る（保存はまだ）', /^自動車部品/.test(r1) && !(await p.evaluate(() => (window.__db.master_details.find(r => r.value === 'テスト商事').details.mainGoods))), r1);
    const dirty = await p.evaluate(() => { const d = document.querySelector('#mdDetailModal .mt-dirty'); return d && !d.hidden; });
    ok(L + '入れたら「編集中（未保存）」', dirty, dirty);
    // 入れる：担当者の空欄
    const r2 = await p.evaluate(() => { const it = [...document.querySelectorAll('#mdDetailModal .mg-item')].find(x => /空欄を埋める/.test(x.textContent)); it.querySelector('.mg-add').click();
      const row = [...document.querySelectorAll('#md_contacts .md-contact-row')].find(r => r.querySelector('.md-contact-email').value === 'yamada@test-shoji.co.jp'); return { phone: row.querySelector('.md-contact-phone').value, name: row.querySelector('.md-contact-name').value }; });
    ok(L + '担当者の空欄だけ埋める（氏名はそのまま）', r2.phone === '03-1234-5678' && r2.name === '山田 太郎', r2);
    // 入れる：新しい担当者
    const r3 = await p.evaluate(() => { const it = [...document.querySelectorAll('#mdDetailModal .mg-item')].find(x => /sato@/.test(x.textContent)); it.querySelector('.mg-add').click();
      return [...document.querySelectorAll('#md_contacts .md-contact-email')].map(i => i.value); });
    ok(L + '新しい担当者の行が増える', r3.includes('sato@test-shoji.co.jp'), r3);
    // いらない：傾向 → チームで覚える
    await p.evaluate(() => { const it = [...document.querySelectorAll('#mdDetailModal .mg-item')].find(x => /傾向/.test(x.textContent)); it.querySelector('.mg-skip').click(); }); await p.waitForTimeout(500);
    const sk = await p.evaluate(() => (window.__db.master_details.find(r => r.value === 'テスト商事').details.growSkip || []));
    ok(L + '［いらない］は details.growSkip に残る', sk.includes('f|tendency'), sk);
    // 保存 → 入れた値が保存され、growSkip も消えない
    await p.evaluate(() => window.statsSaveMasterDetail('customer', 'テスト商事')); await p.waitForTimeout(800);
    const saved = await p.evaluate(() => window.__db.master_details.find(r => r.value === 'テスト商事').details);
    ok(L + '［保存］で入れた値が残る（growSkip も引き継ぐ）', /^自動車部品/.test(saved.mainGoods) && (saved.contacts || []).some(c => c.email === 'sato@test-shoji.co.jp') && (saved.growSkip || []).includes('f|tendency'), saved);
    // もう一度開くと、入れた・いらないの候補は出ない
    await p.evaluate(() => window.mgReset()); await p.evaluate(() => window.statsToggleMasterDetail('customer', 'テスト商事')); await p.waitForTimeout(1200);
    const again = await p.evaluate(() => [...document.querySelectorAll('#mdDetailModal .mg-item')].map(x => x.textContent));
    ok(L + '開き直すと、入れたもの・いらないものは出ない', !again.some(t => /メイン商材|傾向|sato@/.test(t)), again);
    // すべて入れる（サブコン）
    await p.evaluate(() => { window.statsCloseMasterDetail({ force: true }); }); await p.waitForTimeout(200);
    await p.evaluate(() => window.statsToggleMasterDetail('sv', 'テスト通関')); await p.waitForTimeout(1200);
    await p.evaluate(() => { if (!document.querySelector('#mdDetailModal .mg-all')) document.querySelector('#mdDetailModal .mg-toggle').click(); });
    const all = await p.evaluate(() => { const b = document.querySelector('#mdDetailModal .mg-all'); b && b.click();
      return { types: [...document.querySelectorAll('#md_svTypes .stats-md-tag-chip')].map(c => c.childNodes[0].textContent.trim()), areas: [...document.querySelectorAll('#md_areas .stats-md-area-chip')].map(c => c.dataset.area), box: !!document.querySelector('#mdDetailModal .mg-box') }; });
    ok(L + '［すべて入れる］で種別・エリアが入り、箱が消える', all.types.includes('通関業者') && all.areas.includes('VN') && !all.box, all);
    // 候補の無い会社は箱を出さない
    await p.evaluate(() => { window.statsCloseMasterDetail({ force: true }); }); await p.waitForTimeout(200);
    await p.evaluate(() => window.statsToggleMasterDetail('customer', '候補なし商店')); await p.waitForTimeout(1200);
    ok(L + '候補が無ければ箱を出さない', !(await p.evaluate(() => !!document.querySelector('#mdDetailModal .mg-box'))), null);
    ok(L + 'ページのエラーなし', !errs.length, errs);
    await ctx.close();
  }
  console.log(out.join('\n'));
  const fail = out.filter(x => x.startsWith('FAIL')).length;
  console.log(`\n${out.length - fail} / ${out.length} PASS`);
  await b.close(); srv.close();
  process.exit(fail ? 1 : 0);
})();
