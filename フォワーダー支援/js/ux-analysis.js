/* ============================================================
   ux-analysis.js — 📊 使われ方の分析（管理者・2026-12）
   ------------------------------------------------------------
   docs/sql/ux-events.sql の ux_summary()（管理者だけ・集計だけ）を読んで見せる。
   入口：アカウント（▾）→「📊 使われ方の分析」＝ window.uxAnalysisOpen()
   中身：画面ごとの来た回数・滞在／最初に押したもの／よく押すもの／入れ直しの多い欄／
         画面の移り方／見積のステップの到達／いまの画面の中で押されていないボタン
   だれの操作か（2026-12）：既定は「人＋印なし」（AI・テストの操作を混ぜない）。
         切りかえで 人だけ／AI だけ／テスト／ぜんぶ を見られる（ux_summary の p_actors）。
   ============================================================ */
(function () {
  'use strict';
  if (window.uxAnalysisOpen) return;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  var ST = { days: 30, screen: '', who: 'people', data: null, all: null, loading: false, err: '', oldSql: false };
  // だれの操作を見るか（ux_events.actor）。people＝人と、印の無い記録（印を付ける前の記録・古い画面から）
  var WHO = [
    { id: 'people', name: '人（印なしを含む）', actors: ['human', 'unknown'], tip: '人の操作と、まだ印が無い記録（印を付ける前の記録など）。AI とテストの操作は入れない' },
    { id: 'human', name: '人だけ', actors: ['human'], tip: '人の操作と分かっている記録だけ' },
    { id: 'agent', name: 'AI だけ', actors: ['agent'], tip: 'AI が操作した記録だけ（URL の ?by=agent・自動操作のブラウザ）' },
    { id: 'test', name: 'テスト', actors: ['test'], tip: '自動テストの記録だけ（URL の ?by=test）' },
    { id: 'all', name: 'ぜんぶ', actors: [], tip: '人・AI・テスト・印なしをすべて' },
  ];
  function whoOf(id) { for (var i = 0; i < WHO.length; i++) if (WHO[i].id === id) return WHO[i]; return WHO[0]; }
  var STEP_NAMES = { 1: '① 基本', 2: '② ルート', 3: '③ 貨物', 4: '④ 費用', 5: '⑤ リマーク・出力' };

  // 画面の id → 読める名前（上段ナビのボタンの文字から）
  function screenName(s) {
    if (!s) return '（すべての画面）';
    var parts = String(s).split('>');
    var base = parts[0], ov = parts[1];
    var name = '';
    if (/^quote-make:/.test(base)) name = base === 'quote-make:dash' ? '見積の一覧' : '見積の入力';
    else {
      var b = document.querySelector('.cat-btn[aria-controls="tab-' + base + '"]') || document.querySelector('.tab-btn[onclick*="switchTab(\'' + base + '\'"]');
      name = b ? String(b.textContent || '').replace(/[▾▸]/g, '').replace(/\s+/g, ' ').trim() : base;
    }
    var OV = { emailImportModal: 'メール取込', quoteDocOverlay: '御見積書の出力', previewOverlay: '社内チェック表', aoModal: '画像を AI で読む', raModal: '依頼の文から', nqOverlay: '新規見積の入口', mdDetailModal: 'マスターの詳細', masterNewModal: 'マスターの新規登録', opmModal: 'チェックリスト', ojModal: '進行の画面', umOverlay: 'チーム管理', fbOverlay: '不具合報告', uxModal: 'この分析' };
    return name + (ov ? ' › ' + (OV[ov] || ov) : '');
  }
  function tabIdOf(s) {
    var base = String(s || '').split('>')[0];
    if (/^quote-make/.test(base)) return 'tab-quote-make';
    return 'tab-' + base;
  }

  function client() { return window.cloudGetClient && window.cloudGetClient(); }
  function load() {
    var c = client(); if (!c) { ST.err = 'ログインしていません'; render(); return; }
    ST.loading = true; ST.err = ''; render();
    var since = new Date(Date.now() - ST.days * 86400000).toISOString();
    var args = function (scr) { var a = { p_since: since, p_screen: scr }; if (!ST.oldSql) a.p_actors = whoOf(ST.who).actors; return a; };
    var p1 = c.rpc('ux_summary', args(ST.screen));
    var p2 = ST.screen ? c.rpc('ux_summary', args('')) : null;
    Promise.all([p1, p2]).then(function (rs) {
      ST.loading = false;
      var r = rs[0];
      // サーバーの SQL がまだ古い（だれの操作かを受け取れない）ときは、p_actors 無しで読み直す
      if (r && r.error && !ST.oldSql && /PGRST202|Could not find the function|does not exist/i.test(String(r.error.message || r.error.code || ''))) { ST.oldSql = true; load(); return; }
      if (r && r.error) {
        var m = String(r.error.message || r.error.code || '');
        ST.err = /PGRST202|Could not find the function|does not exist/i.test(m) ? 'サーバー側の準備がまだです（docs/sql/ux-events.sql を Supabase で実行してください）'
               : /admin only/i.test(m) ? '管理者だけが見られます' : '読み込めませんでした：' + m;
        ST.data = null; render(); return;
      }
      ST.data = r.data || {};
      ST.all = rs[1] && rs[1].data ? rs[1].data : ST.data;
      render();
    }, function (e) { ST.loading = false; ST.err = '読み込めませんでした：' + (e && e.message || e); render(); });
  }

  function bar(n, max) { var w = max ? Math.max(2, Math.round(n / max * 100)) : 0; return '<span class="uxa-bar"><i style="width:' + w + '%"></i></span>'; }
  function itemName(x) {
    var l = x.label || '', k = x.key || '';
    return '<span class="uxa-nm">' + (l ? esc(l) : '<span class="uxa-dim">（文字なし）</span>') + '</span><code class="uxa-key">' + esc(k) + '</code>';
  }
  function table(rows, cols, empty) {
    if (!rows || !rows.length) return '<p class="uxa-empty">' + (empty || 'まだ記録がありません') + '</p>';
    return '<table class="uxa-tbl"><thead><tr>' + cols.map(function (c) { return '<th' + (c.num ? ' class="n"' : '') + '>' + esc(c.h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + cols.map(function (c) { return '<td' + (c.num ? ' class="n"' : '') + '>' + c.f(r) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
  }

  // いまの画面（DOM）にある押せる部品のうち、期間中に一度も押されていないもの
  function unusedHtml(d) {
    if (!ST.screen) return '<p class="uxa-empty">上で画面を選ぶと、その画面で一度も押されていないボタンを探します。</p>';
    var root = $(tabIdOf(ST.screen));
    var ov = String(ST.screen).split('>')[1]; if (ov && $(ov)) root = $(ov);
    if (!root || !window.uxTrack) return '<p class="uxa-empty">この画面の部品を読めませんでした。</p>';
    var clicked = {}; (d.clickKeys || []).forEach(function (k) { clicked[k] = 1; });
    var seen = {}, list = [];
    root.querySelectorAll('button, a[href], a[onclick], summary, [role="button"], .cat-btn').forEach(function (el) {
      if (el.closest('#uxModal')) return;
      var k = window.uxTrack.keyOf(el); if (!k || seen[k] || clicked[k]) return;
      seen[k] = 1;
      var lab = window.uxTrack.labelOf(el);
      if (!lab) return;
      list.push({ key: k, label: lab });
    });
    if (!list.length) return '<p class="uxa-empty">この画面の部品はすべて押されています。</p>';
    return '<p class="uxa-note">いま画面に組み立てられている部品から探しています（開いていない窓・まだ描かれていない行の中の部品は含みません）。</p>' +
      '<ul class="uxa-chips">' + list.slice(0, 80).map(function (x) { return '<li title="' + esc(x.key) + '">' + esc(x.label) + '</li>'; }).join('') + '</ul>' +
      (list.length > 80 ? '<p class="uxa-note">ほか ' + (list.length - 80) + ' 件</p>' : '');
  }

  function render() {
    var box = $('uxBody'); if (!box) return;
    var head = $('uxHeadMeta');
    if (ST.loading) { box.innerHTML = '<p class="uxa-empty">読み込み中…</p>'; return; }
    if (ST.err) { box.innerHTML = '<p class="uxa-empty uxa-err">' + esc(ST.err) + '</p>'; if (head) head.textContent = ''; return; }
    var d = ST.data; if (!d) { box.innerHTML = ''; return; }
    var all = ST.all || d;
    if (head) head.textContent = '記録 ' + (d.events || 0) + ' 件・ページ ' + (d.sessions || 0) + ' 回分（名前なし）';
    var cnt = all.actorCounts || d.actorCounts || {};
    var who = ST.oldSql
      ? '<span class="uxa-note">人と AI の記録を分けるには、docs/sql/ux-events.sql をもう一度 Supabase で流してください（いまはぜんぶを見ています）。</span>'
      : WHO.map(function (w) {
          var n = w.actors.length ? w.actors.reduce(function (m, a) { return m + (+cnt[a] || 0); }, 0) : Object.keys(cnt).reduce(function (m, a) { return m + (+cnt[a] || 0); }, 0);
          return '<button type="button" class="uxa-chip' + (ST.who === w.id ? ' is-on' : '') + '" data-uxw="' + w.id + '" title="' + esc(w.tip) + '">' + esc(w.name) + '（' + n + '）</button>';
        }).join('');

    var screens = (all.screens || []).slice();
    var sel = '<select id="uxScreen" class="uxa-sel"><option value="">（すべての画面）</option>' +
      screens.map(function (s) { return '<option value="' + esc(s.screen) + '"' + (s.screen === ST.screen ? ' selected' : '') + '>' + esc(screenName(s.screen)) + '（' + s.views + '）</option>'; }).join('') + '</select>';
    var days = [7, 30, 90].map(function (n) { return '<button type="button" class="uxa-chip' + (ST.days === n ? ' is-on' : '') + '" data-uxd="' + n + '">' + n + ' 日</button>'; }).join('');

    var maxV = screens.reduce(function (m, s) { return Math.max(m, +s.views || 0); }, 0);
    var scrTbl = table(screens, [
      { h: '画面', f: function (s) { return '<button type="button" class="uxa-link" data-uxs="' + esc(s.screen) + '">' + esc(screenName(s.screen)) + '</button>'; } },
      { h: '来た回数', num: 1, f: function (s) { return bar(s.views, maxV) + s.views; } },
      { h: 'ページ数', num: 1, f: function (s) { return s.sessions; } },
      { h: '滞在（中央値）', num: 1, f: function (s) { return (s.medianSec != null ? s.medianSec : '—') + ' 秒'; } },
      { h: 'スマホ', num: 1, f: function (s) { return s.views ? Math.round(s.phone / s.views * 100) + '%' : '—'; } },
    ]);

    var vis = d.visits || 0;
    var maxF = (d.firstClicks || []).reduce(function (m, x) { return Math.max(m, x.n); }, 0);
    var first = table(d.firstClicks, [
      { h: '最初に押したもの', f: itemName },
      { h: '回数', num: 1, f: function (x) { return bar(x.n, maxF) + x.n; } },
      { h: '割合', num: 1, f: function (x) { return vis ? Math.round(x.n / vis * 100) + '%' : '—'; } },
    ]) + (vis ? '<p class="uxa-note">この画面に来た ' + vis + ' 回のうち、何かを押したのは ' + (d.visitsWithClick || 0) + ' 回（' + Math.round((d.visitsWithClick || 0) / vis * 100) + '%）。</p>' : '');

    var maxT = (d.topClicks || []).reduce(function (m, x) { return Math.max(m, x.n); }, 0);
    var top = table((d.topClicks || []).slice(0, 25), [
      { h: 'よく押すもの', f: itemName },
      { h: '場所', f: function (x) { return '<code class="uxa-key">' + esc(x.area || '') + '</code>'; } },
      { h: '回数', num: 1, f: function (x) { return bar(x.n, maxT) + x.n; } },
      { h: 'ページ数', num: 1, f: function (x) { return x.sessions; } },
    ]);

    var inputs = (d.inputs || []).slice().sort(function (a, b) { return (b.redo || 0) - (a.redo || 0) || b.n - a.n; });
    var inp = table(inputs.slice(0, 25), [
      { h: '欄', f: itemName },
      { h: '入力の回数', num: 1, f: function (x) { return x.n; } },
      { h: '入れ直し', num: 1, f: function (x) { return x.redo ? '<b class="uxa-warn">' + x.redo + '</b>' : 0; } },
    ], 'まだ入力の記録がありません') + '<p class="uxa-note">「入れ直し」＝同じ画面にいる間に同じ欄を 2 回以上直した回数。多い欄は、迷っている・分かりにくい印です。</p>';

    var flows = table(d.flows, [
      { h: 'どこから', f: function (x) { return esc(screenName(x.from)); } },
      { h: 'どこへ', f: function (x) { return esc(screenName(x.to)); } },
      { h: '回数', num: 1, f: function (x) { return x.n; } },
    ], 'まだ画面の移動の記録がありません');

    var st = d.steps || {}, base = Math.max.apply(null, [1].concat(Object.keys(st).map(function (k) { return +st[k] || 0; })));
    var steps = Object.keys(st).length ? '<div class="uxa-funnel">' + [1, 2, 3, 4, 5].map(function (i) {
      var n = +st[i] || 0;
      return '<div class="uxa-fstep"><span class="uxa-fname">' + STEP_NAMES[i] + '</span>' + bar(n, base) + '<span class="uxa-fn">' + n + '（' + Math.round(n / base * 100) + '%）</span></div>';
    }).join('') + '</div><p class="uxa-note">見積の入力で、そのステップを開いたページの数。途中で大きく減るステップが「止まりやすい所」です。</p>'
      : '<p class="uxa-empty">まだ見積の入力の記録がありません</p>';

    box.innerHTML =
      '<div class="uxa-filters"><span class="uxa-lbl">期間</span>' + days + '<span class="uxa-lbl">画面</span>' + sel + '<button type="button" class="uxa-chip" data-uxr="1">↻ 読み直す</button></div>' +
      '<div class="uxa-filters" id="uxWho"><span class="uxa-lbl">だれの操作</span>' + who + '</div>' +
      (ST.screen ? '' : '<section class="uxa-sec"><h3>画面ごとの使われ方</h3>' + scrTbl + '</section>') +
      '<div class="uxa-grid">' +
      '<section class="uxa-sec"><h3>👆 最初に押したもの' + (ST.screen ? '（' + esc(screenName(ST.screen)) + '）' : '') + '</h3>' + first + '</section>' +
      '<section class="uxa-sec"><h3>🔁 よく押すもの</h3>' + top + '</section>' +
      '<section class="uxa-sec"><h3>✏️ 入れ直しの多い欄</h3>' + inp + '</section>' +
      '<section class="uxa-sec"><h3>🧭 画面の移り方</h3>' + flows + '</section>' +
      '<section class="uxa-sec"><h3>💼 見積のステップの到達</h3>' + steps + '</section>' +
      '<section class="uxa-sec"><h3>💤 押されていないボタン</h3>' + unusedHtml(d) + '</section>' +
      '</div>';
  }

  function onClick(e) {
    var t = e.target;
    if (t.closest('[data-uxclose]') || t === $('uxModal')) { close(); return; }
    var d = t.closest('[data-uxd]'); if (d) { ST.days = +d.getAttribute('data-uxd'); load(); return; }
    var s = t.closest('[data-uxs]'); if (s) { ST.screen = s.getAttribute('data-uxs'); load(); return; }
    var w = t.closest('[data-uxw]'); if (w) { ST.who = whoOf(w.getAttribute('data-uxw')).id; load(); return; }
    if (t.closest('[data-uxr]')) { load(); return; }
  }
  function onChange(e) { if (e.target.id === 'uxScreen') { ST.screen = e.target.value; load(); } }
  function onKey(e) { if (e.key === 'Escape' && $('uxModal') && !$('uxModal').hidden) { e.preventDefault(); close(); } }

  function open() {
    if (window._myRole !== 'admin') { if (window.quoteShowToast) window.quoteShowToast('管理者だけが見られます', 'warn', 3000); return; }
    var m = $('uxModal');
    if (!m) {
      m = document.createElement('div'); m.id = 'uxModal'; m.className = 'ux-modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', '使われ方の分析');
      m.innerHTML = '<div class="ux-box">' +
        '<div class="ux-head"><div><div class="ux-title">📊 使われ方の分析</div><div class="ux-sub">名前なしの記録の集計です（だれの操作かは分かりません）。<span id="uxHeadMeta"></span></div></div>' +
        '<button type="button" class="ux-x" data-uxclose="1" aria-label="閉じる">✕</button></div>' +
        '<div class="ux-body" id="uxBody"></div></div>';
      m.addEventListener('click', onClick);
      m.addEventListener('change', onChange);
      document.body.appendChild(m);
      document.addEventListener('keydown', onKey);
    }
    m.hidden = false;
    document.body.classList.add('ux-open');
    load();
  }
  function close() { var m = $('uxModal'); if (m) m.hidden = true; document.body.classList.remove('ux-open'); }

  window.uxAnalysisOpen = open;
  window.uxAnalysisClose = close;
  window.uxAnalysisState = function () { return ST; };
})();
