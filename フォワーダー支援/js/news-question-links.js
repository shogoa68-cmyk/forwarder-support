/* 💬 業界ニュースの質問を、お客様・サブコン・代理店のマスターに紐づける（2026-12）
 *   ・質問の画面（js/industry-news.js「💬 質問する」）：
 *       質問欄の上の「どのお客様の件？（任意・AI には送りません）」＝聞く前に選ぶ（続けて聞いた質問にも付く）
 *       答えの下・チームの質問を開いた中の「🏢 紐づけたお客様」＝あとから足す／外す・根拠の記事に出てきたマスターの会社を候補に
 *   ・マスター詳細の「ニュース」タブ（js/master-news.js）：「💬 この会社について聞いたこと」の一覧
 *   ・保存先：表 news_question_links（docs/sql/news-question-links.sql を Supabase で実行する前提）。
 *     紐づけはアプリの中だけ＝お客様の名前は AI に送らない（質問の文と記事の id だけが AI へ）。
 */
(function () {
  'use strict';
  const TABLE = 'news_question_links';
  const FIELDS = { customer: { icon: '🙋', l: 'お客様' }, sv: { icon: '🚚', l: 'サブコン' }, agent: { icon: '🌏', l: '代理店' } };
  const CACHE_MS = 60 * 1000, CAND_MAX = 6, PICK_MAX = 8;
  const _c = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const _me = () => { const u = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null; return u ? (u.email || '') : ''; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s+/g, '');
  const canon = (f, v) => { v = String(v || '').trim(); try { return v && typeof window.nameCanon === 'function' ? (window.nameCanon(f, v) || v) : v; } catch (e) { return v; } };
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'success', ms || 3200); };
  const who = e => (typeof window._nameFor === 'function' ? window._nameFor(e) : String(e || '').split('@')[0]);
  const SQL_MSG = '⚠️ 質問をお客様に紐づける準備（docs/sql/news-question-links.sql）がまだです。管理者に実行を頼んでください';

  let _rows = [], _at = 0, _missing = false, _loading = null;
  let _pre = [];   // 聞く前に選んだ会社 [{field, name}]（質問の画面を開いている間・送った質問すべてに付ける）
  const _subs = new Set();
  const changed = () => _subs.forEach(f => { try { f(); } catch (e) { } });

  async function load(force) {
    const c = _c(); if (!c || !_me()) return false;
    if (!force && _at && Date.now() - _at < CACHE_MS) return true;
    if (_loading) return _loading;
    _loading = (async () => {
      let r;
      try { r = await c.from(TABLE).select('id,question_id,field,name,linked_by,created_at').order('created_at', { ascending: false }).limit(5000); }
      catch (e) { r = { error: e }; }
      _loading = null;
      if (r.error) { _missing = /relation|does not exist|schema cache|not find|PGRST205|42P01/i.test(String(r.error.message || r.error)); _rows = []; _at = Date.now(); return false; }
      _missing = false; _rows = r.data || []; _at = Date.now(); return true;
    })();
    return _loading;
  }
  const ofQ = qid => _rows.filter(x => x.question_id === qid);
  const forCompany = (field, name) => { const k = norm(canon(field, name)); return _rows.filter(x => x.field === field && norm(canon(field, x.name)) === k); };
  const has = (qid, field, name) => { const k = norm(canon(field, name)); return ofQ(qid).some(x => x.field === field && norm(canon(field, x.name)) === k); };

  async function add(qid, field, name) {
    if (!qid || !FIELDS[field] || !String(name || '').trim()) return false;
    const c = _c(); if (!c || !_me()) { toast('🔒 ログインが必要です', 'warn'); return false; }
    if (_missing) { toast(SQL_MSG, 'warn', 7000); return false; }
    if (has(qid, field, name)) return true;
    const { error } = await c.from(TABLE).insert({ question_id: qid, field, name: canon(field, name), linked_by: _me() });
    if (error && !/duplicate key/i.test(error.message || '')) {
      if (/relation|does not exist|schema cache|not find/i.test(error.message || '')) { _missing = true; toast(SQL_MSG, 'warn', 7000); }
      else toast('⚠️ 紐づけられませんでした：' + (error.message || error), 'warn', 7000);
      return false;
    }
    await load(true); changed(); return true;
  }
  async function remove(id) {
    const c = _c(); if (!c) return false;
    const { error } = await c.from(TABLE).delete().eq('id', id);
    if (error) { toast('⚠️ 外せませんでした：' + (error.message || error), 'warn', 7000); return false; }
    await load(true); changed(); return true;
  }
  // 質問を送って保存できたら（industry-news.js から）：聞く前に選んだ会社を付ける
  async function applyPre(qid) {
    if (!qid || !_pre.length) return;
    for (const p of _pre.slice()) await add(qid, p.field, p.name);
  }

  // ---- マスターの会社（お客様・サブコン・代理店）----
  function masters() {
    const ms = typeof window.statsGetMasters === 'function' ? (window.statsGetMasters() || []) : [];
    return ms.filter(m => FIELDS[m.field] && m.value);
  }
  // 根拠の記事に出てきた会社のうち、マスターにある会社（まだ紐づけていないもの）
  function candidates(qid, arts) {
    const ms = masters(); if (!ms.length) return [];
    const byKey = new Map(); ms.forEach(m => { const k = norm(m.value); if (!byKey.has(k)) byKey.set(k, m); });
    const out = [], seen = new Set();
    (arts || []).forEach(a => (a.companies || []).forEach(x => {
      let m = byKey.get(norm(x));
      if (!m) for (const f of Object.keys(FIELDS)) { const mm = byKey.get(norm(canon(f, x))); if (mm && mm.field === f) { m = mm; break; } }
      if (!m) return;
      const key = m.field + '|' + m.value; if (seen.has(key) || (qid && has(qid, m.field, m.value))) return;
      seen.add(key); out.push({ field: m.field, name: m.value });
    }));
    return out.slice(0, CAND_MAX);
  }

  const chip = (f, n, extra) => '<span class="nql-chip"><span aria-hidden="true">' + (FIELDS[f] || FIELDS.customer).icon + '</span>' + esc(n) + (extra || '') + '</span>';
  // 答えの下・チームの質問の中：紐づけたお客様・＋ 足す・候補
  function blockHtml(qid, arts) {
    if (!qid) return '';
    if (!_at && !_loading) load(false).then(changed);
    if (_missing) return '<div class="nql"><p class="nql-note">🏢 お客様に紐づけるには準備（SQL）がまだです。</p></div>';
    const linked = ofQ(qid), cands = candidates(qid, arts);
    return '<div class="nql" data-nql-q="' + esc(qid) + '"><div class="nql-h">🏢 紐づけたお客様<small>アプリの中だけに残します（AI には送りません）</small></div>' +
      '<div class="nql-row">' + linked.map(x => chip(x.field, x.name, '<button type="button" class="nql-x" data-nql="rm" data-id="' + esc(x.id) + '" aria-label="' + esc(x.name) + ' の紐づけを外す" title="紐づけを外す">✕</button>')).join('') +
        '<button type="button" class="nql-add" data-nql="pick" data-q="' + esc(qid) + '">＋ ' + (linked.length ? '足す' : 'お客様に紐づける') + '</button></div>' +
      (cands.length ? '<div class="nql-cands"><span class="nql-cands-l">候補（根拠の記事に出てきた会社）</span>' +
        cands.map(m => '<button type="button" class="nql-cand" data-nql="add" data-q="' + esc(qid) + '" data-f="' + esc(m.field) + '" data-n="' + esc(m.name) + '">＋ ' + (FIELDS[m.field].icon) + ' ' + esc(m.name) + '</button>').join('') + '</div>' : '') +
      '</div>';
  }
  // 質問欄の上：聞く前に選ぶ
  function preHtml() {
    return '<div class="nql nql-pre"><span class="nql-pre-l">どのお客様の件？<small>（任意・AI には送りません）</small></span>' +
      _pre.map((p, i) => chip(p.field, p.name, '<button type="button" class="nql-x" data-nql="prerm" data-i="' + i + '" aria-label="' + esc(p.name) + ' を外す" title="外す">✕</button>')).join('') +
      '<button type="button" class="nql-add" data-nql="pick" data-q="">＋ 選ぶ</button></div>';
  }

  // ---- 会社を選ぶ小窓 ----
  let _pickFor = null;   // qid（'' は聞く前）
  function closePick() { const p = document.getElementById('nqlPick'); if (p) p.remove(); _pickFor = null; }
  function pickList(q) {
    const w = norm(q);
    const ms = masters().filter(m => !w || norm(m.value).includes(w));
    if (!ms.length) return '<p class="nql-note">' + (masters().length ? '見つかりませんでした。' : 'マスターを読み込んでいます…') + '</p>';
    return ms.slice(0, PICK_MAX).map(m => '<button type="button" class="nql-opt" data-nql="sel" data-f="' + esc(m.field) + '" data-n="' + esc(m.value) + '"><span aria-hidden="true">' + FIELDS[m.field].icon + '</span><b>' + esc(m.value) + '</b><small>' + FIELDS[m.field].l + '</small></button>').join('') +
      (ms.length > PICK_MAX ? '<p class="nql-note">ほか ' + (ms.length - PICK_MAX) + ' 件。名前を打って絞ってください。</p>' : '');
  }
  function openPick(anchor, qid) {
    closePick(); _pickFor = qid;
    if (!masters().length && typeof window.statsLoadMasterCache === 'function') Promise.resolve(window.statsLoadMasterCache()).then(() => { const l = document.getElementById('nqlPickL'); const i = document.getElementById('nqlPickQ'); if (l) l.innerHTML = pickList(i ? i.value : ''); }).catch(() => { });
    const p = document.createElement('div'); p.id = 'nqlPick'; p.className = 'nql-pick'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'お客様を選ぶ');
    p.innerHTML = '<div class="nql-pick-h"><b>' + (qid ? 'どのお客様に紐づけますか？' : 'どのお客様の件ですか？') + '</b><button type="button" class="nql-x" data-nql="pickx" aria-label="閉じる">✕</button></div>' +
      '<input type="search" id="nqlPickQ" class="nql-pick-q" placeholder="🔍 お客様・サブコン・代理店の名前" aria-label="名前で探す" autocomplete="off">' +
      '<div id="nqlPickL" class="nql-pick-l">' + pickList('') + '</div>';
    document.body.appendChild(p);
    const r = anchor.getBoundingClientRect(), w = Math.min(340, innerWidth - 16);
    p.style.width = w + 'px';
    if (innerWidth <= 600) p.classList.add('is-sheet');
    else { p.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px'; p.style.top = Math.max(8, Math.min(r.bottom + 6, innerHeight - 320)) + 'px'; }
    const i = p.querySelector('#nqlPickQ'); if (i) i.focus();
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-nql]');
    if (!b) { if (document.getElementById('nqlPick') && !e.target.closest('#nqlPick')) closePick(); return; }
    const k = b.dataset.nql;
    e.preventDefault(); e.stopPropagation();
    if (k === 'pick') { openPick(b, b.dataset.q || ''); return; }
    if (k === 'pickx') { closePick(); return; }
    if (k === 'sel') {
      const f = b.dataset.f, n = b.dataset.n, q = _pickFor; closePick();
      if (q) add(q, f, n); else { if (!_pre.some(p => p.field === f && p.name === n)) _pre.push({ field: f, name: n }); changed(); }
      return;
    }
    if (k === 'prerm') { _pre.splice(+b.dataset.i, 1); changed(); return; }
    if (b.disabled) return;
    if (k === 'add') { b.disabled = true; add(b.dataset.q, b.dataset.f, b.dataset.n).then(ok => { if (!ok) b.disabled = false; }); return; }
    if (k === 'rm') { b.disabled = true; remove(b.dataset.id).then(ok => { if (!ok) b.disabled = false; }); return; }
    if (k === 'readq') { openQuestion(b.dataset.q); return; }
  }, true);
  document.addEventListener('input', e => { if (e.target && e.target.id === 'nqlPickQ') { const l = document.getElementById('nqlPickL'); if (l) l.innerHTML = pickList(e.target.value); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.getElementById('nqlPick')) { closePick(); e.stopPropagation(); } }, true);

  // 業界ニュースの画面で、その質問を開く（マスター詳細から）
  function openQuestion(qid) {
    if (typeof window.statsCloseMasterDetail === 'function') window.statsCloseMasterDetail();
    const go = () => { if (window.industryNews && typeof window.industryNews.openQuestion === 'function') window.industryNews.openQuestion(qid); };
    if (window.industryNews) go();
    else if (typeof window.lazyLoad === 'function') Promise.resolve(window.lazyLoad('industry')).then(go).catch(() => { });
  }

  // ---- マスター詳細の「ニュース」タブ：この会社について聞いたこと ----
  const firstSentence = t => { const s = String(t || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim(); const m = s.match(/^.*?[。．！？!?]/); return (m ? m[0] : s).slice(0, 90); };
  async function mountMaster(el, field, name) {
    if (!el || !FIELDS[field]) return;
    const paint = async () => {
      if (!el.isConnected) { _subs.delete(paint); return; }
      await load(false);
      const links = forCompany(field, name);
      if (!links.length) { el.innerHTML = ''; return; }
      const ids = [...new Set(links.map(x => x.question_id))];
      const c = _c(); let qs = [];
      if (c) { try { const r = await c.from('news_questions').select('id,question,answer,asked_by,created_at').in('id', ids); qs = (r && r.data) || []; } catch (e) { qs = []; } }
      if (!el.isConnected) return;
      const byId = new Map(qs.map(q => [q.id, q]));
      const items = links.map(l => ({ l, q: byId.get(l.question_id) })).filter(x => x.q)
        .sort((a, b) => String(b.q.created_at).localeCompare(String(a.q.created_at)));
      if (!items.length) { el.innerHTML = ''; return; }
      const label = field === 'customer' ? 'このお客様' : 'この会社';
      el.innerHTML = '<section class="nql-master" aria-label="' + label + 'について聞いたこと"><div class="nql-master-h">💬 ' + label + 'について聞いたこと <b>' + items.length + '</b> 件<small>業界ニュースの「💬 質問する」で聞いた質問と答え</small></div><ul class="nql-master-l">' +
        items.map(({ l, q }) => {
          const d = new Date(q.created_at);
          return '<li class="nql-qi"><div class="nql-qi-d">' + (isNaN(d) ? '' : (d.getMonth() + 1) + '/' + d.getDate()) + ' ・ ' + esc(who(q.asked_by)) + ' が聞いた</div>' +
            '<div class="nql-qi-q">' + esc(q.question) + '</div>' + (q.answer ? '<div class="nql-qi-a">' + esc(firstSentence(q.answer)) + '</div>' : '') +
            '<div class="nql-qi-b"><button type="button" data-nql="readq" data-q="' + esc(q.id) + '">答えを読む</button><button type="button" data-nql="rm" data-id="' + esc(l.id) + '">紐づけを外す</button></div></li>';
        }).join('') + '</ul></section>';
    };
    _subs.add(paint);
    await paint();
  }

  window.NQL = { load, ofQ, forCompany, add, remove, applyPre, blockHtml, preHtml, candidates, mountMaster, openQuestion,
    pre: () => _pre.slice(), setPre: a => { _pre = (a || []).slice(); changed(); }, onChange: f => { _subs.add(f); return () => _subs.delete(f); }, isMissing: () => _missing };
})();
