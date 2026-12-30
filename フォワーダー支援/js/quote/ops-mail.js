// ============================================================
// ✉️ 進行管理：案件ごとのメールアドレスと「💬 案件のチャット」（メール連携・第 1 段・2026-12）
//
//  ・チェックリスト（ops-progress.js の render）に 1 行の帯（window.opsMailBarHtml）を出し、押すとチャットの画面が開く
//  ・［✉️ アドレスを発行］で表 ops_mailboxes に 1 行（合言葉はサーバーが決める）＝ c-<合言葉>@<受け取り用ドメイン>
//    受け取り用ドメインは cloud-config.js の CLOUD_CONFIG.opsMailDomain（空のあいだは「準備中」と出す）
//  ・届いたメールは Edge Function ops-mail-in が表 ops_chat（kind='mail'）へ書く。ここは読むだけ
//  ・チームの書き込み（kind='note'）は社内だけ（メールでは送られない）。消せるのは自分の書き込みだけ
//  ・知らない差出人のメールには「⚠ 未確認の差出人」。［この差出人を信頼する］で ops_mailboxes.trusted に足す
//  ・新しいメール・書き込みは Realtime ですぐ出す（開いている間だけ）
//  ・📤 チャットからメールを送る（2026-12）：［✉ メールを送る］／届いたメールの［↩ 返信］→ Edge Function ops-mail-send（Resend）。
//    送信元はメンバーごとの名前（表 ops_mail_senders・本人か管理者が決める）＝ "山田（JCT）" <yamada@<ドメイン>>、
//    返信先は案件のアドレス＝相手の返事はこのチャットに入る。送ったメールは kind='sent'（直せない・消せない）
//  ・🏢 受け取った人が不審に思わないように（2026-12）：チームの設定 app_settings 'mail_brand'（会社名・署名と案内文・CC・管理者が決める）と
//    本人の会社アドレス（ops_mail_senders.cc_addr）で、名前に会社名・本文の後ろに署名と案内文・本人の会社アドレスを CC（関数 ops-mail-send と同じ決まり）
//  表と権限は docs/sql/ops-mail.sql（未実行のあいだは「サーバー側の準備がまだ」と出る）。手順は docs/メール連携-案件チャット.md
// ============================================================
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const linkify = t => esc(t).replace(/https?:\/\/[^\s<>"']+/g, u => '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + u + '</a>').replace(/\n/g, '<br>');
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const me = () => (typeof window.cloudCurrentEmail === 'function' ? (window.cloudCurrentEmail() || '') : '');
  const nameOf = e => (e && typeof window.cloudNameFor === 'function') ? (window.cloudNameFor(e) || e) : (e || '');
  const domain = () => String((window.CLOUD_CONFIG || {}).opsMailDomain || '').trim().toLowerCase();
  const isMissing = e => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /(does not exist|Could not find the table)/i.test(e.message || ''));
  const fmtSize = n => n >= 1048576 ? (Math.round(n / 104857.6) / 10) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : (n || 0) + ' B';
  const BUCKET = 'ops-mail';
  const FILE_DAYS = 7;   // 添付を残す日数（ops-mail-in の ATTACH_DAYS と同じ）
  const NOTE_MAX = 2000;

  // ---- 状態 ----
  const S = { target: '', title: '', box: null, list: [], loading: false, missing: false, err: '', busy: false, unsub: null, open: {}, flash: '' };
  const CNT = new Map();   // target → { n, unk }（帯に出す件数。チャットを開いた／読んだときに更新）
  const LOADING = new Set();

  const addrOf = box => box && domain() ? 'c-' + box.token + '@' + domain() : '';
  // アドレスの行を読む（ai_off＝案件ごとに AI に読ませない・2026-12 の列がまだ無いときは、無しで読み直す）
  // （summary＝📝 まとめ・2026-12 の列がまだ無いときも、無しで読み直す）
  // （roles＝この案件での差出人の役・2026-12 ⑬ の列がまだ無いときも、無しで読み直す）
  const BOX_COLS2 = 'token,target,active,trusted,ai_off,summary,roles', BOX_COLS = 'token,target,active,trusted,ai_off,summary', BOX_COLS1 = 'token,target,active,trusted,ai_off', BOX_COLS0 = 'token,target,active,trusted';
  let boxCols = BOX_COLS2;
  const noAiCol = e => !!e && (e.code === '42703' || /ai_off|summary|roles/.test(e.message || ''));
  async function boxQ(make) {
    let r = await make(boxCols);
    if (r && r.error && boxCols === BOX_COLS2 && noAiCol(r.error)) { boxCols = BOX_COLS; r = await make(boxCols); }
    if (r && r.error && boxCols === BOX_COLS && noAiCol(r.error)) { boxCols = BOX_COLS1; r = await make(boxCols); }
    if (r && r.error && boxCols === BOX_COLS1 && noAiCol(r.error)) { boxCols = BOX_COLS0; r = await make(boxCols); }
    return r;
  }
  // チャットの行の列：AI（第 2 段）・急ぎの［対応した］（⑥）の列がまだ無いときは、無しで読み直す
  let chatColSet = 'id,kind,body,mail,ai,urgent_ack,handled,created_by,created_at';
  async function chatCols(make) {
    let r = await make(chatColSet);
    if (r && r.error && /handled/.test(chatColSet) && (r.error.code === '42703' || /handled/.test(r.error.message || ''))) { chatColSet = chatColSet.replace(',handled', ''); r = await make(chatColSet); }   // ⑧ の SQL がまだ
    if (r && r.error && /urgent_ack/.test(chatColSet) && (r.error.code === '42703' || /urgent_ack/.test(r.error.message || ''))) { chatColSet = chatColSet.replace(',urgent_ack', ''); r = await make(chatColSet); }
    if (r && r.error && /,ai,/.test(chatColSet) && (r.error.code === '42703' || /column .*ai/i.test(r.error.message || ''))) { chatColSet = 'id,kind,body,mail,created_by,created_at'; r = await make(chatColSet); }
    return r;
  }
  const isKnown = (m, box) => {
    const ml = m.mail || {};
    if (ml.known) return true;
    // 案件ごとの信頼（ops_mailboxes.trusted）＋チーム全体の信頼（マスター管理の ✉ メールアドレス・js/mail-addr.js が window.__opsTeamTrust に置く）
    const f = String(ml.from || '').toLowerCase(), tr = ((box && box.trusted) || []).concat(window.__opsTeamTrust || []);
    return !!f && (tr.includes(f) || tr.includes('@' + (f.split('@')[1] || '')));
  };
  const dt = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const p = n => String(n).padStart(2, '0'); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
  // 👤 差出人はだれか（js/quote/ops-sender.js）。信頼した差出人は「知っている」として渡す
  const whoOf = (m, box, target) => {
    const ml = Object.assign({}, m.mail || {}, { known: isKnown(m, box), body: m.kind === 'mail' ? m.body : '' });
    return window.OpsSender ? window.OpsSender.whoIn(ml, target || m.target, box && box.roles) : { role: ml.known ? 'thread' : '', warn: [], auth: '', auto: ml.known, inCase: null };
  };
  // 注意が要るメール：だれか分からない・なりすましの疑い・送信元の確認に失敗・案件の関係者でない
  const needsCare = (m, box, target) => { const w = whoOf(m, box, target); return !w.role || w.warn.length > 0 || w.pay || w.auth === 'ng' || w.inCase === false; };
  // 帯（チェックリストの右の列の箱）に出す数と、最新の 1 件（だれ・いつ・1 行・Design 61）
  // 👥 メールの相手（2026-12・案件の情報の「関係者」）：数えるときに読んだメールから、差出人を会社ごとにまとめる（新しい読み込みなし）
  const partyAdd = (P, m, w) => {
    const ml = m.mail || {}, from = String(ml.from || w.from || '').toLowerCase(); if (!from) return;
    const dom = from.split('@')[1] || '', team = w.role === 'team' || w.role === 'teamdom';
    const free = !dom || !!(window.OpsSender && window.OpsSender.FREE && window.OpsSender.FREE.has(dom));
    const key = team ? 't:' + from : w.company ? 'c:' + w.company : !free ? 'd:' + dom : 'a:' + from;
    let p = P.get(key);
    if (!p) P.set(key, p = { company: team ? '' : w.company || '', field: team ? 'team' : (w.company || w.roleBy === 'manual') ? w.field || '' : '', stance: w.stance || '', stanceBy: w.roleBy === 'manual' && w.stance ? 'manual' : w.stanceBy || '', dom: free ? '' : dom, people: [], n: 0, at: '', warn: false });
    p.n++;
    if (m.created_at && m.created_at > p.at) p.at = m.created_at;
    if ((w.warn && w.warn.length) || w.auth === 'ng') p.warn = true;
    if (!p.people.some(x => x.from === from) && p.people.length < 8) p.people.push({ name: String(w.person || ml.name || '').trim(), from });
  };
  const countOf = (list, box, target) => {
    const last = list[list.length - 1] || null, ml = (last && last.mail) || {};
    const line = last ? String((last.kind === 'mail' && ml.subject) || last.body || '').replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    let unk = 0; const P = new Map();
    list.forEach(m => {
      if (m.kind !== 'mail') return;
      let w; try { w = whoOf(m, box, target); } catch (e) { w = { role: '', warn: [] }; }
      if (!w.role || w.warn.length > 0 || w.pay || w.auth === 'ng' || w.inCase === false) unk++;   // needsCare と同じ
      try { partyAdd(P, m, w); } catch (e) { /* 何もしない */ }
    });
    return { n: list.length, unk,
      urg: typeof window.opsUrgentOf === 'function' ? list.filter(m => window.opsUrgentOf(Object.assign({ target }, m))).length : 0,
      parties: [...P.values()].sort((a, b) => b.n - a.n),
      last: last ? { mail: last.kind === 'mail', who: last.kind === 'mail' ? (ml.name || ml.from || '（差出人不明）') : nameOf(last.created_by), at: last.created_at || '', line } : null };
  };
  const cntSet = (t, v) => { CNT.set(t, v); try { document.dispatchEvent(new CustomEvent('ops:mailparties', { detail: { target: t } })); } catch (e) { /* 何もしない */ } };
  window.opsMailParties = t => { const c = CNT.get(t); return c ? c.parties || [] : null; };

  // ---- チェックリストの帯 ----
  // Design 61：右の列の箱＝見出し「✉️ メール・チャット」＋右上の［開く ›］、下に最新の 1 件（無ければ案内）
  function barInner(t) {
    const c = CNT.get(t), L = c && c.last;
    return '<div class="omc-bar-h"><span class="omc-bar-t">✉️ メール・チャット</span>' +
      (c && c.n ? '<span class="omc-bar-n">' + c.n + ' 件</span>' : '') +
      '<button type="button" class="opm-link omc-bar-open" data-omc="open" data-t="' + esc(t) + '">開く ›</button></div>' +
      '<span class="onew-chip" data-onew="' + esc(t) + '"' + (window.opsNewCount && window.opsNewCount(t) ? '>✉ 新着 ' + window.opsNewCount(t) : ' hidden>') + '</span>' +
      (c && c.urg ? '<span class="omc-bar-unk omc-bar-urg">🔥 急ぎ ' + c.urg + '</span>' : '') +
      (c && c.unk ? '<span class="omc-bar-unk">⚠ 未確認の差出人 ' + c.unk + '</span>' : '') +
      (L ? '<div class="omc-bar-last"><span class="omc-bar-who">' + (L.mail ? '✉ ' : '💬 ') + esc(L.who) + '</span><small>' + esc(dt(L.at)) + '</small><span class="omc-bar-line">' + esc(L.line || '（本文なし）') + '</span></div>'
        : c ? '<p class="omc-bar-none">まだありません。案件のアドレスを CC に入れると届きます。</p>' : '');
  }
  // スマホのタブ［✉️ N］の数（まだ数えていなければ 0）
  window.opsMailCount = t => { const c = CNT.get(t); return c ? c.n : 0; };
  window.opsMailBarHtml = function (target, opt) {
    if (!target) return '';
    if (!CNT.has(target)) loadCount(target);
    return '<div class="omc-bar" data-t="' + esc(target) + '" data-title="' + esc((opt && opt.title) || '') + '">' + barInner(target) + '</div>';
  };
  // 作業カードのスマホのタブ［💬 チャット N］と、上の帯の［💬 チャット N］（2026-12・入り口を分かりやすく）
  window.opsMailPaintTabs = t => { if (CNT.has(t)) paintTabs(t); };   // 案件の画面のタブを描き直したあと、覚えている数え（件数・⚠）を入れ直す
  function paintTabs(t) {
    const c = CNT.get(t), n = c && c.n ? c.n : 0;
    const dr = !!window.OpsMailDrafts && window.OpsMailDrafts.has(t);   // 📝 書きかけの下書き（2026-12）
    document.querySelectorAll('#opmModal .opm-ptab[data-v="mail"]').forEach(b => { if (!b.dataset.t || b.dataset.t === t) b.textContent = '💬 チャット' + (n ? ' ' + n : '') + (dr ? ' 📝' : ''); });
    // Design 63：案件の画面のタブ［💬 メール・チャット N 📝］
    document.querySelectorAll('#opmTabs .opm-tab[data-v="mail"]').forEach(b => {
      if (b.dataset.t !== t) return;
      let en = b.querySelector('.opm-tab-n'); if (n && !en) { en = document.createElement('em'); en.className = 'opm-tab-n'; b.querySelector('.opm-tab-s').after(en); }
      if (en) { if (n) en.textContent = n; else en.remove(); }
      let ds = b.querySelector('.opt-chat-dr'); if (dr && !ds) { ds = document.createElement('span'); ds.className = 'opt-chat-dr'; ds.textContent = '📝'; b.appendChild(ds); } else if (!dr && ds) ds.remove();
      const unk = c && c.unk ? c.unk : 0;   // ⚠ 未確認の差出人（今までの帯の「⚠ 未確認の差出人 N」）
      let uk = b.querySelector('.opm-tab-unk'); if (unk && !uk) { uk = document.createElement('span'); uk.className = 'opm-tab-unk'; b.appendChild(uk); }
      if (uk) { if (unk) { uk.textContent = '⚠' + unk; uk.title = '未確認の差出人 ' + unk; } else uk.remove(); }
      b.title = 'この案件のメールとチャット' + (dr ? '・書きかけの下書きがあります' : '') + (unk ? '・未確認の差出人 ' + unk : '');
    });
    const hc = document.getElementById('opmHeadChat'), hn = document.getElementById('opmChatN');
    if (hc && hn && hc.dataset.t === t) {
      hn.textContent = n ? ' ' + n : '';
      hc.classList.toggle('has-draft', dr);
      let ds = hc.querySelector('.opt-chat-dr');
      if (dr && !ds) { ds = document.createElement('span'); ds.className = 'opt-chat-dr'; ds.textContent = '📝 下書き'; hc.appendChild(ds); } else if (!dr && ds) ds.remove();
    }
  }
  // 下書きが増えた・消えた（この端末・ほかの端末）：作業カードの［💬 チャット］を描き直す
  document.addEventListener('opsmaildrafts', () => { const hc = document.getElementById('opmHeadChat'), tb = document.querySelector('#opmModal .opm-ptab[data-v="mail"]') || document.querySelector('#opmTabs .opm-tab[data-v="mail"]'), t = (hc && hc.dataset.t) || (tb && tb.dataset.t); if (t) paintTabs(t); });
  function paintBars(t) { document.querySelectorAll('.omc-bar').forEach(b => { if (b.dataset.t === t) b.innerHTML = barInner(t); }); }
  async function loadCount(t) {
    const c = client(); if (!c || LOADING.has(t)) return;
    LOADING.add(t);
    try {
      const [ch, bx] = await Promise.all([
        chatCols(cols => c.from('ops_chat').select(cols).eq('target', t).order('created_at', { ascending: true }).limit(500)),
        boxQ(cols => c.from('ops_mailboxes').select(cols).eq('target', t).limit(1)),
      ]);
      if (!ch.error) { cntSet(t, countOf(ch.data || [], (bx.data || [])[0] || null, t)); paintBars(t); paintTabs(t); }
    } catch (e) { /* 何もしない（帯は「開く」だけ） */ }
    LOADING.delete(t);
  }

  // ---- 画面 ----
  function ensureModal() {
    if ($('omcModal')) return;
    const ov = document.createElement('div');
    ov.id = 'omcModal'; ov.className = 'omc-overlay'; ov.hidden = true;
    // 見出しは 1 段（2026-12・Design 62）：題／アドレス（#omcAddr）／📝 まとめ（#omcSum）／［やりとり｜🕘 履歴］（#omcTabs）／⚙（#omcCfg）／✕。
    // 狭い画面（759px まで）は ［✉］（アドレスの小窓）・［⋯］（履歴・⚙）にしまい、まとめは 2 段目の 1 行
    ov.innerHTML = '<div class="omc-box" role="dialog" aria-modal="true" aria-labelledby="omcTitle">' +
      '<div class="omc-head"><div class="omc-head-t"><b id="omcTitle">💬 案件のチャット</b><span class="omc-sub-row"><small id="omcSub"></small><span id="omcRef" class="o-refs"></span><span id="omcRally" class="omc-rally"></span><span id="omcWho" class="omc-who" role="status" hidden></span>' +
      '<button type="button" class="opm-link omc-case" id="omcCase" data-omc="case" hidden>📂 案件を開く ›</button></span></div>' +   // 📂 案件の画面へ（2026-12）
      '<div class="omc-hpop"><div class="omc-addr" id="omcAddr"></div></div>' +
      '<div class="omc-sum" id="omcSum" hidden></div>' +   // 📝 まとめ（2026-12）
      '<div class="omc-hmenu"><div class="omc-tabs" id="omcTabs" role="tablist" hidden></div><div class="omc-cfgw" id="omcCfg"></div></div>' +
      '<button type="button" class="omc-hb omc-hb-addr" data-omc="hpop" aria-label="この案件のアドレス" title="この案件のアドレス">✉</button>' +
      '<button type="button" class="omc-hb omc-hb-menu" data-omc="hmenu" aria-label="履歴と設定" title="履歴と設定">⋯</button>' +
      '<button type="button" class="omc-hb omc-hb-big" id="omcBigBtn" data-omc="big" aria-pressed="false" title="メールの画面を大きく表示します（もう一度押すか Esc で戻ります）">⤢ 大きく表示</button>' +   // ⤢ 大きく表示（2026-12・パソコンだけ）
      '<button type="button" class="omc-x omc-hb" data-omc="close" aria-label="閉じる">✕</button></div>' +
      '<div class="omc-from" id="omcFrom" hidden></div>' +   // ✉ 新着・🔥 急ぎから開いたときの［‹ 一覧へ］［次の新着 ›］（2026-12・paintFrom）
      '<div class="omc-from omc-back" id="omcBack" hidden></div>' +   // ✉ 根拠のメールへ飛んできたときの［‹ 元の画面に戻る］（2026-12・opsMailGo）
      // 📖 一覧と読む欄（2026-12・ユーザーの選択「案B 一覧と読む欄に分ける」＝Outlook と同じ形）：
      // 左に絞り込みと［✉ 新規］・一覧（#omcIdx）・チームへのメモ（#omcSend）、右に選んだ 1 通（#omcList は全部を描き、選んでいない行は CSS で隠す）とメールを書く欄（#omcComp）。
      // 狭い画面（759px まで）は 1 列：一覧 → 押すと全文（［‹ 一覧］・［∧］［∨］で前後へ）
      '<div class="omc-main" id="omcMain"><div class="omc-lpane"><div class="omc-lhead"><div class="omc-sides" id="omcSides" role="group" aria-label="お客様・代理店・サブコンで分けて見る" hidden></div>' +
      '<button type="button" class="opm-btn omc-new-btn" id="omcNewBtn" data-omc="compose" hidden title="社外へ新しいメールを書きます">✉ 新規</button></div>' +
      '<div class="omc-idx" id="omcIdx" role="list" aria-label="メールとチャットの一覧"></div>' +
      '<div class="omc-send" id="omcSend"></div></div>' +
      '<div class="omc-rpane"><div class="omc-rbar" id="omcRbar" hidden></div><div class="omc-comp" id="omcComp" hidden></div>' +
      '<div class="omc-list" id="omcList" aria-live="polite"></div></div></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', e => { if (e.target === ov && !isDock()) close(); });
    ov.addEventListener('toggle', e => { const d = e.target; if (d && d.classList && d.classList.contains('omc-warn-more')) { const li = d.closest('.omc-m'); if (li) S.open['w' + li.dataset.id] = d.open; } if (d && d.classList && d.classList.contains('omc-ocr') && d.dataset.ok) S.open['o' + d.dataset.ok] = d.open; }, true);
    ov.addEventListener('change', e => {
      if (e.target && e.target.id === 'omcRegF') { S.regField = e.target.value; keepRegName(); render(); }
      if (e.target && e.target.id === 'omcRegC') { const nw = e.target.value === '__newco'; if (nw !== !!S.regNew) { S.regNew = nw; keepRegName(); render(); const i = nw && $('omcRegCo'); if (i) { i.focus(); i.select(); } } }
      if (e.target && e.target.id === 'omcQuote' && S.comp) { S.comp.quote = !!e.target.checked; renderComp(true); }
      if (e.target && e.target.id === 'omcAttIn') { const fs = Array.from(e.target.files || []); e.target.value = ''; attAdd(fs); }
    });
    // 📎 添付のメニューは、メニューと［📎 添付 ▾］の外を押すと閉じる
    ov.addEventListener('click', e => {
      if (!S.comp || !S.comp.pick) return;
      const t = e.target; if (t && t.closest && (t.closest('.omc-att-menu') || t.closest('.omc-att-btn'))) return;
      S.comp.pick = false; renderComp(true);
    }, true);
    // 📎 メールを書く欄へファイルを落とすと付ける
    const inComp = e => S.comp && canSend() && e.target && e.target.closest && e.target.closest('#omcComp') && e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    ov.addEventListener('dragover', e => { if (!inComp(e)) return; e.preventDefault(); $('omcComp').classList.add('is-drop'); });
    ov.addEventListener('dragleave', e => { if (e.target && e.target.id === 'omcComp') $('omcComp').classList.remove('is-drop'); });
    ov.addEventListener('drop', e => { if (!inComp(e)) return; e.preventDefault(); $('omcComp').classList.remove('is-drop'); attAdd(e.dataTransfer.files); });
    // 📤 送る欄の入力は S.comp に控える（描き直しても消えないように）
    ov.addEventListener('input', e => {
      if (e.target && e.target.dataset && e.target.dataset.sumf) { sumEditInput(e.target); return; }
      if (e.target && e.target.id === 'omcAskQ') { askSt().q = e.target.value; return; }
      if (e.target && e.target.matches && e.target.matches('[data-sumpick]')) { S.sumPick = { k: S.sumAdd, id: e.target.value }; return; }
      if (e.target && (e.target.id === 'omcRegCo' || e.target.id === 'omcRegN')) { keepRegName(); return; }
      if (e.target && e.target.id === 'omcPickQ') { const q = e.target.value; clearTimeout(pickTimer); pickTimer = setTimeout(() => pickSearch(q), 300); return; }
      const t = e.target, ds = t && t.dataset ? t.dataset : {};
      if (!S.comp) return;
      if (ds.cfq) { chipInput(ds.cfq, t, e); return; }   // 宛先・CC・BCC の札の入力
      if (ds.cf === 'body' && t.isContentEditable) { S.comp.html = t.innerHTML; S.comp.body = ED().htmlToText(t); S.comp.dirty = true; draftSaveSoon(); return; }
      if (ds.cf) { S.comp[ds.cf] = t.value; S.comp.dirty = true; draftSaveSoon(); }
    });
    ov.addEventListener('keydown', e => {
      if (e.isComposing) return;
      if (e.key === 'Enter' && e.target && e.target.id === 'omcAskQ') { e.preventDefault(); askRun(); return; }   // 💬 質問は Enter で聞く（変換中は上で除く）
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target && e.target.id === 'omcIn') { e.preventDefault(); send(); }
      if (S.comp && e.target && e.target.closest && e.target.closest("#omcComp")) compKeydown(e);
    });
    // ✍ 書く欄（2026-12・Outlook に近づける）：貼り付け・落とした文は危ない書き込みを除いてから入れる。札の入力は焦点が外れたら札にする
    ov.addEventListener('paste', e => {
      const t = e.target; if (!S.comp || !t || !t.closest) return;
      const cd = e.clipboardData; if (!cd) return;
      const q = t.closest('[data-cfq]');
      if (q) { const tx = cd.getData('text/plain') || ''; const l = tx.match(/[^\s<>()"',;、，]+@[^\s<>()"',;、，]+/g); if (l && l.length) { e.preventDefault(); chipAdd(q.dataset.cfq, l, q); } return; }
      const ed = t.closest('.omc-ed'); if (!ed) return;
      const html = cd.getData('text/html');
      if (html) { e.preventDefault(); const r = ED().sanitize(html); document.execCommand('insertHTML', false, r.html); if (r.img) toast('画像は本文に入れられません。［📎 添付］で付けてください', 'info'); return; }
      const fs = Array.from(cd.files || []);
      if (fs.length && !cd.getData('text/plain')) { e.preventDefault(); if (canSend()) { attAdd(fs); toast('貼り付けた画像は添付にしました', 'info'); } }
    });
    ov.addEventListener('drop', e => {
      const ed = e.target && e.target.closest ? e.target.closest('#omcComp .omc-ed') : null; if (!ed || !e.dataTransfer) return;
      const html = e.dataTransfer.getData('text/html'); if (!html || Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
      const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
      ed.focus(); if (r) { const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r); }
      document.execCommand('insertHTML', false, ED().sanitize(html).html);
    }, true);
    ov.addEventListener('focusout', e => { const t = e.target; if (S.comp && t && t.dataset && t.dataset.cfq && t.value.trim()) chipCommit(t.dataset.cfq, t, true); });
    // 道具の帯のボタンを押しても、本文で選んでいる範囲が消えないように
    ov.addEventListener('mousedown', e => { if (e.target && e.target.closest && e.target.closest('#omcComp .omc-tb button')) e.preventDefault(); });
    ov.addEventListener('change', e => { const t = e.target; if (t && t.dataset && t.dataset.omcSel === 'size' && S.comp) { const ed = $('omcComp').querySelector('.omc-ed'); if (ed) ED().exec(ed, 'fontSize', t.value); } });
  }
  // 画面の幅が変わって「左右に並べる」が使える／使えなくなったら描き直す
  { let w0 = onePane(); window.addEventListener('resize', () => { const w = onePane(); if (w !== w0 && $('omcModal') && !$('omcModal').hidden) render(); w0 = w; }); }
  // 閉じる（Esc）はチェックリストより先に（window の捕捉の段で受けて、下へ流さない）
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !$('omcModal') || $('omcModal').hidden || document.querySelector('.confirm-overlay')) return;
    // ⤢ 大きく表示のときの Esc は、まず元の大きさに戻す（書く欄の中・書く欄を広げているときは書く欄のほうを先に）
    { const cp0 = $('omcComp'), inComp = S.comp && cp0 && !cp0.hidden && (cp0.contains(document.activeElement) || S.compMax);
      if (bigOn() && !inComp) { e.stopPropagation(); e.preventDefault(); setBig(false); return; } }
    // 案件の画面のタブの中：書く欄の Esc だけここで受け、ほかは案件の画面（戻る）へ流す
    if (isDock()) { const cp0 = $('omcComp'); if (!(S.comp && cp0 && !cp0.hidden && (cp0.contains(document.activeElement) || S.compMax))) return; }
    e.stopPropagation(); e.preventDefault();
    // 書く欄の中の Esc は、書く欄だけを閉じる（下書きを残す・Outlook と同じく書いたものは消さない）。リンクの欄・色の選択が開いていればそれを閉じる
    const ae = document.activeElement, cp = $('omcComp');
    if (S.comp && cp && !cp.hidden && (cp.contains(ae) || S.compMax)) {
      const lb = cp.querySelector('.omc-tb-link:not([hidden])'), pm = cp.querySelector('.omc-tb-menu:not([hidden])');
      if (lb) { lb.hidden = true; const ed = cp.querySelector('.omc-ed'); if (ed) ED().restoreSel(ed); return; }
      if (pm) { ED().closePops(); return; }
      if (S.comp.pick) { S.comp.pick = false; renderComp(true); const ab = cp.querySelector('.omc-att-btn'); if (ab) ab.focus(); return; }
      compKeep(); return;
    }
    close();
  }, true);

  // Design 63：進行管理の案件は、案件の画面の［💬 メール・チャット］タブの中に出す（opt.dock＝入れる箱）。
  //   それ以外（受注前の見積など）は今までどおりの窓。進行管理の側で引き受けたら（window.opsCaseChat が true）ここでは開かない
  const isDock = () => !!($('omcModal') && $('omcModal').classList.contains('is-dock'));
  // ⤢ 大きく表示（2026-12・ユーザーの依頼「メールの確認画面を大きく表示させたい」）：一覧と読む欄の箱ごと画面いっぱいに広げる。
  //   パソコンだけ（狭い画面はもともと 1 通ずつ全体に出す）。最後に選んだ形をこの端末に覚える（localStorage fwd.omcBig）
  const BIG_KEY = 'fwd.omcBig';
  S.big = (() => { try { return localStorage.getItem(BIG_KEY) === '1'; } catch (e) { return false; } })();
  const bigOn = () => !!(S.big && $('omcModal') && !$('omcModal').hidden && !onePane());
  function paintBig() {
    const ov = $('omcModal'); if (!ov) return;
    const on = bigOn(), box = ov.querySelector('.omc-box'), b = $('omcBigBtn');
    if (box) box.classList.toggle('is-big', on);
    document.documentElement.classList.toggle('omc-big', on);
    if (b) { b.textContent = on ? '⤡ 元に戻す' : '⤢ 大きく表示'; b.setAttribute('aria-pressed', String(on)); b.title = on ? '元の大きさに戻します（Esc でも戻ります）' : 'メールの画面を大きく表示します（もう一度押すか Esc で戻ります）'; }
  }
  function setBig(v) {
    S.big = !!v;
    try { localStorage.setItem(BIG_KEY, S.big ? '1' : '0'); } catch (e) { /* 何もしない */ }
    paintBig();
  }
  async function open(target, title, opt) {
    if (!(opt && (opt.dock || opt.noCase)) && typeof window.opsCaseChat === 'function' && window.opsCaseChat(target, title, opt)) return;
    const big = document.getElementById('cccModal'); if (big) { const x = big.querySelector('.ccc-modal-close'); if (x) x.click(); else big.remove(); }   // 申し送りの拡大表示から開いたときは、それを閉じる（重なって隠れないように）
    ensureModal();
    if (!$('omcModal').hidden && S.target && S.target !== target) close();   // ほかの案件のチャットが開いていれば、書きかけを残して閉じる
    // ✉ 新着・🔥 急ぎの一覧から開いたか（window.opsMailFrom＝{ src, t, at }・案件の画面のタブに回ったときも、あとで開くこの呼び出しで受け取る・前の案件を閉じたあとに）
    { const fr = window.opsMailFrom; window.opsMailFrom = null; S.from = fr && fr.t === target && Date.now() - fr.at < 20000 ? fr.src : ''; }
    { const ov = $('omcModal'), host = opt && opt.dock;
      if (host) { if (ov.parentNode !== host) host.appendChild(ov); ov.classList.add('is-dock'); }
      else { if (ov.parentNode !== document.body) document.body.appendChild(ov); ov.classList.remove('is-dock'); } }
    stopLive();
    const readBefore = typeof window.opsNewReadAt === 'function' ? window.opsNewReadAt(target) : 0;   // ✉ 新着の線（開く前に読んだ時刻）
    if (S.comp) { if (S.target === target) { clearTimeout(draftTimer); draftStore(S.comp); } attDiscard(S.comp); }   // 同じ案件を開き直すときも書きかけは残す（Design 63・タブの中で読み直す）
    if (S.draft) attDiscard(S.draft);
    Object.assign(S, { readBefore, target, title: title || '', box: null, list: [], loading: true, missing: false, err: '', open: {}, flash: '', comp: null, compErr: '', senderEdit: false, brandEdit: false, tab: opt && (opt.tab === 'docs' || opt.tab === 'sum') ? opt.tab : 'chat', sumAdd: '', sumDone: {}, hist: [], histMissing: false, docQ: null, sumBusy: false, sumEdit: null, sumSaving: false, compMax: false, ackOpen: false, view: '', back: null, goSel: '', pick: '', pickRes: null, sel: '', det: false, draft: null, origOpen: false, cfgOpen: false, hpop: '', split1: null });
    $('omcSub').textContent = title || '';
    refHead(target);
    { const cb = $('omcCase'), q = !(typeof window.opsTargetGoesOps === 'function' ? window.opsTargetGoesOps(target) : /^j:/.test(String(target || ''))), ok = typeof window.opsOpenTarget === 'function' && /^(q|j):/.test(String(target || ''));
      cb.hidden = !ok; cb.title = q ? 'この見積の入力画面を開きます（チャットは閉じます）' : 'この進行の作業の進み具合を開きます（チャットは閉じます）'; }
    $('omcModal').hidden = false;
    try { document.dispatchEvent(new CustomEvent('ops:mail-open', { detail: { target } })); } catch (e) { /* 何もしない */ }   // 🔔 この案件へのメンションを「見た」に（js/mentions.js）
    paintFrom(); paintBack();
    if (!isDock()) document.documentElement.classList.add('omc-lock');   // 開いているあいだ、後ろのページを動かさない（スマホで指が後ろを動かしていた）
    render();
    // 書く欄にすぐ入れる。ただし指で使う端末（スマホ）では、キーボードが出てメールが見えなくなるので入れない
    const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    const inp = $('omcIn'); if (inp && !coarse) setTimeout(() => inp.focus(), 0);
    await Promise.all([load(), ownLoad(60000), loadSender(), loadHist()]);   // チャットを開いたときは 1 分より古ければ読み直す
    render();
    if (S.goSel && S.target === target) { const g = S.goSel; S.goSel = ''; if (!S.err && !S.missing) goSel(g); }   // ✉ 根拠のメールへ（読み込みを待っていた分）
    startLive();
    if (window.OpsReplying && S.target === target && !$('omcModal').hidden) window.OpsReplying.join(target);   // 👀 ✍ ほかのメンバーに見ている・書いていることを知らせる（2026-12）
    if (!S.err && !S.missing && typeof window.opsNewMarkRead === 'function') window.opsNewMarkRead(target);   // 開いた＝読んだ
  }
  // ✉ 新着・🔥 急ぎの一覧から開いたチャットの帯（2026-12・操作記録で「閉じる→新着を開き直す」が多かったため）：
  //   ［‹ 新着の一覧へ］＝チャットを閉じて一覧を開く／［次の新着 › 案件名］＝次の案件のチャットへ（読んだ案件は一覧から消える）
  function paintFrom() {
    const el = $('omcFrom'); if (!el) return;
    if (!S.from || $('omcModal').hidden) { el.hidden = true; if (el.innerHTML) el.innerHTML = ''; return; }
    const urg = S.from === 'urgent';
    const nx = urg && typeof window.opsUrgentNext === 'function' ? window.opsUrgentNext(S.target) : typeof window.opsNewNext === 'function' ? window.opsNewNext(S.target) : null;
    const h = '<button type="button" class="opm-link omc-from-back" data-omc="fromback">‹ ' + (urg ? '🔥 急ぎ' : '✉ 新着') + 'の一覧へ</button>' +
      (nx ? '<button type="button" class="opm-btn omc-from-next" data-omc="fromnext" data-t="' + esc(nx.t) + '" data-title="' + esc(nx.title || '') + '" title="次の' + (urg ? '急ぎ' : '新着') + 'の案件のチャットを開きます">' +
          '<span>次の' + (urg ? '急ぎ' : '新着') + '</span><b>' + esc(nx.title || '（案件名なし）') + '</b>' + (nx.left > 1 ? '<small>ほか ' + (nx.left - 1) + ' 件</small>' : '') + '<span aria-hidden="true">›</span></button>'
        : '<span class="omc-from-none">✓ ほかの' + (urg ? '急ぎ' : '新着') + 'はありません</span>');
    if (el.innerHTML !== h) el.innerHTML = h;
    el.hidden = false;
  }
  document.addEventListener('ops:newmail', () => { if (S.from === 'new') paintFrom(); });
  document.addEventListener('ops:urgent', () => { if (S.from === 'urgent') paintFrom(); });
  // ✉ 根拠のメールへ飛ぶ（2026-12・ユーザーの依頼「根拠となったメールへジャンプ（元の画面に戻るも含め）」）：
  //   進行管理の 🤖 の札・候補・⚠ 訂正・✉ メールからの作業（ops-progress.js aiMailGo）から。チャットの行 id のメールを選び、
  //   上に［‹ 元の画面に戻る］の帯（back.back を呼ぶ）。チャットを読み込み中なら、読み終わってから選ぶ。新しい読み込みはしない
  function goSel(id) {
    const m = S.list.find(x => x.id === id);
    if (!m) { toast('⚠️ 根拠のメールが見つかりません（消された・別の案件へ移されたなど）', 'warn'); return false; }
    if (m.kind !== 'note' && viewNow() !== 'all' && !inSide(m, viewNow())) S.view = 'all';   // 絞り込みで隠れていれば「すべて」に（この端末の設定は変えない）
    histGo(id);
    return true;
  }
  function paintBack() {
    const el = $('omcBack'); if (!el) return;
    const on = !!(S.back && $('omcModal') && !$('omcModal').hidden);
    const h = on ? '<button type="button" class="opm-btn omc-back-btn" data-omc="goback" title="メールを見る前の画面に戻ります">' + esc(S.back.label || '‹ 元の画面に戻る') + '</button><span class="omc-back-note">✉ 根拠のメールを開いています</span>' : '';
    if (el.innerHTML !== h) el.innerHTML = h;
    el.hidden = !on;
  }
  window.opsMailGo = function (id, back) {
    if (!id || !$('omcModal') || $('omcModal').hidden) return false;
    S.back = back && typeof back.back === 'function' ? back : null; paintBack();
    if (S.loading) { S.goSel = id; return true; }
    return goSel(id);
  };
  function close() {
    if (!$('omcModal')) return;
    if ($('omcModal').hidden && !S.target) return;
    $('omcModal').hidden = true;
    S.from = ''; paintFrom();
    S.back = null; S.goSel = ''; paintBack();
    if (isDock()) { $('omcModal').classList.remove('is-dock'); document.body.appendChild($('omcModal')); }   // 案件の画面のタブから外す
    document.documentElement.classList.remove('omc-lock');
    paintBig();   // 閉じたら大きく表示の覆いも外す（覚えた形は次に開いたとき使う）
    if (S.comp) { clearTimeout(draftTimer); draftStore(S.comp); attDiscard(S.comp); S.comp = null; }   // 送らずに閉じたら、置いたファイルを消す（書いた文はこの端末に残す＝次に開くと戻る）
    S.compMax = false;
    if (S.draft) { attDiscard(S.draft); S.draft = null; }
    stopLive();
    if (window.OpsReplying) window.OpsReplying.leave();
    if (S.target && !S.err && !S.missing && typeof window.opsNewMarkRead === 'function') window.opsNewMarkRead(S.target);   // 開いている間に届いた分も読んだことに
    if (S.target) { cntSet(S.target, countOf(S.list, S.box, S.target)); paintBars(S.target); paintTabs(S.target); }
    // 見積の案件なら、見積画面の「申し送り」も新しくする（発行・止める・届いたメールを反映）
    if (/^q:/.test(S.target) && typeof window.qspLoadChat === 'function' && document.getElementById('qspPane-chat')?.classList.contains('is-active')) window.qspLoadChat();
  }
  async function load() {
    const c = client(), t = S.target; if (!t) return;
    if (!c) { S.loading = false; S.err = 'login'; render(); return; }
    try {
      const chatQ = cols => c.from('ops_chat').select(cols).eq('target', t).order('created_at', { ascending: true }).limit(500);
      const [bx, ch] = await Promise.all([
        boxQ(cols => c.from('ops_mailboxes').select(cols).eq('target', t).limit(1)),
        chatCols(chatQ),
        window.OpsMailDrafts ? window.OpsMailDrafts.pull(true).catch(() => false) : null,   // 📝 ほかの端末で書いた下書き（2026-12）
      ]);
      if (S.target !== t) return;
      if (isMissing(bx.error) || isMissing(ch.error)) S.missing = true;
      else if (bx.error || ch.error) S.err = (bx.error || ch.error).message || 'error';
      else { S.box = (bx.data || [])[0] || null; S.list = ch.data || []; }
      // 📌 書類の札（2026-12）：添付のあるメールの分だけ
      if (window.OpsDocs && S.list.length) await window.OpsDocs.load(S.list.filter(m => ((m.mail || {}).files || []).length).map(m => m.id), true).catch(() => {});
      // 📦 分納にした見積なら「分納1」を控える（アドレスとチャットは分納1 で扱う・2026-12）
      const qm = /^q:([^:]+)$/.exec(t);
      S.split1 = qm && typeof window.opsSplit1Of === 'function' ? await window.opsSplit1Of(qm[1]).catch(() => null) : null;
      if (S.target !== t) return;
    } catch (e) { S.err = String(e && e.message || e); }
    S.loading = false;
    render(true);
    // まだ作業カードへ入れていない AI の結果があれば、すぐ入れる（以前は一覧を描き直すまで「入れています…」のままだった・2026-12）
    if (!S.err && !S.missing && S.list.some(m => m.ai && ((m.ai.dls || []).length || (m.ai.steps || []).length || (m.ai.fix && m.ai.fix.on))) && typeof window.opsAiSync === 'function') {
      Promise.resolve(window.opsAiSync()).then(() => render(), () => {});
    }
  }
  // 自動の取り込みが終わったら（どこから走ったものでも）、開いているチャットの表示を更新する
  document.addEventListener('ops:ai-synced', () => { if ($('omcModal') && !$('omcModal').hidden) render(); });
  document.addEventListener('mqf:filled', () => { if ($('omcModal') && !$('omcModal').hidden) render(); });   // 📨 見積の段階のメールを見積へ入れた／元に戻した
  document.addEventListener('opslabels', () => { if ($('omcModal') && !$('omcModal').hidden) render(); });
  document.addEventListener('opsdocs', () => { if ($('omcModal') && !$('omcModal').hidden) render(); });   // 📌 書類の札を付けた・外した
  if (window.OpsDocs) window.OpsDocs.setSource(id => S.list.find(x => x.id === id) || null);
  function startLive() {
    const c = client(), t = S.target;
    if (!c || typeof c.channel !== 'function' || S.missing) return;
    try {
      const ch = c.channel('ops-chat-' + t.replace(/[^A-Za-z0-9_-]/g, '_'))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ops_chat', filter: 'target=eq.' + t }, p => {
          const r = p && p.new; if (!r || r.target !== S.target || S.list.some(x => x.id === r.id)) return;
          S.list.push(r); render(true);
          if (r.ai && typeof window.opsAiSync === 'function') Promise.resolve(window.opsAiSync()).then(() => render(), () => {});
        })
        // 🤖 AI の読み取りが済んだ（受け口が ai を書いた）→ 表示を更新し、作業カードへ入れる
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'ops_chat', filter: 'target=eq.' + t }, p => {
          const r = p && p.new; if (!r || r.target !== S.target) return;
          const m = S.list.find(x => x.id === r.id); if (!m) return;
          if (r.ai && JSON.stringify(r.ai) !== JSON.stringify(m.ai || null)) {
            m.ai = r.ai; render(); sumRefreshSoon();
            if (typeof window.opsAiSync === 'function') Promise.resolve(window.opsAiSync()).then(() => render(), () => {});
          }
        })
        .subscribe();
      S.unsub = () => { try { c.removeChannel(ch); } catch (e) { /* 何もしない */ } };
    } catch (e) { /* Realtime が無くても、開き直せば読める */ }
  }
  function stopLive() { if (S.unsub) { S.unsub(); S.unsub = null; } }

  // 📦 分納／🔁 レギュラー／🔗 つないだ進行：見積のアドレスとチャットを扱う進行の呼び方（2026-12）
  function mjWord(m) {
    const k = (m && m.kind) || 'split';
    if (k === 'regular') return { ic: '🔁', done: 'レギュラーの進行になりました', why: 'レギュラーにしたので', short: '進行' };
    if (k === 'link') return { ic: '🔗', done: '進行とつなぎました', why: '進行とつないだので', short: '進行' };
    return { ic: '📦', done: '分納になりました', why: '分納にしたので', short: '分納1' };
  }
  function addrHtml() {
    if (S.loading || S.missing || S.err) return '';
    const b = S.box, d = domain();
    // 📦 分納にした見積：アドレスとチャットは「分納1」で扱う（2026-12）。まだ見積に残っていれば［分納1 へ移す］
    if (S.split1) {
      const w = mjWord(S.split1), nm = esc(S.split1.title || w.short);
      if (!b) return '<div class="omc-addr-in is-line is-split"><span class="omc-addr-lbl" title="' + w.why + '、メールのやりとりは「' + nm + '」のチャットで扱います。">' + w.ic + ' メールは「' + nm + '」で扱います</span>' +
        '<button type="button" class="opm-btn opm-btn-pri omc-copy" data-omc="s1open">' + w.short + ' のチャットを開く ›</button></div>';
      return '<div class="omc-addr-in is-line is-split"><span class="omc-addr-lbl" title="' + w.why + '、このアドレスと、これまでのメール・メモを「' + nm + '」のチャットへまとめて移せます（お客様は今のアドレスのまま CC を続けられます）。">' + w.ic + ' ' + w.done + '</span>' +
        '<button type="button" class="opm-btn opm-btn-pri omc-copy" data-omc="s1move"' + (S.busy ? ' disabled' : '') + '>アドレスとチャットを' + w.short + ' へ移す</button></div>';
    }
    // 見出しの 1 段に入るよう短く（2026-12・Design 62）。くわしい説明は title と、メールが 0 通のときの読む欄に出す
    if (!b) return '<div class="omc-addr-in is-line is-none"><span class="omc-addr-lbl" title="発行したアドレスを、お客様・サブコンとのメールの CC に入れると、やりとりがこのチャットに自動で並びます。">✉ 案件のアドレスはまだありません</span>' +
      '<button type="button" class="opm-btn opm-btn-pri omc-copy" data-omc="issue"' + (S.busy ? ' disabled' : '') + '>✉️ アドレスを発行</button></div>';
    if (!b.active) return '<div class="omc-addr-in is-line is-off"><span class="omc-addr-lbl is-off" title="届いたメールは書き写しません（相手にはエラーを返しません）。">⏸ このアドレスは止めています</span>' +
      '<button type="button" class="opm-btn omc-copy" data-omc="active" data-v="1"' + (S.busy ? ' disabled' : '') + '>また受け取る</button></div>';
    if (!d) return '<div class="omc-addr-in is-line is-wait"><span class="omc-addr-lbl" title="受け取り用のドメインがまだ設定されていません（管理者の作業）。設定が済むと、ここにアドレスが出ます。">⏳ アドレスの準備中です</span></div>';
    const a = addrOf(b);
    return '<div class="omc-addr-in is-line"><span class="omc-addr-lbl" title="この案件のアドレス（メールの CC に入れてください）">✉ CC に入れる</span><code class="omc-addr-v" id="omcAddrV" title="この案件のアドレス（メールの CC に入れてください）">' + esc(a) + '</code>' +
      '<button type="button" class="opm-btn omc-copy" data-omc="copy">コピー</button></div>' +
      (S.flash ? '<p class="omc-flash" role="status">' + esc(S.flash) + '</p>' : '');
  }
  // ⚙ アドレスと AI の設定（見出しの右・止める／AI に読ませない）
  function cfgHtml() {
    const b = S.box;
    if (S.loading || S.missing || S.err || !b || !b.active || !domain()) return '';
    return '<div class="omc-cfg' + (S.cfgOpen ? ' is-open' : '') + '">' + (b.ai_off ? '<span class="omc-ai-chip" title="この案件のメールは AI に読ませていません">🔒 AI なし</span>' : '') +
      '<button type="button" class="omc-hb omc-cfg-b" data-omc="cfg" aria-expanded="' + !!S.cfgOpen + '" title="アドレスと AI の設定" aria-label="アドレスと AI の設定">⚙</button><div class="omc-cfg-p">' +
      '<button type="button" class="opm-link omc-stop" data-omc="active" data-v="0"' + (S.busy ? ' disabled' : '') + ' title="このアドレスに届いたメールを書き写すのをやめます">このアドレスを止める</button>' +
      aiOffHtml(b) + '</div></div>';
  }
  // 🔒 この案件は AI に読ませない（ops_mailboxes.ai_off・列がまだ無いときは出さない）
  function aiOffHtml(b) {
    if (!b || !('ai_off' in b)) return '';
    return '<div class="omc-aioff' + (b.ai_off ? ' is-off' : '') + '"><span>' + (b.ai_off ? '🔒 この案件のメールは AI に読ませていません' : '🤖 届いたメールは AI が読みます（機密の印があるメールは渡しません）') + '</span>' +
      '<button type="button" class="opm-link" data-omc="aioff" data-v="' + (b.ai_off ? '0' : '1') + '"' + (S.busy ? ' disabled' : '') + '>' + (b.ai_off ? 'AI に読ませる' : 'この案件は AI に読ませない') + '</button></div>';
  }
  async function setAiOff(v) {
    const c = client(); if (!c || !S.box || S.busy) return;
    S.busy = true; render();
    const { data, error } = await c.from('ops_mailboxes').update({ ai_off: !!v }).eq('token', S.box.token).select(boxCols);
    if (error) toast('変更できませんでした：' + (error.message || error.code), 'error');
    else if (Array.isArray(data) && !data.length) toast('変更できませんでした（権限がありません）', 'error');
    else { S.box = Object.assign({}, S.box, { ai_off: !!v }); toast(v ? 'この案件のメールは、これから AI に読ませません' : 'この案件のメールを、これから AI が読みます', 'success'); }
    S.busy = false; render();
  }
  // 添付はメールが届いてから FILE_DAYS 日で消える（消すのは受け口の Edge Function）
  function filesExpired(m) {
    const t = Date.parse(m.created_at || '');
    return !!(m.files_gone || (t && Date.now() - t > FILE_DAYS * 864e5));
  }
  // 📌 添付 1 つずつ：札を付けた書類（js/quote/ops-docs.js・2026-12）は 7 日を過ぎても残る
  const fileGone = (m, i) => window.OpsDocs && !window.OpsDocs.missing ? window.OpsDocs.gone(m, i) : filesExpired(m);
  // ---- 🖼 本文に貼られた画像（インライン画像・2026-12）----
  // 受け口（ops-mail-in）が mail.files に inl:1・cid（本文の [cid:…] の印）を付けて保存する。
  // 本文の印の所に小さく出し（押すと大きく）、印の無い画像は本文の下に並べる。保存していない画像（署名のロゴなど）の印は小さな 🖼 に。
  // ［🤖 AI で読む］は押したときだけ（確かめてから）受け口の op:'imgread' へ。結果は files[i].ocr に残る（📝 まとめにも使われる）
  const CID_H = /\[cid:([^\]\s<]+)\]/gi;
  const IMG_EXT = /\.(png|jpe?g|gif|webp)$/i;
  const isImgFile = f => !!f && (/^image\/(png|jpe?g|gif|webp)$/i.test(String(f.t || '')) || IMG_EXT.test(String(f.n || '').trim()));
  // 保存していない画像の印は、絵文字だけだと「こわれた画像」に見えるため、文字の札にする（2026-12）
  //   この機能より前（受け口の入れ直し＝2026-12-22 20:50 JST）に届いたメールは、画像そのものが残っていない
  const INLINE_SINCE = Date.parse('2026-12-22T11:50:00Z');
  const cidMarkOf = m => {
    const t = Date.parse((m && m.created_at) || '');
    return t && t < INLINE_SINCE
      ? '<span class="omc-img-x is-old" title="この画面で画像を見られるようになる前に届いたメールのため、画像は残っていません。元のメール（Outlook など）で見てください">🖼 画像（残っていません・元のメールで見てください）</span>'
      : '<span class="omc-img-x" title="署名のロゴなどの小さい画像・前のメールと同じ画像は保存していません。元のメールで見られます">🖼 画像（小さい画像のため保存していません）</span>';
  };
  const cidMark = '<span class="omc-img-x is-q" title="前のメールの中の画像です。元のメールで見られます">🖼 画像</span>';
  const noCidHtml = html => String(html || '').replace(CID_H, cidMark);
  S.imgUrl = S.imgUrl || {}; S.imgBusy = S.imgBusy || {};
  function ocrHtml(m, i, f) {
    const k = m.id + ':' + i, o = f.ocr;
    if (S.imgBusy[k]) return '<div class="omc-ocr is-busy" role="status">🤖 AI が読んでいます…</div>';
    if (!o) return filesExpired(m) ? '' : '<button type="button" class="opm-link omc-img-ai" data-omc="imgai" data-id="' + esc(m.id) + '" data-i="' + i + '" title="画像の中の文字を AI が書き起こします（押したときだけ・確かめてから送ります）">🤖 AI で読む</button>';
    const imp = quoteIdOf(S.target) && quoteIdOf(S.target) === openQuoteId() && typeof window.eiOpenWithText === 'function' && o.t
      ? '<button type="button" class="opm-link" data-omc="ocrimp" data-id="' + esc(m.id) + '" data-i="' + i + '">📥 見積に取り込む</button>' : '';
    return '<details class="omc-ocr"' + (S.open['o' + k] ? ' open' : '') + ' data-ok="' + esc(k) + '"><summary>🤖 ' + esc(o.s || 'AI が読んだ文字') + '</summary>' +
      (o.t ? '<pre class="omc-ocr-t">' + esc(o.t) + '</pre>' : '<p class="omc-ocr-none">文字はありませんでした</p>') +
      '<div class="omc-ocr-acts">' + (o.t ? '<button type="button" class="opm-link" data-omc="ocrcopy" data-id="' + esc(m.id) + '" data-i="' + i + '">📋 文字をコピー</button>' : '') + imp +
      '<small>AI が読んだ文字です。数字・日付は画像と見比べてください' + (o.by ? '（' + esc(nameOf(o.by)) + 'が読ませました）' : '') + '</small></div></details>';
  }
  // 🖼 添付で届いた画像も本文の下に絵で出す（2026-12・ユーザーの依頼「画像付きメールに気づきにくい」）
  //   メールソフトによっては、本文に貼った画像が inline でなく普通の添付（📎）で届き、名前しか出なかった。
  //   署名のロゴなどの小さい画像（6KB 未満）と、同じ案件の前のメールにも付いていた画像（同じ名前の形・同じ大きさ）は出さない。
  //   読み込んだあと縦横が小さいと分かった画像（幅 80・高さ 60 未満・面積 4 万未満）も隠す（受け口の logoLike と同じ）
  const ATT_IMG_MIN = 6 * 1024;
  const imgKey = f => (String(f.t || '').toLowerCase() || String(f.n || '').split('.').pop().toLowerCase()) + ':' + (+f.s || 0);
  function seenImgs(m) {
    const t = Date.parse(m.created_at || '') || 0, seen = new Set();
    (S.list || []).forEach(x => {
      if (!x || x.id === m.id || x.kind !== 'mail' || !((Date.parse(x.created_at || '') || 0) < t)) return;
      ((x.mail || {}).files || []).forEach(f => { if (f && isImgFile(f)) seen.add(imgKey(f)); });
    });
    return seen;
  }
  // 本文の下に絵で出す「添付の画像」の番号（files の i）
  function attImgIdx(m) {
    if (!m || m.kind !== 'mail' || filesExpired(m)) return [];
    // 一覧の行ごとに呼ばれるので、同じ一覧（S.list）の間は覚えておく
    const C = S._attImg && S._attImg.l === S.list && S._attImg.n === (S.list || []).length ? S._attImg : (S._attImg = { l: S.list, n: (S.list || []).length, m: {} });
    const fk = m.id + ':' + (((m.mail || {}).files || []).length);
    if (C.m[fk]) return C.m[fk];
    return (C.m[fk] = attImgIdx0(m));
  }
  function attImgIdx0(m) {
    const fs = ((m.mail || {}).files || []); let seen = null;
    return fs.map((f, i) => [f, i]).filter(([f]) => {
      if (!f || f.inl || f.enc || !isImgFile(f) || (+f.s || 0) < ATT_IMG_MIN) return false;
      seen = seen || seenImgs(m); return !seen.has(imgKey(f));
    }).map(x => x[1]);
  }
  window.opsMailImgCount = function (files) {   // ✉ 新着・一覧の札「🖼 N」用（同じ案件の前のメールとの重なりは見ない）
    return (files || []).filter(f => f && isImgFile(f) && !f.enc && (f.inl || (+f.s || 0) >= ATT_IMG_MIN)).length;
  };
  function imgHtml(m, i) {
    const f = ((m.mail || {}).files || [])[i]; if (!f) return '';
    if (!f.inl) {   // 添付の画像：押すと大きく・［🤖 AI で読む］は絵の下に（添付の一覧には出さない）
      return '<figure class="omc-img is-att">' +
        '<button type="button" class="omc-img-b" data-omc="file" data-id="' + esc(m.id) + '" data-i="' + i + '" title="' + esc(f.n) + '（押すと大きく見られます）">' +
        '<img alt="添付の画像 ' + esc(f.n) + '" loading="lazy" data-omc-img="' + esc(f.p) + '" data-omc-att="1"' + (S.imgUrl[f.p] ? ' src="' + esc(S.imgUrl[f.p].u) + '"' : '') + '></button>' +
        '<figcaption><small class="omc-img-n">📎 ' + esc(f.n) + '</small>' + ocrHtml(m, i, f) + '</figcaption></figure>';
    }
    const d = Array.isArray(f.d) ? f.d : null;
    const pic = filesExpired(m)
      ? '<div class="omc-img-gone">🖼 貼られた画像（保存期間 ' + FILE_DAYS + ' 日が過ぎたため消しました）</div>'
      : '<button type="button" class="omc-img-b" data-omc="file" data-id="' + esc(m.id) + '" data-i="' + i + '" title="押すと大きく見られます">' +
        '<img alt="本文に貼られた画像" loading="lazy" data-omc-img="' + esc(f.p) + '"' + (S.imgUrl[f.p] ? ' src="' + esc(S.imgUrl[f.p].u) + '"' : '') + (d ? ' width="' + (+d[0] || 0) + '" height="' + (+d[1] || 0) + '"' : '') + '></button>';
    return '<figure class="omc-img">' + pic + '<figcaption>' + ocrHtml(m, i, f) + '</figcaption></figure>';
  }
  // 本文（linkify 済み）の [cid:…] の所に画像を入れる。返り値：本文と、印の無かった画像
  function bodyWithImgs(m, html) {
    const fs = ((m.mail || {}).files || []), used = new Set();
    // 画像は 1 段（ブロック）で出すので、前後の改行（<br>）を 1 つずつ食べる（空の行が増えないように）
    const out = String(html || '').replace(/(<br>)?\[cid:([^\]\s<]+)\](<br>)?/gi, (all, b1, c, b2) => {
      const k = String(c).toLowerCase(), i = fs.findIndex((f, j) => f && f.inl && f.cid === k && !used.has(j));
      if (i < 0) return (b1 || '') + cidMarkOf(m) + (b2 || '');
      used.add(i); return imgHtml(m, i);
    });
    const inl = fs.map((f, i) => (f && f.inl && !used.has(i) ? i : -1)).filter(i => i >= 0), att = attImgIdx(m);
    const n = inl.length + att.length;
    if (!n) return { body: out, rest: '' };
    const h = !att.length ? '🖼 本文に貼られた画像' : !inl.length ? '🖼 添付の画像' : '🖼 画像';
    return { body: out, rest: '<div class="omc-imgs"><div class="omc-imgs-h">' + h + ' <span class="omc-imgs-n">' + n + ' 枚</span></div>' + inl.concat(att).map(i => imgHtml(m, i)).join('') + '</div>' };
  }
  // 画面に出た画像の読み込み（署名つきの URL を 1 時間・まとめて作る）
  async function loadImgs() {
    const root = $('omcModal'), c = client(); if (!root || !c) return;
    const imgs = Array.from(root.querySelectorAll('img[data-omc-img]'));
    const now = Date.now(), fresh = p => S.imgUrl[p] && now - S.imgUrl[p].at < 50 * 60000;
    imgs.forEach(im => { const p = im.dataset.omcImg; if (fresh(p) && im.getAttribute('src') !== S.imgUrl[p].u) im.src = S.imgUrl[p].u; });
    const need = Array.from(new Set(imgs.map(im => im.dataset.omcImg).filter(p => p && !fresh(p) && !S.imgUrl['?' + p])));
    if (!need.length) return;
    need.forEach(p => { S.imgUrl['?' + p] = 1; });
    try {
      const { data } = await c.storage.from(BUCKET).createSignedUrls(need, 3600);
      (data || []).forEach(x => { if (x && x.signedUrl && x.path) S.imgUrl[x.path] = { u: x.signedUrl, at: Date.now() }; });
    } catch (e) { /* 出せなければ枠のまま */ }
    need.forEach(p => { delete S.imgUrl['?' + p]; });
    root.querySelectorAll('img[data-omc-img]').forEach(im => { const u = S.imgUrl[im.dataset.omcImg]; if (u && im.getAttribute('src') !== u.u) im.src = u.u; });
  }
  // 添付の画像が、読み込んでみたらロゴくらいの小ささだったら隠す（添付の一覧にはそのまま残る）
  document.addEventListener('load', e => {
    const im = e.target; if (!im || im.tagName !== 'IMG' || !im.dataset || !im.dataset.omcAtt) return;
    const w = im.naturalWidth || 0, h = im.naturalHeight || 0;
    if (w && h && (w < 80 || h < 60 || w * h < 40000)) {
      const fg = im.closest('figure.omc-img'), box = fg && fg.closest('.omc-imgs');
      if (fg) fg.hidden = true;
      if (box) {
        const left = box.querySelectorAll('figure.omc-img:not([hidden])').length, c = box.querySelector('.omc-imgs-n');
        if (!left) box.hidden = true; else if (c) c.textContent = left + ' 枚';
      }
    }
  }, true);
  async function imgAi(id, i) {
    const m = S.list.find(x => x.id === id), f = m && m.mail && (m.mail.files || [])[i];
    if (!m || !f) return;
    const k = id + ':' + i;
    if (!S.imgOk) {
      const okk = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'この画像を AI で読みますか？',
        lines: ['画像の中の文字を AI が書き起こし、短い要点を付けます。読んだ結果はこのメールに残り、チームの人も見られます（📝 まとめにも使います）。',
          '⚠ 画像はそのまま AI に送ります。メールの文と違い、画像の中の会社名・人の名前・金額は伏せられません。',
          'この画面を開いている間は、次から確認しません。'], okLabel: '🤖 読む' }) : window.confirm('この画像を AI で読みますか？（画像の中の名前は伏せられません）');
      if (!okk) return;
      S.imgOk = true;
    }
    S.imgBusy[k] = 1; render();
    const { res, j } = await callIn({ op: 'imgread', id, i });
    delete S.imgBusy[k];
    if (res && res.ok && j.ok && j.ocr) {
      const cur = S.list.find(x => x.id === id);
      if (cur && cur.mail && cur.mail.files && cur.mail.files[i]) cur.mail.files[i].ocr = j.ocr;
      S.open['o' + k] = true;
      toast('🤖 画像を読みました', 'info');
    } else if (res && res.status === 400 && j.error === 'bad_input') toast('サーバー側（ops-mail-in）が古いため、画像を読めません。管理者が入れ直してください', 'warn');
    else toast((j && j.message) || 'AI で読めませんでした', 'error');
    render();
  }
  function ocrOf(id, i) { const m = S.list.find(x => x.id === id), f = m && m.mail && (m.mail.files || [])[i]; return f && f.ocr ? f.ocr : null; }
  async function ocrCopy(id, i) {
    const o = ocrOf(id, i); if (!o || !o.t) return;
    try { await navigator.clipboard.writeText(o.t); toast('コピーしました', 'info'); } catch (e) {
      try { const t = document.createElement('textarea'); t.value = o.t; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); toast('コピーしました', 'info'); } catch (e2) { toast('コピーできませんでした', 'error'); }
    }
  }
  function ocrImport(id, i) {
    const m = S.list.find(x => x.id === id), o = ocrOf(id, i);
    if (!m || !o || !o.t || typeof window.eiOpenWithText !== 'function') return;
    const w = whoOf(m, S.box, S.target), ml = m.mail || {};
    close();
    window.eiOpenWithText((ml.subject ? '件名：' + ml.subject + '\n\n' : '') + '（メールに貼られた画像を AI が読んだ文字）\n' + o.t, { sv: (w.field === 'sv' || w.field === 'agent') && w.company ? w.company : '' });
  }
  function teamMail(m) {
    if (!window.OpsSender) return false;
    try { const w = window.OpsSender.whoIn(m.mail || {}, S.target); return w.role === 'team' || w.role === 'teamdom'; } catch (e) { return false; }
  }
  // ✓ 対応した の記録（handled＝{by,at,how}・急ぎの urgent_ack も同じ扱い）
  const HOW = { reply: '返信', mail: 'メールで返信', button: '' };
  const doneOf = m => (m && (m.handled || m.urgent_ack)) || null;
  const doneText = d => esc(nameOf(d.by) || d.by || '') + ' が対応（' + esc(dt(d.at)) + (HOW[d.how] ? '・' + HOW[d.how] : '') + '）';
  function doneHtml(m) {
    const d = doneOf(m);
    if (d) return '<div class="omc-done" role="note">✓ ' + doneText(d) + '<button type="button" class="opm-link" data-omc="undone" data-id="' + esc(m.id) + '">取り消す</button></div>';
    return '<div class="omc-done is-todo"><button type="button" class="opm-link" data-omc="done" data-id="' + esc(m.id) + '" title="電話などで済ませたときに押します。ほかの人の新着から外れます">✓ 対応した</button></div>';
  }
  // 返信を書いているあいだ、返信するメールは 1 行に畳む（2026-12・Design 62）
  function origLineHtml(m) {
    const ml = m.mail || {}, op = !!S.origOpen;
    return '<button type="button" class="omc-orig1" data-omc="origtog" aria-expanded="' + op + '"><span class="omc-orig1-t">' + (op ? '▾' : '▸') + ' <b>返信するメール</b>：' + esc(ml.name || ml.from || '') + ' ・ ' + esc(dt(ml.date || m.created_at)) +
      ' ・「' + esc(firstLine(m.body).slice(0, 40)) + (firstLine(m.body).length > 40 ? '…' : '') + '」</span><span class="omc-orig1-o">' + (op ? '閉じる ▴' : '開く ▾') + '</span></button>';
  }
  // ⋯ そのほかの操作（✓ 対応した・🔀 別の案件へ移す）
  function moreHtml(items) {
    if (!items.length) return '';
    return '<details class="omc-more"><summary class="opm-btn omc-more-b" title="そのほかの操作" aria-label="そのほかの操作">⋯</summary><div class="omc-more-p">' + items.join('') + '</div></details>';
  }
  function mailHtml(m) {
    const ml = m.mail || {}, w = whoOf(m, S.box, S.target), known = !!w.role, care = !w.role || w.warn.length > 0 || w.pay || w.auth === 'ng' || w.inCase === false, op = !!S.open[m.id];
    const ug = typeof window.opsUrgentOf === 'function' ? window.opsUrgentOf(Object.assign({ target: S.target }, m), { withAck: true }) : null;
    const cc = (ml.to || []).concat(ml.cc || []).filter(x => !/^c-[a-z0-9]{10}@/i.test(x));
    // 読む欄の見出し（2026-12・Design 62）：件名 → 差出人の行（名前・アドレス・送信元の札・日時）→ 宛先の行 → 操作の 1 列 → 線
    let h = '<li class="omc-m is-mail' + (care ? ' is-unk' : '') + (ug && !ug.ack ? ' is-urg' : '') + '" data-id="' + esc(m.id) + '">' + origLineHtml(m) +
      '<div class="omc-subj' + (ml.subject ? '' : ' is-none') + '">' + (ml.subject ? esc(ml.subject) : '（件名なし）') + '</div>';
    h += whoLineHtml(w, ml, S.target, m);
    h += ackHtml(m);
    if (ml.pw) h += '<div class="omc-pw">🔑 <span>パスワードのお知らせのメールです（鍵付き ZIP のパスワード）。<b>AI には渡していません。</b>このパスワードを、ほかの人へのメールに貼らないでください。</span></div>';
    {
      let acts = '';
      const olMore = [];
      if (canSend()) {
        const ra = replyAllOf(ml, raCtx());
        const dHere = S._dr && S._dr.id === m.id;
        const dBtn = dHere ? '<button type="button" class="opm-btn omc-act-pri omc-draft-go" data-omc="dresume" title="このメールへの書きかけの下書き（' + esc(draftLabel(S._dr.k, S._dr.subject)) + '）を開きます">📝 下書きの続きを書く</button>' : '';
        const fBtn = '<button type="button" class="opm-btn omc-fwd" data-omc="fwd" data-id="' + esc(m.id) + '" title="このメールを、本文と添付ごとほかの人へ送ります（Outlook の転送と同じ）">➡ 転送</button>';
        // ✉ Outlook で返信（2026-12）：パソコンはいつも Outlook（アプリから送るのは ⋯ の中）。スマホは宛先が多いときだけ Outlook の入り口
        const raN = olRcptN(ml), O = window.OpsOutlook;
        if (olPC()) {
          acts += '<div class="omc-reply">' + dBtn + '<button type="button" class="opm-btn omc-ol' + (dHere ? '' : ' omc-act-pri') + '" data-omc="olreply" data-id="' + esc(m.id) + '" title="Outlook で返信を書きます（CC に案件のアドレスが入るので、送ったメールはこのチャットにも残ります）">✉ Outlook で' + (raN > 1 ? '全員に返信（' + raN + ' 人）' : '返信') + '</button>' + fBtn + '</div>';
          olMore.push('<div class="omc-mv"><button type="button" class="opm-link" data-omc="reply" data-id="' + esc(m.id) + '" title="Outlook が使えないときの予備。アプリの送信用アドレスから送ります">↩ アプリで返信</button></div>');
          if (ra.cc.length) olMore.push('<div class="omc-mv"><button type="button" class="opm-link" data-omc="replyall" data-id="' + esc(m.id) + '" title="Outlook が使えないときの予備。アプリの送信用アドレスから送ります（宛先・CC は ' + SEND_MAX_RCPT + ' 人まで）">↩↩ アプリで全員に返信</button></div>');
        } else {
          acts += '<div class="omc-reply">' + dBtn +
            '<button type="button" class="opm-btn' + (dHere ? '' : ' omc-act-pri') + '" data-omc="reply" data-id="' + esc(m.id) + '">↩ 返信</button>' +
            (ra.cc.length ? '<button type="button" class="opm-btn omc-reply-all" data-omc="replyall" data-id="' + esc(m.id) + '" title="差出人を宛先に、ほかの宛先・CC の人を CC に入れます（' + ra.cc.length + ' 人）">↩↩ 全員に返信</button>' : '') +
            fBtn + (O && raN >= O.MANY ? '<button type="button" class="opm-btn omc-ol omc-ol-sm" data-omc="olreply" data-id="' + esc(m.id) + '" title="宛先が ' + raN + ' 人です。Outlook なら人数・通数を気にせず送れます">✉ Outlook</button>' : '') + '</div>';
        }
      }
      const more = olMore;
      if (!ug && !teamMail(m) && !doneOf(m)) more.push(doneHtml(m));   // ✓ 対応した（急ぎのメールは急ぎの帯で）
      if (window.OPS_ACK_FOLD === true && !ackM(m) && !teamMail(m) && client()) more.push('<div class="omc-mv"><button type="button" class="opm-link" data-omc="ackset" data-id="' + esc(m.id) + '" data-v="yes" title="お礼・了解だけのメールとして一覧で畳み、新着・通知に数えないようにします">🙏 お礼・了解だけにする</button></div>');
      if (canRole(w, m)) more.push('<div class="omc-mv"><button type="button" class="opm-link" data-omc="role" data-id="' + esc(m.id) + '" title="この会社が案件ごとにお客様・サブコンなど役が変わるときに、この案件での役を決めます">🎭 この案件での役を変える</button></div>');
      if (!teamMail(m) && client() && !strayNow(m) && S.pick !== m.id) more.push('<div class="omc-mv"><button type="button" class="opm-link" data-omc="spick" data-id="' + esc(m.id) + '" title="ほかの案件の話だったときに、そのチャットへ移します">🔀 別の案件へ移す</button></div>');
      acts += moreHtml(more);
      if (acts) h += '<div class="omc-acts">' + acts + '</div>';
      else h += '<div class="omc-acts is-empty"></div>';
    }
    if (!ug && !teamMail(m) && doneOf(m)) h += doneHtml(m);   // ✓ ○○ が対応（緑の字）
    h += olWaitHtml(m);   // ⏳ Outlook で返信中
    h += '<div class="omc-rpl" data-rpl="' + esc(m.id) + '" role="status" hidden></div>';   // ✍ ほかのメンバーが返信中（rplPaint が入れる）
    // ⚠ 注意は 1 つの赤い箱（2026-12・Design 62）：いちばん重いものを太字で、残りは「▾ ほか N 件の注意（…）」に畳む。
    // 重い順＝振込先の変更 → 似たドメイン（名前のなりすまし・返信先のすり替え）→ 送信元の確認に失敗 → だれから届いたか分からない
    const WN = [];
    const wn = (k, lbl, html) => WN.push({ k, lbl, html });
    // 💴 振込先・口座の変更（だれからでも・いちばん多い詐欺の手口）
    if (w.pay) wn('pay', '振込先の変更', '<div class="omc-unk is-spoof is-pay" role="alert">💴 振込先・口座の変更についてのメールです。お支払いの前に、<b>前から知っている電話番号</b>で相手に確かめてください（このメールに書かれた番号・返信では確かめないでください）。AI もこの内容は作業カードに自動では入れません。</div>');
    w.warn.forEach(x => { if (x.k === 'look') wn('look', '似たドメイン', '<div class="omc-unk is-spoof" role="note">⚠ ' + (x.dom ? '差出人のドメイン「' + esc(OS_dom(ml.from)) + '」は、' + (x.company ? esc(x.company) + ' の' : '') + '「' + esc(x.dom) + '」とよく似ていますが、別のものです' : '差出人のドメインに、見た目の似た外国の文字が使われています') + '。似せたアドレスによるなりすましの可能性があります。</div>'); });
    w.warn.forEach(x => { if (x.k === 'name') wn('name', '名前のなりすまし', '<div class="omc-unk is-spoof" role="note">⚠ 名前は「' + esc(x.company + ' ' + x.person) + '」さんと同じですが、登録のアドレスと違います。なりすましの可能性があります。</div>'); });
    w.warn.forEach(x => { if (x.k === 'reply') wn('reply', '返信先が別のアドレス', '<div class="omc-unk is-spoof" role="note">⚠ ［返信］すると、差出人とは別のアドレス「' + esc(x.to) + '」に届くようになっています。返事を送る前に宛先を確かめてください。</div>'); });
    if (w.auth === 'ng') wn('ng', '送信元の確認に失敗', '<div class="omc-unk is-spoof" role="note">⛔ 送り主のサーバーの確認（SPF・DKIM・DMARC）に失敗しました。差出人を偽ったメールの可能性があります。</div>');
    const trustedFail = !known && isKnown(m, S.box) && !!(ml.auth && ml.auth.src) && w.auth !== 'ok';
    const unkActs = '<span class="omc-unk-acts">' + (window.OpsSender && typeof window.mdSave === 'function' ? '<button type="button" class="opm-link" data-omc="reg" data-id="' + esc(m.id) + '">担当者として登録する</button>' : '') +
      '<button type="button" class="opm-link" data-omc="trust" data-v="' + esc(ml.from || '') + '">この差出人を信頼する</button></span>';
    if (trustedFail) wn('unk', 'だれから届いたか分かりません', '<div class="omc-unk" role="note">⚠ 信頼した差出人（またはこれまでのやりとりにいた人）のアドレスですが、送り主のサーバーの確認に通っていないため「だれか分からない」として扱っています。アドレスだけを名乗ったなりすましの可能性があります。</div>');
    else if (!known) wn('unk', 'だれから届いたか分かりません', '<div class="omc-unk" role="note">⚠ だれから届いたか分かりません。なりすましの可能性もあります（振込先の変更などは、電話で確かめてください）。' + unkActs + '</div>');
    if (w.inCase === false) wn('case', 'この案件の関係者ではありません', '<div class="omc-unk" role="note">⚠ この案件のお客様・サブコンに、この会社が入っていません。' + (canRole(w, m) ? '<span class="omc-unk-acts"><button type="button" class="opm-link" data-omc="role" data-id="' + esc(m.id) + '">🎭 この案件での役を決める</button></span>' : '') + '</div>');
    if (WN.length) {
      const rest = WN.slice(1);
      h += '<div class="omc-warns' + (WN[0].k === 'pay' || WN[0].k === 'look' || WN[0].k === 'name' || WN[0].k === 'ng' || WN[0].k === 'reply' ? ' is-bad' : '') + '">' + WN[0].html +
        (rest.length ? '<details class="omc-warn-more"' + (S.open['w' + m.id] ? ' open' : '') + '><summary>ほか ' + rest.length + ' 件の注意（' + esc(rest.map(x => x.lbl).join('・')) + '）</summary>' + rest.map(x => x.html).join('') + '</details>' : '') + '</div>';
    }
    // 🔥 急ぎ（js/quote/ops-urgent.js）：1 行の帯。［✓ 対応した］はここにだけ
    if (ug) h += ug.ack
      ? '<div class="omc-urg is-ack" role="note">✓ 急ぎのメール：' + doneText(doneOf(m) || ug.ack) + '<button type="button" class="opm-link" data-omc="urgundo" data-id="' + esc(m.id) + '">戻す</button></div>'
      : '<div class="omc-urg" role="alert"><span class="omc-urg-t">🔥 <b>急ぎ</b>：' + esc(window.opsUrgentText(ug)) + (ug.q ? '<small>「' + esc(ug.q) + '」</small>' : '') + '</span>' +
        '<button type="button" class="opm-btn" data-omc="urgack" data-id="' + esc(m.id) + '">✓ 対応した</button></div>';
    h += strayHtml(m);   // 🔀 別の案件のメールかもしれない・移したメール
    if (S.reg === m.id) h += regFormHtml(m, w);
    if (S.role === m.id) h += roleFormHtml(m, w);
    if (cc.length && !window.OpsSender) h += '<div class="omc-cc">宛先：' + esc(cc.slice(0, 8).join(', ')) + (cc.length > 8 ? ' ほか ' + (cc.length - 8) + ' 件' : '') + '</div>';   // 札（誰から → 誰宛）が出せないときだけ
    { const bi = bodyWithImgs(m, linkify(m.body || '')); h += '<div class="omc-body">' + bi.body + '</div>' + bi.rest; }   // 🖼 本文に貼られた画像
    if (ml.sigcut > 0) h += '<div class="omc-sigcut">✂ 前と同じ署名（' + (+ml.sigcut) + ' 行）を省きました</div>';
    if (ml.trunc) h += '<div class="omc-warn">※ 長い・大きいメールのため、途中までです。全文は元のメールで確かめてください。</div>';
    h += filesHtml(m);
    h += aiHtml(m);
    h += importHtml(m, w);
    if (ml.quoted) h += '<button type="button" class="opm-link omc-q-tog" data-omc="quote" data-id="' + esc(m.id) + '" aria-expanded="' + op + '">' + (op ? '▾ 前のメールの引用を隠す' : '▸ 前のメールの引用を表示') + '</button>' +
      (op ? '<div class="omc-quoted">' + noCidHtml(linkify(ml.quoted)) + '</div>' : '');
    else if (ml.qdrop) h += '<div class="omc-qdrop">前のメールの引用は、このチャットに届いているメールと同じため保存していません</div>';
    return h + '</li>';
  }
  // 📥 見積に取り込む（見積の案件 q:<id> のメールだけ）：いつものメール取込の確認画面を、本文を入れた状態で開く。入れるのは人が確かめてから
  const quoteIdOf = t => { const m = /^q:([^:]+)$/.exec(String(t || '')); return m ? m[1] : ''; };
  const openQuoteId = () => (typeof window.cloudLoadedId === 'function' ? String(window.cloudLoadedId() || '') : '');
  function importHtml(m, w) {
    const qid = quoteIdOf(S.target);
    if (!qid || !String(m.body || '').trim() || typeof window.eiOpenWithText !== 'function') return '';
    if (qid !== openQuoteId()) return '';   // 開いていない見積は何も出さない（2026-12・案B：毎回の注記で 1 通が長くなっていた）
    const sv = w && (w.field === 'sv' || w.field === 'agent') && w.company ? w.company : '';   // 代理店も明細のサブコン欄に入る
    return '<div class="omc-imp"><button type="button" class="opm-btn" data-omc="eimp" data-id="' + esc(m.id) + '">📥 見積に取り込む</button>' +
      '<small>' + (sv ? '「' + esc(sv) + '」の明細として、' : '') + 'メール取込の確認画面で、確かめてから入れます。</small></div>';
  }
  function importMail(id) {
    const m = S.list.find(x => x.id === id); if (!m || typeof window.eiOpenWithText !== 'function') return;
    const w = whoOf(m, S.box, S.target), ml = m.mail || {};
    const text = (ml.subject ? '件名：' + ml.subject + '\n\n' : '') + String(m.body || '');
    close();
    window.eiOpenWithText(text, { sv: (w.field === 'sv' || w.field === 'agent') && w.company ? w.company : '' });
  }
  // ---- 🔀 別の案件のメールかもしれない（2026-12・受け口 ops-mail-in が mail.stray、AI が ai.other を書く）----
  //   社外の人が前の案件のメールに返信する形で、別の話を送ってくることがある。印のあいだは AI の自動反映を止め、
  //   ［○○へ移す］（受け口が target を変えて、移した先で AI が読み直す）か［この案件で合っている］（mail.strayOk）で片づける
  function strayNow(m) {
    const ml = (m && m.mail) || {}, a = (m && m.ai) || {};
    if (ml.strayOk || ml.moved || (!ml.stray && !a.other)) return null;
    const s = ml.stray || {};
    return { why: (s.why || []).concat(a.other ? ['ai'] : []), refs: Array.isArray(s.refs) ? s.refs : [], st: s.st || '', done: !!s.done, days: +s.days || 0, ai: a.other || null };
  }
  const TT = new Map();   // target → 案件の名前（一覧に無い案件は読みに行く）
  function tTitle(t) {
    const k = String(t || '').split(':').slice(0, 2).join(':');
    const v = typeof window.opsTargetTitle === 'function' ? window.opsTargetTitle(k) : '';
    if (v) return v;
    if (TT.has(k)) return TT.get(k) || '（名前の分からない案件）';
    TT.set(k, ''); ttLoad(k);
    return '…';
  }
  async function ttLoad(k) {
    const c = client(), m = /^(q|j):([0-9a-f-]{36})$/i.exec(k); if (!c || !m) return;
    try {
      const r = m[1] === 'q' ? await c.from('quote_presets').select('name,customer,ref').eq('id', m[2]).limit(1) : await c.from('ops_jobs').select('title,customer').eq('id', m[2]).limit(1);
      const x = (r.data || [])[0];
      if (x) { TT.set(k, [x.name || x.title || x.ref || '', x.customer].filter(Boolean).join(' ・ ')); render(true); }
    } catch (e) { /* 読めなくても名前なしで出す */ }
  }
  function strayHtml(m) {
    const ml = m.mail || {};
    const pick = S.pick === m.id ? pickHtml(m) : '';
    if (ml.moved) return pick + '<div class="omc-moved" role="note">🔀 「' + esc(tTitle(ml.moved.from)) + '」のチャットから移しました（' + esc(nameOf(ml.moved.by) || ml.moved.by || '') + '・' + esc(dt(ml.moved.at)) + '）</div>';
    if (ml.splitMove && !strayNow(m)) return pick + '<div class="omc-moved is-split" role="note">📦 ' + (ml.splitMove.lbl ? '「' + esc(ml.splitMove.lbl) + '」' : '見積') + 'のチャットから移しました（' + esc(dt(ml.splitMove.at)) + '）</div>';
    if (ml.strayOk && (ml.stray || (m.ai && m.ai.other))) return pick + '<div class="omc-moved is-ok" role="note">✓ ' + esc(nameOf(ml.strayOk.by) || ml.strayOk.by || '') + ' が「この案件で合っている」と確かめました（' + esc(dt(ml.strayOk.at)) + '）<button type="button" class="opm-link" data-omc="sokundo" data-id="' + esc(m.id) + '">取り消す</button></div>';
    const s = strayNow(m);
    let h = '';
    if (s) {
      const li = [];
      s.refs.forEach(r => li.push('本文・件名の番号「' + esc(r.no) + '」は、別の案件「' + esc(tTitle(r.t)) + '」で使われています'));
      if (s.why.includes('old')) li.push('件名がこれまでのやりとりと違い、この案件は' + (s.st === '失注' || s.st === '辞退' ? '「' + esc(s.st) + '」です' : s.done ? '作業がすべて済んでいます' : '最後のやりとりから ' + s.days + ' 日たっています'));
      if (s.ai) li.push('🤖 AI：' + esc(s.ai.why || '別の案件の話に見えます') + (s.ai.q ? '<small>「' + esc(s.ai.q) + '」</small>' : ''));
      h += '<div class="omc-stray" role="alert"><b>🔀 別の案件のメールかもしれません</b><ul>' + li.map(x => '<li>' + x + '</li>').join('') + '</ul>' +
        '<small>前の案件のメールに返信する形で、別の話が届くことがあります。AI はこのメールを作業カードへ自動では入れていません。</small>' +
        '<div class="omc-stray-acts">' + s.refs.map(r => '<button type="button" class="opm-btn" data-omc="smove" data-id="' + esc(m.id) + '" data-to="' + esc(r.t) + '">🔀 「' + esc(tTitle(r.t)) + '」へ移す</button>').join('') +
        (S.pick === m.id ? '' : '<button type="button" class="opm-link" data-omc="spick" data-id="' + esc(m.id) + '">ほかの案件を選んで移す…</button>') +
        '<button type="button" class="opm-link" data-omc="sok" data-id="' + esc(m.id) + '">✓ この案件で合っている</button></div></div>';
    }
    return h + pick;
  }
  // 移す先を探す（見積・進行の名前・お客様・番号で）
  function pickHtml(m) {
    const P = S.pickRes || { q: '', list: null };
    const cur = String(S.target || '').split(':').slice(0, 2).join(':');
    const list = (P.list || []).filter(x => x.t !== cur);
    return '<div class="omc-pick"><label>移す先の案件<input type="search" id="omcPickQ" placeholder="件名・お客様・見積番号で探す" value="' + esc(P.q) + '" autocomplete="off"></label>' +
      '<ul class="omc-pick-l">' + (P.list == null ? '<li class="is-none">探しています…</li>' : list.length ? list.map(x => '<li><button type="button" class="opm-link" data-omc="smove" data-id="' + esc(m.id) + '" data-to="' + esc(x.t) + '"><b>' + esc(x.name) + '</b><small>' + esc(x.sub) + '</small></button></li>').join('') : '<li class="is-none">見つかりません</li>') + '</ul>' +
      '<button type="button" class="opm-link" data-omc="spickx">やめる</button></div>';
  }
  let pickTimer = null;
  async function pickSearch(q) {
    const c = client(); if (!c) return;
    const n = (S.pickN = (S.pickN || 0) + 1);
    S.pickRes = { q, list: (S.pickRes && S.pickRes.q === q) ? S.pickRes.list : null };
    const w = String(q || '').replace(/[%,()*\\"']/g, ' ').trim().slice(0, 40);
    try {
      let qa = c.from('quote_presets').select('id,name,customer,ref,status,updated_at'), ja = c.from('ops_jobs').select('id,title,customer,updated_at');
      if (w) { qa = qa.or('name.ilike.%' + w + '%,customer.ilike.%' + w + '%,ref.ilike.%' + w + '%'); ja = ja.or('title.ilike.%' + w + '%,customer.ilike.%' + w + '%'); }
      const [r1, r2] = await Promise.all([qa.order('updated_at', { ascending: false }).limit(12), ja.order('updated_at', { ascending: false }).limit(6)]);
      if (n !== S.pickN) return;
      const list = [].concat((r2.data || []).map(x => ({ t: 'j:' + x.id, name: x.title || '（名前なし）', sub: ['進行', x.customer].filter(Boolean).join(' ・ '), at: x.updated_at })),
        (r1.data || []).map(x => ({ t: 'q:' + x.id, name: x.name || x.ref || '（名前なし）', sub: ['見積', x.ref, x.customer, x.status].filter(Boolean).join(' ・ '), at: x.updated_at })))
        .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
      S.pickRes = { q, list };
    } catch (e) { S.pickRes = { q, list: [] }; }
    const box = document.querySelector('#omcList .omc-pick-l'); if (!box) return;
    const m = S.list.find(x => x.id === S.pick); if (!m) return;
    const tmp = document.createElement('div'); tmp.innerHTML = pickHtml(m);
    box.replaceWith(tmp.querySelector('.omc-pick-l'));
  }
  async function callIn(body) {
    const c = client(); if (!c) return { res: null, j: {}, ses: null };
    let ses = null; try { ses = (await c.auth.getSession()).data.session; } catch (x) { ses = null; }
    if (!ses) return { res: null, j: {}, ses: null };
    try {
      const res = await fetch(fnInUrl(), { method: 'POST', headers: { Authorization: 'Bearer ' + ses.access_token, apikey: (window.CLOUD_CONFIG || {}).publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return { res, j: await res.json().catch(() => ({})), ses };
    } catch (x) { return { res: null, j: {}, ses }; }
  }
  async function strayMove(id, to) {
    const m = S.list.find(x => x.id === id); if (!m || !to) return;
    const name = tTitle(to);
    const applied = typeof window.opsAiApplied === 'function' && window.opsAiApplied(S.target, m.id) === true;
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'このメールを「' + name + '」へ移しますか？',
      lines: ['このチャットからは消え、「' + name + '」のチャットに並びます（添付・対応の記録もいっしょに移ります）。', '移した先で、AI がもう一度読みます。'].concat(applied ? ['⚠ このメールから、この案件の作業カードに 🤖 で入った内容があります。作業カードの［元に戻す］で消してください。'] : []), okLabel: '移す' }) : true;
    if (!ok) return;
    S.busy = true; render(true);
    const { res, j, ses } = await callIn({ op: 'move', id, to });
    S.busy = false;
    if (res && res.ok && j.ok) {
      S.list = S.list.filter(x => x.id !== id); S.pick = '';
      toast('「' + name + '」へ移しました', 'success');
    } else toast(!ses ? 'ログインすると移せます' : !res ? '移せませんでした（つながりませんでした）' : '移せませんでした（' + (j.error === 'no_case' ? '移す先の案件が見つかりません' : j.error || res.status) + '）', 'error');
    render(true);
  }
  // 📦 見積を分納にしたら、見積のアドレスとチャットを「分納1」へまとめて移す（2026-12・ユーザー「見積ありで分納したら、チャットは分納1 へ」）
  //   受け口 ops-mail-in の op 'splitmove'（チャットの行を移すのはサーバーだけ）。分納を作ったとき（ops-progress.js splitFromQuote）は自動、
  //   この作りより前に分けた見積は、見積のチャット・申し送りの［分納1 へ移す］から。opt.ask＝先に確かめる
  window.opsMailSplitMove = async function (from, to, opt) {
    opt = opt || {};
    const name = opt.title || mjWord(opt).short;
    if (opt.ask && typeof window.uiConfirm === 'function') {
      const ok = await window.uiConfirm({ title: 'アドレスとチャットを「' + name + '」へ移しますか？', okLabel: '移す', lines: [
        'この見積のアドレス・届いたメール・送ったメール・メモを、まとめて「' + name + '」のチャットへ移します。',
        'アドレスはそのまま使えます。お客様は今までどおり同じアドレスを CC に入れるだけで、メールは「' + name + '」に届きます。',
        opt.kind === 'regular' ? 'レギュラーの取引全体のチャットに入ります（便ごとの作業カードには、AI は書き込みません）。' : 'これからは「' + name + '」の作業カードに、AI が締め切りなどを入れます。'] });
      if (!ok) return null;
    }
    const { res, j, ses } = await callIn({ op: 'splitmove', from, to });
    if (res && res.ok && j.ok) {
      CNT.delete(from); CNT.delete(to); loadCount(to);
      if (j.box || j.moved) toast('📦 ' + (j.box ? 'アドレスと' : '') + 'メール・メモ ' + (j.moved || 0) + ' 件を「' + name + '」のチャットへ移しました', 'success', 4000);
      return j;
    }
    if (!opt.ask && (!res || j.error === 'auth' || j.error === 'not_found')) return null;
    if (!opt.ask && j.error === 'to_has_box') { toast('ℹ️ 「' + name + '」にはもう別のアドレスがあるので、見積のアドレスとメールは見積に残しました', 'info', 6000); return null; }   // 自動のときは、つながらない・関数が古いときは黙る（見積に残るだけ）
    toast(!ses ? 'ログインすると移せます' : !res ? '移せませんでした（つながりませんでした）'
      : '移せませんでした（' + (j.error === 'to_has_box' ? '「' + name + '」にはもう別のアドレスがあります' : j.error === 'not_split' ? 'この見積の進行ではありません' : j.error || res.status) + '）', 'error', 5000);
    return null;
  };
  // 📦 分納をまとめて 1 つの出荷に（2026-12）：まとめる分納（j:…）のチャットを新しい進行（j:…）へ。受け口 ops-mail-in の op 'splitmerge'。
  //   新しい進行にアドレスが無ければ、最初の分納のアドレスを付け替える。ほかの分納のアドレスに届くメールも、関数が新しい進行へ入れる
  window.opsMailSplitMerge = async function (from, to, opt) {
    opt = opt || {};
    const { res, j, ses } = await callIn({ op: 'splitmerge', from, to });
    if (res && res.ok && j.ok) {
      from.forEach(t => CNT.delete(t)); CNT.delete(to); loadCount(to);
      return j;
    }
    return { ok: false, error: !ses ? 'login' : !res ? 'network' : (j && j.error) || String(res.status) };
  };
  // 📂 案件を開く：その案件の画面がもう後ろに開いていれば、チャットを閉じて戻るだけ。違えばチャットを閉じて案件を開く
  function openCase() {
    const t = S.target; if (!t) return;
    const here = typeof window.opsTargetIsOpen === 'function' && window.opsTargetIsOpen(t);
    close();
    if (!here && typeof window.opsOpenTarget === 'function') window.opsOpenTarget(t);
  }
  async function s1Move() {
    if (!S.split1 || S.busy) return;
    S.busy = true; render();
    const s1 = S.split1, r = await window.opsMailSplitMove(S.target, 'j:' + s1.id, { title: s1.title, kind: s1.kind, ask: true });
    S.busy = false;
    if (r) open('j:' + s1.id, s1.title); else render();
  }
  // 🙏 お礼・了解だけのメール（2026-12・ユーザーの選択「畳んで 1 行に・知らせない」）
  const ackM = m => !!(m && m.kind === 'mail' && window.OpsSender && window.OpsSender.isAck && window.OpsSender.isAck(m.mail, m.ai));
  function ackHtml(m) {
    if (!ackM(m)) return '';
    const ml = m.mail || {}, set = ml.ackSet && ml.ackSet.v === 'yes';
    const why = set ? esc(nameOf(ml.ackSet.by)) + ' が「お礼・了解だけ」にしました' : ml.ack && ml.ack.w ? '「' + esc(ml.ack.w) + '」だけのメールと判定' : 'AI が「お礼・了解だけ」と判定';
    return '<div class="omc-ack">🙏 <span>お礼・了解だけのメールとして畳んでいます（' + why + '）。新着・通知には数えません。</span>' +
      '<button type="button" class="opm-link" data-omc="ackset" data-id="' + esc(m.id) + '" data-v="' + (set ? 'auto' : 'no') + '">' + (set ? '元に戻す' : 'お礼ではない') + '</button></div>';
  }
  async function ackSet(id, v) {
    const m = S.list.find(x => x.id === id); if (!m) return;
    const { res, j, ses } = await callIn({ op: 'ack', id, v });
    if (res && res.ok && j.ok && j.mail) { m.mail = j.mail; toast(v === 'yes' ? 'お礼・了解だけのメールとして畳みました' : v === 'no' ? 'ふつうのメールとして出します' : '自動の判定に戻しました', 'success'); }
    else toast(!ses ? 'ログインすると記録できます' : res && res.status === 400 ? '受け口の仕組み（関数 ops-mail-in）の入れ直しがまだです（管理者の作業）' : '記録できませんでした（' + ((j && j.error) || (res && res.status) || 'つながりませんでした') + '）', 'error');
    render(true);
  }
  async function strayOk(id, undo) {
    const m = S.list.find(x => x.id === id); if (!m) return;
    const { res, j, ses } = await callIn({ op: 'strayok', id, undo: undo || undefined });
    if (res && res.ok && j.ok && j.mail) { m.mail = j.mail; if (!undo) toast('この案件のメールとして扱います' + (m.ai && (m.ai.dls || []).length + (m.ai.steps || []).length ? '（AI の読み取りは作業カードへ入ります）' : ''), 'success'); }
    else toast(!ses ? 'ログインすると記録できます' : '記録できませんでした（' + ((j && j.error) || (res && res.status) || 'つながりませんでした') + '）', 'error');
    render(true);
    if (!undo && typeof window.opsAiSync === 'function') { try { window.opsAiSync(); } catch (e) { /* 次の読み込みで入る */ } }
  }

  // 🤖 AI が読んだこと（受け口 ops-mail-in が書いた ai）：要点・入れた内容・根拠。入れるのは js/quote/ops-progress.js
  // 🧭 見積の段階のメール（2026-12）：AI が読んだ見積の条件と、見積へ入れたか（js/quote/mail-quote-fill.js が空いている欄へ自動で入れる）
  function quoteAiHtml(m, a) {
    const txt = typeof window.mqfText === 'function' ? window.mqfText(a.q) : '';
    const w = whoOf(m, S.box, S.target) || {};
    const stv = !w.auto ? 'hold' : !(w.role === 'team' || w.role === 'teamdom' || w.field === 'customer') ? 'skip'
      : typeof window.mqfStatus === 'function' ? window.mqfStatus(S.target, m.id) : '';
    const ST = {
      done: '見積の空いている欄に入れました',
      undo: '見積に入れたあと、元に戻しました（もう自動では入れません）',
      none: '見積の欄はもう埋まっていたため、入れたものはありません',
      skip: 'お客様・自社のメールではないため、見積の欄には入れていません',
      hold: '差出人・送信元を確かめられないため、見積の欄には入れていません',
      wait: 'この見積を開くと、空いている欄に自動で入ります',
    };
    const st = txt && ST[stv] ? '<em class="omc-ai-st' + (stv === 'done' ? ' is-done' : stv === 'wait' ? '' : ' is-hold') + '">' + ST[stv] + '</em>' : '';
    if (!txt && !a.sum && !a.price) return '';
    return '<div class="omc-ai is-quote' + (txt ? '' : ' is-none') + '"><span class="omc-ai-h">🤖 ' + esc(a.sum || 'AI が読みました') + '</span>' +
      (txt ? '<span class="omc-ai-q">見積の条件：' + esc(txt) + '</span>' : '') +
      (a.price ? '<span class="omc-ai-price">💴 料金の回答あり（料金は自動では入れません・［📥 見積に取り込む］で明細へ）</span>' : '') + st + '</div>';
  }
  function aiHtml(m) {
    const a = m.ai; if (!a || typeof a !== 'object') return '';
    const OA = window.OpsAi, ml = m.mail || {};
    const items = [].concat((a.dls || []).map((x, i) => ({ t: OA ? OA.changeText({ kind: 'dl', k: x.k, g: x.g, d: x.d }, x.g >= 0) : x.k + ' ' + x.d, q: x.q, sp: x.sp, key: 'd' + i })),
      (a.steps || []).map((x, i) => ({ t: (x.l ? '「' + x.l + '」を' : '作業を') + (x.a === 'done' ? '済みに' : x.a === 'due' ? '期限 ' + (x.due || '') + ' に' : '返事待ちに' + (x.wn ? '（' + x.wn + '）' : '')), q: x.q, id: x.id, sp: x.sp, key: 's' + i })),
      // ↩ 訂正・取り消しのメール（2026-12）：AI が入れたままの値は元に戻し、人の値には ⚠ の知らせ
      (a.fix && a.fix.on ? (a.fix.dls || []).map((x, i) => ({ t: '↩ 訂正：' + (OA && OA.DL_NAMES[x.k] || x.k) + 'の前の日付を取り消し', q: x.q, sp: x.sp, key: 'x' + i, fix: 1 }))
        .concat((a.fix.steps || []).map((x, i) => ({ t: '↩ 訂正：' + (x.l ? '「' + x.l + '」' : '作業') + 'を、まだ済んでいない状態に', q: x.q, sp: x.sp, key: 'y' + i, fix: 1 })))
        .concat(!(a.fix.dls || []).length && !(a.fix.steps || []).length && !(a.dls || []).length ? [{ t: '↩ 前の連絡の訂正のメールです（どの値の訂正か分からないため、作業カードは変えていません）', q: a.fix.q, key: 'z', fix: 1 }] : []) : []));
    if (a.skip === 'confidential') return '<div class="omc-ai is-none is-lock">🔒 機密の印（件名・本文の【機密】【社外秘】など）があるため、AI には渡していません</div>';
    if (a.skip === 'pw') return '<div class="omc-ai is-none is-lock">🔑 パスワードのお知らせのメールのため、AI には渡していません（📝 まとめにも使いません）</div>';
    if (a.skip === 'off') return '<div class="omc-ai is-none is-lock">🔒 この案件は「AI に読ませない」設定のため、AI には渡していません</div>';
    if (a.err) return '<div class="omc-ai is-err">🤖 AI はこのメールを読めませんでした</div>';
    if (a.kind === 'quote') return quoteAiHtml(m, a);
    // ✏ メールに書いてあった変更（作業カードへは入れない・🕘 変更履歴にも並ぶ）
    const chg = Array.isArray(a.chg) && a.chg.length ? '<ul class="omc-ai-chg">' + a.chg.map(x => '<li>✏ ' + esc(x.i) + '：' + (x.f ? '<s>' + esc(x.f) + '</s> → ' : '') + '<b>' + esc(x.t) + '</b>' + (x.q ? '<small>「' + esc(x.q) + '」</small>' : '') + '</li>').join('') + '</ul>' : '';
    const tsk = taskHtml(m, a);
    if (!items.length) return a.sum || chg || tsk ? '<div class="omc-ai is-none' + (tsk ? ' has-tsk' : '') + '"><span class="omc-ai-h">🤖 ' + esc(a.sum || 'AI が読みました') + '</span>' + chg + (tsk ? '' : '<small>作業カードに入れることはありませんでした</small>') + tsk + '</div>' : '';
    const done = typeof window.opsAiApplied === 'function' ? window.opsAiApplied(S.target, m.id) : null, hold = !!strayNow(m), auto = whoOf(m, S.box, S.target).auto && !hold;
    // 📦 分納の読み分け（2026-12）：1 つずつに「どの分納の話か」の札。分からないもの（?）は人が［分納N に入れる］で決める（mail.famSet）
    const fam = a.fam && Array.isArray(a.fam.ns) ? a.fam : null, fs = ml.famSet || {};
    // 札の呼び名：まとめた分納は「分納2→分納3（1+2）」（いまどの進行が受け持っているか）
    const fnm = n => typeof window.opsFamName === 'function' ? window.opsFamName(S.target, n) : '分納' + n;
    const famTag = x => {
      if (!fam || (x.fix && !x.sp)) return '';
      const sp = String(x.sp || '?');
      if (sp !== '?') return '<b class="omc-fam' + (sp === 'all' ? ' is-all' : '') + '">📦 ' + (sp === 'all' ? '全部の分納（' + esc(fam.ns.join('・')) + '）' : esc(fnm(sp))) + '</b>';
      const f = fs[x.key];
      if (f) return '<b class="omc-fam is-set">📦 ' + (f.to === 'none' ? '入れない' : f.to === 'all' ? '全部の分納' : esc(fnm(f.to))) + '</b><small class="omc-fam-by">（' + esc(nameOf(f.by) || f.by || '') + 'が選択）</small> <button type="button" class="opm-link" data-omc="famset" data-id="' + esc(m.id) + '" data-key="' + esc(x.key) + '" data-to="auto">選び直す</button>';
      return '<b class="omc-fam is-q">❓ どの分納か分かりません</b>';
    };
    const famPick = x => {
      if (!fam || x.fix || String(x.sp || '?') !== '?' || fs[x.key]) return '';
      return '<span class="omc-fam-pick">' + fam.ns.map(n => '<button type="button" class="opm-btn" data-omc="famset" data-id="' + esc(m.id) + '" data-key="' + esc(x.key) + '" data-to="' + n + '">' + esc(fnm(n)) + ' に入れる</button>').join('') +
        '<button type="button" class="opm-btn" data-omc="famset" data-id="' + esc(m.id) + '" data-key="' + esc(x.key) + '" data-to="all">全部に入れる</button><button type="button" class="opm-link" data-omc="famset" data-id="' + esc(m.id) + '" data-key="' + esc(x.key) + '" data-to="none">入れない</button></span>';
    };
    const famWait = fam && !items.some(x => String(x.sp || '?') !== '?' || (fs[x.key] && fs[x.key].to !== 'none'));
    const btn = lbl => '<button type="button" class="opm-btn" data-omc="aiapply" data-id="' + esc(m.id) + '">' + lbl + '</button>';
    const odd = done === true && typeof window.opsAiOdd === 'function' ? window.opsAiOdd(S.target, m.id) : 0;
    const st = done === true ? '<em class="omc-ai-st is-done">作業カードに入れました（🤖 の札で確認できます）</em>' +
        (odd ? '<em class="omc-ai-st is-hold">⚠ ほかの日付と合わない日付が ' + odd + ' つあり、打ち間違いかもしれないため入れずに候補にしました（作業カードの「予定」で選べます）</em>' : '')
      : famWait ? '<em class="omc-ai-st is-hold">どの分納の話か選ぶと、その分納の作業カードに入れます</em>'
      : hold ? '<em class="omc-ai-st is-hold">別の案件のメールかもしれないため、自動では入れていません（上の［この案件で合っている］で入ります）</em>' + btn('反映する')
      : !auto ? '<em class="omc-ai-st is-hold">差出人・送信元を確かめられないため、自動では入れていません</em>' + btn('反映する')
      : done === 'none' ? '<em class="omc-ai-st is-hold">この案件にはまだ作業カード（受注後の業務）が無いため、入れていません</em>'
      : done === 'lock' ? '<em class="omc-ai-st is-hold">ほかの人がこの案件を編集中のため、まだ入れられません（終わったら入ります）</em>'
      : done === 'err' ? '<em class="omc-ai-st is-hold">作業カードへ入れられませんでした</em>' + btn('もう一度入れる')
      : '<em class="omc-ai-st">作業カードへ入れています…</em>';
    return '<div class="omc-ai"><span class="omc-ai-h">🤖 ' + esc(a.sum || 'AI が読みました') + '</span>' +
      (fam ? '<small class="omc-fam-note">📦 分納の案件です。AI が、どの分納の話かを分けて、それぞれの作業カードに入れます</small>' : '') +
      '<ul class="omc-ai-l">' + items.map(x => '<li>' + famTag(x) + esc(x.t) + (x.q ? '<small>「' + esc(x.q) + '」</small>' : '') + famPick(x) + '</li>').join('') + '</ul>' + chg + st + tsk + '</div>';
  }
  // 💡 メールの頼みごとから、新しい作業の候補（2026-12・ユーザーの選択「候補を出して人が足す」）
  //   受け口 ops-mail-in が ai.tsk＝[{l, nx?, due?, dn?, q}] を書く。自動では作業カードに入れず、［＋ 作業に足す］を押したときだけ足す
  //   （js/quote/ops-progress.js の opsMailTaskAdd・足したか／いらないにしたかは作業カードに残るのでチームで同じ）
  const mtMd = d => { const x = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return x ? (+x[2]) + '/' + (+x[3]) : ''; };
  function taskHtml(m, a) {
    const md = mtMd;
    const L = Array.isArray(a.tsk) ? a.tsk : []; if (!L.length) return '';
    const target = m.target || S.target, can = typeof window.opsMailTaskState === 'function';
    const rows = L.map((x, i) => {
      const s = can ? window.opsMailTaskState(target, m.id, i, x.l) : { st: 'wait' };
      const due = x.due ? '<span class="omc-mt-due">📅 期限：' + esc(x.dn || md(x.due)) + (x.dn && x.due ? '（' + md(x.due) + '）' : '') + '</span>' : x.dn ? '<span class="omc-mt-due">📅 ' + esc(x.dn) + '</span>' : '';
      const nx = x.nx ? '<span class="omc-mt-nx">↳ 続き：' + esc(x.nx) + '</span>' : '';
      const head = '<b class="omc-mt-l">' + esc(x.l) + '</b>' + due + nx + (x.q ? '<small>「' + esc(x.q) + '」</small>' : '');
      const data = ' data-id="' + esc(m.id) + '" data-i="' + i + '"';
      let act;
      if (s.st === 'added') act = '<em class="omc-mt-st is-done">✓ 作業カードに足しました' + (s.d ? '（済み）' : '') + '</em>';
      else if (s.st === 'dropped') act = '<em class="omc-mt-st">いらないにしました</em><button type="button" class="opm-link" data-omc="mtundo"' + data + '>候補に戻す</button>';
      else if (s.st === 'have') act = '<em class="omc-mt-st">同じ名前の作業が、もう作業カードにあります</em>';
      else if (s.st === 'none') act = '<em class="omc-mt-st is-hold">受注して作業カード（受注後の業務）ができると足せます</em>';
      else if (s.st === 'wait') act = '<em class="omc-mt-st">作業カードを読み込んでいます…</em>';
      else act = (x.nx ? '<label class="omc-mt-chk"><input type="checkbox" class="omc-mt-wnx" checked> 続きも作業にする</label>' : '') +
        '<button type="button" class="opm-btn opm-btn-pri" data-omc="mtadd"' + data + '>＋ 作業に足す</button><button type="button" class="opm-link" data-omc="mtdrop"' + data + '>いらない</button>';
      return '<li class="omc-mt' + (s.st ? ' is-' + s.st : '') + '">' + head + '<span class="omc-mt-acts">' + act + '</span></li>';
    });
    return '<div class="omc-mts"><span class="omc-mts-h">💡 新しい作業の候補 <small>（メールの頼みごとから AI が考えました。押したときだけ作業カードに足します）</small></span><ul>' + rows.join('') + '</ul></div>';
  }
  async function mailTaskAct(act, id, i, btn) {
    const m = S.list.find(x => x.id === id), a = m && m.ai, it = a && Array.isArray(a.tsk) ? a.tsk[i] : null;
    if (!m || !it) return;
    const ml = m.mail || {}, row = { id: m.id, target: m.target || S.target, name: ml.name || '', from: ml.from || '', subject: ml.subject || '', created_at: m.created_at, mailAt: ml.date || m.created_at };
    if (act === 'mtadd') {
      if (typeof window.opsMailTaskAdd !== 'function') { toast('作業カードを読み込んでから、もう一度押してください', 'info'); return; }
      const hold = !!strayNow(m), auto = whoOf(m, S.box, S.target).auto && !hold;
      if (!auto && typeof window.uiConfirm === 'function' && !(await window.uiConfirm({ title: hold ? '別の案件のメールかもしれません' : '差出人・送信元を確かめられないメールです', lines: [hold ? 'この案件の作業でよいか確かめてください。' : 'なりすましの可能性もあります。内容を確かめてから足してください。', '「' + it.l + '」を作業カードに足しますか？'], okLabel: '作業に足す' }))) return;
      const li = btn && btn.closest('.omc-mt'), cb = li && li.querySelector('.omc-mt-wnx');
      if (btn) btn.disabled = true;
      const ok = await window.opsMailTaskAdd(row, i, it, !!(it.nx && (!cb || cb.checked)));
      toast(ok ? '✉ 作業「' + it.l + '」を作業カードに足しました' : '作業カードに足せませんでした（ほかの人が編集中・もう足してある・ログインしていない など）', ok ? 'success' : 'error', ok ? 3000 : 5000);
    } else if (typeof window.opsMailTaskDrop === 'function') {
      if (btn) btn.disabled = true;
      const ok = await window.opsMailTaskDrop(row, i, act === 'mtundo');
      if (!ok) toast('変えられませんでした（ほかの人が編集中・ログインしていない など）', 'error', 4000);
    }
    render();
  }
  async function famSet(id, key, to, btn) {
    const m = S.list.find(x => x.id === id); if (!m || !key || !to) return;
    if (btn) btn.disabled = true;
    const { res, j, ses } = await callIn({ op: 'famset', id, key, to });
    if (res && res.ok && j.ok && j.mail) {
      m.mail = j.mail;
      if (to !== 'auto' && to !== 'none') toast('📦 ' + (to === 'all' ? '全部の分納' : '分納' + to) + 'の作業カードに入れます', 'success', 3000);
      // 入れるのは自動の取り込みに任せる（差出人を確かめられないメールは今までどおり［反映する］で）
      if (to !== 'auto' && to !== 'none' && typeof window.opsAiSync === 'function') { try { await window.opsAiSync(); } catch (e) { /* 次の読み込みで入る */ } }
    } else toast(!ses ? 'ログインすると選べます' : '選べませんでした（' + ((j && j.error) || (res && res.status) || 'つながりませんでした') + '）', 'error');
    render();
  }
  async function aiApplyNow(id) {
    const m = S.list.find(x => x.id === id); if (!m || typeof window.opsAiApplyNow !== 'function') return;
    const hold = !!strayNow(m), auto = whoOf(m, S.box, S.target).auto && !hold;   // 確かめられた差出人（入れられなかったときの［もう一度入れる］）は確認なし
    const ok = auto ? true : typeof window.uiConfirm === 'function' ? await window.uiConfirm(hold ? { title: '別の案件のメールかもしれません', lines: ['この案件の作業カードに入れてよいか、内容を確かめてください。', 'AI が読んだ内容を作業カードに入れますか？'], okLabel: '反映する' } : { title: '差出人・送信元を確かめられないメールです', lines: ['なりすましの可能性もあります。内容を確かめてから入れてください。', 'AI が読んだ内容を作業カードに入れますか？'], okLabel: '反映する' }) : true;
    if (!ok) return;
    await window.opsAiApplyNow({ id: m.id, target: S.target, ai: m.ai, mail: m.mail, created_at: m.created_at });
    render();
  }
  // 差出人の札：だれか・送信元の確かめ・案件の関係者か
  // ---- 誰から → 誰宛（2026-12 ユーザーの要望）：差出人と宛先・CC の一人ひとりを、差出人と同じ判定（js/quote/ops-sender.js）で札にする ----
  const OS_dom = a => (window.OpsSender ? window.OpsSender.domOf(a) : String(a || '').split('@')[1] || '');
  const isCaseAddr = a => /^c-[a-z0-9]{10}@/i.test(String(a || ''));
  // マスターの種類 → 札（2026-12・代理店を新設）：🙋 お客様（緑）／🌏 代理店（紫）／🚚 サブコン（青）
  const K3 = f => f === 'agent' ? { ic: '🌏', cls: 'agent', kind: '代理店' } : f === 'sv' ? { ic: '🚚', cls: 'sv', kind: 'サブコン' } : { ic: '🙋', cls: 'cust', kind: 'お客様' };
  const SIDES = ['cust', 'agent', 'sv'];
  // 宛先 1 人ぶん（アドレスだけ分かる）→ { ic, cls, t（札の文字）, s（短い文字）, ext（社外か）}
  function partyOf(addr, target, name) {
    const a = String(addr || '').trim();
    const r = window.OpsSender ? window.OpsSender.whoIn({ from: a, name: name || '', known: false }, target) : { role: '' };
    const k3 = K3(r.field), kind = k3.kind, per = r.person ? r.person + (r.honor === 'none' ? '' : ' 様') : '';
    if (r.role === 'team' || r.role === 'teamdom') return { ic: '👤', cls: 'team', t: '自社：' + (r.person || a), s: r.person || a, ext: false, a };
    if (r.role === 'contact') return { ic: k3.ic, cls: k3.cls, t: kind + '：' + r.company + (per ? ' ' + per : ''), s: r.company + (per ? ' ' + per : ''), ext: true, a };
    if (r.role === 'domain') return { ic: k3.ic, cls: k3.cls, t: kind + '：' + r.company + 'の方', s: r.company + 'の方', ext: true, a };
    return { ic: '❓', cls: 'none', t: a, s: a, ext: true, a };
  }
  const chipHtml = (p, cls) => '<span class="omc-wc omc-fc is-' + p.cls + (cls ? ' ' + cls : '') + '" title="' + esc(p.a || '') + '">' + (p.ic ? p.ic + ' ' : '') + esc(p.t) + '</span>';
  const FLOW_MAX = 4;
  function chipsHtml(list, key) {
    if (!list.length) return '';
    const head = list.slice(0, FLOW_MAX).map(p => chipHtml(p)).join(''), rest = list.slice(FLOW_MAX);
    return head + (rest.length ? '<details class="omc-fmore"><summary>ほか ' + rest.length + ' 人</summary>' + rest.map(p => chipHtml(p)).join('') + '</details>' : '');
  }
  // fromP＝差出人の札、ml.to／ml.cc＝宛先（案件のアドレスは除く）
  function flowParts(ml, target) {
    const to = (ml.to || []).filter(x => x && !isCaseAddr(x)).map(x => partyOf(x, target));
    const cc = (ml.cc || []).filter(x => x && !isCaseAddr(x)).map(x => partyOf(x, target));
    return { to, cc };
  }
  // 🙋｜🤝 チャットを「お客様｜代理店（サブコン）」に分ける（2026-12・ユーザーの選択「PC は左右 2 列」）
  // メール 1 通の側：差出人・宛先・CC のうち社外の人（自社・受け取り用ドメインは除く）を、マスターでお客様／サブコンに分ける。
  // 両方いれば両方の側（混在）、だれも分からなければ未分類（[]）。社内の書き込みはどの側にも出す（'note'）
  let SIDE_C = new Map();   // 描くたびに作り直す（マスター・信頼の変更を拾う）
  function sidesOf(m) {
    if (!m || (m.kind !== 'mail' && m.kind !== 'sent')) return ['note'];
    if (m.id && SIDE_C.has(m.id)) return SIDE_C.get(m.id);
    const r = sidesOf0(m); if (m.id) SIDE_C.set(m.id, r); return r;
  }
  function sidesOf0(m) {
    const ml = m.mail || {}, d = domain(), set = [];
    const add = f => { if (SIDES.includes(f) && !set.includes(f)) set.push(f); };
    const ours = a => { a = String(a || '').toLowerCase(); return !a || isCaseAddr(a) || (!!d && (a.endsWith('@' + d) || a.endsWith('.' + d))); };
    if (m.kind === 'mail' && !ours(ml.from)) {
      const w = whoOf(m, S.box, S.target);
      if (w.role === 'contact' || w.role === 'domain') add(K3(w.field).cls);
    }
    (ml.to || []).concat(ml.cc || []).forEach(a => { if (ours(a)) return; const p = partyOf(a, S.target); if (p.ext && SIDES.includes(p.cls)) add(p.cls); });
    return set.sort();   // ['cust'] ／ ['agent'] ／ ['sv'] ／ ['agent','cust']（混在）… ／ []（未分類）
  }
  window.opsMailSidesOf = (m, target) => { const t0 = S.target; if (target) S.target = target; try { return sidesOf0(m); } finally { S.target = t0; } };
  const SIDE_LBL = { cust: '🙋 お客様', agent: '🌏 代理店', sv: '🚚 サブコン', none: '❓ 未分類' };
  const VIEW_KEY = 'omcView_v1';
  // 1 列（一覧 → 全文）にする狭い画面か
  function onePane() { return !!(window.matchMedia && matchMedia('(max-width: 759px)').matches); }
  function viewNow() {
    let v = S.view; if (!v) { try { v = localStorage.getItem(VIEW_KEY) || ''; } catch (e) { v = ''; } }
    if (!['all', 'cust', 'agent', 'sv', 'none'].includes(v)) v = 'all';   // 「左右に並べる」（split）は一覧と読む欄の形に置き換えた（2026-12・案B）
    return v;
  }
  function setView(v) { S.view = v; S.det = false; try { localStorage.setItem(VIEW_KEY, v); } catch (e) { /* 何もしない */ } render(true); }
  const hasSide = side => S.list.some(m => (m.kind === 'mail' || m.kind === 'sent') && sidesOf(m).includes(side));
  const inSide = (m, side) => { const sd = sidesOf(m); return sd[0] === 'note' || (side === 'none' ? !sd.length : sd.includes(side)); };
  function sidesBarHtml(newOf) {
    const mails = S.list.filter(m => m.kind === 'mail' || m.kind === 'sent');
    if (!SIDES.some(hasSide)) return '';   // マスターでだれか分かるメールが 1 通も無いうちは出さない
    const cnt = side => mails.filter(m => side === 'all' || (side === 'none' ? !sidesOf(m).length : sidesOf(m).includes(side)));
    const v = viewNow();
    const b = (val, lbl, list) => { const nn = list ? list.filter(newOf).length : 0;
      // 新着は数字だけの赤い丸（2026-12・Design 62）
      return '<button type="button" class="omc-side' + (v === val ? ' is-on' : '') + '" aria-pressed="' + (v === val) + '" data-omc="view" data-v="' + val + '" title="' + (SIDE_LBL[val] || 'すべて') + '">' + lbl +
        (list ? ' <small>' + list.length + '</small>' : '') + (nn ? '<span class="omc-side-new" title="新着 ' + nn + ' 通" aria-label="新着 ' + nn + ' 通">' + nn + '</span>' : '') + '</button>'; };
    const un = cnt('none');
    // お客様はいつも、代理店・サブコンはそのメールがあるときだけ
    return b('all', 'すべて', cnt('all')) + b('cust', SIDE_LBL.cust, cnt('cust')) + SIDES.slice(1).filter(hasSide).map(sd => b(sd, SIDE_LBL[sd], cnt(sd))).join('') + (un.length ? b('none', '❓', un) : '');
  }
  function dirOf(fromExt, to, cc) {
    const all = to.concat(cc), anyTeam = all.some(p => !p.ext), anyExt = all.some(p => p.ext);
    if (!fromExt) return anyExt ? { ic: '📤', t: '自社から', cls: 'out' } : { ic: '🏠', t: '社内', cls: 'in-house' };
    return anyTeam ? { ic: '📥', t: '社外から', cls: 'in' } : { ic: '🔁', t: '社外どうし', cls: 'between' };
  }
  // 宛先の行（2026-12・Design 62）：「🙋 お客様：X社 → tanaka@… ・ CC 案件アドレス」の 1 行。社外どうしは札の前に 🔁 だけ
  function flowHtml(fromP, ml, target) {
    const { to, cc } = flowParts(ml, target), d = dirOf(fromP.ext, to, cc);
    const toCase = (ml.to || []).concat(ml.cc || []).some(isCaseAddr);
    return '<div class="omc-flow"><span class="omc-dir is-' + d.cls + '" title="' + d.t + '">' + d.ic + '<span class="omc-dir-t"> ' + d.t + '</span></span>' + chipHtml(fromP, 'is-from') +
      (to.length || cc.length ? '<span class="omc-arrow" aria-label="から">→</span>' + (to.length ? chipsHtml(to) : '') : '') +
      (cc.length ? '<span class="omc-flow-cc"><small>CC</small>' + chipsHtml(cc) + '</span>' : '') +
      (toCase ? '<span class="omc-flow-case">・ CC 案件アドレス</span>' : '') + '</div>';
  }
  // 短い 1 行（見積の申し送り・ダッシュボードのカード）：「🙋 X社 山田様 → 👤 田中 ほか 2 人」
  window.opsMailFlowShort = function (ml, target, fromText) {
    ml = ml || {};
    let fp;
    if (fromText) fp = { ic: '📤', t: '自社：' + fromText, ext: false };
    else { const r = partyOf(ml.from, target, ml.name); fp = r.cls === 'none' && ml.name ? Object.assign(r, { t: ml.name }) : r; }
    const all = (ml.to || []).concat(ml.cc || []).filter(x => x && !isCaseAddr(x)).map(x => partyOf(x, target));
    const first = all.find(p => p.ext !== fp.ext) || all[0];
    return fp.ic + ' ' + (fp.t || fp.s) + (first ? ' → ' + first.ic + ' ' + first.s + (all.length > 1 ? ' ほか ' + (all.length - 1) + ' 人' : '') : '');
  };
  // 差出人の行（名前・<アドレス>・送信元の確認の札・日時）と宛先の行。.omc-wl にまとめる
  function whoLineHtml(w, ml, target, m) {
    const who = ml.name ? '<b class="omc-who-n">' + esc(ml.name) + '</b> <span class="omc-addr-s">&lt;' + esc(ml.from) + '&gt;</span>' : '<b class="omc-who-n">' + esc(ml.from || '（差出人不明）') + '</b>';
    const auth = !(ml.auth && typeof ml.auth === 'object') || !window.OpsSender ? ''
      : w.auth === 'ok' ? '<span class="omc-auth is-ok" title="送り主のサーバーの確認（SPF・DKIM・DMARC）に合格">✓ 送信元 OK</span>'
      : w.auth === 'ng' ? '<span class="omc-auth is-ng" title="送り主のサーバーの確認（SPF・DKIM・DMARC）に失敗">⛔ 送信元の確認に失敗</span>'
      : '<span class="omc-auth is-unk" title="送り主のサーバーの確認の結果がありません">⚠ 送信元を確かめられません</span>';
    // 🏷 チームで付けたラベル（ops-labels.js・マスターとは別・画面の表示だけ）
    const lbl = window.OpsLabels && ml.from ? window.OpsLabels.chipsHtml(ml.from) + window.OpsLabels.btnHtml(ml.from) : '';
    const head = '<div class="omc-m-h"><span class="omc-who">' + who + '</span>' + lbl + auth + '<time class="omc-time">' + esc(dt(ml.date || (m && m.created_at))) + '</time></div>';
    if (!window.OpsSender) return '<div class="omc-wl">' + head + '</div>';
    const lb = window.OpsSender.label(w);
    // 丸い印に種類（お客様・代理店…）を出すので、宛先の行の差出人の札は「会社 名前 様」だけにする（立場・指定は残す）
    const ak = lb.cls === 'team' ? 'team' : lb.cls === 'thread' ? 'thread' : AV[lb.cls] ? lb.cls : 'none';
    const ci = lb.t.indexOf('：'), kind = ci >= 0 ? lb.t.slice(0, ci) : '', st = kind.indexOf('・') >= 0 ? kind.slice(kind.indexOf('・') + 1) + ' ・ ' : '';
    const fromP = { ic: '', cls: lb.cls + ' is-plain', t: ci >= 0 ? st + lb.t.slice(ci + 1) : lb.t, a: ml.from || '', ext: !(w.role === 'team' || w.role === 'teamdom') };
    return '<div class="omc-wl has-av">' + avHtml(ak, lb.t) + head + flowHtml(fromP, ml, target || S.target) + '</div>';
  }
  // 🎭 この案件での役（2026-12・ops_mailboxes.roles＝{ アドレス か '@ドメイン': 'customer'|'agent'|'sv'（お客様は 'customer:shipper' のように立場も） }）
  //   案件ごとにお客様・サブコンと役が変わる会社のため。札・AI の自動書き込み・「お客様と業者が混ざる」警告がこの役を使う
  const ROLE_T = { customer: '🙋 お客様', agent: '🌏 代理店', sv: '🚚 サブコン' };
  function canRole(w, m) { return !!(window.OpsSender && S.box && S.box.roles !== undefined && !teamMail(m) && (w.role === 'contact' || w.role === 'domain' || w.role === 'thread')); }
  function roleFormHtml(m, w) {
    const ml = m.mail || {}, em = String(ml.from || '').toLowerCase(), d = window.OpsSender.domOf(em), free = !d || window.OpsSender.FREE.has(d);
    const cur = w.roleBy === 'manual' ? String((S.box.roles || {})[w.roleKey] || '') : '', curF = cur.split(':')[0];
    const sc = S.roleScope || (w.roleKey && w.roleKey.charAt(0) === '@' ? 'dom' : 'addr');
    const btn = (f) => '<button type="button" class="opm-btn' + (f === curF ? ' is-on' : '') + '" data-omc="roleset" data-id="' + esc(m.id) + '" data-f="' + f + '"' + (f === curF ? ' aria-pressed="true"' : '') + '>' + ROLE_T[f] + '</button>';
    return '<div class="omc-reg omc-role" role="group" aria-label="この案件での役"><b>🎭 ' + esc(w.company || ml.name || ml.from || '') + ' は、この案件では…</b>' +
      '<span class="omc-role-b">' + btn('customer') + btn('agent') + btn('sv') + '</span>' +
      // お客様の中の立場（シッパー・コンサイニーなど）。選ぶとお客様として保存
      '<span class="omc-role-st"><small>お客様のときの立場：</small>' + Object.keys(window.OpsSender.STANCE).map(k => { const on = cur === 'customer:' + k; return '<button type="button" class="opm-link' + (on ? ' is-on' : '') + '" data-omc="roleset" data-id="' + esc(m.id) + '" data-f="customer:' + k + '"' + (on ? ' aria-pressed="true"' : '') + '>' + esc(window.OpsSender.STANCE[k]) + '</button>'; }).join('') + '</span>' +
      (free ? '' : '<span class="omc-reg-r"><label><input type="radio" name="omcRoleSc" value="addr"' + (sc === 'addr' ? ' checked' : '') + '> このアドレスだけ</label>' +
        '<label><input type="radio" name="omcRoleSc" value="dom"' + (sc === 'dom' ? ' checked' : '') + '> @' + esc(d) + ' の人みんな</label></span>') +
      '<span class="omc-reg-acts">' + (cur ? '<button type="button" class="opm-link" data-omc="roleset" data-id="' + esc(m.id) + '" data-f="">自動に戻す</button>' : '') +
      '<button type="button" class="opm-link" data-omc="rolex">閉じる</button></span>' +
      '<small>この案件だけの設定です（ほかの案件・マスターは変わりません）。札・AI の自動書き込み・「お客様と業者が混ざる」警告がこの役を使います。' +
      (w.roleBy === 'case' ? '<br>いまは、案件の明細の名前から「' + esc(ROLE_T[w.field] || '') + '」と自動で決めています。' : '') +
      (w.stanceBy === 'si' ? '<br>立場は、AI で読んだ SI の名前から「' + esc(window.OpsSender.STANCE[w.stance] || '') + '」と目安を付けています。' : w.stanceBy === 'dir' ? '<br>立場は、輸出入の向きから「' + esc(window.OpsSender.STANCE[w.stance] || '') + '」と目安を付けています。' : '') + '</small></div>';
  }
  async function roleSet(id, f) {
    const c = client(), m = S.list.find(x => x.id === id); if (!c || !S.box || !m) return;
    const ml = m.mail || {}, em = String(ml.from || '').toLowerCase(), d = window.OpsSender ? window.OpsSender.domOf(em) : '';
    const free = !d || (window.OpsSender && window.OpsSender.FREE.has(d));
    const r = document.querySelector('#omcModal input[name="omcRoleSc"]:checked'), sc = !free && r && r.value === 'dom' ? 'dom' : 'addr';
    const roles = Object.assign({}, S.box.roles || {});
    delete roles[em]; if (d) delete roles['@' + d];
    if (f) roles[sc === 'dom' ? '@' + d : em] = f;
    const { data, error } = await boxQ(cols => c.from('ops_mailboxes').update({ roles }).eq('token', S.box.token).select(cols));
    if (error) { toast('変更できませんでした：' + (error.message || error.code), 'error'); return; }
    if (Array.isArray(data) && !data.length) { toast('変更できませんでした（権限がありません）', 'error'); return; }
    S.box = Object.assign({}, S.box, { roles }); S.role = '';
    const stn = f && f.split(':')[1] && window.OpsSender ? window.OpsSender.STANCE[f.split(':')[1]] : '';
    toast(f ? 'この案件では「' + (ROLE_T[f.split(':')[0]] || f) + (stn ? '・' + stn : '') + '」にしました' : '役を自動に戻しました', 'success');
    render();
  }
  // 描き直しても、入力中の新しい会社名・名前を消さない
  function keepRegName() { const c = $('omcRegCo'), n = $('omcRegN'); if (c) S.regCo = c.value; if (n) S.regName = n.value; }
  // 担当者として登録する（お客様・サブコンのマスターの「担当者」にメールを足す）
  // 見出しに基幹 REF#（2026-12・ユーザー依頼）。進行管理の表（ops-progress.js opsRefIds）から引く。引けないときは出さない
  function refHead(target) {
    const el = $('omcRef'); if (!el) return;
    const ids = typeof window.opsRefIds === 'function' ? window.opsRefIds(target) : null;
    el.innerHTML = !ids ? '' : ids.length ? ids.map(v => '<span class="o-reftag" title="基幹 REF#"><i>#</i>' + esc(v) + '</span>').join('')
      : '<span class="o-reftag is-empty" title="基幹 REF# はまだ入っていません">REF# 未入力</span>';
  }
  function regFormHtml(m, w) {
    const ml = m.mail || {}, parties = typeof window.opsCaseParties === 'function' ? (window.opsCaseParties(S.target) || {}) : {};
    const f = S.regField || ((parties.cust || []).length ? 'customer' : 'sv');
    const kindSel = '<label>種類 <select id="omcRegF"><option value="customer"' + (f === 'customer' ? ' selected' : '') + '>お客様</option><option value="agent"' + (f === 'agent' ? ' selected' : '') + '>代理店</option><option value="sv"' + (f === 'sv' ? ' selected' : '') + '>サブコン</option><option value="own"' + (f === 'own' ? ' selected' : '') + '>自社</option></select></label>';
    if (f === 'own') {   // 自社：会社のドメインごと（フリーメールはアドレスだけ）。チームの設定なので管理者だけが登録できる
      const em = String(ml.from || '').toLowerCase(), d = window.OpsSender ? window.OpsSender.domOf(em) : '', free = !d || (window.OpsSender && window.OpsSender.FREE.has(d));
      return '<div class="omc-reg" role="group" aria-label="自社として登録"><b>' + esc(ml.from || '') + ' を自社として登録</b>' + kindSel +
        (free ? '<p class="omc-reg-note">フリーメールのため、このアドレスだけを自社にします。</p>'
          : '<span class="omc-reg-r"><label><input type="radio" name="omcRegOwn" value="dom" checked> @' + esc(d) + ' の人はみんな自社</label>' +
            '<label><input type="radio" name="omcRegOwn" value="addr"> このアドレスだけ</label></span>') +
        '<span class="omc-reg-acts"><button type="button" class="opm-btn opm-btn-pri" data-omc="regsave" data-id="' + esc(m.id) + '">登録する</button>' +
        '<button type="button" class="opm-link" data-omc="regx">やめる</button></span>' +
        '<small>チーム全体の設定です（管理者だけが登録できます）。次から、このメールは「自社」と分かり、なりすましの注意も出なくなります。</small></div>';
    }
    const list = (typeof window.mdGetAll === 'function' ? window.mdGetAll(f) : []).map(x => x.value).filter(Boolean).sort((a, b) => a.localeCompare(b, 'ja'));
    const pre = f === 'customer' ? (parties.cust || [])[0] : (parties.sv || []).find(v => (f === 'agent') === !!(typeof window.statsIsAgent === 'function' && window.statsIsAgent(v))) || (parties.sv || [])[0];
    // 🏢 マスターに無い会社はその場で登録（承認制のメンバーは申請）＝mail-addr.js の maddrRegisterCompany（2026-12・ユーザー依頼）
    const canNew = typeof window.maddrRegisterCompany === 'function', nw = canNew && (S.regNew || !list.length);
    if (nw && S.regCo == null) S.regCo = typeof window.maddrGuessCompany === 'function' ? window.maddrGuessCompany(m.body || '', ml.from || '') : '';
    const coT = String(S.regCo || '').trim(), exists = nw && coT && typeof window.maddrIsMaster === 'function' && window.maddrIsMaster(f, coT);
    const req = nw && !exists && typeof window.maddrNeedsRequest === 'function' && window.maddrNeedsRequest();
    const opts = list.map(v => '<option value="' + esc(v) + '"' + (!nw && v === pre ? ' selected' : '') + '>' + esc(v) + '</option>').join('') +
      (canNew ? '<option value="__newco"' + (nw ? ' selected' : '') + '>＋ マスターに無い会社を登録…</option>' : '');
    return '<div class="omc-reg" role="group" aria-label="担当者として登録"><b>' + esc(ml.from || '') + ' を担当者として登録</b>' +
      kindSel +
      '<label>会社 <select id="omcRegC">' + (opts || '<option value="">（マスターに会社がありません）</option>') + '</select></label>' +
      (nw ? '<label class="omc-reg-co">新しい会社名 <input type="text" id="omcRegCo" maxlength="80" value="' + esc(S.regCo || '') + '" placeholder="例：Linklog Co., Ltd."></label>' +
        (exists ? '<small class="omc-reg-warn">「' + esc(coT) + '」はもう' + K3(f).kind + 'のマスターにあります。担当者として足します。</small>' : coT ? '<small class="omc-reg-draft">署名・ドメインから下書きしました（直せます）。</small>' : '') : '') +
      '<label>名前 <input type="text" id="omcRegN" maxlength="60" value="' + esc(S.regName != null ? S.regName : (ml.name || '')) + '"></label>' +
      '<span class="omc-reg-acts"><button type="button" class="opm-btn opm-btn-pri" data-omc="regsave" data-id="' + esc(m.id) + '"' + (list.length || nw ? '' : ' disabled') + '>' + (req ? '📨 申請する' : '登録する') + '</button>' +
      '<button type="button" class="opm-link" data-omc="regx">やめる</button></span>' +
      '<small>' + (req ? '申請すると、管理者が承認したときに会社がマスターに入り、この担当者も一緒に入ります。' : (nw && !exists ? K3(f).kind + 'のマスターに会社を登録し、担当者に入れます。' : '') + '次から、このアドレスのメールは「' + K3(f).kind + '：会社名 名前」と分かるようになります（マスターの担当者に入ります）。') + '</small></div>';
  }
  async function regSave(id) {
    const m = S.list.find(x => x.id === id); if (!m) return;
    if (($('omcRegF') || {}).value === 'own') return ownSave(m);
    const f = ($('omcRegF') || {}).value || 'customer', co = ($('omcRegC') || {}).value || '', nm = (($('omcRegN') || {}).value || '').trim();
    const em = String((m.mail || {}).from || '').trim().toLowerCase();
    if (co === '__newco' || (!co && $('omcRegCo'))) {   // マスターに無い会社：登録（承認制のメンバーは申請）して担当者も入れる
      const nc = (($('omcRegCo') || {}).value || '').replace(/\s+/g, ' ').trim();
      if (!nc) { toast('会社名を入れてください', 'warn'); const i = $('omcRegCo'); if (i) i.focus(); return; }
      if (!em) return;
      const r = await window.maddrRegisterCompany(f, nc, [{ email: em, name: nm }], '💬 案件のチャットから');
      if (!r) return;
      if (window.OpsSender) window.OpsSender.reset();
      S.reg = ''; S.regNew = false; S.regCo = null; S.regName = null;
      render();
      if (r !== 'requested' && typeof window.opsAiSync === 'function') Promise.resolve(window.opsAiSync()).then(() => render(), () => {});
      return;
    }
    if (!co || !em) return;
    const rec = (window.mdGetAll(f) || []).find(x => x.value === co);
    const details = JSON.parse(JSON.stringify((rec && rec.details) || {}));
    const cs = (typeof window.mdContactsOf === 'function' ? window.mdContactsOf(details) : (details.contacts || [])).slice();
    const hit = cs.find(c => String(c.email || '').toLowerCase() === em || (nm && !c.email && String(c.name || '').trim() === nm));
    if (hit) { hit.email = hit.email || em; if (!hit.name && nm) hit.name = nm; } else cs.push({ name: nm, phone: '', email: em, other: '' });
    details.contacts = cs; delete details.contact;
    const ok = await window.mdSave(f, co, details);
    if (!ok) return;
    if (rec) rec.details = details;
    if (window.OpsSender) window.OpsSender.reset();
    S.reg = ''; toast('担当者に登録しました：' + co + (nm ? ' ' + nm : ''), 'success');
    render();
    if (typeof window.opsAiSync === 'function') Promise.resolve(window.opsAiSync()).then(() => render(), () => {});
  }
  // ---- 自社のドメイン・アドレス（チームの設定 app_settings・key='own_mail'・value={domains:[], addrs:[]}）----
  // 読むのはチームのメンバー、書けるのは管理者だけ（docs/sql/app-settings.sql の決まり）。OpsSender が window.__opsOwnMail を見る
  // force＝true は必ず読む・数字はその ms 以内なら読まない（既定 10 分）。以前は 1 分ごとの新着確認のたびに
  // 自社・信頼・ラベル・会社名の 4 つを読み直していた（チームの設定はめったに変わらないため 10 分に・2026-12 通信量を減らす）
  let ownAt = 0;
  async function ownLoad(force) {
    const ttl = force === true ? 0 : (typeof force === 'number' ? force : 10 * 60 * 1000);
    const c = client(); if (!c || (ttl && Date.now() - ownAt < ttl)) return;
    ownAt = Date.now();
    try {
      const { data, error } = await c.from('app_settings').select('value').eq('key', 'own_mail').limit(1);
      if (error) return;
      const v = (data && data[0] && data[0].value) || {};
      window.__opsOwnMail = { domains: Array.isArray(v.domains) ? v.domains : [], addrs: Array.isArray(v.addrs) ? v.addrs : [] };
      if (window.OpsSender) window.OpsSender.reset();
    } catch (e) { /* 何もしない（自社の登録が無いだけ） */ }
    if (typeof window.maddrLoadTrust === 'function') await window.maddrLoadTrust();   // チーム全体の信頼（表が無ければ空）
    if (window.OpsLabels) window.OpsLabels.load();   // 🏷 差出人のラベル（待たない・読めたら 'opslabels' で描き直す）
    brandLoad();
  }
  // ---- 🏢 送るメールの会社名・署名と案内文・CC（チームの設定 app_settings key='mail_brand'・書けるのは管理者だけ）----
  // 決まりは関数 ops-mail-send の logic.ts（brandName／renderFooter／applyBrand）と同じ。画面は「どう見えるか」を先に見せるだけ
  const FOOT_DEFAULT = ['――――――――――', '{会社名}', '{名前}', '{会社アドレス}', '',
    '※このメールは{会社名}の案件連絡用アドレス（{送信元}）からお送りしています。ご返信は、このメールにそのまま返信してください。',
    '※担当者の会社のアドレス（{会社アドレス}）にも写し（CC）をお送りしています。'].join('\n');
  // 🌐 英語で送るときの既定（2026-12・関数 ops-mail-send の FOOT_DEFAULT_EN と同じ）
  const FOOT_DEFAULT_EN = ['――――――――――', '{会社名}', '{名前}', '{会社アドレス}', '',
    '* This email is sent from the project mailbox of {会社名} ({送信元}). To reply, simply reply to this email.',
    '* A copy (CC) is also sent to the company address of the person in charge ({会社アドレス}).'].join('\n');
  const cleanNm = n => String(n == null ? '' : n).replace(/[\r\n"<>\\]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const isAddr = a => /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(String(a || '')) && !/\.\./.test(String(a || '')) && String(a).length <= 254;
  function brandOf(v) { const o = v && typeof v === 'object' ? v : {}; return { company: cleanNm(o.company).slice(0, 40), sig: o.sig !== false, footer: String(o.footer == null ? '' : o.footer).slice(0, 1500), cc: o.cc !== false, companyEn: cleanNm(o.companyEn).slice(0, 60), footerEn: String(o.footerEn == null ? '' : o.footerEn).slice(0, 1500), archive: String(o.archive == null ? '' : o.archive).trim().toLowerCase().slice(0, 254) }; }
  function brandName(n, c, lang) { n = cleanNm(n); c = cleanNm(c); if (!c) return n; if (!n) return c; const sq = t => t.replace(/\s+/g, '').toLowerCase(); return sq(n).includes(sq(c)) ? n : cleanNm(lang === 'en' ? n + ' (' + c + ')' : n + '（' + c + '）'); }
  function renderFoot(tpl, v) {
    const map = { '会社名': v.company || '', '名前': v.name || '', '会社アドレス': v.ccAddr || '', '送信元': v.from || '' }, out = [];
    String(tpl || '').replace(/\r\n?/g, '\n').split('\n').forEach(line => { let empty = false; const t = line.replace(/\{(会社名|名前|会社アドレス|送信元)\}/g, (_m, k) => { if (!map[k]) empty = true; return map[k]; }); if (!empty) out.push(t); });
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500);
  }
  // 送る前に：相手に見える名前・自動で足す CC・本文の後ろの文
  // lang＝'en'：英語の会社名（無ければ日本語の会社名）・英語のひな形（無ければ英語の既定）
  // archive＝📥 送ったメールの写し（BCC・相手に見えない）を受け取るチームのアドレス（Outlook などのバックアップ・2026-12）
  function brandApply(snd, to, cc, lang, bcc) {
    const b0 = brandOf(window.__opsMailBrand), en = lang === 'en', d = domain(), from = snd.local + '@' + d;
    const b = en ? Object.assign({}, b0, { company: b0.companyEn || b0.company, footer: b0.footerEn }) : b0;
    const ca = String(snd.cc_addr || '').trim().toLowerCase(), caOk = isAddr(ca) && !(d && (ca.endsWith('@' + d) || ca.endsWith('.' + d)));
    const addCc = b.cc && caOk && !to.includes(ca) && !cc.includes(ca) ? ca : '';
    const ar = b0.archive, archive = isAddr(ar) && !(d && (ar.endsWith('@' + d) || ar.endsWith('.' + d))) && !to.includes(ar) && !cc.includes(ar) && !(bcc || []).includes(ar) ? ar : '';
    if (!b.company) return { name: cleanNm(snd.name), addCc, foot: '', archive };
    return { name: brandName(snd.name, b.company, lang), addCc, archive, foot: b.sig ? renderFoot(b.footer.trim() ? b.footer : (en ? FOOT_DEFAULT_EN : FOOT_DEFAULT), { company: b.company, name: cleanNm(snd.name), ccAddr: b.cc && caOk ? ca : '', from }) : '' };
  }
  window.opsMailBrandPreview = brandApply;
  async function brandLoad() {
    const c = client(); if (!c) return;
    try {
      const { data, error } = await c.from('app_settings').select('value').eq('key', 'mail_brand').limit(1);
      if (error) return;
      const v = (data && data[0] && data[0].value) || null, same = JSON.stringify(v) === JSON.stringify(window.__opsMailBrand || null);
      window.__opsMailBrand = v;
      if (S.comp && !same) renderComp(true);   // 変わっていなければ書く欄を描き直さない（1 分ごとの読み直しで、書いている途中の欄を触らない）
    } catch (e) { /* 何もしない（設定が無いだけ） */ }
  }
  function brandFormHtml() {
    const b = brandOf(window.__opsMailBrand);
    return '<div class="omc-sform omc-bform"><b>🏢 送るメールの会社名・署名（チーム共通）</b><small>受け取った人が「知らないアドレスからのメールだ」と不審に思わないように、会社名と案内を添えます。決められるのは管理者だけです。</small>' +
      '<label>会社名（相手に見える名前の後ろに付けます）<input type="text" id="omcBCo" maxlength="40" value="' + esc(b.company) + '" placeholder="例：株式会社JCT"></label>' +
      '<label class="omc-bchk"><input type="checkbox" id="omcBSig"' + (b.sig ? ' checked' : '') + '> 本文の後ろに署名と案内文を付ける</label>' +
      '<label>署名と案内文のひな形（空なら下の既定の文）<textarea id="omcBFoot" rows="7" maxlength="1500" placeholder="' + esc(FOOT_DEFAULT) + '">' + esc(b.footer) + '</textarea></label>' +
      '<small>差し込み：{会社名} {名前} {会社アドレス} {送信元}。値が空の差し込みがある行は、行ごと省きます。</small>' +
      '<details class="omc-ben"' + (b.companyEn || b.footerEn ? ' open' : '') + '><summary>🌐 英語で送るとき（書く欄で［English］を選んだとき）</summary>' +
      '<label>英語の会社名（空なら上の会社名）<input type="text" id="omcBCoEn" maxlength="60" value="' + esc(b.companyEn) + '" placeholder="例：JCT Co., Ltd."></label>' +
      '<label>英語の署名と案内文のひな形（空なら下の既定の英文）<textarea id="omcBFootEn" rows="7" maxlength="1500" placeholder="' + esc(FOOT_DEFAULT_EN) + '">' + esc(b.footerEn) + '</textarea></label></details>' +
      '<label class="omc-bchk"><input type="checkbox" id="omcBCc"' + (b.cc ? ' checked' : '') + '> 送った人の会社のアドレスを CC に入れる（各自が「送信用の名前」で決めたアドレス）</label>' +
      '<label>📥 送ったメールの写し（BCC）を送るアドレス（空なら送らない）<input type="email" id="omcBArc" maxlength="254" value="' + esc(b.archive) + '" placeholder="例：sales-backup@example.co.jp" autocomplete="off"></label>' +
      '<small>チームのバックアップ用（Outlook など）。アプリから送ったメールは全部、ここにも写しが届きます。BCC なので相手には見えません。届いたメールの写しは Cloudflare の設定（COPY_TO）で送ります。</small>' +
      '<div class="omc-comp-acts"><button type="button" class="opm-link" data-omc="bedit" data-v="0">やめる</button>' +
      '<button type="button" class="opm-btn opm-btn-pri" data-omc="bsave"' + (S.busy ? ' disabled' : '') + '>保存する</button></div></div>';
  }
  async function saveBrand() {
    const c = client(); if (!c || S.busy) return;
    const v = { company: cleanNm(($('omcBCo') || {}).value).slice(0, 40), sig: !!($('omcBSig') || {}).checked, footer: String(($('omcBFoot') || {}).value || '').slice(0, 1500), cc: !!($('omcBCc') || {}).checked,
      companyEn: cleanNm(($('omcBCoEn') || {}).value).slice(0, 60), footerEn: String(($('omcBFootEn') || {}).value || '').slice(0, 1500) };
    const arc = String(($('omcBArc') || {}).value || '').trim().toLowerCase();
    if (arc && (!isAddr(arc) || (domain() && (arc.endsWith('@' + domain()) || arc.endsWith('.' + domain()))))) { toast('写しを送るアドレスの形が正しくありません（案件用のドメインのアドレスは使えません）', 'error'); return; }
    if (arc) v.archive = arc;
    if (!v.companyEn) delete v.companyEn;
    if (!v.footerEn.trim()) delete v.footerEn;
    S.busy = true; renderComp(true);
    const { data, error } = await c.from('app_settings').upsert({ key: 'mail_brand', value: v }, { onConflict: 'key' }).select('key');
    S.busy = false;
    if (error || (Array.isArray(data) && !data.length)) {
      const denied = !!error && (error.code === '42501' || /row-level security|permission/i.test(error.message || '')) || (Array.isArray(data) && !data.length);
      toast(denied ? '会社名・署名は管理者だけが決められます。管理者に頼んでください' : '保存できませんでした：' + ((error && (error.message || error.code)) || ''), 'error');
    } else { window.__opsMailBrand = v; S.brandEdit = false; toast('送るメールの会社名・署名を保存しました', 'success'); }
    renderComp(true);
  }
  window.opsOwnMailLoad = ownLoad;
  async function ownSave(m) {
    const c = client(); if (!c) return;
    const em = String((m.mail || {}).from || '').trim().toLowerCase(); if (!em) return;
    const d = window.OpsSender ? window.OpsSender.domOf(em) : '', free = !d || (window.OpsSender && window.OpsSender.FREE.has(d));
    const pick = document.querySelector('input[name="omcRegOwn"]:checked');
    const byDom = !free && (!pick || pick.value === 'dom');
    await ownLoad(true);
    const cur = window.__opsOwnMail || { domains: [], addrs: [] };
    const v = { domains: cur.domains.slice(), addrs: cur.addrs.slice() };
    if (byDom) { if (!v.domains.includes(d)) v.domains.push(d); } else if (!v.addrs.includes(em)) v.addrs.push(em);
    const { data, error } = await c.from('app_settings').upsert({ key: 'own_mail', value: v }, { onConflict: 'key' }).select('key');
    if (error || (Array.isArray(data) && !data.length)) {
      const denied = !!error && (error.code === '42501' || /row-level security|permission/i.test(error.message || ''));
      toast(denied ? '自社の登録は管理者だけができます。管理者に頼んでください' : '登録できませんでした：' + ((error && (error.message || error.code)) || ''), 'error');
      return;
    }
    window.__opsOwnMail = v;
    if (window.OpsSender) window.OpsSender.reset();
    S.reg = ''; toast('自社として登録しました：' + (byDom ? '@' + d : em), 'success');
    render();
    if (typeof window.opsAiSync === 'function') Promise.resolve(window.opsAiSync()).then(() => render(), () => {});
  }

  function noteHtml(m) {
    const mine = m.created_by && m.created_by === me();
    if (window.OpsCall && window.OpsCall.parse(m.body)) return window.OpsCall.noteHtml(m, { mine, who: nameOf(m.created_by), when: dt(m.created_at) });   // 📞 電話メモ（js/quote/ops-call.js）
    return '<li class="omc-m is-note' + (mine ? ' is-mine' : '') + '" data-id="' + esc(m.id) + '"><div class="omc-m-h"><span class="omc-who"><b class="omc-who-n">💬 ' + esc(nameOf(m.created_by)) + '</b> <span class="omc-addr-s">（社内メモ・メールでは送られていません）</span></span>' +
      '<time class="omc-time">' + esc(dt(m.created_at)) + '</time>' +
      (mine ? '<button type="button" class="omc-del" data-omc="del" data-id="' + esc(m.id) + '" title="この書き込みを消す" aria-label="この書き込みを消す">✕</button>' : '') + '</div>' +
      '<div class="omc-body">' + linkify(m.body || '') + '</div></li>';
  }
  // ---- 📤 チャットからメールを送る（2026-12） ----
  const SEND_MAX_RCPT = 10;
  const fnSendUrl = () => String((window.CLOUD_CONFIG || {}).url || '').replace(/\/$/, '') + '/functions/v1/ops-mail-send';
  // 送れるのは、案件のアドレスがあって受け取っている（＝返事が戻ってくる）とき
  const canSend = () => !S.loading && !S.missing && !S.err && !!(S.box && S.box.active) && !!domain();
  const replySubj = t => { t = String(t || '').trim(); return !t ? '' : /^(re|ｒｅ)\s*[:：]/i.test(t) ? t : 'Re: ' + t; };
  const SEND_ERR = {
    auth: 'ログインし直してから送ってください。', no_sender: '先に「送信用の名前」を決めてください。', no_box: '案件のアドレスを発行して（止めていれば「また受け取る」にして）から送ってください。',
    bad_addr: '宛先の形が正しくありません', no_to: '宛先を入れてください。', too_many: '宛先・CC・BCC は合わせて ' + SEND_MAX_RCPT + ' 件までです。',
    own_domain: 'このアプリの受け取り用のアドレスには送れません。', no_subject: '件名を入れてください。', subject_long: '件名が長すぎます（200 文字まで）。',
    no_body: '本文を入れてください。', body_long: '本文が長すぎます（2 万文字まで）。',
    day_member: '今日（24 時間）あなたが送れる数を超えます。明日また送ってください。', day_team: 'チームで今日（24 時間）送れる数を超えます。明日また送ってください。',
    not_configured: 'メールを送る準備（管理者の設定：Resend の鍵）がまだです。', off: 'メールの送信は、いま止めています（管理者の設定）。',
    domain_unverified: '送信用ドメインの確認（Resend の設定）がまだ済んでいません。', provider_auth: '送信サービスの鍵が正しくありません（管理者の設定）。',
    att_bad: '添付の指定が正しくありません。付け直してください。', att_many: '添付は ' + 10 + ' 個までです。', att_type: 'この種類のファイル（.exe など）は送れません。',
    att_large: '添付は 1 つ 10MB までです。', att_total: '添付は合計 20MB までです。', att_missing: '付けたファイルが見つかりません（届いた添付は 7 日で消えます）。付け直してください', att_url: '添付の準備でエラーが起きました。しばらくしてから送ってください。',
    provider_limit: '送信サービスの上限に達しました。しばらくしてから送ってください。', provider_failed: '送信サービスで送れませんでした。しばらくしてから送ってください。', db: 'サーバーでエラーが起きました。',
  };
  // ---- ✉ Outlook で返信（2026-12・js/quote/ops-outlook.js）----
  const olPC = () => !!(window.OpsOutlook && window.OpsOutlook.isPC());
  // 自分のアドレス（ログイン・登録した会社のアドレス・この端末に控えた Outlook のアドレス）＝ CC から外す・Outlook から送った返信を見分ける
  function olMine() {
    const l = [me(), S.sender && typeof S.sender === 'object' ? S.sender.cc_addr : '', window.OpsOutlook ? window.OpsOutlook.addrLocal() : ''];
    return l.map(a => String(a || '').trim().toLowerCase()).filter(Boolean);
  }
  // 全員に返信したときの宛先＋CC の人数（上限で切らない）
  function olRcptN(ml) { const r = replyAllOf(ml, Object.assign(raCtx(), { max: 999 })); return r.to.length + r.cc.length; }
  const OL_EN = { '差出人': 'From', '送信日時': 'Sent', '宛先': 'To', 'CC': 'Cc', '件名': 'Subject' };
  // 📋 Outlook に貼る引用の全文（2026-12・ユーザーの選択「全文を自動でコピー」）
  //   Outlook の返信と同じ形：線＋見出し（差出人・送信日時・宛先・CC・件名）＋本文。返信元に前のやりとり（mail.quoted）が残っていればそれも。
  //   無ければ（チャットに同じものがあるため保存していない＝qdrop）、チャットの前のメール・送ったメールのうち、
  //   返信元と同じ会社の人だけがかかわるもの（関数 ops-mail-send の historyAll と同じ決まり）を新しい順に。
  //   文字はアプリの中で作るだけ（サーバーには送らない・通信なし）。戻り値 { html, text, n（入れたメールの数） }
  const OL_FREE = ['gmail.com', 'googlemail.com', 'yahoo.co.jp', 'yahoo.com', 'outlook.com', 'outlook.jp', 'hotmail.com', 'hotmail.co.jp', 'live.com', 'live.jp', 'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'qq.com', '163.com', '126.com', 'naver.com', 'docomo.ne.jp', 'ezweb.ne.jp', 'au.com', 'softbank.ne.jp', 'i.softbank.jp'];
  // 📜 長いラリー（2026-12・ユーザーの選択「新しい 5 通は全文・前は 1 行の要点」＝アプリの返信（関数 ops-mail-send の buildDigest）と同じ）
  //   返信元＋前の OL_FULL 通は全文、それより前は 1 通 1 行の要点（AI の要点 ai.sum、無ければ本文のはじめの 1 行）を古い順に OL_DIG 通まで。
  //   機密の印のあるメール・AI に読ませない設定のメールは要点に並べない。
  // 🎨 文字飾り（2026-12）：届いたメールは受け口が「返事の部分」の書式つきの版を表 ops_mail_html に置く。窓を開いたときに入れる数通だけ読み（olHtmlLoad）、
  //   あれば文字の代わりに使う（無い・古い・読めないときは今までどおり文字）。
  const OL_QMAX = 200000, OL_FULL = 5, OL_DIG = 40;
  const OL_DIG_NOTE = '※ メールが長くなりすぎないよう、ここから前のやりとりは 1 通 1 行の要点にしています。全文が必要なときはお知らせください。';
  const OL_DIG_NOTE_EN = '* To keep this email short, earlier messages are listed below as one-line summaries. Please let us know if you need the full text.';
  const OL_GREET = /(様|さま|御中|各位|殿)\s*[、,:：]?$|^(お世話に|いつも|お疲れ|おつかれ|ご連絡ありがとう|ありがとうございます|失礼いたします|dear\b|hi\b|hello\b|good (morning|afternoon|evening))/i;
  const OL_CONF = /(機密|社外秘|極秘|部外秘|取扱注意|confidential|strictly\s+private)/i;
  const OL_CONF_B = /[【\[［(（<〈]\s*(機密|社外秘|極秘|部外秘|取扱注意|confidential)\s*(情報)?\s*[】\]］)）>〉]/i;
  const olDigHidden = r => { const a = r.ai || {}, ml = r.mail || {}; return a.skip === 'confidential' || a.skip === 'off' || OL_CONF.test(String(ml.subject || '')) || OL_CONF_B.test(String(r.body || '')); };
  function olDigLine(r, en) {
    const a = r.ai || {}, ml = r.mail || {};
    let t = String((en ? a.sumEn : a.sum) || '').trim();
    if (!t) {
      const ls = String(r.body || '').replace(/\r\n?/g, '\n').split('\n').map(l => l.trim()).filter(l => l && !/^>/.test(l) && !/^[-―─=＿_]{2,}/.test(l));
      t = ls.find(l => !OL_GREET.test(l)) || ls[0] || '';
    }
    t = t.replace(/\s+/g, ' ');
    const mx = en ? 120 : 60; if (t.length > mx) t = t.slice(0, mx - 1) + '…';
    const nm = String(ml.name || '').replace(/[\r\n<>]+/g, ' ').trim() || String(ml.from || '').split('@')[0] || '';
    const who = r.kind === 'sent' ? (en ? '(us) ' : '自社 ') + nm : nm;
    const d = new Date(ml.date || r.created_at || ''), dd = isNaN(d.getTime()) ? '' : String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0');
    return (dd ? dd + ' ' : '') + who + (en ? ': ' + (t || '(no text)') : '：' + (t || '（本文なし）'));
  }
  // 引用に入れるメール：返信元（全文）と、前のやりとり（新しい順）
  function olRows(m) {
    const d = domain(), mine = olMine(), own = window.__opsOwnMail || {};
    const ownDom = (own.domains || []).map(x => String(x || '').toLowerCase()), ownAddr = (own.addrs || []).map(x => String(x || '').toLowerCase());
    const dom = a => (a.split('@')[1] || '');
    const isUs = a => !a || mine.includes(a) || ownAddr.includes(a) || /^c-[a-z0-9]{10}(\+[^@]*)?@/.test(a) || (!!d && (a.endsWith('@' + d) || a.endsWith('.' + d))) || ownDom.some(x => x && (dom(a) === x || dom(a).endsWith('.' + x)));
    const parties = r => { const ml = (r && r.mail) || {}; return (r.kind === 'mail' ? [ml.from] : []).concat(ml.to || [], ml.cc || []).map(a => String(a || '').trim().toLowerCase()).filter(a => a && !isUs(a)); };
    const pk = a => { const x = dom(a); return !x || OL_FREE.includes(x) ? a : '@' + x; };
    const ml0 = m.mail || {};
    let hist = [];
    if (!String(ml0.quoted || '').trim() && ml0.qdrop) {
      const keys = new Set(parties(m).map(pk)), t0 = Date.parse(m.created_at || '') || Infinity;
      if (keys.size) hist = S.list.filter(r => r && r.id !== m.id && (r.kind === 'mail' || r.kind === 'sent') && (Date.parse(r.created_at || '') || 0) < t0)
        .filter(r => { const ps = parties(r); return ps.length && ps.every(a => keys.has(pk(a))); })
        .sort((a, b) => (Date.parse(b.created_at || '') || 0) - (Date.parse(a.created_at || '') || 0));
    }
    return { full: [m].concat(hist.slice(0, OL_FULL)), older: hist.slice(OL_FULL) };
  }
  // 🎨 書式つきの版：id → html（'' ＝無い）。案件を移ると消す
  const OL_HTML = new Map();
  let olHtmlOff = false;   // 表がまだ無い（SQL 前）＝この画面では読まない
  async function olHtmlLoad(m) {
    const c = client(); if (!c || olHtmlOff || !m) return false;
    const ids = olRows(m).full.filter(r => r.kind === 'mail' && !OL_HTML.has(r.id)).map(r => r.id);
    if (!ids.length) return false;
    const { data, error } = await c.from('ops_mail_html').select('chat_id,html').in('chat_id', ids);
    if (error) { if (/ops_mail_html|42P01|PGRST205|schema cache/i.test(String(error.code || '') + ' ' + String(error.message || ''))) olHtmlOff = true; return false; }
    ids.forEach(id => OL_HTML.set(id, ''));
    (data || []).forEach(x => OL_HTML.set(x.chat_id, String(x.html || '')));
    if (OL_HTML.size > 300) OL_HTML.clear();
    return (data || []).length > 0;
  }
  function olQuote(m, lang) {
    if (!m) return null;
    const en = lang === 'en', ml0 = m.mail || {}, rr = olRows(m), rows = rr.full;
    const headOf = r => origHead(r).map(x => [en ? (OL_EN[x[0]] || x[0]) : x[0], x[1]]);
    const q0 = i => (i === 0 && String(ml0.quoted || '').trim() ? '\n\n' + String(ml0.quoted).trim() : '');
    const bodyOf = (r, i) => String(r.body || '').replace(/\s+$/, '') + (r.kind === 'sent' && r.mail && r.mail.foot ? '\n\n' + String(r.mail.foot) : '') + q0(i);
    const SAN = h => window.OpsMailEditor ? window.OpsMailEditor.sanitize(h).html : '';
    const T = [], H = [];
    let len = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], hd = headOf(r), b = bodyOf(r, i);
      if (i && len + b.length > OL_QMAX) break;
      len += b.length;
      T.push('', '________________________________', hd.map(x => x[0] + ': ' + x[1]).join('\n'), '', b);
      const sent = r.kind === 'sent' && r.mail && r.mail.html && SAN(r.mail.html);
      const got = r.kind === 'mail' && OL_HTML.get(r.id) && SAN(OL_HTML.get(r.id));
      H.push('<div><br></div><div style="border:none;border-top:solid #e1e1e1 1pt;padding:3pt 0 0 0">' + hd.map(x => '<div><b>' + esc(x[0]) + ':</b> ' + esc(x[1]) + '</div>').join('') + '</div><div><br></div>' +
        (sent ? sent + (r.mail.foot ? ED().textToHtml('\n' + r.mail.foot) : '') + (q0(i) ? ED().textToHtml(q0(i)) : '')
          : got ? got + (q0(i) ? ED().textToHtml(q0(i)) : '')
          : ED().textToHtml(b.slice(0, OL_QMAX))));
    }
    // 前のやりとりの要点（全文に入れきれなかったものも含める）
    const vis = rows.slice(H.length).concat(rr.older).filter(r => !olDigHidden(r));
    const dg = vis.slice(0, OL_DIG), more = vis.length - dg.length;
    let dn = 0;
    if (dg.length) {
      const L = dg.slice().reverse().map(r => olDigLine(r, en));
      const head = en ? '──── Earlier messages (summary, oldest first) ────' : '──── これより前のやりとり（要点・古い順）────';
      const mo = more > 0 ? [en ? '... and ' + more + ' more (earlier)' : '…ほか ' + more + ' 通（さらに前）'] : [];
      T.push('', head, en ? OL_DIG_NOTE_EN : OL_DIG_NOTE, ...mo, ...L);
      H.push('<div><br></div><div style="border:none;border-top:solid #e1e1e1 1pt;padding:3pt 0 0 0"><div><b>' + esc(head.replace(/─/g, '').trim()) + '</b></div><div style="color:#555555">' + esc(en ? OL_DIG_NOTE_EN : OL_DIG_NOTE) + '</div></div><div><br></div>' +   /* ui-ok: Outlook に貼る HTML（変数は効かない・Outlook と同じ灰色） */
        mo.map(x => '<div style="color:#555555">' + esc(x) + '</div>').join('') + L.map(x => '<div>' + esc(x) + '</div>').join(''));   /* ui-ok: Outlook に貼る HTML */
      dn = dg.length;
    }
    const body = H.join('');   // 文字の箱（フォント・大きさ）は OpsOutlook.wrapQuote が付ける（窓で選んだもの）
    const nFull = H.length - (dn ? 1 : 0);
    return { text: T.join('\r\n').replace(/\r?\n/g, '\r\n'), body, html: window.OpsOutlook && window.OpsOutlook.wrapQuote ? window.OpsOutlook.wrapQuote(body) : '<div style="font-family:\'Yu Gothic\',Meiryo,Calibri,Arial,sans-serif;font-size:11pt">' + body + '</div>', n: nFull, dig: dn + Math.max(0, more), fmt: rows.slice(0, nFull).filter(r => r.kind === 'mail' && OL_HTML.get(r.id)).length };
  }
  function olOpen(id, fromComp) {
    const O = window.OpsOutlook; if (!O || !canSend()) return;
    const caseAddr = addrOf(S.box); if (!caseAddr) return;
    const mine = olMine(), d = domain(), skip = a => { a = String(a || '').trim().toLowerCase(); return !a || mine.includes(a) || a === caseAddr || (!!d && (a.endsWith('@' + d) || a.endsWith('.' + d))); };
    const m = id ? S.list.find(x => x.id === id) : null, ml = (m && m.mail) || {};
    let to = [], cc = [], subject = '', lang = autoLang(m).lang, title = '✉ Outlook で新しいメール', appLabel = 'アプリで書く（予備）', onApp = () => startComp('');
    if (fromComp && S.comp) {
      const C = S.comp;
      to = addrsOf(C, 'to'); cc = addrsOf(C, 'cc'); subject = C.subject || ''; lang = C.lang || lang;
      title = '✉ Outlook で開く'; appLabel = ''; onApp = null;
    } else if (m) {
      const ra = replyAllOf(ml, Object.assign(raCtx(), { max: 999 }));
      to = ra.to; cc = ra.cc; subject = replySubj(ml.subject);
      title = cc.length ? '✉ Outlook で全員に返信' : '✉ Outlook で返信';
      appLabel = olPC() ? 'アプリで返信する（予備）' : 'アプリで返信する'; onApp = () => startComp(m.id, cc.length ? true : undefined);
    }
    to = to.filter(a => !skip(a)); cc = cc.filter(a => !skip(a) && !to.includes(a));
    const head = m && !fromComp ? origHead(m).filter(x => x[0] !== '宛先' && x[0] !== 'CC').map(x => [lang === 'en' ? (OL_EN[x[0]] || x[0]) : x[0], x[1]]) : [];
    const lines = m && !fromComp ? String(m.body || '').split(/\r?\n/).slice(0, 40).map(l => l.slice(0, 200))
      : fromComp && S.comp ? String(S.comp.body || '').split(/\r?\n/) : [];
    const lab = a => { const y = rcptKinds([a], []).list[0]; return y && y.t ? a + '（' + y.t + '）' : a; };
    const reId = fromComp ? (S.comp && S.comp.re) || '' : m ? m.id : '';
    const quote = m && !fromComp ? olQuote(m, lang) : null;
    // 🎨 文字飾りの版を読み、届いたら引用を作り直す（押したときにコピーするのは、その時点の中身）
    if (quote && !olHtmlOff) olHtmlLoad(m).then(got => { if (got) Object.assign(quote, olQuote(m, lang)); }, () => {});
    O.open({ title, to, cc: cc.map(a => ({ a, lab: lab(a), on: true })), subject, head, lines, quote, lang, caseAddr, needAddr: !(S.sender && typeof S.sender === 'object' && S.sender.cc_addr) && !O.addrLocal(), addr: '', appLabel, phone: !olPC() }, {
      onGo: () => { if (reId) { O.pendSet(S.target, reId, { at: Date.now(), subj: subject }); if (window.OpsReplying) window.OpsReplying.olPut(reId, subject); render(); } },
      onApp, onAddr: olSaveAddr,
    });
  }
  // 自分の Outlook（会社）のアドレスを登録：ops_mail_senders.cc_addr（送信用の名前がまだ無ければ、名前とアドレスも仮に決める）。だめならこの端末だけ
  async function olSaveAddr(v) {
    const c = client(), d = domain(), em = me().toLowerCase();
    if (d && (v.endsWith('@' + d) || v.endsWith('.' + d))) { toast('このアプリの受け取り用のアドレスは使えません。Outlook で使っている会社のアドレスを入れてください', 'error'); return false; }
    if (!c || !em || S.noCcCol || S.sender === 'missing' || S.sender === undefined) { toast('この端末に控えました：' + v, 'success'); return true; }
    if (S.sender && typeof S.sender === 'object') {
      const { error } = await c.from('ops_mail_senders').update({ cc_addr: v }).eq('email', em);
      if (!error) { S.sender.cc_addr = v; toast('Outlook のアドレスを登録しました：' + v, 'success'); }
      else toast('この端末にだけ控えました（登録できませんでした：' + (error.message || error.code) + '）', 'info');
      return true;
    }
    let g = (em.split('@')[0] || '').replace(/[^a-z0-9._-]/g, '').replace(/^[._-]+|[._-]+$/g, '').replace(/^c-/, '').slice(0, 24);
    if (g.length < 2) g = 'member' + g;
    for (const local of [g, g + '-' + Math.floor(10 + Math.random() * 89)]) {
      const row = { email: em, local, name: String(nameOf(em) || local).slice(0, 60), cc_addr: v };
      const { data, error } = await c.from('ops_mail_senders').upsert(row, { onConflict: 'email' }).select('email,local,name,cc_addr');
      if (!error) { S.sender = (data || [])[0] || row; toast('Outlook のアドレスを登録しました：' + v, 'success'); return true; }
      if (error.code !== '23505') break;
    }
    toast('この端末にだけ控えました：' + v, 'info');
    return true;
  }
  // ⏳ Outlook で返信中（この端末で［Outlook を開く］を押したメール）
  function olWaitHtml(m) {
    const O = window.OpsOutlook, p = O && O.pendOf(S.target, m.id); if (!p || doneOf(m)) return '';
    return '<div class="omc-olwait' + (O.late(p) ? ' is-late' : '') + '" role="note">⏳ Outlook で返信中（' + esc(dt(new Date(p.at).toISOString())) + ' に開きました）' +
      (O.late(p) ? '<span>まだ案件のアドレスに届いていません。送ったメールの CC に案件のアドレスが入っているか確かめてください。</span>' : '<span>送ったメールが案件のアドレスに届くと「✓ 対応した」になります。</span>') +
      '<button type="button" class="opm-link" data-omc="olundo" data-id="' + esc(m.id) + '" title="Outlook で返信するのをやめたときに。ほかのメンバーの画面の「Outlook で返信中」も消えます">やめた（札を外す）</button></div>';
  }
  // 自分（または自社）から同じ件名のメールが、開いたあとに案件のアドレスへ届いていたら ✓ 対応した にする
  const OL_BUSY = new Set();
  function olCheck() {
    const O = window.OpsOutlook; if (!O || !S.target || S.loading) return;
    const mine = olMine();
    O.pendList(S.target).forEach(p => {
      const m = S.list.find(x => x.id === p.id);
      if (!m) return;
      if (doneOf(m)) { O.pendSet(S.target, p.id, null); if (window.OpsReplying) window.OpsReplying.olDrop(p.id); return; }
      const key = O.subjKey(p.subj);
      const hit = S.list.find(x => x.kind === 'mail' && x.id !== p.id && new Date(x.created_at).getTime() >= p.at - 120e3 &&
        (mine.includes(String((x.mail || {}).from || '').toLowerCase()) || teamMail(x)) && O.subjKey((x.mail || {}).subject) === key);
      if (!hit || OL_BUSY.has(p.id) || typeof window.opsUrgentAck !== 'function') return;
      OL_BUSY.add(p.id);
      Promise.resolve(window.opsUrgentAck(p.id)).then(ok => { OL_BUSY.delete(p.id); if (ok) { O.pendSet(S.target, p.id, null); if (window.OpsReplying) window.OpsReplying.olDrop(p.id); render(); } }, () => OL_BUSY.delete(p.id));
    });
  }
  // 👥 宛先が多いメールを書いているとき（6 人以上）：アプリは 1 通 10 人まで・人数ぶんの通数になるので Outlook を勧める
  function olBandHtml(C) {
    const O = window.OpsOutlook; if (!O || !C) return '';
    const n = addrsOf(C, 'to').length + addrsOf(C, 'cc').length + addrsOf(C, 'bcc').length;
    if (n < O.MANY) return '';
    return '<div class="omc-olband" role="note">👥 宛先・CC が <b>' + n + ' 人</b>です。アプリで送ると ' + n + ' 通分になり、1 通 ' + SEND_MAX_RCPT + ' 人までです' + (n > SEND_MAX_RCPT ? '（このままでは送れません）' : '') + '。人数が多いときは Outlook が向いています。' +
      '<button type="button" class="opm-btn omc-ol" data-omc="olcomp">✉ Outlook で開く</button></div>';
  }
  // ↩↩ 全員に返信（Outlook と同じ）：差出人を宛先に、元の宛先・CC を CC に。案件のアドレス・自分たちの送信用アドレス（受け取り用ドメイン）・自分・
  // 自動で CC に入る自分の会社アドレスは外す。社内のほかの人は残す。宛先＋CC が上限を超えたら後ろを外す（cut＝外した人数）
  function replyAllOf(ml, x) {
    ml = ml || {}; x = x || {};
    const n = a => String(a || '').trim().toLowerCase(), d = n(x.domain), skip = new Set((x.self || []).map(n).filter(Boolean));
    const ours = a => !!d && (a.endsWith('@' + d) || a.endsWith('.' + d));
    const from = n(ml.from), to = from ? [from] : [], cc = [];
    [].concat(ml.to || [], ml.cc || []).map(n).forEach(a => { if (a && /@/.test(a) && a !== from && !ours(a) && !skip.has(a) && !cc.includes(a)) cc.push(a); });
    const room = Math.max(0, (x.max || SEND_MAX_RCPT) - to.length);
    return { to, cc: cc.slice(0, room), cut: Math.max(0, cc.length - room) };
  }
  function raCtx() { return { domain: domain(), self: olMine(), max: SEND_MAX_RCPT }; }
  window.opsReplyAll = replyAllOf;
  // 宛先・CC のひとりひとりが、お客様／サブコン／自社のだれか（js/quote/ops-sender.js）。お客様とサブコンが混ざると mix
  function rcptKinds(to, cc) {
    const all = [].concat(to || [], cc || []).map(a => String(a || '').trim().toLowerCase()).filter((a, i, l) => a && l.indexOf(a) === i);
    const list = all.map(a => {
      let r = { role: '' };
      try { if (window.OpsSender) r = window.OpsSender.whoIn({ from: a, name: '', known: false }, S.target); } catch (e) { r = { role: '' }; }
      const named = r.role === 'contact' || r.role === 'domain';
      const k = r.role === 'team' || r.role === 'teamdom' ? 'team' : named ? K3(r.field).cls : '';
      const t = k === 'team' ? '自社' : k ? K3(r.field).kind + '：' + r.company : '';
      return { a, k, t, company: r.company || '' };
    });
    const co = (...ks) => list.filter(y => ks.includes(y.k)).map(y => y.company).filter((c, i, l) => c && l.indexOf(c) === i);
    // vend＝相手側の業者（代理店＋サブコン）。お客様と業者が混ざると mix（代理店とサブコンが一緒なのは注意しない）
    const vend = co('agent', 'sv');
    return { list, cust: co('cust'), agent: co('agent'), sv: co('sv'), vend, mix: co('cust').length > 0 && vend.length > 0 };
  }
  const vendWord = rk => rk.agent.length && rk.sv.length ? '代理店・サブコン' : rk.agent.length ? '代理店' : 'サブコン';
  // 🔀 お客様と業者（代理店・サブコン）が混ざったやりとり（2026-12・ユーザーの選択「書く欄・確認・一覧の札」）
  //   メール 1 通の差出人・宛先・CC と、その中の引用（mail.quoted）に書かれたアドレスを見る。
  //   お客様側と業者側の両方がいれば { rk, inQuote（引用の中だけで混ざる）}、いなければ null。描くたびに作り直す（SIDE_C と同じ）
  const ADDR_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
  let MIX_C = new Map();
  function mixOf(m) {
    if (!m || (m.kind !== 'mail' && m.kind !== 'sent')) return null;
    if (m.id && MIX_C.has(m.id)) return MIX_C.get(m.id);
    const ml = m.mail || {};
    const head = (m.kind === 'mail' ? [ml.from] : []).concat(ml.to || [], ml.cc || []).filter(Boolean);
    const q = (String(ml.quoted || '').match(ADDR_RE) || []).slice(0, 60);
    const rkH = rcptKinds(head, []), rk = q.length ? rcptKinds(head, q) : rkH;
    const r = rk.mix ? { rk, inQuote: !rkH.mix } : null;
    if (m.id) MIX_C.set(m.id, r);
    return r;
  }
  window.opsMailMixOf = mixOf;
  const mixWho = rk => 'お客様（' + rk.cust.join('・') + '）と' + vendWord(rk) + '（' + rk.vend.join('・') + '）';
  const mixText = rk => 'お客様（' + rk.cust.join('・') + '）と' + vendWord(rk) + '（' + rk.vend.join('・') + '）が同じメールの宛先・CC に入っています';
  // 返信元（転送元）のメールが混ざったやりとりのときの赤い帯
  function threadMixHtml(C) {
    const om = (C.re || C.fw) ? S.list.find(x => x.id === (C.re || C.fw)) : null, mx = mixOf(om);
    if (!mx) return '';
    const inc = C.fw || C.quote;
    return '<div class="omc-mix is-thread" role="alert">🔀 ' + (C.fw ? '転送する' : '返信元の') + 'メール' + (mx.inQuote ? 'の引用の中' : '') + 'に、' + esc(mixWho(mx.rk)) + 'の両方が入っています。' +
      (inc ? (C.fw ? '転送すると、もう一方とのやりとりも相手に見えます。本文の中を確かめてください。' : '引用を付けると、もう一方とのやりとりや原価が相手に見えるおそれがあります。<button type="button" class="opm-link" data-omc="qoff">引用を外す</button>')
        : '引用は外しています。本文に書き写していないか確かめてください。') + '</div>';
  }
  function rcptHtml(C) { return olBandHtml(C) + rcptHtml0(C); }
  function rcptHtml0(C) {
    const rk = rcptKinds(addrsOf(C, 'to'), addrsOf(C, 'cc').concat(addrsOf(C, 'bcc')));
    const th = threadMixHtml(C);
    if (!rk.list.length) return th;
    let h = th + (rk.mix ? '<div class="omc-mix" role="alert">⚠ ' + esc(mixText(rk)) + '。原価や相手の名前が見えてしまわないか、宛先と CC を確かめてください。</div>' : '');
    const other = C.side === 'cust' ? 'vend' : C.side === 'sv' || C.side === 'agent' ? 'cust' : '';
    if (C.re && C.quote && !th && (rk.mix || (other && rk[other].length))) h += '<div class="omc-mix is-quote" role="alert">⚠ 引用にも返信元のメール（' + (C.side === 'sv' || C.side === 'agent' ? K3(C.side).kind : C.side === 'cust' ? 'お客様' : '相手') + 'とのやりとり）が入ります。別の側の人に見せてよいか確かめてください。<button type="button" class="opm-link" data-omc="qoff">引用を外す</button></div>';
    if (!rk.mix && other && rk[other].length) h += '<div class="omc-mix is-side" role="alert">⚠ ' + (C.side === 'cust' ? 'お客様' : K3(C.side).kind) + '側の' + (C.re ? 'メールへの返信' : '画面から書くメール') + 'ですが、宛先・CC に' + (other === 'vend' ? vendWord(rk) : 'お客様') + '（' + esc(rk[other].join('・')) + '）が入っています。送り先を確かめてください。</div>';
    return h;   // ひとりひとりの「お客様：X社」などは、宛先の札（chipPick）に出す
  }
  // 宛先の候補：このチャットに出てくる社外のアドレス（チームのメンバー・自分たちのドメインは除く）
  function addrCands() {
    const d = domain(), set = [];
    S.list.forEach(m => { const ml = m.mail || {}; [ml.from].concat(ml.to || [], ml.cc || []).forEach(a => { a = String(a || '').toLowerCase(); if (a && !(d && a.endsWith('@' + d)) && !set.includes(a)) set.push(a); }); });
    return set.slice(0, 50);
  }
  async function loadSender() {
    const c = client(), e = me(); S.sender = undefined; if (!c || !e) { S.sender = null; return; }
    try {
      let { data, error } = await c.from('ops_mail_senders').select('email,local,name,cc_addr').eq('email', e.toLowerCase()).limit(1);
      if (error && /cc_addr/.test(error.message || '')) { S.noCcCol = true; ({ data, error } = await c.from('ops_mail_senders').select('email,local,name').eq('email', e.toLowerCase()).limit(1)); }
      S.sender = isMissing(error) ? 'missing' : error ? null : ((data || [])[0] || null);
    } catch (x) { S.sender = null; }
  }
  // 🖼 PNG は後ろへ（2026-12・ユーザーの依頼）：署名のロゴ・アイコンの PNG が先に並んで、PDF・Excel などの書類が埋もれないように。
  //   並びだけを変える（元の番号 i はそのまま＝ダウンロード・転送で使う）。PNG どうし・書類どうしは元の順のまま
  const isPng = n => /\.png$/i.test(String(n || '').trim());
  const pngLast = (list, nameOf) => list.filter(x => !isPng(nameOf(x))).concat(list.filter(x => isPng(nameOf(x))));
  // 📎 メールの添付の一覧（届いたメール・チャットから送ったメール共通）
  function filesHtml(m) {
    const ml = m.mail || {}, fs = ml.files || [], sk = ml.skipped || [];
    if (!fs.some(f => f && !f.inl) && !sk.length) return '';   // 🖼 本文に貼られた画像（inl）は本文の所に出す
    const shown = new Set(attImgIdx(m)), docTag = i => window.OpsDocs ? window.OpsDocs.rowHtml(m, i, S.list) : '';   // 📌 書類の札（2026-12）   // 本文の下に絵で出した画像は、［🤖 AI で読む］を絵の下に出す
    const gnote = i => window.OpsDocs && window.OpsDocs.goneNote ? window.OpsDocs.goneNote(m, i) : '';   // 🚚 移し替え済みで消したファイル
    const li = ([f, i]) => fileGone(m, i)
      ? '<li class="is-gone">📎 ' + esc(f.n) + '<small>' + (gnote(i) ? esc(gnote(i)) : '保存期間（' + FILE_DAYS + ' 日）が過ぎたため消しました。' + (m.kind === 'sent' ? '' : '元のメールで確かめてください')) + '</small></li>'
      : '<li class="' + (f.enc ? 'is-enc' : '') + (isImgFile(f) && f.ocr && !shown.has(i) ? ' has-ocr' : '') + '"><button type="button" class="omc-f" data-omc="file" data-id="' + esc(m.id) + '" data-i="' + i + '">📎 ' + esc(f.n) + '</button><small>' + fmtSize(+f.s || 0) + '</small>' + docTag(i) +
        (isImgFile(f) && m.kind === 'mail' && !shown.has(i) ? ocrHtml(m, i, f) : '') +   // 🖼 添付の画像も［🤖 AI で読む］
        (f.enc ? '<span class="omc-f-lock" title="パスワードの付いた ZIP です（PPAP）。ダウンロードしてから、別のメールで届いたパスワードで開いてください。AI は中身を読めません。鍵付きの ZIP はウイルスの検査ができないため、心当たりが無ければ開かないでください。">🔒 鍵付き ZIP・AI は中身を読めません</span>' : '') + '</li>';
    const all = fs.map((f, i) => [f, i]).filter(x => !(x[0] && x[0].inl)), docs = all.filter(x => !isPng(x[0] && x[0].n)), pngs = all.filter(x => isPng(x[0] && x[0].n));
    // 🖼 PNG が 3 つ以上（返信を重ねたメールの署名のロゴなど）は「🖼 PNG 画像 N 個」にたたむ（押すと開く）
    const pngHtml = pngs.length >= 3
      ? '<li class="omc-png-fold"><details><summary>🖼 PNG 画像 ' + pngs.length + ' 個<small>署名のロゴなど・押すと開きます</small></summary><ul class="omc-files">' + pngs.map(li).join('') + '</ul></details></li>'
      : pngs.map(li).join('');
    return '<ul class="omc-files">' + docs.map(li).join('') + pngHtml +
      pngLast(sk, f => f && f.n).map(f => '<li class="is-skip">📎 ' + esc(f.n) + '<small>' + (f.why === 'large' ? '大きすぎて保存していません（10MB まで）' : f.why === 'many' ? '数が多いため保存していません' : '保存できませんでした') + '</small></li>').join('') + '</ul>';
  }
  function sentHtml(m) {
    const ml = m.mail || {}, rc = (ml.to || []).concat((ml.cc || []).map(x => 'CC ' + x));
    return '<li class="omc-m is-sent" data-id="' + esc(m.id) + '">' +
      '<div class="omc-subj' + (ml.subject ? '' : ' is-none') + '">' + (ml.subject ? esc(ml.subject) : '（件名なし）') + '</div>' +
      '<div class="omc-wl has-av">' + avHtml('sent', '自社から送ったメール') + '<div class="omc-m-h"><span class="omc-who"><b class="omc-who-n">' + esc(nameOf(m.created_by)) + '</b> <span class="omc-addr-s">が送信（' + esc(ml.name ? ml.name + ' <' + ml.from + '>' : (ml.from || '')) + '）</span></span>' +
      '<time class="omc-time">' + esc(dt(ml.date || m.created_at)) + '</time></div>' +
      (window.OpsSender ? flowHtml({ ic: '👤', cls: 'team', t: '自社：' + nameOf(m.created_by), a: ml.from || '', ext: false }, ml, S.target)
        : '<div class="omc-cc">宛先：' + esc(rc.join(', ')) + '</div>') + '</div>' +
      (ml.bcc && ml.bcc.length ? '<div class="omc-cc omc-bcc">BCC：' + esc(ml.bcc.join(', ')) + '</div>' : '') +
      (ml.archive ? '<div class="omc-cc omc-bcc omc-arc">📥 写し（BCC）：' + esc(ml.archive) + '</div>' : '') +
      '<div class="omc-acts is-empty"></div>' +
      (ml.html && window.OpsMailEditor ? '<div class="omc-body is-html">' + window.OpsMailEditor.sanitize(ml.html).html + '</div>' : '<div class="omc-body">' + linkify(m.body || '') + '</div>') +
      (ml.foot ? '<details class="omc-foot-pv"><summary>署名・案内文' + (ml.autoCc ? '（' + esc(ml.autoCc) + ' を自動で CC）' : '') + '</summary><pre>' + esc(ml.foot) + '</pre></details>' : '') +
      (ml.quoted ? '<details class="omc-foot-pv omc-q-sent"><summary>↩ 付けた前のメールの引用</summary><pre>' + esc(ml.quoted) + '</pre></details>' : '') + filesHtml(m) + '</li>';
  }
  function senderFormHtml() {
    const s = S.sender && S.sender !== 'missing' ? S.sender : null, d = domain();
    const guess = (me().split('@')[0] || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 20);
    return '<div class="omc-sform"><b>送信用の名前</b><small>相手には「名前 &lt;アドレス&gt;」と見えます。決めるのは 1 回だけです（あとで直せます）。</small>' +
      '<label>相手に見える名前<input type="text" id="omcSName" maxlength="60" value="' + esc(s ? s.name : '') + '" placeholder="例：山田（JCT）"></label>' +
      '<label>アドレス<span class="omc-sloc"><input type="text" id="omcSLocal" maxlength="31" value="' + esc(s ? s.local : guess) + '" placeholder="例：yamada" autocapitalize="off" spellcheck="false"><span>@' + esc(d) + '</span></span></label>' +
      '<small>アドレスは半角の英小文字・数字・「.」「-」「_」で 2〜31 文字（c- で始まる名前は使えません）。</small>' +
      (S.noCcCol ? '' : '<label>あなたの会社のメールアドレス（なくても可）<input type="email" id="omcSCc" maxlength="254" value="' + esc(s && s.cc_addr || '') + '" placeholder="例：yamada@jctyo.co.jp" autocapitalize="off" spellcheck="false"></label>' +
        '<small>送るメールの署名に書き、CC（写し）にも入れます。相手が「いつもの担当者からだ」と分かり、安心して受け取れます。</small>') +
      '<div class="omc-comp-acts">' + (s ? '<button type="button" class="opm-link" data-omc="sedit" data-v="0">やめる</button>' : '') +
      '<button type="button" class="opm-btn opm-btn-pri" data-omc="ssave"' + (S.busy ? ' disabled' : '') + '>この名前にする</button></div></div>';
  }
  // ---- 📎 送るメールの添付（2026-12） ----
  // パソコンのファイルは、保存領域 ops-mail の out/<案件>/<書くたびの id>/ に置く（送る前に置く・✕ で消す）。
  // 届いたメールの添付（7 日以内）は選ぶだけ（サーバーが送る場所へ写す）。上限は関数 ops-mail-send と同じ
  const ATT_MAX = 10, ATT_FILE = 10 * 1048576, ATT_TOTAL = 20 * 1048576;
  const ATT_BLOCK = ['exe', 'bat', 'cmd', 'com', 'scr', 'pif', 'msi', 'msp', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'ps1', 'psm1', 'jar', 'lnk', 'reg', 'hta', 'cpl', 'dll', 'sys', 'iso', 'img', 'vhd', 'apk', 'app', 'scf', 'inf'];
  const extOf = n => { const t = String(n || '').trim().toLowerCase(), i = t.lastIndexOf('.'); return i > 0 ? t.slice(i + 1) : ''; };
  const tdir = t => String(t || '').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 120) || 'x';
  function safeName(n) {
    const t = String(n == null ? '' : n).normalize('NFKC').replace(/[\\/]/g, '_');
    const dot = t.lastIndexOf('.');
    const ext = dot > 0 ? t.slice(dot + 1).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toLowerCase() : '';
    const base = (dot > 0 ? t.slice(0, dot) : t).replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'file';
    return ext ? base + '.' + ext : base;
  }
  const newDirId = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12));
  let ATT_SEQ = 0;
  const attLive = C => (C.atts || []).filter(a => a.st !== 'err');
  const attSum = C => attLive(C).reduce((t, a) => t + (+a.s || 0), 0);
  // 届いたメールの添付（まだ消えていないもの・新しい順）
  function receivedFiles() {
    const out = [];
    S.list.slice().reverse().forEach(m => {
      if (m.kind !== 'mail') return;
      const ml = m.mail || {};
      (ml.files || []).forEach((f, i) => { if (f && f.p && !fileGone(m, i)) out.push({ id: m.id, i, n: String(f.n || 'file'), s: +f.s || 0, who: ml.name || ml.from || '', at: ml.date || m.created_at, tag: docTagOf(m.id, i) }); });
    });
    // 📌 書類の札を付けたものを先に（札は［📎 書類］で付けたもの・2026-12）→ 残りは新しい順・🖼 PNG は後ろへ
    const tagged = out.filter(f => f.tag), rest = out.filter(f => !f.tag);
    return tagged.concat(pngLast(rest.slice(0, Math.max(0, 40 - tagged.length)), f => f.n));
  }
  // 書類の札（ops-docs.js）：押せない小さな札の HTML・無ければ ''
  function docTagOf(id, i) { return window.OpsDocs && typeof window.OpsDocs.tagHtml === 'function' ? window.OpsDocs.tagHtml(id, i, S.list) : ''; }
  function attErr(C, n, size) {
    if (ATT_BLOCK.includes(extOf(n))) return 'この種類のファイル（.' + extOf(n) + '）は送れません：' + n;
    if (size > ATT_FILE) return '1 つ 10MB までです：' + n + '（' + fmtSize(size) + '）';
    if (attLive(C).length >= ATT_MAX) return '添付は ' + ATT_MAX + ' 個までです';
    if (attSum(C) + size > ATT_TOTAL) return '添付は合計 20MB までです（' + n + ' を足すと ' + fmtSize(attSum(C) + size) + '）';
    return '';
  }
  async function attAdd(list) {
    const c = client(), C = S.comp; if (!c || !C) return;
    for (const f of Array.from(list || [])) {
      const e = attErr(C, f.name, f.size || 0); if (e) { toast(e, 'error'); continue; }
      const a = { key: 'a' + (++ATT_SEQ), k: 'up', n: String(f.name || 'file').slice(0, 200), s: f.size || 0, st: 'up', p: C.dir + '/' + (++C.seq) + '_' + safeName(f.name) };
      C.atts.push(a); renderComp(true);
      let error = null;
      try { ({ error } = await c.storage.from(BUCKET).upload(a.p, f, { contentType: f.type || 'application/octet-stream', upsert: false })); } catch (x) { error = x; }
      if (S.comp !== C || !C.atts.includes(a)) { if (!error) c.storage.from(BUCKET).remove([a.p]).catch(() => {}); continue; }   // 待つ間に外した・閉じた
      a.st = error ? 'err' : 'ok';
      if (error) a.msg = /row-level|policy|403|unauthorized/i.test(String(error.message || error.statusCode || error)) ? 'ファイルを置く準備（管理者の作業：docs/sql/ops-mail.sql の ⑨）がまだです' : 'うまく置けませんでした。✕ で外して付け直してください';
      renderComp(true);
    }
  }
  function attRemove(key) {
    const c = client(), C = S.comp; if (!C) return;
    const a = C.atts.find(x => x.key === key); if (!a) return;
    C.atts = C.atts.filter(x => x !== a);
    if (a.k === 'up' && a.st === 'ok' && c) c.storage.from(BUCKET).remove([a.p]).catch(() => {});
    renderComp(true);
  }
  function attToggleMail(id, i) {
    const C = S.comp; if (!C) return;
    const cur = C.atts.find(a => a.k === 'mail' && a.id === id && a.i === i);
    if (cur) { C.atts = C.atts.filter(a => a !== cur); renderComp(true); return; }
    const f = receivedFiles().find(x => x.id === id && x.i === i); if (!f) return;
    const e = attErr(C, f.n, f.s); if (e) { toast(e, 'error'); return; }
    C.atts.push({ key: 'a' + (++ATT_SEQ), k: 'mail', id, i, n: f.n, s: f.s, st: 'ok' });
    renderComp(true);
  }
  // 書くのをやめたとき：置いたファイルを消す（送ったあとは消さない＝送ったメールに付いている）
  function attDiscard(C) {
    const c = client(); if (!c || !C) return;
    const ps = (C.atts || []).filter(a => a.k === 'up' && a.st === 'ok').map(a => a.p);
    if (ps.length) c.storage.from(BUCKET).remove(ps).catch(() => {});
  }
  // 📎 添付（2026-12・Outlook に近づける）：道具の帯の先頭に［📎 添付 ▾］→ メニュー（このパソコンから／この案件に届いたファイル）、
  //   付けたファイルは件名の下に札（種類の色・名前・大きさ・✕）で並べる。本文の欄へ落としても付く
  const FT = [[/^pdf$/, 'PDF', '#d92d20'], [/^(xlsx?|xlsm|csv)$/, 'XLS', '#1d7a46'], [/^docx?$/, 'DOC', '#2b579a'], [/^pptx?$/, 'PPT', '#c4501b'],
    [/^(jpe?g|png|gif|heic|webp|bmp|tiff?)$/, 'IMG', '#7a5af8'], [/^(zip|lzh|7z|rar)$/, 'ZIP', '#667085'], [/^(eml|msg)$/, 'MAIL', '#0e7490']];
  function ftIcon(n) {
    const e = extOf(n), t = FT.find(x => x[0].test(e));
    const lab = t ? t[1] : (e ? e.toUpperCase().slice(0, 4) : 'FILE'), col = t ? t[2] : '#475467';
    return '<span class="omc-ft" style="background:' + col + '" aria-hidden="true">' + esc(lab) + '</span>';
  }
  function attBtnHtml(C) {
    return '<button type="button" class="omc-tb-b omc-att-btn' + (C.pick ? ' is-on' : '') + '" data-omc="attpick" aria-haspopup="true" aria-expanded="' + !!C.pick + '" title="ファイルを添付（Outlook の［ファイルを添付］と同じ）">📎 <span class="omc-att-btn-t">添付</span> ▾</button>';
  }
  function attMenuHtml(C) {
    if (!C.pick) return '';
    const rf = receivedFiles(), at = C.atts || [];
    let h = '<div class="omc-att-menu" role="menu" aria-label="ファイルを添付">' +
      '<button type="button" class="omc-att-mi" role="menuitem" data-omc="attpc">💻 <b>このパソコンから選ぶ…</b><small>いくつでも選べます</small></button>';
    h += '<div class="omc-att-mh">📨 この案件に届いたファイル' + (rf.length ? '（' + rf.length + '）' : '') + '</div>';
    if (!rf.length) h += '<p class="omc-att-none">まだありません（届いたメールの添付は ' + FILE_DAYS + ' 日間ここから選べます）</p>';
    else h += '<ul class="omc-att-pick">' + rf.map(f => {
      const on = at.some(a => a.k === 'mail' && a.id === f.id && a.i === f.i);
      return '<li><button type="button" class="omc-att-pi' + (on ? ' is-on' : '') + '" role="menuitemcheckbox" data-omc="attmail" data-id="' + esc(f.id) + '" data-i="' + f.i + '" aria-checked="' + on + '">' +
        '<span class="omc-att-ck" aria-hidden="true">' + (on ? '✓' : '') + '</span>' + ftIcon(f.n) + '<span class="omc-att-pn">' + (f.tag ? '<span class="omc-att-tag">' + f.tag + '</span>' : '') + '<b>' + esc(f.n) + '</b><small>' + fmtSize(f.s) + ' ・ ' + esc(dt(f.at)) + ' ' + esc(f.who) + '</small></span></button></li>';
    }).join('') + '</ul>';
    return h + '<div class="omc-att-mf">1 つ 10MB・合計 20MB・' + ATT_MAX + ' 個まで。本文の欄へファイルを落としても付けられます。</div></div>';
  }
  function attCardsHtml(C) {
    const at = C.atts || [];
    if (!at.length) return '';
    return '<div class="omc-att-row"><span class="omc-cf-l">添付</span><ul class="omc-att-list">' + at.map(a => '<li class="omc-att-card' + (a.st === 'err' ? ' is-err' : a.st === 'up' ? ' is-up' : '') + '" title="' + esc(a.n) + '">' +
      ftIcon(a.n) + '<span class="omc-att-pn">' + (a.k === 'mail' && docTagOf(a.id, a.i) ? '<span class="omc-att-tag">' + docTagOf(a.id, a.i) + '</span>' : '') + '<span class="omc-att-n">' + esc(a.n) + '</span><small>' + (a.st === 'up' ? '置いています…' : a.st === 'err' ? esc(a.msg || 'うまく付けられませんでした') : fmtSize(+a.s || 0) + (a.k === 'mail' ? ' ・ 届いた添付' : '')) + '</small></span>' +
      '<button type="button" class="omc-x omc-att-x" data-omc="attx" data-k="' + a.key + '" aria-label="' + esc(a.n) + ' を外す" title="外す">✕</button></li>').join('') +
      '</ul><span class="omc-att-sum">' + attLive(C).length + ' 個 ・ ' + fmtSize(attSum(C)) + ' ／ 20 MB</span></div>';
  }
  // ↩ 前のメールの引用（Outlook と同じ・2026-12）：中身はサーバー（ops-mail-send）がチャットの元のメールから作る。ここでは付けるかどうかだけ
  function quoteOptHtml(C) {
    return '<div class="omc-qopt"><label><input type="checkbox" id="omcQuote"' + (C.quote ? ' checked' : '') + '> 前のメールを引用する</label>' +
      (C.quote ? '<small class="omc-qopt-n">本文と署名の下に「&gt;」付きで付けます</small>' : '') + '</div>';
  }
  // 🌐 送る言葉（2026-12）：［日本語｜English］。英語にすると、署名・案内文・引用の見出し・前のやりとりの要点が英語になる
  //   はじめは自動：返信・転送は元のメール、新しいメールはこの案件でいちばん新しく届いたメール（同じ側があればその側）の言葉
  function langOptHtml(C) {
    const why = C.langWhy ? '<small class="omc-lang-n">' + (C.langAuto ? '自動：' : '') + esc(C.langWhy) + '</small>' : '';
    return '<div class="omc-lang" role="group" aria-label="送る言葉"><span class="omc-lang-l">🌐 署名・引用の言葉</span>' +
      '<span class="omc-lang-seg">' + [['ja', '日本語'], ['en', 'English']].map(x => '<button type="button" data-omc="lang" data-v="' + x[0] + '" class="' + (C.lang === x[0] ? 'is-on' : '') + '" aria-pressed="' + (C.lang === x[0]) + '">' + x[1] + '</button>').join('') + '</span>' +
      why + (C.lang === 'en' ? '<small class="omc-lang-n">本文はご自分で英語で書いてください（署名・案内文・引用の見出し・前のやりとりの要点を英語にします）</small>' : '') + '</div>';
  }
  // 文の言葉の見当：日本語の文字（かな・漢字）が 6 字以上 → 日本語、英字が 20 字以上 → 英語、どちらでもなければ分からない（''）
  function textLang(t) {
    t = String(t || '').split(/\n(?:-{2,}|_{2,}|―{2,}|>)/)[0].slice(0, 4000);
    const ja = (t.match(/[\u3040-\u30ff\u3400-\u9fff]/g) || []).length, en = (t.match(/[A-Za-z]/g) || []).length;
    return ja >= 6 ? 'ja' : en >= 20 ? 'en' : '';
  }
  window.opsMailTextLang = textLang;
  function autoLang(m, side) {
    const lk = x => textLang(String((x.mail || {}).subject || '') + '\n' + String(x.body || ''));
    if (m) { const l = lk(m); if (l) return { lang: l, why: l === 'en' ? '元のメールが英語のため' : '元のメールが日本語のため' }; }
    const got = S.list.filter(x => x.kind === 'mail').sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const pick = (side ? got.filter(x => sidesOf(x).includes(side)) : []).concat(got);
    for (const x of pick.slice(0, 5)) { const l = lk(x); if (l) return { lang: l, why: l === 'en' ? 'この案件に届いたメールが英語のため' : 'この案件に届いたメールが日本語のため' }; }
    return { lang: 'ja', why: '' };
  }
  // 元のメールの見出し（Outlook と同じ「差出人：／送信日時：／宛先：／CC：／件名：」）
  function origHead(m) {
    const ml = (m && m.mail) || {}, d = new Date(ml.date || (m && m.created_at));
    const when = isNaN(d) ? '' : d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    return [['差出人', (ml.name ? ml.name + ' ' : '') + '<' + (ml.from || '') + '>'], ['送信日時', when], ['宛先', (ml.to || []).join('; ')], ['CC', (ml.cc || []).join('; ')], ['件名', ml.subject || '']].filter(x => x[1]);
  }
  // 引用・転送で本文に入れる元のメール（書式つき・灰色の線の下）
  function origBlockHtml(m, title) {
    const ml = (m && m.mail) || {}, body = String((m && m.body) || '') + (String(ml.quoted || '').trim() ? '\n\n' + String(ml.quoted) : '');
    return '<div><br></div><div style="border-top:1px solid #e1e1e1;padding-top:4px">' + (title ? '<div>' + esc(title) + '</div>' : '') +
      origHead(m).map(x => '<div><b>' + x[0] + ':</b> ' + esc(x[1]) + '</div>').join('') + '</div><div><br></div>' +
      ED().textToHtml(body.slice(0, 20000));
  }
  // 引用の見本（Outlook と同じく、書く欄の下に灰色で）。［✎ 引用を本文に入れて直す］で本文へ移す
  function quoteViewHtml(C) {
    const m = S.list.find(x => x.id === C.re); if (!m) return '';
    const ml = m.mail || {};
    const more = String(ml.quoted || '').trim() ? '' : ml.qdrop ? '<small class="omc-qv-n">※ この下に、このチャットにある同じ会社の相手との前のやりとりも付きます（ほかの会社が入ったメールは付けません・5 通までは全文・それより前は 1 通 1 行の要点）。</small>' : '';
    return '<div class="omc-qv omc-q-pv"><div class="omc-qv-h"><span>―――― 元のメッセージ ――――</span>' +
      '<button type="button" class="opm-link" data-omc="qinline" title="引用を本文の中に移して、いらない所を消したり、間に書き込んだりできます">✎ 引用を本文に入れて直す</button></div>' +
      '<div class="omc-qv-m">' + origHead(m).map(x => '<div><b>' + x[0] + ':</b> ' + esc(x[1]) + '</div>').join('') + '</div>' +
      '<div class="omc-qv-b">' + linkify(String(m.body || '').slice(0, 3000)) + (String(ml.quoted || '').trim() ? '<div class="omc-qv-old">' + linkify(String(ml.quoted).slice(0, 2000)) + '</div>' : '') + '</div>' + more + '</div>';
  }
  // 👤 はじめて送る人の「送信用の名前」（2026-12・Design 62）：書く欄の上に 1 行。説明と会社のアドレスは「?」の中
  function senderLineHtml() {
    const d = domain(), guess = (me().split('@')[0] || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 20);
    return '<div class="omc-sline" role="group" aria-label="送信用の名前"><span class="omc-sline-t">👤 はじめに 1 回だけ：送信用の名前</span>' +
      '<input type="text" id="omcSName" maxlength="60" placeholder="相手に見える名前（例：山田（JCT））" aria-label="相手に見える名前">' +
      '<span class="omc-sloc"><input type="text" id="omcSLocal" maxlength="31" value="' + esc(guess) + '" placeholder="yamada" autocapitalize="off" spellcheck="false" aria-label="アドレス"><span>@' + esc(d) + '</span></span>' +
      '<button type="button" class="opm-btn opm-btn-pri" data-omc="ssave"' + (S.busy ? ' disabled' : '') + '>決める</button>' +
      '<details class="omc-sline-q"><summary title="説明" aria-label="説明">?</summary><div class="omc-sline-p"><small>相手には「名前 &lt;アドレス&gt;」と見えます。決めるのは 1 回だけです（あとで［変更］で直せます）。アドレスは半角の英小文字・数字・「.」「-」「_」で 2〜31 文字（c- で始まる名前は使えません）。</small>' +
      (S.noCcCol ? '' : '<label>あなたの会社のメールアドレス（なくても可）<input type="email" id="omcSCc" maxlength="254" placeholder="例：yamada@jctyo.co.jp" autocapitalize="off" spellcheck="false"></label><small>送るメールの署名に書き、CC（写し）にも入れます。相手が「いつもの担当者からだ」と分かり、安心して受け取れます。</small>') +
      '</div></details></div>';
  }
  const SIDE_COMP = { cust: '🙋 お客様側', agent: '🌏 代理店側', sv: '🚚 サブコン側' };
  function compHtml() {
    const C = S.comp, s = S.sender, d = domain();
    let h = '<div class="omc-comp-h"><b>' + (C.fw ? '➡ 転送を書く' : C.re ? (C.all ? '↩↩ 全員に返信を書く' : '↩ 返信を書く') : '✉ 新しいメールを書く') + '</b>' +
      (C.side ? '<span class="omc-comp-side is-' + C.side + '">' + SIDE_COMP[C.side] + '</span>' : '') +
      '<button type="button" class="opm-link omc-comp-max" data-omc="cmax" title="書く欄を大きくします（もう一度押すと戻ります）">' + (S.compMax ? '⤡ 戻す' : '⤢ 広げる') + '</button>' +
      '<button type="button" class="opm-link omc-comp-keep" data-omc="cdraft" title="書いた内容を残して閉じます。もう一度［↩ 返信］（または［✉ 新規］）を押すと続きから書けます">下書きを残して閉じる</button>' +
      '<button type="button" class="omc-x" data-omc="ccancel" aria-label="閉じる（書いた内容を捨てる）" title="閉じる（書いた内容を捨てる）">✕</button></div>';
    if (s === undefined) return h + '<p class="omc-empty">読み込み中…</p>';
    if (s === 'missing') return h + '<p class="omc-empty">サーバー側の準備（docs/sql/ops-mail.sql の ④）がまだです。管理者が実行すると送れます。</p>';
    if (s && S.senderEdit) return h + senderFormHtml();
    if (S.brandEdit) return h + brandFormHtml();
    const low = k => addrsOf(C, k).map(x => x.toLowerCase());
    let bp = null;
    if (!s) h += senderLineHtml();
    else {
      bp = brandApply(s, low('to'), low('cc'), C.lang, low('bcc')); const co = brandOf(window.__opsMailBrand).company;
      h += '<div class="omc-from">送信元：<b>' + esc(bp.name) + '</b> &lt;' + esc(s.local + '@' + d) + '&gt; <button type="button" class="opm-link" data-omc="sedit" data-v="1">変更</button>' +
        '<button type="button" class="opm-link" data-omc="bedit" data-v="1" title="相手に見える会社名・署名と案内文・CC（管理者が決める）">🏢 会社名・署名</button>' +
        (bp.addCc ? '<span class="omc-autocc">＋ CC：' + esc(bp.addCc) + '（自動）</span>' : '') +
        (bp.archive ? '<span class="omc-autocc omc-arc" title="チームのバックアップ（相手には見えません）">📥 写し（BCC）：' + esc(bp.archive) + '</span>' : '') +
        '<small>相手の返事は、この案件のアドレスに届いて、このチャットに並びます。</small>' +
        (!co ? '<small class="omc-brand-warn">⚠ 会社名がまだ決まっていません。受け取った人が不審に思わないように［🏢 会社名・署名］で決めてください（管理者）。</small>' : '') +
        (!s.cc_addr && !S.noCcCol ? '<small class="omc-brand-warn">💡 ［変更］で「あなたの会社のメールアドレス」を入れると、署名に書き、CC にも入れます。</small>' : '') +
        '</div>';
    }
    // 宛先・CC・BCC は札（Outlook と同じ・Enter や「,」「;」で 1 人ずつ札に）、件名は入力欄
    const E = ED(), bccOn = C.showBcc || addrsOf(C, 'bcc').length > 0;
    h += '<datalist id="omcAddrList">' + addrCands().map(a => '<option value="' + esc(a) + '">').join('') + '</datalist>';
    h += '<div class="omc-cfs">' + E.chipField('to', '宛先', addrSplit(C.to), C.toQ, chipPick) +
      E.chipField('cc', 'CC', addrSplit(C.cc), C.ccQ, chipPick, bccOn ? '' : '<button type="button" class="opm-link omc-bcc-b" data-omc="bcctog" title="ほかの宛先の人には見えない写し（BCC）を入れます">BCC</button>') +
      (bccOn ? E.chipField('bcc', 'BCC', addrSplit(C.bcc), C.bccQ, chipPick) : '') +
      '<div id="omcRcpt" class="omc-rcpt" aria-live="polite">' + rcptHtml(C) + '</div>' +
      '<label class="omc-cf"><span class="omc-cf-l">件名</span><input type="text" data-cf="subject" value="' + esc(C.subject) + '" maxlength="200"></label>' + attCardsHtml(C) + '</div>' +
      '<input type="file" id="omcAttIn" multiple hidden>' +
      '<div class="omc-cf is-body"><span class="omc-cf-l">本文</span>' + E.toolbarHtml(attBtnHtml(C)) + attMenuHtml(C) + E.editorHtml(C.html != null ? C.html : E.textToHtml(C.body)) + '</div>';
    if (s) h += langOptHtml(C);
    if (bp && bp.foot) h += '<div class="omc-foot-pv omc-sig-pv"><small>送るとき、本文の下にこの署名・案内文が付きます' + (C.lang === 'en' ? '（英語）' : '') + '</small><pre>' + esc(bp.foot) + '</pre></div>';
    if (C.re && C.quote) h += quoteViewHtml(C);
    if (C.re) h += quoteOptHtml(C);
    if (S.compErr) h += '<p class="omc-comp-err" role="alert">' + esc(S.compErr) + '</p>';
    h += '<div class="omc-comp-acts"><small>宛先・CC・BCC は合わせて ' + SEND_MAX_RCPT + ' 件まで。社外の人に届きます。<span class="omc-keys">Ctrl＋Enter で送信 ・ Ctrl＋S で下書き ・ Esc で閉じる（下書きは残ります）</span></small>' +
      '<button type="button" class="opm-btn" data-omc="cdraft" title="書いた内容を残して閉じます">下書き</button>' +
      '<button type="button" class="opm-btn opm-btn-pri" data-omc="csend"' + (S.busy || !s ? ' disabled' : '') + (!s ? ' title="先に上で送信用の名前を決めてください"' : '') + '>📤 送信</button></div>';
    return h;
  }
  let compKey = '';
  function renderComp(force) {
    const box = $('omcComp'); if (!box) return;
    if (!S.comp || !canSend()) { box.hidden = true; box.innerHTML = ''; compKey = ''; return; }
    const k = [S.comp.re || '', S.comp.fw || '', S.comp.showBcc ? 'b' : '', S.comp.n || 0, S.comp.quote ? 'q' : '', (S.comp.atts || []).map(a => a.key + a.st).join(','), S.comp.pick ? 1 : 0, S.sender === undefined ? 'u' : S.sender === null ? 'n' : S.sender === 'missing' ? 'm' : S.sender.local + S.sender.name + (S.sender.cc_addr || ''), S.senderEdit, S.brandEdit, JSON.stringify(window.__opsMailBrand || null), S.compErr, S.busy].join('|');
    if (!force && k === compKey) return;
    compKey = k; box.hidden = false;
    // 本文（書式つき）の欄は作り直さずにそのまま移す（書いている途中のカーソル・選んだ範囲・元に戻すの記録が消えないように）
    const old = box.querySelector('.omc-ed'), had = !!(old && old.contains(document.activeElement));
    // カーソルの場所は「どの文字の何文字目か」で控える（2026-12）。欄を一度外すと、覚えていた範囲（Range）は外した場所へ縮んでしまい、
    // 戻したあとにカーソルが本文の先頭（左上）へ飛んでいた（1 分ごとの裏の読み込み・添付の完了のたびに起きていた）
    let snap = null;
    if (old) { const sl = getSelection(); if (sl && sl.rangeCount) { const r = sl.getRangeAt(0); if (old.contains(r.startContainer) && old.contains(r.endContainer)) snap = [r.startContainer, r.startOffset, r.endContainer, r.endOffset]; } }
    const edTop = old ? old.scrollTop : 0;
    const ae = document.activeElement, fq = ae && box.contains(ae) && ae.dataset ? (ae.dataset.cfq ? '[data-cfq="' + ae.dataset.cfq + '"]' : ae.dataset.cf === 'subject' ? '[data-cf="subject"]' : '') : '';
    const fqSel = fq && ae && typeof ae.selectionStart === 'number' ? [ae.selectionStart, ae.selectionEnd] : null;
    box.innerHTML = compHtml();
    const nu = box.querySelector('.omc-ed');
    if (old && nu && old.dataset.n === String(S.comp.n || 0)) {
      nu.replaceWith(old); old.scrollTop = edTop;
      if (had) {
        try { old.focus({ preventScroll: true }); } catch (x) { old.focus(); }
        if (snap) { try { const r = document.createRange(); r.setStart(snap[0], snap[1]); r.setEnd(snap[2], snap[3]); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r); } catch (x) { ED().restoreSel(old); } }
        else ED().restoreSel(old);
        ED().saveSel(); old.scrollTop = edTop;
      }
    }
    else if (nu) nu.dataset.n = String(S.comp.n || 0);
    if (fq) { const f = box.querySelector(fq); if (f) { f.focus(); try { const at = fqSel && f.value === ae.value ? fqSel : [f.value.length, f.value.length]; f.setSelectionRange(at[0], at[1]); } catch (x) { /* 何もしない */ } } }
    box.classList.toggle('is-max', !!S.compMax);
  }
  // 書く欄の種類（下書きを続きから書くときの目印）：新規 n／返信 r:<id>／全員に返信 a:<id>／転送 f:<id>
  const compKind = (id, mode) => mode === 'fwd' ? 'f:' + id : id ? (mode ? 'a:' : 'r:') + id : 'n';
  const ckey = C => C.fw ? 'f:' + C.fw : C.re ? (C.all ? 'a:' : 'r:') + C.re : 'n';
  const fwdSubj = t => { t = String(t || '').trim(); return /^(fw|fwd|ｆｗ)\s*[:：]/i.test(t) ? t : 'FW: ' + t; };
  function compFocus(sel) { setTimeout(() => { const cp = $('omcComp'), f = cp && cp.querySelector(sel); if (!f) return; f.focus(); if (f.isContentEditable) { const r = document.createRange(); r.setStart(f, 0); r.collapse(true); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r); } }, 0); }
  async function startComp(reId, all, force) {
    const fwd = all === 'fwd', m = reId ? S.list.find(x => x.id === reId) : null, ml = (m && m.mail) || {};
    const kind = compKind(m ? m.id : '', fwd ? 'fwd' : all);
    // 同じメールの書く欄をもう開いていれば、そのまま続ける（書いたものを作り直さない）
    if (S.comp && ckey(S.comp) === kind) { S.det = true; render(true); compFocus('.omc-ed'); return; }
    if (m && !fwd && !force && !(await rplGuard(m.id))) return;   // ✍ ほかのメンバーが同じメールに返信中なら確かめる（2026-12）
    // 📝 別のメールの下書き（書いている途中・残したもの・この端末に残したもの）があるときは、黙って消さずに確かめる（2026-12）
    if (!force) {
      const sv0 = S.target ? draftsRead()[S.target] : null;
      const prev = S.comp && S.comp.dirty ? ckey(S.comp) : S.draft ? ckey(S.draft) : sv0 ? sv0.k : '';
      if (prev && prev !== kind) {
        const okk = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '書きかけの下書きがあります', lines: ['「' + draftLabel(prev, S.comp && S.comp.dirty ? S.comp.subject : S.draft ? S.draft.subject : sv0 && sv0.subject) + '」の下書きが残っています。', 'ここで新しく書き始めると、この下書きは消えます。残したいときは［やめる］を押して、一覧の上の「📝 下書き」から続きを書いてください。'], okLabel: '下書きを捨てて書く', danger: true }) : window.confirm('書きかけの下書きがあります。捨てて新しく書きますか？');
        if (!okk) return;
        clearTimeout(draftTimer);
        if (S.draft) { attDiscard(S.draft); S.draft = null; }
        draftDrop();
      }
    }
    if (S.comp) attDiscard(S.comp);
    // 📝 下書きを残して閉じたものがあれば、その続きから（同じメールへの返信・同じ新規のとき）
    if (S.draft) {
      const D = S.draft; S.draft = null;
      if (ckey(D) === kind || (force && !m && ckey(D) === 'n')) {
        S.comp = D; S.compErr = ''; S.senderEdit = false; S.origOpen = false;
        if (m) S.sel = m.id;
        S.det = true; render(true);
        compFocus('.omc-ed');
        return;
      }
      attDiscard(D); if (!force) toast('前の下書きは消しました', 'info');
    }
    const ra = m && all === true ? replyAllOf(ml, raCtx()) : null;
    if (ra && ra.cut) toast('宛先と CC は合わせて ' + SEND_MAX_RCPT + ' 件までのため、' + ra.cut + ' 人を外しました。必要なら入れ替えてください', 'info');
    const v0 = viewNow(), sd = m ? sidesOf(m) : (SIDES.includes(v0) ? [v0] : []);
    const n = (S.comp && S.comp.n || 0) + 1;
    S.comp = { to: fwd ? '' : ra ? ra.to.join(', ') : m ? String(ml.from || '') : '', cc: ra ? ra.cc.join(', ') : '', bcc: '', all: !!ra, quote: !!m && !fwd, side: sd.length === 1 && sd[0] !== 'note' ? sd[0] : '',
      subject: m ? (fwd ? fwdSubj(ml.subject) : replySubj(ml.subject)) : '', body: '', html: null, re: m && !fwd ? m.id : '', fw: m && fwd ? m.id : '', n,
      atts: [], seq: 0, pick: false, dir: 'out/' + tdir(S.target) + '/' + newDirId() };
    const C = S.comp;
    { const al = autoLang(m, C.side); C.lang = al.lang; C.langWhy = al.why; C.langAuto = true; }
    // ➡ 転送：元のメールの見出しと本文を本文に入れ、まだ残っている添付を最初から付ける
    if (fwd && m) {
      C.html = '<div><br></div>' + origBlockHtml(m, '-----Original Message-----');
      C.body = ED().htmlToText(C.html);
      const fs = receivedFiles().filter(f => f.id === m.id), skip = [];
      pngLast(fs.sort((a, b) => a.i - b.i), f => f.n).forEach(f => { const e = attErr(C, f.n, f.s); if (e) skip.push(f.n); else C.atts.push({ key: 'a' + (++ATT_SEQ), k: 'mail', id: f.id, i: f.i, n: f.n, s: f.s, st: 'ok' }); });
      if (skip.length) toast('大きさ・数の上限で付けられなかった添付：' + skip.join('、'), 'info');
      else if ((ml.files || []).length && !fs.length) toast('このメールの添付は保存期間（' + FILE_DAYS + ' 日）が過ぎたため付けられません', 'info');
    }
    // 💾 この端末に自動で残した書きかけ（閉じる・画面を閉じるなどで消えたとき）があれば戻す
    const sv = draftsRead()[S.target];
    if (sv && (sv.k === kind || force)) {
      ['to', 'cc', 'bcc', 'toQ', 'ccQ', 'bccQ', 'subject', 'html', 'body', 'side'].forEach(k => { if (sv[k] != null) C[k] = sv[k]; });
      if (sv.lang === 'en' || sv.lang === 'ja') { C.lang = sv.lang; C.langAuto = false; C.langWhy = ''; }
      if (typeof sv.quote === 'boolean') C.quote = sv.quote && !!C.re;
      C.dirty = true;
      toast('前回の書きかけを戻しました（' + dt(new Date(sv.at).toISOString()) + '）' + (sv.att ? '。添付は付け直してください' : ''), 'info');
    }
    S.compErr = ''; S.senderEdit = false; S.origOpen = false;
    if (m) S.sel = m.id;
    S.det = true;   // 狭い画面では書く欄が見える全文の画面へ
    render(true);
    compFocus(m && !fwd ? '.omc-ed' : '[data-cfq="to"]');
  }
  // ---- 💾 書きかけの自動保存（この端末の localStorage・案件ごとに 1 通・14 日・送った／捨てたら消す）----
  const DKEY = 'omcDrafts_v1';
  function draftsRead() { try { return JSON.parse(localStorage.getItem(DKEY) || '{}') || {}; } catch (e) { return {}; } }
  function draftsWrite(all) {
    const now = Date.now(), ks = Object.keys(all).filter(k => all[k] && now - (+all[k].at || 0) < 14 * 864e5).sort((a, b) => all[b].at - all[a].at).slice(0, 20), o = {};
    ks.forEach(k => { o[k] = all[k]; });
    try { localStorage.setItem(DKEY, JSON.stringify(o)); } catch (e) { /* 容量いっぱいなど：残さない */ }
  }
  function draftStore(C) {
    if (!C || !S.target || !C.dirty) return;
    const all = draftsRead();
    all[S.target] = { k: ckey(C), to: C.to, cc: C.cc, bcc: C.bcc, toQ: C.toQ || '', ccQ: C.ccQ || '', bccQ: C.bccQ || '', subject: C.subject, html: C.html, body: C.body, side: C.side, quote: C.quote, lang: C.langAuto ? undefined : C.lang, att: (C.atts || []).length, at: Date.now() };
    draftsWrite(all);
    if (window.OpsMailDrafts) window.OpsMailDrafts.put(S.target);   // ☁ ほかの端末でも続きから（2026-12）
  }
  function draftDrop() { const all = draftsRead(); if (S.target && all[S.target]) { delete all[S.target]; draftsWrite(all); } if (S.target && window.OpsMailDrafts) window.OpsMailDrafts.drop(S.target); }
  let draftTimer = null;
  function draftSaveSoon() { clearTimeout(draftTimer); const C = S.comp; draftTimer = setTimeout(() => draftStore(C), 800); }
  // ---- 📝 下書きを見つけやすく（2026-12）：書く欄を閉じている間、一覧の上の帯・元のメールの札・読む欄のボタンで知らせる ----
  // 下書きの種類の名前（「○○さんへの返信」など）
  function draftLabel(k, subject) {
    k = String(k || 'n');
    const t = k[0], id = k.slice(2), m = id ? S.list.find(x => x.id === id) : null, ml = (m && m.mail) || {};
    const who = m ? (ml.name || ml.from || '') : '';
    const what = t === 'f' ? '転送' : t === 'a' ? '全員に返信' : t === 'r' ? '返信' : '新規メール';
    const head = t === 'n' ? what : (who ? who + ' への' : '') + what;
    const sj = String(subject || '').trim();
    return head + (sj ? '：' + sj : '');
  }
  // いまの下書き（書く欄を開いている間は出さない）：{ k, id, subject, at, att, gone }
  function draftInfo() {
    if (S.comp || !S.target) return null;
    const D = S.draft, sv = draftsRead()[S.target];
    if (!D && !sv) return null;
    const k = D ? ckey(D) : sv.k, id = k === 'n' ? '' : k.slice(2);
    return { k, id, subject: D ? D.subject : sv.subject, at: sv && sv.k === k ? sv.at : Date.now(), att: D ? (D.atts || []).length : (sv.att || 0), gone: !!id && !S.loading && !S.list.some(x => x.id === id) };
  }
  function draftBarHtml(d) {
    if (!d || !canSend()) return '';
    return '<div class="omc-draft-bar" role="note">' +
      '<span class="omc-draft-h">📝 下書き <small>この端末 ・ ' + esc(dt(new Date(d.at).toISOString())) + '</small></span>' +
      '<span class="omc-draft-s" title="' + esc(draftLabel(d.k, d.subject)) + '">' + esc(draftLabel(d.k, d.subject)) + (d.att ? ' <span class="omc-ix-clip" title="添付あり">📎</span>' : '') + '</span>' +
      (d.gone ? '<small class="omc-draft-w">元のメールが見つからないため、新規メールとして続きを書きます</small>' : '') +
      '<span class="omc-draft-b"><button type="button" class="opm-btn omc-act-pri" data-omc="dresume">✎ 続きを書く</button>' +
      '<button type="button" class="opm-link" data-omc="ddrop">捨てる</button></span></div>';
  }
  function draftResume() {
    const d = draftInfo(); if (!d) return;
    if (d.gone || d.k === 'n') { startComp('', undefined, true); return; }
    const t = d.k[0];
    startComp(d.id, t === 'f' ? 'fwd' : t === 'a' ? true : undefined, true);
  }
  async function draftThrow() {
    const d = draftInfo(); if (!d) return;
    const okk = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '下書きを捨てますか？', lines: ['「' + draftLabel(d.k, d.subject) + '」の下書きを消します。'], irreversible: '捨てると元に戻せません。', okLabel: '捨てる', danger: true }) : window.confirm('下書きを捨てますか？');
    if (!okk) return;
    clearTimeout(draftTimer);
    if (S.draft) { attDiscard(S.draft); S.draft = null; }
    draftDrop(); render(); toast('下書きを捨てました', 'info');
  }
  // 下書きを残して書く欄を閉じる（［下書きを残して閉じる］・Esc）
  function compKeep() {
    if (S.comp) { S.comp.dirty = true; draftStore(S.comp); S.draft = S.comp; S.comp = null; S.compErr = ''; S.compMax = false; toast('下書きを残しました。一覧のいちばん上の「📝 下書き」から続きを書けます', 'info'); }
    render();
  }
  // ---- 宛先・CC・BCC の札 ----
  const ED = () => window.OpsMailEditor;
  const addrSplit = v => String(v || '').split(/[,;、，\s]+/).map(x => x.trim()).filter(Boolean);
  // 札になった分＋まだ入力中の分（送るとき・確かめるとき）
  function addrsOf(C, k) { const l = addrSplit(C[k]); addrSplit(C[k + 'Q']).forEach(a => { a = a.replace(/^<|>$/g, ''); if (!l.some(x => x.toLowerCase() === a.toLowerCase())) l.push(a); }); return l; }
  function chipPick(a) { const y = rcptKinds([a], []).list[0] || {}; return { k: y.k || '', t: y.t || '' }; }
  function chipPaint(k) {
    const C = S.comp, f = document.querySelector('#omcComp [data-chips="' + k + '"] .omc-chiplist');
    if (f) f.innerHTML = ED().chipsHtml(addrSplit(C[k]), chipPick);
    const r = $('omcRcpt'); if (r) r.innerHTML = rcptHtml(C);
    const inp = document.querySelector('#omcComp [data-cfq="' + k + '"]'); if (inp) inp.placeholder = k === 'to' && !addrSplit(C.to).length ? '名前かアドレスを入れて Enter' : '';
  }
  function chipAdd(k, list, inp) {
    const C = S.comp; if (!C) return;
    const l = addrSplit(C[k]);
    list.forEach(a => { a = String(a || '').trim().replace(/^<|>$/g, '').replace(/^mailto:/i, ''); if (a && !l.some(x => x.toLowerCase() === a.toLowerCase())) l.push(a); });
    C[k] = l.join(', '); C.dirty = true;
    if (inp) { inp.value = ''; C[k + 'Q'] = ''; }
    chipPaint(k); draftSaveSoon();
  }
  function chipCommit(k, inp, all) {
    const C = S.comp; if (!C) return;
    const r = ED().takeChips(inp.value, all);
    inp.value = r.rest; C[k + 'Q'] = r.rest;
    chipAdd(k, r.add, null);
  }
  function chipInput(k, inp, e) {
    const v = inp.value;
    S.comp[k + 'Q'] = v; S.comp.dirty = true;
    if (/[,;、，]/.test(v)) chipCommit(k, inp, false);
    else if ((!e.inputType || e.inputType === 'insertReplacementText') && ED().isAddr(v.trim())) chipCommit(k, inp, true);   // 候補（datalist）から選んだ
    else { const r = $('omcRcpt'); if (r) r.innerHTML = rcptHtml(S.comp); draftSaveSoon(); }
  }
  // 書く欄のキー（Outlook と同じ）：Ctrl＋Enter＝送信・Ctrl＋S＝下書き・Ctrl＋K＝リンク・札の Enter／Backspace
  function compKeydown(e) {
    const t = e.target, ctrl = e.ctrlKey || e.metaKey, k = e.key;
    if (ctrl && k === 'Enter') { e.preventDefault(); e.stopPropagation(); if (t.dataset && t.dataset.cfq && t.value.trim()) chipCommit(t.dataset.cfq, t, true); sendMail(); return; }
    if (ctrl && (k === 's' || k === 'S')) { e.preventDefault(); e.stopPropagation(); S.comp.dirty = true; draftStore(S.comp); toast('下書きを保存しました（この端末）', 'success'); return; }
    if (t.classList && t.classList.contains('omc-tb-url')) {
      if (k === 'Enter') { e.preventDefault(); ED().applyLink($('omcComp')); }
      return;
    }
    if (ctrl && (k === 'k' || k === 'K') && t.closest('.omc-ed')) { e.preventDefault(); e.stopPropagation(); ED().openLink(t.closest('.omc-ed')); return; }
    if (t.dataset && t.dataset.cfq) {
      const q = t.dataset.cfq;
      if (k === 'Enter' || (k === ';' || k === ',')) { e.preventDefault(); if (t.value.trim()) chipCommit(q, t, true); return; }
      if (k === 'Backspace' && !t.value && t.selectionStart === 0) {
        const l = addrSplit(S.comp[q]); if (!l.length) return;
        e.preventDefault(); const last = l.pop(); S.comp[q] = l.join(', '); t.value = last; S.comp[q + 'Q'] = last; chipPaint(q);
      }
    }
  }
  async function saveSender() {
    const c = client(); if (!c || S.busy) return;
    const name = String(($('omcSName') || {}).value || '').trim(), local = String(($('omcSLocal') || {}).value || '').trim().toLowerCase();
    if (!name) { toast('相手に見える名前を入れてください', 'error'); return; }
    if (!/^[a-z0-9][a-z0-9._-]{1,30}$/.test(local) || /^c-/.test(local) || /[._-]$/.test(local) || /\.\./.test(local)) { toast('アドレスの形が使えません（半角の英小文字・数字・. - _ で 2〜31 文字）', 'error'); return; }
    const ccIn = $('omcSCc'), cc_addr = ccIn ? String(ccIn.value || '').trim().toLowerCase() : null;
    const d = domain();
    if (cc_addr && (!isAddr(cc_addr) || (d && (cc_addr.endsWith('@' + d) || cc_addr.endsWith('.' + d))))) { toast(isAddr(cc_addr) ? '会社のアドレスには、このアプリの受け取り用のアドレスは使えません' : '会社のメールアドレスの形が正しくありません', 'error'); return; }
    S.busy = true; renderComp(true);
    const row = { email: me().toLowerCase(), local, name };
    if (ccIn) row.cc_addr = cc_addr || null;
    const { data, error } = await c.from('ops_mail_senders').upsert(row, { onConflict: 'email' }).select(ccIn ? 'email,local,name,cc_addr' : 'email,local,name');
    S.busy = false;
    if (error) toast(error.code === '23505' ? 'そのアドレスはほかのメンバーが使っています。別の名前にしてください' : /bad local/.test(error.message || '') ? 'そのアドレスは使えません（予約されている名前です）' : '保存できませんでした：' + (error.message || error.code), 'error');
    else { S.sender = (data || [])[0] || row; S.senderEdit = false; toast('送信用の名前を決めました：' + name, 'success'); }
    renderComp(true);
  }
  async function sendMail() {
    const c = client(), C = S.comp; if (!c || !C || S.busy) return;
    ['to', 'cc', 'bcc'].forEach(k => { const i = document.querySelector('#omcComp [data-cfq="' + k + '"]'); if (i && i.value.trim()) chipCommit(k, i, true); });
    const ed = $('omcComp') && $('omcComp').querySelector('.omc-ed');
    if (ed) { C.html = ed.innerHTML; C.body = ED().htmlToText(ed); }
    const to = addrSplit(C.to), cc = addrSplit(C.cc), bcc = addrSplit(C.bcc);
    const badA = to.concat(cc, bcc).filter(a => !ED().isAddr(a));
    S.compErr = badA.length ? SEND_ERR.bad_addr + '：' + badA.join(', ') : !to.length ? SEND_ERR.no_to : to.length + cc.length + bcc.length > SEND_MAX_RCPT ? SEND_ERR.too_many : !String(C.subject || '').trim() ? SEND_ERR.no_subject : !String(C.body || '').trim() ? SEND_ERR.no_body : '';
    const atts = C.atts || [];
    if (!S.compErr && atts.some(a => a.st === 'up')) S.compErr = 'ファイルを置いています。少し待ってから送ってください。';
    if (!S.compErr && atts.some(a => a.st === 'err')) S.compErr = 'うまく付けられなかったファイルがあります。✕ で外してから送ってください。';
    if (S.compErr) { renderComp(); return; }
    const bp = brandApply(S.sender, to.map(x => x.toLowerCase()), cc.map(x => x.toLowerCase()), C.lang, bcc.map(x => x.toLowerCase()));
    const attLine = atts.length ? ['添付：' + atts.map(a => a.n).join('、') + '（' + atts.length + ' 個・' + fmtSize(attSum(C)) + '）'] : [];
    const rk = rcptKinds(to, cc.concat(bcc)), lab = x => { const r = rk.list.find(y => y.a === x.toLowerCase()); return x + (r && r.t ? '（' + r.t + '）' : ''); };
    const omx = mixOf((C.re || C.fw) ? S.list.find(x => x.id === (C.re || C.fw)) : null);
    const mixLine = (rk.mix ? ['⚠ ' + mixText(rk) + '。このまま送ってよいか確かめてください。'] : []).concat(omx && (C.fw || C.quote) ? ['🔀 ' + (C.fw ? '転送する' : '返信元の') + 'メールに' + mixWho(omx.rk) + 'の両方が入っています。' + (C.fw ? '' : '引用で') + 'もう一方とのやりとりが見えないか確かめてください。'] : []);
    const okk = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'このメールを送りますか？', lines: mixLine.concat(['宛先：' + to.map(lab).join(', ')], cc.length ? ['CC：' + cc.map(lab).join(', ')] : [], bcc.length ? ['BCC：' + bcc.map(lab).join(', ') + '（ほかの人には見えません）'] : []).concat([ '件名：' + C.subject, '送信元：' + bp.name + ' <' + S.sender.local + '@' + domain() + '>']).concat(bp.addCc ? ['自動で CC：' + bp.addCc + '（あなたの会社のアドレス）'] : [], bp.archive ? ['写し（BCC）：' + bp.archive + '（チームのバックアップ・相手には見えません）'] : [], bp.foot ? ['本文の後ろに署名と案内文を付けます' + (C.lang === 'en' ? '（英語）' : '')] : [], C.re && C.quote ? ['前のメールの引用を付けます（「>」付き' + (C.lang === 'en' ? '・見出しと要点は英語' : '') + '）'] : [], attLine), irreversible: '送ったメールは取り消せません。', okLabel: '送信する' }) : window.confirm('このメールを送りますか？');
    if (!okk) return;
    S.busy = true; S.compErr = ''; renderComp(true);
    let ses = null; try { ses = (await c.auth.getSession()).data.session; } catch (x) { ses = null; }
    let res = null, j = {};
    if (ses) {
      try {
        res = await fetch(fnSendUrl(), { method: 'POST', headers: { Authorization: 'Bearer ' + ses.access_token, apikey: (window.CLOUD_CONFIG || {}).publishableKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: S.target, to, cc, bcc: bcc.length ? bcc : undefined, subject: C.subject, body: C.body, html: C.html ? ED().sanitize(C.html).html : undefined, re: C.re || undefined, quote: C.re && C.quote ? true : undefined, lang: C.lang === 'en' ? 'en' : undefined,
            files: atts.length ? atts.map(a => a.k === 'up' ? { k: 'up', p: a.p, n: a.n } : { k: 'mail', id: a.id, i: a.i }) : undefined }) });
        j = await res.json().catch(() => ({}));
      } catch (x) { res = null; }
    }
    S.busy = false;
    if (!ses) S.compErr = SEND_ERR.auth;
    else if (!res) S.compErr = '送信の窓口につながりませんでした。ネットワークを確かめてください。';
    else if (res.status === 404 && !j.error) S.compErr = 'メールを送る仕組み（関数 ops-mail-send）がまだ入っていません（管理者の作業）。';
    else if (!res.ok || j.ok === false) S.compErr = (SEND_ERR[j.error] || ('送れませんでした（' + (j.error || res.status) + '）')) + (j.bad ? '：' + j.bad.join(', ') : '') + (j.name ? '：' + j.name : '');
    else {
      if (j.row && !S.list.some(x => x.id === j.row.id)) S.list.push(j.row);
      clearTimeout(draftTimer); draftDrop();
      S.comp = null; S.compMax = false;
      toast('メールを送りました' + (j.left && j.left.mine >= 0 ? '（今日あと ' + j.left.mine + ' 通）' : ''), 'success');
      render(true); return;
    }
    renderComp(true);
  }


  // ---- 📝 まとめ（2026-12）：受け口 ops-mail-in が、メールが届くたびに AI で作り直す（ops_mailboxes.summary）。
  //      見積の段階（AI を止めている）は［📝 まとめを作る］を押したときだけ（同じ関数を画面から呼ぶ）
  const fnInUrl = () => String((window.CLOUD_CONFIG || {}).url || '').replace(/\/$/, '') + '/functions/v1/ops-mail-in';
  const mailCount = () => S.list.filter(m => m.kind === 'mail' || m.kind === 'sent').length;
  // 📝 まとめは畳んで始める（2026-12・ユーザー「AI まとめが上の大半を占有」）：閉じていても 1 行で一言（headline）は見える。開け閉めはこの端末で覚える
  const SUM_KEY = 'omcSumOpen_v1';
  function sumOpenNow() { if (typeof S.sumOpen === 'boolean') return S.sumOpen; try { return localStorage.getItem(SUM_KEY) === '1'; } catch (e) { return false; } }
  // 📝 まとめは専用のタブ（2026-12・ユーザー「チャット内の案件のまとめを別に。まとめタブからも作業カードへ追記」）。
  //   見出しには一言の 1 行だけ（押すとまとめタブ・まとめタブを見ている間に押すとやりとりへ戻る）。中身・✎ 直す・💬 質問・［＋ 作業カードへ］はタブの中
  const sumHas = () => { const b = S.box; return !!(b && !S.loading && !S.missing && !S.err && ('summary' in b)); };
  function sumHtml() {
    if (!sumHas()) return '';
    const b = S.box;
    if (b.ai_off) return '<div class="omc-sum-in is-off" title="この案件は「AI に読ませない」設定のため、まとめは作りません">📝 <span>AI のまとめは止めています（⚙ から）</span></div>';
    const sm = b.summary, n = mailCount();
    if (!sm || typeof sm !== 'object') {
      const btn = n ? '<button type="button" class="opm-link" data-omc="summake"' + (S.sumBusy ? ' disabled' : '') + '>' + (S.sumBusy ? 'まとめています…' : '📝 まとめを作る') + '</button>' : '';
      return '<div class="omc-sum-in is-empty">📝 <span>' + (n < 2 ? 'メールが 2 通以上届くと、AI がまとめます' : 'まだまとめはありません') + '</span>' + btn + '</div>';
    }
    const on = S.tab === 'sum', hu = sm.human && typeof sm.human === 'object';
    return '<div class="omc-sum-in is-line' + (on ? ' is-on' : '') + '"><button type="button" class="omc-sum-go" data-omc="tab" data-v="' + (on ? 'chat' : 'sum') + '" title="' + (on ? 'やりとりに戻る' : 'まとめを開く（決まったこと・待っていること・次にやること）') + '">' +
      '<span class="omc-sum-t">📝 まとめ' + (hu ? ' <span class="omc-sum-hm" title="人が手直ししたまとめ">✎</span>' : '') + '</span>' +
      '<span class="omc-sum-hl">' + esc(sm.headline || '') + '</span>' +
      '<small class="omc-sum-tm">' + esc(dt(sm.at)) + ' ・ <span class="omc-sum-car" aria-hidden="true">' + (on ? '✕' : '›') + '</span></small></button></div>';
  }
  // まとめタブの中身
  const SUM_SEC = [['done', '✅', '決まったこと'], ['wait', '⏳', '待っていること'], ['next', '▶', '次にやること']];
  const sumKey = (k, x) => k + ':' + String(x || '').replace(/\s+/g, ' ').trim();
  function sumTabHtml() {
    const back = '<div class="omc-sumt-back"><button type="button" class="opm-btn" data-omc="tab" data-v="chat">‹ やりとりへ</button></div>';
    const b = S.box;
    if (b.ai_off) return back + '<p class="omc-empty">この案件は「AI に読ませない」設定のため、まとめは作りません（⚙ から変えられます）。</p>';
    const sm = b.summary, n = mailCount();
    if (!sm || typeof sm !== 'object') {
      return back + '<div class="omc-sumt is-empty"><p class="omc-empty">' + (n < 2 ? 'メールが 2 通以上届くと、AI がまとめます。' : 'まだまとめはありません。') + '</p>' +
        (n ? '<button type="button" class="opm-btn opm-btn-pri" data-omc="summake"' + (S.sumBusy ? ' disabled' : '') + '>' + (S.sumBusy ? 'まとめています…' : '📝 まとめを作る') + '</button>' : '') + '</div>';
    }
    const old = sm.n != null && n > (+sm.n || 0) && !S.sumBusy;   // まとめたあとに届いたものがある
    const hu = sm.human && typeof sm.human === 'object' ? sm.human : null;
    // ✎ 手直し（2026-12・ユーザー「AI のまとめは手直しできると良い」）：人が直した版は summary.human に残し、
    //   受け口が作り直すときは AI に渡して引き継がせる（ユーザーの選択「AI が手直しを引き継いで更新」）
    const meta = hu
      ? (sm.keep ? '🤖 AI（' + esc(nameOf(hu.by)) + 'の手直しを引き継いで更新）' : '✎ ' + esc(nameOf(hu.by)) + 'が手直し（' + esc(dt(hu.at)) + '）')
      : '🤖 AI' + (sm.by && sm.by !== 'auto' ? '（' + esc(nameOf(sm.by)) + 'が作成）' : '');
    const ed = S.sumEdit;
    const card = typeof window.opsSumCard === 'function' ? window.opsSumCard(S.target) : { ok: false, why: 'wait' };
    const cardNote = card.ok ? '' : '<p class="omc-sumt-nocard">' + (card.why === 'lock' ? '🔒 いまは作業カードに書けません（ほかの人が編集中・ログインしていない など）。' : card.why === 'wait' ? '作業カードを読み込むと、ここから作業カードへ書けます。' : '📋 作業カードはまだありません。受注して作業カードができると、ここから作業カードへ書けます。') + '</p>';
    const body = ed ? sumEditHtml(ed)
      : '<div class="omc-sumt-grid">' + SUM_SEC.map(([k, ic, t]) => sumSecHtml(k, ic, t, sm[k], card)).join('') + '</div>' + cardNote +
        '<div class="omc-sum-f"><small>' + (hu ? '手直しした内容は、新しいメールが届いて AI が作り直すときも引き継ぎます。' : 'AI のまとめです。大事なことは元のメールで確かめてください。') + (old ? ' <b class="omc-sumt-old">まとめたあとに新しいやりとりがあります。</b>' : '') + '</small>' +
        '<button type="button" class="opm-link" data-omc="sumedit">✎ 直す</button>' +
        (hu ? '<button type="button" class="opm-link" data-omc="sumunedit" title="手直しをやめて、次からは AI だけでまとめます">手直しをやめる</button>' : '') +
        '<button type="button" class="opm-link" data-omc="summake"' + (S.sumBusy ? ' disabled' : '') + '>' + (S.sumBusy ? 'まとめています…' : '↻ 作り直す') + '</button></div>' +
        (typeof window.opsTestVoteHtml === 'function' ? window.opsTestVoteHtml(S.target, sm) : '') +   // 🧪 テスト運用の案件だけ［👍／👎］（ops-test.js）
        askHtml();
    return back + '<section class="omc-sumt omc-sum-in' + (hu ? ' is-human' : '') + (ed ? ' is-editing' : '') + '">' +
      '<small class="omc-sum-m">' + esc(dt(sm.at)) + ' 時点' + (sm.n ? '・' + sm.n + ' 件から' : '') + '・' + meta + '</small>' +
      (ed ? '' : '<p class="omc-sumt-hl">' + (hu ? '<span class="omc-sum-hm" title="人が手直ししたまとめ">✎</span> ' : '') + esc(sm.headline || '（ひとことなし）') + '</p>') + body + '</section>';
  }
  // 1 つの組（決まったこと・待っていること・次にやること）。1 行ごとに［＋ 作業カードへ］
  function sumSecHtml(k, ic, t, xs, card) {
    xs = Array.isArray(xs) ? xs.filter(Boolean) : [];
    if (!xs.length) return '<div class="omc-sumt-sec is-' + k + ' is-none"><b>' + ic + ' ' + t + '</b><p>なし</p></div>';
    return '<div class="omc-sumt-sec is-' + k + '"><b>' + ic + ' ' + t + '</b><ul>' + xs.map(x => sumItemHtml(k, x, card)).join('') + '</ul></div>';
  }
  function sumItemHtml(k, x, card) {
    const key = sumKey(k, x), loc = S.sumDone && S.sumDone[key];
    const st = typeof window.opsSumItemState === 'function' ? window.opsSumItemState(S.target, x) : { st: '' };
    let right = '';
    if (st.st === 'added') right = '<span class="omc-sumt-ok" title="' + esc('作業「' + st.l + '」') + '">✓ 作業に足しました' + (st.d ? '（済み）' : '') + '</span>';
    else if (st.st === 'noted' || (loc && loc.note)) right = '<span class="omc-sumt-ok" title="作業の記録（やりとり）に書きました">✓ 記録に書きました' + ((st.l || (loc && loc.l)) ? '<small>（' + esc(st.l || loc.l) + '）</small>' : '') + '</span>';
    else if (card.ok) right = (st.st === 'have' ? '<span class="omc-sumt-have" title="' + esc('同じ名前の作業「' + st.l + '」があります') + '">作業にあります</span>' : '') +
      '<button type="button" class="opm-link omc-sumt-add' + (S.sumAdd === key ? ' is-on' : '') + '" data-omc="sumtadd" data-k="' + esc(key) + '" aria-expanded="' + (S.sumAdd === key) + '" title="この 1 行を作業カードへ（新しい作業／いまの作業の記録）">＋ 作業カードへ</button>';
    return '<li class="omc-sumt-it' + (S.sumAdd === key ? ' is-open' : '') + '"><span class="omc-sumt-t">' + esc(x) + '</span>' + right + (S.sumAdd === key && card.ok && !right.includes('omc-sumt-ok') ? sumPopHtml(k, x, card, st) : '') + '</li>';
  }
  // 文の中の「1/5」「1月5日」を期限の候補に（今日から 60 日より前なら来年）
  function sumDue(x) {
    const m = String(x || '').match(/(\d{1,2})\s*[\/月]\s*(\d{1,2})日?/); if (!m) return null;
    const mo = +m[1], d = +m[2]; if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const now = new Date(); let y = now.getFullYear();
    const p = v => String(v).padStart(2, '0');
    let dt0 = new Date(y, mo - 1, d); if (dt0.getMonth() !== mo - 1) return null;
    if (dt0 < new Date(now.getFullYear(), now.getMonth(), now.getDate() - 60)) { y++; dt0 = new Date(y, mo - 1, d); }
    return { iso: y + '-' + p(mo) + '-' + p(d), lbl: mo + '/' + d };
  }
  // 作業名の近さ（2 文字ずつの重なり）。AI は使わない
  const big = v => { const s0 = String(v || '').replace(/[\s　・、。「」（）()【】]/g, '').toLowerCase(), r = new Set(); for (let i = 0; i < s0.length - 1; i++) r.add(s0.slice(i, i + 2)); return r; };
  function sumNear(x, steps) {
    const a = big(x); if (!a.size) return steps.slice();
    const sc = s0 => { const b2 = big(s0.l); let n = 0; b2.forEach(g => { if (a.has(g)) n++; }); return b2.size ? n / Math.min(a.size, b2.size) : 0; };
    return steps.map((s0, i) => ({ s: s0, v: sc(s0), i })).sort((p, q) => (p.s.d - q.s.d) || (q.v - p.v) || (p.i - q.i)).map(o => Object.assign({ near: o.v >= 0.34 }, o.s));
  }
  function sumPopHtml(k, x, card, st) {
    const du = sumDue(x), near = sumNear(x, card.steps || []), sel = S.sumPick && S.sumPick.k === sumKey(k, x) ? S.sumPick.id : (st.st === 'have' ? st.id : near[0] && near[0].near && !near[0].d ? near[0].id : '');
    const newB = '<div class="omc-sumt-row"><button type="button" class="opm-btn' + (k !== 'done' && st.st !== 'have' ? ' opm-btn-pri' : '') + '" data-omc="sumtnew"' + (S.sumBusy2 ? ' disabled' : '') + '>☑ 新しい作業として足す</button>' +
      (du ? '<label class="omc-sumt-due"><input type="checkbox" data-sumdue checked> 期限「' + esc(du.lbl) + '」も入れる</label>' : '') + '</div>';
    const noteB = near.length ? '<div class="omc-sumt-row"><label class="omc-sumt-pick"><span>💬 いまの作業の記録に書く：</span><select data-sumpick>' +
      '<option value="">作業を選ぶ…</option>' + near.map(s0 => '<option value="' + esc(s0.id) + '"' + (s0.id === sel ? ' selected' : '') + '>' + (s0.d ? '✓ ' : '') + esc(s0.l) + (s0.near && !s0.d ? '（名前が近い）' : '') + '</option>').join('') + '</select></label>' +
      '<button type="button" class="opm-btn' + (k === 'done' || st.st === 'have' ? ' opm-btn-pri' : '') + '" data-omc="sumtnote"' + (S.sumBusy2 ? ' disabled' : '') + '>記録に書く</button></div>' : '';
    return '<div class="omc-sumt-pop" role="group" aria-label="この 1 行を作業カードへ"><b>この 1 行を作業カードへ</b>' +
      (k === 'done' ? noteB + newB : newB + noteB) +
      '<small>足した作業には「📝 まとめから」の札が付きます。記録はチームの人も見られます。</small>' +
      '<button type="button" class="opm-link" data-omc="sumtx">やめる</button></div>';
  }
  async function sumTAct(kind) {
    const key = S.sumAdd; if (!key || S.sumBusy2) return;
    const i = key.indexOf(':'), k = key.slice(0, i), x = key.slice(i + 1), sm = S.box && S.box.summary, t = S.target;
    if (!x || !sm) return;
    const pop = document.querySelector('#omcList .omc-sumt-pop');
    if (kind === 'new') {
      if (typeof window.opsSumTaskAdd !== 'function') { toast('作業カードを読み込んでから、もう一度押してください', 'info'); return; }
      const du = sumDue(x), dc = pop && pop.querySelector('[data-sumdue]');
      S.sumBusy2 = true; S.askForce = true; render();
      const id = await window.opsSumTaskAdd(t, { t: x, k, at: sm.at, due: du && (!dc || dc.checked) ? du.iso : '' });
      S.sumBusy2 = false;
      if (id) { S.sumAdd = ''; toast('作業「' + x.slice(0, 30) + '」を作業カードに足しました', 'success'); }
      else { const s2 = window.opsSumItemState ? window.opsSumItemState(t, x) : {}; toast(s2.st === 'added' ? 'ほかの人がもう足していました' : '作業カードに足せませんでした（ほかの人が編集中・ログインしていない など）', s2.st === 'added' ? 'info' : 'warn'); if (s2.st === 'added') S.sumAdd = ''; }
      if (S.target === t) { S.askForce = true; render(); }
      return;
    }
    const pk = pop && pop.querySelector('[data-sumpick]'), sid = pk ? pk.value : '';
    if (!sid) { if (pk) pk.focus(); toast('記録に書く作業を選んでください', 'info'); return; }
    if (typeof window.opsSumNoteAdd !== 'function') { toast('作業カードを読み込んでから、もう一度押してください', 'info'); return; }
    const lbl = pk.options[pk.selectedIndex] ? pk.options[pk.selectedIndex].textContent.replace(/^✓ /, '').replace(/（名前が近い）$/, '') : '';
    S.sumBusy2 = true; S.askForce = true; render();
    const ok = await window.opsSumNoteAdd(t, sid, { t: x, k });
    S.sumBusy2 = false;
    if (ok) { S.sumAdd = ''; S.sumPick = null; S.sumDone[key] = { note: 1, l: lbl }; toast('作業「' + lbl.slice(0, 30) + '」の記録に書きました', 'success'); }
    if (S.target === t) { S.askForce = true; render(); }
  }
  // ✎ 直す欄：一言は 1 行、3 つの項目は 1 行に 1 件（空の行は消す）
  const SUM_LIM = { hl: 80, item: 60, n: 6 };
  function sumEditHtml(ed) {
    const ta = (k, ic, t) => '<label class="omc-sum-el"><b>' + ic + ' ' + t + '</b><textarea rows="3" data-sumf="' + k + '" placeholder="1 行に 1 つ（' + SUM_LIM.n + ' つまで）">' + esc((ed[k] || []).join('\n')) + '</textarea></label>';
    return '<div class="omc-sum-ed">' +
      '<label class="omc-sum-el is-hl"><b>📝 ひとこと</b><input type="text" maxlength="' + SUM_LIM.hl + '" data-sumf="headline" value="' + esc(ed.headline || '') + '" placeholder="案件のいまを 1 文で"></label>' +
      ta('done', '✅', '決まったこと') + ta('wait', '⏳', '待っていること') + ta('next', '▶', '次にやること') +
      '<div class="omc-sum-f"><small>直した内容は、新しいメールが届いて AI が作り直すときも引き継ぎます（メールで変わったところだけ AI が直します）。</small>' +
      '<button type="button" class="opm-link" data-omc="sumcancel">やめる</button>' +
      '<button type="button" class="opm-btn opm-btn-pri" data-omc="sumsave"' + (S.sumSaving ? ' disabled' : '') + '>' + (S.sumSaving ? '保存しています…' : '保存') + '</button></div></div>';
  }
  const sumLines = v => String(v || '').split(/\r?\n/).map(x => x.replace(/^\s*[・\-*•]\s*/, '').replace(/\s+/g, ' ').trim().slice(0, SUM_LIM.item)).filter(Boolean).slice(0, SUM_LIM.n);
  function sumEditStart() {
    const sm = S.box && S.box.summary; if (!sm || typeof sm !== 'object') return;
    S.sumEdit = { headline: sm.headline || '', done: (sm.done || []).slice(), wait: (sm.wait || []).slice(), next: (sm.next || []).slice() };
    S.sumOpen = true; S.tab = 'sum'; S.sumAdd = ''; render(true);
    setTimeout(() => { const i = document.querySelector('#omcModal [data-sumf="headline"]'); if (i) i.focus(); }, 0);
  }
  function sumEditInput(t) {
    const k = t.dataset.sumf; if (!S.sumEdit || !k) return;
    if (k === 'headline') S.sumEdit.headline = t.value; else S.sumEdit[k] = String(t.value || '').split(/\r?\n/);
  }
  async function sumSaveBox(summary, hist) {
    const c = client(), t = S.target; if (!c || !S.box) return false;
    S.sumSaving = true; { const b = document.querySelector('#omcModal [data-omc="sumsave"]'); if (b) { b.disabled = true; b.textContent = '保存しています…'; } }
    let err = null;
    try { const r = await c.from('ops_mailboxes').update({ summary }).eq('target', t); err = r && r.error; } catch (e) { err = e; }
    S.sumSaving = false;
    if (err) { toast('まとめを保存できませんでした（' + (err.message || err) + '）', 'error'); render(); return false; }
    if (S.target === t && S.box) S.box.summary = summary;
    if (hist) {   // 🕘 履歴にも残す（表が無ければ何もしない）
      Promise.resolve(c.from('ops_change_log').insert({ target: t, kind: 'edit', item: '📝 まとめ', v_from: String(hist.from || '').slice(0, 120), v_to: String(hist.to || '').slice(0, 120) }))
        .then(r => { if (r && !r.error) { try { document.dispatchEvent(new CustomEvent('ops:hist', { detail: { target: t } })); } catch (e) { /* 何もしない */ } } }, () => {});
    }
    return true;
  }
  async function sumSave() {
    const sm = S.box && S.box.summary, ed = S.sumEdit; if (!sm || !ed || S.sumSaving) return;
    const v = { headline: String(ed.headline || '').replace(/\s+/g, ' ').trim().slice(0, SUM_LIM.hl), done: sumLines((ed.done || []).join('\n')), wait: sumLines((ed.wait || []).join('\n')), next: sumLines((ed.next || []).join('\n')) };
    if (!v.headline && !v.done.length && !v.wait.length && !v.next.length) { toast('空のまとめは保存できません。やめるときは［やめる］を押してください', 'warn'); return; }
    const same = JSON.stringify(v) === JSON.stringify({ headline: sm.headline || '', done: sm.done || [], wait: sm.wait || [], next: sm.next || [] });
    if (same) { S.sumEdit = null; render(); return; }
    const at = new Date().toISOString();
    // AI の版（最初に直す前の版）は ai0 に控えて、［手直しをやめる］で戻せるようにする
    const ai0 = sm.ai0 || (sm.human ? null : { headline: sm.headline || '', done: sm.done || [], wait: sm.wait || [], next: sm.next || [], at: sm.at || '' });
    const next = Object.assign({}, sm, v, { human: Object.assign({}, v, { by: me(), at }), keep: false });
    if (ai0) next.ai0 = ai0; else delete next.ai0;
    if (await sumSaveBox(next, { from: sm.headline, to: v.headline || '（ひとことなし）' })) { S.sumEdit = null; render(); toast('まとめを直しました。次に AI が作り直すときも引き継ぎます', 'info'); }
  }
  async function sumUnedit() {
    const sm = S.box && S.box.summary; if (!sm || !sm.human) return;
    if (typeof window.uiConfirm === 'function' && !(await window.uiConfirm({ title: '手直しをやめますか？', lines: ['次からは AI だけでまとめます。'].concat(sm.ai0 ? ['いまの表示は、直す前の AI の版に戻します。'] : []), okLabel: '手直しをやめる' }))) return;
    const next = Object.assign({}, sm);
    if (sm.ai0) Object.assign(next, { headline: sm.ai0.headline || '', done: sm.ai0.done || [], wait: sm.ai0.wait || [], next: sm.ai0.next || [] });
    delete next.human; delete next.ai0; delete next.keep;
    if (await sumSaveBox(next, { from: sm.headline, to: '（手直しをやめた）' + (next.headline || '') })) render();
  }
  async function sumMake() {
    const c = client(); if (!c || S.sumBusy) return;
    S.sumBusy = true; render();
    let ses = null; try { ses = (await c.auth.getSession()).data.session; } catch (x) { ses = null; }
    let res = null, j = {};
    if (ses) {
      try {
        res = await fetch(fnInUrl(), { method: 'POST', headers: { Authorization: 'Bearer ' + ses.access_token, apikey: (window.CLOUD_CONFIG || {}).publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'summary', target: S.target }) });
        j = await res.json().catch(() => ({}));
      } catch (x) { res = null; }
    }
    S.sumBusy = false;
    if (j && j.summary && S.box) { S.box.summary = j.summary; S.sumOpen = true; S.tab = 'sum'; }
    else if (!ses) toast('ログインすると、まとめを作れます', 'warn');
    else if (!res) toast('まとめを作れませんでした（つながりませんでした）', 'error');
    else if (j.result === 'limit' || j.result === 'budget' || j.error === 'spend_limit' || j.error === 'user_limit' || j.error === 'team_limit' || j.error === 'no_credit') toast(j.message || 'AI の月の利用上限に達したため、いまは使えません。管理者に連絡してください', 'error');
    else toast(j.result === 'off' ? 'AI の設定が無い・この案件は AI に読ませない設定のため、まとめを作れません' : j.result === 'empty' ? 'まとめる材料（メール・書き込み）がありません' : 'まとめを作れませんでした（' + (j.error || j.result || res.status) + '）', 'error');
    render();
  }
  // ---- 💬 まとめに質問（2026-12・ユーザー「チャット内の AI のまとめへ質問できるようにしたい」）----
  //   受け口 ops-mail-in の op 'ask'。材料は 📝 まとめと同じ伏せ方（名前・会社名は札・アドレス・電話・口座・署名は消す）で、質問の文も伏せる。
  //   答えは聞いた人の画面にだけ出す（保存しない・ユーザーの選択）。チームに伝えたいときは［📌 メモとして残す］で社内の書き込みにする。
  const ASK_MAX = 300;
  function askSt() { if (!S.ask || S.ask.t !== S.target) S.ask = { t: S.target, q: '', busy: false, res: null }; return S.ask; }
  function askHtml() {
    const A = askSt(), r = A.res;
    const refs = r && r.refs && r.refs.length ? '<div class="omc-ask-refs"><small>もとにしたメール：</small>' + r.refs.map(id => {
      const m = S.list.find(x => x.id === id); if (!m) return '';
      const ml = m.mail || {}, lbl = m.kind === 'note' ? '💬 社内の書き込み' : (m.kind === 'sent' ? '📤 ' : '✉ ') + (ml.subject || '（件名なし）');
      return '<button type="button" class="omc-ask-ref" data-omc="histgo" data-id="' + esc(id) + '" title="このメールを開く">' + esc(tShort(m.created_at)) + ' ' + esc(String(lbl).slice(0, 40)) + '</button>';
    }).join('') + '</div>' : '';
    const ans = r ? '<div class="omc-ask-a' + (r.found ? '' : ' is-nf') + '" role="status"><div class="omc-ask-aq">Q. ' + esc(r.q) + '</div><div class="omc-ask-at">' + esc(r.answer).replace(/\n/g, '<br>') + '</div>' + refs +
      '<div class="omc-ask-af"><small>AI の答えです（あなたの画面にだけ出ています）。大事なことは元のメールで確かめてください。</small>' +
      (r.saved ? '<span class="omc-ask-sv">✓ メモに残しました</span>' : '<button type="button" class="opm-link" data-omc="asksave" title="質問と答えを、チャットに社内の書き込みとして残します（チームの人も見られます）">📌 メモとして残す</button>') +
      '<button type="button" class="opm-link" data-omc="askclear">消す</button></div></div>' : '';
    return '<div class="omc-ask"><label class="omc-ask-l" for="omcAskQ"><b>💬 まとめに質問</b><small>この案件のメールをもとに AI が答えます。名前・会社名は伏せて送ります。</small></label>' +
      '<div class="omc-ask-row"><input type="text" id="omcAskQ" maxlength="' + ASK_MAX + '" placeholder="例：ブッキングはもう取れた？ お客様が最後に頼んできたことは？" value="' + esc(A.q) + '"' + (A.busy ? ' disabled' : '') + '>' +
      '<button type="button" class="opm-btn opm-btn-pri" data-omc="ask"' + (A.busy ? ' disabled' : '') + '>' + (A.busy ? '考えています…' : '聞く') + '</button></div>' + ans + '</div>';
  }
  async function askRun() {
    const A = askSt(), c = client(); if (!c || A.busy) return;
    const inp = $('omcAskQ'); if (inp) A.q = inp.value;
    const q = String(A.q || '').replace(/\s+/g, ' ').trim();
    if (!q) { if (inp) inp.focus(); return; }
    if (q.length > ASK_MAX) { toast('質問は ' + ASK_MAX + ' 文字までにしてください', 'warn'); return; }
    let ses = null; try { ses = (await c.auth.getSession()).data.session; } catch (x) { ses = null; }
    if (!ses) { toast('ログインすると、AI に質問できます', 'warn'); return; }
    const t = S.target; A.busy = true; S.askForce = true; render();
    let res = null, j = {};
    try {
      res = await fetch(fnInUrl(), { method: 'POST', headers: { Authorization: 'Bearer ' + ses.access_token, apikey: (window.CLOUD_CONFIG || {}).publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'ask', target: t, q }) });
      j = await res.json().catch(() => ({}));
    } catch (x) { res = null; }
    A.busy = false;
    if (S.target !== t) return;   // 待っている間にほかの案件へ移った
    if (j && j.ok && j.answer) { A.res = { q, answer: j.answer, found: j.found !== false, refs: Array.isArray(j.refs) ? j.refs : [], at: j.at || new Date().toISOString(), saved: false }; A.q = ''; S.sumOpen = true; }
    else if (!res) toast('AI に聞けませんでした（つながりませんでした）', 'error');
    else toast(j.message || ('AI に聞けませんでした（' + (j.error || res.status) + '）'), 'error');
    S.askForce = true; render();
    if (!(j && j.ok)) { const i2 = $('omcAskQ'); if (i2) i2.focus(); }
  }
  async function askSave() {
    const A = askSt(), r = A.res, c = client(); if (!c || !r || r.saved || A.saving) return;
    const body = ('💬 AI に質問：' + r.q + '\n🤖 答え（AI・' + dt(r.at) + '）：' + r.answer).slice(0, NOTE_MAX);
    A.saving = true;
    try {
      const { data, error } = await c.from('ops_chat').insert({ target: S.target, kind: 'note', body }).select('id,kind,body,mail,created_by,created_at');
      if (error) toast('残せませんでした：' + (error.message || error.code), 'error');
      else { (data || []).forEach(x => { if (!S.list.some(y => y.id === x.id)) S.list.push(x); }); r.saved = true; toast('質問と答えをチャットに残しました', 'info'); }
    } catch (e) { toast('残せませんでした', 'error'); }
    A.saving = false; S.askForce = true; render(true);
  }
  // 受け口がまとめを書き直すのは、AI がメールを読んだ少しあと。チャットを開いている間に届いたら、少し待って読み直す
  let sumTimer = null;
  function sumRefreshSoon() {
    clearTimeout(sumTimer);
    const t = S.target, c = client(); if (!c) return;
    let k = 0;
    const tick = async () => {
      if (S.target !== t || !$('omcModal') || $('omcModal').hidden) return;
      try {
        const { data } = await boxQ(cols => c.from('ops_mailboxes').select(cols).eq('target', t).limit(1));
        const nb = (data || [])[0];
        if (nb && S.box && JSON.stringify(nb.summary || null) !== JSON.stringify(S.box.summary || null)) { S.box.summary = nb.summary; render(); return; }
      } catch (e) { /* 何もしない */ }
      if (++k < 3) sumTimer = setTimeout(tick, 8000);
    };
    sumTimer = setTimeout(tick, 6000);
  }

  // ---- 🕘 変更履歴（2026-12）：作業カードの変更（表 ops_change_log・書くのは js/quote/ops-progress.js）と、
  //      メールに書いてあった変更（AI が読んだ ai.chg・作業カードへは入れない）を、新しい順に並べる
  async function loadHist() {
    const c = client(), t = S.target; if (!c || !t) return;
    try {
      const { data, error } = await c.from('ops_change_log').select('id,kind,item,v_from,v_to,chat_id,q,src,created_by,created_at').eq('target', t).order('created_at', { ascending: false }).limit(300);
      if (S.target !== t) return;
      if (error) { S.histMissing = isMissing(error); S.hist = []; return; }
      S.hist = data || []; S.histMissing = false;
    } catch (e) { S.hist = []; }
  }
  document.addEventListener('ops:hist', e => {
    const t = e && e.detail && e.detail.target;
    if (t && t === S.target && $('omcModal') && !$('omcModal').hidden) loadHist().then(() => render(), () => {});
  });
  function histItems() {
    const out = S.hist.map(r => ({ at: r.created_at, kind: r.kind, item: r.item, from: r.v_from, to: r.v_to, q: r.q, src: r.src, chat: r.chat_id || '', by: r.created_by }));
    S.list.forEach(m => {
      const chg = m.kind === 'mail' && m.ai && Array.isArray(m.ai.chg) ? m.ai.chg : [];
      const ml = m.mail || {};
      chg.forEach(x => out.push({ at: m.created_at, kind: 'mail', item: x.i, from: x.f, to: x.t, q: x.q, src: ml.name || ml.from || '', chat: m.id, by: '' }));
    });
    return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }
  const HK = { ai: ['🤖 AI', 'is-ai'], undo: ['↩ 元に戻した', 'is-undo'], edit: ['✏ 人', 'is-edit'], mail: ['✉ メール', 'is-mail'] };
  function histHtml() {
    const xs = histItems();
    if (!xs.length) return '<p class="omc-empty">' + (S.histMissing ? '変更履歴の表がまだありません（管理者が docs/sql/ops-mail.sql の ⑤ を実行すると記録が始まります）。メールに書いてあった変更だけは、AI が読めば並びます。'
      : 'まだ変更はありません。作業カードの締め切り・作業を AI や人が変えると、ここに残ります。') + '</p>';
    return '<ol class="omc-hl">' + xs.map(x => {
      const k = HK[x.kind] || HK.edit;
      const who = x.kind === 'edit' || x.kind === 'undo' ? esc(nameOf(x.by)) : x.src ? esc(x.src) : '';
      const vals = x.from ? '<s>' + esc(x.from) + '</s> → <b>' + esc(x.to) + '</b>' : '<b>' + esc(x.to) + '</b>';
      return '<li class="omc-h ' + k[1] + '"><div class="omc-h-h"><time>' + esc(dt(x.at)) + '</time><span class="omc-h-k">' + k[0] + '</span>' + (who ? '<span class="omc-h-who">' + who + '</span>' : '') + '</div>' +
        '<div class="omc-h-v"><span class="omc-h-i">' + esc(x.item) + '</span>：' + vals + (x.kind === 'mail' ? '<em class="omc-h-note">（作業カードには入れていません）</em>' : '') + '</div>' +
        (x.q ? '<small class="omc-h-q">「' + esc(x.q) + '」</small>' : '') +
        (x.chat && S.list.some(m => m.id === x.chat) ? '<button type="button" class="opm-link omc-h-go" data-omc="histgo" data-id="' + esc(x.chat) + '">元のメールを見る ›</button>' : '') + '</li>';
    }).join('') + '</ol>';
  }
  function tabsHtml() {
    if (S.loading || S.missing || S.err === 'login') return '';
    const n = histItems().length;
    const t = (v, lbl) => '<button type="button" role="tab" class="omc-tab' + (S.tab === v ? ' is-on' : '') + '" aria-selected="' + (S.tab === v) + '" data-omc="tab" data-v="' + v + '">' + lbl + '</button>';
    const nd = window.OpsDocs && !window.OpsDocs.missing ? window.OpsDocs.count(S.list) : 0;
    return (sumHas() ? t('sum', '📝 まとめ') : '') + t('chat', 'やりとり') + (window.OpsDocs ? t('docs', '📎 書類' + (nd ? ' <small>' + nd + '</small>' : '')) : '') + t('hist', '🕘 履歴' + (n ? ' <small>' + n + '</small>' : ''));
  }
  function histGo(id) {
    S.tab = 'chat'; S.sel = id; S.det = true; render(true);
    const li = $('omcList').querySelector('.omc-m[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
    if (li) { li.scrollIntoView({ block: 'start' }); li.classList.add('is-flash'); setTimeout(() => li.classList.remove('is-flash'), 1600); }
  }

  // 📖 左の一覧の 1 行（2026-12・案B）：差出人と札・時刻／件名／本文の出だし。未読（新着）は青い点
  const tShort = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const n = new Date(), p = x => String(x).padStart(2, '0');
    return d.toDateString() === n.toDateString() ? p(d.getHours()) + ':' + p(d.getMinutes()) : (d.getMonth() + 1) + '/' + d.getDate(); };
  const firstLine = t => String(t || '').replace(/\[cid:[^\]\s]+\]/gi, '🖼').replace(/\s+/g, ' ').trim().slice(0, 90);   // 🖼 貼られた画像の印は絵に
  const SIDE_TAG = { cust: ['🙋', 'お客様'], agent: ['🌏', '代理店'], sv: ['🚚', 'サブコン'], team: ['👤', '自社'] };
  // 👤 差出人の丸い印（2026-12・ユーザーの選択「案D」）：顔写真の代わりに、色の丸に絵と下に言葉。一覧の行の左と、読む欄の差出人の左に出す
  //   色＝お客様 緑／代理店 紫／サブコン 青／自社 濃い灰／送信・社内メモ 灰／未分類 白（点線）
  const AV = { cust: ['🙋', 'お客様'], agent: ['🌏', '代理店'], sv: ['🚚', 'サブコン'], team: ['🏢', '自社'], sent: ['📤', '送信'], note: ['💬', '社内'], call: ['📞', '電話'], thread: ['🔁', '以前の人'], none: ['❓', '未分類'] };
  const avHtml = (k, ttl) => { const a = AV[k] || AV.none; return '<span class="omc-av is-' + (AV[k] ? k : 'none') + '"' + (ttl ? ' title="' + esc(ttl) + '"' : '') + '><b aria-hidden="true">' + a[0] + '</b><i>' + a[1] + '</i></span>'; };
  // 差出人の側：自社 → 差出人のマスターの種類（お客様・代理店・サブコン）→ 宛先も含めた側が 1 つならそれ → 未分類
  function avSide(w, sd) {
    if (w.role === 'team' || w.role === 'teamdom') return 'team';
    if (w.role === 'contact' || w.role === 'domain' || (w.role === 'thread' && w.roleBy === 'manual')) return K3(w.field).cls;
    if (sd.length === 1) return sd[0];
    return w.role === 'thread' ? 'thread' : 'none';
  }
  // 1 通の行（2026-12・Design 62）：1 行目＝新着の点・差出人・状態の札（1 つだけ）・時刻／2 行目＝件名（📎）／3 行目＝相手の札・本文の出だし
  // 状態の札は ⚠ 注意 → 🔥 急ぎ → ✓ 対応した → 🔀 移した の順で、いちばん上の 1 つ
  function ixHtml(m, isNew) {
    const ml = m.mail || {}, sel = m.id === S.sel;
    let who = '', sub = '', st = '', party = '', cls = 'omc-ix is-' + m.kind, av = '';
    const tag = (k, t, ttl) => '<span class="omc-ix-tag is-' + k + '"' + (ttl ? ' title="' + ttl + '"' : '') + '>' + t + '</span>';
    const call = m.kind === 'note' && window.OpsCall ? window.OpsCall.parse(m.body) : null;   // 📞 電話メモ
    if (call) { who = esc(nameOf(m.created_by)) + '<small>（📞 電話メモ）</small>'; av = avHtml('call', '電話メモ（社内だけ・メールでは送られません）'); st = tag('call', call.dir === 'out' ? '📱 かけた' : '📞 受けた', '電話の内容を書いたメモ'); }
    else if (m.kind === 'note') { who = esc(nameOf(m.created_by)) + '<small>（社内メモ）</small>'; av = avHtml('note', '社内メモ（メールでは送られません）'); }
    else if (m.kind === 'sent') {
      const to = (ml.to || [])[0], p = to ? partyOf(to, S.target) : null, mine = m.created_by && m.created_by === me();
      who = esc(mine ? '自分' : nameOf(m.created_by)) + (p ? ' → ' + esc(p.s || p.t || to) + ((ml.to || []).length + (ml.cc || []).length > 1 ? ' ほか' : '') : '');
      sub = ml.subject || '';
      av = avHtml('sent', '自社から送ったメール');
      if (mixOf(m)) party += tag('mix', '🔀 混在', 'お客様と業者（代理店・サブコン）の両方が宛先・CC に入っています');
    } else {
      const w = whoOf(m, S.box, S.target), care = !w.role || w.warn.length > 0 || w.pay || w.auth === 'ng' || w.inCase === false;
      who = esc(ml.name || ml.from || '（差出人不明）');
      sub = ml.subject || '';
      const sd = sidesOf(m);
      const ak = avSide(w, sd);
      av = avHtml(ak, ak === 'none' ? 'だれから届いたか分かりません' : ak === 'thread' ? 'これまでのやりとりにいた人' : '');
      // 差出人と別の側の人が宛先・CC にいるときだけ、その側の札を小さく添える（差出人の側は丸い印で見えるので出さない）
      if (ak !== 'team') party = sd.filter(x => x !== ak).map(x => tag(x, SIDE_TAG[x][0] + ' ' + SIDE_TAG[x][1], '宛先・CC に' + SIDE_TAG[x][1] + 'もいます')).join('');
      { const mx = mixOf(m); if (mx) party += tag('mix', '🔀 混在', mx.inQuote ? 'このメールの引用の中に、お客様と業者（代理店・サブコン）の両方が入っています' : 'このメールに、お客様と業者（代理店・サブコン）の両方が入っています'); }
      if (window.OpsLabels && ml.from) party += window.OpsLabels.chipsHtml(ml.from, { max: 2 });   // 🏷 ラベル（2 つまで）
      const ug = typeof window.opsUrgentOf === 'function' ? window.opsUrgentOf(Object.assign({ target: S.target }, m), { withAck: true }) : null;
      if (ug && !ug.ack) cls += ' is-urg';
      if (care) cls += ' is-care';
      if (care) st = tag('care', '⚠ 注意', '注意があります');
      else if (ug && !ug.ack) st = tag('urg', '🔥 急ぎ', '急ぎ');
      else if (doneOf(m)) st = tag('done', '✓ 対応した', '対応済み');
      else if (strayNow(m)) st = tag('stray', '🔀 別の案件？', '別の案件のメールかもしれません');
      else if (ackM(m)) st = tag('ack', '🙏 お礼', 'お礼・了解だけのメール');
      else if (ml.pw) st = tag('pw', '🔑 パスワード', 'パスワードのお知らせのメール（AI には渡していません）');
      else if (ml.moved) st = tag('moved', '🔀 移した', '別の案件のチャットから移しました');
    }
    if (S._dr && S._dr.id === m.id) { st = tag('draft', '📝 下書き', 'このメールへの書きかけの下書きがあります'); cls += ' has-draft'; }
    const clip = (ml.files || []).some(f => f && f.enc) ? ' <span class="omc-ix-clip is-enc" title="鍵付き ZIP の添付あり（AI は中身を読めません）" aria-label="鍵付き ZIP の添付あり">🔒📎</span>'
      : (ml.files || []).some(f => f && !f.inl && !isImgFile(f)) ? ' <span class="omc-ix-clip" title="添付あり" aria-label="添付あり">📎</span>' : '';
    // 🖼 画像の札（本文に貼られた画像＋添付の画像・ロゴくらいの小さい画像と前のメールと同じ画像は数えない・2026-12）
    const nImg = (ml.files || []).filter(f => f && f.inl).length + attImgIdx(m).length;
    const imgTag = nImg ? ' <span class="omc-ix-img" title="画像 ' + nImg + ' 枚" aria-label="画像 ' + nImg + ' 枚">🖼 ' + nImg + '</span>'
      : (ml.files || []).some(f => f && !f.inl && isImgFile(f)) && !clip ? ' <span class="omc-ix-clip" title="添付あり" aria-label="添付あり">📎</span>' : '';
    if (isNew) cls += ' is-new';
    if (sel) cls += ' is-sel';
    return '<button type="button" class="' + cls + '" role="listitem" data-omc="sel" data-id="' + esc(m.id) + '" aria-current="' + (sel ? 'true' : 'false') + '">' +
      '<span class="omc-ix-dot" aria-hidden="true"></span>' + av +
      '<span class="omc-ix-r1"><span class="omc-ix-who">' + who + '</span>' + st + (m.kind === 'mail' ? '<span class="omc-ix-rpl" data-rpl-ix="' + esc(m.id) + '" hidden></span>' : '') + '<time class="omc-ix-t">' + esc(tShort(ml.date || m.created_at)) + '</time></span>' +
      (m.kind !== 'note' ? '<span class="omc-ix-sub">' + esc(sub || '（件名なし）') + clip + imgTag + '</span>' : '') +
      '<span class="omc-ix-pv">' + party + '<span class="omc-ix-pvt">' + esc(call ? window.OpsCall.preview(call) : firstLine(m.body)) + '</span></span></button>';
  }
  const selLi = () => S.sel ? $('omcList').querySelector('.omc-m[data-id="' + (window.CSS && CSS.escape ? CSS.escape(S.sel) : S.sel) + '"]') : null;
  // 一覧の行を押す：右（狭い画面では全文の画面）にその 1 通を出す
  function selectItem(id) {
    if (!id) return;
    if (S.comp && S.comp.re && S.comp.re !== id) { /* 書きかけの返信はそのまま（元のメールは S.comp.re で覚えている） */ }
    S.sel = id; S.det = true; render(true);
    const ix = $('omcIdx').querySelector('.omc-ix.is-sel'); if (ix && ix.scrollIntoView) ix.scrollIntoView({ block: 'nearest' });
  }
  window.opsMailSelect = selectItem;
  // 📭 メールが 0 通のとき（2026-12・Design 62）：読む欄の真ん中にアドレスとコピー
  function emptyHtml() {
    const a = S.box && S.box.active ? addrOf(S.box) : '';
    return '<div class="omc-zero"><div class="omc-zero-ic" aria-hidden="true">📭</div><b>まだメールはありません</b>' +
      (a ? '<p>上のアドレスを、お客様・代理店へのメールの CC に入れると、ここに届きます。</p><div class="omc-zero-a"><code>' + esc(a) + '</code><button type="button" class="opm-btn" data-omc="copy">コピー</button></div>'
        : S.box && !S.box.active ? '<p>このアドレスは止めています。上の［また受け取る］で、また届くようになります。</p>'
        : S.box ? '<p>受け取り用のドメインが設定されると、アドレスが出ます（管理者の作業）。</p>'
        : '<p>上の［✉️ アドレスを発行］でこの案件のアドレスを作り、お客様・代理店へのメールの CC に入れると、ここに届きます。</p>') + '</div>';
  }
  const SKEL = '<div class="omc-skel" aria-hidden="true">' + '<div class="omc-skel-r"><i></i><i></i><i></i></div>'.repeat(3) + '</div><p class="omc-empty omc-skel-t" role="status">読み込み中…</p>';
  function render(scroll) {
    if (window.OpsSender && window.OpsSender.setRoles && S.target) window.OpsSender.setRoles(S.target, S.box && S.box.roles);   // 🎭 この案件での役（宛先の札・混ざる警告・AI の自動書き込みにも）
    if (!$('omcModal') || $('omcModal').hidden) return;
    const box = $('omcModal').querySelector('.omc-box'), one = onePane();
    $('omcAddr').innerHTML = addrHtml();
    $('omcCfg').innerHTML = cfgHtml();
    { const se = $('omcSum'), sh = sumHtml(); se.innerHTML = sh; se.hidden = !sh; }   // 📝 見出しは一言の 1 行だけ（中身はまとめタブ）
    { const th = tabsHtml(), te = $('omcTabs'); te.innerHTML = th; te.hidden = !th; }
    // 🔁 メールのラリー数（ops-rally.js・2026-12）：お礼・了解だけ・別の案件らしいメールを除いた、話が進んだメールの数
    { const re = $('omcRally'); if (re) { const st = window.OpsRally && !S.loading && !S.err ? window.OpsRally.count(S.list, S.target) : null; re.innerHTML = st && st.n ? '<span class="ops-rally" title="' + esc(window.OpsRally.title(st)) + '">🔁 ラリー ' + st.n + '</span>' : ''; } }
    if (S.tab === 'sum' && !S.loading && !S.missing && !S.err && !sumHas()) S.tab = 'chat';
    const isDocs = S.tab === 'docs' && !!window.OpsDocs, isSum = S.tab === 'sum' && sumHas(), isHist = (S.tab === 'hist' || isDocs || isSum) && !S.loading && !S.missing && !S.err;   // 📎 書類・📝 まとめも 1 列の形
    box.classList.toggle('is-sumt', isSum && isHist);
    box.classList.toggle('is-hist', isHist);
    S._dr = draftInfo();   // 📝 下書き（一覧の上の帯・元のメールの札）
    SIDE_C = new Map(); MIX_C = new Map();
    // 形（mode）：load＝読み込み中／err＝ログインなし・準備前・失敗／hist＝変更履歴／zero＝0 通／none＝絞り込みで 0 通／read＝1 通を読む
    let mode, h = '', sideBar = '', ix = '', shown = [], vis = null;
    if (S.loading) { mode = 'load'; ix = SKEL; }
    else if (S.err === 'login') { mode = 'err'; h = '<p class="omc-empty">ログインすると、チャットを見られます。</p>'; }
    else if (S.missing) { mode = 'err'; h = '<p class="omc-empty">サーバー側の準備（表の作成）がまだです。管理者が docs/sql/ops-mail.sql を Supabase で実行すると使えます。</p>'; }
    else if (S.err) { mode = 'err'; h = '<p class="omc-empty is-err">読み込めませんでした：' + esc(S.err) + '</p>'; }
    else if (isHist) { mode = 'hist'; h = isSum ? sumTabHtml() : isDocs ? window.OpsDocs.tabHtml(S.list, { target: S.target }) : histHtml(); }
    else if (!S.list.length) { mode = 'zero'; h = emptyHtml(); ix = '<div class="omc-ix-zero">' + emptyHtml() + '</div>'; }
    // 並びは新しい順（最新が上）。S.list は古い順のまま持ち、描くときだけ逆にする
    else {
      // ✉ 新着の線：開く前に読んだ時刻より新しい社外のメールの、いちばん古いものの下に引く
      const rb = S.readBefore || 0, isNew = m => rb && m.kind === 'mail' && Date.parse(m.created_at || '') > rb && !teamMail(m) && !doneOf(m) && !ackM(m);
      const all = S.list.slice().reverse(), v = viewNow();
      sideBar = sidesBarHtml(isNew);
      shown = (!sideBar || v === 'all') ? all : all.filter(m => inSide(m, v));
      if (!shown.length) { mode = 'none'; ix = '<div class="omc-ix-none"><p>この絞り込みのメールはありません</p><button type="button" class="opm-btn" data-omc="view" data-v="all">すべてを見る</button></div>'; }
      else {
        mode = 'read';
        const nNew = shown.filter(isNew).length;
        let last = -1; if (nNew) shown.forEach((m, i) => { if (isNew(m)) last = i; });
        // 選んでいる 1 通：無い・絞り込みで消えたときは、いちばん新しいメール（無ければ書き込み）
        if (!shown.some(m => m.id === S.sel)) { const f = shown.find(m => m.kind !== 'note' && !ackM(m)) || shown.find(m => m.kind !== 'note') || shown[0]; S.sel = f ? f.id : ''; }   // お礼・了解だけのものは後回し
        h = '<ol class="omc-ul">' + shown.map((m, i) => (m.kind === 'mail' ? mailHtml(m) : m.kind === 'sent' ? sentHtml(m) : noteHtml(m)) +
          (i === last ? '<li class="omc-newline" role="separator"><span>ここから上が新しいメール（' + nNew + ' 通）</span></li>' : '')).join('') + '</ol>';
        // 🙏 お礼・了解だけのメールは、いちばん新しいものの場所に 1 行（押すと開く）。選んでいるものは畳んでも出す
        const acks = shown.filter(ackM), ackAt = acks.length ? shown.indexOf(acks[0]) : -1;
        const fold = acks.length ? '<button type="button" class="omc-ix omc-ix-ack' + (S.ackOpen ? ' is-open' : '') + '" data-omc="acktog" aria-expanded="' + !!S.ackOpen + '"><span class="omc-ix-ack-t">🙏 お礼・了解だけのメール ' + acks.length + ' 通 ' + (S.ackOpen ? '▾' : '▸') + '</span><small>新着・通知には数えません ・ 押すと' + (S.ackOpen ? '畳む' : '開く') + '</small></button>' : '';
        vis = shown.filter(m => S.ackOpen || !ackM(m) || m.id === S.sel);
        ix = shown.map((m, i) => (i === ackAt ? fold : '') + (vis.includes(m) ? ixHtml(m, isNew(m)) : '') + (i === last ? '<div class="omc-ix-new" role="separator"><span>ここから上が新しいメール（' + nNew + ' 通）</span></div>' : '')).join('');
      }
    }
    S.order = (vis || shown).map(m => m.id);
    if (mode === 'read' || mode === 'none' || mode === 'zero') ix = draftBarHtml(S._dr) + ix;
    { const se = $('omcSides'); if (se) { se.innerHTML = isHist ? '' : sideBar; se.hidden = isHist || !sideBar; } }
    { const nb = $('omcNewBtn'); if (nb) { nb.hidden = !canSend() || mode === 'err' || mode === 'load' || isHist; const pc = olPC(); nb.textContent = pc ? '✉ 新規（Outlook）' : '✉ 新規'; nb.title = pc ? 'Outlook で新しいメールを書きます（CC に案件のアドレスが入ります）' : '社外へ新しいメールを書きます'; } }
    olCheck();
    rplMine();
    const read = mode === 'read', two = mode !== 'err' && mode !== 'hist';
    if (!read) S.det = false;
    const comp = !!(S.comp && canSend());
    box.classList.toggle('is-two', two);
    box.classList.toggle('is-read', read);
    box.classList.toggle('is-one', one);
    paintBig();
    box.classList.toggle('is-det', two && one && (read && !!S.det || comp));
    box.classList.toggle('is-load', mode === 'load');
    box.classList.toggle('is-zero', mode === 'zero');
    box.classList.toggle('is-comp', comp);
    box.classList.toggle('is-comp-re', comp && !!S.comp.re && S.comp.re === S.sel && read);
    box.classList.toggle('is-comp-new', comp && !S.comp.re);
    box.classList.toggle('is-orig-open', !!S.origOpen);
    box.classList.toggle('is-hpop', S.hpop === 'addr');
    box.classList.toggle('is-hmenu', S.hpop === 'menu');
    { const I = $('omcIdx'), t0 = I.scrollTop; I.innerHTML = ix; I.scrollTop = t0; }
    // 狭い画面の全文：［‹ 一覧］・「2 / 5」・［∧］［∨］（一覧の並びで前後へ）
    { const R = $('omcRbar'), i = S.order.indexOf(S.sel), n = S.order.length;
      R.hidden = !(read && one && S.det);
      R.innerHTML = '<button type="button" class="opm-btn omc-back" data-omc="back">‹ 一覧</button>' +
        (i >= 0 ? '<span class="omc-pos">' + (i + 1) + ' / ' + n + '</span>' : '') +
        '<button type="button" class="opm-btn omc-nav-b" data-omc="prev" aria-label="前のメール（一覧の上）" title="前のメール（一覧の上）"' + (i <= 0 ? ' disabled' : '') + '>∧</button>' +
        '<button type="button" class="opm-btn omc-nav-b" data-omc="next" aria-label="次のメール（一覧の下）" title="次のメール（一覧の下）"' + (i < 0 || i >= n - 1 ? ' disabled' : '') + '>∨</button>'; }
    // スクロールするのは、ふだんは読む欄（#omcList）、スマホでは画面全体（.omc-box）
    const L = $('omcList'), SC = getComputedStyle(L).overflowY === 'visible' ? (L.closest('.omc-rpane') && getComputedStyle(L.closest('.omc-rpane')).overflowY !== 'visible' ? L.closest('.omc-rpane') : (L.closest('.omc-box') || L)) : L;
    const top0 = SC.scrollTop, sh0 = SC.scrollHeight;
    // 📎 書類のタブ：描き直しても、打った検索の言葉・選んだ札をそのまま（欄にカーソルがあれば戻す）
    const dq0 = L.querySelector('[data-odoc-scope="case"]'), dqf = dq0 && document.activeElement && document.activeElement.matches && document.activeElement.matches('[data-odoc-q]');
    if (dq0) { const q = dq0.querySelector('[data-odoc-q]'), on = dq0.querySelector('.odoc-fchip.is-on'); S.docQ = { q: q ? q.value : '', l: on ? on.getAttribute('data-l') || '' : '' }; }
    // 📝 まとめタブ：直している間・質問を打っている間・作業を選んでいる間は作り直さない（打った文・カーソルを消さない）
    const ae = document.activeElement, keepSum = mode === 'hist' && S.tab === 'sum' && !S.askForce && L.querySelector('.omc-sumt') &&
      ((S.sumEdit && L.querySelector('.omc-sum-ed')) || (ae && L.contains(ae) && (ae.id === 'omcAskQ' || ae.matches('[data-sumpick]'))));
    S.askForce = false;
    if (!keepSum) L.innerHTML = h;
    { const sc = L.querySelector('[data-odoc-scope="case"]');
      if (sc && S.docQ && (S.docQ.q || S.docQ.l)) {
        const q = sc.querySelector('[data-odoc-q]'); if (q) q.value = S.docQ.q;
        const ch = Array.from(sc.querySelectorAll('.odoc-fchip')).find(x => (x.getAttribute('data-l') || '') === S.docQ.l); if (ch) sc.querySelectorAll('.odoc-fchip').forEach(x => x.classList.toggle('is-on', x === ch));
        window.OpsDocs.applyFilter(sc);
        if (dqf && q) { q.focus(); try { q.setSelectionRange(q.value.length, q.value.length); } catch (e) { /* 何もしない */ } }
      } }
    if (read) { const li = selLi(); if (li) li.classList.add('is-sel'); }
    // 開いた・書いた・送ったとき、いちばん上を見ていたときは先頭へ。
    // 読んでいる途中に描き直したときは、上に増えたぶんだけずらして、読んでいる場所を動かさない（一覧と読む欄の形では、選んだ 1 通しか見えないので動かさない）
    if (scroll || top0 < 40) SC.scrollTop = 0;
    else if (!read) SC.scrollTop = top0 + Math.max(0, SC.scrollHeight - sh0);
    else SC.scrollTop = top0;
    const sendOk = !S.loading && !S.missing && !S.err;
    // 💬 チームへのメモ（社内だけ・2026-12・Design 62）：見出しと、入力欄の中の［メモを残す］
    if (!$('omcIn')) $('omcSend').innerHTML = '<div class="omc-send-h">💬 チームへのメモ <small>社内だけ・メールでは送られません</small></div>' +
      '<div class="omc-send-in">' + (window.OpsCall ? '<button type="button" class="opm-btn omc-call-btn" data-ocall="open" title="電話で話したことを「だれと・決まったこと・次にやること」で残す（社内だけ・次にやることは作業カードにできます）">📞<span class="omc-call-l"> 電話メモ</span></button>' : '') + '<textarea id="omcIn" rows="1" maxlength="' + NOTE_MAX + '" aria-label="チームへのメモ（社内だけ）"></textarea>' +
      '<button type="button" class="opm-btn" data-omc="send" title="Ctrl＋Enter でも残せます"><span class="omc-pc-only">メモを残す</span><span class="omc-ph-only">残す</span></button></div>';
    $('omcIn').placeholder = one ? '💬 チームへのメモ（社内だけ）' : 'お客様に電話で確認済み など';
    $('omcIn').disabled = !sendOk; $('omcSend').querySelector('[data-omc="send"]').disabled = !sendOk || S.busy;
    renderComp();
    loadImgs();   // 🖼 本文に貼られた画像
    rplPaint();   // 👀 ✍ ほかのメンバー
  }
  // ---- 👀 ✍ 返信中の人をほかのメンバーに知らせる（2026-12・js/quote/ops-replying.js）----
  // 自分がアプリで書いているもの（新しいメール・どのメールへの返信か）を知らせる。転送は「新しいメール」と同じ扱い
  function rplMine() {
    const RP = window.OpsReplying; if (!RP) return;
    RP.setMine(S.comp && canSend() ? (S.comp.re || 'new') : '');
  }
  const hm = t => { const d = new Date(t); if (isNaN(d)) return ''; return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  function rplLine(x, raw) {
    const san = n => (raw ? String(n || '') : esc(n)) + 'さん';
    return x.via === 'outlook' ? '✉ ' + san(x.name) + 'が Outlook で返信中' + (hm(x.at) ? '（' + hm(x.at) + '〜）' : '') : '✍ ' + san(x.name) + 'が返信を書いています';
  }
  function rplPaint() {
    const RP = window.OpsReplying, root = $('omcModal'); if (!RP || !root || root.hidden) return;
    const busy = !S.loading && !S.err && !S.missing;
    // 見出し：👀 見ている人・✍ 新しいメールを書いている人
    { const w = $('omcWho'), oth = busy ? RP.others() : [], nw = oth.filter(p => p.comp === 'new');
      let t = '';
      const san = n => esc(n) + 'さん';
      if (oth.length) t = '<span class="omc-who-see" title="' + esc(oth.map(p => p.name).join('、')) + ' もこのチャットを開いています">👀 ' + oth.map(p => san(p.name)).join('・') + 'も見ています</span>';
      if (nw.length) t += '<span class="omc-who-new">✍ ' + nw.map(p => san(p.name)).join('・') + 'が新しいメールを書いています</span>';
      if (w) { w.innerHTML = t; w.hidden = !t; } }
    // メールごと：✍ アプリで書いている／✉ Outlook で返信中（対応済みのメールには出さない）
    root.querySelectorAll('[data-rpl],[data-rpl-ix]').forEach(el => {
      const id = el.dataset.rpl || el.dataset.rplIx, m = S.list.find(x => x.id === id);
      const l = busy && m && !doneOf(m) ? RP.replyingTo(id) : [];
      if (el.dataset.rpl) { el.innerHTML = l.map(x => '<span class="omc-rpl-i is-' + x.via + '">' + rplLine(x) + '</span>').join(''); el.hidden = !l.length; }
      else { el.textContent = l.length ? (l.some(x => x.via === 'app') ? '✍' : '✉') + ' 返信中' : ''; el.title = l.map(x => x.name + 'さん（' + (x.via === 'outlook' ? 'Outlook' : 'アプリ') + '）').join('、'); el.hidden = !l.length; }
    });
  }
  if (window.OpsReplying) window.OpsReplying.onChange(rplPaint);
  // 同じメールに返信しようとしたとき、ほかのメンバーが返信中なら確かめる（止めはしない）
  async function rplGuard(id) {
    const RP = window.OpsReplying, m = id ? S.list.find(x => x.id === id) : null;
    if (!RP || !m || doneOf(m)) return true;
    const l = RP.replyingTo(id); if (!l.length) return true;
    const who = l.map(x => x.name + 'さん').filter((v, i, a) => a.indexOf(v) === i).join('・');
    const lines = l.map(x => rplLine(x, true)).concat(['同じメールに二重に返信しないよう、声をかけてから進めると安心です。急ぎなら、このまま続けられます。']);
    return typeof window.uiConfirm === 'function' ? !!(await window.uiConfirm({ title: who + 'が返信中です。続けますか？', lines, okLabel: '続けて返信する' })) : window.confirm(who + 'が返信中です。続けますか？');
  }
  // ---- 操作 ----
  async function issue() {
    const c = client(); if (!c || S.busy) return;
    S.busy = true; render();
    try {
      const { data, error } = await boxQ(cols => c.from('ops_mailboxes').insert({ target: S.target }).select(cols));
      if (error && error.code === '23505') { await load(); }
      else if (error) toast('発行できませんでした：' + (error.message || error.code), 'error');
      else { S.box = (data || [])[0] || null; S.flash = domain() ? 'アドレスを発行しました。［📋 コピー］でメールの CC に入れてください。' : ''; }
    } catch (e) { toast('発行できませんでした', 'error'); }
    S.busy = false; render();
  }
  async function setActive(v) {
    const c = client(); if (!c || !S.box || S.busy) return;
    if (!v) {
      const okk = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'このアドレスを止めますか？', lines: ['このアドレスに届いたメールは、チャットに書き写さなくなります。', 'あとで「また受け取る」で戻せます。'], okLabel: '止める', danger: true }) : window.confirm('このアドレスを止めますか？');
      if (!okk) return;
    }
    S.busy = true; render();
    const { data, error } = await boxQ(cols => c.from('ops_mailboxes').update({ active: !!v }).eq('token', S.box.token).select(cols));
    if (error) toast('変更できませんでした：' + (error.message || error.code), 'error');
    else if (Array.isArray(data) && !data.length) toast('変更できませんでした（権限がありません）', 'error');
    else S.box = Object.assign({}, S.box, { active: !!v });
    S.busy = false; S.flash = ''; render();
  }
  async function trust(addr) {
    const c = client(); addr = String(addr || '').trim().toLowerCase();
    if (!c || !S.box || !addr) return;
    const okk = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'この差出人を信頼しますか？', lines: [addr + ' からのメールに「未確認の差出人」の印を付けなくなります（この案件だけ）。', '送り主のサーバーの確認（SPF・DKIM・DMARC）に通らないメールは、信頼していても「未確認」のままです。'], okLabel: '信頼する' }) : window.confirm(addr + ' を信頼しますか？');
    if (!okk) return;
    const tr = (S.box.trusted || []).concat(addr);
    const { data, error } = await boxQ(cols => c.from('ops_mailboxes').update({ trusted: tr }).eq('token', S.box.token).select(cols));
    if (error) { toast('変更できませんでした：' + (error.message || error.code), 'error'); return; }
    if (Array.isArray(data) && !data.length) { toast('変更できませんでした（権限がありません）', 'error'); return; }
    S.box = Object.assign({}, S.box, { trusted: tr });
    render();
  }
  async function send() {
    const c = client(), inp = $('omcIn'); if (!c || !inp || S.busy) return;
    const body = inp.value.trim(); if (!body) { inp.focus(); return; }
    S.busy = true; render();
    try {
      const { data, error } = await c.from('ops_chat').insert({ target: S.target, kind: 'note', body: body.slice(0, NOTE_MAX) }).select('id,kind,body,mail,created_by,created_at');
      if (error) toast('送れませんでした：' + (error.message || error.code), 'error');
      else {
        (data || []).forEach(r => { if (!S.list.some(x => x.id === r.id)) S.list.push(r); });
        inp.value = '';
        if (typeof window.mentionNotify === 'function') window.mentionNotify({ src: 'chat', target: S.target, refId: (data && data[0] && data[0].id) || '', body, label: S.title });   // 🔔 @名前 の相手に知らせる（js/mentions.js）
      }
    } catch (e) { toast('送れませんでした', 'error'); }
    S.busy = false; render(true);
    const i2 = $('omcIn'); if (i2) i2.focus();
  }
  // 📞 電話メモ（js/quote/ops-call.js）が書き込みを足した：開いている同じ案件のチャットへすぐ出し、帯の件数も読み直す
  window.opsMailNoteAdded = function (r) {
    if (!r || !r.target) return;
    if ($('omcModal') && !$('omcModal').hidden && r.target === S.target && !S.list.some(x => x.id === r.id)) { S.list.push(r); S.sel = r.id; render(true); }
    CNT.delete(r.target); loadCount(r.target);
  };
  window.opsMailTarget = () => ($('omcModal') && !$('omcModal').hidden ? { target: S.target, title: S.title } : null);
  async function del(id) {
    const c = client(); if (!c) return;
    const okk = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'この書き込みを消しますか？', lines: ['この書き込みをチャットから消します。'], irreversible: '消すと元に戻せません。', okLabel: '消す', danger: true }) : window.confirm('この書き込みを消しますか？');
    if (!okk) return;
    const { error } = await c.from('ops_chat').delete().eq('id', id);
    if (error) { toast('消せませんでした：' + (error.message || error.code), 'error'); return; }
    S.list = S.list.filter(x => x.id !== id); render();
  }
  async function openFile(id, i) {
    const c = client(), m = S.list.find(x => x.id === id), f = m && m.mail && (m.mail.files || [])[i];
    if (!c || !f) return;
    // ブラウザで見られない種類（Excel・Word・ZIP など）は、新しいタブを開かずに元の名前でダウンロードする（2026-12）
    //   以前は空のタブが残り、保存される名前も置き場の名前（1_file.xlsx など）になっていた
    if (!/^(pdf|png|jpe?g|gif|webp|bmp|svg|txt)$/.test(extOf(f.n))) {
      try {
        const { data, error } = await c.storage.from(BUCKET).createSignedUrl(f.p, 300, { download: String(f.n || 'file') });
        if (error || !data) throw error || new Error('no url');
        const a = document.createElement('a'); a.href = data.signedUrl; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
        toast('ダウンロードしました：' + f.n, 'info');
      } catch (e) { toast('ファイルを開けませんでした', 'error'); }
      return;
    }
    const w = window.open('', '_blank');
    try {
      const { data, error } = await c.storage.from(BUCKET).createSignedUrl(f.p, 300);
      if (error || !data) throw error || new Error('no url');
      if (w) w.location.href = data.signedUrl; else window.open(data.signedUrl, '_blank', 'noopener');
    } catch (e) { if (w) w.close(); toast('ファイルを開けませんでした', 'error'); }
  }
  async function copyAddr() {
    const a = addrOf(S.box); if (!a) return;
    try { await navigator.clipboard.writeText(a); } catch (e) {
      try { const t = document.createElement('textarea'); t.value = a; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); } catch (e2) { /* 何もしない */ }
    }
    S.flash = 'コピーしました：' + a; render();
  }
  function toast(msg, kind) { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(msg, kind || 'info', 3500); else console.warn(msg); }

  // 見出しの小窓（✉ アドレス・⋯ 履歴と設定・⚙）は、外を押すと閉じる
  function popClose(keep) {
    let ch = false;
    if (S.hpop && keep !== 'h') { S.hpop = ''; ch = true; }
    if (S.cfgOpen && keep !== 'c') { S.cfgOpen = false; ch = true; }
    if (ch && $('omcModal') && !$('omcModal').hidden) {
      const bx = $('omcModal').querySelector('.omc-box'); bx.classList.remove('is-hpop', 'is-hmenu');
      const c = $('omcCfg') && $('omcCfg').querySelector('.omc-cfg'); if (c) { c.classList.remove('is-open'); const cb = c.querySelector('.omc-cfg-b'); if (cb) cb.setAttribute('aria-expanded', 'false'); }
    }
  }
  function moveSel(d) {
    const o = S.order || [], i = o.indexOf(S.sel), j = i + d;
    if (i < 0 || j < 0 || j >= o.length) return;
    selectItem(o[j]);
    const bx = $('omcModal').querySelector('.omc-box'); if (bx && getComputedStyle(bx).overflowY !== 'visible') bx.scrollTop = 0;
  }
  // 👆 スマホで 1 通を読んでいるとき、上下に引っ張って前後のメールへ（2026-12・ユーザーの選択「上下だけにする」）：
  //   本文のいちばん下まで読んだあと、もう一度上へ引っ張る＝次のメール（［∨］と同じ）、
  //   いちばん上でもう一度下へ引っ張る＝前のメール（［∧］と同じ）。
  //   指を置いたときに端にいたときだけ数える（読み進めるスクロールの勢いでは移らない）。80px 以上引っ張ると札が「離すと…」に変わり、離すと移る。
  //   入力欄・横に動かせる表や引用の中・文字を選んでいる間は数えない。最初／最後のメールでは何もしない。
  (function pull() {
    const MIN = 80; let T = null;
    const box = () => { const m = $('omcModal'); return m && !m.hidden ? m.querySelector('.omc-box') : null; };
    const on = b => b && b.classList.contains('is-read') && b.classList.contains('is-one') && b.classList.contains('is-det') && !b.classList.contains('is-comp');
    const scroller = (L, b) => { for (let el = L; el; el = el.parentElement) { const oy = getComputedStyle(el).overflowY; if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) return el; if (el === b) break; } return null; };
    const hScroll = (el, stop) => { for (; el && el !== stop; el = el.parentElement) { const cs = getComputedStyle(el); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 2) return true; } return false; };
    const tip = () => { let t = $('omcPull'); if (!t) { t = document.createElement('div'); t.id = 'omcPull'; t.className = 'omc-pull'; t.setAttribute('aria-hidden', 'true'); $('omcModal').appendChild(t); } return t; };
    const hide = () => { const t = $('omcPull'); if (t) t.className = 'omc-pull'; };
    const show = (d, go, k) => { const t = tip(); t.className = 'omc-pull is-on ' + (d > 0 ? 'is-next' : 'is-prev') + (go ? ' is-go' : ''); t.textContent = d > 0 ? (go ? '↑ 離すと次のメール' : '↑ 引っ張ると次のメール') : (go ? '↓ 離すと前のメール' : '↓ 引っ張ると前のメール'); t.style.setProperty('--pull', Math.round(k * 100) + '%'); };
    const reset = L => { if (!L) return; L.style.transition = 'transform .18s ease-out'; L.style.transform = ''; setTimeout(() => { L.style.transition = ''; }, 200); };
    document.addEventListener('touchstart', e => {
      T = null; hide();
      const b = box(); if (!on(b) || e.touches.length !== 1) return;
      const L = $('omcList'), t = e.target; if (!L || !t || !t.closest || !L.contains(t)) return;
      if (t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]') || hScroll(t, L)) return;
      const sc = scroller(L, b), o = S.order || [], i = o.indexOf(S.sel);
      const top = !sc || sc.scrollTop <= 1, bot = !sc || sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2;
      T = { y: e.touches[0].clientY, x: e.touches[0].clientX, L, sc, top: top && i > 0, bot: bot && i >= 0 && i < o.length - 1, dir: 0 };
      if (!T.top && !T.bot) T = null;
    }, { passive: true });
    document.addEventListener('touchmove', e => {
      if (!T || e.touches.length !== 1) return;
      const p = e.touches[0], dy = p.clientY - T.y, dx = p.clientX - T.x;
      if (!T.dir) { if (Math.abs(dy) < 10) return; T.dir = Math.abs(dy) > Math.abs(dx) ? (dy < 0 ? 1 : -1) : 9; }
      if (T.dir === 9 || (T.dir > 0 && !T.bot) || (T.dir < 0 && !T.top)) { T.dir = 9; return; }
      const sel = window.getSelection && window.getSelection(); if (sel && !sel.isCollapsed) { T.dir = 9; reset(T.L); hide(); return; }
      // 端からもう一度引っ張っているか（途中でスクロールが戻ったら数えない）
      if (T.sc && (T.dir > 0 ? T.sc.scrollTop + T.sc.clientHeight < T.sc.scrollHeight - 2 : T.sc.scrollTop > 1)) { T.dir = 9; reset(T.L); hide(); return; }
      const d = T.dir > 0 ? -dy : dy; if (d <= 0) { T.L.style.transform = ''; hide(); return; }
      T.L.style.transition = ''; T.L.style.transform = 'translateY(' + Math.round((T.dir > 0 ? -1 : 1) * Math.min(d, 160) * 0.35) + 'px)';
      show(T.dir, d >= MIN, Math.min(1, d / MIN));
    }, { passive: true });
    document.addEventListener('touchend', e => {
      const s = T; T = null; if (!s) return;
      reset(s.L); hide();
      if (!(s.dir === 1 || s.dir === -1) || !e.changedTouches || !e.changedTouches[0]) return;
      const dy = e.changedTouches[0].clientY - s.y, d = s.dir > 0 ? -dy : dy;
      if (d < MIN || !on(box())) return;
      moveSel(s.dir);
    }, { passive: true });
    document.addEventListener('touchcancel', () => { if (T) reset(T.L); T = null; hide(); }, { passive: true });
  })();
  document.addEventListener('click', e => {
    if ($('omcModal') && !$('omcModal').hidden && e.target && e.target.closest) {
      const inH = e.target.closest('.omc-hpop, .omc-hmenu, [data-omc="hpop"], [data-omc="hmenu"]'), inC = e.target.closest('.omc-cfg');
      popClose(inH ? 'h' : inC ? 'c' : '');
      if (!e.target.closest('.omc-more')) document.querySelectorAll('#omcModal details.omc-more[open]').forEach(d => { d.open = false; });
      if (!e.target.closest('.omc-tb-pop') && window.OpsMailEditor) window.OpsMailEditor.closePops();
    }
    const b = e.target && e.target.closest ? e.target.closest('[data-omc]') : null; if (!b || b.disabled) return;
    const a = b.dataset.omc;
    if (a === 'open' && b.closest('#ourgPop')) window.opsMailFrom = { src: 'urgent', t: b.dataset.t, at: Date.now() };   // 🔥 急ぎの一覧から
    if (a === 'open') { const bar = b.closest('.omc-bar'); open(b.dataset.t, bar ? bar.dataset.title : (b.dataset.title || '')); }
    else if (a === 'qissue') qIssue(b.dataset.t);
    else if (a === 'qcopy') qCopy(b.dataset.t, b);
    else if (a === 'done' || a === 'undone') { if (typeof window.opsUrgentAck === 'function') { b.disabled = true; window.opsUrgentAck(b.dataset.id, a === 'undone').then(ok => { if (!ok) b.disabled = false; }); } }
    else if (a === 'urgack' || a === 'urgundo') { if (typeof window.opsUrgentAck === 'function') { b.disabled = true; window.opsUrgentAck(b.dataset.id, a === 'urgundo').then(ok => { if (!ok) b.disabled = false; }); } }
    else if (a === 'close') close();
    else if (a === 'big') setBig(!bigOn());
    else if (a === 'goback') { const f = S.back && S.back.back; S.back = null; paintBack(); if (f) f(); else if (!isDock()) close(); }
    else if (a === 'fromback') { const src = S.from; if (!isDock()) close(); setTimeout(() => { const f = src === 'urgent' ? window.opsUrgentOpenPop : window.opsNewOpenPop; if (typeof f === 'function') f(); }, 0); }
    else if (a === 'fromnext') { window.opsMailFrom = { src: S.from, t: b.dataset.t, at: Date.now() }; open(b.dataset.t, b.dataset.title || ''); }
    else if (a === 'issue') issue();
    else if (a === 'famset') famSet(b.dataset.id, b.dataset.key, b.dataset.to, b);
    else if (a === 'case') openCase();
    else if (a === 's1open') { if (S.split1) open('j:' + S.split1.id, S.split1.title); }
    else if (a === 's1move') s1Move();
    else if (a === 'qs1open') { const r = QB.get(b.dataset.t); if (r && r.split1) open('j:' + r.split1.id, r.split1.title); }
    else if (a === 'qs1move') { const r = QB.get(b.dataset.t); if (r && r.split1) window.opsMailSplitMove(b.dataset.t, 'j:' + r.split1.id, { title: r.split1.title, kind: r.split1.kind, ask: true }).then(() => window.opsMailQuoteLoad(b.dataset.t)).then(() => qRepaint(b.dataset.t)); }
    else if (a === 'active') setActive(b.dataset.v === '1');
    else if (a === 'copy') copyAddr();
    else if (a === 'trust') trust(b.dataset.v);
    else if (a === 'send') send();
    else if (a === 'del') del(b.dataset.id);
    else if (a === 'file') openFile(b.dataset.id, +b.dataset.i);
    else if (a === 'imgai') imgAi(b.dataset.id, +b.dataset.i);
    else if (a === 'ocrcopy') ocrCopy(b.dataset.id, +b.dataset.i);
    else if (a === 'ocrimp') ocrImport(b.dataset.id, +b.dataset.i);
    else if (a === 'aiapply') aiApplyNow(b.dataset.id);
    else if (a === 'mtadd' || a === 'mtdrop' || a === 'mtundo') mailTaskAct(a, b.dataset.id, +b.dataset.i, b);
    else if (a === 'eimp') importMail(b.dataset.id);
    else if (a === 'aioff') setAiOff(b.dataset.v === '1');
    else if (a === 'reg') { S.reg = S.reg === b.dataset.id ? '' : b.dataset.id; S.regField = ''; S.regNew = false; S.regCo = null; S.regName = null; render(); }
    else if (a === 'regx') { S.reg = ''; render(); }
    else if (a === 'role') { S.role = S.role === b.dataset.id ? '' : b.dataset.id; S.roleScope = ''; render(); }
    else if (a === 'rolex') { S.role = ''; render(); }
    else if (a === 'roleset') roleSet(b.dataset.id, b.dataset.f);
    else if (a === 'regsave') regSave(b.dataset.id);
    else if (a === 'quote') { S.open[b.dataset.id] = !S.open[b.dataset.id]; render(); }
    else if (a === 'compose') { if (olPC() && canSend()) olOpen(''); else startComp(''); }
    else if (a === 'olreply') { const id = b.dataset.id; rplGuard(id).then(ok => { if (ok) olOpen(id); }); }
    else if (a === 'olcomp') olOpen(S.comp && (S.comp.re || ''), true);
    else if (a === 'olundo') { if (window.OpsOutlook) window.OpsOutlook.pendSet(S.target, b.dataset.id, null); if (window.OpsReplying) window.OpsReplying.olDrop(b.dataset.id); render(); }
    else if (a === 'sel') selectItem(b.dataset.id);
    else if (a === 'back') { S.det = false; render(); }
    else if (a === 'prev') moveSel(-1);
    else if (a === 'next') moveSel(1);
    else if (a === 'hpop' || a === 'hmenu') { S.hpop = S.hpop === (a === 'hpop' ? 'addr' : 'menu') ? '' : (a === 'hpop' ? 'addr' : 'menu'); render(); }
    else if (a === 'cfg') { S.cfgOpen = !S.cfgOpen; render(); }
    else if (a === 'origtog') { S.origOpen = !S.origOpen; render(); }
    else if (a === 'cdraft') compKeep();
    else if (a === 'dresume') draftResume();
    else if (a === 'ddrop') draftThrow();
    else if (a === 'reply') startComp(b.dataset.id);
    else if (a === 'replyall') startComp(b.dataset.id, true);
    else if (a === 'fwd') startComp(b.dataset.id, 'fwd');
    else if (a === 'acktog') { S.ackOpen = !S.ackOpen; render(true); }
    else if (a === 'ackset') ackSet(b.dataset.id, b.dataset.v);
    else if (a === 'cmax') { S.compMax = !S.compMax; const cp = $('omcComp'); if (cp) { cp.classList.toggle('is-max', S.compMax); b.textContent = S.compMax ? '⤡ 戻す' : '⤢ 広げる'; } }
    else if (a === 'bcctog') { if (S.comp) { S.comp.showBcc = true; renderComp(true); compFocus('[data-cfq="bcc"]'); } }
    else if (a === 'chipfocus') { const i = b.querySelector('.omc-chip-in'); if (i && (e.target === b || e.target.classList.contains('omc-chiplist'))) i.focus(); }
    else if (a === 'chipx' || a === 'chipedit') {
      const f = b.closest('[data-chips]'); if (!f || !S.comp) return;
      const k = f.dataset.chips, l = addrSplit(S.comp[k]), [x] = l.splice(+b.dataset.i, 1);
      S.comp[k] = l.join(', '); S.comp.dirty = true; chipPaint(k); draftSaveSoon();
      const i = f.querySelector('.omc-chip-in');
      if (a === 'chipedit' && i) { i.value = x + (i.value ? ', ' + i.value : ''); S.comp[k + 'Q'] = i.value; i.focus(); i.setSelectionRange(x.length, x.length); } else if (i) i.focus();
    }
    else if (a === 'fmt') {
      const ed = $('omcComp') && $('omcComp').querySelector('.omc-ed'); if (!ed) return;
      if (b.dataset.c === 'link') { ED().openLink(ed); return; }
      ED().exec(ed, b.dataset.c, b.dataset.v);
      if (b.classList.contains('omc-tb-sw')) { const pop = b.closest('.omc-tb-pop'), bar = pop && pop.querySelector('.omc-tb-bar'); if (bar && b.dataset.v !== 'transparent') bar.style.background = b.dataset.v; ED().closePops(); }
      tbState();
    }
    else if (a === 'fmtpop') { const m = b.parentElement.querySelector('.omc-tb-menu'); if (m) { ED().closePops(m); m.hidden = !m.hidden; } }
    else if (a === 'fmtlink') ED().applyLink($('omcComp'));
    else if (a === 'fmtlinkx') { const lb = $('omcComp').querySelector('.omc-tb-link'); if (lb) lb.hidden = true; const ed = $('omcComp').querySelector('.omc-ed'); if (ed) ED().restoreSel(ed); }
    else if (a === 'qinline') {
      const C = S.comp, m = C && S.list.find(x => x.id === C.re), ed = $('omcComp') && $('omcComp').querySelector('.omc-ed'); if (!m || !ed) return;
      ed.insertAdjacentHTML('beforeend', origBlockHtml(m, ''));
      C.html = ed.innerHTML; C.body = ED().htmlToText(ed); C.quote = false; C.dirty = true;
      renderComp(true); draftSaveSoon();
      toast('引用を本文に入れました。いらない所を消したり、間に書き込んだりできます' + ((m.mail || {}).qdrop && !String((m.mail || {}).quoted || '').trim() ? '（このチャットにある前のやりとりは付きません）' : ''), 'info');
    }
    else if (a === 'view') setView(b.dataset.v);
    else if (a === 'qoff') { if (S.comp) { S.comp.quote = false; renderComp(true); } }
    else if (a === 'ccancel') { attDiscard(S.comp); clearTimeout(draftTimer); draftDrop(); S.comp = null; S.compErr = ''; S.compMax = false; render(); }
    else if (a === 'attpc') { if (S.comp && S.comp.pick) { S.comp.pick = false; renderComp(true); } const f = $('omcAttIn'); if (f) f.click(); }
    else if (a === 'attpick') { if (S.comp) { S.comp.pick = !S.comp.pick; renderComp(true); } }
    else if (a === 'attmail') attToggleMail(b.dataset.id, +b.dataset.i);
    else if (a === 'attx') attRemove(b.dataset.k);
    else if (a === 'csend') sendMail();
    else if (a === 'sedit') { S.senderEdit = b.dataset.v === '1'; renderComp(true); }
    else if (a === 'ssave') saveSender();
    else if (a === 'bedit') { S.brandEdit = b.dataset.v === '1'; if (S.brandEdit) brandLoad(); renderComp(true); }
    else if (a === 'bsave') saveBrand();
    else if (a === 'lang') { if (S.comp && (b.dataset.v === 'en' || b.dataset.v === 'ja')) { S.comp.lang = b.dataset.v; S.comp.langAuto = false; S.comp.langWhy = ''; S.comp.dirty = true; draftSaveSoon(); renderComp(true); } }
    else if (a === 'summake') sumMake();
    else if (a === 'sumedit') sumEditStart();
    else if (a === 'sumcancel') { S.sumEdit = null; render(); }
    else if (a === 'sumsave') sumSave();
    else if (a === 'sumunedit') sumUnedit();
    else if (a === 'ask') askRun();
    else if (a === 'asksave') askSave();
    else if (a === 'askclear') { askSt().res = null; S.askForce = true; render(); }
    else if (a === 'smove') strayMove(b.dataset.id, b.dataset.to);
    else if (a === 'sok') strayOk(b.dataset.id);
    else if (a === 'sokundo') strayOk(b.dataset.id, true);
    else if (a === 'spick') { S.pick = b.dataset.id; S.pickRes = { q: '', list: null }; render(true); pickSearch(''); setTimeout(() => { const i = $('omcPickQ'); if (i) i.focus(); }, 0); }
    else if (a === 'spickx') { S.pick = ''; render(true); }
    else if (a === 'sumtadd') { S.sumAdd = S.sumAdd === b.dataset.k ? '' : b.dataset.k; S.sumPick = null; S.askForce = true; render(); }
    else if (a === 'sumtx') { S.sumAdd = ''; S.sumPick = null; S.askForce = true; render(); }
    else if (a === 'sumtnew') sumTAct('new');
    else if (a === 'sumtnote') sumTAct('note');
    else if (a === 'tab') { S.tab = b.dataset.v === 'hist' ? 'hist' : b.dataset.v === 'docs' && window.OpsDocs ? 'docs' : b.dataset.v === 'sum' && sumHas() ? 'sum' : 'chat'; S.sumAdd = ''; if (S.hpop) S.hpop = ''; render(true); if (S.tab === 'hist') loadHist().then(() => render(), () => {}); }
    else if (a === 'histgo') histGo(b.dataset.id);
  });
  // ✍ 道具の帯：本文で選んでいる所が太字などなら、そのボタンを押した見た目に（Outlook と同じ）
  const TB_ON = ['bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList'];
  function tbState() {
    const cp = $('omcComp'); if (!cp) return;
    TB_ON.forEach(c => { const b = cp.querySelector('.omc-tb [data-c="' + c + '"]'); if (b) { let on = false; try { on = document.queryCommandState(c); } catch (x) { on = false; } b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); } });
  }
  document.addEventListener('selectionchange', () => {
    if (!S.comp || !window.OpsMailEditor) return;
    const sl = getSelection(), cp = $('omcComp'), ed = cp && cp.querySelector('.omc-ed');
    if (!ed || !sl || !sl.rangeCount || !ed.contains(sl.anchorNode)) return;
    window.OpsMailEditor.saveSel(); tbState();
  });
  document.addEventListener('toggle', e => { if (e.target && e.target.matches && e.target.matches('#omcSum details.omc-sum-in')) { S.sumOpen = e.target.open; try { localStorage.setItem(SUM_KEY, e.target.open ? '1' : '0'); } catch (er) { /* 何もしない */ } } }, true);

  // ---- 見積画面の「申し送り」（右の欄）：この見積のアドレスの帯と、届いたメール（cloud.js の一覧に混ぜる）----
  // 見積の案件も進行管理と同じ「q:<見積の案件 id>」で見分ける＝受注したあとも、同じアドレス・同じチャットが続く
  const QB = new Map();   // target → { box, mails, missing }
  window.opsMailQuoteLoad = async function (target) {
    const c = client(); if (!c || !target) return { box: null, mails: [], missing: false };
    ownLoad();
    try {
      const [bx, ch] = await Promise.all([
        boxQ(cols => c.from('ops_mailboxes').select(cols).eq('target', target).limit(1)),
        c.from('ops_chat').select('id,kind,body,mail,created_by,created_at').eq('target', target).in('kind', ['mail', 'sent']).order('created_at', { ascending: true }).limit(200),   // sent＝チャットから送ったメール
      ]);
      if (isMissing(bx.error) || isMissing(ch.error)) { const r = { box: null, mails: [], missing: true }; QB.set(target, r); return r; }
      const r = { box: bx.error ? null : ((bx.data || [])[0] || null), mails: ch.error ? [] : (ch.data || []).map(m => Object.assign({ target }, m)), missing: false, err: !!(bx.error || ch.error) };
      const qm = /^q:([^:]+)$/.exec(target);   // 📦 分納にした見積は「分納1」で扱う（2026-12）
      r.split1 = qm && typeof window.opsSplit1Of === 'function' ? await window.opsSplit1Of(qm[1]).catch(() => null) : null;
      QB.set(target, r);
      return r;
    } catch (e) { return { box: null, mails: [], missing: false, err: true }; }
  };
  window.opsMailQuoteStripHtml = function (target, title) {
    const r = QB.get(target); if (!r || r.missing || r.err) return '';
    const b = r.box, d = domain(), at = ' data-t="' + esc(target) + '" data-title="' + esc(title || '') + '"';
    const n = r.mails.length, open1 = '<button type="button" class="opm-link omc-qs-open" data-omc="open"' + at + '>' + (n ? '✉ メール ' + n + ' 件 ・ ' : '') + '開く ›</button>';
    let h;
    if (r.split1) {
      const w = mjWord(r.split1), nm = esc(r.split1.title || w.short);
      h = b ? '<div class="omc-qs-t"><b>' + w.ic + ' ' + w.done + '</b><small>この見積のアドレスと、これまでのメール ' + n + ' 件を「' + nm + '」のチャットへ移せます。アドレスはそのまま使えます。</small></div>' +
          '<button type="button" class="opm-btn opm-btn-pri" data-omc="qs1move"' + at + '>' + w.short + ' へ移す</button>'
        : '<div class="omc-qs-t"><b>' + w.ic + ' メールは「' + nm + '」のチャットで扱います</b><small>' + w.why + '、アドレスとやりとりは' + w.short + 'に移っています。</small></div>' +
          '<button type="button" class="opm-btn" data-omc="qs1open"' + at + '>' + w.short + ' のチャットを開く ›</button>';
      return '<div class="omc-qs" data-t="' + esc(target) + '">' + h + '</div>';
    }
    if (!b) h = '<div class="omc-qs-t"><b>✉️ この見積のメールアドレス</b><small>発行して、お客様・サブコンとのメールの CC に入れると、届いたメールがここに並びます。受注したあとも同じアドレスが使えます。</small></div>' +
      '<button type="button" class="opm-btn opm-btn-pri" data-omc="qissue"' + at + (QB_BUSY.has(target) ? ' disabled' : '') + '>✉️ アドレスを発行</button>';
    else if (!b.active) h = '<div class="omc-qs-t"><b>✉️ この見積のアドレスは止めています</b></div>' + open1;
    else if (!d) h = '<div class="omc-qs-t"><b>✉️ アドレスの準備中です</b><small>受け取り用のドメインがまだ設定されていません（管理者の作業）。</small></div>';
    else h = '<div class="omc-qs-t"><small>この見積のアドレス（メールの CC に入れてください）</small><code class="omc-qs-v">' + esc(addrOf(b)) + '</code></div>' +
      '<span class="omc-qs-acts"><button type="button" class="opm-btn" data-omc="qcopy"' + at + '>📋 コピー</button>' + open1 + '</span>';
    return '<div class="omc-qs" data-t="' + esc(target) + '">' + h + '</div>';
  };
  // 申し送りの一覧に混ぜる 1 通（押すとチャットの画面が開く）
  window.opsMailQuoteItemHtml = function (m, title) {
    const ml = m.mail || {}, r = QB.get(m.target) || {}, sent = m.kind === 'sent', w = sent ? { role: 'team', warn: [] } : whoOf(m, r.box, m.target), care = !sent && (!w.role || w.warn.length > 0 || w.auth === 'ng');
    const lb = !sent && window.OpsSender ? window.OpsSender.label(w) : null;
    // 誰から → 誰宛（短い 1 行）。札の判定が無いときは従来の書き方
    const who = window.OpsSender ? window.opsMailFlowShort(ml, m.target, sent ? nameOf(m.created_by) : '')
      : sent ? '📤 ' + nameOf(m.created_by) + ' が送信 → ' + (ml.to || []).join(', ') : (lb && w.role ? lb.t : '') || ml.name || ml.from || '（差出人不明）';
    const line = String(m.body || '').replace(/\s+/g, ' ').trim().slice(0, 90);
    const urg = !sent && typeof window.opsUrgentOf === 'function' && !!window.opsUrgentOf(m);
    return '<div class="cp-chat-item cp-chat-item--mail' + (care ? ' is-care' : '') + '">' +
      '<div class="cp-chat-meta"><span class="cp-chat-av cp-chat-av--mail" aria-hidden="true">✉</span><span class="cp-chat-metatext">' + esc(who) + ' · ' + esc(dt(ml.date || m.created_at)) + (care ? ' <b class="cp-chat-care">⚠ 差出人を確認</b>' : '') + (urg ? ' <b class="cp-chat-care cp-chat-urg">🔥 急ぎ</b>' : '') + '</span></div>' +
      '<button type="button" class="cp-chat-mailbtn" data-omc="open" data-t="' + esc(m.target) + '" data-title="' + esc(title || '') + '">' +
      (ml.subject ? '<b>' + esc(ml.subject) + '</b>' : '') + '<span>' + esc(line || '（本文なし）') + '</span></button></div>';
  };
  const QB_BUSY = new Set();
  function qRepaint(t) {
    document.querySelectorAll('.omc-qs').forEach(el => { if (el.dataset.t === t) { const tt = (el.querySelector('[data-title]') || {}).dataset; el.outerHTML = window.opsMailQuoteStripHtml(t, tt ? tt.title : '') || ''; } });
  }
  async function qIssue(t) {
    const c = client(); if (!c || !t || QB_BUSY.has(t)) return;
    QB_BUSY.add(t); qRepaint(t);
    try {
      const { data, error } = await boxQ(cols => c.from('ops_mailboxes').insert({ target: t }).select(cols));
      if (error && error.code !== '23505') toast('発行できませんでした：' + (error.message || error.code), 'error');
      else if (error) await window.opsMailQuoteLoad(t);
      else { const r = QB.get(t) || { mails: [] }; r.box = (data || [])[0] || null; QB.set(t, r); toast('アドレスを発行しました。［📋 コピー］でメールの CC に入れてください', 'success'); }
    } catch (e) { toast('発行できませんでした', 'error'); }
    QB_BUSY.delete(t); qRepaint(t);
  }
  async function qCopy(t, btn) {
    const r = QB.get(t), a = r && addrOf(r.box); if (!a) return;
    try { await navigator.clipboard.writeText(a); } catch (e) {
      try { const x = document.createElement('textarea'); x.value = a; document.body.appendChild(x); x.select(); document.execCommand('copy'); x.remove(); } catch (e2) { /* 何もしない */ }
    }
    toast('コピーしました：' + a, 'success');
    if (btn) { btn.textContent = '✓ コピーしました'; setTimeout(() => { btn.textContent = '📋 コピー'; }, 1500); }
  }
  // ［対応した］／［戻す］のあと、開いているチャットと帯を描き直す
  document.addEventListener('ops:urgent-ack', e => {
    const d = e.detail || {}, m = S.list.find(x => x.id === d.id);
    if (m) { m.urgent_ack = d.ack; m.handled = d.ack; render(); }
    if (S.target && m) { cntSet(S.target, countOf(S.list, S.box, S.target)); paintBars(S.target); }
  });
  window.opsMailOpen = open;
  window.opsMailClose = close;   // 案件の画面のタブを替える・案件を閉じるとき（書きかけを残して閉じる）
})();
