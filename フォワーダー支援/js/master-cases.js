/* ===================================================================
 * 📂 マスター ⇔ 見積・進行のつなぎ（2026-12）
 *
 * お客様・サブコン・代理店のマスターから「この会社とどんな案件をやってきたか」を見る。
 *   ・つなぎは番号（master_details.id）で持つ表 master_case_links（docs/sql/master-case-links.sql）。
 *     自動でつなぐのはサーバー（見積・進行の保存、マスター・別名の変更のたびに）。ここでは読むのと、人の手直しだけ。
 *   ・マスター詳細の「📂 案件」タブ（master-tabs.js が mlkMount を呼ぶ）：まとめ・絞り込み・一覧・［＋ 案件をつなぐ］・［✕ 外す］
 *   ・同じタブの下に「🚢 過去の出荷」（基幹システムから取り込んだ記録・shipment-history.js の shpMountMaster）
 *   ・マスター管理の見出しの［🔗 つながっていない名前 N］（stats.js が mlkUnlinkedBtnHtml を呼ぶ）：
 *     マスターにも別名にも無い名前の一覧 → つなぐ先のマスターを選んで「この N 件だけつなぐ」または「〇〇の別名にする（名寄せ）」
 *   how：auto＝自動／manual＝人がつないだ／off＝人が「つながない」と決めた（一覧には出さない）
 * 窓口：mlkMount(panel, field, value, setSum) ／ mlkUnlinkedBtnHtml() ／ mlkOpenUnlinked() ／ mlkData(field, value)
 * =================================================================== */
(function () {
  'use strict';

  const TABLE = 'master_case_links';
  const KIND_LABEL = { customer: 'お客様', sv: 'サブコン', agent: '代理店' };
  const ROLE_LABEL = { customer: 'お客様として', sv: 'サブコンとして' };
  const PAGE = 40;
  const WON = s => /受注/.test(s || '');
  const LOST = s => /失注/.test(s || '');

  const _c = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const _me = () => { const u = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null; return u ? (u.email || '') : ''; };
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'success', ms || 3200); };
  const ymd = ts => { if (!ts) return ''; const d = new Date(ts); return isNaN(d) ? '' : d.getFullYear() + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0'); };
  const tsOf = v => { const t = v ? new Date(v).getTime() : 0; return isNaN(t) ? 0 : t; };
  const isMissing = e => !!e && (e.code === '42P01' || e.code === 'PGRST205' || e.code === 'PGRST202' || /master_case_links|mcl_unlinked/.test(e.message || '') && /(does not exist|Could not find|schema cache)/i.test(e.message || ''));
  let _missing = false;

  // ---- 読み込み ----
  async function _ensureQuotes() {
    let rows = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
    if (!rows.length && _me() && typeof window.cloudListPresets === 'function') {
      try { await window.cloudListPresets(true); } catch (e) { /* 無視 */ }
      rows = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
    }
    return rows;
  }
  const JOB_COLS = 'id,kind,title,customer,status,preset_id,created_at,updated_at,dir:data->>dir,mode:data->>mode,route:data->>route';

  // この会社の案件をまとめて読む。戻り値 { items, links, missing, error }
  async function load(field, value) {
    const c = _c();
    if (!c || !_me()) return { error: 'login' };
    const id = typeof window.mdIdOf === 'function' ? window.mdIdOf(field, value) : null;
    if (!id) return { error: 'noid' };
    const { data: links, error } = await c.from(TABLE).select('id,preset_id,job_id,role,sv_roles,how').eq('master_id', id);
    if (error) { if (isMissing(error)) { _missing = true; return { missing: true }; } return { error: error.message || String(error) }; }
    _missing = false;
    const on = (links || []).filter(l => l.how !== 'off');
    const qRows = await _ensureQuotes();
    const qById = new Map(qRows.map(r => [String(r.id), r]));
    const pIds = [...new Set(on.filter(l => l.preset_id).map(l => l.preset_id))];
    const jIds = [...new Set(on.filter(l => l.job_id).map(l => l.job_id))];
    let jobs = [];
    if (pIds.length || jIds.length) {
      const ors = [];
      if (jIds.length) ors.push('id.in.(' + jIds.join(',') + ')');
      if (pIds.length) ors.push('preset_id.in.(' + pIds.join(',') + ')');
      const r = await c.from('ops_jobs').select(JOB_COLS).or(ors.join(','));
      if (!r.error) jobs = r.data || [];
    }
    const jobsByPreset = new Map();
    jobs.forEach(j => { if (j.preset_id) { const a = jobsByPreset.get(j.preset_id) || []; a.push(j); jobsByPreset.set(j.preset_id, a); } });
    const items = [], seenQ = new Set(), seenJ = new Set();
    // 見積（同じ見積に お客様／サブコン の両方でつながっていれば 1 行にまとめる）
    on.filter(l => l.preset_id).forEach(l => {
      if (seenQ.has(l.preset_id)) { const it = items.find(x => x.type === 'q' && x.id === l.preset_id); if (it) { it.roles.push(l.role); it.svRoles = [...new Set(it.svRoles.concat(l.sv_roles || []))]; it.links.push(l); } return; }
      seenQ.add(l.preset_id);
      const q = qById.get(String(l.preset_id)) || {};
      const js = jobsByPreset.get(l.preset_id) || [];
      js.forEach(j => seenJ.add(j.id));
      items.push({
        type: 'q', id: l.preset_id, roles: [l.role], svRoles: (l.sv_roles || []).slice(), links: [l],
        name: q.name || '（見積が見つかりません）', ref: q.ref || '', status: q.status || '', customer: q.customer || '',
        pol: q.pol || '', pod: q.pod || '', mode: q.transport_mode || '', inco: q.incoterms || '', carrier: q.carrier || '',
        ts: tsOf(q.created_at) || tsOf(q.updated_at), upd: tsOf(q.updated_at), jobs: js, known: !!q.id,
      });
    });
    // 見積とつながらない進行（スポット・レギュラー）
    on.filter(l => l.job_id && !seenJ.has(l.job_id)).forEach(l => {
      if (seenJ.has(l.job_id)) return; seenJ.add(l.job_id);
      const j = jobs.find(x => x.id === l.job_id) || {};
      items.push({
        type: 'j', id: l.job_id, roles: [l.role], svRoles: [], links: [l],
        name: j.title || '（進行が見つかりません）', ref: '', status: j.status || '', kind: j.kind || '', customer: j.customer || '',
        route: j.route || '', mode: j.mode || '', dir: j.dir || '', ts: tsOf(j.created_at) || tsOf(j.updated_at), upd: tsOf(j.updated_at), jobs: [], known: !!j.id,
      });
    });
    items.sort((a, b) => b.ts - a.ts);
    return { id, items, links: links || [] };
  }

  // ---- まとめ ----
  function top(map, n) { return [...map.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'ja')).slice(0, n); }
  function summarize(items, field) {
    const q = items.filter(i => i.type === 'q'), j = items.filter(i => i.type === 'j');
    const won = q.filter(i => WON(i.status)).length, lost = q.filter(i => LOST(i.status)).length;
    const routes = new Map(), modes = new Map(), custs = new Map(), roles = new Map();
    items.forEach(i => {
      const r = i.type === 'q' ? [i.pol, i.pod].filter(Boolean).join(' → ') : i.route;
      if (r) routes.set(r, (routes.get(r) || 0) + 1);
      if (i.mode) modes.set(i.mode, (modes.get(i.mode) || 0) + 1);
      if (i.customer && field !== 'customer') custs.set(i.customer, (custs.get(i.customer) || 0) + 1);
      i.svRoles.forEach(x => roles.set(x, (roles.get(x) || 0) + 1));
    });
    const running = items.reduce((n, i) => n + (i.type === 'j' ? (i.status === 'active' ? 1 : 0) : i.jobs.filter(x => x.status === 'active').length), 0);
    return { nq: q.length, nj: j.length, won, lost, decided: won + lost, running, last: items.length ? items[0].ts : 0,
      routes: top(routes, 3), modes: top(modes, 3), custs: top(custs, 4), roles: top(roles, 5) };
  }
  window.mlkData = async function (field, value) { const r = await load(field, value); return r.items ? Object.assign({ summary: summarize(r.items, field) }, r) : r; };

  // ---- 📂 案件タブ ----
  const ST = new WeakMap();   // panel → 状態
  window.mlkMount = function (panel, field, value, setSum) {
    if (!panel) return;
    const st = { field, value, setSum: setSum || (() => {}), items: [], view: 'all', status: '', period: '', q: '', limit: PAGE, adding: false, loading: true };
    ST.set(panel, st);
    panel.innerHTML = '<div class="mlk-wrap"><p class="mlk-note">読み込んでいます…</p></div><div class="shp-mlk" hidden></div>';
    const wrap = panel.firstChild;
    // 🚢 過去の出荷（基幹システムから取り込んだ記録・js/shipment-history.js）。記録が無い会社は何も出さない
    if (typeof window.shpMountMaster === 'function') window.shpMountMaster(panel.querySelector('.shp-mlk'), field, value);
    wrap.addEventListener('click', e => onClick(panel, e));
    wrap.addEventListener('input', e => onInput(panel, e));
    wrap.addEventListener('change', e => onInput(panel, e));
    refresh(panel);
  };
  async function refresh(panel) {
    const st = ST.get(panel); if (!st) return;
    st.loading = true;
    const r = await load(st.field, st.value);
    st.loading = false; st.res = r; st.items = r.items || [];
    st.setSum(st.items.length ? st.items.length + '件' : '');
    render(panel);
  }
  function filtered(st) {
    const now = Date.now(), days = { y1: 365, m6: 183, m3: 92 }[st.period] || 0;
    const q = st.q.trim().toLowerCase();
    return st.items.filter(i => {
      if (st.view === 'q' && i.type !== 'q') return false;
      if (st.view === 'j' && i.type !== 'j') return false;
      if (st.status === 'won' && !WON(i.status)) return false;
      if (st.status === 'lost' && !LOST(i.status)) return false;
      if (st.status === 'open' && (WON(i.status) || LOST(i.status) || i.type !== 'q')) return false;
      if (st.status === 'run' && !(i.type === 'j' ? i.status === 'active' : i.jobs.some(x => x.status === 'active'))) return false;
      if (days && i.ts && now - i.ts > days * 864e5) return false;
      if (q && ![i.name, i.ref, i.customer, i.pol, i.pod, i.route, i.carrier, i.svRoles.join(' ')].join(' ').toLowerCase().includes(q)) return false;
      return true;
    });
  }
  const chips = (arr, fmt) => arr.map(([k, n]) => `<span class="mlk-chip">${esc(fmt ? fmt(k) : k)} <i>${n}</i></span>`).join('');
  const JOB_ST = { active: '進行中', done: '完了', archived: 'しまった' };
  function rowHtml(i, st) {
    const route = i.type === 'q' ? [i.pol, i.pod].filter(Boolean).join(' → ') : i.route;
    const meta = [route, i.mode, i.type === 'q' && st.field !== 'customer' && i.customer ? '👤 ' + i.customer : ''].filter(Boolean).map(esc).join('<span class="mlk-dot">・</span>');
    const roleChips = i.svRoles.map(r => `<span class="mlk-role">${esc(r)}</span>`).join('') +
      (i.roles.includes('customer') && st.field !== 'customer' ? '<span class="mlk-role is-cust">お客様</span>' : '');
    const jobChips = i.type === 'q' ? i.jobs.map(j => `<span class="mlk-job" data-st="${esc(j.status)}" title="進行管理">📦 ${esc(JOB_ST[j.status] || j.status)}</span>`).join('') : '';
    const manual = i.links.some(l => l.how === 'manual') ? '<span class="mlk-hand" title="人が手でつないだ案件です">手でつないだ</span>' : '';
    const stLabel = i.type === 'q' ? (i.status || '—') : (i.kind === 'regular' ? 'レギュラー' : 'スポット') + '・' + (JOB_ST[i.status] || i.status || '—');
    const stCls = WON(i.status) ? 'is-won' : LOST(i.status) ? 'is-lost' : i.type === 'j' ? 'is-job' : '';
    return `<li class="mlk-item" data-type="${i.type}" data-id="${esc(i.id)}">` +
      `<button type="button" class="mlk-main" data-mlk="peek" title="${i.type === 'q' ? '見積をのぞく（プレビュー）' : '進行を開く'}">` +
        `<span class="mlk-date">${ymd(i.ts)}</span>` +
        `<span class="mlk-st ${stCls}">${esc(stLabel)}</span>` +
        `<span class="mlk-name">${i.type === 'j' ? '📦 ' : ''}${esc(i.name)}${i.ref ? ` <small>${esc(i.ref)}</small>` : ''}</span>` +
        (meta ? `<span class="mlk-meta">${meta}</span>` : '') +
        ((roleChips || jobChips || manual) ? `<span class="mlk-tags">${roleChips}${jobChips}${manual}</span>` : '') +
      `</button>` +
      `<span class="mlk-acts"><button type="button" class="mlk-btn" data-mlk="open" title="${i.type === 'q' ? '見積の画面で開く' : '進行管理で開く'}">開く</button>` +
      `<button type="button" class="mlk-x" data-mlk="unlink" title="この案件とのつなぎを外す（${i.links.some(l => l.how === 'auto') ? '自動でつながらないようにします' : '手でつないだ分を消します'}）" aria-label="つなぎを外す">✕</button></span></li>`;
  }
  function render(panel) {
    const st = ST.get(panel); if (!st) return;
    const wrap = panel.querySelector('.mlk-wrap'); if (!wrap) return;
    const r = st.res || {};
    if (r.missing) { wrap.innerHTML = '<p class="mlk-note">⚠️ 案件とのつなぎの保存先（master_case_links）がまだありません。管理者が <code>docs/sql/master-case-links.sql</code> を Supabase で実行すると使えます。</p>'; return; }
    if (r.error === 'login') { wrap.innerHTML = '<p class="mlk-note">🔒 ログインすると、この会社の見積・進行の一覧が出ます。</p>'; return; }
    if (r.error === 'noid') { wrap.innerHTML = '<p class="mlk-note">この名前はまだマスターの番号を持っていません。マスターに登録（または詳細を保存）すると、案件と自動でつながります。</p>'; return; }
    if (r.error) { wrap.innerHTML = `<p class="mlk-note">⚠️ 読み込めませんでした：${esc(r.error)} <button type="button" class="mlk-btn" data-mlk="reload">もう一度</button></p>`; return; }
    const s = summarize(st.items, st.field);
    const rate = s.decided ? Math.round(s.won / s.decided * 100) + '%' : '—';
    const tiles = `<div class="mlk-tiles">` +
      `<div class="mlk-tile"><span class="mlk-tl">見積</span><b>${s.nq}</b><span class="mlk-ts">受注 ${s.won}・失注 ${s.lost}</span></div>` +
      `<div class="mlk-tile"><span class="mlk-tl">受注率</span><b>${rate}</b><span class="mlk-ts">決まった ${s.decided} 件のうち</span></div>` +
      `<div class="mlk-tile"><span class="mlk-tl">進行中</span><b>${s.running}</b><span class="mlk-ts">見積なしの進行 ${s.nj} 件</span></div>` +
      `<div class="mlk-tile"><span class="mlk-tl">いちばん新しい</span><b class="mlk-tv-s">${s.last ? ymd(s.last) : '—'}</b><span class="mlk-ts">作った日</span></div></div>`;
    const facts = [
      s.routes.length ? `<div class="mlk-fact"><span class="mlk-fl">よく出るルート</span>${chips(s.routes)}</div>` : '',
      s.roles.length ? `<div class="mlk-fact"><span class="mlk-fl">サブコンとしての役</span>${chips(s.roles)}</div>` : '',
      s.custs.length ? `<div class="mlk-fact"><span class="mlk-fl">どのお客様の案件か</span>${chips(s.custs)}</div>` : '',
      s.modes.length ? `<div class="mlk-fact"><span class="mlk-fl">輸送</span>${chips(s.modes)}</div>` : '',
    ].join('');
    const list = filtered(st);
    const seg = (k, l) => `<button type="button" class="mlk-seg-b${st.view === k ? ' is-on' : ''}" data-mlk="view" data-v="${k}" aria-pressed="${st.view === k}">${l}</button>`;
    const sel = (name, cur, opts) => `<select class="mlk-sel" data-mlk-f="${name}" aria-label="${name === 'status' ? '状態で絞る' : '期間で絞る'}">${opts.map(([v, l]) => `<option value="${v}"${cur === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    const tools = `<div class="mlk-tools"><span class="mlk-seg" role="group" aria-label="種類">${seg('all', 'すべて ' + st.items.length)}${seg('q', '見積 ' + s.nq)}${seg('j', '進行 ' + s.nj)}</span>` +
      sel('status', st.status, [['', '状態：すべて'], ['won', '受注'], ['open', '結果待ち'], ['lost', '失注'], ['run', '進行中']]) +
      sel('period', st.period, [['', '全期間'], ['y1', '1 年以内'], ['m6', '半年以内'], ['m3', '3 か月以内']]) +
      `<input type="search" class="mlk-q" data-mlk-f="q" placeholder="案件名・REF#・港で探す" value="${esc(st.q)}" aria-label="案件を探す">` +
      `<button type="button" class="mlk-btn is-add" data-mlk="add" aria-expanded="${st.adding}">＋ 案件をつなぐ</button></div>`;
    const add = st.adding ? addHtml(st) : '';
    const shown = list.slice(0, st.limit);
    const body = !st.items.length
      ? '<p class="mlk-empty">この会社とつながっている案件はまだありません。見積のお客様・サブコンにこの名前（または別名）が入ると、自動でここに出ます。</p>'
      : !list.length ? '<p class="mlk-empty">条件に合う案件はありません。</p>'
        : `<ul class="mlk-list">${shown.map(i => rowHtml(i, st)).join('')}</ul>` +
          (list.length > shown.length ? `<button type="button" class="mlk-more" data-mlk="more">もっと見る（残り ${list.length - shown.length} 件）</button>` : '');
    const kind = KIND_LABEL[st.field] || '';
    wrap.innerHTML = tiles + (facts ? `<div class="mlk-facts">${facts}</div>` : '') + tools + add + body +
      `<p class="mlk-foot">見積のお客様・サブコン欄にこの${esc(kind)}の名前・別名が入ると自動でつながります（名前を変えてもつながったまま）。✕ で外した案件は、名前が同じでもつながりません。</p>`;
  }

  // ［＋ 案件をつなぐ］：まだつながっていない見積・進行から探して選ぶ
  let _allJobs = null;
  async function _jobsList() {
    if (_allJobs) return _allJobs;
    const c = _c(); if (!c) return [];
    const r = await c.from('ops_jobs').select('id,kind,title,customer,status,preset_id,created_at').is('preset_id', null).neq('status', 'archived').order('created_at', { ascending: false }).limit(300);
    _allJobs = r.error ? [] : (r.data || []);
    setTimeout(() => { _allJobs = null; }, 60000);
    return _allJobs;
  }
  function addHtml(st) {
    const roleSel = st.field === 'agent'
      ? `<select class="mlk-sel" data-mlk-f="addRole" aria-label="どの役でつなぐか"><option value="sv"${st.addRole !== 'customer' ? ' selected' : ''}>サブコンとして</option><option value="customer"${st.addRole === 'customer' ? ' selected' : ''}>お客様として</option></select>` : '';
    const q = String(st.addQ || '').trim().toLowerCase();
    const have = new Set(st.items.map(i => i.id));
    const off = new Set((st.res && st.res.links || []).filter(l => l.how === 'off').map(l => l.preset_id || l.job_id));
    let cand = [];
    if (q) {
      const qs = (typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [])
        .filter(r => !have.has(r.id) && [r.name, r.ref, r.customer, r.pol, r.pod].join(' ').toLowerCase().includes(q))
        .map(r => ({ type: 'q', id: r.id, name: r.name, sub: [r.ref, r.customer, ymd(r.created_at || r.updated_at)].filter(Boolean).join('・'), off: off.has(r.id) }));
      const js = (st.jobsCache || []).filter(j => !have.has(j.id) && [j.title, j.customer].join(' ').toLowerCase().includes(q))
        .map(j => ({ type: 'j', id: j.id, name: '📦 ' + j.title, sub: [j.customer, ymd(j.created_at)].filter(Boolean).join('・'), off: off.has(j.id) }));
      cand = qs.concat(js).slice(0, 12);
    }
    return `<div class="mlk-add"><div class="mlk-add-row"><input type="search" class="mlk-q" data-mlk-f="addQ" placeholder="つなぐ案件を探す（案件名・REF#・お客様）" value="${esc(st.addQ || '')}" aria-label="つなぐ案件を探す">${roleSel}</div>` +
      (q ? (cand.length ? `<ul class="mlk-cands">${cand.map(c => `<li><button type="button" class="mlk-cand" data-mlk="link" data-type="${c.type}" data-id="${esc(c.id)}"><b>${esc(c.name)}</b>${c.sub ? `<small>${esc(c.sub)}</small>` : ''}${c.off ? '<small class="mlk-was-off">以前に外した案件</small>' : ''}</button></li>`).join('')}</ul>` : '<p class="mlk-note">見つかりません。</p>') : '<p class="mlk-note">2 文字ほど入れると候補が出ます。</p>') +
      '</div>';
  }

  async function onClick(panel, e) {
    const b = e.target.closest('[data-mlk]'); if (!b) return;
    const st = ST.get(panel); if (!st) return;
    const k = b.dataset.mlk, li = b.closest('.mlk-item');
    const item = li ? st.items.find(i => i.id === li.dataset.id && i.type === li.dataset.type) : null;
    if (k === 'reload') return refresh(panel);
    if (k === 'view') { st.view = b.dataset.v; st.limit = PAGE; return render(panel); }
    if (k === 'more') { st.limit += PAGE; return render(panel); }
    if (k === 'add') {
      st.adding = !st.adding; render(panel);
      if (st.adding) { st.jobsCache = await _jobsList(); const i = panel.querySelector('[data-mlk-f="addQ"]'); if (i) i.focus(); }
      return;
    }
    if (k === 'peek' && item) {
      if (item.type === 'q' && typeof window.cloudPreviewPreset === 'function') return window.cloudPreviewPreset(item.id);
      return openCase(item);
    }
    if (k === 'open' && item) return openCase(item);
    if (k === 'unlink' && item) return unlink(panel, item);
    if (k === 'link') return link(panel, b.dataset.type, b.dataset.id);
  }
  function onInput(panel, e) {
    const t = e.target, f = t && t.dataset && t.dataset.mlkF; if (!f) return;
    const st = ST.get(panel); if (!st) return;
    const pos = t.selectionStart;
    st[f] = t.value; if (f !== 'addQ' && f !== 'addRole') st.limit = PAGE;
    if ((f === 'q' || f === 'addQ') && e.type === 'change') return;
    render(panel);
    if (f === 'q' || f === 'addQ') { const n = panel.querySelector(`[data-mlk-f="${f}"]`); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (er) { /* 無視 */ } } }
  }
  function openCase(item) {
    if (typeof window.opsOpenTarget !== 'function') return;
    const go = () => window.opsOpenTarget((item.type === 'q' ? 'q:' : 'j:') + item.id);
    const m = document.getElementById('mdDetailModal');
    if (m && !m.hidden && typeof window.statsCloseMasterDetail === 'function') {
      window.statsCloseMasterDetail();
      // 未保存の確認が出たときは、閉じてから開く
      let n = 0; const wait = () => { const mm = document.getElementById('mdDetailModal'); if (!mm || mm.hidden || !document.body.contains(mm)) return go(); if (++n < 100) setTimeout(wait, 150); }; wait();
    } else go();
  }
  async function unlink(panel, item) {
    const st = ST.get(panel), c = _c(); if (!c || !st) return;
    const ok = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: 'この案件とのつなぎを外しますか？', lines: ['「' + item.name + '」を、この会社の案件から外します。', '名前が同じでも、この案件とは自動でつながらなくなります（あとで［＋ 案件をつなぐ］で戻せます）。'], okLabel: '外す' })
      : window.confirm('この案件とのつなぎを外しますか？');
    if (!ok) return;
    let err = null;
    for (const l of item.links) {
      const r = l.how === 'auto' ? await c.from(TABLE).update({ how: 'off' }).eq('id', l.id) : await c.from(TABLE).delete().eq('id', l.id);
      if (r.error) err = r.error;
    }
    if (err) return toast('⚠️ 外せませんでした：' + (err.message || err), 'warn', 6000);
    toast('✕ 「' + item.name + '」とのつなぎを外しました');
    refresh(panel);
  }
  async function link(panel, type, id) {
    const st = ST.get(panel), c = _c(); if (!c || !st || !st.res || !st.res.id) return;
    const role = st.field === 'customer' ? 'customer' : st.field === 'sv' ? 'sv' : (st.addRole === 'customer' ? 'customer' : 'sv');
    const target = type === 'q' ? { preset_id: id } : { job_id: id };
    const prev = (st.res.links || []).find(l => (l.preset_id || l.job_id) === id && l.role === role);
    const r = prev ? await c.from(TABLE).update({ how: 'manual' }).eq('id', prev.id)
      : await c.from(TABLE).insert(Object.assign({ master_id: st.res.id, role, how: 'manual', created_by: _me() }, target));
    if (r.error) return toast('⚠️ つなげませんでした：' + (r.error.message || r.error), 'warn', 6000);
    toast('🔗 案件をつなぎました');
    st.adding = false; st.addQ = '';
    refresh(panel);
  }

  // ---- 🔗 つながっていない名前（マスター管理の見出し）----
  let _unl = null, _unlAt = 0, _unlLoading = null;
  async function loadUnlinked(force) {
    if (!force && _unl && Date.now() - _unlAt < 60000) return _unl;
    if (_unlLoading) return _unlLoading;
    const c = _c(); if (!c || !_me()) return null;
    _unlLoading = (async () => {
      const { data, error } = await c.rpc('mcl_unlinked');
      _unlLoading = null;
      if (error) { if (isMissing(error)) _missing = true; return null; }
      _unl = data || []; _unlAt = Date.now(); return _unl;
    })();
    return _unlLoading;
  }
  function _paint(list) {
    document.querySelectorAll('.mlk-unl-btn').forEach(b => {
      if (!list) { b.hidden = true; return; }
      b.hidden = false; b.classList.toggle('is-zero', !list.length);
      const n = b.querySelector('.n'); if (n) n.textContent = list.length;
    });
  }
  // 件数の箱（マスター管理の見出しの件数の並び）。押すと一覧の窓
  window.mlkUnlinkedBtnHtml = function () {
    if (_missing || !_me()) return '';
    setTimeout(async () => _paint(await loadUnlinked(false)), 0);
    return `<button type="button" class="kpi mlk-unl-btn${_unl && !_unl.length ? ' is-zero' : ''}"${_unl ? '' : ' hidden'} onclick="mlkOpenUnlinked()" title="見積・進行に書いてある名前のうち、マスターにも別名にも無いもの。押すと、つなぐ先のマスターを選べます">` +
      `<span class="n">${_unl ? _unl.length : ''}</span><span class="l">🔗 つながっていない名前</span></button>`;
  };

  function _masterOpts(role) {
    const fields = role === 'customer' ? ['customer', 'agent'] : ['sv', 'agent'];
    const out = [];
    fields.forEach(f => (typeof window.mdGetAll === 'function' ? window.mdGetAll(f) : []).forEach(m => { if (m.id) out.push({ field: f, value: m.value, id: m.id }); }));
    out.sort((a, b) => a.value.localeCompare(b.value, 'ja'));
    return out;
  }
  function ensureModal() {
    let m = document.getElementById('mlkUnlModal'); if (m) return m;
    m = document.createElement('div'); m.id = 'mlkUnlModal'; m.className = 'mlk-overlay'; m.hidden = true;
    m.innerHTML = '<div class="mlk-box" role="dialog" aria-modal="true" aria-labelledby="mlkUnlTitle">' +
      '<div class="mlk-top"><b id="mlkUnlTitle">🔗 つながっていない名前</b><button type="button" class="mlk-close" data-u="close" aria-label="閉じる">✕</button></div>' +
      '<div class="mlk-ubody" id="mlkUnlBody"></div>' +
      '<div class="mlk-ufoot"><button type="button" class="mlk-btn" data-u="close">閉じる</button></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', onUnlClick);
    m.addEventListener('input', e => { if (e.target.matches('.mlk-uq')) { _uq = e.target.value; renderUnl(true); } else onUnlInput(e); });
    m.addEventListener('change', onUnlInput);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !m.hidden && !document.querySelector('.confirm-overlay')) closeUnl(); }, true);
    return m;
  }
  let _uq = '', _uTab = 'customer';
  function closeUnl() { const m = document.getElementById('mlkUnlModal'); if (m) m.hidden = true; }
  window.mlkOpenUnlinked = async function () {
    const m = ensureModal(); m.hidden = false;
    document.getElementById('mlkUnlBody').innerHTML = '<p class="mlk-note">読み込んでいます…</p>';
    await loadUnlinked(true);
    renderUnl();
  };
  // ［〇〇の別名にする（名寄せ）］：選んだマスターの名前をボタンに入れる（2026-12 ユーザーの希望＝「別名にする」だけでは何の別名か分かりにくい）
  function _aliasLabel(m) { return m ? '「' + (m.length > 16 ? m.slice(0, 15) + '…' : m) + '」の別名にする（名寄せ）' : '〇〇の別名にする（名寄せ）'; }
  function _aliasTitle(n, m) { return '「' + n + '」は「' + (m || '選んだマスター') + '」と同じ会社、とチームで覚えます。今ある案件も、これから同じ書き方で入る案件も、自動でつながります'; }
  function onUnlInput(e) {
    const inp = e.target.closest && e.target.closest('.mlk-upick'); if (!inp) return;
    const li = inp.closest('.mlk-urow'); const x = li && _unl && _unl[+li.dataset.i]; if (!x) return;
    const v = (inp.value || '').trim();
    const ok = _masterOpts(x.role).some(o => o.value === v);
    const b = li.querySelector('.mlk-alias-b'); if (!b) return;
    b.textContent = _aliasLabel(ok ? v : ''); b.title = _aliasTitle(x.name, ok ? v : '');
  }
  // ［＋ マスターに無い会社なら登録］（2026-12 ユーザー依頼）：つながっていない名前が、どのマスターにも無い会社のこともある。
  //   その場で種類（お客様の欄＝お客様／代理店、サブコンの欄＝サブコン／代理店）と会社名を決めて登録する。
  //   登録すると master_details の行ができ、サーバーのしかけ（mcl）が同じ名前の案件を自動でつなぐ。
  //   会社名を直したときは、元の書き方を別名にしてつなぐ（管理者）。承認制のメンバーは申請（承認されると同じ名前の案件がつながる）。
  let _regKey = '';
  const _rk = x => x.role + '|' + x.name;
  const _needReq = () => typeof window.statsIsApprovalOn === 'function' && window.statsIsApprovalOn();
  const _isMasterName = (f, v) => typeof window.statsMasterState === 'function' ? window.statsMasterState(f, v) === 'master' : !!(typeof window.mdGet === 'function' && window.mdGet(f, v));
  function _regFormHtml(x) {
    const kinds = x.role === 'customer' ? ['customer', 'agent'] : ['sv', 'agent'];
    const req = _needReq();
    return `<div class="mlk-regform" role="group" aria-label="「${esc(x.name)}」をマスターに登録">` +
      `<label>種類 <select class="mlk-reg-kind">${kinds.map(k => `<option value="${k}">${esc(KIND_LABEL[k])}</option>`).join('')}</select></label>` +
      `<label class="mlk-reg-name">会社名 <input class="mlk-reg-v" value="${esc(x.name)}" aria-label="登録する会社名"></label>` +
      `<span class="mlk-reg-acts"><button type="button" class="mlk-btn is-pri" data-u="regsave">${req ? '📨 申請する' : '登録する'}</button><button type="button" class="mlk-btn is-text" data-u="regclose">やめる</button></span>` +
      `<small>${req ? '申請すると、管理者が承認したときにマスターに入り、この名前の案件（' + x.n + ' 件）も自動でつながります。会社名を直したときは、承認のあとで元の書き方を別名にすると案件もつながります。'
        : '登録すると、この名前の案件（' + x.n + ' 件）は自動でこの会社につながります。会社名を直したとき（例：（株）を取る）は、元の書き方「' + esc(x.name) + '」を別名にしてつなぎます。'}</small></div>`;
  }
  async function _regSave(li, x) {
    const kind = li.querySelector('.mlk-reg-kind').value;
    const v = (li.querySelector('.mlk-reg-v').value || '').trim();
    if (!v) { toast('会社名を入れてください', 'warn'); li.querySelector('.mlk-reg-v').focus(); return false; }
    if (_isMasterName(kind, v)) { toast('「' + v + '」はもう' + KIND_LABEL[kind] + 'のマスターにあります。左の欄で選んでつないでください', 'info', 5000); return false; }
    if (_needReq()) {
      if (typeof window.statsMasterRequest !== 'function') return false;
      const ok = await window.statsMasterRequest(kind, v, '', { note: 'つながっていない名前から（見積・進行の「' + x.name + '」' + x.n + ' 件）' });
      return ok ? 'requested' : false;
    }
    if (typeof window.statsEnsureMaster !== 'function') return false;
    await window.statsEnsureMaster(kind, v);
    if (typeof window.mdLoadCloud === 'function') await window.mdLoadCloud();
    if (!_isMasterName(kind, v)) { toast('マスターに登録できませんでした', 'warn'); return false; }
    if (v !== x.name && typeof window.synAddAliasesMany === 'function') {
      const r = await window.synAddAliasesMany(kind, [{ canonical: v, aliases: [x.name] }]);
      if (!r || !r.added) toast('「' + v + '」は登録しましたが、「' + x.name + '」を別名にできませんでした。左の欄で「' + v + '」を選んでつないでください', 'warn', 7000);
    }
    if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();
    if (typeof window.statsRefreshMasterList === 'function') window.statsRefreshMasterList();
    toast('＋ 「' + v + '」を' + KIND_LABEL[kind] + 'のマスターに登録しました（' + x.n + ' 件の案件もつながります）', 'success', 4500);
    return 'added';
  }
  function renderUnl(keepFocus) {
    const body = document.getElementById('mlkUnlBody'); if (!body) return;
    if (!_unl) { body.innerHTML = '<p class="mlk-note">⚠️ 読み込めませんでした（docs/sql/master-case-links.sql が未実行かもしれません）。</p>'; return; }
    const q = _uq.trim().toLowerCase();
    const n = r => _unl.filter(x => x.role === r).length;
    const list = _unl.filter(x => x.role === _uTab && (!q || String(x.name).toLowerCase().includes(q)));
    const opts = _masterOpts(_uTab);
    if (_regKey && !list.some(x => _rk(x) === _regKey)) _regKey = '';
    const dl = 'mlkUnlDl-' + _uTab;
    const rows = list.slice(0, 200).map((x, i) => `<li class="mlk-urow" data-i="${_unl.indexOf(x)}"><div class="mlk-uname"><b>${esc(x.name)}</b><small>${x.n} 件の${x.preset_ids.length && x.job_ids.length ? '見積・進行' : x.job_ids.length ? '進行' : '見積'}</small></div>` +
      `<input class="mlk-upick" list="${dl}" placeholder="つなぐ先のマスターを選ぶ" aria-label="「${esc(x.name)}」のつなぐ先">` +
      `<button type="button" class="mlk-btn" data-u="link" title="今ある ${x.n} 件だけを、選んだマスターにつなぎます（同じ書き方の新しい案件は自動ではつながりません）">この ${x.n} 件だけつなぐ</button>` +
      `<button type="button" class="mlk-btn is-pri mlk-alias-b" data-u="alias" title="${esc(_aliasTitle(x.name, ''))}">${esc(_aliasLabel(''))}</button>` +
      `<button type="button" class="mlk-btn is-text mlk-reg-b" data-u="regopen" aria-expanded="${_regKey === _rk(x)}" title="マスターにまだ無い会社なら、ここで登録${_needReq() ? 'を申請' : ''}できます">＋ マスターに無い会社なら${_needReq() ? '登録を申請' : '登録'}</button>` +
      (_regKey === _rk(x) ? _regFormHtml(x) : '') + `</li>`).join('');
    body.innerHTML = '<div class="mlk-lead"><p>見積・進行に書いてある名前のうち、マスターに無いものです。右の欄で<b>つなぐ先のマスター</b>を選んでから、ボタンを押してください。</p>' +
      '<ul><li><b>［〇〇の別名にする（名寄せ）］</b>…「この名前は〇〇と同じ会社」とチームで覚えます（<b>名寄せ</b>＝書き方のちがう名前を 1 社にまとめること）。今ある案件も、これから同じ書き方で入る案件も、自動で〇〇につながります。<b>同じ会社なら、こちらがおすすめ</b>です。</li>' +
      '<li><b>［この N 件だけつなぐ］</b>…今ある案件だけをつなぎます。名前の書き方はそのまま（覚えない）ので、同じ書き方の新しい案件は自動ではつながりません。</li>' +
      '<li><b>［＋ マスターに無い会社なら登録］</b>…どのマスターにも無い会社なら、その場で登録できます。登録すると、この名前の案件は自動でつながります。</li></ul></div>' +
      `<div class="mlk-tools"><span class="mlk-seg" role="group"><button type="button" class="mlk-seg-b${_uTab === 'customer' ? ' is-on' : ''}" data-u="tab" data-v="customer">お客様の欄 ${n('customer')}</button><button type="button" class="mlk-seg-b${_uTab === 'sv' ? ' is-on' : ''}" data-u="tab" data-v="sv">サブコンの欄 ${n('sv')}</button></span>` +
      `<input type="search" class="mlk-q mlk-uq" placeholder="名前で探す" value="${esc(_uq)}" aria-label="名前で探す"></div>` +
      `<datalist id="${dl}">${opts.map(o => `<option value="${esc(o.value)}">${esc(KIND_LABEL[o.field])}</option>`).join('')}</datalist>` +
      (rows ? `<ul class="mlk-ulist">${rows}</ul>` : '<p class="mlk-empty">✓ つながっていない名前はありません。</p>');
    if (keepFocus) { const i = body.querySelector('.mlk-uq'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
  }
  async function onUnlClick(e) {
    const m = document.getElementById('mlkUnlModal');
    if (e.target === m) return closeUnl();
    const b = e.target.closest('[data-u]'); if (!b) return;
    const k = b.dataset.u;
    if (k === 'close') return closeUnl();
    if (k === 'tab') { _uTab = b.dataset.v; return renderUnl(); }
    const li = b.closest('.mlk-urow'); if (!li) return;
    const x = _unl[+li.dataset.i]; if (!x) return;
    if (k === 'regopen') { _regKey = _regKey === _rk(x) ? '' : _rk(x); renderUnl(); const f = document.querySelector('#mlkUnlModal .mlk-reg-v'); if (f) f.focus(); return; }
    if (k === 'regclose') { _regKey = ''; return renderUnl(); }
    if (k === 'regsave') {
      if (!_c()) return;
      b.disabled = true;
      const r = await _regSave(li, x);
      b.disabled = false;
      if (!r) return;
      _regKey = '';
      if (r === 'requested') return renderUnl();
      await loadUnlinked(true); renderUnl(); _paint(_unl); return;
    }
    const pick = (li.querySelector('.mlk-upick').value || '').trim();
    const tgt = _masterOpts(x.role).find(o => o.value === pick);
    if (!tgt) { toast('つなぐ先のマスターを、候補から選んでください', 'warn'); li.querySelector('.mlk-upick').focus(); return; }
    const c = _c(); if (!c) return;
    b.disabled = true;
    if (k === 'alias') {
      if (typeof window.synAddAliasesMany !== 'function') { b.disabled = false; return; }
      const r = await window.synAddAliasesMany(tgt.field, [{ canonical: tgt.value, aliases: [x.name] }]);
      b.disabled = false;
      if (r && r.restricted) return toast('別名を足すのは管理者だけです。「この ' + x.n + ' 件だけつなぐ」を使うか、管理者に頼んでください', 'warn', 6000);
      if (!r || !r.added) return toast('別名にできませんでした（もう別のマスターの別名かもしれません）', 'warn', 6000);
      toast('🔗 「' + x.name + '」を「' + tgt.value + '」の別名にしました（案件も自動でつながります）');
    } else {
      const role = x.role;
      const rows = x.preset_ids.map(id => ({ preset_id: id })).concat(x.job_ids.map(id => ({ job_id: id })))
        .map(t => Object.assign({ master_id: tgt.id, role, how: 'manual', src_name: x.name, created_by: _me() }, t));
      let err = null;   // 1 件ずつ入れる（同じつなぎが既にあれば飛ばす）
      for (const row of rows) {
        const r2 = await c.from(TABLE).insert(row);
        if (!r2.error) continue;
        if (!/duplicate|23505/.test((r2.error.message || '') + (r2.error.code || ''))) { err = r2.error; continue; }
        // もうつながっている（外した行を含む）：手のつなぎにして、元の名前を記録する
        let u = c.from(TABLE).update({ how: 'manual', src_name: x.name }).eq('master_id', row.master_id).eq('role', row.role);
        u = row.preset_id ? u.eq('preset_id', row.preset_id) : u.eq('job_id', row.job_id);
        const r3 = await u; if (r3.error) err = r3.error;
      }
      b.disabled = false;
      if (err) return toast('⚠️ つなげませんでした：' + (err.message || err), 'warn', 6000);
      toast('🔗 「' + x.name + '」の ' + x.n + ' 件を「' + tgt.value + '」につなぎました');
    }
    await loadUnlinked(true); renderUnl(); _paint(_unl);
  }
})();
