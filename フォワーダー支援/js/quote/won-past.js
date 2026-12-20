// ========== 📜 過去の受注（2026-12） ==========
// 旧フォーマットの見積は「もう終わった過去の仕事」のことが多い。
// そのまま「受注」にすると、進行管理（受注後の業務のチェックリスト）の対象になり、新しい案件が始まったように見えてしまう。
// そこで旧フォーマットの見積（案件タグ「旧フォーマット取込」）は、受注にすると聞かずにいつも「過去の受注」にする（2026-12 ユーザーの判断）。
//   保存：見積の隠し項目 qf-won-past（'1'＝過去の受注・SQL 不要）。保存上のステータスは「受注」のまま（受注率・お客様カードに入る）。
//   効き目：ops-progress.js の isTarget（進行管理・作業の帯に出さない）・opsCaseComplete／cloud.js の _caseDone（カードに COMPLETE「過去の受注」）。
//   入口：見積の編集画面のステータス［受注］（setQuoteStatus を包む）・ダッシュボードのステータス（cloud.js cloudSetStatus が wonPastFlagFor を呼ぶ）。
//   印が無くても旧フォーマットの札があれば過去あつかい（取り込んだあとにすでに受注にした見積も）。編集画面のステータスの下に札「📜 過去の受注」。
(function () {
  'use strict';
  const FIELD = 'qf-won-past';
  const $ = id => document.getElementById(id);
  const fieldsOf = r => (r && r.data && r.data.fields) || {};
  const statusOf = r => String((r && (r.status || fieldsOf(r)['qf-status'])) || '').trim();
  const isOldTag = f => /旧フォーマット取込/.test(String((f && f['qf-tags-data']) || ''));
  // 過去の受注になる見積か（いまは旧フォーマットの見積だけ・2026-12 ユーザーの判断＝聞かずにいつも過去あつかい）
  //   決めるのは札（案件タグ）だけ。札を外せば（［今の案件として進行を作る］・タグの ✕）ふつうの受注に戻る（2026-12・意地悪チェック）。
  //   qf-won-past は「受注にしたとき過去あつかいだった」控え（札を外したら消す）
  const isPastKind = f => isOldTag(f);
  // 案件タグの JSON から旧フォーマットの札を外す（コピー・下敷きにした新しい見積・［今の案件として進行を作る］）
  function stripOldTag(json) {
    let a = []; try { a = JSON.parse(json || '[]'); } catch (e) { return json; }
    if (!Array.isArray(a)) return json;
    const b = a.filter(t => !/旧フォーマット取込/.test(String(t)));
    return b.length === a.length ? json : JSON.stringify(b);
  }

  // 見積の行（クラウドの行）が「過去の受注」か
  function wonPastOf(r) { return !!r && statusOf(r) === '受注' && isPastKind(fieldsOf(r)); }

  // ---------- 見積の編集画面 ----------
  function edFields() { const f = {}; ['qf-tags-data', 'qf-status', FIELD].forEach(k => { const el = $(k); if (el) f[k] = el.value; }); return f; }
  // 受注にしたら印を付ける（保存のときに一緒に入る・印が無くても旧フォーマットの札で過去あつかいになる）
  function syncField() {
    const el = $(FIELD); if (!el) return;
    const f = edFields();
    if ((f['qf-status'] || '') === '受注' && isOldTag(f) && el.value !== '1') el.value = '1';
    else if (!isOldTag(f) && el.value === '1') { el.value = ''; el.dispatchEvent(new Event('change', { bubbles: true })); }   // 札を外したら控えも消す
  }
  // ステータスの下の札（過去の受注のときだけ）
  function renderNote() {
    const btns = $('qf-status-btns'); if (!btns) return;
    syncField();
    let n = $('wpNote');
    const f = edFields(), show = (f['qf-status'] || '') === '受注' && isPastKind(f);
    if (!show) { if (n) n.hidden = true; return; }
    if (!n) { n = document.createElement('div'); n.id = 'wpNote'; n.className = 'wp-note-bar'; btns.insertAdjacentElement('afterend', n); }
    n.hidden = false;
    n.innerHTML = '<span class="wp-tag">📜 過去の受注</span><small>旧フォーマットの見積なので、進行（作業のチェックリスト）は作りません。受注率・お客様カードには入ります。</small>' +
      '<button type="button" class="wp-now" data-wp="now" title="いま動いている案件なら、旧フォーマットの札を外して、ふつうの受注（進行を作る）にします">▶ 今の案件として進行を作る</button>';
    if (!n.__wired) { n.__wired = true; n.addEventListener('click', e => { if (e.target.closest('[data-wp="now"]')) makeCurrent(); }); }
  }
  // ［今の案件として進行を作る］：旧フォーマットの札と控えを外す＝ふつうの受注（進行管理に出る）
  async function makeCurrent() {
    if (typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode()) { if (window.quoteShowToast) window.quoteShowToast('👁 閲覧中です。「編集を始める」を押してから変えてください', 'warn', 4000); return; }
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '今の案件として進行を作りますか？', okLabel: '進行を作る',
      lines: ['この見積から「旧フォーマット取込」の札を外し、ふつうの受注にします。', '進行管理（受注後の業務のチェックリスト）に出るようになります。古い紙の見た目もなくなります。'] }) : true;
    if (!ok) return;
    const tg = $('qf-tags-data'), el = $(FIELD);
    if (tg) { tg.value = stripOldTag(tg.value); tg.dispatchEvent(new Event('input', { bubbles: true })); tg.dispatchEvent(new Event('change', { bubbles: true })); }
    if (typeof window.qfRenderTagChips === 'function') try { window.qfRenderTagChips(); } catch (e) { /* 無視 */ }
    if (el) { el.value = ''; el.dispatchEvent(new Event('change', { bubbles: true })); }
    if (typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty();
    renderNote();
    if (window.quoteShowToast) window.quoteShowToast('▶ 今の案件にしました。保存すると進行管理に出ます', 'success', 4500);
  }
  function wrap() {
    const orig = window.setQuoteStatus;
    if (typeof orig === 'function' && !orig.__wp) {
      const w = function (status) {
        if (status === '受注' && isOldTag(edFields())) { const el = $(FIELD); if (el) el.value = '1'; }   // change を送る前に印を入れる（同じ保存に乗る）
        const r = orig.apply(this, arguments); renderNote(); return r;
      };
      w.__wp = true; window.setQuoteStatus = w;
    }
    const origUi = window.updateQuoteStatusUI;
    if (typeof origUi === 'function' && !origUi.__wp) {
      const u = function () { const r = origUi.apply(this, arguments); renderNote(); return r; };
      u.__wp = true; window.updateQuoteStatusUI = u;
    }
    // 案件タグを付け外ししたら（タグの ✕ で旧フォーマットの札を外したときなど）札の帯も合わせる
    const origTags = window.qfRenderTagChips;
    if (typeof origTags === 'function' && !origTags.__wp) {
      const t = function () { const r = origTags.apply(this, arguments); try { renderNote(); } catch (e) { /* 無視 */ } return r; };
      t.__wp = true; window.qfRenderTagChips = t;
    }
  }
  wrap();
  document.addEventListener('DOMContentLoaded', wrap);

  // ダッシュボードのステータス変更（cloud.js cloudSetStatus）：受注にするときに付ける印（true／null＝付けない）
  function wonPastFlagFor(row, status) { return status === '受注' && row && isOldTag(fieldsOf(row)) ? true : null; }

  window.wonPastOf = wonPastOf;
  window.wonPastFlagFor = wonPastFlagFor;
  window.wonPastRenderNote = renderNote;
  window.wonPastStripOldTag = stripOldTag;
  window.wonPastMakeCurrent = makeCurrent;
})();
