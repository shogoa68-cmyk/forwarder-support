// ================================================================
//  社内メモの「常に前面」小窓（2026-12）
//  料金表・メールなどを別のアプリで見ながら社内メモを読み書きできるよう、ブラウザの外の一番手前に小窓で出す。
//  方式：Document Picture-in-Picture（Chrome／Edge 116 以降）＝明細の小窓（pip-compact.js）と同じ。
//  ブラウザの決まりで小窓は 1 ページに 1 つだけ。明細の小窓が開いているときは、その小窓の中にメモの欄を開く。
//  データの持ち方は変えない：小窓の文字は #qf-memo へ書き込み input を発火する（保存・未保存の印・付箋はそのまま動く）。
//  入口：window.memoPipToggle()（付箋の見出しの「🪟」・見積入力の「⋯」）
// ================================================================
(function () {
  'use strict';
  const SIZE_KEY = 'memoPipSize_v1';
  const $ = id => document.getElementById(id);
  const supported = () => !!(window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === 'function');
  let win = null, doc = null, timer = null;

  const CSS = `
    :root{color-scheme:light}
    *{box-sizing:border-box}
    html,body{height:100%}
    body{margin:0;display:flex;flex-direction:column;font:14px/1.6 "Noto Sans JP","Hiragino Sans","Segoe UI",Meiryo,sans-serif;color:#3a2a10;background:#fffbea}
    .hd{flex:none;display:flex;align-items:center;gap:8px;padding:7px 10px;background:linear-gradient(135deg,#f5e8bf,#f0d98a);border-bottom:1px solid #d4a940}
    .hd b{font-size:14px;white-space:nowrap}
    .lb{font-size:12px;border-radius:4px;padding:0 6px;background:#efe7d4;color:#5a4a2a;white-space:nowrap}
    .case{flex:1;min-width:0;font-size:12px;color:#6a4c1f;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .hd button{font:inherit;font-size:13px;border:1px solid rgba(160,110,40,.4);background:rgba(255,255,255,.6);color:#5a3a10;border-radius:6px;padding:3px 10px;cursor:pointer;white-space:nowrap}
    .hd button:hover{background:#fff}
    .note{flex:none;font-size:12px;color:#7a5a20;background:#fdf0c8;padding:5px 10px;border-bottom:1px solid #ecd9a0}
    .note[hidden]{display:none}
    textarea{flex:1;min-height:0;width:100%;resize:none;border:0;outline:none;padding:10px 12px;font:inherit;font-size:14px;line-height:1.7;color:#3a2a10;background:transparent}
    textarea[readonly]{color:#6a5a40;background:#f8f3e2}
    .ft{flex:none;display:flex;gap:8px;align-items:center;padding:4px 10px;font-size:12px;color:#8a6a30;border-top:1px solid #ecd9a0}
    .ft span:first-child{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  `;

  function toast(msg) { try { (window.quoteShowToast || window.showToast || function () {})(msg); } catch (e) {} }

  // いまメモを書いてよいか（見積を開いていない・閲覧中は読むだけ）
  function state() {
    const tab = $('tab-quote-make');
    if (!tab || tab.classList.contains('qp-dash') || document.body.classList.contains('qp-dash-active')) return { ro: true, dash: true, note: '見積を開くと、その案件の社内メモが出ます。' };
    if (tab.classList.contains('qmode-view')) return { ro: true, note: '閲覧中です。元の画面で「編集を始める」と書き込めます。' };
    return { ro: false, note: '' };
  }

  function caseLabel() {
    const ref = ($('qf-ref') || {}).value || '';
    const nm = (($('qf-case-name') || {}).value || '').trim() || ((($('qf-memo') || {}).value || '').split('\n')[0] || '').trim();
    return [ref, nm].filter(Boolean).join(' / ') || '（案件名なし）';
  }

  // 1 つの小窓の中のメモ欄を、元の #qf-memo とそろえる（明細の小窓からも使う）
  function syncArea(ta, noteEl, caseEl) {
    const src = $('qf-memo'); if (!ta) return;
    const st = state();
    // 元のメモが（この小窓以外で）変わったときだけ書き直す＝打っている途中の文字を消さない
    const v = st.dash || !src ? '' : src.value;
    if (st.ro || ta.__mpSeen !== v) { if (ta.value !== v) ta.value = v; ta.__mpSeen = v; }
    ta.readOnly = st.ro;
    if (noteEl) { noteEl.textContent = st.note; noteEl.hidden = !st.note; }
    if (caseEl) { const c = st.dash ? '' : caseLabel(); if (caseEl.textContent !== c) { caseEl.textContent = c; caseEl.title = c; } }
    const cnt = ta.ownerDocument.getElementById('mpCount'); if (cnt) cnt.textContent = (ta.value || '').length + ' 文字';
  }
  function writeBack(ta) {
    const src = $('qf-memo'); if (!src || state().ro) return;
    if (src.value === ta.value) { ta.__mpSeen = ta.value; return; }
    src.value = ta.value; ta.__mpSeen = ta.value;
    src.dispatchEvent(new Event('input', { bubbles: true }));   // 付箋・未保存の印・保存はこの input に乗っている
    if (typeof window.qmfSync === 'function') window.qmfSync();
  }
  window.memoPipSyncArea = syncArea;
  window.memoPipWriteBack = writeBack;

  function sync() {
    if (!win || win.closed || !doc) return;
    syncArea(doc.getElementById('mpTa'), doc.getElementById('mpNote'), doc.getElementById('mpCase'));
  }

  function build() {
    doc.title = '社内メモ';
    const st = doc.createElement('style'); st.textContent = CSS; doc.head.appendChild(st);
    doc.body.innerHTML =
      '<div class="hd"><b>📝 社内メモ</b><span class="lb">🔒 社内だけ</span><span class="case" id="mpCase"></span>'
      + '<button type="button" id="mpBack" title="元の画面を前面に出す">元の画面へ</button><button type="button" id="mpClose">閉じる</button></div>'
      + '<div class="note" id="mpNote" hidden></div>'
      + '<textarea id="mpTa" placeholder="1行目が案件名になります。担当者間の申し送り・注意事項など（お客様向けの出力には含まれません）"></textarea>'
      + '<div class="ft"><span>この小窓は、ほかのアプリの上にも出たままになります（Chrome・Edge）</span><span id="mpCount"></span></div>';
    const ta = doc.getElementById('mpTa');
    ta.addEventListener('input', () => { writeBack(ta); sync(); });
    doc.getElementById('mpClose').addEventListener('click', () => { try { win.close(); } catch (e) {} });
    doc.getElementById('mpBack').addEventListener('click', () => { try { window.focus(); } catch (e) {} });
    doc.addEventListener('keydown', e => { if (e.key === 'Escape' && e.target !== ta) { try { win.close(); } catch (x) {} } });
  }

  function refreshButtons() {
    const on = !!(win && !win.closed);
    document.querySelectorAll('[data-memo-pip-btn]').forEach(b => {
      b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.title = on ? '社内メモの小窓を閉じる' : '社内メモを、ほかのアプリの上にも出す小窓で開く（Chrome・Edge）';
    });
  }

  function cleanup() {
    if (timer) { clearInterval(timer); timer = null; }
    const src = $('qf-memo'); if (src) src.removeEventListener('input', sync);
    win = null; doc = null;
    refreshButtons();
  }

  async function open() {
    // 明細の小窓が開いていれば、その中にメモの欄を開く（小窓は 1 ページに 1 つまで）
    if (typeof window.quotePipIsOpen === 'function' && window.quotePipIsOpen()) { window.quotePipShowMemo(true); return; }
    if (!supported()) { toast('この機能は Chrome／Edge（バージョン116以降）で使えます。Safari・Firefox では未対応です。'); return; }
    let size = { width: 380, height: 360 };
    try { const s = JSON.parse(localStorage.getItem(SIZE_KEY) || 'null'); if (s && s.width >= 260 && s.height >= 180) size = s; } catch (e) {}
    try { win = await window.documentPictureInPicture.requestWindow({ width: size.width, height: size.height }); }
    catch (e) { win = null; toast('小窓を開けませんでした：' + (e && e.message ? e.message : e)); return; }
    doc = win.document;
    build(); sync();
    const src = $('qf-memo'); if (src) src.addEventListener('input', sync);
    timer = setInterval(sync, 1000);   // 案件の切り替え・閲覧／編集の切り替えなど、input の出ない変化も拾う
    win.addEventListener('pagehide', () => {
      try { localStorage.setItem(SIZE_KEY, JSON.stringify({ width: win.innerWidth, height: win.innerHeight })); } catch (e) {}
      cleanup();
    });
    // 画面の中の付箋は重ねて出さない（同じメモを 2 か所で打たない）
    if (typeof window.closeMemoFloat === 'function' && $('qfMemoFloat') && !$('qfMemoFloat').hasAttribute('hidden')) window.closeMemoFloat();
    refreshButtons();
    try { doc.getElementById('mpTa').focus(); } catch (e) {}
  }

  function toggle() {
    if (win && !win.closed) { try { win.close(); } catch (e) {} return; }
    open();
  }

  window.memoPipToggle = toggle;
  window.memoPipIsOpen = () => !!(win && !win.closed);
  window.memoPipSync = sync;
  document.addEventListener('DOMContentLoaded', refreshButtons);
})();
