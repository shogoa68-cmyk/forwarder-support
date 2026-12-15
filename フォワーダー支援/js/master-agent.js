// 🌏 代理店（2026-12・お客様・サブコンと並ぶマスターの 3 つ目の種類 'agent'）
//   サブコンとして登録してあった代理店を、1 社ずつ「代理店」へ移す（自動では移さない・管理者だけ）。
//   移すもの：マスターの登録・詳細（サブコン種別と「同じ会社」は外す）・別名・添付ファイル・ニュース（関数 master_move_kind＝docs/sql/master-agent.sql）
//   サブコン側の詳細は代理店へ写したあと消す（同じ担当者のメールが「サブコン」と判定されないように）。見積の明細のサブコン欄では、代理店の名前もそのまま使える（過去の案件の名前も変えない）
(function () {
  'use strict';
  const _isAdmin = () => window._myRole === 'admin';
  const _toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'success', ms || 3600); };
  const _client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);

  // 移す前の確認に出す中身（何も変更しない）
  window.maMovePlan = function (name) {
    const v = String(name || '').trim();
    const rec = typeof window.mdGet === 'function' ? window.mdGet('sv', v) : null;
    const d = Object.assign({}, (rec && rec.details) || {});
    const dropped = [];
    if (Array.isArray(d.svTypes) && d.svTypes.length) dropped.push('サブコン種別（' + d.svTypes.join('・') + '）');
    if (d.twin) dropped.push('同じ会社（お客様としての登録：' + d.twin + '）');
    delete d.svTypes; delete d.twin;
    const keys = Object.keys(d).filter(k => { const x = d[k]; return !(x == null || x === '' || (Array.isArray(x) && !x.length)); });
    const g = (typeof window.synGetGroups === 'function' ? window.synGetGroups('sv') : []).find(x => x.canonical === v);
    const aliases = g ? (g.aliases || []).slice() : [];
    const already = typeof window.statsIsAgent === 'function' && window.statsIsAgent(v);
    return { name: v, details: keys.length ? d : null, keys, aliases, dropped, already, hasGroup: !!g };
  };

  window.maMoveToAgent = async function (name) {
    if (!_isAdmin()) { _toast('代理店へ移すのは管理者だけができます', 'warn'); return { ok: false, reason: 'not-admin' }; }
    const p = window.maMovePlan(name);
    if (!p.name) return { ok: false, reason: 'no-name' };
    const lines = [
      '「' + p.name + '」をサブコンのマスターから外し、代理店のマスターとして登録します。',
      '担当者・住所などの詳細' + (p.aliases.length ? '・別名 ' + p.aliases.length + ' 件' : '') + '・添付ファイル・ニュースも代理店へ移します。',
      '見積の明細のサブコン欄では、これまでどおりこの名前を選べます（過去の案件は変わりません）。',
    ];
    if (p.dropped.length) lines.push('代理店には無い項目は移しません：' + p.dropped.join('、') + '。');
    const ok = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: '🌏 代理店へ移しますか？', lines, okLabel: '代理店へ移す' })
      : window.confirm(lines.join('\n'));
    if (!ok) return { ok: false, reason: 'cancel' };
    const fail = [];
    try {
      if (typeof window.statsEnsureMaster === 'function') await window.statsEnsureMaster('agent', p.name);
      if (p.details) { const r = await window.mdSave('agent', p.name, p.details); if (!r) fail.push('詳細を保存できませんでした'); }
      for (const a of p.aliases) { try { await window.synAddAlias('agent', a, p.name); } catch (e) { fail.push('別名「' + a + '」：' + (e && e.message || e)); } }
      const c = _client();
      if (c && c.rpc) {
        const { error } = await c.rpc('master_move_kind', { p_from: 'sv', p_to: 'agent', p_value: p.name });
        if (error) fail.push('添付ファイル・ニュースを移せませんでした（' + (error.message || error) + '）');
      }
      if (!fail.length) {
        if (p.hasGroup && typeof window.synRemoveGroup === 'function') await window.synRemoveGroup('sv', p.name);
        if (typeof window.statsDemote === 'function') await window.statsDemote('sv', p.name);
        if (typeof window.mdDelete === 'function' && typeof window.mdGet === 'function' && window.mdGet('sv', p.name)) await window.mdDelete('sv', p.name);
      }
    } catch (e) { fail.push(String(e && e.message || e)); }
    if (typeof window.statsLoadMasterCache === 'function') { try { await window.statsLoadMasterCache(); } catch (e) { /* 次の読み込みで直る */ } }
    if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();
    if (window.OpsSender && window.OpsSender.reset) window.OpsSender.reset();
    if (fail.length) {
      _toast('代理店へ移す途中で止まりました：' + fail[0] + '（サブコンの登録はそのまま残しています）', 'error', 7000);
      return { ok: false, fail };
    }
    _toast('「' + p.name + '」を代理店へ移しました', 'success');
    if (typeof window.statsCloseMasterDetail === 'function' && document.getElementById('mdDetailModal')) window.statsCloseMasterDetail();
    if (typeof window.statsJumpToMaster === 'function') window.statsJumpToMaster('agent', p.name);
    return { ok: true };
  };
})();
