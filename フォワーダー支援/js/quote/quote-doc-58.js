// ========== 御見積書を出す画面：形のカード・見積書に出ていないもの・変わった所を光らせる（Design 58・2026-12） ==========
// 回答：docs/design-handoff/requests/58-quote-doc-settings-A（Design → Code）.md
// quote-pdf.js が作る画面（#quoteDocOverlay）に動きを足すだけ。御見積書の中身（用紙）の作りは変えない。
//  ・形（いつもの／シンプル／案を比べる／英語／くわしく＋自分で保存した形）＝右のスイッチをまとめて切り替える
//  ・⭐ このお客様は○○で覚える＝お客様マスターの詳細 details.docForm（SQL 不要）
//  ・🙈 見積書に出ていないもの＝入力画面の値から数え、［出す］［場所 ›］［用紙に薄く出す］
//  ・設定を変えたら、用紙の変わった所を 1.5 秒光らせ、黄色い札で何を変えたかを出す
(function () {
  'use strict';

  const Q = () => window.__qd || {};
  const LS_FORMS = 'quoteDocForms_v1';   // 自分で保存した形（この端末）
  const mqPhone = window.matchMedia('(max-width: 600px)');
  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id);
  const ST_NAME = { pattern: '案ごと', subcon: 'サブコン', all: '両方', none: 'なし' };

  // 形ごとに決めておく中身（Design 58 の表）
  const FORMS = [
    { id: 'std',     name: 'いつもの',   v: { total: 1, st: 'pattern', pn: 1, inco: 0, multi: 0, en: 0 } },
    { id: 'simple',  name: 'シンプル',   v: { total: 1, st: 'none',    pn: 0, inco: 0, multi: 0, en: 0 } },
    { id: 'compare', name: '案を比べる', v: { total: 1, st: 'pattern', pn: 1, inco: 0, multi: 1, en: 0 } },
    { id: 'en',      name: '英語',       v: { total: 1, st: 'pattern', pn: 1, inco: 0, multi: 0, en: 1 } },
    { id: 'detail',  name: 'くわしく',   v: { total: 1, st: 'all',     pn: 1, inco: 1, multi: 0, en: 0 } },
  ];
  const KEYS = ['total', 'st', 'pn', 'inco', 'multi', 'en'];
  const KEY_NAME = { total: '合計・税サマリ', st: '小計', pn: '案の名前', inco: '貿易条件の図解', multi: '案を並べて比べる', en: '英語で出す' };

  function nPat() { return typeof window.getPackingPatternCount === 'function' ? window.getPackingPatternCount() : 1; }
  function hasAlias() {
    const a = typeof window.getSubconAliases === 'function' ? window.getSubconAliases() : {};
    return Object.keys(a).some(k => String(a[k] || '').trim());
  }
  // 「おまかせ」（保存値が空）の案件は、近い見た目のボタンを選んで見せる（出し方そのものは、自分で押すまで今までどおり）
  function stDisp() {
    const m = Q().loadSubtotalMode ? Q().loadSubtotalMode() : 'auto';
    return m === 'auto' ? (hasAlias() ? 'all' : 'pattern') : m;
  }
  function cur() {
    const q = Q();
    return {
      total: q.loadHideTotal && !q.loadHideTotal() ? 1 : 0,
      st: stDisp(),
      pn: q.loadPatternNames && q.loadPatternNames() ? 1 : 0,
      inco: typeof window.incoDiagramEnabled === 'function' && window.incoDiagramEnabled() ? 1 : 0,
      multi: nPat() >= 2 && typeof window.getOutputPatternViews === 'function' && window.getOutputPatternViews() ? 1 : 0,
      en: q.loadLangEn && q.loadLangEn() ? 1 : 0,
    };
  }
  function diffKeys(v, c) {
    c = c || cur();
    return KEYS.filter(k => {
      if (k === 'multi' && nPat() < 2) return false;   // 案が 1 つなら比べられないので数えない
      return (k === 'st' ? v[k] : (v[k] ? 1 : 0)) !== (k === 'st' ? c[k] : (c[k] ? 1 : 0));
    });
  }
  function customForms() {
    try { const a = JSON.parse(localStorage.getItem(LS_FORMS) || '[]'); return Array.isArray(a) ? a.filter(f => f && f.id && f.name && f.v) : []; } catch (e) { return []; }
  }
  function saveCustom(list) { try { localStorage.setItem(LS_FORMS, JSON.stringify(list)); } catch (e) {} }
  function allForms() { return FORMS.concat(customForms()); }
  function formById(id) { return allForms().find(f => f.id === id) || null; }
  function savedFormId() { return (($('qf-doc-form') || {}).value || '').trim(); }
  function setFormId(id) {
    const f = $('qf-doc-form');
    if (!f || f.value === id) return;
    f.value = id;
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    f.dispatchEvent(new Event('input', { bubbles: true }));
  }
  // いま選んでいる形：案件に保存した形。無ければ、いまの設定とぴったり同じ形（表示だけ）
  function selectedForm() {
    const s = formById(savedFormId());
    if (s) return s;
    const c = cur();
    return FORMS.find(f => !diffKeys(f.v, c).length && !(f.v.multi && nPat() < 2)) || null;
  }

  // ---------- お客様ごとの形（お客様マスターの詳細 details.docForm） ----------
  function custRec() {
    const name = (($('qf-customer') || {}).value || '').trim();
    if (!name || typeof window.mdGetCanon !== 'function') return null;
    return window.mdGetCanon('customer', name);
  }
  function custForm() {
    const r = custRec();
    const f = r && r.details && r.details.docForm;
    return f && f.id && f.v ? f : null;
  }

  // ---------- 形を当てはめる ----------
  function applyForm(f, opts) {
    opts = opts || {};
    const q = Q(), v = f.v;
    if (v.multi && nPat() < 2) return;
    q.saveHideTotal(!v.total);
    q.saveSubtotalMode(v.st);
    q.savePatternNames(!!v.pn);
    if (typeof window.setIncoDiagramEnabled === 'function') window.setIncoDiagramEnabled(!!v.inco);
    if (nPat() >= 2) {
      const m = $('qf-multi-out');
      if (m && m.value !== (v.multi ? '1' : '0')) { m.value = v.multi ? '1' : '0'; m.dispatchEvent(new Event('input', { bubbles: true })); }
    }
    q.saveLangEn(!!v.en);
    setFormId(f.id);
    if (opts.quiet) return;
    q.syncControls();
    const ti = $('qdPdfTitle'); if (ti && typeof Q().defaultTitle === 'function') ti.value = Q().defaultTitle();
    changed('形を「' + f.name + '」にしました');
  }

  // ---------- 形のカード ----------
  function miniHtml(v) {
    const b = (c, w) => `<i class="${c}" style="width:${w}%"></i>`;
    let h = b('m-d', 100);
    if (v.multi) return h + '<span class="m-2">' + b('m-p', 100) + b('m-p', 100) + '</span>' + b('m-g', 90) + b('m-g', 70) + (v.total ? b('m-d m-r', 40) : '');
    if (v.pn) h += b('m-p', 34);
    h += b('m-g', 92) + b('m-g', 76);
    if (v.st !== 'none') h += b('m-p m-r', v.st === 'all' ? 48 : 30);
    if (v.st === 'all') h += b('m-p m-r', 30);
    if (v.inco) h += b('m-o', 100);
    if (v.total) h += b('m-d m-r', 40);
    return h + (v.en ? '<span class="m-en">EN</span>' : '');
  }
  function renderForms() {
    const box = $('qdForms');
    if (!box) return;
    const sel = selectedForm();
    const saved = savedFormId();
    const c = cur();
    const np = nPat();
    box.innerHTML = allForms().map(f => {
      const on = sel && sel.id === f.id;
      const off = f.v.multi && np < 2;
      const d = on && saved === f.id ? diffKeys(f.v, c) : [];
      return `<button type="button" class="qd-fcard${on ? ' is-on' : ''}${off ? ' is-off' : ''}${f.id.charAt(0) === 'u' ? ' is-mine' : ''}" role="radio" aria-checked="${on}" data-form="${esc(f.id)}"${off ? ' aria-disabled="true"' : ''} title="${off ? '案（FCL案／LCL案など）が 2 つ以上あるときに使えます' : esc(f.name + '：' + KEYS.map(k => KEY_NAME[k] + '＝' + (k === 'st' ? ST_NAME[f.v.st] : (f.v[k] ? '出す' : '出さない'))).join('・'))}${f.id.charAt(0) === 'u' ? '（右クリック・長押しで名前の変更・削除）' : ''}">` +
        `<span class="qd-fmini" aria-hidden="true">${miniHtml(f.v)}</span>` +
        `<span class="qd-fname">${on ? '✓ ' : ''}${esc(f.name)}</span>` +
        (d.length ? `<span class="qd-fdiff" title="${esc(d.map(k => KEY_NAME[k]).join('・'))}">形から ${d.length} つ変更</span>` : '') +
        `</button>`;
    }).join('') + `<button type="button" class="qd-fcard qd-fadd" data-form-add="1" title="いまのスイッチの組み合わせを、名前を付けて形として保存します（この端末）">＋ 今の形を保存</button>`;
    renderFav(sel);
  }
  function renderFav(sel) {
    const w = $('qdFavWrap'), chk = $('qdFavCust'), nm = $('qdFavName');
    if (!w || !chk) return;
    const r = custRec();
    const cf = custForm();
    if (nm) nm.textContent = sel ? sel.name : '（形を選ぶ）';
    chk.disabled = !r || !sel;
    chk.checked = !!(cf && sel && cf.id === sel.id);
    w.classList.toggle('is-off', chk.disabled);
    w.title = !r ? 'お客様がマスターに登録されていないため覚えられません（マスター管理で登録すると使えます）'
      : !sel ? '形を選ぶと、このお客様の形として覚えられます'
      : 'ON にすると、このお客様の新しい見積書は、最初からこの形で始まります（お客様マスターに保存）';
  }
  async function toggleFav(on) {
    const r = custRec(), sel = selectedForm();
    if (!r || !sel || typeof window.mdSave !== 'function') return;
    const d = Object.assign({}, r.details || {});
    if (on) d.docForm = { id: sel.id, name: sel.name, v: Object.assign({}, sel.v) };
    else delete d.docForm;
    const ok = await window.mdSave('customer', r.value, d);
    if (!ok) { const chk = $('qdFavCust'); if (chk) chk.checked = !on; return; }
    if (typeof window.quoteShowToast === 'function') window.quoteShowToast(on ? '⭐ このお客様の形を「' + sel.name + '」で覚えました' : 'このお客様の形を覚えるのをやめました', 'success', 2600);
    renderFav(selectedForm());
  }

  // 名前を聞く小さな窓（保存・名前の変更・削除）
  function formPop(anchor, o) {
    closePop();
    const p = document.createElement('div');
    p.className = 'qd-fpop'; p.id = 'qdFormPop';
    p.innerHTML = `<div class="qd-fpop-t">${esc(o.title)}</div><input type="text" maxlength="20" value="${esc(o.value || '')}" placeholder="例）○○社向け">` +
      `<div class="qd-fpop-b">${o.del ? '<button type="button" data-p="del" class="is-danger">削除</button>' : ''}<button type="button" data-p="no">やめる</button><button type="button" data-p="ok" class="is-pri">${esc(o.ok || '保存')}</button></div>`;
    const ov = $('quoteDocOverlay');
    (ov || document.body).appendChild(p);
    const r = anchor.getBoundingClientRect();
    p.style.top = Math.min(window.innerHeight - 170, r.bottom + 6) + 'px';
    p.style.left = Math.max(8, Math.min(window.innerWidth - 268, r.left)) + 'px';
    const inp = p.querySelector('input');
    inp.focus(); inp.select();
    const done = act => {
      const v = inp.value.trim();
      if (act === 'ok' && !v) { inp.focus(); return; }
      closePop();
      if (act === 'ok') o.onOk(v); else if (act === 'del' && o.del) o.del();
    };
    p.addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) done(b.dataset.p); });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); done('ok'); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(); } });
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  }
  function outside(e) { const p = $('qdFormPop'); if (p && !p.contains(e.target)) closePop(); }
  function closePop() { const p = $('qdFormPop'); if (p) p.remove(); document.removeEventListener('pointerdown', outside, true); }

  function addForm(anchor) {
    formPop(anchor, { title: '今の形に名前を付けて保存（この端末）', value: '', onOk: name => {
      const list = customForms();
      const f = { id: 'u' + Date.now().toString(36), name, v: cur() };
      list.push(f); saveCustom(list);
      setFormId(f.id);
      renderForms();
      if (typeof window.quoteShowToast === 'function') window.quoteShowToast('形「' + name + '」を保存しました', 'success', 2400);
    } });
  }
  function editForm(anchor, id) {
    const f = customForms().find(x => x.id === id);
    if (!f) return;
    formPop(anchor, { title: '形「' + f.name + '」', value: f.name, ok: '名前を変える',
      onOk: name => { saveCustom(customForms().map(x => x.id === id ? Object.assign({}, x, { name }) : x)); renderForms(); },
      del: async () => {
        const go = typeof window.uiConfirm === 'function'
          ? await window.uiConfirm({ title: '形「' + f.name + '」を削除しますか？', message: 'この端末に保存した形が消えます（見積書の設定は変わりません）。', okText: '削除する', danger: true })
          : true;
        if (!go) return;
        saveCustom(customForms().filter(x => x.id !== id));
        if (savedFormId() === id) setFormId('');
        renderForms();
      } });
  }

  // ---------- 小計の 4 つのボタン ----------
  function syncSeg(ov) {
    ov = ov || $('quoteDocOverlay');
    if (!ov) return;
    const m = Q().loadSubtotalMode ? Q().loadSubtotalMode() : 'auto';
    const d = stDisp();
    ov.querySelectorAll('.qd-seg [data-st]').forEach(b => { const on = b.dataset.st === d; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', on); });
    const a = $('qdStAuto'); if (a) a.hidden = m !== 'auto';
    renderForms();
  }

  // ---------- 🙈 見積書に出ていないもの ----------
  function svLabelOf(key) {
    const h = document.querySelector('#tableBody tr.subcon-group-header[data-sv-key="' + CSS.escape(key) + '"]');
    return (h && h.dataset.svLabel) || key || '（サブコン未設定）';
  }
  function rowName(tr) {
    const id = tr.id.replace('row-', '');
    return (($('nm-' + id) || {}).value || '').trim() || '（品名なし）';
  }
  function rowWhere(tr) {
    const id = tr.id.replace('row-', '');
    const sv = (($('sv-' + id) || {}).value || '').trim();
    const pt = (($('pt-' + id) || {}).value || '').trim();
    return [sv && 'サブコン ' + sv, pt && '案 ' + pt].filter(Boolean).join(' ・ ');
  }
  function items() {
    const out = [];
    const body = $('tableBody');
    if (!body) return out;
    body.querySelectorAll('tr').forEach(tr => {
      if (tr.dataset.virtual) {
        if (tr.classList.contains('is-excluded') && tr.classList.contains('subcon-group-header')) {
          const b = tr.querySelector('.subcon-group-excl');
          out.push({ kind: 'grp', name: (tr.dataset.svLabel || '（サブコン未設定）'), where: 'サブコンの枠ごと「除外」', act: b ? () => b.click() : null, el: tr });
        } else if (tr.classList.contains('is-excluded') && tr.classList.contains('subcon-subgroup-header')) {
          const b = tr.querySelector('.subcon-subgroup-excl');
          out.push({ kind: 'grp', name: tr.dataset.ptKey || '（案なし）', where: 'サブコン ' + svLabelOf(tr.dataset.svKey) + ' の案を「除外」', act: b ? () => b.click() : null, el: tr });
        }
        return;
      }
      if (tr.dataset.excluded === '1') return;   // 除外した枠は見出しで 1 件に数える
      if (tr.dataset.type === 'remark') {
        if (tr.dataset.internal === '1') {
          const t = ((tr.querySelector('.remark-row-input') || {}).value || '').trim() || '（空のリマーク）';
          const b = tr.querySelector('.remark-scope-btn');
          out.push({ kind: 'rem', name: t, where: '表の中のリマーク（🔒 社内メモ）', act: b && typeof window.toggleRemarkInternal === 'function' ? () => window.toggleRemarkInternal(b) : null, el: tr });
        }
        return;
      }
      if (tr.dataset.type) return;
      if (tr.dataset.hideQuote === '1') {
        out.push({ kind: 'row', name: rowName(tr), where: '明細の行（🚫 見積書に出さない）' + (rowWhere(tr) ? ' ・ ' + rowWhere(tr) : ''),
          act: typeof window.toggleRowHideQuoteById === 'function' ? () => window.toggleRowHideQuoteById(tr.id) : null, el: tr });
      }
    });
    // サブコン別・案（パターン）別の注記で「🔒 非表示」のもの
    const rm = typeof window.getSubconRemarks === 'function' ? window.getSubconRemarks() : {};
    Object.keys(rm).forEach(k => {
      if (rm[k].show) return;
      const sep = k.indexOf('||');
      const sv = sep < 0 ? k : k.slice(0, sep), pt = sep < 0 ? '' : k.slice(sep + 2);
      const hdr = pt
        ? document.querySelector('#tableBody tr.subcon-subgroup-header.is-pattern[data-sv-key="' + CSS.escape(sv) + '"][data-pt-key="' + CSS.escape(pt) + '"]')
        : document.querySelector('#tableBody tr.subcon-group-header[data-sv-key="' + CSS.escape(sv) + '"]');
      const t = rm[k].text.trim();
      out.push({ kind: 'note', name: t.length > 40 ? t.slice(0, 40) + '…' : t, where: (pt ? '案「' + pt + '」' : 'サブコン ' + svLabelOf(sv)) + ' の注記（🔒 非表示）',
        act: () => {
          const b = hdr && hdr.querySelector('.subcon-remark-toggle');
          if (b) { b.click(); return; }
          const all = window.getSubconRemarks(); if (all[k]) all[k].show = true;
          if (typeof window.setSubconRemarks === 'function') window.setSubconRemarks(all);
          if (typeof renderSubconGroups === 'function') renderSubconGroups();
          if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
          if (typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty();
        }, el: hdr });
    });
    // 🔒 見積書に出さない案（物量パターン）
    try {
      if (typeof _packingPatterns !== 'undefined' && _packingPatterns.length >= 2) {   // eslint-disable-line no-undef
        _packingPatterns.forEach((pt, i) => {   // eslint-disable-line no-undef
          if (pt.showInQuote !== false) return;
          out.push({ kind: 'pat', name: pt.name || ('パターン' + (i + 1)), where: '案（🔒 見積書に出さない）',
            act: typeof window.togglePackingPatternVisibility === 'function' ? () => window.togglePackingPatternVisibility(i) : null,
            el: document.querySelectorAll('.cd-pattern-tab')[i] || null });
        });
      }
    } catch (e) { /* 案の情報が無いときは数えない */ }
    // 客先表示名が空のサブコン（2 社以上のとき・名前を入れる必要があるので［出す］は無い）
    const al = typeof window.getSubconAliases === 'function' ? window.getSubconAliases() : {};
    const keys = [];
    body.querySelectorAll('tr').forEach(tr => {
      if (tr.dataset.virtual || tr.dataset.type || tr.dataset.excluded === '1' || tr.dataset.hideQuote === '1') return;
      const sv = (($('sv-' + tr.id.replace('row-', '')) || {}).value || '').trim();
      const k = typeof window.subconNormKey === 'function' ? (window.subconNormKey(sv) || '') : sv;
      if (k && !keys.includes(k)) keys.push(k);
    });
    if (keys.length >= 2) keys.forEach(k => {
      if (String(al[k] || '').trim()) return;
      const hdr = document.querySelector('#tableBody tr.subcon-group-header[data-sv-key="' + CSS.escape(k) + '"]');
      out.push({ kind: 'alias', name: svLabelOf(k), where: 'サブコン名（客先表示名が空なので、会社名を出していません）', act: null, el: hdr });
    });
    return out;
  }
  let _items = [];
  function renderHidden() {
    const list = $('qdHidList'), n = $('qdHidN'), box = $('qdHid');
    if (!list || !box) return;
    _items = items();
    const cnt = _items.length;
    box.classList.toggle('is-none', !cnt);
    const t = box.querySelector('.qd-hid-t');
    if (t) t.innerHTML = cnt ? '🙈 見積書に出ていないもの <b id="qdHidN">' + cnt + '</b>' : '✓ 隠しているものはありません';
    const tog = $('qdHidTog');
    if (tog) { tog.disabled = !cnt; if (!cnt) { tog.setAttribute('aria-expanded', 'false'); const b = $('qdHidBody'); if (b) b.hidden = true; } }
    const op = box.querySelector('.qd-hid-open');
    if (op) op.textContent = tog && tog.getAttribute('aria-expanded') === 'true' ? '閉じる ▴' : '開く ▾';
    list.innerHTML = _items.map((it, i) =>
      `<div class="qd-hi"><div class="qd-hi-x">${esc(it.name)}<small>${esc(it.where)}</small></div>` +
      (it.act ? `<button type="button" class="qd-hi-b" data-hact="${i}">出す</button>` : '') +
      `<button type="button" class="qd-hi-l" data-hloc="${i}">場所 ›</button></div>`).join('');
    const gb = $('qdGhostBtn');
    if (gb) { gb.hidden = !_items.some(it => it.kind === 'row' || it.kind === 'rem' || it.kind === 'grp'); gb.setAttribute('aria-pressed', _ghost); gb.textContent = _ghost ? '用紙に薄く出す：ON' : '用紙に薄く出す'; }
    if (n) n.textContent = cnt;
  }
  function showItem(it) {
    if (!it || !it.act) return;
    it.act();
    setTimeout(() => changed('「' + it.name + '」を見積書に出すようにしました'), 30);
  }
  function locate(it) {
    if (!it) return;
    if (typeof window.closeQuoteDoc === 'function') window.closeQuoteDoc();
    if (document.documentElement.classList.contains('editor-v2')) {
      const step = it.kind === 'pat' ? '3' : '4';
      const b = document.querySelector('#e2Steps [data-e2s="' + step + '"]');
      if (b && !b.classList.contains('is-on')) b.click();
    }
    let el = it.el;
    if (el && el.isConnected && el.offsetParent === null && el.closest('#tableBody')) {
      // 畳んだ枠の中なら開く
      let p = el.previousElementSibling;
      while (p) {
        if (p.dataset.virtual && p.classList.contains('is-collapsed')) {
          const t = p.querySelector('.subcon-group-toggle, .subcon-subgroup-toggle, [class*="-toggle"]');
          if (t) t.click();
          if (el.offsetParent !== null) break;
        }
        p = p.previousElementSibling;
      }
    }
    if (it.el && it.el.id && !it.el.isConnected) el = $(it.el.id);
    if (!el || !el.isConnected) return;
    setTimeout(() => {
      el.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
      el.classList.add('qd-loc-flash');
      setTimeout(() => el.classList.remove('qd-loc-flash'), 1800);
    }, 60);
  }

  // ---------- 用紙に薄く出す（画面だけ・PDF には出さない） ----------
  let _ghost = false;
  function clearGhosts() { const pv = $('qdPreview'); if (pv) pv.querySelectorAll('.qd-ghost, .qd-ghost-band').forEach(e => e.remove()); }
  function drawGhosts() {
    clearGhosts();
    const pv = $('qdPreview'), body = $('tableBody');
    if (!_ghost || !pv || !body) return;
    const trs = [...body.querySelectorAll('tr')].filter(tr => !tr.dataset.virtual);
    let lastAnchor = null;
    trs.forEach(tr => {
      const inDoc = pv.querySelector('tr[data-qd-rid="' + CSS.escape(tr.id) + '"]');
      if (inDoc) { lastAnchor = inDoc; return; }
      let label = '', cells = '';
      if (tr.dataset.type === 'remark') {
        if (tr.dataset.internal !== '1') return;
        label = '🔒 社内メモのリマーク';
        cells = `<td colspan="5">※ ${esc(((tr.querySelector('.remark-row-input') || {}).value || '').trim())}</td>`;
      } else if (tr.dataset.type) return;
      else {
        const hid = tr.dataset.hideQuote === '1', ex = tr.dataset.excluded === '1';
        if (!hid && !ex) return;
        label = hid ? '🚫 見積書に出さない行' : '除外した枠の行';
        const id = tr.id.replace('row-', '');
        const q = (($('bq-' + id) || $('pq-' + id) || {}).value || '');
        cells = `<td class="qd-item qd-l3">${esc(rowName(tr))}</td><td class="qd-num">${esc(q)}</td><td class="qd-ctr">${esc((($('un-' + id) || {}).value) || '')}</td><td class="qd-num"></td><td class="qd-num"></td>`;
      }
      const g = document.createElement('tbody');
      g.innerHTML = `<tr class="qd-ghost" data-ghost-rid="${esc(tr.id)}">${cells}</tr><tr class="qd-ghost-band"><td colspan="5">${label} ・ <button type="button" data-ghost-show="${esc(tr.id)}">出す</button></td></tr>`;
      const rows = [...g.children];
      let ref = lastAnchor;
      if (!ref) {
        const first = pv.querySelector('tr[data-qd-rid]');
        if (!first) return;
        rows.forEach(r => first.parentNode.insertBefore(r, first));
        lastAnchor = rows[rows.length - 1];
        return;
      }
      let after = ref;
      rows.forEach(r => { after.parentNode.insertBefore(r, after.nextSibling); after = r; });
      lastAnchor = after;
    });
  }
  function setGhost(on) {
    _ghost = !!on;
    drawGhosts();
    renderHidden();
  }

  // ---------- 変わった所を光らせる ----------
  function blocks(root) {
    const out = [];
    const walk = el => {
      for (const c of el.children) {
        if (c.classList.contains('qd-ghost') || c.classList.contains('qd-ghost-band') || c.classList.contains('qd-chg-tag')) continue;
        if (c.tagName === 'TABLE' || c.tagName === 'TBODY' || c.tagName === 'THEAD' || c.tagName === 'TFOOT') { walk(c); continue; }
        if (c.tagName === 'TR') { out.push(c); continue; }
        if (c.querySelector('table')) walk(c); else out.push(c);
      }
    };
    if (root) walk(root);
    return out;
  }
  const keyOf = el => el.tagName + '|' + String(el.className || '').replace(/\bqd-hl(-out)?\b/g, '').trim() + '|' + (el.textContent || '').replace(/\s+/g, ' ').trim();
  function counts(list) { const m = new Map(); list.forEach(el => { const k = keyOf(el); m.set(k, (m.get(k) || 0) + 1); }); return m; }
  function picks(list, other) {
    const left = new Map(other);
    return list.filter(el => { const k = keyOf(el); const n = left.get(k) || 0; if (n > 0) { left.set(k, n - 1); return false; } return true; });
  }
  let _hlTimer = null, _busy = false, _gen = 0;
  function changed(tag) {
    const pv = $('qdPreview');
    const q = Q();
    if (!pv || typeof window.buildQuoteDocHTML !== 'function') { if (q.refreshQuoteDoc) q.refreshQuoteDoc(); return; }
    const before = blocks(pv);
    const tmp = document.createElement('div');
    const html = window.buildQuoteDocHTML(), gen = ++_gen;
    tmp.innerHTML = html;
    const after = blocks(tmp);
    const gone = picks(before, counts(after));
    const go = () => {
      q.refreshQuoteDoc(gen === _gen ? html : undefined);   // 比べるために作った用紙をそのまま使う（その間にほかの変更があったら作り直す）
      const now = blocks(pv);
      const added = picks(now, counts(before));
      flash(added, tag, gone.length > 0);
      _busy = false;
    };
    if (gone.length && !reduced() && !_busy) {
      _busy = true;
      gone.forEach(el => el.classList.add('qd-hl-out'));
      setTimeout(go, 600);
    } else go();
  }
  function flash(els, tag, removed) {
    const stage = document.querySelector('#quoteDocOverlay .qd-stage');
    const pv = $('qdPreview');
    if (!stage || !pv) return;
    stage.querySelectorAll('.qd-chg-tag').forEach(e => e.remove());
    clearTimeout(_hlTimer);
    els = els.filter(el => !el.classList.contains('qd-ghost') && !el.classList.contains('qd-ghost-band'));
    els.forEach(el => el.classList.add('qd-hl'));
    if (tag) {
      const t = document.createElement('div');
      t.className = 'qd-chg-tag';
      t.setAttribute('role', 'status');
      t.textContent = '↳ ' + tag + (els.length || removed ? '' : '（用紙の見た目は変わりません）');
      stage.appendChild(t);
      const sr = stage.getBoundingClientRect();
      const first = els[0];
      if (first) {
        const r = first.getBoundingClientRect();
        t.style.top = (r.top - sr.top + stage.scrollTop + Math.min(r.height, 28)) + 'px';
        // 札が用紙の外（画面の右端）にはみ出さないよう、幅を測って左右を収める
        const tw = t.offsetWidth, cw = stage.clientWidth;
        const want = r.right - sr.left - 12;
        const x = Math.min(Math.max(want, tw * 0.7 + 8), cw - tw * 0.3 - 8);
        t.style.left = (x + stage.scrollLeft) + 'px';
        t.classList.add('is-anchored');
        if (r.top < sr.top + 20 || r.bottom > sr.bottom - 20) {
          stage.scrollTo({ top: Math.max(0, r.top - sr.top + stage.scrollTop - 120), behavior: reduced() ? 'auto' : 'smooth' });
        }
      } else {
        t.style.top = (stage.scrollTop + 12) + 'px';
        t.style.left = '50%';
        t.classList.add('is-center');
      }
    }
    _hlTimer = setTimeout(() => {
      pv.querySelectorAll('.qd-hl').forEach(e => e.classList.remove('qd-hl'));
      stage.querySelectorAll('.qd-chg-tag').forEach(e => e.classList.add('is-out'));
      setTimeout(() => stage.querySelectorAll('.qd-chg-tag.is-out').forEach(e => e.remove()), 400);
    }, 1500);
  }

  // ---------- スマホ：形のカードを用紙の上に／下の 1 段・⋯ ----------
  function place() {
    const forms = $('qdForms'), ph = $('qdFormsPh'), sec = $('qdFormsSec');
    if (!forms || !ph || !sec) return;
    if (mqPhone.matches) { if (forms.parentNode !== ph) ph.appendChild(forms); }
    else if (forms.parentNode !== sec) sec.insertBefore(forms, sec.querySelector('.qd-fav'));
    if (!mqPhone.matches) { closeMore(); const p = document.querySelector('#quoteDocOverlay .qd-panel'); if (p) p.classList.remove('qd-panel-open'); }
  }
  function openMore() { const m = $('qdMoreMenu'), b = $('qdMoreBtn'); if (m) m.hidden = false; if (b) b.setAttribute('aria-expanded', 'true'); }
  function closeMore() { const m = $('qdMoreMenu'), b = $('qdMoreBtn'); if (m) m.hidden = true; if (b) b.setAttribute('aria-expanded', 'false'); }

  function topSub() {
    const s = $('qdTopSub');
    if (!s) return;
    const v = id => (($(id) || {}).value || '').trim();
    s.textContent = [v('qf-ref'), v('qf-customer')].filter(Boolean).join(' ・ ');
  }

  // ---------- quote-pdf.js から呼ばれる入口 ----------
  window.qd58Wire = function (ov) {
    ov.querySelector('.qd-seg').addEventListener('click', e => {
      const b = e.target.closest('[data-st]'); if (!b) return;
      const sel = $('qdSubtotalMode'); if (!sel) return;
      sel.value = b.dataset.st;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      syncSeg(ov);
    });
    // スイッチ・ボタンを変えたら、形の「○つ変更」とお客様の帯を描き直す
    ov.addEventListener('change', e => { if (e.target.closest('.qd-grp-show')) setTimeout(renderForms, 0); });
    const forms = $('qdForms');
    let lp = null;
    forms.addEventListener('click', e => {
      if (forms.__lpDone) { forms.__lpDone = false; return; }
      const add = e.target.closest('[data-form-add]');
      if (add) { addForm(add); return; }
      const c = e.target.closest('[data-form]'); if (!c || c.getAttribute('aria-disabled') === 'true') return;
      const f = formById(c.dataset.form); if (f) applyForm(f);
    });
    forms.addEventListener('contextmenu', e => {
      const c = e.target.closest('.qd-fcard.is-mine'); if (!c) return;
      e.preventDefault(); editForm(c, c.dataset.form);
    });
    forms.addEventListener('pointerdown', e => {
      const c = e.target.closest('.qd-fcard.is-mine'); if (!c) return;
      clearTimeout(lp);
      lp = setTimeout(() => { forms.__lpDone = true; editForm(c, c.dataset.form); }, 550);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => forms.addEventListener(t, () => clearTimeout(lp)));
    const fav = $('qdFavCust');
    if (fav) fav.addEventListener('change', () => toggleFav(fav.checked));
    const tog = $('qdHidTog');
    if (tog) tog.addEventListener('click', () => {
      const open = tog.getAttribute('aria-expanded') !== 'true';
      tog.setAttribute('aria-expanded', open); const b = $('qdHidBody'); if (b) b.hidden = !open;
      renderHidden();
    });
    $('qdHidList').addEventListener('click', e => {
      const a = e.target.closest('[data-hact]'); if (a) { showItem(_items[+a.dataset.hact]); return; }
      const l = e.target.closest('[data-hloc]'); if (l) locate(_items[+l.dataset.hloc]);
    });
    $('qdGhostBtn').addEventListener('click', () => setGhost(!_ghost));
    $('qdPreview').addEventListener('click', e => {
      const b = e.target.closest('[data-ghost-show]'); if (!b) return;
      const it = _items.find(x => x.el && x.el.id === b.dataset.ghostShow);
      if (it) showItem(it);
      else {   // 除外した枠の行：その枠の見出しの［含む］
        const tr = $(b.dataset.ghostShow);
        const g = tr && _items.find(x => x.kind === 'grp' && x.el && x.el.compareDocumentPosition(tr) & Node.DOCUMENT_POSITION_FOLLOWING);
        if (g) showItem(g);
      }
    });
    // スマホの下の 1 段
    $('qdPrintPh').addEventListener('click', () => $('qdPrint').click());
    $('qdSetBtn').addEventListener('click', () => { const p = ov.querySelector('.qd-panel'); if (p) p.classList.toggle('qd-panel-open'); });
    $('qdMoreBtn').addEventListener('click', e => { e.stopPropagation(); $('qdMoreMenu').hidden ? openMore() : closeMore(); });
    $('qdMoreMenu').addEventListener('click', e => { const b = e.target.closest('[data-qd-more]'); if (!b) return; closeMore(); const o = $(b.dataset.qdMore); if (o) o.click(); });
    document.addEventListener('click', e => { const m = $('qdMoreMenu'); if (m && !m.hidden && !m.contains(e.target) && e.target !== $('qdMoreBtn')) closeMore(); });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !ov.classList.contains('open')) return;
      const m = $('qdMoreMenu'), p = ov.querySelector('.qd-panel.qd-panel-open');
      if ($('qdFormPop')) { e.preventDefault(); e.stopImmediatePropagation(); closePop(); }
      else if (m && !m.hidden) { e.preventDefault(); e.stopImmediatePropagation(); closeMore(); }
      else if (p) { e.preventDefault(); e.stopImmediatePropagation(); p.classList.remove('qd-panel-open'); }
    }, true);
    if (mqPhone.addEventListener) mqPhone.addEventListener('change', place); else mqPhone.addListener(place);
  };

  window.qd58BeforeOpen = function (ov) {
    _ghost = false;
    closePop(); closeMore();
    const p = ov.querySelector('.qd-panel'); if (p) p.classList.remove('qd-panel-open');
    // お客様の形：この案件にまだ何も決めていなければ、その形で始める
    const untouched = ['qf-doc-form', 'qf-subtotal-mode', 'qf-pattern-names', 'qf-doc-total', 'qf-doc-en', 'qf-doc-inco', 'qf-multi-out']
      .every(id => !(($(id) || {}).value || '').trim());
    const cf = custForm();
    if (untouched && cf && !(cf.v.multi && nPat() < 2)) {
      applyForm(cf, { quiet: true });
      if (typeof window.quoteShowToast === 'function') window.quoteShowToast('⭐ このお客様の形「' + cf.name + '」で始めました', 'info', 3000);
    }
    topSub();
    place();
  };
  window.qd58AfterRender = function () {
    drawGhosts();
    renderHidden();
    renderForms();
    topSub();
  };
  window.qd58BeforePrint = function () {
    if (_ghost) { _ghost = false; clearGhosts(); renderHidden(); }
  };
  window.qd58SyncSeg = syncSeg;
  window.qd58Changed = changed;
  // 試験・ほかの画面から
  window.qd58Items = () => items().map(it => ({ kind: it.kind, name: it.name, where: it.where, canShow: !!it.act }));
  window.qd58Forms = () => allForms().map(f => ({ id: f.id, name: f.name }));
  window.qd58Selected = () => { const f = selectedForm(); return f ? f.id : ''; };
})();
