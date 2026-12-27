// 📋 見積の結果をまとめて付ける（js/quote/result-bulk.js）：ダッシュボードの［📋 結果を付ける N］・お客様ごと／古い順・
//   期限切れ／30日以上の絞り込み・1 行ずつ受注・失注（理由をその場で）・まとめて辞退・元に戻す・⏰ あとで・作業中の行・はみ出し。
//   node scripts/design-tests/result-bulk-test.js   （W=390 でスマホ幅・SHOT=<png> で画面を撮る）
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
    const q = (o) => { n++; const f = Object.assign({ 'qf-status': o.status, 'qf-customer': o.cust }, o.pres ? { 'qf-first-presented': o.pres + 'T01:00:00Z' } : {}, o.valid ? { 'qf-valid-until': o.valid } : {}, o.snooze ? { 'qf-result-snooze': o.snooze } : {});
      return { id: 'R' + n, name: o.name, status: o.status, customer: o.cust, created_by: 'me@x.com', owner_email: 'me@x.com', pol: o.pol || '', pod: o.pod || '',
        locked_by: o.locked || null, locked_at: o.locked ? new Date().toISOString() : null,
        created_at: (o.pres || ago(0, 1)) + 'T01:00:00Z', updated_at: new Date().toISOString(), data: { fields: f, rows: [] } }; };
    const rows = [
      q({ status: '提示済み', cust: 'A社', name: 'A-1 上海 FCL', pres: ago(0, 1), valid: ago(-1, 28), pol: 'TOKYO', pod: 'SHANGHAI' }),
      q({ status: '提示済み', cust: 'A社', name: 'A-2 釜山 LCL', pres: ago(2, 3), valid: ago(1, 28), pol: 'YOKOHAMA', pod: 'BUSAN' }),
      q({ status: 'ヨコヨコ提示', cust: 'A社', name: 'A-3 ヨコヨコ', pres: ago(3, 3), valid: ago(2, 28) }),
      q({ status: '提出済み', cust: 'B社', name: 'B-1 航空', pres: ago(1, 2), valid: ago(0, 1) }),
      q({ status: '提示済み', cust: 'B社', name: 'B-2 作業中', pres: ago(1, 2), locked: 'other@x.com' }),
      q({ status: '提示済み', cust: 'C社', name: 'C-1 あとで済み', pres: ago(1, 2), snooze: ago(-1, 1) }),
      q({ status: '受注', cust: 'C社', name: 'C-2 受注済み' }),
      q({ status: '下書き中', cust: 'C社', name: 'C-3 下書き' }),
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


  const T = s => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ') : null; }, s);
  const st = id => p.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); return [r.status, r.data.fields['qf-status'], r.data.fields['qf-lost-reason'] || '', r.data.fields['qf-lost-note'] || '', r.data.fields['qf-result-snooze'] || '']; }, id);
  const rowsShown = () => p.evaluate(() => [...document.querySelectorAll('#rbList .rb-row')].map(e => e.dataset.id));

  const tile = await T('#dtBadges .dt-badge--result');
  ok('ダッシュボードの見出しに［📋 結果を付ける 5］（提示済み・提出済み・ヨコヨコ。作業中も数える。あとで中・受注・下書きは数えない）', /結果を付ける 5/.test(tile || ''), tile);
  await p.click('#dtBadges .dt-badge--result'); await p.waitForTimeout(200);
  ok('押すと窓が開く', await p.evaluate(() => !!document.querySelector('#rbOverlay .rb-modal')));
  ok('お客様ごと：A社（3件）が先、B社が次', JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('#rbList .rb-ghead b')].map(e => e.textContent))) === '["A社","B社"]');
  ok('同じお客様の中は古い順（A-3 → A-2 → A-1）', JSON.stringify((await rowsShown()).slice(0, 3)) === '["R3","R2","R1"]', await rowsShown());
  ok('作業中の行は「🔒 ほかの人が作業中」でボタンなし', /作業中/.test(await T('#rbList .rb-row[data-id="R5"] .rb-acts')) && !(await p.$('#rbList .rb-row[data-id="R5"] .rb-act')));
  ok('期限切れに赤い印', !!(await p.$('#rbList .rb-row[data-id="R2"] .rb-exp')) && !(await p.$('#rbList .rb-row[data-id="R1"] .rb-exp')));

  await p.click('#rbFilter [data-filter="expired"]'); await p.waitForTimeout(100);
  ok('「有効期限切れ」で絞る（A-2・A-3・B-1）', JSON.stringify((await rowsShown()).sort()) === '["R2","R3","R4"]', await rowsShown());
  await p.click('#rbFilter [data-filter="old"]'); await p.waitForTimeout(100);
  ok('「提示から30日以上」で絞る（A-1 は入らない）', !(await rowsShown()).includes('R1') && (await rowsShown()).includes('R2'));
  await p.click('#rbFilter [data-filter="all"]'); await p.fill('#rbSearch', 'busan'); await p.waitForTimeout(100);
  ok('検索（港）で絞る', JSON.stringify(await rowsShown()) === '["R2"]', await rowsShown());
  await p.fill('#rbSearch', ''); await p.waitForTimeout(100);

  // 1 行：受注
  await p.click('#rbList .rb-row[data-id="R1"] [data-st="受注"]'); await p.waitForTimeout(400);
  ok('［受注］で受注になる（status と qf-status の両方）', JSON.stringify((await st('R1')).slice(0, 2)) === '["受注","受注"]', await st('R1'));
  ok('行は残り「✓ 受注」と［元に戻す］', /✓ 受注/.test(await T('#rbList .rb-row[data-id="R1"]')) && !!(await p.$('#rbList .rb-row[data-id="R1"] [data-act="undo"]')));
  ok('件数が 4 件に減り「今回 1件」', /4件/.test(await T('#rbLead')) && /今回 1件/.test(await T('#rbLead')), await T('#rbLead'));
  ok('ダッシュボードの札も 4 に', /結果を付ける 4/.test(await T('#dtBadges .dt-badge--result') || ''));
  await p.click('#rbList .rb-row[data-id="R1"] [data-act="undo"]'); await p.waitForTimeout(400);
  ok('［元に戻す］で提示済みに戻る', (await st('R1'))[0] === '提示済み' && !!(await p.$('#rbList .rb-row[data-id="R1"] [data-st="受注"]')), await st('R1'));

  // 1 行：失注＋理由
  await p.click('#rbList .rb-row[data-id="R2"] [data-st="失注"]'); await p.waitForTimeout(100);
  ok('［失注］で理由を選ぶ欄がその行に開く', !!(await p.$('#rbList .rb-row[data-id="R2"] .rb-reason .rb-chips button')));
  ok('まだ書き込まない', (await st('R2'))[0] === '提示済み');
  await p.fill('#rbList .rb-row[data-id="R2"] .rb-note', '競合 USD 50 安い');
  await p.click('#rbList .rb-row[data-id="R2"] [data-r="価格が高かった"]'); await p.waitForTimeout(400);
  ok('理由・補足が 1 回の書き込みで残る', JSON.stringify(await st('R2')) === JSON.stringify(['失注', '失注', '価格が高かった', '競合 USD 50 安い', '']), await st('R2'));
  ok('理由の確認の小窓（ダッシュボード用）は出ない', !(await p.$('#lostReasonOverlay')));
  ok('行に「✓ 失注（価格が高かった）」', /✓ 失注（価格が高かった）/.test(await T('#rbList .rb-row[data-id="R2"]')));

  // まとめて：A社を全部選ぶ → 辞退（理由なし）
  await p.click('#rbList .rb-ghead input[data-gck="A社"]'); await p.waitForTimeout(100);
  ok('お客様の見出しのチェックで、まだ付けていない行だけ選ぶ（2件）', /2件/.test(await T('#rbBar .rb-bar-n')), await T('#rbBar'));
  await p.click('#rbBar [data-st="辞退"]'); await p.waitForTimeout(100);
  ok('まとめての辞退でも理由の欄が出る', !!(await p.$('#rbBar .rb-reason')));
  await p.click('#rbBar .rb-noreason'); await p.waitForTimeout(600);
  ok('2件とも辞退（理由なし）', (await st('R1'))[0] === '辞退' && (await st('R3'))[0] === '辞退' && (await st('R1'))[2] === '', [await st('R1'), await st('R3')]);
  ok('下の帯が消える', await p.evaluate(() => document.getElementById('rbBar').hidden));

  // あとで
  await p.click('#rbList .rb-row[data-id="R4"] [data-act="later"]'); await p.waitForTimeout(400);
  const sn = (await st('R4'))[4];
  ok('［⏰ あとで］で 30 日後の日付を残す（状態はそのまま）', /^\d{4}-\d{2}-\d{2}$/.test(sn) && (await st('R4'))[0] === '提出済み', await st('R4'));
  ok('ダッシュボードの札は 1（作業中の 1 件だけ残る）', /結果を付ける 1/.test(await T('#dtBadges .dt-badge--result') || ''));
  await p.click('#rbList .rb-row[data-id="R4"] [data-act="undo"]'); await p.waitForTimeout(400);
  ok('あとでも元に戻せる', (await st('R4'))[4] === '');

  if (process.env.SHOT) {
    await p.evaluate(() => { const S = window.__resultBulk.S; S.done.clear(); });
    for (const id of ['R1', 'R2', 'R3']) await p.evaluate(id => { const r = window.__db.quote_presets.find(x => x.id === id); r.status = '提示済み'; r.data.fields['qf-status'] = '提示済み'; }, id);
    await p.evaluate(() => window.resultBulkClose()); await p.evaluate(() => window.cloudListPresets && window.cloudListPresets(true)); await p.waitForTimeout(800);
    await p.evaluate(() => window.resultBulkOpen()); await p.waitForTimeout(200);
    await p.click('#rbList .rb-row[data-id="R1"] [data-st="受注"]'); await p.waitForTimeout(400);
    await p.click('#rbList .rb-row[data-id="R2"] [data-st="失注"]'); await p.waitForTimeout(150);
    await p.click('#rbList .rb-row[data-id="R4"] input[type=checkbox]'); await p.waitForTimeout(150);
    await p.waitForTimeout(4500); await p.screenshot({ path: process.env.SHOT });
  }

  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  if (await p.$('#rbOverlay')) { await p.keyboard.press('Escape'); await p.waitForTimeout(100); }
  ok('Esc で閉じる', !(await p.$('#rbOverlay')));
  ok('横にはみ出さない', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  ok('エラーなし', !errs.length, errs);

  await b.close(); srv.close();
  console.log(fails ? `\n${fails} 件 失敗` : '\nすべて成功');
  process.exit(fails ? 1 : 0);
})();
