// ============================================================
// 👀 ✍ 返信中の人をほかのメンバーに知らせる（2026-12・ユーザーの「作って」）
//
//  案件チャットを 2 人以上が同時に開いているとき、
//   ・チャットの上に「👀 田中さんも見ています」
//   ・アプリで返信を書いている人がいれば、そのメールに「✍ 田中さんが返信を書いています」（一覧の行にも ✍）
//   ・［Outlook を開く］を押した人がいれば、そのメールに「✉ 田中さんが Outlook で返信中（22:15〜）」
//   ・同じメールに返信しようとしたら「田中さんが返信中です。続けますか？」（止めはしない）
//
//  しくみ
//   ① 見ている・アプリで書いている＝Supabase Realtime の Presence（案件ごとのチャンネル ops-rpl-<案件>）。
//      画面を閉じると自然に消える。送るのは「状態が変わったとき」だけ（1 文字ごとには送らない＝Presence は 30 秒に 5 回までのため）
//   ② Outlook で返信中＝表 ops_mail_replying（docs/sql/ops-mail.sql ⑯）。画面を閉じても残る。
//      消えるのは：送ったメールが案件のアドレスに届いて「✓ 対応した」になったとき・［やめた］・30 分たったとき（ほかの人の画面で出さない）。
//      書いた・消したときは同じチャンネルの broadcast でほかの人に「読み直して」と知らせる（表を Realtime に入れなくてよい）
//   表がまだ無い（SQL を流す前）ときは ② だけ黙って休む（① は動く）。
//  窓口 window.OpsReplying（ops-mail.js が使う）。試験は scripts/design-tests/ops-replying-test.js
// ============================================================
(function () {
  'use strict';
  const OL_SHOW = 30 * 60e3;   // Outlook で返信中を、ほかの人の画面に出しておく長さ
  const TRACK_WAIT = 500;      // 状態が続けて変わったときは、まとめて 1 回だけ送る
  const lc = a => String(a || '').trim().toLowerCase();
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const me = () => lc(typeof window.cloudCurrentEmail === 'function' ? window.cloudCurrentEmail() : '');
  const nameOf = e => { const n = e && typeof window.cloudNameFor === 'function' ? window.cloudNameFor(e) : ''; return n && n !== e ? n : String(e || '').split('@')[0]; };
  const isMissing = er => !!er && (er.code === '42P01' || er.code === 'PGRST205' || /(does not exist|Could not find the table)/i.test(er.message || ''));

  const R = { target: '', ch: null, mine: '', sent: null, peers: [], ol: [], olOff: false, t: null, tick: null, fns: [] };
  const notify = () => R.fns.forEach(f => { try { f(); } catch (e) { /* 何もしない */ } });

  function meta() { return { email: me(), name: nameOf(me()), comp: R.mine || '', at: Date.now() }; }
  function track(now) {
    clearTimeout(R.t);
    const go = () => {
      if (!R.ch || !me()) return;
      const k = R.mine || '';
      if (R.sent === k) return;
      R.sent = k;
      try { const p = R.ch.track(meta()); if (p && p.catch) p.catch(() => { R.sent = null; }); } catch (e) { R.sent = null; }
    };
    if (now) go(); else R.t = setTimeout(go, TRACK_WAIT);
  }
  function sync() {
    const out = [], my = me();
    let st = {};
    try { st = (R.ch && R.ch.presenceState && R.ch.presenceState()) || {}; } catch (e) { st = {}; }
    Object.keys(st).forEach(k => (st[k] || []).forEach(m => {
      const e = lc(m && m.email || k); if (!e || e === my) return;
      const o = out.find(x => x.email === e);
      if (o) { if (m.comp && (!o.comp || (+m.at || 0) > (+o.at || 0))) { o.comp = m.comp; o.at = +m.at || 0; } }   // 2 台で開いていれば、書いている方
      else out.push({ email: e, name: m.name || nameOf(e), comp: m.comp || '', at: +m.at || 0 });
    }));
    R.peers = out;
    notify();
  }

  // ---- ② Outlook で返信中（表 ops_mail_replying）----
  async function olLoad() {
    const c = client(), t = R.target; if (!c || !t || R.olOff) return;
    try {
      const { data, error } = await c.from('ops_mail_replying').select('target,msg_id,email,name,subj,at').eq('target', t).limit(200);
      if (R.target !== t) return;
      if (error) { if (isMissing(error)) R.olOff = true; return; }
      const now = Date.now(), my = me();
      R.ol = (data || []).filter(r => r && now - Date.parse(r.at || '') < OL_SHOW);
      // 自分の古い札は片づける（30 分より前のもの）
      (data || []).filter(r => r && lc(r.email) === my && !(now - Date.parse(r.at || '') < OL_SHOW)).forEach(r => {
        c.from('ops_mail_replying').delete().eq('target', t).eq('msg_id', r.msg_id).eq('email', my).then(() => {}, () => {});
      });
      notify();
    } catch (e) { /* 何もしない */ }
  }
  function poke() { try { R.ch && R.ch.send && R.ch.send({ type: 'broadcast', event: 'ol', payload: { at: Date.now() } }); } catch (e) { /* 何もしない */ } }
  async function olPut(msgId, subj) {
    const c = client(), t = R.target, my = me(); if (!c || !t || !msgId || !my || R.olOff) return false;
    const row = { target: t, msg_id: String(msgId), email: my, name: nameOf(my), subj: String(subj || '').slice(0, 300), at: new Date().toISOString() };
    try {
      const { error } = await c.from('ops_mail_replying').upsert(row, { onConflict: 'target,msg_id,email' });
      if (error) { if (isMissing(error)) R.olOff = true; return false; }
      R.ol = R.ol.filter(r => !(r.msg_id === row.msg_id && lc(r.email) === my)).concat([row]);
      poke(); notify(); return true;
    } catch (e) { return false; }
  }
  async function olDrop(msgId) {
    const c = client(), t = R.target, my = me(); if (!c || !t || !msgId || !my || R.olOff) return false;
    R.ol = R.ol.filter(r => !(r.msg_id === String(msgId) && lc(r.email) === my));
    try {
      const { error } = await c.from('ops_mail_replying').delete().eq('target', t).eq('msg_id', String(msgId)).eq('email', my);
      if (error) { if (isMissing(error)) R.olOff = true; return false; }
      poke(); notify(); return true;
    } catch (e) { return false; }
  }

  // ---- 案件のチャットを開いた・閉じた ----
  function join(target) {
    if (R.target === target && R.ch) return;
    leave();
    const c = client(), my = me();
    R.target = target || ''; R.mine = ''; R.sent = null; R.peers = []; R.ol = [];
    if (!c || !R.target || !my || typeof c.channel !== 'function') return;
    try {
      const ch = c.channel('ops-rpl-' + R.target.replace(/[^A-Za-z0-9_-]/g, '_'), { config: { presence: { key: my }, broadcast: { self: false } } });
      R.ch = ch;
      ch.on('presence', { event: 'sync' }, () => { if (R.ch === ch) sync(); })
        .on('broadcast', { event: 'ol' }, () => { if (R.ch === ch) olLoad(); })
        .subscribe(st => { if (st === 'SUBSCRIBED' && R.ch === ch) { R.sent = null; track(true); } });
    } catch (e) { R.ch = null; }
    olLoad();
    R.tick = setInterval(() => { const n = R.ol.length; R.ol = R.ol.filter(r => Date.now() - Date.parse(r.at || '') < OL_SHOW); if (R.ol.length !== n) notify(); }, 60e3);
  }
  function leave() {
    clearTimeout(R.t); clearInterval(R.tick); R.tick = null;
    const c = client(), ch = R.ch;
    R.ch = null; R.target = ''; R.mine = ''; R.sent = null; R.peers = []; R.ol = [];
    if (ch) { try { ch.untrack && ch.untrack(); } catch (e) { /* 何もしない */ } try { c && c.removeChannel(ch); } catch (e) { /* 何もしない */ } }
  }
  // 自分がアプリで書いているもの：''＝書いていない／'new'＝新しいメール／メールの id＝そのメールへの返信
  function setMine(v) { v = v || ''; if (v === R.mine) return; R.mine = v; track(false); }

  // このメールに返信しようとしているほかの人：[{ email, name, via:'app'|'outlook', at }]
  function replyingTo(msgId) {
    if (!msgId) return [];
    const id = String(msgId), my = me(), out = [];
    R.peers.forEach(p => { if (p.comp === id) out.push({ email: p.email, name: p.name, via: 'app', at: p.at }); });
    R.ol.forEach(r => { const e = lc(r.email); if (r.msg_id === id && e !== my && !out.some(x => x.email === e && x.via === 'outlook')) out.push({ email: e, name: nameOf(e) || r.name, via: 'outlook', at: Date.parse(r.at || '') }); });
    return out;
  }
  window.OpsReplying = {
    join, leave, setMine, replyingTo, olPut, olDrop, olLoad,
    others: () => R.peers.slice(),
    writingNew: () => R.peers.filter(p => p.comp === 'new'),
    target: () => R.target,
    onChange(f) { if (typeof f === 'function') R.fns.push(f); },
    OL_SHOW,
  };
})();
