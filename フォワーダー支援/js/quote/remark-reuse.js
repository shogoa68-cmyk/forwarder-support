/* 📋 全体リマークを過去の案件から流用する（2026-12）
   全体リマークの道具の行（#rsTools）に［📋 過去の案件から流用］。
   チームの案件（ダッシュボードで読み込んだ一覧＝cloudGetAllRows・追加の通信は一覧が空のときの 1 回だけ）から、
   全体リマークが入っている案件を探し、選んだ案件のリマークを 1 行ずつ選んで、いまの見積のリマーク欄に足す
   （または全文で置き換える）。読むだけ・保存データの形は変えない（入れた文はふつうのリマークの文）。
   並び：同じお客様 → 同じ揚げ地・輸送モード → 更新が新しい順。いま開いている案件は出さない。 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nfkc = s => String(s || '').normalize('NFKC');
  const hira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const norm = s => hira(nfkc(s).toLowerCase()).replace(/\s+/g, '');
  const lineKey = s => nfkc(s).replace(/^[\s・\-\*※●○◆■□▶►•＊]+/, '').replace(/\s+/g, '').toLowerCase();
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms); };
  const viewMode = () => typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode();
  const LIMIT = 60;

  const st = { q: '', same: true, sel: null, on: new Set(), list: [], loading: false, phView: 'list' };

  function custKey(n) {
    const s = String(n || '').trim(); if (!s) return '';
    let c = s; try { if (typeof window.nameCanon === 'function') c = window.nameCanon('customer', s) || s; } catch (e) {}
    return norm(c).replace(/株式会社|有限会社|合同会社|\(株\)|㈱/g, '');
  }
  function curFields() {
    const v = id => { const el = $(id); return el ? String(el.value || '').trim() : ''; };
    return { cust: v('qf-customer'), pod: v('z2Pod'), mode: v('cond-mode') };
  }
  function titleOf(r, f) {
    const t = (f['qf-case-name'] || '').trim() || String(f['qf-memo'] || '').trim().split('\n')[0].trim();
    return t || (r.name && r.name !== f['qf-ref'] ? r.name : '');
  }
  function remarkLines(text) {
    return String(text || '').split(/\r?\n/).map(l => l.replace(/\s+$/, '')).filter(l => l.trim());
  }
  function currentKeys() {
    const ta = $('remarkTextarea');
    return new Set(remarkLines(ta ? ta.value : '').map(lineKey));
  }

  async function loadRows() {
    let rows = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
    if (!rows.length && typeof window.cloudListPresets === 'function') {
      st.loading = true; render();
      try { await window.cloudListPresets(true); } catch (e) {}
      st.loading = false;
      rows = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
    }
    const curId = typeof window.cloudLoadedId === 'function' ? String(window.cloudLoadedId() || '') : '';
    const cur = curFields(); const ck = custKey(cur.cust); const pod = norm(cur.pod);
    st.all = rows.map(r => {
      const f = (r && r.data && r.data.fields) || {};
      const lines = remarkLines(f.remarkTextarea);
      if (!lines.length || (curId && String(r.id) === curId)) return null;
      const cust = (f['qf-customer'] || r.customer || '').trim();
      const rPod = (f.z2Pod || r.pod || '').trim();
      const sameCust = !!ck && custKey(cust) === ck;
      const score = (sameCust ? 4 : 0) + (pod && rPod && norm(rPod).includes(pod) ? 2 : 0) + (cur.mode && f['cond-mode'] === cur.mode ? 1 : 0);
      return {
        id: String(r.id), r, lines, cust, sameCust, score,
        ref: (f['qf-ref'] || r.ref || '').trim(), title: titleOf(r, f),
        route: [(f.z2Pol || r.pol || '').trim(), rPod].filter(Boolean).join(' → '),
        mode: (f['cond-mode'] || '').trim(), status: (f['qf-status'] || r.status || '').trim(),
        upd: String(r.updated_at || ''),
        hay: norm([cust, f['qf-ref'], titleOf(r, f), f.z2Pol, rPod, f['cond-mode'], f.remarkTextarea].join(' '))
      };
    }).filter(Boolean);
    st.hasCust = !!ck;
    filter();
  }
  function filter() {
    const words = norm(st.q) ? nfkc(st.q).split(/\s+/).map(norm).filter(Boolean) : [];
    let list = (st.all || []).filter(x => (!st.same || !st.hasCust || x.sameCust) && words.every(w => x.hay.includes(w)));
    list.sort((a, b) => b.score - a.score || b.upd.localeCompare(a.upd));
    st.total = list.length;
    st.list = list.slice(0, LIMIT);
    if (st.sel && !st.list.some(x => x.id === st.sel.id)) st.sel = null;
    if (!st.sel && st.list.length && window.innerWidth > 600) pick(st.list[0].id, true);
  }
  function pick(id, quiet) {
    const x = (st.all || []).find(y => y.id === id); if (!x) return;
    st.sel = x; st.on = new Set();
    const have = currentKeys();
    x.lines.forEach((l, i) => { if (!have.has(lineKey(l))) st.on.add(i); });
    if (!quiet) st.phView = 'detail';
  }

  function ensureModal() {
    if ($('rruModal')) return;
    const m = document.createElement('div');
    m.id = 'rruModal'; m.className = 'ra-overlay rru-overlay'; m.hidden = true;
    m.innerHTML = '<div class="ra-box rru-box" role="dialog" aria-modal="true" aria-labelledby="rruTitle">' +
      '<div class="ra-head"><b id="rruTitle">📋 全体リマークを過去の案件から流用</b><button type="button" class="ra-x" data-rru="close" aria-label="閉じる">✕</button></div>' +
      '<div class="rru-tools"><input type="search" id="rruQ" class="rru-q" placeholder="お客様・案件名・番号・港・リマークの言葉で探す" autocomplete="off">' +
      '<label class="rru-same" id="rruSameWrap"><input type="checkbox" id="rruSame"> 同じお客様だけ</label></div>' +
      '<div class="ra-body rru-body" id="rruBody"></div><div class="ra-foot" id="rruFoot"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', onClick);
    m.addEventListener('change', e => {
      if (e.target.id === 'rruSame') { st.same = e.target.checked; filter(); render(); return; }
      const ck = e.target.closest('[data-rru-line]');
      if (ck) { const i = +ck.dataset.rruLine; if (ck.checked) st.on.add(i); else st.on.delete(i); renderFoot(); ck.closest('li').classList.toggle('is-on', ck.checked); }
    });
    let tm = 0;
    $('rruQ').addEventListener('input', e => { clearTimeout(tm); tm = setTimeout(() => { st.q = e.target.value; filter(); render(); }, 150); });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !$('rruModal') || $('rruModal').hidden) return;
      if (document.querySelector('.confirm-overlay')) return;   // 置き換えの確認が開いているときはそちらへ
      e.stopPropagation(); close();
    }, true);
  }
  function onClick(e) {
    const m = $('rruModal');
    if (e.target === m) { close(); return; }
    const b = e.target.closest('[data-rru]'); if (!b) return;
    const a = b.dataset.rru;
    if (a === 'close') close();
    else if (a === 'pick') { pick(b.dataset.id); render(); }
    else if (a === 'back') { st.phView = 'list'; render(); }
    else if (a === 'all' && st.sel) { st.sel.lines.forEach((_, i) => st.on.add(i)); render(); }
    else if (a === 'none') { st.on.clear(); render(); }
    else if (a === 'add') apply(false);
    else if (a === 'replace') apply(true);
  }

  function render() {
    const body = $('rruBody'); if (!body) return;
    const box = $('rruModal').querySelector('.rru-box');
    box.classList.toggle('is-detail', st.phView === 'detail');
    const sw = $('rruSameWrap'); if (sw) sw.hidden = !st.hasCust;
    const same = $('rruSame'); if (same) same.checked = st.same;
    if (st.loading) { body.innerHTML = '<p class="rru-muted">案件の一覧を読み込んでいます…</p>'; renderFoot(); return; }
    const listHtml = !st.list.length
      ? '<div class="rru-empty">' + ((st.all || []).length
          ? '条件に合う案件がありません。' + (st.same && st.hasCust ? '<br>「同じお客様だけ」を外すと、ほかのお客様の案件も探せます。' : '')
          : (typeof window.cloudGetAllRows === 'function' && window.cloudGetAllRows().length ? 'リマークが入っている過去の案件がありません。' : 'チームの案件を読み込めませんでした。ログインしてから試してください。')) + '</div>'
      : '<ul class="rru-list">' + st.list.map(x => {
          const meta = [x.cust ? esc(x.cust) : '', x.route ? esc(x.route) : '', x.mode ? esc(x.mode) : '', x.upd ? esc(x.upd.slice(0, 10).replace(/-/g, '/')) : ''].filter(Boolean).join(' · ');
          return '<li><button type="button" class="rru-item' + (st.sel && st.sel.id === x.id ? ' is-sel' : '') + '" data-rru="pick" data-id="' + esc(x.id) + '">' +
            '<span class="rru-it-top">' + (x.ref ? '<code>' + esc(x.ref) + '</code>' : '') + '<b>' + esc(x.title || '（案件名なし）') + '</b>' + (x.sameCust ? '<span class="rru-tag">同じお客様</span>' : '') + '</span>' +
            '<span class="rru-it-meta">' + meta + '</span>' +
            '<span class="rru-it-prev">' + esc(x.lines[0]) + (x.lines.length > 1 ? '<em>　ほか ' + (x.lines.length - 1) + ' 行</em>' : '') + '</span></button></li>';
        }).join('') + '</ul>' + (st.total > st.list.length ? '<p class="rru-muted rru-more">ほか ' + (st.total - st.list.length) + ' 件。言葉を足して絞り込んでください。</p>' : '');
    let detail;
    if (!st.sel) detail = '<div class="rru-empty">左の一覧から案件を選ぶと、その案件の全体リマークが出ます。</div>';
    else {
      const have = currentKeys();
      detail = '<button type="button" class="ra-btn rru-back" data-rru="back">‹ 一覧へ</button>' +
        '<div class="rru-dh"><b>' + esc(st.sel.title || '（案件名なし）') + '</b><span>' + esc([st.sel.ref, st.sel.cust].filter(Boolean).join(' · ')) + '</span></div>' +
        '<div class="rru-mini"><button type="button" class="ra-btn rma-mini" data-rru="all">すべて選ぶ</button><button type="button" class="ra-btn rma-mini" data-rru="none">すべて外す</button></div>' +
        '<ul class="rru-lines">' + st.sel.lines.map((l, i) => {
          const dup = have.has(lineKey(l)); const on = st.on.has(i);
          return '<li class="' + (on ? 'is-on' : '') + '"><label><input type="checkbox" data-rru-line="' + i + '"' + (on ? ' checked' : '') + '><span>' + esc(l) + '</span>' + (dup ? '<em class="rru-dup">入力済み</em>' : '') + '</label></li>';
        }).join('') + '</ul>';
    }
    body.innerHTML = '<div class="rru-cols"><div class="rru-left">' + listHtml + '</div><div class="rru-right">' + detail + '</div></div>';
    renderFoot();
  }
  function renderFoot() {
    const foot = $('rruFoot'); if (!foot) return;
    const n = st.on.size;
    foot.innerHTML = '<button type="button" class="ra-btn" data-rru="close">やめる</button><span class="ra-sp"></span>' +
      (st.sel ? '<button type="button" class="ra-btn" data-rru="replace" title="いまのリマーク欄の文を消して、この案件のリマーク全文に置き換えます">全文で置き換える</button>' : '') +
      '<button type="button" class="ra-btn ra-pri" data-rru="add"' + (n ? '' : ' disabled') + '>✓ 選んだ ' + n + ' 行をリマークに足す</button>';
  }

  async function apply(replace) {
    if (!st.sel) return;
    if (viewMode()) { toast('閲覧中のため入れられません。「編集を始める」を押してから使ってください', 'warn', 4000); return; }
    const ta = $('remarkTextarea'); if (!ta) return;
    let text, n;
    if (replace) {
      if (ta.value.trim()) {
        const ok = typeof window.uiConfirm === 'function'
          ? await window.uiConfirm({ title: '全文で置き換えますか？', lines: ['いまのリマーク欄の文は消え、「' + (st.sel.title || st.sel.ref || '選んだ案件') + '」の全体リマーク（' + st.sel.lines.length + ' 行）に置き換わります。'], okLabel: '置き換える', danger: true })
          : window.confirm('いまのリマーク欄の文を置き換えますか？');
        if (!ok) return;
      }
      text = st.sel.lines.join('\n'); n = st.sel.lines.length;
      ta.value = text;
    } else {
      const have = currentKeys(); const add = [];
      st.sel.lines.forEach((l, i) => { if (!st.on.has(i)) return; const k = lineKey(l); if (have.has(k)) return; have.add(k); add.push(l); });
      if (!add.length) { toast('足す行がありません（同じ文はすでにリマーク欄にあります）', 'info'); return; }
      const cur = ta.value.replace(/\s+$/, '');
      ta.value = (cur ? cur + '\n' : '') + add.join('\n'); n = add.length;
    }
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    if (typeof window.syncRemarkChips === 'function') window.syncRemarkChips();
    if (typeof window.updateRemarkChar === 'function') window.updateRemarkChar();
    close();
    if (typeof window.rmsOpen === 'function' && !document.documentElement.classList.contains('editor-v2')) { try { window.rmsOpen(); } catch (_) {} }
    toast('📝 「' + (st.sel.title || st.sel.ref || '過去の案件') + '」のリマーク ' + n + ' 行を' + (replace ? '入れました（置き換え）' : '足しました') + '。内容を確かめてください', 'success', 6000);
  }

  async function open() {
    if (viewMode()) { toast('閲覧中のため使えません。「編集を始める」を押してから使ってください', 'warn', 4000); return; }
    ensureModal();
    st.q = ''; st.sel = null; st.on = new Set(); st.same = true; st.phView = 'list';
    $('rruQ').value = '';
    $('rruModal').hidden = false;
    render();
    await loadRows();
    render();
    setTimeout(() => { const q = $('rruQ'); if (q && window.innerWidth > 600) q.focus(); }, 0);
  }
  function close() { const m = $('rruModal'); if (m) m.hidden = true; }

  // ---------- 入口（全体リマークの道具の行・#rsTools は remark-suggest.js が作る） ----------
  function mountBtn() {
    if ($('rruBtn')) return true;
    const row = $('rsTools'); if (!row) return false;
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'rruBtn'; b.className = 'rs-tool rru-open-btn';
    b.textContent = '📋 過去の案件から流用';
    b.title = 'チームの過去の案件の全体リマークを探して、選んだ行をこの見積のリマーク欄に足します（全文の置き換えも可）';
    b.addEventListener('click', open);
    const ai = $('rmaBtn');
    row.insertBefore(b, ai ? ai.nextSibling : row.firstChild);
    return true;
  }
  let tries = 0;
  function init() { if (mountBtn() || tries++ > 40) return; setTimeout(init, 300); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.addEventListener('load', () => setTimeout(mountBtn, 600));

  window.remarkReuseOpen = open;
  window.remarkReuseClose = close;
})();
