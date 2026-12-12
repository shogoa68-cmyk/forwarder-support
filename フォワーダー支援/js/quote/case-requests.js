/* 🙋 依頼されていること（見積入力 ① 基本・2026-12）
   お客様の依頼の文から読み取った「こちらにしてほしいこと」（回答の期限・通関や保険を含める・FCL と LCL を比べる・書類 など）を、
   案件ごとの一覧にして、対応したらチェックを付ける。
   ・保存は案件データ fields の qf-requests（隠し入力 #qf-requests・JSON 配列）＝SQL 不要・保存は通常の保存と同じ
     1 件＝{id, t(文), k(種類), due(YYYY-MM-DD), done, doneAt, doneBy, src('ai'|'rule'|'manual'), at}
   ・入口：依頼の文からルート・貨物を入れる（route-ai.js）の確認画面で選んだもの → crqAdd()／この一覧の［＋ 追加］
   ・コピーして新規・似ている案件を参考に作成では引き継がない（案件に固有）
   窓口：window.crqSync()（案件を開いたとき）・crqAdd(list, {src}) → 足した件数・crqList()・crqOpenSource() */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KINDS = { due: '📅 回答・期限', svc: '🧰 作業・手配', doc: '📄 書類', alt: '🔀 比較・別案', ask: '❓ 質問への回答', other: '📌 その他' };
  const keyOf = t => String(t || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  const me = () => { try { const u = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null; return (u && u.email) || ''; } catch (_) { return ''; } };
  const nameOf = e => { if (!e) return ''; try { return (typeof window.cloudNameFor === 'function' && window.cloudNameFor(e)) || e.split('@')[0]; } catch (_) { return e; } };
  const viewMode = () => typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode();
  const today = () => { const d = new Date(Date.now() + 9 * 3600e3); return d.toISOString().slice(0, 10); };
  let lastRaw = null, addOpen = false;

  function read() {
    const el = $('qf-requests'); if (!el) return [];
    try { const a = JSON.parse(el.value || '[]'); return Array.isArray(a) ? a.filter(x => x && x.t) : []; } catch (_) { return []; }
  }
  function write(list) {
    const el = $('qf-requests'); if (!el) return;
    el.value = list.length ? JSON.stringify(list) : '';
    el.dispatchEvent(new Event('input', { bubbles: true }));   // 未保存の変更として数える
    el.dispatchEvent(new Event('change', { bubbles: true }));
    render(true);
  }
  const newId = () => 'rq' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function dueTxt(d) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return '';
    const diff = Math.round((Date.parse(d) - Date.parse(today())) / 86400e3);
    const md = (+d.slice(5, 7)) + '/' + (+d.slice(8, 10));
    return md + (diff === 0 ? '（今日）' : diff === 1 ? '（明日）' : diff < 0 ? '（' + (-diff) + '日過ぎ）' : '（あと' + diff + '日）');
  }
  function dueCls(d, done) {
    if (done || !/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return '';
    const diff = Math.round((Date.parse(d) - Date.parse(today())) / 86400e3);
    return diff < 0 ? ' is-over' : diff <= 1 ? ' is-soon' : '';
  }

  // 対応した日（doneAt は UTC の ISO 文字列）を日本時間の「月/日」で。朝 9 時前に済ませた項目が前の日にならないように
  function jstMD(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const j = new Date(d.getTime() + 9 * 3600e3);
    return (j.getUTCMonth() + 1) + '/' + j.getUTCDate();
  }
  function render(force) {
    const root = $('crqRoot'); if (!root) return;
    const raw = ($('qf-requests') || {}).value || '';
    if (!force && raw === lastRaw) return;
    if (root.contains(document.activeElement) && !force) return;   // 入力中は描き直さない
    lastRaw = raw;
    const list = read();
    const open = list.filter(x => !x.done).length;
    const sum = $('crqSum');
    if (sum) sum.textContent = list.length ? (open ? '未対応 ' + open + ' 件' : '✓ すべて対応済み') + '（全 ' + list.length + ' 件）' : '';
    const blk = $('crqBlock'); if (blk) blk.classList.toggle('has-open', open > 0);
    const ro = viewMode();
    const rows = list.map((x, i) => {
      const by = x.done && (x.doneAt || x.doneBy) ? '<span class="crq-by">' + esc([x.doneAt ? jstMD(x.doneAt) : '', nameOf(x.doneBy)].filter(Boolean).join(' ')) + ' 対応済み</span>' : '';
      return '<li class="crq-row' + (x.done ? ' is-done' : '') + '" data-i="' + i + '">' +
        '<label class="crq-ck" title="対応したらチェック"><input type="checkbox" data-crq="done"' + (x.done ? ' checked' : '') + (ro ? ' disabled' : '') + ' aria-label="対応済み"></label>' +
        '<select class="crq-kind" data-crq="kind"' + (ro ? ' disabled' : '') + ' aria-label="種類">' + Object.entries(KINDS).map(([k, v]) => '<option value="' + k + '"' + (k === (x.k || 'other') ? ' selected' : '') + '>' + v + '</option>').join('') + '</select>' +
        '<input class="crq-text" data-crq="text" value="' + esc(x.t) + '" maxlength="160"' + (ro ? ' readonly' : '') + ' aria-label="依頼の内容">' +
        '<span class="crq-due' + dueCls(x.due, x.done) + '"><input type="date" class="crq-date" data-crq="due" value="' + esc(x.due || '') + '"' + (ro ? ' disabled' : '') + ' aria-label="期限" title="期限（任意）"><span class="crq-dtx">' + esc(dueTxt(x.due)) + '</span></span>' +
        '<span class="crq-meta">' + (x.src === 'ai' ? '<span class="crq-src" title="依頼の文から AI で読み取った項目">🤖</span>' : x.src === 'rule' ? '<span class="crq-src" title="依頼の文から読み取った項目">🔍</span>' : '') +
        by + '</span>' +
        (ro ? '' : '<button type="button" class="crq-del" data-crq="del" title="この項目を消す" aria-label="消す">✕</button>') +
        '</li>';
    }).join('');
    const empty = !list.length
      ? '<p class="crq-empty">まだありません。お客様の依頼の文を読み取ると、ここに「回答の期限」「通関も含める」などが入ります。' +
        (ro ? '' : '<button type="button" class="crq-link" data-crq="src">🤖 依頼の文から読み取る</button>') + '</p>' : '';
    const add = ro ? '' : (addOpen
      ? '<div class="crq-add"><select class="crq-kind" id="crqAddKind" aria-label="種類">' + Object.entries(KINDS).map(([k, v]) => '<option value="' + k + '"' + (k === 'svc' ? ' selected' : '') + '>' + v + '</option>').join('') + '</select>' +
        '<input id="crqAddText" class="crq-text" maxlength="160" placeholder="例）通関の費用も見積に含める"><input type="date" id="crqAddDue" class="crq-date" aria-label="期限">' +
        '<button type="button" class="crq-btn crq-pri" data-crq="addgo">追加</button><button type="button" class="crq-btn" data-crq="addcancel">やめる</button></div>'
      : '<div class="crq-foot"><button type="button" class="crq-link" data-crq="add">＋ 依頼事項を追加</button>' + (list.length ? '<button type="button" class="crq-link" data-crq="src">🤖 依頼の文から読み取る</button>' : '') + '</div>');
    root.innerHTML = (list.length ? '<ul class="crq-list">' + rows + '</ul>' : '') + empty + add;
    if (addOpen) { const t = $('crqAddText'); if (t) t.focus(); }
  }

  function upd(i, fn) {
    const list = read(); const x = list[i]; if (!x) return;
    fn(x); write(list);
  }
  function onClick(e) {
    const b = e.target.closest('[data-crq]'); if (!b) return;
    const a = b.getAttribute('data-crq');
    const li = b.closest('.crq-row'); const i = li ? +li.dataset.i : -1;
    if (a === 'del') {
      const list = read(); const x = list[i]; if (!x) return;
      list.splice(i, 1); write(list);
      if (typeof window.quoteShowToast === 'function') window.quoteShowToast('🗑 依頼事項「' + x.t.slice(0, 20) + '」を消しました', 'info', 3500);
    } else if (a === 'add') { addOpen = true; render(true); }
    else if (a === 'addcancel') { addOpen = false; render(true); }
    else if (a === 'addgo') addFromForm();
    else if (a === 'src') { if (typeof window.routeAiOpen === 'function') window.routeAiOpen(); }
  }
  function addFromForm() {
    const t = ($('crqAddText') || {}).value || '';
    if (!t.trim()) { const el = $('crqAddText'); if (el) el.focus(); return; }
    const n = add([{ text: t, kind: ($('crqAddKind') || {}).value, due: ($('crqAddDue') || {}).value }], { src: 'manual' });
    if (!n && typeof window.quoteShowToast === 'function') window.quoteShowToast('同じ依頼事項がすでにあります', 'info', 3000);
    addOpen = false; render(true);
  }
  function onChange(e) {
    const t = e.target; const a = t.getAttribute && t.getAttribute('data-crq'); if (!a) return;
    const li = t.closest('.crq-row'); if (!li) return; const i = +li.dataset.i;
    if (a === 'done') upd(i, x => { x.done = t.checked; if (t.checked) { x.doneAt = new Date().toISOString(); x.doneBy = me(); } else { delete x.doneAt; delete x.doneBy; } });
    else if (a === 'kind') upd(i, x => { x.k = t.value; });
    else if (a === 'due') upd(i, x => { x.due = t.value || ''; });
    else if (a === 'text' && e.type === 'change') {
      const v = t.value.trim();
      if (!v) { render(true); return; }   // 空にしたときは元へ戻す（消すのは ✕）
      upd(i, x => { x.t = v; });
    }
  }
  function onKey(e) {
    if (e.key === 'Enter' && !e.isComposing && e.target.id === 'crqAddText') { e.preventDefault(); addFromForm(); }
    else if (e.key === 'Escape' && addOpen && e.target.closest && e.target.closest('.crq-add')) { e.stopPropagation(); addOpen = false; render(true); }
  }

  // list＝[{text|t, kind|k, due}]・同じ文（空白・全角半角を無視）は重ねない・足した件数を返す
  function add(items, opts) {
    const list = read(); const have = new Set(list.map(x => keyOf(x.t)));
    let n = 0;
    (items || []).forEach(it => {
      const t = String((it && (it.text != null ? it.text : it.t)) || '').trim().slice(0, 160); if (!t) return;
      const k = keyOf(t); if (have.has(k)) return; have.add(k);
      const kind = KINDS[it.kind || it.k] ? (it.kind || it.k) : 'other';
      const due = /^\d{4}-\d{2}-\d{2}$/.test(it.due || '') ? it.due : '';
      list.push({ id: newId(), t, k: kind, due, done: false, src: (opts && opts.src) || 'manual', at: new Date().toISOString() });
      n++;
    });
    if (n) write(list);
    return n;
  }

  function mount() {
    const root = $('crqRoot'); if (!root || root.__crq) return !!root;
    root.__crq = true;
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    root.addEventListener('keydown', onKey);
    render(true);
    return true;
  }
  function init() { if (!mount()) setTimeout(init, 400); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  // 新規作成・案件の切り替えで隠し入力が書き換わったときに追う（同じ値なら何もしない）
  setInterval(() => { if (!document.hidden) render(false); }, 1500);

  window.crqSync = () => { addOpen = false; render(true); };
  window.crqAdd = add;
  window.crqList = read;
  window.crqKinds = KINDS;
})();
