/* old-quote-import.js — 📄 旧フォーマットの見積書（以前の書式で作った自社の御見積書・PDF／写真）を AI で読み、新しい見積に移す（2026-12）
 *
 * 流れ：
 *   ① 新しい見積を作る画面の「📄 旧フォーマットの見積書から作成」（new-quote-chooser.js の data-nq="oldpdf"）
 *      → 空の見積を開く → ai-ocr.js の画面（aiOcrOpen('', {target:'oldquote'})）で PDF を開き、黒く塗ってから送る
 *   ② AI（Edge Function ai-ocr の readOldQuote）が「頭書き・ルートと貨物・料金の明細・リマーク」を返す
 *   ③ この画面（#oqModal）で頭書きを確かめる。お客様名は黒く塗って送るので、ここでマスターから選び直す
 *   ④［見積に入れて明細を確かめる］＝頭書きを欄へ・ルートと貨物は route-ai.js の routeAiApply（同じ形）・案件タグ「旧フォーマット取込」を付ける
 *      → 明細はいつものメール取込の確認画面へ（料金の名前のゆれは取込のルール・マスターの別名でそろう）。「単価を売値として取り込む」を入れておく
 *   書いた人ごとに書き方がばらばらでも、AI が中身で判断する。自信のない行は「読みにくい行」に出し、入れない。
 *   📝 読み方［料金も読む｜依頼の中身だけ］（ai-ocr.js の #aoOqMode・端末に覚える）：依頼の中身だけは AI が料金を読まず（noRates・Sonnet）、
 *      明細の確認画面を出さずに入れる。札「料金なし」も足し、リマークは社内メモへ。
 * 保存は今までの見積と同じ（列・SQL は増やさない）。札は案件タグ（#qf-tags-data）なので、ダッシュボードのタグで絞り込める。
 * 試験は scripts/design-tests/old-quote-import-test.js */
(function () {
  'use strict';
  const TAG = '旧フォーマット取込';
  const TAG_BRIEF = '料金なし';   // 📝 依頼の中身だけ読んだ見積（料金を読んでいない）に足す札
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t, ms) => { if (window.quoteShowToast) window.quoteShowToast(m, t || 'info', ms); };
  let st = null;   // { quote, usage }

  const INCO_DIR = { export: '輸出', import: '輸入', export_import: '輸出→再輸入', import_export: '輸入→再輸出' };
  const MODE_TXT = { fcl: '海上 FCL', lcl: '海上 LCL', roro: 'RORO', conv: '在来船', air: '航空', domestic: '国内' };

  // ---------- 入口 ----------
  // 新しい見積を作ってから、黒塗りの画面を開く（fromNew＝new-quote-chooser.js がすでに空の見積を開いたとき）
  function start(opts) {
    if (typeof window.aiOcrOpen !== 'function') { toast('⚠️ 読み取りの部品が読み込まれていません。ページを読み込み直してください', 'warn'); return; }
    if (!(opts && opts.fromNew) && typeof window.qpNewQuote === 'function') window.qpNewQuote();
    // 旧見積の読み取りルール（チーム共有）を読んでから開く。ルールは AI にも渡す（読めなくても読み取りはできる）
    const go = (hints) => window.aiOcrOpen('', { target: 'oldquote', onResult: review, hints });
    const load = typeof window.eiLoadOqRules === 'function' ? Promise.resolve(window.eiLoadOqRules()).catch(() => null) : Promise.resolve(null);
    setTimeout(() => load.then(() => go(typeof window.eiOqHints === 'function' ? window.eiOqHints() : null)), 60);
  }

  // ---------- ③ 頭書きを確かめる ----------
  function ensureModal() {
    if ($('oqModal')) return;
    const m = document.createElement('div');
    m.id = 'oqModal'; m.className = 'ra-overlay oq-overlay'; m.hidden = true;
    m.innerHTML = '<div class="ra-box oq-box" role="dialog" aria-modal="true" aria-labelledby="oqTitle">' +
      '<div class="ra-head"><b id="oqTitle">📄 旧フォーマットの見積書から読んだ内容</b><button type="button" class="ra-x" data-oq="close" aria-label="閉じる">✕</button></div>' +
      '<div class="ra-body" id="oqBody"></div>' +
      '<div class="ra-foot"><button type="button" class="ra-btn" data-oq="close">やめる</button><span class="ra-sp"></span>' +
      '<button type="button" class="ra-btn ra-pri" data-oq="apply" id="oqApply">見積に入れて明細を確かめる ›</button></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', (e) => {
      const b = e.target.closest('[data-oq]'); if (!b) return;
      if (b.dataset.oq === 'close') close();
      else if (b.dataset.oq === 'apply') apply();
    });
  }
  function close() { const m = $('oqModal'); if (m) m.hidden = true; document.body.classList.remove('oq-open'); }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const m = $('oqModal'); if (!m || m.hidden) return;
    if (document.querySelector('.confirm-overlay:not([hidden]), .ui-confirm-overlay')) return;
    close();
  });

  // ルートと貨物：入る項目を文にする（入れるのは routeAiApply＝依頼の文から読むときと同じ入れ方）
  function routeLines(r) {
    r = r || {};
    const out = [];
    const add = (k, v) => { if (v) out.push([k, v]); };
    add('貿易条件', [r.incoterms, r.incotermsPlace].filter(Boolean).join(' '));
    add('輸出入', INCO_DIR[r.direction] || '');
    add('輸送モード', MODE_TXT[r.mode] || '');
    add('積み港（POL）', r.pol); add('経由地', r.via); add('揚げ港（POD）', r.pod); add('キャリア', r.carrier);
    add('集荷地', (r.pickups || []).map((p) => p.place).filter(Boolean).join('・'));
    add('配送先', (r.deliveries || []).map((p) => p.place).filter(Boolean).join('・'));
    add('貨物名', r.cargo); add('HS コード', r.hs);
    add('コンテナ', (r.containers || []).map((c) => c.type + '×' + c.count).join('・'));
    const t = r.totals || {};
    add('物量', [t.pieces && t.pieces + ' 個', t.kg && t.kg + ' kg', t.cbm && t.cbm + ' CBM'].filter(Boolean).join('・'));
    return out;
  }
  function field(id, label, val, attrs) {
    return '<label class="oq-f"><span>' + label + '</span><input id="' + id + '" value="' + esc(val || '') + '" ' + (attrs || 'type="text"') + '></label>';
  }
  function review(res) {
    st = { quote: (res && res.quote) || {}, usage: res && res.usage, brief: !!(res && res.brief) };
    const q = st.quote, h = q.head || {};
    ensureModal();
    const rl = routeLines(q.route);
    const rows = q.rows || [], pats = [...new Set(rows.map((x) => x.pattern).filter(Boolean))];
    const noCcy = rows.filter((x) => !x.ccy).length;
    $('oqBody').innerHTML =
      '<p class="ra-desc">AI が読んだ見積書の頭書きです。<b>直してから</b>入れてください。お客様名は黒く塗って送ったため、ここで選び直します（マスターから選べます）。' +
        '<span class="ai-safe-note">AI の読み取りはまちがえることがあります。元の見積書と見比べてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></span></p>' +
      '<div class="oq-grid">' +
        field('oqCustomer', 'お客様', h.customer, 'type="text" list="custSuggestions" autocomplete="off" placeholder="会社名を選ぶ・入れる"') +
        field('oqPerson', 'ご担当者', h.person, 'type="text" autocomplete="off" placeholder="（任意）"') +
        field('oqRef', '見積番号', h.refNo) +
        field('oqSubject', '案件名（件名）', h.subject, 'type="text" maxlength="80"') +
        field('oqDate', '見積日（依頼受信日にも入ります）', h.date, 'type="date"') +
        field('oqValid', '有効期限', h.validUntil, 'type="date"') +
      '</div>' +
      (rl.length ? '<div class="oq-sec"><b>🧭 ルート・貨物</b>（そのまま入ります。あとで直せます）<dl class="oq-route">' + rl.map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>').join('') + '</dl></div>' : '') +
      (st.brief
        ? '<div class="oq-sec"><b>📝 依頼の中身だけ読みました</b>（料金の表は読んでいません）' + (q.remarks && q.remarks.length ? '・リマーク ' + q.remarks.length + ' 件（社内メモに入ります）' : '') +
          '<p class="oq-hint">明細の確認画面は出さずに、このまま見積に入れます。札「' + TAG_BRIEF + '」も付きます。</p></div>'
        : '<div class="oq-sec"><b>💴 料金の明細 ' + rows.length + ' 行</b>' + (pats.length ? '（案：' + pats.map(esc).join('・') + '）' : '') + (q.remarks && q.remarks.length ? '・リマーク ' + q.remarks.length + ' 件' : '') +
        '<p class="oq-hint">次の画面（いつもの取込の確認画面）で、品名・単位・通貨を確かめてから挿入します。料金の名前の書き方の違いは、取込のルールとマスターの別名でそろえます。' + (noCcy ? '<br>⚠ 通貨が書いていない行が ' + noCcy + ' 行あります（次の画面で通貨を選んでください）。' : '') + '</p>' +
        '<label class="oq-ck"><input type="checkbox" id="oqSell" checked><span>💰 単価を<b>売値</b>として入れる（見積書の単価はお客様への請求額のため。仕入はあとで行ごとに入れると利益が出ます）</span></label></div>') +
      ((q.unreadable || []).length ? '<div class="ra-note is-warn"><b>読みにくかった行（入れていません）</b><ul>' + q.unreadable.map((u) => '<li>' + esc(u) + '</li>').join('') + '</ul></div>' : '') +
      ((q.route && q.route.unclear || []).length ? '<div class="ra-note is-warn"><b>確かめてください</b><ul>' + q.route.unclear.map((u) => '<li>' + esc(u) + '</li>').join('') + '</ul></div>' : '') +
      '<div class="ra-note">🏷️ この見積には案件タグ「' + TAG + '」' + (st.brief ? '「' + TAG_BRIEF + '」' : '') + 'が付きます（ダッシュボードのタグで絞り込めます）。受注・失注などの結果は、入れたあとでステータスを選んでください。</div>' +
      (st.usage && typeof window.aiUsageText === 'function' ? '<div class="ra-cost">' + esc(window.aiUsageText(st.usage)) + '</div>' : '');
    $('oqApply').textContent = st.brief ? '見積に入れる ›' : '見積に入れて明細を確かめる ›';
    $('oqModal').hidden = false;
    document.body.classList.add('oq-open');
    const c = $('oqCustomer'); if (c && !c.value && !window.matchMedia('(pointer: coarse)').matches) c.focus();
  }

  // ---------- ④ 見積に入れる ----------
  function fire(el) { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
  function setVal(id, v) { const el = $(id); if (!el || v == null) return false; v = String(v).trim(); if (!v || el.value === v) return false; el.value = v; fire(el); return true; }
  function addTag(tags) {
    const el = $('qf-tags-data'); if (!el) return;
    let a = []; try { a = JSON.parse(el.value || '[]'); } catch (_) { a = []; }
    if (!Array.isArray(a)) a = [];
    const add = (tags || [TAG]).filter((t) => !a.includes(t));
    if (!add.length) return;
    a.push(...add); el.value = JSON.stringify(a); fire(el);
    if (typeof window.qfRenderTagChips === 'function') try { window.qfRenderTagChips(); } catch (_) {}
  }
  // 明細の文（メール取込の確認画面が読む形：列は Tab・案は 《案の名前》 の行で区切る・リマークは【リマーク】の下）
  function rowsText(q) {
    const lines = ['項目\t数量\t単位\t通貨\t単価\t金額\t備考'];
    let cur = '';
    (q.rows || []).forEach((x) => {
      const p = String(x.pattern || '').trim();
      if (p && p !== cur) { lines.push('《' + p + '》'); cur = p; }
      let price = x.price, amount = x.amount, note = x.note;
      if (x.basis === 'at_cost' && !price && !amount) price = '実費';
      else if (x.basis === 'percent' && x.pct) { price = x.pct + '%' + (x.pctOf ? ' of ' + x.pctOf : ''); amount = ''; }
      if (x.ifRequired && !/必要時|発生時|都度|if\s+(?:required|any|necessary|applicable)|as\s+required/i.test(String(x.name || '') + ' ' + String(note || ''))) note = '必要時' + (note ? ' ' + note : '');
      lines.push([x.name, x.qty, x.unit, x.ccy, price, amount, note].map((v) => String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ')).join('\t'));
    });
    if ((q.remarks || []).length) { lines.push('', '【リマーク】'); q.remarks.forEach((t) => lines.push(t)); }
    return lines.join('\n');
  }
  function apply() {
    if (!st) return;
    if (typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode()) { toast('👁 閲覧中です。「編集を始める」を押してから入れてください', 'warn', 5000); return; }
    const q = st.quote, v = (id) => ($(id) ? $(id).value.trim() : '');
    const sell = !!($('oqSell') && $('oqSell').checked);
    // 頭書き
    setVal('qf-customer', v('oqCustomer'));
    setVal('qf-person', v('oqPerson'));
    setVal('qf-ref', v('oqRef'));
    setVal('qf-case-name', v('oqSubject'));
    setVal('qf-date', v('oqDate'));
    // 依頼受信日も見積書の発行日にそろえる（新しい見積を作ると今日が自動で入るため、上書きする・2026-12 ユーザーの依頼）
    if (v('oqDate') && setVal('qf-received', v('oqDate'))) { const b = $('ciAutoRecv'); if (b) b.hidden = true; }
    setVal('qf-valid-until', v('oqValid'));
    // ステータスは「提示済み」、初めて提示した日は見積書の発行日にする（もう出した見積のため・2026-12 ユーザーの依頼）。
    // 提示の版（履歴）は記録しない（明細を入れる前で、中身が空の版になるため）。下書き中のときだけ変える
    const fp = $('qf-first-presented');
    if (fp && !fp.value && v('oqDate')) { const d = new Date(v('oqDate') + 'T00:00:00'); if (!isNaN(d)) { fp.value = d.toISOString(); fire(fp); } }
    const sEl = $('qf-status');
    if (sEl && (!sEl.value || sEl.value === '下書き中')) {
      sEl.value = '提示済み'; sEl.dispatchEvent(new Event('change', { bubbles: true }));
      if (typeof window.updateQuoteStatusUI === 'function') try { window.updateQuoteStatusUI(); } catch (_) {}
    }
    // ルート・貨物（依頼の文から読むときと同じ入れ方。前提の文は社内メモへ「旧フォーマットの見積書から」として足す）
    const route = Object.assign({}, q.route || {}, { notes: [], requests: [], unclear: [] });
    if (typeof window.routeAiApply === 'function') try { window.routeAiApply(route, { quiet: true, by: 'ai' }); } catch (_) {}
    const notes = ((q.route && q.route.notes) || []).filter(Boolean);
    const rmk = st.brief ? (q.remarks || []).filter(Boolean) : [];   // 料金を読まないときは、リマークも社内メモへ（明細の確認画面を出さないため）
    const m = $('qf-memo');
    if ((notes.length || rmk.length) && m) { const add = (notes.length ? '【旧フォーマットの見積書から】\n' + notes.join('\n') : '') + (rmk.length ? (notes.length ? '\n' : '') + '【旧フォーマットの見積書のリマーク】\n' + rmk.join('\n') : ''); m.value = m.value.trim() ? m.value.replace(/\s+$/, '') + '\n' + add : add; fire(m); if (typeof window.qmfSync === 'function') try { window.qmfSync(); } catch (_) {} }
    addTag(st.brief ? [TAG, TAG_BRIEF] : [TAG]);
    if (typeof window.ciSync === 'function') try { window.ciSync(); } catch (_) {}   // 「⏱ 受信から…」の目安を消す（札を見て出さない）
    if (typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty();
    close();
    if (st.brief) { toast('📝 頭書き・ルート' + (rmk.length ? '・リマーク（社内メモ）' : '') + 'を入れました（料金は読んでいません）。中身を確かめてから保存してください', 'success', 6000); return; }
    // 明細はいつもの取込の確認画面へ
    if (!(q.rows || []).length) { toast('📄 頭書きとルートを入れました（料金の行は読めませんでした）。中身を確かめてから保存してください', 'success', 6000); return; }
    if (typeof window.eiOpenForOldQuote === 'function') { if (!window.eiOpenForOldQuote()) return; }   // 旧見積用の読み取りルール・✅❌・［🧠 覚える］つき
    else if (typeof window.openEmailImport === 'function') window.openEmailImport();
    else return;
    const t = $('eiText'); if (!t) return;
    t.value = rowsText(q);
    if (typeof window.eiSetSrcKind === 'function') window.eiSetSrcKind('ocr');
    if (typeof window.eiParse === 'function') window.eiParse();
    const sm = $('eiSellMode'); if (sm) sm.checked = sell;   // 解析し直すとオフに戻るので、読んだあとに入れる
    toast('📄 頭書き・ルートを入れました。明細 ' + q.rows.length + ' 行を確かめてから挿入してください', 'success', 7000);
  }

  window.oldQuoteImportOpen = start;
  window.oldQuoteReview = review;           // 試験・ほかの入口用：AI の結果（{quote}）から確かめる画面を出す
  window.oldQuoteRowsText = rowsText;       // 試験用
})();
