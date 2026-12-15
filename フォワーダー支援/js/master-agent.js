// 🌏 代理店（2026-12・お客様・サブコンと並ぶマスターの 3 つ目の種類 'agent'）
//   サブコンとして登録してあった代理店を、1 社ずつ「代理店」へ移す（自動では移さない・管理者だけ）。
//   移すもの：マスターの登録・詳細（サブコン種別と「同じ会社」は外す）・別名・添付ファイル・ニュース（関数 master_move_kind＝docs/sql/master-agent.sql）
//   サブコン側の詳細は代理店へ写したあと消す（同じ担当者のメールが「サブコン」と判定されないように）。見積の明細のサブコン欄では、代理店の名前もそのまま使える（過去の案件の名前も変えない）
(function () {
  'use strict';
  const _isAdmin = () => window._myRole === 'admin';
  const _toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'success', ms || 3600); };
  const _client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);

  // 🔀 マスターの種類を変える（2026-12・お客様／サブコン／代理店のどの向きにも・管理者だけ）
  //   間違えた種類に登録した会社を直す・サブコンとして登録してあった代理店を移す。
  //   移すもの：マスターの登録・詳細（移す先に無い項目は外す）・別名・添付ファイル・ニュース（関数 master_move_kind）。
  //   移す先に同じ名前がもうあれば、担当者は足し合わせ、ほかの項目は移す先の値を残す。元の種類の登録・詳細・別名のまとまりは外す。
  const KT = { customer: { t: 'お客様', ic: '🙋' }, sv: { t: 'サブコン', ic: '🚚' }, agent: { t: '代理店', ic: '🌏' } };
  window.MA_KINDS = KT;
  const ONLY = { svTypes: 'sv', docForm: 'customer' };   // その種類にしか無い項目
  const LBL = { svTypes: 'サブコン種別', docForm: '御見積書の形' };
  // 移す前の確認に出す中身（何も変更しない）
  window.maKindPlan = function (from, to, name) {
    const v = String(name || '').trim();
    const rec = typeof window.mdGet === 'function' ? window.mdGet(from, v) : null;
    const d = Object.assign({}, (rec && rec.details) || {});
    const dropped = [];
    Object.keys(ONLY).forEach(k => { if (ONLY[k] !== to && d[k] != null && !(Array.isArray(d[k]) && !d[k].length) && d[k] !== '') { dropped.push(LBL[k] + (Array.isArray(d[k]) ? '（' + d[k].join('・') + '）' : '')); } if (ONLY[k] !== to) delete d[k]; });
    if (d.twin) dropped.push('同じ会社（' + d.twin + '）'); delete d.twin;
    const keys = Object.keys(d).filter(k => { const x = d[k]; return !(x == null || x === '' || (Array.isArray(x) && !x.length)); });
    const g = (typeof window.synGetGroups === 'function' ? window.synGetGroups(from) : []).find(x => x.canonical === v);
    const aliases = g ? (g.aliases || []).slice() : [];
    const tgt = typeof window.mdGet === 'function' ? window.mdGet(to, v) : null;
    const exists = !!tgt || (typeof window.statsMasterState === 'function' && to !== 'agent' && window.statsMasterState(to, v) === 'master' && !(to === 'sv' && window.statsIsAgent && window.statsIsAgent(v))) || (to === 'agent' && typeof window.statsIsAgent === 'function' && window.statsIsAgent(v));
    return { from, to, name: v, details: keys.length ? d : null, keys, aliases, dropped, exists, target: (tgt && tgt.details) || null, hasGroup: !!g };
  };
  // 移す先にもう詳細があるとき：担当者は足し合わせ（同じメールは 1 人）、ほかは移す先の値を残す
  function mergeDetails(src, dst) {
    if (!dst) return src;
    const out = Object.assign({}, src || {}, dst);
    const cs = [].concat(Array.isArray(dst.contacts) ? dst.contacts : [], Array.isArray(src && src.contacts) ? src.contacts : []);
    const seen = new Set();
    out.contacts = cs.filter(c => { const k = String((c && (c.email || c.name)) || '').trim().toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; });
    if (!out.contacts.length) delete out.contacts;
    return out;
  }
  window.maMoveKind = async function (from, to, name) {
    if (!KT[from] || !KT[to] || from === to) return { ok: false, reason: 'bad-args' };
    if (!_isAdmin()) { _toast('マスターの種類を変えるのは管理者だけができます', 'warn'); return { ok: false, reason: 'not-admin' }; }
    const p = window.maKindPlan(from, to, name);
    if (!p.name) return { ok: false, reason: 'no-name' };
    const F = KT[from], T = KT[to];
    const lines = [
      '「' + p.name + '」を' + F.t + 'のマスターから外し、' + T.t + 'のマスターとして登録します。',
      '担当者・住所などの詳細' + (p.aliases.length ? '・別名 ' + p.aliases.length + ' 件' : '') + '・添付ファイル・ニュースも' + T.t + 'へ移します。',
      p.exists ? T.t + 'のマスターに同じ名前がもうあります。担当者は足し合わせ、ほかの項目は' + T.t + '側の値を残します。' : '',
      '過去の見積・案件に入っている名前は変わりません。',
    ].filter(Boolean);
    if (p.dropped.length) lines.push(T.t + 'には無い項目は移しません：' + p.dropped.join('、') + '。');
    const ok = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: T.ic + ' ' + T.t + 'へ移しますか？', lines, okLabel: T.t + 'へ移す' })
      : window.confirm(lines.join('\n'));
    if (!ok) return { ok: false, reason: 'cancel' };
    const fail = [];
    try {
      if (typeof window.statsEnsureMaster === 'function') await window.statsEnsureMaster(to, p.name);
      if (p.details || p.target) { const r = await window.mdSave(to, p.name, mergeDetails(p.details || {}, p.target)); if (!r) fail.push('詳細を保存できませんでした'); }
      for (const a of p.aliases) { try { await window.synAddAlias(to, a, p.name); } catch (e) { fail.push('別名「' + a + '」：' + (e && e.message || e)); } }
      const c = _client();
      if (c && c.rpc) {
        const { error } = await c.rpc('master_move_kind', { p_from: from, p_to: to, p_value: p.name });
        if (error) fail.push('添付ファイル・ニュースを移せませんでした（' + (error.message || error) + '）');
      }
      if (!fail.length) {
        if (p.hasGroup && typeof window.synRemoveGroup === 'function') await window.synRemoveGroup(from, p.name);
        if (typeof window.statsDemote === 'function') await window.statsDemote(from, p.name);
        if (typeof window.mdDelete === 'function' && typeof window.mdGet === 'function' && window.mdGet(from, p.name)) await window.mdDelete(from, p.name);
      }
    } catch (e) { fail.push(String(e && e.message || e)); }
    if (typeof window.statsLoadMasterCache === 'function') { try { await window.statsLoadMasterCache(); } catch (e) { /* 次の読み込みで直る */ } }
    if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();
    if (window.OpsSender && window.OpsSender.reset) window.OpsSender.reset();
    if (fail.length) {
      _toast(T.t + 'へ移す途中で止まりました：' + fail[0] + '（' + F.t + 'の登録はそのまま残しています）', 'error', 7000);
      return { ok: false, fail };
    }
    _toast('「' + p.name + '」を' + T.t + 'へ移しました', 'success');
    if (typeof window.statsCloseMasterDetail === 'function' && document.getElementById('mdDetailModal')) window.statsCloseMasterDetail();
    if (typeof window.statsJumpToMaster === 'function') window.statsJumpToMaster(to, p.name);
    return { ok: true };
  };
  // 以前の入口（サブコン → 代理店）
  window.maMovePlan = name => window.maKindPlan('sv', 'agent', name);
  window.maMoveToAgent = name => window.maMoveKind('sv', 'agent', name);
  // 詳細の［🔀 種類を変える ▾］：ほかの 2 つの種類のボタンを開く
  window.maKindBtnHtml = function (field, value) {
    if (!KT[field] || !_isAdmin()) return '';
    const ea = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const others = Object.keys(KT).filter(k => k !== field);
    return '<details class="master-detail-kind"><summary title="間違えた種類に登録した会社を、ほかの種類（お客様・サブコン・代理店）へ移します（詳細・別名・添付・ニュースも一緒に・管理者だけ）">🔀 種類を変える</summary><span class="md-kind-menu">' +
      others.map(k => '<button type="button" class="master-detail-kind-to" data-to="' + k + '" onclick="maMoveKind(\'' + field + '\',\'' + k + '\',\'' + ea(value) + '\')">' + KT[k].ic + ' ' + KT[k].t + 'へ移す</button>').join('') + '</span></details>';
  };
})();
