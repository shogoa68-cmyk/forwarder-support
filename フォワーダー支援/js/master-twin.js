/* ============================================================
 * 🔁 お客様とサブコンを兼ねる会社（2026-12）
 *
 *   ある会社が、ある取引ではお客様、別の取引ではサブコンになることがある。
 *   マスターは種別ごと（お客様／サブコン）に別の登録のままにして、2 つの登録を「同じ会社」としてつなぐ。
 *     ・つなぎ先は詳細の details.twin（もう一方の種別のマスター名）。保存すると相手の側にも書く（両側に持つ）
 *     ・名前が違ってもつなげる（例：お客様「ABC物流株式会社」⇔ サブコン「ABC物流」）
 *     ・つないでいなくても、同じ名前で両方に登録してあれば「同じ会社」とみなす（以前からの 🔁 の印と同じ）
 *   使うところ
 *     ・マスター一覧の印「🔁 サブコンにも登録／サブコンとしても：○○」（stats.js _bothChip）
 *     ・詳細の「同じ会社（サブコンとしての登録）」の欄（stats.js _mdFieldsHtml → mtTwinFieldHtml）
 *       もう一方の担当者・住所を見せる／［＋ サブコンにも登録］で担当者・住所を写して登録画面を開く
 *     ・メールの差出人の判定（quote/ops-sender.js）：この案件に入っている方の役で出す
 *   SQL 不要（master_details の details に入れるだけ）
 * ============================================================ */
(function () {
  'use strict';
  const OTHER = { customer: 'sv', sv: 'customer' };
  const LABEL = { customer: 'お客様', sv: 'サブコン' };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ea = s => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const canon = (f, v) => { v = String(v == null ? '' : v).trim(); if (!v) return ''; try { return (typeof window.nameCanon === 'function' && window.nameCanon(f, v)) || v; } catch (e) { return v; } };
  const mdAll = f => (typeof window.mdGetAll === 'function' ? window.mdGetAll(f) : []);
  const mdGet = (f, v) => (typeof window.mdGet === 'function' ? window.mdGet(f, v) : null);
  const toast = (m, t) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'success', t === 'warn' ? 6000 : undefined); };

  // その種別のマスターにある名前か（投票のマスター・別名グループの代表）
  function registered(f, v) {
    if (!v) return false;
    const ms = typeof window.statsGetMasters === 'function' ? window.statsGetMasters() : [];
    if (ms.some(m => m.field === f && m.value === v)) return true;
    const gs = typeof window.synGetGroups === 'function' ? window.synGetGroups(f) : [];
    return gs.some(g => g.canonical === v);
  }
  // その種別のマスター名の一覧（候補用）
  function masterNames(f) {
    const set = new Set();
    (typeof window.statsGetMasters === 'function' ? window.statsGetMasters() : []).forEach(m => { if (m.field === f && m.value) set.add(m.value); });
    (typeof window.synGetGroups === 'function' ? window.synGetGroups(f) : []).forEach(g => { if (g.canonical) set.add(g.canonical); });
    mdAll(f).forEach(m => { if (m.value) set.add(m.value); });
    return [...set].sort((a, b) => a.localeCompare(b, 'ja'));
  }
  // 自分の詳細に書いたつなぎ先（無ければ ''）
  function ownTwin(field, name) {
    const r = mdGet(field, name) || mdGet(field, canon(field, name));
    return (r && r.details && String(r.details.twin || '').trim()) || '';
  }
  // もう一方の登録の名前（つないだ相手 → 相手の側に書いたつなぎ → 同じ名前の登録 の順。無ければ ''）
  window.mdTwinOf = function (field, name) {
    const o = OTHER[field]; if (!o) return '';
    const me = canon(field, name); if (!me) return '';
    const t = ownTwin(field, me) || ownTwin(field, name);
    if (t) return canon(o, t) || t;
    const back = mdAll(o).find(m => m.details && m.details.twin && canon(field, m.details.twin) === me);
    if (back) return back.value;
    if (registered(o, me) || mdGet(o, me)) return me;
    return '';
  };

  // 詳細の欄「同じ会社（サブコンとしての登録）」。入力欄の id は md_twin（保存は stats.js の共通の読み取り）
  window.mtTwinFieldHtml = function (id, s, field, value, details) {
    const o = OTHER[field]; if (!o) return '';
    const cur = String((details && details.twin) || '').trim() || (value ? window.mdTwinOf(field, value) : '');
    const names = masterNames(o).filter(v => v !== cur);
    let info = '';
    if (value && cur) {
      const r = mdGet(o, cur) || mdGet(o, canon(o, cur));
      const d = (r && r.details) || {};
      const cs = (typeof window.mdContactsOf === 'function' ? window.mdContactsOf(d) : (d.contacts || [])).filter(c => c && (c.name || c.email));
      const ppl = cs.slice(0, 4).map(c => esc((c.name || c.email) + (c.name ? ' 様' : '')) + (c.email && c.name ? ' <span class="mtw-mail">' + esc(c.email) + '</span>' : '')).join('、') + (cs.length > 4 ? ' ほか' + (cs.length - 4) + '名' : '');
      const rows = [];
      if (ppl) rows.push('<div class="mtw-row"><b>担当者</b><span>' + ppl + '</span></div>');
      if (d.location) rows.push('<div class="mtw-row"><b>住所</b><span>' + esc(d.location) + '</span></div>');
      info = '<div class="mtw-info" data-twin="' + esc(cur) + '">' +
        '<div class="mtw-head">🔁 ' + LABEL[o] + 'としての登録：<b>' + esc(cur) + '</b>' +
          (typeof window.statsJumpToMaster === 'function' ? ' <button type="button" class="mtw-open" onclick="mtOpenTwin(\'' + ea(o) + '\',\'' + ea(cur) + '\')">開く ›</button>' : '') + '</div>' +
        (rows.length ? rows.join('') : '<div class="mtw-row mtw-empty">' + LABEL[o] + 'の側には、担当者・住所はまだありません</div>') +
        '<div class="mtw-note">こちらの担当者と別に、' + LABEL[o] + 'の側に入っている人です（ここでは読むだけ。直すときは［開く］）。</div>' +
      '</div>';
    } else if (value) {
      info = '<div class="mtw-info mtw-none"><button type="button" class="mtw-create" onclick="mtCreateTwin(\'' + ea(field) + '\',\'' + ea(value) + '\')">＋ ' + LABEL[o] + 'にも登録（担当者・住所を写す）</button>' +
        '<span class="mtw-note">この会社が' + LABEL[o] + 'として動くこともあるときに。すでに' + LABEL[o] + 'として登録してあるなら、上の欄で選んでつなぎます。</span></div>';
    }
    return '<div class="master-detail-twin">' +
      '<label class="master-detail-label">' + esc(s.label) +
        '<input id="' + id + '" class="ar-input" type="text" list="' + id + '_list" value="' + esc(cur) + '" placeholder="' + esc(s.placeholder || '') + '" autocomplete="off" /></label>' +
      '<datalist id="' + id + '_list">' + names.map(v => '<option value="' + esc(v) + '">').join('') + '</datalist>' +
      info + '</div>';
  };

  window.mtOpenTwin = function (f, v) {
    if (typeof window.statsJumpToMaster === 'function') window.statsJumpToMaster(f, v, true);
  };

  // 保存の前の確かめ（問題があれば理由の文字を返す。details.twin は代表名にそろえる）
  window.mtValidate = function (field, value, details) {
    const o = OTHER[field]; if (!o || !details) return '';
    const raw = String(details.twin || '').trim();
    if (!raw) { delete details.twin; return ''; }
    const t = canon(o, raw);
    if (!registered(o, t) && !mdGet(o, t)) return '「' + raw + '」は' + LABEL[o] + 'のマスターにありません。先に' + LABEL[o] + 'として登録してから、ここで選んでください（［＋ ' + LABEL[o] + 'にも登録］でも作れます）';
    if (value) {
      const other = ownTwin(o, t);
      if (other && canon(field, other) !== canon(field, value)) return '「' + t + '」は、すでに' + LABEL[field] + '「' + other + '」とつながっています。先にそちらのつなぎを外してください';
    }
    details.twin = t;
    return '';
  };

  // 保存のあと：相手の側にも書く／外したつなぎを相手の側からも消す
  window.mtAfterSave = async function (field, value, oldTwin, newTwin) {
    const o = OTHER[field]; if (!o || !value || typeof window.mdSave !== 'function') return;
    oldTwin = String(oldTwin || '').trim(); newTwin = String(newTwin || '').trim();
    if (oldTwin && oldTwin !== newTwin) {
      const r = mdGet(o, oldTwin);
      if (r && r.details && r.details.twin && canon(field, r.details.twin) === canon(field, value)) {
        const d = Object.assign({}, r.details); delete d.twin;
        await window.mdSave(o, oldTwin, d);
      }
    }
    if (newTwin) {
      const r = mdGet(o, newTwin);
      const d = Object.assign({}, (r && r.details) || {});
      if (d.twin !== value) { d.twin = value; await window.mdSave(o, newTwin, d); }
    }
  };

  // ［＋ サブコンにも登録］：もう一方の種別の登録画面を、名前・担当者・住所などを入れた状態で開く（登録すると両方がつながる）
  window.mtCreateTwin = function (field, value) {
    const o = OTHER[field]; if (!o || !value) return;
    if (typeof window.statsOpenRegister !== 'function') return;
    const d = ((mdGet(field, value) || {}).details) || {};
    const copy = { twin: value };
    ['furigana', 'enName', 'location', 'website'].forEach(k => { if (d[k]) copy[k] = d[k]; });
    const cs = typeof window.mdContactsOf === 'function' ? window.mdContactsOf(d) : (d.contacts || []);
    if (cs.length) copy.contacts = cs.map(c => Object.assign({}, c));
    if (typeof window.statsCloseMasterDetail === 'function') window.statsCloseMasterDetail();
    if (document.getElementById('mdDetailModal')) return;   // 未保存の変更があり、閉じるのをやめたとき
    window.statsOpenRegister(o, value, copy);
    toast('🔁 「' + value + '」を' + LABEL[o] + 'として登録します。担当者・住所を写しました（登録すると、2 つの登録がつながります）', 'info');
  };
})();
