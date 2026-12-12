// 🧩 案ごとの「航路 × サブコンの組み合わせ」（2026-12・2026-12 に作り直し）
// 案（FCL案・LCL案など）を列、航路とサブコン（とサブコンの中のパターン）を行にした表で、
// 案ごとに「どの航路を採用し、どのサブコンを含めるか」を選び、その組み合わせで御見積書を出す。
// ・列の見出し＝案の名前（その場で直せる）・輸送モード・合計・［📄 この案で出す］・複製／見積書に出す・出さない／削除
// ・いちばん右の列＝［＋ 新しい案］（FCL案／LCL案／AIR案／編集中の案をコピー／空の案）＝この画面の中で案を作れる
// 保存先は今までと同じ（案の routeLinks・groupExcludeLinks＝conditions.js qcmbSetRoute／qcmbSetGroup）。
// 出力は今までの仕組み（案を開いて出す／案を並べて比べる＝withPatternView）をそのまま使う。
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const yen = n => '¥' + Math.round(n || 0).toLocaleString('ja-JP');
  const GROUP_NAME = { one: '幹線輸送の航路', out: '往路の航路', ret: '復路の航路', auto: '航路' };
  const MODE_NAME = { fcl: 'FCL', lcl: 'LCL', air: 'AIR', roro: 'RO/RO', conv: '在来船' };
  let _keyH = null, _flash = -1;

  function ensure() {
    let m = $('qcmbModal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'qcmbModal';
    m.className = 'qcmb-overlay';
    m.hidden = true;
    m.innerHTML =
      '<div class="qcmb-box" role="dialog" aria-modal="true" aria-labelledby="qcmbTitle">' +
        '<div class="qcmb-head"><h3 id="qcmbTitle">🧩 案ごとの航路とサブコン</h3>' +
        '<button type="button" class="qcmb-x" data-qcmb="close" aria-label="閉じる">✕</button></div>' +
        '<p class="qcmb-lead">列が案です。案ごとに <b>使う航路を 1 つ（◉）</b>と <b>含めるサブコン（☑）</b>を選びます。外したサブコンは、その案の見積書・合計から外れます（明細は消えません）。案は右端の「＋ 新しい案」で作れます。</p>' +
        '<div class="qcmb-view" id="qcmbView" hidden>👁 閲覧中のため変更できません（右上の［編集を始める］で変更できます）</div>' +
        '<div class="qcmb-body" id="qcmbBody"></div>' +
        '<div class="qcmb-foot" id="qcmbFoot"></div>' +
      '</div>';
    document.body.appendChild(m);
    m.addEventListener('mousedown', e => { if (e.target === m) close(); });
    m.addEventListener('click', onClick);
    m.addEventListener('change', onChange);
    m.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.matches('[data-qcmb-name]') && !e.isComposing) { e.preventDefault(); e.target.blur(); }
      if (e.key === 'Escape' && e.target.matches('[data-qcmb-name]')) { e.target.value = e.target.defaultValue; }
    });
    return m;
  }

  function data() { return typeof window.qcmbData === 'function' ? window.qcmbData() : null; }
  function totals() { try { return typeof window.calcPatternTotals === 'function' ? window.calcPatternTotals() : []; } catch (e) { return []; } }
  function viewOnly() { return typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode(); }

  // 案ごと・組ごとに、採用している航路を 1 つだけにして返す（古いデータで 2 本 ON でも、上の 1 本だけを◉に）
  function pickedRoutes(c, routes) {
    const out = {}, seen = {};
    routes.forEach(r => { if (!r.ng && c.on[r.rid] && !seen[r.group]) { seen[r.group] = 1; out[r.rid] = 1; } });
    return out;
  }

  function colHead(c, t, n, ro) {
    const modeSel = `<select class="qcmb-msel${c.mode ? ' is-' + esc(c.mode) : ''}" data-qcmb-mode="${c.idx}" aria-label="${esc(c.name)}の輸送モード"${ro ? ' disabled' : ''}>` +
      [['', 'モード指定なし'], ['fcl', 'FCL'], ['lcl', 'LCL'], ['air', 'AIR']].map(([v, l]) => `<option value="${v}"${(c.mode || '') === v ? ' selected' : ''}>${l}</option>`).join('') + '</select>';
    const sum = t
      ? `<div class="qcmb-tot"><span class="qcmb-sell">売 ${yen(t.billJPY)}${t.fxMissing ? '<small title="為替レートが無い通貨があります">※</small>' : ''}</span>` +
        `<span class="qcmb-gp${t.profitJPY < 0 ? ' is-neg' : ''}">粗利 ${yen(t.profitJPY)}${t.marginPct != null && isFinite(t.marginPct) ? '（' + (Math.round(t.marginPct * 10) / 10) + '%）' : ''}</span></div>`
      : '<div class="qcmb-tot">—</div>';
    return `<th class="qcmb-colh${c.active ? ' is-active' : ''}${c.shown ? '' : ' is-hidden'}${_flash === c.idx ? ' is-new' : ''}" data-i="${c.idx}" scope="col">` +
      `<div class="qcmb-ch-top">${modeSel}${c.active ? '<span class="qcmb-now">編集中</span>' : `<button type="button" class="qcmb-link" data-qcmb="go" data-i="${c.idx}" title="この案を画面に開く">開く</button>`}</div>` +
      `<input type="text" class="qcmb-name" data-qcmb-name="${c.idx}" value="${esc(c.name)}" maxlength="40" aria-label="案の名前"${ro ? ' disabled' : ''}>` +
      sum +
      `<button type="button" class="qcmb-btn qcmb-out1" data-qcmb="one" data-i="${c.idx}">📄 この案で出す</button>` +
      '<div class="qcmb-ch-acts">' +
        `<button type="button" class="qcmb-ico" data-qcmb="dup" data-i="${c.idx}" title="この案を複製" aria-label="${esc(c.name)}を複製"${ro ? ' disabled' : ''}>⧉</button>` +
        `<button type="button" class="qcmb-ico${c.shown ? '' : ' is-off'}" data-qcmb="vis" data-i="${c.idx}" title="${c.shown ? '並べて出すとき、この案も出す（押すと出さない）' : '並べて出すとき、この案は出さない（押すと出す）'}" aria-label="${esc(c.name)}を見積書に${c.shown ? '出さない' : '出す'}"${ro ? ' disabled' : ''}>${c.shown ? '👁' : '🔒'}</button>` +
        (n > 1 ? `<button type="button" class="qcmb-ico is-danger" data-qcmb="del" data-i="${c.idx}" title="この案を削除" aria-label="${esc(c.name)}を削除"${ro ? ' disabled' : ''}>🗑</button>` : '') +
      '</div>' +
      (c.shown ? '' : '<small class="qcmb-off">並べて出すときは出さない</small>') +
    '</th>';
  }

  function addHead(activeName, ro) {
    const b = (k, ico, t) => `<button type="button" class="qcmb-add-btn" data-qcmb="add" data-k="${k}"${ro ? ' disabled' : ''}>${ico} ${t}</button>`;
    return '<th class="qcmb-addh" scope="col"><div class="qcmb-add-t">＋ 新しい案</div>' +
      b('fcl', '🚢', 'FCL案') + b('lcl', '📦', 'LCL案') + b('air', '✈️', 'AIR案') +
      b('copy', '⧉', '編集中の案をコピー') + b('blank', '＋', '空の案') +
      `<small class="qcmb-add-note">「${esc(activeName)}」をもとに作り、新しい案を画面に開きます</small></th>`;
  }

  function render() {
    const m = ensure(), d = data();
    const body = $('qcmbBody'), foot = $('qcmbFoot');
    if (!d) { body.innerHTML = '<p class="qcmb-empty">見積入力の画面を開いてから使ってください。</p>'; foot.innerHTML = ''; return; }
    const ro = viewOnly();
    $('qcmbView').hidden = !ro;
    const keep = body.querySelector('.qcmb-scroll');
    const sl = keep ? keep.scrollLeft : 0, st = body.scrollTop;
    const tots = totals();
    const cols = d.cases;
    const act = cols.find(c => c.active) || cols[0];
    const picked = cols.map(c => pickedRoutes(c, d.routes));
    const span = cols.length + 2;
    const tdAdd = '<td class="qcmb-addc"></td>';
    const head = '<tr><th class="qcmb-rowh qcmb-corner" scope="col"><span>航路・サブコン</span><small>◉＝採用する航路（案ごとに 1 つ）<br>☑＝含めるサブコン</small></th>' +
      cols.map(c => colHead(c, tots[c.idx], cols.length, ro)).join('') + addHead(act ? act.name : '', ro) + '</tr>';

    let rows = '';
    // 航路（往路・復路などの組ごと）
    const groupsOfRoutes = [];
    d.routes.forEach(r => { let g = groupsOfRoutes.find(x => x.g === r.group); if (!g) { g = { g: r.group, list: [] }; groupsOfRoutes.push(g); } g.list.push(r); });
    if (!d.routes.length) {
      rows += `<tr class="qcmb-sec"><th colspan="${span}"><span class="qcmb-sec-t">🚢 航路</span></th></tr>` +
        `<tr><td class="qcmb-note" colspan="${span}"><span class="qcmb-sec-t">航路がまだありません。<button type="button" class="qcmb-link" data-qcmb="goroute">② ルートで航路を登録する ›</button></span></td></tr>`;
    }
    groupsOfRoutes.forEach(G => {
      rows += `<tr class="qcmb-sec"><th colspan="${span}"><span class="qcmb-sec-t">🚢 ${esc(GROUP_NAME[G.g] || '航路')}<small>（案ごとに 1 つ）</small></span></th></tr>`;
      G.list.forEach(r => {
        rows += `<tr class="qcmb-route${r.ng ? ' is-ng' : ''}"><th class="qcmb-rowh" scope="row">` +
          (r.mode && MODE_NAME[r.mode] ? `<span class="qcmb-rmode is-${esc(r.mode)}">${MODE_NAME[r.mode]}</span>` : '') +
          `<span class="qcmb-rname">${esc(r.label)}</span>` +
          (r.sub ? `<small>${esc(r.sub)}</small>` : '') + (r.ng ? '<small class="qcmb-ng">🚫 使用不可（選べません）</small>' : '') + '</th>' +
          cols.map((c, ci) => `<td class="${c.active ? 'is-active' : ''}"><label class="qcmb-cell"><input type="radio" name="qcmbR-${c.idx}-${esc(G.g)}" data-qcmb-route="${c.idx}" data-rid="${esc(r.rid)}" data-g="${esc(G.g)}"${picked[ci][r.rid] ? ' checked' : ''}${r.ng || ro ? ' disabled' : ''} aria-label="${esc(c.name)}：${esc(r.label)}を採用"></label></td>`).join('') + tdAdd + '</tr>';
      });
    });
    // サブコン
    rows += `<tr class="qcmb-sec"><th colspan="${span}"><span class="qcmb-sec-t">📦 サブコン<small>（含めるものに☑）</small></span></th></tr>`;
    if (!d.groups.length) rows += `<tr><td class="qcmb-note" colspan="${span}"><span class="qcmb-sec-t">④ 費用でサブコンの明細を入れると、案ごとに選べます。</span></td></tr>`;
    d.groups.forEach(g => {
      rows += `<tr class="qcmb-sv"><th class="qcmb-rowh" scope="row"><span class="qcmb-rname">${esc(g.label)}</span><small>${g.count} 行</small></th>` +
        cols.map(c => `<td class="${c.active ? 'is-active' : ''}"><label class="qcmb-cell"><input type="checkbox" data-qcmb-grp="${c.idx}" data-key="${esc(g.key)}"${c.ex[g.key] ? '' : ' checked'}${ro ? ' disabled' : ''} aria-label="${esc(c.name)}：${esc(g.label)}を含める"></label></td>`).join('') + tdAdd + '</tr>';
      g.pts.forEach(p => {
        rows += `<tr class="qcmb-pt"><th class="qcmb-rowh" scope="row"><span class="qcmb-rname">└ ${esc(p.label)}</span></th>` +
          cols.map(c => {
            const parentOff = !!c.ex[g.key];
            return `<td class="${c.active ? 'is-active' : ''}"><label class="qcmb-cell"><input type="checkbox" data-qcmb-grp="${c.idx}" data-pt="1" data-key="${esc(p.key)}"${c.ex[p.key] ? '' : ' checked'}${parentOff || ro ? ' disabled' : ''} aria-label="${esc(c.name)}：${esc(g.label)} ${esc(p.label)}を含める"></label></td>`;
          }).join('') + tdAdd + '</tr>';
      });
    });

    body.innerHTML = '<div class="qcmb-scroll"><table class="qcmb-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div>';
    const sc = body.querySelector('.qcmb-scroll');
    if (_flash >= 0) {
      const th = sc.querySelector(`.qcmb-colh[data-i="${_flash}"]`);
      if (th) { const want = th.offsetLeft - 220; sc.scrollLeft = Math.max(0, want); }
      _flash = -1;
    } else sc.scrollLeft = sl;
    body.scrollTop = st;
    const shownN = cols.filter(c => c.shown).length;
    foot.innerHTML =
      '<span class="qcmb-foot-note">変更はこの案件にすぐ入ります（保存は右上の［保存］）</span>' +
      '<span class="qcmb-sp"></span>' +
      `<button type="button" class="qcmb-btn qcmb-pri" data-qcmb="all"${shownN < 2 ? ' disabled title="見積書に出す案が 2 つ以上あるときに使えます"' : ''}>📄 案を並べて見積書を出す（${shownN}案）</button>` +
      '<button type="button" class="qcmb-btn" data-qcmb="close">閉じる</button>';
    m.dataset.n = String(cols.length);
  }

  function onChange(e) {
    const t = e.target;
    if (viewOnly()) { render(); return; }
    if (t.matches('[data-qcmb-route]')) {
      window.qcmbSetRoute(+t.dataset.qcmbRoute, t.dataset.rid, t.dataset.g);
    } else if (t.matches('[data-qcmb-grp]')) {
      window.qcmbSetGroup(+t.dataset.qcmbGrp, t.dataset.key, t.dataset.pt === '1', !t.checked);
    } else if (t.matches('[data-qcmb-mode]')) {
      window.qcmbSetMode(+t.dataset.qcmbMode, t.value);
    } else if (t.matches('[data-qcmb-name]')) {
      const v = t.value.trim();
      if (!v) { t.value = t.defaultValue; return; }
      if (window.qcmbRename(+t.dataset.qcmbName, v) === false) return;
    } else return;
    render();
  }

  function setMulti(v) {
    const f = $('qf-multi-out');
    if (f && f.value !== v) { f.value = v; if (typeof scheduleAutoSave === 'function') scheduleAutoSave(); if (typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty(); }
  }
  function openDoc() {
    if (typeof window.openQuotePreview === 'function') window.openQuotePreview();
    else if (typeof window.openQuoteDoc === 'function') window.openQuoteDoc();
  }
  function caseCount() { const d = data(); return d ? d.cases.length : 0; }
  function activeIdx() { const d = data(); return d ? d.active : 0; }
  function nameOf(i) { const d = data(); const c = d && d.cases[i]; return c ? c.name : ''; }

  // 案を作る（作った案は画面に開き、表の列も光らせる）
  function addCase(k) {
    const before = caseCount();
    if (k === 'fcl' || k === 'lcl' || k === 'air') window.addModePattern(k);
    else if (k === 'copy') window.duplicatePackingPattern(window.qcmbUniqueName(nameOf(activeIdx()) + 'のコピー'));
    else if (k === 'blank') window.addPackingPattern(window.qcmbUniqueName('案' + (before + 1)));
    else return;
    if (caseCount() > before) {
      _flash = activeIdx();
      if (k === 'copy' || k === 'blank') window.quoteShowToast && window.quoteShowToast(`「${nameOf(_flash)}」を追加しました`, 'success', 2500);
    }
    render();
  }

  async function delCase(i) {
    const nm = nameOf(i);
    const ok = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: `「${nm}」を削除しますか？`, lines: ['この案の荷姿・貨物明細と、案ごとの航路・サブコンの選び方が消えます。', '明細の行は消えません。'], okLabel: '削除する', danger: true })
      : confirm(`「${nm}」を削除しますか？`);
    if (!ok) return;
    window.removePackingPattern(i, { noConfirm: true });
    render();
  }

  function onClick(e) {
    const b = e.target.closest('[data-qcmb]');
    if (!b || b.disabled) return;
    const act = b.dataset.qcmb, i = +b.dataset.i;
    if (act === 'close') return close();
    if (act === 'goroute') {
      close();
      if (typeof window.editorV2Go === 'function' && document.documentElement.classList.contains('editor-v2')) window.editorV2Go(2, true);
      const z = $('zoneBuilder'); if (z) try { z.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (x) {}
      return;
    }
    if (act === 'one') {
      close();
      if (i !== activeIdx() && typeof window.switchPackingPattern === 'function') window.switchPackingPattern(i);
      setMulti('0');   // この案だけの 1 枚で出す（「案を並べて比べる」は御見積書の画面でいつでも戻せる）
      return openDoc();
    }
    if (act === 'all') { close(); setMulti('1'); return openDoc(); }
    if (viewOnly()) { window.quoteShowToast && window.quoteShowToast('👁 閲覧中は変更できません', 'info', 2000); return; }
    if (act === 'add') return addCase(b.dataset.k);
    if (act === 'go') { window.switchPackingPattern(i); return render(); }
    if (act === 'dup') {
      if (i !== activeIdx()) window.switchPackingPattern(i);
      return addCase('copy');
    }
    if (act === 'vis') { const d = data(); const c = d && d.cases[i]; if (c) window.qcmbSetShown(i, !c.shown); return render(); }
    if (act === 'del') return delCase(i);
  }

  function open() {
    const m = ensure();
    render();
    m.hidden = false;
    document.body.classList.add('qcmb-open');
    if (!_keyH) {
      _keyH = e => {
        if (e.key !== 'Escape' || $('qcmbModal').hidden || document.getElementById('qpatPop') || document.querySelector('.confirm-overlay')) return;
        if (e.target && e.target.matches && e.target.matches('[data-qcmb-name]')) return;   // 名前の入力中は、入力の取り消しだけ
        e.stopPropagation(); close();
      };
      document.addEventListener('keydown', _keyH, true);
    }
    const f = m.querySelector('.qcmb-x');
    if (f) try { f.focus({ preventScroll: true }); } catch (x) {}
  }
  function close() {
    const m = $('qcmbModal');
    if (m) m.hidden = true;
    document.body.classList.remove('qcmb-open');
  }
  // 案のタブの「＋」やメニューで案を足したり名前を変えたりしたら、開いている表も描き直す
  document.addEventListener('click', e => {
    if (!e.target.closest || !e.target.closest('#qpatPop [data-qpat-act]')) return;
    setTimeout(() => { const m = $('qcmbModal'); if (m && !m.hidden) render(); }, 60);
  });

  window.caseComboOpen = open;
  window.caseComboClose = close;
  window.caseComboRender = render;
})();
