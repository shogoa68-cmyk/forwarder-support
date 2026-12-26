// ※ 2026-12：新しくコアポイントは付けない（⛩ 締め切りの関所＝ops-timeline-test.js）。ここは前からある印（x.core）の扱いの試験
// 📦 進行管理：🏐 コアポイント（済むまで以降の作業が止まる・ボールは相手側／ops-progress.js blockedBy／ballOf）
//   node scripts/design-tests/ops-core-test.js   （CLASSIC=1／W=390）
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
    // Design 61：進行管理は開くと「📅 週」。この試験は一覧の表示で確かめる（その日のうちは覚える動きを使う）
    await ctx.addInitScript(() => { try { const t = new Date(); localStorage.setItem('opsView_v1', JSON.stringify({ d: t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'), v: 'list' })); } catch (e) {} });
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
  const { ctx, p, errs } = await open();
  const setv = (sel, v) => p.evaluate(([sel, v]) => { const i = document.querySelector(sel); if (!i) return false; i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); return true; }, [sel, v]);
  const names = () => p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-step .opm-step-l')].map(b => b.textContent.replace(/^次/, '')));
  const idx = re => p.evaluate(src => (b => b ? +b.closest('.opm-step').dataset.i : -1)([...document.querySelectorAll('#opmModal .opm-step .opm-step-l')].find(b => new RegExp(src).test(b.textContent))), re.source);
  const li = (re, sel) => p.evaluate(([src, sel]) => { const l = [...document.querySelectorAll('#opmModal .opm-step')].find(li => new RegExp(src).test(li.querySelector('.opm-step-l').textContent)); if (!l) return null; if (!sel) return { cls: l.className, t: l.textContent }; const e = l.querySelector(sel); return e ? e.textContent : ''; }, [re.source, sel || '']);
  const saved = () => p.evaluate(() => JSON.parse(window.__db.quote_presets.find(x => x.id === 'B1').data.fields['qf-ops']));
  const menuAct = async (re, act) => { const i = await idx(re); await p.evaluate(([i, act]) => { let b = document.querySelector('#opmModal [data-opm="' + act + '"][data-i="' + i + '"]');
    // ⛩ 締め切りの関所に置き換えたため（2026-12）、新しくコアポイントにする入口は画面に無い＝古い記録（x.core）の扱いを試すため、同じ合図の仮のボタンで付ける
    if (!b && act === 'core') { b = document.createElement('button'); b.dataset.opm = 'core'; b.dataset.i = i; b.dataset.v = '1'; b.hidden = true; document.getElementById('opmBody').appendChild(b); }
    b && b.click(); }, [i, act]); await p.waitForTimeout(500); };

  // 輸出 FCL：2 つ目「ブッキング確定」をコアポイントに
  await p.evaluate(() => window.opsOpen('B1')); await p.waitForTimeout(500);
  const before = await names();
  ok('（前提）コアポイントの帯は無い', await p.evaluate(() => !document.querySelector('#opmModal .opm-band.is-ball')));
  await menuAct(/ブッキング確定/, 'core');
  ok('［⋯］からコアポイントにすると帯「ボールは相手側」が出る', await p.evaluate(() => /ボールは相手側/.test((document.querySelector('#opmModal .opm-band.is-ball') || {}).textContent || '')));
  ok('保存に core が入る', (await saved()).s.find(s => /ブッキング確定/.test(s.l)).core === 1);
  // Design 61：行の札はやめ、作業名の下の小さな字「🏐 相手」・止まっている作業は見出し「⛓ この N 件は…止まっています」の下にまとめる
  ok('コアポイントの行の下に小さな字「🏐 相手」', /^🏐 \S/.test(await li(/ブッキング確定/, '.opm-mt.is-core') || ''), await li(/ブッキング確定/, '.opm-meta'));
  ok('後ろの作業は「止まっています」のまとまりの下（is-blocked）', /is-blocked/.test((await li(/SI/)).cls) && await p.evaluate(() => /この \d+ 件は「ブッキング確定（B\/K 番号の受領）」が済むまで止まっています/.test((document.querySelector('#opmModal .opm-grp.is-blk') || {}).textContent || '')));
  ok('前の作業（ブッキング依頼）は止まらない', !/is-blocked/.test((await li(/ブッキング依頼/)).cls));
  ok('行ごとの「⛔ 止まっています」の札は出さない', await p.evaluate(() => !document.querySelector('#opmModal .opm-b-blk')));
  await p.evaluate(() => document.querySelector('#opmModal .opm-grp.is-blk [data-opm="grp"]').click()); await p.waitForTimeout(300);
  ok('「⛓ この N 件は…」を押すと止まっている作業を畳む', await p.evaluate(() => { const rows = [...document.querySelectorAll('#opmModal .opm-step.is-blocked')]; return rows.length > 0 && rows.every(r => r.getClientRects().length === 0) && document.querySelector('#opmModal .opm-grp.is-blk [data-opm="grp"]').getAttribute('aria-expanded') === 'false'; }));
  await p.evaluate(() => document.querySelector('#opmModal .opm-grp.is-blk [data-opm="grp"]').click()); await p.waitForTimeout(300);
  ok('もう一度押すと開く', await p.evaluate(() => [...document.querySelectorAll('#opmModal .opm-step.is-blocked')].every(r => r.getClientRects().length > 0)));
  ok('「🏐 ボールは相手側」の帯に、あとの件数（Design 63：表の上の 1 行の帯）', await p.evaluate(() => /あとの \d+ 件が待っています/.test((document.querySelector('#opmModal .opm-band.is-ball') || {}).textContent || '')));
  ok('帯に止まっている件数', await p.evaluate(n => new RegExp((n - 2) + ' 件').test(document.querySelector('#opmModal .opm-band.is-ball').textContent), before.length));
  // 後ろの作業に期限を入れても、コアポイントより前には来ない
  await setv('#opmModal .opm-due[data-i="' + (await idx(/本船出港/)) + '"]', '2026-01-02'); await p.waitForTimeout(500);
  ok('期限の早い後ろの作業もコアポイントをまたがない', (await idx(/本船出港/)) > (await idx(/ブッキング確定/)), await names());
  // 止まっている作業を完了 → 確認
  await p.evaluate(i => document.querySelector('#opmModal .opm-chk[data-i="' + i + '"]').click(), await idx(/SI/)); await p.waitForTimeout(400);
  ok('止まっている作業を完了にしようとすると確認', await p.evaluate(() => /コアポイントがまだ済んでいません/.test((document.querySelector('.confirm-overlay') || {}).textContent || '')));
  await p.evaluate(() => { const b = [...document.querySelectorAll('.confirm-overlay button')].find(b => /キャンセル|やめる/.test(b.textContent)); b && b.click(); }); await p.waitForTimeout(400);
  ok('やめると完了にならない', !/is-done/.test((await li(/SI/)).cls));
  // ボールを持っている相手を入れる
  await p.evaluate(i => { const b = document.querySelector('#opmModal .opm-step-l[data-id]'); const b2 = document.querySelector('#opmModal .opm-step[data-i="' + i + '"] .opm-step-l'); b2 && b2.click(); }, await idx(/ブッキング確定/)); await p.waitForTimeout(400);
  await p.evaluate(i => { const c = document.querySelector('#opmModal .opc-chip[data-c="core"][data-i="' + i + '"]'); c && c.click(); }, await idx(/ブッキング確定/)); await p.waitForTimeout(300);
  ok('カードの「いまの状態」に「🏐 コアポイント ・ ボールは…側」と［変える］', await p.evaluate(() => { const r = document.querySelector('#opmModal .opm-drawer .opc-ballr'); return !!r && /コアポイント/.test(r.textContent) && !!r.querySelector('.opc-chip.is-core'); }));
  await setv('#opmModal .opc-bn', 'ONE（ブッキングの返事）'); await p.waitForTimeout(500);
  ok('相手の名前が帯に出る', await p.evaluate(() => /ONE（ブッキングの返事）/.test(document.querySelector('#opmModal .opm-band.is-ball').textContent)));
  ok('保存に bn', (await saved()).s.find(s => /ブッキング確定/.test(s.l)).bn === 'ONE（ブッキングの返事）');
  // ダッシュボードのカードと進行管理の一覧に「ボールは相手側」
  ok('案件カードの札に「ボールは相手側」', /ボールは相手側：ONE/.test(await p.evaluate(() => { const e = [...document.querySelectorAll('.ops-chip')].find(c => /ボール/.test(c.textContent)); return e ? e.textContent : ''; })));
  // 前を済ませて、コアポイントを済ませる
  await p.evaluate(i => document.querySelector('#opmModal .opm-chk[data-i="' + i + '"]').click(), await idx(/ブッキング依頼/)); await p.waitForTimeout(400);
  await p.evaluate(i => document.querySelector('#opmModal .opm-chk[data-i="' + i + '"]').click(), await idx(/ブッキング確定/)); await p.waitForTimeout(500);
  ok('コアポイントを済ませると帯が消える', await p.evaluate(() => !document.querySelector('#opmModal .opm-band.is-ball')));
  ok('「ボールがこちらに戻りました」のお知らせ', await p.evaluate(() => /ボールがこちらに戻りました/.test(document.body.textContent)));
  ok('止まっていた作業の札が消える', !(await li(/SI/, '.opm-b-blk')));
  ok('申し送りに記録', await p.evaluate(() => (window.__db.quote_comments || []).some(c => /コアポイント/.test(c.body || c.text || JSON.stringify(c)))));
  // 外す
  const coreI = await idx(/ブッキング確定/);
  await p.evaluate(i => document.querySelector('#opmModal .opm-chk[data-i="' + i + '"]').click(), coreI); await p.waitForTimeout(500);
  ok('完了を取り消すと、また「ボールは相手側」の帯が出る', await p.evaluate(() => !!document.querySelector('#opmModal .opm-band.is-ball')));
  await menuAct(/ブッキング確定/, 'core');
  ok('外すと止まらない・保存から消える', !(await li(/SI/, '.opm-b-blk')) && !(await saved()).s.find(s => /ブッキング確定/.test(s.l)).core);
  // 進行管理タブの絞り込み「ボールが相手側」
  await menuAct(/ブッキング確定/, 'core');
  await p.evaluate(() => { const b = document.querySelector('#opmModal [data-opm="close"]') || document.querySelector('#opmModal .opm-x'); window.opsGoTab && window.opsGoTab('active'); }); await p.waitForTimeout(800);
  ok('進行管理の一覧に「🏐 ボールは相手側」', await p.evaluate(() => !!document.querySelector('#opsRoot .opt-row .ops-ball') && /^🏐 \S/.test(document.querySelector('#opsRoot .opt-row .ops-ball').textContent)), await p.evaluate(() => [...document.querySelectorAll('#opsRoot .ops-ball')].map(e => e.textContent)));
  await setv('#optWho', 'ball'); await p.waitForTimeout(500);
  ok('「ボールが相手側」で絞り込める', await p.evaluate(() => { const rows = [...document.querySelectorAll('#opsRoot .opt-row')]; return rows.length >= 1 && rows.every(r => !!r.querySelector('.ops-ball')); }));
  ok('ページのエラーなし', !errs.length, errs);
  await ctx.close(); await b.close(); srv.close();
  console.log(fails ? '\n' + fails + ' 件失敗' : '\nすべて合格'); process.exit(fails ? 1 : 0);
})();
