/* ============================================================
   return-nav.js — 画面の中のボタンから別の画面へ移ったとき、
   「← ○○に戻る」で元の画面・元のスクロール位置へ戻す（2026-12）
   ------------------------------------------------------------
   ・switchTab を包み、カテゴリ（上段ナビの単位）が変わる切り替えを見張る。
   ・上段ナビ・メニュー・ホーム・すべての機能・下のタブ・小タブを押した切り替えは
     「ふつうの移動」なので覚えない（覚えていた戻り先も捨てる）。
   ・それ以外（画面の中のボタン・リンクから飛んだ）は、元の画面・小タブ・位置を
     覚えて、左下に #retNavBtn「← ○○に戻る」を出す。何段か飛んでも順に戻れる（5 段まで）。
   ・マスター管理の上部の［← ○○に戻る］（stats.js）が出ているときは重ねない。
   ・窓口：window.retNavState() / retNavBack() / retNavClear()
   ============================================================ */
(function () {
  'use strict';
  if (window.__retNav) return; window.__retNav = true;

  var MAX = 5;
  var stack = [];
  var navAt = 0;          // ふつうの移動（ナビを押した）の時刻
  var backing = false;    // 戻る処理の最中
  var readyAt = 0;
  var inWrap = false;        // 起動直後の切り替え（#view= など）は覚えない

  // ふつうの移動とみなす場所（押したら覚えない）
  var NAV_SEL = '.cat-nav, .cat-more-panel, #homeTabbar, #afPanel, #homeRoot, #allfeatRoot, .sub-nav, ' +
    '#retNavBtn, #backToQuoteFab, .master-back-btn, #tabCtxMenu, #ptBar';
  function markNav(e) {
    if (e && e.__navClose) return;   // 画面を移るときにメニューを閉じるための合図（app.js closeTransientPopups）は数えない
    var t = e.target;
    // 最後に押した場所で決める（ナビ以外を押したら、ナビの印は消す）
    navAt = (t && t.closest && t.closest(NAV_SEL)) ? Date.now() : 0;
  }
  document.addEventListener('pointerdown', markNav, true);
  document.addEventListener('click', markNav, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') markNav(e); }, true);

  // 小タブ（#sub-<cat> の .tab-btn）→ カテゴリ
  var subMap = null;
  function buildSubMap() {
    subMap = {};
    document.querySelectorAll('.sub-nav[id^="sub-"] .tab-btn').forEach(function (b) {
      var m = String(b.getAttribute('onclick') || '').match(/switchTab\(\s*['"]([^'"]+)['"]/);
      if (m) subMap[m[1]] = b.closest('.sub-nav').id.replace(/^sub-/, '');
    });
  }
  function catOf(tabId) {
    if (!tabId) return '';
    if (!subMap) buildSubMap();
    if (subMap[tabId]) return subMap[tabId];
    if (tabId === 'quote-make') return 'quote';
    return tabId;
  }
  function catBtnOf(cat, tabId) {
    var b = null;
    if (cat === 'quote') b = document.querySelector('.cat-btn[aria-controls="tab-quote-make"]');
    if (!b) b = document.querySelector('.cat-btn[onclick*="switchCategory(\'' + cat + '\'"]');
    if (!b && tabId) b = document.querySelector('.cat-btn[aria-controls="tab-' + tabId + '"]');
    return b;
  }
  function clean(s) { return String(s || '').replace(/[▾▸▴▼]/g, '').replace(/\s+/g, ' ').trim(); }
  function labelOf(cat, tabId) {
    var b = catBtnOf(cat, tabId);
    var t = '';
    if (b) {
      var c = b.cloneNode(true);
      c.querySelectorAll('.cat-more-label, .badge, [class*="badge"]').forEach(function (x) { x.remove(); });
      t = clean(c.textContent);
    }
    if (!t && cat === 'quote') t = '見積';
    if (!t) { var h = document.querySelector('#tab-' + tabId + ' h2, #tab-' + tabId + ' h1'); t = h ? clean(h.textContent) : ''; }
    if (t.length > 18) t = t.slice(0, 18) + '…';
    return t || '元の画面';
  }
  function curTabId() {
    var el = document.querySelector('.tab-content.active');
    return el ? el.id.replace(/^tab-/, '') : '';
  }

  function render() {
    var btn = document.getElementById('retNavBtn');
    var top = stack[stack.length - 1];
    if (!top) {
      if (btn) btn.hidden = true;
      document.body && document.body.removeAttribute('data-ret-to');
      return;
    }
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button'; btn.id = 'retNavBtn'; btn.className = 'ret-nav-btn';
      btn.addEventListener('click', function () { window.retNavBack(); });
      document.body.appendChild(btn);
    }
    btn.textContent = '← ' + top.label + 'に戻る';
    btn.title = top.label + 'の画面へ戻ります（さっき見ていた位置まで）';
    btn.setAttribute('aria-label', btn.title);
    btn.hidden = false;
    document.body.setAttribute('data-ret-to', top.cat);
  }

  function wrap() {
    var orig = window.switchTab;
    if (typeof orig !== 'function' || orig.__retNav) return;
    var w = function (tabId) {
      // ほかのモジュールが上から包み直し、もう一度包んだときに二重に数えない
      if (inWrap) return orig.apply(this, arguments);
      inWrap = true;
      try { return run.apply(this, arguments); } finally { inWrap = false; }
    };
    var run = function (tabId) {
      var fromId = curTabId();
      var fromCat = catOf(fromId), toCat = catOf(tabId);
      var y = (window.__swCatY != null) ? window.__swCatY : window.scrollY;   // switchCategory から来たときは、切り替え前の位置（app.js）
      var r = orig.apply(this, arguments);
      try {
        if (backing || !fromId || fromCat === toCat) return r;
        var isNav = (Date.now() - navAt) < 900 || !readyAt || Date.now() < readyAt;
        if (isNav) { stack = []; render(); return r; }
        // 戻り先の画面へ来たら、そこより上は捨てる
        for (var i = stack.length - 1; i >= 0; i--) {
          if (stack[i].cat === toCat) { stack = stack.slice(0, i); render(); return r; }
        }
        stack.push({ tab: fromId, cat: fromCat, y: y, label: labelOf(fromCat, fromId) });
        if (stack.length > MAX) stack.shift();
        render();
      } catch (e) {}
      return r;
    };
    w.__retNav = true;
    // ほかのモジュールが付けた印（__tabSync / __peek）は保つ
    for (var k in orig) { if (Object.prototype.hasOwnProperty.call(orig, k)) { try { w[k] = orig[k]; } catch (e) {} } }
    window.switchTab = w;
  }

  window.retNavBack = function () {
    var r = stack.pop();
    if (!r) { render(); return; }
    backing = true;
    try {
      var b = catBtnOf(r.cat, r.tab);
      if (b && typeof window.switchCategory === 'function') window.switchCategory(r.cat, b);
      else if (typeof window.switchTab === 'function') window.switchTab(r.tab);
      if (curTabId() !== r.tab) {
        var sb = document.querySelector('.sub-nav .tab-btn[onclick*="switchTab(\'' + r.tab + '\'"]');
        if (sb) sb.click(); else if (typeof window.switchTab === 'function') window.switchTab(r.tab, sb);
      }
    } finally { backing = false; }
    render();
    var y = r.y;
    var go = function () { window.scrollTo({ top: y, behavior: 'instant' }); };
    requestAnimationFrame(function () { go(); requestAnimationFrame(go); });
    setTimeout(go, 120);
  };
  window.retNavClear = function () { stack = []; render(); };
  window.retNavState = function () { return stack.map(function (s) { return { tab: s.tab, cat: s.cat, y: s.y, label: s.label }; }); };

  function init() {
    wrap();
    // 起動直後（#view= の画面を開くなど）の切り替えは覚えない
    setTimeout(function () { readyAt = Date.now(); wrap(); }, 1200);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
