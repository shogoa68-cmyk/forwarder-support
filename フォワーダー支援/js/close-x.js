/* close-x.js — 窓（ポップアップ）の閉じるボタンを「右上の角の ✕」にそろえる（アプリ全体・2026-12）
 *
 * 画面いっぱいの暗い背景の上に出る窓は、作られた時期ごとに閉じるボタンの場所・大きさがばらばらだった
 * （右上の小さな ×・見出しのまん中・ボタンの列の途中・左下の［閉じる］だけ など）。
 * この見張り役が、窓が開くたびに次のようにそろえる（元の作りは書き換えない）。
 *   ① 窓の上のほうにある元の ✕／［閉じる］を、窓の右上の角（上から 10px・右から 10px）へ動かし、
 *      同じ大きさ・見た目の ✕（PC 36px／スマホ 44px）にする（ボタンそのものを動かすので、押したときの動き・
 *      閉じる前の確認などは今までどおり。［閉じる］の文字は残し、見た目だけ ✕ にする＝.wx-x）
 *   ② 上のほうに閉じるボタンが無く、下に［閉じる］［キャンセル］だけがある窓は、右上の角に ✕ を足す（.wx-btn）。
 *      押すとその［閉じる］を押す。下の［閉じる］［キャンセル］はそのまま残す（2026-12 ユーザーの判断）
 *   ③ 見出しの文字やボタンが ✕ の下にもぐるときは、その行の右に余白を足す
 * 閉じるボタンが何も無い窓には ✕ を出さない（何を押せば閉じるか分からないため）。
 * 対象外：確認画面（.confirm-overlay・それ自体が「閉じてよいか」を聞く画面）、[data-wx-off] を付けた窓。
 * window.closeX.refresh() で今すぐそろえ直す。window.closeX.info(窓) で、見つけた閉じるボタンを返す（試験用）。
 */
(function () {
  'use strict';
  if (window.closeX) return;

  const X_RE = /^(✕|×|✖|✗|╳)$/;
  const CLOSE_RE = /^(✕|×|✖)?\s*(閉じる|とじる|Close)$/i;
  const BOTTOM_RE = /^(✕|×)?\s*(閉じる|とじる|キャンセル|やめる|Close|Cancel)$/i;
  const NOT_CLOSE_RE = /削除|消す|外す|クリア|取り消|解除|remove|delete|clear/i;
  const TOP_AREA = 96;     // 窓の上からこの範囲を「上のほう」と見なす
  const OV_SEL = 'body > *, [class*="overlay"], [class*="Overlay"], [class*="modal"], [id*="Modal"], [id*="modal"], [id*="Overlay"], [id*="overlay"], [role="dialog"]';

  function visible(el) {
    if (!el || !el.isConnected || !el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  // 画面いっぱいの固定の要素（窓の背景）か
  function isOverlay(el) {
    if (!el || el.nodeType !== 1 || el === document.body || !el.firstElementChild) return false;
    if (el.classList.contains('wx-btn') || el.closest('.confirm-overlay, [data-wx-off]')) return false;
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') return false;
    const r = el.getBoundingClientRect();
    return r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9;
  }
  // 窓の本体（白い箱）：子が画面いっぱいに並ぶ全画面の窓は背景そのもの、ほかはいちばん大きい子
  function boxOf(ov) {
    let box = ov;
    for (let depth = 0; depth < 3; depth++) {
      const kids = [...box.children].filter(k => !k.classList.contains('wx-btn') && visible(k) && getComputedStyle(k).position !== 'fixed');
      if (!kids.length) break;
      const br = box.getBoundingClientRect();
      let best = null, ba = 0, u = { l: 1e9, t: 1e9, r: -1e9, b: -1e9 };
      kids.forEach(k => { const r = k.getBoundingClientRect(); const a = r.width * r.height; if (a > ba) { ba = a; best = k; } u.l = Math.min(u.l, r.left); u.t = Math.min(u.t, r.top); u.r = Math.max(u.r, r.right); u.b = Math.max(u.b, r.bottom); });
      // 子どもが並んで背景いっぱいを埋めている（上の帯＋本文 など）→ 背景そのものが窓
      if (kids.length > 1 && (u.r - u.l) >= br.width * 0.97 && (u.b - u.t) >= br.height * 0.97) break;
      const bestR = best.getBoundingClientRect();
      box = best;
      if (bestR.width < innerWidth * 0.97 || bestR.height < innerHeight * 0.97) break;   // 画面より小さい箱が見つかった
    }
    return box;
  }
  function label(el) { return (el.textContent || '').replace(/\s+/g, ' ').trim(); }
  function attrs(el) { return (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || ''); }
  function clickable(el) {
    return el.matches('button, a, [role="button"], [onclick], .close, [class*="close"], [class*="-x"]');
  }
  // 窓が元から持っている閉じるボタン
  function findClose(ov, box) {
    const br = box.getBoundingClientRect();
    const all = [...ov.querySelectorAll('button, a, span, div, i')].filter(el =>
      !el.classList.contains('wx-btn') && el.children.length <= 1 && !el.closest('.confirm-overlay') && clickable(el));
    const top = [], bottom = [];
    for (const el of all) {
      const t = label(el), a = attrs(el);
      if (t.length > 8) continue;
      if (NOT_CLOSE_RE.test(a)) continue;
      const isX = X_RE.test(t) || (t === '' && /閉じる|close/i.test(a));
      const isClose = CLOSE_RE.test(t);
      if (!isX && !isClose && !BOTTOM_RE.test(t)) continue;
      if (!visible(el)) continue;
      // 別の窓（入れ子の窓）の中のボタンは数えない
      let nested = false;
      for (let n = el.parentElement; n && n !== ov; n = n.parentElement) if (isOverlay(n)) { nested = true; break; }
      if (nested) continue;
      // 前回そろえたボタン（右上の角へ動かしたもの）
      if (el.classList.contains('wx-x')) { top.push({ el, r: null }); continue; }
      const r = el.getBoundingClientRect();
      if ((isX || isClose) && r.top - br.top < TOP_AREA && r.top >= br.top - 80) top.push({ el, r });
      else if (!isX && BOTTOM_RE.test(t) && br.bottom - r.bottom < 120) bottom.push({ el, r });
    }
    if (top.length) {
      top.sort((p, q) => (q.r ? q.r.right : 1e9) - (p.r ? p.r.right : 1e9));
      return { el: top[0].el, where: 'top' };
    }
    if (bottom.length) {
      // 「閉じる」を「キャンセル」より先に。同じなら右のもの
      bottom.sort((p, q) => (/閉じる|close/i.test(label(q.el)) - /閉じる|close/i.test(label(p.el))) || (q.r.right - p.r.right));
      return { el: bottom[0].el, where: 'bottom' };
    }
    return null;
  }

  const state = new WeakMap();   // 背景 → { btn, src }

  // 窓の右上の角の位置（画面の座標）
  function corner(box) {
    const br = box.getBoundingClientRect();
    const size = innerWidth <= 600 ? 44 : 36, gap = 10;
    return { x: Math.min(br.right, innerWidth) - gap - size, y: Math.max(br.top, 0) + gap, size };
  }
  // 元のボタンを右上の角へ動かす（どの要素の中にあっても、いったん 0,0 に置いてずれを測って合わせる）
  function moveOriginal(box, el) {
    const c = corner(box), s = el.style;
    el.classList.add('wx-x');
    s.setProperty('position', 'absolute', 'important');
    s.setProperty('width', c.size + 'px', 'important');
    s.setProperty('height', c.size + 'px', 'important');
    s.setProperty('left', '0px', 'important');
    s.setProperty('top', '0px', 'important');
    s.setProperty('right', 'auto', 'important');
    s.setProperty('bottom', 'auto', 'important');
    s.setProperty('transform', 'none', 'important');
    // 見た目（文字の［閉じる］も ✕ に）。元のボタンの強い指定に負けないよう、ここだけ要素に直接入れる
    ['font-size:0', 'padding:0', 'margin:0', 'min-width:0', 'max-width:none', 'line-height:1', 'display:inline-flex', 'align-items:center', 'justify-content:center', 'overflow:hidden', 'box-sizing:border-box', 'z-index:50']
      .forEach(kv => { const i = kv.indexOf(':'); s.setProperty(kv.slice(0, i), kv.slice(i + 1), 'important'); });
    const r0 = el.getBoundingClientRect();
    s.setProperty('left', Math.round(c.x - r0.left) + 'px', 'important');
    s.setProperty('top', Math.round(c.y - r0.top) + 'px', 'important');
  }
  function place(ov, box, btn) {
    const or = ov.getBoundingClientRect(), br = box.getBoundingClientRect();
    const size = innerWidth <= 600 ? 44 : 36, gap = 10;
    const top = Math.max(br.top, 0) - or.top + ov.scrollTop + gap;
    const right = or.right - Math.min(br.right, innerWidth) + gap - ov.scrollLeft;
    btn.style.top = Math.round(top) + 'px';
    btn.style.right = Math.round(right) + 'px';
    btn.style.width = btn.style.height = size + 'px';
  }
  // ✕ の下にもぐる見出し・ボタンの行に、右の余白を足す
  function makeRoom(box, btn, src) {
    const xr = btn.getBoundingClientRect();
    for (let round = 0; round < 3; round++) {
      let hit = null;
      const els = box.querySelectorAll('button, a, input, select, textarea, label, h1, h2, h3, h4, [class*="title"], [class*="head"] span, [class*="head"] b, [class*="head"] strong, [role="button"]');
      for (const el of els) {
        if (el === btn || el === src || el.contains(btn) || (src && src.contains(el)) || !visible(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.right > xr.left - 4 && r.left < xr.right && r.bottom > xr.top && r.top < xr.bottom + 2) { hit = el; break; }
      }
      if (!hit) return;
      // 右端が窓の右端に近い、いちばん外側の「行」を探す
      let row = hit, n = hit;
      const br = box.getBoundingClientRect();
      while (n && n !== box && n.parentElement) {
        const r = n.getBoundingClientRect();
        if (r.right >= br.right - 40 && r.height < 240) row = n;
        if (n.parentElement === box) break;
        n = n.parentElement;
      }
      if (row.dataset.wxPad) return;   // もう足した
      const cs = getComputedStyle(row);
      const need = Math.ceil(br.right - xr.left + 6) - (br.right - row.getBoundingClientRect().right);
      row.dataset.wxPad = '1';
      row.style.setProperty('padding-right', (parseFloat(cs.paddingRight) || 0) + Math.max(need - (parseFloat(cs.paddingRight) || 0), 0) + 'px', 'important');
    }
  }

  function apply(ov) {
    const box = boxOf(ov);
    const found = findClose(ov, box);
    let st = state.get(ov);
    const dropBtn = () => { if (st && st.btn) { st.btn.remove(); st.btn = null; } };
    if (!found) { dropBtn(); return; }
    ov.dataset.wxOv = '1';
    if (!st) { st = {}; state.set(ov, st); }
    // 開いた直後は、文字の読み込み・中身の描き足しで窓が少し動くことがあるので、少しあとにも合わせ直す
    if (!st.open) { st.open = true; setTimeout(later, 350); setTimeout(later, 1200); }
    st.box = box; st.src = found.el;
    if (found.where === 'top') {
      // 元のボタンを右上の角へ
      dropBtn();
      moveOriginal(box, found.el);
      makeRoom(box, found.el, found.el);
      return;
    }
    if (!st.btn || !st.btn.isConnected || st.btn.parentElement !== ov) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'wx-btn'; b.textContent = '✕';
      b.setAttribute('aria-label', '閉じる'); b.title = '閉じる（Esc）';
      b.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation();
        const f = findClose(ov, boxOf(ov));
        if (f && f.el) f.el.click();
      });
      ['pointerdown', 'mousedown'].forEach(t => b.addEventListener(t, e => e.stopPropagation()));
      ov.appendChild(b);
      st.btn = b;
    }
    place(ov, box, st.btn);
    makeRoom(box, st.btn, found.el);
  }

  let timer = 0, busy = false;
  function scan() {
    timer = 0;
    if (busy) return;
    busy = true;
    try {
      const seen = new Set();
      document.querySelectorAll(OV_SEL).forEach(el => { if (!seen.has(el) && isOverlay(el)) seen.add(el); });
      // 名前で見つからない窓も：画面のまん中・四隅の近くに重なっている要素から、背景をさかのぼって探す
      const pts = [[innerWidth / 2, innerHeight / 2], [12, 12], [innerWidth - 12, innerHeight - 12], [innerWidth / 2, 40]];
      for (const [x, y] of pts) {
        for (const el of (document.elementsFromPoint ? document.elementsFromPoint(x, y) : [])) {
          for (let n = el; n && n !== document.body; n = n.parentElement) {
            if (seen.has(n)) break;
            if (isOverlay(n)) { seen.add(n); break; }
          }
        }
      }
      // 入れ子の背景は外側だけ（外側の窓の中に別の窓が開いているときは、それぞれ別に）
      seen.forEach(ov => { try { apply(ov); } catch (e) { /* 1 つの窓の失敗で全体を止めない */ } });
      // 閉じた窓に残った ✕ を片づける
      document.querySelectorAll('.wx-btn').forEach(b => { const ov = b.parentElement; if (!ov || !seen.has(ov)) b.remove(); });
      document.querySelectorAll('[data-wx-ov]').forEach(ov => { if (!seen.has(ov)) { const st = state.get(ov); if (st) st.open = false; } });
    } finally {
      busy = false;
    }
  }
  function later() { if (!timer) timer = setTimeout(() => requestAnimationFrame(scan), 60); }

  const mo = new MutationObserver(list => {
    if (busy) return;
    for (const m of list) {
      const t = m.target;
      if (t && t.classList && (t.classList.contains('wx-btn') || (m.type === 'attributes' && t.classList.contains('wx-x')))) continue;
      if (m.type === 'attributes' && m.attributeName === 'style' && t.dataset && t.dataset.wxPad) continue;
      later(); return;
    }
  });
  function start() {
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open'] });
    window.addEventListener('resize', later);
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', later);
    // 窓が動きながら出てくる（下からせり上がる など）ときは、動き終わってから合わせ直す
    ['transitionend', 'animationend'].forEach(t => document.addEventListener(t, e => { if (e.target && e.target.nodeType === 1 && !e.target.classList.contains('wx-x') && !e.target.classList.contains('wx-btn')) later(); }, true));
    // 窓の中を動かした（スクロール）ときは、動かした ✕ の場所を合わせ直す
    document.addEventListener('scroll', e => { if (document.querySelector('.wx-x') && e.target && e.target.nodeType === 1 && e.target.closest && e.target.closest('[data-wx-ov]')) later(); }, true);
    later();
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

  window.closeX = {
    refresh: scan,
    info: ov => { const box = boxOf(ov); const f = findClose(ov, box); return { box, src: f && f.el, where: f && f.where, btn: (state.get(ov) || {}).btn || null }; },
  };
})();
