// 🏠 ホーム画面と「すべての機能」（Design 51 案A・2026-11）
//  ・<html class="home-on"> のときだけ動く（index.html の早期スクリプト・?home=0 で従来の上段ナビに戻せる）。
//  ・上段ナビは［🏠 ホーム］［見積］［進行管理］［すべての機能］の 4 つ。「情報共有 ▾」「その他 ▾」は隠すだけ
//    （中の .cat-btn は DOM に残す＝aria-controls で探すほかのコード・新しいタブで開く などはそのまま動く）。
//  ・スマホ（〜600px）は画面の下に 4 つのタブ（#homeTabbar）。見積の編集中は出さない。
//  ・ホーム（#tab-home）：見積と進行管理の数字のカード／マイ機能のタイル（自分で足す・並べ替え・外す）／お知らせ・新着。
//  ・すべての機能（#tab-allfeat）：カテゴリごとの一覧。機能と小タブを 1 つずつホームに足せる。
//  ・マイ機能の並びはアカウントごと（テーブル user_home＝docs/sql/user-home.sql）。未実行・未ログインはこの端末（localStorage fwd.home_v1）。
//  ・各画面の中身は変えない（入口を付け替えるだけ）。見積の編集中は、サイドピークで開ける画面はそちらで開く（js/peek.js）。
(function () {
  'use strict';
  const ON = document.documentElement.classList.contains('home-on');
  window.homeIsOn = () => ON;
  if (!ON) return;

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const LS = 'fwd.home_v1', LS_LAST = 'fwd.homeLast';
  const lget = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lset = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms); };

  // ---------- アイコン（1 色の線・Design 51 の home-mock.html と同じ形） ----------
  const P = {
    home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    quote: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    ops: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M3 11h18M9 7V4h6v3"/>',
    all: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
    calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h2M12 12h2M16 12h0M8 16h2M12 16h2"/>',
    ship: '<path d="M3 16l2 4h14l2-4z"/><path d="M6 16V9h12v7M12 9V4"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 9h16M9 3v4M15 3v4"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    news: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h6M7 13h10M7 16h10"/>',
    bm: '<path d="M6 3h12v18l-6-4-6 4z"/>',
    book: '<path d="M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1z"/><path d="M12 6v14"/>',
    search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5M8 11l2 2 3-4"/>',
    bar: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    db: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
    folder: '<path d="M3 7h6l2 2h10v10H3z"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7M12 17h0"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
  };
  const svg = (k, s) => '<svg class="hm-svg" viewBox="0 0 24 24" width="' + (s || 22) + '" height="' + (s || 22) + '" aria-hidden="true" focusable="false">' + (P[k] || P.doc) + '</svg>';

  // ---------- 機能の一覧（カテゴリの順・名前は Design 51 のとおり） ----------
  const CATS = [['calc', '計算'], ['ship', '本船・航路・サイバーポート'], ['fee', '料金・チャージ'], ['doc', '書類・通関・Booking'], ['share', '情報共有'], ['admin', '管理・実績'], ['help', 'ヘルプ']];
  //   id・名前・説明・アイコン・カテゴリ・switchCategory のカテゴリ名・最初に開くタブ（.cat-btn の aria-controls）・探す言葉・小タブ [switchTab の名前, 表示名]
  const FEATURES = [
    { id: 'calc', name: '計算', desc: 'サイズ・お金', icon: 'calc', c: 'calc', cat: 'calc', tab: 'tab-calc', kw: 'CBM 運賃トン RT バンニング パレタイズ 為替 かわせ 保険料 ほけん 関税 かんぜい 重量', subs: [['calc', 'サイズ'], ['rate', 'お金']] },
    { id: 'vessel', name: '本船・航路', desc: '動き・スケジュール', icon: 'ship', c: 'ship', cat: 'vessel', tab: 'tab-tracking', kw: 'トラッキング CY CUT ETA ETD スケジュール 航路 LCL', subs: [['tracking', 'トラッキング'], ['vessel', 'スケジュール'], ['cycut', 'CY OPEN/CUT'], ['route', 'サービス航路'], ['lcl-carrier', 'LCL キャリア']] },
    { id: 'cptest', name: 'サイバーポート', desc: '連携（読み取り）', icon: 'globe', c: 'ship', cat: 'cptest', tab: 'tab-cptest', kw: 'COLINS コンテナ 動静 本船 追いかけ' },
    { id: 'cost', name: '諸チャージ', desc: '現地・港の諸費用', icon: 'receipt', c: 'fee', cat: 'cost', tab: 'tab-local-charges', kw: 'THC 料金改定 サーチャージ フリータイム 港', subs: [['local-charges', '諸チャージ'], ['rate-notice', '料金改定案内'], ['surcharge', 'サーチャージ'], ['freetime', 'フリータイム']] },
    { id: 'docs', name: '書類・通関', desc: 'B/L・D/O・通関', icon: 'doc', c: 'doc', cat: 'docs', tab: 'tab-bldo', kw: 'BL DO 他法令 輸出 輸入 通関', subs: [['bldo', '書類'], ['blrules', 'BL記載事項'], ['regs', '貿易管理令・他法令']] },
    { id: 'booking', name: 'Booking/SI', desc: '船腹予約・S/I', icon: 'cal', c: 'doc', cat: 'booking', tab: 'tab-booking-tab', kw: 'ブッキング 船積指図 SI ファイリング AFR ACI', subs: [['booking-tab', 'Booking'], ['si', 'S/I'], ['filing', 'ファイリングルール']] },
    { id: 'share', name: '新着まとめ', desc: 'チームの新着', icon: 'chat', c: 'share', cat: 'share', tab: 'tab-share', kw: 'お知らせ 申し送り 情報共有 顧客カルテ 取引ルール' },
    { id: 'news', name: 'ニュースの投稿', desc: '社内のお知らせ', icon: 'news', c: 'share', cat: 'news', tab: 'tab-news', kw: '移転 担当変更 社名変更' },
    { id: 'bookmark', name: 'リンク集', desc: 'よく使うサイト', icon: 'bm', c: 'share', cat: 'bookmark', tab: 'tab-bookmark', kw: 'ブックマーク リンク 船会社 BOOKMARK' },
    { id: 'ref', name: '知識・参考', desc: 'インコタームズほか', icon: 'book', c: 'share', cat: 'ref', tab: 'tab-incoterms', kw: '用語 インコタームズ 保険 ほけん 約款 コンテナ サイズ', subs: [['incoterms', 'インコタームズ'], ['sizes', '種類・サイズ'], ['insurance', '海上貨物保険'], ['blclause', 'BL約款']] },
    { id: 'calendar', name: 'カレンダー', desc: '締め切り・予定', icon: 'cal', c: 'share', cat: 'calendar', tab: 'tab-calendar', kw: '祝日 休業日 予定' },
    { id: 'industry', name: '業界ニュース分析', desc: '記事の要約', icon: 'search', c: 'share', cat: 'industry', tab: 'tab-industry', kw: '海事新聞 トレンド 業界紙' },
    { id: 'glossary', name: '用語集', desc: '業界の言葉の説明', icon: 'book', c: 'share', cat: 'glossary', tab: 'tab-glossary', kw: '用語 略語 意味 ようご TEU BAF' },
    { id: 'mailstats', name: 'メールの統計', desc: '受信の件数・返信の速さ', icon: 'bar', c: 'admin', cat: 'mailstats', tab: 'tab-mailstats', kw: 'メール 受信 Outlook グループメール 返信 CSV めーる' },
    { id: 'stats', name: '実績を見る', desc: '見積・受注の統計', icon: 'bar', c: 'admin', cat: 'stats', tab: 'tab-stats', kw: '統計 受注率 粗利 分析' },
    { id: 'master', name: 'マスター管理', desc: 'お客様・サブコン・港', icon: 'db', c: 'admin', cat: 'master', tab: 'tab-master', kw: '表記ゆれ 別名 登録 お客様 サブコン 港' },
    { id: 'workfolder', name: '作業フォルダ', desc: '自分のファイル', icon: 'folder', c: 'admin', cat: 'workfolder', tab: 'tab-workfolder', kw: 'ファイル 保存' },
    { id: 'manual', name: 'マニュアル', desc: '使い方・AI 練習', icon: 'help', c: 'help', cat: 'manual', tab: 'tab-manual', kw: '使い方 練習 AI トレーナー ヘルプ' },
  ];
  const F = {}; FEATURES.forEach(f => { F[f.id] = f; });
  const DEFAULT = ['calc', 'bookmark', 'vessel', 'cost', 'stats', 'share'];

  // 小タブのボタン（画面で隠しているもの＝使っていない小タブは出さない）
  const subBtn = (f, sub) => document.querySelector('#sub-' + f.cat + ' .tab-btn[onclick*="switchTab(\'' + sub + '\'"]');
  const subsOf = f => (f.subs || []).filter(s => { const b = subBtn(f, s[0]); return b && !b.hidden; });
  // キー（'calc' または 'vessel/cycut'）→ { f, sub, name, parent }
  function infoOf(key) {
    const [fid, sub] = String(key).split('/'); const f = F[fid]; if (!f) return null;
    if (!sub) return { key, f, name: f.name, icon: f.icon };
    const s = subsOf(f).find(x => x[0] === sub); if (!s) return null;
    return { key, f, sub, name: s[1], parent: f.name, icon: f.icon };
  }

  // ---------- 保存（アカウントごと／この端末） ----------
  const PREF = { items: DEFAULT.slice(), intro: false, remote: 'none' };   // remote: none|loading|ok|missing
  (function loadLocal() {
    try { const o = JSON.parse(lget(LS) || 'null'); if (o && Array.isArray(o.items)) { PREF.items = o.items.filter(k => typeof k === 'string').slice(0, 60); PREF.intro = !!o.intro; } } catch (e) {}
  })();
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const logged = () => typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn();
  const missingErr = e => /relation|does not exist|schema cache|not find|PGRST205|42P01/i.test(String((e && (e.message || e.code)) || ''));
  let _saveT = null, _uid = null;
  function save() {
    lset(LS, JSON.stringify({ items: PREF.items, intro: PREF.intro }));
    if (PREF.remote !== 'ok') return;
    clearTimeout(_saveT);
    _saveT = setTimeout(async () => {
      const c = client(); if (!c || !logged()) return;
      try {
        const { error } = await c.from('user_home').upsert({ items: PREF.items, intro_done: PREF.intro }, { onConflict: 'user_id' });
        if (error) { if (missingErr(error)) PREF.remote = 'missing'; else console.warn('[home] save', error); }
      } catch (e) { console.warn('[home] save', e); }
    }, 400);
  }
  async function syncRemote() {
    const c = client(); if (!c || !logged()) return;
    const u = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null;
    const uid = u && (u.id || u.email); if (!uid || uid === _uid) return;
    _uid = uid; PREF.remote = 'loading';
    try {
      const { data, error } = await c.from('user_home').select('items,intro_done').maybeSingle();
      if (error) { PREF.remote = missingErr(error) ? 'missing' : 'none'; if (!missingErr(error)) console.warn('[home] load', error); return; }
      PREF.remote = 'ok';
      if (data && Array.isArray(data.items)) {
        PREF.items = data.items.filter(k => typeof k === 'string').slice(0, 60); PREF.intro = !!data.intro_done;
        lset(LS, JSON.stringify({ items: PREF.items, intro: PREF.intro }));
        paintHome(); paintAll();
      } else save();   // まだアカウントに無い：この端末の並びを最初の内容として保存
    } catch (e) { PREF.remote = 'none'; }
  }
  const has = key => PREF.items.includes(key);
  let _undo = null;
  function addItem(key) { if (has(key) || !infoOf(key)) return; PREF.items.push(key); save(); paintHome(); paintAll(); }
  function removeItem(key, quiet) {
    const i = PREF.items.indexOf(key); if (i < 0) return;
    PREF.items.splice(i, 1); save(); paintHome(); paintAll();
    if (!quiet) undoToast('ホームから外しました', () => { PREF.items.splice(Math.min(i, PREF.items.length), 0, key); save(); paintHome(); paintAll(); });
  }
  function moveItem(from, to) {
    if (from === to || from < 0 || to < 0 || from >= PREF.items.length || to >= PREF.items.length) return;
    const [k] = PREF.items.splice(from, 1); PREF.items.splice(to, 0, k); save(); paintHome();
  }
  function undoToast(msg, fn) {
    let bar = $('hmUndo');
    if (!bar) { bar = document.createElement('div'); bar.id = 'hmUndo'; bar.className = 'hm-undo'; bar.setAttribute('role', 'status'); document.body.appendChild(bar); }
    bar.innerHTML = '<span>' + esc(msg) + '</span><button type="button">元に戻す</button>';
    bar.hidden = false; _undo = fn;
    bar.querySelector('button').onclick = () => { const f = _undo; _undo = null; bar.hidden = true; if (f) f(); };
    clearTimeout(bar._t); bar._t = setTimeout(() => { bar.hidden = true; _undo = null; }, 7000);
  }

  // ---------- 開く ----------
  const catBtn = tab => document.querySelector('.cat-btn[aria-controls="' + tab + '"]');
  function openFeature(key) {
    const it = infoOf(key); if (!it) return;
    closeAll(true);
    const tabId = it.sub ? 'tab-' + it.sub : it.f.tab;
    if (typeof window.peekCan === 'function' && window.peekCan(tabId) && typeof window.peekOpen === 'function') { window.peekOpen(tabId); return; }
    if (typeof window.switchCategory !== 'function') return;
    window.switchCategory(it.f.cat, catBtn(it.f.tab));
    if (it.sub) { const b = subBtn(it.f, it.sub); if (b) b.click(); }
    window.scrollTo(0, 0);
  }
  function goHome() { if (typeof window.switchCategory === 'function') window.switchCategory('home', $('hmNavHome')); window.scrollTo(0, 0); }
  // 「すべての機能」は画面を切り替えず、その場で開閉するパネル（PC＝ナビの下に重ねる／スマホ＝下から出るシート）
  let _afOpen = false, _afBack = null;
  function afPanel() {
    let pn = $('afPanel'); if (pn) return pn;
    const bg = document.createElement('div'); bg.id = 'afScrim'; bg.className = 'af-scrim'; bg.hidden = true;
    bg.addEventListener('click', () => closeAll());
    pn = document.createElement('div'); pn.id = 'afPanel'; pn.className = 'af-panel'; pn.hidden = true;
    pn.setAttribute('role', 'dialog'); pn.setAttribute('aria-modal', 'false'); pn.setAttribute('aria-label', 'すべての機能');
    pn.innerHTML = '<button type="button" class="af-close" id="afClose" aria-label="閉じる" title="閉じる（Esc）">✕</button>';
    pn.querySelector('#afClose').addEventListener('click', () => closeAll());
    const ar = $('allfeatRoot'); if (ar) pn.appendChild(ar);   // 一覧の中身（要素）をパネルへ移す
    document.body.appendChild(bg); document.body.appendChild(pn);
    return pn;
  }
  function placeAll() {
    const pn = $('afPanel'); if (!pn || !_afOpen) return;
    const nav = document.querySelector('.cat-nav'); const r = nav ? nav.getBoundingClientRect() : null;
    document.body.style.setProperty('--af-top', Math.max(8, r ? Math.round(r.bottom) + 6 : 64) + 'px');
  }
  function openAll() {
    const pn = afPanel(); _afBack = document.activeElement;
    _afOpen = true; pn.hidden = false; $('afScrim').hidden = false; document.body.classList.add('af-open');
    placeAll(); paintAll(); syncNav();
    pn.scrollTop = 0; const r = $('allfeatRoot'); if (r) r.scrollTop = 0;
    if (!matchMedia('(pointer: coarse)').matches) { const q = $('hmAllQ'); if (q) q.focus(); }
  }
  function closeAll(noFocus) {
    if (!_afOpen) return;
    _afOpen = false; const pn = $('afPanel'); if (pn) pn.hidden = true; const bg = $('afScrim'); if (bg) bg.hidden = true;
    document.body.classList.remove('af-open'); syncNav();
    if (!noFocus && _afBack && document.contains(_afBack)) { try { _afBack.focus(); } catch (e) {} }
  }
  function goAll() { if (_afOpen) closeAll(); else openAll(); }
  async function goQuoteList(status) {
    window.switchCategory('quote', catBtn('tab-quote-make'));
    const t = $('tab-quote-make');
    if (t && !t.classList.contains('qp-dash') && typeof window.qpShowDashboard === 'function') { await window.qpShowDashboard(); }
    if (t && !t.classList.contains('qp-dash')) return;   // 未保存の確認で「中止」
    if (status != null && typeof window.cloudFilterStatus === 'function') { window.cloudFilterStatus(''); if (status) window.cloudFilterStatus(status); }
    window.scrollTo(0, 0);
  }
  function goOps(filter) { if (typeof window.opsGoTab === 'function') window.opsGoTab(filter || 'active'); else window.switchCategory('ops', catBtn('tab-ops')); window.scrollTo(0, 0); }
  function newQuote() {
    window.switchCategory('quote', catBtn('tab-quote-make'));
    setTimeout(() => { if (typeof window.qpNewQuoteChoose === 'function') window.qpNewQuoteChoose(); else if (typeof window.qpNewQuote === 'function') window.qpNewQuote(); }, 0);
  }
  function resume() {
    const last = lastCase(); if (!last) return;
    window.switchCategory('quote', catBtn('tab-quote-make'));
    if (typeof window.cloudLoadedId === 'function' && window.cloudLoadedId() === last.id) return;
    if (typeof window.cloudLoadPreset === 'function') window.cloudLoadPreset(last.id);
  }

  // 最後に開いた案件（「続きから」）
  function lastCase() {
    let o = null; try { o = JSON.parse(lget(LS_LAST) || 'null'); } catch (e) {}
    if (!o || !o.id) return null;
    const rows = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
    if (rows.length) { const r = rows.find(x => x.id === o.id); if (!r) return null; o.name = rowName(r) || o.name; }
    return o;
  }
  function rowName(r) {
    const m = typeof window.quotePresetMeta === 'function' && r.data ? (window.quotePresetMeta(r.data) || {}) : {};
    return m.memo || r.name || (r.data && r.data.fields && r.data.fields['qf-ref']) || '';
  }
  function hookLoad() {
    const orig = window.cloudLoadPreset;
    if (typeof orig !== 'function' || orig.__home) return false;
    const w = async function (id) {
      const r = await orig.apply(this, arguments);
      try {
        const cur = typeof window.cloudLoadedId === 'function' ? window.cloudLoadedId() : null;
        if (cur) { const row = (window.cloudGetAllRows ? window.cloudGetAllRows() : []).find(x => x.id === cur); lset(LS_LAST, JSON.stringify({ id: cur, name: row ? rowName(row) : '' })); }
      } catch (e) {}
      return r;
    };
    w.__home = true; window.cloudLoadPreset = w; return true;
  }

  // ---------- 数字 ----------
  const WORKING = ['下書き中', '改定中', '情報待ち'], WAITING = ['提出済み', '提示済み'];
  function quoteCounts() {
    if (!logged()) return null;
    const rows = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
    if (!rows.length && !_rowsAsked) return null;
    const ym = new Date().toISOString().slice(0, 7);
    let work = 0, wait = 0, won = 0;
    rows.forEach(r => { const s = r.status || '下書き中'; if (WORKING.includes(s)) work++; else if (WAITING.includes(s)) wait++; else if (s === '受注' && String(r.updated_at || '').slice(0, 7) === ym) won++; });
    return { work, wait, won };
  }
  function opsCounts() { if (!logged() || typeof window.opsHomeCounts !== 'function') return null; try { return window.opsHomeCounts(); } catch (e) { return null; } }
  let _rowsAsked = false, _rowsLoading = false;
  function ensureRows() {
    if (!logged() || _rowsAsked || _rowsLoading) return;
    const rows = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
    if (rows.length) { _rowsAsked = true; return; }
    if (typeof window.cloudListPresets !== 'function') return;
    _rowsLoading = true;
    Promise.resolve(window.cloudListPresets(true)).catch(() => {}).then(() => { _rowsLoading = false; _rowsAsked = true; paintHome(); });
  }

  // ---------- 上段ナビ・スマホの下のタブ ----------
  function buildNav() {
    const nav = document.querySelector('.cat-nav'); if (!nav || $('hmNavHome')) return;
    nav.classList.add('hm-nav');
    const mk = (id, ctl, cat, icon, label, title) => {
      const b = document.createElement('button');
      b.type = 'button'; b.id = id; b.className = 'cat-btn hm-nav-btn'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', 'false');
      b.setAttribute('aria-controls', ctl); b.title = title;
      b.innerHTML = svg(icon, 18) + '<span>' + label + '</span>';
      b.addEventListener('click', () => { if (cat === 'home') goHome(); else goAll(); });
      return b;
    };
    const q = catBtn('tab-quote-make'), o = catBtn('tab-ops');
    nav.insertBefore(mk('hmNavHome', 'tab-home', 'home', 'home', 'ホーム', 'ホーム（見積・進行管理の状況とマイ機能）'), nav.firstChild);
    [[q, 'quote', '見積'], [o, 'ops', '進行管理']].forEach(([b, ic, label]) => { if (b) { b.classList.add('hm-nav-btn'); b.innerHTML = svg(ic, 18) + '<span>' + label + '</span>'; } });
    const all = mk('hmNavAll', 'tab-allfeat', 'all', 'all', 'すべての機能', 'すべての機能（カテゴリごとの一覧・ホームに追加）');
    (o || q || nav.lastChild).after(all);
    // スマホの下のタブ
    const bar = document.createElement('nav');
    bar.id = 'homeTabbar'; bar.className = 'hm-tabbar'; bar.setAttribute('aria-label', '画面の切り替え');
    bar.innerHTML = [['home', 'home', 'ホーム'], ['quote', 'quote', '見積'], ['ops', 'ops', '進行管理'], ['all', 'all', 'すべて']]
      .map(([k, ic, l]) => '<button type="button" data-hm-tab="' + k + '">' + svg(ic, 22) + '<span>' + l + '</span></button>').join('');
    bar.addEventListener('click', e => {
      const b = e.target.closest('[data-hm-tab]'); if (!b) return;
      const k = b.dataset.hmTab;
      if (k === 'home') goHome(); else if (k === 'all') goAll();
      else if (k === 'quote') { const t = $('tab-quote-make'); if (t && t.classList.contains('active')) goQuoteList(null); else window.switchCategory('quote', q); window.scrollTo(0, 0); }
      else window.switchCategory('ops', o);
    });
    document.body.appendChild(bar);
  }
  // いま開いている画面に合わせて、ナビの選択中の印を付ける（ホーム／見積／進行管理以外はすべての機能）
  function syncNav() {
    const act = document.querySelector('.tab-content.active');
    const id = act ? act.id : '';
    const k = _afOpen ? 'all' : id === 'tab-home' ? 'home' : id === 'tab-quote-make' ? 'quote' : id === 'tab-ops' ? 'ops' : 'all';
    const map = { home: $('hmNavHome'), quote: catBtn('tab-quote-make'), ops: catBtn('tab-ops'), all: $('hmNavAll') };
    Object.keys(map).forEach(x => { const b = map[x]; if (!b) return; b.classList.toggle('hm-on', x === k); b.setAttribute('aria-selected', x === k ? 'true' : 'false'); });
    if (map.all) map.all.setAttribute('aria-expanded', _afOpen ? 'true' : 'false');
    const bar = $('homeTabbar');
    if (bar) bar.querySelectorAll('[data-hm-tab]').forEach(b => { const on = b.dataset.hmTab === k; b.classList.toggle('is-on', on); b.setAttribute('aria-current', on ? 'page' : 'false'); });
    // 見積の編集中（ダッシュボードではない）は、下の固定（プレビュー・PDF・保存）があるのでタブを出さない
    const t = $('tab-quote-make');
    document.body.classList.toggle('hm-editing', !!(t && t.classList.contains('active') && !t.classList.contains('qp-dash')));
    if (id === 'tab-home' && act) { ensureRows(); paintHome(); }
    if (id === 'tab-allfeat') { closeAll(true); paintAll(); }
  }

  // ---------- ホーム ----------
  let _edit = false, _notes = null, _notesAt = 0;
  const wd = '日月火水木金土';
  function numBox(label, n, cls, act, title) {
    const v = n == null ? '—' : String(n);
    if (n === 0 && /is-(warn|bad)/.test(cls || '')) cls = 'is-zero';   // 0 件は灰の面
    return '<button type="button" class="hm-num' + (cls ? ' ' + cls : '') + '" data-hm="' + act + '"' + (title ? ' title="' + esc(title) + '"' : '') + (n == null ? ' aria-disabled="true"' : '') + '><small>' + label + '</small><b>' + v + '</b></button>';
  }
  function paintHome() {
    const root = $('homeRoot'); if (!root || !$('tab-home').classList.contains('active')) return;
    const d = new Date(), qc = quoteCounts(), oc = opsCounts(), lg = logged();
    const phone = window.matchMedia('(max-width: 600px)').matches;
    const last = lg ? lastCase() : null;
    const login = '<button type="button" class="hm-btn hm-pri" data-hm="login">ログインすると数字が出ます</button>';
    let h = '<div class="hm-head"><h2>ホーム</h2><small>' + (d.getMonth() + 1) + '/' + d.getDate() + '（' + wd[d.getDay()] + '）</small></div>';
    h += '<div class="hm-big">';
    // 見積
    h += '<section class="hm-card" aria-label="見積"><div class="hm-card-h"><span class="hm-ic">' + svg('quote', 22) + '</span><b>見積</b><button type="button" class="hm-link" data-hm="qlist">一覧 ›</button></div>' +
      '<div class="hm-nums">' + numBox('作業中', qc && qc.work, '', 'qwork', '下書き中・改定中・情報待ち') + numBox(phone ? '返事待ち' : '返事待ち（提示済み）', qc && qc.wait, 'is-warn', 'qwait') +
      (phone ? '' : numBox('今月の受注', qc && qc.won, '', 'qwon', '今月に「受注」にした案件（更新日で数えています）')) + '</div>' +
      '<div class="hm-act">' + (lg ? '<button type="button" class="hm-btn hm-pri" data-hm="new">＋ 新しい見積</button>' + (last && !phone ? '<button type="button" class="hm-btn" data-hm="resume" title="最後に開いた案件">続きから：' + esc(last.name || '（案件名なし）') + '</button>' : '') : login) + '</div></section>';
    // 進行管理
    h += '<section class="hm-card" aria-label="進行管理"><div class="hm-card-h"><span class="hm-ic">' + svg('ops', 22) + '</span><b>進行管理</b><button type="button" class="hm-link" data-hm="olist">開く ›</button></div>' +
      '<div class="hm-nums">' + numBox(phone ? '今日・明日' : '今日・明日の締め切り', oc && oc.soon, 'is-warn', 'osoon', 'CY カット・搬入締め切り・作業の期限など（今日・明日）') +
      numBox('期限切れ', oc && oc.over, 'is-bad', 'oover', '期限を過ぎた作業がある進行') +
      (phone ? '' : numBox('進行中', oc && oc.active, '', 'oactive')) + '</div>' +
      (phone ? '' : '<div class="hm-act">' + (lg ? '<button type="button" class="hm-btn hm-pri" data-hm="osoon">今日の締め切りを見る</button>' : login) + '</div>') + '</section>';
    h += '</div>';
    // マイ機能
    const items = PREF.items.map(infoOf).filter(Boolean);
    if (!PREF.intro && !_edit) h += '<div class="hm-intro" role="note"><span>よく使う機能をホームに足せます</span><button type="button" class="hm-link" data-hm="all">すべての機能を見る</button><button type="button" class="hm-x" data-hm="introx" aria-label="案内を閉じる" title="閉じる">✕</button></div>';
    if (_edit) h += '<div class="hm-editbar" role="status"><b>' + (phone ? '並べ替え中' : 'ホームを並べ替え中') + '</b>' + (phone ? '' : '<span>ドラッグで並べ替え・✕ で外す（キーボードは Alt＋←→）</span>') + '<span class="hm-sp"></span>' + (phone ? '' : '<button type="button" class="hm-btn hm-ghost" data-hm="all">＋ 機能を追加</button>') + '<button type="button" class="hm-btn hm-done" data-hm="editdone">完了</button></div>';
    h += '<div class="hm-sec"><b>マイ機能</b><small>' + items.length + ' 個</small>' + (_edit ? '' : '<button type="button" class="hm-link hm-r" data-hm="edit">✎ ' + (phone ? '編集' : '並べ替え・外す') + '</button>') + '</div>';
    h += '<div class="hm-tiles' + (_edit ? ' is-edit' : '') + '" id="hmTiles">' + items.map((it, i) =>
      '<div class="hm-tile" role="button" tabindex="0" data-key="' + esc(it.key) + '" data-i="' + i + '" title="' + esc(it.parent ? it.name + '（' + it.parent + '）' : it.name) + '">' +
        '<span class="hm-ic">' + svg(it.icon, 22) + '</span><span class="hm-tn">' + esc(it.name) + '</span>' + (it.parent ? '<span class="hm-tp">' + esc(it.parent) + '</span>' : '') +
        (_edit ? '<span class="hm-grip" aria-hidden="true">⠿</span><button type="button" class="hm-tx" data-hm-x="' + esc(it.key) + '" aria-label="' + esc(it.name) + ' をホームから外す" title="外す">✕</button>' : '') +
      '</div>').join('') +
      '<button type="button" class="hm-tile hm-add" data-hm="all"><span class="hm-ic">' + svg('plus', 22) + '</span><span class="hm-tn">機能を追加</span></button></div>';
    // お知らせ・新着
    if (_notes && _notes.length) {
      h += '<section class="hm-info" aria-label="お知らせ・新着"><div class="hm-sec"><b>お知らせ・新着</b><small>' + _notes.length + '件</small><button type="button" class="hm-link hm-r" data-hm="share">すべて ›</button></div>' +
        _notes.map(x => {
          const dt = new Date(x.at), tag = x.type === 'ann' ? ['社内', 'is-pri'] : ['新着', ''];
          return '<button type="button" class="hm-row" data-hm="share"><span class="hm-dot' + (x.unread ? ' is-new' : '') + '" aria-label="' + (x.unread ? '未読' : '既読') + '"></span><span class="hm-tag ' + tag[1] + '">' + tag[0] + '</span><span class="hm-rt">' + esc(x.title || x.body || '') + '</span><span class="hm-rd">' + (dt.getMonth() + 1) + '/' + dt.getDate() + '</span></button>';
        }).join('') + '</section>';
    }
    root.innerHTML = h;
    loadNotes();
  }
  function loadNotes() {
    if (!logged() || typeof window.shareFeedLatest !== 'function' || Date.now() - _notesAt < 60000) return;
    _notesAt = Date.now();
    window.shareFeedLatest(3).then(list => { _notes = list || []; paintHome(); }).catch(() => {});
  }

  function onHomeClick(e) {
    const x = e.target.closest('[data-hm-x]');
    if (x) { e.stopPropagation(); removeItem(x.dataset.hmX); return; }
    const b = e.target.closest('[data-hm]');
    if (b) {
      if (b.getAttribute('aria-disabled') === 'true') return;
      const a = b.dataset.hm;
      if (a === 'qlist') goQuoteList('');
      else if (a === 'qwork') goQuoteList('__draft_revising__');
      else if (a === 'qwait') goQuoteList('提出済み');
      else if (a === 'qwon') goQuoteList('受注');
      else if (a === 'new') newQuote();
      else if (a === 'resume') resume();
      else if (a === 'olist' || a === 'oactive') goOps('active');
      else if (a === 'osoon') goOps('dl');
      else if (a === 'oover') goOps('over');
      else if (a === 'all') goAll();
      else if (a === 'share') openFeature('share');
      else if (a === 'login') { if (typeof window.cloudLogin === 'function') window.cloudLogin(); }
      else if (a === 'introx') { PREF.intro = true; save(); paintHome(); }
      else if (a === 'edit') { _edit = true; if (!PREF.intro) { PREF.intro = true; save(); } paintHome(); }
      else if (a === 'editdone') { _edit = false; paintHome(); }
      return;
    }
    const t = e.target.closest('.hm-tile[data-key]');
    if (t && !_edit) openFeature(t.dataset.key);
  }
  function onHomeKey(e) {
    const t = e.target.closest && e.target.closest('.hm-tile[data-key]'); if (!t) return;
    if (_edit && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      const i = +t.dataset.i, j = i + (e.key === 'ArrowLeft' ? -1 : 1);
      if (j < 0 || j >= PREF.items.length) return;
      moveItem(i, j);
      const n = document.querySelector('#hmTiles .hm-tile[data-i="' + j + '"]'); if (n) n.focus();
      return;
    }
    if (_edit && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); removeItem(t.dataset.key); return; }
    if (!_edit && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openFeature(t.dataset.key); }
  }
  // 並べ替え（ポインタ＝マウスも指も）
  function onHomeDown(e) {
    if (!_edit || e.button > 0) return;
    const t = e.target.closest('.hm-tile[data-key]'); if (!t || e.target.closest('.hm-tx')) return;
    e.preventDefault();
    const tiles = $('hmTiles'); const from = +t.dataset.i; let to = from; let moved = false;
    const sx = e.clientX, sy = e.clientY;
    t.classList.add('is-drag'); t.setPointerCapture && t.setPointerCapture(e.pointerId);
    const mv = ev => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      moved = true;
      t.style.transform = 'translate(' + (ev.clientX - sx) + 'px,' + (ev.clientY - sy) + 'px)';
      const list = [...tiles.querySelectorAll('.hm-tile[data-key]')];
      tiles.querySelectorAll('.is-target').forEach(x => x.classList.remove('is-target'));
      let best = -1, bd = Infinity;
      list.forEach((x, k) => { if (x === t) return; const r = x.getBoundingClientRect(); const dd = Math.hypot(ev.clientX - (r.left + r.width / 2), ev.clientY - (r.top + r.height / 2)); if (dd < bd) { bd = dd; best = k; } });
      if (best >= 0 && bd < 120) { to = best; list[best].classList.add('is-target'); } else to = from;
    };
    const up = () => {
      t.removeEventListener('pointermove', mv); t.removeEventListener('pointerup', up); t.removeEventListener('pointercancel', up);
      t.classList.remove('is-drag'); t.style.transform = '';
      if (moved && to !== from) moveItem(from, to); else paintHome();
    };
    t.addEventListener('pointermove', mv); t.addEventListener('pointerup', up); t.addEventListener('pointercancel', up);
  }

  // ---------- すべての機能 ----------
  let _q = '';
  const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s+/g, '');
  function hit(f, q) {
    if (!q) return { f: true, subs: subsOf(f) };
    const words = String(q).split(/\s+/).filter(Boolean).map(norm);
    const base = norm([f.name, f.desc, f.kw].join(' '));
    const subs = subsOf(f);
    const subHits = subs.filter(s => words.every(w => norm(s[1]).includes(w) || base.includes(w)));
    const fHit = words.every(w => base.includes(w) || subs.some(s => norm(s[1]).includes(w)));
    return fHit ? { f: true, subs: subHits.length ? (words.every(w => base.includes(w)) ? subs : subHits) : subs } : null;
  }
  function paintAll() {
    const root = $('allfeatRoot'); if (!root || !(_afOpen || $('tab-allfeat').classList.contains('active'))) return;
    const input = $('hmAllQ'); const focused = input && document.activeElement === input; const pos = focused ? input.selectionStart : 0;
    let body = '', n = 0;
    CATS.forEach(([c, label]) => {
      const fs = FEATURES.filter(f => f.c === c).map(f => ({ f, h: hit(f, _q) })).filter(x => x.h);
      if (!fs.length) return;
      n += fs.length;
      body += '<section class="af-cat"><h3>' + esc(label) + '<small>' + fs.length + '</small></h3><div class="af-grid">' + fs.map(({ f, h }) => {
        const on = has(f.id);
        return '<div class="af-item"><div class="af-ft" role="button" tabindex="0" data-af-open="' + f.id + '" title="' + esc(f.name) + ' を開く"><span class="hm-ic">' + svg(f.icon, 20) + '</span><span class="af-n"><b>' + esc(f.name) + '</b><small>' + esc(f.desc) + '</small></span>' +
          '<button type="button" class="af-add' + (on ? ' is-on' : '') + '" data-af-toggle="' + f.id + '" aria-pressed="' + on + '">' + (on ? '✓ ホームにあり' : '＋ ホームに追加') + '</button></div>' +
          (h.subs.length ? '<div class="af-subs">' + h.subs.map(s => { const k = f.id + '/' + s[0], so = has(k); return '<span class="af-sub' + (so ? ' is-on' : '') + '"><button type="button" class="af-sub-open" data-af-open="' + esc(k) + '" title="' + esc(s[1]) + ' を開く">' + esc(s[1]) + '</button><button type="button" class="af-sub-add" data-af-toggle="' + esc(k) + '" aria-pressed="' + so + '" aria-label="' + esc(s[1]) + (so ? ' をホームから外す' : ' をホームに追加') + '" title="' + (so ? 'ホームにあり（押すと外す）' : 'ホームに追加') + '">' + (so ? '✓' : '＋') + '</button></span>'; }).join('') + '</div>' : '') +
          '</div>';
      }).join('') + '</div></section>';
    });
    root.innerHTML = '<div class="af-head"><h2>すべての機能</h2><small>' + FEATURES.length + ' 個 ・ ＋ でホームに追加（中の画面も1つずつ足せます）</small></div>' +
      '<input type="search" id="hmAllQ" class="af-search" placeholder="🔍 機能を探す（例：CUT・保険・為替）" aria-label="機能を探す" value="' + esc(_q) + '">' +
      (body || '<p class="af-empty">「' + esc(_q) + '」に当てはまる機能はありません</p>');
    if (focused) { const i2 = $('hmAllQ'); i2.focus(); try { i2.setSelectionRange(pos, pos); } catch (e) {} }
  }
  function onAllClick(e) {
    const tg = e.target.closest('[data-af-toggle]');
    if (tg) { e.stopPropagation(); const k = tg.dataset.afToggle; if (has(k)) removeItem(k); else { addItem(k); toast('✓ ホームに追加しました', 'success', 1800); } return; }
    const op = e.target.closest('[data-af-open]'); if (op) openFeature(op.dataset.afOpen);
  }

  // ---------- 起動 ----------
  window.initHomeTab = function () { ensureRows(); syncRemote(); paintHome(); };
  window.initAllFeatTab = function () { paintAll(); };
  window.homeOpen = goHome;
  window.homeOpenAll = openAll;
  window.homeCloseAll = () => closeAll();
  window.homeAllOpen = () => _afOpen;
  window.homeState = () => ({ items: PREF.items.slice(), intro: PREF.intro, remote: PREF.remote, edit: _edit });
  window.homeAdd = addItem;
  window.homeRemove = k => removeItem(k, true);
  window.homeMove = moveItem;
  window.homeFeatures = () => FEATURES.map(f => ({ id: f.id, name: f.name, cat: f.c, subs: subsOf(f).map(s => s[0]) }));
  window.homeOpenFeature = openFeature;

  function boot() {
    buildNav();
    const hr = $('homeRoot'); if (hr) { hr.addEventListener('click', onHomeClick); hr.addEventListener('keydown', onHomeKey); hr.addEventListener('pointerdown', onHomeDown); }
    const ar = $('allfeatRoot');
    if (ar) {
      ar.addEventListener('click', onAllClick);
      ar.addEventListener('input', e => { if (e.target.id === 'hmAllQ' && !e.isComposing) { _q = e.target.value; paintAll(); } });
      ar.addEventListener('compositionend', e => { if (e.target.id === 'hmAllQ') { _q = e.target.value; paintAll(); } });
      ar.addEventListener('keydown', e => { const t = e.target.closest && e.target.closest('.af-ft[data-af-open]'); if (t && e.target === t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openFeature(t.dataset.afOpen); } });
    }
    document.addEventListener('keydown', e => { if (_afOpen && e.key === 'Escape' && !e.__afDone) { e.__afDone = true; e.preventDefault(); closeAll(); } });
    window.addEventListener('resize', placeAll); window.addEventListener('scroll', placeAll, { passive: true });
    // ほかのナビのボタンを押したら閉じる（ホーム／見積／進行管理・スマホの下のタブ）
    document.addEventListener('click', e => { if (!_afOpen) return; const b = e.target.closest && e.target.closest('.cat-nav .cat-btn, #homeTabbar [data-hm-tab]'); if (b && b.id !== 'hmNavAll' && b.dataset.hmTab !== 'all') closeAll(true); }, true);
    // 画面の切り替えを見て、ナビの印を更新（タブの class の変化だけを見る・軽い）
    const mo = new MutationObserver(() => { clearTimeout(mo._t); mo._t = setTimeout(syncNav, 0); });
    document.querySelectorAll('.tab-content').forEach(t => mo.observe(t, { attributes: true, attributeFilter: ['class'] }));
    // 数字の更新：案件一覧の読み込み（dtRefresh）・進行管理の更新
    const od = window.dtRefresh;
    window.dtRefresh = function () { const r = od ? od.apply(this, arguments) : undefined; setTimeout(() => { if ($('tab-home').classList.contains('active')) paintHome(); }, 0); return r; };
    document.addEventListener('ops:changed', () => { if ($('tab-home').classList.contains('active')) paintHome(); });
    // ログインを見張る（ログイン後にアカウントの並びを読む・数字を出す）
    let wasIn = logged();
    setInterval(() => {
      const now = logged();
      if (now && !wasIn) { _rowsAsked = false; _notesAt = 0; syncRemote(); if ($('tab-home').classList.contains('active')) { ensureRows(); paintHome(); } }
      if (!now && wasIn) { _uid = null; PREF.remote = 'none'; _notes = null; paintHome(); }
      wasIn = now;
    }, 600);
    if (!hookLoad()) window.addEventListener('load', hookLoad);
    window.addEventListener('resize', () => { clearTimeout(boot._r); boot._r = setTimeout(() => { if ($('tab-home').classList.contains('active')) paintHome(); }, 150); });
    // 最初の画面：アドレスに #view= が無ければホーム
    if (!/^#view=/.test(location.hash) && !/access_token|code=/.test(location.hash + location.search)) goHome();
    syncNav();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
