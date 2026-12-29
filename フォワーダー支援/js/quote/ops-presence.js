// ============================================================
// 👀 同じ案件を開いている人の札・だれかが保存したら知らせる（2026-12・ユーザーの選択「A＋B」の B）
//
//  ・進行管理で案件を開いているあいだ、Supabase Realtime の Presence に「いまどの案件を開いているか」を出す。
//    同じ案件を開いている人がいれば、案件の見出しに「👀 田中さんも開いています」（ops-progress.js presPaint）。
//  ・作業カード・予定・基本情報を保存したら、broadcast で「この案件を保存した」とだけ知らせる（中身は送らない）。
//    受け取った人のうち、その案件を開いている人だけが、その案件 1 件ぶんを読み直す（ops-progress.js presOnSaved）。
//  ・チャンネルはアプリ全体で 1 つ（ops-cases）。進行管理で初めて案件を開いたときにつなぐ。
//    Presence は「開いている案件が変わったとき」だけ送る（1 文字ごとには送らない＝Presence は 30 秒に 5 回までのため・続けて変わったら 0.4 秒まとめる）。
//  ・データベースは読まない（通信量を増やさない）。読み直しは保存の知らせが来たときに、開いている人だけ・1 件ぶん。
//  窓口 window.OpsPresence。試験は scripts/design-tests/ops-concurrent-test.js
// ============================================================
(function () {
  'use strict';
  const WAIT = 400;
  const lc = a => String(a || '').trim().toLowerCase();
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const me = () => lc(typeof window.cloudCurrentEmail === 'function' ? window.cloudCurrentEmail() : '');
  const nameOf = e => { const n = e && typeof window.cloudNameFor === 'function' ? window.cloudNameFor(e) : ''; return n && n !== e ? n : String(e || '').split('@')[0]; };

  const P = { ch: null, who: '', key: '', sent: null, t: null, peers: [], fns: [], sfns: [] };
  const notify = () => P.fns.forEach(f => { try { f(); } catch (e) { /* 何もしない */ } });

  function sync() {
    const out = [], my = me();
    let st = {};
    try { st = (P.ch && P.ch.presenceState && P.ch.presenceState()) || {}; } catch (e) { st = {}; }
    Object.keys(st).forEach(k => (st[k] || []).forEach(m => {
      const e = lc(m && m.email || k); if (!e || e === my || !m || !m.key) return;
      if (out.some(x => x.email === e && x.key === m.key)) return;   // 2 台で同じ案件を開いていても 1 人
      out.push({ email: e, name: m.name || nameOf(e), key: String(m.key), at: +m.at || 0 });
    }));
    P.peers = out;
    notify();
  }
  function ensure() {
    const my = me();
    if (P.ch && P.who === my) return P.ch;
    leave();
    const c = client();
    if (!c || !my || typeof c.channel !== 'function') return null;
    try {
      const ch = c.channel('ops-cases', { config: { presence: { key: my }, broadcast: { self: false } } });
      P.ch = ch; P.who = my; P.sent = null;
      ch.on('presence', { event: 'sync' }, () => { if (P.ch === ch) sync(); })
        .on('broadcast', { event: 'saved' }, m => { if (P.ch !== ch) return; const p = (m && m.payload) || {}; P.sfns.forEach(f => { try { f(p); } catch (e) { /* 何もしない */ } }); })
        .subscribe(s => { if (s === 'SUBSCRIBED' && P.ch === ch) { P.sent = null; track(true); } });
    } catch (e) { P.ch = null; }
    return P.ch;
  }
  function track(now) {
    clearTimeout(P.t);
    const go = () => {
      if (!P.ch || !me()) return;
      if (P.sent === P.key) return;
      P.sent = P.key;
      try { const r = P.ch.track({ email: me(), name: nameOf(me()), key: P.key, at: Date.now() }); if (r && r.catch) r.catch(() => { P.sent = null; }); } catch (e) { P.sent = null; }
    };
    if (now) go(); else P.t = setTimeout(go, WAIT);
  }
  function leave() {
    clearTimeout(P.t);
    const c = client(), ch = P.ch;
    P.ch = null; P.who = ''; P.sent = null; P.peers = [];
    if (ch) { try { ch.untrack && ch.untrack(); } catch (e) { /* 何もしない */ } try { c && c.removeChannel(ch); } catch (e) { /* 何もしない */ } }
  }
  // いま開いている案件（'q:<見積 id>'／'j:<進行 id>'・''＝開いていない）
  function setKey(k) {
    k = String(k || '');
    if (k === P.key && (P.ch || !k)) return;
    P.key = k;
    if (!k && !P.ch) return;   // まだつないでいない・案件も開いていない → つながない
    if (!ensure()) return;
    track(false);
  }
  // 保存した → ほかの人に知らせる（中身は送らない）
  function saved(key, info) {
    if (!key) return;
    const ch = P.ch || (P.key ? ensure() : null);
    if (!ch || typeof ch.send !== 'function') return;
    try { const r = ch.send({ type: 'broadcast', event: 'saved', payload: Object.assign({ key, by: me(), name: nameOf(me()), at: Date.now() }, info || {}) }); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 何もしない */ }
  }
  // ログアウトしたらページを読み直す（logout-clean.js）ので離れる処理は要らない。別の人になっていれば ensure() がつなぎ直す

  window.OpsPresence = {
    setKey, saved, leave,
    key: () => P.key,
    others: k => P.peers.filter(p => p.key === String(k || P.key)),
    onChange(f) { if (typeof f === 'function') P.fns.push(f); },
    onSaved(f) { if (typeof f === 'function') P.sfns.push(f); },
  };
})();
