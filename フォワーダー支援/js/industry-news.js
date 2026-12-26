/* 📰 業界ニュース分析（「📂 その他」→ 📰 業界ニュース分析・#tab-industry）
 *   業界紙の記事（毎朝の自動取り込み＝/ingest-news が docs/sql/industry-news.sql の表へ入れる）を、営業の目線で素早く見る画面。
 *   見方は 6 つ：今日のまとめ／記事を探す／トレンド／チームの関心（記事へのフィードバックの集計）／つながり（マスター・進行中の案件）／質問する（Claude・Edge Function news-ask）。
 *   ・記事へのフィードバック（👍👀💼👎）は docs/sql/news-reactions.sql の表。だれが押したかは本人にしか見えず、チームには人数だけを見せる。
 *   ・読むだけ（記事の書き込みは取り込みだけ）。記事の本文・要約は Supabase にだけあり、ログインしたチームメンバーだけが読める。
 *   ・通信量を抑えるため、一覧は本文なしで直近 180 日分を 1 回だけ読み、5 分は使い回す（本文は質問のときにサーバー側で読む）。
 *   ・データの読み書きは下の Data の 1 か所だけ（将来、保存先や会社ごとの分け方が変わってもここだけ直す）。
 */
(function () {
  'use strict';
  const S = window.NewsSchema;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => /^https?:\/\//i.test(String(u || '')) ? String(u) : '';
  const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s+/g, '');
  const DAY = 86400000;
  const ymd = d => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  const dayNum = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : 0; };
  const WD = ['日', '月', '火', '水', '木', '金', '土'];
  const fmtDay = s => { const t = dayNum(s); if (!t) return s || ''; const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate() + '（' + WD[d.getDay()] + '）'; };
  const topicOf = k => (S.TOPICS.find(t => t.k === k) || { k, icon: '📌' });
  // テーマごとの色の番号（css の [data-tc]・見出しと札の色分け）
  const tcOf = k => { const i = S.TOPICS.findIndex(t => t.k === k); return i < 0 ? S.TOPICS.length - 1 : i; };
  // テーマは「色の点（8px）＋名前」だけで見分ける（面・線には色を使わない＝Design 55）
  const dotOf = k => '<i class="in-dot" data-tc="' + tcOf(k) + '" aria-hidden="true"></i>';
  const topicChip = (k, extra) => '<span class="in-topic">' + dotOf(k) + esc(k) + (extra || '') + '</span>';
  const LOAD_DAYS = 180, CACHE_MS = 5 * 60 * 1000;
  const COLS = 'id,source,pub_date,edition,section,title,summary,points,sales_angle,importance,topics,companies,ports,routes,regions,url,drive_url';
  const COLS_M = COLS + ',metrics';   // 運賃・指数の数字（industry-news.sql を流し直す前は列が無いので、無ければ COLS で読み直す）
  const DIMS = [{ k: 'topics', l: 'テーマ' }, { k: 'companies', l: '会社' }, { k: 'ports', l: '港' }, { k: 'routes', l: '航路' }, { k: 'regions', l: '地域' }];
  // 毎日見る 2 つ（タブ）と、調べる 5 つ（「調べる ▾」の中・開いたら下に丸いチップ）
  const DAILY = [{ k: 'today', l: '📅 今日のまとめ', s: '📅 今日' }, { k: 'search', l: '🔎 記事を探す', s: '🔎 探す' }];
  const RESEARCH = [{ k: 'trend', l: '📈 トレンド', n: 'トレンド' }, { k: 'rates', l: '💹 運賃チャート', n: '運賃チャート' }, { k: 'interest', l: '❤️ チームの関心', n: 'チームの関心' }, { k: 'link', l: '🔗 つながり', n: 'つながり' }, { k: 'cp', l: '🚢 サイバーポート', n: 'サイバーポート' }, { k: 'ask', l: '💬 質問する', n: '質問する' }];
  const VIEWS = DAILY.concat(RESEARCH);

  const ST = {
    view: 'today', rows: [], digests: [], loadedAt: 0, loading: null, state: '', err: '',
    date: '', q: '', topic: '', period: '30', imp: false, facet: null, shown: 40,
    dim: 'topics', sort: 'up', ask: { history: [], busy: false, last: null, tab: 'chat', hint: null }, status: null,
    team: { state: '', rows: [], usage: null, q: '', open: '', answers: new Map(), loadedAt: 0, loading: null }, usdJpy: 0,
    rx: { state: '', counts: new Map(), mine: new Map(), myNote: new Map(), talked: [], noteFor: '', busy: new Set() },
    // 既読・未読（本人の分）と閲覧数（チームの数）。unread＝「未読だけ」の絞り込み
    rd: { state: '', mine: new Map(), counts: new Map(), viewed: new Map(), keep: new Set(), undone: new Set() },
    unread: (() => { try { return localStorage.getItem('inUnreadOnly_v1') === '1'; } catch (e) { return false; } })(),
    ipr: '30', lpr: '30', ltab: '', lopen: '', openId: '', resOpen: false, ptAll: false, todaySort: (() => { try { return localStorage.getItem('inTodaySort_v1') === 'interest' ? 'interest' : 'topic'; } catch (e) { return 'topic'; } })(),
  };
  // 記事へのフィードバックの種類（pos＝関心ありに数える）
  const RX = [
    { k: 'useful', icon: '👍', l: '役に立った', pos: true },
    { k: 'watch', icon: '👀', l: '気になる', pos: true },
    { k: 'talked', icon: '💼', l: 'お客様に話した', pos: true },
    { k: 'skip', icon: '👎', l: '関係ない', pos: false },
  ];
  const rxCount = id => ST.rx.counts.get(id) || {};
  // 関心の点数：👍＋👀＋💼×2（実際に営業で使ったものを重く）
  const rxScore = id => { const c = rxCount(id); return (c.useful || 0) + (c.watch || 0) + 2 * (c.talked || 0); };

  // 自分のメモを「お客様に話した記録」から外す（サーバーの集計には名前が無いので、記事と文で見分ける）
  function dropMyTalk(id, note) {
    const i = ST.rx.talked.findIndex(t => t.a === id && (t.mine || (note && t.note === note)));
    if (i >= 0) ST.rx.talked.splice(i, 1);
  }
  // ================= データの読み書き（ここだけ） =================
  const Data = {
    client() { return typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null; },
    user() { return typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null; },
    missing(e) { return /relation|does not exist|schema cache|not find|PGRST205|PGRST202|42P01/i.test(String((e && (e.message || e.code)) || '')); },
    async load(force) {
      if (!force && ST.loadedAt && Date.now() - ST.loadedAt < CACHE_MS) return;
      if (ST.loading) return ST.loading;
      ST.loading = (async () => {
        const c = Data.client();
        if (!c || !Data.user()) { ST.state = 'login'; return; }
        const since = ymd(Date.now() - LOAD_DAYS * DAY);
        const qa = cols => c.from('news_articles').select(cols).gte('pub_date', since).order('pub_date', { ascending: false }).limit(3000);
        let [a, d] = await Promise.all([
          qa(COLS_M),
          c.from('news_digests').select('pub_date,headline,bullets').gte('pub_date', since).order('pub_date', { ascending: false }).limit(400),
        ]);
        ST.noMetrics = false;
        if (a.error && /metrics/i.test(String(a.error.message || ''))) { ST.noMetrics = true; a = await qa(COLS); }
        if (a.error) { ST.state = Data.missing(a.error) ? 'missing' : 'error'; ST.err = a.error.message || String(a.error); return; }
        ST.rows = (a.data || []).filter(r => r.source !== 'cp').map(r => ({ ...r, topics: r.topics || [], companies: r.companies || [], ports: [...new Set((r.ports || []).map(x => S.portName ? S.portName(x) : x))], routes: r.routes || [], regions: r.regions || [], points: Array.isArray(r.points) ? r.points : [], metrics: Array.isArray(r.metrics) ? r.metrics : [] }));
        ST.digests = d.error ? [] : (d.data || []);
        ST.state = ST.rows.length ? 'ok' : 'empty';
        ST.loadedAt = Date.now();
        _search = null;
        await Promise.all([Data.loadRx(), Data.loadRd()]);
      })().catch(e => { ST.state = 'error'; ST.err = String(e && e.message || e); }).finally(() => { ST.loading = null; });
      return ST.loading;
    },
    // ---- フィードバック ----
    async loadRx() {
      const c = Data.client();
      if (!c || !Data.user() || typeof c.rpc !== 'function') { ST.rx.state = c && Data.user() ? 'missing' : 'login'; return; }
      const since = ymd(Date.now() - LOAD_DAYS * DAY);
      try {
        const [sum, mine] = await Promise.all([
          c.rpc('news_reaction_summary', { p_since: since }),
          c.from('news_reactions').select('article_id,kind,note').limit(5000),
        ]);
        if (sum.error || mine.error) { const e = sum.error || mine.error; ST.rx.state = Data.missing(e) ? 'missing' : 'error'; return; }
        const counts = new Map();
        ((sum.data && sum.data.counts) || []).forEach(x => { const o = counts.get(x.a) || {}; o[x.k] = (o[x.k] || 0) + (+x.n || 0); counts.set(x.a, o); });
        const my = new Map(), notes = new Map();
        (mine.data || []).forEach(x => { if (!my.has(x.article_id)) my.set(x.article_id, new Set()); my.get(x.article_id).add(x.kind); if (x.kind === 'talked' && x.note) notes.set(x.article_id, x.note); });
        ST.rx.counts = counts; ST.rx.mine = my; ST.rx.myNote = notes;
        ST.rx.talked = ((sum.data && sum.data.talked) || []).slice();
        ST.rx.state = 'ok';
      } catch (e) { ST.rx.state = 'error'; }
    },
    // 押す／外す。先に画面を変え、失敗したら元に戻す
    async toggleRx(id, kind) {
      const c = Data.client(); if (!c || ST.rx.state !== 'ok') return { ok: false };
      const key = id + '|' + kind; if (ST.rx.busy.has(key)) return { ok: false };
      const mine = ST.rx.mine.get(id) || new Set(); const on = !mine.has(kind);
      const adj = d => { const o = Object.assign({}, rxCount(id)); o[kind] = Math.max(0, (o[kind] || 0) + d); ST.rx.counts.set(id, o); };
      const oldNote = ST.rx.myNote.get(id) || '';
      const apply = v => { const m = ST.rx.mine.get(id) || new Set(); v ? m.add(kind) : m.delete(kind); ST.rx.mine.set(id, m); adj(v ? 1 : -1); if (!v && kind === 'talked') { ST.rx.myNote.delete(id); } };
      apply(on); ST.rx.busy.add(key);
      try {
        const r = on ? await c.from('news_reactions').insert({ article_id: id, kind, user_email: (Data.user() || {}).email || '' })
                     : await c.from('news_reactions').delete().eq('article_id', id).eq('kind', kind);
        if (r && r.error && !(on && /duplicate|23505/i.test(String(r.error.message || r.error.code)))) throw r.error;
        if (!on && kind === 'talked') dropMyTalk(id, oldNote);
        return { ok: true, on };
      } catch (e) { apply(!on); return { ok: false, on, error: e }; }
      finally { ST.rx.busy.delete(key); }
    },
    async saveNote(id, note) {
      const c = Data.client(); if (!c) return { ok: false };
      note = String(note || '').trim().slice(0, 200);
      const r = await c.from('news_reactions').update({ note: note || null }).eq('article_id', id).eq('kind', 'talked');
      if (r && r.error) return { ok: false, error: r.error };
      dropMyTalk(id, ST.rx.myNote.get(id) || '');
      if (note) ST.rx.myNote.set(id, note); else ST.rx.myNote.delete(id);
      if (note) ST.rx.talked.unshift({ a: id, note, at: new Date().toISOString(), mine: true });
      return { ok: true };
    },
    // ---- 既読・未読と閲覧数 ----
    async loadRd() {
      const c = Data.client(), R = ST.rd;
      if (!c || !Data.user() || typeof c.rpc !== 'function') { R.state = c && Data.user() ? 'missing' : 'login'; return; }
      try {
        const [sum, mine] = await Promise.all([
          c.rpc('news_read_summary', { p_since: ymd(Date.now() - LOAD_DAYS * DAY) }),
          c.from('news_reads').select('article_id,is_read,views,first_at,last_at').limit(5000),
        ]);
        const e = sum.error || mine.error || (sum.data && sum.data.ok === false ? { message: sum.data.error } : null);
        if (e) { R.state = Data.missing(e) ? 'missing' : 'error'; return; }
        R.counts = new Map(((sum.data && sum.data.counts) || []).map(x => [x.a, { v: +x.v || 0, u: +x.u || 0 }]));
        R.mine = new Map((mine.data || []).map(x => [x.article_id, { read: !!x.is_read, views: +x.views || 0, at: x.last_at || x.first_at || '' }]));
        R.state = 'ok';
      } catch (err) { R.state = 'error'; }
    },
    // 開いた（view=true）／まとめて既読にする（view=false）。先に画面を変え、失敗したら戻す
    async markRead(ids, view) {
      const c = Data.client(), R = ST.rd; if (!c || R.state !== 'ok' || !ids.length) return { ok: false };
      const old = ids.map(id => [id, R.mine.get(id), R.counts.get(id)]);
      ids.forEach(id => {
        const m = Object.assign({ read: false, views: 0 }, R.mine.get(id)), cnt = Object.assign({ v: 0, u: 0 }, R.counts.get(id));
        if (view) {
          const last = R.viewed.get(id) || 0;
          if (Date.now() - last > 30 * 60 * 1000) { if (!m.views) cnt.u++; cnt.v++; m.views++; R.viewed.set(id, Date.now()); }
        }
        if (view || !m.read || !m.at) m.at = new Date().toISOString();
        m.read = true; R.mine.set(id, m); R.counts.set(id, cnt);
      });
      try {
        for (let i = 0; i < ids.length; i += 500) {
          const r = await c.rpc('news_mark_read', { p_ids: ids.slice(i, i + 500), p_view: !!view });
          if (r.error || (r.data && r.data.ok === false)) throw r.error || new Error(r.data.error);
        }
        return { ok: true };
      } catch (e) {
        old.forEach(([id, m, cnt]) => { m ? R.mine.set(id, m) : R.mine.delete(id); cnt ? R.counts.set(id, cnt) : R.counts.delete(id); });
        return { ok: false, error: e };
      }
    },
    async markUnread(id) {
      const c = Data.client(), R = ST.rd; if (!c || R.state !== 'ok') return { ok: false };
      const m = R.mine.get(id); if (!m || !m.read) return { ok: true };
      R.mine.set(id, Object.assign({}, m, { read: false }));
      try {
        const r = await c.rpc('news_mark_unread', { p_id: id });
        if (r.error || (r.data && r.data.ok === false)) throw r.error || new Error(r.data.error);
        return { ok: true };
      } catch (e) { R.mine.set(id, m); return { ok: false, error: e }; }
    },
    // チームの質問（本文の答えは開いたときだけ読む＝通信量のため）
    async teamLoad(force) {
      const T = ST.team;
      if (!force && T.loadedAt && Date.now() - T.loadedAt < CACHE_MS) return;
      if (T.loading) return T.loading;
      T.loading = (async () => {
        const c = Data.client();
        if (!c || !Data.user()) { T.state = 'login'; return; }
        const r = await c.from('news_questions').select('id,question,asked_by,model,input_tokens,output_tokens,cache_read,cache_write,cost_usd,created_at,sources').order('created_at', { ascending: false }).limit(300);
        if (r.error) { T.state = Data.missing(r.error) ? 'missing' : 'error'; return; }
        T.rows = r.data || []; T.state = 'ok'; T.loadedAt = Date.now();
        try { const u = await c.rpc('news_question_usage'); T.usage = (u.data && u.data.ok) ? u.data : null; } catch (e) { T.usage = null; }
      })().finally(() => { T.loading = null; });
      return T.loading;
    },
    async teamAnswer(id) {
      const T = ST.team; if (T.answers.has(id)) return T.answers.get(id);
      const c = Data.client(); if (!c) return null;
      const r = await c.from('news_questions').select('answer,followups').eq('id', id).maybeSingle();
      if (r.error || !r.data) return null;
      T.answers.set(id, r.data); return r.data;
    },
    async teamDelete(id) {
      const c = Data.client(); if (!c) return { ok: false };
      const r = await c.from('news_questions').delete().eq('id', id).select('id');
      if (r.error || !(r.data || []).length) return { ok: false, error: r.error };
      ST.team.rows = ST.team.rows.filter(x => x.id !== id); ST.team.answers.delete(id); ST.team.loadedAt = 0;
      return { ok: true };
    },
    fnUrl() { return String((window.CLOUD_CONFIG || {}).url || '').replace(/\/$/, '') + '/functions/v1/news-ask'; },
    async post(body, signal) {
      const c = Data.client();
      let s = null;
      try { s = c ? (await c.auth.getSession()).data.session : null; } catch (e) { s = null; }
      if (!s) return { ok: false, error: 'login', message: 'ログインすると質問できます' };
      let res;
      try {
        res = await fetch(Data.fnUrl(), { method: 'POST', headers: { Authorization: 'Bearer ' + s.access_token, apikey: (window.CLOUD_CONFIG || {}).publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
      } catch (e) { if (e && e.name === 'AbortError') return { ok: false, error: 'aborted', message: 'やめました' }; return { ok: false, error: 'network', message: 'AI に接続できませんでした' }; }
      const j = await res.json().catch(() => ({}));
      if (res.status === 404 && !j.error) return { ok: false, error: 'nofunction', message: '質問の機能はまだ準備中です（管理者の設定がまだです）' };
      if (!res.ok || j.ok === false) return { ok: false, error: j.error || 'error', message: j.message || ('エラー（' + res.status + '）') };
      return j;
    },
  };

  // ================= 探す（言葉の一致・新しさ） =================
  let _search = null;   // 記事ごとの探す用の文字（読み込みのたびに作り直す）
  function hay(r) {
    if (!_search) _search = new Map();
    let h = _search.get(r.id);
    if (h == null) { h = norm([r.title, r.summary, r.sales_angle, (r.points || []).join(' '), r.topics.join(' '), r.companies.join(' '), r.ports.join(' '), r.routes.join(' '), r.regions.join(' '), r.section].join(' ')); _search.set(r.id, h); }
    return h;
  }
  function matches(r) {
    if (ST.topic && !r.topics.includes(ST.topic)) return false;
    if (ST.imp && (r.importance || 0) < 3) return false;
    if (!showByRead(r)) return false;
    if (ST.period !== 'all' && dayNum(r.pub_date) < Date.now() - (+ST.period) * DAY - DAY) return false;
    if (ST.facet && !(r[ST.facet.f] || []).some(v => norm(v) === norm(ST.facet.v))) return false;
    const words = String(ST.q || '').split(/[\s　]+/).map(norm).filter(Boolean);
    if (words.length) { const h = hay(r); if (!words.every(w => h.includes(w))) return false; }
    return true;
  }
  // 質問の根拠にする記事を選ぶ：質問の 2 文字のかたまりの一致が多いもの・新しいもの・要注目を上に
  function pickForQuestion(q, n) {
    const t = norm(q).replace(/[?？。、,.!！「」『』（）()]/g, '');
    const grams = new Set(); for (let i = 0; i < t.length - 1; i++) grams.add(t.slice(i, i + 2));
    const now = Date.now();
    const scored = ST.rows.map(r => {
      const h = hay(r); let s = 0;
      grams.forEach(g => { if (h.includes(g)) s += 1; });
      const ageDays = Math.max(0, (now - dayNum(r.pub_date)) / DAY);
      return { r, s, sc: s ? s * (1 + 0.5 * Math.exp(-ageDays / 30)) + (r.importance === 3 ? 0.5 : 0) : 0 };
    }).filter(x => x.s >= Math.max(2, Math.min(4, grams.size * 0.15))).sort((a, b) => b.sc - a.sc);
    return scored.slice(0, n).map(x => x.r);
  }

  // ================= 描く（Design 55「朝の 2 分・新聞の 1 面」） =================
  function chipList(r, f) {
    return (r[f] || []).slice(0, 6).map(v => '<button type="button" class="in-tag in-tag-' + f + '" data-in="facet" data-f="' + f + '" data-v="' + esc(v) + '">' + (DIM_ICON[f] ? '<span aria-hidden="true">' + DIM_ICON[f] + '</span> ' : '') + esc(v) + '</button>').join('');
  }
  const DIM_ICON = { companies: '🏢', ports: '⚓', routes: '🧭', regions: '🌏' };
  const shortDay = s => { const t = dayNum(s); if (!t) return s || ''; const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate(); };
  // 版面（「デイリー版1面」→「1面」）
  const pageOf = r => { const m = String(r.edition || '').match(/(\d+)\s*面/); return m ? m[1] + '面' : String(r.edition || ''); };
  const pageNum = r => { const m = String(r.edition || '').match(/(\d+)\s*面/); return m ? +m[1] : 99; };
  const sumLines = r => String(r.summary || '').split(/\n+/).map(s => s.trim()).filter(Boolean);
  // ---------- フィードバックのボタン（押すのは記事の中＝引き出しの中だけ） ----------
  function rxBar(r) {
    if (ST.rx.state !== 'ok') return '';
    const c = rxCount(r.id), mine = ST.rx.mine.get(r.id) || new Set();
    const note = ST.rx.myNote.get(r.id) || '';
    const editing = ST.rx.noteFor === r.id;
    return '<div class="in-rx" role="group" aria-label="この記事へのフィードバック">' +
        RX.map(x => { const on = mine.has(x.k), n = c[x.k] || 0;
          return '<button type="button" class="in-rx-btn in-rx-' + x.k + (on ? ' is-on' : '') + '" data-in="rx" data-id="' + esc(r.id) + '" data-k="' + x.k + '" aria-pressed="' + on + '" title="' + esc(x.l) + (on ? '（もう一度押すと外す）' : '') + '">' +
            '<span aria-hidden="true">' + x.icon + '</span><span class="in-rx-l">' + esc(x.l) + '</span>' + (n ? '<span class="in-rx-n" aria-label="' + n + '人">' + n + '</span>' : '') + '</button>'; }).join('') +
      '</div>' +
      (editing ? '<form class="in-rx-note" data-in="noteform" data-id="' + esc(r.id) + '"><input type="text" class="in-q in-rx-noteq" maxlength="200" value="' + esc(note) + '" placeholder="どのお客様に・どう話したか（任意・チームに名前なしで共有）" aria-label="お客様に話したメモ"><button type="submit" class="in-btn in-btn-pri in-btn-s">保存</button><button type="button" class="in-btn in-btn-s" data-in="notex">あとで</button></form>'
        : mine.has('talked') ? '<div class="in-rx-memo">💼 ' + (note ? esc(note) : '<span class="in-rx-none">メモなし</span>') + ' <button type="button" class="in-link" data-in="noteedit" data-id="' + esc(r.id) + '">✎ メモ</button></div>' : '');
  }
  // 反応の数だけ（チームの人数）。押すのは記事の中
  function rxCounts(r, o) {
    if (ST.rx.state !== 'ok') return '';
    o = o || {}; const c = rxCount(r.id);
    // 0 のものは出さない（Design 57）
    const parts = [];
    if (c.useful) parts.push('<span title="役に立った">👍 ' + c.useful + '</span>');
    if (c.watch) parts.push('<span title="気になる">👀 ' + c.watch + '</span>');
    if (c.talked) parts.push('<span class="in-rxc-talk" title="お客様に話した">💼 ' + (o.long ? '話した ' : '') + c.talked + '</span>');
    return parts.length ? '<span class="in-rxc" aria-label="チームの反応">' + parts.join('<i aria-hidden="true">・</i>') + '</span>' : '';
  }
  // ---------- 既読・未読と閲覧数 ----------
  function rdOn() { return ST.rd.state === 'ok'; }
  function isRead(id) { const m = ST.rd.mine.get(id); return !!(m && m.read); }
  // 「未読だけ」のとき出す記事（いま開いて読んだ記事は、絞り込みを変えるまで残す＝押した途端に消えない）
  const showByRead = r => !(ST.unread && rdOn()) || !isRead(r.id) || ST.rd.keep.has(r.id);
  function setUnread(v) { ST.unread = !!v; ST.rd.keep.clear(); ST.shown = 40; try { localStorage.setItem('inUnreadOnly_v1', ST.unread ? '1' : '0'); } catch (e) { } render(); }
  // 未読の印：題名の前の「未読」の札（Design 57・丸い点はテーマの色の印なので使わない）
  const unreadDot = id => rdOn() && !isRead(id) ? '<span class="in-unread" title="まだ開いていない記事">未読</span>' : '';
  // 閲覧数（チームで読んだ人数だけ・名前は出さない）。0 のときは出さない
  function viewsHtml(id) {
    if (!rdOn()) return '';
    const c = ST.rd.counts.get(id); if (!c || !c.u) return '';
    return '<span class="in-views" title="チームで読んだ人数（名前は出ません）">👁 ' + c.u + '人</span>';
  }
  // 記事の引き出しの下：「👁 チームで N 人が読みました（あなたを含む）・開いた回数 V 回」
  function viewLine(id) {
    if (!rdOn()) return '';
    const c = ST.rd.counts.get(id) || { v: 0, u: 0 }, me = (ST.rd.mine.get(id) || {}).views > 0;
    return '<p class="in-viewline">👁 チームで <b>' + (c.u || 0) + ' 人</b> が読みました' + (me ? '（あなたを含む）' : '') + ' ・ 開いた回数 ' + (c.v || 0) + ' 回</p>';
  }
  // 行の右の 1 行：「12/2 · 2面 ・ 👁 4人 ・ 👍 1」（0 は出さない）
  function metaLine(r, rx) {
    const parts = ['<span class="in-row-d">' + esc(shortDay(r.pub_date)) + (pageOf(r) ? ' · ' + esc(pageOf(r)) : '') + '</span>', viewsHtml(r.id), rxCounts(r, rx)].filter(Boolean);
    return parts.join('<i class="in-sep" aria-hidden="true">・</i>');
  }
  // 記事の引き出しのいちばん上：読んだ／未読に戻した、の帯
  function readBand(r) {
    if (!rdOn()) return '';
    const m = ST.rd.mine.get(r.id) || {};
    if (ST.rd.undone.has(r.id) && !m.read) return '<div class="in-readband is-undone" role="status"><span>未読に戻しました</span><button type="button" class="in-btn in-btn-s" data-in="reread1" data-id="' + esc(r.id) + '">↩ 取り消す</button></div>';
    if (!m.read) return '';
    return '<div class="in-readband" role="status"><span>✓ 読みました' + (m.at ? ' ・ ' + esc(fmtAt(m.at)) : '') + '</span><button type="button" class="in-btn in-btn-s" data-in="unread1" data-id="' + esc(r.id) + '">↩ 未読に戻す</button></div>';
  }
  // 記事の 1 行（題名＋1 行のまとめ／右に日付・版面・反応の数）。押すと右に中身が開く
  function rowHtml(r, o) {
    o = o || {};
    const sub = o.sub != null ? o.sub : (sumLines(r)[0] || '');
    const un = rdOn() && !isRead(r.id);
    return '<button type="button" class="in-row' + (ST.openId === r.id ? ' is-cur' : '') + (un ? ' is-unread' : rdOn() ? ' is-read' : '') + '" data-in="open" data-id="' + esc(r.id) + '">' +
      '<span class="in-row-main"><span class="in-row-t">' + unreadDot(r.id) + (o.dot && r.topics[0] ? dotOf(r.topics[0]) : '') + (o.hot && r.importance === 3 ? '<span class="in-row-hot">🔥 要注目</span>' : '') + esc(r.title) + effBadge(r) + '</span>' +
        (sub ? '<span class="in-row-s">' + esc(sub) + '</span>' : '') + (o.side == null ? '<span class="in-row-pm">' + [ '<span class="in-row-d">' + esc(shortDay(r.pub_date)) + (pageOf(r) ? ' · ' + esc(pageOf(r)) : '') + '</span>', viewsHtml(r.id)].filter(Boolean).join('<i class="in-sep" aria-hidden="true">・</i>') + '</span>' : '') + '</span>' +
      '<span class="in-row-side">' + (o.side != null ? o.side : metaLine(r, o.rx)) + '</span>' +
      '<span class="in-row-go" aria-hidden="true">›</span></button>';
  }
  // 要注目の大きなカード（反応のボタンは出さず、数だけ）
  function cardHtml(r) {
    const sum = sumLines(r).join(' ');
    const un = rdOn() && !isRead(r.id), rd = rdOn() && !un;
    const foot = [viewsHtml(r.id), rxCounts(r, { long: true })].filter(Boolean).join('<i class="in-sep" aria-hidden="true">・</i>');
    return '<article class="in-card' + (r.importance === 3 ? ' is-hot' : '') + (ST.openId === r.id ? ' is-cur' : '') + (un ? ' is-unread' : rd ? ' is-read' : '') + '" data-id="' + esc(r.id) + '">' +
      '<div class="in-card-top">' + unreadDot(r.id) + r.topics.slice(0, 2).map(k => topicChip(k)).join('') + '<span class="in-meta">' + esc(r.edition || fmtDay(r.pub_date)) + '</span>' +
        (r.importance === 3 ? '<span class="in-hot">🔥 要注目</span>' : '') + effBadge(r) + caseBadge(r) + '</div>' +
      '<h3 class="in-title"><button type="button" class="in-title-btn" data-in="open" data-id="' + esc(r.id) + '">' + esc(r.title) + '</button></h3>' +
      (sum ? '<p class="in-card-sum">' + esc(sum) + '</p>' : '') +
      (r.sales_angle ? '<div class="in-sales"><b>💼 営業では</b><span>' + esc(r.sales_angle) + '</span></div>' : '') +
      '<div class="in-card-foot"><span class="in-card-meta">' + foot + (rd ? '<b class="in-read-ok">✓ 読んだ</b>' : '') + '</span><button type="button" class="in-more-link" data-in="open" data-id="' + esc(r.id) + '">続きを読む ›</button></div>' +
    '</article>';
  }
  function emptyHtml() {
    const m = {
      login: ['🔒', 'ログインすると、業界ニュースの分析を見られます。', '記事は社内だけで見られる場所に保存しています。'],
      missing: ['🛠', 'サーバー側の準備がまだです。', forAdmin('管理者が docs/sql/industry-news.sql を Supabase で実行すると使えます（手順：docs/業界ニュース分析-セットアップ.md）。')],
      empty: ['📭', 'まだ記事がありません。', '毎朝の自動取り込み（/ingest-news）が動くと、ここに記事が並びます。'],
      error: ['⚠️', '記事を読み込めませんでした。', '［↻］でもう一度お試しください。' + (ST.err ? '（' + ST.err.slice(0, 120) + '）' : '')],
    }[ST.state] || ['⏳', '読み込み中…', ''];
    return '<div class="in-empty"><div class="in-empty-ic">' + m[0] + '</div><p class="in-empty-h">' + esc(m[1]) + '</p><p class="in-empty-s">' + esc(m[2]) + '</p></div>';
  }
  // 準備の手順（SQL のファイル名など）は管理者にだけ見せる。ほかの人には「準備中」の 1 行だけ
  function forAdmin(t) { return window._myRole === 'admin' ? t : '管理者が準備を進めています。準備ができると使えるようになります。'; }
  function dates() { return [...new Set(ST.rows.map(r => r.pub_date))].sort().reverse(); }
  const dayCount = d => ST.rows.filter(r => r.pub_date === d).length;
  function dateSelect(ds, cls, short) {
    return '<select class="in-select ' + (cls || '') + '" data-in="date" aria-label="日付">' + ds.map(d => '<option value="' + d + '"' + (d === ST.date ? ' selected' : '') + '>' + esc(short ? shortDay(d) : fmtDay(d) + '・' + dayCount(d) + ' 本') + '</option>').join('') + '</select>';
  }

  function viewToday() {
    const ds = dates();
    if (!ST.date || !ds.includes(ST.date)) ST.date = ds[0] || '';
    const i = ds.indexOf(ST.date);
    const rows = ST.rows.filter(r => r.pub_date === ST.date);
    const dig = ST.digests.find(d => d.pub_date === ST.date);
    const byPage = (a, b) => (b.importance || 0) - (a.importance || 0) || pageNum(a) - pageNum(b);
    // 要注目のカードは［未読だけ］でも読んだものを含めて出す（絞るのはテーマごとの記事の行だけ）
    // 進行中の案件とつながる記事（自分の案件が先）。要注目は「案件につながる → 日付が近い → 面の順」
    const cmap = caseMapFor(rows);
    const effD = r => { const e = effDate(r); return e ? e.days : 999; };
    const hot = rows.filter(r => r.importance === 3).sort((a, b) => ((cmap.has(b.id) ? 1 : 0) - (cmap.has(a.id) ? 1 : 0)) || effD(a) - effD(b) || byPage(a, b));
    const mineArts = rows.filter(r => cmap.has(r.id)).sort((a, b) => ((cmap.get(b.id)[0].c.mine ? 1 : 0) - (cmap.get(a.id)[0].c.mine ? 1 : 0)) || (b.importance || 0) - (a.importance || 0) || effD(a) - effD(b)).slice(0, 5);
    ST._cmap = cmap;
    const rest = rows.filter(r => r.importance !== 3), vis = rest.filter(showByRead);
    // 要注目に出した記事は、テーマの段には出さない（重ならない）
    const byTopic = new Map();
    vis.forEach(r => { const k = r.topics[0] || '人事・その他'; if (!byTopic.has(k)) byTopic.set(k, []); byTopic.get(k).push(r); });
    byTopic.forEach(list => list.sort(byPage));
    let order = S.TOPIC_KEYS.filter(k => byTopic.has(k)).sort((a, b) => byTopic.get(b).length - byTopic.get(a).length);
    const useInt = ST.todaySort === 'interest' && ST.rx.state === 'ok';
    if (useInt) {
      const ti = topicInterest(90);
      const sc = k => (ti.get(k) || { per: 0 }).per;
      order = order.slice().sort((a, b) => sc(b) - sc(a));
      byTopic.forEach(list => list.sort((a, b) => rxScore(b.id) - rxScore(a.id)));
      hot.sort((a, b) => rxScore(b.id) - rxScore(a.id));
    }
    const counts = new Map(); rows.forEach(r => r.topics.forEach(k => counts.set(k, (counts.get(k) || 0) + 1)));
    const bullets = dig && Array.isArray(dig.bullets) ? dig.bullets.filter(Boolean) : [];
    const unN = rdOn() ? rows.filter(r => !isRead(r.id)).length : 0;
    const jumpTo = k => byTopic.has(k) ? 'inT' + tcOf(k) : hot.some(r => r.topics.includes(k)) ? 'inHot' : '';
    return '<div class="in-daybar">' +
        '<button type="button" class="in-btn in-btn-ic" data-in="day" data-d="' + esc(ds[i + 1] || '') + '"' + (ds[i + 1] ? '' : ' disabled') + ' aria-label="前の日" title="前の日">‹</button>' +
        dateSelect(ds) +
        '<button type="button" class="in-btn in-btn-ic" data-in="day" data-d="' + esc(ds[i - 1] || '') + '"' + (i > 0 ? '' : ' disabled') + ' aria-label="次の日" title="次の日">›</button>' +
        (ST.rx.state === 'ok' ? '<label class="in-todaysort">並び順 <select class="in-select" data-in="todaysort" aria-label="テーマの並び順"><option value="topic"' + (useInt ? '' : ' selected') + '>記事の多いテーマから</option><option value="interest"' + (useInt ? ' selected' : '') + '>チームの関心が高い順</option></select></label>' : '') +
      '</div>' +
      // ① 今日のひと言
      '<section class="in-digest" aria-label="この日のまとめ"><div class="in-digest-h">' + esc(fmtDay(ST.date)) + 'のまとめ ・ 記事 ' + rows.length + ' 本</div>' +
        (dig ? '<p class="in-digest-head" title="' + esc(dig.headline) + '">' + esc(dig.headline) + '</p>' +
            (bullets.length ? '<ol class="in-digest-list' + (ST.ptAll ? ' is-all' : '') + '">' + bullets.map((b, j) => '<li' + (j >= 2 ? ' class="in-pt-x"' : '') + '><b class="in-pt-n">' + (j + 1) + '</b><span>' + esc(b) + '</span></li>').join('') + '</ol>' +
              (bullets.length > 2 && !ST.ptAll ? '<button type="button" class="in-link in-pt-more" data-in="ptmore">ほか ' + (bullets.length - 2) + ' つ ▾</button>' : '') : '')
             : '<p class="in-digest-none">この日のまとめはまだありません（記事ごとのまとめは下にあります）。</p>') +
        (counts.size ? '<div class="in-mix">' + [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => { const t = jumpTo(k);
          return '<button type="button" class="in-topic in-mix-chip" data-in="jump" data-v="' + t + '"' + (t ? ' title="「' + esc(k) + '」の記事へ"' : ' disabled') + '>' + dotOf(k) + esc(k) + ' <b>' + n + '</b></button>'; }).join('') + '</div>' : '') +
      '</section>' +
      // ①' 自分の案件につながる記事（いちばん先に読むもの）
      (mineArts.length ? '<section class="in-box in-box-pri in-mine" aria-label="あなたの案件に関係しそうな記事"><h2 class="in-box-h">📌 進行中の案件に関係しそうな記事<small>' + mineArts.length + ' 本 ・ 港・お客様が同じ</small></h2><div class="in-rows">' +
          mineArts.map(r => { const k = cmap.get(r.id)[0]; return rowHtml(r, { sub: (k.c.mine ? 'あなたの案件 ' : '') + (k.c.ref ? k.c.ref + ' ' : '') + k.c.name + ' ・ ' + k.why }); }).join('') + '</div></section>' : '') +
      // ② 要注目
      (hot.length ? '<h2 class="in-h2 in-h2-hot" id="inHot">🔥 要注目<small>お客様の輸送にすぐ影響しそうなもの ・ ' + hot.length + ' 本</small></h2>' +
        '<div class="in-hotgrid' + (hot.length === 1 ? ' is-one' : '') + '">' + hot.map(r => cardHtml(r)).join('') + '</div>' : '') +
      // ③ テーマごとの記事（見出しの行に、未読の数・［未読だけ］・［すべて既読にする］）
      (rest.length ? themeHead(unN) : '') +
      (ST.unread && rdOn() && rest.length && !vis.length ? allReadHtml(ds) : '') +
      (order.length ? order.map(k => '<section class="in-tbox" id="inT' + tcOf(k) + '"><h3 class="in-tbox-h">' + dotOf(k) + esc(k) + '<small>' + byTopic.get(k).length + ' 本</small></h3>' +
          '<div class="in-rows">' + byTopic.get(k).map(r => rowHtml(r)).join('') + '</div></section>').join('') : '');
  }

  // ［未読だけ］のボタン（今日のまとめ・記事を探すで共通・選んだ状態は覚える）
  const unreadBtn = () => rdOn() ? '<button type="button" class="in-btn in-unread-btn' + (ST.unread ? ' is-on' : '') + '" data-in="unreadtg" aria-pressed="' + ST.unread + '">' + (ST.unread ? '✓ ' : '') + '未読だけ</button>' : '';
  function themeHead(unN) {
    const on = rdOn();
    return '<div class="in-thead"><h2 class="in-h2">テーマごとの記事</h2>' +
      (on ? (unN ? '<b class="in-unread-n">未読 ' + unN + '<span class="in-ph-x"> 本</span></b>' : '<span class="in-allread">✓ すべて読みました</span>') : '') +
      (on ? '<span class="in-thead-r">' + unreadBtn() +
        (unN ? '<button type="button" class="in-btn in-btn-link in-readall" data-in="readall" data-d="' + esc(ST.date) + '">すべて既読にする</button>' +
          '<details class="in-thead-more"><summary class="in-btn in-btn-ic" aria-label="ほかの操作" title="ほかの操作">⋯</summary><div class="in-thead-menu"><button type="button" class="in-resitem" data-in="readall" data-d="' + esc(ST.date) + '">すべて既読にする</button></div></details>' : '') +
        '</span>' : '') + '</div>';
  }
  // 「未読だけ」でこの日に未読が無いとき：未読の残っている日へ案内
  function allReadHtml(ds) {
    const left = ds.map(d => [d, ST.rows.filter(r => r.pub_date === d && !isRead(r.id)).length]).filter(x => x[1]);
    const near = left.find(x => x[0] < ST.date) || left[0];
    return '<div class="in-empty in-allread-box"><div class="in-empty-ic">✅</div><p class="in-empty-h">この日の記事はすべて読みました。</p>' +
      (near ? '<p class="in-empty-s">ほかに未読の記事があります（' + left.reduce((a, x) => a + x[1], 0) + ' 本）。</p><button type="button" class="in-btn in-btn-pri" data-in="day" data-d="' + esc(near[0]) + '">未読のある日へ：' + esc(shortDay(near[0])) + '（' + near[1] + ' 本）</button> ' : '<p class="in-empty-s">未読の記事はもうありません。</p>') +
      '<button type="button" class="in-btn" data-in="unreadoff">すべての記事を表示</button></div>';
  }

  function viewSearch() {
    const list = ST.rows.filter(matches);
    return '<div class="in-filters">' +
        '<input type="search" class="in-q" data-in="q" placeholder="言葉で探す（例：ベトナム 運賃）" value="' + esc(ST.q) + '" aria-label="言葉で探す">' +
        '<select class="in-select" data-in="period" aria-label="期間">' + [['7', '7 日'], ['30', '30 日'], ['90', '90 日'], ['all', 'すべて（180 日）']].map(([v, l]) => '<option value="' + v + '"' + (ST.period === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
        '<label class="in-check"><input type="checkbox" data-in="imp"' + (ST.imp ? ' checked' : '') + '> 要注目だけ</label>' +
      '</div>' +
      '<div class="in-chips"><button type="button" class="in-chip' + (ST.topic ? '' : ' is-on') + '" data-in="topic" data-v="">すべて</button>' +
        S.TOPICS.map(t => '<button type="button" class="in-chip' + (ST.topic === t.k ? ' is-on' : '') + '" data-in="topic" data-v="' + esc(t.k) + '" title="' + esc(t.hint) + '">' + dotOf(t.k) + esc(t.k) + '</button>').join('') + '</div>' +
      (ST.facet ? '<div class="in-facet">絞り込み中：' + esc((DIMS.find(d => d.k === ST.facet.f) || {}).l || '') + '「' + esc(ST.facet.v) + '」 <button type="button" class="in-btn in-btn-s" data-in="facet-x">✕ 外す</button></div>' : '') +
      '<div class="in-count-row"><p class="in-count">' + list.length + ' 本が見つかりました</p>' + unreadBtn() + '</div>' +
      (list.length ? '<div class="in-rows in-rows-box">' + list.slice(0, ST.shown).map(r => rowHtml(r, { dot: true, hot: true })).join('') + '</div>' + (list.length > ST.shown ? '<button type="button" class="in-btn in-more" data-in="more">さらに表示（残り ' + (list.length - ST.shown) + ' 本）</button>' : '')
                   : '<div class="in-empty"><p class="in-empty-h">条件に合う記事がありません。</p><button type="button" class="in-btn" data-in="clear">条件をクリア</button></div>');
  }

  // 週ごとの件数（直近 8 週・月曜はじまり）
  function weekStart(t) { const d = new Date(t); const w = (d.getDay() + 6) % 7; return new Date(d.getFullYear(), d.getMonth(), d.getDate() - w).getTime(); }
  function trendData(dim) {
    const W = 8, cur = weekStart(Date.now());
    const starts = Array.from({ length: W }, (_, i) => cur - (W - 1 - i) * 7 * DAY);
    const m = new Map();
    ST.rows.forEach(r => {
      const ws = weekStart(dayNum(r.pub_date)); const wi = starts.indexOf(ws); if (wi < 0) return;
      (r[dim] || []).forEach(v => {
        const key = norm(v); if (!key) return;
        let e = m.get(key); if (!e) { e = { name: v, w: new Array(W).fill(0), total: 0 }; m.set(key, e); }
        e.w[wi]++; e.total++;
      });
    });
    const out = [...m.values()].map(e => { const now = e.w[W - 1] + e.w[W - 2], before = e.w[W - 3] + e.w[W - 4]; return { ...e, now, before, diff: now - before }; });
    return { starts, items: out };
  }
  function spark(e, starts, o) {
    o = o || {};
    const max = Math.max(1, ...e.w), H = o.big ? 60 : 28, BW = o.big ? 30 : 10, GAP = o.big ? 8 : 2, Wd = e.w.length * (BW + GAP) - GAP;
    return '<svg class="in-spark' + (o.big ? ' is-big' : '') + '" ' + (o.big ? 'viewBox="0 0 ' + Wd + ' ' + H + '" preserveAspectRatio="none"' : 'width="' + Wd + '" height="' + H + '"') + ' role="img" aria-label="週ごとの件数：' + e.w.join('、') + '">' +
      e.w.map((n, i) => { const h = n ? Math.max(3, Math.round(n / max * (H - 2))) : 2; const d = new Date(starts[i]);
        return '<rect class="' + (n ? 'in-bar' : 'in-bar0') + (i >= e.w.length - 2 ? ' is-now' : '') + '" x="' + (i * (BW + GAP)) + '" y="' + (H - h) + '" width="' + BW + '" height="' + h + '" rx="2"><title>' + (d.getMonth() + 1) + '/' + d.getDate() + 'の週：' + n + '本</title></rect>'; }).join('') + '</svg>';
  }
  function viewTrend() {
    const { starts, items } = trendData(ST.dim);
    const list = items.filter(e => e.total >= (ST.dim === 'topics' ? 1 : 2));
    list.sort(ST.sort === 'up' ? ((a, b) => b.diff - a.diff || b.now - a.now || b.total - a.total) : ((a, b) => b.total - a.total || b.diff - a.diff));
    let rising = items.filter(e => e.diff >= 2 && e.now >= 3).sort((a, b) => b.diff - a.diff || b.now - a.now).slice(0, 3);
    if (!rising.length) rising = items.filter(e => e.diff > 0).sort((a, b) => b.diff - a.diff || b.now - a.now).slice(0, 3);
    const f0 = new Date(starts[0]), dimL = (DIMS.find(d => d.k === ST.dim) || {}).l;
    const nm = e => (ST.dim === 'topics' ? dotOf(e.name) : '') + esc(e.name);
    return '<div class="in-chips">' + DIMS.map(d => '<button type="button" class="in-chip' + (ST.dim === d.k ? ' is-on' : '') + '" data-in="dim" data-v="' + d.k + '">' + d.l + '</button>').join('') +
        '<select class="in-select in-sort" data-in="sort" aria-label="並び順"><option value="up"' + (ST.sort === 'up' ? ' selected' : '') + '>増えている順</option><option value="total"' + (ST.sort === 'total' ? ' selected' : '') + '>記事の多い順</option></select></div>' +
      // ① 増えている話題（上位 3 つを大きく）
      '<h2 class="in-h2">📈 増えている話題<small>直近 2 週と、その前の 2 週の差</small></h2>' +
      (rising.length ? '<div class="in-rising">' + rising.map(e => '<button type="button" class="in-rcard" data-in="facet" data-f="' + ST.dim + '" data-v="' + esc(e.name) + '" title="「' + esc(e.name) + '」の記事を探す">' +
          '<span class="in-rcard-k">増えている' + esc(dimL) + '</span><b class="in-rcard-n">' + nm(e) + '</b>' +
          '<span class="in-rcard-up"><b>+' + e.diff + '</b> 本（直近 2 週）</span>' + spark(e, starts, { big: true }) + '</button>').join('') + '</div>'
        : '<p class="in-note">この 8 週間で、増えている' + esc(dimL) + 'はありません。</p>') +
      // ② 表
      '<h2 class="in-h2">' + esc(dimL) + 'ごと（8 週）<small>' + (f0.getMonth() + 1) + '/' + f0.getDate() + 'の週から・濃い棒＝直近 2 週・行を押すとその記事を探す</small></h2>' +
      (list.length ? '<table class="in-trend"><thead><tr><th scope="col">' + esc(dimL) + '</th><th scope="col">週ごとの本数</th><th scope="col" class="num">8 週の合計</th><th scope="col" class="num">増減</th></tr></thead><tbody>' +
        list.slice(0, 30).map(e => '<tr class="in-trow" data-in="facet" data-f="' + ST.dim + '" data-v="' + esc(e.name) + '"><td><button type="button" class="in-link" data-in="facet" data-f="' + ST.dim + '" data-v="' + esc(e.name) + '">' + nm(e) + '</button></td><td>' + spark(e, starts) + '</td><td class="num">' + e.total + ' 本</td><td class="num ' + (e.diff > 0 ? 'is-up' : e.diff < 0 ? 'is-down' : '') + '">' + (e.before === 0 && e.now > 0 ? '🆕 ' : '') + (e.diff > 0 ? '▲ +' + e.diff : e.diff < 0 ? '▼ ' + e.diff : '±0') + '</td></tr>').join('') + '</tbody></table>' +
        '<p class="in-note">「増減」は直近 2 週と、その前の 2 週の本数の差。週ごとの本数は、棒にマウスを乗せると出ます（パソコン）。</p>'
        : '<div class="in-empty"><p class="in-empty-h">この 8 週間には、比べられるだけの記事がありません。</p></div>');
  }

  // ---------- 💹 運賃チャート（js/industry-rate-chart.js） ----------
  function viewRates() {
    const RCm = window.IndustryRateChart;
    if (!RCm) return '<div class="in-empty"><p class="in-empty-h">運賃チャートを読み込めませんでした。</p></div>';
    return RCm.html({ rows: ST.rows, noMetrics: !!ST.noMetrics, miniList, rowList: arts => '<div class="in-rows">' + arts.map(r => rowHtml(r, { side: '<span class="in-row-d">' + esc(fmtDay(r.pub_date)) + '</span>' })).join('') + '</div>', rerender: render });
  }

  // ---------- チームの関心（フィードバックの集計・人数だけ） ----------
  // テーマごとの関心：直近 days 日の記事について、種類ごとの人数の合計と、記事 1 本あたりの関心（👍＋👀＋💼×2）
  function topicInterest(days) {
    const since = Date.now() - days * DAY - DAY;
    const m = new Map();
    ST.rows.forEach(r => {
      if (dayNum(r.pub_date) < since) return;
      const c = rxCount(r.id);
      r.topics.forEach(k => {
        let e = m.get(k); if (!e) { e = { k, arts: 0, useful: 0, watch: 0, talked: 0, skip: 0, score: 0, per: 0 }; m.set(k, e); }
        e.arts++; RX.forEach(x => { e[x.k] += c[x.k] || 0; }); e.score += rxScore(r.id);
      });
    });
    m.forEach(e => { e.per = e.arts ? e.score / e.arts : 0; });
    return m;
  }
  function interestData(days) {
    const since = Date.now() - days * DAY - DAY;
    const arts = ST.rows.filter(r => dayNum(r.pub_date) >= since);
    const tot = { useful: 0, watch: 0, talked: 0, skip: 0, reacted: 0 };
    arts.forEach(r => { const c = rxCount(r.id); let any = 0; RX.forEach(x => { tot[x.k] += c[x.k] || 0; any += c[x.k] || 0; }); if (any) tot.reacted++; });
    const topics = [...topicInterest(days).values()].filter(e => e.useful + e.watch + e.talked + e.skip > 0)
      .sort((a, b) => b.score - a.score || a.skip - b.skip);
    const dimRank = f => {
      const m = new Map();
      arts.forEach(r => { const sc = rxScore(r.id); if (!sc) return; (r[f] || []).forEach(v => { const k = norm(v); if (!k) return; const e = m.get(k) || { name: v, score: 0, arts: 0 }; e.score += sc; e.arts++; m.set(k, e); }); });
      return [...m.values()].sort((a, b) => b.score - a.score || b.arts - a.arts).slice(0, 10);
    };
    const wk = Date.now() - 8 * DAY;
    const noted = ST.rows.filter(r => dayNum(r.pub_date) >= wk && rxScore(r.id) > 0).sort((a, b) => rxScore(b.id) - rxScore(a.id)).slice(0, 8);
    const byId = new Map(ST.rows.map(r => [r.id, r]));
    const talked = ST.rx.talked.map(t => ({ ...t, r: byId.get(t.a) })).filter(t => t.r && dayNum(t.r.pub_date) >= since).slice(0, 30);
    return { tot, topics, companies: dimRank('companies'), ports: dimRank('ports'), routes: dimRank('routes'), noted, talked, arts: arts.length };
  }
  // 期間の反応の合計（記事の掲載日で数える）
  function rxTotal(from, to) {
    const t = { useful: 0, watch: 0, talked: 0, skip: 0, reacted: 0, arts: 0 };
    ST.rows.forEach(r => { const d = dayNum(r.pub_date); if (d < from || d >= to) return; t.arts++; const c = rxCount(r.id); let any = 0; RX.forEach(x => { t[x.k] += c[x.k] || 0; any += c[x.k] || 0; }); if (any) t.reacted++; });
    t.pos = t.useful + t.watch + t.talked;
    return t;
  }
  const IPR = [['7', '1 週間'], ['30', '1 か月'], ['90', '3 か月'], ['180', '6 か月']];
  function viewInterest() {
    if (ST.rx.state !== 'ok') {
      const m = ST.rx.state === 'missing' ? ['🛠', 'フィードバックの準備がまだです。', forAdmin('管理者が docs/sql/news-reactions.sql を Supabase で実行すると、記事にボタンが付き、ここにチームの関心が出ます。')]
        : ST.rx.state === 'login' ? ['🔒', 'ログインすると使えます。', ''] : ['⚠️', 'フィードバックを読み込めませんでした。', '［↻］でもう一度お試しください。'];
      return '<div class="in-empty"><div class="in-empty-ic">' + m[0] + '</div><p class="in-empty-h">' + esc(m[1]) + '</p><p class="in-empty-s">' + esc(m[2]) + '</p></div>';
    }
    const days = +ST.ipr, D = interestData(days), pl = (IPR.find(x => x[0] === ST.ipr) || IPR[1])[1];
    const end = Date.now() + DAY, since = Date.now() - days * DAY - DAY;
    const now = rxTotal(since, end), prev = rxTotal(since - days * DAY, since);
    const head = '<div class="in-chips in-ipr" role="group" aria-label="期間">' + IPR.map(([v, l]) => '<button type="button" class="in-chip' + (ST.ipr === v ? ' is-on' : '') + '" data-in="ipr" data-v="' + v + '" aria-pressed="' + (ST.ipr === v) + '">' + l + '</button>').join('') +
      '<span class="in-note in-note-inline">記事の掲載日で数えます。だれが押したかは出さず、人数だけを数えます。</span></div>';
    const diff = (a, b, unit) => { const d = a - b; return d > 0 ? '▲ +' + d + unit + '（前の ' + pl + 'から）' : d < 0 ? '▼ ' + d + unit + '（前の ' + pl + 'から）' : '前の ' + pl + 'と同じ'; };
    const top = D.topics[0];
    const tiles = '<div class="in-tiles">' +
      '<div class="in-tile"><span class="in-tile-l">チームの反応</span><span class="in-tile-n">' + now.pos + '<small> 件</small></span><span class="in-tile-s">反応があった記事 ' + D.tot.reacted + ' / ' + D.arts + ' 本 ・ 前の ' + pl + ' ' + prev.pos + ' 件' + (now.skip ? ' ・ 👎 ' + now.skip : '') + '</span></div>' +
      '<div class="in-tile is-talk"><span class="in-tile-l">お客様に話した</span><span class="in-tile-n">' + now.talked + '<small> 件</small></span><span class="in-tile-s ' + (now.talked > prev.talked ? 'is-up' : '') + '">' + diff(now.talked, prev.talked, '') + '</span></div>' +
      '<div class="in-tile"><span class="in-tile-l">いちばん関心の高いテーマ</span>' + (top ? '<span class="in-tile-t">' + dotOf(top.k) + esc(top.k) + '</span><span class="in-tile-s">反応 ' + (top.useful + top.watch + top.talked) + ' 件</span>' : '<span class="in-tile-t">—</span>') + '</div>' +
    '</div>';
    if (!D.tot.reacted) return head + tiles + '<div class="in-empty"><div class="in-empty-ic">🙌</div><p class="in-empty-h">この期間には、まだフィードバックがありません。</p><p class="in-empty-s">記事を開いて、下の 👍 役に立った・👀 気になる・💼 お客様に話した・👎 関係ない を押すと、チームの関心がここに貯まっていきます。</p></div>';
    const topArts = ST.rows.filter(r => dayNum(r.pub_date) >= since && rxScore(r.id) > 0).sort((a, b) => rxScore(b.id) - rxScore(a.id)).slice(0, 5);
    const maxPos = Math.max(1, ...D.topics.map(e => e.useful + e.watch + e.talked));
    const legend = '<div class="in-legend" aria-hidden="true">' + RX.filter(x => x.pos).map(x => '<span><i class="in-sw in-sw-' + x.k + '"></i>' + esc(x.l) + '</span>').join('') + '</div>';
    const bars = D.topics.map(e => {
      const pos = e.useful + e.watch + e.talked;
      const seg = RX.filter(x => x.pos && e[x.k]).map(x => '<span class="in-seg in-sw-' + x.k + '" style="width:' + (e[x.k] / maxPos * 100).toFixed(2) + '%" title="' + esc(e.k) + '・' + x.icon + ' ' + esc(x.l) + '：' + e[x.k] + '人"></span>').join('');
      return '<button type="button" class="in-ibrow" data-in="facet" data-f="topics" data-v="' + esc(e.k) + '" title="記事 ' + e.arts + ' 本・1 本あたりの関心 ' + e.per.toFixed(1) + '（👍＋👀＋💼×2）・押すとこのテーマの記事を探す">' +
        '<span class="in-ibrow-k">' + dotOf(e.k) + esc(e.k) + '</span>' +
        '<span class="in-ibar" role="img" aria-label="👍' + e.useful + '・👀' + e.watch + '・💼' + e.talked + '">' + seg + '</span>' +
        '<b class="in-ibrow-n">' + pos + '</b><span class="in-skipn">' + (e.skip ? '👎 ' + e.skip : '') + '</span></button>';
    }).join('');
    const rank = (title, f, list) => list.length ? '<div class="in-rank"><h3 class="in-sub">' + title + '</h3><ol>' + list.map(e => '<li><button type="button" class="in-link" data-in="facet" data-f="' + f + '" data-v="' + esc(e.name) + '">' + esc(e.name) + '</button><span>関心 ' + e.score + '</span></li>').join('') + '</ol></div>' : '';
    return head + tiles +
      (topArts.length ? '<section class="in-box"><h2 class="in-box-h">❤️ チームがいちばん反応した記事<small>' + pl + '</small></h2><div class="in-rows">' + topArts.map(r => rowHtml(r, { sub: (r.topics[0] || '') + ' ・ ' + shortDay(r.pub_date), side: rxCounts(r, { talked: true }) })).join('') + '</div></section>' : '') +
      '<section class="in-box"><div class="in-box-hrow"><h2 class="in-box-h">テーマごとの反応</h2>' + legend + '</div><div class="in-ibars">' + bars + '</div>' +
        '<p class="in-note">右の数字は 👍＋👀＋💼 の人数。行にマウスを乗せると「記事 1 本あたりの関心」が出ます（記事が多いだけのテーマと、本当に関心が高いテーマを見分けられます）。</p></section>' +
      '<section class="in-box"><h2 class="in-box-h">💼 お客様に話した記録<small>' + D.talked.length + ' 件</small></h2>' +
        (D.talked.length ? '<ul class="in-talked">' + D.talked.map(t => '<li><span class="in-talked-d">' + esc(fmtDay(String(t.at || '').slice(0, 10))) + '</span><span class="in-talked-b"><span class="in-talked-n">' + (t.note ? esc(t.note) : '<span class="in-rx-none">メモなし</span>') + '</span><button type="button" class="in-link" data-in="open" data-id="' + esc(t.a) + '">「' + esc(t.r.title) + '」</button></span></li>').join('') + '</ul>' +
          '<p class="in-note">だれが話したかは出さず、メモだけをチームで共有しています。</p>'
          : '<p class="in-note">まだありません。記事を開いて 💼 お客様に話した を押すと、どのお客様に・どう話したかのメモを残せます（名前は出さずにチームで共有）。</p>') + '</section>' +
      '<div class="in-ranks">' + rank('🏢 関心の高い会社', 'companies', D.companies) + rank('⚓ 関心の高い港', 'ports', D.ports) + rank('🛳 関心の高い航路', 'routes', D.routes) + '</div>';
  }

  // ---------- つながり（マスター・進行中の案件） ----------
  function canon(field, v) { try { return typeof window.nameCanon === 'function' ? window.nameCanon(field, v) : v; } catch (e) { return v; } }
  function masterSet(field) {
    const out = new Map();
    const ms = typeof window.statsGetMasters === 'function' ? (window.statsGetMasters() || []) : [];
    ms.filter(m => m.field === field).forEach(m => out.set(norm(m.value), m.value));
    return out;
  }
  const ACTIVE = s => !['受注', '失注', '辞退', '保留'].includes(String(s || ''));
  // つながり：直近 N 日の記事と、マスター（お客様・サブコン・港）・進行中の案件。「なぜつながったか」の理由つき
  function linkData(daysArg) {
    const days = +(daysArg || ST.lpr || 30);
    const since = Date.now() - days * DAY;
    const recent = ST.rows.filter(r => dayNum(r.pub_date) >= since);
    const rows = typeof window.cloudGetAllRows === 'function' ? (window.cloudGetAllRows() || []) : [];
    const active = rows.filter(r => ACTIVE(r.status));
    const custOpen = new Set(active.map(r => r.customer ? norm(canon('customer', r.customer)) : '').filter(Boolean));
    const groups = [];
    const byMaster = (key, field, tagField, label, icon, why) => {
      const ms = masterSet(field); const hit = new Map();
      if (ms.size) recent.forEach(r => (r[tagField] || []).forEach(v => {
        const name = ms.get(norm(canon(field, v))) || ms.get(norm(v)); if (!name) return;
        if (!hit.has(name)) hit.set(name, []); if (!hit.get(name).includes(r)) hit.get(name).push(r);
      }));
      const items = [...hit.entries()].map(([name, arts]) => ({ name, arts: arts.sort((a, b) => b.pub_date.localeCompare(a.pub_date)), why: why(name) }))
        .sort((a, b) => b.arts.length - a.arts.length);
      groups.push({ key, label, icon, items });
    };
    byMaster('customer', 'customer', 'companies', 'お客様', '🏢', n => custOpen.has(norm(canon('customer', n))) ? '進行中の案件があるお客様' : '記事に社名が出た');
    byMaster('sv', 'sv', 'companies', 'サブコン', '🤝', () => '記事に社名が出た');
    byMaster('port', 'port', 'ports', '港', '⚓', () => '記事に港が出た');
    // 進行中の案件の港・お客様（同じ港／お客様の社名が出た）
    const cases = casesFor(recent, active);
    cases.sort((a, b) => b.hits.length - a.hits.length);
    // 強調の箱：案件に関係しそうな記事（記事ごとに 1 つ・新しい順・5 本まで）
    const seen = new Set(), picks = [];
    cases.forEach(c => c.hits.forEach(h => { if (!seen.has(h.a.id)) { seen.add(h.a.id); picks.push({ a: h.a, why: h.why, c }); } }));
    picks.sort((x, y) => (y.a.importance || 0) - (x.a.importance || 0) || y.a.pub_date.localeCompare(x.a.pub_date));
    return { groups, cases: cases.slice(0, 30), picks: picks.slice(0, 5), days, hasMasters: !!(typeof window.statsGetMasters === 'function' && (window.statsGetMasters() || []).length) };
  }
  function miniList(arts) {
    return '<ul class="in-mini">' + arts.slice(0, 4).map(r => '<li><button type="button" class="in-link" data-in="open" data-id="' + esc(r.id) + '">' + esc(r.title) + '</button><span>' + esc(fmtDay(r.pub_date)) + '</span></li>').join('') + (arts.length > 4 ? '<li class="in-mini-more">ほか ' + (arts.length - 4) + ' 本</li>' : '') + '</ul>';
  }
  // 進行中の案件と記事のつながり（同じ港／お客様の社名が出た）。mine＝自分が作った・更新した案件
  function casesFor(arts, active) {
    if (!active) { const all = typeof window.cloudGetAllRows === 'function' ? (window.cloudGetAllRows() || []) : []; active = all.filter(r => ACTIVE(r.status)); }
    const me = String((typeof window.cloudCurrentUser === 'function' && (window.cloudCurrentUser() || {}).email) || '').toLowerCase();
    const isMine = r => !!me && [r.created_by, r.owner_email].concat((Array.isArray(r.editors) ? r.editors : []).map(e => e && e.email)).some(x => String(x || '').toLowerCase() === me);
    const cases = [];
    active.slice(0, 300).forEach(r => {
      const ports = String((r.pol || '') + ',' + (r.pod || '')).split(/[,、]/).map(s => s.trim()).filter(Boolean);
      const pk = p => S.portName ? S.portName(p) : p;
      const keys = new Set(ports.map(p => norm(canon('port', pk(p)))).concat(ports.map(p => norm(pk(p)))));
      const cust = r.customer ? norm(canon('customer', r.customer)) : '';
      const hits = [];
      arts.forEach(a => {
        const p = a.ports.find(x => keys.has(norm(canon('port', x))) || keys.has(norm(x)));
        if (p) { hits.push({ a, why: '港「' + p + '」が同じ' }); return; }
        const c = cust && a.companies.find(x => norm(canon('customer', x)) === cust);
        if (c) hits.push({ a, why: 'お客様「' + c + '」が記事に出た' });
      });
      if (hits.length) cases.push({ name: r.name || r.ref || '（案件名なし）', ref: r.ref || '', id: r.id, route: ports.join(' → '), customer: r.customer || '', mine: isMine(r), hits: hits.sort((x, y) => y.a.pub_date.localeCompare(x.a.pub_date)) });
    });
    return cases;
  }
  // 記事ごとに、つながる進行中の案件（自分の案件が先）
  function caseMapFor(arts) {
    const m = new Map();
    casesFor(arts).forEach(c => c.hits.forEach(h => { if (!m.has(h.a.id)) m.set(h.a.id, []); m.get(h.a.id).push({ c, why: h.why }); }));
    m.forEach(l => l.sort((x, y) => (y.c.mine - x.c.mine)));
    return m;
  }
  // 記事に出てくる日付（実施日・締め切りなど）のうち、今日以降でいちばん近いもの（60 日先まで）
  function effDate(r) {
    // 全角の数字（１２月１５日）も読めるよう半角にそろえる
    let txt = [r.title, r.summary, (r.points || []).join(' '), r.sales_angle].join(' ');
    try { txt = txt.normalize('NFKC'); } catch (_) {}
    const base = dayNum(r.pub_date), now = new Date(); now.setHours(0, 0, 0, 0);
    const py = new Date(base).getFullYear();
    let best = null;
    const re = /(?:(\d{4})年)?(\d{1,2})月(?:(\d{1,2})日|(上旬|中旬|下旬|から|以降|末))/g; let m;
    while ((m = re.exec(txt))) {
      const mo = +m[2]; if (mo < 1 || mo > 12) continue;
      // 「1月1日に開業した」のように済んだ出来事の日付は飛ばす（来年の日付と取り違えないように）
      if (/^.{0,10}?(した|しました|だった|済み|済ん|された|開いた)/.test(txt.slice(re.lastIndex, re.lastIndex + 14))) continue;
      const d = m[3] ? +m[3] : m[4] === '中旬' ? 11 : m[4] === '下旬' ? 21 : m[4] === '末' ? 28 : 1; if (d < 1 || d > 31) continue;
      let y = m[1] ? +m[1] : py; let t = new Date(y, mo - 1, d).getTime();
      if (!m[1] && t < base - 30 * DAY) { y++; t = new Date(y, mo - 1, d).getTime(); }
      if (new Date(t).getMonth() !== mo - 1) continue;   // 「11月31日」「2月30日」のような無い日付は使わない（以前は翌月の日になった）
      const days = Math.round((t - now.getTime()) / DAY);
      if (days < 0 || days > 60) continue;
      if (!best || days < best.days) best = { t, days };
    }
    if (best) { const dt = new Date(best.t); best.label = (dt.getMonth() + 1) + '/' + dt.getDate(); }
    return best;
  }
  function caseBadge(r) {
    const l = ST._cmap && ST._cmap.get(r.id); if (!l || !l.length) return '';
    return '<span class="in-casebadge" title="' + esc(l.map(k => (k.c.ref ? k.c.ref + ' ' : '') + k.c.name + '：' + k.why).join('\n')) + '">📋 ' + (l[0].c.mine ? 'あなたの案件' : '案件') + ' ' + l.length + '</span>';
  }
  function effBadge(r) {
    const e = effDate(r); if (!e) return '';
    return '<span class="in-eff' + (e.days <= 14 ? ' is-near' : '') + '" title="記事に出てくる日付（実施日・締め切りなど）のうち、いちばん近いもの">📅 ' + esc(e.label) + (e.days === 0 ? '（今日）' : '（あと ' + e.days + ' 日）') + '</span>';
  }
  function viewLink() {
    const L = linkData();
    const tabs = L.groups.map(g => ({ k: g.key, l: g.label, n: g.items.length, icon: g.icon })).concat([{ k: 'case', l: '進行中の案件', n: L.cases.length, icon: '📋' }]);
    if (!ST.ltab || !tabs.some(t => t.k === ST.ltab && t.n)) ST.ltab = (tabs.find(t => t.n) || tabs[0]).k;
    const cur = tabs.find(t => t.k === ST.ltab);
    const lrow = (key, icon, name, latest, why, n, arts, sub) => {
      const open = ST.lopen === key;
      return '<div class="in-lrow' + (open ? ' is-open' : '') + '"><button type="button" class="in-lrow-h" data-in="lopen" data-v="' + esc(key) + '" aria-expanded="' + open + '">' +
        '<span class="in-lrow-ic" aria-hidden="true">' + icon + '</span>' +
        '<span class="in-lrow-m"><b class="in-lrow-n">' + esc(name) + '</b>' + (sub ? '<span class="in-lrow-s">' + esc(sub) + '</span>' : '') +
          '<span class="in-lrow-s">最新：' + esc(latest.title) + '（' + esc(shortDay(latest.pub_date)) + '）</span>' + (why ? '<span class="in-why">' + esc(why) + '</span>' : '') + '</span>' +
        '<span class="in-lrow-c"><b>' + n + '</b> 本</span><span class="in-row-go" aria-hidden="true">' + (open ? '▾' : '›') + '</span></button>' +
        (open ? '<div class="in-rows in-lrow-arts">' + arts.slice(0, 8).map(a => rowHtml(a.a || a, { sub: a.why || null })).join('') + '</div>' : '') + '</div>';
    };
    let list = '';
    if (cur.k === 'case') list = L.cases.map(c => lrow('case:' + c.id, '📋', c.name, c.hits[0].a, c.hits[0].why, c.hits.length, c.hits, [c.customer, c.route].filter(Boolean).join(' ・ '))).join('');
    else { const g = L.groups.find(x => x.key === cur.k); list = g.items.slice(0, 40).map(it => lrow(g.key + ':' + it.name, g.icon, it.name, it.arts[0], it.why, it.arts.length, it.arts)).join(''); }
    // ⚡ 案件ごとにまとめる（見出し＝番号・案件名・お客様・区間、その下に記事。同じ案件が何行も続かないように）
    const pc = L.cases.slice(0, 3);
    return (pc.length ? '<section class="in-box in-box-pri"><h2 class="in-box-h">⚡ 進行中の案件に関係しそうな記事<small>' + pc.length + ' 件の案件</small></h2>' +
        pc.map(c => '<div class="in-pcase"><div class="in-pcase-h"><b>' + esc((c.ref ? c.ref + ' ' : '') + c.name) + '</b>' +
            '<span>' + esc([c.customer, c.route].filter(Boolean).join(' ・ ')) + '</span>' +
            '<button type="button" class="in-link in-pcase-open" data-in="case" data-v="' + esc(c.id) + '">見積を開く ›</button></div>' +
          '<div class="in-rows">' + c.hits.slice(0, 3).map(h => rowHtml(h.a, { sub: h.why })).join('') + '</div>' +
          (c.hits.length > 3 ? '<button type="button" class="in-link in-pcase-more" data-in="lmore" data-v="case:' + esc(c.id) + '">ほか ' + (c.hits.length - 3) + ' 本 ›</button>' : '') + '</div>').join('') + '</section>' : '') +
      '<div class="in-chips in-ltabs">' + tabs.map(t => '<button type="button" class="in-chip' + (t.k === ST.ltab ? ' is-on' : '') + '" data-in="ltab" data-v="' + t.k + '"' + (t.n ? '' : ' disabled') + '>' + esc(t.l) + ' <b>' + t.n + '</b></button>').join('') +
        '<select class="in-select in-sort" data-in="lpr" aria-label="期間">' + [['30', '直近 30 日'], ['90', '直近 90 日'], ['180', '直近 180 日']].map(([v, l]) => '<option value="' + v + '"' + (String(L.days) === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></div>' +
      (cur.n ? '<section class="in-box"><h2 class="in-box-h">' + esc(cur.l) + 'ごと<small>記事が多い順 ・ 押すと関係する記事の一覧</small></h2>' + list + '</section>'
        : '<div class="in-empty"><p class="in-empty-h">直近 ' + L.days + ' 日の記事に、マスター・進行中の案件とつながるものはありませんでした。</p><p class="in-empty-s">' + (L.hasMasters ? 'お客様・サブコン・港をマスターに登録すると、つながりが見つかりやすくなります（港は日本語の別名「釜山」なども登録すると確実です）。' : 'マスターがまだ読み込まれていません。「マスター管理」を一度開くか、ログインしてください。') + '</p></div>') +
      '<p class="in-note">名前は別名・表記ゆれをマスターの名前にそろえて照合します。進行中の案件＝受注・失注・辞退・保留を除いた案件です。</p>';
  }

  // ---------- 質問する ----------
  const EXAMPLES = ['最近の東南アジア航路の動きは？', '運賃・サーチャージの値上げの話は出ている？', '港の混雑で注意することは？', '今週、お客様に話せる話題を 3 つ'];
  // トークン（AI が読んだ・書いた量）と料金の目安
  const fmtN = n => Math.round(+n || 0).toLocaleString('ja-JP');
  function fmtUsd(v) { if (v == null || !isFinite(+v)) return ''; v = +v; return '$' + (v < 0.01 ? v.toFixed(4) : v < 1 ? v.toFixed(3) : v.toFixed(2)); }
  const fmtYen = v => (ST.usdJpy && v != null && isFinite(+v)) ? '（約 ¥' + fmtN(Math.max(1, +v * ST.usdJpy)) + '）' : '';
  function usageHtml(u) {
    if (!u) return '';
    const inn = (u.input || 0) + (u.cacheRead || 0) + (u.cacheWrite || 0);
    return '<div class="in-usage" title="AI が読んだ量（記事・質問）と書いた量（答え）。料金は Anthropic の公開価格から計算した目安です。">🔢 ' + fmtN(u.total) + ' トークン（読む ' + fmtN(inn) + '・書く ' + fmtN(u.output) + '）' +
      (u.usd != null ? ' · 約 ' + fmtUsd(u.usd) + fmtYen(u.usd) : '') + '</div>';
  }
  function ensureUsdJpy() {
    if (ST.usdJpy) return Promise.resolve();
    const q = window._fxRates && +window._fxRates.USD; if (q > 0) { ST.usdJpy = q; return Promise.resolve(); }
    if (!window.SharedFX || !window.SharedFX.getRate) return Promise.resolve();
    return window.SharedFX.getRate('USD', 'JPY').then(v => { if (+v > 0) ST.usdJpy = +v; }).catch(() => { });
  }
  // 似た質問を探す（2 文字のかたまりの重なり・チームの質問から・新しい順に 3 つまで）
  function grams(t) { t = norm(t).replace(/[?？。、,.!！「」『』（）()・\s]/g, ''); const g = new Set(); for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2)); return g; }
  function similarQs(q, n) {
    const a = grams(q); if (a.size < 3) return [];
    return ST.team.rows.map(r => { const b = grams(r.question); let hit = 0; a.forEach(x => { if (b.has(x)) hit++; }); return { r, sc: hit / Math.max(1, Math.min(a.size, b.size)) }; })
      .filter(x => x.sc >= 0.6).sort((p, q2) => q2.sc - p.sc).slice(0, n || 3).map(x => x.r);
  }
  // 同じ質問（似た質問よりも厳しく・重なり 0.8 以上）。REUSE_DAYS 日以内に聞かれたものだけ＝それより前は「久しぶり」として新しく聞く
  const REUSE_DAYS = 30, SAME_SC = 0.8;
  function sameQ(q) {
    const a = grams(q); if (a.size < 3) return null;
    let best = null;
    ST.team.rows.forEach(r => {
      if (Date.now() - new Date(r.created_at).getTime() > REUSE_DAYS * DAY) return;
      const b = grams(r.question); let hit = 0; a.forEach(x => { if (b.has(x)) hit++; });
      const sc = hit / Math.max(1, Math.max(a.size, b.size));
      if (sc >= SAME_SC && (!best || sc > best.sc || (sc === best.sc && r.created_at > best.r.created_at))) best = { r, sc };
    });
    return best ? best.r : null;
  }
  const OLD_DAYS = 90;
  const isOld = r => Date.now() - new Date(r.created_at).getTime() > OLD_DAYS * DAY;
  const fmtAt = s2 => { const d = new Date(s2); return isNaN(d) ? '' : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const nameOf = e => (typeof window.cloudNameFor === 'function' ? window.cloudNameFor(e) : '') || String(e || '').split('@')[0] || '—';
  const myEmail = () => String((Data.user() || {}).email || '').toLowerCase();
  const isAdmin = () => window._myRole === 'admin';
  function hintHtml() {
    const h = ST.ask.hint; if (!h || !h.length) return '';
    return '<div class="in-qhint" id="inQHint">💡 似た質問がチームにあります：' + h.map(r => '<button type="button" class="in-chip" data-in="tq" data-id="' + esc(r.id) + '">' + esc(r.question.slice(0, 40)) + '（' + esc(fmtAt(r.created_at).split(' ')[0]) + '）</button>').join('') + '</div>';
  }
  function viewAsk() {
    const T = ST.team, n = T.state === 'ok' ? T.rows.length : 0;
    const tabs = '<div class="in-asktabs in-chips" role="tablist"><button type="button" role="tab" class="in-chip' + (ST.ask.tab === 'chat' ? ' is-on' : '') + '" aria-selected="' + (ST.ask.tab === 'chat') + '" data-in="asktab" data-v="chat">✏️ 新しく聞く</button>' +
      '<button type="button" role="tab" class="in-chip' + (ST.ask.tab === 'team' ? ' is-on' : '') + '" aria-selected="' + (ST.ask.tab === 'team') + '" data-in="asktab" data-v="team">📚 チームの質問' + (n ? ' ' + n : '') + '</button>' +
      (ST.ask.tab === 'team' && T.state === 'ok' && !T.open ? '<input type="search" class="in-q in-tqq" data-in="tqq" value="' + esc(T.q) + '" placeholder="🔍 質問・聞いた人で探す" aria-label="チームの質問を探す">' : '') + '</div>';
    return tabs + (ST.ask.tab === 'team' ? viewTeam() : viewChat());
  }
  const costText = usd => usd == null ? '' : (ST.usdJpy ? '約 ¥' + fmtN(Math.max(1, +usd * ST.usdJpy)) : '約 ' + fmtUsd(usd));
  // 右の欄：チームの最近の質問 3 つと「すべて N ›」だけ（件数と費用は一覧の下へ）
  function teamSide() {
    const T = ST.team;
    const body = T.state !== 'ok' ? '<p class="in-note">' + (T.state === 'missing' ? 'チームの質問を残す準備がまだです。' : T.state === 'login' ? 'ログインすると見られます。' : '読み込んでいます…') + '</p>'
      : T.rows.length ? '<ul class="in-tside-l">' + T.rows.slice(0, 3).map(r => '<li><button type="button" data-in="tq" data-id="' + esc(r.id) + '"><b>' + esc(r.question) + '</b><span>' + esc(nameOf(r.asked_by)) + ' · ' + esc(fmtAt(r.created_at)) + (isOld(r) ? ' · <i class="in-tq-old">古い答え</i>' : '') + '</span></button></li>').join('') + '</ul>'
      : '<p class="in-note">まだありません。聞いた質問と答えがここに残り、チームのみんなが見られます。</p>';
    return '<aside class="in-tside" aria-label="チームの質問"><div class="in-tside-h"><b>📚 チームの質問</b>' + (T.rows.length ? '<button type="button" class="in-link" data-in="tqall">すべて ' + T.rows.length + ' ›</button>' : '') + '</div>' + body + '</aside>';
  }
  const askedAlready = f => ST.ask.history.some(m => m.role === 'user' && m.text === f);
  function viewChat() {
    const st = ST.status;
    const note = !st ? '' : st.ready ? '' : '<div class="in-warn">' + esc(st.message || 'AI への質問はまだ使えない設定です（管理者の設定がまだです）。いまは、関係しそうな記事を探して出します。') + '</div>';
    const h = ST.ask.history;
    return note + '<div class="in-askwrap"><section class="in-chatbox"><div class="in-chat" id="inChat">' +
        (h.length ? h.map((m, i) => m.role === 'user' ? '<div class="in-msg is-me" data-mi="' + i + '"><div class="in-bubble">' + esc(m.text) + '</div></div>'
                    : m.stopped ? '<div class="in-msg is-stopped" data-mi="' + i + '"><span class="in-bot" aria-hidden="true">🤖</span><div class="in-msg-b"><div class="in-bubble">やめました<small>AI の処理は途中で止められないため、答えがあとで「📚 チームの質問」に残ることがあります。</small></div><button type="button" class="in-btn in-btn-s" data-in="askagain" data-v="' + esc(m.q) + '"' + (ST.ask.busy ? ' disabled' : '') + '>もう一度聞く</button></div></div>'
                    : '<div class="in-msg" data-mi="' + i + '"><span class="in-bot" aria-hidden="true">🤖</span><div class="in-msg-b">' + (m.dup ? dupHtml(m.dup) : answerHtml(m)) + '</div></div>').join('')
                  : '<div class="in-chat-intro"><p>集めた業界紙の記事をもとに答えます（記事に書いていないことは「分からない」と答えます）。答えは「📚 チームの質問」に残り、チームのみんなが見られます。</p><div class="in-chips">' + EXAMPLES.map(e => '<button type="button" class="in-chip in-chip-q" data-in="ex" data-v="' + esc(e) + '"' + (ST.ask.busy ? ' disabled' : '') + '>' + esc(e) + '</button>').join('') + '</div></div>') +
        (ST.ask.busy ? '<div class="in-msg is-busy" role="status" aria-live="polite"><span class="in-bot" aria-hidden="true">🤖</span><div class="in-msg-b"><div class="in-bubble">' +
            '<div class="in-busy-h"><b>答えを作っています</b><span class="in-busy-t" id="inBusyT">' + esc(busyText()) + '</span></div>' +
            '<div class="in-busy-steps" id="inBusyS">' + busySteps() + '</div>' +
            '<div class="in-busy-n" id="inBusyN">' + esc(busyNote()) + '</div></div>' +
          '<button type="button" class="in-btn in-btn-s in-busy-stop" data-in="askstop">■ やめる</button></div></div>' : '') +
      '</div>' + '<div id="inQHintBox">' + hintHtml() + '</div>' +
      (window.NQL ? window.NQL.preHtml() : '') +
      '<form class="in-askbar" data-in="askform"><textarea class="in-askq" id="inAskQ" rows="1" maxlength="600" placeholder="' + (ST.ask.busy ? '答えが出たら、次の質問を書けます' : '記事について質問する（Enter で送る・Shift+Enter で改行）') + '" aria-label="質問"' + (ST.ask.busy ? ' disabled' : '') + '></textarea><button type="submit" class="in-btn in-btn-pri"' + (ST.ask.busy ? ' disabled' : '') + '>送る</button></form>' +
      '<p class="in-asknote">送るのは質問の文と記事の id だけ。お客様の名前などは書かないでください。答えはまちがえることがあるので、大事な判断の前は元の記事で確かめてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a>' + (h.length ? ' <button type="button" class="in-link" data-in="askclear">最初から</button>' : '') + '</p>' +
      '</section>' + teamSide() + '</div>';
  }
  // 答えの 1 文目（読み込み済みの答えだけ。一覧では答えの本文を読まない＝通信量のため）
  const firstSentence = t => { const m = String(t || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().match(/^.*?[。．！？!?](?=\s|$|[^。．])/); return m ? m[0] : String(t || '').slice(0, 60); };
  function viewTeam() {
    const T = ST.team;
    if (T.state === 'login') return '<div class="in-empty"><p class="in-empty-h">ログインすると、チームの質問を見られます。</p></div>';
    if (T.state === 'missing') return '<div class="in-empty"><p class="in-empty-h">チームの質問を残す準備がまだです。</p><p class="in-empty-s">' + esc(forAdmin('管理者が docs/sql/news-questions.sql を Supabase で実行し、質問の機能（news-ask）を入れ直すと使えます。')) + '</p></div>';
    if (T.state === 'error') return '<div class="in-empty"><p class="in-empty-h">チームの質問を読み込めませんでした。</p><button type="button" class="in-btn" data-in="treload">もう一度</button></div>';
    if (T.state !== 'ok') return '<div class="in-empty"><p class="in-empty-h">読み込んでいます…</p></div>';
    const cur = T.open && T.rows.find(r => r.id === T.open);
    if (cur) return teamOpenHtml(cur);
    const mo = T.usage && T.usage.month;
    const words = String(T.q || '').split(/[\s　]+/).map(norm).filter(Boolean);
    const list = T.rows.filter(r => !words.length || words.every(w => norm(r.question).includes(w) || norm(nameOf(r.asked_by)).includes(w)));
    const items = list.map(r => {
      const a = T.answers.get(r.id), nsrc = (r.sources || []).length, mine = r.asked_by === myEmail();
      const s1 = a && a.answer ? firstSentence(a.answer) : '';
      const sub = [s1 ? esc(s1) : '', nsrc ? '根拠 ' + nsrc + ' 本' : '根拠の記事なし', isOld(r) ? '<span class="in-tq-old">古い答え</span>' : ''].filter(Boolean).join('<i class="in-sep" aria-hidden="true">・</i>');
      return '<li class="in-tq"><button type="button" class="in-tq-head" data-in="tq" data-id="' + esc(r.id) + '">' +
        '<span class="in-tq-m"><span class="in-tq-q">' + esc(r.question) + '</span><span class="in-tq-s">' + sub + '</span></span>' +
        '<span class="in-tq-meta">' + esc(mine ? '自分' : nameOf(r.asked_by)) + ' · ' + esc(fmtAt(r.created_at)) + '</span>' +
        '<span class="in-row-go" aria-hidden="true">›</span></button></li>';
    }).join('');
    const sum = mo ? '<div class="in-tsum">今月 ' + fmtN(mo.n) + ' 件' + (mo.usd != null ? ' ・ 約 ' + fmtUsd(mo.usd) + fmtYen(mo.usd) : '') + '（費用は開いた中に）</div>' : '';
    return (T.rows.length ? (list.length ? '<section class="in-tqbox"><div class="in-tqbox-h"><b>チームの質問</b><small>新しい順 ・ 押すと答えと根拠の記事</small></div><ul class="in-tqs">' + items + '</ul></section>' : '<div class="in-empty"><p class="in-empty-h">見つかりませんでした。</p></div>')
        : '<div class="in-empty"><p class="in-empty-h">まだチームの質問はありません。</p><p class="in-empty-s">「✏️ 新しく聞く」で聞いた質問と答えがここに残ります。</p></div>') + sum;
  }
  // 開いた質問：一覧の代わりに 1 つの箱（全部左寄せ）
  function teamOpenHtml(r) {
    const a = ST.team.answers.get(r.id), mine = r.asked_by === myEmail();
    const byId = new Map(ST.rows.map(x => [x.id, x]));
    const srcs = (r.sources || []).map(id => byId.get(id)).filter(Boolean);
    const inn = (+r.input_tokens || 0) + (+r.cache_read || 0) + (+r.cache_write || 0), out = +r.output_tokens || 0;
    const d = new Date(r.created_at);
    return '<section class="in-tqopen">' +
      '<button type="button" class="in-link in-tq-back" data-in="tqback">‹ チームの質問にもどる</button>' +
      '<div class="in-tqo-meta"><span>' + esc(mine ? '自分' : nameOf(r.asked_by)) + ' · ' + esc(fmtAt(r.created_at)) + ' に聞いた質問</span>' +
        '<button type="button" class="in-btn" data-in="reask" data-v="' + esc(r.question) + '">✏️ この質問を続ける</button></div>' +
      (isOld(r) ? '<div class="in-tqo-old"><span class="in-tq-old">古い答え</span>' + OLD_DAYS + ' 日より前の答えです。最新の記事で状況が変わっているかもしれません。<button type="button" class="in-btn in-btn-s" data-in="reask" data-v="' + esc(r.question) + '">いまの記事で聞き直す</button></div>' : '') +
      '<div class="in-msg is-q"><div class="in-bubble">' + esc(r.question) + '</div></div>' +
      '<div class="in-msg"><span class="in-bot" aria-hidden="true">🤖</span><div class="in-msg-b"><div class="in-bubble">' +
        (a ? '<div class="in-ans">' + esc(a.answer || '').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>') + '</div>' : '<div class="in-ans">読み込んでいます…</div>') +
        (srcs.length ? '<div class="in-srcs"><b class="in-srcs-h">根拠にした記事 ' + srcs.length + ' 本</b>' + srcCards(srcs) + '</div>' : '') +
      '</div>' + (window.NQL ? window.NQL.blockHtml(r.id, srcs) : '') + '</div></div>' +
      '<div class="in-tqo-foot"><span>🔢 ' + fmtN(inn + out) + ' トークン（読む ' + fmtN(inn) + '・書く ' + fmtN(out) + '）' + (r.cost_usd != null ? ' ・ 約 ' + fmtUsd(r.cost_usd) + fmtYen(r.cost_usd) : '') + ' ・ 答えは ' + (isNaN(d) ? '' : (d.getMonth() + 1) + '/' + d.getDate()) + ' 時点の記事から</span>' +
        (mine || isAdmin() ? '<button type="button" class="in-link in-tq-del" data-in="tqdel" data-id="' + esc(r.id) + '">削除</button>' : '') + '</div>' +
    '</section>';
  }
  function srcCards(arts) {
    return '<div class="in-srccards">' + arts.map(r => '<button type="button" class="in-srccard" data-in="open" data-id="' + esc(r.id) + '"><span aria-hidden="true">📰</span><b>' + esc(r.title) + '</b><span>' + esc(fmtDay(r.pub_date)) + '</span></button>').join('') + '</div>';
  }
  function dupHtml(r) {
    const a = ST.team.answers.get(r.id);
    return '<div class="in-dup"><div class="in-dup-h">📚 同じ質問を ' + esc(fmtAt(r.created_at)) + ' に ' + esc(nameOf(r.asked_by)) + ' さんが聞いています。チームの答えを出します（AI には聞いていません）。</div>' +
      '<div class="in-dup-q">「' + esc(r.question) + '」</div>' +
      (a ? '<div class="in-ans">' + esc(a.answer || '').replace(/\n/g, '<br>') + '</div>' : '<div class="in-ans">読み込んでいます…</div>') +
      '<div class="in-chips"><button type="button" class="in-btn" data-in="tq" data-id="' + esc(r.id) + '">📚 チームの質問で開く</button>' +
      '<button type="button" class="in-btn" data-in="asknew">それでも新しく聞く</button></div>' +
      '<p class="in-note">' + REUSE_DAYS + ' 日より前の同じ質問は、新しい記事で答え直すため、ふつうに AI に聞きます。</p></div>';
  }
  function answerHtml(m) {
    const byId = new Map(ST.rows.map(r => [r.id, r]));
    const srcs = (m.sources || []).map(id => byId.get(id)).filter(Boolean);
    const rel = (m.related || []).filter(r => !srcs.includes(r));
    const bubble = (m.text ? '<div class="in-ans">' + esc(m.text).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>') + '</div>' : '') +
      (srcs.length ? '<div class="in-srcs"><b class="in-srcs-h">根拠にした記事</b>' + srcCards(srcs) + '</div>' : '') +
      (rel.length ? (m.text ? '<details class="in-srcs in-rel"><summary>ほかに関係しそうな記事 ' + rel.length + ' 本</summary>' + miniList(rel) + '</details>'
                            : '<div class="in-srcs"><b class="in-srcs-h">関係しそうな記事</b>' + srcCards(rel.slice(0, 6)) + '</div>') : '');
    return (bubble ? '<div class="in-bubble">' + bubble + '</div>' : '') +
      ((m.followups || []).length ? '<div class="in-chips in-fu">' + m.followups.map(f => { const done = askedAlready(f);
          return '<button type="button" class="in-chip in-chip-q' + (done ? ' is-asked' : '') + '" data-in="' + (done ? 'exgo' : 'ex') + '" data-v="' + esc(f) + '"' + (done ? ' title="もう聞いた質問です。押すと、その答えの所へ動きます"' : ST.ask.busy ? ' disabled title="いまの質問の答えを待っています"' : '') + '>' + (done ? '✓ ' : '') + esc(f) + '</button>'; }).join('') + '</div>' +
        (ST.ask.busy || m.followups.some(askedAlready) ? '<p class="in-fu-note">✓＝もう聞いた質問' + (ST.ask.busy ? ' ・ 答えが出るまで、ほかの候補は押せません' : '') + '</p>' : '') : '') +
      (m.qid && window.NQL ? window.NQL.blockHtml(m.qid, srcs) : '') +
      (m.usage ? usageHtml(m.usage) + (m.saved ? '<div class="in-saved">📚 チームの質問に残しました</div>' : '<div class="in-saved is-ng">⚠ チームの質問に残せませんでした' + (m.saveError ? '（' + esc(m.saveError) + '）' : '') + '</div>') : '');
  }
  async function ensureStatus() {
    if (ST.status && Date.now() - (ST.status.at || 0) < 60000) return;
    const r = await Data.post({ action: 'status' });
    ST.status = r.ok ? { ready: !!r.ready, at: Date.now(), message: r.ready ? '' : 'AI への質問はまだ使えない設定です（管理者の設定がまだです）。いまは、関係しそうな記事を探して出します。' } : { ready: false, at: Date.now(), message: r.message };
  }
  // 考えている間の表示：経過の秒数と、長いときのひと言（画面全体は描き直さない）
  let _busyT = null;
  function busyStart() {
    ST.ask.busy = true; ST.ask.busyAt = Date.now(); ST.ask.busyN = null; render(); scrollChat();
    clearInterval(_busyT);
    _busyT = setInterval(busyTick, 1000);
  }
  function busyTick() {
    const e = $('inBusyT'); if (e) e.textContent = busyText();
    const st = $('inBusyS'); if (st) { const h = busySteps(); if (st.innerHTML !== h) st.innerHTML = h; }
    const n = $('inBusyN'); if (n) n.textContent = busyNote();
  }
  function busyEnd() { ST.ask.busy = false; clearInterval(_busyT); _busyT = null; }
  const busySec = () => Math.floor((Date.now() - (ST.ask.busyAt || Date.now())) / 1000);
  function busyText() { const sec = busySec(); return sec < 1 ? '' : sec + ' 秒'; }
  function busyNote() { return busySec() >= 20 ? '長い答えは 30〜60 秒ほどかかります。このままお待ちください ・ この画面を離れても、答えはチームの質問に残ります' : 'ふつう 10〜20 秒 ・ この画面を離れても、答えはチームの質問に残ります'; }
  // 段階：①記事を探す（AI に送る前にアプリが選んだ本数＝本物）②記事を読む ③答えを書く（AI の返事は一度に来るので、②③は時間で進める）
  const BUSY_WRITE_SEC = 8;
  function busySteps() {
    const n = ST.ask.busyN, found = n != null;
    const sendAt = ST.ask.sentAt || 0, writing = found && sendAt && (Date.now() - sendAt) / 1000 >= BUSY_WRITE_SEC;
    const st = (t, s2) => '<span class="in-bs is-' + s2 + '">' + (s2 === 'done' ? '✓ ' : s2 === 'now' ? '● ' : '') + t + '</span>';
    return [st('記事を探す' + (found ? '（' + n + ' 本）' : ''), found ? 'done' : 'now'), st('記事を読む', !found ? 'todo' : writing ? 'done' : 'now'), st('答えを書く', writing ? 'now' : 'todo')].join('<i class="in-bs-sep" aria-hidden="true">›</i>');
  }
  // 会話の最後（考えている所・答え）が見えるように、会話の中と画面の両方を動かす
  function scrollChat() {
    const c = $('inChat'); if (!c) return;
    c.scrollTop = c.scrollHeight;
    const last = c.lastElementChild;
    // 画面の下の固定ボタン（見積もりに戻る・？）に隠れないよう、真ん中へ
    if (last) try { last.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { last.scrollIntoView(false); }
  }
  // ［■ やめる］：答えを待つのをやめる（送った AI の処理はサーバーで続くので、費用はかかり、答えがチームの質問に残ることがある）
  function askStop() {
    if (!ST.ask.busy) return;
    const h = ST.ask.history, q = (h.filter(m => m.role === 'user').slice(-1)[0] || {}).text || '';
    ST.ask.tok = (ST.ask.tok || 0) + 1;
    if (ST.ask.ctl) { try { ST.ask.ctl.abort(); } catch (e) { } ST.ask.ctl = null; }
    busyEnd(); h.push({ role: 'assistant', stopped: true, q });
    render(); scrollChat();
    const t = $('inAskQ'); if (t) t.focus();
  }
  // もう聞いた候補を押したとき：新しく聞かずに、その答えの所へ動かす
  function goAsked(f) {
    const h = ST.ask.history, i = h.findIndex(m => m.role === 'user' && m.text === f);
    const el = i >= 0 && (document.querySelector('#inChat [data-mi="' + (i + 1) + '"]') || document.querySelector('#inChat [data-mi="' + i + '"]'));
    if (el) try { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { el.scrollIntoView(); }
  }
  async function ask(q, opt) {
    q = String(q || '').trim(); if (!q || ST.ask.busy) return;
    const hist = ST.ask.history;
    const first = !hist.length;
    const prevQ = (hist.filter(m => m.role === 'user').slice(-1)[0] || {}).text || '';
    // 押したらすぐ：質問を会話に出し、「考えています」を見える所へ（何も起きないように見えない）
    hist.push({ role: 'user', text: q });
    ST.ask.hint = null;
    const tok = ST.ask.tok = (ST.ask.tok || 0) + 1, live = () => ST.ask.tok === tok && ST.ask.busy;
    ST.ask.sentAt = 0;
    busyStart();
    // 会話の最初の質問で、30 日以内にチームで同じ質問があれば、AI に聞かずにその答えへ案内する
    if (!(opt && opt.force) && first) {
      if (ST.team.state !== 'ok') await Data.teamLoad(false);
      if (!live()) return;
      const d = sameQ(q);
      if (d) {
        hist.push({ role: 'assistant', dup: d });
        busyEnd(); render(); scrollChat();
        await Data.teamAnswer(d.id); if (ST.view === 'ask') render();
        return;
      }
    }
    const related = pickForQuestion(q + ' ' + prevQ, 10);
    ST.ask.busyN = related.length; busyTick();
    await ensureStatus();
    if (!live()) return;
    let reply;
    if (!related.length) reply = { role: 'assistant', text: '関係しそうな記事が見つかりませんでした。言葉を変えて（会社名・港・航路・テーマなど）聞いてみてください。', related: [] };
    else if (!ST.status.ready) reply = { role: 'assistant', text: '', related };
    else {
      ST.ask.sentAt = Date.now(); busyTick();
      const ctl = ST.ask.ctl = (typeof AbortController === 'function') ? new AbortController() : null;
      const r = await Data.post({ action: 'ask', question: q, ids: related.map(x => x.id), history: hist.slice(0, -1).filter(m => !m.stopped && !(m.role === 'user' && hist[hist.indexOf(m) + 1] && hist[hist.indexOf(m) + 1].stopped)).slice(-6).map(m => ({ role: m.role, text: m.text || '' })) }, ctl ? ctl.signal : undefined);
      if (ST.ask.ctl === ctl) ST.ask.ctl = null;
      if (!live()) return;
      reply = r.ok ? { role: 'assistant', text: r.answer, sources: r.sources || [], followups: r.followups || [], related, usage: r.usage || null, saved: !!r.saved, saveError: r.saveError || '', qid: r.qid || '' } : { role: 'assistant', text: '⚠️ ' + (r.message || '答えを受け取れませんでした'), related };
    }
    hist.push(reply);
    busyEnd(); ST.ask.hint = null;
    if (reply.saved && reply.qid && window.NQL) window.NQL.applyPre(reply.qid);
    if (reply.saved) { ST.team.loadedAt = 0; Data.teamLoad(true).then(() => { if (ST.view === 'ask') render(); }); }
    render();
    // 答えの頭が見えるように（長い答えでも、最初から読める）
    const c = $('inChat');
    if (c) { const ms = c.querySelectorAll('.in-msg'); const m = ms[ms.length - 1]; if (m) { c.scrollTop += m.getBoundingClientRect().top - c.getBoundingClientRect().top - 12; try { m.scrollIntoView({ block: 'nearest' }); } catch (e) { } } }
    const t = $('inAskQ'); if (t) t.focus();
  }

  // ---------- 記事の詳細の「関連」：この記事につながるマスター（国・港・お客様・サブコン）と案件 ----------
  //   照合は名前を代表名にそろえて（nameCanon）。読むだけ（保存しない）。案件は失注・辞退を除き、つながりの強い順
  const CASE_OFF = s => ['失注', '辞退'].includes(String(s || ''));
  function portCountry(name) {
    try { const d = typeof window.mdGet === 'function' && window.mdGet('port', name); const c = d && d.details && d.details.country; if (c) return String(c).toUpperCase(); } catch (e) { }
    return typeof window.guessPortCountry === 'function' ? window.guessPortCountry(name) : null;
  }
  function relData(r) {
    const pk = p => S.portName ? S.portName(p) : p;
    const pick = (field, vals) => {
      const ms = masterSet(field), out = [], seen = new Set();
      vals.forEach(v => { const n = ms.get(norm(canon(field, v))) || ms.get(norm(v)); if (n && !seen.has(n)) { seen.add(n); out.push(n); } });
      return out;
    };
    const cust = pick('customer', r.companies), sv = pick('sv', r.companies), ports = pick('port', r.ports);
    const portsOff = r.ports.filter(p => !ports.some(n => norm(canon('port', n)) === norm(canon('port', p))));
    // 国：地域の札（国名）と、記事の港の国
    const cc = new Set();
    (r.regions || []).forEach(x => { const c = typeof window.findCountry === 'function' && window.findCountry(x); if (c) cc.add(c.code); });
    r.ports.forEach(p => { const c = portCountry(p); if (c) cc.add(c); });
    const countries = [...cc];
    // 案件とのつながりの判定に使う国。日本は除く（ほとんどの案件・記事に出てくるので、つながりの理由にならない）
    const caseCountries = countries.filter(x => x !== 'JP');
    // 案件：お客様（3）・サブコン（2）・港（2）・国（1）で点数をつける
    const rows = typeof window.cloudGetAllRows === 'function' ? (window.cloudGetAllRows() || []) : [];
    const custK = new Set(cust.map(n => norm(canon('customer', n)))), svK = new Set(sv.map(n => norm(canon('sv', n))));
    const portK = new Set(r.ports.map(p => norm(canon('port', p))).concat(r.ports.map(p => norm(p))));
    const cases = [];
    rows.forEach(c => {
      if (CASE_OFF(c.status)) return;
      const why = []; let sc = 0;
      if (c.customer && custK.has(norm(canon('customer', c.customer)))) { why.push('お客様「' + c.customer + '」'); sc += 3; }
      const cp = String((c.pol || '') + ',' + (c.pod || '')).split(/[,、]/).map(x => x.trim()).filter(Boolean);
      const hp = cp.filter(p => portK.has(norm(canon('port', pk(p)))) || portK.has(norm(pk(p))));
      if (hp.length) { why.push('港「' + [...new Set(hp.map(pk))].join('・') + '」'); sc += 2; }
      if (svK.size && c.data && typeof window.quoteExtractSubcons === 'function') {
        try { const hs = window.quoteExtractSubcons(c.data).map(o => o.name).filter(n => svK.has(norm(canon('sv', n)))); if (hs.length) { why.push('サブコン「' + [...new Set(hs)].join('・') + '」'); sc += 2; } } catch (e) { }
      }
      if (!hp.length && caseCountries.length) {
        const hc = [...new Set(cp.map(p => portCountry(pk(p))).filter(x => x && caseCountries.includes(x)))];
        if (hc.length) { why.push('国「' + hc.map(x => typeof window.countryLabel === 'function' ? window.countryLabel(x) : x).join('・') + '」'); sc += 1; }
      }
      if (sc) cases.push({ c, why, sc, act: ACTIVE(c.status) });
    });
    cases.sort((a, b) => b.sc - a.sc || (b.act - a.act) || String(b.c.updated_at || '').localeCompare(String(a.c.updated_at || '')));
    return { cust, sv, ports, portsOff, countries, cases, hasMasters: !!(typeof window.statsGetMasters === 'function' && (window.statsGetMasters() || []).length), hasCases: rows.length > 0 };
  }
  // この記事を根拠にしたチームの質問（news_questions の sources に記事の id があるもの・新しい順）
  function relTq(r) { return ST.team.state === 'ok' ? ST.team.rows.filter(q => (q.sources || []).includes(r.id)) : []; }
  function relTqHtml(r) {
    const T = ST.team, list = relTq(r), MAXQ = 5, open = ST.relTqAll === r.id;
    const ask = '<button type="button" class="in-btn in-btn-s" data-in="askabout" data-id="' + esc(r.id) + '">💬 この記事について質問する</button>';
    let body;
    if (T.state === 'ok') {
      body = list.length ? '<ul class="in-rel-tq">' + (open ? list : list.slice(0, MAXQ)).map(q => '<li><button type="button" class="in-rel-tqb" data-in="reltq" data-id="' + esc(q.id) + '"><b>' + esc(q.question) + '</b><span>' + esc(nameOf(q.asked_by)) + ' · ' + esc(fmtAt(q.created_at)) + (isOld(q) ? ' · <i class="in-tq-old">古い答え</i>' : '') + '</span></button></li>').join('') + '</ul>' +
          (list.length > MAXQ ? '<button type="button" class="in-link" data-in="reltqall" data-v="' + esc(r.id) + '">' + (open ? '閉じる' : 'ほか ' + (list.length - MAXQ) + ' 件を見る') + '</button>' : '')
        : '<p class="in-note">この記事をもとにしたチームの質問は、まだありません。</p>';
    } else if (T.state === 'login') body = '<p class="in-note">チームの質問は、ログインすると出ます。</p>';
    else if (T.state === 'missing' || T.state === 'error') body = '';
    else body = '<p class="in-note">チームの質問を読み込んでいます…</p>';
    return '<h3 class="in-sub">💬 この記事をもとにしたチームの質問<small>' + (T.state === 'ok' ? list.length + ' 件' : '') + '</small></h3>' + body + '<div class="in-rel-ask">' + ask + '</div>';
  }
  // 引き出しの中身だけ描き直す（スクロールの位置は保つ）
  function refreshDrawer(id) {
    const m = $('inModal'); if (!m || (id && m.dataset.id !== id)) return;
    const bd = m.querySelector('.in-drawer-body'), y = bd ? bd.scrollTop : 0, ae = document.activeElement && m.contains(document.activeElement) ? document.activeElement.dataset.in : '';
    openArticle(m.dataset.id, { keep: true });
    const nb = document.querySelector('#inModal .in-drawer-body'); if (nb) nb.scrollTop = y;
    if (ae) { const f = document.querySelector('#inModal [data-in="' + ae + '"]'); if (f) f.focus({ preventScroll: true }); }
  }
  function relHtml(r) {
    const R = relData(r);
    const mchip = (field, icon, name) => '<button type="button" class="in-rel-chip" data-in="master" data-f="' + field + '" data-v="' + esc(name) + '" title="マスターの詳細を開く">' + icon + ' ' + esc(name) + '</button>';
    const line = (label, inner) => inner ? '<div class="in-rel-line"><span class="in-rel-l">' + label + '</span><span class="in-rel-v">' + inner + '</span></div>' : '';
    const countries = R.countries.map(x => {
      return '<span class="in-rel-chip is-plain" title="国（港のマスターの国・記事の地域から）">🌐 ' + esc(typeof window.countryLabel === 'function' ? window.countryLabel(x) : x) + '</span>';
    }).join('');
    const masters = line('国', countries) +
      line('港', R.ports.map(n => mchip('port', '⚓', n)).join('') + R.portsOff.map(n => '<span class="in-rel-chip is-off" title="港のマスターに未登録">⚓ ' + esc(n) + '</span>').join('')) +
      line('お客様', R.cust.map(n => mchip('customer', '🏢', n)).join('')) +
      line('サブコン', R.sv.map(n => mchip('sv', '🤝', n)).join(''));
    const MAXC = 6, open = ST.relAll === r.id, doneOpen = ST.relDone === r.id;
    // 進行中の案件だけを並べ、終わった案件（受注・失注・辞退・保留）は「終わった案件 N 件 ▸」に畳む
    const act = R.cases.filter(k => k.act), done = R.cases.filter(k => !k.act);
    const caseBtn = k => {
      const c = k.c;
      return '<button type="button" class="in-rel-case" data-in="case" data-v="' + esc(c.id) + '"><span class="in-rel-case-t">' + esc((c.ref ? c.ref + ' ' : '') + (c.name || '（案件名なし）')) + '</span>' +
        '<span class="in-rel-case-s">' + (c.status ? '<b class="in-rel-st' + (k.act ? '' : ' is-done') + '">' + esc(c.status) + '</b>' : '') + esc([c.customer, [c.pol, c.pod].filter(Boolean).join(' → ')].filter(Boolean).join(' ・ ')) + '</span>' +
        '<span class="in-why">' + esc(k.why.join('・')) + 'が同じ</span></button>';
    };
    const list = (open ? act : act.slice(0, MAXC)).map(caseBtn).join('');
    const more = act.length > MAXC ? '<button type="button" class="in-link" data-in="relall" data-v="' + esc(r.id) + '">' + (open ? '閉じる' : 'ほか ' + (act.length - MAXC) + ' 件を見る') + '</button>' : '';
    const doneBox = done.length ? '<button type="button" class="in-link in-rel-donebtn" data-in="reldone" data-v="' + esc(r.id) + '" aria-expanded="' + doneOpen + '">終わった案件 ' + done.length + ' 件 ' + (doneOpen ? '▾' : '▸') + '</button>' +
      (doneOpen ? '<div class="in-rel-cases is-done">' + done.slice(0, 20).map(caseBtn).join('') + '</div>' : '') : '';
    const casesBox = R.cases.length ? (act.length ? '<div class="in-rel-cases">' + list + '</div>' + more : '<p class="in-note">進行中の案件はありません。</p>') + doneBox
      : '<p class="in-note">' + (R.hasCases ? 'この記事につながる案件はありません。' : '案件は、見積の一覧を読み込むと出ます（ログインが必要です）。') + '</p>';
    return '<section class="in-rel" aria-label="この記事の関連">' + relTqHtml(r) +
      '<h3 class="in-sub">🔗 関連する進行中の案件<small>' + R.cases.filter(k => k.act).length + ' 件</small></h3>' + casesBox +
      '<h3 class="in-sub">📚 関連するマスター</h3>' + (masters || '<p class="in-note">' + (R.hasMasters ? 'マスターに登録された名前は出ていません。' : 'マスターはログインすると出ます。') + '</p>') +
      '</section>';
  }

  // ---------- 記事の中身（右の引き出し・開いたまま別の行を押すと中身が入れ替わる） ----------
  function drawerHtml(r) {
    // 用語集にある言葉は点線の下線つきのボタンに（同じ言葉は 1 つの記事で最初の 1 か所だけ）
    const seen = new Set(), gl = t => window.Glossary ? window.Glossary.linkify(t, seen) : esc(t);
    const url = safeUrl(r.url), drv = safeUrl(r.drive_url);
    const tags = DIMS.filter(d => d.k !== 'topics' && r[d.k].length).map(d => chipList(r, d.k)).join('');
    return '<div class="in-drawer-top"><div class="in-card-top">' + r.topics.map(k => topicChip(k)).join('') + '<span class="in-meta">' + esc(fmtDay(r.pub_date)) + (r.edition ? ' ' + esc(r.edition) : '') + (r.section ? ' · ' + esc(r.section) : '') + '</span>' + (r.importance === 3 ? '<span class="in-hot">🔥 要注目</span>' : '') + '</div>' +
        '<button type="button" class="in-x" data-in="close" aria-label="閉じる" title="閉じる（Esc）">✕</button></div>' +
      '<div class="in-drawer-body">' + readBand(r) +
        '<h2 id="inModalH" class="in-modal-h">' + esc(r.title) + '</h2>' +
        ((url || drv) ? '<div class="in-links">' + (url ? '<a class="in-btn" href="' + esc(url) + '" target="_blank" rel="noopener">📄 記事を開く</a>' : '') + (drv ? '<a class="in-btn" href="' + esc(drv) + '" target="_blank" rel="noopener">元の PDF</a>' : '') + '</div>' : '') +
        '<ul class="in-sum">' + sumLines(r).map(l => '<li>' + gl(l) + '</li>').join('') + '</ul>' +
        (r.sales_angle ? '<div class="in-sales"><b>💼 営業では</b><span>' + gl(r.sales_angle) + '</span></div>' : '') +
        (r.points.length > 1 ? '<h3 class="in-sub">要点</h3><ul class="in-points">' + r.points.map(p => '<li>' + gl(p) + '</li>').join('') + '</ul>'
          : r.points.length ? '<p class="in-point1">' + gl(r.points[0]) + '</p>' : '') +
        (tags ? '<div class="in-tags">' + tags + '</div>' : '') +
        relHtml(r) +
        (window.Glossary ? '<p class="in-gl-hint">📖 分からない言葉は、<b>文字を選ぶ</b>と用語集に登録できます。<button type="button" class="in-link" data-in="gladd">＋ 用語を足す</button></p>' : '') +
        '<p class="in-note">要約・分類は Claude が記事から作ったものです。大事な判断の前は、元の記事で確かめてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></p>' +
      '</div>' +
      '<div class="in-modal-rx">' + rxBox(r) + '</div>';
  }
  function rxBox(r) { return rxBar(r) + viewLine(r.id);
  }
  function markCur() {
    document.querySelectorAll('#inRoot [data-id].is-cur').forEach(e => e.classList.remove('is-cur'));
    if (ST.openId) document.querySelectorAll('#inRoot .in-row[data-id="' + CSS.escape(ST.openId) + '"], #inRoot .in-card[data-id="' + CSS.escape(ST.openId) + '"]').forEach(e => e.classList.add('is-cur'));
  }
  // スマホ（〜600px）は下から出るシート：下へ引くと閉じる・後ろの一覧の位置はそのまま・戻る操作でも閉じる
  const isPhone = () => window.matchMedia && window.matchMedia('(max-width: 600px)').matches;
  const SHEET = { y: 0, locked: false, pushed: false, skipPop: false };
  function lockPage() {
    if (SHEET.locked) return;
    SHEET.y = window.scrollY || window.pageYOffset || 0; SHEET.locked = true;
    // 戻る操作で、ブラウザが勝手にスクロール位置を戻さないように（位置はこちらで戻す）
    try { if (SHEET.sr == null) { SHEET.sr = history.scrollRestoration; history.scrollRestoration = 'manual'; } } catch (e) { }
    const b = document.body.style; b.position = 'fixed'; b.top = (-SHEET.y) + 'px'; b.left = '0'; b.right = '0'; b.width = '100%';
  }
  function unlockPage() {
    if (!SHEET.locked) return;
    const b = document.body.style; b.position = ''; b.top = ''; b.left = ''; b.right = ''; b.width = '';
    SHEET.locked = false; window.scrollTo(0, SHEET.y);
    const y = SHEET.y; requestAnimationFrame(() => { if (!SHEET.locked && Math.abs((window.scrollY || 0) - y) > 1) window.scrollTo(0, y); });
    try { if (SHEET.sr != null) { history.scrollRestoration = SHEET.sr; SHEET.sr = null; } } catch (e) { }
  }
  // 下へ引いて閉じる（上の取っ手・見出しはいつでも、本文はいちばん上までスクロールしているときだけ）
  function wireSwipe(dr) {
    let y0 = 0, dy = 0, t0 = 0, drag = false, can = false;
    dr.addEventListener('touchstart', e => {
      if (!dr.classList.contains('is-sheet') || e.touches.length !== 1) { can = false; return; }
      const body = dr.querySelector('.in-drawer-body');
      const onTop = e.target.closest('.in-sheet-grab, .in-drawer-top');
      const inBody = body && body.contains(e.target);
      can = !!onTop || (inBody && body.scrollTop <= 0) || (!inBody && !e.target.closest('.in-modal-rx'));
      if (e.target.closest('input, textarea, select')) can = false;
      y0 = e.touches[0].clientY; dy = 0; t0 = Date.now(); drag = false;
    }, { passive: true });
    dr.addEventListener('touchmove', e => {
      if (!can) return;
      const d = e.touches[0].clientY - y0;
      if (!drag && d > 6) { drag = true; dr.classList.add('is-drag'); }
      if (!drag) { if (d < -4) can = false; return; }
      dy = Math.max(0, d); dr.style.transform = 'translateY(' + dy + 'px)';
      const bg = $('inSheetBg'); if (bg) bg.style.opacity = String(Math.max(0, 1 - dy / 400));
      e.preventDefault();
    }, { passive: false });
    const end = () => {
      if (!drag) return; drag = false; dr.classList.remove('is-drag');
      const fast = dy > 40 && (dy / Math.max(1, Date.now() - t0)) > 0.6;
      if (dy > Math.min(140, dr.offsetHeight * 0.25) || fast) closeArticle();
      else { dr.style.transform = ''; const bg = $('inSheetBg'); if (bg) bg.style.opacity = ''; }
    };
    dr.addEventListener('touchend', end); dr.addEventListener('touchcancel', end);
  }
  function openArticle(id, opt) {
    const r = ST.rows.find(x => x.id === id); if (!r) return;
    const keep = !!(opt && opt.keep);
    let dr = $('inModal'); const first = !dr;
    const phone = isPhone();
    if (!dr) {
      dr = document.createElement('aside');
      dr.className = 'in-drawer'; dr.id = 'inModal';
      dr.setAttribute('role', 'dialog'); dr.setAttribute('aria-labelledby', 'inModalH');
      document.body.appendChild(dr);
      dr.addEventListener('submit', e => { if (e.target.matches('[data-in="noteform"]')) { e.preventDefault(); submitNote(e.target); } });
      dr.addEventListener('click', e => { if (e.target.closest('[data-in="close"]')) closeArticle(); else onClick(e); });
      wireSwipe(dr);
      if (phone) {
        dr.classList.add('is-sheet'); dr.setAttribute('aria-modal', 'true');
        const bg = document.createElement('div'); bg.id = 'inSheetBg'; bg.className = 'in-sheet-bg';
        bg.addEventListener('click', () => closeArticle());
        document.body.insertBefore(bg, dr);
        lockPage();
        try { history.pushState(Object.assign({}, history.state || {}, { inSheet: 1 }), ''); SHEET.pushed = true; } catch (e) { SHEET.pushed = false; }
      }
    }
    if (ST.rx.noteFor && ST.rx.noteFor !== id) ST.rx.noteFor = '';
    if (($('inModal') || {}).dataset && $('inModal').dataset.id !== id) ST.rd.undone.clear();
    ST.returnId = ST.returnId || id;
    dr.dataset.id = r.id; dr.innerHTML = (dr.classList.contains('is-sheet') ? '<div class="in-sheet-grab" aria-hidden="true"><span></span></div>' : '') + drawerHtml(r); dr.scrollTop = 0;
    dr.style.transform = '';
    const body = dr.querySelector('.in-drawer-body'); if (body) body.scrollTop = 0;
    ST.openId = r.id; markCur();
    document.body.classList.add('in-drawer-open');
    if (keep) return;
    readOnOpen(r.id);
    // チームの質問・用語集は、読み込めたら引き出しを描き直す
    if (ST.team.state !== 'ok' && ST.team.state !== 'missing') Data.teamLoad(false).then(() => refreshDrawer(id));
    if (window.Glossary) { const before = window.Glossary.terms().length; window.Glossary.load(false).then(() => { if (window.Glossary.terms().length !== before) refreshDrawer(id); }); }
    if (first) { const x = dr.querySelector('.in-x'); if (x) x.focus({ preventScroll: true }); }
  }
  // 記事を開いたら既読にして閲覧数を数える（一覧の印・数を描き直す）
  function readOnOpen(id) {
    if (!rdOn()) return;
    if (ST.unread && !isRead(id)) ST.rd.keep.add(id);
    const p = Data.markRead([id], true); refreshRead(id);
    p.then(res => { if (!res.ok) refreshRead(id); });
  }
  function refreshRead(id) {
    render();
    const m = $('inModal'), r = ST.rows.find(x => x.id === id);
    if (m && r && m.dataset.id === id) {
      const body = m.querySelector('.in-drawer-body'), old = m.querySelector('.in-readband');
      const t = document.createElement('div'); t.innerHTML = readBand(r); const nb = t.firstElementChild;
      if (old) { if (nb) old.replaceWith(nb); else old.remove(); } else if (nb && body) body.insertBefore(nb, body.firstChild);
      const vl = m.querySelector('.in-viewline'); if (vl) { t.innerHTML = viewLine(id); if (t.firstElementChild) vl.replaceWith(t.firstElementChild); }
    }
  }
  async function readAll(d) {
    const ids = ST.rows.filter(r => r.pub_date === d && !isRead(r.id)).map(r => r.id);
    ST.rd.keep.clear();
    if (!ids.length) { render(); return; }
    const p = Data.markRead(ids, false); render();
    const res = await p;
    if (!res.ok) { render(); if (typeof window.quoteShowToast === 'function') window.quoteShowToast('既読にできませんでした。もう一度お試しください', 'error'); }
  }
  async function unread1(id) {
    ST.rd.undone.add(id); ST.rd.keep.add(id);
    const p = Data.markUnread(id); refreshRead(id);
    const res = await p;
    if (!res.ok) { ST.rd.undone.delete(id); refreshRead(id); if (typeof window.quoteShowToast === 'function') window.quoteShowToast('未読に戻せませんでした', 'error'); }
  }
  // 「未読に戻しました」の［↩ 取り消す］＝もう一度既読にする（閲覧数は増やさない）
  async function reread1(id) {
    ST.rd.undone.delete(id);
    const p = Data.markRead([id], false); refreshRead(id);
    const res = await p;
    if (!res.ok) { ST.rd.undone.add(id); refreshRead(id); }
  }
  function closeArticle(opt) {
    const m = $('inModal'); if (!m) return;
    const sheet = m.classList.contains('is-sheet'), back = ST.returnId;
    const done = () => {
      m.remove(); const bg = $('inSheetBg'); if (bg) bg.remove();
      ST.openId = ''; ST.returnId = ''; ST.rd.undone.clear(); markCur(); document.body.classList.remove('in-drawer-open');
      if (sheet) unlockPage();
      // 押した記事にカーソルを戻す（位置は動かさない）
      const row = back && document.querySelector('#inRoot [data-in="open"][data-id="' + CSS.escape(back) + '"]');
      if (row) try { row.focus({ preventScroll: true }); } catch (e) { }
    };
    if (sheet && SHEET.pushed && !(opt && opt.fromPop)) { SHEET.pushed = false; SHEET.skipPop = true; try { history.back(); } catch (e) { SHEET.skipPop = false; } }
    else if (sheet) SHEET.pushed = false;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (sheet && !reduce && !(opt && opt.now)) {
      m.classList.add('is-closing'); m.style.transform = 'translateY(100%)';
      const bg = $('inSheetBg'); if (bg) bg.style.opacity = '0';
      setTimeout(done, 200);
    } else done();
  }
  window.addEventListener('popstate', () => {
    if (SHEET.skipPop) { SHEET.skipPop = false; if (!SHEET.locked) window.scrollTo(0, SHEET.y); return; }
    if ($('inModal') && $('inModal').classList.contains('is-sheet')) closeArticle({ fromPop: true });
  });

  // ---------- 画面全体 ----------
  function tabsHtml(ok) {
    const res = RESEARCH.find(v => v.k === ST.view);
    const ds = ok && ST.view === 'today' ? dates() : [];
    return '<nav class="in-tabs" aria-label="見方">' +
        DAILY.map(v => '<button type="button" class="in-tab' + (ST.view === v.k ? ' is-on' : '') + '" aria-current="' + (ST.view === v.k ? 'page' : 'false') + '" data-in="view" data-v="' + v.k + '"><span class="in-tab-l">' + v.l + '</span><span class="in-tab-s">' + v.s + '</span></button>').join('') +
        '<span class="in-tabs-sep" aria-hidden="true"></span>' +
        '<div class="in-resw"><button type="button" class="in-tab in-tab-res' + (res ? ' is-on' : '') + '" data-in="resmenu" aria-haspopup="true" aria-expanded="' + !!ST.resOpen + '">' + (res ? '調べる<span class="in-tab-rl">：' + esc(res.n) + '</span>' : '調べる') + ' ▾</button>' +
          (ST.resOpen ? '<div class="in-resmenu" role="menu">' + RESEARCH.map(v => '<button type="button" role="menuitem" class="in-resitem' + (ST.view === v.k ? ' is-on' : '') + '" data-in="view" data-v="' + v.k + '">' + v.l + '</button>').join('') + '</div>' : '') + '</div>' +
        (ds.length ? dateSelect(ds, 'in-tabs-date', true) : '') +
      '</nav>' +
      (res ? '<div class="in-chips in-reschips" role="group" aria-label="調べる">' + RESEARCH.map(v => '<button type="button" class="in-chip in-rchip' + (ST.view === v.k ? ' is-on' : '') + '" data-in="view" data-v="' + v.k + '" aria-pressed="' + (ST.view === v.k) + '">' + v.l + '</button>').join('') + '</div>' : '');
  }
  function render() {
    const root = $('inRoot'); if (!root) return;
    const ok = ST.state === 'ok';
    const latest = dates()[0];
    const focus = document.activeElement && root.contains(document.activeElement) && document.activeElement.matches('[data-in="q"]') ? { s: document.activeElement.selectionStart } : null;
    // 質問の欄に書きかけの文は、描き直しても消さない（焦点・カーソルの位置も戻す）
    const aq = $('inAskQ'), aqv = aq ? aq.value : '', aqf = aq && document.activeElement === aq ? aq.selectionStart : null;
    root.innerHTML = '<header class="in-head"><div class="in-head-l"><h1 class="in-h1">📰 業界ニュース</h1>' +
        '<span class="in-lead">業界紙の記事を、営業の目線でまとめています' + (ok ? ' ・ 最新 ' + esc(fmtDay(latest)) + ' ' + dayCount(latest) + ' 本' : '') + '</span>' +
        '<details class="in-help"><summary aria-label="この画面について" title="この画面について">?</summary><div class="in-help-b">業界紙（日本海事新聞）の記事を毎朝 AI が読み、1 本ずつ「まとめ・要点・営業での使い方・重要度・テーマ」に分けています。直近 180 日・' + ST.rows.length + ' 本。<br>「今日のまとめ」で朝の 2 分、「記事を探す」で言葉・テーマから探し、「調べる」でトレンド・運賃・チームの関心・つながり・AI への質問を見られます。記事の中身は社内だけで見られます。<br>題名を押すと、右に中身が開きます（スマホは下から）。開いた記事は既読になり、「未読」の札が消えます。<br>👁 は チームで読んだ人数。名前は出ません。<br>要約・分類・答えは AI（Claude）が作ったもので、まちがえていることがあります。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></div></details></div>' +
        '<button type="button" class="in-btn in-btn-ic" data-in="reload" aria-label="更新（記事を読み直す）" title="更新（記事を読み直す）"' + (ST.loading ? ' disabled' : '') + '>↻</button></header>' +
      tabsHtml(ok) +
      '<div class="in-body">' + (ST.view === 'cp' ? '<div id="inCpNews"></div>' : !ok ? emptyHtml() : ST.view === 'search' ? viewSearch() : ST.view === 'trend' ? viewTrend() : ST.view === 'rates' ? viewRates() : ST.view === 'interest' ? viewInterest() : ST.view === 'link' ? viewLink() : ST.view === 'ask' ? viewAsk() : viewToday()) + '</div>';
    if (ST.view === 'rates' && window.IndustryRateChart) window.IndustryRateChart.wire(root);
    if (ST.view === 'cp' && window.CpNews) window.CpNews.mount($('inCpNews'), { compact: true });   // サイバーポートの最新情報（js/cp-news.js）
    // 選んだ「調べる」のチップが画面の外に切れないよう、チップの行の中だけ横に動かす
    const rc = root.querySelector('.in-reschips'), rcOn = rc && rc.querySelector('.in-rchip.is-on');
    if (rc && rcOn && rc.scrollWidth > rc.clientWidth) rc.scrollLeft = Math.max(0, rcOn.offsetLeft - rc.offsetLeft - (rc.clientWidth - rcOn.offsetWidth) / 2);
    if (focus) { const q = root.querySelector('[data-in="q"]'); if (q) { q.focus(); try { q.setSelectionRange(focus.s, focus.s); } catch (e) { } } }
    const nq = $('inAskQ');
    if (nq && aqv && !nq.value && !ST.ask.busy) { nq.value = aqv; if (aqf != null) { nq.focus(); try { nq.setSelectionRange(aqf, aqf); } catch (e) { } } }
  }
  function setView(v) { ST.rd.keep.clear(); ST.view = v; ST.shown = 40; ST.resOpen = false; render(); if (v === 'ask') { ensureStatus().then(render); Promise.all([Data.teamLoad(false), ensureUsdJpy()]).then(() => { if (ST.view === 'ask') render(); }); } }
  async function openTq(id, toggle) {
    const T = ST.team; ST.ask.tab = 'team'; T.open = id; render();
    const box = document.querySelector('#inRoot .in-tqopen'); if (box) try { box.scrollIntoView({ block: 'nearest' }); } catch (e) { }
    if (T.open) { await Data.teamAnswer(id); if (ST.view === 'ask' && T.open === id) render(); }
  }
  async function delTq(id) {
    const go = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'この質問を削除しますか？', lines: ['質問と答えがチームの質問から消えます。'], okLabel: '削除する', danger: true, irreversible: true }) : window.confirm('この質問を削除しますか？');
    if (!go) return;
    const r = await Data.teamDelete(id);
    if (!r.ok && typeof window.quoteShowToast === 'function') window.quoteShowToast('削除できませんでした（自分の質問だけ消せます）', 'error');
    if (ST.team.open === id) ST.team.open = ''; render();
  }
  function reask(q) { ST.ask.tab = 'chat'; render(); const t = $('inAskQ'); if (t) { t.value = q; t.focus(); } }
  function facet(f, v) { closeArticle({ now: true }); ST.facet = { f, v }; ST.q = ''; ST.topic = ''; ST.period = 'all'; ST.imp = false; ST.view = 'search'; ST.shown = 40; render(); window.scrollTo && window.scrollTo(0, 0); }
  function onClick(e) {
    const b = e.target.closest('[data-in]'); if (!b) return;
    const k = b.dataset.in, v = b.dataset.v;
    if (k !== 'resmenu' && ST.resOpen && !b.closest('.in-resmenu')) ST.resOpen = false;
    if (k === 'view') setView(v);
    else if (k === 'resmenu') { ST.resOpen = !ST.resOpen; render(); const f = document.querySelector('#inRoot .in-resitem'); if (ST.resOpen && f) f.focus(); }
    else if (k === 'jump') { const t = v && $(v); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else if (k === 'ptmore') { ST.ptAll = true; render(); }
    else if (k === 'readall') readAll(b.dataset.d);
    else if (k === 'unread1') unread1(b.dataset.id);
    else if (k === 'reread1') reread1(b.dataset.id);
    else if (k === 'unreadtg') setUnread(!ST.unread);
    else if (k === 'ltab') { ST.ltab = v; ST.lopen = ''; render(); }
    else if (k === 'lopen') { ST.lopen = ST.lopen === v ? '' : v; render(); }
    else if (k === 'lmore') { ST.ltab = 'case'; ST.lopen = v; render(); const el = document.querySelector('#inRoot .in-lrow.is-open'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }
    else if (k === 'ipr') { ST.ipr = v; render(); }
    else if (k === 'reload') { Data.load(true).then(render); render(); }
    else if (k === 'day') { if (b.dataset.d) { ST.date = b.dataset.d; ST.ptAll = false; ST.rd.keep.clear(); render(); } }
    else if (k === 'unreadoff') setUnread(false);
    else if (k === 'open') openArticle(b.dataset.id);
    else if (k === 'reltq') { const qid = b.dataset.id; closeArticle({ now: true }); setView('ask'); openTq(qid); }
    else if (k === 'gladd') { if (window.Glossary) (window.Glossary.canWrite() ? window.Glossary.openAdd('') : window.Glossary.askAdd('')); }
    else if (k === 'reltqall') { ST.relTqAll = ST.relTqAll === v ? '' : v; refreshDrawer(ST.openId); }
    else if (k === 'askabout') { const r = ST.rows.find(x => x.id === b.dataset.id); closeArticle({ now: true }); ST.ask.tab = 'chat'; setView('ask'); const t = $('inAskQ'); if (t && r) { t.value = '「' + r.title + '」について、'; t.focus(); try { t.setSelectionRange(t.value.length, t.value.length); } catch (e) { } } }
    else if (k === 'reldone') { ST.relDone = ST.relDone === v ? '' : v; const bd = document.querySelector('#inModal .in-drawer-body'), y = bd ? bd.scrollTop : 0; if (ST.openId) openArticle(ST.openId); const nb = document.querySelector('#inModal .in-drawer-body'); if (nb) nb.scrollTop = y; }
    else if (k === 'relall') { ST.relAll = ST.relAll === v ? '' : v; const bd = document.querySelector('#inModal .in-drawer-body'), y = bd ? bd.scrollTop : 0; if (ST.openId) openArticle(ST.openId); const nb = document.querySelector('#inModal .in-drawer-body'); if (nb) nb.scrollTop = y; }
    else if (k === 'master') { const f = b.dataset.f; closeArticle({ now: true }); if (typeof window.statsJumpToMaster === 'function') window.statsJumpToMaster(f, v); }
    else if (k === 'case') { closeArticle({ now: true }); const btn = document.querySelector('.cat-btn[aria-controls="tab-quote-make"]'); if (typeof window.switchCategory === 'function') window.switchCategory('quote', btn); setTimeout(() => { if (typeof window.cloudLoadPreset === 'function') window.cloudLoadPreset(encodeURIComponent(v)); }, 0); }
    else if (k === 'facet') facet(b.dataset.f, v);
    else if (k === 'facet-x') { ST.facet = null; render(); }
    else if (k === 'topic') { ST.topic = v; ST.shown = 40; render(); }
    else if (k === 'more') { ST.shown += 40; render(); }
    else if (k === 'clear') { ST.q = ''; ST.topic = ''; ST.facet = null; ST.imp = false; ST.period = '30'; setUnread(false); }
    else if (k === 'dim') { ST.dim = v; render(); }
    else if (k === 'ex') { if (ST.view !== 'ask') setView('ask'); ask(v); }
    else if (k === 'askclear') { ST.ask.history = []; render(); }
    else if (k === 'asknew') { const h = ST.ask.history; const i = h.findIndex(m => m.dup); if (i > 0) { const q = h[i - 1].text; h.splice(i - 1, 2); ask(q, { force: true }); } }
    else if (k === 'asktab') { ST.ask.tab = v; if (v === 'team') ST.team.open = ''; render(); if (v === 'team') Data.teamLoad(false).then(render); }
    else if (k === 'tq') openTq(b.dataset.id, !b.closest('#inQHint'));
    else if (k === 'tqdel') delTq(b.dataset.id);
    else if (k === 'tqback') { ST.team.open = ''; render(); }
    else if (k === 'tqall') { ST.ask.tab = 'team'; ST.team.open = ''; render(); Data.teamLoad(false).then(render); }
    else if (k === 'askstop') askStop();
    else if (k === 'askagain') { const h = ST.ask.history; let i = h.length - 1; while (i >= 0 && !(h[i].stopped && h[i].q === v)) i--; if (i > 0) h.splice(i - 1, 2); ask(v, { force: true }); }
    else if (k === 'exgo') goAsked(v);
    else if (k === 'treload') { Data.teamLoad(true).then(render); render(); }
    else if (k === 'reask') reask(v);
    else if (k === 'rx') toggleRx(b.dataset.id, b.dataset.k);
    else if (k === 'noteedit') { ST.rx.noteFor = b.dataset.id; rerender(); focusNote(); }
    else if (k === 'notex') { ST.rx.noteFor = ''; rerender(); }
  }
  function onInput(e) {
    const t = e.target; if (!t.dataset) return;
    if (t.dataset.in === 'q') { ST.q = t.value; ST.shown = 40; if (!t.__composing) render(); }
    else if (t.dataset.in === 'tqq') { ST.team.q = t.value; if (!t.__composing) { render(); const f = document.querySelector('[data-in="tqq"]'); if (f) { f.focus(); try { f.setSelectionRange(f.value.length, f.value.length); } catch (e2) { } } } }
    else if (t.id === 'inAskQ') { clearTimeout(t.__hint); t.__hint = setTimeout(() => { ST.ask.hint = similarQs(t.value, 3); const b = $('inQHintBox'); if (b) b.innerHTML = hintHtml(); }, 300); }
  }
  function onChange(e) {
    const t = e.target; if (!t.dataset) return;
    if (t.dataset.in === 'date') { ST.date = t.value; ST.ptAll = false; ST.rd.keep.clear(); render(); }
    else if (t.dataset.in === 'period') { ST.period = t.value; render(); }
    else if (t.dataset.in === 'imp') { ST.imp = t.checked; render(); }
    else if (t.dataset.in === 'unread') setUnread(t.checked);
    else if (t.dataset.in === 'sort') { ST.sort = t.value; render(); }
    else if (t.dataset.in === 'ipr') { ST.ipr = t.value; render(); }
    else if (t.dataset.in === 'lpr') { ST.lpr = t.value; ST.lopen = ''; render(); }
    else if (t.dataset.in === 'todaysort') { ST.todaySort = t.value; try { localStorage.setItem('inTodaySort_v1', t.value); } catch (e) { } render(); }
  }
  // 画面と、開いていれば詳細の窓の両方を描き直す
  function rerender() {
    render();
    const m = $('inModal'); if (m) { const id = m.dataset.id; const box = m.querySelector('.in-modal-rx'); const r = ST.rows.find(x => x.id === id); if (box && r) box.innerHTML = rxBox(r); }
  }
  function focusNote() { const f = ($('inModal') || $('inRoot')).querySelector('.in-rx-noteq') || document.querySelector('.in-rx-noteq'); if (f) { f.focus(); try { f.setSelectionRange(f.value.length, f.value.length); } catch (e) { } } }
  async function toggleRx(id, kind) {
    const willOn = !(ST.rx.mine.get(id) || new Set()).has(kind);
    if (kind === 'talked') ST.rx.noteFor = willOn ? id : (ST.rx.noteFor === id ? '' : ST.rx.noteFor);
    const p = Data.toggleRx(id, kind); rerender(); if (kind === 'talked' && willOn) focusNote();
    const r = await p;
    if (!r.ok && r.error) { if (kind === 'talked' && willOn) ST.rx.noteFor = ''; rerender(); if (typeof window.quoteShowToast === 'function') window.quoteShowToast('フィードバックを保存できませんでした', 'error'); }
  }
  async function submitNote(form) {
    const id = form.dataset.id, inp = form.querySelector('.in-rx-noteq');
    const r = await Data.saveNote(id, inp ? inp.value : '');
    if (!r.ok) { if (typeof window.quoteShowToast === 'function') window.quoteShowToast('メモを保存できませんでした', 'error'); return; }
    ST.rx.noteFor = ''; rerender();
  }
  let _wired = false;
  function wire() {
    if (_wired) return; const root = $('inRoot'); if (!root) return; _wired = true;
    root.addEventListener('click', onClick);
    // 用語集に言葉が増えたら、開いている記事の言葉もすぐ押せるように描き直す
    if (window.Glossary) window.Glossary.onChange(() => { if (ST.openId && $('inModal')) refreshDrawer(ST.openId); });
    // ほかの画面へ移ったら、記事の引き出しを閉じる
    const tab = $('tab-industry');
    if (tab && window.MutationObserver) new MutationObserver(() => { if (!tab.classList.contains('active') && $('inModal')) closeArticle({ now: true }); }).observe(tab, { attributes: true, attributeFilter: ['class'] });
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    root.addEventListener('compositionstart', e => { e.target.__composing = true; });
    root.addEventListener('compositionend', e => { e.target.__composing = false; onInput(e); });
    root.addEventListener('submit', e => { if (e.target.matches('[data-in="noteform"]')) { e.preventDefault(); submitNote(e.target); return; } if (e.target.matches('[data-in="askform"]')) { e.preventDefault(); const t = $('inAskQ'); const q = t ? t.value : ''; ask(q); } });
    root.addEventListener('keydown', e => { if (e.target.id === 'inAskQ' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(e.target.value); } });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (ST.resOpen) { ST.resOpen = false; render(); const t = document.querySelector('#inRoot .in-tab-res'); if (t) t.focus(); e.stopPropagation(); return; }
      if ($('inModal')) { closeArticle(); e.stopPropagation(); }
    }, true);
    // 「調べる ▾」の外を押すと閉じる
    document.addEventListener('click', e => { if (ST.resOpen && !e.target.closest('.in-resw')) { ST.resOpen = false; render(); } });
  }
  window.initIndustryNewsTab = function () { wire(); render(); Data.load(false).then(render); };
  window.industryNewsReload = function () { return Data.load(true).then(render); };
  // ---------- お客様ごとの「話せる話題」（見積入力・マスター詳細から使う） ----------
  // 記事（直近 days 日）のうち、このお客様に話せそうなもの。理由＝①社名が記事に出た ②このお客様の案件でよく使う港 ③その港の国（日本は除く）
  function topicsForCustomer(name, o) {
    o = o || {};
    const days = o.days || 30, since = Date.now() - days * DAY;
    const cn = norm(canon('customer', name || '')); if (!cn) return [];
    const all = typeof window.cloudGetAllRows === 'function' ? (window.cloudGetAllRows() || []) : [];
    const mine = all.filter(r => r.customer && norm(canon('customer', r.customer)) === cn);
    const pk = p => S.portName ? S.portName(p) : p;
    const portCnt = new Map();
    mine.forEach(r => String((r.pol || '') + ',' + (r.pod || '')).split(/[,、]/).map(x => x.trim()).filter(Boolean).forEach(p => {
      const k = norm(canon('port', pk(p))); if (!portCnt.has(k)) portCnt.set(k, { name: pk(p), n: 0 }); portCnt.get(k).n++;
    }));
    const ccs = new Map();
    portCnt.forEach(v => { const c = portCountry(v.name); if (c && c !== 'JP') ccs.set(c, (ccs.get(c) || 0) + v.n); });
    const ccJa = [...ccs.keys()].map(c => { const f = typeof window.findCountry === 'function' && window.findCountry(c); return [c, (f && f.ja) || '']; }).filter(x => x[1]);
    const out = [];
    ST.rows.filter(r => dayNum(r.pub_date) >= since).forEach(r => {
      const why = []; let sc = 0;
      const c = r.companies.find(x => norm(canon('customer', x)) === cn); if (c) { why.push('社名「' + c + '」が記事に出た'); sc += 3; }
      const ps = [...new Set(r.ports.filter(x => portCnt.has(norm(canon('port', x))) || portCnt.has(norm(x))))];
      if (ps.length) { why.push('よく使う港「' + ps.join('・') + '」'); sc += 2; }
      else {
        const hit = ccJa.filter(([, ja]) => r.regions.concat(r.routes).some(x => String(x).includes(ja))).map(x => x[1]);
        if (hit.length) { why.push('取引のある国「' + hit.join('・') + '」'); sc += 1; }
      }
      if (sc) out.push({ a: r, why: why.join('・'), sc: sc + (r.importance === 3 ? 1 : 0) });
    });
    out.sort((x, y) => y.sc - x.sc || y.a.pub_date.localeCompare(x.a.pub_date));
    return out.slice(0, o.limit || 8);
  }
  // 記事を読み込んでから（5 分は使い回し）。返り値 { state: 'ok'|'login'|'missing'|'error'|'empty', items }
  async function topicsFor(name, o) {
    await Data.load(false);
    if (ST.state !== 'ok') return { state: ST.state, items: [] };
    return { state: 'ok', items: topicsForCustomer(name, o) };
  }
  // ---------- 会社の「ニュース」タブの候補（js/master-news.js） ----------
  // 記事の会社名の札（companies）が、この会社（お客様・サブコン・代理店）の名前と同じ記事。別名は代表名にそろえて比べる。
  // 読み込んである直近 180 日の記事が対象。返り値 { state, items:[{ a, why }] }（新しい順）
  // 会社の記事の候補：記事に社名が出たもの（いちばん強い）＋手がかりの言葉（o.tags＝master-autotags.js の 🤖 タグ・手で入れたタグ）
  //   港＝記事の港 2 点・船会社＝記事の会社 2 点・品物／タグ＝見出し・要点・まとめ 2 点・国＝地域・航路・見出し・記事の港の国 1 点・
  //   「航空貨物」＝記事のテーマ 1 点。社名が無いときは 2 点以上の記事だけ（国だけ・テーマだけでは出さない）
  async function articlesForCompany(field, name, o) {
    o = o || {};
    await Data.load(false);
    if (ST.state !== 'ok') return { state: ST.state, items: [] };
    const f = field;
    const key = norm(canon(f, name || '')), raw = norm(name || '');
    if (!key) return { state: 'ok', items: [] };
    const tags = Array.isArray(o.tags) ? o.tags : [];
    const pk = p => S.portName ? S.portName(p) : p;
    const pn = p => norm(canon('port', pk(p)));
    const tPorts = tags.filter(t => t.kind === 'port').map(t => ({ t, ks: [pn(t.t), norm(t.t)].concat(t.alt ? [pn(t.alt), norm(t.alt)] : []).filter(Boolean) }));
    const tCars = tags.filter(t => t.kind === 'carrier').map(t => ({ t, k: norm(canon('sv', t.t)) }));
    const tWords = tags.filter(t => t.kind === 'goods' || t.kind === 'tag').map(t => ({ t, k: norm(t.t) })).filter(x => x.k.length >= 2);
    const tCtry = tags.filter(t => t.kind === 'country').map(t => ({ t, k: norm(t.t), code: String(t.code || '').toUpperCase() }));
    const tTopic = tags.filter(t => t.kind === 'topic').map(t => t.t);
    const items = [];
    ST.rows.forEach(r => {
      const why = []; let sc = 0;
      const c = r.companies.find(x => { const n = norm(x); return n === raw || n === key || norm(canon(f, x)) === key; });
      if (c) { why.push('記事に社名「' + c + '」'); sc += 5; }
      if (tags.length) {
        const rp = r.ports.map(x => ({ x, k: pn(x), k2: norm(x) }));
        const ps = tPorts.filter(t => rp.some(a => t.ks.includes(a.k) || t.ks.includes(a.k2)));
        if (ps.length) { why.push('よく使う港「' + ps.map(x => x.t.t).join('・') + '」'); sc += 2; }
        const cs = tCars.filter(t => r.companies.some(x => norm(canon('sv', x)) === t.k));
        if (cs.length) { why.push('よく使う船会社「' + cs.map(x => x.t.t).join('・') + '」'); sc += 2; }
        const txt = norm([r.title, r.summary, (r.points || []).join(' '), r.companies.join(' ')].join(' '));
        const ws = tWords.filter(t => txt.includes(t.k));
        if (ws.length) { why.push(ws.map(x => (x.t.kind === 'tag' ? 'タグ' : '商材') + '「' + x.t.t + '」').join('・')); sc += 2; }
        if (!ps.length) {
          const place = norm([r.title, r.regions.join(' '), r.routes.join(' ')].join(' '));
          const pc = new Set(r.ports.map(x => String(portCountry(pk(x)) || '').toUpperCase()));
          const ks = tCtry.filter(t => (t.k && place.includes(t.k)) || (t.code && pc.has(t.code)));
          if (ks.length) { why.push('取引のある国「' + ks.map(x => x.t.t).join('・') + '」'); sc += 1; }
        }
        if (tTopic.some(t => r.topics.includes(t))) { why.push('テーマ「' + tTopic.filter(t => r.topics.includes(t)).join('・') + '」'); sc += 1; }
      }
      if (c || sc >= 2) items.push({ a: r, why: why.join('・'), sc, byName: !!c });
    });
    items.sort((x, y) => (y.sc - x.sc) || y.a.pub_date.localeCompare(x.a.pub_date) || (y.a.importance || 0) - (x.a.importance || 0));
    return { state: 'ok', items: o.limit ? items.slice(0, o.limit) : items };
  }
  // 業界ニュースの画面へ移り、記事を開く（見積入力・マスター詳細から）
  function openFromOutside(id) {
    const btn = document.querySelector('.cat-btn[aria-controls="tab-industry"]');
    if (typeof window.switchCategory === 'function') window.switchCategory('industry', btn);
    Data.load(false).then(async () => {
      // 180 日より古い記事（会社のニュースに残した記事など）は 1 本だけ読む
      if (!ST.rows.some(x => x.id === id)) {
        const c = Data.client();
        if (c && Data.user()) {
          const { data } = await c.from('news_articles').select(COLS).eq('id', id).limit(1);
          const r = data && data[0];
          if (r) ST.rows.push({ ...r, topics: r.topics || [], companies: r.companies || [], ports: r.ports || [], routes: r.routes || [], regions: r.regions || [], points: Array.isArray(r.points) ? r.points : [], metrics: [] });
        }
      }
      render(); openArticle(id);
    });
  }
  // マスター詳細の「この会社について聞いたこと」から、その質問を開く
  function openQuestion(id) {
    const btn = document.querySelector('.cat-btn[aria-controls="tab-industry"]');
    if (typeof window.switchCategory === 'function') window.switchCategory('industry', btn);
    Data.load(false).then(() => { setView('ask'); openTq(id); });
  }
  if (window.NQL) window.NQL.onChange(() => { if (ST.view === 'ask' && $('inRoot')) render(); });
  window.industryNews = { openQuestion, state: ST, data: Data, similarQs, sameQ, pickForQuestion, trendData, linkData, interestData, topicInterest, open: openArticle, close: closeArticle, facet, setView, topicsFor, topicsForCustomer, articlesForCompany, openFromOutside, sumLines };
})();
