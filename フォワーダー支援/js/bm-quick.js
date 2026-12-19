/* ============================================================
   bm-quick.js — ⭐ よく使うリンク（クイックアクセス・2026-12）
   ------------------------------------------------------------
   ヘッダーの［⭐ よく使う］から、リンク集（bookmarks）のよく使うリンクを
   どの画面からでもすぐ開けるようにする小窓。
   ・並び：🚢 この案件（見積の入力画面のときだけ・今の案件の船会社のリンク）
          → 📌 ピン留め（☆ を押したもの・押した順）
          → 🕘 自分がよく使う（自分のクリック数の多い順）
          → 👥 チームでよく使う（チーム全員のクリック数の多い順）
     クリック数は既存の bookmark_clicks（bookmarks.js bmEnsureClickCounts／bmClickInfo・直近 90 日）。
     リンクには data-bm-click を付けるので、ここから開いても今までどおり 1 回として数える。
   ・種類のチップ（スケジュール・サーチャージ・追跡・ブッキング…）で絞る、会社名・リンク名で探す。
   ・ピン留めはこの端末だけ（localStorage fwd.bmQuickPins_v1・SQL 不要）。
   ・近道キー：Alt+B（Mac は Option+B）で開閉。探す欄で Enter＝いちばん上を開く、↓↑ で選ぶ、Esc で閉じる。
   ・スマホ（〜600px）は下から出るシート。
   ・ログインしていない間はボタンを出さない。
   窓口：window.bmQuick = { open, close, toggle, pins, state }
   ============================================================ */
(function () {
  'use strict';
  if (window.bmQuick) return;

  var PIN_KEY = 'fwd.bmQuickPins_v1';
  var ROWS_TTL = 10 * 60 * 1000;
  var N_MINE = 8, N_TEAM = 8, N_CASE = 6, N_SEARCH = 40;
  var FN_CHIPS = ['スケジュール', '輸出サーチャージ', '輸入サーチャージ', 'コンテナ追跡', 'ブッキング', 'CY OPEN/CUT', 'レート'];
  var S = { open: false, rows: null, rowsAt: 0, loading: false, fn: '', q: '', err: '' };

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var loggedIn = function () { return typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn(); };
  var httpUrl = function (u) { return (window.SharedFmt && SharedFmt.httpUrl) ? SharedFmt.httpUrl(u) : (/^https?:\/\//i.test(u || '') ? u : ''); };
  var clicks = function (id) { return typeof window.bmClickInfo === 'function' ? window.bmClickInfo(id) : { total: 0, mine: 0 }; };
  var isPhone = function () { return (window.innerWidth || 1200) <= 600; };

  // ---------------- ピン留め（この端末だけ） ----------------
  function pins() { try { var a = JSON.parse(localStorage.getItem(PIN_KEY) || '[]'); return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string'; }) : []; } catch (e) { return []; } }
  function setPins(a) { try { localStorage.setItem(PIN_KEY, JSON.stringify(a.slice(0, 50))); } catch (e) { /* 保存できない端末は今の画面だけ */ } }
  function togglePin(id) { var a = pins(), i = a.indexOf(id); if (i >= 0) a.splice(i, 1); else a.push(id); setPins(a); }

  // ---------------- 読み込み ----------------
  async function load(force) {
    if (S.loading) return;
    if (!force && S.rows && Date.now() - S.rowsAt < ROWS_TTL) return;
    var db = window.SupabaseClient; if (!db) { S.err = 'まだ準備ができていません。少し待ってからもう一度押してください。'; return; }
    S.loading = true; S.err = '';
    try {
      var res = await db.from('bookmarks').select('id, label, url, carrier, carrier_type, function, note, file_path, file_name, mime_type');
      if (res.error) { S.err = 'リンク集を読めませんでした（' + (res.error.message || 'エラー') + '）'; }
      else { S.rows = (res.data || []).filter(function (r) { return r && r.id && (httpUrl(r.url) || r.file_path); }); S.rowsAt = Date.now(); }
      if (typeof window.bmEnsureClickCounts === 'function') { try { await window.bmEnsureClickCounts(); } catch (e) { /* 回数が無くても出せる */ } }
    } finally { S.loading = false; }
  }

  // ---------------- 並べる ----------------
  function fnOk(r) { return !S.fn || (r.function || '') === S.fn; }
  function textOk(r) {
    var q = S.q.trim().toLowerCase(); if (!q) return true;
    return [r.carrier, r.label, r.function, r.file_name].join(' ').toLowerCase().indexOf(q) >= 0;
  }
  // 見積の入力画面のときだけ、今の案件の船会社のリンク（右側「この案件のリンク」と同じ元＝getCarrierLinkData）
  function caseItems() {
    var tab = document.querySelector('.tab-content.active');
    if (!tab || tab.id !== 'tab-quote-make' || document.body.classList.contains('qp-dash-active')) return [];
    if (typeof window.getCarrierLinkData !== 'function') return [];
    var out = [], seen = {};
    try {
      window.getCarrierLinkData().forEach(function (g) {
        (g.links || []).forEach(function (l) {
          if (!l.bmId || seen[l.bmId]) return; seen[l.bmId] = 1;
          out.push({ id: l.bmId, label: l.label, url: l.url, carrier: l.carrier || g.name, function: l.fn, file_path: l.filePath, file_name: l.fileName, mime_type: l.mimeType });
        });
      });
    } catch (e) { return []; }
    return out.filter(function (r) { return (httpUrl(r.url) || r.file_path) && fnOk(r); })
      .sort(function (a, b) { return clicks(b.id).total - clicks(a.id).total; }).slice(0, N_CASE);
  }
  function sections() {
    var rows = S.rows || [], byId = {};
    rows.forEach(function (r) { byId[r.id] = r; });
    if (S.q.trim()) {
      var hit = rows.filter(function (r) { return fnOk(r) && textOk(r); })
        .sort(function (a, b) { return clicks(b.id).total - clicks(a.id).total || String(a.carrier || '').localeCompare(String(b.carrier || ''), 'ja'); });
      return [{ key: 'search', title: '🔍 見つかったリンク', items: hit.slice(0, N_SEARCH), more: Math.max(0, hit.length - N_SEARCH) }];
    }
    var used = {}, out = [];
    var take = function (a) { return a.filter(function (r) { if (used[r.id]) return false; used[r.id] = 1; return true; }); };
    var cs = take(caseItems());
    if (cs.length) out.push({ key: 'case', title: '🚢 この案件', items: cs });
    var pn = take(pins().map(function (id) { return byId[id]; }).filter(function (r) { return r && fnOk(r); }));
    if (pn.length) out.push({ key: 'pin', title: '📌 ピン留め', items: pn });
    var mine = take(rows.filter(function (r) { return fnOk(r) && !used[r.id] && clicks(r.id).mine > 0; })
      .sort(function (a, b) { return clicks(b.id).mine - clicks(a.id).mine; }).slice(0, N_MINE));
    if (mine.length) out.push({ key: 'mine', title: '🕘 自分がよく使う', items: mine });
    var team = take(rows.filter(function (r) { return fnOk(r) && !used[r.id] && clicks(r.id).total > 0; })
      .sort(function (a, b) { return clicks(b.id).total - clicks(a.id).total; }).slice(0, N_TEAM));
    if (team.length) out.push({ key: 'team', title: '👥 チームでよく使う', items: team });
    return out;
  }

  // ---------------- 描く ----------------
  function itemHtml(r, pinned) {
    var c = clicks(r.id), url = httpUrl(r.url);
    var cnt = c.total ? '<span class="bmq-cnt" title="直近 90 日のクリック（チーム ' + c.total + ' 回／自分 ' + c.mine + ' 回）">' + c.total + '回</span>' : '<span class="bmq-cnt"></span>';
    var body = '<span class="bmq-txt">' + (r.function ? '<span class="bmq-fn">' + esc(r.function) + '</span>' : '') +
      '<b class="bmq-car">' + esc(r.carrier || '汎用') + '</b> <span class="bmq-lb">' + esc(r.label || r.file_name || 'リンク') + '</span>' + (r.file_path ? ' <span class="bmq-file" aria-label="ファイル">📎</span>' : '') + '</span>';
    var link = r.file_path
      ? '<a href="#" class="bmq-a" data-bm-click="' + esc(r.id) + '" data-bmq-file="' + esc(encodeURIComponent(r.file_path)) + '">' + body + '</a>'
      : '<a href="' + esc(url) + '" class="bmq-a" target="_blank" rel="noopener" data-bm-click="' + esc(r.id) + '">' + body + '</a>';
    return '<li class="bmq-i"><button type="button" class="bmq-pin' + (pinned ? ' is-on' : '') + '" data-bmq-pin="' + esc(r.id) + '" aria-pressed="' + pinned + '" title="' + (pinned ? 'ピン留めを外す' : 'ピン留め（いちばん上に固定）') + '" aria-label="' + (pinned ? 'ピン留めを外す' : 'ピン留め') + '">' + (pinned ? '★' : '☆') + '</button>' + link + cnt + '</li>';
  }
  function chipsHtml() {
    var have = {}; (S.rows || []).forEach(function (r) { if (r.function) have[r.function] = 1; });
    var list = FN_CHIPS.filter(function (f) { return have[f]; });
    if (S.fn && list.indexOf(S.fn) < 0) list.push(S.fn);
    return '<div class="bmq-chips" role="group" aria-label="種類で絞る">' +
      ['', ...list].map(function (f) { return '<button type="button" class="bmq-chip" data-bmq-fn="' + esc(f) + '" aria-pressed="' + (S.fn === f) + '">' + esc(f || 'すべて') + '</button>'; }).join('') + '</div>';
  }
  function listHtml() {
    if (!S.rows && S.loading) return '<p class="bmq-none">読み込み中…</p>';
    if (S.err) return '<p class="bmq-none">' + esc(S.err) + '</p>';
    var P = pins(), secs = sections().filter(function (s) { return s.items.length; });
    if (!secs.length) {
      if (S.q.trim() || S.fn) return '<p class="bmq-none">見つかりませんでした。</p>';
      return '<p class="bmq-none">まだ開いたリンクがありません。リンク集のリンクを開くと、ここに多い順で並びます。</p>';
    }
    return secs.map(function (s) {
      return '<section class="bmq-sec bmq-sec-' + s.key + '"><h4>' + esc(s.title) + '</h4><ul class="bmq-l">' +
        s.items.map(function (r) { return itemHtml(r, P.indexOf(r.id) >= 0); }).join('') + '</ul>' +
        (s.more ? '<p class="bmq-more">ほかに ' + s.more + ' 件。言葉を足して絞ってください。</p>' : '') + '</section>';
    }).join('');
  }
  function popHtml() {
    return '<div class="bmq-grab" aria-hidden="true"></div>' +
      '<div class="bmq-h"><b>🔖 リンク（よく開く順）</b><button type="button" class="bmq-x" data-bmq-a="close" aria-label="閉じる">✕</button></div>' +
      '<div class="bmq-s"><input type="search" id="bmqSearch" class="bmq-q" placeholder="🔍 会社名・リンク名で探す" aria-label="会社名・リンク名で探す" autocomplete="off" data-mg-ignore value="' + esc(S.q) + '"></div>' +
      '<div id="bmqChips">' + chipsHtml() + '</div>' +
      '<div id="bmqList" class="bmq-list">' + listHtml() + '</div>' +
      '<div class="bmq-f"><span>☆ を押すとピン留め（この端末）・<kbd>Alt</kbd>+<kbd>B</kbd> で開閉</span><a href="#" data-bmq-a="all">🔖 リンク集をすべて見る ›</a></div>';
  }
  function renderList() { var l = $('bmqList'); if (l) l.innerHTML = listHtml(); var c = $('bmqChips'); if (c) c.innerHTML = chipsHtml(); }

  // ---------------- ボタン・小窓 ----------------
  function ensureBtn() {
    var b = $('hdrBmQuickBtn'); if (b) return b;
    var header = document.querySelector('.header'); if (!header) return null;
    var before = $('hdrMenu') || $('cloudHeaderAuth');
    if (!before || before.parentNode !== header) before = null;
    b = document.createElement('button');
    b.type = 'button'; b.id = 'hdrBmQuickBtn'; b.className = 'hdr-bmq'; b.hidden = true;
    b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false');
    b.title = 'リンク集のリンクをすぐ開く（よく開く順）・Alt+B';
    b.innerHTML = '🔖<span class="hdr-w"> リンク</span>';   // 2026-12 シンプル化：ホームの「マイ機能」と名前がかぶるため ⭐ よく使う → 🔖 リンク
    b.setAttribute('aria-label', 'リンク（よく開く順）');
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); toggle(); });
    header.insertBefore(b, before);
    return b;
  }
  function syncBtn() { var b = ensureBtn(); if (b) b.hidden = !loggedIn(); if (!loggedIn() && S.open) close(); }

  function place(p, b) {
    if (isPhone()) { p.style.top = ''; p.style.right = ''; p.style.left = ''; return; }
    var r = b.getBoundingClientRect();
    p.style.top = Math.round(r.bottom + window.scrollY + 6) + 'px';
    var right = Math.max(8, Math.round(document.documentElement.clientWidth - r.right));
    p.style.right = right + 'px'; p.style.left = '';
  }
  async function open() {
    if (!loggedIn()) return;
    var b = ensureBtn(); if (!b) return;
    var p = $('bmqPop');
    if (!p) { p = document.createElement('div'); p.id = 'bmqPop'; p.className = 'bmq-pop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'リンク（よく開く順）'); document.body.appendChild(p); }
    p.innerHTML = popHtml(); p.hidden = false; S.open = true; b.setAttribute('aria-expanded', 'true');
    place(p, b);
    if (!isPhone()) { var q = $('bmqSearch'); if (q) q.focus(); }
    var need = !S.rows || Date.now() - S.rowsAt >= ROWS_TTL;
    if (need) { renderList(); await load(); if (S.open) renderList(); }
  }
  function close() {
    var p = $('bmqPop'); if (p) p.hidden = true;
    S.open = false;
    var b = $('hdrBmQuickBtn'); if (b) b.setAttribute('aria-expanded', 'false');
  }
  function toggle() { if (S.open) close(); else open(); }
  function openAll() {
    close();
    var t = document.querySelector('.cat-btn[aria-controls="tab-bookmark"]');
    if (t) t.click();
  }
  function links() { var l = $('bmqList'); return l ? Array.prototype.slice.call(l.querySelectorAll('.bmq-a')) : []; }

  // ---------------- 操作 ----------------
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var p = $('bmqPop');
    if (S.open && p && !p.contains(t) && !t.closest('#hdrBmQuickBtn')) { close(); return; }
    if (!p || !p.contains(t)) return;
    var pin = t.closest('[data-bmq-pin]');
    if (pin) { e.preventDefault(); togglePin(pin.getAttribute('data-bmq-pin')); renderList(); return; }
    var fn = t.closest('[data-bmq-fn]');
    if (fn) { S.fn = fn.getAttribute('data-bmq-fn') || ''; renderList(); return; }
    var a = t.closest('[data-bmq-a]');
    if (a) { e.preventDefault(); var k = a.getAttribute('data-bmq-a'); if (k === 'close') close(); else if (k === 'all') openAll(); return; }
    var f = t.closest('[data-bmq-file]');
    if (f) { e.preventDefault(); if (typeof window.bmOpenFilePath === 'function') window.bmOpenFilePath(f.getAttribute('data-bmq-file')); close(); return; }
    if (t.closest('.bmq-a')) setTimeout(close, 0);   // 別のタブで開いたら小窓は閉じる（数えるのは bookmarks.js の捕捉で先に済む）
  });
  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'bmqSearch') { S.q = e.target.value || ''; renderList(); }
  });
  document.addEventListener('keydown', function (e) {
    // Alt+B（Mac の Option+B は e.key が「∫」になるため code で見る）
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyB' || (e.key || '').toLowerCase() === 'b')) {
      if (!loggedIn()) return;
      e.preventDefault(); toggle(); return;
    }
    if (!S.open) return;
    var p = $('bmqPop'); if (!p) return;
    if (e.key === 'Escape') {
      if (e.isComposing) return;
      e.preventDefault(); e.stopPropagation(); close(); var b = $('hdrBmQuickBtn'); if (b) b.focus(); return;
    }
    if (!p.contains(document.activeElement)) return;
    var L = links(), i = L.indexOf(document.activeElement);
    if (e.target && e.target.id === 'bmqSearch' && e.key === 'Enter' && !e.isComposing) { if (L[0]) { e.preventDefault(); L[0].click(); } return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); var n = L[Math.min(L.length - 1, i + 1)]; if (n) n.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (i <= 0) { var q = $('bmqSearch'); if (q) q.focus(); } else L[i - 1].focus(); }
  }, true);
  window.addEventListener('resize', function () { if (!S.open) return; var p = $('bmqPop'), b = $('hdrBmQuickBtn'); if (p && b) place(p, b); });

  // ログインの有無でボタンを出し分ける（ログイン・ログアウトの知らせが無いので軽く見張る）
  function boot() { syncBtn(); setInterval(syncBtn, 3000); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  window.bmQuick = { open: open, close: close, toggle: toggle, pins: pins, state: function () { return S; }, reload: function () { return load(true); } };
})();
