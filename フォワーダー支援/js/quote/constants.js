// ========== 定数・グローバル変数 ==========
// ※ このファイルを最初に読み込むこと
//
// Phase 2c-Step5: window.QuoteApp 名前空間を導入。
// 既存のグローバル変数（rowCount, _fxRates, CURRENCIES, CATEGORIES 等）に
// QuoteApp.{state,data,fx}.X 経由のアクセサを追加（このファイル末尾で定義）。
// 既存の bare-global 参照（rowCount, _fxRates ...）はそのまま動作するため、
// callsite の段階的移行が可能。最終的には bare-global を削除して閉じる予定。

window.QuoteApp = window.QuoteApp || { state: {}, data: {}, fx: {} };

  // ========== 定数 ==========
  const CURRENCIES = ['JPY','USD','EUR','CNY','KRW','SGD','HKD','GBP','AUD','TWD','THB','VND','MYR','IDR','PHP','INR','PLN'];
  const UNITS = ['', 'B/L', 'CNTR', 'CBM', 'R/T', 'CW', 'kg', 'TON', 'pcs', '件', '式', 'set', 'shipment', 'CTN', 'PLT', '時間', '日', 'HOUR', 'DAY'];

  // 単位の表記ゆれの吸収（物量の「→見積」「反映」で、R/T・C/W・W/M などの書き方の違いを同じ単位として扱う・2026-11）
  // 全角→半角・大文字小文字・空白・スラッシュ・ピリオド・ハイフンなどを無視して照合する。
  //   rt：RT／R/T／R.T／R T／W/M／WM／Revenue Ton／運賃トン　cw：CW／C/W／C.W／Chargeable Weight／課金重量
  //   kg：KG／KGS／KGM／キロ　cbm：CBM／M3／m³／㎥／CU.M／立米　pcs：PCS／PC／個／PKG／CTN／CASE／箱／個口 など
  // 戻り値：'rt'|'cw'|'kg'|'cbm'|'pcs'|null（該当なし）。単位マスターの別名があれば代表名でも判定する。
  const _UNIT_KIND_TABLE = {
    rt:  ['RT', 'WM', 'RTON', 'REVENUETON', 'REVENUETONS', 'REVTON', 'FREIGHTTON', 'FRTTON', '運賃トン'],
    cw:  ['CW', 'CHARGEABLEWEIGHT', 'CHARGEWEIGHT', 'CHGWT', 'CHWT', 'CHGWEIGHT', '課金重量'],
    kg:  ['KG', 'KGS', 'KGM', 'KILO', 'KILOS', 'キロ', 'キログラム'],
    cbm: ['CBM', 'M3', 'CUM', 'CUBM', 'CUBICMETER', 'CUBICMETRE', 'CUBICMETERS', '立米', '立方メートル'],
    // 個数：個・PCS に加え、荷姿の数で数える単位（PKG・カートン・ケース・箱・個口）も同じ「個数」として扱う（2026-11）
    pcs: ['PCS', 'PC', 'PIECE', 'PIECES', '個', 'コ', 'ケ', 'ヶ', 'EA', 'EACH',
          'PKG', 'PKGS', 'PK', 'PKS', 'PACKAGE', 'PACKAGES', 'PACK', 'PACKS', '個口', '口', '梱', '梱包',
          'CTN', 'CTNS', 'CT', 'CARTON', 'CARTONS', 'カートン', 'ケース', 'CASE', 'CASES', 'CS', '箱', 'BOX', 'BOXES', 'BX'],
  };
  const _UNIT_KIND_MAP = (() => { const m = new Map(); Object.keys(_UNIT_KIND_TABLE).forEach(k => _UNIT_KIND_TABLE[k].forEach(a => m.set(a, k))); return m; })();
  function _unitNorm(raw) {
    let v = String(raw == null ? '' : raw);
    try { v = v.normalize('NFKC'); } catch (e) {}
    return v.toUpperCase().replace(/[\s./\\_・,，()（）\[\]［］^*\-]/g, '');
  }
  // 「per R/T」「@CBM」「R/Tあたり」「R/T（W/M）」「CBM/M3」のような書き方（意地悪テスト・2026-12-30）：
  //   頭の per／@／毎 と後ろの あたり／当たり／毎 を外し、同じ単位の書き方が並んでいるだけ（or でつないだものも）なら、その単位として読む。
  //   違う単位どうし（C/W kg）・複合単位（R/T/日・kg/個）は今までどおり読まない。
  const _UNIT_SEG_TOKENS = Array.from(_UNIT_KIND_MAP.keys()).filter(t => !/^[コケヶ]$/.test(t)).sort((a, b) => b.length - a.length);
  function _unitLooseKind(n) {
    let v = n.replace(/^(?:PER|EVERY|@|毎)+/, '').replace(/(?:あたり|当たり|当り|毎|PER)+$/, '');
    if (!v || v.length > 40) return null;
    if (_UNIT_KIND_MAP.has(v)) return _UNIT_KIND_MAP.get(v);
    // 先頭から、知っている単位（と or）だけで区切れるか（区切り方を記録して、全体を覆えるかを見る）
    const memo = new Map();
    const seg = i => {
      if (i === v.length) return '';
      if (memo.has(i)) return memo.get(i);
      let res = null;
      for (const t of _UNIT_SEG_TOKENS.concat(['OR'])) {
        if (!v.startsWith(t, i)) continue;
        const rest = seg(i + t.length);
        if (rest === null) continue;
        const k = t === 'OR' ? '' : _UNIT_KIND_MAP.get(t);
        if (rest && k && rest !== k) continue;   // 違う単位が混ざる
        res = k || rest;
        break;
      }
      memo.set(i, res);
      return res;
    };
    const k = seg(0);
    return k || null;
  }
  window.quoteUnitKind = function (raw) {
    const n = _unitNorm(raw);
    if (!n) return null;
    if (_UNIT_KIND_MAP.has(n)) return _UNIT_KIND_MAP.get(n);
    const loose = _unitLooseKind(n);
    if (loose) return loose;
    // 単位マスターの別名（例：「ﾗﾎﾞ」→「R/T」）。代表名にそろえて判定する
    try {
      if (typeof window.nameCanon === 'function') {
        const c = _unitNorm(window.nameCanon('un', String(raw).trim()));
        if (c && _UNIT_KIND_MAP.has(c)) return _UNIT_KIND_MAP.get(c);
      }
    } catch (e) {}
    return null;
  };

  const CATEGORIES = [
    { value: '',           label: '— カテゴリ —',         cls: '' },
    { value: 'domestic',   label: '🏠 国内作業',           cls: 'cat-domestic'   },
    { value: 'export-local', label: '📤 輸出ローカルチャージ', cls: 'cat-export-local' },
    { value: 'ocean',      label: '🚢 海上運賃',           cls: 'cat-ocean'      },
    { value: 'air',        label: '✈️ 航空運賃',          cls: 'cat-air'        },
    { value: 'surcharge',  label: '⚡ サーチャージ',        cls: 'cat-surcharge'  },
    { value: 'import-local', label: '📥 輸入ローカルチャージ', cls: 'cat-import-local' },
    { value: 'overseas',   label: '🌏 海外作業',           cls: 'cat-overseas'   },
    { value: 'customs-export', label: '🛃 通関諸費用（輸出）', cls: 'cat-customs-export' },
    { value: 'customs-import', label: '🛃 通関諸費用（輸入）', cls: 'cat-customs-import' },
    { value: 'insurance',  label: '🛡️ 保険料',            cls: 'cat-insurance'  },
    { value: 'other',      label: '📋 その他',             cls: 'cat-other'      },
  ];
  const CAT_VALUES = CATEGORIES.map(c => c.value);
  // 廃止したカテゴリ（国内配送・横持ち／倉庫保管／梱包）。保存済みの見積・過去案件・CSV・諸チャージに残っている値は「その他」として扱う
  // （品名はそのまま残るので内容は失われない）。行を開く（catOpts）・CSV 取込・諸チャージの編集で normCat を通す。
  const LEGACY_CATEGORY_MAP = { 'domestic-transport': 'other', 'warehouse': 'other', 'packing-cost': 'other' };
  const normCat = v => LEGACY_CATEGORY_MAP[v] || v;
  window.LEGACY_CATEGORY_MAP = LEGACY_CATEGORY_MAP;
  window.normCat = normCat;

  // ---- サブコン名の「揺らぎ」吸収（Phase A：軽い正規化） ----
  // グルーピング・小計の同一判定に使う「正規化キー」を返す。表示名そのものは変えない。
  // NFKC で全角/半角・互換文字を統一 → 小文字化 → 空白（全角含む）を除去。
  //   例) "ＯＮＥ" / "one" / " O N E " / "ｵﾝ" ↔ "オン" などを同一グループに寄せる。
  // 編集テーブル(row.js)・プレビュー(preview.js)・御見積書PDF(quote-pdf.js)で共通利用。
  window.subconNormKey = function (sv) {
    return String(sv == null ? '' : sv)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\s+/g, '');
  };

  // ---- 各スコープに対応する見積プリセット行 ----
  // cat: CATEGORIES の value と一致させること
  const SCOPE_PRESETS = {
    domestic: [
      { cat: 'domestic',  name: '国内集荷・陸送費',  note: '集荷先〜倉庫/港' },
      { cat: 'domestic',  name: '荷役・仕分け費',    note: '積み下ろし・仕分け作業' },
      { cat: 'domestic',  name: '国内配送費',        note: '倉庫/港〜納入地' },
      { cat: 'other',     name: 'その他国内費用',    note: '' },
    ],
    export: [
      { cat: 'domestic',     name: '国内集荷・陸送費',   note: '集荷先〜輸出港' },
      { cat: 'customs-export', name: '輸出通関費',         note: '通関手数料・書類作成' },
      { cat: 'export-local', name: '港湾諸費用（輸出）', note: 'THC・ドキュメント費等' },
      { cat: 'export-local', name: 'VGM申告費',          note: 'SOLAS VGM（2016年7月義務化）※FCLのみ。LCLはNVOCC負担のためCFS費用に包含が一般的' },
      { cat: 'ocean',        name: '海上運賃',            note: 'ポート〜ポート' },
      { cat: 'surcharge',    name: 'サーチャージ類',      note: 'BAF/CAF/PSS 等' },
      { cat: 'overseas',     name: '仕向地費用',          note: 'D/O・目的港荷役等' },
      { cat: 'export-local', name: 'AMS申告費',           note: '米国向け必須（CBP AMS）。出港前に申告義務' },
      { cat: 'export-local', name: 'ISF申告費',           note: '米国向け必須（ISF 10+2）。Importer Security Filing' },
    ],
    import: [
      { cat: 'ocean',     name: '海上運賃',          note: '積み地港〜仕向港' },
      { cat: 'surcharge', name: 'サーチャージ類',    note: 'BAF/CAF/PSS 等' },
      { cat: 'overseas',  name: '仕向港費用',        note: 'THC・D/O 等' },
      { cat: 'customs-import', name: '輸入通関費',        note: '通関手数料・書類作成' },
      { cat: 'domestic',  name: '国内配送費',        note: '港〜納入地' },
      { cat: 'insurance', name: '海上保険料',        note: '保険条件に応じて' },
    ],
    dtd: [
      { cat: 'domestic',     name: '国内集荷・陸送費',   note: '集荷先〜輸出港' },
      { cat: 'customs-export', name: '輸出通関費',         note: '通関手数料・書類作成' },
      { cat: 'export-local', name: '港湾諸費用（輸出）', note: 'THC・ドキュメント費等' },
      { cat: 'export-local', name: 'VGM申告費',          note: 'SOLAS VGM（2016年7月義務化）※FCLのみ。LCLはNVOCC負担のためCFS費用に包含が一般的' },
      { cat: 'ocean',        name: '海上運賃',            note: 'ポート〜ポート' },
      { cat: 'surcharge',    name: 'サーチャージ類',      note: 'BAF/CAF/PSS 等' },
      { cat: 'overseas',     name: '仕向地費用',          note: 'D/O・目的港荷役等' },
      { cat: 'customs-import', name: '輸入通関費',          note: '通関手数料・書類作成' },
      { cat: 'domestic',     name: '国内配送費（着地）',  note: '港〜最終納入地' },
    ],
  };

  // ===== 倉庫オプショントグル =====
  // ===== コンテナ表示更新（輸送モードに応じて） =====
  function updateRouteModeIcon() {
    const mode = document.getElementById('cond-mode')?.value || '';
    const needsContainer = !mode || mode.includes('FCL') || mode.includes('海上＋陸上');
    const noContainer = !!mode && !needsContainer;
    document.querySelectorAll('[data-scope-key="container"]').forEach(el => {
      el.classList.toggle('mode-hidden', noContainer);
      if (noContainer) el.setAttribute('data-mode-hidden','1');
      else              el.removeAttribute('data-mode-hidden');
    });
    const modeHint = document.getElementById('mode-container-hint');
    if (modeHint) modeHint.style.display = noContainer ? '' : 'none';
  }
  let insuranceOn = false;
  function toggleInsurance() {
    insuranceOn = !insuranceOn;
    const hidEl = document.getElementById('cond-insurance-on');
    if (hidEl) hidEl.value = insuranceOn;
    const btn = document.getElementById('insToggleBtn');
    if (!btn) return;
    btn.classList.toggle('ins-on', insuranceOn);
    btn.textContent = insuranceOn ? '🛡️ 保険付保あり（ON）' : '🛡️ 保険付保（OFF）';
    btn.title = insuranceOn ? 'クリックで保険付保を解除します' : 'クリックで保険付保を有効にします';
    // 保険会社（サブコン）入力欄の表示切替
    const sub = document.getElementById('insSubcon');
    if (sub) {
      sub.style.display = insuranceOn ? '' : 'none';
      if (insuranceOn) sub.focus();
      else sub.value = '';
    }
  }


  function curOpts(sel) {
    return CURRENCIES.map(c =>
      `<option value="${c}"${c === sel ? ' selected' : ''}>${c}</option>`
    ).join('');
  }

  function getUserCategories() {
    return SharedStorage.getJSON(SharedStorage.KEYS.USER_CATEGORIES, []);
  }
  function saveUserCategories(cats) {
    SharedStorage.setJSON(SharedStorage.KEYS.USER_CATEGORIES, cats);
  }
  function getAllCategories() {
    return [...CATEGORIES, ...getUserCategories()];
  }

  // 「↑↓カテゴリ」ソートで使う並び順（ユーザーが並べ替えた任意の順序）。
  // 未設定時は既定の CATEGORIES＋自作カテゴリの並びをそのまま使う。
  // 保存済みの順序に無いカテゴリ（後から追加された自作カテゴリ等）は末尾に足す。
  // 削除済みカテゴリ（もう存在しない value）は除外する。
  function getCategoryOrder() {
    const allValues = getAllCategories().map(c => c.value).filter(v => v !== '');
    const saved = SharedStorage.getJSON(SharedStorage.KEYS.CATEGORY_ORDER, null);
    if (!Array.isArray(saved) || !saved.length) return allValues;
    const kept = saved.filter(v => allValues.includes(v));
    const missing = allValues.filter(v => !kept.includes(v));
    return [...kept, ...missing];
  }
  function saveCategoryOrder(order) {
    SharedStorage.setJSON(SharedStorage.KEYS.CATEGORY_ORDER, order);
  }

  function catOpts(sel) {
    sel = normCat(sel);
    const userCats = getUserCategories();
    let html = CATEGORIES.map(c =>
      `<option value="${c.value}"${c.value === sel ? ' selected' : ''}>${c.label}</option>`
    ).join('');
    if (userCats.length) {
      html += `<option value="" disabled>──────────</option>`;
      html += userCats.map(c =>
        `<option value="${c.value}"${c.value === sel ? ' selected' : ''}>${c.label}</option>`
      ).join('');
    }
    return html;
  }

  function unitOpts(sel) {
    return UNITS.map(u =>
      `<option value="${u}"${u === sel ? ' selected' : ''}>${u || '— 単位 —'}</option>`
    ).join('');
  }

  function fmt(n) {
    if (isNaN(n) || n === null) return '—';
    return n.toLocaleString('ja-JP', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

// ========== グローバル変数 ==========
let rowCount      = 0;
let dragSrcRow    = null;
let dragSrcRows   = null;  // 多選択ドラッグ時に実際に移動する行群（単一なら [dragSrcRow]）
let _lastDragOverRow = null; // 挿入位置マークを付けた直前の行（全行走査を避ける）

/* ---------------------------------------------------------------------------
   一括更新フラグ（プリセット読込・行の一括挿入など）

   表全体を対象とする集計・再描画（updateTotals / renderSubconGroups /
   updateQuoteSummary / renderQuoteSectionDigest ほか）は、行を 1 本足すたびに
   呼ばれると行数の二乗に比例して重くなる。143 行のプリセット読込では
   これらが 287 回ずつ走り、読み込みだけで 30 秒近く固まっていた。

   一括処理の間は集計を止め、終わってから 1 回だけ走らせる。
   ネストしても正しく動くようカウンタで持つ。
   --------------------------------------------------------------------------- */
/* テーブル再描画でスクロール位置を保つために使う縦スクロール量。
   window.scrollY を直接読むと、DOM を書き換えた直後は同期レイアウト（強制リフロー）が
   走り、143 行の表では 1 回あたり数百 ms かかる。scroll イベントはレイアウト確定後に
   飛ぶため、そこで控えておいた値を使えば読み出しコストがゼロになる。 */
let _lastScrollY = 0;
window.addEventListener('scroll', () => { _lastScrollY = window.scrollY; }, { passive: true });

let _quoteBulkUpdate = 0;
window.beginQuoteBulkUpdate = function () { _quoteBulkUpdate++; };
window.endQuoteBulkUpdate   = function () { _quoteBulkUpdate = Math.max(0, _quoteBulkUpdate - 1); };
window.isQuoteBulkUpdate    = function () { return _quoteBulkUpdate > 0; };
// 一括処理を実行し、必ずカウンタを戻す
window.withQuoteBulkUpdate  = function (fn) {
  _quoteBulkUpdate++;
  try { return fn(); } finally { _quoteBulkUpdate = Math.max(0, _quoteBulkUpdate - 1); }
};

/* ===========================================================================
   ポインタ操作による並べ替えドラッグ（HTML5 ネイティブ D&D の置き換え）

   ネイティブ D&D（draggable 属性＋dragstart/dragover/drop）はブラウザ側の
   ネストしたメッセージループで動く。何らかの理由でそのループが正常に
   終了しないと、ブラウザはドラッグ中のままになり、クリックもキー入力も
   一切ページへ届かなくなる ＝ 画面が「フリーズした」ように見える。
   環境依存で再現条件を絞りにくく、明細テーブル・右カラムのツリー・
   サブコン別パネルという別々の画面で同じ症状が報告されていた。

   並べ替えはブラウザのドラッグ機構に頼る必要がないため、
   pointerdown / pointermove / pointerup による自前実装へ置き換える。
   途中でどう中断されても pointerup / pointercancel / Esc / blur のいずれかで
   必ず後始末が走るので、操作不能状態にはならない。
   =========================================================================== */
window.startPointerDrag = function startPointerDrag(startEvt, handlers) {
  const h = handlers || {};
  const THRESHOLD = 4;                       // これ以上動いたら「ドラッグ開始」
  const sx = startEvt.clientX, sy = startEvt.clientY;
  let started = false;
  let finished = false;
  let raf = 0;
  let lastX = sx, lastY = sy;

  const cleanup = () => {
    if (finished) return;
    finished = true;
    if (raf) cancelAnimationFrame(raf);
    document.removeEventListener('pointermove', onMove, true);
    document.removeEventListener('pointerup', onUp, true);
    document.removeEventListener('pointercancel', onCancel, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', onCancel, true);
    document.body.classList.remove('is-row-dragging');
    if (started && h.onEnd) h.onEnd();
  };

  // pointermove は連射されるため、実処理は rAF に間引く（大きい表でも詰まらせない）
  function flush() {
    raf = 0;
    if (!finished && started && h.onMove) h.onMove(lastX, lastY);
  }
  function onMove(e) {
    lastX = e.clientX; lastY = e.clientY;
    if (!started) {
      if (Math.abs(lastX - sx) < THRESHOLD && Math.abs(lastY - sy) < THRESHOLD) return;
      started = true;
      document.body.classList.add('is-row-dragging');
      if (h.onStart) h.onStart();
    }
    e.preventDefault();                      // テキスト選択を抑止
    if (!raf) raf = requestAnimationFrame(flush);
  }
  function onUp(e) {
    const wasStarted = started;
    if (wasStarted) { e.preventDefault(); e.stopPropagation(); }
    cleanupWith(() => { if (wasStarted && h.onDrop) h.onDrop(e.clientX, e.clientY); });
  }
  function onCancel() { cleanupWith(() => { if (started && h.onCancel) h.onCancel(); }); }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }
  function cleanupWith(fn) {
    if (finished) return;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    try { fn(); } finally { cleanup(); }
  }

  document.addEventListener('pointermove', onMove, true);
  document.addEventListener('pointerup', onUp, true);
  document.addEventListener('pointercancel', onCancel, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', onCancel, true);
  return { cancel: onCancel, isStarted: () => started };
};

// ドラッグ中に画面端へ来たら自動スクロールする（ネイティブ D&D の代替）
window.pointerDragAutoScroll = function (clientY) {
  const M = 60, SPEED = 18;
  if (clientY < M) window.scrollBy(0, -Math.ceil(SPEED * (M - clientY) / M));
  else if (clientY > window.innerHeight - M) {
    window.scrollBy(0, Math.ceil(SPEED * (clientY - (window.innerHeight - M)) / M));
  }
};
let _inGroupRender = false; // renderSubconGroups 実行中フラグ（MutationObserver 抑制用）
let calcRowCount  = 0;
let _lastCalcResult = null;
let _presetPendingScope = null;

// ========== 為替レート管理 ==========
// JPY以外の通貨のJPY換算レート（1単位 = XX JPY）
// キーはCURRENCIES の値と一致させる
// API取得失敗時のフォールバック値。定期的に更新のこと。
// 更新したら必ず DEFAULT_FX_RATES_ASOF も同じ日付に直す（出力物の根拠として刻まれる）。
const DEFAULT_FX_RATES_ASOF = '2026-05-27'; // フォールバック値の最終手動確認日（INR追加分は別途確認のこと）
const DEFAULT_FX_RATES = {
  USD: 150, EUR: 165, CNY: 21, KRW: 0.11, SGD: 112,
  HKD: 19, GBP: 192, AUD: 99, TWD: 4.7, THB: 4.2,
  VND: 0.006, MYR: 32, IDR: 0.0096, PHP: 2.6, INR: 1.8, PLN: 39   // PLN（ポーランド・ズウォティ）は 2026-12 追加・目安
};

// 為替レートパネルで表示・編集する通貨を絞り込む
// （行ごとの通貨セレクタや fetchAutoFxRates の対象には影響しない）
const FX_DISPLAY_CURRENCIES = ['USD', 'EUR', 'GBP', 'CNY', 'SGD', 'KRW', 'HKD', 'AUD', 'TWD', 'THB', 'MYR', 'IDR', 'PHP', 'INR', 'PLN'];

// ユーザーが上書きしたレート（localStorageから復元）
let _fxRates = { ...DEFAULT_FX_RATES };
// 自動取得モード（true=起動時にAPIから取得、false=手動）
let _fxAutoMode = false;

function loadFxRates() {
  const saved = SharedStorage.getJSON(SharedStorage.KEYS.FX_RATES, {});
  _fxRates = { ...DEFAULT_FX_RATES, ...saved };
  _fxAutoMode = SharedStorage.get(SharedStorage.KEYS.FX_AUTO_MODE, '0') === '1';
}

function saveFxRates() {
  SharedStorage.setJSON(SharedStorage.KEYS.FX_RATES, _fxRates);
}

// 手入力した為替レートの記録 {通貨: 入力した日時（ISO）}。自動取得に成功すると消える。
// 御見積書の為替注記で「open.er-api.com から取得」と書かず「手入力の値」と書くために使う。
const FX_MANUAL_KEY = 'fxManual_v1';
function getFxManual() {
  try { const o = JSON.parse(localStorage.getItem(FX_MANUAL_KEY) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; }
}
function setFxManual(obj) {
  try {
    if (obj && Object.keys(obj).length) localStorage.setItem(FX_MANUAL_KEY, JSON.stringify(obj));
    else localStorage.removeItem(FX_MANUAL_KEY);
  } catch (e) {}
}
function markFxManual(cur) { const o = getFxManual(); o[cur] = new Date().toISOString(); setFxManual(o); }

function setFxAutoMode(on) {
  _fxAutoMode = !!on;
  SharedStorage.set(SharedStorage.KEYS.FX_AUTO_MODE, on ? '1' : '0');
}

/**
 * open.er-api.com から JPYベースのレートを取得して _fxRates を更新する。
 * 取得できなかった通貨は DEFAULT_FX_RATES のままにする。
 * fetch は SharedFX に委譲（実務支援と共通）。
 */
async function fetchAutoFxRates() {
  try {
    const rates = await SharedFX.fetchRates('JPY'); // 1 JPY = X 外貨
    const nonJpy = CURRENCIES.filter(c => c !== 'JPY');
    nonJpy.forEach(cur => {
      if (rates[cur] && rates[cur] > 0) {
        _fxRates[cur] = parseFloat((1 / rates[cur]).toFixed(6)); // 1 外貨 = X JPY
      }
    });
    saveFxRates();
    localStorage.setItem(SharedStorage.KEYS.FX_LAST_FETCHED, new Date().toISOString());
    setFxManual({});   // 取得した値で置き換わったので、手入力の記録は消す
    return true;
  } catch(e) {
    console.warn('為替レート取得失敗:', e);
    return false;
  }
}

/** 金額を JPY に換算（cur が JPY なら そのまま）
 *  レート未取得の通貨は NaN（換算不可）を返す。かつては rate=1 で暗黙換算し、
 *  未取得通貨が ¥等倍で合計に混入して桁ずれする事故があったため廃止。
 *  純粋ロジックは SharedFX.toJPY に集約（docs/バグ台帳.md の A）。*/
function toJPY(amount, cur) {
  return SharedFX.toJPY(amount, cur, _fxRates);
}

loadFxRates();

// ================================================================
// QuoteApp 名前空間ファサード（Phase 2c-Step5）
// ================================================================
// 既存の bare-global を QuoteApp.{state,data,fx}.X からも参照可能にする。
// getter/setter で双方向バインディングしているので、
//   - 既存コードの `rowCount = 5` も `QuoteApp.state.rowCount = 5` も同じ変数を変える
//   - 既存コードの `console.log(rowCount)` も `console.log(QuoteApp.state.rowCount)` も同じ値
// 将来 callsite を `QuoteApp.state.rowCount` 形式に段階的に書き換えた後、
// 最終 phase で bare-global の宣言を消して完全にカプセル化する。
// ================================================================

// データ定数（const、変更不可なので直接参照で OK）
Object.assign(QuoteApp.data, {
  CURRENCIES, UNITS, CATEGORIES, CAT_VALUES, SCOPE_PRESETS,
});

// ===== 貨物情報フィールド デフォルト順序（モード別） =====
// CARGO_FIELD_ORDER: グループ（cargo / volume）ごとにデフォルト順序を定義
// cargo  = 貨物名・品目グループ（#cargoCondGrid）
// volume = 物量情報グループ（#volumeCondGrid）
const CARGO_FIELD_ORDER = {
  fcl: {
    cargo:  ['cargo', 'hs', 'hazmat'],
    // FCL: コンテナ → 荷姿明細（重量・容積は明細テーブルで自動算出）
    volume: ['container-type', 'packing'],
  },
  lcl: {
    cargo:  ['cargo', 'hs', 'hazmat'],
    // LCL: 荷姿明細を最優先。コンテナは末尾（通常非表示）
    volume: ['packing', 'container-type'],
  },
  air: {
    cargo:  ['cargo', 'hs', 'hazmat'],
    // Air: 荷姿明細を最優先。コンテナは末尾（通常非表示）
    volume: ['packing', 'container-type'],
  },
};

// 状態変数（let、書き込み可能なので getter/setter ペア）
Object.defineProperties(QuoteApp.state, {
  rowCount:            { get: () => rowCount,            set: v => { rowCount = v; },            enumerable: true },
  dragSrcRow:          { get: () => dragSrcRow,          set: v => { dragSrcRow = v; },          enumerable: true },
  dragSrcRows:         { get: () => dragSrcRows,         set: v => { dragSrcRows = v; },         enumerable: true },
  calcRowCount:        { get: () => calcRowCount,        set: v => { calcRowCount = v; },        enumerable: true },
  lastCalcResult:      { get: () => _lastCalcResult,     set: v => { _lastCalcResult = v; },     enumerable: true },
  presetPendingScope:  { get: () => _presetPendingScope, set: v => { _presetPendingScope = v; }, enumerable: true },
  insuranceOn:         { get: () => insuranceOn,         set: v => { insuranceOn = v; },         enumerable: true },
});

// 為替系（getter/setter）
Object.defineProperties(QuoteApp.fx, {
  rates:           { get: () => _fxRates,    set: v => { _fxRates = v; },    enumerable: true },
  autoMode:        { get: () => _fxAutoMode, set: v => { _fxAutoMode = v; }, enumerable: true },
  DEFAULT_RATES:   { value: DEFAULT_FX_RATES, enumerable: true },  // const なので value のみ
  DEFAULT_RATES_ASOF: { value: DEFAULT_FX_RATES_ASOF, enumerable: true },
});

// ================================================================
// 方向（輸出／輸入／輸出→輸入／輸入→輸出）
// 'export_import' は「日本から輸出して再び輸入する」往復案件（修理・展示会など）、
// 'import_export' は「輸入して再輸出する」案件（保税・加工など）。同じ貨物が往復する前提で、
// 往路（1区間目）の方向＝先頭の語。ゾーンの呼称・諸チャージの初期表示などは往路の方向に従う。
// ================================================================
const DIRECTION_LABEL = { export: '輸出', import: '輸入', export_import: '輸出→輸入', import_export: '輸入→輸出' };
function dirLabel(d) { return DIRECTION_LABEL[d] || ''; }
/** 往路の方向（'export' | 'import' | ''）。輸出→輸入なら 'export'、輸入→輸出なら 'import' */
function dirFirstLeg(d) {
  return (d === 'export' || d === 'export_import') ? 'export'
       : (d === 'import' || d === 'import_export') ? 'import' : '';
}
/** 往復案件（輸出→輸入／輸入→輸出）か */
function dirIsRound(d) { return d === 'export_import' || d === 'import_export'; }
/**
 * 往復案件（輸出→輸入／輸入→輸出）の航路ラベル。戻り値は表示順（往路→復路→区間未設定）の [{ r, label }]。
 * 往復案件でない／航路が無いときは null（呼び出し側は従来の「航路／航路N」を使う）。
 * 各航路の leg（'out'＝往路／'ret'＝復路／空＝未指定）はユーザーが航路チップで指定する。
 * どの航路にも指定が無ければ従来どおり 1本目＝往路・2本目＝復路。
 */
function routeLegItems(direction, routes, en) {
  if (!dirIsRound(direction) || !Array.isArray(routes) || !routes.length) return null;
  const T = en ? { route: 'Route', out: 'Outbound', ret: 'Return', ex: 'Export', im: 'Import' }
               : { route: '航路', out: '往路', ret: '復路', ex: '輸出', im: '輸入' };
  const first = dirFirstLeg(direction);
  const dirOf = leg => ((leg === 'out') === (first === 'export')) ? T.ex : T.im;   // 往路の方向＝先頭の語、復路はその逆
  let legs = routes.map(r => (r && (r.leg === 'out' || r.leg === 'ret')) ? r.leg : '');
  if (!legs.some(Boolean)) legs = routes.map((_, i) => (i === 0 ? 'out' : i === 1 ? 'ret' : ''));
  const total = { out: legs.filter(l => l === 'out').length, ret: legs.filter(l => l === 'ret').length };
  const rank = { out: 0, ret: 1, '': 2 };
  const seq = { out: 0, ret: 0 };
  return routes.map((r, i) => ({ r, leg: legs[i], i }))
    .sort((a, b) => rank[a.leg] - rank[b.leg] || a.i - b.i)
    .map(({ r, leg, i }) => {
      if (!leg) return { r, label: `${T.route}${en ? ' ' : ''}${i + 1}` };
      seq[leg] += 1;
      const num = total[leg] > 1 ? (en ? ` ${seq[leg]}` : String(seq[leg])) : '';
      const d = dirOf(leg);
      return { r, label: T[leg] + num + (en ? ` (${d})` : `（${d}）`) };
    });
}
/** 往復案件の区間（'out'=往路 / 'ret'=復路）の方向名。日本語：輸出／輸入、英語：Export／Import */
function dirLegName(direction, leg, en) {
  const first = dirFirstLeg(direction);
  const isExport = (leg === 'out') === (first === 'export');
  return en ? (isExport ? 'Export' : 'Import') : (isExport ? '輸出' : '輸入');
}

// ===== ミニマム（最低料金）=====
// 「Min. $28.00 or $0.15/kg」：金額は「数量 × 単価」と最低料金の高いほう。最低料金は仕入（ppmin）・売値（bpmin）で別々に持つ
function minAmt(amount, min) {
  const m = parseFloat(min) || 0;
  return m > 0 ? Math.max(amount, m) : amount;
}
// 画面の行（id）から最低料金を読んで当てる。side：'cost'（仕入）／'sell'（売値）
// PROFIT SHARE の向き：仕入（単価か最低料金）に金額がある行＝代理店へ返す（売は 0・マイナス計上）。
// 仕入が 0 で乗せ幅（売）に金額がある行＝代理店から受け取る（売をそのままプラス計上）
function psPayMode(id) {
  if (document.getElementById('ps-' + id)?.value !== '1') return false;
  const n = f => parseFloat(document.getElementById(f + '-' + id)?.value) || 0;
  return n('pp') > 0 || n('ppmin') > 0;
}
window.psPayMode = psPayMode;
function applyRowMin(amount, id, side) {
  // PROFIT SHARE（代理店へ仕入の金額を返す）の行は売に数字を入れない＝売の最低料金も当てない
  if (side === 'sell' && psPayMode(id)) return 0;
  const el = document.getElementById((side === 'cost' ? 'ppmin-' : 'bpmin-') + id);
  return minAmt(amount, el ? el.value : 0);
}
// 単価の表示。最低料金があれば「Min. $28.00 or $0.15/kg」（記号の無い通貨は「SGD 28.00」）
const _MIN_CCY_SYM = { USD: '$', EUR: '€', GBP: '£', JPY: '¥' };
// 最低料金がある行で、どちらが適用されたか：'min'（最低料金）／'rate'（従量＝数量×単価）／null（最低料金なし）
function minAppliedKind(qty, price, min) {
  const m = parseFloat(min) || 0;
  if (!(m > 0)) return null;
  // 小数の誤差（3 × 1.15 = 3.4499999…）で、同額なのに「最低料金を適用」と出ないよう 1e-9 で丸めて比べる
  const amt = Math.round((Number(qty) || 0) * (Number(price) || 0) * 1e9) / 1e9;
  return m > amt ? 'min' : 'rate';
}
window.minAppliedKind = minAppliedKind;
// qty を渡すと、末尾にどちらが適用されたか（[MIN適用]／[従量適用]）を添える（Excel/CSV・メール本文用の文字列）
function minPriceText(price, min, ccy, unit, qty) {
  const m = parseFloat(min) || 0;
  if (!(m > 0)) return null;
  const c = ccy || 'JPY';
  const f = n => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: c === 'JPY' ? 0 : 2, maximumFractionDigits: c === 'JPY' ? 0 : 2 });
  const money = n => (_MIN_CCY_SYM[c] ? _MIN_CCY_SYM[c] + f(n) : c + ' ' + f(n));
  const tag = (qty === undefined) ? '' : (minAppliedKind(qty, price, m) === 'min' ? ' [MIN適用]' : ' [従量適用]');
  return 'Min. ' + money(m) + ' or ' + money(price) + (unit ? '/' + unit : '') + tag;
}
// 幅（金額の範囲）：売単価 bp〜上限 bphi。上限が売単価より大きいときだけ幅あり（未入力・0・以下は null）。
// 売単価 bp が下限で、合計・小計はこの売単価で計算する（出力の注記「合計は幅の下限で算出」と一致）
function rowRange(bp, bphi) {
  const hi = parseFloat(bphi) || 0, lo = Number(bp) || 0;
  if (!(hi > lo)) return null;
  return { lo, hi };
}
window.rowRange = rowRange;
// 幅の金額（数量×単価の範囲。最低料金があれば各端に適用）。幅なしなら null
function rowRangeAmt(bq, bp, bphi, bpmin) {
  const rg = rowRange(bp, bphi);
  if (!rg) return null;
  const q = Number(bq) || 0;
  return { lo: minAmt(q * rg.lo, bpmin), hi: minAmt(q * rg.hi, bpmin) };
}
window.rowRangeAmt = rowRangeAmt;
window.minAmt = minAmt;
window.applyRowMin = applyRowMin;
window.minPriceText = minPriceText;

// ===== 案件の輸送モード・貿易条件（案＝パターンが複数あるときは全部の案の値）=====
// 一覧・検索用の列（transport_mode／incoterms）は 1 つの文字列なので、複数の値は「／」でつなぐ
// （例：「海上（FCL）／航空（AIR）」）。どの案を開いて保存しても同じ値になる。
// 検索・絞り込みは caseCondHas（どれかの案が当てはまれば当たり）・選択肢は caseCondList（1 つずつ）で読む。
const CASE_COND_SEP = '／';
const _PAT_MODE_LABEL = { fcl: '海上（FCL）', lcl: '海上（LCL）', roro: '海上（RORO）', conv: '海上（在来船）', air: '航空（AIR）' };
function caseCondList(s) {
  return String(s || '').split(CASE_COND_SEP).map(x => x.trim()).filter(Boolean);
}
function caseCondHas(s, v) {
  const want = String(v || '').trim().toLowerCase();
  if (!want) return true;
  return caseCondList(s).some(x => x.toLowerCase() === want);
}
// fields（gatherAllData().fields）から、全部の案の輸送モード・貿易条件を集める
function quoteCaseConds(fields) {
  const f = fields || {};
  const baseMode = String(f['cond-mode'] || '').trim();
  const baseInco = String(f['cond-incoterms'] || '').trim();
  let pats = [], act = 0;
  try {
    const j = JSON.parse(f['cond-packing-patterns'] || 'null');
    if (j && Array.isArray(j.patterns)) { pats = j.patterns; act = Number.isInteger(j.activeIdx) ? j.activeIdx : 0; }
  } catch (e) {}
  const modes = [], incos = [];
  const add = (arr, v) => { v = String(v || '').trim(); if (v && !arr.includes(v)) arr.push(v); };
  if (pats.length < 2) { add(modes, baseMode); add(incos, baseInco); }
  else {
    pats.forEach((p, i) => {
      p = p || {};
      // 開いていた案は画面の値そのもの（海上＋陸上 などもそのまま）。ほかの案は案に指定したモード、無ければ画面の値
      add(modes, i === act ? baseMode : (_PAT_MODE_LABEL[p.mode] || baseMode));
      add(incos, i === act ? baseInco : (typeof p.incoterms === 'string' ? p.incoterms : baseInco));
    });
  }
  // 航路ごとの輸送モード（2026-12）：使用不可でない航路のモードも候補に足す（AIR の航路を検討した案件も「航空」で見つかるように）
  try {
    const rs = JSON.parse(f['z2-routes-data'] || '[]');
    if (Array.isArray(rs)) rs.forEach(r => { if (r && !r.ng && _PAT_MODE_LABEL[r.mode]) add(modes, _PAT_MODE_LABEL[r.mode]); });
  } catch (e) {}
  return { modes, incos, mode: modes.join(CASE_COND_SEP), incoterms: incos.join(CASE_COND_SEP) };
}
window.CASE_COND_SEP = CASE_COND_SEP;
window.caseCondList = caseCondList;
window.caseCondHas = caseCondHas;
window.quoteCaseConds = quoteCaseConds;
