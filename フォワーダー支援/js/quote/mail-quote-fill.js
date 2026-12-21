// ============================================================
// 📨 見積の段階のメールから、見積の空いている欄へ自動で入れる（2026-12・ユーザー依頼
//    「貿易条件やサイズ情報などを拾い、自動で入れたい。料金は拾わない（取り込みに案内でオッケー）」）
//   ・受け口（Edge Function ops-mail-in）が、見積の段階の案件に届いたメールを AI で読み、ops_chat.ai に
//     { kind:'quote', q:{ incoterms, direction, mode, pol, pod, cargo, containers, packages, totals, requests … }, price, sum } を書く
//     （q の形は「依頼の文からルート・貨物を入れる」＝route-ai.js の読み取りと同じ）。料金・金額は読まない。
//   ・この画面は、見積を開いている（編集できる）あいだに、まだ入れていないメールを古い順に読み、
//     routeAiApply(q, { keepCurrent:true }) で「空いている欄だけ」入れる（人が入れた値は上書きしない）。
//   ・入れてよいメール＝送信元を確かめられた（OpsSender.whoIn(...).auto）お客様か自社の人のメールだけ。
//     サブコン・代理店のメール（相手の見積・回答）は入れない（料金は［📥 見積に取り込む］で人が入れる）。
//   ・入れたら画面の右上に「🤖 メールから N 項目を入れました［元に戻す］」。元に戻すと、そのメールはもう入れない。
//   ・料金の回答があるメール（ai.price）は「💴 料金の回答があります［📥 見積に取り込む］」でいつものメール取込へ。
//   ・記録は隠し項目 #qf-mail-fill（JSON・案件と一緒に保存・SQL 不要）：
//       { done:[メールの id], undo:[元に戻したメールの id], seen:[料金の案内を閉じた・取り込んだメールの id], log:[{mid, at, from, subj, items, n}] }
//   窓口：window.mqfCheck(force)／mqfStatus(target, mid)／mqfText(q)／mqfState()（試験用）
// ============================================================
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms); };
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const loadedId = () => (typeof window.cloudLoadedId === 'function' ? String(window.cloudLoadedId() || '') : '');
  const viewMode = () => typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode();
  // 入れてよい項目（料金・社内メモは入れない）
  const KEYS = ['inco', 'dir', 'mode', 'pol', 'via', 'pod', 'carrier', 'pickups', 'deliveries', 'cargo', 'hs', 'hazmat', 'cont', 'pack', 'req'];
  const REFRESH_MS = 60000, TICK_MS = 4000, KEEP = 300;
  const S = { id: '', rows: [], at: 0, busy: false, force: false, last: null, timer: 0 };

  // ---------- 記録（#qf-mail-fill） ----------
  function rec() {
    let o = {};
    try { o = JSON.parse(($('qf-mail-fill') || {}).value || '{}') || {}; } catch (_) { o = {}; }
    ['done', 'undo', 'seen', 'log'].forEach(k => { if (!Array.isArray(o[k])) o[k] = []; });
    return o;
  }
  function recSave(o) {
    const el = $('qf-mail-fill'); if (!el) return;
    o.done = o.done.slice(-KEEP); o.undo = o.undo.slice(-KEEP); o.seen = o.seen.slice(-KEEP); o.log = o.log.slice(-20);
    const v = JSON.stringify(o);
    if (el.value === v) return;
    el.value = v;
    if (typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty();
  }

  // ---------- 読んだ条件を短い文に（チャットの表示にも使う） ----------
  const DIR = { export: '輸出', import: '輸入', export_import: '輸出→輸入', import_export: '輸入→輸出' };
  const MODE = { fcl: 'FCL', lcl: 'LCL', roro: 'RORO', conv: '在来船', air: '航空', domestic: '国内' };
  const HAZ = { dg: '危険品', chill: '冷蔵', frozen: '冷凍', heavy: '重量物', other: '特殊貨物' };
  function qText(q) {
    q = q || {};
    const a = [];
    if (q.incoterms) a.push(q.incoterms + (q.incotermsPlace ? ' ' + q.incotermsPlace : ''));
    if (q.direction && DIR[q.direction]) a.push(DIR[q.direction]);
    if (q.mode && MODE[q.mode]) a.push(MODE[q.mode]);
    if (q.pol || q.pod) a.push((q.pol || '？') + (q.via ? '→' + q.via : '') + '→' + (q.pod || '？'));
    if (q.carrier) a.push(q.carrier);
    (q.containers || []).forEach(c => a.push(c.type + '×' + c.count));
    if (q.cargo) a.push(q.cargo);
    if (q.hs) a.push('HS ' + q.hs);
    if (q.hazmat && HAZ[q.hazmat]) a.push(HAZ[q.hazmat]);
    (q.packages || []).slice(0, 3).forEach(p => a.push((p.pkg || '荷姿') + (p.qty ? '×' + p.qty : '') + ([p.l, p.w, p.h].every(Boolean) ? '（' + p.l + '×' + p.w + '×' + p.h + 'cm）' : '')));
    const t = q.totals || {};
    if (t.kg) a.push(t.kg + 'kg');
    if (t.cbm) a.push(t.cbm + 'CBM');
    if ((q.pickups || []).length) a.push('集荷 ' + q.pickups.map(p => p.place).join('・'));
    if ((q.deliveries || []).length) a.push('配送 ' + q.deliveries.map(p => p.place).join('・'));
    (q.requests || []).forEach(r => a.push('依頼：' + r.text + (r.due ? '（' + r.due + '）' : '')));
    return a.join(' ／ ');
  }
  function qCount(q) {
    q = q || {};
    let n = 0;
    ['incoterms', 'direction', 'mode', 'pol', 'via', 'pod', 'carrier', 'cargo', 'hs'].forEach(k => { if (q[k]) n++; });
    if (q.hazmat && q.hazmat !== 'none') n++;
    const t = q.totals || {};
    return n + (q.pickups || []).length + (q.deliveries || []).length + (q.containers || []).length + (q.packages || []).length + (q.requests || []).length + (t.kg || t.cbm || t.pieces ? 1 : 0);
  }

  // ---------- だれのメールか（入れてよいか） ----------
  function who(row) {
    const ml = Object.assign({}, (row && row.mail) || {}, { body: (row && row.body) || '' });   // 本文は振込先の話の確かめに使う
    if (window.OpsSender && typeof window.OpsSender.whoIn === 'function') {
      try {
        const w = window.OpsSender.whoIn(ml, row.target) || {};
        const mine = w.role === 'team' || w.role === 'teamdom';
        return { auto: !!w.auto, ok: !!w.auto && (mine || w.field === 'customer'), mine, field: w.field || '', name: w.company || w.person || ml.name || ml.from || '' };
      } catch (_) { /* 下へ */ }
    }
    return { auto: ml.known !== false, ok: false, mine: false, field: '', name: ml.name || ml.from || '' };
  }
  // チャットの表示用：このメールを見積へ入れたか（'done'＝入れた／'undo'＝元に戻した／'none'＝入れるものが無かった・空欄が無かった／
  //   'skip'＝お客様・自社のメールでない／'hold'＝送信元を確かめられない／'wait'＝見積を開くと入る／''＝分からない）
  function status(target, mid) {
    const m = /^q:([^:]+)$/.exec(String(target || '')); if (!m) return '';
    const row = S.rows.find(r => r.id === mid);
    const o = m[1] === S.id ? rec() : null;
    if (o) {
      if (o.undo.includes(mid)) return 'undo';
      const lg = o.log.find(x => x.mid === mid);
      if (lg) return lg.n ? 'done' : 'none';
      if (o.done.includes(mid)) return 'none';
    }
    if (row) { const w = who(row); if (!w.auto) return 'hold'; if (!w.ok) return 'skip'; }
    return 'wait';
  }

  // ---------- メールを読み込む ----------
  async function load(id) {
    const c = client(); if (!c || !id) return [];
    const { data, error } = await c.from('ops_chat').select('id,target,kind,body,mail,ai,created_at').eq('target', 'q:' + id).eq('kind', 'mail')
      .order('created_at', { ascending: true }).limit(200);
    if (error) return null;
    return (data || []).filter(r => r.ai && r.ai.kind === 'quote');
  }

  // ---------- 見積へ入れる ----------
  function editorOn() {
    const tab = $('tab-quote-make');
    return !!(tab && tab.offsetParent !== null && !tab.classList.contains('qp-dash'));
  }
  function packingEmpty() {
    const m = typeof window.getCargoMetrics === 'function' ? (window.getCargoMetrics() || {}) : {};
    return !(m.packingCount > 0) && !(m.kg > 0) && !(m.cbm > 0);
  }
  function prep(q) {
    q = JSON.parse(JSON.stringify(q || {}));
    // 1 個の重さが無く、行の合計と個数があれば 1 個の重さに直す（荷姿の表は 1 個あたり）
    (q.packages || []).forEach(p => {
      if (!p.kgEach && p.kgTotal && parseFloat(p.qty) > 0) p.kgEach = String(Math.round(parseFloat(p.kgTotal) / parseFloat(p.qty) * 100) / 100);
    });
    return q;
  }
  // 総重量・総容積だけ書いてあるとき（荷姿の表に入れられない）は、社内メモに 1 行足す（同じ行があれば足さない）
  function totalsToMemo(q, out) {
    const t = q.totals || {};
    if ((q.packages || []).length || !(t.kg || t.cbm || t.pieces)) return;
    const line = '【メールから】' + [t.pieces ? '総個数 ' + t.pieces : '', t.kg ? '総重量 ' + t.kg + 'kg' : '', t.cbm ? '総容積 ' + t.cbm + 'CBM' : ''].filter(Boolean).join('・');
    const m = $('qf-memo'); if (!m || m.value.indexOf(line) >= 0) return;
    m.value = m.value.trim() ? m.value.replace(/\s+$/, '') + '\n' + line : line;
    m.dispatchEvent(new Event('input', { bubbles: true }));
    if (typeof window.qmfSync === 'function') try { window.qmfSync(); } catch (_) {}
    out.push('総重量・総容積（社内メモ）');
  }
  async function run() {
    if (S.busy) return;
    const id = loadedId();
    if (!id || !editorOn()) return;
    let fresh = false;
    if (id !== S.id) { S.id = id; S.rows = []; S.at = 0; hideBar(); fresh = true; }
    if (S.force || Date.now() - S.at > REFRESH_MS) {
      S.busy = true; S.force = false;
      try { const rows = await load(id); if (rows) { S.rows = rows; S.at = Date.now(); } } finally { S.busy = false; }
      if (loadedId() !== id) return;
      try { document.dispatchEvent(new CustomEvent('mqf:loaded', { detail: { id } })); } catch (_) {}
    }
    if (!fresh) fill(id);   // 開いた直後は、画面に案件を広げ終わるのを待つ（次の回で入れる）
    priceBar(id);
  }
  function fill(id) {
    if (viewMode() || typeof window.routeAiApply !== 'function') return 0;
    if (typeof window.cloudIsLockedByOther === 'function' && window.cloudIsLockedByOther(id)) return 0;
    const o = rec();
    const todo = S.rows.filter(r => !o.done.includes(r.id) && !o.undo.includes(r.id) && who(r).ok);
    if (!todo.length) return 0;
    const before = typeof window.gatherAllData === 'function' ? (function () { try { return window.gatherAllData(); } catch (_) { return null; } })() : null;
    let total = 0; const names = [], mids = [];
    todo.forEach(r => {
      const q = prep(r.ai.q), out = [];
      let n = 0;
      if (qCount(q)) {
        const only = packingEmpty() ? KEYS : KEYS.filter(k => k !== 'pack');
        try { n = window.routeAiApply(q, { keepCurrent: true, only, out, quiet: true, by: 'ai' }) || 0; } catch (_) { n = 0; }
        const before2 = out.length; totalsToMemo(q, out); if (out.length > before2) n++;
      }
      const ml = r.mail || {};
      o.done.push(r.id);
      o.log.push({ mid: r.id, at: new Date().toISOString(), from: who(r).name, subj: String(ml.subject || '').slice(0, 80), items: out.slice(0, 20), n });
      if (n) { total += n; out.forEach(x => { if (!names.includes(x)) names.push(x); }); mids.push(r.id); }
    });
    recSave(o);
    if (total) {
      S.last = { before, mids, names, n: total, id, after: snapKey() };
      showBar();
      try { document.dispatchEvent(new CustomEvent('mqf:filled', { detail: { id, n: total, mids } })); } catch (_) {}
    }
    return total;
  }
  // 入れた直後の見積の中身（記録の欄は除く）。［元に戻す］の前に比べ、ボタンでの変更（ステータス・行の追加や並べ替えなど）も
  //   見つける（文字の入力は下の touch で見ている。以前はボタンの変更まで巻き戻していた・2026-12 意地悪チェック）
  function snapKey() {
    if (typeof window.gatherAllData !== 'function') return '';
    try { const d = window.gatherAllData() || {}; const f = Object.assign({}, d.fields || {}); delete f['qf-mail-fill']; return JSON.stringify([f, d.rows || []]); } catch (_) { return ''; }
  }
  function undo() {
    const L = S.last; if (!L || L.id !== loadedId()) { hideBar(); return; }
    if (viewMode()) { toast('👁 閲覧中は変更できません', 'info', 2500); return; }
    if (L.after && snapKey() !== L.after) { L.stale = true; render(); toast('入れたあとにほかの所が変わったため、［元に戻す］は使えません（Ctrl+Z で戻せます）', 'warn', 5000); return; }
    const o = rec();
    if (L.before && typeof window._applyQuoteData === 'function') { try { window._applyQuoteData(L.before); } catch (_) {} }
    L.mids.forEach(mid => { if (!o.undo.includes(mid)) o.undo.push(mid); if (!o.done.includes(mid)) o.done.push(mid); });
    recSave(o);
    S.last = null; hideBar();
    toast('↶ メールから入れた項目を元に戻しました（このメールからは、もう自動では入れません）', 'info', 5000);
    try { document.dispatchEvent(new CustomEvent('mqf:filled', { detail: { id: L.id, n: 0, undo: true } })); } catch (_) {}
  }

  // ---------- 画面の帯 ----------
  function bar() {
    let b = $('mqfBar');
    if (!b) {
      b = document.createElement('div'); b.id = 'mqfBar'; b.className = 'mqf-bar'; b.hidden = true;
      b.setAttribute('role', 'status');
      b.addEventListener('click', e => {
        const a = e.target.closest('[data-mqf]'); if (!a) return;
        const k = a.dataset.mqf;
        if (k === 'undo') undo();
        else if (k === 'close') { S.last = null; hideBar(); }
        else if (k === 'imp') importPrice(a.dataset.id);
        else if (k === 'seen') { const o = rec(); if (!o.seen.includes(a.dataset.id)) o.seen.push(a.dataset.id); recSave(o); priceBar(loadedId()); }
      });
      const tab = $('tab-quote-make') || document.body;
      tab.appendChild(b);
    }
    return b;
  }
  function render() {
    const b = bar(), L = S.last, P = S.price || [];
    let h = '';
    if (L) {
      h += '<div class="mqf-row"><span class="mqf-t">🤖 メールから <b>' + L.n + '</b> 項目を入れました</span>' +
        '<small class="mqf-s">' + esc(L.names.slice(0, 6).join('・') + (L.names.length > 6 ? ' ほか' : '')) + '（空いている欄だけ・中身を確かめてから保存してください）</small>' +
        (L.stale ? '<small class="mqf-s">ほかの欄を直したため［元に戻す］は使えません（Ctrl+Z で戻せます）</small>' : '') +
        '<span class="mqf-acts">' + (L.stale ? '' : '<button type="button" class="mqf-btn" data-mqf="undo">元に戻す</button>') + '<button type="button" class="mqf-x" data-mqf="close" aria-label="閉じる">✕</button></span></div>';
    }
    P.slice(0, 3).forEach(r => {
      const ml = r.mail || {};
      h += '<div class="mqf-row is-price"><span class="mqf-t">💴 料金の回答があります</span><small class="mqf-s">' + esc((who(r).name || '') + (ml.subject ? '「' + String(ml.subject).slice(0, 40) + '」' : '')) + '（料金は自動では入れません）</small>' +
        '<span class="mqf-acts"><button type="button" class="mqf-btn is-pri" data-mqf="imp" data-id="' + esc(r.id) + '">📥 見積に取り込む</button><button type="button" class="mqf-x" data-mqf="seen" data-id="' + esc(r.id) + '" aria-label="この案内を閉じる">✕</button></span></div>';
    });
    if (P.length > 3) h += '<div class="mqf-more">ほか ' + (P.length - 3) + ' 通（案件チャットで見られます）</div>';
    b.innerHTML = h;
    b.hidden = !h;
  }
  function showBar() { render(); }
  function hideBar() { S.last = null; S.price = []; const b = $('mqfBar'); if (b) { b.hidden = true; b.innerHTML = ''; } }
  function priceBar(id) {
    if (id !== S.id) return;
    const o = rec();
    S.price = S.rows.filter(r => r.ai && r.ai.price && !o.seen.includes(r.id) && String(r.body || '').trim() && who(r).auto);
    render();
  }
  function importPrice(mid) {
    const r = S.rows.find(x => x.id === mid); if (!r || typeof window.eiOpenWithText !== 'function') return;
    if (viewMode()) { toast('👁 閲覧中です。「編集を始める」を押してから取り込んでください', 'warn', 5000); return; }
    const o = rec(); if (!o.seen.includes(mid)) o.seen.push(mid); recSave(o);
    const ml = r.mail || {}, w = who(r);
    const sv = (w.field === 'sv' || w.field === 'agent') && w.name ? w.name : '';
    priceBar(loadedId());
    window.eiOpenWithText((ml.subject ? '件名：' + ml.subject + '\n\n' : '') + String(r.body || ''), { sv });
  }

  // ---------- 動かすきっかけ ----------
  function check(force) { if (force) S.force = true; return run(); }
  function tick() { if (document.hidden) return; run(); }
  function init() {
    if (S.timer) return;
    S.timer = setInterval(tick, TICK_MS);
    document.addEventListener('ops:newmail', () => check(true));
    // 入れたあとに人がほかの欄を直したら、［元に戻す］（入れる前の状態へ丸ごと戻す）は使わせない（直した分まで消えるため）
    const touch = e => {
      if (!e.isTrusted || !S.last || S.last.stale) return;
      const t = e.target; if (!t || !t.closest || t.closest('#mqfBar') || !t.closest('#tab-quote-make')) return;
      S.last.stale = true; render();
    };
    document.addEventListener('input', touch, true);
    document.addEventListener('change', touch, true);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(false); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.mqfCheck = check;
  window.mqfStatus = status;
  window.mqfText = qText;
  window.mqfState = () => ({ id: S.id, rows: S.rows.length, last: S.last ? { n: S.last.n, names: S.last.names.slice(), mids: S.last.mids.slice() } : null, price: (S.price || []).map(r => r.id), rec: rec() });
})();
