/* 🗓 面談の予定（2026-12・📅 カレンダーの 5 つ目の種類）
 *   ・📅 カレンダー：［＋ 面談］で予定を入れる。帯を押すと直す。下に「🗓 これからの面談」の一覧。
 *   ・予定には、お客様・サブコン・代理店のマスターを何社でもつなげる（masters＝[{field,name}]）。
 *   ・マスター詳細の「ニュース」タブ：その会社の「🗓 面談の予定」（これから＋この 30 日に終わったもの）。
 *   ・面談が終わったら［📝 記録を書く］＝その会社のニュースの入力欄を「🤝 面談」・日付・見出し・ひな形つきで開く
 *     （js/master-news.js の window.__mnPrefill を読む）。記録があるか＝その会社の 🤝 面談 のニュースが同じ日にあるか。
 *   ・保存先：表 calendar_meetings（docs/sql/calendar-meetings.sql を Supabase で実行する前提。未実行でも他の機能には影響しない）。
 */
(function () {
  'use strict';
  const TABLE = 'calendar_meetings';
  const FIELDS = { customer: { icon: '🙋', l: 'お客様' }, sv: { icon: '🚚', l: 'サブコン' }, agent: { icon: '🌏', l: '代理店' } };
  const METHODS = { visit: '訪問', come: '来社', online: 'オンライン', phone: '電話', other: 'その他' };
  const COLOR = '#1f7d8c';
  const PICK_MAX = 8, PAST_DAYS = 30;
  const SQL_MSG = '⚠️ 面談の予定の保存先（docs/sql/calendar-meetings.sql）がまだです。管理者に実行を頼んでください';

  const _c = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : (window.SupabaseClient || null));
  const _me = () => { const u = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null; return u ? (u.email || '') : ''; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s+/g, '');
  const canon = (f, v) => { v = String(v || '').trim(); try { return v && typeof window.nameCanon === 'function' ? (window.nameCanon(f, v) || v) : v; } catch (e) { return v; } };
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'success', ms || 3200); else if (typeof window.showToast === 'function') window.showToast(m); };
  const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const today = () => ymd(new Date());
  const hm = t => String(t || '').slice(0, 5);
  const missingErr = e => /relation|does not exist|schema cache|not find|PGRST205|42P01/i.test(String((e && e.message) || e || ''));

  let _rows = [], _missing = false, _loaded = false, _loading = null;
  const _subs = new Set();
  const changed = () => _subs.forEach(f => { try { f(); } catch (e) { } });

  async function load(force) {
    const c = _c(); if (!c) return false;
    if (_loaded && !force) return true;
    if (_loading) return _loading;
    _loading = (async () => {
      let r;
      try { r = await c.from(TABLE).select('*').order('meet_date').order('start_time', { nullsFirst: true }); } catch (e) { r = { error: e }; }
      _loading = null;
      if (r.error) { _missing = missingErr(r.error); _rows = []; _loaded = true; return false; }
      _missing = false; _rows = (r.data || []).map(x => Object.assign({}, x, { masters: Array.isArray(x.masters) ? x.masters : [] })); _loaded = true;
      return true;
    })();
    return _loading;
  }
  const byId = id => _rows.find(r => r.id === id) || null;
  const sameMaster = (m, field, name) => m && m.field === field && norm(canon(field, m.name)) === norm(canon(field, name));
  const forMaster = (field, name) => _rows.filter(r => r.masters.some(m => sameMaster(m, field, name)));
  // その会社の 🤝 面談 の記録（master_news）が、予定と同じ日にあるか
  function recorded(r, m) {
    if (typeof window.mnFor !== 'function') return false;
    try { return window.mnFor(m.field, m.name).some(n => n.kind === 'meeting' && String(n.news_date || '').slice(0, 10) === String(r.meet_date).slice(0, 10)); } catch (e) { return false; }
  }
  const timeTxt = r => r.start_time ? hm(r.start_time) + (r.end_time ? '〜' + hm(r.end_time) : '') : '';
  const methodTxt = r => [METHODS[r.method] || '', r.place || ''].filter(Boolean).join('・');
  // ---- 訪問の予定：つないだ会社のマスターの住所をカードで出す（押すと地図アプリで道案内・js/map-link.js と同じリンク）----
  const isApple = () => /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const dirUrl = a => typeof window.mapDirUrl === 'function' ? window.mapDirUrl(a) : 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(a);
  const appleUrl = a => typeof window.mapAppleUrl === 'function' ? window.mapAppleUrl(a) : 'https://maps.apple.com/?daddr=' + encodeURIComponent(a) + '&dirflg=d';
  function addrOf(m) {
    const get = window.mdGetCanon || window.mdGet;
    let rec = null; try { rec = typeof get === 'function' ? get(m.field, m.name) : null; } catch (e) { rec = null; }
    return String((rec && rec.details && rec.details.location) || '').replace(/\s+/g, ' ').trim();
  }
  let _mdAsked = false;
  // マスターの詳細（住所）がまだ読まれていなければ、1 回だけ読みに行って描き直す
  function ensureMd() {
    if (_mdAsked) return;
    const has = typeof window.mdGetAll === 'function' && ['customer', 'sv', 'agent'].some(f => window.mdGetAll(f).length);
    if (has) return;
    _mdAsked = true;
    const ld = typeof window.mdLoadCloud === 'function' ? window.mdLoadCloud : (typeof window.statsLoadMasterCache === 'function' ? window.statsLoadMasterCache : null);
    if (ld) Promise.resolve(ld()).then(() => { changed(); paintAddr(); }).catch(() => { });
  }
  function addrCardsHtml(method, masters, place) {
    if (method !== 'visit') return '';
    ensureMd();
    const cards = [];
    (masters || []).forEach(m => { const a = addrOf(m); if (a) cards.push({ who: m.name, icon: (FIELDS[m.field] || FIELDS.customer).icon, a }); });
    if (!cards.length && place) cards.push({ who: '場所', icon: '📍', a: String(place).trim() });
    if (!cards.length) return (masters || []).length ? '<div class="cmt-addr-none">📍 つないだ会社のマスターに住所がありません（マスターの「所在地」に入れると、ここに地図のカードが出ます）</div>' : '';
    const apple = isApple();
    return '<div class="cmt-addrs">' + cards.map(c =>
      '<div class="cmt-addr"><a class="cmt-addr-main" href="' + esc(dirUrl(c.a)) + '" target="_blank" rel="noopener noreferrer" title="地図アプリで、現在地からこの住所までの道案内を開きます">' +
        '<span class="cmt-addr-pin" aria-hidden="true">📍</span><span class="cmt-addr-txt"><b><span aria-hidden="true">' + c.icon + '</span> ' + esc(c.who) + '</b><span>' + esc(c.a) + '</span></span>' +
        '<span class="cmt-addr-go">🧭 地図で開く ›</span></a>' +
        (apple ? '<a class="cmt-addr-apple" href="' + esc(appleUrl(c.a)) + '" target="_blank" rel="noopener noreferrer">Apple マップで開く</a>' : '') +
      '</div>').join('') + '</div>';
  }
  function paintAddr() {
    const el = document.getElementById('cmtAddr'); if (!el || !_draft) return;
    const m = document.getElementById('calMeetModal');
    const method = m ? (m.querySelector('#cmtMethod') || {}).value : '';
    const place = m ? (m.querySelector('#cmtPlace') || {}).value : '';
    el.innerHTML = addrCardsHtml(method, _draft.masters, place);
    el.hidden = !el.innerHTML;
  }

  // 会社の札：押すとその会社のマスター詳細を開く
  const chip = m => '<button type="button" class="cmt-chip cmt-chip-link" data-cmt="master" data-f="' + esc(m.field) + '" data-n="' + esc(m.name) + '" title="' + esc((FIELDS[m.field] || FIELDS.customer).l + '：' + m.name + ' のマスター詳細を開く') + '"><span aria-hidden="true">' + (FIELDS[m.field] || FIELDS.customer).icon + '</span>' + esc(m.name) + '<span class="cmt-go" aria-hidden="true">›</span></button>';

  // お客様カード（js/customer-card.js）を開くボタン：お客様だけ
  const canCard = () => typeof window.customerCardOpen === 'function';
  function cardBtns(masters) {
    if (!canCard()) return '';
    const cs = (masters || []).filter(m => m.field === 'customer');
    return cs.map(m => '<button type="button" class="cmt-card" data-cmt="card" data-n="' + esc(m.name) + '" title="' + esc(m.name) + ' のお客様カード（実績・取引ルール・事例を 1 枚で見る）を開く">🪪 ' + (cs.length > 1 ? esc(m.name) + ' の' : '') + 'お客様カード</button>').join('');
  }
  // 📄 商談の準備（2026-12・操作記録で「会社名→マスター詳細→お客様カード→営業資料→社内の商談準備版」が多かったため）：
  //   これからの面談の行から、社内の商談準備版（js/sales-kit.js・あとから読む組 sales）を 1 回で開く
  const canPrep = () => typeof window.salesKitOpen === 'function' || typeof window.lazyLoad === 'function';
  function prepBtns(r, masters) {
    if (!canPrep() || String(r.meet_date).slice(0, 10) < today()) return '';
    const cs = (masters || []).filter(m => m.field === 'customer');
    return cs.map(m => '<button type="button" class="cmt-prep" data-cmt="prep" data-n="' + esc(m.name) + '" title="' + esc(m.name) + ' の商談準備（社内用：実績・取引ルール・話のきっかけ）を開く">📄 ' + (cs.length > 1 ? esc(m.name) + ' の' : '') + '商談の準備</button>').join('');
  }
  async function openPrep(name) {
    if (!name) return;
    closeView();
    const m = document.getElementById('calMeetModal');
    if (m && m.classList.contains('open')) {
      if (window.modalGuard && typeof window.modalGuard.isDirty === 'function' && window.modalGuard.isDirty(m)) { toast('入力中です。保存するか［キャンセル］してから開いてください', 'warn'); return; }
      close();
    }
    if (typeof window.salesKitOpen !== 'function' && typeof window.lazyLoad === 'function') { try { await window.lazyLoad('sales'); } catch (e) { /* 下で知らせる */ } }
    if (typeof window.salesKitOpen !== 'function') { toast('商談の準備を開けませんでした。少し待ってからもう一度押してください', 'warn'); return; }
    window.salesKitOpen(canon('customer', name), 'int');
  }
  function openCard(name) {
    if (!name || !canCard()) return;
    const m = document.getElementById('calMeetModal');
    if (m && m.classList.contains('open')) {
      if (window.modalGuard && typeof window.modalGuard.isDirty === 'function' && window.modalGuard.isDirty(m)) { toast('入力中です。保存するか［キャンセル］してから開いてください', 'warn'); return; }
      close();
    }
    window.customerCardOpen(canon('customer', name));
  }

  // ---- 📅 カレンダー（js/calendar.js）へ渡す帯 ----
  function events() {
    return _rows.map(r => {
      const d = String(r.meet_date).slice(0, 10);
      const who = r.masters.map(m => m.name).join('・');
      return {
        kind: 'meeting', id: r.id,
        title: (r.start_time ? hm(r.start_time) + ' ' : '') + r.title,
        tip: ['🗓 面談', timeTxt(r), who, methodTxt(r), r.attendees ? '当社：' + r.attendees : ''].filter(Boolean).join(' / '),
        color: r.color || COLOR, editable: true, from: d, to: d,
      };
    });
  }

  // ---- 一覧（カレンダーの下・マスター詳細）----
  function itemHtml(r, opt) {
    const past = String(r.meet_date).slice(0, 10) < today();
    const d = new Date(String(r.meet_date).slice(0, 10) + 'T00:00:00');
    const dow = '日月火水木金土'[d.getDay()] || '';
    // マスター詳細の中では、その会社の記録のボタンだけ
    const ms = opt && opt.only ? r.masters.filter(m => sameMaster(m, opt.only.field, opt.only.name)).slice(0, 1) : r.masters;
    const recBtns = ms.map(m => recorded(r, m)
      ? '<button type="button" class="cmt-rec is-done" data-cmt="rec" data-id="' + esc(r.id) + '" data-f="' + esc(m.field) + '" data-n="' + esc(m.name) + '" title="記録を開く">✓ ' + (ms.length > 1 ? esc(m.name) + ' の' : '') + '記録あり</button>'
      : '<button type="button" class="cmt-rec' + (past ? ' is-due' : '') + '" data-cmt="rec" data-id="' + esc(r.id) + '" data-f="' + esc(m.field) + '" data-n="' + esc(m.name) + '">📝 ' + (ms.length > 1 ? esc(m.name) + ' の' : '') + '記録を書く</button>').join('');
    // お客様とつないだ予定：お客様カードを開く近道（マスター詳細の中ではカードのボタンが詳細にあるので出さない）
    const cards = opt && opt.only ? '' : prepBtns(r, r.masters) + cardBtns(r.masters);
    return '<li class="cmt-item' + (past ? ' is-past' : '') + '">' +
      '<div class="cmt-date"><b>' + (d.getMonth() + 1) + '/' + d.getDate() + '</b><small>(' + dow + ')' + (timeTxt(r) ? ' ' + esc(timeTxt(r)) : '') + '</small></div>' +
      '<div class="cmt-main"><div class="cmt-title">' + esc(r.title) + '</div>' +
      '<div class="cmt-meta">' + (opt && opt.hideChips ? '' : r.masters.map(chip).join('')) + (methodTxt(r) ? '<span class="cmt-how">' + esc(methodTxt(r)) + '</span>' : '') + (r.attendees ? '<span class="cmt-how">当社：' + esc(r.attendees) + '</span>' : '') + '</div>' +
      (r.note ? '<div class="cmt-note">' + esc(r.note) + '</div>' : '') +
      addrCardsHtml(r.method, opt && opt.only ? r.masters.filter(m => sameMaster(m, opt.only.field, opt.only.name)) : r.masters, r.place) +
      '<div class="cmt-btns">' + recBtns + cards + '<button type="button" class="cmt-edit" data-cmt="edit" data-id="' + esc(r.id) + '">編集</button><button type="button" class="cmt-del" data-cmt="delrow" data-id="' + esc(r.id) + '">削除</button></div></div></li>';
  }
  // カレンダーの下：これからの面談（＋この 30 日に終わって記録がまだのもの）
  function listHtml() {
    if (_missing) return '<div class="cal-empty">' + esc(SQL_MSG.replace('⚠️ ', '')) + '</div>';
    const t = today(), from = ymd(new Date(Date.now() - PAST_DAYS * 864e5));
    const up = _rows.filter(r => String(r.meet_date).slice(0, 10) >= t);
    const due = _rows.filter(r => { const d = String(r.meet_date).slice(0, 10); return d < t && d >= from && r.masters.some(m => !recorded(r, m)); }).reverse();
    let h = '<h3 class="cal-sub-title">🗓 これからの面談</h3>';
    h += up.length ? '<ul class="cmt-list">' + up.map(r => itemHtml(r)).join('') + '</ul>' : '<div class="cal-empty">これからの面談の予定はありません。［＋ 面談］から入れられます。</div>';
    if (due.length) h += '<h3 class="cal-sub-title">📝 記録がまだの面談（この ' + PAST_DAYS + ' 日）</h3><ul class="cmt-list">' + due.map(r => itemHtml(r)).join('') + '</ul>';
    return h;
  }
  // マスター詳細の「ニュース」タブ
  async function mountMaster(el, field, name) {
    if (!el || !FIELDS[field]) return;
    const paint = () => {
      if (!el.isConnected) { _subs.delete(paint); return; }
      if (_missing) { el.innerHTML = ''; return; }
      const t = today(), from = ymd(new Date(Date.now() - PAST_DAYS * 864e5));
      const list = forMaster(field, name);
      const up = list.filter(r => String(r.meet_date).slice(0, 10) >= t);
      const past = list.filter(r => { const d = String(r.meet_date).slice(0, 10); return d < t && d >= from; }).reverse();
      const label = field === 'customer' ? 'このお客様' : 'この会社';
      el.innerHTML = '<section class="cmt-master" aria-label="' + label + 'との面談の予定"><div class="cmt-master-h">🗓 面談の予定' +
        (up.length ? ' <b>' + up.length + '</b> 件' : '') + '<small>📅 カレンダーの予定（チーム共有）</small>' +
        '<button type="button" class="cmt-add" data-cmt="new" data-f="' + esc(field) + '" data-n="' + esc(name) + '">＋ 面談の予定を入れる</button></div>' +
        (up.length || past.length
          ? '<ul class="cmt-list">' + up.concat(past).map(r => itemHtml(r, { hideChips: r.masters.length < 2, only: { field, name } })).join('') + '</ul>'
          : '<p class="cmt-none">' + label + 'との面談の予定はまだありません。</p>') + '</section>';
    };
    _subs.add(paint);
    el.innerHTML = '';
    await load(false);
    if (typeof window.mnLoad === 'function') { try { await window.mnLoad(); } catch (e) { } }
    paint();
  }

  // ---- 見るだけの小窓（2026-12）：カレンダーの面談を押したとき。以前はいきなり編集の窓が開き、何も変えずに閉じることが多かった ----
  function view(id) {
    const r = byId(id); if (!r) return;
    let v = document.getElementById('calMeetView');
    if (!v) {
      v = document.createElement('div');
      v.id = 'calMeetView'; v.className = 'cal-modal-overlay cmt-view'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); v.setAttribute('aria-labelledby', 'cmtViewTitle');
      document.body.appendChild(v);
      v.addEventListener('mousedown', e => { v._downOut = e.target === v; });
      v.addEventListener('click', e => { if (e.target === v && v._downOut) closeView(); });
    }
    v.dataset.id = r.id;
    v.innerHTML = '<div class="cal-modal-box"><div class="cal-modal-head"><h3 id="cmtViewTitle">🗓 面談の予定</h3>' +
      '<button type="button" class="cal-modal-close" data-cmt="vclose" aria-label="閉じる">✕</button></div>' +
      '<ul class="cmt-list">' + itemHtml(r) + '</ul></div>';
    v.classList.add('open');
    setTimeout(() => { const f = v.querySelector('.cmt-prep, .cmt-rec, .cmt-edit'); if (f) f.focus(); }, 30);
  }
  function closeView() { const v = document.getElementById('calMeetView'); if (v) v.classList.remove('open'); }

  // ---- 入力の窓 ----
  let _draft = null;   // { id, masters: [] }
  function modalEl() {
    let m = document.getElementById('calMeetModal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'calMeetModal'; m.className = 'cal-modal-overlay cmt-modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-labelledby', 'cmtTitle');
    m.innerHTML = '<div class="cal-modal-box"><div class="cal-modal-head"><h3 id="cmtTitle">🗓 面談の予定を入れる</h3>' +
      '<button type="button" class="cal-modal-close" data-cmt="close" aria-label="閉じる">✕</button></div>' +
      '<form class="cal-form" id="cmtForm">' +
      '<div class="cal-form-row"><label class="cal-form-label">つなぐマスター <span class="cal-optional">お客様・サブコン・代理店（何社でも）</span></label>' +
      '<div class="cmt-ms" id="cmtMs"></div></div>' +
      '<div class="cal-form-row"><label class="cal-form-label" for="cmtTitleIn">件名 <span class="cal-required">必須</span></label>' +
      '<input type="text" id="cmtTitleIn" class="cal-form-input" maxlength="100" placeholder="例：定例のごあいさつ／新しい航路のご相談"></div>' +
      '<div class="cal-form-row cmt-row-3"><div><label class="cal-form-label" for="cmtDate">日付 <span class="cal-required">必須</span></label><input type="date" id="cmtDate" class="cal-form-input"></div>' +
      '<div><label class="cal-form-label" for="cmtFrom">始まり <span class="cal-optional">任意</span></label><input type="time" id="cmtFrom" class="cal-form-input" step="300"></div>' +
      '<div><label class="cal-form-label" for="cmtTo">終わり <span class="cal-optional">任意</span></label><input type="time" id="cmtTo" class="cal-form-input" step="300"></div></div>' +
      '<div class="cal-form-row cal-form-row-2col"><div><label class="cal-form-label" for="cmtMethod">やり方 <span class="cal-optional">任意</span></label><select id="cmtMethod" class="cal-form-sel"><option value="">（えらぶ）</option>' +
      Object.keys(METHODS).map(k => '<option value="' + k + '">' + METHODS[k] + '</option>').join('') + '</select></div>' +
      '<div><label class="cal-form-label" for="cmtPlace">場所・URL <span class="cal-optional">任意</span></label><input type="text" id="cmtPlace" class="cal-form-input" maxlength="200" placeholder="例：先方 本社 3F／Teams"></div></div>' +
      '<div class="cmt-addr-row" id="cmtAddr" hidden></div>' +
      '<div class="cal-form-row"><label class="cal-form-label" for="cmtAtt">当社の出席者 <span class="cal-optional">任意</span></label><input type="text" id="cmtAtt" class="cal-form-input" maxlength="200" placeholder="例：山田・佐藤"></div>' +
      '<div class="cal-form-row"><label class="cal-form-label" for="cmtNote">メモ <span class="cal-optional">任意・聞きたいこと、持っていくものなど</span></label><textarea id="cmtNote" class="cal-form-textarea" rows="3"></textarea></div>' +
      '<div class="cmt-recs" id="cmtRecs" hidden></div>' +
      '<div class="cal-modal-foot"><button type="button" class="cal-btn-delete" id="cmtDel" data-cmt="del" hidden>🗑 削除</button>' +
      '<button type="button" class="cal-btn-cancel" data-cmt="close">キャンセル</button><button type="submit" class="cal-btn-save" id="cmtSave">保存</button></div>' +
      '</form></div>';
    document.body.appendChild(m);
    m.addEventListener('mousedown', e => { m._downOut = e.target === m; });
    m.addEventListener('click', e => { if (e.target === m && m._downOut) close(); });
    m.querySelector('#cmtForm').addEventListener('submit', e => { e.preventDefault(); save(); });
    m.querySelector('#cmtMethod').addEventListener('change', paintAddr);
    m.querySelector('#cmtPlace').addEventListener('input', paintAddr);
    return m;
  }
  function paintMs() {
    const el = document.getElementById('cmtMs'); if (!el || !_draft) return;
    el.innerHTML = _draft.masters.map((m, i) => '<span class="cmt-chip">' + '<button type="button" class="cmt-chip-name" data-cmt="master" data-f="' + esc(m.field) + '" data-n="' + esc(m.name) + '" title="マスター詳細を開く"><span aria-hidden="true">' + (FIELDS[m.field] || FIELDS.customer).icon + '</span>' + esc(m.name) + '</button>' +
      (m.field === 'customer' && canCard() ? '<button type="button" class="cmt-x cmt-chip-card" data-cmt="card" data-n="' + esc(m.name) + '" aria-label="' + esc(m.name) + ' のお客様カードを開く" title="お客様カードを開く">🪪</button>' : '') +
      '<button type="button" class="cmt-x" data-cmt="msrm" data-i="' + i + '" aria-label="' + esc(m.name) + ' を外す" title="外す">✕</button></span>').join('') +
      '<button type="button" class="cmt-add" data-cmt="pick">＋ ' + (_draft.masters.length ? '足す' : 'マスターから選ぶ') + '</button>';
    paintAddr();
  }
  function paintRecs() {
    const el = document.getElementById('cmtRecs'); if (!el || !_draft) return;
    const r = _draft.id ? byId(_draft.id) : null;
    if (!r || !r.masters.length) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = '<div class="cmt-recs-h">面談のあとは、マスターのニュースに 🤝 面談 として記録を残します</div><div class="cmt-btns">' +
      r.masters.map(m => '<button type="button" class="cmt-rec' + (recorded(r, m) ? ' is-done' : '') + '" data-cmt="rec" data-id="' + esc(r.id) + '" data-f="' + esc(m.field) + '" data-n="' + esc(m.name) + '">' +
        (recorded(r, m) ? '✓ ' : '📝 ') + esc(m.name) + (recorded(r, m) ? ' の記録あり' : ' の記録を書く') + '</button>').join('') + '</div>';
  }
  function open(preset) {
    if (!_me()) { toast('🔒 ログインが必要です', 'warn'); return; }
    if (_missing) { toast(SQL_MSG, 'warn', 7000); return; }
    const p = preset || {};
    const m = modalEl();
    _draft = { id: p.id || '', masters: (p.masters || []).map(x => ({ field: x.field, name: x.name })) };
    const set = (id, v) => { const e = m.querySelector('#' + id); if (e) { e.value = v == null ? '' : v; e.defaultValue = e.value; } };
    set('cmtTitleIn', p.title); set('cmtDate', p.meet_date ? String(p.meet_date).slice(0, 10) : today());
    set('cmtFrom', hm(p.start_time)); set('cmtTo', hm(p.end_time)); set('cmtPlace', p.place); set('cmtAtt', p.attendees); set('cmtNote', p.note);
    const sel = m.querySelector('#cmtMethod'); sel.value = p.method || ''; [...sel.options].forEach(o => { o.defaultSelected = o.value === sel.value; });
    m.querySelector('#cmtTitle').textContent = p.id ? '🗓 面談の予定を直す' : '🗓 面談の予定を入れる';
    m.querySelector('#cmtDel').hidden = !p.id;
    paintMs(); paintRecs();
    m.classList.add('open');
    if (window.modalGuard && typeof window.modalGuard.reset === 'function') { try { window.modalGuard.reset(m); } catch (e) { } }
    setTimeout(() => { const i = m.querySelector(p.id ? '#cmtTitleIn' : (_draft.masters.length ? '#cmtTitleIn' : '#cmtTitleIn')); if (i) i.focus(); }, 30);
  }
  function close() { const m = document.getElementById('calMeetModal'); if (m) m.classList.remove('open'); closePick(); _draft = null; }

  async function save() {
    const m = document.getElementById('calMeetModal'); if (!m || !_draft) return;
    const v = id => String((m.querySelector('#' + id) || {}).value || '').trim();
    const title = v('cmtTitleIn'), date = v('cmtDate');
    if (!title) { toast('件名を入れてください', 'warn'); m.querySelector('#cmtTitleIn').focus(); return; }
    if (!date) { toast('日付を入れてください', 'warn'); m.querySelector('#cmtDate').focus(); return; }
    const from = v('cmtFrom'), to = v('cmtTo');
    if (from && to && to < from) { toast('終わりの時刻が始まりより前です', 'warn'); m.querySelector('#cmtTo').focus(); return; }
    const c = _c(); if (!c) return;
    const row = {
      meet_date: date, start_time: from || null, end_time: (from && to) ? to : null, title,
      method: v('cmtMethod') || null, place: v('cmtPlace') || null, attendees: v('cmtAtt') || null, note: v('cmtNote') || null,
      masters: _draft.masters.map(x => ({ field: x.field, name: canon(x.field, x.name) })),
      updated_by: _me(), updated_at: new Date().toISOString(),
    };
    const btn = m.querySelector('#cmtSave'); btn.disabled = true;
    let r;
    try { r = _draft.id ? await c.from(TABLE).update(row).eq('id', _draft.id) : await c.from(TABLE).insert(Object.assign({ created_by: _me() }, row)); } catch (e) { r = { error: e }; }
    btn.disabled = false;
    if (r.error) {
      if (missingErr(r.error)) { _missing = true; toast(SQL_MSG, 'warn', 7000); }
      else toast('⚠️ 保存できませんでした：' + (r.error.message || r.error), 'warn', 7000);
      return;
    }
    const wasEdit = !!_draft.id;
    if (window.modalGuard && typeof window.modalGuard.reset === 'function') { try { window.modalGuard.reset(m); } catch (e) { } }
    close();
    await load(true); changed();
    toast(wasEdit ? '🗓 面談の予定を直しました' : '🗓 面談の予定を入れました');
  }
  async function del(id) {
    const r = byId(id); if (!r) return;
    const go = async () => {
      const c = _c(); if (!c) return;
      const { error } = await c.from(TABLE).delete().eq('id', id);
      if (error) { toast('⚠️ 削除できませんでした：' + (error.message || error), 'warn', 7000); return; }
      close(); await load(true); changed(); toast('面談の予定を削除しました');
    };
    const lines = ['「' + r.title.slice(0, 40) + '」（' + String(r.meet_date).slice(0, 10) + '）を削除します。元に戻せません。', '書いた面談の記録（マスターのニュース）は消えません。'];
    if (typeof window.uiConfirm === 'function') { if (await window.uiConfirm({ title: 'この面談の予定を削除しますか？', lines, okLabel: '削除する', danger: true })) go(); }
    else if (confirm(lines.join('\n'))) go();
  }

  // ---- マスターを選ぶ小窓 ----
  function masters() {
    const ms = typeof window.statsGetMasters === 'function' ? (window.statsGetMasters() || []) : [];
    return ms.filter(m => FIELDS[m.field] && m.value);
  }
  function closePick() { const p = document.getElementById('cmtPick'); if (p) p.remove(); }
  function pickList(q) {
    const w = norm(q);
    const taken = new Set((_draft ? _draft.masters : []).map(m => m.field + '|' + m.name));
    const ms = masters().filter(m => !taken.has(m.field + '|' + m.value) && (!w || norm(m.value).includes(w)))
      .sort((a, b) => a.value.localeCompare(b.value, 'ja'));
    if (!ms.length) return '<p class="cmt-none">' + (masters().length ? '見つかりませんでした。' : 'マスターを読み込んでいます…') + '</p>';
    return ms.slice(0, PICK_MAX).map(m => '<button type="button" class="cmt-opt" data-cmt="sel" data-f="' + esc(m.field) + '" data-n="' + esc(m.value) + '"><span aria-hidden="true">' + FIELDS[m.field].icon + '</span><b>' + esc(m.value) + '</b><small>' + FIELDS[m.field].l + '</small></button>').join('') +
      (ms.length > PICK_MAX ? '<p class="cmt-none">ほか ' + (ms.length - PICK_MAX) + ' 件。名前を打って絞ってください。</p>' : '');
  }
  function openPick(anchor) {
    closePick();
    if (!masters().length && typeof window.statsLoadMasterCache === 'function') Promise.resolve(window.statsLoadMasterCache()).then(() => { const l = document.getElementById('cmtPickL'); const i = document.getElementById('cmtPickQ'); if (l) l.innerHTML = pickList(i ? i.value : ''); }).catch(() => { });
    const p = document.createElement('div'); p.id = 'cmtPick'; p.className = 'cmt-pick'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'マスターを選ぶ');
    p.innerHTML = '<div class="cmt-pick-h"><b>どの会社との面談ですか？</b><button type="button" class="cmt-x" data-cmt="pickx" aria-label="閉じる">✕</button></div>' +
      '<input type="search" id="cmtPickQ" class="cmt-pick-q" placeholder="🔍 お客様・サブコン・代理店の名前" aria-label="名前で探す" autocomplete="off">' +
      '<div id="cmtPickL" class="cmt-pick-l">' + pickList('') + '</div>';
    document.body.appendChild(p);
    const r = anchor.getBoundingClientRect(), w = Math.min(340, innerWidth - 16);
    p.style.width = w + 'px';
    if (innerWidth <= 600) p.classList.add('is-sheet');
    else { p.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px'; p.style.top = Math.max(8, Math.min(r.bottom + 6, innerHeight - 340)) + 'px'; }
    const i = p.querySelector('#cmtPickQ'); if (i) i.focus();
  }

  // ---- 面談の記録を書く（マスターのニュースへ）----
  function recordBody(r, m) {
    const others = r.masters.filter(x => !(x.field === m.field && x.name === m.name)).map(x => x.name);
    return '先方：' + (others.length ? '（同席：' + others.join('・') + '）' : '') + '\n' +
      '当社：' + (r.attendees || '') + '\n' +
      'やり方：' + (methodTxt(r) || '訪問／来社／オンライン／電話') + '\n' +
      '話したこと：\n' +
      'わかったこと（物量・ほかの業者・決める人・困りごと）：\n' +
      '次にやること（だれが・いつまでに）：';
  }
  function writeRecord(id, field, name) {
    const r = byId(id); if (!r) return;
    const m = r.masters.find(x => x.field === field && x.name === name) || { field, name };
    const done = recorded(r, m);
    window.__mnPrefill = done ? null : { field: m.field, name: canon(m.field, m.name), date: String(r.meet_date).slice(0, 10), title: r.title, body: recordBody(r, m), at: Date.now() };
    close();
    // 開いている詳細が同じ会社なら、そのままニュースのタブへ
    const md = document.getElementById('mdDetailModal');
    if (md && md.dataset.mtField === m.field && norm(md.dataset.mtValue) === norm(canon(m.field, m.name))) {
      const tab = md.querySelector('.mt-tab[data-mt="news"]'); if (tab) tab.click();
      const panel = document.getElementById('mnPanel');
      if (panel && typeof window.mnMountPanel === 'function') window.mnMountPanel(panel, m.field, md.dataset.mtValue).then(focusForm);
      return;
    }
    if (typeof window.statsJumpToMaster === 'function') {
      Promise.resolve(window.statsJumpToMaster(m.field, canon(m.field, m.name), 'news')).then(() => {
        let n = 0; const t = setInterval(() => { n++; if (focusForm() || n > 40) clearInterval(t); }, 150);
      });
    } else toast('マスター管理を開けませんでした', 'warn');
  }
  // その会社のマスター詳細を開く（マスター管理の一覧へ移って詳細を開く。一覧で見つからないときは詳細だけ開く）
  function openMaster(field, name) {
    if (!FIELDS[field] || !name) return;
    const m = document.getElementById('calMeetModal');
    if (m && m.classList.contains('open')) {
      if (window.modalGuard && typeof window.modalGuard.isDirty === 'function' && window.modalGuard.isDirty(m)) { toast('入力中です。保存するか［キャンセル］してから開いてください', 'warn'); return; }
      close();
    }
    const v = canon(field, name);
    const md = document.getElementById('mdDetailModal');
    if (md && md.dataset.mtField === field && norm(md.dataset.mtValue) === norm(v)) return;   // もう開いている
    const direct = () => { if (typeof window.statsToggleMasterDetail === 'function') window.statsToggleMasterDetail(field, v); };
    if (typeof window.statsJumpToMaster === 'function') {
      Promise.resolve(window.statsJumpToMaster(field, v, true)).then(() => { if (!document.getElementById('mdDetailModal')) direct(); }).catch(direct);
    } else direct();
  }
  function focusForm() {
    const f = document.querySelector('#mnPanel .mn-form'); if (!f) return false;
    if (window.__mnPrefill) return false;   // まだ入れていない（描き直しを待つ）
    const body = f.querySelector('.mn-f-body'); const title = f.querySelector('.mn-f-title');
    try { f.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { }
    if (body && body.value) {
      const i = body.value.indexOf('話したこと：'); body.focus();
      if (i >= 0) { const p = i + '話したこと：'.length; body.setSelectionRange(p, p); }
    } else if (title) title.focus();
    return true;
  }

  // ---- 押したとき ----
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-cmt]');
    if (!b) { if (document.getElementById('cmtPick') && !e.target.closest('#cmtPick') ) closePick(); return; }
    const k = b.dataset.cmt;
    e.preventDefault();
    if (k === 'vclose') { closeView(); return; }
    if (b.closest('#calMeetView') && k !== 'prep') closeView();   // 見るだけの小窓のボタン（記録・編集・マスターなど）は、小窓を閉じてから
    if (k === 'close') { close(); return; }
    if (k === 'prep') { e.stopPropagation(); openPrep(b.dataset.n); return; }
    if (k === 'new') { const pre = b.dataset.f ? { masters: [{ field: b.dataset.f, name: b.dataset.n }] } : {}; open(pre); return; }
    if (k === 'edit') { const r = byId(b.dataset.id); if (r) open(r); return; }
    if (k === 'del') { if (_draft && _draft.id) del(_draft.id); return; }
    if (k === 'delrow') { del(b.dataset.id); return; }
    if (k === 'master') { e.stopPropagation(); openMaster(b.dataset.f, b.dataset.n); return; }
    if (k === 'card') { e.stopPropagation(); openCard(b.dataset.n); return; }
    if (k === 'rec') { writeRecord(b.dataset.id, b.dataset.f, b.dataset.n); return; }
    if (k === 'pick') { e.stopPropagation(); openPick(b); return; }
    if (k === 'pickx') { closePick(); return; }
    if (k === 'sel') { e.stopPropagation(); if (_draft && !_draft.masters.some(x => x.field === b.dataset.f && x.name === b.dataset.n)) _draft.masters.push({ field: b.dataset.f, name: b.dataset.n }); closePick(); paintMs(); return; }
    if (k === 'msrm') { if (_draft) _draft.masters.splice(+b.dataset.i, 1); paintMs(); return; }
  });
  document.addEventListener('input', e => { if (e.target && e.target.id === 'cmtPickQ') { const l = document.getElementById('cmtPickL'); if (l) l.innerHTML = pickList(e.target.value); } });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (document.getElementById('cmtPick')) { closePick(); e.stopPropagation(); return; }
    const v = document.getElementById('calMeetView'); if (v && v.classList.contains('open')) { closeView(); e.stopPropagation(); }
  }, true);

  window.CalMeet = {
    load, events, listHtml, mountMaster, forMaster, open, openMaster, edit: id => { const r = byId(id); if (r) open(r); }, view, closeView, openPrep, close, writeRecord,
    all: () => _rows.slice(), isMissing: () => _missing, onChange: f => { _subs.add(f); return () => _subs.delete(f); },
    openCard, FIELDS, METHODS, COLOR,
  };
})();
