/* ============================================================
 * 🚢 船会社の代理店（日本総代理店など）をサブコンのマスターで表す（2026-12）
 *
 *   「中国船会社 SITC の日本総代理店」のような関係を、代理店の会社（サブコン）の詳細に持つ。
 *     ・代理店の側：details.agencyOf = [{ carrier, role, scope, text }]
 *         carrier＝代理している船会社（サブコンのマスター名）
 *         role   ＝general 日本総代理店／area 地域の代理店／import 輸入の代理店／export 輸出の代理店／booking ブッキング窓口／other その他
 *         scope  ＝範囲（例：横浜・神戸。空＝日本全体）
 *         text   ＝その他のときの肩書き
 *     ・船会社の側：details.hqCountry＝本社の国（国コード）。肩書きの「中国船会社」に使う
 *     ・逆向き（船会社 → 日本の代理店）は持たず、代理店の側から毎回集める（maAgentsOf）
 *   使うところ
 *     ・マスター詳細の「🚢 代理している船会社」の表（stats.js _mdFieldsHtml → maAgencyFieldHtml）
 *       と、船会社の詳細の「🇯🇵 日本での代理店」（maAgentsViewHtml・読むだけ）
 *     ・リンク集の会社カード（bookmarks.js _bmRenderList → maBmTileHtml）
 *     ・リンク集の小窓（bmShowForCarrier → maBmPopHtml）
 *     ・見積のサブコン見出しの札（row.js _refreshSvHeaderChips → maHeaderChip）
 *     ・リンク集の「関係」（carrier_relations）のうち「代理店」の関係を移す画面（管理者だけ・maOpenRelImport）
 *   SQL 不要（master_details の details に入れるだけ）
 * ============================================================ */
(function () {
  'use strict';
  const ROLES = [
    { v: 'general', label: '日本総代理店' },
    { v: 'area',    label: '地域の代理店' },
    { v: 'import',  label: '輸入の代理店' },
    { v: 'export',  label: '輸出の代理店' },
    { v: 'booking', label: 'ブッキング窓口' },
    { v: 'other',   label: 'その他（自分で書く）' },
  ];
  const ROLE_ORDER = { general: 0, area: 1, import: 2, export: 3, booking: 4, other: 5 };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ea = s => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const canon = v => { v = String(v == null ? '' : v).trim(); if (!v) return ''; try { return (typeof window.nameCanon === 'function' && window.nameCanon('sv', v)) || v; } catch (e) { return v; } };
  const mdAll = () => (typeof window.mdGetAll === 'function' ? window.mdGetAll('sv') : []);
  const recOf = name => {
    if (!name) return null;
    const g = window.mdGet || (() => null);
    return g('sv', name) || g('sv', canon(name)) || null;
  };
  const toast = (m, t) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'success', t === 'warn' ? 6000 : undefined); };

  // 1 件を整える（空の項目は持たない）。carrier が空なら null
  function clean(e) {
    if (!e || typeof e !== 'object') return null;
    const carrier = String(e.carrier || '').trim();
    if (!carrier) return null;
    const role = ROLE_ORDER[e.role] != null ? e.role : 'general';
    const o = { carrier, role };
    const scope = String(e.scope || '').trim(); if (scope) o.scope = scope;
    const text = String(e.text || '').trim(); if (text && role === 'other') o.text = text;
    return o;
  }
  // その会社の代理している船会社の一覧
  function agencyOf(name) {
    const r = recOf(name);
    const list = r && r.details && Array.isArray(r.details.agencyOf) ? r.details.agencyOf : [];
    return list.map(clean).filter(Boolean);
  }
  // 船会社の本社の国（{ code, ja } か null）
  function carrierCountry(carrier) {
    const r = recOf(carrier);
    const code = r && r.details && r.details.hqCountry;
    if (!code) return null;
    const c = typeof window.findCountry === 'function' ? window.findCountry(code) : null;
    return c ? { code: c.code, ja: c.ja } : { code: String(code), ja: String(code) };
  }
  // 船会社か航空会社か（肩書きの言い方）
  function carrierKind(carrier) {
    const r = recOf(carrier);
    const ts = r && r.details && Array.isArray(r.details.svTypes) ? r.details.svTypes.map(t => String(t).toUpperCase()) : [];
    if (ts.length && ts.every(t => /AIR/.test(t) || !/CARRIER/.test(t)) && ts.some(t => /AIR\s*CARRIER/.test(t))) return '航空会社';
    return '船会社';
  }
  // 立場の言葉（船会社名なし）：日本総代理店／横浜・神戸の代理店／横浜の輸入の代理店 など
  function roleText(e) {
    const sc = e.scope ? e.scope + 'の' : '';
    switch (e.role) {
      case 'general': return '日本総代理店' + (e.scope ? '（' + e.scope + '）' : '');
      case 'area':    return (e.scope || '地域') + 'の代理店';
      case 'import':  return sc + '輸入の代理店';
      case 'export':  return sc + '輸出の代理店';
      case 'booking': return sc + 'ブッキング窓口';
      default:        return sc + (e.text || '代理店');
    }
  }
  // 肩書きの文：中国船会社 SITC の日本総代理店（国が分からなければ「SITC の日本総代理店」）
  function title(e) {
    e = clean(e); if (!e) return '';
    const c = carrierCountry(e.carrier);
    const who = c ? c.ja + carrierKind(e.carrier) + ' ' + e.carrier : e.carrier;
    return who + ' の' + roleText(e);
  }
  // その船会社の日本の代理店（代理店の側の登録から集める）
  function agentsOf(carrier) {
    const me = canon(carrier); if (!me) return [];
    const out = [];
    mdAll().forEach(m => {
      const list = m.details && Array.isArray(m.details.agencyOf) ? m.details.agencyOf : [];
      list.map(clean).filter(Boolean).forEach(e => { if (canon(e.carrier) === me && canon(m.value) !== me) out.push(Object.assign({ agent: m.value }, e)); });
    });
    return out.sort((a, b) => (ROLE_ORDER[a.role] - ROLE_ORDER[b.role]) || String(a.agent).localeCompare(String(b.agent), 'ja'));
  }
  // 代理店の主な連絡先（1 人目）
  function firstContact(name) {
    const r = recOf(name);
    const d = (r && r.details) || {};
    const cs = (typeof window.mdContactsOf === 'function' ? window.mdContactsOf(d) : (d.contacts || [])).filter(c => c && (c.phone || c.email));
    return cs[0] || null;
  }
  // 船会社の候補（サブコンのマスターのうち種別がキャリアのもの＋本社の国が入っているもの）
  function carrierNames(self) {
    const set = new Set(typeof window.mdCarrierNames === 'function' ? window.mdCarrierNames() : []);
    mdAll().forEach(m => {
      const d = m.details || {};
      if (d.hqCountry || (Array.isArray(d.svTypes) && d.svTypes.some(t => typeof window.mdIsCarrierType === 'function' && window.mdIsCarrierType(t)))) set.add(m.value);
    });
    if (self) set.delete(self);
    return [...set].sort((a, b) => a.localeCompare(b, 'ja'));
  }

  window.MA_ROLES = ROLES;
  window.maAgencyOf = agencyOf;
  window.maAgentsOf = agentsOf;
  window.maAgencyTitle = title;
  window.maRoleText = roleText;
  window.maCarrierCountry = carrierCountry;

  // ---------- マスター詳細：代理している船会社の表 ----------
  function rowHtml(e) {
    e = e || {};
    const role = ROLE_ORDER[e.role] != null ? e.role : 'general';
    return '<div class="ma-ag-row">' +
      '<label class="ma-ag-cell ma-ag-c-carrier"><span>船会社</span><input class="ar-input ma-ag-carrier" type="text" list="maAgCarrierList" value="' + esc(e.carrier || '') + '" placeholder="例）SITC（候補から選ぶ）" autocomplete="off"></label>' +
      '<span class="ma-ag-cell ma-ag-country" title="船会社の詳細の「本社の国」から"></span>' +
      '<label class="ma-ag-cell ma-ag-c-role"><span>立場</span><select class="ar-select ma-ag-role">' + ROLES.map(r => '<option value="' + r.v + '"' + (r.v === role ? ' selected' : '') + '>' + esc(r.label) + '</option>').join('') + '</select></label>' +
      '<label class="ma-ag-cell ma-ag-c-scope"><span>範囲</span><input class="ar-input ma-ag-scope" type="text" value="' + esc(e.scope || '') + '" placeholder="例）横浜・神戸（空＝日本全体）"></label>' +
      '<label class="ma-ag-cell ma-ag-c-text"' + (role === 'other' ? '' : ' hidden') + '><span>肩書き</span><input class="ar-input ma-ag-text" type="text" value="' + esc(e.text || '') + '" placeholder="例）一般代理店"></label>' +
      '<button type="button" class="ma-ag-del" title="この行を外す" aria-label="この行を外す">✕</button>' +
    '</div>';
  }
  window.maAgencyFieldHtml = function (id, s, field, value, details) {
    const list = (details && Array.isArray(details[s.key]) ? details[s.key] : []).map(clean).filter(Boolean);
    const names = carrierNames(value);
    setTimeout(initBoxes, 0);   // 画面に入ったあとで肩書きの見本・国・取り込みボタンを用意する
    return '<div class="master-detail-agency" data-self="' + esc(value || '') + '">' +
      '<span class="master-detail-contacts-label">' + esc(s.label) + '</span>' +
      '<div class="ma-ag-note">この会社が船会社の代理店（日本総代理店など）のときに。船会社の側からも「日本の代理店」として見えます。</div>' +
      '<div id="' + id + '" class="ma-ag-editor">' + list.map(rowHtml).join('') + '</div>' +
      '<datalist id="maAgCarrierList">' + names.map(v => '<option value="' + esc(v) + '">').join('') + '</datalist>' +
      '<div class="ma-ag-acts"><button type="button" class="master-contact-add ma-ag-add">＋ 船会社を追加</button>' +
        '<button type="button" class="ma-ag-import" hidden>🔗 リンク集の代理店関係から取り込む</button></div>' +
      '<div class="ma-ag-preview" aria-live="polite"></div>' +
    '</div>';
  };
  // 入力欄から集める（stats.js _mdCollectDetails から）
  window.maAgencyCollect = function (id) {
    const wrap = document.getElementById(id);
    if (!wrap) return null;
    const self = canon((wrap.closest('.master-detail-agency') || {}).dataset ? wrap.closest('.master-detail-agency').dataset.self : '');
    const seen = new Set(), out = [];
    wrap.querySelectorAll('.ma-ag-row').forEach(row => {
      const e = clean({
        carrier: row.querySelector('.ma-ag-carrier')?.value,
        role: row.querySelector('.ma-ag-role')?.value,
        scope: row.querySelector('.ma-ag-scope')?.value,
        text: row.querySelector('.ma-ag-text')?.value,
      });
      if (!e) return;
      e.carrier = canon(e.carrier) || e.carrier;
      if (self && canon(e.carrier) === self) return;   // 自分自身は代理できない
      const k = [canon(e.carrier), e.role, e.scope || '', e.text || ''].join('|');
      if (seen.has(k)) return; seen.add(k);
      out.push(e);
    });
    return out;
  };
  function refreshEditor(box) {
    if (!box) return;
    const rows = [...box.querySelectorAll('.ma-ag-row')];
    const titles = [];
    rows.forEach(row => {
      const e = clean({
        carrier: row.querySelector('.ma-ag-carrier')?.value, role: row.querySelector('.ma-ag-role')?.value,
        scope: row.querySelector('.ma-ag-scope')?.value, text: row.querySelector('.ma-ag-text')?.value,
      });
      const c = e ? carrierCountry(canon(e.carrier) || e.carrier) : null;
      const cEl = row.querySelector('.ma-ag-country');
      if (cEl) cEl.textContent = c ? '🌐 ' + c.ja : (e ? '国：未設定' : '');
      if (cEl) cEl.classList.toggle('is-empty', !c);
      const txt = row.querySelector('.ma-ag-c-text');
      if (txt) txt.hidden = row.querySelector('.ma-ag-role')?.value !== 'other';
      const unknown = e && !recOf(e.carrier);
      row.classList.toggle('is-unknown', !!unknown);
      if (e) titles.push(title(Object.assign({}, e, { carrier: canon(e.carrier) || e.carrier })) + (unknown ? '　<span class="ma-ag-warn">（サブコンのマスターに無い名前です）</span>' : ''));
    });
    const pv = box.querySelector('.ma-ag-preview');
    if (pv) pv.innerHTML = titles.length ? '<span class="ma-ag-pv-h">見出しに出る肩書き：</span>' + titles.map(t => '<div class="ma-ag-pv">' + t.replace(/^(.*?)(　<span|$)/, (m, a, b) => '<b>' + esc(a) + '</b>' + b) + '</div>').join('') : '';
  }
  // 入力のたびに肩書きの見本・国を更新（詳細の画面は毎回作り直すので、document で受ける）
  document.addEventListener('input', ev => { const box = ev.target.closest && ev.target.closest('.master-detail-agency'); if (box) refreshEditor(box); }, true);
  document.addEventListener('change', ev => { const box = ev.target.closest && ev.target.closest('.master-detail-agency'); if (box) refreshEditor(box); }, true);
  document.addEventListener('click', ev => {
    const t = ev.target;
    const box = t.closest && t.closest('.master-detail-agency');
    if (!box) return;
    if (t.closest('.ma-ag-add')) {
      const ed = box.querySelector('.ma-ag-editor');
      ed.insertAdjacentHTML('beforeend', rowHtml({}));
      const inp = ed.lastElementChild.querySelector('.ma-ag-carrier'); if (inp) inp.focus();
      refreshEditor(box);
    } else if (t.closest('.ma-ag-del')) {
      t.closest('.ma-ag-row').remove(); refreshEditor(box);
    } else if (t.closest('.ma-ag-import')) {
      window.maOpenRelImport();
    }
  });
  // 詳細の画面が出たら、肩書きの見本と「取り込む」ボタンを用意する
  function initBoxes() {
    document.querySelectorAll('.master-detail-agency:not([data-ma-ready])').forEach(box => {
      box.dataset.maReady = '1';
      refreshEditor(box);
      pendingRels().then(list => { const b = box.querySelector('.ma-ag-import'); if (b && list.length) { b.hidden = false; b.textContent = '🔗 リンク集の代理店関係から取り込む（' + list.length + ' 件）'; } });
    });
  }

  // ---------- 船会社の詳細：日本での代理店（読むだけ） ----------
  window.maAgentsViewHtml = function (id, s, field, value) {
    const list = value ? agentsOf(value) : [];
    if (!list.length) return '';
    return '<div class="master-detail-agents" id="' + id + '">' +
      '<span class="master-detail-contacts-label">' + esc(s.label) + '</span>' +
      '<div class="ma-chips">' + list.map(chipHtml).join('') + '</div>' +
      '<div class="ma-ag-note">代理店の会社の詳細「🚢 代理している船会社」から自動で集めています（直すときは代理店の側で）。</div>' +
    '</div>';
  };
  function chipHtml(a) {
    const cls = a.role === 'general' ? 'is-general' : 'is-part';
    const lab = (a.role === 'general' && !a.scope ? '日本総代理店' : roleText(a)) + '：' + a.agent;
    return '<button type="button" class="ma-chip ' + cls + '" onclick="maOpenMaster(\'' + ea(a.agent) + '\')" title="代理店「' + esc(a.agent) + '」のマスター詳細を開く">' + esc(lab) + '</button>';
  }
  window.maOpenMaster = function (name) {
    if (typeof window.statsJumpToMaster === 'function') window.statsJumpToMaster('sv', name, true);
    else if (typeof window.mdShowDetailPopup === 'function') window.mdShowDetailPopup('sv', name);
  };

  // ---------- リンク集の会社カード ----------
  function contactBits(name) {
    const c = firstContact(name);
    if (!c) return '';
    const bits = [];
    if (c.phone) bits.push('<a class="ma-bm-tel" href="tel:' + esc(String(c.phone).replace(/[^\d+]/g, '')) + '" onclick="event.stopPropagation()" title="電話をかける">📞' + esc(c.phone) + '</a>');
    if (c.email) bits.push('<a class="ma-bm-tel" href="mailto:' + esc(c.email) + '" onclick="event.stopPropagation()" title="メールを送る">✉️' + esc(c.email) + '</a>');
    return bits.join('');
  }
  window.maBmTileHtml = function (name) {
    const me = canon(name); if (!me) return '';
    const agents = agentsOf(me), mine = agencyOf(me);
    if (!agents.length && !mine.length) return '';
    let h = '';
    if (agents.length) h += '<div class="ma-bm-row"><span class="ma-bm-h">🇯🇵 日本の代理店</span>' +
      agents.map(a => '<span class="ma-bm-item">' + chipHtml(a) + contactBits(a.agent) + '</span>').join('') + '</div>';
    if (mine.length) h += '<div class="ma-bm-row"><span class="ma-bm-h">🚢 代理している船会社</span>' +
      mine.map(e => '<button type="button" class="ma-chip is-general" onclick="event.stopPropagation();maOpenMaster(\'' + ea(e.carrier) + '\')" title="' + esc(title(e)) + '">' + esc(e.carrier + ' ' + roleText(e)) + '</button>').join('') + '</div>';
    return '<div class="ma-bm-box">' + h + '</div>';
  };
  // リンク集の小窓（見積のサブコン見出しの［🔖 BOOKMARK］など）
  window.maBmPopHtml = function (name) {
    const me = canon(name); if (!me) return '';
    const agents = agentsOf(me), mine = agencyOf(me);
    if (!agents.length && !mine.length) return '';
    let h = '';
    if (mine.length) h += '<div class="ma-pop-row"><b>🚢 ' + esc(me) + ' が代理している船会社</b>' +
      mine.map(e => '<button type="button" class="ma-chip is-general" onclick="bmShowForCarrier(\'' + ea(canon(e.carrier) || e.carrier) + '\',event)" title="' + esc(title(e)) + '（押すとその船会社のリンク集・キャンセル規定）">' + esc(e.carrier + ' ' + roleText(e)) + ' 🔖</button>').join('') + '</div>';
    if (agents.length) h += '<div class="ma-pop-row"><b>🇯🇵 日本の代理店</b>' +
      agents.map(a => '<span class="ma-bm-item">' + chipHtml(a) + contactBits(a.agent) + '</span>').join('') + '</div>';
    return '<div class="ma-pop">' + h + '</div>';
  };
  // 見積のサブコン見出しの札（文字と説明）。無ければ null
  window.maHeaderChip = function (name) {
    const me = canon(name); if (!me) return null;
    const mine = agencyOf(me);
    if (mine.length) {
      const e = mine.slice().sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role])[0];
      return { text: '🚢 ' + e.carrier + ' ' + roleText(e) + (mine.length > 1 ? ' ほか' + (mine.length - 1) : ''), title: mine.map(title).join('\n') };
    }
    const agents = agentsOf(me);
    if (agents.length) {
      const a = agents[0];
      return { text: '日本の代理店：' + a.agent + (agents.length > 1 ? ' ほか' + (agents.length - 1) : ''), title: agents.map(x => roleText(x) + '：' + x.agent).join('\n') };
    }
    return null;
  };

  // ---------- リンク集の「代理店」関係を移す（管理者だけ） ----------
  // 関係のラベルから立場と範囲を読む：「代理店」→日本総代理店、「横浜代理店（輸入）」→輸入・横浜
  function parseLabel(label) {
    const s = String(label || '').trim();
    let role = 'general';
    if (/輸入/.test(s)) role = 'import'; else if (/輸出/.test(s)) role = 'export';
    const scope = s.replace(/[（(]?\s*(輸入|輸出)\s*[)）]?/g, '').replace(/日本総代理店|総代理店|代理店|代理/g, '').replace(/[（）()\s　]/g, '').trim();
    if (role === 'general' && scope && !/日本/.test(scope)) role = 'area';
    return { role, scope: scope === '日本' ? '' : scope };
  }
  const svTypesOf = n => { const r = recOf(n); return r && r.details && Array.isArray(r.details.svTypes) ? r.details.svTypes : []; };
  // どちらが代理店か（推し量れなければ ''）。「船会社代理店」の種別がある方、または船会社でない方
  function guessAgent(a, b) {
    const isAg = n => svTypesOf(n).some(t => /代理/.test(String(t)));
    const isCar = n => svTypesOf(n).some(t => typeof window.mdIsCarrierType === 'function' && window.mdIsCarrierType(t)) || !!(recOf(n) && recOf(n).details && recOf(n).details.hqCountry);
    if (isAg(a) && !isAg(b)) return a;
    if (isAg(b) && !isAg(a)) return b;
    if (isCar(a) && !isCar(b)) return b;
    if (isCar(b) && !isCar(a)) return a;
    return '';
  }
  // まだマスターに移していない「代理店」の関係
  async function pendingRels() {
    if (window._myRole !== 'admin' || typeof window.bmEnsureRelLoaded !== 'function') return [];
    try { await window.bmEnsureRelLoaded(); } catch (e) { return []; }
    const all = typeof window.bmRelAll === 'function' ? window.bmRelAll() : [];
    const done = (agent, carrier) => agencyOf(agent).some(e => canon(e.carrier) === canon(carrier));
    return all.filter(r => /代理/.test(String(r.label || '代理店')) && !done(r.carrier_a, r.carrier_b) && !done(r.carrier_b, r.carrier_a));
  }
  window.maPendingRels = pendingRels;
  window.maOpenRelImport = async function () {
    if (window._myRole !== 'admin') { toast('⚠ 取り込みは管理者だけができます', 'warn'); return; }
    const list = await pendingRels();
    if (!list.length) { toast('取り込む「代理店」の関係はありません（すべて取り込み済みです）', 'info'); return; }
    const box = document.createElement('div');
    box.className = 'ma-imp';
    box.innerHTML = '<p class="ma-imp-lead">リンク集の「＋🔗 関係」のうち「代理店」と書いてあるものを、マスターの「🚢 代理している船会社」へ移します。どちらが代理店かを確かめてください。元の関係は消しません。</p>' +
      list.map((r, i) => {
        const g = guessAgent(r.carrier_a, r.carrier_b);
        const p = parseLabel(r.label);
        const opt = (ag, car) => '<option value="' + esc(ag) + '"' + (g === ag ? ' selected' : '') + '>' + esc(ag) + ' が ' + esc(car) + ' の代理店</option>';
        return '<div class="ma-imp-row" data-i="' + i + '">' +
          '<label class="ma-imp-chk"><input type="checkbox" class="ma-imp-on"' + (g ? ' checked' : '') + '> 「' + esc(r.label || '代理店') + '」：' + esc(r.carrier_a) + ' ⇔ ' + esc(r.carrier_b) + '</label>' +
          '<div class="ma-imp-f"><select class="ar-select ma-imp-dir">' + (g ? '' : '<option value="">（どちらが代理店か選ぶ）</option>') + opt(r.carrier_a, r.carrier_b) + opt(r.carrier_b, r.carrier_a) + '</select>' +
          '<select class="ar-select ma-imp-role">' + ROLES.filter(x => x.v !== 'other').map(x => '<option value="' + x.v + '"' + (x.v === p.role ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('') + '</select>' +
          '<input class="ar-input ma-imp-scope" type="text" value="' + esc(p.scope) + '" placeholder="範囲（空＝日本全体）"></div>' +
        '</div>';
      }).join('');
    const ok = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: '🔗 リンク集の代理店関係を取り込む', content: box, okLabel: 'チェックした関係を移す', cancelLabel: 'やめる' })
      : false;
    if (!ok) return;
    const byAgent = new Map();
    let skipped = 0;
    box.querySelectorAll('.ma-imp-row').forEach(row => {
      if (!row.querySelector('.ma-imp-on').checked) return;
      const r = list[+row.dataset.i];
      const agent = row.querySelector('.ma-imp-dir').value;
      if (!agent) { skipped++; return; }
      const carrier = agent === r.carrier_a ? r.carrier_b : r.carrier_a;
      const e = clean({ carrier: canon(carrier) || carrier, role: row.querySelector('.ma-imp-role').value, scope: row.querySelector('.ma-imp-scope').value });
      const key = canon(agent) || agent;
      (byAgent.get(key) || byAgent.set(key, []).get(key)).push(e);
    });
    let n = 0;
    for (const [agent, adds] of byAgent) {
      const r = recOf(agent);
      const d = Object.assign({}, (r && r.details) || {});
      const cur = Array.isArray(d.agencyOf) ? d.agencyOf.map(clean).filter(Boolean) : [];
      adds.forEach(e => { if (!cur.some(x => canon(x.carrier) === canon(e.carrier) && x.role === e.role && (x.scope || '') === (e.scope || ''))) { cur.push(e); n++; } });
      d.agencyOf = cur;
      if (typeof window.mdSave === 'function') await window.mdSave('sv', (r && r.value) || agent, d);
    }
    toast('🚢 代理店の関係を ' + n + ' 件マスターへ移しました' + (skipped ? '（どちらが代理店か選んでいない ' + skipped + ' 件は移していません）' : ''));
    if (typeof window.refreshAllRowSvChips === 'function') window.refreshAllRowSvChips();
    if (typeof window.bmRerender === 'function') window.bmRerender();
    const open = document.querySelector('.master-detail-agency');
    if (open && typeof window.statsToggleMasterDetail === 'function' && open.dataset.self) {
      const self = open.dataset.self;
      if (!(window.modalGuard && window.modalGuard.isDirty && window.modalGuard.isDirty(document.getElementById('mdDetailModal')))) window.statsToggleMasterDetail('sv', self);
    }
  };
})();
