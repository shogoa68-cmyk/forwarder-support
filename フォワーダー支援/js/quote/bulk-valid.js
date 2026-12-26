// ========== 有効期間（サーチャージ）をまとめて変える（2026-12） ==========
// 明細の「有効期間」（vf〜vt）はサーチャージの行だけで使う欄（row.js _rowOutOfPeriod）。
// 1 行ずつ 📅 を押す手間を省くため、選んだ行（選んでいなければサーチャージの行ぜんぶ）に同じ期間をまとめて入れる。
// 入れ方は行の元の欄（[data-field="vf"/"vt"]）へ値を入れて input/change を送るだけ＝計算・期間外の判定・保存・
// 元に戻す（Ctrl+Z：conditions.js のスナップショットは 0.5 秒まとめるので 1 回で全部戻る）は従来どおり。
// 入口：新画面＝選んだ行の帯［⋯ そのほか］・表の上の［⋯］、旧画面＝［⚙ 一括設定 ▾］の「有効期間」。
(function () {
  'use strict';
  const isData = tr => !!(tr && tr.id && tr.id.indexOf('row-') === 0 && !tr.dataset.type && !tr.dataset.virtual);
  const fld = (tr, n) => tr.querySelector('[data-field="' + n + '"]');
  const isSur = tr => ((fld(tr, 'cat') || {}).value || '') === 'surcharge';
  const z = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  // ［1ヶ月］［2ヶ月］［3ヶ月］：開始日から N ヶ月（開始日が空なら今月 1 日から）。終了＝N ヶ月後の前の日
  //   （1 日始まりなら月末＝12/1 の 1ヶ月→12/31、3ヶ月→2/28。12/15 の 1ヶ月→1/14。月の日数が足りないときは月末にそろえる）
  function addMonths(start, n) {
    const now = new Date();
    const s = ISO.test(start || '') ? start : ymd(new Date(now.getFullYear(), now.getMonth(), 1));
    const d = new Date(s + 'T00:00:00'); if (isNaN(d)) return { from: '', to: '' };
    const y = d.getFullYear(), m = d.getMonth() + n, day = d.getDate();
    const dim = new Date(y, m + 1, 0).getDate();
    const end = new Date(y, m, Math.min(day, dim) - 1);   // day=1 なら前の月の月末
    return { from: s, to: ymd(end) };
  }
  window.validAddMonths = addMonths;
  window.validMonthBtns = cls => [1, 2, 3].map(n => '<button type="button" class="ca-mi ' + (cls || '') + '" data-vm="' + n + '" title="開始日から ' + n + 'ヶ月（開始日が空なら今月 1 日から）">' + n + 'ヶ月</button>').join('');
  function monthEnd(s) { const d = new Date(s + 'T00:00:00'); return isNaN(d) ? '' : ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)); }
  function allRows() { return [...document.querySelectorAll('#tableBody > tr')].filter(isData); }
  function checkedRows() { return [...document.querySelectorAll('#tableBody .row-select-chk:checked')].map(c => c.closest('tr')).filter(isData); }
  // 対象：選んだ行があればその中のサーチャージの行、無ければサーチャージの行ぜんぶ
  function targets(opt) {
    const picked = opt && opt.rows ? opt.rows.filter(isData) : (opt && opt.all ? [] : checkedRows());
    const base = picked.length ? picked : allRows();
    const sur = base.filter(isSur);
    return { rows: sur, skipped: picked.length ? picked.length - sur.length : 0, fromSel: picked.length > 0 };
  }
  window.bulkValidCount = () => allRows().filter(isSur).length;

  // 行へ期間を入れる（値が同じ欄は触らない）
  function put(el, v) { if (!el || el.value === v) return false; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; }
  function applyValid(rows, from, to) {
    let n = 0;
    rows.forEach(tr => {
      const vf = fld(tr, 'vf'), vt = fld(tr, 'vt'); if (!vf || !vt) return;
      // 終了日を先に入れる（開始日の change で「月末を自動で入れる」が古い終了日を見ないように）
      const a = put(vt, to), b = put(vf, from);
      if (a || b) n++;
    });
    if (typeof window.recomputeRowValidity === 'function') window.recomputeRowValidity();
    if (typeof window.updateTotals === 'function') window.updateTotals();
    if (typeof window.caSync === 'function') setTimeout(window.caSync, 30);
    return n;
  }
  window.bulkApplyValid = function (from, to, opt) { const t = targets(opt); return applyValid(t.rows, from || '', to || ''); };

  let pop = null;
  function close() { if (pop) { pop.remove(); pop = null; document.removeEventListener('pointerdown', outside, true); } }
  function outside(e) { if (pop && !pop.contains(e.target) && !e.target.closest('[data-bulk-valid]')) close(); }
  const toast = (m, k, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, k || 'success', ms || 2600); };

  function open(anchor, opt) {
    close();
    const t = targets(opt || {});
    if (!t.rows.length) {
      toast(t.fromSel ? '⚠️ 選んだ行にサーチャージの行がありません（有効期間はサーチャージの行だけで使います）' : '⚠️ サーチャージの行がありません（有効期間はサーチャージの行だけで使います）', 'warn', 3600);
      return;
    }
    // 対象の期間がそろっていれば、その期間から始める
    const vals = [...new Set(t.rows.map(tr => ((fld(tr, 'vf') || {}).value || '') + '|' + ((fld(tr, 'vt') || {}).value || '')))];
    const [cf, ct] = vals.length === 1 ? vals[0].split('|') : ['', ''];
    pop = document.createElement('div');
    pop.className = 'ca-menu ca-move ca-valid-pop bulk-valid-pop'; pop.setAttribute('role', 'dialog'); pop.id = 'bulkValidPop';
    pop.innerHTML = '<b></b>'
      + '<div class="ca-vp-row"><label><span>開始</span><input type="date" class="ca-move-in ca-vp-f"></label><span class="ca-vp-sep">〜</span><label><span>終了</span><input type="date" class="ca-move-in ca-vp-t"></label></div>'
      + '<small class="ca-ask-note"></small>'
      + '<div class="ca-move-row bv-quick bv-months">' + window.validMonthBtns() + '</div>'
      + '<div class="ca-move-row bv-quick"><button type="button" class="ca-mi" data-bv="month">今月</button><button type="button" class="ca-mi" data-bv="next">来月</button><button type="button" class="ca-mi" data-bv="quote">見積の有効期限に合わせる</button></div>'
      + '<div class="ca-move-row"><button type="button" class="ca-mi is-danger" data-bv="clear">期間を消す</button><span class="ca-sp"></span><button type="button" class="ca-mi" data-bv="cancel">やめる</button><button type="button" class="ca-mi is-primary" data-bv="ok">まとめて入れる</button></div>';
    pop.querySelector('b').textContent = '📅 サーチャージ ' + t.rows.length + ' 行の有効期間をまとめて変える';
    const f = pop.querySelector('.ca-vp-f'), to = pop.querySelector('.ca-vp-t'), note = pop.querySelector('.ca-ask-note');
    f.value = cf; to.value = ct;
    const base = (t.fromSel ? '選んだ行のうち、サーチャージの ' + t.rows.length + ' 行に入れます' + (t.skipped ? '（サーチャージ以外の ' + t.skipped + ' 行は飛ばします）' : '') : 'この見積のサーチャージの行ぜんぶ（' + t.rows.length + ' 行）に入れます')
      + '。終了日を空にすると、開始日の月末が入ります。' + (vals.length > 1 ? 'いまは行ごとに期間がちがいます。' : '');
    const check = () => { const bad = f.value && to.value && to.value < f.value; to.classList.toggle('is-err', !!bad); note.textContent = bad ? '⚠ 終了日が開始日より前です。' : base; note.classList.toggle('is-warn', !!bad); return !bad; };
    f.addEventListener('input', check); to.addEventListener('input', check); f.addEventListener('change', check); to.addEventListener('change', check);
    const set = (a, b) => { f.value = a; to.value = b; check(); };
    const run = (from, end, msg) => {
      const n = applyValid(t.rows, from, end);
      close();
      // 選んだ行から開いたときは、入れ終わったらチェックを外す（2026-12・ほかのまとめての処理と同じ）
      if (t.fromSel) { if (typeof window.caClearSel === 'function') setTimeout(window.caClearSel, 80); else if (typeof window.clearRowSelection === 'function') window.clearRowSelection(); }
      toast(msg.replace('{n}', n) + (t.skipped ? '（サーチャージ以外の ' + t.skipped + ' 行は飛ばしました）' : '') + (n ? ' ・ Ctrl+Z で元に戻せます' : ''), 'success', 3600);
    };
    pop.addEventListener('click', e => {
      const mb = e.target.closest('[data-vm]');
      if (mb) { const r = addMonths(f.value, +mb.dataset.vm); set(r.from, r.to); return; }
      const b = e.target.closest('[data-bv]'); if (!b) return;
      const k = b.dataset.bv, now = new Date();
      if (k === 'month') set(ymd(new Date(now.getFullYear(), now.getMonth(), 1)), ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
      else if (k === 'next') set(ymd(new Date(now.getFullYear(), now.getMonth() + 1, 1)), ymd(new Date(now.getFullYear(), now.getMonth() + 2, 0)));
      else if (k === 'quote') {
        const s = ((document.getElementById('qf-date') || {}).value || '').trim() || ymd(now);
        const v = ((document.getElementById('qf-valid-until') || {}).value || '').trim();
        if (!ISO.test(v)) { toast('⚠️ 見積の有効期限が日付で入っていません（引き合い条件の「有効期限」）', 'warn', 3400); return; }
        set(ISO.test(s) ? s : ymd(now), v);
      }
      else if (k === 'clear') run('', '', '{n} 行の有効期間を消しました');
      else if (k === 'cancel') close();
      else if (k === 'ok') {
        if (!check()) return;
        if (!f.value && !to.value) { toast('⚠️ 開始日か終了日を入れてください（消すときは［期間を消す］）', 'warn', 3000); return; }
        const end = to.value || (f.value ? monthEnd(f.value) : '');
        run(f.value, end, '{n} 行の有効期間を ' + (f.value || '') + '〜' + (end || '') + ' にしました');
      }
    });
    pop.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'Enter' && !e.isComposing && e.target.tagName === 'INPUT') { e.preventDefault(); pop.querySelector('[data-bv="ok"]').click(); }
    });
    document.body.appendChild(pop);
    const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { bottom: 120, left: 120, top: 100 };
    const below = r.bottom + 4 + pop.offsetHeight <= innerHeight - 8;
    pop.style.top = (below ? r.bottom + 4 : Math.max(8, r.top - pop.offsetHeight - 4)) + 'px';
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + 'px';
    check();
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    try { f.focus({ preventScroll: true }); } catch (e) {}
  }
  window.openBulkValid = open;
  window.closeBulkValid = close;
})();
