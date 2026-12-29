// スマホの画面崩れの見回り（2026-12・ユーザーの依頼「スマホ版の崩れを定期的に調べて直す」）。
//   スマホの幅（既定 390×844・W=360 なども）で全部の画面を開き、次を数えて一覧にする：
//   ①ページ全体が横にはみ出す（横スクロールが出る）②部品が画面の右へはみ出す（横に動かせる箱の中は除く）
//   ③文字が 1〜2 文字ずつ縦に並ぶ（縦割れ）④ボタンの文字が切れる（はみ出して隠れる）。
//   偽の Supabase（ui-apply2-test と同じ形）で案件を並べる。崩れが 0 なら終了コード 0。
// 使い方: node scripts/design-tests/phone-layout-sweep.js   （W=360 で狭いスマホ・TABS=quote-make,ops で画面を絞る（TABS=none で画面は見ない）・SCENE=<名前の一部> で窓を絞る・SHOT=<フォルダ> で写真）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
const FAKE = (missing => {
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
          mk('B5', '14', '受注', '', { name: '上海向け 機械部品', customer: '株式会社サンプル商事' }),
          mk('B6', '15', '受注', '', { name: 'ベトナム向け 建材', customer: 'テスト物産' }),
        ],
        ops_jobs: [
          { id: 'J1', kind: 'spot', title: '展示会の機材 返送', customer: 'イベント社', status: 'active', updated_at: '2026-11-20T00:00:00Z', created_by: 'me@x.com', data: { dir: 'import', mode: '航空（AIR）', coreId: 'IMP2611001-00' } },
          { id: 'J2', kind: 'regular', title: '毎月の部品 定期便', customer: 'X社', status: 'active', updated_at: '2026-11-21T00:00:00Z', created_by: 'me@x.com', data: { dir: 'export', mode: '海上（LCL）', ships: [{ id: 'S1', label: '11月便', date: '2026-11-10', billed: true }, { id: 'S2', label: '12月便', date: '2026-12-08' }] } },
        ],
        ops_guides: [], ops_notes: [], ops_files: [], cp_watch_targets: [], calendar_holidays: [],
        allowed_emails: [{ email: 'me@x.com', role: 'admin', member_no: 1 }, { email: 'tanaka@x.com', role: 'member', member_no: 2 }, { email: 'suzuki@x.com', role: 'member', member_no: 3 }],
        user_profiles: [{ email: 'me@x.com', display_name: '自分' }, { email: 'tanaka@x.com', display_name: '田中' }, { email: 'suzuki@x.com', display_name: '鈴木' }],
        quote_comments: [], quote_preset_links: [], master_votes: [], synonym_groups: [], master_details: [], alias_rules: [], organizations: [], teams: [], org_members: [], team_members: [],
      };
      Object.assign(db.quote_presets[0].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[1].data.fields, { 'cond-direction': 'import', 'cond-mode': '航空（AIR）' });
      Object.assign(db.quote_presets[4].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（FCL）' });
      Object.assign(db.quote_presets[5].data.fields, { 'cond-direction': 'export', 'cond-mode': '海上（LCL）' });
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
              data = hit.map(r => JSON.parse(JSON.stringify(r)));   // select('*') のように行ぜんぶを返す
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
});

// 画面の中を調べる（ページの中で動く）
function inspect() {
  const vw = window.__sweepW || window.innerWidth, out = { page: 0, wide: [], tate: [], cut: [] };
  const name = el => { let s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; else if (el.classList.length) s += '.' + [...el.classList].slice(0, 2).join('.'); const p = el.closest('[id]'); if (p && p !== el) s = '#' + p.id + ' ' + s; return s; };
  const txt = el => (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30);
  const shown = el => { const cd = el.closest('details:not([open])'); if (cd && !el.closest('summary') && el !== cd) return false; const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const sc = document.scrollingElement; out.page = Math.max(0, sc.scrollWidth - vw);
  // 右へはみ出した部品の扱い：横に動かせる箱（overflow-x: auto/scroll）の中なら問題なし（'scroll'）・はみ出しを隠す箱の中なら文字が切れて読めない（'hidden'）
  const clipped = el => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const ox = getComputedStyle(a).overflowX; if (ox !== 'visible') { const r = a.getBoundingClientRect(); if (r.right <= vw + 2) return (ox === 'auto' || ox === 'scroll') ? 'scroll' : 'hidden'; } } return ''; };
  const all = [...document.body.querySelectorAll('*')].filter(el => !el.closest('svg, [aria-hidden="true"], .sr-only, script, style, template') && shown(el));
  const wideSet = new Set();
  for (const el of all) {
    const r = el.getBoundingClientRect();
    if (r.right > vw + 2 && r.left < vw - 2 && r.width > 8) {
      const c = clipped(el);
      if (c !== 'scroll' && !(el.parentElement && wideSet.has(el.parentElement))) {
        // 隠す箱の中は、文字のある部品だけ（飾りの帯などは数えない）・省略記号（…）で切っているものは数えない
        const tx = txt(el), cs = getComputedStyle(el);
        if (!c || (tx.length >= 4 && cs.textOverflow !== 'ellipsis' && !el.closest('[style*="text-overflow"]'))) out.wide.push({ el: name(el) + (c ? '（切れて見えない）' : ''), w: Math.round(r.width), over: Math.round(r.right - vw), t: tx });
      }
      wideSet.add(el);
    }
    // 縦割れ：自分の文字（子の要素でない）が 3 文字以上あるのに、幅が文字 2 つぶん未満で、高さが 3 行以上（または 5 文字以上で幅が文字 4 つぶん未満・高さ 4 行より上＝ボタンが細く押しつぶされた形）
    const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('');
    if (own.length >= 3) {
      const cs = getComputedStyle(el), fs = parseFloat(cs.fontSize) || 14, lh = parseFloat(cs.lineHeight) || fs * 1.4;
      if (cs.writingMode === 'horizontal-tb' && ((r.width < fs * 2.2 && r.height > lh * 2.6) || (own.length >= 5 && r.width < fs * 4 && r.height > lh * 4))) out.tate.push({ el: name(el), w: Math.round(r.width), h: Math.round(r.height), t: own.slice(0, 20) });
    }
    // ボタンの文字が切れる（省略記号の指定なしに隠れる）
    if (el.matches('button, .btn, [role="button"], a.btn, label.chip, .chip') && own.length >= 2) {
      const cs = getComputedStyle(el);
      if (cs.overflow !== 'visible' && cs.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 3) out.cut.push({ el: name(el), sw: el.scrollWidth, cw: el.clientWidth, t: own.slice(0, 20) });
    }
  }
  return out;
}

(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?theme=industry&home=1`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const W = Number(process.env.W) || 390, H = Number(process.env.H) || 844;
  const ctx = await b.newContext({ viewport: { width: W, height: H }, locale: 'ja-JP', isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {} });
  await ctx.addInitScript(FAKE, []);
  await ctx.addInitScript(w => { window.__sweepW = w; }, W);   // スマホは中身がはみ出すと innerWidth まで広がるため、決めた幅で比べる
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2000);
  await p.evaluate(() => window.lazyAll && window.lazyAll()).catch(() => {}); await p.waitForTimeout(800);
  let tabs = await p.evaluate(() => [...document.querySelectorAll('[id^="tab-"]')].filter(e => e.classList.contains('tab-content') || e.closest('main') || true).map(e => e.id.slice(4)).filter((v, i, a) => a.indexOf(v) === i));
  if (process.env.TABS) tabs = process.env.TABS === 'none' ? [] : process.env.TABS.split(',');
  const shot = process.env.SHOT; if (shot) fs.mkdirSync(shot, { recursive: true });
  let bad = 0; const report = [];
  for (const t of tabs) {
    const okSwitch = await p.evaluate(t => { try { window.switchTab(t); return true; } catch (e) { return String(e); } }, t);
    await p.waitForTimeout(1200);
    const vis = await p.evaluate(t => { const e = document.getElementById('tab-' + t); return !!e && getComputedStyle(e).display !== 'none'; }, t);
    if (!vis) continue;
    await p.evaluate(() => window.scrollTo(0, 0));
    const r = await p.evaluate(inspect);
    const n = (r.page > 2 ? 1 : 0) + r.wide.length + r.tate.length + r.cut.length;
    bad += n;
    report.push({ tab: t, n, r, sw: okSwitch });
    console.log((n ? 'NG ' : 'OK ') + t + (n ? '  横はみ出し ' + r.page + 'px／右へはみ出す ' + r.wide.length + '／縦割れ ' + r.tate.length + '／文字切れ ' + r.cut.length : ''));
    if (n) { for (const x of r.wide.slice(0, 6)) console.log('   → はみ出す ' + x.el + ' 幅' + x.w + ' +' + x.over + 'px 「' + x.t + '」'); for (const x of r.tate.slice(0, 6)) console.log('   → 縦割れ ' + x.el + ' ' + x.w + '×' + x.h + ' 「' + x.t + '」'); for (const x of r.cut.slice(0, 6)) console.log('   → 文字切れ ' + x.el + ' ' + x.sw + '>' + x.cw + ' 「' + x.t + '」'); }
    if (shot && (n || process.env.SHOTALL)) await p.screenshot({ path: path.join(shot, t + '.png'), fullPage: false });
  }
  // 画面の中の窓・小画面（よく使うところ）。開けなかったものは「開けず」と出す
  const SCENES = [
    ['マスター詳細（お客様）', "switchTab('master'); statsToggleMasterDetail('customer', 'X社')"],
    ['マスター詳細（サブコン）', "switchTab('master'); statsToggleMasterDetail('sv', 'テスト運送')"],
    ['マスター新規登録', "switchTab('master'); statsMasterToggleRegister()"],
    ['お客様カード', "customerCardOpen('X社')"],
    ['営業資料', "salesKitOpen('X社')"],
    ['案件チャット（一覧）', "opsMailOpen('q:B1', '輸出FCL案件')"],
    ['進行管理の案件', "switchTab('ops'); opsOpenJobSteps('J1')"],
    ['進行管理の案件（定期便）', "switchTab('ops'); opsOpenJob('J2')"],
    ['見積の中身（開かずに見る）', "cloudPreviewPreset(encodeURIComponent('B1'))"],
    ['見積を開く', "switchTab('quote-make'); opsOpen('B1')"],
    // 2026-12-30 足した窓：進行管理の案件のタブ（予定＝時間の線・チェックポイント／案件の情報＝関係者）・案件チャットの📝まとめタブ・🔔 メンションの一覧
    ['進行管理の案件：予定（時間の線）', "switchTab('ops'); opsOpen('B1'); setTimeout(() => { const t = document.querySelector('#opmTabs [data-v=\"plan\"]'); t && t.click(); const v = document.querySelector('#opmModal .opm-pv-tl'); v && v.click(); }, 400)"],
    ['進行管理の案件：チェックポイント', "switchTab('ops'); opsOpen('B1'); setTimeout(() => { const t = document.querySelector('#opmTabs [data-v=\"plan\"]'); t && t.click(); setTimeout(() => { const v = document.querySelector('#opmModal .opm-pv-dl'); v && v.click(); }, 200); }, 400)"],
    ['進行管理の案件：案件の情報', "switchTab('ops'); opsOpen('B1'); setTimeout(() => { const t = document.querySelector('#opmTabs [data-v=\"info\"]'); t && t.click(); }, 400)"],
    ['案件チャット（まとめタブ）', "opsMailOpen('q:B1', '輸出FCL案件'); setTimeout(() => { const t = document.querySelector('#omcModal [data-omc=\"tab\"][data-v=\"sum\"], #omcModal [data-tab=\"sum\"]'); t && t.click(); }, 600)"],
    ['メンションの一覧', "const b = document.getElementById('hdrMentionBtn'); if (!b) throw new Error('🔔 なし'); b.hidden = false; b.click()"],
    ['御見積書を出す', "switchTab('quote-make'); openQuoteDoc()"],
    ['用語集の説明', "switchTab('glossary'); setTimeout(() => { const d = document.querySelector('.gl-help'); if (d) d.open = true; }, 600)"],
    ...['trend', 'rcp', 'winrate', 'kpi', 'sv', 'svport', 'ledger', 'pattern', 'margindiff', 'custitem', 'transit', 'schedrel'].map(k => ['実績を見る：' + k, "switchTab('stats'); statsSetPane('" + k + "'); window.smOpenPane && smOpenPane('" + k + "')"]),
  ];
  for (const [label, js] of SCENES.filter(([l]) => process.env.SCENE ? l.includes(process.env.SCENE) : !process.env.TABS)) {
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1600);
    await p.evaluate(() => window.lazyAll && window.lazyAll()).catch(() => {}); await p.waitForTimeout(500);
    const e = await p.evaluate(js => { try { (0, eval)(js); return ''; } catch (er) { return String(er.message || er); } }, js);
    await p.waitForTimeout(1500);
    if (e) { console.log('-- 開けず ' + label + '（' + e.slice(0, 60) + '）'); continue; }
    const r = await p.evaluate(inspect);
    const n = (r.page > 2 ? 1 : 0) + r.wide.length + r.tate.length + r.cut.length;
    bad += n; report.push({ tab: label, n, r });
    console.log((n ? 'NG ' : 'OK ') + label + (n ? '  横はみ出し ' + r.page + 'px／右へはみ出す ' + r.wide.length + '／縦割れ ' + r.tate.length + '／文字切れ ' + r.cut.length : ''));
    if (n) { for (const x of r.wide.slice(0, 6)) console.log('   → はみ出す ' + x.el + ' 幅' + x.w + ' +' + x.over + 'px 「' + x.t + '」'); for (const x of r.tate.slice(0, 6)) console.log('   → 縦割れ ' + x.el + ' ' + x.w + '×' + x.h + ' 「' + x.t + '」'); for (const x of r.cut.slice(0, 6)) console.log('   → 文字切れ ' + x.el + ' ' + x.sw + '>' + x.cw + ' 「' + x.t + '」'); }
    if (shot && (n || process.env.SHOTALL)) await p.screenshot({ path: path.join(shot, 'scene-' + label.replace(/[^\w一-龠ぁ-んァ-ヶ]/g, '_') + '.png'), fullPage: false });
  }
  if (process.env.JSON) fs.writeFileSync(process.env.JSON, JSON.stringify(report, null, 1));
  console.log('\n' + (bad ? '❌ 崩れの候補 ' + bad + ' 件（' + report.filter(x => x.n).length + ' 画面）' : '✅ 崩れは見つかりませんでした') + '（' + W + '×' + H + '・' + report.length + ' 画面）');
  if (errs.length) console.log('ページのエラー: ' + errs.slice(0, 5).join(' / '));
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})();
