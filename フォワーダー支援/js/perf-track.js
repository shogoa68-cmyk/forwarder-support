/* ============================================================
   perf-track.js — ⏱ アプリの速さの記録（名前なし・2026-12）
   ------------------------------------------------------------
   実際に使っている端末で「どれだけ待たされたか」だけを記録し、まとめて Supabase へ送る。
   遅くなった所に気づくため（週 1 回の速さの点検が集計を読む）。
   記録するもの（どれも「画面の名前・種類・ミリ秒」だけ。入力した中身・名前は記録しない）：
     boot … ページを開いてから部品がそろうまで（dcl）と、全部読み終わるまで（load）
     tab  … 画面（タブ）を切り替えてから、次の絵が出るまで（first＝そのページで初めて／again＝2 回目から）
     long … 0.2 秒以上ブラウザが固まった処理（Chrome・Edge だけが教えてくれる）
     slow … 押す・打つから画面が反応するまで 0.2 秒以上かかった操作（click / keydown など・Chrome・Edge だけ）
   ・confirm / alert / prompt / print の窓を開いていた時間は差し引く（人が読んでいた時間で、遅さではないため）
   ・ログイン中だけ送る。1 ページで 100 件まで。60 秒ごと・画面を隠したときにまとめて送る（返事は件数だけ＝通信量ほぼ無し）。
   ・送り先は docs/sql/perf-events.sql の perf_record()。SQL が未実行なら記録をやめる。
   ・自動テスト（navigator.webdriver）では localStorage fwd.perfTrackTest='1' のときだけ動く。
   ・だれの操作か（human / agent / test）は ux-track.js と同じ名乗り（sessionStorage fwd.uxActor）を使う。
   窓口：window.perfTrack = { state, flush, queue, add }
   ============================================================ */
(function () {
  'use strict';
  if (window.perfTrack) return;

  var Q_KEY = 'fwd.perfQueue_v1', MISS_KEY = 'fwd.perfMissing', ACTOR_KEY = 'fwd.uxActor';
  var MAX_PAGE = 100, MAX_Q = 300, EVERY_MS = 60000, SLOW_MS = 200;
  var ls = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } };
  var ss = function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } };

  // SQL が未実行と分かった時刻（1 日たったら、SQL を流したかもしれないのでもう一度試す）
  var missAt = Number(ls(MISS_KEY) || 0);
  var pageCount = 0, sending = false, missing = !!missAt && Date.now() - missAt < 86400000;
  var seenTabs = {};

  function testMode() { return !!navigator.webdriver; }
  function actor() { var a = ss(ACTOR_KEY); if (a === 'agent' || a === 'test') return a; return testMode() ? 'agent' : 'human'; }
  function loggedIn() { try { return !!(window.cloudCurrentUser && window.cloudCurrentUser()); } catch (e) { return false; } }
  function enabled() {
    if (missing) return false;
    if (testMode() && ls('fwd.perfTrackTest') !== '1') return false;
    return true;
  }
  function dev() { var w = window.innerWidth || 1200; return w <= 600 ? 'phone' : (w <= 1024 ? 'tab' : 'pc'); }
  // 画面の名前（タブの id だけ・見積は入力／一覧を分ける）
  function screenNow() {
    var tab = document.querySelector('.tab-content.active');
    var id = tab ? tab.id.replace(/^tab-/, '') : '';
    if (id === 'quote-make') id += (document.body.classList.contains('qp-dash-active') || tab.classList.contains('qp-dash')) ? ':dash' : ':edit';
    return id.slice(0, 40);
  }
  function clean(s) { return String(s == null ? '' : s).replace(/[^A-Za-z0-9_:.-]/g, '').slice(0, 40); }

  // ---------------- ためる ----------------
  function readQ() { try { var q = JSON.parse(ls(Q_KEY) || '[]'); return Array.isArray(q) ? q : []; } catch (e) { return []; } }
  function writeQ(q) { if (q.length > MAX_Q) q = q.slice(q.length - MAX_Q); ls(Q_KEY, q.length ? JSON.stringify(q) : null); }
  function add(kind, screen, name, ms) {
    if (!enabled() || pageCount >= MAX_PAGE) return false;
    ms = Math.round(Number(ms) || 0);
    if (!(ms >= 0) || ms > 600000) return false;
    pageCount++;
    var q = readQ();
    q.push({ k: kind, s: clean(screen), n: clean(name), ms: ms, d: dev(), a: actor() });
    writeQ(q);
    return true;
  }

  // ---------------- 送る ----------------
  function isMissingErr(err) {
    var m = String((err && (err.message || err.code || err.hint)) || '');
    return /PGRST202|42883|42P01|Could not find the function|perf_record/i.test(m) && !/not a team member/i.test(m);
  }
  function flush() {
    if (sending || missing || !loggedIn() || !enabled()) return Promise.resolve(false);
    var client = window.cloudGetClient && window.cloudGetClient();
    if (!client || !client.rpc) return Promise.resolve(false);
    var q = readQ(); if (!q.length) return Promise.resolve(true);
    // 同じ端末の種類・名乗りのものを 1 回にまとめる（最大 100 件）
    var d = q[0].d, a = q[0].a, part = [];
    for (var i = 0; i < q.length && part.length < 100; i++) if (q[i].d === d && q[i].a === a) part.push(q[i]);
    sending = true;
    var events = part.map(function (e) { return { k: e.k, s: e.s, n: e.n, ms: e.ms }; });
    return Promise.resolve(client.rpc('perf_record', { p_dev: d, p_actor: a, p_events: events })).then(function (res) {
      sending = false;
      if (res && res.error) {
        if (isMissingErr(res.error)) { missing = true; ls(MISS_KEY, String(Date.now())); ls(Q_KEY, null); }
        return false;
      }
      var sent = {}; part.forEach(function (e) { sent[JSON.stringify(e)] = (sent[JSON.stringify(e)] || 0) + 1; });
      var rest = readQ().filter(function (e) { var k = JSON.stringify(e); if (sent[k]) { sent[k]--; return false; } return true; });
      writeQ(rest);
      if (rest.length) return flush();
      return true;
    }, function () { sending = false; return false; });
  }

  // ---------------- 測る：起動 ----------------
  function recordBoot() {
    try {
      var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
      if (!nav) return;
      var scr = screenNow() || 'home';
      if (nav.domContentLoadedEventEnd > 0) add('boot', scr, 'dcl', nav.domContentLoadedEventEnd);
      if (nav.loadEventEnd > 0) add('boot', scr, 'load', nav.loadEventEnd);
    } catch (e) {}
  }

  // ---------------- 測る：画面の切り替え ----------------
  // いちばん外側の switchTab を包む（ほかのファイルが包み終わった load のあと）。
  // 時間＝呼んでから、次の絵が出たあと（requestAnimationFrame → setTimeout）まで。
  function wrapSwitchTab() {
    var orig = window.switchTab;
    if (typeof orig !== 'function' || orig.__perf) return;
    var w = function (tabId) {
      var t = performance.now();
      var r = orig.apply(this, arguments);
      try {
        var id = clean(tabId);
        if (id && enabled()) {
          var name = seenTabs[id] ? 'again' : 'first';
          seenTabs[id] = 1;
          requestAnimationFrame(function () { setTimeout(function () { add('tab', id, name, performance.now() - t); }, 0); });
        }
      } catch (e) {}
      return r;
    };
    Object.keys(orig).forEach(function (k) { try { w[k] = orig[k]; } catch (e) {} });
    w.__perf = true;
    window.switchTab = w;
  }

  // ---------------- ブラウザ標準の窓を開いていた時間は数えない ----------------
  // confirm・alert・prompt・print の窓は、閉じるまで画面全体を止める。その間も「固まった処理」「遅い操作」に
  // 数えられ、窓を読んでいた 5〜30 秒が「遅い」と残っていた（2027-01）。窓を開いていた時間を控えて差し引く。
  var dlg = [];
  function wrapDlg(name) {
    var o = window[name];
    if (typeof o !== 'function' || o.__perfDlg) return;
    var w = function () {
      var t = performance.now();
      try { return o.apply(this, arguments); }
      finally { dlg.push([t, performance.now()]); if (dlg.length > 50) dlg.shift(); }
    };
    w.__perfDlg = true;
    try { window[name] = w; } catch (e) {}
  }
  ['confirm', 'alert', 'prompt', 'print'].forEach(wrapDlg);
  // start から dur ミリ秒のうち、窓を開いていなかった時間
  function minusDlg(start, dur) {
    var end = start + dur, cut = 0;
    dlg.forEach(function (d) { var a = Math.max(start, d[0]), b = Math.min(end, d[1]); if (b > a) cut += b - a; });
    return dur - cut;
  }

  // ---------------- 測る：固まった処理・遅い操作 ----------------
  function observe() {
    if (typeof PerformanceObserver !== 'function') return;
    var types = PerformanceObserver.supportedEntryTypes || [];
    if (types.indexOf('longtask') >= 0) {
      try {
        new PerformanceObserver(function (list) {
          list.getEntries().forEach(function (e) { var ms = minusDlg(e.startTime, e.duration); if (ms >= SLOW_MS) add('long', screenNow(), '', ms); });
        }).observe({ type: 'longtask', buffered: true });
      } catch (e) {}
    }
    if (types.indexOf('event') >= 0) {
      try {
        // 1 回の操作は pointerdown・pointerup・click など何件にも分かれて届くので、interactionId ごとに 1 つ（いちばん長いもの）
        var byId = {}, timer = 0;
        new PerformanceObserver(function (list) {
          list.getEntries().forEach(function (e) {
            if (!e.interactionId || e.duration < SLOW_MS) return;
            var ms = minusDlg(e.startTime, e.duration);
            if (ms < SLOW_MS) return;
            var cur = byId[e.interactionId];
            if (!cur || ms > cur.ms) byId[e.interactionId] = { ms: ms, n: e.name, s: screenNow() };
          });
          clearTimeout(timer);
          timer = setTimeout(function () { Object.keys(byId).forEach(function (k) { var v = byId[k]; add('slow', v.s, v.n, v.ms); }); byId = {}; }, 1000);
        }).observe({ type: 'event', durationThreshold: SLOW_MS, buffered: true });
      } catch (e) {}
    }
  }

  // ---------------- 動かす ----------------
  observe();
  function onLoad() {
    setTimeout(function () { recordBoot(); wrapSwitchTab(); }, 0);
    // あとから switchTab を包み直すファイルがあっても外側を測れるよう、少しあとにもう一度
    setTimeout(wrapSwitchTab, 3000);
  }
  if (document.readyState === 'complete') onLoad(); else window.addEventListener('load', onLoad);
  setInterval(function () { if (document.visibilityState === 'visible') flush(); }, EVERY_MS);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flush(); });

  window.perfTrack = {
    state: function () { return { enabled: enabled(), missing: missing, loggedIn: loggedIn(), pageCount: pageCount, queued: readQ().length }; },
    flush: flush,
    queue: readQ,
    add: add
  };
})();
