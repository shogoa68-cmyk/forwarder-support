/* ai-usage-admin.js — 🤖 AI の使用量（チーム管理の管理者用タブ）と、人ごと・チームの月の上限
 *
 *   ・見るもの：月を選んで、人ごと×機能の回数と料金の目安（RPC ai_usage_admin・管理者だけ）、ここ 6 か月の推移。
 *   ・上限：app_settings の ai_limits＝{"team": 25, "user": 4, "users": {"メール": 6}}（米ドルの目安・空や 0 は上限なし）。
 *           書けるのは管理者だけ（app-settings.sql の RLS）。AI を呼ぶ前に Edge Function（ai-ocr・ai-trainer・news-ask・ops-mail-in）が確かめ、
 *           本人の上限に届くとその人だけ、チームの上限に届くと全員が、来月 1 日まで使えなくなる（自動のメール読み取りはチームの上限だけ）。
 *   ・はじめは上限なし。画面には「おすすめの値」（チーム $25・1 人 $4）を入れておき、［保存］を押すと効き始める。
 *   ・呼び出し：users.js の umOnAuth から auOnAuth(user)、switchUmTab('ai') から auAdminOpen()。
 */
(function () {
  'use strict';

  const SUGGEST = { team: 25, user: 4 };   // 最大 7 人・Claude Console の月の上限 $30 を前提にしたおすすめ（2026-12）
  const ACTION_LABEL = {
    read: '画像を読む', readText: '文を読む', ask: 'AI トレーナー', newsAsk: '記事への質問', term: '用語集の下書き',
    readCard: '名刺', readDates: 'お知らせの日付', readRoute: 'ルート・貨物', readRemarks: 'リマーク', readTasks: '作業の読み取り',
    guessHs: 'HS コードの推測', translateJe: '英訳の下書き', readShipDoc: '船積の書類', readCancel: 'キャンセル規定', factCheck: 'ファクトチェック（チーム）', salesPitch: '営業資料の提案文', readOldQuote: '旧フォーマットの見積書', docCheck: '書類の食い違いチェック',
    mailAi: '届いたメールを読む', mailSummary: '案件のまとめ', mailAsk: 'まとめに質問',
  };

  let _user = null, _admin = false;
  let _month = '', _data = null, _limits = null, _limitsSaved = false, _members = [], _err = '', _loading = false, _busy = false;

  const $ = (id) => document.getElementById(id);
  const db = () => window.SupabaseClient || (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t, ms) => { if (typeof quoteShowToast === 'function') quoteShowToast(m, t, ms); };
  const nm = (e) => (e === 'auto' ? '🤖 自動（メールの読み取りなど）' : (typeof window.cloudNameFor === 'function' && window.cloudNameFor(e)) || String(e || '').split('@')[0] || '—');
  const n0 = (v) => Math.round(+v || 0).toLocaleString('ja-JP');
  function jpy(usd) {
    const r = (window._fxRates && +window._fxRates.USD) || 0;
    return r > 0 ? '（約 ¥' + Math.round((+usd || 0) * r).toLocaleString('ja-JP') + '）' : '';
  }
  const usd = (v) => '$' + (+v || 0).toFixed((+v || 0) < 1 ? 3 : 2);
  const pct = (used, lim) => (lim > 0 ? Math.round((used / lim) * 100) : null);

  // 上限の形をそろえる（Edge Function の logic.ts limitsOf と同じ考え方）
  function normLimits(v) {
    const num = (x) => { const n = Number(x); return isFinite(n) && n > 0 ? n : 0; };
    const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    const users = {};
    if (o.users && typeof o.users === 'object') Object.keys(o.users).forEach((k) => { const n = num(o.users[k]); if (n) users[k.trim().toLowerCase()] = n; });
    return { team: num(o.team), user: num(o.user), users };
  }
  window.auNormLimits = normLimits;
  // ある人の今月の上限（人ごと → 1 人あたり → なし）
  const limitFor = (lim, email) => (lim && (lim.users[String(email || '').toLowerCase()] || lim.user)) || 0;
  window.auLimitFor = limitFor;

  async function load() {
    const c = db(); if (!c || !_admin) return;
    _loading = true; _err = ''; render();
    try {
      const [a, s, m] = await Promise.all([
        c.rpc('ai_usage_admin', { p_month: _month || '' }),
        c.from('app_settings').select('value').eq('key', 'ai_limits').maybeSingle(),
        c.from('allowed_emails').select('email'),
      ]);
      if (a.error) _err = /PGRST202|42883|does not exist|Could not find/i.test((a.error.code || '') + ' ' + (a.error.message || '')) ? 'missing' : (a.error.message || 'error');
      else if (!a.data || !a.data.ok) _err = (a.data && a.data.error) || 'error';
      else { _data = a.data; _month = a.data.month; }
      _limitsSaved = !!(s && !s.error && s.data);
      _limits = _limitsSaved ? normLimits(s.data.value) : null;
      _members = ((m && m.data) || []).map((r) => String(r.email || '').toLowerCase()).filter(Boolean);
    } catch (e) { _err = String((e && e.message) || e); }
    _loading = false; render();
  }

  function trendHtml(months) {
    const max = Math.max(0.0001, ...months.map((x) => +x.usd || 0));
    return '<div class="au-trend">' + months.map((x) => {
      const w = Math.round(((+x.usd || 0) / max) * 100);
      return '<button type="button" class="au-trend-row' + (x.ym === _month ? ' is-cur' : '') + '" data-au="month" data-ym="' + esc(x.ym) + '" title="' + esc(x.ym) + ' を見る">' +
        '<span class="au-trend-ym">' + esc(x.ym.replace('-', '/')) + '</span>' +
        '<span class="au-bar"><span style="width:' + w + '%"></span></span>' +
        '<span class="au-trend-v">' + usd(x.usd) + ' · ' + n0(x.n) + ' 回</span></button>';
    }).join('') + '</div>';
  }

  // 人ごとにまとめる（機能ごとの内訳つき）
  function byPerson(rows) {
    const m = new Map();
    rows.forEach((r) => {
      const k = r.who || '';
      const p = m.get(k) || { who: k, n: 0, usd: 0, acts: [] };
      p.n += +r.n || 0; p.usd += +r.usd || 0; p.acts.push(r);
      m.set(k, p);
    });
    // メンバーで今月まだ使っていない人も並べる（上限を決めやすいように）
    _members.forEach((e) => { if (!m.has(e)) m.set(e, { who: e, n: 0, usd: 0, acts: [] }); });
    return [...m.values()].sort((a, b) => b.usd - a.usd || nm(a.who).localeCompare(nm(b.who), 'ja'));
  }

  function meter(used, lim) {
    const p = pct(used, lim);
    if (p == null) return '<span class="au-nolim">上限なし</span>';
    const cls = p >= 100 ? ' is-over' : p >= 80 ? ' is-warn' : '';
    return '<span class="au-meter' + cls + '"><span class="au-bar"><span style="width:' + Math.min(100, p) + '%"></span></span><b>' + p + '%</b>' + (p >= 100 ? ' 停止中' : p >= 80 ? ' ⚠' : '') + '</span>';
  }

  function render() {
    const pane = $('umAiPane'); if (!pane) return;
    if (!_admin) { pane.innerHTML = ''; return; }
    const isCur = _data && _data.months && _data.months.length && _month === _data.months[_data.months.length - 1].ym;
    const lim = _limits;
    const form = lim || normLimits(SUGGEST);
    let h = '<div class="au-admin">';
    h += '<p class="au-lead">AI（Claude）を使った回数と料金の目安です。料金は公開価格から計算した目安で、失敗した回も入ります。実際の請求は Claude Console で確かめてください。この画面を見られるのは管理者だけです。</p>';
    if (_err === 'missing') { pane.innerHTML = h + '<div class="au-warn">集計の仕組みがまだ入っていません（管理者が docs/sql/ai-usage.sql を Supabase で実行すると出ます）。</div></div>'; return; }
    if (_err) h += '<div class="au-warn">読み込めませんでした：' + esc(_err) + '</div>';
    if (_loading && !_data) { pane.innerHTML = h + '<p class="au-lead">読み込み中…</p></div>'; return; }
    if (_data) {
      const months = _data.months || [];
      const total = (months.find((x) => x.ym === _month) || { usd: 0, n: 0 });
      h += '<div class="au-top">' +
        '<label class="au-month">月 <select data-au="pick">' + months.slice().reverse().map((x) => '<option value="' + esc(x.ym) + '"' + (x.ym === _month ? ' selected' : '') + '>' + esc(x.ym.replace('-', '年') + '月') + '</option>').join('') + '</select></label>' +
        '<div class="au-total"><span>' + (isCur ? '今月' : esc(_month.replace('-', '/'))) + 'の合計</span><b>' + usd(total.usd) + '</b><small>' + jpy(total.usd) + ' · ' + n0(total.n) + ' 回</small></div>' +
        (isCur && lim && lim.team ? '<div class="au-total"><span>チームの上限 ' + usd(lim.team) + '</span>' + meter(total.usd, lim.team) + '</div>' : '') +
        '<button type="button" class="au-btn" data-au="reload"' + (_loading ? ' disabled' : '') + '>↻ 読み直す</button></div>';
      h += '<div class="au-sec-title">ここ 6 か月の推移</div>' + trendHtml(months);
      const people = byPerson(_data.rows || []);
      h += '<div class="au-sec-title">人ごと（' + (isCur ? '今月' : esc(_month.replace('-', '/'))) + '）</div>';
      h += '<table class="au-table"><thead><tr><th>人</th><th class="num">回数</th><th class="num">料金の目安</th>' + (isCur ? '<th>上限に対して</th>' : '') + '</tr></thead><tbody>' +
        people.map((p) => {
          const L = p.who === 'auto' ? 0 : limitFor(lim, p.who);
          const acts = p.acts.slice().sort((a, b) => b.usd - a.usd).map((a) => '<li>' + esc(ACTION_LABEL[a.action] || a.action) + '：' + n0(a.n) + ' 回 · ' + usd(a.usd) + '</li>').join('');
          return '<tr><td>' + (acts ? '<details><summary>' + esc(nm(p.who)) + '</summary><ul class="au-acts">' + acts + '</ul></details>' : esc(nm(p.who))) + '</td>' +
            '<td class="num">' + n0(p.n) + '</td><td class="num">' + usd(p.usd) + '</td>' +
            (isCur ? '<td>' + (p.who === 'auto' ? '<span class="au-nolim">チームの上限だけ</span>' : (L ? '<small>' + usd(L) + '</small> ' : '') + meter(p.usd, L)) + '</td>' : '') + '</tr>';
        }).join('') + '</tbody></table>';
    }
    // 上限の設定
    h += '<div class="au-sec-title">月の上限（米ドルの目安）</div>';
    h += '<div class="au-form">' +
      (_limitsSaved ? '' : '<div class="au-note">まだ上限は決まっていません（いまは止めません）。おすすめの値を入れてあります。<b>［保存］を押すと効き始めます。</b></div>') +
      '<p class="au-lead">本人の上限に届くと<b>その人だけ</b>、チームの上限に届くと<b>全員</b>が来月 1 日まで AI を使えなくなります（80% を超えると本人の画面に ⚠ が出ます）。届いたメールの自動の読み取りはチームの上限だけ見ます。Claude Console の月の上限（おすすめ $30）より少し低くしておくと、Console で急に止まる前にアプリで止められます。空や 0 は「上限なし」です。</p>' +
      '<div class="au-form-row"><label>チーム全体（1 か月）<span class="au-in-wrap">$<input class="au-in" type="number" min="0" step="1" id="auTeam" value="' + (form.team || '') + '"></span></label>' +
      '<label>1 人あたり（1 か月）<span class="au-in-wrap">$<input class="au-in" type="number" min="0" step="0.5" id="auUser" value="' + (form.user || '') + '"></span></label></div>' +
      '<details class="au-users"' + (Object.keys(form.users).length ? ' open' : '') + '><summary>人ごとに変える（' + Object.keys(form.users).length + ' 人）</summary>' +
      '<p class="au-lead">空のままの人は「1 人あたり」の値を使います。</p>' +
      [...new Set(_members.concat(Object.keys(form.users)))].sort((a, b) => nm(a).localeCompare(nm(b), 'ja')).map((e) =>
        '<label class="au-user-row"><span>' + esc(nm(e)) + ' <small>' + esc(e) + '</small></span><span class="au-in-wrap">$<input class="au-in au-in-user" type="number" min="0" step="0.5" data-email="' + esc(e) + '" value="' + (form.users[e] || '') + '" placeholder="' + (form.user || '—') + '"></span></label>').join('') +
      '</details>' +
      '<div class="au-form-btns"><button type="button" class="au-btn au-primary" data-au="save"' + (_busy ? ' disabled' : '') + '>保存</button>' +
      (_limitsSaved ? '<button type="button" class="au-btn" data-au="off"' + (_busy ? ' disabled' : '') + '>上限をやめる</button>' : '') + '</div></div>';
    h += '</div>';
    pane.innerHTML = h;
  }

  async function save(off) {
    const c = db(); if (!c || _busy) return;
    let v;
    if (off) {
      const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '上限をやめますか？', lines: ['だれも上限で止まらなくなります（Claude Console の上限だけになります）。'], okLabel: '上限をやめる', danger: true }) : true;
      if (!ok) return;
      v = { team: 0, user: 0, users: {} };
    } else {
      const users = {};
      document.querySelectorAll('#umAiPane .au-in-user').forEach((i) => { const n = Number(i.value); if (i.value !== '' && isFinite(n) && n > 0) users[i.dataset.email] = n; });
      v = { team: Math.max(0, Number(($('auTeam') || {}).value) || 0), user: Math.max(0, Number(($('auUser') || {}).value) || 0), users };
    }
    _busy = true; render();
    try {
      const { error } = await c.from('app_settings').upsert({ key: 'ai_limits', value: v }, { onConflict: 'key' });
      if (error) toast('⚠️ 保存できませんでした：' + error.message, 'warn', 6000);
      else { toast(off ? '上限をやめました' : '💾 上限を保存しました', 'success', 2500); _limits = normLimits(v); _limitsSaved = true; if (typeof window.aiUsageDirty === 'function') window.aiUsageDirty(); }
    } catch (e) { toast('⚠️ 保存できませんでした', 'warn', 6000); }
    _busy = false; render();
  }

  function bind() {
    const pane = $('umAiPane');
    if (!pane || pane.dataset.bound) return;
    pane.dataset.bound = '1';
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('[data-au]'); if (!b || !pane.contains(b)) return;
      const a = b.dataset.au;
      if (a === 'reload') load();
      else if (a === 'month') { _month = b.dataset.ym; load(); }
      else if (a === 'save') save(false);
      else if (a === 'off') save(true);
    });
    pane.addEventListener('change', (e) => { if (e.target.matches('[data-au="pick"]')) { _month = e.target.value; load(); } });
  }

  function auAdminOpen() { bind(); render(); load(); }
  function auOnAuth(user) {
    _user = user || null;
    _admin = !!(user && window._myRole === 'admin');
    const tab = $('umTabAi'); if (tab) tab.hidden = !_admin;
    if (!_admin) { _data = null; _limits = null; _month = ''; render(); }
  }
  window.auAdminOpen = auAdminOpen;
  window.auOnAuth = auOnAuth;
})();
