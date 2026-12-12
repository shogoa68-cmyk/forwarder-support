// 軽量化（2026-12・第 2 段）：CSS の `body:has(…)` の代わりに、body に目印のクラスを付ける。
// `body:has(…)` は、画面のどこかが変わるたびにページ全体の見た目を計算し直す原因になっていた
// （新しい見積を開く・行を足すなど、要素が多く変わる操作が重かった）。
// ここで「その状態か」を調べて body.hf-… を付け外しし、CSS は `body.hf-…` で書く。
// 調べ直すのは、ページの中の class／hidden／data-view が変わったとき・要素が増減したとき（まとめて 1 回）と、
// 入力欄への焦点の出入り。値が変わるときだけ書く（同じ値を書くと、それ自体が再計算の原因になるため）。
(function () {
  'use strict';
  const q = s => document.querySelector(s);
  const FLAGS = [
    ['hf-pv',     () => !!q('#previewOverlay.open')],
    ['hf-scpv',   () => !!q('#scPreviewOverlay:not([hidden])')],
    ['hf-tq',     () => !!q('#tab-quote-make.active')],
    ['hf-qd',     () => !!q('#quoteDocOverlay.open')],
    ['hf-pvdoc',  () => !!q('#previewBox.layout-doc')],
    ['hf-cmp',    () => !!q('#compareOverlay.open')],
    ['hf-tm',     () => !!q('#tab-master.active')],
    ['hf-cb',     () => !!q('#tab-calc.cb-on.active')],
    ['hf-mback',  () => !!q('#tab-master.active #masterBackBar:not([hidden])')],
    ['hf-mbackany', () => !!q('#masterBackBar:not([hidden])')],
    ['hf-mmreg',  () => !!q('#masterNewModal.mm-reg')],
    ['hf-memo',   () => !!q('#qfMemoFloat:not([hidden])')],
    ['hf-ccsheet',() => !!q('.cc-root.cc-has-sheet, .cc-root[data-view="form"]')],
    ['hf-t-ops',  () => !!q('#tab-ops.active')],
    ['hf-t-industry', () => !!q('#tab-industry.active')],
    ['hf-t-home', () => !!q('#tab-home.active')],
    ['hf-t-allfeat', () => !!q('#tab-allfeat.active')],
  ];
  // 焦点：見積入力の文字の欄（チェック・ラジオ・ボタンは除く）／見積入力のどの入力欄でも
  const TEXT_FOCUS = '#tab-quote-make.active input:focus:not([type=checkbox]):not([type=radio]):not([type=button]), #tab-quote-make.active textarea:focus';
  const ANY_FOCUS = '#tab-quote-make.active input:focus, #tab-quote-make.active textarea:focus';
  function set(b, cls, on) { if (b.classList.contains(cls) !== on) b.classList.toggle(cls, on); }
  function syncFocus() {
    const b = document.body; if (!b) return;
    const el = document.activeElement;
    set(b, 'hf-tqfocus', !!(el && el.matches && el.matches(TEXT_FOCUS)));
    set(b, 'hf-tqfocus2', !!(el && el.matches && el.matches(ANY_FOCUS)));
  }
  function sync() {
    const b = document.body; if (!b) return;
    for (const [cls, fn] of FLAGS) set(b, cls, fn());
    syncFocus();
  }
  const inTable = n => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return !!(e && e.closest && e.closest('#tableBody, #mcList, #caSel, #sumTable, #sumRemark, .quote-right-col, #e2Total, #e2Steps, #e2Head')); };
  let queued = false;
  function queue() { if (queued) return; queued = true; queueMicrotask(() => { queued = false; sync(); }); }
  function start() {
    sync();
    new MutationObserver(muts => {
      // body 自身の目印の付け外しで呼ばれたときは何もしない（無限に回らないように）
      // 軽量化（2026-12）：明細の表の中の変化では調べ直さない（目印の対象は表の中に無い）
      for (const m of muts) { if (m.target !== document.body || m.type !== 'attributes') { if (inTable(m.target)) continue; queue(); return; } }
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden', 'data-view'] });
    document.addEventListener('focusin', syncFocus, true);
    document.addEventListener('focusout', () => setTimeout(syncFocus, 0), true);
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  window.hasFlagsSync = sync;
})();
