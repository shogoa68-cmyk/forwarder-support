/* mentions.js — 🔔 メンバーどうしのメンション（@名前）と、その知らせ（2026-12）
 *
 * ① 書く：案件チャットの書き込み（#omcIn）・📞 電話メモ（#oclDec・#oclNext）・見積の申し送り（#cpChatInput・#qspChatInput・.ccc-input）で
 *    「@」と打つと、チームのメンバーの候補が出る（↑↓で選ぶ・Enter／Tab で入れる・Esc で閉じる）。「@みんな」は自分以外の全員。
 * ② 送る：書き込みを保存したあと、各画面が window.mentionNotify({ src, target, refId, body, label }) を呼ぶ。
 *    本文から「@名前」を探し、相手 1 人につき 1 行を表 team_mentions（docs/sql/team-mentions.sql）へ入れる。
 *    src＝'chat'（案件チャット・target は q:…／j:…）／'comment'（申し送り・target は見積の id）
 * ③ 知らせる：ヘッダーの［🔔 N］（#hdrMentionBtn）＝まだ見ていない自分あての件数。押すと一覧（#mtnPop）。
 *    新しく届いたら右下のトースト、画面を見ていないときはブラウザの通知（許可されていれば・🔥 急ぎと同じしくみ）。
 *    その案件のチャット・申し送りを開いたら、そこへのメンションは「見た」にする。
 * 通信量（Egress）：読むのは「自分あて・まだ見ていない分」の小さな列だけ（ふだんは 0 件）。1 分ごと、裏のタブは 5 分ごと。
 *    「最近（14 日）」は一覧でそのタブを開いたときだけ読む。名簿（allowed_emails の email だけ）は 30 分に 1 回。
 * SQL を流していない間は、何も出さず、何も送らない（送った人には 1 回だけ「準備がまだ」と出す）。
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const me = () => String((typeof window.cloudCurrentEmail === 'function' && window.cloudCurrentEmail()) || '').toLowerCase();
  const nameOf = e => { const n = typeof window.cloudNameFor === 'function' ? window.cloudNameFor(e) : ''; return String(n && n !== '—' ? n : String(e || '').split('@')[0]); };
  const toast = (m, t, ms, act) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms || 3000, act || null); };
  const isMissing = err => !!err && (/42P01|PGRST205|PGRST204/.test(String(err.code || '')) || /does not exist|Could not find the table|schema cache/i.test(String(err.message || '')));

  const INPUTS = '#omcIn, #oclDec, #oclNext, #cpChatInput, #qspChatInput, .ccc-input';
  const ALL_KEYS = ['みんな', '全員', 'all'];
  const POLL_MS = 60000, POLL_HIDDEN_MS = 300000, MEMBERS_MS = 30 * 60000, RECENT_DAYS = 14;
  const COLS = 'id,from_email,src,target,ref_id,label,snippet,created_at';
  const LS_SEEN = 'fwd.mentionNotified_v1';   // ブラウザの通知・トーストを出した最後の時刻（端末ごと・同じものを 2 回知らせない）

  const S = { list: [], recent: null, missing: false, loading: null, at: 0, open: false, tab: 'new', first: true, timer: 0, warned: false };
  const MB = { list: null, at: 0, loading: null };

  // ---- 名簿（自分以外も含む）----
  async function loadMembers(force) {
    const c = client(); if (!c || !me()) return [];
    if (!force && MB.list && Date.now() - MB.at < MEMBERS_MS) return MB.list;
    if (MB.loading) return MB.loading;
    MB.loading = (async () => {
      try {
        const { data, error } = await c.from('allowed_emails').select('email');
        if (!error && Array.isArray(data)) { MB.list = data.map(r => String(r.email || '').toLowerCase()).filter(Boolean); MB.at = Date.now(); }
      } catch (e) { /* 前の名簿のまま */ }
      MB.loading = null;
      return MB.list || [];
    })();
    return MB.loading;
  }
  const others = () => (MB.list || []).filter(e => e !== me());

  // ---- 本文から相手を探す（長い名前から先に・前が英数字の「@」はメールアドレスなので数えない）----
  function parse(body, list) {
    const mails = (list || MB.list || []).filter(Boolean);
    let low = norm(body);
    if (low.indexOf('@') < 0) return [];
    const keys = [];
    mails.forEach(e => {
      const n = norm(nameOf(e)).trim(), local = norm(e.split('@')[0]);
      [n, n.replace(/\s+/g, ''), local].forEach(k => { if (k) keys.push({ k, e }); });
    });
    ALL_KEYS.forEach(k => keys.push({ k: norm(k), e: '*' }));
    keys.sort((a, b) => b.k.length - a.k.length);
    const out = new Set();
    keys.forEach(({ k, e }) => {
      const pat = '@' + k;
      let i = low.indexOf(pat);
      while (i >= 0) {
        const prev = i > 0 ? low.charAt(i - 1) : '';
        if (!/[a-z0-9._%+-]/.test(prev)) {
          if (e === '*') mails.forEach(x => out.add(x)); else out.add(e);
          low = low.slice(0, i) + ' '.repeat(pat.length) + low.slice(i + pat.length);   // 短い名前が同じ所に重ねて当たらないように消す
        }
        i = low.indexOf(pat, i + 1);
      }
    });
    out.delete(me());
    return Array.from(out);
  }

  function autoLabel(src, target) {
    try {
      if (src === 'chat' && typeof window.opsTargetTitle === 'function') return String(window.opsTargetTitle(target) || '');
      const rows = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
      const id = src === 'chat' ? String(target).replace(/^q:/, '') : String(target);
      const r = (rows || []).find(x => String(x.id) === id);
      if (r) { const f = (r.data && r.data.fields) || {}; return String(f['qf-case-name'] || r.name || '').trim(); }
    } catch (e) { /* 名前なしで送る */ }
    return '';
  }

  // ---- 送る（各画面が保存のあとに呼ぶ）----
  async function notify(o) {
    o = o || {};
    const c = client(), body = String(o.body || ''), src = o.src === 'comment' ? 'comment' : 'chat', target = String(o.target || '');
    if (!c || !me() || !target || !/[@＠]/.test(body)) return 0;
    const list = await loadMembers();
    const to = parse(body, list);
    if (!to.length) return 0;
    const label = String(o.label || autoLabel(src, target) || '').slice(0, 120);
    const snippet = body.replace(/\s+/g, ' ').trim().slice(0, 300);
    const rows = to.map(e => ({ to_email: e, src, target: target.slice(0, 200), ref_id: o.refId ? String(o.refId).slice(0, 80) : null, label, snippet }));
    try {
      const { error } = await c.from('team_mentions').insert(rows);
      if (error) {
        if (isMissing(error)) { if (!S.warned) { S.warned = true; toast('🔔 メンションの知らせは、サーバーの準備（docs/sql/team-mentions.sql）が終わると届きます', 'warn', 5000); } }
        else toast('🔔 メンションを知らせられませんでした：' + (error.message || error.code), 'warn', 5000);
        return 0;
      }
    } catch (e) { toast('🔔 メンションを知らせられませんでした（つながりませんでした）', 'warn', 4000); return 0; }
    const names = to.map(nameOf);
    toast('🔔 ' + (names.length > 3 ? names.slice(0, 3).join('・') + ' ほか ' + (names.length - 3) + ' 人' : names.join('・')) + ' さんに知らせました', 'success', 2600);
    return to.length;
  }

  // =================== ① 「@」で名前を選ぶ ===================
  const AC = { el: null, input: null, q: '', from: 0, items: [], idx: 0 };
  function acEl() {
    if (AC.el) return AC.el;
    const d = document.createElement('div');
    d.id = 'mtnAc'; d.className = 'mtn-ac ui-pop'; d.setAttribute('role', 'listbox'); d.setAttribute('aria-label', 'メンションする人'); d.hidden = true;
    d.addEventListener('mousedown', e => {   // 入力欄から焦点を外さない
      const it = e.target.closest && e.target.closest('[data-mtn-i]'); e.preventDefault();
      if (it) pick(+it.dataset.mtnI);
    });
    document.body.appendChild(d);
    return (AC.el = d);
  }
  function acClose() { if (AC.el) AC.el.hidden = true; AC.input = null; AC.items = []; }
  function acItems(q) {
    const nq = norm(q), all = { e: '*', name: 'みんな', sub: '自分以外の全員（' + others().length + ' 人）' };
    const ms = others().map(e => ({ e, name: nameOf(e), sub: e }))
      .filter(m => !nq || norm(m.name).replace(/\s+/g, '').indexOf(nq) >= 0 || norm(m.e).indexOf(nq) >= 0)
      .sort((a, b) => a.name.localeCompare(b.name, 'ja'));
    // 漢字の名前は「@た」のような読みでは絞れないので、合う人がいなければ全員を出す（↑↓ で選べる・変換して「@田中」にすれば絞れる）
    AC.loose = !ms.length && !!nq;
    const base = AC.loose ? others().map(e => ({ e, name: nameOf(e), sub: e })).sort((a, b) => a.name.localeCompare(b.name, 'ja')) : ms;
    const out = base.slice(0, 8);
    if ((AC.loose || ALL_KEYS.some(k => !nq || norm(k).indexOf(nq) === 0)) && others().length > 1) out.push(all);
    return out;
  }
  function acPaint() {
    const d = acEl(), inp = AC.input; if (!inp) return;
    if (!AC.items.length) {
      d.innerHTML = MB.list ? '<div class="mtn-ac-none">「' + esc(AC.q) + '」に合うメンバーがいません</div>' : '<div class="mtn-ac-none">メンバーを読み込んでいます…</div>';
    } else {
      d.innerHTML = '<div class="mtn-ac-h">🔔 知らせる人を選ぶ <small>' + (AC.loose ? '名前で絞れないので全員を出しています' : '↑↓ で選んで Enter') + '</small></div>' + AC.items.map((m, i) =>
        '<div class="mtn-ac-i' + (i === AC.idx ? ' is-on' : '') + '" role="option" aria-selected="' + (i === AC.idx) + '" data-mtn-i="' + i + '">' +
        '<span class="mtn-av" aria-hidden="true">' + esc(m.e === '*' ? '👥' : m.name.charAt(0)) + '</span>' +
        '<span class="mtn-ac-n">@' + esc(m.name) + '</span><small>' + esc(m.sub) + '</small></div>').join('');
    }
    const r = inp.getBoundingClientRect(), vh = window.innerHeight || 800, h = Math.min(320, 40 + Math.max(1, AC.items.length) * 40);
    const below = vh - r.bottom > h + 8 || r.top < h + 8;
    d.style.left = Math.max(8, Math.min(r.left, (window.innerWidth || 1000) - 300)) + 'px';
    d.style.top = (below ? r.bottom + 4 : Math.max(8, r.top - h - 4)) + 'px';
    d.hidden = false;
  }
  function acCheck(inp) {
    const pos = typeof inp.selectionStart === 'number' ? inp.selectionStart : String(inp.value).length;
    const before = String(inp.value || '').slice(0, pos);
    const m = /(^|[\s\u3000(（「『、。,])[@＠]([^\s\u3000@＠]{0,20})$/.exec(before);
    if (!m) { if (AC.input === inp) acClose(); return; }
    if (!me()) return;
    AC.input = inp; AC.q = m[2]; AC.from = pos - m[2].length - 1;
    AC.items = acItems(AC.q); if (AC.idx >= AC.items.length) AC.idx = 0;
    acPaint();
    if (!MB.list) loadMembers().then(() => { if (AC.input === inp) { AC.items = acItems(AC.q); acPaint(); } });
  }
  function pick(i) {
    const inp = AC.input, m = AC.items[i]; if (!inp || !m) return;
    const v = String(inp.value || ''), pos = typeof inp.selectionStart === 'number' ? inp.selectionStart : v.length;
    const ins = '@' + m.name + ' ';
    inp.value = v.slice(0, AC.from) + ins + v.slice(pos);
    const at = AC.from + ins.length;
    try { inp.setSelectionRange(at, at); } catch (e) { /* 何もしない */ }
    acClose();
    inp.dispatchEvent(new Event('input', { bubbles: true }));   // 画面の状態（電話メモの F など）にも入れる
    inp.focus();
  }
  document.addEventListener('input', e => { const t = e.target; if (t && t.matches && t.matches(INPUTS)) acCheck(t); }, true);
  window.addEventListener('keydown', e => {   // window で先に受け取る（入力中の窓の見張り・送信より前）
    if (!AC.input || !AC.el || AC.el.hidden || e.target !== AC.input || e.isComposing || e.keyCode === 229) return;
    const n = AC.items.length;
    if (e.key === 'ArrowDown' && n) { AC.idx = (AC.idx + 1) % n; acPaint(); }
    else if (e.key === 'ArrowUp' && n) { AC.idx = (AC.idx - 1 + n) % n; acPaint(); }
    else if ((e.key === 'Enter' || e.key === 'Tab') && n && !e.shiftKey) pick(AC.idx);
    else if (e.key === 'Escape') acClose();
    else return;
    e.preventDefault(); e.stopImmediatePropagation();   // 送信（Enter）・窓を閉じる（Esc）より先に受け取る
  }, true);
  document.addEventListener('focusout', e => { if (e.target === AC.input) setTimeout(() => { if (AC.input && document.activeElement !== AC.input) acClose(); }, 120); }, true);
  document.addEventListener('click', e => { if (AC.input && AC.el && !AC.el.hidden && e.target !== AC.input && !(e.target.closest && e.target.closest('#mtnAc'))) acClose(); }, true);
  window.addEventListener('resize', () => { if (AC.input && AC.el && !AC.el.hidden) acPaint(); });
  window.addEventListener('scroll', () => { if (AC.input && AC.el && !AC.el.hidden) acPaint(); }, true);

  // =================== ③ 知らせる（🔔） ===================
  const ms = v => { const t = Date.parse(v || ''); return isNaN(t) ? 0 : t; };
  function ago(iso) {
    const d = Date.now() - ms(iso);
    if (d < 60000) return 'たった今';
    if (d < 3600000) return Math.floor(d / 60000) + ' 分前';
    if (d < 86400000) return Math.floor(d / 3600000) + ' 時間前';
    const t = new Date(ms(iso)); return (t.getMonth() + 1) + '/' + t.getDate() + ' ' + String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
  }
  const canNotify = () => typeof window.Notification === 'function';
  function lastNotified() { try { return +localStorage.getItem(LS_SEEN + ':' + me()) || 0; } catch (e) { return 0; } }
  function setLastNotified(t) { try { localStorage.setItem(LS_SEEN + ':' + me(), String(t)); } catch (e) { /* 何もしない */ } }

  async function load() {
    const c = client(), my = me();
    if (!c || !my || S.missing) { paint(); return; }
    if (S.loading) return S.loading;
    S.loading = (async () => {
      try {
        const { data, error } = await c.from('team_mentions').select(COLS).eq('to_email', my).is('seen_at', null).order('created_at', { ascending: false }).limit(30);
        if (error) { if (isMissing(error)) S.missing = true; }
        else { S.at = Date.now(); arrived(Array.isArray(data) ? data : []); }
      } catch (e) { /* つながらない間は前のまま */ }
      S.loading = null;
      paint();
    })();
    return S.loading;
  }
  // 新しく届いたものを知らせる（トースト・画面を見ていないときはブラウザの通知）
  function arrived(rows) {
    const last = lastNotified();
    const fresh = rows.filter(r => ms(r.created_at) > last);
    S.list = rows;
    if (!rows.length) { S.first = false; return; }
    const top = Math.max.apply(null, rows.map(r => ms(r.created_at)));
    if (S.first && !last) {   // この端末で初めて：たまっている分は 1 回だけまとめて知らせる
      S.first = false; setLastNotified(top);
      toast('🔔 あなたあてのメンションが ' + rows.length + ' 件あります', 'info', 6000, { label: '見る', fn: openPop });
      return;
    }
    S.first = false;
    if (!fresh.length) return;
    setLastNotified(Math.max(top, last));
    const away = document.visibilityState === 'hidden' || (typeof document.hasFocus === 'function' && !document.hasFocus());
    fresh.slice(0, 3).forEach(r => {
      const who = nameOf(r.from_email), where = (r.src === 'comment' ? '申し送り' : '案件チャット') + (r.label ? '「' + r.label + '」' : '');
      toast('🔔 ' + who + ' さんから：' + where, 'info', 8000, { label: '開く', fn: () => go(r) });
      if (away && canNotify() && Notification.permission === 'granted') {
        try {
          const n = new Notification('🔔 ' + who + ' さんからメンション', { body: where + '\n' + String(r.snippet || '').slice(0, 120), tag: 'mtn-' + r.id });
          n.onclick = () => { try { window.focus(); } catch (e) { /* 何もしない */ } go(r); n.close(); };
        } catch (e) { /* 通知を出せない端末 */ }
      }
    });
    if (fresh.length > 3) toast('🔔 ほかに ' + (fresh.length - 3) + ' 件のメンションがあります', 'info', 6000, { label: '見る', fn: openPop });
  }
  async function loadRecent() {
    const c = client(), my = me(); if (!c || !my || S.missing) return;
    try {
      const since = new Date(Date.now() - RECENT_DAYS * 86400000).toISOString();
      const { data, error } = await c.from('team_mentions').select(COLS + ',seen_at').eq('to_email', my).gte('created_at', since).order('created_at', { ascending: false }).limit(40);
      if (!error) S.recent = Array.isArray(data) ? data : [];
    } catch (e) { /* 何もしない */ }
    if (S.open) renderPop();
  }
  async function markSeen(ids) {
    ids = (ids || []).filter(Boolean); if (!ids.length) return;
    const now = new Date().toISOString();
    S.list = S.list.filter(r => ids.indexOf(r.id) < 0);
    if (S.recent) S.recent.forEach(r => { if (ids.indexOf(r.id) >= 0 && !r.seen_at) r.seen_at = now; });
    paint();
    const c = client(); if (!c) return;
    try { await c.from('team_mentions').update({ seen_at: now }).in('id', ids); } catch (e) { /* 次の読み込みでまた出る */ }
  }
  function seenWhere(src, target) {
    const ids = S.list.filter(r => r.src === src && String(r.target) === String(target)).map(r => r.id);
    if (ids.length) markSeen(ids);
  }

  // その場所へ移る
  function go(r) {
    markSeen([r.id]); closePop();
    if (r.src === 'chat') {
      const t = r.target, title = r.label || '';
      const run = () => { if (typeof window.opsMailOpen === 'function') window.opsMailOpen(t, title); else toast('案件チャットを開けませんでした', 'warn'); };
      if (typeof window.opsMailOpen !== 'function' && typeof window.lazyLoad === 'function') Promise.resolve(window.lazyLoad('ops')).then(run, run); else run();
      return;
    }
    const btn = document.querySelector('.cat-btn[aria-controls="tab-quote-make"]');
    if (!document.querySelector('#tab-quote-make.active') && typeof window.switchCategory === 'function') window.switchCategory('quote', btn);
    setTimeout(() => {   // 見積の中身の窓を開き、右側を［💬 チャット］（申し送り）にする
      if (typeof window.cloudPreviewPreset !== 'function') return;
      Promise.resolve(window.cloudPreviewPreset(encodeURIComponent(r.target))).then(() => { if (typeof window.cpSwitchRightPane === 'function') window.cpSwitchRightPane('chat'); }, () => {});
    }, 0);
  }

  function ensureBtn() {
    let b = $('hdrMentionBtn'); if (b) return b;
    const auth = $('cloudHeaderAuth'); if (!auth || !auth.parentNode) return null;
    b = document.createElement('button');
    b.type = 'button'; b.id = 'hdrMentionBtn'; b.className = 'hdr-roadmap hdr-mention'; b.hidden = true;
    b.setAttribute('aria-haspopup', 'dialog');
    b.addEventListener('click', e => { e.preventDefault(); S.open ? closePop() : openPop(); });
    const nm = $('hdrNewMailBtn'), urg = $('hdrUrgentBtn');
    const before = [nm, urg].find(x => x && x.parentNode === auth.parentNode) || auth;
    auth.parentNode.insertBefore(b, before);
    return b;
  }
  function paint() {
    const b = ensureBtn();
    if (b) {
      const n = S.list.length;
      b.hidden = !me() || S.missing;
      b.classList.toggle('is-zero', !n);
      b.innerHTML = n ? '🔔<span class="hdr-w"> メンション</span> <b class="mtn-n">' + n + '</b>' : '🔔';
      b.title = n ? 'あなたあてのメンションが ' + n + ' 件あります' : 'メンション（あなたあての @ はありません）';
      b.setAttribute('aria-label', n ? 'メンション ' + n + ' 件' : 'メンション（0 件）');
    }
    if (S.open) renderPop();
  }
  function itemHtml(r, seenTab) {
    const who = nameOf(r.from_email);
    const where = r.src === 'comment' ? '📝 申し送り' : '💬 案件チャット';
    let snip = esc(r.snippet || '');
    const myName = esc(nameOf(me()));
    if (myName) snip = snip.split('@' + myName).join('<mark>@' + myName + '</mark>');
    return '<li class="mtn-i' + (seenTab && r.seen_at ? ' is-seen' : '') + '">' +
      '<div class="mtn-i-h"><span class="mtn-av" aria-hidden="true">' + esc(who.charAt(0)) + '</span><b>' + esc(who) + '</b><small>' + esc(ago(r.created_at)) + '</small></div>' +
      '<div class="mtn-i-w">' + where + (r.label ? ' ・ ' + esc(r.label) : '') + '</div>' +
      '<div class="mtn-i-b">' + snip + '</div>' +
      '<div class="mtn-i-a"><button type="button" class="ui-btn is-text" data-mtn-a="go" data-id="' + esc(r.id) + '">開く ›</button>' +
      (!r.seen_at ? '<button type="button" class="ui-btn is-text" data-mtn-a="seen" data-id="' + esc(r.id) + '">見たことにする</button>' : '<small class="mtn-seen">✓ 見た</small>') + '</div></li>';
  }
  function popHtml() {
    const head = '<div class="mtn-h"><b>🔔 メンション</b><button type="button" class="mtn-x" data-mtn-a="close" aria-label="閉じる">✕</button></div>';
    const tab = S.tab === 'recent' ? 'recent' : 'new';
    const tabs = '<div class="mtn-tabs" role="tablist"><button type="button" role="tab" data-mtn-a="tab" data-v="new" aria-selected="' + (tab === 'new') + '">まだ見ていない ' + S.list.length + '</button>' +
      '<button type="button" role="tab" data-mtn-a="tab" data-v="recent" aria-selected="' + (tab === 'recent') + '">最近 ' + RECENT_DAYS + ' 日</button></div>';
    const perm = canNotify() ? Notification.permission : 'none';
    const opt = perm === 'default' ? '<div class="mtn-opt"><span>画面を見ていないときも知らせます</span><button type="button" class="ui-btn" data-mtn-a="perm">🔔 パソコンへの通知を許可する</button></div>'
      : perm === 'denied' ? '<div class="mtn-opt"><small>🔕 このブラウザでは通知が止められています（アプリの中の 🔔 には出ます）</small></div>' : '';
    const how = '<p class="mtn-how">書き込み・申し送りで <b>@</b> と打つと、知らせる人を選べます（<b>@みんな</b>＝全員）。</p>';
    if (tab === 'recent') {
      const L = S.recent;
      return head + tabs + (L == null ? '<p class="mtn-none">読み込んでいます…</p>' : !L.length ? '<p class="mtn-none">最近 ' + RECENT_DAYS + ' 日のメンションはありません。</p>' : '<ul class="mtn-l">' + L.map(r => itemHtml(r, true)).join('') + '</ul>') + how;
    }
    if (!S.list.length) return head + tabs + opt + '<p class="mtn-none">まだ見ていないメンションはありません。</p>' + how;
    return head + tabs + opt + '<ul class="mtn-l">' + S.list.map(r => itemHtml(r, false)).join('') + '</ul>' +
      '<div class="mtn-foot"><button type="button" class="ui-btn" data-mtn-a="seenall">✓ ぜんぶ見たことにする</button></div>' + how;
  }
  function renderPop() { const p = $('mtnPop'); if (p) p.innerHTML = popHtml(); }
  function openPop() {
    const b = ensureBtn(); if (!b) return;
    let p = $('mtnPop');
    if (!p) { p = document.createElement('div'); p.id = 'mtnPop'; p.className = 'mtn-pop ui-pop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'メンション'); document.body.appendChild(p); }
    const r = b.getBoundingClientRect();
    p.style.top = Math.round(r.bottom + window.scrollY + 6) + 'px';
    p.style.right = Math.max(8, Math.round(document.documentElement.clientWidth - r.right)) + 'px';
    p.hidden = false; S.open = true; b.setAttribute('aria-expanded', 'true');
    renderPop();
    if (Date.now() - S.at > 15000) load();
    if (S.tab === 'recent') loadRecent();
  }
  function closePop() { const p = $('mtnPop'); if (p) p.hidden = true; S.open = false; const b = $('hdrMentionBtn'); if (b) b.setAttribute('aria-expanded', 'false'); }

  const byId = id => S.list.find(r => r.id === id) || (S.recent || []).find(r => r.id === id) || null;
  document.addEventListener('click', e => {
    const b = e.target && e.target.closest ? e.target.closest('[data-mtn-a]') : null;
    if (b) {
      const a = b.dataset.mtnA;
      if (a === 'close') closePop();
      else if (a === 'go') { const r = byId(b.dataset.id); if (r) go(r); }
      else if (a === 'seen') markSeen([b.dataset.id]);
      else if (a === 'seenall') markSeen(S.list.map(r => r.id));
      else if (a === 'tab') { S.tab = b.dataset.v === 'recent' ? 'recent' : 'new'; renderPop(); if (S.tab === 'recent') loadRecent(); }
      else if (a === 'perm' && canNotify()) Promise.resolve(Notification.requestPermission()).catch(() => {}).then(renderPop);
      return;
    }
    if (S.open && !(e.target.closest && (e.target.closest('#mtnPop') || e.target.closest('#hdrMentionBtn')))) closePop();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.open) closePop(); });

  // その場所を開いたら「見た」にする
  document.addEventListener('ops:mail-open', e => { const d = e.detail || {}; if (d.target) seenWhere('chat', d.target); });
  document.addEventListener('cloud:preview-open', e => { const d = e.detail || {}; if (d.id) seenWhere('comment', d.id); });

  // 読み込みの間合い：見ている間は 1 分ごと・裏のタブは 5 分ごと。ログインしていない間は読まない
  function schedule() {
    clearTimeout(S.timer);
    S.timer = setTimeout(async () => { if (me() && !S.missing) await load(); else paint(); schedule(); }, document.visibilityState === 'hidden' ? POLL_HIDDEN_MS : POLL_MS);
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && me() && !S.missing && Date.now() - S.at > 30000) load(); schedule(); });
  // ログインを待って最初の 1 回（ログイン後すぐ・数秒ごとに 1 分まで確かめる。通信はログインしてから）
  let tries = 0;
  (function boot() {
    if (me()) { load(); loadMembers(); schedule(); return; }
    if (++tries < 30) setTimeout(boot, 2000); else schedule();
  })();

  window.mentionNotify = notify;
  window.mentionAcOpen = () => !!(AC.input && AC.el && !AC.el.hidden);
  window.mentionParse = (body, list) => parse(body, list);
  window.mentionState = () => ({ unseen: S.list.length, missing: S.missing, members: (MB.list || []).length });
  window.mentionRefresh = load;
})();
