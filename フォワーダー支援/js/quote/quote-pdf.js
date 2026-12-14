// ========== 御見積書フォーマット PDF 出力（案A：原本忠実型） ==========
// 見積タブの実データから、正式な御見積書レイアウトを生成して印刷（PDF保存）する。
// 依存: getQuoteHeader, collectAllRows, getConditions, getEffectiveTaxRate,
//       getCatLabel, toJPY（preview.js / ui.js で定義済み・window 経由で参照）

(function () {
  'use strict';

  const ISSUER_KEY = 'quoteIssuer_v1';
  const ISSUER_DEFAULT = {
    company: 'JCT株式会社',
    zip: '',
    address1: '東京都港区芝浦2-11-5',
    address2: '五十嵐ビルディング 3階',
    tel: '03-5765-7668',
    fax: '03-5765-7667',
    regno: '',     // インボイス登録番号（任意）
    greeting: '毎度格別のお引き立てを賜り、厚く御礼申し上げます。\n下記の通り、御見積り申し上げます。\n何卒ご用命の程、宜しくお願い申し上げます。',
    // 英語出力（「🌐 英語で出力」ON）用。空欄の項目は日本語の値にフォールバックする
    // （挨拶文のみ標準の英文を初期値として持つ）
    companyEn: '', address1En: '', address2En: '',
    greetingEn: 'Thank you for your continued support.\nPlease find our quotation below.\nWe look forward to your favorable consideration.',
  };

  function loadIssuer() {
    try {
      const v = JSON.parse(localStorage.getItem(ISSUER_KEY) || '{}');
      return Object.assign({}, ISSUER_DEFAULT, v);
    } catch (e) { return Object.assign({}, ISSUER_DEFAULT); }
  }
  function saveIssuer(obj) {
    try { localStorage.setItem(ISSUER_KEY, JSON.stringify(obj)); } catch (e) {}
  }

  // 合計・税サマリ非表示オプション（パターン比較用途）。御見積書出力のみに作用。
  const HIDE_TOTAL_KEY = 'quoteDocHideTotal_v1';
  // 案件ごとの値（隠し項目）を優先し、空なら今までどおりこの端末の値（Design 58：合計・図解・英語は案件に保存）
  function _caseFlag(id) {
    const v = (document.getElementById(id) || {}).value || '';
    return v === '1' ? true : v === '0' ? false : null;
  }
  function _setCaseFlag(id, on) {
    const f = document.getElementById(id);
    if (!f || f.value === (on ? '1' : '0')) return;
    f.value = on ? '1' : '0';
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    f.dispatchEvent(new Event('input', { bubbles: true }));   // 未保存の変更として知らせる
  }
  function loadHideTotal() {
    const c = _caseFlag('qf-doc-total');   // '1'＝合計を出す
    if (c !== null) return !c;
    try { return localStorage.getItem(HIDE_TOTAL_KEY) === '1'; } catch (e) { return false; }
  }
  // 小計の表示（案件ごと・隠し項目 #qf-subtotal-mode に保存。空＝おまかせ）
  const SUBTOTAL_MODES = ['auto', 'all', 'subcon', 'pattern', 'none'];
  function loadSubtotalMode() {
    const v = (document.getElementById('qf-subtotal-mode')?.value || '').trim();
    return SUBTOTAL_MODES.includes(v) ? v : 'auto';
  }
  // パターン名を出すか（案件ごと・隠し項目 #qf-pattern-names。空＝出す／'0'＝出さない）
  function loadPatternNames() {
    return (document.getElementById('qf-pattern-names')?.value || '').trim() !== '0';
  }
  function savePatternNames(on) {
    const f = document.getElementById('qf-pattern-names');
    if (f) f.value = on ? '' : '0';
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (f) f.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function saveSubtotalMode(v) {
    const f = document.getElementById('qf-subtotal-mode');
    if (f) f.value = (v === 'auto' || !SUBTOTAL_MODES.includes(v)) ? '' : v;
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (f) f.dispatchEvent(new Event('input', { bubbles: true }));   // 未保存の変更として知らせる
  }
  // PDF 出力後にステータスを「提示済み」へ進めるか（既定 ON）
  const AUTO_STATUS_KEY = 'quoteDocAutoStatus_v1';
  function loadAutoStatus() {
    try { return localStorage.getItem(AUTO_STATUS_KEY) !== '0'; } catch (e) { return true; }
  }
  function saveAutoStatus(on) {
    try { localStorage.setItem(AUTO_STATUS_KEY, on ? '1' : '0'); } catch (e) {}
  }
  function saveHideTotal(on) {
    try { localStorage.setItem(HIDE_TOTAL_KEY, on ? '1' : '0'); } catch (e) {}
    _setCaseFlag('qf-doc-total', !on);
  }

  // 英語出力オプション（海外客先向け）。御見積書PDFの固定ラベル（見出し・項目名・
  // 合計欄等）のみを英訳する。品名・備考・サブコン名等のユーザー入力本文（自由記述）は
  // 対象外で日本語のまま出力される（別途翻訳が必要な場合は手動で英語入力すること）。
  const LANG_EN_KEY = 'quoteDocLangEn_v1';
  function loadLangEn() {
    const c = _caseFlag('qf-doc-en');
    if (c !== null) return c;
    try { return localStorage.getItem(LANG_EN_KEY) === '1'; } catch (e) { return false; }
  }
  function saveLangEn(on) {
    try { localStorage.setItem(LANG_EN_KEY, on ? '1' : '0'); } catch (e) {}
    _setCaseFlag('qf-doc-en', on);
  }

  // QR コード（要点の文字）・テキスト版のページ（案件ごと＝隠し項目 #qf-doc-qr／#qf-doc-text・空なら この端末の値・既定は出さない）
  const DOC_QR_KEY = 'quoteDocQr_v1', DOC_TEXT_KEY = 'quoteDocText_v1';
  function _flagLoad(id, key) {
    const c = _caseFlag(id);
    if (c !== null) return c;
    try { return localStorage.getItem(key) === '1'; } catch (e) { return false; }
  }
  function _flagSave(id, key, on) {
    try { localStorage.setItem(key, on ? '1' : '0'); } catch (e) {}
    _setCaseFlag(id, on);
  }
  const loadDocQr = () => _flagLoad('qf-doc-qr', DOC_QR_KEY);
  const loadDocText = () => _flagLoad('qf-doc-text', DOC_TEXT_KEY);
  // QR の中身（2026-12）：iPhone の標準カメラは「文字だけの QR」の全文を見せず、電話番号などに見える所を札にするだけ。
  // そこで QR は要点を表示するページ（qr.html）へのリンクにし、要点の文字は # の後ろに入れる（# の後ろはサーバーへ送られず、どこにも残らない）。
  // 文字は UTF-8 を Base32（英大文字 A〜Z と数字 2〜7）にして、QR の英数字モードで詰める（Base64 をバイトで入れるより約 2 割小さい）
  const QR_VIEW_PROD = 'https://shogoa68-cmyk.github.io/forwarder-support/qr.html';
  function _qrViewBase() {
    if (window.QR_VIEW_URL) return String(window.QR_VIEW_URL);
    try { if (location.protocol === 'https:') return new URL('qr.html', location.href.split('#')[0]).href.split('?')[0]; } catch (e) {}
    return QR_VIEW_PROD;   // 手元のファイル・試験のサーバーから出したときも、本番の表示ページを指す
  }
  const _B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  function _b32(text) {
    const bytes = new TextEncoder().encode(String(text || ''));
    let out = '', buf = 0, bits = 0;
    for (const b of bytes) { buf = (buf << 8) | b; bits += 8; while (bits >= 5) { out += _B32[(buf >>> (bits - 5)) & 31]; bits -= 5; } buf &= 0xff; }
    if (bits > 0) out += _B32[(buf << (5 - bits)) & 31];
    return out;
  }
  // { url：QR に入れるリンク全体, prefix：表示ページの URL＋#, data：Base32 の文字 }（試験からも使う）
  window.qdQrLink = function (text) {
    const prefix = _qrViewBase() + '#', data = _b32(text);
    return { url: prefix + data, prefix, data };
  };
  // QR コードの SVG（qrcode-generator・誤り訂正 M）。リンクの頭はバイト、要点は英数字モード。部品が読めていない・入りきらないときは ''
  function _qrSvg(text) {
    const Q = window.qrcode;
    if (typeof Q !== 'function' || !text) return '';
    try {
      if (Q.stringToBytesFuncs && Q.stringToBytesFuncs['UTF-8']) Q.stringToBytes = Q.stringToBytesFuncs['UTF-8'];
      const lk = window.qdQrLink(text);
      const q = Q(0, 'M');
      q.addData(lk.prefix, 'Byte');
      q.addData(lk.data, 'Alphanumeric');
      q.make();
      return q.createSvgTag({ cellSize: 2, margin: 8, scalable: true });
    } catch (e) { return ''; }
  }
  // 作った用紙に QR コード（最初の .qd-foot の先頭）とテキスト版のページ（最後）を足す。
  // single：いま当てている案だけ（一括出力・案の併記なし）／wrap：案の併記のとき各案に航路を当てる包み
  // QR コード・テキスト版は、いまは使わない（2026-12 ユーザーの判断：PDF からのコピーが Windows で文字化けし、QR も一旦見送り）。
  // スイッチを画面から隠し、案件に ON が残っていても出さない。仕組みは残してあり、window.QD_TEXT_OUTPUTS = true で戻る（試験もこれで動かす）。
  function _textOutputsEnabled() { return window.QD_TEXT_OUTPUTS === true; }
  function _addTextOutputs(html, single, wrap) {
    if (!_textOutputsEnabled()) return html;
    const qrOn = loadDocQr(), txOn = loadDocText();
    if ((!qrOn && !txOn) || typeof window.quoteDocText !== 'function') return html;
    let d;
    try { d = window.quoteDocText({ en: _curLangEn, single, wrap, hideTotal: loadHideTotal(), textPage: txOn, maxBytes: 420 }); } catch (e) { return html; }
    if (!d) return html;
    let out = String(html);
    if (qrOn) {
      const svg = _qrSvg(d.qr);
      const blk = svg
        ? `<div class="qd-qr">${svg}<div class="qd-qr-cap">${_curLangEn ? 'Scan to view a text summary of this quotation' : 'スマホで読み取ると、見積の要点を文字で見られます'}</div></div>`
        : `<div class="qd-qr qd-qr-none">${_curLangEn ? '(QR code unavailable)' : '（QR コードを作れませんでした）'}</div>`;
      out = out.replace('<div class="qd-foot">', '<div class="qd-foot">' + blk);
    }
    if (txOn && d.full) {
      out += `<div class="qd-page qd-textpage">
        <div class="qd-tp-h">${_curLangEn ? 'Text version (for copying)' : 'テキスト版（コピー用）'}<small>${_curLangEn ? 'Select and copy the text below to paste it into your system or e-mail.' : '下の文字を選んでコピーすると、システムやメールにそのまま貼り付けられます。'}</small></div>
        <pre class="qd-tp-body">${esc(d.full)}</pre>
      </div>`;
    }
    return out;
  }

  // 固定ラベル対訳表。t(key) は現在の出力言語（_curLangEn）に応じて日本語/英語を返す。
  const LABELS = {
    docTitle:       ['御 見 積 書', 'QUOTATION'],
    quoteNo:        ['見積書NO', 'Quote No.'],
    date:           ['DATE', 'Date'],
    page:           ['PAGE', 'Page'],
    itemCol:        ['見積項目／摘要', 'Description'],
    qtyCol:         ['数量', 'Qty'],
    unitCol:        ['単位', 'Unit'],
    priceCol:       ['単価', 'Unit Price'],
    amountCol:      ['金額(JPY)', 'Amount (JPY)'],
    totalAmount:    ['御見積額', 'Total Quotation'],
    validUntil:     ['本見積書有効期限', 'Valid Until'],
    notesTitle:     ['見積項目（＊印は課税対象取引です）', 'Items marked with * are subject to consumption tax.'],
    currency:       ['通貨', 'Currency'],
    rate:           ['レート', 'Rate'],
    exemptSub:      ['小計（免税分）', 'Subtotal (Tax-exempt)'],
    taxableSub:     ['課税対象小計', 'Taxable Subtotal'],
    tax:            ['消費税', 'Consumption Tax'],
    grandTotal:     ['合計見積額', 'Grand Total'],
    subtotal:       ['小計', 'Subtotal'],
    incoterms:      ['建値（INCOTERMS）', 'Incoterms'],
    handling:       ['荷役条件', 'Handling Terms'],
    icd:            ['ICD（インランドデポ）', 'ICD (Inland Container Depot)'],
    route:          ['航路', 'Route'],
    pol:            ['積み地（POL）', 'Port of Loading (POL)'],
    pod:            ['揚げ地（POD）', 'Port of Discharge (POD)'],
    originPickup:   ['集荷地', 'Pickup Location'],
    origin:         ['発地', 'Origin'],
    dest:           ['仕向地', 'Destination'],
    container:      ['コンテナ', 'Container'],
    cargo:          ['貨物名', 'Cargo'],
    hsCode:         ['HSコード', 'HS Code'],
    hsPrefNote:     ['特恵備考', 'Preferential Tariff Note'],
    hazmat:         ['特殊貨物区分', 'Special Cargo Type'],
    cargoInfo:      ['物量情報', 'Cargo Details'],
    packing:        ['荷姿明細', 'Packing Details'],
    weight:         ['総重量', 'Total Weight'],
    volume:         ['総容積', 'Total Volume'],
    regno:          ['登録番号', 'Registration No.'],
    noRecipient:    ['（宛先未入力）', '(Recipient not entered)'],
    scopeTitle:     ['🛠️ 作業範囲', '🛠️ Scope of Work'],
    remarksTitle:   ['📝 条件・免責事項（全体リマーク）', '📝 Terms & Remarks'],
    revisionTitle:  ['🔄 前回提示分からの変更点', '🔄 Changes from Previous Version'],
    estimateTag:    ['約', 'Approx.'],
    unpriced:       ['実費', 'At Cost'],
    minApplied:     ['[MIN適用]', '[MIN applied]'],
    rateApplied:    ['[従量適用]', '[Rate applied]'],   // 最低料金がある行で、数量×単価（従量）のほうが最低料金を上回り、従量で請求している
    conditional:    ['（発生時/必要時のみ）', '(If applicable)'],
    reference:      ['（参考情報）', '(For reference)'],
    noPattern:      ['（パターン未設定）', '(No pattern)'],
    noSubcon:       ['（サブコン未設定）', '(No subcontractor)'],
    noCategory:     ['— カテゴリ —', '— Uncategorized —'],
    outbound:       ['往路', 'Outbound'],
    returnLeg:      ['復路', 'Return'],
    cmpTitle:       ['■ 御見積案の比較', '■ Quotation Options'],
    cmpPlan:        ['案', 'Option'],
    cmpContent:     ['内容', 'Description'],
    cmpAmt:         ['御見積額（税込）', 'Total (incl. tax)'],
    cmpNote:        ['※ 各案の明細・条件は次ページ以降をご覧ください。', 'Please refer to the following pages for the details and terms of each option.'],
  };
  // 方向（輸出/輸入）・輸送モード・特殊貨物区分は選択式の固定セットなので、
  // 値（cond.direction は内部コード、mode/hazmat は選択肢テキストそのもの）で引ける対訳表を別途用意する
  const DIRECTION_EN = { export: 'Export', import: 'Import', export_import: 'Export → Import', import_export: 'Import → Export' };
  // インコタームズ（選択肢は「CIF（運賃・保険料込み）」形式）。コード部分で引き、Incoterms 2020 の正式名称を併記する
  const INCOTERMS_EN = {
    EXW: 'Ex Works', FCA: 'Free Carrier', CPT: 'Carriage Paid To', CIP: 'Carriage and Insurance Paid To',
    DAP: 'Delivered at Place', DPU: 'Delivered at Place Unloaded', DDP: 'Delivered Duty Paid',
    FAS: 'Free Alongside Ship', FOB: 'Free On Board', CFR: 'Cost and Freight', CIF: 'Cost, Insurance and Freight',
  };
  function _incotermsDisp(v) {
    if (!_curLangEn || !v) return v;
    const code = String(v).split('（')[0].trim().toUpperCase();
    return INCOTERMS_EN[code] ? `${code} (${INCOTERMS_EN[code]})` : v;
  }
  const MODE_EN = {
    '海上（FCL）': 'Ocean (FCL)', '海上（LCL）': 'Ocean (LCL)', '海上（RORO）': 'Ocean (RORO)',
    '海上（在来船）': 'Ocean (Conventional)', '航空（AIR）': 'Air', '海上＋陸上': 'Ocean + Inland',
    '航空＋陸上': 'Air + Inland', '陸上のみ': 'Inland Only', '国内手配のみ': 'Domestic Arrangement Only',
  };
  const HAZMAT_EN = {
    'なし（一般貨物）': 'None (General Cargo)',
    '危険品あり（クラス要確認）': 'Hazardous (Class TBC)',
    '温度管理品（冷蔵）': 'Temperature-Controlled (Chilled)',
    '温度管理品（冷凍）': 'Temperature-Controlled (Frozen)',
    '重量物・大型貨物': 'Heavy / Oversized Cargo',
    'その他（特記事項参照）': 'Other (See Remarks)',
  };
  // カテゴリーは value コード（'ocean'/'air' 等）で引く（絵文字＋日本語の表示ラベルを直接は訳さない）
  const CAT_EN = {
    domestic: 'Domestic Handling', 'export-local': 'Export Local Charges', ocean: 'Ocean Freight',
    air: 'Air Freight', surcharge: 'Surcharge', 'import-local': 'Import Local Charges',
    overseas: 'Overseas Handling', 'customs-export': 'Customs Clearance (Export)',
    'customs-import': 'Customs Clearance (Import)', insurance: 'Insurance', 'domestic-transport': 'Domestic Transport',
    warehouse: 'Warehousing', 'packing-cost': 'Packing', other: 'Other',
  };
  let _curLangEn = false;   // buildQuoteDocHTML() 実行中だけ有効な出力言語フラグ
  function t(key) {
    const pair = LABELS[key];
    if (!pair) return key;
    return _curLangEn ? pair[1] : pair[0];
  }

  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const nl2br = s => esc(s).replace(/\n/g, '<br>');
  // 本文中の URL（http/https）をクリックできるリンクにする。入力は esc() 済みの文字列。
  // 印刷（PDFに保存）してもリンクとして残る。日本語の句読点・括弧など非ASCII文字で URL を打ち切り、
  // 末尾の . , ; : ) は URL に含めない
  function linkify(escaped) {
    return String(escaped).replace(/https?:\/\/[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+/g, m => {
      const tail = (m.match(/[.,;:)]+$/) || [''])[0];
      const url = tail ? m.slice(0, m.length - tail.length) : m;
      return `<a class="qd-link" href="${url}" target="_blank" rel="noopener">${url}</a>${tail}`;
    });
  }
  const nl2brLink = s => linkify(esc(s)).replace(/\n/g, '<br>');
  const fmtInt = n => Math.round(n).toLocaleString('ja-JP');
  const fmtNum = (n, d) => Number(n).toLocaleString('ja-JP', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });

  // 小計テキストに ¥ を付与（「≈ 1,234」→「≈ ¥1,234」、「1,234」→「¥1,234」）
  function _yenSub(txt) {
    const s = String(txt == null ? '' : txt).trim();
    if (!s) return '';
    if (!/\d/.test(s)) return esc(s);          // 数値を含まない場合はそのまま
    // 末尾に通貨コードが付く外貨建て小計（例 "1,234 USD"）は ¥ を付けない（通貨二重表記防止）
    if (/\s[A-Za-z]{2,4}$/.test(s)) return esc(s);
    const m = s.match(/^([^\d\-]*)(.*)$/);     // 先頭の記号（≈ 等）を分離
    const prefix = m ? m[1] : '';
    const rest   = m ? m[2] : s;
    // 幅（「下限〜上限」）は両端に ¥ を付ける
    return esc(prefix) + rest.split('〜').map(x => '¥' + esc(x)).join('〜');
  }

  // 課税行の品名から先頭の課税マーク * を1つ除去（表示直前）。
  // * は row.js が課税ON時に品名へ付与する内部マーカー。御見積書では別途
  // qd-tax スパンで * を描画するため、二重 * を避けてここで取り除く。
  // 英語出力時：マスター（お客様・サブコン・港）に登録した英語名称（details.enName）があれば置き換える。
  // 別名（統合表記）で入力されていても代表名に寄せてから引く。未登録・空欄は元の表記のまま
  function _masterEn(field, value) {
    const v = String(value == null ? '' : value).trim();
    if (!_curLangEn || !v || typeof window.mdGet !== 'function') return value;
    let canon = v;
    if (typeof window.synGetNormalizeMap === 'function') {
      const c = (window.synGetNormalizeMap(field) || {})[v];
      if (c) canon = c;
    }
    const rec = window.mdGet(field, canon) || window.mdGet(field, v) || (window.mdGetCanon ? window.mdGetCanon(field, v) : null);
    const en = rec && rec.details && String(rec.details.enName || '').trim();
    return en || value;
  }

  // 英語出力：単位（2026-12）。日本語の単位を英語に（表に無いものは英訳辞書 → そのまま）。英字の単位（B/L・CBM・40'GP など）は変えない
  const UNIT_EN = { '式': 'Lot', '一式': 'Lot', '件': 'Case', '台': 'Vehicle', '本': 'Unit', '個': 'Pc', '枚': 'Sheet', '箱': 'Box', '回': 'Time',
    '通': 'Copy', '日': 'Day', '時間': 'Hour', '人': 'Person', '名': 'Person', 'ケース': 'Case', 'カートン': 'CTN', 'パレット': 'PLT', '便': 'Shipment', '契約': 'Contract', '月': 'Month', 'ヶ月': 'Month', 'か月': 'Month' };
  function _unitEn(u) {
    const v = String(u == null ? '' : u).trim();
    if (!_curLangEn || !v || !/[^\x00-\x7F]/.test(v)) return u;
    if (UNIT_EN[v]) return UNIT_EN[v];
    const tr = _enText(v);
    return (tr && tr !== v) ? tr : u;
  }

  // 英語出力：リマーク（定型文は定型の英文に、そのほかは英訳辞書で）。辞書で訳せない文は日本語のまま残る（ja-en-dict.js）
  function _enText(text) {
    let s = String(text == null ? '' : text);
    if (!_curLangEn) return s;
    if (typeof window.translateRemarkToEn === 'function') s = window.translateRemarkToEn(s);
    if (typeof window.jeTranslate === 'function') s = window.jeTranslate(s);
    return s;
  }

  function _taxName(name, taxed) {
    const s = String(name == null ? '' : name);
    const jaName = taxed ? s.replace(/^\*\s?/, '') : s;
    // 英語出力時：品名マスター（MD_SCHEMA.nm の「英語品名」details.enName）に登録があれば
    // それを使う。未登録の品名はそのまま日本語品名を出力する（品名ごとに個別マスター
    // 登録した分だけ段階的に英語化が進む設計。備考等の他の自由記述は対象外）
    if (_curLangEn) {
      // 別名で入力された品名も、代表名に英語品名があれば使う（以前は完全一致のみで英語化されなかった）
      const rec = (typeof window.mdGet === 'function') ? (window.mdGetCanon || window.mdGet)('nm', jaName) : null;
      const en = rec && rec.details && rec.details.enName && String(rec.details.enName).trim();
      if (en) return en;
      if (typeof window.jeTranslate === 'function') return window.jeTranslate(jaName);   // 英語品名が未登録なら英訳辞書で
    }
    return jaName;
  }

  function _toJPY(amount, ccy) {
    if (typeof toJPY === 'function') return toJPY(amount, ccy);
    return (!ccy || ccy === 'JPY') ? amount : amount;
  }
  function _catLabel(v) {
    if (!v) return '';   // カテゴリ未設定のとき、空の見出し行（「— カテゴリ —」）をお客様向けの書類に出さない（Design 41-F）
    if (_curLangEn) return CAT_EN[v] || (typeof getCatLabel === 'function' ? (getCatLabel(v) || '') : (v || ''));
    return (typeof getCatLabel === 'function') ? (getCatLabel(v) || '') : (v || '');
  }
  // 国内表記の電話番号を国際表記へ（英語出力用）：03-5765-7668 → +81-3-5765-7668。
  // 先頭の 0（市外局番・携帯の 0）を取って +81- を付ける。既に + や国番号で始まる値はそのまま。
  function _intlTel(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s || /^\+/.test(s)) return s;
    if (/^0\d+$/.test(s)) return '+81-' + s.slice(1);                       // ハイフン無し：0357657668
    if (/^\(?0\d+\)?[\s-]*\d/.test(s)) return s.replace(/^\(?0(\d+)\)?[\s-]*/, '+81-$1-');   // 03-xxxx / (03)xxxx / 090-xxxx
    return s;
  }
  function _fmtJpDate(iso) {
    if (!iso) return '';
    const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[1]}/${m[2]}/${m[3]}` : iso;
  }
  function _todayIso() {
    return new Date().toLocaleDateString('sv', { timeZone: 'Asia/Tokyo' }); // "YYYY-MM-DD" JST
  }

  const _HONORIFIC_RE = /(様|さま|サマ|さん|御中|殿|先生|Mr\.|Ms\.|Mrs\.|Dear)\s*$/i;

  // 御見積書の画面で選んだ「出す航路」（未採用でも可・保存しない・2026-12）。空＝いま採用中の航路のまま
  let _qdRouteRid = '';
  function _viewRoute(rid, fn) {
    return (rid && typeof window.withRouteView === 'function') ? window.withRouteView(rid, fn) : fn();
  }
  function _titleNow() { return _viewRoute(_qdRouteRid, () => _defaultPdfTitle()); }
  function _defaultPdfTitle(single, opts) {
    const hdr = typeof getQuoteHeader === 'function' ? getQuoteHeader() : {};
    const safe = s => String(s || '').replace(/[\/\\:*?"<>|\t\n\r]/g, '_').replace(/_+/g, '_').trim().slice(0, 40);
    const personH = hdr.person && window.formatRecipientPerson
      ? window.formatRecipientPerson(hdr.customer, hdr.person) : (hdr.person || '');
    // 複数の物量パターンを使っている案件では、現在出力対象のパターン名もファイル名に
    // 反映する（パターンA/Bをそれぞれ出力したときに上書きし合わないように）
    const _multi = !single && (typeof window.getOutputPatternViews === 'function') && !!window.getOutputPatternViews();
    const patternName = (!_multi && typeof window.getActivePatternName === 'function') ? window.getActivePatternName() : null;   // 併記出力は全案を含むためパターン名は付けない
    // 採用中の航路の名前（案の名前）もファイル名に入れる（航路の案ごとに出したとき上書きし合わないように・物量パターン名と同じなら重ねない）
    const _routes = (!_multi && typeof getConditions === 'function') ? ((getConditions() || {}).routes || []) : [];
    const routePlans = [...new Set(_routes.map(r => String(r.plan || '').trim()).filter(Boolean))]
      .filter(n => n !== String(patternName || '').trim()).join('・');
    // opts.base：一括出力用に「番号_お客様_担当者」だけ（パターン名・航路名は呼ぶ側で先頭に付ける）
    const parts = (opts && opts.base ? [hdr.ref, hdr.customer, personH] : [hdr.ref, hdr.customer, personH, patternName, routePlans]).map(safe).filter(Boolean);
    if (parts.length) return parts.join('_');
    const today = new Date().toLocaleDateString('sv', { timeZone: 'Asia/Tokyo' }).replace(/-/g, '');
    return '御見積書_' + today;
  }
  // 宛先（2026-12）：敬称は window.getRecipientHonor（この案件の選択 ＞ マスターの担当者 ＞ 自動）。
  //  日本語：会社名（「御中」のときは会社名の後ろ）／所属部署・課／役職 氏名 様
  //  英語：会社名の英語名称（マスター）／英語の部署／Attn: Mr. 英語表記の氏名, 英語の役職（マスターの担当者に英語表記があれば）
  //  会社名だけのとき：日本語は「御中」（付けないを選べば付けない）、英語は会社名だけ
  function _formatRecipient(company, person) {
    const co = (company || '').trim();
    const pn = (person || '').trim();
    const h = typeof window.getRecipientHonor === 'function' ? window.getRecipientHonor(co, pn)
      : { ja: pn ? '様' : '御中', en: '', contact: null, pnHas: _HONORIFIC_RE.test(pn) };
    const c = h.contact || {};
    const tr = v => String(v || '').trim();
    if (_curLangEn) {
      const coEn = _masterEn('customer', co);
      if (!pn) return coEn || '';
      const nm = tr(c.nameEn) || pn;
      const who = (h.en && !h.pnHas && !/^(Mr|Ms|Mrs|Dr|Miss)\.?(\/(Mr|Ms|Mrs)\.?)?\s/i.test(nm) ? h.en + ' ' : '') + nm + (tr(c.titleEn) ? ', ' + tr(c.titleEn) : '');
      return [coEn, tr(c.deptEn), 'Attn: ' + who].filter(Boolean).join('\n');
    }
    if (pn) {
      const onCo = h.ja === '御中' && !h.pnHas;
      const honor = (h.pnHas || !h.ja || onCo) ? '' : ' ' + h.ja;
      const coLine = co && onCo && !_HONORIFIC_RE.test(co) ? co + ' 御中' : co;
      // 会社名と担当者名は改行して分ける（同じ行に詰めると幅次第で担当者名の途中で折り返されてしまうため）
      return [coLine, tr(c.dept), (tr(c.title) ? tr(c.title) + ' ' : '') + pn + honor].filter(Boolean).join('\n');
    }
    if (co) return (_HONORIFIC_RE.test(co) || !h.ja) ? co : co + ' ' + h.ja;
    return '';
  }

  // 危険品「危険品あり」区分の複数件対応：登録済みエントリ（複数可）を行ごとの文字列配列で返す。
  // 1件も「＋ 追加」せずフォームに直接入力しただけの場合（旧来の単一入力の使い方）は、
  // フォームの現在値を1件として返す（後方互換）。
  function _hazEntryLines() {
    const v = id => (document.getElementById(id)?.value || '').trim();
    const fmt = (typeof window.getHazEntryLabel === 'function') ? window.getHazEntryLabel : (() => '');
    const entries = (typeof window.getHazEntries === 'function') ? window.getHazEntries() : [];
    if (entries.length) return entries.map(fmt).filter(Boolean);
    const single = fmt({ name: v('hz-name'), un: v('hz-un'), cls: v('hz-class'), pg: v('hz-pg'), pi: v('hz-pi'),
                          fireLaw: v('hz-fire-law'), psn: v('hz-psn'), flash: v('hz-flash') });
    return single ? [single] : [];
  }

  // 危険品・特殊貨物の詳細を区分に応じて収集（「危険品あり」以外の区分用。
  // 「危険品あり」は複数件対応のため _hazEntryLines() を別途使う）
  function _hazmatDetail(hazmat) {
    const v = id => (document.getElementById(id)?.value || '').trim();
    const parts = [];
    if (hazmat === '温度管理品（冷蔵）') {
      if (v('hz-temp-chill'))   parts.push((_curLangEn ? 'Set temp. ' : '設定温度 ') + v('hz-temp-chill'));
      if (v('hz-reefer-chill')) parts.push(v('hz-reefer-chill'));
    } else if (hazmat === '温度管理品（冷凍）') {
      if (v('hz-temp-frozen'))   parts.push((_curLangEn ? 'Set temp. ' : '設定温度 ') + v('hz-temp-frozen'));
      if (v('hz-reefer-frozen')) parts.push(v('hz-reefer-frozen'));
    } else if (hazmat === '重量物・大型貨物') {
      if (v('hz-heavy-weight')) parts.push((_curLangEn ? 'Unit weight ' : '単体重量 ') + v('hz-heavy-weight'));
      if (v('hz-heavy-dim'))    parts.push((_curLangEn ? 'Dimensions ' : '寸法 ') + v('hz-heavy-dim'));
      if (v('hz-heavy-equip'))  parts.push((_curLangEn ? 'Equipment ' : '機材 ') + v('hz-heavy-equip'));
    } else if (hazmat === 'その他（特記事項参照）') {
      if (v('hz-other-note')) parts.push(v('hz-other-note'));
    }
    return parts.join(' / ');
  }

  // 荷姿明細を読みやすい文字列に（寸法・重量・段積みを含む。conditions.js の共通実装）
  function _packingDetail() {
    return (typeof window.getPackingDetailText === 'function') ? window.getPackingDetailText() : '';
  }

  // 件名ブロックを引き合い条件から組み立てる（貨物・物量情報をすべて反映）
  function buildSubject(cond) {
    if (!cond) return { title: '', meta: [] };
    const dir = _curLangEn
      ? (DIRECTION_EN[cond.direction] || '')
      : dirLabel(cond.direction);
    const modeDisp = _curLangEn ? (MODE_EN[cond.mode] || cond.mode || '') : (cond.mode || '');
    const titleParts = [dir + (modeDisp ? ' ' + modeDisp : '')].filter(Boolean);
    const _hasRoutes = cond.routes && cond.routes.length >= 1;
    const _multiRoute = cond.routes && cond.routes.length > 1;
    // 件名の航路：ルート情報から via を含めて組み立て
    let route = '';
    const _legItems = _hasRoutes ? routeLegItems(cond.direction, cond.routes, _curLangEn) : null;   // 往復案件：往路が先頭
    if (_hasRoutes) {
      const r0 = _legItems ? _legItems[0].r : cond.routes[0];
      const r0leg = [r0.pol, r0.via, r0.pod].filter(Boolean).map(x => _masterEn('port', x)).join(' → ');
      route = _multiRoute
        ? (r0leg + (_curLangEn ? ` +${cond.routes.length - 1} more` : ` 他${cond.routes.length - 1}航路`))
        : r0leg;
    } else {
      route = [cond.pol, cond.pod].filter(Boolean).map(x => _masterEn('port', x)).join(' → ');
    }
    if (route) titleParts.push(route);
    const title = titleParts.join('　');

    const meta = [];
    const push = (k, v) => { if (v) meta.push([k, v]); };

    // 往復案件で復路のインコタームズが往路と異なるときは、往路・復路を分けて出す
    if (dirIsRound(cond.direction) && cond.incotermsRet && cond.incotermsRet !== cond.incoterms) {
      const _lg = leg => (leg === 'out' ? t('outbound') : t('returnLeg')) + (_curLangEn ? ` (${dirLegName(cond.direction, leg, true)})` : `（${dirLegName(cond.direction, leg, false)}）`);
      if (cond.incoterms) push(`${t('incoterms')}　${_lg('out')}`, _incotermsDisp(cond.incoterms));
      push(`${t('incoterms')}　${_lg('ret')}`, _incotermsDisp(cond.incotermsRet));
    } else {
      push(t('incoterms'), _incotermsDisp(cond.incoterms));
    }
    // 貿易条件の図解（設定パネルで ON のときだけ）：貿易条件の行の直下に全幅で出す
    if (typeof window.incoDiagramEnabled === 'function' && window.incoDiagramEnabled() && typeof window.incoDiagramBlockHTML === 'function') {
      const _ro = dirIsRound(cond.direction);
      const _dg = window.incoDiagramBlockHTML(cond.incoterms, _ro ? cond.incotermsRet : '', {
        en: _curLangEn,
        legNames: _ro ? { out: `${t('outbound')}${_curLangEn ? ` (${dirLegName(cond.direction, 'out', true)})` : `（${dirLegName(cond.direction, 'out', false)}）`}`,
                          ret: `${t('returnLeg')}${_curLangEn ? ` (${dirLegName(cond.direction, 'ret', true)})` : `（${dirLegName(cond.direction, 'ret', false)}）`}` } : null,
      });
      if (_dg) meta.push(['', { html: _dg, full: true }]);
    }
    // 荷役条件（RO/RO・在来船の BTBT／FILO など）：建値（と図解）の下に別の行で出す
    push(t('handling'), _curLangEn && cond.handling ? cond.handling.replace('（', ' (').replace('）', ')') : cond.handling);
    // 航路：1件以上の登録があれば航路ごとに via・キャリア・サービス名を含めて全件併記
    if (_hasRoutes) {
      (_legItems || cond.routes.map((r, i) => ({ r, label: cond.routes.length === 1 ? t('route') : `${t('route')} ${i + 1}` }))).forEach(({ r, label }) => {
        const rt = [r.pol, r.via, r.pod].filter(Boolean).map(x => _masterEn('port', x)).join(' → ');
        const carrier = (typeof window.formatRouteCarrierLine === 'function')
          ? window.formatRouteCarrierLine(r)
          : [r.carrier, r.service ? `(${r.service})` : ''].filter(Boolean).join(' ');
        const tt = r.tt ? `T/T: ${r.tt}` : '';
        if (rt || carrier || tt) {
          // 船会社（実運送人）を目立たせる：代理店・NVOCC などが「as ○○」で立ち回る航路は、○○（実運送人）を太字・濃色に。
          // 船社直（または役割・実運送人の指定なし）の航路は、キャリア名そのものが船会社なので、そちらを太字に。
          // 契約先だけで船会社が分からない航路（代理店・NVOCC・コローダーで実運送人が未入力）は強調しない。
          const front = (typeof window.formatRouteCarrierLine === 'function') ? window.formatRouteCarrierLine({ ...r, actualCarrier: '' }) : carrier;
          const emphCarrier = r.actualCarrier ? '' : (!r.carrierRole || r.carrierRole === 'direct') ? (r.carrier || '') : '';
          let carrierHtml = esc(front);
          if (emphCarrier && carrierHtml.includes(esc(emphCarrier))) carrierHtml = carrierHtml.replace(esc(emphCarrier), `<span class="qd-carrier">${esc(emphCarrier)}</span>`);
          if (r.actualCarrier) carrierHtml += (carrierHtml ? ' ' : '') + `as <span class="qd-carrier">${esc(r.actualCarrier)}</span>`;
          // 採用中の航路の名前（案の名前・例「FCL直行案」）を先頭に。「案の名前」のスイッチ（#qf-pattern-names）が OFF なら出さない
          const plan = String(r.plan || '').trim();
          const planHtml = plan && loadPatternNames() ? `<span class="qd-route-plan">${esc(plan)}</span>` : '';
          const html = [planHtml, carrierHtml, esc(rt), esc(tt)].filter(Boolean).join('　');
          meta.push([label, { html }]);
        }
      });
    } else {
      push(t('pol'), _masterEn('port', cond.pol));
      push(t('pod'), _masterEn('port', cond.pod));
    }
    // ICD（インランドデポ）：POD の国がインドのとき入力する内陸の引き渡し・通関地（js/icd.js）。航路・POD の直後に出す
    push(t('icd'), cond.icd);
    // 出発地側ラベル：輸出は「集荷地」（原産地＝customs の原産地と混同しないため）。輸入・未設定は中立的に「発地」
    push(dirFirstLeg(cond.direction) === 'export' ? t('originPickup') : t('origin'), cond.origin);
    push(t('dest'), cond.dest);
    push(t('container'), cond.container);
    push(t('cargo'), cond.cargo);
    // HSコード（基本／特恵があれば併記）
    let hs = cond.hsCode || '';
    if (cond.hsBasic)  hs += (hs ? ' / ' : '') + (_curLangEn ? 'Standard ' : '基本') + cond.hsBasic;
    if (cond.hsPref)   hs += (hs ? ' / ' : '') + (_curLangEn ? 'Preferential ' : '特恵') + cond.hsPref;
    // AI で推測した HS コード（人がまだ確かめていない）には、その旨を番号の横に書く（hs-ai.js）
    if (hs && cond.hsAi) {
      const aiNote = _curLangEn ? '* Estimated by AI (final classification to be confirmed at customs clearance)' : '※AIによる推定（正式な分類は通関時に確定します）';
      meta.push([t('hsCode'), { html: esc(hs) + '<span class="qd-hs-ai">' + esc(aiNote) + '</span>' }]);
    } else push(t('hsCode'), hs);
    if (cond.hsPrefNote) push(t('hsPrefNote'), cond.hsPrefNote);
    // 危険品・特殊貨物：「危険品あり」は複数件登録できるため、航路と同様に1件ずつ行を分けて出力する
    if (cond.hazmat === '危険品あり（クラス要確認）') {
      const lines = _hazEntryLines();
      if (lines.length) {
        lines.forEach((line, i) => {
          const label = lines.length === 1 ? t('hazmat') : `${t('hazmat')} ${i + 1}`;
          push(label, line);
        });
      } else {
        push(t('hazmat'), _curLangEn ? (HAZMAT_EN[cond.hazmat] || cond.hazmat) : cond.hazmat);
      }
    } else if (cond.hazmat && cond.hazmat !== 'なし（一般貨物）') {
      const detail = _hazmatDetail(cond.hazmat);
      const hazDisp = _curLangEn ? (HAZMAT_EN[cond.hazmat] || cond.hazmat) : cond.hazmat;
      push(t('hazmat'), hazDisp + (detail ? `（${detail}）` : ''));
    }
    // 物量情報：複数パターン案件はパターンごとのツリー形式で1行にまとめ、
    // 【パターンA】が項目ごとに繰り返し表示されるのを避ける。単一パターンの
    // 案件では従来通り3項目に分けて表示する（見た目を変えない）。
    if (cond.cargoPatternTree) {
      push(t('cargoInfo'), cond.cargoPatternTree);
    } else {
      push(t('packing'), _packingDetail() || cond.packing);
      push(t('weight'), cond.weight);
      push(t('volume'), cond.volume);
    }
    // 課金基準の目安：LCL は R/T、AIR は CW（容積重量課金）を表示。
    // 貨物情報（サイズ・重量）が入力されている場合のみ。
    const _billing = (typeof window.getCargoBillingLine === 'function') ? window.getCargoBillingLine(cond.mode) : null;
    if (_billing) push(_billing.label, _billing.value);
    return { title, meta };
  }

  // 通貨別の適用レート一覧（行で使われている非JPY通貨）
  // レートは実際に JPY 換算で使われている値（_toJPY(1, ccy)）から取得する。
  // window._fxRates は未投入のことがあり「—」になってしまうため使わない。
  function collectRates(rows) {
    const out = {};
    rows.forEach(d => {
      if (d._type !== 'data') return;
      [d.pc, d.bc].forEach(c => {
        if (c && c !== 'JPY' && !(c in out)) {
          const rate = _toJPY(1, c);
          out[c] = (rate && rate !== 1) ? rate : null;
        }
      });
    });
    return out;
  }

  // ====== メイン：御見積書HTMLを生成 ======
  // conditions.js の荷姿明細・課金重量などの文言関数にも出力言語を伝える（window._outputLangEn）。
  // 同期処理の間だけ有効にし、終わったら必ず戻す（プレビュー・メール等の日本語出力に影響させない）
  function buildQuoteDocHTML() {
    _curLangEn = loadLangEn();
    window._outputLangEn = _curLangEn;
    if (typeof window.jeResetMissing === 'function') window.jeResetMissing();
    try {
      // 物量パターンの併記（FCL案／LCL案など）：比較表＋案ごとの明細を1つの文書にまとめる
      const views = (typeof window.getOutputPatternViews === 'function') ? window.getOutputPatternViews() : null;
      if (views && typeof window.withPatternView === 'function') return _addTextOutputs(_buildMultiPatternHTML(views), false, fn => _viewRoute(_qdRouteRid, fn));
      return _viewRoute(_qdRouteRid, () => _addTextOutputs(_buildQuoteDocHTMLInner(), true));
    }
    finally { window._outputLangEn = false; }
  }

  // 直近の _buildQuoteDocHTMLInner が算出した金額・件名（併記の比較表で使う）
  let _lastBuild = null;
  const _unwrapPage = html => String(html).replace(/^\s*<div class="qd-page">/, '').replace(/<\/div>\s*$/, '');

  function _buildMultiPatternHTML(views) {
    const infos = [];
    const sections = views.map(v => {
      const html = window.withPatternView(v.idx, () => _viewRoute(_qdRouteRid, () => _buildQuoteDocHTMLInner({ patternLabel: v.name, omitRemarks: true })));   // リマーク類は案ごとには出さない（最後に 1 回）
      infos.push(Object.assign({}, v, _lastBuild));
      return `<div class="qd-pat-section">${_unwrapPage(html)}</div>`;
    });
    const hideTotal = loadHideTotal();
    const head = _unwrapPage(_viewRoute(_qdRouteRid, () => _buildQuoteDocHTMLInner({ compare: true })));
    const cutAt = head.indexOf('<table class="qd-items">');
    const header = cutAt >= 0 ? head.slice(0, cutAt) : head;
    const rowsHtml = infos.map(f => {
      const mode = f.mode ? `<span class="qd-cmp-mode qd-cmp-mode-${esc(f.mode)}">${esc(f.mode.toUpperCase())}</span> ` : '';
      const content = [f.subjTitle, f.container ? `${t('container')}: ${f.container}` : ''].filter(Boolean).join('<br>');
      return `<tr><td class="qd-item"><b>${mode}${esc(f.name)}</b></td><td class="qd-cmp-content">${content ? content.split('<br>').map(esc).join('<br>') : '—'}</td>` +
        (hideTotal ? '' : `<td class="qd-num qd-cmp-amt">¥${fmtInt(f.total)}</td>`) + `</tr>`;
    }).join('');
    const compare = `<div class="qd-cmp"><div class="qd-cmp-ttl">${t('cmpTitle')}</div>` +
      `<table class="qd-items qd-cmp-table"><thead><tr><th class="qd-item">${t('cmpPlan')}</th><th>${t('cmpContent')}</th>${hideTotal ? '' : `<th>${t('cmpAmt')}</th>`}</tr></thead>` +
      `<tbody>${rowsHtml}</tbody></table><div class="qd-cmp-note">${t('cmpNote')}</div></div>`;
    // リマーク（業務範囲・全体リマーク・常時付記・改訂履歴）は全案で共通なので、最後の案の後ろに 1 回だけ出す
    const common = _commonBlocksHTML((typeof window.computeRevisionDiff === 'function') ? window.computeRevisionDiff() : null);
    return `<div class="qd-page">${header}${compare}${sections.join('')}${common ? `<div class="qd-common-remarks">${common}</div>` : ''}</div>`;
  }

  // 御見積書の末尾に出す、案件全体の共通ブロック：業務範囲・全体リマーク（＋画像）・常時付記・改訂履歴。
  // 物量パターンの併記（FCL案／LCL案など）では、案ごとには出さず、文書の最後に 1 回だけ出す（_buildMultiPatternHTML）
  function _commonBlocksHTML(_revDiff) {
    const cond = (typeof getConditions === 'function') ? getConditions() : null;
    const parts = [];
    parts.push((() => {
        const sc = (document.getElementById('qf-scope')?.value || '').trim();
        return sc ? `<div class="qd-remark-block qd-scope-block"><div class="qd-remark-ttl">${t('scopeTitle')}</div><div class="qd-remark-body">${nl2brLink(sc)}</div></div>` : '';
    })());
    parts.push((() => {
        let rt = (typeof getRemarkText === 'function') ? getRemarkText() : (cond && cond.free) || '';
        rt = _enText(rt);   // 定型文は定型の英文に・そのほかは英訳辞書で
        const imgHtml = (typeof remarkImagesOutputHTML === 'function') ? remarkImagesOutputHTML('qd-remark-images') : '';
        if (!rt && !imgHtml) return '';
        const bodyHtml = rt ? `<div class="qd-remark-body">${nl2brLink(rt)}</div>` : '';
        return `<div class="qd-remark-block"><div class="qd-remark-ttl">${t('remarksTitle')}</div>${bodyHtml}${imgHtml}</div>`;
    })());
    parts.push((() => {
        // 常時付記：全体リマークの下に固定で出す（設定は「全体リマーク」欄の📎常時付記）
        let fx = (typeof window.getFixedRemarkText === 'function') ? window.getFixedRemarkText() : '';
        if (!fx) return '';
        fx = _enText(fx);
        return `<div class="qd-remark-block qd-remark-fixed"><div class="qd-remark-body">${nl2brLink(fx)}</div></div>`;
    })());
    parts.push((() => {
        const diff = _revDiff;
        if (!diff) return '';
        const lines = [];
        diff.added.forEach(r => lines.push(`<li class="qd-rev-add">＋ 追加：${esc(r.nm || '（品名未設定）')}</li>`));
        diff.removed.forEach(r => lines.push(`<li class="qd-rev-del">－ 削除：${esc(r.nm || '（品名未設定）')}</li>`));
        diff.changed.forEach(c => {
          const parts = c.fields.map(f => `${esc(f.label)}：${esc(String(f.from || '—'))} → ${esc(String(f.to || '—'))}`).join('／');
          lines.push(`<li class="qd-rev-chg">✎ 変更：${esc(c.name || '（品名未設定）')}（${parts}）</li>`);
        });
        const totalLine = (diff.showTotal !== false && diff.totalFrom !== diff.totalTo)
          ? `<div class="qd-rev-total">合計金額：¥${esc(diff.totalFrom)} → ¥${esc(diff.totalTo)}</div>` : '';
        return `<div class="qd-remark-block qd-revision-block">
          <div class="qd-remark-ttl">${t('revisionTitle')}</div>
          <ul class="qd-rev-list">${lines.join('')}</ul>
          ${totalLine}
        </div>`;
    })());
    return parts.join('');
  }

  function _buildQuoteDocHTMLInner(opts) {
    opts = opts || {};
    _curLangEn = loadLangEn();   // この描画中だけ有効な出力言語（固定ラベルのみ英訳。品名等の自由記述は対象外）
    const hdr  = (typeof getQuoteHeader === 'function') ? getQuoteHeader() : {};
    const rows = (typeof collectAllRows === 'function') ? collectAllRows().filter(r => !r._hideQuote) : [];  // 見積書非表示の行は出力しない
    const cond = (typeof getConditions === 'function') ? getConditions() : null;
    const taxRate = (typeof getEffectiveTaxRate === 'function') ? getEffectiveTaxRate() : 0.10;
    const issuer0 = loadIssuer();
    const issuer = _curLangEn
      ? Object.assign({}, issuer0, {
          company:  (issuer0.companyEn  || '').trim() || issuer0.company,
          address1: (issuer0.address1En || '').trim() || issuer0.address1,
          address2: (issuer0.address2En || '').trim() || issuer0.address2,
          greeting: (issuer0.greetingEn || '').trim() || issuer0.greeting,
          tel: _intlTel(issuer0.tel),   // 英語版は国番号付き（+81-…）で出す
          fax: _intlTel(issuer0.fax),
        })
      : issuer0;
    const hideTotal = loadHideTotal() || !!opts.compare;   // 合計・税サマリを隠す（パターン比較用途）。併記の比較ページでも隠す
    // 前回提示分からの変更点（🔄 更新でスナップショットが取られている場合のみ）。
    // 明細テーブルの行ハイライトと末尾の変更点ブロックの両方でこの1回の計算結果を使う。
    const _revDiff  = (typeof window.computeRevisionDiff === 'function') ? window.computeRevisionDiff() : null;
    const _revMarks = _revDiff ? _revDiff.rowMarks : {};

    const data = rows.filter(r => r._type === 'data');

    // 集計
    let taxableSub = 0, exemptSub = 0, taxSum = 0;
    let taxableSubHi = 0, exemptSubHi = 0, taxSumHi = 0;   // 幅（〜）のある行を上限で数えた場合の合計（下限＝上記）
    const lineHTML = [];
    // サブコン別グループが有効（2+ サブコン）なら、グループ境界に売値小計を挿入（顧客向けのため金額のみ）
    // 揺らぎ吸収：境界判定・エイリアス参照は正規化キーで、表示は元の綴りで行う
    const _scNorm    = d => (subconNormKey(d.sv) || '（サブコン未設定）');
    const _scLabelOf = d => ((d.sv || '').trim() || t('noSubcon'));
    const _ptNorm    = d => (d.pt || '').trim();
    // サブコンごとのパターン種類数を事前集計（パターン別表示の有無を判定）
    const scPatternSets = {};
    data.forEach(d => {
      const sk = _scNorm(d);
      if (!scPatternSets[sk]) scPatternSets[sk] = new Set();
      scPatternSets[sk].add(_ptNorm(d));
    });
    const _scActive = (new Set(data.map(_scNorm)).size >= 2);
    let _scKey = null, _scLabel = null, _scHeadLabel = null, _scJpy = 0, _scJpyHi = 0, _scHas = false;   // …Hi＝幅（〜）のある行を上限で数えた小計
    let _catKey = null;   // サブコン内の現在カテゴリ（サブコンが変わると null にリセット）
    let _ptActive = false, _ptSubOn = false, _ptKey = null, _ptJpy = 0, _ptJpyHi = 0, _ptHas = false;
    // 小計の金額表示：上限が下限と違うときは「¥下限〜¥上限」（合計・手動の小計行と同じ書式）
    const _subYen = (lo, hi) => (hi !== lo) ? `¥${fmtInt(lo)}〜¥${fmtInt(hi)}` : `¥${fmtInt(lo)}`;
    // 小計の出し方（PDF 出力設定「小計の表示」・案件ごとに保存）：auto＝おまかせ（下記の既定の判断）／all＝両方／
    // subcon＝サブコン小計だけ／pattern＝パターン小計だけ／none＝出さない。手で入れた「小計」行（qd-sub）は対象外
    const _stMode = loadSubtotalMode();
    const _ptNames = loadPatternNames();   // OFF＝パターンの見出し行（📋 パターン名）を出さない（小計は「↳ 小計」のまま）
    const _ptPush = () => {
      // パターン小計はサブコン内に2パターン以上あるときだけ出す
      // （1パターンのみだと直後のサブコン小計と同額の小計行が2行並び冗長）
      // ただし、サブコン名を出していない枠ではサブコン小計を出さないので、パターンが 1 つだけでもパターンの小計を出す
      const _ptShow = _stMode === 'auto' ? (_ptSubOn || (_scActive && !_scHeadLabel))
                    : (_stMode === 'all' || _stMode === 'pattern');
      if (_ptActive && _ptHas && _ptShow) {
        // パターン名は見出し行に表示済みのため、小計行では繰り返さず「小計」のみ
        lineHTML.push(`<tr class="qd-pattern-sub"><td colspan="4">↳ ${t('subtotal')}</td><td class="qd-num">${_subYen(_ptJpy, _ptJpyHi)}</td></tr>`);
      }
      _ptJpy = 0; _ptJpyHi = 0; _ptHas = false;
    };
    const _scPush = () => {
      _ptPush(); // サブコン小計前にパターン小計をフラッシュ
      // 「合計・税サマリを非表示」（パターン比較用）のとき、サブコン内に複数パターンがあれば、サブコン小計は
      // 案どうしの合算（比較用の案を足した意味のない金額）になるので出さない。パターンごとの小計だけを残す。
      // この時点の _ptSubOn は、いま閉じようとしているサブコンのもの（次のサブコンの判定は境界の後）
      const _scSumMeaningless = hideTotal && _ptSubOn;
      // サブコン名を出していない枠（客先表示名が空）は、サブコン別の小計も出さない（お客様には区切りの意味が無いため）
      const _scShow = _stMode === 'auto' ? (!_scSumMeaningless && !!_scHeadLabel)
                    : (_stMode === 'all' || _stMode === 'subcon');   // 自分で選んだときは、その指定どおりに出す
      if (_scActive && _scHas && _scShow) {
        // サブコン小計はページが分かれると見出し行が前ページに残り会社名が分からなくなるため、
        // 「小計」だけでなくサブコン名も併記する（例：「SEABRIDGE 小計」）
        lineHTML.push(`<tr class="qd-subcon-sub"><td colspan="4">↳ ${_scHeadLabel ? esc(_scHeadLabel) + ' ' : ''}${t('subtotal')}</td><td class="qd-num">${_subYen(_scJpy, _scJpyHi)}</td></tr>`);
        return true;
      }
      return false;
    };
    let _hasRangeRow = false;   // 幅（〜）で示した行があるか（あれば合計の注記を出す）
    rows.forEach(r => {
      if (r._type === 'remark') {
        if (r.internal) return; // 社内メモは PDF に出力しない
        lineHTML.push(`<tr class="qd-remark"${r._rid ? ` data-qd-rid="${esc(r._rid)}"` : ''}><td colspan="5">※ ${linkify(esc(_enText(r.text)))}</td></tr>`);
        return;
      }
      if (r._type === 'subtotal') {
        lineHTML.push(`<tr class="qd-sub"><td colspan="4">${esc(r.label || t('subtotal'))}</td><td class="qd-num">${_yenSub(r.subtotalText)}</td></tr>`);
        return;
      }
      // data
      const sub = minAmt((r.bq || 0) * (r.bp || 0), r.bpmin);  // 請求通貨建ての金額（ミニマム＝最低料金があれば、それを下回らない）
      // 幅（売単価〜上限）：単価・金額を「1,000〜2,500」と示す。合計・小計は売単価（下限）で計算する
      const _rg    = r._actual ? null : rowRange(r.bp, r.bphi);
      const _rgAmt = _rg ? rowRangeAmt(r.bq, r.bp, r.bphi, r.bpmin) : null;
      if (_rg) _hasRangeRow = true;
      const jpy = Math.ceil(_toJPY(sub, r.bc || 'JPY'));      // JPY換算
      const _jpyHi = _rgAmt ? Math.ceil(_toJPY(_rgAmt.hi, r.bc || 'JPY')) : jpy;   // 幅のある行の上限（JPY）。サブコン・パターン小計の「下限〜上限」用
      // 外貨建ては輸出免税が原則（Excel/プレビューと同一ポリシー）。課税は JPY 建て行のみ。
      // 消費税は課税対象（円）の合計から 1 回だけ計算し 1 円未満は切り捨て（SharedCalc.taxAmount・全経路で同じ）。
      const isActual = r._actual;   // 実費（金額未確定・合計除外・単価/金額は「実費」表示）
      const isCond   = r._cond;     // 都度請求（発生時のみ・金額は表示・合計に加算しない）
      const isRef    = r._ref;      // 参考情報（金額は表示・合計に加算しない）
      if (!isActual && !isCond && !isRef) {
        const jpyHi = _rgAmt ? Math.ceil(_toJPY(_rgAmt.hi, r.bc || 'JPY')) : jpy;   // 幅のある行の上限（JPY）
        if (r.taxed && (r.bc || 'JPY') === 'JPY') {
          taxableSub += jpy;      // 消費税は最後に課税対象の合計から 1 回だけ計算する（SharedCalc.taxAmount）
          taxableSubHi += jpyHi;
        } else {
          exemptSub += jpy;
          exemptSubHi += jpyHi;
        }
      }
      const isNonJpy = r.bc && r.bc !== 'JPY';
      // 概算（金額は目安）：合計には通常どおり加算するが、単価・金額の前に「約」を付ける
      const isEstimate = r._estimate && !isActual;
      const estTag = isEstimate ? `<span class="qd-est-tag" title="概算（目安の金額）">${t('estimateTag')}</span> ` : '';
      // JPY 単価は端数があるときだけ小数表示（単価×数量＝金額の検算が崩れないように）
      const unitDisp = isActual
        ? t('unpriced')
        : estTag + (_rg ? (isNonJpy ? `${fmtNum(_rg.lo, 2)}〜${fmtNum(_rg.hi, 2)} ${esc(r.bc)}`
                                    : `${Number.isInteger(_rg.lo) && Number.isInteger(_rg.hi) ? fmtInt(_rg.lo) + '〜' + fmtInt(_rg.hi) : fmtNum(_rg.lo, 2) + '〜' + fmtNum(_rg.hi, 2)} JPY`)
          : minPriceText(r.bp, r.bpmin, r.bc || 'JPY', _unitEn(r.un || '')) ? esc(minPriceText(r.bp, r.bpmin, r.bc || 'JPY', _unitEn(r.un || '')))
          : isNonJpy
          ? `${fmtNum(r.bp, 2)} ${esc(r.bc)}`
          : `${Number.isInteger(r.bp) ? fmtInt(r.bp) : fmtNum(r.bp, 2)} JPY`)
        // 最低料金がある行は、どちらで請求しているか（最低料金／従量＝数量×単価）を明記する。幅（〜）の行は最低料金を適用したときだけ
        + (() => { const k = (typeof minAppliedKind === 'function') ? minAppliedKind(r.bq, r.bp, r.bpmin) : null; return (k === 'min' || (k === 'rate' && !_rg && !isActual)) ? ` <span class="qd-min-tag qd-min-${k}">${t(k === 'min' ? 'minApplied' : 'rateApplied')}</span>` : ''; })();
      // 御見積書は客先向け公式文書のため、社内メモ(r.note)は出力しない（E-1 備考漏洩対策）
      // 数量は金額の根拠（sub = bq×bp）と一致させる。未入力時に「1」を捏造しない（B/台帳 C）
      const qtyDisp = (r.bq && r.bq > 0) ? (Number.isInteger(r.bq) ? fmtInt(r.bq) : fmtNum(r.bq, 4).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')) : '—';   // 整数は「2」、小数は必要な桁だけ（Design 41-F）
      // サブコン境界：キーが変わったら直前グループの売値小計を挿入
      if (_scActive) {
        const k = _scNorm(r);
        if (_scHas && k !== _scKey) {
          const _scSubPushed = _scPush(); _scJpy = 0; _scJpyHi = 0; _scHas = false;
          // 名前を出さない枠どうしの境目では、カテゴリ見出しを出し直さない（同じ見出しが続けて並ばないように）。
          // ただし小計の行で区切ったときは、次の枠の見出しを出し直す
          const _alNext = ((typeof getSubconAliases === 'function' ? getSubconAliases()[k] : '') || '').trim();
          if (_scHeadLabel || _alNext || _scSubPushed) _catKey = null;
          _ptActive = false; _ptKey = null;
        }
        if (!_scHas) {
          _scKey = k; _scLabel = _scLabelOf(r);  // グループ先頭の綴りを表示名に採用
          // 各サブコンブロックの先頭に見出しを置き、どのサブコンの明細かを明示する
          const _alH = (typeof getSubconAliases === 'function' ? getSubconAliases()[_scKey] : '') || '';
          // サブコンの実名（下請け先）は既定で出さない。客先表示名を入れたときだけ見出しに出す（Design 41-F）
          _scHeadLabel = _alH.trim();
          if (_scHeadLabel) lineHTML.push(`<tr class="qd-subcon-head"><td colspan="5">${esc(_scHeadLabel)}</td></tr>`);
          // サブコン別リマーク（「見積書に表示」がONのときのみ御見積書PDFにも表示）
          const _rmH = (typeof getSubconRemarks === 'function' ? getSubconRemarks()[_scKey] : null);
          if (_rmH && _rmH.show && _rmH.text && _rmH.text.trim()) {
            lineHTML.push(`<tr class="qd-subcon-remark"><td colspan="5">📝 ${linkify(esc(_enText(_rmH.text)))}</td></tr>`);
          }
          if (_scHeadLabel) _catKey = null;   // 名前を出すサブコンに入ったのでカテゴリ見出しを再出させる
          const ps = scPatternSets[k] || new Set();
          _ptActive = ps.size >= 2 || (ps.size === 1 && !ps.has(''));
          _ptSubOn  = ps.size >= 2;
          _ptKey = null; _ptJpy = 0; _ptJpyHi = 0; _ptHas = false;
        }
        _scJpy += ((isActual || isCond || isRef) ? 0 : jpy); _scJpyHi += ((isActual || isCond || isRef) ? 0 : _jpyHi); _scHas = true;   // 実費・都度請求・参考情報は小計に含めない
      } else {
        // サブコンが1社のみの場合もパターン表示を判定（初回のみ）
        if (_ptKey === null) {
          const k = _scNorm(r);
          const ps = scPatternSets[k] || new Set();
          _ptActive = ps.size >= 2 || (ps.size === 1 && !ps.has(''));
          _ptSubOn  = ps.size >= 2;
        }
      }
      // パターン境界：キーが変わったら直前パターンの売値小計を挿入
      if (_ptActive) {
        const p = _ptNorm(r);
        if (_ptHas && p !== _ptKey) { _ptPush(); _catKey = null; }
        if (!_ptHas || p !== _ptKey) {
          _ptKey = p;
          if (_ptNames) lineHTML.push(`<tr class="qd-pattern-head"><td colspan="5">📋 ${esc(_ptKey || t('noPattern'))}</td></tr>`);
          // パターン別リマーク（「見積書に表示」がONのときのみ御見積書PDFにも表示）
          if (_ptKey) {
            const _rmP = (typeof getSubconRemarks === 'function' ? getSubconRemarks()[_scKey + '||' + _ptKey] : null);
            if (_rmP && _rmP.show && _rmP.text && _rmP.text.trim()) {
              lineHTML.push(`<tr class="qd-pattern-remark"><td colspan="5">📝 ${linkify(esc(_enText(_rmP.text)))}</td></tr>`);
            }
          }
          _catKey = null;
        }
        if (!isActual && !isCond && !isRef) { _ptJpy += jpy; _ptJpyHi += _jpyHi; }
        _ptHas = true;
      }
      // カテゴリー境界：サブコン配下でカテゴリが変わったら見出し行を挿入（ツリー第2階層）
      if (r.cat !== _catKey) {
        const _catTxt = _catLabel(r.cat)
          .replace(/^[\s\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}️]+/u, '').trim();
        if (_catTxt) lineHTML.push(`<tr class="qd-cat-head"><td colspan="5">${esc(_catTxt)}</td></tr>`);
        _catKey = r.cat;
      }
      const validBadge = (() => {
        if (!r.vf && !r.vt) return '';
        const fmt = d => d ? d.replace(/-/g, '/') : '';
        const range = (r.vf && r.vt) ? fmt(r.vf) + '〜' + fmt(r.vt)
                    : r.vf            ? fmt(r.vf)          // 開始日のみ：末尾「〜」なし
                    :                   '〜' + fmt(r.vt);
        return ` <span class="qd-validity">${esc(range)}</span>`;
      })();
      const condNote = isCond ? ` <span class="qd-cond-note" style="color:var(--doc-note-cond);font-size:var(--doc-fs-body);font-weight:600;">${t('conditional')}</span>` : '';
      const refNote  = isRef  ? ` <span class="qd-ref-note" style="color:var(--doc-note-ref);font-size:var(--doc-fs-body);font-weight:600;">${t('reference')}</span>` : '';
      // 前回提示分から追加／変更された行をハイライト（uid で突き合わせ）
      const revMark = r.uid ? _revMarks[r.uid] : null;
      const revCls  = revMark === 'added' ? ' qd-row-added' : revMark === 'changed' ? ' qd-row-changed' : '';
      const revIcon = revMark === 'added' ? `<span class="qd-rev-mark qd-rev-mark-add" title="前回提示分から追加">＋ ${_curLangEn ? 'New' : '追加'}</span> `
                    : revMark === 'changed' ? `<span class="qd-rev-mark qd-rev-mark-chg" title="前回提示分から変更">✎ ${_curLangEn ? 'Changed' : '変更'}</span> ` : '';
      const rowCls = (isCond || isRef || revCls) ? ` class="${[isCond ? 'qd-cond-row' : '', isRef ? 'qd-ref-row' : '', revCls.trim()].filter(Boolean).join(' ')}"` : '';
      lineHTML.push(
        `<tr${rowCls}${r._rid ? ` data-qd-rid="${esc(r._rid)}"` : ''}>
          <td class="qd-item qd-l3">${revIcon}${(r.taxed && (r.bc || 'JPY') === 'JPY') ? '<span class="qd-tax">*</span> ' : ''}${esc(_taxName(r.name, r.taxed))}${validBadge}${condNote}${refNote}${r.insInv ? `<div class="qd-ins-inv">${esc(window.insInvoiceText(r.insInv, _curLangEn))}</div>` : ''}</td>
          <td class="qd-num">${qtyDisp}</td>
          <td class="qd-ctr">${esc(_unitEn(r.un || ''))}</td>
          <td class="qd-num">${unitDisp}</td>
          <td class="qd-num">${isActual ? t('unpriced') : isCond ? '' : isRef ? '<span style="color:var(--doc-note-ref-amt);">(¥' + fmtInt(jpy) + ')</span>' : estTag + (_rgAmt ? '¥' + fmtInt(Math.ceil(_toJPY(_rgAmt.lo, r.bc || 'JPY'))) + '〜¥' + fmtInt(Math.ceil(_toJPY(_rgAmt.hi, r.bc || 'JPY'))) : '¥' + fmtInt(jpy))}</td>
        </tr>`
      );
    });
    _scPush();   // 末尾グループの売値小計
    if (_hasRangeRow) {   // 幅のある項目の合計の扱いを明記（誤解防止）
      lineHTML.push(`<tr class="qd-remark"><td colspan="5">※ ${_curLangEn ? 'Totals are shown as a range because some items are quoted as a range (lower to upper amount).' : '「〜」で幅を示した項目を含むため、合計も下限〜上限の幅で表示しています。'}</td></tr>`);
    }

    taxSum   = SharedCalc.taxAmount(taxableSub, taxRate);     // 課税対象の合計から 1 回だけ（1 円未満切り捨て）
    taxSumHi = SharedCalc.taxAmount(taxableSubHi, taxRate);
    const tax   = taxSum;
    const total = taxableSub + exemptSub + tax;
    const totalHi = taxableSubHi + exemptSubHi + taxSumHi;   // 幅（〜）のある行を上限で数えた合計
    // 幅のある行を含むときは、合計を「下限〜上限」で表示する
    const rgY = (lo, hi, sp) => (_hasRangeRow && hi !== lo) ? `¥${sp || ''}${fmtInt(lo)}〜¥${sp || ''}${fmtInt(hi)}` : `¥${sp || ''}${fmtInt(lo)}`;

    const subj = opts.compare ? { title: '', meta: [] } : buildSubject(cond);   // 比較ページは案ごとの内容を持たない
    _lastBuild = { total, tax, subjTitle: opts.compare ? '' : subj.title, container: opts.compare ? '' : (cond && cond.container) || '' };
    const rates = collectRates(rows);
    const rateRows = ['JPY', ...Object.keys(rates)]
      .map(c => `<tr><td class="qd-ctr">${esc(c)}</td><td class="qd-num">${c === 'JPY' ? '1.00' : (rates[c] != null ? fmtNum(rates[c], rates[c] < 0.1 ? 4 : 2) : '—')}</td></tr>`)
      .join('');
    const fxMeta = (typeof getFxAuditMeta === 'function') ? getFxAuditMeta() : null;
    // 為替の出典・取得日時・参考値の注記は、幅の狭いレート表の下ではなく、御見積書の下端に横幅いっぱいの 1 行で出す（折り返しで読みにくくならないように）
    const fxMetaNote = fxMeta
      ? `<div class="qd-fxnote">${esc(_curLangEn && fxMeta.fxLineEn ? fxMeta.fxLineEn : fxMeta.fxLine)}　${esc(_curLangEn && fxMeta.createdEn ? fxMeta.createdEn : fxMeta.created)}</div>`
      : '';

    const dateStr  = _fmtJpDate(hdr.date || _todayIso());
    const validStr = _fmtJpDate(hdr.validUntil);
    const custName = _formatRecipient(hdr.customer, hdr.person) || t('noRecipient');

    // 住所1/2、TEL/FAX はそれぞれ1行にまとめる（行数を詰めて発行元情報をコンパクトに）
    const issuerAddrLine = [esc(issuer.address1), esc(issuer.address2)].filter(Boolean).join('　');
    const issuerContactLine = [
      issuer.tel ? 'TEL: ' + esc(issuer.tel) : '',
      issuer.fax ? 'FAX: ' + esc(issuer.fax) : '',
    ].filter(Boolean).join('　');
    const issuerAddr = [
      issuer.zip ? (_curLangEn ? 'Zip ' : '〒') + esc(issuer.zip) : '',
      issuerAddrLine,
      issuerContactLine,
      issuer.regno ? t('regno') + ': ' + esc(issuer.regno) : '',
    ].filter(Boolean).join('<br>');

    const metaRows = subj.meta.map(([k, v]) =>
      (v && typeof v === 'object' && v.full)
        ? `<div class="qd-srow qd-srow-full"><span class="qd-sv">${v.html}</span></div>`
        : `<div class="qd-srow"><span class="qd-sk">${esc(k)}</span><span class="qd-sv">${(v && typeof v === 'object') ? v.html : nl2br(v)}</span></div>`
    ).join('');

    return `
    <div class="qd-page">
      <div class="qd-top"><span></span><span style="text-align:right;line-height:1.6;">${t('quoteNo')}：${esc(hdr.ref) || '—'}<br>${t('date')}：${esc(dateStr)}　　${t('page')}：1 / 1</span></div>
      <div class="qd-title">${t('docTitle')}</div>
      ${opts.patternLabel ? `<div class="qd-pat-label">【${esc(opts.patternLabel)}】</div>` : ''}

      <div class="qd-head">
        <div class="qd-to">
          <div class="qd-cust">${nl2br(custName)}</div>
          <div class="qd-greet">${nl2brLink(issuer.greeting)}</div>
        </div>
        <div class="qd-from">
          <div class="qd-co">${esc(issuer.company) || '<span class="qd-placeholder">（発行元会社名を設定してください）</span>'}</div>
          <div class="qd-addr">${issuerAddr || '<span class="qd-placeholder">（住所・連絡先を設定）</span>'}</div>
        </div>
      </div>

      <div class="qd-subj">
        ${subj.title ? `<div class="qd-subj-ttl">${esc(subj.title)}</div>` : ''}
        ${metaRows ? `<div class="qd-meta">${metaRows}</div>` : ''}
        ${(!hideTotal || validStr) ? `<div class="qd-amt-row">
          <span>${hideTotal ? '' : t('totalAmount')}${validStr ? `　<span class="qd-valid">${t('validUntil')}：${esc(validStr)}</span>` : ''}</span>
          ${hideTotal ? '' : `<span class="qd-amt">${rgY(total, totalHi, ' ')} <span class="qd-jpy">(JPY)</span></span>`}
        </div>` : ''}
      </div>

      <table class="qd-items">
        <thead><tr>
          <th class="qd-item">${t('itemCol')}</th><th>${t('qtyCol')}</th><th>${t('unitCol')}</th><th>${t('priceCol')}</th><th>${t('amountCol')}</th>
        </tr></thead>
        <tbody>${lineHTML.join('')}</tbody>
      </table>

      <div class="qd-foot">
        <div class="qd-notes">
          <b>${t('notesTitle')}</b>
        </div>
        <div class="qd-rate">
          <table>
            <tr><td class="qd-ctr qd-rh">${t('currency')}</td><td class="qd-ctr qd-rh">${t('rate')}</td></tr>
            ${rateRows}
          </table>
        </div>
        ${hideTotal ? '' : `<div class="qd-sum">
          <table>
            ${(exemptSub || exemptSubHi) ? `<tr><td class="qd-sk2">${t('exemptSub')}</td><td class="qd-num">${rgY(exemptSub, exemptSubHi)}</td></tr>` : ''}
            ${(taxableSub || taxableSubHi) ? `<tr><td class="qd-sk2">${t('taxableSub')}</td><td class="qd-num">${rgY(taxableSub, taxableSubHi)}</td></tr>
            <tr><td class="qd-sk2">${t('tax')}（${Math.round(taxRate * 100)}%）</td><td class="qd-num">${rgY(tax, taxSumHi)}</td></tr>` : ''}
            <tr class="qd-total"><td>${t('grandTotal')}</td><td class="qd-num">${rgY(total, totalHi)}</td></tr>
          </table>
        </div>`}
      </div>
      ${fxMetaNote}
      ${opts.omitRemarks ? '' : _commonBlocksHTML(_revDiff)}
    </div>`;
  }

  // ====== 発行元 設定フォーム ======
  function issuerFormHTML(issuer) {
    const f = (k, label, ph) =>
      `<label class="qd-fld"><span>${label}</span><input type="text" data-issuer="${k}" value="${esc(issuer[k])}" placeholder="${ph || ''}"></label>`;
    return `
      <div class="qd-issuer-form">
        <div class="qd-issuer-ttl">📇 発行元情報（この内容が御見積書の右上に表示されます）</div>
        <div class="qd-fld-grid">
          ${f('company', '会社名', '例）〇〇物流株式会社')}
          ${f('regno', 'インボイス登録番号', '例）T1234567890123')}
          ${f('zip', '郵便番号', '例）105-0023')}
          ${f('tel', 'TEL', '例）03-0000-0000')}
          ${f('address1', '住所1', '例）東京都港区芝浦2-11-5')}
          ${f('fax', 'FAX', '例）03-0000-0001')}
          ${f('address2', '住所2（building等）', '例）〇〇ビルディング 3階')}
        </div>
        <label class="qd-fld qd-fld-wide"><span>挨拶文</span><textarea data-issuer="greeting" rows="2">${esc(issuer.greeting)}</textarea></label>
        <div class="qd-issuer-ttl" style="margin-top:10px;">🌐 英語版（「英語で出力」ON時に使用。空欄は日本語の値を使います）</div>
        <div class="qd-fld-grid">
          ${f('companyEn', 'Company name', 'e.g. JCT Co., Ltd.')}
          ${f('address1En', 'Address 1', 'e.g. 2-11-5 Shibaura, Minato-ku, Tokyo')}
          ${f('address2En', 'Address 2 (building)', 'e.g. Igarashi Bldg. 3F')}
        </div>
        <label class="qd-fld qd-fld-wide"><span>Greeting</span><textarea data-issuer="greetingEn" rows="3">${esc(issuer.greetingEn)}</textarea></label>
      </div>`;
  }

  // ====== オーバーレイ表示 ======
  // opts.quickPrint: true なら、描画後にそのまま印刷ダイアログまで進む（1クリック出力）
  function openQuoteDoc(opts) {
    const quickPrint = !!(opts && opts.quickPrint === true);
    const data = (typeof collectAllRows === 'function') ? collectAllRows().filter(r => r._type === 'data' && !r._hideQuote) : [];
    if (!data.length) { alert('見積もり行がありません。'); return; }

    let overlay = document.getElementById('quoteDocOverlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'quoteDocOverlay';
      overlay.classList.add('qd58');
      overlay.innerHTML = `
        <div class="qd-top">
          <div class="qd-top-t"><b>📄 <span class="qd-top-name">御見積書<span class="qd-top-v">を出す</span></span></b><small id="qdTopSub"></small></div>
          <div class="qd-top-acts">
            <button type="button" class="qd-tb qd-tb-s qd-btn-sub" id="qdMail" title="明細付きのメール本文（文字だけ）をコピーします">✉️ メール本文</button>
            <button type="button" class="qd-tb qd-tb-s qd-btn-sub" id="qdExcel" title="明細を Excel（.xlsx）でダウンロードします">📊 Excel</button>
            <span class="qd-vsep" aria-hidden="true"></span>
            <button type="button" class="qd-tb qd-tb-g qd-btn-sub" id="qdCheck" title="原価・乗せ幅・利益まで入った社内用の表で確認します（お客様には出しません）">🧮 社内チェック表 <span class="qd-in-tag">社内用</span></button>
            <span class="qd-vsep" aria-hidden="true"></span>
            <button type="button" class="qd-tb qd-btn-ghost" id="qdClose" aria-label="閉じる">閉じる</button>
            <button type="button" class="qd-tb qd-tb-p qd-btn-print" id="qdPrint">🖨️ PDF 出力</button>
          </div>
        </div>
        <div class="qd-forms-ph" id="qdFormsPh"></div>
        <div class="qd-shell">
          <div class="qd-stage">
            <div class="qd-preview" id="qdPreview"></div>
          </div>
          <aside class="qd-panel">
            <div class="qd-panel-body">
              <div class="qd-fg qd-file-fg">
                <label for="qdPdfTitle">ファイル名<span class="qd-paper">用紙：A4 縦</span></label>
                <div class="qd-inp"><input type="text" id="qdPdfTitle" placeholder="ファイル名（拡張子不要）" title="PDF保存時のファイル名（ブラウザの印刷ダイアログに反映）"><span class="qd-ext">.pdf</span></div>
              </div>
              <section class="qd-forms-sec" id="qdFormsSec">
                <div class="qd-h2">形<small>押すと左にすぐ反映</small></div>
                <div class="qd-forms" id="qdForms" role="radiogroup" aria-label="見積書の形"></div>
                <label class="qd-fav" id="qdFavWrap">
                  <span class="qd-fav-t">⭐ このお客様は <b id="qdFavName">いつもの</b> で覚える</span>
                  <input type="checkbox" id="qdFavCust"><span class="qd-toggle-sw"></span>
                </label>
              </section>
              <section class="qd-route-sec" id="qdRouteSec" hidden>
                <div class="qd-h2">出す航路<small>この見積書だけ（保存しない）</small></div>
                <div class="qd-route-fg" id="qdRouteFg">
                  <select id="qdRouteSel" aria-label="御見積書に出す航路"></select>
                  <div class="qd-route-note" id="qdRouteNote" hidden></div>
                </div>
                <button type="button" class="qd-bulk-btn" id="qdBulkBtn" title="案（パターン）・航路ごとの見積書を、まとめて出します">📦 案・航路ごとに一括で出す…</button>
              </section>
              <section class="qd-grp qd-grp-show" data-qd-grp="show">
                <div class="qd-h2">見積書に出すもの<small>この案件に保存</small></div>
                <label class="qd-toggle" data-qd-k="total" title="OFFにすると上部の御見積額・下部の合計／税サマリを出しません。小計行で案（パターン）を比べる用途向け。">
                  <span class="qd-toggle-l">合計・税サマリ<small>上の御見積額・下の合計と消費税</small></span>
                  <input type="checkbox" id="qdShowTotal"><span class="qd-toggle-sw"></span>
                </label>
                <input type="checkbox" id="qdHideTotal" hidden>
                <div class="qd-fg qd-st-fg" data-qd-k="st">
                  <label>小計<small>サブコン・案（パターン）ごとの小計の行</small></label>
                  <div class="qd-seg" role="radiogroup" aria-label="小計">
                    <button type="button" data-st="pattern" role="radio">案ごと</button><button type="button" data-st="subcon" role="radio">サブコン</button><button type="button" data-st="all" role="radio">両方</button><button type="button" data-st="none" role="radio">なし</button>
                  </div>
                  <div class="qd-st-auto" id="qdStAuto" hidden>いまは「おまかせ」の出し方です（名前を出したサブコンはサブコン小計、それ以外は案ごと）。ボタンを押すと、その出し方に決まります。</div>
                  <select id="qdSubtotalMode" hidden tabindex="-1" aria-hidden="true">
                    <option value="auto">おまかせ</option>
                    <option value="all">両方</option>
                    <option value="subcon">サブコン</option>
                    <option value="pattern">案ごと</option>
                    <option value="none">なし</option>
                  </select>
                </div>
                <label class="qd-toggle" data-qd-k="pn" title="OFFにすると、案（パターン）の見出し行（📋 FCL案 など）を御見積書に出しません。案の小計は「↳ 小計」として残ります。">
                  <span class="qd-toggle-l">案の名前<small>📋 FCL案 などの見出しの行</small></span>
                  <input type="checkbox" id="qdPatternNames"><span class="qd-toggle-sw"></span>
                </label>
                <label class="qd-toggle" data-qd-k="inco" title="ONにすると、貿易条件（インコタームズ）の下に、費用とリスクを売主・買主のどちらが負うかを示す図を入れます。">
                  <span class="qd-toggle-l">貿易条件の図解<small>売主・買主の費用とリスクの分担</small></span>
                  <input type="checkbox" id="qdIncoDiagram"><span class="qd-toggle-sw"></span>
                </label>
                <label class="qd-toggle" id="qdMultiWrap" data-qd-k="multi" title="ONにすると、案（例：FCL案／LCL案）の比較表と、案ごとの明細・条件・合計を1つの御見積書にまとめて出力します。🔒（見積書に表示しない）を付けた案は含みません。">
                  <span class="qd-toggle-l">案を並べて比べる<small>案が 2 つ以上のとき</small></span>
                  <input type="checkbox" id="qdMultiOut"><span class="qd-toggle-sw"></span>
                </label>
                <div class="qd-why" id="qdMultiWhy" hidden>案（FCL案／LCL案など）が 2 つ以上あるときに使えます</div>
                <label class="qd-toggle" data-qd-k="en" title="ONにすると、見出し・項目名・合計欄等の固定ラベルを英語で出力します（海外のお客様向け）。品名・リマークは英訳辞書にある言葉だけ英語になります。">
                  <span class="qd-toggle-l">英語で出す<small><span id="qdJeCnt"></span><button type="button" class="qd-je-btn" id="qdJeBtn" title="英語で出力するとき、品名・リマークを英語にする辞書です。訳せていない文があれば、ここで英語を登録できます（AI・外部送信なし）">📖 英訳辞書</button></small></span>
                  <input type="checkbox" id="qdLangEn"><span class="qd-toggle-sw"></span>
                </label>
                <label class="qd-toggle" data-qd-k="qr"${_textOutputsEnabled() ? '' : ' style="display:none"'} title="ONにすると、明細の下に QR コードを入れます。スマホで読み取ると、見積番号・有効期限・御見積額・明細の要点を文字で受け取れます（入りきらない明細は「ほか N 項目」）。">
                  <span class="qd-toggle-l">QR コード<small>読み取ると見積の要点を文字で受け取れる</small></span>
                  <input type="checkbox" id="qdDocQr"><span class="qd-toggle-sw"></span>
                </label>
                <label class="qd-toggle" data-qd-k="text"${_textOutputsEnabled() ? '' : ' style="display:none"'} title="ONにすると、御見積書の最後に、メール本文と同じ形の文字だけのページを足します。受け取った人が文字を選んでコピーできます。">
                  <span class="qd-toggle-l">テキスト版のページ<small>最後のページに、コピーできる文字の見積</small></span>
                  <input type="checkbox" id="qdDocText"><span class="qd-toggle-sw"></span>
                </label>
              </section>
              <section class="qd-hid" id="qdHid">
                <div class="qd-hid-h">
                  <button type="button" class="qd-hid-tog" id="qdHidTog" aria-expanded="false"><span class="qd-hid-t">🙈 見積書に出ていないもの <b id="qdHidN">0</b></span><span class="qd-hid-open">開く ▾</span></button>
                </div>
                <div class="qd-hid-b" id="qdHidBody" hidden>
                  <button type="button" class="qd-ghost-btn" id="qdGhostBtn" aria-pressed="false" title="隠しているものを、左の用紙の元の場所に薄く出します（画面だけ。PDF には出ません）">用紙に薄く出す</button>
                  <div class="qd-hid-list" id="qdHidList"></div>
                </div>
              </section>
              <div class="qd-mine-h">自分の設定（この端末だけ）</div>
              <details class="qd-grp qd-grp-fold" data-qd-grp="issuer">
                <summary class="qd-sec-h">発行元<span class="qd-sum" data-qd-sum="issuer"></span></summary>
                <div class="qd-grp-b">
                  <div class="qd-issuer-card">
                    <div class="qd-ic-head"><span>📇 発行元</span><button type="button" class="qd-ic-edit" id="qdEditIssuer">編集</button></div>
                    <div class="qd-ic-body" id="qdIssuerSummary"></div>
                  </div>
                  <div class="qd-issuer-wrap" id="qdIssuerWrap" style="display:none;"></div>
                </div>
              </details>
              <details class="qd-grp qd-grp-fold" data-qd-grp="after">
                <summary class="qd-sec-h">出力したあと<span class="qd-sum" data-qd-sum="after"></span></summary>
                <div class="qd-grp-b">
                  <label class="qd-toggle" title="PDF を出力したあと、案件ステータスが「下書き中」なら自動で「提示済み」に進めます。受注・失注などのステータスは変更しません。">
                    <span class="qd-toggle-l">「提示済み」に進める<small>下書き中のときだけ</small></span>
                    <input type="checkbox" id="qdAutoStatus"><span class="qd-toggle-sw"></span>
                  </label>
                </div>
              </details>
            </div>
          </aside>
        </div>
        <div class="qd-phbar" id="qdPhBar">
          <button type="button" class="qd-phb qd-set-btn" id="qdSetBtn" title="見積書に出すもの・出ていないもの・自分の設定">⚙ 設定</button>
          <button type="button" class="qd-phb qd-phb-p" id="qdPrintPh">🖨️ PDF 出力</button>
          <button type="button" class="qd-phb" id="qdMoreBtn" aria-haspopup="menu" aria-expanded="false" title="メール本文・Excel・社内チェック表・閉じる">⋯</button>
          <div class="qd-more-menu" id="qdMoreMenu" role="menu" hidden>
            <button type="button" role="menuitem" data-qd-more="qdMail">✉️ メール本文</button>
            <button type="button" role="menuitem" data-qd-more="qdExcel">📊 Excel</button>
            <button type="button" role="menuitem" data-qd-more="qdCheck">🧮 社内チェック表 <span class="qd-in-tag">社内用</span></button>
            <button type="button" role="menuitem" data-qd-more="qdClose">閉じる</button>
          </div>
        </div>`;
      document.body.appendChild(overlay);
      overlay.addEventListener('click', e => { if (e.target === overlay) closeQuoteDoc(); });
      overlay.querySelector('#qdClose').addEventListener('click', closeQuoteDoc);
      overlay.querySelector('#qdPrint').addEventListener('click', printQuoteDoc);
      overlay.querySelector('#qdMail').addEventListener('click', () => { if (typeof window.copyQuoteEmail === 'function') window.copyQuoteEmail(); });
      overlay.querySelector('#qdExcel').addEventListener('click', () => { if (typeof window.exportExcel === 'function') window.exportExcel(); });
      overlay.querySelector('#qdCheck').addEventListener('click', () => { closeQuoteDoc(); if (typeof window.openPreviewDirect === 'function') window.openPreviewDirect(); });
      overlay.querySelector('#qdEditIssuer').addEventListener('click', toggleIssuerForm);
      const hideChk = overlay.querySelector('#qdHideTotal');
      if (hideChk) {
        hideChk.addEventListener('change', () => { saveHideTotal(hideChk.checked); const sw = overlay.querySelector('#qdShowTotal'); if (sw) sw.checked = !hideChk.checked; _chg('合計・税サマリを「' + (hideChk.checked ? '出さない' : '出す') + '」にしました'); });
      }
      // 「合計・税サマリ」は ON＝出す（保存は従来どおり「非表示」の値）
      const showChk = overlay.querySelector('#qdShowTotal');
      if (showChk && hideChk) showChk.addEventListener('change', () => { hideChk.checked = !showChk.checked; hideChk.dispatchEvent(new Event('change')); });
      // 畳んだ組の見出しに、いまの設定を短く出す
      overlay.addEventListener('change', () => _qdSyncSummaries(overlay));
      overlay.addEventListener('click', e => { if (e.target.closest('#qdIssuerWrap button')) setTimeout(() => _qdSyncSummaries(overlay), 0); });
      const stSel = overlay.querySelector('#qdSubtotalMode');
      if (stSel) stSel.addEventListener('change', () => { saveSubtotalMode(stSel.value); _chg('小計を「' + ({ pattern: '案ごと', subcon: 'サブコン', all: '両方', none: 'なし' }[stSel.value] || 'おまかせ') + '」にしました'); });
      const pnChk = overlay.querySelector('#qdPatternNames');
      if (pnChk) pnChk.addEventListener('change', () => { savePatternNames(pnChk.checked); _chg('案の名前を「' + (pnChk.checked ? '出す' : '出さない') + '」にしました'); });
      const incoChk = overlay.querySelector('#qdIncoDiagram');
      if (incoChk) incoChk.addEventListener('change', () => {
        if (typeof window.setIncoDiagramEnabled === 'function') window.setIncoDiagramEnabled(incoChk.checked);
        _chg('貿易条件の図解を「' + (incoChk.checked ? '出す' : '出さない') + '」にしました');
      });
      const autoChk = overlay.querySelector('#qdAutoStatus');
      if (autoChk) autoChk.addEventListener('change', () => saveAutoStatus(autoChk.checked));
      const langChk = overlay.querySelector('#qdLangEn');
      if (langChk) langChk.addEventListener('change', () => { saveLangEn(langChk.checked); _chg(langChk.checked ? '英語で出すようにしました' : '日本語で出すようにしました'); });
      const qrChk = overlay.querySelector('#qdDocQr');
      if (qrChk) qrChk.addEventListener('change', () => { _flagSave('qf-doc-qr', DOC_QR_KEY, qrChk.checked); _chg('QR コードを「' + (qrChk.checked ? '出す' : '出さない') + '」にしました'); });
      const txChk = overlay.querySelector('#qdDocText');
      if (txChk) txChk.addEventListener('change', () => { _flagSave('qf-doc-text', DOC_TEXT_KEY, txChk.checked); _chg('テキスト版のページを「' + (txChk.checked ? '出す' : '出さない') + '」にしました'); });
      const jeBtn = overlay.querySelector('#qdJeBtn');
      if (jeBtn) jeBtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (typeof window.jeOpenDialog === 'function') { window.jeOnChange = refreshQuoteDoc; window.jeOpenDialog(); } });
      const multiChk = overlay.querySelector('#qdMultiOut');
      if (multiChk) multiChk.addEventListener('change', () => {
        const f = document.getElementById('qf-multi-out');
        if (f) f.value = multiChk.checked ? '1' : '0';   // 案件に保存（'' は自動、'1' 併記、'0' 併記しない）
        if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
        const ti = document.getElementById('qdPdfTitle'); if (ti) ti.value = _titleNow();
        _chg('案を並べて比べるを「' + (multiChk.checked ? '出す' : '出さない') + '」にしました');
      });
      const routeSel = overlay.querySelector('#qdRouteSel');
      if (routeSel) routeSel.addEventListener('change', () => {
        _qdRouteRid = routeSel.value || '';
        _routeNote(overlay);
        const ti = document.getElementById('qdPdfTitle'); if (ti) ti.value = _titleNow();
        const o = routeSel.options[routeSel.selectedIndex];
        _chg('出す航路を「' + (o ? o.dataset.short || o.textContent : '') + '」にしました');
      });
      const bulkBtn = overlay.querySelector('#qdBulkBtn');
      if (bulkBtn) bulkBtn.addEventListener('click', () => { if (typeof window.qdBulkOpen === 'function') window.qdBulkOpen(); });
      if (typeof window.qd58Wire === 'function') window.qd58Wire(overlay);
    }
    if (typeof window.qd58BeforeOpen === 'function') window.qd58BeforeOpen(overlay);   // お客様の形・薄く出す表示の解除など
    _qdSyncControls(overlay);
    const titleIn = overlay.querySelector('#qdPdfTitle');
    _qdRouteRid = '';   // 出す航路は開くたびに「いま採用中」へ戻す（保存しない）
    _renderRouteSel(overlay);
    if (titleIn) titleIn.value = _titleNow();
    refreshQuoteDoc();
    _qdSyncSummaries(overlay);
    overlay.classList.add('open');
    // チームの英訳辞書（クラウド）は、以前は英訳辞書の画面を開いたときにしか読み込まなかった。
    // そのため英語の見積書を開いた直後は登録済みの英訳が使われず日本語が残り、辞書を開いて閉じると英語に直った（2026-12）。
    // 開くたびに読み込みを始め、届いて辞書が変わったら用紙を描き直す（読み込み済みならすぐ終わる）。
    const _jeV0 = typeof window.jeVersion === 'function' ? window.jeVersion() : 0;
    const _jeP = (typeof window.jeLoad === 'function') ? Promise.resolve(window.jeLoad()).catch(() => false) : Promise.resolve(false);
    if (!quickPrint) _jeP.then(() => {
      if (overlay.classList.contains('open') && typeof window.jeVersion === 'function' && window.jeVersion() !== _jeV0) refreshQuoteDoc();
    });
    document.body.classList.add('qd-printing-ready');
    if (typeof window.pvWarnGuidePlace === 'function') window.pvWarnGuidePlace();   // 確認ガイドは用紙の上の帯へ
    // 1クリック出力：レイアウト確定を 2 フレーム待ってから印刷ダイアログを開く。
    // （待たずに print すると、まだ描画中の内容が印刷対象になることがある）
    if (quickPrint) {
      // 英語で出すときは、英訳辞書が届くのを待ってから（長くても 4 秒）描き直して印刷する
      const _wait = loadLangEn() ? Promise.race([_jeP, new Promise(r => setTimeout(r, 4000))]) : Promise.resolve();
      _wait.then(() => { if (typeof window.jeVersion === 'function' && window.jeVersion() !== _jeV0) refreshQuoteDoc(); })
      .then(() => requestAnimationFrame(() => requestAnimationFrame(() => {
        printQuoteDoc();
        // 1クリック導線では、印刷ダイアログを閉じたらそのまま編集画面へ戻る
        //（「閉じる」を押させないため）。printQuoteDoc の後片付け（300ms）より後に閉じる。
        setTimeout(closeQuoteDoc, 400);
      })));
    }
  }

  // 編集画面から 1 クリックで御見積書 PDF を出力する。
  // プレビュー → 御見積書 → PDF出力（3クリック）を 1 クリックに縮める導線。
  // 設定（ファイル名・発行元・合計非表示）は前回値をそのまま使う。
  function quickQuotePdf() {
    // プレビュー経由と同じ出力前チェックを通す（要調査行・重要列の出し忘れ防止）
    if (typeof window.preOutputValidationGate === 'function') {
      if (!window.preOutputValidationGate('PDF 出力（印刷）', () => openQuoteDoc({ quickPrint: true }))) return;
    }
    if (typeof window.sensitiveColumnsGate === 'function') {
      if (!window.sensitiveColumnsGate('PDF 出力')) return;
    }
    openQuoteDoc({ quickPrint: true });
  }

  // 「📋 プレビュー」ボタン・Ctrl+P の入口：出力前の確認を通してから、見積書の画面（PDF 出力の設定つき）を開く。
  // 以前は先に社内用の表（表計算）を開いていたが、ほとんど使われないため、表は見積書の画面の［🧮 社内チェック表］から開く。
  function openQuotePreview() {
    if (typeof window.preOutputValidationGate === 'function') {
      if (!window.preOutputValidationGate('プレビュー表示', () => openQuoteDoc())) return;
    }
    openQuoteDoc();
  }

  function refreshQuoteDoc(html) {   // html：作り済みの用紙（quote-doc-58.js の比べる処理が作ったもの・2 回作らないため）
    const prev = document.getElementById('qdPreview');
    if (prev) prev.innerHTML = typeof html === 'string' ? html : buildQuoteDocHTML();
    _renderIssuerSummary();
    // 英語出力で訳せなかった文の件数を、英訳辞書のボタンに出す
    const jc = document.getElementById('qdJeCnt');
    if (jc) { const n = _curLangEn && typeof window.jeMissing === 'function' ? window.jeMissing().length : 0; jc.textContent = _curLangEn ? '未訳 ' + n + '件 ・ ' : ''; jc.classList.toggle('is-miss', !!n); jc.parentElement.classList.toggle('has-miss', !!n); }
    _qdSyncSummaries();
    if (typeof window.qd58AfterRender === 'function') window.qd58AfterRender();
  }

  // 右パネルのスイッチを保存値に合わせる（開いたとき・形を選んだとき）
  function _qdSyncControls(overlay) {
    overlay = overlay || document.getElementById('quoteDocOverlay');
    if (!overlay) return;
    const hideChk = overlay.querySelector('#qdHideTotal');
    if (hideChk) hideChk.checked = loadHideTotal();
    const showChk2 = overlay.querySelector('#qdShowTotal');
    if (showChk2) showChk2.checked = !loadHideTotal();
    const stSel2 = overlay.querySelector('#qdSubtotalMode');
    if (stSel2) stSel2.value = loadSubtotalMode();
    const pnChk2 = overlay.querySelector('#qdPatternNames');
    if (pnChk2) pnChk2.checked = loadPatternNames();
    const incoChk2 = overlay.querySelector('#qdIncoDiagram');
    if (incoChk2) incoChk2.checked = typeof window.incoDiagramEnabled === 'function' && window.incoDiagramEnabled();
    const autoChk2 = overlay.querySelector('#qdAutoStatus');
    if (autoChk2) autoChk2.checked = loadAutoStatus();
    const langChk2 = overlay.querySelector('#qdLangEn');
    if (langChk2) langChk2.checked = loadLangEn();
    const qrChk2 = overlay.querySelector('#qdDocQr');
    if (qrChk2) qrChk2.checked = loadDocQr();
    const txChk2 = overlay.querySelector('#qdDocText');
    if (txChk2) txChk2.checked = loadDocText();
    const multiChk2 = overlay.querySelector('#qdMultiOut');
    if (multiChk2) {
      const nPat = (typeof window.getPackingPatternCount === 'function') ? window.getPackingPatternCount() : 1;
      multiChk2.checked = !!(typeof window.getOutputPatternViews === 'function' && window.getOutputPatternViews());
      multiChk2.disabled = nPat < 2;
      const w = overlay.querySelector('#qdMultiWrap'); if (w) w.style.opacity = nPat < 2 ? '.45' : '';
      const why = overlay.querySelector('#qdMultiWhy'); if (why) why.hidden = nPat >= 2;   // 押せない理由を小さく出す（Design 41-G）
    }
    if (typeof window.qd58SyncSeg === 'function') window.qd58SyncSeg(overlay);
  }
  // 設定を変えたあとの描き直し（変わった所を光らせる＝quote-doc-58.js）
  function _chg(tag) {
    if (typeof window.qd58Changed === 'function') window.qd58Changed(tag);
    else refreshQuoteDoc();
  }

  // 畳んだ組（言語・発行元・出力したあと）の見出しの右に、いまの設定を短く出す。
  // 英語出力が ON・発行元が未設定のときは、見落とさないよう最初から開いておく（自分で閉じたら閉じたまま）
  function _qdSyncSummaries(ov) {
    ov = ov || document.getElementById('quoteDocOverlay');
    if (!ov) return;
    const set = (k, t, warn) => { const e = ov.querySelector('[data-qd-sum="' + k + '"]'); if (e) { e.textContent = t; e.classList.toggle('is-warn', !!warn); } };
    const en = !!(ov.querySelector('#qdLangEn') || {}).checked;
    const jc = ((ov.querySelector('#qdJeCnt') || {}).textContent || '').trim();
    set('lang', (en ? '英語' : '日本語') + (en && jc ? '・' + jc : ''), en && jc);
    const co = (loadIssuer().company || '').trim();
    set('issuer', co || '未設定', !co);
    set('after', (ov.querySelector('#qdAutoStatus') || {}).checked ? '提示済みに進める' : '何もしない');
    ov.querySelectorAll('details.qd-grp-fold').forEach(d => {
      if (d.dataset.qdTouched) return;
      const want = (d.dataset.qdGrp === 'lang' && en) || (d.dataset.qdGrp === 'issuer' && !co);
      if (want && !d.open) d.open = true;
    });
    if (!ov.__qdFoldWired) {
      ov.__qdFoldWired = true;
      ov.querySelectorAll('details.qd-grp-fold > summary').forEach(sm => sm.addEventListener('click', () => { sm.parentElement.dataset.qdTouched = '1'; }));
    }
  }

  // 右パネルの発行元サマリ（会社名＋住所など）を描画
  function _renderIssuerSummary() {
    const el = document.getElementById('qdIssuerSummary');
    if (!el) return;
    const i = loadIssuer();
    const co = (i.company || '').trim();
    const lines = [
      i.zip ? '〒' + esc(i.zip) : '',
      esc(i.address1), esc(i.address2),
      i.tel ? 'TEL ' + esc(i.tel) : '',
      i.regno ? '登録番号 ' + esc(i.regno) : '',
    ].filter(Boolean).join('<br>');
    el.innerHTML = co
      ? `<div class="qd-ic-co">${esc(co)}</div>${lines ? `<div class="qd-ic-ad">${lines}</div>` : ''}`
      : `<div class="qd-ic-empty">未設定（「編集」から会社名・住所を入力）</div>`;
  }

  function toggleIssuerForm() {
    const wrap = document.getElementById('qdIssuerWrap');
    if (!wrap) return;
    if (wrap.style.display === 'none') {
      wrap.innerHTML = issuerFormHTML(loadIssuer());
      wrap.style.display = 'block';
      wrap.querySelectorAll('[data-issuer]').forEach(inp => {
        inp.addEventListener('input', () => {
          // インボイス登録番号は T + 13桁の形式チェック（空は許容）
          if (inp.dataset.issuer === 'regno' && inp.value) {
            const valid = /^T\d{13}$/.test(inp.value);
            inp.style.borderColor = valid ? '' : '#c0392b';
            inp.title = valid ? '' : '形式が正しくありません（例：T1234567890123）';
          } else if (inp.dataset.issuer === 'regno') {
            inp.style.borderColor = '';
            inp.title = '';
          }
          const cur = loadIssuer();
          cur[inp.dataset.issuer] = inp.value;
          saveIssuer(cur);
          refreshQuoteDoc();
        });
      });
    } else {
      wrap.style.display = 'none';
    }
  }

  // 「出す航路」の選択欄：使用不可の航路は選べない。航路が 1 本以下で案も 1 つなら欄ごと出さない
  function _routeShort(r) {
    const name = r.plan || [r.carrier, r.label].filter(Boolean).join(' · ') || '航路';
    return name;
  }
  function _renderRouteSel(ov) {
    ov = ov || document.getElementById('quoteDocOverlay');
    if (!ov) return;
    const sec = ov.querySelector('#qdRouteSec'), sel = ov.querySelector('#qdRouteSel'), fg = ov.querySelector('#qdRouteFg');
    if (!sec || !sel) return;
    const list = typeof window.routeChoicesForDoc === 'function' ? window.routeChoicesForDoc() : [];
    const live = list.filter(r => !r.ng);
    const nPat = (typeof window.getPackingPatternCount === 'function') ? window.getPackingPatternCount() : 1;
    sec.hidden = live.length < 2 && nPat < 2;
    if (fg) fg.hidden = live.length < 2;
    if (_qdRouteRid && !live.some(r => r.rid === _qdRouteRid)) _qdRouteRid = '';
    const MODE = { fcl: 'FCL', lcl: 'LCL', roro: 'RO/RO', conv: '在来船', air: 'AIR' };
    const LEG = { out: '往路', ret: '復路' };
    const curNames = list.filter(r => r.adopted).map(_routeShort).join('・') || 'なし';
    let h = '<option value="" data-short="いま採用中の航路">いま採用中の航路（' + esc(curNames) + '）</option>';
    list.forEach(r => {
      const bits = [LEG[r.group] ? '【' + LEG[r.group] + '】' : '', r.mode ? '[' + MODE[r.mode] + ']' : '', _routeShort(r),
        r.plan && r.label ? '（' + r.label + '）' : '', r.adopted ? '・採用中' : (r.ng ? '・🚫 使用不可' : '・未採用')].join(' ').replace(/\s+/g, ' ').trim();
      h += '<option value="' + esc(r.rid) + '" data-short="' + esc(_routeShort(r)) + '"' + (r.ng ? ' disabled' : '') + (r.rid === _qdRouteRid ? ' selected' : '') + '>' + esc(bits) + '</option>';
    });
    sel.innerHTML = h;
    sel.value = _qdRouteRid;
    _routeNote(ov);
  }
  function _routeNote(ov) {
    const note = ov.querySelector('#qdRouteNote');
    if (!note) return;
    const r = _qdRouteRid && typeof window.routeChoicesForDoc === 'function' ? window.routeChoicesForDoc().find(x => x.rid === _qdRouteRid) : null;
    note.hidden = !r;
    if (r) note.textContent = r.adopted ? 'この航路はいま採用中です。' : '採用していない航路で出します。案件の「採用」は変わりません（閉じると元に戻ります）。メール本文・Excel は、いま採用中の航路のままです。';
    ov.querySelector('#qdRouteSec')?.classList.toggle('is-override', !!(r && !r.adopted));
  }
  // 1 つの見積書（案 caseIdx・航路 rid・どちらも空なら今のまま）を作る（一括で出す＝quote-bulk.js から使う）
  function _buildOneDoc(caseIdx, rid, label) {
    _curLangEn = loadLangEn();
    window._outputLangEn = _curLangEn;
    try {
      const run = () => _viewRoute(rid, () => ({ html: _addTextOutputs(_buildQuoteDocHTMLInner(label ? { patternLabel: label } : {}), true), title: _defaultPdfTitle(true), base: _defaultPdfTitle(true, { base: true }) }));
      return (caseIdx != null && typeof window.withPatternView === 'function') ? window.withPatternView(caseIdx, run) : run();
    } finally { window._outputLangEn = false; }
  }
  // 指定の用紙で印刷する（一括で出す用）。終わったら用紙をいまの設定で描き直す
  function _printHtml(html, title, opts) {
    const prev = document.getElementById('qdPreview');
    if (prev) prev.innerHTML = html;
    const ti = document.getElementById('qdPdfTitle');
    const keep = ti ? ti.value : '';
    if (ti && title) ti.value = title;
    printQuoteDoc({ noAdvance: !(opts && opts.advance) });
    if (ti) ti.value = keep;
    setTimeout(() => refreshQuoteDoc(), 320);
  }

  function closeQuoteDoc() {
    const o = document.getElementById('quoteDocOverlay');
    if (o) o.classList.remove('open');
    document.body.classList.remove('qd-printing-ready');
    if (typeof window.pvWarnGuidePlace === 'function') window.pvWarnGuidePlace();
  }

  function printQuoteDoc(opts) {
    // 御見積書はプレビュー(#previewOverlay)上から開かれるため、印刷時に
    // quote.css の `body:has(#previewOverlay.open) > *:not(.app){display:none!important}`
    // が body 直下の #quoteDocOverlay まで隠してしまい、何も印字されない競合が起きる。
    // 印刷中だけプレビューの .open を外してこの印刷ルールを無効化し、後で復元する。
    const pv = document.getElementById('previewOverlay');
    const wasPreviewOpen = !!(pv && pv.classList.contains('open'));
    if (wasPreviewOpen) pv.classList.remove('open');

    // ファイル名入力値を document.title に一時設定（ブラウザの PDF 保存名に使われる）
    const titleIn = document.getElementById('qdPdfTitle');
    const customTitle = titleIn ? titleIn.value.trim() : '';
    const prevTitle = document.title;
    if (customTitle) document.title = customTitle;

    if (typeof window.qd58BeforePrint === 'function') window.qd58BeforePrint();   // 「用紙に薄く出す」は PDF に出さない
    document.body.classList.add('qd-print-mode');
    window.print(); // 同期的：ダイアログを閉じるまでここでブロック
    document.title = prevTitle;
    setTimeout(() => {
      document.body.classList.remove('qd-print-mode');
      if (wasPreviewOpen) pv.classList.add('open');
      if (!(opts && opts.noAdvance)) _maybeAdvanceStatusAfterPdf();
    }, 300);
  }

  // PDF 出力後のステータス進行。
  // ・「下書き中」のときだけ「提示済み」へ進める（受注・失注・保留などは触らない）
  // ・印刷ダイアログでキャンセルしたかは Web からは判別できないため、
  //   変更したことをトーストで必ず知らせ、その場で元に戻せるようにする
  function _maybeAdvanceStatusAfterPdf() {
    if (!loadAutoStatus()) return;
    const el = document.getElementById('qf-status');
    if (!el) return;
    const prev = (el.value || '下書き中').trim();
    if (prev !== '下書き中') return;
    if (typeof window.setQuoteStatus !== 'function') return;
    window.setQuoteStatus('提示済み');
    if (typeof window.quoteShowToast === 'function') {
      window.quoteShowToast('📄 PDF を出力し、ステータスを「提示済み」にしました', 'success', 7000, {
        label: '元に戻す',
        fn: () => {
          window.setQuoteStatus(prev);
          window.quoteShowToast('↩️ ステータスを「' + prev + '」に戻しました', 'info', 2600);
        },
      });
    }
  }

  // export
  window.openQuoteDoc = openQuoteDoc;
  window.quickQuotePdf = quickQuotePdf;
  window.openQuotePreview = openQuotePreview;
  window.closeQuoteDoc = closeQuoteDoc;
  window.printQuoteDoc = () => printQuoteDoc();
  window.qdBuildOneDoc = _buildOneDoc;
  window.qdPrintHtml = _printHtml;
  window.qdAdvanceAfterPdf = _maybeAdvanceStatusAfterPdf;
  window.qdRouteState = () => ({ rid: _qdRouteRid });
  window.qdSetRoute = rid => { const s = document.getElementById('qdRouteSel'); if (s) { s.value = rid || ''; s.dispatchEvent(new Event('change')); } };
  window.buildQuoteDocHTML = buildQuoteDocHTML;
  window.quoteDocLangEnOn = loadLangEn;
  window.qdTextOutputs = () => ({ qr: loadDocQr(), text: loadDocText() });
  // メール本文（quote-email.js）の英語出力が、御見積書と同じ訳し方を使うための窓口（この呼び出しの間だけ英語にする）
  function _withEn(fn) { const prev = _curLangEn; _curLangEn = true; try { return fn(); } finally { _curLangEn = prev; } }
  window.qdEn = {
    label: k => _withEn(() => t(k)),
    name:  n => _withEn(() => _taxName(n, false)),          // 品名：英語品名（マスター）→ 英訳辞書
    text:  s => _withEn(() => _enText(s)),                 // リマーク：定型の英文 → 英訳辞書
    cat:   v => _withEn(() => _catLabel(v)),
    dir:   d => DIRECTION_EN[d] || '',
    mode:  m => MODE_EN[m] || m,
    inco:  v => _withEn(() => _incotermsDisp(v)),
    master: (f, v) => _withEn(() => _masterEn(f, v)),
    unit: u => _withEn(() => _unitEn(u)),
    recipient: (co, pn) => _withEn(() => _formatRecipient(co, pn)),
    issuer: () => { const i0 = loadIssuer(); return Object.assign({}, i0, {
      company:  (i0.companyEn  || '').trim() || i0.company,
      address1: (i0.address1En || '').trim() || i0.address1,
      address2: (i0.address2En || '').trim() || i0.address2,
      greeting: (i0.greetingEn || '').trim() || i0.greeting,
      tel: _intlTel(i0.tel), fax: _intlTel(i0.fax) }); },
  };
  // Design 58（quote-doc-58.js）から使う
  window.__qd = { loadHideTotal, saveHideTotal, loadSubtotalMode, saveSubtotalMode, loadPatternNames, savePatternNames,
    loadLangEn, saveLangEn, loadIssuer, refreshQuoteDoc, syncControls: _qdSyncControls, syncSummaries: _qdSyncSummaries, defaultTitle: _defaultPdfTitle };   // 英語出力が ON か（出力前の確認ガイドが使う）
})();
