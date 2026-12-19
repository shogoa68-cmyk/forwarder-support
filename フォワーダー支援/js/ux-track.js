/* ============================================================
   ux-track.js — 📈 使われ方の記録（名前なし・2026-12）
   ------------------------------------------------------------
   画面のどこを押したか・どの欄に入力したか・どの画面へ移ったかを、
   名前なし（ページごとの乱数 sid だけ）で記録し、まとめて Supabase へ送る。
   ・入力した中身（金額・お客様名・文章）は記録しない（欄の名前だけ）。
   ・お客様の一覧・明細の表などの中で押したものは、部品の目印だけにして文字を残さない。
   ・ログイン中だけ。記録は止められない（最初にお知らせで、何に使うか・名前なしであることを伝える。
     ☰ →「使い方の記録について」でいつでも読み直せる）。
   ・送り先は docs/sql/ux-events.sql の ux_record()。SQL が未実行なら記録をやめる。
   ・自動テスト（navigator.webdriver）では localStorage fwd.uxTrackTest='1' のときか、
     URL の ?by=agent / ?by=test で名乗ったときだけ動く。
   ・だれの操作か（actor）を 1 つ付けて送る（2026-12・人と AI の記録を分けて分析するため）：
       agent … URL に ?by=agent を付けて開いた（AI が名乗る）か、ブラウザが自動操作中（navigator.webdriver）
       test  … URL に ?by=test を付けて開いた（自動テスト・毎晩の試験など）
       human … それ以外
     名乗りはそのタブの間だけ（sessionStorage fwd.uxActor）。?by= は読んだらすぐ URL から消す
     （人がそのリンクを共有して、人の操作が AI と記録されないように）。?by=human で名乗りを消す。
     だれの操作か（名前・メール）は今までどおり記録しない。
   窓口：window.uxTrack = { state, flush, showInfo, keyOf, labelOf, queue }
   ============================================================ */
(function () {
  'use strict';
  if (window.uxTrack) return;

  var OFF_KEY = 'fwd.uxTrack', SEEN_KEY = 'fwd.uxNotice_v1', Q_KEY = 'fwd.uxQueue_v1', SID_KEY = 'fwd.uxSid', MISS_KEY = 'fwd.uxMissing', ACTOR_KEY = 'fwd.uxActor';
  var MAX_Q = 600, SEND_AT = 40, EVERY_MS = 30000;
  var ls = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } };
  var ss = function (k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } };
  var $ = function (id) { return document.getElementById(id); };
  var g = function (s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); };

  // ---------------- 状態 ----------------
  var sid = ss(SID_KEY);
  if (!sid || !/^[A-Za-z0-9_-]{8,40}$/.test(sid)) { sid = (Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 20); ss(SID_KEY, sid); }
  var t0 = performance.now();
  var visit = 0, curScreen = '', curStep = '', lastSig = '', lastAt = 0;
  var sending = false, missing = ss(MISS_KEY) === '1';
  // サーバーの ux_record がまだ古い（だれの操作か＝p_actor を受け取れない）と分かったタブは、p_actor を付けずに送る
  var OLD_RPC_KEY = 'fwd.uxOldRpc', oldRpc = ss(OLD_RPC_KEY) === '1';

  function testMode() { return !!navigator.webdriver; }

  // ---------------- だれの操作か（人／AI／テスト） ----------------
  // URL の ?by=agent|test|human を読み、タブの間だけ覚えて、URL からは消す
  (function readActorParam() {
    try {
      var u = new URL(location.href);
      if (!u.searchParams.has('by')) return;
      var v = String(u.searchParams.get('by') || '').toLowerCase();
      if (v === 'agent' || v === 'test') sessionStorage.setItem(ACTOR_KEY, v);
      else if (v === 'human') sessionStorage.removeItem(ACTOR_KEY);
      u.searchParams.delete('by');
      history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    } catch (e) {}
  })();
  function declaredActor() { var a = ss(ACTOR_KEY); return a === 'agent' || a === 'test' ? a : ''; }
  function actor() { return declaredActor() || (testMode() ? 'agent' : 'human'); }
  // 記録は止められない（以前の「止める」の保存値は消す）
  ls(OFF_KEY, null);
  function userOn() { return true; }
  function loggedIn() { try { return !!(window.cloudCurrentUser && window.cloudCurrentUser()); } catch (e) { return false; } }
  function enabled() {
    if (missing || !userOn() || !loggedIn()) return false;
    if (testMode() && ls('fwd.uxTrackTest') !== '1' && !declaredActor()) return false;
    return true;
  }
  function dev() { var w = window.innerWidth || 1200; return w <= 600 ? 'phone' : (w <= 1024 ? 'tab' : 'pc'); }

  // ---------------- 画面・場所 ----------------
  function screenNow() {
    var tab = document.querySelector('.tab-content.active');
    var id = tab ? tab.id.replace(/^tab-/, '') : '';
    if (id === 'quote-make') {
      var dash = document.body.classList.contains('qp-dash-active') || tab.classList.contains('qp-dash');
      id += dash ? ':dash' : ':edit';
    }
    // 画面いっぱいの窓（メール取込・御見積書の出力など）を開いているときは、それも画面として数える
    var ov = OVERLAYS.find(function (s) { var e = $(s); return e && isOpen(e); });
    if (ov) id += '>' + ov;
    return id || '?';
  }
  var OVERLAYS = ['emailImportModal', 'quoteDocOverlay', 'previewOverlay', 'aoModal', 'raModal', 'nqOverlay', 'mdDetailModal', 'masterNewModal', 'opmModal', 'ojModal', 'umOverlay', 'fbOverlay', 'uxModal'];
  function isOpen(e) {
    if (e.hidden) return false;
    if (e.classList.contains('open') || e.classList.contains('is-open') || e.classList.contains('show')) return true;
    var cs = getComputedStyle(e);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && e.getClientRects().length > 0;
  }
  function stableId(id) { return !!id && !/^row-|\d{3,}|^[0-9a-f]{8}-/i.test(id) && id.length <= 40; }
  var CONTAINER = /^(SECTION|DETAILS|ASIDE|NAV|HEADER|FORM|TABLE|UL|OL|DIALOG)$/;
  function areaOf(el) {
    var p = el.parentElement;
    while (p && p !== document.body) {
      if (p.id && stableId(p.id) && (CONTAINER.test(p.tagName) || /modal|overlay|section|pane|panel|bar|box|card|sheet|drawer|menu|root|wrap|rail|nav|toolbar|dock/i.test(p.id + ' ' + p.className))) return '#' + p.id;
      if (p.classList && p.classList.contains('tab-content')) return '#' + p.id;
      p = p.parentElement;
    }
    return '';
  }

  // ---------------- 部品の目印と名前 ----------------
  var DATA_ATTR = /^data-(ca|opm|in|cc|e2f|e2q|e2o|e2p|e2drawer|mt|nq|ra|gb|cal|ei|sf|rt|opt|oj|hm|tab|act|action|cmd|mode|kind|k)$/;
  function keyOf(el) {
    if (!el || !el.getAttribute) return '';
    if (el.id && stableId(el.id)) return '#' + el.id;
    var f = el.dataset && el.dataset.field; if (f) return 'f:' + f;
    for (var i = 0; i < el.attributes.length; i++) {
      var a = el.attributes[i];
      if (DATA_ATTR.test(a.name) && /^[a-z][\w-]{0,24}$/i.test(a.value)) return '[' + a.name + '=' + a.value + ']';
    }
    var oc = el.getAttribute('onclick');
    if (oc) { var m = oc.match(/^\s*(?:return\s+)?([A-Za-z_$][\w$.]*)\s*\(/); if (m) return 'fn:' + m[1]; }
    var ac = el.getAttribute('aria-controls'); if (ac && stableId(ac)) return 'ac:' + ac;
    var cls = Array.prototype.filter.call(el.classList || [], function (c) { return !/^(is-|has-|active|open|on$|sel|hover|focus)/.test(c) && !/\d{3,}/.test(c); });
    if (cls.length) return el.tagName.toLowerCase() + '.' + cls.slice(0, 2).join('.');
    return el.tagName.toLowerCase();
  }
  // お客様名・案件名・明細の中身が並ぶ場所＝文字は残さない（目印だけ）
  var DATA_ZONES = '#qpdListWrap, #tableBody, #mcList, .cloud-card, .cc3-left, #qpdSide, #opsRoot li, #opmModal li, .in-row, .in-card, #sfRoot, #nfRoot, #statsPane-master tbody, #statsPane-fix tbody, .ei-review, #eiReviewWrap, #eiSrcLines, .sq-result, #sqPanel .sq-card, .bm-tile, .bm-card, #cyrRoot .cyr-list, #glRoot .gl-list, #wfRoot .wf-list';
  var FIELD_LABEL = { nm: '品名', cat: 'カテゴリ', sv: 'サブコン', pt: 'パターン', pq: '数量', un: '単位', pc: '仕入の通貨', pp: '仕入単価', mk: '乗せ幅', bc: '売の通貨', bp: '売単価', nt: '備考', vf: '有効期間（開始）', vt: '有効期間（終了）', tx: '課税', ppmin: '仕入MIN', bpmin: '売MIN', bphi: '幅（上限）' };
  var nameCache = null, nameAt = 0;
  function knownNames() {
    if (nameCache && Date.now() - nameAt < 60000) return nameCache;
    var set = {};
    var add = function (v) { v = g(v); if (v.length >= 2 && v.length <= 60) set[v] = 1; };
    ['custSuggestions', 'svSuggestions', 'nmSuggestions'].forEach(function (id) { var d = $(id); if (d) Array.prototype.forEach.call(d.options || [], function (o) { add(o.value); }); });
    try { (window.cloudGetAllRows ? window.cloudGetAllRows() : []).forEach(function (r) { add(r.customer); add(r.person); add(r.name); }); } catch (e) {}
    ['qf-customer', 'qf-person', 'qf-case-name'].forEach(function (id) { var e = $(id); if (e) add(e.value); });
    try { var u = window.cloudCurrentUser && window.cloudCurrentUser(); if (u) { add(u.email); if (window.cloudNameFor) add(window.cloudNameFor(u.email)); } } catch (e) {}
    nameCache = Object.keys(set); nameAt = Date.now();
    return nameCache;
  }
  function scrub(t) {
    t = g(t).replace(/[0-9０-９]/g, '9');
    if (!t) return '';
    if (/@|https?:\/\//i.test(t)) return '';
    var names = knownNames();
    for (var i = 0; i < names.length; i++) if (t.indexOf(names[i].replace(/[0-9０-９]/g, '9')) >= 0) return '（名前）';
    return t.length > 30 ? t.slice(0, 30) + '…' : t;
  }
  function labelOf(el) {
    if (!el) return '';
    var f = el.dataset && el.dataset.field;
    if (f) return FIELD_LABEL[f] || f;
    if (el.closest && el.closest(DATA_ZONES)) {
      var al = el.getAttribute('aria-label') || el.getAttribute('title') || '';
      return al ? scrub(al) : '';
    }
    var t = '';
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) {
      t = el.getAttribute('aria-label') || '';
      if (!t && el.id) { try { var l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l) t = l.textContent; } catch (e) {} }
      if (!t) { var lb = el.closest('label'); if (lb) t = Array.prototype.filter.call(lb.childNodes, function (n) { return n.nodeType === 3; }).map(function (n) { return n.textContent; }).join(' '); }
      if (!g(t)) t = el.getAttribute('placeholder') || el.getAttribute('title') || '';
    } else {
      t = el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '';
    }
    return scrub(t);
  }

  // ---------------- 記録・送信 ----------------
  function readQ() { try { var q = JSON.parse(ls(Q_KEY) || '[]'); return Array.isArray(q) ? q : []; } catch (e) { return []; } }
  function writeQ(q) {
    var n = 0; q.forEach(function (b) { n += b.e.length; });
    while (n > MAX_Q && q.length) { var b = q[0]; var cut = Math.min(b.e.length, n - MAX_Q); b.e.splice(0, cut); n -= cut; if (!b.e.length) q.shift(); }
    ls(Q_KEY, q.length ? JSON.stringify(q) : null);
  }
  function qCount() { var n = 0; readQ().forEach(function (b) { n += b.e.length; }); return n; }
  function push(ev) {
    if (!enabled()) return;
    ev.v = visit; ev.t = Math.round(performance.now() - t0); ev.s = ev.s || curScreen;
    var sig = ev.k + '|' + ev.s + '|' + (ev.x || '');
    if (sig === lastSig && ev.t - lastAt < 400) return;            // 二度押し
    lastSig = sig; lastAt = ev.t;
    var q = readQ(), d = dev(), a = actor(), last = q[q.length - 1];
    if (!last || last.s !== sid || last.d !== d || last.a !== a) { last = { s: sid, d: d, a: a, e: [] }; q.push(last); }
    last.e.push(ev);
    writeQ(q);
    if (qCount() >= SEND_AT) flush();
  }
  function isMissingErr(err) {
    var m = String((err && (err.message || err.code || err.hint)) || '');
    return /PGRST202|42883|Could not find the function|function .*ux_record.* does not exist/i.test(m) || (err && err.code === 'PGRST202');
  }
  function flush() {
    if (sending || missing || !loggedIn()) return Promise.resolve(false);
    var client = window.cloudGetClient && window.cloudGetClient();
    if (!client || !client.rpc) return Promise.resolve(false);
    var q = readQ(); if (!q.length) return Promise.resolve(true);
    sending = true;
    var b = q[0], part = b.e.slice(0, 200);
    // 名乗りの無い古いまとまり（この版より前にためた分）は「分からない」で送る
    var args = { p_sid: b.s, p_dev: b.d, p_events: part };
    if (!oldRpc) args.p_actor = b.a || 'unknown';
    return Promise.resolve(client.rpc('ux_record', args)).then(function (res) {
      sending = false;
      if (res && res.error) {
        // SQL を流す前に画面だけ新しくなった場合：p_actor 無しの古い形でもう一度送る（記録を止めない）
        if (isMissingErr(res.error) && !oldRpc) { oldRpc = true; ss(OLD_RPC_KEY, '1'); return flush(); }
        if (isMissingErr(res.error)) { missing = true; ss(MISS_KEY, '1'); ls(Q_KEY, null); syncMenu(); }
        return false;
      }
      var q2 = readQ();
      if (q2.length && q2[0].s === b.s && q2[0].a === b.a) { q2[0].e.splice(0, part.length); if (!q2[0].e.length) q2.shift(); writeQ(q2); }
      if (readQ().length) return flush();
      return true;
    }, function () { sending = false; return false; });
  }

  // ---------------- 見張り ----------------
  function checkScreen() {
    var s = screenNow();
    if (s !== curScreen) {
      curScreen = s; visit++; curStep = '';
      push({ k: 'view', s: s });
    }
    if (/^quote-make:edit/.test(s)) {
      var tab = $('tab-quote-make'); var st = tab && tab.getAttribute('data-e2');
      if (st && st !== curStep) { curStep = st; push({ k: 'step', x: st }); }
    }
  }
  var scrT = null;
  function scheduleScreen() { if (scrT) return; scrT = setTimeout(function () { scrT = null; checkScreen(); }, 250); }

  var CLICKABLE = 'button, a, summary, [role="button"], [role="tab"], [role="switch"], .cat-btn, [onclick], [data-ca], [data-opm], [data-in], label, input[type="checkbox"], input[type="radio"]';
  function onClick(e) {
    if (!e.isTrusted || !enabled()) return;
    var el = e.target && e.target.closest && e.target.closest(CLICKABLE);
    if (!el || el.closest('#uxNotice')) return;
    if (el.tagName === 'LABEL') { var ctl = el.control; if (ctl && /checkbox|radio/.test(ctl.type)) return; } // 入力として change で記録する
    if (el.tagName === 'INPUT') return;
    scheduleScreen();
    push({ k: 'click', x: keyOf(el), l: labelOf(el), a: areaOf(el) });
  }
  function onChange(e) {
    if (!e.isTrusted || !enabled()) return;
    var el = e.target;
    if (!el || !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || el.type === 'password') return;
    if (el.closest('#uxNotice')) return;
    push({ k: 'input', x: keyOf(el), l: labelOf(el), a: areaOf(el) });
  }

  // ---------------- お知らせ・メニュー ----------------
  var INFO_HTML =
    '<div class="ux-notice-t">📈 アプリを使いやすくするため、操作を<b>名前なし</b>で記録しています</div>' +
    '<div class="ux-notice-h">何に役立てるか</div>' +
    '<ul class="ux-notice-l"><li>よく使うボタンを、押しやすい場所へ動かす</li><li>入れ直しが多い欄（迷いやすい欄）の説明や並びを直す</li><li>見積の途中で止まりやすいステップを見つけて、手順を分かりやすくする</li><li>ほとんど使われていない機能を整理して、画面をすっきりさせる</li></ul>' +
    '<div class="ux-notice-h">名前なし（匿名）です</div>' +
    '<ul class="ux-notice-l"><li>だれの操作かは記録しません（名前・メールアドレスは残りません）</li><li>記録するのは、押した場所・入力した欄の名前・移った画面だけです</li><li>入力した中身（金額・お客様名・文章）は記録しません</li><li>見られるのは管理者だけで、それも全体の集計だけです。90 日で自動的に消えます</li></ul>';
  function showNotice(force) {
    if ($('uxNotice')) return;
    if (!force && (ls(SEEN_KEY) || !enabled())) return;
    var d = document.createElement('div'); d.id = 'uxNotice'; d.className = 'ux-notice'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', '使い方の記録について');
    d.innerHTML = INFO_HTML + '<div class="ux-notice-a"><button type="button" class="is-pri" data-ux="ok">わかりました</button></div>';
    d.addEventListener('click', function (e) {
      if (!e.target.closest('[data-ux="ok"]')) return;
      ls(SEEN_KEY, '1'); d.remove();
    });
    document.body.appendChild(d);
  }
  function showInfo() { var d = $('uxNotice'); if (d) d.remove(); showNotice(true); }
  function syncMenu() {
    // 2026-12 シンプル化：☰ をやめたので、アカウント ▾ の「表示」（🎨 デザイン）の下・ログアウトの前に置く
    var mp = $('hdrAcctPanel') || $('hdrMenuPanel');
    if (mp && !$('uxInfoBtn')) {
      var b = document.createElement('button'); b.type = 'button'; b.id = 'uxInfoBtn'; b.className = 'hdr-cloud-mgr ux-menu-btn';
      b.addEventListener('click', showInfo);
      var dz = $('hdrDesignBtn'), lo = $('hdrCloudLogout');
      if (dz && dz.parentNode === mp) mp.insertBefore(b, dz.nextSibling);
      else if (lo && lo.parentNode === mp) mp.insertBefore(b, lo);
      else mp.appendChild(b);
    }
    var tb = $('uxInfoBtn');
    if (tb) {
      // 1 秒ごとに呼ばれるので、値が変わるときだけ書く（同じ値を書いても画面全体の見直しの元になる）
      var hid = !loggedIn() || missing;
      if (tb.hidden !== hid) tb.hidden = hid;
      var tt = '📈 使い方の記録について（名前なし）'; if (tb.textContent !== tt) tb.textContent = tt;
      if (tb.title !== '何を記録して、何に役立てるか') tb.title = '何を記録して、何に役立てるか';
    }
    var ap = $('hdrAcctPanel');
    if (ap && !$('uxAnalysisBtn')) {
      var a = document.createElement('button'); a.type = 'button'; a.id = 'uxAnalysisBtn'; a.className = 'hdr-cloud-mgr';
      a.textContent = '📊 使われ方の分析';
      a.title = 'どこを押しているか・どこで止まっているかの集計（管理者）';
      a.addEventListener('click', function () { if (window.uxAnalysisOpen) window.uxAnalysisOpen(); });
      var out = $('hdrCloudLogout');
      if (out && out.parentNode === ap) ap.insertBefore(a, out); else ap.appendChild(a);
    }
    var ab = $('uxAnalysisBtn'), ah = !(loggedIn() && window._myRole === 'admin'); if (ab && ab.hidden !== ah) ab.hidden = ah;
  }

  // ---------------- 起動 ----------------
  var wasOn = false;
  function tick() {
    syncMenu();
    var on = enabled();
    if (on && !wasOn) { curScreen = ''; checkScreen(); showNotice(); flush(); }
    if (!on && $('uxNotice') && !loggedIn()) $('uxNotice').remove();
    wasOn = on;
  }
  function init() {
    document.addEventListener('click', onClick, true);
    document.addEventListener('change', onChange, true);
    // 画面の切り替わりは 1 秒ごとに見る（画面全体の変化を見張ると重くなるため）
    setInterval(function () { if (enabled()) checkScreen(); }, 1000);
    setInterval(tick, 2000);
    setInterval(function () { if (enabled()) flush(); }, EVERY_MS);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flush(); });
    setTimeout(tick, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.uxTrack = {
    state: function () { return { enabled: enabled(), userOn: userOn(), missing: missing, sid: sid, actor: actor(), screen: curScreen, visit: visit, queued: qCount() }; },
    flush: flush, showInfo: showInfo, keyOf: keyOf, labelOf: labelOf, areaOf: areaOf, screenNow: screenNow,
    queue: function () { return readQ(); },
    _tick: tick,
  };
})();
