// ================================================================
//  計算タブ 案B（Design 52・2026-11）
//  ① 貨物を 1 回入れる → ② CW・RT・CBM を同時に出す → ③ パレット／コンテナに積んでみる。
//  計算（お金）は 2 列の格子＋答えの箱。
//  しくみ：今の 5 つのカード（航空 CW／LCL RT／CBM・才数／パレタイズ／バンニング）の入力欄・id・計算は
//  そのまま残して隠し、① の表の値をその欄へ流し込んでから今の計算（calcAirCW など）を呼ぶ。
//  結果の数字・［📋 コピー］［📝 見積もりへ］は今のカードのものを使う（このファイルは画面の組み替えだけ）。
// ================================================================
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LS_PRIMARY = 'calcB.primary_v1';   // 主の箱＝最後に［見積もりへ］を押した種類（この端末だけ）
  const LS_STACK = 'calcB.stack_v1';       // ③ で選んでいる積み方
  const UNIT_MM = { cm: 10, mm: 1, in: 25.4, m: 1000 };
  const lsGet = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const toast = (m, t, d, a) => { try { window.quoteShowToast && window.quoteShowToast(m, t || 'info', d || 2800, a); } catch (e) {} };
  const nf = (v, d) => Number(v).toLocaleString('ja-JP', { maximumFractionDigits: d == null ? 2 : d });

  // ---------- 共通：題の行（計算　［サイズ｜お金］　ℹ 使い方） ----------
  function headHtml(cur) {
    return '<div class="cb-head">'
      + '<h2 class="cb-title">計算</h2>'
      + '<div class="cb-seg" role="tablist" aria-label="計算の種類">'
      +   '<button type="button" role="tab" data-cb-seg="size" aria-selected="' + (cur === 'size') + '"' + (cur === 'size' ? ' class="is-on"' : '') + '>サイズ</button>'
      +   '<button type="button" role="tab" data-cb-seg="money" aria-selected="' + (cur === 'money') + '"' + (cur === 'money' ? ' class="is-on"' : '') + '>お金</button>'
      + '</div>'
      + '<span class="cb-sp"></span>'
      + '<button type="button" class="cb-link cb-howto" data-cb-howto>ℹ 使い方</button>'
      + '</div>';
  }
  function wireHead(tab) {
    tab.querySelectorAll('[data-cb-seg]').forEach(b => b.addEventListener('click', () => {
      const to = b.dataset.cbSeg === 'money' ? 'rate' : 'calc';
      const sub = [...document.querySelectorAll('#sub-calc .tab-btn')].find(x => (x.getAttribute('onclick') || '').indexOf("'" + to + "'") >= 0);
      if (typeof window.switchTab === 'function') window.switchTab(to, sub || null);
    }));
    const h = tab.querySelector('[data-cb-howto]');
    if (h) h.addEventListener('click', () => {
      const d = tab.querySelector('details.tab-help'); if (!d) return;
      d.open = !d.open;
      if (d.open) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // ================================================================
  //  計算（サイズ）
  // ================================================================
  let sizeBuilt = false;
  const PACK = () => (typeof PACKING_OPTIONS !== 'undefined' ? PACKING_OPTIONS : [{ v: '', l: '— 未指定 —' }]);

  function rowHtml(i, d) {
    d = d || {};
    const v = k => (d[k] == null ? '' : esc(d[k]));
    const num = (k, ph, lab) => '<label class="cb-f cb-f-' + k + '"><span class="cb-ml">' + lab + '</span>'
      + '<input type="number" inputmode="decimal" min="0" step="any" data-cb="' + k + '" placeholder="例 ' + ph + '" value="' + v(k) + '"></label>';
    const packOpts = PACK().map(o => '<option value="' + esc(o.v) + '"' + ((d.packing || '') === o.v ? ' selected' : '') + '>' + esc(o.l) + '</option>').join('');
    return '<div class="cb-row" data-cb-row>'
      + '<span class="cb-n">' + (i + 1) + '</span>'
      + num('l', 60, '長さ') + num('w', 40, '幅') + num('h', 30, '高さ') + num('weight', 5, '実重量 kg/個')
      + '<label class="cb-f cb-f-packing"><span class="cb-ml">荷姿</span><select data-cb="packing">' + packOpts + '</select>'
      +   '<input type="text" class="cb-other" data-cb="packingOther" placeholder="荷姿を入力" value="' + v('packingOther') + '"' + (d.packing === 'その他' ? '' : ' hidden') + '></label>'
      + '<label class="cb-f cb-f-stack"><span class="cb-ml">段積み</span><select data-cb="stack"><option value="ok"' + (d.stack === 'ng' ? '' : ' selected') + '>可</option><option value="ng"' + (d.stack === 'ng' ? ' selected' : '') + '>不可</option></select></label>'
      + '<label class="cb-f cb-f-qty"><span class="cb-ml">個数</span><input type="number" inputmode="numeric" min="1" step="1" data-cb="qty" value="' + (d.qty == null ? 1 : v('qty')) + '"></label>'
      + '<button type="button" class="cb-del" data-cb-del title="この行を消す" aria-label="この行を消す">✕</button>'
      + '</div>';
  }

  function sizeHtml() {
    const unitSel = '<select id="cbUnit" aria-label="単位">' + ['cm', 'mm', 'in', 'm'].map(u => '<option value="' + u + '">' + (u === 'in' ? 'inch' : u) + '</option>').join('') + '</select>';
    const divSel = '<select id="cbDiv" aria-label="容積重量の割る数" title="容積重量 = 長さ×幅×高さ(cm) ÷ この数">'
      + '<option value="6000">IATA 6,000</option><option value="5000">Express 5,000</option><option value="4000">Courier 4,000</option></select>';
    return headHtml('size')
      + '<section class="cb-card" id="cbCargo">'
      +   '<div class="cb-card-h"><h3>① 貨物</h3><span class="cb-sub">1回入れると、CW・RT・CBM が同時に出ます</span><span class="cb-sp"></span>'
      +     '<label class="cb-opt"><span>単位</span>' + unitSel + '</label><label class="cb-opt"><span class="cb-vh">割る数</span>' + divSel + '</label></div>'
      +   '<div class="cb-thead" aria-hidden="true"><span></span><span>長さ</span><span>幅</span><span>高さ</span><span>実重量 kg/個</span><span>荷姿</span><span>段積み</span><span>個数</span><span></span></div>'
      +   '<div id="cbRows">' + rowHtml(0) + '</div>'
      +   '<div class="cb-actions"><button type="button" class="cb-primary" id="cbCalc">計算する</button>'
      +     '<button type="button" class="cb-link" id="cbAdd">＋ 行を追加</button><span class="cb-sp"></span>'
      +     '<button type="button" class="cb-clear" id="cbClear">クリア</button></div>'
      + '</section>'
      + '<section class="cb-card" id="cbResult" hidden>'
      +   '<div class="cb-card-h"><h3>② 結果</h3><span class="cb-sp"></span><button type="button" class="cb-link" id="cbDetailBtn" aria-expanded="false">▸ 行ごとの内訳</button></div>'
      +   '<p class="cb-stale-note" id="cbStaleNote" role="status" hidden>⚠ 入力が変わりました。もう一度［計算する］を押してください（それまでコピー・見積もりへは押せません）</p>'
      +   '<p class="cb-pick-hint">結果を押すと、下の［コピー］［見積へ］の対象になります</p>'
      +   '<div class="cb-res-grid" id="cbResGrid"></div>'
      +   '<p class="cb-echo" id="cbEcho"></p>'
      +   '<div class="cb-detail" id="cbDetail" hidden></div>'
      + '</section>'
      + '<section class="cb-card" id="cbStack">'
      +   '<div class="cb-card-h"><h3>③ 積んでみる</h3><span class="cb-sub">上の貨物を使います</span></div>'
      +   '<div class="cb-chips" role="tablist"><button type="button" role="tab" class="cb-chip" data-cb-stack="pal">🔲 パレットに積む</button>'
      +     '<button type="button" role="tab" class="cb-chip" data-cb-stack="van">📦 コンテナに積む（バンニング）</button></div>'
      +   '<div class="cb-stack-body">'
      +     '<div class="cb-stack-set"><div class="cb-set" data-cb-set="pal"></div><div class="cb-set" data-cb-set="van"></div>'
      +       '<button type="button" class="cb-primary" id="cbStackRun">積んでみる</button></div>'
      +     '<div class="cb-stack-fig"><div class="cb-fig" data-cb-fig="pal"></div><div class="cb-fig" data-cb-fig="van"></div>'
      +       '<p class="cb-fig-empty" id="cbFigEmpty">［積んでみる］を押すと、ここに図が出ます。</p></div>'
      +   '</div>'
      + '</section>'
      + '<div class="cb-dock" id="cbDock"><button type="button" class="cb-primary" data-cb-dock="calc">計算する</button>'
      +   '<button type="button" class="cb-icon" data-cb-dock="copy" title="選んでいる結果をコピー" aria-label="選んでいる結果をコピー">📋<span class="cb-icon-t">コピー</span></button>'
      +   '<button type="button" class="cb-icon" data-cb-dock="quote" title="選んでいる結果を、開いている見積の社内メモへ" aria-label="選んでいる結果を見積へ">📝<span class="cb-icon-t">見積へ</span></button></div>';
  }

  function readRows() {
    return [...document.querySelectorAll('#cbRows [data-cb-row]')].map(r => {
      const g = k => r.querySelector('[data-cb="' + k + '"]');
      return { l: g('l').value, w: g('w').value, h: g('h').value, weight: g('weight').value, qty: g('qty').value,
        packing: g('packing').value, packingOther: g('packingOther').value, stack: g('stack').value };
    });
  }
  function renderRows(list) {
    const box = $('cbRows'); if (!box) return;
    box.innerHTML = (list && list.length ? list : [{}]).map((d, i) => rowHtml(i, d)).join('');
    syncDel();
  }
  function syncDel() {
    const rows = document.querySelectorAll('#cbRows [data-cb-row]');
    rows.forEach((r, i) => { r.querySelector('.cb-n').textContent = i + 1; r.querySelector('[data-cb-del]').hidden = rows.length <= 1; });
  }

  // ① の行を、隠した今のカードの行へ流し込む（行の数を合わせる）
  function fillWrap(prefix, rows) {
    const wrap = $(prefix + '-rows-wrap'); if (!wrap) return;
    let els = wrap.querySelectorAll('.calc-multi-row');
    while (els.length < rows.length) {
      const tpl = els[0].cloneNode(true);
      tpl.querySelectorAll('input').forEach(i => { i.value = ''; });
      wrap.appendChild(tpl); els = wrap.querySelectorAll('.calc-multi-row');
    }
    for (let i = els.length - 1; i >= rows.length && i > 0; i--) els[i].remove();
    els = wrap.querySelectorAll('.calc-multi-row');
    rows.forEach((d, i) => {
      const r = els[i]; const set = (k, v) => { const e = r.querySelector('[data-key="' + k + '"]'); if (e) e.value = v; };
      set('l', d.l); set('w', d.w); set('h', d.h); set('weight', d.weight);
      set('qty', d.qty); set('total', d.qty);
      let pk = d.packing || '';
      if (prefix === 'pal' && pk === 'パレット積み') pk = '';
      set('packing', pk);
      const o = r.querySelector('[data-key="packing-other"]'); if (o) { o.value = pk === 'その他' ? d.packingOther : ''; o.style.display = pk === 'その他' ? '' : 'none'; }
      set('stack', d.stack || 'ok');
    });
    if (typeof window.updateRowNums === 'function') window.updateRowNums(wrap);
  }
  function setVal(id, v) { const e = $(id); if (e && e.value !== v) { e.value = v; return true; } return false; }

  function validRows() {
    return readRows().filter(d => [d.l, d.w, d.h].every(x => parseFloat(x) > 0));
  }
  function syncAll(rows) {
    const unit = $('cbUnit').value;
    ['air', 'lcl', 'cbm', 'van'].forEach(p => setVal(p + '-unit', unit));
    if (setVal('pal-unit', unit) && typeof window.onPalUnitChange === 'function') window.onPalUnitChange();
    setVal('air-divisor', $('cbDiv').value);
    ['air', 'lcl', 'cbm', 'pal', 'van'].forEach(p => fillWrap(p, rows));
  }

  // 数字は今の計算と同じ式で出す（calcAirCW／calcLclRT／calcCBMSai と同じ規則で行を拾う）
  function summarize(rows) {
    const unit = $('cbUnit').value, div = parseInt($('cbDiv').value, 10) || 6000;
    const toCm = (UNIT_MM[unit] || 10) / 10;
    let totW = 0, totV = 0, nAir = 0, cbmL = 0, wTonL = 0, nLcl = 0, cbm = 0, sai = 0, qtySum = 0;
    rows.forEach(d => {
      const l = parseFloat(d.l), w = parseFloat(d.w), h = parseFloat(d.h), kg = parseFloat(d.weight);
      const q = parseInt(d.qty, 10) > 0 ? parseInt(d.qty, 10) : 1;
      if (!(l > 0 && w > 0 && h > 0)) return;
      const lc = l * toCm, wc = w * toCm, hc = h * toCm;
      qtySum += q;
      cbm += (lc / 100) * (wc / 100) * (hc / 100) * q; sai += (lc * wc * hc) / 27826.5 * q;
      if (kg >= 0) {
        totW += kg * q; totV += (lc * wc * hc) / div * q; nAir++;
        cbmL += (lc * wc * hc) / 1e6 * q; wTonL += kg / 1000 * q; nLcl++;
      }
    });
    const cw = nAir ? (window.SharedCalc ? SharedCalc.airChargeableWeight(totW, totV) : Math.max(totW, totV)) : null;
    return { unit, div, nAir, nLcl, totW, totV, cw, rt: nLcl ? Math.max(cbmL, wTonL) : null, cbmL, wTonL, cbm, sai, qtySum };
  }

  const BOXES = {
    // 割る数の名前は選んだものに合わせる（6,000＝IATA の標準、5,000＝Express、4,000＝Courier。5,000 を「IATA」と書かない）
    air: { name: k => '航空 CW（' + ({ 6000: 'IATA', 5000: 'Express', 4000: 'Courier' }[k.div] || '割る数') + ' ' + nf(k.div, 0) + '）' },
    lcl: { name: () => 'LCL RT（W/M）' },
    cbm: { name: () => '容積・才数' }
  };
  function primaryKind() { const p = lsGet(LS_PRIMARY, 'air'); return BOXES[p] ? p : 'air'; }

  function boxHtml(kind, s) {
    let big = '—', unit = '', why = '';
    if (kind === 'air') {
      if (s.cw != null) {
        big = window.SharedCalc && SharedCalc.fmtCw ? SharedCalc.fmtCw(s.cw) : nf(s.cw, 1); unit = 'kg';
        why = '容積重量 ' + nf(s.totV, 1) + ' kg ' + (s.totW >= s.totV ? '≦' : '＞') + ' 実重量 ' + nf(s.totW, 1) + ' kg → ' + (s.totW >= s.totV ? '実重量' : '容積');
      } else why = '実重量を入れると出ます';
    } else if (kind === 'lcl') {
      if (s.rt != null) {
        big = nf(Number(s.rt.toFixed(4)), 4); unit = 'RT';
        why = '容積 ' + nf(Number(s.cbmL.toFixed(4)), 4) + ' m³ ／ 重量 ' + nf(Number(s.wTonL.toFixed(4)), 4) + ' t → ' + (s.wTonL >= s.cbmL ? '重量' : '容積');
        // 1 RT 未満でも、多くの LCL 運賃は最低 1 RT（ミニマム）で請求される。そのまま掛けて安く出さないように知らせる
        if (s.rt < 1) why += ' ・ 多くの運賃は最低 1 RT（ミニマム）で請求されます';
      } else why = '実重量を入れると出ます';
    } else {
      big = nf(Number(s.cbm.toFixed(4)), 4); unit = 'm³';
      const T = [['軽バン', 40], ['2t 車', 120], ['4t 車', 250], ['10t 車', 580]];
      const fit = T.find(t => s.sai <= t[1]);
      const truck = fit ? fit[0] + ' 〜' + fit[1] + '才 × 1 台分' : '10t 車 〜580才 × ' + Math.ceil(s.sai / 580) + ' 台分';
      why = '才数 ' + nf(Number(s.sai.toFixed(2)), 2) + ' 才（' + truck + '）';
    }
    const ok = big !== '—';
    const tip = kind === 'cbm' ? ' title="見積もり表の数量欄へ反映したいときは、見積の「③ 貨物」の計算から反映できます"' : '';
    return '<div class="cb-box' + (kind === primaryKind() ? ' is-primary' : '') + '" data-cb-box="' + kind + '"' + (ok ? ' tabindex="0" title="押すと、この結果が下の［コピー］［見積へ］の対象になります"' : '') + '>'
      + '<div class="cb-box-name">' + esc(BOXES[kind].name(s)) + '</div>'
      + '<div class="cb-box-val"><b>' + esc(big) + '</b>' + (unit ? '<span>' + unit + '</span>' : '') + '</div>'
      + '<div class="cb-box-why">' + esc(why) + '</div>'
      + '<div class="cb-box-acts"><button type="button" class="cb-sec" data-cb-act="copy" data-kind="' + kind + '"' + (ok ? '' : ' disabled') + '>📋 コピー</button>'
      + '<button type="button" class="cb-sec" data-cb-act="quote" data-kind="' + kind + '"' + (ok ? '' : ' disabled') + tip + '>📝 見積もりへ</button></div>'
      + '</div>';
  }

  // 個数の読み取り（計算と同じ：空・0・マイナスは 1 個、小数は切り捨て）。直したときは知らせる
  function qtyOf(v) { const n = parseInt(v, 10); return n > 0 ? n : 1; }
  function qtyFixed(v) {
    const t = String(v == null ? '' : v).trim();
    const f = parseFloat(t);
    return !(t !== '' && f > 0 && Number.isInteger(f));
  }
  function echoText(rows, s) {
    const parts = rows.filter(d => [d.l, d.w, d.h].every(x => parseFloat(x) > 0)).map(d => {
      const q = qtyOf(d.qty);
      return d.l + '×' + d.w + '×' + d.h + ' ' + (s.unit === 'in' ? 'inch' : s.unit) + (d.weight !== '' ? ' ' + d.weight + 'kg' : '') + ' ×' + q;
    });
    return '入力：' + parts.length + ' 行・' + nf(s.qtySum, 0) + ' 個 ・ ' + parts.join('、') + (s.nAir ? ' ・ 実重量 計 ' + nf(s.totW, 1) + ' kg' : '');
  }

  function runCalc() {
    const rows = validRows();
    if (!rows.length) { toast('⚠️ 長さ・幅・高さを入れてください', 'warning'); return; }
    syncAll(rows);
    const s = summarize(rows);
    ['air-result', 'lcl-result', 'cbm-result'].forEach(id => { if ($(id) && typeof window.clearCalcResult === 'function') window.clearCalcResult(id); });
    try { if (s.nAir) window.calcAirCW(); } catch (e) { console.error(e); }
    try { if (s.nLcl) window.calcLclRT(); } catch (e) { console.error(e); }
    try { window.calcCBMSai(); } catch (e) { console.error(e); }
    $('cbResGrid').innerHTML = ['air', 'lcl', 'cbm'].map(k => boxHtml(k, s)).join('');
    // 入力はあるのに計算に入らなかった行・実重量の無い行を知らせる（合計が黙って少なくならないように）
    const all = readRows();
    const bad = [], noWt = [], qfix = [];
    all.forEach((d, i) => {
      const any = [d.l, d.w, d.h, d.weight].some(x => String(x ?? '').trim() !== '');
      const okDims = [d.l, d.w, d.h].every(x => parseFloat(x) > 0);
      if (any && !okDims) bad.push(i + 1);
      else if (okDims && !(parseFloat(d.weight) >= 0)) noWt.push(i + 1);
      if (okDims && qtyFixed(d.qty)) qfix.push('行' + (i + 1) + '（' + qtyOf(d.qty) + ' 個で計算）');
    });
    // 個数が空・0・小数の行は、欄を赤くして知らせる（黙って 1 個・切り捨てで計算しない）
    document.querySelectorAll('#cbRows [data-cb-row]').forEach((r, i) => {
      const d = all[i], okDims = d && [d.l, d.w, d.h].every(x => parseFloat(x) > 0);
      const q = r.querySelector('[data-cb="qty"]'); if (q) q.classList.toggle('cb-bad', !!(okDims && qtyFixed(d.qty)));
    });
    const warn = [];
    if (bad.length) warn.push('⚠ 行' + bad.join('・') + ' は長さ・幅・高さが足りない（または 0・マイナス）ため計算に入れていません');
    if (noWt.length && (s.nAir || s.nLcl)) warn.push('⚠ 行' + noWt.join('・') + ' は実重量が無いため、航空 CW・LCL RT に入れていません');
    if (qfix.length) warn.push('⚠ 個数が空・0・小数のため直して計算しました：' + qfix.join('、'));
    $('cbEcho').textContent = echoText(rows, s) + (warn.length ? '\n' + warn.join('\n') : '');
    $('cbEcho').classList.toggle('cb-echo-warn', warn.length > 0);
    $('cbResult').hidden = false;
    setStale(false);
    document.getElementById('tab-calc').classList.add('cb-has-res');
  }

  // ① の入力・単位・割る数が、② の結果を出したあとに変わったか。変わっていたら古い結果を送れないようにする
  // （個数を直して［計算する］を押し忘れたまま、前の数字をコピー・見積もりへ入れてしまわないように）
  let stale = false;
  function setStale(on) {
    stale = !!on;
    const res = $('cbResult'); if (!res) return;
    res.classList.toggle('cb-stale', stale);
    const note = $('cbStaleNote'); if (note) note.hidden = !stale;
    res.querySelectorAll('[data-cb-act]').forEach(b => {
      if (stale) { if (!b.disabled) { b.disabled = true; b.dataset.cbStaleOff = '1'; } }
      else if (b.dataset.cbStaleOff) { b.disabled = false; delete b.dataset.cbStaleOff; }
    });
    // 下の帯は押せるまま薄くする（押したら「もう一度計算して」と知らせる。黙って何も起きないのを防ぐ）
    document.querySelectorAll('#cbDock [data-cb-dock="copy"], #cbDock [data-cb-dock="quote"]').forEach(b => { b.classList.toggle('is-stale', stale); b.setAttribute('aria-disabled', stale ? 'true' : 'false'); });
  }
  function markStale() { if (!$('cbResult').hidden) setStale(true); }

  function entryBtn(kind, sel) {
    const c = $(kind + '-result');
    return c && c.querySelector('.calc-history-entry ' + sel);
  }
  function setPrimary(kind) {
    if (!BOXES[kind]) return;
    lsSet(LS_PRIMARY, kind);
    document.querySelectorAll('#cbResGrid [data-cb-box]').forEach(x => x.classList.toggle('is-primary', x.dataset.cbBox === kind));
  }
  // 下の帯（スマホ）の［コピー］［見積へ］の対象：選んでいる箱。その結果が無い（実重量なしで航空 CW が出ない等）ときは、結果のある箱
  function dockKind() {
    const p = primaryKind();
    if (entryBtn(p, '.btn-copy-result')) return p;
    return ['air', 'lcl', 'cbm'].find(k => entryBtn(k, '.btn-copy-result')) || p;
  }
  function act(kind, what) {
    if (stale) { toast('⚠️ 入力が変わりました。もう一度［計算する］を押してから使ってください', 'warning', 4000); return; }
    const b = entryBtn(kind, what === 'copy' ? '.btn-copy-result' : '.btn-send-to-quote');
    if (!b) { toast('先に［計算する］を押してください', 'warning'); return; }
    if (what === 'quote') setPrimary(kind);
    b.click();
    if (what === 'copy') toast('📋 ' + BOXES[kind].name(summarize(validRows())) + ' をコピーしました', 'success', 2200);
  }

  function clearSize() {
    const snap = readRows(), unit = $('cbUnit').value;
    const wasRes = !$('cbResult').hidden;
    renderRows([{}]);
    ['air-result', 'lcl-result', 'cbm-result'].forEach(id => { if ($(id)) window.clearCalcResult(id); });
    $('cbResult').hidden = true;
    setStale(false);
    toast('貨物の入力をクリアしました', 'info', 6000, { label: '元に戻す', fn: () => { renderRows(snap); $('cbUnit').value = unit; if (wasRes) runCalc(); } });
  }

  function setStack(k) {
    if (k !== 'pal' && k !== 'van') k = 'pal';
    lsSet(LS_STACK, k);
    const st = $('cbStack'); if (!st) return;
    st.dataset.cbStack = k;
    st.querySelectorAll('[data-cb-stack]').forEach(b => { const on = b.dataset.cbStack === k; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on); });
    syncFigEmpty();
  }
  function syncFigEmpty() {
    const st = $('cbStack'); if (!st) return;
    const k = st.dataset.cbStack, res = $(k + '-result');
    const has = res && res.querySelector('.calc-history-entry');
    $('cbFigEmpty').hidden = !!has;
  }
  function runStack() {
    const k = $('cbStack').dataset.cbStack;
    const rows = validRows();
    if (!rows.length) { toast('⚠️ ① 貨物に長さ・幅・高さを入れてください', 'warning'); return; }
    syncAll(rows);
    if ($(k + '-result')) window.clearCalcResult(k + '-result');
    try { (k === 'pal' ? window.calcPalletize : window.calcVanning)(); } catch (e) { console.error(e); }
    syncFigEmpty();
  }

  function buildSize() {
    const tab = $('tab-calc'); if (!tab || sizeBuilt) return;
    if (!$('air-rows-wrap')) return;
    sizeBuilt = true;
    tab.classList.add('cb-on', 'cb-size');
    const root = document.createElement('div'); root.id = 'cbRoot'; root.className = 'cb-root';
    root.innerHTML = sizeHtml();
    tab.insertBefore(root, tab.firstChild);
    // 使い方は「ℹ 使い方」で開く（閉じている間は出さない）
    const help = tab.querySelector('details.tab-help'); if (help) root.insertBefore(help, root.querySelector('#cbCargo'));
    wireHead(root);
    syncDel();
    // 内訳：今の結果の入れ物を要素ごと移す（id はそのまま）
    const det = $('cbDetail');
    [['air', '航空 CW'], ['lcl', 'LCL RT'], ['cbm', '容積・才数']].forEach(([p, n]) => {
      const c = $(p + '-result'); if (!c) return;
      const w = document.createElement('div'); w.className = 'cb-detail-sec'; w.innerHTML = '<h4>' + n + '</h4>';
      w.appendChild(c); det.appendChild(w);
    });
    // ③ の設定・図：今のパレタイズ／バンニングの欄を要素ごと移す
    const palSet = root.querySelector('[data-cb-set="pal"]');
    [$('pal-size') && $('pal-size').closest('.calc-field'), $('pal-custom-wrap'), $('pal-max-height') && $('pal-max-height').closest('.calc-field'), $('pal-max-weight') && $('pal-max-weight').closest('.calc-field')]
      .forEach(e => { if (e) palSet.appendChild(e); });
    const vns = $('van-no-stack'); if (vns) root.querySelector('[data-cb-set="van"]').appendChild(vns.closest('.calc-field') || vns);
    if ($('pal-result')) root.querySelector('[data-cb-fig="pal"]').appendChild($('pal-result'));
    if ($('van-result')) root.querySelector('[data-cb-fig="van"]').appendChild($('van-result'));
    setStack(lsGet(LS_STACK, 'pal'));

    // 操作
    root.addEventListener('click', e => {
      // 結果の箱そのもの（ボタン以外）を押したら、その箱を下の帯の対象にする（スマホは箱のボタンが隠れるため）
      const box = e.target.closest('#cbResGrid [data-cb-box]');
      if (box && !e.target.closest('button') && box.hasAttribute('tabindex')) { setPrimary(box.dataset.cbBox); return; }
      const t = e.target.closest('button'); if (!t || !root.contains(t)) return;
      if (t.id === 'cbCalc' || t.dataset.cbDock === 'calc') runCalc();
      else if (t.id === 'cbAdd') { const l = readRows(); l.push({}); renderRows(l); const last = [...document.querySelectorAll('#cbRows [data-cb-row]')].pop(); const f = last && last.querySelector('input'); if (f) f.focus(); }
      else if (t.hasAttribute('data-cb-del')) { const l = readRows(); const rows = [...document.querySelectorAll('#cbRows [data-cb-row]')]; l.splice(rows.indexOf(t.closest('[data-cb-row]')), 1); renderRows(l); markStale(); }
      else if (t.id === 'cbClear') clearSize();
      else if (t.id === 'cbDetailBtn') { const open = $('cbDetail').hidden; $('cbDetail').hidden = !open; t.setAttribute('aria-expanded', open); t.textContent = (open ? '▾' : '▸') + ' 行ごとの内訳'; }
      else if (t.dataset.cbAct) act(t.dataset.kind, t.dataset.cbAct);
      else if (t.dataset.cbDock === 'copy' || t.dataset.cbDock === 'quote') act(dockKind(), t.dataset.cbDock);
      else if (t.dataset.cbStack) setStack(t.dataset.cbStack);
      else if (t.id === 'cbStackRun') runStack();
    });
    // ① の欄・単位・割る数が変わったら、② の結果を「古い」にする
    const cargo = $('cbCargo');
    const onEdit = e => { const el = e.target; if (el && el.matches && el.matches('#cbRows input, #cbRows select, #cbUnit, #cbDiv')) markStale(); };
    cargo.addEventListener('input', onEdit);
    cargo.addEventListener('change', onEdit);
    root.addEventListener('keydown', e => {
      const box = e.target.closest && e.target.closest('#cbResGrid [data-cb-box]');
      if (box && e.target === box && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setPrimary(box.dataset.cbBox); }
    });
    root.addEventListener('change', e => {
      const s = e.target;
      if (s.matches && s.matches('[data-cb="packing"]')) {
        const o = s.closest('[data-cb-row]').querySelector('[data-cb="packingOther"]');
        o.hidden = s.value !== 'その他'; if (!o.hidden) o.focus(); else o.value = '';
      }
    });
    root.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.matches && e.target.matches('#cbRows input') && !e.isComposing) { e.preventDefault(); runCalc(); }
    });
    // 結果の入れ物の変化（✕ で消したとき等）に図の案内を追従
    ['pal-result', 'van-result'].forEach(id => { const c = $(id); if (c) new MutationObserver(syncFigEmpty).observe(c, { childList: true }); });

    // 見積の画面からパレタイズへ来たとき（jumpToPalletizeSimulator）：パレタイズの行を ① に写し、③ をパレットに
    const orig = window.jumpToPalletizeSimulator;
    if (typeof orig === 'function' && !orig.__cb) {
      const wrapped = function () {
        const r = orig.apply(this, arguments);
        try {
          const rows = [...document.querySelectorAll('#pal-rows-wrap .calc-multi-row')].map(el => {
            const g = k => (el.querySelector('[data-key="' + k + '"]') || {}).value || '';
            return { l: g('l'), w: g('w'), h: g('h'), weight: g('weight'), qty: g('total') || '1', packing: g('packing'), packingOther: g('packing-other'), stack: g('stack') || 'ok' };
          }).filter(d => d.l || d.w || d.h);
          if (rows.length) { renderRows(rows); $('cbUnit').value = $('pal-unit').value || 'mm'; markStale(); }
          setStack('pal');
          requestAnimationFrame(() => { const st = $('cbStack'); if (st) st.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
        } catch (e) {}
        return r;
      };
      wrapped.__cb = true; window.jumpToPalletizeSimulator = wrapped;
    }
  }

  // ================================================================
  //  計算（お金）
  // ================================================================
  let moneyBuilt = false;
  const digits = s => { const m = String(s || '').replace(/[^\d.-]/g, ''); return m ? parseFloat(m) : 0; };

  function tableMap(entry) {
    const m = {};
    entry.querySelectorAll('tr').forEach(tr => { const td = tr.querySelectorAll('td'); if (td.length >= 2) m[td[0].textContent.trim()] = td[1].textContent.trim(); });
    return m;
  }
  function ansHtml(label, big, unit, sub) {
    return '<div class="cb-ans-name">' + esc(label) + '</div>'
      + '<div class="cb-box-val"><b>' + esc(big) + '</b>' + (unit ? '<span>' + esc(unit) + '</span>' : '') + '</div>'
      + '<div class="cb-box-why">' + sub + '</div>';
  }
  function moneyAnswer(kind, entry) {
    if (kind === 'rate') {
      const from = (entry.querySelector('.calc-history-summary') || {}).textContent || '';
      const code = (from.match(/[A-Z]{3}/) || ['JPY'])[0];
      const items = [...entry.querySelectorAll('.calc-item')].map(it => ({
        lab: (it.querySelector('.calc-item-label') || {}).textContent || '',
        val: (it.querySelector('.calc-item-value') || {}).textContent || '',
        sub: (it.querySelector('div:last-child') || {}).textContent || ''
      }));
      const want = code === 'USD' ? 'JPY' : 'USD';
      const main = items.find(i => i.lab.indexOf(want) >= 0) || items[0]; if (!main) return '';
      const mc = (main.lab.match(/[A-Z]{3}/) || [''])[0];
      const others = items.filter(i => i !== main).slice(0, 2).map(i => (i.lab.match(/[A-Z]{3}/) || [''])[0] + ' ' + i.val).join('・');
      return ansHtml(mc, main.val, mc, esc(main.sub) + (others ? ' ・ ' + esc(others) + ' ほか' : ''));
    }
    if (kind === 'ins') {
      const m = tableMap(entry);
      return ansHtml('保険料', nf(digits(m['保険料']), 0), '円', '保険金額 ' + esc(nf(digits(m['保険価額']), 0)) + ' 円（（FOB＋運賃）×110%）・CIF 概算 ' + esc(nf(digits(m['CIF概算']), 0)) + ' 円');
    }
    if (kind === 'duty') {
      const m = tableMap(entry);
      if (!Object.keys(m).length) return ansHtml('支払う税の合計', '0', '円', '少額免税（課税価格 10,000 円以下）');
      const cons = digits(m['消費税（国税 7.8%）']) + digits(m['地方消費税（国税×22/78＝2.2%）']);
      return ansHtml('支払う税の合計', nf(digits(m['▶ 税金合計']), 0), '円', '関税 ' + esc(nf(digits(m['関税合計']), 0)) + ' 円 ＋ 消費税 ' + esc(nf(cons, 0)) + ' 円（10%）');
    }
    return '';
  }

  function buildMoney() {
    const tab = $('tab-rate'); if (!tab || moneyBuilt || !$('rate-result')) return;
    moneyBuilt = true;
    tab.classList.add('cb-on', 'cb-money');
    const head = document.createElement('div'); head.className = 'cb-root cb-root-money';
    head.innerHTML = headHtml('money');
    tab.insertBefore(head, tab.firstChild);
    const help = tab.querySelector('details.tab-help'); if (help) head.appendChild(help);
    wireHead(head);
    const grid = document.createElement('div'); grid.className = 'cb-money-grid';
    head.after(grid);
    [['rate', 'rate-result'], ['ins', 'ins-result'], ['duty', 'duty-result']].forEach(([kind, rid]) => {
      const res = $(rid); const card = res && res.closest('.card'); if (!card) return;
      card.classList.add('cb-mcard', 'cb-m-' + kind);
      card.style.marginTop = '';
      grid.appendChild(card);
      card.querySelectorAll('.btn-primary').forEach(b => { b.textContent = '計算する'; b.classList.add('cb-primary'); });
      card.querySelectorAll('.btn-clear').forEach(b => b.classList.add('cb-clear'));
      // 答えの箱（いちばん新しい結果から）＋「内訳 ▾」で今の結果を開く
      const ans = document.createElement('div'); ans.className = 'cb-ans'; ans.hidden = true; ans.id = 'cbAns-' + kind;
      res.before(ans);
      res.classList.add('cb-raw');
      const paint = () => {
        const entry = res.querySelector('.calc-history-entry');
        if (!entry) { ans.hidden = true; ans.innerHTML = ''; return; }
        const h = moneyAnswer(kind, entry);
        ans.innerHTML = h + '<button type="button" class="cb-link cb-raw-btn">' + (res.classList.contains('cb-raw-open') ? '▾ 内訳を閉じる' : '▸ 内訳を見る') + '</button>';
        ans.hidden = !h;
      };
      ans.addEventListener('click', e => {
        if (!e.target.closest('.cb-raw-btn')) return;
        res.classList.toggle('cb-raw-open'); paint();
      });
      new MutationObserver(paint).observe(res, { childList: true });
      paint();
    });
    // 「※対中制裁等」は欄の見出しへ（欄の下にあると横の欄と高さがずれる）
    tab.querySelectorAll('.cb-m-duty .calc-field').forEach(f => {
      const n = [...f.querySelectorAll('span')].find(x => /対中制裁/.test(x.textContent) && !x.classList.contains('calc-label'));
      const lab = f.querySelector('.calc-label');
      if (n && lab) { lab.textContent = lab.textContent.replace(/（%）$/, '（%・対中制裁等）'); n.remove(); }
    });
    // 関税の注意書き：1 行＋「少額免税・簡易税率について ›」で開く
    const duty = tab.querySelector('.cb-m-duty');
    const note = duty && [...duty.querySelectorAll('p')].find(p => /少額免税/.test(p.textContent));
    if (note) {
      note.classList.add('cb-duty-more');
      const one = document.createElement('p'); one.className = 'cb-duty-note';
      one.innerHTML = '⚠ 試算です。実際の税額は品目・原産地・協定で変わります。<button type="button" class="cb-link" aria-expanded="false">少額免税・簡易税率について ›</button>';
      const dres = $('duty-result'); (dres || note).after(one); one.after(note);
      one.querySelector('button').addEventListener('click', ev => { const o = note.classList.toggle('is-open'); ev.target.setAttribute('aria-expanded', o); });
    }
  }

  function buildAll() { try { buildSize(); } catch (e) { console.error('[calc-b]', e); } try { buildMoney(); } catch (e) { console.error('[calc-b]', e); } }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildAll); else buildAll();
  window.calcB = { run: () => runCalc(), rows: readRows, setRows: renderRows, stack: setStack, runStack: () => runStack(), summarize: () => summarize(validRows()) };
})();
