/* help-req.js — 🆘 見積のヘルプ（進行中の見積を手伝ってほしいとき、ほかのメンバーへ知らせる）
 *
 * 保存先：表 quote_help（docs/sql/quote-help.sql）。1 つの案件に進行中のヘルプは 1 件だけ。
 *   open（求めている）→ taken（だれかが「手伝う」）→ done（発信した人が解決）／cancelled（取り下げ）
 *   案件の本体には書かない＝発信した人が編集中（ロック中）でも、ほかの人が名乗り出られる。
 * 出す場所：
 *   ① ダッシュボードの専用の 1 行（#hrRow・ステータスのチップの下）＝いまヘルプを求めている人と案件
 *   ② 案件カードの印（window.helpCardHtml・cloud.js がカードに差し込む）
 *   ③ 案件カードの「⋯」（window.helpMenuHtml）と見積の画面の「⋯」（#tbHelpMi）＝ヘルプを求める／解決／取り下げ
 *   ④ 見積の画面の上のバーの札（#hrTb）＝この案件のヘルプの状態
 *   ⑤ 申し送り（quote_comments）へ自動で 1 行（発信・手伝う・やめる・解決・取り下げ）
 * 60 秒ごと（画面が見えているとき）に読み直し、ほかの人の新しいヘルプはトーストでも知らせる。
 * SQL を実行していない間は、押すと「サーバー側の準備がまだ」と出すだけ（ほかの機能は動く）。
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const jsq = s => (typeof window.jsAttr === 'function') ? window.jsAttr(s) : esc(String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms || 3000); };
  const SQL_MSG = 'ヘルプの機能はサーバー側の準備がまだです（管理者が docs/sql/quote-help.sql を実行すると使えます）';
  const POLL_MS = 60000;
  const SEEN_KEY = 'fwd.helpSeen_v1';

  const ST = { list: [], loaded: false, missing: false, loading: null, at: 0 };

  const client = () => (typeof window.cloudGetClient === 'function') ? window.cloudGetClient() : null;
  const me = () => String((typeof window.cloudCurrentEmail === 'function' && window.cloudCurrentEmail()) || '').toLowerCase();
  const nameOf = e => (typeof window.cloudNameFor === 'function') ? window.cloudNameFor(e) : String(e || '').split('@')[0];
  const rows = () => (typeof window.cloudGetAllRows === 'function') ? window.cloudGetAllRows() : [];
  const rowOf = id => rows().find(r => String(r.id) === String(id)) || null;
  const isMissing = err => !!err && (/42P01|PGRST205|PGRST204/.test(String(err.code || '')) || /does not exist|Could not find the table|schema cache/i.test(String(err.message || '')));

  function caseLabel(id) {
    const r = rowOf(id);
    if (!r) return '（案件）';
    const d = r.data && r.data.fields || {};
    const name = String(d['qf-case-name'] || '').trim() || String(d['qf-memo'] || '').split('\n')[0].trim() || r.name || '';
    const ref = r.ref || d['qf-ref'] || '';
    return (ref ? ref + ' ' : '') + (name || '（案件名なし）');
  }
  function ago(iso) {
    const t = Date.parse(iso || ''); if (!t) return '';
    const m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 1) return 'たった今';
    if (m < 60) return m + '分前';
    const h = Math.round(m / 60); if (h < 24) return h + '時間前';
    return Math.round(h / 24) + '日前';
  }
  function avatar(email) {
    const n = nameOf(email);
    const a = (typeof window.quoteAvatarFor === 'function') ? window.quoteAvatarFor(email, n) : { color: '#5a6475', label: (n || '?').charAt(0) };
    return '<span class="hr-av" style="background:' + esc(a.color) + '" aria-hidden="true">' + esc(a.label || '?') + '</span>';
  }

  // ---------- 読み込み ----------
  async function load(force) {
    const c = client();
    if (!c || !me()) { ST.list = []; ST.loaded = false; renderAll(); return; }
    if (ST.loading) return ST.loading;
    if (!force && ST.loaded && Date.now() - ST.at < 15000) return;
    ST.loading = (async () => {
      try {
        const { data, error } = await c.from('quote_help').select('*').in('status', ['open', 'taken']).order('created_at', { ascending: true });
        if (error) { if (isMissing(error)) ST.missing = true; return; }
        ST.missing = false; ST.loaded = true; ST.at = Date.now();
        ST.list = Array.isArray(data) ? data : [];
        notifyNew();
        const sig = ST.list.map(h => h.id + ':' + h.status + ':' + (h.helper || '') + ':' + h.note).join('|');
        if (sig !== ST.sig) { ST.sig = sig; if (typeof window.cloudRefreshDashList === 'function') setTimeout(window.cloudRefreshDashList, 0); }
      } catch (e) { /* 通信の失敗は黙って次回へ */ }
      finally { ST.loading = null; renderAll(); }
    })();
    return ST.loading;
  }
  function activeOf(id) { return ST.list.find(h => String(h.preset_id) === String(id)) || null; }
  // 画面に出すのは、いま一覧にある案件のヘルプだけ（消した案件は出さない）
  function visibleList() {
    const ids = new Set(rows().map(r => String(r.id)));
    if (!ids.size) return [];
    return ST.list.filter(h => ids.has(String(h.preset_id)));
  }

  // ほかの人の新しいヘルプはトーストで知らせる（同じヘルプは 1 回だけ・このタブを開いている間）
  function seen() { try { return new Set(JSON.parse(sessionStorage.getItem(SEEN_KEY) || '[]')); } catch (e) { return new Set(); } }
  function notifyNew() {
    const s = seen(), first = !sessionStorage.getItem(SEEN_KEY);
    const fresh = ST.list.filter(h => h.status === 'open' && h.requester !== me() && !s.has(h.id));
    fresh.forEach(h => s.add(h.id));
    try { sessionStorage.setItem(SEEN_KEY, JSON.stringify([...s].slice(-200))); } catch (e) {}
    if (first || !fresh.length) return;   // 開いた直後に溜まっている分は 1 行の表示で足りる
    const h = fresh[fresh.length - 1];
    toast('🆘 ' + nameOf(h.requester) + ' さんがヘルプを求めています（' + caseLabel(h.preset_id) + '）' + (fresh.length > 1 ? ' ほか ' + (fresh.length - 1) + ' 件' : ''), 'warn', 6000);
  }

  // ---------- 書き込み ----------
  async function comment(id, body) {
    const c = client(); if (!c || !me()) return;
    try { await c.from('quote_comments').insert({ preset_id: id, body, created_by: me() }); } catch (e) {}
  }
  function needReady() {
    if (!client() || !me()) { toast('ログインすると使えます', 'warn'); return false; }
    if (ST.missing) { toast(SQL_MSG, 'warn', 6000); return false; }
    return true;
  }
  function noteBox(placeholder, val) {
    const box = document.createElement('div'); box.className = 'hr-note-box';
    box.innerHTML = '<label class="hr-note-l" for="hrNoteIn">何を手伝ってほしいか（任意・300 字まで）</label>' +
      '<textarea id="hrNoteIn" class="hr-note-in" rows="3" maxlength="300" placeholder="' + esc(placeholder) + '">' + esc(val || '') + '</textarea>';
    return box;
  }

  async function ask(id) {
    if (!needReady()) return;
    if (!id) { toast('案件を保存すると、ヘルプを求められます', 'warn'); return; }
    await load(true);
    if (ST.missing) { toast(SQL_MSG, 'warn', 6000); return; }
    const cur = activeOf(id);
    if (cur) { toast('この案件はすでにヘルプを求めています', 'info'); return; }
    const box = noteBox('例）中国向けの通関書類の確認をお願いしたいです');
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({
      title: '🆘 この見積のヘルプを求めますか？',
      lines: ['「' + caseLabel(id) + '」について、チームのほかのメンバーに手伝いを頼みます。', 'ダッシュボードの「ヘルプ求む」の行と案件カードに出て、申し送りにも記録されます。'],
      content: box, okLabel: 'ヘルプを求める'
    }) : true;
    if (!ok) return;
    const note = String((box.querySelector('textarea') || {}).value || '').trim().slice(0, 300);
    const { error } = await client().from('quote_help').insert({ preset_id: id, note });
    if (error) {
      if (isMissing(error)) { ST.missing = true; toast(SQL_MSG, 'warn', 6000); }
      else if (/duplicate|23505/.test(String(error.code || '') + error.message)) toast('この案件はすでにヘルプを求めています', 'info');
      else toast('ヘルプを出せませんでした：' + (error.message || ''), 'error', 5000);
      await load(true); return;
    }
    comment(id, '🆘 ヘルプを求めています' + (note ? '：' + note : ''));
    toast('🆘 ヘルプを求めました。名乗り出た人がいると「対応中」になります', 'success', 4000);
    await load(true);
  }

  async function update(h, patch, msg, okMsg) {
    const { data, error } = await client().from('quote_help').update(patch).eq('id', h.id).select();
    if (error || !data || !data.length) {
      toast('変えられませんでした' + (error && error.message ? '：' + error.message : '（ほかの人が先に変えた可能性があります）'), 'error', 5000);
      await load(true); return false;
    }
    if (msg) comment(h.preset_id, msg);
    if (okMsg) toast(okMsg, 'success', 3500);
    await load(true); return true;
  }

  async function take(hid) {
    if (!needReady()) return;
    const h = ST.list.find(x => x.id === hid); if (!h) return;
    if (h.requester === me()) { toast('自分のヘルプには名乗り出られません', 'info'); return; }
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({
      title: '🙋 このヘルプを手伝いますか？',
      lines: [nameOf(h.requester) + ' さんの「' + caseLabel(h.preset_id) + '」を手伝います。', (h.note ? '頼まれていること：' + h.note : '内容は申し送りや本人に確かめてください。'), '名乗り出ると、ほかの人には「対応中」と出ます。'],
      okLabel: '手伝う'
    }) : true;
    if (!ok) return;
    const done = await update(h, { status: 'taken' }, '🙋 ' + nameOf(me()) + ' がヘルプを手伝います', '🙋 手伝うことにしました。案件を開いて内容を確かめてください');
    if (done) offerOpen(h.preset_id);
  }
  async function release(hid) {
    const h = ST.list.find(x => x.id === hid); if (!h || !needReady()) return;
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '手伝いをやめますか？', lines: ['ヘルプは「求めている」状態に戻り、ほかの人が名乗り出られます。'], okLabel: '手伝いをやめる' }) : true;
    if (ok) update(h, { status: 'open' }, '↩ ' + nameOf(me()) + ' がヘルプの手伝いをやめました', '手伝いをやめました');
  }
  async function resolve(hid) {
    const h = ST.list.find(x => x.id === hid); if (!h || !needReady()) return;
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '✅ ヘルプを解決にしますか？', lines: ['「' + caseLabel(h.preset_id) + '」のヘルプを閉じます。' + (h.helper ? nameOf(h.helper) + ' さんへのお礼も忘れずに。' : '')], okLabel: '解決にする' }) : true;
    if (ok) update(h, { status: 'done' }, '✅ ヘルプを解決にしました' + (h.helper ? '（' + nameOf(h.helper) + ' さん、ありがとうございました）' : ''), '✅ ヘルプを解決にしました');
  }
  async function cancel(hid) {
    const h = ST.list.find(x => x.id === hid); if (!h || !needReady()) return;
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'ヘルプを取り下げますか？', lines: ['「' + caseLabel(h.preset_id) + '」のヘルプを閉じます（解決ではなく取り下げとして記録します）。'], okLabel: '取り下げる' }) : true;
    if (ok) update(h, { status: 'cancelled' }, '↩ ヘルプを取り下げました', 'ヘルプを取り下げました');
  }
  async function editNote(hid) {
    const h = ST.list.find(x => x.id === hid); if (!h || !needReady()) return;
    const box = noteBox('', h.note);
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'ひと言を直す', lines: [], content: box, okLabel: '保存' }) : false;
    if (!ok) return;
    const note = String((box.querySelector('textarea') || {}).value || '').trim().slice(0, 300);
    if (note !== h.note) update(h, { note }, null, 'ひと言を直しました');
  }
  async function offerOpen(id) {
    if (String(typeof window.cloudLoadedId === 'function' ? window.cloudLoadedId() : '') === String(id)) return;
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '案件を開きますか？', lines: ['「' + caseLabel(id) + '」を開きます。' + (window.cloudIsLockedByOther && window.cloudIsLockedByOther(id) ? '発信した人が編集中のため、閲覧で開きます。' : '')], okLabel: '開く', cancelLabel: 'あとで' }) : false;
    if (ok) openCase(id);
  }
  function openCase(id) {
    const qb = document.querySelector('.cat-btn[aria-controls="tab-quote-make"]');
    if (!document.querySelector('#tab-quote-make.active') && typeof window.switchCategory === 'function') window.switchCategory('quote', qb);
    if (typeof window.cloudLoadPreset === 'function') window.cloudLoadPreset(id);
  }

  // ---------- 表示 ----------
  // 1 件の操作ボタン（見る人によって変える）
  function actsHtml(h, small) {
    const m = me(), cls = 'hr-b' + (small ? ' is-sm' : '');
    const b = (act, label, extra) => '<button type="button" class="' + cls + (extra ? ' ' + extra : '') + '" data-hr="' + act + '" data-hid="' + esc(h.id) + '">' + label + '</button>';
    if (h.requester === m) return b('resolve', '✅ 解決', 'is-pri') + b('note', '✎') + b('cancel', '取り下げ');
    if (h.status === 'open') return b('take', '🙋 手伝う', 'is-pri');
    if (h.helper === m) return b('release', '手伝いをやめる');
    return '';
  }
  function stateText(h) {
    return h.status === 'taken'
      ? '🙋 ' + (h.helper === me() ? 'あなた' : nameOf(h.helper) + ' さん') + 'が対応中'
      : '🆘 ヘルプ求む';
  }
  // ① ダッシュボードの専用の 1 行
  function renderRow() {
    const dash = $('qpDashboard'); if (!dash) return;
    let row = $('hrRow');
    const list = visibleList();
    if (!row) {
      if (!list.length) return;
      row = document.createElement('div'); row.id = 'hrRow'; row.className = 'hr-row'; row.setAttribute('role', 'region'); row.setAttribute('aria-label', 'ヘルプを求めている見積');
      row.addEventListener('click', onClick);
    }
    const anchor = $('dtPrio') || $('dtChips');   // ステータスのチップ（と自分の優先度のチップ）の下
    if (anchor) { if (anchor.nextElementSibling !== row) anchor.after(row); }
    else if (!row.parentNode) { const lw = $('qpdListWrap'); if (!lw) return; lw.before(row); }
    if (!list.length) { if (!row.hidden) { row.hidden = true; row.innerHTML = ''; } return; }
    const open = list.filter(h => h.status === 'open'), taken = list.filter(h => h.status === 'taken');
    const sorted = open.concat(taken);
    const html = '<span class="hr-row-l" title="進行中の見積で、手伝いを求めているもの">🆘 ヘルプ求む <b>' + open.length + '</b>' + (taken.length ? '<small>対応中 ' + taken.length + '</small>' : '') + '</span>' +
      '<div class="hr-items">' + sorted.map(h =>
        '<div class="hr-item is-' + esc(h.status) + (h.requester === me() ? ' is-mine' : '') + '">' +
          avatar(h.requester) +
          '<div class="hr-item-b">' +
            '<div class="hr-item-t"><b>' + esc(h.requester === me() ? 'あなた' : nameOf(h.requester) + ' さん') + '</b><button type="button" class="hr-case" data-hr="open" data-pid="' + esc(h.preset_id) + '" title="この案件を開く">' + esc(caseLabel(h.preset_id)) + '</button><span class="hr-ago">' + esc(ago(h.created_at)) + '</span></div>' +
            (h.note ? '<div class="hr-item-n">「' + esc(h.note) + '」</div>' : '') +
            (h.status === 'taken' ? '<div class="hr-item-s">' + esc(stateText(h)) + '</div>' : '') +
          '</div>' +
          '<div class="hr-item-a">' + actsHtml(h, true) + '</div>' +
        '</div>').join('') + '</div>';
    row.hidden = false;
    if (row.__html !== html) { row.innerHTML = html; row.__html = html; }
  }
  // ② 案件カードの印
  function helpCardHtml(r) {
    const h = r && activeOf(r.id); if (!h) return '';
    return '<div class="hr-chip is-' + esc(h.status) + '" data-hr-wrap>' +
      '<span class="hr-chip-t">' + esc(stateText(h)) + '</span>' +
      '<span class="hr-chip-w">' + esc(h.requester === me() ? 'あなたが発信' : nameOf(h.requester) + ' さんが発信') + ' · ' + esc(ago(h.created_at)) + '</span>' +
      (h.note ? '<span class="hr-chip-n" title="' + esc(h.note) + '">「' + esc(h.note) + '」</span>' : '') +
      '<span class="hr-chip-a">' + actsHtml(h, true) + '</span></div>';
  }
  // ③ 案件カードの「⋯」の項目
  function helpMenuHtml(idAttr) {
    const id = decodeURIComponent(idAttr || '');
    const h = activeOf(id), m = me();
    const mi = (js, label, small) => '<button type="button" role="menuitem" class="cloud-menu-item cc3-mi" onclick="uiCloseMenus();' + js + '">' + label + (small ? '<small>' + small + '</small>' : '') + '</button>';
    if (!m) return '';
    if (!h) return mi("helpAsk('" + jsq(id) + "')", '🆘 ヘルプを求める', 'ほかのメンバーに手伝いを頼む');
    if (h.requester === m) return mi("helpResolve('" + jsq(h.id) + "')", '✅ ヘルプを解決にする') + mi("helpCancel('" + jsq(h.id) + "')", '↩ ヘルプを取り下げる');
    if (h.status === 'open') return mi("helpTake('" + jsq(h.id) + "')", '🙋 ヘルプを手伝う', nameOf(h.requester) + ' さんが求めています');
    if (h.helper === m) return mi("helpRelease('" + jsq(h.id) + "')", '↩ 手伝いをやめる');
    return '';
  }
  // ④ 見積の画面の上のバーの札・「⋯」の項目
  function renderEditor() {
    const id = typeof window.cloudLoadedId === 'function' ? window.cloudLoadedId() : '';
    const h = id ? activeOf(id) : null;
    const bar = $('saveToolbar');
    let tb = $('hrTb');
    if (bar && h) {
      if (!tb) {
        tb = document.createElement('span'); tb.id = 'hrTb'; tb.className = 'hr-tb';
        tb.addEventListener('click', onClick);
      }
      const anchor = $('e2State');
      if (anchor && anchor.parentNode) { if (anchor.nextElementSibling !== tb) anchor.after(tb); }
      else if (!tb.parentNode) bar.insertBefore(tb, bar.firstChild);
      const html = '<span class="hr-tb-t is-' + esc(h.status) + '" title="' + esc((h.note ? '「' + h.note + '」 ' : '') + nameOf(h.requester) + ' さんが ' + ago(h.created_at) + 'に発信') + '">' + esc(stateText(h)) + '</span>' + actsHtml(h, true);
      if (tb.__html !== html) { tb.innerHTML = html; tb.__html = html; }
      if (tb.hidden) tb.hidden = false;
    } else if (tb && !tb.hidden) { tb.hidden = true; tb.innerHTML = ''; tb.__html = ''; }
    const mi = $('tbHelpMi');
    if (mi) {
      const t = mi.querySelector('.tb-mi-title'), s = mi.querySelector('.tb-mi-sub');
      const want = !h ? ['🆘 ヘルプを求める', 'ほかのメンバーに手伝いを頼む'] : h.requester === me() ? ['✅ ヘルプを解決にする', '手伝ってもらえたら閉じる'] : h.status === 'open' ? ['🙋 ヘルプを手伝う', nameOf(h.requester) + ' さんが求めています'] : ['🆘 ヘルプの状態', stateText(h)];
      if (t && t.textContent !== want[0]) t.textContent = want[0];
      if (s && s.textContent !== want[1]) s.textContent = want[1];
    }
  }
  function renderAll() { renderRow(); renderEditor(); }

  function onClick(e) {
    const b = e.target.closest('[data-hr]'); if (!b) return;
    e.stopPropagation();
    const hid = b.dataset.hid, act = b.dataset.hr;
    if (act === 'open') return openCase(b.dataset.pid);
    if (act === 'take') return take(hid);
    if (act === 'release') return release(hid);
    if (act === 'resolve') return resolve(hid);
    if (act === 'cancel') return cancel(hid);
    if (act === 'note') return editNote(hid);
  }
  // 見積の画面の「⋯」から（いま開いている案件）
  function askCurrent() {
    const id = typeof window.cloudLoadedId === 'function' ? window.cloudLoadedId() : '';
    const h = id ? activeOf(id) : null;
    if (!h) return ask(id);
    if (h.requester === me()) return resolve(h.id);
    if (h.status === 'open') return take(h.id);
    toast(stateText(h), 'info');
  }

  // カードの印のボタン（カードは cloud.js が描くので、文書全体で受ける）
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-hr-wrap] [data-hr]'); if (b) onClick(e);
  });

  // ---------- 読み直しのきっかけ ----------
  function hook() {
    const orig = window.dtRefresh;
    window.dtRefresh = function () { const r = orig ? orig.apply(this, arguments) : undefined; setTimeout(() => { renderAll(); if (!ST.loaded || Date.now() - ST.at > POLL_MS) load(); }, 0); return r; };
  }
  hook();
  let lastId = null, lastMe = null;
  setInterval(() => {
    const id = typeof window.cloudLoadedId === 'function' ? window.cloudLoadedId() : '', m = me();
    if (m !== lastMe) { lastMe = m; ST.loaded = false; if (m) load(true); else { ST.list = []; renderAll(); } }
    if (id !== lastId) { lastId = id; renderEditor(); }
    if (m && document.visibilityState === 'visible' && Date.now() - ST.at > POLL_MS) load();
  }, 2000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && me() && Date.now() - ST.at > 20000) load(); });

  window.helpCardHtml = helpCardHtml;
  window.helpMenuHtml = helpMenuHtml;
  window.helpAsk = id => ask(id);
  window.helpAskCurrent = askCurrent;
  window.helpTake = take; window.helpRelease = release; window.helpResolve = resolve; window.helpCancel = cancel;
  window.helpReload = () => load(true);
  window.helpState = () => ({ list: ST.list.slice(), missing: ST.missing, loaded: ST.loaded });
})();
