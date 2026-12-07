// 🧩 案ごとの「航路 × サブコンの組み合わせ」（2026-12）
// 案（FCL案・LCL案など）を列、航路とサブコン（とサブコンの中のパターン）を行にした表で、
// 案ごとに「どの航路を採用し、どのサブコンを含めるか」を選び、その組み合わせで御見積書を出す。
// 保存先は今までと同じ（案の routeLinks・groupExcludeLinks＝conditions.js qcmbSetRoute／qcmbSetGroup）。
// 出力は今までの仕組み（案を開いて出す／案を並べて比べる＝withPatternView）をそのまま使う。
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const yen = n => '¥' + Math.round(n || 0).toLocaleString('ja-JP');
  const GROUP_NAME = { one: '幹線輸送の航路', out: '往路の航路', ret: '復路の航路', auto: '航路' };
  let _keyH = null;

  function ensure() {
    let m = $('qcmbModal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'qcmbModal';
    m.className = 'qcmb-overlay';
    m.hidden = true;
    m.innerHTML =
      '<div class="qcmb-box" role="dialog" aria-modal="true" aria-labelledby="qcmbTitle">' +
        '<div class="qcmb-head"><h3 id="qcmbTitle">🧩 航路とサブコンの組み合わせ</h3>' +
        '<button type="button" class="qcmb-x" data-qcmb="close" aria-label="閉じる">✕</button></div>' +
        '<p class="qcmb-lead">案（列）ごとに、使う航路を 1 つ選び、含めるサブコンにチェックを入れます。チェックを外したサブコンは、その案の見積書・合計から外れます（明細は消えません）。</p>' +
        '<div class="qcmb-body" id="qcmbBody"></div>' +
        '<div class="qcmb-foot" id="qcmbFoot"></div>' +
      '</div>';
    document.body.appendChild(m);
    m.addEventListener('mousedown', e => { if (e.target === m) close(); });
    m.addEventListener('click', onClick);
    m.addEventListener('change', onChange);
    return m;
  }

  function data() { return typeof window.qcmbData === 'function' ? window.qcmbData() : null; }
  function totals() { try { return typeof window.calcPatternTotals === 'function' ? window.calcPatternTotals() : []; } catch (e) { return []; } }

  function render() {
    const m = ensure(), d = data();
    const body = $('qcmbBody'), foot = $('qcmbFoot');
    if (!d) { body.innerHTML = '<p class="qcmb-empty">見積入力の画面を開いてから使ってください。</p>'; foot.innerHTML = ''; return; }
    const tots = totals();
    const cols = d.cases;
    const head = '<tr><th class="qcmb-rowh"></th>' + cols.map(c =>
      `<th class="qcmb-colh${c.active ? ' is-active' : ''}" data-i="${c.idx}">` +
        (c.mode ? `<span class="qcmb-mode is-${esc(c.mode)}">${esc(c.mode.toUpperCase())}</span>` : '') +
        `<b>${esc(c.name)}</b>` +
        (c.active ? '<small class="qcmb-now">編集中</small>' : '') +
        (c.shown ? '' : '<small class="qcmb-off" title="この案は「見積書に出さない」設定です">🔒 見積書に出さない</small>') +
      '</th>').join('') + '</tr>';

    let rows = '';
    // 航路（往路・復路などの組ごと）
    const groupsOfRoutes = [];
    d.routes.forEach(r => { let g = groupsOfRoutes.find(x => x.g === r.group); if (!g) { g = { g: r.group, list: [] }; groupsOfRoutes.push(g); } g.list.push(r); });
    if (!d.routes.length) {
      rows += `<tr class="qcmb-sec"><th colspan="${cols.length + 1}">🚢 航路</th></tr>` +
        `<tr><td class="qcmb-note" colspan="${cols.length + 1}">② ルートで航路を登録すると、案ごとに選べます。</td></tr>`;
    }
    groupsOfRoutes.forEach(G => {
      rows += `<tr class="qcmb-sec"><th colspan="${cols.length + 1}">🚢 ${esc(GROUP_NAME[G.g] || '航路')}</th></tr>`;
      G.list.forEach(r => {
        rows += `<tr class="qcmb-route${r.ng ? ' is-ng' : ''}"><th class="qcmb-rowh"><span class="qcmb-rname">${esc(r.label)}</span>` +
          (r.sub ? `<small>${esc(r.sub)}</small>` : '') + (r.ng ? '<small class="qcmb-ng">🚫 使用不可</small>' : '') + '</th>' +
          cols.map(c => `<td><label class="qcmb-cell"><input type="radio" name="qcmbR-${c.idx}-${esc(G.g)}" data-qcmb-route="${c.idx}" data-rid="${esc(r.rid)}" data-g="${esc(G.g)}"${c.on[r.rid] ? ' checked' : ''}${r.ng ? ' disabled' : ''} aria-label="${esc(c.name)}：${esc(r.label)}を採用"></label></td>`).join('') + '</tr>';
      });
    });
    // サブコン
    rows += `<tr class="qcmb-sec"><th colspan="${cols.length + 1}">📦 サブコン</th></tr>`;
    if (!d.groups.length) rows += `<tr><td class="qcmb-note" colspan="${cols.length + 1}">④ 費用でサブコンの明細を入れると、案ごとに選べます。</td></tr>`;
    d.groups.forEach(g => {
      rows += `<tr class="qcmb-sv"><th class="qcmb-rowh"><span class="qcmb-rname">${esc(g.label)}</span><small>${g.count} 行</small></th>` +
        cols.map(c => `<td><label class="qcmb-cell"><input type="checkbox" data-qcmb-grp="${c.idx}" data-key="${esc(g.key)}"${c.ex[g.key] ? '' : ' checked'} aria-label="${esc(c.name)}：${esc(g.label)}を含める"></label></td>`).join('') + '</tr>';
      g.pts.forEach(p => {
        rows += `<tr class="qcmb-pt"><th class="qcmb-rowh"><span class="qcmb-rname">└ ${esc(p.label)}</span></th>` +
          cols.map(c => {
            const parentOff = !!c.ex[g.key];
            return `<td><label class="qcmb-cell"><input type="checkbox" data-qcmb-grp="${c.idx}" data-pt="1" data-key="${esc(p.key)}"${c.ex[p.key] ? '' : ' checked'}${parentOff ? ' disabled' : ''} aria-label="${esc(c.name)}：${esc(g.label)} ${esc(p.label)}を含める"></label></td>`;
          }).join('') + '</tr>';
      });
    });
    // 案ごとの合計と出力
    rows += '<tr class="qcmb-sum"><th class="qcmb-rowh">この組み合わせの合計</th>' + cols.map(c => {
      const t = tots[c.idx];
      if (!t) return '<td>—</td>';
      return `<td><div class="qcmb-sell">売 ${yen(t.billJPY)}${t.fxMissing ? '<small title="為替レートが無い通貨があります">※</small>' : ''}</div>` +
        `<div class="qcmb-gp">粗利 ${yen(t.profitJPY)}${t.marginPct != null && isFinite(t.marginPct) ? '（' + (Math.round(t.marginPct * 10) / 10) + '%）' : ''}</div>` +
        `<div class="qcmb-n">${t.rows} 行</div></td>`;
    }).join('') + '</tr>';
    rows += '<tr class="qcmb-out"><th class="qcmb-rowh">見積書</th>' + cols.map(c =>
      `<td><button type="button" class="qcmb-btn" data-qcmb="one" data-i="${c.idx}">📄 この案で出す</button></td>`).join('') + '</tr>';

    body.innerHTML = '<div class="qcmb-scroll"><table class="qcmb-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div>';
    const shownN = cols.filter(c => c.shown).length;
    foot.innerHTML =
      '<button type="button" class="qcmb-btn" data-qcmb="add">＋ 案を追加</button>' +
      '<span class="qcmb-sp"></span>' +
      `<button type="button" class="qcmb-btn qcmb-pri" data-qcmb="all"${shownN < 2 ? ' disabled title="見積書に出す案が 2 つ以上あるときに使えます"' : ''}>📄 全部の案を並べて見積書を出す（${shownN}案）</button>` +
      '<button type="button" class="qcmb-btn" data-qcmb="close">閉じる</button>';
    m.dataset.n = String(cols.length);
  }

  function onChange(e) {
    const t = e.target;
    if (t.matches('[data-qcmb-route]')) {
      window.qcmbSetRoute(+t.dataset.qcmbRoute, t.dataset.rid, t.dataset.g);
    } else if (t.matches('[data-qcmb-grp]')) {
      window.qcmbSetGroup(+t.dataset.qcmbGrp, t.dataset.key, t.dataset.pt === '1', !t.checked);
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

  function onClick(e) {
    const b = e.target.closest('[data-qcmb]');
    if (!b) return;
    const act = b.dataset.qcmb;
    if (act === 'close') return close();
    if (act === 'add') { if (typeof window.qpatAddMenu === 'function') window.qpatAddMenu(b); return; }
    if (act === 'one') {
      const i = +b.dataset.i;
      close();
      if (typeof window.switchPackingPattern === 'function') window.switchPackingPattern(i);
      setMulti('0');   // この案だけの 1 枚で出す（「案を並べて比べる」は御見積書の画面でいつでも戻せる）
      return openDoc();
    }
    if (act === 'all') { close(); setMulti('1'); return openDoc(); }
  }

  function open() {
    const m = ensure();
    render();
    m.hidden = false;
    document.body.classList.add('qcmb-open');
    if (!_keyH) {
      _keyH = e => { if (e.key === 'Escape' && !$('qcmbModal').hidden && !document.getElementById('qpatPop')) { e.stopPropagation(); close(); } };
      document.addEventListener('keydown', _keyH, true);
    }
    const f = m.querySelector('input:not([disabled]), button');
    if (f) try { f.focus({ preventScroll: true }); } catch (x) {}
  }
  function close() {
    const m = $('qcmbModal');
    if (m) m.hidden = true;
    document.body.classList.remove('qcmb-open');
  }
  // 案を足したり名前を変えたりしたら、開いている表も描き直す
  document.addEventListener('click', e => {
    if (!e.target.closest || !e.target.closest('#qpatPop [data-qpat-act]')) return;
    setTimeout(() => { const m = $('qcmbModal'); if (m && !m.hidden) render(); }, 60);
  });

  window.caseComboOpen = open;
  window.caseComboClose = close;
  window.caseComboRender = render;
})();
