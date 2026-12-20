/* ============================================================
 * 🔥 急ぎの対応を求めるメールを知らせる（2026-12・メール連携）
 *
 *   見分け方（受け口 ops-mail-in が書く）
 *     ・mail.urg＝{w}       … 件名・本文の言葉（至急・本日中・ASAP など。AI なし＝見積の段階・機密の印のメールにも効く）
 *     ・ai.urg＝{why,by,q}  … AI がメールを読んだとき（進行管理の案件）。こちらがすること・期限・根拠の文
 *     自社のメンバーが送ったメールは知らせない。［対応した］を押したもの（ops_chat.urgent_ack）は知らせない。
 *   知らせ方
 *     ・ヘッダーの［🔥 急ぎ N］と一覧（開く・対応した）
 *     ・ブラウザ通知（アプリを開いている間・ほかのタブを見ていても。最初に一覧の［🔔 パソコンに通知する］で許可）
 *     ・チャットのメール・帯にも 🔥（js/quote/ops-mail.js が window.opsUrgentOf を使う）
 *   読み込みは 1 分に 1 回（画面に戻ったときも）。小さな列だけ読む（本文・引用は読まない）
 * ============================================================ */
(function () {
  'use strict';
  const DAYS = 7, POLL_MS = 60 * 1000, NOTIFY_WITHIN_MS = 60 * 60 * 1000, SEEN_KEY = 'opsUrgentSeen_v1';
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const loggedIn = () => typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn();
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const nameOf = e => (e && typeof window.cloudNameFor === 'function' ? (window.cloudNameFor(e) || e) : (e || ''));
  const md = ymd => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(ymd || '')); return m ? (+m[1]) + '/' + (+m[2]) : ''; };
  const dt = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const p = n => String(n).padStart(2, '0'); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
  const S = { list: [], missing: false, noAck: false, busy: false, timer: null, open: false, first: true };

  // 1 通のメールが「急ぎ」か（自社の人のメール・対応済みは null）。row＝{ kind, target, mail, ai, urgent_ack }
  function of(row, opt) {
    if (!row || (row.kind && row.kind !== 'mail')) return null;
    const ml = row.mail || {}, a = row.ai || {};
    const au = a.urg && typeof a.urg === 'object' ? a.urg : null, mu = ml.urg && typeof ml.urg === 'object' ? ml.urg : null;
    if (!au && !mu) return null;
    if (window.OpsSender && row.target) {
      try { const w = window.OpsSender.whoIn(ml, row.target); if (w.role === 'team' || w.role === 'teamdom') return null; } catch (e) { /* 判定できなければ知らせる */ }
    }
    const ack = row.urgent_ack && typeof row.urgent_ack === 'object' ? row.urgent_ack : null;
    if (ack && !(opt && opt.withAck)) return null;
    return { why: au ? String(au.why || '') : '', by: au ? String(au.by || '') : '', q: au ? String(au.q || '') : '', w: mu ? String(mu.w || '') : '', src: au ? 'ai' : 'word', ack };
  }
  // 札の文（「🔥 急ぎ：○○（期限 12/16）」）
  function text(u) {
    if (!u) return '';
    return (u.why || (u.w ? '「' + u.w + '」と書かれています' : '急ぎの対応を求めています')) + (u.by ? '（期限 ' + md(u.by) + '）' : '');
  }

  // ---- 読み込み ----
  async function load() {
    const c = client(); if (!c || !loggedIn() || S.missing) return null;
    const since = new Date(Date.now() - DAYS * 864e5).toISOString();
    const q = cols => {
      let x = c.from('ops_chat').select(cols).eq('kind', 'mail').gte('created_at', since);
      if (!S.noAck) x = x.is('urgent_ack', null);
      return x.or('mail->urg.not.is.null,ai->urg.not.is.null').order('created_at', { ascending: false }).limit(50);
    };
    const COLS = 'id,target,kind,created_at,mail,ai';
    let r = await q(S.noAck ? COLS : COLS + ',urgent_ack');
    if (r.error && !S.noAck && (r.error.code === '42703' || /urgent_ack/.test(r.error.message || ''))) { S.noAck = true; r = await q(COLS); }
    if (r.error) { if (r.error.code === '42P01' || r.error.code === 'PGRST205') S.missing = true; return null; }
    return r.data || [];
  }
  async function refresh() {
    if (S.busy) return; S.busy = true;
    try {
      // 自社のドメイン（チームの設定 own_mail）を先に読む。以前はチャットを開くまで読まず、開き直した直後は自分たちが CC で送ったメールまで新着・急ぎに数えていた（2026-12）
      if (typeof window.opsOwnMailLoad === 'function') { try { await window.opsOwnMailLoad(); } catch (e) { /* 読めなくても続ける */ } }
      const rows = await load(); if (!rows) { paint(); return; }
      const list = rows.map(r => ({ r, u: of(r) })).filter(x => x.u);
      notifyNew(list);
      S.list = list;
      paint();
    } catch (e) { /* 次の回にまた読む */ }
    finally { S.busy = false; }
  }

  // ---- ブラウザ通知（新しく来た急ぎだけ・同じメールは 1 回） ----
  const canNotify = () => typeof window.Notification === 'function';
  function seenGet() { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch (e) { return []; } }
  function seenSet(a) { try { localStorage.setItem(SEEN_KEY, JSON.stringify(a.slice(-300))); } catch (e) { /* 保存できなくても続ける */ } }
  function notifyNew(list) {
    const seen = seenGet(), fresh = list.filter(x => !seen.includes(x.r.id));
    if (!fresh.length) return;
    seenSet(seen.concat(fresh.map(x => x.r.id)));
    // 開いた直後（はじめての読み込み）は、1 時間より前のものは通知しない（一覧と札には出る）
    const now = Date.now(), go = fresh.filter(x => !S.first || now - new Date(x.r.created_at).getTime() < NOTIFY_WITHIN_MS);
    S.first = false;
    if (!go.length || !canNotify() || Notification.permission !== 'granted') return;
    go.slice(0, 3).forEach(x => {
      const ml = x.r.mail || {};
      try {
        const n = new Notification('🔥 急ぎのメール：' + (ml.subject || '（件名なし）').slice(0, 60), {
          body: (ml.name || ml.from || '') + '\n' + text(x.u) + (titleOf(x.r.target) ? '\n案件：' + titleOf(x.r.target) : ''),
          tag: 'ops-urgent-' + x.r.id,
        });
        n.onclick = () => { try { window.focus(); } catch (e) { /* 前に出せない端末もある */ } openChat(x.r.target); n.close(); };
      } catch (e) { /* 通知を出せない端末（スマホの一部）は札だけ */ }
    });
    if (go.length > 3) { try { new Notification('🔥 急ぎのメールがほかに ' + (go.length - 3) + ' 件あります', { tag: 'ops-urgent-more' }); } catch (e) { /* 同上 */ } }
  }
  async function askPermission() {
    if (!canNotify()) return;
    try { await Notification.requestPermission(); } catch (e) { /* 古いブラウザ */ }
    paint();
  }

  // ---- 画面 ----
  const titleOf = t => (typeof window.opsTargetTitle === 'function' ? (window.opsTargetTitle(t) || '') : '');
  function openChat(t) { if (typeof window.opsMailOpen === 'function') { closePop(); window.opsMailOpen(t, titleOf(t)); } }
  function ensureBtn() {
    let b = document.getElementById('hdrUrgentBtn'); if (b) return b;
    const auth = document.getElementById('cloudHeaderAuth'); if (!auth || !auth.parentNode) return null;
    b = document.createElement('button');
    b.type = 'button'; b.id = 'hdrUrgentBtn'; b.className = 'hdr-roadmap hdr-urgent'; b.hidden = true;
    b.setAttribute('aria-haspopup', 'dialog');
    b.addEventListener('click', e => { e.preventDefault(); S.open ? closePop() : openPop(); });
    auth.parentNode.insertBefore(b, auth);
    return b;
  }
  function paint() {
    const b = ensureBtn(); if (!b) return;
    const n = S.list.length;
    b.hidden = !n || !loggedIn();
    b.innerHTML = '🔥<span class="hdr-w"> 急ぎ</span> ' + n;   // 狭い画面は「🔥 2」
    b.setAttribute('aria-label', '急ぎのメール ' + n + ' 通');
    b.title = n ? '急ぎの対応を求めるメールが ' + n + ' 件あります' : '';
    if (S.open) renderPop();
    document.dispatchEvent(new CustomEvent('ops:urgent', { detail: { n } }));
  }
  function popHtml() {
    const perm = canNotify() ? Notification.permission : 'none';
    const head = '<div class="ourg-h"><b>🔥 急ぎの対応を求めるメール</b><button type="button" class="ourg-x" data-ourg="close" aria-label="閉じる">✕</button></div>';
    const note = perm === 'default' ? '<div class="ourg-perm"><button type="button" class="opm-btn" data-ourg="perm">🔔 パソコンに通知する</button><small>アプリを開いている間、ほかのタブを見ていても通知が出ます。</small></div>'
      : perm === 'denied' ? '<p class="ourg-perm is-off">🔕 このブラウザでは通知が止められています（アドレス欄の左の鍵のマークから「通知」を許可すると届きます）。</p>' : '';
    if (!S.list.length) return head + note + '<p class="ourg-none">急ぎのメールはありません。</p>';
    return head + note + '<ul class="ourg-l">' + S.list.map(x => {
      const ml = x.r.mail || {}, t = titleOf(x.r.target);
      return '<li class="ourg-i" data-id="' + esc(x.r.id) + '">' +
        '<div class="ourg-t"><b>' + esc(ml.subject || '（件名なし）') + '</b><small>' + esc(dt(x.r.created_at)) + '</small></div>' +
        '<div class="ourg-m">' + esc(ml.name || ml.from || '') + (t ? ' ・ ' + esc(t) : '') + '</div>' +
        '<div class="ourg-why">' + (x.u.src === 'ai' ? '🤖 ' : '🔤 ') + esc(text(x.u)) + (x.u.q ? '<small>「' + esc(x.u.q) + '」</small>' : '') + '</div>' +
        '<div class="ourg-a"><button type="button" class="opm-link" data-omc="open" data-t="' + esc(x.r.target) + '" data-title="' + esc(t) + '">チャットで開く ›</button>' +
        (S.noAck ? '' : '<button type="button" class="opm-btn" data-ourg="ack" data-id="' + esc(x.r.id) + '">✓ 対応した</button>') + '</div></li>';
    }).join('') + '</ul>' + (S.noAck ? '<p class="ourg-perm is-off">［対応した］は、サーバーの準備（SQL）が終わると使えます。</p>' : '');
  }
  function renderPop() { const p = document.getElementById('ourgPop'); if (p) p.innerHTML = popHtml(); }
  function openPop() {
    const b = ensureBtn(); if (!b) return;
    let p = document.getElementById('ourgPop');
    if (!p) { p = document.createElement('div'); p.id = 'ourgPop'; p.className = 'ourg-pop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', '急ぎのメール'); document.body.appendChild(p); }
    const r = b.getBoundingClientRect();
    p.style.top = Math.round(r.bottom + window.scrollY + 6) + 'px';
    p.style.right = Math.max(8, Math.round(document.documentElement.clientWidth - r.right)) + 'px';
    p.hidden = false; S.open = true; b.setAttribute('aria-expanded', 'true');
    renderPop();
    refresh();
  }
  function closePop() { const p = document.getElementById('ourgPop'); if (p) p.hidden = true; S.open = false; const b = document.getElementById('hdrUrgentBtn'); if (b) b.setAttribute('aria-expanded', 'false'); }

  // ［対応した］／［戻す］。戻り値＝成功したか
  async function ack(id, undo) {
    const c = client(); if (!c || !id) return false;
    // ⑧ の SQL（ops_chat_handled＝どのメールにも使える・急ぎの記録もそろえる）が無ければ、急ぎ用の関数で
    let { data, error } = await c.rpc('ops_chat_handled', { p_id: id, p_undo: !!undo });
    if (error && /ops_chat_handled|42883|PGRST202/.test((error.code || '') + (error.message || ''))) ({ data, error } = await c.rpc('ops_chat_urgent_ack', { p_id: id, p_undo: !!undo }));
    if (error) {
      if (typeof window.showToast === 'function') window.showToast(/ops_chat_urgent_ack|42883|PGRST202/.test((error.code || '') + (error.message || '')) ? '［対応した］は、サーバーの準備（SQL）が終わると使えます' : '記録できませんでした：' + (error.message || error.code), 'error');
      return false;
    }
    S.list = undo ? S.list : S.list.filter(x => x.r.id !== id);
    paint();
    if (undo) refresh();
    document.dispatchEvent(new CustomEvent('ops:urgent-ack', { detail: { id, ack: undo ? null : (data || { by: '', at: new Date().toISOString() }) } }));
    return true;
  }

  document.addEventListener('click', e => {
    const b = e.target && e.target.closest ? e.target.closest('[data-ourg]') : null;
    if (b) {
      const a = b.dataset.ourg;
      if (a === 'close') closePop();
      else if (a === 'perm') askPermission();
      else if (a === 'ack') { b.disabled = true; ack(b.dataset.id).then(ok => { if (!ok) b.disabled = false; }); }
      return;
    }
    // ［チャットで開く ›］を押したら、この小窓は閉じる（チャットの上に残って ✕ を押し直していたため・2026-12）
    if (S.open && e.target.closest && e.target.closest('#ourgPop [data-omc="open"]')) { setTimeout(closePop, 0); return; }
    if (S.open && !(e.target.closest && (e.target.closest('#ourgPop') || e.target.closest('#hdrUrgentBtn')))) closePop();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.open) closePop(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });

  function start() {
    if (S.timer) return;
    S.timer = setInterval(refresh, POLL_MS);
    setTimeout(refresh, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  window.opsUrgentOf = of;
  window.opsUrgentText = text;
  window.opsUrgentAck = ack;
  window.opsUrgentRefresh = refresh;
  window.opsUrgentCount = () => S.list.length;
})();
