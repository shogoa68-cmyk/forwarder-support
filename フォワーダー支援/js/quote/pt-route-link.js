/* 明細のパターンを航路につなぐ（2026-12）
 *
 * パターン見出し（📋 YOKOHAMA → HONG KONG など）を幹線輸送の航路（rid）につなぐ。つないだ航路を採用していないとき、
 * そのパターンの明細は「適用期間外」「貿易条件外」と同じ扱い（画面には薄く残り、見積書・合計・小計から外れる＝
 * row.js rowOutReason の 'route'）。航路の採用を切り替える・案（物量パターン）を切り替えるだけで明細の出し入れが決まる。
 *
 * 保存：隠し項目 #qf-pt-routes（JSON {パターン名: rid か [rid,…]}）＝案件データの fields（SQL 不要）。
 * 1 つのパターンを複数の航路につなげる（2026-12・どれかを採用していれば出す）。1 本だけのときは従来どおり文字列で保存。
 * 名前でつなぐので、同じ名前のパターンはサブコンが違ってもまとめて同じ航路につながる。
 * つないだ航路を消したときは、つなぎは残るが外さない（見出しに「つないだ航路がありません」）。
 *
 * サブコンも航路につなげる（2026-12）：サブコン見出しの［⋯］→「航路につなぐ」。保存は #qf-sv-routes（JSON {サブコンの正規キー: [rid,…]}）。
 * 1 つのサブコンを複数の航路につなげる（どれかを採用していれば出す）。パターンのつなぎがある行はパターンが優先。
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
    Object.keys(map).forEach(k => {
      const a = [...new Set(toArr(map[k]))];
      if (k && a.length) clean[k] = a.length === 1 ? a[0] : a;   // 1 本は文字列（以前の形のまま）
    });
    el.value = Object.keys(clean).length ? JSON.stringify(clean) : '';
    cacheRaw = null;
    if (typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  const keyOf = name => String(name || '').trim();
  function toArr(v) { return (Array.isArray(v) ? v : [v]).map(x => x == null ? '' : String(x)).filter(Boolean); }

  // つないだ航路（配列）。ptRouteLinkOf は互換のため 1 本目を返す
  window.ptRouteLinksOf = name => { const k = keyOf(name); return k ? toArr(read()[k]) : []; };
  window.ptRouteLinkOf = name => window.ptRouteLinksOf(name)[0] || '';
  window.ptRouteHasLinks = () => Object.keys(read()).length > 0;
  // rid は文字列か配列（空・空の配列＝つなぎを外す）
  window.ptRouteSet = function (name, rid) {
    const k = keyOf(name); if (!k) return;
    const m = Object.assign({}, read());
    const a = toArr(rid);
    if (a.length) m[k] = a; else delete m[k];
    write(m);
    if (typeof updateTotals === 'function') updateTotals();
    syncHeaders();
  };
  // パターン名を変えたら、つなぎを新しい名前へ写す（同じ名前のほかのサブコンのパターンのために、元の名前のつなぎも残す）
  window.ptRouteRename = function (oldName, newName) {
    const o = keyOf(oldName), n = keyOf(newName);
    const m = read();
    if (!o || !n || o === n || !toArr(m[o]).length || toArr(m[n]).length) return;
    write(Object.assign({}, m, { [n]: m[o] }));
  };

  /* ---------- サブコンのつなぎ（#qf-sv-routes） ---------- */
  let svRaw = null, svCache = {};
  function svRead() {
    const el = $('qf-sv-routes');
    const raw = el ? el.value : '';
    if (raw === svRaw) return svCache;
    svRaw = raw;
    try {
      const j = raw ? JSON.parse(raw) : {};
      svCache = {};
      if (j && typeof j === 'object' && !Array.isArray(j)) Object.keys(j).forEach(k => {
        const a = (Array.isArray(j[k]) ? j[k] : [j[k]]).map(String).filter(Boolean);
        if (k && a.length) svCache[k] = a;
      });
    } catch (e) { svCache = {}; }
    return svCache;
  }
  function svWrite(map) {
    const el = $('qf-sv-routes'); if (!el) return;
    const clean = {};
    Object.keys(map).forEach(k => { const a = (map[k] || []).filter(Boolean); if (k && a.length) clean[k] = [...new Set(a)]; });
    el.value = Object.keys(clean).length ? JSON.stringify(clean) : '';
    svRaw = null;
    if (typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  const svKeyOf = sv => { const v = String(sv || '').trim(); if (!v) return ''; return typeof window.subconNormKey === 'function' ? (window.subconNormKey(v) || '') : v.toLowerCase(); };
  window.svRouteLinksOf = sv => { const k = svKeyOf(sv); return k ? (svRead()[k] || []).slice() : []; };
  window.svRouteSet = function (sv, rids) {
    const k = svKeyOf(sv); if (!k) return;
    const m = Object.assign({}, svRead());
    if (rids && rids.length) m[k] = rids.slice(); else delete m[k];
    svWrite(m);
    if (typeof updateTotals === 'function') updateTotals();
    syncHeaders();
  };
  // 行のサブコンのつなぎで外すか：つないだ航路（残っているもの）がどれも採用されていなければ true
  window.svRouteOut = function (sv) {
    const rids = window.svRouteLinksOf(sv); if (!rids.length || typeof window.routeAdoptedByRid !== 'function') return false;
    const st = rids.map(r => window.routeAdoptedByRid(r)).filter(v => v !== null);
    return st.length > 0 && st.every(v => v === false);
  };
  // パターンのつなぎで外すか：つないだ航路（残っているもの）がどれも採用されていなければ true。
  // つなぎが無い・つないだ航路が全部消えている → null（サブコンのつなぎに従う）
  window.ptRouteOut = function (name) {
    const rids = window.ptRouteLinksOf(name); if (!rids.length || typeof window.routeAdoptedByRid !== 'function') return null;
    const st = rids.map(r => window.routeAdoptedByRid(r)).filter(v => v !== null && v !== undefined);
    return st.length ? st.every(v => v === false) : null;
  };
  const _ptHas = window.ptRouteHasLinks;
  window.ptRouteHasLinks = () => _ptHas() || Object.keys(svRead()).length > 0;

  function routeName(r) {
    return r.plan || [r.carrier, r.label].filter(Boolean).join(' · ') || '（名前なし）';
  }
  function stateOf(name) {
    const rids = window.ptRouteLinksOf(name);
    if (!rids.length) return null;
    const list = typeof window.routeListForLink === 'function' ? window.routeListForLink() : [];
    const rs = rids.map(id => list.find(x => x.rid === id)).filter(Boolean);
    if (!rs.length) return { missing: true };
    return { rs, adopted: rs.some(r => r.adopted) };
  }

  /* ---------- パターン見出しの札 ---------- */
  function chipHtml(st) {
    if (st.missing) return '🔗 つないだ航路がありません';
    return '🔗 ' + svRoutesText(st) + (st.adopted ? '' : ' ・ 未採用');
  }
  let syncHeaders;
  function syncPtHeaders() {
    document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern').forEach(tr => {
      const inner = tr.querySelector('.subcon-subgroup-inner'); if (!inner) return;
      let chip = inner.querySelector('.ptr-chip');
      const own = tr.classList.contains('is-pt-unset') ? null : stateOf(tr.dataset.ptKey || '');
      // パターン自身のつなぎが無ければ、サブコンのつなぎを引き継いだ状態を出す（「パターンなし」の見出しも同じ）
      let inh = (own && !own.missing) ? null : svStateByKey(tr.dataset.svKey || '');
      if (inh && inh.missing && own) inh = null;   // どちらのつなぎも消えているときは、パターンの「ありません」を出す
      const st = inh || own;
      if (!st) { if (chip) chip.remove(); tr.classList.remove('ptr-off'); return; }
      if (!chip) {
        chip = document.createElement('button'); chip.type = 'button'; chip.className = 'ptr-chip';
        chip.addEventListener('click', e => {
          e.stopPropagation();
          if (tr.classList.contains('is-pt-unset')) { const h = tr.dataset.svKey && [...document.querySelectorAll('#tableBody tr.subcon-group-header')].find(x => x.dataset.svKey === tr.dataset.svKey); if (h) window.svRouteOpen(h.dataset.svLabel || '', chip); return; }
          window.ptRouteOpen(tr.dataset.ptKey || '', chip);
        });
        const leg = inner.querySelector('.subcon-subgroup-leg');
        leg && leg.nextSibling ? inner.insertBefore(chip, leg.nextSibling) : inner.appendChild(chip);
      }
      const cls = 'ptr-chip ' + (st.missing ? 'is-missing' : st.adopted ? 'is-on' : 'is-off') + (inh ? ' is-inherit' : '');
      if (chip.className !== cls) chip.className = cls;
      const html = inh
        ? (inh.missing ? '↳ 🔗 サブコンのつないだ航路がありません' : '↳ 🔗 サブコンの航路：' + svRoutesText(inh) + (inh.adopted ? '' : ' ・ 未採用'))
        : chipHtml(st);
      if (chip.innerHTML !== html) chip.innerHTML = html;
      const tip = inh
        ? (inh.missing ? 'サブコンのつないだ航路が消されています（いまは見積書から外していません）。押すとこのパターンだけ別の航路につなげます'
          : inh.adopted ? 'このパターンは航路につないでいないので、サブコンの航路を引き継いでいます。採用中なので明細は見積書に出ます（押すとこのパターンだけ別の航路につなげます）'
          : 'このパターンは航路につないでいないので、サブコンの航路を引き継いでいます。採用していないので明細は見積書・合計から外れています（押すとこのパターンだけ別の航路につなげます）')
        : st.missing ? 'つないだ航路が消されています。押して航路を選び直してください（いまは見積書から外していません）'
        : st.adopted ? (st.rs.length > 1 ? 'つないだ航路（' + st.rs.map(routeName).join('・') + '）のどれかを採用しているので' : 'この航路を採用しているので') + '、このパターンの明細は見積書に出ます（押すとつなぎを変える）'
        : (st.rs.length > 1 ? 'つないだ航路（' + st.rs.map(routeName).join('・') + '）をどれも採用していないので' : 'この航路を採用していないので') + '、このパターンの明細は見積書・合計から外れています（押すとつなぎを変える）';
      if (chip.title !== tip) chip.title = tip;
      tr.classList.toggle('ptr-off', !st.missing && !st.adopted);
    });
  }
  function svStateOf(sv) {
    const rids = window.svRouteLinksOf(sv); if (!rids.length) return null;
    const list = typeof window.routeListForLink === 'function' ? window.routeListForLink() : [];
    const rs = rids.map(id => list.find(x => x.rid === id)).filter(Boolean);
    if (!rs.length) return { missing: true };
    return { rs, adopted: rs.some(r => r.adopted) };
  }
  // サブコンの正規キー（見出しの data-sv-key）から、つないだ航路の状態を読む（パターンの引き継ぎ用）
  function svStateByKey(key) {
    const rids = key ? (svRead()[key] || []) : []; if (!rids.length) return null;
    const list = typeof window.routeListForLink === 'function' ? window.routeListForLink() : [];
    const rs = rids.map(id => list.find(x => x.rid === id)).filter(Boolean);
    if (!rs.length) return { missing: true };
    return { rs, adopted: rs.some(r => r.adopted) };
  }
  function svRoutesText(st) {
    const show = st.rs.find(r => r.adopted) || st.rs[0];
    const m = MODES()[show.mode];
    return esc(routeName(show)) + (m ? '（' + m + '）' : '') + (st.rs.length > 1 ? ' ほか' + (st.rs.length - 1) : '');
  }
  // パターンにつなぎが無いとき、そのパターンはサブコンのつなぎを引き継ぐ（row.js rowRouteMismatch と同じ判定）
  window.ptRouteInherited = function (ptName, svKey) {
    const own = stateOf(ptName);
    if (own && !own.missing) return null;
    return svStateByKey(svKey || '');
  };
  function syncSvHeaders() {
    document.querySelectorAll('#tableBody tr.subcon-group-header').forEach(tr => {
      const inner = tr.querySelector('.subcon-group-header-inner'); if (!inner) return;
      let chip = inner.querySelector('.ptr-chip');
      const sv = tr.dataset.svLabel || '';
      const st = sv ? svStateOf(sv) : null;
      if (!st) { if (chip) chip.remove(); tr.classList.remove('ptr-off'); return; }
      if (!chip) {
        chip = document.createElement('button'); chip.type = 'button'; chip.className = 'ptr-chip';
        chip.addEventListener('click', e => { e.stopPropagation(); window.svRouteOpen(tr.dataset.svLabel || '', chip); });
        const cnt = inner.querySelector('.subcon-group-count');
        cnt && cnt.nextSibling ? inner.insertBefore(chip, cnt.nextSibling) : inner.appendChild(chip);
      }
      const cls = 'ptr-chip ' + (st.missing ? 'is-missing' : st.adopted ? 'is-on' : 'is-off');
      if (chip.className !== cls) chip.className = cls;
      let html;
      if (st.missing) html = '🔗 つないだ航路がありません';
      else {
        const show = st.rs.find(r => r.adopted) || st.rs[0];
        const m = MODES()[show.mode];
        html = '🔗 ' + esc(routeName(show)) + (m ? '（' + m + '）' : '') + (st.rs.length > 1 ? ' ほか' + (st.rs.length - 1) : '') + (st.adopted ? '' : ' ・ 未採用');
      }
      if (chip.innerHTML !== html) chip.innerHTML = html;
      const tip = st.missing ? 'つないだ航路が消されています。押して航路を選び直してください（いまは見積書から外していません）'
        : st.adopted ? 'つないだ航路を採用しているので、このサブコンの明細は見積書に出ます（押すとつなぎを変える）'
        : 'つないだ航路をどれも採用していないので、このサブコンの明細は見積書・合計から外れています（パターンを航路につないだ明細はパターンのつなぎに従います・押すとつなぎを変える）';
      if (chip.title !== tip) chip.title = tip;
      tr.classList.toggle('ptr-off', !st.missing && !st.adopted);
    });
  }
  syncHeaders = function () { syncPtHeaders(); syncSvHeaders(); };
  window.ptRouteSyncHeaders = () => syncHeaders();

  /* ---------- 航路を選ぶ吹き出し ---------- */
  let pop = null;
  function close() { if (pop) { pop.remove(); pop = null; } }
  window.ptRouteClose = close;
  function place(anchor) {
    const r = (anchor && anchor.getBoundingClientRect) ? anchor.getBoundingClientRect() : { left: 40, right: 40, bottom: 120, top: 120 };
    const w = pop.offsetWidth, h = pop.offsetHeight;
    let left = Math.min(r.left, window.innerWidth - w - 8); if (left < 8) left = 8;
    let top = r.bottom + 6; if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
    pop.addEventListener('click', e => e.stopPropagation());
  }
  window.ptRouteOpen = function (name, anchor) {
    close();
    name = keyOf(name); if (!name) return;
    const list = typeof window.routeListForLink === 'function' ? window.routeListForLink() : [];
    const cur = window.ptRouteLinksOf(name);
    const norm = s => String(s || '').replace(/\s+/g, '').toLowerCase();
    const atr = anchor && anchor.closest ? anchor.closest('tr') : null;
    const inh = atr ? svStateByKey(atr.dataset.svKey || '') : null;   // サブコンのつなぎ（パターンにつなぎが無いと引き継ぐ）
    pop = document.createElement('div');
    pop.className = 'ptr-pop'; pop.id = 'ptrPop'; pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'パターンを航路につなぐ');
    const rows = list.map(r => {
      const m = MODES()[r.mode];
      const hint = !r.plan && norm(r.label) === norm(name) ? '<span class="ptr-hint">名前が同じ</span>' : '';
      return `<label class="ptr-opt${r.ng ? ' is-ng' : ''}"><input type="checkbox" name="ptrRid" value="${esc(r.rid)}"${cur.includes(r.rid) ? ' checked' : ''}>`
        + `<span class="ptr-body"><span class="ptr-l1">${m ? '<b class="ptr-mode is-' + r.mode + '">' + m + '</b>' : ''}<b class="ptr-nm">${esc(routeName(r))}</b>`
        + (r.adopted ? '<span class="ptr-ad">✓ 採用中</span>' : r.ng ? '<span class="ptr-ngt">使用不可</span>' : '') + hint + '</span>'
        + (r.plan ? `<span class="ptr-l2">${esc([r.carrier, r.label].filter(Boolean).join(' · '))}</span>` : '') + '</span></label>';
    }).join('');
    pop.innerHTML = `<div class="ptr-h"><b>「${esc(name)}」を航路につなぐ</b><button type="button" class="ptr-x" aria-label="閉じる">✕</button></div>`
      + '<p class="ptr-note">つないだ航路をどれも採用していないとき、このパターンの明細は見積書・合計から外れます（画面には薄く残ります）。複数選べます（どれかを採用していれば出します）。同じ名前のパターンはまとめてつながります。</p>'
      + (inh && !inh.missing ? `<p class="ptr-note ptr-inh">↳ 何も選ばない間は、サブコンの航路（${svRoutesText(inh)}${inh.adopted ? '・採用中' : '・未採用'}）を引き継ぎます。</p>`
        : '<p class="ptr-note">何も選ばなければ、いつも見積書に出します。</p>')
      + (list.length ? '<div class="ptr-list">' + rows + '</div>'
        : '<p class="ptr-empty">まだ航路がありません。② ルートの幹線輸送で航路を登録してください。</p>')
      + '<div class="ptr-f"><button type="button" class="ptr-cancel">キャンセル</button>' + (list.length ? '<button type="button" class="ptr-ok">つなぐ</button>' : '') + '</div>';
    document.body.appendChild(pop);
    place(anchor);
    pop.querySelector('.ptr-x').addEventListener('click', close);
    pop.querySelector('.ptr-cancel').addEventListener('click', close);
    const ok = pop.querySelector('.ptr-ok');
    if (ok) ok.addEventListener('click', () => {
      const v = [...pop.querySelectorAll('input[name="ptrRid"]:checked')].map(x => x.value).filter(Boolean);
      close();
      window.ptRouteSet(name, v);
      if (typeof window.quoteShowToast === 'function') {
        const rs = v.map(id => list.find(x => x.rid === id)).filter(Boolean);
        const anyAd = rs.some(r => r.adopted);
        window.quoteShowToast(v.length ? '「' + name + '」を ' + rs.map(r => '「' + routeName(r) + '」').join('・') + ' につなぎました' + (anyAd ? '' : '（' + (rs.length > 1 ? 'どれも' : '') + '未採用のため、いまは見積書から外れます）') : '「' + name + '」の航路のつなぎを外しました', 'info', 3000);
      }
    });
    const f = pop.querySelector('input:checked') || pop.querySelector('input') || pop.querySelector('button'); if (f) f.focus();
  };
  // サブコンを航路につなぐ（複数選べる。どれかを採用していればこのサブコンの明細を出す）
  window.svRouteOpen = function (sv, anchor) {
    close();
    sv = String(sv || '').trim(); if (!sv) return;
    const list = typeof window.routeListForLink === 'function' ? window.routeListForLink() : [];
    const cur = window.svRouteLinksOf(sv);
    const canon = v => { const t = String(v || '').trim(); const c = typeof window.nameCanon === 'function' ? (window.nameCanon('sv', t) || t) : t; return svKeyOf(c); };
    const me = canon(sv);
    pop = document.createElement('div');
    pop.className = 'ptr-pop'; pop.id = 'ptrPop'; pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'サブコンを航路につなぐ');
    const rows = list.map(r => {
      const m = MODES()[r.mode];
      const hint = r.carrier && canon(r.carrier) === me ? '<span class="ptr-hint">キャリアが同じ</span>' : '';
      return `<label class="ptr-opt${r.ng ? ' is-ng' : ''}"><input type="checkbox" name="ptrRid" value="${esc(r.rid)}"${cur.includes(r.rid) ? ' checked' : ''}>`
        + `<span class="ptr-body"><span class="ptr-l1">${m ? '<b class="ptr-mode is-' + r.mode + '">' + m + '</b>' : ''}<b class="ptr-nm">${esc(routeName(r))}</b>`
        + (r.adopted ? '<span class="ptr-ad">✓ 採用中</span>' : r.ng ? '<span class="ptr-ngt">使用不可</span>' : '') + hint + '</span>'
        + (r.plan ? `<span class="ptr-l2">${esc([r.carrier, r.label].filter(Boolean).join(' · '))}</span>` : '') + '</span></label>';
    }).join('');
    pop.innerHTML = `<div class="ptr-h"><b>「${esc(sv)}」を航路につなぐ</b><button type="button" class="ptr-x" aria-label="閉じる">✕</button></div>`
      + '<p class="ptr-note">つないだ航路をどれも採用していないとき、このサブコンの明細は見積書・合計から外れます（画面には薄く残ります）。複数選べます。パターンを航路につないだ明細は、パターンのつなぎが優先です。何も選ばなければ、いつも見積書に出します。</p>'
      + (list.length ? '<div class="ptr-list">' + rows + '</div>'
        : '<p class="ptr-empty">まだ航路がありません。② ルートの幹線輸送で航路を登録してください。</p>')
      + '<div class="ptr-f"><button type="button" class="ptr-cancel">キャンセル</button>' + (list.length ? '<button type="button" class="ptr-ok">つなぐ</button>' : '') + '</div>';
    document.body.appendChild(pop);
    place(anchor);
    pop.querySelector('.ptr-x').addEventListener('click', close);
    pop.querySelector('.ptr-cancel').addEventListener('click', close);
    const ok = pop.querySelector('.ptr-ok');
    if (ok) ok.addEventListener('click', () => {
      const v = [...pop.querySelectorAll('input[name="ptrRid"]:checked')].map(x => x.value).filter(Boolean);
      close();
      window.svRouteSet(sv, v);
      if (typeof window.quoteShowToast === 'function') {
        const names = v.map(id => list.find(x => x.rid === id)).filter(Boolean);
        const anyAd = names.some(r => r.adopted);
        window.quoteShowToast(v.length ? '「' + sv + '」を ' + names.map(r => '「' + routeName(r) + '」').join('・') + ' につなぎました' + (anyAd ? '' : '（どれも未採用のため、いまは見積書から外れます）') : '「' + sv + '」の航路のつなぎを外しました', 'info', 3000);
      }
    });
    const f = pop.querySelector('input') || pop.querySelector('button'); if (f) f.focus();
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
    new MutationObserver(muts => { if (muts.some(m => [...m.addedNodes].some(n => n.nodeType === 1 && n.classList && (n.classList.contains('subcon-subgroup-header') || n.classList.contains('subcon-group-header'))))) later(); })
      .observe(tb, { childList: true });
    later();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  // 案件の読み込みで隠し項目の値が変わる（イベントは出ない）→ 値を見て直す
  let lastRaw = null;
  setInterval(() => { const el = $('qf-pt-routes'), el2 = $('qf-sv-routes'); const v = (el ? el.value : '') + '|' + (el2 ? el2.value : ''); if (v !== lastRaw) { lastRaw = v; later(); if (window.ptRouteHasLinks() && typeof scheduleUpdateTotals === 'function') scheduleUpdateTotals(); } }, 1000);
})();
