/* 明細のパターンを航路につなぐ（2026-12）
 *
 * パターン見出し（📋 YOKOHAMA → HONG KONG など）を幹線輸送の航路（rid）につなぐ。つないだ航路を採用していないとき、
 * そのパターンの明細は「適用期間外」「貿易条件外」と同じ扱い（画面には薄く残り、見積書・合計・小計から外れる＝
 * row.js rowOutReason の 'route'）。航路の採用を切り替える・案（物量パターン）を切り替えるだけで明細の出し入れが決まる。
 *
 * 保存：隠し項目 #qf-pt-routes（JSON {パターン名: rid}）＝案件データの fields（SQL 不要）。
 * 名前でつなぐので、同じ名前のパターンはサブコンが違ってもまとめて同じ航路につながる。
 * つないだ航路を消したときは、つなぎは残るが外さない（見出しに「つないだ航路がありません」）。
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const MODES = () => window.ROUTE_MODES || { fcl: 'FCL', lcl: 'LCL', roro: 'RO/RO', conv: '在来船', air: 'AIR' };
  let cacheRaw = null, cache = {};

  function read() {
    const el = $('qf-pt-routes');
    const raw = el ? el.value : '';
    if (raw === cacheRaw) return cache;
    cacheRaw = raw;
    try { const j = raw ? JSON.parse(raw) : {}; cache = (j && typeof j === 'object' && !Array.isArray(j)) ? j : {}; } catch (e) { cache = {}; }
    return cache;
  }
  function write(map) {
    const el = $('qf-pt-routes'); if (!el) return;
    const clean = {};
    Object.keys(map).forEach(k => { if (k && map[k]) clean[k] = String(map[k]); });
    el.value = Object.keys(clean).length ? JSON.stringify(clean) : '';
    cacheRaw = null;
    if (typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  const keyOf = name => String(name || '').trim();

  window.ptRouteLinkOf = name => { const k = keyOf(name); return k ? (read()[k] || '') : ''; };
  window.ptRouteHasLinks = () => Object.keys(read()).length > 0;
  window.ptRouteSet = function (name, rid) {
    const k = keyOf(name); if (!k) return;
    const m = Object.assign({}, read());
    if (rid) m[k] = rid; else delete m[k];
    write(m);
    if (typeof updateTotals === 'function') updateTotals();
    syncHeaders();
  };
  // パターン名を変えたら、つなぎを新しい名前へ写す（同じ名前のほかのサブコンのパターンのために、元の名前のつなぎも残す）
  window.ptRouteRename = function (oldName, newName) {
    const o = keyOf(oldName), n = keyOf(newName);
    const m = read();
    if (!o || !n || o === n || !m[o] || m[n]) return;
    write(Object.assign({}, m, { [n]: m[o] }));
  };

  function routeName(r) {
    return r.plan || [r.carrier, r.label].filter(Boolean).join(' · ') || '（名前なし）';
  }
  function stateOf(name) {
    const rid = window.ptRouteLinkOf(name);
    if (!rid) return null;
    const list = typeof window.routeListForLink === 'function' ? window.routeListForLink() : [];
    const r = list.find(x => x.rid === rid);
    if (!r) return { rid, missing: true };
    return { rid, r, adopted: r.adopted };
  }

  /* ---------- パターン見出しの札 ---------- */
  function chipHtml(st) {
    if (st.missing) return '🔗 つないだ航路がありません';
    const m = MODES()[st.r.mode];
    return '🔗 ' + esc(routeName(st.r)) + (m ? '（' + m + '）' : '') + (st.adopted ? '' : ' ・ 未採用');
  }
  function syncHeaders() {
    document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern').forEach(tr => {
      const inner = tr.querySelector('.subcon-subgroup-inner'); if (!inner) return;
      let chip = inner.querySelector('.ptr-chip');
      const st = tr.classList.contains('is-pt-unset') ? null : stateOf(tr.dataset.ptKey || '');
      if (!st) { if (chip) chip.remove(); tr.classList.remove('ptr-off'); return; }
      if (!chip) {
        chip = document.createElement('button'); chip.type = 'button'; chip.className = 'ptr-chip';
        chip.addEventListener('click', e => { e.stopPropagation(); window.ptRouteOpen(tr.dataset.ptKey || '', chip); });
        const leg = inner.querySelector('.subcon-subgroup-leg');
        leg && leg.nextSibling ? inner.insertBefore(chip, leg.nextSibling) : inner.appendChild(chip);
      }
      const cls = 'ptr-chip ' + (st.missing ? 'is-missing' : st.adopted ? 'is-on' : 'is-off');
      if (chip.className !== cls) chip.className = cls;
      const html = chipHtml(st);
      if (chip.innerHTML !== html) chip.innerHTML = html;
      const tip = st.missing ? 'つないだ航路が消されています。押して航路を選び直してください（いまは見積書から外していません）'
        : st.adopted ? 'この航路を採用しているので、このパターンの明細は見積書に出ます（押すとつなぎを変える）'
        : 'この航路を採用していないので、このパターンの明細は見積書・合計から外れています（押すとつなぎを変える）';
      if (chip.title !== tip) chip.title = tip;
      tr.classList.toggle('ptr-off', !st.missing && !st.adopted);
    });
  }
  window.ptRouteSyncHeaders = syncHeaders;

  /* ---------- 航路を選ぶ吹き出し ---------- */
  let pop = null;
  function close() { if (pop) { pop.remove(); pop = null; } }
  window.ptRouteClose = close;
  window.ptRouteOpen = function (name, anchor) {
    close();
    name = keyOf(name); if (!name) return;
    const list = typeof window.routeListForLink === 'function' ? window.routeListForLink() : [];
    const cur = window.ptRouteLinkOf(name);
    const norm = s => String(s || '').replace(/\s+/g, '').toLowerCase();
    pop = document.createElement('div');
    pop.className = 'ptr-pop'; pop.id = 'ptrPop'; pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'パターンを航路につなぐ');
    const rows = list.map(r => {
      const m = MODES()[r.mode];
      const hint = !r.plan && norm(r.label) === norm(name) ? '<span class="ptr-hint">名前が同じ</span>' : '';
      return `<label class="ptr-opt${r.ng ? ' is-ng' : ''}"><input type="radio" name="ptrRid" value="${esc(r.rid)}"${r.rid === cur ? ' checked' : ''}>`
        + `<span class="ptr-body"><span class="ptr-l1">${m ? '<b class="ptr-mode is-' + r.mode + '">' + m + '</b>' : ''}<b class="ptr-nm">${esc(routeName(r))}</b>`
        + (r.adopted ? '<span class="ptr-ad">✓ 採用中</span>' : r.ng ? '<span class="ptr-ngt">使用不可</span>' : '') + hint + '</span>'
        + (r.plan ? `<span class="ptr-l2">${esc([r.carrier, r.label].filter(Boolean).join(' · '))}</span>` : '') + '</span></label>';
    }).join('');
    pop.innerHTML = `<div class="ptr-h"><b>「${esc(name)}」を航路につなぐ</b><button type="button" class="ptr-x" aria-label="閉じる">✕</button></div>`
      + '<p class="ptr-note">つないだ航路を採用していないとき、このパターンの明細は見積書・合計から外れます（画面には薄く残ります）。同じ名前のパターンはまとめてつながります。</p>'
      + (list.length ? '<div class="ptr-list">' + rows + `<label class="ptr-opt is-none"><input type="radio" name="ptrRid" value=""${cur ? '' : ' checked'}><span class="ptr-body"><span class="ptr-l1">つながない（いつも見積書に出す）</span></span></label></div>`
        : '<p class="ptr-empty">まだ航路がありません。② ルートの幹線輸送で航路を登録してください。</p>')
      + '<div class="ptr-f"><button type="button" class="ptr-cancel">キャンセル</button>' + (list.length ? '<button type="button" class="ptr-ok">つなぐ</button>' : '') + '</div>';
    document.body.appendChild(pop);
    const r = (anchor && anchor.getBoundingClientRect) ? anchor.getBoundingClientRect() : { left: 40, right: 40, bottom: 120, top: 120 };
    const w = pop.offsetWidth, h = pop.offsetHeight;
    let left = Math.min(r.left, window.innerWidth - w - 8); if (left < 8) left = 8;
    let top = r.bottom + 6; if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
    pop.addEventListener('click', e => e.stopPropagation());
    pop.querySelector('.ptr-x').addEventListener('click', close);
    pop.querySelector('.ptr-cancel').addEventListener('click', close);
    const ok = pop.querySelector('.ptr-ok');
    if (ok) ok.addEventListener('click', () => {
      const v = (pop.querySelector('input[name="ptrRid"]:checked') || {}).value || '';
      close();
      window.ptRouteSet(name, v);
      if (typeof window.quoteShowToast === 'function') {
        const tr = list.find(x => x.rid === v);
        window.quoteShowToast(v ? '「' + name + '」を「' + routeName(tr) + '」につなぎました' + (tr && !tr.adopted ? '（未採用のため、いまは見積書から外れます）' : '') : '「' + name + '」の航路のつなぎを外しました', 'info', 2800);
      }
    });
    const f = pop.querySelector('input:checked') || pop.querySelector('button'); if (f) f.focus();
  };
  document.addEventListener('click', () => close());
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && pop) { e.stopPropagation(); close(); } }, true);
  window.addEventListener('resize', close);

  // 見出しは描き直されるので、表が変わったら札を付け直す。案件を開いた・新規にしたときも
  let t = null;
  const later = () => { clearTimeout(t); t = setTimeout(syncHeaders, 60); };
  function watch() {
    const tb = $('tableBody');
    if (!tb) { setTimeout(watch, 500); return; }
    new MutationObserver(muts => { if (muts.some(m => [...m.addedNodes].some(n => n.nodeType === 1 && n.classList && n.classList.contains('subcon-subgroup-header')))) later(); })
      .observe(tb, { childList: true });
    later();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  // 案件の読み込みで隠し項目の値が変わる（イベントは出ない）→ 値を見て直す
  let lastRaw = null;
  setInterval(() => { const el = $('qf-pt-routes'); const v = el ? el.value : ''; if (v !== lastRaw) { lastRaw = v; later(); if (window.ptRouteHasLinks() && typeof scheduleUpdateTotals === 'function') scheduleUpdateTotals(); } }, 1000);
})();
