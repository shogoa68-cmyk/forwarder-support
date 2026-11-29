/* 📰 業界ニュース分析（「📂 その他」→ 📰 業界ニュース分析・#tab-industry）
 *   業界紙の記事（毎朝の自動取り込み＝/ingest-news が docs/sql/industry-news.sql の表へ入れる）を、営業の目線で素早く見る画面。
 *   見方は 5 つ：今日のまとめ／記事を探す／トレンド／つながり（マスター・進行中の案件）／質問する（Claude・Edge Function news-ask）。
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
  const LOAD_DAYS = 180, CACHE_MS = 5 * 60 * 1000;
  const COLS = 'id,pub_date,edition,section,title,summary,points,sales_angle,importance,topics,companies,ports,routes,regions,url,drive_url';
  const DIMS = [{ k: 'topics', l: 'テーマ' }, { k: 'companies', l: '会社' }, { k: 'ports', l: '港' }, { k: 'routes', l: '航路' }, { k: 'regions', l: '地域' }];
  const VIEWS = [{ k: 'today', l: '📅 今日のまとめ' }, { k: 'search', l: '🔎 記事を探す' }, { k: 'trend', l: '📈 トレンド' }, { k: 'link', l: '🔗 つながり' }, { k: 'ask', l: '💬 質問する' }];

  const ST = {
    view: 'today', rows: [], digests: [], loadedAt: 0, loading: null, state: '', err: '',
    date: '', q: '', topic: '', period: '30', imp: false, facet: null, shown: 40,
    dim: 'topics', sort: 'up', ask: { history: [], busy: false, last: null }, status: null,
  };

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
        const [a, d] = await Promise.all([
          c.from('news_articles').select(COLS).gte('pub_date', since).order('pub_date', { ascending: false }).limit(3000),
          c.from('news_digests').select('pub_date,headline,bullets').gte('pub_date', since).order('pub_date', { ascending: false }).limit(400),
        ]);
        if (a.error) { ST.state = Data.missing(a.error) ? 'missing' : 'error'; ST.err = a.error.message || String(a.error); return; }
        ST.rows = (a.data || []).map(r => ({ ...r, topics: r.topics || [], companies: r.companies || [], ports: r.ports || [], routes: r.routes || [], regions: r.regions || [], points: Array.isArray(r.points) ? r.points : [] }));
        ST.digests = d.error ? [] : (d.data || []);
        ST.state = ST.rows.length ? 'ok' : 'empty';
        ST.loadedAt = Date.now();
        _search = null;
      })().catch(e => { ST.state = 'error'; ST.err = String(e && e.message || e); }).finally(() => { ST.loading = null; });
      return ST.loading;
    },
    fnUrl() { return String((window.CLOUD_CONFIG || {}).url || '').replace(/\/$/, '') + '/functions/v1/news-ask'; },
    async post(body) {
      const c = Data.client();
      let s = null;
      try { s = c ? (await c.auth.getSession()).data.session : null; } catch (e) { s = null; }
      if (!s) return { ok: false, error: 'login', message: 'ログインすると質問できます' };
      let res;
      try {
        res = await fetch(Data.fnUrl(), { method: 'POST', headers: { Authorization: 'Bearer ' + s.access_token, apikey: (window.CLOUD_CONFIG || {}).publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      } catch (e) { return { ok: false, error: 'network', message: 'AI に接続できませんでした' }; }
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

  // ================= 描く =================
  function chipList(r, f) {
    return (r[f] || []).slice(0, 6).map(v => '<button type="button" class="in-tag in-tag-' + f + '" data-in="facet" data-f="' + f + '" data-v="' + esc(v) + '">' + esc(v) + '</button>').join('');
  }
  function cardHtml(r, opt) {
    const o = opt || {};
    const sum = String(r.summary || '').split(/\n+/).filter(Boolean).slice(0, 3);
    const url = safeUrl(r.url), drv = safeUrl(r.drive_url);
    return '<article class="in-card' + (r.importance === 3 ? ' is-hot' : '') + '" data-id="' + esc(r.id) + '">' +
      '<div class="in-card-top">' + r.topics.map(k => { const t = topicOf(k); return '<span class="in-topic">' + t.icon + ' ' + esc(k) + '</span>'; }).join('') +
        (r.importance === 3 ? '<span class="in-hot">要注目</span>' : '') +
        '<span class="in-meta">' + esc(fmtDay(r.pub_date)) + (r.edition ? ' · ' + esc(r.edition) : '') + (r.section ? ' · ' + esc(r.section) : '') + '</span></div>' +
      '<h3 class="in-title"><button type="button" class="in-title-btn" data-in="open" data-id="' + esc(r.id) + '">' + esc(r.title) + '</button></h3>' +
      (o.compact ? '' : '<ul class="in-sum">' + sum.map(l => '<li>' + esc(l) + '</li>').join('') + '</ul>') +
      (r.sales_angle && !o.compact ? '<p class="in-sales"><b>💼 営業では</b> ' + esc(r.sales_angle) + '</p>' : '') +
      '<div class="in-tags">' + chipList(r, 'companies') + chipList(r, 'ports') + chipList(r, 'routes') + '</div>' +
      '<div class="in-links">' + (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">記事を開く ↗</a>' : '') + (drv ? '<a href="' + esc(drv) + '" target="_blank" rel="noopener">元の PDF ↗</a>' : '') + '</div>' +
    '</article>';
  }
  function emptyHtml() {
    const m = {
      login: ['🔒', 'ログインすると、業界ニュースの分析を見られます。', '記事は社内だけで見られる場所に保存しています。'],
      missing: ['🛠', 'サーバー側の準備がまだです。', '管理者が docs/sql/industry-news.sql を Supabase で実行すると使えます（手順：docs/業界ニュース分析-セットアップ.md）。'],
      empty: ['📭', 'まだ記事がありません。', '毎朝の自動取り込み（/ingest-news）が動くと、ここに記事が並びます。'],
      error: ['⚠️', '記事を読み込めませんでした。', '［↻ 更新］でもう一度お試しください。' + (ST.err ? '（' + ST.err.slice(0, 120) + '）' : '')],
    }[ST.state] || ['⏳', '読み込み中…', ''];
    return '<div class="in-empty"><div class="in-empty-ic">' + m[0] + '</div><p class="in-empty-h">' + esc(m[1]) + '</p><p class="in-empty-s">' + esc(m[2]) + '</p></div>';
  }
  function dates() { return [...new Set(ST.rows.map(r => r.pub_date))].sort().reverse(); }

  function viewToday() {
    const ds = dates();
    if (!ST.date || !ds.includes(ST.date)) ST.date = ds[0] || '';
    const i = ds.indexOf(ST.date);
    const rows = ST.rows.filter(r => r.pub_date === ST.date);
    const dig = ST.digests.find(d => d.pub_date === ST.date);
    const hot = rows.filter(r => r.importance === 3);
    const byTopic = new Map();
    rows.filter(r => r.importance !== 3).forEach(r => { const k = r.topics[0] || '人事・その他'; if (!byTopic.has(k)) byTopic.set(k, []); byTopic.get(k).push(r); });
    const order = S.TOPIC_KEYS.filter(k => byTopic.has(k));
    const counts = new Map(); rows.forEach(r => r.topics.forEach(k => counts.set(k, (counts.get(k) || 0) + 1)));
    return '<div class="in-daybar">' +
        '<button type="button" class="in-btn" data-in="day" data-d="' + esc(ds[i + 1] || '') + '"' + (ds[i + 1] ? '' : ' disabled') + ' aria-label="前の日">‹ 前の日</button>' +
        '<select class="in-select" data-in="date" aria-label="日付">' + ds.map(d => '<option value="' + d + '"' + (d === ST.date ? ' selected' : '') + '>' + esc(fmtDay(d)) + '・' + ST.rows.filter(r => r.pub_date === d).length + '本</option>').join('') + '</select>' +
        '<button type="button" class="in-btn" data-in="day" data-d="' + esc(ds[i - 1] || '') + '"' + (i > 0 ? '' : ' disabled') + ' aria-label="次の日">次の日 ›</button>' +
      '</div>' +
      '<section class="in-digest"><div class="in-digest-h">' + esc(fmtDay(ST.date)) + 'の 3 行まとめ <span>記事 ' + rows.length + ' 本</span></div>' +
        (dig ? '<p class="in-digest-head">' + esc(dig.headline) + '</p><ul class="in-digest-list">' + (Array.isArray(dig.bullets) ? dig.bullets : []).map(b => '<li>' + esc(b) + '</li>').join('') + '</ul>'
             : '<p class="in-digest-none">この日のまとめはまだありません（記事ごとの 3 行まとめは下にあります）。</p>') +
        '<div class="in-mix">' + [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => '<span class="in-topic">' + topicOf(k).icon + ' ' + esc(k) + ' ' + n + '</span>').join('') + '</div>' +
      '</section>' +
      (hot.length ? '<h2 class="in-h2">🔥 要注目（お客様の輸送にすぐ影響しそうなもの）</h2><div class="in-grid">' + hot.map(r => cardHtml(r)).join('') + '</div>' : '') +
      order.map(k => '<h2 class="in-h2">' + topicOf(k).icon + ' ' + esc(k) + ' <span>' + byTopic.get(k).length + '</span></h2><div class="in-grid">' + byTopic.get(k).map(r => cardHtml(r)).join('') + '</div>').join('');
  }

  function viewSearch() {
    const list = ST.rows.filter(matches);
    return '<div class="in-filters">' +
        '<input type="search" class="in-q" data-in="q" placeholder="言葉で探す（例：ベトナム 運賃）" value="' + esc(ST.q) + '" aria-label="言葉で探す">' +
        '<select class="in-select" data-in="period" aria-label="期間">' + [['7', '7 日'], ['30', '30 日'], ['90', '90 日'], ['all', 'すべて（180 日）']].map(([v, l]) => '<option value="' + v + '"' + (ST.period === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
        '<label class="in-check"><input type="checkbox" data-in="imp"' + (ST.imp ? ' checked' : '') + '> 要注目だけ</label>' +
      '</div>' +
      '<div class="in-chips"><button type="button" class="in-chip' + (ST.topic ? '' : ' is-on') + '" data-in="topic" data-v="">すべて</button>' +
        S.TOPICS.map(t => '<button type="button" class="in-chip' + (ST.topic === t.k ? ' is-on' : '') + '" data-in="topic" data-v="' + esc(t.k) + '" title="' + esc(t.hint) + '">' + t.icon + ' ' + esc(t.k) + '</button>').join('') + '</div>' +
      (ST.facet ? '<div class="in-facet">絞り込み中：' + esc((DIMS.find(d => d.k === ST.facet.f) || {}).l || '') + '「' + esc(ST.facet.v) + '」 <button type="button" class="in-btn in-btn-s" data-in="facet-x">✕ 外す</button></div>' : '') +
      '<p class="in-count">' + list.length + ' 本が見つかりました</p>' +
      (list.length ? '<div class="in-grid">' + list.slice(0, ST.shown).map(r => cardHtml(r)).join('') + '</div>' + (list.length > ST.shown ? '<button type="button" class="in-btn in-more" data-in="more">さらに表示（残り ' + (list.length - ST.shown) + ' 本）</button>' : '')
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
  function spark(e, starts) {
    const max = Math.max(1, ...e.w), H = 28, BW = 10, GAP = 2;
    return '<svg class="in-spark" width="' + (e.w.length * (BW + GAP)) + '" height="' + H + '" role="img" aria-label="週ごとの件数：' + e.w.join('、') + '">' +
      e.w.map((n, i) => { const h = n ? Math.max(3, Math.round(n / max * (H - 2))) : 1; const d = new Date(starts[i]);
        return '<rect class="' + (n ? 'in-bar' : 'in-bar0') + (i >= e.w.length - 2 ? ' is-now' : '') + '" x="' + (i * (BW + GAP)) + '" y="' + (H - h) + '" width="' + BW + '" height="' + h + '" rx="2"><title>' + (d.getMonth() + 1) + '/' + d.getDate() + 'の週：' + n + '本</title></rect>'; }).join('') + '</svg>';
  }
  function viewTrend() {
    const { starts, items } = trendData(ST.dim);
    const list = items.filter(e => e.total >= (ST.dim === 'topics' ? 1 : 2));
    list.sort(ST.sort === 'up' ? ((a, b) => b.diff - a.diff || b.now - a.now || b.total - a.total) : ((a, b) => b.total - a.total || b.diff - a.diff));
    const rising = items.filter(e => e.diff >= 2 && e.now >= 3).sort((a, b) => b.diff - a.diff).slice(0, 3);
    const f0 = new Date(starts[0]), dimL = (DIMS.find(d => d.k === ST.dim) || {}).l;
    return '<div class="in-chips">' + DIMS.map(d => '<button type="button" class="in-chip' + (ST.dim === d.k ? ' is-on' : '') + '" data-in="dim" data-v="' + d.k + '">' + d.l + '</button>').join('') +
        '<select class="in-select in-sort" data-in="sort" aria-label="並び順"><option value="up"' + (ST.sort === 'up' ? ' selected' : '') + '>増えている順</option><option value="total"' + (ST.sort === 'total' ? ' selected' : '') + '>記事の多い順</option></select></div>' +
      '<p class="in-note">' + (f0.getMonth() + 1) + '/' + f0.getDate() + 'の週から 8 週間の、' + esc(dimL) + 'ごとの記事の本数です。「増減」は直近 2 週と、その前の 2 週の差。棒にマウスを乗せると週ごとの本数が出ます。</p>' +
      (rising.length ? '<div class="in-rising"><b>📈 話題が増えています：</b>' + rising.map(e => '<button type="button" class="in-tag" data-in="facet" data-f="' + ST.dim + '" data-v="' + esc(e.name) + '">' + esc(e.name) + ' +' + e.diff + '</button>').join('') + '</div>' : '') +
      (list.length ? '<table class="in-trend"><thead><tr><th scope="col">' + esc(dimL) + '</th><th scope="col">週ごとの本数（8 週）</th><th scope="col" class="num">8 週の合計</th><th scope="col" class="num">増減</th></tr></thead><tbody>' +
        list.slice(0, 30).map(e => '<tr><td><button type="button" class="in-link" data-in="facet" data-f="' + ST.dim + '" data-v="' + esc(e.name) + '">' + (ST.dim === 'topics' ? topicOf(e.name).icon + ' ' : '') + esc(e.name) + '</button></td><td>' + spark(e, starts) + '</td><td class="num">' + e.total + '</td><td class="num ' + (e.diff > 0 ? 'is-up' : e.diff < 0 ? 'is-down' : '') + '">' + (e.before === 0 && e.now > 0 ? '🆕 ' : '') + (e.diff > 0 ? '▲ +' + e.diff : e.diff < 0 ? '▼ ' + e.diff : '±0') + '</td></tr>').join('') + '</tbody></table>'
        : '<div class="in-empty"><p class="in-empty-h">この 8 週間には、比べられるだけの記事がありません。</p></div>');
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
  function linkData() {
    const since = Date.now() - 30 * DAY;
    const recent = ST.rows.filter(r => dayNum(r.pub_date) >= since);
    const groups = [];
    const byMaster = (field, tagField, label, icon) => {
      const ms = masterSet(field); if (!ms.size) return;
      const hit = new Map();
      recent.forEach(r => (r[tagField] || []).forEach(v => {
        const c = canon(field, v); const key = norm(c);
        const name = ms.get(key) || ms.get(norm(v)); if (!name) return;
        if (!hit.has(name)) hit.set(name, []); if (!hit.get(name).includes(r)) hit.get(name).push(r);
      }));
      if (hit.size) groups.push({ label, icon, items: [...hit.entries()].sort((a, b) => b[1].length - a[1].length) });
    };
    byMaster('customer', 'companies', 'お客様', '🏢');
    byMaster('sv', 'companies', 'サブコン・船会社', '🤝');
    byMaster('port', 'ports', '港', '⚓');
    // 進行中の案件の港・お客様
    const rows = typeof window.cloudGetAllRows === 'function' ? (window.cloudGetAllRows() || []) : [];
    const cases = [];
    rows.filter(r => ACTIVE(r.status)).slice(0, 300).forEach(r => {
      const ports = String((r.pol || '') + ',' + (r.pod || '')).split(/[,、]/).map(s => s.trim()).filter(Boolean);
      const keys = new Set(ports.map(p => norm(canon('port', p))).concat(ports.map(norm)));
      const cust = r.customer ? norm(canon('customer', r.customer)) : '';
      const hits = recent.filter(a => a.ports.some(p => keys.has(norm(canon('port', p))) || keys.has(norm(p))) || (cust && a.companies.some(c => norm(canon('customer', c)) === cust)));
      if (hits.length) cases.push({ name: r.name || r.ref || '（案件名なし）', id: r.id, route: ports.join(' → '), customer: r.customer || '', hits });
    });
    return { groups, cases: cases.sort((a, b) => b.hits.length - a.hits.length).slice(0, 30), hasMasters: !!(typeof window.statsGetMasters === 'function' && (window.statsGetMasters() || []).length) };
  }
  function miniList(arts) {
    return '<ul class="in-mini">' + arts.slice(0, 4).map(r => '<li><button type="button" class="in-link" data-in="open" data-id="' + esc(r.id) + '">' + esc(r.title) + '</button><span>' + esc(fmtDay(r.pub_date)) + '</span></li>').join('') + (arts.length > 4 ? '<li class="in-mini-more">ほか ' + (arts.length - 4) + ' 本</li>' : '') + '</ul>';
  }
  function viewLink() {
    const L = linkData();
    return '<p class="in-note">直近 30 日の記事のうち、マスターに登録したお客様・サブコン・港と、進行中の案件（受注・失注・辞退・保留を除く）の港・お客様に関係するものです。名前は別名・表記ゆれをマスターの名前にそろえて照合します。</p>' +
      (L.cases.length ? '<h2 class="in-h2">📋 進行中の案件に関係する記事 <span>' + L.cases.length + ' 件の案件</span></h2><div class="in-linkgrid">' + L.cases.map(c => '<div class="in-linkcard"><div class="in-linkcard-h"><b>' + esc(c.name) + '</b>' + (c.customer ? '<span>' + esc(c.customer) + '</span>' : '') + '</div>' + (c.route ? '<div class="in-linkcard-s">' + esc(c.route) + '</div>' : '') + miniList(c.hits) + '</div>').join('') + '</div>' : '') +
      L.groups.map(g => '<h2 class="in-h2">' + g.icon + ' ' + esc(g.label) + ' <span>' + g.items.length + '</span></h2><div class="in-linkgrid">' + g.items.slice(0, 24).map(([name, arts]) => '<div class="in-linkcard"><div class="in-linkcard-h"><b>' + esc(name) + '</b><span>' + arts.length + ' 本</span></div>' + miniList(arts) + '</div>').join('') + '</div>').join('') +
      (!L.cases.length && !L.groups.length ? '<div class="in-empty"><p class="in-empty-h">直近 30 日の記事に、マスター・進行中の案件とつながるものはありませんでした。</p><p class="in-empty-s">' + (L.hasMasters ? 'お客様・サブコン・港をマスターに登録すると、つながりが見つかりやすくなります（港は日本語の別名「釜山」なども登録すると確実です）。' : 'マスターがまだ読み込まれていません。「マスター管理」を一度開くか、ログインしてください。') + '</p></div>' : '');
  }

  // ---------- 質問する ----------
  const EXAMPLES = ['最近の東南アジア航路の動きは？', '運賃・サーチャージの値上げの話は出ている？', '港の混雑で注意することは？', '今週、お客様に話せる話題を 3 つ'];
  function viewAsk() {
    const st = ST.status;
    const note = !st ? '' : st.ready ? '' : '<div class="in-warn">' + esc(st.message || 'AI への質問はまだ使えない設定です（管理者の設定がまだです）。いまは、関係しそうな記事を探して出します。') + '</div>';
    const h = ST.ask.history;
    return note + '<div class="in-chat" id="inChat">' +
        (h.length ? h.map(m => m.role === 'user' ? '<div class="in-msg is-me">' + esc(m.text) + '</div>' : '<div class="in-msg">' + answerHtml(m) + '</div>').join('')
                  : '<div class="in-chat-intro"><p>集めた業界紙の記事をもとに答えます（記事に書いていないことは「分からない」と答えます）。</p><div class="in-chips">' + EXAMPLES.map(e => '<button type="button" class="in-chip" data-in="ex" data-v="' + esc(e) + '">' + esc(e) + '</button>').join('') + '</div></div>') +
        (ST.ask.busy ? '<div class="in-msg is-busy">記事を読んで考えています…</div>' : '') +
      '</div>' +
      '<form class="in-askbar" data-in="askform"><textarea class="in-askq" id="inAskQ" rows="2" maxlength="600" placeholder="記事について質問する（Enter で送る・Shift+Enter で改行）" aria-label="質問"></textarea><button type="submit" class="in-btn in-btn-pri"' + (ST.ask.busy ? ' disabled' : '') + '>送る</button>' +
      (h.length ? '<button type="button" class="in-btn" data-in="askclear">最初から</button>' : '') + '</form>' +
      '<p class="in-note">送るのは質問の文と、根拠にする記事の id だけです（案件・お客様の情報は送りません）。</p>';
  }
  function answerHtml(m) {
    const byId = new Map(ST.rows.map(r => [r.id, r]));
    const srcs = (m.sources || []).map(id => byId.get(id)).filter(Boolean);
    const rel = (m.related || []).filter(r => !srcs.includes(r));
    return (m.text ? '<div class="in-ans">' + esc(m.text).replace(/\n/g, '<br>') + '</div>' : '') +
      (srcs.length ? '<div class="in-srcs"><b>根拠にした記事</b>' + miniList(srcs) + '</div>' : '') +
      (rel.length ? '<div class="in-srcs"><b>' + (m.text ? 'ほかに関係しそうな記事' : '関係しそうな記事') + '</b>' + miniList(rel) + '</div>' : '') +
      ((m.followups || []).length ? '<div class="in-chips">' + m.followups.map(f => '<button type="button" class="in-chip" data-in="ex" data-v="' + esc(f) + '">' + esc(f) + '</button>').join('') + '</div>' : '');
  }
  async function ensureStatus() {
    if (ST.status && Date.now() - (ST.status.at || 0) < 60000) return;
    const r = await Data.post({ action: 'status' });
    ST.status = r.ok ? { ready: !!r.ready, at: Date.now(), message: r.ready ? '' : 'AI への質問はまだ使えない設定です（管理者の設定がまだです）。いまは、関係しそうな記事を探して出します。' } : { ready: false, at: Date.now(), message: r.message };
  }
  async function ask(q) {
    q = String(q || '').trim(); if (!q || ST.ask.busy) return;
    const hist = ST.ask.history;
    const related = pickForQuestion(q + ' ' + ((hist.filter(m => m.role === 'user').slice(-1)[0] || {}).text || ''), 10);
    hist.push({ role: 'user', text: q });
    ST.ask.busy = true; render();
    await ensureStatus();
    let reply;
    if (!related.length) reply = { role: 'assistant', text: '関係しそうな記事が見つかりませんでした。言葉を変えて（会社名・港・航路・テーマなど）聞いてみてください。', related: [] };
    else if (!ST.status.ready) reply = { role: 'assistant', text: '', related };
    else {
      const r = await Data.post({ action: 'ask', question: q, ids: related.map(x => x.id), history: hist.slice(0, -1).slice(-6).map(m => ({ role: m.role, text: m.text || '' })) });
      reply = r.ok ? { role: 'assistant', text: r.answer, sources: r.sources || [], followups: r.followups || [], related } : { role: 'assistant', text: '⚠️ ' + (r.message || '答えを受け取れませんでした'), related };
    }
    hist.push(reply);
    ST.ask.busy = false; render();
    const c = $('inChat'); if (c) c.scrollTop = c.scrollHeight;
    const t = $('inAskQ'); if (t) t.focus();
  }

  // ---------- 記事の詳細 ----------
  function openArticle(id) {
    const r = ST.rows.find(x => x.id === id); if (!r) return;
    closeArticle();
    const ov = document.createElement('div');
    ov.className = 'in-overlay'; ov.id = 'inModal';
    ov.innerHTML = '<div class="in-modal" role="dialog" aria-modal="true" aria-labelledby="inModalH">' +
      '<button type="button" class="in-x" data-in="close" aria-label="閉じる">✕</button>' +
      '<div class="in-card-top">' + r.topics.map(k => '<span class="in-topic">' + topicOf(k).icon + ' ' + esc(k) + '</span>').join('') + '<span class="in-meta">' + esc(fmtDay(r.pub_date)) + (r.edition ? ' · ' + esc(r.edition) : '') + (r.section ? ' · ' + esc(r.section) : '') + '</span></div>' +
      '<h2 id="inModalH" class="in-modal-h">' + esc(r.title) + '</h2>' +
      '<h3 class="in-sub">3 行まとめ</h3><ul class="in-sum">' + String(r.summary || '').split(/\n+/).filter(Boolean).map(l => '<li>' + esc(l) + '</li>').join('') + '</ul>' +
      (r.points.length ? '<h3 class="in-sub">要点</h3><ul class="in-points">' + r.points.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul>' : '') +
      (r.sales_angle ? '<p class="in-sales"><b>💼 営業では</b> ' + esc(r.sales_angle) + '</p>' : '') +
      DIMS.filter(d => d.k !== 'topics' && r[d.k].length).map(d => '<div class="in-kv"><span>' + d.l + '</span><div class="in-tags">' + chipList(r, d.k) + '</div></div>').join('') +
      '<div class="in-links">' + (safeUrl(r.url) ? '<a href="' + esc(r.url) + '" target="_blank" rel="noopener">記事を開く ↗</a>' : '') + (safeUrl(r.drive_url) ? '<a href="' + esc(r.drive_url) + '" target="_blank" rel="noopener">元の PDF ↗</a>' : '') + '</div>' +
      '<p class="in-note">要約・分類は Claude が記事から作ったものです。大事な判断の前は、元の記事で確かめてください。</p>' +
    '</div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-in="close"]')) closeArticle(); else onClick(e); });
    const x = ov.querySelector('.in-x'); if (x) x.focus();
  }
  function closeArticle() { const m = $('inModal'); if (m) m.remove(); }

  // ---------- 画面全体 ----------
  function render() {
    const root = $('inRoot'); if (!root) return;
    const ok = ST.state === 'ok';
    const latest = dates()[0];
    const focus = document.activeElement && root.contains(document.activeElement) && document.activeElement.matches('[data-in="q"]') ? { s: document.activeElement.selectionStart } : null;
    root.innerHTML = '<header class="in-head"><div><h1 class="in-h1">📰 業界ニュース分析</h1><p class="in-lead">業界紙の記事を、営業の目線で要約・分類しています。' + (ok ? '最新 ' + esc(fmtDay(latest)) + '・' + ST.rows.length + ' 本（直近 180 日）' : '') + '</p></div>' +
        '<button type="button" class="in-btn" data-in="reload"' + (ST.loading ? ' disabled' : '') + '>↻ 更新</button></header>' +
      '<nav class="in-tabs" role="tablist" aria-label="見方">' + VIEWS.map(v => '<button type="button" role="tab" class="in-tab' + (ST.view === v.k ? ' is-on' : '') + '" aria-selected="' + (ST.view === v.k) + '" data-in="view" data-v="' + v.k + '">' + v.l + '</button>').join('') + '</nav>' +
      '<div class="in-body">' + (!ok ? emptyHtml() : ST.view === 'search' ? viewSearch() : ST.view === 'trend' ? viewTrend() : ST.view === 'link' ? viewLink() : ST.view === 'ask' ? viewAsk() : viewToday()) + '</div>';
    if (focus) { const q = root.querySelector('[data-in="q"]'); if (q) { q.focus(); try { q.setSelectionRange(focus.s, focus.s); } catch (e) { } } }
  }
  function setView(v) { ST.view = v; ST.shown = 40; render(); if (v === 'ask') { ensureStatus().then(render); } }
  function facet(f, v) { closeArticle(); ST.facet = { f, v }; ST.q = ''; ST.topic = ''; ST.period = 'all'; ST.imp = false; ST.view = 'search'; ST.shown = 40; render(); window.scrollTo && window.scrollTo(0, 0); }
  function onClick(e) {
    const b = e.target.closest('[data-in]'); if (!b) return;
    const k = b.dataset.in, v = b.dataset.v;
    if (k === 'view') setView(v);
    else if (k === 'reload') { Data.load(true).then(render); render(); }
    else if (k === 'day') { if (b.dataset.d) { ST.date = b.dataset.d; render(); } }
    else if (k === 'open') openArticle(b.dataset.id);
    else if (k === 'facet') facet(b.dataset.f, v);
    else if (k === 'facet-x') { ST.facet = null; render(); }
    else if (k === 'topic') { ST.topic = v; ST.shown = 40; render(); }
    else if (k === 'more') { ST.shown += 40; render(); }
    else if (k === 'clear') { ST.q = ''; ST.topic = ''; ST.facet = null; ST.imp = false; ST.period = '30'; render(); }
    else if (k === 'dim') { ST.dim = v; render(); }
    else if (k === 'ex') { if (ST.view !== 'ask') setView('ask'); ask(v); }
    else if (k === 'askclear') { ST.ask.history = []; render(); }
  }
  function onInput(e) {
    const t = e.target; if (!t.dataset) return;
    if (t.dataset.in === 'q') { ST.q = t.value; ST.shown = 40; if (!t.__composing) render(); }
  }
  function onChange(e) {
    const t = e.target; if (!t.dataset) return;
    if (t.dataset.in === 'date') { ST.date = t.value; render(); }
    else if (t.dataset.in === 'period') { ST.period = t.value; render(); }
    else if (t.dataset.in === 'imp') { ST.imp = t.checked; render(); }
    else if (t.dataset.in === 'sort') { ST.sort = t.value; render(); }
  }
  let _wired = false;
  function wire() {
    if (_wired) return; const root = $('inRoot'); if (!root) return; _wired = true;
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    root.addEventListener('compositionstart', e => { e.target.__composing = true; });
    root.addEventListener('compositionend', e => { e.target.__composing = false; onInput(e); });
    root.addEventListener('submit', e => { if (e.target.matches('[data-in="askform"]')) { e.preventDefault(); const t = $('inAskQ'); const q = t ? t.value : ''; ask(q); } });
    root.addEventListener('keydown', e => { if (e.target.id === 'inAskQ' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(e.target.value); } });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('inModal')) { closeArticle(); e.stopPropagation(); } }, true);
  }
  window.initIndustryNewsTab = function () { wire(); render(); Data.load(false).then(render); };
  window.industryNewsReload = function () { return Data.load(true).then(render); };
  window.industryNews = { state: ST, data: Data, pickForQuestion, trendData, linkData, open: openArticle, facet, setView };
})();
