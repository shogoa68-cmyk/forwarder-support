// ========== 👷 サブコン別 行挿入（案件蓄積から自動生成） ==========
//
// quote_presets の各案件 data.rows から、サブコン（cells[2]=sv）ごとに費用行を集計し、
// 「行を挿入」モーダルの『サブコン別』タブに表示する。保存不要・直近案件が自動で最新。
//   - 単価は直近案件の値、平均単価も併記
//   - 挿入は ui.js の _insertPatternRows() を共通利用（挿入位置セレクトを尊重）
//
(function () {
  'use strict';

  // ROW_CELL_FIELDS と同じ並び（cells[0]=選択, cells[1..]=以下）
  // ['cat','sv','tx','nm','pq','un','bq','pc','bc','pp','bp','cd','mk','nt']
  const CI = { cat:1, sv:2, tx:3, nm:4, pq:5, un:6, bq:7, pc:8, bc:9, pp:10, bp:11, cd:12, mk:13, nt:14, vf:16, vt:17, pt:19 };
  const ROLE = {
    'domestic':'国内作業', 'export-local':'輸出ローカル', 'ocean':'海上', 'air':'航空',
    'surcharge':'サーチャージ', 'import-local':'輸入ローカル', 'overseas':'海外作業',
    'customs-export':'通関(輸出)', 'customs-import':'通関(輸入)', 'insurance':'保険',
    'other':'その他',
    // 廃止したカテゴリ（過去案件に残っている値）は「その他」として表示
    'domestic-transport':'その他', 'warehouse':'その他', 'packing-cost':'その他',
  };
  const CAT_CLASS = {
    'domestic':'cat-domestic', 'export-local':'cat-export-local', 'ocean':'cat-ocean', 'air':'cat-air',
    'surcharge':'cat-surcharge', 'import-local':'cat-import-local', 'overseas':'cat-overseas',
    'customs-export':'cat-customs-export', 'customs-import':'cat-customs-import', 'insurance':'cat-insurance',
    'other':'cat-other',
    'domestic-transport':'cat-other', 'warehouse':'cat-other', 'packing-cost':'cat-other',
  };

  let _subcons   = [];   // モーダル用（全件集計）
  let _siSubcons = [];   // 右カラムパネル用（現案件条件 or 全件、_siShowAll に応じて切替）
  let _siCatSel  = new Set();   // 右カラム：カテゴリチップの選択状態（空 = 全カテゴリ）
  let _siSvSel   = new Set();   // 右カラム：サブコン名チップの選択状態（空 = 全サブコン・複数選択可）
  let _siSvExpanded  = false;   // サブコン名チップの折りたたみ状態（false = 使用件数上位のみ表示）
  let _siSvChipList  = [];      // 直近描画したサブコン名チップの並び（会社名を onclick 属性へ直接埋め込むと
                                 // クォート等を含む名前で壊れるため、クリックはインデックス経由で参照する）
  let _siTagSel      = new Set();   // 右カラム：案件タグチップの選択状態（空 = 全タグ・複数選択可）
  let _siTagExpanded = false;       // タグチップの折りたたみ状態（false = 使用件数上位のみ表示）
  let _siTagChipList = [];          // 直近描画したタグチップの並び（クリックはインデックス経由）
  // 「入力中のサブコン」で絞り込む（明細テーブルのサブコン見出しの［🕘 過去の明細］・入力中の行に合わせる）。
  // 名前は表記ゆれ・別名を代表名にそろえて照合する（_svKey）。
  let _siFocus  = '';                // 絞り込み中のサブコン名（空＝絞り込まない）
  let _siFollow = (function () { try { return localStorage.getItem('siFollow_v1') !== '0'; } catch (e) { return true; } })();
  let _siShowAll = false;       // 右カラム：ON=全過去案件、OFF=現案件のサブコン/条件に合致するもののみ
  let _siRawPresets = null;     // 直近取得した全プリセット（トグル切替時に再取得しないためのキャッシュ）

  // ---------- 検索ヘルパー（スペース区切り AND・複数フィールド横断） ----------
  function _terms(q) {
    return String(q || '').trim().toLowerCase().split(/[\s　]+/).filter(Boolean);
  }
  function _itemMatches(it, terms) {
    if (!terms.length) return true;
    const hay = [it.name, it.un, it.cat, ROLE[it.cat] || '', it.pt].join(' ').toLowerCase();
    return terms.every(t => hay.includes(t));
  }
  function _scMatches(sc, terms) {
    if (!terms.length) return true;
    const nm = sc.name.toLowerCase();
    return terms.every(t => nm.includes(t)) || sc.items.some(it => _itemMatches(it, terms));
  }

  // サブコン名の照合キー（別名・表記ゆれは代表名にそろえ、空白・大文字小文字・全角半角を無視）
  function _svKey(n) {
    let v = String(n == null ? '' : n).trim();
    if (!v) return '';
    if (typeof window.nameCanon === 'function') { try { v = window.nameCanon('sv', v) || v; } catch (e) {} }
    try { v = v.normalize('NFKC'); } catch (e) {}
    return v.toLowerCase().replace(/[\s　]+/g, '');
  }
  // 会社名の検索に使う文字（名前・代表名・別名・ふりがな・英語名）。「SEA」で「株式会社シーブリッジ」に当たるように
  const _svHayCache = new Map();
  function _svHay(name) {
    if (_svHayCache.has(name)) return _svHayCache.get(name);
    const parts = [name];
    try {
      const vs = typeof window.nameVariants === 'function' ? window.nameVariants('sv', name) : [];
      vs.forEach(v => parts.push(v));
      const canon = typeof window.nameCanon === 'function' ? window.nameCanon('sv', name) : name;
      const md = typeof window.mdGetCanon === 'function' ? window.mdGetCanon('sv', canon) : (typeof window.mdGet === 'function' ? window.mdGet('sv', canon) : null);
      const d = (md && md.details) || {};
      if (d.furigana) parts.push(d.furigana);
      if (d.enName) parts.push(d.enName);
    } catch (e) {}
    let hay = parts.join(' ');
    try { hay = hay.normalize('NFKC'); } catch (e) {}
    hay = hay.toLowerCase();
    // カタカナもひらがなで当たるように（ふりがなはひらがな・入力はカタカナのことがある）
    hay += ' ' + hay.replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
    _svHayCache.set(name, hay);
    return hay;
  }
  function _svNameHit(name, terms) {
    if (!terms.length) return false;
    const hay = _svHay(name);
    return terms.every(t => { let x = t; try { x = x.normalize('NFKC'); } catch (e) {} return hay.includes(x.toLowerCase()); });
  }

  function _db()   { return (window.quoteCloudClient && window.quoteCloudClient()) || window.SupabaseClient || null; }
  function _user() { const u = window.quoteCloudUser && window.quoteCloudUser(); return u ? (u.email||null) : null; }
  function _esc(s) { return String(s==null?'':s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function _num(v) { const n = parseFloat(String(v==null?'':v).replace(/[, ]/g,'')); return isFinite(n) ? n : null; }
  // 金額表示：行の実通貨を反映（JPY は ¥・整数、非JPY は通貨コード併記＋小数2桁まで）
  function _money(n, ccy) {
    if (n == null) return '—';
    const cur = (ccy || 'JPY').trim() || 'JPY';
    return cur === 'JPY'
      ? '¥' + Math.round(n).toLocaleString('ja-JP')
      : cur + ' ' + n.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
  }

  // 案件メタ（参照元サマリー用）。pol/pod は列優先・無ければ data.fields から補完
  function _presetMetaOf(p) {
    const f = (p.data && p.data.fields) || {};
    let pol = (p.pol || '').trim() || (f['z2Pol'] || '').trim();
    let pod = (p.pod || '').trim() || (f['z2Pod'] || '').trim();
    if (!pol && !pod) {
      try {
        const rts = JSON.parse(f['z2-routes-data'] || '[]');
        if (Array.isArray(rts) && rts.length) {
          pol = rts.map(r => r.pol).filter(Boolean).join(', ');
          pod = rts.map(r => r.pod).filter(Boolean).join(', ');
        }
      } catch (e) {}
    }
    return {
      id:       p.id,
      name:     (p.name || '（無題）'),
      customer: (p.customer || '').trim() || (f['qf-customer'] || '').trim(),
      person:   (p.person   || '').trim() || (f['qf-person']   || '').trim(),
      status:   (p.status   || '').trim() || (f['qf-status']   || '').trim(),
      mode:     (p.transport_mode || '').trim() || (f['cond-mode'] || '').trim(),
      route:    [pol, pod].filter(Boolean).join(' → '),
      ts:       p.updated_at ? new Date(p.updated_at).getTime() : 0,
      tags:     Array.isArray(p.tags) ? p.tags : [],
    };
  }

  // ---------- 集計 ----------
  function _aggregate(presets) {
    const scMap = {};   // name -> { name, lastUsed, sources:{id->meta+count}, items:{key->{...}} }
    presets.forEach(p => {
      const rows = (p.data && p.data.rows) || [];
      const ts = p.updated_at ? new Date(p.updated_at).getTime() : 0;
      const meta = _presetMetaOf(p);
      rows.forEach(r => {
        if (!r || r._type !== 'data' || !Array.isArray(r.cells)) return;
        const sv = (r.cells[CI.sv] || '').trim();
        if (!sv) return;
        const cat = (r.cells[CI.cat] || '').trim();
        const nm  = (r.cells[CI.nm] || '').trim();
        if (!nm) return;
        if (!scMap[sv]) scMap[sv] = { name: sv, lastUsed: 0, sources: {}, items: {} };
        const sc = scMap[sv];
        sc.lastUsed = Math.max(sc.lastUsed, ts);
        // 参照元案件（このサブコンの費用行を持つ案件）＋寄与項目数を記録
        if (!sc.sources[p.id]) sc.sources[p.id] = Object.assign({ count: 0 }, meta);
        sc.sources[p.id].count++;
        // 通貨・単位もキーに含める（同一品名でも異なる航路/単位を分離）
        const pcKey = (r.cells[CI.pc] || 'JPY').trim() || 'JPY';
        const unKey = (r.cells[CI.un] || '').trim();
        const normMap = typeof window.uaGetNormalizeMap === 'function' ? window.uaGetNormalizeMap() : {};
        const normalizedUn = normMap[unKey] || unKey;
        const key = cat + '||' + nm + '||' + pcKey + '||' + normalizedUn;
        const pp = _num(r.cells[CI.pp]);
        const route = [p.pol || '', p.pod || ''].filter(Boolean).join('→');
        if (!sc.items[key]) {
          sc.items[key] = {
            cat, name: nm, role: ROLE[cat] || '',
            un: (r.cells[CI.un]||''), pc: (r.cells[CI.pc]||'JPY'), bc: (r.cells[CI.bc]||'JPY'),
            ppSum: 0, ppCount: 0, lastPp: null, lastBp: (r.cells[CI.bp]||''),
            lastPt: (r.cells[CI.pt]||'').trim(),
            lastVf: (r.cells[CI.vf]||'').trim(), lastVt: (r.cells[CI.vt]||'').trim(),
            lastUsed: 0,
            latest: r.cells,
            history: [],
            srcMap: {},   // この明細を使用した案件（preset id → メタ＋その時の仕入単価）
          };
        }
        const it = sc.items[key];
        if (pp != null) { it.ppSum += pp; it.ppCount++; }
        if (ts >= it.lastUsed) { it.lastUsed = ts; it.lastPp = pp; it.lastBp = (r.cells[CI.bp]||''); it.lastPt = (r.cells[CI.pt]||'').trim(); it.lastVf = (r.cells[CI.vf]||'').trim(); it.lastVt = (r.cells[CI.vt]||'').trim(); it.latest = r.cells; }
        it.history.push({ ts, pp, bp: _num(r.cells[CI.bp]), route });
        it.srcMap[p.id] = { id: p.id, name: meta.name, customer: meta.customer, status: meta.status,
                           route: meta.route, ts, pp, pc: pcKey, tags: meta.tags };
      });
    });
    // 配列化
    return Object.values(scMap).map(sc => ({
      name: sc.name,
      lastUsed: sc.lastUsed,
      uses: Object.keys(sc.sources).length,
      sources: Object.values(sc.sources).sort((a, b) => b.ts - a.ts),
      items: Object.values(sc.items)
        .map(it => {
          // この明細を使っていたどれかの案件が持つタグの和集合（重複除去）。
          // 明細1件は複数の過去案件から集計されるため、タグ絞り込みは
          // 「関与した案件のいずれかが該当タグを持てば表示」という考え方にする。
          const tagSet = new Set();
          Object.values(it.srcMap).forEach(s => (s.tags || []).forEach(t => tagSet.add(t)));
          return {
            cat: it.cat, name: it.name, role: it.role, un: it.un, pc: it.pc, bc: it.bc,
            pp: it.lastPp, bp: it.lastBp || '', pt: it.lastPt || '',
            vf: it.lastVf || '', vt: it.lastVt || '',
            srcs: Object.values(it.srcMap).sort((a, b) => b.ts - a.ts),
            tags: Array.from(tagSet),
            avgPp: it.ppCount ? (it.ppSum / it.ppCount) : null,
            lastUsed: it.lastUsed, cells: it.latest,
            history: it.history.sort((a, b) => a.ts - b.ts),
          };
        })
        .sort((a, b) => b.lastUsed - a.lastUsed),
    })).sort((a, b) => b.lastUsed - a.lastUsed);
  }

  // ---------- 取得 ----------
  // tags 列（タグ絞り込み用）込みで取得し、列が未マイグレーションの環境では
  // 落ちずに tags 無しへフォールバックする。
  // 全案件の本体（data）つきの取得は通信量が大きいので、5 分間は同じ結果を使い回す
  // （パネルを開き直すたびに全件を取り直していた＝Free プランの転送量が超過した原因の 1 つ）。
  // 他の人が直前に保存した案件は、最大 5 分遅れて反映される。
  const _ALL_PRESETS_TTL = 5 * 60 * 1000;
  let _allPresetsCache = null;   // { at, uid, res }
  async function _fetchAllPresets(db) {
    const uid = _user() || '';   // _user() はメールアドレス（ログインの人が変わったら使い回さない）
    if (_allPresetsCache && _allPresetsCache.uid === uid && Date.now() - _allPresetsCache.at < _ALL_PRESETS_TTL) {
      return _allPresetsCache.res;
    }
    // 本体は見積一覧と同じ使い回し（端末に覚えた一覧）から出し、変わった案件だけ取る（cloud.js・2026-12 通信量を減らす）
    let res = typeof window.cloudAllPresetsWithData === 'function' ? await window.cloudAllPresetsWithData() : null;
    if (!res || res.error) {
      const BASE = 'id,name,customer,person,status,transport_mode,pol,pod,data,updated_at';
      res = await db.from('quote_presets').select(BASE + ',tags');
      if (res.error) res = await db.from('quote_presets').select(BASE);
    }
    if (!res.error) _allPresetsCache = { at: Date.now(), uid, res };
    return res;
  }

  async function loadSubconModules() {
    const wrap = document.getElementById('subconListWrap');
    const db = _db();
    if (!db || !_user()) {
      _subcons = [];
      if (wrap) wrap.innerHTML = '<div class="preset-empty">☁️ ログインするとチームの案件からサブコン別の費用行を利用できます</div>';
      return;
    }
    if (wrap) wrap.innerHTML = '<div class="preset-empty">読み込み中…</div>';
    const { data, error } = await _fetchAllPresets(db);
    if (error) { if (wrap) wrap.innerHTML = '<div class="preset-empty">⚠️ 読み込みエラー：' + _esc(error.message) + '</div>'; return; }
    _subcons = _aggregate(data || []);
    renderSubconList();
  }

  // ---------- 描画 ----------
  function _fmtDate(ts) {
    if (!ts) return '—';
    return new Date(ts).toLocaleDateString('ja-JP', { year:'numeric', month:'2-digit', day:'2-digit' });
  }
  // 適用期間バッジ（サーチャージ等の vf/vt）。期限切れは赤系で明示
  function _periodBadge(it) {
    const vf = (it.vf || '').trim(), vt = (it.vt || '').trim();
    if (!vf && !vt) return '';
    const f = s => s ? s.replace(/-/g, '/').replace(/^20/, '') : '';
    const range = f(vf) + '〜' + f(vt);
    const today = new Date().toISOString().slice(0, 10);
    const expired = !!vt && vt < today;
    return '<span class="rp-sc-period' + (expired ? ' is-expired' : '') +
      '" title="適用期間' + (expired ? '（期限切れ・単価は参考値）' : '') + '">📅 ' + _esc(range) +
      (expired ? '<b class="rp-sc-period-exp">期限切れ</b>' : '') + '</span>';
  }

  // 明細ごとの「使用元案件」バッジ（📂N）。mode: 'panel'（右カラム）| 'modal'（行を挿入モーダル）
  function _srcBadge(mode, si, ii, it) {
    const n = (it.srcs || []).length;
    if (!n) return '';
    return '<button type="button" class="rp-sc-src-btn" ' +
      'onclick="siItemSrcPop(\'' + mode + '\',' + si + ',' + ii + ', event)" ' +
      'title="この明細を使用した過去案件（' + n + '件）を表示" aria-label="この明細を使った案件 ' + n + '件">' +
      (mode === 'panel' ? '📂 使った案件 ' + n + '件' : '📂' + n) + '</button>';
  }

  // 使用元案件ポップアップ（クリックで案件プレビューを開く）
  function siItemSrcPop(mode, si, ii, ev) {
    ev.preventDefault();
    ev.stopPropagation();
    document.getElementById('siSrcPop')?.remove();
    let it = null;
    if (mode === 'modal') {
      const sc = _filteredAt(si);
      if (sc) it = sc.items[ii];
    } else {
      const sc = _siFilteredList()[si];
      if (sc) it = sc.items.find(x => x._ii === ii);
    }
    if (!it || !(it.srcs || []).length) return;
    const pop = document.createElement('div');
    pop.id = 'siSrcPop';
    pop.className = 'si-src-pop';
    const title = document.createElement('div');
    title.className = 'si-src-pop-title';
    title.textContent = '📂 「' + it.name + '」を使用した案件（' + it.srcs.length + '件・クリックでプレビュー）';
    pop.appendChild(title);
    it.srcs.forEach(s => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'si-src-pop-item';
      const nm = document.createElement('span');
      nm.className = 'si-src-pop-nm';
      nm.textContent = s.name || '（無題）';
      const meta = document.createElement('span');
      meta.className = 'si-src-pop-meta';
      meta.textContent = [
        s.status || '',
        s.customer ? '👤 ' + s.customer : '',
        s.route ? '📍 ' + s.route : '',
        '🕒 ' + _fmtDate(s.ts),
        s.pp != null ? '仕入 ' + _money(s.pp, s.pc) : '',
      ].filter(Boolean).join('・');
      b.appendChild(nm);
      b.appendChild(meta);
      b.addEventListener('click', function() {
        pop.remove();
        if (typeof window.cloudPreviewPreset === 'function') window.cloudPreviewPreset(s.id);
      });
      pop.appendChild(b);
    });
    (document.getElementById('tab-quote-make') || document.body).appendChild(pop);
    const r = ev.currentTarget.getBoundingClientRect();
    pop.style.top  = Math.max(8, Math.min(r.bottom + 4, window.innerHeight - pop.offsetHeight - 8)) + 'px';
    pop.style.left = Math.max(8, Math.min(r.left - 200, window.innerWidth - pop.offsetWidth - 8)) + 'px';
    const closer = function(e2) {
      if (!pop.isConnected) { document.removeEventListener('mousedown', closer); return; }
      if (!pop.contains(e2.target)) { pop.remove(); document.removeEventListener('mousedown', closer); }
    };
    setTimeout(function() { document.addEventListener('mousedown', closer); }, 0);
  }

  function _icon(sc) {
    // 代表カテゴリのアイコン
    const cats = sc.items.map(i => i.cat);
    if (cats.includes('customs-export') || cats.includes('customs-import')) return '🛃';
    if (cats.includes('overseas')) return '🌏';
    if (cats.includes('ocean')) return '🚢';
    if (cats.includes('air')) return '✈️';
    return '🚚';
  }

  function renderSubconList(filter) {
    const wrap = document.getElementById('subconListWrap');
    if (!wrap) return;
    let list = _subcons;
    const terms = _terms(filter);
    if (terms.length) list = list.filter(sc => _scMatches(sc, terms));
    if (!list.length) {
      wrap.innerHTML = '<div class="preset-empty">' + (terms.length ? '該当するサブコンがありません' :
        'サブコン情報のある案件がまだありません<br><small style="color:#bbb;">明細の「サブコン」欄に会社名を入れて案件を保存すると、ここに自動で集約されます</small>') + '</div>';
      return;
    }
    wrap.innerHTML = list.map((sc, si) => {
      const rows = sc.items.map((it, ii) => {
        const priceMain = it.pp != null ? _money(it.pp, it.pc) : '—';
        const unit = it.un ? '<small class="rp-sc-unit"> /' + _esc(it.un) + '</small>' : '';
        const avg = (it.avgPp != null && it.ppCount !== 1)
          ? '<span class="rp-sc-avg">平均 ' + _money(it.avgPp, it.pc) + '</span>' : '';
        const ptBadge = it.pt ? '<span class="rp-sc-pt">' + _esc(it.pt) + '</span>' : '';
        return '<label class="rp-sc-item">' +
            '<input type="checkbox" class="rp-sc-chk" data-si="' + si + '" data-ii="' + ii + '" checked>' +
            '<span class="rp-cat ' + (CAT_CLASS[it.cat]||'cat-other') + '">' + _esc(ROLE[it.cat]||it.cat||'—') + '</span>' +
            '<span class="rp-sc-nm-wrap"><span class="rp-sc-itemname">' + _esc(it.name) + '</span>' + ptBadge + _periodBadge(it) + _srcBadge('modal', si, ii, it) + '</span>' +
            '<span class="rp-sc-price">' + priceMain + unit + avg + '</span>' +
          '</label>';
      }).join('');
      // 参照元案件サマリー（クリックで該当案件をプレビュー＝上に重なって開く）
      const srcList = (sc.sources || []).map(s => {
        const bits = [
          s.status ? '<span class="rp-src-status">' + _esc(s.status) + '</span>' : '',
          s.customer ? '👤 ' + _esc(s.customer) : '',
          s.mode ? _esc(s.mode) : '',
          s.route ? '📍 ' + _esc(s.route) : '',
          '🕒 ' + _fmtDate(s.ts),
          s.count + '項目',
        ].filter(Boolean).join('・');
        return '<button type="button" class="rp-src-item" title="この案件をプレビュー" ' +
            'onclick="cloudPreviewPreset(\'' + _esc(s.id) + '\')">' +
            '<span class="rp-src-name">' + _esc(s.name) + '</span>' +
            '<span class="rp-src-meta">' + bits + '</span>' +
          '</button>';
      }).join('');
      const srcSection = srcList
        ? '<details class="rp-sc-src"><summary>📋 参照元 ' + (sc.sources.length) +
            '案件（クリックで案件を開く）</summary><div class="rp-src-list">' + srcList + '</div></details>'
        : '';
      return '<div class="rp-sc-card" data-si="' + si + '">' +
        '<div class="rp-sc-head">' +
          '<span class="rp-sc-av">' + _icon(sc) + '</span>' +
          '<div class="rp-sc-main"><div class="rp-sc-name">' + _esc(sc.name) + '</div>' +
            '<div class="rp-sc-meta"><span>🕒 最終 ' + _fmtDate(sc.lastUsed) + '</span><span>使用 ' + sc.uses + '案件</span><span>' + sc.items.length + '項目</span></div>' +
          '</div>' +
          '<span class="rp-sc-auto">自動生成</span>' +
        '</div>' +
        '<div class="rp-sc-body">' + rows + '</div>' +
        srcSection +
        '<div class="rp-sc-foot">' +
          '<button class="btn-preset-load" onclick="subconInsert(' + si + ')">＋ 選択行を挿入</button>' +
          '<span class="rp-sc-selnote" id="subconSelNote-' + si + '"></span>' +
        '</div>' +
      '</div>';
    }).join('');
    list.forEach((_, si) => _updateSelNote(si));
  }

  function _updateSelNote(si) {
    const note = document.getElementById('subconSelNote-' + si);
    if (!note) return;
    const total = document.querySelectorAll('.rp-sc-chk[data-si="' + si + '"]').length;
    const sel   = document.querySelectorAll('.rp-sc-chk[data-si="' + si + '"]:checked').length;
    note.textContent = sel + '/' + total + '行を選択中・直近案件の単価を反映';
  }

  // cells 配列 → _insertPatternRows が使う名前付き行データへ変換
  function _cellsToRow(cells) {
    const g = i => cells[i];
    return {
      _type: 'data',
      cat:  g(CI.cat) || '',
      sv:   g(CI.sv)  || '',
      taxed: g(CI.tx) === true || g(CI.tx) === 'on',
      name: g(CI.nm) || '',
      pq:   g(CI.pq) || '',
      un:   g(CI.un) || '',
      bq:   g(CI.bq) || '',
      pc:   g(CI.pc) || 'JPY',
      bc:   g(CI.bc) || 'JPY',
      pp:   g(CI.pp) || '',
      bp:   g(CI.bp) || '',
      mk:   g(CI.mk) || '',
      note: g(CI.nt) || '',
      pt:   g(CI.pt) || '',
      vf:   g(CI.vf) || '',
      vt:   g(CI.vt) || '',
    };
  }

  // it（_aggregate済みアイテム）から行データを生成。cells より it の確定プロパティを優先し
  // cells のみで補完する。単位などが cells に入っていない場合のフォールバック。
  function _rowFromItem(it, svName) {
    const row = _cellsToRow(it.cells || []);
    if (!row.un  && it.un)  row.un  = it.un;
    if (!row.cat && it.cat) row.cat = it.cat;
    if (!row.name && it.name) row.name = it.name;
    if (svName) row.sv = svName;
    return row;
  }

  function subconInsert(si) {
    const sc = _filteredAt(si);
    if (!sc) return;
    const checks = document.querySelectorAll('.rp-sc-chk[data-si="' + si + '"]:checked');
    if (!checks.length) { if (window.quoteShowToast) quoteShowToast('⚠️ 挿入する行にチェックを入れてください', 'warn'); return; }
    const rows = [];
    checks.forEach(chk => {
      const ii = parseInt(chk.dataset.ii, 10);
      const it = sc.items[ii];
      if (it && it.cells) rows.push(_cellsToRow(it.cells));
    });
    if (!rows.length) return;
    let posLabel = '末尾';
    if (typeof window._insertPatternRows === 'function') posLabel = window._insertPatternRows(rows) || posLabel;
    if (typeof window.closeRowPatternMgr === 'function') window.closeRowPatternMgr();
    if (window.quoteShowToast) quoteShowToast('📂 「' + sc.name + '」から ' + rows.length + ' 行を' + posLabel + 'に挿入しました', 'success');
  }

  // 現在のフィルタ適用後リストの si 番目（描画時と同じ条件・同じ順序）
  function _filteredAt(si) {
    const terms = _terms(document.getElementById('subconSearchInput')?.value || '');
    let list = _subcons;
    if (terms.length) list = list.filter(sc => _scMatches(sc, terms));
    return list[si];
  }

  function subconFilter() {
    renderSubconList(document.getElementById('subconSearchInput')?.value || '');
  }

  // タブ切り替え（行を挿入モーダル）
  function switchRowInsertTab(tab) {
    const isPat = tab !== 'subcon';
    document.getElementById('rpTabPattern')?.classList.toggle('is-active', isPat);
    document.getElementById('rpTabSubcon')?.classList.toggle('is-active', !isPat);
    const pPat = document.getElementById('rpPanePattern');
    const pSub = document.getElementById('rpPaneSubcon');
    if (pPat) pPat.hidden = !isPat;
    if (pSub) pSub.hidden = isPat;
    if (!isPat) loadSubconModules();
  }

  // モーダル側チェック変更
  document.addEventListener('change', function (e) {
    if (e.target && e.target.classList && e.target.classList.contains('rp-sc-chk') && !e.target.classList.contains('si-chk')) {
      _updateSelNote(parseInt(e.target.dataset.si, 10));
    }
  });

  // ========== 右カラム（コンパクト）レンダー ==========

  // 検索語＋カテゴリチップ適用後のリスト。items は該当行のみに絞り、_ii に元 index を保持
  // （サブコン名自体がヒットした場合はそのサブコンの全行を表示。カテゴリチップは常に適用）
  function _siFilteredList() {
    const terms = _terms(document.getElementById('siSubconSearch')?.value || '');
    const out = [];
    const fk = _siFocus ? _svKey(_siFocus) : '';
    _siSubcons.forEach(sc => {
      if (fk && _svKey(sc.name) !== fk) return;
      if (_siSvSel.size && !_siSvSel.has(sc.name)) return;
      // サブコン名チップで明示的に選んだ会社は「会社名がヒットした」のと同じ扱いにする。
      // 検索欄にカタカナ会社名とは一致しない文字（ローマ字表記など）が残ったままだと、
      // せっかくチップで選んだ会社の明細（＝料金）まで全滅してしまうため。
      const svPicked = _siSvSel.has(sc.name);
      const nameHit = svPicked || _svNameHit(sc.name, terms);
      let items = sc.items.map((it, ii) => Object.assign({ _ii: ii }, it));
      if (_siCatSel.size) items = items.filter(it => _siCatSel.has(it.cat || ''));
      // タグ絞り込み：明細1件は複数の過去案件から集計されるため、選択したタグの
      // いずれか1つでも関与案件が持っていれば表示する（it.tags は和集合を事前計算済み）
      if (_siTagSel.size) items = items.filter(it => (it.tags || []).some(t => _siTagSel.has(t)));
      if (terms.length && !nameHit) items = items.filter(it => _itemMatches(it, terms));
      if (!items.length) return;
      out.push(Object.assign({}, sc, { items, _total: sc.items.length }));
    });
    return out;
  }

  // カテゴリ絞り込みチップ（全サブコンの費用行に存在するカテゴリ＋件数）
  function renderSiCatChips() {
    const box = document.getElementById('siCatChips');
    if (!box) return;
    const counts = {};
    _siSubcons.forEach(sc => sc.items.forEach(it => {
      const k = it.cat || '';
      counts[k] = (counts[k] || 0) + 1;
    }));
    const keys = Object.keys(ROLE).filter(k => counts[k]);
    if (counts['']) keys.push('');
    if (!keys.length) { box.innerHTML = ''; return; }
    box.innerHTML = keys.map(k => {
      const on = _siCatSel.has(k);
      const label = k ? (ROLE[k] || k) : '区分なし';
      return '<button type="button" class="si-cat-chip rp-cat ' + (CAT_CLASS[k] || 'cat-other') + (on ? ' is-on' : '') + '" ' +
        'onclick="siToggleCatChip(\'' + _esc(k) + '\')" title="このカテゴリで絞り込み（複数選択可）">' +
        _esc(label) + '<small>' + counts[k] + '</small></button>';
    }).join('') + (_siCatSel.size
      ? '<button type="button" class="si-cat-chip si-cat-clear" onclick="siClearCatChips()" title="カテゴリ絞り込みを解除">✕ 解除</button>'
      : '');
  }
  function siToggleCatChip(k) {
    if (_siCatSel.has(k)) _siCatSel.delete(k); else _siCatSel.add(k);
    renderSubconSidePanel();
  }
  function siClearCatChips() {
    _siCatSel.clear();
    renderSubconSidePanel();
  }

  // サブコン名絞り込みチップ（使用件数の多い順・上位のみ＋「もっと見る」で全社展開）。
  // 「もっと見る」で全社展開すると数十社分のチップが並び、末尾の「折りたたむ」
  // まで毎回スクロールしないと戻せなくなる（＝抜け出せなくなる）ため、
  //   ① 検索欄（#siSubconSearch）の文字列でチップ自体も絞り込む
  //   ② 展開中は「折りたたむ」ボタンを先頭にも出す（末尾は従来通り残す）
  // の2本立てで対処する。
  const SI_SV_CHIP_TOP_N = 12;
  function renderSiSvChips() {
    const box = document.getElementById('siSvChips');
    if (!box) return;
    let counts = _siSubcons.map(sc => ({ name: sc.name, count: sc.items.length }));
    counts.sort((a, b) => b.count - a.count);
    const terms = _terms(document.getElementById('siSubconSearch')?.value || '');
    if (terms.length) counts = counts.filter(c => _svNameHit(c.name, terms));
    _siSvChipList = counts;
    if (!counts.length) {
      box.innerHTML = terms.length ? '<span class="si-sv-chip-empty">該当する会社がありません</span>' : '';
      return;
    }
    // 検索中は「上位N件だけ」に絞る意味が無いので全件表示する
    const shown = (terms.length || _siSvExpanded) ? counts : counts.slice(0, SI_SV_CHIP_TOP_N);
    const remaining = counts.length - shown.length;
    const canCollapse = !terms.length && _siSvExpanded && counts.length > SI_SV_CHIP_TOP_N;
    const collapseBtn = '<button type="button" class="si-sv-chip si-sv-more" onclick="siToggleSvChipsExpand()">▲ 折りたたむ</button>';
    box.innerHTML = (canCollapse ? collapseBtn : '')
    + shown.map((c, i) => {
      const on = _siSvSel.has(c.name);
      return '<button type="button" class="si-sv-chip' + (on ? ' is-on' : '') + '" ' +
        'onclick="siToggleSvChip(' + i + ')" title="このサブコンで絞り込み（複数選択可）">' +
        _esc(c.name) + '<small>' + c.count + '</small></button>';
    }).join('')
    + (remaining > 0
        ? '<button type="button" class="si-sv-chip si-sv-more" onclick="siToggleSvChipsExpand()">▼ もっと見る（+' + remaining + '社）</button>'
        : (canCollapse ? collapseBtn : ''))
    + (_siSvSel.size
        ? '<button type="button" class="si-sv-chip si-sv-clear" onclick="siClearSvChips()" title="サブコン絞り込みを解除">✕ 解除</button>'
        : '');
  }
  function siToggleSvChip(idx) {
    const c = _siSvChipList[idx];
    if (!c) return;
    if (_siSvSel.has(c.name)) _siSvSel.delete(c.name); else _siSvSel.add(c.name);
    renderSubconSidePanel();
  }
  function siClearSvChips() {
    _siSvSel.clear();
    renderSubconSidePanel();
  }
  function siToggleSvChipsExpand() {
    _siSvExpanded = !_siSvExpanded;
    renderSubconSidePanel();
  }

  // 案件タグ絞り込みチップ（明細ごとの関与案件タグの和集合＝it.tags で絞り込み、件数の多い順）。
  // サブコン名チップと同じ「上位N件＋もっと見る／検索欄との連動」の構成にする
  // （パターン名チップは表記のバラつきが大きく件数が爆発して重くなったため撤去した経緯があり、
  //   タグは案件作成者が手入力する少数の定型語である前提でも念のため同じ安全策を踏襲する）。
  const SI_TAG_CHIP_TOP_N = 12;
  function renderSiTagChips() {
    const box = document.getElementById('siTagChips');
    if (!box) return;
    const counts = {};
    _siSubcons.forEach(sc => sc.items.forEach(it => {
      (it.tags || []).forEach(t => { counts[t] = (counts[t] || 0) + 1; });
    }));
    let list = Object.keys(counts).map(t => ({ name: t, count: counts[t] }));
    list.sort((a, b) => b.count - a.count);
    const terms = _terms(document.getElementById('siSubconSearch')?.value || '');
    if (terms.length) list = list.filter(c => terms.every(t => c.name.toLowerCase().includes(t)));
    _siTagChipList = list;
    if (!list.length) {
      box.innerHTML = terms.length ? '<span class="si-sv-chip-empty">該当するタグがありません</span>' : '';
      return;
    }
    const shown = (terms.length || _siTagExpanded) ? list : list.slice(0, SI_TAG_CHIP_TOP_N);
    const remaining = list.length - shown.length;
    const canCollapse = !terms.length && _siTagExpanded && list.length > SI_TAG_CHIP_TOP_N;
    const collapseBtn = '<button type="button" class="si-tag-chip si-tag-more" onclick="siToggleTagChipsExpand()">▲ 折りたたむ</button>';
    box.innerHTML = (canCollapse ? collapseBtn : '')
    + shown.map((c, i) => {
      const on = _siTagSel.has(c.name);
      return '<button type="button" class="si-tag-chip' + (on ? ' is-on' : '') + '" ' +
        'onclick="siToggleTagChip(' + i + ')" title="このタグを持つ案件由来の明細で絞り込み（複数選択可）">' +
        '🏷️ ' + _esc(c.name) + '<small>' + c.count + '</small></button>';
    }).join('')
    + (remaining > 0
        ? '<button type="button" class="si-tag-chip si-tag-more" onclick="siToggleTagChipsExpand()">▼ もっと見る（+' + remaining + '件）</button>'
        : (canCollapse ? collapseBtn : ''))
    + (_siTagSel.size
        ? '<button type="button" class="si-tag-chip si-tag-clear" onclick="siClearTagChips()" title="タグ絞り込みを解除">✕ 解除</button>'
        : '');
  }
  function siToggleTagChip(idx) {
    const c = _siTagChipList[idx];
    if (!c) return;
    if (_siTagSel.has(c.name)) _siTagSel.delete(c.name); else _siTagSel.add(c.name);
    renderSubconSidePanel();
  }
  function siClearTagChips() {
    _siTagSel.clear();
    renderSubconSidePanel();
  }
  function siToggleTagChipsExpand() {
    _siTagExpanded = !_siTagExpanded;
    renderSubconSidePanel();
  }

  function renderSubconSidePanel() {
    const wrap = document.getElementById('siListWrap');
    if (!wrap) return;
    _svHayCache.clear();   // マスター（別名・ふりがな・英語名）の変更を拾うため、描くたびに作り直す
    if (_siFollow && !_siFocus && _lastSv) _siFocus = _lastSv;   // 入力中の行のサブコンに合わせる
    renderSiCatChips();
    renderSiSvChips();
    renderSiTagChips();
    _renderSiFocusBar();
    const terms = _terms(document.getElementById('siSubconSearch')?.value || '');
    const filtering = terms.length > 0 || _siCatSel.size > 0 || _siSvSel.size > 0 || _siTagSel.size > 0 || !!_siFocus;
    const list = _siFilteredList();
    if (!list.length && _siFocus) {
      wrap.innerHTML = '<div class="preset-empty">「' + _esc(_siFocus) + '」の過去の明細は見つかりませんでした' +
        '<br><small style="color:#98a2b3;">この会社の明細を入れて案件を保存すると、ここに出ます。' +
        (_siCatSel.size || _siTagSel.size || terms.length ? 'カテゴリ・タグ・検索の絞り込みも確認してください。' : '') + '</small>' +
        '<br><button type="button" class="si-focus-clear-btn" onclick="siClearFocus()">すべてのサブコンを見る</button></div>';
      if (typeof window.qrcRefresh === 'function') window.qrcRefresh();
      return;
    }
    if (!list.length) {
      wrap.innerHTML = '<div class="preset-empty">' + (filtering ? '該当する費用行がありません' :
        'サブコン情報のある案件がまだありません<br><small style="color:#bbb;">明細の「サブコン」欄に会社名を入れて案件を保存すると自動で集約されます</small>') + '</div>';
      if (typeof window.qrcRefresh === 'function') window.qrcRefresh();
      return;
    }
    const hitItems = list.reduce((s, sc) => s + sc.items.length, 0);
    const summary = filtering
      ? '<div class="si-hit-note">🔍 ' + list.length + '社・' + hitItems + '項目がヒット</div>' : '';
    wrap.innerHTML = summary + list.map((sc, si) => {
      const rows = sc.items.map(it => {
        const ppStr = it.pp != null ? _money(it.pp, it.pc) : '—';
        const bpNum = it.bp ? parseFloat(it.bp) : null;
        const bpStr = bpNum != null && isFinite(bpNum) ? _money(bpNum, it.bc || it.pc) : null;
        const priceCell = bpStr
          ? ppStr + '<span class="si-arrow">→</span>' + bpStr
          : ppStr;
        const unit = it.un ? '<small class="rp-sc-unit"> /' + _esc(it.un) + '</small>' : '';
        const ptBadgeSi = it.pt ? '<span class="rp-sc-pt">' + _esc(it.pt) + '</span>' : '';
        return '<label class="rp-sc-item" data-si="' + si + '" data-ii="' + it._ii + '">' +
            '<span class="rp-sc-grip" title="ドラッグして見積テーブルへ挿入">⠿</span>' +
            '<input type="checkbox" class="rp-sc-chk si-chk" draggable="false" data-si="' + si + '" data-ii="' + it._ii + '" checked>' +
            '<span class="rp-cat ' + (CAT_CLASS[it.cat]||'cat-other') + '">' + _esc(ROLE[it.cat]||it.cat||'—') + '</span>' +
            '<span class="rp-sc-nm-wrap"><span class="rp-sc-itemname">' + _esc(it.name) + '</span>' + ptBadgeSi + _periodBadge(it) + _srcBadge('panel', si, it._ii, it) + '</span>' +
            '<span class="rp-sc-price">' + priceCell + unit + '</span>' +
          '</label>';
      }).join('');
      const cntNote = (filtering && sc.items.length < sc._total)
        ? '<span class="si-cnt-hit">該当 ' + sc.items.length + '/' + sc._total + '項目</span>'
        : '<span>' + sc.items.length + '項目</span>';
      return '<div class="rp-sc-card" data-si="' + si + '">' +
        '<div class="rp-sc-head">' +
          '<span class="rp-sc-av">' + _icon(sc) + '</span>' +
          '<div class="rp-sc-main">' +
            '<div class="rp-sc-name">' + _esc(sc.name) + '</div>' +
            '<div class="rp-sc-meta"><span>使用 ' + sc.uses + '案件</span>' + cntNote + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="rp-sc-body">' + rows + '</div>' +
        '<div class="rp-sc-foot">' +
          '<button class="btn-preset-load" onclick="subconInsertFromPanel(' + si + ')">＋ 挿入</button>' +
          '<span class="rp-sc-selnote" id="siSelNote-' + si + '"></span>' +
        '</div>' +
      '</div>';
    }).join('');
    list.forEach((_, si) => _updateSiSelNote(si));
    if (typeof window.qrcRefresh === 'function') window.qrcRefresh();
  }

  function _updateSiSelNote(si) {
    const note = document.getElementById('siSelNote-' + si);
    if (!note) return;
    const wrap = document.getElementById('siListWrap');
    if (!wrap) return;
    const total = wrap.querySelectorAll('.rp-sc-chk[data-si="' + si + '"]').length;
    const sel   = wrap.querySelectorAll('.rp-sc-chk[data-si="' + si + '"]:checked').length;
    note.textContent = sel + '/' + total + '行選択中';
  }

  // サブコングループの末尾行の次の行（非仮想）を返す。グループが存在しなければ null（末尾挿入）
  function _svGroupAnchor(svName) {
    const tbody = document.getElementById('tableBody');
    if (!tbody) return null;
    let lastInGroup = null;
    Array.from(tbody.querySelectorAll('tr:not([data-virtual])')).forEach(tr => {
      if (tr.dataset.type) return;
      const id = (tr.id || '').replace('row-', '');
      if (!id) return;
      const sv = (document.getElementById('sv-' + id)?.value || '').trim();
      if (sv === svName) lastInGroup = tr;
    });
    if (!lastInGroup) return null;
    let next = lastInGroup.nextSibling;
    while (next && next.dataset && next.dataset.virtual) next = next.nextSibling;
    return next || null;
  }

  function subconInsertFromPanel(si) {
    const sc = _siFilteredList()[si];
    if (!sc) return;
    const wrap = document.getElementById('siListWrap');
    if (!wrap) return;
    const rows = [];
    wrap.querySelectorAll('.rp-sc-chk[data-si="' + si + '"]:checked').forEach(chk => {
      const ii = parseInt(chk.dataset.ii, 10);
      const it = sc.items.find(x => x._ii === ii);
      if (it) rows.push(_rowFromItem(it, sc.name));
    });
    if (!rows.length) return;
    // 同一サブコングループの末尾に挿入
    if (typeof window._insertPatternRowsAt === 'function') {
      const anchor = _svGroupAnchor(sc.name);
      window._insertPatternRowsAt(rows, anchor);
      if (window.quoteShowToast) quoteShowToast('📂 「' + _esc(sc.name) + '」から ' + rows.length + ' 行をサブコングループに挿入しました', 'success');
    } else {
      let posLabel = '末尾';
      if (typeof window._insertPatternRows === 'function') posLabel = window._insertPatternRows(rows) || posLabel;
      if (window.quoteShowToast) quoteShowToast('📂 「' + _esc(sc.name) + '」から ' + rows.length + ' 行を' + posLabel + 'に挿入しました', 'success');
    }
  }

  // 現在の見積に登録済みのサブコン名セットを返す（小文字・重複除去）
  function _currentSvSet() {
    const rows = typeof window.collectAllRows === 'function' ? window.collectAllRows() : [];
    return new Set(
      rows.filter(r => r._type === 'data' && (r.sv || '').trim())
          .map(r => _svKey(r.sv))
    );
  }

  // 現在の見積条件（登録サブコン優先 → フォールバック: 方向・POL/POD）でプリセットをフィルタして集計
  function _buildSiSubcons(allPresets) {
    const svSet = _currentSvSet();

    // ① 登録サブコンがある → そのサブコン名に合致する集計のみ返す
    if (svSet.size > 0) {
      const all = _aggregate(allPresets);
      return all.filter(sc => svSet.has(_svKey(sc.name)));
    }

    // ② 登録サブコンが0件 → 方向・POL/POD フィルタにフォールバック
    const cond = typeof window.getConditions === 'function' ? window.getConditions() : {};
    const dir    = (cond.direction || '').trim();
    const routes = Array.isArray(cond.routes) ? cond.routes : [];
    const polSet = routes.map(r => (r.pol || '').trim().toLowerCase()).filter(Boolean);
    const podSet = routes.map(r => (r.pod || '').trim().toLowerCase()).filter(Boolean);

    let filtered = allPresets;
    if (dir) {
      filtered = filtered.filter(p => {
        const pDir = ((p.data && p.data.fields && p.data.fields['cond-direction']) || '').trim();
        // 往復案件（輸出→輸入など）は、往路・復路どちらの方向の案件も候補にする
        const legs = dirIsRound(dir) ? dir.split('_') : [dir];
        return !pDir || pDir === dir || legs.includes(pDir) || (dirIsRound(pDir) && pDir.split('_').includes(dir));
      });
    }
    if (polSet.length || podSet.length) {
      filtered = filtered.filter(p => {
        const pPol = (p.pol || '').trim().toLowerCase();
        const pPod = (p.pod || '').trim().toLowerCase();
        if (!pPol && !pPod) return true;
        const polMatch = polSet.some(q => pPol && (pPol.includes(q) || q.includes(pPol)));
        const podMatch = podSet.some(q => pPod && (pPod.includes(q) || q.includes(pPod)));
        return polMatch || podMatch;
      });
    }
    return _aggregate(filtered);
  }

  // ========== 現案件ペイン ==========

  // タブ切替
  function siSetTab(tab) {
    document.querySelectorAll('#siPanel .si-tab').forEach(b => b.classList.toggle('is-active', b.dataset.sitab === tab));
    document.querySelectorAll('#siPanel .si-pane').forEach(p => { p.style.display = p.id === 'siPane-' + tab ? '' : 'none'; });
    if (tab === 'current') renderCurrentQuoteSubconPanel();
    if (tab === 'past' && _siRawPresets) renderSubconSidePanel();
  }

  // 現在の見積テーブルをサブコン×パターン別に集計
  function _collectCurrentQuoteBySubcon() {
    const tbody = document.getElementById('tableBody');
    if (!tbody) return [];
    const groups = [];
    const svMap = new Map();
    let currentSv = null, currentPt = null;

    Array.from(tbody.querySelectorAll('tr')).forEach(function(tr) {
      if (tr.dataset.catHeader) return;   // カテゴリ見出し（Industry テーマ）は透過
      if (tr.dataset.virtual) { currentSv = tr.dataset.svKey || ''; currentPt = null; return; }
      if (tr.dataset.subGroup) { currentPt = tr.dataset.ptKey || null; return; }
      if (tr.dataset.type || tr.dataset.ptSum || tr.dataset.subSum) return;
      if (tr.dataset.outRange === '1') return;
      const id = (tr.id || '').replace('row-', '');
      if (!id) return;
      const val = function(f) { return (document.getElementById(f + '-' + id) || {}).value || ''; };
      const nm = val('nm'); if (!nm) return;
      const sv = currentSv !== null ? currentSv : (val('sv') || '');
      const svLabel = sv || '（未設定）';
      const cat = val('cat'), bq = parseFloat(val('bq')) || 0, pq = parseFloat(val('pq')) || bq, un = val('un');
      const pp = parseFloat(val('pp')) || 0, pc = val('pc') || 'JPY';
      const bp = parseFloat(val('bp')) || 0, bc = val('bc') || 'JPY';
      const excluded = tr.dataset.excluded === '1';

      let svGroup = svMap.get(svLabel);
      if (!svGroup) {
        svGroup = { sv: svLabel, ptMap: new Map(), ptOrder: [], sellTotal: 0, costTotal: 0, hasMixed: false };
        svMap.set(svLabel, svGroup); groups.push(svGroup);
      }
      const ptKey = currentPt !== null ? currentPt : '';
      let ptGroup = svGroup.ptMap.get(ptKey);
      if (!ptGroup) {
        ptGroup = { pt: ptKey, rows: [], sellTotal: 0, costTotal: 0, hasMixed: false };
        svGroup.ptMap.set(ptKey, ptGroup); svGroup.ptOrder.push(ptKey);
      }
      const sellAmt = applyRowMin(bq * bp, id, 'sell'), costAmt = applyRowMin(pq * pp, id, 'cost');   // ミニマムを反映
      const sellJPY = bc !== 'JPY' ? (typeof toJPY === 'function' ? toJPY(sellAmt, bc) : 0) : sellAmt;
      const costJPY = pc !== 'JPY' ? (typeof toJPY === 'function' ? toJPY(costAmt, pc) : 0) : costAmt;
      const mixed = bc !== 'JPY' || pc !== 'JPY';
      ptGroup.rows.push({ cat, nm, bq, un, pp, pc, bp, bc, excluded });
      if (!excluded) {
        ptGroup.sellTotal += sellJPY; ptGroup.costTotal += costJPY;
        svGroup.sellTotal += sellJPY; svGroup.costTotal += costJPY;
        if (mixed) { ptGroup.hasMixed = true; svGroup.hasMixed = true; }
      }
    });
    return groups;
  }

  function _fmtMoney(n, ccy) {
    if (!n && n !== 0) return '—';
    const c = (ccy || 'JPY').trim();
    return c === 'JPY' ? '¥' + Math.round(n).toLocaleString('ja-JP')
                       : c + ' ' + n.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
  }

  // 1グループをクリップボード用テキストに変換
  function _groupToText(svLabel, ptGroups) {
    const lines = ['【' + svLabel + '】'];
    ptGroups.forEach(function(pg) {
      if (pg.pt) lines.push('  ▸ ' + pg.pt);
      pg.rows.forEach(function(r) {
        const qty = r.bq ? r.bq.toLocaleString('ja-JP') + (r.un ? ' ' + r.un : '') : '—';
        const price = _fmtMoney(r.pp, r.pc);
        const ex = r.excluded ? '【除外】' : '';
        lines.push('  ' + ex + r.nm + '  ' + qty + '  仕入:' + price);
      });
    });
    const allSell = ptGroups.reduce(function(s, p) { return s + p.sellTotal; }, 0);
    const allCost = ptGroups.reduce(function(s, p) { return s + p.costTotal; }, 0);
    const mixed   = ptGroups.some(function(p) { return p.hasMixed; });
    lines.push('────');
    lines.push('仕入合計: ' + _fmtMoney(allCost, 'JPY') + (mixed ? '（概算）' : '') +
               '  /  売合計: ' + _fmtMoney(allSell, 'JPY') + (mixed ? '（概算）' : ''));
    return lines.join('\n');
  }

  // 現案件ペインを描画
  function renderCurrentQuoteSubconPanel() {
    const wrap = document.getElementById('siCurrentWrap');
    if (!wrap) return;
    const groups = _collectCurrentQuoteBySubcon();
    if (!groups.length) {
      wrap.innerHTML = '<div class="qrc-empty preset-empty"><b>サブコンの行がありません</b><span>各行の「サブコン」欄に会社名を入力すると、ここに会社ごとにまとまります。</span><button type="button" class="qrc-btn-sub" onclick="siSetTab(\'past\')">過去の案件から探す</button></div><div hidden><small style="color:#bbb;">各行の「サブコン」欄に会社名を入力してください</small></div>';
      return;
    }
    wrap.innerHTML = groups.map(function(g, gi) {
      const ptGroups = g.ptOrder.map(function(k) { return g.ptMap.get(k); });
      const hasPt = ptGroups.some(function(p) { return !!p.pt; });
      const ptsHtml = ptGroups.map(function(pg) {
        const ptHdr = pg.pt ? '<div class="sic-pt-hdr">▸ ' + _esc(pg.pt) + '</div>' : '';
        const rowsHtml = pg.rows.map(function(r) {
          const qty = r.bq ? r.bq.toLocaleString('ja-JP') + (r.un ? ' ' + _esc(r.un) : '') : '—';
          return '<div class="sic-row' + (r.excluded ? ' is-excluded' : '') + '">' +
            '<span class="rp-cat ' + (CAT_CLASS[r.cat] || 'cat-other') + '">' + _esc(ROLE[r.cat] || r.cat || '—') + '</span>' +
            '<span class="sic-nm">' + _esc(r.nm) + '</span>' +
            '<span class="sic-meta">' + qty + '</span>' +
            '<span class="sic-price">' + _fmtMoney(r.pp, r.pc) + '</span>' +
            '</div>';
        }).join('');
        const ptFooter = hasPt && pg.pt
          ? '<div class="sic-pt-foot">' +
              '<span>仕入 ' + _fmtMoney(pg.costTotal, 'JPY') + (pg.hasMixed ? '※' : '') + '</span>' +
              '<span>売 ' + _fmtMoney(pg.sellTotal, 'JPY') + (pg.hasMixed ? '※' : '') + '</span>' +
            '</div>'
          : '';
        return ptHdr + rowsHtml + ptFooter;
      }).join('');
      const mixed = g.hasMixed;
      return '<div class="sic-card" data-gi="' + gi + '">' +
        '<div class="sic-head">' +
          '<span class="sic-sv">' + _esc(g.sv) + '</span>' +
          (function () { const r0 = ptGroups.reduce(function (a, p) { return a.concat(p.rows); }, []).find(function (r) { return r.cat; }); return r0 ? '<span class="sic-role">' + _esc(ROLE[r0.cat] || r0.cat) + '</span>' : ''; })() +
          '<span class="sic-total">' +
            '仕入 ' + _fmtMoney(g.costTotal, 'JPY') + (mixed ? '※' : '') +
            '  売 ' + _fmtMoney(g.sellTotal, 'JPY') + (mixed ? '※' : '') +
          '</span>' +
        '</div>' +
        '<div class="sic-body">' + ptsHtml + '</div>' +
        '<div class="sic-foot">' +
          '<button class="sic-copy-btn" onclick="siCopyGroup(' + gi + ')" title="この会社分をテキストでコピー">📋 ' + _esc(g.sv) + 'の行を文字でコピー</button>' +
        '</div>' +
        '</div>';
    }).join('');
  }

  // コピーボタン
  window._sicGroups = [];
  function siCopyGroup(gi) {
    const groups = _collectCurrentQuoteBySubcon();
    const g = groups[gi];
    if (!g) return;
    const ptGroups = g.ptOrder.map(function(k) { return g.ptMap.get(k); });
    const text = _groupToText(g.sv, ptGroups);
    if (typeof SharedUI !== 'undefined' && SharedUI.copyToClipboard) {
      SharedUI.copyToClipboard(text);
    } else {
      navigator.clipboard.writeText(text).catch(function() {
        const ta = document.createElement('textarea');
        ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      });
    }
    if (typeof quoteShowToast === 'function') quoteShowToast('📋 ' + g.sv + ' の明細をコピーしました', 'success');
  }

  async function loadSubconPanel() {
    // 現案件ペインはすぐ描画（クラウド不要）
    renderCurrentQuoteSubconPanel();
    // 過去案件ペインの読み込み
    const wrap = document.getElementById('siListWrap');
    if (!wrap) return;
    const db = _db();
    if (!db || !_user()) {
      wrap.innerHTML = '<div class="preset-empty">☁️ ログインするとチームの案件からサブコン別の費用行を利用できます</div>';
      return;
    }
    wrap.innerHTML = '<div class="preset-empty">読み込み中…</div>';
    const { data, error } = await _fetchAllPresets(db);
    if (error) {
      wrap.innerHTML = '<div class="preset-empty">⚠️ 読み込みエラー：' + _esc(error.message) + '</div>';
      return;
    }
    _siRawPresets = data || [];
    _applySiScope();
  }

  // _siShowAll に応じて表示対象を切替（再取得はしない・キャッシュから再集計のみ）
  function _applySiScope() {
    if (!_siRawPresets) return;
    // 「過去案件」なので、いま開いている案件そのもの（保存済みの分）は除く（その明細は「現案件」のペインにある）
    const curId = typeof window.cloudLoadedId === 'function' ? window.cloudLoadedId() : null;
    const src = curId ? _siRawPresets.filter(p => String(p.id) !== String(curId)) : _siRawPresets;
    _siSubcons = _siShowAll ? _aggregate(src) : _buildSiSubcons(src);
    renderSubconSidePanel();
  }

  // 現案件連動 ⇔ 全過去案件 の切替（右カラム「サブコン別」過去案件ペイン）
  function siToggleShowAll(checked) {
    _siShowAll = !!checked;
    const lbl = document.getElementById('siScopeLabel');
    if (lbl) lbl.textContent = _siShowAll ? '🌐 全過去案件のサブコン' : '🔎 現案件に関連するサブコンのみ';
    _applySiScope();
  }

  function subconSidePanelFilter() {
    renderSubconSidePanel();
  }

  // チェック変更で選択数を更新
  document.addEventListener('change', function (e) {
    if (e.target && e.target.classList && e.target.classList.contains('rp-sc-chk')) {
      const si = parseInt(e.target.dataset.si, 10);
      if (e.target.classList.contains('si-chk')) _updateSiSelNote(si);
      else _updateSelNote(si);
    }
  });

  // ===== ドラッグ＆ドロップ（サイドパネル → 見積テーブル） =====
  // ネイティブ HTML5 D&D は使わない。ブラウザ側のドラッグループが正常終了しないと
  // クリックもキー入力も一切ページへ届かなくなる（＝フリーズしたように見える）ため、
  // pointerdown/move/up による自前実装に統一している（constants.js の startPointerDrag）。
  // 開始は必ず ⠿ グリップから（チェックボックス操作と競合させない）。
  document.addEventListener('pointerdown', function(e) {
    if (e.button !== 0) return;
    const grip = e.target.closest('#siListWrap .rp-sc-item .rp-sc-grip');
    if (!grip) return;
    const label = grip.closest('.rp-sc-item');
    if (!label) return;
    const si = parseInt(label.dataset.si, 10);
    const ii = parseInt(label.dataset.ii, 10);
    const sc = _siFilteredList()[si];
    if (!sc) return;
    const it = sc.items.find(x => x._ii === ii);
    if (!it) return;
    e.preventDefault();
    const row = _rowFromItem(it, sc.name);
    let anchorTr = null;
    let overTable = false;   // テーブル上で離したときだけ挿入する

    const clearMarks = () => {
      document.querySelectorAll('#tableBody tr.si-drop-top, #tableBody tr.si-drop-bottom')
        .forEach(r => r.classList.remove('si-drop-top', 'si-drop-bottom'));
    };

    window.startPointerDrag(e, {
      onStart() { label.classList.add('si-item-dragging'); },
      onMove(x, y) {
        window.pointerDragAutoScroll(y);
        clearMarks();
        anchorTr = null; overTable = false;
        const el = document.elementFromPoint(x, y);
        const tr = el && el.closest ? el.closest('#tableBody tr:not([data-virtual])') : null;
        if (!tr) return;
        overTable = true;
        const rect = tr.getBoundingClientRect();
        const before = y < rect.top + rect.height / 2;
        tr.classList.add(before ? 'si-drop-top' : 'si-drop-bottom');
        anchorTr = before ? tr : (tr.nextSibling || null);
      },
      onDrop() {
        if (!overTable) return;
        clearMarks();
        if (typeof window._insertPatternRowsAt === 'function') {
          window._insertPatternRowsAt([row], anchorTr);
          if (window.quoteShowToast) {
            quoteShowToast('📂 「' + _esc(row.name || '費用行') + '」を挿入しました', 'success');
          }
        }
      },
      onEnd() {
        label.classList.remove('si-item-dragging');
        clearMarks();
      },
    });
  });


  // ========== 入力中のサブコンの過去の明細（明細テーブルから呼ぶ） ==========
  function _renderSiFocusBar() {
    const bar = document.querySelector('#siPane-past .si-search-bar');
    if (!bar) return;
    let el = document.getElementById('siFocusBar');
    if (!el) {
      el = document.createElement('div');
      el.id = 'siFocusBar';
      el.className = 'si-focus-bar';
      bar.insertBefore(el, bar.firstChild);
    }
    el.innerHTML =
      (_siFocus
        ? '<span class="si-focus-chip" title="このサブコンの過去の明細だけを出しています">🎯 <b>' + _esc(_siFocus) + '</b> の過去の明細' +
          '<button type="button" class="si-focus-x" onclick="siClearFocus()" title="絞り込みを外して、すべてのサブコンを見る" aria-label="絞り込みを外す">✕</button></span>'
        : '') +
      '<label class="si-follow" title="ON：明細テーブルで入力している行のサブコンに、自動で絞り込みを合わせます">' +
        '<input type="checkbox" id="siFollowChk"' + (_siFollow ? ' checked' : '') + ' onchange="siSetFollow(this.checked)"> 入力中のサブコンに合わせる</label>';
  }
  // サブコン名を指定して、右パネル「サブコン」の過去案件で絞り込む（パネルが閉じていれば開く）
  function siFocusSubcon(name, opts) {
    const nm = String(name || '').trim();
    opts = opts || {};
    if (!nm) return;
    const changed = _svKey(nm) !== _svKey(_siFocus);
    _siFocus = nm;
    if (changed || opts.reset) {
      // 名前で探していた文字・会社のチップは外す（入力中のサブコンに置き換える）
      const q = document.getElementById('siSubconSearch'); if (q) q.value = '';
      _siSvSel.clear();
    }
    if (opts.open !== false) {
      if (typeof window.qrcOpen === 'function') window.qrcOpen('subcon');
      siSetTab('past');
    }
    if (_siRawPresets) renderSubconSidePanel();
    else if (typeof window.loadSubconPanel === 'function') window.loadSubconPanel();
  }
  function siClearFocus() {
    _siFocus = '';
    siSetFollow(false);
    renderSubconSidePanel();
  }
  function siSetFollow(on) {
    _siFollow = !!on;
    try { localStorage.setItem('siFollow_v1', _siFollow ? '1' : '0'); } catch (e) {}
    const c = document.getElementById('siFollowChk'); if (c) c.checked = _siFollow;
    if (_siFollow) { if (_lastSv && _pastVisible()) siFocusSubcon(_lastSv, { open: false }); else _followFromActive(); }
  }
  // 過去案件のペインが見えているか
  function _pastVisible() {
    const pane = document.getElementById('siPane-past');
    return !!(pane && pane.style.display !== 'none' && pane.getClientRects().length);
  }
  function _svOfRow(tr) {
    if (!tr || tr.dataset.virtual || tr.dataset.catHeader) return '';
    const inp = tr.querySelector('[data-field="sv"]');
    return inp ? String(inp.value || '').trim() : '';
  }
  let _lastSv = '';   // 明細テーブルで最後に触った行のサブコン（パネルを開く前の分も覚えておく）
  function _followTo(sv) {
    if (sv) _lastSv = sv;
    if (!_siFollow || !sv || !_pastVisible()) return;
    if (_svKey(sv) === _svKey(_siFocus)) return;
    siFocusSubcon(sv, { open: false });
  }
  function _followFromActive() {
    const a = document.activeElement;
    const tr = a && a.closest && a.closest('#tableBody tr');
    _followTo(_svOfRow(tr));
  }
  // 入力中の行が変わったら（焦点が移った／サブコン欄を書き換えた）、そのサブコンに合わせる
  document.addEventListener('focusin', function (e) {
    const tr = e.target && e.target.closest && e.target.closest('#tableBody tr');
    if (tr) _followTo(_svOfRow(tr));
  });
  document.addEventListener('change', function (e) {
    const t = e.target;
    if (t && t.matches && t.matches('#tableBody [data-field="sv"]')) _followTo(String(t.value || '').trim());
  });

  Object.assign(window, {
    siFocusSubcon, siClearFocus, siSetFollow,
    loadSubconModules, renderSubconList, subconInsert, subconFilter, switchRowInsertTab,
    renderSubconSidePanel, subconInsertFromPanel, loadSubconPanel, subconSidePanelFilter,
    siToggleCatChip, siClearCatChips, siToggleShowAll, siItemSrcPop,
    siToggleSvChip, siClearSvChips, siToggleSvChipsExpand,
    siToggleTagChip, siClearTagChips, siToggleTagChipsExpand,
    siSetTab, renderCurrentQuoteSubconPanel, siCopyGroup,
    getSubconData: () => _subcons,
    loadSubconData: async () => { if (!_subcons.length) await loadSubconModules(); return _subcons; },
    buildSubconData: (presets) => _aggregate(presets),
    // 仕向地からサブコンを提案する（dest-subcon.js）が、同じ取得（5 分間使い回し）を使う。未ログインは null
    siFetchAllPresets: async () => {
      const db = _db(); if (!db || !_user()) return null;
      const r = await _fetchAllPresets(db);
      return r && !r.error ? (r.data || []) : null;
    },
  });
})();
