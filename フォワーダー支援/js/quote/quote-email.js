// ================================================================
//  見積をメール本文（プレーンテキスト・明細付き）で返す
//  ・明細：カテゴリ／小計区間ごと、パターン別の小見出し付き
//         「項目名 | 通貨 | 単価 | 単位」のパイプ区切り
//  ・サマリー：区間別小計＋小計/課税/消費税＋御見積額＋有効期限
//  依存（window 経由）：collectAllRows, getQuoteHeader, getConditions,
//                       getEffectiveTaxRate, toJPY, quoteShowToast
// ================================================================
(function () {
  'use strict';

  const ISSUER_KEY = 'quoteIssuer_v1';
  const ISSUER_DEFAULT = {
    company: 'JCT株式会社',
    address1: '東京都港区芝浦2-11-5',
    address2: '五十嵐ビルディング 3階',
    tel: '03-5765-7668',
    fax: '03-5765-7667',
    greeting: '毎度格別のお引き立てを賜り、厚く御礼申し上げます。\n下記の通り、御見積り申し上げます。\n何卒ご用命の程、宜しくお願い申し上げます。',
  };
  function loadIssuer() {
    try { return Object.assign({}, ISSUER_DEFAULT, JSON.parse(localStorage.getItem(ISSUER_KEY) || '{}')); }
    catch (e) { return Object.assign({}, ISSUER_DEFAULT); }
  }

  // 英語で出すか（御見積書の「英語で出す」と同じ設定）。出すときは quote-pdf.js の訳し方（window.qdEn）を使う。
  //   品名＝マスターの英語品名 → 英訳辞書、リマーク＝定型の英文 → 英訳辞書（辞書に無い文は日本語のまま）
  let _en = null;
  const L = (ja, en) => (_en ? en : ja);
  function _enMode() { return (typeof window.quoteDocLangEnOn === 'function' && window.quoteDocLangEnOn() && window.qdEn) ? window.qdEn : null; }
  const _tx = t => (_en ? _en.text(t) : t);

  const yen   = n => '¥' + Math.round(n).toLocaleString('ja-JP');
  const toJPYx = (a, c) => (typeof toJPY === 'function' ? toJPY(a, c || 'JPY') : a);
  // 金額の数値部分のみ（通貨は別列に出すため付けない）。JPY は整数、外貨は小数2桁
  const fmtNum = (v, ccy) => (!ccy || ccy === 'JPY')
    ? Math.round(v).toLocaleString('ja-JP')
    : Number(v).toLocaleString('ja-JP', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // 表示幅（全角=2, 半角=1）。半角スペース桁揃え用。
  function dw(str) {
    let w = 0;
    for (const ch of String(str)) {
      const c = ch.codePointAt(0);
      // ASCII・半角記号・¥（\xA5）等は 1、それ以外（CJK/全角記号/全角数字）は 2
      w += (c <= 0xFF || (c >= 0xFF61 && c <= 0xFF9F)) ? 1 : 2;
    }
    return w;
  }
  // 敬称付与：宛先の敬称（この案件の選択 ＞ マスターの担当者 ＞ 自動＝担当者は「様」・会社だけは「御中」）は preview.js getRecipientHonor
  function honorific(customer, person) {
    const c = (customer || '').trim();
    const p = (person || '').trim();
    if (!c && !p) return '';
    if (typeof window.getRecipientHonor === 'function') {
      const h = window.getRecipientHonor(c, p);
      if (!p) return (!h.ja || /(様|さま|御中|殿)\s*$/.test(c)) ? c : c + ' ' + h.ja;
      if (h.pnHas || !h.ja) return [c, p].filter(Boolean).join('　');
      if (h.ja === '御中') return [c ? (/(様|さま|御中|殿)\s*$/.test(c) ? c : c + ' 御中') : '', p].filter(Boolean).join('　');   // 会社名に御中が付いていれば重ねない（御見積書と同じ）
      return [c, p].filter(Boolean).join('　') + ' ' + h.ja;
    }
    const base = [c, p].filter(Boolean).join('　');
    if (/(様|さま|御中|殿|Mr\.|Ms\.|Mrs\.)\s*$/i.test(base)) return base;
    return base + ' 様';
  }

  // ====== 見積サマリの集計モデルを構築 ======
  function buildModel() {
    // 見積書非表示・適用期間外（いずれも _hideQuote）の明細は客先向けメール本文・合計から除外
    const rows = ((typeof collectAllRows === 'function') ? collectAllRows() : [])
      .filter(r => !r._hideQuote);   // 見積書に出さない明細に付いたリマークも除く
    const hdr  = (typeof getQuoteHeader === 'function') ? getQuoteHeader() : {};
    const cond = (typeof getConditions === 'function') ? getConditions() : {};
    const taxRate = (typeof getEffectiveTaxRate === 'function') ? getEffectiveTaxRate() : 0.10;
    const issuer = _en ? _en.issuer() : loadIssuer();

    let taxableSub = 0, exemptSub = 0, taxSum = 0, hasFx = false, costFxOnly = false;
    let taxableSubHi = 0, exemptSubHi = 0, taxSumHi = 0, hasRange = false;   // 幅（〜）のある行を上限で数えた合計（下限＝上記）
    const zones = [];
    let zoneSum = 0, zoneSumHi = 0;
    const remarks = [];
    const itemByRid = {};   // 明細の行 id → 明細（その明細の下に付けたリマーク＝子リマークを、明細の下に並べるため）

    // 明細グループ（区間＝小計行で区切る）。小計行が無い場合は後段でカテゴリ別に再編成。
    const detailGroups = [];
    let curItems = [];
    const flushGroup = label => {
      if (curItems.length) { detailGroups.push({ label: label ? _tx(label) : L('小計', 'Subtotal'), items: curItems }); curItems = []; }
    };

    rows.forEach(r => {
      if (r._type === 'remark') {
        if (!r.text || r.internal) return;
        // 明細に付けたリマーク（子リマーク）は、その明細の下に出す（御見積書と同じ）。以前は全体の注記に混ざっていた。
        // 親の明細が出ていない（品名も金額も無い）ときは、従来どおり全体の注記へ
        const par = r.parentId ? itemByRid['row-' + r.parentId] : null;
        if (par) { const t = String(r.text).replace(/^[\s　]*※[\s　]*/, '').trim(); if (t) par.remarks.push(_tx(t)); }
        else remarks.push(r.text);
        return;
      }
      if (r._type === 'subtotal') {
        zones.push({ label: r.label ? _tx(r.label) : L('小計', 'Subtotal'), jpy: zoneSum, jpyHi: zoneSumHi });
        zoneSum = 0; zoneSumHi = 0;
        flushGroup(r.label || '小計');
        return;
      }
      if (r._type !== 'data') return;
      const isActual = r._actual;   // 実費（金額未確定・合計除外・「実費」表示）
      const isCond   = r._cond;     // 都度請求（発生時のみ・金額は表示・合計に加算しない）
      const isRef    = r._ref;      // 参考情報（金額は表示・合計に加算しない）
      const qty = r.bq || 0, price = r.bp || 0;
      const sub = minAmt(qty * price, r.bpmin);   // ミニマム（最低料金）があれば、それを下回らない
      const jpy = isActual ? 0 : Math.ceil(toJPYx(sub, r.bc || 'JPY'));
      if (!isActual && !isCond && !isRef) {
        if (r.bc && r.bc !== 'JPY') hasFx = true;                                   // 請求が外貨
        else if (r.pc && r.pc !== 'JPY') costFxOnly = true;                         // 仕入だけ外貨・請求は円
        const rgA = (typeof rowRangeAmt === 'function') ? rowRangeAmt(qty, price, r.bphi, r.bpmin) : null;   // 幅（売単価〜上限）
        const jpyHi = rgA ? Math.ceil(toJPYx(rgA.hi, r.bc || 'JPY')) : jpy;
        if (rgA) hasRange = true;
        // 外貨建ては輸出免税が原則（御見積書PDF・Excel・プレビューと同一ポリシー）。課税は JPY 建て行のみ、
        // 消費税は課税対象（円）の合計から 1 回だけ計算する（SharedCalc.taxAmount・御見積書と同じ）。上限側も同じ扱い
        if (r.taxed && (r.bc || 'JPY') === 'JPY') {
          taxableSub += jpy;
          taxableSubHi += jpyHi;
        } else { exemptSub += jpy; exemptSubHi += jpyHi; }
        zoneSum += jpy; zoneSumHi += jpyHi;
      }
      // 明細行（名前か金額があるもの、または実費・都度・参考行）
      if (r.name || sub || isActual || isCond || isRef) {
        const _un = (_en && _en.unit) ? (_en.unit(r.un || '') || '') : (r.un || '');   // 英語出力では単位も英語（quote-pdf.js _unitEn）
        const _it = {
          name: r.name || '', qty, unit: _un, ccy: r.bc || 'JPY',
          price, minText: (() => { const rg = (typeof rowRange === 'function') ? rowRange(price, r.bphi) : null; return rg ? fmtNum(rg.lo, r.bc) + '〜' + fmtNum(rg.hi, r.bc) + ' ' + (r.bc || 'JPY') + (_un ? '/' + _un : '') : null; })() || (_minEn(minPriceText(price, r.bpmin, r.bc || 'JPY', _un, qty) || '')) || null, amount: sub, note: ''   /* 行の備考は社内用（御見積書と同じく客先向けのメールには出さない） */, taxed: !!r.taxed && (r.bc || 'JPY') === 'JPY', cat: r.cat || '',
          pt: (r.pt || '').trim(),   // パターン（スポット/年間契約 等）。小見出しに使う
          actual: isActual, cond: isCond, ref: isRef, estimate: !!r._estimate, insInv: r.insInv || null,
          remarks: [],   // この明細に付けたリマーク（子リマーク）
        };
        curItems.push(_it);
        if (r._rid) itemByRid[r._rid] = _it;
      }
    });
    // 末尾に小計行が無い残り（小計未設定の行群）は zone（サマリ）には含めない（全体合計に反映済み）。
    // 明細側のみ：小計グループが既にあれば「その他」、無ければカテゴリ別にグループ化（区間/カテゴリ切替）。
    if (curItems.length) {
      if (detailGroups.length) {
        detailGroups.push({ label: L('その他', 'Other'), items: curItems });
      } else {
        const byCat = {}, order = [];
        curItems.forEach(it => {
          const key = it.cat || '';
          if (!(key in byCat)) { byCat[key] = []; order.push(key); }
          byCat[key].push(it);
        });
        order.forEach(key => {
          const label = _en ? ((key && _en.cat(key)) || 'Other') : ((key && typeof getCatLabel === 'function' && getCatLabel(key)) || key || 'その他')   /* カテゴリ未設定は「— カテゴリ —」ではなく「その他」 */;
          detailGroups.push({ label, items: byCat[key] });
        });
      }
    }

    taxSum = SharedCalc.taxAmount(taxableSub, taxRate);
    taxSumHi = SharedCalc.taxAmount(taxableSubHi, taxRate);
    const tax = taxSum;
    const total = taxableSub + exemptSub + tax;
    const taxHi = taxSumHi;
    const totalHi = taxableSubHi + exemptSubHi + taxHi;

    // 注記の組み立て：先頭の「※」重複を除去。為替に言及するリマークがあれば自動FX注記は省く。
    const cleanRemarks = remarks
      .map(t => String(t || '').replace(/^[\s　]*※[\s　]*/, '').trim())
      .filter(Boolean).map(_tx);

    // 条件・リマーク欄（下部テキストエリア）を行単位で追加
    const globalRemarkRaw = (typeof getRemarkTextForOutput === 'function') ? getRemarkTextForOutput()   // 常時付記を含む
      : (typeof getRemarkText === 'function') ? getRemarkText()
      : (document.getElementById('remarkTextarea')?.value || '');
    const globalRemarkLines = globalRemarkRaw
      .split('\n')
      .map(t => String(t).replace(/^[\s　]*※[\s　]*/, '').trim())
      .filter(Boolean).map(_tx);

    const remarkMentionsFx = [...cleanRemarks, ...globalRemarkLines]
      .some(t => /為替|外貨|USD|EUR|GBP|CNY|PLN|サーチャージ/.test(t) || /exchange rate|foreign currenc|surcharge/i.test(t));   // 英語で出すときはリマークが英訳済みなので英語でも見る（自動の為替注記と二重にしない）
    const notes = [];
    // 為替の注記は、請求が外貨か（＝その通貨で請求）・仕入だけが外貨か（＝円で請求・為替で改定あり）で文を分ける。
    // 以前は請求が外貨のときに「外貨建て仕入・JPY建て請求」と出ていて、実際と逆のことを言っていた。
    if (!remarkMentionsFx) {
      if (hasFx) notes.push(L('外貨建ての項目は記載の通貨でのご請求となります。円換算額は参考値です。', 'Items in foreign currencies will be invoiced in the stated currency. JPY amounts are for reference only.'));
      if (costFxOnly) notes.push(L('一部の項目は外貨建ての原価を基に円で算出しているため、為替の変動により改定する場合があります。', 'Some JPY amounts are based on foreign-currency costs and may be revised due to exchange rate fluctuations.'));
    }
    cleanRemarks.forEach(t => notes.push(t));
    globalRemarkLines.forEach(t => notes.push(t));

    // 件名（方向 / 輸送モード / POL→POD）
    const dir = _en ? _en.dir(cond.direction) : dirLabel(cond.direction);
    const port = x => (_en ? _en.master('port', x) : x);
    const route = (cond.routes && cond.routes.length > 1)
      ? [cond.pol, cond.pod].filter(Boolean).map(port).join(' → ') + L(` 他${cond.routes.length - 1}航路`, ` (+${cond.routes.length - 1} more route${cond.routes.length > 2 ? 's' : ''})`)
      : [cond.pol, cond.pod].filter(Boolean).map(port).join(' → ');
    const subjectParts = [];
    const modeTxt = _en && cond.mode ? _en.mode(cond.mode) : cond.mode;
    if (dir || modeTxt) subjectParts.push([dir, modeTxt].filter(Boolean).join(' '));
    if (route) subjectParts.push(route);
    const subject = subjectParts.join('　');

    // 物量情報（荷姿明細＋課金重量の目安）。未入力なら両方とも空・null のまま。
    const packing = (typeof window.getPackingDetailText === 'function') ? window.getPackingDetailText() : '';
    const billing = (typeof window.getCargoBillingLine === 'function') ? window.getCargoBillingLine(cond.mode) : null;
    // 前回提示分からの変更点（🔄 更新でスナップショットが取られている場合のみ）
    const revision = (typeof window.computeRevisionDiff === 'function') ? window.computeRevisionDiff() : null;

    return {
      to: _en ? _en.recipient(hdr.customer, hdr.person) : honorific(hdr.customer, hdr.person),
      ref: hdr.ref, validUntil: hdr.validUntil,
      subject, zones, detailGroups, exemptSub, taxableSub, tax, total, exemptSubHi, taxableSubHi, taxHi, totalHi, hasRange, taxRate, hasFx, notes, issuer,
      scope: _tx((document.getElementById('qf-scope')?.value || '').trim()),
      packing, billing, revision,
    };
  }

  // ====== プレーンテキスト共通パーツ ======
  const PLAIN_W = 42; // 明細行の全体幅（半角換算）
  function _plainLine(label, amount) {
    const a = String(amount);
    const pad = Math.max(1, PLAIN_W - dw(label) - dw(a));
    return label + ' '.repeat(pad) + a;
  }
  function _plainHeaderLines(m) {
    const out = [];
    if (m.to) { out.push(m.to); out.push(''); }
    if (m.issuer.greeting) { out.push(m.issuer.greeting); out.push(''); }
    if (m.subject)    out.push(L('【件名】', 'Subject: ') + m.subject);
    if (m.ref)        out.push(L('【見積番号】', 'Quote No.: ') + m.ref);
    if (m.validUntil) out.push(L('【有効期限】', 'Valid Until: ') + m.validUntil);
    if (m.packing || m.billing) {
      out.push(L('【物量情報】', 'Cargo Details: ') + [m.packing, m.billing && (m.billing.label + ' ' + m.billing.value)].filter(Boolean).join(L('　', ' / ')));
    }
    return out;
  }
  // 前回提示分からの変更点（追加・削除・変更）。revision が無ければ空配列。
  function _plainRevisionLines(m) {
    const d = m.revision;
    if (!d) return [];
    const nm = n => (n ? (_en ? _en.name(n) : n) : L('（品名未設定）', '(No item name)'));
    const FLD = { '数量': 'Qty', '単位': 'Unit', '単価': 'Unit Price', '通貨': 'Currency', '金額': 'Amount', '品名': 'Item', '最低料金': 'Minimum' };
    const out = ['', L('【前回提示分からの変更点】', '[Changes from Previous Version]')];
    d.added.forEach(r => out.push(L('　＋ 追加：', '  + New: ') + nm(r.nm)));
    d.removed.forEach(r => out.push(L('　－ 削除：', '  - Removed: ') + nm(r.nm)));
    d.changed.forEach(c => {
      const parts = c.fields.map(f => (_en ? (FLD[f.label] || f.label) : f.label) + L('：', ': ') + (f.from || '—') + ' → ' + (f.to || '—')).join(L('／', ' / '));
      out.push(L('　✎ 変更：', '  * Changed: ') + nm(c.name) + L('（' + parts + '）', ' (' + parts + ')'));
    });
    if (d.showTotal !== false && d.totalFrom !== d.totalTo) out.push(L('　合計金額：', '  Total: ') + '¥' + d.totalFrom + ' → ¥' + d.totalTo);
    return out;
  }
  function _plainSummaryLines(m) {
    const rule = '─'.repeat(PLAIN_W / 2); // 全角罫線（dw=2）でおおよそ W 幅
    const out = [rule];
    // 幅（〜）のある項目を含むときは、金額を「下限〜上限」で表示する
    const yenR = (lo, hi) => (m.hasRange && hi !== lo) ? yen(lo) + '〜' + yen(hi) : yen(lo);
    m.zones.forEach(z => out.push(_plainLine('　' + z.label, yenR(z.jpy, z.jpyHi))));
    if (m.zones.length) out.push(rule);
    const ind = L('　', '  ');
    out.push(_plainLine(ind + L('小計（免税分）', 'Subtotal (Tax-exempt)'), yenR(m.exemptSub, m.exemptSubHi)));
    out.push(_plainLine(ind + L('課税対象小計', 'Taxable Subtotal'), yenR(m.taxableSub, m.taxableSubHi)));
    out.push(_plainLine(ind + L('消費税（' + Math.round(m.taxRate * 100) + '%）', 'Consumption Tax (' + Math.round(m.taxRate * 100) + '%)'), yenR(m.tax, m.taxHi)));
    out.push(rule);
    out.push(_plainLine(ind + L('御見積額', 'Total Quotation'), yenR(m.total, m.totalHi)));
    if (m.hasRange) out.push(L('※ 「〜」で幅を示した項目を含むため、合計も下限〜上限の幅で表示しています。', 'Note: Some items are quoted as a range (〜), so the total is also shown as a range (minimum〜maximum).'));
    out.push('═'.repeat(PLAIN_W / 2));
    return out;
  }
  function _plainFooterLines(m) {
    const out = [];
    if (m.scope) { out.push(''); out.push(L('【作業範囲】', '[Scope of Work]')); m.scope.split('\n').forEach(t => out.push(L('　', '  ') + t)); }
    if (m.notes.length) { out.push(''); m.notes.forEach(t => out.push(L('※ ', '- ') + t)); }
    out.push('');
    out.push('――――――――――');
    out.push(m.issuer.company || '');
    [m.issuer.address1, m.issuer.address2].filter(Boolean).forEach(a => out.push(a));
    const telfax = [m.issuer.tel && ('TEL: ' + m.issuer.tel), m.issuer.fax && ('FAX: ' + m.issuer.fax)].filter(Boolean).join(L('　/　', ' / '));
    if (telfax) out.push(telfax);
    return out;
  }

  // ====== プレーンテキスト：明細あり ======
  // グループ内の明細を「パターン」で区切って返す。
  // 見積テーブルと同じ並び（DOM 順）を保つため、連続する同一パターンをひと塊にする。
  // パターン未設定の行だけなら区切らない（従来どおり 1 塊）。
  function _splitByPattern(items) {
    const runs = [];
    items.forEach(it => {
      const pt = it.pt || '';
      const last = runs[runs.length - 1];
      if (last && last.pt === pt) last.items.push(it);
      else runs.push({ pt, items: [it] });
    });
    return runs;
  }

  // 明細行の表示名（課税マーク・発生時/参考の注記を付ける）
  function _itemLabel(it) {
    // 品名の先頭の「*」は画面の課税の印。メールでは課税の有無（it.taxed）で 1 つだけ付ける（「**」にしない）
    const nm = String(it.name || '').replace(/^\*\s?/, '');
    return (it.taxed ? '*' : '') + (_en && nm ? _en.name(nm) : nm)
      + (it.cond ? L('（発生時のみ）', ' (If applicable)') : '')
      + (it.ref  ? L('（参考）', ' (For reference)') : '')
      + (it.insInv && typeof window.insInvoiceText === 'function' ? L('（', ' (') + window.insInvoiceText(it.insInv, !!_en) + L('）', ')') : '');
  }

  // 明細行は「項目名 | 通貨 | 単価 | 単位」をパイプで区切って並べる。
  // 桁揃えにするとメールソフトがプロポーショナルフォントのとき崩れるため、
  // フォントに依存しない区切り文字を使う。数量・金額は出さず単価表として読ませる。
  function buildPlainDetailLines(m) {
    const out = ['', L('■ 明細', '■ Details')];
    m.detailGroups.forEach(g => {
      out.push('');
      out.push(L('《' + g.label + '》', '<< ' + g.label + ' >>'));
      _splitByPattern(g.items).forEach(run => {
        if (run.pt) out.push(L(' 〔' + run.pt + '〕', ' [' + run.pt + ']'));
        run.items.forEach(it => {
          const ccy   = it.actual ? '' : (it.ccy || 'JPY');
          const price = it.actual ? L('実費', 'At Cost') : (it.estimate ? L('約', 'Approx. ') : '') + (it.minText || fmtNum(it.price, it.ccy));
          // ミニマムの行は単価の文字に通貨・単位が入っている（Min. $28.00 or $0.15/kg）ので重ねて出さない
          out.push('  ' + [_itemLabel(it), it.minText ? '' : ccy, price, it.minText ? '' : it.unit].filter(Boolean).join(' | '));
          (it.remarks || []).forEach(t => out.push(L('      ※ ', '      Note: ') + t));   // この明細に付けたリマーク
        });
      });
    });
    if (m.detailGroups.some(g => g.items.some(it => it.taxed))) {
      out.push('');
      out.push(L('  * は課税対象項目', '  * Subject to consumption tax'));
    }
    return out;
  }
  // hideTotal：御見積書で「合計・税サマリ」を出さない設定のとき（テキスト版のページ）は、小計・消費税・御見積額も出さない
  function buildPlainDetail(m, hideTotal) {
    return [].concat(
      _plainHeaderLines(m),
      _plainRevisionLines(m),
      buildPlainDetailLines(m),
      hideTotal ? [] : [''],
      hideTotal ? [] : _plainSummaryLines(m),
      _plainFooterLines(m)
    ).join('\n');
  }

  // ====== プレーンテキスト：物量パターン併記（FCL案／LCL案など） ======
  // 宛名・挨拶・見積番号・有効期限は1回、比較（案ごとの御見積額）→案ごとの明細・内訳→作業範囲・署名は1回。
  let _wrap = null;   // 御見積書の「出す航路」を当てる包み（quoteDocText から・案の併記のときだけ使う）
  function buildPlainMulti(views, noGreet, hideTotal) {
    const models = views.map(v => ({ v, m: window.withPatternView(v.idx, _wrap ? () => _wrap(buildModel) : buildModel) }));
    const m0 = models[0].m;
    const out = [].concat(_plainHeaderLines(Object.assign({}, noGreet ? _noGreet(m0) : m0, { subject: '', packing: '', billing: null })));
    out.push('', L('【御見積案の比較】', '[Quotation Options]'));
    models.forEach(({ v, m }) => out.push(hideTotal ? '　' + v.name : _plainLine('　' + v.name, yen(m.total))));
    models.forEach(({ v, m }) => {
      out.push('', '━━━━━━━━━━━━━━━━━━━━', '■ ' + v.name, '━━━━━━━━━━━━━━━━━━━━');
      if (m.subject) out.push(L('【内容】', 'Description: ') + m.subject);
      if (m.packing || m.billing) {
        out.push(L('【物量情報】', 'Cargo Details: ') + [m.packing, m.billing && (m.billing.label + ' ' + m.billing.value)].filter(Boolean).join(L('　', ' / ')));
      }
      out.push.apply(out, buildPlainDetailLines(m));
      if (!hideTotal) { out.push(''); out.push.apply(out, _plainSummaryLines(m)); }
    });
    out.push.apply(out, _plainFooterLines(m0));
    return out.join('\n');
  }

  // ====== クリップボード ======
  function toast(msg, type) { if (window.quoteShowToast) quoteShowToast(msg, type || 'success'); }

  function copyPlainText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    // フォールバック
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } finally { document.body.removeChild(ta); }
    return Promise.resolve();
  }

  // ====== 公開 API（プレビューのボタンから呼ぶ） ======
  // 最低料金の注記の札（[MIN適用]／[従量適用]）を英語に
  function _minEn(txt) { return (_en && txt) ? String(txt).replace('[MIN適用]', '[MIN applied]').replace('[従量適用]', '[Rate applied]') : txt; }

  function copyQuoteEmail() {
    _en = _enMode();
    const enTag = _en ? '（英語）' : '';
    if (_en && typeof window.jeResetMissing === 'function') window.jeResetMissing();
    let text = '', label = '';
    try {
      const views = (typeof window.getOutputPatternViews === 'function') ? window.getOutputPatternViews() : null;
      if (views && typeof window.withPatternView === 'function') {
        text = buildPlainMulti(views);
        label = '（' + views.map(v => v.name).join('／') + ' 併記）';
      } else {
        const m = buildModel();
        if (!m.total && !m.detailGroups.length) { toast('費用項目がありません。', 'warn'); return; }
        text = buildPlainDetail(m);
      }
    } finally { var miss = _missNote(); _en = null; }
    copyPlainText(text)
      .then(() => toast('メール本文' + enTag + label + 'をコピーしました' + miss, miss ? 'warn' : 'success'))
      .catch(() => toast('コピーに失敗しました。手動で選択してください。', 'error'));
  }

  // 英語で出したとき、辞書に無く日本語のまま残った文の数を知らせる
  function _missNote() {
    if (!_en || typeof window.jeMissing !== 'function') return '';
    const n = window.jeMissing().length;
    return n ? '。英語にできなかった文が ' + n + ' 件あり、日本語のまま入っています（📖 英訳辞書で登録できます）' : '';
  }
  // 試験用：コピーせずに本文の文字だけ返す（English＝true で英語）
  window.quoteEmailText = function (en) {
    _en = en === undefined ? _enMode() : (en ? (window.qdEn || null) : null);
    try {
      const views = (typeof window.getOutputPatternViews === 'function') ? window.getOutputPatternViews() : null;
      if (views && typeof window.withPatternView === 'function') return buildPlainMulti(views);
      return buildPlainDetail(buildModel());
    } finally { _en = null; }
  };

  // ====== 御見積書の QR コード・テキスト版のページ（quote-pdf.js から呼ぶ） ======
  // opts.en：英語か／opts.single：いま当てている案（パターン）だけで作る（案の併記を見ない）／
  // opts.hideTotal：合計を出さない見積書／opts.wrap：案ごとのモデルに航路を当てる包み／opts.maxBytes：QR に入れる上限（UTF-8）
  // 返り値：{ full：テキスト版のページの文字, qr：QR コードに入れる要点の文字, cut：QR で省いた明細の数 }
  const _u8 = s => (typeof TextEncoder === 'function') ? new TextEncoder().encode(s).length : unescape(encodeURIComponent(s)).length;
  function _noGreet(m) { return Object.assign({}, m, { to: '', issuer: Object.assign({}, m.issuer, { greeting: '' }) }); }
  function _qrHead(m, hideTotal) {
    const yenR = (lo, hi) => (m.hasRange && hi !== lo) ? yen(lo) + '〜' + yen(hi) : yen(lo);
    const out = [L('御見積書', 'QUOTATION') + (m.ref ? ' ' + L('No.', 'No. ') + m.ref : '')];
    if (m.issuer.company) out.push(L('発行元：', 'From: ') + m.issuer.company);
    if (m.validUntil) out.push(L('有効期限：', 'Valid Until: ') + m.validUntil);
    if (m.subject) out.push(L('件名：', 'Subject: ') + m.subject);
    if (!hideTotal) out.push(L('御見積額：', 'Total: ') + yenR(m.total, m.totalHi) + L('（税込）', ' (incl. tax)'));
    return out;
  }
  function _qrItems(m) {
    const out = [];
    m.detailGroups.forEach(g => g.items.forEach(it => {
      const ccy = it.actual ? '' : (it.ccy || 'JPY');
      const price = it.actual ? L('実費', 'At Cost') : (it.estimate ? L('約', 'Approx. ') : '') + (it.minText || fmtNum(it.price, it.ccy));
      out.push('- ' + [_itemLabel(it), it.minText ? '' : ccy, price, it.minText ? '' : it.unit].filter(Boolean).join(' '));
    }));
    return out;
  }
  // 上限まで行を足す（入りきらない明細は「ほか N 項目」）
  function _fitQr(head, items, tail, max) {
    const lines = head.slice(); let used = _u8(head.concat(tail).join('\n')) + 24, cut = 0;
    for (let i = 0; i < items.length; i++) {
      const b = _u8(items[i]) + 1;
      if (used + b > max) { cut = items.length - i; break; }
      lines.push(items[i]); used += b;
    }
    if (cut) lines.push(L('…ほか ' + cut + ' 項目', '...and ' + cut + ' more item' + (cut > 1 ? 's' : '')));
    return { text: lines.concat(tail).join('\n'), cut };
  }
  window.quoteDocText = function (opts) {
    opts = opts || {};
    _en = opts.en ? (window.qdEn || null) : null;
    _wrap = opts.wrap || null;
    const max = opts.maxBytes || 420;   // QR は表示ページへのリンク（Base32 で約 1.6 倍）になるため、要点は 420 バイトまで
    const tail = opts.textPage ? [L('（全文は見積書の最後のページ「テキスト版」）', '(Full text: "Text version" on the last page)')] : [];
    try {
      const views = opts.single ? null : ((typeof window.getOutputPatternViews === 'function') ? window.getOutputPatternViews() : null);
      if (views && typeof window.withPatternView === 'function') {
        const models = views.map(v => ({ v, m: window.withPatternView(v.idx, _wrap ? () => _wrap(buildModel) : buildModel) }));
        const m0 = models[0].m;
        const head = _qrHead(Object.assign({}, m0, { subject: '' }), true);
        const opt = opts.hideTotal ? models.map(({ v }) => '- ' + v.name) : models.map(({ v, m }) => '- ' + v.name + ' ' + yen(m.total));
        const q = _fitQr(head.concat([L('【御見積案】', '[Options]')]), opt, tail, max);
        const full = opts.textPage ? buildPlainMulti(views, true, !!opts.hideTotal) : '';
        return { full, qr: q.text, cut: q.cut };
      }
      const m = buildModel();
      const q = _fitQr(_qrHead(m, opts.hideTotal), _qrItems(m), tail, max);
      return { full: opts.textPage ? buildPlainDetail(_noGreet(m), !!opts.hideTotal) : '', qr: q.text, cut: q.cut };
    } finally { _en = null; _wrap = null; }
  };
  window.copyQuoteEmail = copyQuoteEmail;
})();
