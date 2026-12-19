/* ops-mail-drafts.js — 📝 案件チャットのメールの下書きを、ほかの端末でも続きから書けるように（2026-12）
 *
 *   ・下書きそのものは ops-mail.js がこの端末の localStorage（omcDrafts_v1・案件ごとに 1 通・14 日）に残す。
 *     ここではそれをクラウドの表 ops_mail_drafts（docs/sql/ops-mail.sql ⑮・自分の行だけ読み書きできる）に写し、
 *     ほかの端末で書いた下書きを localStorage へ取り込む。
 *   ・表がまだ無い（SQL 未実行）・ログインしていないときは、何もしない（この端末だけの下書きのまま）。
 *   ・送った・捨てた下書きはクラウドからも消す。ほかの端末で消えた下書きは、次に読んだときこの端末からも消す
 *     （クラウドに写し終えた印 cl を持つものだけ。まだ写していないものは写す）。
 *   ・添付ファイルはクラウドに残さない（いままでと同じく「添付は付け直してください」）。
 *
 *   window.OpsMailDrafts = { pull(), put(target), drop(target), list(), has(target) }
 *     list() … [{ target, k, subject, at }]（新しい順）。進行管理の一覧・作業カードの「📝 下書き」の印に使う。
 *   変わったら document に 'opsmaildrafts' を送る。
 */
(function () {
  'use strict';
  const DKEY = 'omcDrafts_v1', TABLE = 'ops_mail_drafts', DAYS = 14;
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const me = () => String((typeof window.cloudCurrentEmail === 'function' && window.cloudCurrentEmail()) || '').toLowerCase();
  const S = { off: false, at: 0, busy: null, timers: {} };
  const missing = err => !!err && (err.code === '42P01' || err.code === 'PGRST205' || (/ops_mail_drafts/.test(err.message || '') && /does not exist|not find/.test(err.message || '')));
  const fresh = d => d && Date.now() - (+d.at || 0) < DAYS * 864e5;
  function read() { try { return JSON.parse(localStorage.getItem(DKEY) || '{}') || {}; } catch (e) { return {}; } }
  function write(all) {
    const o = {};
    Object.keys(all).filter(k => fresh(all[k])).sort((a, b) => all[b].at - all[a].at).slice(0, 20).forEach(k => { o[k] = all[k]; });
    try { localStorage.setItem(DKEY, JSON.stringify(o)); } catch (e) { /* 容量いっぱいなど */ }
  }
  const fire = () => { try { document.dispatchEvent(new CustomEvent('opsmaildrafts')); } catch (e) { /* 何もしない */ } };
  const ready = () => !S.off && !!client() && !!me();
  const strip = d => { const o = Object.assign({}, d); delete o.cl; return o; };

  // クラウドの下書きを読み、この端末の下書きと合わせる（案件ごとに新しいほう）
  async function pull(force) {
    if (!ready()) return false;
    if (S.busy) return S.busy;
    if (!force && Date.now() - S.at < 30e3) return false;
    S.busy = (async () => {
      let r;
      try { r = await client().from(TABLE).select('target,draft,updated_at').limit(200); } catch (e) { r = { error: e || { message: 'network' } }; }
      if (r.error) { if (missing(r.error)) S.off = true; return false; }
      S.at = Date.now();
      const all = read(), srv = {}, push = [];
      let ch = false;
      (r.data || []).forEach(x => { if (x && x.target && x.draft && typeof x.draft === 'object') srv[x.target] = Object.assign({}, x.draft, { at: +x.draft.at || Date.parse(x.updated_at) || 0 }); });
      Object.keys(srv).forEach(t => {
        const s = srv[t], l = all[t];
        if (!fresh(s)) { push.push(['del', t]); return; }
        if (!l || (+s.at || 0) > (+l.at || 0)) { all[t] = Object.assign({}, s, { cl: 1 }); ch = true; }
        else if ((+l.at || 0) > (+s.at || 0)) push.push(['put', t]);
      });
      Object.keys(all).forEach(t => {
        if (srv[t]) return;
        if (all[t].cl) { delete all[t]; ch = true; }   // ほかの端末で送った・捨てた
        else push.push(['put', t]);                      // まだ写していない（電波が無かったなど）
      });
      if (ch) write(all);
      push.forEach(([op, t]) => op === 'put' ? putNow(t) : dropNow(t));
      if (ch) fire();
      return ch;
    })();
    try { return await S.busy; } finally { S.busy = null; }
  }
  async function putNow(t) {
    if (!ready()) return;
    const d = read()[t]; if (!d) return;
    try {
      const { error } = await client().from(TABLE).upsert({ email: me(), target: t, draft: strip(d), updated_at: new Date(+d.at || Date.now()).toISOString() }, { onConflict: 'email,target' });
      if (error) { if (missing(error)) S.off = true; return; }
      const all = read(); if (all[t] && (+all[t].at || 0) === (+d.at || 0)) { all[t].cl = 1; write(all); }
    } catch (e) { /* 次に読んだときにまた写す */ }
  }
  async function dropNow(t) {
    if (!ready()) return;
    try { const { error } = await client().from(TABLE).delete().eq('email', me()).eq('target', t); if (error && missing(error)) S.off = true; } catch (e) { /* 何もしない */ }
  }
  // 書いている間は 2 秒まとめて写す
  function put(t) { if (!t) return; clearTimeout(S.timers[t]); S.timers[t] = setTimeout(() => { delete S.timers[t]; putNow(t); }, 2000); fire(); }
  function drop(t) { if (!t) return; clearTimeout(S.timers[t]); delete S.timers[t]; dropNow(t); fire(); }
  function list() {
    const all = read();
    return Object.keys(all).filter(t => fresh(all[t])).map(t => ({ target: t, k: all[t].k || 'n', subject: all[t].subject || '', at: +all[t].at || 0 })).sort((a, b) => b.at - a.at);
  }
  const has = t => !!t && fresh(read()[t]);
  // ページを開いた・ログインした・画面に戻ったときに読む
  window.addEventListener('focus', () => { pull(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });
  let tries = 0; const boot = setInterval(() => { if (++tries > 30) { clearInterval(boot); return; } if (ready()) { clearInterval(boot); pull(true); } }, 2000);
  window.OpsMailDrafts = { pull, put, drop, list, has, _state: S };
})();
