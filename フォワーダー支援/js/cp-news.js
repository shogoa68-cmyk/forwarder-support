/* cp-news.js — 📰 サイバーポートの最新情報（報道記事の要約・時系列の年表・マニュアル／セミナー資料の一覧・質問）
 *
 * 置き場所は 2 つ（中身は同じ部品）：
 *   ① 🚢 サイバーポート画面のタブ「📰 最新情報」（js/cp-test.js が mount する）
 *   ② 📰 業界ニュース分析の「調べる → 🚢 サイバーポート」（js/industry-news.js が mount する）
 * 保存先は業界ニュースと同じ表 news_articles の source='cp' の行（docs/sql/industry-news.sql・SQL の追加なし）。
 *   section で 3 種類に分ける：'記事'（報道記事の要約）／'年表'（時系列管理表の 1 行）／'資料'（マニュアル・セミナー・API 資料）。
 * 取り込みは /ingest-cp（.claude/commands/ingest-cp.md）＝毎朝の業界ニュースの取り込みのあとに続けて実行する。
 * 読むだけ（画面から書き込みはしない）。質問は業界ニュースと同じ Edge Function news-ask に、選んだ記事の id だけを送る。
 */
(function () {
  'use strict';
  const KINDS = [
    { k: 'news', sec: '記事', l: '📰 最新記事' },
    { k: 'timeline', sec: '年表', l: '🗓 年表' },
    { k: 'material', sec: '資料', l: '📚 資料' },
    { k: 'ask', sec: '', l: '💬 質問' },
  ];
  const COLS = 'id,source,pub_date,edition,section,title,summary,points,sales_angle,importance,url,drive_url';
  const CACHE_MS = 5 * 60 * 1000;
  const ST = { state: 'idle', rows: [], err: '', loadedAt: 0, loading: null, view: 'news', q: '', open: '', shown: 30, ask: { busy: false, q: '', res: null } };
  const mounts = new Set();

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => /^https?:\/\//i.test(String(u || '')) && !(window.isUnsafeUrl && window.isUnsafeUrl(u)) ? String(u) : '';
  const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s+/g, '');
  const lines = s => String(s || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
  const ym = d => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[1] + '年' + (+m[2]) + '月' : ''; };
  const md = d => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[1] + '/' + (+m[2]) + '/' + (+m[3]) : ''; };
  const kindOf = r => (KINDS.find(k => k.sec && k.sec === r.section) || KINDS[0]).k;

  const Data = {
    client() { return typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null; },
    user() { return typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null; },
    async load(force) {
      if (!force && ST.loadedAt && Date.now() - ST.loadedAt < CACHE_MS) return;
      if (ST.loading) return ST.loading;
      ST.loading = (async () => {
        const c = Data.client();
        if (!c || !Data.user()) { ST.state = 'login'; return; }
        ST.state = ST.rows.length ? ST.state : 'loading'; paintAll();
        const r = await c.from('news_articles').select(COLS).eq('source', 'cp').order('pub_date', { ascending: false }).limit(1500);
        if (r.error) { ST.state = /relation|does not exist|schema cache|PGRST205|42P01/i.test(String(r.error.message || r.error.code || '')) ? 'missing' : 'error'; ST.err = r.error.message || String(r.error); return; }
        ST.rows = (r.data || []).filter(x => x.source === 'cp' || x.source == null).map(x => ({ ...x, points: Array.isArray(x.points) ? x.points : [] }));
        ST.state = ST.rows.length ? 'ok' : 'empty';
        ST.loadedAt = Date.now();
      })().catch(e => { ST.state = 'error'; ST.err = String(e && e.message || e); }).finally(() => { ST.loading = null; paintAll(); });
      return ST.loading;
    },
  };

  function hay(r) { return norm([r.title, r.summary, r.sales_angle, (r.points || []).join(' '), r.edition, r.section].join(' ')); }
  function match(r) {
    const ws = String(ST.q || '').split(/[\s　]+/).map(norm).filter(Boolean);
    if (!ws.length) return true;
    const h = hay(r); return ws.every(w => h.includes(w));
  }
  function rowsOf(k) { return ST.rows.filter(r => kindOf(r) === k && match(r)); }
  // 質問の根拠にする記事を選ぶ（質問の 2 文字のかたまりの一致が多いもの。記事＞資料＞年表の順に少し重みを付ける）
  function pickForQuestion(q, n) {
    const t = norm(q).replace(/[?？。、,.!！「」『』（）()]/g, '');
    const grams = new Set(); for (let i = 0; i < t.length - 1; i++) grams.add(t.slice(i, i + 2));
    const w = { news: 1.2, material: 1.1, timeline: 1 };
    return ST.rows.map(r => { const h = hay(r); let s = 0; grams.forEach(g => { if (h.includes(g)) s++; }); return { r, s, sc: s * (w[kindOf(r)] || 1) }; })
      .filter(x => x.s >= Math.max(2, Math.min(4, grams.size * 0.15))).sort((a, b) => b.sc - a.sc || String(b.r.pub_date).localeCompare(String(a.r.pub_date))).slice(0, n).map(x => x.r);
  }

  // ---------- 描く ----------
  function linksHtml(r) {
    const u = safeUrl(r.url), d = safeUrl(r.drive_url);
    return (u ? '<a class="cpn-link" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + (kindOf(r) === 'news' ? '記事を開く' : 'ページを開く') + ' ↗</a>' : '') +
      (d ? '<a class="cpn-link" href="' + esc(d) + '" target="_blank" rel="noopener noreferrer">📄 ドライブで開く ↗</a>' : '');
  }
  function detailHtml(r) {
    const ls = lines(r.summary);
    return '<div class="cpn-detail">' +
      (ls.length ? '<ul class="cpn-sum">' + ls.map(s => '<li>' + esc(s) + '</li>').join('') + '</ul>' : '') +
      ((r.points || []).length ? '<div class="cpn-dh">要点</div><ul class="cpn-pts">' + r.points.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul>' : '') +
      (r.sales_angle ? '<div class="cpn-dh">実務での使い方</div><p class="cpn-angle">' + esc(r.sales_angle) + '</p>' : '') +
      '<div class="cpn-links">' + linksHtml(r) + (kindOf(r) !== 'timeline' ? '<button type="button" class="cpn-mini" data-cpn="askabout" data-id="' + esc(r.id) + '">💬 これについて質問する</button>' : '') + '</div></div>';
  }
  function itemHtml(r) {
    const open = ST.open === r.id, k = kindOf(r), first = lines(r.summary)[0] || '';
    const date = k === 'timeline' ? ym(r.pub_date) : md(r.pub_date);
    return '<li class="cpn-item' + (open ? ' is-open' : '') + (r.importance >= 3 ? ' is-hot' : '') + '">' +
      '<button type="button" class="cpn-row" data-cpn="open" data-id="' + esc(r.id) + '" aria-expanded="' + open + '">' +
      '<span class="cpn-date">' + esc(date) + '</span>' +
      '<span class="cpn-main"><span class="cpn-t">' + (r.importance >= 3 && k === 'news' ? '<span class="cpn-hot">要注目</span>' : '') + esc(r.title) + '</span>' +
      (first && !open ? '<span class="cpn-s">' + esc(first) + '</span>' : '') + '</span>' +
      (r.edition ? '<span class="cpn-tag">' + esc(r.edition) + '</span>' : '') +
      '<span class="cpn-go" aria-hidden="true">' + (open ? '▾' : '▸') + '</span></button>' +
      (open ? detailHtml(r) : '') + '</li>';
  }
  function listHtml(rows, groupBy) {
    if (!rows.length) return '<div class="cpn-empty">' + (ST.q ? '「' + esc(ST.q) + '」に当てはまるものはありません。' : 'まだ入っていません。') + '</div>';
    const shown = rows.slice(0, ST.shown);
    let html = '';
    if (groupBy) {
      const g = new Map(); shown.forEach(r => { const key = groupBy(r); if (!g.has(key)) g.set(key, []); g.get(key).push(r); });
      g.forEach((rs, key) => { html += '<h3 class="cpn-gh">' + esc(key) + ' <span class="cpn-n">' + rs.length + '</span></h3><ul class="cpn-list">' + rs.map(itemHtml).join('') + '</ul>'; });
    } else html = '<ul class="cpn-list">' + shown.map(itemHtml).join('') + '</ul>';
    if (rows.length > ST.shown) html += '<button type="button" class="cpn-more" data-cpn="more">さらに表示（残り ' + (rows.length - ST.shown) + ' 件）</button>';
    return html;
  }
  function askHtml() {
    const A = ST.ask, res = A.res;
    const byId = new Map(ST.rows.map(r => [r.id, r]));
    let out = '';
    if (A.busy) out = '<div class="cpn-ans is-busy">記事・資料を読んで答えを作っています…（10〜30 秒ほど）</div>';
    else if (res && !res.ok) out = '<div class="cpn-ans is-err">⚠️ ' + esc(res.message || '答えを受け取れませんでした') + (res.related && res.related.length ? '<div class="cpn-dh">関係しそうなもの</div><ul class="cpn-list">' + res.related.map(itemHtml).join('') + '</ul>' : '') + '</div>';
    else if (res && res.ok) {
      const src = (res.sources || []).map(id => byId.get(id)).filter(Boolean);
      out = '<div class="cpn-ans"><div class="cpn-ans-t">' + lines(res.answer).map(s => '<p>' + esc(s) + '</p>').join('') + '</div>' +
        (src.length ? '<div class="cpn-dh">根拠にした記事・資料</div><ul class="cpn-list">' + src.map(itemHtml).join('') + '</ul>' : '') +
        ((res.followups || []).length ? '<div class="cpn-fu">' + res.followups.map(f => '<button type="button" class="cpn-mini" data-cpn="fu" data-q="' + esc(f) + '">' + esc(f) + '</button>').join('') + '</div>' : '') + '</div>';
    }
    return '<div class="cpn-ask"><p class="cpn-note">サイバーポートの記事・年表・資料のうち、質問に関係しそうなもの（10 件まで）を AI に読ませて答えます。答えはチームの質問（業界ニュースの「📚 チームの質問」）にも残ります。答えはまちがえることがあるので、大事な判断の前は元の記事・資料で確かめてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></p>' +
      '<textarea id="cpnAskQ" class="cpn-input cpn-ta" rows="3" maxlength="400" placeholder="例）CONPAS の予約はどの港で必須になった？／サイバーポートの API で何が取れる？"' + (A.busy ? ' disabled' : '') + '>' + esc(A.q) + '</textarea>' +
      '<div class="cpn-askbar"><button type="button" class="cpn-btn is-pri" data-cpn="ask"' + (A.busy ? ' disabled' : '') + '>質問する</button></div>' + out + '</div>';
  }
  function bodyHtml() {
    if (ST.state === 'login') return '<div class="cpn-empty">ログインすると見られます。</div>';
    if (ST.state === 'loading' || ST.state === 'idle') return '<div class="cpn-empty">読み込み中です…</div>';
    if (ST.state === 'missing') return '<div class="cpn-empty">保存先の準備がまだです（管理者が docs/sql/industry-news.sql を Supabase で実行すると使えます）。</div>';
    if (ST.state === 'error') return '<div class="cpn-empty">読み込めませんでした：' + esc(ST.err) + '</div>';
    if (ST.state === 'empty') return '<div class="cpn-empty"><b>まだサイバーポートの情報が入っていません。</b><br>Google ドライブの「サイバーポート」フォルダに集めた記事・資料を、毎朝の取り込み（/ingest-cp）で読み込むと、ここに並びます。</div>';
    if (ST.view === 'ask') return askHtml();
    if (ST.view === 'timeline') return '<p class="cpn-note">国交省のサイバーポートの新機能・資料・API の公開を、時系列の管理表から並べています（新しい順）。</p>' + listHtml(rowsOf('timeline'), r => (String(r.pub_date || '').slice(0, 4) || '年不明') + '年');
    if (ST.view === 'material') return '<p class="cpn-note">マニュアル・API の資料・セミナー資料の一覧です。「ドライブで開く」で元のファイルを見られます。</p>' + listHtml(rowsOf('material'), r => r.edition || 'その他');
    return '<p class="cpn-note">サイバーポート・CONPAS などの報道記事を AI が要約しています（新しい順）。題名を押すと中身が開きます。</p>' + listHtml(rowsOf('news'));
  }
  function html(opt) {
    const cnt = k => ST.rows.filter(r => kindOf(r) === k).length;
    const latest = ST.rows.filter(r => kindOf(r) === 'news')[0];
    return '<div class="cpn-root' + (opt.compact ? ' is-compact' : '') + '">' +
      '<div class="cpn-head"><h2 class="cpn-h">📰 サイバーポートの最新情報</h2>' +
      '<span class="cpn-lead">' + (ST.state === 'ok' ? '記事 ' + cnt('news') + '・年表 ' + cnt('timeline') + '・資料 ' + cnt('material') + (latest ? ' ・ 最新の記事 ' + esc(md(latest.pub_date)) : '') : '報道記事・年表・資料をまとめて見られます') + '</span>' +
      '<button type="button" class="cpn-btn is-ic" data-cpn="reload" title="読み直す" aria-label="読み直す"' + (ST.loading ? ' disabled' : '') + '>↻</button></div>' +
      '<div class="cpn-bar"><div class="cpn-seg" role="tablist" aria-label="見るもの">' + KINDS.map(k => '<button type="button" role="tab" class="cpn-tab' + (ST.view === k.k ? ' is-on' : '') + '" data-cpn="view" data-v="' + k.k + '" aria-selected="' + (ST.view === k.k) + '">' + k.l + (k.k !== 'ask' && ST.state === 'ok' ? ' <span class="cpn-n">' + cnt(k.k) + '</span>' : '') + '</button>').join('') + '</div>' +
      (ST.view !== 'ask' && ST.state === 'ok' ? '<input type="search" id="cpnQ" class="cpn-input cpn-q" placeholder="探す（例：CONPAS・API・名古屋）" aria-label="探す" value="' + esc(ST.q) + '">' : '') + '</div>' +
      '<div class="cpn-body">' + bodyHtml() + '</div></div>';
  }

  function paint(el) {
    const opt = el.__cpnOpt || {};
    const f = document.activeElement, keepQ = f && f.id === 'cpnQ' && el.contains(f) ? f.selectionStart : null;
    const ta = el.querySelector('#cpnAskQ'); if (ta) ST.ask.q = ta.value;
    el.innerHTML = html(opt);
    if (keepQ != null) { const q = el.querySelector('#cpnQ'); if (q) { q.focus(); try { q.setSelectionRange(keepQ, keepQ); } catch (e) { } } }
  }
  function paintAll() { mounts.forEach(el => { if (el.isConnected) paint(el); else mounts.delete(el); }); }

  async function doAsk(q) {
    const A = ST.ask; q = String(q || '').trim(); if (!q || A.busy) return;
    A.q = q; A.busy = true; A.res = null; ST.view = 'ask'; paintAll();
    const related = pickForQuestion(q, 10);
    let res;
    if (!related.length) res = { ok: false, message: '質問に関係しそうな記事・資料が見つかりませんでした。言葉を変えてみてください。', related: [] };
    else {
      const post = window.industryNews && window.industryNews.data && window.industryNews.data.post;
      res = post ? await post({ action: 'ask', question: q, ids: related.map(r => r.id), history: [] }) : { ok: false, message: '質問の機能を読み込めませんでした' };
      if (!res.ok) res.related = related;
    }
    A.busy = false; A.res = res; paintAll();
  }

  function wire(el) {
    if (el.__cpnWired) return; el.__cpnWired = true;
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-cpn]'); if (!b || !el.contains(b)) return;
      const a = b.getAttribute('data-cpn');
      if (a === 'view') { ST.view = b.getAttribute('data-v'); ST.shown = 30; ST.open = ''; paintAll(); }
      else if (a === 'open') { const id = b.getAttribute('data-id'); ST.open = ST.open === id ? '' : id; paintAll(); }
      else if (a === 'more') { ST.shown += 30; paintAll(); }
      else if (a === 'reload') Data.load(true);
      else if (a === 'ask') { const t = el.querySelector('#cpnAskQ'); doAsk(t ? t.value : ''); }
      else if (a === 'fu') doAsk(b.getAttribute('data-q'));
      else if (a === 'askabout') { const r = ST.rows.find(x => x.id === b.getAttribute('data-id')); ST.view = 'ask'; ST.ask.res = null; ST.ask.q = r ? '「' + r.title + '」について、' : ''; paintAll(); const t = el.querySelector('#cpnAskQ'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }
    });
    el.addEventListener('input', e => { if (e.target && e.target.id === 'cpnQ') { ST.q = e.target.value; ST.shown = 30; paintAll(); } });
    el.addEventListener('keydown', e => { if (e.target && e.target.id === 'cpnAskQ' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doAsk(e.target.value); } });
  }

  // el に描く（何度呼んでもよい・状態は共有）。opt.compact＝業界ニュースの中など狭い所
  function mount(el, opt) {
    if (!el) return;
    el.__cpnOpt = opt || {};
    mounts.add(el); wire(el); paint(el);
    Data.load(false);
  }
  window.CpNews = { mount, reload: () => Data.load(true), state: ST, pickForQuestion, kindOf, _data: Data };
})();
