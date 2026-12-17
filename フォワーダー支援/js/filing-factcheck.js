// ========== 🔎 各国の事前申告（ファイリング）の AI ファクトチェック（2026-12・第 2 版） ==========
// 「📡 ファイリングルール」タブ（#tab-filing）の記載が今も正しいかを、AI（Claude Opus・ウェブ検索つき）に確かめさせる。
//   ・実行できるのは管理者だけ（画面のボタンも、サーバー ai-ocr の action:'factCheck' も、保存の表の決まりも）。
//   ・使った量はチームの分として記録される（個人の上限には数えない。チームの月の上限に届いていれば動かない）。
//   ・国ごと（＋全世界の VGM）に AI に送る。2 段がまえ＝まず stage:'first'（Sonnet）、⚠／❓・失敗なら stage なし（Opus）で確かめ直す。調べる文はページ（js/filing-page.js の window.filingTopics()）から。
//   ・第 2 版：結果は **サーバーが国ごとに** 表 fact_checks に保存する（result = {v:2, topics:[{key,name,summary,items}]}）。
//     画面が途中で通信を失っても、サーバーで終わった国の結果は残る。画面は終わったあと表を読み直すだけ。
//   ・表示は「国ごとのいちばん新しい結果」。第 1 版（ページ全体を 1 行に保存）の結果は「前のページの記載へのチェック」として畳んで残す。
//   ・ページは書き換えない。結果は「直すべき所の候補」。
//   ・窓口：window.ffcStatus(key)→{date, by, n:{ok,changed,unclear}, error}／window.ffcCountryHtml(key, name)
//          window.ffcSetSelected(key, name)（ページが選んでいる国）／結果が変わると document に 'ffc:changed'
(function () {
  'use strict';
  const TABLE = 'fact_checks', PAGE = 'filing';
  const RECENT_DAYS = 30;       // これより新しいチェックがあれば、もう一度押すときに一言そえる
  const OLD_DAYS = 180;         // これより古い結果は「古い」として、まとめてチェックの対象にする
  const PARALLEL = 2;
  // 2 段がまえ（2026-12）：まず Sonnet（約 $0.35）で全部の国を下調べ → ⚠／❓ が出た国だけ Opus（約 $0.7）で確かめ直す
  const EST_PER_TOPIC = 0.5;    // 1 か国の料金の目安（米ドル・Sonnet＋確かめ直しが 3 分の 1 ほど出るとして）
  const needsConfirm = items => (items || []).some(x => x.verdict === 'changed' || x.verdict === 'unclear');
  const VERDICT = {
    ok: { icon: '✓', label: '合っている', cls: 'ffc-ok' },
    changed: { icon: '⚠', label: '変わっているかも', cls: 'ffc-changed' },
    unclear: { icon: '❓', label: '確かめられない', cls: 'ffc-unclear' },
  };

  let _by = {};             // key → {row, topic}（国ごとのいちばん新しい結果）
  let _legacy = null;       // 第 1 版の結果（いちばん新しい 1 行）
  let _last = null;         // いちばん新しいチェックの行（日付・だれ）
  let _ready = null;        // true＝表がある／false＝表が無い（SQL 未実行）／null＝まだ読んでいない
  let _loading = null, _loadedAt = 0;
  let _running = null;      // 実行中の進み具合 {done, total, now:[名前]}
  let _sel = { key: '', name: '' };
  let _scope = 'sel';
  let _bound = false;

  const esc = s => (typeof window.escHtml === 'function' ? window.escHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms || 3000); };
  const db = () => window.SupabaseClient || (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const isAdmin = () => window._myRole === 'admin';
  const card = () => document.getElementById('ffcCard');
  const tab = () => document.getElementById('tab-filing');
  const who = email => (typeof window._bmNameFor === 'function' ? window._bmNameFor(email) : (email ? String(email).split('@')[0] : ''));
  const fmtDate = ts => { const d = new Date(ts); return isNaN(d) ? '' : d.toLocaleDateString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit' }); };
  const daysAgo = ts => { const d = new Date(ts); return isNaN(d) ? null : Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000)); };
  const safeUrl = u => (/^https?:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : '');
  const usd = n => '$' + (Math.round((+n || 0) * 100) / 100).toFixed(2);
  const todayIso = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const topicsAll = () => (typeof window.filingTopics === 'function' ? window.filingTopics() : []);
  const countsOfItems = items => { const n = { ok: 0, changed: 0, unclear: 0 }; (items || []).forEach(x => { if (n[x.verdict] != null) n[x.verdict]++; }); return n; };
  const changed = () => document.dispatchEvent(new CustomEvent('ffc:changed'));

  // ---------- 読み込み ----------
  async function load(force) {
    if (_loading) return _loading;
    if (!force && _ready !== null && Date.now() - _loadedAt < 5 * 60 * 1000) return;
    const c = db(); if (!c) { render(); return; }
    _loading = (async () => {
      const { data, error } = await c.from(TABLE).select('*').eq('page', PAGE).order('checked_at', { ascending: false }).limit(500);
      if (error) { if (/does not exist|schema cache|relation/i.test(error.message || '')) _ready = false; _by = {}; _legacy = null; _last = null; }
      else {
        _ready = true; _by = {}; _legacy = null; _last = (data && data[0]) || null;
        (data || []).forEach(row => {
          const res = row.result || {};
          if (res.v === 2) (res.topics || []).forEach(t => { if (t && t.key && !_by[t.key]) _by[t.key] = { row, topic: t }; });
          else if (!_legacy) _legacy = row;
        });
      }
      _loadedAt = Date.now();
    })();
    try { await _loading; } finally { _loading = null; }
    render(); changed();
  }

  // ---------- 窓口（ページから使う） ----------
  function status(key) {
    const b = key && _by[key]; if (!b) return null;
    return { date: b.row.checked_at, by: b.row.checked_by || '', n: countsOfItems(b.topic.items), cost: b.row.cost_usd, error: b.topic.error || '' };
  }

  // ---------- 表示 ----------
  function itemHtml(x) {
    const v = VERDICT[x.verdict] || VERDICT.unclear;
    const src = (x.sources || []).map(s => { const u = safeUrl(s.url); return u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(s.title || u.replace(/^https?:\/\//, '').slice(0, 60))}</a>` : ''; }).filter(Boolean).join('　');
    return `<li class="ffc-item ${v.cls}">
      <span class="ffc-tag ${v.cls}">${v.icon} ${v.label}</span>
      <div class="ffc-body">
        ${x.field || x.regime ? `<div class="ffc-field">${esc([x.regime, x.field].filter(Boolean).join(' ・ '))}</div>` : ''}
        ${x.page ? `<div class="ffc-line"><b>ページ：</b>${esc(x.page)}</div>` : ''}
        ${x.finding ? `<div class="ffc-line"><b>調べた結果：</b>${esc(x.finding)}</div>` : ''}
        ${x.fix ? `<div class="ffc-line ffc-fix"><b>直し方の案：</b>${esc(x.fix)}</div>` : ''}
        ${src ? `<div class="ffc-src">🔗 ${src}</div>` : ''}
      </div></li>`;
  }
  const ORDER = { changed: 0, unclear: 1, ok: 2 };
  function chipsHtml(n, err) {
    if (err) return '<span class="ffc-tag ffc-unclear">チェックできませんでした</span>';
    return ['changed', 'unclear', 'ok'].filter(k => n[k]).map(k => `<span class="ffc-tag ${VERDICT[k].cls}" title="${VERDICT[k].label}">${VERDICT[k].icon} ${n[k]}</span>`).join('');
  }
  function itemsHtml(t) {
    const items = (t.items || []).slice().sort((a, b) => (ORDER[a.verdict] ?? 1) - (ORDER[b.verdict] ?? 1));
    return `${t.error ? `<p class="ffc-err">⚠️ ${esc(t.error)}</p>` : ''}
      ${t.summary ? `<p class="ffc-sum">${esc(t.summary)}</p>` : ''}
      ${items.length ? `<ul class="ffc-items">${items.map(itemHtml).join('')}</ul>` : ''}`;
  }
  function topicHtml(t, row) {
    const n = countsOfItems(t.items);
    return `<details class="ffc-topic" data-ffc-topic="${esc(t.key)}"${n.changed ? ' open' : ''}>
      <summary><span class="ffc-tname">${esc(t.name)}</span>${chipsHtml(n, t.error)}${row ? `<span class="ffc-tdate">${esc(fmtDate(row.checked_at))}</span>` : ''}</summary>
      ${itemsHtml(t)}
    </details>`;
  }
  // どのモデルで調べた結果か（2 段がまえの 1 段目＝Sonnet で下調べ／2 段目＝Opus で確かめ直し）
  function modelTag(b) {
    const m = String(b.row.model || '');
    const name = /opus/i.test(m) ? 'Opus' : /sonnet/i.test(m) ? 'Sonnet' : /haiku/i.test(m) ? 'Haiku' : '';
    if (!name) return '';
    return ` <span class="ffc-model" title="${esc(m)}">${b.topic.stage === 'first' ? name + ' で下調べ' : b.topic.stage === 'confirm' ? name + ' で確かめ直し' : name}</span>`;
  }
  // 国のカードの上に出す、その国の結果（ページ js/filing-page.js から呼ぶ）
  function countryHtml(key, name) {
    if (!key) return '';
    const b = _by[key];
    const btn = isAdmin() && _ready !== false && db() && !_running ? `<button type="button" class="btn ffc-one" data-ffc="one" data-key="${esc(key)}">🔎 この${key === 'VGM' ? '項目' : '国'}をチェック</button>` : '';
    if (!b) {
      if (_ready === false || !db()) return '';
      return `<div class="ffc-cbox is-none" data-ffc-country="${esc(key)}"><span class="ffc-cl">🤖 AI ファクトチェック：<b>まだチェックしていません</b></span>${btn}</div>`;
    }
    const n = countsOfItems(b.topic.items), d = daysAgo(b.row.checked_at);
    const cls = b.topic.error ? 'is-err' : n.changed ? 'is-changed' : n.unclear ? 'is-unclear' : 'is-ok';
    return `<details class="ffc-cbox ${cls}" data-ffc-country="${esc(key)}"${n.changed ? ' open' : ''}>
      <summary><span class="ffc-cl">🤖 AI ファクトチェック：<b>${esc(fmtDate(b.row.checked_at))}</b>${modelTag(b)}${b.row.checked_by ? '（' + esc(who(b.row.checked_by)) + '）' : ''}${d != null ? ` ・ <span class="ffc-days${d >= OLD_DAYS ? ' is-old' : ''}">${d === 0 ? '今日' : d + ' 日前'}</span>` : ''}</span>${chipsHtml(n, b.topic.error)}${btn}</summary>
      <div class="ffc-cbody">${itemsHtml(b.topic)}<p class="ffc-cnote">AI もまちがえます。直す前に根拠のページで確かめてください${key !== 'VGM' && name ? '（' + esc(name) + '）' : ''}。</p></div>
    </details>`;
  }
  function scopeList(scope) {
    const all = topicsAll();
    if (scope === 'all') return all;
    if (scope === 'stale') return all.filter(t => { const s = status(t.key); if (!s || s.error) return true; const d = daysAgo(s.date); return d == null || d >= OLD_DAYS; });
    return all.filter(t => t.key === _sel.key);
  }
  function render() {
    const el = card(); if (!el) return;
    bind();
    const all = topicsAll();
    const keys = all.map(t => t.key);
    const done = keys.filter(k => _by[k]);
    const tot = { ok: 0, changed: 0, unclear: 0 };
    done.forEach(k => { const n = countsOfItems(_by[k].topic.items); tot.ok += n.ok; tot.changed += n.changed; tot.unclear += n.unclear; });
    const r = _last, days = r ? daysAgo(r.checked_at) : null;
    const last = r
      ? `<span class="ffc-last" id="ffcLast">最終チェック：<b>${esc(fmtDate(r.checked_at))}</b>${r.checked_by ? '（' + esc(who(r.checked_by)) + '）' : ''}${days != null ? ` ・ <span class="ffc-days${days >= OLD_DAYS ? ' is-old' : ''}">${days === 0 ? '今日' : days + ' 日前'}</span>` : ''}</span>`
      : `<span class="ffc-last" id="ffcLast">${_ready === false ? 'まだ使えません（管理者が SQL「filing-fact-check.sql」を実行すると使えます）' : (_ready === null && !db() ? 'ログインすると、チェックの結果と実行日が見られます' : 'まだチェックしていません')}</span>`;
    const canRun = isAdmin() && _ready !== false && db();
    let ctl;
    if (_running) ctl = `<span class="ffc-prog" id="ffcProg" role="status">⏳ 調べています… ${_running.done} / ${_running.total}${_running.now.length ? '（' + esc(_running.now.join('・')) + '）' : ''}</span>`;
    else if (canRun) {
      const nSel = scopeList('sel').length, nStale = scopeList('stale').length;
      const nOf = { sel: nSel, stale: nStale, all: all.length };
      if (!nOf[_scope]) _scope = ['sel', 'stale', 'all'].find(k => nOf[k]) || 'all';
      const opt = (v, label, n) => `<option value="${v}"${_scope === v ? ' selected' : ''}${n ? '' : ' disabled'}>${esc(label)}（${n}・約 ${usd(n * EST_PER_TOPIC)}）</option>`;
      ctl = `<label class="ffc-scope"><span class="sr-only">チェックする範囲</span><select id="ffcScope" data-ffc="scope">`
        + opt('sel', '選んでいる国：' + (_sel.name || '—'), nSel)
        + opt('stale', 'まだ・' + OLD_DAYS + ' 日以上前の国', nStale)
        + opt('all', '全部の国', all.length)
        + `</select></label><button type="button" class="btn ffc-run" id="ffcRun" data-ffc="run">🔎 チェックする</button>`;
    } else ctl = (r || _ready !== false) ? '<span class="ffc-note">実行は管理者だけ</span>' : '';
    const chips = done.length ? ['changed', 'unclear', 'ok'].map(k => `<span class="ffc-tag ${VERDICT[k].cls}" title="${VERDICT[k].label}">${VERDICT[k].icon} ${VERDICT[k].label} ${tot[k]}</span>`).join('') : '';
    const list = done.map(k => topicHtml(Object.assign({}, _by[k].topic, { name: (all.find(t => t.key === k) || {}).name || _by[k].topic.name }), _by[k].row)).join('');
    const legacy = _legacy && _legacy.result && (_legacy.result.topics || []).length
      ? `<details class="ffc-legacy" id="ffcLegacy"><summary>前のページの記載へのチェック（${esc(fmtDate(_legacy.checked_at))}・ページを作り直す前の文が対象。直した点はいまのページに反映済み）</summary>${(_legacy.result.topics || []).map(t => topicHtml(t, null)).join('')}</details>` : '';
    el.innerHTML = `
      <div class="ffc-head">
        <div class="section-title ffc-title">🤖 AI ファクトチェック</div>
        <div class="ffc-meta">${last}${ctl}</div>
      </div>
      <p class="ffc-desc">AI が各国の税関などの今の情報をウェブで調べて、このページの記載と比べます。まず Claude Sonnet で調べ、「⚠」「❓」が出た国だけ Claude Opus で確かめ直します。国ごとに、終わった国から結果が残ります。結果は「直すべき所の候補」です。AI もまちがえるので、直す前に根拠のページで確かめてください。使った量はチームの分から引かれます（1 か国 約 ${usd(EST_PER_TOPIC)}〜）。</p>
      ${chips ? `<div class="ffc-chips" id="ffcChips">${chips}<span class="ffc-cost">チェック済み ${done.length} / ${keys.length}</span></div>` : ''}
      ${list ? `<details class="ffc-all" id="ffcAll"><summary>国ごとの結果をくわしく見る（${done.length}）</summary>${list}</details>` : ''}
      ${legacy}`;
  }
  function goTopic(key) {
    const el = card(); if (!el) return;
    const all = el.querySelector('#ffcAll'); if (all) all.open = true;
    const d = el.querySelector(`[data-ffc-topic="${CSS.escape(key)}"]`);
    if (d) { d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); d.classList.add('ffc-flash'); setTimeout(() => d.classList.remove('ffc-flash'), 1600); }
  }

  // ---------- 実行 ----------
  async function run(list) {
    if (_running) return;
    if (!isAdmin()) { toast('ファクトチェックは管理者だけが実行できます', 'warn'); return; }
    if (typeof window.aiOcrPost !== 'function') { toast('⚠️ AI の部品が読み込まれていません', 'warn'); return; }
    const topics = (list || []).filter(t => t && t.text);
    if (!topics.length) { toast('確かめる国がありません', 'warn'); return; }
    const recent = topics.map(t => status(t.key)).filter(s => s && !s.error && daysAgo(s.date) < RECENT_DAYS);
    const names = topics.map(t => t.name);
    const lines = [
      `${topics.length === 1 ? names[0] : names.slice(0, 4).join('・') + (names.length > 4 ? ' ほか（' + names.length + '）' : '')}の事前申告を、AI がウェブで調べて確かめます。1 か国 1〜3 分かかります。`,
      'まず Claude Sonnet で調べ、「⚠ 変わっているかも」「❓ 確かめられない」が出た国だけ Claude Opus で確かめ直します（2 段がまえ）。',
      `チームの AI 使用量から使います（目安 約 ${usd(topics.length * EST_PER_TOPIC)}・確かめ直しが多いともう少しかかります）。`,
      'ページに書いてある文だけを送ります（お客様・案件の情報は送りません）。',
    ];
    if (recent.length) lines.unshift(`⚠️ このうち ${recent.length} つは ${RECENT_DAYS} 日以内にチェック済みです。制度はそれほど早く変わらないので、急がなければ次の機会でも大丈夫です。`);
    const go = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: '🔎 AI ファクトチェックを実行しますか？', lines, okLabel: 'チェックする' })
      : window.confirm(lines.join('\n'));
    if (!go) return;

    let cost = 0, ok = 0, fail = 0, lost = 0, confirmed = 0, stop = null;
    _running = { done: 0, total: topics.length, now: [] };
    render(); changed();
    let next = 0;
    async function worker() {
      while (next < topics.length && !stop) {
        const t = topics[next++];
        _running.now.push(t.name); render();
        const ask = stage => window.aiOcrPost(Object.assign({ action: 'factCheck', key: t.key, topic: t.name, text: t.text, today: todayIso() }, stage ? { stage } : {}));
        let r = await ask('first');   // 1 段目：Sonnet
        if (r && r.usage && r.usage.usd != null) cost += r.usage.usd;
        const hardStop = x => x && /admin_only|team_limit|user_limit|spend_limit|credit|not_configured|disabled|bad_key|nofunction|login|bad_action/.test(x.error || '');
        // 2 段目：⚠／❓ が出た国・1 段目が失敗した国は Opus で確かめ直す
        if (!hardStop(r) && !stop && (!r || !r.ok || needsConfirm(r.items))) {
          _running.now = _running.now.map(x => (x === t.name ? t.name + '（確かめ直し）' : x)); render();
          const r2 = await ask('');
          if (r2 && r2.usage && r2.usage.usd != null) cost += r2.usage.usd;
          if (r2 && (r2.ok || !r || !r.ok)) r = r2;
          confirmed++;
        }
        _running.now = _running.now.filter(x => x !== t.name && x !== t.name + '（確かめ直し）');
        if (r && r.ok) { ok++; if (!r.saved) fail++; }
        else {
          // 画面が通信を失っても、サーバーで終わっていれば結果は残る（あとで読み直す）
          if (!r || r.error === 'network' || (r.error === 'error' && r.status >= 500)) lost++; else fail++;
          if (r && /admin_only|team_limit|user_limit|spend_limit|credit|not_configured|disabled|bad_key|nofunction|login|bad_action/.test(r.error || '')) stop = r;
        }
        _running.done++; render();
      }
    }
    try { await Promise.all(Array.from({ length: Math.min(PARALLEL, topics.length) }, worker)); }
    finally { _running = null; }
    await load(true);
    if (stop && !ok) {
      toast('⚠️ ' + (stop.error === 'bad_action' ? 'サーバー側の AI の部品が古いため、ファクトチェックができません（ai-ocr の入れ直しが必要です）' : (stop.message || 'チェックできませんでした')), 'warn', 9000);
      return;
    }
    const after = topics.filter(t => { const s = status(t.key); return s && daysAgo(s.date) === 0; }).length;
    const msg = `${after} / ${topics.length} の国の結果を保存しました` + (cost ? `（${usd(cost)}）` : '') + (confirmed ? `。うち ${confirmed} つは Opus で確かめ直しました` : '')
      + (lost ? `。${lost} つは途中で通信が切れました${after > ok ? '（サーバー側で終わった分は保存済み）' : ''}` : '')
      + (fail ? `。${fail} つはチェックできませんでした` : '');
    toast((after === topics.length ? '✅ ' : '⚠️ ') + msg, after === topics.length ? 'success' : 'warn', 8000);
    if (topics.length === 1) setTimeout(() => { const d = document.querySelector(`[data-ffc-country="${CSS.escape(topics[0].key)}"]`); if (d) { d.open = true; } }, 50);
  }

  // ---------- つなぎ ----------
  function bind() {
    if (_bound) return; const el = card(); if (!el) return; _bound = true;
    el.addEventListener('click', e => { if (e.target.closest('[data-ffc="run"]')) run(scopeList(_scope)); });
    el.addEventListener('change', e => { if (e.target.id === 'ffcScope') { _scope = e.target.value; render(); } });
    const t = tab();
    if (t) t.addEventListener('click', e => {
      const one = e.target.closest('[data-ffc="one"]');
      if (one) { e.preventDefault(); e.stopPropagation(); run(topicsAll().filter(x => x.key === one.dataset.key)); return; }
      const b = e.target.closest('[data-ffc-go]'); if (b) goTopic(b.dataset.ffcGo);
    });
  }
  function setSelected(key, name) {
    const was = _sel.key;
    _sel = { key: key || '', name: name || '' };
    if (was !== _sel.key) { if (_sel.key && !_running) _scope = 'sel'; render(); }
  }
  function initFilingFactCheck() { render(); load(); }
  function ffcOnAuth() { _ready = null; _by = {}; _legacy = null; _last = null; if (tab() && tab().classList.contains('active')) { render(); load(true); } else render(); changed(); }
  window.initFilingFactCheck = initFilingFactCheck;
  window.ffcOnAuth = ffcOnAuth;
  window.ffcStatus = status;
  window.ffcCountryHtml = countryHtml;
  window.ffcSetSelected = setSelected;
  window.ffcEnsure = () => load();   // 見積の画面（country-hints.js）が ⚠ を出すために読む（5 分は読み直さない）
  window.ffcDebug = { topics: () => topicsAll().map(t => ({ key: t.key, name: t.name, chars: t.text.length })), scopeList, render, load, state: () => ({ by: Object.keys(_by), legacy: !!_legacy, ready: _ready, scope: _scope, sel: _sel }) };
  document.addEventListener('DOMContentLoaded', () => { render(); if (tab() && tab().classList.contains('active')) load(); });
})();
