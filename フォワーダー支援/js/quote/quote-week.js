// 見積ダッシュボードの［📅 週］表示（2026-12）。進行管理の週（ops-progress.js weekHtml・css/ops-61.css）と同じ形で、
// 今日から 7 日を 7 列に並べる。見積には船の日付が無いため、見積が持っている日付でカードを置く：
//   📮 提出期限（qf-due）      … まだ出していない見積（下書き中・改定中・情報待ち）
//   ⏳ 有効期限（qf-valid-until）… 出して返事を待っている見積（提出済み・ヨコヨコ提示）＝受注か確かめる合図
//   🔔 料金更新の期限（data.priceFollow.due）… 「要フォロー」で入れた日付（受注・失注・辞退のものは出さない）
//   📞 返事の確認（目安）        … 初めて出した日（qf-first-presented）から CHK_DAYS 日たっても「提出済み」のまま。保存しない自動の目安
// 上の帯＝過ぎたもの（提出期限切れ・料金更新の期限切れ・有効期限が切れて 30 日以内なのに返事待ちのまま）。
// 下の段＝提出期限の入っていない、まだ出していない見積。絞り込み・検索は cloud.js が済ませた行（rows）をそのまま使う。
(function () {
  'use strict';
  const CHK_DAYS = 7;          // 返事の確認の目安（初めて出してから何日後か）
  const VAL_OVER_DAYS = 30;    // 有効期限が切れてから何日までを「過ぎたもの」に出すか（古い見積で帯が埋まらないように）
  const OVER_MAX = 8, DAY_MAX = 5;
  const WD = '日月火水木金土';
  const DRAFT = ['下書き中', '改定中', '情報待ち'], SENT = ['提出済み', 'ヨコヨコ提示'], ENDED = ['受注', '失注', '辞退'];
  const KINDS = {
    due: { ico: '📮', lbl: '提出期限', legend: '提出期限（まだ出していない見積）' },
    val: { ico: '⏳', lbl: '有効期限', legend: '有効期限（出した見積の返事待ち）', note: '受注か確認' },
    fol: { ico: '🔔', lbl: '料金更新の期限', legend: '料金更新の期限（要フォロー）' },
    chk: { ico: '📞', lbl: '返事の確認', legend: '返事の確認（目安・自動）', note: '提示から ' + CHK_DAYS + ' 日' },
  };
  const ST = { start: '', kind: '', exp: '', rows: [], ctx: {} };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => (n < 10 ? '0' : '') + n;
  const ymdOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const dateOf = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const addDays = (s, n) => { const d = dateOf(s); d.setDate(d.getDate() + n); return ymdOf(d); };
  const md = s => { const d = dateOf(s); return d ? (d.getMonth() + 1) + '/' + d.getDate() : ''; };
  const todayYmd = () => ymdOf(new Date());
  // 日付の欄（YYYY-MM-DD）または ISO の日時を、この端末の日付（YYYY-MM-DD）にそろえる
  function normDay(v) {
    const s = String(v || '').trim(); if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = new Date(s); return isNaN(d.getTime()) ? '' : ymdOf(d);
  }
  const fieldsOf = r => (r && r.data && r.data.fields) || {};
  const statusOf = r => String((r && r.status) || fieldsOf(r)['qf-status'] || '下書き中').trim();
  const firstPort = s => String(s || '').split(/[,，、/／]/).map(t => t.trim()).filter(Boolean)[0] || '';

  // 1 件の見積から、週に置く出来事（日付・種類）を取り出す
  function eventsOf(r) {
    const f = fieldsOf(r), st = statusOf(r), out = [];
    const due = normDay(f['qf-due']);
    if (due && DRAFT.includes(st)) out.push({ k: 'due', d: due });
    const val = normDay(f['qf-valid-until']);
    if (val && SENT.includes(st)) out.push({ k: 'val', d: val });
    const pf = r && r.data && r.data.priceFollow;
    const fd = pf && normDay(pf.due);
    if (fd && !ENDED.includes(st)) out.push({ k: 'fol', d: fd, note: pf.note || '' });
    const pres = normDay(f['qf-first-presented']);
    if (pres && st === '提出済み') out.push({ k: 'chk', d: addDays(pres, CHK_DAYS), virt: true });
    return out;
  }
  // 過ぎたものの帯に出すか（返事の確認は目安なので出さない）
  function isOver(e, today) {
    if (e.d >= today || e.k === 'chk') return false;
    if (e.k === 'val') return e.d >= addDays(today, -VAL_OVER_DAYS);
    return true;
  }

  function modeTag(r) {
    const f = fieldsOf(r), m = String(f['cond-mode'] || r.transport_mode || ''), dir = String(f['cond-direction'] || '');
    const air = /航空|AIR/i.test(m), land = /陸|国内/.test(m);
    const short = air ? 'AIR' : /LCL/i.test(m) ? 'LCL' : /FCL/i.test(m) ? 'FCL' : land ? '陸送' : m.replace(/^海上（?|）$/g, '').trim();
    const imp = dir === 'import' || dir === 'import_export';
    const d = imp ? '輸入' : dir ? '輸出' : '';
    if (!d && !short) return '';
    return '<span class="qwk-mode' + (imp ? ' is-imp' : '') + '">' + (air ? '✈' : land ? '🚚' : '🚢') + ' ' + esc([d, short].filter(Boolean).join(' ')) + '</span>';
  }
  function placeHtml(r) {
    const f = fieldsOf(r);
    const pol = (firstPort(r.pol) || firstPort(f.z2Pol) || String(f.z1Place || '').trim()).toUpperCase();
    const pod = (firstPort(r.pod) || firstPort(f.z2Pod) || String(f.z3Place || '').trim()).toUpperCase();
    if (!pol && !pod) return '';
    const big = t => '<span class="qwk-pl-b" title="' + esc(t) + '">' + esc(t) + '</span>';
    // 揚げ地を大きく（進行管理の週と同じ）。片方しか無いときはその 1 つを大きく
    if (!pod) return '<span class="qwk-pl">' + big(pol) + '</span>';
    return '<span class="qwk-pl">' + (pol ? '<span class="qwk-pl-s">' + esc(pol) + ' →</span>' : '') + big(pod) + '</span>';
  }
  function refOf(r) { const f = fieldsOf(r); return String(f['qf-ref'] || r.ref || '').trim(); }
  function custOf(r) { return String(r.customer || fieldsOf(r)['qf-customer'] || r.name || '').trim(); }

  // 📜 旧フォーマットの見積（案件タグ「旧フォーマット取込」）は古い紙の見た目（css/old-quote-look.css）
  function isOldFmt(r) { return (Array.isArray(r.tags) ? r.tags : []).some(t => /旧フォーマット取込/.test(String(t))) || /旧フォーマット取込/.test(String(fieldsOf(r)['qf-tags-data'] || '')); }
  function card(o, today) {
    const r = o.r, e = o.e, K = KINDS[e.k], over = isOver(e, today);
    const cx = ST.ctx, who = cx.followerOf ? cx.followerOf(r) : '';
    const ref = refOf(r), cust = custOf(r);
    const note = e.k === 'fol' ? e.note : K.note || '';
    const tip = [ref, cust, r.name, K.lbl + ' ' + md(e.d)].filter(Boolean).join('　');
    return '<button type="button" class="qwk-card is-' + e.k + (over ? ' is-over' : '') + (isOldFmt(r) ? ' is-oldfmt' : '') + '" data-qwk="open" data-id="' + esc(encodeURIComponent(r.id)) + '" title="' + esc(tip) + '">' +
      (ref ? '<span class="qwk-ref">' + esc(ref) + '</span>' : '') +
      '<span class="qwk-cust">' + esc(cust || r.name || '（名前なし）') + '</span>' +
      modeTag(r) + placeHtml(r) +
      '<span class="qwk-what">' + K.ico + ' ' + esc(K.lbl) + (over ? '<small>（' + md(e.d) + '）</small>' : '') + (note ? '<br><small>' + esc(note) + '</small>' : '') + '</span>' +
      '<span class="qwk-foot"><span class="qwk-st">' + esc(statusOf(r)) + '</span>' +
        (who ? '<span class="qwk-who">' + esc(cx.nameFor ? cx.nameFor(who) : who) + '</span>' : '<span class="qwk-who is-none">担当なし</span>') + '</span></button>';
  }

  function html() {
    const rows = ST.rows || [], today = todayYmd();
    const s0 = ST.start || today, days = Array.from({ length: 7 }, (_, i) => addDays(s0, i));
    const all = [];
    rows.forEach(r => eventsOf(r).forEach(e => all.push({ r, e })));
    const cnt = { due: 0, val: 0, fol: 0, chk: 0 };
    all.forEach(o => { if (o.e.d >= days[0] && o.e.d <= days[6]) cnt[o.e.k]++; });
    const evs = ST.kind ? all.filter(o => o.e.k === ST.kind) : all;
    const by = {};
    evs.forEach(o => { if (!isOver(o.e, today)) (by[o.e.d] = by[o.e.d] || []).push(o); });
    const order = { due: 0, fol: 1, val: 2, chk: 3 };
    Object.keys(by).forEach(d => by[d].sort((a, b) => order[a.e.k] - order[b.e.k]));
    const overs = evs.filter(o => isOver(o.e, today)).sort((a, b) => a.e.d.localeCompare(b.e.d));
    const inWeek = days.reduce((n, d) => n + (by[d] || []).length, 0);
    const wd = d => WD[dateOf(d).getDay()];
    const total = cnt.due + cnt.val + cnt.fol + cnt.chk;
    const kchip = (k, lbl, n) => '<button type="button" class="qwk-kind' + (ST.kind === k ? ' is-on' : '') + '" data-qwk="kind" data-k="' + k + '" aria-pressed="' + (ST.kind === k) + '">' + lbl + (n != null ? ' <b>' + n + '</b>' : '') + '</button>';
    let h = '<div class="qwk" id="qwkRoot">' +
      '<div class="qwk-bar"><button type="button" class="qwk-btn" data-qwk="nav" data-d="-1" aria-label="前の 7 日">‹</button>' +
        '<button type="button" class="qwk-btn" data-qwk="today">今週</button><button type="button" class="qwk-btn" data-qwk="nav" data-d="1" aria-label="次の 7 日">›</button>' +
        '<b class="qwk-t"><span class="qwk-t-l">' + md(days[0]) + '（' + wd(days[0]) + '）〜 ' + md(days[6]) + '（' + wd(days[6]) + '）</span><span class="qwk-t-s">' + md(days[0]) + ' 〜 ' + md(days[6]) + '</span></b>' +
        '<small class="qwk-n">この 7 日で ' + inWeek + ' 件</small>' +
        '<span class="qwk-kinds" role="group" aria-label="種類で絞り込み">' + kchip('', 'すべて', total) +
          Object.keys(KINDS).map(k => kchip(k, KINDS[k].ico + ' ' + KINDS[k].lbl.replace('の期限', ''), cnt[k])).join('') + '</span></div>' +
      '<div class="qwk-leg">' + Object.keys(KINDS).map(k => '<span><i class="is-' + k + '"></i>' + KINDS[k].ico + ' ' + esc(KINDS[k].legend) + '</span>').join('') + '</div>';
    if (overs.length) {
      const shown = ST.exp === 'over' ? overs : overs.slice(0, OVER_MAX);
      h += '<div class="qwk-over" role="group" aria-label="過ぎたもの"><b class="qwk-over-l">⚠ 過ぎたもの ' + overs.length + '<small>期限を過ぎて、まだ<br>済んでいない見積</small></b><div class="qwk-over-b">' +
        shown.map(o => card(o, today)).join('') +
        (overs.length > shown.length ? '<button type="button" class="qwk-more" data-qwk="exp" data-d="over">＋ ほか ' + (overs.length - shown.length) + ' 件</button>' : '') + '</div></div>';
    }
    h += '<div class="qwk-grid" role="grid">' + days.map(d => {
      const list = by[d] || [], exp = ST.exp === d, w = dateOf(d).getDay();
      const shown = exp || list.length <= DAY_MAX ? list : list.slice(0, DAY_MAX - 1);
      return '<div class="qwk-day' + (d === today ? ' is-today' : '') + (w === 0 || w === 6 ? ' is-off' : '') + (w === 0 ? ' is-sun' : '') + '" role="gridcell" data-day="' + d + '">' +
        '<div class="qwk-day-h"><b>' + dateOf(d).getDate() + '</b><span>' + WD[w] + '</span>' + (d === today ? '<span class="qwk-today">今日</span>' : '') + '</div>' +
        '<div class="qwk-day-b">' + (list.length ? shown.map(o => card(o, today)).join('') +
          (list.length > shown.length ? '<button type="button" class="qwk-more" data-qwk="exp" data-d="' + d + '">＋ ほか ' + (list.length - shown.length) + ' 件</button>' : '') : '<span class="qwk-none">予定なし</span>') + '</div></div>';
    }).join('') + '</div>';
    if (!ST.kind || ST.kind === 'due') {
      const nod = rows.filter(r => DRAFT.includes(statusOf(r)) && !normDay(fieldsOf(r)['qf-due']));
      if (nod.length) h += '<div class="qwk-nodue"><b>期限なし ' + nod.length + '</b><small>提出期限の入っていない、まだ出していない見積</small><span class="qwk-nodue-b">' +
        nod.slice(0, 8).map(r => '<button type="button" class="qwk-chip" data-qwk="open" data-id="' + esc(encodeURIComponent(r.id)) + '">' + esc(custOf(r) || r.name || '（名前なし）') + ' ・ ' + esc(statusOf(r)) + '</button>').join('') +
        (nod.length > 8 ? '<span class="qwk-chip is-more">ほか ' + (nod.length - 8) + ' 件</span>' : '') + '</span>' +
        '<button type="button" class="qwk-go" data-qwk="list">≣ リストで見る ›</button></div>';
    }
    if (!all.length) h += '<p class="qwk-empty">日付の入った見積はまだありません。見積の「提出期限」「有効期限」に日付を入れると、ここに並びます。</p>';
    return h + '</div>';
  }

  function rerender() {
    const w = document.getElementById('qpdListWrap'), root = document.getElementById('qwkRoot');
    if (!w || !root) return;
    root.outerHTML = html();
  }
  function onClick(ev) {
    const b = ev.target.closest('[data-qwk]'); if (!b || !b.closest('#qwkRoot')) return;
    const a = b.dataset.qwk;
    if (a === 'open') { if (typeof window.cloudLoadPreset === 'function') window.cloudLoadPreset(b.dataset.id); return; }
    if (a === 'list') { if (typeof window.qpdSetView === 'function') window.qpdSetView('list'); return; }
    if (a === 'nav') { ST.start = addDays(ST.start || todayYmd(), 7 * (+b.dataset.d || 0)); ST.exp = ''; }
    else if (a === 'today') { ST.start = ''; ST.exp = ''; }
    else if (a === 'kind') { ST.kind = b.dataset.k || ''; }
    else if (a === 'exp') { ST.exp = b.dataset.d || ''; }
    rerender();
  }
  document.addEventListener('click', onClick);

  // cloud.js の一覧の描画から呼ぶ。rows＝絞り込み・並び替えの済んだ案件、ctx＝{ followerOf, nameFor }
  window.qwkRender = function (rows, ctx) { ST.rows = rows || []; ST.ctx = ctx || {}; return html(); };
  window.qwkEventsOf = eventsOf;   // 試験用
})();
