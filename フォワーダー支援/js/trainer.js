// ============================================================
// 🎓 AI トレーナー（初めての人に使い方を教える）
//   ① 練習（ツアー）：実際の画面に印（光る枠）を付け、横の吹き出しで 1 歩ずつ案内する。AI は使わない。
//      手順はマニュアルの原稿の ```lesson ブロック（data/manual.js の lessons）。
//   ② 質問：ふだんの言葉で聞くと、マニュアルをもとに AI（Edge Function「ai-trainer」）が答える。
//      送るのは「質問の文・直前のやりとり・いまの画面の名前・関係しそうなマニュアルの章」だけ（案件の中身は送らない）。
//      AI が使えないとき（未ログイン・未設定）は、マニュアルの中から近い章を探して出す。
//   窓口：window.trainerOpen(tab, opt)／trainerClose()／trainerStartLesson(id)／trainerStopLesson()
// ============================================================
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } } };

  // ---------- 通信（Edge Function ai-trainer。作りは ai-ocr と同じ） ----------
  const cfg = () => window.CLOUD_CONFIG || {};
  const fnUrl = () => String(cfg().url || '').replace(/\/$/, '') + '/functions/v1/ai-trainer';
  async function post(body) {
    const c = typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null;
    let s = null;
    try { s = c ? (await c.auth.getSession()).data.session : null; } catch (e) { s = null; }
    if (!s) return { ok: false, error: 'login', message: 'ログインすると AI に質問できます' };
    if (!cfg().url) return { ok: false, error: 'network', message: 'クラウドの接続設定がありません' };
    let res;
    try {
      res = await fetch(fnUrl(), { method: 'POST', headers: { Authorization: 'Bearer ' + s.access_token, apikey: cfg().publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch (e) { return { ok: false, error: 'network', message: 'AI に接続できませんでした' }; }
    const j = await res.json().catch(() => ({}));
    if (res.status === 404 && !j.error) return { ok: false, error: 'nofunction', message: 'AI トレーナーはまだ準備中です' };
    if (!res.ok || j.ok === false) return { ok: false, error: j.error || 'error', message: j.message || ('エラー（' + res.status + '）') };
    return j;
  }
  let _status = null, _statusAt = 0;
  async function loadStatus() {
    if (_status && Date.now() - _statusAt < 60_000) return _status;
    const r = await post({ action: 'status' });
    _status = r.ok ? { ready: !!r.ready, reason: r.reason || '' } : { ready: false, reason: r.error, message: r.message };
    _statusAt = r.ok ? Date.now() : 0;
    return _status;
  }
  const NOT_READY = {
    login: 'ログインすると、AI に質問できます。いまは、マニュアルの中から近い説明を探して出します。',
    nofunction: 'AI の準備中です（管理者の設定がまだです）。いまは、マニュアルの中から近い説明を探して出します。',
    no_key: 'AI の準備中です（管理者の設定がまだです）。いまは、マニュアルの中から近い説明を探して出します。',
    disabled: 'AI の準備中です（管理者が「使う」設定にするまで使えません）。いまは、マニュアルの中から近い説明を探して出します。',
  };

  // ---------- いまの画面の名前（AI に渡す・案件の中身は渡さない） ----------
  function screenName() {
    const t = document.querySelector('.tab-content.active'); if (!t) return '';
    const b = document.querySelector('.cat-btn[aria-controls="' + t.id + '"]');
    let name = b ? b.textContent.replace(/\s+/g, ' ').trim() : t.id;
    if (t.id === 'tab-quote-make') {
      const dash = document.body.classList.contains('qp-dash-active') || t.classList.contains('qp-dash');
      if (dash) name += '（案件の一覧）';
      else { const s = document.getElementById('tab-quote-make').getAttribute('data-e2'); name += '（入力画面' + (s ? '・ステップ ' + s : '') + '）'; }
    }
    return { tab: t.id, name };
  }

  // ---------- パネル ----------
  let _tab = 'ask', _log = [], _busy = false;
  function ensurePanel() {
    if ($('trnPanel')) return;
    const p = document.createElement('section');
    p.id = 'trnPanel'; p.className = 'trn-panel'; p.hidden = true;
    p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'AI トレーナー');
    p.innerHTML =
      '<div class="trn-head"><span class="trn-ic" aria-hidden="true">🎓</span><b>AI トレーナー</b><button type="button" class="trn-x" data-trn="close" aria-label="閉じる">✕</button></div>' +
      '<div class="trn-tabs" role="tablist"><button type="button" role="tab" class="trn-tab" data-trn-tab="ask">💬 質問する</button><button type="button" role="tab" class="trn-tab" data-trn-tab="learn">▶ 練習する</button><button type="button" role="tab" class="trn-tab" data-trn-tab="usage">📊 使った量</button></div>' +
      '<div class="trn-pane" id="trnAsk">' +
        '<div class="trn-log" id="trnLog" aria-live="polite"></div>' +
        '<div class="trn-status" id="trnStatus" hidden></div>' +
        '<form class="trn-form" id="trnForm"><textarea id="trnQ" rows="2" placeholder="例）LCL の見積はどう作る？" aria-label="質問"></textarea><button type="submit" class="trn-send" id="trnSend">送る</button></form>' +
        '<p class="trn-note">🔒 質問の文と、いま開いている画面の名前だけを送ります。お客様名・金額などは書かないでください。</p>' +
        '<div class="trn-fb"><span>アプリへのご意見・ご要望もここから送れます</span><div class="trn-fb-btns"><button type="button" class="trn-fb-btn" data-trn="idea">💡 ご意見・要望を送る</button><button type="button" class="trn-fb-btn" data-trn="bug">🐞 不具合を伝える</button></div></div>' +
      '</div>' +
      '<div class="trn-pane" id="trnLearn" hidden></div>' +
      '<div class="trn-pane" id="trnUsage" hidden></div>';
    document.body.appendChild(p);
    p.addEventListener('click', onPanelClick);
    $('trnForm').addEventListener('submit', (e) => { e.preventDefault(); ask($('trnQ').value); });
    $('trnQ').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask($('trnQ').value); } });
  }
  const SUGGEST = ['見積はどうやって作るの？', '仕入・乗せ幅・売値の違いは？', '保存できないときは？', 'PDF の出し方は？', '受注したあとは何をする？'];
  function renderLog() {
    const el = $('trnLog'); if (!el) return;
    if (!_log.length) {
      const sc = screenName();
      el.innerHTML = '<div class="trn-msg trn-ai"><p>こんにちは。アプリの使い方の質問に答えます。' + (sc && sc.name ? '<br>いまは「' + esc(sc.name) + '」の画面ですね。' : '') + '</p></div>' +
        '<div class="trn-sugs">' + SUGGEST.map((q) => '<button type="button" class="trn-sug" data-trn-q="' + esc(q) + '">' + esc(q) + '</button>').join('') + '</div>';
      return;
    }
    el.innerHTML = _log.map((m, i) => m.role === 'user'
      ? '<div class="trn-msg trn-me"><p>' + esc(m.text) + '</p></div>'
      : '<div class="trn-msg trn-ai">' + (m.html || '<p>' + esc(m.text) + '</p>') +
        (m.usage && window.aiUsageText ? '<span class="trn-use">' + esc(window.aiUsageText(m.usage)) + '</span>' : '') +
        fbAskHtml(m, i) + '</div>').join('') +
      (_busy ? '<div class="trn-msg trn-ai trn-wait"><p>考えています…</p></div>' : '');
    el.scrollTop = el.scrollHeight;
  }
  // 答えの下：解決しなかったら、追加の入力なしでその場で要望として登録（registerIdea）。書き足したいときはフォームへ
  function fbAskHtml(m, i) {
    if (m.fbSent) return '<div class="trn-fbdone" role="status">✓ 要望として登録しました（右下の ❓ →「💡 アイデアを送る・見る」で確認できます）</div>';
    return '<div class="trn-fbrow"><button type="button" class="trn-fbreg" data-trn-reg="' + i + '"' + (m.fbBusy ? ' disabled' : '') + '>' +
      (m.fbBusy ? '登録しています…' : '💡 解決しなかった → 要望として登録') + '</button>' +
      '<button type="button" class="trn-fbask" data-trn-fb="' + i + '">書き足して送る</button></div>';
  }
  function renderLearn() {
    const el = $('trnLearn'); if (!el) return;
    const all = [];
    (window.manualChapters ? window.manualChapters() : []).forEach((c) => (c.lessons || []).forEach((L) => all.push({ L, c })));
    const done = JSON.parse(ls.get('trnDone_v1') || '{}');
    el.innerHTML = '<p class="trn-lead">実際の画面に印を付けて、1 歩ずつ案内します。押す場所が光るので、その通りに進めてみてください。</p>' +
      (all.length ? all.map(({ L, c }) => '<div class="trn-lesson"><div><b>' + esc(L.title) + '</b><span>' + esc(c.title) + '・' + L.steps.length + ' 歩' + (done[L.id] ? '・✓ 練習済み' : '') + '</span></div><button type="button" class="trn-go" data-lesson="' + esc(L.id) + '">▶ 始める</button></div>').join('')
        : '<p class="trn-lead">練習はまだありません。</p>') +
      '<button type="button" class="trn-link" data-trn="manual">📘 マニュアルを読む</button>';
  }
  // 使った量（トークン）と料金の目安：この画面で今回使った分＋表 ai_usage_log の合計（ai-ocr.js の窓口を使う）
  let _sess = { n: 0, total: 0, usd: 0, unknown: false };
  async function renderUsage() {
    const el = $('trnUsage'); if (!el) return;
    const fmtN = (n) => Math.round(+n || 0).toLocaleString('ja-JP');
    const sessTxt = _sess.n ? fmtN(_sess.n) + ' 回 · ' + (window.aiUsageText ? window.aiUsageText({ total: _sess.total, usd: _sess.unknown ? null : _sess.usd }).replace(/^🔢 /, '') : fmtN(_sess.total) + ' トークン') : 'まだ質問していません';
    el.innerHTML = '<p class="trn-lead">AI に質問すると、そのたびにトークン（AI が読み書きした文字の量）を使い、料金がかかります。</p>' +
      '<div class="trn-use-box"><b>この画面で今回使った量</b><span>' + esc(sessTxt) + '</span></div>' +
      '<div class="trn-use-box" id="trnUseMonth"><b>AI トレーナーの合計（今月・チーム全体）</b><span>読み込んでいます…</span></div>' +
      '<div id="trnUseAll"></div>' +
      '<p class="trn-note">練習（▶ 練習する）とマニュアルの検索は AI を使わないので、トークンは使いません。料金は公開価格からの目安です。実際の請求は Claude Console で確認してください。</p>';
    const sum = window.aiUsageLoad ? await window.aiUsageLoad(true) : null;
    const m = $('trnUseMonth'); if (!m) return;
    const sp = m.querySelector('span');
    if (!sum) { sp.textContent = 'ログインすると、チームの合計が見られます'; return; }
    if (sum.missing) { sp.textContent = '記録の表がまだありません（管理者が docs/sql/ai-usage.sql を実行すると出ます）'; return; }
    const a = (sum.byAction || {}).ask || { n: 0, usd: 0 };
    sp.textContent = fmtN(a.n) + ' 回 · ' + (window.aiUsageText ? window.aiUsageText({ total: 0, usd: a.usd }).replace(/^🔢 0 トークン · /, '') : '');
    const all = $('trnUseAll'); if (all && window.aiUsageHtml) all.innerHTML = window.aiUsageHtml(sum).replace('<details class="ao-cost">', '<details class="ao-cost trn-use-all">').replace('🔢 AI の料金（目安）', '🔢 AI 全体の料金（目安・OCR も含む）');
  }
  function setTab(t) {
    _tab = t === 'learn' || t === 'usage' ? t : 'ask';
    document.querySelectorAll('#trnPanel .trn-tab').forEach((b) => { const on = b.dataset.trnTab === _tab; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    $('trnAsk').hidden = _tab !== 'ask'; $('trnLearn').hidden = _tab !== 'learn'; $('trnUsage').hidden = _tab !== 'usage';
    if (_tab === 'learn') renderLearn(); else if (_tab === 'usage') renderUsage(); else { renderLog(); syncStatus(); }
  }
  async function syncStatus() {
    const st = await loadStatus(); const el = $('trnStatus'); if (!el) return;
    if (st.ready) { el.hidden = true; return; }
    el.hidden = false; el.textContent = NOT_READY[st.reason] || NOT_READY.nofunction;
  }
  function open(tab, opt) {
    ensurePanel();
    const p = $('trnPanel'); p.hidden = false;
    document.body.classList.add('trn-open');
    setTab(tab || _tab);
    if (opt && opt.chapter && window.manualChapters) {
      const c = window.manualChapters().find((x) => x.id === opt.chapter);
      if (c && !$('trnQ').value) $('trnQ').value = '「' + c.title + '」について：';
    }
    if (_tab === 'ask') setTimeout(() => { const q = $('trnQ'); if (q && !(window.matchMedia && matchMedia('(pointer: coarse)').matches)) q.focus(); }, 30);
  }
  function close() { const p = $('trnPanel'); if (p) p.hidden = true; document.body.classList.remove('trn-open'); }
  function onPanelClick(e) {
    const t = e.target.closest('[data-trn],[data-trn-tab],[data-trn-q],[data-lesson],[data-man],[data-trn-fb],[data-trn-reg]'); if (!t) return;
    if (t.dataset.trnReg != null) return registerIdea(+t.dataset.trnReg);
    if (t.dataset.trn === 'close') return close();
    if (t.dataset.trn === 'idea' || t.dataset.trn === 'bug') return sendFeedback(t.dataset.trn);
    if (t.dataset.trnFb != null) return sendFeedback('idea', +t.dataset.trnFb);
    if (t.dataset.trn === 'manual') { close(); if (window.manualOpen) window.manualOpen(); return; }
    if (t.dataset.trnTab) return setTab(t.dataset.trnTab);
    if (t.dataset.trnQ) return ask(t.dataset.trnQ);
    if (t.dataset.lesson) return startLesson(t.dataset.lesson);
    if (t.dataset.man != null) { e.preventDefault(); close(); if (window.manualOpen) window.manualOpen(t.dataset.man); }
  }

  // ---------- 解決しなかった質問を、その場で要望（💡 アイデア）として登録する ----------
  //   既存の不具合報告・アイデアと同じ表 feedbacks に、category='改善要望'（＝アイデア）で 1 行入れる。
  //   本文は質問と AI の答え（300 字まで）。追加の入力は求めない。同じ答えから 2 回は送らない。
  function qaOf(idx) {
    let q = '', a = '';
    const m = _log[idx];
    if (m) {
      a = String(m.text || '').replace(/\s+/g, ' ').trim();
      if (!a && m.html) { const d = document.createElement('div'); d.innerHTML = m.html; a = (d.textContent || '').replace(/\s+/g, ' ').trim(); }
      a = a.slice(0, 300);
      q = m.q || '';
      if (!q) for (let j = idx - 1; j >= 0; j--) if (_log[j].role === 'user') { q = _log[j].text; break; }
    }
    return { q: String(q || '').trim(), a };
  }
  async function registerIdea(idx) {
    const m = _log[idx];
    if (!m || m.fbSent || m.fbBusy) return;
    const toast = (t, k) => { if (window.quoteShowToast) window.quoteShowToast(t, k || 'info', 5000); };
    const client = window.SupabaseClient;
    if (!client) { toast('要望を登録できませんでした（データベースにつながっていません）。「書き足して送る」から送ってください', 'warn'); return; }
    const { q, a } = qaOf(idx);
    if (!q) { toast('もとの質問が見つかりませんでした。「書き足して送る」から送ってください', 'warn'); return; }
    m.fbBusy = true; renderLog();
    const sc = screenName();
    const body = ['【種類】その他',
      '【困っていること・きっかけ】AI トレーナーに聞いたが、解決しなかった' + (sc && sc.name ? '（画面：' + sc.name + '）' : ''),
      '【アイデア】次の質問に答えられるようにしてほしい（説明・機能の追加）',
      '【質問】' + q.slice(0, 600),
      a ? '【AI の答え】' + a : ''].filter(Boolean).join('\n');
    const tabEl = document.querySelector('.tab-content.active');
    try {
      let user = null;
      try { const r = await client.auth.getSession(); user = r && r.data && r.data.session && r.data.session.user; } catch (e) {}
      const base = { category: '改善要望', section: 'わからない', body, ...(user && user.id ? { user_id: user.id } : {}) };
      const extra = {
        title: ('AI トレーナーで解決しなかった：' + q.replace(/\s+/g, ' ')).slice(0, 120),
        page_url: String(location.href).slice(0, 500),
        context: { source: 'ai-trainer', idea: { type: 'その他', from: '', to: '' }, tab: tabEl ? tabEl.id.replace(/^tab-/, '') : '', screen: sc ? sc.name : '', viewport: innerWidth + 'x' + innerHeight },
        ...(user && user.email ? { reporter_email: user.email } : {}),
      };
      let { error } = await client.from('feedbacks').insert({ ...base, ...extra });
      if (error && typeof window.fbIsMissingColumn === 'function' && window.fbIsMissingColumn(error)) ({ error } = await client.from('feedbacks').insert(base));
      if (error) throw error;
      m.fbSent = true;
      toast('✅ 要望として登録しました。ありがとうございます', 'success');
    } catch (err) {
      toast('⚠️ 要望を登録できませんでした：' + ((err && (err.message || err.error_description)) || err) + '。「書き足して送る」から送ってください', 'warn');
    } finally {
      m.fbBusy = false; renderLog();
    }
  }

  // ---------- ご意見・要望を送る（既存の 🐞／💡 のフォームを開く。送るかどうかは本人が決める） ----------
  //   idx を渡したとき：その答えと直前の質問を、フォームの「困っていること」に下書きする（自分で直せる）
  function sendFeedback(kind, idx) {
    const fn = kind === 'bug' ? window.fbOpenQuick : window.fbOpenIdea;
    if (typeof fn !== 'function') { if (window.quoteShowToast) window.quoteShowToast('ご意見のフォームを開けませんでした。右下の ❓ から送ってください', 'warn'); return; }
    let q = '', a = '';
    if (idx != null && _log[idx]) {
      a = String(_log[idx].text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
      for (let j = idx - 1; j >= 0; j--) if (_log[j].role === 'user') { q = _log[j].text; break; }
    }
    close();
    fn();
    if (!q) return;
    setTimeout(() => {
      const set = (id, v) => { const el = $(id); if (el && !el.value) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } };
      const note = 'AI トレーナーで「' + q.slice(0, 200) + '」と聞いたが、解決しなかった。' + (a ? '\n（AI の答え：' + a + '）' : '');
      if (kind === 'bug') set('fbBody', note + '\n\n');
      else set('fbIdeaWhy', note);
      const t = $('fbTitle'); if (t) t.focus();
    }, 80);
  }

  // ---------- 質問 ----------
  function chapterBtns(ids) {
    const all = window.manualChapters ? window.manualChapters() : [];
    return ids.map((id) => all.find((c) => c.id === id)).filter(Boolean)
      .map((c) => '<button type="button" class="trn-ref" data-man="' + esc(c.id) + '">📘 ' + esc(c.title) + '</button>').join('');
  }
  function lessonBtn(id) {
    const L = id && window.manualLesson ? window.manualLesson(id) : null;
    return L ? '<button type="button" class="trn-ref trn-ref-go" data-lesson="' + esc(L.id) + '">▶ 練習する：' + esc(L.title) + '</button>' : '';
  }
  function answerHtml(text, chapters, lesson) {
    const paras = String(text || '').split(/\n{2,}/).map((p) => '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>').join('');
    const refs = chapterBtns(chapters || []) + lessonBtn(lesson);
    return paras + (refs ? '<div class="trn-refs">' + refs + '</div>' : '');
  }
  function localAnswer(q, note) {
    const hits = window.manualSearch ? window.manualSearch(q, 3) : [];
    if (!hits.length) return '<p>' + esc(note || '') + '</p><p>マニュアルの中に、近い説明が見つかりませんでした。言葉を変えて聞くか、右下の ❓ → 🐞 から質問を送ってください。</p>';
    const lesson = hits.map((c) => (c.lessons || [])[0]).find(Boolean);
    return '<p>' + esc(note || 'マニュアルから近い説明を探しました。') + '</p>' +
      hits.map((c) => '<div class="trn-hit"><b>' + esc(c.title) + '</b><span>' + esc(snippet(c.text, q)) + '</span></div>').join('') +
      '<div class="trn-refs">' + chapterBtns(hits.map((c) => c.id)) + (lesson ? lessonBtn(lesson.id) : '') + '</div>';
  }
  function snippet(text, q) {
    const t = String(text || '').replace(/\s+/g, ' ');
    const w = String(q || '').replace(/[？?。、\s]/g, '').slice(0, 2);
    const i = w ? t.indexOf(w) : -1;
    const s = Math.max(0, (i < 0 ? 0 : i) - 30);
    return (s ? '…' : '') + t.slice(s, s + 90) + '…';
  }
  async function ask(raw) {
    const q = String(raw || '').trim().slice(0, 600);
    if (!q || _busy) return;
    ensurePanel(); $('trnQ').value = '';
    _log.push({ role: 'user', text: q }); _busy = true; renderLog();
    const st = await loadStatus();
    if (!st.ready) {
      _busy = false;
      _log.push({ role: 'ai', q, text: '', html: localAnswer(q, NOT_READY[st.reason] || NOT_READY.nofunction) });
      renderLog(); return;
    }
    const sc = screenName();
    const hits = window.manualSearch ? window.manualSearch(q + ' ' + (sc && sc.name || ''), 4) : [];
    const cur = sc && window.manualForTab ? window.manualForTab(sc.tab) : null;
    const pick = []; [cur].concat(hits).forEach((c) => { if (c && !pick.includes(c)) pick.push(c); });
    const excerpts = pick.slice(0, 4).map((c) => ({ id: c.id, title: c.title, text: String(c.text).slice(0, 3500), lessons: (c.lessons || []).map((L) => ({ id: L.id, title: L.title })) }));
    const history = _log.slice(-7, -1).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', text: String(m.text || '').slice(0, 800) }));
    const level = ls.get('trnLevel_v1') || '初級';
    const r = await post({ action: 'ask', question: q, history, screen: sc ? sc.name : '', level, excerpts, toc: (window.manualChapters ? window.manualChapters() : []).map((c) => ({ id: c.id, title: c.title })) });
    _busy = false;
    if (r.usage) {
      _sess.n++; _sess.total += +r.usage.total || 0;
      if (r.usage.usd == null) _sess.unknown = true; else _sess.usd += +r.usage.usd || 0;
      if (window.aiUsageDirty) window.aiUsageDirty();
    }
    if (!r.ok) {
      _log.push({ role: 'ai', q, text: '', usage: r.usage || null, html: localAnswer(q, (r.message || 'AI に答えてもらえませんでした') + '。かわりに、マニュアルから近い説明を探しました。') });
    } else {
      _log.push({ role: 'ai', q, text: r.answer || '', usage: r.usage || null, html: answerHtml(r.answer, r.chapters, r.lesson) });
    }
    renderLog();
  }

  // ---------- 練習（ツアー） ----------
  let _tour = null;
  function ensureTour() {
    if ($('trnTour')) return;
    const t = document.createElement('div');
    t.id = 'trnTour'; t.hidden = true;
    t.innerHTML = '<div class="trn-ring" id="trnRing" aria-hidden="true"></div>' +
      '<div class="trn-bubble" id="trnBubble" role="dialog" aria-live="polite" aria-label="練習の案内">' +
      '<p class="trn-b-h"><span id="trnBTitle"></span><span id="trnBStep"></span></p><p class="trn-b-t" id="trnBText"></p><p class="trn-b-miss" id="trnBMiss" hidden>この場所は、いまの画面には見つかりません。説明だけ読んで「次へ」を押してください。</p>' +
      '<div class="trn-b-acts"><button type="button" class="trn-b-btn" data-tour="stop">やめる</button><span></span><button type="button" class="trn-b-btn" data-tour="prev">← 戻る</button><button type="button" class="trn-b-btn trn-b-pri" data-tour="next">次へ →</button></div></div>';
    document.body.appendChild(t);
    t.addEventListener('click', (e) => { const b = e.target.closest('[data-tour]'); if (!b) return; const a = b.dataset.tour; if (a === 'stop') stopLesson(); else if (a === 'prev') go(_tour.i - 1); else next(); });
  }
  function findTarget(sel) {
    if (!sel) return null;
    let els = [];
    try { els = Array.from(document.querySelectorAll(sel)); } catch (e) { return null; }
    return els.find((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; }) || null;
  }
  function place() {
    if (!_tour) return;
    const st = _tour.L.steps[_tour.i], ring = $('trnRing'), bub = $('trnBubble');
    let el = st.sel ? findTarget(st.sel) : null;
    // 場所が無いとき：代わり（else:）があればそちら。代わりの場所も無いなら「見つかりません」
    const alt = st.sel && !el && st.alt && (_tour.waited || !st.alt.sel || findTarget(st.alt.sel)) ? st.alt : null;
    if (alt) el = alt.sel ? findTarget(alt.sel) : null;
    const txt = alt ? alt.text : st.text;
    if ($('trnBText').textContent !== txt) $('trnBText').textContent = txt;
    _tour.el = el;
    $('trnBMiss').hidden = !(st.sel && !el && !alt && _tour.waited) && !(alt && alt.sel && !el && _tour.waited);
    const vw = window.innerWidth, vh = window.innerHeight;
    const bw = Math.min(360, vw - 24);
    bub.style.width = bw + 'px';
    if (!el) {
      ring.style.cssText = 'left:50%;top:50%;width:0;height:0;';
      ring.classList.add('is-none');
      const bh = bub.offsetHeight;
      bub.style.left = Math.round((vw - bw) / 2) + 'px'; bub.style.top = Math.round(Math.max(12, (vh - bh) / 2)) + 'px';
      return;
    }
    ring.classList.remove('is-none');
    const r = el.getBoundingClientRect(), pad = 6;
    ring.style.cssText = 'left:' + (r.left - pad) + 'px;top:' + (r.top - pad) + 'px;width:' + (r.width + pad * 2) + 'px;height:' + (r.height + pad * 2) + 'px;';
    const bh = bub.offsetHeight;
    let top = r.bottom + 14;
    if (top + bh > vh - 8) top = r.top - bh - 14;
    if (top < 8) top = Math.min(vh - bh - 8, Math.max(8, r.bottom + 14));
    let left = r.left + r.width / 2 - bw / 2;
    left = Math.max(12, Math.min(vw - bw - 12, left));
    bub.style.left = Math.round(left) + 'px'; bub.style.top = Math.round(top) + 'px';
  }
  // ---- 画面の自動切り替え（原稿の do:）。決まった操作だけ（任意のコードは動かさない） ----
  const SECS = { 1: 'section-ref', 2: 'section-cond', 3: 'section-cargo', 4: 'section-table', 5: 'section-remark' };
  function openTab(id) {
    const t = document.getElementById(id);
    if (t && t.classList.contains('active')) return;
    const b = document.querySelector('.cat-btn[aria-controls="' + id + '"]'); if (b) b.click();
  }
  async function runAction(a) {
    try {
      if (a === 'dashboard') {
        openTab('tab-quote-make');
        const t = document.getElementById('tab-quote-make');
        if (t && !t.classList.contains('qp-dash') && window.qpBackToDashboard) await window.qpBackToDashboard();
      } else if (a.indexOf('step:') === 0) {
        const n = a.slice(5);
        openTab('tab-quote-make');
        const b = document.querySelector('#e2Steps [data-e2s="' + n + '"]');
        if (b) b.click();
        else { const sec = document.getElementById(SECS[n]); if (sec) sec.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
      } else if (a.indexOf('tab:') === 0) openTab(a.slice(4));
    } catch (e) { /* 切り替えに失敗しても練習は続ける */ }
  }
  // 「次へ」：押す手順（click:）なら、その場所を代わりに押してから次へ（押せる場所が無ければそのまま次へ）
  function next() {
    if (!_tour || _tour.busy) return;
    const st = _tour.L.steps[_tour.i];
    if (st && st.wait && _tour.el && document.contains(_tour.el)) {
      const i = _tour.i; _tour.busy = true;
      try { _tour.el.click(); } catch (e) { }
      setTimeout(() => { if (_tour) { _tour.busy = false; if (_tour.i === i) go(i + 1); } }, 500);
      return;
    }
    go(_tour.i + 1);
  }
  async function go(i) {
    if (!_tour) return;
    const n = _tour.L.steps.length;
    if (i >= n) return finishLesson();
    const forward = i > _tour.i || !_tour.started;
    _tour.started = true;
    _tour.i = Math.max(0, i); _tour.waited = false;
    const st = _tour.L.steps[_tour.i];
    // 進むときだけ、この手順の前の画面の切り替え（do:）を自動で行う（戻るときは今の画面のまま）
    if (forward && st.pre && st.pre.length) {
      const me = _tour;
      for (const a of st.pre) { await runAction(a); if (_tour !== me) return; }
    }
    $('trnBTitle').textContent = _tour.L.title;
    $('trnBStep').textContent = (_tour.i + 1) + ' / ' + n;
    $('trnBText').textContent = st.text;
    const nx = document.querySelector('#trnBubble [data-tour="next"]');
    nx.textContent = _tour.i === n - 1 ? '終わる ✓' : (st.wait ? '次へ（代わりに押す）' : '次へ →');
    document.querySelector('#trnBubble [data-tour="prev"]').disabled = _tour.i === 0;
    const t0 = Date.now();
    clearInterval(_tour.timer);
    let scrolled = false;
    _tour.timer = setInterval(() => {
      if (!_tour) return;
      if (!_tour.waited && Date.now() - t0 > 1500) _tour.waited = true;
      const el = st.sel ? findTarget(st.sel) : null;
      if (el && !scrolled) { scrolled = true; const r = el.getBoundingClientRect(); if (r.top < 60 || r.bottom > window.innerHeight - 60) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      place();
    }, 250);
    place();
  }
  function onDocClick(e) {
    if (!_tour) return;
    const st = _tour.L.steps[_tour.i];
    if (!st || !st.wait || !_tour.el || _tour.busy) return;
    if (!e.isTrusted) return;                       // 「次へ」で代わりに押したとき（プログラムのクリック）は数えない
    if (e.target.closest('#trnTour')) return;
    if (_tour.el.contains(e.target)) { const i = _tour.i; setTimeout(() => { if (_tour && _tour.i === i) go(i + 1); }, 450); }
  }
  function onKey(e) { if (_tour && e.key === 'Escape') { e.stopPropagation(); stopLesson(); } }
  function startLesson(id) {
    const L = window.manualLesson ? window.manualLesson(id) : null;
    if (!L) { if (window.quoteShowToast) window.quoteShowToast('練習が見つかりませんでした', 'warn'); return; }
    stopLesson(true);
    close();
    if (L.open) {
      const tab = document.getElementById(L.open);
      if (!tab || !tab.classList.contains('active')) { const b = document.querySelector('.cat-btn[aria-controls="' + L.open + '"]'); if (b) b.click(); }
    }
    ensureTour();
    _tour = { L, i: 0, timer: 0, el: null, waited: false, started: false, busy: false };
    $('trnTour').hidden = false;
    document.body.classList.add('trn-touring');
    document.addEventListener('click', onDocClick, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    go(0);
  }
  function finishLesson() {
    if (!_tour) return;
    const done = JSON.parse(ls.get('trnDone_v1') || '{}'); done[_tour.L.id] = Date.now(); ls.set('trnDone_v1', JSON.stringify(done));
    stopLesson(true);
    if (window.quoteShowToast) window.quoteShowToast('🎓 練習が終わりました。おつかれさまでした！', 'success');
  }
  function stopLesson(silent) {
    if (!_tour) return;
    clearInterval(_tour.timer); _tour = null;
    const t = $('trnTour'); if (t) t.hidden = true;
    document.body.classList.remove('trn-touring');
    document.removeEventListener('click', onDocClick, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', place);
    window.removeEventListener('scroll', place, true);
    if (!silent && window.quoteShowToast) window.quoteShowToast('練習をやめました。マニュアルからいつでも再開できます', 'info');
  }

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !_tour) { const p = $('trnPanel'); if (p && !p.hidden && !e.defaultPrevented) close(); } });
  window.trainerOpen = open;
  window.trainerClose = close;
  window.trainerAsk = (q) => { open('ask'); return ask(q); };
  window.trainerStartLesson = startLesson;
  window.trainerStopLesson = () => stopLesson();
  window.trainerActive = () => !!_tour;
  window.trainerUsage = () => ({ ..._sess });
})();
