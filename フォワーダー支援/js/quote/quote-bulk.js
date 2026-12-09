// 📦 案・航路ごとの見積書を一括で出す（御見積書の画面・2026-12）
// 案（物量パターン）と航路にチェックを入れ、選んだ組み合わせごとに 1 件ずつ見積書を作る。
//   ・案だけ選ぶ → 案ごと（その案で採用している航路）
//   ・航路だけ選ぶ → 航路ごと（いま開いている案で。未採用の航路も選べる）
//   ・両方選ぶ → 案 × 航路のすべての組み合わせ
// 出し方は「1 つの PDF にまとめる（1 件ずつ改ページ）」か「1 件ずつ別の PDF（印刷画面を 1 件ずつ開く）」。
// 案件の採用・保存データは変えない（出力中だけ差し替え＝conditions.js withPatternView／withRouteView）。
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MAX = 30;
  const MODE = { fcl: 'FCL', lcl: 'LCL', roro: 'RO/RO', conv: '在来船', air: 'AIR' };
  const LEG = { out: '往路', ret: '復路' };
  let _items = [];   // 別々に出すときの一覧

  function cases() {
    const d = typeof window.qcmbData === 'function' ? window.qcmbData() : null;
    return d && d.cases && d.cases.length >= 2 ? d.cases : [];
  }
  function routes() {
    const l = typeof window.routeChoicesForDoc === 'function' ? window.routeChoicesForDoc() : [];
    return l.filter(r => !r.ng).length >= 2 ? l : [];
  }
  const rName = r => r.plan || [r.carrier, r.label].filter(Boolean).join(' · ') || '航路';

  function ensure() {
    let m = $('qdBulkModal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'qdBulkModal';
    m.className = 'qdb-overlay';
    m.hidden = true;
    m.innerHTML = '<div class="qdb-box" role="dialog" aria-modal="true" aria-labelledby="qdbTitle">' +
      '<div class="qdb-head"><h3 id="qdbTitle">📦 案・航路ごとに一括で出す</h3><button type="button" class="qdb-x" data-qdb="close" aria-label="閉じる">✕</button></div>' +
      '<div class="qdb-body" id="qdbBody"></div><div class="qdb-foot" id="qdbFoot"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('mousedown', e => { if (e.target === m) close(); });
    m.addEventListener('click', onClick);
    m.addEventListener('change', () => { if (!m.dataset.step) renderFoot(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !m.hidden) { e.stopPropagation(); close(); } }, true);
    return m;
  }

  function render() {
    const m = ensure(); delete m.dataset.step;
    const cs = cases(), rs = routes();
    let h = '<p class="qdb-lead">出したい案・航路にチェックを入れてください。選んだ組み合わせごとに、1 件ずつ見積書を作ります。案件の「採用」は変わりません。</p>';
    if (cs.length) {
      h += '<fieldset class="qdb-sec"><legend>📋 案（パターン）</legend>' + cs.map(c =>
        `<label class="qdb-row"><input type="checkbox" data-qdb-case="${c.idx}"${c.shown ? ' checked' : ''}>` +
        (c.mode ? `<span class="qdb-mode">${esc(MODE[c.mode] || c.mode.toUpperCase())}</span>` : '') +
        `<span class="qdb-name">${esc(c.name)}</span>${c.active ? '<small>編集中</small>' : ''}${c.shown ? '' : '<small>🔒 見積書に出さない案</small>'}</label>`).join('') + '</fieldset>';
    }
    if (rs.length) {
      h += '<fieldset class="qdb-sec"><legend>🚢 航路</legend>' + rs.map(r =>
        `<label class="qdb-row${r.ng ? ' is-ng' : ''}"><input type="checkbox" data-qdb-route="${esc(r.rid)}"${r.ng ? ' disabled' : ''}>` +
        (LEG[r.group] ? `<small class="qdb-leg">${LEG[r.group]}</small>` : '') +
        (r.mode ? `<span class="qdb-mode">${esc(MODE[r.mode])}</span>` : '') +
        `<span class="qdb-name">${esc(rName(r))}</span>` + (r.plan && r.label ? `<small>${esc(r.label)}</small>` : '') +
        `<small class="qdb-st${r.adopted ? ' is-on' : ''}">${r.adopted ? '採用中' : (r.ng ? '🚫 使用不可' : '未採用')}</small></label>`).join('') +
        '<p class="qdb-hint">航路を選ばないときは、案ごとに「その案で採用している航路」で出します。</p></fieldset>';
    }
    if (!cs.length && !rs.length) h += '<p class="qdb-empty">案（パターン）または航路が 2 つ以上あるときに使えます。</p>';
    h += '<fieldset class="qdb-sec"><legend>出し方</legend>' +
      '<label class="qdb-row"><input type="radio" name="qdbHow" value="one" checked><span class="qdb-name">1 つの PDF にまとめる</span><small>1 件ずつ改ページ</small></label>' +
      '<label class="qdb-row"><input type="radio" name="qdbHow" value="each"><span class="qdb-name">1 件ずつ別の PDF</span><small>印刷画面を 1 件ずつ開きます</small></label></fieldset>';
    $('qdbBody').innerHTML = h;
    renderFoot();
  }

  // 選んだ組み合わせ（[{caseIdx, rid, label}]）
  function picked() {
    const m = $('qdBulkModal');
    const cs = [...m.querySelectorAll('[data-qdb-case]:checked')].map(x => +x.dataset.qdbCase);
    const rs = [...m.querySelectorAll('[data-qdb-route]:checked')].map(x => x.dataset.qdbRoute);
    const caseName = i => { const c = cases().find(x => x.idx === i); return c ? c.name : ''; };
    const rObj = rid => (typeof window.routeChoicesForDoc === 'function' ? window.routeChoicesForDoc() : []).find(r => r.rid === rid);
    const out = [];
    if (cs.length && rs.length) cs.forEach(c => rs.forEach(r => out.push({ caseIdx: c, rid: r, caseName: caseName(c), routeName: rName(rObj(r) || {}), routePlan: (rObj(r) || {}).plan || '' })));
    else if (cs.length) cs.forEach(c => out.push({ caseIdx: c, rid: '', caseName: caseName(c), routeName: '' }));
    else rs.forEach(r => out.push({ caseIdx: null, rid: r, caseName: '', routeName: rName(rObj(r) || {}), routePlan: (rObj(r) || {}).plan || '' }));
    return out;
  }
  function renderFoot() {
    const n = picked().length;
    const over = n > MAX;
    $('qdbFoot').innerHTML = `<span class="qdb-count${over ? ' is-over' : ''}">${n ? n + ' 件の見積書を出します' : '何も選んでいません'}${over ? `（${MAX} 件まで）` : ''}</span>` +
      '<span class="qdb-sp"></span><button type="button" class="qdb-btn" data-qdb="close">キャンセル</button>' +
      `<button type="button" class="qdb-btn qdb-pri" data-qdb="go"${!n || over ? ' disabled' : ''}>🖨️ 出力する</button>`;
  }

  // ファイル名：登録したパターン名（案の名前・航路の名前）だけを先頭に付け、続けて「番号_お客様_担当者」
  //（名前の無い航路は船会社や区間で長くしない）
  const safeName = s => String(s || '').replace(/[\/\\:*?"<>|\t\n\r]/g, '_').replace(/_+/g, '_').trim().slice(0, 30);
  function regNames(it) {
    return [...new Set([it.caseName, it.routePlan].map(safeName).filter(Boolean))];
  }
  function build(it) {
    const label = [it.caseName, it.routeName].filter(Boolean).join(' ／ ');
    const r = window.qdBuildOneDoc(it.caseIdx, it.rid, it.caseName || '');
    const base = r.base || r.title || '御見積書';
    const title = regNames(it).concat(base).join('_');
    return { html: r.html, title, label, base };
  }

  function go() {
    const list = picked();
    if (!list.length || list.length > MAX) return;
    const how = ($('qdBulkModal').querySelector('input[name="qdbHow"]:checked') || {}).value;
    if (how === 'each') {
      _items = list.map(it => Object.assign({ done: false }, it, { label: [it.caseName, it.routeName].filter(Boolean).join(' ／ ') }));
      return renderEach();
    }
    const docs = list.map(build);
    const html = docs.map(d => `<div class="qd-bulk-item">${d.html}</div>`).join('');
    const base = docs[0].base || '御見積書';
    close();
    window.qdPrintHtml(html, base + '_一括' + docs.length + '件', { advance: true });
    if (typeof window.quoteShowToast === 'function') window.quoteShowToast('📦 ' + docs.length + ' 件の見積書を 1 つにまとめて出しました', 'success', 3200);
  }

  function renderEach() {
    const m = $('qdBulkModal'); m.dataset.step = 'each';
    const done = _items.filter(x => x.done).length;
    $('qdbBody').innerHTML = '<p class="qdb-lead">1 件ずつ［🖨️ 印刷］を押して、PDF に保存してください（ファイル名は案・航路ごとに分けてあります）。</p>' +
      '<ol class="qdb-each">' + _items.map((it, i) => `<li class="${it.done ? 'is-done' : ''}"><span class="qdb-name">${esc(it.label || '見積書')}</span>` +
        `<button type="button" class="qdb-btn${it.done ? '' : ' qdb-pri'}" data-qdb="print" data-i="${i}">${it.done ? '✓ もう一度印刷' : '🖨️ 印刷'}</button></li>`).join('') + '</ol>';
    $('qdbFoot').innerHTML = `<span class="qdb-count">${done} / ${_items.length} 件 印刷しました</span><span class="qdb-sp"></span>` +
      '<button type="button" class="qdb-btn" data-qdb="back">‹ 選び直す</button><button type="button" class="qdb-btn" data-qdb="close">閉じる</button>';
  }
  function printOne(i) {
    const it = _items[i]; if (!it) return;
    const d = build(it);
    const m = $('qdBulkModal'); m.hidden = true;   // 印刷に重ならないよう一時的に隠す
    const first = !_items.some(x => x.done);
    window.qdPrintHtml(`<div class="qd-bulk-item">${d.html}</div>`, d.title, { advance: first });
    it.done = true;
    setTimeout(() => { m.hidden = false; renderEach(); const nx = m.querySelector('[data-qdb="print"].qdb-pri'); if (nx) try { nx.focus(); } catch (e) {} }, 350);
  }

  function onClick(e) {
    const b = e.target.closest('[data-qdb]'); if (!b) return;
    const a = b.dataset.qdb;
    if (a === 'close') return close();
    if (a === 'go') return go();
    if (a === 'back') return render();
    if (a === 'print') return printOne(+b.dataset.i);
  }
  function open() { const m = ensure(); render(); m.hidden = false; const f = m.querySelector('input:not([disabled])'); if (f) try { f.focus({ preventScroll: true }); } catch (e) {} }
  function close() { const m = $('qdBulkModal'); if (m) m.hidden = true; _items = []; }

  window.qdBulkOpen = open;
  window.qdBulkClose = close;
  window.qdBulkPicked = () => picked();
})();
