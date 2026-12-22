/* ============================================================
 * 🚢 船会社のスケジュール遵守率（2026-12・統計タブ「🚢 船会社の遵守率」）
 *
 *   作業カードの ETD・ETA の「オリジナル」（最初に入った予定日）と「実際の日」を比べ、
 *   コンテナ船会社ごとに「予定どおりに出た・着いた割合」を出す。元データは ops-progress.js の window.opsSchedRecords()。
 *   数え方（2026-12 ユーザーの決定＝おすすめのまま）
 *    ・遵守＝実際 − オリジナルが前後 1 日以内（TOL）。1 日より早い（早すぎ）も 1 日より遅い（遅れ）も「外れ」
 *    ・出港と入港は分けて 2 つの数字
 *    ・オリジナル＝最初に入った日付（作業カードの［⋯］→「オリジナルを今の日付にする」で直せる）
 *    ・同じ本船（船会社・本船名・出港/入港・オリジナルが同じ）に案件が 2 つ以上でも 1 回と数える
 *    ・件数が MIN 未満の船会社は灰色（参考）
 *   集計は純粋な関数 schedAgg（試験用に window.schedRelAgg）。表示は window.schedRelRender(pane)（stats.js の statsSetPane から）。
 * ============================================================ */
(function () {
  'use strict';
  const TOL = 1, MIN = 5;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const md = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? (+m[2]) + '/' + (+m[3]) : ''; };
  const pd = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };
  const days = (a, b) => Math.round((pd(b) - pd(a)) / 86400000);
  const today = () => { const t = new Date(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
  function monthsAgo(n) { const t = new Date(); t.setMonth(t.getMonth() - n); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }
  const UNKNOWN = '（船会社が分からない）';
  const KL = { etd: '出港', eta: '入港' };

  // 1 件の判定：on（前後 TOL 日以内）／late／early
  const judge = n => Math.abs(n) <= TOL ? 'on' : n > 0 ? 'late' : 'early';

  // recs＝opsSchedRecords().recs、o＝{ period: 'all'|'3'|'6'|'12', dir: 'all'|'export'|'import' }
  function schedAgg(recs, o) {
    o = o || {};
    const from = o.period && o.period !== 'all' ? monthsAgo(+o.period) : '';
    const seen = new Set(), done = [], pending = [], noOrig = [];
    (recs || []).forEach(r => {
      if (o.dir && o.dir !== 'all' && r.dir !== o.dir) return;
      if (!r.orig) { if (r.plan) noOrig.push(r); return; }
      if (from && r.orig < from) return;
      if (!r.act) { pending.push(r); return; }
      const key = [r.carrier || UNKNOWN, r.k, r.vessel || ('#' + r.target + '|' + r.leg), r.orig].join('|');
      if (seen.has(key)) return; seen.add(key);
      const n = days(r.orig, r.act);
      done.push(Object.assign({}, r, { diff: n, res: judge(n) }));
    });
    const by = new Map();
    done.forEach(r => {
      const c = r.carrier || UNKNOWN;
      if (!by.has(c)) by.set(c, { carrier: c, etd: { n: 0, on: 0, late: 0, early: 0, lateDays: 0 }, eta: { n: 0, on: 0, late: 0, early: 0, lateDays: 0 }, changes: 0, recs: [] });
      const g = by.get(c), s = g[r.k];
      s.n++; s[r.res]++; if (r.res === 'late') s.lateDays += r.diff;
      g.changes += r.changes || 0; g.recs.push(r);
    });
    const rows = [...by.values()].map(g => {
      const f = s => ({ n: s.n, on: s.on, late: s.late, early: s.early, rate: s.n ? Math.round(s.on / s.n * 100) : null, lateAvg: s.late ? Math.round(s.lateDays / s.late * 10) / 10 : null });
      const n = g.recs.length;
      return { carrier: g.carrier, etd: f(g.etd), eta: f(g.eta), n, few: n < MIN, chgAvg: n ? Math.round(g.changes / n * 10) / 10 : 0, recs: g.recs.sort((a, b) => String(b.orig).localeCompare(String(a.orig))) };
    }).sort((a, b) => (a.carrier === UNKNOWN) - (b.carrier === UNKNOWN) || a.few - b.few || b.n - a.n || a.carrier.localeCompare(b.carrier));
    return { rows, done: done.length, pending: pending.length, noOrig: noOrig.length };
  }

  const ST = { period: '12', dir: 'all', open: '', data: null, busy: false };
  const bar = s => s.n ? '<div class="sr-bar"><span class="sr-bar-t"><i style="width:' + s.rate + '%"></i></span><b>' + s.rate + '%</b><small>' + s.on + '/' + s.n + '</small></div>' : '<small class="sr-none">—</small>';
  const lateTxt = s => s.n ? (s.late ? '遅れ ' + s.late + '（平均 +' + s.lateAvg + '日）' : '遅れ 0') + (s.early ? '・早すぎ ' + s.early : '') : '';
  const SRC = { colins: '🛰 COLINS', done: '☑ 済み' };
  function detailHtml(g) {
    return '<tr class="sr-detail"><td colspan="5"><table class="sr-dt"><thead><tr><th>案件</th><th>本船</th><th></th><th>オリジナル</th><th>変更</th><th>実際</th><th>ずれ</th></tr></thead><tbody>' +
      g.recs.map(r => '<tr class="is-' + r.res + '"><td><button type="button" class="sr-open" data-kind="' + esc(r.kind) + '" data-id="' + esc(r.id) + '" data-ship="' + esc(r.shipId) + '" title="作業カードを開く">' + esc(r.ref || r.title || '（名前なし）') + '</button>' + (r.leg ? '<small>' + esc(r.leg) + '</small>' : '') + '</td>' +
        '<td>' + esc(r.vessel || '—') + '</td><td>' + KL[r.k] + '</td>' +
        '<td>' + md(r.orig) + (r.origSrc === 'log' ? '<small title="作業カードの控えが無いので、変更履歴のいちばん古い記録から">（履歴）</small>' : '') + '</td>' +
        '<td>' + (r.changes ? r.changes + '回' : '—') + '</td>' +
        '<td>' + md(r.act) + '<small>' + (SRC[r.actSrc] || '') + '</small></td>' +
        '<td class="sr-d">' + (r.diff === 0 ? '±0' : (r.diff > 0 ? '+' : '') + r.diff) + '日</td></tr>').join('') + '</tbody></table></td></tr>';
  }
  function html() {
    const D = ST.data;
    let h = '<div class="sr-wrap"><div class="sr-head"><h3>🚢 船会社のスケジュール遵守率</h3>' +
      '<p class="sr-sub">作業カードの ETD・ETA の<b>オリジナル</b>（最初に入った予定日）と<b>実際の日</b>を比べ、前後 ' + TOL + ' 日以内なら「遵守」と数えます（早すぎ・遅れはどちらも外れ）。同じ本船は 1 回と数えます。</p>' +
      '<div class="sr-tools"><label>期間 <select id="srPeriod"><option value="3">直近 3 か月</option><option value="6">直近 6 か月</option><option value="12">直近 1 年</option><option value="all">すべて</option></select></label>' +
      '<label>輸出入 <select id="srDir"><option value="all">すべて</option><option value="export">輸出</option><option value="import">輸入</option></select></label>' +
      '<button type="button" class="stats-refresh-btn" id="srReload">🔄 読み直す</button></div></div>';
    if (!D) return h + '<p class="sr-empty">読み込み中…</p></div>';
    if (!D.ok) return h + '<p class="sr-empty">' + (D.why === 'login' ? 'ログインすると、チームの案件から集計します。' : '読み込めませんでした。') + '</p></div>';
    const a = schedAgg(D.recs, ST);
    if (!a.rows.length) return h + '<p class="sr-empty">まだ数えられる便がありません。作業カードの ETD・ETA に日付を入れ、出港・入港が済むと（COLINS の実績か、作業の「済み」）ここに出ます。' + (a.pending ? '<br>出港・入港を待っている便：' + a.pending + ' 件' : '') + '</p></div>';
    h += '<div class="sr-scroll"><table class="sr-t"><thead><tr><th>船会社</th><th>出港の遵守率</th><th>入港の遵守率</th><th>本船の数</th><th>変更の平均</th></tr></thead><tbody>' +
      a.rows.map(g => {
        const open = ST.open === g.carrier;
        return '<tr class="sr-row' + (g.few ? ' is-few' : '') + (open ? ' is-open' : '') + '" data-c="' + esc(g.carrier) + '" tabindex="0" role="button" aria-expanded="' + open + '">' +
          '<td class="sr-c">' + (open ? '▾ ' : '▸ ') + esc(g.carrier) + (g.few ? '<small>件数が少ないので参考</small>' : '') + '</td>' +
          '<td>' + bar(g.etd) + '<small class="sr-late">' + lateTxt(g.etd) + '</small></td>' +
          '<td>' + bar(g.eta) + '<small class="sr-late">' + lateTxt(g.eta) + '</small></td>' +
          '<td>' + g.n + '</td><td>' + g.chgAvg + '回</td></tr>' + (open ? detailHtml(g) : '');
      }).join('') + '</tbody></table></div>' +
      '<p class="sr-foot">数えた便 ' + a.done + ' 件' + (a.pending ? '・まだ出港/入港していない便 ' + a.pending + ' 件（数えていない）' : '') + (a.noOrig ? '・オリジナルが分からない便 ' + a.noOrig + ' 件（この仕組みの前の案件。数えていない）' : '') +
      '。実際の日は COLINS の実績、無ければ作業を「済み」にしたときの予定日です。船会社は作業カードの「船会社」→ B/L・コンテナ番号の頭文字 → 見積の幹線輸送の順に決めます。</p>';
    return h + '</div>';
  }
  function paint(pane) {
    pane.innerHTML = html();
    const p = pane.querySelector('#srPeriod'), d = pane.querySelector('#srDir');
    if (p) { p.value = ST.period; p.onchange = () => { ST.period = p.value; paint(pane); }; }
    if (d) { d.value = ST.dir; d.onchange = () => { ST.dir = d.value; paint(pane); }; }
    const rl = pane.querySelector('#srReload'); if (rl) rl.onclick = () => load(pane, true);
    pane.querySelectorAll('.sr-row').forEach(tr => {
      const go = () => { ST.open = ST.open === tr.dataset.c ? '' : tr.dataset.c; paint(pane); };
      tr.onclick = go; tr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
    });
    pane.querySelectorAll('.sr-open').forEach(b => b.onclick = e => {
      e.stopPropagation();
      if (b.dataset.kind === 'case') { if (typeof window.opsOpen === 'function') window.opsOpen(encodeURIComponent(b.dataset.id)); }
      else if (typeof window.opsOpenJobSteps === 'function') window.opsOpenJobSteps(b.dataset.id, b.dataset.ship || '');
    });
  }
  async function load(pane, force) {
    ST.pane = pane;
    if (ST.busy) { paint(pane); return; }
    ST.busy = true;
    if (force) ST.data = null;
    paint(pane);
    try { ST.data = typeof window.opsSchedRecords === 'function' ? await window.opsSchedRecords({ force }) : { ok: false, recs: [] }; }
    catch (e) { ST.data = { ok: false, why: 'err', recs: [] }; }
    ST.busy = false;
    const pn = ST.pane || pane;
    if (pn.isConnected && pn.classList.contains('is-active')) paint(pn);
  }
  window.schedRelRender = pane => { if (pane) load(pane, false); };
  window.schedRelAgg = schedAgg;
})();
