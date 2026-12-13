// 📦 進行管理：🗺 マイルストーン（日付のある作業・締め切りを日付の順につないだサブ画面・ops-progress.js msOpen）
//   node scripts/design-tests/ops-milestone-test.js   （CLASSIC=1／W=390・OUT=画像のパス で画面を撮る）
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
  const idx = re => p.evaluate(src => (b => b ? +b.closest('.opm-step').dataset.i : -1)([...document.querySelectorAll('#opmModal .opm-step .opm-step-l')].find(b => new RegExp(src).test(b.textContent))), re.source);
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  // Design 61 段階 2：マイルストーンの線・締め切りのチップの帯は、右の列の「📅 予定」の箱にまとめた（⤢ 図で大きな図）
  ok('右の列に「📅 予定」の箱（［⤢ 図］［編集］）・上の帯は出さない', await p.evaluate(() => !!document.querySelector('#opmModal .opm-side .opm-plan .opm-msi-big') && !!document.querySelector('#opmModal .opm-plan .opm-dl-edit') && !document.querySelector('#opmModal .opm-msi') && !document.querySelector('#opmModal .opm-ms-btn')));
  ok('日付が無いうちは、予定の箱の日付は「未定」', await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-plan .opm-plan-d')].every(e => e.textContent === '未定')));
  await click(p, '#opmModal .opm-msi-big'); await p.waitForTimeout(300);
  ok('日付が無いうちは案内（空の状態）と「日付未定」', await p.evaluate(() => !!document.querySelector('#opmMs .opm-ms-empty') && /日付未定/.test(document.querySelector('#opmMs').textContent)));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok('Esc でマイルストーンだけ閉じる（チェックリストは開いたまま）', await p.evaluate(() => document.getElementById('opmMs').hidden && !document.getElementById('opmModal').hidden));
  // 締め切り・作業の期限を入れる
  await click(p, '#opmModal [data-opm="dltoggle"]'); await p.waitForTimeout(200);
  await setv('#opmModal .opm-dl-d[data-i="1"]', await iso(3)); await p.waitForTimeout(500);     // CY カット（バンニングとつながる）
  await setv('#opmModal .opm-dl-d[data-i="2"]', await iso(-2)); await p.waitForTimeout(500);    // SI カット（過ぎた）
  const bk = await idx(/ブッキング確定/);
  await setv('#opmModal .opm-step .opm-due[data-i="' + bk + '"]', await iso(8)); await p.waitForTimeout(500);  // 締め切りとつながらない作業の期限
  const bq = await idx(/ブッキング依頼/);
  await p.evaluate(i => document.querySelector('#opmModal .opm-chk[data-i="' + i + '"]').click(), bq); await p.waitForTimeout(400);
  await setv('#opmModal .opm-step .opm-due[data-i="' + (await idx(/ブッキング依頼/)) + '"]', await iso(-5)).catch(() => {}); await p.waitForTimeout(300);
  await click(p, '#opmModal .opm-msi-big'); await p.waitForTimeout(400);
  const d = await p.evaluate(() => window.opsMilestoneData());
  const planDated = () => p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-plan .opm-plan-r')].filter(b => b.querySelector('.opm-plan-d').textContent !== '未定').length);
  ok('予定の箱にも、日付のある締め切り・作業の期限がすべて並ぶ（大きな図と同じ数）', d && (await planDated()) === d.dated.length && d.dated.length >= 3, [await planDated(), d && d.dated.length]);
  ok('予定の箱：過ぎた SI カットは橙の字・「2日過ぎ」', await p.evaluate(() => { const b = [...document.querySelectorAll('#opmModal .opm-plan .opm-plan-r')].find(b => /SI カット/.test(b.textContent)); return !!b && /is-over/.test(b.className) && /2日過ぎ/.test(b.textContent); }));
  const nodes = await p.evaluate(() => [...document.querySelectorAll('#opmMs .opm-ms-node')].map(n => ({ d: n.dataset.d, cls: n.className, t: n.querySelector('.opm-ms-items').textContent })));
  ok('点は日付の順に並ぶ', nodes.map(n => n.d).join() === nodes.map(n => n.d).slice().sort().join() && nodes.length >= 4, nodes);
  ok('今日の印が入る（今日の点）', nodes.some(n => /is-today/.test(n.cls)), nodes.map(n => n.cls));
  ok('過ぎた締め切り（SI カット）は赤い点', nodes.some(n => /is-over/.test(n.cls) && /SI カット/.test(n.t)), nodes);
  ok('締め切り（📅）と作業の期限（☑）が両方出る', /CY カット/.test(nodes.map(n => n.t).join()) && /ブッキング確定/.test(nodes.map(n => n.t).join()));
  ok('つないだ作業の期限は締め切りに入れて二重に出さない', !/バンニング/.test(nodes.map(n => n.t).join()), nodes.map(n => n.t));
  ok('点の間に日数', await p.evaluate(() => [...document.querySelectorAll('#opmMs .opm-ms-gap')].some(g => /\d+日/.test(g.textContent))));
  ok('上に期間・済み・過ぎた・次のまとめ', await p.evaluate(() => { const t = document.querySelector('#opmMs .opm-ms-sum').textContent; return /期間/.test(t) && /過ぎた1/.test(t.replace(/\s/g, '')) && /次/.test(t); }));
  ok('日付のない締め切りは「日付未定」に', /CY オープン/.test(await p.evaluate(() => document.querySelector('#opmMs .opm-ms-und').textContent)));
  ok('データの数＝日付のある項目', d && d.dated.length === nodes.filter(n => !/is-today/.test(n.cls) || n.t.trim() !== '▲ 今日').reduce((a, n) => a + (n.t.match(/[📅☑]/gu) || []).length, 0), d && d.dated.length);
  if (process.env.OUT) await p.locator('#opmMs .opm-ms-box').screenshot({ path: process.env.OUT });
  // 項目を押すとチェックリストのその場所へ
  await p.evaluate(() => [...document.querySelectorAll('#opmMs .opm-ms-it.is-step')].find(b => /ブッキング確定/.test(b.textContent)).click()); await p.waitForTimeout(400);
  ok('作業の期限を押すと、マイルストーンを閉じてその作業のカードを開く', await p.evaluate(() => document.getElementById('opmMs').hidden && /ブッキング確定/.test((document.querySelector('#opmModal .opm-step.is-open .opm-step-l') || {}).textContent || '')));
  await click(p, '#opmModal .opm-msi-big'); await p.waitForTimeout(300);
  await p.evaluate(() => [...document.querySelectorAll('#opmMs .opm-ms-it.is-dl')].find(b => /CY カット/.test(b.textContent)).click()); await p.waitForTimeout(400);
  ok('締め切りを押すと締め切りの表を開いてその行へ', await p.evaluate(() => getComputedStyle(document.querySelector('#opmModal .opm-dl-body')).display !== 'none' && !!document.querySelector('#opmModal .opm-dl-row.opm-flash')));
  // 常設の欄の項目を押してもその場所へ
  await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-plan .opm-plan-r')].find(b => /ブッキング確定/.test(b.textContent)).click()); await p.waitForTimeout(400);
  ok('予定の箱の作業を押すとその作業のカードを開く', await p.evaluate(() => /ブッキング確定/.test((document.querySelector('#opmModal .opm-step.is-open .opm-step-l') || {}).textContent || '')));
  await p.evaluate(() => window.__n0 = [...document.querySelectorAll('#opmModal .opm-plan .opm-plan-d')].filter(e => e.textContent !== '未定').length);
  // 開いたまま日付を変えると描き直す
  await click(p, '#opmModal .opm-msi-big'); await p.waitForTimeout(300);
  await p.evaluate(() => window.__keep = document.querySelectorAll('#opmMs .opm-ms-node').length);
  await p.evaluate(() => { if (!document.querySelector('#opmModal .opm-dl-d[data-i="0"]')) document.querySelector('#opmModal .opm-plan [data-opm="dltoggle"]').click(); }); await p.waitForTimeout(300);   // 段階 3：日付は右の「予定の編集」で
  await setv('#opmModal .opm-dl-d[data-i="0"]', await iso(20)); await p.waitForTimeout(500);
  ok('日付を足すと点が増える（開いたまま描き直す）', await p.evaluate(() => document.querySelectorAll('#opmMs .opm-ms-node').length > window.__keep));
  ok('予定の箱も描き直して日付のある行が増える', await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-plan .opm-plan-d')].filter(e => e.textContent !== '未定').length > window.__n0));
  await p.evaluate(() => document.querySelector('#opmMs [data-ms="close"]').click()); await p.waitForTimeout(200);
  if (process.env.OUT) { await p.evaluate(() => { document.querySelectorAll('#opmModal .opm-step.is-open [data-opm="card"]').forEach(x => x.click()); document.getElementById('opmBody').scrollTop = 0; }); await p.waitForTimeout(300); await p.locator('#opmModal .opm-box').screenshot({ path: process.env.OUT.replace(/(\.png)?$/, '-inline.png') }); }
  // 段階 2：締め切りのチップ・見出しの［⋯］・スマホのタブ
  ok('予定の箱の過ぎた締め切りは橙・［編集］', await p.evaluate(() => !!document.querySelector('#opmModal .opm-plan .opm-dlc.is-over') && /編集/.test(document.querySelector('#opmModal .opm-plan .opm-dl-edit').textContent)), await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-dlc')].map(b => b.className + ':' + b.textContent)));
  await p.evaluate(() => document.querySelector('#opmModal .opm-plan .opm-dlc.is-over').click()); await p.waitForTimeout(300);
  ok('予定の箱の締め切りを押すと表を開いてその行へ', await p.evaluate(() => getComputedStyle(document.querySelector('#opmModal .opm-dl-body')).display !== 'none' && !!document.querySelector('#opmModal .opm-dl-row.opm-flash')));
  ok('分納・レギュラーの帯は本文に出さない', await p.evaluate(() => !document.querySelector('#opmModal .opm-split.is-entry')));
  await p.evaluate(() => document.querySelector('#opmModal [data-opm="headmore"]').click()); await p.waitForTimeout(200);
  const hm = await p.evaluate(() => { const m = document.getElementById('opmHeadMenu'); return m.hidden ? null : [...m.querySelectorAll('button')].map(b => b.textContent); });
  ok('見出しの［⋯］に 分納・レギュラー・ひな形から作り直す・一覧', !!hm && hm.some(t => /分納に分ける/.test(t)) && hm.some(t => /レギュラー/.test(t)) && hm.some(t => /ひな形から作り直す/.test(t)), hm);
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok('Esc は［⋯］だけ閉じる', await p.evaluate(() => document.getElementById('opmHeadMenu').hidden && !document.getElementById('opmModal').hidden));
  if (W <= 600) {
    await p.evaluate(() => document.querySelector('#opmModal .opm-step-l').click()); await p.waitForTimeout(300);
    ok('スマホ：作業カードは［やり方｜記録］のタブ（やり方で始まる）', await p.evaluate(() => { const c = document.querySelector('#opmModal .opm-card'); return getComputedStyle(c.querySelector('.opc-tabs')).display !== 'none' && getComputedStyle(c.querySelector('.opc-how')).display !== 'none' && getComputedStyle(c.querySelector('.opc-rec')).display === 'none'; }));
    await p.evaluate(() => document.querySelector('#opmModal .opc-tabs [data-v="rec"]').click()); await p.waitForTimeout(300);
    ok('スマホ：記録のタブで記録が開く・下に［✓ この作業を済みにする］', await p.evaluate(() => { const c = document.querySelector('#opmModal .opm-card'); return getComputedStyle(c.querySelector('.opc-rec')).display !== 'none' && getComputedStyle(c.querySelector('.opc-how')).display === 'none' && !!c.closest('.opm-drawer') && getComputedStyle(c.querySelector('.opc-foot')).display !== 'none' && /済み/.test(c.querySelector('.opc-done-b').textContent); }), await p.evaluate(() => { const c = document.querySelector('#opmModal .opm-card'); return [getComputedStyle(c.querySelector('.opc-rec')).display, getComputedStyle(c.querySelector('.opc-how')).display, !!c.querySelector('.opc-foot')]; }));
  }
  await p.evaluate(() => document.querySelector('#opmModal [data-opm="close"]').click()); await p.waitForTimeout(200);
  ok('チェックリストを閉じるとマイルストーンも閉じる', await p.evaluate(() => document.getElementById('opmMs').hidden));
  ok('ページのエラーなし', errs.length === 0, errs);
  await ctx.close();
  await b.close(); srv.close();
  console.log(fails ? fails + ' 件 FAIL' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
