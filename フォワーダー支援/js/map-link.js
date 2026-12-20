/* 🧭 住所から地図アプリで道案内（2026-12）
 *   マスターの住所（お客様の「所在地」・サブコン／代理店の「住所（所在地）」・倉庫・配送先の住所・担当者ごとの所在地）の下に
 *   ［🧭 ここへ行く］を出す。押すと地図アプリが「現在地 → その住所」の道案内で開く。
 *   - Google マップの共通リンク（https://www.google.com/maps/dir/?api=1&destination=…）。スマホでは Google マップのアプリ、
 *     入っていなければブラウザの Google マップ。出発地を書かないので「現在地から」になる
 *   - iPhone・iPad・Mac では、となりに［Apple マップ］も出す（https://maps.apple.com/?daddr=…）
 *   - 詳細の窓（#mdDetailModal）の入力欄は、書いている途中の住所でもその場でリンクが変わる（空なら出さない）
 *   - 見積から開く詳細（読むだけ・conditions.js mdShowDetailPopup）は window.mapLinkHtml(住所) を使う
 *   - 住所はこの端末から地図のサイトへ送るだけ（アプリのサーバー・AI には送らない）。SQL なし
 *   - リンクの文字は CSS（::after の data-t）で出す。入力欄の label の中に置くため、textContent に混ぜない
 *     （未保存の確認「変更：所在地」などが label の文字から項目名を作るので）
 *   窓口：window.mapDirUrl(住所)／mapAppleUrl(住所)／mapLinkHtml(住所)／mapLinkScan(範囲)
 */
(function () {
  'use strict';
  const clean = a => String(a == null ? '' : a).replace(/\s+/g, ' ').trim();
  const isApple = () => /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent || '') ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  window.mapDirUrl = a => 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(clean(a));
  window.mapAppleUrl = a => 'https://maps.apple.com/?daddr=' + encodeURIComponent(clean(a)) + '&dirflg=d';

  // 読むだけの画面用：住所の後ろに置く小さなリンク（住所が空なら空文字）
  window.mapLinkHtml = function (addr) {
    const a = clean(addr);
    if (!a) return '';
    return '<span class="map-go-wrap">' +
      '<a class="map-go" href="' + esc(window.mapDirUrl(a)) + '" target="_blank" rel="noopener noreferrer" title="地図アプリで、現在地からこの住所までの道案内を開きます（Google マップ）" aria-label="ここへ行く（地図アプリで道案内）" data-t="🧭 ここへ行く"></a>' +
      (isApple() ? '<a class="map-go map-go-apple" href="' + esc(window.mapAppleUrl(a)) + '" target="_blank" rel="noopener noreferrer" title="Apple マップで、現在地からこの住所までの道案内を開きます" aria-label="Apple マップで道案内" data-t="Apple マップ"></a>' : '') +
      '</span>';
  };

  // 入力欄（詳細の窓）：住所の欄のすぐ後ろにリンクを置き、値に合わせて出す／隠す
  const SEL = '#mdDetailModal #md_location, #mdDetailModal .md-site-addr, #mdDetailModal .md-contact-location';
  function sync(inp) {
    const box = inp.__mapGo;
    if (!box) return;
    const a = clean(inp.value);
    box.hidden = !a;
    if (!a) return;
    box.querySelector('.map-go').href = window.mapDirUrl(a);
    const ap = box.querySelector('.map-go-apple');
    if (ap) ap.href = window.mapAppleUrl(a);
  }
  function attach(inp) {
    if (inp.__mapGo && inp.__mapGo.isConnected) { sync(inp); return; }
    const tmp = document.createElement('div');
    tmp.innerHTML = window.mapLinkHtml('x');
    const box = tmp.firstElementChild;
    box.classList.add('map-go-edit');
    if (inp.classList.contains('md-site-addr')) box.classList.add('map-go-site');
    if (inp.classList.contains('md-contact-location')) box.classList.add('map-go-contact');
    inp.insertAdjacentElement('afterend', box);
    inp.__mapGo = box;
    sync(inp);
  }
  window.mapLinkScan = function (root) {
    (root || document).querySelectorAll(SEL).forEach(attach);
  };
  document.addEventListener('input', e => {
    const t = e.target;
    if (t && t.matches && t.matches(SEL)) { if (!t.__mapGo) attach(t); else sync(t); }
  }, true);
  // 詳細の窓を開いた・担当者／拠点の行を足したときに付ける。body の直下（窓が出た）と、窓の中だけを見る（ほかの画面の入力の邪魔をしない）
  let inner = null, raf = 0;
  const scanSoon = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; const m = document.getElementById('mdDetailModal'); if (m) window.mapLinkScan(m); }); };
  const top = new MutationObserver(() => {
    const m = document.getElementById('mdDetailModal');
    if (inner && (!m || inner.__el !== m)) { inner.disconnect(); inner = null; }
    if (m && !inner) { inner = new MutationObserver(scanSoon); inner.__el = m; inner.observe(m, { childList: true, subtree: true }); scanSoon(); }
  });
  const start = () => top.observe(document.body, { childList: true });
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
