// 📦 進行管理：⛓ 前の作業・後続の作業（作業カード・ops-progress.js setPre／waitingOn／orderByPre）
//   node scripts/design-tests/ops-pre-test.js   （CLASSIC=1／W=390・OUT=画像のパス で作業カードを撮る）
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
      try { localStorage.setItem('fwd.uiMode', 'detail');  } catch (e) {}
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
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      Object.assign(db.quote_presets[0].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '海上（FCL）' });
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
  const names = () => p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-step .opm-step-l')].map(b => b.textContent.replace(/^次/, '')));
  const idx = re => p.evaluate(src => (b => b ? +b.closest('.opm-step').dataset.i : -1)([...document.querySelectorAll('#opmModal .opm-step .opm-step-l')].find(b => new RegExp(src).test(b.textContent))), re.source);
  const idOf = re => p.evaluate(src => { const b = [...document.querySelectorAll('#opmModal .opm-step .opm-step-l')].find(b => new RegExp(src).test(b.textContent)); return b ? b.dataset.id : ''; }, re.source);
  const badge = re => p.evaluate(src => { const b = [...document.querySelectorAll('#opmModal .opm-step')].find(li => new RegExp(src).test(li.querySelector('.opm-step-l').textContent)); const e = b && b.querySelector('.opm-mt.is-pre'); return e ? e.textContent : ''; }, re.source);
  const openCard = async re => { const id = await idOf(re); await p.evaluate(id => { const b = document.querySelector('#opmModal .opm-step-l[data-id="' + id + '"]'); if (!document.querySelector('#opmModal .opm-card[data-step="' + id + '"]')) b.click(); }, id); await p.waitForTimeout(300); };

  // 輸入 FCL のひな形：D/O は A/N・本船入港のあと
  await p.evaluate(() => window.opsOpen('B2')); await p.waitForTimeout(500);
  ok('ひな形で D/O に「⛓ 待ち」の札（A/N・入港）', /待ち/.test(await badge(/D\/O/)) && /到着案内/.test(await badge(/D\/O/)) && /入港/.test(await badge(/D\/O/)), await badge(/D\/O/));
  ok('前の作業が無い作業には札なし', !(await badge(/輸入通関/)));
  // 作業カードの欄
  await openCard(/D\/O/);
  const pre = await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-card .opc-pre')][0].textContent);
  ok('カードに「前の作業」A/N・本船の入港', /前の作業/.test(pre) && /到着案内/.test(pre) && /本船の入港/.test(pre), pre);
  // 前の作業がまだなのに D/O を完了 → 確認
  await p.evaluate(i => document.querySelector('#opmModal .opm-chk[data-i="' + i + '"]').click(), await idx(/D\/O/)); await p.waitForTimeout(400);
  ok('前の作業がまだなら確認を出す', await p.evaluate(() => /前の作業がまだ済んでいません/.test((document.querySelector('.confirm-overlay') || {}).textContent || '')));
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(b => /キャンセル|やめる/.test(b.textContent)); b && b.click(); }); await p.waitForTimeout(400);
  ok('やめると完了にならない', await p.evaluate(() => ![...document.querySelectorAll('#opmModal .opm-step')].find(li => /D\/O/.test(li.textContent)).classList.contains('is-done')));
  // A/N と入港を済ませる → 札が消え、取りかかれるのお知らせ
  await p.evaluate(i => document.querySelector('#opmModal .opm-chk[data-i="' + i + '"]').click(), await idx(/到着案内/)); await p.waitForTimeout(500);
  ok('片方だけ済むと札は入港だけ', /入港/.test(await badge(/D\/O/)) && !/到着案内/.test(await badge(/D\/O/)), await badge(/D\/O/));
  await p.evaluate(i => document.querySelector('#opmModal .opm-chk[data-i="' + i + '"]').click(), await idx(/本船の入港/)); await p.waitForTimeout(500);
  ok('両方済むと札が消える', !(await badge(/D\/O/)));
  ok('「次に取りかかれます」のお知らせ', await p.evaluate(() => /取りかかれます/.test(document.body.textContent)));
  // 後続の作業を足す：輸入通関 → 書類の受領 の後続に
  await openCard(/書類の受領/);
  const docI = await idx(/書類の受領/), cusId = await idOf(/輸入通関/);
  await setv('#opmModal .opc-suc-add[data-i="' + docI + '"]', cusId); await p.waitForTimeout(500);
  ok('後続を足すと、輸入通関に「待ち：書類の受領」', /書類の受領/.test(await badge(/輸入通関/)), await badge(/輸入通関/));
  // ぐるぐる回る組み合わせは選べない
  await openCard(/輸入通関/);
  const cusI = await idx(/輸入通関/), docId = await idOf(/書類の受領/);
  if (process.env.OUT) await p.locator('#opmModal .opm-card').first().screenshot({ path: process.env.OUT });
  ok('後続に「書類の受領」は選べない（ぐるぐる回るため）', !(await p.evaluate(([i, id]) => { const s = document.querySelector('#opmModal .opc-suc-add[data-i="' + i + '"]'); return s && [...s.options].some(o => o.value === id); }, [cusI, docId])));
  // 並び：請求書の発行（最後）の前の作業に「配送」…ではなく、先頭の作業を後ろの作業の後に → 並びが変わる
  const firstId = await idOf(/本船の入港/);
  const lastI = await idx(/空コンテナの返却/);
  await openCard(/本船の入港/);
  const inI = await idx(/本船の入港/), retId = await idOf(/空コンテナの返却/);
  await setv('#opmModal .opc-pre-add[data-i="' + inI + '"]', retId); await p.waitForTimeout(500);
  const nm = await names();
  ok('前の作業の後ろへ並び替わる', nm.findIndex(n => /本船の入港/.test(n)) > nm.findIndex(n => /空コンテナの返却/.test(n)), nm);
  // 外す
  await p.evaluate(() => { const b = [...document.querySelectorAll('#opmModal .opm-card .opc-pre [data-opm="predel"]')][0]; b && b.click(); }); await p.waitForTimeout(500);
  const sv = await p.evaluate(() => { const r = window.__db.quote_presets.find(x => x.id === 'B2'); return JSON.parse(r.data.fields['qf-ops']); });
  ok('外すと保存からも消える', !(sv.s.find(s => s.id === firstId).pre || []).length, sv.s.find(s => s.id === firstId));
  ok('保存に pre が残る（D/O）', (sv.s.find(s => /D\/O/.test(s.l)).pre || []).length === 2);
  // 削除した作業は、ほかの作業の pre からも消える
  await p.evaluate(() => { const li = [...document.querySelectorAll('#opmModal .opm-step')].find(li => /書類の受領/.test(li.textContent)); li.querySelector('[data-opm="del"]').click(); }); await p.waitForTimeout(300);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(b => /消す/.test(b.textContent)); b && b.click(); }); await p.waitForTimeout(500);
  const sv2 = await p.evaluate(() => { const r = window.__db.quote_presets.find(x => x.id === 'B2'); return JSON.parse(r.data.fields['qf-ops']); });
  ok('作業を消すと、ほかの作業の前の作業からも外れる', !(sv2.s.find(s => /輸入通関/.test(s.l)).pre || []).length);
  // 片方だけ日付があるとき、つないだ日付の無い作業を同じ日にする（2026-12）
  const dueOf = async re => (await p.evaluate(() => JSON.parse(window.__db.quote_presets.find(x => x.id === 'B2').data.fields['qf-ops']))).s.find(s => re.test(s.l)).due || '';
  const setDueOf = async (re, v) => { const i = await idx(re); await setv('#opmModal .opm-due[data-i="' + i + '"]', v); await p.waitForTimeout(400); };
  await setDueOf(/配送/, '2026-12-20');
  ok('（前提）請求書は日付なし', !(await dueOf(/請求/)));
  await openCard(/配送/);
  await setv('#opmModal .opc-pre-add[data-i="' + (await idx(/配送/)) + '"]', await idOf(/請求/)); await p.waitForTimeout(500);
  ok('日付の無い前の作業は、紐付け元と同じ日になる', (await dueOf(/請求/)) === '2026-12-20', await dueOf(/請求/));
  ok('お知らせが出る', await p.evaluate(() => /期限を 12\/20 にしました/.test(document.body.textContent)));
  await setv('#opmModal .opc-pre-add[data-i="' + (await idx(/配送/)) + '"]', ''); await p.waitForTimeout(200);
  // 後続：日付の無い作業を、日付のある作業の後続にする
  ok('（前提）輸入通関は日付なし', !(await dueOf(/輸入通関/)));
  await openCard(/^(次)?配送$/);
  await setv('#opmModal .opc-suc-add[data-i="' + (await idx(/配送/)) + '"]', await idOf(/輸入通関/)); await p.waitForTimeout(500);
  ok('日付の無い後続の作業は、紐付け元と同じ日になる', (await dueOf(/輸入通関/)) === '2026-12-20', await dueOf(/輸入通関/));
  // 紐付け元に日付が無く、相手にあるとき → 紐付け元が相手の日付になる
  await setDueOf(/D\/O/, '2026-12-10');
  const eI = await idx(/空コンテナの返却/);
  ok('（前提）空コンテナの返却は日付なし', !(await dueOf(/空コンテナの返却/)));
  await openCard(/空コンテナの返却/);
  await setv('#opmModal .opc-pre-add[data-i="' + (await idx(/空コンテナの返却/)) + '"]', await idOf(/D\/O/)); await p.waitForTimeout(500);
  ok('紐付け元に日付が無ければ、相手の日付（以降）になる', (await dueOf(/空コンテナの返却/)) === '2026-12-10', await dueOf(/空コンテナの返却/));
  ok('相手の日付は変わらない', (await dueOf(/D\/O/)) === '2026-12-10');
  // 選択肢に無い作業は、その場で作ってつなぐ
  await openCard(/配送/);
  const nBefore = (await names()).length;
  await setv('#opmModal .opc-pre-add[data-i="' + (await idx(/配送/)) + '"]', '__new'); await p.waitForTimeout(300);
  ok('「＋ 新しい作業を作って入れる…」で名前の欄が出る', await p.evaluate(() => !!document.querySelector('#opmModal .opc-pre-new')));
  await p.evaluate(() => { const n = document.querySelector('#opmModal .opc-pre-new'); n.value = '配送業者の手配'; n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }); await p.waitForTimeout(600);
  const svN = await p.evaluate(() => JSON.parse(window.__db.quote_presets.find(x => x.id === 'B2').data.fields['qf-ops']));
  const nw = svN.s.find(s => s.l === '配送業者の手配'), hs = svN.s.find(s => /配送/.test(s.l) && s.l !== '配送業者の手配');
  ok('新しい作業が足され、前の作業としてつながる', (await names()).length === nBefore + 1 && !!nw && (hs.pre || []).includes(nw.id), { nw, hs });
  ok('新しい作業は相手の日付（以前）と同じ日になる', nw && nw.due === hs.due && !!nw.due, nw);
  ok('新しい作業は前に並ぶ', (await idx(/配送業者の手配/)) < (await idx(/^(次)?配送$/)));
  await openCard(/^(次)?配送$/);
  await setv('#opmModal .opc-suc-add[data-i="' + (await idx(/^(次)?配送$/)) + '"]', '__new'); await p.waitForTimeout(300);
  await p.evaluate(() => { const n = document.querySelector('#opmModal .opc-pre-new'); n.value = '受領書の回収'; document.querySelector('#opmModal [data-opm="prenew"]').click(); }); await p.waitForTimeout(600);
  const svS = await p.evaluate(() => JSON.parse(window.__db.quote_presets.find(x => x.id === 'B2').data.fields['qf-ops']));
  const ns2 = svS.s.find(s => s.l === '受領書の回収');
  ok('後続も同じく、作ってつなぐ（新しい作業の前の作業に元の作業）', !!ns2 && (ns2.pre || []).length === 1, ns2);
  await setv('#opmModal .opc-pre-add[data-i="' + (await idx(/^(次)?配送$/)) + '"]', '__new'); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('#opmModal .opc-pre-new').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))); await p.waitForTimeout(300);
  ok('Esc で名前の欄だけ閉じる（チェックリストは開いたまま）', await p.evaluate(() => !document.querySelector('#opmModal .opc-pre-new') && !document.getElementById('opmModal').hidden), await p.evaluate(() => [!!document.querySelector('#opmModal .opc-pre-new'), document.getElementById('opmModal').hidden]));
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();
  await b.close(); srv.close();
  console.log(fails ? fails + ' 件 FAIL' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
