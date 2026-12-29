/* modal-guard.js — 入力中の窓（モーダル）が勝手に閉じないようにする見張り役（アプリ全体・2026-12）
 *
 * 画面の上に重なって出る窓は、暗い背景（外側）を押すと閉じる作りが多い。次のときは閉じないようにする。
 *   ① 押し始めた場所が窓の中（文字をなぞって選び、外で指・マウスを離した）→ 外側を押したとは見なさない
 *   ② 窓の中で何か入力した（値が最初と変わっている）→ 外側を押しても・Esc でも閉じない。
 *      「入力中なので閉じませんでした。✕ か［キャンセル］で閉じられます」と小さく出す
 *   ③ 日本語の変換中の Esc（変換の取り消し）では閉じない（Mac の Safari などは変換を終えた直後に Esc が届く）
 *   ④ 窓を開いている間は、マウスの横の「戻る／進む」ボタンでページを移らない（親指が当たって窓ごと消えるのを防ぐ）
 *   ⑤ 入力中の窓があるままページを離れる（戻る・再読み込み・トラックパッドを横に払う）ときは、ブラウザの「このサイトを離れますか？」を出す
 * ✕・キャンセルなどのボタンは今までどおり閉じる（はっきり押した操作のため）。
 *
 * 「外側（背景）」の見分け方：画面いっぱいに広がる固定の要素で、半透明の背景（または背景ぼかし）を持ち、中に窓がある要素。
 * 対象外：確認画面（.confirm-overlay・それ自体が「閉じてよいか」を聞く画面）、自分で未保存の確認を持つ #mdDetailModal、下書きを自動で残す #omcModal、
 *        [data-mg-off] を付けた窓。検索欄（type=search・[data-mg-ignore]）の入力は「入力中」に数えない。
 * 窓の側から使える：window.modalGuard.isDirty(窓の要素)＝入力中か（✕ で閉じる前の確認などに）。
 */
(function () {
  'use strict';
  if (window.modalGuard) return;

  const touched = new Set();   // 人が入力した欄（input・textarea・select）
  let downTarget = null;        // 押し始めた要素
  let lastCompEnd = 0;          // 日本語の変換を終えた時刻

  function alpha(bg) {
    const m = /rgba?\(([^)]+)\)/.exec(bg || '');
    if (!m) return bg === 'transparent' ? 0 : 1;
    const p = m[1].split(/[ ,/]+/).filter(Boolean);
    return p.length >= 4 ? parseFloat(p[3]) : 1;
  }
  // 暗い背景（外側）か
  function isBackdrop(el) {
    if (!el || el.nodeType !== 1 || el === document.body || el === document.documentElement) return false;
    if (!el.firstElementChild) return false;
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' && cs.position !== 'absolute') return false;
    const r = el.getBoundingClientRect();
    if (r.width < innerWidth * 0.9 || r.height < innerHeight * 0.9) return false;
    const a = alpha(cs.backgroundColor);
    const blur = (cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.webkitBackdropFilter && cs.webkitBackdropFilter !== 'none');
    return (a > 0 && a < 0.98) || !!blur;
  }
  function overlayOf(el) {
    for (let n = el; n && n !== document.body; n = n.parentElement) if (isBackdrop(n)) return n;
    return null;
  }
  function excluded(ov) {
    return !ov || ov.matches('.confirm-overlay, #mdDetailModal, #omcModal, [data-mg-off]');   // #omcModal（案件のチャット）は書きかけのメールを下書きとして自動で残すため対象外
  }
  function visible(el) {
    if (!el.isConnected || !el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden';
  }
  function changed(el) {
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked !== el.defaultChecked;
    if (el.tagName === 'SELECT') { const d = [...el.options].findIndex(o => o.defaultSelected); return el.selectedIndex !== (d < 0 ? 0 : d); }
    return String(el.value || '') !== String(el.defaultValue || '');
  }
  function prune() { touched.forEach(el => { if (!visible(el)) touched.delete(el); }); }
  function isDirty(ov) {
    if (!ov) return false;
    for (const el of touched) if (ov.contains(el) && el.isConnected && changed(el)) return true;
    return false;
  }

  // 「入力中なので閉じませんでした」の小さな案内
  let hintEl = null, hintTimer = 0;
  function hint(ov) {
    if (!hintEl) {
      hintEl = document.createElement('div');
      hintEl.className = 'mg-hint'; hintEl.setAttribute('role', 'status'); hintEl.setAttribute('aria-live', 'polite');
      hintEl.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483000;background:#1f2a37;color:#fff;font-size:13px;line-height:1.5;padding:8px 14px;border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.3);max-width:calc(100vw - 24px);text-align:center;pointer-events:none;transition:opacity .2s';
    }
    hintEl.textContent = '入力中なので閉じませんでした。閉じるときは ✕ か［キャンセル］を押してください。';
    document.body.appendChild(hintEl); hintEl.style.opacity = '1';
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hintEl.style.opacity = '0'; setTimeout(() => { if (hintEl.style.opacity === '0') hintEl.remove(); }, 250); }, 2600);
    const box = ov && ov.firstElementChild;   // 窓を少しだけ揺らして「ここが開いています」を知らせる
    if (box && box.animate && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      try { box.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 260 }); } catch (e) {}
    }
  }

  function block(e) { e.stopImmediatePropagation(); e.stopPropagation(); if (e.cancelable && e.type !== 'keydown') e.preventDefault(); }

  // 入力した欄を覚える（人の操作だけ）
  document.addEventListener('input', e => {
    const t = e.target;
    if (!e.isTrusted || !t || !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.type === 'file' || t.type === 'search' || (t.closest && t.closest('[data-mg-ignore]'))) return;
    touched.add(t);
  }, true);
  document.addEventListener('change', e => {
    const t = e.target;
    if (!e.isTrusted || !t || !/^(SELECT|INPUT)$/.test(t.tagName) || t.type === 'file' || t.type === 'search' || (t.closest && t.closest('[data-mg-ignore]'))) return;
    touched.add(t);
  }, true);
  document.addEventListener('compositionend', () => { lastCompEnd = Date.now(); }, true);

  // 外側を押す：押し始めの場所を覚える。入力中の窓の外側なら、押し始めの段階から止める（押した瞬間に閉じる作りの窓のため）
  function onDown(e) {
    if (!e.isTrusted) return;
    if (e.type === 'pointerdown') { prune(); downTarget = e.target; }
    const t = e.target;
    if (isBackdrop(t) && !excluded(t) && isDirty(t)) block(e);
  }
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('mousedown', onDown, true);
  window.addEventListener('click', e => {
    if (!e.isTrusted) return;
    const t = e.target;
    if (!isBackdrop(t)) return;
    // ① 窓の中で押し始め、外で離した（文字の選択など）→ 外側を押したとは見なさない
    if (downTarget && downTarget !== t && downTarget.isConnected && t.contains(downTarget)) { block(e); return; }
    // ② 入力中
    if (!excluded(t) && isDirty(t)) { block(e); hint(t); }
  }, true);

  // Esc
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (typeof window.mentionAcOpen === 'function' && window.mentionAcOpen()) return;   // 🔔「@」の候補が出ている間の Esc は、候補を閉じるだけ（js/mentions.js が受け取る）
    // ③ 変換中・変換を終えた直後の Esc は、変換の取り消し（窓は閉じない）
    if (e.isComposing || e.keyCode === 229 || Date.now() - lastCompEnd < 200) { e.stopImmediatePropagation(); e.stopPropagation(); return; }
    prune();
    const ae = document.activeElement;
    let ov = ae && ae !== document.body ? overlayOf(ae) : null;
    if (!ov) { const top = document.elementFromPoint(4, 4); ov = top ? overlayOf(top) : null; }
    if (ov && !excluded(ov) && isDirty(ov)) { block(e); hint(ov); }
  }, true);

  // ④ 窓を開いている間は、マウスの「戻る／進む」ボタン（横のボタン）でページを移らない（2026-12）
  //    マウスを大きく動かしたときに親指が横のボタンに当たると、ブラウザが前のページへ戻って窓ごと消えるため
  function openOverlays() {
    const out = [];
    document.querySelectorAll('body > *, [class*="overlay"], [class*="modal"], [role="dialog"]').forEach(el => { if (el.firstElementChild && visible(el) && isBackdrop(el) && out.indexOf(el) < 0) out.push(el); });
    return out;
  }
  function onSideButton(e) {
    if (e.button !== 3 && e.button !== 4) return;
    if (!openOverlays().length) return;
    e.preventDefault(); e.stopPropagation();
  }
  ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick'].forEach(t => window.addEventListener(t, onSideButton, true));
  // ⑤ 入力中の窓があるまま、ページを離れる（戻る・再読み込み・タブを閉じる・トラックパッドを横に払う）ときは、ブラウザの確認を出す
  window.addEventListener('beforeunload', e => {
    if (window.__fwdLoggingOut) return;   // ログアウトの読み直し（logout-clean.js）は止めない
    prune();
    if (openOverlays().some(ov => !excluded(ov) && isDirty(ov))) { e.preventDefault(); e.returnValue = ''; }
  });

  window.modalGuard = {
    isDirty: el => { prune(); const ov = el && (isBackdrop(el) ? el : overlayOf(el)); return isDirty(ov || el); },
    isBackdrop: isBackdrop,
    reset: el => { touched.forEach(x => { if (!el || el.contains(x)) touched.delete(x); }); },
  };
})();
