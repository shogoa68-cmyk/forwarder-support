/* 📋 見積の結果をまとめて付ける（js/quote/result-bulk.js・css/result-bulk.css・2026-12）
 *   提示したまま受注・失注が決まっていない見積（提示済み／提出済み／ヨコヨコ提示）を 1 つの窓に並べ、
 *   1 行ずつ、またはチェックを付けてまとめて［受注］［失注］［辞退］［保留］にする。失注・辞退はその場で理由を選べる。
 *   ［⏰ あとで］＝30 日後まで一覧に出さない（案件の隠し項目 qf-result-snooze＝'YYYY-MM-DD'・SQL 不要）。
 *   入口：見積ダッシュボードの件数カードの並びの［📋 結果を付ける N］（cloud.js _renderQpdStats が resultBulkTile を呼ぶ）。
 *   書き込みは cloud.js cloudSetStatus（opts.quiet／noRender／lost）＝ダッシュボードのステータス変更と同じ（提示履歴・過去の受注の印も同じ）。
 *   通信量：一覧はダッシュボードが持っている行（cloudGetAllRows）をそのまま使い、新しく読まない。書くときだけ 1 件ずつ最新の本体を読む（他の人の保存を巻き戻さないため）。
 */
(function () {
  'use strict';
  const WAIT = ['提示済み', '提出済み', 'ヨコヨコ提示'];
  const SNOOZE = 'qf-result-snooze';
  const SNOOZE_DAYS = 30;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ymd = d => d.toLocaleDateString('sv', { timeZone: 'Asia/Tokyo' });
  const today = () => ymd(new Date());
  const addDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
  const fieldsOf = r => (r && r.data && r.data.fields) || {};
  const toast = (m, k, ms, act) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, k || 'success', ms || 3000, act); };
  const reasons = () => window.QF_LOST_REASONS || ['価格が高かった', '納期・スケジュールが合わなかった', '他社に決まった（理由は不明）', 'その他'];

  function isWaiting(r) {
    if (!r || !WAIT.includes(String(r.status || ''))) return false;
    const sn = fieldsOf(r)[SNOOZE];
    return !(sn && sn > today());
  }
  function presentedOf(r) {   // 提示した日（初めて提示済みにした日 → 見積日 → 作った日）
    const f = fieldsOf(r);
    const fp = String(f['qf-first-presented'] || '');
    if (fp) { const d = new Date(fp); if (!isNaN(d)) return ymd(d); }
    return String(f['qf-date'] || '') || String(r.created_at || r.updated_at || '').slice(0, 10);
  }
  function info(r) {
    const f = fieldsOf(r);
    const valid = String(f['qf-valid-until'] || '');
    const pres = presentedOf(r);
    const days = pres ? Math.floor((Date.parse(today()) - Date.parse(pres)) / 86400000) : null;
    return {
      id: r.id, name: r.name || '（名前なし）', ref: r.ref || f['qf-ref'] || '', status: r.status,
      cust: String(r.customer || f['qf-customer'] || '').trim() || '（お客様未入力）',
      pres, days, valid, expired: /^\d{4}-\d{2}-\d{2}$/.test(valid) && valid < today(),
      route: [r.pol, r.pod].filter(Boolean).join(' → '), mode: r.transport_mode || f['cond-mode'] || '',
      lockedBy: r.locked_by && r.locked_at && (Date.now() - new Date(r.locked_at).getTime()) < 90000 && !(window.cloudCurrentUser && window.cloudCurrentUser() && window.cloudCurrentUser().email === r.locked_by) ? r.locked_by : '',
    };
  }
  const allRows = () => (typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : []);

  // ---- ダッシュボードのカード ----
  window.resultBulkTile = function (rows) {
    const n = (rows || []).filter(isWaiting).length;
    if (!n) return '';
    return '<button type="button" class="qpd-stat qpd-stat--result" onclick="resultBulkOpen()" title="提示したまま結果が決まっていない見積に、受注・失注をまとめて付けます">' +
      '<span class="qpd-stat-n">📋 ' + n + '</span><span class="qpd-stat-l">結果を付ける</span></button>';
  };

  // ---- 窓 ----
  const S = { filter: 'all', q: '', sort: 'cust', sel: new Set(), done: new Map(), open: '', busy: false, ids: [] };
  //  done: id -> { status, reason, prev:{status, reason, note}, fail }

  window.resultBulkOpen = function () {
    if (document.getElementById('rbOverlay')) return;
    S.sel.clear(); S.done.clear(); S.open = ''; S.q = ''; S.busy = false;
    // 開いたときの結果待ちの並びを控える（付け終わった行も、閉じるまでは「✓ 受注」などで残す）
    S.ids = allRows().filter(isWaiting).map(r => r.id);
    const ov = document.createElement('div');
    ov.id = 'rbOverlay'; ov.className = 'rb-overlay';
    ov.innerHTML = '<div class="rb-modal" role="dialog" aria-modal="true" aria-labelledby="rbTitle">' +
      '<div class="rb-head"><div><h3 id="rbTitle">📋 見積の結果を付ける</h3><p class="rb-lead" id="rbLead"></p></div>' +
      '<button type="button" class="rb-close" data-act="close" title="閉じる" aria-label="閉じる">✕</button></div>' +
      '<div class="rb-tools"><div class="rb-seg" id="rbFilter"></div>' +
      '<input type="search" class="rb-search" id="rbSearch" placeholder="🔍 お客様・案件名・REF#・港で探す">' +
      '<div class="rb-seg rb-sort"><button type="button" data-sort="cust">お客様ごと</button><button type="button" data-sort="old">古い順</button></div></div>' +
      '<div class="rb-list" id="rbList"></div>' +
      '<div class="rb-bar" id="rbBar" hidden></div>' +
      '</div>';
    document.body.appendChild(ov);
    document.body.classList.add('rb-open');
    ov.addEventListener('click', onClick);
    ov.addEventListener('change', onChange);
    ov.querySelector('#rbSearch').addEventListener('input', e => { S.q = e.target.value.trim().toLowerCase(); renderList(); });
    ov.addEventListener('mousedown', e => { if (e.target === ov && !S.busy) close(); });
    document.addEventListener('keydown', onKey, true);
    render();
  };
  function close() {
    const ov = document.getElementById('rbOverlay'); if (!ov) return;
    ov.remove(); document.body.classList.remove('rb-open');
    document.removeEventListener('keydown', onKey, true);
  }
  window.resultBulkClose = close;
  function onKey(e) {
    if (e.key !== 'Escape' || !document.getElementById('rbOverlay')) return;
    if (document.querySelector('#cloudPreviewModal[style*="flex"]')) return;   // 中身を見ている窓が上にあるときはそちらを閉じる
    if (S.open) { S.open = ''; renderList(); } else close();
    e.stopPropagation();
  }

  function rowsNow() {
    const byId = new Map(allRows().map(r => [r.id, r]));
    return S.ids.map(id => byId.get(id)).filter(Boolean).map(info);
  }
  function filtered(list) {
    return list.filter(x => {
      if (S.filter === 'expired' && !(x.expired || S.done.has(x.id))) return false;
      if (S.filter === 'old' && !((x.days != null && x.days >= 30) || S.done.has(x.id))) return false;
      if (S.q && ![x.cust, x.name, x.ref, x.route].join(' ').toLowerCase().includes(S.q)) return false;
      return true;
    });
  }
  function render() {
    const list = rowsNow();
    const left = list.filter(x => !S.done.has(x.id) || S.done.get(x.id).fail);
    const cnt = { all: left.length, expired: left.filter(x => x.expired).length, old: left.filter(x => x.days != null && x.days >= 30).length };
    const doneN = [...S.done.values()].filter(d => !d.fail).length;
    document.getElementById('rbLead').innerHTML = '提示したまま結果が決まっていない見積 <b>' + cnt.all + '件</b>' +
      (doneN ? '（今回 <b>' + doneN + '件</b> 付けました）' : '') +
      '。受注・失注を付けると、受注率・失注の理由・お客様カードと営業資料に使われます。';
    document.getElementById('rbFilter').innerHTML = [['all', 'すべて', ''], ['expired', '期限切れ', '有効期限が過ぎた見積'], ['old', '30日以上', '提示から30日以上たった見積']]
      .map(([k, l, t]) => '<button type="button" data-filter="' + k + '" class="' + (S.filter === k ? 'is-on' : '') + '"' + (t ? ' title="' + t + '"' : '') + '>' + l + ' <span>' + cnt[k] + '</span></button>').join('');
    document.querySelectorAll('#rbOverlay [data-sort]').forEach(b => b.classList.toggle('is-on', b.dataset.sort === S.sort));
    renderList();
  }

  const ACTS = [['受注', 'won', '🏆 受注'], ['失注', 'lost', '失注'], ['辞退', 'decl', '辞退'], ['保留', 'hold', '保留']];
  function rowHtml(x) {
    const d = S.done.get(x.id);
    const meta = [
      x.pres ? '提示 ' + esc(x.pres.slice(5).replace('-', '/')) + (x.days != null ? '（' + x.days + '日前）' : '') : '',
      x.valid ? '<span class="' + (x.expired ? 'rb-exp' : '') + '">期限 ' + esc(/^\d{4}-/.test(x.valid) ? x.valid.slice(5).replace('-', '/') : x.valid) + (x.expired ? ' 切れ' : '') + '</span>' : '',
      x.route ? esc(x.route) : '', x.mode ? esc(x.mode) : '',
    ].filter(Boolean).join('<i>・</i>');
    let right;
    if (d && !d.fail) {
      right = '<span class="rb-done rb-done--' + (ACTS.find(a => a[0] === d.status) || ['', 'x'])[1] + '">✓ ' + esc(d.status) + (d.reason ? '（' + esc(d.reason) + '）' : '') + '</span>' +
        '<button type="button" class="rb-undo" data-act="undo" data-id="' + esc(x.id) + '">元に戻す</button>';
    } else if (x.lockedBy) {
      right = '<span class="rb-lock">🔒 ほかの人が作業中</span>';
    } else {
      right = ACTS.map(([st, cls, lbl]) => '<button type="button" class="rb-act rb-act--' + cls + '" data-act="set" data-st="' + st + '" data-id="' + esc(x.id) + '">' + lbl + '</button>').join('') +
        '<button type="button" class="rb-act rb-act--later" data-act="later" data-id="' + esc(x.id) + '" title="' + SNOOZE_DAYS + '日後まで、この一覧に出しません（結果待ちのまま）">⏰ あとで</button>';
    }
    const fail = d && d.fail ? '<div class="rb-fail">⚠ ' + esc(d.fail) + '</div>' : '';
    const reason = S.open === x.id ? reasonHtml('row', x.id, S.openSt) : '';
    return '<div class="rb-row' + (d && !d.fail ? ' is-done' : '') + (S.sel.has(x.id) ? ' is-sel' : '') + '" data-id="' + esc(x.id) + '">' +
      '<label class="rb-ck"><input type="checkbox" data-ck="' + esc(x.id) + '"' + (S.sel.has(x.id) ? ' checked' : '') + (d && !d.fail || x.lockedBy ? ' disabled' : '') + ' aria-label="選ぶ"></label>' +
      '<div class="rb-main"><div class="rb-name"><button type="button" class="rb-peek" data-act="peek" data-id="' + esc(x.id) + '" title="中身を見る（開かずに）">' + esc(x.name) + '</button>' +
        (x.ref ? '<span class="rb-ref">' + esc(x.ref) + '</span>' : '') + (x.status === 'ヨコヨコ提示' ? '<span class="rb-tag">ヨコヨコ</span>' : '') + '</div>' +
        '<div class="rb-meta">' + (S.sort === 'old' ? '<b>' + esc(x.cust) + '</b><i>・</i>' : '') + meta + '</div>' + fail + '</div>' +
      '<div class="rb-acts">' + right + '</div>' + reason + '</div>';
  }
  function reasonHtml(scope, id, st) {
    return '<div class="rb-reason" data-scope="' + scope + '"><div class="rb-reason-q">「' + esc(st) + '」の理由（社内用・見積書には出ません）</div>' +
      '<div class="rb-chips">' + reasons().map(r => '<button type="button" data-act="reason" data-scope="' + scope + '" data-id="' + esc(id) + '" data-st="' + esc(st) + '" data-r="' + esc(r) + '">' + esc(r) + '</button>').join('') + '</div>' +
      '<div class="rb-reason-foot"><input type="text" class="rb-note" maxlength="200" placeholder="補足（競合の金額・先方のコメントなど・なくても可）">' +
      '<button type="button" class="rb-noreason" data-act="reason" data-scope="' + scope + '" data-id="' + esc(id) + '" data-st="' + esc(st) + '" data-r="">理由なしで記録</button>' +
      '<button type="button" class="rb-cancel" data-act="reason-cancel" data-scope="' + scope + '">やめる</button></div></div>';
  }
  function renderList() {
    const box = document.getElementById('rbList'); if (!box) return;
    const list = filtered(rowsNow());
    if (!list.length) {
      box.innerHTML = '<div class="rb-empty">' + (S.ids.length ? '🎉 この条件で結果待ちの見積はありません。' : '🎉 結果待ちの見積はありません。') + '</div>';
    } else if (S.sort === 'old') {
      box.innerHTML = list.slice().sort((a, b) => (a.pres || '9').localeCompare(b.pres || '9')).map(rowHtml).join('');
    } else {
      const g = new Map();
      list.forEach(x => { if (!g.has(x.cust)) g.set(x.cust, []); g.get(x.cust).push(x); });
      box.innerHTML = [...g.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'ja')).map(([c, xs]) => {
        xs.sort((a, b) => (a.pres || '9').localeCompare(b.pres || '9'));
        const can = xs.filter(x => !(S.done.has(x.id) && !S.done.get(x.id).fail) && !x.lockedBy);
        const all = can.length && can.every(x => S.sel.has(x.id));
        return '<section class="rb-grp"><div class="rb-ghead"><label><input type="checkbox" data-gck="' + esc(c) + '"' + (all ? ' checked' : '') + (can.length ? '' : ' disabled') + '> <b>' + esc(c) + '</b></label>' +
          '<span class="rb-gn">' + xs.length + '件</span></div>' + xs.map(rowHtml).join('') + '</section>';
      }).join('');
    }
    renderBar();
    const f = box.querySelector('.rb-reason .rb-chips button'); if (f && S.focusReason) { S.focusReason = false; f.focus(); }
  }
  function renderBar() {
    const bar = document.getElementById('rbBar'); if (!bar) return;
    const n = S.sel.size;
    bar.hidden = !n && !S.busy;
    if (S.busy) { bar.innerHTML = '<span class="rb-bar-n">記録しています… ' + S.busy + '</span>'; return; }
    if (!n) { bar.innerHTML = ''; return; }
    bar.innerHTML = '<span class="rb-bar-n"><b>' + n + '件</b>を選択中</span>' +
      ACTS.map(([st, cls, lbl]) => '<button type="button" class="rb-act rb-act--' + cls + '" data-act="bulk" data-st="' + st + '">' + lbl + 'にする</button>').join('') +
      '<button type="button" class="rb-act rb-act--later" data-act="bulk-later">⏰ あとで</button>' +
      '<button type="button" class="rb-clear" data-act="clear">選択を外す</button>' +
      (S.bulkSt ? reasonHtml('bulk', '', S.bulkSt) : '');
  }

  // ---- 操作 ----
  function onChange(e) {
    const t = e.target;
    if (t.dataset.ck) { t.checked ? S.sel.add(t.dataset.ck) : S.sel.delete(t.dataset.ck); S.bulkSt = ''; renderList(); }
    else if (t.dataset.gck != null) {
      const ids = filtered(rowsNow()).filter(x => x.cust === t.dataset.gck && !(S.done.has(x.id) && !S.done.get(x.id).fail) && !x.lockedBy).map(x => x.id);
      ids.forEach(id => t.checked ? S.sel.add(id) : S.sel.delete(id)); S.bulkSt = ''; renderList();
    }
  }
  async function onClick(e) {
    const b = e.target.closest('button'); if (!b || S.busy) return;
    if (b.dataset.filter) { S.filter = b.dataset.filter; render(); return; }
    if (b.dataset.sort) { S.sort = b.dataset.sort; render(); return; }
    const act = b.dataset.act, id = b.dataset.id;
    if (act === 'close') return close();
    if (act === 'peek') { if (typeof window.cloudPreviewPreset === 'function') window.cloudPreviewPreset(encodeURIComponent(id)); return; }
    if (act === 'set') {
      const st = b.dataset.st;
      if (st === '失注' || st === '辞退') { S.open = id; S.openSt = st; S.focusReason = true; renderList(); return; }
      return run([id], st, null);
    }
    if (act === 'reason') {
      const box = b.closest('.rb-reason'); const note = (box && box.querySelector('.rb-note') || {}).value || '';
      const lost = { reason: b.dataset.r || '', note: note.trim() };
      if (b.dataset.scope === 'bulk') { const ids = [...S.sel]; S.bulkSt = ''; return run(ids, b.dataset.st, lost); }
      S.open = ''; return run([id], b.dataset.st, lost);
    }
    if (act === 'reason-cancel') { if (b.dataset.scope === 'bulk') { S.bulkSt = ''; renderBar(); } else { S.open = ''; renderList(); } return; }
    if (act === 'bulk') {
      const st = b.dataset.st;
      if (st === '失注' || st === '辞退') { S.bulkSt = st; renderBar(); const f = document.querySelector('#rbBar .rb-chips button'); f && f.focus(); return; }
      return run([...S.sel], st, null);
    }
    if (act === 'later') return later([id]);
    if (act === 'bulk-later') return later([...S.sel]);
    if (act === 'clear') { S.sel.clear(); S.bulkSt = ''; renderList(); return; }
    if (act === 'undo') return undo(id);
  }

  async function run(ids, status, lost) {
    if (!ids.length || typeof window.cloudSetStatus !== 'function') return;
    const byId = new Map(allRows().map(r => [r.id, r]));
    S.busy = '0/' + ids.length; renderBar();
    let ok = 0, ng = 0;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i], r = byId.get(id); const f = fieldsOf(r);
      const prev = { status: r ? r.status : '', reason: f['qf-lost-reason'] || '', note: f['qf-lost-note'] || '' };
      // 受注・保留にするときは、前に入っていた失注の理由は消さない（あとで戻したときに困らないよう触らない）
      let res = false;
      try { res = await window.cloudSetStatus(encodeURIComponent(id), status, { quiet: true, noRender: true, lost: lost || undefined }); } catch (e) { res = false; }
      if (res) { ok++; S.done.set(id, { status, reason: lost && lost.reason || '', prev }); S.sel.delete(id); }
      else { ng++; S.done.set(id, { status, fail: '「' + status + '」にできませんでした（ほかの人が作業中か、通信の失敗）。少したってからもう一度。', prev }); }
      S.busy = (i + 1) + '/' + ids.length; renderBar();
    }
    S.busy = false;
    if (typeof window.cloudRerenderDash === 'function') window.cloudRerenderDash();
    render();
    if (ok) toast('📋 ' + ok + '件を「' + status + '」にしました' + (ng ? '（' + ng + '件はできませんでした）' : ''), ng ? 'warn' : 'success', 3500,
      ids.length > 1 ? { label: '元に戻す', fn: () => undoMany(ids.filter(id => S.done.has(id) && !S.done.get(id).fail)) } : undefined);
    else if (ng) toast('⚠️ 変えられませんでした（ほかの人が作業中か、通信の失敗）', 'warn', 5000);
  }
  async function undo(id) { return undoMany([id]); }
  async function undoMany(ids) {
    if (!ids.length) return;
    S.busy = '元に戻す 0/' + ids.length; renderBar();
    let ok = 0;
    for (let i = 0; i < ids.length; i++) {
      const d = S.done.get(ids[i]); if (!d || d.fail) continue;
      let res = false;
      if (d.status === 'あとで') {
        res = await window.cloudWriteCaseFields(encodeURIComponent(ids[i]), { [SNOOZE]: d.prev.snooze || '' }, { noRender: true }).catch(() => false);
      } else {
        res = await window.cloudSetStatus(encodeURIComponent(ids[i]), d.prev.status, { quiet: true, noRender: true, lost: { reason: d.prev.reason, note: d.prev.note } }).catch(() => false);
      }
      if (res) { ok++; S.done.delete(ids[i]); }
      S.busy = '元に戻す ' + (i + 1) + '/' + ids.length; renderBar();
    }
    S.busy = false;
    if (typeof window.cloudRerenderDash === 'function') window.cloudRerenderDash();
    render();
    if (ok) toast('↩ ' + ok + '件を元に戻しました', 'success', 2500);
  }
  async function later(ids) {
    if (!ids.length || typeof window.cloudWriteCaseFields !== 'function') return;
    const until = addDays(SNOOZE_DAYS);
    const byId = new Map(allRows().map(r => [r.id, r]));
    S.busy = '0/' + ids.length; renderBar();
    let ok = 0;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]; const prevSn = fieldsOf(byId.get(id))[SNOOZE] || '';
      const res = await window.cloudWriteCaseFields(encodeURIComponent(id), { [SNOOZE]: until }, { noRender: true }).catch(() => false);
      if (res) { ok++; S.done.set(id, { status: 'あとで', reason: until.slice(5).replace('-', '/') + ' まで出さない', prev: { snooze: prevSn } }); S.sel.delete(id); }
      S.busy = (i + 1) + '/' + ids.length; renderBar();
    }
    S.busy = false;
    if (typeof window.cloudRerenderDash === 'function') window.cloudRerenderDash();
    render();
    if (ok) toast('⏰ ' + ok + '件は ' + SNOOZE_DAYS + '日後まで一覧に出しません', 'success', 3000);
  }

  window.__resultBulk = { isWaiting, info, S };   // 試験用
})();
