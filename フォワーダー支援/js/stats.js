// 統計タブ: 見積プリセット行データを集計・マスター管理（ローカル＋クラウド投票）
(function () {
  'use strict';

  // cells 配列のインデックス（v3 format: [0]=selected [1]=cat [2]=sv [3]=tx [4]=nm [5]=pq [6]=un ...）
  const CI = { cat: 1, sv: 2, nm: 4, un: 6, bq: 7, pc: 8, bc: 9, pp: 10, bp: 11, pt: 19, ppmin: 30, bpmin: 31 };
  const LOCAL_KEY    = 'masterCandidates_v1';
  const VOTES_TABLE  = 'master_votes';

  let _data    = null;
  let _cvMap   = null;  // Map<`field\x00value`, { total, isMine }> — クラウド投票キャッシュ
  const _renderedGroups = {};  // { groupId → { aliasField, variants[] } } — バッジクリック用

  // === Supabase ヘルパー ===

  function _c()    { return typeof window.cloudGetClient   === 'function' ? window.cloudGetClient()   : null; }
  function _me()   { const u = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null; return u ? (u.email || '') : ''; }
  function _cloud(){ return !!_c() && !!_me(); }

  // Supabase（PostgREST）は 1 回の取得が最大 1000 行。超える分は黙って切り捨てられ、
  // 後から登録した項目（候補・マスター）が丸ごと欠けるため、range で全件を取り切る。
  async function _selectAll(makeQuery) {
    const PAGE = 1000, out = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await makeQuery().range(from, from + PAGE - 1);
      if (error) return { data: null, error };
      out.push(...(data || []));
      if (!data || data.length < PAGE) break;
    }
    return { data: out, error: null };
  }

  async function _loadCloudVotes() {
    const c = _c();
    if (!c) { _cvMap = null; return; }
    const { data, error } = await _selectAll(() => c.from(VOTES_TABLE).select('field,value,voter_email')
      .order('field').order('value').order('voter_email'));
    if (error) { _cvMap = null; return; }
    _cvMap = new Map();
    const me = _me();
    (data || []).forEach(r => {
      const key = r.field + '\x00' + r.value;
      if (!_cvMap.has(key)) _cvMap.set(key, { total: 0, isMine: false });
      const v = _cvMap.get(key);
      v.total++;
      if (r.voter_email === me) v.isMine = true;
    });
    // 項目ごとの「マスター登録件数」：その項目のマスターが 1 件も無い間（未整備・読込前）は、未登録の印を出さないため
    _cvFieldCount = {};
    _cvMap.forEach(({ total }, key) => { if (total >= 1) { const f = key.split('\x00')[0]; _cvFieldCount[f] = (_cvFieldCount[f] || 0) + 1; } });
    await _loadRequests();
  }
  let _cvFieldCount = {};

  // ===== マスターの承認制（docs/sql/master-approval.sql）=====
  // 申請テーブル（master_requests）があるときだけ有効：メンバーの登録は「申請」になり、管理者が承認するとマスターになる。
  // 解除は管理者だけ（ほかの人の登録も解除できる）。テーブルが無い間は従来どおり（メンバーも直接登録・自分の票だけ解除）
  const REQ_TABLE = 'master_requests';
  let _reqs = [];              // 申請（新しい順）
  let _reqOn = false;          // 申請テーブルが使える
  let _aliasReqOn = false;     // 別名の追加申請（alias_of 列）も使える
  let _detailsReqOn = false;   // 申請に詳細（details）・申請メモ（note）を持たせられる（docs/sql/master-request-details.sql）
  let _countryReqOn = false;   // 港の申請に国（country 列）を持たせられる（docs/sql/master-request-country.sql）
  async function _loadRequests() {
    const c = _c();
    if (!c) { _reqs = []; _reqOn = false; return; }
    // alias_of（別名の追加申請）列は docs/sql/synonym-groups-approval.sql で追加。無い間は従来どおり（別名はメンバーも直接追加できる）
    let res = await c.from(REQ_TABLE).select('id,field,value,alias_of,country,details,note,requested_by,status,decided_by,decided_at,created_at')
      .order('created_at', { ascending: false }).limit(300);
    _detailsReqOn = !res.error;   // details／note 列は docs/sql/master-request-details.sql で追加。無い間は名前だけの申請
    if (res.error) res = await c.from(REQ_TABLE).select('id,field,value,alias_of,country,requested_by,status,decided_by,decided_at,created_at')
      .order('created_at', { ascending: false }).limit(300);
    _countryReqOn = !res.error;   // country 列（港の申請に国を持たせる）は docs/sql/master-request-country.sql で追加。無い間は国なしの申請
    if (res.error) res = await c.from(REQ_TABLE).select('id,field,value,alias_of,requested_by,status,decided_by,decided_at,created_at')
      .order('created_at', { ascending: false }).limit(300);
    _aliasReqOn = !res.error;
    if (res.error) res = await c.from(REQ_TABLE).select('id,field,value,requested_by,status,decided_by,decided_at,created_at')
      .order('created_at', { ascending: false }).limit(300);
    if (res.error) { _reqs = []; _reqOn = false; _aliasReqOn = false; _countryReqOn = false; _detailsReqOn = false; return; }
    _reqs = res.data || []; _reqOn = true;
  }
  const _isAdmin = () => window._myRole === 'admin';
  const _approvalOn = () => _cloud() && _reqOn;
  const _pendingReq = (field, value) => _reqs.find(r => r.status === 'pending' && !r.alias_of && r.field === field && r.value === value);
  // メンバーの別名追加・マスター名変更などは、承認制のとき管理者が行う（別名の追加だけは申請になる）
  window.statsAliasNeedsApproval = () => _approvalOn() && !_isAdmin() && _aliasReqOn;
  const _FIELD_LABEL = { sv: 'サブコン', carrier: 'キャリア', nm: '品名', un: '単位', customer: 'お客様', agent: '代理店', port: '港', icd: 'ICD' };
  function _toast(msg, type, ms) { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(msg, type || 'success', ms || 3200); }

  async function _request(field, value, country, extra) {
    if (_pendingReq(field, value)) { _toast('「' + value + '」はすでに申請中です（管理者の承認待ち）', 'info'); return false; }
    const row = { field, value, requested_by: _me(), status: 'pending' };
    // 詳細・申請メモ（新規登録モーダルから）。列が無い間は名前だけの申請になる
    let dropped = false;
    if (extra && ((extra.details && Object.keys(extra.details).length) || extra.note)) {
      if (_detailsReqOn) { if (extra.details && Object.keys(extra.details).length) row.details = extra.details; if (extra.note) row.note = extra.note; }
      else dropped = true;
    }
    const withCountry = !!country && _countryReqOn;   // 国（港の申請）。country 列が無い間は国を持たせられない
    if (withCountry) row.country = country;
    const { error } = await _c().from(REQ_TABLE).insert(row);
    if (error) { _toast('申請に失敗しました: ' + error.message, 'warn'); return false; }
    await _loadRequests();
    if (typeof window.refreshAllRowSvChips === 'function') window.refreshAllRowSvChips();   // 行の「申請中」の印を反映
    const cj = country && typeof window.countryJa === 'function' ? window.countryJa(country) : '';
    _toast('📨 ' + (_FIELD_LABEL[field] || field) + '「' + value + '」' + (withCountry && cj ? '（' + cj + '）' : '') + 'をマスターに申請しました。管理者の承認後に入力候補に出ます' +
      (country && !withCountry ? '（国は申請に付けられませんでした。承認後にマスター管理で設定してください）' : '') +
      (dropped ? '（詳細・メモは申請に付けられませんでした。管理者が SQL を実行すると付けられます）' : ''), 'success', 4200);
    return true;
  }
  window.statsMasterRequest = _request;
  // 名称を、国つきでマスターに登録する（見積の POL／経由地／POD から）。承認制のメンバーは「申請」（国も一緒に申請）、管理者・従来の動きは直接登録して国を付ける
  // 戻り値の status：'registered'（登録した）／'requested'（申請した）／'exists'（すでにマスター）／'failed'
  window.statsRegisterWithCountry = async function (field, value, country) {
    value = String(value || '').trim();
    if (!value) return { status: 'failed' };
    if (!_cloud()) { if (typeof window.masterNeedCloud === 'function') window.masterNeedCloud(); return { status: 'failed' }; }
    if (_approvalOn() && !_isAdmin()) {
      if (_voteInfo(field, value).total > 0) return { status: 'exists' };
      await _request(field, value, country);
      return { status: 'requested' };
    }
    await window.statsEnsureMaster(field, value);
    if (country && typeof window.mdGet === 'function' && typeof window.mdSave === 'function') {
      const prev = (window.mdGet(field, value) || {}).details || {};
      if (!prev.country) await window.mdSave(field, value, Object.assign({}, prev, { country }));   // すでにある国は変えない
    }
    return { status: 'registered' };
  };
  // 別名の追加を申請する（承認制のメンバー）。管理者が承認すると別名として反映される
  window.statsRequestAlias = async function (field, alias, canonical) {
    if (_reqs.some(r => r.status === 'pending' && r.field === field && r.value === alias)) { _toast('「' + alias + '」はすでに申請中です（管理者の承認待ち）', 'info'); return; }
    const { error } = await _c().from(REQ_TABLE).insert({ field, value: alias, alias_of: canonical, requested_by: _me(), status: 'pending' });
    if (error) { _toast('申請に失敗しました: ' + error.message, 'warn', 6000); return; }
    await _loadRequests();
    _rerenderMasters();
    _toast('📨「' + alias + '」を「' + canonical + '」の別名にする申請を出しました。管理者の承認後に反映されます', 'success', 4600);
  };
  async function _decide(id, approve) {
    const r = _reqs.find(x => x.id === id);
    if (!r || !_isAdmin()) return;
    if (approve && r.alias_of) {
      // 別名の追加申請：管理者として別名を登録（マスター化・別名側のマスター解除・詳細の合流も同時に行われる）
      if (typeof window.synAddAlias !== 'function') return;
      await window.synAddAlias(r.field, r.value, r.alias_of);
      const done = (typeof window.synGetGroups === 'function' ? window.synGetGroups(r.field) : []).some(g => g.canonical === r.alias_of && (g.aliases || []).includes(r.value));
      if (!done) { _toast('承認できませんでした（別名を保存できていません）', 'warn', 5200); return; }
    } else if (approve) {
      const { error } = await _c().from(VOTES_TABLE).upsert({ field: r.field, value: r.value, voter_email: _me() }, { onConflict: 'field,value,voter_email' });
      if (error) { _toast('承認に失敗しました: ' + error.message, 'warn'); return; }
      // 詳細つきの申請（新規登録モーダルから）：承認と一緒に詳細を登録する（すでにある項目は変えない＝管理者が先に入れた内容を守る）
      if (r.details && typeof r.details === 'object' && Object.keys(r.details).length && typeof window.mdGet === 'function' && typeof window.mdSave === 'function') {
        const prev = (window.mdGet(r.field, r.value) || {}).details || {};
        const merged = Object.assign({}, r.details, prev);
        if (!(await window.mdSave(r.field, r.value, merged))) { _toast('マスターには登録しましたが、詳細を保存できませんでした。マスター管理の詳細から入れ直してください', 'warn', 6000); }
      }
      // 国つきの申請（港）：承認と一緒に国を付ける（すでにある国は変えない）
      if (r.country && typeof window.mdGet === 'function' && typeof window.mdSave === 'function') {
        const prev = (window.mdGet(r.field, r.value) || {}).details || {};
        if (!prev.country) await window.mdSave(r.field, r.value, Object.assign({}, prev, { country: r.country }));
      }
    }
    const { error: e2 } = await _c().from(REQ_TABLE).update({ status: approve ? 'approved' : 'rejected', decided_by: _me(), decided_at: new Date().toISOString() }).eq('id', id);
    if (e2) { _toast('更新に失敗しました: ' + e2.message, 'warn'); return; }
    await _loadCloudVotes();
    _rerenderMasters();
    _toast((approve ? '✅ 承認しました：' : '却下しました：') + r.value, approve ? 'success' : 'info');
  }
  window.statsApproveRequest = id => _decide(id, true);
  window.statsDecideRequest = _decide;   // スマホ版（js/master-mobile.js）が理由シートのあとに呼ぶ
  // スマホ版「今日やること」用：読み取りだけ
  window.statsMasterMobileInfo = function () {
    const me = _me(), admin = _isAdmin();
    const rq = r => ({ id: r.id, field: r.field, label: _FIELD_LABEL[r.field] || r.field, value: r.value, alias_of: r.alias_of || '', who: (r.requested_by || '').split('@')[0], status: r.status, mine: r.requested_by === me });
    return { approvalOn: _approvalOn(), admin, pending: _reqs.filter(r => r.status === 'pending').map(rq), mine: _reqs.filter(r => r.requested_by === me && r.status === 'pending').map(rq) };
  };
  window.statsRejectRequest  = async function (id) {
    const r = _reqs.find(x => x.id === id);
    if (!r) return;
    const ok = await window.uiConfirm({
      title: '申請を却下しますか？',
      lines: [(_FIELD_LABEL[r.field] || r.field) + '「' + r.value + '」の申請（' + (r.requested_by || '').split('@')[0] + '）を却下します。', '却下しても、申請者があらためて申請することはできます。'],
      irreversible: '却下した記録は取り消せません。',
      okLabel: '却下する', danger: true,
    });
    if (ok) await _decide(id, false);
  };
  window.statsCancelRequest  = async function (id) {
    const { error } = await _c().from(REQ_TABLE).delete().eq('id', id);
    if (error) { _toast('取り消しに失敗しました: ' + error.message, 'warn'); return; }
    await _loadRequests();
    _rerenderMasters();
    if (typeof window.refreshAllRowSvChips === 'function') window.refreshAllRowSvChips();   // 見積タブの行・見出しの「申請中」の印を外す（バグ台帳 DT-9）
  };
  function _rerenderMasters() {
    try { _renderMaster(); } catch (e) {}
    if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();
  }
  // マスター管理画面：申請の一覧（管理者は承認・却下、メンバーは自分の申請と状態）。状態は「記号＋文字」（○ 承認待ち／■ 承認済み／× 却下）
  // 申請に付いた詳細・メモの要約（承認する前に内容を確認できる）
  function _reqDetailsSummary(r) {
    const d = r.details && typeof r.details === 'object' ? r.details : null;
    const schema = (window.MD_SCHEMA && window.MD_SCHEMA[r.field]) || [];
    const parts = [];
    if (d) schema.forEach(sc => {
      const v = d[sc.key];
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) return;
      let t;
      if (sc.contacts) t = v.map(c => [c.name, c.dept, c.phone, c.email].filter(Boolean).join(' ')).join(' ／ ');
      else if (sc.sites) t = v.map(c => [c.name, c.kind, c.address].filter(Boolean).join(' ')).join(' ／ ');
      else if (sc.areas) t = v.map(k => window.areaLabel ? window.areaLabel(k) : k).join('、');
      else if (sc.country) t = window.countryLabel ? window.countryLabel(v) : v;
      else t = Array.isArray(v) ? v.join('、') : String(v);
      parts.push('<span class="req-d-item"><b>' + _esc(sc.label.replace(/（.*$/, '')) + '</b> ' + _esc(t.length > 60 ? t.slice(0, 60) + '…' : t) + '</span>');
    });
    if (r.note) parts.push('<span class="req-d-item req-d-note"><b>💬 申請メモ</b> ' + _esc(r.note) + '</span>');
    return parts.length ? '<div class="req-details">' + parts.join('') + '</div>' : '';
  }
  function _requestsHtml() {
    if (!_approvalOn()) return '';
    const admin = _isAdmin(), me = _me();
    const pending = _reqs.filter(r => r.status === 'pending');
    const mine = _reqs.filter(r => r.requested_by === me).slice(0, 10);
    const list = admin ? pending : mine;
    const head = admin
      ? '📨 マスター・別名の申請（承認待ち ' + pending.length + ' 件）'
      : '📨 あなたの申請（マスターへの登録・別名の追加は管理者が承認します）';
    if (!list.length) {
      return '<div class="stats-req-section"><p class="stats-master-info-title">' + head + '</p>' +
        '<p class="stats-empty">' + (admin ? '承認待ちの申請はありません。' : '申請はありません。入力候補にない名前は「☆ 登録」や「マスターに登録」から申請できます。') + '</p></div>';
    }
    const ST = { pending: ['is-wait', '承認待ち'], approved: ['is-ok', '承認済み'], rejected: ['is-no', '却下'] };
    const rows = list.map(r => {
      const who = (r.requested_by || '').split('@')[0];
      const ops = admin
        ? `<button class="stats-vote-btn btn-primary" onclick="statsApproveRequest('${_ea(r.id)}')">承認</button>` +
          `<button class="stats-demote-btn btn-secondary" onclick="statsRejectRequest('${_ea(r.id)}')">却下…</button>`
        : (r.status === 'pending' ? `<button class="stats-demote-btn btn-secondary" onclick="statsCancelRequest('${_ea(r.id)}')">取り消す</button>` : '');
      const st = ST[r.status] || ['', r.status];
      const sum = _reqDetailsSummary(r);
      return `<tr><td>${_esc(_FIELD_LABEL[r.field] || r.field)}</td><td class="stats-val">${_esc(r.value)}${sum}${r.alias_of ? ' <span class="req-alias-of">→ 「' + _esc(r.alias_of) + '」の別名</span>' : ''}${r.country ? ' <span class="req-country" title="申請者が選んだ国">🌐 ' + _esc(typeof window.countryJa === 'function' ? window.countryJa(r.country) : r.country) + '</span>' : ''}</td>` +
             `<td>${admin ? _esc(who) : `<span class="req-state ${st[0]}">${st[1]}</span>`}</td><td class="ops">${ops}</td></tr>`;
    }).join('');
    return '<div class="stats-req-section"><p class="stats-master-info-title">' + head + '</p>' +
      '<table class="stats-table"><thead><tr><th>種別</th><th>名称</th><th>' + (admin ? '申請者' : '状態') + '</th><th></th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>';
  }

  // マスター管理の見出し：役割バッジ・件数ストリップ（管理者は承認待ちが最優先）・見積もりへ戻るボタン（Industry 用）
  function _masterHeadHtml(nMasters, nGroups) {
    const role = window._myRole;
    const badge = _cloud() && role
      ? `<span class="role-badge${role === 'admin' ? ' is-admin' : ''}" title="あなたの権限">${role === 'admin' ? '管理者' : role === 'viewer' ? '閲覧者' : 'メンバー'}</span>` : '';
    const kpi = (n, label, primary) => `<div class="kpi${primary ? ' is-primary' : ''}"><span class="n">${n}</span><span class="l">${label}</span></div>`;
    let kpis = '';
    if (_approvalOn()) {
      const me = _me();
      if (_isAdmin()) {
        kpis = kpi(_reqs.filter(r => r.status === 'pending').length, '承認待ち', true) + kpi(nMasters, 'マスター') + kpi(nGroups, 'うち別名あり');
      } else {
        const mine = _reqs.filter(r => r.requested_by === me);
        kpis = kpi(mine.filter(r => r.status === 'pending').length, '承認待ち', true) + kpi(mine.filter(r => r.status === 'approved').length, '承認済み') + kpi(mine.filter(r => r.status === 'rejected').length, '却下');
      }
    } else {
      kpis = kpi(nMasters, 'マスター', true) + kpi(nGroups, 'うち別名あり');
    }
    return '<div class="master-head"><h3 class="master-title">🗂 マスター管理' + badge + '</h3>' +
      '<button type="button" class="master-back" onclick="switchCategory(\'quote\', document.querySelector(\'.cat-btn\'))">← 見積もりに戻る</button></div>' +
      '<div class="master-kpis">' + kpis + (typeof window.mlkUnlinkedBtnHtml === 'function' ? window.mlkUnlinkedBtnHtml() : '') + '</div>';
  }

  function _voteInfo(field, value) {
    // マスターはクラウド必須（このブラウザの保存分 masterCandidates_v1 は移行にだけ使う）
    if (_cloud() && _cvMap !== null) return _cvMap.get(field + '\x00' + value) || { total: 0, isMine: false };
    return { total: 0, isMine: false };
  }

  // === データ取得 ===

  // 旧「ブラウザ保存」は廃止（案件はチーム共有＝クラウドのみ）。残っている分はダッシュボードの案内から移す。
  // 統計の集計経路（source: local/cloud/both）は残してあるが、ローカル側は常に空。
  function _getLocalPresets() { return []; }

  function _extractRows(preset) {
    const d = preset.data || {};
    if (!Array.isArray(d.rows)) return [];
    return d.rows
      .filter(r => r && r._type === 'data')
      .map(r => {
        const c = Array.isArray(r.cells) ? r.cells : [];
        return {
          cat: (c[CI.cat] || '').trim(),
          sv:  (c[CI.sv]  || '').trim(),
          nm:  (c[CI.nm]  || '').replace(/^\*+/, '').trim(),
          un:  (c[CI.un]  || '').trim(),
        };
      })
      .filter(r => r.sv || r.nm);
  }

  function _build(source, allTime) {
    const period = allTime ? 'all' : (document.getElementById('statsPeriod')?.value || 'all');
    const now = Date.now();
    const CUTOFF = { all: 0, month: now - 30*86400000, q3: now - 91*86400000, year: now - 365*86400000 };
    const cutoff = CUTOFF[period] || 0;

    const presets = [];
    if (source !== 'cloud') {
      _getLocalPresets().forEach(p => {
        if (cutoff && p.updatedAt && new Date(p.updatedAt).getTime() < cutoff) return;
        const rows = _extractRows(p);
        if (rows.length) presets.push({ name: p.name || '（名称なし）', rows, src: 'local' });
      });
    }
    if (source !== 'local') {
      const cloud = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
      cloud.forEach(p => {
        if (cutoff && p.updated_at && new Date(p.updated_at).getTime() < cutoff) return;
        const rows = _extractRows(p);
        if (rows.length) presets.push({ name: p.name || '（名称なし）', rows, src: 'cloud' });
      });
    }
    const allRows     = presets.flatMap(p => p.rows);
    // サブコン: 明細行の「サブコン」欄すべて。キャリア: 幹線輸送（z2Carrier / 航路データ）から集計。
    const svRows      = allRows.filter(r => r.sv);
    const excl = typeof window.arGetExclusions === 'function' ? window.arGetExclusions() : [];
    const svExcl = new Set(excl.filter(e => e.field === 'sv').map(e => e.value));
    const nmExcl = new Set(excl.filter(e => e.field === 'nm').map(e => e.value));
    const unExcl = new Set(excl.filter(e => e.field === 'un').map(e => e.value));
    const portExcl = new Set(excl.filter(e => e.field === 'port').map(e => e.value));
    const carrierExcl = new Set(excl.filter(e => e.field === 'carrier').map(e => e.value));
    const customerExcl = new Set(excl.filter(e => e.field === 'customer').map(e => e.value));
    return {
      presets, totalPresets: presets.length, totalRows: allRows.length,
      svGroups:      _groupSimilar(svRows.map(r => r.sv), svExcl, 'sv'),
      carrierGroups: _groupSimilar(_gatherCarriers(source), carrierExcl, 'carrier'),
      nmGroups:      _groupSimilar(allRows.map(r => r.nm).filter(Boolean), nmExcl, 'nm'),
      unGroups:      _groupSimilar(allRows.map(r => r.un).filter(Boolean), unExcl, 'un'),
      portGroups:    _groupSimilar(_gatherPorts(source), portExcl, 'port'),
      customerGroups: _groupSimilar(_gatherCustomers(source), customerExcl, 'customer'),
    };
  }

  // 港名（POL/POD/Via）を全プリセットの条件フィールドから収集。
  // 複数航路（z2-routes-data）がある場合はそちらを優先（cloud.js の列昇格ロジックと同じ）。
  function _portValsFromFields(f) {
    let rts = [];
    try { rts = JSON.parse(f['z2-routes-data'] || '[]'); } catch (e) {}
    const out = [];
    if (Array.isArray(rts) && rts.length) {
      rts.forEach(r => ['pol', 'pod', 'via'].forEach(k => { const v = (r[k] || '').trim(); if (v) out.push(v); }));
    } else {
      ['z2Pol', 'z2Pod', 'z2Via'].forEach(k => { const v = (f[k] || '').trim(); if (v) out.push(v); });
    }
    return out;
  }
  function _gatherPorts(source) {
    const ports = [];
    const add = p => { ports.push(..._portValsFromFields((p.data || {}).fields || {})); };
    if (source !== 'cloud') _getLocalPresets().forEach(add);
    if (source !== 'local') (typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : []).forEach(add);
    return ports;
  }

  // 幹線輸送のキャリア（z2Carrier）を全プリセットの条件フィールドから収集。
  // 複数航路（z2-routes-data）がある場合はそちらの carrier を優先。
  function _carrierValsFromFields(f) {
    let rts = [];
    try { rts = JSON.parse(f['z2-routes-data'] || '[]'); } catch (e) {}
    const out = [];
    if (Array.isArray(rts) && rts.length) {
      rts.forEach(r => { const v = (r.carrier || '').trim(); if (v) out.push(v); });
    } else {
      const v = (f['z2Carrier'] || '').trim(); if (v) out.push(v);
    }
    return out;
  }
  // お客様名を全プリセットから収集（表記ゆれ件数の集計用。お客様タブ自体は別途集計）。
  function _gatherCustomers(source) {
    const out = [];
    if (source !== 'cloud') _getLocalPresets().forEach(p => { const v = (((p.data || {}).fields || {})['qf-customer'] || '').trim(); if (v) out.push(v); });
    if (source !== 'local') (typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : []).forEach(p => { const v = (p.customer || '').trim(); if (v) out.push(v); });
    return out;
  }
  function _gatherCarriers(source) {
    const carriers = [];
    const add = p => { carriers.push(..._carrierValsFromFields((p.data || {}).fields || {})); };
    if (source !== 'cloud') _getLocalPresets().forEach(add);
    if (source !== 'local') (typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : []).forEach(add);
    return carriers;
  }

  function _freq(arr) {
    const m = new Map();
    arr.forEach(v => m.set(v, (m.get(v) || 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count }));
  }

  // 表記ゆれ判定用の正規化キー。NFKC で全角英数・半角カナ・㈱等の互換文字を統一し、
  // 記号・空白・長音等を除去、カタカナはひらがなへ寄せる。
  // field==='customer' のときは日本の法人格（株式会社／(株)／㈱／有限会社／合同会社…）を
  // 社名本体から切り離し、位置（前置・後置）の違いだけを吸収する（「株式会社ハブネット」＝「ハブネット(株)」）。
  // 法人格の種類（株／有／合同…）はキーに残すので、「有限会社ABC」と「株式会社ABC」は別扱い。
  // 英文の Co., Ltd / Inc / Corp は海外法人など別会社を取り違えやすいため、除去せず社名の一部として扱う。
  // （法人格の無い表記を、種類が一意な表記へ寄せるのは _groupSimilar の後段で行う）
  const _JP_FORMS = [['株式会社', '株'], ['(株)', '株'], ['有限会社', '有'], ['(有)', '有'],
                     ['合同会社', '合同'], ['(合)', '合同'], ['(同)', '合同'], ['合資会社', '合資']];
  const _FORM_SEP = '\x03';
  function _normalize(s, field) {
    let t = String(s == null ? '' : s)
      .normalize('NFKC')
      .replace(/^\*+/, '')                   // 課税マーク（品名先頭の *）を除去
      .replace(/【[^】]*】/g, '')
      .toLowerCase();
    let form = '';
    if (field === 'customer') {
      const forms = new Set();
      _JP_FORMS.forEach(([tok, kind]) => { if (t.includes(tok)) { forms.add(kind); t = t.split(tok).join(''); } });
      form = [...forms].sort().join('+');
    }
    t = t
      // 意地悪テスト（2027-01）：数字と数字の間の「.」「/」「-」（1.5t・1/2・1-2）と、かなの後ろの長音「ー」（ビール／ビル）は残す。
      // 消すと「1.5t」と「15t」、「ビール」と「ビル」が同じ読みになり、表記ゆれチェックが自動で別名にしてしまう
      .replace(/(\d)\s*([.\/\\\-‐―ー])\s*(?=\d)/g, (m, d, c) => d + (c === '.' ? '\x04' : (c === '/' || c === '\\') ? '\x05' : '\x06'))
      .replace(/([ぁ-ゖァ-ヺ])ー/g, '$1\x07')
      .replace(/[\s　・ー―\-\/\\.,，、。()「」『』"'“”]+/g, '')
      .replace(/[ァ-ン]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
      .replace(/[\x04-\x07]/g, c => ({ '\x04': '.', '\x05': '/', '\x06': '-', '\x07': 'ー' })[c]);
    if (!t) return String(s == null ? '' : s).normalize('NFKC').toLowerCase();   // 全文が除去対象でも空キーにしない
    return form ? t + _FORM_SEP + form : t;
  }

  function _groupSimilar(names, excl, field) {
    const freq   = _freq(names);
    const groups = new Map();
    const abbrevPairs = (field && typeof window.arGetAbbrevPairs === 'function')
      ? window.arGetAbbrevPairs(field) : [];
    freq.forEach(({ value, count }) => {
      let key, isAbbrevGroup = false, canonical = null;
      if (excl && excl.has(value)) {
        key = '\x01' + value;
      } else {
        const pair = abbrevPairs.find(p => p.abbrev === value || p.full === value);
        if (pair) {
          key = '\x02' + pair.full;
          isAbbrevGroup = true;
          canonical = pair.full;
        } else {
          key = _normalize(value, field);
        }
      }
      if (!key) return;
      if (!groups.has(key)) groups.set(key, { variants: [], total: 0, isAbbrevGroup, canonical });
      const g = groups.get(key);
      g.variants.push({ value, count });
      g.total += count;
    });
    // お客様：法人格の無い表記は、同じ社名本体で法人格の種類が1つに決まるときだけそこへ寄せる。
    // （「ハブネット」→「株式会社ハブネット」。「株式会社ABC」「有限会社ABC」のように種類が複数なら寄せない）
    if (field === 'customer') {
      const byCore = new Map();   // 社名本体 → { forms: [key...], none: key|null }
      [...groups.keys()].forEach(k => {
        if (k.charCodeAt(0) < 4) return;   // 除外(\x01)・略称(\x02)キーは対象外
        const i = k.indexOf(_FORM_SEP);
        const core = i < 0 ? k : k.slice(0, i);
        if (!byCore.has(core)) byCore.set(core, { forms: [], none: null });
        if (i < 0) byCore.get(core).none = k; else byCore.get(core).forms.push(k);
      });
      byCore.forEach(v => {
        if (v.none && v.forms.length === 1) {
          const tgt = groups.get(v.forms[0]), src = groups.get(v.none);
          tgt.variants.push(...src.variants);
          tgt.total += src.total;
          groups.delete(v.none);
        }
      });
    }
    // 略称グループは正式名称を先頭に
    groups.forEach(g => {
      if (g.isAbbrevGroup && g.canonical) {
        g.variants.sort((a, b) => (a.value === g.canonical ? -1 : b.value === g.canonical ? 1 : b.count - a.count));
      }
    });
    return [...groups.values()].sort((a, b) => {
      const vd = (b.variants.length > 1 ? 1 : 0) - (a.variants.length > 1 ? 1 : 0);
      return vd || b.total - a.total;
    });
  }

  // === ローカルマスター候補（クラウド未使用時のフォールバック） ===

  // 品名/サブコン/キャリア/港/お客様の行・チップ単位で繰り返し呼ばれるため、
  // 保存時のみ無効化するキャッシュで同一レンダリング内の再パースを避ける。
  let _mastersCache = null;
  function _getMasters() {
    if (_mastersCache !== null) return _mastersCache;
    try { _mastersCache = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]'); }
    catch (e) { _mastersCache = []; }
    return _mastersCache;
  }
  function _saveMasters(arr) { _mastersCache = arr; localStorage.setItem(LOCAL_KEY, JSON.stringify(arr)); }

  // === 投票 ===

  async function _promote(field, value) {
    if (!_cloud()) { if (typeof window.masterNeedCloud === 'function') window.masterNeedCloud(); return; }
    if (_approvalOn() && !_isAdmin()) { await _request(field, value); return; }   // メンバーは申請
    const c = _c(), me = _me();
    await c.from(VOTES_TABLE).upsert({ field, value, voter_email: me }, { onConflict: 'field,value,voter_email' });
    await _loadCloudVotes();
  }

  // 多数の名称をまとめてマスターに登録する（1 回の書き込み＋1 回の読み直し）。承認制のメンバーは、1 件ずつ申請になる
  window.statsEnsureMasterMany = async function (field, names) {
    names = [...new Set((names || []).filter(Boolean))].filter(n => !(_voteInfo(field, n).total > 0));
    if (!names.length) return { done: 0, requested: 0, failed: 0 };
    if (!_cloud()) { if (typeof window.masterNeedCloud === 'function') window.masterNeedCloud(); return { done: 0, requested: 0, failed: names.length }; }
    if (_approvalOn() && !_isAdmin()) { for (const n of names) await _request(field, n); return { done: 0, requested: names.length, failed: 0 }; }
    const me = _me();
    const { error } = await _c().from(VOTES_TABLE).upsert(names.map(value => ({ field, value, voter_email: me })), { onConflict: 'field,value,voter_email' });
    if (error) { _toast('マスター登録に失敗しました: ' + error.message, 'warn', 7000); return { done: 0, requested: 0, failed: names.length }; }
    await _loadCloudVotes();
    return { done: names.length, requested: 0, failed: 0 };
  };

  async function _demote(field, value) {
    if (!_cloud()) { if (typeof window.masterNeedCloud === 'function') window.masterNeedCloud(); return; }
    const c = _c(), me = _me();
    if (_approvalOn()) {
      if (!_isAdmin()) { _toast('マスターの解除は管理者が行います', 'info'); return; }
      await c.from(VOTES_TABLE).delete().match({ field, value });   // 管理者：ほかの人の登録も含めて解除
    } else {
      await c.from(VOTES_TABLE).delete().match({ field, value, voter_email: me });
    }
    await _loadCloudVotes();
  }
  // 移行用：このブラウザにだけ残っている昇格（masterCandidates_v1）
  window.statsLocalMasters = function () { return _getMasters().filter(m => (m.votes || 0) >= 1).map(m => ({ field: m.field, value: m.value })); };
  window.statsResetLocalMastersCache = function () { _mastersCache = null; };   // バックアップから戻した後に読み直す
  window.statsClearLocalMasters = function () { _saveMasters([]); localStorage.removeItem(LOCAL_KEY); _mastersCache = null; };

  // === レンダリングヘルパー ===

  function _esc(s)  { return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
  // onclick 属性内のシングルクォート文字列リテラル用エスケープ。
  // HTML エンティティ（&#39;）はブラウザが JS 実行前に ' に戻してしまい構文エラーになるため、
  // JS の \' エスケープを使う（HTML は \ をデコードしない）。
  function _ea(s)   { return String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  // HTML value="" 属性用
  function _eav(s)  { return String(s || '').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

  // マスター詳細情報の展開ボタン（MD_SCHEMA に定義のある種別のみ対象）
  function _mdDetailBtn(field, value) {
    if (!(window.MD_SCHEMA && window.MD_SCHEMA[field])) return '';
    // 中身の無い詳細の行（案件とのつなぎのために番号だけ持たせた行・docs/sql/master-case-links.sql）は「未登録」と同じに見せる
    const rec = typeof window.mdGet === 'function' ? window.mdGet(field, value) : null;
    const has = !!(rec && rec.details && Object.keys(rec.details).length);
    return `<button class="stats-master-detail-btn${has ? ' has-detail' : ''}" ` +
           `title="${has ? '詳細情報を見る・編集' : '詳細情報を登録'}" ` +
           `onclick="statsToggleMasterDetail('${_ea(field)}','${_ea(value)}',this)">${has ? '📇 詳細' : '＋ 詳細'}</button>`;
  }

  // 名称セルに添える「詳細情報」インライン表示（一覧を見ただけで入力済みの内容が分かるように）。
  // 各項目を短いチップで表示。長い値は途中で省略しツールチップに全文を出す。
  // 開いているカード（会社名をクリックして詳細を見ている行）。描き直しても開いたまま保つ
  const _openCards = new Set();
  window.statsToggleMasterCard = function (el) {
    const tr = el && el.closest('tr'); if (!tr) return;
    const key = tr.dataset.mfield + '\u0001' + tr.dataset.mvalue;
    const on = tr.classList.toggle('is-open');
    if (on) _openCards.add(key); else _openCards.delete(key);
    el.setAttribute('aria-expanded', on ? 'true' : 'false');
  };
  // 会社名（詳細があるときは、クリックで詳細を開閉する）。badge は _mdBadge の結果
  let _cardMode = false;   // カード表示（サブコン・お客様のときだけ。港・品名・単位・すべては従来のリスト）
  const _nameToggle = (name, badge, key) => _cardMode && badge.indexOf('md-fold-chip') >= 0
    ? `<span class="master-name-toggle" role="button" tabindex="0" aria-expanded="${_openCards.has(key) ? 'true' : 'false'}" title="クリックで詳細情報を表示／非表示" onclick="statsToggleMasterCard(this)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();statsToggleMasterCard(this)}">${_esc(name)}</span>`
    : _esc(name);
  // サブコンとお客様の両方に登録されている会社（互恵関係・兼ねる会社）：もう一方の登録へ移れる印（常に表示）。
  //   同じ名前の登録のほか、詳細の「同じ会社」でつないだ登録（名前が違ってもよい・master-twin.js mdTwinOf）も
  function _bothChip(field, value) {
    const other = field === 'sv' ? 'customer' : field === 'customer' ? 'sv' : '';
    if (!other) return '';
    let tw = '';
    if (typeof window.mdTwinOf === 'function') tw = window.mdTwinOf(field, value);
    else if (typeof window.statsGetMasters === 'function' && (window.statsGetMasters().some(m => m.field === other && m.value === value) || (typeof window.synGetGroups === 'function' && window.synGetGroups(other).some(g => g.canonical === value)))) tw = value;
    if (!tw) return '';
    const L = other === 'sv' ? 'サブコン' : 'お客様';
    const txt = tw === value ? `🔁 ${L}にも登録` : `🔁 ${L}としても：${_esc(tw)}`;
    return `<button type="button" class="stats-md-chip stats-md-deal stats-md-both" title="${_eav('この会社は「' + L + '」にも登録されています' + (tw === value ? '' : '（' + L + 'の名前：' + tw + '）') + '（クリックで開く）')}" onclick="statsJumpToMaster('${other}','${_ea(tw)}')">${txt}</button>`;
  }
  // 「紹介したお客様 N社」の印（紹介元になっているお客様・サブコンのとき。詳細が未登録でも出る）
  function _refChip(field, value) {
    if ((field !== 'customer' && field !== 'sv') || typeof window.mdReferredCustomers !== 'function') return '';
    const kids = window.mdReferredCustomers(value, field);
    if (!kids.length) return '';
    return `<span class="stats-md-chip stats-md-via stats-md-refd" title="${_eav('この会社から紹介されたお客様：' + kids.join('、'))}"><b>🤝 紹介したお客様</b>${kids.length}社</span>`;
  }
  function _mdBadge(field, value) {
    const schema = window.MD_SCHEMA && window.MD_SCHEMA[field];
    if (!schema) return '';
    const rec = typeof window.mdGet === 'function' ? window.mdGet(field, value) : null;
    if (!rec) { const o = _bothChip(field, value) + _refChip(field, value); return o ? `<div class="stats-md-inline">${o}</div>` : ''; }
    const details = rec.details || {};
    const chips = [];
    schema.forEach(s => {
      const raw = details[s.key];
      if (s.sites) {
        const list = Array.isArray(raw) ? raw.filter(c => c && (c.name || c.address)) : [];
        if (!list.length) return;
        const tip = list.map(c => '・' + [c.name, c.kind, c.address, c.terms].filter(Boolean).join(' / ')).join('\n');
        chips.push(`<span class="stats-md-chip" title="${_eav(s.label + '：' + list.length + '件\n' + tip)}"><b>${_esc(s.label)}</b>📍 ${list.length}件</span>`);
        return;
      }
      if (s.contacts) {
        const list = typeof window.mdContactsOf === 'function' ? window.mdContactsOf(details) : (Array.isArray(raw) ? raw : []);
        if (!list.length) return;
        const names = list.map(c => _honor(c.name)).filter(Boolean);
        const disp = names.length ? names.slice(0, 2).join('、') + (names.length > 2 ? ' 他' : '') : list.length + '名';
        const locs = list.filter(c => c.location || c.dept || c.title).map(c => (c.name ? _honor(c.name) : '（氏名未入力）') + '：' + [c.dept, c.title, c.location].filter(Boolean).join(' / '));
        chips.push(`<span class="stats-md-chip" title="${_eav(s.label + '：' + list.length + '名' + (locs.length ? '\n' + locs.join('\n') : ''))}"><b>${_esc(s.label)}</b>${_esc(disp)}${locs.length ? ' 📍' : ''}</span>`);
        return;
      }
      if (s.children) {
        const kids = typeof window.mdViaChildren === 'function' ? window.mdViaChildren(value) : [];
        if (!kids.length) return;
        chips.push(`<span class="stats-md-chip stats-md-via" title="${_eav('先のお客様：' + kids.join('、'))}"><b>🔗 先のお客様</b>${kids.length}社</span>`);
        return;
      }
      if (s.areas) {
        if (!Array.isArray(raw) || !raw.length) return;
        const joined = raw.map(k => window.areaLabel ? window.areaLabel(k) : k).join('、');
        const short = joined.length > 16 ? joined.slice(0, 16) + '…' : joined;
        chips.push(`<span class="stats-md-chip stats-md-country" title="${_eav(s.label + '：' + joined)}"><b>📍 ${_esc(s.label)}</b>${_esc(short)}</span>`);
        return;
      }
      if (s.tags) {
        if (!Array.isArray(raw) || !raw.length) return;
        const joined = raw.join('、');
        const short = joined.length > 14 ? joined.slice(0, 14) + '…' : joined;
        chips.push(`<span class="stats-md-chip" title="${_eav(s.label + '：' + joined)}"><b>${_esc(s.label)}</b>${_esc(short)}</span>`);
        return;
      }
      const v = String(raw || '').trim();
      if (!v) return;
      if (s.country) {
        chips.push(`<span class="stats-md-chip stats-md-country" title="${_eav(s.label + '：' + (window.countryLabel ? window.countryLabel(v) : v))}"><b>🌐 ${_esc(s.label)}</b>${_esc(window.countryJa ? window.countryJa(v) : v)}</span>`);
        return;
      }
      if (s.link) {
        // ウェブサイトはクリックで開けるリンクチップ（http/https のみ。それ以外の形式はリンクにしない）
        const href = /^https?:\/\//i.test(v) ? v : (/^[a-z][a-z0-9+.\-]*:/i.test(v) ? '' : 'https://' + v);
        const shown = v.replace(/^https?:\/\//i, '').replace(/\/$/, '');
        const short = shown.length > 28 ? shown.slice(0, 28) + '…' : shown;
        chips.push(href
          ? `<a class="stats-md-chip stats-md-link" href="${_eav(href)}" target="_blank" rel="noopener noreferrer" title="${_eav(s.label + '：' + v + '（クリックで開く）')}"><b>${_esc(s.label)}</b>${_esc(short)} ↗</a>`
          : `<span class="stats-md-chip" title="${_eav(s.label + '：' + v)}"><b>${_esc(s.label)}</b>${_esc(short)}</span>`);
        return;
      }
      const opt = s.options && s.options.find(o => o.value === v);
      const disp = opt ? opt.label : v;
      const short = disp.length > 14 ? disp.slice(0, 14) + '…' : disp;
      const dk = s.key === 'dealType' ? (_DEAL_DEFS.find(x => x[1] === v) || [])[0] : '';
      const isContract = s.key === 'contractType' && v === '業務委託';
      chips.push(`<span class="stats-md-chip${dk ? ' stats-md-deal stats-md-deal-' + dk : ''}${isContract ? ' stats-md-deal stats-md-contract' : ''}" title="${_eav(s.label + '：' + disp)}"><b>${_esc(s.label)}</b>${_esc(short)}</span>`);
    });
    const otherChip = _bothChip(field, value) + _refChip(field, value);
    if (!chips.length) return otherChip ? `<div class="stats-md-inline">${otherChip}</div>` : '';
    // 取引形態のチップだけを常に表示し、それ以外の詳細は、会社名をクリックしたときに表示する（カード表示・2026-11）
    return `<div class="stats-md-inline">${chips.map(c => c.indexOf('stats-md-deal') >= 0 ? c : c.replace('class="stats-md-chip', 'class="md-fold-chip stats-md-chip')).join('')}${otherChip}</div>`;
  }

  // 同義グループ操作ボタン（⭐代表 / ⤵統合 / →代表ピル）。field は sv/nm/customer/port。
  function _synBtns(field, value, canons, aliasOf, cntMap) {
    const isCanon = canons.has(value);
    const canon   = aliasOf[value];
    let h = `<button class="stats-syn-star${isCanon ? ' on' : ''}" ` +
            `onclick="statsToggleSynCanonical('${_ea(field)}','${_ea(value)}')" ` +
            `title="${isCanon ? 'マスターの設定を解除（別名もすべて外れます）' : 'この名前をマスター（正しい名前）として登録'}">${isCanon ? '⭐ マスター' : '☆ マスターに登録'}</button>`;
    if (isCanon) {
      const g = (typeof window.synGetGroups === 'function' ? window.synGetGroups(field) : []).find(x => x.canonical === value);
      const aliases = (g && g.aliases) || [];
      if (aliases.length) {
        const total = (cntMap[value] || 0) + aliases.reduce((s, a) => s + (cntMap[a] || 0), 0);
        h += `<span class="stats-syn-total" title="別名を含めた合計件数（別名 ${aliases.length}件）">計${total}</span>`;
      }
    } else if (canon) {
      h += `<span class="stats-syn-into" title="「${_eav(canon)}」の別名になっています">→${_esc(canon)}</span>` +
           `<button class="stats-syn-unmerge" onclick="statsSynUnmerge('${_ea(field)}','${_ea(value)}')" title="別名から外す">✕</button>`;
    } else if (canons.size) {
      h += `<button class="stats-syn-merge" onclick="statsSynMergePicker('${_ea(field)}','${_ea(value)}',this)" title="この名前も、選んだマスターと同じものとして扱います。件数が合算されます（過去の案件の入力は書き換わりません）">→ 別名にする</button>`;
    }
    return h;
  }

  // マスター管理タブに実際に表示される項目か（個別マスター票 or 同義グループの代表）。
  // ジャンプボタンを出すかどうかの判定に使う。
  // synCanonsOverride: 呼び出し元（_renderGrouped/_renderCustomer 等）が同じフィールドの
  // 同義グループ代表 Set を既に計算済みの場合に渡すと、行・チップ単位の呼び出しのたびに
  // synGetGroups() を再取得・再フィルタする無駄を避けられる（データ量が増えるほど効く）。
  function _masterRegistered(field, value, voteInfo, synCanonsOverride) {
    if ((voteInfo || _voteInfo(field, value)).total > 0) return true;
    if (synCanonsOverride) {
      if (synCanonsOverride.has(value)) return true;
    } else {
      const groups = typeof window.synGetGroups === 'function' ? window.synGetGroups(field) : [];
      if (groups.some(g => g.canonical === value)) return true;
    }
    if (field === 'un') {
      const ug = typeof window.uaGetGroups === 'function' ? window.uaGetGroups() : [];
      if (ug.some(g => g.canonical === value)) return true;
    }
    return false;
  }
  function _masterJumpBtn(field, value) {
    return `<button class="stats-master-jump-btn" title="🗂 マスター管理タブの該当行へジャンプ" ` +
           `onclick="statsJumpToMaster('${_ea(field)}','${_ea(value)}')">🗂↗</button>`;
  }

  // 表記名をクリックすると、その表記が使われている案件一覧をポップオーバー表示する。
  function _usageSpan(field, value) {
    if (!value) return '';
    return `<span class="stats-usage-link" onclick="statsShowUsage('${_ea(field)}','${_ea(value)}', event)" ` +
           `title="この表記が使われている案件を確認">${_esc(value)}</span>`;
  }

  // 明細行の該当フィールド値を取り出す（nm は課税マーク * を除去して比較）
  function _rowFieldValue(field, cells) {
    if (!Array.isArray(cells)) return null;
    if (field === 'sv') return (cells[CI.sv] || '').trim();
    if (field === 'nm') return (cells[CI.nm] || '').replace(/^\*+/, '').trim();
    if (field === 'un') return (cells[CI.un] || '').trim();
    return null;
  }

  // 表記（field/value）が使われている案件（ローカル＋クラウド）を検索。新しい順。
  function _casesUsing(field, value) {
    const source = document.getElementById('statsSource')?.value || 'both';
    const out = [];
    const check = (p, isCloud) => {
      const f = (p.data || {}).fields || {};
      let match;
      if (field === 'customer') {
        match = (isCloud ? (p.customer || '') : (f['qf-customer'] || '')).trim() === value;
      } else if (field === 'carrier') {
        match = _carrierValsFromFields(f).includes(value);
      } else if (field === 'port') {
        match = _portValsFromFields(f).includes(value);
      } else {
        const rows = (p.data || {}).rows;
        match = Array.isArray(rows) && rows.some(r => r && r._type === 'data' && _rowFieldValue(field, r.cells) === value);
      }
      if (!match) return;
      out.push({
        src: isCloud ? 'cloud' : 'local',
        id:  isCloud ? p.id : null,
        name:     p.name || '（名称なし）',
        customer: (isCloud ? (p.customer || '') : (f['qf-customer'] || '')).trim(),
        person:   (isCloud ? (p.person   || '') : (f['qf-person']   || '')).trim(),
        status:   (isCloud ? (p.status   || '') : (f['qf-status']   || '')).trim(),
        ts: isCloud ? (p.updated_at ? new Date(p.updated_at).getTime() : 0) : (p.ts ? new Date(p.ts).getTime() : 0),
      });
    };
    if (source !== 'cloud') _getLocalPresets().forEach(p => check(p, false));
    if (source !== 'local') (typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : []).forEach(p => check(p, true));
    out.sort((a, b) => b.ts - a.ts);
    return out;
  }

  // 使っている案件の数（読み込み済みの案件から数える。スマホの先のお客様の一覧などから）
  window.statsCasesCount = function (field, value) { try { return _casesUsing(field, value).length; } catch (e) { return null; } };
  // 「使用案件」ポップオーバー（body 直下に fixed 配置、既存 syn-suggest と同じ流儀）
  let _usagePop = null;
  function _usagePopOutsideClick(e) {
    if (_usagePop && !_usagePop.contains(e.target)) _dismissUsagePop();
  }
  function _dismissUsagePop() {
    if (_usagePop) { _usagePop.remove(); _usagePop = null; }
    document.removeEventListener('mousedown', _usagePopOutsideClick, true);
  }
  window.statsHideUsage = _dismissUsagePop;
  // opts.info：マスター登録済みの名称の「詳細」として開く（登録状態・別名・マスター管理へのジャンプを添える）。明細行の「サブコン詳細」から
  window.statsShowUsage = function (field, value, ev, opts) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    _dismissUsagePop();
    const cases = _casesUsing(field, value);
    const pop = document.createElement('div');
    pop.className = 'stats-usage-pop';
    let body;
    if (!cases.length) {
      body = '<p class="stats-usage-pop-empty">この表記を使用している案件が見つかりませんでした。</p>';
    } else {
      body = '<div class="stats-usage-pop-list">' + cases.map(c => {
        const meta = [
          c.status || '',
          c.customer ? '👤 ' + _esc(c.customer) : '',
          c.person   ? '🧑‍💼 ' + _esc(c.person) : '',
          c.ts ? '🕒 ' + new Date(c.ts).toLocaleDateString('ja-JP', { year: '2-digit', month: '2-digit', day: '2-digit' }) : '',
        ].filter(Boolean).join('・');
        const clickable = c.src === 'cloud';
        return `<div class="stats-usage-pop-item${clickable ? ' is-clickable' : ''}"` +
               (clickable ? ` onclick="cloudPreviewPreset('${_ea(String(c.id))}')"` : '') +
               ` title="${clickable ? 'クリックでプレビュー' : 'このブラウザのローカル保存案件（プレビュー非対応）'}">` +
               `<span class="stats-usage-pop-src">${c.src === 'cloud' ? '☁️' : '💾'}</span>` +
               `<span class="stats-usage-pop-name">${_esc(c.name)}</span>` +
               (meta ? `<span class="stats-usage-pop-meta">${meta}</span>` : '') +
               `</div>`;
      }).join('') + '</div>';
    }
    let info = '';
    if (opts && opts.info) {
      const aliases = (typeof window.synGetGroups === 'function' ? window.synGetGroups(field) : [])
        .filter(g => g.canonical === value).reduce((a, g) => a.concat(g.aliases || []), []);
      const v = _voteInfo(field, value);
      info = '<div class="stats-usage-pop-info">' +
        `<div><b>${_esc(_FIELD_LABEL[field] || field)}マスター</b>：登録済み${v.total > 1 ? `（${v.total} 人が登録）` : ''}</div>` +
        `<div><b>別名</b>：${aliases.length ? aliases.map(_esc).join('、') : 'なし'}</div>` +
        `<button type="button" class="stats-usage-pop-jump" onclick="statsHideUsage();statsJumpToMaster('${_ea(field)}','${_ea(value)}')">🗂 マスター管理で開く（別名・略称を編集）</button>` +
        '</div>';
    }
    pop.innerHTML =
      `<div class="stats-usage-pop-head"><span>${opts && opts.info ? '📇' : '📂'} 「${_esc(value)}」を使用している案件（${cases.length}件）</span>` +
      `<button class="stats-usage-pop-close" onclick="statsHideUsage()">✕</button></div>` + info + body;
    pop.style.position = 'fixed';
    document.body.appendChild(pop);
    const target = (ev && (ev.currentTarget || ev.target));
    const r = target ? target.getBoundingClientRect() : { bottom: 60, left: 20 };
    pop.style.top  = Math.max(8, Math.min(r.bottom + 6, window.innerHeight - pop.offsetHeight - 8)) + 'px';
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + 'px';
    _usagePop = pop;
    setTimeout(() => document.addEventListener('mousedown', _usagePopOutsideClick, true), 0);
  };

  function _voteBtn(field, value, synCanonsOverride) {
    const v  = _voteInfo(field, value);
    const on = v.isMine;
    let h = `<button class="stats-vote-btn${on ? ' stats-voted' : ''}" ` +
           `onclick="statsToggleVote('${_ea(field)}','${_ea(value)}')" ` +
           `title="${on ? 'マスターを解除' : 'マスターに登録'}">` +
           (on ? '⭐ 登録済' : '☆ 登録') +
           '</button>';
    if (_masterRegistered(field, value, v, synCanonsOverride)) h += _masterJumpBtn(field, value);
    return h;
  }

  // 表記ゆれグループ表示（nm/sv/carrier/port 共通）。
  // 手動の同義グループ（⭐代表→統合）は単位タブと同様に1行へ統合表示し、
  // それ以外は従来どおり自動表記ゆれ検出グループとして表示（併存）。
  // === 並べ替え（件数順／名前順）===
  // 名前順にすると似た表記が隣接し、代表登録（⭐代表→統合）作業がしやすくなる。
  let _statsSort = 'count';   // 'count' | 'name'
  // 行数の多いリストは先頭 LIST_PAGE 件だけ描画し「もっと見る」で追加する
  // （項目数に比例して DOM 生成・描画が重くなるため）。条件を変えたら先頭に戻す。
  const LIST_PAGE = 100;
  let _listLimit = {};   // paneId → 現在の表示上限
  function _limitOf(paneId) { return _listLimit[paneId] || LIST_PAGE; }
  function _moreHtml(paneId, total) {
    const lim = _limitOf(paneId);
    if (total <= lim) return '';
    return `<div class="stats-more-wrap"><button class="stats-more-btn" onclick="statsShowMore('${paneId}')">` +
           `▼ もっと見る（残り ${total - lim} 件 / 全 ${total} 件）</button></div>`;
  }
  window.statsShowMore = function (paneId) {
    _listLimit[paneId] = _limitOf(paneId) + LIST_PAGE;
    _renderActivePane();
  };
  window.statsSetSort = function (mode) {
    _statsSort = (mode === 'name') ? 'name' : 'count';
    _listLimit = {};
    _renderActivePane();
  };
  function _cmpName(a, b) { return String(a || '').localeCompare(String(b || ''), 'ja'); }

  // 「未整理のみ」表示フィルタ：同義グループ化済み・マスター登録済みの項目を隠し、
  // まだ手つかずの項目だけを表示する。件数が増えてきたリストから次にやるべきことを見つけやすくする。
  let _statsUnorganizedOnly = false;
  window.statsToggleUnorganized = function () {
    _statsUnorganizedOnly = !_statsUnorganizedOnly;
    _listLimit = {};
    _renderActivePane();
  };
  // 「表記ゆれありのみ」表示フィルタ：表記ゆれ（同じ読みで複数の表記）がある項目だけを表示する。
  let _statsFluctOnly = false;
  window.statsToggleFluct = function () {
    _statsFluctOnly = !_statsFluctOnly;
    _listLimit = {};
    _renderActivePane();
  };
  function _sortToolbar() {
    const by = _statsSort;
    return '<div class="stats-sort-toolbar"><span class="stats-sort-label">並び替え</span>' +
           `<button class="stats-sort-btn${by === 'count' ? ' is-active' : ''}" onclick="statsSetSort('count')">件数順</button>` +
           `<button class="stats-sort-btn${by === 'name' ? ' is-active' : ''}" onclick="statsSetSort('name')">名前順（あ→ん）</button>` +
           `<label class="stats-unorg-toggle sm-f-unorg" title="⭐マスター登録済み・別名として整理済みの項目を隠し、未整理の項目だけ表示します">` +
           `<input type="checkbox" onchange="statsToggleUnorganized()"${_statsUnorganizedOnly ? ' checked' : ''}> 未整理のみ表示</label>` +
           `<label class="stats-unorg-toggle sm-f-fluct" title="表記ゆれ（同じ読みで複数の表記）がある項目だけ表示します">` +
           `<input type="checkbox" onchange="statsToggleFluct()"${_statsFluctOnly ? ' checked' : ''}> 表記ゆれありのみ表示</label></div>`;
  }

  // サブコン・キャリア：「所属グループ」ごとの合計（グループ傘下の会社の件数を合算して内訳を出す）
  function _groupSummaryHtml(field, cntMap, aliasOf) {
    if (field !== 'sv' && field !== 'carrier') return '';
    const byGroup = new Map();
    const perCanon = {};
    Object.keys(cntMap).forEach(v => { const c = aliasOf[v] || v; perCanon[c] = (perCanon[c] || 0) + cntMap[v]; });
    Object.keys(perCanon).forEach(c => {
      const g = _groupOfName(field, c);
      if (!g) return;
      if (!byGroup.has(g)) byGroup.set(g, { total: 0, members: [] });
      const o = byGroup.get(g); o.total += perCanon[c]; o.members.push([c, perCanon[c]]);
    });
    if (!byGroup.size) return '';
    const rows = [...byGroup.entries()].sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0])).map(([g, o]) =>
      `<tr><td class="stats-val">🏢 ${_esc(g)}</td><td class="stats-num-col">${o.members.length}社</td><td class="stats-num-col"><b>${o.total}</b></td>` +
      `<td class="stats-grp-members">${o.members.sort((a, b) => b[1] - a[1]).map(([c, n]) => `<span class="stats-grp-member">${_esc(c)} <b>${n}</b></span>`).join('')}</td></tr>`).join('');
    return `<details class="stats-group-summary" open><summary>🏢 所属グループ別の合計（${byGroup.size}グループ）</summary>` +
      `<table class="stats-table"><thead><tr><th>所属グループ</th><th class="stats-num-col">会社数</th><th class="stats-num-col">合計件数</th><th>内訳（会社ごと）</th></tr></thead><tbody>${rows}</tbody></table>` +
      `<p class="stats-syn-hint">マスター管理の詳細で「所属グループ」を入れた会社を、グループごとに合算しています（件数＝別名を含む使用件数）。</p></details>`;
  }
  window.statsGroupSummaryHtml = _groupSummaryHtml;   // 試験用
  function _renderGrouped(groups, field, colLabel, paneId) {
    const e = document.getElementById(paneId);
    if (!e || !_data) return;
    // alias rule / 同義グループのフィールド（sv/carrier/nm/port をそのまま使用）
    // 旧「キャリア」は廃止：幹線輸送のキャリア名の集計は残すが、マスター登録・別名・詳細はサブコンのマスターで行う
    const mf = field === 'carrier' ? 'sv' : field;
    const aliasField = mf;
    const synGroups  = typeof window.synGetGroups === 'function' ? window.synGetGroups(aliasField) : [];
    const synCanons  = new Set(synGroups.map(g => g.canonical));
    const synAliasOf = {};
    synGroups.forEach(g => (g.aliases || []).forEach(a => { synAliasOf[a] = g.canonical; }));
    // 件数マップ（全バリアント横断）
    const cntMap = {};
    groups.forEach(g => g.variants.forEach(v => { cntMap[v.value] = (cntMap[v.value] || 0) + v.count; }));
    // 同義グループが消費する値（代表＋統合先すべて）
    const consumed = new Set();
    synGroups.forEach(g => { consumed.add(g.canonical); (g.aliases || []).forEach(a => consumed.add(a)); });
    // 同義グループ統合行（合計降順）
    const synRows = synGroups.map(g => {
      const own = cntMap[g.canonical] || 0;
      const aliasCnt = (g.aliases || []).reduce((s, a) => s + (cntMap[a] || 0), 0);
      return { g, own, aliasCnt, total: own + aliasCnt };
    });
    synRows.sort((a, b) => _statsSort === 'name' ? _cmpName(a.g.canonical, b.g.canonical) : b.total - a.total);
    // 残りの自動表記ゆれグループ（同義グループに取り込まれた値を除外）
    const restGroups = [];
    groups.forEach((g, gIdx) => {
      const variants = g.variants.filter(v => !consumed.has(v.value));
      if (!variants.length) return;
      restGroups.push({ variants, total: variants.reduce((s, v) => s + v.count, 0), isAbbrevGroup: g.isAbbrevGroup, origIdx: gIdx });
    });
    if (_statsSort === 'name') restGroups.sort((a, b) => _cmpName(a.variants[0].value, b.variants[0].value));

    // 「未整理のみ」フィルタ：同義グループ行（＝整理済み）を隠し、まだ手つかずの
    // 単独項目（個別マスター登録もされていないもの）だけ残す。表記ゆれ複数種の行は
    // まだ同義グループに統合されていない＝手つかずなので常に表示する。
    // 「表記ゆれありのみ」：同義グループ（整理済み）は隠し、複数表記のある自動表記ゆれグループだけ残す。
    const visSynRows  = (_statsUnorganizedOnly || _statsFluctOnly) ? [] : synRows;
    let visRestGroups = _statsUnorganizedOnly
      ? restGroups.filter(g => g.variants.length > 1 || !_masterRegistered(mf, g.variants[0].value, null, synCanons))
      : restGroups;
    if (_statsFluctOnly) visRestGroups = visRestGroups.filter(g => g.variants.length > 1);

    if (!visSynRows.length && !visRestGroups.length) {
      e.innerHTML = _sortToolbar() + (synRows.length || restGroups.length
        ? (_statsFluctOnly
            ? '<p class="stats-empty">表記ゆれのある項目はありません。</p>'
            : '<p class="stats-empty">🎉 未整理の項目はありません。すべてマスター登録済み（または別名として整理済み）です。</p>')
        : '<p class="stats-empty">データなし</p>');
      return;
    }

    // 件数バーのスケール（表示行の最大 total）
    const maxTotal = Math.max(1, visSynRows.reduce((m, r) => Math.max(m, r.total), 0), visRestGroups.reduce((m, g) => Math.max(m, g.total), 0));
    // 描画は先頭 N 行のみ（行数が多いほど重くなるため。残りは「もっと見る」で追加）
    const totalRows = visSynRows.length + visRestGroups.length;
    const pageLimit = _limitOf(paneId);
    const shownSyn  = visSynRows.slice(0, pageLimit);
    const shownRest = visRestGroups.slice(0, Math.max(0, pageLimit - shownSyn.length));

    let h = _sortToolbar() + _groupSummaryHtml(mf, cntMap, synAliasOf) +
            '<p class="stats-syn-hint">「☆ マスターに登録」で正しい名前を決め、他の表記を「→ 別名にする」でまとめると、⭐行に集約され件数が合算されます（非破壊）。表記ゆれの一括置換は「表記ゆれ N種」バッジから。</p>' +
            (field === 'carrier' ? '<p class="stats-syn-hint">🔀 キャリアはサブコンのマスターとして登録します（ここでの登録・別名は、マスター管理の「サブコン」に入ります。集計は幹線輸送の入力から数えます）。</p>' : '') +
            `<table class="stats-table stats-nm-table"><thead><tr>` +
            `<th>${colLabel}</th><th class="stats-num-col">合計</th><th>別名・略称 / バリアント</th>` +
            `</tr></thead><tbody>`;

    // --- 同義グループ（統合表示）---
    shownSyn.forEach(sr => {
      const g = sr.g;
      const members = (g.aliases || []).length + 1;
      let chips = `<span class="stats-chip stats-chip--canon">` +
                  `<span class="stats-chip-text">⭐ ${_usageSpan(field, g.canonical)}</span>` +
                  `<span class="stats-chip-cnt">×${sr.own}</span>` +
                  _voteBtn(mf, g.canonical, synCanons) +
                  `</span>`;
      (g.aliases || []).forEach(a => {
        chips += `<span class="stats-chip">` +
                 `<span class="stats-chip-text">${_usageSpan(field, a)}</span>` +
                 `<span class="stats-chip-cnt">×${cntMap[a] || 0}</span>` +
                 `<button class="stats-syn-unmerge" onclick="statsSynUnmerge('${_ea(aliasField)}','${_ea(a)}')" title="別名から外す">✕</button>` +
                 `</span>`;
      });
      h += `<tr class="stats-syn-row">` +
           `<td class="stats-val"><span class="ua-star">⭐</span>${_usageSpan(field, g.canonical)} <span class="stats-syn-grp-badge" title="マスター＋別名（${members}種を集約）">別名あり ${members-1}件</span></td>` +
           `<td class="stats-num-col"><div class="stats-bar-wrap"><div class="stats-bar" style="width:${Math.round(sr.total / maxTotal * 100)}%"></div><span class="stats-bar-label">${sr.total}</span></div>${sr.aliasCnt ? `<span class="ua-cnt-detail"> (${sr.own}+${sr.aliasCnt})</span>` : ''}</td>` +
           `<td class="stats-chips-cell">${chips}` +
             `<button class="stats-syn-merge-canon" onclick="statsSynMergePicker('${_ea(aliasField)}','${_ea(g.canonical)}',this)" title="このマスターを別のマスターの別名にまとめる">他のマスターにまとめる</button>` +
             `<button class="stats-syn-dissolve" onclick="statsToggleSynCanonical('${_ea(aliasField)}','${_ea(g.canonical)}')" title="別名をすべて外す">別名をすべて外す</button>` +
           `</td></tr>`;
    });

    // --- 残りの自動表記ゆれグループ ---
    shownRest.forEach(g => {
      const hasV = g.variants.length > 1;
      const gId  = paneId + '-' + g.origIdx;
      _renderedGroups[gId] = { aliasField: field, variants: g.variants };
      h += `<tr${hasV ? ' class="stats-has-variant"' : ''}>`;
      h += `<td class="stats-val">${_usageSpan(field, g.variants[0].value)}`;
      if (hasV) {
        if (g.isAbbrevGroup) {
          h += ` <span class="stats-variant-badge stats-variant-badge--abbrev" title="別名として登録された表記">別名 ${g.variants.length}種</span>`;
        } else {
          h += ` <button class="stats-variant-badge stats-variant-badge--link" onclick="statsJumpToAlias('${gId}')" title="エイリアス是正タブで一括登録">表記ゆれ ${g.variants.length}種</button>`;
        }
      }
      h += `</td>`;
      h += `<td class="stats-num-col">` +
           `<div class="stats-bar-wrap"><div class="stats-bar" style="width:${Math.round(g.total/maxTotal*100)}%"></div>` +
           `<span class="stats-bar-label">${g.total}</span></div>` +
           `</td>`;
      h += `<td class="stats-chips-cell">`;
      g.variants.forEach(v => {
        h += `<span class="stats-chip">` +
             `<span class="stats-chip-text">${_usageSpan(field, v.value)}</span>` +
             `<span class="stats-chip-cnt">×${v.count}</span>` +
             _voteBtn(mf, v.value, synCanons) +
             (hasV ? `<button class="stats-excl-chip-btn" onclick="statsExcludeVariant('${_ea(field)}','${_ea(v.value)}')" title="表記ゆれ判定から除外（別物として扱う）">≠</button>` : '') +
             _synBtns(aliasField, v.value, synCanons, synAliasOf, cntMap) +
             `</span>`;
      });
      h += '</td></tr>';
    });
    e.innerHTML = h + '</tbody></table>' + _moreHtml(paneId, totalRows);
  }

  window.statsExcludeVariant = async function (field, value) {
    if (typeof window.arAddExclusion === 'function') await window.arAddExclusion(field, value);
    // arAddExclusion calls statsRefresh internally
  };

  // === 同義グループ操作（⭐代表 / ⤵統合 / 解除）===
  window.statsToggleSynCanonical = async function (field, value) {
    const groups = typeof window.synGetGroups === 'function' ? window.synGetGroups(field) : [];
    const g = groups.find(x => x.canonical === value);
    if (g) {
      if ((g.aliases || []).length && !confirm(`「${value}」を代表から解除します。統合済み ${g.aliases.length} 件もグループ解除されます。よろしいですか？`)) return;
      await window.synRemoveGroup(field, value);
    } else if (typeof window.synSetCanonical === 'function') {
      await window.synSetCanonical(field, value);
    }
  };
  window.statsSynUnmerge = async function (field, value) {
    const map = typeof window.synGetNormalizeMap === 'function' ? window.synGetNormalizeMap(field) : {};
    const canon = map[value];
    if (canon && typeof window.synRemoveAlias === 'function') await window.synRemoveAlias(field, value, canon);
  };
  // 統合先（同一フィールドの他の代表）を選ぶピッカー。value が代表なら配下ごと統合される。
  // 単位(un)は ua* 機構の代表を対象にする。
  window.statsSynMergePicker = function (field, value, btn) {
    document.querySelectorAll('.stats-syn-picker').forEach(el => el.remove());
    const canonSet = new Set((typeof window.synGetGroups === 'function' ? window.synGetGroups(field) : []).map(g => g.canonical));
    // 別名のまだ無いマスターも「まとめ先」にできる
    if (_cvMap) _cvMap.forEach(({ total }, key) => {
      if (total < 1) return;
      const sep = key.indexOf('\x00');
      if (key.substring(0, sep) === field) canonSet.add(key.substring(sep + 1));
    });
    const canons = Array.from(canonSet).filter(c => c && c !== value);
    if (!canons.length) {
      if (typeof window.quoteShowToast === 'function') window.quoteShowToast('⭐ 先に、まとめ先のマスターを登録してください', 'warn');
      return;
    }
    const wrap = document.createElement('span');
    wrap.className = 'stats-syn-picker';
    wrap.innerHTML =
      `<span class="stats-syn-pick-lead">${_esc(value)} →</span>` +
      `<select class="stats-syn-sel">` +
      canons.map(c => `<option value="${_eav(c)}">${_esc(c)}</option>`).join('') +
      `</select>` +
      `<button class="stats-syn-pick-ok" onclick="statsSynConfirmMerge('${_ea(field)}','${_ea(value)}',this)">別名にする</button>` +
      `<button class="stats-syn-pick-cancel" onclick="this.closest('.stats-syn-picker').remove()">✕</button>`;
    btn.after(wrap);
  };
  window.statsSynConfirmMerge = async function (field, value, btn) {
    const sel = btn.closest('.stats-syn-picker')?.querySelector('select');
    if (!sel) return;
    const target = sel.value;
    if (!target || target === value) return;
    if (typeof window.synAddAlias === 'function') await window.synAddAlias(field, value, target);   // 配下の別名ごと target の別名になる（単位も同じ）
  };

  // 軽量再描画（クラウドプリセット/投票の再取得を伴わない。同義グループ更新時に使用）
  window.statsRerenderActive = function () {
    try { _renderActivePane(); _renderMaster(); } catch (e) { console.error('[statsRerenderActive]', e); }
  };

  window.statsJumpToAlias = function (groupId) {
    const group = _renderedGroups[groupId];
    if (!group) return;
    if (typeof window.arSetQuickFill === 'function') {
      window.arSetQuickFill(
        group.aliasField,
        group.variants[0].value,
        group.variants.slice(1).map(function (v) { return v.value; })
      );
    }
    // エイリアス是正は独立した「🗂 マスター管理」タブへ移設済み。そちらへ遷移。
    _markReturn();
    const catBtn = document.querySelector('.cat-btn[aria-controls="tab-master"]');
    if (typeof window.switchCategory === 'function' && catBtn) window.switchCategory('master', catBtn);
    if (typeof window.masterSetPane === 'function') window.masterSetPane('alias');
  };

  // 統計タブのマスター登録済み／代表登録済み項目から、🗂 マスター管理タブの該当行へジャンプ。
  // openDetail=true の場合、該当行の「📇 詳細」を自動展開して編集フォームまで見せる
  // （見積タブの「マスター管理で編集」ボタンから来た場合など、編集が目的の遷移向け）。
  function _scrollToMasterRow(field, value, openDetail) {
    const rows = document.querySelectorAll('#statsPane-master tr[data-mfield]');
    let target = null;
    rows.forEach(r => { if (!target && r.dataset.mfield === field && r.dataset.mvalue === value) target = r; });
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.add('stats-master-jump-hl');
    setTimeout(() => target.classList.remove('stats-master-jump-hl'), 2200);
    if (openDetail) {
      const btn = target.querySelector('.stats-master-detail-btn');
      if (btn) window.statsToggleMasterDetail(field, value, btn);
    }
  }
  window.statsJumpToMaster = async function (field, value, openDetail) {
    // 重さの対策（2026-11）：以前は「タブを開く（initMasterTab がクラウドを読み込んで描画）」と「ここでもう一度
    // クラウドを読み込んで描画」が二重に走り、さらに種別の絞り込みでもう一度描き直していた。
    // いまは絞り込みを先に決めてから開き（描画は 1 回）、読み込みは共通の 1 本（_ensureMasterData）だけにする。
    _markReturn();
    // openDetail にタブ名（'news'／'cases'／'rules' など）を渡すと、詳細をそのタブで開く（master-tabs.js が読む）
    window.__mtWantTab = typeof openDetail === 'string' ? openDetail : '';
    _masterFieldFilter = field || 'all';
    _masterDeal = ''; _masterSvType = ''; _masterRegion = ''; _masterSub = ''; _masterAreaKind = ''; _masterArea = ''; _masterSort = 'name';
    _jumpPending = true;
    const tab = document.getElementById('tab-master');
    const catBtn = document.querySelector('.cat-btn[aria-controls="tab-master"]');
    if (!(tab && tab.classList.contains('active')) && typeof window.switchCategory === 'function' && catBtn) window.switchCategory('master', catBtn);
    else masterSetPane('master');
    let refreshed = false;
    try { refreshed = await _ensureMasterData(); } finally { _jumpPending = false; }
    if (refreshed) _renderMaster();
    _scrollToMasterRow(field, value, openDetail);
  };

  // === ペイン描画 ===

  function _renderSv() { _renderGrouped(_data?.svGroups || [], 'sv', 'サブコン名', 'statsPane-sv'); }
  function _renderCarrier() { _renderGrouped(_data?.carrierGroups || [], 'carrier', 'キャリア名', 'statsPane-carrier'); }
  function _renderPort() { _renderGrouped(_data?.portGroups || [], 'port', '港名', 'statsPane-port'); }
  function _renderNm()      { _renderGrouped(_data?.nmGroups      || [], 'nm', '品名',       'statsPane-nm'); }

  // ===== 🔗 サブコン×港ペア =====
  // サブコンは明細行（cells[2]）、港は引き合い条件（z2Pol/z2Pod/z2Via・複数航路）にあるため、
  // 「案件単位で使われたサブコン × その案件の港」の共起を集計する。
  // マスター名に正規化してから数える（件数＝両方を含む案件数）。
  let _svPortBy = 'sv';   // 'sv' | 'port'
  function _buildSvPortPairs(source) {
    const svMap   = typeof window.synGetNormalizeMap === 'function' ? window.synGetNormalizeMap('sv')   : {};
    const portMap = typeof window.synGetNormalizeMap === 'function' ? window.synGetNormalizeMap('port') : {};
    const norm = (v, m) => (m && m[v]) || v;
    const pairs = new Map();   // `${sv} ${port}` → { sv, port, count }
    const add = p => {
      const d = p.data || {};
      const rows = Array.isArray(d.rows) ? d.rows : [];
      const subs = new Set();
      rows.forEach(r => {
        if (!r || r._type !== 'data') return;
        const sv = ((Array.isArray(r.cells) ? r.cells : [])[2] || '').trim();
        if (sv) subs.add(norm(sv, svMap));
      });
      const ports = new Set(_portValsFromFields(d.fields || {}).map(pt => norm(pt, portMap)));
      if (!subs.size || !ports.size) return;
      subs.forEach(sv => ports.forEach(pt => {
        const k = sv + ' ' + pt;
        if (!pairs.has(k)) pairs.set(k, { sv, port: pt, count: 0 });
        pairs.get(k).count++;
      }));
    };
    if (source !== 'cloud') _getLocalPresets().forEach(add);
    if (source !== 'local') (typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : []).forEach(add);
    return [...pairs.values()].sort((a, b) => b.count - a.count);
  }

  function _renderSvPort() {
    const e = document.getElementById('statsPane-svport');
    if (!e) return;
    const source = document.getElementById('statsSource')?.value || 'both';
    const pairs  = _buildSvPortPairs(source);
    if (!pairs.length) {
      e.innerHTML = '<p class="stats-empty">サブコンと港の組み合わせがありません。<br>' +
        '<small>明細の「サブコン」欄と、引き合い条件の POL / POD / Via を入力して案件を保存してください。</small></p>';
      return;
    }
    const by = _svPortBy;
    const keyField   = by === 'sv' ? 'sv'   : 'port';
    const otherField = by === 'sv' ? 'port' : 'sv';
    const keyLabel   = by === 'sv' ? 'サブコン' : '港';
    const otherLabel = by === 'sv' ? '港' : 'サブコン';
    const groups = new Map();
    pairs.forEach(p => {
      const k = p[keyField], o = p[otherField];
      if (!groups.has(k)) groups.set(k, { key: k, total: 0, items: [] });
      const g = groups.get(k); g.total += p.count; g.items.push({ other: o, count: p.count });
    });
    const list = [...groups.values()];
    list.sort((a, b) => _statsSort === 'name' ? _cmpName(a.key, b.key) : b.total - a.total);
    list.forEach(g => g.items.sort((a, b) => b.count - a.count));
    const maxTotal = Math.max(1, ...list.map(g => g.total));

    let h = '<div class="svp-toolbar"><span class="svp-by-label">グループ基準</span>' +
            `<button class="svp-by-btn${by === 'sv' ? ' is-active' : ''}" onclick="statsSvPortBy('sv')">🏢 サブコン別</button>` +
            `<button class="svp-by-btn${by === 'port' ? ' is-active' : ''}" onclick="statsSvPortBy('port')">🛳 港別</button></div>` +
            _sortToolbar() +
            '<p class="stats-syn-hint">案件単位で「使われたサブコン × その案件の港」を共起集計します。マスター名に正規化し、件数＝両方を含む案件数です。</p>' +
            `<table class="stats-table"><thead><tr><th>${keyLabel}</th><th class="stats-num-col">件数</th><th>${otherLabel}（×件数）</th></tr></thead><tbody>`;
    list.slice(0, _limitOf('statsPane-svport')).forEach(g => {
      const chips = g.items.map(it =>
        `<span class="stats-chip"><span class="stats-chip-text">${_esc(it.other)}</span><span class="stats-chip-cnt">×${it.count}</span></span>`
      ).join('');
      h += `<tr><td class="stats-val">${_esc(g.key)}</td>` +
           `<td class="stats-num-col"><div class="stats-bar-wrap"><div class="stats-bar" style="width:${Math.round(g.total / maxTotal * 100)}%"></div><span class="stats-bar-label">${g.total}</span></div></td>` +
           `<td class="stats-chips-cell">${chips}</td></tr>`;
    });
    e.innerHTML = h + '</tbody></table>' + _moreHtml('statsPane-svport', list.length);
  }
  window.statsSvPortBy = function (by) { _svPortBy = (by === 'port') ? 'port' : 'sv'; _listLimit = {}; _renderSvPort(); };

  // ===== 🧾 お客様×品名 単価 =====
  // 「このお客様に・この品名を・いくらで仕入れ・いくらで売ったか」を明細行から集計する。
  // 品名は課税マーク * を除去して他タブと同じ正規化を適用。単価未入力の行は対象外。
  let _custItemBy = 'customer';   // 'customer' | 'nm'

  // 明細1行の（仕入, 売）を JPY 換算で返す。粗利率に使えるのは「両方が入力済みで換算できる行」だけ。
  // 片側だけ入力された行・為替レート未取得の行を混ぜると、売だけ／仕入だけが積まれて粗利率が
  // 歪むため {skip} を返し、呼び出し側で除外行として数えて画面に注記する。
  function _pairJ(c) {
    const pp = _num(c[CI.pp]), bp = _num(c[CI.bp]);
    if (pp == null || bp == null) return { skip: 'partial' };
    const pq = _num(c[5]) > 0 ? _num(c[5]) : 1;
    const bq = _num(c[CI.bq]) > 0 ? _num(c[CI.bq]) : 1;
    const pc = (c[CI.pc] || 'JPY').trim() || 'JPY';
    const bc = (c[CI.bc] || 'JPY').trim() || 'JPY';
    const cost = _toJ(minAmt(pp * pq, c[CI.ppmin]), pc);
    const bill = _toJ(minAmt(bp * bq, c[CI.bpmin]), bc);
    if (cost == null || bill == null || !isFinite(cost) || !isFinite(bill)) return { skip: 'fx' };
    return { cost, bill };
  }
  // 案件の幹線輸送（キャリア・航路）を「ONE：YOKOHAMA→LOS ANGELES」形式で返す。複数航路は ＋ でつなぐ。
  // 未入力なら ''。
  function _trunkLabel(p, f, isCloud) {
    let legs = [], carriers = [];
    try {
      const rts = JSON.parse(f['z2-routes-data'] || '[]');
      if (Array.isArray(rts)) rts.forEach(r => {
        const leg = [r.pol, r.via, r.pod].map(v => (v || '').trim()).filter(Boolean).join('→');
        if (leg) legs.push(leg);
        const cr = (r.carrier || '').trim(); if (cr && !carriers.includes(cr)) carriers.push(cr);
      });
    } catch (e) {}
    if (!legs.length) {
      const pol = (f['z2Pol'] || (isCloud ? p.pol : '') || '').trim(), pod = (f['z2Pod'] || (isCloud ? p.pod : '') || '').trim();
      const via = (f['z2Via'] || '').trim();
      const leg = [pol, via, pod].filter(Boolean).join('→');
      if (leg) legs.push(leg);
      const cr = (f['z2Carrier'] || (isCloud ? p.carrier : '') || '').trim();
      if (cr) carriers.push(cr);
    }
    const route = legs.join(' ＋ ');
    const cr = carriers.join(' / ');
    return cr && route ? cr + '：' + route : (cr || route);
  }

  function _buildCustItemStats(source) {
    const map = new Map();   // customer + '\x00' + nm → 集計
    const add = (p, isCloud) => {
      const f = (p.data || {}).fields || {};
      const customer = (isCloud ? (p.customer || '') : (f['qf-customer'] || '')).trim() || '（未入力）';
      const rows = (p.data || {}).rows;
      if (!Array.isArray(rows)) return;
      const ts = isCloud ? (p.updated_at ? new Date(p.updated_at).getTime() : 0) : (p.ts ? new Date(p.ts).getTime() : 0);
      const trunk = _trunkLabel(p, f, isCloud);
      rows.forEach(r => {
        if (!r || r._type !== 'data' || !Array.isArray(r.cells)) return;
        const c  = r.cells;
        const nm = (c[CI.nm] || '').replace(/^\*+/, '').trim();
        const pp = _num(c[10]), bp = _num(c[11]);
        if (!nm || (pp == null && bp == null)) return;   // 品名・単価どちらも無ければ対象外
        const pc = (c[8] || 'JPY').trim() || 'JPY';
        const bc = (c[9] || 'JPY').trim() || 'JPY';
        const un = (c[6] || '').trim();
        const key = customer + '\x00' + nm;
        if (!map.has(key)) {
          map.set(key, { customer, nm, count: 0, lastTs: 0, lastPp: null, lastPc: 'JPY', lastBp: null, lastBc: 'JPY', lastUn: '', costSum: 0, billSum: 0, pairs: 0, skipped: 0, lastTrunk: '', trunks: new Map(), patterns: new Map() });
        }
        const g = map.get(key);
        g.count++;
        if (ts >= g.lastTs) { g.lastTs = ts; g.lastPp = pp; g.lastPc = pc; g.lastBp = bp; g.lastBc = bc; g.lastUn = un; if (trunk) g.lastTrunk = trunk; }
        if (trunk) g.trunks.set(trunk, (g.trunks.get(trunk) || 0) + 1);
        const pt = (c[CI.pt] || '').trim();
        if (pt) g.patterns.set(pt, (g.patterns.get(pt) || 0) + 1);
        const pr = _pairJ(c);
        if (pr.skip) g.skipped++; else { g.costSum += pr.cost; g.billSum += pr.bill; g.pairs++; }
      });
    };
    if (source !== 'cloud') _getLocalPresets().forEach(p => add(p, false));
    if (source !== 'local') (typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : []).forEach(p => add(p, true));
    return [...map.values()];
  }

  function _renderCustItem() {
    const e = document.getElementById('statsPane-custitem');
    if (!e) return;
    const source = document.getElementById('statsSource')?.value || 'both';
    const rows = _buildCustItemStats(source);
    if (!rows.length) {
      e.innerHTML = '<p class="stats-empty">単価入力のある明細がありません。<br>' +
        '<small>明細行に仕入単価・売単価のどちらかを入れて案件を保存すると、ここに集計されます。</small></p>';
      return;
    }
    const by = _custItemBy;
    const keyField = by === 'customer' ? 'customer' : 'nm';
    const otherLabel = by === 'customer' ? '品名' : 'お客様';
    const otherField = by === 'customer' ? 'nm' : 'customer';
    const money = (n, cur) => {
      if (n == null) return '—';
      const c = (cur || 'JPY').trim() || 'JPY';
      return c === 'JPY' ? '¥' + Math.round(n).toLocaleString('ja-JP') : c + ' ' + n.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
    };
    // 幹線輸送：直近の案件のキャリア・航路。他にも使われていれば「ほか N 種」（ホバーで内訳）。
    const trunkCell = it => {
      if (!it.lastTrunk) return '<span class="ldg-sub">—</span>';
      const others = it.trunks.size - 1;
      const tip = [...it.trunks.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ×${n}`).join('\n');
      return `<span title="${_eav(tip)}">${_esc(it.lastTrunk)}</span>` + (others > 0 ? ` <small class="ldg-sub" title="${_eav(tip)}">ほか ${others} 種</small>` : '');
    };
    // パターン：この品名に付いていたパターン名（件数の多い順に最大3つ）。
    const patternCell = it => {
      if (!it.patterns.size) return '<span class="ldg-sub">—</span>';
      const list = [...it.patterns.entries()].sort((a, b) => b[1] - a[1]);
      const tip = list.map(([k, n]) => `${k} ×${n}`).join('\n');
      return list.slice(0, 3).map(([k, n]) => `<span class="stats-chip" title="${_eav(tip)}"><span class="stats-chip-text">🔖 ${_esc(k)}</span><span class="stats-chip-cnt">×${n}</span></span>`).join('') +
             (list.length > 3 ? ` <small class="ldg-sub" title="${_eav(tip)}">ほか ${list.length - 3} 種</small>` : '');
    };
    const skippedRows = rows.reduce((n, r) => n + (r.skipped || 0), 0);
    const groups = new Map();
    rows.forEach(r => {
      const k = r[keyField];
      if (!groups.has(k)) groups.set(k, { key: k, items: [], bill: 0, cost: 0 });
      const g = groups.get(k);
      g.items.push(r); g.bill += r.billSum; g.cost += r.costSum;
    });
    const list = [...groups.values()].sort((a, b) => b.bill - a.bill);
    list.forEach(g => g.items.sort((a, b) => b.count - a.count));

    let h = '<div class="svp-toolbar"><span class="svp-by-label">グループ基準</span>' +
            `<button class="svp-by-btn${by === 'customer' ? ' is-active' : ''}" onclick="statsCustItemBy('customer')">👤 お客様別</button>` +
            `<button class="svp-by-btn${by === 'nm' ? ' is-active' : ''}" onclick="statsCustItemBy('nm')">📝 品名別</button></div>` +
            '<p class="stats-syn-hint">案件の明細行から、お客様ごと・品名ごとの仕入単価と売単価を集計します。単価は直近使用時の値（通貨そのまま）、粗利率は仕入・売の両方が入力済みの行だけをJPY換算して合計から算出します。幹線輸送は直近の案件のキャリア・航路、パターンは明細の「パターン」欄の名前です' +
            (skippedRows ? `（仕入・売の片方のみ、または為替未取得の ${skippedRows} 行は粗利率から除外）` : '') + '。</p>';

    list.slice(0, _limitOf('statsPane-custitem')).forEach(g => {
      const margin = (window.SharedCalc && g.bill > 0) ? SharedCalc.grossMarginPct(g.bill, g.cost) : null;
      const mCls = margin == null ? '' : (margin >= 0 ? 'sd-margin-pos' : 'sd-margin-neg');
      const rowsHtml = g.items.map(it => {
        const ppStr = money(it.lastPp, it.lastPc) + (it.lastPp != null && it.lastUn ? ' /' + _esc(it.lastUn) : '');
        const bpStr = money(it.lastBp, it.lastBc) + (it.lastBp != null && it.lastUn ? ' /' + _esc(it.lastUn) : '');
        const itMargin = (window.SharedCalc && it.billSum > 0) ? SharedCalc.grossMarginPct(it.billSum, it.costSum) : null;
        const itMCls = itMargin == null ? '' : (itMargin >= 0 ? 'sd-margin-pos' : 'sd-margin-neg');
        const label = it[otherField];
        return `<tr><td class="stats-val">${_usageSpan(otherField, label)}</td>` +
               `<td class="stats-num-col">${it.count}</td>` +
               `<td class="stats-sv-price">${ppStr}</td>` +
               `<td class="stats-sv-price">${bpStr}</td>` +
               `<td class="stats-num-col ${itMCls}">${itMargin == null ? '—' : itMargin.toFixed(1) + '%'}</td>` +
               `<td>${trunkCell(it)}</td><td>${patternCell(it)}</td></tr>`;
      }).join('');
      h += `<details class="stats-sv-detail">` +
           `<summary><b>${_usageSpan(keyField, g.key)}</b>` +
           `<span class="stats-sv-detail-meta">${g.items.length}品目 · 売上 ${_jpy(g.bill)} · 粗利率 <span class="${mCls}">${margin == null ? '—' : margin.toFixed(1) + '%'}</span></span></summary>` +
           `<table class="stats-table sd-money-table stats-sv-charge-table"><thead><tr>` +
           `<th>${otherLabel}</th><th class="stats-num-col">回数</th><th>直近仕入単価</th><th>直近売単価</th><th class="stats-num-col">粗利率</th><th>幹線輸送（直近）</th><th>パターン</th>` +
           `</tr></thead><tbody>${rowsHtml}</tbody></table></details>`;
    });
    e.innerHTML = '<div class="stats-sv-charges-wrap">' + h + '</div>' + _moreHtml('statsPane-custitem', list.length);
  }
  window.statsCustItemBy = function (by) { _custItemBy = (by === 'nm') ? 'nm' : 'customer'; _listLimit = {}; _renderCustItem(); };

  // ===== 🎯 マージンばらつき（作成者差）=====
  // 「同じお客様・同じ品名・同じ仕向地」なのに、見積作成者によって粗利率がどれだけ
  // 違うかを可視化する。感覚でマージンを乗せている箇所をチームで共有するための集計。
  // 作成者（created_by）はクラウド共有案件にしかないため、対象はクラウドデータのみ。
  function _podValFromFields(f) {
    let rts = [];
    try { rts = JSON.parse(f['z2-routes-data'] || '[]'); } catch (e) {}
    if (Array.isArray(rts) && rts.length) {
      const v = rts.map(r => (r.pod || '').trim()).filter(Boolean).join(', ');
      if (v) return v;
    }
    return (f['z2Pod'] || '').trim() || null;
  }
  // 「提示後」＝見積が客先へ出た状態。下書き中・保留・辞退などの試算は実際の乗せ幅ではないため既定で除く。
  const _SENT_STATUSES = ['提示済み', '提出済み', 'ヨコヨコ提示', '受注', '失注'];
  // 受注率の定義（全画面で共通）：受注 ÷ 提示後の案件（提示済み・提出済み・ヨコヨコ提示・受注・失注）。
  // 下書き・改定中・情報待ち・辞退・保留は、客先へ出していない／結果が出ない案件として分母に入れない。
  // （受注÷(受注＋失注) だと失注がほとんど記録されず100%近くになり、総件数だと下書きで薄まるため）
  const _isSent = st => _SENT_STATUSES.includes(st);
  const _winRatePct = (won, sent) => sent > 0 ? Math.round(won / sent * 100) : null;
  const _WIN_RATE_NOTE = '受注率＝受注 ÷ 提示後の案件（提示済み・提出済み・ヨコヨコ提示・受注・失注）';
  let _mdStatusMode = 'sent';   // 'sent'（提示後のみ）| 'all'
  let _mdMinCount   = 2;        // 作成者ごとの最小件数（これ未満は参考表示で、ばらつきの計算に使わない）
  function _buildMarginDiffStats() {
    const map = new Map();   // customer + '\x00' + nm + '\x00' + pod → { customer, nm, pod, creators: Map(email→集計) }
    let skipped = 0, statusExcluded = 0;
    const rowsSrc = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
    rowsSrc.forEach(p => {
      const creatorEmail = (p.created_by || '').trim();
      if (!creatorEmail) return;   // 作成者不明は比較対象外
      if (_mdStatusMode === 'sent' && !_SENT_STATUSES.includes((p.status || '').trim())) { statusExcluded++; return; }
      const f = (p.data || {}).fields || {};
      const customer = (p.customer || '').trim() || '（未入力）';
      const pod = _podValFromFields(f) || '（未入力）';
      const rows = (p.data || {}).rows;
      if (!Array.isArray(rows)) return;
      rows.forEach(r => {
        if (!r || r._type !== 'data' || !Array.isArray(r.cells)) return;
        const c  = r.cells;
        const nm = (c[CI.nm] || '').replace(/^\*+/, '').trim();
        if (!nm) return;
        const pr = _pairJ(c);
        if (pr.skip) { if (_num(c[CI.pp]) != null || _num(c[CI.bp]) != null) skipped++; return; }
        const key = customer + '\x00' + nm + '\x00' + pod;
        if (!map.has(key)) map.set(key, { customer, nm, pod, creators: new Map() });
        const g = map.get(key);
        if (!g.creators.has(creatorEmail)) g.creators.set(creatorEmail, { email: creatorEmail, count: 0, costSum: 0, billSum: 0 });
        const cg = g.creators.get(creatorEmail);
        cg.count++; cg.costSum += pr.cost; cg.billSum += pr.bill;
      });
    });
    return { groups: [...map.values()], skipped, statusExcluded };
  }

  function _creatorName(email) {
    return (typeof window.quoteDisplayName === 'function' ? window.quoteDisplayName(email) : null) || email;
  }

  window.statsMdSet = function (key, val) {
    if (key === 'status') _mdStatusMode = (val === 'all') ? 'all' : 'sent';
    if (key === 'min') _mdMinCount = Math.max(1, parseInt(val, 10) || 1);
    _listLimit = {};
    _renderMarginDiff();
  };

  function _renderMarginDiff() {
    const e = document.getElementById('statsPane-margindiff');
    if (!e) return;
    const built = _buildMarginDiffStats();
    let excluded = 0;
    const list = [];
    built.groups.forEach(g => {
      const creators = [...g.creators.values()].map(cg => ({
        ...cg,
        margin: (window.SharedCalc && cg.billSum > 0) ? SharedCalc.grossMarginPct(cg.billSum, cg.costSum) : null,
        enough: cg.count >= _mdMinCount,
      }));
      // ばらつきは「件数が足りている作成者」同士でだけ比べる（1件対1件の偶然を拾わない）
      const base = creators.filter(c => c.margin != null && c.enough);
      if (base.length < 2) { excluded++; return; }
      const spread = Math.max(...base.map(c => c.margin)) - Math.min(...base.map(c => c.margin));
      creators.sort((a, b) => (b.margin ?? -Infinity) - (a.margin ?? -Infinity));
      list.push({ customer: g.customer, nm: g.nm, pod: g.pod, creators, spread });
    });

    const btn = (on, onclick, label) => `<button class="svp-by-btn${on ? ' is-active' : ''}" onclick="${onclick}">${label}</button>`;
    const toolbar = '<div class="svp-toolbar"><span class="svp-by-label">対象の案件</span>' +
      btn(_mdStatusMode === 'sent', "statsMdSet('status','sent')", '提示後のみ（提示済み・受注・失注）') +
      btn(_mdStatusMode === 'all',  "statsMdSet('status','all')",  'すべて（下書き含む）') +
      '<span class="svp-by-label">作成者ごとの最小件数</span>' +
      [1, 2, 3].map(n => btn(_mdMinCount === n, `statsMdSet('min',${n})`, n + '件以上')).join('') + '</div>';

    const notes = [];
    if (built.statusExcluded) notes.push(`下書き中・保留・辞退などの案件 ${built.statusExcluded} 件は対象外`);
    if (built.skipped) notes.push(`仕入・売の片方のみ／為替未取得の ${built.skipped} 行は粗利率から除外`);
    if (excluded) notes.push(`比較できる作成者が2人未満の組み合わせ ${excluded} 件は非表示`);
    const noteHtml = notes.length ? `<p class="stats-syn-hint">除外：${notes.join('、')}。</p>` : '';

    if (!list.length) {
      e.innerHTML = toolbar + '<p class="stats-empty">作成者間で比較できるデータがまだありません。<br>' +
        `<small>同じお客様・品名・仕向地の案件を、${_mdMinCount}件以上ずつ2人以上の作成者がクラウドに保存すると、ここに集計されます。</small></p>` + noteHtml;
      return;
    }
    list.sort((a, b) => b.spread - a.spread);

    let h = toolbar +
            '<p class="stats-syn-hint">同じお客様・品名・仕向地の組み合わせについて、見積作成者ごとの平均粗利率（仕入・売の両方が入った行をJPY換算した合計）を比較します。' +
            '作成者情報があるクラウド共有案件のみが対象です。粗利率の差（ばらつき）が大きい順に表示し、件数が足りない作成者は「参考」としてばらつきの計算から外します。為替は現在のレートで換算しています。</p>' + noteHtml;

    list.slice(0, _limitOf('statsPane-margindiff')).forEach(g => {
      const rowsHtml = g.creators.map(cg => {
        const mCls = cg.margin == null ? '' : (cg.margin >= 0 ? 'sd-margin-pos' : 'sd-margin-neg');
        const avgBill = cg.count > 0 ? cg.billSum / cg.count : null;
        return `<tr${cg.enough ? '' : ' style="opacity:.55"'}><td class="stats-val">${_esc(_creatorName(cg.email))}${cg.enough ? '' : ' <small>（参考：件数不足）</small>'}</td>` +
               `<td class="stats-num-col">${cg.count}</td>` +
               `<td class="stats-num-col ${mCls}">${cg.margin == null ? '—' : cg.margin.toFixed(1) + '%'}</td>` +
               `<td class="stats-sv-price">${avgBill == null ? '—' : _jpy(avgBill)}</td></tr>`;
      }).join('');
      h += `<details class="stats-sv-detail">` +
           `<summary><b>${_usageSpan('customer', g.customer)} ・ ${_usageSpan('nm', g.nm)} ・ 仕向地 ${_esc(g.pod)}</b>` +
           `<span class="stats-sv-detail-meta">作成者 ${g.creators.length}名 · 粗利率の差 <span class="${g.spread >= 10 ? 'sd-margin-neg' : ''}">${g.spread.toFixed(1)}pt</span></span></summary>` +
           `<table class="stats-table sd-money-table stats-sv-charge-table"><thead><tr>` +
           `<th>作成者</th><th class="stats-num-col">件数</th><th class="stats-num-col">平均粗利率</th><th>平均売上/回</th>` +
           `</tr></thead><tbody>${rowsHtml}</tbody></table></details>`;
    });
    e.innerHTML = '<div class="stats-sv-charges-wrap">' + h + '</div>' + _moreHtml('statsPane-margindiff', list.length);
  }

  // ===== 📒 明細台帳 =====
  // 明細1行ずつを、案件の条件（お客様・航路・モード・輸出入）と並べて振り返る。
  // 「この条件で、どこから・いくらで買って、どの客に・いくらで売ったか」を絞り込んで確認できる。
  // 仕入・売の片方しか入っていない行も台帳には載せる（粗利率だけ「—」）。
  let _ledgerCache = null;   // 台帳の全行（タブ表示時に1回だけ構築。条件変更では再構築しない）
  const _ledgerF = { cust: '', sv: '', nm: '', route: '', mode: '', dir: '', status: 'all', sort: 'new' };
  const _DIR_LABEL = { export: '輸出', import: '輸入' };
  const _fold = s => String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  function _fmtMoney(n, cur) {
    if (n == null) return '—';
    const c = (cur || 'JPY').trim() || 'JPY';
    return c === 'JPY' ? '¥' + Math.round(n).toLocaleString('ja-JP') : c + ' ' + n.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
  }

  function _ledgerBuild(source, opts) {
    const period = (opts && opts.all) ? 'all' : (document.getElementById('statsPeriod')?.value || 'all');
    const now = Date.now();
    const cutoff = { all: 0, month: now - 30 * 86400000, q3: now - 91 * 86400000, year: now - 365 * 86400000 }[period] || 0;
    const out = [];
    const add = (p, isCloud) => {
      const d = p.data || {}, f = d.fields || {};
      if (!Array.isArray(d.rows)) return;
      const tsRaw = isCloud ? p.updated_at : (p.ts || p.updatedAt);
      const ts = tsRaw ? new Date(tsRaw).getTime() : 0;
      if (cutoff && ts && ts < cutoff) return;
      const c0 = {
        caseId: isCloud ? p.id : null,
        caseName: p.name || '（名称なし）',
        customer: ((isCloud ? p.customer : f['qf-customer']) || '').trim(),
        status: ((isCloud ? p.status : f['qf-status']) || '').trim(),
        mode: _caseModeStr(p, f, isCloud),
        dir: (f['cond-direction'] || '').trim(),
        pol: isCloud ? (p.pol || '').trim() : _routeFromFields(f, 'pol'),
        pod: isCloud ? (p.pod || '').trim() : _routeFromFields(f, 'pod'),
        creator: isCloud && p.created_by ? _creatorName(p.created_by) : '',
        ts,
        issue: (f['qf-date'] || '').trim(),   // 発行日（💹 運賃チャートが時期の目安に使う）
      };
      d.rows.forEach(r => {
        if (!r || r._type !== 'data' || !Array.isArray(r.cells)) return;
        const c = r.cells;
        const nm = (c[CI.nm] || '').replace(/^\*+/, '').trim();
        const sv = (c[CI.sv] || '').trim();
        const pp = _num(c[CI.pp]), bp = _num(c[CI.bp]);
        if ((!nm && !sv) || (pp == null && bp == null)) return;
        const pr = _pairJ(c);
        out.push(Object.assign({}, c0, {
          cat: (c[CI.cat] || '').trim(), nm, sv, un: (c[CI.un] || '').trim(),
          taxed: /^\*/.test(String(c[CI.nm] || '')), pq: _num(c[5]),
          bq: _num(c[CI.bq]), pp, pc: (c[CI.pc] || 'JPY').trim() || 'JPY', bp, bc: (c[CI.bc] || 'JPY').trim() || 'JPY',
          costJ: pr.skip ? null : pr.cost, billJ: pr.skip ? null : pr.bill,
          margin: (!pr.skip && pr.bill > 0 && window.SharedCalc) ? SharedCalc.grossMarginPct(pr.bill, pr.cost) : null,
        }));
      });
    };
    if (source !== 'cloud') _getLocalPresets().forEach(p => add(p, false));
    if (source !== 'local') (typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : []).forEach(p => add(p, true));
    return out;
  }

  // 💹 運賃チャート（業界ニュース分析）用：チーム共有の全案件の明細を 1 行ずつ（期間の絞り込みなし・読むだけ）
  window.statsRateRows = function () { try { return _ledgerBuild('cloud', { all: true }); } catch (e) { return []; } };
  window.statsLedgerSet = function (key, val) {
    _ledgerF[key] = val;
    if (key !== 'status' && key !== 'sort' && key !== 'mode' && key !== 'dir') {
      // 文字入力は打つたびに再描画しない（入力欄のフォーカスを保つため結果部分だけ更新）
      clearTimeout(window.__ldgT);
      window.__ldgT = setTimeout(() => { _listLimit = {}; _renderLedgerResult(); }, 160);
      return;
    }
    _listLimit = {};
    _renderLedgerResult();
  };
  window.statsLedgerClear = function () {
    Object.assign(_ledgerF, { cust: '', sv: '', nm: '', route: '', mode: '', dir: '', status: 'all', sort: 'new' });
    _listLimit = {};
    _renderLedger(true);
  };

  function _ledgerFiltered() {
    const f = _ledgerF;
    const q = { cust: _fold(f.cust), sv: _fold(f.sv), nm: _fold(f.nm), route: _fold(f.route) };
    let rows = (_ledgerCache || []).filter(r => {
      if (q.cust && !_fold(r.customer).includes(q.cust)) return false;
      if (q.sv && !_fold(r.sv).includes(q.sv)) return false;
      if (q.nm && !_fold(r.nm + ' ' + r.cat).includes(q.nm)) return false;
      if (q.route && !_fold([r.pol, r.pod].join(' ')).includes(q.route)) return false;
      if (f.mode && !_modeHas(r.mode, f.mode)) return false;
      if (f.dir && r.dir !== f.dir) return false;
      if (f.status === 'sent' && !_SENT_STATUSES.includes(r.status)) return false;
      if (f.status === 'won' && r.status !== '受注') return false;
      return true;
    });
    if (f.sort === 'mhigh') rows = rows.slice().sort((a, b) => (b.margin ?? -Infinity) - (a.margin ?? -Infinity));
    else if (f.sort === 'mlow') rows = rows.slice().sort((a, b) => (a.margin ?? Infinity) - (b.margin ?? Infinity));
    else rows = rows.slice().sort((a, b) => b.ts - a.ts);
    return rows;
  }

  function _renderLedger(forceRebuild) {
    const e = document.getElementById('statsPane-ledger');
    if (!e) return;
    const source = document.getElementById('statsSource')?.value || 'both';
    if (_ledgerCache === null || forceRebuild === true) _ledgerCache = _ledgerBuild(source);
    if (!_ledgerCache.length) {
      e.innerHTML = '<p class="stats-empty">単価入力のある明細がありません。<br>' +
        '<small>明細行に仕入単価・売単価を入れて案件を保存すると、ここに並びます。</small></p>';
      return;
    }
    const uniq = fn => [...new Set(_ledgerCache.map(fn).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));
    const dl = (id, arr) => `<datalist id="${id}">${arr.slice(0, 400).map(v => `<option value="${_eav(v)}">`).join('')}</datalist>`;
    const ports = [...new Set(_ledgerCache.flatMap(r => [r.pol, r.pod]).flatMap(v => String(v || '').split(',')).map(v => v.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));
    const modes = [...new Set(_ledgerCache.flatMap(r => _modeList(r.mode)))].sort((a, b) => a.localeCompare(b, 'ja'));
    const inp = (key, ph, list) => `<input class="ldg-in" type="text" value="${_eav(_ledgerF[key])}" placeholder="${ph}" list="${list}" oninput="statsLedgerSet('${key}',this.value)">`;
    const sel = (key, opts) => `<select class="ldg-in" onchange="statsLedgerSet('${key}',this.value)">` +
      opts.map(([v, l]) => `<option value="${_eav(v)}"${_ledgerF[key] === v ? ' selected' : ''}>${_esc(l)}</option>`).join('') + '</select>';
    e.innerHTML =
      '<p class="stats-syn-hint">明細1行ずつを、案件の条件（お客様・航路・モード・輸出入）と並べて振り返ります。条件を入れて絞り込むと、「どの仕入先から・いくらで買って・どのお客様に・いくらで売ったか」を確認できます。仕入・売の片方しか入っていない行は粗利率が「—」です。</p>' +
      '<div class="ldg-filter">' +
        inp('cust', 'お客様', 'ldgCust') + inp('route', '航路（港名）', 'ldgPort') + inp('nm', '作業・品名', 'ldgNm') + inp('sv', '仕入先（サブコン）', 'ldgSv') +
        sel('mode', [['', 'モード：すべて'], ...modes.map(m => [m, _MODE_LABEL[m] || m])]) +
        sel('dir', [['', '輸出入：すべて'], ['export', '輸出'], ['import', '輸入']]) +
        sel('status', [['all', '案件：すべて'], ['sent', '提示後のみ'], ['won', '受注のみ']]) +
        sel('sort', [['new', '新しい順'], ['mhigh', '粗利率が高い順'], ['mlow', '粗利率が低い順']]) +
        '<button class="stats-sort-btn" onclick="statsLedgerClear()">条件をクリア</button>' +
      '</div>' +
      dl('ldgCust', uniq(r => r.customer)) + dl('ldgSv', uniq(r => r.sv)) + dl('ldgNm', uniq(r => r.nm)) + dl('ldgPort', ports) +
      '<div id="ldgResult"></div>';
    _renderLedgerResult();
  }

  function _renderLedgerResult() {
    const box = document.getElementById('ldgResult');
    if (!box) return;
    const rows = _ledgerFiltered();
    if (!rows.length) { box.innerHTML = '<p class="stats-empty">条件に合う明細がありません。条件をゆるめてください。</p>'; return; }
    const caseCount = new Set(rows.map(r => r.caseId || r.caseName)).size;

    // 仕入先別のまとめ（同じ仕入先・単位・通貨ごと）。「いくらで買えたか」の相場感を見るための集計。
    const sm = new Map();
    rows.forEach(r => {
      if (!r.sv || r.pp == null) return;
      const k = r.sv + '\x00' + r.un + '\x00' + r.pc;
      if (!sm.has(k)) sm.set(k, { sv: r.sv, un: r.un, pc: r.pc, n: 0, min: Infinity, max: -Infinity, lastTs: -1, last: null, lastBp: null, lastBc: 'JPY', cost: 0, bill: 0 });
      const g = sm.get(k);
      g.n++; g.min = Math.min(g.min, r.pp); g.max = Math.max(g.max, r.pp);
      if (r.ts >= g.lastTs) { g.lastTs = r.ts; g.last = r.pp; g.lastBp = r.bp; g.lastBc = r.bc; }
      if (r.costJ != null) { g.cost += r.costJ; g.bill += r.billJ; }
    });
    const smList = [...sm.values()].sort((a, b) => b.n - a.n).slice(0, 8);
    let h = `<p class="stats-syn-hint"><b>${rows.length}</b> 明細（${caseCount} 案件）` +
            ` <button class="stats-sort-btn" onclick="statsLedgerToPattern()" title="この絞り込み結果を、同じ仕入先・品名ごとにまとめて明細プリセットとして登録します">📦 この条件の明細をパターンに登録</button></p>`;
    if (smList.length) {
      h += '<table class="stats-table ldg-sum"><thead><tr><th>仕入先（同じ単位・通貨ごと）</th><th class="stats-num-col">件数</th><th>仕入単価（最安〜最高）</th><th>直近の仕入</th><th>直近の売</th><th class="stats-num-col">平均粗利率</th></tr></thead><tbody>' +
        smList.map(g => {
          const m = (window.SharedCalc && g.bill > 0) ? SharedCalc.grossMarginPct(g.bill, g.cost) : null;
          const u = g.un ? ' /' + _esc(g.un) : '';
          return `<tr><td class="stats-val">${_usageSpan('sv', g.sv)}</td><td class="stats-num-col">${g.n}</td>` +
                 `<td>${_fmtMoney(g.min, g.pc)}${g.max !== g.min ? ' 〜 ' + _fmtMoney(g.max, g.pc) : ''}${u}</td>` +
                 `<td>${_fmtMoney(g.last, g.pc)}${u}</td><td>${_fmtMoney(g.lastBp, g.lastBc)}${g.lastBp != null ? u : ''}</td>` +
                 `<td class="stats-num-col ${m == null ? '' : (m >= 0 ? 'sd-margin-pos' : 'sd-margin-neg')}">${m == null ? '—' : m.toFixed(1) + '%'}</td></tr>`;
        }).join('') + '</tbody></table>';
    }

    const lim = _limitOf('statsPane-ledger');
    const fmtDate = ts => ts ? new Date(ts).toLocaleDateString('ja-JP', { year: '2-digit', month: '2-digit', day: '2-digit' }) : '—';
    h += '<div class="ldg-scroll"><table class="stats-table ldg-table"><thead><tr>' +
         '<th>日付</th><th>お客様</th><th>航路</th><th>作業・品名</th><th>仕入先</th><th class="stats-num-col">数量</th><th>仕入単価</th><th>売単価</th><th class="stats-num-col">粗利率</th><th>案件</th>' +
         '</tr></thead><tbody>' +
      rows.slice(0, lim).map(r => {
        const u = r.un ? ' /' + _esc(r.un) : '';
        const route = [r.pol, r.pod].filter(Boolean).join(' → ') || '—';
        const modeTag = r.mode ? `<small class="ldg-sub">${_esc(_MODE_LABEL[r.mode] || r.mode)}${r.dir ? '・' + (_DIR_LABEL[r.dir] || r.dir) : ''}</small>` : '';
        const mCls = r.margin == null ? '' : (r.margin >= 0 ? 'sd-margin-pos' : 'sd-margin-neg');
        const link = r.caseId
          ? `<a href="#" class="ldg-link" onclick="cloudPreviewPreset('${_ea(String(r.caseId))}');return false" title="案件の中身をプレビュー">${_esc(r.caseName)}</a>`
          : `<span class="ldg-sub">${_esc(r.caseName)}（ローカル）</span>`;
        return `<tr><td>${fmtDate(r.ts)}</td>` +
               `<td class="stats-val">${_usageSpan('customer', r.customer) || '—'}</td>` +
               `<td>${_esc(route)}${modeTag ? '<br>' + modeTag : ''}</td>` +
               `<td class="stats-val">${r.cat ? `<small class="ldg-sub">${_esc(r.cat)}</small><br>` : ''}${_usageSpan('nm', r.nm) || '—'}</td>` +
               `<td class="stats-val">${_usageSpan('sv', r.sv) || '—'}</td>` +
               `<td class="stats-num-col">${r.bq != null ? r.bq : '—'}${u}</td>` +
               `<td>${_fmtMoney(r.pp, r.pc)}${r.pp != null ? u : ''}</td>` +
               `<td>${_fmtMoney(r.bp, r.bc)}${r.bp != null ? u : ''}</td>` +
               `<td class="stats-num-col ${mCls}">${r.margin == null ? '—' : r.margin.toFixed(1) + '%'}</td>` +
               `<td>${link}<br><small class="ldg-sub">${_esc(r.status || '')}${r.creator ? '・' + _esc(r.creator) : ''}</small></td></tr>`;
      }).join('') + '</tbody></table></div>' + _moreHtml('statsPane-ledger', rows.length);
    box.innerHTML = h;
  }


  // ----- 台帳 → 明細プリセット（パターン）登録 -----
  // 絞り込み結果を「同じ作業・仕入先・単位・通貨」ごとに1行へまとめた1セットとして、
  // 既存の明細プリセット（row_patterns。諸チャージタブ／見積の「保存パターン」と共通）へ登録する。
  let _pat = null;   // { groups:[{key,...,items:[entries]}], basis:'last'|'avg', chk:Set }
  const _PAT_MAX = 100;

  function _patPrice(g, field, ccyField) {
    const vals = g.items.filter(r => r[field] != null);
    if (!vals.length) return '';
    if (_pat.basis === 'avg') {
      const v = vals.reduce((a, r) => a + r[field], 0) / vals.length;
      return String(Math.round(v * 100) / 100);
    }
    const last = vals.reduce((a, r) => (r.ts >= a.ts ? r : a), vals[0]);
    return String(last[field]);
  }
  function _patQty(g) {
    const cnt = new Map();
    g.items.forEach(r => { if (r.bq != null) cnt.set(r.bq, (cnt.get(r.bq) || 0) + 1); });
    let best = '', bc = 0;
    cnt.forEach((n, q) => { if (n > bc) { bc = n; best = String(q); } });
    return best;
  }

  window.statsLedgerToPattern = function () {
    const rows = _ledgerFiltered();
    if (!rows.length) return;
    const map = new Map();
    rows.forEach(r => {
      const k = [r.cat, r.nm, r.sv, r.un, r.pc, r.bc].join('\x00');
      if (!map.has(k)) map.set(k, { key: k, cat: r.cat, nm: r.nm, sv: r.sv, un: r.un, pc: r.pc, bc: r.bc, items: [] });
      map.get(k).items.push(r);
    });
    const groups = [...map.values()].sort((a, b) => b.items.length - a.items.length);
    if (groups.length > _PAT_MAX) {
      if (typeof window.quoteShowToast === 'function') window.quoteShowToast(`作業・仕入先の組み合わせが ${groups.length} 種類あります。${_PAT_MAX} 種類以内になるよう、条件を絞ってください`, 'warn', 5000);
      return;
    }
    _pat = { groups, basis: 'last', chk: new Set(groups.map(g => g.key)) };
    // 既定の大分類・タグ・名前を、いまの絞り込み条件から用意する
    const f = _ledgerF;
    const dirs = rows.reduce((m, r) => { if (r.dir) m[r.dir] = (m[r.dir] || 0) + 1; return m; }, {});
    const dir = f.dir || (Object.keys(dirs).length === 1 ? Object.keys(dirs)[0] : '');
    const tags = [f.mode ? (_MODE_LABEL[f.mode] || f.mode) : '', f.route, f.cust].map(v => String(v || '').trim()).filter(Boolean);
    const name = [f.cust, f.route, f.nm || f.sv].map(v => String(v || '').trim()).filter(Boolean).join(' ') || '';
    const cond = [f.cust && 'お客様:' + f.cust, f.route && '航路:' + f.route, f.nm && '品名:' + f.nm, f.sv && '仕入先:' + f.sv,
                  f.mode && 'モード:' + (_MODE_LABEL[f.mode] || f.mode), f.status === 'sent' ? '提示後のみ' : f.status === 'won' ? '受注のみ' : '']
                 .filter(Boolean).join(' / ');
    const caseCount = new Set(rows.map(r => r.caseId || r.caseName)).size;
    const note = `明細台帳から登録（${rows.length}明細・${caseCount}案件${cond ? '／条件: ' + cond : ''}）`;

    document.getElementById('ldgPatOverlay')?.remove();
    const ov = document.createElement('div');
    ov.id = 'ldgPatOverlay'; ov.className = 'ldg-pat-overlay';
    ov.innerHTML =
      '<div class="ldg-pat-dialog" role="dialog" aria-modal="true">' +
        '<h3 class="ldg-pat-title">📦 明細プリセットに登録</h3>' +
        '<p class="stats-syn-hint">絞り込んだ明細を、同じ作業・仕入先・単位・通貨ごとに1行へまとめた1セットとして登録します。登録後は、見積の「行を挿入」→「保存パターン」、または「諸チャージ」タブの明細プリセットで使えます（細かい調整もそちらで編集できます）。</p>' +
        '<div class="ldg-pat-form">' +
          `<label>パターン名<input id="ldgPatName" class="ldg-in" type="text" value="${_eav(name)}" placeholder="例）〇〇商事 YOKOHAMA LOS ANGELES 輸出"></label>` +
          `<label>メモ<input id="ldgPatNote" class="ldg-in" type="text" value="${_eav(note)}"></label>` +
          '<label>大分類<select id="ldgPatDir" class="ldg-in">' +
            [['', '共通'], ['export', '輸出'], ['import', '輸入']].map(([v, l]) => `<option value="${v}"${dir === v ? ' selected' : ''}>${l}</option>`).join('') + '</select></label>' +
          `<label>タグ（カンマ区切り）<input id="ldgPatTags" class="ldg-in" type="text" value="${_eav(tags.join(', '))}" placeholder="例）海上 FCL, YOKOHAMA"></label>` +
          '<label>単価の採り方<select id="ldgPatBasis" class="ldg-in" onchange="statsPatBasis(this.value)"><option value="last">直近の単価</option><option value="avg">平均</option></select></label>' +
        '</div>' +
        '<div class="ldg-scroll"><table class="stats-table ldg-pat-table"><thead><tr>' +
          '<th><input type="checkbox" checked onchange="statsPatToggleAll(this.checked)" title="すべて選択／解除"></th>' +
          '<th>作業・品名</th><th>仕入先</th><th>数量</th><th>仕入単価</th><th>売単価</th><th class="stats-num-col">実績</th>' +
        '</tr></thead><tbody id="ldgPatBody"></tbody></table></div>' +
        '<div class="ldg-pat-actions"><span id="ldgPatCount" class="ldg-sub"></span>' +
          '<button class="stats-sort-btn" onclick="statsPatClose()">やめる</button>' +
          '<button class="btn-primary" onclick="statsPatSave()">登録する</button></div>' +
      '</div>';
    ov.addEventListener('mousedown', e => { if (e.target === ov) window.statsPatClose(); });
    document.body.appendChild(ov);
    _patRenderBody();
    document.getElementById('ldgPatName')?.focus();
  };

  function _patRenderBody() {
    const body = document.getElementById('ldgPatBody');
    if (!body || !_pat) return;
    body.innerHTML = _pat.groups.map((g, i) => {
      const u = g.un ? ' /' + _esc(g.un) : '';
      const pp = _patPrice(g, 'pp'), bp = _patPrice(g, 'bp');
      return `<tr><td><input type="checkbox" ${_pat.chk.has(g.key) ? 'checked' : ''} onchange="statsPatToggle(${i},this.checked)"></td>` +
             `<td class="stats-val">${g.cat ? `<small class="ldg-sub">${_esc(g.cat)}</small><br>` : ''}${_esc(g.nm || '—')}</td>` +
             `<td class="stats-val">${_esc(g.sv || '—')}</td>` +
             `<td>${_esc(_patQty(g) || '—')}${u}</td>` +
             `<td>${pp === '' ? '—' : _fmtMoney(Number(pp), g.pc) + u}</td>` +
             `<td>${bp === '' ? '—' : _fmtMoney(Number(bp), g.bc) + u}</td>` +
             `<td class="stats-num-col">${g.items.length}回</td></tr>`;
    }).join('');
    const n = _pat.chk.size;
    const cnt = document.getElementById('ldgPatCount');
    if (cnt) cnt.textContent = `${n} / ${_pat.groups.length} 行を登録`;
  }
  window.statsPatBasis = v => { if (_pat) { _pat.basis = v === 'avg' ? 'avg' : 'last'; _patRenderBody(); } };
  window.statsPatToggle = (i, on) => { if (!_pat) return; const k = _pat.groups[i].key; on ? _pat.chk.add(k) : _pat.chk.delete(k); _patRenderBody(); };
  window.statsPatToggleAll = on => { if (!_pat) return; _pat.chk = on ? new Set(_pat.groups.map(g => g.key)) : new Set(); _patRenderBody(); };
  window.statsPatClose = () => { document.getElementById('ldgPatOverlay')?.remove(); _pat = null; };

  window.statsPatSave = async function () {
    if (!_pat) return;
    const toast = (m, t) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'warn', 5000); else alert(m); };
    const name = (document.getElementById('ldgPatName')?.value || '').trim();
    const note = (document.getElementById('ldgPatNote')?.value || '').trim();
    const direction = document.getElementById('ldgPatDir')?.value || null;
    const tags = (document.getElementById('ldgPatTags')?.value || '').split(/[,、，]/).map(t => t.trim()).filter(Boolean);
    if (!name) { toast('パターン名を入力してください'); document.getElementById('ldgPatName')?.focus(); return; }
    const picked = _pat.groups.filter(g => _pat.chk.has(g.key));
    if (!picked.length) { toast('登録する行を1つ以上選んでください'); return; }
    const db = _c(), email = _me();
    if (!db || !email) { toast('明細プリセットの登録にはログインが必要です'); return; }
    const rows = picked.map(g => ({
      _type: 'data', cat: g.cat, name: g.nm, taxed: !!g.items[0].taxed, pq: _patQty(g), un: g.un,
      pc: g.pc, pp: _patPrice(g, 'pp'), bq: _patQty(g), bc: g.bc, bp: _patPrice(g, 'bp'), mk: '', note: '', sv: g.sv,
    }));
    const { data: exist } = await db.from('row_patterns').select('id').eq('name', name).limit(1);
    if (exist && exist.length) { toast('同名の明細プリセットが既にあります。別の名前にしてください'); document.getElementById('ldgPatName')?.focus(); return; }
    const base = { name, note, rows, created_by: email, updated_by: email };
    let { error } = await db.from('row_patterns').insert(Object.assign({ direction: direction || null, tags }, base));
    let fellBack = false;
    if (error && /direction|tags/.test(error.message || '')) {   // 追加SQL未適用でも登録は通す
      ({ error } = await db.from('row_patterns').insert(base));
      fellBack = !error;
    }
    if (error) { toast('登録に失敗しました：' + error.message); return; }
    window.statsPatClose();
    toast(fellBack ? `📦 「${name}」を登録しました（大分類/タグは追加SQL適用後に保存されます）` : `📦 明細プリセット「${name}」を登録しました（${rows.length}行）`, fellBack ? 'warn' : 'success');
  };

  // ===== 🎲 受注分析（粗利率の帯ごとの受注率／お客様別の歩留まり）=====
  // 目標値を持たない実績の分析。「どのくらいの粗利率で出すと受注できているか」「見積は多いのに
  // 受注が少ないお客様（当て馬の疑い）はどこか」を、自社の実績から見るための2つの表。
  // 受注率の定義は全画面共通（受注 ÷ 提示後の案件）。失注がほとんど記録されないため、
  // 「結果待ち」（提示済み等のまま受注・失注が付いていない案件）も別に数える。
  const _wr = { mode: '', dir: '', sort: 'count' };
  const _WR_BANDS = [
    { label: '0%未満（赤字）', min: -Infinity, max: 0 },
    { label: '0〜5%', min: 0, max: 5 },
    { label: '5〜8%', min: 5, max: 8 },
    { label: '8〜12%', min: 8, max: 12 },
    { label: '12〜15%', min: 12, max: 15 },
    { label: '15%以上', min: 15, max: Infinity },
  ];
  const _WR_MIN_N = 10;   // 帯の件数がこれ未満なら「参考（件数少）」

  // 案件の粗利率：仕入・売の両方が入った明細行を JPY 換算して合計（売上が無ければ null）
  function _caseMarginPct(rows) {
    let bill = 0, cost = 0, n = 0;
    (rows || []).forEach(r => {
      if (!r || r._type !== 'data' || !Array.isArray(r.cells)) return;
      const pr = _pairJ(r.cells);
      if (!pr.skip) { bill += pr.bill; cost += pr.cost; n++; }
    });
    return (n && bill > 0 && window.SharedCalc) ? SharedCalc.grossMarginPct(bill, cost) : null;
  }

  // 回答スピード（依頼受信 → 初回の提示）。受信日（＋任意の時刻）と、初回の提示日時（qf-first-presented。無い古い案件は提示履歴の最初の版の時刻）から。
  // 戻り値 {days: 暦日の差, mins: 受信時刻があれば分} か、計算できなければ null
  const _RESP_BUCKETS = [{ label: '当日中', min: 0, max: 0 }, { label: '翌日', min: 1, max: 1 }, { label: '2〜3日', min: 2, max: 3 }, { label: '4日以上', min: 4, max: Infinity }];
  function _firstPresentedOf(f) {
    if (f['qf-first-presented']) { const t = new Date(f['qf-first-presented']); if (!isNaN(t)) return t; }
    try {
      const v = JSON.parse(f['qf-versions'] || '[]');
      const ts = (Array.isArray(v) ? v : []).map(x => new Date(x && x.ts)).filter(d => !isNaN(d)).sort((a, b) => a - b);
      if (ts.length) return ts[0];
    } catch (e) { /* 履歴が読めなければ記録なし */ }
    return null;
  }
  // 旧フォーマットの見積書から取り込んだ見積（札「旧フォーマット取込」）は、受信日も提示日も見積書の発行日なので数えない
  function _isOldFmtFields(f) {
    try { const t = JSON.parse(f['qf-tags-data'] || '[]'); return Array.isArray(t) && t.some(x => /旧フォーマット取込/.test(String(x))); } catch (e) { return false; }
  }
  function _respOf(f) {
    if (_isOldFmtFields(f)) return null;
    const r = (f['qf-received'] || '').trim(); if (!r) return null;
    const t = (f['qf-recv-time'] || '').trim();
    const start = new Date(r + 'T' + (t || '00:00') + ':00'), end = _firstPresentedOf(f);
    if (isNaN(start) || !end) return null;
    const sd = new Date(start.getFullYear(), start.getMonth(), start.getDate()), ed = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    return { days: Math.max(0, Math.round((ed - sd) / 86400000)), mins: t ? Math.max(0, Math.round((end - start) / 60000)) : null };
  }
  const _respBucket = days => _RESP_BUCKETS.find(b => days >= b.min && days <= b.max);

  function _wrCases(source, lostMode, allTime) {
    const period = allTime ? 'all' : (document.getElementById('statsPeriod')?.value || 'all');
    const now = Date.now();
    const cutoff = { all: 0, month: now - 30 * 86400000, q3: now - 91 * 86400000, year: now - 365 * 86400000 }[period] || 0;
    const out = [];
    const add = (p, isCloud) => {
      const d = p.data || {}, f = d.fields || {};
      const tsRaw = isCloud ? p.updated_at : (p.ts || p.updatedAt);
      const ts = tsRaw ? new Date(tsRaw).getTime() : 0;
      if (cutoff && ts && ts < cutoff) return;
      const status = ((isCloud ? p.status : f['qf-status']) || '').trim();
      // 通常は受注率の分母になる「提示後」だけ。lostMode のときは失注・辞退（理由の内訳用）
      if (lostMode ? !(status === '失注' || status === '辞退') : !_isSent(status)) return;
      const fp = _firstPresentedOf(f);
      out.push({
        status, ts,
        id: isCloud ? p.id : null, src: isCloud ? 'cloud' : 'local',
        name: (p.name || '').trim() || (f['qf-ref'] || '').trim() || '（名称なし）',
        sentAt: fp ? fp.getTime() : 0,   // 初めて提示した日時（記録が無い古い案件は 0）
        reason: (f['qf-lost-reason'] || '').trim(),
        kind: (f['qf-inq-kind'] || '').trim(), channel: (f['qf-inq-channel'] || '').trim(), spec: (f['qf-inq-spec'] || '').trim(),
        customer: ((isCloud ? p.customer : f['qf-customer']) || '').trim(),
        mode: _caseModeStr(p, f, isCloud),
        dir: (f['cond-direction'] || '').trim(),
        margin: _caseMarginPct(d.rows),
        resp: _respOf(f),
      });
    };
    if (source !== 'cloud') _getLocalPresets().forEach(p => add(p, false));
    if (source !== 'local') (typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : []).forEach(p => add(p, true));
    return out;
  }

  // 見積入力画面の診断カード用：過去の提示後の案件から、お客様別・粗利率帯別の受注実績を返す（期間は全期間）。
  // 案件ごとの粗利率の計算が重いので、結果は 60 秒（または案件数が変わるまで）使い回す。
  let _diagCache = null;
  function _diagCases() {
    const rows = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
    const n = rows.length, now = Date.now();
    if (_diagCache && _diagCache.n === n && now - _diagCache.at < 60000) return _diagCache.cases;
    const cases = _wrCases('both', false, true);
    cases.forEach(c => { c.cn = c.customer ? _normalize(c.customer, 'customer') : ''; });
    _diagCache = { n, at: now, cases };
    return cases;
  }
  // opts: {customer, mode, dir, margin}  →  {total:{n,won}, customer:{n,won,avgWon,avgLost}|null, band:{label,n,won}|null}
  window.statsDiagHistory = function (opts) {
    opts = opts || {};
    let cases = _diagCases();
    if (opts.mode) cases = cases.filter(c => !c.mode || _modeHas(c.mode, opts.mode));
    if (opts.dir) cases = cases.filter(c => !c.dir || c.dir === opts.dir);
    const won = list => list.filter(c => c.status === '受注').length;
    const avg = list => { const v = list.filter(c => c.margin != null).map(c => c.margin); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const out = { total: { n: cases.length, won: won(cases) }, customer: null, band: null };
    const cn = opts.customer ? _normalize(opts.customer, 'customer') : '';
    if (cn) {
      const mine = cases.filter(c => c.cn === cn);
      if (mine.length) out.customer = { n: mine.length, won: won(mine), avgWon: avg(mine.filter(c => c.status === '受注')), avgLost: avg(mine.filter(c => c.status === '失注')) };
    }
    if (typeof opts.margin === 'number' && isFinite(opts.margin)) {
      const b = _WR_BANDS.find(x => opts.margin >= x.min && opts.margin < x.max);
      if (b) { const inB = cases.filter(c => c.margin != null && c.margin >= b.min && c.margin < b.max); out.band = { label: b.label, n: inB.length, won: won(inB) }; }
    }
    // 回答スピード別（依頼受信 → 初回の提示）の受注実績
    out.resp = _RESP_BUCKETS.map(b => { const inB = cases.filter(c => c.resp && c.resp.days >= b.min && c.resp.days <= b.max); return { label: b.label, min: b.min, max: b.max, n: inB.length, won: won(inB) }; });
    out.winRate = _winRatePct;
    return out;
  };

  // ===== 🪪 お客様カード（js/customer-card.js）用：お客様 1 社の実績を全期間でまとめて返す（読み取りのみ） =====
  // 判定の基準は受注分析と同じ（受注率＝受注 ÷ 提示後・歩留まり注意＝提示 5 件以上で全体の半分未満）。
  // 名前は別名・表記ゆれ（nameCanon）と社名の正規化（_normalize）でそろえて照合する。
  let _profCache = null;
  window.statsCustomerProfile = function (name) {
    const raw = String(name || '').trim(); if (!raw) return null;
    const rowsAll = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
    const canonOf = v => typeof window.nameCanon === 'function' ? (window.nameCanon('customer', v) || v) : v;
    const canon = canonOf(raw);
    const ck = 'k:' + _normalize(canon, 'customer') + ':' + rowsAll.length;
    if (_profCache && _profCache.k === ck && Date.now() - _profCache.at < 30000) return _profCache.v;
    const keys = new Set([_normalize(raw, 'customer'), _normalize(canon, 'customer')]);
    const memo = new Map();
    const match = c => {
      if (!c) return false;
      if (memo.has(c)) return memo.get(c);
      const ok = keys.has(_normalize(c, 'customer')) || keys.has(_normalize(canonOf(c), 'customer'));
      memo.set(c, ok); return ok;
    };
    const all = [];
    const add = (p, isCloud) => {
      const d = p.data || {}, f = d.fields || {};
      const cust = ((isCloud ? p.customer : f['qf-customer']) || f['qf-customer'] || '').trim();
      if (!match(cust)) return;
      const tsRaw = isCloud ? p.updated_at : (p.ts || p.updatedAt);
      const fp = _firstPresentedOf(f);
      const rows = Array.isArray(d.rows) ? d.rows : [];
      all.push({
        id: isCloud ? p.id : null, status: ((isCloud ? p.status : f['qf-status']) || '').trim() || '下書き中',
        ts: tsRaw ? new Date(tsRaw).getTime() : 0, sentAt: fp ? fp.getTime() : 0,
        name: (p.name || '').trim() || (f['qf-ref'] || '').trim() || '（名称なし）', ref: (f['qf-ref'] || '').trim(),
        person: ((isCloud ? p.person : '') || f['qf-person'] || '').trim(),
        margin: _caseMarginPct(rows), resp: _respOf(f), reason: (f['qf-lost-reason'] || '').trim(),
        kind: (f['qf-inq-kind'] || '').trim(), channel: (f['qf-inq-channel'] || '').trim(), spec: (f['qf-inq-spec'] || '').trim(),
        mode: _caseModeStr(p, f, isCloud),
        pol: String((isCloud && p.pol) || f.z2Pol || '').split(',')[0].trim(), pod: String((isCloud && p.pod) || f.z2Pod || '').split(',')[0].trim(),
        // 営業資料（js/sales-kit.js）用：品名・輸出入の向き・依頼を受けた日
        cargo: String(f['cond-cargo'] || '').trim(), dir: String(f['cond-direction'] || '').trim(), received: String(f['qf-received'] || '').trim(),
        rows,
      });
    };
    _getLocalPresets().forEach(p => add(p, false));
    rowsAll.forEach(p => add(p, true));

    const tally = (list, fn) => { const m = new Map(); list.forEach(x => { const v = fn(x); if (v) m.set(v, (m.get(v) || 0) + 1); }); return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([label, n]) => ({ label, n })); };
    const avg = list => { const v = list.filter(c => c.margin != null).map(c => c.margin); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const median = arr => { if (!arr.length) return null; const s = arr.slice().sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const sent = all.filter(c => _isSent(c.status));
    const st = _wrStat(sent);
    const overallCases = _diagCases();
    const ov = _wrStat(overallCases);
    const overall = _winRatePct(ov.won, ov.n), rate = _winRatePct(st.won, st.n);
    const half = overall != null ? overall / 2 : null;
    const watch = half != null && st.n >= 5 && rate != null && rate < half;
    const ci = _wilson(st.won, st.n);
    const now = Date.now();
    const pendList = sent.filter(c => c.status !== '受注' && c.status !== '失注');
    const stale = pendList.filter(c => { const t = c.sentAt || c.ts; return t && now - t > _WR_STALE_DAYS * 86400000; });
    const resp = sent.filter(c => c.resp).map(c => c.resp.days), ovResp = overallCases.filter(c => c.resp).map(c => c.resp.days);
    // よく出る品目：案件数の多い順（粗利率は仕入・売の両方が入った行だけ JPY 換算で合計）
    const items = new Map();
    all.forEach(c => {
      const seen = new Set();
      c.rows.forEach(r => {
        if (!r || r._type !== 'data' || !Array.isArray(r.cells)) return;
        const nm = String(r.cells[CI.nm] || '').replace(/^\*+/, '').trim(); if (!nm) return;
        const key = _normalize(nm, 'nm');
        if (!items.has(key)) items.set(key, { labels: {}, cases: 0, won: 0, bill: 0, cost: 0 });
        const g = items.get(key);
        g.labels[nm] = (g.labels[nm] || 0) + 1;
        if (!seen.has(key)) { seen.add(key); g.cases++; if (c.status === '受注') g.won++; }
        const pr = _pairJ(r.cells); if (!pr.skip) { g.bill += pr.bill; g.cost += pr.cost; }
      });
    });
    const itemList = [...items.values()].map(g => ({
      label: Object.keys(g.labels).sort((a, b) => g.labels[b] - g.labels[a])[0], cases: g.cases, won: g.won,
      margin: g.bill > 0 && window.SharedCalc ? SharedCalc.grossMarginPct(g.bill, g.cost) : null,
    })).sort((a, b) => b.cases - a.cases || a.label.localeCompare(b.label, 'ja')).slice(0, 6);
    const v = {
      name: canon, total: all.length,
      byStatus: tally(all, c => c.status),
      sent: st, rate, ci, overall, watch,
      why: watch ? `提示 ${st.n} 件中 受注 ${st.won} 件＝${rate}%。全体 ${overall}% の半分（${Math.round(half)}%）を下回る` : '',
      chance: !!(watch && ci && ci[1] >= overall),
      marginWon: avg(sent.filter(c => c.status === '受注')), marginLost: avg(sent.filter(c => c.status === '失注')), marginSent: avg(sent),
      overallMarginWon: avg(overallCases.filter(c => c.status === '受注')),
      resp: median(resp), respN: resp.length, overallResp: median(ovResp),
      stale: stale.length, staleDays: _WR_STALE_DAYS,
      lastSent: sent.reduce((m, c) => Math.max(m, c.sentAt || c.ts || 0), 0),
      lastWon: sent.filter(c => c.status === '受注').reduce((m, c) => Math.max(m, c.ts || 0), 0),
      kind: tally(all, c => c.kind), channel: tally(all, c => c.channel), spec: tally(all, c => c.spec),
      specKnown: all.filter(c => c.spec).length, priceOnly: all.filter(c => c.spec.indexOf('金額のみ') >= 0).length,
      lost: tally(all.filter(c => c.status === '失注' || c.status === '辞退'), c => c.reason || '（理由の記録なし）'),
      modes: tally(all, c => c.mode), routes: tally(all, c => c.pol && c.pod ? c.pol + ' → ' + c.pod : ''),
      persons: tally(all, c => c.person), items: itemList,
      recent: all.slice().sort((a, b) => b.ts - a.ts).slice(0, 8).map(c => ({ id: c.id, status: c.status, name: c.name, ref: c.ref, ts: c.ts, margin: c.margin })),
      cases: all,   // 案件 1 件ずつ（営業資料 js/sales-kit.js が使う。読み取りのみ）
    };
    _profCache = { k: ck, at: Date.now(), v };
    return v;
  };

  // 📈 傾向（js/stats-trend.js）に、受注分析と同じ「数字を押すと案件の一覧」と受注率の決まりを貸す
  window._statsTrendApi = {
    drill: (list, title) => _wrNum(list, 'all', title),
    drillReset: () => { _wrDrill = []; },
    isSent: s => _isSent(s),
    firstPresented: f => _firstPresentedOf(f),
    // 🤝 同業者の貸し借り（js/reciprocity.js）：明細 1 行の仕入・売を円に直す（受注分析・粗利率と同じ決まり）
    sv: c => (c[CI.sv] || '').trim(),
    costJ: c => { const pp = _num(c[CI.pp]); if (pp == null) return null; const q = _num(c[5]) > 0 ? _num(c[5]) : 1; const v = _toJ(minAmt(pp * q, c[CI.ppmin]), (c[CI.pc] || 'JPY').trim() || 'JPY'); return v != null && isFinite(v) ? v : null; },
    billJ: c => { const bp = _num(c[CI.bp]); if (bp == null) return null; const q = _num(c[CI.bq]) > 0 ? _num(c[CI.bq]) : 1; const v = _toJ(minAmt(bp * q, c[CI.bpmin]), (c[CI.bc] || 'JPY').trim() || 'JPY'); return v != null && isFinite(v) ? v : null; },
    pairJ: c => _pairJ(c),
  };

  window.statsWrSet = function (key, val) {
    _wr[key] = val; _listLimit = {};
    _renderWinRate();
  };

  // ---- 判定の根拠を見せるための道具 ----
  // 受注率の「確からしさ」：件数が少ないと偶然で大きく振れるため、95% の幅（Wilson の信頼区間）を添える
  function _wilson(k, n) {
    if (!n) return null;
    const z = 1.96, p = k / n, d = 1 + z * z / n;
    const c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
    return [Math.max(0, Math.round((c - h) * 100)), Math.min(100, Math.round((c + h) * 100))];
  }
  // 2 つの受注率の差が「はっきりしている」か（95% の幅が重ならない）
  const _wrClear = (a, b) => { const x = _wilson(a.won, a.n), y = _wilson(b.won, b.n); return !!(x && y && (x[1] < y[0] || y[1] < x[0])); };
  const _WR_STALE_DAYS = 60;   // 提示からこれ以上たった「結果待ち」は、受注・失注の記録漏れの可能性が高い
  let _wrDrill = [];           // 表の数字を押したときに出す案件の一覧（描くたびに作り直す）
  const _wrStat = list => { const won = list.filter(c => c.status === '受注').length, lost = list.filter(c => c.status === '失注').length; return { n: list.length, won, lost, pend: list.length - won - lost }; };
  // 件数を押せるボタンにする（0 件は数字だけ）。kind：all／won／lost／pend
  function _wrNum(list, kind, title) {
    const pick = kind === 'won' ? list.filter(c => c.status === '受注') : kind === 'lost' ? list.filter(c => c.status === '失注')
      : kind === 'pend' ? list.filter(c => c.status !== '受注' && c.status !== '失注') : list;
    if (!pick.length) return '0';
    _wrDrill.push({ title, list: pick });
    return `<button type="button" class="wr-drill" onclick="statsWrDrill(${_wrDrill.length - 1}, event)" title="この ${pick.length} 件の案件を見る">${pick.length}</button>`;
  }
  // 受注率のセル：棒・率・95% の幅（件数が少ないほど幅が広い＝当てにならない）
  function _wrRateCell(won, n) {
    const r = _winRatePct(won, n), w = _wilson(won, n);
    const tip = w ? `受注 ${won} ÷ 提示後 ${n} 件 = ${r}%。件数から見た 95% の幅は ${w[0]}〜${w[1]}%（幅が広いほど偶然で振れやすい）` : '';
    return `<td class="stats-num-col" title="${_ea(tip)}"><div class="stats-bar-wrap"><div class="stats-bar" style="width:${r == null ? 0 : r}%"></div><span class="stats-bar-label">${r == null ? '—' : r + '%'}</span></div>` +
      (w ? `<div class="wr-ci">${w[0]}〜${w[1]}%</div>` : '') + '</td>';
  }
  const _wrDate = t => t ? new Date(t).toLocaleDateString('ja-JP', { year: '2-digit', month: '2-digit', day: '2-digit' }) : '—';

  // 数字を押したときの案件一覧（クラウドの案件は押すとプレビュー）
  window.statsWrDrill = function (i, ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const d = _wrDrill[i]; if (!d) return;
    _dismissUsagePop();
    const list = d.list.slice().sort((a, b) => (b.sentAt || b.ts) - (a.sentAt || a.ts));
    const pop = document.createElement('div');
    pop.className = 'stats-usage-pop wr-drill-pop';
    const items = list.slice(0, 200).map(c => {
      const meta = [
        c.status,
        c.customer ? '👤 ' + _esc(c.customer) : '',
        c.margin != null ? '粗利 ' + c.margin.toFixed(1) + '%' : '粗利 —',
        '提示 ' + _wrDate(c.sentAt || c.ts),
        c.resp ? '回答 ' + (c.resp.days === 0 ? '当日' : c.resp.days + '日') : '',
        c.reason ? '理由：' + _esc(c.reason) : '',
      ].filter(Boolean).join('・');
      const ok = c.src === 'cloud' && c.id != null;
      return `<div class="stats-usage-pop-item${ok ? ' is-clickable' : ''}"${ok ? ` onclick="cloudPreviewPreset('${_ea(String(c.id))}')"` : ''} title="${ok ? 'クリックでプレビュー' : 'このブラウザの保存（プレビュー非対応）'}">` +
        `<span class="stats-usage-pop-name">${_esc(c.name)}</span><span class="stats-usage-pop-meta">${meta}</span></div>`;
    }).join('');
    pop.innerHTML = `<div class="stats-usage-pop-head"><span>📂 ${_esc(d.title)}（${list.length}件）</span><button class="stats-usage-pop-close" onclick="statsHideUsage()">✕</button></div>` +
      `<div class="stats-usage-pop-list">${items}${list.length > 200 ? `<p class="stats-usage-pop-empty">ほか ${list.length - 200} 件</p>` : ''}</div>`;
    pop.style.position = 'fixed';
    document.body.appendChild(pop);
    const t = ev && (ev.currentTarget || ev.target);
    const r = t ? t.getBoundingClientRect() : { bottom: 60, left: 20 };
    pop.style.top = Math.max(8, Math.min(r.bottom + 6, window.innerHeight - pop.offsetHeight - 8)) + 'px';
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + 'px';
    _usagePop = pop;
    setTimeout(() => document.addEventListener('mousedown', _usagePopOutsideClick, true), 0);
  };

  // 表の 1 行（区分名・提示後・受注・失注・結果待ち・受注率）。件数が少ない行は薄く「参考」
  function _wrRow(label, list, ctx, extra) {
    const st = _wrStat(list), few = st.n > 0 && st.n < _WR_MIN_N;
    const t = ctx + '：' + label;
    return `<tr${few ? ' class="wr-few"' : ''}><td class="stats-val">${label}${few ? ' <small class="ldg-sub">（参考：件数少）</small>' : ''}${extra || ''}</td>` +
      `<td class="stats-num-col">${_wrNum(list, 'all', t + '・提示後')}</td><td class="stats-num-col">${_wrNum(list, 'won', t + '・受注')}</td>` +
      `<td class="stats-num-col">${_wrNum(list, 'lost', t + '・失注')}</td><td class="stats-num-col">${_wrNum(list, 'pend', t + '・結果待ち')}</td>${_wrRateCell(st.won, st.n)}</tr>`;
  }
  const _WR_HEAD = (first) => `<thead><tr><th>${first}</th><th class="stats-num-col">提示後</th><th class="stats-num-col">受注</th><th class="stats-num-col">失注</th><th class="stats-num-col">結果待ち</th><th class="stats-num-col">受注率<small class="wr-ci-h">（95%の幅）</small></th></tr></thead>`;

  function _renderWinRate() {
    const e = document.getElementById('statsPane-winrate');
    if (!e) return;
    _wrDrill = [];
    const source = document.getElementById('statsSource')?.value || 'both';
    const all = _wrCases(source);
    if (!all.length) {
      e.innerHTML = '<p class="stats-empty">提示後の案件がありません。<br><small>案件のステータスを「提示済み」以降にすると、ここに集計されます。</small></p>';
      return;
    }
    const modes = [...new Set(all.flatMap(c => _modeList(c.mode)))].sort();
    const cases = all.filter(c => (!_wr.mode || _modeHas(c.mode, _wr.mode)) && (!_wr.dir || c.dir === _wr.dir));
    const sel = (key, opts) => `<select class="ldg-in" style="flex:0 1 200px" onchange="statsWrSet('${key}',this.value)">` +
      opts.map(([v, l]) => `<option value="${_eav(v)}"${_wr[key] === v ? ' selected' : ''}>${_esc(l)}</option>`).join('') + '</select>';
    const tot = _wrStat(cases), overall = _winRatePct(tot.won, tot.n);
    let head = '<div class="ldg-filter">' +
      sel('mode', [['', 'モード：すべて'], ...modes.map(m => [m, _MODE_LABEL[m] || m])]) +
      sel('dir', [['', '輸出入：すべて'], ['export', '輸出'], ['import', '輸入']]) + '</div>' +
      `<p class="stats-syn-hint">${_WIN_RATE_NOTE}。提示後の案件だけが対象で、期間は上の「期間」に従います。表の<b>件数を押すと、その数字のもとになった案件の一覧</b>が出ます（クラウドの案件は押すとプレビュー）。受注率の下の小さな数字は、件数から見た<b>95% の幅</b>です（件数が少ないほど幅が広く、偶然で上下しやすい）。</p>`;
    let h = '';
    const findings = [];   // 📌 読み取れること（自動判定）：{lv, html}

    // --- A. 粗利率の帯ごとの受注率 ---
    const priced = cases.filter(c => c.margin != null);
    const noMargin = cases.filter(c => c.margin == null);
    const bands = _WR_BANDS.map(b => ({ b, list: priced.filter(c => c.margin >= b.min && c.margin < b.max) })).map(x => Object.assign(x, _wrStat(x.list)));
    const solid = bands.filter(x => x.n >= _WR_MIN_N);
    let best = null, worst = null;
    if (solid.length >= 2) {
      best = solid.reduce((a, x) => (x.won / x.n > a.won / a.n ? x : a));
      worst = solid.reduce((a, x) => (x.won / x.n < a.won / a.n ? x : a));
      if (best !== worst) {
        const clear = _wrClear(best, worst);
        findings.push({ lv: clear ? 'info' : 'hint', html: `粗利率 <b>${best.b.label}</b> の受注率がいちばん高く <b>${_winRatePct(best.won, best.n)}%</b>（${best.n} 件中 ${best.won} 件）、<b>${worst.b.label}</b> がいちばん低く <b>${_winRatePct(worst.won, worst.n)}%</b>（${worst.n} 件中 ${worst.won} 件）。` +
          (clear ? '件数から見ても差ははっきりしています。' : '<span class="wr-weak">ただし 95% の幅が重なっており、差は偶然の範囲かもしれません。</span>') + `<small class="wr-why">根拠：10 件以上ある帯どうしの比較（${solid.length} 帯）</small>` });
      }
    } else findings.push({ lv: 'hint', html: `粗利率の帯ごとの比較は、10 件以上ある帯が 2 つ以上になると判定します（いま ${solid.length} 帯）。` });
    h += `<h3 class="stats-kpi-section-title">粗利率の帯ごとの受注率</h3>` +
      `<p class="stats-syn-hint">提示後 ${tot.n} 件（全体の受注率 ${overall ?? '—'}%）のうち、粗利率が計算できる ${priced.length} 件を、案件全体の粗利率で帯に分けています` +
      (noMargin.length ? `（仕入・売の単価が揃わない ${_wrNum(noMargin, 'all', '粗利率を計算できない案件')} 件は除外）` : '') + '。粗利率は仕入・売の両方が入った明細をJPY換算した合計です。★ は件数のある帯でいちばん受注率が高い帯です。</p>';
    h += '<table class="stats-table">' + _WR_HEAD('粗利率の帯') + '<tbody>' +
      bands.map(x => _wrRow(x.b.label, x.list, '粗利率', x === best && best !== worst ? ' <span class="wr-star" title="10 件以上ある帯でいちばん受注率が高い">★</span>' : '')).join('') + '</tbody></table>';

    // --- B. お客様別の歩留まり ---
    const cmap = new Map();
    cases.forEach(c => {
      const raw = c.customer || '（未入力）';
      const key = _normalize(raw, 'customer');
      if (!cmap.has(key)) cmap.set(key, { labels: {}, list: [], last: 0, mSum: 0, mN: 0 });
      const g = cmap.get(key);
      g.labels[raw] = (g.labels[raw] || 0) + 1;
      g.list.push(c);
      if (c.ts > g.last) g.last = c.ts;
      if (c.margin != null) { g.mSum += c.margin; g.mN++; }
    });
    let list = [...cmap.values()].map(g => Object.assign(g, _wrStat(g.list), { label: Object.keys(g.labels).sort((a, b) => g.labels[b] - g.labels[a])[0] }));
    list.forEach(g => { g.rate = _winRatePct(g.won, g.n); });
    // 注意：提示が5件以上あるのに、全体の受注率の半分未満しか受注できていないお客様（当て馬・歩留まり不良の疑い）
    const half = overall != null ? overall / 2 : null;
    list.forEach(g => {
      g.watch = half != null && g.n >= 5 && g.rate != null && g.rate < half;
      // 根拠：判定に使った数字を文で残す（件数が少ないと偶然の可能性もあるので 95% の幅も添える）
      if (g.watch) { const w = _wilson(g.won, g.n); g.why = `提示 ${g.n} 件中 受注 ${g.won} 件＝${g.rate}%。全体 ${overall}% の半分（${Math.round(half)}%）を下回る` + (w && w[1] >= overall ? `（ただし 95% の幅 ${w[0]}〜${w[1]}% は全体の受注率にかかっており、偶然の可能性もあります）` : ''); }
    });
    const watched = list.filter(g => g.watch);
    if (watched.length) findings.push({ lv: 'warn', html: `<b>歩留まり注意のお客様 ${watched.length} 社</b>：${watched.slice(0, 3).map(g => _esc(g.label) + `（${g.n}件中${g.won}件）`).join('、')}${watched.length > 3 ? ' ほか' : ''}。<small class="wr-why">根拠：提示 5 件以上で、受注率が全体（${overall}%）の半分未満</small>` });
    if (_wr.sort === 'low') list = list.filter(g => g.n >= 3).sort((a, b) => (a.rate - b.rate) || (b.n - a.n));
    else list.sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'ja'));
    const sortBtn = (v, l) => `<button class="svp-by-btn${_wr.sort === v ? ' is-active' : ''}" onclick="statsWrSet('sort','${v}')">${l}</button>`;
    h += `<h3 class="stats-kpi-section-title">お客様別の歩留まり</h3>` +
      '<div class="svp-toolbar"><span class="svp-by-label">並び順</span>' + sortBtn('count', '提示数の多い順') + sortBtn('low', '受注率の低い順（3件以上）') + '</div>' +
      '<p class="stats-syn-hint">見積を多く出しているのに受注が少ないお客様を探します。「歩留まり注意」は、提示が5件以上あり、受注率が全体（' + (overall ?? '—') + '%）の半分未満のお客様です（当て馬・相見積もりの踏み台の可能性。新規かどうか・要件の具体性とあわせて判断してください）。判定の根拠は名前の下に出します。</p>';
    h += '<table class="stats-table"><thead><tr><th>お客様</th><th class="stats-num-col">提示後</th><th class="stats-num-col">受注</th><th class="stats-num-col">失注</th><th class="stats-num-col">結果待ち</th><th class="stats-num-col">受注率<small class="wr-ci-h">（95%の幅）</small></th><th class="stats-num-col">平均粗利率</th><th>最後の提示</th></tr></thead><tbody>';
    const lim = _limitOf('statsPane-winrate');
    list.slice(0, lim).forEach(g => {
      const m = g.mN ? g.mSum / g.mN : null, t = 'お客様：' + g.label;
      h += `<tr><td class="stats-val">${_usageSpan('customer', g.label)}${g.label !== '（未入力）' && typeof window.customerCardBtnHtml === 'function' ? ' ' + window.customerCardBtnHtml(g.label, 'wr-card-btn') : ''}${g.watch ? ` <span class="stats-variant-badge wr-watch" title="${_ea(g.why)}">⚠ 歩留まり注意</span><div class="wr-why">根拠：${_esc(g.why)}</div>` : ''}</td>` +
        `<td class="stats-num-col">${_wrNum(g.list, 'all', t + '・提示後')}</td><td class="stats-num-col">${_wrNum(g.list, 'won', t + '・受注')}</td><td class="stats-num-col">${_wrNum(g.list, 'lost', t + '・失注')}</td>` +
        `<td class="stats-num-col">${_wrNum(g.list, 'pend', t + '・結果待ち')}</td>${_wrRateCell(g.won, g.n)}` +
        `<td class="stats-num-col">${m == null ? '—' : m.toFixed(1) + '%'}</td><td>${_wrDate(g.last)}</td></tr>`;
    });
    h += '</tbody></table>' + _moreHtml('statsPane-winrate', list.length);

    // --- C. 引き合いの経路別の受注率（案件の「引き合いの経路」欄。未記入は「未記入」） ---
    const inqTable = (title, key, choices) => {
      if (!cases.some(c => c[key])) return '';
      const labels = [...choices, ...[...new Set(cases.map(c => c[key]).filter(v => v && !choices.includes(v)))]];
      return `<h4 class="stats-kpi-section-title" style="font-size:var(--fs-13)">${title}</h4><table class="stats-table">` + _WR_HEAD('区分') + '<tbody>' +
        labels.map(l => _wrRow(_esc(l), cases.filter(c => c[key] === l), title)).join('') + _wrRow('未記入', cases.filter(c => !c[key]), title) + '</tbody></table>';
    };
    const inq = window.QF_INQ || { kind: [], channel: [], spec: [] };
    const inqHtml = inqTable('新規／既存', 'kind', inq.kind) + inqTable('依頼の受け方', 'channel', inq.channel) + inqTable('要件の具体性', 'spec', inq.spec);
    h += '<h3 class="stats-kpi-section-title">引き合いの経路別の受注率</h3>' +
      (inqHtml ? '<p class="stats-syn-hint">案件の「引き合いの経路」欄（見積入力の「その他」内）の記録を集計します。当て馬になりやすい条件（金額のみの問い合わせ・新規・メール一括など）で受注率が低いかを見ます。</p>' + inqHtml
               : '<p class="stats-empty">まだ記録がありません。<br><small>見積入力の「その他」にある「引き合いの経路」（新規／既存・依頼の受け方・要件の具体性）を入れると、ここに集計されます。</small></p>');
    // 「金額のみの問い合わせ」とそれ以外の差（記録が十分あるとき）
    const priceOnly = cases.filter(c => c.spec && c.spec.indexOf('金額のみ') >= 0), specOther = cases.filter(c => c.spec && c.spec.indexOf('金額のみ') < 0);
    if (priceOnly.length >= _WR_MIN_N && specOther.length >= _WR_MIN_N) {
      const a = _wrStat(priceOnly), b = _wrStat(specOther), clear = _wrClear(a, b);
      findings.push({ lv: a.won / a.n < b.won / b.n && clear ? 'warn' : 'hint', html: `「金額のみの問い合わせ」の受注率は <b>${_winRatePct(a.won, a.n)}%</b>（${a.n} 件）、要件が具体的な依頼は <b>${_winRatePct(b.won, b.n)}%</b>（${b.n} 件）。` + (clear ? '差ははっきりしています。' : '<span class="wr-weak">差は偶然の範囲かもしれません。</span>') + '<small class="wr-why">根拠：引き合いの経路「要件の具体性」の記録（各 10 件以上）</small>' });
    }

    // --- C2. 回答スピード別の受注率（依頼受信 → 初回の提示までの日数） ---
    const respCases = cases.filter(c => c.resp);
    h += '<h3 class="stats-kpi-section-title">回答スピード別の受注率</h3>';
    if (!respCases.length) {
      h += '<p class="stats-empty">まだ記録がありません。<br><small>「依頼受信日」と、案件を「提示済み」にした日時（自動で記録）から、依頼から提示までの日数を集計します。</small></p>';
    } else {
      const sameDay = respCases.filter(c => c.resp.mins != null && c.resp.days === 0);
      h += `<p class="stats-syn-hint">依頼を受けてから初めて提示するまでの日数（暦日）ごとの受注率です。対象は、受信日と提示の記録がある ${respCases.length} 件（提示後 ${tot.n} 件のうち）。スピードが受注率に効いているかを見ます。` +
        (sameDay.length ? ` 受信時刻が入っている当日提示 ${sameDay.length} 件の所要時間は平均 ${Math.round(sameDay.reduce((a, c) => a + c.resp.mins, 0) / sameDay.length)} 分です。` : '') + '</p>' +
        '<table class="stats-table">' + _WR_HEAD('提示までの日数') + '<tbody>' +
        _RESP_BUCKETS.map(b => _wrRow(b.label, respCases.filter(c => c.resp.days >= b.min && c.resp.days <= b.max), '回答スピード')).join('') + '</tbody></table>';
      const fast = _wrStat(respCases.filter(c => c.resp.days <= 1)), slow = _wrStat(respCases.filter(c => c.resp.days >= 2));
      if (fast.n >= _WR_MIN_N && slow.n >= _WR_MIN_N) {
        const clear = _wrClear(fast, slow);
        findings.push({ lv: 'info', html: `翌日までに提示した見積の受注率は <b>${_winRatePct(fast.won, fast.n)}%</b>（${fast.n} 件）、2 日以上かかった見積は <b>${_winRatePct(slow.won, slow.n)}%</b>（${slow.n} 件）。` + (clear ? '差ははっきりしています。' : '<span class="wr-weak">差は偶然の範囲かもしれません。</span>') + '<small class="wr-why">根拠：依頼受信日と初回の提示日時の記録（各 10 件以上）</small>' });
      }
    }

    // --- 結果の記録漏れ：提示から長くたっても「結果待ち」のまま ---
    const nowT = Date.now();
    const stale = cases.filter(c => c.status !== '受注' && c.status !== '失注' && (c.sentAt || c.ts) && nowT - (c.sentAt || c.ts) > _WR_STALE_DAYS * 86400000);
    if (stale.length) findings.push({ lv: 'warn', html: `提示から ${_WR_STALE_DAYS} 日以上たっても「結果待ち」のままの案件が ${_wrNum(stale, 'all', '提示から' + _WR_STALE_DAYS + '日以上たった結果待ち')} 件あります。受注・失注を記録すると、受注率がより正確になります。<small class="wr-why">根拠：初めて提示した日（記録が無い古い案件は最終更新日）から数えた日数</small>` });

    // --- D. 失注・辞退の理由の内訳 ---
    const lostAll = _wrCases(source, true).filter(c => (!_wr.mode || _modeHas(c.mode, _wr.mode)) && (!_wr.dir || c.dir === _wr.dir));
    const reasons = window.QF_LOST_REASONS || [];
    const rmap = new Map();
    lostAll.forEach(c => { const k = c.reason || ''; if (!rmap.has(k)) rmap.set(k, []); rmap.get(k).push(c); });
    h += '<h3 class="stats-kpi-section-title">失注・辞退の理由</h3>';
    if (!lostAll.length) {
      h += '<p class="stats-empty">失注・辞退の案件がありません。</p>';
    } else {
      const recorded = lostAll.filter(c => c.reason).length;
      const order = [...reasons, ...[...rmap.keys()].filter(k => k && !reasons.includes(k))];
      const cnt = k => (rmap.get(k) || []).length;
      const maxN = Math.max(1, ...order.map(cnt));
      h += `<p class="stats-syn-hint">失注・辞退 ${lostAll.length} 件のうち、理由が記録されているのは ${recorded} 件です。ダッシュボードで失注・辞退にしたときや、見積入力の「その他」で理由を記録できます。</p>` +
        '<table class="stats-table"><thead><tr><th>理由</th><th class="stats-num-col">件数</th></tr></thead><tbody>' +
        order.map(k => `<tr><td class="stats-val">${_esc(k)}</td><td class="stats-num-col"><div class="stats-bar-wrap"><div class="stats-bar" style="width:${Math.round(cnt(k) / maxN * 100)}%"></div><span class="stats-bar-label">${cnt(k) ? _wrNum(rmap.get(k), 'all', '失注・辞退の理由：' + k) : 0}</span></div></td></tr>`).join('') +
        `<tr><td class="stats-val">未記録</td><td class="stats-num-col">${cnt('') ? _wrNum(rmap.get(''), 'all', '失注・辞退（理由が未記録）') : 0}</td></tr></tbody></table>`;
      const top = order.filter(k => cnt(k)).sort((a, b) => cnt(b) - cnt(a))[0];
      if (recorded >= 5 && top) findings.push({ lv: 'info', html: `記録された失注・辞退の理由でいちばん多いのは「<b>${_esc(top)}</b>」（${recorded} 件中 ${cnt(top)} 件）。<small class="wr-why">根拠：理由が記録された失注・辞退（5 件以上）</small>` });
    }

    // --- 📌 読み取れること（自動判定・根拠つき）を表の前に置く ---
    const DOT = { warn: '🟠', info: '🔵', hint: '⚪' };
    const sum = findings.length
      ? '<div class="wr-findings"><div class="wr-findings-title">📌 読み取れること（自動判定・根拠つき）</div><ul>' +
        findings.map(f => `<li class="wr-f-${f.lv}"><span class="wr-f-dot">${DOT[f.lv]}</span><span>${f.html}</span></li>`).join('') +
        '</ul><p class="wr-findings-note">固定のルール（各 10 件以上で比較・95% の幅が重ならなければ「はっきりした差」）で判定しています。数字を押すと、もとになった案件を確認できます。</p></div>'
      : '';
    e.innerHTML = head + sum + h;
  }

  function _renderUn() {
    const e = document.getElementById('statsPane-un');
    if (!e || !_data) return;
    const rawGroups = _data.unGroups || [];
    if (!rawGroups.length) { e.innerHTML = '<p class="stats-empty">データなし</p>'; return; }

    const uaGroups    = typeof window.uaGetGroups === 'function' ? window.uaGetGroups() : [];
    const canonicalSet = new Set(uaGroups.map(g => g.canonical));
    const aliasToCanon = {};
    const canonToAliases = {};
    uaGroups.forEach(g => {
      canonToAliases[g.canonical] = g.aliases || [];
      (g.aliases || []).forEach(a => { aliasToCanon[a] = g.canonical; });
    });

    // 各単位（表記ごと）の件数マップ
    const countMap = {};
    rawGroups.forEach(g => g.variants.forEach(v => { countMap[v.value] = (countMap[v.value] || 0) + v.count; }));

    // 表示リスト構築
    const displayList = [];
    uaGroups.forEach(g => {
      const ownCount   = countMap[g.canonical] || 0;
      const aliasCount = (g.aliases || []).reduce((s, a) => s + (countMap[a] || 0), 0);
      displayList.push({ type: 'canonical', canonical: g.canonical, ownCount, aliasCount, total: ownCount + aliasCount, aliases: g.aliases || [] });
    });
    // 代表・統合済みでない表記だけを未整理として並べる。正規化キーが同じ表記ゆれは
    // 隣り合う行にまとめ、先頭行に「表記ゆれ N種」バッジを付ける。
    const ungroupedGroups = [];
    rawGroups.forEach(g => {
      const rest = g.variants.filter(v => !canonicalSet.has(v.value) && !aliasToCanon[v.value]);
      if (rest.length) ungroupedGroups.push({ variants: rest, total: rest.reduce((s, v) => s + v.count, 0), fluct: g.variants.length > 1 });
    });
    ungroupedGroups.sort((a, b) => _statsSort === 'name'
      ? _cmpName(a.variants[0].value, b.variants[0].value)
      : b.total - a.total);
    const _unName = it => it.type === 'canonical' ? it.canonical : it.value;
    displayList.sort((a, b) => _statsSort === 'name' ? _cmpName(_unName(a), _unName(b)) : b.total - a.total);
    ungroupedGroups.forEach(g => g.variants.forEach((v, i) => {
      displayList.push({ type: 'ungrouped', value: v.value, total: v.count, fluct: g.fluct, fluctN: g.variants.length, first: i === 0 });
    }));

    // 「未整理のみ」フィルタ：代表（⭐）に統合済みの単位グループを隠し、
    // まだ代表未設定の単位（ungrouped）だけ表示する。「表記ゆれありのみ」は複数表記のある未整理単位だけ。
    let visList = displayList;
    if (_statsUnorganizedOnly) visList = visList.filter(it => it.type !== 'canonical');
    if (_statsFluctOnly)       visList = visList.filter(it => it.type === 'ungrouped' && it.fluct);

    if (!visList.length) {
      e.innerHTML = _sortToolbar() + (_statsFluctOnly
        ? '<p class="stats-empty">表記ゆれのある単位はありません。</p>'
        : '<p class="stats-empty">🎉 未整理の単位はありません。すべてマスター登録・別名の整理済みです。</p>');
      return;
    }

    const shownList = visList.slice(0, _limitOf('statsPane-un'));
    let h = _sortToolbar() +
      '<div class="ua-pane-hint">⭐ マスターに登録 → 正しい単位として登録　　→ 別名にする → マスターに紐付け（件数が合算されます）</div>' +
      '<table class="stats-table stats-un-table"><thead><tr>' +
      '<th>単位</th><th class="stats-num-col">件数</th><th>別名・略称</th><th>操作</th>' +
      '</tr></thead><tbody>';

    shownList.forEach(item => {
      if (item.type === 'canonical') {
        const chips = item.aliases.map(a =>
          `<span class="ua-alias-chip">${_usageSpan('un', a)}<span class="ua-chip-cnt"> ×${countMap[a] || 0}</span>` +
          `<button class="ua-chip-del" onclick="uaRemoveAlias('${_ea(a)}','${_ea(item.canonical)}')" title="別名から外す">✕</button></span>`
        ).join('');
        h += `<tr class="ua-canonical-row">` +
             `<td class="stats-val"><span class="ua-star">⭐</span>${_usageSpan('un', item.canonical)} ${_masterJumpBtn('un', item.canonical)}</td>` +
             `<td class="stats-num-col">${item.total}` +
             (item.aliasCount ? `<span class="ua-cnt-detail"> (${item.ownCount}+${item.aliasCount})</span>` : '') +
             `</td><td>${chips || '<span class="ua-no-alias">—</span>'}</td>` +
             `<td><button class="stats-syn-merge-canon" onclick="statsSynMergePicker('un','${_ea(item.canonical)}',this)" title="このマスターを別のマスターの別名にまとめる">他のマスターにまとめる</button>` +
             `<button class="ua-remove-canon" onclick="uaRemoveGroup('${_ea(item.canonical)}')" title="グループを解除">解除</button></td>` +
             `</tr>`;
      } else {
        const badge = (item.fluct && item.first)
          ? ` <span class="stats-variant-badge" title="読みが同じ表記が複数あります（${item.fluctN}種）。マスターを決めて別名にすると件数が合算されます">表記ゆれ ${item.fluctN}種</span>`
          : '';
        h += `<tr class="ua-ungrouped-row${item.fluct ? ' stats-has-variant' : ''}">` +
             `<td class="stats-val">${_usageSpan('un', item.value)}${badge}</td>` +
             `<td class="stats-num-col">${item.total}</td>` +
             `<td></td>` +
             `<td class="ua-ops">` +
             `<button class="ua-set-canon" onclick="uaSetCanonical('${_ea(item.value)}')" title="この単位をマスター（正しい名前）として登録">⭐ マスターに</button>` +
             `<button class="ua-merge-btn" onclick="uaShowMergePicker('${_ea(item.value)}',this)" title="この名前も、選んだマスターと同じものとして扱います（過去の案件の入力は書き換わりません）">→ 別名にする</button>` +
             `</td></tr>`;
      }
    });

    e.innerHTML = h + '</tbody></table>' + _moreHtml('statsPane-un', visList.length);
  }
  window.statsRefreshUnPane = _renderUn;

  // ===== チャージ詳細タブ =====

  async function _renderCharges() {
    const e = document.getElementById('statsPane-charges');
    if (!e) return;
    e.innerHTML = '<p class="stats-empty">💰 チャージ詳細を読み込み中…</p>';

    // _c() は stats.js 内の cloudGetClient フォールバック済みクライアントを使う
    // （subcon-insert の _user() に依存せず、ログイン状態を問わず取得可能）
    let subcons = [];
    const db = _c();
    if (db && typeof window.buildSubconData === 'function') {
      const { data } = await db.from('quote_presets')
        .select('id,name,customer,person,status,transport_mode,pol,pod,data,updated_at');
      subcons = window.buildSubconData(data || []);
    } else if (typeof window.getSubconData === 'function') {
      subcons = window.getSubconData();
    }
    // getSubconData が空 (モーダル未開封) の場合、ローカルプリセットから直接集計
    if (!subcons.length && typeof window.buildSubconData === 'function') {
      const localPresets = _getLocalPresets();
      if (localPresets.length) subcons = window.buildSubconData(localPresets);
    }

    if (!subcons.length) {
      e.innerHTML = '<p class="stats-empty">案件が保存されると自動で集計されます。<br><small>明細の「サブコン」欄に会社名を入れて案件を保存してください。</small></p>';
      return;
    }

    const _m = (n, cur) => {
      if (n == null) return '—';
      const c = (cur || 'JPY').trim() || 'JPY';
      return c === 'JPY' ? '¥' + Math.round(n).toLocaleString('ja-JP') : c + ' ' + n.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
    };
    const ROLE = { 'domestic':'国内作業','export-local':'輸出ローカル','ocean':'海上','air':'航空','surcharge':'サーチャージ','import-local':'輸入ローカル','overseas':'海外作業','customs-export':'通関(輸出)','customs-import':'通関(輸入)','insurance':'保険','other':'その他' };
    const CAT_CLASS = { 'domestic':'cat-domestic','export-local':'cat-export-local','ocean':'cat-ocean','air':'cat-air','surcharge':'cat-surcharge','import-local':'cat-import-local','overseas':'cat-overseas','customs-export':'cat-customs-export','customs-import':'cat-customs-import','insurance':'cat-insurance','other':'cat-other' };

    let h = '';
    subcons.forEach(sc => {
      // サーチャージを先頭に、以降は直近使用順
      const sortedItems = [...sc.items].sort((a, b) => {
        if (a.cat === 'surcharge' && b.cat !== 'surcharge') return -1;
        if (a.cat !== 'surcharge' && b.cat === 'surcharge') return 1;
        return b.lastUsed - a.lastUsed;
      });
      const rows = sortedItems.map(it => {
        const ppStr = it.pp != null ? _m(it.pp, it.pc) : '—';
        const bpNum = it.bp ? parseFloat(it.bp) : null;
        const bpStr = bpNum != null && isFinite(bpNum) ? _m(bpNum, it.bc || it.pc) : null;
        const avgStr = it.avgPp != null ? _m(it.avgPp, it.pc) : null;
        const priceCell = bpStr ? ppStr + ' → ' + bpStr : ppStr;
        const unit = it.un ? ' /' + _esc(it.un) : '';

        // 推移ミニタイムライン（前回と価格が変わったポイントのみ残す）
        let histHtml = '';
        if (it.history && it.history.length > 1) {
          const deduped = it.history.filter((h, i, arr) =>
            i === 0 || h.pp !== arr[i - 1].pp || h.bp !== arr[i - 1].bp || h.route !== arr[i - 1].route
          ).slice(-8);
          if (deduped.length > 1) {
            const pts = deduped.map(h => {
              const d = h.ts ? new Date(h.ts).toLocaleDateString('ja-JP', { year: '2-digit', month: '2-digit' }) : '?';
              const p = h.pp != null ? _m(h.pp, it.pc) : '—';
              const routeHtml = h.route ? `<span class="stats-hist-route">${_esc(h.route)}</span>` : '';
              return `<span class="stats-hist-pt"><span class="stats-hist-date">${_esc(d)}</span><b>${_esc(p)}</b>${routeHtml}</span>`;
            }).join('<span class="stats-hist-arr">›</span>');
            histHtml = `<details class="stats-hist-details"><summary>📈 推移 (${deduped.length})</summary><div class="stats-hist-trail">${pts}</div></details>`;
          }
        }
        const avgHtml = avgStr ? `<div class="stats-hist-avg">平均 ${_esc(avgStr)}</div>` : '';

        const ptHtml = it.pt ? `<span class="stats-pt-badge">${_esc(it.pt)}</span>` : '<span class="stats-empty-cell">—</span>';

        return `<tr>` +
               `<td><span class="rp-cat ${CAT_CLASS[it.cat]||'cat-other'}">${_esc(ROLE[it.cat]||it.cat||'—')}</span></td>` +
               `<td class="stats-val">${_esc(it.name)}</td>` +
               `<td>${ptHtml}</td>` +
               `<td class="stats-sv-price">${_esc(priceCell)}${_esc(unit)}${avgHtml}${histHtml}</td>` +
               `</tr>`;
      }).join('');
      const hasSurcharge = sc.items.some(it => it.cat === 'surcharge');
      h += `<details class="stats-sv-detail${hasSurcharge ? ' stats-sv-detail--surge' : ''}" ${hasSurcharge ? 'open' : ''}>` +
           `<summary><b>${_esc(sc.name)}</b>` +
           (hasSurcharge ? '<span class="stats-sv-surge-badge">⚡ サーチャージあり</span>' : '') +
           `<span class="stats-sv-detail-meta">使用 ${sc.uses}案件 · ${sc.items.length}項目</span></summary>` +
           `<table class="stats-table stats-sv-charge-table"><thead><tr>` +
           `<th>カテゴリ</th><th>品名</th><th>パターン</th><th>単価（仕入 → 売上）</th>` +
           `</tr></thead><tbody>${rows}</tbody></table>` +
           `</details>`;
    });
    e.innerHTML = '<div class="stats-sv-charges-wrap">' + h + '</div>';
  }

  // ===== お客様タブ =====
  const _stCls = st => ({ '下書き中':'draft','提出済み':'sent','提示済み':'sent','ヨコヨコ提示':'yoko','受注':'won','失注':'lost','辞退':'declined','保留':'hold' }[st] || 'draft');

  // ===== 📈 ダッシュボード（案件分析） =====

  // 案件（プリセット）1件を分析用に正規化。ローカル／クラウド両対応。
  function _num(v) { const n = parseFloat(String(v == null ? '' : v).replace(/[, ]/g, '')); return isFinite(n) ? n : null; }
  function _jpy(n)  { return '¥' + Math.round(n).toLocaleString('ja-JP'); }
  function _toJ(amount, cur) {
    const c = (cur || 'JPY').trim() || 'JPY';
    if (c === 'JPY') return amount;
    if (typeof toJPY !== 'function') return null;
    const v = toJPY(amount, c);
    return isFinite(v) ? v : null;
  }

  // 行配列（data.rows）から案件全体の仕入合計・売上合計（JPY換算）を算出。換算不能行は除外。
  function _caseFinancials(rows) {
    if (!Array.isArray(rows)) return null;
    let cost = 0, bill = 0, ok = false;
    rows.forEach(r => {
      if (!r || r._type !== 'data') return;
      const c  = Array.isArray(r.cells) ? r.cells : [];
      const pp = _num(c[10]), bp = _num(c[11]);
      const pq = _num(c[5]) > 0 ? _num(c[5]) : 1;
      const bq = _num(c[7]) > 0 ? _num(c[7]) : 1;
      const pc = c[8] || 'JPY', bc = c[9] || 'JPY';
      if (pp != null) { const cc = _toJ(minAmt(pp * pq, c[CI.ppmin]), pc); if (cc != null) { cost += cc; ok = true; } }
      if (bp != null) { const bb = _toJ(minAmt(bp * bq, c[CI.bpmin]), bc); if (bb != null) { bill += bb; ok = true; } }
    });
    return ok ? { cost, bill } : null;
  }

  // 案件の輸送モード（案＝パターンが複数あるときは全部の案を「／」でつないだもの＝constants.js quoteCaseConds）。
  // 絞り込みは _modeHas（どれかの案が当てはまれば当たり）、選択肢・件数は _modeList（1 つずつ）で読む
  function _caseModeStr(p, f, isCloud) {
    if (f && typeof window.quoteCaseConds === 'function' && (f['cond-mode'] || f['cond-packing-patterns'])) return window.quoteCaseConds(f).mode;
    return (((isCloud ? p && p.transport_mode : f && f['cond-mode'])) || '').trim();
  }
  function _modeList(s) { return typeof window.caseCondList === 'function' ? window.caseCondList(s) : (s ? [s] : []); }
  function _modeHas(s, v) { return !v || _modeList(s).includes(v); }

  // ローカル fields からの航路フォールバック（z2-routes-data）
  function _routeFromFields(f, key /* 'pol'|'pod'|'carrier' */) {
    const single = (f['z2Pol'] && key === 'pol') ? f['z2Pol']
                 : (f['z2Pod'] && key === 'pod') ? f['z2Pod']
                 : (f['z2Carrier'] && key === 'carrier') ? f['z2Carrier'] : '';
    if (single) return single.trim();
    try {
      const rts = JSON.parse(f['z2-routes-data'] || '[]');
      if (Array.isArray(rts) && rts.length) {
        return rts.map(r => r[key]).filter(Boolean).join(', ');
      }
    } catch (e) {}
    return '';
  }

  // 分析用の案件リストを構築（source: 'both'|'local'|'cloud'）
  function _caseList(source) {
    const cases = [];
    if (source !== 'cloud') {
      _getLocalPresets().forEach(p => {
        const f = (p.data || {}).fields || {};
        cases.push({
          name: p.name || '（名称なし）', src: 'local',
          status:   (f['qf-status']   || '').trim(),
          customer: (f['qf-customer'] || '').trim(),
          mode:     (f['cond-mode']   || '').trim(),
          pol:      _routeFromFields(f, 'pol'),
          pod:      _routeFromFields(f, 'pod'),
          carrier:  _routeFromFields(f, 'carrier'),
          ts:       p.ts || null,
          fin:      _caseFinancials((p.data || {}).rows),
        });
      });
    }
    if (source !== 'local') {
      const cloud = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
      cloud.forEach(p => {
        cases.push({
          name: p.name || '（名称なし）', src: 'cloud',
          status:   (p.status         || '').trim(),
          customer: (p.customer       || '').trim(),
          mode:     _caseModeStr(p, (p.data || {}).fields, true),
          pol:      (p.pol            || '').trim(),
          pod:      (p.pod            || '').trim(),
          carrier:  (p.carrier        || '').trim(),
          ts:       p.updated_at || null,
          fin:      _caseFinancials((p.data || {}).rows),
        });
      });
    }
    return cases;
  }

  const _MODE_LABEL = { 'sea-fcl':'海上 FCL', 'sea-lcl':'海上 LCL', 'fcl':'FCL', 'lcl':'LCL', 'air':'航空', 'sea':'海上', 'rail':'鉄道', 'truck':'トラック' };
  const _STATUS_ORDER = ['下書き中', '提出済み', '提示済み', 'ヨコヨコ提示', '受注', '失注', '辞退', '保留'];

  // 横棒ランキング HTML（[{label,count}] と最大値から生成）
  function _barRows(items, max, opt) {
    opt = opt || {};
    if (!items.length) return '<p class="stats-empty">データなし</p>';
    return '<div class="sd-bars">' + items.map(it => {
      const pct = max > 0 ? Math.max(2, Math.round(it.count / max * 100)) : 0;
      const cls = it.cls ? ' ' + it.cls : '';
      return `<div class="sd-bar-row">` +
             `<span class="sd-bar-label" title="${_eav(it.label)}">${_esc(it.label)}</span>` +
             `<span class="sd-bar-track"><span class="sd-bar-fill${cls}" style="width:${pct}%"></span></span>` +
             `<span class="sd-bar-val">${_esc(it.valText != null ? it.valText : String(it.count))}</span>` +
             `</div>`;
    }).join('') + '</div>';
  }

  function _kpi(value, label, cls) {
    return `<div class="sd-kpi${cls ? ' ' + cls : ''}"><div class="sd-kpi-val">${_esc(value)}</div><div class="sd-kpi-label">${_esc(label)}</div></div>`;
  }

  function _renderDashboard() {
    const e = document.getElementById('statsPane-dashboard');
    if (!e) return;
    const source = document.getElementById('statsSource')?.value || 'both';
    const cases  = _caseList(source);
    if (!cases.length) {
      e.innerHTML = '<p class="stats-empty">案件がありません。<br><small>見積を保存すると、ここに受注率・粗利・航路傾向が集計されます。</small></p>';
      return;
    }

    // --- A. 受注ステータス ---
    const stCount = {};
    cases.forEach(c => { const s = c.status || '（未設定）'; stCount[s] = (stCount[s] || 0) + 1; });
    const won  = stCount['受注'] || 0;
    const lost = stCount['失注'] || 0;
    const sentCnt  = cases.filter(c => _isSent(c.status)).length;
    const winRate  = _winRatePct(won, sentCnt);
    const stItems = Object.keys(stCount)
      .sort((a, b) => {
        const ia = _STATUS_ORDER.indexOf(a), ib = _STATUS_ORDER.indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      })
      .map(s => ({ label: s, count: stCount[s], cls: 'sd-bar--st-' + _stCls(s) }));
    const stMax = Math.max(...stItems.map(i => i.count));
    const sectionA =
      '<section class="sd-section"><h3 class="sd-h">📊 受注ステータス</h3>' +
      '<div class="sd-kpis">' +
        _kpi(cases.length, '総案件') +
        _kpi(won,  '受注', 'sd-kpi--won') +
        _kpi(lost, '失注', 'sd-kpi--lost') +
        _kpi(winRate == null ? '—' : winRate + '%', '受注率（提示後ベース）', 'sd-kpi--rate') +
      '</div>' + _barRows(stItems, stMax) + '</section>';

    // --- B. 金額・粗利 ---
    const finCases = cases.filter(c => c.fin);
    let totBill = 0, totCost = 0;
    finCases.forEach(c => { totBill += c.fin.bill; totCost += c.fin.cost; });
    const totMargin = (window.SharedCalc && totBill > 0) ? SharedCalc.grossMarginPct(totBill, totCost) : null;
    // お客様別集計
    const custMap = new Map();
    finCases.forEach(c => {
      const k = c.customer || '（未入力）';
      if (!custMap.has(k)) custMap.set(k, { customer: k, count: 0, bill: 0, cost: 0 });
      const g = custMap.get(k); g.count++; g.bill += c.fin.bill; g.cost += c.fin.cost;
    });
    const custRows = [...custMap.values()].sort((a, b) => b.bill - a.bill).slice(0, 15);
    let custTable;
    if (!finCases.length) {
      custTable = '<p class="stats-empty">単価が入力された案件がありません。<br><small>明細に仕入・売単価を入れて保存すると粗利が集計されます。</small></p>';
    } else {
      custTable = '<table class="stats-table sd-money-table"><thead><tr>' +
        '<th>お客様</th><th class="stats-num-col">件数</th><th class="stats-num-col">売上合計</th><th class="stats-num-col">粗利率</th>' +
        '</tr></thead><tbody>' +
        custRows.map(g => {
          const m = (window.SharedCalc && g.bill > 0) ? SharedCalc.grossMarginPct(g.bill, g.cost) : null;
          const mCls = m == null ? '' : (m >= 0 ? 'sd-margin-pos' : 'sd-margin-neg');
          return `<tr><td class="stats-val">${_esc(g.customer)}</td>` +
                 `<td class="stats-num-col">${g.count}</td>` +
                 `<td class="stats-num-col">${_jpy(g.bill)}</td>` +
                 `<td class="stats-num-col ${mCls}">${m == null ? '—' : m.toFixed(1) + '%'}</td></tr>`;
        }).join('') + '</tbody></table>';
    }
    const mTotCls = totMargin == null ? '' : (totMargin >= 0 ? 'sd-kpi--won' : 'sd-kpi--lost');
    const sectionB =
      '<section class="sd-section"><h3 class="sd-h">💴 金額・粗利 <small class="sd-note">JPY換算・単価入力ありの案件のみ</small></h3>' +
      '<div class="sd-kpis">' +
        _kpi(_jpy(totBill), '総売上') +
        _kpi(_jpy(totCost), '総仕入') +
        _kpi(totMargin == null ? '—' : totMargin.toFixed(1) + '%', '平均粗利率', mTotCls) +
      '</div>' + custTable + '</section>';

    // --- C. 月次推移 ---
    const monMap = new Map();
    cases.forEach(c => {
      if (!c.ts) return;
      const m = String(c.ts).slice(0, 7);   // YYYY-MM
      if (!/^\d{4}-\d{2}$/.test(m)) return;
      if (!monMap.has(m)) monMap.set(m, { month: m, total: 0, won: 0 });
      const g = monMap.get(m); g.total++; if (c.status === '受注') g.won++;
    });
    const months = [...monMap.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-12);
    const monMax = months.length ? Math.max(...months.map(m => m.total)) : 0;
    let monHtml;
    if (!months.length) {
      monHtml = '<p class="stats-empty">日付情報のある案件がありません。</p>';
    } else {
      monHtml = '<div class="sd-bars sd-bars--month">' + months.map(m => {
        const pct = monMax > 0 ? Math.max(2, Math.round(m.total / monMax * 100)) : 0;
        const wpct = m.total > 0 ? Math.round(m.won / m.total * 100) : 0;
        const label = m.month.slice(2).replace('-', '/');   // YY/MM
        return `<div class="sd-bar-row">` +
               `<span class="sd-bar-label">${_esc(label)}</span>` +
               `<span class="sd-bar-track"><span class="sd-bar-fill sd-bar--month" style="width:${pct}%">` +
               `<span class="sd-bar-won" style="width:${wpct}%"></span></span></span>` +
               `<span class="sd-bar-val">${m.total}件${m.won ? ' / 受注' + m.won : ''}</span>` +
               `</div>`;
      }).join('') + '</div>';
    }
    const sectionC =
      '<section class="sd-section"><h3 class="sd-h">📅 月次推移 <small class="sd-note">直近12ヶ月・濃色＝受注</small></h3>' + monHtml + '</section>';

    // --- D. 貨物・航路傾向 ---
    const freq = (arr) => {
      const m = new Map();
      arr.filter(Boolean).forEach(v => m.set(v, (m.get(v) || 0) + 1));
      return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count }));
    };
    const modeItems = freq(cases.flatMap(c => _modeList(c.mode)))   // 案が複数ある案件はそれぞれのモードに数える
      .map(i => ({ label: _MODE_LABEL[i.value] || i.value, count: i.count }));
    const routeItems = freq(cases.map(c => (c.pol || c.pod) ? `${c.pol || '?'} → ${c.pod || '?'}` : ''))
      .slice(0, 8).map(i => ({ label: i.value, count: i.count }));
    const carrierItems = freq(cases.map(c => c.carrier)).slice(0, 8)
      .map(i => ({ label: i.value, count: i.count }));
    const sectionD =
      '<section class="sd-section"><h3 class="sd-h">🚢 貨物・航路傾向</h3>' +
      '<div class="sd-trend-grid">' +
        `<div class="sd-trend-col"><h4 class="sd-h4">輸送モード</h4>${_barRows(modeItems, Math.max(...modeItems.map(i => i.count), 0))}</div>` +
        `<div class="sd-trend-col"><h4 class="sd-h4">航路 (POL→POD) 上位8</h4>${_barRows(routeItems, Math.max(...routeItems.map(i => i.count), 0))}</div>` +
        `<div class="sd-trend-col"><h4 class="sd-h4">キャリア 上位8</h4>${_barRows(carrierItems, Math.max(...carrierItems.map(i => i.count), 0))}</div>` +
      '</div></section>';

    e.innerHTML = '<div class="sd-wrap">' + sectionA + sectionB + sectionC + sectionD + '</div>';
  }
  window.statsRefreshDashboard = _renderDashboard;

  function _renderCustomer() {
    const e = document.getElementById('statsPane-customer');
    if (!e) return;
    const source = document.getElementById('statsSource')?.value || 'both';
    const metas = [];
    if (source !== 'cloud') {
      _getLocalPresets().forEach(p => {
        const f = (p.data || {}).fields || {};
        metas.push({
          customer: (f['qf-customer'] || '').trim(),
          person:   (f['qf-person']   || '').trim(),
          status:   (f['qf-status']   || '').trim(),
        });
      });
    }
    if (source !== 'local') {
      const cloud = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
      cloud.forEach(p => {
        metas.push({
          customer: (p.customer || '').trim(),
          person:   (p.person   || '').trim(),
          status:   (p.status   || '').trim(),
        });
      });
    }
    if (!metas.length) { e.innerHTML = '<p class="stats-empty">データなし</p>'; return; }

    const map = new Map();
    metas.forEach(m => {
      const key = m.customer || '';
      if (!map.has(key)) map.set(key, { customer: key, count: 0, persons: new Set(), statuses: [] });
      const g = map.get(key);
      g.count++;
      if (m.person) g.persons.add(m.person);
      if (m.status) g.statuses.push(m.status);
    });
    const groups = [...map.values()].sort((a, b) => b.count - a.count);

    // 表記ゆれグループ化（表記ゆれを検出）
    const custExcl = new Set(
      (typeof window.arGetExclusions === 'function' ? window.arGetExclusions() : [])
        .filter(e => e.field === 'customer').map(e => e.value)
    );
    const custNames = groups.map(g => g.customer).filter(Boolean);
    const custGroups = _groupSimilar(custNames, custExcl, 'customer');
    // 正規化キー → グループ先頭名のマップ（表記ゆれバッジ用）
    const normToCanon = new Map();
    custGroups.forEach(cg => {
      if (cg.variants.length > 1) cg.variants.forEach(v => normToCanon.set(_normalize(v.value, 'customer'), cg));
    });

    // 同義グループ状態（手動・⭐代表／統合）
    const synGroups  = typeof window.synGetGroups === 'function' ? window.synGetGroups('customer') : [];
    const synCanons  = new Set(synGroups.map(g => g.canonical));
    const synAliasOf = {};
    synGroups.forEach(g => (g.aliases || []).forEach(a => { synAliasOf[a] = g.canonical; }));
    const synCntMap = {};
    groups.forEach(g => { if (g.customer) synCntMap[g.customer] = g.count; });

    // 同義グループに取り込まれた顧客名・顧客名→集計のルックアップ
    const custByName = new Map();
    groups.forEach(g => { if (g.customer) custByName.set(g.customer, g); });
    const consumed = new Set();
    synGroups.forEach(g => { consumed.add(g.canonical); (g.aliases || []).forEach(a => consumed.add(a)); });
    const _stHtml = (statuses) => {
      const stMap = {};
      statuses.forEach(s => { stMap[s] = (stMap[s] || 0) + 1; });
      return Object.entries(stMap).length
        ? Object.entries(stMap).sort((a, b) => b[1] - a[1])
            .map(([s, n]) => `<span class="stats-st-chip stats-st--${_stCls(s)}">${_esc(s)} ${n}</span>`).join('')
        : '—';
    };

    const _renderedCustGroups = {};
    let gIdx = 0;
    let h = _sortToolbar() +
            '<p class="stats-syn-hint">「☆ マスターに登録」で正しい名前を決め、他の表記を「→ 別名にする」でまとめると、⭐行に集約され件数・担当者・ステータスが合算されます（非破壊）。</p>' +
            '<table class="stats-table"><thead><tr>' +
            '<th>お客様名</th><th class="stats-num-col">件数</th><th>担当者</th><th>ステータス</th><th>操作</th>' +
            '</tr></thead><tbody>';

    // --- 同義グループ（統合表示・合計件数降順）---
    const synRows = synGroups.map(g => {
      const members = [g.canonical, ...(g.aliases || [])];
      let count = 0; const persons = new Set(); const statuses = []; const memberCounts = {};
      members.forEach(m => {
        const mg = custByName.get(m);
        memberCounts[m] = mg ? mg.count : 0;
        if (mg) { count += mg.count; mg.persons.forEach(p => persons.add(p)); statuses.push(...mg.statuses); }
      });
      return { g, members, count, persons, statuses, memberCounts };
    });
    synRows.sort((a, b) => _statsSort === 'name' ? _cmpName(a.g.canonical, b.g.canonical) : b.count - a.count);

    let shownRows = 0;   // 条件に合う全行数（描画は先頭 lim 行のみ）
    const lim = _limitOf('statsPane-customer');
    const visSynRows = (_statsUnorganizedOnly || _statsFluctOnly) ? [] : synRows;
    visSynRows.forEach(sr => {
      shownRows++;
      if (shownRows > lim) return;
      const memberChips = sr.members.map((m, i) =>
        `<span class="stats-chip${i === 0 ? ' stats-chip--canon' : ''}">` +
        `<span class="stats-chip-text">${i === 0 ? '⭐ ' : ''}${_usageSpan('customer', m)}</span>` +
        `<span class="stats-chip-cnt">×${sr.memberCounts[m] || 0}</span>` +
        (i === 0 ? _voteBtn('customer', m, synCanons)
                 : `<button class="stats-syn-unmerge" onclick="statsSynUnmerge('customer','${_ea(m)}')" title="別名から外す">✕</button>`) +
        `</span>`
      ).join('');
      h += `<tr class="stats-syn-row">` +
           `<td class="stats-val"><span class="ua-star">⭐</span>${_usageSpan('customer', sr.g.canonical)} <span class="stats-syn-grp-badge" title="マスター＋別名（${sr.members.length}種を集約）">別名あり ${sr.members.length-1}件</span></td>` +
           `<td class="stats-num-col">${sr.count}</td>` +
           `<td>${[...sr.persons].join('、') || '—'}</td>` +
           `<td>${_stHtml(sr.statuses)}</td>` +
           `<td class="stats-chips-cell">${memberChips}` +
             `<button class="stats-syn-merge-canon" onclick="statsSynMergePicker('customer','${_ea(sr.g.canonical)}',this)" title="このマスターを別のマスターの別名にまとめる">他のマスターにまとめる</button>` +
             `<button class="stats-syn-dissolve" onclick="statsToggleSynCanonical('customer','${_ea(sr.g.canonical)}')" title="別名をすべて外す">別名をすべて外す</button></td>` +
           `</tr>`;
    });

    // --- 残りのお客様（自動表記ゆれ検出は従来表示）---
    // 表記ゆれありのみ：同じ表記ゆれクラスタの表記が隣り合うよう正規化キー順に並べる
    const restCust = _statsFluctOnly
      ? [...groups].sort((a, b) => _cmpName(_normalize(a.customer, 'customer'), _normalize(b.customer, 'customer')) || b.count - a.count)
      : (_statsSort === 'name'
          ? [...groups].sort((a, b) => _cmpName(a.customer, b.customer))
          : groups);
    restCust.forEach(g => {
      if (g.customer && consumed.has(g.customer)) return;   // 同義グループに集約済み
      const cg0 = g.customer ? normToCanon.get(_normalize(g.customer, 'customer')) : null;
      const inFluctCluster = !!(cg0 && cg0.variants.length > 1);
      if (_statsFluctOnly && !inFluctCluster) return;
      if (_statsUnorganizedOnly && g.customer && !inFluctCluster && _masterRegistered('customer', g.customer, null, synCanons)) return;
      shownRows++;
      if (shownRows > lim) return;
      const persons = [...g.persons].join('、') || '—';
      const stHtml = _stHtml(g.statuses);

      // 表記ゆれバッジ（同じ正規化キーに複数表記がある場合）
      const cg = cg0;
      let variantBadge = '';
      if (cg && cg.variants.length > 1 && cg.variants[0].value === g.customer) {
        const gId = 'statsPane-customer-' + gIdx;
        _renderedCustGroups[gId] = { aliasField: 'customer', variants: cg.variants };
        _renderedGroups[gId] = { aliasField: 'customer', variants: cg.variants };
        variantBadge = cg.isAbbrevGroup
          ? ` <span class="stats-variant-badge stats-variant-badge--abbrev" title="別名として登録された表記">別名 ${cg.variants.length}種</span>`
          : ` <button class="stats-variant-badge stats-variant-badge--link" onclick="statsJumpToAlias('${gId}')" title="エイリアス是正タブで一括登録">表記ゆれ ${cg.variants.length}種</button>`;
        gIdx++;
      }

      const nameCell = g.customer
        ? `${_usageSpan('customer', g.customer)}${variantBadge}`
        : '<span class="stats-empty-cell">（未入力）</span>';
      const opCell = g.customer
        ? _voteBtn('customer', g.customer, synCanons) + _synBtns('customer', g.customer, synCanons, synAliasOf, synCntMap)
        : '';
      h += `<tr>` +
           `<td class="stats-val">${nameCell}</td>` +
           `<td class="stats-num-col">${g.count}</td>` +
           `<td>${_esc(persons)}</td>` +
           `<td>${stHtml}</td>` +
           `<td class="stats-chips-cell">${opCell}</td>` +
           `</tr>`;
    });
    e.innerHTML = shownRows
      ? h + '</tbody></table>' + _moreHtml('statsPane-customer', shownRows)
      : _sortToolbar() + (_statsFluctOnly
          ? '<p class="stats-empty">表記ゆれのある項目はありません。</p>'
          : '<p class="stats-empty">🎉 未整理の項目はありません。すべてマスター登録済み（または別名として整理済み）です。</p>');
  }

  // マスター一覧の種別絞り込み（'all' | sv/carrier/nm/customer/port/un）。再描画をまたいで保持。
  let _masterFieldFilter = 'all';
  window.statsMasterSetFilter = function (f) {
    _masterFieldFilter = f || 'all';
    _masterDeal = ''; _masterSvType = ''; _masterRegion = ''; _masterSub = ''; _masterAreaKind = ''; _masterArea = '';   // 種別が変わったらサブコン種別・地域の絞り込みは解く
    _masterSort = 'name';
    _renderMaster();
  };
  // サブコン種別（詳細の svTypes）での絞り込み。''＝すべて、'\u0000none'＝種別が未設定
  let _masterSvType = '';
  // 得意エリア（サブコン・キャリア）での絞り込み：'' すべて／'DOM' 国内／'OVS' 海外／_SV_NONE 未設定／エリアのキー（JP-KAN・SEA・VN など）
  let _masterAreaKind = '', _masterArea = '';
  window.statsMasterSetAreaKind = function (k) { _masterAreaKind = k || ''; _masterArea = ''; _renderMaster(); };
  window.statsMasterSetArea = function (k) { _masterArea = k || ''; _renderMaster(); };
  const _areasOf = (field, n) => { const r = typeof window.mdGet === 'function' ? window.mdGet(field, n) : null; const a = r && r.details && r.details.areas; return Array.isArray(a) ? a.filter(Boolean) : []; };
  let _masterRegion = '', _masterSub = '';   // 国での絞り込み（UN M.49 の地域・小地域）
  window.statsMasterSetRegion = function (k) { _masterRegion = k || ''; _masterSub = ''; _masterSvType = ''; _renderMaster(); };
  window.statsMasterSetSub = function (k) { _masterSub = k || ''; _masterSvType = ''; _renderMaster(); };
  // 並び順：'name'＝名前順（既定）／'tag'＝種別・タグごとにまとめて表示（サブコン・お客様のとき）
  let _masterSort = 'name';
  let _masterDeal = '';   // お客様の取引形態での絞り込み（'' ＝すべて・'ship'／'fwd'／'agent'／'otsu'／'other'／'none'）
  window.statsMasterSetDeal = function (k) { _masterDeal = k || ''; _renderMaster(); };
  window.statsMasterSetSort = function (m) { _masterSort = (m === 'tag' || m === 'group' || m === 'area' || m === 'deal') ? m : 'name'; _renderMaster(); };
  // お客様の取引形態（荷主／同業者／その他／未設定）。一覧の行の色・見出しの色・「取引形態ごとにまとめる」に使う
  const _DEAL_DEFS = [['ship', '荷主（直接）', '🏭'], ['fwd', '同業者（フォワーダー・代理店）', '🤝'], ['agent', '海外代理店', '🌏'], ['otsu', '乙仲', '🛃'], ['other', 'その他', '📁'], ['none', '取引形態 未設定', '❔']];
  const _dealKeyOf = (field, name) => {
    if (field !== 'customer') return '';
    const d = ((typeof window.mdGet === 'function' && window.mdGet('customer', name)) || { details: {} }).details || {};
    const f = _DEAL_DEFS.find(x => x[1] === d.dealType);
    return f ? f[0] : 'none';
  };
  // マスターの所属グループ（詳細の group）。別名で入力された名前でも代表名のグループを返す
  const _groupOfName = (field, name) => {
    const canon = typeof window.nameCanon === 'function' ? (window.nameCanon(field, name) || name) : name;
    const rec = typeof window.mdGet === 'function' ? (window.mdGet(field, canon) || window.mdGet(field, name)) : null;
    return rec && rec.details && rec.details.group ? String(rec.details.group).trim() : '';
  };
  const _SV_NONE = '__none__';   // 未設定の絞り込みの目印（onclick の属性に埋め込むため、NUL 文字は使わない＝HTML の読み込みで別の文字に置き換わり、押しても効かなかった）
  window.statsMasterSetSvType = function (t) { _masterSvType = t || ''; if (t === _SV_NONE) { _masterRegion = ''; _masterSub = ''; } _renderMaster(); };
  // 詳細の「種別・タグ」で絞り込める種別（サブコン＝サブコン種別、お客様＝タグ）
  const _SUB_FILTER = { sv: { key: 'svTypes', label: '種別' }, customer: { key: 'tags', label: 'タグ' }, port: { key: 'country', label: '国', country: true } };
  const _subLabel = (field, t) => (_SUB_FILTER[field] && _SUB_FILTER[field].country && typeof window.countryLabel === 'function') ? window.countryLabel(t) : t;
  const _svTypesOf = (v, field) => {
    const f = _SUB_FILTER[field || _masterFieldFilter];
    const rec = f && typeof window.mdGet === 'function' ? window.mdGet(field || _masterFieldFilter, v) : null;
    const t = rec && rec.details && rec.details[f.key];
    if (typeof t === 'string') return t.trim() ? [t.trim().toUpperCase().length === 2 ? t.trim().toUpperCase() : t.trim()] : [];   // 国（1 つだけ・国コード）
    return Array.isArray(t) ? t.filter(Boolean) : [];
  };
  // 担当者名は入力では敬称略。表示するときは「様」を付ける（既に敬称があれば付けない）
  const _honor = n => typeof window.formatPersonWithHonorific === 'function' ? window.formatPersonWithHonorific(n) : (n ? n + ' 様' : '');

  let _regOpen = false;   // 「代表を新規登録」の開閉（Industry。再描画しても保つ）
  // マスターの新規登録は、詳細ポップアップと同じ見た目のモーダルで行う（種別・マスター名・続けて登録）
  const _REG_FIELDS = [['sv', 'サブコン', '例）ABC Logistics Co., Ltd.'], ['customer', 'お客様', '例）ABC Corporation Ltd.'], ['agent', '代理店（海外の代理店）', '例）ABC Shipping Agency Pte. Ltd.'], ['nm', '品名', '例）海上運賃'], ['port', '港', '例）Yokohama'], ['icd', 'ICD（インランドデポ）', '例）ICD Tughlakabad'], ['un', '単位', '例）CONTAINER']];
  function _regModalEl() { return document.getElementById('masterNewModal'); }
  window.statsMasterCloseRegister = function () {
    const m = _regModalEl(); if (!m) return;
    m.remove();
    if (!document.getElementById('mdDetailModal')) document.body.classList.remove('md-modal-open');
    if (typeof window.cloudRefreshDashList === 'function') window.cloudRefreshDashList();   // ダッシュボードの「マスター登録」ボタン／詳細リンクを最新に（登録・申請したあと）
  };
  // ✕・キャンセル・もう一度［新規登録］を押したとき：入力したあとなら「捨てて閉じますか？」と確かめる（modal-guard.js・2026-12）
  //   戻り値：閉じた（または開いていなかった）なら true
  window.statsMasterCancelRegister = async function () {
    const m = _regModalEl(); if (!m) return true;
    const dirty = window.modalGuard && window.modalGuard.isDirty(m);
    if (dirty && typeof window.uiConfirm === 'function') {
      if (m.dataset.mgAsking) return false;
      m.dataset.mgAsking = '1';
      const ok = await window.uiConfirm({ title: '入力した内容を捨てて閉じますか？', lines: ['まだ登録していません。閉じると、入力した内容は消えます。'], cancelLabel: '入力にもどる', okLabel: '捨てて閉じる', danger: true });
      delete m.dataset.mgAsking;
      if (!ok) { const f = m.querySelector('#masterNewValue'); if (f) f.focus(); return false; }
    }
    window.statsMasterCloseRegister();
    return true;
  };
  // 種別・名前を入れた状態で登録モーダルを開く（ダッシュボードの未登録のお客様の「マスター登録」から）。画面は切り替えない
  //   details を渡すと、詳細の欄にその値を入れた状態で開く（［＋ サブコンにも登録］で担当者・住所を写す・master-twin.js）
  window.statsOpenRegister = async function (field, value, details) {
    if (_regModalEl() && !(await window.statsMasterCancelRegister())) return;
    window.statsMasterToggleRegister({ field: field, value: value, details: details || null });
  };
  window.statsMasterToggleRegister = function (preset) {
    if (_regModalEl()) { window.statsMasterCancelRegister(); return; }
    window.statsCloseMasterDetail();
    const pf = preset && typeof preset === 'object' && _REG_FIELDS.some(f => f[0] === preset.field) ? preset.field : '';
    const cur = pf || (_REG_FIELDS.some(f => f[0] === _masterFieldFilter) ? _masterFieldFilter : 'sv');
    const req = _approvalOn() && !_isAdmin();   // 承認制のメンバー：登録ではなく「申請」（管理者が承認するとマスターになる）
    const m = document.createElement('div');
    m.id = 'masterNewModal'; m.className = 'md-modal-overlay'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
    m.innerHTML = '<div class="md-modal master-new-modal"><div class="md-modal-head"><h3>' + (req ? '📨 マスターを申請' : '＋ マスターを新規登録') + '</h3><button type="button" class="md-modal-close" title="閉じる（Esc）" aria-label="閉じる">✕</button></div>' +
      '<div class="md-modal-body">' +
        '<div class="mnr-top">' +
          '<label class="mnr-lab mnr-kind">種別<select id="masterNewField" class="ar-select">' + _REG_FIELDS.map(f => `<option value="${f[0]}"${f[0] === cur ? ' selected' : ''}>${f[1]}</option>`).join('') + '</select></label>' +
          '<label class="mnr-lab mnr-name">マスター名（正しい名前）<input id="masterNewValue" class="ar-input" type="text" autocomplete="off"></label>' +
        '</div>' +
        '<div class="master-detail-form mnr-fields" id="masterNewFields"></div>' +
        (req ? '<label class="mnr-lab mnr-note">申請メモ（管理者へ。任意）<textarea id="masterNewNote" class="ar-input" rows="2" placeholder="例）新規のお客様です。○○社の紹介で取引開始予定"></textarea></label>' : '') +
        '<p class="master-new-hint">' + (req
          ? '登録するのは管理者です。ここで出した申請は、管理者が内容を確認して承認するとマスターになります（入れた詳細も一緒に登録されます）。わかる範囲で入れてください。承認の状況は、この画面の上の「あなたの申請」で見られます。'
          : '実際の入力値に無い名称でも登録できます。種別ごとの詳細は、わかる範囲で入れておけます（あとから「詳細」でも追加できます）。添付ファイル・ニュース・顧客カルテ・取引ルールは、登録後の「詳細」から追加します。') + '</p>' +
      '</div>' +
      '<div class="mt-foot master-new-foot"><label class="master-new-more"><input type="checkbox" id="masterNewMore"> ' + (req ? '続けて申請する' : '続けて登録する') + '</label><span class="mnr-spacer"></span>' +
        '<button type="button" class="master-new-btn" onclick="statsMasterAddCanonical()">' + (req ? '📨 申請する' : '登録') + '</button><button type="button" class="master-new-cancel" onclick="statsMasterCancelRegister()">キャンセル</button></div></div>';
    document.body.appendChild(m); document.body.classList.add('md-modal-open');
    const inp = m.querySelector('#masterNewValue'), sel = m.querySelector('#masterNewField'), box = m.querySelector('#masterNewFields');
    const paint = () => {
      const f = _REG_FIELDS.find(x => x[0] === sel.value);
      inp.placeholder = f ? f[2] : '';
      _mdEditField = sel.value;
      box.innerHTML = _mdFieldsHtml(sel.value, '', (pf && sel.value === pf && preset.details) || {});
      box.hidden = !box.innerHTML.trim();
    };
    sel.addEventListener('change', paint); paint();
    if (pf && preset.value) inp.value = String(preset.value);   // 名前を入れた状態で開く
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); window.statsMasterAddCanonical(); } });
    // 外側（暗い所）・✕で閉じる。入力したあとの外側は modal-guard.js が止める。✕ は入力したあとなら確かめる
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('.md-modal-close')) window.statsMasterCancelRegister(); });
    inp.focus();
  };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.isComposing && _regModalEl() && !document.querySelector('.confirm-dialog')) { e.stopPropagation(); window.statsMasterCancelRegister(); } }, true);

  // 操作の「⋯」メニュー（解除など、取り消しにくい操作をここに置く）。本体は body へ出す（表の overflow に切られないように）
  function _closeOpsMenu() { document.querySelectorAll('.master-ops-menu').forEach(m => m.remove()); }
  window.statsOpsMenu = function (btn, kind, field, value) {
    const open = document.querySelector('.master-ops-menu');
    _closeOpsMenu();
    if (open && open._owner === btn) return;
    const m = document.createElement('div');
    m.className = 'master-ops-menu'; m.setAttribute('role', 'menu'); m._owner = btn;
    const it = document.createElement('button');
    it.type = 'button'; it.className = 'btn-remove'; it.setAttribute('role', 'menuitem');
    it.textContent = kind === 'group' ? 'グループを解除…' : 'マスターから解除…';
    it.addEventListener('click', () => {
      _closeOpsMenu();
      if (kind === 'group') window.statsConfirmRemoveGroup(field, value); else window.statsMasterRemove(field, value);
    });
    m.appendChild(it);
    document.body.appendChild(m);
    const r = btn.getBoundingClientRect();
    m.style.top = Math.round(r.bottom + window.scrollY + 4) + 'px';
    m.style.left = Math.max(8, Math.round(r.right + window.scrollX - m.offsetWidth)) + 'px';
    it.focus();
  };
  document.addEventListener('pointerdown', e => { if (!e.target.closest || (!e.target.closest('.master-ops-menu') && !e.target.closest('.master-ops-more'))) _closeOpsMenu(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') _closeOpsMenu(); });
  // 個別マスターの解除（確認つき。入力候補から外れる）
  window.statsMasterRemove = async function (field, value) {
    // Design 42-4：使っている案件の数を出す（読み込み済みの案件から数える＝追加の通信なし）
    let n = null;
    try { n = _casesUsing(field, value).length; } catch (e) { n = null; }
    const ok = await window.uiConfirm({
      title: '「' + value + '」をマスターから解除しますか？',
      lines: [(n == null ? 'この名前を使っている案件があるかもしれません。' : 'この名前を使っている案件：' + n + ' 件'), '案件の中の表記はそのまま残ります（マスターの候補に出なくなるだけ）。'],
      cancelLabel: 'やめる', okLabel: '解除する', danger: true,
    });
    if (ok) await window.statsToggleVote(field, value);
  };

  // お客様の行に「📌 ルール N件（厳守 x／⏳ 再確認 y）」の印（取引ルール＝customer-rules.js）
  function _crChip(field, value) {
    if (field !== 'customer' || typeof window.crStats !== 'function') return '';
    const s = window.crStats(value);
    if (!s.n) return '';
    return `<span class="cr-chip${s.strict ? ' has-strict' : ''}${s.stale ? ' has-stale' : ''}" title="お客様の「詳細」で内容を見られます">📌 ルール${s.n}件` +
      (s.strict ? ` ⛔${s.strict}` : '') + (s.stale ? ` ⏳${s.stale}` : '') + `</span>`;
  }
  // サブコン・お客様の行に「📰 ニュース N件（最新：種類 日付）」の印（master-news.js）。30 日以内の新着は強調
  function _mnChip(field, value) {
    if ((field !== 'sv' && field !== 'customer') || typeof window.mnStats !== 'function') return '';
    const s = window.mnStats(field, value);
    if (!s.n) return '';
    const k = (window.MN_KINDS || {})[s.latest.kind] || { icon: '📰', label: '' };
    const d = String(s.latest.news_date || '').slice(5).replace('-', '/');
    return `<span class="mn-chip${s.recent ? ' is-recent' : ''}" title="${_esc(k.label + '：' + s.latest.title)}（詳細の「ニュース」で時系列を見られます）">📰 ニュース${s.n}件 ${k.icon}${_esc(d)}</span>`;
  }
  // お客様の行に「🗂 事例N件（未解決n）」の印（顧客カルテ＝customer-cases.js）
  function _ccChip(field, value) {
    if (field !== 'customer' || typeof window.ccStats !== 'function') return '';
    const s = window.ccStats(value);
    if (!s.n) return '';
    return `<span class="cc-chip${s.open ? ' has-open' : ' has-cases'}" title="お客様の「詳細」→「顧客カルテ」で事例を見られます">🗂 事例${s.n}件${s.open ? ' 未解決' + s.open : ''}</span>`;
  }
  // 再確認が必要な取引ルールの案内（半年以上、確認されていないもの）
  function _crStaleNotice() {
    if (typeof window.crStaleSummary !== 'function') return '';
    const list = window.crStaleSummary();
    if (!list.length) return '';
    const total = list.reduce((s, x) => s + x.stale, 0);
    return `<div class="cr-stale-notice">⏳ 取引ルールの再確認：${total}件（${list.slice(0, 5).map(x => _esc(x.customer) + ' ' + x.stale + '件').join('、')}${list.length > 5 ? ' ほか' : ''}）。お客様の「詳細」→「取引ルール」で「確認済み」か「廃止」を選んでください。</div>`;
  }
  let _crLoadKicked = false;
  // === マスター管理の検索（2026-11） ===
  //   名前・別名・詳細の中身（ふりがな・英語名・国・得意エリア・担当者・タグ・メモなど）を、スペース区切り（すべて含む＝AND）で絞り込む。
  //   カタカナ・ひらがな・全角半角・大文字小文字の違いは無視。種別の絞り込みと併用でき、「すべて」のときは全種別から探す
  let _masterQuery = '', _masterHitCount = null, _masterSearchTimer = null, _masterComposing = false;
  const _qNorm = s => String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  function _qFlatten(v, out) {
    if (v == null || v === '') return;
    if (Array.isArray(v)) { v.forEach(x => _qFlatten(x, out)); return; }
    if (typeof v === 'object') { Object.keys(v).forEach(k => _qFlatten(v[k], out)); return; }
    out.push(String(v));
  }
  function _masterSearchText(field, name, aliases) {
    const parts = [name].concat(aliases || []);
    const rec = typeof window.mdGet === 'function' ? window.mdGet(field, name) : null;
    const d = (rec && rec.details) || {};
    Object.keys(d).forEach(k => {
      const v = d[k];
      if (k === 'country' && v) { parts.push(window.countryLabel ? window.countryLabel(v) : v, v); return; }
      if (k === 'areas' && Array.isArray(v)) { v.forEach(a => parts.push(window.areaLabel ? window.areaLabel(a) : a)); return; }
      _qFlatten(v, parts);
    });
    if (field === 'customer' && typeof window.mdViaChildren === 'function') { parts.push.apply(parts, window.mdViaChildren(name)); }
    if ((field === 'customer' || field === 'sv') && typeof window.mdReferredCustomers === 'function') { parts.push.apply(parts, window.mdReferredCustomers(name, field)); }
    return _qNorm(parts.join(' \n '));
  }
  function _masterSearchHtml() {
    return '<div class="master-search"><span class="master-search-ico">🔍</span>' +
      `<input id="masterSearch" type="search" class="ar-input master-search-input" autocomplete="off" placeholder="マスターを検索（名前・別名・ふりがな・国・担当者・タグなど。スペースで区切ると、すべてを含むものだけに絞ります）" value="${_eav(_masterQuery)}" ` +
      `oninput="statsMasterSetQuery(this.value)" oncompositionstart="statsMasterCompose(true)" oncompositionend="statsMasterCompose(false, this.value)">` +
      '<span class="master-search-count" id="masterSearchCount"></span></div>';
  }
  window.statsMasterCompose = function (on, v) { _masterComposing = on; if (!on) window.statsMasterSetQuery(v); };
  window.statsMasterSetQuery = function (q) {
    _masterQuery = String(q || '');
    if (_masterComposing) return;   // 変換中は描き直さない（入力が途切れないように）
    clearTimeout(_masterSearchTimer);
    _masterSearchTimer = setTimeout(() => { _renderMaster(); }, 120);
  };
  window.statsMasterClearQuery = function () { _masterQuery = ''; _renderMaster(); };

  // ===== インデックスバー（あ か さ …／A B C …）：マスター一覧を頭文字で探す（2026-11）=====
  // 頭文字は、詳細の「ふりがな」があればその読み、無ければ名前の先頭（株式会社などは飛ばす・カタカナはひらがなへ）。
  // かな＝行（あ か さ た な は ま や ら わ）・英字＝A〜Z・数字＝0-9・漢字などで読みが無いもの＝他
  const _IDX_ROWS = [['あ', 'ぁあぃいぅうぇえぉおゔ'], ['か', 'かがきぎくぐけげこご'], ['さ', 'さざしじすずせぜそぞ'], ['た', 'ただちぢっつづてでとど'], ['な', 'なにぬねの'],
    ['は', 'はばぱひびぴふぶぷへべぺほぼぽ'], ['ま', 'まみむめも'], ['や', 'ゃやゅゆょよ'], ['ら', 'らりるれろ'], ['わ', 'ゎわゐゑをん']];
  const _IDX_KANA = _IDX_ROWS.map(r => r[0]);
  const _IDX_ORDER = _IDX_KANA.concat('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''), ['0-9', '他']);
  function _idxReading(field, name) {
    let d = null;
    try { const r = typeof window.mdGet === 'function' ? window.mdGet(field, name) : null; d = r && r.details; } catch (e) { /* 無視 */ }
    return String((d && d.furigana) || name || '');
  }
  function _idxKeyOfText(t) {
    let x = String(t || '').normalize('NFKC').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
    const _corp = /^\s*(株式会社|有限会社|合同会社|\(株\)|\(有\)|\(合\))\s*/;
    x = x.replace(_corp, '').replace(/^[\s()\[\]「」『』・.\-_/*]+/, '').replace(_corp, '').replace(/^[\s()\[\]「」『』・.\-_/*]+/, '');
    const c = x.charAt(0);
    if (!c) return '他';
    const row = _IDX_ROWS.find(r => r[1].indexOf(c) >= 0);
    if (row) return row[0];
    const cb = c.normalize('NFD').charAt(0);   // É→E（アクセント付きの英字も英字の見出しへ）
    if (/[a-zA-Z]/.test(cb)) return cb.toUpperCase();
    if (/[0-9]/.test(c)) return '0-9';
    return '他';
  }
  const _idxKey = (field, name) => _idxKeyOfText(_idxReading(field, name));
  // 一覧の並び（名前順）：種別 → 頭文字の順 → 読み（ふりがな）／名前
  function _idxCmp(a, b) {
    const ka = _IDX_ORDER.indexOf(_idxKey(a.field, a.name)), kb = _IDX_ORDER.indexOf(_idxKey(b.field, b.name));
    if (ka !== kb) return ka - kb;
    return _idxReading(a.field, a.name).localeCompare(_idxReading(b.field, b.name), 'ja');
  }
  let _idxBubbleT = null;
  function _idxJump(k, quiet) {
    const row = document.querySelector('#statsPane-master table.master-table > tbody > tr[data-idx="' + k + '"]');
    if (!row) return false;
    row.scrollIntoView({ block: 'start', behavior: quiet ? 'auto' : 'smooth' });
    row.classList.add('idx-flash'); setTimeout(() => row.classList.remove('idx-flash'), 1200);
    return true;
  }
  window.statsMasterIndexJump = k => _idxJump(k);
  function _applyIndexBar() {
    const pane = document.getElementById('statsPane-master'); if (!pane) return;
    const old = document.getElementById('masterIndexBar'); if (old) old.remove();
    // 名前順のときだけ（グループごとのまとめ表示では、頭文字の順に並ばないため出さない）
    if (_masterSort !== 'name') return;
    const rows = Array.from(pane.querySelectorAll('table.master-table > tbody > tr[data-mvalue]'));
    if (rows.length < 8) return;   // 少ないときは要らない
    const have = new Set();
    rows.forEach(tr => { const k = _idxKey(tr.dataset.mfield, tr.dataset.mvalue); tr.dataset.idx = k; have.add(k); });
    const items = _IDX_ORDER.filter(k => _IDX_KANA.includes(k) || have.has(k));   // かなは常に（薄く）・英字・数字・他は、ある分だけ
    const bar = document.createElement('div');
    bar.id = 'masterIndexBar'; bar.className = 'master-index-bar'; bar.setAttribute('role', 'navigation'); bar.setAttribute('aria-label', '頭文字で探す');
    bar.innerHTML = items.map(k => `<button type="button" class="mib-k${have.has(k) ? '' : ' is-off'}" data-k="${_eav(k)}" tabindex="${have.has(k) ? 0 : -1}" aria-label="${_eav(k + 'から始まるもの')}"${have.has(k) ? '' : ' aria-disabled="true"'}>${_esc(k)}</button>`).join('') +
      '<div class="mib-bubble" id="masterIndexBubble" aria-hidden="true"></div>';
    pane.appendChild(bar);
    const bubble = bar.querySelector('#masterIndexBubble');
    const show = k => { bubble.textContent = k; bubble.classList.add('on'); clearTimeout(_idxBubbleT); _idxBubbleT = setTimeout(() => bubble.classList.remove('on'), 700); };
    const keyAt = (x, y) => { const el = document.elementFromPoint(x, y); const b = el && el.closest && el.closest('.mib-k'); return b && bar.contains(b) ? b.dataset.k : null; };
    let drag = false, last = null;
    const go = k => { if (!k || k === last) return; last = k; if (have.has(k)) { show(k); _idxJump(k, true); } };
    bar.addEventListener('pointerdown', e => { if (!e.target.closest('.mib-k')) return; drag = true; last = null; try { bar.setPointerCapture(e.pointerId); } catch (x) { /* 無視 */ } go(keyAt(e.clientX, e.clientY)); e.preventDefault(); });
    bar.addEventListener('pointermove', e => { if (drag) go(keyAt(e.clientX, e.clientY)); });
    const end = () => { drag = false; last = null; };
    bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
    bar.addEventListener('click', e => { const b = e.target.closest('.mib-k'); if (!b || b.classList.contains('is-off')) return; if (!drag) { show(b.dataset.k); _idxJump(b.dataset.k); } });
    bar.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { const b = e.target.closest('.mib-k'); if (b && !b.classList.contains('is-off')) { e.preventDefault(); _idxJump(b.dataset.k); } } });
  }
  window.statsMasterIndexKey = _idxKey;

  // 検索ボックスに入力中の描き直しでも、入力の位置を保つ
  let _todoOpen = null;   // 「今日やること」の開閉（null＝承認待ちがあれば開く）
  window.statsMhTodoToggle = function () {
    _todoOpen = !(_todoOpen === null ? false : _todoOpen);
    const t = document.getElementById('mhTodo'); if (!t) return;
    t.classList.toggle('is-closed', !_todoOpen);
    const h = t.querySelector('.mh-todo-h'); if (h) { h.setAttribute('aria-expanded', _todoOpen); const c = h.querySelector('.mh-todo-c'); if (c) c.textContent = _todoOpen ? '▲ 閉じる' : '▼ 開く（表記ゆれチェック・申請・お知らせ）'; }
  };
  function _renderMaster() {
    const act = document.activeElement;
    const keep = act && act.id === 'masterSearch' ? { s: act.selectionStart, e: act.selectionEnd } : null;
    _renderMasterInner();
    _applyIndexBar();
    if (typeof window.driftRenderCard === 'function') window.driftRenderCard();   // 🔍 表記ゆれチェックのカード（js/drift-check.js）
    const inp = document.getElementById('masterSearch');
    if (inp && keep) { inp.focus(); try { inp.setSelectionRange(keep.s, keep.e); } catch (e) { /* 無視 */ } }
    const c = document.getElementById('masterSearchCount');
    if (c) c.textContent = _masterQuery.trim() && _masterHitCount != null ? '　' + _masterHitCount + ' 件ヒット' : '';
  }
  // 「いまの条件」のチップ行（Design 29・案B ③）：種別・検索・地域・種別/タグ・エリア・並び順を 1 行にまとめ、✕で個別に外せる／［条件をクリア］で一括解除。
  window.statsMasterClearCond = function (k) {
    if (!k || k === 'all') { _masterDeal = ''; _masterFieldFilter = 'all'; _masterQuery = ''; _masterSvType = ''; _masterRegion = ''; _masterSub = ''; _masterAreaKind = ''; _masterArea = ''; _masterSort = 'name'; }
    else if (k === 'deal') _masterDeal = '';
    else if (k === 'field') { _masterDeal = ''; _masterFieldFilter = 'all'; _masterSvType = ''; _masterRegion = ''; _masterSub = ''; _masterAreaKind = ''; _masterArea = ''; _masterSort = 'name'; }
    else if (k === 'q') _masterQuery = '';
    else if (k === 'region') { _masterRegion = ''; _masterSub = ''; }
    else if (k === 'sub') _masterSub = '';
    else if (k === 'type') _masterSvType = '';
    else if (k === 'area') { _masterAreaKind = ''; _masterArea = ''; }
    else if (k === 'sort') _masterSort = 'name';
    _renderMaster();
  };
  function _condHtml() {
    const list = [];
    const add = (k, label, val) => list.push('<span class="mc-chip" data-k="' + k + '"><b>' + _esc(label) + '</b>' + _esc(val) + '<button type="button" class="mc-x" aria-label="' + _esc(label) + 'の条件を外す" onclick="statsMasterClearCond(\'' + k + '\')">✕</button></span>');
    if (_masterFieldFilter !== 'all') { const f = _REG_FIELDS.find(x => x[0] === _masterFieldFilter); add('field', '種別', f ? f[1] : _masterFieldFilter); }
    if (_masterQuery.trim()) add('q', '検索', _masterQuery.trim());
    const _kjaOf = (arr, k) => k === 'ZZ' ? 'その他' : ((arr || []).find(c => c.key === k) || { ja: k }).ja;   // 内部コード（AS／EAS）ではなく日本語名で出す
    if (_masterRegion) add('region', '地域', _kjaOf(window.COUNTRY_CONTINENTS, _masterRegion));
    if (_masterSub) add('sub', '小地域', _kjaOf(window.COUNTRY_SUBREGIONS, _masterSub));
    if (_masterDeal) { const dd = _DEAL_DEFS.find(x => x[0] === _masterDeal); add('deal', '取引形態', dd ? dd[1] : _masterDeal); }
    if (_masterSvType) add('type', _SUB_FILTER[_masterFieldFilter] ? _SUB_FILTER[_masterFieldFilter].label : '絞り込み', _masterSvType === _SV_NONE ? '未設定' : _subLabel(_masterFieldFilter, _masterSvType));
    if (_masterAreaKind || _masterArea) add('area', '得意エリア', _masterArea ? (_masterArea === _SV_NONE ? '未設定' : (typeof window.areaLabel === 'function' ? window.areaLabel(_masterArea) : _masterArea)) : (_masterAreaKind === 'DOM' ? '国内' : _masterAreaKind === 'OVS' ? '海外' : '未設定'));
    if (_masterSort !== 'name') add('sort', '並び', { tag: '種別・タグごと', group: '所属グループごと', area: '得意エリアごと', deal: '取引形態ごと' }[_masterSort] || _masterSort);
    if (!list.length) return '';
    return '<div class="mc-bar" id="mhCond"><span class="mc-label">いまの条件</span>' + list.join('') + '<button type="button" class="mc-clear" onclick="statsMasterClearCond()">条件をクリア</button></div>';
  }
  // 一覧を描き直すとき、検索欄を作り直さない（2026-12）。
  //   以前は 1 文字打つたびに一覧ごと innerHTML で作り直し、新しい検索欄に focus() し直していた。
  //   iPhone（Safari・Claude アプリ）は、打っている欄が消えるとキーボードが閉じ、プログラムからの focus() では開き直さないため、
  //   1 文字ごとにキーボードが閉じて検索が使えなかった。打っている最中（検索欄にフォーカスがある間）は、
  //   検索欄の箱（.master-search）だけを残して、そのまわりを入れ替える。試験 scripts/design-tests/master-search-keep-test.js
  function _masterSetHtml(e, html) {
    const old = e.querySelector(':scope > .master-search');
    const oldInp = old && old.querySelector('#masterSearch');
    if (!oldInp || document.activeElement !== oldInp) { e.innerHTML = html; return; }
    const tmp = document.createElement('div'); tmp.innerHTML = html;
    const neu = tmp.querySelector(':scope > .master-search');
    if (!neu) { e.innerHTML = html; return; }
    [...e.childNodes].forEach(n => { if (n !== old) e.removeChild(n); });
    let before = true;
    [...tmp.childNodes].forEach(n => { if (n === neu) { before = false; return; } if (before) e.insertBefore(n, old); else e.appendChild(n); });
  }
  function _renderMasterInner() {
    const e = document.getElementById('statsPane-master');
    if (!e) return;
    // 取引ルールを一度だけ読み込み、件数の印を出す（読み込めたら描き直す）
    if (!_crLoadKicked && typeof window.crLoad === 'function' && _cloud()) {
      _crLoadKicked = true;
      window.crLoad().then(ok => { if (ok && document.getElementById('statsPane-master')) _renderMaster(); });
      if (typeof window.ccLoad === 'function') window.ccLoad().then(ok => { if (ok && document.getElementById('statsPane-master')) _renderMaster(); });
      if (typeof window.mnLoad === 'function') window.mnLoad().then(ok => { if (ok && document.getElementById('statsPane-master')) _renderMaster(); });
    }

    const cloudOn = _cloud() && _cvMap !== null;
    let entries = [];
    if (cloudOn) {
      _cvMap.forEach(({ total, isMine }, key) => {
        if (total < 1) return;
        const sep = key.indexOf('\x00');
        const field = key.substring(0, sep);
        const value = key.substring(sep + 1);
        entries.push({ field, value, votes: total, isMine, promoted: true });
      });
    }
    const labels = { sv: 'サブコン', carrier: 'キャリア', nm: '品名', un: '単位', customer: 'お客様', agent: '代理店', port: '港', icd: 'ICD' };

    // --- マスターを新規登録するフォーム（実データに無い名称も登録可）---
    const fieldOpts = [['sv', 'サブコン'], ['nm', '品名'], ['customer', 'お客様'], ['agent', '代理店'], ['port', '港'], ['icd', 'ICD'], ['un', '単位']]
      .map(([v, l]) => `<option value="${v}"${v === _masterFieldFilter ? ' selected' : ''}>${l}</option>`).join('');
    const formH = '<div class="master-register-bar"><button type="button" class="master-register-toggle" onclick="statsMasterToggleRegister()">' + (_approvalOn() && !_isAdmin() ? '📨 マスターを申請' : '＋ マスターを新規登録') + '</button>' + (_approvalOn() && !_isAdmin() ? '<span class="master-register-note">申請すると、管理者の承認後にマスターになります</span>' : '') + '</div>';

    // --- マスター＋別名の一覧（単位も同じ synonym_groups）---
    const synGroups = (typeof window.synGetGroups === 'function' ? window.synGetGroups() : []).slice();
    // 旧「キャリア」カテゴリは廃止（サブコンへ統合済み）。既存の carrier のマスター・別名・詳細は消さず、一覧には出さない（読み取り専用で残置）
    if (_masterFieldFilter === 'carrier') _masterFieldFilter = 'all';
    entries = entries.filter(m => m.field !== 'carrier');
    const allSyn = synGroups.filter(g => g.field !== 'carrier')   // 単位（un）も他の種別と同じクラウドの別名（synonym_groups）
      .sort((a, b) => (labels[a.field] || a.field).localeCompare(labels[b.field] || b.field) || (a.canonical || '').localeCompare(b.canonical || ''));
    // 統合（A案）: 代表(canonical)は自動的にマスター扱い。個別マスター表からは除外し、
    // 下の「同義グループ（代表＝マスター）」欄に集約表示する（二重表示を避ける）。
    const synCanonSet = new Set(allSyn.map(g => g.field + '\x00' + g.canonical));
    entries = entries.filter(m => !synCanonSet.has(m.field + '\x00' + m.value));

    // --- 種別絞り込みチップ（件数＝個別マスター＋同義グループの合算）---
    const fieldOrder = ['sv', 'customer', 'agent', 'port', 'icd', 'nm', 'un'];   // すべて｜サブコン｜お客様｜代理店｜港｜品名｜単位
    const counts = {};
    fieldOrder.forEach(f => { counts[f] = 0; });
    entries.forEach(m => { counts[m.field] = (counts[m.field] || 0) + 1; });
    allSyn.forEach(g => { counts[g.field] = (counts[g.field] || 0) + 1; });
    const totalCount = Object.values(counts).reduce((s, n) => s + n, 0);
    // 現在の絞り込み種別が0件になったら「すべて」に戻す（削除・解除で空になった場合）
    if (_masterFieldFilter !== 'all' && !counts[_masterFieldFilter] && _masterFieldFilter !== 'port' && _masterFieldFilter !== 'icd' && _masterFieldFilter !== 'agent') _masterFieldFilter = 'all';   // 港は、マスターが 0 件でも選べる（一括登録の入口があるため）
    const chip = (f, label, n) =>
      `<button class="master-filter-chip${_masterFieldFilter === f ? ' is-active' : ''}" ` +
      `onclick="statsMasterSetFilter('${f}')">${label}<span class="master-filter-count">${n}</span></button>`;
    let chipsH = _masterSearchHtml() + _condHtml() + '<div class="master-filter-chips">' +
      chip('all', 'すべて', totalCount) +
      fieldOrder.filter(f => counts[f] > 0 || f === 'port' || f === 'icd' || f === 'agent').map(f => chip(f, labels[f], counts[f])).join('') +
      '</div>';

    // 絞り込みを適用
    if (_masterFieldFilter !== 'all') {
      entries = entries.filter(m => m.field === _masterFieldFilter);
    }
    let synFiltered = _masterFieldFilter === 'all' ? allSyn : allSyn.filter(g => g.field === _masterFieldFilter);

    // サブコンのときだけ「種別」（通関業者・倉庫業者…）の絞り込みを出す。件数は種別を複数持つ会社を、それぞれに数える
    if (_SUB_FILTER[_masterFieldFilter] && _SUB_FILTER[_masterFieldFilter].country) {
      // 国：国連の地理区分（UN M.49）で、地域 → 小地域 → 国 の順に絞り込む（国が多くても画面がすっきりする）
      const names = [...entries.map(m => m.value), ...synFiltered.map(g => g.canonical)];
      const info = new Map(names.map(n => { const code = (_svTypesOf(n)[0] || '').toUpperCase(); const r = code && window.countryRegion ? window.countryRegion(code) : null; return [n, { code, cont: code ? (r ? r.continent : 'ZZ') : '', sub: r ? r.sub : (code ? 'ZZ' : '') }]; }));
      const cnt = (sel) => { const m = new Map(); names.forEach(n => { const k = sel(info.get(n)); if (k) m.set(k, (m.get(k) || 0) + 1); }); return m; };
      const contCnt = cnt(i => i.cont), noneCnt = names.filter(n => !info.get(n).code).length;
      if (_masterRegion && !contCnt.has(_masterRegion)) { _masterRegion = ''; _masterSub = ''; _masterSvType = ''; }
      const inRegion = n => !_masterRegion || info.get(n).cont === _masterRegion;
      const subCnt = new Map(); names.filter(inRegion).forEach(n => { const k = info.get(n).sub; if (k) subCnt.set(k, (subCnt.get(k) || 0) + 1); });
      if (_masterSub && !subCnt.has(_masterSub)) { _masterSub = ''; _masterSvType = ''; }
      const inSub = n => inRegion(n) && (!_masterSub || info.get(n).sub === _masterSub);
      const ctyCnt = new Map(); names.filter(inSub).forEach(n => { const k = info.get(n).code; if (k) ctyCnt.set(k, (ctyCnt.get(k) || 0) + 1); });
      if (_masterSvType && _masterSvType !== _SV_NONE && !ctyCnt.has(_masterSvType)) _masterSvType = '';
      if (_masterSvType === _SV_NONE && !noneCnt) _masterSvType = '';
      const chip = (active, fn, arg, label, n) => `<button class="master-filter-chip master-type-chip${active ? ' is-active' : ''}" onclick="${fn}('${_ea(arg)}')">${_esc(label)}<span class="master-filter-count">${n}</span></button>`;
      const contName = k => k === 'ZZ' ? 'その他' : ((window.COUNTRY_CONTINENTS || []).find(c => c.key === k) || { ja: k }).ja;
      const subName = k => k === 'ZZ' ? 'その他' : ((window.COUNTRY_SUBREGIONS || []).find(c => c.key === k) || { ja: k }).ja;
      const order = arr => arr.slice().sort((a, b) => a[0].localeCompare(b[0]));
      const contKeys = [...(window.COUNTRY_CONTINENTS || []).map(c => c.key), 'ZZ'].filter(k => contCnt.has(k));
      const subKeys = [...(window.COUNTRY_SUBREGIONS || []).filter(x => !_masterRegion || x.continent === _masterRegion).map(x => x.key), 'ZZ'].filter(k => subCnt.has(k));
      const row = (label, inner) => '<div class="master-filter-chips master-type-chips"><span class="master-type-chips-label">' + label + '：</span>' + inner + '</div>';
      chipsH += row('地域',
        chip(!_masterRegion && _masterSvType !== _SV_NONE, 'statsMasterSetRegion', '', 'すべて', names.length) +
        contKeys.map(k => chip(_masterRegion === k, 'statsMasterSetRegion', k, contName(k), contCnt.get(k))).join('') +
        (noneCnt ? chip(_masterSvType === _SV_NONE, 'statsMasterSetSvType', _SV_NONE, '国なし', noneCnt) : ''));
      if (_masterRegion && subKeys.length) chipsH += row(contName(_masterRegion), chip(!_masterSub, 'statsMasterSetSub', '', 'すべて', [...subCnt.values()].reduce((a, b) => a + b, 0)) + subKeys.map(k => chip(_masterSub === k, 'statsMasterSetSub', k, subName(k), subCnt.get(k))).join(''));
      if (_masterSub && ctyCnt.size) chipsH += row(subName(_masterSub), chip(!_masterSvType, 'statsMasterSetSvType', '', 'すべて', [...ctyCnt.values()].reduce((a, b) => a + b, 0)) +
        [...ctyCnt.keys()].sort((a, b) => _subLabel(_masterFieldFilter, a).localeCompare(_subLabel(_masterFieldFilter, b), 'ja')).map(k => chip(_masterSvType === k, 'statsMasterSetSvType', k, _subLabel(_masterFieldFilter, k), ctyCnt.get(k))).join(''));
      const keep = n => _masterSvType === _SV_NONE ? !info.get(n).code : (inSub(n) && (!_masterSvType || info.get(n).code === _masterSvType));
      if (_masterSvType === _SV_NONE || _masterRegion || _masterSub || _masterSvType) {
        entries = entries.filter(m => keep(m.value));
        synFiltered = synFiltered.filter(g => keep(g.canonical));
      }
    } else if (_SUB_FILTER[_masterFieldFilter]) {
      const typeCnt = new Map(); let noneCnt = 0;
      const svNames = [...entries.map(m => m.value), ...synFiltered.map(g => g.canonical)];
      svNames.forEach(n => { const t = _svTypesOf(n); if (!t.length) noneCnt++; t.forEach(x => typeCnt.set(x, (typeCnt.get(x) || 0) + 1)); });
      if (_masterSvType && _masterSvType !== _SV_NONE && !typeCnt.has(_masterSvType)) _masterSvType = '';
      if (_masterSvType === _SV_NONE && !noneCnt) _masterSvType = '';
      const tchip = (t, label, n) => `<button class="master-filter-chip master-type-chip${_masterSvType === t ? ' is-active' : ''}" onclick="statsMasterSetSvType('${_ea(t)}')">${_esc(label)}<span class="master-filter-count">${n}</span></button>`;
      if (typeCnt.size) {
        chipsH += '<div class="master-filter-chips master-type-chips"><span class="master-type-chips-label">' + _SUB_FILTER[_masterFieldFilter].label + '：</span>' +
          tchip('', 'すべて', svNames.length) +
          [...typeCnt.keys()].sort((a, b) => _subLabel(_masterFieldFilter, a).localeCompare(_subLabel(_masterFieldFilter, b), 'ja')).map(t => tchip(t, _subLabel(_masterFieldFilter, t), typeCnt.get(t))).join('') +
          (noneCnt ? tchip(_SV_NONE, '未設定', noneCnt) : '') + '</div>';
      }
      if (_masterSvType) {
        const keep = n => _masterSvType === _SV_NONE ? !_svTypesOf(n).length : _svTypesOf(n).includes(_masterSvType);
        entries = entries.filter(m => keep(m.value));
        synFiltered = synFiltered.filter(g => keep(g.canonical));
      }
    }

    // お客様：取引形態での絞り込み（チップ＋条件バー）
    if (_masterFieldFilter === 'customer') {
      const dn = [...entries.map(m => m.value), ...synFiltered.map(g => g.canonical)];
      const dcnt = {}; dn.forEach(n => { const k = _dealKeyOf('customer', n) || 'none'; dcnt[k] = (dcnt[k] || 0) + 1; });
      if (_masterDeal && !dcnt[_masterDeal]) _masterDeal = '';
      const dchip = (k, label, n) => `<button class="master-filter-chip master-deal-chip${_masterDeal === k ? ' is-active' : ''}" onclick="statsMasterSetDeal('${k}')">${_esc(label)}<span class="master-filter-count">${n}</span></button>`;
      if (Object.keys(dcnt).length > 1 || _masterDeal) {
        chipsH += '<div class="master-filter-chips master-type-chips"><span class="master-type-chips-label">取引形態：</span>' + dchip('', 'すべて', dn.length) +
          _DEAL_DEFS.filter(x => dcnt[x[0]]).map(x => dchip(x[0], x[1], dcnt[x[0]])).join('') + '</div>';
      }
      if (_masterDeal) {
        const keepD = n => (_dealKeyOf('customer', n) || 'none') === _masterDeal;
        entries = entries.filter(m => keepD(m.value));
        synFiltered = synFiltered.filter(g => keepD(g.canonical));
      }
    }

    // サブコン・キャリア：得意エリア（国内＝日本の地方／海外＝UN M.49 の小地域・国）での絞り込み
    if ((_masterFieldFilter === 'sv' || _masterFieldFilter === 'carrier' || _masterFieldFilter === 'agent') && typeof window.areaLabel === 'function') {
      const anames = [...entries.map(m => m.value), ...synFiltered.map(g => g.canonical)];
      const amap = new Map(anames.map(n => [n, _areasOf(_masterFieldFilter, n)]));
      const nDom = anames.filter(n => amap.get(n).some(k => window.areaKind(k) === 'DOM')).length;
      const nOvs = anames.filter(n => amap.get(n).some(k => window.areaKind(k) === 'OVS')).length;
      const nNone = anames.filter(n => !amap.get(n).length).length;
      if (nDom + nOvs > 0) {
        const ch = (active, fn, arg, label, n) => `<button class="master-filter-chip master-type-chip${active ? ' is-active' : ''}" onclick="${fn}('${_ea(arg)}')">${_esc(label)}<span class="master-filter-count">${n}</span></button>`;
        const row = (label, inner) => '<div class="master-filter-chips master-type-chips"><span class="master-type-chips-label">' + label + '：</span>' + inner + '</div>';
        chipsH += row('得意エリア', ch(!_masterAreaKind, 'statsMasterSetAreaKind', '', 'すべて', anames.length) + ch(_masterAreaKind === 'DOM', 'statsMasterSetAreaKind', 'DOM', '🇯🇵 国内', nDom) + ch(_masterAreaKind === 'OVS', 'statsMasterSetAreaKind', 'OVS', '🌏 海外', nOvs) + (nNone ? ch(_masterAreaKind === _SV_NONE, 'statsMasterSetAreaKind', _SV_NONE, '未設定', nNone) : ''));
        if (_masterAreaKind === 'DOM' || _masterAreaKind === 'OVS') {
          const keys = new Map();
          anames.forEach(n => amap.get(n).forEach(k => { if (window.areaKind(k) !== _masterAreaKind) return; const g = _masterAreaKind === 'OVS' ? window.areaGroupKey(k) : k; (keys.get(g) || keys.set(g, new Set()).get(g)).add(n); }));
          const order = (window.AREA_JP || []).map(a => a.key).concat((window.COUNTRY_SUBREGIONS || []).map(x => x.key), ['JP', 'ZZ']);
          const ks = [...keys.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b));
          chipsH += row(_masterAreaKind === 'DOM' ? '国内エリア' : '海外エリア', ch(!_masterArea, 'statsMasterSetArea', '', 'すべて', keys.size ? new Set([...keys.values()].flatMap(x => [...x])).size : 0) + ks.map(k => ch(_masterArea === k, 'statsMasterSetArea', k, k === 'ZZ' ? 'その他' : window.areaLabel(k), keys.get(k).size)).join(''));
        }
        const keepA = n => { const a = amap.get(n); if (_masterAreaKind === _SV_NONE) return !a.length; if (_masterArea) return window.areaCovers(a, _masterArea); if (_masterAreaKind) return a.some(k => window.areaKind(k) === _masterAreaKind); return true; };
        if (_masterAreaKind || _masterArea) { entries = entries.filter(m => keepA(m.value)); synFiltered = synFiltered.filter(g => keepA(g.canonical)); }
      }
    }

    // サブコンを見ているときだけ：旧「キャリア」から移行できているかの確認（読み取りのみ）
    if (_masterFieldFilter === 'sv') chipsH += '<div class="cm-entry"><span>🔀 旧「キャリア」のマスターはサブコンに統合しました（元のデータは読み取り専用で残しています）。キャリアは、サブコンの種別（FCL／LCL／AIR／RORO／在来船 CARRIER）で見分けます。</span><button type="button" class="cm-entry-btn" onclick="statsShowCarrierMigrationReport()">移行の状況を確認する（読み取りのみ）</button></div>';
    // 港を見ているときだけ：国がまだ付いていない港へ、国の候補を提案する
    if (_masterFieldFilter === 'port') chipsH += '<div class="cm-entry"><span>🌐 過去の案件で使った港を、国つきで一括登録できます。登録済みの港には、国を自動で付けられます（将来は国ごとのルールを見積で参照できるようにします）。</span><button type="button" class="cm-entry-btn" onclick="statsShowPortCountryAssist()">港を一括登録・国を自動で付ける（候補を確認）</button></div>' +
      '<div class="cm-entry"><span>📦 主要な港（日本・アジア・欧米など約 430 件）を、国ごとに選んでまとめて登録できます（英語名＋日本語の別名＋国）。</span><button type="button" class="cm-entry-btn" onclick="statsShowPortPreset()">港名のプリセットを登録</button></div>';
    // 並び順（名前順／種別・タグごと／所属グループごと）。サブコン・キャリアは「所属グループごと」も選べる
    const _hasGroup = _masterFieldFilter === 'sv' || _masterFieldFilter === 'carrier' || _masterFieldFilter === 'agent';
    if (_SUB_FILTER[_masterFieldFilter] || _hasGroup) {
      if (_masterSort === 'tag' && !_SUB_FILTER[_masterFieldFilter]) _masterSort = 'name';
      if ((_masterSort === 'group' || _masterSort === 'area') && !_hasGroup) _masterSort = 'name';
      if (_masterSort === 'deal' && _masterFieldFilter !== 'customer') _masterSort = 'name';
      const sbtn = (m, label) => `<button class="master-filter-chip master-sort-chip${_masterSort === m ? ' is-active' : ''}" onclick="statsMasterSetSort('${m}')">${label}</button>`;
      chipsH += '<div class="master-filter-chips master-sort-chips"><span class="master-type-chips-label">並び順：</span>' + sbtn('name', '名前順') +
        (_SUB_FILTER[_masterFieldFilter] ? sbtn('tag', _SUB_FILTER[_masterFieldFilter].label + 'ごとにまとめる') : '') +
        (_masterFieldFilter === 'customer' ? sbtn('deal', '🤝 取引形態ごとにまとめる') : '') +
        (_hasGroup ? sbtn('group', '🏢 所属グループごとにまとめる') + sbtn('area', '📍 得意エリアごとにまとめる') : '') + '</div>';
    }

    // 個別マスターと同義グループを 1 つの表にまとめる。別名を足しても行が別の表へ移らず、
    // 代表の行の「別名・略称」にそのまま付く（種別→名前の順なので、行の位置も変わらない）
    _cardMode = _masterFieldFilter === 'sv' || _masterFieldFilter === 'customer' || _masterFieldFilter === 'agent';
    let rowsAll = [
      ...entries.map(m => ({ kind: 'ind', field: m.field, name: m.value, m })),
      ...synFiltered.map(g => ({ kind: 'grp', field: g.field, name: g.canonical, g })),
    ].sort((a, b) => (labels[a.field] || a.field).localeCompare(labels[b.field] || b.field) || _idxCmp(a, b));
    // 検索（種別の絞り込みのあとに、さらに絞る）
    const _terms = _qNorm(_masterQuery).split(/\s+/).filter(Boolean);
    _masterHitCount = null;
    if (_terms.length) {
      rowsAll = rowsAll.filter(r => { const t = _masterSearchText(r.field, r.name, r.kind === 'grp' ? (r.g.aliases || []) : []); return _terms.every(x => t.includes(x)); });
      _masterHitCount = rowsAll.length;
    }

    // 画面の上に縦に積んでいたお知らせ（表記ゆれチェック・取引ルールの再確認・移行の案内・申請）を「📋 今日やること」の 1 枚にまとめる（Design 29・案B ②）。
    // 件数のタイルは上に残し、本体は開閉できる（承認待ちがあるときは開いて始まる・選んだ開閉は覚える）。DOM・id（#driftCard など）は不変。
    const _todoBody = '<div id="driftCard" class="drift-card"></div>' + _crStaleNotice() + (typeof window.masterTopNoticeHtml === 'function' ? window.masterTopNoticeHtml() : '') + _requestsHtml();
    const _pendN = _approvalOn() ? (_isAdmin() ? _reqs.filter(r => r.status === 'pending').length : _reqs.filter(r => r.requested_by === _me() && r.status === 'pending').length) : 0;
    if (_todoOpen === null) _todoOpen = _pendN > 0;
    const headH = _masterHeadHtml(totalCount, allSyn.length) +
      '<div id="mhTodo" class="mh-todo' + (_todoOpen ? '' : ' is-closed') + '"><button type="button" class="mh-todo-h" aria-expanded="' + _todoOpen + '" onclick="statsMhTodoToggle()">📋 今日やること' + (_pendN ? ' <span class="mh-todo-n">' + (_isAdmin() ? '承認待ち ' : '申請中 ') + _pendN + '</span>' : '') + '<span class="mh-todo-c">' + (_todoOpen ? '▲ 閉じる' : '▼ 開く（表記ゆれチェック・申請・お知らせ）') + '</span></button><div class="mh-todo-b">' + _todoBody + '</div></div>';
    if (!rowsAll.length) {
      _masterSetHtml(e, headH + formH + chipsH + (_terms.length
        ? '<p class="stats-empty">「' + _esc(_masterQuery.trim()) + '」に一致するマスターはありません。<br><button type="button" class="master-type-preset" onclick="statsMasterClearQuery()">検索をクリア</button>（種別の絞り込みも確認してください）</p>'
        : '<p class="stats-empty">マスター登録はまだありません。<br>上の「＋ マスターを新規登録」から追加できます。「🔧 名前の整理」の画面からも、案件で使った名前をそのまま登録できます。</p>'));
      return;
    }
    const usageDesc = {
      sv:       '見積行のサブコン欄で入力補完候補に表示されます。',
      carrier:  '幹線輸送（本船・航路）のキャリア欄で入力補完候補に表示されます。',
      nm:       '見積行の品名欄で入力補完候補に表示されます。',
      un:       '見積行の単位欄で入力補完候補に表示されます。',
      customer: 'お客様名欄で入力補完候補に表示されます。',
      port:     'POL / POD / Via 港欄で入力補完候補に表示されます。',
    };
    const _indHelp = document.documentElement.classList.contains('theme-industry') ? '' : ' open';   // Industry は畳む（現行は従来どおり開く）
    let h = '<details class="master-help"' + _indHelp + '><summary>✅ マスターとは？</summary>' +
            '<div class="stats-master-info">' +
            '<ul class="stats-master-usage-list">' +
            Object.entries(usageDesc)
              .filter(([f]) => _masterFieldFilter === 'all' || f === _masterFieldFilter)
              .map(([f, desc]) => `<li><b>${labels[f] || f}</b>：${desc}</li>`).join('') +
            '<li><b>エイリアス是正</b>：過去データの表記ゆれを一括置換する際の「マスター名」の候補として参照できます。</li>' +
            '</ul>' +
            `<p class="stats-master-info-note"><b>マスター＝チームで使う正しい名前。略称・英語表記・表記ゆれは「別名」として足すと、同じものとして集計・入力補完されます。</b>（チーム全員で共有）</p>` +
            `<p class="stats-master-info-note">「☆ 登録」でマスターに追加、再クリックで解除できます。</p>` +
            `<p class="stats-master-info-note">「＋ 別名」で、略称・英語表記などをマスターの別名として登録できます（⭐の行）。別名の件数はマスターに合算され、入力補完にも反映されます。別名は独立した行にはならず、マスターの行に表示されます。${cloudOn ? '（チーム共有）' : '（このブラウザに保存）'}</p>` +
            '</div></details>' +
            '<table class="stats-table master-table' + (_cardMode ? ' master-grid' : '') + '"><thead><tr>' +
            '<th>種別</th><th>マスター名</th><th>別名・略称（英語表記・省略形）</th><th class="ops">操作</th>' +
            '</tr></thead><tbody>';
    const _emitRow = r => {
      const addBtn = (f, v) => `<button class="stats-master-abbrev-add" onclick="statsMasterAddAbbrev('${_ea(f)}','${_ea(v)}')">＋ 別名</button>`;
      if (r.kind === 'grp') {
        const g = r.g;
        const isUnit  = g.field === 'un';
        const delAlias = (a) => isUnit
          ? `statsUnitRemoveAlias('${_ea(a)}','${_ea(g.canonical)}')`
          : `synRemoveAlias('${_ea(g.field)}','${_ea(a)}','${_ea(g.canonical)}')`;
        const chips = (g.aliases || []).map(a => `<span class="stats-syn-member">${_esc(a)}<button class="ua-chip-del" title="別名から外す" onclick="${delAlias(a)}">✕</button></span>`).join('');
        const gBadge = _mdBadge(g.field, g.canonical), gKey = g.field + '\u0001' + g.canonical;
        h += `<tr class="stats-syn-row${r.viaDepth ? ' master-via-child' : ''}${_openCards.has(gKey) ? ' is-open' : ''}" data-mfield="${_eav(g.field)}" data-mvalue="${_eav(g.canonical)}"${_dealKeyOf(g.field, g.canonical) ? ` data-deal="${_dealKeyOf(g.field, g.canonical)}"` : ''}${r.viaDepth ? ` data-via-depth="${r.viaDepth}"` : ''}><td>${labels[g.field] || g.field}</td>` +
             `<td class="stats-val">${_viaMark(r)}<span class="ua-star">⭐</span>${_nameToggle(g.canonical, gBadge, gKey)}${_crChip(g.field, g.canonical)}${_mnChip(g.field, g.canonical)}${_ccChip(g.field, g.canonical)}${gBadge}</td>` +
             `<td class="stats-master-abbrev-cell">${chips}${addBtn(g.field, g.canonical)}</td>` +
             `<td class="ops"><button class="stats-master-merge" title="このマスターを別のマスターの別名にまとめる（別名ごと移動）" onclick="statsSynMergePicker('${_ea(g.field)}','${_ea(g.canonical)}',this)">他のマスターにまとめる</button>` +
             `<button class="stats-master-rename" title="マスター名を変更（旧名称は別名として残ります）" onclick="statsMasterRename('${_ea(g.field)}','${_ea(g.canonical)}')">✏️ 名称変更</button>` +
             _mdDetailBtn(g.field, g.canonical) +
             `<button type="button" class="master-ops-more more" aria-haspopup="menu" title="その他の操作（別名をすべて外す）" onclick="statsOpsMenu(this,'group','${_ea(g.field)}','${_ea(g.canonical)}')">⋯</button></td></tr>`;
      } else {
        const m = r.m;
        const mBadge = _mdBadge(m.field, m.value), mKey = m.field + '\u0001' + m.value;
        const mCls = [r.viaDepth ? 'master-via-child' : '', _openCards.has(mKey) ? 'is-open' : ''].filter(Boolean).join(' ');
        h += `<tr data-mfield="${_eav(m.field)}" data-mvalue="${_eav(m.value)}"${_dealKeyOf(m.field, m.value) ? ` data-deal="${_dealKeyOf(m.field, m.value)}"` : ''}${mCls ? ` class="${mCls}"` : ''}${r.viaDepth ? ` data-via-depth="${r.viaDepth}"` : ''}>` +
             `<td>${labels[m.field] || m.field}</td>` +
             `<td class="stats-val">${_viaMark(r)}${_nameToggle(m.value, mBadge, mKey)}${_crChip(m.field, m.value)}${_mnChip(m.field, m.value)}${_ccChip(m.field, m.value)}${mBadge}</td>` +
             `<td class="stats-master-abbrev-cell">${addBtn(m.field, m.value)}</td>` +
             `<td class="ops">${_mdDetailBtn(m.field, m.value)}${(_approvalOn() ? _isAdmin() : m.isMine) ? `<button type="button" class="master-ops-more more" aria-haspopup="menu" title="その他の操作（解除）" onclick="statsOpsMenu(this,'master','${_ea(m.field)}','${_ea(m.value)}')">⋯</button>` : ''}</td>` +
             `</tr>`;
      }
    };
    if (_masterSort === 'deal' && _masterFieldFilter === 'customer') {
      // 取引形態ごとにまとめる（荷主→同業者→その他→未設定の順。件数つきの見出し行）
      _DEAL_DEFS.forEach(([k, label, ico]) => {
        const list = rowsAll.filter(x => _dealKeyOf(x.field, x.name) === k);
        if (!list.length) return;
        h += `<tr class="master-tag-group-row mtg-deal" data-deal="${k}"><td colspan="4"><span class="mtg-name">${ico} ${_esc(label)}</span><span class="mtg-count">${list.length}社</span></td></tr>`;
        list.forEach(_emitRow);
      });
    } else if (_masterSort === 'tag' && _SUB_FILTER[_masterFieldFilter]) {
      // 種別・タグごとにまとめて表示。複数のタグを持つものは、それぞれのタグの下に出す（タグなしは最後）
      const groups = new Map(); const none = [];
      rowsAll.forEach(r => {
        const t = _svTypesOf(r.name);
        if (!t.length) { none.push(r); return; }
        t.forEach(x => { if (_masterSvType && _masterSvType !== _SV_NONE && x !== _masterSvType) return; if (!groups.has(x)) groups.set(x, []); groups.get(x).push(r); });
      });
      const head = (label, n) => `<tr class="master-tag-group-row"><td colspan="4"><span class="mtg-name">🏷 ${_esc(label)}</span><span class="mtg-count">${n}件</span></td></tr>`;
      if (_SUB_FILTER[_masterFieldFilter].country) {
        // 国ごと：小地域の見出し（UN M.49）の下に、国ごとの見出しと行を並べる（地域の並びは大陸→小地域の順）
        const subOrder = (window.COUNTRY_SUBREGIONS || []).map(x => x.key), contOrder = (window.COUNTRY_CONTINENTS || []).map(x => x.key);
        const regOf = code => window.countryRegion ? window.countryRegion(code) : null;
        const keyOf = code => { const r = regOf(code); return r ? contOrder.indexOf(r.continent) * 100 + subOrder.indexOf(r.sub) : 9999; };
        const subJa = k => ((window.COUNTRY_SUBREGIONS || []).find(x => x.key === k) || { ja: 'その他' }).ja;
        const contJa = k => ((window.COUNTRY_CONTINENTS || []).find(x => x.key === k) || { ja: '' }).ja;
        const arr = [...groups.entries()].sort((a, b) => keyOf(a[0]) - keyOf(b[0]) || _subLabel(_masterFieldFilter, a[0]).localeCompare(_subLabel(_masterFieldFilter, b[0]), 'ja'));
        const subTotal = {}; arr.forEach(([c, list]) => { const r = regOf(c); const k = r ? r.sub : 'ZZ'; subTotal[k] = (subTotal[k] || 0) + list.length; });
        let lastSub = null;
        arr.forEach(([c, list]) => {
          const r = regOf(c), k = r ? r.sub : 'ZZ';
          if (k !== lastSub) { lastSub = k; h += `<tr class="master-tag-group-row mtg-region"><td colspan="4"><span class="mtg-name">🌏 ${_esc(subJa(k))}${r ? '（' + _esc(contJa(r.continent)) + '）' : ''}</span><span class="mtg-count">${subTotal[k]}件</span></td></tr>`; }
          h += head(_subLabel(_masterFieldFilter, c), list.length); list.forEach(_emitRow);
        });
      } else [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).forEach(([t, list]) => { h += head(_subLabel(_masterFieldFilter, t), list.length); list.forEach(_emitRow); });
      if (none.length) { h += head(_SUB_FILTER[_masterFieldFilter].label + 'なし', none.length); none.forEach(_emitRow); }
    } else if (_masterSort === 'area' && _hasGroup) {
      // 得意エリアごとにまとめる（国内は日本の地方、海外は小地域の見出し。複数のエリアを持つ会社は、それぞれの下に出す。エリア未設定は最後）
      const groups = new Map(); const none = [];
      rowsAll.forEach(r => {
        const ks = _areasOf(_masterFieldFilter, r.name);
        if (!ks.length) { none.push(r); return; }
        [...new Set(ks.map(k => window.areaGroupKey(k)))].forEach(g => { if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); });
      });
      const order = ['JP'].concat((window.AREA_JP || []).map(a => a.key), (window.COUNTRY_SUBREGIONS || []).map(x => x.key), ['ZZ']);
      const head = (g, n) => `<tr class="master-tag-group-row"><td colspan="4"><span class="mtg-name">${window.areaKind(g) === 'DOM' ? '🇯🇵' : '🌏'} ${_esc(g === 'ZZ' ? 'その他の海外' : window.areaLabel(g))}</span><span class="mtg-count">${n}社</span></td></tr>`;
      [...groups.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).forEach(([g, list]) => { h += head(g, list.length); list.forEach(_emitRow); });
      if (none.length) { h += `<tr class="master-tag-group-row"><td colspan="4"><span class="mtg-name">📍 エリア未設定</span><span class="mtg-count">${none.length}社</span></td></tr>`; none.forEach(_emitRow); }
    } else if (_masterSort === 'group' && _hasGroup) {
      // 所属グループごとにまとめる（傘下の会社を 1 つの見出しの下に。グループなしは最後）
      const groups = new Map(); const none = [];
      rowsAll.forEach(r => { const g = _groupOfName(_masterFieldFilter, r.name); if (!g) { none.push(r); return; } if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); });
      const head = (label, n) => `<tr class="master-tag-group-row"><td colspan="4"><span class="mtg-name">🏢 ${_esc(label)}</span><span class="mtg-count">${n}社</span></td></tr>`;
      [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).forEach(([g, list]) => { h += head(g, list.length); list.forEach(_emitRow); });
      if (none.length) { h += head('グループなし', none.length); none.forEach(_emitRow); }
    } else {
      // お客様：同業者の先のお客様は、その同業者の行の直下に（字下げして）並べる。同業者が絞り込みで出ていないときは通常の行として出す
      const isCust = r => r.field === 'customer';
      const byName = new Map(rowsAll.filter(isCust).map(r => [r.name, r]));
      const via = r => window.mdViaOf(r.name);
      const kids = new Map();
      rowsAll.forEach(r => { if (!isCust(r)) return; const v = via(r); if (v && v !== r.name && byName.has(v)) { if (!kids.has(v)) kids.set(v, []); kids.get(v).push(r); } });
      if (!kids.size) rowsAll.forEach(_emitRow);
      else {
        const done = new Set();
        // カード表示のときは、同業者のカードの中に先のお客様のカードを入れ子で入れる（何段でも）。リスト表示は従来どおり直下に字下げ
        const walk = (r, depth) => {
          if (done.has(r.name) && isCust(r)) return;
          if (isCust(r)) done.add(r.name);
          r.viaDepth = depth;
          const cs = kids.get(r.name) || [];
          if (!_cardMode || !cs.length) { _emitRow(r); cs.forEach(c => walk(c, depth + 1)); return; }
          const saved = h; h = ''; _emitRow(r); const own = h; h = '';
          cs.forEach(c => walk(c, depth + 1));
          const inner = h; h = saved;
          if (!inner) { h += own; return; }
          h += own.replace('<tr ', '<tr data-nest="1" ').replace(/<\/tr>\s*$/, `<td class="master-nest-cell"><div class="master-nest-title">👥 先のお客様 ${cs.length}社</div><table class="master-nest"><tbody>${inner}</tbody></table></td></tr>`);
        };
        rowsAll.forEach(r => { if (isCust(r) && via(r) && byName.has(via(r)) && via(r) !== r.name) return; walk(r, 0); });
        rowsAll.forEach(r => { if (isCust(r) && !done.has(r.name)) walk(r, 0); });   // 循環などで取りこぼした行
      }
    }
    _masterSetHtml(e, headH + formH + chipsH + h + '</tbody></table>');
  }

  // マスタータブから単位同義グループを操作した際、マスター画面も再描画する薄いラッパ
  window.statsUnitRemoveGroup = function (canonical) {
    if (typeof window.uaRemoveGroup === 'function') window.uaRemoveGroup(canonical);
    if (typeof window.statsRerenderActive === 'function') window.statsRerenderActive();
  };
  window.statsUnitRemoveAlias = function (alias, canonical) {
    if (typeof window.uaRemoveAlias === 'function') window.uaRemoveAlias(alias, canonical);
    if (typeof window.statsRerenderActive === 'function') window.statsRerenderActive();
  };

  // 同義グループの「解除」：誤クリック防止のため、影響内容を明示した確認ダイアログを挟む
  window.statsConfirmRemoveGroup = async function (field, canonical) {
    const isUnit = field === 'un';
    const g = isUnit
      ? (typeof window.uaGetGroups === 'function' ? window.uaGetGroups() : []).find(x => x.canonical === canonical)
      : (typeof window.synGetGroups === 'function' ? window.synGetGroups(field) : []).find(x => x.canonical === canonical);
    const aliases = (g && g.aliases) || [];
    const aliasInfo = aliases.length
      ? `別名 ${aliases.length} 件（${aliases.slice(0, 5).join('、')}${aliases.length > 5 ? ' ほか' : ''}）が外れ、`
      : '';
    const ok = await window.uiConfirm({
      title: '別名をすべて外しますか？',
      lines: [`⭐「${canonical}」の別名の登録をすべて外します（マスター自体は残ります）。`,
              `${aliasInfo}件数の合算・入力補完への反映が無効になります。`,
              '見積データそのものは削除されません。'],
      irreversible: '外した別名は元に戻りません（「＋ 別名」で作り直せます）。',
      okLabel: '外す', danger: true,
    });
    if (!ok) return;
    if (isUnit) {
      if (typeof window.uaRemoveGroup === 'function') window.uaRemoveGroup(canonical);
      if (typeof window.statsRerenderActive === 'function') window.statsRerenderActive();
    } else if (typeof window.synRemoveGroup === 'function') {
      await window.synRemoveGroup(field, canonical);
    }
  };

  // マスター管理: 代表を新規登録（実データに無い名称も可）
  window.statsMasterAddCanonical = async function () {
    const fSel = document.getElementById('masterNewField');
    const inp  = document.getElementById('masterNewValue');
    if (!fSel || !inp) return;
    const field = fSel.value;
    const value = (inp.value || '').trim();
    // 承認制のメンバー：登録ではなく「申請」（名前・詳細・メモを管理者へ。承認すると詳細ごとマスターになる）
    if (_approvalOn() && !_isAdmin()) {
      const t = (m, ty) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, ty || 'success', ty === 'warn' ? 5000 : undefined); };
      if (!value) { t('名前を入力してください', 'warn'); inp.focus(); return; }
      if (field !== 'un' && _voteInfo(field, value).total > 0) { t('「' + value + '」はすでにマスターに登録されています', 'info'); return; }
      const dts = field === 'un' ? {} : _mdCollectDetails(field);
      const noteEl = document.getElementById('masterNewNote');
      const ok = await _request(field, value, '', { details: dts, note: noteEl ? noteEl.value.trim() : '' });
      if (!ok) return;
      const more = document.getElementById('masterNewMore');
      if (more && more.checked) {
        inp.value = ''; if (noteEl) noteEl.value = ''; inp.focus();
        if (window.modalGuard) window.modalGuard.reset(_regModalEl());
        const sel = document.getElementById('masterNewField'); if (sel) sel.dispatchEvent(new Event('change'));
      } else window.statsMasterCloseRegister();
      _rerenderMasters();
      return;
    }
    const toast = (msg, t) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(msg, t || 'success', t === 'warn' ? 5000 : undefined); };
    if (!value) { toast('マスター名を入力してください', 'warn'); inp.focus(); return; }
    // 1. マスターに登録（承認制のメンバーは申請になる）
    if (field === 'un') {
      if (typeof window.uaSetCanonical === 'function') window.uaSetCanonical(value);
    } else if (typeof window.synSetCanonical === 'function') {
      await window.synSetCanonical(field, value);
    }
    // 2. 入力した詳細を保存（マスターとして登録できたときだけ。1 つも入力が無ければ何も書かない）
    const registered = field === 'un' || (typeof window.statsGetMasters === 'function' && window.statsGetMasters().some(x => x.field === field && x.value === value))
      || (typeof window.synGetGroups === 'function' && window.synGetGroups(field).some(g => g.canonical === value));
    if (!registered) { toast('マスターに登録できませんでした（承認制の場合は申請になります）', 'warn'); return; }
    let detailSaved = true;
    const schema = (window.MD_SCHEMA && window.MD_SCHEMA[field]) || [];
    const hasInput = schema.length > 0;
    if (hasInput) {
      detailSaved = !!(await window.statsSaveMasterDetail(field, value));
      if (!detailSaved) { toast('詳細を保存できませんでした。入力内容は残してあります（名前だけはマスターに登録済みです）', 'warn'); return; }
    } else {
      toast('✅ 「' + value + '」をマスターに登録しました');
    }
    const more = document.getElementById('masterNewMore');
    if (more && more.checked) {
      inp.value = ''; inp.focus();
      const sel = document.getElementById('masterNewField'); if (sel) sel.dispatchEvent(new Event('change'));   // 詳細欄も空に戻す
      if (window.modalGuard) window.modalGuard.reset(_regModalEl());
    } else window.statsMasterCloseRegister();
    if (typeof window.statsRerenderActive === 'function') window.statsRerenderActive();
  };
  // マスター管理: 代表名を編集（リネーム）。旧名称は別名として残る
  window.statsMasterRename = async function (field, canonical) {
    const nv = window.prompt('新しいマスター名を入力してください。\n（旧名称「' + canonical + '」は別名として残ります）', canonical);
    if (nv == null) return;
    const v = nv.trim();
    if (!v || v === canonical) return;
    if (field === 'un') {
      if (typeof window.uaRenameCanonical === 'function') window.uaRenameCanonical(canonical, v);
    } else if (typeof window.synRenameCanonical === 'function') {
      await window.synRenameCanonical(field, canonical, v);
    }
    if (typeof window.statsRerenderActive === 'function') window.statsRerenderActive();
  };

  // マスター管理: 詳細情報フォームの開閉（customer/nm のみ）
  // 担当者1名分の入力行（氏名・電話番号・E-MAIL・その他連絡手段）
  // 宛先の敬称の選択肢（preview.js getRecipientHonor と同じ値。空＝自動）
  const _MD_HONOR_JA = [["", "様（自動）"], ["殿", "殿"], ["御中", "御中（会社あて）"], ["none", "付けない"]];
  const _MD_HONOR_EN = [["", "英語の敬称：Mr./Ms.（自動）"], ["Mr.", "Mr."], ["Ms.", "Ms."], ["Mrs.", "Mrs."], ["Dr.", "Dr."], ["none", "英語の敬称：付けない"]];
  function _mdContactRowHtml(c) {
    c = c || {};
    return `<div class="md-contact-row">` +
      `<input type="text" class="ar-input md-contact-name" placeholder="氏名" value="${_eav(c.name || '')}">` +
      `<input type="text" class="ar-input md-contact-dept" placeholder="所属部署・課（例：海外営業部 第2課）" value="${_eav(c.dept || '')}">` +
      `<input type="text" class="ar-input md-contact-title" placeholder="役職（例：課長）" value="${_eav(c.title || '')}">` +
      `<input type="text" class="ar-input md-contact-furi" placeholder="ふりがな（読みで入力補完）" title="ふりがな：見積の「ご担当者」欄で、読みのひらがなを入力すると氏名の候補に出ます" value="${_eav(c.furigana || '')}">` +
      `<input type="text" class="ar-input md-contact-phone" placeholder="電話番号" value="${_eav(c.phone || '')}">` +
      `<input type="text" class="ar-input md-contact-email" placeholder="E-MAIL" value="${_eav(c.email || '')}">` +
      `<input type="text" class="ar-input md-contact-other" placeholder="その他連絡手段" value="${_eav(c.other || '')}">` +
      `<input type="text" class="ar-input md-contact-location" placeholder="この担当者の所在地（支店・拠点・部署など）" title="担当者ごとの所在地：代表の所在地と違う拠点の担当者の場合に入力します" value="${_eav(c.location || '')}">` +
      `<span class="md-contact-en-h">御見積書の宛先（敬称・英語で出すとき）</span>` +
      `<select class="ar-input md-contact-honor" title="敬称：御見積書・メール本文の宛先で、氏名の後ろに付けます（見積ごとにも変えられます）">${_MD_HONOR_JA.map(([v, l]) => `<option value="${v}"${(c.honor || '') === v ? ' selected' : ''}>${_esc(l)}</option>`).join('')}</select>` +
      `<select class="ar-input md-contact-honoren" title="英語の敬称：英語で出すとき、氏名の前に付けます">${_MD_HONOR_EN.map(([v, l]) => `<option value="${v}"${(c.honorEn || '') === v ? ' selected' : ''}>${_esc(l)}</option>`).join('')}</select>` +
      `<input type="text" class="ar-input md-contact-nameen" placeholder="英語表記（例：Taro Yamada）" title="英語で出すとき、宛先にこの名前を出します" value="${_eav(c.nameEn || '')}">` +
      `<input type="text" class="ar-input md-contact-depten" placeholder="英語の部署（例：Sales Dept.）" value="${_eav(c.deptEn || '')}">` +
      `<input type="text" class="ar-input md-contact-titleen" placeholder="英語の役職（例：Manager）" value="${_eav(c.titleEn || '')}">` +
      `<button type="button" class="md-contact-del" title="この担当者を削除" onclick="this.closest('.md-contact-row').remove()">✕</button>` +
      `</div>`;
  }
  window.statsAddContactRow = function (containerId) {
    const wrap = document.getElementById(containerId);
    if (!wrap) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = _mdContactRowHtml({});
    wrap.appendChild(tmp.firstElementChild);
  };
  // 倉庫・配送先（お客様の拠点を複数件。名称・種別・住所・現地担当・電話・受入条件・備考）
  const _SITE_KINDS = ['倉庫', '配送先', '工場', '通関先', 'その他'];
  function _mdSiteRowHtml(c) {
    c = c || {};
    const opts = _SITE_KINDS.map(k => `<option value="${_eav(k)}"${c.kind === k ? ' selected' : ''}>${_esc(k)}</option>`).join('');
    return `<div class="md-site-row">` +
      `<input type="text" class="ar-input md-site-name" placeholder="名称（例：川崎倉庫・○○物流センター）" value="${_eav(c.name || '')}">` +
      `<select class="ar-input md-site-kind" title="種別">${opts}</select>` +
      `<input type="text" class="ar-input md-site-addr" placeholder="住所" value="${_eav(c.address || '')}">` +
      `<input type="text" class="ar-input md-site-contact" placeholder="現地担当者" value="${_eav(c.contact || '')}">` +
      `<input type="text" class="ar-input md-site-phone" placeholder="電話番号" value="${_eav(c.phone || '')}">` +
      `<input type="text" class="ar-input md-site-terms" placeholder="受入条件（例：受入 9-17時・予約要・11tまで・フォークリフト有）" value="${_eav(c.terms || '')}">` +
      `<input type="text" class="ar-input md-site-note" placeholder="備考" value="${_eav(c.note || '')}">` +
      `<button type="button" class="md-contact-del" title="この拠点を削除" onclick="this.closest('.md-site-row').remove()">✕</button>` +
      `</div>`;
  }
  window.statsAddSiteRow = function (containerId) {
    const wrap = document.getElementById(containerId);
    if (!wrap) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = _mdSiteRowHtml({});
    wrap.appendChild(tmp.firstElementChild);
  };
  // 得意エリアの入力（国内の地方／海外の小地域をボタンで選び、個別の国は候補から追加）
  function _mdAreaChipHtml(key) { return `<span class="stats-md-tag-chip stats-md-area-chip" data-area="${_eav(key)}">${_esc(window.areaLabel(key))}<button type="button" onclick="var w=this.closest('.master-detail-areas');this.parentElement.remove();statsSyncAreas(w)">✕</button></span>`; }
  window.statsSyncAreas = function (box) {
    if (!box) return;
    const sel = new Set(Array.from(box.querySelectorAll('.stats-md-area-chip')).map(c => c.dataset.area));
    box.querySelectorAll('.master-area-btn').forEach(b => { const on = sel.has(b.dataset.area); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  };
  function _mdAreasEditorHtml(id, s, selected) {
    if (!window.areaLabel) return '';
    const btn = (k, l) => `<button type="button" class="master-type-preset master-area-btn${selected.includes(k) ? ' on' : ''}" data-area="${_eav(k)}" aria-pressed="${selected.includes(k)}" onclick="statsToggleArea('${_ea(id)}','${_ea(k)}')">${_esc(l)}</button>`;
    const overseas = (window.COUNTRY_CONTINENTS || []).map(c => `<div class="master-area-row"><span class="master-area-label">${_esc(c.ja)}</span>` +
      (window.COUNTRY_SUBREGIONS || []).filter(x => x.continent === c.key).map(x => btn(x.key, x.ja)).join('') + '</div>').join('');
    const opts = (window.COUNTRY_LIST || []).map(c => `<option value="${_eav(c.ja + '（' + c.code + '）')}">`).join('');
    return `<div class="master-detail-areas"><span class="master-detail-contacts-label">${_esc(s.label)}（国内業者は日本のエリア、船会社・海外の業者は海外のエリアを選びます）</span>` +
      `<div id="${id}" class="master-tags-editor">${selected.map(_mdAreaChipHtml).join('')}</div>` +
      `<div class="master-area-group"><div class="master-area-row"><span class="master-area-label">🇯🇵 国内</span>${btn('JP', '日本全国')}${(window.AREA_JP || []).map(a => btn(a.key, a.ja)).join('')}</div>` +
      `<div class="master-area-title">🌏 海外（国連の地理区分）</div>${overseas}</div>` +
      `<span class="stats-syn-add-alias"><input type="text" class="stats-syn-add-input" id="${id}_input" list="${id}_list" placeholder="国を個別に追加（例：ベトナム）" autocomplete="off" onkeydown="if(event.key==='Enter'){event.preventDefault();statsAddAreaCountry('${_ea(id)}');}">` +
      `<datalist id="${id}_list">${opts}</datalist><button type="button" class="stats-syn-add-btn" onclick="statsAddAreaCountry('${_ea(id)}')">＋</button></span></div>`;
  }
  window.statsToggleArea = function (id, key) {
    const wrap = document.getElementById(id); if (!wrap) return;
    const ex = Array.from(wrap.querySelectorAll('.stats-md-area-chip')).find(c => c.dataset.area === key);
    if (ex) ex.remove(); else wrap.insertAdjacentHTML('beforeend', _mdAreaChipHtml(key));
    statsSyncAreas(wrap.closest('.master-detail-areas'));
  };
  window.statsAddAreaCountry = function (id) {
    const inp = document.getElementById(id + '_input'); if (!inp) return;
    const c = typeof window.findCountry === 'function' ? window.findCountry(inp.value) : null;
    if (!c) { if (inp.value.trim() && typeof window.quoteShowToast === 'function') window.quoteShowToast('「' + inp.value.trim() + '」は国の候補にありません', 'warn'); return; }
    const wrap = document.getElementById(id);
    if (!Array.from(wrap.querySelectorAll('.stats-md-area-chip')).some(x => x.dataset.area === c.code)) wrap.insertAdjacentHTML('beforeend', _mdAreaChipHtml(c.code));
    statsSyncAreas(wrap.closest('.master-detail-areas'));
    inp.value = '';
  };
  let _mdEditField = 'sv';
  // 種別などの「ひな形から選ぶ」ボタン列。ひな形のほか、チームの誰かが自由に追加した値も候補に出す（あとから種別を足せる）
  function _mdPresetChips(id, s, current) {
    const used = new Set();
    (typeof window.mdGetAll === 'function' ? window.mdGetAll(_mdEditField) : []).forEach(m => {
      const v = m.details && m.details[s.key];
      if (Array.isArray(v)) v.forEach(t => { if (t) used.add(t); });
    });
    const all = [...s.presets, ...[...used].filter(t => !s.presets.includes(t)).sort()];
    return `<div class="master-type-presets"><span class="master-type-presets-label">ひな形から選ぶ：</span>` +
      all.map(t => `<button type="button" class="master-type-preset" onclick="statsAddTagPreset('${_ea(id)}','${_ea(t)}')">${_esc(t)}</button>`).join('') + `</div>`;
  }
  window.statsAddTagPreset = function (containerId, value) {
    const inputEl = document.getElementById(containerId + '_input');
    if (!inputEl) return;
    inputEl.value = value;
    window.statsAddTagChip(containerId);
  };
  window.statsAddTagChip = function (containerId) {
    const inputEl = document.getElementById(containerId + '_input');
    const wrap = document.getElementById(containerId);
    if (!inputEl || !wrap) return;
    const v = (inputEl.value || '').trim();
    if (!v) return;
    const exists = Array.from(wrap.querySelectorAll('.stats-md-tag-chip'))
      .some(c => (c.childNodes[0]?.textContent || '').trim() === v);
    if (!exists) {
      const span = document.createElement('span');
      span.className = 'stats-md-tag-chip';
      span.innerHTML = `${_esc(v)}<button type="button" onclick="this.parentElement.remove()">✕</button>`;
      wrap.appendChild(span);
    }
    inputEl.value = '';
    inputEl.focus();
  };

  // 同業者の直下に出す行の目印（字下げ＋└）。深さ 1 つにつき 18px
  const _viaMark = r => r && r.viaDepth ? `<span class="master-via-mark" style="margin-left:${(r.viaDepth - 1) * 18}px" title="同業者の先のお客様">└</span>` : '';
  // 経由する同業者（先のお客様の側で選ぶ・1 社だけ）。候補は取引形態が「同業者」のお客様（自分と自分の先のお客様は除く）
  function _mdViaSelectHtml(id, s, self, cur) {
    const banned = new Set([self].concat(typeof window.mdViaDescendants === 'function' ? window.mdViaDescendants(self) : []));
    const fwd = window.MD_DEAL_FWD;
    const names = window.statsGetMasters().filter(m => m.field === 'customer').map(m => m.value)
      .filter(n => !banned.has(n) && (n === cur || ((window.mdGet('customer', n) || { details: {} }).details.dealType === fwd || (window.mdGet('customer', n) || { details: {} }).details.dealType === '海外代理店')));
    if (cur && !names.includes(cur)) names.push(cur);
    names.sort((a, b) => a.localeCompare(b, 'ja'));
    const opts = '<option value="">（なし）</option>' + names.map(n => `<option value="${_eav(n)}"${n === cur ? ' selected' : ''}>${_esc(n)}</option>`).join('');
    return `<label class="master-detail-label">${_esc(s.label)}<select id="${id}" class="ar-select" title="このお客様が、同業者（フォワーダー・代理店）のお客様のときに選びます。1 社だけ選べます。候補は、取引形態を「同業者」にしたお客様です">${opts}</select></label>`;
  }
  // 先のお客様（同業者の側で、その同業者のお客様を足す・外す）。すでに別の同業者に付いているお客様は候補に出さない（重複を防ぐ）
  function _mdViaChipHtml(name) { return `<span class="stats-md-tag-chip stats-md-via-chip" data-name="${_eav(name)}">${_esc(name)}<button type="button" onclick="this.parentElement.remove()">✕</button></span>`; }
  function _mdViaChildrenHtml(id, s, self) {
    const kids = typeof window.mdViaChildren === 'function' ? window.mdViaChildren(self) : [];
    return `<div class="master-detail-via"><span class="master-detail-contacts-label">${_esc(s.label)}</span>` +
      `<div id="${id}" class="master-tags-editor">${kids.map(_mdViaChipHtml).join('')}</div>` +
      `<span class="stats-syn-add-alias"><input type="text" class="stats-syn-add-input" id="${id}_input" list="${id}_list" placeholder="お客様の名前を選んで追加" autocomplete="off" onkeydown="if(event.key==='Enter'){event.preventDefault();statsAddViaChild('${_ea(id)}','${_ea(self)}');}">` +
      `<datalist id="${id}_list">${_viaCandidates(self).map(n => `<option value="${_eav(n)}">`).join('')}</datalist>` +
      `<button type="button" class="stats-syn-add-btn" onclick="statsAddViaChild('${_ea(id)}','${_ea(self)}')">＋</button></span>` +
      `<span class="master-detail-hint">先のお客様は 1 つの同業者にしか付けられません（すでに別の同業者に付いているお客様は出ません）。先がさらに同業者でも構いません</span></div>`;
  }
  function _viaCandidates(self) {
    const chain = new Set(typeof window.mdViaChain === 'function' ? window.mdViaChain(self) : []);
    return window.statsGetMasters().filter(m => m.field === 'customer').map(m => m.value).filter(n => {
      if (n === self || chain.has(n)) return false;
      const v = window.mdViaOf(n);
      return !v || v === self;
    }).sort((a, b) => a.localeCompare(b, 'ja'));
  }
  window.statsAddViaChild = function (id, self) {
    const inp = document.getElementById(id + '_input'), wrap = document.getElementById(id);
    if (!inp || !wrap) return;
    const n = inp.value.trim(); if (!n) return;
    const warn = m => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, 'warn', 5000); };
    const known = window.statsGetMasters().some(m => m.field === 'customer' && m.value === n);
    if (!known) { warn('「' + n + '」はお客様のマスターにありません。先にマスターへ登録してください'); return; }
    if (n === self) { warn('自分自身は先のお客様にできません'); return; }
    const v = window.mdViaOf(n);
    if (v && v !== self) { warn('「' + n + '」はすでに「' + v + '」の先のお客様です（1 つの同業者にしか付けられません）'); return; }
    if (window.mdViaChain(self).includes(n)) { warn('「' + n + '」は、この同業者の上位にあたるため先のお客様にできません'); return; }
    if (!Array.from(wrap.querySelectorAll('.stats-md-via-chip')).some(c => c.dataset.name === n)) wrap.insertAdjacentHTML('beforeend', _mdViaChipHtml(n));
    inp.value = '';
  };

  // 詳細フォームの入力欄（種別ごとのひな形 MD_SCHEMA から）。詳細ポップアップと、新規登録モーダルの両方で使う
  function _mdFieldsHtml(field, value, details) {
    const schema = (window.MD_SCHEMA && window.MD_SCHEMA[field]) || [];
    return schema.map(s => {
      const id = 'md_' + s.key;
      if (s.contacts) {
        // 旧・単一担当者フィールド（details.contact）からの非破壊移行：
        // まだ新形式のデータが無ければ、1件目として表示するだけ（保存時に新形式へ統一）
        let list = typeof window.mdContactsOf === 'function' ? window.mdContactsOf(details).slice() : (Array.isArray(details[s.key]) ? details[s.key].slice() : []);
        if (!list.length) list = [{}];
        return `<div class="master-detail-contacts">` +
          `<span class="master-detail-contacts-label">${s.label}</span>` +
          `<div id="${id}" class="master-contacts-editor">${list.map(_mdContactRowHtml).join('')}</div>` +
          `<div class="master-contact-acts"><button type="button" class="master-contact-add" onclick="statsAddContactRow('${id}')">＋ 担当者を追加</button>` +
          `<button type="button" class="master-contact-sig" onclick="mcOpen('${id}','sig')" title="メールの署名を貼り付けると、氏名・部署・電話などに振り分けます（AI は使いません）">✍️ 署名から追加</button>` +
          `<button type="button" class="master-contact-card" onclick="mcOpen('${id}','card')" title="名刺の写真を AI で読み取ります（管理者が利用開始の確認を済ませると使えます）">📇 名刺を AI で読む</button></div>` +
          `</div>`;
      }
      if (s.sites) {
        const list = Array.isArray(details[s.key]) && details[s.key].length ? details[s.key] : [{}];
        return `<div class="master-detail-contacts master-detail-sites">` +
          `<span class="master-detail-contacts-label">${s.label}</span>` +
          `<div id="${id}" class="master-contacts-editor">${list.map(_mdSiteRowHtml).join('')}</div>` +
          `<button type="button" class="master-contact-add" onclick="statsAddSiteRow('${id}')">＋ 拠点を追加</button>` +
          `</div>`;
      }
      if (s.areas) return _mdAreasEditorHtml(id, s, Array.isArray(details[s.key]) ? details[s.key] : []);
      if (s.via) return _mdViaSelectHtml(id, s, value, (typeof window.mdViaOf === 'function' ? window.mdViaOf(value) : '') || details[s.key] || '');
      if (s.children) return _mdViaChildrenHtml(id, s, value);
      if (s.twin) return typeof window.mtTwinFieldHtml === 'function' ? window.mtTwinFieldHtml(id, s, field, value, details) : '';   // お客様とサブコンを兼ねる会社（master-twin.js）
      if (s.agency) return typeof window.maAgencyFieldHtml === 'function' ? window.maAgencyFieldHtml(id, s, field, value, details) : '';   // 代理している船会社（master-agency.js）
      if (s.agentsView) return typeof window.maAgentsViewHtml === 'function' ? window.maAgentsViewHtml(id, s, field, value) : '';     // 日本での代理店（読むだけ）
      if (s.tags) {
        const list = Array.isArray(details[s.key]) ? details[s.key] : [];
        const chips = list.map(t => `<span class="stats-md-tag-chip">${_esc(t)}<button type="button" onclick="this.parentElement.remove()">✕</button></span>`).join('');
        return `<div class="master-detail-tags">` +
          `<span class="master-detail-contacts-label">${s.label}</span>` +
          `<div id="${id}" class="master-tags-editor">${chips}</div>` +
          (s.presets ? _mdPresetChips(id, s, list) : '') +
          `<span class="stats-syn-add-alias">` +
            `<input type="text" class="stats-syn-add-input" id="${id}_input" placeholder="${_eav(s.addPlaceholder || 'タグを追加')}" ` +
              `onkeydown="if(event.key==='Enter'){event.preventDefault();statsAddTagChip('${id}');}">` +
            `<button type="button" class="stats-syn-add-btn" onclick="statsAddTagChip('${id}')">＋</button>` +
          `</span></div>`;
      }
      if (s.options) {
        const cur = details[s.key] || '';
        const opts = s.options.map(o =>
          `<option value="${_eav(o.value)}"${o.value === cur ? ' selected' : ''}>${_esc(o.label)}</option>`).join('');
        return `<label class="master-detail-label">${s.label}<select id="${id}" class="ar-select">${opts}</select></label>`;
      }
      if (s.country) {
        // 国：候補（国名＋国コード）から選ぶ。保存は国コード。表示は日本語名
        const cur = details[s.key] || '';
        const opts = (window.COUNTRY_LIST || []).map(c => `<option value="${_eav(c.ja + '（' + c.code + '）')}">${_esc(c.en)}</option>`).join('');
        return `<label class="master-detail-label">${s.label}<input id="${id}" class="ar-input" type="text" list="${id}_list" value="${_eav(cur ? (window.countryLabel ? window.countryLabel(cur) : cur) : '')}"${s.placeholder ? ` placeholder="${_eav(s.placeholder)}"` : ''} autocomplete="off" />` +
          `<datalist id="${id}_list">${opts}</datalist></label>`;
      }
      if (s.refer) {
        // 紹介元：お客様・サブコンのマスター名を候補に出す（人の名前など、マスターに無いものも自由に入力できる）
        const names = new Set();
        ['customer', 'sv'].forEach(f => (typeof window.mdGetAll === 'function' ? window.mdGetAll(f) : []).forEach(m => names.add(m.value)));
        (typeof window.statsGetMasters === 'function' ? window.statsGetMasters() : []).filter(m => m.field === 'customer' || m.field === 'sv' || m.field === 'agent').forEach(m => names.add(m.value));
        names.delete(value);
        return `<label class="master-detail-label">${s.label}<input id="${id}" class="ar-input" type="text" list="${id}_list" value="${_eav(details[s.key] || '')}"${s.placeholder ? ` placeholder="${_eav(s.placeholder)}"` : ''} autocomplete="off" />` +
          `<datalist id="${id}_list">${[...names].sort((a, b) => a.localeCompare(b, 'ja')).map(v => `<option value="${_eav(v)}">`).join('')}</datalist></label>`;
      }
      if (s.suggest) {
        // 入力済みの値を候補に出す（所属グループなど。表記ゆれを防ぐ）
        const used = new Set();
        (typeof window.mdGetAll === 'function' ? window.mdGetAll(field) : []).forEach(m => { const v = m.details && m.details[s.key]; if (v) used.add(String(v).trim()); });
        return `<label class="master-detail-label">${s.label}<input id="${id}" class="ar-input" type="text" list="${id}_list" value="${_eav(details[s.key] || '')}"${s.placeholder ? ` placeholder="${_eav(s.placeholder)}"` : ''} autocomplete="off" />` +
          `<datalist id="${id}_list">${[...used].sort().map(v => `<option value="${_eav(v)}">`).join('')}</datalist></label>`;
      }
      return s.textarea
        ? `<label class="master-detail-label">${s.label}<textarea id="${id}" class="ar-input master-detail-textarea" rows="2">${_esc(details[s.key] || '')}</textarea></label>`
        : `<label class="master-detail-label">${s.label}<input id="${id}" class="ar-input" type="text" value="${_eav(details[s.key] || '')}"${s.placeholder ? ` placeholder="${_eav(s.placeholder)}"` : ''} /></label>`;
    }).join('');
  }
  window.statsToggleMasterDetail = function (field, value, btn) {
    // 詳細は画面いっぱいに広がらないよう、ポップアップ（モーダル）で開く（2026-10）
    window.statsCloseMasterDetail();
    const schema = (window.MD_SCHEMA && window.MD_SCHEMA[field]) || [];
    _mdEditField = field;
    const existing = (typeof window.mdGet === 'function') ? window.mdGet(field, value) : null;
    const details = (existing && existing.details) || {};
    const fieldsHtml = _mdFieldsHtml(field, value, details);
    const row = document.createElement('div');
    row.id = 'mdDetailModal';
    row.className = 'md-modal-overlay';
    row.setAttribute('role', 'dialog'); row.setAttribute('aria-modal', 'true');
    row.innerHTML = `<div class="md-modal"><div class="md-resize" role="separator" aria-orientation="vertical" title="ドラッグで幅を変更（ダブルクリックで元に戻す）"></div><div class="md-modal-head"><h3>📇 ${_esc(_FIELD_LABEL[field] || field)}　${_esc(value)}</h3>` +
      (field === 'customer' && typeof window.customerCardBtnHtml === 'function' ? window.customerCardBtnHtml(value, 'md-card-btn', '🪪 お客様カード') : '') +
      `<button type="button" class="md-modal-close" title="閉じる（Esc）" onclick="statsCloseMasterDetail()">✕</button></div>` +
      `<div class="md-modal-body"><div class="master-detail-form">${fieldsHtml}` +
      `<div class="master-detail-actions">` +
      `<button class="master-detail-save" onclick="statsSaveMasterDetail('${_ea(field)}','${_ea(value)}')">💾 保存</button>` +
      (existing ? `<button class="master-detail-del" onclick="statsDeleteMasterDetail('${_ea(field)}','${_ea(value)}')">削除</button>` : '') +
      // 🔀 種類を変える（お客様・サブコン・代理店のどの向きにも・2026-12・管理者だけ・js/master-agent.js）
      (typeof window.maKindBtnHtml === 'function' ? window.maKindBtnHtml(field, value) : '') +
      `</div></div>` +
      `<div class="master-attach-box" data-field="${_esc(field)}" data-value="${_esc(value)}">` +
        `<div class="master-attach-hdr"><span>📎 添付ファイル（保管期限なし）</span>` +
          `<label class="master-attach-upload-btn">＋ ファイルを追加` +
            `<input type="file" multiple hidden onchange="mdAttachUpload('${_ea(field)}','${_ea(value)}',this.files);this.value='';"></label>` +
        `</div>` +
        `<div class="master-attach-list" id="mdAttachList"><span class="master-attach-loading">読み込み中…</span></div>` +
        `<div class="master-attach-drop" aria-hidden="true">📥 ここにファイルをドラッグ＆ドロップして追加（複数可・25MBまで）</div>` +
      `</div>` +
      // お客様：取引ルール（お客様・担当者ごとの決まりごと。customer-rules.js）
      (field === 'sv' || field === 'customer' || field === 'agent' ? `<div class="mn-section"><div class="master-attach-hdr"><span>📰 ニュース（新着・事務所移転・担当変更など／時系列・チーム共有）</span></div><div class="mn-panel" id="mnPanel"></div></div>` : '') +
      (field === 'customer' ? `<div class="nt-section"><div class="master-attach-hdr"><span>💬 話せる話題（業界ニュースの記事から・直近 30 日）</span></div><div class="nt-panel" id="ntPanel"></div></div>` : '') +
      (field === 'sv' ? `<div class="ir-section"><div class="master-attach-hdr"><span>📩 メール取込の読み取りルール（このサブコンのメールを取り込むときに自動で効く／チーム共有）</span></div><div class="ir-panel" id="irPanel"></div></div>` : '') +
      (field === 'customer' ? `<div class="cc-section"><div class="master-attach-hdr"><span>🗂 顧客カルテ（案件ごとのイレギュラー・解決策・改善案／チーム共有）</span></div><div class="cc-panel" id="ccPanel"></div></div>` : '') +
      (field === 'customer' ? `<div class="cr-section"><div class="master-attach-hdr"><span>📌 取引ルール（お客様・担当者ごと／チーム共有）</span></div><div class="cr-panel" id="crPanel"></div></div>` : '') +
      `</div></div>`;
    document.body.appendChild(row);
    document.body.classList.add('md-modal-open');
    (function () {   // 幅をドラッグで変えられる（右ドロワー・幅は端末に記憶）
      const modal = row.querySelector('.md-modal'), h = row.querySelector('.md-resize');
      const KEY = 'mdDrawerW_v1', clamp = w => Math.max(420, Math.min(window.innerWidth, w));
      try { const w = parseInt(localStorage.getItem(KEY), 10); if (w) modal.style.setProperty('--md-w', clamp(w) + 'px'); } catch (e) {}
      h.addEventListener('pointerdown', ev => {
        ev.preventDefault(); h.setPointerCapture(ev.pointerId); row.classList.add('is-resizing');
        const mv = e => modal.style.setProperty('--md-w', clamp(window.innerWidth - e.clientX) + 'px');
        const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); row.classList.remove('is-resizing');
          try { localStorage.setItem(KEY, String(parseInt(modal.style.getPropertyValue('--md-w'), 10) || '')); } catch (e) {} };
        h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up);
      });
      h.addEventListener('dblclick', () => { modal.style.removeProperty('--md-w'); try { localStorage.removeItem(KEY); } catch (e) {} });
    })();
    const firstInput = row.querySelector('input,textarea,select'); if (firstInput) firstInput.focus();
    window.statsRefreshMasterAttachments(field, value);
    if ((field === 'sv' || field === 'customer' || field === 'agent') && typeof window.mnMountPanel === 'function') window.mnMountPanel(document.getElementById('mnPanel'), field, value);
    if (field === 'customer' && typeof window.ntMountPanel === 'function') window.ntMountPanel(document.getElementById('ntPanel'), value);
    if (field === 'sv' && typeof window.eiMountRulesPanel === 'function') window.eiMountRulesPanel(document.getElementById('irPanel'), value);
    if (field === 'customer' && typeof window.ccMountPanel === 'function') window.ccMountPanel(document.getElementById('ccPanel'), value);
    if (field === 'customer' && typeof window.crMountPanel === 'function') window.crMountPanel(document.getElementById('crPanel'), value);
  };

  // 添付ファイル一覧を再取得して #mdAttachList を再描画（アップロード／削除後にも呼ぶ）
  window.statsRefreshMasterAttachments = async function (field, value) {
    const wrap = document.getElementById('mdAttachList');
    if (!wrap) return;
    if (typeof window.mdListAttachments !== 'function') { wrap.innerHTML = '<span class="master-attach-empty">添付機能は未設定です</span>'; return; }
    const items = await window.mdListAttachments(field, value);
    const cur = document.getElementById('mdAttachList');   // 取得中に閉じられていたら何もしない
    if (!cur) return;
    if (!items.length) { cur.innerHTML = '<span class="master-attach-empty">添付はまだありません</span>'; return; }
    cur.innerHTML = items.map(a => {
      const who = (typeof window.quoteDisplayName === 'function') ? window.quoteDisplayName(a.uploaded_by) : (a.uploaded_by || '—');
      const ts = a.created_at ? new Date(a.created_at).toLocaleDateString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit' }) : '';
      const sz = a.file_size ? (a.file_size > 1048576 ? (a.file_size / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(a.file_size / 1024)) + 'KB') : '';
      const icon = /pdf/i.test(a.mime_type || '') ? '📄' : (/image/i.test(a.mime_type || '') ? '🖼️' : '📎');
      return '<div class="master-attach-item">' +
        `<button type="button" class="master-attach-open" onclick="mdAttachOpen('${encodeURIComponent(a.storage_path)}')" title="開く／ダウンロード">${icon} ${_esc(a.file_name)}</button>` +
        `<span class="master-attach-meta">${sz ? sz + ' · ' : ''}${_esc(who)} · ${ts}</span>` +
        `<button type="button" class="master-attach-del" onclick="mdAttachDelete('${a.id}','${encodeURIComponent(a.storage_path)}','${_ea(field)}','${_ea(value)}')" title="削除">✕</button>` +
      '</div>';
    }).join('');
  };

  window.statsRefreshMasterList = function () { if (document.getElementById('statsPane-master')) _renderMaster(); };
  window.statsCloseMasterDetail = function () {
    const m = document.getElementById('mdDetailModal');
    if (m) m.remove();
    document.body.classList.remove('md-modal-open');
  };
  // Esc で閉じる（確認ダイアログなど、ほかの前面の表示が出ているときは、そちらを優先）
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.getElementById('mdDetailModal') && !document.querySelector('.confirm-dialog, .ui-confirm-overlay')) window.statsCloseMasterDetail();
  });
    // 詳細の入力欄（#md_*）から、保存する詳細（details）を集める。保存と、メンバーの申請（承認制）の両方で使う
  function _mdCollectDetails(field) {
    const schema = (window.MD_SCHEMA && window.MD_SCHEMA[field]) || [];
    const details = {};
    schema.forEach(s => {
      const id = 'md_' + s.key;
      if (s.contacts) {
        const wrap = document.getElementById(id);
        if (!wrap) return;
        const rows = Array.from(wrap.querySelectorAll('.md-contact-row')).map(row => ({
          name:  row.querySelector('.md-contact-name') ?.value.trim() || '',
          furigana: row.querySelector('.md-contact-furi')?.value.trim() || '',
          phone: row.querySelector('.md-contact-phone')?.value.trim() || '',
          email: row.querySelector('.md-contact-email')?.value.trim() || '',
          other: row.querySelector('.md-contact-other')?.value.trim() || '',
          location: row.querySelector('.md-contact-location')?.value.trim() || '',
          dept: row.querySelector('.md-contact-dept')?.value.trim() || '',
          title: row.querySelector('.md-contact-title')?.value.trim() || '',
          honor: row.querySelector('.md-contact-honor')?.value || '',
          honorEn: row.querySelector('.md-contact-honoren')?.value || '',
          nameEn: row.querySelector('.md-contact-nameen')?.value.trim() || '',
          deptEn: row.querySelector('.md-contact-depten')?.value.trim() || '',
          titleEn: row.querySelector('.md-contact-titleen')?.value.trim() || '',
        })).map(c => { ['honor', 'honorEn', 'nameEn', 'deptEn', 'titleEn'].forEach(k => { if (!c[k]) delete c[k]; }); return c; })   // 空の新しい項目は保存しない（今までのデータと同じ形）
          .filter(c => c.name || c.furigana || c.phone || c.email || c.other || c.location || c.dept || c.title || c.nameEn);
        if (rows.length) details[s.key] = rows;
        return;
      }
      if (s.sites) {
        const wrap = document.getElementById(id);
        if (!wrap) return;
        const q = (row, c) => row.querySelector(c)?.value.trim() || '';
        const rows = Array.from(wrap.querySelectorAll('.md-site-row')).map(row => ({
          name: q(row, '.md-site-name'), kind: q(row, '.md-site-kind'), address: q(row, '.md-site-addr'),
          contact: q(row, '.md-site-contact'), phone: q(row, '.md-site-phone'), terms: q(row, '.md-site-terms'), note: q(row, '.md-site-note'),
        })).filter(c => c.name || c.address || c.contact || c.phone || c.terms || c.note);
        if (rows.length) details[s.key] = rows;
        return;
      }
      if (s.children) return;   // 先のお客様は、先のお客様の側（via）に保存する（下で反映）
      if (s.agentsView) return; // 日本での代理店は、代理店の側（agencyOf）から集める（読むだけ）
      if (s.agency) {           // 代理している船会社（master-agency.js）
        const list = typeof window.maAgencyCollect === 'function' ? window.maAgencyCollect(id) : null;
        if (list && list.length) details[s.key] = list;
        return;
      }
      if (s.areas) {
        const keys = Array.from(document.querySelectorAll('#' + id + ' .stats-md-area-chip')).map(c => c.dataset.area).filter(Boolean);
        if (keys.length) details[s.key] = keys;
        return;
      }
      if (s.tags) {
        const wrap = document.getElementById(id);
        if (!wrap) return;
        const tags = Array.from(wrap.querySelectorAll('.stats-md-tag-chip'))
          .map(chip => (chip.childNodes[0]?.textContent || '').trim())
          .filter(Boolean);
        if (tags.length) details[s.key] = tags;
        return;
      }
      const el = document.getElementById(id);
      if (!el) return;
      let v = (el.value || '').trim();
      if (v && s.country) {
        const c = typeof window.findCountry === 'function' ? window.findCountry(v) : null;
        if (c) v = c.code;
        else if (typeof window.quoteShowToast === 'function') window.quoteShowToast('⚠️ 「' + v + '」は国の候補にありません。そのまま保存します（候補から選ぶと国ごとの整理に使えます）', 'warn', 6000);
      }
      if (v) details[s.key] = v;
    });
    return details;
  }
  window.statsSaveMasterDetail = async function (field, value) {
    const details = _mdCollectDetails(field);
    // お客様とサブコンを兼ねる会社（master-twin.js）：つなぎ先を確かめ、保存のあとで相手の側にも書く
    const twinOld = (((typeof window.mdGet === 'function' && window.mdGet(field, value)) || {}).details || {}).twin || '';
    if (typeof window.mtValidate === 'function') {
      const err = window.mtValidate(field, value, details);
      if (err) { if (typeof window.quoteShowToast === 'function') window.quoteShowToast('⚠ ' + err, 'warn', 7000); return; }
    }
    // 詳細の入力欄に無い項目（例：サブコンの「メール取込のルール」importRules）は、保存で消さずに引き継ぐ
    //（mdSave は詳細を丸ごと置き換えるため、引き継がないと別の画面で覚えさせたルールが消える）
    {
      const prev = ((typeof window.mdGet === 'function' && window.mdGet(field, value)) || {}).details || {};
      const known = new Set(((window.MD_SCHEMA && window.MD_SCHEMA[field]) || []).map(x => x.key));
      Object.keys(prev).forEach(k => { if (!known.has(k) && !(k in details)) details[k] = prev[k]; });
    }
    // 先のお客様（同業者の側の編集）：先のお客様が 1 社でもいれば、取引形態が空なら「同業者」にする
    let viaAdd = [], viaDel = [];
    const viaWrap = field === 'customer' ? document.getElementById('md_viaChildren') : null;
    if (viaWrap) {
      const now = Array.from(viaWrap.querySelectorAll('.stats-md-via-chip')).map(c => c.dataset.name).filter(Boolean);
      const old = window.mdViaChildren(value);
      viaAdd = now.filter(n => !old.includes(n)); viaDel = old.filter(n => !now.includes(n));
      if (now.length && !details.dealType) details.dealType = window.MD_DEAL_FWD;
      if (details.via && now.includes(details.via)) { if (typeof window.quoteShowToast === 'function') window.quoteShowToast('「経由する同業者」と「先のお客様」が同じ会社になっています', 'warn', 5000); return; }
    }
    // 保存できなかったときは（理由は mdSave が画面に出す）入力中のフォームを残し、「保存しました」とは出さない
    const saved = typeof window.mdSave === 'function' ? await window.mdSave(field, value, details) : false;
    if (!saved) return;
    if ((twinOld || details.twin) && typeof window.mtAfterSave === 'function') await window.mtAfterSave(field, value, twinOld, details.twin || '');
    if (viaAdd.length || viaDel.length) {
      const chain = window.mdViaChain(value);
      const items = [], skipped = [];
      viaAdd.forEach(n => {
        const cur = (window.mdGet('customer', n) || { details: {} }).details || {};
        if ((cur.via && window.mdViaOf(n) !== value) || chain.includes(n)) { skipped.push(n); return; }   // 保存の直前に、ほかで付けられた・上位だった
        items.push({ value: n, details: Object.assign({}, cur, { via: value }) });
      });
      viaDel.forEach(n => { const cur = Object.assign({}, (window.mdGet('customer', n) || { details: {} }).details || {}); delete cur.via; items.push({ value: n, details: cur }); });
      if (items.length) await window.mdSaveMany('customer', items);
      if (skipped.length && typeof window.quoteShowToast === 'function') window.quoteShowToast('⚠ ' + skipped.join('、') + ' は、ほかの同業者に付いている（または上位）のため付けませんでした', 'warn', 6000);
    }
    if (typeof window.quoteShowToast === 'function') window.quoteShowToast('📇 詳細情報を保存しました', 'success');
    if (typeof window.mdRefreshCustomerBtn === 'function') window.mdRefreshCustomerBtn();
    if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();  // ふりがなを入力補完へ即反映
    window.statsCloseMasterDetail();
    if (typeof window.statsRerenderActive === 'function') window.statsRerenderActive(); else _renderMaster();
    return true;
  };

  window.statsDeleteMasterDetail = async function (field, value) {
    if (!confirm('詳細情報を削除しますか？（マスター登録自体は解除されません）')) return;
    if (typeof window.mdDelete === 'function') await window.mdDelete(field, value);
    if (typeof window.quoteShowToast === 'function') window.quoteShowToast('詳細情報を削除しました');
    if (typeof window.mdRefreshCustomerBtn === 'function') window.mdRefreshCustomerBtn();
    if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();
    window.statsCloseMasterDetail();
    if (typeof window.statsRerenderActive === 'function') window.statsRerenderActive(); else _renderMaster();
  };

  function _renderAlias() {
    if (typeof window.arRenderPane === 'function') window.arRenderPane();
    else { const el = document.getElementById('statsPane-alias'); if (el) el.innerHTML = '<p class="stats-empty">alias-rules.js が読み込まれていません。</p>'; }
  }

  function _renderCloud() {
    const e = document.getElementById('statsCloudStatus');
    if (!e) return;
    if (_cloud()) {
      e.textContent = `☁️ クラウド投票: ${_me()} でログイン中`;
      e.className = 'stats-cloud-on';
    } else {
      e.textContent = '💾 ローカル投票（ログインするとチーム共有）';
      e.className = 'stats-cloud-off';
    }
  }

  function _updateSummary() {
    if (!_data) return;
    const set = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = val; };
    set('statsTotal',    _data.totalPresets);
    set('statsRows',     _data.totalRows);
    set('statsSvCount',  _data.svGroups.length + _data.carrierGroups.length);
    set('statsNmGroups', _data.nmGroups.length);
    // 表記ゆれ件数 = バリアントが2種以上のグループ数の合計
    const blur = [..._data.svGroups, ..._data.carrierGroups, ..._data.nmGroups, ..._data.unGroups, ..._data.customerGroups]
      .filter(g => g.variants.length > 1).length;
    set('statsBlurCount', blur);
    // マスター候補数
    const masterCount = _cloud() && _cvMap ? _cvMap.size : 0;
    set('statsMasterCount', masterCount);
    try { if (typeof window.smOnStatsReady === 'function') window.smOnStatsReady(); } catch (e) {}
  }

  // ===== スマホ版「今日の確認」（js/stats-mobile.js）用の要約 =====
  // 読み取りだけ（保存・表示は変えない）。表記ゆれ・未整理・粗利率の低い明細・受注率と失注の件数を返す。
  window.statsLowMarginPct = function (v) {
    if (v !== undefined) { try { localStorage.setItem('statsLowMarginPct', String(v)); } catch (e) {} }
    let n = 10;
    try { const x = parseFloat(localStorage.getItem('statsLowMarginPct')); if (isFinite(x) && x > 0 && x < 100) n = x; } catch (e) {}
    return n;
  };
  window.statsTodaySummary = function (opts) {
    const source = document.getElementById('statsSource')?.value || 'both';
    if (!_data) { try { _data = _build(source); } catch (e) { return null; } }
    const out = { blur: 0, unorg: 0, low: { n: 0, th: window.statsLowMarginPct(), worst: null, skipped: 0 }, win: { won: 0, sent: 0, rate: null, lost: 0, topReason: null, topN: 0, reasoned: 0 } };
    // 表記ゆれ（複数表記のグループ）と未整理（まだマスターにも別名にもなっていない項目）
    const FIELDS = [['sv', _data.svGroups, 'sv'], ['sv', _data.carrierGroups, 'carrier'], ['customer', _data.customerGroups, 'customer'], ['nm', _data.nmGroups, 'nm'], ['un', _data.unGroups, 'un']];
    out.byPane = {};
    FIELDS.forEach(([mf, groups, pane]) => {
      if (!groups) return;
      const bp = out.byPane[pane] = { unorg: 0, blur: 0 };
      const syn = typeof window.synGetGroups === 'function' ? window.synGetGroups(mf) : [];
      const canons = new Set(syn.map(g => g.canonical)), consumed = new Set();
      syn.forEach(g => { consumed.add(g.canonical); (g.aliases || []).forEach(a => consumed.add(a)); });
      groups.forEach(g => {
        const vs = g.variants.filter(v => !consumed.has(v.value));
        if (!vs.length) return;
        if (g.variants.length > 1) { out.blur++; bp.blur++; }
        if (vs.length > 1 || !_masterRegistered(mf, vs[0].value, null, canons)) { out.unorg++; bp.unorg++; }
      });
    });
    if (opts && opts.names) return out;   // 名寄せの画面の件数だけ欲しいとき（重い集計を省く）
    // 粗利率の低い明細（粗利率が計算できる明細だけ・基準は statsLowMarginPct）
    try {
      const rows = _ledgerBuild(source);
      const low = rows.filter(r => r.margin != null && r.margin < out.low.th).sort((a, b) => a.margin - b.margin);
      out.low.n = low.length; out.low.worst = low[0] ? { nm: low[0].nm || low[0].sv || '', margin: low[0].margin } : null;
      out.low.skipped = rows.filter(r => r.margin == null).length;
    } catch (e) {}
    // 受注率（提示後ベース）・失注件数・失注の最多の理由（理由が入っている案件のみ）
    try {
      const sent = _wrCases(source), lost = _wrCases(source, true).filter(c => c.status === '失注');
      out.win.sent = sent.length; out.win.won = sent.filter(c => c.status === '受注').length; out.win.rate = _winRatePct(out.win.won, sent.length);
      { const ms = sent.filter(c => c.margin != null).map(c => c.margin); out.win.avgMargin = ms.length ? ms.reduce((x, y) => x + y, 0) / ms.length : null; }
      out.win.lost = lost.length; out.win.pending = sent.filter(c => c.status !== '受注' && c.status !== '失注').length;
      const cnt = {}; lost.forEach(c => { if (c.reason) cnt[c.reason] = (cnt[c.reason] || 0) + 1; });
      const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
      out.win.reasoned = Object.values(cnt).reduce((a, b) => a + b, 0);
      if (top) { out.win.topReason = top[0]; out.win.topN = top[1]; }
    } catch (e) {}
    return out;
  };

  // ===== KPI ペイン =====

  function _extractRowsWithPrice(preset) {
    const d = preset.data || {};
    if (!Array.isArray(d.rows)) return [];
    return d.rows
      .filter(r => r && r._type === 'data')
      .map(r => {
        const c = Array.isArray(r.cells) ? r.cells : [];
        return {
          cat: (c[CI.cat] || '').trim(),
          sv:  (c[CI.sv]  || '').trim(),
          nm:  (c[CI.nm]  || '').replace(/^\*+/, '').trim(),
          un:  (c[CI.un]  || '').trim(),
          pp:  parseFloat(c[CI.pp]) || null,
          bp:  parseFloat(c[CI.bp]) || null,
          pc:  (c[CI.pc]  || 'JPY').trim(),
        };
      })
      .filter(r => r.sv || r.nm);
  }

  // 📊 データ：目標値を持たない実績の集計（案件数・受注率・作成者別成績）。
  function _renderData() {
    const e = document.getElementById('statsPane-data');
    if (!e) return;

    const metas = [];
    const source = document.getElementById('statsSource')?.value || 'both';
    // 「担当者」は社内の見積作成者（created_by）で集計する。qf-person/person はお客様側の
    // 宛先担当者名であり、社内メンバーとは別物のため使わない（登録メンバー名で表示するため）。
    if (source !== 'cloud') {
      _getLocalPresets().forEach(p => {
        const f = (p.data || {}).fields || {};
        metas.push({
          person:  '💾 ローカル保存（作成者不明）',
          status:  (f['qf-status']   || '').trim(),
          rows:    _extractRowsWithPrice(p),
        });
      });
    }
    if (source !== 'local') {
      const cloud = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
      cloud.forEach(p => {
        const createdBy = (p.created_by || '').trim();
        metas.push({
          person:  createdBy ? _creatorName(createdBy) : '（作成者不明）',
          status:  (p.status   || '').trim(),
          rows:    _extractRowsWithPrice(p),
        });
      });
    }

    if (!metas.length) { e.innerHTML = '<p class="stats-empty">案件データがありません。</p>'; return; }

    // 全体KPI
    const won    = metas.filter(m => m.status === '受注').length;
    const lost   = metas.filter(m => m.status === '失注').length;
    const sent   = metas.filter(m => _isSent(m.status)).length;
    const winRate = _winRatePct(won, sent);

    // 担当者別KPI
    const personMap = {};
    metas.forEach(m => {
      const k = m.person || '（未入力）';
      if (!personMap[k]) personMap[k] = { total: 0, won: 0, lost: 0, sent: 0 };
      personMap[k].total++;
      if (_isSent(m.status)) personMap[k].sent++;
      if (m.status === '受注') personMap[k].won++;
      if (m.status === '失注') personMap[k].lost++;
    });
    const persons = Object.entries(personMap).sort((a, b) => b[1].total - a[1].total);

    const kpiCards = [
      { label: '総案件数',     value: metas.length },
      { label: '受注数',       value: won },
      { label: '失注数',       value: lost },
      { label: '受注率',       value: winRate !== null ? winRate + '%' : '—' },
    ];

    let h = '<div class="stats-kpi-cards">' +
      kpiCards.map(k => `<div class="stats-kpi-card"><div class="stats-kpi-value">${_esc(String(k.value))}</div><div class="stats-kpi-label">${_esc(k.label)}</div></div>`).join('') +
      '</div>' +
      `<p class="stats-syn-hint">${_WIN_RATE_NOTE}。下書き・改定中・情報待ち・辞退・保留は分母に入れません。</p>`;

    h += '<h3 class="stats-kpi-section-title">見積作成者別成績</h3>';
    h += '<table class="stats-table"><thead><tr><th>作成者</th><th class="stats-num-col">総件数</th><th class="stats-num-col">提示後</th><th class="stats-num-col">受注</th><th class="stats-num-col">失注</th><th class="stats-num-col">受注率</th></tr></thead><tbody>';
    persons.forEach(([person, d]) => {
      const wrN = _winRatePct(d.won, d.sent);
      const wr = wrN == null ? '—' : wrN + '%';
      const barW = wrN == null ? 0 : wrN;
      h += `<tr>` +
        `<td class="stats-val">${_esc(person)}</td>` +
        `<td class="stats-num-col">${d.total}</td>` +
        `<td class="stats-num-col">${d.sent}</td>` +
        `<td class="stats-num-col">${d.won}</td>` +
        `<td class="stats-num-col">${d.lost}</td>` +
        `<td class="stats-num-col"><div class="stats-bar-wrap"><div class="stats-bar" style="width:${barW}%"></div><span class="stats-bar-label">${_esc(wr)}</span></div></td>` +
        `</tr>`;
    });
    h += '</tbody></table>';
    e.innerHTML = h;
  }

  // 🎯 KPI：目標値を定めた指標だけを扱う。目標値の設定方法は未定のため、現時点では
  // 準備中の案内のみ表示する（実績の集計は「📊 データ」タブ）。
  function _renderKpi() {
    const e = document.getElementById('statsPane-kpi');
    if (!e) return;
    e.innerHTML =
      '<p class="stats-empty">🎯 KPI（目標値を定めた指標）は準備中です。<br>' +
      '<small>目標値の設定方法を決めたうえで、ここに目標に対する達成状況を表示します。' +
      '目標値を持たない実績の集計（案件数・受注率・作成者別成績）は「📊 データ」タブで確認できます。</small></p>' +
      // Design 42-5：スマホは空の状態のカード
      '<div class="sm-kpi-empty"><b>📊 KPI は準備中です</b><span>受注率・粗利率の目標と、今の進み具合をここで見られるようになります。</span></div>';
  }

  // === 🔖 パターン別：受注率・粗利率 ===
  // パターンは明細行の属性（cells[CI.pt]）。案件ステータスを各パターンに紐付けて集計する。
  //   受注率の定義は全画面共通（_WIN_RATE_NOTE）
  //   粗利率＝そのパターンの全行の (売上−仕入) ÷ 売上（JPY換算・加重平均）
  function _renderPattern() {
    const e = document.getElementById('statsPane-pattern');
    if (!e) return;
    const source = document.getElementById('statsSource')?.value || 'both';
    const cases = [];
    const pushCase = (status, preset) => {
      const d = preset.data || {};
      if (!Array.isArray(d.rows)) return;
      cases.push({ status: (status || '').trim(), rows: d.rows.filter(r => r && r._type === 'data') });
    };
    if (source !== 'cloud') _getLocalPresets().forEach(p => pushCase(((p.data || {}).fields || {})['qf-status'], p));
    if (source !== 'local') (typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : []).forEach(p => pushCase(p.status, p));

    const SENT = _SENT_STATUSES;
    let skippedRows = 0;
    // 正規化キー → { label, cases:Set index, won, lost, sent, sell, cost }
    const map = new Map();
    cases.forEach((c, ci) => {
      const perPat = new Map();   // この案件内：normKey → { label, sell, cost }
      c.rows.forEach(r => {
        const cells = Array.isArray(r.cells) ? r.cells : [];
        const pt = (cells[CI.pt] || '').trim();
        if (!pt) return;          // パターン未設定行はスキップ
        const k = _normalize(pt) || pt;
        if (!perPat.has(k)) perPat.set(k, { label: pt, sell: 0, cost: 0 });
        // 仕入・売の両方が入力済みで換算できる行だけを粗利率に使う（ミニマムは _pairJ 内で反映）
        const pr = _pairJ(cells);
        if (pr.skip) { skippedRows++; return; }
        const o = perPat.get(k);
        o.sell += pr.bill;
        o.cost += pr.cost;
      });
      perPat.forEach((v, k) => {
        if (!map.has(k)) map.set(k, { label: v.label, cases: 0, won: 0, lost: 0, sent: 0, sell: 0, cost: 0 });
        const g = map.get(k);
        g.cases++;
        if (SENT.includes(c.status)) g.sent++;
        if (c.status === '受注') g.won++;
        if (c.status === '失注') g.lost++;
        g.sell += v.sell; g.cost += v.cost;
      });
    });

    if (!map.size) {
      e.innerHTML = '<p class="stats-empty">パターン別データがありません。<br>' +
        '<small>明細の「パターン」欄に名前（航路など）を入れて案件を保存してください。受注率・粗利率を集計します。</small></p>';
      return;
    }
    const rows = Array.from(map.values()).sort((a, b) => b.cases - a.cases);
    let h = '<p class="stats-syn-hint">明細の「パターン」を案件ステータスと紐付けて集計します。受注率の定義は「📊 データ」と共通（受注 ÷ 提示後の案件）、粗利率＝(売上−仕入)÷売上（仕入・売の両方が入力済みの行をJPY換算）。' +
      (skippedRows ? `仕入・売の片方のみ／為替未取得の ${skippedRows} 行は粗利率から除外しています。` : '') + '</p>';
    h += '<table class="stats-table"><thead><tr><th>パターン</th><th class="stats-num-col">案件数</th><th class="stats-num-col">提示後</th><th class="stats-num-col">受注</th><th class="stats-num-col">失注</th><th class="stats-num-col">受注率</th><th class="stats-num-col">平均粗利率</th></tr></thead><tbody>';
    rows.forEach(g => {
      const wr = _winRatePct(g.won, g.sent);
      const barW = wr == null ? 0 : wr;
      const margin = g.sell > 0 ? ((g.sell - g.cost) / g.sell * 100) : null;
      const mCls = margin == null ? '' : (margin < 0 ? ' stats-neg' : '');
      h += '<tr>' +
        `<td class="stats-val">🔖 ${_esc(g.label)}</td>` +
        `<td class="stats-num-col">${g.cases}</td>` +
        `<td class="stats-num-col">${g.sent}</td>` +
        `<td class="stats-num-col">${g.won}</td>` +
        `<td class="stats-num-col">${g.lost}</td>` +
        `<td class="stats-num-col"><div class="stats-bar-wrap"><div class="stats-bar" style="width:${barW}%"></div><span class="stats-bar-label">${wr == null ? '—' : wr + '%'}</span></div></td>` +
        `<td class="stats-num-col${mCls}">${margin == null ? '—' : margin.toFixed(1) + '%'}</td>` +
        '</tr>';
    });
    h += '</tbody></table>';
    e.innerHTML = h;
  }

  function _renderActivePane() {
    const _fixOn = document.querySelector('#statsPane-fix.is-active');
    const active = (_fixOn && document.getElementById('tab-master')?.classList.contains('active'))
      ? _fixOn.querySelector('.stats-pane.is-active') : document.querySelector('#tab-stats .stats-pane.is-active');
    if (!active) return;
    const id = active.id.replace('statsPane-', '');
    if (id === 'pattern') { _renderPattern(); return; }
    if      (id === 'dashboard') _renderDashboard();
    else if (id === 'sv')       _renderSv();
    else if (id === 'carrier')  _renderCarrier();
    else if (id === 'port')     _renderPort();
    else if (id === 'customer') _renderCustomer();
    else if (id === 'nm')       _renderNm();
    else if (id === 'un')       _renderUn();
    else if (id === 'svport')   _renderSvPort();
    else if (id === 'custitem') _renderCustItem();
    else if (id === 'margindiff') _renderMarginDiff();
    else if (id === 'ledger')   _renderLedger();
    else if (id === 'winrate')  _renderWinRate();
    else if (id === 'charges')  _renderCharges();
    else if (id === 'master')   _renderMaster();
    else if (id === 'alias')    _renderAlias();
    else if (id === 'data')     _renderData();
    else if (id === 'kpi')      _renderKpi();
    else if (id === 'trend' && typeof window.statsRenderTrend === 'function') window.statsRenderTrend();
    else if (id === 'rcp' && typeof window.statsRenderRcp === 'function') window.statsRenderRcp();
  }

  // === サブタブ切替 ===

  // 名寄せ 6 種（サブコン／キャリア／お客様／品名／単位／チャージ）は「🗂 マスター管理 → 🔧 名前の整理」へ移設した（Design 29・案B）。
  // 統計から呼ばれても（statsSetPane('sv') など）マスター管理のその種別を開く。
  const _FIX_KINDS = ['sv', 'carrier', 'customer', 'nm', 'un', 'charges'];
  const _FIX_LABEL = { sv: '🏢 サブコン', carrier: '🚢 キャリア', customer: '👤 お客様', nm: '📝 品名', un: '📐 単位', charges: '💰 チャージ' };
  let _fixKind = 'sv';
  function _fixChips() {
    const box = document.getElementById('fixChips'); if (!box) return;
    box.innerHTML = _FIX_KINDS.map(k => '<button type="button" class="fix-chip' + (k === _fixKind ? ' is-on' : '') + '" role="tab" aria-selected="' + (k === _fixKind) + '" data-fix="' + k + '" onclick="fixSetKind(\'' + k + '\')">' + _FIX_LABEL[k] + '</button>').join('');
  }
  function fixSetKind(kind) {
    if (!_FIX_KINDS.includes(kind)) kind = 'sv';
    _fixKind = kind; _listLimit = {};
    document.querySelectorAll('#statsPane-fix .stats-pane').forEach(p => { p.classList.remove('is-active'); p.innerHTML = ''; });
    document.getElementById('statsPane-' + kind)?.classList.add('is-active');
    if (!_data) { _data = _build(document.getElementById('statsSource')?.value || 'both'); _updateSummary(); }
    _fixChips();
    if      (kind === 'sv')       _renderSv();
    else if (kind === 'carrier')  _renderCarrier();
    else if (kind === 'customer') _renderCustomer();
    else if (kind === 'nm')       _renderNm();
    else if (kind === 'un')       _renderUn();
    else if (kind === 'charges')  _renderCharges();
  }
  window.fixSetKind = fixSetKind;
  function _openFix(kind) {
    _fixKind = _FIX_KINDS.includes(kind) ? kind : 'sv';
    const tab = document.getElementById('tab-master');
    if (tab && tab.classList.contains('active')) { masterSetPane('fix'); return; }
    _markReturn();
    window.__masterWant = 'fix';
    const btn = document.querySelector('.cat-btn[aria-controls="tab-master"]');
    if (typeof window.switchCategory === 'function') window.switchCategory('master', btn);
  }
  function statsSetPane(paneId) {
    if (_FIX_KINDS.includes(paneId)) { _openFix(paneId); return; }
    // 存在しないタブ ID（廃止したダッシュボード等）が渡されても、本文が空白になりタブが
    // どれも選択されない状態にならないよう、先頭のサブタブへ退避する。
    if (!document.getElementById('statsTabBtn-' + paneId) && !document.getElementById('statsPane-' + paneId)) paneId = 'winrate';
    _listLimit = {};
    document.getElementById('tab-stats')?.classList.toggle('stats-on-trend', paneId === 'trend' || paneId === 'rcp');   // 📈 傾向・🤝 同業者の貸し借りは自分の期間を持つので、上の「期間」を隠す
    document.querySelectorAll('#tab-stats .stats-tab-btn').forEach(b => {
      b.classList.remove('is-active');
      b.setAttribute('aria-selected', 'false');
    });
    // 非表示になるタブの中身は破棄する。statsSetPane は毎回対象タブを全面的に再構築する
    // ので保持する意味がなく、放置すると（display:none で隠れているだけで）DOM に残り
    // 続け、タブを渡り歩くほどページ全体が重くなっていく（データが増えるほど顕著）。
    document.querySelectorAll('#tab-stats .stats-pane').forEach(p => { p.classList.remove('is-active'); p.innerHTML = ''; });
    const activeBtn = document.getElementById('statsTabBtn-' + paneId);
    if (activeBtn) { activeBtn.classList.add('is-active'); activeBtn.setAttribute('aria-selected', 'true'); }
    document.getElementById('statsPane-'   + paneId)?.classList.add('is-active');
    if (!_data) { _data = _build(document.getElementById('statsSource')?.value || 'both'); _updateSummary(); }
    if      (paneId === 'dashboard') _renderDashboard();
    else if (paneId === 'sv')       _renderSv();
    else if (paneId === 'carrier')  _renderCarrier();
    else if (paneId === 'port')     _renderPort();
    else if (paneId === 'customer') _renderCustomer();
    else if (paneId === 'nm')       _renderNm();
    else if (paneId === 'un')       _renderUn();
    else if (paneId === 'svport')   _renderSvPort();
    else if (paneId === 'custitem') _renderCustItem();
    else if (paneId === 'margindiff') _renderMarginDiff();
    else if (paneId === 'ledger')   _renderLedger(true);
    else if (paneId === 'winrate')  _renderWinRate();
    else if (paneId === 'pattern')  _renderPattern();
    else if (paneId === 'charges')  _renderCharges();
    else if (paneId === 'master')   _renderMaster();
    else if (paneId === 'alias')    _renderAlias();
    else if (paneId === 'data')     _renderData();
    else if (paneId === 'kpi')      _renderKpi();
    else if (paneId === 'schedrel') _renderSchedRel();
    else if (paneId === 'trend' && typeof window.statsRenderTrend === 'function') window.statsRenderTrend();
    else if (paneId === 'transit')  _renderTransit();
    else if (paneId === 'rcp' && typeof window.statsRenderRcp === 'function') window.statsRenderRcp();
  }
  // 🚢 船会社のスケジュール遵守率（2026-12）：中身は js/quote/ops-sched-rel.js（進行管理と一緒にあとから読む組 ops）
  function _renderSchedRel() {
    const pane = document.getElementById('statsPane-schedrel'); if (!pane) return;
    if (typeof window.schedRelRender === 'function') { window.schedRelRender(pane); return; }
    pane.innerHTML = '<p class="lazy-wait">読み込み中…</p>';
    const go = () => { if (pane.classList.contains('is-active') && typeof window.schedRelRender === 'function') window.schedRelRender(pane); };
    if (typeof window.lazyLoad === 'function') window.lazyLoad('ops').then(go, go); else setTimeout(go, 0);
  }

  // ⏱ 輸送日数（2026-12）：中身は js/quote/ops-transit.js（進行管理と一緒にあとから読む組 ops）
  function _renderTransit() {
    const pane = document.getElementById('statsPane-transit'); if (!pane) return;
    if (typeof window.transitRender === 'function') { window.transitRender(pane); return; }
    pane.innerHTML = '<p class="lazy-wait">読み込み中…</p>';
    const go = () => { if (pane.classList.contains('is-active') && typeof window.transitRender === 'function') window.transitRender(pane); };
    if (typeof window.lazyLoad === 'function') window.lazyLoad('ops').then(go, go); else setTimeout(go, 0);
  }

  // === パブリック API ===

  // ログイン後に、クラウドのマスター（投票）・同義グループ・マスター詳細を読み込み、入力補完（datalist）へ反映する。
  // これをしないと、マスター管理／統計タブを開くまで、クラウド登録済みの項目が見積テーブルの候補に出ない
  // （ローカルに登録した分しか出ない）。
  let _mcLoading = null;
  window.statsLoadMasterCache = function () {
    if (!_cloud()) return Promise.resolve();
    if (_mcLoading) return _mcLoading;
    _mcLoading = (async () => {
      try {
        await _loadCloudVotes();
        if (typeof window.synLoadCloud === 'function') await window.synLoadCloud();
        if (typeof window.mdLoadCloud === 'function') await window.mdLoadCloud();
        if (typeof window.arLoadCloud === 'function') await window.arLoadCloud();
        if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();
      } catch (err) { console.warn('[statsLoadMasterCache]', err); }
      finally { _mcLoading = null; }
    })();
    return _mcLoading;
  };

  window.initStatsTab = async function () {
    _data  = null;
    _cvMap = null;
    const source = document.getElementById('statsSource')?.value || 'both';
    if (source !== 'local' && _cloud() && typeof window.cloudListPresets === 'function') {
      await window.cloudListPresets(true);
    }
    _data  = _build(source);
    _updateSummary();
    _renderCloud();
    statsSetPane('winrate');
    if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();
    if (_cloud()) {
      await _loadCloudVotes();
      if (typeof window.synLoadCloud === 'function') await window.synLoadCloud();
      if (typeof window.mdLoadCloud === 'function') await window.mdLoadCloud();
      if (typeof window.arLoadCloud === 'function') await window.arLoadCloud();
      if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();   // 読み込んだクラウドのマスターを入力補完へ
      _renderCloud();
      _renderActivePane();
    }
  };

  window.statsSetPane = statsSetPane;

  // === 🗂 マスター管理タブ（統計から独立したトップレベルタブ）===
  // マスター管理・エイリアス是正のサブタブ切替。パネル(#statsPane-master/-alias)は
  // #tab-master へ移設済み。ID 据え置きのため _renderMaster/_renderAlias はそのまま動く。
  function masterSetPane(paneId) {
    document.querySelectorAll('#tab-master .stats-tab-btn').forEach(b => {
      b.classList.remove('is-active'); b.setAttribute('aria-selected', 'false');
    });
    document.querySelectorAll('#tab-master .stats-pane').forEach(p => p.classList.remove('is-active'));
    const btn = document.getElementById('masterTabBtn-' + paneId);
    if (btn) { btn.classList.add('is-active'); btn.setAttribute('aria-selected', 'true'); }
    document.getElementById('statsPane-' + paneId)?.classList.add('is-active');
    if      (paneId === 'master') _renderMaster();
    else if (paneId === 'alias')  _renderAlias();
    else if (paneId === 'fix')    fixSetKind(_fixKind);
    else if (paneId === 'mailaddr' && typeof window.maddrRender === 'function') window.maddrRender();   // ✉ メールアドレス（js/mail-addr.js）
    else if (paneId === 'ship') {   // 📥 過去の出荷記録（js/shipment-history.js・あとから読む組 sales）
      if (typeof window.shpRender === 'function') window.shpRender();
      else if (typeof window.lazyLoad === 'function') window.lazyLoad('sales').then(() => { if (typeof window.shpRender === 'function') window.shpRender(); });
    }
  }
  window.masterSetPane = masterSetPane;

  // マスター管理の読み込みは 1 本にまとめる（タブを開く・他の画面から飛んでくる、のどちらから呼んでも同じ）。
  // 読み込み中ならその完了を待つだけ・最後に読んでから 60 秒以内なら読み直さない（画面は手元のデータですぐ出す）。
  const _MASTER_FRESH_MS = 60 * 1000;
  let _masterDataAt = 0, _masterLoadP = null, _jumpPending = false;
  function _ensureMasterData(force) {
    if (!_cloud()) return Promise.resolve(false);
    if (_masterLoadP) return _masterLoadP;
    if (!force && _masterDataAt && Date.now() - _masterDataAt < _MASTER_FRESH_MS) return Promise.resolve(false);
    _masterLoadP = (async () => {
      _cvMap = null;
      await Promise.all([
        _loadCloudVotes(),
        typeof window.synLoadCloud === 'function' ? window.synLoadCloud() : null,
        typeof window.mdLoadCloud === 'function' ? window.mdLoadCloud() : null,
        typeof window.arLoadCloud === 'function' ? window.arLoadCloud() : null,
      ]);
      if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();   // 読み込んだクラウドのマスターを入力補完へ
      _masterDataAt = Date.now();
      return true;
    })().finally(() => { _masterLoadP = null; });
    return _masterLoadP;
  }
  window.statsEnsureMasterData = _ensureMasterData;
  window.initMasterTab = async function () {
    _syncReturn();
    const _want = window.__masterWant === 'fix' ? 'fix' : 'master'; window.__masterWant = null;
    masterSetPane(_want);
    if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();
    const refreshed = await _ensureMasterData();
    if (!refreshed || _jumpPending) return;   // 飛んできたとき（statsJumpToMaster）は向こうで描く
    const active = document.querySelector('#tab-master .stats-pane.is-active');
    if (active && active.id === 'statsPane-alias') _renderAlias(); else if (active && active.id === 'statsPane-fix') fixSetKind(_fixKind); else _renderMaster();
  };
  // ===== 元の画面に戻る（他の画面からマスター管理へ飛んできたとき） =====
  // 飛ぶ直前の画面（タブ）とスクロール位置を覚え、マスター管理の上部に［← ○○に戻る］を出す。
  // ナビのボタンから自分でマスター管理を開いたときは出さない（戻り先を持たない）。
  let _ret = null, _retPending = false;
  function _markReturn() {
    const cur = document.querySelector('.tab-content.active');
    if (cur && cur.id !== 'tab-master') {
      const btn = document.querySelector('.cat-btn[aria-controls="' + cur.id + '"]');
      const label = btn ? (btn.textContent || '').replace(/[▾]/g, '').trim() : '';
      _ret = { tab: cur.id, y: window.scrollY, label: label || '元の画面' };
    }
    _retPending = true;
  }
  window.statsMarkMasterReturn = _markReturn;
  function _syncReturn() {
    if (!_retPending) _ret = null;   // ナビから開いた＝戻り先なし
    _retPending = false;
    let bar = document.getElementById('masterBackBar');
    if (!_ret) { if (bar) bar.hidden = true; return; }
    const tab = document.getElementById('tab-master');
    if (!tab) return;
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'masterBackBar'; bar.className = 'master-back-bar';
      bar.innerHTML = '<button type="button" class="master-back-btn" onclick="statsMasterGoBack()"></button>';
      tab.insertBefore(bar, tab.firstChild);
    }
    bar.querySelector('.master-back-btn').textContent = '← ' + _ret.label + 'に戻る';
    bar.hidden = false;
  }
  window.statsMasterReturnLabel = () => (_ret ? _ret.label : '');
  window.statsMasterGoBack = function () {
    const r = _ret; if (!r) return;
    // 詳細を未保存のまま戻ろうとしたら確かめる（破棄して戻る／やめる）
    const m = document.getElementById('mdDetailModal');
    if (m && m.dataset.mtDirty && typeof window.uiConfirm === 'function') {
      window.uiConfirm({ title: '保存していない変更があります', lines: ['このまま戻ると、入力した内容は失われます。', '変更：' + m.dataset.mtDirty], okLabel: '破棄して戻る', danger: true }).then(ok => {
        if (!ok) return; delete m.dataset.mtDirty; window.statsMasterGoBack();
      });
      return;
    }
    _ret = null;
    const bar = document.getElementById('masterBackBar'); if (bar) bar.hidden = true;
    if (typeof window.statsCloseMasterDetail === 'function' && document.getElementById('mdDetailModal')) window.statsCloseMasterDetail();
    const btn = document.querySelector('.cat-btn[aria-controls="' + r.tab + '"]');
    if (btn) btn.click();
    else if (typeof window.switchTab === 'function') window.switchTab(r.tab.replace(/^tab-/, ''));
    // 見積タブは app.js がスクロール位置を戻す。ほかのタブはここで戻す
    if (r.tab !== 'tab-quote-make') requestAnimationFrame(() => window.scrollTo({ top: r.y, behavior: 'instant' }));
  };

  // 昇格済みマスターを全フィールド分まとめて返す（alias-rules.js の datalist 補完用）
  window.statsGetMasters = function () {
    const cloudOn = _cloud() && _cvMap !== null;
    if (cloudOn) {
      const res = [];
      _cvMap.forEach(({ total }, key) => {
        if (total >= 1) {
          const sep = key.indexOf('\x00');
          const field = key.substring(0, sep);
          const value = key.substring(sep + 1);
          res.push({ field, value });
        }
      });
      return res;
    }
    return [];   // マスターはクラウド必須（未ログイン・読込前は空）
  };


  // === サブコンとキャリアの統合・段階 2 の前に：移行の影響範囲を数える（読み取りだけ。何も変更しない） ===
  // 「キャリアのマスター」を「サブコンのマスター」へ移すとき、そのまま移せるもの／サブコンに同じ会社があって合流が要るもの／
  // 別名が別のサブコンとぶつかる要判断のもの、を分けて数える。件数・使用件数・詳細の衝突・種別の自動判定の見込みも出す。
  const _cmKey = v => String(v || '').normalize('NFKC').toLowerCase().replace(/[\s　.,()（）・\-_'"’]/g, '').replace(/(株式会社|有限会社|co\.?ltd|ltd|inc|corp|kk)$/g, '');
  window.statsCarrierMigrationReport = async function () {
    const rep = { ok: true, notes: [] };
    if (!_cloud()) return { ok: false, notes: ['ログインしていないため、チーム共有のマスターを読めません。'] };
    if (_cvMap === null) await _loadCloudVotes();
    if (typeof window.synLoadCloud === 'function') await window.synLoadCloud();
    if (typeof window.mdLoadCloud === 'function') await window.mdLoadCloud();
    const masters = window.statsGetMasters();
    const syn = f => (typeof window.synGetGroups === 'function' ? window.synGetGroups(f) : []);
    const det = (f, v) => { const r = typeof window.mdGet === 'function' ? window.mdGet(f, v) : null; return (r && r.details) || {}; };
    const nonEmpty = d => Object.keys(d).filter(k => { const v = d[k]; return !(v == null || v === '' || (Array.isArray(v) && !v.length)); });
    // サブコン側の索引：名前（代表名・別名）→ 代表名
    const svIndex = new Map();
    masters.filter(m => m.field === 'sv').forEach(m => svIndex.set(_cmKey(m.value), m.value));
    syn('sv').forEach(g => { svIndex.set(_cmKey(g.canonical), g.canonical); (g.aliases || []).forEach(a => svIndex.set(_cmKey(a), g.canonical)); });
    // キャリア側：マスター（票あり）＋別名のグループの代表
    const carriers = new Map();   // 代表名 → { aliases }
    masters.filter(m => m.field === 'carrier').forEach(m => carriers.set(m.value, { aliases: [] }));
    syn('carrier').forEach(g => { const o = carriers.get(g.canonical) || { aliases: [] }; o.aliases = (g.aliases || []).slice(); carriers.set(g.canonical, o); });
    // 使用件数（統計の集計。読み込み前なら注意を出す）
    const usage = new Map();
    if (_data && _data.carrierGroups) _data.carrierGroups.forEach(g => g.variants.forEach(v => usage.set(v.value, (usage.get(v.value) || 0) + v.count)));
    else rep.notes.push('使用件数は、統計タブの「🔄 集計」を押したあとに出ます（案件データの集計が未読込です）。');
    const svUsageNames = new Set(); if (_data && _data.svGroups) _data.svGroups.forEach(g => g.variants.forEach(v => svUsageNames.add(v.value)));
    // ブックマークの種別（種別の自動判定の見込み）
    const bmTypes = {};
    if (typeof window.bmCarrierNamesForType === 'function') ['FCL', 'LCL', 'AIR', 'RORO', 'BREAKBULK'].forEach(t => window.bmCarrierNamesForType(t).forEach(n => { (bmTypes[_cmKey(n)] = bmTypes[_cmKey(n)] || []).push(t); }));
    const rules = typeof window.arGetRules === 'function' ? await window.arGetRules('carrier') : [];
    const pending = (_reqs || []).filter(r => r.status === 'pending' && r.field === 'carrier').length;
    const items = [];
    carriers.forEach((o, name) => {
      const names = [name, ...o.aliases];
      const keyHit = names.map(n => svIndex.get(_cmKey(n))).filter(Boolean);
      const sameSv = svIndex.get(_cmKey(name)) || null;          // 代表名どうしが同じ
      const aliasHits = [...new Set(o.aliases.map(a => svIndex.get(_cmKey(a))).filter(Boolean))].filter(x => x !== sameSv);
      const dc = nonEmpty(det('carrier', name)), ds = sameSv ? nonEmpty(det('sv', sameSv)) : [];
      const conflictKeys = sameSv ? dc.filter(k => ds.includes(k) && JSON.stringify(det('carrier', name)[k]) !== JSON.stringify(det('sv', sameSv)[k])) : [];
      let kind = 'move';
      if (aliasHits.length) kind = 'decide';           // 別名が別のサブコンの名前とぶつかる
      else if (sameSv) kind = 'merge';                 // 同じ会社がサブコンにもある
      const u = names.reduce((sum, n) => sum + (usage.get(n) || 0), 0);
      const types = [...new Set(names.flatMap(n => bmTypes[_cmKey(n)] || []))];
      items.push({ name, aliases: o.aliases, kind, sameSv, aliasHits, detailKeys: dc, conflictKeys, usage: u, bmTypes: types, votes: (_cvMap.get('carrier\x00' + name) || { total: 0 }).total, alsoInSvUsage: names.some(n => svUsageNames.has(n)) });
    });
    items.sort((a, b) => a.name.localeCompare(b.name, 'ja'));
    const count = k => items.filter(i => i.kind === k).length;
    Object.assign(rep, {
      total: items.length, move: count('move'), merge: count('merge'), decide: count('decide'),
      withAliases: items.filter(i => i.aliases.length).length, withDetails: items.filter(i => i.detailKeys.length).length,
      detailConflicts: items.filter(i => i.conflictKeys.length).length, rules: rules.length, pending,
      usageTotal: items.reduce((s, i) => s + i.usage, 0), usageKnown: !!(_data && _data.carrierGroups),
      typeKnown: items.filter(i => i.bmTypes.length).length, typeUnknown: items.filter(i => !i.bmTypes.length).length,
      svMasters: masters.filter(m => m.field === 'sv').length, items,
    });
    return rep;
  };
  window.statsShowCarrierMigrationReport = async function () {
    window.statsCloseMasterDetail && window.statsCloseMasterDetail();
    const old = document.getElementById('cmReportModal'); if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.id = 'cmReportModal'; wrap.className = 'md-modal-overlay'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
    wrap.innerHTML = '<div class="md-modal"><div class="md-modal-head"><h3>🔀 キャリア → サブコン 統合の影響範囲（読み取りのみ・何も変更しません）</h3><button type="button" class="md-modal-close" title="閉じる" onclick="document.getElementById(\'cmReportModal\').remove()">✕</button></div><div class="md-modal-body"><p>集計中…</p></div></div>';
    document.body.appendChild(wrap);
    const body = wrap.querySelector('.md-modal-body');
    const r = await window.statsCarrierMigrationReport();
    if (!r.ok) { body.innerHTML = '<p class="stats-empty">' + _esc(r.notes.join(' ')) + '</p>'; return; }
    const kindLabel = { move: 'そのまま移せる', merge: '合流が要る（サブコンに同じ会社）', decide: '要判断（別名が別のサブコンとぶつかる）' };
    const line = i => `<tr class="cm-${i.kind}"><td>${_esc(i.name)}</td><td>${kindLabel[i.kind].split('（')[0]}</td><td class="stats-num-col">${i.aliases.length}</td><td class="stats-num-col">${i.usage}</td>` +
      `<td>${i.sameSv ? '↔ ' + _esc(i.sameSv) : ''}${i.aliasHits.length ? ' ⚠別名が ' + i.aliasHits.map(_esc).join('、') + ' と一致' : ''}${i.conflictKeys.length ? ' ⚠詳細が食い違う：' + i.conflictKeys.map(_esc).join('、') : ''}</td>` +
      `<td>${i.bmTypes.length ? i.bmTypes.join('／') : '<span class="cm-na">判定不可</span>'}</td></tr>`;
    const kpi = (n, l, cls) => `<div class="kpi ${cls || ''}"><span class="n">${n}</span><span class="l">${l}</span></div>`;
    body.innerHTML =
      (r.notes.length ? `<p class="cm-note">ℹ ${r.notes.map(_esc).join('<br>')}</p>` : '') +
      `<div class="master-kpis">${kpi(r.total, '移行の対象（キャリアのマスター）')}${kpi(r.move, 'そのまま移せる')}${kpi(r.merge, '合流が要る')}${kpi(r.decide, '要判断')}</div>` +
      `<ul class="cm-facts"><li>別名を持つキャリア：<b>${r.withAliases}</b>社　／　詳細が入力済み：<b>${r.withDetails}</b>社（うち、サブコン側の詳細と食い違う：<b>${r.detailConflicts}</b>社）</li>` +
      `<li>キャリアの統合ルール（過去データの一括置換）：<b>${r.rules}</b>件　／　承認待ちの申請（キャリア）：<b>${r.pending}</b>件</li>` +
      `<li>過去案件での使用件数（キャリアとして）：<b>${r.usageKnown ? r.usageTotal : '未集計'}</b>　／　サブコンのマスター：<b>${r.svMasters}</b>件</li>` +
      `<li>サブコン種別を自動で付けられる見込み（ブックマークの種別から）：<b>${r.typeKnown}</b>社　／　判定できず手動：<b>${r.typeUnknown}</b>社</li></ul>` +
      `<table class="stats-table cm-table"><thead><tr><th>キャリア（マスター名）</th><th>分類</th><th class="stats-num-col">別名</th><th class="stats-num-col">使用</th><th>サブコン側との関係</th><th>種別の見込み</th></tr></thead><tbody>${r.items.map(line).join('') || '<tr><td colspan="6">キャリアのマスターはありません。</td></tr>'}</tbody></table>` +
      `<p class="stats-syn-hint">統計の集計軸（キャリア別／サブコン別）は、段階 3 で見直すまで変わりません。この画面は確認だけで、データは変更しません。</p>` +
      (typeof window.cmShowPlan === 'function' ? `<div class="cm-run"><button type="button" class="cm-plan-btn" onclick="cmShowPlan()">移行の変更一覧を見る（実行前の確認）</button></div>` : '');
  };

  // 港の一括登録と「国」の自動付与：過去の案件で使われた港（未登録）と、登録済みで国が無い港について、名前から国を推測して提案する。
  // 確認（チェックと国の修正）してから反映する。すでに国がある港は変えない。承認制のメンバーは、マスター登録が「申請」になる
  window.statsShowPortCountryAssist = async function (opts) {   // opts.used は試験用（港名→使用件数を直接渡す）
    if (typeof window.guessPortCountry !== 'function') return;
    const old = document.getElementById('pcAssistModal'); if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.id = 'pcAssistModal'; wrap.className = 'md-modal-overlay'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
    wrap.innerHTML = '<div class="md-modal"><div class="md-modal-head"><h3>🌐 港の一括登録・国の自動付与（候補）</h3><button type="button" class="md-modal-close" title="閉じる" onclick="document.getElementById(\'pcAssistModal\').remove()">✕</button></div><div class="md-modal-body"><p>集計中…（過去の案件を読み込んでいます）</p></div></div>';
    document.body.appendChild(wrap);
    const body = wrap.querySelector('.md-modal-body');
    if (!(opts && opts.used) && !_data && typeof window.statsRefresh === 'function') await window.statsRefresh();
    if (typeof window.mdLoadCloud === 'function') await window.mdLoadCloud();
    const aliasOf = typeof window.synGetNormalizeMap === 'function' ? window.synGetNormalizeMap('port') : {};
    const masterNames = new Set(window.statsGetMasters().filter(m => m.field === 'port').map(m => m.value));
    (typeof window.synGetGroups === 'function' ? window.synGetGroups('port') : []).forEach(g => masterNames.add(g.canonical));
    const used = new Map();   // 港名 → 使用件数（過去の案件）
    ((_data && _data.portGroups) || []).forEach(g => g.variants.forEach(v => { if (!aliasOf[v.value]) used.set(v.value, (used.get(v.value) || 0) + v.count); }));
    if (opts && opts.used) Object.keys(opts.used).forEach(n => used.set(n, opts.used[n]));
    const names = new Set([...masterNames, ...used.keys()]);
    const rows = [...names].map(n => {
      const d = (typeof window.mdGet === 'function' && window.mdGet('port', n)) || null;
      const have = d && d.details && d.details.country;
      return { name: n, isMaster: masterNames.has(n), have: have || '', guess: have ? '' : (window.guessPortCountry(n) || ''), count: used.get(n) || 0 };
    }).filter(r => !r.have)   // すでに国がある港は対象外
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ja'));
    const nNew = rows.filter(r => !r.isMaster).length, nHave = masterNames.size - rows.filter(r => r.isMaster).length;
    const clist = '<datalist id="pcCountryList">' + (window.COUNTRY_LIST || []).map(c => `<option value="${_eav(c.ja + '（' + c.code + '）')}">`).join('') + '</datalist>';
    body.innerHTML =
      `<p>未登録の港 <b>${nNew}</b> 件（過去の案件で使用）／国が未設定の登録済みの港 <b>${rows.length - nNew}</b> 件／国が付いている港 <b>${nHave}</b> 件（対象外）</p>` +
      `<p class="stats-syn-hint">チェックした港を、マスターに登録して国を付けます。国は、推測を直したり、空欄のまま（国なしで登録）にもできます。</p>` +
      `<div class="pc-scroll"><table class="stats-table cm-table"><thead><tr><th><input type="checkbox" id="pcAll" title="すべて選ぶ／外す" checked></th><th>港</th><th>状態</th><th class="stats-num-col">使用</th><th>国</th></tr></thead><tbody>` +
      (rows.map((r, i) => `<tr><td><input type="checkbox" class="pc-chk" data-i="${i}"${r.guess || r.isMaster ? ' checked' : ''}></td><td>${_esc(r.name)}</td><td>${r.isMaster ? '登録済み' : '未登録'}</td><td class="stats-num-col">${r.count || ''}</td>` +
        `<td><input type="text" class="ar-input pc-country" data-i="${i}" list="pcCountryList" value="${_eav(r.guess ? window.countryLabel(r.guess) : '')}" placeholder="${r.guess ? '' : '候補なし（入力して指定）'}"></td></tr>`).join('') || '<tr><td colspan="5">対象の港はありません。</td></tr>') +
      `</tbody></table></div>${clist}` +
      `<div class="cm-run"><button type="button" class="master-detail-save" id="pcApplyBtn"${rows.length ? '' : ' disabled'}>チェックした港を登録して国を付ける</button><span id="pcApplyMsg"></span></div>`;
    const all = body.querySelector('#pcAll');
    if (all) all.addEventListener('change', () => body.querySelectorAll('.pc-chk').forEach(c => { c.checked = all.checked; }));
    const btn = body.querySelector('#pcApplyBtn');
    if (btn) btn.addEventListener('click', async () => {
      const msg = body.querySelector('#pcApplyMsg');
      btn.disabled = true; msg.textContent = '　登録中…（件数が多いと少し時間がかかります）';
      try {
        const picks = [...body.querySelectorAll('.pc-chk')].filter(c => c.checked).map(c => ({ r: rows[+c.dataset.i], text: body.querySelector('.pc-country[data-i="' + c.dataset.i + '"]').value.trim() }));
        if (!picks.length) { msg.textContent = '　チェックした港がありません'; btn.disabled = false; return; }
        // 1) マスター登録（まとめて 1 回）。2) 国の付与（まとめて 1 回）。1 件ずつだと、件数分だけ通信が重なって遅くなる
        const newNames = picks.filter(x => !x.r.isMaster).map(x => x.r.name);
        const reg = newNames.length && typeof window.statsEnsureMasterMany === 'function' ? await window.statsEnsureMasterMany('port', newNames) : { done: 0, requested: 0, failed: 0 };
        let bad = 0; const items = [];
        picks.forEach(({ r, text }) => {
          const c = text ? window.findCountry(text) : null;
          if (text && !c) { bad++; return; }
          if (!c) return;
          const cur = (window.mdGet('port', r.name) || {}).details || {};
          if (!cur.country) items.push({ value: r.name, details: Object.assign({}, cur, { country: c.code }) });
        });
        const res = items.length ? await window.mdSaveMany('port', items) : { ok: 0, ng: 0 };
        msg.textContent = '　✅ 登録 ' + reg.done + ' 件' + (reg.requested ? '（承認待ちの申請 ' + reg.requested + ' 件）' : '') + '／国を付けた ' + res.ok + ' 件' + (bad ? '／国名が分からず飛ばした ' + bad + ' 件' : '') + ((res.ng || reg.failed) ? '／失敗 ' + (res.ng + reg.failed) + ' 件（理由は画面上部の通知）' : '');
      } catch (e) {
        msg.textContent = '　⚠ 実行できませんでした：' + (e && e.message || e);
      }
      btn.disabled = false;
      if (typeof window.statsLoadMasterCache === 'function') await window.statsLoadMasterCache();
      if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();
      if (typeof window.statsRerenderActive === 'function') window.statsRerenderActive();
    });
  };

  // 港名のプリセット（data/port-presets.js）：主要な港を、国ごとに選んでまとめてマスターへ登録する。英語名＝マスター名・日本語名＝別名・国を付ける
  window.statsShowPortPreset = async function () {
    const list = window.PORT_PRESETS || [];
    const old = document.getElementById('ppModal'); if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.id = 'ppModal'; wrap.className = 'md-modal-overlay'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
    wrap.innerHTML = '<div class="md-modal"><div class="md-modal-head"><h3>📦 港名のプリセットを登録</h3><button type="button" class="md-modal-close" title="閉じる" onclick="document.getElementById(\'ppModal\').remove()">✕</button></div><div class="md-modal-body"><p>読み込み中…</p></div></div>';
    document.body.appendChild(wrap);
    const body = wrap.querySelector('.md-modal-body');
    if (!list.length) { body.innerHTML = '<p class="stats-empty">プリセットのデータが読み込まれていません。</p>'; return; }
    if (typeof window.mdLoadCloud === 'function') await window.mdLoadCloud();
    const masterNames = new Set(window.statsGetMasters().filter(m => m.field === 'port').map(m => m.value));
    const aliasTaken = new Set();
    (typeof window.synGetGroups === 'function' ? window.synGetGroups('port') : []).forEach(g => { masterNames.add(g.canonical); (g.aliases || []).forEach(a => aliasTaken.add(a)); });
    const rows = list.map(p => ({ p, state: masterNames.has(p.name) ? 'have' : (aliasTaken.has(p.name) ? 'alias' : 'new') }));
    const byCc = new Map(); rows.forEach(r => { if (!byCc.has(r.p.cc)) byCc.set(r.p.cc, []); byCc.get(r.p.cc).push(r); });
    const contOrder = (window.COUNTRY_CONTINENTS || []).map(x => x.key), subOrder = (window.COUNTRY_SUBREGIONS || []).map(x => x.key);
    const ccKey = cc => { if (cc === 'JP') return -1; const r = window.countryRegion ? window.countryRegion(cc) : null; return r ? contOrder.indexOf(r.continent) * 100 + subOrder.indexOf(r.sub) : 9999; };   // 日本が先頭、そのあと大陸→小地域の順
    const ccs = [...byCc.keys()].sort((x, y) => ccKey(x) - ccKey(y) || x.localeCompare(y));
    const nNew = rows.filter(r => r.state === 'new').length;
    const asia = new Set((window.COUNTRY_LIST || []).filter(c => { const r = window.countryRegion ? window.countryRegion(c.code) : null; return r && r.continent === 'AS'; }).map(c => c.code));
    const admin = typeof _isAdmin === 'function' ? _isAdmin() : false;
    const restricted = typeof window.statsAliasNeedsApproval === 'function' && window.statsAliasNeedsApproval();
    const sec = cc => {
      const rs = byCc.get(cc), nn = rs.filter(r => r.state === 'new').length;
      return `<details class="pp-country" data-cc="${_eav(cc)}"${cc === 'JP' ? ' open' : ''}><summary><label><input type="checkbox" class="pp-ccchk" data-cc="${_eav(cc)}"${cc === 'JP' && nn ? ' checked' : ''}${nn ? '' : ' disabled'}> <b>${_esc(window.countryJa ? window.countryJa(cc) : cc)}</b>（${cc}）</label> <span class="pp-cnt">新規 ${nn} ／ 全 ${rs.length}</span></summary>` +
        `<div class="pp-ports">${rs.map(r => `<label class="pp-port${r.state === 'new' ? '' : ' is-have'}"><input type="checkbox" class="pp-chk" data-name="${_eav(r.p.name)}"${r.state === 'new' && cc === 'JP' ? ' checked' : ''}${r.state === 'new' ? '' : ' disabled'}> ${_esc(r.p.name)}${r.p.ja ? `<span class="pp-ja">${_esc(r.p.ja)}</span>` : ''}${r.state === 'new' ? '' : '<span class="pp-state">' + (r.state === 'have' ? '登録済み' : '別名で登録済み') + '</span>'}</label>`).join('')}</div></details>`;
    };
    body.innerHTML =
      `<p>プリセットの港 <b>${rows.length}</b> 件のうち、未登録は <b>${nNew}</b> 件です。登録したい港を選んでください（国ごとにまとめて選べます）。</p>` +
      `<ul class="cm-facts"><li>英語名（大文字）がマスター名、日本語名は別名（横浜で入力しても YOKOHAMA になる）、国も付きます。</li><li>すでに登録済みの港は、選べません（変更しません）。</li>` +
      (restricted && !admin ? '<li>承認制のため、登録は管理者への申請になります（日本語の別名は、承認後に管理者が追加します）。</li>' : '') + '</ul>' +
      `<div class="pp-quick"><button type="button" class="master-type-preset" data-q="jp">日本だけ</button><button type="button" class="master-type-preset" data-q="asia">日本とアジア</button><button type="button" class="master-type-preset" data-q="all">すべて</button><button type="button" class="master-type-preset" data-q="none">すべて解除</button><span id="ppSel" class="pp-cnt"></span></div>` +
      `<div class="pc-scroll">${ccs.map(sec).join('')}</div>` +
      `<div class="cm-run"><button type="button" class="master-detail-save" id="ppApplyBtn">選んだ港を登録する</button><span id="ppMsg"></span></div>`;
    const chks = () => [...body.querySelectorAll('.pp-chk:not(:disabled)')];
    const upd = () => { const n = chks().filter(c => c.checked).length; body.querySelector('#ppSel').textContent = '　選択中 ' + n + ' 件'; const b = body.querySelector('#ppApplyBtn'); b.disabled = !n; b.textContent = n ? '選んだ ' + n + ' 件の港を登録する' : '選んだ港を登録する'; };
    const setCc = (cc, on) => { body.querySelectorAll('.pp-chk').forEach(c => { const r = rows.find(x => x.p.name === c.dataset.name); if (r && r.p.cc === cc && !c.disabled) c.checked = on; }); const k = body.querySelector('.pp-ccchk[data-cc="' + cc + '"]'); if (k && !k.disabled) k.checked = on; };
    body.addEventListener('change', e => { const t = e.target; if (t.classList.contains('pp-ccchk')) setCc(t.dataset.cc, t.checked); upd(); });
    body.querySelectorAll('.pp-quick [data-q]').forEach(btn => btn.addEventListener('click', () => { const q = btn.dataset.q; ccs.forEach(cc => setCc(cc, q === 'all' || (q === 'jp' && cc === 'JP') || (q === 'asia' && (cc === 'JP' || asia.has(cc))))); upd(); }));
    upd();
    body.querySelector('#ppApplyBtn').addEventListener('click', async () => {
      const btn = body.querySelector('#ppApplyBtn'), msg = body.querySelector('#ppMsg');
      const picks = chks().filter(c => c.checked).map(c => rows.find(x => x.p.name === c.dataset.name).p);
      if (!picks.length) return;
      btn.disabled = true; msg.textContent = '　登録中…（件数が多いと少し時間がかかります）';
      try {
        const reg = await window.statsEnsureMasterMany('port', picks.map(p => p.name));
        const items = [];
        picks.forEach(p => { const cur = (window.mdGet('port', p.name) || {}).details || {}; if (!cur.country) items.push({ value: p.name, details: Object.assign({}, cur, { country: p.cc }) }); });
        const res = reg.done && items.length ? await window.mdSaveMany('port', items) : { ok: 0, ng: 0 };
        const al = reg.done ? await window.synAddAliasesMany('port', picks.filter(p => p.ja).map(p => ({ canonical: p.name, aliases: [p.ja] }))) : { added: 0, skipped: 0 };
        msg.textContent = '　✅ 登録 ' + reg.done + ' 件' + (reg.requested ? '（承認待ちの申請 ' + reg.requested + ' 件）' : '') + '／国を付けた ' + res.ok + ' 件／日本語の別名 ' + al.added + ' 件' + (al.restricted ? '（承認制のため別名は管理者が追加）' : '') + (reg.failed ? '／失敗 ' + reg.failed + ' 件' : '');
      } catch (e) {
        msg.textContent = '　⚠ 実行できませんでした：' + (e && e.message || e);
      }
      if (typeof window.statsLoadMasterCache === 'function') await window.statsLoadMasterCache();
      if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();
      if (typeof window.statsRerenderActive === 'function') window.statsRerenderActive();
      btn.disabled = false;
    });
  };

  // 表記ゆれチェック（js/drift-check.js）用：全期間の表記グループと、判定に使う正規化・読み込み状態
  window.statsDriftInput = function () {
    const d = _build('both', true);
    return { customer: d.customerGroups, sv: d.svGroups, port: d.portGroups, nm: d.nmGroups, un: d.unGroups };
  };
  window.statsNormalizeKey = _normalize;
  // マスター一覧のカード用：この名前に表記ゆれ（同じ読みで別の綴り）があるか。読み取りだけ・30 秒使い回す（Design 29 ③の［表記ゆれ ▸ 直す］）
  let _driftCache = null;
  window.statsMasterHasDrift = function (field, name) {
    try {
      if (!_driftCache || Date.now() - _driftCache.t > 30000) _driftCache = { t: Date.now(), d: window.statsDriftInput() };
      const gs = _driftCache.d[field]; if (!gs) return false;
      return gs.some(g => g.variants.length > 1 && g.variants.some(v => v.value === name));
    } catch (e) { return false; }
  };
  window.statsMasterFieldFilter = () => _masterFieldFilter;
  window.statsMastersReady = () => _cloud() && _cvMap !== null;

  window.statsRefresh = async function () {
    const btn = document.querySelector('.stats-refresh-btn');
    if (btn) { btn.disabled = true; btn.textContent = '⌛ 更新中…'; }
    try {
      _data  = null;
      _ledgerCache = null;
      _cvMap = null;
      const source = document.getElementById('statsSource')?.value || 'both';
      if (source !== 'local' && _cloud() && typeof window.cloudListPresets === 'function') {
        await window.cloudListPresets(true);
      }
      _data  = _build(source);
      _updateSummary();
      _renderCloud();
      if (_cloud()) {
        await _loadCloudVotes();
        if (typeof window.synLoadCloud === 'function') await window.synLoadCloud();
        if (typeof window.mdLoadCloud === 'function') await window.mdLoadCloud();
        if (typeof window.arLoadCloud === 'function') await window.arLoadCloud();
      }
      _renderCloud();
      _renderActivePane();
      if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '🔄 集計'; }
    }
  };

  // 入力欄の横の印用：この名称のマスター状態。'master'（登録済み）／'pending'（申請中・承認待ち）／'none'（未登録）／
  // 'unknown'（ログインしていない・読込前・その項目のマスターが 1 件も無い＝判定しない）
  window.statsMasterState = function (field, value) {
    // サブコン欄に入れた代理店（2026-12）は登録済みとみなす（「⚠ サブコン未登録」を出さない）
    if (field === 'sv' && _cloud() && _cvMap !== null && (_cvMap.get('agent\x00' + value) || { total: 0 }).total >= 1) return 'master';
    if (!_cloud() || _cvMap === null || !(_cvFieldCount[field] > 0)) return 'unknown';
    if ((_cvMap.get(field + '\x00' + value) || { total: 0 }).total >= 1) return 'master';
    return _pendingReq(field, value) ? 'pending' : 'none';
  };
  // 代理店（2026-12）のマスターに入っている名前か（別名で入力しても代表名で見る）。見積の明細のサブコン欄に入れた代理店の見分けに使う
  window.statsIsAgent = function (value) {
    const v = String(value || '').trim(); if (!v || !_cloud() || _cvMap === null) return false;
    const has = x => (_cvMap.get('agent\x00' + x) || { total: 0 }).total >= 1;
    if (has(v)) return true;
    const c = typeof window.nameCanon === 'function' ? window.nameCanon('agent', v) : '';
    return !!(c && c !== v && has(c));
  };
  window.statsIsApprovalOn = () => _approvalOn() && !_isAdmin();   // メンバーの登録が「申請」になるか（確認画面の文言用）
  window.statsToggleVote = async function (field, value) {
    // 承認制では「マスターかどうか」で切り替える（管理者は解除、メンバーは申請）
    const wasVoted = _approvalOn() ? _voteInfo(field, value).total > 0 : _voteInfo(field, value).isMine;
    try {
      if (wasVoted) await _demote(field, value);
      else          await _promote(field, value);
    } catch (err) {
      console.error('[statsToggleVote] promote/demote failed:', err);
      if (typeof window.quoteShowToast === 'function') window.quoteShowToast('マスター登録に失敗しました: ' + err.message);
      return;
    }
    try {
      _renderActivePane();
      _renderMaster();
      if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();
    } catch (err) {
      console.error('[statsToggleVote] render failed:', err);
    }
    const isCloud = _cloud();
    const actionMsg = wasVoted ? '⭐ マスター登録を解除しました' : `⭐ マスターに登録しました（${isCloud ? 'クラウド' : 'ローカル'}）`;
    if (typeof window.quoteShowToast === 'function') window.quoteShowToast(actionMsg);
  };

  // 後方互換
  window.statsPromote = async function (f, v) { await _promote(f, v); _renderActivePane(); };
  window.statsDemote  = async function (f, v) { await _demote(f, v);  _renderMaster(); };

  // 統合（A案）: 同義グループの代表設定/統合から呼ぶ冪等ヘルパー。
  // 代表は自動マスター化、別名はマスター解除（自分の票のみ操作）。
  window.statsEnsureMaster = async function (field, value) {
    try {
      const v = _voteInfo(field, value);
      if (_approvalOn() ? v.total === 0 : !v.isMine) await _promote(field, value);
    }
    catch (err) { console.error('[statsEnsureMaster]', err); }
  };
  window.statsEnsureNotMaster = async function (field, value) {
    try {
      if (_approvalOn()) { if (_isAdmin() && _voteInfo(field, value).total > 0) await _demote(field, value); }   // メンバーは何もしない（解除は管理者）
      else if (_voteInfo(field, value).isMine) await _demote(field, value);
    }
    catch (err) { console.error('[statsEnsureNotMaster]', err); }
  };

  window.statsMasterAddAbbrev = function (field, value) {
    const labels = { sv: 'サブコン', carrier: 'キャリア', nm: '品名', un: '単位', customer: 'お客様', agent: '代理店', port: '港', icd: 'ICD' };
    const safeId = 'abbrev-inline-' + Math.random().toString(36).slice(2, 7);
    const tr = Array.from(document.querySelectorAll('#statsPane-master tr[data-mfield]'))
      .find(r => r.dataset.mfield === field && r.dataset.mvalue === value);
    const btn = tr && tr.querySelector('.stats-master-abbrev-add');
    if (!btn) return;
    // 既存の「＋ 別名」ボタンだけを入力フォームに置換（同じセルの別名チップは残す）
    const form = document.createElement('span');
    form.className = 'stats-abbrev-inline-form';
    form.innerHTML =
      `<input id="${safeId}" class="stats-abbrev-input" type="text" placeholder="別名・略称を入力（${labels[field] || field}）" maxlength="60">` +
      `<button class="stats-abbrev-ok" onclick="statsMasterAddAbbrevCommit('${_ea(field)}','${_ea(value)}','${safeId}')">追加</button>` +
      `<button class="stats-abbrev-cancel" onclick="_renderMaster()">取消</button>`;
    btn.replaceWith(form);
    const inp = document.getElementById(safeId);
    if (!inp) return;
    inp.focus();
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') window.statsMasterAddAbbrevCommit(field, value, safeId);
      if (e.key === 'Escape') _renderMaster();
    });
  };

  window.statsMasterAddAbbrevCommit = async function (field, value, inputId) {
    const input = document.getElementById(inputId);
    const abbrev = input ? input.value.trim() : '';
    if (!abbrev) { _renderMaster(); return; }
    // 単位の同義グループはこのブラウザの単位グループ（uaGetGroups）に持つ。それ以外はクラウドの同義グループ
    const unitGroup = field === 'un' && typeof window.uaGetGroups === 'function' && window.uaGetGroups().some(g => g.canonical === value);
    if (unitGroup && typeof window.uaAddAlias === 'function') window.uaAddAlias(abbrev, value);
    else if (typeof window.arAddAbbrevPair === 'function') await window.arAddAbbrevPair(field, abbrev, value);
    _renderMaster();
  };

  window.statsToggleHelp = function () {
    const p = document.getElementById('statsHelpPanel');
    if (!p) return;
    p.hidden = !p.hidden;
  };

  // === CSV エクスポート ===

  window.statsExportCsv = function (paneId) {
    if (!_data) return;
    let csv = '';
    const esc = v => '"' + String(v||'').replace(/"/g, '""') + '"';
    if (paneId === 'sv' || paneId === 'carrier') {
      const groups = paneId === 'sv' ? _data.svGroups : _data.carrierGroups;
      csv = 'サブコン/キャリア名,件数,バリアント数\n' +
        groups.map(g => [esc(g.variants[0].value), g.total, g.variants.length].join(',')).join('\n');
    } else if (paneId === 'nm') {
      csv = '品名,件数,バリアント数\n' +
        _data.nmGroups.map(g => [esc(g.variants[0].value), g.total, g.variants.length].join(',')).join('\n');
    } else if (paneId === 'un') {
      csv = '単位,件数\n' +
        _data.unGroups.map(g => [esc(g.variants[0].value), g.total].join(',')).join('\n');
    }
    if (!csv) return;
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'stats-' + paneId + '-' + new Date().toISOString().slice(0,10) + '.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

})();
