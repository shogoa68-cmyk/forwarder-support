/* ============================================================
   sub-nav-title.js — 中の画面の切り替え（.sub-nav）の上に「今いる場所」の名前を出す（2026-12・シンプル化 B）
   ・名前は上段のまとまりのボタン（.cat-btn）の文字から取る（例：🚢 本船・航路）。
   ・見せる／隠すは CSS（css/nav-simplify.css の :has(+ .sub-nav.active)）。ここでは名前の要素を足すだけ。
   ============================================================ */
(function () {
  'use strict';
  function clean(s) { return String(s || '').replace(/[▾▸▴▼]/g, '').replace(/\s+/g, ' ').trim(); }
  function build() {
    document.querySelectorAll('.sub-nav[id^="sub-"]').forEach(function (nav) {
      if (!nav.querySelector('.tab-btn')) return;
      var prev = nav.previousElementSibling;
      if (prev && prev.classList.contains('sub-nav-title')) return;
      var cat = nav.id.replace(/^sub-/, '');
      var b = document.querySelector('.cat-btn[onclick*="switchCategory(\'' + cat + '\'"]');
      var name = b ? clean(b.childNodes[0] && b.childNodes[0].nodeType === 3 ? b.childNodes[0].textContent : b.textContent) : '';
      if (!name) return;
      var h = document.createElement('h2'); h.className = 'sub-nav-title'; h.textContent = name;
      nav.parentNode.insertBefore(h, nav);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
