/* 💹 運賃チャート（業界ニュース分析の見方の 1 つ・js/industry-news.js から呼ばれる）
 *   上の段＝アプリに貯まった見積の海上運賃（航空は 1kg あたり・売単価・仕入単価の平均）／下の段＝業界紙の記事から取り出した運賃・指数（metrics）。
 *   ・2 つは金額の水準も単位も違う（例：SCFI は上海発）ので、同じ目盛りには載せない。上下 2 段に分けるか、
 *     「最初の時点＝100」にそろえて上がり下がりの向きだけを比べる。
 *   ・読むだけ。アプリの運賃は stats.js の statsRateRows()（明細台帳と同じ集め方）、記事は industry-news.js が読み込んだもの。
 *   ・計算はすべてブラウザの中（外へは何も送らない）。
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const DAY = 86400000;
  const RC = { kind: 'sea', pol: 'JP', pod: 'VN', unit: '40DRY', status: 'presented', gran: 'month', span: 12, ccy: 'USD', series: '', mode: 'split' };
  let _ctx = null, _last = null, _loading = false, _wiredRoot = null;

  // 状態：提示した見積すべて（下書き・保留・辞退・情報待ちなどは除く）／受注だけ
  const PRESENTED = ['提示済み', '提出済み', 'ヨコヨコ提示', '受注', '失注'];
  const ymd = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const dayNum = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : 0; };
  const fmt = (v, ccy) => v == null || !isFinite(v) ? '—' : (ccy === 'JPY' ? '¥' + Math.round(v).toLocaleString('ja-JP') : (ccy ? ccy + ' ' : '') + v.toLocaleString('ja-JP', { maximumFractionDigits: v >= 100 ? 0 : 1 }));
  // 小さな値（航空の 1kg あたりなど）は小数まで、大きな値は整数で
  const num = v => (+v).toLocaleString('ja-JP', { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2 });
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 単位をそろえる：40'HC・40HC・40HQ・40' HC・40ＨＣ → 40HC
  function normUnit(u) {
    let t = String(u || '').normalize('NFKC').toUpperCase().replace(/[\s'’"`]/g, '').replace(/FT|FEET|フィート/g, '');
    t = t.replace(/HQ$/, 'HC').replace(/^(20|40|45)(GP|DV|DC|DRY|ST)$/, '$1GP');
    return t;
  }
  // 単位を「コンテナの種類」7 つにまとめる（2026-12）。明細の単位欄は書き方がばらばら（20'GP・20'・20FT・20’DRY・40'GP/HC・40'HQ…約 40 種類）なので、
  //   20' ドライ／40' ドライ（GP・HC をまとめる）／20' リーファー／40' リーファー／特殊（FR・OT・45' ほか）／LCL（1RT あたり）にそろえる。
  //   B/L・SHPT・CNTR・空欄などコンテナの大きさが分からないものは ''（数えない）。
  const GROUPS = ['20DRY', '40DRY', '20RF', '40RF', 'SPECIAL', 'LCL'];
  const GROUP_LABEL = { '20DRY': "📦 20' ドライ", '40DRY': "📦 40' ドライ（GP・HC）", '20RF': "❄️ 20' リーファー", '40RF': "❄️ 40' リーファー", 'SPECIAL': "🧱 特殊（FR・OT・45' ほか）", 'LCL': '📐 LCL（1RT あたり）' };
  function unitGroup(u) {
    if (GROUP_LABEL[u]) return u;
    let t = String(u || '').normalize('NFKC').toUpperCase().replace(/[(（][^)）]*[)）]?/g, ' ').replace(/[\s'’"`]/g, '');
    if (!t) return '';
    if (/^(R\/?T|W\/?M|F\/T|M3|CBM|FRT|REVENUETON)/.test(t) || /CBM|W\/M|R\/T/.test(t)) return 'LCL';
    t = t.replace(/FT|FEET|フィート/g, '');
    const m = t.match(/(?:^|X)(20|40|45)(.*)$/); if (!m) return '';
    const size = m[1], rest = m[2];
    if (/RF|RH|REEF|リーファー|冷凍/.test(rest)) return size === '20' ? '20RF' : '40RF';
    if (size === '45' || /FR|OT|FLAT|OPEN|TK|TANK|PF|フラット|オープン|タンク/.test(rest)) return 'SPECIAL';
    return size === '20' ? '20DRY' : '40DRY';
  }
  const unitLabel = u => GROUP_LABEL[u] || u;
  const perTxt = () => RC.kind === 'air' ? '1kg' : RC.unit === 'LCL' ? '1RT' : '1 本';
  const isOcean = r => r.cat === 'ocean' || /海上運賃|OCEAN\s*FREIGHT|^O\s*\/\s*F\b/i.test(r.nm || '');
  // 航空運賃（1kg あたりの単価だけを比べる＝単位が KG・C/W のもの）
  const isAir = r => r.cat === 'air' || /航空運賃|AIR\s*FREIGHT|^A\s*\/\s*F\b/i.test(r.nm || '');
  const isKgUnit = u => { const k = typeof window.quoteUnitKind === 'function' ? window.quoteUnitKind(u) : ''; return k === 'kg' || k === 'cw' || /^(KG|KGS|KGM|CW|C\/W)$/i.test(String(u || '').trim()); };
  const isKind = r => RC.kind === 'air' ? isAir(r) : isOcean(r);

  // 港の名前から国（マスターの港の国 → 主要港の名前の対応表）
  const _pc = new Map();
  function portCountry(name) {
    const v = String(name || '').trim(); if (!v) return '';
    if (_pc.has(v)) return _pc.get(v);
    let code = '';
    try {
      const all = typeof window.mdGetAll === 'function' ? window.mdGetAll('port') : [];
      const same = typeof window.nameSame === 'function' ? window.nameSame : (a, b) => a === b;
      const m = all.find(x => x.value === v) || all.find(x => { try { return same('port', x.value, v); } catch (e) { return false; } });
      const c = m && (m.details || {}).country;
      if (c && typeof window.findCountry === 'function') { const f = window.findCountry(String(c)); code = f ? f.code : String(c).toUpperCase(); }
      if (!code && typeof window.guessPortCountry === 'function') code = window.guessPortCountry(v) || '';
    } catch (e) { code = ''; }
    _pc.set(v, code);
    return code;
  }
  const countriesOf = s => [...new Set(String(s || '').split(/[,，、]/).map(p => portCountry(p)).filter(Boolean))];
  const cLabel = c => (typeof window.countryJa === 'function' ? window.countryJa(c) : c) || c;

  // 為替：その行の通貨 → 表示の通貨（1 外貨＝X 円のレートを使う・取れなければ外す）
  function conv(v, from, to) {
    if (v == null || !isFinite(v)) return null;
    from = (from || 'JPY').toUpperCase(); to = (to || 'JPY').toUpperCase();
    if (from === to) return v;
    if (typeof window.toJPY !== 'function') return null;
    const j = window.toJPY(v, from), one = window.toJPY(1, to);
    return isFinite(j) && isFinite(one) && one > 0 ? j / one : null;
  }

  // ---------- 時期の区切り ----------
  function buckets() {
    const now = new Date(), out = [];
    if (RC.gran === 'week') {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate()); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      const n = RC.span === 6 ? 13 : RC.span === 24 ? 52 : 26;
      for (let i = n - 1; i >= 0; i--) { const s = new Date(d.getTime() - i * 7 * DAY); out.push({ key: ymd(s), from: s.getTime(), to: s.getTime() + 7 * DAY, label: (s.getMonth() + 1) + '/' + s.getDate(), year: i === n - 1 || (s.getMonth() === 0 && s.getDate() <= 7) ? String(s.getFullYear()) : '' }); }
    } else {
      for (let i = RC.span - 1; i >= 0; i--) {
        const s = new Date(now.getFullYear(), now.getMonth() - i, 1), e = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
        out.push({ key: s.getFullYear() + '-' + String(s.getMonth() + 1).padStart(2, '0'), from: s.getTime(), to: e.getTime(), label: (s.getMonth() + 1) + '月', year: s.getMonth() === 0 || i === RC.span - 1 ? String(s.getFullYear()) : '' });
      }
    }
    return out;
  }
  const idxOf = (bs, t) => { if (!t) return -1; for (let i = 0; i < bs.length; i++) if (t >= bs[i].from && t < bs[i].to) return i; return -1; };

  // ---------- アプリの運賃 ----------
  function appRows() { return typeof window.statsRateRows === 'function' ? (window.statsRateRows() || []) : []; }
  function appData(bs) {
    const rows = appRows().filter(isKind);
    const units = new Map(), pols = new Map(), pods = new Map(), raw = new Map();
    rows.forEach(r => {
      const u = unitGroup(r.un); if (u) units.set(u, (units.get(u) || 0) + 1);
      if (u && u === RC.unit) { const w = String(r.un || '').trim(); raw.set(w, (raw.get(w) || 0) + 1); }
      countriesOf(r.pol).forEach(c => pols.set(c, (pols.get(c) || 0) + 1));
      countriesOf(r.pod).forEach(c => pods.set(c, (pods.get(c) || 0) + 1));
    });
    const okSt = s => RC.status === 'won' ? s === '受注' : PRESENTED.includes(s);
    const unitOk = r => RC.kind === 'air' ? isKgUnit(r.un) : unitGroup(r.un) === RC.unit;
    const hit = rows.filter(r => okSt(r.status) && unitOk(r) && countriesOf(r.pol).includes(RC.pol) && countriesOf(r.pod).includes(RC.pod));
    const pts = bs.map(() => ({ s: [], c: [], cases: new Set() }));
    let fxMiss = 0;
    hit.forEach(r => {
      const t = dayNum(r.issue) || r.ts; const i = idxOf(bs, t); if (i < 0) return;
      const s = r.bp != null ? conv(r.bp, r.bc, RC.ccy) : null, c = r.pp != null ? conv(r.pp, r.pc, RC.ccy) : null;
      if ((r.bp != null && s == null) || (r.pp != null && c == null)) fxMiss++;
      if (s != null && s > 0) pts[i].s.push(s);
      if (c != null && c > 0) pts[i].c.push(c);
      pts[i].cases.add(r.caseId || r.caseName);
    });
    const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    return {
      sell: pts.map(p => avg(p.s)), cost: pts.map(p => avg(p.c)), n: pts.map(p => Math.max(p.s.length, p.c.length)), cases: pts.map(p => p.cases.size),
      total: pts.reduce((x, p) => x + Math.max(p.s.length, p.c.length), 0), matched: hit.length, ocean: rows.length, fxMiss,
      units: GROUPS.filter(g => units.has(g)).map(g => [g, units.get(g)]), raw: [...raw.entries()].sort((a, b) => b[1] - a[1]), pols: [...pols.entries()].sort((a, b) => b[1] - a[1]), pods: [...pods.entries()].sort((a, b) => b[1] - a[1]),
    };
  }

  // ---------- 記事の運賃・指数 ----------
  function marketSeries(arts) {
    const m = new Map();
    (arts || []).forEach(a => (Array.isArray(a.metrics) ? a.metrics : []).forEach(x => {
      if (!x || !x.name || !isFinite(+x.value)) return;
      if (window.NewsSchema && window.NewsSchema.canonMetric) x = window.NewsSchema.canonMetric(x); // 書き方の違いをそろえる
      const key = [x.name, x.route || '', x.unit || ''].join('|');
      let e = m.get(key); if (!e) { e = { key, name: x.name, route: x.route || '', unit: x.unit || '', pts: [], arts: new Set() }; m.set(key, e); }
      e.pts.push({ t: dayNum(x.date) || dayNum(a.pub_date), v: +x.value, a: a.id }); e.arts.add(a.id);
    }));
    const podJa = cLabel(RC.pod), polJa = cLabel(RC.pol);
    const airish = e => /航空|AIR|TAC|BAI|\/\s*KG|キロ/i.test(e.name + ' ' + e.unit);
    const score = e => (e.route.includes(podJa) ? 4 : 0) + (/東南アジア|アジア/.test(e.route) ? 2 : 0) + (e.route.includes(polJa) ? 1 : 0) + (RC.kind === 'air' ? (airish(e) ? 8 : 0) : (airish(e) ? -8 : 0));
    return [...m.values()].sort((a, b) => score(b) - score(a) || b.pts.length - a.pts.length);
  }
  function seriesLabel(e) { return e.name + (e.route ? '（' + e.route + '）' : '') + (e.unit ? '・' + e.unit : ''); }
  function marketData(e, bs) {
    if (!e) return null;
    const acc = bs.map(() => []);
    e.pts.forEach(p => { const i = idxOf(bs, p.t); if (i >= 0) acc[i].push(p.v); });
    return acc.map(a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  }

  // ---------- 描く（SVG・線は 2px・点は 8px・目盛りは 1 つ） ----------
  const C = { sell: 'var(--rc-sell)', cost: 'var(--rc-cost)', mkt: 'var(--rc-mkt)' };
  function niceTicks(lo, hi) {
    if (lo === hi) { lo = lo * 0.9; hi = hi * 1.1 || 1; }
    const span = hi - lo, raw = span / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), st = [1, 2, 2.5, 5, 10].map(x => x * mag).find(x => x >= raw) || raw;
    const a = Math.floor(lo / st) * st, b = Math.ceil(hi / st) * st, out = [];
    for (let v = a; v <= b + st / 2; v += st) out.push(+v.toFixed(6));
    return out;
  }
  // 画面の幅に合わせて描く（拡大・縮小しないので文字はいつも 12px）
  function plotWidth() {
    const r = $('inRoot'); const w = r ? r.clientWidth : 0;
    return Math.max(300, Math.min(1180, (w || 790) - 34));
  }
  function chart(id, bs, lines, opt) {
    const W = plotWidth(), narrow = W < 560, H = opt.h || (narrow ? 200 : 230), L = narrow ? 48 : 64, R = narrow ? 86 : 110, T = 14, B = 38;
    const vals = lines.flatMap(l => l.v.filter(v => v != null));
    if (!vals.length) return '';
    const ticks = niceTicks(Math.min(...vals), Math.max(...vals)), lo = ticks[0], hi = ticks[ticks.length - 1];
    const x = i => L + (bs.length === 1 ? (W - L - R) / 2 : i * (W - L - R) / (bs.length - 1));
    const y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo || 1));
    const every = Math.max(1, Math.ceil(bs.length / Math.max(3, Math.floor((W - L - R) / 52))));
    let g = '<g class="rc-grid">' + ticks.map(t => '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(t) + '" y2="' + y(t) + '"/><text x="' + (L - 8) + '" y="' + (y(t) + 4) + '" text-anchor="end">' + esc(opt.tick ? opt.tick(t) : t.toLocaleString('ja-JP')) + '</text>').join('') + '</g>';
    g += '<g class="rc-xl">' + bs.map((b, i) => i % every === 0 || i === bs.length - 1 ? '<text x="' + x(i) + '" y="' + (H - 22) + '" text-anchor="middle">' + esc(b.label) + '</text>' + (b.year ? '<text class="rc-yr" x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(b.year) + '</text>' : '') : '').join('') + '</g>';
    const labels = [];
    lines.forEach(l => {
      // 続いている時期は実線、データの無い時期をはさむところは点線でつなぐ
      let d = '', gap = '', prev = -1;
      l.v.forEach((v, i) => {
        if (v == null) return;
        const pt = x(i).toFixed(1) + ' ' + y(v).toFixed(1);
        if (prev < 0) d += 'M' + pt;
        else if (i === prev + 1) d += 'L' + pt;
        else { gap += 'M' + x(prev).toFixed(1) + ' ' + y(l.v[prev]).toFixed(1) + 'L' + pt; d += 'M' + pt; }
        prev = i;
      });
      if (gap) g += '<path class="rc-line rc-gap" d="' + gap + '" stroke="' + l.color + '"/>';
      g += '<path class="rc-line" d="' + d + '" stroke="' + l.color + '"/>';
      g += l.v.map((v, i) => v == null ? '' : '<circle class="rc-dot" cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="4" fill="' + l.color + '"/>').join('');
      let li = -1; l.v.forEach((v, i) => { if (v != null) li = i; });
      if (li >= 0) labels.push({ y: y(l.v[li]), x: x(li), text: l.short + ' ' + (opt.tick ? opt.tick(l.v[li]) : l.v[li].toLocaleString('ja-JP')), color: l.color });
    });
    labels.sort((a, b) => a.y - b.y).forEach((lb, i, arr) => { if (i && lb.y - arr[i - 1].y < 15) lb.y = arr[i - 1].y + 15; });
    g += labels.map(lb => '<rect x="' + (W - R + 8) + '" y="' + (lb.y - 5.5) + '" width="10" height="3" rx="1.5" fill="' + lb.color + '"/><text class="rc-end" x="' + (W - R + 22) + '" y="' + lb.y + '">' + esc(lb.text) + '</text>').join('');
    g += '<line class="rc-cross" id="' + id + 'X" x1="0" x2="0" y1="' + T + '" y2="' + (H - B) + '" visibility="hidden"/>';
    return '<svg class="rc-svg" id="' + id + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(opt.aria || '') + '" data-l="' + L + '" data-r="' + R + '" data-n="' + bs.length + '" data-w="' + W + '">' + g + '</svg>';
  }
  const legend = items => '<div class="rc-legend">' + items.map(it => '<span><i style="background:' + it.color + '"></i>' + esc(it.label) + '</span>').join('') + '</div>';

  // 自社の売単価と市況を、同じ 2 つの時期（直近の値と、その 3 区切り前より前でいちばん近い値）で比べる
  function changeOf(arr, bs) {
    const ix = []; (arr || []).forEach((v, i) => { if (v != null && v > 0) ix.push(i); });
    if (ix.length < 2) return null;
    const b = ix[ix.length - 1]; let a = ix.filter(i => i <= b - 3).pop(); if (a == null) a = ix[0];
    return { pct: (arr[b] - arr[a]) / arr[a] * 100, from: bs[a], to: bs[b], a, b };
  }
  const pctTxt = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(Math.round(v)) + '%';
  const binLabel = b => (b.year ? b.year + '年' : '') + b.label;
  function verdictHtml(bs, A, M, cur) {
    const s = changeOf(A.sell, bs), m = M ? changeOf(M, bs) : null;
    const lastI = arr => { let k = -1; (arr || []).forEach((v, i) => { if (v != null) k = i; }); return k; };
    const li = lastI(A.sell), lc = lastI(A.cost);
    const mg = li >= 0 && li === lc && A.sell[li] > 0 ? (A.sell[li] - A.cost[li]) / A.sell[li] * 100 : null;
    const mgTxt = mg == null ? '' : '<span class="rc-v-sub">いまの粗利率の目安 ' + mg.toFixed(1) + '%（' + esc(binLabel(bs[li])) + '・売と仕入の平均から）</span>';
    if (!s && !m) return '';
    let tone = '', head = '', tip = '';
    if (s && m) {
      const d = s.pct - m.pct;
      head = '市況は ' + pctTxt(m.pct) + '（' + binLabel(m.from) + '→' + binLabel(m.to) + '）、自社の売単価は ' + pctTxt(s.pct) + '（' + binLabel(s.from) + '→' + binLabel(s.to) + '）';
      if (Math.abs(d) < 5) { tone = 'same'; tip = '市況とほぼ同じ動きです。'; }
      else if (d < 0) { tone = m.pct > 0 ? 'low' : 'same'; tip = m.pct > 0 ? '市況ほど上げていません。仕入の値上げを売値に乗せきれているか確かめましょう。' : '市況より大きく下げています。粗利が削れていないか確かめましょう。'; }
      else { tone = 'high'; tip = '市況より上げています。お客様に高く見えていないか、競合の動きを確かめましょう。'; }
    } else if (s) {
      head = '自社の売単価は ' + pctTxt(s.pct) + '（' + binLabel(s.from) + '→' + binLabel(s.to) + '）'; tip = '比べる市況の数字はまだありません（記事の数字が貯まると比べられます）。';
    } else {
      head = '市況は ' + pctTxt(m.pct) + '（' + binLabel(m.from) + '→' + binLabel(m.to) + '）'; tip = 'この条件の自社の見積がまだ少ないため、比べられません。';
    }
    return '<div class="rc-verdict' + (tone ? ' is-' + tone : '') + '" role="status"><b class="rc-v-h">' + esc(head) + '</b><span class="rc-v-tip">' + esc(tip) + '</span>' + mgTxt +
      (s && m && cur ? '<span class="rc-v-sub">市況＝' + esc(seriesLabel(cur)) + '（区間・単位が見積と違うことがあります）</span>' : '') + '</div>';
  }
  // ---------- 画面 ----------
  function opts(list, cur, label) {
    const has = list.some(([k]) => k === cur);
    return (has ? [] : [[cur, 0]]).concat(list).map(([k, n]) => '<option value="' + esc(k) + '"' + (k === cur ? ' selected' : '') + '>' + esc(label(k)) + (n ? '（' + n + '）' : '') + '</option>').join('');
  }
  function html(ctx) {
    _ctx = ctx;
    if (!GROUP_LABEL[RC.unit]) RC.unit = unitGroup(RC.unit) || '40DRY';   // 以前の値（40HC など）はまとめた種類へ
    const rowsNow = typeof window.cloudGetAllRows === 'function' ? (window.cloudGetAllRows() || []) : [];
    if (!rowsNow.length && !_loading && typeof window.cloudListPresets === 'function') {
      _loading = true;
      Promise.resolve(window.cloudListPresets(true)).catch(() => { }).then(() => { _loading = false; if (ctx.rerender) ctx.rerender(); });
    }
    const bs = buckets();
    const A = appData(bs);
    const series = marketSeries(ctx.rows);
    let cur = series.find(e => e.key === RC.series) || series[0] || null;
    const M = marketData(cur, bs);
    _last = { bs, A, M, cur };
    const ccy = RC.ccy;
    const sel = (k, list, cur2, aria) => '<select class="in-select rc-pill" data-rc="' + k + '" aria-label="' + aria + '">' + list + '</select>';
    const head = '<div class="rc-filters">' +
      '<span class="rc-modes rc-kind" role="group" aria-label="輸送の種類"><button type="button" class="in-chip' + (RC.kind === 'sea' ? ' is-on' : '') + '" data-rc="kind" data-v="sea" aria-pressed="' + (RC.kind === 'sea') + '">🚢 海上</button><button type="button" class="in-chip' + (RC.kind === 'air' ? ' is-on' : '') + '" data-rc="kind" data-v="air" aria-pressed="' + (RC.kind === 'air') + '" title="航空運賃（1kg あたり）">✈️ 航空</button></span>' +
      '<span class="rc-route">' + sel('pol', opts(A.pols, RC.pol, cLabel), 0, '積み地') + '<span class="rc-arrow" aria-hidden="true">→</span>' + sel('pod', opts(A.pods, RC.pod, cLabel), 0, '揚げ地') + '</span>' +
      (RC.kind === 'air' ? '<span class="rc-unit-fixed">1kg あたり</span>' : sel('unit', opts(A.units, RC.unit, unitLabel), 0, '単位')) +
      sel('span', [[6, '6 か月'], [12, '12 か月'], [24, '24 か月']].map(([v, l]) => '<option value="' + v + '"' + (RC.span === v ? ' selected' : '') + '>' + l + '</option>').join(''), 0, '期間') +
      sel('ccy', '<option value="USD"' + (ccy === 'USD' ? ' selected' : '') + '>USD</option><option value="JPY"' + (ccy === 'JPY' ? ' selected' : '') + '>円</option>', 0, '通貨') +
      '<details class="rc-more"' + (RC.status !== 'presented' || RC.gran !== 'month' ? ' open' : '') + '><summary>⋯ 見積の種類・区切り</summary><div class="rc-more-b">' +
        '<label>見積 <select class="in-select" data-rc="status"><option value="presented"' + (RC.status === 'presented' ? ' selected' : '') + '>提示した見積すべて</option><option value="won"' + (RC.status === 'won' ? ' selected' : '') + '>受注だけ</option></select></label>' +
        '<label>区切り <select class="in-select" data-rc="gran"><option value="month"' + (RC.gran === 'month' ? ' selected' : '') + '>月ごと</option><option value="week"' + (RC.gran === 'week' ? ' selected' : '') + '>週ごと</option></select></label></div></details>' +
      '<span class="rc-modes" role="group" aria-label="見せ方"><button type="button" class="in-chip' + (RC.mode === 'split' ? ' is-on' : '') + '" data-rc="mode" data-v="split" aria-pressed="' + (RC.mode === 'split') + '">上下に分けて</button><button type="button" class="in-chip' + (RC.mode === 'index' ? ' is-on' : '') + '" data-rc="mode" data-v="index" aria-pressed="' + (RC.mode === 'index') + '" title="最初の時点を 100 にそろえて向きを比べる">向きを比べる</button></span>' +
      '</div>';
    // 答えのカード（今のいちばん新しい値と、その前の値からの増減）
    const lastTwo = arr => { const ix = []; (arr || []).forEach((v, i) => { if (v != null) ix.push(i); }); const a = ix[ix.length - 1], b = ix[ix.length - 2]; return a == null ? null : { v: arr[a], at: bs[a], prev: b == null ? null : arr[b], pat: b == null ? null : bs[b] }; };
    const card = (label, o, unit, pct) => {
      if (!o) return '<div class="rc-card is-empty"><span class="rc-card-l">' + esc(label) + '</span><span class="rc-card-n">—</span><span class="rc-card-s">まだ数字がありません</span></div>';
      const d = o.prev == null ? null : o.v - o.prev;
      const when = o.pat ? (o.pat.year ? o.pat.year + '年' : '') + o.pat.label : '';
      const dt = d == null ? '比べる時期がありません' : (d > 0 ? '▲ +' : d < 0 ? '▼ ' : '±') + (pct && o.prev ? Math.round(d / o.prev * 100) + '%' : num(d)) + '（' + when + 'から）';
      return '<div class="rc-card"><span class="rc-card-l">' + esc(label) + '（' + esc((o.at.year ? o.at.year + '年' : '') + o.at.label) + '）</span><span class="rc-card-n">' + (ccy === 'JPY' && unit !== 'mkt' ? '¥' + Math.round(o.v).toLocaleString('ja-JP') : num(o.v)) + '<small> ' + esc(unit === 'mkt' ? (cur && cur.unit) || '' : ccy === 'JPY' ? '' : ccy) + '</small></span><span class="rc-card-s' + (d > 0 ? ' is-up' : d < 0 ? ' is-down' : '') + '">' + esc(dt) + '</span></div>';
    };
    const routeTxt = cLabel(RC.pol) + '→' + cLabel(RC.pod) + '・' + (RC.kind === 'air' ? '航空 1kg あたり' : unitLabel(RC.unit));
    const kindJa = RC.kind === 'air' ? '航空運賃' : '海上運賃';
    const tick = v => ccy === 'JPY' ? '¥' + Math.round(v).toLocaleString('ja-JP') : num(v);
    const hasApp = A.sell.some(v => v != null) || A.cost.some(v => v != null);
    const hasMkt = !!(M && M.some(v => v != null));
    // ひと言の判定：自社の見積（売単価）と市況の、同じ期間の上がり下がり
    const verdict = verdictHtml(bs, A, hasMkt ? M : null, cur);
    const cards = verdict + '<div class="rc-cards">' + card('見積の売単価の平均', lastTwo(A.sell), 'app') + card('見積の仕入単価の平均', lastTwo(A.cost), 'app') + card(cur ? '市況 ' + seriesLabel(cur) : '市況（記事の運賃・指数）', hasMkt ? lastTwo(M) : null, 'mkt', true) + '</div>';
    const fewBadge = A.total && A.total < 5 ? '<span class="rc-few" title="明細の数が少ないので目安です">件数 ' + A.total + '・目安</span>' : '';
    const mktSel = series.length ? '<label class="rc-mkt-sel">市況の線 <select class="in-select" data-rc="series">' + series.map(e => '<option value="' + esc(e.key) + '"' + (cur && e.key === cur.key ? ' selected' : '') + '>' + esc(seriesLabel(e)) + '（' + e.pts.length + '）</option>').join('') + '</select></label>' : '';
    const appEmpty = '<div class="rc-empty"><b>' + esc(routeTxt) + ' の' + kindJa + 'の明細が、この期間にありません。</b>' +
      (A.ocean ? '<span>' + kindJa + 'の明細は全部で ' + A.ocean + ' 行あります。積み地・揚げ地' + (RC.kind === 'air' ? '' : '・単位') + 'を変えると見つかるかもしれません' + (RC.kind === 'air' ? '（単位が KG・C/W の行だけを数えます）。' : '（単位は「40\'GP/HC」「40\'HQ」「40\'」などの書き方の違いをまとめて数えます。B/L・CNTR・空欄など大きさの分からない単位は数えません）。') + '</span>'
               : '<span>' + (rowsNow.length ? 'カテゴリが「' + (RC.kind === 'air' ? '✈️ 航空運賃' : '🚢 海上運賃') + '」の明細がまだありません。' : '案件を読み込んでいます…（ログインしていないと読み込めません）') + '</span>') + '</div>';
    const mktEmpty = '<div class="rc-empty"><b>記事から取り出した運賃・指数の数字が' + (series.length ? 'この期間にありません。' : 'まだありません。') + '</b><span>' +
      (ctx.noMetrics ? (window._myRole === 'admin' ? '管理者が docs/sql/industry-news.sql をもう一度 Supabase で実行すると、数字を保存できるようになります（合言葉は消えません）。' : '管理者が準備を進めています。準備ができると、記事の数字がここに貯まります。')
                     : '毎朝の取り込みで、記事に書いてある SCFI などの数字を取り出して貯めていきます。貯まると、ここに線が出ます。') + '</span></div>';
    let body = '';
    if (RC.mode === 'index') {
      const idx = arr => { const f = (arr || []).find(v => v != null && v > 0); return (arr || []).map(v => v == null || !f ? null : v / f * 100); };
      const lines = [];
      if (hasApp) { lines.push({ v: idx(A.sell), color: C.sell, short: '売' }, { v: idx(A.cost), color: C.cost, short: '仕入' }); }
      if (hasMkt) lines.push({ v: idx(M), color: C.mkt, short: '市況' });
      _last.lines = lines.map(l => ({ ...l, fmt: v => v == null ? '—' : v.toFixed(0) }));
      body = '<section class="rc-panel"><h3 class="in-sub">' + esc(routeTxt) + ' と市況の向き（それぞれ最初の時点＝100）</h3>' + mktSel +
        legend([].concat(hasApp ? [{ color: C.sell, label: '売単価の平均' }, { color: C.cost, label: '仕入単価の平均' }] : [], hasMkt ? [{ color: C.mkt, label: '市況：' + seriesLabel(cur) }] : [])) +
        (lines.length ? '<div class="rc-plot">' + chart('rcIdx', bs, lines, { tick: v => v.toFixed(0), aria: '最初の時点を 100 とした向き' }) + '<div class="rc-tip" hidden></div></div>' : '') +
        (!hasApp ? appEmpty : '') + (!hasMkt ? mktEmpty : '') +
        '<p class="in-note">金額の水準や単位が違うものを、最初の時点を 100 にそろえて、上がった・下がったの向きだけを比べています。値そのものの比較には使えません。</p></section>';
    } else {
      const appLines = [{ v: A.sell, color: C.sell, short: '売', fmt: v => fmt(v, ccy) }, { v: A.cost, color: C.cost, short: '仕入', fmt: v => fmt(v, ccy) }];
      const mktLines = hasMkt ? [{ v: M, color: C.mkt, short: cur.name, fmt: v => v == null ? '—' : v.toLocaleString('ja-JP', { maximumFractionDigits: 1 }) + (cur.unit ? ' ' + cur.unit : '') }] : [];
      _last.lines = appLines.concat(mktLines);
      body = '<section class="rc-panel"><div class="rc-ph"><h3 class="in-sub">🧾 アプリの見積：' + esc(routeTxt) + '<small>' + perTxt() + 'あたりの平均・' + esc(ccy === 'JPY' ? '円' : ccy) + '</small></h3>' + fewBadge + '</div>' +
          (hasApp ? legend([{ color: C.sell, label: '売単価の平均' }, { color: C.cost, label: '仕入単価の平均' }]) + '<div class="rc-plot">' + chart('rcApp', bs, appLines.filter(l => l.v.some(v => v != null)), { tick, aria: routeTxt + 'の売単価と仕入単価の平均' }) + '<div class="rc-tip" hidden></div></div>' +
            '<p class="in-note">対象 ' + A.total + ' 行（' + (RC.status === 'won' ? '受注した見積' : '提示した見積') + '・発行日で区切る・外貨は今の為替レートで換算）。' + (A.fxMiss ? '為替レートが無く換算できない行 ' + A.fxMiss + ' 行は除きました。' : '') +
            (RC.kind !== 'air' && A.raw.length > 1 ? '<br>この種類にまとめた単位の書き方（全部の案件）：' + A.raw.slice(0, 8).map(([k, n]) => esc(k || '（空欄）') + '（' + n + '）').join('・') + (A.raw.length > 8 ? ' ほか' : '') : '') + '</p>'
            : appEmpty) +
        '</section>' +
        '<section class="rc-panel"><div class="rc-ph"><h3 class="in-sub">📰 業界紙の運賃・指数<small>記事の日付で区切って平均</small></h3>' + mktSel + '</div>' +
          (hasMkt ? legend([{ color: C.mkt, label: seriesLabel(cur) }]) + '<div class="rc-plot">' + chart('rcMkt', bs, mktLines, { tick: v => num(v), aria: seriesLabel(cur) }) + '<div class="rc-tip" hidden></div></div>' +
            '<p class="in-note">記事に書いてあった数字を、記事の日付（数字の時点）で区切って平均しています。上の段とは区間・単位が違うことがあります（例：SCFI は上海発）。</p>' : mktEmpty) +
        '</section>';
    }
    // 表で見る（色に頼らず読めるように）
    const tbl = '<details class="rc-table"><summary>表で見る ›</summary><table class="in-trend"><thead><tr><th scope="col">時期</th><th scope="col" class="num">売単価の平均</th><th scope="col" class="num">仕入単価の平均</th><th scope="col" class="num">明細の数</th><th scope="col" class="num">市況' + (cur ? '（' + esc(cur.name) + '）' : '') + '</th></tr></thead><tbody>' +
      bs.map((b, i) => '<tr><td>' + esc((b.year ? b.year + '年' : '') + b.label) + (RC.gran === 'month' ? '' : 'の週') + '</td><td class="num">' + fmt(A.sell[i], ccy) + '</td><td class="num">' + fmt(A.cost[i], ccy) + '</td><td class="num">' + (A.n[i] || '') + '</td><td class="num">' + (M && M[i] != null ? M[i].toLocaleString('ja-JP', { maximumFractionDigits: 1 }) : '—') + '</td></tr>').join('') + '</tbody></table></details>';
    // 関係しそうな記事（運賃・市況のテーマで、区間に揚げ地の国・東南アジアが入るもの）
    const podJa = cLabel(RC.pod);
    const rel = (ctx.rows || []).filter(a => (a.topics || []).includes('運賃・市況') && ((a.routes || []).concat(a.regions || []).some(x => x.includes(podJa) || /東南アジア/.test(x)) || (cur && cur.arts.has(a.id))))
      .slice(0, 6);
    // 見積の数字も市況の数字も無いときは、中身が「—」だけのカードと表を出さず、空の案内だけにする
    if (!hasApp && !hasMkt) body = '<section class="rc-panel rc-panel-empty">' + appEmpty + mktEmpty + '</section>';
    const any = hasApp || hasMkt;
    return head + (RC.mode === 'index' || !any ? '' : cards) + body + (any ? tbl : '') +
      (rel.length && (ctx.rowList || ctx.miniList) ? (ctx.rowList ? '<section class="in-box rc-rel"><h2 class="in-box-h">📰 関係しそうな運賃・市況の記事<small>' + rel.length + ' 本</small></h2>' + ctx.rowList(rel) + '</section>' : '<h2 class="in-h2">📰 関係しそうな運賃・市況の記事</h2>' + ctx.miniList(rel)) : '') +
      '<p class="in-note">アプリに貯まった見積の' + kindJa + 'と、業界紙の記事に出てくる運賃・指数を、同じ時間の軸で並べます。記事の数字は毎朝の取り込みで貯まっていきます。</p>';
  }

  // ---------- 動き（選ぶ・乗せると値が出る） ----------
  function onChange(e) {
    const t = e.target; if (!t.dataset || !t.dataset.rc) return;
    const k = t.dataset.rc;
    if (k === 'span') RC.span = +t.value; else RC[k] = t.value;
    if (_ctx && _ctx.rerender) _ctx.rerender();
  }
  function onClick(e) {
    const b = e.target.closest('[data-rc="mode"],[data-rc="kind"]'); if (!b) return;
    if (b.dataset.rc === 'kind') { if (RC.kind === b.dataset.v) return; RC.kind = b.dataset.v; RC.series = ''; }
    else RC.mode = b.dataset.v;
    if (_ctx && _ctx.rerender) _ctx.rerender();
  }
  function showTip(svg, clientX) {
    if (!_last) return;
    const box = svg.getBoundingClientRect(), W = +svg.dataset.w, L = +svg.dataset.l, R = +svg.dataset.r, n = +svg.dataset.n;
    const sx = (clientX - box.left) * W / box.width;
    const i = n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round((sx - L) / ((W - L - R) / (n - 1)))));
    const xi = L + (n <= 1 ? (W - L - R) / 2 : i * (W - L - R) / (n - 1));
    const cross = $(svg.id + 'X'); if (cross) { cross.setAttribute('x1', xi); cross.setAttribute('x2', xi); cross.setAttribute('visibility', 'visible'); }
    const tip = svg.parentNode.querySelector('.rc-tip'); if (!tip) return;
    const b = _last.bs[i];
    const lines = svg.id === 'rcApp' ? _last.lines.slice(0, 2) : svg.id === 'rcMkt' ? _last.lines.slice(2) : _last.lines;
    tip.innerHTML = '<b>' + esc(b.label) + (RC.gran === 'week' ? 'の週' : '') + '</b>' +
      lines.map(l => '<div><i style="background:' + l.color + '"></i>' + esc(l.short) + '：' + esc(l.fmt(l.v[i])) + '</div>').join('') +
      (svg.id !== 'rcMkt' && _last.A.n[i] ? '<div class="rc-tip-n">明細 ' + _last.A.n[i] + ' 行・案件 ' + _last.A.cases[i] + ' 件</div>' : '');
    tip.hidden = false;
    const px = xi / W * box.width;
    tip.style.left = Math.min(box.width - 170, Math.max(0, px + 12)) + 'px';
  }
  function hideTip(svg) { const c = $(svg.id + 'X'); if (c) c.setAttribute('visibility', 'hidden'); const t = svg.parentNode.querySelector('.rc-tip'); if (t) t.hidden = true; }
  let _rsT = null, _rsW = 0;
  window.addEventListener('resize', () => {
    clearTimeout(_rsT);
    _rsT = setTimeout(() => { if (!$('rcApp') && !$('rcMkt') && !$('rcIdx')) return; const w = plotWidth(); if (w !== _rsW && _ctx && _ctx.rerender) { _rsW = w; _ctx.rerender(); } }, 200);
  });
  function wire(root) {
    if (!root || _wiredRoot === root) return; _wiredRoot = root;
    root.addEventListener('change', onChange);
    root.addEventListener('click', onClick);
    root.addEventListener('pointermove', e => { const s = e.target.closest && e.target.closest('.rc-svg'); if (s) showTip(s, e.clientX); });
    root.addEventListener('pointerout', e => { const s = e.target.closest && e.target.closest('.rc-svg'); if (s && !s.contains(e.relatedTarget)) hideTip(s); });
  }
  window.IndustryRateChart = { html, wire, state: RC, normUnit, unitGroup, appData: () => _last && _last.A, last: () => _last, marketSeries };
})();
