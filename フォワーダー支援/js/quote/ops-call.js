// ============================================================
// 📞 電話メモ（2026-12・ユーザーの選択「電話メモボタンから作る」）
//
//  電話で話したことはメールに残らず、ほかの人から見えない（ブラックボックス）。
//  電話のあとすぐ（スマホでも）「だれと・決まったこと・次にやること」の 3 つを書いて、案件のチャットに社内メモとして残す。
//  ・入口：案件のチャットのメモ欄の左［📞 電話メモ］・作業の進み具合の見出し［📞 電話メモ］（スマホは下の帯［📞 電話］）
//  ・残す先：表 ops_chat の書き込み（kind='note'）。1 行目が「📞 電話メモ（受けた・14:05）」の決まった形の文なので、
//    SQL・Edge Function を直さずに使える（チャットはこの形を見つけて 📞 のカードで見せる・js/quote/ops-mail.js）
//  ・次にやること：［☑ 作業カードにする］で、その案件の作業（期限・担当つき・📞 の札）を足す（ops-progress.js opsAddStepTo）。
//    受注前の見積など作業カードが無い案件はメモだけ。
//  ・AI は使わない（このメモのために AI へは送らない）。書きかけは端末に残し（localStorage）、電話が続いて閉じても戻せる。
//  ・window.OpsCall＝{ open(target, title), parse(body), compose(o), noteHtml(m, o), preview(p) }
// ============================================================
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const linkify = t => esc(t).replace(/https?:\/\/[^\s<>"']+/g, u => '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + u + '</a>').replace(/\n/g, '<br>');
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const me = () => (typeof window.cloudCurrentEmail === 'function' ? (window.cloudCurrentEmail() || '') : '');
  const nameOf = e => (e && typeof window.cloudNameFor === 'function') ? (window.cloudNameFor(e) || e) : (e || '');
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms || 3000); };
  const p2 = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const md = s => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(s || ''); return m ? (+m[1]) + '/' + (+m[2]) : ''; };
  const WD = '日月火水木金土';
  const mdw = s => { const d = new Date(s + 'T00:00:00'); return isNaN(d) ? '' : md(s) + '（' + WD[d.getDay()] + '）'; };
  const addDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
  const NOTE_MAX = 2000, DEC_MAX = 1500, NEXT_MAX = 60, WHO_MAX = 80;
  const HEAD = '📞 電話メモ';
  const DRAFT_KEY = 'opsCallDraft_v1';

  // ---- 文の形（作る・読む） ----
  //   📞 電話メモ（受けた・14:05）
  //   相手：山田様（ABC商事）
  //   決まったこと：本船が 1 日遅れる…（2 行目からも続く）
  //   次にやること：ブッキングの変更を依頼
  //   期限：12/26（金）
  //   担当：佐藤
  //   作業カード：入れました
  const LBL = { who: '相手', dec: '決まったこと', next: '次にやること', due: '期限', by: '担当', card: '作業カード' };
  function compose(o) {
    const L = [HEAD + '（' + (o.dir === 'out' ? 'かけた' : '受けた') + (/^\d{1,2}:\d{2}$/.test(o.tm || '') ? '・' + o.tm : '') + '）'];
    if (o.who) L.push(LBL.who + '：' + o.who);
    if (o.dec) L.push(LBL.dec + '：' + o.dec);
    if (o.next) {
      L.push(LBL.next + '：' + o.next);
      if (o.due) L.push(LBL.due + '：' + mdw(o.due));
      if (o.byName) L.push(LBL.by + '：' + o.byName);
      if (o.card) L.push(LBL.card + '：入れました');
    }
    return L.join('\n').slice(0, NOTE_MAX);
  }
  const HEAD_RE = /^📞 電話メモ（(受けた|かけた)(?:・(\d{1,2}:\d{2}))?）\s*$/;
  function parse(body) {
    const lines = String(body || '').split('\n'), m = HEAD_RE.exec(lines[0] || '');
    if (!m) return null;
    const p = { dir: m[1] === 'かけた' ? 'out' : 'in', tm: m[2] || '', who: '', dec: '', next: '', due: '', by: '', card: false };
    const keys = Object.keys(LBL); let cur = '';
    lines.slice(1).forEach(ln => {
      const k = keys.find(k2 => ln.indexOf(LBL[k2] + '：') === 0);
      if (k) { cur = k; const v = ln.slice(LBL[k].length + 1); if (k === 'card') p.card = /入れ/.test(v); else p[k] = v; return; }
      if (cur === 'dec') p.dec += '\n' + ln;   // 決まったことだけ 2 行目以降も続く
    });
    p.dec = p.dec.replace(/\s+$/, '');
    return p;
  }
  const preview = p => [p.who, p.dec ? p.dec.replace(/\s+/g, ' ') : '', p.next ? '→ ' + p.next : ''].filter(Boolean).join(' ・ ').slice(0, 90);

  // チャットの 1 件（📞 のカード）
  function noteHtml(m, o) {
    const p = parse(m.body); o = o || {};
    const row = (k, v, cls) => v ? '<div class="ocl-r' + (cls ? ' ' + cls : '') + '"><dt>' + k + '</dt><dd>' + v + '</dd></div>' : '';
    const nx = p.next ? esc(p.next) + ((p.due || p.by) ? '<span class="ocl-meta">' + [p.due ? '📅 ' + esc(p.due) : '', p.by ? '👤 ' + esc(p.by) : ''].filter(Boolean).join('　') + '</span>' : '') +
      (p.card ? '<span class="ocl-card" title="この案件の作業カードに入れました">☑ 作業カードに入れました</span>' : '') : '';
    return '<li class="omc-m is-note is-call' + (o.mine ? ' is-mine' : '') + '" data-id="' + esc(m.id) + '"><div class="omc-m-h"><span class="omc-who"><b class="omc-who-n">' +
      (p.dir === 'out' ? '📱 電話をかけた' : '📞 電話を受けた') + (p.tm ? ' ' + esc(p.tm) : '') + '</b> <span class="omc-addr-s">' + esc(o.who || '') + '（電話メモ・社内だけ）</span></span>' +
      '<time class="omc-time">' + esc(o.when || '') + '</time>' +
      (o.mine ? '<button type="button" class="omc-del" data-omc="del" data-id="' + esc(m.id) + '" title="この電話メモを消す" aria-label="この電話メモを消す">✕</button>' : '') + '</div>' +
      '<dl class="ocl-dl">' + row('👤 相手', esc(p.who)) + row('✅ 決まったこと', linkify(p.dec)) + row('➡ 次にやること', nx, 'is-next') + '</dl></li>';
  }

  // ---- 書きかけ（端末だけ・案件ごと） ----
  const drAll = () => { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}') || {}; } catch (e) { return {}; } };
  function drSave(t, v) {
    try {
      const a = drAll(), now = Date.now();
      Object.keys(a).forEach(k => { if (!a[k] || now - (a[k].at || 0) > 7 * 864e5) delete a[k]; });   // 7 日より古い書きかけは捨てる
      if (v) a[t] = Object.assign({}, v, { at: now }); else delete a[t];
      localStorage.setItem(DRAFT_KEY, JSON.stringify(a));
    } catch (e) { /* 何もしない */ }
  }

  // ---- 窓 ----
  let F = null;   // { target, title, dir, tm, who, dec, next, due, by, card, busy, stepId }
  const members = () => { try { return typeof window.cloudTeamMembers === 'function' ? window.cloudTeamMembers() : []; } catch (e) { return []; } };
  const cardOk = () => !!F && typeof window.opsStepTargetOk === 'function' && window.opsStepTargetOk(F.target);
  // 相手の候補：この案件のお客様・サブコン（明細のサブコン欄）
  function partyNames(t) {
    let p = {}; try { p = typeof window.opsCaseParties === 'function' ? (window.opsCaseParties(t) || {}) : {}; } catch (e) { p = {}; }
    const out = []; (p.cust || []).concat(p.sv || []).forEach(n => { n = String(n || '').trim(); if (n && !out.includes(n)) out.push(n); });
    return out.slice(0, 6);
  }
  function ensure() {
    if ($('oclModal')) return;
    const ov = document.createElement('div');
    ov.id = 'oclModal'; ov.className = 'ocl-overlay'; ov.hidden = true;
    ov.innerHTML = '<form class="ocl-box" role="dialog" aria-modal="true" aria-labelledby="oclTitle" novalidate>' +
      '<div class="ocl-head"><b id="oclTitle">📞 電話メモ</b><small id="oclSub"></small><button type="button" class="ocl-x" data-ocl="close" aria-label="閉じる">✕</button></div>' +
      '<div class="ocl-body" id="oclBody"></div>' +
      '<div class="ocl-foot"><small class="ocl-err" id="oclErr" role="alert"></small><button type="button" class="opm-btn" data-ocl="close">キャンセル</button>' +
      '<button type="submit" class="opm-btn opm-btn-pri ocl-save" id="oclSave">残す</button></div></form>';
    document.body.appendChild(ov);
    ov.addEventListener('click', e => {
      if (e.target === ov) { close(); return; }
      const b = e.target.closest && e.target.closest('[data-ocl]'); if (!b || b.disabled) return;
      const a = b.dataset.ocl;
      if (a === 'close') close();
      else if (a === 'dir') { F.dir = b.dataset.v; paint(); keep(); }
      else if (a === 'who') { F.who = b.dataset.v; const i = $('oclWho'); if (i) i.value = F.who; paintChips(); keep(); const d = $('oclDec'); if (d) d.focus(); }
      else if (a === 'due') { F.due = F.due === b.dataset.v ? '' : b.dataset.v; paint(); keep(); }
      else if (a === 'now') { F.tm = nowTm(); paint(); keep(); }
    });
    ov.addEventListener('input', e => {
      const t = e.target, k = t && t.dataset ? t.dataset.f : ''; if (!k || !F) return;
      F[k] = t.type === 'checkbox' ? !!t.checked : t.value;
      if (k === 'who') paintChips();
      if (k === 'next') paintNext();
      $('oclErr').textContent = '';
      keep();
    });
    ov.addEventListener('change', e => { const t = e.target; if (t && t.dataset && t.dataset.f && F) { F[t.dataset.f] = t.type === 'checkbox' ? !!t.checked : t.value; if (t.dataset.f === 'due') paint(); keep(); } });
    ov.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); save(); } });
    ov.querySelector('form').addEventListener('submit', e => { e.preventDefault(); save(); });
  }
  // Esc：入力中は modal-guard（js/modal-guard.js）が先に止める。閉じても書きかけは端末に残る。
  //   後ろの案件のチャット（ops-mail.js も window の捕捉の段で Esc を受ける）まで閉じないように、ほかの受け手へは流さない
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !$('oclModal') || $('oclModal').hidden || document.querySelector('.confirm-overlay')) return;
    e.stopImmediatePropagation(); e.preventDefault();
    close();
  }, true);
  const nowTm = () => { const d = new Date(); return p2(d.getHours()) + ':' + p2(d.getMinutes()); };
  const dirty = () => !!F && !!(String(F.who || '').trim() || String(F.dec || '').trim() || String(F.next || '').trim());
  function keep() { if (F) drSave(F.target, dirty() ? { dir: F.dir, tm: F.tm, who: F.who, dec: F.dec, next: F.next, due: F.due, by: F.by, card: F.card } : null); }

  function open(target, title) {
    if (!target) return;
    if (!(typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn())) { toast('電話メモを残すには、ログインしてください', 'warn'); return; }
    ensure();
    const dr = drAll()[target];
    F = Object.assign({ target, title: title || '', dir: 'in', tm: nowTm(), who: '', dec: '', next: '', due: '', by: me(), card: true, busy: false, stepId: '' }, dr || {}, { target, title: title || '', busy: false, stepId: '' });
    F.restored = !!dr;
    $('oclSub').textContent = title || (typeof window.opsTargetTitle === 'function' ? window.opsTargetTitle(target) : '');
    $('oclErr').textContent = '';
    $('oclModal').hidden = false;
    document.documentElement.classList.add('ocl-lock');
    paint(true);
    // 指の端末（スマホ）でもすぐ書けるように、相手の欄へ（書きかけを戻したときは決まったことへ）
    setTimeout(() => { const i = F && F.restored && F.who ? $('oclDec') : $('oclWho'); if (i) { try { i.focus({ preventScroll: true }); } catch (e) { i.focus(); } } }, 30);
  }
  function close() {
    if (!$('oclModal')) return;
    if (F && !F.busy) { keep(); if (dirty()) toast('📝 書きかけの電話メモは、この端末に残しました（次に開くと戻ります）', 'info', 3500); }
    $('oclModal').hidden = true;
    document.documentElement.classList.remove('ocl-lock');
    if (window.modalGuard && typeof window.modalGuard.reset === 'function') try { window.modalGuard.reset($('oclModal')); } catch (e) { /* 何もしない */ }
    F = null;
  }
  function paint(full) {
    if (!F) return;
    const B = $('oclBody');
    if (full || !B.firstChild) {
      const seg = (v, l) => '<button type="button" class="ocl-seg-b" data-ocl="dir" data-v="' + v + '" aria-pressed="false">' + l + '</button>';
      B.innerHTML = (F.restored ? '<p class="ocl-restored">📝 書きかけのメモを戻しました</p>' : '') +
        '<div class="ocl-row ocl-row-top"><div class="ocl-seg" role="group" aria-label="受けた・かけた">' + seg('in', '📞 受けた') + seg('out', '📱 かけた') + '</div>' +
        '<label class="ocl-tm"><span>時刻</span><input type="time" id="oclTm" data-f="tm" value="' + esc(F.tm) + '" aria-label="電話の時刻"></label></div>' +
        '<label class="ocl-f"><span class="ocl-l">👤 だれと</span><input type="text" id="oclWho" data-f="who" maxlength="' + WHO_MAX + '" value="' + esc(F.who) + '" placeholder="例）ABC商事 山田様" autocomplete="off" enterkeyhint="next"></label>' +
        '<div class="ocl-chips" id="oclChips"></div>' +
        '<label class="ocl-f"><span class="ocl-l">✅ 決まったこと</span><textarea id="oclDec" data-f="dec" rows="3" maxlength="' + DEC_MAX + '" placeholder="例）本船が 1 日遅れ、搬入は 12/27 まで OK">' + esc(F.dec) + '</textarea></label>' +
        '<label class="ocl-f"><span class="ocl-l">➡ 次にやること <small>（なければ空のまま）</small></span><input type="text" id="oclNext" data-f="next" maxlength="' + NEXT_MAX + '" value="' + esc(F.next) + '" placeholder="例）ドレージ業者に搬入日の変更を連絡" autocomplete="off" enterkeyhint="done"></label>' +
        '<div class="ocl-next" id="oclNextOpt"></div>' +
        '<p class="ocl-note">チームの社内メモとして案件のチャットに残ります（メールでは送られません）。</p>';
    }
    B.querySelectorAll('.ocl-seg-b').forEach(b => { const on = b.dataset.v === F.dir; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    const tm = $('oclTm'); if (tm && tm.value !== F.tm) tm.value = F.tm;
    paintChips(); paintNext();
    $('oclSave').disabled = !!F.busy;
    $('oclSave').textContent = F.busy ? '残しています…' : '残す';
  }
  function paintChips() {
    const box = $('oclChips'); if (!box || !F) return;
    const names = partyNames(F.target);
    box.innerHTML = names.map(n => '<button type="button" class="ocl-chip' + (String(F.who || '').indexOf(n) >= 0 ? ' is-on' : '') + '" data-ocl="who" data-v="' + esc(n) + '">' + esc(n) + '</button>').join('');
    box.hidden = !names.length;
  }
  function paintNext() {
    const box = $('oclNextOpt'); if (!box || !F) return;
    const on = !!String(F.next || '').trim();
    box.hidden = !on;
    if (!on) { box.innerHTML = ''; return; }
    const ok = cardOk();
    if (box.dataset.k === (ok ? '1' : '0') + '|' + F.due + '|' + F.card && box.firstChild) return;   // 打っている途中は作り直さない（iPhone でキーボードが閉じないように）
    box.dataset.k = (ok ? '1' : '0') + '|' + F.due + '|' + F.card;
    const dq = (v, l) => '<button type="button" class="ocl-chip' + (F.due === v ? ' is-on' : '') + '" data-ocl="due" data-v="' + v + '">' + l + '</button>';
    const ms = members(), mine = me(); if (mine && !ms.includes(mine)) ms.unshift(mine);
    if (F.by && !ms.includes(F.by)) ms.push(F.by);
    box.innerHTML = '<div class="ocl-row"><span class="ocl-l2">📅 期限</span>' + dq(addDays(0), '今日') + dq(addDays(1), '明日') + dq(addDays(2), 'あさって') +
      '<input type="date" class="ocl-date" data-f="due" value="' + esc(F.due) + '" aria-label="期限の日付"></div>' +
      '<div class="ocl-row"><label class="ocl-by"><span class="ocl-l2">👤 担当</span><select data-f="by" aria-label="次にやることの担当"><option value="">（決めない）</option>' +
      ms.map(e => '<option value="' + esc(e) + '"' + (e === F.by ? ' selected' : '') + '>' + esc(e === mine ? nameOf(e) + '（自分）' : nameOf(e)) + '</option>').join('') + '</select></label></div>' +
      (ok ? '<label class="ocl-cardck"><input type="checkbox" data-f="card"' + (F.card ? ' checked' : '') + '> ☑ 作業カードにする <small>（この案件の作業に足します）</small></label>'
        : '<p class="ocl-nocard">この案件にはまだ作業カードが無い（受注前の見積・ほかの人が編集中など）ので、メモだけ残ります。</p>');
  }

  async function save() {
    if (!F || F.busy) return;
    const who = String(F.who || '').trim(), dec = String(F.dec || '').trim(), next = String(F.next || '').replace(/\s+/g, ' ').trim();
    if (!dec && !next) { $('oclErr').textContent = '「決まったこと」か「次にやること」を書いてください'; const d = $('oclDec'); if (d) d.focus(); return; }
    const c = client(); if (!c) { $('oclErr').textContent = 'ログインし直してから残してください'; return; }
    F.busy = true; paint();
    const t = F.target, due = /^\d{4}-\d{2}-\d{2}$/.test(F.due || '') ? F.due : '', by = next ? (F.by || '') : '';
    // ① 次にやること → 作業カード（先に足す。メモを残すのに失敗してやり直しても、二重に足さない）
    let card = !!F.stepId, cardFail = false;
    if (next && F.card && !F.stepId && cardOk()) {
      try { F.stepId = await window.opsAddStepTo(t, { l: next, due, who: by, ph: [nowMd(), F.tm, who].filter(Boolean).join(' ') }) || ''; } catch (e) { F.stepId = ''; }
      card = !!F.stepId; cardFail = !card;
    }
    // ② チャットへ社内メモ
    const body = compose({ dir: F.dir, tm: F.tm, who, dec, next, due, byName: by ? nameOf(by) : '', card });
    let row = null, err = '';
    try {
      const { data, error } = await c.from('ops_chat').insert({ target: t, kind: 'note', body }).select('id,target,kind,body,mail,created_by,created_at');
      if (error) err = error.message || error.code || 'error'; else row = (data || [])[0] || null;
    } catch (e) { err = 'network'; }
    if (!F || F.target !== t) return;
    if (!row) {
      F.busy = false; paint();
      $('oclErr').textContent = '残せませんでした' + (/relation|does not exist|PGRST205/.test(err) ? '（チャットの準備がまだです）' : '。電波を確かめて、もう一度［残す］を押してください') + (card ? '（作業カードには入れました）' : '');
      return;
    }
    drSave(t, null);
    if (typeof window.opsMailNoteAdded === 'function') window.opsMailNoteAdded(row);
    if (typeof window.mentionNotify === 'function') window.mentionNotify({ src: 'chat', target: t, refId: row.id, body });   // 🔔 @名前 の相手に知らせる（js/mentions.js）
    try { document.dispatchEvent(new CustomEvent('ops:call-saved', { detail: { target: t, id: row.id, step: F.stepId } })); } catch (e) { /* 何もしない */ }
    F.busy = false; F.who = F.dec = F.next = ''; close();
    toast(cardFail ? '📞 電話メモを残しました。作業カードには入れられませんでした（あとで作業カードから足してください）' : card ? '📞 電話メモを残し、「' + next + '」を作業カードに入れました' : '📞 電話メモを残しました', cardFail ? 'warn' : 'success', cardFail ? 6000 : 3500);
  }
  const nowMd = () => { const d = new Date(); return (d.getMonth() + 1) + '/' + d.getDate(); };

  // 入口のボタン：data-ocall="open"（data-t があればその案件・無ければ開いているチャットの案件）
  document.addEventListener('click', e => {
    const b = e.target && e.target.closest ? e.target.closest('[data-ocall="open"]') : null; if (!b || b.disabled) return;
    e.preventDefault();
    const cur = typeof window.opsMailTarget === 'function' ? window.opsMailTarget() : null;
    const t = b.dataset.t || (cur && cur.target) || '', title = b.dataset.title || (cur && cur.title) || '';
    if (!t) return;
    open(t, title);
  });

  window.OpsCall = { open, close, parse, compose, noteHtml, preview, isOpen: () => !!$('oclModal') && !$('oclModal').hidden };
})();
