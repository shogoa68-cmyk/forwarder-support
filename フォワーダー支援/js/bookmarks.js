// ========== 🔖 BOOKMARK（チーム共有ブックマーク） ==========

// 種別（carrier_type）の定義。チップ・タイルのドロップダウン・確認ダイアログはここから生成する。
// key は DB に保存される値（DB 側に値の制約は無いため、追加はここだけで済む）。
const BM_TYPES = [
  { key: 'FCL',        label: 'FCL 船会社' },
  { key: 'LCL',        label: 'LCL キャリア' },
  { key: 'AIR',        label: 'AIR 航空' },
  { key: 'RORO',       label: 'RO/RO 船' },
  { key: 'BREAKBULK',  label: '在来船' },
  { key: 'general',    label: '汎用' },
];

// ---------- クリック数（人気のチップのハイライト） ----------
// bookmark_clicks に1クリック1行で記録（bookmarks 本体は更新しない）。直近 BM_CLICK_DAYS 日を
// サーバー側 RPC（bookmark_click_counts）で集計して取得する。
const BM_CLICK_DAYS   = 90;   // 集計期間
const BM_POP_MIN      = 3;    // 人気とみなす最小クリック数
const BM_POP_TOP      = 3;    // 1タイル（1キャリアのブロック）で人気にするのは上位何件まで
let _bmClicks         = {};   // { bookmark_id: { total, mine } }
let _bmClicksAt       = 0;    // 最終取得時刻（古ければ再取得）
const _bmClickLast    = new Map();   // 連打の二重計上防止

async function bmEnsureClickCounts(force) {
  if (!force && _bmClicksAt && Date.now() - _bmClicksAt < 10 * 60 * 1000) return;
  const db = window.SupabaseClient;
  if (!db) return;
  const { data: sd } = await db.auth.getSession();
  if (!sd?.session) return;
  const { data, error } = await db.rpc('bookmark_click_counts', { p_days: BM_CLICK_DAYS });
  if (error) return;   // 未作成などは黙ってスキップ（ハイライトなし）
  const m = {};
  (data || []).forEach(r => { m[r.bookmark_id] = { total: Number(r.total) || 0, mine: Number(r.mine) || 0 }; });
  _bmClicks = m;
  _bmClicksAt = Date.now();
}

function bmClickInfo(id)  { return _bmClicks[id] || { total: 0, mine: 0 }; }
function bmClickTotal(id) { return bmClickInfo(id).total; }

// ids のうち人気（BM_POP_MIN 回以上かつ上位 BM_POP_TOP 件）の id 集合
function bmPopularIds(ids) {
  return new Set(
    [...new Set(ids)].filter(id => bmClickTotal(id) >= BM_POP_MIN)
      .sort((a, b) => bmClickTotal(b) - bmClickTotal(a))
      .slice(0, BM_POP_TOP)
  );
}

async function bmRecordClick(id) {
  if (!id || String(id).startsWith('_local_')) return;
  const now = Date.now();
  if (now - (_bmClickLast.get(id) || 0) < 5000) return;
  _bmClickLast.set(id, now);
  const db = window.SupabaseClient;
  if (!db) return;
  const { data: sd } = await db.auth.getSession();
  const email = sd?.session?.user?.email;
  if (!email) return;
  const c = _bmClicks[id] || (_bmClicks[id] = { total: 0, mine: 0 });
  c.total++; c.mine++;   // 即時にローカルへ反映（次の描画から効く）
  const { error } = await db.from('bookmark_clicks').insert({ bookmark_id: id, clicked_by: email });
  if (error) { c.total--; c.mine--; }
}

// チップ（data-bm-click を持つ要素）のクリックを検知して記録する。
// 諸チャージのチップ等は onclick で stopPropagation するため、キャプチャ段階で拾う。
// 編集／削除／確認／メモなどの副操作は数えない。
if (!window._bmClickDelegated) {
  window._bmClickDelegated = true;
  const handler = (e) => {
    if (e.type === 'auxclick' && e.button !== 1) return;   // 中クリック（新しいタブ）も1回として数える
    const el = e.target.closest && e.target.closest('[data-bm-click]');
    if (!el) return;
    if (e.target.closest('.bm-pill-edit, .bm-pill-del, .bm-verify, .bm-pill-note, .bm-pill-rel, .qsp-chip-edit-btn')) return;
    bmRecordClick(el.dataset.bmClick);
  };
  document.addEventListener('click', handler, true);
  document.addEventListener('auxclick', handler, true);
}

// 機能（function）の表示順。タイル内のグループ・見積タブ右カラムのチップ並びで共通に使う。
// 一覧にない機能（自由入力など）は「その他」の直前、未分類は最後。
const BM_FN_ORDER = [
  'スケジュール', '航路', 'コンテナ追跡', 'CY OPEN/CUT', 'ブッキング', 'レート',
  '輸出サーチャージ', '輸入サーチャージ', 'ローカルチャージ（輸出）', 'ローカルチャージ（輸入）',
  '書類', '危険品', 'お知らせ', 'その他', '未分類',
];
function bmFnRank(fn) {
  const i = BM_FN_ORDER.indexOf(fn || '未分類');
  return i >= 0 ? i : BM_FN_ORDER.indexOf('その他') - 0.5;
}

// 見積タブの輸送モード → ブックマーク種別。未選択（transport が空）は null。
function bmTypeForTransport(transport, seaSub) {
  if (transport === 'air')      return 'AIR';
  if (transport === 'domestic') return 'general';
  if (transport === 'sea')      return ({ fcl: 'FCL', lcl: 'LCL', roro: 'RORO', conv: 'BREAKBULK' })[seaSub] || 'FCL';
  return null;
}

let _bmRows          = [];
let _bmTypeFilter    = '';
let _bmCarrierFilter = '';
let _bmFnFilter      = '';

// リンク確認（人による「確認済み」記録）
let _bmVerif   = {};   // { bookmark_id: [{ checked_by, checked_at }] }
let _bmProfile = {};   // { email: display_name }
let _bmMyEmail = '';

// 会社間の関係性（代理店関係など・統合ではなく結びつけるだけ）
let _bmRelAll    = [];   // [{ id, carrier_a, carrier_b, label }]
let _bmRelLoaded = false;

async function bmEnsureRelLoaded(force) {
  if (_bmRelLoaded && !force) return;
  const db = window.SupabaseClient;
  if (!db) return;
  const { data, error } = await db.from('carrier_relations').select('*');
  if (error) return;   // テーブル未作成などは黙ってスキップ（関係なし扱い）
  _bmRelAll = data || [];
  _bmRelLoaded = true;
}

// あるキャリア名に結びついた相手（複数可）を返す。{ counterpart, label, relId }
function bmGetRelated(name) {
  if (!name) return [];
  return _bmRelAll
    .filter(r => r.carrier_a === name || r.carrier_b === name)
    .map(r => ({ counterpart: r.carrier_a === name ? r.carrier_b : r.carrier_a, label: r.label || '代理店', relId: r.id }));
}

// 会社単位の連絡先（担当者を複数登録可）。ブックマーク（個々のリンク）とは別に管理。
let _bmContacts       = {};   // { carrier: [{ id, carrier, person_name, department, phone, email, note, sort_order }] }
let _bmContactsLoaded = false;

async function bmEnsureContactsLoaded(force) {
  if (_bmContactsLoaded && !force) return;
  const db = window.SupabaseClient;
  if (!db) return;
  const { data, error } = await db.from('carrier_contacts').select('*');
  if (error) return;   // テーブル未作成などは黙ってスキップ（連絡先なし扱い）
  const map = {};
  (data || [])
    .slice()
    .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0) || String(a.updated_at || '').localeCompare(String(b.updated_at || '')))
    .forEach(c => { (map[c.carrier] = map[c.carrier] || []).push(c); });
  _bmContacts = map;
  _bmContactsLoaded = true;
}

// その会社の連絡先（担当者）一覧
function bmGetContacts(name) {
  return (name && _bmContacts[name]) || [];
}

// 後方互換：メール宛先の自動入力（subcon-request-mail.js）が c.email を単一値として参照する。
// メールアドレスを持つ最初の担当者を代表として返す（全員分は contacts に入っている）。
function bmGetContact(name) {
  const list = bmGetContacts(name);
  if (!list.length) return null;
  const rep = list.find(c => c.email) || list[0];
  return { ...rep, contacts: list };
}

// 見積タブのキャリア候補用：BOOKMARK タブを開いていなくても会社名と種別だけ軽量取得する。
let _bmLightRows = null;   // [{ carrier, carrier_type }]
async function bmEnsureCarrierTypes(force) {
  if (_bmLightRows && !force) return;
  const db = window.SupabaseClient;
  if (!db) return;
  const { data: sd } = await db.auth.getSession();
  if (!sd?.session) return;
  const { data, error } = await db.from('bookmarks').select('carrier, carrier_type').not('carrier', 'is', null);
  if (error) return;
  _bmLightRows = data || [];
}
// 見積のサブコン見出し用：その名前（マスターの別名・代表名も含む）でブックマークが1件でも登録されているか。
// 同期関数。会社名の一覧が未取得のときは裏で取得し、取得できたら見出しを再描画する（それまでは false）。
let _bmHasLoading = false;
// ブックマークを追加・削除・読み直したあと：軽い一覧（会社名・種別）も同じ内容にそろえ、見積のサブコン見出しの「BOOKMARK」の出し分けと、
// 幹線輸送のキャリア候補を更新する（以前は、ブックマークを足しても見積画面の見出しは次の更新まで古いままだった）
function _bmRowsChanged() {
  _bmLightRows = _bmRows.filter(r => r.carrier).map(r => ({ carrier: r.carrier, carrier_type: r.carrier_type }));
  if (typeof window.refreshAllRowSvChips === 'function') window.refreshAllRowSvChips();
  if (typeof window.qfRefreshCarrierMasterCandidates === 'function') window.qfRefreshCarrierMasterCandidates();
}
function bmHasBookmarks(name) {
  name = String(name || '').trim();
  if (!name) return false;
  const src = _bmRows.length ? _bmRows : _bmLightRows;
  if (!src) {
    if (!_bmHasLoading) {
      _bmHasLoading = true;
      bmEnsureCarrierTypes().then(() => {
        _bmHasLoading = false;
        if (_bmLightRows && typeof window.refreshAllRowSvChips === 'function') window.refreshAllRowSvChips();
      }).catch(() => { _bmHasLoading = false; });
    }
    return false;
  }
  const fields = ['carrier', 'sv'];
  const names = new Set([name, ...(typeof window.nameVariants === 'function' ? window.nameVariants(fields, name) : [])]);
  return src.some(r => r.carrier && (names.has(r.carrier)
    || (typeof window.nameSame === 'function' && fields.some(f => window.nameSame(f, name, r.carrier)))));
}
// 指定した種別のブックマークが登録されている会社名（BOOKMARK タブ読込済みならそちらを優先して最新を使う）
function bmCarrierNamesForType(type) {
  const src = _bmRows.length ? _bmRows : (_bmLightRows || []);
  const set = new Set();
  src.forEach(r => { if (r.carrier && (r.carrier_type || 'FCL') === type) set.add(r.carrier); });
  return [...set].sort((a, b) => a.localeCompare(b, 'ja'));
}

// QSP 幹線輸送チップ用キャリアブックマークキャッシュ
window._qspBmCache = {};
let _qspBmLastKey  = '';  // 重複フェッチ防止キー

function initBookmarkTab() {
  _bmRenderTypeChips();
  _bmRenderFnChips();
  _bmLoad();
}

async function _bmLoad() {
  const db   = window.SupabaseClient;
  const wrap = document.getElementById('bmListWrap');
  if (!db) {
    if (wrap) wrap.innerHTML = '<div class="bm-empty">⚠️ DB接続未初期化</div>';
    return;
  }
  if (wrap) wrap.innerHTML = '<div class="bm-empty">読み込み中…</div>';

  const { data: sd } = await db.auth.getSession();
  const user = sd?.session?.user || null;
  const addBtn = document.getElementById('bmAddBtn');
  if (addBtn) addBtn.hidden = !user;
  const seedBtn = document.getElementById('bmSeedBtn');
  if (seedBtn) seedBtn.hidden = !user;
  const histBtn = document.getElementById('bmHistBtn');
  if (histBtn) histBtn.hidden = !user;
  const dedupBtn = document.getElementById('bmDedupBtn');
  if (dedupBtn) dedupBtn.hidden = !user;

  if (!user) {
    if (wrap) wrap.innerHTML =
      '<div class="bm-empty">チームメンバーとして<a href="#" onclick="cloudLogin();return false;">ログイン</a>するとブックマークを閲覧できます</div>';
    return;
  }

  const { data, error } = await db
    .from('bookmarks')
    .select('*')
    .order('carrier_type')
    .order('carrier',   { nullsFirst: false })
    .order('function')
    .order('created_at', { ascending: false });

  if (error) {
    if (wrap) wrap.innerHTML =
      '<div class="bm-empty">⚠️ 取得エラー：' + escHtml(error.message) + '</div>';
    return;
  }
  _bmRows = data || [];
  _bmRowsChanged();

  // リンク確認記録＋表示名を取得（テーブル未作成でもエラーは握りつぶして 0 件扱い）
  _bmMyEmail = user.email || '';
  const [vRes, pRes] = await Promise.all([
    db.from('bookmark_verifications').select('bookmark_id, checked_by, checked_at'),
    db.from('user_profiles').select('email, display_name'),
  ]);
  _bmVerif = {};
  (vRes.data || []).forEach(v => { (_bmVerif[v.bookmark_id] = _bmVerif[v.bookmark_id] || []).push(v); });
  _bmProfile = {};
  (pRes.data || []).forEach(p => { if (p.display_name) _bmProfile[p.email] = p.display_name; });
  await bmEnsureRelLoaded(true);
  await bmEnsureContactsLoaded(true);
  await bmEnsureClickCounts(true);
  if (typeof window.cpolLoad === 'function') { try { await window.cpolLoad(true); } catch (e) { /* キャンセル規定は無くても表示できる */ } }

  _bmRenderTypeChips();
  _bmApply();
  if (typeof window.refreshAllRowSvChips === 'function') window.refreshAllRowSvChips();
}

function _bmNameFor(email) {
  if (!email) return '不明';
  return _bmProfile[email] || email.split('@')[0];
}
function _bmVfmtDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d)) return '';
  return d.toLocaleDateString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function _bmApply() {
  let rows = _bmRows;
  if (_bmTypeFilter)    rows = rows.filter(r => r.carrier_type === _bmTypeFilter);
  if (_bmCarrierFilter) rows = rows.filter(r => r.carrier === _bmCarrierFilter);
  if (_bmFnFilter)      rows = rows.filter(r => r.function  === _bmFnFilter);
  _bmRenderCarrierChips();
  _bmRenderFnChips(rows);
  _bmRenderList(rows);
}

// ---------- チップ描画 ----------
function _bmRenderTypeChips() {
  const el = document.getElementById('bmTypeChips');
  if (!el) return;
  const types = [
    { key: '', label: 'すべて' },
    ...BM_TYPES,
  ];
  el.innerHTML = types.map(t =>
    `<button class="bm-chip${_bmTypeFilter === t.key ? ' is-active' : ''}"
             onclick='bmSetType(${JSON.stringify(t.key)})'>${t.label}</button>`
  ).join('');
}

function _bmRenderCarrierChips() {
  const el  = document.getElementById('bmCarrierChips');
  const row = document.getElementById('bmCarrierRow');
  if (!el) return;
  if (!_bmTypeFilter || _bmTypeFilter === 'general') {
    if (row) row.hidden = true;
    return;
  }
  const carriers = [...new Set(
    _bmRows.filter(r => r.carrier_type === _bmTypeFilter && r.carrier).map(r => r.carrier)
  )].sort();
  if (!carriers.length) { if (row) row.hidden = true; return; }
  if (row) row.hidden = false;
  el.innerHTML =
    `<button class="bm-chip${!_bmCarrierFilter ? ' is-active' : ''}" onclick='bmSetCarrier("")'>すべて</button>` +
    // 会社名に ' や " が含まれても属性が壊れないよう、値は data 属性で渡す
    carriers.map(c =>
      `<button class="bm-chip${_bmCarrierFilter === c ? ' is-active' : ''}"
               data-bm-car="${escHtml(c)}" onclick="bmSetCarrier(this.dataset.bmCar)">${escHtml(c)}</button>`
    ).join('');
}

function _bmRenderFnChips() {
  const el = document.getElementById('bmFnChips');
  if (!el) return;
  const fns = [...new Set(_bmRows.map(r => r.function).filter(Boolean))].sort();
  el.innerHTML =
    `<button class="bm-chip${!_bmFnFilter ? ' is-active' : ''}" onclick='bmSetFn("")'>すべての機能</button>` +
    fns.map(f =>
      `<button class="bm-chip bm-chip-fn${_bmFnFilter === f ? ' is-active' : ''}"
               data-bm-fn="${escHtml(f)}" onclick="bmSetFn(this.dataset.bmFn)">${escHtml(f)}</button>`
    ).join('');
}

// ---------- リスト描画（案C：キャリアタイル） ----------
// キャリアごとにタイル化し、リンクを機能アイコン付きピルで内側に配置。
// ヘッダーのクリックで折りたたみ、ピルのホバーで ✎/🗑、末尾の破線ピルでその会社へ追加。
const _BM_PALETTE = ['#2b7bb0','#0a7d4f','#9c5a3c','#1f7d8c','#264a8a','#6f5aa0','#a85a78','#3d6b8a','#7a5c2e','#4a7c59'];
const _bmColorMap = new Map();
let   _bmColorSeq = 0;
function _bmCarrierColor(name) {
  if (!name || name === '汎用') return '#7a6a52';
  if (!_bmColorMap.has(name)) { _bmColorMap.set(name, _BM_PALETTE[_bmColorSeq % _BM_PALETTE.length]); _bmColorSeq++; }
  return _bmColorMap.get(name);
}
function _bmCarrierAbbr(name) {
  if (!name || name === '汎用') return '汎用';
  const ascii = /^[\x00-\x7F]+$/.test(name);
  if (ascii) { const a = name.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase(); return a || name.slice(0, 3).toUpperCase(); }
  return name.slice(0, 3);
}
const _BM_TYPE_SUB = Object.fromEntries(BM_TYPES.map(t => [t.key, t.label]));
const _BM_FN_ICON = {
  'スケジュール':'📅','航路':'🛣️','コンテナ追跡':'📍','CY OPEN/CUT':'🗓️',
  'ローカルチャージ（輸出）':'💴','ローカルチャージ（輸入）':'💴',
  '輸出サーチャージ':'⚡','輸入サーチャージ':'⚡','ブッキング':'📦',
  'レート':'💱','書類':'📄','危険品':'⚠️','お知らせ':'📣',
};
function _bmFnIcon(fn) { return _BM_FN_ICON[fn] || '🔗'; }

const _bmCollapsed = new Set();
function _bmToggleTile(name) {
  if (_bmCollapsed.has(name)) _bmCollapsed.delete(name); else _bmCollapsed.add(name);
  _bmApply();
}

// 1件分のブックマークピルを組み立てる。rel を渡すと「関連会社（表記違い・代理店など）
// 経由でこのタイルに表示している」印を付ける（統合はせず、あくまで表示だけ結びつける）。
function _bmFmtFileSize(sz) {
  if (!sz) return '';
  return sz > 1048576 ? (sz / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(sz / 1024)) + 'KB';
}
function _bmFileIcon(mime) {
  if (/pdf/i.test(mime || '')) return '📄';
  if (/image/i.test(mime || '')) return '🖼️';
  if (/sheet|excel|csv/i.test(mime || '')) return '📊';
  return '📎';
}

function _bmPillHtml(r, rel, popular) {
  const ic     = _bmFnIcon(r.function);
  const txt    = escHtml(r.label || r.function || 'リンク');
  const hasFile = !!r.file_path;
  const ck     = bmClickInfo(r.id);
  const hot    = !!popular;
  const lbl    = escHtml(r.label || '') + (hasFile && r.file_size ? `（${_bmFmtFileSize(r.file_size)}）` : '')
               + (ck.total ? `\n👆 クリック ${ck.total}回（直近${BM_CLICK_DAYS}日）／自分 ${ck.mine}回` : '');
  const hotCls = (hot ? ' bm-pill--hot' : '') + (rel ? ' bm-pill--rel' : '');
  const relMark = rel
    ? `<span class="bm-pill-rel bm-tip" data-tip="${escHtml(rel.label + ': ' + rel.counterpart)}">🔗${escHtml(rel.label)}</span>`
    : '';
  let open, close;
  if (hasFile) {
    // ファイル添付：クリックで署名付き URL を都度取得して開く（Storage は非公開バケット）
    open  = `<span class="bm-pill bm-pill-file${hotCls}" data-bm-click="${escHtml(r.id)}" onclick="bmOpenFile('${escHtml(r.id)}')" title="${lbl}">`;
    close = `</span>`;
  } else if (SharedFmt.httpUrl(r.url)) {   // http/https 以外（過去に保存された javascript: など）は、リンクにしない
    open  = `<a class="bm-pill${hotCls}" data-bm-click="${escHtml(r.id)}" href="${escHtml(SharedFmt.httpUrl(r.url))}" target="_blank" rel="noopener" title="${lbl}">`;
    close = `</a>`;
  } else {
    open  = `<span class="bm-pill bm-pill-nourl${hotCls}" title="${lbl}">`;
    close = `</span>`;
  }
  const iconEl = hasFile
    ? `<span class="bm-pill-ic">${_bmFileIcon(r.mime_type)}</span>`
    : `<span class="bm-pill-ic">${ic}</span>`;
  // メモ有りピルには 💬 マーカー（ホバーで装飾ツールチップ／body 直付け）
  const noteMark = r.note
    ? `<span class="bm-pill-note bm-tip" data-tip="${escHtml(r.note)}">💬</span>`
    : '';
  // リンク確認バッジ（✓＋確認人数）。クリックで自分の確認を追加/取消、ホバーで確認者一覧
  const vlist  = _bmVerif[r.id] || [];
  const vcount = vlist.length;
  const mine   = vlist.some(v => v.checked_by === _bmMyEmail);
  const vcls   = vcount === 0 ? 'bm-verify-0' : (vcount >= 2 ? 'bm-verify-2' : 'bm-verify-1');
  const vtip   = vcount
    ? vlist.map(v => `✓ ${_bmNameFor(v.checked_by)}（${_bmVfmtDate(v.checked_at)}）`).join('\n')
      + '\n\n' + (mine ? 'クリックで自分の確認を取消' : 'クリックで「確認済み」に追加')
    : 'まだ確認されていません\nクリックで「確認済み」にできます';
  const verifyBadge = `<span class="bm-verify ${vcls}${mine ? ' bm-verify-mine' : ''} bm-tip" data-tip="${escHtml(vtip)}" onclick="event.preventDefault();event.stopPropagation();bmToggleVerify('${escHtml(r.id)}')">✓${vcount || ''}</span>`;
  return open
    + relMark + iconEl + txt + (hot ? `<span class="bm-hot">🔥${ck.total}</span>` : '') + verifyBadge + noteMark
    + `<span class="bm-pill-edit" onclick="event.preventDefault();event.stopPropagation();bmEdit('${escHtml(r.id)}')" title="編集">✎</span>`
    + `<span class="bm-pill-del" onclick="event.preventDefault();event.stopPropagation();bmDelete('${escHtml(r.id)}')" title="削除">🗑</span>`
    + close;
}

// タイル内のピルを機能（function）ごとにまとめ、BM_FN_ORDER の順で見出し付きに並べる。
// 見出しは「未分類しか無い」場合は付けない（見出しだけが並んで冗長になるため）。
// 同じグループ内は自社 → 関連会社の順、その中はラベル順。
function _bmGroupedPillsHtml(ownRows, relItems) {
  const items = [...ownRows.map(r => ({ r, rel: null })), ...relItems];
  const popular = bmPopularIds(items.map(it => it.r.id));
  const groups = new Map();
  items.forEach(it => {
    const fn = it.r.function || '未分類';
    if (!groups.has(fn)) groups.set(fn, []);
    groups.get(fn).push(it);
  });
  const keys = [...groups.keys()].sort((a, b) => bmFnRank(a) - bmFnRank(b) || a.localeCompare(b, 'ja'));
  const showHead = !(keys.length === 1 && keys[0] === '未分類');
  return keys.map(fn => {
    const arr = groups.get(fn).sort((a, b) =>
      (a.rel ? 1 : 0) - (b.rel ? 1 : 0) || bmClickTotal(b.r.id) - bmClickTotal(a.r.id)
      || String(a.r.label || '').localeCompare(String(b.r.label || ''), 'ja'));
    const head = showHead
      ? `<div class="bm-fhead"><span class="bm-fhead-ic">${_bmFnIcon(fn)}</span>${escHtml(fn)}<span class="bm-fcount">${arr.length}</span></div>`
      : '';
    return `<div class="bm-fgroup">${head}<div class="bm-fpills">${arr.map(it => _bmPillHtml(it.r, it.rel, popular.has(it.r.id))).join('')}</div></div>`;
  }).join('');
}

function _bmRenderList(rows) {
  const wrap = document.getElementById('bmListWrap');
  if (!wrap) return;
  if (!rows.length) {
    wrap.innerHTML = '<div class="bm-empty">該当するブックマークはありません</div>';
    return;
  }
  // キャリアでグループ化（carrier 空は「汎用」）
  const groups = {};
  rows.forEach(r => { const key = r.carrier || '汎用'; (groups[key] = groups[key] || []).push(r); });
  const names = Object.keys(groups).sort((a, b) => {
    if ((a === '汎用') !== (b === '汎用')) return a === '汎用' ? 1 : -1;
    return a.localeCompare(b, 'ja');
  });

  wrap.innerHTML = names.map(name => {
    const cc    = _bmCarrierColor(name);
    const isCol = _bmCollapsed.has(name);
    const list  = groups[name];
    const type  = list[0].carrier_type || (name === '汎用' ? 'general' : 'FCL');
    const sub   = _BM_TYPE_SUB[type] || '';
    // キャリアタイルは種別をドロップダウン化（選ぶとそのキャリアの全リンクを一括再設定）。
    // 「汎用」グループ（会社名なし）は静的ラベルのまま。
    const typeMeta = name === '汎用'
      ? `<div class="bm-tsub">${escHtml(sub)}</div>`
      : `<select class="bm-tsub bm-ttype" data-bm-carrier="${escHtml(name)}" onclick="event.stopPropagation()" title="このキャリアの全リンクの種別を変更">`
        + BM_TYPES.map(t => t.key).map(tv =>
            `<option value="${tv}"${tv === type ? ' selected' : ''}>${escHtml(_BM_TYPE_SUB[tv] || tv)}</option>`
          ).join('')
        + `</select>`;
    // 社名の変更・統合（英語/和文で分裂した同一会社を1つにまとめる）。汎用は対象外。
    const renameBtn = name === '汎用' ? '' :
      `<button class="bm-trename" data-bm-rename="${escHtml(name)}" onclick="event.stopPropagation();openBmRename(this.dataset.bmRename)" title="社名の変更・統合">✎</button>`;
    // 関係性チップ（代理店関係など。統合とは違い、双方の名前・ブックマークをそのまま残す）
    const rels = name === '汎用' ? [] : bmGetRelated(name);
    const relChips = rels.map(rel =>
      `<span class="bm-rel-chip" data-bm-rel-id="${escHtml(rel.relId)}" title="関係を解除するには × をクリック">`
      + `${escHtml(rel.label)}: ${escHtml(rel.counterpart)}`
      + `<span class="bm-rel-x" onclick="event.preventDefault();event.stopPropagation();bmRemoveRelation('${escHtml(rel.relId)}')">×</span>`
      + `</span>`
    ).join('');
    const relAddBtn = name === '汎用' ? '' :
      `<button class="bm-rel-add" data-bm-rel-carrier="${escHtml(name)}" onclick="event.stopPropagation();openBmRelation(this.dataset.bmRelCarrier)" title="関連会社（代理店関係など）を登録">＋🔗</button>`;
    const relRow = (name === '汎用') ? '' : `<div class="bm-rel-row">${relChips}${relAddBtn}</div>`;
    // 連絡先（担当者を複数登録可）。担当者ごとに1行：氏名／部署・電話・メール・メモ。汎用は対象外。
    const contacts = name === '汎用' ? [] : bmGetContacts(name);
    const contactLines = contacts.map(c => {
      const who  = [c.person_name, c.department].filter(Boolean).join(' / ');
      const bits = [];
      if (who)     bits.push(`<span class="bm-contact-who">👤${escHtml(who)}</span>`);
      if (c.phone) bits.push(`<a class="bm-contact-item" href="tel:${escHtml(c.phone.replace(/[^\d+]/g, ''))}" onclick="event.stopPropagation()" title="電話をかける">📞${escHtml(c.phone)}</a>`);
      if (c.email) bits.push(`<a class="bm-contact-item" href="mailto:${escHtml(c.email)}" onclick="event.stopPropagation()" title="メールを送る">✉️${escHtml(c.email)}</a>`);
      if (c.note)  bits.push(`<span class="bm-contact-item bm-contact-note bm-tip" data-tip="${escHtml(c.note)}">📝</span>`);
      return bits.length ? `<div class="bm-contact-person">${bits.join('')}</div>` : '';
    }).join('');
    const contactEditBtn = name === '汎用' ? '' :
      `<button class="bm-contact-edit" data-bm-contact-carrier="${escHtml(name)}" onclick="event.stopPropagation();openBmContact(this.dataset.bmContactCarrier)" title="連絡先（担当者）を追加・編集">${contacts.length ? '✎ 連絡先を編集' : '＋📞 連絡先'}</button>`;
    const contactRow = (name === '汎用') ? '' : `<div class="bm-contact-row">${contactLines}${contactEditBtn}</div>`;
    // 関連会社（表記違い・代理店など）のブックマークも、このタイル内に印付きで一緒に表示する。
    // 別会社として登録は維持したまま、このタイルからも見えるようにするだけ（統合はしない）。
    const relItems = rels.flatMap(rel =>
      _bmRows.filter(r => (r.carrier || '') === rel.counterpart).map(r => ({ r, rel }))
    );
    const groupedPills = _bmGroupedPillsHtml(list, relItems);
    return `<div class="bm-tile${isCol ? ' collapsed' : ''}" style="--cc:${cc}">
      <div class="bm-thead" data-bm-tile="${escHtml(name)}">
        <div class="bm-tlogo">${escHtml(_bmCarrierAbbr(name))}</div>
        <div class="bm-tmeta"><div class="bm-tname">${escHtml(name)}</div>${typeMeta}</div>
        <span class="bm-tcount">${list.length}</span>
        ${renameBtn}
        <span class="bm-ttog">${isCol ? '▸' : '▾'}</span>
      </div>
      <div class="bm-tbody bm-tbody--grouped">
        ${groupedPills}
        <span class="bm-pill bm-pill-add" data-bm-add="${name === '汎用' ? '' : escHtml(name)}" data-bm-type="${escHtml(type)}">＋ 追加</span>
      </div>
      ${contactRow}
      ${(name !== '汎用' && typeof window.maBmTileHtml === 'function') ? window.maBmTileHtml(name) : ''}
      ${(name !== '汎用' && typeof window.cpolTileHtml === 'function') ? window.cpolTileHtml(name) : ''}
      ${relRow}
    </div>`;
  }).join('');
}

// タイルヘッダー折りたたみ／追加ピルはイベント委譲で処理（動的なキャリア名のクオート問題を回避）
if (!window._bmTileDelegated) {
  window._bmTileDelegated = true;
  document.addEventListener('click', e => {
    const add = e.target.closest('#bmListWrap .bm-pill-add');
    if (add) { openAddBmModal({ carrier: add.dataset.bmAdd || '', type: add.dataset.bmType || 'FCL' }); return; }
    const head = e.target.closest('#bmListWrap .bm-thead');
    if (head && head.dataset.bmTile != null) { _bmToggleTile(head.dataset.bmTile); }
  });
  // タイル見出しの種別ドロップダウン変更 → そのキャリアの全リンクを一括再設定
  document.addEventListener('change', e => {
    const sel = e.target.closest('#bmListWrap .bm-ttype');
    if (sel) bmRetypeCarrier(sel.dataset.bmCarrier, sel.value);
  });
}

// メモのホバーツールチップ。タイルは overflow:hidden のため body 直付けで切れないようにし、
// ホバー即・装飾付きで表示する（ネイティブ title の遅延を回避）。
function _bmNoteTipEl() {
  let t = document.getElementById('bmNoteTip');
  if (!t) {
    t = document.createElement('div');
    t.id = 'bmNoteTip';
    t.className = 'bm-note-tip';
    document.body.appendChild(t);
  }
  return t;
}
function _bmShowNoteTip(target) {
  const note = target.dataset.tip;
  if (!note) return;
  const t = _bmNoteTipEl();
  t.textContent = note;
  t.style.display = 'block';
  const r  = target.getBoundingClientRect();
  const tw = t.offsetWidth, th = t.offsetHeight;
  let left = r.left + r.width / 2 - tw / 2;
  left = Math.max(8, Math.min(left, window.innerWidth - tw - 8));
  let top = r.top - th - 8;
  if (top < 8) top = r.bottom + 8;   // 上に入らなければ下に出す
  t.style.left = left + 'px';
  t.style.top  = top  + 'px';
}
function _bmHideNoteTip() {
  const t = document.getElementById('bmNoteTip');
  if (t) t.style.display = 'none';
}
if (!window._bmNoteTipDelegated) {
  window._bmNoteTipDelegated = true;
  document.addEventListener('mouseover', e => {
    const m = e.target.closest('#bmListWrap .bm-tip');
    if (m) _bmShowNoteTip(m);
  });
  document.addEventListener('mouseout', e => {
    if (e.target.closest('#bmListWrap .bm-tip')) _bmHideNoteTip();
  });
  document.addEventListener('scroll', _bmHideNoteTip, true);
}

// ---------- フィルター操作 ----------
function bmSetType(type) {
  _bmTypeFilter    = type;
  _bmCarrierFilter = '';
  _bmRenderTypeChips();
  _bmApply();
}

function bmSetCarrier(carrier) {
  _bmCarrierFilter = carrier;
  _bmApply();
}

function bmSetFn(fn) {
  _bmFnFilter = fn;
  _bmApply();
}

// ---------- 追加モーダル ----------
function _inferBmFunction(chipLabel) {
  const t = (chipLabel || '').replace(/\p{Emoji_Presentation}|\p{Emoji}️/gu, '').trim();
  if (t.includes('ローカルチャージ') || t.includes('Local Charge') || t.includes('ローカル')) {
    if (t.includes('輸入') || t.includes('import')) return 'ローカルチャージ（輸入）';
    return 'ローカルチャージ（輸出）';
  }
  if (t.includes('危険品') || t.includes('危険物') || t.includes('IMDG') || /\bDG\b/.test(t)) return '危険品';
  if (t.includes('お知らせ') || t.includes('アナウンス') || t.includes('通知')) return 'お知らせ';
  if (t.includes('スケジュール') || t.includes('フライト')) return 'スケジュール';
  if (t.includes('追跡')) return 'コンテナ追跡';
  if (t.includes('CY')) return 'CY OPEN/CUT';
  if (t.includes('輸入')) return '輸入サーチャージ';
  if (t.includes('輸出')) return '輸出サーチャージ';
  if (t.includes('航路')) return '航路';
  if (t.includes('Booking') || t.includes('ブッキング')) return 'ブッキング';
  if (t.includes('料金') || t.includes('レート')) return 'レート';
  if (t.includes('AWB') || t.includes('書類')) return '書類';
  return '';
}

function _inferBmType() {
  const st = (typeof window.getTransportState === 'function') ? window.getTransportState() : null;
  return (st && bmTypeForTransport(st.transport, st.seaSub)) || 'FCL';
}

function openAddBmModal(presetData) {
  const modal = document.getElementById('bmAddModal');
  if (!modal) return;
  const p = presetData || {};
  const isEdit = !!p.id;
  const labelEl   = document.getElementById('bmFormLabel');
  const urlEl     = document.getElementById('bmFormUrl');
  const carrierEl = document.getElementById('bmFormCarrier');
  const noteEl    = document.getElementById('bmFormNote');
  const typeEl    = document.getElementById('bmFormType');
  const fnEl      = document.getElementById('bmFormFunction');
  const idEl      = document.getElementById('bmFormId');
  if (idEl)      idEl.value      = p.id      || '';
  if (labelEl)   labelEl.value   = p.label   || '';
  if (urlEl)     urlEl.value     = p.url     || '';
  if (noteEl)    noteEl.value    = p.note    || '';
  // 種別の既定値：明示指定 → その会社の既存の種別 → 見積タブ経由なら現在の輸送モード → BOOKMARK タブで絞り込み中の種別 → FCL
  if (typeEl)    typeEl.value    = p.type || (p.carrier && _bmDominantType(p.carrier)) || ((p.carrier || p.label) ? _inferBmType() : (_bmTypeFilter || 'FCL'));
  // 機能は任意。編集は既存値、追加はチップラベルから推測。いずれも未取得なら「未分類」を初期選択。
  if (fnEl)      fnEl.value      = isEdit ? (p.fn || '未分類') : (p.fn ? (_inferBmFunction(p.fn) || '未分類') : '未分類');
  // QSP 経由の新規追加時のみ会社名フィールドをロック。編集時は常に編集可能
  const lockCarrier = !isEdit && !!p.carrier;
  if (carrierEl) {
    carrierEl.value    = p.carrier || '';
    carrierEl.readOnly = lockCarrier;
  }
  const carrierRow = document.getElementById('bmCarrierRow');
  const carrierNote = document.getElementById('bmCarrierNote');
  if (carrierRow)  carrierRow.classList.toggle('bm-carrier-locked', lockCarrier);
  // 会社名は任意だが、見積タブのチップ連動メリットを常に示して入力を促す（方針B）
  if (carrierNote) carrierNote.style.display = '';
  // モーダルタイトルを切り替え
  const titleEl = document.getElementById('bmModalTitle');
  if (titleEl) titleEl.textContent = isEdit ? '🔖 ブックマークを編集' : '🔖 ブックマークを追加';
  // datalist を既存データから補完（編集可能時のみ）
  if (!lockCarrier) {
    const dl = document.getElementById('bmCarrierDatalist');
    if (dl) {
      // 既存のブックマークの会社名に加え、サブコンのマスターで種別がキャリアの会社も候補に出す
      const carriers = [...new Set([..._bmRows.map(r => r.carrier).filter(Boolean), ...(typeof window.mdCarrierNames === 'function' ? window.mdCarrierNames() : [])])].sort();
      dl.innerHTML = carriers.map(c => `<option value="${escHtml(c)}">`).join('');
    }
  }
  // ファイル添付欄をリセット（編集時は既存の添付があれば表示）
  const fileInput = document.getElementById('bmFormFileInput');
  if (fileInput) fileInput.value = '';
  _bmResetFileState(p.filePath ? { path: p.filePath, name: p.fileName, size: p.fileSize, mime: p.mimeType } : null);
  _bmDismissCarrierSuggest();
  modal.classList.add('open');
  labelEl?.focus();
}

function closeAddBmModal(e) {
  if (e && e.target.id !== 'bmAddModal') return;
  _bmDismissCarrierSuggest();
  document.getElementById('bmAddModal')?.classList.remove('open');
}

// ---------- 会社名の入力支援（種別の自動補完・表記ゆれの提案） ----------
// 完全一致する会社名は元々同じタイルに集約されるので実害はないが、全角/半角・
// 大文字小文字・前後の空白だけが違う「表記ゆれ」は別会社として登録されてしまう
// （＝タイルが分裂する）。入力時点で検知し、揃えるか選べるようにする。
function _bmDominantType(carrier) {
  const rows = _bmRows.filter(r => (r.carrier || '') === carrier);
  if (!rows.length) return null;
  const counts = {};
  rows.forEach(r => { const t = r.carrier_type || 'FCL'; counts[t] = (counts[t] || 0) + 1; });
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
}
function _bmNormCarrier(s) {
  return String(s || '').trim().replace(/[　\s]+/g, ' ').toLowerCase();
}
function _bmFindSimilarCarrier(input) {
  const norm = _bmNormCarrier(input);
  if (!norm) return null;
  const carriers = [...new Set(_bmRows.map(r => r.carrier).filter(Boolean))];
  // 大小文字・空白に加え、全角半角・記号・法人格の違いや、登録済みの別名（同義グループ・略称辞書）も同じ会社とみなす
  const same = c => _bmNormCarrier(c) === norm ||
    (typeof window.nameSame === 'function' && (window.nameSame('carrier', c, input) || window.nameSame('sv', c, input)));
  return carriers.find(c => c !== input && same(c)) || null;
}

let _bmCarrierSuggestEl = null;
function _bmDismissCarrierSuggest() {
  if (_bmCarrierSuggestEl) { _bmCarrierSuggestEl.remove(); _bmCarrierSuggestEl = null; }
}
function _bmShowCarrierSuggest(inputEl, canonical) {
  _bmDismissCarrierSuggest();
  const r = inputEl.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'bm-carrier-suggest';
  el.innerHTML =
    `<span class="bm-carrier-suggest-msg">💡 既存の「${escHtml(canonical)}」と同じ会社では？</span>` +
    `<button type="button" class="bm-carrier-suggest-apply">揃える</button>` +
    `<button type="button" class="bm-carrier-suggest-dismiss" title="このまま登録">✕</button>`;
  el.style.position = 'fixed';
  el.style.left = Math.round(r.left) + 'px';
  el.style.top  = Math.round(r.bottom + 4) + 'px';
  document.body.appendChild(el);
  el.querySelector('.bm-carrier-suggest-apply').addEventListener('click', () => {
    inputEl.value = canonical;
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    _bmDismissCarrierSuggest();
    inputEl.focus();
  });
  el.querySelector('.bm-carrier-suggest-dismiss').addEventListener('click', _bmDismissCarrierSuggest);
  _bmCarrierSuggestEl = el;
}

if (!window._bmCarrierSuggestDelegated) {
  window._bmCarrierSuggestDelegated = true;
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'bmFormCarrier' || e.target.readOnly) return;
    const val = e.target.value.trim();
    if (!val) { _bmDismissCarrierSuggest(); return; }
    // 完全一致する既存会社があれば、その会社の種別を自動補完（リンクごとに種別が
    // バラつき、種別フィルタで一部だけ表示/非表示になる不具合を防ぐ）
    const dom = _bmDominantType(val);
    if (dom) {
      const typeEl = document.getElementById('bmFormType');
      if (typeEl) typeEl.value = dom;
    }
    // 表記ゆれ（全角/半角・大文字小文字・空白差）を検知して提案
    const similar = _bmFindSimilarCarrier(val);
    if (similar) _bmShowCarrierSuggest(e.target, similar);
    else _bmDismissCarrierSuggest();
  });
  document.addEventListener('scroll', _bmDismissCarrierSuggest, true);
}

// ---------- ファイル添付（モーダル内の選択状態） ----------
// existing: 保存済みの添付 {path,name,size,mime} | null
// picked:   モーダルでこれから保存する新しい File | null
// removed:  true なら保存時に既存の添付を削除する
let _bmFileState = { existing: null, picked: null, removed: false };
const BM_FILE_MAX_BYTES = 20 * 1024 * 1024;

function _bmResetFileState(existing) {
  _bmFileState = { existing: existing || null, picked: null, removed: false };
  _bmRenderFileBox();
}

function _bmRenderFileBox() {
  const info  = document.getElementById('bmFileAttachInfo');
  const rmBtn = document.getElementById('bmFileRemoveBtn');
  if (!info) return;
  const st = _bmFileState;
  if (st.picked) {
    info.textContent = `${_bmFileIcon(st.picked.type)} ${st.picked.name}（${_bmFmtFileSize(st.picked.size)}）`;
    info.classList.remove('bm-file-attach-removing');
    if (rmBtn) { rmBtn.hidden = false; rmBtn.textContent = '✕ 選択を取消'; }
  } else if (st.existing && !st.removed) {
    info.textContent = `${_bmFileIcon(st.existing.mime)} ${st.existing.name}${st.existing.size ? '（' + _bmFmtFileSize(st.existing.size) + '）' : ''}`;
    info.classList.remove('bm-file-attach-removing');
    if (rmBtn) { rmBtn.hidden = false; rmBtn.textContent = '✕ 添付を外す'; }
  } else if (st.existing && st.removed) {
    info.textContent = '（保存時にこの添付は削除されます）';
    info.classList.add('bm-file-attach-removing');
    if (rmBtn) { rmBtn.hidden = false; rmBtn.textContent = '↺ 取り消す'; }
  } else {
    info.textContent = '';
    info.classList.remove('bm-file-attach-removing');
    if (rmBtn) rmBtn.hidden = true;
  }
}

function bmOnFilePicked(inputEl) {
  const f = inputEl.files && inputEl.files[0];
  inputEl.value = '';   // 同じファイルの再選択でも change が発火するようにクリア
  if (!f) return;
  if (f.size > BM_FILE_MAX_BYTES) {
    quoteShowToast('⚠️ ' + f.name + ' は20MB超のため添付できません', 'warn', 5000);
    return;
  }
  _bmFileState.picked  = f;
  _bmFileState.removed = false;
  _bmRenderFileBox();
}

function bmClearFilePick() {
  const st = _bmFileState;
  if (st.picked) st.picked = null;
  else if (st.existing) st.removed = !st.removed;
  _bmRenderFileBox();
}

// 署名付きURLを取得して開く共通処理。BOOKMARK タブ（_bmRows 経由）と見積タブの
// QSP チップ（file_path を直接渡す）の両方から呼べるよう分離してある。
async function _bmOpenSignedFile(path) {
  if (!path) return;
  const db = window.SupabaseClient;
  if (!db) return;
  const { data, error } = await db.storage.from('bookmark-files').createSignedUrl(path, 120);
  if (error || !data) {
    const msg = /schema cache|does not exist|not find|bucket/i.test(error?.message || '')
      ? '⚠️ ファイルStorageが未作成です（docs/sql/bookmarks-files.sql を実行してください）'
      : '⚠️ ファイルを開けませんでした：' + (error?.message || '');
    quoteShowToast(msg, 'warn', 8000);
    return;
  }
  window.open(data.signedUrl, '_blank', 'noopener');
}

async function bmOpenFile(id) {
  const r = _bmRows.find(row => row.id === id);
  if (!r || !r.file_path) return;
  await _bmOpenSignedFile(r.file_path);
}

// 見積タブの QSP チップなど、_bmRows を経由せず file_path を直接持っている場所から使う。
function bmOpenFilePath(encodedPath) {
  _bmOpenSignedFile(decodeURIComponent(encodedPath));
}

async function saveBm() {
  const db = window.SupabaseClient;
  if (!db) return;
  const id      = document.getElementById('bmFormId')?.value              || null;
  const label   = document.getElementById('bmFormLabel')?.value.trim();
  const urlRaw  = document.getElementById('bmFormUrl')?.value.trim()    || null;
  // URL は http/https だけ許可（javascript: などは、クリックした人の画面の中でプログラムが動いてしまうため保存させない）。
  // 「example.com」のようにスキームが無い入力は https:// を補う
  const url     = urlRaw ? SharedFmt.httpUrl(urlRaw) : null;
  const type    = document.getElementById('bmFormType')?.value           || 'general';
  const carrier = document.getElementById('bmFormCarrier')?.value.trim() || null;
  const fn      = document.getElementById('bmFormFunction')?.value;
  const note    = document.getElementById('bmFormNote')?.value.trim()   || null;

  if (!label) { quoteShowToast('⚠️ ラベルを入力してください', 'warn'); return; }
  if (urlRaw && !url) { quoteShowToast('⚠️ この URL は安全でない書き方のため保存できません（http:// か https:// で始まる URL にしてください。空白や引用符は使えません）', 'warn', 6500); return; }
  // 機能カテゴリは任意。未選択は「未分類」で登録し、後から整理できるようにする。
  const fnVal = fn || '未分類';

  // 新規追加のとき、同じ会社・同じURLが登録済みなら知らせて、続けるか選んでもらう
  // （機能ラベルを変えて同じURLを登録する運用もあるため、止めずに確認だけする）。
  // 調べるのに失敗しても保存は止めない。
  if (!id && url) {
    try {
      let q = db.from('bookmarks').select('id, label, function').eq('url', url);
      q = carrier ? q.eq('carrier', carrier) : q.is('carrier', null);
      const { data: dups } = await q.limit(5);
      if (dups && dups.length && typeof uiConfirm === 'function') {
        const names = dups.map(d => '「' + (d.label || '') + '」（' + (d.function || '未分類') + '）');
        const ok = await uiConfirm({
          title: '同じ会社・同じURLのブックマークがあります',
          lines: ['すでに登録されています：' + names.join('、'),
                  'それでも新しく追加しますか？（あとから「重複の統合」で整理もできます）'],
          okLabel: 'それでも追加',
        });
        if (!ok) return;
      }
    } catch (e) { /* 重複確認に失敗しても保存は続ける */ }
  }

  const btn = document.getElementById('bmSaveBtn');
  if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }

  // 添付ファイルの変更を反映（新規選択のアップロード／削除フラグ）。
  // effectiveId は新規行にも先んじて割り振り、Storage パスに使う。
  const effectiveId = id || crypto.randomUUID();
  let fileFields = {};             // 変更が無ければキー自体を含めない（既存の添付を保持）
  let oldFilePathToRemove = null;  // 差し替え・削除された旧ファイル（DB成功後に除去）
  if (_bmFileState.picked) {
    const file = _bmFileState.picked;
    const nm   = file.name || 'file';
    const dot  = nm.lastIndexOf('.');
    const ext  = dot >= 0 ? nm.slice(dot).replace(/[^A-Za-z0-9.]/g, '') : '';
    const base = (dot >= 0 ? nm.slice(0, dot) : nm).replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_{2,}/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'file';
    const path = effectiveId + '/' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '_' + base + ext;
    const up = await db.storage.from('bookmark-files').upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (up.error) {
      if (btn) { btn.disabled = false; btn.textContent = '保存'; }
      const msg = /schema cache|does not exist|not find|bucket/i.test(up.error.message || '')
        ? '⚠️ ファイルStorageが未作成です（docs/sql/bookmarks-files.sql を実行してください）'
        : '⚠️ ファイルのアップロードに失敗：' + up.error.message;
      quoteShowToast(msg, 'warn', 8000);
      return;
    }
    fileFields = { file_path: path, file_name: file.name, file_size: file.size, mime_type: file.type || null };
    if (_bmFileState.existing) oldFilePathToRemove = _bmFileState.existing.path;
  } else if (_bmFileState.removed && _bmFileState.existing) {
    fileFields = { file_path: null, file_name: null, file_size: null, mime_type: null };
    oldFilePathToRemove = _bmFileState.existing.path;
  }

  const { data: sd } = await db.auth.getSession();
  let error;
  if (id) {
    // 編集（UPDATE）。.select() を付けて「実際に更新された行」を取得する。
    // RLS の UPDATE ポリシーが無い等で 0 行更新の場合、Supabase は error=null を返すため、
    // ここで行数を検査し「成功」と誤表示せず警告を出す。
    const res = await db.from('bookmarks').update({
      label, url, carrier_type: type, carrier, function: fnVal, note, ...fileFields,
    }).eq('id', id).select();
    error = res.error;
    if (!error && (!res.data || res.data.length === 0)) {
      if (btn) { btn.disabled = false; btn.textContent = '保存'; }
      quoteShowToast('⚠️ 更新されませんでした（権限不足の可能性）。管理者に bookmarks の UPDATE ポリシーをご確認ください', 'warn', 8000);
      if (fileFields.file_path) { try { await db.storage.from('bookmark-files').remove([fileFields.file_path]); } catch (e) {} }
      return;
    }
    // URL を変更した場合、過去の「確認済み」記録は無効化（リンク先が変わったため）
    if (!error) {
      const oldRow = _bmRows.find(r => r.id === id);
      if (oldRow && (oldRow.url || '') !== (url || '')) {
        await db.from('bookmark_verifications').delete().eq('bookmark_id', id);
      }
    }
  } else {
    // 新規（INSERT）。id は上で採番済み（添付ファイルの Storage パスと一致させるため）
    ({ error } = await db.from('bookmarks').insert({
      id: effectiveId, label, url, carrier_type: type, carrier, function: fnVal, note,
      created_by: sd?.session?.user?.email || null, ...fileFields,
    }));
  }

  if (btn) { btn.disabled = false; btn.textContent = '保存'; }

  if (error) {
    quoteShowToast('⚠️ 保存エラー：' + error.message, 'warn', 6000);
    // アップロード済みだが DB 書き込みに失敗した場合、孤立ファイルを削除しておく
    if (fileFields.file_path) { try { await db.storage.from('bookmark-files').remove([fileFields.file_path]); } catch (e) {} }
    return;
  }
  // 差し替え・削除された旧ファイルを Storage から除去（ベストエフォート）
  if (oldFilePathToRemove) { try { await db.storage.from('bookmark-files').remove([oldFilePathToRemove]); } catch (e) {} }
  quoteShowToast(id ? '✅ 更新しました' : '✅ ブックマークを追加しました', 'success', 3000);
  document.getElementById('bmAddModal')?.classList.remove('open');

  // A-2: ローカルキャッシュを即時更新して QSP チップを同期的に再描画
  if (id) {
    // 編集: キャッシュ内の同 ID エントリを新データで置換
    Object.keys(window._qspBmCache).forEach(name => {
      window._qspBmCache[name] = window._qspBmCache[name].map(b =>
        b.id === id ? { ...b, label, url, carrier, note } : b
      );
    });
  } else if (carrier && url) {
    // 追加: キャリアのキャッシュに即時追記
    if (!Array.isArray(window._qspBmCache[carrier])) window._qspBmCache[carrier] = [];
    const dup = window._qspBmCache[carrier].some(b => b.url === url && b.label === label);
    if (!dup) window._qspBmCache[carrier].push({ id: '_local_' + Date.now(), label, url, carrier, note });
  }
  if (typeof window.renderQuoteMilestones === 'function') window.renderQuoteMilestones();
  if (typeof window.lcRefreshBmChips      === 'function') window.lcRefreshBmChips();

  // A-1: バックグラウンドで Supabase から正確なデータを再同期
  if (carrier && typeof window.fetchCarrierBmsForQSP === 'function') {
    _qspBmLastKey = '';
    const targets = Object.keys(window._qspBmCache).length
      ? Object.keys(window._qspBmCache)
      : [carrier];
    window.fetchCarrierBmsForQSP(targets);
  }
  _bmLoad();
}

async function bmDelete(id) {
  if (!confirm('このブックマークを削除しますか？')) return;
  const db = window.SupabaseClient;
  if (!db) return;
  const target = _bmRows.find(r => r.id === id);
  const { error } = await db.from('bookmarks').delete().eq('id', id);
  if (error) { quoteShowToast('⚠️ 削除エラー：' + error.message, 'warn'); return; }
  if (target?.file_path) { try { await db.storage.from('bookmark-files').remove([target.file_path]); } catch (e) {} }
  quoteShowToast('✅ 削除しました', 'success', 2000);
  _bmRows = _bmRows.filter(r => r.id !== id);
  _bmRowsChanged();
  _bmApply();
  if (typeof window.lcRefreshBmChips === 'function') window.lcRefreshBmChips();
}

// タイル見出しから、そのキャリアの全ブックマークの種別（carrier_type）を一括変更する。
// 誤った種別（例：LCL キャリアを FCL に設定）を後から戻せるようにするための機能。
async function bmRetypeCarrier(carrier, newType) {
  const db = window.SupabaseClient;
  if (!db || !carrier) return;
  const targets = _bmRows.filter(r => (r.carrier || '') === carrier);
  if (!targets.length) return;
  if (targets[0].carrier_type === newType) return;   // 変化なし
  const labelMap = _BM_TYPE_SUB;
  if (!confirm(`「${carrier}」の ${targets.length} 件すべての種別を「${labelMap[newType] || newType}」に変更しますか？`)) {
    _bmApply();   // キャンセル時はドロップダウンの表示を元に戻す
    return;
  }
  const { data, error } = await db.from('bookmarks')
    .update({ carrier_type: newType }).eq('carrier', carrier).select();
  if (error) {
    quoteShowToast('⚠️ 種別の変更に失敗：' + error.message, 'warn', 6000);
    _bmApply();
    return;
  }
  if (!data || !data.length) {
    quoteShowToast('⚠️ 変更されませんでした（権限不足の可能性）', 'warn', 7000);
    _bmApply();
    return;
  }
  _bmRows.forEach(r => { if ((r.carrier || '') === carrier) r.carrier_type = newType; });
  quoteShowToast(`✅ 「${carrier}」の種別を変更しました（${data.length}件）`, 'success', 3000);
  _bmApply();
  if (typeof window.lcRefreshBmChips === 'function') window.lcRefreshBmChips();
}

// リンク確認バッジのクリック：自分の「確認済み」を追加 / 取消する。
async function bmToggleVerify(id) {
  const db = window.SupabaseClient;
  if (!db) return;
  if (!_bmMyEmail) { quoteShowToast('⚠️ 記録にはログインが必要です', 'warn'); return; }
  const list    = _bmVerif[id] || [];
  const mineIdx = list.findIndex(v => v.checked_by === _bmMyEmail);
  if (mineIdx >= 0) {
    // 取消
    const { error } = await db.from('bookmark_verifications')
      .delete().eq('bookmark_id', id).eq('checked_by', _bmMyEmail);
    if (error) { quoteShowToast('⚠️ 取消に失敗：' + error.message, 'warn', 6000); return; }
    list.splice(mineIdx, 1);
    _bmVerif[id] = list;
    quoteShowToast('確認を取り消しました', 'info', 2000);
  } else {
    // 追加
    const { data, error } = await db.from('bookmark_verifications')
      .insert({ bookmark_id: id, checked_by: _bmMyEmail }).select();
    if (error) {
      const m = error.message || '不明なエラー';
      let msg;
      if (/schema cache|could not find the table/i.test(m)) {
        msg = '⚠️ テーブルは作成済みですが反映待ちです。Supabaseで「NOTIFY pgrst, \'reload schema\';」を実行するか、少し待って再読み込みしてください';
      } else if (/does not exist/i.test(m) && /relation|table/i.test(m)) {
        msg = '⚠️ 確認テーブル未作成です（docs/sql/bookmarks-verifications.sql を実行してください）';
      } else if (/row-level security|violates row-level/i.test(m)) {
        msg = '⚠️ RLSで拒否されました：' + m;
      } else {
        msg = '⚠️ 記録に失敗：' + m;
      }
      console.error('[bmToggleVerify] insert error:', error);
      quoteShowToast(msg, 'warn', 9000);
      return;
    }
    list.push((data && data[0]) || { bookmark_id: id, checked_by: _bmMyEmail, checked_at: new Date().toISOString() });
    _bmVerif[id] = list;
    quoteShowToast('✅ 「確認済み」に記録しました', 'success', 2500);
  }
  _bmHideNoteTip();
  _bmApply();
}

// 社名の変更・統合：あるキャリアの全リンクの会社名を別名に付け替える。
// 既存の社名を入力すると、その会社へ統合される（英語/和文の分裂解消用）。
let _bmRenameFrom = '';

function openBmRename(carrier) {
  const modal = document.getElementById('bmRenameModal');
  if (!modal || !carrier) return;
  _bmRenameFrom = carrier;
  const n = _bmRows.filter(r => (r.carrier || '') === carrier).length;
  const fromEl  = document.getElementById('bmRenameFrom');
  const cntEl   = document.getElementById('bmRenameCount');
  const input   = document.getElementById('bmRenameInput');
  if (fromEl) fromEl.textContent = carrier;
  if (cntEl)  cntEl.textContent  = n;
  if (input)  input.value = '';
  const dl = document.getElementById('bmRenameDatalist');
  if (dl) {
    const carriers = [...new Set(_bmRows.map(r => r.carrier).filter(Boolean))]
      .filter(c => c !== carrier).sort();
    dl.innerHTML = carriers.map(c => `<option value="${escHtml(c)}">`).join('');
  }
  modal.classList.add('open');
  input?.focus();
}

function closeBmRename(e) {
  if (e && e.target.id !== 'bmRenameModal') return;
  document.getElementById('bmRenameModal')?.classList.remove('open');
}

async function bmDoRename() {
  const db = window.SupabaseClient;
  if (!db) return;
  const from = _bmRenameFrom;
  const to   = document.getElementById('bmRenameInput')?.value.trim();
  if (!from || !to) { quoteShowToast('⚠️ 新しい社名を入力してください', 'warn'); return; }
  if (to === from) { closeBmRename(); return; }
  const targets  = _bmRows.filter(r => (r.carrier || '') === from);
  const merging  = _bmRows.some(r => (r.carrier || '') === to);
  const msg = merging
    ? `「${from}」の ${targets.length} 件を「${to}」に統合します。よろしいですか？`
    : `「${from}」の ${targets.length} 件の社名を「${to}」に変更します。よろしいですか？`;
  if (!confirm(msg)) return;

  const { data, error } = await db.from('bookmarks')
    .update({ carrier: to }).eq('carrier', from).select();
  if (error) { quoteShowToast('⚠️ 変更に失敗：' + error.message, 'warn', 6000); return; }
  if (!data || !data.length) {
    quoteShowToast('⚠️ 変更されませんでした（権限不足の可能性）', 'warn', 7000); return;
  }
  _bmRows.forEach(r => { if ((r.carrier || '') === from) r.carrier = to; });
  quoteShowToast(
    merging ? `✅ 「${to}」に統合しました（${data.length}件）` : `✅ 社名を「${to}」に変更しました（${data.length}件）`,
    'success', 3000
  );
  closeBmRename();
  _bmApply();
  if (typeof window.lcRefreshBmChips === 'function') window.lcRefreshBmChips();
}

// ---------- 会社間の関係性（代理店関係など・統合ではない） ----------
let _bmRelFrom = '';

function openBmRelation(carrier) {
  const modal = document.getElementById('bmRelationModal');
  if (!modal || !carrier) return;
  _bmRelFrom = carrier;
  const fromEl  = document.getElementById('bmRelFrom');
  const input   = document.getElementById('bmRelInput');
  const labelEl = document.getElementById('bmRelLabel');
  if (fromEl)  fromEl.textContent = carrier;
  if (input)   input.value = '';
  if (labelEl) labelEl.value = '代理店';
  const dl = document.getElementById('bmRelDatalist');
  if (dl) {
    const carriers = [...new Set(_bmRows.map(r => r.carrier).filter(Boolean))]
      .filter(c => c !== carrier).sort();
    dl.innerHTML = carriers.map(c => `<option value="${escHtml(c)}">`).join('');
  }
  modal.classList.add('open');
  input?.focus();
}

function closeBmRelation(e) {
  if (e && e.target.id !== 'bmRelationModal') return;
  document.getElementById('bmRelationModal')?.classList.remove('open');
}

async function bmDoAddRelation() {
  const db = window.SupabaseClient;
  if (!db) return;
  const a     = _bmRelFrom;
  const b     = (document.getElementById('bmRelInput')?.value || '').trim();
  const label = (document.getElementById('bmRelLabel')?.value || '').trim() || '代理店';
  if (!a || !b) { quoteShowToast('⚠️ 関連する会社名を入力してください', 'warn'); return; }
  if (a === b)  { quoteShowToast('⚠️ 同じ会社名は登録できません', 'warn'); return; }
  // 既存の関係（順不同）があればラベルを更新、無ければ新規追加
  const existing = _bmRelAll.find(r =>
    (r.carrier_a === a && r.carrier_b === b) || (r.carrier_a === b && r.carrier_b === a));
  const { data: sd } = await db.auth.getSession();
  let error;
  if (existing) {
    ({ error } = await db.from('carrier_relations').update({ label }).eq('id', existing.id));
  } else {
    ({ error } = await db.from('carrier_relations').insert({
      carrier_a: a, carrier_b: b, label, created_by: sd?.session?.user?.email || null,
    }));
  }
  if (error) {
    const msg = /schema cache|could not find the table|does not exist/i.test(error.message || '')
      ? '⚠️ テーブル未作成です（docs/sql/carrier-relations.sql を実行してください）'
      : '⚠️ 登録に失敗：' + error.message;
    quoteShowToast(msg, 'warn', 8000);
    return;
  }
  quoteShowToast(`✅ 「${a}」と「${b}」を${label}として結びつけました`, 'success', 3000);
  closeBmRelation();
  await bmEnsureRelLoaded(true);
  _bmApply();
  if (typeof window.lcRefreshBmChips === 'function') window.lcRefreshBmChips();
}

async function bmRemoveRelation(id) {
  const db = window.SupabaseClient;
  if (!db) return;
  if (!confirm('この関係を解除しますか？（双方のブックマークはそのまま残ります）')) return;
  const { error } = await db.from('carrier_relations').delete().eq('id', id);
  if (error) { quoteShowToast('⚠️ 解除に失敗：' + error.message, 'warn', 6000); return; }
  _bmRelAll = _bmRelAll.filter(r => r.id !== id);
  quoteShowToast('✅ 関係を解除しました', 'success', 2000);
  _bmApply();
  if (typeof window.lcRefreshBmChips === 'function') window.lcRefreshBmChips();
}

// ---------- 連絡先（担当者を複数登録可） ----------
let _bmContactCarrier = '';
let _bmContactDraft   = [];   // モーダル編集中の担当者 [{ id, person_name, department, phone, email, note }]
let _bmContactOrigIds = [];   // モーダルを開いた時点で DB にあった id（削除対象の判定用）

function _bmContactBlank() {
  return { id: crypto.randomUUID(), person_name: '', department: '', phone: '', email: '', note: '' };
}

function openBmContact(carrier) {
  const modal = document.getElementById('bmContactModal');
  if (!modal || !carrier) return;
  _bmContactCarrier = carrier;
  const existing = bmGetContacts(carrier);
  _bmContactOrigIds = existing.map(c => c.id);
  _bmContactDraft = existing.map(c => ({
    id: c.id, person_name: c.person_name || '', department: c.department || '',
    phone: c.phone || '', email: c.email || '', note: c.note || '',
  }));
  if (!_bmContactDraft.length) _bmContactDraft.push(_bmContactBlank());
  const nameEl = document.getElementById('bmContactCarrierName');
  if (nameEl) nameEl.textContent = carrier;
  _bmRenderContactEditor();
  modal.classList.add('open');
  modal.querySelector('.bm-cedit-card input')?.focus();
}

function _bmRenderContactEditor() {
  const wrap = document.getElementById('bmContactList');
  if (!wrap) return;
  if (!_bmContactDraft.length) {
    wrap.innerHTML = '<div class="bm-empty">担当者が登録されていません。下の「＋ 担当者を追加」から登録できます。</div>';
    return;
  }
  const fld = (i, key, label, ph, type, wide) =>
    `<label class="bm-cedit-field${wide ? ' bm-cedit-wide' : ''}"><span>${label}</span>` +
    `<input type="${type || 'text'}" class="bm-form-input" value="${escHtml(_bmContactDraft[i][key])}" placeholder="${ph}"` +
    ` oninput="bmContactSetField(${i},'${key}',this.value)"></label>`;
  wrap.innerHTML = _bmContactDraft.map((c, i) =>
    `<div class="bm-cedit-card">` +
      `<div class="bm-cedit-head"><span class="bm-cedit-no">担当者 ${i + 1}</span>` +
      `<button type="button" class="bm-cedit-del" onclick="bmContactRemoveEntry(${i})" title="この担当者を削除">🗑 削除</button></div>` +
      `<div class="bm-cedit-grid">` +
        fld(i, 'person_name', '担当名', '例：田中 太郎') +
        fld(i, 'department',  '部署名', '例：営業部') +
        fld(i, 'phone',       '電話番号', '例：03-1234-5678', 'tel') +
        fld(i, 'email',       'メールアドレス', '例：tanaka@example.com', 'email') +
        fld(i, 'note',        'メモ', '例：緊急時は携帯へ', 'text', true) +
      `</div>` +
    `</div>`
  ).join('');
}

function bmContactSetField(i, field, value) {
  if (_bmContactDraft[i]) _bmContactDraft[i][field] = value;
}

function bmContactAddEntry() {
  _bmContactDraft.push(_bmContactBlank());
  _bmRenderContactEditor();
  const cards = document.querySelectorAll('#bmContactList .bm-cedit-card');
  const last = cards[cards.length - 1];
  if (last) { last.scrollIntoView({ block: 'nearest' }); last.querySelector('input')?.focus(); }
}

function bmContactRemoveEntry(i) {
  _bmContactDraft.splice(i, 1);
  _bmRenderContactEditor();
}

function closeBmContact(e) {
  if (e && e.target.id !== 'bmContactModal') return;
  document.getElementById('bmContactModal')?.classList.remove('open');
}

function _bmContactErrMsg(error) {
  const m = error?.message || '';
  if (/duplicate key|unique constraint|schema cache|column|could not find the table|does not exist/i.test(m)) {
    return '⚠️ 連絡先テーブルが複数登録に未対応です（docs/sql/carrier-contacts.sql を再実行してください）';
  }
  return '⚠️ 保存に失敗：' + m;
}

async function bmDoSaveContact() {
  const db = window.SupabaseClient;
  if (!db) return;
  const carrier = _bmContactCarrier;
  if (!carrier) return;
  const { data: sd } = await db.auth.getSession();
  const email = sd?.session?.user?.email || null;
  const now = new Date().toISOString();
  const t = (v) => (v || '').trim() || null;
  // 全項目が空の担当者カードは登録しない（＝空のまま保存すれば削除扱い）
  const rows = _bmContactDraft
    .map(c => ({
      id: c.id, carrier,
      person_name: t(c.person_name), department: t(c.department),
      phone: t(c.phone), email: t(c.email), note: t(c.note),
    }))
    .filter(r => r.person_name || r.department || r.phone || r.email || r.note)
    .map((r, i) => ({ ...r, sort_order: i, updated_by: email, updated_at: now }));
  const keepIds   = new Set(rows.map(r => r.id));
  const deleteIds = _bmContactOrigIds.filter(id => !keepIds.has(id));
  if (!rows.length && !deleteIds.length) { closeBmContact(); return; }

  if (rows.length) {
    const { error } = await db.from('carrier_contacts').upsert(rows, { onConflict: 'id' });
    if (error) { quoteShowToast(_bmContactErrMsg(error), 'warn', 8000); return; }
  }
  if (deleteIds.length) {
    const { error } = await db.from('carrier_contacts').delete().in('id', deleteIds);
    if (error) { quoteShowToast('⚠️ 削除に失敗：' + error.message, 'warn', 6000); }
  }
  await bmEnsureContactsLoaded(true);
  quoteShowToast('✅ 連絡先を保存しました', 'success', 2500);
  closeBmContact();
  _bmApply();
}

function bmEdit(id) {
  const r = _bmRows.find(row => row.id === id);
  if (!r) return;
  openAddBmModal({
    id:       r.id,
    label:    r.label,
    url:      r.url     || '',
    type:     r.carrier_type || 'FCL',
    carrier:  r.carrier  || '',
    fn:       r.function || '',
    note:     r.note     || '',
    filePath: r.file_path || '',
    fileName: r.file_name || '',
    fileSize: r.file_size || 0,
    mimeType: r.mime_type || '',
  });
}

// ---------- 内蔵船会社リンクのシード（全面クラウド移行・フェーズ2） ----------
// data/carriers.js の内蔵DB（FCL/LCL/AIR）＋ CARRIER_LINK_DEFS を、
// 見積タブのチップと同じ変換（getCarrierLinkData 相当）で bookmarks 行へ展開する。
// 既存行（同 carrier + url）はスキップするので、重複投入しても安全（冪等）。
function _buildCarrierSeedRows() {
  const rows = [];
  // ラベル先頭の絵文字・記号を除去（'🗓 スケジュール' → 'スケジュール'）
  const clean = (s) => String(s || '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
  // 文字列 or 関数 or null を URL に解決（conditions.js の _resolveCarrierUrl と同等）
  const resolve = (v) => {
    if (!v) return null;
    try { return typeof v === 'function' ? v() : v; } catch (e) { return null; }
  };
  const defs = (typeof CARRIER_LINK_DEFS !== 'undefined') ? CARRIER_LINK_DEFS : {};
  const sets = [
    { type: 'FCL', db: (typeof CARRIERS     !== 'undefined') ? CARRIERS     : null, defs: defs.fcl || [] },
    { type: 'LCL', db: (typeof CARRIERS_LCL !== 'undefined') ? CARRIERS_LCL : null, defs: defs.lcl || [] },
    { type: 'AIR', db: (typeof CARRIERS_AIR !== 'undefined') ? CARRIERS_AIR : null, defs: defs.air || [] },
  ];
  sets.forEach(({ type, db, defs }) => {
    if (!db) return;
    Object.keys(db).forEach((name) => {
      const c = db[name];
      defs.forEach((d) => {
        const url = resolve(c[d.key]);
        if (!url || typeof url !== 'string' || !/^https?:/i.test(url)) return;
        const cl = clean(d.label);
        // 機能カテゴリは編集モーダルの <select> 固定値に合わせる。推測できないものは「その他」
        const fn = _inferBmFunction(d.label) || 'その他';
        const note = (d.noteKey && c[d.noteKey]) ? c[d.noteKey] : null;
        rows.push({ label: `${name} ${cl}`.trim(), url, carrier_type: type, carrier: name, function: fn, note });
      });
    });
  });
  return rows;
}

async function seedCarrierBookmarks() {
  const db = window.SupabaseClient;
  if (!db) { quoteShowToast('⚠️ DB接続が未初期化です', 'warn'); return; }
  const { data: sd } = await db.auth.getSession();
  const email = sd?.session?.user?.email;
  if (!email) { quoteShowToast('⚠️ 取り込みにはログインが必要です', 'warn'); return; }

  const btn = document.getElementById('bmSeedBtn');
  if (btn) { btn.disabled = true; btn.textContent = '取り込み中…'; }
  const restore = () => { if (btn) { btn.disabled = false; btn.textContent = '🌱 内蔵リンク取込'; } };

  // 最新の既存行で重複判定（carrier + url）
  const { data: existing, error: e0 } = await db.from('bookmarks').select('carrier,url');
  if (e0) { quoteShowToast('⚠️ 既存取得エラー：' + e0.message, 'warn', 6000); restore(); return; }
  const seen = new Set((existing || []).map((r) => (r.carrier || '') + ' ' + (r.url || '')));

  const all = _buildCarrierSeedRows();
  const within = new Set();
  const fresh = [];
  all.forEach((r) => {
    const k = (r.carrier || '') + ' ' + (r.url || '');
    if (seen.has(k) || within.has(k)) return;
    within.add(k);
    fresh.push(r);
  });

  if (!fresh.length) {
    quoteShowToast('✅ すべて取り込み済みです（新規リンクなし）', 'info', 4000);
    restore();
    return;
  }
  const ok = confirm(
    `内蔵の船会社リンク ${all.length} 件のうち、未登録の ${fresh.length} 件をチーム共有ブックマークに取り込みます。\n` +
    `（既存と重複する ${all.length - fresh.length} 件はスキップ）\n\n取り込みますか？`
  );
  if (!ok) { restore(); return; }

  const payload = fresh.map((r) => ({ ...r, created_by: email }));
  let inserted = 0, failed = 0;
  for (let i = 0; i < payload.length; i += 100) {
    const chunk = payload.slice(i, i + 100);
    const { error } = await db.from('bookmarks').insert(chunk);
    if (error) { failed += chunk.length; } else { inserted += chunk.length; }
  }
  restore();
  quoteShowToast(
    `🌱 取り込み完了：${inserted} 件を追加${failed ? `（失敗 ${failed} 件）` : ''}`,
    failed ? 'warn' : 'success', 6000
  );
  _bmLoad();
}

// ---------- 変更履歴ビュー（フェーズ4） ----------
// bookmark_history（フェーズ1の自動記録トリガー）を新しい順に表示。
const _BM_HIST_FIELDS = [
  { k: 'label',        n: 'ラベル' },
  { k: 'url',          n: 'URL' },
  { k: 'carrier',      n: '会社名' },
  { k: 'carrier_type', n: '種別' },
  { k: 'function',     n: '機能' },
  { k: 'note',         n: 'メモ' },
];

function _bmFmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d)) return escHtml(String(ts));
  return d.toLocaleString('ja-JP', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

function _bmHistDiff(oldData, newData) {
  const o = oldData || {}, n = newData || {};
  const parts = [];
  _BM_HIST_FIELDS.forEach(({ k, n: name }) => {
    const ov = o[k] == null ? '' : String(o[k]);
    const nv = n[k] == null ? '' : String(n[k]);
    if (ov === nv) return;
    parts.push(
      `<div class="bm-hist-field"><span class="bm-hist-fname">${name}</span>` +
      `<span class="bm-hist-old">${ov ? escHtml(ov) : '（空）'}</span>` +
      `<span class="bm-hist-arrow">→</span>` +
      `<span class="bm-hist-new">${nv ? escHtml(nv) : '（空）'}</span></div>`
    );
  });
  return parts.join('');
}

async function openBmHistory() {
  const modal = document.getElementById('bmHistModal');
  const list  = document.getElementById('bmHistList');
  if (!modal || !list) return;
  modal.classList.add('open');
  list.innerHTML = '<div class="bm-empty">読み込み中…</div>';

  const db = window.SupabaseClient;
  if (!db) { list.innerHTML = '<div class="bm-empty">⚠️ DB接続が未初期化です</div>'; return; }
  const { data, error } = await db
    .from('bookmark_history')
    .select('*')
    .order('changed_at', { ascending: false })
    .limit(200);
  if (error) {
    list.innerHTML = '<div class="bm-empty">⚠️ 取得エラー：' + escHtml(error.message) +
      '<br><small>（履歴テーブル未作成の場合は docs/sql/bookmarks-migration.sql を実行してください）</small></div>';
    return;
  }
  if (!data || !data.length) {
    list.innerHTML = '<div class="bm-empty">変更履歴はまだありません</div>';
    return;
  }

  const ACT = {
    INSERT: { cls: 'ins', label: '追加' },
    UPDATE: { cls: 'upd', label: '更新' },
    DELETE: { cls: 'del', label: '削除' },
  };
  list.innerHTML = data.map((h) => {
    const a = ACT[h.action] || { cls: '', label: h.action || '' };
    const snap = h.new_data || h.old_data || {};
    const title = snap.label || '(無題)';
    const meta = [snap.carrier, snap.function].filter(Boolean).join('・');
    let body = '';
    if (h.action === 'UPDATE') {
      body = _bmHistDiff(h.old_data, h.new_data) || '<div class="bm-hist-field bm-hist-nodiff">（表示対象の変更なし）</div>';
    } else if (h.action === 'INSERT') {
      body = snap.url ? `<div class="bm-hist-field"><span class="bm-hist-new">${escHtml(snap.url)}</span></div>` : '';
    } else if (h.action === 'DELETE') {
      body = snap.url ? `<div class="bm-hist-field"><span class="bm-hist-old">${escHtml(snap.url)}</span></div>` : '';
    }
    return `<div class="bm-hist-item">
      <div class="bm-hist-row1">
        <span class="bm-hist-act bm-hist-act-${a.cls}">${a.label}</span>
        <span class="bm-hist-title">${escHtml(title)}</span>
        ${meta ? `<span class="bm-hist-meta">${escHtml(meta)}</span>` : ''}
      </div>
      <div class="bm-hist-row2">
        <span class="bm-hist-who">${escHtml(h.changed_by || '不明')}</span>
        <span class="bm-hist-when">${_bmFmtTime(h.changed_at)}</span>
      </div>
      ${body ? `<div class="bm-hist-body">${body}</div>` : ''}
    </div>`;
  }).join('');
}

function closeBmHistory(e) {
  if (e && e.target.id !== 'bmHistModal') return;
  document.getElementById('bmHistModal')?.classList.remove('open');
}

// ---------- 重複の統合・削除 ----------
// 同じキャリア＋URL（URL が無い場合はキャリア＋ラベル）を重複とみなしてグループ化し、
// 「1件を残して他を統合・削除」できるようにする。誤って二重登録した場合の整理用。
let _bmDupGroups = [];

function _bmDupKey(r) {
  const c = r.carrier || '';
  return r.url ? c + ' U:' + r.url.trim() : c + ' L:' + (r.label || '');
}

function _bmFindDuplicates() {
  const map = new Map();
  _bmRows.forEach(r => {
    const k = _bmDupKey(r);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  });
  return [...map.values()].filter(g => g.length > 1);
}

// 残す1件の既定（情報量が多い＝メモ有り・機能が未分類でない・ラベル有り。同点は作成が古い方）
function _bmKeeperId(group) {
  const score = r => (r.note ? 2 : 0) + (r.function && r.function !== '未分類' ? 1 : 0) + (r.label ? 1 : 0);
  let best = group[0];
  group.forEach(r => {
    const s = score(r), bs = score(best);
    if (s > bs || (s === bs && (r.created_at || '') < (best.created_at || ''))) best = r;
  });
  return best.id;
}

function openBmDedup() {
  const modal = document.getElementById('bmDedupModal');
  const list  = document.getElementById('bmDedupList');
  if (!modal || !list) return;
  modal.classList.add('open');
  _bmDupGroups = _bmFindDuplicates();
  if (!_bmDupGroups.length) {
    list.innerHTML = '<div class="bm-empty">重複は見つかりませんでした 🎉</div>';
    return;
  }
  list.innerHTML = _bmDupGroups.map((g, idx) => {
    const keepId  = _bmKeeperId(g);
    const carrier = g[0].carrier || '汎用';
    const head = SharedFmt.httpUrl(g[0].url)
      ? `<a href="${escHtml(SharedFmt.httpUrl(g[0].url))}" target="_blank" rel="noopener">${escHtml(g[0].url)}</a>`
      : `<span>${escHtml(g[0].label || '(無題)')}</span>`;
    const rows = g.map(r => `
      <label class="bm-dup-item">
        <input type="radio" name="dedup-${idx}" value="${escHtml(r.id)}"${r.id === keepId ? ' checked' : ''}>
        <span class="bm-dup-fn">${escHtml(r.function || '未分類')}</span>
        <span class="bm-dup-label">${escHtml(r.label || '(無題)')}</span>
        ${r.note ? `<span class="bm-dup-note" title="${escHtml(r.note)}">💬</span>` : ''}
      </label>`).join('');
    return `<div class="bm-dup-group">
      <div class="bm-dup-head"><span class="bm-dup-carrier">${escHtml(carrier)}</span> ${head} <span class="bm-dup-count">${g.length}件</span></div>
      <div class="bm-dup-hint">残す1件を選択：</div>
      ${rows}
      <button class="bm-dup-merge" onclick="bmDedupMerge(${idx})">選択を残して他を統合・削除</button>
    </div>`;
  }).join('');
}

async function bmDedupMerge(idx) {
  const group = _bmDupGroups[idx];
  if (!group) return;
  const db = window.SupabaseClient;
  if (!db) return;
  const sel    = document.querySelector(`input[name="dedup-${idx}"]:checked`);
  const keepId = sel ? sel.value : _bmKeeperId(group);
  const keeper = group.find(r => r.id === keepId);
  const others = group.filter(r => r.id !== keepId);
  if (!keeper || !others.length) return;
  if (!confirm(`重複 ${others.length} 件を削除し、1件（${keeper.label || '(無題)'}）に統合します。よろしいですか？`)) return;

  // 統合：keeper の空フィールドを others から補完
  const patch = {};
  if (!keeper.note)                                       { const x = others.find(o => o.note); if (x) patch.note = x.note; }
  if (!keeper.function || keeper.function === '未分類')   { const x = others.find(o => o.function && o.function !== '未分類'); if (x) patch.function = x.function; }
  if (!keeper.url)                                        { const x = others.find(o => o.url); if (x) patch.url = x.url; }
  if (!keeper.label)                                      { const x = others.find(o => o.label); if (x) patch.label = x.label; }
  if (Object.keys(patch).length) {
    const { error } = await db.from('bookmarks').update(patch).eq('id', keepId).select();
    if (error) { quoteShowToast('⚠️ 統合(更新)に失敗：' + error.message, 'warn', 6000); return; }
    Object.assign(keeper, patch);
  }

  // 重複削除
  const ids = others.map(o => o.id);
  const { error: delErr } = await db.from('bookmarks').delete().in('id', ids);
  if (delErr) { quoteShowToast('⚠️ 削除に失敗：' + delErr.message, 'warn', 6000); return; }
  _bmRows = _bmRows.filter(r => !ids.includes(r.id));
  _bmRowsChanged();
  quoteShowToast(`✅ ${ids.length}件を統合・削除しました`, 'success', 3000);
  _bmApply();
  if (typeof window.lcRefreshBmChips === 'function') window.lcRefreshBmChips();
  openBmDedup();   // 残りの重複を再表示
}

function closeBmDedup(e) {
  if (e && e.target.id !== 'bmDedupModal') return;
  document.getElementById('bmDedupModal')?.classList.remove('open');
}

// ---------- QSP 用キャリアブックマームフェッチ ----------
// 関連会社（代理店関係など）のブックマークも一緒に取得し、選択中キャリアの
// チップに合わせて表示できるようにする（carrier_relations 経由）。
window.fetchCarrierBmsForQSP = async function (carrierNames) {
  if (!carrierNames || !carrierNames.length) return;
  const key = [...carrierNames].sort().join('\0');
  if (key === _qspBmLastKey) return;
  _qspBmLastKey = key;

  const db = window.SupabaseClient;
  if (!db) return;
  const { data: sd } = await db.auth.getSession();
  if (!sd?.session) return;

  await bmEnsureRelLoaded();
  await bmEnsureClickCounts();
  const expanded = [...carrierNames];
  carrierNames.forEach(n => bmGetRelated(n).forEach(rel => {
    if (!expanded.includes(rel.counterpart)) expanded.push(rel.counterpart);
  }));
  // 別名・代表名で登録されたブックマークも拾う（例：「Ocean Network Express」と入力しても「ONE」のリンクを出す）
  const _BM_FIELDS = ['carrier', 'sv'];
  const _variants = n => (typeof window.nameVariants === 'function' ? window.nameVariants(_BM_FIELDS, n) : [n]);
  const _same = (a, b) => a === b || (typeof window.nameSame === 'function' && _BM_FIELDS.some(f => window.nameSame(f, a, b)));
  const queryNames = [...new Set(expanded.flatMap(_variants))];

  const { data, error } = await db
    .from('bookmarks')
    .select('id, label, url, carrier, carrier_type, function, note, file_path, file_name, file_size, mime_type')
    .in('carrier', queryNames)
    .or('url.not.is.null,file_path.not.is.null');
  if (error) return;

  const cache = {};
  expanded.forEach(n => { cache[n] = []; });
  (data || []).forEach(bm => {
    if (!bm.carrier) return;
    expanded.forEach(n => { if (_same(n, bm.carrier) && !cache[n].includes(bm)) cache[n].push(bm); });
  });
  window._qspBmCache = cache;
  if (typeof window.renderQuoteMilestones === 'function') window.renderQuoteMilestones();
};

// ---------- サブコン見出しの「BOOKMARK」：そのキャリア／サブコンのブックマークを小さなポップアップで見る ----------
// 見積のサブコン別明細の見出し（種別が FCL／LCL／AIR CARRIER のマスター登録済みサブコン）から開く。
// 別名・代表名で登録されたブックマークも拾う。リンクのクリックは通常のチップと同じく記録される（data-bm-click）。
let _svBmPop = null;
function _svBmPopClose() {
  if (_svBmPop) { _svBmPop.remove(); _svBmPop = null; }
  document.removeEventListener('mousedown', _svBmPopOutside, true);
}
function _svBmPopOutside(e) { if (_svBmPop && !_svBmPop.contains(e.target)) _svBmPopClose(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && _svBmPop) _svBmPopClose(); });   // Esc でも閉じる
window.bmHideForCarrier = _svBmPopClose;
window.bmShowForCarrier = async function (name, ev) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  name = String(name || '').trim();
  if (!name) return;
  _svBmPopClose();
  const pop = document.createElement('div');
  pop.className = 'sv-bm-pop';
  pop.innerHTML = `<div class="sv-bm-pop-head"><span>🔖 「${escHtml(name)}」のブックマーク</span>` +
    `<button type="button" class="sv-bm-pop-close" onclick="bmHideForCarrier()" title="閉じる">✕</button></div>` +
    `<div class="sv-bm-pop-body"><span class="sv-bm-pop-note">読み込み中…</span></div>`;
  pop.style.position = 'fixed';
  document.body.appendChild(pop);
  const target = ev && (ev.currentTarget || ev.target);
  const r = target && target.getBoundingClientRect ? target.getBoundingClientRect() : { bottom: 60, left: 20 };
  const place = () => {
    pop.style.top  = Math.max(8, Math.min(r.bottom + 6, window.innerHeight - pop.offsetHeight - 8)) + 'px';
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + 'px';
  };
  place();
  _svBmPop = pop;
  setTimeout(() => document.addEventListener('mousedown', _svBmPopOutside, true), 0);
  const body = pop.querySelector('.sv-bm-pop-body');
  const done = html => { if (_svBmPop !== pop) return; body.innerHTML = html; place(); };
  const db = window.SupabaseClient;
  let session = null;
  try { session = db ? (await db.auth.getSession()).data.session : null; } catch (e) { /* 未ログイン扱い */ }
  if (!session) { done('<span class="sv-bm-pop-note">ログインするとブックマークを見られます。</span>'); return; }
  try { await bmEnsureClickCounts(); } catch (e) { /* クリック数は無くても表示できる */ }
  const _BM_FIELDS = ['carrier', 'sv'];
  const variants = typeof window.nameVariants === 'function' ? window.nameVariants(_BM_FIELDS, name) : [name];
  const { data, error } = await db
    .from('bookmarks')
    .select('id, label, url, carrier, carrier_type, function, note, file_path, file_name')
    .in('carrier', [...new Set([name, ...variants])])
    .or('url.not.is.null,file_path.not.is.null');
  if (error) { done('<span class="sv-bm-pop-note">⚠️ ブックマークを読み込めませんでした：' + escHtml(error.message || '') + '</span>'); return; }
  // 📜 キャンセル規定の要点（js/cancel-policy.js・表が無ければ空）
  let cpolHtml = '';
  if (typeof window.cpolLoad === 'function') { try { await window.cpolLoad(false); cpolHtml = window.cpolPopHtml([name, ...variants]); } catch (e) { cpolHtml = ''; } }
  const rank = b => (window.bmFnRank ? window.bmFnRank(b.function) : 0);
  const clicks = b => (window.bmClickTotal ? window.bmClickTotal(b.id) : 0);
  const rows = (data || []).slice().sort((a, b) => rank(a) - rank(b) || clicks(b) - clicks(a) || String(a.label || '').localeCompare(String(b.label || ''), 'ja'));
  const chips = rows.map(b => {
    const tip = escHtml(b.note || b.label || '');
    return b.file_path
      ? `<span class="sv-bm-chip is-file" data-bm-click="${escHtml(b.id)}" onclick="bmOpenFilePath('${encodeURIComponent(b.file_path)}')" title="${tip}">📎 ${escHtml(b.label || b.file_name || '')}</span>`
      : (SharedFmt.httpUrl(b.url)
        ? `<a class="sv-bm-chip" data-bm-click="${escHtml(b.id)}" href="${escHtml(SharedFmt.httpUrl(b.url))}" target="_blank" rel="noopener" title="${tip}">${escHtml(b.label || b.url)}</a>`
        : `<span class="sv-bm-chip" data-bm-click="${escHtml(b.id)}" title="${tip}">${escHtml(b.label || '')}</span>`);
  }).join('');
  // 🚢 船会社の代理店（js/master-agency.js）：代理している船会社／日本の代理店
  const maHtml = typeof window.maBmPopHtml === 'function' ? window.maBmPopHtml(name) : '';
  done((chips ? `<div class="sv-bm-pop-chips">${chips}</div>` : '<span class="sv-bm-pop-note">まだブックマークがありません。</span>') +
    maHtml + cpolHtml +
    `<div class="sv-bm-pop-foot"><button type="button" class="sv-bm-pop-add" data-bm-name="${escHtml(name)}" ` +
    `onclick="var n=this.dataset.bmName;bmHideForCarrier();openAddBmModal({carrier:n})">＋ ブックマークを追加</button></div>`);
};

// ---------- window 公開 ----------
window.initBookmarkTab = initBookmarkTab;
window.bmSetType       = bmSetType;
window.bmSetCarrier    = bmSetCarrier;
window.bmSetFn         = bmSetFn;
window.openAddBmModal  = openAddBmModal;
window.closeAddBmModal = closeAddBmModal;
window.saveBm          = saveBm;
window.bmOnFilePicked  = bmOnFilePicked;
window.bmClearFilePick = bmClearFilePick;
window.bmOpenFile      = bmOpenFile;
window.bmOpenFilePath  = bmOpenFilePath;
window.bmDelete        = bmDelete;
window.bmEdit          = bmEdit;
window.bmToggleVerify  = bmToggleVerify;
window.seedCarrierBookmarks = seedCarrierBookmarks;
window.openBmHistory   = openBmHistory;
window.closeBmHistory  = closeBmHistory;
window.openBmDedup     = openBmDedup;
window.closeBmDedup    = closeBmDedup;
window.bmDedupMerge    = bmDedupMerge;
window.openBmRename    = openBmRename;
window.closeBmRename   = closeBmRename;
window.bmDoRename      = bmDoRename;
window.bmEnsureRelLoaded = bmEnsureRelLoaded;
window.bmGetRelated      = bmGetRelated;
window.bmEnsureRelLoaded = bmEnsureRelLoaded;
window.bmRelAll          = () => _bmRelAll.slice();
window.bmRerender        = () => { if (document.getElementById('bmListWrap')) _bmApply(); };
window.openBmRelation    = openBmRelation;
window.closeBmRelation   = closeBmRelation;
window.bmDoAddRelation   = bmDoAddRelation;
window.bmRemoveRelation  = bmRemoveRelation;
window.bmGetContact       = bmGetContact;
window.bmFnRank           = bmFnRank;
window.bmHasBookmarks       = bmHasBookmarks;
window.bmClickInfo         = bmClickInfo;
window.bmClickTotal        = bmClickTotal;
window.bmPopularIds        = bmPopularIds;
window.bmRecordClick       = bmRecordClick;
window.bmEnsureClickCounts = bmEnsureClickCounts;
window.bmTypeForTransport = bmTypeForTransport;
window.bmEnsureCarrierTypes = bmEnsureCarrierTypes;
window.bmCarrierNamesForType = bmCarrierNamesForType;
window.bmGetContacts      = bmGetContacts;
window.openBmContact      = openBmContact;
window.closeBmContact     = closeBmContact;
window.bmDoSaveContact    = bmDoSaveContact;
window.bmContactSetField  = bmContactSetField;
window.bmContactAddEntry  = bmContactAddEntry;
window.bmContactRemoveEntry = bmContactRemoveEntry;
