// ========== 引き合い条件・ゾーン (app-conditions.js) ==========

  // 読み込んだ案件の「コピー元」情報。フォーム項目でも行データでもないため
  // _applyQuoteData() で保持し、gatherAllData() で保存のたびに再添付する。
  let _loadedCopiedFrom = null;

  // ========== 引き合い条件 ==========



  function clearConditions() {
    if (!confirm('貨物情報・引き合い条件をクリアしますか？')) return;
    ['z2Carrier','z2Service','z2CarrierRole','z2ActualCarrier','z2Pol','z2Via','z2Pod','z2Icd','z2PolCountry','z2ViaCountry','z2PodCountry','z2Tt','cond-origin','cond-dest','cond-cargo','cond-hs','cond-hs-ai','cond-hs-basic','cond-hs-pref','cond-hs-pref-note',
     'cond-packing','cond-packing-preset','condFreeText','cond-cargo-unknown-note',
     'cond-origin-country','cond-dest-country','z1Place','z1Country','z3Place','z3Country','z1PlacesMore','z3PlacesMore',
     'cond-container-count']
      .forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    ['cond-incoterms','cond-incoterms-ret','cond-handling','cond-mode','cond-container-type','cond-hazmat']
      .forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    const _unkEl = document.getElementById('cond-cargo-unknown');
    if (_unkEl) _unkEl.checked = false;
    // コンテナ・荷姿・航路の複数エントリもクリア
    _containerEntries = [];
    _packingEntries = [];
    _packingPatterns = [{ name: '', entries: _packingEntries, qtyLinks: {}, excludedUnits: [], hideLinks: {}, groupExcludeLinks: {}, routeLinks: {} }];
    _packingActiveIdx = 0;
    _routeEntries = [];
    if (typeof _renderContainerEntries === 'function') _renderContainerEntries();
    if (typeof _renderPackingEntries === 'function') _renderPackingEntries();
    if (typeof _renderRouteEntries === 'function') _renderRouteEntries();
    if (typeof syncHazmatPanel === 'function') syncHazmatPanel();
    if (typeof _applyCargoUnknownUI === 'function') _applyCargoUnknownUI();
    const _crp = document.getElementById('calcResultsPanel');
    if (_crp) _crp.style.display = 'none';
    if (typeof window.zpSync === 'function') window.zpSync();
  }

  // 航路の契約先役割ラベル（航路チップ・各種テキスト出力で共用）
  const ROUTE_ROLE_LABELS = { agent: '代理店', nvocc: 'NVOCC/コンソリ', coloader: 'コローダー', direct: '船社直' };
  // 航路1件分の「契約先＋役割＋実運送人」を1行テキストで表現する共通ヘルパー。
  // 例）GLOBAL BANGKOK TRANSPORT CO.,LTD. (FAL1) [代理店] as CMA CGM
  // 御見積書PDF・プレビュー・Excel出力・クラウドプレビュー等で共用する。
  window.formatRouteCarrierLine = function (r) {
    if (!r) return '';
    const roleLabel = ROUTE_ROLE_LABELS[r.carrierRole] || '';
    return [
      r.carrier,
      r.service ? `(${r.service})` : '',
      roleLabel ? `[${roleLabel}]` : '',
      r.actualCarrier ? `as ${r.actualCarrier}` : '',
    ].filter(Boolean).join(' ');
  };

  function getConditions() {
    const g = id => document.getElementById(id)?.value.trim() || '';
    // 「国内手配のみ」に切り替えても、前の海上の種別（fcl）が残るため、国内・航空はどちらも FCL ではない
    const _isFcl = _currentTransport !== 'air' && _currentTransport !== 'domestic' && _currentSeaSub === 'fcl';
    // コンテナ：複数エントリ対応（未登録なら単体エディタ値にフォールバック）
    let container = '';
    if (_isFcl) {
      if (_containerEntries.length) {
        container = _containerEntries.map(e => `${e.type} × ${e.count}`).join('、');
      } else {
        const ctype  = g('cond-container-type');
        const ccount = g('cond-container-count');
        container = ctype && ccount ? `${ctype} × ${ccount}` : (ctype || '');
      }
    }
    // 荷姿：明細（荷姿×個数）対応。未登録なら空
    const packing = _packingEntries.length
      ? _packingEntries.filter(e => e.pkg).map(e => `${e.pkg}×${_eqty(e)}`).join('、')
      : '';
    // 航路：複数登録があれば先頭の有効航路を代表 POL/POD に（無ければ単体入力欄）
    const _activeRoutes = _routeEntries.filter(r => r.enabled !== false);
    const _r0 = _activeRoutes.length ? _activeRoutes[0] : (_routeEntries.length ? _routeEntries[0] : null);
    const pol    = _r0 ? _r0.pol : g('z2Pol');
    const pod    = _r0 ? _r0.pod : g('z2Pod');
    const z1p    = g('z1Place');   const z1c = g('z1Country');
    const z3p    = g('z3Place');   const z3c = g('z3Country');
    // 集荷地・配送先が複数あるとき（multi-places.js）は「川崎市, 日本 ／ 横浜市, 日本」とつなぐ
    const origin = (typeof window.zpText === 'function') ? window.zpText(1) : [z1p, z1c].filter(Boolean).join(', ');
    const dest   = (typeof window.zpText === 'function') ? window.zpText(3) : [z3p, z3c].filter(Boolean).join(', ');
    // 複数航路：有効（enabled）航路のみ返す
    const routes = _activeRoutes.slice();
    return {
      pol, pod, origin, dest, routes,
      // 「設定なし」（インコタームズを使わない案件）は出力では空扱い＝建値の行を出さない（必須チェックは別途、入力済み扱い）
      incoterms: (g('cond-incoterms') === '設定なし' ? '' : g('cond-incoterms')), mode: g('cond-mode'), container,
      // 往復案件（輸出→輸入など）で、復路のインコタームズが往路と異なるときだけ入る（空＝往路と同じ）
      incotermsRet: (dirIsRound(_currentDirection) && g('cond-incoterms-ret') !== '設定なし') ? g('cond-incoterms-ret') : '',
      // 荷役条件（RO/RO・在来船の BTBT／FILO／LIFO／FIOS／FIOST）。インコタームズとは別に併記する
      handling: g('cond-handling'),
      // ICD（インランドデポ）：有効な航路の ICD（複数あれば重複を除いて ' / ' でつなぐ）。航路に無いときは入力欄の値
      icd: (() => { const a = _activeRoutes.map(r => r.icd).filter(Boolean); return a.length ? [...new Set(a)].join(' / ') : g('z2Icd'); })(),
      cargo: g('cond-cargo'), hsCode: g('cond-hs'),
      // HS コードを AI で推測して入れ、人がまだ確かめていない（書き直していない）とき true（hs-ai.js）。見積書に「AIによる推定」と書く
      hsAi: (typeof window.hsAiFlag === 'function') ? window.hsAiFlag() : false,
      hsBasic: g('cond-hs-basic'), hsPref: g('cond-hs-pref'), hsPrefNote: g('cond-hs-pref-note'),
      weight: (typeof window.getCargoWeightText === 'function')
        ? window.getCargoWeightText()
        : (_lastCargoMetrics.kg > 0 ? `${_lastCargoMetrics.kg.toLocaleString()} kg` : ''),
      volume: (typeof window.getCargoVolumeText === 'function')
        ? window.getCargoVolumeText()
        : (_lastCargoMetrics.cbm > 0 ? `${_lastCargoMetrics.cbm.toFixed(3)} CBM` : ''),
      // 複数パターン案件向けのツリー形式まとめ（単一パターン案件では null）。
      // null のときは呼び出し側で weight/volume/packing を従来通り個別に使う。
      cargoPatternTree: (typeof window.getCargoPatternTreeText === 'function')
        ? window.getCargoPatternTreeText()
        : null,
      packing: packing, hazmat: g('cond-hazmat'),
      free: g('condFreeText'),
      direction: _currentDirection || '',   // 'export' | 'import' | 'export_import' | 'import_export' | ''
    };
  }

  // ===== 改定履歴（前回提示分との差分） =====
  // 「🔄 更新」ボタンで、提示済みの内容を「前回提示分」として qf-revision-baseline
  // （hidden input・.quote-main の一員として通常のフィールドと同じく保存復元される）に
  // JSON でスナップショットし、以降その内容と現在の内容の差分を客先向け出力（PDF・メール）
  // に自動反映する。差分対象は客先出力に見える列（品名・数量・単位・通貨・単価・備考）のみ。
  const REVISION_DIFF_FIELDS = ['nm', 'bq', 'un', 'bc', 'bp', 'nt'];
  const REVISION_FIELD_LABELS = { nm: '品名', bq: '数量', un: '単位', bc: '通貨', bp: '単価', nt: '備考' };

  // 客先向け出力（見積書）に出る行の uid の集合。見積書に出さない行（👁 非表示・PROFIT SHARE・適用期間外・
  // 除外したグループ）は入らない。判定は出力と同じ collectAllRows の _hideQuote に揃える。取れないときは null。
  function _revClientUids() {
    if (typeof window.collectAllRows !== 'function') return null;
    try {
      const set = new Set();
      window.collectAllRows().forEach(r => { if (r && r._type === 'data' && !r._hideQuote && r.uid) set.add(r.uid); });
      return set;
    } catch (e) { return null; }
  }

  // 現在の明細行（uid を持つ通常データ行のみ）を、差分対象フィールドだけ抜き出してスナップショット。
  // 見積書に出さない行には h:1 を付ける（差分では「お客様に見えていない行」として扱う）。
  window.buildRevisionSnapshot = function () {
    const shown = _revClientUids();
    const rows = [];
    document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(tr => {
      if (tr.dataset.virtual || tr.dataset.type) return;   // 仮想見出し・小計/リマーク行は対象外
      const id = tr.id.replace('row-', '');
      const uid = document.getElementById('uid-' + id)?.value || '';
      if (!uid) return;
      const row = { uid };
      REVISION_DIFF_FIELDS.forEach(f => {
        row[f] = document.getElementById(f + '-' + id)?.value ?? '';
      });
      if (shown && !shown.has(uid)) row.h = 1;
      rows.push(row);
    });
    return {
      ts: new Date().toISOString(),
      total: (document.getElementById('tot-subtotal')?.textContent || '').trim(),
      rows,
      hv: shown ? 1 : 0,   // 1＝見積書に出さない行に h:1 を記録した（古いスナップショットには無い）
    };
  };

  window.getRevisionBaseline = function () {
    try { return JSON.parse(document.getElementById('qf-revision-baseline')?.value || 'null'); }
    catch (e) { return null; }
  };

  // buildRevisionSnapshot() の DOM 版に対し、こちらは保存済みデータ（gatherAllData() の
  // rows＝セル配列形式）からスナップショットを構築する。DOM が存在しない文脈
  // （案件コピー時、コピー元の内容をそのまま「前回提示分」にする等）で使う。
  // 合計金額はここでは算出できないため空のままにする（computeRevisionDiff 側が
  // 合計不明として総額差分表示をスキップする）。
  window.buildRevisionSnapshotFromRowsData = function (rows, total) {
    const uidIdx = ROW_CELL_FIELDS.indexOf('uid');
    const out = [];
    (Array.isArray(rows) ? rows : []).forEach(r => {
      if (!r || r._type !== 'data' || !Array.isArray(r.cells)) return;
      const uid = r.cells[uidIdx + 1];
      if (!uid) return;
      const row = { uid };
      REVISION_DIFF_FIELDS.forEach(f => {
        const idx = ROW_CELL_FIELDS.indexOf(f);
        row[f] = idx >= 0 ? (r.cells[idx + 1] ?? '') : '';
      });
      out.push(row);
    });
    return { ts: new Date().toISOString(), total: total || '', rows: out };
  };

  // baseline（前回提示分）と現在の内容を比較し、追加・削除・変更（セル単位）を返す。
  // baseline が無い、差分が無い、またはユーザーが表示しない設定にしていれば null。
  // 表示する変更の種類（追加/削除/単価変更/その他の変更）は qf-revision-show-* で絞り込める。
  window.computeRevisionDiff = function () {
    if (window._outputPatternView != null) return null;   // パターン別（併記）出力では前回提示分との差分は出さない
    if (document.getElementById('qf-revision-hide-diff')?.checked) return null;
    const baseline = window.getRevisionBaseline();
    if (!baseline || !Array.isArray(baseline.rows) || !baseline.rows.length) return null;
    const current = window.buildRevisionSnapshot();
    // 見積書に出さない行（h:1）は「お客様に見えていない行」として差分から外す。
    // 前回は出していて今回出さない行は「削除」、前回出していなくて今回出す行は「追加」に見える。
    // 古いスナップショット（h を記録していない）は、今回出さない行を「削除」と言わずに黙って外す。
    const curHidden = new Set(current.rows.filter(r => r.h).map(r => r.uid));
    const baseRows = baseline.rows.filter(r => !r.h && (baseline.hv || !curHidden.has(r.uid)));
    const curRows  = current.rows.filter(r => !r.h);
    const baseByUid = new Map(baseRows.map(r => [r.uid, r]));
    const curByUid  = new Map(curRows.map(r => [r.uid, r]));
    const isChecked = (id) => document.getElementById(id)?.checked !== false; // 未設定は既定で表示する
    const showAdded   = isChecked('qf-revision-show-added');
    const showRemoved = isChecked('qf-revision-show-removed');
    const showPrice   = isChecked('qf-revision-show-price');
    const showOther   = isChecked('qf-revision-show-other');
    const showTotal   = isChecked('qf-revision-show-total');

    const added = [], removed = [], changed = [];
    if (showAdded)   curRows.forEach(r => { if (!baseByUid.has(r.uid)) added.push(r); });
    if (showRemoved) baseRows.forEach(r => { if (!curByUid.has(r.uid)) removed.push(r); });   // 消した行・今回から見積書に出さなくなった行
    baseRows.forEach(b => {
      const c = curByUid.get(b.uid);
      if (!c) return;
      const fields = [];
      REVISION_DIFF_FIELDS.forEach(f => {
        if (String(b[f] ?? '') === String(c[f] ?? '')) return;
        const isPrice = f === 'bp';
        if (isPrice ? !showPrice : !showOther) return;
        fields.push({ field: f, label: REVISION_FIELD_LABELS[f], from: b[f], to: c[f] });
      });
      if (fields.length) changed.push({ uid: b.uid, name: c.nm || b.nm, fields });
    });
    // コピー時ベースライン等、DOM を経ずに構築されたスナップショットは合計金額を
    // 保持していない（空文字）。その場合は合計不一致を「変更あり」とみなさない
    // （現在値との文字列比較が常に不一致になり、行差分が無くても誤検知するため）。
    const totalKnown = !!String(baseline.total || '').trim();
    if (!added.length && !removed.length && !changed.length && (!totalKnown || baseline.total === current.total)) return null;
    return {
      added, removed, changed, totalFrom: baseline.total, totalTo: current.total, showTotal: showTotal && totalKnown, ts: baseline.ts,
      // 明細行ハイライト用：uid → 'added' | 'changed'
      rowMarks: (() => {
        const m = Object.create(null);
        added.forEach(r => { m[r.uid] = 'added'; });
        changed.forEach(c => { m[c.uid] = 'changed'; });
        return m;
      })(),
    };
  };

  // ========== データ保存・読み込み（localStorage）==========
  // ※ 旧「自動保存（localStorage の quoteData 1件）」は廃止。保存は「💾 ブラウザ保存」（名前付き・最大50件）と
  //    チーム共有（クラウド）、操作の巻き戻しは Undo/Redo を使う。
  //    scheduleAutoSave は呼び出し元（約100か所）を変えないため、何もしない関数として残している。
  function scheduleAutoSave() { /* no-op（自動保存は廃止） */ }

  // ========== Undo / Redo（スナップショット履歴） ==========
  const _UNDO_MAX = 50;
  const _undoStack = [];
  const _redoStack = [];
  let   _lastSnapshot = null;     // 最後に確定したスナップショット（JSON 文字列）
  let   _snapshotTimer = null;
  let   _historyApplying = false; // applySnapshot 実行中はスナップショット採取を抑止

  function _currentSnapshot() {
    try {
      const data = gatherAllData();
      // 履歴比較から ts を除外（毎回更新されるので等価判定が常に false になる）
      delete data.ts;
      return JSON.stringify(data);
    } catch(_) { return null; }
  }

  // 現在の状態を確定スナップショットとして記録。前回と異なれば履歴に push。
  function snapshotNow() {
    if (_historyApplying) return;
    const cur = _currentSnapshot();
    if (cur === null) return;
    if (_lastSnapshot !== null && _lastSnapshot !== cur) {
      _undoStack.push(_lastSnapshot);
      if (_undoStack.length > _UNDO_MAX) _undoStack.shift();
      _redoStack.length = 0; // 新しい操作で redo はクリア
      _updateHistoryButtonsUI();
    }
    _lastSnapshot = cur;
  }

  function scheduleSnapshot() {
    if (_historyApplying) return;
    clearTimeout(_snapshotTimer);
    _snapshotTimer = setTimeout(snapshotNow, 500);
  }

  // チェックボックスを含む cells 配列を tr に適用するヘルパー
  // 保存セルの正準フィールド順（DOM の視覚的な列順とは独立に固定）。
  // cells[0] = 選択チェック（.row-select-chk）、cells[1..] = 下記の順。
  // 既存の保存データ（localStorage / JSON / クラウド）との互換のため、この順序は変更しないこと。
  // ※ 列の見た目の並び替えは row-tpl / thead 側だけで行い、ここは触らない。
  // 末尾の ppmin/bpmin（ミニマム＝最低料金：仕入／売値）も後方追加（保存配列の 30・31 番目）。
  // さらに末尾の bphi（幅＝売単価の上限。例：1,000〜2,500 の 2,500）も後方追加（34 番目）。
  // その後ろの ic（適用する貿易条件：カンマ区切りのコード。空＝どの貿易条件でも有効）も後方追加（32 番目）。
  // cn（表示条件：JSON {k,o,a,b}。空＝常に表示）は 33 番目。
  // 末尾の vf/vt（サーチャージ有効期限：開始/終了）は後方追加。既存保存データには無いが
  // _applyCells が undefined セルをスキップするため互換。順序は末尾以外変更しないこと。
  // 注意：'lu'（行ごとの最終更新日）は 2026-11 に廃止（入力完了の「日時・ユーザー名」に置き換え）。保存データの cells は位置で持つため、
  //       枠（'lu'）は外さない（外すと後ろの項目がずれる）。画面に入力欄はなく、読み込んでも無視される（_applyCells は欄が無ければ飛ばす）。
  const ROW_CELL_FIELDS = ['cat','sv','tx','nm','pq','un','bq','pc','bc','pp','bp','cd','mk','nt','zc','vf','vt','ac','pt','ps','co','lu','ppmode','pprate','ppbase','uid','ppref','ri','es','ppmin','bpmin','ic','cn','bphi','ins'];

  function _applyCells(tr, cells) {
    // cells[0] = 選択チェック、cells[1..] = ROW_CELL_FIELDS 順（DOM 列順に依存しない）
    const sel = tr.querySelector('.row-select-chk');
    if (sel && cells[0] !== undefined) sel.checked = cells[0] === true || cells[0] === 'on';
    ROW_CELL_FIELDS.forEach((f, i) => {
      const v = cells[i + 1];
      if (v === undefined) return;
      const el = tr.querySelector(`[data-field="${f}"]`);
      if (!el) return;
      // 旧形式では checkbox 値が文字列 "on" で保存されていた。boolean true と "on" 両方を受け入れる
      if (el.type === 'checkbox') el.checked = v === true || v === 'on';
      else el.value = (f === 'cat') ? normCat(v) : v;   // 廃止したカテゴリ（国内配送・横持ち／倉庫保管／梱包）は「その他」へ
    });
  }

  // 行復元後の再計算・スタイル適用ヘルパー
  function _afterRestoreRows(trs, fields) {
    trs.forEach(tr => {
      const nm = tr.querySelector('[data-field="nm"]');
      if (!nm) return;
      const rowId = nm.id.replace('nm-', '');
      // uid（行の内部識別ID）が空の行を修復する。uid 導入前に保存された古いプリセットは
      // 空文字として保存されており、addRow() が最初に振った乱数IDを _applyCells() が
      // 「保存値（空文字）で上書き」してしまうため、復元のたびに空のまま残り続けていた
      // （物量パターンの数量紐付けなど uid に依存する機能が、その行だけ永久に効かなくなる）。
      const uidEl = tr.querySelector('[data-field="uid"]');
      if (uidEl && !uidEl.value) uidEl.value = 'r' + Math.random().toString(36).slice(2, 8);
      checkUnfilled(rowId);
      onCatChange(rowId);
      // _applyCells で復元した bc（売通貨）/bp（売単価）を保持する。
      // pc≠bc は独立モード＝売単価を直接保存しているので、そのまま復元する
      const bcEl = tr.querySelector('[data-field="bc"]');
      const pcEl = tr.querySelector('[data-field="pc"]');
      const bpEl = tr.querySelector('[data-field="bp"]');
      const savedBc = bcEl?.value;
      const savedBp = bpEl?.value;
      const pc = pcEl?.value;
      const indep = !!(savedBc && pc && savedBc !== pc);
      if (indep) {
        tr.dataset.bcIndep = '1';
        if (typeof _setRowBcIndepUI === 'function') _setRowBcIndepUI(rowId, true);
      } else {
        delete tr.dataset.bcIndep;
        if (typeof _setRowBcIndepUI === 'function') _setRowBcIndepUI(rowId, false);
      }
      onPay(parseInt(rowId));   // bcIndep を尊重（独立モードでは bc/bp を上書きしない）
      if (indep) {
        // onPay/_applyCells 後も保存値を確実に反映（売通貨・売単価は手入力保存分）
        if (bcEl && savedBc !== undefined) bcEl.value = savedBc;
        // 売単価は保存値をそのまま再現しつつ、基準額（換算後の仕入単価）と
        // 乗せ幅（その差分）へ分解する。保存値を base にそのまま入れると
        // calc で「保存値＋乗せ幅」になり二重計上になるため専用の復元処理を使う。
        if (typeof window.restoreIndepPricing === 'function') {
          window.restoreIndepPricing(rowId, savedBp);
        }
        if (typeof calc === 'function') calc(parseInt(rowId));
      }
      // tx は _applyCells で positional に復元済み。fields ID は非連番になり得るため使わない
      const txEl = tr.querySelector('[data-field="tx"]');
      if (txEl?.checked) tr.classList.add('taxed');
      else tr.classList.remove('taxed');
      // 課税なのに品名の「*」が欠けている旧データも、開いたときに付け直す
      if (txEl?.checked && typeof window.syncTaxMark === 'function') window.syncTaxMark(rowId);
      // % 計算モード／売値ベースモードの復元
      const ppmodeEl = tr.querySelector('[data-field="ppmode"]');
      if (ppmodeEl?.value === 'pct' && typeof window._restorePctMode === 'function') {
        window._restorePctMode(rowId);
      } else if (ppmodeEl?.value === 'sell' && typeof window._restoreSellMode === 'function') {
        window._restoreSellMode(rowId);
      }
    });
    // % リンク参照セレクトを全行復元後に再構築（全行の UID が揃ったあとに実行）
    if (typeof window._populatePprefSelect === 'function') {
      trs.forEach(tr => {
        const nm2 = tr.querySelector('[data-field="nm"]');
        if (!nm2) return;
        const rowId2 = nm2.id.replace('nm-', '');
        const ppmodeEl2 = tr.querySelector('[data-field="ppmode"]');
        if (ppmodeEl2?.value === 'pct') window._populatePprefSelect(rowId2);
      });
    }
  }

  /**
   * JSON 読み込み後に JS 変数ベースの UI 状態（輸送モード・方向・ゾーン・保険）を
   * hidden input の値から復元してボタン・カードの表示を同期する。
   * fields は gatherAllData() で保存した fields オブジェクト。
   */
  function _checkValidUntil() {
    const el = document.getElementById('qf-valid-until');
    // SPOT表記（type=text）は日付比較の対象外
    if (!el || el.type !== 'date' || !el.value) { el?.classList.remove('qf-expired'); return; }
    const expired = new Date(el.value) < new Date(new Date().toDateString());
    el.classList.toggle('qf-expired', expired);
  }

  function _addDaysToValidUntil(n) {
    const el = document.getElementById('qf-valid-until');
    if (!el) return;
    if (el.type === 'text') _toggleValidUntilSpot();   // SPOT 表記から日付入力へ戻す
    const base = new Date();   // 「今日から」n 日後（メニューの表記どおり）
    base.setDate(base.getDate() + n);
    el.value = base.toLocaleDateString('sv', { timeZone: 'Asia/Tokyo' }); // "YYYY-MM-DD" JST
    _checkValidUntil();
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }

  // 有効期限を日付入力 ⇔ 自由記述（SPOT 等）で切り替える。
  // フォワーディング実務では「有効期限＝提示した本船のみ」というSPOT運賃が多く、
  // 特定の日付を書けないケースがあるため、日付入力の代わりに任意テキストを入れられるようにする。
  function _toggleValidUntilSpot() {
    const el = document.getElementById('qf-valid-until');
    const row = el?.closest('.qf-valid-until-row');
    if (!el || !row) return;
    if (el.type === 'text') {
      el.type = 'date';
      el.value = '';
      row.classList.remove('qf-mode-spot');
    } else {
      el.type = 'text';
      el.value = 'SPOT（提示した本船のみ）';
      row.classList.add('qf-mode-spot');
      el.focus();
      el.select();
    }
    _checkValidUntil();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }

  window.checkValidUntilWarning = _checkValidUntil;
  window.addDaysToValidUntil    = _addDaysToValidUntil;
  window.toggleValidUntilSpot   = _toggleValidUntilSpot;

  // ①出発地側／③到着地側の「場所」「国」欄に入力した文字列でGoogle Maps検索を
  // 新規タブで開く。住所が曖昧・略記（例：川崎市／上海市浦東新区）でも、
  // それらしい場所を地図上ですぐ確認できるようにするための簡易リンク。
  function _openZoneMapsSearch(n) {
    const place   = (document.getElementById('z' + n + 'Place')?.value   || '').trim();
    const country = (document.getElementById('z' + n + 'Country')?.value || '').trim();
    const query = [place, country].filter(Boolean).join(', ');
    if (!query) { quoteShowToast('ℹ️ 場所または国を入力してください', 'info', 1800); return; }
    window.open('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query), '_blank', 'noopener');
  }
  window.openZoneMapsSearch = _openZoneMapsSearch;

  function _restoreUiState(fields) {
    if (!fields) return;

    // 輸送モード（cond-mode の値から判定して setTransport を呼ぶ）
    const modeVal = (document.getElementById('cond-mode')?.value || '').trim();
    if      (modeVal === '海上（FCL）') setTransport('fcl');
    else if (modeVal === '海上（LCL）') setTransport('lcl');
    else if (modeVal === '海上（RORO）') setTransport('roro');
    else if (modeVal === '海上（在来船）') setTransport('conv');
    else if (modeVal.startsWith('航空')) setTransport('air');
    else if (modeVal === '国内手配のみ') setTransport('domestic');
    else if (!modeVal) _resetTransportUI();   // 空 = 未選択に戻す（新規作成・クリア時に前案件の選択が残らないように）

    // 輸出/輸入方向。フィールドに明示的に空が入っている場合は未選択に戻す
    // （undefined = 旧データにキー無し → 現状維持）
    const dir = fields['cond-direction'];
    if (dir === 'export' || dir === 'import' || dir === 'export_import' || dir === 'import_export') setDirection(dir);
    else if (dir !== undefined) setDirection('');

    // Zone 1 ON/OFF（現在値と異なる場合のみトグル）
    const wantZ1 = fields['cond-zone1-on'] === 'true' || fields['cond-zone1-on'] === true;
    if (wantZ1 !== _zone1On) toggleZone(1);

    // Zone 3 ON/OFF
    const wantZ3 = fields['cond-zone3-on'] === 'true' || fields['cond-zone3-on'] === true;
    if (wantZ3 !== _zone3On) toggleZone(3);

    // 保険付保（insuranceOn は constants.js スコープ変数）
    const wantIns = fields['cond-insurance-on'] === 'true' || fields['cond-insurance-on'] === true;
    if (wantIns !== insuranceOn) toggleInsurance();

    // サイズ・重量不明チェック：チェックボックス自体は既に復元済みなので見た目だけ同期
    if (typeof _applyCargoUnknownUI === 'function') _applyCargoUnknownUI();

    // ゾーン ON 後、チェック済みのピース行のサブコン欄を表示
    [['piece-pickup','sc-pickup'], ['piece-wh-origin','sc-wh-origin'], ['piece-customs-e','sc-customs-e'],
     ['piece-customs-i','sc-customs-i'], ['piece-wh-dest','sc-wh-dest'], ['piece-deliver','sc-deliver']
    ].forEach(([cbId, areaId]) => {
      const cb   = document.getElementById(cbId);
      const area = document.getElementById(areaId);
      if (cb && area) area.style.display = cb.checked ? 'flex' : 'none';
    });
    _checkValidUntil();
    if (typeof renderRefUrlLinks === 'function') renderRefUrlLinks(); // 参照URLをリンク表示へ
  }

  /**
   * テーブルを再構築（通常行・小計行・リマーク行を順序通り復元）。
   * v3 形式の rows 配列を受け取り、各行をタイプに応じて挿入する。
   */
  function _rebuildTable(data) {
    // 行の復元中は表全体の集計・再描画を止める（行数の二乗に比例する固まりを防ぐ）。
    // 集計は _applyQuoteData の末尾で 1 回だけ走らせる。
    window.beginQuoteBulkUpdate();
    try { _rebuildTableRows(data); } finally { window.endQuoteBulkUpdate(); }
  }

  // 明細（rows）だけを丸ごと置き換える（提示履歴 quote-versions.js の「この版に戻す」用）。
  // 条件・貨物情報などの項目は現在のまま。置き換え前の状態を元に戻す（Ctrl+Z）の履歴へ積む。
  window.quoteReplaceRows = function (rows) {
    if (!Array.isArray(rows) || !rows.length) return false;
    snapshotNow();                                   // 置き換え前の状態を確定（Ctrl+Z の戻り先）
    const cur = gatherAllData();
    cur.rows = JSON.parse(JSON.stringify(rows));
    _applyQuoteData(cur);
    scheduleSnapshot();                              // 置き換え後の状態を履歴へ
    return true;
  };

  function _rebuildTableRows(data) {
    document.getElementById('tableBody').innerHTML = '';
    rowCount = 0;
    const regularTrs = [];
    let parentTr = null;   // 直前の明細行：続く子リマークを「この明細の子」としてつなぎ直す
    (data.rows || []).forEach(row => {
      const tbody = document.getElementById('tableBody');
      if (row && row._type === 'subtotal') {
        insertSubtotalRow(null);
        const tr = tbody.lastElementChild;
        const lbl = tr?.querySelector('.subtotal-label');
        if (lbl) lbl.value = row.label || '';
        parentTr = null;
        return;
      }
      if (row && row._type === 'remark') {
        insertRemarkRow(null, { internal: row.internal, noFocus: true });
        const tr = tbody.lastElementChild;
        const inp = tr?.querySelector('.remark-row-input');
        if (inp) inp.value = row.text || '';
        // 子リマーク（child=1）と、記録の無い古いデータで明細の直後に続くリマークは、その明細につなぎ直す。
        // 以前はここでつながりが消え、開き直すと「見積書に出さない」明細のリマークだけが見積書に出ていた。
        if (tr && parentTr && row.child !== 0) tr.dataset.parentId = parentTr.id.replace('row-', '');
        return;
      }
      if (row && row._type === 'internal') {
        // 旧「社内メモ行」タイプ：リマーク行（社内メモ状態）として復元
        insertRemarkRow(null, { internal: true, noFocus: true });
        const tr = tbody.lastElementChild;
        const inp = tr?.querySelector('.remark-row-input');
        if (inp) inp.value = row.text || '';
        return;
      }
      // 通常行（v3 オブジェクト or 旧配列）
      const cells = Array.isArray(row) ? row : (row?.cells || []);
      addRow();
      const tr = tbody.lastElementChild;
      _applyCells(tr, cells);
      // コンテナ連動フラグを復元
      if (row.cntLink) {
        tr.dataset.cntLink = '1';
        const btn = tr.querySelector('.cnt-link-btn');
        if (btn) { btn.classList.add('is-linked'); btn.title = '連動中（クリックで解除）'; }
      }
      if (row.ctnOff) tr.dataset.ctnOff = '1';   // 本数との連動を外した行（ctn-link.js）
      // 見積書非表示フラグを復元
      if (row.hideQuote) {
        tr.dataset.hideQuote = '1';
        tr.classList.add('row-hidden-quote');
        const hb = tr.querySelector('.row-hidequote-btn');
        if (hb) { hb.classList.add('is-on'); window._setHideBtnIcon(hb, true); hb.title = '見積書で非表示中（クリックで出力に戻す）'; }
      }
      // 行の統合フラグを復元（バッジ描画は全行復元後に refreshMergeBadges でまとめて行う）
      if (row.mergedInto) {
        tr.dataset.mergedInto = row.mergedInto;
        tr.classList.add('row-merged-child');
      }
      // 要調査（後で記入）フラグを復元
      if (row.pending) {
        tr.dataset.pending = '1';
        tr.classList.add('row-pending');
        const pb = tr.querySelector('.row-pending-btn');
        if (pb) { pb.classList.add('is-on'); pb.title = '要調査（後で記入）中。最新情報を調べたらクリックで解除。'; }
      }
      // 入力完了マークを復元
      if (row.done) {
        tr.dataset.done = '1';
        if (row.doneAt) tr.dataset.doneAt = row.doneAt;     // 入力完了を押した日時・ユーザー（旧データには無い）
        if (row.doneBy) tr.dataset.doneBy = row.doneBy;
        tr.classList.add('row-input-done');
        if (typeof window.rowSyncDoneBtn === 'function') window.rowSyncDoneBtn(tr);
        else { const db = tr.querySelector('.row-done-btn'); if (db) { db.classList.add('is-on'); db.title = '入力完了（クリックで解除）'; } }
      }
      else _applySrcDone(tr, row);   // 入力完了ではない行に残っている「引用元の入力完了」の記録
      _applyImp(tr, row);   // 取り込み機能で入れた行の目印
      // 港ペア（子グループキー）を復元
      // 旧データの港ペアはパターンへ統合（パターン未設定時のみ移行）
      if (row.portPair) { const ptEl = tr.querySelector('[data-field="pt"]'); if (ptEl && !ptEl.value) ptEl.value = row.portPair; }
      regularTrs.push(tr);
      parentTr = tr;
    });
    _afterRestoreRows(regularTrs, data.fields);
    // renderSubconGroups / updatePendingCounter は _applyQuoteData 末尾でまとめて実行する
  }

  // プリセット読み込み時に空値で上書きしないヘッダー項目
  // ステータス(qf-status)は保護対象に含めない：既定値「下書き中」を持つため、
  // 空プリセット読込時に前案件の値を維持すると別案件へ漏れて誤上書きの原因になる。
  const _HEADER_FIELD_IDS = ['qf-ref','qf-customer','qf-person','qf-date','qf-valid-until','qf-memo'];

  // === マスター詳細情報ポップアップ（管理番号入力セクションの「詳細」ボタン等から共通利用） ===
  // 元はお客様専用だったが、明細行の品名マスターなど他フィールドからも同じポップアップ・
  // 「マスター管理で編集」ジャンプを使えるよう field 引数を取る汎用実装に一本化した。
  function _cdEsc(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
  let _cdField = 'customer';   // ポップアップに現在表示中のマスター種別（編集ボタンのジャンプ先に使う）
  let _cdValue = '';

  window.qfRefreshCustomerDetailBtn = function () {
    const btn = document.getElementById('qfCustomerDetailBtn');
    const inp = document.getElementById('qf-customer');
    if (!btn || !inp) return;
    const value = (inp.value || '').trim();
    const has = !!(value && typeof window.mdGet === 'function' && (window.mdGetCanon || window.mdGet)('customer', value));
    btn.hidden = !has;
    const card = document.getElementById('qfCustomerCardBtn');   // 🪪 お客様カード（js/customer-card.js）：名前があればマスター未登録でも出す（案件の実績から作れる）
    if (card) { const v = !value || typeof window.customerCardOpen !== 'function'; if (card.hidden !== v) card.hidden = v; }
    window.qfRefreshPersonSuggestions();
    if (typeof window.crRefreshBanner === 'function') window.crRefreshBanner();   // このお客様の取引ルール（customer-rules.js）
  };

  // お客様マスターに登録済みの担当者を「お客様 ご担当者」欄のサジェスト候補へ反映
  window.qfRefreshPersonSuggestions = function () {
    const dl = document.getElementById('qfPersonSuggestions');
    const inp = document.getElementById('qf-customer');
    if (!dl || !inp) return;
    dl.innerHTML = '';
    const value = (inp.value || '').trim();
    const rec = value && typeof window.mdGet === 'function' ? (window.mdGetCanon || window.mdGet)('customer', value) : null;
    const contacts = rec && typeof window.mdContactsOf === 'function' ? window.mdContactsOf(rec.details) : [];
    contacts.forEach(c => {
      const name = (c.name || '').trim();
      if (!name) return;
      const o = document.createElement('option');
      o.value = name;
      const furi = (c.furigana || '').trim();
      const meta = [furi, c.dept, c.title, c.phone, c.email, c.other].filter(Boolean).join(' / ');
      // 入力は敬称略（value）。候補の表示には「様」を付ける。ふりがなも label に入れ、読み入力でも候補にヒットさせる
      const honor = window.formatPersonWithHonorific ? window.formatPersonWithHonorific(name) : name + ' 様';
      o.label = meta ? honor + ' / ' + meta : honor;
      if (furi) o.dataset.furi = furi;
      dl.appendChild(o);
    });
  };

  // 詳細ポップアップから 🪪 お客様カードへ（ポップアップは閉じる）
  window.qfOpenCardFromDetail = function () {
    const v = _cdValue;
    if (typeof window.qfCloseCustomerDetail === 'function') window.qfCloseCustomerDetail();
    if (typeof window.customerCardOpen === 'function') window.customerCardOpen(v);
  };
  window.mdShowDetailPopup = function (field, value) {
    value = (value || '').trim();
    const rec = value && typeof window.mdGet === 'function' ? (window.mdGetCanon || window.mdGet)(field, value) : null;
    const body = document.getElementById('cdBody');
    const title = document.getElementById('cdTitle');
    const overlay = document.getElementById('customerDetailOverlay');
    if (!rec || !body || !title || !overlay) return;
    _cdField = field; _cdValue = value;
    const cardBtn = document.getElementById('cdCardBtn');
    if (cardBtn) cardBtn.hidden = !(field === 'customer' && typeof window.customerCardOpen === 'function');
    const schema = (window.MD_SCHEMA && window.MD_SCHEMA[field]) || [];
    const details = rec.details || {};
    const rows = schema
      .map(s => {
        const raw = details[s.key];
        if (s.contacts) {
          const list = typeof window.mdContactsOf === 'function' ? window.mdContactsOf(details) : (Array.isArray(raw) ? raw : []);
          if (!list.length) return '';
          const items = list.map(c => {
            const meta = [c.phone, c.email, c.other].filter(Boolean).join(' / ');
            return `<div class="cd-contact-item"><b>${_cdEsc(c.name ? (window.formatPersonWithHonorific ? window.formatPersonWithHonorific(c.name) : c.name + ' 様') : '（氏名未入力）')}</b>` +
              ((c.dept || c.title) ? `<span class="cd-contact-meta cd-contact-dept">${_cdEsc([c.dept, c.title].filter(Boolean).join(' '))}</span>` : '') +
              (meta ? `<span class="cd-contact-meta">${_cdEsc(meta)}</span>` : '') +
              (c.location ? `<span class="cd-contact-meta cd-contact-loc">📍 ${_cdEsc(c.location)}${(typeof window.mapLinkHtml === 'function' ? window.mapLinkHtml(c.location) : '')}</span>` : '') + `</div>`;
          }).join('');
          return `<tr><th>${_cdEsc(s.label)}</th><td>${items}</td></tr>`;
        }
        if (s.sites) {
          const list = Array.isArray(raw) ? raw.filter(c => c && (c.name || c.address)) : [];
          if (!list.length) return '';
          const items = list.map(c => `<div class="cd-contact-item"><b>${_cdEsc(c.name || '（名称未入力）')}</b>` +
            (c.kind ? `<span class="cd-contact-meta cd-contact-dept">${_cdEsc(c.kind)}</span>` : '') +
            (c.address ? `<span class="cd-contact-meta cd-contact-loc">📍 ${_cdEsc(c.address)}${(typeof window.mapLinkHtml === 'function' ? window.mapLinkHtml(c.address) : '')}</span>` : '') +
            ([c.contact, c.phone].filter(Boolean).length ? `<span class="cd-contact-meta">${_cdEsc([c.contact, c.phone].filter(Boolean).join(' / '))}</span>` : '') +
            (c.terms ? `<span class="cd-contact-meta">受入：${_cdEsc(c.terms)}</span>` : '') +
            (c.note ? `<span class="cd-contact-meta">${_cdEsc(c.note)}</span>` : '') + `</div>`).join('');
          return `<tr><th>${_cdEsc(s.label)}</th><td>${items}</td></tr>`;
        }
        if (s.children) {
          const kids = typeof window.mdViaChildren === 'function' ? window.mdViaChildren(value) : [];
          if (!kids.length) return '';
          return `<tr><th>${_cdEsc('先のお客様')}</th><td>${kids.map(k => `<span class="cd-tag-chip">🔗 ${_cdEsc(k)}</span>`).join('')}</td></tr>`;
        }
        if (s.areas) {
          if (!Array.isArray(raw) || !raw.length) return '';
          return `<tr><th>${_cdEsc(s.label)}</th><td>${raw.map(k => `<span class="cd-tag-chip">📍 ${_cdEsc(window.areaLabel ? window.areaLabel(k) : k)}</span>`).join('')}</td></tr>`;
        }
        if (s.tags) {
          if (!Array.isArray(raw) || !raw.length) return '';
          const chips = raw.map(t => `<span class="cd-tag-chip">${_cdEsc(t)}</span>`).join('');
          return `<tr><th>${_cdEsc(s.label)}</th><td>${chips}</td></tr>`;
        }
        if (!raw) return '';
        if (s.country) return `<tr><th>${_cdEsc(s.label)}</th><td>🌐 ${_cdEsc(window.countryLabel ? window.countryLabel(raw) : raw)}</td></tr>`;
        if (s.link) {
          const url = String(raw).trim();
          const href = /^https?:\/\//i.test(url) ? url : 'https://' + url;
          return `<tr><th>${_cdEsc(s.label)}</th><td><a href="${_cdEsc(href)}" target="_blank" rel="noopener noreferrer">${_cdEsc(url)}</a></td></tr>`;
        }
        if (s.key === 'location') return `<tr><th>${_cdEsc(s.label)}</th><td>${_cdEsc(raw)}${(typeof window.mapLinkHtml === 'function' ? window.mapLinkHtml(raw) : '')}</td></tr>`;   // 🧭 ここへ行く（map-link.js）
        return `<tr><th>${_cdEsc(s.label)}</th><td>${_cdEsc(raw)}</td></tr>`;
      })
      .join('');
    title.textContent = '📇 ' + value;
    body.innerHTML =
      (rows ? `<table class="cd-table">${rows}</table>` : '<p class="sq-empty-msg">詳細情報は未登録です。</p>') +
      `<div class="master-attach-box"><div class="master-attach-hdr"><span>📎 添付ファイル</span></div>` +
      `<div class="master-attach-list" id="cdAttachList"><span class="master-attach-loading">読み込み中…</span></div></div>`;
    overlay.hidden = false;
    _cdRefreshAttachments(field, value);
  };

  // 添付ファイル一覧を取得して #cdAttachList に読み取り専用表示（開く／ダウンロードのみ。編集はマスター管理タブで）
  async function _cdRefreshAttachments(field, value) {
    const wrap = document.getElementById('cdAttachList');
    if (!wrap) return;
    if (typeof window.mdListAttachments !== 'function') { wrap.innerHTML = '<span class="master-attach-empty">添付機能は未設定です</span>'; return; }
    const items = await window.mdListAttachments(field, value);
    const cur = document.getElementById('cdAttachList');   // 取得中にポップアップが閉じられていたら何もしない
    if (!cur) return;
    if (!items.length) { cur.innerHTML = '<span class="master-attach-empty">添付はまだありません</span>'; return; }
    cur.innerHTML = items.map(a => {
      const sz = a.file_size ? (a.file_size > 1048576 ? (a.file_size / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(a.file_size / 1024)) + 'KB') : '';
      const icon = /pdf/i.test(a.mime_type || '') ? '📄' : (/image/i.test(a.mime_type || '') ? '🖼️' : '📎');
      return '<div class="master-attach-item">' +
        `<button type="button" class="master-attach-open" onclick="mdAttachOpen('${encodeURIComponent(a.storage_path)}')" title="開く／ダウンロード">${icon} ${_cdEsc(a.file_name)}</button>` +
        `<span class="master-attach-meta">${sz}</span>` +
      '</div>';
    }).join('');
  }

  window.qfShowCustomerDetail = function () {
    const value = (document.getElementById('qf-customer')?.value || '').trim();
    window.mdShowDetailPopup('customer', value);
  };

  window.qfCloseCustomerDetail = function (event) {
    if (event && event.target !== event.currentTarget) return;
    const overlay = document.getElementById('customerDetailOverlay');
    if (overlay) overlay.hidden = true;
  };

  window.mdEditDetailPopup = function () {
    const field = _cdField, value = _cdValue;
    window.qfCloseCustomerDetail();
    // 🗂 マスター管理タブの該当行まで自動でスクロール・ハイライトし、詳細編集フォームも
    // 開いた状態にする（statsJumpToMaster は元々この用途向けに用意されていたが未使用だった）。
    // 見積タブへは #backToQuoteFab（見積タブ以外を表示中は自動で出るフローティングボタン）で戻れる。
    if (value && typeof window.statsJumpToMaster === 'function') {
      window.statsJumpToMaster(field, value, true);
    } else {
      if (typeof window.statsMarkMasterReturn === 'function') window.statsMarkMasterReturn();
      const catBtn = document.querySelector('.cat-btn[aria-controls="tab-master"]');
      if (typeof window.switchCategory === 'function' && catBtn) window.switchCategory('master', catBtn);
      if (typeof window.masterSetPane === 'function') window.masterSetPane('master');
    }
  };
  window.qfEditCustomerDetail = window.mdEditDetailPopup;

  // 「コピー元」情報（ダッシュボードのカードに出ているのと同じ表示）を案件編集画面
  // 側（① 管理番号入力の直下）にも出す。ダッシュボードでしか見えず、編集中に元案件を
  // 参照したくても分からなかったため。
  function _renderCopiedFromInfo() {
    const box = document.getElementById('qfCopiedFromInfo');
    if (!box) return;
    const cf = _loadedCopiedFrom;
    // ログイン中は、代替わり元をあとから紐づけ・変更・解除できるボタンを出す（succession-link.js）
    const loggedIn = typeof window.quoteCurrentUserEmail === 'function' && !!window.quoteCurrentUserEmail();
    if (!cf) {
      if (!loggedIn) { box.hidden = true; box.innerHTML = ''; return; }
      box.innerHTML = '<div class="qf-copied-from-main qf-cf-empty">🧬 <button type="button" class="qf-cf-link-btn" onclick="qfPickPredecessor()" ' +
        'title="前の案件を選んで、この案件をその次の代（代替わり）として管理します">代替わり元（前の案件）を紐づける</button>' +
        '<span class="qf-cf-hint">前の案件を選ぶと、この案件はその次の代として管理されます</span></div>';
      box.hidden = false;
      return;
    }
    const cfActions = loggedIn
      ? ' <span class="qf-cf-actions"><button type="button" class="qf-cf-btn" onclick="qfPickPredecessor()" title="代替わり元を別の案件に変更">変更</button>' +
        '<button type="button" class="qf-cf-btn" onclick="qfClearPredecessor()" title="代替わり元の設定を解除（オリジナルに戻す）">解除</button></span>'
      : '';
    const rows = (typeof _cloudRows !== 'undefined' && Array.isArray(_cloudRows)) ? _cloudRows : [];
    const origExists = cf.id && rows.some(row => row.id === cf.id);
    const cfRefBadge = cf.ref ? ' <span class="preset-cf-ref">(' + escHtml(cf.ref) + ')</span>' : '';
    // この案件自身の世代（コピー元の世代ではない）を「この案件は○代目」と明示して先頭に出す
    const selfGenBadge = cf.gen ? '<span class="preset-cf-gen preset-cf-gen--self" title="オリジナルから数えた世代">この案件は ' + cf.gen + '代目</span> ' : '';
    const root = cf.root;
    const rootExists = !!(root && root.id && rows.some(row => row.id === root.id));
    const rootHtml = (root && cf.gen > 2)
      ? '<div class="qf-copied-from-root">🌱 オリジナル：<span class="cloud-cf-name">' + escHtml(root.name || '不明') +
          (root.ref ? ' <span class="preset-cf-ref">(' + escHtml(root.ref) + ')</span>' : '') + '</span>' +
          (rootExists ? ' <button type="button" class="btn-cf-preview" onclick="cloudPreviewPreset(\'' + encodeURIComponent(root.id) + '\')" title="オリジナルをプレビュー">プレビュー</button>' : '') +
        '</div>'
      : '';
    box.innerHTML =
      '<div class="qf-copied-from-main">' + selfGenBadge + '📋 コピー元：<span class="cloud-cf-name">' + escHtml(cf.name || '不明') + cfRefBadge + '</span>' +
      (origExists ? ' <button type="button" class="btn-cf-preview" onclick="cloudPreviewPreset(\'' + encodeURIComponent(cf.id) + '\')" title="コピー元をプレビュー">プレビュー</button>' : '') +
      cfActions + '</div>' + rootHtml;
    box.hidden = false;
  }
  window.qfRefreshCopiedFromInfo = _renderCopiedFromInfo;
  // 代替わり元（copiedFrom）を設定・解除する。保存済みの案件は cloud.js の cloudSetPredecessor が DB を更新して呼ぶ（fromDb）。
  // 新規で未保存の案件は、ここで保持して、通常の保存で一緒に保存される（gatherAllData が copiedFrom を付ける）
  window.qfSetCopiedFrom = function (cf, opts) {
    _loadedCopiedFrom = cf || null;
    _renderCopiedFromInfo();
    if (!(opts && opts.fromDb)) {
      document.getElementById('qf-import-src')?.dispatchEvent(new Event('input', { bubbles: true }));   // 変更ありの印（未保存の確認・自動の履歴）
      if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
    }
  };

  // データを画面に適用（restoreAutoSave と同等。トースト・restoreBar 操作なし）
  function _applyQuoteData(data, { keepHeaderIfEmpty = false } = {}) {
    if (!data) return;
    data = migrateRowCells(data);
    // コピー元情報（📋 コピー由来の案件のみ持つ）を保持し、gatherAllData() で
    // 保存のたびに再添付する。これをしないと保存の瞬間に消えてしまう
    // （通常のフォーム値・行データではないため素通しでは残らない）。
    _loadedCopiedFrom = data.copiedFrom || null;
    _renderCopiedFromInfo();
    if (typeof setRemarkImages === 'function') setRemarkImages(data.remarkImages || []);
    // サブコン別小計の客先用表示名を復元（_rebuildTable → renderSubconGroups より前にセット）
    if (typeof setSubconAliases === 'function') setSubconAliases(data.subconAliases || {});
    if (typeof setSubconRemarks === 'function') setSubconRemarks(data.subconRemarks || {});
    if (typeof setSubconGroupNotes === 'function') setSubconGroupNotes(data.groupNotes || {});
    if (typeof setGroupDisplayState === 'function') setGroupDisplayState(data.groupDisplayState || null);
    // 読み込む案件の data.fields に存在しないフィールド（機能追加前に保存された古い
    // プリセット等でキー自体が無い場合）は、直前に開いていた別案件の値をそのまま
    // 引き継いでしまう（例：参照URLが別案件に漏れて表示される）。qf-status で対応
    // 済みだった問題を全フィールドへ一般化し、対象外のフィールドは先に空へ戻す。
    // ヘッダー項目（_HEADER_FIELD_IDS）は keepHeaderIfEmpty 指定時のみ対象外（現在値を保持）。
    // 案件を開く経路は指定せず、保存内容どおりに復元する（空の項目に前の案件の値を残さない）。
    // 一時的な UI 操作用フィールドも _clearQuoteForm と同じ SKIP で対象外にする。
    const _SKIP_FIELDS = ['rowInsertPos', 'rowPatternInsertPos', 'bulkCatSet', 'bulkSubconSet', 'selectAllChk', 'qfRelKind', 'qfRelInput', 'hzAiReply'];
    document.querySelectorAll(
      '#tab-quote-make .quote-main input[id], #tab-quote-make .quote-main select[id], #tab-quote-make .quote-main textarea[id], #rmSheet input[id], #rmSheet select[id], #rmSheet textarea[id]'   // #rmSheet＝画面下の全体リマーク（引き出し）
    ).forEach(el => {
      if (_SKIP_FIELDS.includes(el.id) || (keepHeaderIfEmpty && _HEADER_FIELD_IDS.includes(el.id))) return;
      if (el.closest('.quote-cmdbar')) return;
      if (Object.prototype.hasOwnProperty.call(data.fields || {}, el.id)) return;
      if (el.type === 'checkbox') el.checked = false; else el.value = '';
    });
    Object.entries(data.fields || {}).forEach(([id, val]) => {
      // ヘッダー項目（仮REF/顧客名/担当者等）はプリセット側が空でも現在値を消さない
      if (keepHeaderIfEmpty && _HEADER_FIELD_IDS.includes(id) && !val) return;
      const el = document.getElementById(id);
      if (!el) return;
      if (id === 'qf-valid-until') {
        // SPOT表記（ISO日付以外の文字列）は type=text でないと value が入らないため、
        // 復元前に日付形式かどうかで input type を合わせてから値をセットする
        const isIsoDate = !val || /^\d{4}-\d{2}-\d{2}$/.test(val);
        el.type = isIsoDate ? 'date' : 'text';
        el.closest('.qf-valid-until-row')?.classList.toggle('qf-mode-spot', !isIsoDate);
        el.value = val || '';
        return;
      }
      if (el.type === 'checkbox') el.checked = val;
      else el.value = val;
    });
    // ステータスは必ずこのプリセットの値で確定させる（キー欠落・空でも前案件の値を
    // 引き継がない）。既定は「下書き中」。これを怠ると別案件のステータスが漏れて
    // 保存時に誤って上書きされる（case: 旧プリセットは data.fields に qf-status を持たない）。
    const _stEl = document.getElementById('qf-status');
    if (_stEl) _stEl.value = (data.fields && data.fields['qf-status']) ? data.fields['qf-status'] : '下書き中';
    const _wpEl = document.getElementById('qf-won-past');   // 📜 過去の受注の印も前の案件から引き継がない（won-past.js）
    if (_wpEl) _wpEl.value = (data.fields && data.fields['qf-won-past']) || '';
    // 変更点フィルタ（追加/削除/単価変更/その他）は「表示する」が既定。上の汎用ループは
    // キー欠落時に false（非表示）へ倒すため、ここでキーが無い場合だけ true に戻す。
    ['qf-revision-show-added', 'qf-revision-show-removed', 'qf-revision-show-price', 'qf-revision-show-other', 'qf-revision-show-total'].forEach(id => {
      const el = document.getElementById(id);
      if (el && !(data.fields && Object.prototype.hasOwnProperty.call(data.fields, id))) el.checked = true;
    });
    // 保存時の為替レートを先に復元する（スナップショット）。
    // 異通貨行の売単価は換算値を基準にするため、行を組み立てる前にレートを戻さないと
    // 保存時と違うレートで基準額・乗せ幅が算出されてしまう。
    if (data.fxSnapshot?.rates && Object.keys(data.fxSnapshot.rates).length) {
      _fxRates = { ...DEFAULT_FX_RATES, ...data.fxSnapshot.rates };
      saveFxRates();
      if (data.fxSnapshot.ts) localStorage.setItem(SharedStorage.KEYS.FX_LAST_FETCHED, data.fxSnapshot.ts);
      if (typeof setFxManual === 'function') setFxManual(data.fxSnapshot.manual || {});   // 保存時に手入力だった通貨（旧データは無し＝取得した値）
    }
    _rebuildTable(data);
    _restoreUiState(data.fields);
    // ここで初めて表全体の集計・再描画を 1 回だけ実行する（_rebuildTable 中は抑止済み）。
    // renderSubconGroups が先：グループ見出し・小計の仮想行を作ってから合計を出す。
    if (typeof renderSubconGroups === 'function') renderSubconGroups();
    if (typeof updateTotals === 'function') updateTotals();
    if (typeof updateSubtotalRows === 'function') updateSubtotalRows();
    if (typeof window.renderQuoteFxBar === 'function') window.renderQuoteFxBar();
    if (typeof updateRouteModeIcon === 'function') updateRouteModeIcon();
    if (typeof syncHazmatPanel === 'function') syncHazmatPanel();
    if (typeof syncMultiEntryFields === 'function') syncMultiEntryFields();
    if (typeof window.updateSectionSummaries === 'function') window.updateSectionSummaries();
    _triggerCarrierBmFetch();
    if (typeof window.renderQuoteMilestones === 'function') window.renderQuoteMilestones();
    if (typeof window.qfRenderTagChips === 'function') window.qfRenderTagChips();
    if (typeof window.qfRenderRelChips === 'function') window.qfRenderRelChips();
    if (typeof window.qmfSync === 'function') window.qmfSync();
    if (typeof window.ciSync === 'function') window.ciSync();
    if (typeof window.hsAiSync === 'function') window.hsAiSync();
    if (typeof window.cfSync === 'function') window.cfSync();
    if (typeof window.crqSync === 'function') window.crqSync();
    if (typeof window.htSync === 'function') window.htSync();
    if (typeof window.zpSync === 'function') window.zpSync();
    if (typeof window.icdRefresh === 'function') window.icdRefresh();
    if (typeof window.rfSync === 'function') window.rfSync();
    if (typeof window.cgSync === 'function') window.cgSync();
    if (typeof window.updateRemarkChar === 'function') window.updateRemarkChar();
    if (typeof window.syncRemarkChips === 'function') window.syncRemarkChips();
    if (typeof window.renderRemarkImages === 'function') window.renderRemarkImages();
    if (typeof window.updateQuoteStatusUI === 'function') window.updateQuoteStatusUI();
    if (typeof window.qfRefreshCustomerDetailBtn === 'function') window.qfRefreshCustomerDetailBtn();
    if (typeof window.refreshAllRowMasterDetailBtns === 'function') window.refreshAllRowMasterDetailBtns();
  }

  // 元に戻す／やり直しで表を組み直すと、行の番号（nm-2 → nm-1 など）が振り直され、保存した文字列と
  // 「いまの状態」の文字列が（見た目は同じでも）食い違う。そのままだと次の Ctrl+Z が
  // 「変更あり」と判定されて同じ状態を積み直し、何も戻らず・やり直しの履歴まで消えてしまう。
  // 組み直しが落ち着いた時点の実際の状態を「最後の確定状態」にそろえておく。
  function _resyncLastSnapshot() {
    const cur = _currentSnapshot();
    if (cur !== null) _lastSnapshot = cur;
  }

  function quoteUndo() {
    if (typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode()) { quoteShowToast('👁 閲覧中は変更できません', 'info', 2000); return; }   // ボタン・メニューから押しても閲覧中は動かさない
    snapshotNow(); // 入力途中の保留分を確定
    if (!_undoStack.length) {
      quoteShowToast('ℹ️ これ以上戻せません', 'info', 1500);
      return;
    }
    const prev = _undoStack.pop();
    if (_lastSnapshot !== null) _redoStack.push(_lastSnapshot);
    if (_redoStack.length > _UNDO_MAX) _redoStack.shift();
    _historyApplying = true;
    try {
      const data = JSON.parse(prev);
      _applyQuoteData(data);
    } catch(e) { /* ignore */ }
    _lastSnapshot = prev;
    // DOM 変更で発火する mutation/input は無視するため、少し遅らせて解除
    setTimeout(() => { _historyApplying = false; _resyncLastSnapshot(); }, 150);
    _updateHistoryButtonsUI();
    quoteShowToast('↶ 元に戻しました', 'info', 1200);
  }

  function quoteRedo() {
    if (typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode()) { quoteShowToast('👁 閲覧中は変更できません', 'info', 2000); return; }   // ボタン・メニューから押しても閲覧中は動かさない
    if (!_redoStack.length) {
      quoteShowToast('ℹ️ やり直す変更がありません', 'info', 1500);
      return;
    }
    const next = _redoStack.pop();
    if (_lastSnapshot !== null) _undoStack.push(_lastSnapshot);
    if (_undoStack.length > _UNDO_MAX) _undoStack.shift();
    _historyApplying = true;
    try {
      const data = JSON.parse(next);
      _applyQuoteData(data);
    } catch(e) { /* ignore */ }
    _lastSnapshot = next;
    setTimeout(() => { _historyApplying = false; _resyncLastSnapshot(); }, 150);
    _updateHistoryButtonsUI();
    quoteShowToast('↷ やり直しました', 'info', 1200);
  }

  function _updateHistoryButtonsUI() {
    const u = document.getElementById('btnQuoteUndo');
    const r = document.getElementById('btnQuoteRedo');
    const um = document.getElementById('btnQuoteUndoMenu');
    const rm = document.getElementById('btnQuoteRedoMenu');
    if (u) u.disabled = _undoStack.length === 0;
    if (r) r.disabled = _redoStack.length === 0;
    if (um) um.disabled = _undoStack.length === 0;
    if (rm) rm.disabled = _redoStack.length === 0;
  }

  // 見積タブ表示時に初期化（initQuoteState から呼ぶ）
  function initQuoteHistory() {
    _undoStack.length = 0;
    _redoStack.length = 0;
    _lastSnapshot = _currentSnapshot();
    _updateHistoryButtonsUI();
    // input/change（タイピング・選択変更）に対するデバウンス収録
    const root = document.getElementById('tab-quote-make') || document;
    root.addEventListener('input',  scheduleSnapshot);
    root.addEventListener('change', scheduleSnapshot);
    // テーブル行の追加・削除・ドラッグ並び替え・ソートを検出
    const tbody = document.getElementById('tableBody');
    if (tbody && typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => { if (!_inGroupRender) scheduleSnapshot(); })
        .observe(tbody, { childList: true });
    }
  }

  // 案件を開いた・新規にしたときに「元に戻す／やり直し」の履歴を空にする（2026-12・QA の指摘）。
  // 以前は見積タブの初期化のときにしか消えず、別の案件を開いたあとに Ctrl+Z を押すと
  // 前の案件の内容が画面に戻り、そのまま保存すると別の案件を上書きしてしまえた。
  // 読み込みの描き直しが落ち着くまで（0.4 秒）は収録を止め、落ち着いた状態を起点にする。
  window.quoteHistoryReset = function () {
    clearTimeout(_snapshotTimer);
    _undoStack.length = 0;
    _redoStack.length = 0;
    _historyApplying = true;
    _updateHistoryButtonsUI();
    setTimeout(() => {
      clearTimeout(_snapshotTimer);
      _historyApplying = false;
      _undoStack.length = 0;
      _redoStack.length = 0;
      _resyncLastSnapshot();
      _updateHistoryButtonsUI();
    }, 400);
  };

  // ===== 参照URL：貼り付けたURLを自動リンク化（複数可・改行/空白区切り） =====
  const _ruEsc = s => String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function _ruExtract(text) {
    if (!text) return [];
    const out = [], seen = new Set();
    const re = /https?:\/\/[^\s<>"'）)】」]+/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const u = m[0].replace(/[.,;:!?！？）)、。]+$/, ''); // 末尾の句読点・閉じ括弧は除外
      if (u && !seen.has(u)) { seen.add(u); out.push(u); }
    }
    return out;
  }
  function _ruShort(u) {
    try {
      const p = new URL(u);
      let s = p.hostname.replace(/^www\./, '') + (p.pathname && p.pathname !== '/' ? p.pathname : '');
      return s.length > 48 ? s.slice(0, 47) + '…' : s;
    } catch (_) { return u.length > 48 ? u.slice(0, 47) + '…' : u; }
  }
  // 参照URLの一覧（「📚 参照資料」カードの #qfSrcUrls）を、保存用の #qf-refurl の内容から描き直す。
  // 案件を開いたとき・URL を足す／消したときに呼ぶ。保存形式は従来どおり（URL を改行区切りで #qf-refurl に持つ）。
  window.renderRefUrlLinks = function () {
    const ta = document.getElementById('qf-refurl');
    const wrap = document.getElementById('qfSrcUrls');
    if (!ta || !wrap) return;
    const links = _ruExtract(ta.value);
    wrap.innerHTML = links.map(u =>
      '<div class="qf-attach-item src-url-item">' +
        '<a class="qf-att-open src-url-link" href="' + _ruEsc(u) + '" target="_blank" rel="noopener noreferrer" title="' + _ruEsc(u) + '">🔗 ' + _ruEsc(_ruShort(u)) + '</a>' +
        '<span class="qf-att-meta">URL</span>' +
        '<button type="button" class="qf-att-del src-url-del" data-url="' + _ruEsc(u) + '" title="この URL を外す">✕</button>' +
      '</div>'
    ).join('');
    if (typeof window.srcSyncEmpty === 'function') window.srcSyncEmpty();
  };
  // 互換：以前の「✎ 編集」。いまは資料を追加するダイアログを開く
  window.editRefUrl = function () { if (typeof window.srcAddOpen === 'function') window.srcAddOpen(); };
  // URL の取り出し・短縮表示・1 件の削除（資料を追加するダイアログ sources.js からも使う）
  window.refUrlExtract = _ruExtract;
  window.refUrlRemove = function (url) {
    const ta = document.getElementById('qf-refurl');
    if (!ta) return;
    const re = /https?:\/\/[^\s<>"'）)】」]+/g;
    let removed = false;
    const next = ta.value.replace(re, m => {
      if (removed) return m;
      const u = m.replace(/[.,;:!?！？）)、。]+$/, '');
      if (u === url) { removed = true; return ''; }
      return m;
    });
    ta.value = next.split(/\r?\n/).map(l => l.replace(/[ \t　]+$/, '')).filter(l => l.trim()).join('\n');
    if (!_ruExtract(ta.value).length) ta.value = '';   // URL が 1 件も無くなったら、一覧に出ない文の残りも消す（見えないごみを残さない）
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.dispatchEvent(new Event('change', { bubbles: true }));
    window.renderRefUrlLinks();
    if (typeof window.ciSync === 'function') window.ciSync();
  };
  // 一覧の ✕（URL を外す）は一覧のどこでも効くように委譲する
  document.addEventListener('click', function (e) {
    const btn = e.target.closest && e.target.closest('.src-url-del');
    if (!btn) return;
    e.preventDefault();
    window.refUrlRemove(btn.dataset.url || '');
  });

  // ===== 貨物セクション：関連知識・他法令 =====
  // 知識タブ（カテゴリ cat の サブタブ tabId）へジャンプし、任意で anchorId へスクロール
  window.gotoRef = function (cat, tabId, anchorId) {
    try {
      document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('active'));
      const catBtn = document.querySelector(`.cat-btn[onclick*="switchCategory('${cat}'"]`);
      if (catBtn) catBtn.classList.add('active');
      document.querySelectorAll('.sub-nav').forEach(s => s.classList.remove('active'));
      document.getElementById('sub-' + cat)?.classList.add('active');
      if (typeof switchTab === 'function') switchTab(tabId);
      const sub = document.getElementById('sub-' + cat);
      if (sub) {
        sub.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        const tb = sub.querySelector(`.tab-btn[onclick*="switchTab('${tabId}'"]`);
        if (tb) tb.classList.add('active');
      }
      setTimeout(() => {
        const el = anchorId ? document.getElementById(anchorId) : document.getElementById('tab-' + tabId);
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 70);
    } catch (e) { /* no-op */ }
  };

  // 輸入 他法令（関税法以外）11法令の要約。詳細は「🔒 貿易管理令・他法令」タブ。
  const _IMPORT_OTHER_LAWS = [
    { n: '食品衛生法',            o: '厚労省 検疫所',         t: '食品・添加物・容器包装・おもちゃ等。輸入届出が必要' },
    { n: '植物防疫法',            o: '農水省 植物防疫所',     t: '植物・種子・木材・果実等。検査・消毒・輸入禁止品に注意' },
    { n: '家畜伝染病予防法',      o: '農水省 動物検疫所',     t: '畜産物・肉製品・乳製品等。動物検疫・輸入禁止地域あり' },
    { n: '薬機法（医薬品医療機器等法）', o: '厚労省',          t: '医薬品・医薬部外品・化粧品・医療機器。薬監証明等' },
    { n: '電気用品安全法（PSE）', o: '経産省',                t: '電気用品。PSEマーク・技術基準適合が必要' },
    { n: '電波法（技適）',        o: '総務省',                t: '無線機能を持つ機器。技術基準適合証明（技適マーク）' },
    { n: '消費生活用製品安全法（PSC）', o: '経産省',          t: '特定製品（乳幼児用ベッド・ライター等）。PSCマーク' },
    { n: '化審法',                o: '経産省・厚労省・環境省', t: '化学物質。新規化学物質の届出・規制対象に注意' },
    { n: '毒物及び劇物取締法',    o: '厚労省',                t: '毒物・劇物。登録・表示・取扱の規制' },
    { n: 'ワシントン条約（CITES）', o: '経産省・環境省',      t: '絶滅危惧種・象牙・革製品等。輸出入許可（CITES許可書）' },
    { n: '外為法 輸入承認（IQ等）', o: '経産省',              t: '輸入割当・事前確認品目。輸入承認・確認が必要' },
  ];
  window.toggleCargoLawPanel = function () {
    const p = document.getElementById('cargoLawPanel');
    const btn = document.querySelector('.cargo-ref-chip--law');
    if (!p) return;
    if (!p.hidden) { p.hidden = true; if (btn) btn.classList.remove('is-on'); return; }
    const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    p.innerHTML =
      '<div class="cargo-law-head">📥 輸入通関 ― 他法令（関税法以外の規制）<span class="cargo-law-note">品目により許可・承認・確認が必要。通関前に要確認</span></div>' +
      '<table class="cargo-law-table"><thead><tr><th>法令</th><th>管轄</th><th>対象・ポイント</th></tr></thead><tbody>' +
      _IMPORT_OTHER_LAWS.map(l =>
        `<tr><td class="cargo-law-n">${esc(l.n)}</td><td class="cargo-law-o">${esc(l.o)}</td><td class="cargo-law-t">${esc(l.t)}</td></tr>`
      ).join('') +
      '</tbody></table>' +
      '<div class="cargo-law-foot"><button type="button" class="cargo-law-more" onclick="gotoRef(\'docs\',\'regs\',\'regs-import-other-laws\')">詳しい一覧（管轄・手続き・通関影響）を他法令タブで開く ↗</button></div>';
    p.hidden = false;
    if (btn) btn.classList.add('is-on');
  };

  // ===== 📝 メモのポップアウト（全画面・サイズ可変）=====
  // #qf-memo と #qf-memo-pop を双方向同期。ポップアウト側の編集も元欄の input を発火させ自動保存に乗せる。
  let _memoPopEscHandler = null;
  window.openMemoPopout = function () {
    const src = document.getElementById('qf-memo');
    const pop = document.getElementById('qf-memo-pop');
    const ov  = document.getElementById('qfMemoPopout');
    if (!src || !pop || !ov) return;
    pop.value = src.value;
    ov.hidden = false;
    // ポップアウトでの入力を元欄へ反映（input を発火 → 既存の自動保存リスナーが拾う）
    pop.oninput = () => {
      src.value = pop.value;
      src.dispatchEvent(new Event('input', { bubbles: true }));
    };
    _memoPopEscHandler = (e) => { if (e.key === 'Escape') { e.stopPropagation(); window.closeMemoPopout(); } };
    document.addEventListener('keydown', _memoPopEscHandler, true);
    setTimeout(() => { pop.focus(); }, 30);
  };
  window.closeMemoPopout = function () {
    const src = document.getElementById('qf-memo');
    const pop = document.getElementById('qf-memo-pop');
    const ov  = document.getElementById('qfMemoPopout');
    if (!ov) return;
    if (src && pop) {                       // 念のため最終同期
      src.value = pop.value;
      src.dispatchEvent(new Event('input', { bubbles: true }));
    }
    ov.hidden = true;
    if (_memoPopEscHandler) { document.removeEventListener('keydown', _memoPopEscHandler, true); _memoPopEscHandler = null; }
    if (src) src.focus();
  };

  // ===== 📌 メモ フロート付箋（スクロール追従・ドラッグ可）=====
  let _memoFloatUserClosed = false;  // × で閉じた後は自動表示しない
  let _memoFloatManualOpen = false;  // 📌 ボタンで明示的に開いた（自動非表示しない）
  let _memoSyncing = false;

  function _showMemoFloat(mode) {
    const fl  = document.getElementById('qfMemoFloat');
    const src = document.getElementById('qf-memo');
    const fta = document.getElementById('qf-memo-float-ta');
    const btn = document.getElementById('qfMemoFloatBtn');
    if (!fl || !fta) return;
    if (mode === 'manual') { _memoFloatManualOpen = true; _memoFloatUserClosed = false; }
    if (src) fta.value = src.value;
    fl.removeAttribute('hidden');
    if (btn) btn.classList.add('is-active');
  }

  function _hideMemoFloat() {
    const fl  = document.getElementById('qfMemoFloat');
    const btn = document.getElementById('qfMemoFloatBtn');
    if (!fl) return;
    fl.setAttribute('hidden', '');
    if (btn) btn.classList.remove('is-active');
  }

  window.toggleMemoFloat = function () {
    const fl = document.getElementById('qfMemoFloat');
    if (!fl) return;
    if (fl.hasAttribute('hidden')) {
      _showMemoFloat('manual');
    } else {
      _memoFloatUserClosed = true;
      _memoFloatManualOpen = false;
      _hideMemoFloat();
    }
  };

  window.closeMemoFloat = function () {
    _memoFloatUserClosed = true;
    _memoFloatManualOpen = false;
    _hideMemoFloat();
  };

  function _initMemoFloat() {
    const src = document.getElementById('qf-memo');
    const fta = document.getElementById('qf-memo-float-ta');

    // 付箋は「管理番号入力」セクションの中に書かれているため、そのままだと新画面でステップを切り替えたとき（セクションごと隠れる）や、
    // セクションを畳んだときに一緒に消える。見積タブ直下へ移し、どのステップでも・畳んでいても表示する。
    // （ダッシュボード・ほかのタブでは出さない＝css/quote.css の `#tab-quote-make.qp-dash > #qfMemoFloat`）
    {
      const fl0 = document.getElementById('qfMemoFloat'), tab0 = document.getElementById('tab-quote-make');
      if (fl0 && tab0 && fl0.parentElement !== tab0) tab0.appendChild(fl0);
    }
    // 案件を開く・新規にするとき、開いている付箋の中身も新しい案件のメモに合わせる
    window.qmfSync = function () {
      const fl = document.getElementById('qfMemoFloat');
      if (fl && !fl.hasAttribute('hidden') && fta && src) fta.value = src.value;
    };

    // #qf-memo → float 同期（float が開いているときのみ）
    if (src) {
      src.addEventListener('input', () => {
        if (_memoSyncing) return;
        const fl = document.getElementById('qfMemoFloat');
        if (fta && fl && !fl.hasAttribute('hidden')) {
          _memoSyncing = true;
          fta.value = src.value;
          _memoSyncing = false;
        }
      });
    }

    // float → #qf-memo 同期（自動保存リスナーに乗せる）
    if (fta) {
      fta.addEventListener('input', () => {
        if (_memoSyncing || !src) return;
        _memoSyncing = true;
        src.value = fta.value;
        src.dispatchEvent(new Event('input', { bubbles: true }));
        _memoSyncing = false;
      });
    }

    // ドラッグ移動（ヘッダーを掴む）
    const head = document.getElementById('qfMemoFloatHead');
    const fl   = document.getElementById('qfMemoFloat');
    if (head && fl) {
      let startX, startY, startL, startT;
      function onMove(e) {
        // 固定値（80px/40px）でクランプすると、付箋の実際の幅・高さより小さい場合に
        // 右端・下端に寄せたとき閉じるボタン（ヘッダー右側）が画面外へ出て押せなくなる
        // 不具合があったため、実際の要素サイズを基準にクランプする
        const w = fl.offsetWidth  || 80;
        const h = fl.offsetHeight || 40;
        fl.style.left   = Math.max(0, Math.min(window.innerWidth  - w, startL + e.clientX - startX)) + 'px';
        fl.style.top    = Math.max(0, Math.min(window.innerHeight - h, startT + e.clientY - startY)) + 'px';
      }
      function onUp() {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      }
      head.addEventListener('mousedown', e => {
        if (e.button !== 0) return;
        const rect = fl.getBoundingClientRect();
        fl.style.left = rect.left + 'px'; fl.style.top  = rect.top  + 'px';
        fl.style.right = 'auto';          fl.style.bottom = 'auto';
        startX = e.clientX; startY = e.clientY;
        startL = rect.left; startT = rect.top;
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
        e.preventDefault();
      });
    }

    // 画面の幅・高さが小さくなったとき（ウィンドウを縮める・スマホを横向きにする）、ドラッグで動かした付箋が画面外に残って
    // 閉じるボタンまで押せなくならないよう、画面の中へ引き戻す（ドラッグ前＝CSS の位置のままなら何もしない）
    window.addEventListener('resize', () => {
      const f = document.getElementById('qfMemoFloat');
      if (!f || f.hasAttribute('hidden') || !f.style.left) return;
      const w = f.offsetWidth || 80, h = f.offsetHeight || 40;
      f.style.left = Math.max(0, Math.min(window.innerWidth  - w, parseFloat(f.style.left) || 0)) + 'px';
      f.style.top  = Math.max(0, Math.min(window.innerHeight - h, parseFloat(f.style.top)  || 0)) + 'px';
    });

    // IntersectionObserver：メモ欄が画面外に出たら自動表示（メモ欄を画面から隠した今は使わない。付箋は右下の「案件名・社内メモ」ボタンで開く。
    //   開く度に勝手に出てきて「消せない」ように見えるため、自動表示は廃止）
    const memoField = null;
    if (memoField && window.IntersectionObserver) {
      const obs = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          const hasMemo = src && src.value.trim().length > 0;
          if (!entry.isIntersecting && hasMemo && !_memoFloatUserClosed) {
            _showMemoFloat('auto');
          } else if (entry.isIntersecting && !_memoFloatManualOpen) {
            _hideMemoFloat();
          }
        });
      }, { threshold: 0 });
      obs.observe(memoField);
    }
  }
  window._initMemoFloat = _initMemoFloat;

  function gatherAllData() {
    // 物量パターンの紐付け（数量・表示/非表示・除外・航路）は、数量欄の入力などで「メモリ上」だけ更新される。
    // 保存の直前に必ず隠し項目（cond-packing-patterns）へ書き出す（これが古いまま保存されると、開き直したときに
    // 古い紐付けの数量が書き戻され、「一括変更した数量が元に戻る」不具合になる）
    try { if (typeof _syncPackingPatternsData === 'function') _syncPackingPatternsData(); } catch (e) {}
    // フォーム値
    const fields = {};
    document.querySelectorAll('input[id], select[id], textarea[id]').forEach(el => {
      if (['csvFileInput','importFileInput','rowPatternImportFile','qf-memo-pop','qf-memo-float-ta','qfRelKind','qfRelInput','hzAiReply'].includes(el.id)) return;
      fields[el.id] = el.type === 'checkbox' ? el.checked : el.value;
    });
    // テーブル行（通常行 / 小計行 / リマーク行をすべて保存）
    const rows = [];
    document.querySelectorAll('#tableBody tr').forEach(tr => {
      if (tr.dataset.virtual) return; // サブコングループヘッダー（仮想行）はスキップ
      if (tr.dataset.type === 'subtotal') {
        rows.push({ _type: 'subtotal', label: tr.querySelector('.subtotal-label')?.value || '' });
        return;
      }
      if (tr.dataset.type === 'remark') {
        // child：明細の下に付けたリマーク（子リマーク）か。開き直したときに親の明細とつなぎ直す（親を見積書に出さないと一緒に隠れる）
        rows.push({ _type: 'remark', text: tr.querySelector('.remark-row-input')?.value || '', internal: tr.dataset.internal === '1', child: tr.dataset.parentId ? 1 : 0 });
        return;
      }
      if (tr.dataset.type === 'internal') {
        // 旧タイプ互換（現行コードでは生成されない）：リマーク行（社内メモ状態）として保存し正規化
        rows.push({ _type: 'remark', text: tr.querySelector('.internal-row-input')?.value || '', internal: true });
        return;
      }
      const cells = [ tr.querySelector('.row-select-chk')?.checked ?? false ];
      ROW_CELL_FIELDS.forEach(f => {
        const el = tr.querySelector(`[data-field="${f}"]`);
        cells.push(el ? (el.type === 'checkbox' ? el.checked : el.value) : '');
      });
      const rowObj = { _type: 'data', cells };
      if (tr.dataset.cntLink === '1') rowObj.cntLink = true;
      if (tr.dataset.ctnOff === '1') rowObj.ctnOff = true;           // 本数との連動を外した行（ctn-link.js）
      if (tr.dataset.hideQuote === '1') rowObj.hideQuote = true;
      if (tr.dataset.mergedInto) rowObj.mergedInto = tr.dataset.mergedInto;   // 統合先行の uid
      if (tr.dataset.pending === '1') rowObj.pending = true;          // 要調査（後で記入）
      if (tr.dataset.done === '1') {                                  // 入力完了マーク（押した日時・ユーザーつき）
        rowObj.done = true;
        if (tr.dataset.doneAt) rowObj.doneAt = tr.dataset.doneAt;
        if (tr.dataset.doneBy) rowObj.doneBy = tr.dataset.doneBy;
      }
      else if (tr.dataset.srcDoneAt) {                                // 引用元の入力完了（類似案件からインポートした行・この案件では未確認）
        rowObj.srcDoneAt = tr.dataset.srcDoneAt;
        if (tr.dataset.srcDoneBy) rowObj.srcDoneBy = tr.dataset.srcDoneBy;
        if (tr.dataset.srcFrom) rowObj.srcFrom = tr.dataset.srcFrom;
      }
      if (tr.dataset.portPair) rowObj.portPair = tr.dataset.portPair; // 港ペア（子グループ）
      if (tr.dataset.imp) { try { const im = JSON.parse(tr.dataset.imp); if (im && im.k) rowObj.imp = im; } catch (e) {} }   // 取り込み機能で入れた行の目印
      rows.push(rowObj);
    });
    // _rowFormat: v3 = 小計行・リマーク行を含む型付きオブジェクト配列
    return { fields, rows, ts: new Date().toISOString(), _rowFormat: 'v3-mixed-rows',
             remarkImages: (typeof getRemarkImages === 'function' ? getRemarkImages() : []),
             subconAliases: (typeof getSubconAliases === 'function' ? getSubconAliases() : {}),
             subconRemarks: (typeof getSubconRemarks === 'function' ? getSubconRemarks() : {}),
             groupNotes: (typeof getSubconGroupNotes === 'function' ? getSubconGroupNotes() : {}),
             groupDisplayState: (typeof getGroupDisplayState === 'function' ? getGroupDisplayState() : {}),
             fxSnapshot: { rates: { ..._fxRates }, ts: localStorage.getItem(SharedStorage.KEYS.FX_LAST_FETCHED) || null, manual: (typeof getFxManual === 'function' ? getFxManual() : {}) },
             ...(_loadedCopiedFrom ? { copiedFrom: _loadedCopiedFrom } : {}) };
  }

  /**
   * 旧形式を v3 に変換。
   * v1: rows が配列の配列、sv が末尾（index 14）
   * v2: rows が配列の配列、sv が index 2
   * v3: rows が {_type, ...} オブジェクトの配列（小計・リマーク含む）
   */
  function migrateRowCells(data) {
    if (!data) return data;
    if (data._rowFormat === 'v3-mixed-rows') return data;
    if (!Array.isArray(data.rows)) return data;
    const isV2 = data._rowFormat === 'v2-sv-after-cat';
    data.rows = data.rows.map(row => {
      // 既にオブジェクト形式（部分的に v3 移行済み）
      if (row && typeof row === 'object' && !Array.isArray(row)) return row;
      let cells = Array.isArray(row) ? row.slice() : [];
      if (!isV2 && cells.length === 15) {
        // v1→v2: sv を末尾から index 2 へ
        const sv = cells[14];
        cells.splice(14, 1);
        cells.splice(2, 0, sv);
      }
      return { _type: 'data', cells };
    });
    data._rowFormat = 'v3-mixed-rows';
    return data;
  }

  function showSaveStatus(msg) {
    const el = document.getElementById('saveStatus');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 3500);
  }

  // ========== ゾーン構成プリセット適用 ==========
  // 指定コンテナ内の全ての .sc-input（サブコン入力）から、空でない値を出現順に集める。
  // ピースごとの複数サブコン入力（sc-entry の＋）、デフォルトサブコン（全ピース共通）
  // の複数登録の両方をこの1つの関数で扱う。
  function _getAllScValues(areaId) {
    const area = document.getElementById(areaId);
    if (!area) return [];
    return Array.from(area.querySelectorAll('.sc-input'))
      .map(el => el.value.trim())
      .filter(Boolean);
  }

  function _buildZonePresetItems() {
    const items = [];

    // Zone ① 出発地側 — 関与するサブコンごとに空行1行（同じサブコン名は1行にまとめる）。
    // ピースにサブコンが個別入力されていればそちらを優先、無ければデフォルトサブコン
    // （複数登録されていればその全社分）にフォールバックする。
    if (_zone1On) {
      const defs1 = _getAllScValues('z1DefaultScArea');
      const seen1 = new Set();
      const addZ1 = (svList) => {
        (svList.length ? svList : ['']).forEach(sv => {
          const k1 = (typeof subconNormKey === 'function') ? subconNormKey(sv) : sv;   // 表記ゆれ（全角・半角など）は 1 社
          if (seen1.has(k1)) return;
          seen1.add(k1);
          items.push({ cat: 'domestic', name: '', note: '', sv });
        });
      };
      if (document.getElementById('piece-pickup')?.checked) {
        const own = _getAllScValues('sc-pickup');
        addZ1(own.length ? own : defs1);
      }
      if (document.getElementById('piece-wh-origin')?.checked) {
        const own = _getAllScValues('sc-wh-origin');
        addZ1(own.length ? own : defs1);
      }
      if (document.getElementById('piece-customs-e')?.checked) {
        const own = _getAllScValues('sc-customs-e');
        addZ1(own.length ? own : defs1);
      }
      addZ1(defs1); // 港湾諸費用（常時）：登録した全デフォルトサブコン分
    }

    // Zone ② 幹線輸送 — 有効（enabled）航路のみ carrier 単位で空行1行
    const _z2Active = _routeEntries.filter(r => r.enabled !== false);
    const routes = _z2Active.length ? _z2Active : _routeEntries.length ? [] : [{
      carrier: document.getElementById('z2Carrier')?.value?.trim() || '',
      pol:     document.getElementById('z2Pol')?.value?.trim()     || '',
      pod:     document.getElementById('z2Pod')?.value?.trim()     || '',
    }];
    routes.forEach(r => {
      // 港ペア（POL → (Via) → POD）を行に付与し、サブコン(キャリア)配下で子グループ化する
      const pp = [r.pol, r.via, r.pod].map(s => (s || '').trim()).filter(Boolean).join(' → ');
      items.push({ cat: 'ocean', name: '', note: '', sv: r.carrier, pp });
    });

    // Zone ③ 到着地側 — 関与するサブコンごとに空行1行（Zone①と同じ考え方）
    if (_zone3On) {
      const defs3 = _getAllScValues('z3DefaultScArea');
      const seen3 = new Set();
      const addZ3 = (svList) => {
        (svList.length ? svList : ['']).forEach(sv => {
          const k3 = (typeof subconNormKey === 'function') ? subconNormKey(sv) : sv;   // 表記ゆれ（全角・半角など）は 1 社
          if (seen3.has(k3)) return;
          seen3.add(k3);
          items.push({ cat: 'overseas', name: '', note: '', sv });
        });
      };
      addZ3(defs3); // 仕向港費用（常時）：登録した全デフォルトサブコン分
      if (document.getElementById('piece-customs-i')?.checked) {
        const own = _getAllScValues('sc-customs-i');
        addZ3(own.length ? own : defs3);
      }
      if (document.getElementById('piece-wh-dest')?.checked) {
        const own = _getAllScValues('sc-wh-dest');
        addZ3(own.length ? own : defs3);
      }
      if (document.getElementById('piece-deliver')?.checked) {
        const own = _getAllScValues('sc-deliver');
        addZ3(own.length ? own : defs3);
      }
    }

    return items;
  }

  // ルート（出発地側・幹線輸送・到着地側）で入力したサブコン名の一覧（費用入力で枠をつくる候補に使う）。
  // [{name, side:'origin'|'main'|'dest', sideLabel, cat}]。同じ会社（表記ゆれも）は最初の 1 つだけ。
  window.routeSubcons = function () {
    const out = [], seen = new Set();
    const norm = v => (typeof subconNormKey === 'function') ? subconNormKey(v) : String(v || '').trim().toLowerCase();
    const add = (name, side, sideLabel, cat, rst) => {
      const v = String(name || '').trim(); if (!v) return;
      const k = norm(v); if (!k || seen.has(k)) return;
      seen.add(k); out.push({ name: v, side, sideLabel, cat, rst: rst || '' });
    };
    const zone = (on, defArea, pieces, side, label, cat) => {
      if (!on) return;
      _getAllScValues(defArea).forEach(v => add(v, side, label, cat));
      pieces.forEach(([pid, area]) => { if (document.getElementById(pid)?.checked) _getAllScValues(area).forEach(v => add(v, side, label, cat)); });
    };
    zone(_zone1On, 'z1DefaultScArea', [['piece-pickup', 'sc-pickup'], ['piece-wh-origin', 'sc-wh-origin'], ['piece-customs-e', 'sc-customs-e']], 'origin', '出発地側', 'domestic');
    // 航路は採用したものだけでなく、検討中・使用不可のものも出す（採用の前に複数のサブコンを比べるため・2026-12）。
    // 同じ会社が複数の航路にあるときは 採用 → 検討中 → 使用不可 の順に 1 つだけ（rst＝''／'cand'／'ng'）。
    if (_routeEntries.length) {
      const rank = r => r.ng ? 2 : (r.enabled !== false ? 0 : 1);
      _routeEntries.slice().sort((a, b) => rank(a) - rank(b)).forEach(r => {
        const rst = ['', 'cand', 'ng'][rank(r)];
        add(r.carrier, 'main', '幹線輸送', 'ocean', rst);
        (Array.isArray(r.segs) ? r.segs : []).forEach(x => x && add(x.carrier, 'main', '幹線輸送', 'ocean', rst));
      });
    } else {
      add(document.getElementById('z2Carrier')?.value, 'main', '幹線輸送', 'ocean');
    }
    zone(_zone3On, 'z3DefaultScArea', [['piece-customs-i', 'sc-customs-i'], ['piece-wh-dest', 'sc-wh-dest'], ['piece-deliver', 'sc-deliver']], 'dest', '到着地側', 'overseas');
    return out;
  };

  function applyZoneBasedPreset() {
    const items = _buildZonePresetItems();
    if (!items.length) {
      quoteShowToast('⚠️ プリセット項目がありません。ゾーン設定を確認してください。', 'warn');
      return;
    }

    // 明細がまだ無い（最初の空の 1 行だけ）ときは、確認なしでその空の行と置き換える
    const _real = Array.from(document.querySelectorAll('#tableBody tr:not([data-virtual])')).filter(tr => !tr.dataset.type);
    const _blankOnly = !document.querySelector('#tableBody tr[data-type]') && _real.length <= 1 && _real.every(tr => {
      const id0 = tr.id.replace('row-', '');
      const g = f => (document.getElementById(`${f}-${id0}`)?.value || '').trim();
      return !g('sv') && !g('nm') && !(parseFloat(g('pp')) || 0) && !(parseFloat(g('bp')) || 0) && !g('pt');
    });
    if (_blankOnly) _real.forEach(tr => tr.remove());
    const existing = _blankOnly ? 0 : _real.length;
    if (existing > 0) {
      if (!confirm(`テーブルに ${existing} 行あります。末尾にルートのサブコン別の枠（空の明細 ${items.length} 行）を足しますか？\n（入れ替えたいときは、先に表をリセットしてから実行してください）`)) return;
    }

    let lastCur = 'JPY';
    const lastSelect = document.querySelector('#tableBody tr:last-child [id^="pc-"]');
    if (lastSelect) lastCur = lastSelect.value || 'JPY';

    const tbody = document.getElementById('tableBody');
    items.forEach(item => {
      rowCount++;
      const id = rowCount;
      const tr = document.createElement('tr');
      tr.id = 'row-' + id;
      tr.replaceChildren(buildRowHTML(id, item.cat, lastCur));
      tbody.appendChild(tr);
      if (item.pp) { const ptEl = document.getElementById('pt-' + id); if (ptEl) ptEl.value = item.pp; }  // 航路名をパターン（サブコン内の入れ子キー）に（行を表へ入れてから探す）
      const nmEl = document.getElementById('nm-'  + id); if (nmEl) nmEl.value = item.name;
      const ntEl = document.getElementById('nt-'  + id); if (ntEl) ntEl.value = item.note || '';
      const svEl = document.getElementById('sv-'  + id); if (svEl) svEl.value = item.sv   || '';
      if (typeof onCatChange === 'function') onCatChange(id);
      if (typeof onPay       === 'function') onPay(id);
      if (typeof initDrag    === 'function') initDrag(tr);
    });

    if (typeof renderSubconGroups === 'function') renderSubconGroups();  // 航路＝パターンの入れ子グループを描画
    updateTotals();
    quoteShowToast('✅ ルートのサブコン別に明細の枠をつくりました（' + items.length + '行）', 'success');
  }

  // ========== 方向・輸送モード プライマリセレクター ==========

  // 現在の選択状態を保持
  let _currentDirection = '';  // 'export' | 'import' | ''
  let _currentTransport = '';  // 'sea' | 'air' | ''
  let _currentSeaSub    = 'fcl'; // 'fcl' | 'lcl' | 'roro' | 'conv'

  // ---- スコープ拡張オプション状態 ----
  // ---- ゾーンビルダー状態 ----
  let _zone1On          = false; // Zone ① ON/OFF
  let _zone3On          = false; // Zone ③ ON/OFF
  let _whOriginOn       = false; // 🏬 出発地側 倉庫/梱包/バンニング
  let _whDestOn         = false; // 🏬 到着地側 倉庫/デバン
  // ---- 後方互換 (他関数が参照) ----
  let _pickupFromOrigin = false;
  let _deliverToDest    = false;
  let _packingService   = false; // 廃止（_whOriginOnに統合）
  let _customsExport    = false;
  let _customsImport    = false;

  // =========================================================
  // ゾーンビルダー関数群
  // =========================================================

  /** Zone ①/③ ON/OFF トグル */
  function _resetZonePieces(piecesId) {
    document.querySelectorAll('#' + piecesId + ' input[type=checkbox]').forEach(cb => {
      cb.checked = false;
      cb.disabled = true;
    });
    document.querySelectorAll('#' + piecesId + ' .piece-subcon-area').forEach(area => {
      area.style.display = 'none';
      const entries = area.querySelectorAll('.sc-entry');
      entries.forEach((e, i) => { if (i > 0) e.remove(); });
      const inp = area.querySelector('.sc-input');
      if (inp) { inp.value = ''; delete inp.dataset.auto; }
    });
    const dscArea = document.querySelector('#' + piecesId + ' .zone-default-entries');
    if (dscArea) {
      const dscEntries = dscArea.querySelectorAll('.sc-entry');
      dscEntries.forEach((e, i) => { if (i > 0) e.remove(); });
    }
    const dsc = document.querySelector('#' + piecesId + ' .zone-default-input');
    if (dsc) { dsc.value = ''; dsc.disabled = true; }
    const dscAddBtn = document.querySelector('#' + piecesId + ' .zone-default-sc .sc-add-btn');
    if (dscAddBtn) dscAddBtn.disabled = true;
  }

  // ゾーンカード（①出発地側／②幹線輸送／③到着地側）の折りたたみ。
  // ON/OFF（有効/無効）とは独立した、見た目だけの表示制御（保存はしない・毎回展開状態で開く）。
  function toggleZoneCollapse(n) {
    const card = document.getElementById('zone' + n + 'Card');
    if (!card) return;
    const collapsed = card.classList.toggle('zone-collapsed');
    const btn = card.querySelector('.zone-collapse-btn');
    if (btn) btn.textContent = collapsed ? '▶' : '▼';
  }
  window.toggleZoneCollapse = toggleZoneCollapse;

  function toggleZone(n) {
    if (n === 1) {
      _zone1On = !_zone1On;
      const z1hidEl = document.getElementById('cond-zone1-on');
      if (z1hidEl) z1hidEl.value = _zone1On;
      const card = document.getElementById('zone1Card');
      const btn  = document.getElementById('zone1Btn');
      card?.classList.toggle('zone-off', !_zone1On);
      if (btn) {
        btn.textContent = _zone1On ? 'ON（有効）' : 'OFF（無効）';
        btn.title = _zone1On ? 'クリックすると出発地側ゾーンを無効にします' : 'クリックすると出発地側ゾーンを有効にします';
        btn.classList.toggle('on', _zone1On);
      }
      if (_zone1On) {
        document.querySelectorAll('#zone1Pieces input[type=checkbox]').forEach(cb => { cb.disabled = false; });
        document.querySelectorAll('#zone1Pieces .zone-default-input').forEach(el => { el.disabled = false; });
        const dscAddBtn1 = document.querySelector('#zone1Pieces .zone-default-sc .sc-add-btn');
        if (dscAddBtn1) dscAddBtn1.disabled = false;
        ['z1Place','z1Country','z1MapsBtn'].forEach(id => { const el = document.getElementById(id); if (el) el.disabled = false; });
      } else {
        _resetZonePieces('zone1Pieces');
        ['z1Place','z1Country','z1MapsBtn'].forEach(id => { const el = document.getElementById(id); if (el) el.disabled = true; });
      }
    } else if (n === 3) {
      _zone3On = !_zone3On;
      const z3hidEl = document.getElementById('cond-zone3-on');
      if (z3hidEl) z3hidEl.value = _zone3On;
      const card = document.getElementById('zone3Card');
      const btn  = document.getElementById('zone3Btn');
      card?.classList.toggle('zone-off', !_zone3On);
      if (btn) {
        btn.textContent = _zone3On ? 'ON（有効）' : 'OFF（無効）';
        btn.title = _zone3On ? 'クリックすると到着地側ゾーンを無効にします' : 'クリックすると到着地側ゾーンを有効にします';
        btn.classList.toggle('on', _zone3On);
      }
      if (_zone3On) {
        document.querySelectorAll('#zone3Pieces input[type=checkbox]').forEach(cb => { cb.disabled = false; });
        document.querySelectorAll('#zone3Pieces .zone-default-input').forEach(el => { el.disabled = false; });
        const dscAddBtn3 = document.querySelector('#zone3Pieces .zone-default-sc .sc-add-btn');
        if (dscAddBtn3) dscAddBtn3.disabled = false;
        ['z3Place','z3Country','z3MapsBtn'].forEach(id => { const el = document.getElementById(id); if (el) el.disabled = false; });
      } else {
        _resetZonePieces('zone3Pieces');
        ['z3Place','z3Country','z3MapsBtn'].forEach(id => { const el = document.getElementById(id); if (el) el.disabled = true; });
      }
    }
    applyZoneState();
    if (typeof window.renderQuoteMilestones === 'function') window.renderQuoteMilestones();
    if (typeof window.qfRenderTagChips === 'function') window.qfRenderTagChips();
    if (typeof window.qfRenderRelChips === 'function') window.qfRenderRelChips();
  }

  /** インコタームズ選択時のヒント表示（index.html の onchange="showIncotermsHint()" から呼ばれる） */
  function showIncotermsHint(val) {
    const el = document.getElementById('cond-incoterms-hint');
    if (!el) return;
    if (!val) { el.textContent = ''; el.style.display = 'none'; return; }
    const code = (val || '').replace(/（.*）$/, '').trim();
    const entry = (typeof INCO_DATA !== 'undefined') ? INCO_DATA.find(d => d.code === code) : null;
    if (entry) {
      el.textContent = entry.note;
      el.style.display = '';  // CSS の display:none を解除して表示
    } else {
      el.textContent = '';
      el.style.display = 'none';
    }
  }

  /** 危険品・特殊貨物 区分選択 → 追加入力パネル出し分け */
  function onHazmatChange(val) {
    const detail = document.getElementById('hazmatDetail');
    if (!detail) return;
    const panels = detail.querySelectorAll('.hazmat-panel');
    let matched = null;
    panels.forEach(p => {
      const on = (p.dataset.hazmatPanel === val);
      p.hidden = !on;
      if (on) matched = p;
    });
    // 一般貨物 or 未選択 → パネル全体を隠す
    detail.hidden = !matched;
    // パネル種別で配色を切替
    detail.classList.toggle('is-cold',  val === '温度管理品（冷蔵）' || val === '温度管理品（冷凍）');
    detail.classList.toggle('is-heavy', val === '重量物・大型貨物');
    detail.classList.toggle('is-other', val === 'その他（特記事項参照）');
    // 区分チップUIの点灯状態を同期（チップは #cond-hazmat を駆動するファサード。
    //   ユーザー操作・データ復元の両方が onHazmatChange を通るため、ここで一元管理する）
    document.querySelectorAll('#hazChips .haz-chip').forEach(chip => {
      const on = chip.dataset.hazValue === val;
      chip.classList.toggle('is-on', on);
      chip.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  /** 区分チップ → #cond-hazmat セレクトを駆動（保存/復元・プレビュー・PDF は従来どおりセレクト値を読む） */
  window.setHazmatChip = function (val) {
    const sel = document.getElementById('cond-hazmat');
    if (!sel) return;
    sel.value = val;
    // change を発火：inline onchange の onHazmatChange（パネル＋チップ同期）と
    //   見積タブの自動保存リスナーを両方通す
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  };

  /** 起動時・データ復元後に危険品パネルの表示状態を同期 */
  function syncHazmatPanel() {
    const sel = document.getElementById('cond-hazmat');
    if (sel) onHazmatChange(sel.value);
  }

  // ========== コンテナ／荷姿 複数エントリ管理 ==========
  // 「入力 → 追加 → 行追加」を繰り返して複数のコンテナ種類・荷姿を登録できる
  let _containerEntries = [];   // [{ type:"20'GP", count:2 }, ...]
  let _packingEntries   = [];   // ["カートン", "パレット", ...]（常に現在アクティブなパターンの entries を指す）
  // 荷姿・貨物明細の「想定パターン」（代替シナリオ。合算ではなく切り替えて比較する）。
  // 常に1件以上存在する。_packingEntries は _packingPatterns[_packingActiveIdx].entries への
  // 参照そのもの（同じ配列オブジェクトを指す）にしているため、既存の add/remove/update 系の
  // 関数はそのまま _packingEntries を触るだけで、自動的に現在のパターンへ反映される。
  // qtyLinks: { rowUid: 数量 }。「1コンテナの場合／2コンテナの場合」等、パターンごとに
  // 見積もりテーブルの数量を変えて保存・切替するための紐付け（row.js の onPay() で記録、
  // switchPackingPattern() で適用。個数・R/T・W/M・C/W等、単位を問わず任意の行で使える）
  // excludedUnits: ["単位\x00数量", ...]。「単位で数量を一括変更」パネル（scenario.js）で
  // チェックを外し「一括反映」の対象から除外した単位グループを、パターンごとに記憶する
  let _packingPatterns  = [{ name: '', entries: _packingEntries, qtyLinks: {}, excludedUnits: [], hideLinks: {}, groupExcludeLinks: {}, routeLinks: {} }];
  let _packingActiveIdx = 0;

  function _renderContainerEntries() {
    const data = document.getElementById('cond-container-data');
    if (data) data.value = JSON.stringify(_containerEntries);
    _syncActivePatternContainers();
    if (typeof _syncPackingPatternsData === 'function') _syncPackingPatternsData();
    // チップUIに反映：各チップの本数入力とアクティブ状態を _containerEntries から復元
    document.querySelectorAll('.cc-chip').forEach(chip => {
      const e = _containerEntries.find(x => x.type === chip.dataset.ctype);
      const input = chip.querySelector('.cc-count');
      const n = e ? e.count : 0;
      if (input && document.activeElement !== input) input.value = n > 0 ? n : '';
      chip.classList.toggle('is-active', n > 0);
    });
    // 旧リストUI（存在すれば後方互換で更新）
    const list = document.getElementById('containerEntryList');
    if (!list) return;
    if (!_containerEntries.length) {
      list.innerHTML = '<span class="me-empty">未登録 — 種類と本数を選んで「＋ 追加」（複数サイズ可）</span>';
      return;
    }
    list.innerHTML = _containerEntries.map((e, i) =>
      `<span class="me-chip"><span class="me-chip-text">${_escMulti(e.type)} <b>× ${e.count}</b></span>`
      + `<button type="button" class="me-chip-del" onclick="removeContainerEntry(${i})" title="削除">×</button></span>`
    ).join('');
  }

  // 各コンテナチップ（ドライ／RF／OT／FR）の内寸・外寸（＋容積/最大重量）は、ラベル横の「ⓘ」にしまい、
  // カーソルを乗せる（キーボードは焦点・タッチは押す）と小さな吹き出しで出す（チップ本体はすっきり保つ）。
  // ドライは SharedCalc.containerSpecs、RF/OT/FRは SPECIAL_CONTAINER_SPECS を情報源として m 換算表示。
  // FR（フラットラック）は高さ制限が無いため h が null になる想定で、その場合は「床面」表記にする。
  // ゆくゆくはコンテナ解説ページへリンクする想定：CONTAINER_GUIDE_LINKS に { "20'GP": "https://…" } を足すと、
  // 吹き出しの末尾に「📖 くわしく見る」を出す（空のうちは何も出さない）。
  const CONTAINER_GUIDE_LINKS = {};
  window.CONTAINER_GUIDE_LINKS = CONTAINER_GUIDE_LINKS;
  window.renderContainerChipDims = function () {
    const byName = {};
    if (window.SharedCalc && Array.isArray(SharedCalc.containerSpecs)) {
      SharedCalc.containerSpecs.forEach(s => { byName[s.name] = s; });
    }
    Object.assign(byName, SPECIAL_CONTAINER_SPECS);
    const m = v => (v / 100).toFixed(2);
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    document.querySelectorAll('.container-chip-grid .cc-chip[data-ctype]').forEach(chip => {
      const spec = byName[chip.dataset.ctype];
      if (!spec) return;
      if (chip.querySelector('.cc-info-wrap')) return;   // 二重挿入防止
      const hasHeight = spec.dims && spec.dims.h != null;
      const rows = [];
      if (spec.dims) rows.push(['内寸', hasHeight ? `${m(spec.dims.l)}×${m(spec.dims.w)}×${m(spec.dims.h)} m` : `${m(spec.dims.l)}×${m(spec.dims.w)} m（床面・高さ制限なし）`, 'in']);
      if (spec.ext) rows.push(['外寸', spec.ext.h != null ? `${m(spec.ext.l)}×${m(spec.ext.w)}×${m(spec.ext.h)} m` : `${m(spec.ext.l)}×${m(spec.ext.w)} m`, 'ex']);
      if (spec.cbm) rows.push(['容積', `約 ${spec.cbm} m³`, 'cap']);
      if (spec.maxKg) rows.push(['最大重量', `${Number(spec.maxKg).toLocaleString()} kg（${(Number(spec.maxKg) / 1000).toFixed(1)} t）`, 'cap']);
      if (!rows.length) return;
      const name = (chip.querySelector('.cc-label b') || {}).textContent || chip.dataset.ctype;
      const link = CONTAINER_GUIDE_LINKS[chip.dataset.ctype];
      const wrap = document.createElement('span');
      wrap.className = 'cc-info-wrap';
      wrap.innerHTML =
        `<button type="button" class="cc-info" aria-label="${esc(name)} の寸法・容積を見る" aria-haspopup="true">i</button>` +
        `<span class="cc-info-pop" role="tooltip"><b class="cc-info-ttl">${esc(name)} の目安</b>` +
        rows.map(r => `<span class="cc-info-row cc-info-${r[2]}"><span class="cc-info-k">${r[0]}</span><span class="cc-info-v">${esc(r[1])}</span></span>`).join('') +
        (link ? `<a class="cc-info-link" href="${esc(link)}" target="_blank" rel="noopener">📖 くわしく見る ↗</a>` : '') +
        `</span>`;
      const label = chip.querySelector('.cc-label');
      if (label) label.appendChild(wrap); else chip.insertBefore(wrap, chip.firstChild);
    });
  };
  // タッチ端末など、ホバーできないときは「ⓘ」を押して開閉（外側を押す・Esc で閉じる）。ステップ操作とは干渉しない。
  document.addEventListener('click', e => {
    const btn = e.target.closest && e.target.closest('.cc-info');
    document.querySelectorAll('.cc-info-wrap.is-open').forEach(w => { if (!btn || w !== btn.parentNode) w.classList.remove('is-open'); });
    if (btn) { e.preventDefault(); btn.parentNode.classList.toggle('is-open'); }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('.cc-info-wrap.is-open').forEach(w => w.classList.remove('is-open'));
    const a = document.activeElement; if (a && a.classList && a.classList.contains('cc-info')) a.blur();   // 焦点で開いている吹き出しも閉じる
  });

  // チップの本数入力（0以下で解除）。データ形は従来どおり _containerEntries=[{type,count}]
  window.setContainerChip = function (type, raw) {
    const n = Math.max(0, parseInt(raw, 10) || 0);
    const idx = _containerEntries.findIndex(e => e.type === type);
    if (n <= 0) { if (idx >= 0) _containerEntries.splice(idx, 1); }
    else if (idx >= 0) _containerEntries[idx].count = n;
    else _containerEntries.push({ type, count: n });
    // hidden データ更新＋アクティブ状態反映（入力中のフィールドは触らない）
    const data = document.getElementById('cond-container-data');
    if (data) data.value = JSON.stringify(_containerEntries);
    document.querySelectorAll('.cc-chip').forEach(chip => {
      const e = _containerEntries.find(x => x.type === chip.dataset.ctype);
      chip.classList.toggle('is-active', !!(e && e.count > 0));
    });
    if (typeof window.renderQuoteCargoInfo === 'function') window.renderQuoteCargoInfo();
    if (typeof window.updateSectionSummaries === 'function') window.updateSectionSummaries();
    _syncContainerLinkedRows();
    _refreshContainerUnitSuggestions();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  };
  window.bumpContainerChip = function (btn, delta) {
    const chip = btn.closest('.cc-chip');
    const input = chip.querySelector('.cc-count');
    const n = Math.max(0, (parseInt(input.value, 10) || 0) + delta);
    input.value = n > 0 ? n : '';
    window.setContainerChip(chip.dataset.ctype, n);
  };

  // ========== コンテナ本数 → 見積行数量 連動（FCL） ==========
  function _syncContainerLinkedRows() {
    if (_currentSeaSub !== 'fcl') return;
    const total = _containerEntries.reduce((s, e) => s + (e.count || 0), 0);
    if (!total) return;
    let updated = 0;
    document.querySelectorAll('#tableBody tr[data-cnt-link="1"]').forEach(tr => {
      const id = tr.id.replace('row-', '');
      const pqEl = document.getElementById(`pq-${id}`);
      if (!pqEl) return;
      // 単位がコンテナタイプと一致すればそのタイプの本数、それ以外は合計本数
      const unit = document.getElementById(`un-${id}`)?.value?.trim() || '';
      const matched = _containerEntries.find(e => e.type === unit);
      const qty = matched ? matched.count : total;
      if (pqEl.value == qty) return;
      pqEl.value = qty;
      pqEl.dispatchEvent(new Event('input', { bubbles: true }));
      updated++;
    });
    if (updated && typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }

  // unit-list datalist にアクティブなコンテナタイプ名を追加
  function _refreshContainerUnitSuggestions() {
    const dl = document.getElementById('unit-list');
    if (!dl) return;
    // 既存のコンテナ由来 option を削除
    dl.querySelectorAll('option[data-cnt-type]').forEach(o => o.remove());
    // 本数が設定されているタイプを追加
    _containerEntries.forEach(e => {
      if (!e.type || !e.count) return;
      const opt = document.createElement('option');
      opt.value = e.type;
      opt.dataset.cntType = '1';
      dl.appendChild(opt);
    });
  }

  window.toggleCntLink = function (btn) {
    const tr = btn.closest('tr');
    if (!tr) return;
    const linked = tr.dataset.cntLink === '1';
    if (linked) {
      delete tr.dataset.cntLink;
      btn.classList.remove('is-linked');
      btn.title = 'コンテナ本数に数量を連動（FCL）';
    } else {
      tr.dataset.cntLink = '1';
      btn.classList.add('is-linked');
      btn.title = '連動中（クリックで解除）';
      _syncContainerLinkedRows();
    }
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  };

  // 特殊コンテナ（RF／OT／FR）チップの内寸・外寸・容積目安（cm・m³・kg）。
  // OT/FRの内寸（l/w）は OTFR_INNER（積載シミュレーションの基準値）と同じ数値を使い、
  // 表示と計算で数値が食い違わないようにする。FRは高さ制限が無いため dims.h は null にし、
  // renderContainerChipDims() 側で「床面」表記に切り替える。
  const SPECIAL_CONTAINER_SPECS = {
    "20'RF（冷凍）":           { dims: { l: 543,  w: 228, h: 225  }, ext: { l: 606,  w: 244, h: 259 }, cbm: 28,   maxKg: 20000 },
    "40'RF（冷凍）":           { dims: { l: 1150, w: 228, h: 225  }, ext: { l: 1219, w: 244, h: 259 }, cbm: 59,   maxKg: 25000 },
    "20'OT（オープントップ）": { dims: { l: 589,  w: 235, h: 230  }, ext: { l: 606,  w: 244, h: 259 }, cbm: 32,   maxKg: 21500 },
    "40'OT（オープントップ）": { dims: { l: 1203, w: 235, h: 230  }, ext: { l: 1219, w: 244, h: 259 }, cbm: 65,   maxKg: 26500 },
    "20'FR（フラットラック）": { dims: { l: 585,  w: 244, h: null }, ext: { l: 606,  w: 244, h: null }, cbm: null, maxKg: 30000 },
    "40'FR（フラットラック）": { dims: { l: 1203, w: 244, h: null }, ext: { l: 1219, w: 244, h: null }, cbm: null, maxKg: 40000 },
  };

  // ===== コンテナ カテゴリ（ドライ／特殊）・サブ（RF／OT・FR）・追加仕様 =====
  function _setCatUI(cat) {
    document.querySelectorAll('.cc-cat-tab').forEach(b => b.classList.toggle('is-on', b.dataset.cat === cat));
    const dry = document.getElementById('ccPaneDry');
    const sp  = document.getElementById('ccPaneSpecial');
    if (dry) dry.hidden = cat !== 'dry';
    if (sp)  sp.hidden  = cat !== 'special';
  }
  function _setSubUI(sub) {
    document.querySelectorAll('.cc-sub-tab').forEach(b => b.classList.toggle('is-on', b.dataset.sub === sub));
    const rf = document.getElementById('ccPaneRf');
    const ot = document.getElementById('ccPaneOtfr');
    if (rf) rf.hidden = sub !== 'rf';
    if (ot) ot.hidden = sub !== 'otfr';
  }
  window.setContainerCat = function (cat) { _setCatUI(cat); updateContainerSpec(); };
  window.setContainerSub = function (sub) {
    _setSubUI(sub);
    if (sub === 'otfr' && typeof window.recalcOverGauge === 'function') window.recalcOverGauge(); // 行を用意＋再計算
    else updateContainerSpec();
  };
  window.setRfVent = function (v) {
    document.querySelectorAll('#cc-rf-vent .cc-seg-btn').forEach(b => b.classList.toggle('is-on', b.dataset.val === v));
    updateContainerSpec();
  };
  // 追加仕様（RF温度帯・換気／OT・FR はみ出し寸法）を hidden #cond-container-spec に保存。
  // コンテナ本体データ（cond-container-data）の形は変えない（互換維持）。
  // OT/FR 用：基準コンテナの内寸（cm）。はみ出し ＝ max(0, 貨物実寸 − 内寸)
  const OTFR_INNER = {
    "20'OT（オープントップ）": { l: 589,  w: 235, h: 230 },
    "40'OT（オープントップ）": { l: 1203, w: 235, h: 230 },
    "20'FR（フラットラック）": { l: 585,  w: 244, h: null }, // フラットは高さ制限なし
    "40'FR（フラットラック）": { l: 1203, w: 244, h: null },
  };
  // 1行ぶん（貨物実寸 L×W×H ＋ 個数 ＋ 判定）の HTML。積載先コンテナは全行共通(#cc-og-ref)
  function _ogRowHTML(item) {
    item = item || {};
    const v = x => (x == null || x === '') ? '' : x;
    const qty = (item.qty == null || item.qty === '') ? '1' : item.qty;
    return `<div class="cc-og-row" data-og-row>
      <div class="cc-dims">
        <input type="number" class="cc-dim og-l" min="0" step="1" placeholder="長さ" inputmode="numeric" value="${v(item.l)}" oninput="recalcOverGauge()" /><span class="cc-dim-x">×</span>
        <input type="number" class="cc-dim og-w" min="0" step="1" placeholder="幅" inputmode="numeric" value="${v(item.w)}" oninput="recalcOverGauge()" /><span class="cc-dim-x">×</span>
        <input type="number" class="cc-dim og-h" min="0" step="1" placeholder="高さ" inputmode="numeric" value="${v(item.h)}" oninput="recalcOverGauge()" /><span class="cc-dim-unit">cm</span>
      </div>
      <span class="cc-og-qtylbl">個数</span>
      <input type="number" class="cc-dim og-qty" min="1" step="1" value="${v(qty)}" inputmode="numeric" title="個数" oninput="recalcOverGauge()" />
      <span class="cc-og-rowresult" data-state="empty">—</span>
      <button type="button" class="cc-og-del" onclick="removeOverGaugeRow(this)" title="このサイズを削除" aria-label="削除">✕</button>
    </div>`;
  }
  window.addOverGaugeRow = function (item) {
    const list = document.getElementById('ccOgList');
    if (!list) return;
    list.insertAdjacentHTML('beforeend', _ogRowHTML(item && item.l !== undefined ? item : {}));
    recalcOverGauge();
    const last = list.querySelector('[data-og-row]:last-child .og-l');
    if (last) last.focus();
  };
  window.removeOverGaugeRow = function (btn) {
    const row = btn?.closest('[data-og-row]');
    if (row) row.remove();
    recalcOverGauge();
  };
  function _ensureOgRows() {
    const list = document.getElementById('ccOgList');
    if (list && !list.querySelector('[data-og-row]')) list.insertAdjacentHTML('beforeend', _ogRowHTML({}));
  }
  window._ensureOgRows = _ensureOgRows;
  // 各レーンへピースを振り分けて最長レーンの長さを返す（Longest-Processing-Time 近似）
  function _packLaneLen(lengths, lanes) {
    const n = Math.max(1, lanes);
    const totals = new Array(n).fill(0);
    lengths.slice().sort((a, b) => b - a).forEach(len => {
      let mi = 0;
      for (let i = 1; i < n; i++) if (totals[i] < totals[mi]) mi = i;
      totals[mi] += len;
    });
    return Math.max.apply(null, totals);
  }
  // 1本の積載先コンテナに複数サイズを積む簡易シミュレーション（幅方向に複数列＝2列等を考慮）。
  // 列数ぶんのレーンへピースを振り分け、最長レーン長さを内寸長さと比較。幅・高さは断面判定。
  window.recalcOverGauge = function () {
    _ensureOgRows();
    const ref = document.getElementById('cc-og-ref')?.value || "20'OT（オープントップ）";
    const inner = OTFR_INNER[ref] || OTFR_INNER["20'OT（オープントップ）"];
    const colMode = document.getElementById('cc-og-cols')?.value || 'auto';
    const over = (cargo, lim) => (cargo != null && lim != null && cargo > lim) ? +(cargo - lim).toFixed(1) : 0;
    const rows = Array.from(document.querySelectorAll('#ccOgList [data-og-row]'));
    let anyInput = false, totalQty = 0, widthOver = false, heightOver = false, maxW = 0;
    const lengths = [];   // 個数ぶん展開した各ピースの長さ
    rows.forEach(row => {
      const num = sel => { const v = parseFloat(row.querySelector(sel)?.value); return Number.isFinite(v) ? v : null; };
      const cl = num('.og-l'), cw = num('.og-w'), ch = num('.og-h');
      let qty = parseInt(row.querySelector('.og-qty')?.value, 10);
      if (!Number.isFinite(qty) || qty < 1) qty = 1;
      const res = row.querySelector('.cc-og-rowresult');
      if (cl == null && cw == null && ch == null) { if (res) { res.dataset.state = 'empty'; res.innerHTML = '—'; } return; }
      anyInput = true;
      totalQty += qty;
      if (cw != null && cw > maxW) maxW = cw;
      if (cl != null) for (let i = 0; i < qty; i++) lengths.push(cl);
      const ogW = over(cw, inner.w), ogH = over(ch, inner.h);
      if (res) {
        const parts = [];
        if (ogW > 0) { parts.push(`幅 <b>+${ogW}</b>`); widthOver = true; }
        if (inner.h != null && ogH > 0) { parts.push(`高さ <b>+${ogH}</b>`); heightOver = true; }
        if (parts.length) { res.dataset.state = 'over'; res.innerHTML = '⚠️ ' + parts.join(' / ') + ' cm超過'; }
        else { res.dataset.state = 'fit'; res.innerHTML = (inner.h == null) ? '✅ 幅OK（FR高さ制限なし）' : '✅ 幅・高さOK'; }
      }
    });
    // 幅方向に入る最大列数（最大幅基準）。列指定が幅を超える場合はキャップして警告
    const maxColsByWidth = (maxW > 0) ? Math.max(1, Math.floor(inner.w / maxW)) : null;
    let effCols, colCapped = false;
    if (colMode === 'auto') {
      effCols = maxColsByWidth || 1;
    } else {
      const req = parseInt(colMode, 10) || 1;
      if (maxColsByWidth != null && req > maxColsByWidth) { effCols = maxColsByWidth; colCapped = true; }
      else effCols = req;
    }
    const requiredLen = +_packLaneLen(lengths, effCols).toFixed(1);
    const sim = document.getElementById('ccOgSim');
    if (sim) {
      if (!anyInput) {
        sim.dataset.state = 'empty';
        sim.innerHTML = '📦 貨物サイズを入力すると、1本に積めるかシミュレーションします（幅方向の列数を選べます）';
      } else {
        const remain = +(inner.l - requiredLen).toFixed(1);
        const lenOver = requiredLen > inner.l;
        const refShort = ref.replace(/（.*$/, '');
        const colTxt = effCols + '列' + (colMode === 'auto' ? '（自動）' : '');
        let head, state;
        if (lenOver) { state = 'over'; head = `⚠️ 1本に積みきれません（${colTxt}でも 長さ <b>+${+(requiredLen - inner.l).toFixed(1)}cm</b> 超過）`; }
        else { state = 'fit'; head = `✅ 1本（${refShort}・${colTxt}）に積載可能（残り長さ <b>${remain}cm</b>）`; }
        const xtra = [];
        if (colCapped) xtra.push(`幅方向は最大${maxColsByWidth}列まで（指定列数は入りません）`);
        if (widthOver) xtra.push('幅が内寸を超えるサイズあり');
        if (heightOver) xtra.push('高さが内寸を超えるサイズあり');
        if (xtra.length) { if (widthOver || heightOver) state = 'over'; head += `<br>⚠️ ${xtra.join(' ／ ')}`; }
        sim.dataset.state = state;
        sim.innerHTML = head + `<small>必要長さ ${requiredLen}cm ／ 内寸長さ ${inner.l}cm　・　計${totalQty}個・幅方向${effCols}列で配置　※実機・本船制限・固縛は別途要確認</small>`;
      }
    }
    updateContainerSpec();
  };
  window.updateContainerSpec = function () {
    const cat  = document.querySelector('.cc-cat-tab.is-on')?.dataset.cat || 'dry';
    const sub  = document.querySelector('.cc-sub-tab.is-on')?.dataset.sub || 'rf';
    const vent = document.querySelector('#cc-rf-vent .cc-seg-btn.is-on')?.dataset.val || '無';
    const gv = id => (document.getElementById(id)?.value || '').trim();
    // OT/FR：積載先コンテナ（全行共通）＋各サイズ（実寸×個数）から一列積みを集計
    const over = (cargo, lim) => (cargo != null && lim != null && cargo > lim) ? +(cargo - lim).toFixed(1) : 0;
    const n = x => { const v = parseFloat(x); return Number.isFinite(v) ? v : null; };
    const ogRef = document.getElementById('cc-og-ref')?.value || "20'OT（オープントップ）";
    const ogCols = document.getElementById('cc-og-cols')?.value || 'auto';
    const inner = OTFR_INNER[ogRef] || OTFR_INNER["20'OT（オープントップ）"];
    const ogItems = [];
    let totalQty = 0, maxW = 0;
    const lengths = [];
    document.querySelectorAll('#ccOgList [data-og-row]').forEach(row => {
      const rv = sel => (row.querySelector(sel)?.value || '').trim();
      const l = rv('.og-l'), w = rv('.og-w'), h = rv('.og-h');
      if (!l && !w && !h) return;   // 空行は保存しない
      let qty = parseInt(rv('.og-qty'), 10); if (!Number.isFinite(qty) || qty < 1) qty = 1;
      totalQty += qty;
      if (n(w) != null && n(w) > maxW) maxW = n(w);
      if (n(l) != null) for (let i = 0; i < qty; i++) lengths.push(n(l));
      ogItems.push({
        l, w, h, qty: String(qty),
        ogW: String(over(n(w), inner.w) || ''),
        ogH: String(inner.h == null ? '' : (over(n(h), inner.h) || '')),
      });
    });
    // 幅方向の列数を考慮した必要長さ（最長レーン）
    const maxColsByWidth = (maxW > 0) ? Math.max(1, Math.floor(inner.w / maxW)) : null;
    let effCols;
    if (ogCols === 'auto') effCols = maxColsByWidth || 1;
    else { const req = parseInt(ogCols, 10) || 1; effCols = (maxColsByWidth != null) ? Math.min(req, maxColsByWidth) : req; }
    const requiredLen = +_packLaneLen(lengths, effCols).toFixed(1);
    const first = ogItems[0] || {};
    const spec = {
      cat, sub,
      rfTemp: gv('cc-rf-temp'),
      rfVent: vent,
      ogRef,                       // 積載先コンテナ（全サイズ共通）
      ogCols,                      // 幅方向の列数モード（auto/1/2/3）
      ogItems,                     // [{l,w,h,qty,ogW,ogH}]
      // 積載シミュレーション結果のサマリ（列数考慮）
      ogSim: { cols: effCols, requiredLen: String(requiredLen || ''), innerLen: inner.l, totalQty, fits: requiredLen <= inner.l },
      // 後方互換：先頭サイズを従来フィールドにもミラー
      cargoL: first.l || '', cargoW: first.w || '', cargoH: first.h || '',
      ogL: '', ogW: first.ogW || '', ogH: first.ogH || '',
    };
    const el = document.getElementById('cond-container-spec');
    if (el) el.value = JSON.stringify(spec);
    if (typeof window.renderQuoteCargoInfo === 'function') window.renderQuoteCargoInfo();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  };
  // 復元：仕様入力欄を埋め、カテゴリ／サブの表示を選択（保存値→無ければ本数から推定）
  function _applyContainerView() {
    let spec = {};
    try { spec = JSON.parse(document.getElementById('cond-container-spec')?.value || '{}') || {}; } catch (e) { spec = {}; }
    const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
    setV('cc-rf-temp', spec.rfTemp);
    // OT/FR：積載先コンテナ（全行共通）を復元。旧データ（行ごと ref）は先頭サイズの ref を採用
    const sharedRef = spec.ogRef
      || (Array.isArray(spec.ogItems) && spec.ogItems[0] && spec.ogItems[0].ref)
      || "20'OT（オープントップ）";
    if (document.getElementById('cc-og-ref')) document.getElementById('cc-og-ref').value = sharedRef;
    // 幅方向の列数モードを復元（旧データに無ければ自動）
    if (document.getElementById('cc-og-cols')) document.getElementById('cc-og-cols').value = spec.ogCols || 'auto';
    // 貨物サイズ（複数）を復元。旧形式（単一 cargoL/W/H）は1行に変換
    let ogItems = Array.isArray(spec.ogItems) ? spec.ogItems.slice() : [];
    if (!ogItems.length && (spec.cargoL || spec.cargoW || spec.cargoH)) {
      ogItems = [{ l: spec.cargoL || '', w: spec.cargoW || '', h: spec.cargoH || '', qty: '1' }];
    }
    const ogList = document.getElementById('ccOgList');
    if (ogList) {
      ogList.innerHTML = ogItems.map(it => _ogRowHTML(it)).join('');
      _ensureOgRows();   // 0件なら空行を1つ用意
    }
    document.querySelectorAll('#cc-rf-vent .cc-seg-btn').forEach(b =>
      b.classList.toggle('is-on', b.dataset.val === (spec.rfVent || '無')));
    const SPECIAL = ["20'RF（冷凍）","40'RF（冷凍）","20'OT（オープントップ）","40'OT（オープントップ）","20'FR（フラットラック）","40'FR（フラットラック）"];
    const OTFR = ["20'OT（オープントップ）","40'OT（オープントップ）","20'FR（フラットラック）","40'FR（フラットラック）"];
    const hasSpecial = _containerEntries.some(e => SPECIAL.includes(e.type) && e.count > 0);
    const hasOtfr = _containerEntries.some(e => OTFR.includes(e.type) && e.count > 0);
    _setCatUI(spec.cat || (hasSpecial ? 'special' : 'dry'));
    _setSubUI(spec.sub || (hasOtfr ? 'otfr' : 'rf'));
    if (typeof window.recalcOverGauge === 'function') window.recalcOverGauge();
  }
  window._applyContainerView = _applyContainerView;

  function addContainerEntry() {
    const tEl = document.getElementById('cond-container-type');
    const cEl = document.getElementById('cond-container-count');
    const type = (tEl?.value || '').trim();
    const count = parseInt(cEl?.value, 10) || 1;
    if (!type) { if (typeof quoteShowToast==='function') quoteShowToast('⚠️ コンテナ種類を選択してください', 'warn', 1800); tEl?.focus(); return; }
    const existing = _containerEntries.find(e => e.type === type);
    if (existing) existing.count += count;
    else _containerEntries.push({ type, count });
    _renderContainerEntries();
    if (typeof window.renderQuoteCargoInfo === 'function') window.renderQuoteCargoInfo();
    // エディタをリセット（次の入力へ）
    if (tEl) tEl.value = '';
    if (cEl) cEl.value = '1';
    tEl?.focus();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  }

  function removeContainerEntry(i) {
    _containerEntries.splice(i, 1);
    _renderContainerEntries();
    if (typeof window.renderQuoteCargoInfo === 'function') window.renderQuoteCargoInfo();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  }

  // 想定パターン（_packingPatterns）を hidden へ保存。_packingEntries は現在アクティブな
  // パターンの entries そのもの（同一配列参照）なので、ここでは配列の中身を触らず
  // アクティブ index と全パターン分のスナップショットをまとめて書き出すだけでよい。
  // 輸送モード（FCL/LCL）を持つパターンは、コンテナの種類・本数もパターンごとに記憶する
  // （FCL案は20'GP×1、LCL案はコンテナなし、のように切替で入れ替えるため）
  let _qpatSwitching = false;   // 案を切り替えている間は、画面の貿易条件を「切替先の案の値」として控えない（切替先の値を反映する前に上書きしてしまうため）
  function _syncActivePatternContainers() {
    const act = _packingPatterns[_packingActiveIdx];
    if (act && (act.mode === 'fcl' || act.mode === 'lcl')) act.containers = (_containerEntries || []).map(e => ({ ...e }));
    // 貿易条件（インコタームズ）も案ごとに持つ：複数の案があるとき、いまの案に現在の値を控える（保存の直前・案の切替の直前に呼ばれる）
    if (act && _packingPatterns.length >= 2 && !_qpatSwitching) {
      const inco = document.getElementById('cond-incoterms');
      if (inco) act.incoterms = inco.value;
      act.places = _readPlaces();   // 集荷地・配送先も案ごとに持つ
    }
  }

  // ===== 案ごとの集荷地・配送先（出発地側／到着地側の「場所」「国」）=====
  const _PLACE_IDS = ['z1Place', 'z1Country', 'z3Place', 'z3Country', 'z1PlacesMore', 'z3PlacesMore'];   // 2 か所目以降（multi-places.js の隠し項目）も案ごと
  function _readPlaces() {
    const o = {};
    _PLACE_IDS.forEach(id => { const el = document.getElementById(id); o[id] = el ? el.value : ''; });
    return o;
  }
  // 値を持つ案だけ反映（持っていない旧い案は、いまの値のまま）。fire=true なら input/change を発火して画面の連動を動かす
  function _writePlaces(places, fire) {
    if (!places || typeof places !== 'object') return false;
    let changed = false;
    _PLACE_IDS.forEach(id => {
      const el = document.getElementById(id);
      if (!el || typeof places[id] !== 'string' || el.value === places[id]) return;
      el.value = places[id]; changed = true;
      if (fire) { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
    });
    return changed;
  }
  function _applyPatternPlaces(i) {
    const pat = _packingPatterns[i];
    if (pat) _writePlaces(pat.places, true);
  }
  function _clonePlaces(p) { return (p && typeof p === 'object') ? { ...p } : undefined; }
  // 案が 2 つ以上あるとき、集荷地・配送先の欄の下に「この場所は○○案の値です」を出す
  function _renderPlaceNotes() {
    const many = _packingPatterns.length >= 2;
    const pat = _packingPatterns[_packingActiveIdx];
    const nm = pat ? (pat.name || `パターン${_packingActiveIdx + 1}`) : '';
    [1, 3].forEach(z => {
      const inp = document.getElementById(`z${z}Place`);
      const row = inp && inp.closest('.zone-addr-row');
      if (!row) return;
      let n = document.getElementById(`z${z}PlaceNote`);
      if (!n) {
        n = document.createElement('div');
        n.id = `z${z}PlaceNote`; n.className = 'qpat-place-note';
        row.insertAdjacentElement('afterend', n);
      }
      if (!many) { if (!n.hidden) n.hidden = true; return; }
      const t = `📋 この${z === 1 ? '集荷地' : '配送先'}は「${nm}」の値です（案ごとに変えられます）`;
      if (n.textContent !== t) n.textContent = t;
      if (n.hidden) n.hidden = false;
    });
  }
  window.qpatRenderPlaceNotes = _renderPlaceNotes;

  function _syncPackingPatternsData() {
    const el = document.getElementById('cond-packing-patterns');
    if (!el) return;
    _syncActivePatternContainers();
    el.value = JSON.stringify({ activeIdx: _packingActiveIdx, patterns: _packingPatterns });
  }

  function _renderPackingPatternTabs() {
    renderQtyPatternBar();
    const _allBtn = document.getElementById('cdCopyAllBtn'); if (_allBtn) _allBtn.style.display = _packingPatterns.length > 1 ? '' : 'none';   // 全パターンのコピーは複数あるときだけ   // 見積もりテーブルの上の切替（編集中のパターンの表示）も合わせて更新
    const wrap = document.getElementById('cdPatternTabs');
    if (!wrap) return;
    // パターンが1件だけ（かつ無名）なら、まだ複数パターンを使っていない案件なので
    // タブ自体は出さず「＋ 別パターンを作成」だけ出す
    const onlyOneUnnamed = _packingPatterns.length === 1 && !_packingPatterns[0].name;
    const tabsHtml = onlyOneUnnamed ? '' : _packingPatterns.map((pt, i) => {
      const label = pt.name || `パターン${i + 1}`;
      const active = i === _packingActiveIdx;
      const n = (pt.entries || []).filter(e => e && e.pkg).length;
      const shown = _isPatternVisibleInQuote(pt, i);
      const modeBadge = pt.mode ? `<span class="cd-pattern-tab-mode is-${pt.mode}">${pt.mode.toUpperCase()}</span>` : '';
      return `<span class="cd-pattern-tab${active ? ' is-active' : ''}${shown ? '' : ' is-hidden-from-quote'}" onclick="switchPackingPattern(${i})" title="クリックでこのパターンに切り替え（他のパターンの内容は保持されます）">` +
        modeBadge +
        `<span class="cd-pattern-tab-label">${_escMulti(label)}</span>` +
        (n ? `<span class="cd-pattern-tab-count">${n}</span>` : '') +
        `<span class="cd-pattern-tab-vis" onclick="event.stopPropagation();togglePackingPatternVisibility(${i})" title="${shown ? 'クリックで「見積書に表示しない」に固定します（社内比較用のみになります）' : 'クリックで「見積書に表示」に固定します（選択中のタブでなくても表示されます）'}">${shown ? '📄' : '🔒'}</span>` +
        `<span class="cd-pattern-tab-rename" onclick="event.stopPropagation();renamePackingPattern(${i})" title="パターン名を変更">✎</span>` +
        (_packingPatterns.length > 1 ? `<span class="cd-pattern-tab-del" onclick="event.stopPropagation();removePackingPattern(${i})" title="このパターンを削除">×</span>` : '') +
        `</span>`;
    }).join('');
    wrap.innerHTML = tabsHtml +
      `<button type="button" class="cd-pattern-add-btn" onclick="addPackingPattern()" title="荷姿・貨物明細の代替シナリオ（例：パレット梱包の場合／バラ積みの場合）を追加し、切り替えて比較できます">＋ 別パターンを作成</button>` +
      `<button type="button" class="cd-pattern-add-btn cd-pattern-dup-btn" onclick="duplicatePackingPattern()" title="表示中のパターンの内容をコピーして新しいパターンを作ります（似た構成のパターンを作るときに便利）">📋 複製して作成</button>` + _patternModeControlsHtml();
  }

  // アクティブなパターンの輸送モード（FCL/LCL）指定と、FCL/LCL比較案のワンクリック作成
  function _patternModeControlsHtml() {
    if (_currentTransport === 'domestic') return '';
    const act = _packingPatterns[_packingActiveIdx] || {};
    const anyMode = _packingPatterns.some(pt => pt.mode);
    const sel = `<label class="cd-pattern-mode-wrap" title="このパターンを開いたとき、輸送モード（FCL/LCL）・コンテナ指定を自動で切り替えます。「FCL案」「LCL案」を並べて比較・併記したいときに指定します">` +
      `<span>輸送モード</span><select class="cd-pattern-mode-sel" onchange="setPackingPatternMode(this.value)">` +
      `<option value=""${act.mode ? '' : ' selected'}>指定なし</option>` +
      `<option value="fcl"${act.mode === 'fcl' ? ' selected' : ''}>FCL</option>` +
      `<option value="lcl"${act.mode === 'lcl' ? ' selected' : ''}>LCL</option>` +
      `<option value="air"${act.mode === 'air' ? ' selected' : ''}>AIR</option></select></label>`;
    const mk = anyMode ? '' :
      `<button type="button" class="cd-pattern-add-btn cd-pattern-fcllcl-btn" onclick="createFclLclPatterns()" title="今の内容を土台に「FCL案」「LCL案」の2パターンを作ります。LCL案では航路（NVOCC）や費用行を切り替えて、両案を比較・お客様へ併記できます">🆚 FCL/LCL比較案を作成</button>`;
    return mk + sel;
  }

  // パターンの輸送モードを反映（モード切替＋コンテナ指定の入れ替え）。FCL／LCL／AIR に対応（国内手配のみの案件では何もしない）
  function _applyPatternMode(i) {
    const pat = _packingPatterns[i];
    if (!pat || !pat.mode) return;
    if (_currentTransport === 'domestic') return;
    if (pat.mode === 'air') {
      if (_currentTransport !== 'air') setTransport('air');
      _containerEntries = [];   // 航空はコンテナを使わない
    } else {
      if (_currentTransport !== 'sea' || _currentSeaSub !== pat.mode) setTransport(pat.mode);
      if (pat.mode === 'lcl') _containerEntries = Array.isArray(pat.containers) ? pat.containers.map(e => ({ ...e })) : [];
      else if (Array.isArray(pat.containers)) _containerEntries = pat.containers.map(e => ({ ...e }));
    }
    _renderContainerEntries();
    if (typeof window.renderQuoteCargoInfo === 'function') window.renderQuoteCargoInfo();
  }

  // 案ごとの貿易条件を反映（値を持つ案だけ。持っていない案は、いまの値のまま触らない）。change を発火して行の「適用する貿易条件」・ヒント・要約も追従させる
  function _applyPatternIncoterms(i) {
    const pat = _packingPatterns[i];
    const sel = document.getElementById('cond-incoterms');
    if (!pat || !sel || pat.incoterms === undefined || pat.incoterms === null) return;
    if (sel.value === pat.incoterms) return;
    sel.value = pat.incoterms;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // ===== パターン併記出力（御見積書に FCL案／LCL案 を並べる） =====
  // 併記の対象：qf-multi-out が '1'（強制ON）なら「見積書に表示しない（🔒）」でない全パターン、
  // ''（自動）なら FCL と LCL の輸送モードを持つ2パターンがあるときだけ、'0'（OFF）なら併記しない。
  // 2件未満なら null（＝従来どおり現在のパターンだけの1枚出力）。
  window.getPackingPatternCount = function () { return _packingPatterns.length; };
  window.getOutputPatternViews = function () {
    const flag = document.getElementById('qf-multi-out')?.value || '';
    if (flag === '0' || _packingPatterns.length < 2) return null;
    const cands = _packingPatterns.map((pt, i) => ({ pt, i })).filter(({ pt }) => pt.showInQuote !== false);
    if (cands.length < 2) return null;
    // 自動：輸送モード（FCL／LCL／AIR）が異なる案が 2 つ以上あるときだけ併記する
    const effOf = i => _patternRouteMode(i) || _packingPatterns[i].mode || '';
    if (flag !== '1' && new Set(cands.map(c => effOf(c.i)).filter(Boolean)).size < 2) return null;
    return cands.map(({ pt, i }) => ({ idx: i, name: pt.name || `パターン${i + 1}`, mode: effOf(i) }));
  };

  // 指定パターンを「表示したとき」の状態で fn を同期実行し、必ず元の状態へ戻す（イベントは発火しない・保存もしない）。
  // 御見積書などの出力が参照する輸送モード・コンテナ・荷姿・航路の有効/無効を一時的に差し替えるだけ。
  window.withPatternView = function (i, fn) {
    const pat = _packingPatterns[i];
    if (!pat) return fn();
    const sel = document.getElementById('cond-mode');
    const saved = {
      idx: _packingActiveIdx, entries: _packingEntries, transport: _currentTransport, sub: _currentSeaSub,
      cont: _containerEntries, mode: sel ? sel.value : '', routes: (_routeEntries || []).map(r => r.enabled),
      view: window._outputPatternView,
    };
    const incoSel = document.getElementById('cond-incoterms');
    const savedInco = incoSel ? incoSel.value : '';
    let incoSwapped = false;
    const savedPlaces = _readPlaces();
    let placesSwapped = false;
    try {
      _packingActiveIdx = i;
      _packingEntries = pat.entries;
      const effMode = _patternRouteMode(i) || pat.mode;   // 採用される航路のモードを優先（2026-12）
      if (effMode === 'air' && _currentTransport !== 'domestic') {
        _currentTransport = 'air';
        if (sel) sel.value = '航空（AIR）';
        _containerEntries = [];
      } else if (effMode && _currentTransport !== 'domestic') {
        _currentTransport = 'sea';
        _currentSeaSub = effMode;
        const LABELS = { fcl: '海上（FCL）', lcl: '海上（LCL）', roro: '海上（RORO）', conv: '海上（在来船）' };
        if (sel) sel.value = LABELS[effMode];
        _containerEntries = effMode === 'fcl' ? (Array.isArray(pat.containers) ? pat.containers : _containerEntries) : [];
      }
      // 案ごとの貿易条件：行の「適用する貿易条件」の判定も、その案の値で引き直す（イベントは出さず、行の判定だけ更新）
      if (incoSel && pat.incoterms !== undefined && pat.incoterms !== null && pat.incoterms !== incoSel.value) {
        incoSel.value = pat.incoterms; incoSwapped = true;
        if (typeof window.rowRefreshIncoterms === 'function') window.rowRefreshIncoterms();
      }
      // 案ごとの集荷地・配送先（イベントは出さず、出力が読む欄の値だけ差し替える）
      placesSwapped = _writePlaces(pat.places, false);
      const links = pat.routeLinks || {};
      (_routeEntries || []).forEach(r => {
        if (r.rid && Object.prototype.hasOwnProperty.call(links, r.rid)) r.enabled = !!links[r.rid];
      });
      if (typeof window.routesNormalize === 'function') window.routesNormalize();   // 採用は 1 本だけ（Design 42-3）
      window._outputPatternView = i;
      // この案の航路・輸送モード・コンテナ・物量で、行の「航路未採用」「表示条件外」「貿易条件外」を引き直す（2026-12：
      // 以前は航路のつなぎがあるときだけ引き直し、表示条件（モード・コンテナ本数など）は開いている案の判定のまま出ていた）
      if (typeof window.recomputeRowValidity === 'function') window.recomputeRowValidity();
      return fn();
    } finally {
      window._outputPatternView = saved.view;
      _packingActiveIdx = saved.idx; _packingEntries = saved.entries;
      _currentTransport = saved.transport; _currentSeaSub = saved.sub; _containerEntries = saved.cont;
      if (sel) sel.value = saved.mode;
      (_routeEntries || []).forEach((r, k) => { r.enabled = saved.routes[k]; });
      if (placesSwapped) _writePlaces(savedPlaces, false);
      if (incoSwapped && incoSel) { incoSel.value = savedInco; if (typeof window.rowRefreshIncoterms === 'function') window.rowRefreshIncoterms(); }
      if (typeof window.recomputeRowValidity === 'function') window.recomputeRowValidity();   // 開いている案の判定へ戻す
    }
  };

  // 指定した航路（rid）を「採用した」ものとして fn を同期実行し、必ず元へ戻す（イベントは出さない・保存しない）。
  // 御見積書の画面で、未採用の航路を選んで出すとき／一括で出すときに使う（2026-12）。
  // 同じ組（片道・往路・復路）のほかの航路は外す。航路にモードがあれば、出力中だけ見積の輸送モードもそれにする。
  window.withRouteView = function (rid, fn) {
    const list = _routeEntries || [];
    const r = rid ? list.find(x => x.rid === rid) : null;
    if (!r || r.ng) return fn();
    const sel = document.getElementById('cond-mode');
    const saved = { routes: list.map(x => x.enabled), transport: _currentTransport, sub: _currentSeaSub, cont: _containerEntries, mode: sel ? sel.value : '' };
    try {
      const g = _rGroup(r);
      list.forEach(x => { if (_rGroup(x) === g) x.enabled = (x === r); });
      const m = ROUTE_MODES[r.mode] ? r.mode : '';
      if (m && _currentTransport !== 'domestic' && m !== _curModeKey()) {
        if (m === 'air') { _currentTransport = 'air'; if (sel) sel.value = '航空（AIR）'; _containerEntries = []; }
        else {
          _currentTransport = 'sea'; _currentSeaSub = m;
          const LABELS = { fcl: '海上（FCL）', lcl: '海上（LCL）', roro: '海上（RORO）', conv: '海上（在来船）' };
          if (sel) sel.value = LABELS[m];
          if (m !== 'fcl') _containerEntries = [];
        }
      }
      if (typeof window.recomputeRowValidity === 'function' && ((typeof window.ptRouteHasLinks === 'function' && window.ptRouteHasLinks()))) window.recomputeRowValidity();
      return fn();
    } finally {
      list.forEach((x, k) => { x.enabled = saved.routes[k]; });
      _currentTransport = saved.transport; _currentSeaSub = saved.sub; _containerEntries = saved.cont;
      if (sel) sel.value = saved.mode;
      if (typeof window.recomputeRowValidity === 'function' && ((typeof window.ptRouteHasLinks === 'function' && window.ptRouteHasLinks()))) window.recomputeRowValidity();
    }
  };
  // 御見積書で選べる航路（使用不可も含めて返す・選べないものは ng）
  window.routeChoicesForDoc = function () {
    return (_routeEntries || []).map((r, i) => ({ rid: r.rid, idx: i, plan: String(r.plan || '').trim(), carrier: r.carrier || '', mode: ROUTE_MODES[r.mode] ? r.mode : '',
      label: [r.pol, r.via, r.pod].map(x => String(x || '').trim()).filter(Boolean).join(' → '), adopted: _rAdopted(r), ng: !!r.ng, group: _rGroup(r) })).filter(x => x.rid);
  };

  window.setPackingPatternMode = function (mode) {
    const pat = _packingPatterns[_packingActiveIdx];
    if (!pat) return;
    mode = (mode === 'fcl' || mode === 'lcl' || mode === 'air') ? mode : '';
    pat.mode = mode || undefined;
    if (!mode || mode === 'air') delete pat.containers;
    else pat.containers = (_containerEntries || []).map(e => ({ ...e }));
    if (mode) _applyPatternMode(_packingActiveIdx);
    _renderPackingPatternTabs();
    _syncPackingPatternsData();
    if (typeof window.renderFclLcl === 'function') window.renderFclLcl();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  };

  // 今の内容を土台に FCL案／LCL案 の2パターンを作る（現在のモードが LCL なら LCL案が土台）
  window.createFclLclPatterns = function () {
    if (_packingPatterns.some(pt => pt.mode)) return;
    _syncActivePatternContainers();   // 複製の元になる、いまのコンテナ指定を確定してから読む
    const baseMode  = (_currentTransport === 'sea' && _currentSeaSub === 'lcl') ? 'lcl' : 'fcl';
    const otherMode = baseMode === 'fcl' ? 'lcl' : 'fcl';
    const label = m => m.toUpperCase() + '案';
    _packingPatterns.forEach((pt, i) => { if (!pt.name) pt.name = `パターン${i + 1}`; });
    const src = _packingPatterns[_packingActiveIdx];
    _snapshotAllQtyIntoPattern(_packingActiveIdx);
    if (_packingPatterns.length === 1 && /^パターン1$/.test(src.name)) src.name = label(baseMode);
    src.mode = baseMode;
    src.containers = (_containerEntries || []).map(e => ({ ...e }));
    const cloned = {
      name: label(otherMode),
      entries: (src.entries || []).map(e => ({ ...e })),
      showInQuote: src.showInQuote,
      qtyLinks: { ...(src.qtyLinks || {}) },
      excludedUnits: [...(src.excludedUnits || [])],
      hideLinks: { ...(src.hideLinks || {}) },
      groupExcludeLinks: { ...(src.groupExcludeLinks || {}) },
      routeLinks: { ...(src.routeLinks || {}) },
      mode: otherMode,
      incoterms: src.incoterms,
      places: _clonePlaces(src.places),
      containers: otherMode === 'lcl' ? [] : (src.containers || []).map(e => ({ ...e })),
    };
    _packingPatterns.splice(_packingActiveIdx + 1, 0, cloned);
    _renderPackingEntries();
    if (typeof window.quoteShowToast === 'function') {
      window.quoteShowToast(`🆚 「${src.name}」と「${cloned.name}」を作成しました。${label(otherMode)}のタブに切り替えて、航路（${otherMode === 'lcl' ? 'NVOCC' : '船社'}）と費用行を調整してください`, 'success', 6000);
    }
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  };

  window.switchPackingPattern = function (i) {
    if (i === _packingActiveIdx || !_packingPatterns[i]) return;
    _syncActivePatternContainers();   // 離れるパターンのコンテナ指定を確定
    _packingActiveIdx = i;
    _packingEntries = _packingPatterns[i].entries;
    _qpatSwitching = true;
    try {
      _applyPatternIncoterms(i);        // 案ごとの貿易条件
      _applyPatternPlaces(i);           // 案ごとの集荷地・配送先
      _applyPatternMode(i);             // FCL/LCL/AIR 指定があれば輸送モード・コンテナを切替
    } finally { _qpatSwitching = false; }
    _renderPackingEntries();
    _applyPatternQtyLinks(i);
    _applyPatternRouteLinks(i);
    _renderRouteEntries();
    _applyRouteMode();                  // 採用した航路にモードがあれば、案のモードより航路のモードを使う
    renderQtyPatternBar();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  };

  // パターンに保存済みの数量（qtyLinks：個数・R/T・W/M・C/W等、単位を問わず任意の行）を
  // 見積もりテーブルへ適用する。値が無い行（そのパターンではまだ数量を変えていない行）は
  // 現状の値のまま触らない。記録側は row.js の onPay() 参照。
  // ただし「他のパターンでは数量が紐付けられているのに、このパターンでは未設定」の行は
  // 値を書き換えずに残ることになり見落としやすいため、要確認の警告表示を付ける。
  function _applyPatternQtyLinks(i) {
    const pat = _packingPatterns[i];
    const links = (pat && pat.qtyLinks) || {};
    const hideLinks = (pat && pat.hideLinks) || {};
    const otherPatterns = _packingPatterns.filter((_, idx) => idx !== i);
    let hideChanged = false;
    document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(tr => {
      if (tr.dataset.type || tr.dataset.virtual) return;   // 小計・リマーク行・仮想行は対象外
      const id = tr.id.replace('row-', '');
      const uid = document.getElementById(`uid-${id}`)?.value;
      const pqEl = document.getElementById(`pq-${id}`);
      if (pqEl) {
        const hasLink = uid && Object.prototype.hasOwnProperty.call(links, uid);
        pqEl.classList.toggle('pq-pattern-linked', !!hasLink);
        const needsCheck = !hasLink && uid &&
          otherPatterns.some(pt => pt.qtyLinks && Object.prototype.hasOwnProperty.call(pt.qtyLinks, uid));
        pqEl.classList.toggle('pq-pattern-needs-check', !!needsCheck);
        pqEl.title = needsCheck
          ? '他の物量パターンではこの数量が個別に設定されていますが、このパターン（' + (pat.name || `パターン${i + 1}`) + '）ではまだ設定されていません。現在の値のまま変わりませんので、必要なら数量を入力し直してください。'
          : '';
        if (hasLink) {
          const qty = links[uid];
          if (pqEl.value != qty) {
            pqEl.value = qty;
            pqEl.dispatchEvent(new Event('input', { bubbles: true }));
          }
        }
      }
      // 見積書 表示/非表示（👁/🚫）の紐付けを適用
      const hideBtn = tr.querySelector('.row-hidequote-btn');
      const hasHideLink = uid && Object.prototype.hasOwnProperty.call(hideLinks, uid);
      const hideNeedsCheck = !hasHideLink && uid &&
        otherPatterns.some(pt => pt.hideLinks && Object.prototype.hasOwnProperty.call(pt.hideLinks, uid));
      if (hideBtn) {
        hideBtn.classList.toggle('hide-pattern-linked', !!hasHideLink);
        hideBtn.classList.toggle('hide-pattern-needs-check', !!hideNeedsCheck);
        if (hideNeedsCheck) {
          hideBtn.title = '他の物量パターンでは見積書表示/非表示が個別に設定されていますが、このパターン（' +
            (pat.name || `パターン${i + 1}`) + '）ではまだ設定されていません。必要ならクリックして設定し直してください。';
        } else {
          hideBtn.title = (tr.dataset.hideQuote === '1')
            ? '見積書で非表示中（クリックで出力に戻す）'
            : 'この行を見積書（プレビュー客先表示・PDF・Excel・CSV）に出力しない';
        }
      }
      if (hasHideLink) {
        const shouldHide = !!hideLinks[uid];
        const isHidden = tr.dataset.hideQuote === '1';
        if (shouldHide !== isHidden) {
          if (shouldHide) { tr.dataset.hideQuote = '1'; tr.classList.add('row-hidden-quote'); }
          else { delete tr.dataset.hideQuote; tr.classList.remove('row-hidden-quote'); }
          if (hideBtn) {
            hideBtn.classList.toggle('is-on', shouldHide);
            hideBtn.textContent = shouldHide ? '🚫' : '👁';
            hideBtn.title = shouldHide
              ? '見積書で非表示中（クリックで出力に戻す）'
              : 'この行を見積書（プレビュー客先表示・PDF・Excel・CSV）に出力しない';
          }
          hideChanged = true;
        }
      }
    });
    if (hideChanged && typeof updateTotals === 'function') updateTotals();
    // サブコン・サブコン×パターン見出しの「含む/除外」の紐付けを適用（row.js 側で定義）
    if (typeof _applyPatternGroupExcludeLinks === 'function') _applyPatternGroupExcludeLinks(i);
    renderQtyPatternBar();   // 「要確認」の行数を更新
  }

  // ===== 見積もりテーブルの上の「数量パターン」切替（FCL案／LCL案など） =====
  // 数量パターンを 2 つ以上使っているときだけ、編集中のパターンを表の操作バー（スクロールしても上に付く）に常時出し、その場で切り替えられるようにする。
  // あわせて、表の上端の線・数量の列見出しを、編集中のパターンの色（FCL＝緑／LCL＝青／指定なし＝茶）にする。
  // 枠線の凡例（緑＝このパターン専用の数量／橙の点線＝他のパターンだけに設定があり、このパターンは未設定）と、要確認の行数・ジャンプも出す。
  function renderQtyPatternBar() {
    try { _renderPlaceNotes(); } catch (_) {}
    const bar = document.getElementById('qtyPatternBar');
    const tab = document.getElementById('tab-quote-make');
    const hd  = document.getElementById('hdQtyPat');
    if (!bar) return;
    const multi = _packingPatterns.length >= 2;
    bar.hidden = false;   // 1 つだけのときも常に出す（「＋」から案を足せる入口）
    const act = _packingPatterns[_packingActiveIdx] || {};
    const label = p => p.name || `パターン${_packingPatterns.indexOf(p) + 1}`;
    const modeOf = p => { const k = p ? (_patternRouteMode(_packingPatterns.indexOf(p)) || p.mode) : ''; return (k === 'fcl' || k === 'lcl' || k === 'air') ? k : ''; };
    if (tab) tab.dataset.qpat = multi ? (modeOf(act) || 'other') : '';
    if (hd) { hd.hidden = !multi; hd.textContent = multi ? label(act) : ''; hd.title = multi ? '編集中のパターン：' + label(act) : ''; }
    // ブラウザのタブのように並べる（名前のダブルクリックで改名・ドラッグで並べ替え・× で削除・「＋」で追加）
    const tabs = _packingPatterns.map((pt, i) => {
      const on = i === _packingActiveIdx;
      const mode = modeOf(pt);
      const shown = pt.showInQuote !== false;   // 「見積書に出さない」を明示したときだけ印を付ける
      return `<div class="qpat-chip${on ? ' is-active' : ''}${mode ? ' is-' + mode : ''}${shown ? '' : ' is-hidden-from-quote'}" role="tab" aria-selected="${on}" tabindex="0" draggable="true" data-i="${i}" ` +
        `onclick="switchPackingPattern(${i})" ondblclick="qpatRename(${i}, event)" ` +
        `ondragstart="qpatDragStart(event, ${i})" ondragover="qpatDragOver(event)" ondrop="qpatDrop(event, ${i})" ondragend="qpatDragEnd()" ` +
        `onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();switchPackingPattern(${i});}" ` +
        `title="${_escMulti(label(pt))}（${on ? '編集中・ダブルクリックで名前を変更・ドラッグで並べ替え' : 'クリックで切り替え'}）${shown ? '' : '／見積書には出さない設定'}">` +
        (mode ? `<span class="qpat-mode">${mode.toUpperCase()}</span>` : '') +
        `<span class="qpat-name">${_escMulti(label(pt))}</span>` +
        (on ? `<button type="button" class="qpat-more" aria-label="この案のメニュー" onclick="event.stopPropagation();qpatMenu(this, ${i})" title="この案のメニュー（名前・モード・複製・見積書への表示・削除）">⋯</button>` : '') +
        (multi ? `<button type="button" class="qpat-x" aria-label="この案を削除" onclick="event.stopPropagation();removePackingPattern(${i})" title="この案を削除">×</button>` : '') +
        `</div>`;
    }).join('');
    const need = document.querySelectorAll('#tableBody .pq-pattern-needs-check').length;
    bar.innerHTML = `<div class="qpat-tabs" role="tablist" aria-label="案（パターン）">${tabs}` +
      `<button type="button" class="qpat-add" onclick="qpatAddMenu(this)" aria-label="パターンを追加" title="パターンを追加（FCL案・LCL案・AIR案・現在の案のコピー・空の案）">＋</button>` +
      `<button type="button" class="qpat-cmb" onclick="caseComboOpen()" aria-label="航路とサブコンの組み合わせ" title="案ごとに、使う航路とサブコンの組み合わせを選ぶ">🧩</button></div>` +
      (multi && need ? `<button type="button" class="qpat-need" onclick="jumpToQtyNeedsCheck()" title="他の案では数量が設定されているのに、この案では未設定の行（値は自動では変わりません）。クリックで最初の行へ移動します">⚠ 要確認 ${need} 行</button>` : '') +
      (multi ? `<span class="qpat-legend"><i class="qpat-sw is-linked"></i>この案専用の数量<i class="qpat-sw is-check"></i>他の案だけに設定あり</span>` : '');
    // 編集中のタブが見切れないように、横スクロールを合わせる（ページ自体はスクロールさせない）。
    // 大きさを測ると画面全体の配置を計算させるので、次の絵の直前に 1 回だけ（見積を開く途中で何度も呼ばれるため・2027-01）
    if (!_qpatScrollPend) _qpatScrollPend = requestAnimationFrame(_qpatScrollToActive);
  }
  let _qpatScrollPend = 0;
  function _qpatScrollToActive() {
    _qpatScrollPend = 0;
    const bar = document.getElementById('qtyPatternBar');
    if (!bar || bar.hidden) return;
    [bar, bar.querySelector('.qpat-tabs')].forEach(sc => {
      const on = sc && bar.querySelector('.qpat-chip.is-active');
      if (!on || sc.scrollWidth <= sc.clientWidth + 1) return;
      const a = on.getBoundingClientRect(), c = sc.getBoundingClientRect();
      if (a.right > c.right) sc.scrollLeft += a.right - c.right + 8;
      else if (a.left < c.left) sc.scrollLeft -= c.left - a.left + 8;
    });
  }

  // ----- 案のタブ操作（名前変更・並べ替え・追加・メニュー） -----
  function _qpatClosePop() { const el = document.getElementById('qpatPop'); if (el) el.remove(); document.removeEventListener('mousedown', _qpatOutside, true); document.removeEventListener('keydown', _qpatEsc, true); }
  function _qpatOutside(e) { const el = document.getElementById('qpatPop'); if (el && !el.contains(e.target)) _qpatClosePop(); }
  function _qpatEsc(e) { if (e.key === 'Escape') _qpatClosePop(); }
  function _qpatOpenPop(anchor, html) {
    _qpatClosePop();
    const pop = document.createElement('div');
    pop.id = 'qpatPop'; pop.className = 'qpat-pop'; pop.setAttribute('role', 'menu');
    pop.innerHTML = html;
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.top = Math.round(r.bottom + 4) + 'px';
    pop.style.left = Math.max(8, Math.min(Math.round(r.left), window.innerWidth - pop.offsetWidth - 8)) + 'px';
    setTimeout(() => { document.addEventListener('mousedown', _qpatOutside, true); document.addEventListener('keydown', _qpatEsc, true); }, 0);
    pop.addEventListener('click', e => { if (e.target.closest('[data-qpat-act]')) setTimeout(_qpatClosePop, 0); });
  }
  window.qpatAddMenu = function (anchor) {
    const item = (act, ico, t, d) => `<button type="button" role="menuitem" class="qpat-pop-item" data-qpat-act="${act}" onclick="qpatAddAct('${act}')"><b>${ico} ${t}</b><small>${d}</small></button>`;
    _qpatOpenPop(anchor,
      `<div class="qpat-pop-h">案を追加</div>` +
      item('fcl', '🚢', 'FCL案', '今の内容をコピーして、海上（FCL）の案にする') +
      item('lcl', '📦', 'LCL案', '今の内容をコピーして、海上（LCL）の案にする') +
      item('air', '✈️', 'AIR案', '今の内容をコピーして、航空（AIR）の案にする') +
      `<div class="qpat-pop-sep"></div>` +
      item('copy', '⧉', '今の案をコピー', '名前を付けて、そのままコピー（モードも引き継ぐ）') +
      item('blank', '＋', '空の案', '荷姿が空の新しい案（数量・表示は今のものを引き継ぐ）'));
  };
  window.qpatAddAct = function (act) {
    if (act === 'copy') return window.duplicatePackingPattern();
    if (act === 'blank') return window.addPackingPattern();
    return window.addModePattern(act);
  };
  // 今の案をコピーして、輸送モードを指定した新しい案（FCL案／LCL案／AIR案）を作り、その案へ切り替える
  window.addModePattern = function (mode) {
    if (mode !== 'fcl' && mode !== 'lcl' && mode !== 'air') return;
    _syncActivePatternContainers();
    _packingPatterns.forEach((pt, i) => { if (!pt.name) pt.name = `パターン${i + 1}`; });
    const src = _packingPatterns[_packingActiveIdx];
    _snapshotAllQtyIntoPattern(_packingActiveIdx);
    // 元の案にモードが無ければ、いまの輸送モードを元の案のモードとして控える（片方だけモードが無い状態にしない）
    if (!src.mode && _currentTransport !== 'domestic') {
      src.mode = _currentTransport === 'air' ? 'air' : (_currentSeaSub === 'lcl' ? 'lcl' : 'fcl');
      if (src.mode !== 'air') src.containers = (_containerEntries || []).map(e => ({ ...e }));
      if (/^パターン\d+$/.test(src.name) && _packingPatterns.length === 1) src.name = src.mode.toUpperCase() + '案';
    }
    const base = mode.toUpperCase() + '案';
    let nm = base, k = 2;
    while (_packingPatterns.some(pt => pt.name === nm)) nm = base + k++;
    const cloned = {
      name: nm,
      entries: (src.entries || []).map(e => ({ ...e })),
      showInQuote: src.showInQuote,
      qtyLinks: { ...(src.qtyLinks || {}) },
      excludedUnits: [...(src.excludedUnits || [])],
      hideLinks: { ...(src.hideLinks || {}) },
      groupExcludeLinks: { ...(src.groupExcludeLinks || {}) },
      routeLinks: { ...(src.routeLinks || {}) },
      mode,
      incoterms: src.incoterms,
      places: _clonePlaces(src.places),
      containers: mode === 'fcl' ? (Array.isArray(src.containers) ? src.containers.map(e => ({ ...e })) : (_containerEntries || []).map(e => ({ ...e }))) : undefined,
    };
    _packingPatterns.splice(_packingActiveIdx + 1, 0, cloned);
    _packingActiveIdx += 1;
    _packingEntries = _packingPatterns[_packingActiveIdx].entries;
    _qpatSwitching = true;
    try { _applyPatternMode(_packingActiveIdx); } finally { _qpatSwitching = false; }
    _renderPackingEntries();
    _applyPatternQtyLinks(_packingActiveIdx);
    _applyPatternRouteLinks(_packingActiveIdx);
    _renderRouteEntries();
    renderQtyPatternBar();
    if (typeof window.quoteShowToast === 'function') window.quoteShowToast(`「${nm}」を追加しました。航路と費用行（表示/非表示・数量）をこの案に合わせて調整してください`, 'success', 3500);
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  };
  window.qpatMenu = function (anchor, i) {
    const pt = _packingPatterns[i]; if (!pt) return;
    const m = pt.mode || '';
    const shown = _isPatternVisibleInQuote(pt, i);
    const modeBtn = (v, t) => `<button type="button" role="menuitemradio" aria-checked="${m === v}" class="qpat-pop-item qpat-pop-mode${m === v ? ' is-on' : ''}" data-qpat-act="mode" onclick="qpatMenuAct('mode','${v}')">${m === v ? '✓ ' : ''}${t}</button>`;
    const only1 = _packingPatterns.length <= 1;
    _qpatOpenPop(anchor,
      `<div class="qpat-pop-h">${_escMulti(pt.name || `パターン${i + 1}`)}</div>` +
      `<button type="button" role="menuitem" class="qpat-pop-item" data-qpat-act="rename" onclick="qpatMenuAct('rename')"><b>✎ 名前を変更</b></button>` +
      `<div class="qpat-pop-sub">輸送モード</div>` +
      `<div class="qpat-pop-modes">${modeBtn('', '指定なし')}${modeBtn('fcl', 'FCL')}${modeBtn('lcl', 'LCL')}${modeBtn('air', 'AIR')}</div>` +
      `<button type="button" role="menuitem" class="qpat-pop-item" data-qpat-act="dup" onclick="qpatMenuAct('dup')"><b>⧉ 複製</b></button>` +
      `<button type="button" role="menuitem" class="qpat-pop-item" data-qpat-act="cmb" onclick="qpatMenuAct('cmb')"><b>🧩 航路とサブコンの組み合わせ</b><small>案ごとに使う航路・サブコンを選ぶ</small></button>` +
      `<button type="button" role="menuitem" class="qpat-pop-item" data-qpat-act="vis" onclick="qpatMenuAct('vis')"><b>${shown ? '🔒 見積書に出さない' : '👁 見積書に出す'}</b><small>画面の案としては残ります</small></button>` +
      (only1 ? '' : `<div class="qpat-pop-sep"></div><button type="button" role="menuitem" class="qpat-pop-item is-danger" data-qpat-act="del" onclick="qpatMenuAct('del')"><b>🗑 この案を削除</b></button>`));
    window._qpatMenuIdx = i;
  };
  window.qpatMenuAct = function (act, v) {
    const i = window._qpatMenuIdx;
    if (act === 'rename') return setTimeout(() => window.qpatRename(i), 0);
    if (act === 'mode') return window.setPackingPatternMode(v);
    if (act === 'dup') return window.duplicatePackingPattern();
    if (act === 'cmb') return setTimeout(() => window.caseComboOpen && window.caseComboOpen(), 0);
    if (act === 'vis') return window.togglePackingPatternVisibility(i);
    if (act === 'del') return window.removePackingPattern(i);
  };
  // ----- 案ごとの「航路 × サブコンの組み合わせ」（case-combo.js の画面が使う・2026-12） -----
  // 読む：案・航路・サブコン（とサブコンの中のパターン）の一覧と、案ごとの採用航路・含む/除外。
  // 紐付けの無い航路・サブコンは「いまの画面の状態」とみなす（patternRowStates／withPatternView と同じ考え方）
  window.qcmbData = function () {
    _ensureRouteIds();
    const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
    const active = _packingActiveIdx;
    const exNow = (key, isPt) => isPt ? (typeof _excludedPatterns !== 'undefined' && _excludedPatterns.has(key)) : (typeof _excludedGroups !== 'undefined' && _excludedGroups.has(key));
    const groups = [];
    let cur = null;
    document.querySelectorAll('#tableBody tr.subcon-group-header, #tableBody tr.subcon-subgroup-header.is-pattern').forEach(h => {
      if (h.classList.contains('subcon-group-header')) {
        const key = h.dataset.svKey || '';
        cur = { key, label: h.dataset.svLabel || '（サブコン未設定）', count: parseInt((h.querySelector('.subcon-group-count') || {}).textContent, 10) || 0, pts: [] };
        groups.push(cur);
      } else if (cur && h.dataset.svKey === cur.key) {
        const pt = h.dataset.ptKey || '';
        const unset = !pt || pt === '\uFFFE' || h.classList.contains('is-pt-unset');
        cur.pts.push({ key: cur.key + '\x00' + pt, label: unset ? '（パターンなし）' : pt, unset });
      }
    });
    // パターンが「パターンなし」だけのサブコンは、パターンの行を出さない（サブコンの行と同じ意味になるため）
    groups.forEach(g => { if (g.pts.length === 1 && g.pts[0].unset) g.pts = []; });
    const routes = (_routeEntries || []).map((r, k) => ({
      k, rid: r.rid, ng: !!r.ng, leg: r.leg || '', group: _rGroup(r), mode: r.mode || '',
      label: String(r.plan || '').trim() || [r.pol, r.via, r.pod].filter(Boolean).join(' → ') || r.carrier || ('航路' + (k + 1)),
      sub: [r.carrier, r.service].filter(Boolean).join(' · '),
    }));
    const cases = _packingPatterns.map((pat, i) => {
      const gl = pat.groupExcludeLinks || {}, rl = pat.routeLinks || {};
      const ex = {};
      groups.forEach(g => {
        ex[g.key] = i === active ? exNow(g.key, false) : (has(gl, g.key) ? !!gl[g.key] : exNow(g.key, false));
        g.pts.forEach(p => { ex[p.key] = i === active ? exNow(p.key, true) : (has(gl, p.key) ? !!gl[p.key] : exNow(p.key, true)); });
      });
      const on = {};
      (_routeEntries || []).forEach(r => { on[r.rid] = i === active ? r.enabled !== false : (has(rl, r.rid) ? !!rl[r.rid] : r.enabled !== false); });
      return { idx: i, name: pat.name || `パターン${i + 1}`, mode: _patternRouteMode(i) || pat.mode || '', active: i === active, shown: pat.showInQuote !== false, ex, on };   // 並べて出すときの対象（getOutputPatternViews と同じ）
    });
    return { cases, routes, groups, active };
  };
  function _qcmbChanged() {
    _syncPackingPatternsData();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
    if (typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty();
  }
  // 案 i で、サブコン（またはサブコン×パターン）を含める／外す。いま開いている案は画面の切替と同じ処理を通す
  window.qcmbSetGroup = function (i, key, isPt, exclude) {
    const pat = _packingPatterns[i]; if (!pat) return;
    exclude = !!exclude;
    if (i === _packingActiveIdx) {
      const now = isPt ? _excludedPatterns.has(key) : _excludedGroups.has(key);
      if (now !== exclude) { if (isPt) togglePatternExclude(key); else toggleSubconExclude(key); }
      // 案が 1 つのときは画面の切替が記録しないので、ここで記録する（あとで案を足しても同じ状態から始まる）
      if (!pat.groupExcludeLinks) pat.groupExcludeLinks = {};
      pat.groupExcludeLinks[key] = exclude;
    } else {
      if (!pat.groupExcludeLinks) pat.groupExcludeLinks = {};
      pat.groupExcludeLinks[key] = exclude;
    }
    _qcmbChanged();
  };
  // 案 i で、この航路を採用にする（同じ往路／復路のほかの航路は外す）。rid=null で、その組の採用を外す
  window.qcmbSetRoute = function (i, rid, group) {
    const pat = _packingPatterns[i]; if (!pat) return;
    _ensureRouteIds();
    const list = _routeEntries || [];
    if (i === _packingActiveIdx) {
      const k = list.findIndex(r => r.rid === rid);
      if (k >= 0) window.adoptRoute(k);
      else list.forEach((r, kk) => { if (_rGroup(r) === group && r.enabled !== false) window.unsetRoute(kk); });
    }
    if (!pat.routeLinks) pat.routeLinks = {};
    const target = rid ? list.find(r => r.rid === rid) : null;
    const g = target ? _rGroup(target) : group;
    list.forEach(r => { if (_rGroup(r) === g) pat.routeLinks[r.rid] = !!rid && r.rid === rid; });
    _qcmbChanged();
  };
  // 🧩 の画面から：名前の変更・輸送モードの変更（開いていない案は案の記録だけ直す）・重ならない名前
  window.qcmbUniqueName = function (base) {
    let nm = base, k = 2;
    while (_packingPatterns.some(pt => pt.name === nm)) nm = base + k++;
    return nm;
  };
  window.qcmbRename = function (i, name) {
    const pt = _packingPatterns[i]; name = String(name || '').trim().slice(0, 40);
    if (!pt || !name || pt.name === name) return false;
    pt.name = name;
    _renderPackingPatternTabs();
    if (typeof window.udRefresh === 'function') window.udRefresh();
    _qcmbChanged();
    return true;
  };
  // 案を並べて出すときに、この案も出すか（🧩 の画面の 👁／🔒・qcmbData の shown と同じ判定で反転する）
  window.qcmbSetShown = function (i, v) {
    const pt = _packingPatterns[i]; if (!pt) return;
    pt.showInQuote = !!v;
    _renderPackingPatternTabs();
    if (typeof window.renderQuoteCargoInfo === 'function') window.renderQuoteCargoInfo();
    _qcmbChanged();
  };
  window.qcmbSetMode = function (i, mode) {
    const pat = _packingPatterns[i]; if (!pat) return;
    mode = (mode === 'fcl' || mode === 'lcl' || mode === 'air') ? mode : '';
    if (i === _packingActiveIdx) return window.setPackingPatternMode(mode);
    if ((pat.mode || '') === mode) return;
    if (mode === 'fcl' && !Array.isArray(pat.containers)) {
      const src = _packingPatterns[_packingActiveIdx];
      pat.containers = (src && Array.isArray(src.containers) ? src.containers : (_containerEntries || [])).map(e => ({ ...e }));
    }
    pat.mode = mode || undefined;
    if (!mode || mode === 'air') delete pat.containers;
    _renderPackingPatternTabs();
    _qcmbChanged();
  };
  // 名前をその場で変更（ダブルクリック／メニュー）：入力欄に置き換え、Enter か欄を離れると確定・Esc で取り消し
  window.qpatRename = function (i, ev) {
    if (ev) { ev.preventDefault(); ev.stopPropagation(); }
    const chip = document.querySelector(`#qtyPatternBar .qpat-chip[data-i="${i}"]`);
    const pt = _packingPatterns[i];
    if (!chip || !pt) return;
    const nameEl = chip.querySelector('.qpat-name');
    if (!nameEl || chip.querySelector('.qpat-edit')) return;
    const inp = document.createElement('input');
    inp.type = 'text'; inp.className = 'qpat-edit'; inp.value = pt.name || `パターン${i + 1}`; inp.maxLength = 40;
    chip.draggable = false;
    nameEl.replaceWith(inp);
    inp.focus(); inp.select();
    let done = false;
    const finish = ok => {
      if (done) return; done = true;
      if (ok) {
        const v = inp.value.trim();
        if (v) pt.name = v;
        _renderPackingPatternTabs();
        _syncPackingPatternsData();
        if (typeof window.udRefresh === 'function') window.udRefresh();
        if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
        if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
      } else renderQtyPatternBar();
    };
    inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
    inp.addEventListener('click', e => e.stopPropagation());
    inp.addEventListener('dblclick', e => e.stopPropagation());
    inp.addEventListener('blur', () => finish(true));
  };
  // ドラッグで並べ替え（中身はそのまま・順番だけ入れ替える。編集中の案は動かしても編集中のまま）
  let _qpatDragFrom = -1;
  window.qpatDragStart = function (ev, i) { _qpatDragFrom = i; try { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', String(i)); } catch (e) {} ev.currentTarget.classList.add('is-dragging'); };
  window.qpatDragOver = function (ev) { if (_qpatDragFrom < 0) return; ev.preventDefault(); try { ev.dataTransfer.dropEffect = 'move'; } catch (e) {} };
  window.qpatDragEnd = function () { _qpatDragFrom = -1; document.querySelectorAll('#qtyPatternBar .qpat-chip.is-dragging').forEach(c => c.classList.remove('is-dragging')); };
  window.qpatDrop = function (ev, to) {
    ev.preventDefault();
    const from = _qpatDragFrom; _qpatDragFrom = -1;
    if (from < 0 || from === to || !_packingPatterns[from] || !_packingPatterns[to]) { window.qpatDragEnd(); return; }
    window.qpatReorder(from, to);
  };
  window.qpatReorder = function (from, to) {
    const act = _packingPatterns[_packingActiveIdx];
    const [mv] = _packingPatterns.splice(from, 1);
    _packingPatterns.splice(to, 0, mv);
    _packingActiveIdx = Math.max(0, _packingPatterns.indexOf(act));
    _packingEntries = _packingPatterns[_packingActiveIdx].entries;
    _renderPackingPatternTabs();
    _syncPackingPatternsData();
    if (typeof window.udRefresh === 'function') window.udRefresh();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  };
  window.renderQtyPatternBar = renderQtyPatternBar;
  // 数量パターンのバーは、画面が広いとき上部ツールバー（「⋯」の左の空き）に置き、狭い画面（ツールバーが static になる 680px 以下）では表の操作バーの先頭に戻す。
  // 要素は 1 つのまま移すだけ（id・中身の描画・onclick は不変）
  function _placeQtyPatternBar() {
    const bar = document.getElementById('qtyPatternBar');
    if (!bar) return;
    const narrow = window.matchMedia('(max-width: 680px)').matches;
    const tb = document.getElementById('saveToolbar');
    const menu = tb && tb.querySelector('.tb-menu');
    const cmd = document.querySelector('#tab-quote-make .quote-cmdbar');
    if (narrow) {
      if (cmd && bar.parentElement !== cmd) cmd.insertBefore(bar, cmd.firstChild);
    } else if (tb && menu && bar.parentElement !== tb) {
      tb.insertBefore(bar, menu);
    }
  }
  window._placeQtyPatternBar = _placeQtyPatternBar;
  _placeQtyPatternBar();
  try { window.matchMedia('(max-width: 680px)').addEventListener('change', _placeQtyPatternBar); } catch (e) { window.addEventListener('resize', _placeQtyPatternBar); }
  window.jumpToQtyNeedsCheck = function () {
    const el = document.querySelector('#tableBody .pq-pattern-needs-check');
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    try { el.focus({ preventScroll: true }); } catch (e) {}
  };

  // 幹線輸送：航路の有効/無効（✓/—）を、物量パターンに紐付けて適用する。
  // 紐付けが無い航路（そのパターンでまだ切り替えたことがない航路）は現状の enabled のまま触らない
  // （_applyPatternQtyLinks の「紐付けが無ければ値を書き換えない」方針と同じ）。
  function _applyPatternRouteLinks(i) {
    const pat = _packingPatterns[i];
    const links = (pat && pat.routeLinks) || {};
    (_routeEntries || []).forEach(r => {
      if (r.rid && Object.prototype.hasOwnProperty.call(links, r.rid)) {
        r.enabled = !!links[r.rid];
      }
    });
  }

  // ユーザーが航路の✓/—を直接切り替えた場合のみ、現在アクティブな物量パターンへ
  // 紐付けを記録する（_recordPatternHideState と同じ考え方）。パターンを複数使っている
  // 案件でなければ記録しない＝従来通り全パターン共通の単一状態のまま
  function _recordPatternRouteState(i) {
    if (!_packingPatterns || _packingPatterns.length < 2) return;
    const pat = _packingPatterns[_packingActiveIdx];
    const r = _routeEntries[i];
    if (!pat || !r || !r.rid) return;
    if (!pat.routeLinks) pat.routeLinks = {};
    pat.routeLinks[r.rid] = r.enabled !== false;
    _syncPackingPatternsData();
  }

  // 航路チップに安定した識別子（rid）を付与する。旧データ（rid 未保存）の補完も兼ねる
  let _routeIdSeq = 0;
  function _newRouteId() {
    _routeIdSeq += 1;
    return 'r' + Date.now().toString(36) + _routeIdSeq.toString(36);
  }
  function _ensureRouteIds() {
    (_routeEntries || []).forEach(r => { if (!r.rid) r.rid = _newRouteId(); });
  }

  // 「単位で数量を一括変更」パネル（scenario.js）の除外チェック状態を、表示中のパターンへ
  // 記録・参照するためのヘルパー。旧データ（excludedUnits 未定義）は「除外なし」扱い。
  window._udIsUnitExcluded = function (key) {
    const pat = _packingPatterns[_packingActiveIdx];
    return !!(pat && Array.isArray(pat.excludedUnits) && pat.excludedUnits.includes(key));
  };
  window._udSetUnitExcluded = function (key, excluded) {
    const pat = _packingPatterns[_packingActiveIdx];
    if (!pat) return;
    if (!Array.isArray(pat.excludedUnits)) pat.excludedUnits = [];
    const idx = pat.excludedUnits.indexOf(key);
    if (excluded && idx === -1) pat.excludedUnits.push(key);
    else if (!excluded && idx !== -1) pat.excludedUnits.splice(idx, 1);
    _syncPackingPatternsData();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  };

  // 指定パターンに、見積もりテーブル全行の「今の」数量をまるごと記録する（上書き）。
  // 複数パターンを使い始める瞬間（2件目のパターン作成・複製）に、それまで入力していた
  // 数量を「1件目のパターンの値」として確定させておくためのもの。これをしないと、
  // 複数パターン運用を始める前に入力した数量はどのパターンにも属さないまま残り、
  // 他パターンへ切替→戻しても復元されない（=1件目のパターンだけ機能しないように見える）。
  function _snapshotAllQtyIntoPattern(i) {
    const pat = _packingPatterns[i];
    if (!pat) return;
    if (!pat.qtyLinks) pat.qtyLinks = {};
    if (!pat.hideLinks) pat.hideLinks = {};
    { const inco = document.getElementById('cond-incoterms'); if (inco) pat.incoterms = inco.value; }   // 貿易条件も、この案の値として確定
    pat.places = _readPlaces();   // 集荷地・配送先も、この案の値として確定
    document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(tr => {
      if (tr.dataset.type || tr.dataset.virtual) return;
      const id = tr.id.replace('row-', '');
      const uid = document.getElementById(`uid-${id}`)?.value;
      const pqEl = document.getElementById(`pq-${id}`);
      if (!uid) return;
      if (pqEl) pat.qtyLinks[uid] = parseFloat(pqEl.value) || 0;
      pat.hideLinks[uid] = tr.dataset.hideQuote === '1';
    });
    // サブコン・サブコン×パターン見出しの「含む/除外」も現状のまま確定させる
    if (!pat.groupExcludeLinks) pat.groupExcludeLinks = {};
    document.querySelectorAll('#tableBody tr[data-virtual]').forEach(tr => {
      if (tr.dataset.catHeader) return;   // カテゴリ見出し（Industry テーマ）は対象外
      const svKey = tr.dataset.svKey;
      if (!svKey) return;
      if (tr.dataset.subGroup) {
        const ptKey = tr.dataset.ptKey;
        if (ptKey == null) return;
        const compKey = svKey + '\x00' + ptKey;
        pat.groupExcludeLinks[compKey] = typeof _excludedPatterns !== 'undefined' && _excludedPatterns.has(compKey);
      } else {
        pat.groupExcludeLinks[svKey] = typeof _excludedGroups !== 'undefined' && _excludedGroups.has(svKey);
      }
    });
    // 幹線輸送：航路の有効/無効も現状のまま確定させる（qtyLinks/hideLinks と同じ理由）
    if (!pat.routeLinks) pat.routeLinks = {};
    _ensureRouteIds();
    (_routeEntries || []).forEach(r => {
      if (r.rid) pat.routeLinks[r.rid] = r.enabled !== false;
    });
  }

  // 客先向け出力（御見積書PDF・プレビュー・メール本文）にこのパターンを含めるかどうかの切替。
  // 非表示にしても案件内には残り、社内での比較検討用パターンとして使い続けられる
  // （リマーク行の「見積書に表示 ⇔ 社内メモ」と同じ考え方）。
  window.togglePackingPatternVisibility = function (i) {
    const pt = _packingPatterns[i];
    if (!pt) return;
    // 現在の実効表示状態（未設定時はアクティブタブかどうかで決まる）の反対を、明示的な
    // true/false として固定する。以後はタブ切替に関わらずこの指定が優先される
    pt.showInQuote = !_isPatternVisibleInQuote(pt, i);
    _renderPackingPatternTabs();
    _syncPackingPatternsData();
    if (typeof window.renderQuoteCargoInfo === 'function') window.renderQuoteCargoInfo();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  };

  window.addPackingPattern = function (givenName) {
    // 名前を渡されたとき（🧩 の画面から）は聞かない
    const name = typeof givenName === 'string' ? givenName : prompt('新しいパターン名を入力してください（例：パレット梱包の場合）');
    if (name == null) return;   // キャンセル
    // 現パターンが無名・未入力のまま2件目を作ろうとした場合の事故防止に、既定名を補う
    _packingPatterns.forEach((pt, i) => { if (!pt.name) pt.name = `パターン${i + 1}`; });
    // 2件目を作る瞬間に、今表示中のパターンの数量を「そのパターンの値」として確定させておく。
    // これをしないと、複数パターンを使い始める前に入力した数量がどのパターンにも
    // 属さないまま扱われ、後で他パターンへ切替→戻すと値が引き継がれない不具合になる
    _snapshotAllQtyIntoPattern(_packingActiveIdx);
    _packingPatterns.push({ name: name.trim() || `パターン${_packingPatterns.length + 1}`, entries: [], qtyLinks: {}, excludedUnits: [], hideLinks: {}, groupExcludeLinks: {}, routeLinks: {}, incoterms: (document.getElementById('cond-incoterms') || {}).value, places: _readPlaces() });
    _packingActiveIdx = _packingPatterns.length - 1;
    _packingEntries = _packingPatterns[_packingActiveIdx].entries;
    _renderPackingEntries();
    _applyPatternQtyLinks(_packingActiveIdx);   // 新パターンは数量未設定のため「要確認」表示を反映
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  };

  // 表示中のパターンを複製して新しいパターンを作る（似た構成から差分だけ直したい場合向け）
  window.duplicatePackingPattern = function (givenName) {
    _syncActivePatternContainers();   // 複製の元になる、いまのコンテナ指定を確定してから読む
    const src = _packingPatterns[_packingActiveIdx];
    if (!src) return;
    const srcLabel = src.name || `パターン${_packingActiveIdx + 1}`;
    const name = typeof givenName === 'string' ? givenName : prompt('複製後のパターン名を入力してください', `${srcLabel}のコピー`);
    if (name == null) return;   // キャンセル
    _packingPatterns.forEach((pt, i) => { if (!pt.name) pt.name = `パターン${i + 1}`; });
    // 複製元パターンの数量も確定させてから複製する（addPackingPattern と同じ理由）
    _snapshotAllQtyIntoPattern(_packingActiveIdx);
    const cloned = {
      name: name.trim() || `${srcLabel}のコピー`,
      entries: (src.entries || []).map(e => ({ ...e })),   // 参照を共有しないよう複製
      showInQuote: src.showInQuote,
      qtyLinks: { ...(src.qtyLinks || {}) },   // 数量の紐付けも複製元を引き継ぐ（参照は共有しない）
      excludedUnits: [...(src.excludedUnits || [])],   // 一括反映の除外設定も複製元を引き継ぐ
      hideLinks: { ...(src.hideLinks || {}) },   // 見積書表示/非表示の紐付けも複製元を引き継ぐ
      groupExcludeLinks: { ...(src.groupExcludeLinks || {}) },   // サブコン・サブコン×パターン見出しの含む/除外も複製元を引き継ぐ
      routeLinks: { ...(src.routeLinks || {}) },   // 航路の有効/無効も複製元を引き継ぐ
      mode: src.mode,                              // 輸送モード（FCL/LCL/AIR）・コンテナ指定も引き継ぐ
      incoterms: src.incoterms,                    // 貿易条件も引き継ぐ
      places: _clonePlaces(src.places),            // 集荷地・配送先も引き継ぐ
      containers: Array.isArray(src.containers) ? src.containers.map(e => ({ ...e })) : undefined,
    };
    _packingPatterns.splice(_packingActiveIdx + 1, 0, cloned);   // 複製元の直後に挿入
    _packingActiveIdx += 1;
    _packingEntries = _packingPatterns[_packingActiveIdx].entries;
    _renderPackingEntries();
    _applyPatternQtyLinks(_packingActiveIdx);   // 複製元の紐付け状態（ハイライト）を反映
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  };

  window.renamePackingPattern = function (i) {
    const pt = _packingPatterns[i];
    if (!pt) return;
    const name = prompt('パターン名を入力してください', pt.name || `パターン${i + 1}`);
    if (name == null) return;
    pt.name = name.trim();
    _renderPackingPatternTabs();
    _syncPackingPatternsData();
    if (typeof window.udRefresh === 'function') window.udRefresh();   // 数量メニューのパターン選択欄のラベルも更新
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  };

  window.removePackingPattern = function (i, opts) {
    if (_packingPatterns.length <= 1 || !_packingPatterns[i]) return;
    const label = _packingPatterns[i].name || `パターン${i + 1}`;
    if (!(opts && opts.noConfirm) && !confirm(`「${label}」を削除しますか？（このパターンの荷姿・貨物明細のみ削除されます）`)) return;
    _packingPatterns.splice(i, 1);
    // 削除したものがアクティブだった／それより手前なら index を合わせ直す
    if (_packingActiveIdx >= _packingPatterns.length) _packingActiveIdx = _packingPatterns.length - 1;
    else if (i < _packingActiveIdx) _packingActiveIdx--;
    _packingEntries = _packingPatterns[_packingActiveIdx].entries;
    _qpatSwitching = true;
    try {
      _applyPatternIncoterms(_packingActiveIdx);
      _applyPatternPlaces(_packingActiveIdx);
      _applyPatternMode(_packingActiveIdx);
    } finally { _qpatSwitching = false; }
    _renderPackingEntries();
    _applyPatternQtyLinks(_packingActiveIdx);   // 1件だけになった場合はハイライトを消す
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  };

  function _renderPackingEntries() {
    const body = document.getElementById('cargoDetailBody');
    const data = document.getElementById('cond-packing-data');
    if (data) data.value = JSON.stringify(_packingEntries);
    _renderPackingPatternTabs();
    _syncPackingPatternsData();
    // datalist（荷姿候補）を用意
    const dl = document.getElementById('packingOptions');
    if (dl && !dl.dataset.filled) {
      const list = (typeof window.getPackingList === 'function')
        ? window.getPackingList()
        : ['カートン','パレット','ドラム缶','袋（バッグ）','木箱','バルク','梱包なし'];
      dl.innerHTML = list.map(p => `<option value="${_escMulti(p)}"></option>`).join('');
      dl.dataset.filled = '1';
    }
    if (!body) return;
    if (!_packingEntries.length) {
      body.innerHTML = '<tr class="cargo-detail-empty"><td colspan="9">「＋ 荷姿を追加」で明細を登録（荷姿ごとに個数・サイズ・重量・段積みを管理）</td></tr>';
      _updatePackingTotals();
      return;
    }
    body.innerHTML = _packingEntries.map((e, i) => {
      const cbm = _rowCbm(e);
      return `<tr>
        <td class="cd-pkg"><input type="text" list="packingOptions" value="${_escMulti(e.pkg||'')}" placeholder="カートン等" oninput="updatePackingRow(${i},'pkg',this.value)" /></td>
        <td class="cd-qty"><input type="number" min="0" step="1" value="${e.qty??1}" oninput="updatePackingRow(${i},'qty',this.value)" /></td>
        <td class="cd-dim"><input type="number" min="0" step="0.1" value="${e.l||''}" placeholder="0" oninput="updatePackingRow(${i},'l',this.value)" /></td>
        <td class="cd-dim"><input type="number" min="0" step="0.1" value="${e.w||''}" placeholder="0" oninput="updatePackingRow(${i},'w',this.value)" /></td>
        <td class="cd-dim"><input type="number" min="0" step="0.1" value="${e.h||''}" placeholder="0" oninput="updatePackingRow(${i},'h',this.value)" /></td>
        <td class="cd-cbm" id="cdCbm-${i}">${cbm.toFixed(3)}</td>
        <td class="cd-kg"><input type="number" min="0" step="0.1" value="${e.kg||''}" placeholder="0" oninput="updatePackingRow(${i},'kg',this.value)" /></td>
        <td class="cd-stack">
          <select onchange="updatePackingRow(${i},'stack',this.value)">
            <option value="可"${e.stack==='可'?' selected':''}>可</option>
            <option value="不可"${e.stack==='不可'?' selected':''}>不可</option>
          </select>
        </td>
        <td class="cd-del"><button type="button" class="me-chip-del" onclick="removePackingRow(${i})" title="この行を削除">×</button></td>
      </tr>`;
    }).join('');
    _updatePackingTotals();
  }

  // 荷姿の数値は 0 より小さければ 0 として数える（マイナスを打つと合計が減っていた）
  function _nn(v) { const n = parseFloat(v); return n > 0 ? n : 0; }
  function _nq(v) { const n = parseInt(v, 10); return n > 0 ? n : 0; }
  // 荷姿 1 行の個数：空（未入力）は 1 個（見積書・コピーの文も「× 1」と出すため）、それ以外は _nq（マイナス→0・小数は切り捨て）。
  // 以前は文が「× 1」「-3個」「2.5」なのに、合計は 0・0・2 で数えていた（意地悪テスト 2026-12-21）
  function _eqty(e) { const v = e ? e.qty : ''; return (v === '' || v == null) ? 1 : _nq(v); }
  function _rowCbm(e) {
    const l = _nn(e.l), w = _nn(e.w), h = _nn(e.h);
    const q = _eqty(e);
    return (l * w * h / 1000000) * q; // cm³ → m³
  }

  function _updatePackingTotals() {
    let totQty = 0, totCbm = 0, totKg = 0, totVolWt = 0;
    _packingEntries.forEach(e => {
      const q = _eqty(e);
      totQty += q;
      totCbm += _rowCbm(e);
      totKg  += _nn(e.kg) * q;   // 重量は1個あたり × 個数
      // 容積重量(kg) = 長さ×幅×高さ(cm) ÷ 6000 × 個数（航空 CW 用）
      const l = _nn(e.l), w = _nn(e.w), h = _nn(e.h);
      totVolWt += (l * w * h / 6000) * q;
    });
    // R/T・CW は SharedCalc に一本化（docs/バグ台帳.md F）。
    // CW は 0.5kg 切上（IATA）で全画面統一。以前はこの主入口だけ丸めていなかった。
    const rt = SharedCalc.lclRt(totCbm, totKg);
    const cw = SharedCalc.airChargeableWeight(totKg, totVolWt);

    const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setText('cdTotQty', totQty.toLocaleString());
    setText('cdTotCbm', totCbm > 0 ? totCbm.toFixed(3) + ' CBM' : '0.000');
    setText('cdTotKg',  totKg > 0 ? totKg.toLocaleString() + ' kg' : '0');
    setText('cdTotRt',  rt.toFixed(3));
    setText('cdTotCw',  SharedCalc.fmtCw(cw));  // 0.5kg 精度を保つ（Math.round だと 12.5→13）
    setText('cdTotCbmReflect', totCbm > 0 ? totCbm.toFixed(3) : '0.000');
    setText('cdTotQtyReflect', totQty.toLocaleString());

    // 重量・容積（概算）欄は廃止。明細合計を直接保持してプレビュー等で参照
    // hidden に R/T・CW も保持（プレビュー等で参照可能に）
    _lastCargoMetrics = { cbm: totCbm, kg: totKg, rt, cw, qty: totQty };
    if (typeof window.refreshRowConditions === 'function') setTimeout(window.refreshRowConditions, 0);   // 行の表示条件を判定し直す
    if (typeof window.renderQuoteCargoInfo === 'function') window.renderQuoteCargoInfo();
    // 右カラム「数量」メニューのパターン選択欄（ud-pattern-select）も同期
    if (typeof window.udRefresh === 'function') window.udRefresh();
  }
  let _lastCargoMetrics = { cbm: 0, kg: 0, rt: 0, cw: 0, qty: 0 };

  // 行の「表示条件」が参照できるよう、コンテナの種別・本数を公開（[{type, count}]）
  // いまの輸送モードが FCL か（コンテナの本数が意味を持つか）。モードが未設定なら null（分からない）
  window.quoteIsFcl = function () {
    if (!_currentTransport) return null;
    return _currentTransport === 'sea' && _currentSeaSub === 'fcl';
  };
  window.getContainerEntries = function () {
    return (_containerEntries || []).filter(e => e && e.type).map(e => ({ type: e.type, count: parseFloat(e.count) || 0 }));
  };

  // 物量情報を見積サマリ等から参照できるよう公開
  window.getCargoMetrics = function () {
    return Object.assign({}, _lastCargoMetrics, {
      container: (_containerEntries && _containerEntries.length)
        ? _containerEntries.map(e => `${e.type}×${e.count}`).join('・') : '',
      packingCount: (_packingEntries && _packingEntries.length)
        ? _packingEntries.filter(e => e.pkg).length : 0,
    });
  };

  // 「サイズ・重量が不明」チェックの有無（引き合い時点ではまだ物量が確定していない案件向け）
  window.isCargoSizeUnknown = function () {
    return !!document.getElementById('cond-cargo-unknown')?.checked;
  };

  // 荷姿・貨物明細（1個あたり寸法・重量・段積み）を客先向け出力（PDF/プレビュー/メール）で
  // 共通利用できる読みやすい文字列にする。cond.packing（品名×個数のみ）より詳細。
  // 荷姿名（pkg）が未入力でも、寸法・重量のいずれかがあれば出力する
  // （総重量・総容積・R/T/CW は pkg 未入力の行も含めて集計されるため、そこと矛盾しないように）。
  // 1パターン分の明細行を読みやすい文字列に（「荷姿 × 個数（寸法、重量、段積み）」を改行区切り。
  // 同じパターン内に複数の荷姿明細行があるとき、／区切りの1行だとPDF/プレビューで
  // セル幅を超えて不格好に折り返されるため、行ごとに改行して1明細＝1行にする）
  function _packingEntriesText(entries) {
    const named = (entries || []).filter(e => e && (e.pkg || e.l || e.w || e.h || e.kg));
    if (!named.length) return '';
    return named.map(e => {
      const dim = [e.l, e.w, e.h].every(x => x) ? `${e.l}×${e.w}×${e.h}cm` : '';
      const en = window._outputLangEn === true;   // 御見積書PDFの英語出力中のみ英語の文言にする
      // 1個あたりの容積（寸法がそろっているときだけ）：L×W×H(cm)÷1,000,000。小数4桁・末尾の0は省く
      let vol = '';
      if ([e.l, e.w, e.h].every(x => parseFloat(x) > 0)) {
        const cbm = parseFloat(e.l) * parseFloat(e.w) * parseFloat(e.h) / 1e6;
        vol = `${String(cbm >= 0.0001 ? +cbm.toFixed(4) : +cbm.toPrecision(2))}${en ? 'CBM/pc' : 'CBM/個'}`;
      }
      const kg = e.kg ? (en ? `${e.kg}kg/pc` : `${e.kg}kg/個`) : '';
      const stackNote = e.stack === '不可' ? (en ? 'Do not stack' : '段積み不可') : '';
      const extra = [dim, vol, kg, stackNote].filter(Boolean).join(en ? ', ' : '、');
      return `${e.pkg || (en ? 'Packing not specified' : '荷姿未設定')} × ${_eqty(e)}${extra ? (en ? ` (${extra})` : `（${extra}）`) : ''}`;
    }).join('\n');
  }

  // このパターンを見積書（PDF・プレビュー・メール本文）に出力するかどうか：
  // ・showInQuote === false … 明示的に「見積書に表示しない」（🔒）＝常に除外
  // ・showInQuote === true  … 明示的に「見積書に表示」（📄）＝アクティブタブでなくても常に含める
  //                           （複数パターンをあえて併記したい場合の追加表示用）
  // ・未設定（既定）        … 現在アクティブなタブのパターンのみ表示。タブを切り替えると
  //                           見積書に出る物量パターンも自動的に切り替わる
  function _isPatternVisibleInQuote(pt, i) {
    // パターン別出力（FCL案／LCL案の併記）の最中は、出力対象の1パターンだけを「表示」とみなす
    if (window._outputPatternView != null) return i === window._outputPatternView;
    if (pt.showInQuote === false) return false;
    if (pt.showInQuote === true) return true;
    return i === _packingActiveIdx;
  }

  function _visiblePackingPatterns() {
    return (_packingPatterns || [])
      .map((pt, i) => ({ pt, i }))
      .filter(({ pt, i }) => _isPatternVisibleInQuote(pt, i));
  }

  // 表示対象パターンごとに blockFn(pt, i) の結果をまとめる共通処理。
  // パターンが1件（＝複数パターン機能を使っていない案件、または表示対象が実質1件）なら
  // パターン名を前置きしない（従来どおりの見た目を保つ）。2件以上表示する場合のみ
  // 【パターン名】を前置きし、改行で区切る（荷姿明細・総重量・総容積で共用）。
  function _buildPatternBreakdownText(blockFn) {
    const visible = _visiblePackingPatterns();
    // パターン名は「表示対象が複数件」ではなく「案件に複数パターンが登録されているか」で
    // 判定する。アクティブタブのみ表示（既定挙動）で表示件数が1件に絞られていても、
    // 他にもパターンが存在する案件では「どのパターンか」が分かるよう名称を残す。
    const multiPattern = (_packingPatterns || []).length > 1;
    const blocks = visible.map(({ pt, i }) => {
      const text = blockFn(pt, i);
      if (!text) return '';
      return multiPattern ? `【${pt.name || (window._outputLangEn === true ? `Pattern ${i + 1}` : `パターン${i + 1}`)}】${text}` : text;
    }).filter(Boolean);
    return blocks.join('\n');
  }

  // 1パターン分の総重量(kg)・総容積(CBM)・課金重量（R/T・CW）。
  // R/T・CW は _updatePackingTotals() と同じ SharedCalc の式を使い、全画面で計算方法を統一する。
  function _patternWeightCbm(entries) {
    let kg = 0, cbm = 0, volWt = 0;
    (entries || []).forEach(e => {
      const q = _eqty(e);
      kg  += _nn(e.kg) * q;
      cbm += _rowCbm(e);
      const l = _nn(e.l), w = _nn(e.w), h = _nn(e.h);
      volWt += (l * w * h / 6000) * q;   // 容積重量(kg)＝L×W×H(cm)÷6000×個数（航空CW用）
    });
    const rt = SharedCalc.lclRt(cbm, kg);
    const cw = SharedCalc.airChargeableWeight(kg, volWt);
    return { kg, cbm, rt, cw };
  }

  window.getPackingDetailText = function () {
    if (window.isCargoSizeUnknown()) {
      const note = (document.getElementById('cond-cargo-unknown-note')?.value || '').trim();
      return (window._outputLangEn === true ? 'Size / weight unknown (not fixed at inquiry)' : 'サイズ・重量 不明（引き合い時点では未確定）') + (note ? '　' + note : '');
    }
    return _buildPatternBreakdownText((pt) => _packingEntriesText(pt.entries));
  };

  // 総重量・総容積（複数パターンを表示する場合はパターンごとに内訳を出す）
  window.getCargoWeightText = function () {
    if (window.isCargoSizeUnknown()) return '';
    return _buildPatternBreakdownText((pt) => {
      const { kg } = _patternWeightCbm(pt.entries);
      return kg > 0 ? `${kg.toLocaleString()} kg` : '';
    });
  };
  window.getCargoVolumeText = function () {
    if (window.isCargoSizeUnknown()) return '';
    return _buildPatternBreakdownText((pt) => {
      const { cbm } = _patternWeightCbm(pt.entries);
      return cbm > 0 ? `${cbm.toFixed(3)} CBM` : '';
    });
  };

  // 複数パターンを使っている案件向け：荷姿明細・総重量・総容積を、パターンごとに
  // ツリー形式（【パターン名】の下に3項目をぶら下げる）でまとめたテキストを返す。
  // 【パターンA】【パターンA】【パターンA】と項目ごとに同じパターン名を繰り返す
  // 従来表示だと冗長で見づらいとの指摘を受けて追加。
  //
  // 単一パターンの案件（複数パターン機能を使っていない）では null を返す。
  // 呼び出し側はその場合、従来通り getPackingDetailText/getCargoWeightText/
  // getCargoVolumeText を個別の項目として表示する（見た目を変えないため）。
  window.getCargoPatternTreeText = function () {
    if (window.isCargoSizeUnknown()) return null;
    if ((_packingPatterns || []).length <= 1) return null;
    const visible = _visiblePackingPatterns();
    const blocks = visible.map(({ pt, i }) => {
      const packingRaw = _packingEntriesText(pt.entries);
      const { kg, cbm } = _patternWeightCbm(pt.entries);
      const lines = [];
      const en = window._outputLangEn === true;
      if (packingRaw) lines.push(`${en ? 'Packing Details: ' : '荷姿明細：'}${packingRaw.replace(/\n/g, en ? ' / ' : '／')}`);
      if (kg > 0) lines.push(`${en ? 'Total Weight: ' : '総重量：'}${kg.toLocaleString()} kg`);
      if (cbm > 0) lines.push(`${en ? 'Total Volume: ' : '総容積：'}${cbm.toFixed(3)} CBM`);
      if (!lines.length) return '';
      const name = pt.name || (en ? `Pattern ${i + 1}` : `パターン${i + 1}`);
      const treeLines = lines.map((l, li) => (li === lines.length - 1 ? '┗ ' : '┣ ') + l);
      return `【${name}】\n${treeLines.join('\n')}`;
    }).filter(Boolean);
    return blocks.join('\n\n');
  };

  // ===== 物量情報を「メール本文に貼り付けられるテキスト」にしてコピー =====
  // 荷姿・貨物明細（荷姿 × 個数 × サイズ・重量・容積・段積み）＋合計（個数・CBM・重量）＋
  // 輸送モードに応じた課金重量（LCL＝R/T・航空＝CW）＋コンテナ（種別×本数）。
  // scope: 'active'＝いま編集中のパターンだけ／'all'＝すべてのパターン。
  // 複数パターンのある案件は【パターン名】を前置きする。サイズ・重量が不明の案件はその旨だけ。
  function _cargoCopyBlock(pt, mode) {
    const rows = (pt.entries || []).filter(e => e && (e.pkg || e.l || e.w || e.h || e.kg));
    if (!rows.length) return '';
    const lines = rows.map(e => {
      const parts = [e.pkg || '荷姿未設定', `${_eqty(e)}個`];
      if ([e.l, e.w, e.h].every(x => parseFloat(x) > 0)) parts.push(`${e.l}×${e.w}×${e.h}cm`);
      if (parseFloat(e.kg) > 0) parts.push(`${e.kg}kg/個`);
      const c = _rowCbm(e);
      if (c > 0) parts.push(`${c.toFixed(3)}CBM`);
      if (e.stack === '不可') parts.push('段積み不可'); else if (e.stack === '可') parts.push('段積み可');
      return '・' + parts.join('　');
    });
    const qty = rows.reduce((a, e) => a + _eqty(e), 0);
    const { kg, cbm, rt, cw } = _patternWeightCbm(pt.entries);
    const tot = [];
    if (qty > 0) tot.push(`${qty}個`);
    if (cbm > 0) tot.push(`${cbm.toFixed(3)} CBM`);
    if (kg > 0) tot.push(`${(+kg.toFixed(2)).toLocaleString()} kg`);
    if (tot.length) lines.push('合計：' + tot.join('　'));
    if (/LCL/i.test(mode) && (cbm > 0 || kg > 0)) lines.push(`R/T：${rt.toFixed(3)}`);
    else if (/航空|AIR/i.test(mode) && cw > 0) {
      const cwTxt = (typeof SharedCalc !== 'undefined' && SharedCalc.fmtCw) ? SharedCalc.fmtCw(cw) : String(Math.round(cw));
      lines.push(`CW（課金重量）：${cwTxt} kg`);
    }
    return lines.join('\n');
  }

  window.getCargoCopyText = function (scope) {
    const out = ['【物量情報】'];
    const m = window.getCargoMetrics ? window.getCargoMetrics() : {};
    if (m.container) out.push('コンテナ：' + m.container);
    if (window.isCargoSizeUnknown()) {
      const note = (document.getElementById('cond-cargo-unknown-note')?.value || '').trim();
      out.push('サイズ・重量：不明（引き合い時点では未確定）' + (note ? '　' + note : ''));
    } else {
      const mode = document.getElementById('cond-mode')?.value || '';
      const multi = (_packingPatterns || []).length > 1;
      const list = scope === 'all' ? _packingPatterns.map((pt, i) => ({ pt, i })) : [{ pt: _packingPatterns[_packingActiveIdx], i: _packingActiveIdx }];
      list.forEach(({ pt, i }) => {
        if (!pt) return;
        const body = _cargoCopyBlock(pt, mode);
        if (!body) return;
        out.push(multi ? `■${pt.name || `パターン${i + 1}`}\n${body}` : body);
      });
    }
    return out.length > 1 ? out.join('\n') : '';
  };

  window.copyCargoText = function (scope) {
    const text = window.getCargoCopyText(scope === 'all' ? 'all' : 'active');
    const toast = (msg, type) => { if (typeof quoteShowToast === 'function') quoteShowToast(msg, type); };
    if (!text) { toast('コピーできる物量情報がありません（荷姿・貨物明細を入力してください）', 'warning'); return; }
    const done = () => toast('📋 物量情報をテキストでコピーしました（メール本文に貼り付けできます）', 'success');
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      ok ? done() : toast('コピーできませんでした', 'error');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  };

  // 複数パターンを使っている案件で、現在アクティブなパターン名を返す（PDF等の出力
  // ファイル名への反映用）。単一パターンの案件（複数パターン機能を使っていない）では
  // null を返す＝ファイル名は従来通り変わらない。
  window.getActivePatternName = function () {
    if ((_packingPatterns || []).length <= 1) return null;
    const pt = _packingPatterns[_packingActiveIdx];
    if (!pt) return null;
    return pt.name || `パターン${_packingActiveIdx + 1}`;
  };

  // 輸送モードに応じた課金重量（LCL＝R/T・航空＝CW）の1行を、PDF/プレビュー/メールで
  // 共通利用できる形式で返す。対象外・データ無しなら null。
  // 総重量・総容積（getCargoWeightText/getCargoVolumeText）と同じく、複数物量パターンを
  // 表示する場合はパターンごとに内訳を出す（_buildPatternBreakdownText を共用）。
  window.getCargoBillingLine = function (mode) {
    if (window.isCargoSizeUnknown()) return null;   // 未確定のためR/T・CWは出さない
    const m = mode || '';
    const isLcl = /LCL/i.test(m);
    const isAir = /航空|AIR/i.test(m);
    if (!isLcl && !isAir) return null;
    const text = _buildPatternBreakdownText((pt) => {
      const { kg, cbm, rt, cw } = _patternWeightCbm(pt.entries);
      if (isLcl) {
        if (!(cbm > 0 || kg > 0)) return '';
        let txt = rt.toFixed(3) + ' R/T';
        if (rt > 0 && rt < 1) txt += (window._outputLangEn === true ? ' (MINIMUM 1 applied → 1.000 R/T)' : '（MINIMUM 1 適用 → 1.000 R/T）');
        return txt;
      }
      if (!(cw > 0)) return '';
      const cwTxt = (typeof SharedCalc !== 'undefined' && SharedCalc.fmtCw) ? SharedCalc.fmtCw(cw) : String(Math.round(cw));
      return cwTxt + ' kg';
    });
    if (!text) return null;
    return { label: window._outputLangEn === true ? (isLcl ? 'R/T (Chargeable)' : 'CW (Chargeable)') : (isLcl ? 'R/T（課金重量）' : 'CW（課金重量）'), value: text };
  };

  // ========== 🏷️ 案件タグ ==========
  // #qf-tags-data（hidden・JSON配列文字列）が実データ。#qfTagsChips は見た目だけの
  // チップ表示で、保存/復元は他の qf-* 項目と同じく gatherAllData/_applyQuoteData の
  // 汎用ループに任せる（id を持つ hidden input のため特別扱い不要）。
  function _qfTagsArr() {
    try {
      const a = JSON.parse(document.getElementById('qf-tags-data')?.value || '[]');
      return Array.isArray(a) ? a.map(t => String(t || '')).filter(Boolean) : [];
    } catch (e) { return []; }
  }
  function _qfSetTagsArr(arr) {
    const el = document.getElementById('qf-tags-data');
    if (el) el.value = JSON.stringify(arr);
    window.qfRenderTagChips();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.qfRenderTagChips = function () {
    const box = document.getElementById('qfTagsChips');
    if (!box) return;
    box.innerHTML = _qfTagsArr().map((t, i) =>
      '<span class="qf-tag-chip">🏷️ ' + escHtml(t) +
        '<button type="button" onclick="qfRemoveTag(' + i + ')" title="このタグを外す">×</button></span>'
    ).join('');
  };
  window.qfAddTagFromInput = function () {
    const inp = document.getElementById('qfTagsInput');
    const t = (inp?.value || '').trim();
    if (!t) return;
    const cur = _qfTagsArr();
    if (cur.includes(t)) {
      if (typeof quoteShowToast === 'function') quoteShowToast('ℹ️ すでに追加されています', 'info', 2000);
      inp.value = '';
      return;
    }
    _qfSetTagsArr([...cur, t]);
    inp.value = '';
    inp.focus();
  };
  window.qfRemoveTag = function (idx) {
    _qfSetTagsArr(_qfTagsArr().filter((_, i) => i !== idx));
  };
  window.qfTagsKeydown = function (e) {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); window.qfAddTagFromInput(); }
  };
  // ========== 🔖 関連番号・メール件名 ==========
  // 管理番号を取らずに見積対応を始めた案件を後からフォローするため、案件ごとに複数の
  // 識別子（問い合わせ番号・メール件名など）を登録する。#qf-related-data（hidden・JSON配列
  // [{k:'num'|'mail'|'other', v:'…'}]）が実データ。保存/復元は他の qf-* 項目と同じ汎用ループ任せ。
  // ダッシュボードの検索対象・カード表示にも載る（ui.js _presetMeta().related）。
  const _QF_REL_ICON = { num: '🔢', mail: '✉️', other: '📎' };
  function _qfRelArr() {
    try {
      const a = JSON.parse(document.getElementById('qf-related-data')?.value || '[]');
      return Array.isArray(a)
        ? a.map(e => ({ k: (e && _QF_REL_ICON[e.k]) ? e.k : 'other', v: String((e && e.v) || '').trim() })).filter(e => e.v)
        : [];
    } catch (e) { return []; }
  }
  function _qfSetRelArr(arr) {
    const el = document.getElementById('qf-related-data');
    if (el) el.value = JSON.stringify(arr);
    window.qfRenderRelChips();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.qfRenderRelChips = function () {
    const box = document.getElementById('qfRelChips');
    if (!box) return;
    box.innerHTML = _qfRelArr().map((e, i) =>
      '<span class="qf-tag-chip qf-rel-chip" title="クリックでコピー">' +
        '<span class="qf-rel-text" onclick="qfCopyRel(' + i + ')">' + _QF_REL_ICON[e.k] + ' ' + escHtml(e.v) + '</span>' +
        '<button type="button" onclick="qfRemoveRel(' + i + ')" title="この登録を外す">×</button></span>'
    ).join('');
  };
  window.qfAddRelFromInput = function () {
    const inp = document.getElementById('qfRelInput');
    const v = (inp?.value || '').trim();
    if (!v) return;
    const k = document.getElementById('qfRelKind')?.value || 'num';
    const cur = _qfRelArr();
    if (cur.some(e => e.v === v)) {
      if (typeof quoteShowToast === 'function') quoteShowToast('ℹ️ すでに登録されています', 'info', 2000);
      inp.value = '';
      return;
    }
    _qfSetRelArr([...cur, { k, v }]);
    inp.value = '';
    inp.focus();
  };
  window.qfRemoveRel = function (idx) {
    _qfSetRelArr(_qfRelArr().filter((_, i) => i !== idx));
  };
  window.qfCopyRel = function (idx) {
    const e = _qfRelArr()[idx];
    if (!e) return;
    const done = () => { if (typeof quoteShowToast === 'function') quoteShowToast('コピーしました：' + e.v, 'success', 2000); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(e.v).then(done, () => {});
  };
  window.qfRelKeydown = function (ev) {
    // IME 変換確定の Enter では追加しない
    if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); window.qfAddRelFromInput(); }
  };

  // タグ入力欄のサジェスト（全案件で使われている既知のタグ。取得はチーム共有ログイン時のみ）
  window.qfLoadTagSuggestions = async function () {
    const dl = document.getElementById('qfTagSuggestions');
    if (!dl) return;
    const db = (typeof window.quoteCloudClient === 'function') ? window.quoteCloudClient() : null;
    if (!db) return;
    const { data, error } = await db.from('quote_presets').select('tags').limit(500);
    if (error) return;
    const set = new Set();
    (data || []).forEach(r => (Array.isArray(r.tags) ? r.tags : []).forEach(t => t && set.add(t)));
    dl.innerHTML = Array.from(set).sort((a, b) => a.localeCompare(b, 'ja'))
      .map(t => '<option value="' + escHtml(t) + '">').join('');
  };

  // サイズ・重量が不明な引き合い向け：荷姿・貨物明細テーブルを隠して備考欄に切り替える。
  // 見た目の切り替えのみ（チェック状態・備考テキストは通常の gatherAllData/_applyQuoteData で保存復元）。
  function _applyCargoUnknownUI() {
    const checked = window.isCargoSizeUnknown();
    const scroll  = document.querySelector('.cargo-detail-scroll');
    const actions = document.querySelector('.cargo-detail-actions');
    const noteWrap = document.getElementById('cdUnknownNoteWrap');
    if (scroll)  scroll.style.display = checked ? 'none' : '';
    if (actions) actions.style.display = checked ? 'none' : '';
    if (noteWrap) noteWrap.hidden = !checked;
  }
  function toggleCargoUnknown() {
    _applyCargoUnknownUI();
    if (typeof window.renderQuoteCargoInfo === 'function') window.renderQuoteCargoInfo();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  }
  window.toggleCargoUnknown = toggleCargoUnknown;

  function updatePackingRow(i, key, val) {
    if (!_packingEntries[i]) return;
    _packingEntries[i][key] = val;
    if (document.getElementById('cond-packing-data')) {
      document.getElementById('cond-packing-data').value = JSON.stringify(_packingEntries);
    }
    // _packingEntries は _packingPatterns[_packingActiveIdx].entries と同じ配列を指しているため
    // 中身の更新はここまでで反映済み。cond-packing-patterns（保存用スナップショット）だけ同期する
    _syncPackingPatternsData();
    // CBM セルとフッターのみ更新（フォーカスを維持するため全再描画しない）
    if (['qty','l','w','h'].includes(key)) {
      const cell = document.getElementById('cdCbm-' + i);
      if (cell) cell.textContent = _rowCbm(_packingEntries[i]).toFixed(3);
    }
    if (key === 'pkg') _renderPackingPatternTabs();   // タブの件数バッジ（荷姿名ありの行数）を更新
    _updatePackingTotals();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  }

  function addPackingRow() {
    _packingEntries.push({ pkg:'', qty:1, l:'', w:'', h:'', kg:'', stack:'可' });
    _renderPackingEntries();
    // 追加した行の荷姿入力にフォーカス
    const body = document.getElementById('cargoDetailBody');
    const last = body?.querySelector('tr:last-child .cd-pkg input');
    last?.focus();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  }

  function removePackingRow(i) {
    _packingEntries.splice(i, 1);
    _renderPackingEntries();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  }

  // 📋 貼り付けで一括登録（packing-import.js）から複数件をまとめて追加
  function addPackingRowsBulk(entries) {
    if (!Array.isArray(entries) || !entries.length) return 0;
    entries.forEach(e => {
      _packingEntries.push({
        pkg: e.pkg || '', qty: e.qty || 1, l: e.l || '', w: e.w || '', h: e.h || '', kg: e.kg || '', stack: e.stack || '可',
      });
    });
    _renderPackingEntries();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
    return entries.length;
  }
  window.addPackingRowsBulk = addPackingRowsBulk;

  // hidden input（cond-container-data / cond-packing-data）から配列を復元して再描画
  function syncMultiEntryFields() {
    const cData = document.getElementById('cond-container-data');
    try { _containerEntries = (cData && cData.value) ? JSON.parse(cData.value) : []; }
    catch(e) { _containerEntries = []; }
    if (!Array.isArray(_containerEntries)) _containerEntries = [];
    const pData = document.getElementById('cond-packing-data');
    try { _packingEntries = (pData && pData.value) ? JSON.parse(pData.value) : []; }
    catch(e) { _packingEntries = []; }
    if (!Array.isArray(_packingEntries)) _packingEntries = [];
    // 旧形式（文字列配列）→ 明細オブジェクトへ移行
    _packingEntries = _packingEntries.map(e =>
      (typeof e === 'string') ? { pkg: e, qty: 1, l:'', w:'', h:'', kg:'', stack:'可' } : e
    );
    // 荷姿・貨物明細の想定パターン（cond-packing-patterns）を復元。
    // 無ければ旧データ（パターン未対応）とみなし、cond-packing-data の内容を単一パターンとして扱う。
    const ptData = document.getElementById('cond-packing-patterns');
    let restoredPt = null;
    try { restoredPt = (ptData && ptData.value) ? JSON.parse(ptData.value) : null; }
    catch (e) { restoredPt = null; }
    if (restoredPt && Array.isArray(restoredPt.patterns) && restoredPt.patterns.length) {
      _packingPatterns = restoredPt.patterns.map(pt => ({
        name: (pt && pt.name) || '',
        entries: Array.isArray(pt && pt.entries)
          ? pt.entries.map(e => (typeof e === 'string') ? { pkg: e, qty: 1, l:'', w:'', h:'', kg:'', stack:'可' } : e)
          : [],
        // 明示的な true/false のみ保持し、未設定ならそのまま未設定に戻す
        // （未設定＝「アクティブタブのみ表示」という既定挙動を復元後も効かせるため、
        // ここで true に丸め込まない）
        showInQuote: (pt && typeof pt.showInQuote === 'boolean') ? pt.showInQuote : undefined,
        qtyLinks: (pt && pt.qtyLinks && typeof pt.qtyLinks === 'object') ? pt.qtyLinks : {},
        excludedUnits: Array.isArray(pt && pt.excludedUnits) ? pt.excludedUnits : [],
        hideLinks: (pt && pt.hideLinks && typeof pt.hideLinks === 'object') ? pt.hideLinks : {},
        groupExcludeLinks: (pt && pt.groupExcludeLinks && typeof pt.groupExcludeLinks === 'object') ? pt.groupExcludeLinks : {},
        routeLinks: (pt && pt.routeLinks && typeof pt.routeLinks === 'object') ? pt.routeLinks : {},
        mode: (pt && (pt.mode === 'fcl' || pt.mode === 'lcl' || pt.mode === 'air')) ? pt.mode : undefined,
        incoterms: (pt && typeof pt.incoterms === 'string') ? pt.incoterms : undefined,
        places: (pt && pt.places && typeof pt.places === 'object') ? pt.places : undefined,
        containers: (pt && Array.isArray(pt.containers)) ? pt.containers : undefined,
      }));
      _packingActiveIdx = (Number.isInteger(restoredPt.activeIdx) && _packingPatterns[restoredPt.activeIdx]) ? restoredPt.activeIdx : 0;
      _packingEntries = _packingPatterns[_packingActiveIdx].entries;
    } else {
      _packingPatterns = [{ name: '', entries: _packingEntries, qtyLinks: {}, excludedUnits: [], hideLinks: {}, groupExcludeLinks: {}, routeLinks: {} }];
      _packingActiveIdx = 0;
    }
    _renderContainerEntries();
    if (typeof _applyContainerView === 'function') _applyContainerView();
    _renderPackingEntries();
    _applyPatternQtyLinks(_packingActiveIdx);   // 数量紐付けのハイライト表示を復元（数量自体はテーブル側の保存値がそのまま正）
    syncRouteEntries();
    syncHazEntries();
    if (typeof window.renderQuoteCargoInfo === 'function') window.renderQuoteCargoInfo();
  }

  // ========== 危険品・特殊貨物：複数件登録 ==========
  // 入力欄（製品名／UN番号／クラス／PG／PI／消防法／PSN／引火点）を「1件分のフォーム」として使い、
  // ＋ 追加のたびに _hazEntries へ積んでフォームをクリアする（幹線輸送の航路チップと同じ設計）。
  // 後方互換：1件も追加せずフォームに直接入力しただけの旧来の使い方は、_hazEntries が空のまま
  // 残るため、PDF側（quote-pdf.js の _hazmatDetail）がフォームの値をフォールバックとして拾う。
  let _hazEntries = [];   // [{ name(製品名), un, cls, pg, pi, fireLaw, psn, flash }, ...]

  function _hazFormGet() {
    const v = id => (document.getElementById(id)?.value || '').trim();
    return { name: v('hz-name'), un: v('hz-un'), cls: v('hz-class'), pg: v('hz-pg'), pi: v('hz-pi'),
             fireLaw: v('hz-fire-law'), psn: v('hz-psn'), flash: v('hz-flash') };
  }
  function _hazFormSet(e) {
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ''; };
    set('hz-name', e.name); set('hz-un', e.un); set('hz-class', e.cls); set('hz-pg', e.pg); set('hz-pi', e.pi);
    set('hz-fire-law', e.fireLaw); set('hz-psn', e.psn); set('hz-flash', e.flash);
  }
  function _hazFormClear() { _hazFormSet({}); }
  // 表示用の要約テキスト（チップ・PDF共通）
  function _hazEntryLabel(e) {
    const parts = [];
    if (e.name)    parts.push(e.name);   // 製品名（正式品名 PSN とは別）を先頭に
    if (e.un)      parts.push('UN' + e.un.replace(/^UN/i, ''));
    if (e.cls)     parts.push(e.cls);
    if (e.pg)      parts.push(e.pg);
    if (e.pi)      parts.push('PI' + e.pi.replace(/^PI/i, ''));
    if (e.fireLaw) parts.push('消防法 ' + e.fireLaw);
    if (e.psn)     parts.push('PSN: ' + e.psn);
    if (e.flash)   parts.push('引火点 ' + e.flash);
    return parts.join(' / ');
  }

  function _renderHazEntries() {
    const data = document.getElementById('hz-entries-data');
    if (data) data.value = JSON.stringify(_hazEntries);
    const list = document.getElementById('hzEntryList');
    if (!list) return;
    if (!_hazEntries.length) { list.innerHTML = ''; return; }
    list.innerHTML = _hazEntries.map((e, i) => {
      const label = _hazEntryLabel(e) || '（未入力）';
      return `<span class="hz-entry-chip">`
        + `<span class="hz-entry-idx">${i + 1}</span>`
        + `<span class="hz-entry-label">${_escMulti(e.name || e.psn || e.un || label)}</span>`
        + `<span class="hz-entry-sub">${_escMulti(label)}</span>`
        + (e.ai ? `<button type="button" class="hz-entry-ai" onclick="confirmHazEntry(${i})" title="AIから取り込んだ内容です。SDS・IMDG等と照合してください。押すと「照合済み」にします${e.src ? '（出典：' + _escMulti(e.src) + '）' : ''}">🤖要確認</button>` : '')
        + `<button type="button" class="hz-entry-edit" onclick="editHazEntry(${i})" title="編集（フォームに書き戻す）">✎</button>`
        + `<button type="button" class="me-chip-del" onclick="removeHazEntry(${i})" title="削除">×</button></span>`;
    }).join('');
  }

  function addHazEntry() {
    const e = _hazFormGet();
    if (!e.name && !e.un && !e.psn) {
      if (typeof quoteShowToast === 'function') quoteShowToast('⚠️ 製品名・UN番号・正式品名（PSN）のいずれかを入力してください', 'warn', 1800);
      return;
    }
    _hazEntries.push(e);
    _hazFormClear();
    _renderHazEntries();
    document.getElementById('hz-name')?.focus();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  }
  function removeHazEntry(i) {
    _hazEntries.splice(i, 1);
    _renderHazEntries();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  }
  function editHazEntry(i) {
    const e = _hazEntries[i];
    if (!e) return;
    _hazFormSet(e);
    _hazEntries.splice(i, 1);
    _renderHazEntries();
    document.getElementById('hz-name')?.focus();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  }
  // AI（Gemini / NotebookLM 等）の回答から取り込んだ危険品を追加する（hazmat-ai-import.js から呼ぶ）。
  // 取り込み分には ai:true を付け、チップに「🤖要確認」を出す（SDS・IMDG との照合を促す）。
  window.importHazEntries = function (list) {
    if (!Array.isArray(list) || !list.length) return 0;
    list.forEach(e => _hazEntries.push(Object.assign({}, e, { ai: true })));
    _renderHazEntries();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
    return list.length;
  };
  window.confirmHazEntry = function (i) {
    const e = _hazEntries[i];
    if (!e) return;
    delete e.ai;
    _renderHazEntries();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  };
  window.addHazEntry    = addHazEntry;
  window.removeHazEntry = removeHazEntry;
  window.editHazEntry   = editHazEntry;
  // 復元用（syncMultiEntryFields から呼ぶ）
  function syncHazEntries() {
    const data = document.getElementById('hz-entries-data');
    try { _hazEntries = (data && data.value) ? JSON.parse(data.value) : []; }
    catch (e) { _hazEntries = []; }
    if (!Array.isArray(_hazEntries)) _hazEntries = [];
    _renderHazEntries();
  }
  // PDF側（quote-pdf.js）が参照できるよう公開
  window.getHazEntries  = () => _hazEntries.slice();
  window.getHazEntryLabel = _hazEntryLabel;

  // ========== 幹線輸送：複数船会社・複数POL/POD 航路 ==========
  let _routeEntries = [];   // [{ carrier, pol, pod, enabled, ng, ngReason }, ...]
  // ✎ で一旦フォームへ戻したチップの状態（無効・使用不可）を、次の「＋航路」で引き継ぐ
  let _pendingRouteFlags = null;
  const NG_REASON_HINT = '使用不可の理由を入力してください\n（例：スペース満床 / CY カット後 / レート提示なし / 危険品不可 / 直近スケジュールなし）';

  // 往復案件（輸出→輸入など）：航路ごとに往路／復路を指定するボタン（未指定→往路→復路→未指定…）
  // どの航路にも指定が無いときは、御見積書では1本目＝往路・2本目＝復路として扱う
  function _legBtn(r, i) {
    const round = dirIsRound(_currentDirection);
    if (!round && !r.leg) return '';
    const dirName = leg => ((leg === 'out') === (dirFirstLeg(_currentDirection) === 'export')) ? '輸出' : '輸入';
    const txt = r.leg === 'out' ? '往' : r.leg === 'ret' ? '復' : '区間';
    const tip = r.leg === 'out' ? `往路（${dirName('out')}）の航路。クリックで復路に切り替え`
              : r.leg === 'ret' ? `復路（${dirName('ret')}）の航路。クリックで未指定に戻す`
              : '往路／復路を指定（クリックで切替）。どの航路も未指定なら、1本目＝往路・2本目＝復路として御見積書に出力します';
    return `<button type="button" class="z2-route-legbtn${r.leg ? ' is-' + r.leg : ''}" onclick="cycleRouteLeg(${i})" ${round ? '' : 'disabled'} title="${_escMulti(tip)}">${txt}</button>`;
  }
  window.cycleRouteLeg = function (i) {
    const r = _routeEntries[i];
    if (!r) return;
    r.leg = r.leg === 'out' ? 'ret' : r.leg === 'ret' ? '' : 'out';
    _renderRouteEntries();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  };

  // ルート案（2026-11）：航路に「案の名前」と「採用／不採用」の印を付ける（画面の整理用・見積書の出力・合計には影響しない）。
  // plan＝案の名前（空＝案なし）／adopt＝''（検討中）・'adopt'（採用）・'reject'（不採用）
  const _ADOPT_LABEL = { '': '検討中', adopt: '✓ 採用', reject: '✕ 不採用' };
  function _planChip(r, i) {
    const nm = String(r.plan || '').trim();
    if (!nm) return `<button type="button" class="z2-route-plan is-none" onclick="editRoutePlan(${i})" title="この航路に「案」の名前を付ける（例：案1・FCL直行案）。複数の航路案を比べるときの整理用です（見積書の出力には影響しません）">＋案</button>`;
    const ad = r.adopt === 'adopt' || r.adopt === 'reject' ? r.adopt : '';
    return `<span class="z2-route-planwrap${ad ? ' is-' + ad : ''}">`
      + `<button type="button" class="z2-route-plan" onclick="editRoutePlan(${i})" title="案の名前を変更（空にすると案なしに戻す）">${_escMulti(nm)}</button>`
      + `<button type="button" class="z2-route-adopt" onclick="cycleRouteAdopt(${i})" title="クリックで 検討中 → 採用 → 不採用 を切り替え（印だけで、見積書・合計には影響しません）">${_ADOPT_LABEL[ad]}</button></span>`;
  }
  // 区間（2026-11）：航路ごとに「集荷／海上／航空／配送…」の区間を並べ、区間ごとのモード・キャリア・ETD・メモを控える（画面の整理用・見積書の出力や合計には影響しない）
  const _SEG_MODES = ['集荷', '海上', '航空', '内航', '鉄道', '陸送', '配送', '通関', 'その他'];
  function _segs(r) { return Array.isArray(r.segs) ? r.segs.filter(x => x && typeof x === 'object') : []; }
  function _segChip(r, i) {
    const sg = _segs(r);
    if (!sg.length) return `<button type="button" class="z2-route-seg is-none" onclick="openRouteSegs(${i}, this)" title="この航路を区間（集荷・海上・配送など）に分けて、区間ごとのキャリア・ETD を控える（見積書の出力には影響しません）">＋区間</button>`;
    const tip = sg.map((x, k) => (k + 1) + '. ' + [x.mode, x.carrier, x.etd ? 'ETD ' + x.etd : '', x.note].filter(Boolean).join(' / ')).join('\n');
    const brief = sg.map(x => _escMulti(x.mode || '—') + (x.carrier ? ':' + _escMulti(x.carrier) : '')).join(' ▸ ');
    return `<button type="button" class="z2-route-seg" onclick="openRouteSegs(${i}, this)" title="${_escMulti(tip)}">区間${sg.length}｜${brief}</button>`;
  }
  let _segPop = null;
  function _closeSegPop() { if (_segPop) { _segPop.remove(); _segPop = null; } }
  window.openRouteSegs = function (i, anchor) {
    const r = _routeEntries[i]; if (!r) return;
    _closeSegPop();
    const pop = document.createElement('div'); pop.className = 'z2-seg-pop'; pop.dataset.routeIdx = String(i);
    const rows = () => _segs(r).map((x, k) => `<div class="z2-seg-row" data-k="${k}">`
      + `<select class="z2-seg-mode">${_SEG_MODES.map(m => `<option${m === (x.mode || '') ? ' selected' : ''}>${m}</option>`).join('')}</select>`
      + `<input class="z2-seg-carrier" placeholder="キャリア・業者" value="${_escMulti(x.carrier || '')}" list="svSuggestions">`
      + `<input class="z2-seg-etd" type="date" value="${_escMulti(x.etd || '')}" title="ETD（出発予定）">`
      + `<input class="z2-seg-note" placeholder="メモ" value="${_escMulti(x.note || '')}">`
      + `<button type="button" class="z2-seg-del" title="この区間を削除">✕</button></div>`).join('');
    const draw = () => {
      pop.innerHTML = `<div class="z2-seg-head"><b>区間</b><span>航路を区間に分けて控えます（見積書の出力には影響しません）</span><button type="button" class="z2-seg-x" title="閉じる">×</button></div>`
        + `<div class="z2-seg-rows">${rows() || '<div class="z2-seg-empty">区間はまだありません</div>'}</div>`
        + `<div class="z2-seg-foot"><button type="button" class="z2-seg-add">＋ 区間を追加</button></div>`;
    };
    const commit = () => {
      r.segs = [...pop.querySelectorAll('.z2-seg-row')].map(row => ({ mode: row.querySelector('.z2-seg-mode').value, carrier: row.querySelector('.z2-seg-carrier').value.trim(), etd: row.querySelector('.z2-seg-etd').value, note: row.querySelector('.z2-seg-note').value.trim() }));
      const data = document.getElementById('z2-routes-data'); if (data) data.value = JSON.stringify(_routeEntries);
      if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
      if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
    };
    draw();
    pop.addEventListener('input', commit); pop.addEventListener('change', commit);
    pop.addEventListener('click', e => {
      if (e.target.closest('.z2-seg-x')) { commit(); _closeSegPop(); _renderRouteEntries(); return; }
      if (e.target.closest('.z2-seg-add')) { commit(); r.segs = _segs(r).concat([{ mode: _segs(r).length ? '海上' : '集荷', carrier: '', etd: '', note: '' }]); draw(); return; }
      const del = e.target.closest('.z2-seg-del');
      if (del) { commit(); const k = +del.closest('.z2-seg-row').dataset.k; r.segs = _segs(r).filter((_, n) => n !== k); draw(); commit(); }
    });
    document.body.appendChild(pop); _segPop = pop;
    const b = (anchor || document.getElementById('z2RouteList')).getBoundingClientRect();
    pop.style.top = Math.min(window.innerHeight - 40, b.bottom + 6) + 'px'; pop.style.left = Math.max(8, Math.min(b.left, window.innerWidth - 560)) + 'px';
    setTimeout(() => document.addEventListener('mousedown', function h(ev) { if (_segPop && !_segPop.contains(ev.target) && !(ev.target.closest && ev.target.closest('.z2-route-seg'))) { _closeSegPop(); _renderRouteEntries(); } if (!_segPop) document.removeEventListener('mousedown', h); }), 0);
  };
  window.editRoutePlan = function (i) {
    const r = _routeEntries[i]; if (!r) return;
    const v = prompt('この航路の「案」の名前（例：案1／FCL直行案）。空にすると案なしに戻ります。', r.plan || '');
    if (v == null) return;
    r.plan = v.trim(); if (!r.plan) r.adopt = '';
    _renderRouteEntries();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  };


  // ===== Design 42-3：航路の一覧はカード／「採用」1 つで見積書に出す航路を決める（2026-11） =====
  // 採用＝enabled が true（かつ使用不可でない）。採用はグループに 1 本だけ（片道は全体で 1 本、往復は往路・復路で
  // 1 本ずつ。往復で往路／復路の指定が無い航路は、従来どおり 1 本目＝往路・2 本目＝復路として 2 本まで）。
  // r.adopt は表示用に同期（'adopt'＝採用・'reject'＝不採用・''＝未定）。物量パターンの航路の紐付け（routeLinks）は enabled のまま。
  function _rAdopted(r) { return !!r && !r.ng && r.enabled !== false; }
  // ===== 航路ごとの輸送モード（2026-12） =====
  // r.mode＝'fcl'|'lcl'|'roro'|'conv'|'air'（空＝見積のモードのまま）。採用した航路（往復は往路）のモードが見積の輸送モードになる。
  // 優先：採用した航路のモード ＞ 物量パターン（案）のモード。② ルートのモードのボタンを押すと、採用中の航路のモードもそれに直す。
  const ROUTE_MODES = { fcl: 'FCL', lcl: 'LCL', roro: 'RO/RO', conv: '在来船', air: 'AIR' };
  window.ROUTE_MODES = ROUTE_MODES;
  function _curModeKey() {
    if (_currentTransport === 'air') return 'air';
    if (_currentTransport === 'sea') return ROUTE_MODES[_currentSeaSub] ? _currentSeaSub : 'fcl';
    return '';
  }
  // 見積のモードを決める航路（採用した航路のうち、往復なら往路を先に・無ければ上から 1 本目）
  function _primaryAdopted(list) {
    list = list || _routeEntries || [];
    const ad = list.filter(_rAdopted);
    if (!ad.length) return null;
    if (dirIsRound(_currentDirection)) { const o = ad.find(r => r.leg === 'out'); if (o) return o; }
    return ad[0];
  }
  let _routeModeApplying = false;
  function _applyRouteMode() {
    if (_currentTransport === 'domestic') return false;
    const r = _primaryAdopted();
    if (!r || !ROUTE_MODES[r.mode] || r.mode === _curModeKey()) return false;
    _routeModeApplying = true;
    try { setTransport(r.mode); } finally { _routeModeApplying = false; }
    return true;
  }
  window.applyRouteMode = _applyRouteMode;
  // 明細のパターン → 航路のつなぎ（js/quote/pt-route-link.js）が使う：rid の航路が採用中か（見つからなければ null）
  window.routeAdoptedByRid = function (rid) { const r = (_routeEntries || []).find(x => x.rid === rid); return r ? _rAdopted(r) : null; };
  window.routeListForLink = function () {
    return (_routeEntries || []).map(r => ({ rid: r.rid, plan: String(r.plan || '').trim(), carrier: r.carrier || '', mode: ROUTE_MODES[r.mode] ? r.mode : '',
      label: [r.pol, r.via, r.pod].map(x => String(x || '').trim()).filter(Boolean).join(' → '), adopted: _rAdopted(r), ng: !!r.ng, leg: r.leg || '' }));
  };
  // 航路の採用が変わったら、つないだパターンの明細の「航路未採用」を判定し直す（つなぎが無ければ何もしない）
  function _ptRouteRefresh() {
    if (typeof window.ptRouteHasLinks !== 'function' || !window.ptRouteHasLinks()) return;
    if (typeof scheduleUpdateTotals === 'function') scheduleUpdateTotals();
    if (typeof window.ptRouteSyncHeaders === 'function') setTimeout(window.ptRouteSyncHeaders, 0);
  }
  // 物量パターン i を表示したときに採用される航路のモード（画面は変えない）
  function _patternRouteMode(i) {
    const pat = _packingPatterns[i];
    const links = (pat && pat.routeLinks) || {};
    const list = (_routeEntries || []).map(r => {
      const c = Object.assign({}, r);
      if (r.rid && Object.prototype.hasOwnProperty.call(links, r.rid)) c.enabled = !!links[r.rid];
      return c;
    });
    _routesNormalize(list);
    const p = _primaryAdopted(list);
    return p && ROUTE_MODES[p.mode] ? p.mode : '';
  }
  window.patternRouteMode = _patternRouteMode;
  // ② ルートのモードのボタン（人が押したとき）：採用中の航路のモードもそれに合わせる
  document.addEventListener('click', e => {
    if (!e.isTrusted) return;
    const b = e.target.closest && e.target.closest('#seaAirBtns .cond-prim-btn[data-transport]');
    if (!b) return;
    setTimeout(() => {
      const k = b.dataset.transport;
      if (!ROUTE_MODES[k]) return;
      const r = _primaryAdopted();
      if (!r || r.mode === k) return;
      r.mode = k;
      _renderRouteEntries(); _routeSaved();
      if (typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty();
      if (typeof quoteShowToast === 'function') {
        const nm = String(r.plan || '').trim() || [r.pol, r.pod].filter(Boolean).join(' → ') || r.carrier || '採用中の航路';
        quoteShowToast('採用中の航路「' + nm + '」の輸送モードも ' + ROUTE_MODES[k] + ' にしました', 'info', 2600);
      }
    }, 0);
  });
  function _rGroup(r) {
    if (!dirIsRound(_currentDirection)) return 'one';
    return r.leg === 'out' || r.leg === 'ret' ? r.leg : 'auto';
  }
  function _rGroupMax(g) { return g === 'auto' ? 2 : 1; }
  // 各グループの採用を上限までに整える（上から順に残す）。1 本しかないときは自動で採用。戻り値＝変えたか
  function _routesNormalize(list) {
    list = list || _routeEntries;
    let changed = false;
    const cnt = {};
    list.forEach(r => {
      if (!_rAdopted(r)) return;
      const g = _rGroup(r); cnt[g] = (cnt[g] || 0) + 1;
      if (cnt[g] > _rGroupMax(g)) { r.enabled = false; changed = true; }
    });
    const live = list.filter(r => !r.ng && r.adopt !== 'reject');
    if (list.length === 1 && live.length === 1 && !_rAdopted(live[0])) { live[0].enabled = true; changed = true; }
    list.forEach(r => {
      const a = _rAdopted(r) ? 'adopt' : (r.adopt === 'reject' ? 'reject' : '');
      if ((r.adopt || '') !== a) { r.adopt = a; }
    });
    return changed;
  }
  window.routesNormalize = _routesNormalize;
  function _routeSaved() {
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  }
  // この航路を採用にする（同じグループのほかの採用は未定に戻す）
  window.adoptRoute = function (i) {
    const r = _routeEntries[i]; if (!r) return;
    const g = _rGroup(r), max = _rGroupMax(g);
    r.enabled = true; r.ng = false; r.ngReason = ''; r.adopt = 'adopt';
    const others = _routeEntries.map((x, k) => k).filter(k => k !== i && _rAdopted(_routeEntries[k]) && _rGroup(_routeEntries[k]) === g);
    while (others.length > max - 1) {
      const k = others.pop();
      _routeEntries[k].enabled = false; _routeEntries[k].adopt = '';
      _recordPatternRouteState(k);
    }
    _recordPatternRouteState(i);
    _routesNormalize(); _renderRouteEntries(); _applyRouteMode(); _routeSaved(); _triggerCarrierBmFetch();
  };
  window.rejectRoute = function (i) {
    const r = _routeEntries[i]; if (!r) return;
    r.enabled = false; r.adopt = 'reject';
    _recordPatternRouteState(i);
    _routesNormalize(); _renderRouteEntries(); _applyRouteMode(); _routeSaved(); _triggerCarrierBmFetch();
  };
  window.unsetRoute = function (i) {
    const r = _routeEntries[i]; if (!r) return;
    r.enabled = false; r.adopt = '';
    _recordPatternRouteState(i);
    _routesNormalize(); _renderRouteEntries(); _applyRouteMode(); _routeSaved(); _triggerCarrierBmFetch();
  };
  // 互換：旧ボタン（✓）と同じ入口。採用 ⇔ 未定
  window.cycleRouteAdopt = function (i) {
    const r = _routeEntries[i]; if (!r) return;
    if (_rAdopted(r)) window.rejectRoute(i); else if (r.adopt === 'reject') window.unsetRoute(i); else window.adoptRoute(i);
  };

  // 航路の複製（2026-12）：中身（キャリア・サービス・POL／経由／POD・ICD・T/T・役割・実運送人・区間・往路／復路・
  // 使用不可とその理由）をそのまま写した新しい航路を、元の直後に入れる。採用はしない（元の採用はそのまま）。
  // 案の名前があれば「○○（コピー）」「○○（コピー2）」…。rid は新しく振る（物量パターンの紐付けは持たない＝未定）
  function _dupPlanName(base) {
    base = String(base || '').trim(); if (!base) return '';
    const used = new Set(_routeEntries.map(r => String(r.plan || '').trim()));
    let n = 1, nm = base + '（コピー）';
    while (used.has(nm)) { n += 1; nm = base + '（コピー' + n + '）'; }
    return nm;
  }
  window.duplicateRoute = function (i) {
    const r = _routeEntries[i]; if (!r) return;
    if (_rlEditIdx != null) window.routeAddCancel();
    let c; try { c = JSON.parse(JSON.stringify(r)); } catch (e) { c = Object.assign({}, r); }
    c.rid = _newRouteId();
    c.enabled = false; c.adopt = '';
    c.plan = _dupPlanName(r.plan);
    _routeEntries.splice(i + 1, 0, c);
    _renderRouteEntries(); _routeSaved(); _triggerCarrierBmFetch();
    if (typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty();
    const card = document.querySelector('#z2RouteList .z2-rcard[data-i="' + (i + 1) + '"]');
    if (card) {
      card.classList.add('is-dup-new');
      try { card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {}
      setTimeout(() => card.classList.remove('is-dup-new'), 1600);
    }
    if (typeof quoteShowToast === 'function') quoteShowToast('航路を複製しました（採用はしていません。［✎ 直す］で中身を変えられます）', 'success');
    return i + 1;
  };

  // ［⋯］のメニュー
  let _rcMenu = null;
  function _closeRcMenu() { if (_rcMenu) { _rcMenu.remove(); _rcMenu = null; } }
  window.openRouteMenu = function (i, anchor) {
    const r = _routeEntries[i]; if (!r) return;
    if (_rcMenu && _rcMenu.dataset.i === String(i)) { _closeRcMenu(); return; }
    _closeRcMenu();
    const ad = _rAdopted(r), n = _routeEntries.length;
    const items = [
      { t: r.plan ? '案の名前を変える' : '案の名前を付ける', f: () => window.editRoutePlan(i) },
      { t: _segs(r).length ? '区間を直す' : '区間を足す', f: () => window.openRouteSegs(i, anchor) },
      ad ? { t: '未定に戻す（見積書に出さない）', f: () => window.unsetRoute(i) } : null,
      r.ng ? null : (r.adopt === 'reject' ? { t: '未定に戻す', f: () => window.unsetRoute(i) } : { t: '不採用にする', f: () => window.rejectRoute(i) }),
      { t: r.ng ? '使用不可を解除' : '使用不可にする', f: () => toggleRouteNg(i) },
      r.ng ? { t: '理由を直す', f: () => editRouteNgReason(i) } : null,
      '-',
      { t: '⧉ 複製する', f: () => window.duplicateRoute(i) },
      i > 0 ? { t: '上へ', f: () => moveRouteEntry(i, -1) } : null,
      i < n - 1 ? { t: '下へ', f: () => moveRouteEntry(i, 1) } : null,
      '-',
      { t: '削除', danger: true, f: () => removeRouteEntry(i) },
    ].filter(Boolean);
    const m = document.createElement('div'); m.className = 'z2-rc-menu'; m.setAttribute('role', 'menu'); m.dataset.i = String(i);
    items.forEach((it, k) => {
      if (it === '-') { if (k && items[k - 1] !== '-' && k < items.length - 1) { const h = document.createElement('div'); h.className = 'z2-rc-sep'; m.appendChild(h); } return; }
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'menuitem');
      b.className = 'z2-rc-mi' + (it.danger ? ' is-danger' : ''); b.textContent = it.t;
      b.addEventListener('click', () => { _closeRcMenu(); it.f(); });
      m.appendChild(b);
    });
    document.body.appendChild(m); _rcMenu = m;
    const rc = anchor.getBoundingClientRect();
    m.style.top = Math.min(window.innerHeight - m.offsetHeight - 8, rc.bottom + 4) + 'px';
    m.style.left = Math.max(8, Math.min(rc.right - m.offsetWidth, window.innerWidth - m.offsetWidth - 8)) + 'px';
    const first = m.querySelector('button'); if (first) first.focus();
    setTimeout(() => document.addEventListener('mousedown', function h(ev) { if (_rcMenu && !_rcMenu.contains(ev.target) && ev.target !== anchor) _closeRcMenu(); if (!_rcMenu) document.removeEventListener('mousedown', h); }), 0);
  };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && _rcMenu) { e.stopImmediatePropagation(); _closeRcMenu(); } }, true);

  // 入力欄（＝次の航路を足す欄）の出し方：航路が 1 本も無いときはそのまま。1 本以上あるときは畳み、
  // ［＋ 航路を追加］／［✎ 直す］で、一覧の下（直すときはそのカードの場所）に点線の箱として開く
  let _rlAdding = false, _rlEditIdx = null, _rlEditBackup = null;
  function _rlBox() {
    const card = document.getElementById('zone2Card');
    const inputs = card && card.querySelector('.zone2-inputs');
    const list = document.getElementById('z2RouteList');
    if (!inputs || !list) return null;
    let box = document.getElementById('z2RlBox');
    if (!box) {
      box = document.createElement('div'); box.id = 'z2RlBox'; box.className = 'z2-rl-box';
      // 一覧・隠し項目・候補（datalist）以外の子を、まとめて箱に入れる（要素ごと・id は不変）
      [...inputs.children].forEach(c => {
        if (c === list || c.id === 'z2RlHead' || c.tagName === 'DATALIST' || (c.tagName === 'INPUT' && c.type === 'hidden')) return;
        box.appendChild(c);
      });
      inputs.insertBefore(box, inputs.firstChild);
      const head = document.createElement('div'); head.id = 'z2RlHead'; head.className = 'z2-rl-head'; head.hidden = true;
      head.innerHTML = '<b class="z2-rl-ttl">航路</b><span class="z2-rl-sub"></span><span class="z2-rl-sp"></span>'
        + '<button type="button" class="z2-rl-add" onclick="routeAddOpen()">＋ 航路を追加</button>';
      inputs.insertBefore(head, list);
      const foot = document.createElement('div'); foot.className = 'z2-rl-boxfoot';
      foot.innerHTML = '<span class="z2-rl-boxttl"></span><span class="z2-rl-sp"></span><button type="button" class="z2-rl-cancel" onclick="routeAddCancel()">キャンセル</button>';
      box.insertBefore(foot, box.firstChild);
      // 航路の名前（案の名前＝r.plan）。id を付けない（gatherAllData が案件の項目として保存しないように）
      const nm = document.createElement('div'); nm.className = 'z2-rl-namerow';
      nm.innerHTML = '<label class="z2-rl-nmwrap"><span class="z2-rl-namelbl">航路の名前<small>任意</small></span>'
        + '<input type="text" class="z2-rl-name" maxlength="40" autocomplete="off" placeholder="例）案1・FCL直行案・ONE経由" title="カードの見出しに出る名前（画面の整理用・見積書には出ません）"></label>'
        + '<label class="z2-rl-mdwrap"><span class="z2-rl-namelbl">輸送モード</span><select class="z2-rl-mode" title="この航路の輸送モード。採用した航路のモードが、見積の輸送モードになります">'
        + '<option value="">（見積のモードのまま）</option>'
        + Object.keys(ROUTE_MODES).map(k => '<option value="' + k + '">' + ROUTE_MODES[k] + '</option>').join('') + '</select></label>';
      foot.after(nm);
      nm.querySelector('input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addRouteEntry(); } });
    }
    return box;
  }
  window.routeAddOpen = function () {
    if (_rlEditIdx != null) window.routeAddCancel();
    _rlAdding = true; _renderRouteEntries(true);
    { const m = _modeEl(); if (m) m.value = _curModeKey(); }   // 新しい航路の輸送モードは、いまの見積のモードから
    const pol = document.getElementById('z2Pol'); if (pol) { pol.focus(); }
  };
  window.routeAddCancel = function () {
    if (_rlEditIdx != null && _rlEditBackup) {
      _restoreForm(_rlEditBackup.form);
    }
    _rlAdding = false; _rlEditIdx = null; _rlEditBackup = null;
    _renderRouteEntries(true);
    if (typeof onZ2CarrierChange === 'function') onZ2CarrierChange();
  };
  const _FORM_IDS = ['z2Carrier', 'z2Service', 'z2CarrierRole', 'z2ActualCarrier', 'z2Pol', 'z2Via', 'z2Pod', 'z2Icd', 'z2Tt'];
  function _nameEl() { return document.querySelector('#z2RlBox .z2-rl-name'); }
  function _modeEl() { return document.querySelector('#z2RlBox .z2-rl-mode'); }
  function _readForm() { const o = {}; _FORM_IDS.forEach(id => { const e = document.getElementById(id); o[id] = e ? e.value : ''; }); const n = _nameEl(); o.__name = n ? n.value : ''; const m = _modeEl(); o.__mode = m ? m.value : ''; return o; }
  function _restoreForm(o) { _FORM_IDS.forEach(id => { const e = document.getElementById(id); if (e && o && id in o) e.value = o[id]; }); const n = _nameEl(); if (n && o && '__name' in o) n.value = o.__name; const m = _modeEl(); if (m && o && '__mode' in o) m.value = o.__mode; }
  function _placeRlBox() {
    const card = document.getElementById('zone2Card');
    const list = document.getElementById('z2RouteList');
    const box = _rlBox(); if (!card || !list || !box) return;
    const has = _routeEntries.length > 0;
    const open = !has || _rlAdding || _rlEditIdx != null;
    card.classList.toggle('rl-has', has);
    card.classList.toggle('rl-open', has && open);
    box.hidden = !open;
    const head = document.getElementById('z2RlHead');
    if (head) {
      head.hidden = !has;
      const sub = head.querySelector('.z2-rl-sub');
      const round = dirIsRound(_currentDirection);
      if (sub) sub.textContent = _routeEntries.length + ' 本 ・ 見積書に出すのは「採用」の' + (round ? '航路（往路・復路で 1 本ずつ）' : ' 1 本');
      const ab = head.querySelector('.z2-rl-add'); if (ab) ab.hidden = open;
    }
    const ttl = box.querySelector('.z2-rl-boxttl');
    if (ttl) ttl.textContent = _rlEditIdx != null ? '航路を直す' : '航路を追加';
    const add = box.querySelector('.z2-route-add');
    if (add) {
      if (!add.dataset.rlOrig) add.dataset.rlOrig = add.textContent;
      add.textContent = has ? (_rlEditIdx != null ? 'この内容で直す' : 'この航路を登録') : add.dataset.rlOrig;
    }
    // 置き場所：直すときはそのカードの場所、追加は一覧の下、航路が無いときは一覧の上（今までどおり）
    const inputs = list.parentNode;
    if (_rlEditIdx != null) {
      const slot = list.querySelector('.z2-rl-slot');
      if (slot) slot.appendChild(box); else inputs.insertBefore(box, list.nextSibling);
    } else if (has) {
      if (box.parentNode !== inputs || box.previousElementSibling !== list) inputs.insertBefore(box, list.nextSibling);
    } else if (box.parentNode !== inputs || inputs.firstElementChild !== box) inputs.insertBefore(box, inputs.firstChild);
  }

  function _routeCardHtml(r, i) {
    const ng = !!r.ng, ad = _rAdopted(r), rej = !ad && r.adopt === 'reject';
    const nm = String(r.plan || '').trim();
    const ports = [r.pol, r.via, r.pod].map(x => String(x || '').trim());
    const route = (ports[0] || ports[2]) ? [ports[0] || '—', ports[1], ports[2] || '—'].filter(Boolean).map(_escMulti).join(' → ') : 'ポート未設定';
    const line = [r.carrier ? `<b class="z2-rc-car">${_escMulti(r.carrier)}</b>` : '', r.service ? _escMulti(r.service) : '', route, r.tt ? 'T/T ' + _escMulti(r.tt) : ''].filter(Boolean).join(' · ');
    const extra = [];
    const role = ROUTE_ROLE_LABELS[r.carrierRole] || '';
    if (role) extra.push(_escMulti(role));
    if (r.actualCarrier) extra.push('実運送人 ' + _escMulti(r.actualCarrier));
    if (r.icd) extra.push('🚉 ' + _escMulti(r.icd));
    const modeTag = ROUTE_MODES[r.mode] ? `<span class="z2-rc-mode is-${r.mode}" title="この航路の輸送モード（採用すると見積の輸送モードになります）">${ROUTE_MODES[r.mode]}</span>` : '';
    const badge = ad ? '<span class="z2-rc-badge is-adopt">✓ 採用</span>' : rej ? '<span class="z2-rc-badge is-reject">不採用</span>' : '';
    // Design 42r-4：使用不可＝赤い札＋2 行目の下に理由 1 行（空なら「理由：未入力」・押すと理由を直す）。採用にはできない
    const ngTag = ng ? '<span class="z2-rc-badge is-ng">🚫 使用不可</span>' : '';
    const ngWhy = ng ? `<button type="button" class="z2-rc-why${r.ngReason ? '' : ' is-empty'}" onclick="editRouteNgReason(${i})" title="使用不可の理由を直す">${r.ngReason ? '理由：' + _escMulti(r.ngReason) : '理由：未入力'}</button>` : '';
    const sg = _segs(r);
    const segHtml = sg.length
      ? `<ol class="z2-rc-segs">${sg.map(x => `<li class="${/海上/.test(x.mode || '') ? 'is-sea' : ''}"><span class="z2-rc-sm">${_escMulti(x.mode || '—')}</span>${x.carrier ? `<span>${_escMulti(x.carrier)}</span>` : ''}${x.etd ? `<span>ETD ${_escMulti(x.etd)}</span>` : ''}${x.note ? `<span class="z2-rc-sn">${_escMulti(x.note)}</span>` : ''}</li>`).join('')}</ol>`
      : `<button type="button" class="z2-rc-link z2-rc-segadd" onclick="openRouteSegs(${i}, this)">＋ 区間を足す</button>`;
    const nameHtml = nm
      ? `<b class="z2-rc-name">${_escMulti(nm)}</b>`
      : `<span class="z2-rc-noname">案名なし</span><button type="button" class="z2-rc-link z2-rc-nameadd" onclick="editRoutePlan(${i})">＋ 名前</button>`;
    const canAdopt = !ad && !ng;
    const cls = 'z2-rcard' + (ad ? ' is-adopt' : '') + (rej ? ' is-reject' : '') + (ng ? ' is-ng' : '');
    return `<div class="${cls}" data-i="${i}">`
      + `<div class="z2-rc-head"><span class="z2-route-drag z2-rc-drag" title="ドラッグして並び替え">⠿</span>${modeTag}${nameHtml}${badge}${_legBtn(r, i)}${ngTag}<span class="z2-rl-sp"></span>`
      + (canAdopt ? `<button type="button" class="z2-rc-link z2-rc-adopt" onclick="adoptRoute(${i})">採用にする</button>` : '')
      + `<button type="button" class="z2-rc-edit" onclick="editRouteEntry(${i})">✎ 直す</button>`
      + `<button type="button" class="z2-rc-edit z2-rc-dup" onclick="duplicateRoute(${i})" title="この航路を複製する（採用はしない）">⧉ 複製</button>`
      + `<button type="button" class="z2-rc-more" onclick="openRouteMenu(${i}, this)" title="そのほかの操作" aria-haspopup="menu">⋯</button></div>`
      + `<div class="z2-rc-line">${line}</div>` + ngWhy
      + (extra.length ? `<div class="z2-rc-extra">${extra.join(' · ')}</div>` : '')
      + segHtml + '</div>';
  }

  // viewOnly=true：チップの再描画だけ行い、保存用の隠しフィールド（z2-routes-data）には書き込まない。
  // 案件を開く途中（フィールド復元後・航路の復元前）に呼ばれても、前の案件の航路で隠しフィールドを
  // 上書きして新しい案件へ混入させないため（setDirection から呼ぶときに使う）
  function _renderRouteEntries(viewOnly) {
    const data = document.getElementById('z2-routes-data');
    if (!viewOnly) _routesNormalize();
    if (data && !viewOnly) data.value = JSON.stringify(_routeEntries);
    const list = document.getElementById('z2RouteList');
    if (!list) return;
    // 直す途中の箱が一覧の中にあるときは、描き直しで消えないよう先に外へ出す
    const box = document.getElementById('z2RlBox');
    if (box && list.contains(box)) list.parentNode.insertBefore(box, list.nextSibling);
    _closeRcMenu();
    list.innerHTML = _routeEntries.map((r, i) => (_rlEditIdx === i ? '<div class="z2-rl-slot"></div>' : _routeCardHtml(r, i))).join('');
    _placeRlBox();
    _ptRouteRefresh();
    if (typeof window.renderQuoteCarrierLinks === 'function') window.renderQuoteCarrierLinks();
    // パターン入力の候補（ptSuggestions）に航路（POL→via→POD）を供給：表記揺れ防止
    const dl = document.getElementById('ptSuggestions');
    if (dl) {
      const seen = new Set(), opts = [];
      _routeEntries.forEach(r => {
        const s = [r.pol, r.via, r.pod].map(x => (x || '').trim()).filter(Boolean).join(' → ');
        if (s && !seen.has(s)) { seen.add(s); opts.push(s); }
      });
      dl.innerHTML = opts.map(s => `<option value="${_escMulti(s)}"></option>`).join('');
    }
    _initRouteChipDrag();
  }

  // 航路チップの⠿ドラッグによる並び替え（pointer イベント・タッチ対応）。
  // テーブル行のドラッグ（initTableDragDelegation）はサブコン/パターンのグループ制約があり
  // 複雑なため流用せず、フラットな配列の並び替えに特化した簡易版を独自実装する。
  let _routeDragIdx = null;
  let _routeDragOverIdx = null;
  function _initRouteChipDrag() {
    const list = document.getElementById('z2RouteList');
    if (!list || list.dataset.dragInited) return;
    list.dataset.dragInited = '1';
    list.addEventListener('pointerdown', e => {
      const handle = e.target.closest('.z2-route-drag');
      if (!handle) return;
      const chip = handle.closest('.z2-rcard');
      const chips = Array.from(list.querySelectorAll(':scope > .z2-rcard, :scope > .z2-rl-slot'));
      const idx = chips.indexOf(chip);
      if (!chip || idx < 0) return;
      e.preventDefault();
      _routeDragIdx = idx;
      _routeDragOverIdx = null;
      chip.classList.add('is-dragging');
      const onMove = ev => {
        const el = document.elementFromPoint(ev.clientX, ev.clientY);
        const target = el && el.closest ? el.closest('.z2-rcard') : null;
        list.querySelectorAll('.z2-rcard').forEach(c => c.classList.remove('drag-over-top', 'drag-over-bottom'));
        if (!target || target === chip) { _routeDragOverIdx = null; return; }
        const rect = target.getBoundingClientRect();
        const after = ev.clientY >= rect.top + rect.height / 2;
        target.classList.add(after ? 'drag-over-bottom' : 'drag-over-top');
        const tIdx = Array.from(list.querySelectorAll(':scope > .z2-rcard, :scope > .z2-rl-slot')).indexOf(target);
        _routeDragOverIdx = after ? tIdx + 1 : tIdx;
      };
      const onUp = () => {
        document.removeEventListener('pointermove', onMove);
        list.querySelectorAll('.z2-rcard').forEach(c => c.classList.remove('drag-over-top', 'drag-over-bottom', 'is-dragging'));
        if (_routeDragOverIdx !== null && _routeDragOverIdx !== _routeDragIdx) {
          let to = _routeDragOverIdx;
          const [moved] = _routeEntries.splice(_routeDragIdx, 1);
          if (to > _routeDragIdx) to--;   // 削除で1つ詰まった分を補正
          _routeEntries.splice(to, 0, moved);
          _renderRouteEntries();
          if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
          if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
        }
        _routeDragIdx = null; _routeDragOverIdx = null;
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp, { once: true });
    });
  }

  function addRouteEntry() {
    const carrier = (document.getElementById('z2Carrier')?.value || '').trim();
    const service = (document.getElementById('z2Service')?.value || '').trim();
    const carrierRole   = (document.getElementById('z2CarrierRole')?.value || '').trim();
    const actualCarrier = (document.getElementById('z2ActualCarrier')?.value || '').trim();
    const pol = (document.getElementById('z2Pol')?.value || '').trim();
    const via = (document.getElementById('z2Via')?.value || '').trim();
    const pod = (document.getElementById('z2Pod')?.value || '').trim();
    const tt  = (document.getElementById('z2Tt')?.value || '').trim();
    const plan = (_nameEl()?.value || '').trim().slice(0, 40);   // 航路の名前（案の名前）
    // 航路の輸送モード：箱が開いていれば欄の値、航路がまだ無いとき（最初の入力欄）は、いまの見積のモード
    const boxOpen = _routeEntries.length > 0;
    const mode = boxOpen ? (ROUTE_MODES[_modeEl()?.value] ? _modeEl().value : '') : _curModeKey();
    const icd = (document.getElementById('z2Icd')?.value || '').trim();   // ICD（インランドデポ）：POD の国がインドのとき（js/icd.js）。POL/POD と同じく、次の航路追加のあとも残す
    if (!carrier && !pol && !pod) {
      if (typeof quoteShowToast==='function') quoteShowToast('⚠️ キャリアまたはPOL/PODを入力してください', 'warn', 1800);
      return;
    }
    // carrier=契約先（ブッキング/支払先）、carrierRole=その役割、actualCarrier=実運送人（実際の船会社）
    if (_rlEditIdx != null && _routeEntries[_rlEditIdx]) {
      // ✎ 直す：その場で書き換える（採用・不採用・使用不可・案の名前・区間・往路／復路・rid はそのまま）
      Object.assign(_routeEntries[_rlEditIdx], { carrier, service, carrierRole, actualCarrier, pol, via, pod, icd, tt, plan, mode });
      _rlEditIdx = null; _rlEditBackup = null; _rlAdding = false;
      _renderRouteEntries();
      _clearCarrierFields();
      _applyRouteMode();
      _routeSaved(); _triggerCarrierBmFetch();
      return;
    }
    const flags = _pendingRouteFlags || { enabled: true, ng: false, ngReason: '', rid: null, leg: '', plan: '', adopt: '', segs: [] };
    _pendingRouteFlags = null;
    // 新しい航路は、同じグループにまだ採用が無ければ採用、あれば未定（採用は 1 本だけ）
    const _nr = { carrier, service, carrierRole, actualCarrier, pol, via, pod, icd, tt,
                  enabled: flags.enabled, ng: flags.ng, ngReason: flags.ngReason, rid: flags.rid || _newRouteId(), leg: flags.leg || '', plan: plan || flags.plan || '', adopt: flags.adopt || '', segs: Array.isArray(flags.segs) ? flags.segs : [], mode: mode || flags.mode || '' };
    if (_nr.enabled && !_nr.ng) {
      const g = _rGroup(_nr);
      if (_routeEntries.filter(x => _rAdopted(x) && _rGroup(x) === g).length >= _rGroupMax(g)) { _nr.enabled = false; _nr.adopt = ''; }
    }
    _routeEntries.push(_nr);
    _rlAdding = false;
    if (flags.ng && typeof quoteShowToast === 'function') {
      quoteShowToast('🚫 使用不可の記録を引き継ぎました', 'info', 1800);
    }
    _renderRouteEntries();
    _clearCarrierFields();
    _applyRouteMode();
    document.getElementById('z2Pol')?.focus();   // 欄の並び（POL → POD → キャリア）の先頭へ
    _routeSaved();
    _triggerCarrierBmFetch();
  }
  // キャリア・サービス名・T/T・契約形態をクリアして次の入力へ（POL/POD は同じ航路に別キャリアを追加できるよう保持）
  function _clearCarrierFields() {
    const carrierEl = document.getElementById('z2Carrier');
    if (carrierEl) { carrierEl.value = ''; }
    const serviceEl = document.getElementById('z2Service');
    if (serviceEl) { serviceEl.value = ''; }
    const roleEl = document.getElementById('z2CarrierRole');
    if (roleEl) { roleEl.value = ''; }
    const actualEl = document.getElementById('z2ActualCarrier');
    if (actualEl) { actualEl.value = ''; }
    const ttEl = document.getElementById('z2Tt');
    if (ttEl) { ttEl.value = ''; }
    const nmEl = _nameEl(); if (nmEl) nmEl.value = '';
    if (typeof onZ2CarrierChange === 'function') onZ2CarrierChange();
  }

  function removeRouteEntry(i) {
    if (_rlEditIdx != null) window.routeAddCancel();
    _routeEntries.splice(i, 1);
    _renderRouteEntries();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
    _triggerCarrierBmFetch();
  }

  // 航路チップの並び替え（dir: -1=上へ、+1=下へ）。先頭の航路が代表POL/PODとして
  // 見積条件（getConditions）に使われるため、優先度の高い航路を上に動かせるようにする。
  function moveRouteEntry(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= _routeEntries.length) return;
    const tmp = _routeEntries[i];
    _routeEntries[i] = _routeEntries[j];
    _routeEntries[j] = tmp;
    _renderRouteEntries();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  }
  window.moveRouteEntry = moveRouteEntry;
  // 互換（旧「使う ✓」）：採用 ⇔ 未定
  function toggleRouteEntry(i) {
    const cur = _routeEntries[i];
    if (!cur) return;
    if (_rAdopted(cur)) window.unsetRoute(i); else window.adoptRoute(i);
  }

  // 使用不可の記録：チップを消さずに「候補として検討したが使えなかった」旨と理由を残す。
  // enabled:false も併せて立てるので、見積・ゾーン構成・キャリアリンク等の対象からは外れる。
  function toggleRouteNg(i) {
    const r = _routeEntries[i];
    if (!r) return;
    if (r.ng) {
      _routeEntries[i] = Object.assign({}, r, { ng: false, ngReason: '', enabled: false, adopt: '' });
    } else {
      const reason = prompt(NG_REASON_HINT, r.ngReason || '');
      if (reason === null) return;   // キャンセル
      const wasAdopted = _rAdopted(r);
      _routeEntries[i] = Object.assign({}, r, { ng: true, ngReason: reason.trim(), enabled: false, adopt: '' });
      if (wasAdopted) { _recordPatternRouteState(i); if (typeof quoteShowToast === 'function') quoteShowToast('採用を外しました（使用不可のため）', 'info', 2600); }
    }
    _renderRouteEntries();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  }
  function editRouteNgReason(i) {
    const r = _routeEntries[i];
    if (!r || !r.ng) return;
    const reason = prompt(NG_REASON_HINT, r.ngReason || '');
    if (reason === null) return;
    _routeEntries[i] = Object.assign({}, r, { ngReason: reason.trim() });
    _renderRouteEntries();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
  }
  // ✎ 直す：そのカードの場所に入力の箱を開き、値を書き戻す（キャンセルで元の入力欄の内容に戻す）
  function editRouteEntry(i) {
    const r = _routeEntries[i];
    if (!r) return;
    if (_rlEditIdx != null && _rlEditIdx !== i) window.routeAddCancel();
    if (_rlEditIdx == null) _rlEditBackup = { form: _readForm() };
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ''; };
    set('z2Carrier', r.carrier);
    set('z2Service', r.service);
    set('z2CarrierRole', r.carrierRole);
    set('z2ActualCarrier', r.actualCarrier);
    set('z2Pol', r.pol);
    set('z2Via', r.via);
    set('z2Pod', r.pod);
    set('z2Icd', r.icd);
    set('z2Tt', r.tt);
    _rlEditIdx = i; _rlAdding = false;
    _renderRouteEntries(true);
    { const n = _nameEl(); if (n) n.value = r.plan || ''; const m = _modeEl(); if (m) m.value = ROUTE_MODES[r.mode] ? r.mode : ''; }
    if (typeof onZ2CarrierChange === 'function') onZ2CarrierChange();
    if (typeof window.icdRefresh === 'function') window.icdRefresh();
    if (typeof window.rfOpenCarrier === 'function') window.rfOpenCarrier();
    document.getElementById('z2Pol')?.focus();   // 欄の並び（POL → POD → キャリア）の先頭へ
  }
  window.toggleRouteEntry  = toggleRouteEntry;
  window.editRouteEntry    = editRouteEntry;
  window.toggleRouteNg     = toggleRouteNg;
  window.editRouteNgReason = editRouteNgReason;
  // 類似案件のプレビューから、選んだ航路を現在の見積の航路へ追加する（cloud.js cpCopyRoutes から）。
  // 同じ航路（キャリア・サービス・POL・経由・POD・ICD が一致）は重ねない。rid は新しく振り直し、
  // 往路／復路の指定（leg）は引き継がない（往復の組み立てはコピー先の案件で決めるため）。
  // 使用不可（ng）の記録は理由ごと引き継ぐ。戻り値＝{added, skipped}
  window.appendRouteEntries = function (routes) {
    const norm = s => String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
    const keyOf = r => [r.carrier, r.service, r.pol, r.via, r.pod, r.icd].map(norm).join('|');
    const have = new Set(_routeEntries.map(keyOf));
    let added = 0, skipped = 0;
    (routes || []).forEach(src => {
      if (!src) return;
      const r = {
        carrier: src.carrier || '', service: src.service || '',
        carrierRole: src.carrierRole || '', actualCarrier: src.actualCarrier || '',
        pol: src.pol || '', via: src.via || '', pod: src.pod || '', icd: src.icd || '', tt: src.tt || '',
        mode: ROUTE_MODES[src.mode] ? src.mode : '',
        enabled: src.ng ? false : src.enabled !== false, ng: !!src.ng, ngReason: src.ng ? (src.ngReason || '') : '',
        rid: _newRouteId(), leg: ''
      };
      if (!r.carrier && !r.pol && !r.pod) return;
      const k = keyOf(r);
      if (have.has(k)) { skipped++; return; }
      have.add(k);
      _routeEntries.push(r);
      added++;
    });
    if (added) {
      _renderRouteEntries();
      if (typeof window.icdRefresh === 'function') window.icdRefresh();
      if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
      if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
      _triggerCarrierBmFetch();
    }
    return { added, skipped };
  };

  // 復元用
  function syncRouteEntries() {
    const data = document.getElementById('z2-routes-data');
    try { _routeEntries = (data && data.value) ? JSON.parse(data.value) : []; }
    catch(e) { _routeEntries = []; }
    if (!Array.isArray(_routeEntries)) _routeEntries = [];
    _ensureRouteIds();   // 旧データ（rid 未保存）を補完
    _rlAdding = false; _rlEditIdx = null; _rlEditBackup = null;
    _applyPatternRouteLinks(_packingActiveIdx);   // 読込時点のアクティブパターンの有効/無効を適用
    _renderRouteEntries();
  }

  function _escMulti(s) {
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  /** ゾーンカードのピース状態を読み取り、ルート図に反映 */
  function applyZoneState() {
    const z1 = _zone1On;
    const z3 = _zone3On;

    _pickupFromOrigin = z1 && !!(document.getElementById('piece-pickup')?.checked);
    _whOriginOn       = z1 && !!(document.getElementById('piece-wh-origin')?.checked);
    _customsExport    = z1 && !!(document.getElementById('piece-customs-e')?.checked);

    _customsImport    = z3 && !!(document.getElementById('piece-customs-i')?.checked);
    _whDestOn         = z3 && !!(document.getElementById('piece-wh-dest')?.checked);
    _deliverToDest    = z3 && !!(document.getElementById('piece-deliver')?.checked);
  }

  /** ピースチェック時にサブコン入力欄を表示/非表示 */
  function onPieceCheck(cb, areaId) {
    const area = document.getElementById(areaId);
    if (!area) return;
    area.style.display = cb.checked ? 'flex' : 'none';
    if (cb.checked) {
      const piecesParent = cb.closest('.zone-pieces');
      if (piecesParent) {
        const defVal = piecesParent.querySelector('.zone-default-input')?.value?.trim() || '';
        const inp = area.querySelector('.sc-input');
        if (inp && !inp.value && defVal) { inp.value = defVal; inp.dataset.auto = '1'; }
      }
    } else {
      const entries = area.querySelectorAll('.sc-entry');
      entries.forEach((e, i) => { if (i > 0) e.remove(); });
      const inp = area.querySelector('.sc-input');
      if (inp) { inp.value = ''; delete inp.dataset.auto; }
    }
  }

  /** サブコン行を追加（＋ボタン） */
  function addScEntry(areaId) {
    const area = document.getElementById(areaId);
    if (!area) return;
    const entry = document.createElement('div');
    entry.className = 'sc-entry';
    entry.innerHTML =
      '<input type="text" class="sc-input" placeholder="サブコン">' +
      '<button class="sc-del-btn" type="button" onclick="this.parentElement.remove()">－</button>';
    area.appendChild(entry);
    entry.querySelector('.sc-input').focus();
  }

  /** デフォルトサブコン（全ピース共通）に複数社を登録できるよう行を追加（＋ボタン）。
   *  国内作業（①）／海外作業（③）を複数社で分ける場合、それぞれが
   *  「ゾーン構成から見積もり行を生成」で明細行の起点（1社1行）になる。 */
  function addDefaultScEntry(zone) {
    const area = document.getElementById('z' + zone + 'DefaultScArea');
    if (!area) return;
    const entry = document.createElement('div');
    entry.className = 'sc-entry';
    entry.innerHTML =
      '<input type="text" class="zone-default-input sc-input" placeholder="サブコン">' +
      '<button class="sc-del-btn" type="button" onclick="this.parentElement.remove()">－</button>';
    area.appendChild(entry);
    entry.querySelector('.sc-input').focus();
  }

  function onZonePiecesInput(e, zone) {
    if (e.target.classList.contains('sc-input')) delete e.target.dataset.auto;
  }

  // デフォルトサブコン欄（1つめの入力）の値を、未編集のピース欄へ自動反映する。
  // 2つめ以降に追加した入力は「ゾーン構成から見積もり行を生成」時にのみ使う
  // 別会社候補という位置づけのため、ここでの自動反映対象は1つめのみ。
  function applyDefaultSubcon(zone) {
    const val = (document.getElementById('z' + zone + 'DefaultSc')?.value || '').trim();
    const piecesId = zone === 1 ? 'zone1Pieces' : 'zone3Pieces';
    document.querySelectorAll('#' + piecesId + ' .piece-subcon-area').forEach(area => {
      const inp = area.querySelector('.sc-input');
      if (!inp) return;
      if (!inp.dataset.auto || inp.dataset.auto === '1') {
        inp.value = val;
        inp.dataset.auto = val ? '1' : '';
      }
    });
    _triggerCarrierBmFetch();
    if (typeof window.renderQuoteMilestones === 'function') window.renderQuoteMilestones();
  }

  /** 方向・輸送モードに応じてゾーンカードのラベルを更新 */
  function _applyZoneLabels() {
    const dir = _currentDirection;
    const isExport = (dirFirstLeg(dir) === 'export');   // 往復案件は往路の方向に従う
    document.getElementById('zone1Subcon').textContent = isExport ? '日本協力会社' : '現地代理店';
    document.getElementById('zone3Subcon').textContent = isExport ? '現地代理店'   : '日本協力会社';
  }

  /** 往復案件：復路のインコタームズ欄の表示と、各欄のラベル（往路／復路の方向つき）を切り替える */
  function _applyIncotermsLegUi() {
    const round = dirIsRound(_currentDirection);
    const grp = document.getElementById('incoRetGroup');
    if (grp) grp.hidden = !round;
    const l1 = document.getElementById('incoLabel');
    const l2 = document.getElementById('incoRetLabel');
    if (l1) l1.textContent = round ? `🔖 往路（${dirLegName(_currentDirection, 'out')}）インコタームズ` : '🔖 インコタームズ';
    if (l2) l2.textContent = `🔖 復路（${dirLegName(_currentDirection, 'ret')}）インコタームズ`;
  }

  /** 輸出/輸入トグル */
  function setDirection(dir) {
    _currentDirection = dir;
    const dirEl = document.getElementById('cond-direction');
    if (dirEl) dirEl.value = dir;
    document.querySelectorAll('#dirBtns .cond-prim-btn').forEach(b =>
      b.classList.toggle('active', b.dataset.dir === dir)
    );
    _applyZoneLabels();
    applyZoneState();
    _renderRouteEntries(true);   // 往復案件では航路チップに往路／復路ボタンを出す（表示のみ・保存データは触らない）
    _applyIncotermsLegUi();
    if (typeof window.renderQuoteMilestones === 'function') window.renderQuoteMilestones();
  }

  // 輸送モード状態を外部へ公開（マイルストーン表示用）
  window.getTransportState = function () {
    return {
      transport: _currentTransport, seaSub: _currentSeaSub, direction: _currentDirection,
      zone1On: _zone1On, zone3On: _zone3On,
    };
  };

  /** バンニングシミュレーション（計算タブ）へジャンプ */
  function openBanningCalc() {
    const calcTab = document.querySelector('[data-tab="calc"]');
    if (calcTab) calcTab.click();
    setTimeout(() => {
      const el = document.getElementById('van-rows-wrap');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 200);
  }

  /** 輸送モードを未選択状態に戻す（新規作成・クリア時） */
  function _resetTransportUI() {
    _currentTransport = '';
    _currentSeaSub = 'fcl';
    document.querySelectorAll('#seaAirBtns .cond-prim-btn').forEach(b => b.classList.remove('active'));
    const sel = document.getElementById('cond-mode');
    if (sel) sel.value = '';
    updateRouteModeIcon();
    _applyZoneLabels();
    _refreshCarrierDatalist();
    if (typeof applyCargoFieldOrder === 'function') applyCargoFieldOrder();
    if (typeof window.renderQuoteMilestones === 'function') window.renderQuoteMilestones();
  }

  /** Sea / Air プライマリトグル */
  function setTransport(transport) {
    // transport: 'fcl' | 'lcl' | 'roro' | 'conv' | 'air' | 'domestic'
    if (transport === 'fcl' || transport === 'lcl' || transport === 'roro' || transport === 'conv') {
      _currentTransport = 'sea';
      _currentSeaSub = transport;
    } else if (transport === 'domestic') {
      _currentTransport = 'domestic';   // 国内手配のみ（国際輸送なし・記録用）
    } else {
      _currentTransport = 'air';
    }
    document.querySelectorAll('#seaAirBtns .cond-prim-btn').forEach(b =>
      b.classList.toggle('active', b.dataset.transport === transport)
    );
    // cond-mode select を同期して updateRouteModeIcon を呼ぶ
    _syncModeSelect();
    updateRouteModeIcon();
    _applyZoneLabels();
    _refreshCarrierDatalist();
    if (typeof applyCargoFieldOrder === 'function') applyCargoFieldOrder();
    if (typeof window.renderQuoteMilestones === 'function') window.renderQuoteMilestones();
  }

  /** FCL / LCL サブトグル（後方互換用：内部状態のみ更新） */
  function setSeaSub(sub) {
    _currentSeaSub = sub;
    _syncModeSelect();
    updateRouteModeIcon();
    _applyZoneLabels();
    _refreshCarrierDatalist();
    if (typeof applyCargoFieldOrder === 'function') applyCargoFieldOrder();
    if (typeof window.renderQuoteMilestones === 'function') window.renderQuoteMilestones();
  }

  /** ボタン状態を内部 cond-mode select に同期 */
  function _syncModeSelect() {
    const sel = document.getElementById('cond-mode');
    if (!sel) return;
    if (_currentTransport === 'sea') {
      const SEA_MODE_LABELS = { fcl: '海上（FCL）', lcl: '海上（LCL）', roro: '海上（RORO）', conv: '海上（在来船）' };
      sel.value = SEA_MODE_LABELS[_currentSeaSub] || '海上（FCL）';
    } else if (_currentTransport === 'air') {
      sel.value = '航空（AIR）';
    } else if (_currentTransport === 'domestic') {
      sel.value = '国内手配のみ';
    } else {
      sel.value = '';
    }
    sel.dispatchEvent(new Event('change'));
  }

  /** 現在の輸送モードに対応するキャリアマップを返す */
  function _carrierMapForMode() {
    if (_currentTransport === 'domestic') return {};   // 国内手配のみは船社/航空会社なし
    if (_currentTransport === 'air') return (typeof CARRIERS_AIR !== 'undefined') ? CARRIERS_AIR : {};
    if (_currentSeaSub === 'lcl')    return (typeof CARRIERS_LCL !== 'undefined') ? CARRIERS_LCL : {};
    // RORO・在来船は組み込みの船社データが無い（FCL の船社を出さない）。候補はブックマーク（種別）から補う
    if (_currentSeaSub === 'roro' || _currentSeaSub === 'conv') return {};
    return (typeof CARRIERS !== 'undefined') ? CARRIERS : {};
  }

  /** 現在の輸送モードに対応するリンク定義を返す */
  function _linkDefsForMode() {
    const defs = (typeof CARRIER_LINK_DEFS !== 'undefined') ? CARRIER_LINK_DEFS : {};
    if (_currentTransport === 'domestic') return [];   // 国内手配のみはキャリアリンクなし
    if (_currentTransport === 'air') return defs.air || [];
    if (_currentSeaSub === 'lcl')    return defs.lcl || [];
    if (_currentSeaSub === 'roro' || _currentSeaSub === 'conv') return [];
    return defs.fcl || [];
  }

  /** URL 値を解決する（関数 or 文字列 or null） */
  function _resolveCarrierUrl(v) {
    if (!v) return null;
    return typeof v === 'function' ? v() : v;
  }

  /** carriers-dl datalist をモードに合わせて再生成 */
  // 幹線輸送のキャリア候補（#carriers-dl）へ、ブックマークの会社とサブコンのマスター（種別がキャリア）を足す。
  // マスターの読み込み後（arRefreshDatalist）にも呼ばれる。typeOverride は試験用（輸送モードに関係なく種別を指定）
  window.qfRefreshCarrierMasterCandidates = function (typeOverride) {
    const dl = document.getElementById('carriers-dl');
    if (!dl) return;
    const type = typeOverride || (typeof window.bmTypeForTransport === 'function' ? window.bmTypeForTransport(_currentTransport, _currentSeaSub) : null);
    dl.querySelectorAll('option[data-bm]').forEach(o => o.remove());
    if (!type || type === 'general') return;
    const have = new Set(Array.from(dl.options).map(o => o.value));
    const names = [
      ...(typeof window.bmCarrierNamesForType === 'function' ? window.bmCarrierNamesForType(type) : []),
      ...(typeof window.mdCarrierNames === 'function' ? window.mdCarrierNames(type) : []),
    ];
    names.forEach(n => {
      if (have.has(n)) return;
      have.add(n);
      const o = document.createElement('option');
      o.value = n; o.dataset.bm = '1';
      dl.appendChild(o);
    });
  };
  function _refreshCarrierDatalist() {
    const dl = document.getElementById('carriers-dl');
    if (!dl) return;
    const map = _carrierMapForMode();
    dl.innerHTML = Object.keys(map).map(k => `<option value="${k}">`).join('');
    // 作り直しで消えたマスター登録のキャリア（過去案件・同義語・ふりがな等）を再反映
    if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();

    // 現在の輸送モードと同じ「種別」のブックマークが登録されている会社、およびサブコンのマスターで種別がその
    // キャリアの会社を候補に追加（FCL→FCL / LCL→LCL / RORO→RO/RO 船 / 在来船→在来船 / Air→AIR）
    window.qfRefreshCarrierMasterCandidates();
    if (typeof window.bmEnsureCarrierTypes === 'function') window.bmEnsureCarrierTypes().then(() => window.qfRefreshCarrierMasterCandidates());

    // z2 アイコン・プレースホルダーもモードに合わせて更新
    const icon  = document.getElementById('z2ModeIcon');
    const input = document.getElementById('z2Carrier');
    if (_currentTransport === 'air') {
      if (icon)  icon.textContent  = '✈️';
      if (input) input.placeholder = '航空会社名（例：JAL Cargo）';
    } else if (_currentSeaSub === 'lcl') {
      if (icon)  icon.textContent  = '🚢';
      if (input) input.placeholder = 'NVOCC名（例：近鉄エクスプレス）';
    } else if (_currentSeaSub === 'roro') {
      if (icon)  icon.textContent  = '🚗';
      if (input) input.placeholder = 'RORO船社名（例：商船三井フェリー）';
    } else if (_currentSeaSub === 'conv') {
      if (icon)  icon.textContent  = '⚓';
      if (input) input.placeholder = '在来船社名（例：BBCチャータリング）';
    } else {
      if (icon)  icon.textContent  = '🚢';
      if (input) input.placeholder = 'キャリア名（例：ONE）';
    }

    // 入力値がリセット後の候補と一致しなければパネルを閉じる
    onZ2CarrierChange();
  }

  /** z2Carrier 入力時：一致するキャリアのリンクパネルを表示 */
  // A-1: z2 キャリア名を収集して QSP 用ブックマームを非同期フェッチ
  // 幹線（z2）のブックマーク判定に使う会社名：実運送人（実際の船会社）があればそれ、
  // 無ければ契約先のキャリアで判定する（例：契約先 INNEX・実運送人 EVERGREEN → EVERGREEN の
  // ブックマークを表示）。登録済みの有効航路＋現在の入力欄が対象。
  function _z2BmCarrierNames() {
    const names = [];
    const add = n => { n = (n || '').trim(); if (n && !names.includes(n)) names.push(n); };
    if (_routeEntries && _routeEntries.length) {
      _routeEntries.filter(r => r.enabled !== false).forEach(r => add(r.actualCarrier || r.carrier));
    }
    const g = id => (document.getElementById(id)?.value || '').trim();
    add(g('z2ActualCarrier') || g('z2Carrier'));
    return names;
  }

  function _triggerCarrierBmFetch() {
    if (typeof window.fetchCarrierBmsForQSP !== 'function') return;
    const names = _z2BmCarrierNames();
    // z1/z3: デフォルトサブコン（複数登録分すべて）
    _getAllScValues('z1DefaultScArea').forEach(sc => { if (!names.includes(sc)) names.push(sc); });
    _getAllScValues('z3DefaultScArea').forEach(sc => { if (!names.includes(sc)) names.push(sc); });
    if (names.length) window.fetchCarrierBmsForQSP(names);
  }

  function onZ2CarrierChange() {
    const panel = document.getElementById('z2CarrierLinks');
    const done = () => {
      _triggerCarrierBmFetch();
      if (typeof window.renderQuoteCarrierLinks === 'function') window.renderQuoteCarrierLinks();
      if (typeof window.renderQuoteMilestones === 'function') window.renderQuoteMilestones();
    };
    if (!panel) { done(); return; }
    const val  = (document.getElementById('z2Carrier')?.value || '').trim();
    const map  = _carrierMapForMode();
    const defs = _linkDefsForMode();
    // 内蔵の船会社 DB も、別名・表記ゆれ（例：「ＯＮＥ」「Ocean Network Express」）で引けるように
    const c    = map[val] || (typeof window.nameSame === 'function'
      ? map[Object.keys(map).find(k => window.nameSame('carrier', k, val))] : undefined);
    if (!c) { panel.style.display = 'none'; panel.innerHTML = ''; done(); return; }

    const links = defs
      .map(d => ({
        label: d.label,
        url:   _resolveCarrierUrl(c[d.key]),
        title: (d.noteKey && c[d.noteKey]) ? c[d.noteKey] : d.label,
      }))
      .filter(l => l.url);

    if (!links.length) { panel.style.display = 'none'; panel.innerHTML = ''; done(); return; }

    const icon = c.icon || '';
    // 入力したキャリア名・リンクの名前／説明は必ず無害化して入れる（2026-12・QA の指摘：
    // 以前はそのまま innerHTML に入れていたため、キャリア名に <img onerror=…> を入れるとスクリプトが動いた）。
    // リンクは http／https だけ（javascript: などは出さない）。
    const _okUrl = u => /^https?:\/\//i.test(String(u || '').trim()) && !(typeof window.isUnsafeUrl === 'function' && window.isUnsafeUrl(u));
    panel.innerHTML =
      `<span class="carrier-links-name">${_ruEsc(icon)} ${_ruEsc(val)}</span>` +
      links.filter(l => _okUrl(l.url)).map(l =>
        `<a class="carrier-link-chip" href="${_ruEsc(l.url)}" target="_blank" rel="noopener" title="${_ruEsc(l.title)}">${_ruEsc(l.label)}</a>`
      ).join('');
    panel.style.display = 'flex';
    done();
  }

  // 幹線輸送（z2）の選択キャリアごとのリンク情報を返す共通ヘルパー
  // （登録航路＋現在の入力欄のキャリアを対象）。マイルストーン表示などで利用。
  window.getCarrierLinkData = function () {
    const map  = _carrierMapForMode();
    const defs = _linkDefsForMode();
    // 実運送人があればそれ、無ければキャリアで判定（_z2BmCarrierNames）
    const names = _z2BmCarrierNames();
    const bmCache = window._qspBmCache || {};
    const getRelated = typeof window.bmGetRelated === 'function' ? window.bmGetRelated : () => [];
    // 全面クラウド移行（フェーズ3）：内蔵DBの静的リンクは廃止し、クラウドの
    // ブックマーク（内蔵リンクをシード済み＋ユーザー追加）のみを唯一の真実として表示。
    // 各チップは bmId 経由で編集可能。icon のみ内蔵DBから流用。
    // 関連会社（代理店関係など・carrier_relations）のブックマークも合わせて表示する。
    return names.map(name => {
      const c = map[name];
      const own = (bmCache[name] || []).filter(bm => bm.url || bm.file_path).map(bm => ({
        label: bm.label, url: bm.url, title: bm.note || bm.label, isUserBm: true,
        bmId: bm.id, carrier: name, type: bm.carrier_type, fn: bm.function, note: bm.note,
        filePath: bm.file_path, fileName: bm.file_name, fileSize: bm.file_size, mimeType: bm.mime_type,
      }));
      const related = getRelated(name).flatMap(rel =>
        (bmCache[rel.counterpart] || []).filter(bm => bm.url || bm.file_path).map(bm => ({
          label: bm.label, url: bm.url,
          title: (bm.note ? bm.note + ' ／ ' : '') + `${rel.label}: ${rel.counterpart}`,
          isUserBm: true, isRelated: true, relLabel: rel.label, relCarrier: rel.counterpart,
          bmId: bm.id, carrier: rel.counterpart, type: bm.carrier_type, fn: bm.function, note: bm.note,
          filePath: bm.file_path, fileName: bm.file_name, fileSize: bm.file_size, mimeType: bm.mime_type,
        }))
      );
      const clicks = (x) => (window.bmClickTotal ? window.bmClickTotal(x.bmId) : 0);
      const byFn = (a, b) => (window.bmFnRank ? window.bmFnRank(a.fn) - window.bmFnRank(b.fn) : 0)
        || clicks(b) - clicks(a)
        || String(a.label || '').localeCompare(String(b.label || ''), 'ja');
      return { name, icon: c?.icon || '', links: [...own.sort(byFn), ...related.sort(byFn)] };
    });
  };

  // 選択中の全キャリアのリンクはマイルストーンの「幹線輸送」モジュール内に
  // 統合表示するようになったため、独立パネルは非表示にする（重複回避）。
  window.renderQuoteCarrierLinks = function () {
    const el = document.getElementById('qspCarrierLinks');
    if (!el) return;
    el.style.display = 'none';
    el.innerHTML = '';
  };
  window._renderQuoteCarrierLinksLegacy = function () {
    const el = document.getElementById('qspCarrierLinks');
    if (!el) return;
    const map  = _carrierMapForMode();
    const defs = _linkDefsForMode();
    // 対象キャリア名を収集（有効航路のみ）
    const names = [];
    if (_routeEntries && _routeEntries.length) {
      _routeEntries.filter(r => r.enabled !== false).forEach(r => { if (r.carrier && !names.includes(r.carrier)) names.push(r.carrier); });
    }
    const cur = (document.getElementById('z2Carrier')?.value || '').trim();
    if (cur && !names.includes(cur)) names.push(cur);

    const blocks = names.map(name => {
      const c = map[name];
      if (!c) return '';
      const links = defs
        .map(d => ({ label: d.label, url: _resolveCarrierUrl(c[d.key]), title: (d.noteKey && c[d.noteKey]) ? c[d.noteKey] : d.label }))
        .filter(l => l.url);
      if (!links.length) return '';
      return `<div class="qsp-cl-block">`
        + `<div class="qsp-cl-name">${c.icon || '🚢'} ${name}</div>`
        + `<div class="qsp-cl-chips">`
        + links.map(l => `<a class="qsp-cl-chip" href="${l.url}" target="_blank" rel="noopener" title="${l.title}">${l.label}</a>`).join('')
        + `</div></div>`;
    }).filter(Boolean);

    if (!blocks.length) { el.style.display = 'none'; el.innerHTML = ''; return; }
    el.style.display = 'block';
    el.innerHTML = '<div class="qsp-section-label">🚢 船会社リンク</div>' + blocks.join('');
  };



// 行オブジェクトに残っている「引用元の入力完了」（srcDoneAt／srcDoneBy／srcFrom）を、行へ戻す
function _applySrcDone(tr, row) {
  if (!tr || !row || !row.srcDoneAt) return;
  tr.dataset.srcDoneAt = row.srcDoneAt;
  if (row.srcDoneBy) tr.dataset.srcDoneBy = row.srcDoneBy; else delete tr.dataset.srcDoneBy;
  if (row.srcFrom) tr.dataset.srcFrom = row.srcFrom; else delete tr.dataset.srcFrom;
  tr.classList.add('row-src-done');
}

// 取り込み機能（📥 取り込み＝テキスト／PDF／画像の AI 読み取り・文の AI 読み取り、類似案件からの行の追加）で入れた行の目印
//   行オブジェクトの imp＝{k: 'mail'|'pdf'|'ocr'|'ai'|'case', at: ISO, by: email, from: 案件名（類似案件のとき）}
//   画面は tr.dataset.imp（JSON）と tr.row-imported。目印は押すと外せる（確認つき）。保存・読込で残る。コピーして新規案件にすると消える
const _IMP_LABEL = { mail: 'テキスト取込', pdf: 'PDF取込', ocr: '画像（AI）取込', ai: 'AI 読み取り', case: '類似案件から' };
function _applyImp(tr, row) {
  if (!tr) return;
  if (row && row.imp && row.imp.k) { tr.dataset.imp = JSON.stringify(row.imp); tr.classList.add('row-imported'); }
  if (typeof window.rowSyncImpTag === 'function') window.rowSyncImpTag(tr);
}
window.rowImpInfo = function (tr) {
  if (!tr || !tr.dataset.imp) return null;
  let im; try { im = JSON.parse(tr.dataset.imp); } catch (e) { return null; }
  if (!im || !im.k) return null;
  const label = _IMP_LABEL[im.k] || '取込';
  const f = (im.at && typeof window.rowDoneFormat === 'function') ? window.rowDoneFormat(im.at, im.by || '') : null;
  const when = f ? f.text : '';
  const basis = im.k === 'case' ? _impCaseBasis(tr, im) : '';
  const title = '📥 ' + label + 'で取り込んだ行' + (im.from ? '（案件「' + im.from + '」）' : '') + (when ? '：' + when : '') + (basis ? '\n' + basis : '') + '。中身を確かめたら、押すと目印を外せます';
  return { k: im.k, label, at: im.at || '', by: im.by || '', from: im.from || '', when, basis, title };
};
// 類似案件から取り込んだ行の「いつの情報か」（2026-12）：
//   ① 引用元で「✓ 入力完了」が押されていた日時（imp.done。古いデータは行の引用元の入力完了 data-src-done-at）
//   ② 無ければ、引用元の見積の提示日（初めて「提示済み」にした日＝qf-first-presented）
//   ③ それも無ければ、引用元の見積書の発行日（qf-date）
function _impYmd(v) {
  if (!v) return '';
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(v);
  if (isNaN(d.getTime())) return '';
  return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate();
}
function _impCaseBasis(tr, im) {
  const doneAt = im.done || (tr && tr.dataset.srcDoneAt) || '';
  if (doneAt) {
    const by = im.done ? (im.doneBy || '') : ((tr && tr.dataset.srcDoneBy) || '');
    const fd = typeof window.rowDoneFormat === 'function' ? window.rowDoneFormat(doneAt, by) : null;
    const ymd = _impYmd(doneAt);
    if (ymd) return '✓ 引用元で入力完了にした日：' + ymd + (fd && fd.name ? '（' + fd.name + '）' : '');
  }
  const pres = _impYmd(im.pres);
  if (pres) return '📤 引用元の見積を提示した日：' + pres + '（入力完了の記録はありません）';
  const issued = _impYmd(im.issued);
  if (issued) return '📄 引用元の見積書の発行日：' + issued + '（入力完了・提示日の記録はありません）';
  if ('pres' in im || 'issued' in im || 'done' in im) return '引用元に入力完了・提示日の記録はありません';
  return '日付の記録はありません（この機能より前に取り込んだ行です）';
}
// 目印の札（旧い画面＝品名の欄の下。新しい画面は cost-a.js が項目名の後ろに出す）
window.rowSyncImpTag = function (tr) {
  if (!tr) return;
  const info = window.rowImpInfo(tr);
  let tag = tr.querySelector('td.name-cell .row-imp-tag');
  if (!info) { if (tag) tag.remove(); tr.classList.remove('row-imported'); return; }
  tr.classList.add('row-imported');
  if (!tag) {
    const nm = tr.querySelector('td.name-cell input[data-field="nm"]'); if (!nm) return;
    tag = document.createElement('button'); tag.type = 'button'; tag.className = 'row-imp-tag'; tag.tabIndex = -1;
    tag.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); window.rowAskClearImp(tr); });
    nm.after(tag);
  }
  const t = '📥 ' + info.label;
  if (tag.textContent !== t) tag.textContent = t;
  if (tag.title !== info.title) { tag.title = info.title; tag.setAttribute('aria-label', info.title); }
};
window.rowClearImp = function (tr) {
  if (!tr || !tr.dataset.imp) return;
  delete tr.dataset.imp; tr.classList.remove('row-imported');
  window.rowSyncImpTag(tr);
  if (typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty();
};
window.rowAskClearImp = async function (tr) {
  const info = window.rowImpInfo(tr); if (!info) return;
  const nm = (tr.querySelector('[data-field="nm"]') || {}).value || '（項目名なし）';
  let yes;
  if (typeof window.uiConfirm === 'function') {
    const head = '📥 ' + info.label + 'で取り込んだ行' + (info.from ? '（案件「' + info.from + '」）' : '') + (info.when ? '：' + info.when : '');
    const lines = info.basis ? [info.basis, head, '目印を外しても、行の中身は変わりません。'] : [head, '行の中身は変わりません。'];
    yes = await window.uiConfirm(info.basis
      ? { title: '「' + nm + '」はいつの情報？', lines, okLabel: '目印を外す', cancelLabel: '閉じる' }
      : { title: '「' + nm + '」の取り込みの目印を外しますか？', lines, okLabel: '目印を外す' });
  } else yes = confirm('取り込みの目印を外しますか？');
  if (yes) window.rowClearImp(tr);
};

// 選択した行オブジェクト配列を現在のテーブル末尾に追加する
window.appendQuoteRows = function(rowObjects) {
  if (!rowObjects || !rowObjects.length) return 0;
  const data = migrateRowCells({ rows: rowObjects, _rowFormat: 'v3-mixed-rows' });
  const tbody = document.getElementById('tableBody');
  if (!tbody) return 0;
  const regularTrs = [];
  let parentTr = null;   // 直前の明細行：続くリマーク行を「この明細の子」として紐づける（サブコン別グループ表示・並べ替え・複製で明細に付いて動く）
  data.rows.forEach(row => {
    if (!row) return;
    if (row._type === 'subtotal') {
      insertSubtotalRow(null);
      const tr = tbody.lastElementChild;
      const lbl = tr?.querySelector('.subtotal-label');
      if (lbl) lbl.value = row.label || '';
      parentTr = null;
      return;
    }
    if (row._type === 'remark') {
      insertRemarkRow(null, { internal: row.internal });
      const tr = tbody.lastElementChild;
      const inp = tr?.querySelector('.remark-row-input');
      if (inp) inp.value = row.text || '';
      if (tr && parentTr && row.child !== 0) tr.dataset.parentId = parentTr.id.replace('row-', '');
      return;
    }
    if (row._type === 'internal') {
      // 旧「社内メモ行」タイプ：リマーク行（社内メモ状態）として復元
      insertRemarkRow(null, { internal: true, noFocus: true });
      const tr = tbody.lastElementChild;
      const inp = tr?.querySelector('.remark-row-input');
      if (inp) inp.value = row.text || '';
      return;
    }
    const cells = row.cells || [];
    addRow();
    const tr = tbody.lastElementChild;
    _applyCells(tr, cells);
    _applySrcDone(tr, row);   // 類似案件からのインポート：引用元で入力完了が押されていた日時・ユーザー（入力完了マーク自体は付けない）
    _applyImp(tr, row);       // 取り込み機能で入れた行の目印
    regularTrs.push(tr);
    parentTr = tr;
  });
  _afterRestoreRows(regularTrs, {});
  if (typeof calcLiveUpdate === 'function') calcLiveUpdate();
  return data.rows.length;
};

// ---------- 物量計算結果を見積テーブルに反映 ----------
// key: 'rt' → 単位 RT の行、'cw' → 単位 KG の行、'cbm' → 単位 M3/CBM の行、'pcs' → 単位 個・PCS・PKG などの行
window.reflectToQuote = function(key) {
  const m = _lastCargoMetrics;
  if (!m || (m.rt === 0 && m.cw === 0 && m.cbm === 0 && !(m.qty > 0))) {
    if (typeof quoteShowToast === 'function') quoteShowToast('先に物量情報を入力してください', 'warn');
    return;
  }
  const round3 = v => String(Math.round(v * 1000) / 1000);
  const config = {
    // kinds：単位の表記ゆれ（R/T・RT・W/M・C/W・m³ など）は quoteUnitKind() で同じ単位として判定する
    rt:  { value: m.rt > 0 ? Math.max(m.rt, 1) : m.rt, label: 'R/T',  fmt: round3,  units: ['RT', 'R/T', 'W/M'],        kinds: ['rt'] },
    cw:  { value: m.cw,  label: 'CW',   fmt: String,   units: ['KG', 'CW', 'C/W'],                          kinds: ['cw', 'kg'] },
    cbm: { value: m.cbm, label: 'CBM',  fmt: round3,  units: ['M3', 'CBM', 'M³'],                          kinds: ['cbm'] },
    // 個数：荷姿・貨物明細の合計の個数を、単位が 個・PCS・PKG・CTN・CASE・箱 などの行へ（2026-11）
    pcs: { value: m.qty, label: '個数', fmt: String,  units: ['個', 'PCS', 'PKG', 'CTN', 'CASE'],          kinds: ['pcs'] },
  };
  const cfg = config[key];
  if (!cfg || !cfg.value) {
    if (typeof quoteShowToast === 'function') quoteShowToast('反映する値がありません', 'warn');
    return;
  }
  const displayVal  = cfg.fmt(cfg.value);
  const targetsUpper = cfg.units.map(u => u.toUpperCase());
  let count = 0;
  document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(tr => {
    const id = tr.id.replace('row-', '');
    const unEl = document.getElementById('un-' + id);
    if (!unEl) return;
    const _uv = (unEl.value || '').trim();
    const _kind = (typeof window.quoteUnitKind === 'function') ? window.quoteUnitKind(_uv) : null;
    if (!(_kind ? cfg.kinds.includes(_kind) : targetsUpper.includes(_uv.toUpperCase()))) return;
    const pqEl = document.getElementById('pq-' + id);
    if (pqEl) {
      pqEl.value = displayVal;
      // input イベント経由で onPay を呼ぶ（物量パターンへの数量紐付け記録も兼ねる。row.js 参照）
      pqEl.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      const bqEl = document.getElementById('bq-' + id);
      if (bqEl) bqEl.value = displayVal;
    }
    count++;
  });
  if (typeof quoteShowToast === 'function') {
    if (count === 0)
      quoteShowToast('単位「' + cfg.units.join(' / ') + '」の行が見つかりませんでした', 'warn', 3000);
    else {
      if (typeof calcLiveUpdate === 'function') calcLiveUpdate();
      quoteShowToast(cfg.label + ' (' + displayVal + ') を ' + count + ' 行に反映しました', 'success', 3000);
    }
  }
};
