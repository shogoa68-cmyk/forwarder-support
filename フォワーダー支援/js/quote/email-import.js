// ================================================================
//  📩 メール取込（フェーズ1：貼り付け＋ルールベース解析）
//  メール本文で提示した見積（自由文含む）を解析して行データ化し、
//  レビュー後に「現在の見積へ挿入」or「新規案件として展開」する。
//  ・自アプリ形式（quote-email.js の明細行）は高精度で逆変換
//  ・一般の自由文は金額・数量×単価パターンで抽出（低確度マーク付き）
//  ・原文は qf-import-src（hidden）に保存され案件データと一緒に永続化
//  ・「📝 原文のまま保管」：自由入力で提示した見積の原文を、新しい案件にも既存の案件にも複数件保管し、
//    あとで「📩 未取込」の一覧から 1 件ずつ取り込める（案件データ fields['qf-free-entries']・1 件ごとに未取込／取込済み）
//  依存（window 経由）：appendQuoteRows, _applyQuoteData, qpNewQuote,
//                       getAllCategories, quoteShowToast, qpShowEditor
// ================================================================
(function () {
  'use strict';

  // conditions.js の ROW_CELL_FIELDS と同順（cells[0]=選択チェック）。変更時は要同期
  const CELL_FIELDS = ['cat','sv','tx','nm','pq','un','bq','pc','bc','pp','bp','cd','mk','nt','zc','vf','vt','ac','pt','ps','co','lu','ppmode','pprate','ppbase','uid','ppref','ri','es','ppmin','bpmin','ic','cn','bphi','ins'];

  const CCY_LIST = ['USD','EUR','CNY','KRW','THB','SGD','GBP','AUD','HKD','TWD','VND','IDR','MYR','PHP','INR','PLN','JPY'];
  const CCY_RE = CCY_LIST.join('|');

  // 品名キーワード → カテゴリ推定辞書（前方一致ではなく包含・大文字小文字無視）
  const CAT_HINTS = [
    { re: /海上運賃|OCEAN\s*FREIGHT|O\/F|SEA\s*FREIGHT/i,                        cat: 'ocean' },
    { re: /航空運賃|AIR\s*FREIGHT|A\/F/i,                                         cat: 'air' },
    { re: /EBS|LSS|BAF|CAF|EFS|EES|GRI|PSS|NBAF|EBAF|NBF|OWS|CIC|SURCHARGE|サーチャージ|燃料|燃油/i, cat: 'surcharge' },
    { re: /輸出通関|EXPORT\s*CUSTOMS/i,                                            cat: 'customs-export' },
    { re: /輸入通関|IMPORT\s*CUSTOMS/i,                                            cat: 'customs-import' },
    { re: /通関|CUSTOMS|取扱料|保税/i,                                             cat: 'customs-export' },
    { re: /保険|INSURANCE/i,                                                       cat: 'insurance' },
    { re: /THC|CFS|DOC|D\/O|DRS|SEAL|CML|WHARFAGE|HANDLING|B\/L\s*FEE|AMS|AFR|MANIFEST|ローカル|LOCAL/i, cat: 'export-local' },
  ];

  function _esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  }
  function _num(s) {
    const n = parseFloat(String(s == null ? '' : s).replace(/[, ]/g, ''));
    return isFinite(n) ? n : null;
  }

  // 全角の英数字・＄・，・．・／・＋ を半角へ（品名・金額の解析用。全角のカッコ・コロン等は他の判定が使うので触らない）
  function _fw(s) {
    return String(s == null ? '' : s)
      .replace(/[０-９Ａ-Ｚａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/＄/g, '$').replace(/，/g, ',').replace(/．/g, '.').replace(/／/g, '/').replace(/＋/g, '+')
      .replace(/\\(?=\s?\d)/g, '¥');   // 円記号がバックスラッシュ（\850）で届くメール（日本語環境の ¥ は \ と同じ文字コード）
  }

  // ---- 金額の見つけ方（通貨記号・通貨コード・円／元、範囲「1,000〜1,200」に対応）----
  const _NUM = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
  const _CCY_ALL = CCY_RE + '|RMB';
  const _SYM_MAP = { 'US$': 'USD', '$': 'USD', 'HK$': 'HKD', 'NT$': 'TWD', 'SG$': 'SGD', 'S$': 'SGD', 'AU$': 'AUD', 'A$': 'AUD', '€': 'EUR', '£': 'GBP' };
  const _MONEY_SRC =
    '(?:(?<s1>[¥￥])\\s?(?<m1>[-−])?(?<n1>' + _NUM.slice(1, -1) + '))' +
    '|(?:(?<s2>HK\\$|NT\\$|SG\\$|AU\\$|US\\$|S\\$|A\\$|\\$|€|£)\\s?(?<m2>[-−])?(?<n2>' + _NUM.slice(1, -1) + '))' +
    '|(?:\\b(?<c3>' + _CCY_ALL + ')(?![A-Za-z])\\s?(?<m3>[-−])?(?<n3>' + _NUM.slice(1, -1) + '))' +
    '|(?:(?<n4>' + _NUM.slice(1, -1) + ')\\s?(?<c4>' + _CCY_ALL + ')\\b)' +
    '|(?:(?<n5>' + _NUM.slice(1, -1) + ')\\s?(?<c5>円|元))';
  // 金額のすぐ後ろの「〜上限」（〜 ~ ～ - – to）。単位（20GP など）を範囲と取り違えないよう、直後に英数字が続くものは範囲にしない
  const _RANGE_RE = new RegExp('^\\s*(?:[〜~～]|[–—-]|\\bto\\b)\\s*(?:[¥￥$€£]|\\b(?:' + _CCY_ALL + ')\\b)?\\s?' + _NUM + '(?:\\s?(?:' + _CCY_ALL + '|円|元)\\b)?(?![A-Za-z0-9\'’])', 'i');
  const _MIN_PRE_RE = /[（(]?\s*(?:minimum|min\.?|最低料金|最低|ミニマム)\s*[:：\/]?\s*$/i;

  // 文字列の中の金額を前から順にすべて返す：[{v, hi, ccy, start, end}]（hi＝範囲の上限・無ければ null）
  function _findMoneyAll(s) {
    const out = [];
    const re = new RegExp(_MONEY_SRC, 'gi');
    let m;
    while ((m = re.exec(s))) {
      const g = m.groups;
      let ccy, num;
      if (g.n1) { ccy = 'JPY'; num = g.n1; }
      else if (g.n2) { ccy = _SYM_MAP[g.s2.toUpperCase()] || 'USD'; num = g.n2; }
      else if (g.n3) { ccy = g.c3.toUpperCase(); num = g.n3; }
      else if (g.n4) { ccy = g.c4.toUpperCase(); num = g.n4; }
      else { ccy = 'JPY'; num = g.n5; if (g.c5 === '元') ccy = 'CNY'; }
      if (ccy === 'RMB') ccy = 'CNY';
      let v = _num(num);
      // マイナス（値引き）：金額の直前にくっついた「-」「−」「△」「▲」（「USD -50」「-USD 100」「¥-5,000」「△¥5,000」）。
      //  「海上運賃 - USD 1,200」のように空白をはさんだ区切りのハイフンは、符号にしない
      let start = m.index, neg = !!(g.m1 || g.m2 || g.m3);
      const pm = !neg && /(?:^|[\s:：(（])([-−△▲])$/.exec(s.slice(0, m.index));
      if (pm) { neg = true; start = m.index - 1; }
      if (neg && v != null) v = -v;
      let end = m.index + m[0].length, hi = null;
      const rm = v != null && v >= 0 ? _RANGE_RE.exec(s.slice(end)) : null;
      if (rm) { const h = _num(rm[1]); if (h != null && v != null && h > v) { hi = h; end += rm[0].length; } }
      out.push({ v, hi, ccy, start, end });
      re.lastIndex = end;
    }
    return out;
  }

  // 金額文字列 → {v, ccy}。'¥1,234' / '1,234.00 USD' / 'USD 1,234' / '$1,234' / '(¥1,234)' / '１，２３４円' に対応
  function parseMoney(str) {
    if (!str) return null;
    // カッコは空白に置き換える（消すと「1,200（20GP）」が「1,20020GP」とくっついて金額が壊れるため）
    const s = _fw(String(str).replace(/[()（）]/g, ' ')).trim();
    const t = _findMoneyAll(s)[0];
    return t ? { v: t.v, ccy: t.ccy } : null;
  }

  // ---- 単位・数量の見つけ方（「/20GP」「per 40HC」「(20GP)」「× 3台」「2×40'HC」）----
  // 20・40・45 は「'」かサイズ記号（GP/HC…）が付くときだけ単位（日付の「/20」などを単位と取り違えない）
  const _UNIT_SRC = "(?:(?:20|40|45)(?:\\s*['’]\\s*(?:GP|HC|HQ|DC|DV|ST|RF|RH|OT|FR|FT|TEU|FEU)?|\\s*(?:GP|HC|HQ|DC|DV|ST|RF|RH|OT|FR|FT|TEU|FEU))|R\\/T|RT|CBM|M3|M³|㎥|KGS?|MT|CNTR|CTR|CNT|CONTAINER|B\\/L|BL|SHPT|SHIPMENT|SHP|VAN|JOB|PKG|PLT|PALLET|CTN|PCS?|SET|BOX|TEU|FEU|VEHICLES?|UNITS?|TRUCKS?|件|葉|台|本|枚|式|梱|才|個|便|回|コンテナ|ロット|口|パレット|トン|立米|DAY|WEEK|MONTH|YEAR|HOURS?|HRS?|時間|日|週|月|年|期)";
  const _UNIT_END = '(?![A-Za-z0-9])';
  const _PER_RE        = new RegExp('(?:\\/|\\bper\\b|あたり|につき|毎|@)\\s*(?:1\\s*)?(' + _UNIT_SRC + ')' + _UNIT_END, 'i');
  const _PERIOD_RE     = new RegExp('(?:^|\\s)\\/\\s*(DAY|WEEK|MONTH|YEAR|日|週|月|年|期)' + _UNIT_END, 'i');
  const _PAREN_UNIT_RE = new RegExp('[（(]\\s*(' + _UNIT_SRC + ')\\s*[）)]', 'i');
  const _LEAD_X_RE     = new RegExp('^\\s*(\\d+(?:\\.\\d+)?)\\s*[×xX]\\s*(' + _UNIT_SRC + ')' + _UNIT_END + '\\s*', 'i');
  const _TRAIL_X_RE    = new RegExp('(?:×|(?:^|[\\s)）])x)\\s*(\\d+(?:\\.\\d+)?)\\s*(' + _UNIT_SRC + ')?' + _UNIT_END + '\\s*$', 'i');
  // 金額の直前のサイズ（「GENOA 40’ USD 1,800」「20' USD 150」）。GP/HC が無くても「'」があれば単位
  const _PRE_SIZE_RE   = /(?:^|\s)((?:20|40|45)\s*(?:['’]\s*(?:GP|HC|HQ|DC|DV|ST|RF|RH|OT|FR|FT)?|(?:GP|HC|HQ|DC|DV|ST|RF|RH|OT|FR|FT)))\s*$/i;
  const _PRE_SIZE_TK_RE = /(?:^|\s)((?:20|40|45)\s*['’]\s*DC\s*\/\s*TK)\s*$/i;   // ドライ・タンク共通の列「40' DC/TK」
  // 金額の直前の「20ft DRY」「40ft DRY,HC」「20’DRY,HQ/DG」「20'dry & HC」（DRY→GP・HQ→HC にそろえて「20'GP/HC」にする）
  // 末尾の「(NON-DG)」（危険品ではない＝ふつうのドライ）は付いていても同じサイズとして読む（「40FT DRY (NON-DG)」）
  const _PRE_SIZE2_RE = /(?:^|\s)((20|40|45)\s*(?:['’]|FT)\s*(DRY|DV|DC|GP|HC|HQ)(?:\s*(?:,|&|\/)\s*(DRY|DV|DC|GP|HC|HQ))?(?:\s*\/\s*(DG))?(?:\s*[(（]\s*NON[\s-]?DG\s*[)）])?)\s*$/i;
  // 鉄道の諸費用などの「40’/direction」（片道あたり）。サイズを単位にし、「per direction」は備考へ
  const _PRE_SIZE_DIR_RE = /(?:^|\s)((?:20|40|45)\s*['’]\s*(?:GP|HC|HQ|DC|DV)?)(\s*\/\s*direction)\s*$/i;
  const _sizeType = t => ({ DRY: 'GP', DV: 'GP', DC: 'GP', GP: 'GP', HQ: 'HC', HC: 'HC' })[String(t).toUpperCase()];
  const _PRE_WORD_UNIT_RE  = /(?:^|\s)(TEU|FEU)\s*$/i;
  const _POST_WORD_UNIT_RE = /^\s+(W\/M|R\/T|RT|CBM|M3|TEU|FEU)\s*\.?\s*$/i;
  // 金額の直前に表の単位の列だけが残った「SEAL FEE Container JPY 3,000」「保管料 台 JPY 12,000」。
  //  品名にもなりうる語（Container・Shipment・Truck）は、品名が 2 語以上残るときだけ単位にする
  const _PRE_UNITCOL_RE  = /(?:^|\s)(CNTRS?|CTNRS?|VANS?|B\/L|BL|HAWB|MAWB|HBL|MBL|AWB|SHPT|R\/T|RT|HOURS?|HRS?|時間|回|件|台|葉|枚|本|Containers?|Shipments?|Trucks?)\s*$/i;
  const _UNITCOL_WEAK_RE = /^(?:containers?|shipments?|trucks?)$/i;
  // 単位の列が「RT/日」「CBM/月」のように期間つきのとき（「保管料 RT/日 JPY 300」）は 1 つの単位にする
  const _PRE_UNITCOL2_RE = /(?:^|\s)((?:R\/T|RT|CBM|M3|KGS?|台|件|個|PLT)\s*\/\s*(?:日|DAY|週|WEEK|月|MONTH|期|年))\s*$/i;
  // 品名の列がサイズだけの表の行「40HQ JPY 41,000 41,000」「20’ 20’ JPY 31,000」「20’ VAN JPY 33,000」
  const _SIZE_ROW_RE = /^\s*((?:20|40|45)\s*(?:['’]\s*(?:GP|HC|HQ|DC|DV|RF|OT|FR)?|GP|HC|HQ|DC|DV|RF|OT|FR|FT|F))(?:\s+((?:20|40|45)\s*(?:['’]\s*(?:GP|HC|HQ|DC|DV|RF|OT|FR)?|GP|HC|HQ|DC|DV|RF|OT|FR|FT|F)|VAN|CNTR|台))?\s*$/i;
  const _CNTR_TAIL_RE  = /(?:^|\s)((?:20|40|45)\s*['’]?\s*(?:GP|HC|HQ|DC|DV|ST|RF|RH|OT|FR|FT))\s*$/i;
  const _fmtMoney = t => (t.ccy === 'JPY' ? '¥' : '') + t.v.toLocaleString('en-US') + (t.ccy === 'JPY' ? '' : ' ' + t.ccy);

  // 自由文 1 区切り（1 項目ぶん）→ { name, qty, unit, ccy, price, priceHi, minNote } ／ 金額が無ければ null
  //  ・「/20GP」「per 40HC」「(20GP)」「× 3台」「2×40'HC」があるときは、金額を“単価”として扱う（数量で割らない）
  //  ・単位の表記が無く「品名 2 R/T ¥10,000」のように数量だけあるときは、従来どおり金額を“合計”として数量で割る
  //  ・「Min USD 345」「(Min ¥3,000)」は最低料金として品名から外し、備考にだけ残す
  //  ・外貨の表の行の最後の円換算「USD 25.00 31.25 (¥4,700)」は、金額として数えず備考「≈¥4,700」へ回す
  //   （外貨の金額のあと・数字の直後の括弧の中の円で、行の最後にあるときだけ）
  function _parseFreeSeg(body, popts) {
    const toks = _findMoneyAll(body);
    let yen = '';
    if (toks.length >= 2) {
      const yt = toks[toks.length - 1], pre = body.slice(0, yt.start);
      if (yt.ccy === 'JPY' && yt.v > 0 && yt.hi == null && /\d\s*[（(]\s*$/.test(pre) && /^\s*[)）]\s*$/.test(body.slice(yt.end))
        && toks.slice(0, -1).some(t => t.ccy !== 'JPY')) {
        const ps = pre.replace(/[（(]\s*$/, '');
        yen = '≈' + _fmtMoney(yt);
        body = ps + ' '.repeat(body.length - ps.length);
      }
    }
    const r = _parseFreeSegCore(body, popts);
    if (r && yen) r.parenNote = r.parenNote ? r.parenNote + ' / ' + yen : yen;
    return r;
  }
  // 品名の列がサイズだけの表の行は、サイズを品名にする（単位の列があるか、後ろに同じ金額の列があるときだけ。ほかの文が続く行は読まない）
  function _parseSizeRow(body) {
    const toks = _findMoneyAll(body), tk = toks[0];
    if (toks.length !== 1 || tk.hi != null || !(tk.v > 0)) return null;
    const m = body.slice(0, tk.start).match(_SIZE_ROW_RE), post = body.slice(tk.end).trim();
    if (!m || (post && !(/^[\d,]+(?:\.\d+)?$/.test(post) && Math.abs(_num(post) - tk.v) < 0.005)) || !(m[2] || post)) return null;
    const nm = m[1].replace(/\s+/g, '');
    return { name: nm, qty: 1, unit: (m[2] || nm).replace(/\s+/g, '').replace(/’/g, "'"), ccy: tk.ccy, price: tk.v, priceHi: null, minNote: '', parenNote: '', sizeRow: true };
  }
  function _parseFreeSegCore(body, popts) {
    popts = popts || {};
    const toks = _findMoneyAll(body);
    if (!toks.length) return null;
    let main = null, minNote = '', nMin = 0;
    const cut = [];
    toks.forEach(tk => {
      const mm = body.slice(0, tk.start).match(_MIN_PRE_RE);
      if (mm) {
        nMin++; minNote += (minNote ? ' / ' : '') + 'Min ' + _fmtMoney(tk);   // 2 つ以上あれば全部残す
        // 「(MIN USD 2,000)」のように括弧で始まる最低料金は、閉じ括弧まで取り除く
        //  （「)」だけが残ると、その前の「x 2」「× 3台」を数量として読めず、品名に残って単価も数量で割られていた）
        const s0 = tk.start - mm[0].length;
        let e0 = tk.end;
        if (/^[（(]/.test(body.slice(s0))) { const cl = body.slice(e0).match(/^\s*[)）]/); if (cl) e0 += cl[0].length; }
        cut.push([s0, e0]);
      }
      else { if (!main) main = tk; cut.push([tk.start, tk.end]); }
    });
    if (!main) { main = toks[0]; minNote = ''; cut.length = 0; cut.push([main.start, main.end]); }
    // 表を 1 行に貼った「品名 数量 単位 通貨 単価 金額（＝数量×単価）[備考]」は、数量・単位・単価に分ける（金額が合うときだけ）
    if (toks.length - (minNote ? nMin : 0) === 1 && main.hi == null && main.v > 0) {
      // 最低料金（「MIN/¥50,000」）は同じ長さの空白にして、金額の後ろの備考に残さない
      //   「(MIN USD 60)」のように括弧で始まる最低料金は、閉じ括弧まで空白にする（備考に「)」だけが残らないように）
      let bt = body; cut.forEach(c => {
        if (c[0] === main.start) return;
        let e = c[1];
        if (/^[（(]/.test(body.slice(c[0]))) { const cl = body.slice(e).match(/^\s*[)）]/); if (cl) e += cl[0].length; }
        bt = bt.slice(0, c[0]) + ' '.repeat(e - c[0]) + bt.slice(e);
      });
      const tm = body.slice(0, main.start).match(/^(.*\S)\s+(\d+(?:\.\d+)?)\s+([^\s\d][^\s]{0,11}|\d{2}\s*['’]?[A-Za-z]{1,4}|(?:20|40|45)\s*['’‘])\s*$/);
      const am = bt.slice(main.end).replace(/[\s:：\/／,、]+$/, '').match(/^\s+(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?:\s+(.*))?$/);
      const q = tm && _num(tm[2]), a = am && _num(am[1]);
      // 円の金額は 1 円未満を丸めて書かれる（1.2345 × 3,500 ＝ 4,320.75 → 4,320／4,321）ので、数量に端数があり金額が整数のときは 1 円未満の差まで合うとみなす
      const tol = main.ccy === 'JPY' && q % 1 !== 0 && a != null && a % 1 === 0 ? 0.9999 : 0.005;
      if (q > 0 && a != null && Math.abs(q * main.v - a) < tol && /[A-Za-z぀-ヿ一-鿿]/.test(tm[1])) {
        const nm = tm[1].replace(/^[（(]?\d{1,2}[.)）](?!\d)\s*/, '').replace(/[\s:：]+$/, '').trim() || tm[1].trim();
        // サイズごとに最低料金が 2 つ以上ある（「20FT：MIN/¥60,000 40FT：MIN/¥90,000」）ときは、どのサイズの最低料金か分かるよう元の書き方のまま備考へ
        const rawMin = nMin >= 2 && cut.every(c => c[0] >= main.start) ? body.slice(main.end).replace(/^\s+[\d,.]+/, '') : '';
        return { name: nm, qty: q, unit: tm[3].replace(/\s+/g, '').replace(/’/g, "'"), ccy: main.ccy, price: main.v, priceHi: null, minNote: rawMin ? '' : minNote, parenNote: (rawMin || am[2] || '').replace(/\s+/g, ' ').trim() };
      }
      // 金額の列が無い「品名 数量 単位/単位 通貨 単価 [注記]」（「待機料 1.5 時間/VAN JPY 4,000 発生時」）は、
      //  単位が「時間/VAN」「RT/日」のように / でつながるときだけ（＝単価と分かるとき）数量・単位に分け、後ろの文は備考へ
      const cu = tm && tm[3].replace(/’/g, "'");
      const pt = bt.slice(main.end).replace(/^[-－ー—]+(?=\s|$)/, '');
      if (q > 0 && !am && cu && new RegExp('^' + _UNIT_SRC + '\\/' + _UNIT_SRC + '$', 'i').test(cu)
        && !/^\s*[\d(（]/.test(pt) && /[A-Za-z぀-ヿ一-鿿]/.test(tm[1])) {
        const nm = tm[1].replace(/^[（(]?\d{1,2}[.)）](?!\d)\s*/, '').replace(/[\s:：]+$/, '').trim() || tm[1].trim();
        return { name: nm, qty: q, unit: cu, ccy: main.ccy, price: main.v, priceHi: null, minNote, parenNote: pt.replace(/^[\s\/／:：,，、]+|[\s\/／:：,，、]+$/g, '').replace(/\s+/g, ' ').trim() };
      }
    }
    // 数量がちょうど 1 の「品名 1 単位 通貨 単価 [注記]」（「作業料 (半日) 1 回 JPY 30,000 単価見積／必要時」）は、単価＝合計なので迷わず分け、
    //  後ろの文は備考へ（金額が 1 つだけ・後ろに数字だけの語や「/単位」「× 3台」が続かないときだけ。数量 2 以上は単価か合計か決められないので従来どおり）
    if (toks.length - (minNote ? nMin : 0) === 1 && main.hi == null) {
      let bt = body; cut.forEach(c => { if (c[0] !== main.start) bt = bt.slice(0, c[0]) + ' '.repeat(c[1] - c[0]) + bt.slice(c[1]); });
      const om = body.slice(0, main.start).match(new RegExp('^(.*\\S)\\s+1(?:\\.0+)?\\s*(' + _UNIT_SRC + ')\\s*$', 'i'));
      const pt = bt.slice(main.end).replace(/^[-－ー—]+(?=\s|$)/, '');
      if (om && /[A-Za-z぀-ヿ一-鿿]/.test(om[1]) && !/^\s*(?:[\d,.]+(?=\s|$)|per\b|[+＋×xX@])/i.test(pt)
        && !_PER_RE.test(pt) && !_PAREN_UNIT_RE.test(pt) && !_TRAIL_X_RE.test(pt)) {
        const nm = om[1].replace(/^[（(]?\d{1,2}[.)）](?!\d)\s*/, '').replace(/[\s:：]+$/, '').trim() || om[1].trim();
        return { name: nm, qty: 1, unit: om[2].replace(/\s+/g, '').replace(/’/g, "'"), ccy: main.ccy, price: main.v, priceHi: null, minNote, parenNote: pt.replace(/^[\s\/／:：,，、]+|[\s\/／:：,，、]+$/g, '').replace(/\s+/g, ' ').trim() };
      }
    }
    // 「品名 通貨 単価 金額」で単価と金額が同じ（数量 1 の表を 1 行に貼った）ときは、後ろの金額を品名に残さない
    if (toks.length === 1 && main.hi == null && main.v > 0) {
      const am1 = body.slice(main.end).match(/^\s+(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?=\s|$)/);
      if (am1 && Math.abs(_num(am1[1]) - main.v) < 0.005 && !/\d\s*$/.test(body.slice(0, main.start)) && !/(?:^|\s)[\d.,]+\s+\S{1,12}\s*$/.test(body.slice(0, main.start))) {
        const i0 = main.end + am1[0].indexOf(am1[1]);
        body = body.slice(0, i0) + ' '.repeat(am1[1].length) + body.slice(i0 + am1[1].length);
      }
    }
    // 金額の直前にサイズ（40’・20'GP）があり、金額のあとに「/単位」「(単位)」が無いときは、そのサイズを単位にする
    //  （同じ長さの空白に置き換えるので、金額の位置はずれない）
    let preUnit = '', perNote = '';
    {
      const pre = body.slice(0, main.start), post = body.slice(main.end);
      // 単位を金額の前（単位の列・「20ft DRY」型のサイズ）から取れた行で、金額のあとに文が続く（「課 / 段ボール込み」「if any」）ときは、
      //  品名に残さず備考へ（金額が 1 つだけ・後ろが数字や括弧で始まらないときだけ）
      const takePost = () => {
        if (toks.length !== 1) return;
        const pt = post.replace(/^[-－ー—]+(?=\s|$)/, '');
        if (!/[A-Za-z\u3040-\u30ff\u4e00-\u9fff]/.test(pt) || /^\s*[\d(（]/.test(pt)) return;
        if (_TRAIL_X_RE.test(pt)) return;   // 「x 2」「× 3台」は数量なので備考に回さない
        const n = pt.replace(/^[\s\/／:：,，、]+|[\s\/／:：,，、]+$/g, '').replace(/\s+/g, ' ').trim();
        if (!n) return;
        perNote = perNote ? perNote + ' / ' + n : n;
        body = body.slice(0, main.end) + ' '.repeat(body.length - main.end);
      };
      let sm = pre.match(_PRE_SIZE_RE), pm;
      const sk = sm || pre.match(_PRE_SIZE_TK_RE);   // 「40' DC/TK」も、下の「Per Container」が続く形のときだけサイズとして読む
      // 「THC 20DC JPY 45,000 Per Container / 注記」：金額の直前にサイズがあり、金額のあとが「Per ○○（英字の語）[/ 注記]」だけのときは、
      //  サイズを単位にして、「Per ○○」（Container・Unit などサイズと同じ意味の語は捨てる）と「/」の後ろは品名に残さず備考へ
      if (sm && pre.slice(0, sm.index).trim() && (pm = post.match(/^\s+per\s+([A-Za-z][A-Za-z.]{1,15})(?![A-Za-z0-9'’])\s*\.?\s*(?:\/\s*(.*\S))?\s*$/i))) {
        const i0 = sm.index + sm[0].indexOf(sm[1]);
        preUnit = sm[1].replace(/\s+/g, '').replace(/’/g, "'");
        perNote = [/^(?:containers?|cntrs?|ctrs?|units?|box(?:es)?|vans?)$/i.test(pm[1]) ? '' : 'Per ' + pm[1], (pm[2] || '').trim()].filter(Boolean).join(' / ');
        body = body.slice(0, i0) + ' '.repeat(sm[1].length) + body.slice(i0 + sm[1].length, main.end) + ' '.repeat(post.length);
      }
      // 「Low Sulfur Charge 40' DC USD 60 USWC, LR, Per Container, 2026/12/1-12/31」：金額の直前にサイズがあり、
      //  後ろの文の中の「Per Container」（コンテナと同じ意味の語）が単位の代わりのときは、サイズを単位にして後ろの文は備考へ
      else if (sk && toks.length === 1 && pre.slice(0, sk.index).trim() && !/^\s*[\d(（\/／]/.test(post)
        && (pm = post.match(/(?:^|[\s,，、;；])per\s+(containers?|cntrs?|ctrs?|units?|vans?)(?![A-Za-z0-9])/i)) && !_PAREN_UNIT_RE.test(post)) {
        const i0 = sk.index + sk[0].indexOf(sk[1]);
        preUnit = sk[1].replace(/\s+/g, '').replace(/’/g, "'");
        body = body.slice(0, i0) + ' '.repeat(sk[1].length) + body.slice(i0 + sk[1].length);
        takePost();
        perNote = perNote.replace(/(?:^|\s*[,，、;；]\s*)per\s+(?:containers?|cntrs?|ctrs?|units?|vans?)(?![A-Za-z0-9])\s*/i, m => /^[\s,，、;；]/.test(m) ? ', ' : '')
          .replace(/^[\s,，、;；]+|[\s,，、;；]+$/g, '').replace(/\s*,\s*,\s*/g, ', ');
      }
      else if (sm && !_PER_RE.test(post) && !_PAREN_UNIT_RE.test(post) && pre.slice(0, sm.index).trim()) {
        const i0 = sm.index + sm[0].indexOf(sm[1]);
        preUnit = sm[1].replace(/\s+/g, '').replace(/’/g, "'");
        body = body.slice(0, i0) + ' '.repeat(sm[1].length) + body.slice(i0 + sm[1].length);
        if (!_POST_WORD_UNIT_RE.test(post)) takePost();
      }
      else if (!sm && (sm = pre.match(_PRE_SIZE_DIR_RE)) && pre.slice(0, sm.index).trim()) {
        const i0 = sm.index + sm[0].indexOf(sm[1]), len = sm[1].length + sm[2].length;
        preUnit = sm[1].replace(/\s+/g, '').replace(/’/g, "'");
        perNote = 'per direction';
        body = body.slice(0, i0) + ' '.repeat(len) + body.slice(i0 + len);
        takePost();
      }
      else if (!sm && (sm = pre.match(_PRE_SIZE2_RE)) && !_PER_RE.test(post) && !_PAREN_UNIT_RE.test(post) && pre.slice(0, sm.index).trim()) {
        const i0 = sm.index + sm[0].indexOf(sm[1]);
        const ty = [_sizeType(sm[3]), sm[4] && _sizeType(sm[4])].filter((v, i, a) => v && a.indexOf(v) === i);
        preUnit = sm[2] + "'" + ty.join('/');
        body = body.slice(0, i0) + (sm[5] ? '(DG)' + ' '.repeat(sm[1].length - 4) : ' '.repeat(sm[1].length)) + body.slice(i0 + sm[1].length);
        takePost();
      }
      // 金額の直前の「TEU」「FEU」（「EBS TEU USD 120」）も単位にする（品名が残るときだけ）
      else if (!_PER_RE.test(post) && !_PAREN_UNIT_RE.test(post) && (sm = pre.match(_PRE_WORD_UNIT_RE)) && pre.slice(0, sm.index).trim()) {
        const i0 = sm.index + sm[0].indexOf(sm[1]);
        preUnit = sm[1].toUpperCase();
        body = body.slice(0, i0) + ' '.repeat(sm[1].length) + body.slice(i0 + sm[1].length);
      }
      // 金額の直前に単位の語だけがある（表の「単位」の列を貼った）行も、その語を単位にする（品名が残るときだけ）
      else if (!_PER_RE.test(post) && !_PAREN_UNIT_RE.test(post) && !_POST_WORD_UNIT_RE.test(post) && (sm = pre.match(_PRE_UNITCOL2_RE) || pre.match(_PRE_UNITCOL_RE))
        && /[A-Za-z぀-ヿ一-鿿]/.test(pre.slice(0, sm.index))
        && !/(?:^|\s)(?:for|of|by|to|per|[\d.,]+)$/i.test(pre.slice(0, sm.index).trim())
        && (!_UNITCOL_WEAK_RE.test(sm[1]) || pre.slice(0, sm.index).trim().split(/\s+/).length >= 2)) {
        const i0 = sm.index + sm[0].indexOf(sm[1]);
        preUnit = sm[1].replace(/\s+/g, '');
        body = body.slice(0, i0) + ' '.repeat(sm[1].length) + body.slice(i0 + sm[1].length);
        takePost();
      }
      // 「Seal Fee Per Pieces JPY 2,000」：金額の直前の「Per ○○」（○○は英字の語・B/L）も単位にする（品名が残るときだけ・後ろの文は備考へ）
      //  単位の一覧にある語は、その前に別の「per ○○」（「per CBM per day」）が無いときだけ
      else if (!_PER_RE.test(post) && !_PAREN_UNIT_RE.test(post) && (sm = pre.match(/(?:^|\s)(per\s+(B\/L|[A-Za-z]{2,15}))\s*$/i))
        && /[A-Za-z぀-ヿ一-鿿]/.test(pre.slice(0, sm.index)) && (!new RegExp('^' + _UNIT_SRC + '$', 'i').test(sm[2]) || !_PER_RE.test(pre.slice(0, sm.index)))) {
        const i0 = sm.index + sm[0].indexOf(sm[1]);
        preUnit = sm[2];
        body = body.slice(0, i0) + ' '.repeat(sm[1].length) + body.slice(i0 + sm[1].length);
        takePost();
      }
      // 「検品料1台あたり 7,000- 写真撮影のみ」：金額の直前が「N台あたり」で、後ろに文が続くときは備考へ
      else if (/\d\s*(?:台|個|本|枚)(?:あたり|当たり)\s*$/.test(pre)) takePost();
      // 金額の直後に「/」なしで単位だけが続く行末（「O.FRT : USD 25 w/m」）も単位にする
      else if ((sm = post.match(_POST_WORD_UNIT_RE)) && pre.trim()) {
        const i0 = main.end + sm[0].indexOf(sm[1]);
        preUnit = sm[1].toUpperCase();
        body = body.slice(0, i0) + ' '.repeat(sm[1].length) + body.slice(i0 + sm[1].length);
      }
    }
    // 金額の直後の「-」（7,000- のような円の書き方）も一緒に取り除く
    cut.forEach(c => { const dm = body.slice(c[1]).match(/^[-－ー—]+(?=\s|$)/); if (dm) c[1] += dm[0].length; });
    let rest = body;
    cut.sort((a, b) => b[0] - a[0]).forEach(([a, b]) => { rest = rest.slice(0, a) + ' ' + rest.slice(b); });

    let qty = null, unit = preUnit, perUnit = !!preUnit, m;
    if ((m = rest.match(_LEAD_X_RE))) { qty = _num(m[1]); unit = m[2]; rest = rest.slice(m[0].length); perUnit = true; }
    else if ((m = rest.match(_TRAIL_X_RE))) { qty = _num(m[1]); if (m[2]) unit = m[2]; rest = rest.slice(0, m.index); perUnit = true; }
    if (!preUnit && ((m = rest.match(_PER_RE)) || (m = rest.match(_PAREN_UNIT_RE)))) {
      if (!unit) unit = m[1];
      rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length);
      perUnit = true;
      // 「/M3/期」「/CBM/月」のように、続けて期間の単位が付くときはつなげる（保管料など）
      const pm = rest.match(_PERIOD_RE);
      if (pm && unit === m[1]) { unit = unit + '/' + pm[1]; rest = rest.slice(0, pm.index) + ' ' + rest.slice(pm.index + pm[0].length); }
      // 「/20'/40'HQ」のように単位が「/」で続くときは 1 つの単位としてつなぐ（2 つ目が品名に残らないように）
      else if (unit === m[1]) {
        const um = rest.slice(m.index).match(new RegExp('^\\s*\\/\\s*(' + _UNIT_SRC + ')' + _UNIT_END, 'i'));
        if (um) { unit = unit + '/' + um[1]; rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + um[0].length); }
      }
      unit = unit.replace(/’/g, "'");
    } else if (!unit && (m = rest.match(_CNTR_TAIL_RE))) {
      unit = m[1]; rest = rest.slice(0, m.index); perUnit = true;
    }

    if (minNote) rest = rest.replace(/\b(or|または)\b/gi, ' ');
    let name = rest.replace(/[（(]\s*[）)]/g, ' ');
    if (!/[（(]/.test(name)) name = name.replace(/[)）]\s*$/, '');
    name = name.replace(/\s+/g, ' ').replace(/^[\s:：/／,，、\-–]+|[\s:：/／,，、\-–×.。]+$/g, '').trim();
    // 行頭の番号「1. 」「(2) 」「3）」は品名にしない（品名が空になるときは残す）
    const nn0 = name.replace(/^[（(]?\d{1,2}[.)）](?!\d)\s*/, '').trim();
    if (nn0 && nn0 !== name && /[A-Za-z぀-ヿ一-鿿]/.test(nn0)) name = nn0;

    // 金額のあとに続いた括弧書き（「待機料 : ¥3,000/時間（FREE 1時間）」）は、品名に残さず備考へ
    let parenNote = '';
    { const pm2 = name.match(/^(.+?\S)\s*[:：]\s*[（(]([^（）()]+)[）)]$/); if (pm2) { name = pm2[1].trim(); parenNote = pm2[2].trim(); } }
    if (perNote) parenNote = parenNote ? parenNote + ' / ' + perNote : perNote;

    // 「検品料1台あたり」のように「N台あたり」が品名に混ざるときは、単位（台など）として取り出す（品名が空になるときは残す）
    if (!unit && (m = name.match(/(\d+)\s*(台|個|本|枚)(?:あたり|当たり)(?=\s|$)/))) {
      const nn = (name.slice(0, m.index) + ' ' + name.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
      if (nn) { unit = m[2]; name = nn; perUnit = true; }
    }

    // 「検品料1台あたり」のように「N台あたり」が品名に混ざるときは、単位（台など）として取り出す（品名が空になるときは残す）
    if (!unit && (m = name.match(/(\d+)\s*(台|個|本|枚)(?:あたり|当たり)(?=\s|$)/))) {
      const nn = (name.slice(0, m.index) + ' ' + name.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
      if (nn) { unit = m[2]; name = nn; perUnit = true; }
    }

    if (!perUnit) {   // 従来の読み方：「品名 数量 単位 … 金額（合計）」
      const qm = name.match(/\s([\d.,]+)\s*(R\/T|RT|CBM|M3|KGS?|CNTR|B\/L|BL|SHPT|VAN|件|台|本|枚|式|梱|才|20'?\S*|40'?\S*)$/i);
      if (qm) { qty = _num(qm[1]) ?? 1; unit = qm[2]; name = name.slice(0, qm.index).trim(); }
    }
    const div = (perUnit || popts.qtyAsUnit) ? 1 : (qty || 1);   // 数量付きの金額を単価として書くサブコン（qtyAsUnit）は割らない
    return {
      name, qty: qty ?? 1, unit, ccy: main.ccy,
      price: main.v / div, priceHi: main.hi != null ? main.hi / div : null, minNote, parenNote,
    };
  }


  // 通貨の書かれていない行の「金額らしい数字」の前に、既定の通貨を補う（見つからなければ null）。
  //  日付（2026/11/20）・電話・住所（2-11-5）・「3日」「5階」・数量（10 未満）・「× 2」は金額にしない。品名（文字 2 つ以上）が先にある行だけ
  function _injectCcy(body, ccy) {
    const re = /\d[\d,]*(?:\.\d+)?/g;
    let m;
    while ((m = re.exec(body))) {
      const before = body.slice(0, m.index), after = body.slice(m.index + m[0].length);
      const v = _num(m[0]);
      if (v == null || v < 10) continue;
      if (before && !/[\s:：=]$/.test(before) && !/\d\s*(?:台|個|本|枚|件|点|DAY|days?)$/i.test(before)) continue;
      if (/[×xX]\s*$/.test(before) || /(?:^|\s)(?:per|@)\s*$/i.test(before) || /\/\s*$/.test(before)) continue;
      // 「7,000-」「55,000－」の末尾のハイフンは円の金額の書き方（数字が続く「40-45」・「03-1234」は除く）
      const yenDash = /^[-－ー—]+(?:\s|$|[^\d\-－])/.test(after);
      if (!yenDash && /^[A-Za-z0-9\/\-:.'’%％月日年時分号階F]/.test(after)) continue;
      // 「1台55,000-」のように、数量＋助数詞の直後の金額も読む
      const afterCounter = /\d\s*(?:台|個|本|枚|件|点|DAY|days?)$/i.test(before) && yenDash;
      if (afterCounter) return before + ' ' + ccy + ' ' + m[0] + after;
      if ((before.match(/[A-Za-z぀-ヿ一-鿿]/g) || []).length < 2) continue;
      return before + ccy + ' ' + m[0] + after;
    }
    return null;
  }

  // ---- 表（タブ区切り／「|」区切り）の読み取り ----
  const _ROLE_TESTS = [
    ['ccy',    /^(通貨|currency|ccy|cur\.?)$/i],
    ['qty',    /数量|^q'?ty|quantity|^数$/i],
    ['price',  /単価|unit\s*price|^rate|price|料金/i],
    ['amount', /金額|amount|total|合計|^計$/i],
    ['unit',   /^(単位|unit|uom)$/i],
    ['note',   /備考|note|remark|comment|摘要/i],
    ['name',   /項目|品名|品目|内訳|費目|名称|item|description|charge|particular|^name$/i],
  ];
  function _splitCells(t) {
    const s = _fw(t);
    if (/\t/.test(s)) return s.split('\t').map(c => c.trim());
    return s.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(c => c.trim());
  }
  function _tableHeader(cells) {
    if (cells.some(c => _findMoneyAll(c).length)) return null;
    const cols = {};
    cells.forEach((c, i) => {
      if (!c) return;
      const r = _ROLE_TESTS.find(([k, re]) => cols[k] == null && re.test(c));
      if (r) cols[r[0]] = i;
    });
    const n = Object.keys(cols).length;
    if (n < 2 || !(cols.name != null || cols.price != null || cols.amount != null)) return null;
    cols._hdr = cells;
    return cols;
  }
  // 見出しの文字に通貨コードがあれば拾う（例：「Unit Price (USD)」「単価（JPY）」）
  function _ccyInText(s) {
    const m = String(s || '').match(new RegExp('\\b(' + _CCY_ALL + ')\\b', 'i'));
    return m ? (m[1].toUpperCase() === 'RMB' ? 'CNY' : m[1].toUpperCase()) : '';
  }
  // 表の単位のセルの「PER CNTR」「per BL」は「PER」を外す（「PERIOD」などの語は変えない）
  //  セルがサイズ＋種類だけ（「40' DC」「20 FT DRY/HQ」）なら「40'GP」「20'GP/HC」にそろえる（金額の直前のサイズと同じ読み方）
  const _TBL_SIZE_RE = /^(20|40|45)\s*(?:['’‘]|FT)\s*(DRY|DV|DC|GP|HC|HQ)(?:\s*(?:,|&|\/)\s*(DRY|DV|DC|GP|HC|HQ))?(?:\s*[(（]\s*NON[\s-]?DG\s*[)）])?$/i;
  const _tblUnit = c => {
    const u = String(c || '').replace(/^per\s+(?=\S)/i, '').trim(), m = u.match(_TBL_SIZE_RE);
    if (!m) return u;
    return m[1] + "'" + [_sizeType(m[2]), m[3] && _sizeType(m[3])].filter((v, i, a) => v && a.indexOf(v) === i).join('/');
  };
  // 見出しの無い「|」区切りの行で、通貨だけのセルのすぐ右が数字だけのセル（「品名 | JPY | 5,900 | 葉」）＝その 2 つを「JPY 5,900」の 1 セルにまとめる。
  //  通貨のセルがちょうど 1 つのときだけ。金額の右にまだ数字があるときは「数量×単価＝金額」が合うものだけ（合わなければ意味が分からないのでまとめない）
  function _joinCcyCell(cells) {
    const num = c => /^[\d,]+(?:\.\d+)?$/.test(c || '') ? _num(c) : null, isCcy = new RegExp('^(?:' + _CCY_ALL + ')$', 'i');
    if (cells.some(c => _findMoneyAll(c).length)) return cells;
    const at = cells.map((c, i) => isCcy.test(c) ? i : -1).filter(i => i >= 0), i = at[0];
    if (at.length !== 1 || i < 1 || num(cells[i + 1]) == null) return cells;
    const qty = cells.slice(0, i).map(num).filter(v => v != null), rest = cells.slice(i + 2).map(num).filter(v => v != null);
    if (qty.length > 1 || rest.length > 1 || (rest.length && Math.abs((qty.length ? qty[0] : 1) * num(cells[i + 1]) - rest[0]) >= 1)) return cells;
    return [cells[0].replace(/^\*\s*(?=\S)/, ''), ...cells.slice(1, i), cells[i].toUpperCase() + ' ' + cells[i + 1], ...cells.slice(i + 2).filter(c => num(c) == null)];
  }
  function _tableRow(cells, cols) {
    const plain = s => /^[\d,]+(?:\.\d+)?$/.test(s) ? _num(s) : null;
    let name = '', qty = null, unit = '', note = '', price = null, ccy = '', amt = null;
    let actual = false, cond = false, pct = null, pctOf = '';
    if (cols) {
      const c = k => cols[k] != null ? (cells[cols[k]] || '') : '';
      name = c('name'); unit = _tblUnit(c('unit')); note = c('note'); qty = plain(c('qty'));
      const pc = _pctOf(c('price')) || _pctOf(c('amount'));   // 「5%」「0.3% of CIF value」＝率で決まる行（金額より先に見る）
      const pm = pc ? null : _findMoneyAll(c('price'))[0], am = pc ? null : _findMoneyAll(c('amount'))[0];
      ccy = (pm && pm.ccy) || (am && am.ccy) || c('ccy').toUpperCase() || _ccyInText(cols._hdr[cols.price]) || _ccyInText(cols._hdr[cols.amount]);
      if (pc) { pct = pc.pct; pctOf = pc.of; }
      else {
        price = pm ? pm.v : plain(c('price'));
        amt = am ? am.v : plain(c('amount'));
        if (price == null && amt != null) price = amt / (qty || 1);
      }
      cond = _COND_RE.test(name) || _COND_RE.test(c('price')) || _COND_RE.test(c('amount')) || _COND_RE.test(note);
      if (price == null && pct == null) actual = _ATCOST_RE.test(c('price')) || _ATCOST_RE.test(c('amount')) || _ATCOST_RE.test(note) || cond;   // 金額も率も無い「必要時」の行は実費として残す
      if (cond) name = name.replace(_COND_RE, ' ').replace(/[（(]\s*[)）]/g, ' ').replace(/\s+/g, ' ').trim() || name;
      if (actual && price == null) {
        name = name.replace(_ATCOST_PAREN_RE, ' ').replace(_ATCOST_RE, ' ').replace(/\s+/g, ' ').trim() || name;
        note = note.replace(_ATCOST_RE, ' ').replace(/\s+/g, ' ').trim();
      }
      if (cond) note = note.replace(_COND_RE, ' ').replace(/^[\s・,、/]+|[\s・,、/]+$/g, '').replace(/\s+/g, ' ').trim();
    } else {
      const moneyCells = [], numCells = [];
      cells.forEach(c => {
        if (!c) return;
        const mm = _findMoneyAll(c)[0];
        if (mm) moneyCells.push(mm);
        else if (plain(c) != null && !name) numCells.push(plain(c));
        else if (plain(c) != null) numCells.push(plain(c));
        else if (!name) name = c;
        else if (!unit && _tblUnit(c).length <= 8) unit = _tblUnit(c);
        else if (!note) note = c;
      });
      if (!moneyCells.length) return null;
      price = moneyCells[0].v; ccy = moneyCells[0].ccy;
      if (numCells.length) qty = numCells[0];
    }
    const dm = String(unit).match(_PRE_SIZE_DIR_RE);   // 単位のセルが「40’/direction」
    if (dm) { unit = dm[1].replace(/\s+/g, '').replace(/’/g, "'"); note = 'per direction' + (note ? ' / ' + note : ''); }
    name = String(name || '').trim().replace(/^[・･●○]\s*(?=\S)/, '');   // 品名の先頭の箇条書きの印は外す
    if (!name || (price == null && !actual && pct == null)) return null;
    return { name, qty: qty ?? 1, unit, ccy: ccy || 'JPY', price, note, _noCcy: !ccy && price != null, actual, cond, pct, pctOf };
  }
  // 金額の代わりに言葉・率が書いてある表の行（2026-12）：実費／必要時（都度）／％
  const _ATCOST_RE = /(?:^|[\s:：(（])(?:実費|at\s*cost|as\s+(?:actual|per\s+actual)|at\s+actual(?:\s+cost)?)(?=$|[\s.。)）,、])/i;
  const _ATCOST_PAREN_RE = /[（(]\s*(?:実費|at\s*cost|as\s+(?:actual|per\s+actual)|at\s+actual(?:\s+cost)?)\s*[)）]/i;   // 品名の「(実費)」は括弧ごと外す
  const _COND_RE = /[（(]?\s*(?:発生時\/?必要時のみ|必要時のみ|発生時のみ|必要時|発生時|都度|if\s+(?:required|any|necessary|applicable|needed)|as\s+(?:required|needed|necessary)|when\s+(?:required|applicable|necessary)|where\s+applicable)\s*[)）]?/i;
  function _pctOf(s) {
    const t = _fw(String(s || '')).trim();
    const m = t.match(/^(?:[A-Za-z]{3}\s*)?(\d+(?:\.\d+)?)\s*[%％](?:\s*(?:of|on|×|x)\s*(.+))?$/i);
    if (!m) return null;
    const pct = Number(m[1]);
    if (!(pct > 0 && pct <= 100)) return null;
    return { pct, of: (m[2] || '').trim() };
  }

  // 課税・非課税の判定（本文の語から）。戻り値 'on'＝課税／'off'＝非課税／null＝判定できない。
  //  非課税：非課税・免税・不課税・課税対象外
  //  課税  ：[課税]・（課税）・課税対象・空白で区切られた「課税」・税別・消費税別・別途消費税
  // 「課税価格」「保税」など別の語の一部は拾わない。非課税の語を優先する。
  const _TAX_OFF_RE = /非課税|免税|不課税|課税対象外/;
  const _TAX_ON_RE  = /課税対象|[［\[（(]\s*課税\s*[］\]）)]|(^|[\s　])課税(?=[\s　]|$)|税別|消費税別|別途消費税/;
  function _taxOf(text) {
    const t = String(text || '');
    if (_TAX_OFF_RE.test(t)) return 'off';
    if (_TAX_ON_RE.test(t)) return 'on';
    return null;
  }
  // 品名に混ざった課税区分の目印（括弧書き・空白区切りの語）を取り除く
  const _TAX_PAREN_RE = /[［\[（(]\s*(非課税|免税|不課税|課税対象外|課税対象|課税|税別|消費税別|別途消費税)\s*[］\]）)]/g;
  const _TAX_BARE_RE  = /(^|[\s　])(非課税|免税|不課税|課税対象外|課税対象|課税|税別|消費税別)(?=[\s　]|$)/g;
  function _stripTaxMarks(body) {
    return body.replace(_TAX_PAREN_RE, ' ').replace(_TAX_BARE_RE, ' ');
  }

  function inferCat(name) {
    for (const h of CAT_HINTS) if (h.re.test(name)) return h.cat;
    return '';
  }

  // 振込先の行（銀行名＋預金の種類＋口座番号）。口座番号を金額として読まないために使う
  const _BANK_RE = /(?:銀行|信用金庫|信金|信用組合|信組|農協|労働金庫).*(?:普通|当座|貯蓄)(?:預金|口座)?\s*(?:No\.?|番号)?\s*[:：]?\s*\d{6,8}(?!\d|[,.]\d)/i;
  // 日付の言葉（休業・ETD・〜まで・締め など）がある行で、日付と日数を除くと 2 桁以上の数字が残らない行（金額の読み落としではない）
  function _dateOnlyLine(s) {
    if (!/休業|休み|営業|まで|締|回収|払い?|ETD|ETA|CUT/i.test(s)) return false;
    const rest = s.replace(/(^|[^\d\/.,])(?:1[0-2]|0?[1-9])\s?(?:\/|月)\s?(?:3[01]|[12]\d|0?[1-9])日?(?![\d\/.,])/g, '$1 ')
      .replace(/(^|[^\d\/.,])(?:3[01]|[12]\d|0?[1-9])\s?日(?=締|回収|払|まで)/g, '$1 ');
    return rest !== s && !/\d{2,}/.test(rest);
  }

  // B/L 番号と、都道府県から始まる住所の番地を外した文（この 2 つの数字は金額の読み落としではない）
  function _dropRefNums(s) {
    return s.replace(/(\bB\/L\s*(?:No\.?)?\s*[:：]\s*)[A-Z]{3,}[A-Z0-9]*\d{6,}(?![\w,.])/gi, '$1')
      .replace(/([都道府県][^\d\s]{1,20}?)\d{1,3}-\d{1,3}-\d{1,3}(?![\d\-,.])/g, '$1');
  }
  // 重量・容積（単位つき）と航海番号を外した文（どれも金額ではない）。請求書の PDF の見出しの行を、既定の通貨の金額として読まないために使う
  const _MEAS_RE = /(?:G\/W|N\/W|総重量|重量|容積|MEASUREMENT)\s*(?:[（(]\s*(?:KGS?|M3|M³|CBM)\s*[）)]\s*[:：]?\s*\d[\d,]*(?:\.\d+)?(?![\d,.])|[:：]?\s*\d[\d,]*(?:\.\d+)?\s*(?:KGS?|M3|M³|CBM)(?![A-Za-z\d以超未\/]))/gi;
  const _VOY_RE = /\bVOY(?:AGE)?\b\.?\s*(?:NO\.?)?\s*[:：]?\s*\d{2,4}[A-Z]?(?![\w,.])/gi;
  function _dropMeasures(s) { return s.replace(_MEAS_RE, ' ').replace(_VOY_RE, ' '); }
  // PDF の表の見出しと小計が 1 行につながった行（「… 通貨 レート 免税他 小計 123,456」）
  const _HEAD_SUBTOTAL_RE = /通貨\s*レート.*小計\s*[:：]?\s*[¥￥]?\s*[\d,]+$/;
  // 「[品名] USD 1,100 / 2,200 per 20'/40'」＝金額 2 つとサイズ 2 つの組。サイズごとの 2 行の文に分ける（組になっていなければ null）
  const _PAIR_SIZE = "(?:20|40|45)\\s?['’]\\s?(?:GP|HC|HQ|DC|DV)?";
  const _PAIR_RE = new RegExp("^(.*?)((?<![A-Za-z])(?:" + _CCY_ALL + ")|US\\$|[¥￥$€£])\\s?([\\d,]+(?:\\.\\d+)?)\\s*\\/\\s*([\\d,]+(?:\\.\\d+)?)\\s*(?:\\s|\\/|\\()\\s*(?:per\\s+)?(" + _PAIR_SIZE + ")\\s*\\/\\s*(" + _PAIR_SIZE + ")\\s*\\)?$", 'i');
  function _splitPair(body) {
    const m = body.match(_PAIR_RE);
    if (!m || _findMoneyAll(m[1]).length) return null;
    const sz = v => v.replace(/\s+/g, '').replace(/’/g, "'").toUpperCase(), a = sz(m[5]), b = sz(m[6]);
    if (a === b) return null;
    return { name: m[1].replace(/[\s:：]+$/, '').trim(), money: [m[2] + ' ' + m[3] + ' /' + a, m[2] + ' ' + m[4] + ' /' + b] };
  }

  // ====== 本文パーサー ======
  // 戻り値：{ fields: {customer, ref, validUntil}, entries: [{_kind:'group'|'item', ...}] }
  function parseQuoteEmail(text, opts) {
    opts = opts || {};
    const defCcy = CCY_LIST.includes(String(opts.defaultCcy || '').toUpperCase()) ? String(opts.defaultCcy).toUpperCase() : '';
    // PDF から取り出した文は、漢字が部首の文字（⾒ U+2F92・⼩・⽇ など）で届くことがある。普通の漢字にそろえる（部首の範囲の文字だけ・ほかは変えない）
    const lines = String(text || '').replace(/[\u2F00-\u2FD5]/g, c => c.normalize('NFKC'))
      // コンテナのサイズの後ろの「‘」（U+2018・20‘）は「’」として読む／金額の直前の「40'DC(HQ)」は DC と HQ の両方＝「40'DC,HQ」（→ 40'GP/HC）
      .replace(/(^|[^\d])(20|40|45)\s?\u2018/g, '$1$2\u2019')
      .replace(/(^|[^\d])(20|40|45)\s*(['\u2019])\s*(DC|DV|DRY|GP)\s*\(\s*(HQ|HC)\s*\)(?=\s+(?:[¥￥$€£\d]|[A-Za-z]{3}\s?[\d,]))/gi, '$1$2$3DC,HQ')
      .replace(/\r\n?/g, '\n').split('\n');
    const fields = {};
    const entries = [];
    let inScope = false;   // 【作業範囲】以降は明細抽出しない
    // リマーク候補：{ text, itemIdx }（itemIdx＝付ける明細の番号（明細だけ数えた 0 始まり）。null＝全体リマーク）
    //  ・【リマーク】（【備考】【注記】）の見出し以降の行（次の【見出し】か罫線まで）＝全体リマーク（「品名：注記」なら該当の明細へ）
    //  ・行頭が「※」の行＝直前の行が明細ならその明細へ、そうでなければ全体リマーク
    //  ・行末の「※備考」は従来どおり、その明細行の備考（remarks には入れない）
    const remarks = [];
    const unread = [];   // 金額らしい数字を含むのに明細にできなかった行（画面で見せる）
    let inRemarks = false;
    let itemCount = 0;
    let lastItemIdx = -1;   // 直前の行が明細だったとき、その明細の番号
    let curLn = -1;    // いま読んでいる行の番号（0 始まり。確認画面で、左の元のメールのその行に色を付ける）
    let curSrc = '';   // いま読んでいる行の文（明細に元の行として持たせる＝確認画面の評価・ルールの「形」に使う）
    const pushItem = o => { if (!o.src) o.src = curSrc; if (o.ln == null) o.ln = curLn; entries.push(o); lastItemIdx = itemCount; itemCount++; };
    const _AUTO_NOTE_RE = /為替レートにより請求金額が変動|外貨建ての項目は記載の通貨でのご請求|外貨建ての原価を基に円で算出|「〜」で幅を示した項目を含むため/;   // 本アプリが自動で付ける注記は、取り込まない
    // 結びのあいさつ（「よろしくお願いいたします」「以上…」「ご不明点…」など）。リマークにしない・リマークの見出しのブロックを終える（あとに続く署名も拾わない）
    const _CLOSING_RE = /^(以上|宜しく|よろしく|何卒|なにとぞ|今後とも|引き続き|ご査収|ご検討|ご確認の(?:程|ほど)|お手数|お忙しい|ご不明|ご質問|取り急ぎ|どうぞ|お世話に)/;
    const pushRemark = (raw, itemIdx) => {
      const text = String(raw || '').replace(/^[・･\-\*●○※\s　]+/, '').trim();
      if (!text || _AUTO_NOTE_RE.test(text) || _CLOSING_RE.test(text)) return;
      if (remarks.some(r => r.text === text && r.itemIdx === itemIdx)) return;
      remarks.push({ text, itemIdx: itemIdx == null ? null : itemIdx, ln: curLn });
    };

    // 冒頭の宛先（「〇〇 様 / 御中」）を顧客名として拾う
    for (let i = 0; i < Math.min(lines.length, 6); i++) {
      const t = lines[i].trim();
      if (!t) continue;
      const m = t.match(/^(.{1,40}?)[　\s]*(様|御中|殿)$/);
      if (m) { fields.customer = m[1].trim(); }
      break;
    }

    let tableCols = null;   // 表（タブ／| 区切り）の見出しから決めた列の役割。空行で解除
    let headLine = null;    // 直前の「金額の無い短い見出しの行」（次の行が「20' USD 150」のように品名の無い金額だけなら、その品名に使う）
    // コンテナのサイズの書き方（20' / 40’HQ / 40HC / 20F）。サイズの数字しか無い行は「読み取れなかった行」に出さない
    const _SIZE_ONLY_RE = /(?:^|[^\d])(?:20|40|45)\s*(?:['’]\s*(?:GP|HC|HQ|DC|DV|RF|RH|OT|FR|ST)?|(?:GP|HC|HQ|DC|DV|RF|RH|OT|FR|ST|F)(?![A-Za-z]))/gi;
    lines.forEach((raw, li) => {
      curLn = li;
      // メールの引用記号（「> 」）は外す（返信メールの引用部分に見積が入っていることが多い）
      const line = raw.replace(/^(?:[ \t]*>)+[ \t]?/, '').replace(/\s+$/, '');
      const t = line.trim();
      curSrc = t;
      const prevHead = headLine; headLine = null;
      if (!t) { lastItemIdx = -1; tableCols = null; return; }   // 空行をはさんだ「※」は、直前の明細の注記にしない（全体リマーク）
      const prevItem = lastItemIdx; lastItemIdx = -1;   // 明細の直後だけ「※…」をその明細の注記として扱う

      // ヘッダー項目
      let m = t.match(/^【見積番号】\s*(.+)$/);            if (m) { fields.ref = m[1].trim(); return; }
      m = t.match(/^【有効期限】\s*([\d/\-年月日\.]+)/);   if (m) { fields.validUntil = m[1].trim().replace(/\//g, '-').replace(/年|月/g, '-').replace(/日/, '').replace(/--/g, '-'); return; }
      m = t.match(/^【(?:全体)?(?:リマーク|備考|注記)】\s*(.*)$/);
      if (m) { inRemarks = true; inScope = false; if (m[1]) pushRemark(m[1], null); return; }
      if (/^【作業範囲】/.test(t)) { inScope = true; inRemarks = false; return; }
      if (/^【/.test(t)) { inScope = false; inRemarks = false; return; }
      if (inScope) return;
      if (inRemarks) {
        if (/^[─═―_\-=]{4,}/.test(t)) { inRemarks = false; return; }   // 罫線でブロックを終える
        if (_CLOSING_RE.test(t.replace(/^[・･\-\*●○※\s　]+/, ''))) { inRemarks = false; return; }   // 結びのあいさつでブロックを終える（署名を拾わない）
        pushRemark(t, null); return;
      }

      // グループ見出し 《…》
      m = t.match(/^《(.+)》$/);
      if (m) { entries.push({ _kind: 'group', label: m[1].trim() }); return; }

      // スキップ：罫線・サマリ・署名・注記
      if (/^[─═―_\-=]{4,}/.test(t)) return;
      if (/^(　)?(小計|課税対象小計|御見積額|消費税|仕入合計|売値合計|(?:税込|税抜|税別)(?:合計|総額|金額)?|(?:御|ご)?(?:見積|請求|支払い?)(?:合計|総額|金額)|合計|総合計|総額|ご?請求(合計|金額)|(grand\s*|sub\s*-?\s*)?total\b|ttl\b)/i.test(t)) return;
      if (/^※/.test(t)) { pushRemark(t, prevItem >= 0 ? prevItem : null); lastItemIdx = prevItem; return; }   // 続く「※」も同じ明細へ
      if (/^(■(?!.*[×＝])|TEL|FAX|Mail|E-?mail)/i.test(t)) return;
      // サマリの区間行（ラベル＋空白＋¥金額のみ）は明細と重複するためスキップ
      if (/^　.+\s{2,}[¥￥][\d,]+$/.test(line)) return;

      // 表（Excel／メール内の表を貼ったタブ区切り、または「|」区切り）。見出し行があれば列の役割を使う
      if (/\t/.test(t) || /^\|.*\|$/.test(t) || (t.match(/\|/g) || []).length >= 2) {   // 先頭・末尾に「|」が無い「A | B | C」の表も
        const cells = _splitCells(t);
        if (cells.length >= 2) {
          if (cells.every(c => /^:?-{2,}:?$/.test(c) || !c)) return;   // 「|---|---|」の区切り行
          const hdr = _tableHeader(cells);
          if (hdr) { tableCols = hdr; return; }
          const row = _tableRow(tableCols || /\t/.test(t) ? cells : _joinCcyCell(cells), tableCols);
          if (row) {
            const tx = _taxOf(row.name + ' ' + row.note);
            const nm = _stripTaxMarks(row.name).replace(/\s+/g, ' ').trim();
            pushItem({ _kind: 'item', conf: row._noCcy ? 'low' : 'mid', name: nm, qty: row.qty, unit: row.unit, ccy: row.ccy, price: row.price,
              taxed: tx === 'on', taxSrc: tx, cond: !!row.cond, ref: false, note: row.note,
              actual: !!row.actual, pct: row.pct, pctOf: row.pctOf || '' });
            return;
          }
        }
      }

      // 実費行（自形式）：・NAME …… 実費
      const isBullet = /^[・･\-\*●○]/.test(t);
      let body = _fw(t.replace(/^[・･\-\*●○]\s*/, ''));

      // 備考（※…）を分離
      let note = '';
      m = body.match(/※\s*(.+)$/);
      if (m) { note = m[1].trim(); body = body.slice(0, m.index).trim(); }

      // フラグ抽出
      // 課税／非課税：行の語（[課税]・課税対象・税別・非課税・免税 等）→ 無ければ備考の語から判定
      let tax = _taxOf(body);
      if (tax === null) tax = _taxOf(note);
      const taxed  = tax === 'on';
      const cond   = /（発生時\/必要時のみ）/.test(body);
      const refFlg = /（参考情報）/.test(body);
      body = _stripTaxMarks(body).replace(/（発生時\/必要時のみ）|（参考情報）/g, ' ').replace(/\s+/g, ' ').trim();

      // パターンA（自形式・高確度）：NAME  qty [unit] × price ＝ amount
      m = body.match(new RegExp(
        '^(.+?)\\s+([\\d,]+(?:\\.\\d+)?)\\s*([^\\s×xX]*)\\s*[×xX]\\s*(.+?)\\s*[＝=]\\s*(.+)$'
      ));
      if (m) {
        const price = parseMoney(m[4]);
        const amt   = parseMoney(m[5]);
        if (price || amt) {
          pushItem({
            _kind: 'item', conf: 'high',
            name: m[1].trim(), qty: _num(m[2]) ?? 1, unit: (m[3] || '').trim(),
            ccy: (price || amt).ccy, price: price ? price.v : (amt ? amt.v / (_num(m[2]) || 1) : null),
            taxed, taxSrc: tax, cond, ref: refFlg, note,
          });
          return;
        }
      }

      // パターンB（自形式・実費）
      // 「夜間高速費用実費」のように空白なしで続く短い行（行末が「費用／料金／料／代／費」＋「実費」のときだけ）も実費として読む
      if (/^[^。、,，]{1,30}(?:費用|料金|料|代|費)実費$/.test(body) && !_findMoneyAll(body).length) body = body.replace(/実費$/, ' 実費');
      const _ACT_RE = /(^|[\s:：])(?:実費|at\s+cost)(?=[\s.。]|$)[.。]?/i;   // 英語の「At cost」も実費
      // 表を 1 行に貼った「品名 数量 単位 通貨 実費 [注記]」は、数量・単位・通貨を分け、後ろの文は備考へ（数量・単位・通貨がそろっているときだけ）
      const am0 = body.match(new RegExp('^(.*\\S)\\s+(\\d+(?:\\.\\d+)?)\\s+(' + _UNIT_SRC + ')\\s+(' + _CCY_ALL + ')\\s+(?:実費|at\\s+cost)(?=[\\s.。]|$)[.。]?\\s*(.*)$', 'i'));
      if (am0 && /[A-Za-z぀-ヿ一-鿿]/.test(am0[1])) {
        const nm0 = am0[1].replace(_ATCOST_PAREN_RE, ' ').replace(/\s+/g, ' ').replace(/^[（(]?\d{1,2}[.)）](?!\d)\s*/, '').replace(/[\s:：]+$/, '').trim();
        if (nm0) {
          const cc0 = am0[4].toUpperCase();
          pushItem({ _kind: 'item', conf: 'high', name: nm0, qty: _num(am0[2]), unit: am0[3].replace(/\s+/g, '').replace(/’/g, "'"), ccy: cc0 === 'RMB' ? 'CNY' : cc0, price: null, actual: true,
            taxed, taxSrc: tax, cond, ref: refFlg, note: [am0[5].trim(), note].filter(Boolean).join(' / ') });
          return;
        }
      }
      if (_ACT_RE.test(body)) {   // 「諸掛り：実費」のようにコロンで区切った書き方も
        const nm2 = body.replace(_ACT_RE, ' ').replace(/\s+/g, ' ').replace(/[\s:：]+$/, '').replace(/^[（(]?\d{1,2}[.)）](?!\d)\s*/, '').trim();
        if (nm2) {
          pushItem({ _kind: 'item', conf: 'high', name: nm2, qty: '', unit: '', ccy: 'JPY', price: null, actual: true, taxed, taxSrc: tax, cond, ref: refFlg, note });
          return;
        }
      }

      // パターンC（一般自由文・低確度）：金額・単位（/20GP・per 40HC）・数量（× 3台）・範囲（〜）・Min を読み取る。
      //  「海上運賃 USD 1,200 + BAF USD 300 + THC ¥48,000」のように「 + 」でつないだ 1 行は、項目ごとに分ける
      if (_BANK_RE.test(body) && !_findMoneyAll(body).length) return;   // 振込先の口座番号は金額ではない
      if (_HEAD_SUBTOTAL_RE.test(body)) return;
      if (!_findMoneyAll(body).length) {   // 重量・容積・航海番号のほかに数字（2 桁以上）が無い行は金額ではない
        const rest = _dropMeasures(body);
        if (rest !== body && !/\d{2,}/.test(rest)) return;
      }
      let assumed = false;
      if (defCcy && !_findMoneyAll(body).length) {   // サブコンの既定の通貨があるときだけ、通貨の書かれていない数字も金額として読む
        const inj = _injectCcy(body, defCcy);
        if (inj) { body = inj; assumed = true; }
      }
      let segs = (_findMoneyAll(body).length >= 2 && /\s\+\s/.test(body)) ? body.split(/\s\+\s/) : [body];
      const pair = segs.length === 1 ? _splitPair(body) : null;
      if (pair && (pair.name || prevHead)) {   // 品名が無ければ直前の見出しの行を品名にする
        if (!pair.name && prevHead.uIdx >= 0 && unread[prevHead.uIdx] === prevHead.raw) unread.splice(prevHead.uIdx, 1);
        segs = pair.money.map(v => (pair.name || prevHead.text) + ' ' + v);
      }
      let produced = 0;
      segs.forEach((seg, si) => {
        const r = (!prevHead && _parseSizeRow(seg)) || _parseFreeSeg(seg, { qtyAsUnit: !!opts.qtyAsUnit });
        // 「OW (OVER WEIGHT / for 20' only)」の次の行が「20' USD 150」のように品名の無い金額だけなら、直前の見出しの行を品名にする
        if (r && r.price != null && segs.length === 1 && prevHead && !String(r.name || '').replace(_SIZE_ONLY_RE, '').trim()) {
          // 品名の位置に残ったサイズ（「20'」）は単位にする
          const sz = (r.name || '').replace(/\s+/g, '').replace(/’/g, "'");
          if (sz && !r.unit) r.unit = sz;
          r.name = prevHead.text;
          if (prevHead.uIdx >= 0 && unread[prevHead.uIdx] === prevHead.raw) unread.splice(prevHead.uIdx, 1);
        }
        if (!r || !r.name || r.price == null) return;
        if (!r.sizeRow && !/[A-Za-z぀-ヿ一-鿿]/.test(r.name)) return;   // 数字・記号だけの名前（日付・番号など）は項目にしない
        if (/^(以上|宜しく|よろしく|お願い|下記|毎度|拝啓|敬具)/.test(r.name)) return;
        produced++;
        pushItem({
          _kind: 'item', conf: (isBullet && !assumed) ? 'mid' : 'low',
          name: r.name, qty: r.qty, unit: r.unit, ccy: r.ccy, price: r.price, priceHi: r.priceHi, ccyAssumed: assumed,
          taxed, taxSrc: tax, cond, ref: refFlg,
          note: [si === segs.length - 1 ? note : '', r.parenNote, r.minNote].filter(Boolean).join(' / '),
        });
      });
      // 数字（2 桁以上）を含むのに読めなかった行を控える（日付・電話・住所らしい行は除く）
      let uIdx = -1;
      if (!produced && /\d{2,}/.test(_dropRefNums(body).replace(_SIZE_ONLY_RE, ' ')) && body.length <= 120 && !_dateOnlyLine(body)
          && !/\d{4}[\/\-.年]\s?\d{1,2}|\d{2,5}-\d{2,4}-\d{3,4}|\d{3}-\d{4}|〒|^(tel|fax|http)/i.test(body.trim())) { uIdx = unread.length; unread.push(t); }
      // 金額の無い短い見出しの行（文の終わりの句点・あいさつでない）は、次の行の品名の候補として控える
      if (!produced && !_findMoneyAll(body).length && /[A-Za-z぀-ヿ一-鿿]/.test(body) && (body.length <= 60 || (body.length <= 120 && /^POL\b.*\bPOD\b/i.test(body)))
          && !/[。．！？!?]$/.test(body) && !_CLOSING_RE.test(body)) {
        const hn = body.replace(/^[（(]?\d{1,2}[.)）](?!\d)\s*/, '').replace(/[\s:：]+$/, '').trim();
        if (hn) headLine = { text: hn, raw: t, uIdx };
      }
    });

    // 「品名：注記」の形のリマークは、その品名の明細へ付ける（品名は大文字小文字・空白の違いを無視して、含む・含まれるで照合）
    const items = entries.filter(e => e._kind === 'item');
    const nz = v => String(v || '').toLowerCase().replace(/[\s　]+/g, '');
    remarks.forEach(r => {
      if (r.itemIdx != null) return;
      const mm = r.text.match(/^[［\[【]?\s*(.{2,40}?)\s*[］\]】]?\s*[:：]\s*(.+)$/);
      if (!mm) return;
      const key = nz(mm[1]);
      if (key.length < 2) return;
      const idx = items.findIndex(it => { const n = nz(it.name); return n && (n === key || n.includes(key) || key.includes(n)); });
      if (idx >= 0) { r.itemIdx = idx; r.text = mm[2].trim(); }
    });

    return { fields, entries, remarks, unread };
  }

  // ====== レビュー UI ======
  let _parsed = null;   // { fields, entries }

  // ====== 🧠 サブコン別の読み取りルール（マスター詳細 details.importRules に保存＝チーム共有）======
  //  rules = { aliases: [{from, to, cat}], ccy: '既定の通貨', unit: '既定の単位', by, at }
  //  ・aliases：相手の呼び名（from）→ 自社の品名（to）・カテゴリ（cat・任意）。品名は大文字小文字・空白を無視して照合（完全一致、または 3 文字以上で含む）
  //  ・ccy：通貨の書かれていない数字も、この通貨の金額として読む（確度は「要確認」）
  //  ・unit：単位が読み取れなかった行の単位
  let _svCtx = null;   // { canon } サブコン見出しから開いたとき／{ canon: OQ_KEY, oq: true } 旧フォーマットの見積書から
  const _nzs = v => String(v || '').toLowerCase().replace(/[\s　]+/g, '');
  // 📄 旧フォーマットの見積書の読み取りルール（2026-12）：サブコンと同じ形のルールを、表 import_rule_sets（key='oldquote'）に 1 組だけ持つ
  const OQ_KEY = '旧フォーマット見積', OQ_ROW = 'oldquote';
  let _oqRules = null;   // 読み込んだ importRules（未読込は null）
  const _svName = () => (_svCtx && !_svCtx.oq ? _svCtx.canon : '');   // 行のサブコン欄に入れる名前（旧見積のときは入れない）
  async function eiLoadOqRules() {
    const c = typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null;
    if (!c) return _rulesOf(OQ_KEY);
    try {
      const { data, error } = await c.from('import_rule_sets').select('rules').eq('key', OQ_ROW).maybeSingle();
      if (!error) _oqRules = (data && data.rules) || {};
    } catch (e) { /* 表が無い・未ログインでも取込は動く */ }
    return _rulesOf(OQ_KEY);
  }
  function _rulesOf(canon) {
    const rec = (canon && canon !== OQ_KEY && typeof window.mdGet === 'function') ? window.mdGet('sv', canon) : null;
    const r = canon === OQ_KEY ? _oqRules : rec && rec.details && rec.details.importRules;
    // aliases の各要素は { from, to, cat, unit, n(使った回数), last(最後に使った日), by, at(登録日時) }。知らない項目もそのまま持ち回る
    return { aliases: Array.isArray(r && r.aliases) ? r.aliases.filter(a => a && a.from).map(a => Object.assign({}, a)) : [], ccy: (r && r.ccy) || '', unit: (r && r.unit) || '', qtyAsUnit: !!(r && r.qtyAsUnit), by: (r && r.by) || '', at: (r && r.at) || '',
      // 🚫 取り込まない行の形（ignore）／✅ 合っていると確認した行の形（ok）。形＝数字を 9 に伏せた行の文。{key, shape, n, last, by, at}
      ignore: _shapeList(r && r.ignore), ok: _shapeList(r && r.ok) };
  }
  function _shapeList(a) { return Array.isArray(a) ? a.filter(x => x && (x.key || x.shape)).map(x => Object.assign({}, x, { key: x.key || _nzs(x.shape) })) : []; }
  const _shapeKey = src => _nzs(eiMaskLine(src));   // 行の「形」（金額・数量が違っても同じ形になる）
  function _upsertShape(list, src) {
    const key = _shapeKey(src); if (!key) return false;
    if (list.some(x => x.key === key)) return false;
    list.push({ key, shape: eiMaskLine(src), n: 0 }); return true;
  }
  const _STALE_DAYS = 180;   // これだけ使われていない（登録後も使われていない）ルールは「古い」として整理の候補にする
  const _todayIso = () => new Date().toISOString().slice(0, 10);
  const _daysSince = iso => { const t = Date.parse(String(iso || '').slice(0, 10)); return isFinite(t) ? Math.floor((Date.now() - t) / 86400000) : null; };
  function _ruleIdleDays(a) { return _daysSince(a.last || a.at); }   // 最後に使った日（無ければ登録日）からの日数。日付が無いルールは null（古いとはみなさない）
  function _isStaleRule(a) { const d = _ruleIdleDays(a); return d != null && d >= _STALE_DAYS; }
  // 同じ呼び名のルールは 1 つにまとめ、使った回数・登録日は引き継ぐ（直しても履歴が消えない）
  function _upsertAlias(list, a) {
    const k = _nzs(a.from);
    const i = list.findIndex(x => _nzs(x.from) === k);
    if (i >= 0) { list[i] = Object.assign({}, list[i], a); return list; }
    list.push(Object.assign({ n: 0 }, a));
    return list;
  }
  async function _saveRules(canon, rules) {
    const oq = canon === OQ_KEY;
    if (!oq && (typeof window.mdGet !== 'function' || typeof window.mdSave !== 'function')) return false;
    const prev = oq ? {} : (window.mdGet('sv', canon) || {}).details || {};
    const me = (typeof window.cloudCurrentUser === 'function' && window.cloudCurrentUser()) || {};
    const now = new Date().toISOString();
    const aliases = (rules.aliases || []).map(a => Object.assign({}, a, { at: a.at || now, by: a.by || me.email || '' }));   // 登録日・登録者は最初の保存で記録
    const stamp = l => (l || []).map(a => Object.assign({}, a, { at: a.at || now, by: a.by || me.email || '' }));
    const next = Object.assign({}, prev, { importRules: { v: 2, aliases, ignore: stamp(rules.ignore), ok: stamp(rules.ok), ccy: rules.ccy || '', unit: rules.unit || '', qtyAsUnit: !!rules.qtyAsUnit, by: me.email || '', at: now } });
    if (oq) {   // 旧見積のルールは表 import_rule_sets へ（チーム共有）
      const c = typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null;
      if (!c) { if (window.quoteShowToast) quoteShowToast('⚠️ ログインしていないため、ルールを保存できませんでした', 'warn'); return false; }
      const was = _oqRules;
      _oqRules = next.importRules;   // 先に手元を新しくする（続けて保存される使った回数の記録が、古いルールで上書きしないように）
      try {
        const { error } = await c.from('import_rule_sets').upsert({ key: OQ_ROW, rules: next.importRules }, { onConflict: 'key' });
        if (error) { _oqRules = was; if (window.quoteShowToast) quoteShowToast('⚠️ ルールを保存できませんでした（' + (/42P01|does not exist|could not find/i.test(String(error.code || '') + ' ' + String(error.message || '')) ? '保存先の表がまだありません。管理者に SQL import-rule-sets.sql の実行を頼んでください' : (error.message || error.code || '')) + '）', 'warn', 8000); return false; }
        return true;
      } catch (e) { _oqRules = was; return false; }
    }
    return await window.mdSave('sv', canon, next);
  }
  // 解析結果（entries）へルールを当てる。当たった行は ruleHit（呼び名の置き換え）・unitFilled を立てる
  function _applyRules(parsed, rules) {
    if (!parsed || !rules) return parsed;
    const al = (rules.aliases || []).map(a => ({ k: _nzs(a.from), to: a.to || a.from, cat: a.cat || '', unit: a.unit || '' })).filter(a => a.k);
    const ign = new Set((rules.ignore || []).map(a => a.key || _nzs(a.shape)).filter(Boolean));
    const oks = new Set((rules.ok || []).map(a => a.key || _nzs(a.shape)).filter(Boolean));
    parsed.ignored = parsed.ignored || [];
    if (ign.size) {   // 🚫 取り込まない形の行は、明細からも「読めなかった行」からも外す（リマークの付け先の番号も詰める）
      const kept = [], idxMap = {}; let oi = -1, ni = 0;
      parsed.entries.forEach(e => {
        if (e._kind !== 'item') { kept.push(e); return; }
        oi++;
        const k = e.src ? _shapeKey(e.src) : '';
        if (k && ign.has(k)) { parsed.ignored.push({ src: e.src, key: k }); idxMap[oi] = -1; return; }
        idxMap[oi] = ni++; kept.push(e);
      });
      parsed.entries = kept;
      (parsed.remarks || []).forEach(r => { if (r.itemIdx != null) { const m = idxMap[r.itemIdx]; r.itemIdx = (m == null || m < 0) ? null : m; } });
      parsed.unread = (parsed.unread || []).filter(l => { const k = _shapeKey(l); if (ign.has(k)) { parsed.ignored.push({ src: l, key: k }); return false; } return true; });
    }
    parsed.entries.forEach(e => {
      if (e._kind !== 'item') return;
      if (oks.size && e.src) { const k = _shapeKey(e.src); if (oks.has(k)) { e.conf = 'high'; e.okHit = k; } }   // ✅ 確認済みの形は、確度を「高」にする
      const key = _nzs(e.name);
      let hit = al.find(a => a.k === key);
      if (!hit) hit = al.filter(a => a.k.length >= 3 && key.includes(a.k)).sort((x, y) => y.k.length - x.k.length)[0];
      if (hit) { e.origName = e.name; e.name = hit.to; e.ruleHit = true; e.ruleKey = hit.k; if (hit.cat) e.ruleCat = hit.cat; if (!e.unit && hit.unit) { e.unit = hit.unit; e.unitFilled = true; } }
      if (!e.unit && rules.unit) { e.unit = rules.unit; e.unitFilled = true; }
    });
    return parsed;
  }

  // ====== 📥 取り込みの入口（テキスト／PDF／荷姿を選ぶ） ======
  let _chooserCanon = '';
  function openImportChooser(canon) {
    canon = String(canon || '').trim();
    if (_isViewMode()) { if (window.quoteShowToast) quoteShowToast('🔒 閲覧モードです。「✏️ 編集」を押してから取り込んでください', 'warn'); return; }
    _chooserCanon = canon;
    const m = document.getElementById('importChooser'); if (!m) return;
    const sub = document.getElementById('icSub');
    if (sub) sub.textContent = canon ? '「' + canon + '」の明細グループに取り込みます（読み取りルールが自動で使われます）' : '取り込み方を選んでください';
    const pk = document.getElementById('icPacking'); if (pk) pk.hidden = !!canon;
    m.classList.add('open');
  }
  function closeImportChooser() { document.getElementById('importChooser')?.classList.remove('open'); }
  function icChoose(kind) {
    const canon = _chooserCanon;
    if (kind === 'pdf') { document.getElementById('icPdfFile')?.click(); return; }
    if (kind === 'aiocr') { closeImportChooser(); if (typeof window.aiOcrOpen === 'function') window.aiOcrOpen(canon); return; }   // 選択画面は、ファイルを選んだあとに閉じる
    closeImportChooser();
    if (kind === 'text') { if (canon) eiOpenForSubcon(canon); else openEmailImport(); }
    else if (kind === 'packing' && typeof window.openPackingImport === 'function') window.openPackingImport();
  }
  async function icPdfSelected(input) {
    const file = input && input.files && input.files[0];
    if (!file) return;
    try { await icPdfFile(file, false); } finally { input.value = ''; }
  }
  // PDF の文字を取り出して、メール取込の貼る欄に入れて解析する（選ぶボタン・ドラッグ&ドロップ共通）
  // inBox＝メール取込の画面に直接落としたとき（画面は開き直さない）
  async function icPdfFile(file, inBox) {
    if (!file) return;
    const canon = _chooserCanon;
    {
      const fn = window.pkiExtractPdfLines;
      const r = typeof fn === 'function' ? await fn(file) : { error: 'PDFの取り込み機能が読み込まれていません' };
      if (r.error) { if (window.quoteShowToast) quoteShowToast('⚠️ ' + r.error, 'warn', 7000); return; }
      if (!inBox) { closeImportChooser(); if (canon) eiOpenForSubcon(canon); else openEmailImport(); }
      const t = document.getElementById('eiText'); if (!t) return;
      // 表の列は Tab でつなぐ（表として読む解析にそのまま渡せる）
      t.value = r.lines.map(cells => cells.join('\t')).join('\n');
      _srcKind = 'pdf';
      eiParse();
      if (window.quoteShowToast) quoteShowToast('📄 PDFの文字を取り出して解析しました。内容を確認してから挿入してください（表の崩れは文字を直すか、AI整形用プロンプトをお使いください）', 'success', 6000);
    }
  }
  // ドラッグ&ドロップ（js/file-drop.js）：
  //   ① 取り込みの入口に落とす＝PDF は「PDFで取り込む」、画像は「画像を AI で読む」へ
  //   ② メール取込の「① 貼る」の画面に PDF を落とす＝文字を取り出して貼る欄に入れて解析
  (window.fileDropZones = window.fileDropZones || []).push({
    sel: '#importChooser.open', box: '.ic-box', kinds: ['pdf', 'image'], label: 'ここに PDF・画像を落とすと取り込みます',
    onFile: (f) => {
      if (window.fileDropKind && window.fileDropKind(f) === 'image') {
        const canon = _chooserCanon;
        if (typeof window.aiOcrOpen !== 'function') { if (window.quoteShowToast) quoteShowToast('⚠️ 画像の AI 読み取りの部品が読み込まれていません', 'warn'); return; }
        closeImportChooser();
        Promise.resolve(window.aiOcrOpen(canon)).then(() => { if (typeof window.aiOcrLoadFile === 'function') window.aiOcrLoadFile(f); });
        return;
      }
      icPdfFile(f, false);
    },
  }, {
    sel: '#emailImportModal.open', box: '#emailImportBox', kinds: ['pdf'], label: 'ここに PDF を落とすと文字を取り出して解析します',
    ok: () => { const b = document.getElementById('emailImportBox'); return !!b && b.dataset.eiStep === 'paste'; },
    onFile: (f) => icPdfFile(f, true),
  });

  // 取り込み画面の貼り付け文・確認画面は、閉じても残る（うっかり閉じても失わないため）。ただし、前の取り込みと「入口」が違う（別のサブコン見出し・通常の取込）か、
  // 前の取り込みを挿入し終えているときは、別のサブコンの名前が入った確認画面が残らないよう、開くときに空にする。
  // ====== 確認作業の一時保存（この端末の localStorage・案件×入口ごとに 1 件） ======
  //   解析結果（_parsed）・貼った文・確認画面の欄の値・✅❌ の評価を控える。入力のたびに自動で（0.8 秒まとめる）・閉じるとき・［💾 一時保存］で。
  //   開き直したとき（ページの再読み込み・別の画面から戻ったとき）に「前回の続き」の帯を出す。挿入し終えたら消える。
  const EID_KEY = 'eiReviewDrafts_v1', EID_MAX = 6, EID_DAYS = 14;
  let _eidTimer = null, _eidAt = 0;
  function _eidRead() { try { const o = JSON.parse(localStorage.getItem(EID_KEY) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; } }
  function _eidWrite(o) { try { localStorage.setItem(EID_KEY, JSON.stringify(o)); return true; } catch (e) { return false; } }
  function _eidKey(ctx) {
    const id = (typeof window.cloudLoadedId === 'function' && window.cloudLoadedId()) || 'new';
    return String(id) + '|' + String(ctx == null ? (_svCtx ? _svCtx.canon : '') : ctx);
  }
  function _eidSnap() {
    const wrap = document.getElementById('eiReviewWrap');
    if (!wrap || !_parsed) return null;
    const fields = [...wrap.querySelectorAll('input,select,textarea')].map(el => (el.type === 'checkbox' || el.type === 'radio') ? (el.checked ? 1 : 0) : el.value);
    const rates = [...wrap.querySelectorAll('tr.ei-row')].map(tr => tr.dataset.rate || '');
    const ex = {};
    ['eiBulkSv', 'eiF-customer', 'eiF-ref', 'eiF-valid'].forEach(id => { const el = document.getElementById(id); if (el) ex[id] = el.value; });
    const sell = document.getElementById('eiSellMode'); if (sell) ex.sell = sell.checked ? 1 : 0;
    const mb = document.querySelector('#eiActions .ei-mode-seg button.on'); ex.mode = mb ? mb.dataset.m : 'cur';
    return { v: 1, at: Date.now(), ctx: _bodyCtx == null ? '' : _bodyCtx, text: document.getElementById('eiText')?.value || '', parsed: _parsed, fields, rates, ex,
      n: (_parsed.entries || []).filter(e => e._kind === 'item').length };
  }
  function eiDraftSave(manual) {
    clearTimeout(_eidTimer); _eidTimer = null;
    if (_spent || !_parsed) { if (manual && window.quoteShowToast) quoteShowToast('ℹ️ 一時保存できる確認作業がありません（先に「読み取る」を押してください）', 'info'); return false; }
    const snap = _eidSnap(); if (!snap) return false;
    const all = _eidRead(), key = _eidKey(snap.ctx), lim = Date.now() - EID_DAYS * 864e5;
    Object.keys(all).forEach(k => { if (!all[k] || (all[k].at || 0) < lim) delete all[k]; });
    all[key] = snap;
    const ids = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0));
    ids.slice(EID_MAX).forEach(k => delete all[k]);
    let ok = _eidWrite(all);
    if (!ok) { ids.forEach(k => { if (k !== key) delete all[k]; }); ok = _eidWrite(all); }
    if (ok) { _eidAt = snap.at; _eidStamp(); }
    if (manual && window.quoteShowToast) quoteShowToast(ok ? '💾 確認作業を一時保存しました（この端末に控えます。開き直すと続きから再開できます）' : '⚠️ 一時保存できませんでした（ブラウザの保存領域がいっぱいです）', ok ? 'success' : 'warn', 5000);
    return ok;
  }
  function _eidSchedule() { if (!_parsed || _spent) return; clearTimeout(_eidTimer); _eidTimer = setTimeout(() => eiDraftSave(false), 800); }
  function _eidDrop(ctx) { const all = _eidRead(), k = _eidKey(ctx); if (all[k]) { delete all[k]; _eidWrite(all); } _eidAt = 0; _eidStamp(); }
  function _eidStamp() {
    const el = document.getElementById('eiDraftStamp'); if (!el) return;
    if (!_eidAt) { el.textContent = ''; return; }
    const d = new Date(_eidAt), p = n => String(n).padStart(2, '0');
    el.textContent = '一時保存 ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function _eidFmt(t) { const d = new Date(t), p = n => String(n).padStart(2, '0'); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }
  // 開いたとき：手元に解析結果が無く、この案件×入口の控えがあれば「前回の続き」の帯を出す
  function _eidOffer() {
    const bar = document.getElementById('eiDraftBar'); if (!bar) return;
    bar.hidden = true; bar.innerHTML = '';
    if (_parsed || _storeOnlyOn()) return;
    const d = _eidRead()[_eidKey()]; if (!d || !d.parsed) return;
    bar.innerHTML = '<span>📝 前回の確認作業の続きがあります（' + _esc(_eidFmt(d.at)) + '・明細 ' + (d.n || 0) + ' 行）</span>' +
      '<button type="button" class="ei-dr-go" onclick="eiDraftRestore()">続きから再開</button><button type="button" class="ei-dr-x" onclick="eiDraftDiscard()">破棄</button>';
    bar.hidden = false;
  }
  function _storeOnlyOn() { return !!document.getElementById('emailImportBox')?.classList.contains('ei-store-only'); }
  function eiDraftRestore() {
    const d = _eidRead()[_eidKey()]; if (!d || !d.parsed) return;
    const t = document.getElementById('eiText'); if (t) t.value = d.text || '';
    _parsed = d.parsed; _bodyCtx = d.ctx || ''; _spent = false;
    renderEiReview();
    const wrap = document.getElementById('eiReviewWrap');
    const els = wrap ? [...wrap.querySelectorAll('input,select,textarea')] : [];
    if (els.length === (d.fields || []).length) {
      els.forEach((el, i) => { const v = d.fields[i]; if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!v; else el.value = v == null ? '' : v; });
    }
    const trs = wrap ? [...wrap.querySelectorAll('tr.ei-row')] : [];
    trs.forEach((tr, i) => {
      eiSyncEdited(tr);
      const r = (d.rates || [])[i] || '';
      tr.dataset.rate = r; tr.classList.toggle('ei-rate-okrow', r === 'ok'); tr.classList.toggle('ei-rate-ngrow', r === 'ng');
      tr.querySelectorAll('.ei-rate-btn').forEach(b => b.classList.toggle('on', b.dataset.k === r));
      if (typeof _fitNote === 'function') { const n = tr.querySelector('textarea.ei-note'); if (n) try { _fitNote(n); } catch (e) {} }
    });
    const ex = d.ex || {};
    ['eiBulkSv', 'eiF-customer', 'eiF-ref', 'eiF-valid'].forEach(id => { const el = document.getElementById(id); if (el && ex[id] != null) el.value = ex[id]; });
    const sell = document.getElementById('eiSellMode'); if (sell && ex.sell != null) sell.checked = !!ex.sell;
    if (ex.mode) eiSetMode(ex.mode);
    _refreshCounts();
    _eidAt = d.at; _eidStamp();
    const bar = document.getElementById('eiDraftBar'); if (bar) { bar.hidden = true; bar.innerHTML = ''; }
    if (window.quoteShowToast) quoteShowToast('📝 前回の確認作業の続きから再開しました', 'success', 4000);
  }
  async function eiDraftDiscard() {
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '一時保存した確認作業を破棄しますか？', message: '解析結果・直した内容・✅❌ の評価の控えを消します。元に戻せません。', okText: '破棄する', danger: true }) : true;
    if (!ok) return;
    _eidDrop();
    const bar = document.getElementById('eiDraftBar'); if (bar) { bar.hidden = true; bar.innerHTML = ''; }
  }

  let _bodyCtx = null;    // いま貼り付け文・確認画面にある取り込みの入口（''＝サブコンを決めない取込・サブコン名＝そのサブコン専用）。null＝なし
  let _spent = false;     // 直前の取り込みを挿入し終えた
  // 取り込み元（行の目印 imp.k 用）：'mail'（貼り付け・入力）／'pdf'（PDF の文字）／'ocr'（画像を AI で読んだ）。AI で読んだ行は行ごとに 'ai'
  let _srcKind = 'mail';
  window.eiSetSrcKind = k => { _srcKind = k || 'mail'; };
  document.addEventListener('input', e => { if (e.target && e.target.id === 'eiText') _srcKind = 'mail'; }, true);
  function _resetImportBody() {
    const t = document.getElementById('eiText'); if (t) t.value = '';
    _parsed = null; _bodyCtx = null; _spent = false; _eidAt = 0; _eidStamp(); _srcKind = 'mail';
    _clearReviewUi();
  }
  function _clearReviewUi() {
    ['eiReviewWrap', 'eiRightHead', 'eiBulkPop', 'eiNewMeta', 'eiSrcLines', 'eiHelpHint'].forEach(id => { const e = document.getElementById(id); if (e) e.innerHTML = ''; });
    const a = document.getElementById('eiActions'); if (a) a.hidden = true;
    eiSetMode('cur');
    eiGoStep('paste');
  }
  function openEmailImport(ctx) {
    const want = typeof ctx === 'string' ? ctx : '';
    if (_spent || (_bodyCtx !== null && _bodyCtx !== want)) _resetImportBody();
    _svCtx = null; _renderSvCtx();
    _setStoreOnly(false);
    _curEntryId = null;
    _fromEntry(false);
    _wireSrc();
    eiToggleHelp(false); eiToggleMore(false); eiToggleBulk(false); eiToggleSrc(false);
    eiGoStep(_parsed ? 'review' : 'paste');
    document.getElementById('emailImportModal')?.classList.add('open');
    document.body.classList.add('ei-open');
    if (!_parsed) setTimeout(() => document.getElementById('eiText')?.focus(), 60);
    setTimeout(_eidOffer, 0);   // サブコン専用の入口は、このあと _svCtx が決まるので一拍おく
  }
  function closeEmailImport() {
    if (_parsed && !_spent) eiDraftSave(false);   // 閉じるときも控える（あとで続きから）
    document.body.classList.remove('ei-open');
    eiToggleRules(false);
    document.getElementById('emailImportModal')?.classList.remove('open');
    _svCtx = null; _renderSvCtx();   // サブコン専用の状態（サブコン名の自動入力・ルール・専用の見た目）を持ち越さない（次に「保管した原文を取り込む」を開いたとき、前のサブコンが勝手に入るのを防ぐ）
    _setStoreOnly(false);
    _curEntryId = null;
    _fromEntry(false);
  }

  // ====== 📝 保管した自由入力（案件ごとに複数件）／📩 未取込 ======
  // 案件データの fields['qf-free-entries']（hidden #qf-free-entries・JSON 配列）に持つ（列追加・SQL 不要）。
  //   1 件 = { id, text, label, at(ISO), by(email), status:'pending'|'done' }
  // 旧形式（#qf-import-src の原文のみ・明細なしの案件）は、読むときに 1 件の未取込として扱う（id:'legacy'）。
  const _NM_IDX = CELL_FIELDS.indexOf('nm') + 1;   // 品名のある明細行の列位置（cells[0] は選択チェック）

  function _rowsHaveName(rows) {
    return (Array.isArray(rows) ? rows : []).some(r => Array.isArray(r) ||
      (r && r._type === 'data' && Array.isArray(r.cells) && String(r.cells[_NM_IDX] ?? '').trim() !== ''));
  }
  function _parseEntries(json) {
    try {
      const a = JSON.parse(json || '[]');
      // id はボタンの onclick に埋めるので、英数字・_・- 以外は除く（保存データに細工があっても、画面のスクリプトとして動かない）
      return Array.isArray(a) ? a.filter(e => e && String(e.text || '').trim()).map((e, i) => Object.assign({}, e, { id: String(e.id == null ? '' : e.id).replace(/[^\w-]/g, '') || 'fx' + i })) : [];
    } catch (e) { return []; }
  }
  // 旧形式の原文（明細が無いときだけ）
  function _legacyEntry(src, hasRows) {
    try {
      if (!src || hasRows) return null;
      const o = JSON.parse(src);
      if (!o || !String(o.rawText || '').trim()) return null;
      return { id: 'legacy', text: String(o.rawText), label: '', at: o.importedAt || '', by: '', status: 'pending' };
    } catch (e) { return null; }
  }

  // 案件データ（保存形式）の保管済み自由入力すべて
  function eiFreeEntriesOf(data) {
    const f = (data && data.fields) || {};
    const list = _parseEntries(f['qf-free-entries']);
    if (!list.length) {
      const lg = _legacyEntry(f['qf-import-src'], _rowsHaveName(data && data.rows));
      if (lg) list.push(lg);
    }
    return list;
  }
  // 未取込のもの（無ければ null）。ダッシュボードの印・タイル・絞り込みが使う
  function eiPendingOf(data) {
    const p = eiFreeEntriesOf(data).filter(e => e.status !== 'done');
    return p.length ? p : null;
  }

  function _liveEntryEl() { return document.getElementById('qf-free-entries'); }
  function _liveRowsHaveName() {
    return Array.from(document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type]) [data-field="nm"]'))
      .some(i => String(i.value || '').trim() !== '');
  }
  // いま画面に開いている見積の保管済み自由入力。旧形式は 1 件へ移して持たせる（変更扱いにはしない）
  function _liveEntries() {
    const el = _liveEntryEl();
    if (!el) return [];
    let list = _parseEntries(el.value);
    if (!list.length) {
      const lg = _legacyEntry(document.getElementById('qf-import-src')?.value, _liveRowsHaveName());
      if (lg) { list = [lg]; el.value = JSON.stringify(list); }
    }
    return list;
  }
  function _saveLiveEntries(list) {
    const el = _liveEntryEl();
    if (el) el.value = JSON.stringify(list);
    _markDirty();
    eiRefreshPendingBanner();
  }
  function eiMakeEntry(o) {
    return {
      id: 'fe' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      text: String(o.text || '').slice(0, 20000),
      label: String(o.label || '').trim().slice(0, 80),
      at: new Date().toISOString(),
      by: (typeof window.cloudCurrentEmail === 'function' && window.cloudCurrentEmail()) || '',
      status: 'pending',
    };
  }

  function _isViewMode() {
    return !!document.getElementById('tab-quote-make')?.classList.contains('qmode-view');
  }
  // 閲覧モードで開いた案件なら、先に編集を開始（ロック取得）する。編集できる状態なら true
  async function _ensureEdit() {
    if (_isViewMode() && typeof window.quoteModeEdit === 'function') await window.quoteModeEdit();
    return !_isViewMode();
  }

  const _fmtAt = iso => {
    if (!iso) return '';
    const d = new Date(iso);
    return isNaN(d) ? '' : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  };
  const _whoName = em => (em && typeof window.cloudNameFor === 'function') ? window.cloudNameFor(em) : (em || '');
  const _firstLine = t => {
    const l = String(t || '').split(/\r?\n/).map(x => x.trim()).find(Boolean) || '';
    return l.length > 40 ? l.slice(0, 40) + '…' : l;
  };

  // 編集画面の「📝 保管した自由入力」欄（.quote-main の外＝閲覧モードでも押せる）
  function eiRefreshPendingBanner() {
    const box = document.getElementById('eiFreePanel');
    if (!box) return;
    const list = _liveEntries();
    box.hidden = !list.length;
    if (!list.length) return;
    const pend = list.filter(e => e.status !== 'done').length;
    const keepOpen = box.open;
    const sum = box.querySelector('.ei-fp-sum');
    if (sum) sum.innerHTML = '📝 保管した自由入力 <b>' + list.length + '件</b>' +
      (pend ? ' <span class="ei-fp-pend">📩 未取込 ' + pend + '件</span>' : ' <span class="ei-fp-alldone">✅ すべて取込済み</span>');
    const body = box.querySelector('.ei-fp-list');
    if (body) body.innerHTML = list.map(e => {
      const done = e.status === 'done';
      const id = _esc(e.id);
      return '<div class="ei-fe-row' + (done ? ' is-done' : '') + '" data-id="' + id + '">' +
        '<span class="ei-fe-chip ' + (done ? 'done' : 'pending') + '">' + (done ? '✅ 取込済み' : '📩 未取込') + '</span>' +
        '<span class="ei-fe-label">' + _esc(e.label || _firstLine(e.text)) + '</span>' +
        '<span class="ei-fe-meta">' + _esc([_whoName(e.by), _fmtAt(e.at)].filter(Boolean).join('・')) + '</span>' +
        '<span class="ei-fe-btns">' +
          '<button type="button" class="ei-fe-btn ei-fe-import" onclick="eiFeImport(\'' + id + '\')" title="この原文を解析して、表に取り込みます">取り込む</button>' +
          '<button type="button" class="ei-fe-btn" onclick="eiFeView(\'' + id + '\')">原文</button>' +
          '<button type="button" class="ei-fe-btn" onclick="eiFeToggle(\'' + id + '\')">' + (done ? '未取込に戻す' : '取込済みにする') + '</button>' +
          '<button type="button" class="ei-fe-btn ei-fe-del" onclick="eiFeDelete(\'' + id + '\')">削除</button>' +
        '</span>' +
        '<pre class="ei-fe-text" hidden>' + _esc(e.text) + '</pre>' +
      '</div>';
    }).join('');
    // 未取込があれば開いておく（開閉は利用者の操作を優先して、再描画では変えない）
    if (!keepOpen && pend && !box.dataset.touched) box.open = true;
  }

  async function eiFeImport(id) {
    const e = _liveEntries().find(x => x.id === id);
    if (!e) return;
    if (!(await _ensureEdit())) return;   // 他メンバーが作業中など、編集できなければ中止
    _svCtx = null; _renderSvCtx();
    _setStoreOnly(false);
    _curEntryId = id;
    _fromEntry(true);
    document.getElementById('eiText').value = e.text;
    _srcKind = 'mail';
    document.getElementById('emailImportModal')?.classList.add('open');
    eiParse();
  }
  function eiFeView(id) {
    const pre = document.querySelector('#eiFreePanel .ei-fe-row[data-id="' + id + '"] .ei-fe-text');
    if (pre) pre.hidden = !pre.hidden;
  }
  async function eiFeToggle(id) {
    if (!(await _ensureEdit())) return;
    _saveLiveEntries(_liveEntries().map(e => e.id === id ? Object.assign({}, e, { status: e.status === 'done' ? 'pending' : 'done' }) : e));
  }
  async function eiFeDelete(id) {
    const e = _liveEntries().find(x => x.id === id);
    if (!e) return;
    const ask = (typeof window.uiConfirm === 'function')
      ? window.uiConfirm({ title: '保管した自由入力を削除しますか？', lines: ['「' + (e.label || _firstLine(e.text)) + '」を削除します。'], irreversible: '保存すると元に戻せません。', okLabel: '削除する', danger: true })
      : Promise.resolve(confirm('保管した自由入力を削除しますか？'));
    if (!(await ask)) return;
    if (!(await _ensureEdit())) return;
    const rest = _liveEntries().filter(x => x.id !== id);
    // 保管が 0 件になったとき、旧形式の取込元メモ（#qf-import-src）が残っていると、
    // 読み込みのたびに「旧形式の 1 件」として復活し、削除したはずの原文が消えない。メモも空にする。
    if (!rest.length) { const src = document.getElementById('qf-import-src'); if (src) src.value = ''; }
    _saveLiveEntries(rest);
  }
  // 未取込が 1 件ならそのまま取り込みを始め、複数なら一覧を開いて選んでもらう（ダッシュボードのカードから）
  async function eiOpenStored() {
    const pend = _liveEntries().filter(e => e.status !== 'done');
    if (!pend.length) { if (window.quoteShowToast) quoteShowToast('ℹ️ 取り込める保管済みの原文がありません', 'info'); return; }
    if (pend.length === 1) { await eiFeImport(pend[0].id); return; }
    const box = document.getElementById('eiFreePanel');
    if (box) { box.open = true; box.scrollIntoView({ block: 'center' }); }
  }

  // 取り込み元の表示（保管した原文から取り込むときは「新規案件として展開」を隠す）
  let _curEntryId = null;
  function _fromEntry(on) {
    document.getElementById('emailImportBox')?.classList.toggle('ei-from-entry', !!on);
  }

  // 保管専用表示（解析・挿入まわりを隠す）。mode：'new'＝新しい案件（お客様・件名）／'case'＝既存の案件（メモだけ）
  let _storeTarget = null;   // { kind:'new' } | { kind:'current' } | { kind:'card', id }
  function _setStoreOnly(on, target) {
    const box = document.getElementById('emailImportBox');
    if (box) {
      box.classList.toggle('ei-store-only', !!on);
      box.classList.toggle('ei-store-case', !!on && !!target && target.kind !== 'new');
    }
    _storeTarget = on ? (target || { kind: 'new' }) : null;
    const h = document.getElementById('eiTitle');
    if (h) h.textContent = on ? '📝 自由入力で保管（あとで取り込む）' : '📩 メール取込';
    const d = document.getElementById('eiDesc');
    if (d) d.textContent = on
      ? ((target && target.kind !== 'new')
          ? '提示した見積の内容（メール本文・メモ・金額など、書式は自由）をそのまま貼り付けて、この案件に保管します。案件を開くと一覧に出て、あとで表に取り込めます。'
          : '提示した見積の内容（メール本文・メモ・金額など、書式は自由）をそのまま貼り付けて保管します。保管した案件は「📩 未取込」として一覧に出るので、あとで開いて表に取り込めます。')
      : 'メールで提示した見積の本文を貼り付けて「読み取る」を押してください。自アプリのメール形式は高精度で復元でき、自由文も金額を含む行から明細候補を抽出します。左に元のメール、右に読み取った明細が並びます。行を押すと、元のメールのその行に色が付きます。';
  }
  function _openStoreModal(target) {
    const t = document.getElementById('eiText'); if (t) t.value = '';
    ['eiS-customer', 'eiS-memo', 'eiS-label'].forEach(id => { const e = document.getElementById(id); if (e) e.value = ''; });
    _parsed = null; _curEntryId = null; _fromEntry(false);
    _clearReviewUi();
    _setStoreOnly(true, target);
    document.getElementById('emailImportModal')?.classList.add('open');
    document.body.classList.add('ei-open');
    setTimeout(() => document.getElementById('eiText')?.focus(), 60);
  }

  // ダッシュボードの「📝 自由入力で保管」：新しい案件として保管
  async function eiOpenStoreFromDashboard() {
    if (typeof window.cloudIsLoggedIn === 'function' && !window.cloudIsLoggedIn()) {
      if (window.quoteShowToast) quoteShowToast('⚠️ 保管するには先に Google でログインしてください', 'warn');
      return;
    }
    // 保管は新しい案件として保存する。編集画面に未保存の変更が残っていれば、先に保存／破棄を選んでもらう
    if (typeof window.cloudConfirmLeaveUnsaved === 'function' && !(await window.cloudConfirmLeaveUnsaved('自由入力の見積を保管する'))) return;
    _openStoreModal({ kind: 'new' });
  }
  // ダッシュボードのカードの「⋯」→「📝 自由入力を追加」：案件を開かずに、既存の案件へ保管
  function eiOpenStoreForCard(rawId) {
    if (typeof window.cloudIsLoggedIn === 'function' && !window.cloudIsLoggedIn()) {
      if (window.quoteShowToast) quoteShowToast('⚠️ 保管するには先に Google でログインしてください', 'warn');
      return;
    }
    _openStoreModal({ kind: 'card', id: rawId });
  }
  // 編集画面（⋯ メニュー・保管欄の「＋ 追加」）：開いている案件へ保管
  async function eiOpenStoreForCurrent() {
    if (!(await _ensureEdit())) return;
    _openStoreModal({ kind: 'current' });
  }

  // 案件に変更があったことを知らせる（モーダルの入力欄は未保存の数に入れないため、取り込み・保管の確定時に伝える）
  function _markDirty() {
    (_liveEntryEl() || document.getElementById('qf-import-src'))?.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // 「📝 原文のまま保管」
  //  ・新しい案件（ダッシュボード）：お客様名・件名つきで保存してダッシュボードへ戻る
  //  ・既存の案件のカード（ダッシュボード）：案件を開かずに保管を 1 件足す
  //  ・開いている案件（編集画面・メール取込の画面から）：保管を 1 件足して保存する
  async function eiStoreRaw() {
    const text = (document.getElementById('eiText')?.value || '').trim();
    if (!text) { if (window.quoteShowToast) quoteShowToast('⚠️ 保管する内容を貼り付けてください', 'warn'); return; }
    const tg = _storeTarget || { kind: 'current' };
    const val = id => document.getElementById(id)?.value.trim() || '';
    if (tg.kind === 'new') {
      if (typeof window.cloudStoreRawQuote !== 'function') return;
      const ok = await window.cloudStoreRawQuote({ customer: val('eiS-customer'), memo: val('eiS-memo'), rawText: text });
      if (ok) closeEmailImport();
      return;
    }
    if (tg.kind === 'card') {
      if (typeof window.cloudAddFreeEntry !== 'function') return;
      const ok = await window.cloudAddFreeEntry(tg.id, eiMakeEntry({ text, label: val('eiS-label') }));
      if (ok) closeEmailImport();
      return;
    }
    if (!(await _ensureEdit())) return;
    _saveLiveEntries(_liveEntries().concat(eiMakeEntry({ text, label: val('eiS-label') })));
    closeEmailImport();
    if (typeof window.cloudSaveCurrent === 'function') await window.cloudSaveCurrent({ stay: true });
  }

  // ====== 📚 品名・単位のマスターを参照する（解析のとき／確認画面で直したとき）======
  //   品名：マスター（または別名）に当たれば、マスターの名前にそろえ、マスターの既定のカテゴリ・単位を補う。
  //   行頭の番号（「2. 」「(3) 」）と、「品名: 説明」の説明は外して照合する。単位も単位のマスターの名前にそろえる。
  //   マスターに無い名前はそのまま（確認画面の欄に「マスターに無い」印が付く）。マスターが読み込まれていない間は何もしない。
  const _masterNames = listId => { const dl = document.getElementById(listId); return new Set(dl ? Array.from(dl.children).map(o => o.value) : []); };
  function _masterNmCanon(raw, known) {
    const t = String(raw || '').trim();
    if (!t || !known.size || typeof window.nameCanon !== 'function') return '';
    const c1 = t.replace(/^\s*[(（]?\d{1,3}\s*[.)）、:：]\s*/, '');
    const cands = [t]; if (c1 !== t) cands.push(c1);
    [t, c1].forEach(x => { const c2 = x.replace(/\s*[:：].*$/, '').trim(); if (c2 && !cands.includes(c2)) cands.push(c2); });
    for (const c of cands) { const canon = window.nameCanon('nm', c); if (known.has(canon)) return canon; }
    return '';
  }
  const _normCatSafe = v => (typeof normCat === 'function' ? normCat(v) : v);
  function _applyMaster(parsed) {
    if (!parsed || !parsed.entries || typeof window.nameCanon !== 'function') return parsed;
    const nmKnown = _masterNames('nmSuggestions'), unKnown = _masterNames('unit-list');
    parsed.entries.forEach(e => {
      if (e._kind !== 'item') return;
      if (!e.ruleHit) {   // このサブコンの「呼び名の置き換え」ルールが当たった行は、そちらを優先
        const canon = _masterNmCanon(e.name, nmKnown);
        if (canon && canon !== e.name) { e.masterFrom = e.name; e.name = canon; e.masterHit = true; }
      }
      const canonNm = nmKnown.size ? window.nameCanon('nm', e.name) : '';
      const rec = (canonNm && nmKnown.has(canonNm) && typeof window.mdGet === 'function') ? window.mdGet('nm', canonNm) : null;
      const d = (rec && rec.details) || {};
      if (d.defaultCat && !e.ruleCat) { const c = _normCatSafe(d.defaultCat); if (c) { e.ruleCat = c; e.masterCat = true; } }
      if (!e.unit && d.defaultUnit) { e.unit = d.defaultUnit; e.unitFilled = true; }
      if (e.unit && unKnown.size) { const cu = window.nameCanon('un', e.unit); if (cu && cu !== e.unit && unKnown.has(cu)) { e.unitFrom = e.unit; e.unit = cu; e.unitMaster = true; } }
    });
    return parsed;
  }
  // 確認画面で品名・単位を直したとき：マスターに合わせる（品名→マスターの名前＋既定のカテゴリ・単位／単位→単位のマスターの名前）
  // 品名・カテゴリ・単位を、表示した時点の値から直した行は「修正済み」。✅（そのまま合っている）は選べない
  function eiSyncEdited(tr) {
    if (!tr) return;
    const v = sel => (tr.querySelector(sel)?.value || '').trim(), d = tr.dataset;
    const edited = v('.ei-name') !== (d.baseName || '').trim() || v('.ei-cat') !== (d.baseCat || '').trim() || v('.ei-unit') !== (d.baseUnit || '').trim();
    d.edited = edited ? '1' : '';
    tr.classList.toggle('ei-edited', edited);
    const okB = tr.querySelector('.ei-rate-btn[data-k="ok"]'), tag = tr.querySelector('.ei-edited-tag');
    if (okB) okB.disabled = edited;
    if (tag) tag.hidden = !edited;
    if (edited && d.rate === 'ok') {
      d.rate = ''; tr.classList.remove('ei-rate-okrow');
      tr.querySelectorAll('.ei-rate-btn').forEach(b => b.classList.remove('on'));
    }
  }
  function eiOnReviewChange(ev) {
    _onReviewChangeCore(ev);
    const t = ev && ev.target, tr = t && t.closest && t.closest('tr.ei-row');
    if (tr && t.classList && (t.classList.contains('ei-name') || t.classList.contains('ei-cat') || t.classList.contains('ei-unit'))) eiSyncEdited(tr);
  }
  function _onReviewChangeCore(ev) {
    const t = ev && ev.target; if (!t || !t.classList) return;
    const tr = t.closest && t.closest('tr.ei-row'); if (!tr) return;
    const toast = m => { if (window.quoteShowToast) quoteShowToast(m, 'info', 2200); };
    if (t.classList.contains('ei-cat')) { tr.dataset.catUser = '1'; return; }
    if (t.classList.contains('ei-unit')) {
      tr.dataset.unAuto = '';
      const v = t.value.trim(), unKnown = _masterNames('unit-list');
      if (v && unKnown.size && typeof window.nameCanon === 'function') { const cu = window.nameCanon('un', v); if (cu && cu !== v && unKnown.has(cu)) { t.value = cu; toast('📚 単位マスターの「' + cu + '」にそろえました'); } }
      return;
    }
    if (!t.classList.contains('ei-name')) return;
    const nmKnown = _masterNames('nmSuggestions');
    const canon = _masterNmCanon(t.value, nmKnown);
    if (!canon) return;   // マスターに無い名前はそのまま
    if (canon !== t.value.trim()) { t.value = canon; toast('📚 マスターの名前「' + canon + '」にそろえました'); }
    const rec = typeof window.mdGet === 'function' ? window.mdGet('nm', canon) : null, d = (rec && rec.details) || {};
    const unEl = tr.querySelector('.ei-unit');
    if (unEl && d.defaultUnit && (!unEl.value.trim() || tr.dataset.unAuto === '1')) { unEl.value = d.defaultUnit; tr.dataset.unAuto = '1'; }
    const catEl = tr.querySelector('.ei-cat');
    if (catEl && d.defaultCat && tr.dataset.catUser !== '1') { const c = _normCatSafe(d.defaultCat); if (c) catEl.value = c; }
  }

  function eiParse() {
    const text = document.getElementById('eiText')?.value || '';
    if (!text.trim()) { if (window.quoteShowToast) quoteShowToast('⚠️ メール本文を貼り付けてください', 'warn'); return; }
    const rules = _svCtx ? _rulesOf(_svCtx.canon) : null;
    _parsed = parseQuoteEmail(text, { defaultCcy: rules && rules.ccy, qtyAsUnit: rules && rules.qtyAsUnit });
    _bodyCtx = _svCtx ? _svCtx.canon : '';
    if (rules) _applyRules(_parsed, rules);
    _applyMaster(_parsed);   // 品名・単位はマスターにそろえる
    renderEiReview();
    { const bar = document.getElementById('eiDraftBar'); if (bar) { bar.hidden = true; bar.innerHTML = ''; } }
    _eidSchedule();
    _recordUnread(_parsed.unread);   // 読めなかった行（数字を伏せた形）を、改善用に自動で記録する（待たない）
  }

  function _catOptions(sel) {
    const cats = (typeof getAllCategories === 'function') ? getAllCategories() : [];
    return '<option value="">—</option>' + cats.map(c =>
      `<option value="${_esc(c.value)}"${c.value === sel ? ' selected' : ''}>${_esc(c.label || c.value)}</option>`).join('');
  }

  // ====== 確認画面（Design 54 案A：左に元のメール・右に読み取った明細・下の帯で入れる）======
  // 明細の 1 行は <tr> 1 つ（品名・数量・単位・通貨・単価・備考・確かめる札・[評価]・▸）。カテゴリ・サブコン・グループ・課税・読み方は
  // 同じ <tr> の中の「行の詳細」（td.ei-dt・▸ で開く）にしまう＝行の欄の探し方（tr.querySelector('.ei-cat') など）は従来のまま
  const _srcLines = () => String(document.getElementById('eiText')?.value || '').replace(/\r\n?/g, '\n').split('\n');
  const _srcKey = t => String(t || '').replace(/^(?:[ \t]*>)+[ \t]?/, '').replace(/[\s　]+/g, '');
  // 文から元のメールの行番号を探す（読み取れなかった行・AI が読んだ行用。見つからなければ -1）
  function _findSrcLine(text, lines, fuzzy) {
    const k = _srcKey(text); if (!k) return -1;
    let i = lines.findIndex(l => _srcKey(l) === k);
    if (i < 0 && fuzzy) {
      const nm = String(text || '').trim().toLowerCase().replace(/[\s　]+/g, '');
      if (nm.length >= 2) i = lines.findIndex(l => _srcKey(l).toLowerCase().includes(nm));
    }
    return i;
  }
  // 確かめる札（3 種類だけ）：通貨なし（赤）／🤖 AI（紫）／要確認（橙・何を確かめるかを言葉で）。問題の無い行は何も出さない
  function _checkWord(e) {
    if (e.pct != null) return '％を確認';   // 率の行：何の％か・計算の元を挿入後に確かめる
    if (e.ai || e.noCcy || e.okHit || e.conf === 'high') return '';
    if (e.conf !== 'low') return '';
    if (e.ccyAssumed) return '通貨を確認';
    if (!e.unit || e.unitFilled) return '単位を確認';
    if (e.qty === '' || e.qty == null) return '数量を確認';
    if (e.price == null && !e.actual) return '金額を確認';
    return '';
  }
  function _stateHtml(tr) {
    const ccyEmpty = !(tr.querySelector('.ei-ccy')?.value || '').trim();
    const b = [];
    if (ccyEmpty) b.push('<span class="ei-st ei-st-ccy">通貨なし</span>');
    if (tr.dataset.ai === '1') b.push('<span class="ei-st ei-st-ai">🤖 AI</span>');
    const w = tr.dataset.chk || '';
    if (w && b.length < 2) b.push('<span class="ei-st ei-st-chk">' + _esc(w) + '</span>');
    return b.slice(0, 2).join('');
  }
  function _refreshRowState(tr) {
    const box = tr && tr.querySelector('.ei-st-box'); if (!box) return;
    const conf = box.querySelector('.ei-conf');
    box.innerHTML = _stateHtml(tr);
    if (conf) box.appendChild(conf);
    const need = !!box.querySelector('.ei-st');
    tr.classList.toggle('ei-need-row', need);
    tr.classList.toggle('ei-noccy-row', !!box.querySelector('.ei-st-ccy'));
  }
  // 件数（確かめる行・挿入する行・通貨なし）を、右の見出し・下の帯・主ボタンへ反映
  function _refreshCounts() {
    const trs = [...document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')];
    const need = trs.filter(tr => tr.classList.contains('ei-need-row')).length;
    const on = trs.filter(tr => tr.querySelector('.ei-chk')?.checked);
    const noCcy = on.filter(tr => !(tr.querySelector('.ei-ccy')?.value || '').trim()).length;
    const set = (sel, t) => document.querySelectorAll(sel).forEach(e => { e.textContent = t; });
    set('#eiRightHead .ei-cnt-need', String(need));
    document.querySelector('#eiRightHead .ei-fchip-need')?.classList.toggle('is-zero', !need);
    set('#eiRightHead .ei-cnt-all', String(trs.length));
    const remN = document.querySelectorAll('#eiReviewWrap .ei-rem-chk:checked').length;
    const sum = document.getElementById('eiActSum');
    if (sum) sum.innerHTML = '<b>' + on.length + ' 行</b>を挿入' + (remN ? '・リマーク ' + remN + ' 件' : '') + (noCcy ? ' ・ <span class="ei-sum-bad">通貨なし ' + noCcy + ' 行</span>（入れる前に直してください）' : '');
    const ins = document.querySelector('#eiActions .ei-act-insert');
    if (ins) { ins.textContent = '✏️ この見積へ ' + on.length + ' 行を挿入'; ins.classList.toggle('is-blocked', noCcy > 0); ins.title = noCcy ? '通貨が空の行があります（押すとその行へ移ります）' : 'チェックした行を、今開いている見積テーブルの末尾に追加'; }
    const nb = document.querySelector('#eiActions .ei-act-new');
    if (nb) nb.classList.toggle('is-blocked', noCcy > 0);
  }
  // 左の元のメール（行番号つき）
  function _renderSrc() {
    const ol = document.getElementById('eiSrcLines'); if (!ol) return;
    const lines = _srcLines();
    const unreadSet = new Set(((_parsed && _parsed.unread) || []).map(t => _findSrcLine(t, lines)).filter(i => i >= 0));
    const remSet = new Set(((_parsed && _parsed.remarks) || []).map(r => r.ln).filter(i => i != null && i >= 0));
    ol.innerHTML = lines.map((l, i) => '<li data-ln="' + i + '" class="' + (unreadSet.has(i) ? 'is-unread' : remSet.has(i) ? 'is-rem' : '') + '"><span class="ei-ln">' + (i + 1) + '</span><span class="ei-lt">' + (_esc(l) || '&nbsp;') + '</span></li>').join('');
    const meta = document.getElementById('eiSrcMeta');
    if (meta) meta.textContent = lines.length + ' 行 ・ 色＝今選んでいる行';
  }
  function _hiliteSrc(ln, scroll) {
    const ol = document.getElementById('eiSrcLines'); if (!ol) return;
    ol.querySelectorAll('li.is-sel').forEach(li => li.classList.remove('is-sel'));
    if (ln == null || ln < 0) return;
    const li = ol.querySelector('li[data-ln="' + ln + '"]'); if (!li) return;
    li.classList.add('is-sel');
    if (scroll) {
      const pane = document.getElementById('eiSrc');
      if (pane && pane.scrollHeight > pane.clientHeight) {
        const top = li.offsetTop - pane.clientHeight / 3;
        pane.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      }
    }
  }
  function _selectRow(tr, scrollSrc) {
    document.querySelectorAll('#eiReviewWrap .ei-table tbody tr.is-sel').forEach(x => { if (x !== tr) x.classList.remove('is-sel'); });
    document.querySelectorAll('#eiReviewWrap .ei-lk-sel').forEach(x => x.classList.remove('ei-lk-sel'));
    if (!tr) { _hiliteSrc(-1); return; }
    tr.classList.add('is-sel');
    _hiliteSrc(tr.dataset.ln === '' ? -1 : parseInt(tr.dataset.ln, 10), scrollSrc);
  }
  function eiToggleRow(btn) {
    const tr = btn && btn.closest('tr'); if (!tr) return;
    const open = !tr.classList.contains('ei-open');
    tr.classList.toggle('ei-open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? '▾' : '▸';
  }
  // 行の詳細を 1 行ずつ開いていた（記録で続けて最大 11 行）ので、まとめて開く／閉じる（2026-12）
  function eiToggleAllRows(btn) {
    const bs = [...document.querySelectorAll('#eiReviewWrap .ei-table .ei-tog')];
    const open = bs.some(b => !b.closest('tr').classList.contains('ei-open'));
    bs.forEach(b => { const tr = b.closest('tr'); tr.classList.toggle('ei-open', open); b.setAttribute('aria-expanded', open ? 'true' : 'false'); b.textContent = open ? '▾' : '▸'; });
    if (btn) { btn.textContent = open ? '▾ すべて閉じる' : '▸ すべて開く'; btn.setAttribute('aria-expanded', open ? 'true' : 'false'); }
  }
  function eiFilter(kind) {
    const tb = document.querySelector('#eiReviewWrap .ei-table'); if (!tb) return;
    tb.classList.toggle('ei-only-need', kind === 'need');
    document.querySelectorAll('#eiRightHead .ei-fchip').forEach(b => b.classList.toggle('on', b.dataset.f === kind));
  }
  function eiToggleBulk(on) {
    const p = document.getElementById('eiBulkPop'); if (!p) return;
    const open = on == null ? p.hidden : !!on;
    p.hidden = !open;
    document.querySelector('#eiRightHead .ei-bulk-btn')?.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function eiToggleMore(on) {
    const m = document.getElementById('eiMoreMenu'); if (!m) return;
    const open = on == null ? m.hidden : !!on;
    m.hidden = !open;
    document.querySelector('#eiActions .ei-act-more')?.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function eiToggleHelp(on) {
    const m = document.getElementById('eiHelpPop'); if (!m) return;
    const open = on == null ? m.hidden : !!on;
    m.hidden = !open;
    document.querySelector('#emailImportBox .ei-help-btn')?.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function eiToggleRules(on) {
    const box = document.getElementById('emailImportBox'); if (!box) return;
    const open = on == null ? !box.classList.contains('ei-rules-open') : !!on;
    box.classList.toggle('ei-rules-open', open && !!_svCtx);
    document.getElementById('eiRulesBtn')?.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function eiToggleSrc(on) {   // スマホ：元のメールを下からのシートで見る
    const box = document.getElementById('emailImportBox'); if (!box) return;
    box.classList.toggle('ei-src-open', on == null ? !box.classList.contains('ei-src-open') : !!on);
  }
  // 入れ先：この見積へ／新規案件として（新規のときだけ、お客様・REF#・有効期限の欄を下の帯の上に出す）
  function eiSetMode(m) {
    const box = document.getElementById('emailImportBox'); if (!box) return;
    const isNew = m === 'new' && !_svCtx && !box.classList.contains('ei-from-entry');
    box.classList.toggle('ei-mode-new', isNew);
    document.querySelectorAll('#eiActions .ei-mode-seg button').forEach(b => b.classList.toggle('on', b.dataset.m === (isNew ? 'new' : 'cur')));
  }
  // 段：paste（貼る）／review（確かめる）
  function eiGoStep(step) {
    const box = document.getElementById('emailImportBox'); if (!box) return;
    if (step === 'review' && !_parsed) return;
    box.dataset.eiStep = step;
    if (step === 'paste') {
      eiToggleSrc(false); eiToggleBulk(false); eiToggleMore(false);
      setTimeout(() => document.getElementById('eiText')?.focus(), 30);
    }
  }
  function _updateRulesBtn() {
    const b = document.getElementById('eiRulesBtn'), chip = document.getElementById('eiSvChip');
    if (!_svCtx) {
      if (b) b.hidden = true; if (chip) chip.hidden = true;
      eiToggleRules(false); return;
    }
    const r = _rulesOf(_svCtx.canon);
    const n = (r.aliases || []).length + (r.ignore || []).length + (r.ok || []).length + (r.ccy ? 1 : 0) + (r.unit ? 1 : 0) + (r.qtyAsUnit ? 1 : 0);
    if (chip) { chip.hidden = false; chip.textContent = _svCtx.oq ? '📄 旧フォーマットの見積書' : 'サブコン：' + _svCtx.canon; }
    if (b) { b.hidden = false; b.textContent = '🧠 ' + (_svCtx.oq ? '旧見積' : _svCtx.canon) + ' の読み取りルール ' + n + '件 ▸'; }
  }

  function renderEiReview() {
    const wrap = document.getElementById('eiReviewWrap');
    if (!wrap || !_parsed) return;
    const { fields, entries } = _parsed;
    const items = entries.filter(e => e._kind === 'item');
    const rems = _parsed.remarks || [];
    const unread = _parsed.unread || [];
    const lines = _srcLines();
    const head = document.getElementById('eiRightHead');
    const bulk = document.getElementById('eiBulkPop');
    const meta = document.getElementById('eiNewMeta');
    const sell = document.getElementById('eiSellMode'); if (sell) sell.checked = false;   // 解析し直したら既定（オフ）に戻す（従来どおり）
    _renderSrc();
    eiGoStep('review');
    // 読み取れなかった行：表のすぐ下の黄色い 1 行（開くと行の一覧・AI で読む・今後は無視・改善用にコピー）
    const unreadHtml = n => {
      if (!unread.length) return '';
      const lnTxt = unread.slice(0, 6).map(t => _findSrcLine(t, lines)).filter(i => i >= 0).map(i => i + 1);
      return '<details class="ei-unread"' + (n ? '' : ' open') + '><summary><b>⚠ 読み取れなかった行 ' + unread.length + ' 件</b>' + (lnTxt.length ? '<span class="ei-unread-ln">（メールの ' + lnTxt.join('・') + ' 行目' + (unread.length > lnTxt.length ? ' ほか' : '') + '）</span>' : '') +
        '<span class="ei-head-sp"></span><button type="button" class="ei-unread-ai" onclick="event.preventDefault();eiAiRead(\'unread\')" title="読み取れなかった行だけを、社名・人名・連絡先を伏せてから AI で読みます（送る前に中身を確認できます）">🤖 ' + (unread.length === 1 ? 'この行' : 'この ' + unread.length + ' 行') + 'を AI で読む</button></summary><ul>' +
        unread.slice(0, 12).map((l, i) => { const ln = _findSrcLine(l, lines); return '<li data-ln="' + ln + '"><span class="ei-unread-t">' + _esc(l) + '</span>' + (_svCtx ? ' <button type="button" class="ei-ign-btn" onclick="eiIgnoreUnread(' + i + ', this)" title="明細ではない行として、このサブコンの次回から無視します">今後は無視</button>' : '') + '</li>'; }).join('') + (unread.length > 12 ? '<li>ほか ' + (unread.length - 12) + ' 件</li>' : '') +
        '</ul><p>通貨記号（¥・$・USD）や単位（/VAN など）の書き方が読み取れていない可能性があります。ログイン中は、<b>数字を 9 に伏せた形</b>が読み取りの改善用に自動で記録されます（金額・社名・メールアドレスは残りません）。 <button type="button" class="ei-unread-copy" onclick="eiCopyUnread()">📋 改善用にコピー</button></p></details>';
    };
    // 説明（? の中へ）
    const hint = document.getElementById('eiHelpHint');
    if (hint) hint.innerHTML = '<p class="ei-hint">💡 通常は単価が仕入・売の両方に入ります（粗利0）。仕入額が分かる場合は挿入後に修正してください。' +
      (_svCtx ? '' : '「⋯」の「💰 単価を売値として取り込む」をONにすると、単価は売値としてのみ登録され、挿入後に仕入単価を入力すれば乗せ幅が自動算出されます。') +
      '「課税」（行の ▸ の中）は本文の語（[課税]・課税対象・税別・非課税・免税 等）から判定した結果です。違う行はチェックで直してください。「確かめる」の札がある行は品名・金額を必ず確認してください。</p>';
    // 新規案件として展開するときだけ使う欄（下の帯の上）
    if (meta) meta.innerHTML = '<span class="ei-newmeta-h">🆕 新規案件</span>' +
      '<label class="ei-f-meta">お客様 <input type="text" id="eiF-customer" value="' + _esc(fields.customer || '') + '"></label>' +
      '<label class="ei-f-meta">REF# <input type="text" id="eiF-ref" value="' + _esc(fields.ref || '') + '"></label>' +
      '<label class="ei-f-meta">有効期限 <input type="date" id="eiF-valid" value="' + _esc(fields.validUntil || '') + '"></label>';
    // 一括設定（右の見出しの「一括設定 ▾」）
    if (bulk) { bulk.hidden = true; bulk.innerHTML = '<label>サブコン（全行） <input type="text" id="eiBulkSv" list="svSuggestions" value="' + _esc(_svName()) + '" placeholder="例）〇〇物流"></label>' +
      '<button type="button" class="ei-bulk-sv-btn" onclick="eiApplyBulkSv()" title="入力したサブコン名を全行に反映します（個別に直したい行は挿入前に上書き可能）">全行に設定</button>' +
      '<label class="ei-bulk-tax"><input type="checkbox" id="eiTaxAll" onchange="eiToggleAllTax(this.checked)"> 全行を課税にする</label>'; }
    if (head) head.innerHTML = '<b class="ei-rh-t">② 読み取った明細</b><span class="ei-rh-meta">' + items.length + ' 行 ・ 行を押すと、左のメールのその行に色が付きます</span><span class="ei-head-sp"></span>' +
      (items.length ? '<button type="button" class="ei-fchip ei-fchip-need" data-f="need" onclick="eiFilter(\'need\')">確かめる行 <b class="ei-cnt-need">0</b></button><button type="button" class="ei-fchip on" data-f="all" onclick="eiFilter(\'all\')">すべて <b class="ei-cnt-all">' + items.length + '</b></button>' +
      '<button type="button" class="ei-link ei-all-btn" onclick="eiToggleAllRows(this)" aria-expanded="false" title="どの行も、カテゴリ・サブコン・グループ・課税・読み方を開く／閉じる">▸ すべて開く</button>' +
      '<button type="button" class="ei-link ei-bulk-btn" onclick="eiToggleBulk()" aria-expanded="false">一括設定 ▾</button>' : '') +
      '<button type="button" class="ei-fchip ei-src-chip" onclick="eiToggleSrc()">✉ 元のメール</button>';
    if (!items.length && !rems.length) {
      wrap.innerHTML = '<div class="preset-empty">明細行を抽出できませんでした。<br><small>金額（¥1,234 / 100 USD 等）を含む行が対象です。書式を確認するか、「🤖 AI で読む」をお試しください。</small></div>' + unreadHtml(0);
      document.getElementById('eiActions').hidden = true;
      _wireReview(wrap);
      _markSrcLinks();
      return;
    }
    const confTxt = c => c === 'high' ? '高' : c === 'mid' ? '中' : '要確認';
    let html = '';
    if (!items.length) html += '<div class="ei-rem-only">💡 明細行は抽出できませんでした。リマークだけを取り込めます（下のリマーク候補）。</div>';
    const rateGuide = '<details class="ei-rate-guide"><summary title="✅と❌の選び方">?</summary><div><p><b>✅ 合っている</b>：品名・数量・単位・通貨・金額が、<u>どれも直さなくてよい</u>とき。覚えさせると、同じ書き方の行が次回から確かめる札なしになります。</p><p><b>❌ 明細ではない</b>：費用の行ではないものが読まれたとき（合計・挨拶・署名・日付・電話・住所・注意書きなど）。覚えさせると、同じ書き方の行が次回から自動で除外されます。</p><p><b>直したとき</b>：品名・カテゴリ・単位を直した行は、✅は押せません（直した内容は自動で「直した例」として記録されます）。</p><p><b>迷ったとき</b>：何も押さなくて大丈夫です。</p></div></details>';
    if (items.length) html += '<table class="ei-table' + (_svCtx ? ' ei-has-rate' : '') + '"><thead><tr>' +
      '<th class="ei-c-chk"><input type="checkbox" id="eiChkAll" checked onchange="eiToggleAll(this.checked)" aria-label="すべて挿入する"></th>' +
      '<th class="ei-c-name">品名</th><th class="ei-c-qty">数量</th><th class="ei-c-unit">単位</th><th class="ei-c-ccy">通貨</th><th class="ei-c-price">単価</th><th class="ei-c-note">備考</th><th class="ei-c-st">確かめる</th>' +
      (_svCtx ? '<th class="ei-c-rate" title="この行の解析結果を評価します。✅合っている／❌明細ではない（押したあと「覚える」で次回から反映）">評価 ' + rateGuide + '</th>' : '') +
      '<th class="ei-c-tog"><span class="ei-sr">詳細</span></th></tr></thead><tbody>';
    let curGroup = '';
    let gi = -1;
    entries.forEach(e => {
      if (e._kind === 'group') { curGroup = e.label; return; }
      gi++;
      const cat = e.ruleCat || inferCat(e.name);
      const flags = (e.cond ? '都度 ' : '') + (e.ref ? '参考 ' : '') + (e.actual ? '実費 ' : '') + (e.pct != null ? '％ ' + e.pct + '%' + (e.pctOf ? '（' + e.pctOf + ' の）' : '') + (_isInsPct(e) ? '→保険料の計算 ' : ' ') : '') + (e.priceHi != null ? '幅〜' + Math.round(e.priceHi * 100) / 100 : '') + (e.ccyAssumed ? ' 通貨は既定' : '') + (e.ai ? ' 🤖AI' : '') + (e.noCcy ? ' ⚠通貨なし（確認）' : '') + (e.ruleHit ? ' 🧠置換' : '') + (e.okHit ? ' ✅確認済みの形' : '') + (e.masterHit ? ' 📚マスター名' : '') + (e.unitMaster ? ' 📚単位' : '') + (e.unitFilled ? ' 単位は既定' : '');
      const ln = e.ln != null && e.ln >= 0 ? e.ln : _findSrcLine(e.src || e.name, lines, true);
      html += `<tr data-gi="${gi}" data-ln="${ln >= 0 ? ln : ''}" data-ai="${e.ai ? '1' : ''}" data-chk="${_esc(_checkWord(e))}" data-src="${_esc(e.src || '')}" data-un-auto="${e.unitFilled ? '1' : ''}" data-orig-name="${_esc(e.origName || e.name)}" data-orig-cat="${_esc(cat)}" data-orig-unit="${_esc(e.unit || '')}" data-base-name="${_esc(e.name || '')}" data-base-cat="${_esc(cat)}" data-base-unit="${_esc(e.unit || '')}" class="ei-row ei-${e.conf}">` +
        `<td class="ei-c-chk"><input type="checkbox" class="ei-chk" checked aria-label="この行を挿入する"></td>` +
        `<td class="ei-c-name"><input type="text" class="ei-in ei-name" value="${_esc(e.name)}" list="nmSuggestions" aria-label="品名"></td>` +
        `<td class="ei-c-qty"><input type="number" class="ei-in ei-qty" value="${e.qty ?? ''}" step="any" aria-label="数量"></td>` +
        `<td class="ei-c-unit"><input type="text" class="ei-in ei-unit" value="${_esc(e.unit || '')}" list="unit-list" aria-label="単位"></td>` +
        `<td class="ei-c-ccy"><input type="text" class="ei-in ei-ccy" value="${_esc(e.noCcy ? '' : (e.ccy || 'JPY'))}" list="eiCcyList" placeholder="通貨" aria-label="通貨"></td>` +
        `<td class="ei-c-price"><input type="number" class="ei-in ei-price" value="${e.price != null ? Math.round(e.price * 10000) / 10000 : ''}" step="any" aria-label="単価"${e.pct != null ? ` placeholder="${_esc(e.pct + '%')}" title="${_esc(e.pct + '%' + (e.pctOf ? '（' + e.pctOf + ' の）' : '') + '：空のまま挿入すると「％の計算」の行になります（数字を入れるとその金額の行）')}"` : e.actual ? ' placeholder="実費" title="実費：空のまま挿入すると実費の行になります"' : ''}></td>` +
        `<td class="ei-c-note"><textarea class="ei-in ei-note" rows="1" placeholder="備考（任意）" aria-label="備考">${_esc(e.note || '')}</textarea></td>` +
        `<td class="ei-c-st"><div class="ei-st-box"><span class="ei-conf ei-conf-${e.conf}" hidden>${confTxt(e.conf)}</span></div></td>` +
        (_svCtx ? `<td class="ei-c-rate ei-rate-cell"><button type="button" class="ei-rate-btn" data-k="ok" onclick="eiRate(this,'ok')" title="この行の読み取りは合っている（覚えると、同じ形の行は次回から確かめる札なしになります）" aria-label="合っている">✅</button><button type="button" class="ei-rate-btn" data-k="ng" onclick="eiRate(this,'ng')" title="明細ではない行（覚えると、同じ形の行は次回から自動で除外されます）" aria-label="明細ではない">❌</button><span class="ei-edited-tag" hidden title="品名・カテゴリ・単位を直した行です。直した内容が「直した例」として記録されるので、✅は不要です">✏️ 修正済み</span></td>` : '') +
        `<td class="ei-c-tog"><button type="button" class="ei-tog" onclick="eiToggleRow(this)" aria-expanded="false" title="カテゴリ・サブコン・グループ・課税・読み方">▸</button></td>` +
        `<td class="ei-dt">` +
          `<label class="ei-dt-f"><span>カテゴリ</span><select class="ei-in ei-cat">${_catOptions(cat)}</select></label>` +
          `<label class="ei-dt-f"><span>サブコン</span><input type="text" class="ei-in ei-sv" value="${_esc(_svName())}" list="svSuggestions" placeholder="任意"></label>` +
          `<div class="ei-dt-f ei-group-cell"><span>グループ（パターン）</span><div class="ei-dt-g"><input type="text" class="ei-in ei-group" value="${_esc(curGroup)}" placeholder="なし" title="挿入時：小計行のラベル、かつ各行の「パターン（任意）」に登録されます（空欄可）"><button type="button" class="ei-group-pattern-btn" title="同じグループのチェック済み行を「行パターン」として登録" onclick="eiSaveGroupAsPattern(this)">🔖</button></div></div>` +
          `<label class="ei-dt-f ei-tax-cell"><span>課税</span><span class="ei-dt-tax"><input type="checkbox" class="ei-tax"${e.taxed ? ' checked' : ''} title="${e.taxSrc === 'on' ? '本文の語（[課税]・課税対象・税別 等）から課税と判定' : e.taxSrc === 'off' ? '本文の語（非課税・免税 等）から非課税と判定' : '判定できなかったため非課税（必要ならチェック）'}"> 課税</span></label>` +
          `<div class="ei-dt-f"><span>読み方</span><span class="ei-flags" title="解析されたフラグ（都度/参考/実費など）">${_esc(flags.trim() || '—')}</span></div>` +
        `</td></tr>`;
    });
    if (items.length) html += '</tbody></table>';
    if (items.some(e => e && e.ai)) html += '<p class="ai-safe-note ei-ai-rows-note">🤖 の札の行は AI が読んだ結果です。まちがえていることがあるので、金額・通貨・数量・単位を元のメールと見比べてから挿入してください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></p>';
    html += unreadHtml(items.length);
    if (_parsed.ignored && _parsed.ignored.length) html += '<details class="ei-ignored"><summary>🚫 ルールで除外した行（' + _parsed.ignored.length + ' 件）</summary><ul>' + _parsed.ignored.slice(0, 12).map(x => '<li data-ln="' + _findSrcLine(x.src, lines) + '">' + _esc(x.src) + '</li>').join('') + '</ul><p>このサブコンの「取り込まない行」のルールに当たった行です。元に戻すときは、マスター管理のサブコン詳細「メール取込ルール」から外してください。</p></details>';
    html += _remarksHtml(items, rems);
    html += '<datalist id="eiCcyList">' + CCY_LIST.map(c => `<option value="${c}">`).join('') + '</datalist>';
    wrap.innerHTML = html;
    _wireReview(wrap);
    _markSrcLinks();
    if (typeof window.arMarkUnregistered === 'function') wrap.querySelectorAll('.ei-name').forEach(i => window.arMarkUnregistered(i, 'nm'));   // マスターに無い品名に印
    wrap.querySelectorAll('.ei-table tbody tr').forEach(tr => { _refreshRowState(tr); _fitNote(tr.querySelector('.ei-note')); });
    document.getElementById('eiActions').hidden = false;
    _updateInsertTarget();
    _refreshCounts();
  }
  // 備考：ふだんは 2 行まで、フォーカスすると全部
  function _fitNote(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    const lh = 18, pad = 10;
    const full = ta.scrollHeight;
    const phone = window.matchMedia && window.matchMedia('(max-width: 600px)').matches;   // スマホは全部見せる
    ta.style.height = (phone || document.activeElement === ta ? full : Math.min(full, lh * 2 + pad)) + 'px';
  }
  function _wireReview(wrap) {
    wrap.onchange = ev => { eiOnReviewChange(ev); const tr = ev.target.closest && ev.target.closest('tr.ei-row'); if (tr) _refreshRowState(tr); _refreshCounts(); };   // 品名・単位を直したら、マスターに合わせる
    wrap.oninput = ev => { const t = ev.target; if (t.classList.contains('ei-note')) _fitNote(t); if (t.classList.contains('ei-ccy')) { const tr = t.closest('tr.ei-row'); if (tr) { _refreshRowState(tr); if (t.value.trim()) t.classList.remove('ei-need'); } _refreshCounts(); } };
    wrap.onclick = _onReviewClick;
    if (wrap.__eiFocusWired) return;
    wrap.__eiFocusWired = true;
    wrap.addEventListener('focusin', ev => { const t = ev.target; const tr = t.closest && t.closest('.ei-table tbody tr'); if (tr) _selectRow(tr, true); if (t.classList && t.classList.contains('ei-note')) _fitNote(t); const li = t.closest && t.closest('.ei-unread li, .ei-remarks tr[data-ln]'); if (li && li.dataset.ln !== '' && li.dataset.ln !== '-1') _hiliteSrc(parseInt(li.dataset.ln, 10), true); });
    wrap.addEventListener('focusout', ev => { const t = ev.target; if (t.classList && t.classList.contains('ei-note')) setTimeout(() => _fitNote(t), 0); });
  }
  function _onReviewClick(ev) {
    {
      const t = ev.target;
      const tr = t.closest && t.closest('.ei-table tbody tr'); if (tr) { _selectRow(tr, true); return; }
      const li = t.closest && t.closest('.ei-unread li[data-ln], .ei-remarks tr[data-ln]'); if (li && li.dataset.ln !== '' && li.dataset.ln !== '-1') _hiliteSrc(parseInt(li.dataset.ln, 10), true);
    }
  }
  // 左のメールの行を押すと、右のその明細へ移る（逆向き）
  // 左の元のメールの各行に、つながっている先の印を付ける（→ 明細 N ／ → リマーク ／ ⚠ 読めず ／ 🚫 除外）
  function _srcLinkOf(ln) {
    const q = sel => [...document.querySelectorAll(sel)];
    const rows = q('#eiReviewWrap .ei-table tbody tr[data-ln="' + ln + '"]');
    if (rows.length) return { kind: 'item', el: rows[0], label: '→ 明細 ' + rows.map(tr => (+tr.dataset.gi) + 1).join('・') };
    const rem = q('#eiReviewWrap .ei-remarks tr[data-ln="' + ln + '"]');
    if (rem.length) return { kind: 'rem', el: rem[0], label: '→ リマーク' };
    const un = q('#eiReviewWrap .ei-unread li[data-ln="' + ln + '"]');
    if (un.length) return { kind: 'unread', el: un[0], label: '⚠ 読めず' };
    const ig = q('#eiReviewWrap .ei-ignored li[data-ln="' + ln + '"]');
    if (ig.length) return { kind: 'ignored', el: ig[0], label: '🚫 除外' };
    return null;
  }
  function _markSrcLinks() {
    document.querySelectorAll('#eiSrcLines li[data-ln]').forEach(li => {
      li.querySelector('.ei-lk')?.remove();
      const t = li.querySelector('.ei-lt'); if (!t || !t.textContent.trim()) return;
      const lk = _srcLinkOf(li.dataset.ln);
      li.dataset.link = lk ? lk.kind : '';
      if (!lk) return;
      const sp = document.createElement('span');
      sp.className = 'ei-lk ei-lk-' + lk.kind; sp.textContent = lk.label;
      li.appendChild(sp);
    });
  }
  function _flashSel(el) {
    document.querySelectorAll('#eiReviewWrap .ei-lk-sel').forEach(x => x.classList.remove('ei-lk-sel'));
    el.classList.add('ei-lk-sel');
  }
  function _wireSrc() {
    const ol = document.getElementById('eiSrcLines'); if (!ol || ol.__wired) return;
    ol.__wired = true;
    ol.addEventListener('click', ev => {
      const li = ev.target.closest('li[data-ln]'); if (!li) return;
      if (String(window.getSelection ? window.getSelection() : '').length) return;   // 文字を選んでいるときは動かさない（コピーの邪魔をしない）
      const ln = li.dataset.ln, n = parseInt(ln, 10);
      const lk = _srcLinkOf(ln);
      _hiliteSrc(n, false);
      if (!lk) {   // どこにもつながらない行
        if (!li.querySelector('.ei-lt')?.textContent.trim()) return;
        li.querySelector('.ei-src-none')?.remove();
        const sp = document.createElement('span');
        sp.className = 'ei-src-none'; sp.textContent = 'この行からは何も読んでいません';
        li.appendChild(sp);
        setTimeout(() => sp.remove(), 2500);
        return;
      }
      if (lk.kind === 'item') {
        const tr = lk.el;
        if (tr.offsetParent === null) eiFilter('all');
        _selectRow(tr, false);
        tr.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        tr.querySelector('.ei-name')?.focus({ preventScroll: true });
      } else if (lk.kind === 'rem') {
        _flashSel(lk.el);
        lk.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        lk.el.querySelector('.ei-rem-text')?.focus({ preventScroll: true });
      } else {
        const det = lk.el.closest('details'); if (det) det.open = true;
        _flashSel(lk.el);
        lk.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      _hiliteSrc(n, false);
      eiToggleSrc(false);
    });
  }

  // 📝 リマーク候補（1 行ずつ：チェック・文・付ける先の札。文は直せる）
  //  付ける先：「全体リマーク」（見積全体の条件・リマーク欄へ追記）／「明細：品名」（その明細行の備考へ追記）
  function _remarksHtml(items, rems) {
    if (!rems.length) return '';
    const opts = sel => '<option value="g"' + (sel == null ? ' selected' : '') + '>全体リマーク</option>' +
      items.map((it, gi) => '<option value="' + gi + '"' + (sel === gi ? ' selected' : '') + '>明細' + (gi + 1) + '：' + _esc(String(it.name || '').slice(0, 30)) + '</option>').join('');
    let h = '<div class="ei-remarks"><div class="ei-rem-head"><label class="ei-rem-allbox"><input type="checkbox" id="eiRemAll" checked onchange="document.querySelectorAll(\'#eiReviewWrap .ei-rem-chk\').forEach(c=>{c.checked=this.checked});document.getElementById(\'eiReviewWrap\').dispatchEvent(new Event(\'change\'))" aria-label="リマークをすべて選ぶ"></label><b>📝 リマーク候補</b>' +
      '<span class="ei-rem-hint">' + rems.length + ' 件 ・ 付ける先の札を押すと、全体リマーク／特定の明細の備考を選べます（文は直せます）</span></div>' +
      '<table class="ei-rem-table"><tbody>';
    rems.forEach((r, i) => {
      h += '<tr data-ri="' + i + '" data-ln="' + (r.ln != null && r.ln >= 0 ? r.ln : '') + '"><td class="ei-rem-c1"><input type="checkbox" class="ei-rem-chk" checked aria-label="このリマークを入れる"></td>' +
        '<td class="ei-rem-c2"><input type="text" class="ei-in ei-rem-text" value="' + _esc(r.text) + '" aria-label="リマークの文"></td>' +
        '<td class="ei-rem-c3"><select class="ei-in ei-rem-to" aria-label="付ける先">' + opts(r.itemIdx) + '</select></td></tr>';
    });
    return h + '</tbody></table></div>';
  }
  // チェックされたリマーク → { global: [文], perItem: { gi: [文] }, count }。付け先の明細が外されていれば全体へ（品名つき）
  function _gatherRemarks(checkedGi) {
    const items = (_parsed?.entries || []).filter(e => e._kind === 'item');
    const out = { global: [], perItem: {}, count: 0 };
    document.querySelectorAll('#eiReviewWrap .ei-remarks tbody tr').forEach(tr => {
      if (!tr.querySelector('.ei-rem-chk')?.checked) return;
      const text = (tr.querySelector('.ei-rem-text')?.value || '').trim();
      if (!text) return;
      const to = tr.querySelector('.ei-rem-to')?.value || 'g';
      out.count++;
      if (to === 'g') { out.global.push(text); return; }
      const gi = parseInt(to, 10);
      if (checkedGi.has(gi)) (out.perItem[gi] = out.perItem[gi] || []).push(text);
      else out.global.push((items[gi] && items[gi].name ? items[gi].name + '：' : '') + text);
    });
    return out;
  }
  // 全体リマーク欄（#remarkTextarea）へ追記。すでにある同じ文は重ねない（「※」・空白の違いは無視）。追記した件数を返す
  function _applyGlobalRemarks(lines) {
    const ta = document.getElementById('remarkTextarea');
    if (!ta || !lines.length) return 0;
    const norm = t => String(t || '').replace(/^[\s　]*※[\s　]*/, '').replace(/[\s　]+/g, '').toLowerCase();
    const have = new Set(ta.value.split('\n').map(norm).filter(Boolean));
    const add = [];
    lines.forEach(l => { const k = norm(l); if (k && !have.has(k)) { have.add(k); add.push(l.trim()); } });
    if (!add.length) return 0;
    const cur = ta.value.replace(/\s+$/, '');
    ta.value = (cur ? cur + '\n' : '') + add.join('\n');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    if (typeof window.syncRemarkChips === 'function') window.syncRemarkChips();
    return add.length;
  }

  // 「この見積へ挿入」の挿入先（＝今エディタで開いている見積名）を明示
  function _updateInsertTarget() {
    const el = document.getElementById('eiInsertTarget');
    if (!el) return;
    const nameEl = document.getElementById('currentQuoteName');
    // currentQuoteName は hidden 属性で「新規見積」を表す。表示名があればそれを使う
    const label = (nameEl && !nameEl.hidden && nameEl.textContent.trim())
      ? nameEl.textContent.trim()
      : '📝 新規見積（未保存）';
    el.textContent = '挿入先：' + label;
  }

  function eiToggleAllTax(on) {
    document.querySelectorAll('#eiReviewWrap .ei-tax').forEach(c => { c.checked = on; });
  }
  function eiToggleAll(on) {
    document.querySelectorAll('#eiReviewWrap .ei-chk').forEach(c => { c.checked = on; });
  }

  // 「サブコン一括設定」：入力したサブコン名を表の全行へ反映（個別に違う行は挿入前に直接編集可）
  function eiApplyBulkSv() {
    const v = (document.getElementById('eiBulkSv')?.value || '').trim();
    if (!v) return;
    document.querySelectorAll('#eiReviewWrap .ei-sv').forEach(el => { el.value = v; });
  }

  // 挿入する行のうち、ルール（呼び名の置き換え）が当たった行の呼び名キー（同じルールが複数行に当たれば重ねて返す）
  function _usedRuleKeys() {
    const items = (_parsed && _parsed.entries || []).filter(e => e._kind === 'item');
    return [..._checkedItemSet()].map(gi => items[gi] && items[gi].ruleKey).filter(Boolean);
  }
  // 使ったルールの回数・最後に使った日を記録する。ほかの人の保存と食い違わないよう、保存の直前に最新を読み直す。失敗しても何も出さない
  async function _bumpRuleUse(canon, keys, extra) {
    try {
      extra = extra || {};
      if (!canon || (!keys.length && !(extra.ok || []).length && !(extra.ignore || []).length)) return;
      const r = _rulesOf(canon), today = _todayIso();
      let hit = 0;
      (extra.ok || []).forEach(k => { const a = r.ok.find(x => x.key === k); if (a) { a.n = (a.n || 0) + 1; a.last = today; hit++; } });
      (extra.ignore || []).forEach(k => { const a = r.ignore.find(x => x.key === k); if (a) { a.n = (a.n || 0) + 1; a.last = today; hit++; } });
      keys.forEach(k => { const a = r.aliases.find(x => _nzs(x.from) === k); if (a) { a.n = (a.n || 0) + 1; a.last = today; hit++; } });
      if (hit) await _saveRules(canon, r);
    } catch (e) { /* 記録できなくても取込は成功のまま */ }
  }

  // ====== サブコン見出しから開く（そのサブコン専用の取込）======
  // 📥 案件チャットに届いたメールから開く（js/quote/ops-mail.js の［見積に取り込む］）：本文を貼った状態の「① 貼る」から始める
  //   opt.sv＝差出人がマスターのサブコンと分かったときの会社名（サブコン専用の入口で開く）。読み取るのは人が［読み取る］を押してから
  function eiOpenWithText(text, opt) {
    opt = opt || {};
    if (_isViewMode()) { if (window.quoteShowToast) quoteShowToast('🔒 閲覧モードです。「✏️ 編集」を押してから取り込んでください', 'warn'); return; }
    _resetImportBody();
    if (opt.sv) eiOpenForSubcon(opt.sv); else openEmailImport();
    _parsed = null; eiGoStep('paste');
    const t = document.getElementById('eiText');
    if (t) { t.value = String(text || ''); t.dispatchEvent(new Event('input', { bubbles: true })); setTimeout(() => t.focus(), 60); }
  }
  function eiOpenForSubcon(canon) {
    canon = String(canon || '').trim();
    if (!canon) return;
    if (_isViewMode()) { if (window.quoteShowToast) quoteShowToast('🔒 閲覧モードです。「✏️ 編集」を押してから取り込んでください', 'warn'); return; }
    openEmailImport(canon);
    _svCtx = { canon };
    document.getElementById('emailImportBox')?.classList.add('ei-sv-ctx');
    const t = document.getElementById('eiTitle'); if (t) t.textContent = '📩 メール取込';
    const d = document.getElementById('eiDesc');
    if (d) d.textContent = '「' + canon + '」からのメール（見積）を貼り付けて「読み取る」を押してください。取り込んだ行は、このサブコンの明細グループに入ります。直した内容と ✅❌ の評価は、下の「🧠 修正と評価をルールとして覚える」で、次回から自動で直ります（チーム共有）。';
    eiSetMode('cur');
    _renderSvCtx();
  }
  // 📄 旧フォーマットの見積書の明細を確かめる（old-quote-import.js から）：いつもの取込の確認画面に、旧見積用のルール・✅❌・［🧠 覚える］を付けて開く
  //   行のサブコン欄は空のまま（旧見積の明細は特定のサブコンのものではない）。売値モードなど ⋯ の中身はいつもどおり使える
  function eiOpenForOldQuote() {
    if (_isViewMode()) { if (window.quoteShowToast) quoteShowToast('🔒 閲覧モードです。「✏️ 編集」を押してから取り込んでください', 'warn'); return false; }
    openEmailImport(OQ_KEY);
    _svCtx = { canon: OQ_KEY, oq: true };
    document.getElementById('emailImportBox')?.classList.add('ei-oq-ctx');
    const d = document.getElementById('eiDesc');
    if (d) d.textContent = '旧フォーマットの見積書から AI が読んだ明細です。品名・単位を直したり、行の ✅（合っている）／❌（明細ではない）を押したりすると、挿入するときに「旧見積の読み取りルール」として覚え、次の旧見積から自動で直ります（チーム共有）。覚えたルールは AI の読み取りにも使います。';
    eiSetMode('cur');
    _renderSvCtx();
    return true;
  }
  // AI（旧見積の読み取り）へ渡すルール：言い換え（よく使うものから 80 件）と、明細ではない行の品名（40 件）。数字は入れない
  function eiOqHints() {
    const r = _rulesOf(OQ_KEY), cut = (v, n) => String(v || '').replace(/[\t\r\n]+/g, ' ').trim().slice(0, n);
    const aliases = r.aliases.filter(a => a.from && a.to && _nzs(a.from) !== _nzs(a.to)).sort((x, y) => (y.n || 0) - (x.n || 0)).slice(0, 80)
      .map(a => ({ from: cut(a.from, 60), to: cut(a.to, 60), unit: cut(a.unit, 20) }));
    const seen = new Set(), ignore = [];
    r.ignore.forEach(x => { const nm = cut(String(x.shape || '').split('\t')[0].replace(/9+/g, '').replace(/[\s.,:：、]+$/, ''), 60); const k = _nzs(nm); if (nm && !/^[\s9.,\-]*$/.test(nm) && !seen.has(k)) { seen.add(k); ignore.push(nm); } });
    return { aliases, ignore: ignore.slice(0, 40) };
  }
  function _renderSvCtx() {
    const box = document.getElementById('emailImportBox'); if (box && !_svCtx) box.classList.remove('ei-sv-ctx');
    if (box && !(_svCtx && _svCtx.oq)) box.classList.remove('ei-oq-ctx');
    const wrap = document.getElementById('eiSvCtx'); if (!wrap) return;
    _updateRulesBtn();
    if (!_svCtx) { wrap.hidden = true; wrap.innerHTML = ''; return; }
    if (_svCtx.oq) {   // 旧見積はマスターの詳細画面が無いので、引き出しに「マスターのメール取込ルール」と同じ一覧（直す・外す・古いものの整理）を出す
      wrap.hidden = false;
      wrap.innerHTML = '<div class="ei-oq-rules-h">🧠 旧フォーマットの見積書の読み取りルール（チーム共有・AI の読み取りにも使います）</div><div class="ir-section ir-panel ei-oq-rules"></div>';
      eiMountRulesPanel(wrap.querySelector('.ei-oq-rules'), OQ_KEY);
      return;
    }
    const r = _rulesOf(_svCtx.canon);
    const ccyOpts = '<option value="">（なし）</option>' + CCY_LIST.map(c => '<option' + (r.ccy === c ? ' selected' : '') + '>' + c + '</option>').join('');
    const list = r.aliases.length
      ? '<ul class="ei-rule-list">' + r.aliases.map((a, i) => '<li><span>' + _esc(a.from) + ' → <b>' + _esc(a.to) + '</b>' + (a.cat ? ' <i>[' + _esc(a.cat) + ']</i>' : '') + '</span><button type="button" onclick="eiRuleDel(' + i + ')" title="このルールを外す">✕</button></li>').join('') + '</ul>'
      : '<div class="ei-rule-none">呼び名の置き換えルールはまだありません（確認画面で直して「覚える」を押すと増えます）</div>';
    wrap.hidden = false;
    wrap.innerHTML = '<details class="ei-rules" open><summary>🧠 「' + _esc(_svCtx.oq ? '旧フォーマットの見積書' : _svCtx.canon) + '」の読み取りルール（置き換え ' + r.aliases.length + ' 件' + (r.ccy ? '・既定の通貨 ' + _esc(r.ccy) : '') + (r.unit ? '・既定の単位 ' + _esc(r.unit) : '') + (r.qtyAsUnit ? '・数量付きの金額は単価' : '') + '）</summary>' +
      '<div class="ei-rule-row"><label>既定の通貨 <select id="eiRuleCcy">' + ccyOpts + '</select></label>' +
      '<label>既定の単位 <input type="text" id="eiRuleUnit" value="' + _esc(r.unit) + '" placeholder="例）20\'GP"></label>' +
      '<button type="button" class="ei-rule-save" onclick="eiRuleSaveDefaults()">保存</button></div>' +
      '<p class="ei-rule-help">既定の通貨を決めると、通貨が書かれていない数字（例：<code>海上運賃 1200 /20GP</code>）も、その通貨の金額として読みます（確度は「要確認」）。</p>' +
      list + (r.at ? '<div class="ei-rule-meta">最終更新 ' + _esc(String(r.at).slice(0, 10)) + (r.by ? '・' + _esc((typeof window.cloudNameFor === 'function' && window.cloudNameFor(r.by)) || r.by) : '') + '</div>' : '') +
      '</details><div class="ei-props" data-sv="' + _esc(_svCtx.canon) + '"></div>';
    _mountProposals(wrap.querySelector('.ei-props'), _svCtx.canon, () => _renderSvCtx());
  }

  // ====== AI が作ったルールの「案」（email_rule_proposals・docs/sql/email-rule-proposals.sql）======
  //  AI は案を出すだけ。採用するかどうかは人が決め、採用したときだけ、このサブコンのルールに足す
  let _propOff = false;
  const _PROP_KIND = { alias: '呼び名の置き換え', ignore: '取り込まない行の形', ccy: '既定の通貨', unit: '既定の単位', qty_as_unit: '数量付きの金額は単価' };
  async function _loadProposals(canon) {
    if (_propOff || !canon) return [];
    const c = typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null;
    const me = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null;
    if (!c || !me) return [];
    try {
      const { data, error } = await c.from('email_rule_proposals').select('id,sv,kind,key,payload,reason,created_at').eq('sv', canon).eq('status', 'pending').order('created_at', { ascending: true }).limit(50);
      if (error) { if (/PGRST20[0-9]|42P01|does not exist|could not find/i.test(String(error.code || '') + ' ' + String(error.message || ''))) _propOff = true; return []; }
      return data || [];
    } catch (e) { return []; }
  }
  function _propText(p) {
    const v = p.payload || {};
    if (p.kind === 'alias') return _esc(v.from || '') + ' → <b>' + _esc(v.to || '') + '</b>' + (v.cat ? ' <i>[' + _esc(v.cat) + ']</i>' : '') + (v.unit ? ' <i>単位 ' + _esc(v.unit) + '</i>' : '');
    if (p.kind === 'ignore') return '<code>' + _esc(v.shape || '') + '</code>';
    if (p.kind === 'ccy') return '<b>' + _esc(v.ccy || '') + '</b>';
    if (p.kind === 'unit') return '<b>' + _esc(v.unit || '') + '</b>';
    if (p.kind === 'qty_as_unit') return v.on === false ? 'しない' : 'する';
    return '';
  }
  function _applyProposal(r, p) {
    const v = p.payload || {};
    if (p.kind === 'alias') { if (!v.from || !v.to) return false; _upsertAlias(r.aliases, { from: String(v.from), to: String(v.to), cat: String(v.cat || ''), unit: String(v.unit || '') }); return true; }
    if (p.kind === 'ignore') { if (!v.shape) return false; _upsertShape(r.ignore, String(v.shape)); return true; }
    if (p.kind === 'ccy') { if (!/^[A-Z]{3}$/.test(String(v.ccy || ''))) return false; r.ccy = String(v.ccy); return true; }
    if (p.kind === 'unit') { if (!v.unit) return false; r.unit = String(v.unit); return true; }
    if (p.kind === 'qty_as_unit') { r.qtyAsUnit = v.on !== false; return true; }
    return false;
  }
  async function _decideProposal(id, status) {
    const c = typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null;
    if (!c) return false;
    try { const { error } = await c.rpc('email_rule_decide', { p_id: id, p_status: status }); return !error; } catch (e) { return false; }
  }
  async function _mountProposals(el, canon, after) {
    if (!el) return;
    const list = await _loadProposals(canon);
    if (!el.isConnected) return;
    if (!list.length) { el.innerHTML = ''; el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = '<div class="ei-props-h">🤖 AI からのルールの案（' + list.length + ' 件）<span>採用するとこのサブコンのルールに入ります。合っていなければ却下してください。</span></div>' +
      '<p class="ai-safe-note">AI が過去の評価から作った案です。まちがえていることがあるので、内容を確かめてから採用してください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></p>' +
      list.map(p => '<div class="ei-prop" data-id="' + _esc(String(p.id)) + '"><span class="ei-prop-k">' + _esc(_PROP_KIND[p.kind] || p.kind) + '</span>' +
        '<span class="ei-prop-v">' + _propText(p) + '</span>' + (p.reason ? '<span class="ei-prop-r">' + _esc(p.reason) + '</span>' : '') +
        '<button type="button" class="ei-prop-ok">採用</button><button type="button" class="ei-prop-ng">却下</button></div>').join('');
    el.onclick = async e => {
      const b = e.target.closest('.ei-prop-ok, .ei-prop-ng'); if (!b) return;
      const row = b.closest('.ei-prop'), p = list.find(x => String(x.id) === row.dataset.id); if (!p) return;
      row.querySelectorAll('button').forEach(x => { x.disabled = true; });
      const accept = b.classList.contains('ei-prop-ok');
      if (accept) {
        const r = _rulesOf(canon);
        if (!_applyProposal(r, p) || !(await _saveRules(canon, r))) { row.querySelectorAll('button').forEach(x => { x.disabled = false; }); if (window.quoteShowToast) quoteShowToast('ルールに入れられませんでした', 'warning'); return; }
      }
      const ok = await _decideProposal(p.id, accept ? 'accepted' : 'rejected');
      if (window.quoteShowToast) quoteShowToast(accept ? '🤖 案を採用して、ルールに入れました' : '🤖 案を却下しました（同じ案はもう出ません）', ok ? 'success' : 'warning');
      if (typeof after === 'function') after(); else _mountProposals(el, canon);
    };
  }
  async function eiRuleSaveDefaults() {
    if (!_svCtx) return;
    const r = _rulesOf(_svCtx.canon);
    r.ccy = document.getElementById('eiRuleCcy')?.value || '';
    r.unit = (document.getElementById('eiRuleUnit')?.value || '').trim();
    if (await _saveRules(_svCtx.canon, r)) { if (window.quoteShowToast) quoteShowToast('🧠 既定の通貨・単位を保存しました（チーム共有）。「解析する」を押し直すと反映されます', 'success'); _renderSvCtx(); }
  }
  async function eiRuleDel(i) {
    if (!_svCtx) return;
    const r = _rulesOf(_svCtx.canon);
    const a = r.aliases[i]; if (!a) return;
    r.aliases.splice(i, 1);
    if (await _saveRules(_svCtx.canon, r)) { if (window.quoteShowToast) quoteShowToast('🧠 ルール「' + a.from + ' → ' + a.to + '」を外しました', 'info'); _renderSvCtx(); }
  }
  // 確認画面で直した内容（品名・カテゴリ）を、このサブコンのルールとして覚える
  // 確認画面の行の評価（✅合っている／❌明細ではない）。もう一度押すと取り消し。❌の行は挿入のチェックも外す
  function eiRate(btn, kind) {
    const tr = btn && btn.closest('tr'); if (!tr) return;
    if (kind === 'ok' && tr.dataset.edited === '1') { if (window.quoteShowToast) quoteShowToast('ℹ️ 直した行は ✅ を押せません（直した内容が「直した例」として記録されます）', 'info'); return; }
    const cur = tr.dataset.rate || '', next = cur === kind ? '' : kind;
    tr.dataset.rate = next;
    tr.classList.toggle('ei-rate-okrow', next === 'ok'); tr.classList.toggle('ei-rate-ngrow', next === 'ng');
    tr.querySelectorAll('.ei-rate-btn').forEach(b => b.classList.toggle('on', b.dataset.k === next));
    const chk = tr.querySelector('.ei-chk');
    if (chk) { if (next === 'ng') chk.checked = false; else if (cur === 'ng') chk.checked = true; }
    _refreshCounts();
    _eidSchedule();
  }
  // 「読み取れなかった行」を、今後は無視する形として覚える（その場で保存）
  async function eiIgnoreUnread(i, btn) {
    if (!_svCtx || !_parsed || !_parsed.unread) return;
    const line = _parsed.unread[i]; if (line == null) return;
    const r = _rulesOf(_svCtx.canon);
    _upsertShape(r.ignore, line);
    _recordFeedback([{ kind: 'ignore', shape: line }]);
    if (await _saveRules(_svCtx.canon, r)) {
      const li = btn && btn.closest('li');
      if (li) li.innerHTML = '<s>' + _esc(line) + '</s> 🚫 次回から無視します';
      _renderSvCtx();
    }
  }
  //  opts.auto＝挿入・新規展開のときに自動で呼ぶ（2026-12・押し忘れても直した内容が無駄にならないように）：
  //    覚えることが無ければ何も言わない／ルールが前と同じなら保存しない／サブコンを決めない取込でも、
  //    直した例（fix）は数字を伏せた形で共有の表へ記録する（ルールはサブコン専用の取込のときだけ）
  async function eiLearnFromCorrections(opts) {
    const auto = !!(opts && opts.auto);
    if (!_svCtx) {
      if (!auto) return;
      const fb = [];
      document.querySelectorAll('#eiReviewWrap .ei-table tbody tr').forEach(tr => {
        const src = tr.dataset.src || '', orig = (tr.dataset.origName || '').trim();
        const cur = (tr.querySelector('.ei-name')?.value || '').trim();
        const cat = tr.querySelector('.ei-cat')?.value || '', unit = (tr.querySelector('.ei-unit')?.value || '').trim();
        if (!src || !orig || !cur) return;
        if (cur !== orig || (cat && cat !== (tr.dataset.origCat || '')) || (unit && unit !== (tr.dataset.origUnit || '')))
          fb.push({ kind: 'fix', shape: src, hint: '解析=' + orig + ' / ' + (tr.dataset.origUnit || '') + ' 直し=' + cur + ' / ' + (cat || '') + ' / ' + unit });
      });
      _recordFeedback(fb);
      return { added: 0, fix: fb.length };
    }
    const canon0 = _svCtx.canon;   // 保存を待つ間に画面が閉じて _svCtx が空になっても、どのルールか分かるように控える
    const r = _rulesOf(canon0);
    const before = JSON.stringify({ a: r.aliases, i: r.ignore, o: r.ok });
    let added = 0;
    let ignN = 0, okN = 0;
    const fbItems = [];
    document.querySelectorAll('#eiReviewWrap .ei-table tbody tr').forEach(tr => {
      const rate = tr.dataset.rate || '', src = tr.dataset.src || '';
      if (rate === 'ng' && src) { fbItems.push({ kind: 'ignore', shape: src }); if (_upsertShape(r.ignore, src)) ignN++; return; }   // ❌＝明細ではない行の形（直した内容は覚えない）
      if (rate === 'ok' && tr.dataset.edited !== '1' && src && _upsertShape(r.ok, src)) okN++;
      const orig = (tr.dataset.origName || '').trim();
      const cur = (tr.querySelector('.ei-name')?.value || '').trim();
      const cat = tr.querySelector('.ei-cat')?.value || '';
      if (!orig || !cur) return;
      const unit = (tr.querySelector('.ei-unit')?.value || '').trim();
      const nameChanged = cur !== orig;
      const catChanged = cat && cat !== (tr.dataset.origCat || '');
      const unitChanged = unit && unit !== (tr.dataset.origUnit || '');   // 単位を直した行は、その単位も覚える
      if (src && (nameChanged || catChanged || unitChanged)) fbItems.push({ kind: 'fix', shape: src, hint: '解析=' + orig + ' / ' + (tr.dataset.origUnit || '') + ' 直し=' + cur + ' / ' + (cat || '') + ' / ' + unit });
      else if (rate === 'ok' && src) fbItems.push({ kind: 'ok', shape: src });   // 直さずに✅＝解析の正解例
      if (!nameChanged && !catChanged && !unitChanged) return;
      const na = { from: orig, to: cur, cat: cat || '' };
      if (unitChanged) na.unit = unit;   // 単位は、直した行だけ覚える（直していない行の単位で上書きしない）
      _upsertAlias(r.aliases, na);   // 同じ呼び名は更新（使った回数は引き継ぐ）
      added++;
    });
    _recordFeedback(fbItems);   // 待たない（共有の表が無くても取込は動く）
    if (auto) {
      if (JSON.stringify({ a: r.aliases, i: r.ignore, o: r.ok }) === before) return { added: 0 };   // もう覚えている（押したあと・何も直していない）
      const ok = await _saveRules(canon0, r);
      if (ok) _renderSvCtx();
      return { added: ok ? added + ignN + okN : 0, canon: canon0 };
    }
    if (!added && !ignN && !okN) { if (window.quoteShowToast) quoteShowToast('ℹ️ 覚えさせる内容がありません（品名・カテゴリ・単位を直すか、行の ✅／❌ を押してから押してください）', 'info'); return; }
    if (await _saveRules(_svCtx.canon, r)) {
      if (window.quoteShowToast) quoteShowToast('🧠 「' + (_svCtx.oq ? '旧フォーマットの見積書' : _svCtx.canon) + '」のルールとして覚えました（チーム共有）：' + [added ? '修正 ' + added + ' 件' : '', ignN ? '取り込まない行 ' + ignN + ' 件' : '', okN ? '確認済みの形 ' + okN + ' 件' : ''].filter(Boolean).join('・') + '。次回から自動で反映されます', 'success');
      _renderSvCtx();
    }
  }

  // ====== マスター管理（サブコン詳細）の「メール取込ルール」欄：ルールの確認・追加・直し・削除 ======
  //  取込ダイアログと同じ details.importRules を読み書きする（どちらから直しても同じ。チーム共有）
  function eiMountRulesPanel(el, canon) {
    if (!el) return;
    canon = String(canon || '').trim();
    const r = _rulesOf(canon);
    const useText = a => {
      if (a.n == null && !a.last && !a.at) return '';
      const idle = _ruleIdleDays(a), stale = _isStaleRule(a);
      const t = (a.n ? '使用 ' + a.n + '回' + (a.last ? '・最終 ' + String(a.last).slice(5).replace('-', '/') : '') : '未使用' + (a.at ? '（' + String(a.at).slice(0, 10).replace(/-/g, '/') + ' 登録）' : ''));
      return '<span class="ir-use' + (stale ? ' is-stale' : '') + '" title="' + (stale ? idle + '日間使われていません（整理の候補）' : '登録した人：' + _esc((typeof window.cloudNameFor === 'function' && window.cloudNameFor(a.by)) || a.by || '')) + '">' + (stale ? '⏳ ' : '') + t + '</span>';
    };
    const rowHtml = a => '<div class="ir-row" data-key="' + _esc(_nzs(a.from)) + '"><input type="text" class="ir-from" value="' + _esc(a.from) + '" placeholder="相手の呼び名（例：ドキュメント料）">' +
      '<span class="ir-arrow">→</span><input type="text" class="ir-to" value="' + _esc(a.to) + '" placeholder="自社の品名（例：DOC FEE）">' +
      '<select class="ir-cat" title="カテゴリ（任意）">' + _catOptions(a.cat || '') + '</select>' +
      '<input type="text" class="ir-aunit" value="' + _esc(a.unit || '') + '" placeholder="単位" title="この品名の単位（任意・読み取れなかったときだけ入る）">' +
      '<button type="button" class="ir-del" title="このルールを外す">✕</button>' + useText(a) + '</div>';
    const shapesHtml = (kind, title, help, list) => !list.length ? '' :
      '<details class="ir-shapes" data-kind="' + kind + '"><summary>' + title + '（' + list.length + ' 件）</summary><p class="ir-help">' + help + '</p>' +
      list.map(a => '<div class="ir-shape" data-kind="' + kind + '" data-key="' + _esc(a.key) + '"><span class="ir-shape-t" title="' + _esc(a.shape) + '">' + _esc(a.shape) + '</span>' +
        '<span class="ir-use">' + (a.n ? '使用 ' + a.n + '回' : '未使用') + '</span><button type="button" class="ir-shape-del" title="この形のルールを外す（保存すると反映）">✕</button></div>').join('') + '</details>';
    const delShapes = { ignore: new Set(), ok: new Set() };
    const staleN = r.aliases.filter(_isStaleRule).length;
    const ccyOpts = '<option value="">（なし）</option>' + CCY_LIST.map(c => '<option' + (r.ccy === c ? ' selected' : '') + '>' + c + '</option>').join('');
    el.innerHTML = '<div class="ei-props ir-props"></div>' +
      '<div class="ir-defaults"><label>既定の通貨 <select class="ir-ccy">' + ccyOpts + '</select></label>' +
      '<label>既定の単位 <input type="text" class="ir-unit" value="' + _esc(r.unit) + '" placeholder="例）20\'GP"></label>' +
      '<label class="ir-qau"><input type="checkbox" class="ir-qtyunit"' + (r.qtyAsUnit ? ' checked' : '') + '> 数量が書いてある行の金額は「単価」として読む</label></div>' +
      '<p class="ir-help">既定の通貨を決めると、通貨の書かれていない数字（例：<code>海上運賃 1200 /20GP</code>）もその通貨の金額として読みます（確度は「要確認」）。既定の単位は、単位が読み取れなかった行にだけ入ります。</p>' +
      '<div class="ir-list">' + r.aliases.map(rowHtml).join('') + '</div>' +
      '<div class="ir-empty"' + (r.aliases.length ? ' hidden' : '') + '>' + (canon === OQ_KEY ? '呼び名の置き換えルールはまだありません。「＋ ルールを追加」か、確認画面で品名を直して挿入すると増えます。' : '呼び名の置き換えルールはまだありません。「＋ ルールを追加」か、サブコンの見出しの「📩 メール取込」で品名を直して「🧠 覚える」を押すと増えます。') + '</div>' +
      shapesHtml('ignore', '🚫 取り込まない行の形', '確認画面で❌を押した行・「今後は無視」にした行の形です。同じ形の行は次回から明細にも「読めなかった行」にも出ません（金額・数量が違っても同じ形として扱います）。', r.ignore) +
      shapesHtml('ok', '✅ 確認済みの行の形', '確認画面で✅を押した行の形です。同じ形の行は、確度が「高」になります。', r.ok) +
      '<div class="ir-bar"><button type="button" class="ir-add">＋ ルールを追加</button><button type="button" class="ir-save">💾 ルールを保存</button>' +
      '<button type="button" class="ir-clean"' + (staleN ? '' : ' hidden') + ' title="' + _STALE_DAYS + '日以上使われていないルールをまとめて外します">⏳ 長く使っていないルール ' + staleN + ' 件を外す</button>' +
      '<span class="ir-meta">' + (r.at ? '最終更新 ' + _esc(String(r.at).slice(0, 10)) + (r.by ? '・' + _esc((typeof window.cloudNameFor === 'function' && window.cloudNameFor(r.by)) || r.by) : '') : '') + '</span></div>';
    _mountProposals(el.querySelector('.ir-props'), canon, () => { eiMountRulesPanel(el, canon); if (_svCtx && _svCtx.canon === canon) _renderSvCtx(); });
    const list = el.querySelector('.ir-list'), empty = el.querySelector('.ir-empty');
    const syncEmpty = () => { empty.hidden = !!list.querySelector('.ir-row'); };
    el.querySelector('.ir-add').addEventListener('click', () => {
      list.insertAdjacentHTML('beforeend', rowHtml({ from: '', to: '', cat: '' })); syncEmpty();
      list.lastElementChild.querySelector('.ir-from').focus();
    });
    el.addEventListener('click', e => {
      const d = e.target.closest('.ir-del'); if (d) { d.closest('.ir-row').remove(); syncEmpty(); }
      const sd = e.target.closest('.ir-shape-del'); if (sd) { const row = sd.closest('.ir-shape'); delShapes[row.dataset.kind].add(row.dataset.key); row.remove(); }
    });
    el.querySelector('.ir-clean').addEventListener('click', async () => {
      const cur = _rulesOf(canon), stale = cur.aliases.filter(_isStaleRule);
      if (!stale.length) return;
      const ask = (typeof window.uiConfirm === 'function')
        ? window.uiConfirm({ title: '長く使っていないルールを外しますか？', lines: [stale.length + ' 件（' + _STALE_DAYS + '日以上使われていないルール）を外します。', stale.slice(0, 5).map(a => a.from + ' → ' + a.to).join('、') + (stale.length > 5 ? ' ほか' : '')], irreversible: '外すと元に戻せません（必要なら、もう一度覚えさせてください）。', okLabel: '外す', danger: true })
        : Promise.resolve(confirm(stale.length + ' 件の古いルールを外しますか？'));
      if (!(await ask)) return;
      cur.aliases = cur.aliases.filter(a => !_isStaleRule(a));
      if (await _saveRules(canon, cur)) {
        if (window.quoteShowToast) quoteShowToast('⏳ 古いルール ' + stale.length + ' 件を外しました', 'info');
        eiMountRulesPanel(el, canon);
        if (_svCtx && _svCtx.canon === canon) _renderSvCtx();
      }
    });
    el.querySelector('.ir-save').addEventListener('click', async () => {
      const next = _rulesOf(canon);
      const seen = new Map();
      list.querySelectorAll('.ir-row').forEach(row => {
        const from = row.querySelector('.ir-from').value.trim(), to = row.querySelector('.ir-to').value.trim();
        if (!from || !to) return;
        seen.set(_nzs(from), { from, to, cat: row.querySelector('.ir-cat').value || '', unit: (row.querySelector('.ir-aunit')?.value || '').trim() });   // 同じ呼び名は後の行を採用
      });
      // 使った回数・登録日などは、保存済みのルールから引き継ぐ（画面で直しても履歴が消えない）
      const old = new Map(next.aliases.map(a => [_nzs(a.from), a]));
      next.aliases = [...seen.entries()].map(([k, a]) => Object.assign({}, old.get(k) || { n: 0 }, a));
      next.ignore = next.ignore.filter(a => !delShapes.ignore.has(a.key));   // 画面で ✕ を押した形だけ外す
      next.ok = next.ok.filter(a => !delShapes.ok.has(a.key));
      next.qtyAsUnit = !!el.querySelector('.ir-qtyunit').checked;
      next.ccy = el.querySelector('.ir-ccy').value || '';
      next.unit = el.querySelector('.ir-unit').value.trim();
      if (await _saveRules(canon, next)) {
        if (window.quoteShowToast) quoteShowToast('🧠 「' + canon + '」のメール取込ルールを保存しました（チーム共有）', 'success');
        eiMountRulesPanel(el, canon);
        if (_svCtx && _svCtx.canon === canon) _renderSvCtx();
      }
    });
  }

  // ====== 読み取れなかった行の記録（解析パターンを増やすための材料）======
  //  数字をすべて 9 に伏せた形だけを、チーム共有の表（email_import_unread・docs/sql/email-import-unread.sql）へ自動で記録する。
  //  金額・社名・メールアドレス・URL・案件の情報は送らない。ログインしていないとき・SQL が未実行のときは何もしない
  // 全角の英数字・記号（ｔａｒｏ＠ｅｘａｍｐｌｅ．ｃｏ．ｊｐ／ｈｔｔｐｓ：／／…）も同じように伏せる
  const _MK_W = '\\w\\-+.Ａ-Ｚａ-ｚ０-９．＋－＿';
  const _MK_MAIL = new RegExp('[' + _MK_W + ']+[@＠][' + _MK_W.replace('+.', '') + ']+(?:[.．][' + _MK_W.replace('+.', '') + ']+)+', 'g');
  const _MK_URL = /(?:https?|ｈｔｔｐｓ?)[:：][\/／]{2}\S+|(?:www|ｗｗｗ)[.．]\S+/gi;
  function eiMaskLine(line) {
    return String(line == null ? '' : line).trim().replace(/\s+/g, ' ')
      .replace(_MK_MAIL, '<mail>')   // 全角で書いたメール・URL も伏せる（意地悪テスト 2026-12-26）
      .replace(_MK_URL, '<url>')
      .replace(/\S*(?:株式会社|有限会社|合同会社|㈱|㈲|[（(][株有][）)]|御中)\S*/g, '<社名>')   // 社名・宛名は残さない
      .replace(/(?:[一-鿿々ぁ-んァ-ヶー]{1,4} )?\S+\s?(?:様|殿)(?![぀-ゟ一-鿿])/g, '<宛名>')   // 「山田 太郎 様」の姓も
      .replace(/\b[A-Za-z][\w&.,'-]*(?:\s+[A-Za-z][\w&.,'-]*)*\s+(?:Co\.?,?\s*Ltd\.?|Ltd\.?|Inc\.?|Corp\.?|LLC|GmbH|Pte\.?(?:\s*Ltd\.?)?|Limited)(?![A-Za-z])/gi, '<社名>')
      .replace(_knownNameRe('co'), '<社名>')   // アプリが知っている社名（サブコン・お客様のマスターと別名・いまの案件のお客様）
      .replace(_knownNameRe('pp'), '<人名>')   // アプリが知っている人名（いまの案件のご担当者・チームのメンバー）
      .replace(/[0-9０-９]/g, '9')
      .slice(0, 160);
  }
  // 伏せる名前の一覧（画面にある候補から作る・30 秒使い回す）。短すぎる名前（漢字 1 字・英字 2 字以下）は伏せない（普通の語を壊さないため）
  let _knCache = null, _knAt = 0, _knSig = '';
  function _knownNames() {
    const gv = id => { const el = typeof document !== 'undefined' && document.getElementById && document.getElementById(id); if (!el) return ''; return el.tagName === 'DATALIST' ? String(el.children.length) : String(el.value || ''); };
    const sig = [gv('qf-customer'), gv('qf-person'), gv('svSuggestions'), gv('custSuggestions'), _svCtx ? _svCtx.canon : ''].join('|');
    if (_knCache && sig === _knSig && Date.now() - _knAt < 30000) return _knCache;
    _knSig = sig;
    const co = new Set(), pp = new Set();
    const addList = (id, set) => { const dl = typeof document !== 'undefined' && document.getElementById && document.getElementById(id); if (dl && dl.children) Array.from(dl.children).forEach(o => o && o.value && set.add(String(o.value).trim())); };
    const addVal = (id, set, split) => { const el = typeof document !== 'undefined' && document.getElementById && document.getElementById(id); const v = el && String(el.value || '').trim(); if (!v) return; set.add(v.replace(/\s*(様|殿|さん)$/, '')); if (split) v.replace(/\s*(様|殿|さん)$/, '').split(/[\s　]+/).forEach(t => set.add(t)); };
    addList('svSuggestions', co); addList('custSuggestions', co); addVal('qf-customer', co, false);
    if (_svName()) co.add(_svName());
    addVal('qf-person', pp, true);
    try { (typeof window.cloudKnownPeople === 'function' ? window.cloudKnownPeople() : []).forEach(n => { n = String(n || '').trim(); if (!n) return; pp.add(n); n.split(/[\s　]+/).forEach(t => pp.add(t)); }); } catch (_) {}
    const ok = n => n && (/[^\x00-\x7F]/.test(n) ? n.length >= 2 : n.length >= 3);
    _knCache = { co: [...co].filter(ok), pp: [...pp].filter(ok) }; _knAt = Date.now();
    return _knCache;
  }
  const _reEsc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function _knownNameRe(kind) {
    const list = _knownNames()[kind].slice().sort((a, b) => b.length - a.length);
    if (!list.length) return /(?!)/;
    // 英数字の名前は前後が英数字でないときだけ（「ONE」が「PHONE」の中で当たらないように）
    return new RegExp(list.map(n => /^[\x00-\x7F]+$/.test(n) ? '(?<![A-Za-z0-9])' + _reEsc(n) + '(?![A-Za-z0-9])' : _reEsc(n)).join('|'), 'gi');
  }
  const _unreadSent = new Set();   // このページで送った形（同じ形を何度も送らない）
  let _unreadOff = false;          // 表（関数）が無い環境では以後送らない
  async function _recordUnread(lines) {
    try {
      if (_unreadOff || !lines || !lines.length) return;
      const c = typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null;
      const me = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null;
      if (!c || !me || !me.email) return;
      const shapes = [...new Set(lines.map(eiMaskLine).filter(Boolean))].filter(x => !_unreadSent.has(x)).slice(0, 20);
      if (!shapes.length) return;
      shapes.forEach(x => _unreadSent.add(x));
      const { error } = await c.rpc('email_unread_record', { shapes });
      if (error && /PGRST202|42883|42P01|does not exist|could not find/i.test(String(error.code || '') + ' ' + String(error.message || ''))) _unreadOff = true;
    } catch (e) { /* 記録できなくても取込は止めない */ }
  }
  // 評価（✅合っていた／❌明細ではない／✏️直した）も、数字を 9 に伏せた形で共有の表（email_import_feedback）へ記録する。
  //   解析パターンを増やす材料にするため。金額・社名・メール・URL は送らない。SQL 未実行・未ログインのときは何もしない（取込は止めない）
  const _fbSent = new Set();
  let _fbOff = false;
  async function _recordFeedback(items) {
    try {
      if (_fbOff || !items || !items.length) return;
      const c = typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null;
      const me = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null;
      if (!c || !me || !me.email) return;
      const list = [];
      items.forEach(it => {
        const shape = eiMaskLine(it.shape), hint = eiMaskLine(it.hint || '');
        const sv = _svCtx ? String(_svCtx.canon || '').slice(0, 80) : '';   // どのサブコンの書き方か（AI がサブコン別のルール案を作るため）
        const key = it.kind + '|' + shape + '|' + hint + '|' + sv;
        if (!shape || _fbSent.has(key)) return;
        _fbSent.add(key); list.push(sv ? { kind: it.kind, shape, hint, sv } : { kind: it.kind, shape, hint });
      });
      if (!list.length) return;
      const { error } = await c.rpc('email_feedback_record', { items: list.slice(0, 20) });
      if (error && /PGRST202|42883|42P01|does not exist|could not find/i.test(String(error.code || '') + ' ' + String(error.message || ''))) _fbOff = true;
    } catch (e) { /* 記録できなくても取込は止めない */ }
  }
  function _copyText(text, done) {
    const fb = () => { const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) {} ta.remove(); done(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(fb); else fb();
  }
  // 「📋 改善用にコピー」：読めなかった行を、数字を 9 に伏せた形でコピーする（そのまま開発側へ貼れる）
  // ====== 🤖 文を AI で読む（ai-ocr の Edge Function・2026-11）======
  //  読めなかった行だけ（'unread'）か、貼り付けた文全体（'all'）を、社名・人名・連絡先を伏せてから送る。
  //  送る前に、伏せた文そのものを確認画面で見せる。読んだ結果はいつもの確認画面に「🤖AI」の印つきで入る（人が確かめてから挿入）
  function eiAiMask(text) {
    let t = String(text || '');
    t = t.replace(_MK_MAIL, '<mail>').replace(_MK_URL, '<url>');   // 全角のメール・URL も（意地悪テスト 2026-12-26）
    t = t.replace(/〒\s*[0-9０-９]{3}[-－−‐ー]?[0-9０-９]{4}/g, '〒<郵便番号>');
    t = t.replace(/((?:TEL|FAX|Tel|Fax|tel|fax|電話|携帯|ＴＥＬ|ＦＡＸ|Ｔｅｌ|Ｆａｘ)\s*[:：.．]?\s*)([+＋\d０-９()（）\-－−‐ ]{6,})/g, (m, a, num) => a + '<tel>' + (/\s$/.test(num) ? ' ' : ''));
    t = t.replace(/(?:[+＋][\d０-９]{1,3}[-－−‐ ]?)?[(（]?[0０][\d０-９]{1,4}[)）]?[-－−‐][\d０-９]{1,4}[-－−‐][\d０-９]{3,4}/g, '<tel>');
    t = t.replace(/[+＋][\d０-９]{1,3}[-－−‐ ][\d０-９]{1,4}[-－−‐ ][\d０-９]{1,4}[-－−‐ ][\d０-９]{3,4}/g, '<tel>');   // +81-3-1234-5678
    try { t = t.replace(_knownNameRe('co'), '<社名>').replace(_knownNameRe('pp'), '<人名>'); } catch (e) { /* 名前の一覧が無いときはそのまま */ }
    t = t.replace(/^.*(株式会社|有限会社|合同会社|\(株\)|（株）|Co\.,?\s*Ltd|Inc\.|Corporation|LLC).*$/gim, l => /\d/.test(l) && /[¥$€£]|USD|JPY|EUR|円/.test(l) ? l : '<社名の行>');
    t = t.replace(/(?:[一-鿿々ぁ-んァ-ヶー]{1,4}[ 　])?(\S{1,20})\s*(様|殿|御中)/g, '<宛名>$2');   // 「山田　太郎 様」の姓も
    return t;
  }
  function _aiNum(v) { const n = parseFloat(String(v == null ? '' : v).replace(/[,，\s]/g, '')); return isFinite(n) ? n : null; }
  function _aiEntries(rows, rules) {
    return (rows || []).map(r => {
      const qty = _aiNum(r.qty), amt = _aiNum(r.amount);
      const basis = r.basis || 'amount';
      const pct = basis === 'percent' ? _aiNum(r.pct) : null;
      let price = pct != null ? null : _aiNum(r.price);
      if (price == null && amt != null && pct == null) price = qty ? Math.round(amt / qty * 10000) / 10000 : amt;
      const actual = price == null && pct == null && (basis === 'at_cost' || !!r.ifRequired);
      let ccy = String(r.ccy || '').toUpperCase(), noCcy = false, assumed = false;
      if (!ccy && rules && rules.ccy) { ccy = rules.ccy; assumed = true; }
      if (!ccy) noCcy = true;
      const tx = _taxOf(String(r.name || '') + ' ' + String(r.note || ''));
      return { _kind: 'item', conf: 'low', ai: true, name: String(r.name || '').trim(), origName: String(r.name || '').trim(), qty: qty == null ? '' : qty, unit: String(r.unit || '').trim(),
        ccy: ccy || 'JPY', noCcy: noCcy && price != null, ccyAssumed: assumed, price, taxed: tx === 'on', taxSrc: tx, cond: !!r.ifRequired, ref: false, note: String(r.note || '').trim(),
        actual, pct, pctOf: pct != null ? String(r.pctOf || '').trim() : '',
        amount: amt, src: [r.name, r.qty, r.unit, r.ccy, r.price, r.amount].filter(x => x != null && x !== '').join(' ') };
    }).filter(e => e.name && (e.price != null || e.actual || e.pct != null));
  }
  // AI が読んだ行には「元のメールの何行目か」が無い。品名・金額（数字）を手がかりに、元のメールの行を探す。
  //   同じ品名が何度も出るときは、まだ使っていない行を先に使う（上から順に対応させる）
  function _aiNorm(t) {
    let x = String(t == null ? '' : t);
    try { x = x.normalize('NFKC'); } catch (e) {}
    return x.toLowerCase().replace(/[\s　,，]+/g, '').replace(/^(?:>)+/, '');
  }
  function _aiNumKey(v) {
    const n = Number(v); if (!isFinite(n) || n === 0) return '';
    const s = String(Math.round(n * 100) / 100);
    return s.replace(/\.0+$/, '').length >= 2 ? s.replace(/\.0+$/, '') : '';
  }
  function _aiLocate(add, full) {
    const lines = String(full || '').replace(/\r\n?/g, '\n').split('\n');
    const norm = lines.map(_aiNorm);
    const used = new Set();
    (add.entries || []).forEach(e => {
      if (e._kind !== 'item' || (e.ln != null && e.ln >= 0)) return;
      const nm = _aiNorm(e.name);
      const nums = [_aiNumKey(e.price), _aiNumKey(e.amount)].filter(Boolean);
      let best = -1, bestScore = 0;
      norm.forEach((l, i) => {
        if (!l) return;
        let sc = 0;
        if (nm.length >= 2 && l.includes(nm)) sc += 4;
        else if (nm.length >= 4) {   // 品名の一部（前の 4 文字）だけでも手がかりにする
          if (l.includes(nm.slice(0, 4))) sc += 2;
        }
        nums.forEach(k => { if (new RegExp('(^|[^0-9.])' + k.replace('.', '\\.') + '(?![0-9])').test(l)) sc += 2; });
        if (!sc) return;
        if (!used.has(i)) sc += 0.5;   // 同じ点数なら、まだ使っていない行
        if (sc > bestScore) { bestScore = sc; best = i; }
      });
      if (best >= 0 && bestScore >= 2) { e.ln = best; used.add(best); }
    });
    (add.remarks || []).forEach(r => {
      if (r.ln != null && r.ln >= 0) return;
      const k = _aiNorm(r.text); if (k.length < 2) return;
      let i = norm.findIndex(l => l && l.includes(k));
      if (i < 0 && k.length >= 6) i = norm.findIndex(l => l && l.includes(k.slice(0, 6)));
      if (i >= 0) r.ln = i;
    });
  }
  async function eiAiRead(mode) {
    if (!_parsed && mode === 'unread') return;
    const full = document.getElementById('eiText')?.value || '';
    const src = mode === 'unread' ? ((_parsed && _parsed.unread) || []).join('\n') : full;
    if (!src.trim()) { if (window.quoteShowToast) quoteShowToast(mode === 'unread' ? '読み取れなかった行はありません' : '⚠️ メール本文を貼り付けてください', 'warn'); return; }
    if (typeof window.aiOcrPost !== 'function') { if (window.quoteShowToast) quoteShowToast('⚠️ AI 読み取りの部品が読み込まれていません', 'warn'); return; }
    const st = typeof window.aiOcrStatus === 'function' ? await window.aiOcrStatus(false) : null;
    if (!st || !st.ready) { if (window.quoteShowToast) quoteShowToast('🤖 ' + ((typeof window.aiOcrStatusText === 'function' && window.aiOcrStatusText(st)) || 'AI 読み取りはまだ使えません（準備中）'), 'warn', 7000); return; }
    const masked = eiAiMask(src).slice(0, 20000);
    const box = document.createElement('div');
    box.className = 'ei-ai-preview';
    box.innerHTML = '<div class="ei-ai-pv-h">送る文（社名・人名・連絡先は伏せてあります。金額は読み取りのため残します）</div><pre></pre>' +
      '<label class="ei-ai-ok"><input type="checkbox" class="ei-ai-ck"> 社内の決まり・お客様やサブコンとの約束で、料金の表を送ってよいことを確認した</label>';
    box.querySelector('pre').textContent = masked;
    // これまでの料金の合計（目安）も見せる
    if (typeof window.aiUsageLoad === 'function') {
      const sum = await window.aiUsageLoad(false);
      const h = typeof window.aiUsageHtml === 'function' ? window.aiUsageHtml(sum) : '';
      if (h) box.insertAdjacentHTML('beforeend', '<div class="ei-ai-cost">' + h + '</div>');
    }
    box.insertAdjacentHTML('beforeend', '<p class="ai-safe-note">AI の読み取りはまちがえることがあります。挿入する前に、金額・通貨・数量を元のメールと見比べてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></p>');   // ⚠ AI を使うときの注意
    const go = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: mode === 'unread' ? '読めなかった行を AI で読みますか？' : '文全体を AI で読みますか？', lines: ['次の文を外部の AI（Claude）に送ります。伏せ忘れがあれば「やめる」を押し、貼り付けた文を直してください。'], content: box, okLabel: 'AI で読む（外部に送る）' })
      : confirm('外部の AI に送りますか？');
    if (!go) return;
    if (!box.querySelector('.ei-ai-ck').checked) { if (window.quoteShowToast) quoteShowToast('送る前の確認にチェックを入れてください（送っていません）', 'warn'); return; }
    if (window.quoteShowToast) quoteShowToast('🤖 AI が読み取っています…', 'info', 4000);
    const r = await window.aiOcrPost({ action: 'readText', text: masked });
    const costTxt = (r && r.usage && typeof window.aiUsageText === 'function') ? '　' + window.aiUsageText(r.usage) : '';
    if (r && r.usage && typeof window.aiUsageDirty === 'function') window.aiUsageDirty();
    if (!r || !r.ok) { if (window.quoteShowToast) quoteShowToast('⚠️ ' + ((r && r.message) || 'AI で読み取れませんでした') + costTxt, 'warn', 7000); return; }
    const rules = _svCtx ? _rulesOf(_svCtx.canon) : null;
    const add = { entries: _aiEntries(r.rows, rules), unread: [], remarks: (r.remarks || []).map(t => ({ text: t, itemIdx: null })), ignored: [] };
    _aiLocate(add, full);   // 元のメールの何行目から読んだかを、品名・金額で探す（左の元のメールとのつながり）
    if (rules) _applyRules(add, rules);
    _applyMaster(add);
    if (mode === 'all' || !_parsed) {
      if (!_parsed) _parsed = parseQuoteEmail(full, { defaultCcy: rules && rules.ccy, qtyAsUnit: rules && rules.qtyAsUnit });
      _parsed.entries = add.entries;
      _parsed.remarks = add.remarks;
      _parsed.ignored = add.ignored || [];
    } else {
      _parsed.entries = _parsed.entries.concat(add.entries);
      const base = _parsed.entries.filter(e => e._kind === 'item').length - add.entries.length;
      _parsed.remarks = (_parsed.remarks || []).concat(add.remarks.map(x => ({ text: x.text, itemIdx: x.itemIdx == null ? null : x.itemIdx + base, ln: x.ln })));
    }
    _parsed.unread = (r.unreadable || []).slice(0, 50);
    _bodyCtx = _svCtx ? _svCtx.canon : '';
    renderEiReview();
    if (window.quoteShowToast) quoteShowToast('🤖 AI が ' + add.entries.length + ' 行を読みました（「🤖AI」の印）。金額・通貨・単位を確かめてから挿入してください' + costTxt, 'success', 8000);
  }
  function eiCopyUnread() {
    const lines = [...new Set(((_parsed && _parsed.unread) || []).map(eiMaskLine).filter(Boolean))];
    if (!lines.length) return;
    _copyText('メール取込：読み取れなかった行（数字は 9 に伏せています）\n' + lines.map(l => '・' + l).join('\n'),
      () => { if (window.quoteShowToast) quoteShowToast('📋 読み取れなかった ' + lines.length + ' 行をコピーしました（数字は 9 に伏せてあります）', 'success'); });
  }

  // ====== 🤖 AI整形用プロンプト ======
  // 業者から受け取った見積（メール本文・PDFのテキスト・表など）を、Gemini/Copilot/
  // Claude/ChatGPT 等の汎用AIに渡して parseQuoteEmail() が高確度（ei-high）で読み取れる
  // 書式へ変換させるためのプロンプト。書式を変えたら _AI_PROMPT_EXAMPLE も含めて
  // parseQuoteEmail() の実際の挙動とズレないよう見直すこと。
  const AI_IMPORT_PROMPT =
`あなたはフォワーディング業務の見積書を整形するアシスタントです。以下に貼り付ける見積書（メール本文・PDFのテキスト・表など）を読み取り、次のフォーマット規則に厳密に従ってテキストに変換してください。

## 出力フォーマット

### 1. 明細行（1行1項目）
品名 数量 単位 × 単価 通貨 ＝ 金額 通貨

例：
海上運賃 1 40'GP × 1,680 USD ＝ 1,680 USD
THC 1 40FT × 20,000 JPY ＝ 20,000 JPY

・数量が不明／「一式」の場合は 1 としてください。
・単位は 20FT・40FT・KG・CBM・R/T・式 など分かる範囲で構いません（空欄でも可）。単位にスペースを含めないでください。
・単価と金額は必ず両方書いてください（数量×単価＝金額で計算が合うように）。
・× と ＝ は全角でも半角（x, =）でも構いません。

### 2. 金額未定の項目（実費）
品名 実費
例：ドレージ 実費
（数量・単価・金額は書かない。「実費」の前後は必ずスペースを空ける）

### 3. フラグ（分かる場合のみ、行末に付ける）
・課税対象 → [課税]
・都度発生（発生時のみ請求） → （発生時/必要時のみ）
・参考情報（合計に含めない） → （参考情報）

### 4. 備考
行末に ※備考の内容 の形式で追加してください。
例：通関手数料 1 式 × 12,000 JPY ＝ 12,000 JPY ※輸出通関一式

### 5. リマーク（注記）
・特定の明細だけに当てはまる注記は、上の「4. 備考」のとおり、その明細行の末尾に ※注記 を付けてください。
・見積全体に当てはまる注記（有効期限・為替の扱い・免責・支払条件・運賃やサーチャージの変動・別途費用・フリータイム など）は、明細行の下に【リマーク】という見出しだけの行を 1 つ作り、その下に 1 行 1 件で書いてください（行頭の ・ は付けても構いません）。
・全体の注記でも、特定の品名について書かれたものは「品名：注記」の形で書いてください（取り込み時にその明細へ付きます）。
・注記は原文の意味を変えず、1 件 1 行に簡潔にまとめてください。挨拶・署名・連絡先は注記に入れないでください。

例：
海上運賃 1 40'GP × 1,680 USD ＝ 1,680 USD ※Zero Freight
THC 1 40FT × 20,000 JPY ＝ 20,000 JPY

【リマーク】
・本見積の有効期限は発行から 14 日間です
・運賃・サーチャージは船社の改定により変動する場合があります
・THC：3 日間のフリータイムを含みます

### 6. グループ分け（コンテナサイズ等で内訳が分かれる場合）
区切りの直前に 《グループ名》 という行だけの見出しを入れてください。
例：
《20FTの場合》
（20FT分の明細行…）
《40FTの場合》
（40FT分の明細行…）

### 7. 除外するもの
小計・消費税・合計・御見積額などの集計行、挨拶・署名・連絡先（TEL/FAX/メールアドレス等）は出力しないでください。ただし注記は捨てず、「5. リマーク」のとおり出力してください。

### 8. 任意（分かれば先頭に1行ずつ）
【見積番号】見積書に記載の番号
【有効期限】YYYY-MM-DD

## 厳守事項
出力は上記フォーマットの行のみとしてください。前置き・説明文・見出し（「以下が変換結果です」等）・番号付け・コードブロックの\`\`\`は付けないでください。そのままシステムへ貼り付けます。

---
（ここから下に、変換したい見積書の本文を貼り付けてください）
`;

  function eiCopyAiPrompt() {
    const done = () => { if (window.quoteShowToast) quoteShowToast('🤖 AI整形用プロンプトをコピーしました。見積本文と一緒に外部の AI に貼り付けてください。貼る前にお客様名・担当者・連絡先・署名を消してください', 'success', 7000); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(AI_IMPORT_PROMPT).then(done).catch(() => _eiCopyFallback(done));
    } else {
      _eiCopyFallback(done);
    }
  }
  function _eiCopyFallback(done) {
    const ta = document.createElement('textarea');
    ta.value = AI_IMPORT_PROMPT; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); }
    catch (e) { if (window.quoteShowToast) quoteShowToast('⚠️ コピーに失敗しました', 'warn'); }
    finally { document.body.removeChild(ta); }
  }

  // レビュー表 → 行データ（cells 形式）へ変換。
  // グループは各行の pt（パターン。サブコン内の入れ子キー・row.js の _rowInnerKey）へ
  // そのまま登録する。これにより挿入後の編集画面で「20'コンテナの場合」等のグループが
  // 自動的にパターン単位の小計（仕入合計・売値合計・粗利率）としてまとまるため、
  // 別途グループ変更のたびに小計行（_type:'subtotal'）を差し込む必要はない。
  // 明細（チェックの入った行）の番号の集合
  function _checkedItemSet() {
    const s = new Set();
    document.querySelectorAll('#eiReviewWrap .ei-table tbody tr').forEach(tr => {
      if (tr.querySelector('.ei-chk')?.checked) s.add(parseInt(tr.dataset.gi, 10));
    });
    return s;
  }
  function _gatherReviewRows() {
    const items = (_parsed?.entries || []).filter(e => e._kind === 'item');
    // 売値として取り込む（既存システムからの移植等、売値しか分からない場合向け）：
    // 取り込んだ単価を売単価(bp)のみに入れ、仕入単価(pp)は空欄のまま「売値ベースモード」
    // （ppmode='sell'、row.js の _setSellModeUI/_calcFromSell）にしておく。
    // 挿入後に見積テーブルで仕入単価(pp)を入力すると、乗せ幅(mk)が自動算出される
    const sellMode = document.getElementById('eiSellMode')?.checked;
    const out = [];
    const rem = _gatherRemarks(_checkedItemSet());
    const impAt = new Date().toISOString(), impBy = (typeof window.cloudCurrentUser === 'function' && window.cloudCurrentUser()?.email) || '';
    document.querySelectorAll('#eiReviewWrap .ei-table tbody tr').forEach(tr => {
      if (!tr.querySelector('.ei-chk')?.checked) return;
      const gi = parseInt(tr.dataset.gi, 10);
      const src = items[gi] || {};
      const v = cls => tr.querySelector('.' + cls)?.value ?? '';
      const group = v('ei-group').trim();
      const cells = [false];
      const price = v('ei-price');
      // ％の行（単価を空のまま）：保険料率なら「保険料の計算」、ほかは「％の計算」の行にする
      const usePct = src.pct != null && String(price).trim() === '' && !src.actual;
      const useIns = usePct && _isInsPct({ name: v('ei-name'), pctOf: src.pctOf });
      const useSell = sellMode && !src.actual && !usePct;
      const f = {
        cat: v('ei-cat'), sv: v('ei-sv').trim(), tx: !!tr.querySelector('.ei-tax')?.checked, nm: v('ei-name').trim(),
        pq: v('ei-qty'), un: v('ei-unit').trim(), bq: v('ei-qty'),
        pc: (v('ei-ccy').trim().toUpperCase() || 'JPY'), bc: (v('ei-ccy').trim().toUpperCase() || 'JPY'),
        pp: src.actual ? '' : (useSell ? '' : price), bp: src.actual ? '' : price,
        cd: '', mk: '', nt: [v('ei-note').trim()].concat(rem.perItem[gi] || []).filter(Boolean).join(' / '),
        zc: '', vf: '', vt: '', ac: src.actual ? '1' : '', pt: group,
        ps: '', co: src.cond ? '1' : '', lu: '', ppmode: useSell ? 'sell' : (usePct && !useIns ? 'pct' : ''), pprate: (usePct && !useIns) ? String(src.pct) : '', ppbase: '', uid: '', ppref: '',
        ri: src.ref ? '1' : '',
        bphi: (!src.actual && !usePct && src.priceHi != null) ? String(Math.round(src.priceHi * 10000) / 10000) : '',   // 「1,000〜1,200」の上限（売単価〜上限の「幅」）
        ins: useIns ? JSON.stringify({ v: '', c: (v('ei-ccy').trim().toUpperCase() || 'JPY'), k: 110, r: String(src.pct), m: '', iv: 1 }) : '',
      };
      if (useIns && !f.cat) f.cat = 'insurance';
      CELL_FIELDS.forEach(k => cells.push(f[k]));
      if (!f.nm) return;
      const imp = { k: src.ai ? 'ai' : _srcKind, at: impAt };
      if (impBy) imp.by = impBy;
      const row = { _type: 'data', cells, imp };   // 取り込んだ行の目印（conditions.js _applyImp）
      if (usePct && !useIns) row._pct = { of: String(src.pctOf || '').trim(), rate: src.pct };
      out.push(row);
    });
    _linkPctRows(out);
    out.forEach(r => { delete r._pct; });
    return out;
  }
  // 保険料率の行か（品名・「何の％か」に保険の語）。「関税 5% of CIF」のような行は保険にしない
  function _isInsPct(e) {
    const t = String((e && e.name) || '') + ' ' + String((e && e.pctOf) || '');
    return /保険|insurance|\bins\.?\b|\bICC\b/i.test(t);
  }
  // 「何の％か」の名前をそろえる（O/F＝OCEAN FREIGHT・A/F＝AIR FREIGHT・空白・記号・大文字小文字を無視）
  function _pctKey(t) {
    let x = String(t || '');
    try { x = x.normalize('NFKC'); } catch (e) {}
    x = x.toUpperCase().replace(/\b(?:THE|TOTAL|AMOUNT|CHARGES?|RATE|VALUE)\b/g, ' ');
    x = x.replace(/\bO\s*\/\s*F\b|\bOCEAN\s*FREIGHT\b|\bSEA\s*FREIGHT\b|海上運賃/g, 'OF')
      .replace(/\bA\s*\/\s*F\b|\bAIR\s*FREIGHT\b|航空運賃/g, 'AF');
    return x.replace(/[^0-9A-Z\u3040-\u30ff\u4e00-\u9fff]+/g, '');
  }
  // ％の行を、元になる行（いっしょに入れる行 → 今の見積の行）へつなぐ。見つからなければ備考に「要確認」
  function _linkPctRows(out) {
    const iNm = CELL_FIELDS.indexOf('nm') + 1, iUid = CELL_FIELDS.indexOf('uid') + 1, iRef = CELL_FIELDS.indexOf('ppref') + 1;
    const iNt = CELL_FIELDS.indexOf('nt') + 1, iPc = CELL_FIELDS.indexOf('pc') + 1, iBc = CELL_FIELDS.indexOf('bc') + 1;
    const newUid = () => 'r' + Math.random().toString(36).slice(2, 8);
    const find = (key) => {
      if (!key) return null;
      const hit = (nm) => { const k = _pctKey(nm); return k && (k === key || (key.length >= 2 && k.length >= 2 && (k.includes(key) || key.includes(k)))); };
      for (const r of out) {
        if (r._pct) continue;
        if (hit(r.cells[iNm])) { if (!r.cells[iUid]) r.cells[iUid] = newUid(); return { uid: r.cells[iUid], ccy: r.cells[iBc] || r.cells[iPc] }; }
      }
      const trs = document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-virtual])');
      for (const tr of trs) {
        const nm = tr.querySelector('[data-field="nm"]')?.value, uidEl = tr.querySelector('[data-field="uid"]');
        if (!uidEl || !hit(nm)) continue;
        if (!uidEl.value) uidEl.value = newUid();
        return { uid: uidEl.value, ccy: tr.querySelector('[data-field="bc"]')?.value || '' };
      }
      return null;
    };
    out.forEach(r => {
      if (!r._pct) return;
      const base = find(_pctKey(r._pct.of));
      if (base) {
        r.cells[iRef] = base.uid;
        if (base.ccy) { r.cells[iPc] = base.ccy; r.cells[iBc] = base.ccy; }
      } else {
        const msg = '要確認：' + r._pct.rate + '%' + (r._pct.of ? '（' + r._pct.of + ' の）' : '') + '・何の％かを「％の計算」で選んでください';
        r.cells[iNt] = [r.cells[iNt], msg].filter(Boolean).join(' / ');
      }
    });
  }

  // レビュー表の1行 → 「行パターン」保存用のフラット形式（row_patterns.rows の要素）へ変換
  function _reviewRowToPatternObj(tr, src) {
    const v = cls => tr.querySelector('.' + cls)?.value ?? '';
    const ccy = (v('ei-ccy').trim().toUpperCase() || 'JPY');
    const price = src.actual ? '' : v('ei-price');
    return {
      _type: 'data',
      cat: v('ei-cat'), name: v('ei-name').trim(), taxed: !!tr.querySelector('.ei-tax')?.checked,
      pq: v('ei-qty'), un: v('ei-unit').trim(), pc: ccy, pp: price,
      bq: v('ei-qty'), bc: ccy, bp: price, mk: '', note: v('ei-note').trim(), sv: v('ei-sv').trim(),
    };
  }

  // グループの🔖ボタン：同じグループ名（現在の入力値）で、チェック済みの行だけを
  // 「行パターン」として登録するモーダルへ渡す（保存自体は ui.js 側の共通フロー）
  function eiSaveGroupAsPattern(btn) {
    const tr = btn.closest('tr');
    if (!tr) return;
    const group = (tr.querySelector('.ei-group')?.value || '').trim();
    if (!group) { if (window.quoteShowToast) quoteShowToast('⚠️ グループ名を入力してから登録してください', 'warn'); return; }
    const items = (_parsed?.entries || []).filter(e => e._kind === 'item');
    const rows = [];
    document.querySelectorAll('#eiReviewWrap .ei-table tbody tr').forEach(r => {
      if ((r.querySelector('.ei-group')?.value || '').trim() !== group) return;
      if (!r.querySelector('.ei-chk')?.checked) return;
      const gi = parseInt(r.dataset.gi, 10);
      const obj = _reviewRowToPatternObj(r, items[gi] || {});
      if (obj.name) rows.push(obj);
    });
    if (!rows.length) { if (window.quoteShowToast) quoteShowToast('⚠️ 「' + group + '」にチェック済みの行がありません', 'warn'); return; }
    if (typeof window.openRowPatternMgrWithRows === 'function') {
      window.openRowPatternMgrWithRows(rows, group);
    }
  }

  function _reviewFields() {
    return {
      customer: document.getElementById('eiF-customer')?.value.trim() || '',
      ref:      document.getElementById('eiF-ref')?.value.trim() || '',
      valid:    document.getElementById('eiF-valid')?.value || '',
    };
  }

  function _stampImportSource(stored) {
    const el = document.getElementById('qf-import-src');
    if (el) {
      el.value = JSON.stringify({
        type: 'email-paste',
        importedAt: new Date().toISOString(),
        ...(stored ? { stored: true } : {}),
        rawText: (document.getElementById('eiText')?.value || '').slice(0, 20000),
      });
    }
  }

  // 現在の見積へ行を挿入
  // 通貨が空のままチェックされた行があれば止める（AI が通貨を読めなかった行を、黙って JPY にしないため）
  function _blankCcyRows() {
    return [...document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')].filter(tr => tr.querySelector('.ei-chk')?.checked && !(tr.querySelector('.ei-ccy')?.value || '').trim());
  }
  function _stopIfBlankCcy() {
    const bad = _blankCcyRows();
    if (!bad.length) return false;
    bad.forEach(tr => tr.querySelector('.ei-ccy')?.classList.add('ei-need'));
    eiFilter('all');
    bad[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
    bad[0].classList.remove('ei-flash'); void bad[0].offsetWidth; bad[0].classList.add('ei-flash');
    bad[0].querySelector('.ei-ccy')?.focus({ preventScroll: true });
    if (window.quoteShowToast) quoteShowToast('⚠️ 通貨が空の行が ' + bad.length + ' 行あります。通貨（JPY・USD など）を入れるか、チェックを外してください', 'warn', 7000);
    return true;
  }
  // ====== 直した単位を単位マスターの別名に足すか聞く（2026-12）======
  //  読んだ単位（例 40HC）がマスターにも別名にも無い書き方で、直した単位（例 40'HQ）がマスターの単位のときだけ候補にする。
  //  読んだ単位がマスターの別の単位（20'GP を 40'HQ に直した＝読み違いの直し）のときは聞かない。
  //  はいなら synAddAlias('un', 読んだ単位, マスターの単位)＝チーム全体のすべての取り込みに効く（メンバーは申請になり、管理者の承認で効く）
  function _unitAliasOffers() {
    const known = _masterNames('unit-list'); if (!known.size) return [];
    const canon = v => (typeof window.nameCanon === 'function' && window.nameCanon('un', v)) || '';
    const key = v => (typeof window.nameKey === 'function' ? window.nameKey('un', v) : String(v).toLowerCase());
    const out = [], seen = new Set();
    document.querySelectorAll('#eiReviewWrap .ei-table tbody tr').forEach(tr => {
      if (tr.dataset.unAuto === '1') return;   // 既定の単位で埋めた行（読んだ単位ではない）
      const chk = tr.querySelector('.ei-chk'); if (chk && !chk.checked) return;
      const from = String(tr.dataset.origUnit || '').trim(), cur = String(tr.querySelector('.ei-unit')?.value || '').trim();
      if (!from || !cur || from === cur || key(from) === key(cur)) return;
      const to = known.has(cur) ? cur : canon(cur);
      if (!to || !known.has(to)) return;   // 直した単位がマスターに無い
      const fc = canon(from);
      if (known.has(from) || (fc && known.has(fc))) return;   // 読んだ単位はマスター（または別名）にある＝書き方の違いではない
      const k = key(from); if (seen.has(k)) return; seen.add(k);
      out.push({ from: from.slice(0, 40), to });
    });
    return out.slice(0, 10);
  }
  async function _offerUnitAliases(list) {
    if (!list || !list.length || typeof window.synAddAlias !== 'function' || typeof window.uiConfirm !== 'function') return;
    const needAp = typeof window.statsAliasNeedsApproval === 'function' && window.statsAliasNeedsApproval();
    const box = document.createElement('div'); box.className = 'ei-ua-list';
    list.forEach((x, i) => { const l = document.createElement('label'); l.className = 'ei-ua-item'; const c = document.createElement('input'); c.type = 'checkbox'; c.checked = true; c.dataset.i = String(i); const s = document.createElement('span'); s.textContent = '「' + x.from + '」→ 単位マスター「' + x.to + '」の別名にする'; l.append(c, s); box.appendChild(l); });
    const ok = await window.uiConfirm({ title: '直した単位を、単位マスターの別名にしますか？',
      lines: ['読み取った単位の書き方を、単位マスターの別名として登録します。次からはメール取込・PDF・旧見積のどの取り込みでも、自動でマスターの単位にそろいます（チーム共有）。', needAp ? 'メンバーの登録は申請になり、管理者が承認すると効きます。' : '別名はマスター管理の「単位」で外せます。'],
      okLabel: needAp ? '別名を申請する' : '別名にする', cancelLabel: '今回だけ（登録しない）', content: box });
    if (!ok) return;
    const pick = [...box.querySelectorAll('input:checked')].map(c => list[+c.dataset.i]).filter(Boolean);
    for (const x of pick) { try { await window.synAddAlias('un', x.from, x.to); } catch (e) { /* 失敗は synAddAlias が知らせる */ } }
  }
  function _unitAliasAfter(list) { if (list && list.length) setTimeout(() => { _offerUnitAliases(list); }, 400); }
  function _autoLearn() {
    try { return Promise.resolve(eiLearnFromCorrections({ auto: true })).catch(() => null); } catch (e) { return Promise.resolve(null); }
  }
  function _autoLearnToast(p) {
    p.then(res => {
      if (res && res.added && window.quoteShowToast) setTimeout(() => quoteShowToast('🧠 直した内容・評価を「' + (res.canon === OQ_KEY ? '旧フォーマットの見積書' : res.canon) + '」のルールとして自動で覚えました（' + res.added + ' 件・' + (res.canon === OQ_KEY ? '取込画面の［🧠 読み取りルール］で外せます' : 'マスター管理のサブコン詳細で外せます') + '）', 'success'), 1200);
    });
  }
  function eiInsertRows() {
    const rows = _gatherReviewRows();
    const rem = _gatherRemarks(_checkedItemSet());
    if (!rows.length && !rem.count) { if (window.quoteShowToast) quoteShowToast('⚠️ 挿入する行（またはリマーク）にチェックを入れてください', 'warn'); return; }
    if (_stopIfBlankCcy()) return;
    if (typeof window.appendQuoteRows !== 'function') return;
    if (_isViewMode()) { if (window.quoteShowToast) quoteShowToast('🔒 閲覧モードです。「✏️ 編集」を押してから挿入してください', 'warn'); return; }
    const usedKeys = _svCtx ? _usedRuleKeys() : [];
    const learnP = _autoLearn();   // 直した内容・✅❌は、押し忘れても挿入のときに自動で覚える（画面を閉じる前に読む）
    const unitOffers = _unitAliasOffers();   // 直した単位を単位マスターの別名にするか（画面を閉じる前に読む・挿入のあとで聞く）
    const n = rows.length ? window.appendQuoteRows(rows) : 0;
    if (_svCtx) {
      const its = (_parsed && _parsed.entries || []).filter(e => e._kind === 'item');
      const okKeys = [..._checkedItemSet()].map(gi => its[gi] && its[gi].okHit).filter(Boolean);
      const ignKeys = ((_parsed && _parsed.ignored) || []).map(x => x.key);
      if (usedKeys.length || okKeys.length || ignKeys.length) _bumpRuleUse(_svCtx.canon, usedKeys, { ok: okKeys, ignore: ignKeys });
    }   // 待たない（取込の動作を遅くしない）
    const remN = _applyGlobalRemarks(rem.global);
    _spent = true;   // 挿入し終えた取り込みは、次に開くときに空にする
    _eidDrop(_bodyCtx);   // 一時保存の控えも消す
    // 保管した自由入力から取り込んだときは、その 1 件を取込済みにする（原文は案件に残る）。
    // それ以外（貼り付けから直接）は、原文を案件の取込元メモ（#qf-import-src）に残す
    const doneId = _curEntryId;
    if (doneId) _saveLiveEntries(_liveEntries().map(e => e.id === doneId ? Object.assign({}, e, { status: 'done' }) : e));
    else _stampImportSource();
    _markDirty();
    // appendQuoteRows() 自体はサブコン／パターンの入れ子グループ（見出し・小計の仮想行）を
    // 再描画しないため、ここで明示的に呼ぶ。呼ばないと pt（パターン）へ登録したグループが
    // 画面上には反映されず、他の操作で偶然再描画されるまで見えないままになる。
    if (typeof renderSubconGroups === 'function') renderSubconGroups();
    closeEmailImport();
    eiRefreshPendingBanner();
    if (typeof window.qpShowEditor === 'function') window.qpShowEditor();
    _autoLearnToast(learnP);
    _unitAliasAfter(unitOffers);
    if (window.quoteShowToast) quoteShowToast('📩 メールから ' + n + ' 行を挿入しました' + (rem.count ? '（リマーク ' + rem.count + ' 件：全体 ' + remN + ' 件・明細の備考 ' + Object.keys(rem.perItem).reduce((a, k) => a + rem.perItem[k].length, 0) + ' 件）' : ''), 'success');
  }

  // 新規案件として展開（入力中の内容はクリア）
  function eiApplyAsNew() {
    const rows = _gatherReviewRows();
    if (!rows.length) { if (window.quoteShowToast) quoteShowToast('⚠️ 展開する行にチェックを入れてください', 'warn'); return; }
    if (_stopIfBlankCcy()) return;
    if (!confirm('入力中の内容を破棄して、取込内容を新規案件として展開しますか？')) return;
    _autoLearnToast(_autoLearn());   // 直した内容・✅❌を自動で覚える（展開で画面を作り直す前に読む）
    const unitOffers = _unitAliasOffers();
    _eidDrop(_bodyCtx);   // 新しい案件へ展開したら、一時保存の控えは消す（案件の id が変わるため先に）
    if (typeof window.qpNewQuote === 'function') window.qpNewQuote();
    const hf = _reviewFields();
    const fields = {};
    if (hf.customer) fields['qf-customer'] = hf.customer;
    if (hf.ref)      fields['qf-ref'] = hf.ref;
    if (hf.valid)    fields['qf-valid-until'] = hf.valid;
    if (typeof window._applyQuoteData === 'function') {
      window._applyQuoteData({ fields, rows, _rowFormat: 'v3-mixed-rows' });
    } else if (typeof window.appendQuoteRows === 'function') {
      window.appendQuoteRows(rows);
    }
    _applyGlobalRemarks(_gatherRemarks(_checkedItemSet()).global);   // 全体リマークは新しい案件の全体リマーク欄へ（明細の備考は rows に入っている）
    _stampImportSource();
    _markDirty();
    // 内部メモに取込記録を残す
    const memo = document.getElementById('qf-memo');
    if (memo) {
      const stamp = '📩 メール取込（' + new Date().toLocaleString('ja-JP') + '）';
      memo.value = memo.value ? memo.value + '\n' + stamp : stamp;
    }
    _spent = true;
    closeEmailImport();
    eiRefreshPendingBanner();
    if (typeof window.qpShowEditor === 'function') window.qpShowEditor();
    _unitAliasAfter(unitOffers);
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (window.quoteShowToast) quoteShowToast('📩 取込内容を新規案件として展開しました。内容を確認して保存してください', 'success', 4000);
  }

  // Esc：開いている小さなメニュー・引き出しから順に閉じ、最後に画面を閉じる（上に確認の窓があるときは譲る）
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.__eiHandled) return;
    const m = document.getElementById('emailImportModal'); if (!m || !m.classList.contains('open')) return;
    if (document.querySelector('.confirm-overlay') || document.querySelector('#rowPatternModal.open')) return;
    const box = document.getElementById('emailImportBox');
    const close = (sel, fn) => { const el = document.querySelector(sel); if (el && !el.hidden) { fn(); return true; } return false; };
    e.__eiHandled = true;
    if (close('#eiMoreMenu', () => eiToggleMore(false)) || close('#eiBulkPop', () => eiToggleBulk(false)) || close('#eiHelpPop', () => eiToggleHelp(false))) return;
    if (box && box.classList.contains('ei-rules-open')) { eiToggleRules(false); return; }
    if (box && box.classList.contains('ei-src-open')) { eiToggleSrc(false); return; }
    const det = document.querySelector('#eiReviewWrap .ei-rate-guide[open]'); if (det) { det.open = false; return; }
    closeEmailImport();
  });
  // ⋯・一括設定・? は外側を押すと閉じる
  document.addEventListener('click', e => {
    const m = document.getElementById('emailImportModal'); if (!m || !m.classList.contains('open')) return;
    const t = e.target;
    if (!t.closest('.ei-more-wrap')) eiToggleMore(false);
    if (!t.closest('#eiBulkPop, .ei-bulk-btn')) eiToggleBulk(false);
    if (!t.closest('#eiHelpPop, .ei-help-btn')) eiToggleHelp(false);
  }, true);

  // 確認画面の入力・選択は、少しまとめて一時保存する
  ['input', 'change'].forEach(ev => document.addEventListener(ev, (e) => {
    const t = e.target; if (!t || !t.closest) return;
    if (t.closest('#eiReviewWrap, #eiActions, #eiBulkPop, #eiNewMeta')) _eidSchedule();
  }, true));
  window.addEventListener('pagehide', () => { if (_parsed && !_spent && document.getElementById('emailImportModal')?.classList.contains('open')) eiDraftSave(false); });
  Object.assign(window, {
    eiPendingOf, eiFreeEntriesOf, eiMakeEntry, eiRefreshPendingBanner, eiOpenStoreFromDashboard, eiOpenStoreForCard, eiOpenStoreForCurrent,
    eiOpenStored, eiStoreRaw, eiFeImport, eiFeView, eiFeToggle, eiFeDelete,
    openImportChooser, closeImportChooser, icChoose, icPdfSelected, openEmailImport, closeEmailImport, eiParse, eiDraftSave, eiDraftRestore, eiDraftDiscard, eiToggleAll, eiToggleAllTax, eiInsertRows, eiApplyAsNew,
    eiSaveGroupAsPattern, eiApplyBulkSv, eiCopyAiPrompt,
    eiGoStep, eiToggleRow, eiToggleAllRows, eiFilter, eiToggleBulk, eiToggleMore, eiToggleHelp, eiToggleRules, eiToggleSrc, eiSetMode,
    eiCopyUnread, eiAiRead, eiAiMask, eiMaskLine, eiOpenForSubcon, eiOpenForOldQuote, eiLoadOqRules, eiOqHints, eiOpenWithText, eiRuleSaveDefaults, eiRuleDel, eiLearnFromCorrections, eiOnReviewChange, eiRate, eiIgnoreUnread, eiMountRulesPanel,
    eiApplyRules: _applyRules,   // テスト用
    eiUnitAliasOffers: _unitAliasOffers,   // テスト用
    parseQuoteEmail,   // テスト・将来の AI パーサー差し替え用に公開
  });
})();
