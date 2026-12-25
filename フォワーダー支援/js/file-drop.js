/* ==========================================================================
   file-drop.js — PDF・画像を「ドラッグ&ドロップ」で読み込む共通の受け口（2026-12）
   --------------------------------------------------------------------------
   各画面（AI で読む・取り込み・キャンセル規定・お知らせを AI で読む など）は、
   読み込む前でも後でもよいので、受け口を 1 つずつ登録する：

     (window.fileDropZones = window.fileDropZones || []).push({
       sel:   '#aoModal.open',          // この要素の上に落とすと受け取る（開いているときだけ合う形に）
       kinds: ['pdf', 'image'],         // 受け取る種類（pdf／image）
       label: 'ここに PDF・画像を落とすと読み込みます',
       ok:    () => true,               // 任意：いま受け取れるか（読み取り中などは false）
       onFile: (file) => { ... },       // 1 つ目のファイルを渡す
     });

   ・登録は配列に足すだけなので、このファイルより先に読み込んでも後でもよい（あとから読む組でも効く）。
   ・合う受け口の上にファイルを持ってくると、その枠に点線と「ここに落とす」の札を出す。
   ・受け口の上で落としたときは、ブラウザがファイルを開いて画面を離れることがないよう止める。
   ・種類が違うファイル・2 つ以上のファイルは、知らせてから（2 つ以上なら 1 つ目だけ）読む。
   ========================================================================== */
(function () {
  'use strict';
  const zones = () => (Array.isArray(window.fileDropZones) ? window.fileDropZones : (window.fileDropZones = []));
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms || 4000); };
  const hasFiles = (e) => !!(e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0);

  function kindOf(f) {
    const t = String((f && f.type) || '').toLowerCase(), n = String((f && f.name) || '').toLowerCase();
    if (t === 'application/pdf' || /\.pdf$/.test(n)) return 'pdf';
    if (/^image\//.test(t) || /\.(png|jpe?g|webp|gif|bmp|heic)$/.test(n)) return 'image';
    return '';
  }
  // e.target から外へたどって、最初に合う受け口（後から登録したものを先に＝内側の画面を優先）
  function find(target) {
    if (!target || !target.closest) return null;
    const list = zones();
    for (let i = list.length - 1; i >= 0; i--) {
      const z = list[i]; if (!z || !z.sel) continue;
      let el = null; try { el = target.closest(z.sel); } catch (_) { el = null; }
      if (!el) continue;
      let ok = true; try { ok = typeof z.ok === 'function' ? z.ok() !== false : true; } catch (_) { ok = false; }
      if (ok) return { z, el };
    }
    return null;
  }

  // ---------- 「ここに落とす」の札 ----------
  let _cur = null, _hint = null, _leaveT = 0;
  function hintEl() {
    if (_hint && document.body.contains(_hint)) return _hint;
    _hint = document.createElement('div');
    _hint.className = 'fdrop-hint'; _hint.setAttribute('aria-hidden', 'true');
    document.body.appendChild(_hint);
    return _hint;
  }
  function show(hit) {
    clearTimeout(_leaveT);
    if (_cur && _cur.el === hit.el) return;
    hide();
    _cur = hit;
    hit.el.classList.add('fdrop-over');
    const h = hintEl();
    const kinds = hit.z.kinds || ['pdf'];
    h.textContent = '📥 ' + (hit.z.label || ('ここに ' + kinds.map((k) => (k === 'pdf' ? 'PDF' : '画像')).join('・') + ' を落とすと読み込みます'));
    // 落とす先の枠の中ほどに出す（窓の外側の暗い所を含む受け口は、中の箱に合わせる）
    const box = (hit.z.box && hit.el.querySelector(hit.z.box)) || hit.el;
    const r = box.getBoundingClientRect();
    h.style.left = Math.round(r.left + r.width / 2) + 'px';
    h.style.top = Math.round(Math.max(r.top + 16, Math.min(r.top + r.height / 2, window.innerHeight - 40))) + 'px';
    h.classList.add('is-on');
  }
  function hide() {
    if (_cur) _cur.el.classList.remove('fdrop-over');
    _cur = null;
    if (_hint) _hint.classList.remove('is-on');
  }

  document.addEventListener('dragover', (e) => {
    if (!hasFiles(e) || e.defaultPrevented) return;     // ほかの受け口（作業フォルダ・添付など）が先に受けたらそちら
    const hit = find(e.target);
    if (!hit) { if (_cur) { clearTimeout(_leaveT); _leaveT = setTimeout(hide, 60); } return; }
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'copy'; } catch (_) {}
    show(hit);
  });
  document.addEventListener('dragleave', (e) => {
    if (!_cur) return;
    // 窓の外（ブラウザの外）へ出たときは relatedTarget が無い
    if (!e.relatedTarget || !_cur.el.contains(e.relatedTarget)) { clearTimeout(_leaveT); _leaveT = setTimeout(hide, 60); }
  });
  document.addEventListener('dragend', hide);
  document.addEventListener('drop', (e) => {
    if (!hasFiles(e) || e.defaultPrevented) { hide(); return; }
    const hit = find(e.target);
    hide();
    if (!hit) return;
    e.preventDefault();
    const files = Array.prototype.slice.call(e.dataTransfer.files || []);
    if (!files.length) return;
    const kinds = hit.z.kinds || ['pdf'];
    const f = files.find((x) => kinds.indexOf(kindOf(x)) >= 0);
    const want = kinds.map((k) => (k === 'pdf' ? 'PDF' : '画像（PNG・JPEG など）')).join('か');
    if (!f) { toast('⚠️ ここでは ' + want + ' を読み込めます（「' + (files[0].name || 'ファイル') + '」は読めません）', 'warn', 5000); return; }
    if (files.length > 1) toast('📄 ファイルは 1 つずつ読み込みます。「' + f.name + '」を読み込みます', 'info', 4500);
    try { hit.z.onFile(f, e); } catch (err) { console.error('[file-drop]', err); toast('⚠️ ファイルを読み込めませんでした', 'warn'); }
  });

  window.fileDropKind = kindOf;
})();
