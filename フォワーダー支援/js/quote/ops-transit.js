/* ============================================================
 * ⏱ 輸送日数（2026-12・統計タブ「⏱ 輸送日数」＋見積の T/T 欄の横の「実績」の札）
 *
 *   航路（積出港 → 揚げ港）×船会社ごとに、船会社が言う「予定の日数」と、自社の案件で「実際にかかった日数」を並べる。
 *   区間は港から港（出港日〜入港日）。2026-12 ユーザーの決定（案ページ https://claude.ai/artifact/8tkwVbDn9gdTjLALZevezC ）。
 *   数字の出どころ
 *    ・作業カードの ETD・ETA（ops-progress.js の window.opsSchedRecords()・遵守率と同じ記録）
 *        予定＝オリジナルの入港日 − オリジナルの出港日（推定のオリジナルは使わない）
 *        実際＝実際の入港日 − 実際の出港日（COLINS の実績 → 無ければ作業を済みにしたときの予定日）
 *    ・見積の航路の T/T 欄（fields['z2-routes-data'] の tt と、航路に足す前の z2Tt）＝予定。文字を parseTt で日数に読む
 *      （「8~11」「平均26日」「約48日」「25-35日(平均27日)」など。区間がいくつも書いてあるものは読まずに数えない）
 *    ・過去の出荷記録（shipment_history・基幹システムから取り込み）の etd・eta が両方ある行＝実際
 *   同じ本船（船会社・本船名・実際の出港日・航路が同じ）は 1 回と数える。日数が 0 以下・120 日を超えるものは入力の誤りとみて数えない。
 *   集計は純粋な関数 transitAgg（試験用に window.transitAgg）・T/T の読み取りは window.transitParseTt。
 *   表示は window.transitRender(pane)（stats.js の statsSetPane('transit') から）。
 *   見積の T/T 欄の横の札は window.transitLookup(pol, pod, carrier)（積出港・揚げ港・船会社を入れると「実績 平均 12 日（7 件・10〜15 日）」・押すと T/T 欄へ）。
 * ============================================================ */
(function () {
  'use strict';
  const MIN = 5, MAXD = 120;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pd = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };
  const days = (a, b) => Math.round((pd(b) - pd(a)) / 86400000);
  const md = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? (+m[2]) + '/' + (+m[3]) : ''; };
  const ymd = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? m[0] : ''; };
  function monthsAgo(n) { const t = new Date(); t.setMonth(t.getMonth() - n); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }
  const r1 = n => Math.round(n * 10) / 10;
  const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
  const UNKNOWN = '（船会社が分からない）';
  const ok = n => isFinite(n) && n > 0 && n <= MAXD;

  // ---------- T/T の文字を日数に読む ----------
  //   返り値 { min, max }（1 つの数なら min＝max）／読めなければ null
  function parseTt(raw) {
    let s = String(raw == null ? '' : raw).trim();
    if (!s) return null;
    s = s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[〜～~－–—ー−]/g, '-').replace(/（/g, '(').replace(/）/g, ')').replace(/\s+/g, ' ');
    // 週の書き方（約2週間・2 weeks）
    let m = /^(?:約|およそ|about|approx\.?)?\s*(\d{1,2})\s*(?:-\s*(\d{1,2}))?\s*(?:週間?|weeks?|wks?)$/i.exec(s);
    if (m) { const a = +m[1] * 7, b = m[2] ? +m[2] * 7 : a; return a > 0 && b >= a && b <= MAXD ? { min: a, max: b } : null; }
    // 先頭の「約・平均」＋数（範囲）＋「日・days」＋（かっこの中は「平均」だけ読む）
    m = /^(?:約|平均|およそ|avg\.?|about|approx\.?)?\s*(\d{1,3})\s*(?:-\s*(\d{1,3}))?\s*(?:日間?|days?|ds|d)?\.?\s*(\((.*)\))?$/i.exec(s);
    if (!m) return null;
    const a = +m[1], b = m[2] ? +m[2] : a;
    if (!(a > 0 && b >= a && b <= MAXD)) return null;
    return { min: a, max: b };
  }

  // ---------- 名前をそろえる ----------
  const canon = (field, v) => { v = String(v || '').trim(); if (!v) return ''; try { return (typeof window.nameCanon === 'function' && window.nameCanon(field, v)) || v; } catch (e) { return v; } };
  const portOf = v => canon('port', String(v || '').split(/[,，、/／]/)[0]).toUpperCase();
  const carOf = v => canon('sv', v);

  // ---------- 集計 ----------
  //   inp＝{ recs: opsSchedRecords().recs, ship: shipment_history の行, quotes: cloudGetAllRows() }
  //   o＝{ period: '3'|'6'|'12'|'all', dir: 'all'|'export'|'import', by: 'carrier'|'route' }
  function transitAgg(inp, o) {
    inp = inp || {}; o = o || {};
    const from = o.period && o.period !== 'all' ? monthsAgo(+o.period) : '';
    const byCar = o.by !== 'route';
    const dirOk = d => !o.dir || o.dir === 'all' || !d || d === o.dir;
    const groups = new Map();
    const grp = (pol, pod, car) => {
      const c = byCar ? (car || UNKNOWN) : '';
      const k = pol + '>' + pod + '|' + c;
      if (!groups.has(k)) groups.set(k, { key: k, pol, pod, carrier: c, act: [], card: [], tt: [] });
      return groups.get(k);
    };
    const seen = new Set();
    let noPort = 0, unreadTt = 0;
    const addAct = (pol, pod, car, e) => {
      const dk = [car || UNKNOWN, e.vessel || ('#' + e.id), e.etd, pol, pod].join('|');
      if (seen.has(dk)) return; seen.add(dk);
      grp(pol, pod, car).act.push(e);
    };
    // ① 作業カード：同じ案件・同じ便（往路／復路）の ETD と ETA を組にする
    const pairs = new Map();
    (inp.recs || []).forEach(r => {
      if (r.k !== 'etd' && r.k !== 'eta') return;
      const k = r.target + '|' + (r.g || 0);
      if (!pairs.has(k)) pairs.set(k, {});
      pairs.get(k)[r.k] = r;
    });
    pairs.forEach(p => {
      const d = p.etd, a = p.eta; if (!d || !a) return;
      const pol = portOf(d.pol || a.pol), pod = portOf(d.pod || a.pod);
      if (!dirOk(d.dir || a.dir)) return;
      const car = carOf(d.carrier || a.carrier);
      const hasDays = (d.act && a.act) || (d.orig && a.orig);
      if (!pol || !pod) { if (hasDays) noPort++; return; }
      if (d.act && a.act && (!from || d.act >= from)) {
        const n = days(d.act, a.act);
        if (ok(n)) addAct(pol, pod, car, { n, etd: d.act, eta: a.act, src: 'card', kind: d.kind, id: d.id, shipId: d.shipId, ref: d.ref, title: d.title, leg: d.leg, vessel: d.vessel || a.vessel || '' });
      }
      if (d.orig && a.orig && !d.guess && !a.guess && (!from || d.orig >= from)) {
        const n = days(d.orig, a.orig);
        if (ok(n)) grp(pol, pod, car).card.push({ n, etd: d.orig, eta: a.orig, kind: d.kind, id: d.id, shipId: d.shipId, ref: d.ref, title: d.title, leg: d.leg });
      }
    });
    // ③ 過去の出荷記録（基幹）
    (inp.ship || []).forEach(s => {
      const etd = ymd(s.etd), eta = ymd(s.eta); if (!etd || !eta) return;
      if (from && etd < from) return;
      if (!dirOk(s.dir)) return;
      const pol = portOf(s.pol), pod = portOf(s.pod);
      if (!pol || !pod) { noPort++; return; }
      const n = days(etd, eta); if (!ok(n)) return;
      addAct(pol, pod, carOf(s.carrier), { n, etd, eta, src: 'ship', id: s.id, ref: s.job_no || '', title: s.customer || '', vessel: String(s.vessel || '').toUpperCase() });
    });
    // ② 見積の航路の T/T
    (inp.quotes || []).forEach(q => {
      const f = (q && q.data && q.data.fields) || {};
      if (!dirOk(f['cond-direction'])) return;
      const when = ymd(q.created_at || q.updated_at);
      if (from && when && when < from) return;
      let list = [];
      try { const a = JSON.parse(f['z2-routes-data'] || '[]'); if (Array.isArray(a)) list = a.slice(); } catch (e) {}
      if (String(f.z2Tt || '').trim()) list.push({ carrier: f.z2Carrier, pol: f.z2Pol, pod: f.z2Pod, tt: f.z2Tt });
      const dup = new Set();
      list.forEach(rt => {
        if (!rt || !String(rt.tt || '').trim()) return;
        const pol = portOf(rt.pol), pod = portOf(rt.pod); if (!pol || !pod) return;
        const car = carOf(rt.carrier), k = [pol, pod, car, rt.tt].join('|'); if (dup.has(k)) return; dup.add(k);
        const t = parseTt(rt.tt);
        if (!t) { unreadTt++; return; }
        grp(pol, pod, car).tt.push({ min: t.min, max: t.max, text: String(rt.tt), id: q.id, ref: String(f['qf-ref'] || q.ref || ''), title: q.name || '', when });
      });
    });
    const rows = [...groups.values()].map(g => {
      const ns = g.act.map(e => e.n), cs = g.card.map(e => e.n);
      const act = ns.length ? { n: ns.length, avg: r1(ns.reduce((s, x) => s + x, 0) / ns.length), min: Math.min(...ns), max: Math.max(...ns) } : null;
      const card = cs.length ? { n: cs.length, avg: r1(cs.reduce((s, x) => s + x, 0) / cs.length) } : null;
      const tt = g.tt.length ? { n: g.tt.length, min: median(g.tt.map(x => x.min)), max: median(g.tt.map(x => x.max)) } : null;
      // 予定の代表値（ずれの基準）：作業カードのオリジナル ＞ 見積の T/T の真ん中
      const plan = card ? card.avg : tt ? r1((tt.min + tt.max) / 2) : null;
      return { key: g.key, pol: g.pol, pod: g.pod, carrier: g.carrier, act, card, tt, plan,
        diff: act && plan != null ? r1(act.avg - plan) : null, few: !act || act.n < MIN,
        acts: g.act.sort((a, b) => b.etd.localeCompare(a.etd)), cards: g.card, tts: g.tt };
    }).sort((a, b) => (!!b.act - !!a.act) || ((b.act ? b.act.n : 0) - (a.act ? a.act.n : 0)) || ((b.tt ? b.tt.n : 0) - (a.tt ? a.tt.n : 0)) ||
      (a.pol + a.pod).localeCompare(b.pol + b.pod) || a.carrier.localeCompare(b.carrier));
    return { rows, act: rows.reduce((s, r) => s + (r.act ? r.act.n : 0), 0), plan: rows.reduce((s, r) => s + (r.tt ? r.tt.n : 0) + (r.card ? r.card.n : 0), 0), noPort, unreadTt };
  }

  // ---------- データを集める（10 分は覚えておく） ----------
  const DATA = { v: null, at: 0, p: null };
  async function loadShip() {
    const c = typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null; if (!c) return [];
    try {
      const { data, error } = await c.from('shipment_history').select('id,job_no,dir,customer,carrier,pol,pod,etd,eta,vessel').not('eta', 'is', null).not('etd', 'is', null).limit(20000);
      return error ? [] : (data || []);
    } catch (e) { return []; }
  }
  function transitData(opt) {
    opt = opt || {};
    if (DATA.v && !opt.force && Date.now() - DATA.at < 10 * 60000) return Promise.resolve(DATA.v);
    if (DATA.p) return DATA.p;
    DATA.p = (async () => {
      if (!(typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn())) return { ok: false, why: 'login' };
      let recs = [];
      try { const r = typeof window.opsSchedRecords === 'function' ? await window.opsSchedRecords({ force: opt.force }) : null; recs = (r && r.recs) || []; } catch (e) {}
      const ship = await loadShip();
      const quotes = typeof window.cloudGetAllRows === 'function' ? (window.cloudGetAllRows() || []) : [];
      DATA.v = { ok: true, recs, ship, quotes }; DATA.at = Date.now();
      return DATA.v;
    })().finally(() => { DATA.p = null; });
    return DATA.p;
  }

  // ---------- 統計タブの画面 ----------
  const ST = { period: '12', dir: 'all', by: 'carrier', open: '', data: null, busy: false, pane: null };
  const MAXBAR = r => Math.max(10, ...r.map(x => Math.max(x.act ? x.act.max : 0, x.tt ? x.tt.max : 0, x.card ? x.card.avg : 0))) * 1.08;
  function barHtml(r, max) {
    const p = v => (v / max * 100).toFixed(1) + '%';
    let h = '<div class="tt-bar" aria-hidden="true"><span class="tt-trk">';
    if (r.tt) h += '<span class="tt-plan-r" style="left:' + p(r.tt.min) + ';width:calc(' + p(r.tt.max) + ' - ' + p(r.tt.min) + ' + 3px)"></span>';
    if (r.act) h += '<span class="tt-act-r" style="left:' + p(r.act.min) + ';width:calc(' + p(r.act.max) + ' - ' + p(r.act.min) + ' + 4px)"></span><span class="tt-act-d" style="left:' + p(r.act.avg) + '"></span>';
    if (r.plan != null) h += '<span class="tt-plan-d" style="left:' + p(r.plan) + '"></span>';
    return h + '</span></div>';
  }
  const rng = (a, b) => a === b ? a + '日' : a + '〜' + b + '日';
  function planTxt(r) {
    const a = [];
    if (r.card) a.push('<span title="作業カードのオリジナルの入港日 − 出港日">' + r.card.avg + '日<small>カード ' + r.card.n + '</small></span>');
    if (r.tt) a.push('<span title="見積の航路の T/T 欄">' + rng(r.tt.min, r.tt.max) + '<small>見積 ' + r.tt.n + '</small></span>');
    return a.length ? a.join('') : '<span class="tt-none">—</span>';
  }
  const SRC = { card: '📦 作業カード', ship: '📥 基幹' };
  function detailHtml(r) {
    let h = '<tr class="tt-detail"><td colspan="6">';
    if (r.acts.length) h += '<h4>実際にかかった日数</h4><table class="tt-dt"><thead><tr><th>案件</th><th>本船</th><th>出港</th><th>入港</th><th>日数</th></tr></thead><tbody>' +
      r.acts.map(e => '<tr><td>' + (e.src === 'card' ? '<button type="button" class="tt-open" data-kind="' + esc(e.kind) + '" data-id="' + esc(e.id) + '" data-ship="' + esc(e.shipId || '') + '" title="作業カードを開く">' + esc(e.ref || e.title || '（名前なし）') + '</button>' : esc(e.ref || '—')) +
        '<small>' + (SRC[e.src] || '') + (e.leg ? '・' + esc(e.leg) : '') + '</small></td><td>' + esc(e.vessel || '—') + '</td><td>' + md(e.etd) + '</td><td>' + md(e.eta) + '</td><td class="tt-n">' + e.n + '日</td></tr>').join('') + '</tbody></table>';
    if (r.cards.length) h += '<h4>作業カードの予定（オリジナル）</h4><table class="tt-dt"><thead><tr><th>案件</th><th>出港</th><th>入港</th><th>日数</th></tr></thead><tbody>' +
      r.cards.map(e => '<tr><td><button type="button" class="tt-open" data-kind="' + esc(e.kind) + '" data-id="' + esc(e.id) + '" data-ship="' + esc(e.shipId || '') + '">' + esc(e.ref || e.title || '（名前なし）') + '</button>' + (e.leg ? '<small>' + esc(e.leg) + '</small>' : '') + '</td><td>' + md(e.etd) + '</td><td>' + md(e.eta) + '</td><td class="tt-n">' + e.n + '日</td></tr>').join('') + '</tbody></table>';
    if (r.tts.length) h += '<h4>見積の T/T</h4><table class="tt-dt"><thead><tr><th>見積</th><th>書いてあった文字</th><th>読んだ日数</th></tr></thead><tbody>' +
      r.tts.map(e => '<tr><td><button type="button" class="tt-openq" data-id="' + esc(e.id) + '" title="見積を開く">' + esc(e.ref || e.title || '（名前なし）') + '</button></td><td>' + esc(e.text) + '</td><td class="tt-n">' + rng(e.min, e.max) + '</td></tr>').join('') + '</tbody></table>';
    return h + '</td></tr>';
  }
  function html() {
    const D = ST.data;
    let h = '<div class="tt-wrap"><div class="tt-head"><h3>⏱ 航路ごとの輸送日数</h3>' +
      '<p class="tt-sub">港から港（出港日〜入港日）の日数です。<b>予定</b>は作業カードのオリジナル（最初に入った予定日）と見積の航路の T/T、<b>実際</b>は作業カードの実際の出港日・入港日（COLINS の実績、無ければ作業を済みにした日）と、過去の出荷記録（基幹）の出港日・入港日から数えます。同じ本船は 1 回と数えます。</p>' +
      '<div class="tt-tools"><label>期間 <select id="ttPeriod"><option value="3">直近 3 か月</option><option value="6">直近 6 か月</option><option value="12">直近 1 年</option><option value="all">すべて</option></select></label>' +
      '<label>輸出入 <select id="ttDir"><option value="all">すべて</option><option value="export">輸出</option><option value="import">輸入</option></select></label>' +
      '<label>まとめ方 <select id="ttBy"><option value="carrier">航路×船会社</option><option value="route">航路だけ</option></select></label>' +
      '<button type="button" class="stats-refresh-btn" id="ttReload">🔄 読み直す</button></div></div>';
    if (!D) return h + '<p class="tt-empty">読み込み中…</p></div>';
    if (!D.ok) return h + '<p class="tt-empty">' + (D.why === 'login' ? 'ログインすると、チームの案件・見積から集計します。' : '読み込めませんでした。') + '</p></div>';
    const a = transitAgg(D, ST);
    if (!a.rows.length) return h + '<p class="tt-empty">まだ数えられる航路がありません。見積の航路に T/T を入れるか、作業カードの ETD・ETA に日付を入れて出港・入港が済むと、ここに出ます。</p></div>';
    const max = MAXBAR(a.rows);
    h += '<div class="tt-legend"><span><i class="lg-plan"></i>予定（見積の T/T の幅）</span><span><i class="lg-pland"></i>予定の日数</span><span><i class="lg-act"></i>実際の最短〜最長</span><span><i class="lg-actd"></i>実際の平均</span></div>';
    h += '<div class="tt-scroll"><table class="tt-t"><thead><tr><th>航路</th>' + (ST.by === 'route' ? '' : '<th>船会社</th>') + '<th>予定</th><th>実際（平均・最短〜最長）</th><th class="tt-bh"></th><th>ずれ</th></tr></thead><tbody>' +
      a.rows.map(r => {
        const open = ST.open === r.key;
        const d = r.diff;
        return '<tr class="tt-row' + (r.few ? ' is-few' : '') + (open ? ' is-open' : '') + '" data-k="' + esc(r.key) + '" tabindex="0" role="button" aria-expanded="' + open + '">' +
          '<td class="tt-r">' + (open ? '▾ ' : '▸ ') + esc(r.pol) + ' → ' + esc(r.pod) + (r.act && r.few ? '<small>件数が少ないので参考</small>' : '') + '</td>' +
          (ST.by === 'route' ? '' : '<td class="tt-c">' + esc(r.carrier) + '</td>') +
          '<td class="tt-p">' + planTxt(r) + '</td>' +
          '<td class="tt-a">' + (r.act ? '<b>' + r.act.avg + '日</b><small>' + rng(r.act.min, r.act.max) + '・' + r.act.n + '件</small>' : '<span class="tt-none">まだ無し</span>') + '</td>' +
          '<td class="tt-b">' + barHtml(r, max) + '</td>' +
          '<td class="tt-d' + (d != null && d >= 2 ? ' is-late' : d != null && d <= -2 ? ' is-early' : '') + '">' + (d == null ? '—' : (d > 0 ? '+' : d < 0 ? '' : '±') + d + '日') + '</td></tr>' + (open ? detailHtml(r) : '');
      }).join('') + '</tbody></table></div>' +
      '<p class="tt-foot">実際に数えた便 ' + a.act + ' 件・予定 ' + a.plan + ' 件' +
      (a.noPort ? '・積出港／揚げ港が分からず数えなかった便 ' + a.noPort + ' 件（作業の進み具合の ⚙ で港を入れると数えます）' : '') +
      (a.unreadTt ? '・読み取れなかった T/T ' + a.unreadTt + ' 件（「YOKOHAMA→MUNDRA 25-35日, MUNDRA→ICD 3-4日」のように区間がいくつも書いてあるもの）' : '') +
      '。ずれ＝実際の平均 − 予定（作業カードのオリジナルがあればそれ、無ければ見積の T/T の真ん中）。5 件未満は灰色（参考）。</p>';
    return h + '</div>';
  }
  function paint(pane) {
    pane.innerHTML = html();
    [['#ttPeriod', 'period'], ['#ttDir', 'dir'], ['#ttBy', 'by']].forEach(([s, k]) => { const el = pane.querySelector(s); if (el) { el.value = ST[k]; el.onchange = () => { ST[k] = el.value; ST.open = ''; paint(pane); }; } });
    const rl = pane.querySelector('#ttReload'); if (rl) rl.onclick = () => load(pane, true);
    pane.querySelectorAll('.tt-row').forEach(tr => {
      const go = () => { ST.open = ST.open === tr.dataset.k ? '' : tr.dataset.k; paint(pane); };
      tr.onclick = go; tr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
    });
    pane.querySelectorAll('.tt-open').forEach(b => b.onclick = e => {
      e.stopPropagation();
      if (b.dataset.kind === 'case') { if (typeof window.opsOpen === 'function') window.opsOpen(encodeURIComponent(b.dataset.id)); }
      else if (typeof window.opsOpenJobSteps === 'function') window.opsOpenJobSteps(b.dataset.id, b.dataset.ship || '');
    });
    pane.querySelectorAll('.tt-openq').forEach(b => b.onclick = e => {
      e.stopPropagation();
      const id = b.dataset.id, btn = document.querySelector('.cat-btn[aria-controls="tab-quote-make"]');
      if (typeof window.switchCategory === 'function') window.switchCategory('quote', btn);
      setTimeout(() => { if (typeof window.cloudLoadPreset === 'function') window.cloudLoadPreset(encodeURIComponent(id)); }, 0);
    });
  }
  async function load(pane, force) {
    ST.pane = pane;
    if (ST.busy) { paint(pane); return; }
    ST.busy = true;
    if (force) ST.data = null;
    paint(pane);
    try { ST.data = await transitData({ force }); } catch (e) { ST.data = { ok: false, why: 'err' }; }
    ST.busy = false;
    const pn = ST.pane || pane;
    if (pn.isConnected && pn.classList.contains('is-active')) paint(pn);
  }

  // ---------- 見積の T/T 欄の横の「実績」の札 ----------
  //   実際の日数を航路×船会社で探し、無ければ航路だけ（船会社を問わない）で探す
  function lookup(pol, pod, carrier) {
    const D = DATA.v; if (!D || !D.ok) return null;
    pol = portOf(pol); pod = portOf(pod); if (!pol || !pod) return null;
    const car = carOf(carrier);
    if (car) { const r = transitAgg(D, { period: 'all', by: 'carrier' }).rows.find(x => x.pol === pol && x.pod === pod && x.carrier === car && x.act); if (r) return Object.assign({ carrier: car }, r.act); }
    const r = transitAgg(D, { period: 'all', by: 'route' }).rows.find(x => x.pol === pol && x.pod === pod && x.act);
    return r ? Object.assign({ carrier: '' }, r.act) : null;
  }
  const $ = id => document.getElementById(id);
  let chipT = 0;
  function chipSync() {
    const tt = $('z2Tt'); if (!tt) return;
    let chip = $('z2TtActual');
    const box = () => chip && chip.parentNode && chip.parentNode.classList.contains('z2-tt-actual-row') ? chip.parentNode : null;
    const v = id => ($(id) && $(id).value || '').trim();
    const pol = v('z2Pol'), pod = v('z2Pod');
    const hide = () => { if (chip) { chip.hidden = true; if (box()) box().hidden = true; } };
    if (!pol || !pod) return hide();
    if (!DATA.v) {   // まだ集めていなければ、裏で集めてからもう一度
      if (typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn()) transitData().then(() => { if (DATA.v && DATA.v.ok) chipSync(); }, () => {});
      return hide();
    }
    const a = lookup(pol, pod, v('z2Carrier'));
    if (!a) return hide();
    if (!chip) {
      chip = document.createElement('button'); chip.type = 'button'; chip.id = 'z2TtActual'; chip.className = 'z2-tt-actual';
      // T/T 欄の下に 1 行で（欄の横に並べるとスマホで T/T 欄がつぶれるため）
      const row = document.createElement('div'); row.className = 'z2-tt-actual-row'; row.appendChild(chip);
      const host = tt.closest('.rf-svc-tt'), ttRow = tt.closest('.z2-tt-row');
      if (host) host.appendChild(row); else if (ttRow) ttRow.insertAdjacentElement('afterend', row); else tt.insertAdjacentElement('afterend', row);
      chip.addEventListener('click', () => {
        const x = chip.__v; if (!x) return;
        tt.value = x.min === x.max ? String(x.min) : x.min + '-' + x.max;
        tt.dispatchEvent(new Event('input', { bubbles: true })); tt.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }
    chip.__v = a; chip.hidden = false; if (box()) box().hidden = false;
    chip.textContent = '実績 平均 ' + a.avg + '日（' + a.n + '件・' + rng(a.min, a.max) + '）';
    chip.title = (a.carrier ? a.carrier + ' の' : 'この航路（船会社を問わない）の') + '実際の日数（港から港）。押すと T/T 欄に「' + (a.min === a.max ? a.min : a.min + '-' + a.max) + '」を入れます。くわしくは統計の「⏱ 輸送日数」。';
  }
  const later = () => { clearTimeout(chipT); chipT = setTimeout(chipSync, 250); };
  document.addEventListener('input', e => { const id = e.target && e.target.id; if (id === 'z2Pol' || id === 'z2Pod' || id === 'z2Carrier') later(); }, true);
  document.addEventListener('change', e => { const id = e.target && e.target.id; if (id === 'z2Pol' || id === 'z2Pod' || id === 'z2Carrier') later(); }, true);
  // 案件を開いた・ログインしたあとにも合わせる
  document.addEventListener('focusin', e => { const id = e.target && e.target.id; if (id === 'z2Tt' || id === 'z2Pol' || id === 'z2Pod' || id === 'z2Carrier') later(); }, true);
  document.addEventListener('lazy:loaded', later);
  setTimeout(later, 1500);

  window.transitParseTt = parseTt;
  window.transitAgg = transitAgg;
  window.transitData = transitData;
  window.transitLookup = lookup;
  window.transitChipSync = chipSync;
  window.transitRender = pane => { if (pane) load(pane, false); };
})();
