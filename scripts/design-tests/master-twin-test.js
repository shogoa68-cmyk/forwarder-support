// お客様とサブコンを兼ねる会社（master-twin.js）：2 つの登録を「同じ会社」でつなぐ・印・登録の写し・差出人の判定の試験。
// 偽の Supabase（master-cloud-test.js と同じ作り）。実サーバーには接続しない。
//   node scripts/design-tests/master-twin-test.js（THEME=1 で Industry）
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
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?editor=v1`;  // 旧画面前提の試験（自動テストの既定が新画面になったため）
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const out = [];
  const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));

  // クラウド（偽）の初期データ
  const ME = 's@example.com';
  const seed = {
    master_votes: [
      { field: 'carrier', value: 'ONE', voter_email: ME }, { field: 'nm', value: 'THC', voter_email: ME },
      { field: 'nm', value: '海上運賃', voter_email: ME }, { field: 'port', value: 'Yokohama', voter_email: ME },
      { field: 'sv', value: 'テスト運送', voter_email: ME },
    ],
    synonym_groups: [
      { id: 'g1', field: 'carrier', canonical: 'ONE', aliases: ['Ocean Network Express'] },
      { id: 'g2', field: 'nm', canonical: 'THC', aliases: ['Terminal Handling Charge', 'ターミナルハンドリングチャージ'] },
      { id: 'g3', field: 'port', canonical: 'Yokohama', aliases: ['横浜'] },
    ],
    master_details: [{ field: 'nm', value: 'THC', details: { defaultUnit: 'CNTR', defaultCat: 'export-local', enName: 'Terminal Handling Charge' } }],
    alias_rules: [{ id: 'r1', field: 'nm', from_value: 'O/F', to_value: '海上運賃' }],
  };
  // このブラウザにだけ残っている古いデータ（移行の対象）
  const legacy = {
    masterCandidates_v1: [{ field: 'nm', value: 'ローカル品名', votes: 1 }, { field: 'nm', value: 'THC', votes: 1 }],
    synonymGroups_v1: [{ id: 'l1', field: 'sv', canonical: 'ローカル運送', aliases: ['ﾛｰｶﾙ運送'] }],
    unitAlias_v1: [{ id: 'u1', canonical: 'CONTAINER', aliases: ['CNTR'] }],
    masterDetails_v1: [{ field: 'nm', value: 'ローカル品名', details: { defaultUnit: 'B/L' } }],
    aliasRules_v1: [{ id: 'l2', field: 'port', from_value: 'YKH', to_value: 'Yokohama' }],
    abbrevPairs_v1: [{ id: 'l3', field: 'carrier', abbrev: 'NTL', full: 'NAIGAI TRANS LINES' }],
    statsExclusions_v1: [{ field: 'nm', value: 'ローカル除外', created_at: '2026-01-01T00:00:00Z' }],
  };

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

  const L = '[兼ねる会社] ';
  {
    const { ctx, p, errs } = await open(true, { legacy: {} });
    await p.evaluate(async () => {
      const V = (f, v) => window.__db.master_votes.push({ field: f, value: v, voter_email: 's@example.com' });
      V('customer', 'ABC物流株式会社'); V('sv', 'ABC物流'); V('customer', 'DEF商事'); V('sv', '同名運輸'); V('customer', '同名運輸');
      window.__db.master_details.push({ field: 'customer', value: 'ABC物流株式会社', details: { contacts: [{ name: '山田', email: 'yamada@abc.co.jp' }] } });
      window.__db.master_details.push({ field: 'sv', value: 'ABC物流', details: { contacts: [{ name: '佐藤', email: 'sato@abc.co.jp' }], location: '東京都港区1-2-3' } });
      window.__db.master_details.push({ field: 'customer', value: 'DEF商事', details: { furigana: 'でぃーいーえふしょうじ', location: '大阪市北区', contacts: [{ name: '山本', email: 'yamamoto@def.jp', dept: '物流部' }] } });
      await statsLoadMasterCache(); await mdLoadCloud();
      window.__toasts = []; const t0 = window.quoteShowToast; window.quoteShowToast = function (m) { window.__toasts.push(String(m)); return t0 && t0.apply(this, arguments); };
    });
    await p.evaluate(() => { switchCategory('master', document.querySelector('[onclick*="switchCategory(\'master"]')); }); await p.waitForTimeout(1000);
    await p.evaluate(() => statsMasterSetFilter('customer')); await p.waitForTimeout(300);
    const chip = n => p.evaluate(v => { const c = document.querySelector('#statsPane-master tr[data-mvalue="' + v + '"] .stats-md-both'); return c ? c.textContent.trim() : ''; }, n);
    const geo = () => p.evaluate(() => { const m = document.querySelector('#masterNewModal, #mdDetailModal'); const i = m.querySelector('#md_twin'), w = i.closest('.master-detail-twin'), f = m.querySelector('#md_furigana'); const r = i.getBoundingClientRect(), wr = w.getBoundingClientRect(), fr = f.getBoundingClientRect(); return { h: r.height, ww: wr.width, fw: w.parentElement.getBoundingClientRect().width, furiH: fr.height }; });
    const det = (f, v) => p.evaluate(([f, v]) => ((window.__db.master_details.find(r => r.field === f && r.value === v) || {}).details) || null, [f, v]);
    ok(L + 'つなぐ前：名前が違う会社には印が出ない／同じ名前なら「サブコンにも登録」', (await chip('ABC物流株式会社')) === '' && (await chip('同名運輸')).includes('サブコンにも登録'));
    // 詳細の欄
    await p.evaluate(() => statsToggleMasterDetail('customer', 'ABC物流株式会社')); await p.waitForTimeout(400);
    ok(L + 'お客様の詳細に「同じ会社（サブコンとしての登録）」の欄（基本情報の中）', await p.evaluate(() => { const i = document.querySelector('#mdDetailModal #md_twin'); return !!i && !!i.closest('.mt-basic') && /サブコンとしての登録/.test(i.closest('.master-detail-twin').textContent); }));
    ok(L + '候補にサブコンのマスター名が出る', await p.evaluate(() => [...document.querySelectorAll('#md_twin_list option')].some(o => o.value === 'ABC物流')));
    ok(L + 'つないでいないときは［＋ サブコンにも登録］', await p.evaluate(() => /サブコンにも登録/.test((document.querySelector('#mdDetailModal .mtw-create') || {}).textContent || '')));
    // マスターに無い名前は止める
    await p.fill('#md_twin', 'ない会社'); await p.evaluate(() => statsSaveMasterDetail('customer', 'ABC物流株式会社')); await p.waitForTimeout(400);
    ok(L + 'マスターに無い名前ではつながない（注意を出して保存しない）', !(await det('customer', 'ABC物流株式会社')).twin && await p.evaluate(() => window.__toasts.some(t => /サブコンのマスターにありません/.test(t))) && await p.evaluate(() => !!document.getElementById('mdDetailModal')));
    // つなぐ
    await p.fill('#md_twin', 'ABC物流'); await p.evaluate(() => statsSaveMasterDetail('customer', 'ABC物流株式会社')); await p.waitForTimeout(600);
    const dc = await det('customer', 'ABC物流株式会社'), ds = await det('sv', 'ABC物流');
    ok(L + '保存すると両方の登録につなぎ先が入る（担当者などは消えない）', dc.twin === 'ABC物流' && ds.twin === 'ABC物流株式会社' && ds.location === '東京都港区1-2-3' && (ds.contacts || []).length === 1 && (dc.contacts || []).length === 1, { dc, ds });
    await p.waitForTimeout(300);
    ok(L + 'お客様側の印「サブコンとしても：ABC物流」', (await chip('ABC物流株式会社')).includes('サブコンとしても：ABC物流'));
    ok(L + 'mdTwinOf：両方向・同じ名前・無いとき', await p.evaluate(() => mdTwinOf('customer', 'ABC物流株式会社') === 'ABC物流' && mdTwinOf('sv', 'ABC物流') === 'ABC物流株式会社' && mdTwinOf('sv', '同名運輸') === '同名運輸' && mdTwinOf('customer', 'DEF商事') === ''));
    await p.evaluate(() => statsMasterSetFilter('sv')); await p.waitForTimeout(300);
    ok(L + 'サブコン側の印「お客様としても：ABC物流株式会社」', (await chip('ABC物流')).includes('お客様としても：ABC物流株式会社'));
    await p.evaluate(() => statsToggleMasterDetail('sv', 'ABC物流')); await p.waitForTimeout(400);
    { const g = await geo(); ok(L + '詳細：同じ会社の欄は 1 行の高さで、幅いっぱいの段', g.h < 48 && g.ww > g.fw * 0.9, g); }
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'detail-sv.png') });
    ok(L + 'サブコンの詳細：欄にお客様の名前・お客様側の担当者が見える', await p.evaluate(() => document.querySelector('#md_twin').value === 'ABC物流株式会社' && /山田 様/.test(document.querySelector('#mdDetailModal .mtw-info').textContent) && /yamada@abc\.co\.jp/.test(document.querySelector('#mdDetailModal .mtw-info').textContent)));
    await p.evaluate(() => document.querySelector('#mdDetailModal .mtw-open').click()); await p.waitForTimeout(1200);
    ok(L + '［開く ›］でお客様の登録の詳細へ移る', await p.evaluate(() => /お客様/.test((document.querySelector('#mdDetailModal h3') || {}).textContent || '') && /ABC物流株式会社/.test(document.querySelector('#mdDetailModal h3').textContent)));
    await p.evaluate(() => statsCloseMasterDetail({ force: true }));
    // つなぎを外す
    await p.evaluate(() => statsToggleMasterDetail('customer', 'ABC物流株式会社')); await p.waitForTimeout(400);
    await p.fill('#md_twin', ''); await p.evaluate(() => statsSaveMasterDetail('customer', 'ABC物流株式会社')); await p.waitForTimeout(600);
    ok(L + '外すと相手の側のつなぎも消える', !(await det('customer', 'ABC物流株式会社')).twin && !(await det('sv', 'ABC物流')).twin && (await det('sv', 'ABC物流')).location === '東京都港区1-2-3');
    // ［＋ サブコンにも登録］
    await p.evaluate(() => statsToggleMasterDetail('customer', 'DEF商事')); await p.waitForTimeout(400);
    await p.evaluate(() => document.querySelector('#mdDetailModal .mtw-create').click()); await p.waitForTimeout(500);
    ok(L + '［＋ サブコンにも登録］で登録画面（種別サブコン・名前・担当者・住所・つなぎ先を写した状態）', await p.evaluate(() => {
      const m = document.getElementById('masterNewModal'); if (!m || document.getElementById('mdDetailModal')) return false;
      return m.querySelector('#masterNewField').value === 'sv' && m.querySelector('#masterNewValue').value === 'DEF商事' && m.querySelector('.md-contact-name').value === '山本' && m.querySelector('.md-contact-dept').value === '物流部' && m.querySelector('#md_location').value === '大阪市北区' && m.querySelector('#md_twin').value === 'DEF商事';
    }));
    // 崩れの再発防止（2026-12）：欄が縦に伸びず、1 行をまるごと使う（ふりがな・英語名称の並びを押し下げない）
    { const g = await geo(); ok(L + '登録画面：同じ会社の欄は 1 行の高さで、幅いっぱいの段', g.h < 48 && g.ww > g.fw * 0.9 && g.furiH < 48, g); }
    if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'register-sv.png') });
    await p.evaluate(() => statsMasterAddCanonical()); await p.waitForTimeout(900);
    const ns = await det('sv', 'DEF商事'), nc = await det('customer', 'DEF商事');
    ok(L + '登録すると、サブコンができて担当者が写り、お客様の側にもつなぎが入る', await p.evaluate(() => window.__db.master_votes.some(v => v.field === 'sv' && v.value === 'DEF商事') || (window.__db.synonym_groups || []).some(g => g.field === 'sv' && g.canonical === 'DEF商事')) && ns && ns.twin === 'DEF商事' && (ns.contacts || [])[0] && ns.contacts[0].email === 'yamamoto@def.jp' && nc.twin === 'DEF商事' && nc.furigana, { ns, nc });
    // すでに別の会社とつながっている相手は選べない
    await p.evaluate(() => statsToggleMasterDetail('customer', 'ABC物流株式会社')); await p.waitForTimeout(400);
    await p.fill('#md_twin', 'DEF商事'); await p.evaluate(() => statsSaveMasterDetail('customer', 'ABC物流株式会社')); await p.waitForTimeout(400);
    ok(L + 'ほかの会社とつながっているサブコンは選べない', !(await det('customer', 'ABC物流株式会社')).twin && (await det('sv', 'DEF商事')).twin === 'DEF商事' && await p.evaluate(() => window.__toasts.some(t => /すでにお客様「DEF商事」とつながっています/.test(t))));
    await p.evaluate(() => statsCloseMasterDetail({ force: true }));
    // 差出人の判定（画面の表から）：同じアドレスでも、案件に入っている役で
    ok(L + '差出人：担当者がお客様の側だけでも、案件にサブコンとして入っていればサブコン', await p.evaluate(() => {
      OpsSender.reset(); const idx = OpsSender.current();
      const a = OpsSender.who({ from: 'yamamoto@def.jp' }, idx, { cust: ['別のお客様'], sv: ['DEF商事'] });
      const b = OpsSender.who({ from: 'yamamoto@def.jp' }, idx, { cust: ['DEF商事'], sv: [] });
      const c = OpsSender.who({ from: 'yamamoto@def.jp' }, idx, {});
      window.__r = [a, b, c].map(x => x.field + ':' + x.company + ':' + x.inCase);
      return a.field === 'sv' && a.company === 'DEF商事' && a.inCase === true && b.field === 'customer' && c.field === 'customer';   // 案件が分からないときは先に見つかった登録（お客様）
    }), await p.evaluate(() => window.__r));
    ok(L + 'JS エラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  // 差出人の判定（純粋な関数）
  {
    const S = require(path.join(root, 'フォワーダー支援/js/quote/ops-sender.js'));
    const idx = S.build({ masters: {
      customer: [{ value: 'C社', details: { twin: 'C運送', contacts: [{ name: 'A', email: 'a@c.jp' }] } }, { value: '同名', details: { contacts: [{ name: 'D', email: 'd@dou.jp' }] } }],
      sv: [{ value: 'C運送', details: { twin: 'C社' } }, { value: '同名', details: {} }],
    } });
    const w = (from, ctx) => S.who({ from }, idx, ctx || {});
    ok(L + '[sender] 案件にサブコンとして入っていればサブコン（担当者はお客様側だけ）', w('a@c.jp', { cust: ['X'], sv: ['C運送'] }).field === 'sv' && w('a@c.jp', { cust: ['X'], sv: ['C運送'] }).company === 'C運送');
    ok(L + '[sender] お客様として入っていればお客様／分からないときは本来の登録', w('a@c.jp', { cust: ['C社'] }).field === 'customer' && w('a@c.jp').field === 'customer');
    ok(L + '[sender] 同じ名前で両方に登録した会社もつなぐ', w('d@dou.jp', { sv: ['同名'] }).field === 'sv');
    ok(L + '[sender] ドメインだけ一致でも案件の役で', w('zz@c.jp', { sv: ['C運送'] }).field === 'sv' && w('zz@c.jp', { cust: ['C社'] }).field === 'customer');
    const plain = S.build({ masters: { customer: [{ value: 'P', details: { contacts: [{ email: 'p@p.jp' }] } }], sv: [] } });
    ok(L + '[sender] つながりの無い会社は今までどおり', S.who({ from: 'p@p.jp' }, plain, { sv: ['P'] }).field === 'customer');
  }

  console.log(out.join('\n'));
  console.log(out.some(l => l.startsWith('FAIL')) ? 'NG' : 'OK');
  await b.close(); srv.close();
  process.exit(out.some(l => l.startsWith('FAIL')) ? 1 : 0);
})();
