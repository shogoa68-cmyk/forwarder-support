// サブコン・お客様の「ニュース」（チーム共有）
//   新着ニュース・事務所移転・担当変更などを日付つきで 1 件ずつ記録し、時系列（新しい順）で見られる。
//   マスター管理の詳細（サブコン＝「📰 ニュース」欄／お客様＝タブ「ニュース」）と、一覧の印「📰 N件」から使う。
//   保存先：master_news（docs/sql/master-news.sql を Supabase で実行する前提。未実行でも他の機能には影響しない）
(function () {
  'use strict';

  const TABLE = 'master_news';
  const KINDS = {
    news:    { label: '新着ニュース', icon: '📰' },
    move:    { label: '事務所移転',   icon: '🏢' },
    contact: { label: '担当変更',     icon: '👤' },
    org:     { label: '社名・組織の変更', icon: '🔄' },
    terms:   { label: '取引条件の変更', icon: '📑' },
    internal:{ label: '社内連絡',     icon: '📣' },   // 2026-12 追加（社内向けの連絡・周知）
    meeting: { label: '面談',         icon: '🤝' },   // 2026-12 追加（訪問・来社・オンラインなどの面談の記録。SQL docs/sql/master-news-meeting.sql）
    other:   { label: 'その他',       icon: '📌' },
  };
  // 「面談」を選んだとき、くわしい内容が空なら書く項目のひな形を入れる（だれと会ったか・次にやることを書き忘れないように）
  const MEETING_TPL = '先方：\n当社：\nやり方：訪問／来社／オンライン／電話\n話したこと：\nわかったこと（物量・ほかの業者・決める人・困りごと）：\n次にやること（だれが・いつまでに）：';
  window.mnMeetingTemplate = function (kindSel, bodyEl) {
    if (!kindSel || !bodyEl) return;
    if (kindSel.value === 'meeting' && !String(bodyEl.value || '').trim()) { bodyEl.value = MEETING_TPL; bodyEl.rows = Math.max(bodyEl.rows || 2, 6); }
    else if (kindSel.value !== 'meeting' && bodyEl.value === MEETING_TPL) bodyEl.value = '';
  };
  const RECENT_DAYS = 30;   // この日数以内のニュースは一覧で「新着」の印

  function _c()  { return typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null; }
  function _me() { const u = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null; return u ? (u.email || '') : ''; }
  function _cloud() { return !!_c() && !!_me(); }
  const _esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function _toast(msg, type, ms) { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(msg, type || 'success', ms || 3200); }
  const _who = email => (typeof window._nameFor === 'function' ? window._nameFor(email) : String(email || '').split('@')[0]);
  const _today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const _ymd = s => String(s || '').replace(/-/g, '/');
  const _safeUrl = u => /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '';

  let _items = [], _loaded = false, _missing = false, _loading = null;
  // 業界ニュースの記事を「関係ない」にした記録（master_news_dismiss）。表が無いときは _disMissing
  let _dis = [], _disMissing = false;
  const DIS = 'master_news_dismiss';

  window.mnLoad = async function (force) {
    if (!_cloud()) return false;
    if (_loaded && !force) return true;
    if (_loading) return _loading;
    _loading = (async () => {
      const [{ data, error }, dis] = await Promise.all([
        _c().from(TABLE).select('*').order('news_date', { ascending: false }).order('created_at', { ascending: false }),
        (() => { try { return Promise.resolve(_c().from(DIS).select('field,name,article_id').limit(5000)).catch(e => ({ error: e })); } catch (e) { return { error: e }; } })(),
      ]);
      _loading = null;
      if (dis && dis.error) { _disMissing = true; _dis = []; } else { _disMissing = false; _dis = (dis && dis.data) || []; }
      if (error) {
        if (/relation|does not exist|schema cache|not find|permission denied/i.test(error.message || '')) _missing = true;
        _items = []; return false;
      }
      _missing = false; _items = data || []; _loaded = true; return true;
    })();
    return _loading;
  };
  window.mnIsLoaded = () => _loaded;

  // 名前は別名・表記ゆれを代表名にそろえて照合する
  const _canon = (field, name) => {
    const v = String(name || '').trim();
    return v && field !== 'other' && typeof window.nameCanon === 'function' ? (window.nameCanon(field, v) || v) : v;
  };
  const _sorted = a => a.slice().sort((x, y) => String(y.news_date).localeCompare(String(x.news_date)) || String(y.created_at).localeCompare(String(x.created_at)));
  window.mnFor = (field, name) => { const co = _canon(field, name); return _sorted(_items.filter(n => n.field === field && _canon(field, n.name) === co)); };
  // 一覧用：件数・最新の 1 件・新着（RECENT_DAYS 以内）かどうか
  window.mnStats = function (field, name) {
    const list = window.mnFor(field, name);
    if (!list.length) return { n: 0 };
    const latest = list[0], t = new Date(latest.news_date + 'T00:00:00').getTime();
    return { n: list.length, latest, recent: !isNaN(t) && (Date.now() - t) <= RECENT_DAYS * 86400000 };
  };

  async function _write(fn, okMsg) {
    if (!_cloud()) { _toast('🔒 ニュースの登録にはログインが必要です', 'warn'); return false; }
    if (_missing) { _toast('⚠️ ニュースの保存先（master_news）が未作成です。docs/sql/master-news.sql を実行してください', 'warn', 7000); return false; }
    const { error } = await fn(_c().from(TABLE));
    if (error) {
      if (/article_id/i.test(error.message || '')) { _toast(_SQL_MSG, 'warn', 7000); return false; }
      if (/duplicate key|uq_master_news_article/i.test(error.message || '')) { await window.mnLoad(true); return true; }
      if (/relation|does not exist|schema cache|not find/i.test(error.message || '')) _missing = true;
      _toast('⚠️ ニュースを保存できませんでした：' + (error.message || error), 'warn', 7000);
      return false;
    }
    await window.mnLoad(true);
    if (okMsg) _toast(okMsg);
    return true;
  }
  window.mnSave = function (r) {
    const title = String(r.title || '').trim();
    if ((!r.name && r.field !== 'other') || !title) { _toast('ニュースの見出しを入力してください', 'warn'); return Promise.resolve(false); }
    const url = String(r.url || '').trim();
    if (url && !_safeUrl(url)) { _toast('リンクは http:// または https:// で始まる URL を入れてください', 'warn'); return Promise.resolve(false); }
    const row = { kind: KINDS[r.kind] ? r.kind : 'news', news_date: /^\d{4}-\d{2}-\d{2}$/.test(r.news_date || '') ? r.news_date : _today(), title,
      body: String(r.body || '').trim() || null, url: url || null, updated_by: _me(), updated_at: new Date().toISOString() };
    if (r.id) return _write(t => t.update(row).eq('id', r.id), '✅ ニュースを更新しました');
    const ins = Object.assign(row, { field: r.field, name: _canon(r.field, r.name || ''), created_by: _me() });
    if (r.article_id) ins.article_id = r.article_id;
    return _write(t => t.insert(ins), r.okMsg || '✅ ニュースを登録しました');
  };

  // ---- 業界ニュースの記事を会社のニュースに残す／関係ないにする（2026-12・docs/sql/master-news-articles.sql） ----
  const _SQL_MSG = '⚠️ 記事を残すための準備（docs/sql/master-news-articles.sql）がまだです。管理者に実行を頼んでください';
  window.mnPinnedIds = (field, name) => new Set(window.mnFor(field, name).map(n => n.article_id).filter(Boolean));
  window.mnDismissedIds = (field, name) => { const co = _canon(field, name); return new Set(_dis.filter(d => d.field === field && _canon(field, d.name) === co).map(d => d.article_id)); };
  // a＝業界ニュースの記事（id・pub_date・title）。残すのは見出し・日付・記事の id だけ（有料記事の本文・要約は写さない）
  window.mnPinArticle = async function (field, name, a) {
    if (!a || !a.id) return false;
    if (window.mnPinnedIds(field, name).has(a.id)) return true;
    return window.mnSave({ field, name, kind: 'news', news_date: a.pub_date, title: a.title, article_id: a.id, okMsg: '📌 ニュースに残しました' });
  };
  async function _disWrite(fn, okMsg) {
    if (!_cloud()) { _toast('🔒 ログインが必要です', 'warn'); return false; }
    if (_disMissing) { _toast(_SQL_MSG, 'warn', 7000); return false; }
    const { error } = await fn(_c().from(DIS));
    if (error) {
      if (/relation|does not exist|schema cache|not find/i.test(error.message || '')) { _disMissing = true; _toast(_SQL_MSG, 'warn', 7000); }
      else _toast('⚠️ 保存できませんでした：' + (error.message || error), 'warn', 7000);
      return false;
    }
    await window.mnLoad(true);
    if (okMsg) _toast(okMsg);
    return true;
  }
  window.mnDismissArticle = (field, name, id) => _disWrite(t => t.insert({ field, name: _canon(field, name), article_id: id, dismissed_by: _me() }), '候補から外しました（チームの全員に出なくなります）');
  window.mnUndismissArticle = (field, name, id) => _disWrite(t => t.delete().eq('field', field).eq('name', _canon(field, name)).eq('article_id', id), '候補に戻しました');
  window.mnDelete = id => _write(t => t.delete().eq('id', id), 'ニュースを削除しました');

  // ---- 表示 ----
  function _itemHtml(n) {
    if (n.article_id) {
      return `<div class="mn-item mn-k-paper"><div class="mn-date">${_esc(_ymd(n.news_date))}</div>` +
        `<div class="mn-main"><div class="mn-head"><span class="mn-badge mn-badge-paper">📰 業界紙から</span><span class="mn-title">${_esc(n.title)}</span></div>` +
        (n.body ? `<div class="mn-body">${_esc(n.body)}</div>` : '') +
        `<div class="mn-meta">残した人：${_esc(_who(n.created_by))}</div></div>` +
        `<div class="mn-btns"><button type="button" data-mn="read" data-id="${_esc(n.article_id)}">記事を読む</button><button type="button" data-mn="unpin" data-id="${_esc(n.id)}">外す</button></div></div>`;
    }
    const k = KINDS[n.kind] || KINDS.other;
    const url = _safeUrl(n.url);
    const meta = ['登録：' + _esc(_who(n.created_by))].concat(n.updated_by && n.updated_by !== n.created_by ? ['更新：' + _esc(_who(n.updated_by))] : []).join(' ／ ');
    return `<div class="mn-item mn-k-${_esc(n.kind)}"><div class="mn-date">${_esc(_ymd(n.news_date))}</div>` +
      `<div class="mn-main"><div class="mn-head"><span class="mn-badge mn-badge-${_esc(n.kind)}">${k.icon} ${_esc(k.label)}</span><span class="mn-title">${_esc(n.title)}</span></div>` +
      (n.body ? `<div class="mn-body">${_esc(n.body)}</div>` : '') +
      (url ? `<div class="mn-link"><a href="${_esc(url)}" target="_blank" rel="noopener noreferrer">🔗 ${_esc(url.length > 60 ? url.slice(0, 60) + '…' : url)}</a></div>` : '') +
      `<div class="mn-meta">${meta}</div></div>` +
      `<div class="mn-btns"><button type="button" data-mn="edit" data-id="${_esc(n.id)}">編集</button><button type="button" data-mn="del" data-id="${_esc(n.id)}">削除</button></div></div>`;
  }
  // 📅 カレンダーの面談の予定から［📝 記録を書く］で来たとき（js/cal-meeting.js が window.__mnPrefill に入れる）：
  // 種類「🤝 面談」・面談の日・見出し・ひな形を入れた状態で入力欄を出す（同じ会社のときだけ・1 回だけ使う）
  function _takePrefill(ctx) {
    const p = window.__mnPrefill;
    if (!p || ctx.editId || p.field !== ctx.field || Date.now() - (p.at || 0) > 120000) return null;
    if (_canon(ctx.field, p.name) !== _canon(ctx.field, ctx.name)) return null;
    window.__mnPrefill = null;
    return p;
  }
  function _formHtml(ctx) {
    const edit = ctx.editId ? _items.find(n => n.id === ctx.editId) : null;
    const pre = edit ? null : _takePrefill(ctx);
    const kind = edit ? edit.kind : (pre ? 'meeting' : 'news');
    const kOpts = Object.keys(KINDS).map(k => `<option value="${k}"${kind === k ? ' selected' : ''}>${KINDS[k].icon} ${KINDS[k].label}</option>`).join('');
    return `<div class="mn-form${pre ? ' mn-form-from-meet' : ''}">` + (pre ? '<div class="mn-form-pre">🗓 面談の予定から：見出しとひな形を入れました。話したことを書いて［＋ ニュースを追加］で残します。</div>' : '') +
      `<div class="mn-form-row"><label>日付<input type="date" class="mn-f-date" value="${_esc(edit ? edit.news_date : (pre ? pre.date : _today()))}"></label>` +
      `<label>種類<select class="mn-f-kind">${kOpts}</select></label></div>` +
      `<input type="text" class="mn-f-title" placeholder="見出し（例：本社を新宿へ移転／営業担当が田中さんに変更）" value="${_esc(edit ? edit.title : (pre ? pre.title : ''))}">` +
      `<textarea class="mn-f-body" rows="${pre ? 7 : 2}" placeholder="詳しい内容（任意：新しい住所・前任者・連絡先など）">${_esc(edit ? edit.body || '' : (pre ? pre.body : ''))}</textarea>` +
      `<input type="text" class="mn-f-url" placeholder="参考リンク（任意：https://…）" value="${_esc(edit ? edit.url || '' : '')}">` +
      `<div class="mn-form-actions"><button type="button" class="mn-save" data-mn="save">${edit ? '💾 更新' : '＋ ニュースを追加'}</button>` +
      (edit ? '<button type="button" data-mn="cancel">やめる</button>' : '') + `</div></div>`;
  }
  function _paint(el) {
    const ctx = el._mn;
    let h = '';
    if (!_cloud()) h = '<div class="mn-empty">ログインすると、ニュースを見たり登録したりできます。</div>';
    else if (_missing) h = '<div class="mn-empty">ニュースの保存先が未作成です。<code>docs/sql/master-news.sql</code> を Supabase で実行してください。</div>';
    else {
      const list = window.mnFor(ctx.field, ctx.name);
      h += list.length ? '<div class="mn-timeline">' + list.map(_itemHtml).join('') + '</div>'
        : '<div class="mn-empty">まだニュースはありません。新着情報・事務所の移転・担当の変更などを、日付とともに残しておけます。</div>';
      h += _formHtml(ctx);
      h = '<div class="mn-meet-slot"></div><div class="mn-cands-slot"></div><div class="mn-asks-slot"></div>' + h;
    }
    el.innerHTML = h;
    _fillCands(el);
    // 📅 カレンダーの面談の予定のうち、この会社につないだもの（js/cal-meeting.js）
    const meet = el.querySelector('.mn-meet-slot');
    if (meet && window.CalMeet && ['sv', 'customer', 'agent'].includes(ctx.field)) window.CalMeet.mountMaster(meet, ctx.field, ctx.name);
    // 業界ニュースの質問のうち、この会社に紐づけたもの（js/news-question-links.js）
    const asks = el.querySelector('.mn-asks-slot');
    if (asks && window.NQL && ['sv', 'customer', 'agent'].includes(ctx.field)) window.NQL.mountMaster(asks, ctx.field, ctx.name);
  }
  // ---- 業界紙の候補（記事に社名が出たもの）。📌 残す／✕ 関係ない／記事を読む ----
  const _CAND_N = 5;
  let _matSub = null;
  const _api = () => window.industryNews;
  async function _fillCands(el) {
    const ctx = el._mn, slot = el.querySelector('.mn-cands-slot');
    // 業界ニュースのプログラムはあとから読む組（lazy-load.js の industry）。まだなら読んでから
    if (slot && !_api() && typeof window.lazyLoad === 'function' && ['sv', 'customer', 'agent'].includes(ctx.field)) { try { await window.lazyLoad('industry'); } catch (e) { } }
    if (!slot || !_api() || typeof _api().articlesForCompany !== 'function' || !['sv', 'customer', 'agent'].includes(ctx.field)) return;
    if (!ctx.cands) {
      // 🤖 自動のタグ・手で入れたタグ（js/master-autotags.js）でも記事を探す
      if (!ctx.candsP) ctx.candsP = (window.MAT ? window.MAT.collect(ctx.field, ctx.name).catch(() => []) : Promise.resolve([]))
        .then(tags => { ctx.tags = tags || []; return _api().articlesForCompany(ctx.field, ctx.name, { tags: ctx.tags }); })
        .then(r => { ctx.cands = r.state === 'ok' ? r.items : []; }).catch(() => { ctx.cands = []; });
      await ctx.candsP;
    }
    const s2 = el.querySelector('.mn-cands-slot'); if (!s2) return;
    s2.innerHTML = _candsHtml(ctx);
  }
  function _candsHtml(ctx) {
    const pinned = window.mnPinnedIds(ctx.field, ctx.name), dis = window.mnDismissedIds(ctx.field, ctx.name);
    const open = (ctx.cands || []).filter(it => !pinned.has(it.a.id) && !dis.has(it.a.id));
    const gone = (ctx.cands || []).filter(it => dis.has(it.a.id) && !pinned.has(it.a.id));
    const chips = window.MAT ? window.MAT.chipsHtml(ctx.tags, ctx.field, ctx.name) : '';
    if (!open.length && !gone.length) return chips ? '<section class="mn-cands" aria-label="業界紙の候補"><div class="mn-cands-h">🔎 業界紙の候補<small>社名と下の手がかりで探しましたが、いまは候補がありません</small></div>' + chips + '</section>' : '';
    const shown = ctx.candAll ? open : open.slice(0, _CAND_N);
    const li = it => {
      const a = it.a;
      return `<li class="mn-cand"><div class="mn-cand-d">${_esc(_ymd(a.pub_date))}${a.importance === 3 ? ' ・ <b class="mn-cand-hot">🔥 要注目</b>' : ''}</div>` +
        `<div class="mn-cand-t">${_esc(a.title)}</div><span class="mn-cand-why">${_esc(it.why)}</span>` +
        `<div class="mn-cand-btns"><button type="button" class="mn-pin" data-mn="pin" data-id="${_esc(a.id)}">📌 ニュースに残す</button>` +
        `<button type="button" data-mn="dismiss" data-id="${_esc(a.id)}">✕ 関係ない</button>` +
        `<button type="button" data-mn="read" data-id="${_esc(a.id)}">記事を読む</button></div></li>`;
    };
    return '<section class="mn-cands" aria-label="業界紙の候補">' +
      (open.length ? `<div class="mn-cands-h">🔎 業界紙の候補 <b>${open.length}</b> 本<small>業界ニュースの記事に社名か下の手がかり（タグ）が出たもの（直近 180 日）。残すか、関係ないかを決めてください</small></div>` + chips +
        `<ul class="mn-cand-list">${shown.map(li).join('')}</ul>` +
        (open.length > shown.length ? `<button type="button" class="mn-cand-more" data-mn="cmore">ほか ${open.length - shown.length} 本を見る</button>` : '')
        : '<div class="mn-cands-h">🔎 業界紙の候補<small>いまは決めていない候補はありません</small></div>' + chips) +
      (gone.length ? `<details class="mn-dis"><summary>✕ 関係ないにした記事 ${gone.length} 本</summary><ul>` +
        gone.map(it => `<li><span>${_esc(_ymd(it.a.pub_date))} ${_esc(it.a.title)}</span><button type="button" data-mn="undis" data-id="${_esc(it.a.id)}">候補に戻す</button></li>`).join('') + '</ul></details>' : '') +
      '</section>';
  }
  function _repaintCands(el) { const slot = el.querySelector('.mn-cands-slot'); if (slot && el._mn.cands) slot.innerHTML = _candsHtml(el._mn); }
  function _handle(el, ev) {
    const b = ev.target.closest('[data-mn]');
    if (!b || !el.contains(b)) return;
    const act = b.dataset.mn, id = b.dataset.id, ctx = el._mn;
    const done = ok => { if (ok) ctx.editId = null; _paint(el); if (ctx.onChange) ctx.onChange(); };
    const art = () => (ctx.cands || []).map(it => it.a).find(a => a.id === id);
    if (act === 'pin' || act === 'dismiss' || act === 'undis') {
      if (b.disabled) return; b.disabled = true;
      const p = act === 'pin' ? window.mnPinArticle(ctx.field, ctx.name, art())
        : act === 'dismiss' ? window.mnDismissArticle(ctx.field, ctx.name, id) : window.mnUndismissArticle(ctx.field, ctx.name, id);
      p.then(ok => { if (!ok) { b.disabled = false; return; } if (act === 'pin') done(true); else _repaintCands(el); });
      return;
    }
    if (act === 'cmore') { ctx.candAll = true; _repaintCands(el); return; }
    if (act === 'read') {
      if (!window.industryNews) return;
      const go = () => { if (typeof window.statsCloseMasterDetail === 'function') window.statsCloseMasterDetail(); window.industryNews.openFromOutside(id); };
      go(); return;
    }
    if (act === 'unpin') {
      const n = _items.find(x => x.id === id);
      const run = () => window.mnDelete(id).then(done);
      const lines = ['「' + (n ? n.title.slice(0, 40) : '') + '」をこの会社のニュースから外します。', '記事そのものは業界ニュースに残り、候補にもう一度出ます。'];
      if (typeof window.uiConfirm === 'function') window.uiConfirm({ title: 'この記事をニュースから外しますか？', lines, okLabel: '外す' }).then(ok => { if (ok) run(); });
      else if (confirm(lines.join('\n'))) run();
      return;
    }
    if (act === 'save') {
      window.mnSave({ id: ctx.editId, field: ctx.field, name: ctx.name, kind: el.querySelector('.mn-f-kind').value, news_date: el.querySelector('.mn-f-date').value,
        title: el.querySelector('.mn-f-title').value, body: el.querySelector('.mn-f-body').value, url: el.querySelector('.mn-f-url').value }).then(done);
    } else if (act === 'edit') { ctx.editId = id; _paint(el); const f = el.querySelector('.mn-f-title'); if (f) f.focus(); }
    else if (act === 'cancel') { ctx.editId = null; _paint(el); }
    else if (act === 'del') {
      const n = _items.find(x => x.id === id);
      const go = () => window.mnDelete(id).then(done);
      if (typeof window.uiConfirm === 'function') window.uiConfirm({ title: 'このニュースを削除しますか？', lines: ['「' + (n ? n.title.slice(0, 40) : '') + '」を削除します。元に戻せません。'], okLabel: '削除する', danger: true }).then(ok => { if (ok) go(); });
      else if (confirm('このニュースを削除しますか？')) go();
    }
  }
  // マスター管理の詳細に、そのサブコン／お客様のニュース（時系列）と追加フォームを出す
  window.mnMountPanel = async function (el, field, name, onChange) {
    if (!el) return;
    el._mn = { field, name: String(name || '').trim(), editId: null, onChange: onChange || (() => { if (typeof window.statsRefreshMasterList === 'function') window.statsRefreshMasterList(); }) };
    if (!el._mnBound) {
      el.addEventListener('click', ev => _handle(el, ev));
      el.addEventListener('change', ev => { if (ev.target.matches('.mn-f-kind')) window.mnMeetingTemplate(ev.target, el.querySelector('.mn-f-body')); });
      el._mnBound = true;
    }
    // 🤖 タグを外したら、開いている同じ会社のニュースタブの候補を探し直す
    if (window.MAT && !_matSub) _matSub = window.MAT.onChange((f, n) => {
      document.querySelectorAll('.mn-cands-slot').forEach(sl => {
        let p = sl.parentElement; while (p && !p._mn) p = p.parentElement;
        if (p && p._mn.field === f && p._mn.name === n) { p._mn.cands = null; p._mn.candsP = null; _fillCands(p); }
      });
    });
    el.innerHTML = '<div class="mn-empty">読み込み中…</div>';
    await window.mnLoad();
    if (document.body.contains(el)) _paint(el);
  };
  window.MN_KINDS = KINDS;
  // 情報共有タブ「ニュースの投稿」（js/news-feed.js）用：全件（新しい順）・保存先の有無
  window.mnAll = () => _sorted(_items);
  window.mnIsMissing = () => _missing;
})();
