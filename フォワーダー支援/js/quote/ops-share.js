// ========== 🔗 進行管理：マイルストーンを社外の関係者にリンクで見せる（2026-12） ==========
//
// 入口：チェックリストの見出しの［⋯］→「🔗 関係者に見せるリンク」（ops-progress.js headMenuHtml → window.opsShareOpen(target)）。
// リンク 1 本＝表 ops_ms_shares の 1 行（docs/sql/ops-ms-share.sql）。URL は 公開ページ ms.html#<合言葉>。
// 相手が見るのは「写し」（snap）だけ：ops-progress.js の window.__opsShareApi.snap(target, opts) が作る
//   （締め切り・予定日＋お客様／サブコンの作業の期限・REF#・積み地→揚げ地・輸送の種類・自社名。社内メモ・料金・担当者名・お客様名は入れない）。
// いつも最新：保存のたび（ops:saved）・進行管理の画面が変わるたび（ops:changed）・1 分ごとに、
//   止めていない・期限内のリンクの写しを作り直し、前と違うときだけ書き込む（snap_hash で比べる）。
// 期限（2026-12 ユーザーの選択「最後の予定日の 30 日あとで自動で止まる」）：写しを書くたびに expires_at＝最後の日付＋30 日の終わり（日本時間）。
//   日付が 1 つも無いときは作った日＋30 日。［＋30日］で opts.until を延ばす（自動の日より後ならそちら）。
// 渡し方（同「相手ごとに別のリンク」）：相手の名前（label）をつけて何本でも。1 本ずつ止められる（止めたら戻せない）・開かれた回数と最後の時刻。
// ことば（同「日本語と英語の切り替え」）：公開ページで切り替え（写しに英語の名前 en を入れておく）。
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id);
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms || 3000); };
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const api = () => window.__opsShareApi || null;
  const nameOf = e => (e && typeof window.cloudNameFor === 'function') ? (window.cloudNameFor(e) || e) : (e || '');
  const DAYS = 30;
  const PROD = 'https://shogoa68-cmyk.github.io/forwarder-support/ms.html';
  // 指で操作する端末（スマホ・タブレット）：iOS は通信を待ったあとのコピーを許さないため自動ではコピーせず、共有メニュー（［📤 送る］）を出す
  const touch = () => { try { return matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } };
  const canShare = () => touch() && typeof navigator.share === 'function';
  const S = { list: [], loaded: false, loading: null, missing: false, target: '', busy: false, syncing: false, again: false, timer: 0 };

  function viewBase() {
    if (window.MS_VIEW_URL) return String(window.MS_VIEW_URL);
    try { if (location.protocol === 'https:') return new URL('ms.html', location.href.split('#')[0]).href.split('?')[0]; } catch (e) { /* 何もしない */ }
    return PROD;   // 手元のファイル・試験のサーバーから作ったときも、本番の公開ページを指す
  }
  const urlOf = sh => viewBase() + '#' + sh.token;
  const isMissing = e => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /ops_ms_shares/.test(e.message || ''));
  const live = sh => !sh.revoked_at && !(sh.expires_at && Date.parse(sh.expires_at) < Date.now());

  // ---- 期限 ----
  function ymdAdd(ymd, n) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || ''); if (!m) return ''; const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n)); return t.toISOString().slice(0, 10); }
  const jstYmd = t => new Date(t + 9 * 3600000).toISOString().slice(0, 10);
  const endOf = ymd => ymd + 'T23:59:59+09:00';
  function expiresFor(sh, snap) {
    const ds = (snap && snap.items || []).map(x => x.d).filter(Boolean).sort();
    const base = ds.length ? ymdAdd(ds[ds.length - 1], DAYS) : ymdAdd(jstYmd(Date.parse(sh.created_at || '') || Date.now()), DAYS);
    const until = sh.opts && sh.opts.until || '';
    return endOf(until && until > base ? until : base);
  }
  // 写しの比べ方：中身そのもの（JSON）を短い文字にする
  function hashOf(o) { const s = JSON.stringify(o); let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return s.length + ':' + (h >>> 0).toString(36); }

  // ---- 読み込み ----
  async function load() {
    const c = client(); if (!c) return;
    if (S.loading) return S.loading;
    S.loading = (async () => {
      try {
        const { data, error } = await c.from('ops_ms_shares').select('id,token,target,label,opts,snap_hash,snap_at,expires_at,revoked_at,revoked_by,views,last_view_at,created_by,created_at').order('created_at', { ascending: true }).limit(1000);
        if (error) { if (isMissing(error)) S.missing = true; return; }
        S.missing = false; S.list = data || []; S.loaded = true;
      } catch (e) { /* 何もしない（次の機会に読み直す） */ }
    })();
    try { await S.loading; } finally { S.loading = null; }
  }

  // ---- 写しを最新にする（止めていない・期限内のリンクだけ。違うときだけ書く） ----
  async function syncAll(onlyTarget) {
    if (S.syncing) { S.again = true; return; }
    const a = api(), c = client(); if (!a || !c || S.missing) return;
    S.syncing = true;
    try {
      if (!S.loaded) await load();
      for (const sh of S.list.filter(x => live(x) && (!onlyTarget || x.target === onlyTarget))) {
        if (!a.exists(sh.target)) continue;   // 案件がまだ読み込まれていない・消えた：触らない
        const snap = a.snap(sh.target, sh.opts || {}); if (!snap) continue;
        const h = hashOf(snap), exp = expiresFor(sh, snap);
        if (h === sh.snap_hash && sh.expires_at && Date.parse(sh.expires_at) === Date.parse(exp)) continue;
        const { data, error } = await c.from('ops_ms_shares').update({ snap, snap_hash: h, snap_at: new Date().toISOString(), expires_at: exp }).eq('id', sh.id).is('revoked_at', null).select('id,snap_hash,snap_at,expires_at');
        if (error) { if (isMissing(error)) { S.missing = true; break; } continue; }
        if (data && data[0]) Object.assign(sh, data[0]);
      }
    } catch (e) { /* 何もしない */ }
    S.syncing = false;
    if (S.again) { S.again = false; schedule(); }
    if ($('ossModal') && !$('ossModal').hidden) render();
  }
  function schedule(target) { clearTimeout(S.timer); S.timer = setTimeout(() => syncAll(target), 800); }
  document.addEventListener('ops:saved', e => schedule(e && e.detail && e.detail.target));
  document.addEventListener('ops:changed', () => schedule());
  setInterval(() => { if (document.visibilityState === 'visible' && client()) { load().then(() => syncAll()); } }, 60000);

  // ---- 画面 ----
  function ensure() {
    if ($('ossModal')) return;
    const ov = document.createElement('div');
    ov.id = 'ossModal'; ov.className = 'oss-overlay'; ov.hidden = true;
    ov.innerHTML = '<div class="oss-box" role="dialog" aria-modal="true" aria-labelledby="ossTitle">' +
      '<div class="oss-head"><div><b id="ossTitle">🔗 関係者に見せるリンク</b><small id="ossSub"></small></div>' +
      '<button type="button" class="opm-x oss-x" data-oss="close" aria-label="閉じる">✕</button></div>' +
      '<div class="oss-body" id="ossBody"></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', onClick);
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !$('ossModal') || $('ossModal').hidden) return;
      e.stopPropagation(); e.__opsHandled = true; close();
    }, true);
  }
  function close() { if ($('ossModal')) $('ossModal').hidden = true; fit(); }
  // スマホ：キーボードが出ても見えている範囲（visualViewport）に窓を合わせる（下に隠れない）
  function fit() {
    const ov = $('ossModal'); if (!ov) return;
    const vv = window.visualViewport, on = !ov.hidden && vv && innerWidth <= 600;
    ov.style.top = on ? vv.offsetTop + 'px' : ''; ov.style.height = on ? vv.height + 'px' : ''; ov.style.bottom = on ? 'auto' : '';
  }
  if (window.visualViewport) { visualViewport.addEventListener('resize', fit); visualViewport.addEventListener('scroll', fit); }
  const dt = v => { if (!v) return ''; const t = new Date(v); return isNaN(t) ? '' : (t.getMonth() + 1) + '/' + t.getDate() + ' ' + String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0'); };
  const dday = v => { if (!v) return ''; const t = new Date(v); return isNaN(t) ? '' : (t.getMonth() + 1) + '/' + t.getDate(); };
  function rowHtml(sh) {
    const on = live(sh), gone = !sh.revoked_at && !on;
    let h = '<li class="oss-row' + (on ? '' : ' is-off') + '" data-id="' + esc(sh.id) + '">' +
      '<div class="oss-rt"><b>' + esc(sh.label || '（名前なし）') + '</b>' + (sh.opts && sh.opts.title ? '<span class="oss-tag">案件名も出す</span>' : '') +
      '<small>' + esc(nameOf(sh.created_by)) + ' が ' + dday(sh.created_at) + ' に作成</small></div>';
    if (on) {
      h += '<div class="oss-url"><input type="text" readonly value="' + esc(urlOf(sh)) + '" aria-label="リンク" data-oss="sel">' +
        (canShare() ? '<button type="button" class="opm-btn is-pri" data-oss="share">📤 送る</button>' : '') +
        '<button type="button" class="opm-btn' + (canShare() ? '' : ' is-pri') + '" data-oss="copy">📋 コピー</button>' +
        '<a class="opm-btn" href="' + esc(urlOf(sh)) + '" target="_blank" rel="noopener">👁 相手の画面</a></div>' +
        '<div class="oss-meta"><span>⏳ ' + dday(sh.expires_at) + ' まで <button type="button" class="opm-link" data-oss="extend" title="期限を 30 日延ばす">＋30日</button></span>' +
        '<span>👀 開かれた ' + (sh.views || 0) + ' 回' + (sh.last_view_at ? '（最後 ' + dt(sh.last_view_at) + '）' : '') + '</span>' +
        '<span>🔄 ' + (sh.snap_at ? '最終更新 ' + dt(sh.snap_at) : '準備中…') + '</span>' +
        '<button type="button" class="opm-link oss-stop" data-oss="stop">止める</button></div>';
    } else {
      h += '<div class="oss-meta"><span>' + (gone ? '⏳ 期限（' + dday(sh.expires_at) + '）が過ぎて止まりました <button type="button" class="opm-link" data-oss="extend">＋30日で再開</button>' : '⛔ ' + dt(sh.revoked_at) + ' に ' + esc(nameOf(sh.revoked_by)) + ' が止めました') + '</span>' +
        '<span>👀 開かれた ' + (sh.views || 0) + ' 回</span></div>';
    }
    return h + '</li>';
  }
  function render() {
    const body = $('ossBody'); if (!body) return;
    const a = api();
    $('ossSub').textContent = a ? a.label(S.target) : '';
    if (S.missing) { body.innerHTML = '<div class="oss-empty">🛠 サーバー側の準備がまだです。管理者が Supabase で <code>docs/sql/ops-ms-share.sql</code> を実行すると使えます。</div>'; return; }
    const mine = S.list.filter(x => x.target === S.target), on = mine.filter(live), off = mine.filter(x => !live(x));
    let h = '<p class="oss-lead">⛳ チェックポイントの日付（CY カット・ETD・ETA・搬入日・配送日など）と、お客様・サブコンの作業の期限を、<b>ログインなしで見られるページ</b>にします。日付を直して保存すると、ページも自動で最新になります。<br><small>社内メモ・やりとり・料金・担当者の名前・お客様やサブコンの名前は載りません。リンクを知っている人ならだれでも見られるので、渡す相手ごとに作り、要らなくなったら止めてください。</small></p>' +
      '<form class="oss-new" data-oss="form"><label>渡す相手<input type="text" id="ossLabel" maxlength="60" placeholder="例：お客様 ○○様／代理店 △△" autocomplete="off"></label>' +
      '<label class="oss-chk"><input type="checkbox" id="ossTitleOn"> 案件名も出す</label>' +
      '<button type="submit" class="opm-btn is-pri"' + (S.busy ? ' disabled' : '') + '>＋ リンクを作る</button></form>';
    h += on.length ? '<ul class="oss-list">' + on.map(rowHtml).join('') + '</ul>' : '<div class="oss-empty">まだリンクはありません。渡す相手の名前を入れて［＋ リンクを作る］を押してください。</div>';
    if (off.length) h += '<details class="oss-old"><summary>止めたリンク・期限が過ぎたリンク ' + off.length + '</summary><ul class="oss-list">' + off.map(rowHtml).join('') + '</ul></details>';
    h += '<p class="oss-note">⏳ 期限は「最後の予定日の 30 日あと」で、日付が変わると自動で延びます。</p>';
    body.innerHTML = h;
  }
  async function create() {
    const c = client(), a = api(); if (!c || !a || S.busy) return;
    const label = ($('ossLabel') && $('ossLabel').value || '').trim();
    if (!label) { toast('⚠️ 渡す相手の名前を入れてください（あとで止めるときの目印になります）', 'warn', 4000); if ($('ossLabel')) $('ossLabel').focus(); return; }
    const opts = { title: !!($('ossTitleOn') && $('ossTitleOn').checked) };
    const snap = a.snap(S.target, opts); if (!snap) { toast('⚠️ 案件が見つかりません', 'warn'); return; }
    S.busy = true; render();
    const row = { target: S.target, label, opts, snap, snap_hash: hashOf(snap), snap_at: new Date().toISOString() };
    row.expires_at = expiresFor({ created_at: new Date().toISOString(), opts }, snap);
    const { data, error } = await c.from('ops_ms_shares').insert(row).select('id,token,target,label,opts,snap_hash,snap_at,expires_at,revoked_at,revoked_by,views,last_view_at,created_by,created_at');
    S.busy = false;
    if (error || !data || !data[0]) {
      if (isMissing(error)) S.missing = true; else toast('⚠️ リンクを作れませんでした' + (error ? '：' + error.message : ''), 'warn', 5000);
      render(); return;
    }
    S.list.push(data[0]); render();
    const li = $('ossBody') && $('ossBody').querySelector('.oss-row[data-id="' + data[0].id + '"]');
    if (li) { li.classList.add('is-new'); try { li.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { li.scrollIntoView(); } }
    if (touch()) { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); toast('🔗 リンクを作りました。' + (canShare() ? '［📤 送る］か［📋 コピー］' : '［📋 コピー］') + 'で相手に渡してください', 'success', 4500); }
    else copy(data[0], '🔗 リンクを作ってコピーしました。メールなどに貼って渡してください');
  }
  async function copy(sh, msg) {
    const u = urlOf(sh);
    let ok = false;
    try { if (window.SharedUI && window.SharedUI.copyToClipboard) ok = await window.SharedUI.copyToClipboard(u); else if (navigator.clipboard) { await navigator.clipboard.writeText(u); ok = true; } } catch (e) { ok = false; }
    toast(ok ? (msg || '📋 リンクをコピーしました') : '⚠️ コピーできませんでした。欄を選んでコピーしてください', ok ? 'success' : 'warn', 3500);
  }
  async function patch(sh, body) {
    const c = client(); if (!c) return false;
    const { data, error } = await c.from('ops_ms_shares').update(body).eq('id', sh.id).select('id,expires_at,revoked_at,revoked_by,opts,snap_hash,snap_at');
    if (error || !data || !data[0]) { toast('⚠️ 保存できませんでした' + (error ? '：' + error.message : ''), 'warn', 5000); return false; }
    Object.assign(sh, data[0]); return true;
  }
  async function onClick(e) {
    const ov = $('ossModal');
    if (e.target === ov) return close();
    const b = e.target.closest('[data-oss]'); if (!b) return;
    const act = b.dataset.oss, li = b.closest('.oss-row'), sh = li ? S.list.find(x => x.id === li.dataset.id) : null;
    if (act === 'close') close();
    else if (act === 'sel') b.select();
    else if (act === 'copy' && sh) copy(sh);
    else if (act === 'share' && sh) {
      const a = api(), lbl = a ? a.label(sh.target) : '';
      try { await navigator.share({ title: '出荷の予定' + (lbl ? '　' + lbl : ''), text: '出荷の予定（チェックポイントの日付）です。日付が変わるとページも自動で新しくなります。', url: urlOf(sh) }); }
      catch (er) { if (!er || er.name !== 'AbortError') copy(sh); }
    }
    else if (act === 'stop' && sh) {
      const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'このリンクを止めますか？', lines: ['「' + (sh.label || '名前なし') + '」に渡したリンクは、すぐに開けなくなります。', '止めたリンクは元に戻せません（また見せるときは新しいリンクを作ります）。'], okLabel: '止める', danger: true }) : true;
      if (!ok) return;
      if (await patch(sh, { revoked_at: new Date().toISOString() })) { toast('⛔ リンクを止めました'); render(); }
    } else if (act === 'extend' && sh) {
      const cur = Date.parse(sh.expires_at || '') || Date.now(), from = Math.max(cur, Date.now());
      const until = ymdAdd(jstYmd(from), DAYS), opts = Object.assign({}, sh.opts || {}, { until });
      if (await patch(sh, { opts, expires_at: endOf(until) > (sh.expires_at || '') ? endOf(until) : sh.expires_at })) { toast('⏳ 期限を ' + until.slice(5).replace('-', '/') + ' まで延ばしました'); render(); }
    }
  }
  function onSubmit(e) { if (e.target && e.target.matches && e.target.matches('#ossModal form[data-oss="form"]')) { e.preventDefault(); create(); } }
  document.addEventListener('submit', onSubmit, true);

  window.opsShareOpen = async function (target) {
    if (!target) return;
    ensure(); S.target = target;
    $('ossModal').hidden = false; render(); fit();
    await load(); render();
    if (!S.missing) syncAll(target);
    const f = $('ossLabel'); if (f && !touch()) f.focus();   // スマホはいきなりキーボードを出さない
  };
  window.opsShareState = () => ({ loaded: S.loaded, missing: S.missing, list: S.list.slice() });
  window.opsShareSync = () => syncAll();
})();
