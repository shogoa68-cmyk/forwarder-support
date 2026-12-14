// 📈 使われ方の記録（js/ux-track.js）の「だれの操作か（actor）」を、ブラウザなしで確かめる（Node だけで動く・2026-12）。
//   node scripts/design-tests/ux-actor-test.js
//   ?by=agent|test|human の読み取りと URL からの削除・自動操作（navigator.webdriver）の扱い・送る p_actor・
//   SQL が古いとき（p_actor を受け取れない）の送り直し・名乗りが変わったときのまとまりの分け方。
const vm = require('vm'), fs = require('fs');
const src = fs.readFileSync(require('path').join(__dirname, '..', '..', 'フォワーダー支援', 'js', 'ux-track.js'), 'utf8');
let fails = 0; const ok = (n, c, d) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d))); };
function mkStore(init) { const m = new Map(Object.entries(init || {})); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m }; }
function boot({ href, webdriver = false, ls = {}, ss = {}, rpcImpl }) {
  const timers = [];
  const listeners = {};
  const doc = { readyState: 'complete', body: { classList: { contains: () => false }, appendChild() {} }, querySelector: () => null, getElementById: () => null,
    addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); }, createElement: () => ({ classList: {}, setAttribute() {}, addEventListener() {} }), visibilityState: 'visible' };
  const calls = [];
  const loc = new URL(href);
  const win = {
    document: doc, navigator: { webdriver }, localStorage: mkStore(ls), sessionStorage: mkStore(ss), performance: (() => { let t = 1000; return { now: () => (t += 1000) }; })(),
    location: { get href() { return loc.href; } },
    history: { state: null, replaceState: (s, t, u) => { const n = new URL(u, loc.href); loc.href = n.href; } },
    URL, JSON, Math, Date, String, Array, Promise, RegExp, Object,
    innerWidth: 1400, getComputedStyle: () => ({ display: 'none' }),
    setTimeout: (f) => { timers.push(f); return 1; }, setInterval: () => 1,
    cloudCurrentUser: () => ({ email: 'me@x.com' }),
    cloudGetClient: () => ({ rpc: (n, a) => { calls.push({ n, a: JSON.parse(JSON.stringify(a)) }); return Promise.resolve(rpcImpl ? rpcImpl(n, a, calls) : { data: 1, error: null }); } }),
  };
  win.window = win;
  vm.createContext(win);
  vm.runInContext(src, win);
  return { win, calls, loc, listeners };
}
const click = (h) => h.listeners.click.forEach(f => f({ isTrusted: true, target: { closest: () => ({ tagName: 'BUTTON', id: 'btnX', getAttribute: () => null, attributes: [], dataset: {}, classList: [], textContent: 'X', parentElement: null, closest: () => null }) } }));
(async () => {
  // 1) 人（名乗りなし・ふつうのブラウザ）
  let h = boot({ href: 'https://ex.com/app/index.html?theme=x#view=ops' });
  ok('人：actor は human', h.win.uxTrack.state().actor === 'human', h.win.uxTrack.state());
  click(h); await h.win.uxTrack.flush();
  ok('人：p_actor=human で送る', h.calls[0] && h.calls[0].a.p_actor === 'human', h.calls);
  // 2) ?by=agent（ふつうのブラウザ＝Claude in Chrome など）
  h = boot({ href: 'https://ex.com/app/index.html?theme=x&by=agent#view=ops' });
  ok('?by=agent：actor は agent', h.win.uxTrack.state().actor === 'agent');
  ok('?by= は URL から消え、ほかは残る', h.loc.href === 'https://ex.com/app/index.html?theme=x#view=ops', h.loc.href);
  ok('名乗りはタブの間だけ（sessionStorage）', h.win.sessionStorage.getItem('fwd.uxActor') === 'agent' && h.win.localStorage.getItem('fwd.uxActor') === null);
  click(h); await h.win.uxTrack.flush();
  ok('?by=agent：p_actor=agent で送る', h.calls[0] && h.calls[0].a.p_actor === 'agent', h.calls);
  // 3) 再読み込み（URL に by が無くてもタブの名乗りが残る）
  h = boot({ href: 'https://ex.com/app/index.html', ss: { 'fwd.uxActor': 'agent' } });
  ok('再読み込みでも agent のまま', h.win.uxTrack.state().actor === 'agent');
  // 4) ?by=human で名乗りを消す
  h = boot({ href: 'https://ex.com/app/index.html?by=human', ss: { 'fwd.uxActor': 'agent' } });
  ok('?by=human で人に戻る', h.win.uxTrack.state().actor === 'human' && h.loc.href === 'https://ex.com/app/index.html');
  // 5) 知らない値は無視（URL からは消す）
  h = boot({ href: 'https://ex.com/app/index.html?by=admin' });
  ok('?by=admin は無視して人', h.win.uxTrack.state().actor === 'human' && !/by=/.test(h.loc.href));
  // 6) ?by=test
  h = boot({ href: 'https://ex.com/app/index.html?by=test' });
  ok('?by=test：actor は test', h.win.uxTrack.state().actor === 'test');
  // 7) 自動操作のブラウザ（名乗りなし）：今までどおり記録しない
  h = boot({ href: 'https://ex.com/app/index.html', webdriver: true });
  ok('自動操作・名乗りなし：記録しない（今までどおり）', h.win.uxTrack.state().enabled === false);
  // 8) 自動操作＋?by=agent：記録する
  h = boot({ href: 'https://ex.com/app/index.html?by=agent', webdriver: true });
  ok('自動操作＋?by=agent：記録する', h.win.uxTrack.state().enabled === true && h.win.uxTrack.state().actor === 'agent');
  // 9) 自動操作＋テスト用の設定（名乗りなし）：agent になる
  h = boot({ href: 'https://ex.com/app/index.html', webdriver: true, ls: { 'fwd.uxTrackTest': '1' } });
  ok('自動操作＋uxTrackTest：agent として記録', h.win.uxTrack.state().enabled && h.win.uxTrack.state().actor === 'agent');
  // 10) 名乗りの無い古いまとまり → unknown
  h = boot({ href: 'https://ex.com/app/index.html', ls: { 'fwd.uxQueue_v1': JSON.stringify([{ s: 'oldsid0001', d: 'pc', e: [{ k: 'view', s: 'home', v: 1, t: 0 }] }]) } });
  await h.win.uxTrack.flush();
  ok('古いまとまりは unknown で送る', h.calls[0] && h.calls[0].a.p_actor === 'unknown' && h.win.uxTrack.state().queued === 0, h.calls);
  // 11) SQL がまだ古い（p_actor を受け取れない）→ p_actor 無しで送り直し、記録は止めない
  const miss = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.ux_record(p_actor, p_dev, p_events, p_sid)' } };
  h = boot({ href: 'https://ex.com/app/index.html', rpcImpl: (n, a) => ('p_actor' in a) ? miss : { data: 1, error: null } });
  click(h); const r = await h.win.uxTrack.flush();
  ok('SQL が古い：p_actor 無しで送り直して成功', r === true && h.calls.length === 2 && !('p_actor' in h.calls[1].a), h.calls);
  ok('SQL が古い：記録は止まらない・手元は空', h.win.uxTrack.state().enabled && !h.win.uxTrack.state().missing && h.win.uxTrack.state().queued === 0, h.win.uxTrack.state());
  // 12) 関数そのものが無い（SQL 未実行）→ 今までどおり記録をやめる
  h = boot({ href: 'https://ex.com/app/index.html', rpcImpl: () => miss });
  click(h); await h.win.uxTrack.flush();
  ok('SQL 未実行：記録をやめる（今までどおり）', h.win.uxTrack.state().missing === true && h.win.uxTrack.state().queued === 0, h.win.uxTrack.state());
  // 13) 途中で名乗りが変わったら、まとまりを分ける
  h = boot({ href: 'https://ex.com/app/index.html' });
  click(h); h.win.sessionStorage.setItem('fwd.uxActor', 'agent'); click(h);
  const q = h.win.uxTrack.queue();
  ok('名乗りが変わるとまとまりを分ける', q.length === 2 && q[0].a === 'human' && q[1].a === 'agent', q);
  await h.win.uxTrack.flush();
  ok('まとまりごとに正しい名乗りで送る', h.calls.length === 2 && h.calls[0].a.p_actor === 'human' && h.calls[1].a.p_actor === 'agent', h.calls);
  console.log(fails ? `NG ${fails} 件` : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
