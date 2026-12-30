// ========== プレビュー・CSV (app-preview.js) ==========

  // 消費税率（プレビュー）：標準 10% 固定。
  // 課否は行ごとの「課税」チェック（data-taxed）で制御するモデル。
  // （旧「輸出免税（0%）を適用」全体チェックは廃止。行単位の課税/非課税で表現する）
  const PV_TAX_RATE_DEFAULT = 0.10;
  function getEffectiveTaxRate() {
    return PV_TAX_RATE_DEFAULT;
  }

  // 行の利益（売 - 仕入）を算出。仕入通貨(pc)と売通貨(bc)が異なる場合、
  // bill・cost をそのまま引き算すると異なる通貨の数値を混同した無意味な値になるため、
  // 両方を JPY 換算してから差し引く（row.js の calc() と同じ考え方）。
  function _rowProfit(bill, cost, bc, pc) {
    if (bc && pc && bc !== pc && typeof toJPY === 'function') {
      return Math.ceil(toJPY(bill, bc) - toJPY(cost, pc));
    }
    return bill - cost;
  }

  // 発行日の当日補完（御見積書 _todayIso と同じ JST 日付）。
  // 御見積書・Excel・TSV で発行日の扱いを統一するために使用。
  function _pvTodayIso() {
    return new Date().toLocaleDateString('sv', { timeZone: 'Asia/Tokyo' }); // "YYYY-MM-DD" JST
  }

  // ========== プレビュー＆エクスポート ==========
  function getQuoteHeader() {
    return {
      ref:        document.getElementById('qf-ref')?.value || '',
      customer:   document.getElementById('qf-customer')?.value || '',
      person:     document.getElementById('qf-person')?.value || '',
      date:       document.getElementById('qf-date')?.value || '',
      validUntil: document.getElementById('qf-valid-until')?.value || '',
      status:     document.getElementById('qf-status')?.value || '下書き中',
    };
  }

  // 担当者名に敬称（既定：様）を付与。既に様/さん/御中/殿 等が付いていれば追加しない。
  // ファイル名生成には敬称を付けない（buildFileName は raw を使用）。
  // スペース（半角/全角）を含む場合は「会社名＋氏名」とみなし、最後のトークンの後ろに「様」を付ける。
  // 名前にもう敬称が付いているか（日本語は後ろ・英語は前）。全角で打っても同じに扱う。「各位」「部長」なども重ねない（二重の敬称にしない）
  const _pnHas = s => { const n = String(s || '').normalize('NFKC').trim(); return /(様|さま|サマ|さん|御中|殿|先生|各位|社長|部長|課長|係長|主任|所長|支店長|Mr\.|Ms\.|Mrs\.|Dear)\s*$/i.test(n) || /^(Dear\s+)?(Mr|Ms|Mrs|Dr|Miss)(\.\s*|\s+)(\/\s*(Mr|Ms|Mrs)\.?\s*)?\S/i.test(n) || /^Dear\s/i.test(n); };
  function formatPersonWithHonorific(name) {
    const n = (name || '').trim();
    if (!n) return '';
    if (_pnHas(n)) return n;
    if (/[\s　]/.test(n)) {
      const tokens = n.split(/[\s　]+/);
      const last = tokens.pop();
      return tokens.join(' ') + ' ' + last + ' 様';
    }
    return n + ' 様';
  }
  // プリセットカード（ブラウザ保存／チーム共有）でも敬称表示に使うため公開
  window.formatPersonWithHonorific = formatPersonWithHonorific;
  // お客様マスターの担当者（氏名が一致する人）の所属部署・課と役職。ご担当者欄でマスターの候補を選ぶ（＝氏名がマスターの担当者と一致する）と
  // 宛先に出す。敬称（様など）・空白の違いは無視して照合。見つからなければ null
  // お客様マスターの担当者のうち、氏名が一致する人（敬称・空白の違いは無視）。見つからなければ null
  function getRecipientContact(company, person) {
    const co = (company || '').trim(), pn = (person || '').trim();
    if (!co || !pn || typeof window.mdGet !== 'function' || typeof window.mdContactsOf !== 'function') return null;
    const rec = (window.mdGetCanon || window.mdGet)('customer', co);
    if (!rec) return null;
    const norm = s => String(s || '').replace(/[\s　]+/g, '').replace(/(様|さま|さん|殿)$/, '');
    const key = norm(pn);
    return window.mdContactsOf(rec.details).find(x => x && (norm(x.name) === key || (x.nameEn && norm(x.nameEn) === key))) || null;
  }
  window.getRecipientContact = getRecipientContact;
  function getRecipientExtra(company, person) {
    const c = getRecipientContact(company, person);
    if (!c || !(c.dept || c.title)) return null;
    return { dept: (c.dept || '').trim(), title: (c.title || '').trim() };
  }
  window.getRecipientExtra = getRecipientExtra;
  // 宛先の敬称（2026-12）。決め方：この案件の選択（#qf-person-honor／#qf-person-honor-en）＞ マスターの担当者（honor／honorEn）＞ 自動。
  //   日本語：自動＝担当者があれば「様」、会社だけなら「御中」。'none'＝付けない。
  //   英語：自動＝「Mr./Ms.」（性別が分からなくても失礼にならない書き方・2026-12 ユーザーの判断）。'none'＝付けない。
  //   名前の末尾に敬称を手で書いてあれば（山田様・Mr. など）足さない（pnHas）
  const HONOR_JA = ['様', '殿', '御中'], HONOR_EN = ['Mr.', 'Ms.', 'Mrs.', 'Dr.'];
  function getRecipientHonor(company, person) {
    const pn = (person || '').trim();
    const c = getRecipientContact(company, person) || {};
    const sel = id => (document.getElementById(id)?.value || '').trim();
    const pick = (caseV, masterV, list) => {
      if (caseV === 'none' || list.includes(caseV)) return caseV;
      if (masterV === 'none' || list.includes(masterV)) return masterV;
      return '';
    };
    const vj = pick(sel('qf-person-honor'), String(c.honor || ''), HONOR_JA);
    const ve = pick(sel('qf-person-honor-en'), String(c.honorEn || ''), HONOR_EN);
    const ja = vj === 'none' ? '' : (vj || (pn ? '様' : '御中'));
    return {
      ja, en: ve === 'none' ? '' : (ve || 'Mr./Ms.'), contact: getRecipientContact(company, person),
      pnHas: _pnHas(pn),
    };
  }
  window.getRecipientHonor = getRecipientHonor;
  // 見積の宛先の担当者名＋敬称（日本語）。プレビュー・Excel・ファイル名など 1 行で出す所に使う。「御中」「付けない」のときは名前だけ
  function formatRecipientPerson(company, person) {
    const pn = (person || '').trim();
    if (!pn) return '';
    const h = getRecipientHonor(company, pn);
    if (h.pnHas || !h.ja || h.ja === '御中') return pn;
    return pn + ' ' + h.ja;
  }
  window.formatRecipientPerson = formatRecipientPerson;

  // プレビュー上の発行日／有効期限編集 → フォーム(qf-date / qf-valid-until)へ同期
  window.pvSyncDate = function (which, val) {
    var id = which === 'valid' ? 'qf-valid-until' : 'qf-date';
    var el = document.getElementById(id);
    if (!el) return;
    if (id === 'qf-valid-until') {
      // プレビュー側の日付ピッカーで実際の日付が選ばれたら SPOT 表記を解除して通常の日付欄に戻す
      var isIsoDate = !val || /^\d{4}-\d{2}-\d{2}$/.test(val);
      el.type = isIsoDate ? 'date' : 'text';
      el.closest('.qf-valid-until-row')?.classList.toggle('qf-mode-spot', !isIsoDate);
    }
    el.value = val;
    el.dispatchEvent(new Event('change', { bubbles: true }));   // 自動保存・有効期限警告などを発火
    // 表計算・御見積書の両入力欄を同期（どちらから編集しても揃える）
    var docId = which === 'valid' ? 'pvDocValid' : 'pvDocDate';
    var docEl = document.getElementById(docId);
    if (docEl) {
      if (which === 'valid') docEl.type = el.type;
      if (docEl.value !== val) docEl.value = val;
    }
    // 御見積書レイアウト表示中なら、発行日／有効期限の変更を即反映するため再描画
    var box = document.getElementById('previewBox');
    if (box && box.classList.contains('layout-doc') && typeof renderDocPreview === 'function') {
      renderDocPreview();
    }
  };

  /**
   * ファイル名生成: REF_引き合い元_担当.<ext>
   * 入力がある項目だけ使用。すべて空なら "見積もり_YYYYMMDD"
   */
  function isSensitiveOn() {
    return ['pay', 'cd', 'mk', 'profit'].some(k => {
      const chk = document.querySelector(`.pv-col-chk[data-col="${k}"]`);
      return chk && chk.checked;
    });
  }

  function buildFileName(ext) {
    const hdr   = getQuoteHeader();
    const today = new Date().toLocaleDateString('sv', { timeZone: 'Asia/Tokyo' }).replace(/-/g, '');
    const safe  = s => s.replace(/[\/\\:*?"<>|\t\n\r]/g, '_').replace(/_+/g, '_').trim().slice(0, 40);
    const cond = getConditions();
    const mode = safe(cond.mode || '');
    // 複数の物量パターンを使っている案件では、現在出力対象のパターン名もファイル名に
    // 反映する（パターンA/Bをそれぞれ出力したときに上書きし合わないように）
    const patternName = (typeof window.getActivePatternName === 'function') ? window.getActivePatternName() : null;
    const parts = [hdr.ref, hdr.customer, mode, hdr.person, patternName].map(safe).filter(Boolean);
    const prefix = isSensitiveOn() ? '[社内用]_' : '[客先]_';
    return prefix + (parts.length ? parts.join('_') : '見積もり_' + today) + '.' + ext;
  }

  // 幅（売単価〜上限）の単価文字列（Excel/CSV 用。「1,000〜2,500」）。幅なしなら null
  function _rgRaw(d) {
    const rg = (typeof rowRange === 'function') ? rowRange(d.bp, d.bphi) : null;
    if (!rg) return null;
    const dec = (d.bc && d.bc !== 'JPY') ? 2 : 0;
    const f = n => Number(n).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    return f(rg.lo) + '〜' + f(rg.hi);
  }

  function collectAllRows() {
    const rows = [];
    // 物量パターン別の出力（FCL案／LCL案の併記）：window._outputPatternView が設定されている間は、
    // そのパターンに記録された数量・表示/非表示・サブコン含む/除外を当てはめた状態で収集する
    const _pv = (window._outputPatternView != null && typeof window.patternRowStates === 'function')
      ? window.patternRowStates(window._outputPatternView) : null;
    const _hiddenParents = new Set();   // 見積書に出さない明細の行 id（子リマークも一緒に隠すため）
    document.querySelectorAll('#tableBody tr').forEach(tr => {
      if (tr.dataset.virtual) return;         // サブコングループヘッダー（仮想行）はスキップ
      const _st = _pv ? _pv.get(tr.id) : null;
      if (_pv ? !!(_st && _st.excluded) : tr.dataset.excluded === '1') return; // 除外グループはスキップ
      if (_pv && tr.dataset.type === 'subtotal') return;   // 手動の小計行は現在表示中のパターンの値しか持たないため、他パターンの出力では省く
      if (tr.dataset.type === 'subtotal') {
        const label       = tr.querySelector('.subtotal-label')?.value || '';
        const billingText = tr.querySelector('.subtotal-group-billing')?.textContent?.trim() || '—';
        const subtotalText= tr.querySelector('.subtotal-group-subtotal')?.textContent?.trim() || '—';
        // 利益額は .stp-amt から読む（粗利率の small を含めない）。粗利率は dataset から
        const profitText  = (tr.querySelector('.subtotal-group-profit .stp-amt')
                           || tr.querySelector('.subtotal-group-profit'))?.textContent?.trim() || '—';
        const marginPct   = tr.dataset.marginPct || '';
        rows.push({ _type: 'subtotal', label, billingText, subtotalText, profitText, marginPct });
        return;
      }
      if (tr.dataset.type === 'remark') {
        const text = tr.querySelector('.remark-row-input')?.value || '';
        // 明細の下に付けたリマーク（子リマーク）は、親の明細が見積書に出ないなら一緒に出さない
        const _pid = tr.dataset.parentId;
        const _hideQuote = !!(_pid && _hiddenParents.has('row-' + _pid));
        rows.push({ _type: 'remark', text, internal: tr.dataset.internal === '1', parentId: _pid || '', _hideQuote, _rid: tr.id });
        return;
      }
      if (tr.dataset.type === 'internal') return; // 社内メモ行は全出力対象外
      const id     = tr.id.replace('row-', '');
      const taxed  = document.getElementById(`tx-${id}`)?.checked || false;
      const cat    = document.getElementById(`cat-${id}`)?.value || '';
      const name   = document.getElementById(`nm-${id}`)?.value || '';
      const pq     = _st ? _st.qty : val(`pq-${id}`);
      const un     = document.getElementById(`un-${id}`)?.value || '';
      const pc     = document.getElementById(`pc-${id}`)?.value || '';
      const pp     = val(`pp-${id}`);
      const cd     = val(`cd-${id}`);
      const bq     = _st ? _st.qty : val(`bq-${id}`);   // 売数量は仕入数量に連動（onPay）
      const bc     = document.getElementById(`bc-${id}`)?.value || '';
      const bp     = val(`bp-${id}`);
      const mk     = val(`mk-${id}`);
      const cost   = applyRowMin(pq * pp, id, 'cost');   // ミニマム（最低料金）があれば、それを下回らない
      const bill   = applyRowMin(bq * bp, id, 'sell');
      const profit = _rowProfit(bill, cost, bc, pc);
      const note   = document.getElementById(`nt-${id}`)?.value || '';
      const sv     = document.getElementById(`sv-${id}`)?.value || '';
      const pt     = document.getElementById(`pt-${id}`)?.value || '';
      const uid    = document.getElementById(`uid-${id}`)?.value || '';
      // 有効期限（vf/vt）はサーチャージ専用。他カテゴリは値が残っていても無視する
      const _isSur = cat === 'surcharge';
      const vf     = _isSur ? (document.getElementById(`vf-${id}`)?.value || '') : '';
      const vt     = _isSur ? (document.getElementById(`vt-${id}`)?.value || '') : '';
      const zc     = document.getElementById(`zc-${id}`)?.value === '1';
      const _hideManual = _st ? !!_st.hidden : tr.dataset.hideQuote === '1';   // 手動の見積書非表示
      const _outReason  = tr.dataset.outReason || '';        // 'incoterms'（いまの貿易条件に合わない）／'period'（サーチャージの適用期間外）
      const _outRange   = tr.dataset.outRange === '1';     // 適用期間外（自動・原則客先非表示＋合計除外）
      const _ps         = tr.dataset.profitShare === '1';  // PROFIT SHARE（客先非表示・社内利益に計上）
      const _actual     = tr.dataset.actual === '1';   // 実費（金額未確定・合計除外・単価/金額は「実費」表示）
      const _cond       = tr.dataset.cond === '1';     // 都度請求（発生時のみ・金額は表示・合計に加算しない）
      const _ref        = tr.dataset.refInfo === '1';  // 参考情報（金額は表示・合計に加算しない）
      const _estimate   = tr.dataset.estimate === '1'; // 概算（金額は目安。合計には通常どおり加算する）
      // 客先出力・小計・PDF/Excel/CSV の除外は _hideQuote 一本で判定する（PROFIT SHARE も客先には出さない）。
      // 適用期間外は「参考」指定があれば例外的に出力する（金額は括弧書き・合計外のまま、客先へ参考提示したい場合）
      // 「参考」で出すのは、サーチャージの適用期間外（outReason='period'）だけ。航路未採用・貿易条件外・表示条件外は、
      // その案（パターン）の見積書に出さない（以前は「参考」が付いていると理由を問わず出てしまい、パターン別の出力で他の案の行が混ざった）
      const _hideQuote  = _hideManual || (_outRange && !(_ref && _outReason === 'period')) || _ps;
      if (_hideQuote) _hiddenParents.add(tr.id);
      rows.push({ _type: 'data', taxed, cat, name, pq, un, pc, pp, cd, bq, bc, bp, mk, cost, bill, profit, ppmin: val(`ppmin-${id}`), bpmin: val(`bpmin-${id}`), bphi: val(`bphi-${id}`), note, sv, pt, vf, vt, zc, uid, insInv: (typeof window.rowInsInvoice === 'function' ? window.rowInsInvoice(id) : null), _actual, _ps, _cond, _ref, _estimate, _hideQuote, _hideManual, _outRange, _outReason, _rid: tr.id });
    });
    return rows;
  }

  function collectData() {
    const rows = document.querySelectorAll('#tableBody tr');
    const data = [];
    rows.forEach(tr => {
      if (tr.dataset.virtual) return;          // サブコングループヘッダー（仮想行）はスキップ
      if (tr.dataset.excluded === '1') return;  // 除外グループはスキップ
      if (tr.dataset.hideQuote === '1') return; // 見積書非表示の行はスキップ（合計・CSV から除外）
      // 適用期間外のサーチャージはスキップ（客先合計・CSV から除外）。「参考」指定があれば例外的に出力する
      if (tr.dataset.outRange === '1' && !(tr.dataset.refInfo === '1' && tr.dataset.outReason === 'period')) return;
      if (tr.dataset.profitShare === '1') return; // PROFIT SHARE は客先出力から除外
      if (tr.dataset.type === 'subtotal') return; // 小計行スキップ
      const id     = tr.id.replace('row-', '');
      const taxed  = document.getElementById(`tx-${id}`)?.checked || false;
      const cat    = document.getElementById(`cat-${id}`)?.value || '';
      const name   = document.getElementById(`nm-${id}`)?.value || '';
      const pq     = val(`pq-${id}`);
      const un     = document.getElementById(`un-${id}`)?.value || '';
      const pc     = document.getElementById(`pc-${id}`)?.value || '';
      const pp     = val(`pp-${id}`);
      const cd     = val(`cd-${id}`);
      const bq     = val(`bq-${id}`);
      const bc     = document.getElementById(`bc-${id}`)?.value || '';
      const bp     = val(`bp-${id}`);
      const mk     = val(`mk-${id}`);
      const cost   = applyRowMin(pq * pp, id, 'cost');   // ミニマム（最低料金）があれば、それを下回らない
      const bill   = applyRowMin(bq * bp, id, 'sell');
      const profit = _rowProfit(bill, cost, bc, pc);
      const note   = document.getElementById(`nt-${id}`)?.value || '';
      const sv     = document.getElementById(`sv-${id}`)?.value || '';
      const _actual = tr.dataset.actual === '1';   // 実費（金額未確定）
      const _cond   = tr.dataset.cond === '1';     // 都度請求（発生時のみ・合計外）
      const _ref    = tr.dataset.refInfo === '1';  // 参考情報（金額は表示・合計外）
      data.push({ taxed, cat, name, pq, un, pc, pp, cd, bq, bc, bp, mk, cost, bill, profit, ppmin: val(`ppmin-${id}`), bpmin: val(`bpmin-${id}`), bphi: val(`bphi-${id}`), note, sv, _actual, _cond, _ref, zc: document.getElementById(`zc-${id}`)?.value === '1' });
    });
    return data;
  }

  function getCatLabel(v) {
    return CATEGORIES.find(c => c.value === v)?.label || '';
  }

  // 出力物（PDF/Excel/TSV）のフッターに刻む「為替の出典 / 取得日時」「作成日」メタ情報
  function getFxAuditMeta() {
    const last = localStorage.getItem(SharedStorage.KEYS.FX_LAST_FETCHED);
    // 記録が壊れていても見積書に「Invalid Date」と出さない（バグ台帳 DT-12）
    const fmt = t => { const d = new Date(t); return isNaN(d.getTime()) ? '日時不明' : d.toLocaleString('ja-JP', {year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}); };
    const tail = '／参考値であり、実際の決済レート（TTS等）とは異なります。';
    // 手入力したレート（見積で使っている外貨のうち）。使っている外貨が分からないときは記録のある通貨すべて
    const manual = (typeof getFxManual === 'function') ? getFxManual() : {};
    let used = null;
    try { used = [...new Set(collectData().flatMap(d => [d.pc, d.bc]).filter(c => c && c !== 'JPY'))]; } catch (e) {}
    const manCurs = Object.keys(manual).filter(c => !used || used.includes(c)).sort();
    const manTxt = manCurs.length
      ? manCurs.join('・') + ' は手入力の値（' + fmt(manCurs.map(c => manual[c]).sort().pop()) + ' 入力）' : '';
    const allManual = manCurs.length && used && used.length && used.every(c => manCurs.includes(c));
    let fxLine;
    if (allManual) {
      fxLine = `為替：${manTxt}${tail}`;
    } else if (last) {
      fxLine = `為替：${manTxt ? manTxt + '、その他は ' : ''}open.er-api.com 中値（${fmt(last)} 取得）${tail}`;
    } else {
      // フォールバック（自動取得未実行）。デフォルト値の確認日を必ず明記し、根拠を追えるようにする（台帳 D）
      const asof = (typeof QuoteApp !== 'undefined' && QuoteApp.fx && QuoteApp.fx.DEFAULT_RATES_ASOF) || '';
      fxLine = `為替：${manTxt ? manTxt + '、その他は ' : ''}手動設定値（自動取得未実行${asof ? `・基準レート確認日 ${asof}` : ''}）${tail}`;
    }
    const created = `作成日：${fmt(Date.now())}`;
    // 英語の御見積書用（2026-12）：同じ中身を英語で
    const fmtE = t => { const d = new Date(t), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}/${z(d.getMonth() + 1)}/${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
    const tailE = ' / For reference only; actual settlement rates (TTS etc.) may differ.';
    const manE = manCurs.length ? manCurs.join(', ') + ' entered manually (' + fmtE(manCurs.map(c => manual[c]).sort().pop()) + ')' : '';
    const asofE = (typeof QuoteApp !== 'undefined' && QuoteApp.fx && QuoteApp.fx.DEFAULT_RATES_ASOF) || '';
    const fxLineEn = 'Exchange rates: ' + (allManual ? manE
      : (manE ? manE + '; others ' : '') + (last ? 'open.er-api.com mid rate (as of ' + fmtE(last) + ')' : 'preset rates' + (asofE ? ' (checked ' + asofE + ')' : ''))) + tailE;
    const createdEn = 'Created: ' + fmtE(Date.now());
    return { fxLine, created, fxLineEn, createdEn, hasFresh: !!last, manual: manCurs };
  }

  // 為替キャッシュが 24h 超過しているか
  function isFxStale() {
    const last = localStorage.getItem(SharedStorage.KEYS.FX_LAST_FETCHED);
    if (!last) return true;
    const ageMs = Date.now() - new Date(last).getTime();
    if (!isFinite(ageMs)) return true;   // 記録が壊れて日時が読めないときは「古い」扱い（NaN だと警告が出なくなるため）
    return ageMs > 24 * 60 * 60 * 1000;
  }

  // ========== 出力前バリデーション ==========
  const _WARN_HEADER_IDS = ['qf-ref', 'qf-customer', 'qf-person', 'cond-incoterms'];

  // 「このまま出力」でバリデーションをスキップするフラグ
  let _pvBypassed   = false;
  let _pvWarnItems  = [];   // { msg, focusEl }
  let _pvWarnIdx    = 0;
  let _pvWarnSkipFn = null;

  function _clearPreviewHighlights() {
    document.querySelectorAll('#tab-quote-make .quote-warn-field')
      .forEach(el => el.classList.remove('quote-warn-field'));
    document.querySelectorAll('#tableBody tr.row-warn-price')
      .forEach(tr => tr.classList.remove('row-warn-price'));
  }

  function _applyPreviewHighlights(hdr, cond) {
    _clearPreviewHighlights();
    if (!hdr.ref)      document.getElementById('qf-ref')?.classList.add('quote-warn-field');
    if (!hdr.customer) document.getElementById('qf-customer')?.classList.add('quote-warn-field');
    if (!hdr.person)   document.getElementById('qf-person')?.classList.add('quote-warn-field');
    if (cond && !cond.incoterms && document.getElementById('cond-incoterms')?.value !== '設定なし') document.getElementById('cond-incoterms')?.classList.add('quote-warn-field');   // 「設定なし」は選択済み
    document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(tr => {
      // 客先に出ない行（PROFIT SHARE・見積書に出さない・除外・適用期間外）は確認しない
      if (tr.dataset.virtual || tr.dataset.profitShare === '1' || tr.dataset.hideQuote === '1' || tr.dataset.excluded === '1' || (tr.dataset.outRange === '1' && !(tr.dataset.refInfo === '1' && tr.dataset.outReason === 'period'))) return;
      const nm   = tr.querySelector('[data-field="nm"]');
      const bp   = tr.querySelector('[data-field="bp"]');
      const un   = tr.querySelector('[data-field="un"]');
      const name = (nm?.value || '').trim();
      if (!name) {
        nm?.classList.add('quote-warn-field');
        return;
      }
      const isMemo = ['式','note','memo'].includes(un?.value) || /^[#＃]/.test(name);
      // 0円確認済み（¥0✓）／実費（金額未確定）の行は意図的に単価なし → 警告対象外
      const zc = tr.querySelector('[data-field="zc"]')?.value === '1';
      const ac = tr.querySelector('[data-field="ac"]')?.value === '1';
      if (!isMemo && !zc && !ac && (parseFloat(bp?.value) || 0) === 0) {
        tr.classList.add('row-warn-price');
      }
    });
  }

  // ハイライト済み要素からガイド項目リストを生成
  function _buildWarnItems() {
    const items = [];
    const tryHdr = (id, msg) => {
      const el = document.getElementById(id);
      if (el?.classList.contains('quote-warn-field')) items.push({ msg, focusEl: el });
    };
    tryHdr('qf-ref',         '見積もり番号を入力してください');
    tryHdr('qf-customer',    'お客様名称を入力してください');
    tryHdr('qf-person',      'お客様ご担当者名を入力してください');
    tryHdr('cond-incoterms', 'インコタームズを選択してください');
    document.querySelectorAll('#tableBody tr.row-warn-price').forEach(tr => {
      const nm = tr.querySelector('[data-field="nm"]');
      const pp = tr.querySelector('[data-field="pp"]'); // pp は編集可能
      const name = (nm?.value || '').trim() || '（名称なし）';
      items.push({ msg: `「${name}」の単価を入力してください`, focusEl: pp });
    });
    document.querySelectorAll('#tableBody tr[id^="row-"] [data-field="nm"].quote-warn-field').forEach((nm, i) => {
      items.push({ msg: `${i + 1} 行目: 項目名が空です`, focusEl: nm });
    });
    // 要調査（後で記入）の行が残っていれば出力前に警告
    document.querySelectorAll('#tableBody tr[data-pending="1"]').forEach(tr => {
      const nm = tr.querySelector('[data-field="nm"]');
      const name = (nm?.value || '').trim() || '（名称なし）';
      items.push({ msg: `🔍 「${name}」は要調査（後で記入）のままです`, focusEl: nm });
    });
    return items;
  }

  // 現在のガイド項目にスクロール＋フォーカス
  function _pvWarnGuideFocusCurrent() {
    const item = _pvWarnItems[_pvWarnIdx];
    if (!item) return;
    document.querySelectorAll('#pvWarnGuideList .pv-wg-item').forEach((li, i) =>
      li.classList.toggle('is-current', i === _pvWarnIdx)
    );
    if (item.focusEl) {
      item.focusEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => { item.focusEl.focus(); if (item.focusEl.select) item.focusEl.select(); }, 280);
    }
  }

  function pvWarnGuideNext() {
    if (!_pvWarnItems.length) return;
    _pvWarnIdx = (_pvWarnIdx + 1) % _pvWarnItems.length;
    _pvWarnGuideFocusCurrent();
  }

  function pvWarnGuideSkip() {
    // pvWarnGuideClose() が _pvWarnSkipFn を null にするため、先に控える
    const skipFn = _pvWarnSkipFn;
    _pvWarnAckSig = _pvWarnSig;   // この確認事項は見た（同じなら次から窓を出さない）
    pvWarnGuideClose();
    _clearPreviewHighlights();
    _pvBypassed = true;
    if (typeof skipFn === 'function') skipFn();
  }

  function pvWarnGuideClose() {
    const panel = document.getElementById('pvWarnGuide');
    if (panel) panel.style.display = 'none';
    _pvWarnItems  = [];
    _pvWarnSkipFn = null;
  }

  // 為替レート警告の項目内に埋め込む、その場で更新できるミニ編集フォーム
  // （実際に使用中の通貨のみ・メインの為替レート設定パネルと同じ _fxRates/updateFxRate を共用）
  function _pvWarnFxEditorHtml(currencies) {
    const rows = currencies.map(cur => `
      <label class="pv-wg-fx-item">
        <span class="pv-wg-fx-cur">${escHtml(cur)}</span>
        <input type="number" class="pv-wg-fx-inp" min="0" step="0.01"
               value="${typeof _fxRates !== 'undefined' ? (_fxRates[cur] || '') : ''}"
               oninput="if (typeof updateFxRate === 'function') updateFxRate('${cur}', this.value)"
               onchange="_pvWarnFxRateCommit('${cur}', this.value)" />
        <span class="pv-wg-fx-unit">円</span>
      </label>`).join('');
    return `<div class="pv-wg-fx-editor" onclick="event.stopPropagation()">${rows}` +
      `<button type="button" class="pv-wg-fx-fetch" onclick="pvWarnGuideFxFetch(this)">🔄 今すぐ取得</button></div>`;
  }

  // ミニ編集フォームで手入力された値を確定（＝この場で確認・訂正したとみなし、
  // 「24時間以上前」の判定基準となる最終取得日時も更新して警告を解消する）
  function _pvWarnFxRateCommit(cur, val) {
    if (typeof updateFxRate === 'function') updateFxRate(cur, val);
    localStorage.setItem(SharedStorage.KEYS.FX_LAST_FETCHED, new Date().toISOString());
    if (typeof renderFxPanel === 'function') renderFxPanel();   // メインのFXパネルが開いていれば表示も同期
    _pvWarnRefresh();
  }

  // ミニ編集フォームの「🔄 今すぐ取得」：メインパネルと同じ取得処理を呼び、結果に応じて警告を再評価
  async function pvWarnGuideFxFetch(btn) {
    if (btn) { btn.disabled = true; btn.textContent = '取得中…'; }
    if (typeof doFetchFxRates === 'function') await doFetchFxRates();
    _pvWarnRefresh();
  }

  // 現在のフォーム状態から警告一覧を再計算して表示を更新する。
  // 解消済みなら _openWarnGuide 内の判定でパネルごと自動的に閉じる。
  function _pvWarnRefresh() {
    if (typeof preOutputValidationGate === 'function') preOutputValidationGate('', _pvWarnSkipFn);
  }

  // 同じ見積で、前に［このまま出力］を押したときと確認事項がまったく同じなら、2 回目からは窓を出さずに進める
  // （記録では［このまま出力］115 回・［次の箇所へ］5 回で、直して御見積書で見直すたびに同じ窓をはさんでいた・2026-12）。
  // 確認事項が 1 つでも増えた・変わった・別の見積になったときは、今までどおり窓を出す。
  let _pvWarnSig = '', _pvWarnAckSig = null;
  function _pvWarnSigOf(items) {
    const ref = (document.getElementById('qf-ref')?.value || '').trim();
    const cust = (document.getElementById('qf-customer')?.value || '').trim();
    return ref + '\u0001' + cust + '\u0001' + items.map(i => i.msg).join('\u0002');
  }
  window.pvWarnAckReset = () => { _pvWarnAckSig = null; };
  function _openWarnGuide(skipFn, infoItems = [], label = '') {
    _pvWarnItems  = [..._buildWarnItems(), ...infoItems];
    _pvWarnIdx    = 0;
    _pvWarnSkipFn = skipFn;
    if (_pvWarnItems.length === 0) {
      _clearPreviewHighlights();
      pvWarnGuideClose();
      return true;
    }
    _pvWarnSig = _pvWarnSigOf(_pvWarnItems);
    if (label && _pvWarnAckSig && _pvWarnSig === _pvWarnAckSig) {
      const n = _pvWarnItems.length;
      _clearPreviewHighlights();
      pvWarnGuideClose();
      if (typeof showToast === 'function') showToast('ℹ 確認事項 ' + n + ' 件は前に見たものと同じなので、そのまま進めました');
      return true;
    }
    const panel = document.getElementById('pvWarnGuide');
    if (!panel) return false;
    const fixableCount = _pvWarnItems.filter(i => i.focusEl).length;
    const title = document.getElementById('pvWarnGuideTitle');
    if (title) title.textContent = fixableCount
      ? `${fixableCount} 箇所の入力が必要です`
      : `${_pvWarnItems.length} 件の確認事項があります`;
    const nextBtn = document.getElementById('pvWarnGuideNextBtn');
    if (nextBtn) nextBtn.style.display = _pvWarnItems.length > 1 ? '' : 'none';
    const list = document.getElementById('pvWarnGuideList');
    if (list) {
      list.innerHTML = _pvWarnItems.map((item, i) =>
        `<li class="pv-wg-item${item.focusEl ? '' : ' pv-wg-item-info'}${item.fxCurrencies ? ' pv-wg-item-fx' : ''}${item.ruleLevel ? ' pv-wg-item-rule pv-wg-item-rule-' + item.ruleLevel : ''}" data-idx="${i}">` +
          (item.focusEl
            ? `<span class="pv-wg-item-num">${i + 1}</span>`
            : `<span class="pv-wg-item-icon">ℹ</span>`) +
          `<span>${escHtml(item.msg)}</span>` +
          (item.fxCurrencies ? _pvWarnFxEditorHtml(item.fxCurrencies) : '') +
        `</li>`
      ).join('');
      list.querySelectorAll('.pv-wg-item').forEach(li =>
        li.addEventListener('click', () => {
          _pvWarnIdx = parseInt(li.dataset.idx);
          _pvWarnGuideFocusCurrent();
        })
      );
    }
    panel.style.display = '';
    _placePvWarnGuide();
    _pvWarnGuideFocusCurrent();
    return false;
  }

  // 出力前の確認ガイドを、PDF出力／プレビュー／保存のボタンと、画面下の全体リマークの引き出しに重ならない場所へ置く。
  //   ・ボタンが画面の下寄り（旧画面の右下ドック）：ボタンの上へ避ける（右下に出る）
  //   ・ボタンが画面の上寄り（新画面：上部ツールバーへ移したボタン）：ボタンの上は画面の外になって読めないため、
  //     ボタンの下へ出す（panel.style.top）。「次の箇所へ」「このまま出力」まで画面内に収まる
  // 引き出しの上端は、開閉のアニメーション中でも最終の高さ（--rms-lift）で数える。
  function _placePvWarnGuide() {
    const panel = document.getElementById('pvWarnGuide');
    if (!panel || panel.style.display === 'none') return;
    panel.style.bottom = ''; panel.style.top = '';             // いったん CSS の既定（下から 80px）へ
    panel.style.left = ''; panel.style.right = ''; panel.style.width = '';
    panel.classList.remove('pv-wg-band');
    // PDF 出力の画面が開いているとき：設定パネルのボタンを隠さないよう、用紙（左の領域）の上端に帯で出す（Design 41-D）
    const qdo = document.getElementById('quoteDocOverlay');
    const stage = qdo && qdo.classList.contains('open') && qdo.querySelector('.qd-stage');
    if (stage) {
      const r = stage.getBoundingClientRect();
      if (r.width > 200) {
        const w = Math.min(r.width - 24, 640);
        panel.classList.add('pv-wg-band');
        panel.style.left = Math.round(r.left + (r.width - w) / 2) + 'px';
        panel.style.right = 'auto';
        panel.style.width = Math.round(w) + 'px';
        panel.style.top = Math.round(r.top + 12) + 'px';
        panel.style.bottom = 'auto';
        const list = document.getElementById('pvWarnGuideList');
        if (list) list.style.maxHeight = Math.max(80, Math.min(200, Math.round(r.height - 200))) + 'px';
        return;
      }
    }
    const vh = window.innerHeight || document.documentElement.clientHeight;
    const g = panel.getBoundingClientRect();
    const overlapsX = r => r.width > 0 && r.right > g.left && r.left < g.right;
    const GAP = 10, MIN_BOTTOM = 80;
    const sheet = document.getElementById('rmSheet');
    const sp = sheet && sheet.querySelector('.rms-panel');
    let sheetTop = vh;
    if (sp && sheet.getClientRects().length > 0 && overlapsX(sp.getBoundingClientRect())) {
      const lift = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rms-lift')) || 0;
      sheetTop = vh - lift;
    }
    const list = document.getElementById('pvWarnGuideList');
    const dock = document.getElementById('quoteActionDock');
    const btns = (dock && getComputedStyle(dock).display !== 'none')
      ? [...dock.querySelectorAll('.qad-btn')].map(b => b.getBoundingClientRect()).filter(r => r.width > 0) : [];
    // ボタンが画面の上半分にある（上部ツールバー）：ボタンの下へ
    const upper = btns.length && Math.min(...btns.map(r => r.top)) < vh / 2;
    if (upper) {
      const below = Math.max(...btns.map(r => r.bottom));
      const topPos = Math.max(GAP, Math.round(below + GAP));
      panel.style.top = topPos + 'px';
      panel.style.bottom = 'auto';
      if (list) {
        const room = Math.max(80, Math.round(sheetTop - topPos - GAP - 130));   // 画面の下（または引き出しの上端）まで・見出しとボタンの分（約 130px）を引く
        list.style.maxHeight = Math.min(200, room) + 'px';
      }
      return;
    }
    let top = Math.min(vh, sheetTop);
    btns.filter(overlapsX).forEach(r => { top = Math.min(top, r.top); });
    panel.style.bottom = Math.max(MIN_BOTTOM, Math.round(vh - top + GAP)) + 'px';
    // 上に余白が足りない小さな画面では、一覧をその分だけ短くする
    if (list) {
      const room = Math.max(80, Math.round(top - GAP - 16 - 130));   // 見出し・ボタンの分（約 130px）と上の余白を引く
      list.style.maxHeight = Math.min(200, room) + 'px';
    }
  }
  window.pvWarnGuidePlace = _placePvWarnGuide;
  window.addEventListener('resize', () => _placePvWarnGuide());

  // ヘッダーフィールド編集時にハイライトを自動解除（初回のみ登録）
  function initPreviewWarningListeners() {
    _WARN_HEADER_IDS.forEach(id => {
      const el = document.getElementById(id);
      if (!el || el.dataset.pvWarnBound) return;
      el.dataset.pvWarnBound = '1';
      const clear = () => el.classList.remove('quote-warn-field');
      el.addEventListener('input',  clear);
      el.addEventListener('change', clear);
    });
  }

  // 出力（プレビュー／Excel／CSV／PDF）の前に問題箇所を検出するゲート。
  // 警告があればガイドパネルを表示して false を返す（confirm は廃止）。
  // skipFn: 「このまま出力」ボタンで再実行する関数。
  function preOutputValidationGate(label, skipFn) {
    const data = collectData();
    const hdr  = getQuoteHeader();
    const cond = (typeof getConditions === 'function') ? getConditions() : null;

    // fixable フィールドをハイライト（_buildWarnItems が DOM から収集）
    _applyPreviewHighlights(hdr, cond);

    // フォーカス不可の情報系警告
    const infoItems = [];

    // お客様・ご担当者の取引ルール（厳守・要確認）を、出力前の確認事項に載せる（メモは載せない）。社内向けの確認で、出力物には入らない
    if (typeof window.crFor === 'function' && hdr.customer) {
      window.crFor(hdr.customer, hdr.person).list
        .filter(r => r.level === 'strict' || r.level === 'check')
        .forEach(r => infoItems.push({
          msg: (r.level === 'strict' ? '⛔ 厳守' : '⚠️ 要確認') + '（お客様ルール' + (r.contact ? '・' + r.contact + ' 様のみ' : '') + '）：' + r.body,
          focusEl: null, ruleLevel: r.level,
        }));
    }

    // 行の「表示条件」：条件に合わず客先向け・合計から外れる行と、条件に使う値が未入力で判定できない行（表示のまま）を知らせる
    {
      const nm = tr => (tr.querySelector('[data-field="nm"]')?.value || '').trim() || '（品名未入力）';
      const list = arr => arr.slice(0, 5).join('、') + (arr.length > 5 ? ` ほか${arr.length - 5}件` : '');
      const outs = [...document.querySelectorAll('#tableBody tr[data-out-reason="condition"]')].map(nm);
      const unk  = [...document.querySelectorAll('#tableBody tr[data-cn-unknown="1"]')].map(nm);
      if (outs.length) infoItems.push({ msg: `表示条件に合わず、客先向けの出力と合計から外れる行が ${outs.length} 件あります：${list(outs)}`, focusEl: null });
      const cz = [...document.querySelectorAll('#tableBody tr[data-out-reason="container"]')].map(nm);
      if (cz.length) infoItems.push({ msg: `コンテナが 0 本の種類のため、客先向けの出力と合計から外れる行が ${cz.length} 件あります（本数と連動）：${list(cz)}`, focusEl: null });
      if (unk.length)  infoItems.push({ msg: `表示条件を判定できない行が ${unk.length} 件あります（値が未入力のため表示のまま）：${list(unk)}`, focusEl: null });
    }

    // 日付の確認：有効期限が過ぎている・発行日より前・発行日が 30 日より前・依頼受信日が未来
    {
      const iso = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
      const _d = new Date(), _p = n => String(n).padStart(2, '0');
      const today = _d.getFullYear() + '-' + _p(_d.getMonth() + 1) + '-' + _p(_d.getDate());
      const fmt = s => s.replace(/-/g, '/');
      const elD = document.getElementById('qf-date'), elV = document.getElementById('qf-valid-until');
      const recv = document.getElementById('qf-received')?.value || '';
      if (iso(hdr.date)) {
        const days = Math.round((new Date(today) - new Date(hdr.date)) / 86400000);
        if (days > 30) infoItems.push({ msg: `発行日が ${fmt(hdr.date)}（${days} 日前）のままです。コピーした古い日付になっていませんか`, focusEl: elD || null });
      }
      if (iso(hdr.validUntil)) {
        if (hdr.validUntil < today) infoItems.push({ msg: `有効期限 ${fmt(hdr.validUntil)} はもう過ぎています`, focusEl: elV || null });
        else if (iso(hdr.date) && hdr.validUntil < hdr.date) infoItems.push({ msg: `有効期限 ${fmt(hdr.validUntil)} が発行日 ${fmt(hdr.date)} より前です`, focusEl: elV || null });
      }
      if (iso(recv) && recv > today) infoItems.push({ msg: `依頼受信日 ${fmt(recv)} が未来の日付です`, focusEl: document.getElementById('qf-received') || null });
    }

    // 🌍 国別の注意点：POL／POD の国の「必須」で、見積書のリマークの例が入っていないもの（js/quote/country-hints.js）
    if (typeof window.cyhGateItems === 'function') window.cyhGateItems().forEach(x => infoItems.push(x));

    // 英語出力が ON のとき、英訳辞書で訳せていない品名・リマークを知らせる（日本語のまま出るので、辞書に英語を登録する）
    try {
      if (typeof window.jeScanCurrent === 'function' && typeof window.quoteDocLangEnOn === 'function' && window.quoteDocLangEnOn()) {
        const miss = window.jeScanCurrent();
        if (miss.length) infoItems.push({ msg: `英語出力で、英語にできていない文が ${miss.length} 件あります（日本語のまま出ます）：${miss.slice(0, 4).map(x => '「' + (x.ja.length > 24 ? x.ja.slice(0, 24) + '…' : x.ja) + '」').join('')}${miss.length > 4 ? ' ほか' : ''}。御見積書の設定の「📖 英訳辞書」で英語を登録できます`, focusEl: null });
      }
    } catch (e) {}

    if (!data.length) {
      infoItems.push({ msg: '見積もり行が 1 件もありません', focusEl: null });
    } else {
      let mixedCcyCount = 0;
      let totBillJpy = 0, totCostJpy = 0;
      const canConvert = typeof toJPY === 'function';

      data.forEach(d => {
        if (d.pc && d.bc && d.pc !== d.bc) mixedCcyCount++;
        const isMemoRow = (d.un === '式' || d.un === 'note' || d.un === 'memo')
                       || (d.name && /^[#＃].+/.test(d.name.trim()));
        if (!isMemoRow && canConvert && !d._actual && !d._cond && !d._ref) {   // 実費・発生時のみ・参考は客先合計の外
          totBillJpy += toJPY(d.bill, d.bc || 'JPY');
          totCostJpy += toJPY(d.cost, d.pc || 'JPY');
        }
      });

      // 条件と明細の食い違い（止めはしない・確認だけ）
      if (cond) {
        const code = (cond.incoterms || '').slice(0, 3).toUpperCase();
        const dir  = cond.direction || '';
        const nmOf = d => (d.name || '').replace(/^\*\s?/, '').trim() || '（品名未入力）';
        const few  = arr => arr.slice(0, 4).join('、') + (arr.length > 4 ? ' ほか' : '');
        const freight = data.filter(d => d.cat === 'ocean' || d.cat === 'air').map(nmOf);
        if (freight.length && dir === 'export' && ['EXW', 'FCA', 'FAS', 'FOB'].includes(code))
          infoItems.push({ msg: `輸出の ${code} では、幹線の運賃（海上・航空）は通常は買主が持ちます。お客様（売主）に請求してよいか確認してください（${freight.length} 件：${few(freight)}）`, focusEl: null });
        if (freight.length && dir === 'import' && ['CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP'].includes(code))
          infoItems.push({ msg: `輸入の ${code} では、幹線の運賃（海上・航空）は通常は売主が持ちます。お客様（買主）に請求してよいか確認してください（${freight.length} 件：${few(freight)}）`, focusEl: null });
        if (dir === 'export' && (code === 'CIF' || code === 'CIP') && !data.some(d => d.cat === 'insurance' || /保険|insurance/i.test(d.name || '')))
          infoItems.push({ msg: `輸出の ${code} は売主が保険を手配する条件ですが、保険料の行がありません`, focusEl: null });
        if (/^危険品/.test(cond.hazmat || '') && !data.some(d => /DG|危険|IMO|hazard|dangerous/i.test((d.name || '') + ' ' + (d.note || ''))))
          infoItems.push({ msg: '貨物が「危険品」ですが、危険品の割増・申告料（DG など）の行がありません', focusEl: null });
        const portKey = s => String(s || '').normalize('NFKC').replace(/\s+/g, '').toUpperCase();
        if (cond.pol && cond.pod && portKey(cond.pol) === portKey(cond.pod))
          infoItems.push({ msg: `積み港（POL）と揚げ港（POD）が同じ「${cond.pol}」です`, focusEl: document.getElementById('z2Pod') || null });
        const mode = cond.mode || '';
        if (/^航空/.test(mode) && ['FAS', 'FOB', 'CFR', 'CIF'].includes(code))
          infoItems.push({ msg: `${code} は海上・内陸水路の専用の条件です。航空では FCA／CPT／CIP が使われます`, focusEl: document.getElementById('cond-incoterms') || null });
        const cntrUnit = u => /^(20|40|45)\s*['’]?\s*(GP|DC|DV|HC|HQ|RF|RH|OT|FR)?$/i.test(String(u || '').normalize('NFKC').trim());
        if (/LCL|航空/.test(mode)) {
          const cu = data.filter(d => cntrUnit(d.un)).map(nmOf);
          if (cu.length) infoItems.push({ msg: `輸送モードが「${mode}」ですが、コンテナ単位（20'GP など）の行があります（${cu.length} 件：${few(cu)}）`, focusEl: null });
        }
        // FCL：海上運賃（コンテナ単位）の行の数量と、物量情報のコンテナの本数の食い違い（2026-12・QA の指摘）
        // 例）物量は 40'HC×2 本なのに、海上運賃の行が「1 × 40'HC」のまま
        if (typeof window.quoteIsFcl === 'function' && window.quoteIsFcl() && typeof window.getContainerEntries === 'function') {
          const cKey = u => {
            const m = String(u || '').normalize('NFKC').trim().toUpperCase().match(/^(20|40|45)\s*['’]?\s*(GP|DC|DV|HC|HQ|RF|RH|OT|FR)?$/);
            if (!m) return null;
            const t = { DC: 'GP', DV: 'GP', HQ: 'HC' }[m[2]] || m[2] || '';
            return { size: m[1], type: t };
          };
          const ents = window.getContainerEntries().map(e => ({ k: cKey(e.type), n: e.count })).filter(e => e.k && e.n > 0);
          if (ents.length) {
            const countFor = k => ents.filter(e => e.k.size === k.size && (!k.type || e.k.type === k.type)).reduce((a, e) => a + e.n, 0);
            const bad = [];
            data.forEach(d => {
              if (d.cat !== 'ocean' || d._actual || d._cond || d._ref) return;
              const k = cKey(d.un); if (!k) return;
              const want = countFor(k);
              const q = parseFloat(d.bq) || 0;
              if (q !== want) bad.push(`${nmOf(d)}（${q} × ${d.un}・物量は ${want} 本）`);
            });
            if (bad.length) infoItems.push({ msg: `海上運賃の数量が、物量情報のコンテナの本数と合っていません（${bad.length} 件：${few(bad)}）`, focusEl: null });
          }
        }
        // 国際輸送（海上・航空の運賃）は輸出入とも消費税が免税。課税の印が付いていたら知らせる（2026-12・QA の指摘）
        const freightTaxed = data.filter(d => d.taxed && (d.cat === 'ocean' || d.cat === 'air') && (d.bc || 'JPY') === 'JPY').map(nmOf);
        if (freightTaxed.length)
          infoItems.push({ msg: `国際輸送の運賃（海上・航空）に「課税」が付いています（${freightTaxed.length} 件：${few(freightTaxed)}）。国際輸送は通常、消費税が免税です`, focusEl: null });
      }

      // 課税の印がある外貨請求の行：消費税は円で請求する行だけに計算するため、御見積書の「*」も付けない
      const fxTaxed = data.filter(d => d.taxed && (d.bc || 'JPY') !== 'JPY').map(d => (d.name || '').replace(/^\*\s?/, '').trim() || '（品名未入力）');
      if (fxTaxed.length) infoItems.push({ msg: `外貨で請求する行に「課税」が付いています（${fxTaxed.length} 件：${fxTaxed.slice(0, 4).join('、')}${fxTaxed.length > 4 ? ' ほか' : ''}）。消費税は円の行だけ計算するため、この行は課税されず「*」も付きません`, focusEl: null });
      if (mixedCcyCount) {
        infoItems.push({ msg: `支払い通貨と請求通貨が異なる行が ${mixedCcyCount} 件あります（乗せ幅は請求通貨建てで加算）`, focusEl: null });
      }
      if (canConvert && totBillJpy > 0) {
        const gm = SharedCalc.grossMarginPct(totBillJpy, totCostJpy); // 売上ベース粗利率（B）
        // 目安は右パネルの「見積の診断」（diagnosis.js の TH）と同じ値を使う（画面ごとに違う目安を出さない）
        const TH = window.qdgTH || { low: 5, stdLo: 8, stdHi: 12, high: 15 };
        const lbl = '粗利率（売上に対する利益の割合）';
        if (gm < 0) infoItems.push({ msg: `${lbl}が ${gm.toFixed(1)}% で赤字です`, focusEl: null });
        else if (gm < TH.low) infoItems.push({ msg: `${lbl} ${gm.toFixed(1)}% — 目安（${TH.low}% 未満は低め・標準 ${TH.stdLo}〜${TH.stdHi}%）より低めです`, focusEl: null });
        else if (gm >= TH.high) infoItems.push({ msg: `${lbl} ${gm.toFixed(1)}% — 目安（標準 ${TH.stdLo}〜${TH.stdHi}%・${TH.high}% 以上は高め）より高めです`, focusEl: null });
      }
      const usedNonJpy = [...new Set(data.flatMap(d => [d.pc, d.bc]).filter(c => c && c !== 'JPY'))];
      if (usedNonJpy.length && isFxStale()) {
        infoItems.push({
          msg: '為替レートが 24 時間以上前の値です。このまま右のボタンから更新できます',
          focusEl: null, fxCurrencies: usedNonJpy,
        });
      }
    }

    return _openWarnGuide(skipFn, infoItems, label);
  }

  // サーチャージ有効期限バッジ（vf/vt → 小さいバッジ HTML、両方空なら ''）
  function _pvValidityBadge(vf, vt) {
    if (!vf && !vt) return '';
    const fmt = d => d ? d.replace(/-/g, '/') : '';
    const range = (vf && vt) ? fmt(vf) + '〜' + fmt(vt)
                : vf          ? fmt(vf)          // 開始日のみ：末尾「〜」なし
                :               '〜' + fmt(vt);
    return ` <span class="pv-validity">${escHtml(range)}</span>`;
  }

  function openPreview() {
    try {
    const allRows = collectAllRows()
      .filter(r => r._type !== 'data' || !r.zc);                          // 0円確認済み行を除外
    // 適用期間外の行は除外せず残し、_hideQuote 経由で「社内モード＝グレー表示／客先モード＝非表示・合計除外」に統一
    const data = allRows.filter(r => r._type === 'data');
    if (!data.length) { alert('行がありません。'); return; }
    if (!_pvBypassed && !preOutputValidationGate('プレビュー表示', openPreview)) return;
    _pvBypassed = false;
    const hdr = getQuoteHeader();
    let totCost = 0, totBill = 0, totMk = 0;
    // 見積書非表示・適用期間外（いずれも _hideQuote）の行は合計に含めない
    // 除外パターンの行は collectAllRows() が data-excluded='1' でフィルタ済みのため除外不要
    data.forEach(d => { if (d._hideQuote || d._actual || d._cond || d._ref) return; totCost += d.cost; totBill += d.bill; totMk += d.mk; });
    const totPr = totBill - totCost;
    const ccyGroups = {}; // billing 通貨別集計: { JPY: {sub,tax,mk}, USD: {...} }
    let totCostJpy = 0;

    const metaEl = document.getElementById('pvMeta');
    // SPOT等の自由記述（ISO日付以外）は type=date の欄に入れると空欄に見えてしまうため、
    // その場合だけ type=text で表示・編集できるようにする
    const validIsIsoDate = !hdr.validUntil || /^\d{4}-\d{2}-\d{2}$/.test(hdr.validUntil);
    const validInputType = validIsIsoDate ? 'date' : 'text';
    const metaHTML = [
      hdr.ref      ? `<div class="pv-meta-item"><span class="lbl">見積もり番号</span><span class="val">${escHtml(hdr.ref)}</span></div>` : '',
      hdr.customer ? `<div class="pv-meta-item"><span class="lbl">お客様</span><span class="val">${escHtml(hdr.customer)}</span></div>` : '',
      hdr.person   ? `<div class="pv-meta-item"><span class="lbl">担当</span><span class="val">${escHtml((() => { const x = getRecipientExtra(hdr.customer, hdr.person); return (x && x.dept ? x.dept + ' ' : '') + (x && x.title ? x.title + ' ' : '') + formatRecipientPerson(hdr.customer, hdr.person); })())}</span></div>` : '',
      `<div class="pv-meta-item pv-meta-edit"><span class="lbl">発行日</span><input type="date" class="pv-meta-date" value="${escHtml(hdr.date)}" onchange="pvSyncDate('date', this.value)" title="フォームの発行日と同期します" /></div>`,
      `<div class="pv-meta-item pv-meta-edit"><span class="lbl">有効期限</span><input type="${validInputType}" class="pv-meta-date" value="${escHtml(hdr.validUntil)}" onchange="pvSyncDate('valid', this.value)" title="フォームの有効期限と同期します" /></div>`,
    ].join('');
    metaEl.innerHTML = metaHTML;
    metaEl.style.display = metaHTML ? 'flex' : 'none';

    const taxRate = getEffectiveTaxRate();

    let html = `<div class="pv-head-legend"><span class="pv-lg pv-lg-pay">仕入（原価）</span><span class="pv-lg pv-lg-bill">請求（お客様へ）</span><span class="pv-lg pv-lg-res">結果（小計・利益）</span></div>
    <table id="previewTable">
      <thead><tr class="pv-hgrp"><th class="pv-hg pv-hg-item" colspan="3">項目</th><th class="pv-hg pv-hg-pay" colspan="5">仕入</th><th class="pv-hg pv-hg-bill" colspan="3">請求</th><th class="pv-hg pv-hg-res" colspan="6">結果</th></tr><tr>
        <th>カテゴリ</th><th>サブコン</th><th>項目名</th>
        <th class="ph-pay">数量</th><th class="ph-pay">単位</th><th class="ph-pay">通貨</th>
        <th class="ph-pay">単価</th><th class="ph-pay" style="color:#ccc;">CD</th>
        <th class="ph-bill">数量</th><th class="ph-bill">通貨</th><th class="ph-bill">単価</th>
        <th class="ph-profit">乗せ幅</th><th class="ph-profit">小計</th><th class="ph-jpy">円換算</th><th class="ph-profit">消費税</th><th class="ph-profit">利益</th><th class="ph-profit">備考</th>
      </tr></thead><tbody>`;

    let totSub = 0, totTax = 0, totJpy = 0, hasNonJpyBill = false, hasNonJpyCost = false;

    // ===== サブコン別グループ（1社以上）およびパターン別サブグループ =====
    // 揺らぎ吸収：境界判定・小計集約・エイリアス参照は正規化キーで、表示は元の綴りで行う
    const _scNorm  = d => (subconNormKey(d.sv) || '（サブコン未設定）');
    const _scLabel = d => ((d.sv || '').trim() || '（サブコン未設定）');
    const _ptNorm  = d => (d.pt || '').trim();
    const _scActive = (() => { const ks = new Set(data.map(_scNorm)); return ks.size >= 1; })();
    // 仕入合計・粗利率は内部指標。利益列が表示されているとき（＝社内モード）のみラベルに併記
    const _scShowInternal = (typeof getPreviewVisibility === 'function') ? (getPreviewVisibility().profit !== false) : true;
    const _seq = [];
    if (_scActive) {
      const toJ = (a, c) => (c && c !== 'JPY' && typeof toJPY === 'function') ? toJPY(a, c) : a;

      // サブコンごとのパターン種類数を事前集計（2種類以上あればパターン小計を出す）
      const scPatternSets = {};
      allRows.filter(d => d._type === 'data').forEach(d => {
        const k = _scNorm(d);
        if (!scPatternSets[k]) scPatternSets[k] = new Set();
        scPatternSets[k].add(_ptNorm(d));
      });

      let ck = null, clabel = null, cc = 0, cb = 0, cm = false, has = false, gi = -1;
      let pk = null, plabel = null, pc = 0, pb = 0, pm = false, phas = false, _ptActive = false, _ptSubOn = false;

      const pushPat = () => {
        // パターン小計は2パターン以上のときだけ出す（1つだと直後のサブコン小計と同額で冗長）
        if (phas && _ptSubOn) _seq.push({ _type: 'pattern-subtotal', label: plabel, cost: pc, bill: pb, mixed: pm, gi });
        pc = 0; pb = 0; pm = false; phas = false;
      };
      const pushSub = () => {
        if (_ptActive && phas) pushPat();
        if (has) _seq.push({ _type: 'subcon-subtotal', label: clabel, normKey: ck, cost: cc, bill: cb, mixed: cm, gi });
      };

      allRows.forEach(d => {
        if (d._type === 'data') {
          const k = _scNorm(d);
          const p = _ptNorm(d);
          if (has && k !== ck) {
            pushSub();
            cc = 0; cb = 0; cm = false; has = false;
            pk = null; plabel = null; phas = false;
          }
          if (!has) {
            ck = k; clabel = _scLabel(d); gi++;
            _ptActive = scPatternSets[k].size >= 2 ||
                        (scPatternSets[k].size === 1 && !scPatternSets[k].has(''));
            _ptSubOn  = scPatternSets[k].size >= 2;
            _seq.push({ _type: 'subcon-header', label: clabel, normKey: ck, gi });
          }
          // パターン境界でサブグループヘッダー挿入
          if (_ptActive && p !== pk) {
            if (phas) pushPat();
            pk = p; plabel = p || '（パターン未設定）';
            _seq.push({ _type: 'pattern-header', label: plabel, svNormKey: ck, ptKey: p, gi });
            phas = true;
          }
          d._gi = gi;
          if (!d._hideQuote && !d._actual && !d._cond && !d._ref) {
            const jc = toJ(d.cost, d.pc || 'JPY');
            const jb = toJ(d.bill, d.bc || 'JPY');
            cc += jc; cb += jb;
            if (_ptActive) { pc += jc; pb += jb; }
            if ((d.pc && d.pc !== 'JPY') || (d.bc && d.bc !== 'JPY')) { cm = true; if (_ptActive) pm = true; }
          }
          has = true;
        }
        _seq.push(d);
      });
      pushSub();
    } else {
      _seq.push(...allRows);
    }

    _seq.forEach(d => {
      if (d._type === 'remark') {
        if (d.internal) return; // 社内メモは見積書プレビューに出力しない
        if (d._hideQuote) return; // 見積書に出さない明細に付いたリマークも出さない
        html += `<tr class="pv-table-remark-row">
          <td colspan="17" class="pv-remark-cell">💬 ${escHtml(d.text)}</td>
        </tr>`;
        return;
      }
      if (d._type === 'subcon-header') {
        // 各サブコンブロックの先頭に見出し帯を出し、どのサブコンの明細かを明示する
        const _aliasH = (typeof getSubconAliases === 'function' ? getSubconAliases()[d.normKey] : '') || '';
        const _dispH  = _aliasH || d.label;
        html += `<tr class="pv-subcon-header pv-grp-c${d.gi % 4}">
          <td colspan="17" class="pv-sch-cell">${escHtml(_dispH)}</td>
        </tr>`;
        // サブコン別リマーク（「見積書に表示」がONのときのみ客先向け出力にも表示）
        const _remarkH = (typeof getSubconRemarks === 'function' ? getSubconRemarks()[d.normKey] : null);
        if (_remarkH && _remarkH.show && _remarkH.text && _remarkH.text.trim()) {
          html += `<tr class="pv-subcon-remark-row pv-grp-c${d.gi % 4}">
            <td colspan="17" class="pv-subcon-remark-cell">📝 ${escHtml(_remarkH.text)}</td>
          </tr>`;
        }
        return;
      }
      if (d._type === 'subcon-subtotal') {
        const m = d.bill > 0 ? ((d.bill - d.cost) / d.bill * 100) : null;
        const mark = d.mixed ? '※' : '';
        const sellTxt = '¥' + fmtMoney(Math.round(d.bill)) + mark;
        const costTxt = '¥' + fmtMoney(Math.round(d.cost)) + mark;
        const prAmt   = Math.round(d.bill - d.cost);
        const prCls   = prAmt > 0 ? 'pv-pos' : prAmt < 0 ? 'pv-neg' : 'pv-zero';
        const marginTxt = m === null ? '—' : (m.toFixed(1) + '%');
        const internalBits = _scShowInternal
          ? `<span class="pv-scs-cost">仕入合計 ${costTxt}</span>` +
            `<span class="pv-scs-margin${(m !== null && m < 0) ? ' pv-neg' : ''}">粗利率 ${marginTxt}</span>`
          : '';
        // サブコン名は見出し行に表示済みのため、小計行では繰り返さず「小計」のみ
        // 色・右揃えは quote.css のキャッシュに依存しないよう、描画側でインライン指定（最優先）
        const _scStyle = 'background:#ead29a;border-top:2px solid #c69a44;border-bottom:2px solid #c69a44;';
        // Design 41-E：仕入合計は「仕入」の単価の列、粗利率は「利益」の列へ（仕入の列を隠したときだけラベルの中に出す）
        const costCell = _scShowInternal ? `<span class="pv-scs-costv">${costTxt}</span>` : '';
        const marginCell = _scShowInternal ? `<small class="pv-scs-marginv${(m !== null && m < 0) ? ' pv-neg' : ''}">粗利率 ${marginTxt}</small>` : '';
        html += `<tr class="pv-subcon-subtotal pv-grp-c${(d.gi ?? 0) % 4}">
          <td colspan="6" class="pv-scs-label pv-scs-label--split" style="${_scStyle}text-align:right !important;">↳ 小計${internalBits}</td>
          <td data-ft-col="pay" class="pv-num pv-scs-costcol" style="${_scStyle}">${costCell}</td>
          <td data-ft-col="cd" style="${_scStyle}"></td>
          <td data-ft-col="bill" style="${_scStyle}"></td>
          <td data-ft-col="bill" style="${_scStyle}"></td>
          <td data-ft-col="bill" style="${_scStyle}"></td>
          <td data-ft-col="mk" style="${_scStyle}"></td>
          <td class="pv-num pv-subtotal" style="${_scStyle}">${sellTxt}</td>
          <td data-ft-col="jpy-conv" class="pv-jpy" style="${_scStyle}"></td>
          <td data-ft-col="tax-col" style="${_scStyle}"></td>
          <td data-ft-col="profit" class="pv-num ${prCls}" style="${_scStyle}">¥${fmtMoney(prAmt)}${marginCell}</td>
          <td data-ft-col="note" style="${_scStyle}"></td>
        </tr>`;
        return;
      }
      if (d._type === 'pattern-header') {
        html += `<tr class="pv-pattern-header pv-grp-c${d.gi % 4}">
          <td colspan="17" class="pv-ph-cell">📋 ${escHtml(d.label)}</td>
        </tr>`;
        // パターン別リマーク（「見積書に表示」がONのときのみ客先向け出力にも表示）
        const _remarkP = (typeof getSubconRemarks === 'function' && d.svNormKey && d.ptKey)
          ? getSubconRemarks()[d.svNormKey + '||' + d.ptKey] : null;
        if (_remarkP && _remarkP.show && _remarkP.text && _remarkP.text.trim()) {
          html += `<tr class="pv-pattern-remark-row pv-grp-c${d.gi % 4}">
            <td colspan="17" class="pv-subcon-remark-cell">📝 ${escHtml(_remarkP.text)}</td>
          </tr>`;
        }
        return;
      }
      if (d._type === 'pattern-subtotal') {
        const prAmt = Math.round(d.bill - d.cost);
        const prCls = prAmt > 0 ? 'pv-pos' : prAmt < 0 ? 'pv-neg' : 'pv-zero';
        const mark = d.mixed ? '※' : '';
        const sellTxt = '¥' + fmtMoney(Math.round(d.bill)) + mark;
        const _ptStyle = 'background:#f0e8d8;border-top:1px dashed #c69a44;';
        html += `<tr class="pv-pattern-subtotal pv-grp-c${(d.gi ?? 0) % 4}">
          <td colspan="12" class="pv-pts-label" style="${_ptStyle}text-align:right !important;">↳ 小計</td>
          <td class="pv-num" style="${_ptStyle}">${sellTxt}</td>
          <td data-ft-col="jpy-conv" style="${_ptStyle}"></td>
          <td data-ft-col="tax-col" style="${_ptStyle}"></td>
          <td data-ft-col="profit" class="pv-num ${prCls}" style="${_ptStyle}">¥${fmtMoney(prAmt)}</td>
          <td data-ft-col="note" style="${_ptStyle}"></td>
        </tr>`;
        return;
      }
      if (d._type === 'subtotal') {
        // 小計セパレーター。先頭ラベルは cat+sv+name+pay(5)+bill(3)+mk = 12 列ぶん
        // col 13-16 に data-ft-col を付与し、applyPreviewCustomize の列連動に対応
        const sepPc = d.profitText.startsWith('-') ? 'pv-neg' : (d.profitText === '—' || d.profitText === '0') ? 'pv-zero' : 'pv-pos';
        // 粗利率は利益列に併記（内部指標。利益列が非表示の客先モードでは列ごと隠れる）
        const sepMargin = d.marginPct ? `<small class="tot-margin${parseFloat(d.marginPct) < 0 ? ' pv-neg' : ''}">粗利 ${escHtml(d.marginPct)}%</small>` : '';
        html += `<tr class="pv-subtotal-sep">
          <td colspan="12" class="pv-subtotal-sep-label">━━ ${escHtml(d.label || '小計')}</td>
          <td class="pv-num pv-subtotal">${escHtml(d.subtotalText)}</td>
          <td data-ft-col="jpy-conv" class="pv-jpy"></td>
          <td data-ft-col="tax-col" class="pv-num pv-tax-cell"></td>
          <td data-ft-col="profit" class="pv-pr ${sepPc} pv-num">${escHtml(d.profitText)}${sepMargin}</td>
          <td data-ft-col="note"></td>
        </tr>`;
        return;
      }
      const nameCls = d.taxed ? 'pv-name pv-taxed' : 'pv-name';
      const sub     = minAmt((d.bq || 0) * (d.bp || 0), d.bpmin);
      const jpyAmt  = (typeof toJPY === 'function') ? Math.ceil(toJPY(sub, d.bc)) : sub;
      const taxAmt  = (d.taxed && !d._actual) ? sub * taxRate : 0;
      // 見積書非表示・実費の行は合計に一切含めない（実費は行は出すが金額未確定のため除外）
      if (!d._hideQuote && !d._actual && !d._cond && !d._ref) {
        totSub += sub;
        totTax += taxAmt;
        totJpy += jpyAmt;
        if (d.bc && d.bc !== 'JPY') hasNonJpyBill = true;
        if (d.pc && d.pc !== 'JPY') hasNonJpyCost = true;
        const ccy = d.bc || 'JPY';
        if (!ccyGroups[ccy]) ccyGroups[ccy] = { sub: 0, tax: 0, mk: 0 };
        // JPY 建ては行ごと ceil で積み上げ（合計行を税ベース totJpy と一致させ小数を出さない）
        ccyGroups[ccy].sub += (ccy === 'JPY' ? Math.ceil(sub) : sub);
        ccyGroups[ccy].tax += taxAmt;
        ccyGroups[ccy].mk  += (d.mk || 0);
        totCostJpy += (typeof toJPY === 'function') ? SharedCalc.jpyRound(toJPY(d.cost, d.pc || 'JPY')) : ((!d.pc || d.pc === 'JPY') ? d.cost : 0);
      }
      // 金額系セルは fmtMoney（3桁カンマ）、数量は fmtRaw のまま。docs/バグ台帳.md E
      const jpyCellText = (d.bc && d.bc !== 'JPY') ? fmtMoney(jpyAmt) : '—';
      const taxCellText = d.taxed ? fmtMoney(taxAmt) : '';
      const isNonJpyBc = d.bc && d.bc !== 'JPY';
      const isNonJpyPc = d.pc && d.pc !== 'JPY';
      const subJpyHint = (isNonJpyBc && sub && typeof toJPY === 'function')
        ? `<small class="pv-jpy-hint">(≈¥${fmtMoney(jpyAmt)})</small>` : '';
      const profitJpy = (isNonJpyBc || isNonJpyPc) && typeof toJPY === 'function'
        ? Math.ceil(toJPY(sub, d.bc || 'JPY') - toJPY(d.cost, d.pc || 'JPY')) : null;
      const prJpyHint = profitJpy !== null
        ? `<small class="pv-jpy-hint">(≈¥${fmtMoney(profitJpy)})</small>` : '';
      // 仕入通貨と売通貨が異なる場合、d.profit（= bill - cost）は異なる通貨の数値をそのまま
      // 引き算した無意味な値になる。その場合は円換算後の差額を正として使う（符号・金額とも）。
      const ccyMismatch = !!(d.pc && d.bc && d.pc !== d.bc && profitJpy !== null);
      const profitForDisplay = ccyMismatch ? profitJpy : d.profit;
      const pc = profitForDisplay > 0 ? 'pv-pos' : profitForDisplay < 0 ? 'pv-neg' : 'pv-zero';
      const _hqCls = d._hideQuote ? ' pv-row-hidden-quote' : '';
      const _hqBadge = d._ps
        ? '<span class="pv-hq-badge pv-ps-badge" title="PROFIT SHARE（代理店へ返す＝マイナス／代理店から受け取る＝プラス）。客先見積もりには出さず、社内利益にだけ計上します">🤝 PROFIT SHARE</span> '
        : d._outRange && d._outReason === 'incoterms'
        ? '<span class="pv-hq-badge pv-oor-badge" title="いまの貿易条件には適用されない行のため、合計・PDF・CSV・Excel から除外されています（プレビューには打ち消し線で表示）">🏷️ 貿易条件外</span> '
        : d._outRange && d._outReason === 'route'
        ? '<span class="pv-hq-badge pv-oor-badge" title="つないだ航路を採用していないため、合計・PDF・CSV・Excel から除外されています（プレビューには打ち消し線で表示）">🔗 航路を採用していない</span> '
        : d._outRange && d._outReason === 'container'
        ? '<span class="pv-hq-badge pv-oor-badge" title="本数と連動中で、この種類のコンテナが 0 本のため、合計・PDF・CSV・Excel から除外されています（プレビューには打ち消し線で表示）">🔗 コンテナ 0 本</span> '
        : d._outRange && d._outReason === 'condition'
        ? '<span class="pv-hq-badge pv-oor-badge" title="表示条件に合わない行のため、合計・PDF・CSV・Excel から除外されています（プレビューには打ち消し線で表示）">🔀 表示条件外</span> '
        : d._outRange
        ? '<span class="pv-hq-badge pv-oor-badge" title="適用期間外のため合計・PDF・CSV・Excel から除外されています（プレビューには打ち消し線で表示）">📅 適用期間外</span> '
        : (d._hideManual ? '<span class="pv-hq-badge" title="この行は見積書（PDF・Excel・CSV・客先プレビュー）に出力されません">🚫見積書非表示</span> ' : '');
      // 実費行：単価・金額は「実費」表示（金額未確定・別途精算）。CD/乗せ幅/円換算/税は空、利益は —
      const _ac      = d._actual;
      const _acTxt   = '<span class="pv-actual-txt">実費</span>';
      const ppCell   = _ac ? _acTxt : (minPriceText(d.pp, d.ppmin, d.pc, d.un) || fmtMoney(d.pp));
      const cdCell   = (_ac || !Number(d.cd)) ? '' : fmtMoney(d.cd);   // CD が 0 の行は空欄（Design 41-E）
      const _rg      = _ac ? null : rowRange(d.bp, d.bphi);   // 幅（売単価〜上限）
      const _rgAmt   = _rg ? rowRangeAmt(d.bq, d.bp, d.bphi, d.bpmin) : null;
      const bpCell   = _ac ? _acTxt : (_rg ? fmtMoney(_rg.lo) + '〜' + fmtMoney(_rg.hi) : (minPriceText(d.bp, d.bpmin, d.bc, d.un) || fmtMoney(d.bp))) +
        (() => { const k = minAppliedKind(d.bq, d.bp, d.bpmin); return (k === 'min' || (k === 'rate' && !_rg && !_ac)) ? ` <span class="pv-min-tag">${k === 'min' ? '[MIN適用]' : '[従量適用]'}</span>` : ''; })();   // 最低料金がある行は、どちらで請求しているか（最低料金／従量）を示す
      const mkCell   = _ac ? '' : fmtMoney(d.mk);
      // 参考情報行の金額は括弧書き＋グレーで「合計外の参考値」であることを示す
      const subCell  = _ac ? _acTxt
        : d._ref ? `<span class="pv-ref-amt">(${fmtMoney(sub)})</span>${subJpyHint}`
        : (_rgAmt ? fmtMoney(_rgAmt.lo) + '〜' + fmtMoney(_rgAmt.hi) + ' <span class="pv-min-tag" title="合計は売単価（' + fmtMoney(sub) + '）で計算しています">幅</span>' + subJpyHint : fmtMoney(sub) + subJpyHint);
      const jpyCell2 = _ac ? ''
        : (d._ref && jpyCellText !== '—') ? `<span class="pv-ref-amt">(${jpyCellText})</span>`
        : jpyCellText;
      const taxCell2 = _ac ? '' : taxCellText;
      const prCell   = _ac ? '—' : ccyMismatch
        ? ('≈¥' + fmtMoney(profitJpy) + `<br><small class="pv-jpy-hint" title="仕入（${escHtml(d.pc)}）と売（${escHtml(d.bc)}）の通貨が異なるため、円換算後の差額のみを表示しています">円換算後</small>`)
        : (fmtMoney(d.profit) + prJpyHint);
      // 都度請求（発生時/必要時のみ）・参考情報：客先にも金額は出すが合計外。客先向け注記を付ける
      const _condNote = d._cond ? '<span class="pv-cond-note">（発生時/必要時のみ）</span>' : '';
      const _refNote  = d._ref  ? '<span class="pv-ref-note">（参考情報）</span>' : '';
      html += `<tr class="${(d._gi != null ? 'pv-grp-row pv-grp-c' + (d._gi % 4) : '')}${_hqCls}${d._outRange ? ' pv-row-out-range' : ''}${_ac ? ' pv-row-actual' : ''}${d._cond ? ' pv-row-cond' : ''}${d._ref ? ' pv-row-ref' : ''}">
        <td class="pv-name" style="font-size:11px;">${d.cat ? escHtml(getCatLabel(d.cat)) : ''}</td>
        <td class="pv-name">${escHtml(d.sv)}</td>
        <td class="${nameCls}">${_hqBadge}${escHtml(d.name)}${_condNote}${_refNote}${_pvValidityBadge(d.vf, d.vt)}${d.insInv ? `<div class="pv-ins-inv">${escHtml(window.insInvoiceText(d.insInv, false))}</div>` : ''}</td>
        <td class="pv-num">${fmtRaw(d.pq)}</td><td>${escHtml(d.un || '')}</td><td>${escHtml(d.pc)}</td>
        <td class="pv-num">${ppCell}</td>
        <td class="pv-cd pv-num">${cdCell}</td>
        <td class="pv-num">${fmtRaw(d.bq)}</td><td>${escHtml(d.bc)}</td>
        <td class="pv-num">${bpCell}</td>
        <td class="pv-num">${mkCell}</td>
        <td class="pv-num pv-subtotal">${subCell}</td>
        <td class="pv-jpy">${jpyCell2}</td>
        <td class="pv-num pv-tax-cell" data-sub="${_ac ? 0 : sub}" data-ccy="${d.bc || 'JPY'}" data-taxed="${(d.taxed && !_ac) ? 1 : 0}">${taxCell2}</td>
        <td class="pv-pr ${pc} pv-num">${prCell}</td>
        <td class="pv-name">${escHtml(d.note)}</td>
      </tr>`;
    });

    const totPc = totPr > 0 ? 'pv-pos' : totPr < 0 ? 'pv-neg' : 'pv-zero';
    // 通貨別合計行を生成（JPY が先頭、以降アルファベット順）
    const ccyKeys = Object.keys(ccyGroups).sort((a, b) =>
      a === 'JPY' ? -1 : b === 'JPY' ? 1 : a.localeCompare(b));
    const isMultiCcy = ccyKeys.length > 1;
    // 請求 or 仕入のどちらかに外貨があれば JPY 換算ベースの集計を権威値とする。
    // （請求は単一 JPY でも仕入が外貨だと native 利益は未換算原価を引いて誤るため・docs/バグ台帳）
    const hasAnyFx  = hasNonJpyBill || hasNonJpyCost;
    const pureNative = !isMultiCcy && !hasAnyFx;
    const _tfootRow = (ccy, g, extraCls, showMk, prText, prCls) => {
      const taxText    = g.tax > 0 ? fmtMoney(g.tax) : '—';
      const jpyConvText = (ccy !== '≈JPY' && ccy !== 'JPY' && typeof toJPY === 'function')
        ? '≈' + fmtMoney(Math.ceil(toJPY(g.sub, ccy))) : '';
      return `<tr class="pv-total${extraCls}">
        <td colspan="3">合計（${escHtml(ccy)}）</td>
        <td data-ft-col="pay"></td>
        <td data-ft-col="unit"></td>
        <td data-ft-col="pay"></td>
        <td data-ft-col="pay"></td>
        <td data-ft-col="cd"></td>
        <td data-ft-col="bill"></td>
        <td data-ft-col="bill" class="pv-ccy-badge">${escHtml(ccy)}</td>
        <td data-ft-col="bill"></td>
        <td data-ft-col="mk" class="pv-num">${showMk ? fmtMoney(g.mk) : ''}</td>
        <td class="pv-num pv-subtotal">${fmtMoney(g.sub)}${jpyConvText ? `<span class="pv-jpy-inline">(${jpyConvText})</span>` : ''}</td>
        <td data-ft-col="jpy-conv" class="pv-jpy">${jpyConvText}</td>
        <td data-ft-col="tax-col" data-ccy="${escHtml(ccy)}" class="pv-num pv-tax-total">${taxText}</td>
        <td data-ft-col="profit" class="pv-num ${prCls}">${prText}</td>
        <td data-ft-col="note"></td>
      </tr>`;
    };
    let tfootHtml = '</tbody><tfoot>';
    ccyKeys.forEach(ccy => {
      const g      = ccyGroups[ccy];
      // 純単一通貨（請求・仕入とも同一通貨）のときだけ native 利益/乗せ幅を表示。
      // FX を含む場合は per-ccy 行では利益を出さず、≈JPY グランド合計行を権威値とする。
      tfootHtml += _tfootRow(
        ccy, g,
        isMultiCcy ? ' pv-total-ccy' : '',
        pureNative,
        pureNative ? fmtMoney(totPr) : '',
        pureNative ? `pv-pr ${totPc}` : ''
      );
    });
    if (isMultiCcy || hasAnyFx) {
      // 行ごとに丸めた JPY 換算の積み上げ（totJpy）をそのまま使用。
      // 通貨グループ和から再計算すると御見積書（行ごと丸め）と数円ズレるため統一（docs/バグ台帳）。
      const grandJpy   = totJpy;
      const grandTax   = ccyGroups['JPY']?.tax || 0;
      const grandMkJpy = Math.ceil(ccyKeys.reduce((s, c) =>
        s + (typeof toJPY === 'function' ? toJPY(ccyGroups[c].mk, c) : (c === 'JPY' ? ccyGroups[c].mk : 0)), 0));
      const grandPrJpy = totJpy - totCostJpy;
      const grandPcCls = grandPrJpy > 0 ? 'pv-pos' : grandPrJpy < 0 ? 'pv-neg' : 'pv-zero';
      tfootHtml += _tfootRow(
        '≈JPY', { sub: grandJpy, tax: grandTax, mk: grandMkJpy },
        ' pv-grand-total', true,
        fmtMoney(grandPrJpy), `pv-pr ${grandPcCls}`
      );
    }
    html += tfootHtml + '</tfoot></table>';

    document.getElementById('previewTableWrap').innerHTML = html;

    const cond = getConditions();
    // 航路：1件以上の登録があれば航路ごとに via・キャリア・サービス名を含めて表示、なければ従来通り POL/POD を分けて表示
    const _legItems = routeLegItems(cond.direction, cond.routes, false);   // 往復案件：往路→復路の順・ラベルつき
    const routeFields = (cond.routes && cond.routes.length >= 1)
      ? (_legItems || cond.routes.map((r, i) => ({ r, label: cond.routes.length === 1 ? '航路' : `航路${i + 1}` }))).map(({ r, label }) => ({
          lbl: label,
          val: [r.plan ? `【${String(r.plan).trim()}】` : '',
                (typeof window.formatRouteCarrierLine === 'function')
                  ? window.formatRouteCarrierLine(r)
                  : [r.carrier, r.service ? `(${r.service})` : ''].filter(Boolean).join(' '),
                [r.pol, r.via, r.pod].filter(Boolean).join(' → '),
                r.tt ? `T/T: ${r.tt}` : ''
               ].filter(Boolean).join('　'),
        }))
      : [
          { lbl: '積み地（POL）',   val: cond.pol },
          { lbl: '揚げ地（POD）',   val: cond.pod },
        ];
    const condFields = [
      ...routeFields,
      { lbl: 'ICD（インランドデポ）', val: cond.icd },
      { lbl: dirFirstLeg(cond.direction) === 'export' ? '集荷地' : '発地', val: cond.origin },
      { lbl: '仕向地',          val: cond.dest },
      ...(dirIsRound(cond.direction) && cond.incotermsRet && cond.incotermsRet !== cond.incoterms
        ? [{ lbl: `インコタームズ 往路（${dirLegName(cond.direction, 'out')}）`, val: cond.incoterms }, { lbl: `インコタームズ 復路（${dirLegName(cond.direction, 'ret')}）`, val: cond.incotermsRet }]
        : [{ lbl: 'インコタームズ',  val: cond.incoterms }]),
      { lbl: '荷役条件',        val: cond.handling },
      { lbl: '輸送モード',      val: cond.mode },
      { lbl: 'コンテナ',        val: cond.container },
      { lbl: '貨物名',          val: cond.cargo },
      { lbl: 'HSコード',        val: cond.hsCode && cond.hsAi ? cond.hsCode + '　※AIによる推定（正式な分類は通関時に確定します）' : cond.hsCode },
      { lbl: '関税率（基本）',   val: cond.hsBasic },
      { lbl: '協定税率',        val: cond.hsPref },
      { lbl: '協定税率 備考',   val: cond.hsPrefNote },
      // 物量情報：複数パターン案件はツリー形式で1項目にまとめる（【パターン名】が
      // 項目ごとに繰り返されるのを避ける）。単一パターンの案件では従来通り3項目に分ける。
      ...(cond.cargoPatternTree
        ? [{ lbl: '物量情報', val: cond.cargoPatternTree }]
        : [
            { lbl: '重量', val: cond.weight },
            { lbl: '容積', val: cond.volume },
            { lbl: '荷姿明細', val: (typeof window.getPackingDetailText === 'function' ? window.getPackingDetailText() : cond.packing) },
          ]),
      { lbl: '危険品',          val: cond.hazmat },
    ].filter(f => f.val);
    const _billing = (typeof window.getCargoBillingLine === 'function') ? window.getCargoBillingLine(cond.mode) : null;
    if (_billing) condFields.push({ lbl: _billing.label, val: _billing.value });

    const pvCond = document.getElementById('pvCondBox');
    if (condFields.length || cond.free) {
      let condHtml = condFields.map(f =>
        `<div class="pv-cond-item"><span class="pv-cond-lbl">${escHtml(f.lbl)}：</span><span class="pv-cond-val">${escHtml(f.val)}</span></div>`
      ).join('');
      pvCond.innerHTML = `<strong>🚢 引き合い条件</strong><div class="pv-cond-grid">${condHtml}</div>`;
      // 貿易条件の図解（御見積書と同じ設定。ここでも切り替えられる）
      if (cond.incoterms && typeof window.incoDiagramBlockHTML === 'function') {
        const _incoOn = typeof window.incoDiagramEnabled === 'function' && window.incoDiagramEnabled();
        pvCond.innerHTML += `<label class="pv-inco-toggle pv-sw"><span>📐 貿易条件の図解<small>御見積書と同じ設定（この案件に保存）</small></span><input type="checkbox" id="pvIncoDiagram"${_incoOn ? ' checked' : ''}></label>`;
        if (_incoOn) {
          const _ro = dirIsRound(cond.direction);
          pvCond.innerHTML += window.incoDiagramBlockHTML(cond.incoterms, _ro ? cond.incotermsRet : '', {
            en: false,
            legNames: _ro ? { out: `往路（${dirLegName(cond.direction, 'out')}）`, ret: `復路（${dirLegName(cond.direction, 'ret')}）` } : null,
          });
        }
        const _chk = pvCond.querySelector('#pvIncoDiagram');
        if (_chk) _chk.addEventListener('change', () => {
          window.setIncoDiagramEnabled(_chk.checked);
          _pvBypassed = true;   // 確認ガイドは出し直さず、同じ内容で描き直す
          openPreview();
        });
      }
      if (cond.free) pvCond.innerHTML += `<div class="pv-cond-free">${escHtml(cond.free)}</div>`;
      pvCond.style.display = 'block';
    } else {
      pvCond.style.display = 'none';
    }

    // 貨物ボリューム情報（サイズ計算結果がある場合）
    const pvCargo = document.getElementById('pvCargoBox');
    if (_lastCalcResult) {
      const { totalCBM, totalKg, totalPcs, rt, cw } = _lastCalcResult;
      const cargoItems = [
        { lbl: '総CBM',          val: totalCBM.toFixed(3) + ' CBM' },
        { lbl: '総重量',         val: totalKg.toLocaleString('ja-JP') + ' kg' },
        { lbl: '総個数',         val: totalPcs.toLocaleString('ja-JP') + ' pcs' },
        { lbl: 'RT（海上）',     val: rt.toFixed(3) + ' R/T' },
        { lbl: 'CW（航空）',     val: SharedCalc.fmtCw(cw) + ' kg' },
        { lbl: 'コンテナ目安',   val: suggestContainers(totalCBM, totalKg) },
      ].filter(f => f.val && f.val !== '— ');
      const gridHtml = cargoItems.map(f =>
        `<div class="pv-cargo-item"><span class="pv-cargo-lbl">${f.lbl}：</span><span class="pv-cargo-val">${escHtml(f.val)}</span></div>`
      ).join('');
      pvCargo.innerHTML = `<strong>📐 貨物ボリューム情報（サイズ計算結果）</strong><div class="pv-cargo-grid">${gridHtml}</div>`;
      pvCargo.style.display = 'block';
    } else {
      pvCargo.style.display = 'none';
    }

    // 作業範囲（客先向けにも出力）
    const scopeText = (document.getElementById('qf-scope')?.value || '').trim();
    const pvScope = document.getElementById('pvScopeBox');
    if (pvScope) {
      if (scopeText) {
        pvScope.style.display = 'block';
        pvScope.innerHTML = `<strong>🛠️ 作業範囲</strong>${escHtml(scopeText)}`;
      } else {
        pvScope.style.display = 'none';
      }
    }

    const remarkText = getRemarkTextForOutput();   // 全体リマーク＋常時付記
    const remarkImgHtml = (typeof remarkImagesOutputHTML === 'function') ? remarkImagesOutputHTML('pv-remark-images') : '';
    const pvRemark = document.getElementById('pvRemarkBox');
    if (remarkText || remarkImgHtml) {
      pvRemark.style.display = 'block';
      pvRemark.innerHTML = `<strong>📝 条件・リマーク</strong>${escHtml(remarkText)}${remarkImgHtml}`;
    } else {
      pvRemark.style.display = 'none';
    }
    // 監査メタ：為替出典・取得日時・作成日（プレビュー底部）
    const pvAudit = document.getElementById('pvAuditMeta');
    if (pvAudit) {
      const m = getFxAuditMeta();
      // 実際に使用した非JPY通貨のレートを一覧表示
      const usedNonJpy = ccyKeys.filter(c => c !== 'JPY' && c !== '≈JPY');
      const ratesLine = usedNonJpy.length
        ? '換算レート（参考）: ' + usedNonJpy.map(c =>
            `1 ${c} = ${typeof _fxRates !== 'undefined' ? _fxRates[c] : (typeof toJPY === 'function' ? toJPY(1, c) : '—')} JPY`
          ).join('　/　')
        : '';
      pvAudit.innerHTML =
        (ratesLine ? `<div class="pv-audit-line pv-audit-rates">${escHtml(ratesLine)}</div>` : '') +
        '<div class="pv-audit-line">' + escHtml(m.fxLine) + '</div>' +
        '<div class="pv-audit-line">' + escHtml(m.created) + '</div>' +
        (m.hasFresh ? '' : '<div class="pv-audit-warn">⚠️ 為替を自動取得していません。手動値またはデフォルト値で表示中</div>');
    }
    // 税計算用に合計小計をセット。行ごと丸めの JPY 積み上げ（totJpy）を常に基準にして
    // 小数・通貨混在加算を排除し、御見積書・サマリと一致させる（docs/バグ台帳）。
    // 単一通貨 JPY でも単価が乗せ幅等で小数を持ち得るため、totSub ではなく totJpy を使う。
    const pvTotSub = document.getElementById('pvTotalSubtotal');
    if (pvTotSub) pvTotSub.dataset.raw = String(totJpy);
    // pvWasVisible を各セクション要素に記録する（applyPreviewCustomize の「戻す」判定に使用）
    // ここで表示中（display !== 'none'）のセクションを '1' としてマーク
    ['pvMeta','pvCondBox','pvCargoBox','pvScopeBox','pvRemarkBox','pvTaxBox'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.dataset.pvWasVisible = (el.style.display !== 'none') ? '1' : '0';
    });
    document.getElementById('previewOverlay').classList.add('open');
    // 消費税は標準 10% 固定・課否は行ごとの「課税」チェックで制御（全体の輸出免税0%は廃止）
    updatePreviewTax();
    // Apply saved customization
    initPreviewCustomize();
    applyPreviewCustomize();
    // レイアウト（表計算 / 見積書）を適用
    applyPreviewLayout();
    // Hook up change listeners (attach only once via flag)
    if (!document.getElementById('pvCustomizeWrap')?.dataset.listenerSet) {
      document.querySelectorAll('.pv-col-chk, .pv-sec-chk').forEach(chk => {
        chk.addEventListener('change', applyPreviewCustomize);
      });
      const wrap = document.getElementById('pvCustomizeWrap');
      if (wrap) wrap.dataset.listenerSet = '1';
    }
    // 1画面フィット：レンダリング確定後に縮小調整＋リサイズ追従（初回のみバインド）
    scheduleFitPreview();
    if (!window.__pvFitResizeBound) {
      window.addEventListener('resize', fitPreviewToScreen);
      window.__pvFitResizeBound = true;
    }
    } catch (err) {
      _pvBypassed = false;
      console.error('[openPreview] エラー:', err);
      alert('プレビュー表示中にエラーが発生しました。\n' + err.message);
    }
  }

  // ========== プレビュー消費税計算（標準10%・課否は行ごと）==========
  function updatePreviewTax() {
    const totalSub  = parseFloat(document.getElementById('pvTotalSubtotal')?.dataset.raw || '0');
    const rate = getEffectiveTaxRate();
    // 行ごとの消費税セルを更新（課税行のみ計算・通貨別集計）
    let totTaxJpy = 0, jpyTaxBase = 0;
    const perCcyTax = {};
    document.querySelectorAll('#previewTable .pv-tax-cell').forEach(td => {
      const sub   = parseFloat(td.dataset.sub) || 0;
      const taxed = td.dataset.taxed === '1';
      const ccy   = td.dataset.ccy || 'JPY';
      if (!taxed) { td.textContent = ''; return; }
      // 行のセルは目安（1 円未満切り捨て）。合計は課税対象の合計から 1 回だけ計算する（SharedCalc.taxAmount）
      const amt = (ccy === 'JPY') ? Math.floor(sub * rate + 1e-7) : sub * rate;
      perCcyTax[ccy] = (perCcyTax[ccy] || 0) + (ccy === 'JPY' ? 0 : amt);
      if (ccy === 'JPY') jpyTaxBase += SharedCalc.jpyRound(sub);
      td.textContent = fmtMoney(amt);
    });
    totTaxJpy = SharedCalc.taxAmount(jpyTaxBase, rate);
    perCcyTax.JPY = totTaxJpy;
    // 合計行の消費税セル（通貨別）
    document.querySelectorAll('#previewTable .pv-tax-total[data-ccy]').forEach(td => {
      const ccy = td.dataset.ccy;
      if (ccy === '≈JPY') {
        td.textContent = totTaxJpy > 0 ? fmtMoney(Math.ceil(totTaxJpy)) : '—';
      } else {
        const t = perCcyTax[ccy] || 0;
        td.textContent = t > 0 ? fmtMoney(t) : '—';
      }
    });
    // 底部サマリ（消費税額・税込合計）JPY換算ベース（課税対象の合計から 1 回だけ計算済み）
    const tax   = totTaxJpy;
    const total = Math.round(totalSub) + tax;
    const taxEl   = document.getElementById('pvTaxAmount');
    const totalEl = document.getElementById('pvTaxTotal');
    if (taxEl)   taxEl.textContent   = fmtMoney(tax);
    if (totalEl) totalEl.textContent = fmtMoney(total);
  }

  // ========== プレビュー 表示カスタマイズ ==========
  const PV_CUSTOMIZE_KEY = 'pvCustomize_v1';

  // Design 42：それでも横に溢れるときだけ、左の 3 列（カテゴリ・サブコン・項目名）を止める
  function _pvStickyLead() {
    const table = document.getElementById('previewTable');
    const wrap = document.getElementById('previewTableWrap');
    if (!table || !wrap) return;
    const cells = table.querySelectorAll('[data-pv-stk]');
    cells.forEach(c => { c.style.left = ''; c.removeAttribute('data-pv-stk'); });
    const over = wrap.scrollWidth > wrap.clientWidth + 2;
    table.classList.toggle('pv-stick-lead', over);
    if (!over) return;
    const head = table.querySelector('thead tr:not(.pv-hgrp)');
    if (!head) return;
    const lefts = []; let x = 0; const vis = [];
    for (let i = 0; i < 3; i++) {
      const th = head.children[i];
      if (!th || th.style.display === 'none') continue;
      vis.push(i); lefts[i] = x; x += th.getBoundingClientRect().width;
    }
    const last = vis[vis.length - 1];
    table.querySelectorAll('thead tr:not(.pv-hgrp), tbody tr').forEach(tr => {
      if (tr.children.length < 3) return;
      // 見出し・小計などの colspan 行は対象外（1 セル＝1 列の行だけ）
      if ([].some.call(tr.children, td => td.colSpan > 1)) return;
      vis.forEach(i => {
        const c = tr.children[i]; if (!c) return;
        c.setAttribute('data-pv-stk', i === last ? 'last' : '1');
        c.style.left = lefts[i] + 'px';
      });
    });
  }
  if (!window.__pvStickyBound) {
    window.__pvStickyBound = true;
    window.addEventListener('resize', () => requestAnimationFrame(_pvStickyLead));
  }
  window.pvStickyLead = _pvStickyLead;

  function applyPreviewCustomize() {
    const table = document.getElementById('previewTable');
    if (!table) return;

    // 列表示切り替え。sv（サブコン）を cat 直後に移動した新レイアウト：
    // index 構成: 0:cat 1:sv 2:name 3:pq 4:un 5:pc 6:pp 7:cd 8:bq 9:bc 10:bp 11:mk 12:sub 13:jpy-conv 14:tax 15:profit 16:note
    const colMap = {
      cat:        [0],
      sv:         [1],            // サブコン（カテゴリの直後）
      pay:        [3, 5, 6],      // pq / pc / pp
      cd:         [7],            // CD（Design 42：既定はオフ・画面だけ）
      unit:       [4],            // un を pay から分離して独立トグル
      bill:       [8, 9, 10],
      mk:         [11],
      'jpy-conv': [13],           // 円換算列
      'tax-col':  [14],           // 消費税列
      profit:     [15],
      note:       [16],
    };

    document.querySelectorAll('.pv-col-chk').forEach(chk => {
      const indices = colMap[chk.dataset.col] || [];
      const show = chk.checked;
      // thead/tbody は nth-child で制御（1セル=1列のため位置が一致）
      indices.forEach(ci => {
        table.querySelectorAll(`thead tr:not(.pv-hgrp) th:nth-child(${ci + 1}), tbody tr:not(.pv-subtotal-sep):not(.pv-subcon-subtotal):not(.pv-subcon-header):not(.pv-pattern-header):not(.pv-pattern-subtotal):not(.pv-table-remark-row) td:nth-child(${ci + 1})`).forEach(cell => {
          cell.style.display = show ? '' : 'none';
        });
      });
      // tfoot・tbody の colspan 行（合計行・小計セパレーター等）は
      // nth-child ではなく data-ft-col で制御（colspan で列位置がずれるため）
      table.querySelectorAll(`tfoot td[data-ft-col="${chk.dataset.col}"], tbody td[data-ft-col="${chk.dataset.col}"]`).forEach(cell => {
        cell.style.display = show ? '' : 'none';
      });
      // サブコン小計ラベル内の内部指標（仕入合計・粗利率）は利益列に連動して表示/非表示
      if (chk.dataset.col === 'profit') {
        table.querySelectorAll('.pv-scs-cost, .pv-scs-margin').forEach(el => {
          el.style.display = show ? '' : 'none';
        });
      }
    });

    // ▼ 小計ラベル（colspan）行の桁ずれ補正
    //   列を隠すと colspan 数と実表示列数がずれ金額セルが「小計」列からはみ出す。
    //   表示中の先頭列数に colspan を合わせ、金額を小計列に揃える。
    const _isOn = (col) => {
      const c = document.querySelector(`.pv-col-chk[data-col="${col}"]`);
      return !c || c.checked;
    };
    const _leadingVisible =
      (_isOn('cat') ? 1 : 0) +
      (_isOn('sv') ? 1 : 0) +
      1 /* 項目名は常時表示 */ +
      (_isOn('pay') ? 3 : 0) + (_isOn('cd') ? 1 : 0) +
      (_isOn('unit') ? 1 : 0) +
      (_isOn('bill') ? 3 : 0) +
      (_isOn('mk') ? 1 : 0);
    // 2 段の見出し（項目｜仕入｜請求｜結果）の colspan を、表示中の列の数に合わせる
    const _hgSpan = {
      item: 1 + (_isOn('cat') ? 1 : 0) + (_isOn('sv') ? 1 : 0),
      pay:  (_isOn('pay') ? 3 : 0) + (_isOn('cd') ? 1 : 0) + (_isOn('unit') ? 1 : 0),
      bill: _isOn('bill') ? 3 : 0,
      res:  1 + (_isOn('mk') ? 1 : 0) + (_isOn('jpy-conv') ? 1 : 0) + (_isOn('tax-col') ? 1 : 0) + (_isOn('profit') ? 1 : 0) + (_isOn('note') ? 1 : 0),
    };
    Object.keys(_hgSpan).forEach(k => table.querySelectorAll('thead tr.pv-hgrp th.pv-hg-' + k).forEach(th => {
      th.colSpan = Math.max(1, _hgSpan[k]); th.style.display = _hgSpan[k] ? '' : 'none';
    }));
    table.querySelectorAll('.pv-scs-label:not(.pv-scs-label--split), .pv-subtotal-sep-label, .pv-pts-label').forEach(td => {
      td.colSpan = Math.max(1, _leadingVisible);
    });
    // サブコン小計（分けた形）：ラベルは「仕入の単価の列」の手前まで。仕入の列を隠したときは、仕入合計をラベルの中に戻す
    const _splitLead = (_isOn('cat') ? 1 : 0) + (_isOn('sv') ? 1 : 0) + 1 + (_isOn('pay') ? 2 : 0) + (_isOn('unit') ? 1 : 0);
    table.querySelectorAll('.pv-scs-label--split').forEach(td => {
      td.colSpan = Math.max(1, _splitLead);
      const tr = td.parentElement;
      const c = td.querySelector('.pv-scs-cost'), mg = td.querySelector('.pv-scs-margin');
      if (c) c.style.display = (_isOn('profit') && !_isOn('pay')) ? 'inline' : 'none';
      if (mg) mg.style.display = 'none';   // 粗利率は「利益」の列に出す
      if (tr) tr.querySelectorAll('.pv-scs-marginv').forEach(e => { e.style.display = _isOn('profit') ? 'block' : 'none'; });
    });
    table.classList.toggle('pv-jpy-off', !_isOn('jpy-conv'));
    requestAnimationFrame(_pvStickyLead);
    const _leadHead = 1 /* 項目名 */ + (_isOn('cat') ? 1 : 0) + (_isOn('sv') ? 1 : 0);
    table.querySelectorAll('tfoot tr.pv-total > td:first-child').forEach(td => {
      td.colSpan = Math.max(1, _leadHead);
    });

    // セクション表示切り替え
    const secMap = {
      meta:   'pvMeta',
      cond:   'pvCondBox',
      cargo:  'pvCargoBox',
      scope:  'pvScopeBox',
      remark: 'pvRemarkBox',
      tax:    'pvTaxBox',
    };
    document.querySelectorAll('.pv-sec-chk').forEach(chk => {
      const el = document.getElementById(secMap[chk.dataset.sec]);
      if (!el) return;
      // Only hide if currently shown (don't override display:none from data absence)
      if (!chk.checked) {
        el.dataset.pvHidden = '1';
        el.style.display = 'none';
      } else {
        delete el.dataset.pvHidden;
        // restore only if it was hidden by us (not by data absence)
        if (el.dataset.pvWasVisible === '1') el.style.display = '';
      }
    });

    // テーブル内リマーク行の表示切り替え
    const remarkRowChk = document.querySelector('.pv-sec-chk[data-sec="table-remark"]');
    if (remarkRowChk && table) {
      table.querySelectorAll('.pv-table-remark-row').forEach(tr => {
        tr.style.display = remarkRowChk.checked ? '' : 'none';
      });
    }

    // save settings
    const settings = {};
    document.querySelectorAll('.pv-col-chk, .pv-sec-chk').forEach(chk => {
      settings[chk.dataset.col || chk.dataset.sec] = chk.checked;
    });
    localStorage.setItem(PV_CUSTOMIZE_KEY, JSON.stringify(settings));

    // 社内/客先モードバナー・透かし更新
    const wrap = document.getElementById('previewTableWrap');
    const sensitive = isSensitiveOn();
    wrap?.classList.toggle('has-sensitive', sensitive);
    updateModeBanner(sensitive);

    // 列・セクションの表示切替で高さが変わるため、1画面フィットを再計算
    if (typeof fitPreviewToScreen === 'function') scheduleFitPreview();
  }

  // Design 42：CD・円換算・消費税は画面では既定でオフ。自分で切り替えたものだけ覚える
  //（pvColTouched_v1）。Excel／CSV は、自分で切り替えていない間は今までどおり出す。
  const PV_SCREEN_OFF = ['cd', 'jpy-conv', 'tax-col'];
  const PV_TOUCHED_KEY = 'pvColTouched_v1';
  function _pvTouched() {
    try { return JSON.parse(localStorage.getItem(PV_TOUCHED_KEY) || '{}') || {}; } catch (_) { return {}; }
  }
  function _pvTouch(k) {
    const t = _pvTouched(); t[k] = 1;
    try { localStorage.setItem(PV_TOUCHED_KEY, JSON.stringify(t)); } catch (_) {}
  }
  function initPreviewCustomize() {
    const touched = _pvTouched();
    let settings = {};
    try { settings = JSON.parse(localStorage.getItem(PV_CUSTOMIZE_KEY) || '{}') || {}; } catch (_) { settings = {}; }
    document.querySelectorAll('.pv-col-chk, .pv-sec-chk').forEach(chk => {
      const key = chk.dataset.col || chk.dataset.sec;
      if (PV_SCREEN_OFF.indexOf(key) >= 0 && !touched[key]) { chk.checked = false; return; }
      if (key in settings) chk.checked = settings[key];
    });
    const wrap = document.getElementById('pvCustomizeWrap');
    if (wrap && !wrap.dataset.touchSet) {
      wrap.dataset.touchSet = '1';
      wrap.addEventListener('change', e => {
        const c = e.target && e.target.closest && e.target.closest('.pv-col-chk');
        if (c && PV_SCREEN_OFF.indexOf(c.dataset.col) >= 0) _pvTouch(c.dataset.col);
      });
    }
  }

  function updateModeBanner(sensitive) {
    const banner = document.getElementById('pvModeBanner');
    if (!banner) return;
    if (sensitive == null) sensitive = isSensitiveOn();
    if (sensitive) {
      banner.className = 'pv-mode-banner pv-mode-internal';
      banner.textContent = '社内用モード（原価・乗せ幅・利益列が含まれています）— 客先への送付には使用しないでください';
    } else {
      banner.className = 'pv-mode-banner pv-mode-client';
      banner.textContent = '客先提示用モード（機密列は非表示）';
    }
  }

  function sensitiveColumnsGate(label) {
    if (!isSensitiveOn()) return true;
    return confirm(
      `⚠️ ${label}：原価・乗せ幅・利益列が含まれています。\n\n` +
      `客先への送付には使用しないでください。\n` +
      `社内用として出力しますか？`
    );
  }

  function _clientNoteGate() {
    const hasNote = collectData().some(d => d.note && d.note.trim());
    if (!hasNote) return true;
    return confirm(
      '📝 備考欄に内容が入力されています。\n\n' +
      '原価・社内情報が含まれていないか確認してください。\n\n' +
      'このまま客先用として出力しますか？'
    );
  }

  function _withClientColumns(fn) {
    const saved = {};
    document.querySelectorAll('.pv-col-chk').forEach(chk => { saved[chk.dataset.col] = chk.checked; });
    ['pay', 'cd', 'mk', 'profit'].forEach(k => {
      const chk = document.querySelector(`.pv-col-chk[data-col="${k}"]`);
      if (chk) chk.checked = false;
    });
    applyPreviewCustomize();
    try { fn(); }
    finally {
      document.querySelectorAll('.pv-col-chk').forEach(chk => {
        if (chk.dataset.col in saved) chk.checked = saved[chk.dataset.col];
      });
      applyPreviewCustomize();
    }
  }

  function exportExcelAsClient() {
    if (!_clientNoteGate()) return;
    _withClientColumns(() => exportExcel());
  }

  function exportPDFAsClient() {
    if (!_clientNoteGate()) return;
    _withClientColumns(() => {
      if (!_pvBypassed && !preOutputValidationGate('客先用 PDF 出力', exportPDFAsClient)) return;
      _pvBypassed = false;
      window.print();
    });
  }

  // 表計算レイアウトで内部スクロール化しうるセクション（テーブル＋補助セクション）
  function _pvScrollableEls() {
    return ['previewTableWrap', 'pvRemarkBox', 'pvCargoBox']
      .map(id => document.getElementById(id)).filter(Boolean);
  }
  function _pvResetScrollAreas() {
    _pvScrollableEls().forEach(el => { el.style.maxHeight = ''; el.style.overflowY = ''; });
  }

  function closePreview()  {
    const box = document.getElementById('previewBox');
    if (box) box.style.zoom = '';           // 縮小フィットをリセット（次回開く時に再計算）
    _pvResetScrollAreas();                  // 内部スクロール設定もリセット
    document.getElementById('previewOverlay').classList.remove('open');
  }

  // ========== プレビューを1画面に収める ==========
  // モーダル(#previewBox)が縦スクロールせず1画面に収まるよう自動調整する。
  // レイアウトごとに収め方を変える（ユーザー要望）:
  //   ・御見積書(doc): 横幅基準でフィット（通常は等倍＝元サイズ）。高さは縮小せず
  //        ページ送り＋オーバーレイ縦スクロールで対応（読みやすさ優先）。
  //   ・表計算(table): モーダルは原寸（横幅含む）のまま、情報量が多い時は内部スクロール。
  //        テーブルを主役とし、まずリマーク・貨物ボックスを内部スクロール化して余白を
  //        確保（テーブル領域がリマーク量で圧迫されないように）、それでも溢れる分だけ
  //        最後にテーブル自身を内部スクロールさせる。
  // どちらも収まらない極端なケースは overlay 側の overflow-y:auto にフォールバック。
  const PV_FIT_MIN_ZOOM = 0.4;
  const PV_FIT_MIN_TABLE_H = 220; // 表計算: テーブルスクロール領域の最小高さ(px)
  function fitPreviewToScreen() {
    const overlay = document.getElementById('previewOverlay');
    const box = document.getElementById('previewBox');
    if (!overlay || !box || !overlay.classList.contains('open')) return;
    // いったん全リセットして自然サイズを測る（zoom / 内部スクロール適用中の測定誤差を避ける）
    box.style.zoom = '';
    _pvResetScrollAreas();
    // 親 #tab-quote-make に zoom（大/中/小スケール）が掛かっていても、overlay と box は
    // 同じ座標系（同じ zoom 配下）にあるため、overlay.clientHeight との比で正しく算出できる。
    // overlay は position:fixed inset:0 なので clientHeight＝可視ビューポート高さ（ローカル CSS px）。
    const pad = 60; // overlay の上下パディング合計（CSS: padding 30px 20px）
    const avail = overlay.clientHeight - pad;
    if (avail <= 0) return;

    if (box.classList.contains('layout-doc')) {
      // 御見積書: 横幅基準でフィット（高さでは縮小しない＝読みやすさ優先）。
      // 1ページ(A4)が画面高さより高くても、ページ送り＋オーバーレイの縦スクロールで対応する。
      // 通常幅のモニターでは等倍（元のサイズ）で表示され、極端に狭い時だけ横幅に合わせて縮小。
      const naturalW = box.offsetWidth;
      const availW = overlay.clientWidth - 40; // overlay 左右パディング合計（CSS: padding 30px 20px）
      if (!naturalW || availW <= 0) { box.style.zoom = ''; return; }
      const z = availW / naturalW;
      if (z >= 1) { box.style.zoom = ''; return; } // 収まっている → 等倍
      box.style.zoom = String(Math.max(PV_FIT_MIN_ZOOM, z));
      return;
    }

    // 表計算: テーブルを主役に内部スクロール化（モーダルは1画面・原寸を維持）
    const tableWrap = document.getElementById('previewTableWrap');
    if (!tableWrap) return;
    let overflow = box.offsetHeight - avail;
    if (overflow <= 0) return; // すでに収まっている → そのまま

    // (1) 補助セクション（リマーク→貨物）を先に縮めて余白を確保（各々の最小高さまで）
    const flexSecs = [
      { el: document.getElementById('pvRemarkBox'), min: 120 },
      { el: document.getElementById('pvCargoBox'),  min: 100 },
    ];
    for (const s of flexSecs) {
      if (overflow <= 0) break;
      if (!s.el || s.el.style.display === 'none') continue;
      const h = s.el.offsetHeight;
      const reducible = Math.max(0, h - s.min);
      if (reducible <= 0) continue;
      const cut = Math.min(overflow, reducible);
      s.el.style.maxHeight = (h - cut) + 'px';
      s.el.style.overflowY = 'auto';
      overflow -= cut;
    }

    // (2) まだ溢れる分だけテーブル自身を内部スクロール（最小高さは確保）
    if (overflow > 0) {
      const tH = tableWrap.offsetHeight;
      const target = Math.max(PV_FIT_MIN_TABLE_H, tH - overflow);
      tableWrap.style.maxHeight = target + 'px';
      tableWrap.style.overflowY = 'auto';
    }
  }
  window.fitPreviewToScreen = fitPreviewToScreen;
  // レイアウト/カスタマイズ/ページ送り後に高さが変わるため、複数タイミングで再フィット
  function scheduleFitPreview() {
    requestAnimationFrame(fitPreviewToScreen);
    setTimeout(fitPreviewToScreen, 130); // 御見積書(doc)の非同期レンダリング後の保険
  }

  // ========== プレビューのレイアウト切替（表計算 / 御見積書フォーマット） ==========
  function overlayClick(e) { if (e.target === document.getElementById('previewOverlay')) closePreview(); }
  let _pvLayout = (function () {
    // Design 41（案2）：プレビューは社内確認の表計算だけ。お客様向けの御見積書は PDF 出力（openQuoteDoc）に一本化
    return 'table';
  })();
  // A4 縦（96dpi 換算）: 210×297mm ≈ 794×1123px
  const A4_W = 794, A4_H = 1123;
  let _docPage = 0, _docPages = 1;

  function applyPreviewLayout() {
    const box = document.getElementById('previewBox');
    if (!box) return;
    box.classList.toggle('layout-doc', _pvLayout === 'doc');
    document.querySelectorAll('.pv-layout-btn').forEach(b =>
      b.classList.toggle('is-on', b.dataset.pvl === _pvLayout));
    const h2 = box.querySelector('h2');
    if (h2) h2.textContent = '🧮 社内チェック表（原価・利益つき）';
    const mt = box.querySelector('.pv-main-title'); if (mt) mt.textContent = '🧮 社内チェック表（原価・利益つき）';
    if (_pvLayout === 'doc') {
      // 御見積書用 発行日／有効期限 入力欄を現在のフォーム値で同期
      const hdr = getQuoteHeader();
      const dEl = document.getElementById('pvDocDate');
      const vEl = document.getElementById('pvDocValid');
      if (dEl) dEl.value = hdr.date || '';
      if (vEl) {
        vEl.type = (!hdr.validUntil || /^\d{4}-\d{2}-\d{2}$/.test(hdr.validUntil)) ? 'date' : 'text';
        vEl.value = hdr.validUntil || '';
      }
      renderDocPreview();
    }
  }
  function setPreviewLayout(mode) {
    if (mode === 'doc') {   // 見積書レイアウトは廃止：PDF 出力の画面を開く
      closePreview();
      if (typeof window.openQuoteDoc === 'function') window.openQuoteDoc();
      return;
    }
    _pvLayout = 'table';
    try { localStorage.setItem('pvLayout_v1', _pvLayout); } catch (_) {}
    _docPage = 0;
    applyPreviewLayout();
    scheduleFitPreview(); // レイアウト切替で高さが変わるため再フィット
  }
  window.setPreviewLayout = setPreviewLayout;
  // 見積書の画面から「社内チェック表」を開く（確認ガイドは見積書の画面を開くときに済ませているので出し直さない）
  window.openPreviewDirect = function () { _pvBypassed = true; openPreview(); };
  // 社内チェック表から見積書の画面へ戻る（2 つの画面を重ねない）
  window.pvBackToDoc = function () { closePreview(); if (typeof window.openQuoteDoc === 'function') window.openQuoteDoc(); };

  // 御見積書を A4 ページに分割してプレビュー（複数ページ時はページ送りを表示）
  function renderDocPreview() {
    const wrap = document.getElementById('previewDocWrap');
    if (!wrap || typeof buildQuoteDocHTML !== 'function') return;
    wrap.innerHTML =
      '<div class="qd-pager" id="qdPager" style="display:none;">' +
        '<button class="qd-pg-btn" id="qdPrevPg" type="button">‹ 前のページ</button>' +
        '<span class="qd-pg-ind" id="qdPgInd">1 / 1</span>' +
        '<button class="qd-pg-btn" id="qdNextPg" type="button">次のページ ›</button>' +
      '</div>' +
      '<div class="qd-viewport" id="qdViewport">' +
        '<div class="qd-doc-scroll" id="qdDocScroll">' + buildQuoteDocHTML() + '</div>' +
      '</div>';
    const prev = wrap.querySelector('#qdPrevPg');
    const next = wrap.querySelector('#qdNextPg');
    if (prev) prev.onclick = () => { _docPage = Math.max(0, _docPage - 1); applyDocPage(); };
    if (next) next.onclick = () => { _docPage = Math.min(_docPages - 1, _docPage + 1); applyDocPage(); };
    // レンダリング後に高さを測ってページ数を算出
    const measure = () => {
      const page = wrap.querySelector('.qd-page');
      const h = page ? page.scrollHeight : 0;
      if (!h) return; // まだレイアウト未確定
      _docPages = Math.max(1, Math.ceil(h / A4_H));
      if (_docPage > _docPages - 1) _docPage = _docPages - 1;
      const pager = wrap.querySelector('#qdPager');
      if (pager) pager.style.display = _docPages > 1 ? 'flex' : 'none';
      applyDocPage();
      fitPreviewToScreen(); // ページ数・ページャ確定後に1画面へフィット
    };
    requestAnimationFrame(measure);
    setTimeout(measure, 80); // rAF が走らない環境向けの保険
  }
  function applyDocPage() {
    const wrap = document.getElementById('previewDocWrap');
    if (!wrap) return;
    const scroll = wrap.querySelector('#qdDocScroll');
    if (scroll) scroll.style.transform = 'translateY(' + (-_docPage * A4_H) + 'px)';
    const ind = wrap.querySelector('#qdPgInd');
    if (ind) ind.textContent = (_docPage + 1) + ' / ' + _docPages;
    const prev = wrap.querySelector('#qdPrevPg');
    const next = wrap.querySelector('#qdNextPg');
    if (prev) prev.disabled = _docPage <= 0;
    if (next) next.disabled = _docPage >= _docPages - 1;
  }

  // ========== プレビュー表示カスタマイズ → 出力書類への連動 ==========
  // 現在の pv-col-chk 状態をオブジェクトで取得（チェックボックスが無ければ既定値 true）
  function getPreviewVisibility() {
    const def = { cat: true, pay: true, unit: true, bill: true, mk: true, 'jpy-conv': true, profit: true, note: true, sv: true, 'tax-col': true };
    // 探索は #pvCustomizeWrap 配下に限定する。document 全体の querySelectorAll は
    // 明細行が増えるほど重くなり、行ごとに呼ぶと読み込みが行数の二乗で膨らむ。
    const wrap = document.getElementById('pvCustomizeWrap');
    const touched = _pvTouched();
    (wrap || document).querySelectorAll('.pv-col-chk').forEach(chk => {
      const k = chk.dataset.col;
      if (!k || !(k in def)) return;
      // 画面だけ既定でオフにした列は、自分で切り替えるまで出力では今までどおり出す
      if (PV_SCREEN_OFF.indexOf(k) >= 0 && !touched[k]) return;
      def[k] = chk.checked;
    });
    return def;
  }
  // PV グループ → CSV/TSV/Excel の列キー集合（unit は pay から独立トグル）
  const PV_GROUP_TO_KEYS = {
    cat:       ['cat'],
    pay:       ['pq', 'pc', 'pp', 'cd'],
    unit:      ['un'],
    bill:      ['bq', 'bc', 'bp'],
    mk:        ['mk'],
    'jpy-conv':['jpyConv'],
    profit:    ['profit'],
    note:      ['note'],
    sv:        ['sv'],
  };
  function getVisibleKeysFromPreview() {
    const vis = getPreviewVisibility();
    // 'name' と 'sub' は常時表示（プレビューでもトグル対象外）
    const visKeys = new Set(['name', 'sub']);
    Object.keys(PV_GROUP_TO_KEYS).forEach(g => {
      if (vis[g]) PV_GROUP_TO_KEYS[g].forEach(k => visKeys.add(k));
    });
    return visKeys;
  }
  // CSV モーダルのチェックボックスをプレビュー設定に同期
  function syncCsvColsToPreview() {
    const visKeys = getVisibleKeysFromPreview();
    document.querySelectorAll('.csv-col-chk').forEach(chk => {
      chk.checked = visKeys.has(chk.dataset.col);
    });
  }

  // TSV 列定義（プレビュー表示カスタマイズに連動。sv をカテゴリ直後に配置）
  const TSV_COL_DEFS = [
    { hdr: 'カテゴリ', fn: d => getCatLabel(d.cat),    pvGroup: 'cat',    role: 'cat'    },
    { hdr: 'サブコン', fn: d => d.sv || '',            pvGroup: 'sv',     role: 'sv'     },
    { hdr: '項目名',   fn: d => d.name + (d._cond ? '（発生時/必要時のみ）' : '') + (d._ref ? '（参考情報）' : ''), pvGroup: null,     role: 'name'   },
    { hdr: '数量',     fn: d => fmtRaw(d.pq),          pvGroup: 'pay',    role: 'pq'     },
    { hdr: '単位',     fn: d => d.un || '',            pvGroup: 'unit',   role: 'un'     },
    { hdr: '通貨',     fn: d => d.pc,                  pvGroup: 'pay',    role: 'pc'     },
    { hdr: '単価',     fn: d => d._actual ? '実費' : (minPriceText(d.pp, d.ppmin, d.pc, d.un) || fmtRaw(d.pp)), pvGroup: 'pay',    role: 'pp'     },
    { hdr: 'CD',       fn: d => d._actual ? '' : fmtRaw(d.cd),     pvGroup: 'pay',    role: 'cd'     },
    { hdr: '数量',     fn: d => fmtRaw(d.bq),          pvGroup: 'bill',   role: 'bq'     },
    { hdr: '通貨',     fn: d => d.bc,                  pvGroup: 'bill',   role: 'bc'     },
    { hdr: '単価',     fn: d => d._actual ? '実費' : (_rgRaw(d) || minPriceText(d.bp, d.bpmin, d.bc, d.un, d.bq) || fmtRaw(d.bp)), pvGroup: 'bill',   role: 'bp'     },
    { hdr: '乗せ幅',       fn: d => d._actual ? '' : fmtRaw(d.mk),     pvGroup: 'mk',       role: 'mk'     },
    { hdr: '円換算(JPY)', fn: d => { if (d._actual) return '実費'; const s = minAmt((d.bq||0)*(d.bp||0), d.bpmin); return (d.bc && d.bc !== 'JPY') ? fmtRaw(typeof toJPY === 'function' ? Math.ceil(toJPY(s, d.bc)) : s) : '—'; }, pvGroup: 'jpy-conv', role: 'jpyConv' },
    { hdr: '利益',         fn: d => d._actual ? '—' : fmtRaw(d.profit), pvGroup: 'profit',   role: 'profit' },
    { hdr: '備考',         fn: d => d.note,                pvGroup: 'note',     role: 'note'   },
  ];

  function copyTSV() {
    const data = collectData().filter(d => !d.zc);   // 0円確認済み行はプレビューと同じく出力しない
    if (!data.length) return;
    if (!_pvBypassed && !preOutputValidationGate('クリップボードコピー', copyTSV)) return;
    _pvBypassed = false;
    if (!sensitiveColumnsGate('クリップボードコピー')) return;
    const hdr = getQuoteHeader();
    let totCost = 0, totBill = 0, totMk = 0;
    // 外貨が混じるときは通貨の違う数値をそのまま足さず、JPY 換算で集計する（Excel 出力・プレビューと同じ考え方）
    let totPrJpy = 0, totMkJpy = 0, hasFxTsv = false;
    const _toJ = (a, c) => (c && c !== 'JPY' && typeof toJPY === 'function') ? toJPY(a, c) : a;
    data.forEach(d => {
      if (d._actual || d._cond || d._ref) return;
      totCost += d.cost; totBill += d.bill; totMk += d.mk;
      totPrJpy += Math.ceil(_toJ(d.bill, d.bc)) - Math.ceil(_toJ(d.cost, d.pc));
      totMkJpy += _toJ(d.mk, d.bc);
      if ((d.bc && d.bc !== 'JPY') || (d.pc && d.pc !== 'JPY')) hasFxTsv = true;
    });
    const totPr = hasFxTsv ? totPrJpy : totBill - totCost;
    if (hasFxTsv) totMk = Math.ceil(totMkJpy);
    const vis = getPreviewVisibility();
    const visCols = TSV_COL_DEFS.filter(c => !c.pvGroup || vis[c.pvGroup]);
    const idxOf = role => visCols.findIndex(c => c.role === role);

    const lines = [];
    if (hdr.ref || hdr.customer || hdr.person || hdr.date || hdr.validUntil) {
      if (hdr.ref)        lines.push(`見積もり番号\t${hdr.ref}`);
      if (hdr.customer)   lines.push(`お客様\t${hdr.customer}`);
      if (hdr.person)     lines.push(`担当\t${formatRecipientPerson(hdr.customer, hdr.person)}`);
      lines.push(`発行日\t${hdr.date || _pvTodayIso()}`);
      if (hdr.validUntil) lines.push(`有効期限\t${hdr.validUntil}`);
      lines.push('');
    }
    // ヘッダ行
    lines.push(visCols.map(c => c.hdr).join('\t'));
    // データ行
    data.forEach(d => lines.push(visCols.map(c => c.fn(d)).join('\t')));
    // 合計行（先頭セルに「合計」、利益／乗せ幅列に値、CD/通貨は「—」または空）
    const totalRow = visCols.map(c => {
      if (c.role === 'cat')    return hasFxTsv ? '合計（≈JPY換算）' : '合計';
      if (c.role === 'cd')     return '—';
      if (c.role === 'mk')     return fmtRaw(totMk);
      if (c.role === 'profit') return fmtRaw(totPr);
      return '';
    });
    lines.push(totalRow.join('\t'));
    const scopeTextTsv = (document.getElementById('qf-scope')?.value || '').trim();
    if (scopeTextTsv) {
      lines.push('');
      lines.push('【作業範囲】');
      scopeTextTsv.split('\n').forEach(l => { if (l.trim()) lines.push(l); });
    }
    const remarkText = getRemarkTextForOutput();   // 全体リマーク＋常時付記
    if (remarkText) {
      lines.push('');
      lines.push('【条件・リマーク】');
      remarkText.split('\n').forEach(l => { if (l.trim()) lines.push(l); });
    }
    // 監査メタ：為替出典・取得日時・作成日
    const meta = getFxAuditMeta();
    lines.push('');
    lines.push(meta.fxLine);
    lines.push(meta.created);
    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      const msg = document.getElementById('copyMsg');
      msg.classList.add('show');
      setTimeout(() => msg.classList.remove('show'), 2500);
      quoteShowToast('📋 クリップボードにコピーしました！', 'success');
    }).catch(() => { alert('コピーに失敗しました。'); quoteShowToast('⚠️ コピーに失敗しました', 'error'); });
  }

  // ========== PDF 出力 ==========
  function exportPDF() {
    if (!_pvBypassed && !preOutputValidationGate('PDF 出力（印刷）', exportPDF)) return;
    _pvBypassed = false;
    if (!sensitiveColumnsGate('PDF 出力')) return;
    // 見積書レイアウトは、埋め込みプレビュー環境でも確実に印刷できるよう
    // 独立した印刷ウィンドウに書き出して印刷する（アプリDOM/競合CSSの影響を排除）。
    if (_pvLayout === 'doc') { printDocStandalone(); return; }
    window.print();
  }

  // 御見積書を独立ウィンドウに書き出して印刷（環境非依存）。
  // ポップアップがブロックされた場合は従来の window.print() にフォールバック。
  function _docViewportUnlock() {
    // qd-doc-scroll の translateY と qd-viewport の overflow を一時解除して全ページを可視化
    const scroll = document.getElementById('qdDocScroll');
    const vp     = document.getElementById('qdViewport');
    const saved  = { transform: scroll?.style.transform, height: vp?.style.height, overflow: vp?.style.overflow };
    if (scroll) scroll.style.transform = 'none';
    if (vp) { vp.style.height = 'auto'; vp.style.overflow = 'visible'; }
    return saved;
  }
  function _docViewportRestore(saved) {
    const scroll = document.getElementById('qdDocScroll');
    const vp     = document.getElementById('qdViewport');
    if (scroll) scroll.style.transform = saved.transform ?? '';
    if (vp) { vp.style.height = saved.height ?? ''; vp.style.overflow = saved.overflow ?? ''; }
  }

  // beforeprint/afterprint で doc-layout 印刷時に viewport 制約を JS レベルで解除
  // （CSS :has() が効かない環境やポップアップブロック時のフォールバック対策）
  let _beforePrintSaved = null;
  window.addEventListener('beforeprint', function () {
    if (_pvLayout !== 'doc') return;
    _beforePrintSaved = _docViewportUnlock();
  });
  window.addEventListener('afterprint', function () {
    if (_beforePrintSaved) { _docViewportRestore(_beforePrintSaved); _beforePrintSaved = null; }
  });

  function printDocStandalone() {
    if (typeof buildQuoteDocHTML !== 'function') { window.print(); return; }
    const docHtml = buildQuoteDocHTML();
    const w = window.open('', '_blank', 'width=900,height=1100');
    if (!w) {
      // ポップアップ不可（サンドボックス等）→ ビューポート制約をJSで解除してその場印刷
      if (window.quoteShowToast) quoteShowToast('ポップアップがブロックされました。印刷ダイアログをそのままお使いください。備考など全ページが出力されます。', 'warn');
      window.print();
      return;
    }
    // 現在ページの CSS（リンク＋インライン）を引き継ぎ、.qd-* スタイルを適用
    let head = '';
    document.querySelectorAll('link[rel="stylesheet"]').forEach(el => {
      const href = el.href; if (href) head += '<link rel="stylesheet" href="' + href + '">';
    });
    document.querySelectorAll('style').forEach(el => { head += '<style>' + el.textContent + '</style>'; });
    const printCss =
      '<style>' +
      '@page{size:A4 portrait;margin:14mm;}' +
      'html,body{margin:0;padding:0;background:#fff;}' +
      // 御見積書のあとに「テキスト版のページ」が続くときも縦に並べ、改ページ（break-before）が効くよう、横並びの flex にしない（中央寄せは .qd-page の margin:auto）
      '.qd-doc-print-host{display:block;padding:16px;}' +
      '.qd-doc-print-host .qd-page{box-shadow:none!important;width:100%!important;max-width:794px;min-height:auto!important;margin:0 auto!important;}' +
      '@media print{.qd-doc-print-host{padding:0;}.qd-doc-print-host .qd-page{max-width:none;padding:0!important;}}' +
      '</style>';
    w.document.open();
    w.document.write(
      '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>御見積書</title>' +
      head + printCss +
      '</head><body><div class="qd-doc-print-host">' + docHtml + '</div></body></html>'
    );
    w.document.close();
    w.focus();
    // フォント・レイアウト確定後に印刷ダイアログを開く
    const fire = () => { try { w.focus(); w.print(); } catch (e) {} };
    if (w.document.fonts && w.document.fonts.ready) {
      w.document.fonts.ready.then(() => setTimeout(fire, 250));
    } else {
      setTimeout(fire, 600);
    }
  }
  window.printDocStandalone = printDocStandalone;

  // ========== フィット印刷（表計算レイアウト） ==========
  // 表の自然幅を計測し zoom で A4 に収める。@page で向き指定も注入。
  function printFitPage(orientation) {
    const table = document.getElementById('previewTable');
    if (!table) { window.print(); return; }

    // ── 計測フェーズ ──────────────────────────────────────────
    // 印刷で実際に使う font-size/padding に縮小した状態で自然幅を計測する。
    // スクリーン表示時（12px フォント）のまま計測すると zoom が過小になるため。
    const ms = document.createElement('style');
    ms.textContent = '#previewTable{font-size:8px!important}' +
                     '#previewTable th,#previewTable td{padding:1px 3px!important}';
    document.head.appendChild(ms);
    void table.offsetHeight; // 強制リフロー
    const naturalW = table.scrollWidth;
    document.head.removeChild(ms);

    // A4 内容域 (96 dpi, 10mm 余白) : 縦 ≈ 718px、横 ≈ 1047px
    const pageW = orientation === 'landscape' ? 1047 : 718;
    const scale = naturalW > 0 ? Math.min(1, pageW / naturalW) : 1;

    // 縮小率が低いとき（印刷でもまだ文字が小さい）は案内トーストを出す
    if (scale < 0.8 && typeof quoteShowToast === 'function') {
      quoteShowToast(
        'フィット印刷: 縮小率 ' + Math.round(scale * 100) + '% です。' +
        '左レールで不要な列（利益・乗せ幅など）を非表示にすると読みやすくなります。',
        'info'
      );
    }

    // ── 印刷スタイル注入 ─────────────────────────────────────
    document.body.classList.add('pv-fit-print', 'pv-fit-' + orientation);

    const styleId = 'pvFitPrintStyle';
    let el = document.getElementById(styleId);
    if (!el) { el = document.createElement('style'); el.id = styleId; document.head.appendChild(el); }
    const PFX = 'body.pv-fit-print:has(#previewOverlay.open):not(:has(#previewBox.layout-doc))';
    el.textContent = [
      '@media print {',
      '  @page pvFitL { size: A4 landscape; margin: 10mm; }',
      '  @page pvFitP { size: A4 portrait;  margin: 10mm; }',
      '  body.pv-fit-landscape:has(#previewOverlay.open):not(:has(#previewBox.layout-doc)) #previewBox { page: pvFitL; }',
      '  body.pv-fit-portrait:has(#previewOverlay.open):not(:has(#previewBox.layout-doc))  #previewBox { page: pvFitP; }',
      // 計測と同じ font/padding に統一（既存 10px/2px ルールを上書き）
      '  ' + PFX + ' #previewTable { font-size: 8px !important; width: max-content !important; }',
      '  ' + PFX + ' #previewTable th,',
      '  ' + PFX + ' #previewTable td { padding: 1px 3px !important; }',
      // 計測した自然幅 → ページ幅に zoom で収める
      '  ' + PFX + ' #previewTableWrap { zoom: ' + scale.toFixed(5) + ' !important; }',
      '}',
    ].join('\n');

    const cleanup = () => {
      el.textContent = '';
      document.body.classList.remove('pv-fit-print', 'pv-fit-landscape', 'pv-fit-portrait');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
  }
  window.printFitPage = printFitPage;
  // 出力前チェックは PDF 直接出力（quote-pdf.js の quickQuotePdf）からも使う
  window.preOutputValidationGate = preOutputValidationGate;
  window.sensitiveColumnsGate    = sensitiveColumnsGate;

  // ========== Excel 出力（SheetJS） ==========
  // 各列定義に pvGroup を付け、プレビュー表示カスタマイズに連動して列を絞り込む
  // pvGroup: null は常時表示（名前/課税/小計）
  const XLSX_COL_DEFS = [
    { hdr: 'カテゴリ',     fn: d => getCatLabel(d.cat),    pvGroup: 'cat',    role: 'cat'    },
    { hdr: 'サブコン',     fn: d => d.sv || '',            pvGroup: 'sv',     role: 'sv'     },
    { hdr: '項目名',       fn: d => d.name + (d._cond ? '（発生時/必要時のみ）' : '') + (d._ref ? '（参考情報）' : ''), pvGroup: null,     role: 'name'   },
    { hdr: '課税',         fn: d => d.taxed ? '*' : '',   pvGroup: null,     role: 'tax'    },
    { hdr: '数量(原価)',   fn: d => d.pq,                  pvGroup: 'pay',    role: 'pq'     },
    { hdr: '単位',         fn: d => d.un || '',            pvGroup: 'unit',   role: 'un'     },
    { hdr: '通貨(原価)',   fn: d => d.pc,                  pvGroup: 'pay',    role: 'pc'     },
    { hdr: '単価(原価)',   fn: d => d._actual ? '実費' : d.pp, pvGroup: 'pay',    role: 'pp'     },
    { hdr: 'CD',           fn: d => d._actual ? '' : d.cd, pvGroup: 'pay',    role: 'cd'     },
    { hdr: '数量(請求)',   fn: d => d.bq,                  pvGroup: 'bill',   role: 'bq'     },
    { hdr: '通貨(請求)',   fn: d => d.bc,                  pvGroup: 'bill',   role: 'bc'     },
    { hdr: '単価(請求)',   fn: d => d._actual ? '実費' : d.bp, pvGroup: 'bill',   role: 'bp'     },
    { hdr: '乗せ幅',       fn: d => d._actual ? '' : d.mk, pvGroup: 'mk',     role: 'mk'     },
    { hdr: '小計',         fn: d => d._actual ? '実費' : minAmt((d.bq || 0) * (d.bp || 0), d.bpmin), pvGroup: null,      role: 'sub'     },
    { hdr: '円換算(JPY)', fn: d => { if (d._actual) return '実費'; const s = minAmt((d.bq||0)*(d.bp||0), d.bpmin); return (d.bc && d.bc !== 'JPY') ? (typeof toJPY === 'function' ? Math.ceil(toJPY(s, d.bc)) : '') : ''; }, pvGroup: 'jpy-conv', role: 'jpyConv' },
    { hdr: '消費税',       fn: d => (d.taxed && !d._actual) ? minAmt((d.bq||0)*(d.bp||0), d.bpmin)*getEffectiveTaxRate() : '', pvGroup: 'tax-col', role: 'taxAmt' },
    { hdr: '利益',         fn: d => d._actual ? '—' : d.profit, pvGroup: 'profit', role: 'profit' },
    { hdr: '備考',         fn: d => d.note,                pvGroup: 'note',   role: 'note'   },
  ];

  function _buildCcySummaryAoA(allRows, taxRate) {
    const ccyData = {};
    allRows.forEach(d => {
      if (d._type !== 'data') return;
      if (d._actual || d._cond || d._ref) return;   // 実費・都度請求・参考情報は合計に含めない（本体の合計行と同じ）
      const bc  = d.bc || 'JPY';
      const sub = minAmt((d.bq || 0) * (d.bp || 0), d.bpmin);
      if (!ccyData[bc]) ccyData[bc] = { sub: 0, taxedSub: 0, exemptSub: 0 };
      ccyData[bc].sub += sub;
      if (d.taxed) ccyData[bc].taxedSub += sub;
      else         ccyData[bc].exemptSub += sub;
    });
    const ccyKeys = Object.keys(ccyData).sort((a, b) => a === 'JPY' ? -1 : b === 'JPY' ? 1 : a.localeCompare(b));
    const hasMixed = ccyKeys.some(c => ccyData[c].taxedSub > 0 && ccyData[c].exemptSub > 0);
    if (ccyKeys.length <= 1 && !hasMixed) return [];
    const rows = [
      [],
      ['■ 通貨別内訳'],
      ['通貨', '小計', 'うち課税', 'うち免税', `消費税額（${Math.round(taxRate * 100)}%）`, '円換算（JPY）'],
    ];
    ccyKeys.forEach(ccy => {
      const g = ccyData[ccy];
      if (!g.sub) return;
      // 外貨建ては輸出免税が原則のため消費税は JPY 行のみ計算
      const taxAmt = (ccy === 'JPY') ? SharedCalc.taxAmount(SharedCalc.jpyRound(g.taxedSub), taxRate) : 0;
      const jpySub = (typeof toJPY === 'function' && ccy !== 'JPY') ? Math.ceil(toJPY(g.sub, ccy)) : '';
      rows.push([
        ccy,
        g.sub,
        g.taxedSub || '',
        g.exemptSub || '',
        taxAmt || '',
        jpySub,
      ]);
    });
    return rows;
  }

  function exportExcel() {
    if (typeof XLSX === 'undefined') {
      alert('SheetJSライブラリが読み込まれていません。ページを再読み込みしてください。');
      return;
    }
    if (!_pvBypassed && !preOutputValidationGate('Excel 出力', exportExcel)) return;
    _pvBypassed = false;
    if (!sensitiveColumnsGate('Excel 出力')) return;
    const allRows = collectAllRows().filter(r => !r._hideQuote && !r.zc);  // 見積書非表示・0円確認済みの行は出力しない（プレビューと同じ）
    const data = allRows.filter(r => r._type === 'data');
    if (!data.length) { alert('行がありません。'); return; }
    const hdr = getQuoteHeader();
    const vis = getPreviewVisibility();
    // プレビュー表示カスタマイズで非表示にしたグループの列を除外
    const visCols = XLSX_COL_DEFS.filter(c => !c.pvGroup || vis[c.pvGroup]);
    const idxOf = role => visCols.findIndex(c => c.role === role);
    const idxSub     = idxOf('sub');
    const idxJpyConv = idxOf('jpyConv');
    const idxTaxAmt  = idxOf('taxAmt');
    const idxProfit  = idxOf('profit');

    const aoaRows = [];
    if (hdr.ref)        aoaRows.push(['見積もり番号', hdr.ref]);
    if (hdr.customer)   aoaRows.push(['お客様', hdr.customer]);
    if (hdr.person)     aoaRows.push(['担当', formatRecipientPerson(hdr.customer, hdr.person)]);
    aoaRows.push(['発行日', hdr.date || _pvTodayIso()]);
    if (hdr.validUntil) aoaRows.push(['有効期限', hdr.validUntil]);
    // 引き合い条件（POL/POD/インコタームズ/輸送モード/コンテナ/貨物名）
    const cExcel = getConditions();
    const routePairs = (cExcel.routes && cExcel.routes.length >= 1)
      ? (routeLegItems(cExcel.direction, cExcel.routes, false) || cExcel.routes.map((r, i) => ({ r, label: cExcel.routes.length === 1 ? '航路' : `航路${i + 1}` }))).map(({ r, label }) => [
          label,
          [r.plan ? `【${String(r.plan).trim()}】` : '',
           (typeof window.formatRouteCarrierLine === 'function')
             ? window.formatRouteCarrierLine(r)
             : [r.carrier, r.service ? `(${r.service})` : ''].filter(Boolean).join(' '),
           [r.pol, r.via, r.pod].filter(Boolean).join(' → '),
           r.tt ? `T/T: ${r.tt}` : ''
          ].filter(Boolean).join('　'),
        ])
      : [['POL（積み地）', cExcel.pol], ['POD（揚げ地）', cExcel.pod]];
    const condPairs = [
      ...routePairs,
      ['ICD（インランドデポ）', cExcel.icd],
      ...(dirIsRound(cExcel.direction) && cExcel.incotermsRet && cExcel.incotermsRet !== cExcel.incoterms
        ? [[`インコタームズ 往路（${dirLegName(cExcel.direction, 'out')}）`, cExcel.incoterms], [`インコタームズ 復路（${dirLegName(cExcel.direction, 'ret')}）`, cExcel.incotermsRet]]
        : [['インコタームズ', cExcel.incoterms]]),
      ['荷役条件', cExcel.handling],
      ['輸送モード', cExcel.mode],
      ['コンテナ', cExcel.container], ['貨物名', cExcel.cargo],
    ].filter(([, v]) => v);
    if (condPairs.length) condPairs.forEach(([k, v]) => aoaRows.push([k, v]));
    if (aoaRows.length) aoaRows.push([]);

    // 列ヘッダ
    aoaRows.push(visCols.map(c => c.hdr));

    let totSub = 0, totJpyConv = 0, totTaxAmt = 0, totProfit = 0;
    let totTaxAmtJpy = 0, totProfitJpy = 0;
    let hasFxRows = false;
    allRows.forEach(d => {
      if (d._type === 'remark') {
        if (d.text) {
          const row = visCols.map(() => '');
          row[0] = `💬 ${d.text}`;
          aoaRows.push(row);
        }
        return;
      }
      if (d._type === 'subtotal') {
        const row = visCols.map(() => '');
        row[0] = `━━ ${d.label || '小計'}`;
        if (idxSub    >= 0) row[idxSub]    = d.subtotalText;
        if (idxProfit >= 0) row[idxProfit] = d.profitText;
        aoaRows.push(row);
        return;
      }
      const sub     = minAmt((d.bq || 0) * (d.bp || 0), d.bpmin);
      const cost    = d.cost;   // 最低料金（ミニマム）適用後の仕入。行の利益(d.profit)と同じ基準にそろえる
      const jpy     = typeof toJPY === 'function' ? Math.ceil(toJPY(sub, d.bc))  : sub;
      const costJpy = typeof toJPY === 'function' ? Math.ceil(toJPY(cost, d.pc)) : cost;
      const taxAmt  = (d.taxed && !d._actual) ? sub * getEffectiveTaxRate() : 0;
      if (!d._actual && !d._cond && !d._ref) {  // 実費・都度請求・参考情報は合計に含めない
        totSub        += sub;
        totJpyConv    += jpy;
        totTaxAmt     += taxAmt;
        // 外貨建ては輸出免税が原則のため JPY 行のみ税計算
        totTaxAmtJpy  += (d.bc === 'JPY' && d.taxed) ? jpy : 0;   // ここでは課税対象を足し、下で 1 回だけ税にする
        totProfit     += d.profit;
        totProfitJpy  += jpy - costJpy;
        // 売通貨だけでなく仕入通貨も見る：売=JPYでも仕入が外貨の行が混じっていれば
        // native 合計（totProfit）は通貨の異なる値を混ぜて合算することになるため、
        // JPY 換算合計（totProfitJpy）を使う判定に含める
        if ((d.bc && d.bc !== 'JPY') || (d.pc && d.pc !== 'JPY')) hasFxRows = true;
      }
      aoaRows.push(visCols.map(c => c.fn(d)));
    });
    // 合計行（外貨混在時は JPY 換算ベースで集計）
    aoaRows.push([]);
    const totalRow = visCols.map(() => '');
    totalRow[0] = hasFxRows ? '合　計（≈JPY換算）' : '合　計';
    if (idxSub     >= 0) totalRow[idxSub]     = hasFxRows ? totJpyConv              : totSub;
    if (idxJpyConv >= 0) totalRow[idxJpyConv] = hasFxRows ? totJpyConv              : '';
    totTaxAmtJpy = SharedCalc.taxAmount(totTaxAmtJpy, getEffectiveTaxRate());
    if (idxTaxAmt  >= 0) totalRow[idxTaxAmt]  = totTaxAmtJpy;   // 外貨が無いときも全部円の行なので同じ値（1 回だけ計算した消費税）
    if (idxProfit  >= 0) totalRow[idxProfit]  = hasFxRows ? Math.ceil(totProfitJpy) : totProfit;
    aoaRows.push(totalRow);

    // 通貨別内訳サマリー
    const ccySummary = _buildCcySummaryAoA(allRows, getEffectiveTaxRate());
    ccySummary.forEach(r => aoaRows.push(r));

    // 作業範囲
    const scopeTextXls = (document.getElementById('qf-scope')?.value || '').trim();
    if (scopeTextXls) {
      aoaRows.push([]);
      aoaRows.push(['【作業範囲】']);
      scopeTextXls.split('\n').forEach(line => { if (line.trim()) aoaRows.push([line]); });
    }
    // 条件・リマーク
    const remarkText = (typeof getRemarkTextForOutput === 'function' ? getRemarkTextForOutput() : getRemarkText?.()) || '';
    if (remarkText) {
      aoaRows.push([]);
      aoaRows.push(['【条件・リマーク】']);
      remarkText.split('\n').forEach(line => { if (line.trim()) aoaRows.push([line]); });
    }
    // 監査メタ：為替出典・取得日時・作成日（最下段）
    const xMeta = getFxAuditMeta();
    aoaRows.push([]);
    aoaRows.push([xMeta.fxLine]);
    aoaRows.push([xMeta.created]);

    const ws   = XLSX.utils.aoa_to_sheet(aoaRows);
    // 列幅を実際のセル内容から動的計算（最小4・最大60文字）
    const colWidths = [];
    aoaRows.forEach(row => {
      if (!Array.isArray(row)) return;
      row.forEach((cell, ci) => {
        const len = cell == null ? 0 : String(cell).length;
        colWidths[ci] = Math.min(60, Math.max(colWidths[ci] || 4, len));
      });
    });
    ws['!cols'] = colWidths.map(w => ({ wch: w || 4 }));
    const wb   = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '見積もり');
    XLSX.writeFile(wb, buildFileName('xlsx'));
    quoteShowToast('📊 Excelファイルを出力しました', 'success');
  }

  // CSV列定義（key: collectData()の行データキー、hdr: ヘッダ文字列。sv を cat 直後に配置）
  const CSV_COL_DEFS = [
    { key: 'cat',    hdr: 'カテゴリ',       fn: d => d.cat },
    { key: 'sv',     hdr: 'サブコン',       fn: d => d.sv || '' },
    { key: 'name',   hdr: '項目名',         fn: d => d.name + (d._cond ? '（発生時/必要時のみ）' : '') + (d._ref ? '（参考情報）' : '') },
    { key: 'pq',     hdr: '数量',           fn: d => fmtRaw(d.pq) },
    { key: 'un',     hdr: '単位',           fn: d => d.un || '' },
    { key: 'pc',     hdr: '通貨',           fn: d => d.pc },
    { key: 'pp',     hdr: '単価',           fn: d => d._actual ? '実費' : (minPriceText(d.pp, d.ppmin, d.pc, d.un) || fmtRaw(d.pp)) },
    { key: 'cd',     hdr: 'CD',             fn: d => d._actual ? '' : fmtRaw(d.cd) },
    { key: 'bq',     hdr: '数量(請求)',     fn: d => fmtRaw(d.bq) },
    { key: 'bc',     hdr: '通貨(請求)',     fn: d => d.bc },
    { key: 'bp',     hdr: '単価(請求)',     fn: d => d._actual ? '実費' : (_rgRaw(d) || minPriceText(d.bp, d.bpmin, d.bc, d.un, d.bq) || fmtRaw(d.bp)) },
    { key: 'mk',     hdr: '乗せ幅',         fn: d => d._actual ? '' : fmtRaw(d.mk) },
    { key: 'sub',    hdr: '小計',           fn: d => d._actual ? '実費' : fmtRaw(minAmt((d.bq||0)*(d.bp||0), d.bpmin)) },
    { key: 'profit', hdr: '利益',           fn: d => d._actual ? '—' : fmtRaw(d.profit) },
    { key: 'note',   hdr: '備考',           fn: d => d.note },
  ];

  function downloadCSV() {
    const data = collectData();
    if (!data.length) { alert('行がありません。'); return; }
    if (!_pvBypassed && !preOutputValidationGate('CSV ダウンロード', downloadCSV)) return;
    _pvBypassed = false;
    // プレビューの表示カスタマイズを CSV モーダルへ反映（モーダル内で再編集可）
    syncCsvColsToPreview();
    document.getElementById('csvColModal').classList.add('open');
  }

  function closeCsvColModal() {
    document.getElementById('csvColModal').classList.remove('open');
  }

  // CSV列プリセット
  // client: 客先提示用（カテゴリ・項目名・単位・請求数量・請求通貨・請求単価・小計・備考）
  // internal: 社内管理用（全列）
  const CSV_PRESET_COLS = {
    client:   ['cat', 'name', 'un', 'bq', 'bc', 'bp', 'sub', 'note'],
    internal: ['cat', 'name', 'pq', 'un', 'pc', 'pp', 'cd', 'bq', 'bc', 'bp', 'mk', 'sub', 'profit', 'note', 'sv'],
  };

  function applyCsvPreset(presetKey) {
    const cols = CSV_PRESET_COLS[presetKey];
    if (!cols) return;
    document.querySelectorAll('.csv-col-chk').forEach(chk => {
      chk.checked = cols.includes(chk.dataset.col);
    });
  }

  function toggleAllCsvCols() {
    const chks = document.querySelectorAll('.csv-col-chk');
    const allChecked = [...chks].every(c => c.checked);
    chks.forEach(c => c.checked = !allChecked);
  }

  function doDownloadCSV() {
    const data = collectData();
    if (!data.length) { closeCsvColModal(); alert('行がありません。'); return; }
    const selected = [...document.querySelectorAll('.csv-col-chk:checked')].map(c => c.dataset.col);
    if (!selected.length) { alert('1列以上を選択してください。'); return; }
    const cols = CSV_COL_DEFS.filter(c => selected.includes(c.key));
    const headerRow = cols.map(c => csvEsc(c.hdr)).join(',');
    const dataRows  = data.map(d => cols.map(c => csvEsc(c.fn(d))).join(','));
    const BOM  = '﻿';
    const blob = new Blob([BOM + [headerRow, ...dataRows].join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url;
    a.download = buildFileName('csv');
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);
    closeCsvColModal();
  }

  // ========== CSV読み込み ==========
  function toggleCsvZone() {
    const zone = document.getElementById('csvDropZone');
    const msg  = document.getElementById('csvMsg');
    zone.style.display = zone.style.display === 'block' ? 'none' : 'block';
    msg.className = ''; msg.textContent = '';
  }
  function onDragOver(e)  { e.preventDefault(); document.getElementById('csvDropZone').classList.add('active'); }
  function onDragLeave()  { document.getElementById('csvDropZone').classList.remove('active'); }
  function onDrop(e) {
    e.preventDefault();
    document.getElementById('csvDropZone').classList.remove('active');
    const file = e.dataTransfer.files[0];
    if (file) parseCSVFile(file);
  }
  function loadCSV(e) {
    const file = e.target.files[0];
    if (file) parseCSVFile(file);
    e.target.value = '';
  }

  function parseCSVFile(file) {
    if (!file.name.endsWith('.csv')) {
      showCsvMsg('error', '⚠️ CSVファイル（.csv）を選択してください'); return;
    }
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        let text = ev.target.result.replace(/^﻿/, '');
        const rows = parseCSVText(text);
        if (!rows.length) { showCsvMsg('error', '⚠️ データが見つかりませんでした'); return; }
        let dataRows = rows;
        if (rows[0][0] && isNaN(parseFloat(rows[0][0]))) dataRows = rows.slice(1);
        dataRows = dataRows.filter(r => r[0] && r[0] !== '合計' && !r[0].startsWith('カテゴリ'));
        if (!dataRows.length) { showCsvMsg('error', '⚠️ 有効なデータ行がありませんでした'); return; }

        // 先頭列がカテゴリのraw値なら新フォーマット（cat, sv, name, pq, un, pc, pp, cd, bq, bc, bp, mk, sub, profit, note）
        // 旧フォーマット（name, pq, pc, pp, ...）は off=0 で扱う
        const isNewFmt = CAT_VALUES.includes(normCat(dataRows[0][0]));
        let added = 0;
        dataRows.forEach(cols => {
          rowCount++;
          const id = rowCount;
          const tr = document.createElement('tr');
          tr.id = `row-${id}`;
          tr.replaceChildren(buildRowHTML(id));
          document.getElementById('tableBody').appendChild(tr);
          initDrag(tr);

          let cat, sv, rawName, pq, un, pc, pp, bq, bc, bp, mk, nt;
          if (isNewFmt) {
            // 新フォーマット: col0=cat, col1=sv, col2=name, col3=pq, col4=un, col5=pc, col6=pp,
            //                  col7=cd, col8=bq, col9=bc, col10=bp, col11=mk, col12=sub, col13=profit, col14=note
            cat     = cols[0] || '';
            sv      = cols[1] || '';
            rawName = cols[2] || '';
            pq      = parseFloat(cols[3]) || 1;
            un      = cols[4] || '';
            pc      = cols[5] || 'JPY';
            pp      = parseFloat(cols[6]) || 0;
            bq      = parseFloat(cols[8]) || null;
            bc      = cols[9] || '';
            bp      = parseFloat(cols[10]) || null;
            mk      = parseFloat(cols[11]) || 0;
            nt      = cols[14] || '';
          } else {
            // 旧フォーマット: col0=name, col1=pq, col2=pc, col3=pp, col4=mk, col5=note
            cat     = '';
            sv      = '';
            rawName = cols[0] || '';
            pq      = parseFloat(cols[1]) || 1;
            un      = '';
            pc      = cols[2] || 'JPY';
            pp      = parseFloat(cols[3]) || 0;
            bq      = null;
            bc      = '';
            bp      = null;
            mk      = parseFloat(cols[4]) || 0;
            nt      = cols[5] || '';
          }
          const taxed = rawName.startsWith('*');
          const name  = taxed ? rawName.slice(1) : rawName;

          document.getElementById(`nm-${id}`).value = name;
          document.getElementById(`pq-${id}`).value = pq;
          document.getElementById(`pp-${id}`).value = pp;
          document.getElementById(`mk-${id}`).value = mk;
          document.getElementById(`nt-${id}`).value = nt;
          if (sv) document.getElementById(`sv-${id}`).value = sv;
          if (un) document.getElementById(`un-${id}`).value = un;
          const pcEl = document.getElementById(`pc-${id}`);
          if (pcEl && CURRENCIES.includes(pc)) pcEl.value = pc;
          if (cat) cat = normCat(cat);   // 廃止したカテゴリは「その他」へ
          if (cat && CAT_VALUES.includes(cat)) {
            document.getElementById(`cat-${id}`).value = cat;
            onCatChange(id);
          }
          if (taxed) { document.getElementById(`tx-${id}`).checked = true; toggleTax(id); }
          // 請求側フィールドを先に onPay で計算してから、CSV の値で上書き
          onPay(id);
          if (bq !== null) {
            const bqEl = document.getElementById(`bq-${id}`);
            if (bqEl) bqEl.value = bq;
          }
          if (bc && CURRENCIES.includes(bc)) {
            const bcEl = document.getElementById(`bc-${id}`);
            if (bcEl) bcEl.value = bc;
          }
          if (bp !== null) {
            const bpEl = document.getElementById(`bp-${id}`);
            if (bpEl) bpEl.value = bp;
          }
          checkUnfilled(id);
          added++;
        });
        showCsvMsg('success', `✅ ${added}行を読み込みました！`);
      } catch (err) {
        showCsvMsg('error', `⚠️ 読み込みエラー：${err.message}`);
      }
    };
    reader.readAsText(file, 'UTF-8');
  }

  function parseCSVText(text) {
    const rows = [];
    text.split(/\r?\n/).forEach(line => {
      if (!line.trim()) return;
      const cols = [];
      let cur = '', inQ = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (inQ) {
          if (c === '"' && line[i+1] === '"') { cur += '"'; i++; }
          else if (c === '"') { inQ = false; }
          else cur += c;
        } else {
          if (c === '"') inQ = true;
          else if (c === ',') { cols.push(cur); cur = ''; }
          else cur += c;
        }
      }
      cols.push(cur);
      rows.push(cols);
    });
    return rows;
  }

  function showCsvMsg(type, text) {
    const el = document.getElementById('csvMsg');
    el.className = type; el.textContent = text;
    setTimeout(() => { el.className = ''; el.textContent = ''; }, 4000);
  }

  // ========== プリセット比較 ==========

  function _extractPresetStats(presetData) {
    const data = migrateRowCells(presetData);
    const rows = (data.rows || []).filter(r => r._type === 'data');
    let totBillJpy = 0, totCostJpy = 0, totMk = 0, taxedBillJpy = 0;
    const byCategory = {};
    const rowItems = [];

    rows.forEach(r => {
      const cells = r.cells || [];
      // DOM 順: [0]=row-select-chk, [1]=cat, [2]=sv, [3]=tx, [4]=nm,
      //         [5]=pq, [6]=un, [7]=pc, [8]=pp, [9]=cd(ro),
      //         [10]=bq(ro), [11]=bc, [12]=bp(ro), [13]=mk, [14]=nt
      const cat   = cells[1] || '';
      const sv    = cells[2] || '';
      const taxed = !!cells[3];
      const name  = cells[4] || '';
      const pq    = parseFloat(cells[5]) || 0;
      const pc    = cells[7] || 'JPY';
      const pp    = parseFloat(cells[8]) || 0;
      const bq    = parseFloat(cells[10]) || 0;
      const bc    = cells[11] || 'JPY';
      const bp    = parseFloat(cells[12]) || 0;
      const mk    = parseFloat(cells[13]) || 0;

      const billOrig = minAmt(bq * bp, cells[31]);   // cells[30]=ppmin、[31]=bpmin（ミニマム）
      const costOrig = minAmt(pq * pp, cells[30]);
      const conv = (amt, ccy) =>
        (typeof toJPY === 'function') ? toJPY(amt, ccy) : (ccy === 'JPY' ? amt : 0);

      const billJpy = conv(billOrig, bc);
      const costJpy = conv(costOrig, pc);

      totBillJpy += billJpy;
      totCostJpy += costJpy;
      totMk      += conv(mk, bc);
      if (taxed) taxedBillJpy += billJpy;

      if (!byCategory[cat]) byCategory[cat] = 0;
      byCategory[cat] += billJpy;

      rowItems.push({ name, cat, sv, bc, billJpy, costJpy });
    });

    const totProfit  = totBillJpy - totCostJpy;
    const profitRate = SharedCalc.grossMarginPct(totBillJpy, totCostJpy); // 売上ベース粗利率（B）
    return { totBillJpy, totCostJpy, totProfit, totMk, profitRate, taxedBillJpy, byCategory, rowItems };
  }

  // 比較の対象は ☁️ チーム共有の案件（更新が新しい順に最大 100 件）。開くたびに取得し直す。
  let _cmpPresets = [];
  async function openCompare() {
    const listEl  = document.getElementById('cmpPresetList');
    const resultEl = document.getElementById('cmpResult');
    if (!listEl) return;
    _cmpPresets = [];
    const c = (typeof window.quoteCloudClient === 'function') ? window.quoteCloudClient() : null;
    const loggedIn = !!(c && typeof window.quoteCloudUser === 'function' && window.quoteCloudUser());
    listEl.innerHTML = loggedIn
      ? '<p class="cmp-empty-msg">読み込み中…</p>'
      : '<p class="cmp-empty-msg">比較するには、右上の「Google でログイン」からログインしてください（チーム共有の案件を比べます）。</p>';
    if (resultEl) resultEl.innerHTML = '';
    const printBtn0 = document.getElementById('cmpPrintBtn');
    if (printBtn0) printBtn0.style.display = 'none';
    document.getElementById('compareOverlay').classList.add('open');
    if (!loggedIn) return;
    const { data, error } = await c.from('quote_presets').select('id,name,data,updated_at')
      .order('updated_at', { ascending: false }).limit(100);
    if (error) { listEl.innerHTML = '<p class="cmp-empty-msg">⚠️ 取得に失敗しました：' + escHtml(error.message || String(error)) + '</p>'; return; }
    _cmpPresets = data || [];
    if (!_cmpPresets.length) {
      listEl.innerHTML = '<p class="cmp-empty-msg">チーム共有に保存された案件がありません。先に案件を保存してください。</p>';
    } else {
      listEl.innerHTML = _cmpPresets.map((p, i) =>
        `<label class="cmp-preset-item" id="cmpItem-${i}">
          <input type="checkbox" class="cmp-chk" value="${i}" onchange="toggleCmpItem(this)">
          ${escHtml(p.name || `案件 ${i+1}`)}
        </label>`
      ).join('');
    }
  }

  function toggleCmpItem(chk) {
    const checked = document.querySelectorAll('.cmp-chk:checked');
    if (checked.length > 4) { chk.checked = false; return; }
    const label = chk.closest('label');
    if (label) label.classList.toggle('checked', chk.checked);
  }

  function closeCompare() {
    document.getElementById('compareOverlay').classList.remove('open');
  }

  function runCompare() {
    const presets  = _cmpPresets;
    const selected = [...document.querySelectorAll('.cmp-chk:checked')].map(c => parseInt(c.value, 10));
    if (selected.length < 2) {
      alert('比較する案件を 2 件以上選択してください。');
      return;
    }

    const items = selected.map(i => ({
      name:  presets[i].name || `案件 ${i+1}`,
      stats: _extractPresetStats(presets[i].data),
    }));

    const fmtJpy = n => Math.round(n).toLocaleString('ja-JP');
    const fmtPct = (n, bill) => bill > 0 ? n.toFixed(1) + '%' : '—';
    const profitStyle = n => n < 0 ? 'color:#c0392b;font-weight:700;' : 'color:#1a7a1a;font-weight:700;';
    const diffFmt = d => (d > 0 ? '+' : '') + fmtJpy(Math.round(d));
    const diffStyle = d => d > 0 ? 'color:#c0392b;' : d < 0 ? 'color:#1a7a1a;' : 'color:#aaa;';

    const is2 = items.length === 2;
    const colCount = items.length + (is2 ? 1 : 0); // +1 for diff column

    // サマリーテーブル
    const summaryHead = `<tr><th></th>${items.map(it => `<th>${escHtml(it.name)}</th>`).join('')}${is2 ? '<th>差分</th>' : ''}</tr>`;
    const sRow = (label, vals, dVal, cls = '') => {
      const diffCell = is2 ? `<td class="cmp-num" style="${diffStyle(dVal)}">${dVal !== 0 ? diffFmt(dVal) : '—'}</td>` : '';
      return `<tr class="${cls}"><td>${escHtml(label)}</td>${vals.map(v => `<td class="cmp-num">${v}</td>`).join('')}${diffCell}</tr>`;
    };

    const d = is2 ? (v => items[0].stats[v] - items[1].stats[v]) : () => 0;

    let html = `<table class="cmp-table"><thead>${summaryHead}</thead><tbody>`;
    html += `<tr class="cmp-row-section"><td colspan="${colCount+1}">■ 集計（全額 JPY 換算）</td></tr>`;
    html += sRow('売上合計 (JPY)', items.map(it => fmtJpy(it.stats.totBillJpy)), d('totBillJpy'));
    html += sRow('原価合計 (JPY)', items.map(it => fmtJpy(it.stats.totCostJpy)), d('totCostJpy'));
    html += `<tr><td>利益 (JPY)</td>${items.map(it =>
      `<td class="cmp-num" style="${profitStyle(it.stats.totProfit)}">${fmtJpy(it.stats.totProfit)}</td>`
    ).join('')}${is2 ? `<td class="cmp-num" style="${diffStyle(d('totProfit'))}">${d('totProfit') !== 0 ? diffFmt(d('totProfit')) : '—'}</td>` : ''}</tr>`;
    html += `<tr><td>利益率</td>${items.map(it =>
      `<td class="cmp-num" style="${profitStyle(it.stats.totProfit)}">${fmtPct(it.stats.profitRate, it.stats.totBillJpy)}</td>`
    ).join('')}${is2 ? `<td></td>` : ''}</tr>`;
    html += sRow('乗せ幅合計 (JPY)', items.map(it => fmtJpy(it.stats.totMk)), d('totMk'));
    html += `</tbody></table>`;

    // 2プリセット選択時: 行別差分テーブル
    if (is2) {
      const rowsA = items[0].stats.rowItems;
      const rowsB = items[1].stats.rowItems;
      const usedB = new Set();
      const pairs = [];
      rowsA.forEach(ra => {
        const bIdx = rowsB.findIndex((rb, i) => !usedB.has(i) && rb.name === ra.name && rb.cat === ra.cat);
        if (bIdx >= 0) { pairs.push({ a: ra, b: rowsB[bIdx] }); usedB.add(bIdx); }
        else pairs.push({ a: ra, b: null });
      });
      rowsB.forEach((rb, i) => { if (!usedB.has(i)) pairs.push({ a: null, b: rb }); });

      html += `<div class="cmp-section-head">■ 行別比較（売上 JPY換算）</div>
      <table class="cmp-detail-table">
        <thead><tr>
          <th>カテゴリ</th><th>項目名</th>
          <th>${escHtml(items[0].name)}</th>
          <th>${escHtml(items[1].name)}</th>
          <th>差分</th>
        </tr></thead><tbody>`;

      const allCats = new Set();
      items.forEach(it => Object.keys(it.stats.byCategory).forEach(c => allCats.add(c)));
      const catOrder = CATEGORIES.map(c => c.value).filter(v => v && allCats.has(v));
      [...allCats].forEach(c => { if (!catOrder.includes(c)) catOrder.push(c); });

      catOrder.forEach(cat => {
        const catPairs = pairs.filter(p => ((p.a || p.b).cat) === cat);
        if (!catPairs.length) return;
        html += `<tr class="cmp-detail-cat-head"><td colspan="5">${escHtml(getCatLabel(cat) || cat || '(未設定)')}</td></tr>`;
        catPairs.forEach(({ a, b }) => {
          const billA = a ? a.billJpy : null;
          const billB = b ? b.billJpy : null;
          const diff  = (billA ?? 0) - (billB ?? 0);
          const name  = (a || b).name;
          const onlyA = a && !b;
          const onlyB = !a && b;
          const rowCls = onlyA ? 'cmp-row-only-a' : onlyB ? 'cmp-row-only-b' : diff !== 0 ? 'cmp-row-changed' : '';
          const dText  = onlyA ? '(削除)' : onlyB ? '(追加)' : diff !== 0 ? diffFmt(diff) : '—';
          html += `<tr class="${rowCls}">
            <td></td>
            <td>${escHtml(name)}</td>
            <td class="cmp-num">${billA !== null ? fmtJpy(billA) : '—'}</td>
            <td class="cmp-num">${billB !== null ? fmtJpy(billB) : '—'}</td>
            <td class="cmp-num" style="${onlyA || onlyB ? '' : diffStyle(diff)}">${dText}</td>
          </tr>`;
        });
      });
      // カテゴリ未設定の行も含める
      pairs.filter(p => !((p.a || p.b).cat)).forEach(({ a, b }) => {
        const billA = a ? a.billJpy : null;
        const billB = b ? b.billJpy : null;
        const diff  = (billA ?? 0) - (billB ?? 0);
        const name  = (a || b).name;
        const onlyA = a && !b;
        const onlyB = !a && b;
        const rowCls = onlyA ? 'cmp-row-only-a' : onlyB ? 'cmp-row-only-b' : diff !== 0 ? 'cmp-row-changed' : '';
        const dText  = onlyA ? '(削除)' : onlyB ? '(追加)' : diff !== 0 ? diffFmt(diff) : '—';
        html += `<tr class="${rowCls}">
          <td>—</td>
          <td>${escHtml(name)}</td>
          <td class="cmp-num">${billA !== null ? fmtJpy(billA) : '—'}</td>
          <td class="cmp-num">${billB !== null ? fmtJpy(billB) : '—'}</td>
          <td class="cmp-num" style="${onlyA || onlyB ? '' : diffStyle(diff)}">${dText}</td>
        </tr>`;
      });

      const totDiff = Math.round(items[0].stats.totBillJpy - items[1].stats.totBillJpy);
      html += `</tbody><tfoot><tr>
        <td colspan="2" style="text-align:right;font-weight:700;">合計 (JPY)</td>
        <td class="cmp-num">${fmtJpy(items[0].stats.totBillJpy)}</td>
        <td class="cmp-num">${fmtJpy(items[1].stats.totBillJpy)}</td>
        <td class="cmp-num" style="${diffStyle(totDiff)}">${totDiff !== 0 ? diffFmt(totDiff) : '—'}</td>
      </tr></tfoot></table>`;
    } else {
      // 3-4プリセット: カテゴリ別内訳のみ
      const allCats = new Set();
      items.forEach(it => Object.keys(it.stats.byCategory).forEach(c => allCats.add(c)));
      const catOrder = CATEGORIES.map(c => c.value).filter(v => v && allCats.has(v));
      [...allCats].forEach(c => { if (!catOrder.includes(c)) catOrder.push(c); });
      if (catOrder.length) {
        html += `<table class="cmp-table"><thead>${`<tr><th></th>${items.map(it => `<th>${escHtml(it.name)}</th>`).join('')}</tr>`}</thead><tbody>`;
        html += `<tr class="cmp-row-section"><td colspan="${items.length+1}">■ カテゴリ別売上内訳 (JPY)</td></tr>`;
        catOrder.forEach(cat => {
          const label = getCatLabel(cat) || cat || '(未設定)';
          html += `<tr class="cmp-row-cat"><td>${escHtml(label)}</td>${items.map(it => `<td class="cmp-num">${fmtJpy(it.stats.byCategory[cat] || 0)}</td>`).join('')}</tr>`;
        });
        html += '</tbody></table>';
      }
    }

    const resultEl = document.getElementById('cmpResult');
    if (resultEl) resultEl.innerHTML = html;
    const printBtn = document.getElementById('cmpPrintBtn');
    if (printBtn) printBtn.style.display = '';
  }
