/* case-priority.js — 案件の優先度（自分だけ・2026-12）
 *
 * ダッシュボードで案件ごとに 高（1）／中（2）／低（3）を付ける。付けていない案件は「なし」（0）。
 * 優先度は人ごと：ほかのメンバーには見えない（チーム共有は追々）。
 * 保存先：表 user_case_priority（docs/sql/case-priority.sql・本人の行だけ読み書き）。
 *   SQL 未実行・ログインしていない間は、この端末（localStorage fwd.casePrio_v1）に保存する。
 *   表が使えるようになったら、この端末の分をアカウントへ移す（アカウントに無い分だけ）。
 * 画面：
 *   ① 案件カードの「⋯」に「優先度：高／中／低／なし」（window.casePrioMenuHtml・cloud.js が差し込む）
 *   ② カード・一覧の行に小さな札「高」「中」「低」（window.casePrioMark）
 *   ③ ダッシュボードのステータスのチップの下に絞り込みのチップ（js/quote/dash-top.js・cloud.js cloudPrioState）
 *   ④ 並び順「優先度の高い順」（index.html #qpdSort の prio・cloud.js _sortCloudRows）
 */
(function () {
  'use strict';
  const LS = 'fwd.casePrio_v1';
  const LABEL = { 1: '高', 2: '中', 3: '低' };
  const TABLE = 'user_case_priority';
  const ST = { map: new Map(), mode: 'local', email: null, loading: null, missing: false };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', 3000); };
  const client = () => (typeof window.cloudGetClient === 'function') ? window.cloudGetClient() : null;
  const me = () => String((typeof window.cloudCurrentEmail === 'function' && window.cloudCurrentEmail()) || '').toLowerCase();
  const isMissing = err => !!err && (/42P01|PGRST205|PGRST204/.test(String(err.code || '')) || /does not exist|Could not find the table|schema cache/i.test(String(err.message || '')));
  const norm = p => { const n = +p; return n >= 1 && n <= 3 ? n : 0; };

  function readLocal() {
    try { const o = JSON.parse(localStorage.getItem(LS) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; }
  }
  function writeLocal(obj) {
    try { if (Object.keys(obj).length) localStorage.setItem(LS, JSON.stringify(obj)); else localStorage.removeItem(LS); } catch (e) {}
  }
  function useLocal() {
    ST.mode = 'local';
    const o = readLocal(); ST.map = new Map();
    Object.keys(o).forEach(k => { const p = norm(o[k]); if (p) ST.map.set(String(k), p); });
  }
  function rerender() { if (typeof window.cloudRefreshDashList === 'function') window.cloudRefreshDashList(); }

  // ---------- 読み込み（ログインした人が変わったときに 1 回）----------
  async function load() {
    const c = client(), em = me();
    ST.email = em;
    if (!c || !em) { useLocal(); rerender(); return; }
    if (ST.loading) return ST.loading;
    ST.loading = (async () => {
      try {
        const { data, error } = await c.from(TABLE).select('preset_id,priority');
        if (error) { if (isMissing(error)) ST.missing = true; useLocal(); return; }
        ST.missing = false; ST.mode = 'cloud';
        const m = new Map();
        (data || []).forEach(r => { const p = norm(r.priority); if (p) m.set(String(r.preset_id), p); });
        // この端末に付けていた分を、アカウントに無いものだけ移す
        const local = readLocal(), move = Object.keys(local).filter(k => norm(local[k]) && !m.has(String(k)));
        if (move.length) {
          const rows = move.map(k => ({ preset_id: String(k), priority: norm(local[k]) }));
          const r = await c.from(TABLE).upsert(rows, { onConflict: 'user_id,preset_id' });
          if (!r || !r.error) { rows.forEach(x => m.set(x.preset_id, x.priority)); writeLocal({}); }
        } else if (Object.keys(local).length) writeLocal({});
        ST.map = m;
      } catch (e) { useLocal(); }
      finally { ST.loading = null; rerender(); }
    })();
    return ST.loading;
  }

  // ---------- 読む ----------
  function prioOf(id) { return ST.map.get(String(id)) || 0; }

  // ---------- 付ける・外す（先に画面を変え、失敗したら戻す）----------
  async function setPrio(id, p) {
    id = String(id == null ? '' : id); p = norm(p);
    if (!id) return false;
    const prev = prioOf(id);
    if (prev === p) return true;
    if (p) ST.map.set(id, p); else ST.map.delete(id);
    rerender();
    const c = client();
    if (ST.mode === 'cloud' && c && me()) {
      try {
        const r = p ? await c.from(TABLE).upsert({ preset_id: id, priority: p }, { onConflict: 'user_id,preset_id' })
                    : await c.from(TABLE).delete().eq('preset_id', id);
        if (r && r.error) throw r.error;
      } catch (e) {
        if (prev) ST.map.set(id, prev); else ST.map.delete(id);
        rerender();
        toast('優先度を保存できませんでした：' + ((e && e.message) || e), 'error');
        return false;
      }
    } else {
      const o = readLocal();
      if (p) o[id] = p; else delete o[id];
      writeLocal(o);
    }
    toast(p ? '優先度を「' + LABEL[p] + '」にしました' + (ST.mode === 'local' ? '（この端末に保存）' : '') : '優先度を外しました', 'success');
    return true;
  }

  // ---------- 画面の部品 ----------
  // カード・一覧の行の小さな札（付けていない案件は何も出さない）
  function mark(id) {
    const p = prioOf(id); if (!p) return '';
    return '<span class="cp-mark cp-p' + p + '" title="あなたの優先度：' + LABEL[p] + '（ほかのメンバーには見えません）">' + LABEL[p] + '</span>';
  }
  // カードの「⋯」の項目（idAttr は cloud.js が作った encodeURIComponent 済みの値）
  function menuHtml(idAttr) {
    let id = idAttr; try { id = decodeURIComponent(idAttr); } catch (e) {}
    const cur = prioOf(id);
    const js = (typeof window.jsAttr === 'function') ? window.jsAttr(id) : esc(String(id).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
    const b = (v, lab) => '<button type="button" class="cp-mi' + (cur === v ? ' is-on' : '') + (v ? ' cp-p' + v : '') + '" aria-pressed="' + (cur === v) + '" onclick="uiCloseMenus();casePrioSet(\'' + js + '\',' + v + ')">' + lab + '</button>';
    return '<div class="cloud-menu-sep" role="separator"></div>' +
      '<div class="cp-menu" role="group" aria-label="優先度（自分だけ）"><span class="cp-menu-l" title="あなただけの優先度です。ほかのメンバーには見えません">優先度</span>' +
      b(1, '高') + b(2, '中') + b(3, '低') + b(0, 'なし') + '</div>';
  }

  window.casePrioOf = prioOf;
  window.casePrioSet = setPrio;
  window.casePrioMark = mark;
  window.casePrioMenuHtml = menuHtml;
  window.casePrioState = () => ({ mode: ST.mode, missing: ST.missing, n: ST.map.size });
  window.casePrioReload = () => { ST.email = null; return load(); };
  window.CASE_PRIO_LABEL = LABEL;

  // ログインした人が変わったら読み直す（ダッシュボードの描き直しのたびに確かめる・同じ人なら何もしない）
  function check() { if (me() !== (ST.email || '') && !ST.loading) load(); }
  function hook() {
    const orig = window.dtRefresh;
    if (!orig || orig.__cpHooked) return;
    const w = function () { const r = orig.apply(this, arguments); setTimeout(check, 0); return r; };
    w.__cpHooked = true; window.dtRefresh = w;
  }
  useLocal();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { hook(); setTimeout(check, 1500); });
  else { hook(); setTimeout(check, 1500); }
})();
