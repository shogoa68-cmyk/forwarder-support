// 📈 傾向（2026-12）：期間を絞って、輸出と輸入・輸送モード・相手の国／港・品物・月ごとの件数を数える。
// 実績を見る（#tab-stats）のサブタブ「📈 傾向」（#statsPane-trend）。stats.js の statsSetPane が window.statsRenderTrend() を呼ぶ。
// 数字を押したときの案件の一覧は、受注分析と同じもの（stats.js が window._statsTrendApi で貸す）。
//  ・日付：見積日（qf-date）。無い見積は作った日（created_at）、それも無ければ最後に直した日。
//  ・数える：見積ぜんぶ／受注だけ／両方を並べる（見積・受注・受注率）。受注率＝受注 ÷ 提示後（受注分析と同じ決まり）。
//  ・相手の国・港：輸出は仕向地（POD）、輸入は積み地（POL）。国は港の名前から推測（data/countries.js guessPortCountry）。
//  ・品物：似た名前をまとめる（お酒・飲料／自動車・部品 など）か、入力のまま。
//  ・表の行を押すとその条件で絞り込む（上にチップ・✕で外す）。前の同じ長さの期間と比べられる。
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAY = 86400000;

  const PERIODS = [['month', '今月'], ['prev', '先月'], ['q3', '直近3ヶ月'], ['half', '半年'], ['year', '今年度'], ['all', '全期間']];
  const st = { period: 'half', from: '', to: '', cmp: true, count: 'both', place: 'country', cargoGroup: true, f: { dir: '', mode: '', place: '', cargo: '' }, more: {} };

  // ---- 品物：似た名前をまとめる（上から順に最初に当たったもの） ----
  const CARGO_GROUPS = [
    ['お酒・飲料', /酒|ワイン|ビール|ウイスキー|ウィスキー|焼酎|リキュール|飲料|beverage|wine|sake|beer|whisk|liquor|drink/i],
    ['ミネラルウォーター・水', /ミネラルウォーター|ウォーター|mineral\s*water|飲料水/i],
    ['自動車・部品', /自動車|車両|中古車|automotive|auto\s*parts|car\s*parts|vehicle|spare\s*parts/i],
    ['機械・設備', /機械|設備|machine|machinery|equipment/i],
    ['食品', /食品|食料|冷凍|food|frozen/i],
    ['家具', /家具|furniture/i],
    ['鉄鋼・金属', /鉄骨|鋼材|鉄鋼|steel|metal|金属/i],
    ['化学品', /化学|樹脂|resin|chemical/i],
    ['衣類・繊維', /衣類|アパレル|繊維|フエルト|フェルト|textile|apparel|garment/i],
  ];
  const nfk = s => String(s || '').normalize('NFKC').trim();
  function cargoKey(raw) {
    const t = nfk(raw); if (!t) return '';
    if (st.cargoGroup) { for (const [lab, re] of CARGO_GROUPS) if (re.test(t)) return lab; }
    return t;
  }

  // ---- 1 件の見積を数えやすい形に ----
  const firstOf = s => String(s || '').split(/[,，、]/)[0].trim();
  function dateOf(p, f) {
    const q = String(f['qf-date'] || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(q)) { const d = new Date(q.slice(0, 10) + 'T00:00:00'); if (!isNaN(d)) return { t: d.getTime(), by: 'qdate' }; }
    const c = p.created_at ? new Date(p.created_at) : null;
    if (c && !isNaN(c)) return { t: c.getTime(), by: 'created' };
    const u = p.updated_at ? new Date(p.updated_at) : null;
    return { t: u && !isNaN(u) ? u.getTime() : 0, by: 'updated' };
  }
  function routeOf(f, key) {
    try { const rs = JSON.parse(f['z2-routes-data'] || '[]'); if (Array.isArray(rs)) { const r = rs.find(x => x && !x.ng && x[key]) || rs.find(x => x && x[key]); if (r) return String(r[key]).trim(); } } catch (e) {}
    return '';
  }
  function caseOf(p) {
    const d = p.data || {}, f = d.fields || {};
    const dt = dateOf(p, f);
    const dir = String(f['cond-direction'] || '').trim();
    let modes = [];
    if (typeof window.quoteCaseConds === 'function' && (f['cond-mode'] || f['cond-packing-patterns'] || f['z2-routes-data'])) modes = window.quoteCaseConds(f).modes || [];
    else if (p.transport_mode) modes = (typeof window.caseCondList === 'function' ? window.caseCondList(p.transport_mode) : [p.transport_mode]);
    modes = modes.map(m => String(m).trim()).filter(Boolean);
    const pod = firstOf(p.pod || f.z2Pod || routeOf(f, 'pod'));
    const pol = firstOf(p.pol || f.z2Pol || routeOf(f, 'pol'));
    const port = dir === 'import' ? pol : pod;
    const cc = port && typeof window.guessPortCountry === 'function' ? window.guessPortCountry(port) : null;
    const country = cc ? (typeof window.countryJa === 'function' ? window.countryJa(cc) : cc) : '';
    const fp = typeof window._statsTrendApi === 'object' && window._statsTrendApi.firstPresented ? window._statsTrendApi.firstPresented(f) : null;
    return {
      id: p.id, src: 'cloud', t: dt.t, by: dt.by,
      ts: dt.t, sentAt: fp ? fp.getTime() : 0,
      status: String(p.status || f['qf-status'] || '').trim() || '下書き中',
      name: String(p.name || '').trim() || String(f['qf-ref'] || '').trim() || '（名称なし）',
      customer: String(p.customer || f['qf-customer'] || '').trim(),
      dir, modes, port: port.toUpperCase(), country, cargo: nfk(f['cond-cargo']),
    };
  }

  // ---- 期間 ----
  const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  function range() {
    const now = new Date(), y = now.getFullYear(), m = now.getMonth();
    const end = new Date(y, m + 1, 1).getTime();   // 今月末の次の日（その手前まで）
    if (st.period === 'custom') {
      const a = st.from ? new Date(st.from + 'T00:00:00').getTime() : 0;
      const b = st.to ? new Date(st.to + 'T00:00:00').getTime() + DAY : end;
      return { a: isNaN(a) ? 0 : a, b: isNaN(b) ? end : b };
    }
    if (st.period === 'all') return { a: 0, b: Infinity };
    if (st.period === 'month') return { a: new Date(y, m, 1).getTime(), b: end };
    if (st.period === 'prev') return { a: new Date(y, m - 1, 1).getTime(), b: new Date(y, m, 1).getTime() };
    if (st.period === 'q3') return { a: new Date(y, m - 2, 1).getTime(), b: end };
    if (st.period === 'half') return { a: new Date(y, m - 5, 1).getTime(), b: end };
    if (st.period === 'year') { const fy = m >= 3 ? y : y - 1; return { a: new Date(fy, 3, 1).getTime(), b: new Date(fy + 1, 3, 1).getTime() }; }
    return { a: 0, b: Infinity };
  }
  function prevRange(r) {
    if (!r.a || r.b === Infinity) return null;
    // 月の区切りの期間は「前の同じ月数」、日付で選んだ期間は「前の同じ日数」
    if (st.period !== 'custom') {
      const A = new Date(r.a), B = new Date(r.b);
      const months = (B.getFullYear() - A.getFullYear()) * 12 + B.getMonth() - A.getMonth();
      return { a: new Date(A.getFullYear(), A.getMonth() - months, 1).getTime(), b: r.a };
    }
    return { a: r.a - (r.b - r.a), b: r.a };
  }
  const fmtD = t => { const d = new Date(t); return d.getFullYear() + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0'); };
  const rangeText = r => (r.a ? fmtD(r.a) : 'はじめ') + '〜' + (r.b === Infinity ? 'いま' : fmtD(r.b - DAY));

  // ---- 数える ----
  const api = () => window._statsTrendApi || {};
  const isSent = s => (api().isSent ? api().isSent(s) : ['提示済み', '提出済み', 'ヨコヨコ提示', '受注', '失注'].includes(s));
  const won = c => c.status === '受注';
  const rate = list => { const s = list.filter(c => isSent(c.status)); return s.length ? Math.round(list.filter(won).length / s.length * 100) : null; };
  const base = list => st.count === 'won' ? list.filter(won) : list;   // 棒の長さ・並び順の元
  function num(list, title) {
    if (!list.length) return '0';
    return api().drill ? api().drill(list, title) : String(list.length);
  }
  const DIR_LABEL = { export: '輸出', import: '輸入', export_import: '往復（輸出入）', '': '未入力' };
  const keyFn = {
    dir: c => [c.dir || ''],
    mode: c => c.modes.length ? c.modes : [''],
    place: c => [st.place === 'country' ? (c.country || (c.port ? '（国が分からない港）' : '')) : c.port],
    cargo: c => [cargoKey(c.cargo)],
  };
  const pass = (c, skip) => Object.keys(st.f).every(k => k === skip || !st.f[k] || keyFn[k](c).includes(st.f[k]));
  function groupBy(list, k) {
    const m = new Map();
    list.forEach(c => keyFn[k](c).forEach(v => { if (!m.has(v)) m.set(v, []); m.get(v).push(c); }));
    return m;
  }
  const cargoLabels = list => { const m = new Map(); list.forEach(c => { if (c.cargo) m.set(c.cargo, (m.get(c.cargo) || 0) + 1); }); return [...m.keys()]; };

  // 表：行（label, 今の期間の list, 前の期間の list）
  function table(k, title, cur, prev, opts) {
    opts = opts || {};
    const g = groupBy(cur, k), gp = prev ? groupBy(prev, k) : null;
    let rows = [...g.entries()].map(([v, list]) => ({ v, list, b: base(list).length }));
    const blank = rows.find(r => r.v === ''); rows = rows.filter(r => r.v !== '');
    rows.sort((a, b) => b.b - a.b || b.list.length - a.list.length || String(a.v).localeCompare(String(b.v), 'ja'));
    if (st.count === 'won') rows = rows.filter(r => r.b > 0);
    const max = Math.max(1, ...rows.map(r => r.b));
    const lim = st.more[k] ? rows.length : (opts.limit || 10);
    const shown = rows.slice(0, lim), rest = rows.slice(lim);
    const colN = st.count === 'won' ? '受注' : '見積';
    let h = '<table class="stats-table trd-table"><thead><tr><th>' + esc(opts.head || title) + '</th><th class="trd-barcol">' + colN + '</th>' +
      (st.count === 'both' ? '<th class="stats-num-col">受注</th><th class="stats-num-col">受注率</th>' : '') +
      (gp ? '<th class="stats-num-col">前の期間</th>' : '') + '</tr></thead><tbody>';
    const row = (lab, list, b, v, cls) => {
      const pl = gp && v != null ? base(gp.get(v) || []).length : null;
      const diff = pl == null ? '' : (b > pl ? '<span class="trd-up">↑ ' + pl + '</span>' : b < pl ? '<span class="trd-down">↓ ' + pl + '</span>' : '<span class="trd-same">→ ' + pl + '</span>');
      const on = v != null && v !== '' && st.f[k] === v;
      const sub = opts.sub && v ? opts.sub(v, list) : '';
      const labHtml = v != null && v !== '' ? '<button type="button" class="trd-pick' + (on ? ' is-on' : '') + '" data-k="' + k + '" data-v="' + esc(v) + '" title="' + (on ? 'この絞り込みを外す' : 'この条件でほかの表も絞り込む') + '">' + esc(lab) + '</button>' : esc(lab);
      const bl = st.count === 'won' ? list.filter(won) : list;
      return '<tr class="' + (cls || '') + '"><td class="stats-val">' + labHtml + (sub ? '<div class="trd-sub">' + esc(sub) + '</div>' : '') + '</td>' +
        '<td class="trd-barcol"><div class="trd-bar-wrap">' + (v != null ? '<div class="trd-bar" style="width:' + Math.max(b ? 2 : 0, Math.round(b / max * 100)) + '%"></div>' : '') + '<span class="trd-n">' + num(bl, title + '：' + lab) + '</span></div></td>' +
        (st.count === 'both' ? '<td class="stats-num-col">' + num(list.filter(won), title + '：' + lab + '・受注') + '</td><td class="stats-num-col">' + (rate(list) == null ? '—' : rate(list) + '%') + '</td>' : '') +
        (gp ? '<td class="stats-num-col">' + (v == null ? '' : diff) + '</td>' : '') + '</tr>';
    };
    shown.forEach(r => { h += row(opts.label ? opts.label(r.v) : r.v, r.list, r.b, r.v); });
    if (rest.length) {
      const rl = [...new Set(rest.flatMap(r => r.list))];
      h += row('ほか ' + rest.length + (opts.unit || ' 件'), rl, base(rl).length, null, 'trd-rest');
    }
    if (blank && blank.list.length) h += row(opts.blank || '未入力', blank.list, base(blank.list).length, '', 'trd-blank');
    h += '</tbody></table>';
    if (rest.length) h += '<button type="button" class="trd-more" data-more="' + k + '">ほか ' + rest.length + (opts.unit || ' 件') + 'もすべて見る ›</button>';
    else if (st.more[k] && rows.length > (opts.limit || 10)) h += '<button type="button" class="trd-more" data-more="' + k + '">上位だけにもどす</button>';
    if (!rows.length && !(blank && blank.list.length)) h = '<p class="stats-empty">この期間の見積はありません。</p>';
    return h;
  }

  function seg(name, cur, items) {
    return '<div class="trd-seg" role="group">' + items.map(([v, l]) => '<button type="button" data-' + name + '="' + v + '" class="' + (cur === v ? 'is-on' : '') + '" aria-pressed="' + (cur === v) + '">' + esc(l) + '</button>').join('') + '</div>';
  }

  function monthChart(list, r) {
    if (!list.length) return '<p class="stats-empty">この期間の見積はありません。</p>';
    let a = r.a || Math.min(...list.map(c => c.t)), b = r.b === Infinity ? Date.now() : r.b - 1;
    const A = new Date(a), B = new Date(b);
    let months = [];
    for (let y = A.getFullYear(), m = A.getMonth(); y < B.getFullYear() || (y === B.getFullYear() && m <= B.getMonth()); m++) { if (m > 11) { m = 0; y++; } months.push([y, m]); if (months.length > 60) break; }
    if (months.length > 24) months = months.slice(-24);
    const by = months.map(([y, m]) => { const s = new Date(y, m, 1).getTime(), e = new Date(y, m + 1, 1).getTime(); return { y, m, list: list.filter(c => c.t >= s && c.t < e) }; });
    const val = x => base(x.list).length;
    const max = Math.max(1, ...by.map(val));
    const cols = by.map(x => {
      const l = base(x.list), ex = l.filter(c => c.dir === 'export').length, im = l.filter(c => c.dir === 'import').length, ot = l.length - ex - im;
      const H = 140, hpx = n => Math.round(n / max * H);
      const lab = (x.m === 0 || x === by[0] ? x.y + '/' : '') + (x.m + 1) + '月';
      return '<div class="trd-mcol"><div class="trd-mval">' + num(l, lab + 'の' + (st.count === 'won' ? '受注' : '見積')) + (st.count === 'both' ? '<small>受注 ' + l.filter(won).length + '</small>' : '') + '</div>' +
        '<div class="trd-mstack" style="height:' + H + 'px">' + (ot ? '<i class="trd-m-ot" style="height:' + hpx(ot) + 'px"></i>' : '') + (im ? '<i class="trd-m-im" style="height:' + hpx(im) + 'px"></i>' : '') + (ex ? '<i class="trd-m-ex" style="height:' + hpx(ex) + 'px"></i>' : '') + '</div>' +
        '<div class="trd-mlab">' + lab + '</div></div>';
    }).join('');
    return '<div class="trd-months" style="--n:' + by.length + '">' + cols + '</div>';
  }

  function render() {
    const e = $('statsPane-trend'); if (!e) return;
    if (api().drillReset) api().drillReset();
    const rows = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
    const all = rows.map(caseOf);
    const r = range(), pr = st.cmp ? prevRange(r) : null;
    const inR = (c, x) => c.t >= x.a && c.t < x.b;
    const curAll = all.filter(c => inR(c, r)), prevAll = pr ? all.filter(c => inR(c, pr)) : null;
    const cur = curAll.filter(c => pass(c)), prev = prevAll ? prevAll.filter(c => pass(c)) : null;
    // 表ごとに「自分の条件以外」で絞る（自分の表の中で別の行も選べるように）
    const curX = k => curAll.filter(c => pass(c, k)), prevX = k => prevAll ? prevAll.filter(c => pass(c, k)) : null;

    let h = '<div class="trd-tool">';
    h += '<div class="trd-line"><span class="trd-lab">期間</span><div class="trd-chips">' +
      PERIODS.map(([v, l]) => '<button type="button" class="trd-chip' + (st.period === v ? ' is-on' : '') + '" data-period="' + v + '">' + l + '</button>').join('') + '</div>' +
      '<label class="trd-date">日付を選ぶ <input type="date" id="trdFrom" value="' + esc(st.period === 'custom' ? st.from : (r.a ? ymd(new Date(r.a)) : '')) + '"></label><span>〜</span>' +
      '<input type="date" id="trdTo" aria-label="終わりの日" value="' + esc(st.period === 'custom' ? st.to : (r.b !== Infinity ? ymd(new Date(r.b - DAY)) : '')) + '"></div>';
    h += '<div class="trd-line"><span class="trd-lab">数える</span>' + seg('count', st.count, [['all', '見積ぜんぶ'], ['won', '受注だけ'], ['both', '両方を並べる']]) +
      '<label class="trd-cmp"><input type="checkbox" id="trdCmp"' + (st.cmp ? ' checked' : '') + (pr ? '' : ' disabled') + '> 前の同じ長さ' + (pr ? '（' + rangeText(pr) + '）' : '') + 'と比べる</label>' +
      '<span class="trd-note">日付は「見積日」。見積日が無い見積は作った日で数えます</span></div>';
    const fk = Object.keys(st.f).filter(k => st.f[k]);
    const FL = { dir: v => DIR_LABEL[v] || v, mode: v => v, place: v => v, cargo: v => v };
    h += '<div class="trd-line trd-filters"><span class="trd-sub2">' + (fk.length ? '絞り込み中：' : '表の名前を押すと、その条件でほかの表も絞り込めます') + '</span>' +
      fk.map(k => '<span class="trd-fchip">' + esc(FL[k](st.f[k])) + '<button type="button" data-unf="' + k + '" aria-label="' + esc(FL[k](st.f[k])) + 'の絞り込みを外す">✕</button></span>').join('') +
      (fk.length > 1 ? '<button type="button" class="trd-clear" data-unf="*">すべて外す</button>' : '') + '</div></div>';

    // 数字のカード
    const sentN = cur.filter(c => isSent(c.status)).length, wonN = cur.filter(won).length;
    const rt = sentN ? Math.round(wonN / sentN * 100) : null;
    const pW = prev ? prev.filter(won).length : null, pS = prev ? prev.filter(c => isSent(c.status)).length : null;
    const dTxt = (n, p, u) => p == null ? '' : '<div class="trd-kd ' + (n > p ? 'up' : n < p ? 'down' : '') + '">前の期間より ' + (n >= p ? '+' : '') + (n - p) + u + '</div>';
    const countries = new Set(cur.map(c => c.country).filter(Boolean));
    const topC = [...groupBy(cur.filter(c => c.country), 'place').entries()];
    const topCountry = st.place === 'country' && topC.length ? topC.sort((a, b) => base(b[1]).length - base(a[1]).length)[0][0] : '';
    const byQ = cur.filter(c => c.by === 'qdate').length;
    h += '<div class="trd-kpis">' +
      '<div class="trd-k"><div class="trd-kl">見積</div><div class="trd-kv">' + num(cur, '見積（' + rangeText(r) + '）') + '<small> 件</small></div>' + dTxt(cur.length, prev ? prev.length : null, ' 件') + '</div>' +
      '<div class="trd-k"><div class="trd-kl">受注</div><div class="trd-kv">' + num(cur.filter(won), '受注（' + rangeText(r) + '）') + '<small> 件</small></div>' + dTxt(wonN, pW, ' 件') + '</div>' +
      '<div class="trd-k"><div class="trd-kl">受注率（提示したうち）</div><div class="trd-kv">' + (rt == null ? '—' : rt + '<small> %</small>') + '</div>' + (pS ? '<div class="trd-kd">前の期間 ' + Math.round(pW / pS * 100) + '%</div>' : '') + '</div>' +
      '<div class="trd-k"><div class="trd-kl">相手の国</div><div class="trd-kv">' + countries.size + '<small> か国</small></div>' + (topCountry ? '<div class="trd-kd">いちばん多い：' + esc(topCountry) + '</div>' : '') + '</div>' +
      '</div>';
    if (cur.length && byQ < cur.length) h += '<p class="trd-hint">' + rangeText(r) + ' の ' + cur.length + ' 件のうち、見積日が入っていない ' + (cur.length - byQ) + ' 件は作った日（または最後に直した日）で数えています。</p>';

    // 輸出と輸入
    const dg = groupBy(curX('dir'), 'dir');
    const dl = k => base(dg.get(k) || []).length;
    const dTot = Math.max(1, dl('export') + dl('import') + dl('export_import'));
    const bar = (k, cls) => dl(k) ? '<button type="button" class="trd-dseg ' + cls + (st.f.dir === k ? ' is-on' : '') + '" data-k="dir" data-v="' + k + '" style="flex:' + dl(k) + '" title="' + DIR_LABEL[k] + ' ' + dl(k) + ' 件（押すと絞り込み）">' + DIR_LABEL[k] + ' ' + dl(k) + (k === 'export' || dl(k) / dTot > 0.25 ? '（' + Math.round(dl(k) / dTot * 100) + '%）' : '') + '</button>' : '';
    h += '<div class="trd-grid">';
    h += '<section class="trd-card"><h3>輸出と輸入</h3><div class="trd-dirbar">' + bar('export', 'ex') + bar('import', 'im') + bar('export_import', 'ot') + '</div>' +
      table('dir', '輸出と輸入', curX('dir'), prevX('dir'), { head: '向き', label: v => DIR_LABEL[v] || v, blank: '未入力' }) + '</section>';
    h += '<section class="trd-card"><h3>輸送モード</h3>' + table('mode', '輸送モード', curX('mode'), prevX('mode'), { head: 'モード' }) +
      '<p class="trd-hint">FCL と LCL など、いくつかの案がある見積は、それぞれのモードに 1 件ずつ数えます。</p></section>';
    const placeHead = st.place === 'country' ? '国' : '港';
    h += '<section class="trd-card"><div class="trd-cardhead"><h3>相手の国・港<small>（輸出＝仕向地／輸入＝積み地）</small></h3>' + seg('place', st.place, [['country', '国'], ['port', '港']]) + '</div>' +
      table('place', '相手の' + placeHead, curX('place'), prevX('place'), { head: placeHead, unit: st.place === 'country' ? ' か国' : ' 港', blank: '港が未入力', sub: st.place === 'country' ? (v, list) => { const ps = [...new Set(list.map(c => c.port).filter(Boolean))]; return ps.slice(0, 4).join('・') + (ps.length > 4 ? ' ほか' : ''); } : null }) + '</section>';
    h += '<section class="trd-card"><div class="trd-cardhead"><h3>品物</h3>' + seg('cg', st.cargoGroup ? '1' : '0', [['1', '似た名前をまとめる'], ['0', '入力のまま']]) + '</div>' +
      table('cargo', '品物', curX('cargo'), prevX('cargo'), { head: '品物', blank: '品物が未入力', sub: st.cargoGroup ? (v, list) => { if (!CARGO_GROUPS.some(g => g[0] === v)) return ''; const ls = cargoLabels(list); return ls.length > 1 ? ls.slice(0, 3).join('・') + (ls.length > 3 ? ' ほか ' + (ls.length - 3) + ' つの書き方' : '') : ''; } : null }) + '</section>';
    h += '</div>';
    h += '<section class="trd-card"><div class="trd-cardhead"><h3>月ごとの件数</h3><span class="trd-legend"><i class="trd-m-ex"></i>輸出 <i class="trd-m-im"></i>輸入 <i class="trd-m-ot"></i>そのほか・未入力</span></div>' + monthChart(cur, r) + '</section>';
    h += '<p class="trd-hint">数字を押すと、その数字のもとになった見積の一覧が出ます（押すとプレビュー）。受注率＝受注 ÷ 提示後の見積（受注分析と同じ決まり）。</p>';
    e.innerHTML = h;
  }

  function onClick(ev) {
    const t = ev.target.closest('button'); if (!t || !$('statsPane-trend').contains(t)) return;
    if (t.dataset.period) { st.period = t.dataset.period; }
    else if (t.dataset.count) st.count = t.dataset.count;
    else if (t.dataset.place) { st.place = t.dataset.place; st.f.place = ''; }
    else if (t.dataset.cg) { st.cargoGroup = t.dataset.cg === '1'; st.f.cargo = ''; }
    else if (t.dataset.unf) { if (t.dataset.unf === '*') Object.keys(st.f).forEach(k => { st.f[k] = ''; }); else st.f[t.dataset.unf] = ''; }
    else if (t.dataset.more) st.more[t.dataset.more] = !st.more[t.dataset.more];
    else if (t.dataset.k) { const k = t.dataset.k, v = t.dataset.v; st.f[k] = st.f[k] === v ? '' : v; }
    else return;
    render();
  }
  function onChange(ev) {
    const t = ev.target;
    if (t.id === 'trdCmp') { st.cmp = t.checked; render(); }
    else if (t.id === 'trdFrom' || t.id === 'trdTo') {
      st.from = $('trdFrom').value; st.to = $('trdTo').value; st.period = 'custom';
      if (st.from && st.to && st.from > st.to) { const x = st.from; st.from = st.to; st.to = x; }
      render();
    }
  }
  let wired = false;
  window.statsRenderTrend = function () {
    const e = $('statsPane-trend'); if (!e) return;
    if (!wired) { e.addEventListener('click', onClick); e.addEventListener('change', onChange); wired = true; }
    render();
  };
  // 試験用：今の状態を外から変える
  window.statsTrendSet = function (patch) { Object.assign(st, patch || {}); if (patch && patch.f) st.f = Object.assign({ dir: '', mode: '', place: '', cargo: '' }, patch.f); render(); };
})();
