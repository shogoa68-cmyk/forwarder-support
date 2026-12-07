// ===== 集荷地・配送先を複数（出発地側／到着地側の「場所」「国」を 2 か所目以降も）=====
// 1 か所目は従来の #z1Place／#z1Country（#z3Place／#z3Country）のまま。
// 2 か所目以降は隠し項目 #z1PlacesMore／#z3PlacesMore（JSON 配列 [{p, c}]）に持ち、
// その下に行（場所・国・🗺・✕）を描く。保存は gatherAllData が input[id] として自動で拾う（SQL 不要）。
// 出力（御見積書・プレビュー・メール・下請け依頼メール）は getConditions().origin／dest に
// 「川崎市, 日本 ／ 横浜市, 日本」とつないで流れる。
// 窓口：window.zpSync()（隠し項目から描き直す）／window.zpPlaces(1|3)（[{p,c}] 1 か所目を含む・空は除く）
(function () {
  'use strict';
  const MAX = 9;   // 2 か所目以降の上限（1 か所目と合わせて 10 か所）
  const LBL = { 1: '集荷地', 3: '配送先' };
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function readMore(z) {
    const h = $('z' + z + 'PlacesMore'); if (!h || !h.value) return [];
    try { const a = JSON.parse(h.value); return Array.isArray(a) ? a.filter(x => x && typeof x === 'object').map(x => ({ p: String(x.p || ''), c: String(x.c || '') })) : []; }
    catch (_) { return []; }
  }
  let _self = false;
  function writeMore(z, arr) {
    const h = $('z' + z + 'PlacesMore'); if (!h) return;
    const v = arr.length ? JSON.stringify(arr) : '';
    if (h.value === v) return;
    h.value = v;
    _self = true;
    try { h.dispatchEvent(new Event('input', { bubbles: true })); h.dispatchEvent(new Event('change', { bubbles: true })); } finally { _self = false; }
  }

  function ensure(z) {
    if ($('z' + z + 'PlacesList')) return true;
    const main = $('z' + z + 'Place'); const row = main && main.closest('.zone-addr-row');
    if (!row) return false;
    const box = document.createElement('div');
    box.className = 'zone-addr-more'; box.id = 'z' + z + 'PlacesBox';
    box.innerHTML = '<input type="hidden" id="z' + z + 'PlacesMore">' +
      '<div class="zone-addr-list" id="z' + z + 'PlacesList"></div>' +
      '<button type="button" class="zone-addr-add" id="z' + z + 'PlacesAdd" title="' + LBL[z] + 'が複数あるとき（複数の工場で集荷する・分納で配送先が複数など）に、2 か所目以降を足します。御見積書には「／」で並べて出ます">＋ ' + LBL[z] + 'を追加</button>';
    // 案ごとの場所の注記（#z1PlaceNote）は行の直後に入るので、そのさらに後ろへ
    row.insertAdjacentElement('afterend', box);
    const list = $('z' + z + 'PlacesList');
    $('z' + z + 'PlacesAdd').addEventListener('click', () => {
      const arr = readMore(z);
      if (arr.length >= MAX) { if (window.quoteShowToast) window.quoteShowToast('ℹ️ ' + LBL[z] + 'は 10 か所までです', 'info', 2000); return; }
      arr.push({ p: '', c: (main.closest('.zone-card') && $('z' + z + 'Country') ? $('z' + z + 'Country').value : '') });
      writeMore(z, arr); render(z);
      const ins = list.querySelectorAll('.zm-p'); const last = ins[ins.length - 1]; if (last) last.focus();
    });
    list.addEventListener('input', e => {
      const r = e.target.closest('.zm-row'); if (!r) return;
      const i = +r.dataset.i; const arr = readMore(z); if (!arr[i]) return;
      if (e.target.classList.contains('zm-p')) arr[i].p = e.target.value;
      else if (e.target.classList.contains('zm-c')) arr[i].c = e.target.value;
      else return;
      writeMore(z, arr);
    });
    list.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const r = b.closest('.zm-row'); const i = +r.dataset.i; const arr = readMore(z);
      if (b.classList.contains('zm-del')) { arr.splice(i, 1); writeMore(z, arr); render(z); return; }
      if (b.classList.contains('zm-map')) {
        const it = arr[i] || {}; const q = [it.p, it.c].map(s => (s || '').trim()).filter(Boolean).join(', ');
        if (!q) { if (window.quoteShowToast) window.quoteShowToast('ℹ️ 場所または国を入力してください', 'info', 1800); return; }
        window.open('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q), '_blank', 'noopener');
      }
    });
    const h = $('z' + z + 'PlacesMore');
    // 外から値が変わったとき（案の切替など）は描き直す
    ['input', 'change'].forEach(t => h.addEventListener(t, () => { if (!_self) render(z); }));
    // 1 か所目の欄の有効／無効（ゾーンの ON／OFF）に合わせる
    try { new MutationObserver(() => syncDisabled(z)).observe(main, { attributes: true, attributeFilter: ['disabled'] }); } catch (_) {}
    return true;
  }

  function syncDisabled(z) {
    const main = $('z' + z + 'Place'); const off = !main || main.disabled;
    const box = $('z' + z + 'PlacesBox'); if (!box) return;
    box.querySelectorAll('input:not([type=hidden]), button').forEach(el => { if (el.disabled !== off) el.disabled = off; });
  }

  function render(z) {
    if (!ensure(z)) return;
    const list = $('z' + z + 'PlacesList'); const arr = readMore(z);
    const sig = JSON.stringify(arr);
    // 入力中の欄は作り直さない（行の数が同じなら値だけ合わせる）
    const rows = list.querySelectorAll('.zm-row');
    if (rows.length === arr.length && list.dataset.n === String(arr.length)) {
      arr.forEach((it, i) => {
        const p = rows[i].querySelector('.zm-p'), c = rows[i].querySelector('.zm-c');
        if (p && p.value !== it.p && document.activeElement !== p) p.value = it.p;
        if (c && c.value !== it.c && document.activeElement !== c) c.value = it.c;
      });
    } else {
      list.dataset.n = String(arr.length);
      list.innerHTML = arr.map((it, i) =>
        '<div class="zone-addr-row zm-row" data-i="' + i + '">' +
        '<span class="zm-no" aria-hidden="true">' + (i + 2) + '</span>' +
        '<input type="text" class="zone-addr-input zm-p" value="' + esc(it.p) + '" placeholder="📍 ' + (i + 2) + ' か所目の' + LBL[z] + '" aria-label="' + (i + 2) + ' か所目の' + LBL[z] + '（場所）">' +
        '<input type="text" class="zone-addr-input zone-addr-country zm-c" value="' + esc(it.c) + '" placeholder="🌏 国" aria-label="' + (i + 2) + ' か所目の' + LBL[z] + '（国）">' +
        '<button type="button" class="zone-maps-btn zm-map" title="この場所を Google Maps で開きます">🗺️</button>' +
        '<button type="button" class="zm-del" title="この' + LBL[z] + 'を外す" aria-label="' + (i + 2) + ' か所目の' + LBL[z] + 'を外す">✕</button>' +
        '</div>').join('');
    }
    list.dataset.sig = sig;
    // 1 か所目の欄にも番号（2 か所目以降があるときだけ）
    const main = $('z' + z + 'Place'); const row = main && main.closest('.zone-addr-row');
    if (row) row.classList.toggle('zm-has-more', arr.length > 0);
    syncDisabled(z);
  }

  function zpSync() { [1, 3].forEach(render); }
  function zpPlaces(z) {
    const g = id => (($(id) || {}).value || '').trim();
    const all = [{ p: g('z' + z + 'Place'), c: g('z' + z + 'Country') }].concat(readMore(z).map(x => ({ p: x.p.trim(), c: x.c.trim() })));
    return all.filter(x => x.p || x.c);
  }
  // 出力用の 1 行（「川崎市, 日本 ／ 横浜市, 日本」）。同じ国が続くときも省略しない（読み違いを防ぐ）
  function zpText(z) { return zpPlaces(z).map(x => [x.p, x.c].filter(Boolean).join(', ')).join(' ／ '); }

  window.zpSync = zpSync;
  window.zpPlaces = zpPlaces;
  window.zpText = zpText;
  window.zpReadMore = readMore;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', zpSync);
  else zpSync();
})();
