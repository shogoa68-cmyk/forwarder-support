/* ============================================================
 * ✉ 新着メールに気づく（2026-12・メール連携）
 *
 *   「新着」＝その案件のチャットを、自分が最後に開いた時刻より後に届いたメール（お客様・サブコンなど社外から）。
 *     ・読んだ記録は人ごと・案件ごとにサーバーの表 ops_mail_reads（docs/sql/ops-mail.sql ⑦）＝パソコンとスマホのどちらで読んでも既読。
 *       表がまだ無いときは、この端末（localStorage）に残す。
 *     ・一度も開いていない案件は「基準の時刻」（target='*base'・初めて使ったときは 2 日前）より後のメールを新着とする。
 *     ・チームの人が送ったメール（自社）・チームのだれかが対応したメール（ops_chat.handled／urgent_ack）は数えない。直近 7 日だけ見る。
 *   知らせ方
 *     ・ヘッダーの［✉ 新着 N］と一覧（案件ごと・［チャットで開く ›］・［全部読んだことにする］）
 *     ・進行管理の一覧・見積のダッシュボードのカードに札「✉ 新着 N」（<span data-onew="q:…"> を描いておくと、ここが埋める）
 *     ・チャットの中に「ここから上が新しいメール」の線（js/quote/ops-mail.js が window.opsNewReadAt を使う）
 *     ・パソコンへの通知：「急ぎだけ」（既定・js/quote/ops-urgent.js）／「新着ぜんぶ」を一覧で選ぶ（この端末）
 *   読み込みは 1 分に 1 回（画面に戻ったときも）。本文・引用は読まない
 *   📉 通信量を減らす（2026-12・Supabase の転送量が無料枠を超えたため）：
 *     ・1 分ごとの読み込みは「前回より新しいメール（＋直近 30 分＝AI があとから書く急ぎ・お礼の印を拾う）」だけ。
 *       直近 7 日ぶんを丸ごと取り直すのは 10 分に 1 回（チームのだれかの［対応した］・案件の移動などを拾う）と、
 *       一覧を開いたとき・画面に戻ったとき（前の丸ごとから 2 分以上たっていれば）だけ。
 *     ・画面を見ていない（裏のタブ・最小化）間は 5 分に 1 回、新しい分だけ（🔥 急ぎの通知はほかのタブを見ていても出るように残す）。
 *     ・🔥 急ぎ（ops-urgent.js）は自分では読まず、ここで読んだメールを使う（window.opsMailRows・'ops:mailrows'）。
 *       以前は新着と急ぎが別々に 1 分ごとに直近 7 日を丸ごと取り、開きっぱなしのタブで 1 日 数 GB 相当になっていた
 *   📖 最近読んだ（2026-12・ユーザーの選択「見返す一覧＋［未読に戻す］」）：一覧の切り替え［新着 N｜最近読んだ］。
 *     直近 7 日に届いて既読になったメール（自社の人のメールは除く・対応済みは印つき）を新しい順に。［未読に戻す］は
 *     ops_mail_reads に target='!<メールの id>'（その時刻）を書く＝その案件を次に開くまで、そのメールを新着に数える（SQL 不要）
 * ============================================================ */
(function () {
  'use strict';
  const DAYS = 7, POLL_MS = 60 * 1000, HIDDEN_MS = 5 * 60 * 1000, FULL_MS = 10 * 60 * 1000, FULL_ON_OPEN_MS = 2 * 60 * 1000, RECENT_MS = 30 * 60 * 1000, FULL_LIMIT = 1000, FIRST_BACK_MS = 2 * 864e5, NOTIFY_WITHIN_MS = 60 * 60 * 1000;
  const LS_READ = 'opsMailRead_v1', LS_SEEN = 'opsNewSeen_v1', LS_MODE = 'opsNotifyMode_v1', BASE = '*base';
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const loggedIn = () => typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn();
  const myEmail = () => String(typeof window.cloudCurrentEmail === 'function' ? (window.cloudCurrentEmail() || '') : '').toLowerCase();
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const dt = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const p = n => String(n).padStart(2, '0'); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
  const ms = v => { const t = Date.parse(v || ''); return isNaN(t) ? 0 : t; };
  const S = { doneCols: ',urgent_ack,handled', reads: null, local: false, list: [], old: [], tab: 'new', busy: false, timer: null, open: false, first: true, readsAt: 0, rows: null, fullAt: 0, lastAt: 0 };
  const OLD_MAX = 40;

  // ---- 読んだ記録 ----
  function lsGet() { try { return JSON.parse(localStorage.getItem(LS_READ) || '{}') || {}; } catch (e) { return {}; } }
  function lsSet(o) { try { localStorage.setItem(LS_READ, JSON.stringify(o)); } catch (e) { /* 保存できなくても続ける */ } }
  const missing = err => !!err && (err.code === '42P01' || err.code === 'PGRST205' || /ops_mail_reads/.test(err.message || '') && /does not exist|not find/.test(err.message || ''));
  // 読んだ記録の控え（この端末・人ごと）。サーバーの読み込みが失敗した・遅れたときに「読んだ」を忘れないように（2026-12）
  const LS_CACHE = 'opsMailReadCache_v1';
  function cacheGet() { try { const o = JSON.parse(localStorage.getItem(LS_CACHE) || '{}') || {}; const m = o[myEmail()]; return m && typeof m === 'object' ? m : {}; } catch (e) { return {}; } }
  function cacheSet(m) {
    const e = myEmail(); if (!e) return;
    try { const o = JSON.parse(localStorage.getItem(LS_CACHE) || '{}') || {}; o[e] = m; localStorage.setItem(LS_CACHE, JSON.stringify(o)); } catch (er) { /* 保存できなくても続ける */ }
  }
  // 2 つの記録を合わせる（案件ごとに新しいほう）
  function merge(a, b) { const m = Object.assign({}, a || {}); Object.keys(b || {}).forEach(k => { if ((b[k] || 0) > (m[k] || 0)) m[k] = b[k]; }); return m; }
  async function loadReads() {
    const c = client();
    if (!S.local && c) {
      let r;
      try { r = await c.from('ops_mail_reads').select('target,seen_at').limit(2000); } catch (e) { r = { error: e || { message: 'network' } }; }
      if (r.error && missing(r.error)) S.local = true;
      else if (r.error) {
        // 読み込めなかった（電波・ログインの更新中など）：手元の記録と控えで続け、1 分後にまた読む。
        // 以前はここで空の記録から始め、読んだメールが 5 分のあいだ新着に戻っていた
        const known = merge(S.reads, cacheGet());
        if (!known[BASE]) return;   // どこまで読んだか分からない間は新着を出さない
        S.reads = known; S.readsAt = Date.now() - 4 * 60e3; return;
      } else {
        const srv = {}; (r.data || []).forEach(x => { if (x && x.target) srv[x.target] = ms(x.seen_at); });
        const local = merge(S.reads, cacheGet());
        // サーバーが 0 件なのに手元に記録がある＝ログインの切り替わりの途中などで見えなかった。手元の記録で続け、1 分後に読み直す
        // （本当にサーバーの記録が消えていたときのために、手元の記録を書き直しておく）
        if (!Object.keys(srv).length && local[BASE]) { S.reads = local; S.readsAt = Date.now() - 4 * 60e3; await upsert(Object.keys(local)); return; }
        // 読み込みと同時に書いた分・書けなかった分を消さないように、手元の記録と合わせる（新しいほう）
        S.reads = merge(srv, local);
        cacheSet(S.reads);
        // サーバーより手元が新しい分（前に書けなかった）を書き直す
        const behind = Object.keys(S.reads).filter(k => (S.reads[k] || 0) > (srv[k] || 0));
        if (behind.length) await upsert(behind);
      }
    }
    if (S.local) S.reads = lsGet();
    if (!S.reads[BASE]) await put([BASE], Date.now() - FIRST_BACK_MS);   // 初めて使ったとき：2 日前より後を新着に
    S.readsAt = Date.now();
  }
  async function upsert(ts) {
    const c = client(), email = myEmail(); if (!c || !email || !ts.length) return;
    try {
      const { error } = await c.from('ops_mail_reads').upsert(ts.map(t => ({ email, target: t, seen_at: new Date(S.reads[t]).toISOString() })), { onConflict: 'email,target' });
      if (error && missing(error)) { S.local = true; const o = lsGet(); ts.forEach(t => { o[t] = S.reads[t]; }); lsSet(o); }
    } catch (e) { /* 次に読み込んだときに書き直す（控えに残っている） */ }
  }
  // 何件かの案件をまとめて「この時刻まで読んだ」にする（前より新しいときだけ）
  async function put(targets, at) {
    if (!S.reads) S.reads = merge({}, cacheGet());
    const ts = targets.filter(t => t && (S.reads[t] || 0) < at);
    if (!ts.length) return;
    ts.forEach(t => { S.reads[t] = at; });
    if (S.local) { const o = lsGet(); ts.forEach(t => { o[t] = at; }); lsSet(o); return; }
    cacheSet(S.reads);
    await upsert(ts);
  }
  // その案件を最後に読んだ時刻（ms）。一度も開いていなければ基準の時刻
  function readAt(t) { const R = S.reads || {}; return Math.max(R[t] || 0, R[BASE] || 0); }

  // ---- 新着メールの読み込み ----
  function rowMail(r) { return r.mail || { subject: r.msubj || '', name: r.mname || '', from: r.mfrom || '', to: r.mto || [], cc: r.mcc || [], urg: r.murg || null }; }
  function isAck(r) {
    if (!window.OpsSender || !window.OpsSender.isAck) return false;
    const ml = r.mail || { ack: r.mack, ackSet: r.mackset, files: r.mfiles, urg: r.murg, pay: r.mpay, stray: r.mstray, strayOk: r.mstrayok, moved: r.mmoved };
    return window.OpsSender.isAck(ml, r.ai || { ack: r.aack, urg: r.aurg, other: r.aother });
  }
  function isTeam(r) {
    if (!window.OpsSender || !r.target) return false;
    try { const w = window.OpsSender.whoIn(rowMail(r), r.target); return w.role === 'team' || w.role === 'teamdom'; } catch (e) { return false; }
  }
  // 急ぎ（ops-urgent.js）が使う形（mail・ai の中の要る所だけ）にした行
  function urgRow(r) {
    if (r.mail) return { id: r.id, target: r.target, kind: r.kind, created_at: r.created_at, urgent_ack: r.urgent_ack || null, mail: r.mail, ai: r.ai || {} };   // 列を絞らずに読めた行（試験など）
    return { id: r.id, target: r.target, kind: r.kind, created_at: r.created_at, urgent_ack: r.urgent_ack || null,
      mail: { subject: r.msubj || '', name: r.mname || '', from: r.mfrom || '', to: r.mto || [], cc: r.mcc || [], urg: r.murg || null, ack: r.mack, ackSet: r.mackset, files: r.mfiles, pay: r.mpay, stray: r.mstray, strayOk: r.mstrayok, moved: r.mmoved },
      ai: { urg: r.aurg || null, ack: r.aack, other: r.aother } };
  }
  function publish() {
    const rows = S.rows || [];
    window.opsMailRows = rows;
    try { document.dispatchEvent(new CustomEvent('ops:mailrows', { detail: { rows, urg: rows.filter(r => r.murg || r.aurg || (r.mail && r.mail.urg) || (r.ai && r.ai.urg)).map(urgRow), noAck: !/urgent_ack/.test(S.doneCols) } })); } catch (e) { /* 古いブラウザ */ }
  }
  // full＝直近 7 日を丸ごと（10 分に 1 回など）／それ以外＝前回より新しい分＋直近 30 分だけ取り、手元の一覧に足す
  async function loadMails(full) {
    const c = client(); if (!c) return null;
    const now = Date.now(), since = new Date(now - DAYS * 864e5).toISOString();
    if (!S.rows) full = true;
    const from = full ? since : new Date(Math.max(now - DAYS * 864e5, Math.min(S.lastAt || now, now - RECENT_MS))).toISOString();
    const q = cols => c.from('ops_chat').select(cols).eq('kind', 'mail').gte('created_at', from).order('created_at', { ascending: false }).limit(full ? FULL_LIMIT : 300);
    const COLS = 'id,target,kind,created_at,msubj:mail->>subject,mname:mail->>name,mfrom:mail->>from,mto:mail->to,mcc:mail->cc,murg:mail->urg,aurg:ai->urg,mack:mail->ack,mackset:mail->ackSet,aack:ai->ack,mfiles:mail->files,mpay:mail->pay,mstray:mail->stray,mstrayok:mail->strayOk,mmoved:mail->moved,msplit:mail->splitMove->>from,aother:ai->other';
    let r = await q(COLS + S.doneCols);
    // 対応の記録の列（⑥ urgent_ack・⑧ handled）がまだ無ければ、無しで読み直す
    if (r.error && S.doneCols && (r.error.code === '42703' || /handled|urgent_ack/.test(r.error.message || ''))) { S.doneCols = /handled/.test(r.error.message || '') ? ',urgent_ack' : ''; r = await q(COLS + S.doneCols); }
    if (r.error && S.doneCols && (r.error.code === '42703' || /urgent_ack/.test(r.error.message || ''))) { S.doneCols = ''; r = await q(COLS); }
    if (r.error) return null;
    const got = r.data || [];
    if (full) { S.rows = got; S.fullAt = now; }
    else {
      const m = new Map(S.rows.map(x => [x.id, x]));
      got.forEach(x => m.set(x.id, x));
      const lim = ms(since);
      S.rows = [...m.values()].filter(x => ms(x.created_at) >= lim).sort((a, b) => ms(b.created_at) - ms(a.created_at)).slice(0, FULL_LIMIT);
    }
    S.lastAt = S.rows.length ? ms(S.rows[0].created_at) : now - RECENT_MS;
    publish();
    return S.rows;
  }
  // 前の丸ごとの読み込みからの時間で、今回は丸ごと取るか決める
  const needFull = gap => !S.rows || Date.now() - S.fullAt > gap;
  // opt.full＝丸ごと取る（一覧を開いた・画面に戻った）。opt.tick＝時計から（画面を見ていない間は 5 分に 1 回だけ）
  async function refresh(opt) {
    opt = opt && typeof opt === 'object' ? opt : {};
    if (S.busy || !loggedIn()) { if (!loggedIn()) { S.list = []; S.rows = null; paint(); } return; }
    const hidden = document.visibilityState === 'hidden';
    if (opt.tick && hidden && Date.now() - (S.tickAt || 0) < HIDDEN_MS - 5000) return;
    S.busy = true; S.tickAt = Date.now();
    try {
      // 自社のドメイン（チームの設定 own_mail）を先に読む。以前はチャットを開くまで読まず、開き直した直後は自分たちが CC で送ったメールまで新着・急ぎに数えていた（2026-12）
      if (typeof window.opsOwnMailLoad === 'function' && (!hidden || !window.__opsOwnMail)) { try { await window.opsOwnMailLoad(); } catch (e) { /* 読めなくても続ける */ } }   // 見ていない間は読み直さない
      // メールは読んだ記録より先に読む（🔥 急ぎは読んだ記録に関係なく、このメールを使うため）
      const rows = await loadMails(opt.full ? needFull(FULL_ON_OPEN_MS) : (!hidden && needFull(FULL_MS)));
      if (!S.reads || (!hidden && Date.now() - S.readsAt > 5 * 60e3)) await loadReads();   // ほかの端末で読んだ分も 5 分ごとに取り込む（見ていない間は読まない）
      if (!rows) { paint(); return; }
      recompute();
    } catch (e) { /* 次の回にまた読む */ }
    finally { S.busy = false; }
  }
  // 手元のメール（S.rows）と読んだ記録から、新着と最近読んだを数え直す（通信しない）
  function recompute() {
    const rows = S.rows;
    if (!rows || !S.reads || !(S.reads[BASE] || S.local)) { paint(); return; }   // 読んだ記録がまだ分からない間は、新着を数え直さない
    // チームのだれかが対応した（handled／急ぎの urgent_ack）メールは、ほかの人の新着からも外す（2026-12 ユーザーの判断・印はチャットに残る）
    // ［未読に戻す］を押したメール（'!<id>' の時刻がその案件を読んだ時刻より新しい）も新着に数える
    const R = S.reads || {}, unr = r => (R['!' + r.id] || 0) > readAt(r.target);
    // 🙏 お礼・了解だけのメールは新着・通知に数えない（2026-12・チャットでは畳んで 1 行に）
    const mine = rows.filter(r => (!r.kind || r.kind === 'mail') && r.target && !isTeam(r) && !isAck(r));
    // 📦 分納にしたとき見積から分納1 へ移したメールは、見積のほうで読んだ時刻も既読として引き継ぐ
    const rAt = r => { const sp = r.msplit || (r.mail && r.mail.splitMove && r.mail.splitMove.from); return Math.max(readAt(r.target), sp ? readAt(sp) : 0); };
    const isNew = r => unr(r) || (ms(r.created_at) > rAt(r) && !r.handled && !r.urgent_ack);
    const list = mine.filter(isNew);
    notifyNew(list);
    S.list = list;
    S.old = mine.filter(r => !isNew(r)).slice(0, OLD_MAX);   // 📖 最近読んだ（新しい順）
    paint();
  }
  // 案件ごとにまとめる（新しい順）
  function groups() {
    const m = new Map();
    S.list.forEach(r => { const g = m.get(r.target) || { t: r.target, n: 0, last: r }; g.n++; if (ms(r.created_at) > ms(g.last.created_at)) g.last = r; m.set(r.target, g); });
    return [...m.values()].sort((a, b) => ms(b.last.created_at) - ms(a.last.created_at));
  }
  // 案件の新着の数（'j:<id>' は便ごとの 'j:<id>:<便>' もまとめて数える）
  function count(key) { if (!key) return 0; return S.list.filter(r => r.target === key || r.target.indexOf(key + ':') === 0).length; }

  // ---- ブラウザ通知（「新着ぜんぶ」のときだけ。急ぎは ops-urgent.js が知らせる） ----
  const mode = () => { try { return localStorage.getItem(LS_MODE) === 'all' ? 'all' : 'urgent'; } catch (e) { return 'urgent'; } };
  const canNotify = () => typeof window.Notification === 'function';
  function seenGet() { try { return JSON.parse(localStorage.getItem(LS_SEEN) || '[]'); } catch (e) { return []; } }
  function seenSet(a) { try { localStorage.setItem(LS_SEEN, JSON.stringify(a.slice(-500))); } catch (e) { /* 同上 */ } }
  function notifyNew(list) {
    const seen = seenGet(), fresh = list.filter(r => !seen.includes(r.id));
    const first = S.first; S.first = false;
    if (!fresh.length) return;
    seenSet(seen.concat(fresh.map(r => r.id)));
    if (mode() !== 'all' || !canNotify() || Notification.permission !== 'granted') return;
    const now = Date.now();
    const go = fresh.filter(r => !(r.murg || r.aurg || (r.mail && r.mail.urg) || (r.ai && r.ai.urg)) && (!first || now - ms(r.created_at) < NOTIFY_WITHIN_MS));   // 急ぎは急ぎの通知に任せる
    go.slice(0, 3).forEach(r => {
      const ml = rowMail(r), t = titleOf(r.target);
      try {
        const n = new Notification('✉ 新着メール：' + (ml.subject || '（件名なし）').slice(0, 60), { body: (ml.name || ml.from || '') + (t ? '\n案件：' + t : ''), tag: 'ops-new-' + r.id });
        n.onclick = () => { try { window.focus(); } catch (e) { /* 前に出せない端末もある */ } openChat(r.target); n.close(); };
      } catch (e) { /* 通知を出せない端末は札だけ */ }
    });
    if (go.length > 3) { try { new Notification('✉ 新着メールがほかに ' + (go.length - 3) + ' 通あります', { tag: 'ops-new-more' }); } catch (e) { /* 同上 */ } }
  }

  // ---- 画面 ----
  const titleOf = t => (typeof window.opsTargetTitle === 'function' ? (window.opsTargetTitle(t) || '') : '');
  // ［📂 案件を開く］：受注前の見積は見積の入力画面、受注して進行中の見積・進行は進行管理の作業の進み具合（開いただけでは読んだことにしない）
  function caseBtn(t) {
    if (typeof window.opsOpenTarget !== 'function' || !/^(q|j):/.test(String(t || ''))) return '';
    const ops = typeof window.opsTargetGoesOps === 'function' ? window.opsTargetGoesOps(t) : String(t).indexOf('j:') === 0;   // 受注して進行中の見積も進行管理へ（2026-12）
    return '<button type="button" class="opm-link onew-case" data-onew-a="case" data-t="' + esc(t) + '" title="' + (ops ? '進行管理で作業の進み具合を開きます' : '見積の入力画面を開きます') + '">📂 案件を開く ›</button>';
  }
  function openCase(t) { closePop(); if (typeof window.opsOpenTarget === 'function') window.opsOpenTarget(t); }
  function openChat(t) { closePop(); window.opsMailFrom = { src: 'new', t, at: Date.now() }; if (typeof window.opsMailOpen === 'function') window.opsMailOpen(t, titleOf(t)); }   // 一覧から開いた印（チャットの帯［‹ 新着の一覧へ］［次の新着 ›］）
  function ensureBtn() {
    let b = document.getElementById('hdrNewMailBtn'); if (b) return b;
    const auth = document.getElementById('cloudHeaderAuth'); if (!auth || !auth.parentNode) return null;
    b = document.createElement('button');
    b.type = 'button'; b.id = 'hdrNewMailBtn'; b.className = 'hdr-roadmap hdr-newmail'; b.hidden = true;
    b.setAttribute('aria-haspopup', 'dialog');
    b.addEventListener('click', e => { e.preventDefault(); S.open ? closePop() : openPop(); });
    const urg = document.getElementById('hdrUrgentBtn');
    auth.parentNode.insertBefore(b, urg && urg.parentNode === auth.parentNode ? urg : auth);
    return b;
  }
  function paintChips() {
    document.querySelectorAll('[data-onew]').forEach(el => {
      const n = count(el.getAttribute('data-onew'));
      el.hidden = !n;
      const txt = n ? '✉ 新着 ' + n : '';
      if (el.textContent !== txt) el.textContent = txt;
      el.title = n ? '前に開いたあとに届いたメールが ' + n + ' 通あります' : '';
    });
  }
  function paint() {
    const b = ensureBtn();
    if (b) {
      const n = S.list.length;
      b.hidden = (!n && !S.old.length) || !loggedIn();   // 新着が無くても、最近読んだメールがあれば［✉］を残す（見返せるように）
      b.classList.toggle('is-zero', !n);
      // 狭い画面（400px 以下）は「新着」の言葉だけ隠して「✉ 2」（2026-12・以前は📣の絵になり件数も消えていた）
      b.innerHTML = n ? '✉<span class="hdr-w"> 新着</span> ' + n : '✉';
      b.title = n ? '新しく届いたメールが ' + n + ' 通あります' : '新着はありません（最近読んだメールを見返せます）';
      b.setAttribute('aria-label', n ? '新着メール ' + n + ' 通' : '新着メール（最近読んだメール）');
    }
    paintChips();
    if (S.open) renderPop();
    document.dispatchEvent(new CustomEvent('ops:newmail', { detail: { n: S.list.length } }));
  }
  function popHtml() {
    const head = '<div class="ourg-h"><b>✉ 新着メール</b><button type="button" class="ourg-x" data-onew-a="close" aria-label="閉じる">✕</button></div>';
    const perm = canNotify() ? Notification.permission : 'none', m = mode();
    const opt = '<div class="onew-opt"><span>パソコンへの通知</span><span class="onew-seg" role="group" aria-label="パソコンへの通知">' +
      '<button type="button" data-onew-a="mode" data-v="urgent" aria-pressed="' + (m === 'urgent') + '">🔥 急ぎだけ</button>' +
      '<button type="button" data-onew-a="mode" data-v="all" aria-pressed="' + (m === 'all') + '">✉ 新着ぜんぶ</button></span>' +
      (perm === 'default' ? '<button type="button" class="opm-btn" data-onew-a="perm">🔔 通知を許可する</button>' : perm === 'denied' ? '<small class="onew-off">🔕 このブラウザでは通知が止められています</small>' : '') + '</div>';
    const where = S.local ? '<p class="onew-note">読んだ記録はこの端末だけに残しています（サーバーの準備がまだのため）。</p>' : '';
    const tab = S.tab === 'old' ? 'old' : 'new';
    const tabs = '<div class="onew-tabs" role="tablist"><button type="button" role="tab" data-onew-a="tab" data-v="new" aria-selected="' + (tab === 'new') + '">新着 ' + S.list.length + '</button>' +
      '<button type="button" role="tab" data-onew-a="tab" data-v="old" aria-selected="' + (tab === 'old') + '">📖 最近読んだ</button></div>';
    if (tab === 'old') return head + tabs + oldHtml() + where;
    const G = groups();
    // 🖼 画像付きのメールは件名の後ろに「🖼 N」（2026-12・本文に貼られた画像＋6KB 以上の添付の画像。署名のロゴくらいの小さい画像は数えない）
    const isImg = f => /^image\/(png|jpe?g|gif|webp)$/i.test(String(f.t || '')) || /\.(png|jpe?g|gif|webp)$/i.test(String(f.n || '').trim());
    const imgN = r => { const fs = rowMail(r).files; return Array.isArray(fs) ? fs.filter(f => f && isImg(f) && !f.enc && (f.inl || (+f.s || 0) >= 6 * 1024)).length : 0; };
    const imgTag = (G0, g) => { const n = S.list.filter(r => r.target === g.t).reduce((a, r) => a + imgN(r), 0); return n ? ' <span class="onew-img" title="画像 ' + n + ' 枚">🖼 ' + n + '</span>' : ''; };
    if (!G.length) return head + tabs + opt + '<p class="ourg-none">新しいメールはありません。</p>' + where;
    return head + tabs + opt + '<ul class="ourg-l">' + G.map(g => {
      const ml = rowMail(g.last), t = titleOf(g.t) || '（案件名なし）';
      return '<li class="ourg-i onew-i" data-t="' + esc(g.t) + '">' +
        '<div class="ourg-t"><b>' + esc(t) + '</b><span class="onew-n">' + g.n + ' 通</span></div>' +
        '<div class="ourg-m">' + esc(ml.subject || '（件名なし）') + imgTag(G, g) + '</div>' +
        '<div class="ourg-m"><small>' + esc(ml.name || ml.from || '') + ' ・ ' + esc(dt(g.last.created_at)) + '</small></div>' +
        '<div class="ourg-a"><button type="button" class="opm-link" data-onew-a="open" data-t="' + esc(g.t) + '">チャットで開く ›</button>' + caseBtn(g.t) +
        '<button type="button" class="opm-link" data-onew-a="read" data-t="' + esc(g.t) + '">読んだことにする</button></div></li>';
    }).join('') + '</ul><div class="onew-foot"><button type="button" class="opm-btn" data-onew-a="readall">✓ 全部読んだことにする</button></div>' + where;
  }
  // 📖 最近読んだメール（1 通ずつ・新しい順）
  const HOW = { reply: '返信', mail: 'メール', button: 'ボタン' };
  const nm = e => (e && typeof window.cloudNameFor === 'function') ? (window.cloudNameFor(e) || e) : (e || '');
  function oldHtml() {
    if (!S.old.length) return '<p class="ourg-none">直近 ' + DAYS + ' 日に読んだメールはありません。</p>';
    return '<ul class="ourg-l onew-old">' + S.old.map(r => {
      const ml = rowMail(r), t = titleOf(r.target) || '（案件名なし）', R = S.reads || {}, rd = R[r.target] || 0;
      const h = r.handled || r.urgent_ack;
      return '<li class="ourg-i onew-o" data-id="' + esc(r.id) + '" data-t="' + esc(r.target) + '">' +
        '<div class="ourg-t"><b>' + esc(t) + '</b>' + (h ? '<span class="onew-done">✓ 対応済み（' + esc(nm(h.by)) + (HOW[h.how] ? '・' + HOW[h.how] : '') + '）</span>' : '') + '</div>' +
        '<div class="ourg-m">' + esc(ml.subject || '（件名なし）') + '</div>' +
        '<div class="ourg-m"><small>' + esc(ml.name || ml.from || '') + ' ・ 届いた ' + esc(dt(r.created_at)) + (rd >= ms(r.created_at) ? ' ・ 読んだ ' + esc(dt(new Date(rd).toISOString())) : '') + '</small></div>' +
        '<div class="ourg-a"><button type="button" class="opm-link" data-onew-a="open" data-t="' + esc(r.target) + '">チャットで開く ›</button>' + caseBtn(r.target) +
        '<button type="button" class="opm-link" data-onew-a="unread" data-id="' + esc(r.id) + '">未読に戻す</button></div></li>';
    }).join('') + '</ul>';
  }
  // 未読に戻す：そのメールだけ、案件を次に開くまで新着に数える
  async function markUnread(id) {
    const r = S.old.find(x => x.id === id); if (!r) return;
    if (!S.reads) { try { await loadReads(); } catch (e) { return; } }
    await put(['!' + id], Math.max(Date.now(), readAt(r.target) + 1));
    S.old = S.old.filter(x => x.id !== id);
    S.list = [r].concat(S.list).sort((a, b) => ms(b.created_at) - ms(a.created_at));
    paint();
    if (typeof window.showToast === 'function') window.showToast('未読に戻しました：' + (rowMail(r).subject || '（件名なし）'), 'success');
  }
  function renderPop() { const p = document.getElementById('onewPop'); if (p) p.innerHTML = popHtml(); }
  function openPop() {
    const b = ensureBtn(); if (!b) return;
    let p = document.getElementById('onewPop');
    if (!p) { p = document.createElement('div'); p.id = 'onewPop'; p.className = 'ourg-pop onew-pop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', '新着メール'); document.body.appendChild(p); }
    const r = b.getBoundingClientRect();
    p.style.top = Math.round(r.bottom + window.scrollY + 6) + 'px';
    p.style.right = Math.max(8, Math.round(document.documentElement.clientWidth - r.right)) + 'px';
    p.hidden = false; S.open = true; b.setAttribute('aria-expanded', 'true');
    renderPop();
    refresh({ full: true });
  }
  function closePop() { const p = document.getElementById('onewPop'); if (p) p.hidden = true; S.open = false; const b = document.getElementById('hdrNewMailBtn'); if (b) b.setAttribute('aria-expanded', 'false'); }

  // 読んだことにする（チャットを開いた・閉じた・一覧のボタン）
  async function markRead(t) {
    if (!t) return;
    if (!S.reads) { try { await loadReads(); } catch (e) { return; } }
    await put([t], Date.now());
    const gone = S.list.filter(r => r.target === t);
    S.list = S.list.filter(r => r.target !== t);
    S.old = gone.concat(S.old).sort((a, b) => ms(b.created_at) - ms(a.created_at)).slice(0, OLD_MAX);
    paint();
  }
  async function markAll() {
    if (!S.reads) { try { await loadReads(); } catch (e) { return; } }
    const now = Date.now();
    await put([BASE].concat(groups().map(g => g.t)), now);
    S.old = S.list.concat(S.old).sort((a, b) => ms(b.created_at) - ms(a.created_at)).slice(0, OLD_MAX);
    S.list = []; paint();
  }

  document.addEventListener('click', e => {
    const b = e.target && e.target.closest ? e.target.closest('[data-onew-a]') : null;
    if (b) {
      const a = b.dataset.onewA;
      if (a === 'close') closePop();
      else if (a === 'open') openChat(b.dataset.t);
      else if (a === 'case') openCase(b.dataset.t);
      else if (a === 'read') markRead(b.dataset.t);
      else if (a === 'readall') markAll();
      else if (a === 'tab') { S.tab = b.dataset.v === 'old' ? 'old' : 'new'; renderPop(); }
      else if (a === 'unread') markUnread(b.dataset.id);
      else if (a === 'mode') { try { localStorage.setItem(LS_MODE, b.dataset.v === 'all' ? 'all' : 'urgent'); } catch (er) { /* 同上 */ } renderPop(); }
      else if (a === 'perm' && canNotify()) Promise.resolve(Notification.requestPermission()).catch(() => {}).then(renderPop);
      return;
    }
    if (S.open && !(e.target.closest && (e.target.closest('#onewPop') || e.target.closest('#hdrNewMailBtn')))) closePop();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.open) closePop(); });
  // ［✓ 対応した］を押したら、そのメールを新着から外す（取り消したら読み直す）
  // 手元のメールの記録も書き換えて、急ぎ（ops-urgent.js）にも知らせる（読み直さずに済むように）
  document.addEventListener('ops:urgent-ack', e => {
    const d = e.detail || {}, row = (S.rows || []).find(r => r.id === d.id);
    if (row) { row.urgent_ack = d.ack || null; if (/handled/.test(S.doneCols)) row.handled = d.ack || null; publish(); }
    if (d.ack) { S.list = S.list.filter(r => r.id !== d.id); paint(); } else if (row) recompute(); else refresh({ full: true });
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh({ full: true }); });
  // 一覧・カードを描き直したら、札を埋め直す
  let chipT = 0;
  const mo = typeof MutationObserver === 'function' ? new MutationObserver(() => { if (chipT) return; chipT = setTimeout(() => { chipT = 0; paintChips(); }, 120); }) : null;

  function start() {
    if (S.timer) return;
    S.timer = setInterval(() => refresh({ tick: true }), POLL_MS);
    setTimeout(refresh, 1800);
    if (mo && document.body) mo.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  window.opsNewReadAt = t => (S.reads ? readAt(t) : 0);   // チャットの「ここから上が新しいメール」の線に使う（0＝まだ分からない）
  window.opsNewMarkRead = markRead;
  window.opsNewRefresh = refresh;
  document.addEventListener('ops:mailrows-ask', () => { if (S.rows) publish(); });   // 急ぎ（ops-urgent.js）が［対応した］を取り消したときなどに読み直す
  window.opsNewCount = count;
  window.opsNewRefresh = refresh;
  window.opsNewTotal = () => S.list.length;
  // 次の新着の案件（いま開いている案件を除いた、いちばん新しいもの）。left＝除いたあとの案件の数
  window.opsNewNext = ex => { const G = groups().filter(g => g.t !== ex); return G.length ? { t: G[0].t, title: titleOf(G[0].t), left: G.length } : null; };
  window.opsNewOpenPop = openPop;
})();
