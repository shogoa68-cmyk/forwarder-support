// 🤖 AI の使用量（チーム管理の管理者用タブ・js/ai-usage-admin.js）と、AI の料金の表示の「あなたの今月の上限」（js/quote/ai-ocr.js）
// Supabase は偽物（window.SupabaseClient を差し替え）。実際の Supabase・AI には接続しない。
//   node scripts/design-tests/ai-usage-admin-test.js     （THEME=1 で Industry・W=390 でスマホ幅・SHOT=ファイル名 で画面を保存）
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
  const W = Number(process.env.W) || 1400;
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP', deviceScaleFactor: process.env.SHOT ? 2 : 1 });
  await ctx.addInitScript((theme) => { try { localStorage.setItem('fwd.uiMode', 'detail'); localStorage.setItem('forwarderTheme_v1', JSON.stringify(theme ? { site: true, doc: true } : { site: false, doc: false })); } catch (e) {} }, !!process.env.THEME);
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);

  // 偽の Supabase：今月 3 人分・6 か月の推移・上限はまだ無い
  await p.evaluate(() => {
    const ym = (d) => d.toISOString().slice(0, 7);
    const now = new Date(Date.now() + 9 * 3600e3); const ms = [];
    for (let i = 5; i >= 0; i--) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)); ms.push({ ym: ym(d), n: 10 * (6 - i), usd: i === 0 ? 7.5 : 2 + i }); }
    window.__db = { limits: null, saved: [], rpcs: [] };
    const q = (t) => {
      const api = { _t: t, _k: null,
        select() { return api; }, eq(_c, v) { api._k = v; return api; },
        maybeSingle: async () => (t === 'app_settings' && api._k === 'ai_limits' && window.__db.limits ? { data: { value: window.__db.limits }, error: null } : { data: null, error: null }),
        upsert: async (row) => { window.__db.saved.push(row); window.__db.limits = row.value; return { error: null }; },
        then(res, rej) { return Promise.resolve(t === 'allowed_emails' ? { data: [{ email: 'admin@x.jp' }, { email: 'a@x.jp' }, { email: 'b@x.jp' }, { email: 'c@x.jp' }], error: null } : { data: [], error: null }).then(res, rej); },
      };
      return api;
    };
    window.SupabaseClient = { from: q, rpc: async (n, a) => { window.__db.rpcs.push({ n, a }); if (n === 'ai_usage_admin') return { data: { ok: true, month: a.p_month || ms[5].ym, months: ms, rows: [
      { who: 'a@x.jp', action: 'read', n: 12, usd: 3.6, tin: 1, tout: 1 }, { who: 'a@x.jp', action: 'readText', n: 5, usd: 0.4, tin: 1, tout: 1 },
      { who: 'b@x.jp', action: 'guessHs', n: 3, usd: 0.5, tin: 1, tout: 1 }, { who: 'auto', action: 'mailAi', n: 40, usd: 0.2, tin: 1, tout: 1 } ] }, error: null };
      return { data: null, error: { message: 'x' } }; } };
    window._myRole = 'admin';
    window.auOnAuth({ email: 'admin@x.jp' });
  });
  ok('管理者にはタブが出る', await p.evaluate(() => !document.getElementById('umTabAi').hidden));
  await p.evaluate(() => { document.getElementById('umOverlay').classList.add('open'); window.switchUmTab('ai'); });
  await p.waitForTimeout(400);
  const t = await p.evaluate(() => document.getElementById('umAiPane').innerText);
  ok('ほかのタブは隠れて、AI の使用量だけ出る', await p.evaluate(() => document.getElementById('umMembersPane').hidden && !document.getElementById('umAiPane').hidden));
  ok('今月の合計', /\$7\.50/.test(t), t.slice(0, 300));
  ok('6 か月の推移（6 行）', await p.evaluate(() => document.querySelectorAll('#umAiPane .au-trend-row').length === 6));
  ok('人ごと：使った多い順・まだ使っていないメンバーも並ぶ', await p.evaluate(() => { const r = [...document.querySelectorAll('#umAiPane .au-table tbody tr')].map((x) => x.cells[0].innerText.split('\n')[0]); return r.length === 5 && /^a/.test(r[0]); }), t);
  ok('人ごと：機能の内訳（画像を読む）', /画像を読む：12 回/.test(await p.evaluate(() => document.querySelector('#umAiPane .au-table details').textContent)));
  ok('自動の読み取りは「チームの上限だけ」', /チームの上限だけ/.test(t));
  ok('上限がまだ無いと案内とおすすめの値（$25・$4）', /まだ上限は決まっていません/.test(t) && await p.evaluate(() => document.getElementById('auTeam').value === '25' && document.getElementById('auUser').value === '4'));
  ok('上限がまだ無いと「上限なし」と出す', /上限なし/.test(t));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT.replace(/\.png$/, '') + '-1.png' });
  // 人ごとに変えて保存
  await p.evaluate(() => { document.querySelector('#umAiPane .au-users').open = true; const i = document.querySelector('#umAiPane .au-in-user[data-email="a@x.jp"]'); i.value = '5'; document.querySelector('#umAiPane [data-au="save"]').click(); });
  await p.waitForTimeout(300);
  ok('保存：app_settings の ai_limits に入る', await p.evaluate(() => { const s = window.__db.saved[0]; return s && s.key === 'ai_limits' && s.value.team === 25 && s.value.user === 4 && s.value.users['a@x.jp'] === 5 && Object.keys(s.value.users).length === 1; }), await p.evaluate(() => window.__db.saved));
  const t2 = await p.evaluate(() => document.getElementById('umAiPane').innerText);
  ok('保存後：案内が消え、％と［上限をやめる］が出る', !/まだ上限は決まっていません/.test(t2) && /80%/.test(t2) && /上限をやめる/.test(t2), t2.slice(0, 600));
  ok('80% 以上は ⚠（a さん $4.00 / $5）', await p.evaluate(() => !!document.querySelector('#umAiPane .au-meter.is-warn')));
  ok('チームの上限に対する %（$7.5 / $25 ＝ 30%）', /30%/.test(t2));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT.replace(/\.png$/, '') + '-2.png' });
  // 月を選ぶ
  await p.evaluate(() => { const s = document.querySelector('#umAiPane [data-au="pick"]'); s.value = s.options[2].value; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.waitForTimeout(300);
  ok('月を選ぶと、その月で読み直す', await p.evaluate(() => { const r = window.__db.rpcs.filter((x) => x.n === 'ai_usage_admin'); return r.length >= 2 && /^\d{4}-\d{2}$/.test(r[r.length - 1].a.p_month); }));
  ok('過去の月は「上限に対して」の列を出さない', await p.evaluate(() => document.querySelectorAll('#umAiPane .au-table th').length === 3));
  // メンバーにはタブを出さない
  await p.evaluate(() => { window._myRole = 'member'; window.auOnAuth({ email: 'a@x.jp' }); });
  ok('メンバーにはタブを出さない・中身も空', await p.evaluate(() => document.getElementById('umTabAi').hidden && document.getElementById('umAiPane').innerHTML === ''));

  // AI の料金の表示：本人の上限
  const h = await p.evaluate(() => { window.cloudCurrentEmail = () => 'A@x.jp'; const d = document.createElement('div');
    d.innerHTML = window.aiUsageHtml({ month: { n: 10, usd: 7.5 }, today: { n: 1, usd: 0.1 }, mine: { n: 5, usd: 4.2 }, all: { n: 10, usd: 7.5 }, byAction: {}, byUser: [], limits: window.auNormLimits({ team: 25, user: 4, users: { 'a@x.jp': 5 } }) }); return d.innerHTML; });
  ok('料金の表示：あなたの上限 $5 のうち 84%・⚠', /あなたの今月の上限 \$5 のうち \$4\.20（84%）/.test(h) && /is-warn/.test(h) && /もうすぐ上限/.test(h), h.slice(0, 400));
  const h2 = await p.evaluate(() => { const d = document.createElement('div'); d.innerHTML = window.aiUsageHtml({ month: { n: 1, usd: 1 }, today: {}, mine: { n: 1, usd: 1 }, all: {}, byAction: {}, byUser: [], limits: null }); return d.innerHTML; });
  ok('料金の表示：上限が無ければ出さない', !/ao-cost-limit/.test(h2));
  const h3 = await p.evaluate(() => { const d = document.createElement('div'); d.innerHTML = window.aiUsageHtml({ month: { n: 1, usd: 26 }, today: {}, mine: { n: 1, usd: 1 }, all: {}, byAction: {}, byUser: [], limits: window.auNormLimits({ team: 25 }) }); return d.innerHTML; });
  ok('料金の表示：チームの上限に届いたら止まっていると出す', /来月 1 日まで AI は使えません/.test(h3), h3.slice(0, 300));
  ok('画面のエラーなし', errs.length === 0, errs);
  console.log(out.join('\n'));
  const f = out.filter((l) => l.startsWith('FAIL')).length;
  console.log((f ? '❌ ' : '✅ ') + (out.length - f) + ' 項目 OK / ' + f + ' 件 NG');
  await b.close(); srv.close(); process.exit(f ? 1 : 0);
})();
