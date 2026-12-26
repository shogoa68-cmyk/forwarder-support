// ========== 📅 カレンダー（祝日・協力会社休業日・サーチャージ適用日） ==========

let _calHolidays    = [];
let _calSurcharges  = [];
let _calMonthCursor = new Date();          // 表示中の年月（日は無視）
let _calTypeFilter  = '';                  // '' | 'jp' | 'overseas' | 'partner' | 'surcharge' | 'meeting'
let _calCountryFilter = '';
let _calCompanyFilter = '';

const _CAL_TYPE_META = {
  jp:        { label: '🇯🇵 日本の祝日',   dotClass: 'cal-dot--jp' },
  overseas:  { label: '🌍 海外の祝日',     dotClass: 'cal-dot--overseas' },
  partner:   { label: '🤝 協力会社休業日', dotClass: 'cal-dot--partner' },
  surcharge: { label: '💴 サーチャージ',   dotClass: 'cal-dot--surcharge' },
  meeting:   { label: '🗓 面談',           dotClass: 'cal-dot--meeting' },   // 2026-12（js/cal-meeting.js・表 calendar_meetings）
};

function initCalendarTab() {
  _calRenderTypeChips();
  _calLoad();
}

function _fmtDateCal(d) {
  return d ? String(d).slice(0, 10) : '';
}

// ローカルタイムゾーンで YYYY-MM-DD を返す（toISOString は UTC 変換で日付がずれるため使わない）
function _calYmd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- 表示色 ----------
// 行の color 列（ユーザー指定）が最優先。未設定なら種別ごとの既定色にフォールバック。
const _CAL_PALETTE = [
  { hex: '#b3752c', label: 'ブラウン' },
  { hex: '#2b7bb0', label: 'ブルー' },
  { hex: '#3f8c5f', label: 'グリーン' },
  { hex: '#6f5aa0', label: 'パープル' },
  { hex: '#c0564a', label: 'レッド' },
  { hex: '#1f7d8c', label: 'ティール' },
  { hex: '#a85a78', label: 'ピンク' },
  { hex: '#264a8a', label: 'ネイビー' },
  { hex: '#7a7c2e', label: 'オリーブ' },
  { hex: '#5a6e7a', label: 'スレート' },
];
const _CAL_TYPE_COLOR = { jp: '#c0564a', overseas: '#2b7bb0', partner: '#b3752c', surcharge: '#6f5aa0' };

function _calColorOf(row, type) {
  return (row && row.color) || _CAL_TYPE_COLOR[type] || '#7a6a52';
}

// 新規登録時の既定色：既存データで使われていない色を優先し、
// 全色使用済みなら最も使用数の少ない色を返す（「既存以外の色に自動設定」）。
function _calAutoColor() {
  const used = {};
  _calHolidays.forEach(h => { if (h.source_type === 'partner') { const c = _calColorOf(h, 'partner'); used[c] = (used[c] || 0) + 1; } });
  _calSurcharges.forEach(s => { const c = _calColorOf(s, 'surcharge'); used[c] = (used[c] || 0) + 1; });
  let best = _CAL_PALETTE[0].hex, bestN = Infinity;
  _CAL_PALETTE.forEach(p => {
    const n = used[p.hex] || 0;
    if (n < bestN) { bestN = n; best = p.hex; }
  });
  return best;
}

function _calRenderColorChips(selected) {
  const el = document.getElementById('calColorChips');
  if (!el) return;
  el.innerHTML = _CAL_PALETTE.map(p =>
    `<button type="button" class="cal-color-chip${p.hex === selected ? ' is-active' : ''}"`
    + ` style="background:${p.hex}" title="${p.label}"`
    + ` onclick='calSetColor(${JSON.stringify(p.hex)})'></button>`
  ).join('');
}

function calSetColor(hex) {
  const input = document.getElementById('calFormColor');
  if (input) input.value = hex;
  _calRenderColorChips(hex);
}

async function _calLoad() {
  const db  = window.SupabaseClient;
  const grid = document.getElementById('calGridWrap');
  if (!db) {
    if (grid) grid.innerHTML = '<div class="cal-empty">⚠️ DB接続未初期化</div>';
    return;
  }
  if (grid) grid.innerHTML = '<div class="cal-empty">読み込み中…</div>';

  const { data: sd } = await db.auth.getSession();
  const user = sd?.session?.user || null;
  const histBtn   = document.getElementById('calHistBtn');
  const addHolBtn = document.getElementById('calAddHolBtn');
  const addSurBtn = document.getElementById('calAddSurBtn');
  if (histBtn)   histBtn.hidden   = !user;
  if (addHolBtn) addHolBtn.hidden = !user;
  if (addSurBtn) addSurBtn.hidden = !user;
  const addMeetBtn = document.getElementById('calAddMeetBtn');
  if (addMeetBtn) addMeetBtn.hidden = !user || !window.CalMeet;
  const aiBtn = document.getElementById('calAiBtn');
  if (aiBtn) aiBtn.hidden = !user;

  if (!user) {
    if (grid) grid.innerHTML =
      '<div class="cal-empty">チームメンバーとして<a href="#" onclick="cloudLogin();return false;">ログイン</a>するとカレンダーを閲覧できます</div>';
    return;
  }

  const [{ data: hol, error: e1 }, { data: sur, error: e2 }] = await Promise.all([
    db.from('calendar_holidays').select('*').order('event_date'),
    db.from('calendar_surcharges').select('*').order('valid_from', { ascending: false }),
    // 🗓 面談の予定（表が未作成でもほかの予定は出す）と、記録があるかを見るためのマスターのニュース
    window.CalMeet ? window.CalMeet.load(true).catch(() => false) : null,
    typeof window.mnLoad === 'function' ? Promise.resolve(window.mnLoad()).catch(() => false) : null,
  ]);
  if (window.CalMeet && !_calMeetSub) _calMeetSub = window.CalMeet.onChange(() => { if (document.getElementById('calGridWrap')) _calApply(); });

  if (e1 || e2) {
    if (grid) grid.innerHTML =
      '<div class="cal-empty">⚠️ 取得エラー：' + escHtml((e1 || e2).message) + '</div>';
    return;
  }
  _calHolidays   = hol || [];
  _calSurcharges = sur || [];

  _calRenderTypeChips();
  _calApply();
}

let _calMeetSub = null;
function _calApply() {
  _calRenderCountryChips();
  _calRenderCompanyChips();
  _calRenderGrid();
  _calRenderSurchargeList();
}

// ---------- チップ描画 ----------
function _calRenderTypeChips() {
  const el = document.getElementById('calTypeChips');
  if (!el) return;
  const types = [
    { key: '',          label: 'すべて' },
    { key: 'jp',        label: _CAL_TYPE_META.jp.label },
    { key: 'overseas',  label: _CAL_TYPE_META.overseas.label },
    { key: 'partner',   label: _CAL_TYPE_META.partner.label },
    { key: 'surcharge', label: _CAL_TYPE_META.surcharge.label },
  ].concat(window.CalMeet ? [{ key: 'meeting', label: _CAL_TYPE_META.meeting.label }] : []);
  el.innerHTML = types.map(t =>
    `<button class="cal-chip${_calTypeFilter === t.key ? ' is-active' : ''}"
             onclick='calSetType(${JSON.stringify(t.key)})'>${t.label}</button>`
  ).join('');
}

function _calRenderCountryChips() {
  const el  = document.getElementById('calCountryChips');
  const row = document.getElementById('calCountryRow');
  if (!el) return;
  if (_calTypeFilter !== 'overseas') { if (row) row.hidden = true; return; }
  const countries = [...new Set(
    _calHolidays.filter(h => h.source_type === 'overseas' && h.country_code).map(h => h.country_code)
  )].sort();
  if (!countries.length) { if (row) row.hidden = true; return; }
  if (row) row.hidden = false;
  el.innerHTML =
    `<button class="cal-chip${!_calCountryFilter ? ' is-active' : ''}" onclick='calSetCountry("")'>すべて</button>` +
    countries.map(c =>
      `<button class="cal-chip${_calCountryFilter === c ? ' is-active' : ''}"
               onclick='calSetCountry(${JSON.stringify(c)})'>${escHtml(c)}</button>`
    ).join('');
}

function _calRenderCompanyChips() {
  const el  = document.getElementById('calCompanyChips');
  const row = document.getElementById('calCompanyRow');
  if (!el) return;
  if (_calTypeFilter !== 'partner') { if (row) row.hidden = true; return; }
  const companies = [...new Set(
    _calHolidays.filter(h => h.source_type === 'partner' && h.company_name).map(h => h.company_name)
  )].sort();
  if (!companies.length) { if (row) row.hidden = true; return; }
  if (row) row.hidden = false;
  el.innerHTML =
    `<button class="cal-chip${!_calCompanyFilter ? ' is-active' : ''}" onclick='calSetCompany("")'>すべて</button>` +
    companies.map(c =>
      `<button class="cal-chip${_calCompanyFilter === c ? ' is-active' : ''}"
               onclick='calSetCompany(${JSON.stringify(c)})'>${escHtml(c)}</button>`
    ).join('');
}

function calSetType(type) {
  _calTypeFilter    = type;
  _calCountryFilter = '';
  _calCompanyFilter = '';
  _calRenderTypeChips();
  _calApply();
}
function calSetCountry(c) { _calCountryFilter = c; _calApply(); }
function calSetCompany(c) { _calCompanyFilter = c; _calApply(); }

// ---------- フィルタ適用済みイベント一覧（期間つき） ----------
// 戻り値: [{ kind, id, title, tip, color, editable, from, to }]（from/to は 'YYYY-MM-DD'、単日は同値）
function _calBuildEvents() {
  const out = [];

  const holOk = (h) => {
    if (_calTypeFilter && _calTypeFilter !== h.source_type) return false;
    if (_calTypeFilter === 'overseas' && _calCountryFilter && h.country_code !== _calCountryFilter) return false;
    if (_calTypeFilter === 'partner'  && _calCompanyFilter  && h.company_name !== _calCompanyFilter) return false;
    return true;
  };
  _calHolidays.filter(holOk).forEach(h => {
    const from = _fmtDateCal(h.event_date);
    if (!from) return;
    const sub = h.source_type === 'overseas' ? (h.country_code || '') : (h.source_type === 'partner' ? (h.company_name || '') : '');
    out.push({
      kind: 'holiday', id: h.id, title: h.name,
      tip: [sub, h.name, h.note].filter(Boolean).join(' / '),
      color: _calColorOf(h, h.source_type),
      editable: h.source_type === 'partner',
      from, to: _fmtDateCal(h.end_date) || from,
    });
  });

  if (!_calTypeFilter || _calTypeFilter === 'surcharge') {
    _calSurcharges.forEach(s => {
      const from = _fmtDateCal(s.valid_from);
      if (!from) return;
      out.push({
        kind: 'surcharge', id: s.id, title: s.surcharge_name,
        tip: [s.carrier, s.trade_lane, s.amount_note].filter(Boolean).join(' / '),
        color: _calColorOf(s, 'surcharge'),
        editable: true,
        from, to: _fmtDateCal(s.valid_to) || from,
      });
    });
  }
  if (window.CalMeet && (!_calTypeFilter || _calTypeFilter === 'meeting')) out.push(...window.CalMeet.events());
  // 開始が早い順 → 同じ開始日なら期間が長い順（帯が階段状にならず読みやすい）
  out.sort((a, b) =>
    a.from.localeCompare(b.from)
    || b.to.localeCompare(a.to)
    || String(a.title).localeCompare(String(b.title), 'ja'));
  return out;
}

// ---------- 月表示グリッド ----------
function calPrevMonth() { _calMonthCursor.setMonth(_calMonthCursor.getMonth() - 1); _calApply(); }
function calNextMonth() { _calMonthCursor.setMonth(_calMonthCursor.getMonth() + 1); _calApply(); }
function calGoToday()   { _calMonthCursor = new Date(); _calApply(); }

const _CAL_MAX_LANES = 6;   // 1週あたりに積める帯の本数（超過分は「+N」表示）

// イベントを「週ごとの帯（セグメント）」に分解し、重ならないレーンへ割り当てる。
// 週をまたぐ期間は週境界で分割し、実際の開始/終了側だけ角を丸めて連続した1本に見せる。
function _calBuildWeekSegments(events, y, m, startDow, daysInMonth, weekCount) {
  const pad = (n) => String(n).padStart(2, '0');
  const monthStart = `${y}-${pad(m + 1)}-01`;
  const monthEnd   = `${y}-${pad(m + 1)}-${pad(daysInMonth)}`;

  const weeks = Array.from({ length: weekCount }, () => ({ lanes: [], overflow: {} }));

  events.forEach(ev => {
    // 表示中の月からはみ出す部分は切り落とす
    const s = ev.from < monthStart ? monthStart : ev.from;
    const e = ev.to   > monthEnd   ? monthEnd   : ev.to;
    if (s > e) return;

    const cellS = parseInt(s.slice(8, 10), 10) + startDow - 1;
    const cellE = parseInt(e.slice(8, 10), 10) + startDow - 1;

    for (let w = Math.floor(cellS / 7); w <= Math.floor(cellE / 7); w++) {
      const week = weeks[w];
      if (!week) continue;
      const segStart = Math.max(cellS, w * 7);
      const segEnd   = Math.min(cellE, w * 7 + 6);
      const c1 = segStart - w * 7;
      const c2 = segEnd   - w * 7;

      // 空いている最初のレーンを探す
      let lane = week.lanes.findIndex(rowSegs => rowSegs.every(sg => sg.c2 < c1 || sg.c1 > c2));
      if (lane < 0) {
        if (week.lanes.length >= _CAL_MAX_LANES) {
          // 溢れた分は各日の「+N」としてカウントするだけ
          for (let c = c1; c <= c2; c++) week.overflow[c] = (week.overflow[c] || 0) + 1;
          continue;
        }
        week.lanes.push([]);
        lane = week.lanes.length - 1;
      }
      week.lanes[lane].push({
        c1, c2, lane, ev,
        isStart: segStart === cellS && ev.from >= monthStart,
        isEnd:   segEnd   === cellE && ev.to   <= monthEnd,
      });
    }
  });
  return weeks;
}

function _calRenderGrid() {
  const wrap = document.getElementById('calGridWrap');
  const label = document.getElementById('calMonthLabel');
  if (!wrap) return;

  const y = _calMonthCursor.getFullYear();
  const m = _calMonthCursor.getMonth();
  if (label) label.textContent = `${y}年${m + 1}月`;

  const startDow    = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const weekCount   = Math.ceil((startDow + daysInMonth) / 7);
  const todayStr    = _calYmd(new Date());

  const weeks = _calBuildWeekSegments(_calBuildEvents(), y, m, startDow, daysInMonth, weekCount);
  const pad = (n) => String(n).padStart(2, '0');

  const dowNames = ['日', '月', '火', '水', '木', '金', '土'];
  const head = dowNames.map((n, i) =>
    `<div class="cal-dow${i === 0 ? ' cal-dow--sun' : i === 6 ? ' cal-dow--sat' : ''}">${n}</div>`
  ).join('');

  let html = '';
  for (let w = 0; w < weekCount; w++) {
    const week = weeks[w];
    const laneCount = week.lanes.length;

    // 日付セル（背景・枠）
    let cellsHtml = '';
    for (let c = 0; c < 7; c++) {
      const day = w * 7 + c - startDow + 1;
      if (day < 1 || day > daysInMonth) { cellsHtml += '<div class="cal-day cal-day--other-month"></div>'; continue; }
      const ds = `${y}-${pad(m + 1)}-${pad(day)}`;
      const cls = 'cal-day'
        + (ds === todayStr ? ' cal-day--today' : '')
        + (c === 0 ? ' cal-day--sun' : c === 6 ? ' cal-day--sat' : '');
      const over = week.overflow[c] ? `<span class="cal-more">+${week.overflow[c]}</span>` : '';
      cellsHtml += `<div class="${cls}" data-date="${ds}" tabindex="0" role="button" aria-label="${m + 1}月${day}日（${dowNames[c]}）に予定を追加"><div class="cal-day-num">${day}</div>${over}</div>`;
    }

    // 帯（セルの上にオーバーレイ。列をまたいで1本に繋がる）
    const barsHtml = week.lanes.flat().map(sg => {
      const ev = sg.ev;
      const clickAttr = ev.editable
        ? ` onclick="event.stopPropagation();${ev.kind === 'holiday' ? 'calEditHoliday' : ev.kind === 'meeting' ? 'calViewMeeting' : 'calEditSurcharge'}('${escHtml(ev.id)}')"`
        : '';
      const cls = 'cal-bar cal-tip'
        + (sg.isStart ? ' is-start' : '')
        + (sg.isEnd ? ' is-end' : '')
        + (ev.editable ? ' is-editable' : '')
        + (ev.kind === 'meeting' ? ' cal-bar--meeting' : '');
      return `<div class="${cls}" data-tip="${escHtml(ev.tip)}"`
        + ` style="grid-column:${sg.c1 + 1}/${sg.c2 + 2};grid-row:${sg.lane + 1};background:${escHtml(ev.color)}"${clickAttr}>`
        + `<span class="cal-bar-label">${sg.isStart ? '' : '↪ '}${escHtml(ev.title)}</span></div>`;
    }).join('');

    html += `<div class="cal-week" style="--cal-lanes:${laneCount}">`
      + `<div class="cal-week-cells">${cellsHtml}</div>`
      + `<div class="cal-week-bars">${barsHtml}</div>`
      + `</div>`;
  }

  wrap.innerHTML = `<div class="cal-dow-row">${head}</div><div class="cal-weeks">${html}</div>`;
}

// ---------- サーチャージ一覧（グリッド下） ----------
function _calSurchargeBadge(s) {
  const today = _calYmd(new Date());
  if (s.valid_from && s.valid_from > today) return '<span class="lc-exp-badge lc-exp-badge--future">適用前</span>';
  if (s.valid_to && s.valid_to < today)      return '<span class="lc-exp-badge lc-exp-badge--red">期限切れ</span>';
  return '<span class="lc-exp-badge lc-exp-badge--amber">適用中</span>';
}

function _calRenderSurchargeList() {
  const wrap = document.getElementById('calSurchargeListWrap');
  if (!wrap) return;
  // 🗓 面談：これからの面談（＋記録がまだの面談）をグリッドの下に
  const mw = document.getElementById('calMeetingListWrap');
  if (mw) mw.innerHTML = (window.CalMeet && (!_calTypeFilter || _calTypeFilter === 'meeting')) ? window.CalMeet.listHtml() : '';
  if (_calTypeFilter && _calTypeFilter !== 'surcharge') { wrap.innerHTML = ''; return; }
  if (!_calSurcharges.length) { wrap.innerHTML = '<div class="cal-empty">登録されているサーチャージ適用日はありません</div>'; return; }

  wrap.innerHTML = '<h3 class="cal-sub-title">💴 サーチャージ適用日 一覧</h3>' +
    _calSurcharges.map(s => `
      <div class="cal-surcharge-item">
        <div class="cal-surcharge-main">
          <span class="cal-surcharge-swatch" style="background:${escHtml(_calColorOf(s, 'surcharge'))}"></span>
          <span class="cal-surcharge-name">${escHtml(s.surcharge_name)}</span>
          ${_calSurchargeBadge(s)}
          ${s.carrier ? `<span class="cal-surcharge-meta">${escHtml(s.carrier)}</span>` : ''}
          ${s.trade_lane ? `<span class="cal-surcharge-meta">${escHtml(s.trade_lane)}</span>` : ''}
        </div>
        <div class="cal-surcharge-dates">${escHtml(s.valid_from)} 〜 ${escHtml(s.valid_to || '（無期限）')}</div>
        ${s.amount_note ? `<div class="cal-surcharge-note">${escHtml(s.amount_note)}</div>` : ''}
        <div class="cal-surcharge-actions">
          <span class="cal-inline-edit" onclick="calEditSurcharge('${escHtml(s.id)}')" title="編集">✎</span>
          <span class="cal-inline-del" onclick="calDeleteSurcharge('${escHtml(s.id)}')" title="削除">🗑</span>
        </div>
      </div>
    `).join('');
}

// ---------- 追加/編集モーダル ----------
function calToggleFormKind() {
  const kind = document.getElementById('calFormKind')?.value;
  const holEl = document.getElementById('calHolidayFields');
  const surEl = document.getElementById('calSurchargeFields');
  if (holEl) holEl.hidden = kind !== 'holiday';
  if (surEl) surEl.hidden = kind !== 'surcharge';
}

function calFormKindIsHoliday() {
  return document.getElementById('calFormKind')?.value !== 'surcharge';
}

function _calOpenModal(kind, preset) {
  const modal = document.getElementById('calAddModal');
  if (!modal) return;
  const p = preset || {};
  const isEdit = !!p.id;

  document.getElementById('calFormId').value = p.id || '';
  document.getElementById('calFormKind').value = kind;
  calToggleFormKind();

  if (kind === 'holiday') {
    document.getElementById('calFormCompany').value = p.company_name || '';
    document.getElementById('calFormHolDate').value = _fmtDateCal(p.event_date);
    document.getElementById('calFormHolDateTo').value = _fmtDateCal(p.end_date);
    document.getElementById('calFormHolName').value = p.name || '';
    document.getElementById('calFormHolNote').value = p.note || '';
  } else {
    document.getElementById('calFormSurName').value    = p.surcharge_name || '';
    document.getElementById('calFormSurCarrier').value = p.carrier || '';
    document.getElementById('calFormSurLane').value    = p.trade_lane || '';
    document.getElementById('calFormSurFrom').value    = _fmtDateCal(p.valid_from);
    document.getElementById('calFormSurTo').value      = _fmtDateCal(p.valid_to);
    document.getElementById('calFormSurAmount').value  = p.amount_note || '';
    document.getElementById('calFormSurNote').value     = p.note || '';
  }

  // 表示色：編集時は登録済みの色、新規は既存で使われていない色を自動選択
  calSetColor(p.color || (isEdit ? _calColorOf(p, kind === 'holiday' ? 'partner' : 'surcharge') : _calAutoColor()));

  const titleEl = document.getElementById('calModalTitle');
  if (titleEl) {
    titleEl.textContent = kind === 'holiday'
      ? (isEdit ? '🤝 協力会社休業日を編集' : '🤝 協力会社休業日を追加')
      : (isEdit ? '💴 サーチャージ適用日を編集' : '💴 サーチャージ適用日を追加');
  }
  // 編集時のみ削除ボタンを表示
  const delBtn = document.getElementById('calDeleteBtn');
  if (delBtn) delBtn.hidden = !isEdit;
  modal.classList.add('open');
}

// モーダル内の削除ボタン：編集中の行を削除してモーダルを閉じる
function calDeleteFromModal() {
  const id = document.getElementById('calFormId')?.value;
  if (!id) return;
  document.getElementById('calAddModal')?.classList.remove('open');
  if (calFormKindIsHoliday()) calDeleteHoliday(id); else calDeleteSurcharge(id);
}

function openAddCalHolidayModal(preset)   { _calOpenModal('holiday', preset); }
function openAddCalSurchargeModal(preset) { _calOpenModal('surcharge', preset); }

function calEditHoliday(id) {
  const r = _calHolidays.find(h => h.id === id);
  if (!r || r.source_type !== 'partner') return;   // JP/海外はICS管理のため編集不可
  openAddCalHolidayModal(r);
}
function calEditMeeting(id) { if (window.CalMeet) window.CalMeet.edit(id); }
// カレンダーの面談を押したとき：まず見るだけの小窓（準備・記録・編集のボタンつき・2026-12）
function calViewMeeting(id) { if (window.CalMeet) (window.CalMeet.view || window.CalMeet.edit)(id); }
function openAddCalMeetingModal() { if (window.CalMeet) window.CalMeet.open({}); }
function calEditSurcharge(id) {
  const r = _calSurcharges.find(s => s.id === id);
  if (!r) return;
  openAddCalSurchargeModal(r);
}

function closeCalModal(e) {
  if (e && e.target.id !== 'calAddModal') return;
  document.getElementById('calAddModal')?.classList.remove('open');
}

async function saveCalHoliday() {
  const db = window.SupabaseClient;
  if (!db) return;
  const id      = document.getElementById('calFormId')?.value || null;
  const company = document.getElementById('calFormCompany')?.value.trim();
  const date    = document.getElementById('calFormHolDate')?.value;
  const dateTo  = document.getElementById('calFormHolDateTo')?.value || null;
  const name    = document.getElementById('calFormHolName')?.value.trim();
  const note    = document.getElementById('calFormHolNote')?.value.trim() || null;
  const color   = document.getElementById('calFormColor')?.value || null;

  if (!company || !date || !name) { quoteShowToast('⚠️ 協力会社名・日付・名称を入力してください', 'warn'); return; }
  if (dateTo && dateTo < date) { quoteShowToast('⚠️ 終了日は開始日以降の日付を指定してください', 'warn'); return; }

  const btn = document.getElementById('calSaveBtn');
  if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }

  const { data: sd } = await db.auth.getSession();
  let error;
  if (id) {
    const res = await db.from('calendar_holidays').update({
      source_type: 'partner', company_name: company, event_date: date, end_date: dateTo, name, note, color,
    }).eq('id', id).select();
    error = res.error;
    if (!error && (!res.data || res.data.length === 0)) {
      if (btn) { btn.disabled = false; btn.textContent = '保存'; }
      quoteShowToast('⚠️ 更新されませんでした（権限不足の可能性）。管理者に calendar_holidays の UPDATE ポリシーをご確認ください', 'warn', 8000);
      return;
    }
  } else {
    ({ error } = await db.from('calendar_holidays').insert({
      source_type: 'partner', company_name: company, event_date: date, end_date: dateTo, name, note, color,
      created_by: sd?.session?.user?.email || null,
    }));
  }

  if (btn) { btn.disabled = false; btn.textContent = '保存'; }
  if (error) { quoteShowToast('⚠️ 保存エラー：' + error.message, 'warn', 6000); return; }
  quoteShowToast(id ? '✅ 更新しました' : '✅ 休業日を追加しました', 'success', 3000);
  document.getElementById('calAddModal')?.classList.remove('open');
  _calLoad();
}

async function saveCalSurcharge() {
  const db = window.SupabaseClient;
  if (!db) return;
  const id       = document.getElementById('calFormId')?.value || null;
  const name     = document.getElementById('calFormSurName')?.value.trim();
  const carrier  = document.getElementById('calFormSurCarrier')?.value.trim() || null;
  const lane     = document.getElementById('calFormSurLane')?.value.trim() || null;
  const from     = document.getElementById('calFormSurFrom')?.value;
  const to       = document.getElementById('calFormSurTo')?.value || null;
  const amount   = document.getElementById('calFormSurAmount')?.value.trim() || null;
  const note     = document.getElementById('calFormSurNote')?.value.trim() || null;
  const color    = document.getElementById('calFormColor')?.value || null;

  if (!name || !from) { quoteShowToast('⚠️ サーチャージ名・適用開始日を入力してください', 'warn'); return; }
  if (to && to < from) { quoteShowToast('⚠️ 適用終了日は開始日以降の日付を指定してください', 'warn'); return; }

  const btn = document.getElementById('calSaveBtn');
  if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }

  const { data: sd } = await db.auth.getSession();
  let error;
  if (id) {
    const res = await db.from('calendar_surcharges').update({
      surcharge_name: name, carrier, trade_lane: lane, valid_from: from, valid_to: to, amount_note: amount, note, color,
    }).eq('id', id).select();
    error = res.error;
    if (!error && (!res.data || res.data.length === 0)) {
      if (btn) { btn.disabled = false; btn.textContent = '保存'; }
      quoteShowToast('⚠️ 更新されませんでした（権限不足の可能性）。管理者に calendar_surcharges の UPDATE ポリシーをご確認ください', 'warn', 8000);
      return;
    }
  } else {
    ({ error } = await db.from('calendar_surcharges').insert({
      surcharge_name: name, carrier, trade_lane: lane, valid_from: from, valid_to: to, amount_note: amount, note, color,
      created_by: sd?.session?.user?.email || null,
    }));
  }

  if (btn) { btn.disabled = false; btn.textContent = '保存'; }
  if (error) { quoteShowToast('⚠️ 保存エラー：' + error.message, 'warn', 6000); return; }
  quoteShowToast(id ? '✅ 更新しました' : '✅ サーチャージ適用日を追加しました', 'success', 3000);
  document.getElementById('calAddModal')?.classList.remove('open');
  _calLoad();
}

async function calDeleteHoliday(id) {
  const r = _calHolidays.find(h => h.id === id);
  if (!r) return;
  const warn = r.source_type === 'partner'
    ? 'この休業日を削除しますか？'
    : 'この行はICS取込で管理されています。次回取込で復活する場合があります。削除しますか？';
  if (!confirm(warn)) return;
  const db = window.SupabaseClient;
  if (!db) return;
  const { error } = await db.from('calendar_holidays').delete().eq('id', id);
  if (error) { quoteShowToast('⚠️ 削除エラー：' + error.message, 'warn'); return; }
  quoteShowToast('✅ 削除しました', 'success', 2000);
  _calHolidays = _calHolidays.filter(h => h.id !== id);
  _calApply();
}

async function calDeleteSurcharge(id) {
  if (!confirm('このサーチャージ適用日を削除しますか？')) return;
  const db = window.SupabaseClient;
  if (!db) return;
  const { error } = await db.from('calendar_surcharges').delete().eq('id', id);
  if (error) { quoteShowToast('⚠️ 削除エラー：' + error.message, 'warn'); return; }
  quoteShowToast('✅ 削除しました', 'success', 2000);
  _calSurcharges = _calSurcharges.filter(s => s.id !== id);
  _calApply();
}

// ---------- ホバーツールチップ（bookmarks.js の _bmShowNoteTip と同じ方式） ----------
function _calTipEl() {
  let t = document.getElementById('calNoteTip');
  if (!t) {
    t = document.createElement('div');
    t.id = 'calNoteTip';
    t.className = 'cal-note-tip';
    document.body.appendChild(t);
  }
  return t;
}
function _calShowTip(target) {
  const note = target.dataset.tip;
  if (!note) return;
  const t = _calTipEl();
  t.textContent = note;
  t.style.display = 'block';
  const r  = target.getBoundingClientRect();
  const tw = t.offsetWidth, th = t.offsetHeight;
  let left = r.left + r.width / 2 - tw / 2;
  left = Math.max(8, Math.min(left, window.innerWidth - tw - 8));
  let top = r.top - th - 8;
  if (top < 8) top = r.bottom + 8;
  t.style.left = left + 'px';
  t.style.top  = top  + 'px';
}
function _calHideTip() {
  const t = document.getElementById('calNoteTip');
  if (t) t.style.display = 'none';
}
if (!window._calTipDelegated) {
  window._calTipDelegated = true;
  document.addEventListener('mouseover', e => {
    const m = e.target.closest('#tab-calendar .cal-tip');
    if (m) _calShowTip(m);
  });
  document.addEventListener('mouseout', e => {
    if (e.target.closest('#tab-calendar .cal-tip')) _calHideTip();
  });
  document.addEventListener('scroll', _calHideTip, true);
}

// ---------- 変更履歴ビュー ----------
const _CAL_HIST_FIELDS_HOL = [
  { k: 'company_name', n: '協力会社名' },
  { k: 'event_date',   n: '開始日' },
  { k: 'end_date',     n: '終了日' },
  { k: 'name',         n: '名称' },
  { k: 'note',         n: 'メモ' },
  { k: 'color',        n: '表示色' },
];
const _CAL_HIST_FIELDS_SUR = [
  { k: 'surcharge_name', n: 'サーチャージ名' },
  { k: 'carrier',        n: '船社/キャリア' },
  { k: 'trade_lane',     n: '航路' },
  { k: 'valid_from',     n: '適用開始' },
  { k: 'valid_to',       n: '適用終了' },
  { k: 'amount_note',    n: '金額・詳細' },
  { k: 'note',           n: 'メモ' },
  { k: 'color',          n: '表示色' },
];

function _calFmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d)) return escHtml(String(ts));
  return d.toLocaleString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function _calHistDiff(oldData, newData, fields) {
  const o = oldData || {}, n = newData || {};
  const parts = [];
  fields.forEach(({ k, n: name }) => {
    const ov = o[k] == null ? '' : String(o[k]);
    const nv = n[k] == null ? '' : String(n[k]);
    if (ov === nv) return;
    parts.push(
      `<div class="cal-hist-field"><span class="cal-hist-fname">${name}</span>` +
      `<span class="cal-hist-old">${ov ? escHtml(ov) : '（空）'}</span>` +
      `<span class="cal-hist-arrow">→</span>` +
      `<span class="cal-hist-new">${nv ? escHtml(nv) : '（空）'}</span></div>`
    );
  });
  return parts.join('');
}

function _calRenderHistRows(rows, fields, titleKey) {
  const ACT = { INSERT: { cls: 'ins', label: '追加' }, UPDATE: { cls: 'upd', label: '更新' }, DELETE: { cls: 'del', label: '削除' } };
  return rows.map(h => {
    const a = ACT[h.action] || { cls: '', label: h.action || '' };
    const snap = h.new_data || h.old_data || {};
    const title = snap[titleKey] || '(無題)';
    let body = '';
    if (h.action === 'UPDATE') {
      body = _calHistDiff(h.old_data, h.new_data, fields) || '<div class="cal-hist-field cal-hist-nodiff">（表示対象の変更なし）</div>';
    }
    return `<div class="cal-hist-item">
      <div class="cal-hist-row1">
        <span class="cal-hist-act cal-hist-act-${a.cls}">${a.label}</span>
        <span class="cal-hist-title">${escHtml(title)}</span>
      </div>
      <div class="cal-hist-row2">
        <span class="cal-hist-who">${escHtml(h.changed_by || '不明')}</span>
        <span class="cal-hist-when">${_calFmtTime(h.changed_at)}</span>
      </div>
      ${body ? `<div class="cal-hist-body">${body}</div>` : ''}
    </div>`;
  }).join('');
}

async function openCalHistory() {
  const modal = document.getElementById('calHistModal');
  const list  = document.getElementById('calHistList');
  if (!modal || !list) return;
  modal.classList.add('open');
  list.innerHTML = '<div class="cal-empty">読み込み中…</div>';

  const db = window.SupabaseClient;
  if (!db) { list.innerHTML = '<div class="cal-empty">⚠️ DB接続が未初期化です</div>'; return; }
  const [{ data: hHist, error: e1 }, { data: sHist, error: e2 }] = await Promise.all([
    db.from('calendar_holidays_history').select('*').order('changed_at', { ascending: false }).limit(100),
    db.from('calendar_surcharges_history').select('*').order('changed_at', { ascending: false }).limit(100),
  ]);
  if (e1 || e2) {
    list.innerHTML = '<div class="cal-empty">⚠️ 取得エラー：' + escHtml((e1 || e2).message) +
      '<br><small>（履歴テーブル未作成の場合は docs/sql/calendar-migration.sql を実行してください）</small></div>';
    return;
  }
  if ((!hHist || !hHist.length) && (!sHist || !sHist.length)) {
    list.innerHTML = '<div class="cal-empty">変更履歴はまだありません</div>';
    return;
  }
  const holRows = _calRenderHistRows(hHist || [], _CAL_HIST_FIELDS_HOL, 'name');
  const surRows = _calRenderHistRows(sHist || [], _CAL_HIST_FIELDS_SUR, 'surcharge_name');
  list.innerHTML =
    (holRows ? `<h4 class="cal-hist-group-title">🤝 祝日・休業日</h4>${holRows}` : '') +
    (surRows ? `<h4 class="cal-hist-group-title">💴 サーチャージ</h4>${surRows}` : '');
}

function closeCalHistory(e) {
  if (e && e.target.id !== 'calHistModal') return;
  document.getElementById('calHistModal')?.classList.remove('open');
}

// ---------- window 公開 ----------
window.initCalendarTab        = initCalendarTab;
window.calReload             = _calLoad;   // 🤖 お知らせからの登録（js/cal-ai.js）のあとに読み直す
window.calPrevMonth           = calPrevMonth;
window.calNextMonth           = calNextMonth;
window.calGoToday             = calGoToday;
window.calSetType             = calSetType;
window.calSetCountry          = calSetCountry;
window.calSetCompany          = calSetCompany;
window.calToggleFormKind      = calToggleFormKind;
window.calFormKindIsHoliday   = calFormKindIsHoliday;
window.openAddCalHolidayModal   = openAddCalHolidayModal;
window.openAddCalSurchargeModal = openAddCalSurchargeModal;
window.calEditHoliday          = calEditHoliday;
window.calEditSurcharge        = calEditSurcharge;
window.closeCalModal          = closeCalModal;
window.calDeleteFromModal     = calDeleteFromModal;
window.calSetColor            = calSetColor;
window.saveCalHoliday         = saveCalHoliday;
window.saveCalSurcharge       = saveCalSurcharge;
window.calDeleteHoliday       = calDeleteHoliday;
window.calDeleteSurcharge     = calDeleteSurcharge;
window.openCalHistory         = openCalHistory;
window.closeCalHistory        = closeCalHistory;


// ---------- 日付を押して予定を追加（2026-12・Google カレンダー／iOS カレンダーのように） ----------
// 日付のマス（.cal-day[data-date]）を押すと、その日の小窓 #calQuickAdd：その日の予定の一覧（押すと開く）と
// ［🗓 面談］［🤝 協力会社休業日］［💴 サーチャージ適用日］＝その日を入れた状態で追加の窓を開く。
// ログインしていないとき（追加のボタンが隠れているとき）は出さない。帯（.cal-bar）を押したときは今までどおりその予定を開く。
function _calQaClose() { const p = document.getElementById('calQuickAdd'); if (p) p.remove(); document.querySelectorAll('.cal-day.is-qa').forEach(d => d.classList.remove('is-qa')); }
function _calQaOpen(cell) {
  _calQaClose();
  const ds = cell && cell.dataset.date; if (!ds) return;
  const canAdd = !!document.getElementById('calAddHolBtn') && !document.getElementById('calAddHolBtn').hidden;
  if (!canAdd) return;
  const d = new Date(ds + 'T00:00:00');
  const dow = '日月火水木金土'[d.getDay()];
  const evs = _calBuildEvents().filter(ev => ev.from <= ds && ev.to >= ds);
  const p = document.createElement('div');
  p.id = 'calQuickAdd'; p.className = 'cal-qa'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', `${d.getMonth() + 1}月${d.getDate()}日に予定を追加`);
  const evHtml = evs.length
    ? '<ul class="cal-qa-evs">' + evs.map(ev => `<li><button type="button" class="cal-qa-ev" data-qa="ev" data-kind="${escHtml(ev.kind)}" data-id="${escHtml(ev.id)}"${ev.editable ? '' : ' disabled'}>`
        + `<span class="cal-qa-dot" style="background:${escHtml(ev.color)}"></span><span class="cal-qa-evt">${escHtml(ev.title)}</span></button></li>`).join('') + '</ul>'
    : '<p class="cal-qa-none">予定はありません</p>';
  const add = [];
  if (window.CalMeet) add.push(['meeting', '🗓 面談']);
  add.push(['holiday', '🤝 協力会社休業日'], ['surcharge', '💴 サーチャージ適用日']);
  p.innerHTML = `<div class="cal-qa-h"><b>${d.getMonth() + 1}月${d.getDate()}日（${dow}）</b><button type="button" class="cal-qa-x" data-qa="close" aria-label="閉じる">✕</button></div>`
    + evHtml
    + '<div class="cal-qa-addl">この日に追加</div><div class="cal-qa-adds">'
    + add.map(([k, l]) => `<button type="button" class="cal-qa-add" data-qa="add" data-kind="${k}" data-date="${ds}">＋ ${l}</button>`).join('') + '</div>';
  document.body.appendChild(p);
  cell.classList.add('is-qa');
  const W = Math.min(300, innerWidth - 16);
  p.style.width = W + 'px';
  if (innerWidth <= 600) p.classList.add('is-sheet');
  else {
    const r = cell.getBoundingClientRect(), h = p.offsetHeight;
    let left = r.right + 8; if (left + W > innerWidth - 8) left = r.left - W - 8; if (left < 8) left = Math.max(8, Math.min(r.left, innerWidth - W - 8));
    let top = r.top; if (top + h > innerHeight - 8) top = Math.max(8, innerHeight - h - 8);
    p.style.left = left + 'px'; p.style.top = top + 'px';
  }
  const first = p.querySelector('.cal-qa-add'); if (first) first.focus({ preventScroll: true });
}
function _calQaAdd(kind, ds) {
  _calQaClose();
  if (kind === 'meeting') { if (window.CalMeet) window.CalMeet.open({ meet_date: ds }); return; }
  if (kind === 'holiday') { openAddCalHolidayModal({ event_date: ds }); return; }
  if (kind === 'surcharge') openAddCalSurchargeModal({ valid_from: ds });
}
document.addEventListener('click', e => {
  const qa = e.target.closest('#calQuickAdd [data-qa]');
  if (qa) {
    e.preventDefault();
    const k = qa.dataset.qa;
    if (k === 'close') _calQaClose();
    else if (k === 'add') _calQaAdd(qa.dataset.kind, qa.dataset.date);
    else if (k === 'ev') {
      _calQaClose();
      const id = qa.dataset.id;
      if (qa.dataset.kind === 'meeting') calViewMeeting(id); else if (qa.dataset.kind === 'holiday') calEditHoliday(id); else calEditSurcharge(id);
    }
    return;
  }
  if (e.target.closest('#calQuickAdd')) return;
  const cell = e.target.closest('#calGridWrap .cal-day[data-date]');
  if (cell && !e.target.closest('.cal-bar')) { if (cell.classList.contains('is-qa')) _calQaClose(); else _calQaOpen(cell); return; }
  if (document.getElementById('calQuickAdd')) _calQaClose();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.getElementById('calQuickAdd')) { _calQaClose(); e.stopPropagation(); return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.matches && e.target.matches('#calGridWrap .cal-day[data-date]')) { e.preventDefault(); _calQaOpen(e.target); }
}, true);
window.addEventListener('resize', () => { if (document.getElementById('calQuickAdd')) _calQaClose(); });
