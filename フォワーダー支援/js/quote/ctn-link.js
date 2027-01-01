// ===== 明細の数量をコンテナ本数に連動させる（2026-12・案件ごとの切替［📄 単価見積｜🔗 本数と連動］）=====
// 切替は案件ごとの隠し項目 #qf-ctn-link（''＝単価見積＝今までどおり／'1'＝本数と連動）。既定は単価見積。
// 「本数と連動」のとき、単位がコンテナを表す明細（20'GP・40'HQ・20'・40'・CNTR・TEU など）は
//   ① 数量を、その種類のコンテナの本数にそろえる
//   ② その種類が 0 本なら、表示条件外と同じ扱いで客先向けの出力・合計・小計から外す（rowOutReason の 'container'）
// コンテナを 1 本も入れていない間は何もしない（まだ決まっていないだけかもしれないため）。LCL・航空など FCL でないときは 0 本として外す。
// 行ごとに連動を外せる（tr.dataset.ctnOff='1'・保存は行の rowObj.ctnOff）。単位マスターの詳細「コンテナの種類」（details.ctnType）で
// 単位ごとの読み方を決められる（例：「40'GP.」→ 40'GP、「VAN」→ 全部の本数、「連動しない」）。
(function () {
  'use strict';
  const MODE_ID = 'qf-ctn-link';
  const $ = id => document.getElementById(id);

  function modeOn() { return ($(MODE_ID)?.value || '') === '1'; }
  window.ctnLinkModeOn = modeOn;

  // ---- コンテナの書き方を読む ----
  const KIND = {
    '': '', GP: 'GP', DV: 'GP', DC: 'GP', DRY: 'GP', ST: 'GP', SD: 'GP', STD: 'GP', G: 'GP',
    HQ: 'HQ', HC: 'HQ', HCQ: 'HQ', HIGHCUBE: 'HQ',
    RF: 'RF', RH: 'RF', RFR: 'RF', RQ: 'RF', REEFER: 'RF',
    OT: 'OT', OP: 'OT', OPENTOP: 'OT',
    FR: 'FR', FL: 'FR', FLAT: 'FR', FLATRACK: 'FR',
  };
  const ALL = new Set(['CNTR', 'CNTRS', 'CTNR', 'CTNRS', 'CNT', 'CONTAINER', 'CONTAINERS', 'VAN', 'VANS', 'UNIT', 'コンテナ', '本']);
  const SIZE_FT = /^(20|40|45)(FT|FEET|FOOT|フィート|F(?![RL])|')/;
  function norm(raw) {
    let v = String(raw == null ? '' : raw);
    try { v = v.normalize('NFKC'); } catch (e) {}
    v = v.replace(/[（(][^）)]*[）)]/g, '');            // 「20'RF（冷凍）」の（冷凍）を外す
    v = v.toUpperCase().replace(/[’‘′`´]/g, "'").replace(/\s+/g, '');
    v = v.replace(SIZE_FT, "$1'");   // 20FT・40F・40フィート → 20'（40FR・20FL のフラットラックの F は残す）
    v = v.replace(/[.,・/\\\-_]+$/g, '').replace(/[.\-_/]/g, '');
    return v;
  }
  // 'X' → { all:true } | { teu:true } | { size:'20', kind:'GP'|''(その大きさ全部) } | null
  function parseSpec(raw) {
    const n = norm(raw);
    if (!n) return null;
    return strictSpec(n) || looseSpec(n);
  }
  // 「per 20'GP」「40'HQあたり」「毎 40HC」「PER CNTR」「40'HQ CNTR」「20' DRY VAN」「40'HQ/本」などの、よくある言い回し（2026-12・意地悪テスト）
  //   前の「PER・EACH・@・毎」と後ろの「あたり・当たり・毎・につき」を外し、サイズの後ろの「CNTR・CONTAINER・コンテナ・VAN・SOC・COC・本」を外して読み直す。
  //   「20'GP/日」「per 20'GP per day」のように、ほかの単位（日・DAY など）が残るものは対象外のまま（本数とそろえてはいけないため）
  function looseSpec(n) {
    let s = n.replace(/^(?:PER|EACH|EVERY|@|毎)+/, '');
    s = s.replace(/(?:あたり|当たり|当り|につき|毎|PER|EACH)$/, '');
    if (!s || s === n && !/(?:CNTRS?|CTNRS?|CONTAINERS?|コンテナ|VANS?|SOC|COC|本)$/.test(s)) return null;
    s = s.replace(SIZE_FT, "$1'");
    const m = s.match(/^((?:20|40|45)(?:'[A-Z]*?|[A-Z]+?))(?:CNTRS?|CTNRS?|CONTAINERS?|コンテナ|VANS?|SOC|COC|本)+$/);
    if (m) s = m[1];
    return strictSpec(s);
  }
  function strictSpec(n) {
    if (n === 'ALL') return { all: true };
    if (ALL.has(n)) return { all: true };
    if (n === 'TEU' || n === 'TEUS') return { teu: true };
    const m = n.match(/^(20|40|45)'?([A-Z]*)$/);
    if (!m) return null;
    if (!(m[2] in KIND)) return null;
    return { size: m[1], kind: KIND[m[2]] };
  }
  // 案件のコンテナ（getContainerEntries の type）を { size, kind, count } に
  function entries() {
    const list = typeof window.getContainerEntries === 'function' ? window.getContainerEntries() : [];
    return list.map(e => { const p = parseSpec(e.type) || {}; return { type: e.type, size: p.size || null, kind: p.kind || '', count: +e.count || 0 }; });
  }
  // 単位 → 連動先。単位マスターの詳細「コンテナの種類」が先、無ければ書き方から読む
  function unitTarget(unit) {
    const u = String(unit || '').trim();
    if (!u) return null;
    try {
      const rec = typeof window.mdGetCanon === 'function' ? window.mdGetCanon('un', u) : null;
      const ct = rec && rec.details && rec.details.ctnType;
      if (ct === 'none') return null;
      if (ct) return parseSpec(ct);
    } catch (e) {}
    let t = parseSpec(u);
    if (!t && typeof window.nameCanon === 'function') { const c = window.nameCanon('un', u); if (c && c !== u) t = parseSpec(c); }
    return t;
  }
  window.ctnUnitTarget = unitTarget;
  function targetLabel(t) {
    if (!t) return '';
    if (t.all) return 'コンテナ全部';
    if (t.teu) return 'TEU（20\'＝1・40\'/45\'＝2）';
    if (!t.kind) return t.size + "' 全部";
    return t.size + "'" + t.kind;
  }
  function countFor(t, list) {
    if (t.all) return list.reduce((a, e) => a + e.count, 0);
    if (t.teu) return list.reduce((a, e) => a + (e.size === '20' ? e.count : e.size ? e.count * 2 : 0), 0);
    return list.reduce((a, e) => a + (e.size === t.size && (!t.kind || e.kind === t.kind) ? e.count : 0), 0);
  }

  // 行の連動のようす。null＝連動しない行。{ target, label, qty }（qty===null＝コンテナ未入力で何もしない）
  function rowLink(tr, opt) {
    if (!tr || !tr.id || !tr.id.startsWith('row-')) return null;
    if (!modeOn()) return null;
    const id = tr.id.slice(4);
    const t = unitTarget($('un-' + id)?.value);
    if (!t) return null;
    const off = tr.dataset.ctnOff === '1';
    if (off && !(opt && opt.ignoreOff)) return null;
    const notFcl = typeof window.quoteIsFcl === 'function' && window.quoteIsFcl() === false;
    const list = entries();
    const total = list.reduce((a, e) => a + e.count, 0);
    let qty;
    if (notFcl) qty = total ? 0 : null;           // FCL でない（LCL・航空）のに本数が残っている＝コンテナの行は外す
    else qty = total ? countFor(t, list) : null;
    return { target: t, label: targetLabel(t), qty, off };
  }
  window.ctnRowLink = rowLink;
  // rowOutReason から呼ぶ：連動中で 0 本なら外す
  window.ctnLinkOut = tr => { const r = rowLink(tr); return !!(r && r.qty === 0); };

  // ---- 行へ反映 ----
  let _timer = null, _busy = false;
  function apply() {
    if (_busy) return;
    _busy = true;
    let changed = false;
    try {
      syncSwitch();
      document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(tr => {
        const id = tr.id.slice(4);
        const r = rowLink(tr);
        const linked = !!r;
        const offable = !!(modeOn() && !r && tr.dataset.ctnOff === '1' && rowLink(tr, { ignoreOff: true }));
        tr.classList.toggle('row-ctn-linked', linked);
        tr.classList.toggle('row-ctn-off', offable);
        const pq = $('pq-' + id);
        if (pq) {
          if (linked) {
            pq.dataset.ctnTitle = '1';
            pq.title = '数量はコンテナ本数（' + r.label + '）に連動しています' + (r.qty === null ? '（コンテナが未入力のため、いまは手で入れた値）' : '') + '。外すときは行の［⋯］→「本数との連動を外す」';
          } else if (pq.dataset.ctnTitle) { delete pq.dataset.ctnTitle; pq.title = '数量'; }
        }
        const wasOut = tr.dataset.ctnOut === '1';
        const isOut = !!(r && r.qty === 0);
        if (isOut) tr.dataset.ctnOut = '1'; else delete tr.dataset.ctnOut;
        if (wasOut !== isOut) changed = true;
        if (linked && r.qty > 0 && pq && String(pq.value) !== String(r.qty)) {
          pq.value = String(r.qty);
          pq.dispatchEvent(new Event('input', { bubbles: true }));
          changed = true;
        }
      });
    } finally { _busy = false; }
    if (changed && typeof window.updateTotals === 'function') window.updateTotals();
    return changed;
  }
  function schedule(ms) { clearTimeout(_timer); _timer = setTimeout(apply, ms == null ? 80 : ms); }
  window.ctnLinkApply = apply;
  window.ctnLinkSchedule = schedule;

  // 行ごとに外す／戻す
  window.ctnLinkToggleRow = function (tr) {
    if (!tr) return;
    if (tr.dataset.ctnOff === '1') delete tr.dataset.ctnOff; else tr.dataset.ctnOff = '1';
    apply();
    if (typeof window.updateTotals === 'function') window.updateTotals();
    if (typeof window.scheduleAutoSave === 'function') window.scheduleAutoSave();
    if (typeof window.quoteShowToast === 'function') window.quoteShowToast(tr.dataset.ctnOff === '1' ? 'この行は本数と連動しません（数量は手で入れます）' : 'この行を本数と連動させました', 'success', 2500);
  };

  // ---- 切替［📄 単価見積｜🔗 本数と連動］ ----
  function ensureSwitch() {
    if ($('ctnLinkBar')) return $('ctnLinkBar');
    const cf = document.querySelector('[data-field-id="container-type"] .multi-entry');
    if (!cf) return null;
    const bar = document.createElement('div');
    bar.id = 'ctnLinkBar';
    bar.className = 'ctn-link-bar';
    bar.innerHTML =
      '<div class="ctn-seg" role="radiogroup" aria-label="明細の数量とコンテナ本数">'
      + '<button type="button" role="radio" data-ctn="" title="明細の数量は手で入れます。0 本の種類の行もそのまま出します（1 本あたりの料金を並べて見せるとき）">📄 単価見積</button>'
      + '<button type="button" role="radio" data-ctn="1" title="単位がコンテナ（20\'GP・40\'HQ・CNTR など）の明細は、数量が本数にそろい、0 本の種類の行は見積書・合計から外れます">🔗 本数と連動</button>'
      + '</div><span class="ctn-link-note" id="ctnLinkNote"></span>';
    bar.addEventListener('click', e => {
      const b = e.target.closest('[data-ctn]');
      if (!b) return;
      window.ctnLinkSetMode(b.dataset.ctn === '1');
    });
    cf.insertBefore(bar, cf.firstChild);
    return bar;
  }
  window.ctnLinkSetMode = function (on) {
    const h = $(MODE_ID);
    if (!h) return;
    const v = on ? '1' : '';
    if (h.value === v) return;
    h.value = v;
    h.dispatchEvent(new Event('input', { bubbles: true }));
    h.dispatchEvent(new Event('change', { bubbles: true }));
    apply();
    if (typeof window.updateTotals === 'function') window.updateTotals();
    if (typeof window.scheduleAutoSave === 'function') window.scheduleAutoSave();
    if (on && typeof window.quoteShowToast === 'function') {
      const n = document.querySelectorAll('#tableBody tr.row-ctn-linked').length;
      window.quoteShowToast(n ? 'コンテナ単位の明細 ' + n + ' 行を本数と連動させました' : '本数と連動にしました（単位がコンテナの明細はまだありません）', 'success', 3000);
    }
  };
  function syncSwitch() {
    const bar = ensureSwitch();
    if (!bar) return;
    const on = modeOn();
    bar.classList.toggle('is-on', on);
    bar.querySelectorAll('[data-ctn]').forEach(b => {
      const sel = (b.dataset.ctn === '1') === on;
      b.classList.toggle('is-on', sel);
      b.setAttribute('aria-checked', sel ? 'true' : 'false');
    });
    const note = $('ctnLinkNote');
    if (note) {
      let t = '';
      if (on) {
        const n = document.querySelectorAll('#tableBody tr.row-ctn-linked').length;
        const out = document.querySelectorAll('#tableBody tr[data-ctn-out="1"]').length;
        const total = entries().reduce((a, e) => a + e.count, 0);
        t = !total ? 'コンテナの本数を入れると、明細の数量がそろいます'
          : 'コンテナ単位の明細 ' + n + ' 行が連動中' + (out ? '（0 本の ' + out + ' 行は見積書から外れています）' : '');
      }
      if (note.textContent !== t) note.textContent = t;
    }
  }

  // ---- きっかけ ----
  // 物量・コンテナ・輸送モードが変わったとき（refreshRowConditions が呼ばれる）
  function hookRefresh() {
    const orig = window.refreshRowConditions;
    if (typeof orig !== 'function' || orig.__ctn) return !!(orig && orig.__ctn);
    const w = function () { const r = orig.apply(this, arguments); schedule(); return r; };
    w.__ctn = true;
    window.refreshRowConditions = w;
    return true;
  }
  // 単位を変えたとき
  document.addEventListener('input', e => { const t = e.target; if (t && t.matches && t.matches('#tableBody [data-field="un"]')) schedule(200); }, true);
  document.addEventListener('change', e => {
    const t = e.target;
    if (!t || !t.matches) return;
    if (t.matches('#tableBody [data-field="un"], #cond-mode, #' + MODE_ID)) schedule(0);
  }, true);
  // 行が増えた・案件を開いた（行の作り直し）とき
  function hookBody() {
    const tb = $('tableBody');
    if (!tb || tb.__ctnObs) return !!tb;
    tb.__ctnObs = true;
    new MutationObserver(() => schedule(120)).observe(tb, { childList: true });
    return true;
  }
  function init() {
    hookRefresh(); hookBody(); ensureSwitch(); syncSwitch();
    // 案件を開いたときに隠し項目の値が入る（イベントなし）ので、しばらくの間は切替の見た目を合わせ直す
    let last = null;
    setInterval(() => { const v = ($(MODE_ID)?.value || ''); if (v !== last) { last = v; hookRefresh(); apply(); } }, 700);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
