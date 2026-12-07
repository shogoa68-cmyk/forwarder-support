/* 💬 お客様ごとの「話せる話題」（2026-12）
 *   業界ニュースの記事（直近 30 日）から、このお客様に話せそうなものを集めて見せる。
 *   理由＝①社名が記事に出た ②このお客様の案件でよく使う港 ③その港の国（日本は除く）
 *   ・見積入力：お客様名を入れると、お客様名の欄のすぐ下に［💬 話せる話題 N］。押すと一覧の吹き出し
 *   ・マスター管理：お客様の詳細の「ニュース」タブの下に一覧（ntMountPanel）
 *   記事を読むだけ（SQL・保存なし）。判定は js/industry-news.js の topicsFor／topicsForCustomer。
 */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = () => window.industryNews;
  const shortDay = d => { const m = String(d || '').match(/^\d{4}-(\d{2})-(\d{2})/); return m ? (+m[1]) + '/' + (+m[2]) : ''; };
  const first = r => { const f = api() && api().sumLines ? api().sumLines(r)[0] : ''; return f || ''; };

  function itemHtml(it, cls) {
    const r = it.a;
    return '<li class="' + cls + '"><button type="button" class="nt-open" data-nt-open="' + esc(r.id) + '">' +
      '<b class="nt-t">' + (r.importance === 3 ? '<span class="nt-hot">🔥</span>' : '') + esc(r.title) + '</b>' +
      '<span class="nt-why">' + esc(it.why) + ' ・ ' + esc(shortDay(r.pub_date)) + '</span>' +
      (r.sales_angle ? '<span class="nt-sales">💼 ' + esc(r.sales_angle) + '</span>' : (first(r) ? '<span class="nt-sales">' + esc(first(r)) + '</span>' : '')) +
      '</button></li>';
  }
  const stateMsg = st => st === 'login' ? 'ログインすると、業界ニュースの記事から話題を探せます。'
    : st === 'missing' ? '業界ニュースの準備がまだです。'
    : st === 'error' ? '記事を読み込めませんでした。'
    : '直近 30 日の記事に、このお客様に関係しそうなものはありませんでした。';

  // ---------- 見積入力：取引ルールの帯の下の［💬 話せる話題 N］ ----------
  let _last = '', _seq = 0, _items = [], _cust = '';
  // お客様名の欄のすぐ下（旧画面・新しい画面とも同じ場所）
  function badgeEl() {
    const inp = document.getElementById('qf-customer');
    const row = inp && (inp.closest('.qf-customer-row') || inp);
    let el = document.getElementById('ntBadge');
    if (!row) return el;
    if (!el) { el = document.createElement('div'); el.id = 'ntBadge'; el.className = 'nt-badge'; el.hidden = true; }
    if (el.previousElementSibling !== row) row.insertAdjacentElement('afterend', el);
    return el;
  }
  async function refreshBadge(force) {
    const inp = document.getElementById('qf-customer'); if (!inp || !api()) return;
    const name = inp.value.trim();
    const el = badgeEl(); if (!el) return;
    if (!force && name === _last) return;
    _last = name;
    if (!name) { el.hidden = true; el.innerHTML = ''; _items = []; return; }
    const my = ++_seq;
    const res = await api().topicsFor(name, { limit: 8 });
    if (my !== _seq) return;
    _items = res.items; _cust = name;
    if (res.state !== 'ok' || !res.items.length) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = '<button type="button" class="nt-badge-btn" data-nt="pop" aria-haspopup="dialog" title="業界ニュースの記事から、このお客様に話せそうな話題">💬 話せる話題 <b>' + res.items.length + '</b>' +
      (res.items.some(i => i.a.importance === 3) ? '<span class="nt-badge-hot">🔥 要注目あり</span>' : '') + '</button>';
  }
  function closePop() { const p = document.getElementById('ntPop'); if (p) p.remove(); }
  function openPop(anchor) {
    closePop();
    const p = document.createElement('div'); p.id = 'ntPop'; p.className = 'nt-pop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', '話せる話題');
    p.innerHTML = '<div class="nt-pop-h"><b>💬 ' + esc(_cust) + ' に話せる話題</b><button type="button" class="nt-x" data-nt="close" aria-label="閉じる">✕</button></div>' +
      '<p class="nt-pop-s">業界ニュースの直近 30 日の記事から。社名・よく使う港・取引のある国でつないでいます。</p>' +
      '<ul class="nt-list">' + _items.map(it => itemHtml(it, 'nt-item')).join('') + '</ul>';
    document.body.appendChild(p);
    const r = anchor.getBoundingClientRect(), w = Math.min(420, innerWidth - 16);
    p.style.width = w + 'px';
    if (innerWidth <= 600) { p.classList.add('is-sheet'); }
    else { p.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px'; p.style.top = Math.min(r.bottom + 6, innerHeight - 120) + 'px'; }
    const f = p.querySelector('.nt-open'); if (f) f.focus();
  }
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-nt],[data-nt-open]');
    if (!t) { if (document.getElementById('ntPop') && !e.target.closest('#ntPop')) closePop(); return; }
    if (t.dataset.ntOpen) { closePop(); if (api()) api().openFromOutside(t.dataset.ntOpen); return; }
    if (t.dataset.nt === 'pop') { if (document.getElementById('ntPop')) closePop(); else openPop(t); }
    else if (t.dataset.nt === 'close') closePop();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.getElementById('ntPop')) { closePop(); e.stopPropagation(); } }, true);
  let _t = null;
  const kick = () => { clearTimeout(_t); _t = setTimeout(() => refreshBadge(false), 400); };
  document.addEventListener('input', e => { if (e.target && e.target.id === 'qf-customer') kick(); });
  document.addEventListener('change', e => { if (e.target && e.target.id === 'qf-customer') kick(); });
  // 案件を開いた・新規作成したとき（値がプログラムで変わる）にも追いつく
  setInterval(() => { const i = document.getElementById('qf-customer'); if (i && i.value.trim() !== _last && document.querySelector('#tab-quote-make.active')) refreshBadge(false); }, 2000);
  window.ntRefreshBadge = () => refreshBadge(true);

  // ---------- マスター管理：お客様の詳細の一覧 ----------
  window.ntMountPanel = async function (el, name) {
    if (!el || !api()) return;
    el.innerHTML = '<p class="nt-empty">記事を読み込んでいます…</p>';
    const res = await api().topicsFor(name, { limit: 10 });
    if (!el.isConnected) return;
    el.innerHTML = res.state === 'ok' && res.items.length
      ? '<ul class="nt-list">' + res.items.map(it => itemHtml(it, 'nt-item')).join('') + '</ul><p class="nt-note">記事を押すと業界ニュースの画面で開きます。</p>'
      : '<p class="nt-empty">' + esc(stateMsg(res.state)) + '</p>';
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-nt-open]'); if (!b) return;
      e.stopPropagation();
      if (typeof window.statsCloseMasterDetail === 'function') window.statsCloseMasterDetail();
      if (api()) api().openFromOutside(b.dataset.ntOpen);
    });
  };
})();
