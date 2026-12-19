/* ============================================================
   info-tip.js — 出しっぱなしの説明文を ⓘ のボタンにしまう（2026-12・アプリのシンプル化）
   ------------------------------------------------------------
   ・画面の使い方の説明（「〜へジャンプします」「〜をまとめています」など）を隠し、
     見出しの横（見出しが無ければ元の場所）に小さな ⓘ ボタンを置く。
   ・ⓘ にマウスを乗せる（マウスのある端末）か、押す（スマホも）と、吹き出しに説明が出る。
     押したときは開いたまま。もう一度押す・外を押す・Esc で閉じる。
   ・元の要素は消さずに隠すだけ（id・中身を書き換える JS はそのまま動く）。吹き出しは開くたびに元の中身を写す。
   ・しまわないもの：⚠ の注意書き・空のときの案内・知識のページの本文（インコタームズ・保険・法令など）。
   ・あとから描き直される画面（国別の注意点・ニュースなど）にも効くよう、画面を移ったときと、
     いくつかの画面の中身が変わったとき（0.25 秒まとめる）に探し直す。
   窓口：window.infoTip = { scan, close }
   ============================================================ */
(function () {
  'use strict';
  if (window.infoTip) return;

  // しまう説明文（個別に指定）
  var PICK = [
    '#tab-countryrules .cyr-lead', '#tab-filing .fil-lead', '#tab-filing .ffc-desc',
    '#tab-share .share-lead', '#tab-news .nf-lead', '#tab-news .nf-note', '#tab-bugreports .fbr-lead',
    '#tab-cptest p.cpt-hint', '#tab-stats .wr-findings-note', '#tab-quote-make .dt-pr-hint', '#tab-quote-make .qf-cf-hint', '#allfeatRoot .af-head > small'
  ];
  // リンク集の画面のカード：見出しのすぐ下の 1 行の説明（知識のページは本文なので対象外）
  var CARD_TABS = ['tracking', 'vessel', 'cycut', 'route', 'lcl-carrier', 'surcharge', 'bldo', 'blrules', 'freetime', 'booking-tab'];
  var CARD = CARD_TABS.map(function (t) { return '#tab-' + t + ' .card > .section-title + p'; })
    .concat(['#tab-vessel .card div[style*="font-weight:700"] + p']);
  var SEL = PICK.concat(CARD).join(', ');
  var HEAD = 'h1, h2, h3, h4, .section-title, .ffc-head, .cpt-notify-h, div[style*="font-weight:700"]';

  var pop = null, cur = null, pinned = false, tHide = 0, tShow = 0, seq = 0;
  var hoverable = window.matchMedia ? window.matchMedia('(hover: hover) and (pointer: fine)') : { matches: false };

  function txt(el) { return String(el.textContent || '').replace(/\s+/g, ' ').trim(); }
  function skip(el) {
    var t = txt(el);
    return !t || /^[⚠※]/.test(t) || el.closest('.tab-help, table, [role="dialog"]');
  }
  function makeBtn(src) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'itip-btn';
    b.setAttribute('aria-label', '説明を見る'); b.setAttribute('aria-expanded', 'false');
    b.title = '説明を見る';
    b.textContent = 'i';
    b._itipSrc = src;
    var id = src.id || ('itipSrc' + (++seq));
    if (!src.id) src.setAttribute('data-itip-id', id);
    b.setAttribute('data-itip-for', id);
    return b;
  }
  function attach(src) {
    if (src.hasAttribute('data-itip') || skip(src)) return;
    src.setAttribute('data-itip', '1');
    var b = makeBtn(src);
    var prev = src.previousElementSibling;
    if (prev && prev.matches(HEAD) && !prev.querySelector('.itip-btn')) prev.appendChild(b);
    else src.parentNode.insertBefore(b, src);
    src.classList.add('itip-src');
  }
  function scan() {
    try { document.querySelectorAll(SEL).forEach(attach); } catch (e) {}
  }

  // ---------- 吹き出し ----------
  function ensurePop() {
    if (pop) return pop;
    pop = document.createElement('div'); pop.id = 'itipPop'; pop.className = 'itip-pop'; pop.setAttribute('role', 'tooltip'); pop.hidden = true;
    pop.addEventListener('mouseenter', function () { clearTimeout(tHide); });
    pop.addEventListener('mouseleave', function () { if (!pinned) hideSoon(); });
    document.body.appendChild(pop);
    return pop;
  }
  function place(btn) {
    var r = btn.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight;
    var w = Math.min(340, vw - 16);
    pop.style.width = w + 'px';
    var left = Math.max(8, Math.min(r.left + r.width / 2 - 24, vw - w - 8));
    pop.style.left = left + 'px';
    var ph = pop.offsetHeight, top = r.bottom + 8;
    var up = top + ph > vh - 8 && r.top - ph - 8 > 8;
    pop.style.top = (up ? r.top - ph - 8 : top) + 'px';
    pop.classList.toggle('is-up', !!up);
    pop.style.setProperty('--itip-ax', Math.max(12, Math.min(w - 12, r.left + r.width / 2 - left)) + 'px');
  }
  function show(btn, pin) {
    clearTimeout(tHide); clearTimeout(tShow);
    var src = btn._itipSrc; if (!src) return;
    ensurePop();
    if (cur && cur !== btn) cur.setAttribute('aria-expanded', 'false');
    cur = btn; pinned = !!pin;
    pop.innerHTML = src.innerHTML;
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    pop.id = 'itipPop'; btn.setAttribute('aria-describedby', 'itipPop');
    place(btn);
  }
  function close() {
    clearTimeout(tHide); clearTimeout(tShow);
    if (pop) pop.hidden = true;
    if (cur) { cur.setAttribute('aria-expanded', 'false'); cur.removeAttribute('aria-describedby'); }
    cur = null; pinned = false;
  }
  function hideSoon() { clearTimeout(tHide); tHide = setTimeout(function () { if (!pinned) close(); }, 220); }

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.itip-btn');
    if (b) {
      e.preventDefault(); e.stopPropagation();
      if (cur === b && pinned) close(); else show(b, true);
      return;
    }
    if (pop && !pop.hidden && !(e.target.closest && e.target.closest('#itipPop'))) close();
  }, true);
  document.addEventListener('mouseover', function (e) {
    if (!hoverable.matches || pinned) return;
    var b = e.target.closest && e.target.closest('.itip-btn'); if (!b) return;
    clearTimeout(tShow); tShow = setTimeout(function () { show(b, false); }, 120);
  });
  document.addEventListener('mouseout', function (e) {
    if (!hoverable.matches || pinned) return;
    var b = e.target.closest && e.target.closest('.itip-btn'); if (!b) return;
    clearTimeout(tShow); hideSoon();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && pop && !pop.hidden) { var b = cur; close(); if (b) b.focus(); } });
  window.addEventListener('scroll', function () { if (cur && pop && !pop.hidden) place(cur); }, { passive: true, capture: true });
  window.addEventListener('resize', function () { if (cur && pop && !pop.hidden) place(cur); });

  // ---------- 探し直すきっかけ ----------
  var tScan = 0;
  function scanSoon() { clearTimeout(tScan); tScan = setTimeout(scan, 250); }
  function watch() {
    if (typeof MutationObserver !== 'function') return;
    var mo = new MutationObserver(scanSoon);
    ['tab-countryrules', 'tab-filing', 'tab-share', 'tab-news', 'tab-bugreports', 'tab-cptest', 'tab-stats', 'qfCopiedFromInfo', 'dtPrio', 'allfeatRoot'].forEach(function (id) {
      var el = document.getElementById(id); if (el) mo.observe(el, { childList: true, subtree: true });
    });
  }
  function wrapSwitch() {
    var orig = window.switchTab;
    if (typeof orig !== 'function' || orig.__itip) return;
    var w = function () { var r = orig.apply(this, arguments); close(); scanSoon(); return r; };
    for (var k in orig) { if (Object.prototype.hasOwnProperty.call(orig, k)) { try { w[k] = orig[k]; } catch (e) {} } }
    w.__itip = true;
    window.switchTab = w;
  }
  function init() {
    scan(); watch(); wrapSwitch();
    setTimeout(function () { wrapSwitch(); scan(); }, 1500);
    document.addEventListener('lazy:loaded', scanSoon);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.infoTip = { scan: scan, close: close };
})();
