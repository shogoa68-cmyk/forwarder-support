// ================================================================
//  計算ツール関連関数
//  依存: なし（スタンドアロン）
// ================================================================

// ================================================================
//  荷姿・段積みフィールドの注入（全 calc-multi-row へ動的追加）
// ================================================================

const PACKING_OPTIONS = [
  { v: '',                  l: '— 未指定 —' },
  { v: 'ダンボール',        l: '📦 ダンボール' },
  { v: '木箱',              l: '📦 木箱' },
  { v: '木枠（クレート）',  l: '📦 木枠（クレート）' },
  { v: 'パレット積み',      l: '🔲 パレット積み' },
  { v: 'ドラム缶',          l: '🛢 ドラム缶' },
  { v: '袋（バッグ）',      l: '👜 袋（バッグ）' },
  { v: '鋼材・コイル',      l: '🔩 鋼材・コイル' },
  { v: 'その他',            l: '✏️ その他（自由入力）' }
];

// セクション別に除外する荷姿（パレタイズに不適切なもの等）
const PACKING_EXCLUDE_BY_SECTION = {
  // パレタイズ：パレット上にパレットは積まない
  pal: ['パレット積み']
};

function _buildPackingFieldHtml(section) {
  const excluded = new Set(PACKING_EXCLUDE_BY_SECTION[section] || []);
  const opts = PACKING_OPTIONS.filter(o => !excluded.has(o.v));
  return '<div class="calc-field" data-aux="packing">'
    + '<span class="calc-label">荷姿</span>'
    + '<select class="calc-select" data-key="packing" onchange="onPackingChange(this)">'
    +   opts.map(o => `<option value="${o.v}">${o.l}</option>`).join('')
    + '</select>'
    + '<input type="text" class="calc-input calc-packing-other-input" data-key="packing-other"'
    +   ' placeholder="荷姿を入力" style="display:none;margin-top:4px;width:130px;">'
    + '</div>';
}

// 荷姿セレクト変更時：「その他」なら自由入力欄を表示
function onPackingChange(sel) {
  const wrap = sel.closest('.calc-field');
  const txt = wrap?.querySelector('[data-key="packing-other"]');
  if (!txt) return;
  if (sel.value === 'その他') {
    txt.style.display = '';
    txt.focus();
  } else {
    txt.style.display = 'none';
    txt.value = '';
  }
}

function _buildStackFieldHtml() {
  return '<div class="calc-field" data-aux="stack">'
    + '<span class="calc-label">段積み</span>'
    + '<select class="calc-select" data-key="stack">'
    +   '<option value="ok">⬆ 可</option>'
    +   '<option value="ng">⛔ 不可</option>'
    + '</select>'
    + '</div>';
}

function _getSectionPrefix(row) {
  const wrap = row.closest('[id$="-rows-wrap"]');
  if (!wrap) return '';
  return wrap.id.replace('-rows-wrap', '');
}

function injectAuxCalcFields(row) {
  if (!row || row.dataset._auxInjected === '1') return;
  if (row.querySelector('[data-key="packing"]')) { row.dataset._auxInjected = '1'; return; }
  const anchor = row.querySelector('[data-key="qty"], [data-key="total"]')?.closest('.calc-field');
  if (!anchor) return;
  const section = _getSectionPrefix(row);
  const tmp = document.createElement('div');
  tmp.innerHTML = _buildPackingFieldHtml(section) + _buildStackFieldHtml();
  while (tmp.firstChild) anchor.parentNode.insertBefore(tmp.firstChild, anchor);
  row.dataset._auxInjected = '1';
}

function injectAllAuxCalcFields() {
  document.querySelectorAll('.calc-multi-row').forEach(injectAuxCalcFields);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectAllAuxCalcFields);
  } else {
    injectAllAuxCalcFields();
  }
}

// 行から荷姿・段積み・寸法ラベルを取得
function getRowMeta(row, unit) {
  const packingSel = row.querySelector('[data-key="packing"]')?.value || '';
  const otherTxt   = row.querySelector('[data-key="packing-other"]')?.value?.trim() || '';
  let packing = packingSel;
  if (packingSel === 'その他') {
    packing = otherTxt ? `その他：${otherTxt}` : 'その他';
  }
  // 荷姿は結果の HTML（入力の控え・行の見出し）にそのまま入るので、< や & を文字として扱う（「木箱<大>」が消えないように）
  packing = _escCalc(packing);
  const stack = row.querySelector('[data-key="stack"]')?.value || 'ok';
  return { packing, stack, stackLabel: stack === 'ng' ? '段積み不可' : '段積み可' };
}

// 文字を HTML にそのまま入れるときの記号の置き換え（< > & " '）
function _escCalc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 単位変換係数を取得（選択された unit から target unit への倍率）
// 例：選択=cm, target=mm → 10　／　選択=in, target=cm → 2.54
const _UNIT_TO_MM = { cm: 10, mm: 1, in: 25.4, m: 1000 };
function getUnitConversion(selectId, targetUnit) {
  const unit = document.getElementById(selectId)?.value || targetUnit;
  const from = _UNIT_TO_MM[unit];
  const to   = _UNIT_TO_MM[targetUnit];
  if (!from || !to) return { unit: targetUnit, factor: 1 };
  return { unit, factor: from / to };
}

// 寸法として使えない値（空・NaN・0・負数）が1つでもあれば true。負の CBM/CW や 0 割りを防ぐ
function _badDims(a, b, c) { return [a, b, c].some(v => !(v > 0)); }
// 何か入力がある行か（空の行は黙って飛ばしてよいが、入力のある行を外したときは知らせる）
function _rowHasInput(row) {
  return ['l', 'w', 'h', 'weight'].some(k => String(row.querySelector('[data-key="' + k + '"]')?.value ?? '').trim() !== '');
}
// 寸法・重量が足りない（または 0・マイナス）ため計算から外した行を知らせる（合計が黙って少なくならないように）
function _warnSkipped(list) {
  if (!list || !list.length) return;
  quoteShowToast('⚠️ 行' + list.join('・') + ' は寸法・重量が足りない（または 0・マイナス）ため、合計に入れていません', 'warning', 6000);
}
// 個数の読み取り：空・0・負数は 1 個扱い
function _qtyOr1(v) { const n = parseInt(v, 10); return n > 0 ? n : 1; }

// 結果表示用の入力情報サマリー文字列（例：60×40×30cm / 5kg / ダンボール / 段積み可 × 10個）
function formatRowInputSummary(parts) {
  return parts.filter(Boolean).join(' / ');
}

// 単品モード用の「入力情報」エコーブロック
function renderInputEcho(text) {
  return '<div class="calc-input-echo">📥 入力：' + text + '</div>';
}

// ================================================================
//  計算結果ヘルパー
// ================================================================

function appendCalcResult(id, html, summary, opts) {
  opts = opts || {};
  const container = document.getElementById(id);
  container.style.display = 'block';
  const n = container.querySelectorAll('.calc-history-entry').length + 1;
  const entry = document.createElement('div');
  entry.className = 'calc-history-entry';
  const pdfBtn = opts.pdfTitle
    ? `<button class="btn-pdf-result" data-pdf-title="${opts.pdfTitle}" onclick="exportCalcResultPdf(this)" title="PDFとして出力（印刷プレビューから保存）">📄 PDF出力</button>`
    : '';
  entry.innerHTML = `<div class="calc-history-header">
      <span class="calc-history-num">#${n}</span>
      <span class="calc-history-summary">${summary||''}</span>
      <button class="btn-copy-result" onclick="copyCalcResult(this)" title="整形テキストをコピー">📋 コピー</button>
      <button class="btn-send-to-quote" onclick="sendCalcResultToQuote(this)" title="いま開いている見積の「社内メモ」へ追記（お客様向けの見積書・メールには出ません）">📝 見積もりへ</button>
      ${pdfBtn}
      <button class="calc-history-close" onclick="const e=this.closest('.calc-history-entry'),c=e.parentElement;if(e._van3dCleanup)e._van3dCleanup();e.remove();if(!c.querySelector('.calc-history-entry'))c.style.display='none'">×</button>
    </div>${html}`;
  container.insertBefore(entry, container.firstChild);
}
function clearCalcResult(id) {
  const el = document.getElementById(id);
  el.innerHTML = ''; el.style.display = 'none';
}

// 計算結果エントリから整形テキストを生成（copyCalcResult と sendCalcResultToQuote で共有）
function formatCalcResultAsText(entry) {
  const num     = entry.querySelector('.calc-history-num')?.textContent?.trim() || '';
  const summary = entry.querySelector('.calc-history-summary')?.textContent?.trim() || '';
  const lines   = [`【計算結果 ${num}】`];
  if (summary) lines.push(`入力: ${summary}`);
  // 入力情報エコー（単品モード）— summary と重複しない場合のみ追加
  entry.querySelectorAll('.calc-input-echo').forEach(el => {
    const t = el.textContent.trim().replace(/^📥\s*入力：?\s*/, '');
    if (t && t !== summary) lines.push(`入力: ${t}`);
  });
  // 複数行モードの行ラベル＋直後の calc-item ペアを構造化して並べる
  const rowLabels = entry.querySelectorAll('.calc-row-label');
  if (rowLabels.length > 0) {
    rowLabels.forEach(rl => {
      lines.push(`▼ ${rl.textContent.trim()}`);
      // 同じ親内の calc-item を子要素として収集
      const container = rl.parentElement;
      if (container) {
        container.querySelectorAll('.calc-item').forEach(item => {
          const lbl = item.querySelector('.calc-item-label')?.textContent?.trim();
          const val = item.querySelector('.calc-item-value')?.textContent?.trim();
          if (lbl && val) lines.push(`　・${lbl}: ${val}`);
        });
      }
    });
    // 合計行（calc-row-label の親に含まれない最終 calc-item）も拾う
    const seen = new Set();
    entry.querySelectorAll('.calc-row-label').forEach(rl => {
      rl.parentElement?.querySelectorAll('.calc-item').forEach(i => seen.add(i));
    });
    entry.querySelectorAll('.calc-item').forEach(item => {
      if (seen.has(item)) return;
      const lbl = item.querySelector('.calc-item-label')?.textContent?.trim();
      const val = item.querySelector('.calc-item-value')?.textContent?.trim();
      if (lbl && val) lines.push(`・${lbl}: ${val}`);
    });
  } else {
    // 単品モード：従来通り全 calc-item を順に
    entry.querySelectorAll('.calc-item').forEach(item => {
      const lbl = item.querySelector('.calc-item-label')?.textContent?.trim();
      const val = item.querySelector('.calc-item-value')?.textContent?.trim();
      if (lbl && val) lines.push(`・${lbl}: ${val}`);
    });
  }
  // テーブル形式（保険料・関税計算など）
  entry.querySelectorAll('tr').forEach(tr => {
    const tds = tr.querySelectorAll('td');
    if (tds.length >= 2) {
      const lbl = tds[0]?.textContent?.trim();
      const val = tds[1]?.textContent?.trim();
      if (lbl && val) lines.push(`・${lbl}: ${val}`);
    }
  });
  return lines.join('\n');
}

function copyCalcResult(btn) {
  const entry = btn.closest('.calc-history-entry');
  const text = formatCalcResultAsText(entry);
  const orig = btn.textContent;
  navigator.clipboard.writeText(text).then(() => {
    btn.textContent = '✅ コピー完了';
    btn.style.cssText += 'border-color:#5a8a52;color:#3a5c36;';
    setTimeout(() => { btn.textContent = orig; btn.style.borderColor = ''; btn.style.color = ''; }, 1800);
  }).catch(() => {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
    btn.textContent = '✅ コピー完了';
    setTimeout(() => { btn.textContent = orig; }, 1800);
  });
}

// 計算結果を、いま開いている見積の「社内メモ」へ追記する（お客様向けの見積書・メールには出ない）。
// 以前は「全体リマーク（条件・免責事項）」へ入れていたが、そこは御見積書・メール本文に出るため社内向けの計算メモが混ざっていた。
// また見積を開いていない（ダッシュボード表示中）と、どの見積に入ったか見えず、あとで別の見積を開くと消えていた。
// いまは：見積を開いていなければ入れずに知らせる／開いていれば、入れる先（見積番号・お客様名）を確かめてから入れる。
function _calcOpenQuoteLabel() {
  const v = id => (document.getElementById(id)?.value || '').trim();
  const parts = [v('qf-ref'), v('qf-customer')].filter(Boolean);
  if (v('qf-case-name')) parts.push(v('qf-case-name'));
  return parts.join(' ・ ');
}
function _calcQuoteIsOpen() {
  const tab = document.getElementById('tab-quote-make');
  return !!(window.__quoteInitialized && tab && !tab.classList.contains('qp-dash') && document.getElementById('qf-memo'));
}
async function sendCalcResultToQuote(btn) {
  const entry = btn.closest('.calc-history-entry');
  const text  = formatCalcResultAsText(entry);
  const toast = (m, t, d) => { if (typeof quoteShowToast === 'function') quoteShowToast(m, t, d); };

  if (!_calcQuoteIsOpen()) {
    toast('⚠️ 開いている見積がありません。見積もりタブで見積を開くか新しく作ってから、もう一度［見積もりへ］を押してください', 'warning', 7000);
    return false;
  }
  if (typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode()) {
    toast('⚠️ 開いている見積は閲覧中のため入れられません。見積もりタブで「編集を始める」を押してから使ってください', 'warning', 6000);
    return false;
  }
  const memo  = document.getElementById('qf-memo');
  const label = _calcOpenQuoteLabel() || '番号・お客様名がまだ無い見積';
  if (typeof window.uiConfirm === 'function') {
    const lines = ['入れる先：' + label, '社内メモはお客様向けの見積書・メールには出ません。'];
    if (!memo.value.trim() && !(document.getElementById('qf-case-name')?.value || '').trim()) {
      lines.push('案件名が空のため、社内メモの 1 行目「' + text.split('\n')[0] + '」が一覧の案件名になります。');
    }
    const ok = await window.uiConfirm({ title: '計算結果をこの見積の社内メモに入れますか？', lines, okLabel: '社内メモに入れる' });
    if (!ok) return false;
  }

  // 社内メモの末尾へ追記（既存の内容を残し、空行区切り）
  const cur = memo.value.replace(/\s+$/, '');
  memo.value = cur + (cur ? '\n\n' : '') + text;
  memo.dispatchEvent(new Event('input', { bubbles: true }));
  memo.dispatchEvent(new Event('change', { bubbles: true }));
  if (typeof window.qmfSync === 'function') { try { window.qmfSync(); } catch (e) {} }
  if (typeof window.cloudMarkDirty === 'function') { try { window.cloudMarkDirty(); } catch (e) {} }

  // 見積もりタブへ移り、社内メモの付箋を開いて光らせる（ダッシュボードには戻さない）
  const quoteCatBtn = document.querySelector('.cat-btn[aria-controls="tab-quote-make"]');
  if (quoteCatBtn && typeof switchCategory === 'function') switchCategory('quote', quoteCatBtn);
  const fl = document.getElementById('qfMemoFloat');
  if (fl && fl.hasAttribute('hidden') && typeof window.toggleMemoFloat === 'function') { try { window.toggleMemoFloat(); } catch (e) {} }
  const shown = (fl && !fl.hasAttribute('hidden')) ? fl : memo;
  shown.classList.add('flash-reflect');
  setTimeout(() => shown.classList.remove('flash-reflect'), 1200);

  const orig = btn.textContent;
  btn.textContent = '✅ 入れました';
  btn.style.cssText += 'border-color:#5a8a52;color:#3a5c36;';
  setTimeout(() => { btn.textContent = orig; btn.style.borderColor = ''; btn.style.color = ''; }, 1800);
  toast('📝 「' + label + '」の社内メモに計算結果を入れました（お客様向けには出ません）', 'success', 5000);
  return true;
}

// ================================================================
//  計算結果 PDF出力（パレタイズ・バンニング。3Dプレビューがあるツールのみ）
//  既存の御見積書PDF（quote-pdf.js）と同じ方式：専用オーバーレイを印刷対象に
//  限定するprint CSSを敷き、window.print()でブラウザの「PDFとして保存」に委ねる
//  （新規ライブラリを追加しない、このアプリの既定方針に合わせている）
// ================================================================
function exportCalcResultPdf(btn) {
  const entry = btn.closest('.calc-history-entry');
  if (!entry) return;
  const pdfTitle = btn.dataset.pdfTitle || '計算結果';
  const summary  = entry.querySelector('.calc-history-summary')?.textContent?.trim() || '';

  // 複製後のcanvasは描画内容を保持しないため、必ずライブ側のcanvasから先にPNGを取り込む
  const shotsByHostId = new Map();
  entry.querySelectorAll('[id^="van3d-host-"]').forEach(host => {
    const canvas = host.querySelector('.van3d-canvas');
    if (!canvas) return;
    try { shotsByHostId.set(host.id, canvas.toDataURL('image/png')); } catch (e) { /* WebGL未対応環境等は無視 */ }
  });

  const clone = entry.cloneNode(true);
  clone.querySelector('.calc-history-header')?.remove();
  clone.querySelectorAll('[id^="van3d-host-"]').forEach(host => {
    const dataUrl    = shotsByHostId.get(host.id);
    const legendHtml = host.querySelector('.van3d-legend')?.outerHTML || '';
    const statsText  = host.querySelector('.van3d-stats')?.textContent?.trim() || '';
    const imgHtml = dataUrl
      ? `<img src="${dataUrl}" style="max-width:100%;border:1px solid #d8c8ae;border-radius:6px;">`
      : `<p style="font-size:12px;color:#a08a60;">（3Dプレビューはこの環境では生成できませんでした）</p>`;
    host.outerHTML = `${legendHtml}<div style="margin:8px 0;">${imgHtml}</div><div style="font-size:12px;color:#718096;">${statsText}</div>`;
  });

  _openCalcPdfOverlay(pdfTitle, summary, clone.innerHTML);
}

function _openCalcPdfOverlay(title, summary, bodyHtml) {
  let overlay = document.getElementById('calcPdfOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'calcPdfOverlay';
    overlay.innerHTML = `
      <div class="cpd-shell">
        <div class="cpd-stage"><div class="cpd-doc" id="cpdDoc"></div></div>
        <aside class="cpd-panel">
          <div class="cpd-panel-head">
            <div class="cpd-panel-h">📄 PDF出力</div>
          </div>
          <div class="cpd-panel-body">
            <div class="cpd-fg">
              <label for="cpdTitle">ファイル名</label>
              <div class="cpd-inp"><input type="text" id="cpdTitle"><span class="cpd-ext">.pdf</span></div>
            </div>
          </div>
          <div class="cpd-panel-foot">
            <button type="button" class="cpd-btn-print" id="cpdPrint">🖨️ PDF出力（印刷）</button>
            <button type="button" class="cpd-btn-ghost" id="cpdClose">閉じる</button>
          </div>
        </aside>
      </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', e => { if (e.target === overlay) _closeCalcPdfOverlay(); });
    overlay.querySelector('#cpdClose').addEventListener('click', _closeCalcPdfOverlay);
    overlay.querySelector('#cpdPrint').addEventListener('click', _printCalcPdf);
  }
  const now = new Date();
  const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const titleIn = overlay.querySelector('#cpdTitle');
  if (titleIn) titleIn.value = `${title}_${dateStr}`;
  overlay.querySelector('#cpdDoc').innerHTML =
    `<div class="cpd-doc-title">${title}</div>
     <div class="cpd-doc-date">${new Date().toLocaleString('ja-JP')} 出力</div>
     ${summary ? `<div class="cpd-doc-summary">${summary}</div>` : ''}
     ${bodyHtml}`;
  overlay.classList.add('open');
}

function _closeCalcPdfOverlay() {
  document.getElementById('calcPdfOverlay')?.classList.remove('open');
}

function _printCalcPdf() {
  const titleIn = document.getElementById('cpdTitle');
  const customTitle = titleIn ? titleIn.value.trim() : '';
  const prevTitle = document.title;
  if (customTitle) document.title = customTitle;
  document.body.classList.add('cpd-print-mode');
  window.print(); // 同期的：ダイアログを閉じるまでここでブロック
  document.title = prevTitle;
  setTimeout(() => { document.body.classList.remove('cpd-print-mode'); }, 300);
}

// 見積もりタブ「貨物情報」の荷姿・貨物明細（cond-packing-data）から、
// 寸法（長さ/幅/高さ/重量）が入力済みの行だけを抽出する。単位は常に cm。
// バンニング・パレタイズ両方のジャンプ転記で共用する。
function _gatherCargoEntriesForVanTransfer() {
  const raw = document.getElementById('cond-packing-data')?.value;
  if (!raw) return [];
  let entries;
  try { entries = JSON.parse(raw); } catch (e) { return []; }
  if (!Array.isArray(entries)) return [];
  return entries.filter(e => {
    const l = parseFloat(e?.l), w = parseFloat(e?.w), h = parseFloat(e?.h);
    return l > 0 && w > 0 && h > 0;
  });
}

// 抽出した貨物明細を計算タブのバンニング行（#van-rows-wrap）へ転記する。
// 既存の1行目は使い回し、2件目以降は addCalcRow('van') で複製して追加する。
function _fillVanRowsFromCargoEntries(entries) {
  const wrap = document.getElementById('van-rows-wrap');
  if (!wrap) return false;
  let rows = Array.from(wrap.querySelectorAll('.calc-multi-row'));
  while (rows.length > 1) { rows.pop().remove(); }
  const unitSel = document.getElementById('van-unit');
  if (unitSel) unitSel.value = 'cm';   // cond-packing-data は常に cm 換算値

  entries.forEach((entry, i) => {
    let row;
    if (i === 0) {
      row = rows[0];
    } else {
      addCalcRow('van');
      row = wrap.querySelector('.calc-multi-row:last-child');
    }
    if (typeof injectAuxCalcFields === 'function') injectAuxCalcFields(row);
    const set = (key, val) => { const el = row.querySelector(`[data-key="${key}"]`); if (el) el.value = val; };
    set('l', entry.l);
    set('w', entry.w);
    set('h', entry.h);
    set('weight', entry.kg || '');
    set('qty', entry.qty || 1);
    const stackSel = row.querySelector('[data-key="stack"]');
    if (stackSel) stackSel.value = entry.stack === '不可' ? 'ng' : 'ok';
  });
  updateRowNums(wrap);
  return true;
}

// 見積もりタブ「貨物情報」→ 計算タブのバンニングシミュレーター（3D積み付けプレビュー）へジャンプ。
// 寸法入力済みの荷姿があれば転記した上で自動計算まで行う。
// 戻り（入力していたスクロール位置の復元）は #backToQuoteFab（app.js の switchTab ラッパー）が
// 汎用的に処理するため、ここでは遷移＋転記＋対象カードへのスクロールのみを行う。
function jumpToVanningSimulator() {
  const entries = _gatherCargoEntriesForVanTransfer();

  const calcCatBtn = document.querySelector('.cat-btn[aria-controls="tab-calc"]');
  if (calcCatBtn && typeof switchCategory === 'function') {
    switchCategory('calc', calcCatBtn);
  } else if (typeof switchTab === 'function') {
    switchTab('calc');
  }

  let transferred = false;
  if (entries.length) {
    transferred = _fillVanRowsFromCargoEntries(entries);
    if (transferred) calcVanning();
  }

  requestAnimationFrame(() => {
    const target = transferred
      ? document.getElementById('van-result')
      : document.getElementById('van-rows-wrap')?.closest('.card');
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target.classList.add('jump-target-flash');
    setTimeout(() => target.classList.remove('jump-target-flash'), 1200);
  });

  if (typeof quoteShowToast === 'function') {
    const msg = transferred
      ? `🧊 貨物情報（${entries.length}件）をバンニングシミュレーターへ転記しました（「← 見積もりに戻る」で戻れます）`
      : '🧊 バンニングシミュレーターに移動しました（「← 見積もりに戻る」で戻れます）';
    quoteShowToast(msg, 'info', 3000);
  }
}
window.jumpToVanningSimulator = jumpToVanningSimulator;

// 抽出した貨物明細を計算タブのパレタイズ行（#pal-rows-wrap）へ転記する。
// バンニングと違い、個数欄は data-key="total"（任意項目）であることに注意。
function _fillPalRowsFromCargoEntries(entries) {
  const wrap = document.getElementById('pal-rows-wrap');
  if (!wrap) return false;
  let rows = Array.from(wrap.querySelectorAll('.calc-multi-row'));
  while (rows.length > 1) { rows.pop().remove(); }
  const unitSel = document.getElementById('pal-unit');
  if (unitSel) {
    unitSel.value = 'cm';   // cond-packing-data は常に cm 換算値
    // 単位を直接書き換えただけだと onchange が発火しないため、最大積み付け高さの
    // 既定値（未編集時）が旧単位のまま残ってしまう（手動切替時と同じ不具合を踏む）。
    // onPalUnitChange() を明示的に呼んで単位に合わせた値へ揃える。
    if (typeof onPalUnitChange === 'function') onPalUnitChange();
  }

  entries.forEach((entry, i) => {
    let row;
    if (i === 0) {
      row = rows[0];
    } else {
      addCalcRow('pal');
      row = wrap.querySelector('.calc-multi-row:last-child');
    }
    if (typeof injectAuxCalcFields === 'function') injectAuxCalcFields(row);
    const set = (key, val) => { const el = row.querySelector(`[data-key="${key}"]`); if (el) el.value = val; };
    set('l', entry.l);
    set('w', entry.w);
    set('h', entry.h);
    set('weight', entry.kg || '');
    set('total', entry.qty || 1);
    const stackSel = row.querySelector('[data-key="stack"]');
    if (stackSel) stackSel.value = entry.stack === '不可' ? 'ng' : 'ok';
  });
  updateRowNums(wrap);
  return true;
}

// 見積もりタブ「貨物情報」→ 計算タブのパレタイズシミュレーター（3D積み付けプレビュー）へジャンプ。
// 寸法入力済みの荷姿があれば転記した上で自動計算まで行う。
function jumpToPalletizeSimulator() {
  const entries = _gatherCargoEntriesForVanTransfer();

  const calcCatBtn = document.querySelector('.cat-btn[aria-controls="tab-calc"]');
  if (calcCatBtn && typeof switchCategory === 'function') {
    switchCategory('calc', calcCatBtn);
  } else if (typeof switchTab === 'function') {
    switchTab('calc');
  }

  let transferred = false;
  if (entries.length) {
    transferred = _fillPalRowsFromCargoEntries(entries);
    if (transferred) calcPalletize();
  }

  requestAnimationFrame(() => {
    const target = transferred
      ? document.getElementById('pal-result')
      : document.getElementById('pal-rows-wrap')?.closest('.card');
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target.classList.add('jump-target-flash');
    setTimeout(() => target.classList.remove('jump-target-flash'), 1200);
  });

  if (typeof quoteShowToast === 'function') {
    const msg = transferred
      ? `🔲 貨物情報（${entries.length}件）をパレタイズシミュレーターへ転記しました（「← 見積もりに戻る」で戻れます）`
      : '🔲 パレタイズシミュレーターに移動しました（「← 見積もりに戻る」で戻れます）';
    quoteShowToast(msg, 'info', 3000);
  }
}
window.jumpToPalletizeSimulator = jumpToPalletizeSimulator;

// ================================================================
//  複数行管理ユーティリティ
// ================================================================

function addCalcRow(prefix) {
  const wrap = document.getElementById(prefix + '-rows-wrap');
  const rows = wrap.querySelectorAll('.calc-multi-row');
  const tpl  = rows[0].cloneNode(true);
  // 入力値をリセット
  tpl.querySelectorAll('input[type="number"]').forEach(inp => {
    const key = inp.dataset.key;
    if (key === 'qty' || key === 'layers') { inp.value = '1'; }
    else { inp.value = ''; }
  });
  // 荷姿・段積みのセレクトを既定値へ戻す
  tpl.querySelectorAll('select[data-key]').forEach(sel => {
    const key = sel.dataset.key;
    if (key === 'packing') sel.value = '';
    else if (key === 'stack') sel.value = 'ok';
  });
  // 荷姿「その他」の自由入力欄もリセット（クローン直後は非表示）
  tpl.querySelectorAll('[data-key="packing-other"]').forEach(el => {
    el.value = '';
    el.style.display = 'none';
  });
  // 削除ボタンを表示
  const del = tpl.querySelector('.btn-row-del');
  if (del) del.style.display = '';
  wrap.appendChild(tpl);
  updateRowNums(wrap);
  // 追加した行にフォーカス
  const first = tpl.querySelector('input[type="number"]');
  if (first) first.focus();
}

function removeCalcRow(btn) {
  const row  = btn.closest('.calc-multi-row');
  const wrap = row.parentElement;
  if (wrap.querySelectorAll('.calc-multi-row').length <= 1) return;
  row.remove();
  updateRowNums(wrap);
}

function updateRowNums(wrap) {
  const rows = wrap.querySelectorAll('.calc-multi-row');
  rows.forEach((row, i) => {
    const numEl = row.querySelector('.row-num');
    if (numEl) numEl.textContent = i + 1;
    const del = row.querySelector('.btn-row-del');
    if (del) del.style.display = rows.length > 1 ? '' : 'none';
  });
}

// ================================================================
//  航空 CW 計算
// ================================================================

function calcAirCW() {
  const { unit, factor } = getUnitConversion('air-unit', 'cm');
  const wrap = document.getElementById('air-rows-wrap');
  const rows = wrap.querySelectorAll('.calc-multi-row');
  const results = [], skipped = [];
  for (const row of rows) {
    const lInput = parseFloat(row.querySelector('[data-key="l"]').value);
    const wInput = parseFloat(row.querySelector('[data-key="w"]').value);
    const hInput = parseFloat(row.querySelector('[data-key="h"]').value);
    const weight = parseFloat(row.querySelector('[data-key="weight"]').value);
    const qty    = _qtyOr1(row.querySelector('[data-key="qty"]').value);
    if (_badDims(lInput,wInput,hInput) || !(weight >= 0)) { if (_rowHasInput(row)) skipped.push([...rows].indexOf(row) + 1); continue; }
    const meta  = getRowMeta(row);
    // cm 換算で計算式に投入。divisor は IATA 6000 / Express 5000 / Courier 4000 から選択
    const divisor = parseInt(document.getElementById('air-divisor')?.value, 10) || 6000;
    const l = lInput * factor, w = wInput * factor, h = hInput * factor;
    const volW1 = (l*w*h) / divisor;
    // CW は IATA 準拠で 0.5kg 単位に切り上げ（cargo.js / shared/calc.js と統一・docs/バグ台帳.md F）
    const cw1   = SharedCalc.airChargeableWeight(weight, volW1);
    results.push({ l, w, h, lInput, wInput, hInput, weight, qty, volW1, cw1, cwTot: SharedCalc.airChargeableWeight(weight*qty, volW1*qty), tag: weight>=volW1?'W':'V', ...meta });
  }
  if (results.length === 0) { quoteShowToast('⚠️ すべての値を入力してください', 'warning'); return; }
  _warnSkipped(skipped);

  if (results.length === 1) {
    const r   = results[0];
    const tag = r.weight >= r.volW1 ? '実重量適用（W）' : '容積重量適用（V）';
    const inputLine = formatRowInputSummary([
      `${r.lInput}×${r.wInput}×${r.hInput}${unit}`,
      `${r.weight}kg`,
      r.packing,
      r.stackLabel,
      `× ${r.qty}個`
    ]);
    appendCalcResult('air-result',
      renderInputEcho(inputLine) +
      `<div class="calc-row">
      <div class="calc-item"><div class="calc-item-label">容積重量 (1個)</div><div class="calc-item-value">${r.volW1.toFixed(2)} kg</div></div>
      <div class="calc-item"><div class="calc-item-label">実重量 (1個)</div><div class="calc-item-value">${r.weight.toFixed(2)} kg</div></div>
      <div class="calc-item hl"><div class="calc-item-label">CW (1個) ／ ${tag}</div><div class="calc-item-value">${SharedCalc.fmtCw(r.cw1)} kg</div></div>
      ${r.qty>1?`<div class="calc-item hl"><div class="calc-item-label">CW 合計 (×${r.qty}個)</div><div class="calc-item-value">${SharedCalc.fmtCw(r.cwTot)} kg</div></div>`:''}
    </div>`,
      inputLine);
  } else {
    // 貨物 1 件の CW は「総実重量」と「総容積重量」の大きい方（品目ごとの CW の足し算ではない）
    const totW = results.reduce((s, r) => s + r.weight * r.qty, 0);
    const totV = results.reduce((s, r) => s + r.volW1 * r.qty, 0);
    const totalCW  = SharedCalc.airChargeableWeight(totW, totV);
    const totalQty = results.reduce((s, r) => s + r.qty,   0);
    const rowsHtml = results.map((r, i) => {
      const lbl = formatRowInputSummary([
        `${r.lInput}×${r.wInput}×${r.hInput}${unit}`, `${r.weight}kg`, r.packing, r.stackLabel, `× ${r.qty}個`
      ]);
      return `
      <div style="margin-bottom:8px;">
        <div class="calc-row-label">行${i+1}　${lbl}</div>
        <div class="calc-row">
          <div class="calc-item"><div class="calc-item-label">CW (1個)</div><div class="calc-item-value">${SharedCalc.fmtCw(r.cw1)} kg <span class="calc-note">(${r.tag})</span></div></div>
          <div class="calc-item hl"><div class="calc-item-label">CW 小計（参考）</div><div class="calc-item-value">${SharedCalc.fmtCw(r.cwTot)} kg</div></div>
        </div>
      </div>`;
    }).join('');
    appendCalcResult('air-result',
      rowsHtml + `<div style="margin-top:10px;padding-top:10px;border-top:2px solid var(--accent);">
        <div class="calc-row">
          <div class="calc-item hl" style="flex:1;"><div class="calc-item-label">CW 合計（全${totalQty}個 / ${results.length}品目）</div><div class="calc-item-value">${SharedCalc.fmtCw(totalCW)} kg</div></div>
        </div></div>`,
      `${results.length}品目 / CW合計 ${SharedCalc.fmtCw(totalCW)} kg`);
  }
}

// ================================================================
//  LCL RT 計算
// ================================================================

function calcLclRT() {
  const { unit, factor } = getUnitConversion('lcl-unit', 'cm');
  const wrap = document.getElementById('lcl-rows-wrap');
  const rows = wrap.querySelectorAll('.calc-multi-row');
  const results = [], skipped = [];
  for (const row of rows) {
    const lInput = parseFloat(row.querySelector('[data-key="l"]').value);
    const wInput = parseFloat(row.querySelector('[data-key="w"]').value);
    const hInput = parseFloat(row.querySelector('[data-key="h"]').value);
    const weight = parseFloat(row.querySelector('[data-key="weight"]').value);
    const qty    = _qtyOr1(row.querySelector('[data-key="qty"]').value);
    if (_badDims(lInput,wInput,hInput) || !(weight >= 0)) { if (_rowHasInput(row)) skipped.push([...rows].indexOf(row) + 1); continue; }
    const meta  = getRowMeta(row);
    // cm 換算で計算式に投入（CBM = L*W*H[cm] / 1e6）
    const l = lInput * factor, w = wInput * factor, h = hInput * factor;
    const cbm1  = (l*w*h) / 1e6;
    const wTon1 = weight / 1000;
    const rt1   = Math.max(cbm1, wTon1);
    results.push({ l, w, h, lInput, wInput, hInput, weight, qty, cbm1, wTon1, rt1,
      cbmTot: cbm1*qty, wTonTot: wTon1*qty, rtTot: rt1*qty,
      tag: wTon1>=cbm1?'W':'M', ...meta });
  }
  if (results.length === 0) { quoteShowToast('⚠️ すべての値を入力してください', 'warning'); return; }
  _warnSkipped(skipped);

  if (results.length === 1) {
    const r   = results[0];
    const tag = r.wTon1 >= r.cbm1 ? 'W（実重量トン）適用' : 'M（容積）適用';
    const inputLine = formatRowInputSummary([
      `${r.lInput}×${r.wInput}×${r.hInput}${unit}`, `${r.weight}kg`, r.packing, r.stackLabel, `× ${r.qty}個`
    ]);
    appendCalcResult('lcl-result',
      renderInputEcho(inputLine) +
      `<div class="calc-row">
      <div class="calc-item"><div class="calc-item-label">CBM (1個)</div><div class="calc-item-value">${r.cbm1.toFixed(4)} CBM</div></div>
      <div class="calc-item"><div class="calc-item-label">W (1個)</div><div class="calc-item-value">${r.wTon1.toFixed(4)} ton</div></div>
      <div class="calc-item hl"><div class="calc-item-label">RT (1個) ／ ${tag}</div><div class="calc-item-value">${r.rt1.toFixed(4)} RT</div></div>
      ${r.qty>1?`<div class="calc-item"><div class="calc-item-label">CBM 合計 (×${r.qty}個)</div><div class="calc-item-value">${r.cbmTot.toFixed(4)} CBM</div></div>
      <div class="calc-item"><div class="calc-item-label">W 合計</div><div class="calc-item-value">${r.wTonTot.toFixed(4)} ton</div></div>
      <div class="calc-item hl"><div class="calc-item-label">RT 合計</div><div class="calc-item-value">${r.rtTot.toFixed(4)} RT</div></div>`:''}
    </div>`,
      inputLine);
  } else {
    const totalCBM  = results.reduce((s, r) => s + r.cbmTot,  0);
    const totalWTon = results.reduce((s, r) => s + r.wTonTot, 0);
    const totalRT   = Math.max(totalCBM, totalWTon);
    const totalQty  = results.reduce((s, r) => s + r.qty,     0);
    const rowsHtml  = results.map((r, i) => {
      const lbl = formatRowInputSummary([
        `${r.lInput}×${r.wInput}×${r.hInput}${unit}`, `${r.weight}kg`, r.packing, r.stackLabel, `× ${r.qty}個`
      ]);
      return `
      <div style="margin-bottom:8px;">
        <div class="calc-row-label">行${i+1}　${lbl}</div>
        <div class="calc-row">
          <div class="calc-item"><div class="calc-item-label">CBM 小計</div><div class="calc-item-value">${r.cbmTot.toFixed(4)} CBM</div></div>
          <div class="calc-item"><div class="calc-item-label">W 小計</div><div class="calc-item-value">${r.wTonTot.toFixed(4)} ton</div></div>
          <div class="calc-item hl"><div class="calc-item-label">RT 小計</div><div class="calc-item-value">${r.rtTot.toFixed(4)} RT <span class="calc-note">(${r.tag})</span></div></div>
        </div>
      </div>`;
    }).join('');
    const totTag = totalWTon >= totalCBM ? 'W適用' : 'M適用';
    appendCalcResult('lcl-result',
      rowsHtml + `<div style="margin-top:10px;padding-top:10px;border-top:2px solid var(--accent);">
        <div class="calc-row">
          <div class="calc-item"><div class="calc-item-label">CBM 合計</div><div class="calc-item-value">${totalCBM.toFixed(4)} CBM</div></div>
          <div class="calc-item"><div class="calc-item-label">W 合計</div><div class="calc-item-value">${totalWTon.toFixed(4)} ton</div></div>
          <div class="calc-item hl" style="flex:1;"><div class="calc-item-label">RT 合計（全${totalQty}個 / ${totTag}）</div><div class="calc-item-value">${totalRT.toFixed(4)} RT</div></div>
        </div></div>`,
      `${results.length}品目 / RT合計 ${totalRT.toFixed(4)} RT`);
  }
}

// ================================================================
//  CBM・才数計算
// ================================================================

function calcCBMSai() {
  const unit = document.getElementById('cbm-unit').value;
  const F    = {cm:0.01, mm:0.001, in:0.0254, m:1}[unit];
  const Fcm  = {cm:1, mm:0.1, in:2.54, m:100}[unit];
  const wrap = document.getElementById('cbm-rows-wrap');
  const rows = wrap.querySelectorAll('.calc-multi-row');
  const results = [];
  for (const row of rows) {
    const l   = parseFloat(row.querySelector('[data-key="l"]').value);
    const w   = parseFloat(row.querySelector('[data-key="w"]').value);
    const h   = parseFloat(row.querySelector('[data-key="h"]').value);
    const qty = _qtyOr1(row.querySelector('[data-key="qty"]').value);
    if (_badDims(l,w,h)) continue;
    const meta = getRowMeta(row);
    const cbm1 = l*F * w*F * h*F;
    const sai1 = (l*Fcm * w*Fcm * h*Fcm) / 27826.5;
    results.push({ l, w, h, qty, cbm1, sai1, cbmTot: cbm1*qty, saiTot: sai1*qty, ...meta });
  }
  if (results.length === 0) { quoteShowToast('⚠️ 寸法を入力してください', 'warning'); return; }

  const TRUCKS = [{name:'軽バン',cap:40},{name:'2tトラック',cap:120},{name:'4tトラック',cap:250},{name:'10tトラック',cap:580}];

  if (results.length === 1) {
    const r = results[0];
    const truckHtml = TRUCKS.map(t =>
      '<div class="calc-item"><div class="calc-item-label">'+t.name+'（〜'+t.cap+'才）</div><div class="calc-item-value">'+Math.ceil(r.saiTot/t.cap)+' 台</div></div>'
    ).join('');
    const inputLine = formatRowInputSummary([
      `${r.l}×${r.w}×${r.h}${unit}`, r.packing, r.stackLabel, `× ${r.qty}個`
    ]);
    appendCalcResult('cbm-result',
      renderInputEcho(inputLine) +
      '<div class="calc-row">'
      + '<div class="calc-item hl"><div class="calc-item-label">CBM（1個）</div><div class="calc-item-value">'+r.cbm1.toFixed(4)+' CBM</div></div>'
      + '<div class="calc-item hl"><div class="calc-item-label">才数（1個）</div><div class="calc-item-value">'+r.sai1.toFixed(2)+' 才</div></div>'
      + (r.qty>1
          ? '<div class="calc-item hl"><div class="calc-item-label">CBM 合計（×'+r.qty+'個）</div><div class="calc-item-value">'+r.cbmTot.toFixed(4)+' CBM</div></div>'
          + '<div class="calc-item hl"><div class="calc-item-label">才数 合計</div><div class="calc-item-value">'+r.saiTot.toFixed(2)+' 才</div></div>' : '')
      + '</div>'
      + '<div style="margin-top:12px;font-size:12px;color:var(--text-md);font-weight:600;">🚛 トラック積載台数目安（合計才数 '+r.saiTot.toFixed(1)+' 才）</div>'
      + '<div class="calc-row" style="margin-top:6px;">'+truckHtml+'</div>',
      inputLine);
  } else {
    const totalCBM = results.reduce((s, r) => s + r.cbmTot, 0);
    const totalSai = results.reduce((s, r) => s + r.saiTot, 0);
    const totalQty = results.reduce((s, r) => s + r.qty,    0);
    const rowsHtml = results.map((r, i) => {
      const lbl = formatRowInputSummary([
        `${r.l}×${r.w}×${r.h}${unit}`, r.packing, r.stackLabel, `× ${r.qty}個`
      ]);
      return `
      <div style="margin-bottom:8px;">
        <div class="calc-row-label">行${i+1}　${lbl}</div>
        <div class="calc-row">
          <div class="calc-item hl"><div class="calc-item-label">CBM 小計</div><div class="calc-item-value">${r.cbmTot.toFixed(4)} CBM</div></div>
          <div class="calc-item hl"><div class="calc-item-label">才数 小計</div><div class="calc-item-value">${r.saiTot.toFixed(2)} 才</div></div>
        </div>
      </div>`;
    }).join('');
    const truckHtml = TRUCKS.map(t =>
      '<div class="calc-item"><div class="calc-item-label">'+t.name+'（〜'+t.cap+'才）</div><div class="calc-item-value">'+Math.ceil(totalSai/t.cap)+' 台</div></div>'
    ).join('');
    appendCalcResult('cbm-result',
      rowsHtml
      + `<div style="margin-top:10px;padding-top:10px;border-top:2px solid var(--accent);">
          <div class="calc-row">
            <div class="calc-item hl" style="flex:1;"><div class="calc-item-label">CBM 合計（全${totalQty}個 / ${results.length}品目）</div><div class="calc-item-value">${totalCBM.toFixed(4)} CBM</div></div>
            <div class="calc-item hl" style="flex:1;"><div class="calc-item-label">才数 合計</div><div class="calc-item-value">${totalSai.toFixed(2)} 才</div></div>
          </div></div>`
      + `<div style="margin-top:12px;font-size:12px;color:var(--text-md);font-weight:600;">🚛 トラック積載台数目安（合計才数 ${totalSai.toFixed(1)} 才）</div>`
      + `<div class="calc-row" style="margin-top:6px;">${truckHtml}</div>`,
      `${results.length}品目 / CBM合計 ${totalCBM.toFixed(4)}`);
  }
}

function calcCBM() { calcCBMSai(); }

// ================================================================
//  パレタイズ計算
// ================================================================

function togglePalCustom() {
  document.getElementById('pal-custom-wrap').style.display =
    document.getElementById('pal-size').value === 'custom' ? 'flex' : 'none';
}

// 単位切替時：「最大積み付け高さ」の既定値（1500mm相当）を選択中の単位に換算し直す。
// ユーザーが値を手入力済み（oninputでuserEdited='1'が立つ）の場合は上書きしない。
// これをしないと、既定値 1500 のまま単位だけ mm→cm に切り替わった場合に
// 1500cm（15m）として計算されてしまう。
function onPalUnitChange() {
  const hInput = document.getElementById('pal-max-height');
  if (!hInput || hInput.dataset.userEdited === '1') return;
  const unit = document.getElementById('pal-unit').value || 'mm';
  const val = 1500 / (_UNIT_TO_MM[unit] || 1);
  hInput.value = Number.isInteger(val) ? val : Math.round(val * 100) / 100;
}

function calcPalletize() {
  const { unit, factor } = getUnitConversion('pal-unit', 'mm');
  const sv = document.getElementById('pal-size').value;
  // 標準パレットサイズは mm 固定。カスタム入力のみ単位変換を適用。
  const SIZES = {'1100x1100':[1100,1100],'1200x1000':[1200,1000],'1200x800':[1200,800],'1219x1016':[1219,1016]};
  let pw, pd, pwDisp, pdDisp, palUnit;
  if (SIZES[sv]) {
    [pw,pd] = SIZES[sv];
    pwDisp = pw; pdDisp = pd; palUnit = 'mm';
  } else {
    const pwInput = parseFloat(document.getElementById('pal-pw').value);
    const pdInput = parseFloat(document.getElementById('pal-pd').value);
    // 0・マイナスも入力が無いのと同じ扱い（以前は「箱が大きすぎます」と出ていた）
    if (!(pwInput > 0) || !(pdInput > 0)) { quoteShowToast('⚠️ パレットサイズを入力してください（0 より大きい数）', 'warning'); return; }
    pw = pwInput * factor; pd = pdInput * factor;
    pwDisp = pwInput; pdDisp = pdInput; palUnit = unit;
  }
  const maxHInput = parseFloat(document.getElementById('pal-max-height').value);
  if (isNaN(maxHInput) || maxHInput <= 0) { quoteShowToast('⚠️ 最大積み付け高さを入力してください', 'warning'); return; }
  const maxH = maxHInput * factor;
  // 表示はパレットサイズと同じ単位（palUnit）に揃える（標準サイズ選択時は常にmm固定のため、
  // 高さだけ別単位で入力していると表示上「1100×1100mm / 高さ上限1500cm」のように
  // 単位が食い違って見えてしまうのを防ぐ）
  const maxHDispVal = maxH / _UNIT_TO_MM[palUnit];
  const maxHDisp = Number.isInteger(maxHDispVal) ? maxHDispVal : Math.round(maxHDispVal * 100) / 100;
  const maxWeight = parseFloat(document.getElementById('pal-max-weight').value) || 0; // kg、任意（0=制限なし）

  const wrap = document.getElementById('pal-rows-wrap');
  const rowEls = wrap.querySelectorAll('.calc-multi-row');
  const cargo = [], skipped = [];
  for (const row of rowEls) {
    const blInput = parseFloat(row.querySelector('[data-key="l"]').value);
    const bwInput = parseFloat(row.querySelector('[data-key="w"]').value);
    const bhInput = parseFloat(row.querySelector('[data-key="h"]').value);
    const weight  = parseFloat(row.querySelector('[data-key="weight"]').value) || 0;
    const totInput = parseInt(row.querySelector('[data-key="total"]').value, 10);
    const tot = isNaN(totInput) ? 0 : totInput;
    // 寸法が足りない（0・マイナス）行は外す。入力のある行を外したときは知らせる（以前は黙って外していた）
    if (_badDims(blInput,bwInput,bhInput)) { if (_rowHasInput(row)) skipped.push([...rowEls].indexOf(row) + 1); continue; }
    const meta = getRowMeta(row);
    // mm 換算で計算式に投入
    const bl = blInput * factor, bw = bwInput * factor, bh = bhInput * factor;
    cargo.push({ bl, bw, bh, blInput, bwInput, bhInput, weight, qty: tot > 0 ? tot : 1, rowNoStack: meta.stack === 'ng', ...meta });
  }
  if (cargo.length === 0) { quoteShowToast('⚠️ 箱の寸法を入力してください', 'warning'); return; }
  _warnSkipped(skipped);
  if (!window.Vanning3D) { quoteShowToast('⚠️ 3D計算モジュールを読み込めませんでした', 'error'); return; }

  const { bins, leftoverByOrig } = _packPalletsLayered(cargo, pw, pd, maxH, undefined, { maxWeight });

  if (bins.length === 0) {
    const tooHeavy = maxWeight > 0 && cargo.some(r => r.weight > maxWeight);
    quoteShowToast(tooHeavy
      ? '⚠️ 1個の重量がパレットの最大積載重量を超えている品種があります（最大重量を見直してください）'
      : '⚠️ パレットサイズ・高さ上限に対して箱が大きすぎます', 'warning', 5000);
    return;
  }

  const totalQtyAll = cargo.reduce((s, r) => s + r.qty, 0);
  const leftoverTotal = Object.values(leftoverByOrig).reduce((a, b) => a + b, 0);

  // 品種別の配置状況（要求数・配置数・積み残し）
  const placedByOrig = {};
  bins.forEach(b => { Object.entries(b.countByOrig).forEach(([i, c]) => { placedByOrig[i] = (placedByOrig[i] || 0) + c; }); });
  // 上限（60 パレット）まで作っても、積める箱が残っているとき＝本当はもっとパレットが要る。
  // 以前は「合計必要パレット数 60 パレット」と出し、残りを「寸法が大きすぎる可能性」の積み残しとしていた
  const capped = bins.length >= _PALLET_MAX_BINS && cargo.some((r, i) => leftoverByOrig[i] > 0 && (placedByOrig[i] || 0) > 0);
  const binsText = capped ? `${bins.length}パレット以上` : `${bins.length}パレット`;
  const detailHtml = cargo.map((r, i) => {
    const placed = placedByOrig[i] || 0;
    const lbl = formatRowInputSummary([
      `${r.blInput}×${r.bwInput}×${r.bhInput}${unit}`,
      r.weight > 0 ? `${r.weight}kg` : '',
      r.packing, r.rowNoStack ? '段積み不可' : '',
      `× ${r.qty}個`
    ]);
    const short = leftoverByOrig[i] > 0
      ? (capped && placed > 0
        ? ` <span style="color:#c05621;font-size:12px;font-weight:700;">⚠️ ${_PALLET_MAX_BINS}パレットを超える分 ${leftoverByOrig[i]}個は未計算</span>`
        : ` <span style="color:#e53e3e;font-size:12px;font-weight:700;">⚠️ 積み残し${leftoverByOrig[i]}個</span>`) : '';
    return `<div style="margin-bottom:6px;">
      <div class="calc-row-label">品種${i + 1}　${lbl}</div>
      <div style="font-size:12px;color:var(--text-md);">配置 ${placed}/${r.qty}個${short}</div>
    </div>`;
  }).join('');

  // パレットごとの推奨配分
  const binsHtml = bins.map((b, bi) => {
    const items = Object.entries(b.countByOrig).map(([i, c]) => `品種${Number(i) + 1}×${c}`).join('　');
    const overWeight = maxWeight > 0 && b.binWeight > maxWeight;
    const wLine = b.binWeight > 0
      ? `　／　重量 ${b.binWeight.toLocaleString()}kg${overWeight ? ' <span style="color:#e53e3e;font-weight:700;">⚠️ 重量超過</span>' : ''}`
      : '';
    return `<div class="calc-item${overWeight ? '' : ' hl'}">
      <div class="calc-item-label">パレット ${bi + 1}</div>
      <div class="calc-item-value" style="font-size:13px;">${items}</div>
      <div style="font-size:12px;color:#718096;margin-top:3px;">積載率 ${b.utilization.toFixed(1)}%${wLine}</div>
    </div>`;
  }).join('');

  const leftoverWarn = capped
    ? `<p style="font-size:12px;color:#c05621;margin-top:8px;">⚠️ 一度に計算できるのは ${_PALLET_MAX_BINS}パレットまでです。残り ${leftoverTotal}個は計算していないため、実際には ${_PALLET_MAX_BINS}パレットより多く必要です。箱の数を分けて計算してください。</p>`
    : leftoverTotal > 0
    ? `<p style="font-size:12px;color:#c53030;margin-top:8px;">⚠️ ${leftoverTotal}個は配置できませんでした。パレットサイズ・高さ上限に対して寸法が大きすぎる品種、または 1個の重量が最大積載重量を超える品種がある可能性があります。</p>`
    : '';

  const inputLine = formatRowInputSummary([
    `${cargo.length}品種`, `パレット${pwDisp}×${pdDisp}${palUnit}`, `高さ上限${maxHDisp}${palUnit}`,
    `合計${totalQtyAll}個`, binsText
  ]);

  // パレットごとに3Dプレビューを表示（同時WebGL描画数が増えすぎないよう上限を設ける）
  const MAX_3D_PALLETS = 6;
  const preview3dBins = bins.slice(0, MAX_3D_PALLETS);
  const van3dIds = preview3dBins.map(() => `van3d-host-${++_van3dSeq}`);
  const preview3dHtml = preview3dBins.map((b, bi) =>
    `<div style="margin-top:14px;">
      <div style="font-size:12px;font-weight:700;color:var(--text-md);margin-bottom:6px;">🧊 3D積み付けプレビュー（パレット${bi + 1}）</div>
      <div id="${van3dIds[bi]}"></div>
    </div>`
  ).join('');
  const preview3dOmitNote = bins.length > MAX_3D_PALLETS
    ? `<p style="font-size:12px;color:#718096;margin-top:10px;">※ 3Dプレビューは先頭${MAX_3D_PALLETS}パレット分のみ表示しています（同時描画数の制限のため）。${MAX_3D_PALLETS + 1}枚目以降は上記「パレット別 推奨配分」の内訳をご確認ください。</p>`
    : '';

  appendCalcResult('pal-result',
    `<div style="margin-bottom:10px;">
      <div style="font-size:12px;font-weight:700;color:var(--text-md);margin-bottom:6px;">📦 品種別内訳</div>
      ${detailHtml}
    </div>
    <div style="margin-bottom:10px;">
      <div style="font-size:12px;font-weight:700;color:var(--text-md);margin-bottom:6px;">🗂 パレット別 推奨配分</div>
      <div class="calc-row">${binsHtml}</div>
    </div>
    ${leftoverWarn}
    <div style="margin-top:10px;padding-top:10px;border-top:2px solid var(--accent);">
      <div class="calc-row">
        <div class="calc-item hl" style="flex:1;"><div class="calc-item-label">合計必要パレット数</div><div class="calc-item-value">${capped ? `${bins.length} パレット以上` : `${bins.length} パレット`}</div></div>
      </div>
    </div>
    <p style="font-size:12px;color:#718096;margin-top:10px;">※ 段ごとの敷き詰め（複数のやり方を試して最も少ないパレット数を採用。箱を縦横互い違いに組む配置を含む）による理論値${maxWeight > 0 ? `。1パレットの重量が ${maxWeight.toLocaleString()}kg 以内になるようパレットを分けています` : ''}。互い違いの配置は荷崩れしにくいか現場でご確認ください。実際の積み付けは現場でご確認ください。</p>
    ${preview3dOmitNote}
    ${preview3dHtml}`,
    inputLine, { pdfTitle: 'パレタイズ計算結果' });

  const contDefs = { pallet: { l: pw, w: pd, h: maxH, label: `${pwDisp}×${pdDisp}${palUnit} / 高さ上限${maxHDisp}${palUnit}` } };
  preview3dBins.forEach((b, bi) => {
    // _packPalletsLayered で計算済みの配置（段積みパターン）をそのまま描画に使う。
    // cargo は品種配列全体を渡す（typeIndex は元の品種インデックスと一致しているため、
    // 全パレットで凡例の「品種N」番号が揃う）
    const usedVolume = b.placed.reduce((s, p) => s + p.w * p.d * p.h, 0);
    const precomputed = {
      placed: b.placed,
      overflowByType: {}, uncimulatedByType: {}, overhang: { l: 0, w: 0, h: 0 },
      totalRequested: b.placed.length, totalPlaced: b.placed.length,
      usedVolume, containerVolume: pw * pd * maxH, utilization: b.utilization,
    };
    window.Vanning3D.mountPreview('#' + van3dIds[bi], cargo, contDefs, 'pallet', { precomputed });
  });
}

// ================================================================
//  パレタイズ：段（レイヤー）単位の積み付けアルゴリズム
//  実務のパレタイズ（ブロック積み・レンガ積み等）は「1段を床面いっぱいに敷き詰めてから
//  次の段へ」が基本だが、Vanning3D.packContainer は箱を体積の大きい順に「どこかに
//  とにかく置く」3D自由配置ヒューリスティックのため、高さの異なる品種が混在すると
//  段ごとの高さが揃わず階段状の隙間ができやすい（パレタイズでは特に目立つ）。
//  この2関数は、段ごとに床面を2Dビンパッキング（ギロチン分割+Best-Area-Fit）で
//  敷き詰めてから次の段へ進む方式で、より隙間の少ない・現実の積み付けに近い結果を作る。
// ================================================================

// 1段分の床面（pw×pd）へ、候補品種（footprint l×w、各qty）を敷き詰める。
// candidates: [{l,w,qty,...}]。返り値 placements の ci は candidates 内のインデックス。
function _fillLayerGuillotine(candidates, pw, pd) {
  const EPS = 1e-6;
  const remainingQty = candidates.map(c => c.qty);
  const placements = [];
  let freeRects = [{ x: 0, y: 0, w: pw, d: pd }];
  // 床面積が大きい品種から優先的に配置（大きい箱を先に置かないと隙間だらけになりやすい）
  const order = candidates.map((c, i) => i).sort((a, b) => (candidates[b].l * candidates[b].w) - (candidates[a].l * candidates[a].w));

  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const ci of order) {
      if (remainingQty[ci] <= 0) continue;
      const c = candidates[ci];
      // 最も小さい空き矩形から試す（Best-Area-Fit：余白を細切れにしすぎないため）
      freeRects.sort((a, b) => (a.w * a.d) - (b.w * b.d));
      let placedHere = false;
      for (let ri = 0; ri < freeRects.length; ri++) {
        const r = freeRects[ri];
        const orients = [[c.l, c.w], [c.w, c.l]]; // 通常向き・90度回転の両方を試す
        for (const [pw_, pd_] of orients) {
          if (pw_ <= r.w + EPS && pd_ <= r.d + EPS) {
            placements.push({ x: r.x, y: r.y, w: pw_, d: pd_, ci });
            remainingQty[ci]--;
            // ギロチン分割：配置した箱の右側帯・下側帯を新しい空き矩形として残す
            const rightRect  = { x: r.x + pw_, y: r.y, w: r.w - pw_, d: pd_ };
            const bottomRect = { x: r.x, y: r.y + pd_, w: r.w, d: r.d - pd_ };
            freeRects.splice(ri, 1);
            if (rightRect.w > EPS && rightRect.d > EPS) freeRects.push(rightRect);
            if (bottomRect.w > EPS && bottomRect.d > EPS) freeRects.push(bottomRect);
            placedHere = true;
            progressed = true;
            break;
          }
        }
        if (placedHere) break;
      }
    }
  }
  return { placements, consumed: remainingQty.map((rq, i) => candidates[i].qty - rq) };
}

// 非ギロチンの敷き詰め（MaxRects）：空き矩形を重なりを許して持ち、箱を置くたびに交差する空きを分割する。
// 縦横を互い違いに組む（風車状など）配置が作れるため、ギロチン分割では置けない隙間にも入る。
// heur：'bssf'＝短い余りが最小／'blsf'＝長い余りが最小／'baf'＝空き面積が最小／'bl'＝左上から（y→x の順）
function _fillLayerMaxRects(candidates, pw, pd, heur) {
  const EPS = 1e-6;
  const qty = candidates.map(c => c.qty);
  const placements = [];
  let free = [{ x: 0, y: 0, w: pw, d: pd }];
  const order = candidates.map((c, i) => i).sort((a, b) => (candidates[b].l * candidates[b].w) - (candidates[a].l * candidates[a].w));
  const score = (r, w, d) => {
    const lw = r.w - w, ld = r.d - d, ss = Math.min(lw, ld), ls = Math.max(lw, ld);
    if (heur === 'bssf') return [ss, ls];
    if (heur === 'blsf') return [ls, ss];
    if (heur === 'baf')  return [r.w * r.d - w * d, ss];
    return [r.y + d, r.x];
  };
  while (true) {
    let best = null;
    for (const ci of order) {                       // 床面積の大きい品種から（置ければその品種を採用）
      if (qty[ci] <= 0) continue;
      const c = candidates[ci];
      for (const r of free) {
        for (const [w, d] of [[c.l, c.w], [c.w, c.l]]) {
          if (w > r.w + EPS || d > r.d + EPS) continue;
          const sc = score(r, w, d);
          if (!best || sc[0] < best.sc[0] - 1e-9 || (Math.abs(sc[0] - best.sc[0]) < 1e-9 && sc[1] < best.sc[1] - 1e-9)) best = { ci, x: r.x, y: r.y, w, d, sc };
        }
      }
      if (best) break;
    }
    if (!best) break;
    placements.push({ x: best.x, y: best.y, w: best.w, d: best.d, ci: best.ci });
    qty[best.ci]--;
    const next = [];
    for (const r of free) {
      if (best.x >= r.x + r.w - EPS || best.x + best.w <= r.x + EPS || best.y >= r.y + r.d - EPS || best.y + best.d <= r.y + EPS) { next.push(r); continue; }
      if (best.x > r.x + EPS) next.push({ x: r.x, y: r.y, w: best.x - r.x, d: r.d });
      if (best.x + best.w < r.x + r.w - EPS) next.push({ x: best.x + best.w, y: r.y, w: r.x + r.w - best.x - best.w, d: r.d });
      if (best.y > r.y + EPS) next.push({ x: r.x, y: r.y, w: r.w, d: best.y - r.y });
      if (best.y + best.d < r.y + r.d - EPS) next.push({ x: r.x, y: best.y + best.d, w: r.w, d: r.y + r.d - best.y - best.d });
    }
    // 他の空き矩形に完全に含まれるものは捨てる（同じ大きさは 1 つだけ残す）
    free = next.filter((r, i) => !next.some((q, j) => j !== i &&
      r.x >= q.x - EPS && r.y >= q.y - EPS && r.x + r.w <= q.x + q.w + EPS && r.y + r.d <= q.y + q.d + EPS &&
      (q.w * q.d > r.w * r.d + EPS || (Math.abs(q.w * q.d - r.w * r.d) < EPS && j < i))));
  }
  return { placements, consumed: qty.map((rq, i) => candidates[i].qty - rq) };
}

// 1 段分の敷き詰め：ギロチン（従来）と MaxRects 4 通りを試し、いちばん床面積を使えたものを採用（同じなら従来のやり方）。
// mode='guillotine' は従来どおりのやり方だけ（パレット全体の比較用）。
function _fillLayerFootprint(candidates, pw, pd, mode) {
  let best = _fillLayerGuillotine(candidates, pw, pd);
  if (mode === 'guillotine') return best;
  const area = r => r.placements.reduce((sum, p) => sum + p.w * p.d, 0);
  let bestArea = area(best);
  for (const h of ['bssf', 'baf', 'bl', 'blsf']) {
    const r = _fillLayerMaxRects(candidates, pw, pd, h);
    const a = area(r);
    if (a > bestArea + 1e-9) { best = r; bestArea = a; }
  }
  return best;
}

// パレットの最大積載重量を超えないよう、敷き詰めた配置の後ろ（後から置いた箱）から外す。
// budget.left（残りの許容重量）を更新し、外した分を差し引いた consumed を返す。重量が無い品種は 0kg 扱い。
function _trimLayerByWeight(layerCandidates, fill, budget) {
  if (!(budget && isFinite(budget.left))) return fill;
  const kept = [];
  const consumed = layerCandidates.map(() => 0);
  let left = budget.left;
  for (const pl of fill.placements) {
    const wt = layerCandidates[pl.ci].weight || 0;
    if (wt > left + 1e-9) continue;       // この箱は入らないが、軽い箱なら後ろに続けて入る
    left -= wt;
    kept.push(pl);
    consumed[pl.ci]++;
  }
  budget.left = left;
  return { placements: kept, consumed };
}

// 段の高さの選び方：入る高さの中で最も個数（総量）が多いものを採用する。
// 段数を減らして床効率を優先するため、潤沢にある品種を軸に床を敷き詰めやすい。
// _packGreedyContinue（1手先読みの「続き」シミュレーション）で使う単純な貪欲ロジック。
function _heightPickByQty(avail) {
  const heightQty = {};
  avail.forEach(r => { heightQty[r.h] = (heightQty[r.h] || 0) + r.qty; });
  return Object.keys(heightQty).map(Number).sort((a, b) => heightQty[b] - heightQty[a] || b - a)[0];
}

// 単純な貪欲法で、ある高さ（zStart）から上限（maxH）まで最後まで詰める。
// 1手先読み（_packPalletLayered）の「この手を選んだ場合に最終的に何個入るか」を
// 見積もるための補助関数。remainingTypes を直接消費する（副作用あり）。
function _packGreedyContinue(remainingTypes, pw, pd, maxH, zStart, mode, budget) {
  const EPS = 1e-6;
  const placed = [];
  let z = zStart;
  while (true) {
    const headroom = maxH - z;
    if (headroom <= EPS) break;
    const avail = remainingTypes.filter(r => r.qty > 0 && r.h <= headroom + EPS && (!r.noStack || z < EPS));
    if (!avail.length) break;
    let layerH = _heightPickByQty(avail);
    if (z < EPS) {
      const noStackMaxH = avail.reduce((m, r) => r.noStack ? Math.max(m, r.h) : m, 0);
      if (noStackMaxH > layerH) layerH = noStackMaxH;
    }
    const layerCandidates = avail.filter(r => r.h <= layerH + EPS);
    const { placements, consumed } = _trimLayerByWeight(layerCandidates, _fillLayerFootprint(layerCandidates, pw, pd, mode), budget);
    if (!placements.length) break;
    placements.forEach(pl => {
      const type = layerCandidates[pl.ci];
      placed.push({ x: pl.x, y: pl.y, z, w: pl.w, d: pl.d, h: type.h, typeIndex: type.idx });
    });
    consumed.forEach((cnt, ci) => { layerCandidates[ci].qty -= cnt; });
    z += layerH;
  }
  return placed;
}

// 1パレット分を、段（レイヤー）を積み上げながら埋める。
// remainingTypes: [{idx, l, w, h, qty, noStack}, ...]（呼び出し側が全体の残数を保持し、
// この関数は配置した分だけ各要素の qty を直接減算する＝副作用あり）
//
// 次の段の高さは「入る高さそれぞれ」を候補として1手先読みする：各候補でその段を
// 実際に敷き詰めた後、残りを単純な貪欲法（_packGreedyContinue）で最後まで続けた場合の
// 合計配置数をシミュレートし、一番多く入る候補を採用する。
//
// 高さ上限（maxH）は「これを超えてはいけない」という制約として使うのみで、
// 「そこにぴったり合わせて積む」計算（残り高さを割った余り等）は一切行わない
// （過去に試したが、高さ上限から逆算して積み方を決める不自然なロジックになるため
// 撤去した）。本関数が天井に近づくことがあるとすれば、それは「より多くの箱が
// 実際に入る」という結果に過ぎず、高さ上限を目標にした計算ではない。
function _packPalletLayered(remainingTypes, pw, pd, maxH, mode, maxWeight) {
  const EPS = 1e-6;
  const placed = [];
  const budget = { left: maxWeight > 0 ? maxWeight : Infinity };   // このパレットの残り許容重量
  let z = 0;
  while (true) {
    const headroom = maxH - z;
    if (headroom <= EPS) break;
    const avail = remainingTypes.filter(r => r.qty > 0 && r.h <= headroom + EPS && (!r.noStack || z < EPS));
    if (!avail.length) break;

    const candidateHeights = [...new Set(avail.map(r => r.h))];
    let best = null;
    for (const h0 of candidateHeights) {
      let layerH = h0;
      // 床置き限定（段積み不可）の品種は z===0 の今しか置けない。選んだ段高がその品種の
      // 高さ未満だと配置チャンスを逃して積み残しになってしまうため、必要なら段高を押し上げる。
      if (z < EPS) {
        const noStackMaxH = avail.reduce((m, r) => r.noStack ? Math.max(m, r.h) : m, 0);
        if (noStackMaxH > layerH) layerH = noStackMaxH;
      }
      const layerCandidates = avail.filter(r => r.h <= layerH + EPS).map(r => ({ ...r }));
      const trialBudget = { left: budget.left };
      const { placements, consumed } = _trimLayerByWeight(layerCandidates, _fillLayerFootprint(layerCandidates, pw, pd, mode), trialBudget);
      if (!placements.length) continue;

      const trialRemaining = remainingTypes.map(r => ({ ...r }));
      consumed.forEach((cnt, ci) => {
        const idx = layerCandidates[ci].idx;
        trialRemaining.find(r => r.idx === idx).qty -= cnt;
      });
      const thisLayerPlaced = placements.map(pl => {
        const type = layerCandidates[pl.ci];
        return { x: pl.x, y: pl.y, z, w: pl.w, d: pl.d, h: type.h, typeIndex: type.idx };
      });
      // 比較用の見積もりシミュレーションは別クローンで行い、実際に採用する
      // trialRemaining（＝この1段だけ消費した状態）には影響させない
      const lookaheadRemaining = trialRemaining.map(r => ({ ...r }));
      const restPlaced = _packGreedyContinue(lookaheadRemaining, pw, pd, maxH, z + layerH, mode, { left: trialBudget.left });
      const total = thisLayerPlaced.length + restPlaced.length;

      if (!best || total > best.total) {
        best = { total, layerH, thisLayerPlaced, trialRemaining, budgetLeft: trialBudget.left };
      }
    }

    if (!best) break; // どの高さを試しても1個も入らない→無限ループ防止で打ち切り
    placed.push(...best.thisLayerPlaced);
    remainingTypes.forEach((r, i) => { r.qty = best.trialRemaining.find(x => x.idx === r.idx).qty; });
    budget.left = best.budgetLeft;
    z += best.layerH;
  }
  return placed;
}

// 複数品種・複数個数の貨物を、1パレット分ずつ _packPalletLayered で詰め切るまで
// パレットを積み増していく（1 つのやり方 mode での全体の計算）。
// 1 回の計算で作るパレットの上限（多すぎる箱で画面が止まらないように）。これを超える分は計算しない
const _PALLET_MAX_BINS = 60;
function _packPalletsOnce(cargo, pw, pd, maxH, maxBins, mode, maxWeight) {
  maxBins = maxBins || _PALLET_MAX_BINS;
  const remaining = cargo.map((r, i) => ({ idx: i, l: r.bl, w: r.bw, h: r.bh, weight: r.weight || 0, qty: Math.max(1, parseInt(r.qty, 10) || 1), noStack: r.rowNoStack }));
  const bins = [];
  while (remaining.some(r => r.qty > 0) && bins.length < maxBins) {
    const placed = _packPalletLayered(remaining, pw, pd, maxH, mode, maxWeight);
    if (!placed.length) break; // どの個体も1つも入らない（単体でサイズ・重量超過）→無限ループ防止
    const countByOrig = {};
    let binWeight = 0;
    let usedVolume = 0;
    placed.forEach(p => {
      countByOrig[p.typeIndex] = (countByOrig[p.typeIndex] || 0) + 1;
      binWeight += cargo[p.typeIndex].weight || 0;
      usedVolume += p.w * p.d * p.h;
    });
    const containerVolume = pw * pd * maxH;
    bins.push({
      placed, countByOrig, binWeight,
      utilization: containerVolume > 0 ? (usedVolume / containerVolume * 100) : 0,
    });
  }
  const leftoverByOrig = {};
  remaining.forEach(r => { if (r.qty > 0) leftoverByOrig[r.idx] = r.qty; });
  return { bins, leftoverByOrig };
}

// パレット全体の計算：段の敷き詰め方を変えた複数のやり方（従来のギロチンのみ／ギロチン＋MaxRects…）でそれぞれ
// 最後まで詰め、積み残しが少なく・パレット数が少ないものを採用する（先頭は従来のやり方なので、従来より悪くならない）。
// opts.maxWeight：1 パレットの最大積載重量 kg（0／未指定＝制限なし。超えないようにパレットを分ける）
// opts.legacy：従来のやり方だけ（比較・試験用）
const _PALLET_EXTRA_BUDGET_MS = 2500;   // 2 つ目以降のやり方を試す時間の目安（大量の貨物で重くならないように）
function _packPalletsLayered(cargo, pw, pd, maxH, maxBins, opts) {
  opts = opts || {};
  const maxWeight = opts.maxWeight > 0 ? opts.maxWeight : 0;
  const t0 = Date.now();
  let best = _packPalletsOnce(cargo, pw, pd, maxH, maxBins, 'guillotine', maxWeight);
  if (opts.legacy) return best;
  const unplaced = r => Object.values(r.leftoverByOrig).reduce((a, b) => a + b, 0);
  const lastMs = Date.now() - t0;
  const r2 = (Date.now() - t0) + lastMs * 3 <= _PALLET_EXTRA_BUDGET_MS ? _packPalletsOnce(cargo, pw, pd, maxH, maxBins, 'best', maxWeight) : null;
  if (r2 && (unplaced(r2) < unplaced(best) || (unplaced(r2) === unplaced(best) && r2.bins.length < best.bins.length))) best = r2;
  return best;
}

// ================================================================
//  バンニング計算 + 3D積み付けプレビュー
// ================================================================

let _van3dSeq = 0;

function calcVanning() {
  const { unit, factor } = getUnitConversion('van-unit', 'cm');
  // maxPay: 海上輸送（ISO規格）ベースのペイロード上限。ドアtoドア含む場合は
  // 道路法軸重制限により 20'GP は 21,500 kg（shared/calc.js の値）が目安。
  // 20ft/40ft Dry・40ft HC は内寸で厳密に収まる前提。
  // Flat Rack・Open Top は側壁/屋根が無く、規格寸法を超える貨物（はみ出し）を
  // 前提とした特殊コンテナのため、openAxes に指定した軸は寸法超過でも
  // 積み残し扱いにせず「はみ出し」として検知・3D表示する（packContainer側）。
  // 寸法は目安（ISO規格・代表値）。船社により若干異なるため現場で確認してください。
  const CONT = {
    '20ft':{l:589,w:235,h:239,maxPay:28000,label:'20ft Dry'},
    '40ft':{l:1203,w:235,h:239,maxPay:26500,label:'40ft Dry'},
    '40hc':{l:1203,w:235,h:269,maxPay:26500,label:'40ft HC'},
    '20ot':{l:589,w:235,h:231,maxPay:28000,label:'20ft Open Top',openAxes:['h']},
    '40ot':{l:1203,w:235,h:231,maxPay:26500,label:'40ft Open Top',openAxes:['h']},
    '20fr':{l:589,w:228,h:200,maxPay:30000,label:'20ft Flat Rack',openAxes:['l','w','h']},
    '40fr':{l:1203,w:228,h:200,maxPay:40000,label:'40ft Flat Rack',openAxes:['l','w','h']},
  };
  // 国内の陸送を含むときの重量の目安（shared/calc.js の containerSpecs と同じ値。道路法・軸重を考えた実務の上限）。
  // 上の maxPay は海上だけ（ISO）の値なので、ドア・ツー・ドアの案件では 20ft が 21,500 kg/本 を超えると陸送で積めないことがある。
  // 見積のコンテナ目安（21,500 kg）と食い違って見えないよう、結果に両方を並べる（docs/バグ台帳.md J の持ち越し分）。
  const _roadKg = (() => {
    const specs = (window.SharedCalc && SharedCalc.containerSpecs) || [];
    const get = k => (specs.find(x => x.key === k) || {}).maxKg || 0;
    const g20 = get('20gp') || 21500, g40 = get('40gp') || 26500;
    return { '20ft': g20, '20ot': g20, '40ft': g40, '40hc': get('40hc') || g40, '40ot': g40 };
  })();
  // 本数 n 本で積む総重量 kg が、国内陸送の目安を超えるか（海上の上限より低い種類だけ）
  const roadInfo = (c, key, kg, n) => {
    const r = _roadKg[key];
    if (!r || r >= c.maxPay || !(kg > 0)) return { line: '', warn: '' };
    const lim = r * (n || 1);
    return {
      line: `／国内陸送あり ${lim.toLocaleString()} kg`,
      warn: kg > lim ? ' <span style="color:#b45309;font-size:12px;">🚚 陸送の目安超え</span>' : ''
    };
  };
  const roadFoot = '<p style="font-size:12px;color:#718096;margin-top:4px;">※ 重量の「上限」は海上だけ（ISO）の値です。国内の陸送があるときは 20ft で 21,500 kg/本 が目安です（見積のコンテナ目安と同じ値）。</p>';
  const globalNoStack = document.getElementById('van-no-stack').checked;
  const PERMS   = [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];

  // 行データを収集（段積み可否は per-row）。cm 換算で計算式に投入
  const wrap    = document.getElementById('van-rows-wrap');
  const rowEls  = wrap.querySelectorAll('.calc-multi-row');
  const cargo   = [], skipped = [];
  for (const row of rowEls) {
    const blInput = parseFloat(row.querySelector('[data-key="l"]').value);
    const bwInput = parseFloat(row.querySelector('[data-key="w"]').value);
    const bhInput = parseFloat(row.querySelector('[data-key="h"]').value);
    const bkg     = parseFloat(row.querySelector('[data-key="weight"]').value) || 0;
    const qty     = Math.max(0, parseInt(row.querySelector('[data-key="qty"]').value) || 0);
    // 寸法が足りない（0・マイナス）行は外す。入力のある行を外したときは知らせる（以前は黙って外していた）
    if (_badDims(blInput,bwInput,bhInput)) { if (_rowHasInput(row)) skipped.push([...rowEls].indexOf(row) + 1); continue; }
    const meta = getRowMeta(row);
    const rowNoStack = globalNoStack || meta.stack === 'ng';
    const bl = blInput * factor, bw = bwInput * factor, bh = bhInput * factor;
    cargo.push({ bl, bw, bh, blInput, bwInput, bhInput, bkg, qty, rowNoStack, ...meta });
  }
  if (cargo.length === 0) { quoteShowToast('⚠️ 貨物の寸法を入力してください', 'warning'); return; }
  _warnSkipped(skipped);

  // ── 単品モード（従来動作 + SVG）──────────────────────────
  if (cargo.length === 1) {
    const { bl, bw, bh, blInput, bwInput, bhInput, bkg, qty, rowNoStack, packing, stackLabel } = cargo[0];
    const dims = [bl,bw,bh];
    const cCBM = (bl*bw*bh)/1e6;

    const contRows = Object.entries(CONT).map(([key,c]) => {
      const contCBM = (c.l*c.w*c.h)/1e6;
      let maxPer = 0;
      PERMS.forEach(p => {
        const vLayers = rowNoStack ? Math.min(1, Math.floor(c.h/dims[p[2]])) : Math.floor(c.h/dims[p[2]]);
        const q = Math.floor(c.l/dims[p[0]])*Math.floor(c.w/dims[p[1]])*vLayers;
        if (q>maxPer) maxPer=q;
      });
      // 1個も入らない（箱がコンテナより大きい）ときは本数を計算せず Infinity にして「積載不可」と表示する
      const need    = qty>0 ? (maxPer>0 ? Math.ceil(qty/maxPer) : Infinity) : null;
      const used    = Math.min(maxPer, qty||maxPer);
      const util    = (cCBM*used/contCBM*100).toFixed(1);
      const totalKg = bkg>0&&qty>0 ? qty*bkg : bkg>0 ? maxPer*bkg : null;
      const overW   = totalKg && need && totalKg > c.maxPay*need;
      return {key,c,maxPer,contCBM,need,util,totalKg,overW};
    });

    let rec;
    if (qty>0) {
      const ok = contRows.filter(r=>!r.overW);
      rec = (ok.length?ok:contRows).reduce((b,r)=>r.need<b.need?r:b);
    } else {
      rec = contRows.reduce((b,r)=>parseFloat(r.util)>parseFloat(b.util)?r:b);
    }

    const cardsHtml = contRows.map(r => {
      const isRec = r.key===rec.key;
      const badge = isRec ? '<span style="background:#d4edda;color:#155724;font-size:12px;font-weight:700;padding:2px 6px;border-radius:4px;margin-left:6px;">✅ 推奨</span>' : '';
      const noFit = r.maxPer <= 0;
      const main  = noFit ? '積載不可（箱がコンテナより大きい）' : r.need ? `${r.need} 本必要` : `最大 ${r.maxPer.toLocaleString()} 個/本`;
      const road  = (r.totalKg && !noFit) ? roadInfo(r.c, r.key, r.totalKg, r.need) : { line: '', warn: '' };
      const kgLine= (r.totalKg && !noFit) ? `概算 ${r.totalKg.toLocaleString()} kg／上限 ${(r.c.maxPay*(r.need||1)).toLocaleString()} kg${road.line}` : '';
      const warn  = (r.overW ? ' <span style="color:#e53e3e;font-size:12px;">⚠️ 重量超過</span>' : '') + (r.overW ? '' : road.warn);
      return `<div class="calc-item ${isRec?'hl':''}">
        <div class="calc-item-label">${r.c.label}${badge}</div>
        <div class="calc-item-value" style="font-size:14px;">${main}${warn}</div>
        <div style="font-size:12px;color:#718096;margin-top:3px;">CBM使用率 ${r.util}%　${kgLine}</div>
      </div>`;
    }).join('');

    const inputLine = formatRowInputSummary([
      `${blInput}×${bwInput}×${bhInput}${unit}`,
      `${bkg}kg`,
      packing,
      rowNoStack ? '段積み不可' : stackLabel,
      qty>0 ? `× ${qty}個` : ''
    ]);
    const van3dId = `van3d-host-${++_van3dSeq}`;
    appendCalcResult('van-result',
      renderInputEcho(inputLine) +
      `<div class="calc-row">${cardsHtml}</div>
      <p style="font-size:12px;color:#718096;margin-top:10px;">※ ダンネージなしの理論値。実際の積み付けは現場でご確認ください。</p>
      ${bkg > 0 ? roadFoot : ''}
      <div style="margin-top:12px;font-size:12px;font-weight:700;color:var(--text-md);">🧊 3D積み付けプレビュー</div>
      <div id="${van3dId}"></div>`,
      inputLine, { pdfTitle: 'バンニング計算結果' });
    window.Vanning3D && window.Vanning3D.mountPreview('#'+van3dId, cargo, CONT, rec.key);
    return;
  }

  // ── 複数品種モード（CBM/重量ベース推定）──────────────────
  // 品種ごとに per-container 最大数も計算して内訳に使う（段積み可否は行単位）
  let totalCBM = 0, totalKg = 0, totalQty = 0;
  const cargoDetail = cargo.map(({ bl, bw, bh, blInput, bwInput, bhInput, bkg, qty, rowNoStack, packing, stackLabel }) => {
    const cCBM = (bl*bw*bh)/1e6;
    const dims = [bl,bw,bh];
    // 各コンテナタイプの最大積載数（行ごとの段積み可否を反映）
    const maxPerCont = {};
    Object.entries(CONT).forEach(([key, c]) => {
      let maxPer = 0;
      PERMS.forEach(p => {
        const vLayers = rowNoStack ? Math.min(1, Math.floor(c.h/dims[p[2]])) : Math.floor(c.h/dims[p[2]]);
        const q = Math.floor(c.l/dims[p[0]])*Math.floor(c.w/dims[p[1]])*vLayers;
        if (q>maxPer) maxPer=q;
      });
      maxPerCont[key] = maxPer;
    });
    const subtotalCBM = cCBM * (qty || 1);
    const subtotalKg  = bkg * (qty || 1);
    totalCBM += subtotalCBM;
    totalKg  += subtotalKg;
    totalQty += (qty || 1);
    return { bl, bw, bh, blInput, bwInput, bhInput, bkg, qty, cCBM, subtotalCBM, subtotalKg, maxPerCont, rowNoStack, packing, stackLabel };
  });

  // 品種別内訳HTML
  const detailHtml = cargoDetail.map((r, i) => {
    const lbl = formatRowInputSummary([
      `${r.blInput}×${r.bwInput}×${r.bhInput}${unit}`,
      r.bkg>0?`${r.bkg}kg`:'',
      r.packing,
      r.rowNoStack?'段積み不可':'',
      `× ${r.qty || 1}個`   // 個数が空の行は 1 個として計算している（小計と同じ数を出す。以前は「× 0個」と出ていた）
    ]);
    return `
    <div style="margin-bottom:6px;">
      <div class="calc-row-label">品種${i+1}　${lbl}</div>
      <div class="calc-row">
        <div class="calc-item"><div class="calc-item-label">小計 CBM</div><div class="calc-item-value">${r.subtotalCBM.toFixed(4)} CBM</div></div>
        ${r.subtotalKg>0?`<div class="calc-item"><div class="calc-item-label">小計 重量</div><div class="calc-item-value">${r.subtotalKg.toLocaleString()} kg</div></div>`:''}
      </div>
    </div>`;
  }).join('');

  // コンテナ比較（CBM 充填ベース。段積み不可行は「床面積 × コンテナ高さ」で空間占有を概算）
  const contRows = Object.entries(CONT).map(([key, c]) => {
    const contCBM = (c.l*c.w*c.h)/1e6;
    let effectiveCBM = 0;
    cargoDetail.forEach(r => {
      if (!r.rowNoStack) {
        effectiveCBM += r.subtotalCBM;
      } else {
        // 段積み不可：最も小さい辺を立てた向きで床面積を最大化、残り 2 辺の積を床面積とする
        const dims = [r.bl, r.bw, r.bh].slice().sort((a, b) => a - b);
        const floorAreaM2 = (dims[1] * dims[2]) / 1e4; // cm² → m²
        effectiveCBM += floorAreaM2 * (c.h / 100) * (r.qty || 1);
      }
    });
    const need    = Math.ceil(effectiveCBM / contCBM);
    const util    = (totalCBM / (contCBM * need) * 100).toFixed(1);
    const overW   = totalKg > 0 && totalKg > c.maxPay * need;
    return { key, c, need, util, totalKg, overW, contCBM, effectiveCBM };
  });

  const ok  = contRows.filter(r => !r.overW);
  let rec = (ok.length ? ok : contRows).reduce((b, r) => r.need < b.need ? r : b);

  // 3D 積み付けで検証：CBM の割り算では分からない、箱の形・向きによる積み残しを反映する。
  // 箱型のコンテナ（Dry／HC）だけが対象（Open Top・Flat Rack ははみ出し前提のため対象外）。
  // 推奨が 3D でも収まれば何もしない。収まらなければ、箱型の各コンテナを 3D で試して、
  // いちばん少ない本数（同数なら CBM 上の本数が少ない方→小さい方）に推奨を切り替える。
  let recNote = '';
  const V3 = window.Vanning3D;
  if (V3 && V3.estimateContainers) {
    const boxy = contRows.filter(r => !r.c.openAxes);
    const check = r => {
      if (r.need3d !== undefined) return;
      const e = V3.estimateContainers(cargo, r.c, { timeBudgetMs: 2500 });
      r.need3d = e.complete ? e.count : null;   // null＝入らない箱がある等で数えられない
    };
    if (!rec.c.openAxes) {
      check(rec);
      if (rec.need3d === null || rec.need3d > rec.need) {
        const firstRec = rec;
        boxy.filter(r => !r.overW || !ok.length).forEach(check);
        const score = r => r.need3d === null ? Infinity : r.need3d;
        const best = boxy.filter(r => !r.overW || !ok.length)
          .reduce((b, r) => (score(r) < score(b) || (score(r) === score(b) && (r.need < b.need || (r.need === b.need && r.contCBM < b.contCBM)))) ? r : b, firstRec);
        if (best !== firstRec) {
          rec = best;
          recNote = `<p style="font-size:12px;color:#b45309;margin-top:6px;">⚠️ CBM 上は ${firstRec.c.label} ${firstRec.need} 本でも、3D 積み付けで検証すると${firstRec.need3d === null ? '入りきらない箱があり' : ` ${firstRec.need3d} 本必要`}でした。3D の結果が少ない <b>${rec.c.label}（${rec.need3d} 本）</b>を推奨にしています。</p>`;
        } else if (firstRec.need3d !== null && firstRec.need3d > firstRec.need) {
          recNote = `<p style="font-size:12px;color:#b45309;margin-top:6px;">⚠️ CBM 上は ${firstRec.need} 本でも、3D 積み付けで検証すると <b>${firstRec.need3d} 本</b>必要でした（箱の形・向きにより積み残しが出ます）。</p>`;
        }
      }
    }
  }

  const cardsHtml = contRows.map(r => {
    const isRec = r.key===rec.key;
    const badge = isRec ? '<span style="background:#d4edda;color:#155724;font-size:12px;font-weight:700;padding:2px 6px;border-radius:4px;margin-left:6px;">✅ 推奨</span>' : '';
    const showN = (r.need3d !== undefined && r.need3d !== null) ? r.need3d : r.need;   // 3D で検証した本数があればそれを表示
    const road  = totalKg>0 ? roadInfo(r.c, r.key, totalKg, showN) : { line: '', warn: '' };
    const kgLine= totalKg>0 ? `概算 ${totalKg.toLocaleString()} kg／上限 ${(r.c.maxPay*showN).toLocaleString()} kg${road.line}` : '';
    const warn  = (r.overW ? ' <span style="color:#e53e3e;font-size:12px;">⚠️ 重量超過</span>' : '') + (r.overW ? '' : road.warn);
    const diff  = (r.need3d !== undefined && r.need3d !== null && r.need3d !== r.need)
      ? `<div style="font-size:12px;color:#b45309;margin-top:2px;">🧊 3D積み付け ${r.need3d} 本（CBM上の目安は ${r.need} 本）</div>`
      : (r.need3d === null ? '<div style="font-size:12px;color:#b45309;margin-top:2px;">🧊 3D積み付け：入りきらない箱があります</div>' : '');
    return `<div class="calc-item ${isRec?'hl':''}">
      <div class="calc-item-label">${r.c.label}${badge}</div>
      <div class="calc-item-value" style="font-size:14px;">${showN} 本必要${warn}</div>
      <div style="font-size:12px;color:#718096;margin-top:3px;">CBM充填率 ${r.util}%　${kgLine}</div>${diff}
    </div>`;
  }).join('');

  const noStackCount = cargoDetail.filter(r => r.rowNoStack).length;
  const stackNote = noStackCount > 0
    ? `<p style="font-size:12px;color:#b45309;margin-top:6px;">⚠️ 段積み不可の品種が ${noStackCount} 件あります（床面積占有を簡易補正）。</p>`
    : '';

  const van3dId = `van3d-host-${++_van3dSeq}`;
  appendCalcResult('van-result',
    `<div style="margin-bottom:10px;">
      <div style="font-size:12px;font-weight:700;color:var(--text-md);margin-bottom:6px;">📦 品種別内訳（合計 ${totalCBM.toFixed(4)} CBM${totalKg>0?' / '+totalKg.toLocaleString()+' kg':''}）</div>
      ${detailHtml}
    </div>
    <div class="calc-row">${cardsHtml}</div>
    ${recNote}
    ${stackNote}
    <p style="font-size:12px;color:#718096;margin-top:10px;">※ 本数は CBM ベースの理論値を 3D 積み付けで検証したものです（箱型コンテナのみ）。混載バンニングは積み合わせ次第で変わります。実際の積み付けは現場でご確認ください。</p>
    ${totalKg > 0 ? roadFoot : ''}
    <div style="margin-top:12px;font-size:12px;font-weight:700;color:var(--text-md);">🧊 3D積み付けプレビュー（推奨コンテナ：${rec.c.label}）</div>
    <div id="${van3dId}"></div>`,
    `${cargo.length}品種 / 合計${totalCBM.toFixed(3)}CBM${globalNoStack?' / 全行段積み不可':noStackCount>0?' / 一部段積み不可':''}`,
    { pdfTitle: 'バンニング計算結果' });
  window.Vanning3D && window.Vanning3D.mountPreview('#'+van3dId, cargo, CONT, rec.key);
}

// ================================================================
//  レート換算
// ================================================================
const RATE_CURRENCIES = {
  JPY:{name:'日本円',          flag:'🇯🇵', dec:0},
  USD:{name:'米ドル',          flag:'🇺🇸', dec:2},
  EUR:{name:'ユーロ',          flag:'🇪🇺', dec:2},
  GBP:{name:'英ポンド',        flag:'🇬🇧', dec:2},
  CNY:{name:'中国人民元',      flag:'🇨🇳', dec:2},
  HKD:{name:'香港ドル',        flag:'🇭🇰', dec:2},
  SGD:{name:'シンガポールドル',flag:'🇸🇬', dec:2},
  KRW:{name:'韓国ウォン',      flag:'🇰🇷', dec:0},
  THB:{name:'タイバーツ',      flag:'🇹🇭', dec:2},
  PLN:{name:'ポーランドズウォティ',flag:'🇵🇱', dec:2},
};
// fetchRates: SharedFX に委譲（見積支援と共通）
async function fetchRates(base) {
  return SharedFX.fetchRates(base);
}

function fmtAmt(v, dec) {
  return v.toLocaleString('ja-JP', {minimumFractionDigits: dec, maximumFractionDigits: dec});
}
function fmtRate(r, dec) {
  if (dec === 0) return r.toFixed(2);
  if (r < 0.001) return r.toFixed(6);
  if (r < 0.1)   return r.toFixed(4);
  return r.toFixed(4);
}

async function calcRate() {
  const from   = document.getElementById('rate-from').value;
  const amount = parseFloat(document.getElementById('rate-amount').value);
  if (isNaN(amount) || amount <= 0) { quoteShowToast('⚠️ 金額を入力してください', 'warning'); return; }

  const status = document.getElementById('rate-status');
  status.textContent = '⏳ レートを取得中...';

  try {
    const rates = await fetchRates(from);
    const ts    = new Date().toLocaleString('ja-JP');
    status.innerHTML = `✅ レート取得完了 <span style="color:#a0aec0;">${ts}</span>`;

    const fromInfo = RATE_CURRENCIES[from];
    const targets  = Object.entries(RATE_CURRENCIES).filter(([code]) => code !== from);
    const cards    = targets.map(([code, info]) => {
      const rate      = rates[code];
      const converted = amount * rate;
      return `<div class="calc-item hl" style="min-width:170px;">
        <div class="calc-item-label">${info.flag} ${code}　${info.name}</div>
        <div class="calc-item-value">${fmtAmt(converted, info.dec)}</div>
        <div style="font-size:12px;color:#718096;margin-top:3px;">1 ${from} = ${fmtRate(rate, info.dec)} ${code}</div>
      </div>`;
    }).join('');

    appendCalcResult('rate-result',
      `<div class="calc-row">${cards}</div>`,
      `${fmtAmt(amount, fromInfo.dec)} ${fromInfo.flag} ${from}`);
  } catch(e) {
    status.textContent = '❌ レート取得に失敗しました。ネットワーク環境を確認してください。';
  }
}

// ================================================================
//  保険料計算
// ================================================================
function calcInsurance() {
  const fob     = parseFloat(document.getElementById('ins-fob').value) || 0;
  const freight = parseFloat(document.getElementById('ins-freight').value) || 0;
  const rate    = parseFloat(document.getElementById('ins-rate').value) || 0;
  if (fob <= 0) { quoteShowToast('⚠️ FOB金額を入力してください', 'warning'); return; }
  if (rate <= 0) { quoteShowToast('⚠️ 保険料率を入力してください', 'warning'); return; }

  const insurable = Math.ceil((fob + freight) * 1.10);  // 保険価額
  const premium   = Math.ceil(insurable * (rate / 100)); // 保険料
  const cif       = fob + freight + premium;             // CIF概算

  const fmt = v => v.toLocaleString('ja-JP');
  const rows = [
    ['FOB金額', `¥${fmt(fob)}`],
    ['運賃', `¥${fmt(freight)}`],
    ['保険価額', `¥${fmt(insurable)}`, '（FOB＋運賃）× 1.10'],
    ['保険料率', `${rate}%`],
    ['保険料', `¥${fmt(premium)}`, '保険価額 × 保険料率'],
    ['CIF概算', `¥${fmt(cif)}`, 'FOB＋運賃＋保険料'],
  ];
  const tableRows = rows.map(([lbl,val,note]) =>
    `<tr><td style="padding:5px 10px;color:#4a5568;width:140px;">${lbl}</td>
         <td style="padding:5px 10px;font-weight:600;text-align:right;">${val}</td>
         <td style="padding:5px 10px;font-size:12px;color:#718096;">${note||''}</td></tr>`
  ).join('');
  appendCalcResult('ins-result',
    `<table style="width:100%;border-collapse:collapse;">${tableRows}</table>`,
    `FOB ¥${fmt(fob)} / 運賃 ¥${fmt(freight)} / 料率 ${rate}% → 保険料 ¥${fmt(premium)}`
  );
}

// ================================================================
//  関税・消費税計算
// ================================================================
function calcDuty() {
  const cifRaw   = parseFloat(document.getElementById('duty-cif').value)   || 0;
  const hs       = document.getElementById('duty-hs').value.trim();
  const dutyRate = parseFloat(document.getElementById('duty-rate').value)  || 0;
  const extraRate= parseFloat(document.getElementById('duty-extra').value) || 0;
  const lowMode  = document.getElementById('duty-low-mode')?.value || 'none';
  if (cifRaw <= 0) { quoteShowToast('⚠️ 課税価格（CIF）を入力してください', 'warning'); return; }

  // 少額免税モード：1 万円以下なら関税・消費税ともに 0（個人輸入は別表のため要確認）
  if (lowMode === 'micro' && cifRaw <= 10000) {
    const fmt0 = v => v.toLocaleString('ja-JP');
    const note = '少額免税モード適用：課税価格 10,000 円以下のため関税・消費税は免除（関税定率法第 14 条 18 号）。<br>※個人使用目的・該当除外品（酒税・たばこ等）は別表で要確認。';
    appendCalcResult('duty-result',
      `<div style="padding:14px;background:#d4edda;border:1px solid #5a8a52;border-radius:6px;font-size:12px;color:#155724;line-height:1.7;">
         <strong>🌿 少額免税適用</strong><br>
         課税価格：¥${fmt0(cifRaw)}<br>
         関税：¥0／消費税：¥0／地方消費税：¥0<br>
         <span style="font-size:12px;">${note}</span>
       </div>`,
      `少額免税 / CIF ¥${fmt0(cifRaw)} → 税合計 ¥0`);
    return;
  }
  // 簡易税率モード：20 万円以下で概算ガイドを表示（実適用は税関ルール参照）
  const simpleMode = (lowMode === 'simple' && cifRaw <= 200000);

  // 課税価格: 1,000円未満切り捨て
  const cifBase = Math.floor(cifRaw / 1000) * 1000;

  // 小数の誤差で切り捨てが 1 段下がらないよう、小数 6 桁で丸めてから切り捨てる
  // （例：¥100,000 × 4.1% は 4099.9999… と計算され、以前は ¥4,000 になっていた）
  const floor100 = v => Math.floor(Math.round(v * 1e6) / 1e6 / 100) * 100;
  // 関税: 課税価格 × 関税率（100円未満切り捨て）
  const duty    = floor100(cifBase * (dutyRate / 100));
  const extra   = floor100(cifBase * (extraRate / 100));
  const totalDuty = duty + extra;

  // 消費税の課税標準: 課税価格 + 関税（1,000円未満切り捨て）
  const consTaxBase = Math.floor((cifBase + totalDuty) / 1000) * 1000;
  // 消費税（国税）: 課税標準 × 7.8%（100円未満切り捨て）。地方消費税（2.2%＝国税 × 22/78）と合わせて 10%。
  // 以前は国税を 10% で計算したうえに地方消費税を足していて、税が約 28% 多く出ていた。
  const consTax     = floor100(consTaxBase * 0.078);
  // 地方消費税: 消費税 × 22/78（100円未満切り捨て）
  const localTax    = floor100(consTax * (22/78));
  const totalTax    = totalDuty + consTax + localTax;
  const totalCost   = cifRaw + totalTax;

  const fmt = v => v.toLocaleString('ja-JP');
  const pct = (r) => r > 0 ? ` (${r}%)` : ' (0%)';
  const hsNote = hs ? ` ／ HSコード: ${hs}` : '';

  const rows = [
    ['課税価格（1000円未満切捨）', `¥${fmt(cifBase)}`, ''],
    ['関税'+pct(dutyRate), `¥${fmt(duty)}`, ''],
    ['追加関税'+pct(extraRate), `¥${fmt(extra)}`, extra===0?'—':''],
    ['関税合計', `¥${fmt(totalDuty)}`, ''],
    ['消費税課税標準', `¥${fmt(consTaxBase)}`, '（課税価格＋関税合計）1000円未満切捨'],
    ['消費税（国税 7.8%）', `¥${fmt(consTax)}`, '100円未満切捨'],
    ['地方消費税（国税×22/78＝2.2%）', `¥${fmt(localTax)}`, '100円未満切捨'],
    ['▶ 税金合計', `¥${fmt(totalTax)}`, '関税＋消費税＋地方消費税'],
    ['▶ 輸入総コスト概算', `¥${fmt(totalCost)}`, 'CIF（入力値）＋税金合計'],
  ];
  const tableRows = rows.map(([lbl,val,note], i) => {
    const highlight = i >= 7 ? 'background:#f0fff4;font-weight:700;' : '';
    return `<tr style="${highlight}">
      <td style="padding:5px 10px;color:#4a5568;width:210px;">${lbl}</td>
      <td style="padding:5px 10px;font-weight:600;text-align:right;">${val}</td>
      <td style="padding:5px 10px;font-size:12px;color:#718096;">${note}</td></tr>`;
  }).join('');

  const simpleNote = simpleMode
    ? `<div style="margin-top:10px;padding:8px 12px;background:#fff3cd;border-left:3px solid #e8c870;font-size:12px;color:#7a5500;line-height:1.6;">
         💡 <strong>簡易税率モード参考表示</strong>：課税価格 20 万円以下では HS 詳細不要の<strong>少額輸入貨物簡易税率</strong>が選択可。
         代表的な区分（<strong>関税定率法別表附則・2025年4月現在参考値</strong>）：酒類等（除外）・コーヒー類 15%・衣類 10%・履物 30%・一般雑貨 3%。
         上記計算は <strong>通常税率</strong>での試算。実適用時は税関サイトで最新の簡易税率表を確認のこと。毎年4月改定の可能性あり。
       </div>` : '';
  appendCalcResult('duty-result',
    `<table style="width:100%;border-collapse:collapse;">${tableRows}</table>${simpleNote}`,
    `CIF ¥${fmt(cifRaw)} / 関税${dutyRate}%${hsNote} → 税合計 ¥${fmt(totalTax)}`
  );
}
