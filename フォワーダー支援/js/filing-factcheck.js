// ========== 🔎 ファイリングルールの AI ファクトチェック（2026-12） ==========
// 「📡 ファイリングルール」タブ（#tab-filing）の記載が今も正しいかを、AI（Claude Opus・ウェブ検索つき）に確かめさせる。
//   ・実行できるのは管理者だけ（画面のボタンも、サーバー ai-ocr の action:'factCheck' も、保存の表の決まりも）。
//   ・使った量はチームの分として記録される（個人の上限には数えない。チームの月の上限に届いていれば動かない）。
//   ・制度ごと（日本・米国・EU …）に 1 回ずつ AI に送る（1 回で調べる回数は 4 回まで）。2 つずつ並べて進める。
//   ・結果と実行日は表 fact_checks（docs/sql/filing-fact-check.sql）に残し、だれが開いても同じ結果と日付が見える。
//   ・ページは書き換えない。結果は「直すべき所の候補」として見せるだけ（一覧の表の行にも ⚠ の札を付ける）。
(function () {
  'use strict';
  const TABLE = 'fact_checks', PAGE = 'filing';
  const RECENT_DAYS = 30;       // これより新しいチェックがあれば、もう一度押すときに一言そえる
  const PARALLEL = 2;
  // 制度のまとまり（key は国・地域ごと。あとで国ごとに情報をひもづけるときにも使える）
  const TOPICS = [
    { key: 'jp', name: '🇯🇵 AFR（日本）', re: /AFR/ },
    { key: 'us', name: '🇺🇸 AMS / ISF（米国）', re: /AMS|ISF/ },
    { key: 'eu', name: '🇪🇺 ENS / ICS2（EU）', re: /ENS|ICS2/ },
    { key: 'ca', name: '🇨🇦 ACI（カナダ）', re: /\bACI\b/ },
    { key: 'uk', name: '🇬🇧 UK Safety & Security（英国）', re: /UK Safety|英国/ },
    { key: 'vgm', name: '⚖️ SOLAS VGM（全世界）', re: /VGM/ },
    { key: 'eg', name: '🇪🇬 NAFEZA / ACID（エジプト）', re: /NAFEZA|ACID|エジプト/ },
    { key: 'me', name: '🇦🇪🇸🇦 UAE・サウジ（FASAH）', re: /UAE|Saudi|サウジ/ },
    { key: 'in', name: '🇮🇳 India IGM（インド）', re: /India|インド/ },
  ];
  const VERDICT = {
    ok: { icon: '✓', label: '合っている', cls: 'ffc-ok' },
    changed: { icon: '⚠', label: '変わっているかも', cls: 'ffc-changed' },
    unclear: { icon: '❓', label: '確かめられない', cls: 'ffc-unclear' },
  };

  let _row = null;          // いちばん新しいチェック（表の 1 行）
  let _ready = null;        // true＝表がある／false＝表が無い（SQL 未実行）／null＝まだ読んでいない
  let _loading = null, _loadedAt = 0;
  let _running = null;      // 実行中の進み具合 {done, total, now:[名前]}
  let _bound = false;

  const esc = s => (typeof window.escHtml === 'function' ? window.escHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms || 3000); };
  const db = () => window.SupabaseClient || (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const isAdmin = () => window._myRole === 'admin';
  const card = () => document.getElementById('ffcCard');
  const who = email => (typeof window._bmNameFor === 'function' ? window._bmNameFor(email) : (email ? String(email).split('@')[0] : ''));
  const fmtDate = ts => { const d = new Date(ts); return isNaN(d) ? '' : d.toLocaleDateString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit' }); };
  const daysAgo = ts => { const d = new Date(ts); return isNaN(d) ? null : Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000)); };
  const safeUrl = u => (/^https?:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : '');
  const usd = n => '$' + (Math.round((+n || 0) * 100) / 100).toFixed(2);
  const todayIso = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  // ---------- ページの文を制度ごとに抜き出す ----------
  const tab = () => document.getElementById('tab-filing');
  const clean = s => String(s || '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  function overviewRows() {
    const t = tab(); if (!t) return [];
    const tbl = t.querySelector('.card:not(.ffc-card) table.inco-table');
    return tbl ? [...tbl.querySelectorAll('tbody tr')] : [];
  }
  const cellText = el => clean(el ? (el.innerText || el.textContent || '') : '').replace(/\n/g, ' ');
  const rowName = tr => cellText(tr.querySelector('td'));
  function topicText(tp) {
    const t = tab(); if (!t) return '';
    const head = overviewRows()[0] && overviewRows()[0].closest('table').querySelector('thead');
    const heads = head ? [...head.querySelectorAll('th')].map(th => cellText(th)) : [];
    const rows = overviewRows().filter(tr => tp.re.test(rowName(tr))).map(tr => [...tr.querySelectorAll('td')].map((td, i) => (heads[i] ? heads[i] + '：' : '') + cellText(td)).join(' ／ '));
    const parts = [];
    if (rows.length) parts.push('【一覧の表】\n' + rows.join('\n'));
    const warn = [...t.querySelectorAll('.card:not(.ffc-card) > div')].find(d => /基準点は制度ごとに異なります/.test(d.textContent));
    if (warn && tp.re.test(warn.textContent)) parts.push('【注意書き】\n' + clean(warn.innerText || warn.textContent));
    t.querySelectorAll('.card:not(.ffc-card)').forEach(c => {
      const title = c.querySelector('.section-title');
      if (!title || /主要国のファイリング制度一覧/.test(title.textContent) || !tp.re.test(title.textContent)) return;
      parts.push('【' + clean(title.textContent) + '】\n' + clean(c.innerText || c.textContent).slice(0, 4000));
    });
    return parts.join('\n\n').slice(0, 7800);
  }

  // ---------- 読み込み ----------
  async function load(force) {
    if (_loading) return _loading;
    if (!force && _ready !== null && Date.now() - _loadedAt < 5 * 60 * 1000) return;
    const c = db(); if (!c) { render(); return; }
    _loading = (async () => {
      const { data, error } = await c.from(TABLE).select('*').eq('page', PAGE).order('checked_at', { ascending: false }).limit(1);
      if (error) { if (/does not exist|schema cache|relation/i.test(error.message || '')) _ready = false; _row = null; }
      else { _ready = true; _row = (data && data[0]) || null; }
      _loadedAt = Date.now();
    })();
    try { await _loading; } finally { _loading = null; }
    render();
  }

  // ---------- 表示 ----------
  function countsOf(result) {
    const n = { ok: 0, changed: 0, unclear: 0 };
    ((result && result.topics) || []).forEach(t => (t.items || []).forEach(x => { if (n[x.verdict] != null) n[x.verdict]++; }));
    return n;
  }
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
  function topicHtml(t) {
    const items = (t.items || []).slice().sort((a, b) => (ORDER[a.verdict] ?? 1) - (ORDER[b.verdict] ?? 1));
    const n = { ok: 0, changed: 0, unclear: 0 }; items.forEach(x => { if (n[x.verdict] != null) n[x.verdict]++; });
    const chips = t.error ? '<span class="ffc-tag ffc-unclear">チェックできませんでした</span>'
      : ['changed', 'unclear', 'ok'].filter(k => n[k]).map(k => `<span class="ffc-tag ${VERDICT[k].cls}">${VERDICT[k].icon} ${n[k]}</span>`).join('');
    return `<details class="ffc-topic" data-ffc-topic="${esc(t.key)}"${n.changed ? ' open' : ''}>
      <summary><span class="ffc-tname">${esc(t.name)}</span>${chips}</summary>
      ${t.error ? `<p class="ffc-err">⚠️ ${esc(t.error)}</p>` : ''}
      ${t.summary ? `<p class="ffc-sum">${esc(t.summary)}</p>` : ''}
      ${items.length ? `<ul class="ffc-items">${items.map(itemHtml).join('')}</ul>` : ''}
    </details>`;
  }
  function render() {
    const el = card(); if (!el) return;
    bind();
    const r = _row, res = r && r.result || null;
    const n = countsOf(res);
    const days = r ? daysAgo(r.checked_at) : null;
    const last = r
      ? `<span class="ffc-last" id="ffcLast">最終チェック：<b>${esc(fmtDate(r.checked_at))}</b>${r.checked_by ? '（' + esc(who(r.checked_by)) + '）' : ''}${days != null ? ` ・ <span class="ffc-days${days >= 180 ? ' is-old' : ''}">${days === 0 ? '今日' : days + ' 日前'}</span>` : ''}</span>`
      : `<span class="ffc-last" id="ffcLast">${_ready === false ? 'まだ使えません（管理者が SQL「filing-fact-check.sql」を実行すると使えます）' : (_ready === null && !db() ? 'ログインすると、チェックの結果と実行日が見られます' : 'まだチェックしていません')}</span>`;
    const chips = r ? ['changed', 'unclear', 'ok'].map(k => `<span class="ffc-tag ${VERDICT[k].cls}" title="${VERDICT[k].label}">${VERDICT[k].icon} ${VERDICT[k].label} ${n[k]}</span>`).join('') : '';
    const canRun = isAdmin() && _ready !== false && db();
    const btn = _running
      ? `<span class="ffc-prog" id="ffcProg" role="status">⏳ 調べています… ${_running.done} / ${_running.total}${_running.now.length ? '（' + esc(_running.now.join('・')) + '）' : ''}</span>`
      : (canRun ? `<button type="button" class="btn ffc-run" id="ffcRun" data-ffc="run">🔎 チェックする</button>` : (r || _ready !== false ? '<span class="ffc-note">実行は管理者だけ</span>' : ''));
    el.innerHTML = `
      <div class="ffc-head">
        <div class="section-title ffc-title">🤖 AI ファクトチェック</div>
        <div class="ffc-meta">${last}${btn}</div>
      </div>
      <p class="ffc-desc">AI（Claude Opus）が各国の税関などの今の情報をウェブで調べて、このページの記載と比べます。結果は「直すべき所の候補」です。AI もまちがえるので、直す前に根拠のページで確かめてください。使った量はチームの分から引かれます。</p>
      ${chips ? `<div class="ffc-chips" id="ffcChips">${chips}${r && r.cost_usd != null ? `<span class="ffc-cost">料金の目安 ${esc(usd(r.cost_usd))}</span>` : ''}</div>` : ''}
      ${res && (res.topics || []).length ? `<details class="ffc-all" id="ffcAll"${n.changed ? ' open' : ''}><summary>結果をくわしく見る（${(res.topics || []).length} 制度）</summary>${(res.topics || []).map(topicHtml).join('')}</details>` : ''}`;
    markTable(res);
  }
  // 一覧の表の行に、変わっているかもしれない制度の札を付ける（押すと結果へ）
  function markTable(res) {
    overviewRows().forEach(tr => { const b = tr.querySelector('.ffc-rowtag'); if (b) b.remove(); });
    if (!res) return;
    (res.topics || []).forEach(t => {
      const tp = TOPICS.find(x => x.key === t.key); if (!tp) return;
      const bad = (t.items || []).filter(x => x.verdict === 'changed');
      if (!bad.length) return;
      overviewRows().filter(tr => tp.re.test(rowName(tr))).forEach(tr => {
        const td = tr.querySelector('td'); if (!td) return;
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'ffc-rowtag'; b.dataset.ffcGo = t.key;
        b.textContent = '⚠ 要確認'; b.title = 'AI ファクトチェックで、今の情報と違うかもしれない記載がありました（押すと結果へ）';
        td.appendChild(b);
      });
    });
  }
  function goTopic(key) {
    const el = card(); if (!el) return;
    const all = el.querySelector('#ffcAll'); if (all) all.open = true;
    const d = el.querySelector(`[data-ffc-topic="${CSS.escape(key)}"]`);
    if (d) { d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); d.classList.add('ffc-flash'); setTimeout(() => d.classList.remove('ffc-flash'), 1600); }
  }

  // ---------- 実行 ----------
  async function run() {
    if (_running) return;
    if (!isAdmin()) { toast('ファクトチェックは管理者だけが実行できます', 'warn'); return; }
    if (typeof window.aiOcrPost !== 'function') { toast('⚠️ AI の部品が読み込まれていません', 'warn'); return; }
    const topics = TOPICS.map(tp => ({ tp, text: topicText(tp) })).filter(x => x.text);
    if (!topics.length) { toast('確かめる文が見つかりませんでした', 'warn'); return; }
    const days = _row ? daysAgo(_row.checked_at) : null;
    const lines = [
      `${topics.length} の制度を、AI（Claude Opus）がウェブで調べて確かめます。数分かかります。`,
      'チームの AI 使用量から使います（1 回 約 $1〜2 が目安）。',
      'ページに書いてある文だけを送ります（お客様・案件の情報は送りません）。',
    ];
    if (days != null && days < RECENT_DAYS) lines.unshift(`⚠️ ${days === 0 ? '今日' : days + ' 日前'}にチェック済みです。制度はそれほど早く変わらないので、急がなければ次の機会でも大丈夫です。`);
    const go = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: '🔎 AI ファクトチェックを実行しますか？', lines, okLabel: 'チェックする' })
      : window.confirm(lines.join('\n'));
    if (!go) return;

    const out = new Array(topics.length);
    let cost = 0, costKnown = true, model = '', stop = null;
    _running = { done: 0, total: topics.length, now: [] };
    render();
    let next = 0;
    async function worker() {
      while (next < topics.length && !stop) {
        const i = next++, { tp, text } = topics[i];
        _running.now.push(tp.name.replace(/^\S+\s/, '')); render();
        const r = await window.aiOcrPost({ action: 'factCheck', topic: tp.name.replace(/^[^\w(（]+/u, '').trim() || tp.name, text, today: todayIso() });
        _running.now = _running.now.filter(x => x !== tp.name.replace(/^\S+\s/, ''));
        if (r && r.usage) { if (r.usage.usd == null) costKnown = false; else cost += r.usage.usd; if (r.usage.model) model = r.usage.model; }
        if (r && r.ok) out[i] = { key: tp.key, name: tp.name, summary: r.summary || '', items: r.items || [] };
        else {
          out[i] = { key: tp.key, name: tp.name, summary: '', items: [], error: (r && r.message) || 'チェックできませんでした' };
          // 続けても同じ理由で止まるもの（管理者でない・上限・支出の上限・鍵・未配置）は、残りを止める
          if (r && /admin_only|team_limit|user_limit|spend_limit|credit|not_configured|disabled|bad_key|nofunction|login|bad_action/.test(r.error || '')) stop = r;
        }
        _running.done++; render();
      }
    }
    try { await Promise.all(Array.from({ length: Math.min(PARALLEL, topics.length) }, worker)); }
    finally { _running = null; }
    const done = out.filter(Boolean);
    if (stop && !done.some(t => !t.error)) {
      render();
      toast('⚠️ ' + (stop.error === 'bad_action' ? 'サーバー側の AI の部品が古いため、ファクトチェックができません（ai-ocr の入れ直しが必要です）' : (stop.message || 'チェックできませんでした')), 'warn', 9000);
      return;
    }
    const result = { topics: done, counts: countsOf({ topics: done }), v: 1 };
    const row = { page: PAGE, model, cost_usd: costKnown ? Math.round(cost * 10000) / 10000 : null, result };
    const c = db();
    let saved = false;
    if (c) {
      const { data, error } = await c.from(TABLE).insert(row).select().single();
      if (!error && data) { _row = data; _ready = true; saved = true; }
    }
    if (!saved) _row = Object.assign({ checked_at: new Date().toISOString(), checked_by: '' }, row);
    render();
    const n = result.counts;
    toast((saved ? '✅ チェックしました' : '⚠️ チェックしましたが、結果を保存できませんでした（SQL「filing-fact-check.sql」が未実行かもしれません）') + `：⚠ ${n.changed}・❓ ${n.unclear}・✓ ${n.ok}`, saved ? 'success' : 'warn', 7000);
  }

  // ---------- つなぎ ----------
  function bind() {
    if (_bound) return; const el = card(); if (!el) return; _bound = true;
    el.addEventListener('click', e => { if (e.target.closest('[data-ffc="run"]')) run(); });
    const t = tab();
    if (t) t.addEventListener('click', e => { const b = e.target.closest('[data-ffc-go]'); if (b) goTopic(b.dataset.ffcGo); });
  }
  function initFilingFactCheck() { render(); load(); }
  function ffcOnAuth() { _ready = null; _row = null; if (tab() && tab().classList.contains('active')) { render(); load(true); } else render(); }
  window.initFilingFactCheck = initFilingFactCheck;
  window.ffcOnAuth = ffcOnAuth;
  window.ffcDebug = { topicText: key => topicText(TOPICS.find(t => t.key === key) || TOPICS[0]), topics: () => TOPICS.map(t => ({ key: t.key, name: t.name, chars: topicText(t).length })), render, load };
  document.addEventListener('DOMContentLoaded', () => { render(); if (tab() && tab().classList.contains('active')) load(); });
})();
