// 🤝 同業者の貸し借り（2026-12）：ある時はお客様、ある時はサブコンになる会社（おもに同業者・代理店）について、
//   「仕事をもらった分（その会社がお客様の見積）」と「仕事を出した分（その会社を明細のサブコンに入れた見積）」のつり合いを数える。
//   出す場所は 2 つ：
//     ・実績を見る（#tab-stats）のサブタブ「🤝 同業者の貸し借り」（#statsPane-rcp・stats.js の statsSetPane が window.statsRenderRcp() を呼ぶ）
//     ・マスター詳細の基本情報の下（js/master-tabs.js が window.rcpMount(box, 種類, 名前) を呼ぶ）。両方の役に出てくる会社だけ
//   数え方
//     ・同じ会社：名前（別名をまとめた名前＝nameCanon）が同じか、マスターの「同じ会社」（details.twin・js/master-twin.js の mdTwinOf）でつないだもの
//     ・もらった：その会社がお客様の見積の件数・受注の件数、受注した見積の売上（請求の合計）と粗利（仕入・売の両方が入った行）
//     ・出した：明細のサブコン欄にその会社がある見積の件数・受注の件数、受注した見積でその会社の行の仕入の合計（支払い）
//     ・金額は円に直す（受注分析と同じ決まり・stats.js が window._statsTrendApi で貸す costJ／billJ／pairJ）
//     ・日付は見積日（qf-date）、無ければ作った日、それも無ければ最後に直した日（📈 傾向と同じ）
//     ・札：比べるもの（受注の件数／受注の金額／見積の件数）のうち、もらった分の割合が 40〜60% なら「🤝 つり合い」、
//       それより少なければ「📤 こちらが多く出している」、多ければ「📥 こちらが多くもらっている」
//   クラウドの見積だけ（ローカル保存は数えない）。SQL 不要。
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAY = 86400000;
  const api = () => window._statsTrendApi || {};
  const PERIODS = [['half', '半年'], ['year1', '1年'], ['fy', '今年度'], ['all', '全期間']];
  const BASIS = [['won', '受注の件数'], ['amount', '受注の金額'], ['quote', '見積の件数']];
  const st = { period: 'all', basis: 'won', sort: 'total', showOne: false };

  const canon = (f, v) => { v = String(v == null ? '' : v).trim(); if (!v) return ''; try { return (typeof window.nameCanon === 'function' && window.nameCanon(f, v)) || v; } catch (e) { return v; } };
  // 会社の「まとめの名前」：サブコン側の名前にそろえる（お客様「ABC物流株式会社」⇔ サブコン「ABC物流」をつないでいればどちらも「ABC物流」）
  function keyOf(field, name) {
    const n = canon(field === 'agent' ? 'customer' : field, name) || String(name || '').trim();
    if (!n) return '';
    if (field === 'customer' && typeof window.mdTwinOf === 'function') { try { const t = window.mdTwinOf('customer', n); if (t) return t; } catch (e) {} }
    return n;
  }

  // ---- 1 件の見積 ----
  function dateOf(p, f) {
    const q = String(f['qf-date'] || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(q)) { const d = new Date(q.slice(0, 10) + 'T00:00:00'); if (!isNaN(d)) return d.getTime(); }
    const c = p.created_at ? new Date(p.created_at) : null; if (c && !isNaN(c)) return c.getTime();
    const u = p.updated_at ? new Date(p.updated_at) : null; return u && !isNaN(u) ? u.getTime() : 0;
  }
  function caseOf(p, kc) {
    const d = p.data || {}, f = d.fields || {};
    const fp = api().firstPresented ? api().firstPresented(f) : null;
    const t = dateOf(p, f);
    const c = {
      id: p.id, src: 'cloud', t, ts: t, sentAt: fp ? fp.getTime() : 0,
      status: String(p.status || f['qf-status'] || '').trim() || '下書き中',
      name: String(p.name || '').trim() || String(f['qf-ref'] || '').trim() || '（名称なし）',
      customer: String(p.customer || f['qf-customer'] || '').trim(),
      bill: 0, profit: 0, sv: new Map(),   // sv: まとめの名前 → その会社の行の仕入（円）
    };
    c.ck = c.customer ? kc('customer', c.customer) : '';
    const A = api();
    (d.rows || []).forEach(r => {
      if (!r || r._type !== 'data' || !Array.isArray(r.cells)) return;
      const cl = r.cells;
      const b = A.billJ ? A.billJ(cl) : null; if (b != null) c.bill += b;
      const pr = A.pairJ ? A.pairJ(cl) : { skip: 1 }; if (!pr.skip) c.profit += pr.bill - pr.cost;
      const svn = A.sv ? A.sv(cl) : '';
      if (svn) { const k = kc('sv', svn); if (k) { const cost = A.costJ ? A.costJ(cl) : null; c.sv.set(k, (c.sv.get(k) || 0) + (cost || 0)); } }
    });
    // 明細に行が無くても、見積の「サブコン」一覧（quote_presets.subcons）に名前があれば出した見積に数える（金額は 0）
    (Array.isArray(p.subcons) ? p.subcons : []).forEach(s => { const n = s && (s.name || s); if (n && typeof n === 'string') { const k = kc('sv', n); if (k && !c.sv.has(k)) c.sv.set(k, 0); } });
    return c;
  }

  // ---- 期間 ----
  function range() {
    const now = new Date(), y = now.getFullYear(), m = now.getMonth(), end = new Date(y, m + 1, 1).getTime();
    if (st.period === 'half') return { a: new Date(y, m - 5, 1).getTime(), b: end };
    if (st.period === 'year1') return { a: new Date(y, m - 11, 1).getTime(), b: end };
    if (st.period === 'fy') { const fy = m >= 3 ? y : y - 1; return { a: new Date(fy, 3, 1).getTime(), b: new Date(fy + 1, 3, 1).getTime() }; }
    return { a: 0, b: Infinity };
  }

  // ---- 会社ごとに数える ----
  // 戻り値：Map まとめの名前 → { key, custNames:Set, svNames:Set, got:[見積], gave:[{c, cost}] }
  function collect(rows) {
    const memo = new Map();
    const kc = (f, n) => { const k = f + '\u0000' + n; if (!memo.has(k)) memo.set(k, keyOf(f, n)); return memo.get(k); };
    const out = new Map();
    const get = k => { if (!out.has(k)) out.set(k, { key: k, custNames: new Set(), svNames: new Set(), got: [], gave: [] }); return out.get(k); };
    (rows || []).forEach(p => {
      const c = caseOf(p, kc);
      if (c.ck) { const g = get(c.ck); g.got.push(c); g.custNames.add(canon('customer', c.customer) || c.customer); }
      c.sv.forEach((cost, k) => { if (k === c.ck) return; const g = get(k); g.gave.push({ c, cost }); g.svNames.add(k); });   // 同じ会社がお客様でもサブコンでもある見積は、もらった分だけに数える
    });
    return out;
  }
  const won = c => c.status === '受注';
  function sum(g, r) {
    const inR = c => c.t >= r.a && c.t < r.b;
    const got = g.got.filter(inR), gave = g.gave.filter(x => inR(x.c));
    const gotW = got.filter(won), gaveW = gave.filter(x => won(x.c));
    return {
      got, gave: gave.map(x => x.c), gotW, gaveW: gaveW.map(x => x.c),
      sales: gotW.reduce((s, c) => s + c.bill, 0), profit: gotW.reduce((s, c) => s + c.profit, 0),
      paid: gaveW.reduce((s, x) => s + x.cost, 0),
    };
  }
  // 比べる 2 つの値（もらった, 出した）
  function pair(s, basis) {
    if (basis === 'amount') return [s.sales, s.paid];
    if (basis === 'quote') return [s.got.length, s.gave.length];
    return [s.gotW.length, s.gaveW.length];
  }
  function verdict(s, basis) {
    const [g, v] = pair(s, basis), t = g + v;
    if (!t) return { cls: 'none', icon: '—', t: basis === 'amount' ? 'まだ受注の金額がありません' : basis === 'won' ? 'まだ受注がありません' : 'まだ見積がありません', share: null };
    const sh = g / t;
    const few = basis !== 'amount' && t < 3;
    const base = sh < 0.4 ? { cls: 'gave', icon: '📤', t: 'こちらが多く出している' } : sh > 0.6 ? { cls: 'got', icon: '📥', t: 'こちらが多くもらっている' } : { cls: 'even', icon: '🤝', t: 'つり合い' };
    return Object.assign(base, { share: sh, few });
  }
  const yen = n => '¥' + Math.round(n || 0).toLocaleString('ja-JP');
  const yenShort = n => { n = Math.round(n || 0); const a = Math.abs(n); return a >= 1e8 ? '¥' + (n / 1e8).toFixed(1).replace(/\.0$/, '') + '億' : a >= 1e4 ? '¥' + Math.round(n / 1e4).toLocaleString('ja-JP') + '万' : yen(n); };
  const drill = (list, title) => list.length ? (api().drill ? api().drill(list, title) : String(list.length)) : '0';
  function bar(s, basis) {
    const [g, v] = pair(s, basis), t = g + v;
    if (!t) return '<div class="rcp-bar is-empty"></div>';
    const pg = Math.round(g / t * 100);
    const lab = basis === 'amount' ? [yenShort(g), yenShort(v)] : [g, v];
    return '<div class="rcp-bar" title="もらった ' + lab[0] + '・出した ' + lab[1] + '">' +
      (g ? '<i class="rcp-got" style="flex:' + g + '"><span>' + lab[0] + '</span></i>' : '') +
      (v ? '<i class="rcp-gave" style="flex:' + v + '"><span>' + lab[1] + '</span></i>' : '') + '</div>' +
      '<div class="rcp-bar-cap"><span>📥 もらった ' + pg + '%</span><span>📤 出した ' + (100 - pg) + '%</span></div>';
  }
  const chip = vd => '<span class="rcp-chip is-' + vd.cls + '">' + vd.icon + ' ' + esc(vd.t) + (vd.few ? '<small>（件数が少ない）</small>' : '') + '</span>';
  const displayName = g => [...g.custNames][0] || g.key;

  // ---- 実績を見る「🤝 同業者の貸し借り」 ----
  function render() {
    const e = $('statsPane-rcp'); if (!e) return;
    if (api().drillReset) api().drillReset();
    const rows = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
    const all = collect(rows), r = range();
    let list = [...all.values()].filter(g => g.got.length && g.gave.length).map(g => ({ g, s: sum(g, r) }));
    const total = list.length;
    list = list.filter(x => x.s.got.length || x.s.gave.length);
    list.forEach(x => { x.vd = verdict(x.s, st.basis); const [a, b] = pair(x.s, st.basis); x.tot = a + b; x.gap = b - a; });
    if (st.sort === 'gave') list.sort((a, b) => b.gap - a.gap || b.tot - a.tot);
    else if (st.sort === 'got') list.sort((a, b) => a.gap - b.gap || b.tot - a.tot);
    else list.sort((a, b) => b.tot - a.tot || (b.s.got.length + b.s.gave.length) - (a.s.got.length + a.s.gave.length));

    const seg = (name, cur, items) => '<div class="trd-seg" role="group">' + items.map(([v, l]) => '<button type="button" data-' + name + '="' + v + '" class="' + (cur === v ? 'is-on' : '') + '" aria-pressed="' + (cur === v) + '">' + esc(l) + '</button>').join('') + '</div>';
    let h = '<div class="trd-tool rcp-tool">' +
      '<div class="trd-line"><span class="trd-lab">期間</span><div class="trd-chips">' + PERIODS.map(([v, l]) => '<button type="button" class="trd-chip' + (st.period === v ? ' is-on' : '') + '" data-rperiod="' + v + '">' + l + '</button>').join('') + '</div>' +
      '<span class="trd-note">日付は「見積日」。見積日が無い見積は作った日で数えます</span></div>' +
      '<div class="trd-line"><span class="trd-lab">比べるもの</span>' + seg('rbasis', st.basis, BASIS) +
      '<span class="trd-lab">並べ方</span>' + seg('rsort', st.sort, [['total', '取引の多い順'], ['gave', '出しすぎの順'], ['got', 'もらいすぎの順']]) + '</div></div>';

    const cnt = k => list.filter(x => x.vd.cls === k).length;
    h += '<div class="trd-kpis rcp-kpis">' +
      '<div class="trd-k"><div class="trd-kl">両方の役に出てくる会社</div><div class="trd-kv">' + total + '<small> 社</small></div><div class="trd-kd">この期間に取引があるのは ' + list.length + ' 社</div></div>' +
      '<div class="trd-k is-even"><div class="trd-kl">🤝 つり合い</div><div class="trd-kv">' + cnt('even') + '<small> 社</small></div></div>' +
      '<div class="trd-k is-gave"><div class="trd-kl">📤 こちらが多く出している</div><div class="trd-kv">' + cnt('gave') + '<small> 社</small></div></div>' +
      '<div class="trd-k is-got"><div class="trd-kl">📥 こちらが多くもらっている</div><div class="trd-kv">' + cnt('got') + '<small> 社</small></div></div></div>';

    if (!list.length) {
      h += '<p class="stats-empty">' + (total ? 'この期間に、両方の役で取引のある会社はありません。期間を「全期間」にすると見られます。' : 'お客様としてもサブコンとしても出てくる会社は、まだありません。') + '</p>';
    } else {
      h += '<section class="trd-card"><table class="stats-table rcp-table"><thead><tr><th rowspan="2">会社</th>' +
        '<th colspan="4" class="rcp-h-got">📥 もらった仕事（お客様として）</th><th colspan="3" class="rcp-h-gave">📤 出した仕事（サブコンとして）</th><th rowspan="2" class="rcp-h-bal">つり合い（' + esc(BASIS.find(b => b[0] === st.basis)[1]) + '）</th></tr>' +
        '<tr><th class="stats-num-col">見積</th><th class="stats-num-col">受注</th><th class="stats-num-col">売上</th><th class="stats-num-col">粗利</th>' +
        '<th class="stats-num-col">見積</th><th class="stats-num-col">受注</th><th class="stats-num-col">支払い</th></tr></thead><tbody>';
      list.forEach(({ g, s, vd }) => {
        const nm = displayName(g), other = [...g.custNames, ...g.svNames].filter((v, i, a) => v !== nm && a.indexOf(v) === i);
        h += '<tr><td class="stats-val"><b class="rcp-name">' + esc(nm) + '</b>' + (other.length ? '<div class="trd-sub">サブコンとしての名前：' + esc(other.join('・')) + '</div>' : '') + '</td>' +
          '<td class="stats-num-col">' + drill(s.got, nm + '：もらった見積') + '</td><td class="stats-num-col">' + drill(s.gotW, nm + '：もらった受注') + '</td>' +
          '<td class="stats-num-col">' + (s.gotW.length ? yen(s.sales) : '—') + '</td><td class="stats-num-col">' + (s.gotW.length ? yen(s.profit) : '—') + '</td>' +
          '<td class="stats-num-col">' + drill(s.gave, nm + '：出した見積') + '</td><td class="stats-num-col">' + drill(s.gaveW, nm + '：出した受注') + '</td>' +
          '<td class="stats-num-col">' + (s.gaveW.length ? yen(s.paid) : '—') + '</td>' +
          '<td class="rcp-bal">' + chip(vd) + bar(s, st.basis) + '</td></tr>';
      });
      h += '</tbody></table></section>';
    }
    h += '<p class="trd-hint">「もらった」＝その会社がお客様の見積、「出した」＝明細のサブコン欄にその会社が入っている見積です。売上・粗利・支払いは受注した見積だけを円に直して足しています（支払い＝その会社の行の仕入の合計）。' +
      'お客様とサブコンで名前がちがう登録は、マスターの「同じ会社」でつなぐと 1 社にまとまります。数字を押すと見積の一覧が出ます。</p>';
    e.innerHTML = h;
  }
  function onClick(ev) {
    const t = ev.target.closest('button'); if (!t || !$('statsPane-rcp').contains(t)) return;
    if (t.dataset.rperiod) st.period = t.dataset.rperiod;
    else if (t.dataset.rbasis) st.basis = t.dataset.rbasis;
    else if (t.dataset.rsort) st.sort = t.dataset.rsort;
    else return;
    render();
  }
  let wired = false;
  window.statsRenderRcp = function () {
    const e = $('statsPane-rcp'); if (!e) return;
    if (!wired) { e.addEventListener('click', onClick); wired = true; }
    render();
  };
  window.statsRcpSet = function (patch) { Object.assign(st, patch || {}); render(); };

  // ---- マスター詳細の「🤝 お互いさま」 ----
  // 両方の役に出てくる会社（見積に出てくる）だけ出す。片方だけなら何も出さない
  window.rcpSummary = function (field, name) {
    const rows = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
    const k = keyOf(field === 'sv' ? 'sv' : 'customer', name); if (!k) return null;
    const g = collect(rows).get(k);
    if (!g || !g.got.length || !g.gave.length) return null;
    return { g, all: sum(g, { a: 0, b: Infinity }), half: sum(g, (() => { const n = new Date(); return { a: new Date(n.getFullYear(), n.getMonth() - 5, 1).getTime(), b: Infinity }; })()) };
  };
  window.rcpMount = function (box, field, name) {
    if (!box) return;
    const draw = () => {
      const r = window.rcpSummary(field, name);
      if (!r) { box.hidden = true; box.innerHTML = ''; return; }
      box.hidden = false;
      const s = r.all, vd = verdict(s, 'won'), vm = verdict(s, 'amount');
      const half = r.half;
      box.innerHTML = '<div class="rcp-md-head"><b>🤝 お互いさま</b><span class="rcp-md-sub">この会社とは、仕事をもらうことも出すこともあります（見積から数えています・全期間）</span></div>' +
        '<div class="rcp-md-grid">' +
        '<div class="rcp-md-col is-got"><div class="rcp-md-lab">📥 もらった仕事（お客様として）</div><div class="rcp-md-n">見積 <b>' + s.got.length + '</b> ・ 受注 <b>' + s.gotW.length + '</b></div>' +
        '<div class="rcp-md-m">売上 ' + yen(s.sales) + ' ・ 粗利 ' + yen(s.profit) + '</div></div>' +
        '<div class="rcp-md-col is-gave"><div class="rcp-md-lab">📤 出した仕事（サブコンとして）</div><div class="rcp-md-n">見積 <b>' + s.gave.length + '</b> ・ 受注 <b>' + s.gaveW.length + '</b></div>' +
        '<div class="rcp-md-m">支払い ' + yen(s.paid) + '</div></div></div>' +
        '<div class="rcp-md-bal"><div class="rcp-md-row"><span class="rcp-md-k">受注の件数</span>' + chip(vd) + '</div>' + bar(s, 'won') +
        '<div class="rcp-md-row"><span class="rcp-md-k">受注の金額</span>' + chip(vm) + '</div>' + bar(s, 'amount') + '</div>' +
        '<div class="rcp-md-foot">直近半年：もらった受注 ' + half.gotW.length + ' 件・出した受注 ' + half.gaveW.length + ' 件。ほかの同業者との比べは「実績を見る → 🤝 同業者の貸し借り」。</div>';
    };
    draw();
    // 見積の一覧がまだ読み込まれていなければ、読み込み後にもう一度
    if (!box.innerHTML) setTimeout(() => { if (box.isConnected && !box.innerHTML) draw(); }, 1500);
  };
})();
