// ===== 取引のかたち（案件ごと・2026-12）=====
// 経由する同業者がついているお客様でも、案件によって「業務委託」「同業者経由（通常）」「直接」が切り替わるため、
// 見積ごとに決められるようにする。保存は隠し項目 #qf-via（JSON・SQL 不要）：
//   ''                      … まだ決めていない（＝お客様マスターの「経由する同業者」どおりに見せる。今までの見積はこれ）
//   { k, v, o, auto }       … k＝'itaku'（業務委託）／'via'（同業者経由・通常）／'direct'（直接）
//                              v＝経由する同業者の名前（直接のときは「元の経由先」）
//                              o＝1 なら「💬 直接の打診あり」
//                              auto＝1 ならマスターから入れた値（お客様を変えたら入れ直す。人が押したら外れる）
// お客様マスターの「経由する同業者」（details.via）・「契約形態」（details.contractType）は、新しい見積の最初の値になる。
// 見積カード（cloud.js）は window.quoteViaOf(fields, customer) で表示を決める。
(function () {
  'use strict';
  const HID = 'qf-via';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const KINDS = { itaku: '業務委託', via: '同業者経由', direct: '直接' };

  function canon(v) {
    const s = String(v || '').trim();
    if (!s) return '';
    return (typeof window.nameCanon === 'function' ? window.nameCanon('customer', s) : s) || s;
  }
  function masterRec(customer) {
    const name = String(customer || '').trim();
    if (!name || typeof window.mdGet !== 'function') return null;
    return (window.mdGetCanon || window.mdGet)('customer', name) || null;
  }
  // お客様マスターから決まる最初の値（経由する同業者が無ければ null）
  function masterDefault(customer) {
    const rec = masterRec(customer);
    const d = rec && rec.details;
    if (!d || !d.via) return null;
    return { k: d.contractType === '業務委託' ? 'itaku' : 'via', v: canon(d.via) };
  }
  function parse(raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw.k ? raw : null;
    try { const o = JSON.parse(raw); return o && KINDS[o.k] ? o : null; } catch (e) { return null; }
  }
  // 見積の値（fields＝保存データの fields）と、お客様名から、カードに出す取引のかたちを決める
  //   戻り値：null（経由も直接の印も無い）／{ k, v, o, src:'case'|'master' }
  window.quoteViaOf = function (fields, customer) {
    const f = fields || {};
    const own = parse(f[HID]);
    if (own) return { k: own.k, v: canon(own.v), o: !!own.o, src: 'case' };
    const md = masterRec(customer);
    const d = md && md.details;
    if (d && d.via) return { k: 'via', v: canon(d.via), o: false, src: 'master' };   // 決めていない見積は今までどおり「経由：○○」
    return null;
  };
  // カードの 1 行（cc3-via の中身）。今までの見積（src＝master）は「↳ 経由：○○」のまま
  window.quoteViaLineHtml = function (info) {
    if (!info) return '';
    const offer = info.o ? '<span class="cc3-via-offer" title="お客様から直接取引の打診があります（まだ決まっていません）">💬 直接の打診あり</span>' : '';
    if (info.k === 'direct') {
      return '<span class="cc3-via is-direct" title="この見積は直接取引' + (info.v ? '（元は ' + esc(info.v) + ' 経由）' : '') + '">🏭 直接' +
        (info.v ? '<small> ・元 ' + esc(info.v) + '経由</small>' : '') + '</span>' + offer;
    }
    if (!info.v) return offer;
    const lbl = info.k === 'itaku' ? '業務委託' : '経由';
    return '<span class="cc3-via' + (info.k === 'itaku' ? ' is-itaku' : '') + '" title="' + (info.k === 'itaku' ? '業務委託で経由する同業者：' : '経由する同業者：') + esc(info.v) + '">↳ ' + lbl + '：' + esc(info.v) + '</span>' + offer;
  };
  // 一覧の札の title に添える文
  window.quoteViaTitle = function (info) {
    if (!info) return '';
    if (info.k === 'direct') return '／直接' + (info.v ? '（元 ' + info.v + ' 経由）' : '') + (info.o ? '／直接の打診あり' : '');
    return (info.v ? '／' + (info.k === 'itaku' ? '業務委託：' : '経由：') + info.v : '') + (info.o ? '／直接の打診あり' : '');
  };

  // ---- 入力画面の欄 ----
  function curVal() { return parse($(HID)?.value || ''); }
  function custName() { return ($('qf-customer')?.value || '').trim(); }
  function write(obj) {
    const h = $(HID);
    if (!h) return;
    const v = obj ? JSON.stringify(obj) : '';
    if (h.value === v) return;
    h.value = v;
    h.dispatchEvent(new Event('input', { bubbles: true }));
    h.dispatchEvent(new Event('change', { bubbles: true }));
    if (typeof window.scheduleAutoSave === 'function') window.scheduleAutoSave();
    if (typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty();
  }
  function dealerNames() {
    if (typeof window.mdGetAll !== 'function') return [];
    const isDealer = typeof window.mdIsDealer === 'function' ? window.mdIsDealer : () => false;
    return window.mdGetAll('customer').filter(m => m.details && isDealer(m.details.dealType)).map(m => m.value).sort((a, b) => a.localeCompare(b, 'ja'));
  }
  function ensureBar() {
    let bar = $('qfViaBar');
    if (bar) return bar;
    const cell = document.querySelector('.ci-cell-cust .quote-field');
    if (!cell) return null;
    bar = document.createElement('div');
    bar.id = 'qfViaBar';
    bar.className = 'qf-via-bar';
    bar.innerHTML =
      '<button type="button" class="qf-via-add" data-via-add title="この見積が、同業者（フォワーダー・代理店）を経由する取引のときに設定します">＋ 経由する同業者</button>' +
      '<div class="qf-via-body">' +
        '<span class="qf-via-lbl">取引のかたち<small>（この見積だけ）</small></span>' +
        '<div class="qf-via-seg" role="radiogroup" aria-label="取引のかたち（この見積）">' +
          '<button type="button" role="radio" data-k="itaku" title="同業者との業務委託契約で受ける見積">🤝 業務委託</button>' +
          '<button type="button" role="radio" data-k="via" title="同業者を経由する（業務委託ではない、通常の取引）">↳ 同業者経由</button>' +
          '<button type="button" role="radio" data-k="direct" title="同業者を通さず、このお客様と直接取引する見積">🏭 直接</button>' +
        '</div>' +
        '<label class="qf-via-name"><span>経由する同業者</span><input type="text" id="qfViaName" list="qfViaDealers" autocomplete="off" placeholder="同業者の名前" data-mg-ignore></label>' +
        '<datalist id="qfViaDealers"></datalist>' +
        '<label class="qf-via-offer"><input type="checkbox" id="qfViaOffer" data-mg-ignore> 💬 直接の打診あり</label>' +
        '<span class="qf-via-note" id="qfViaNote"></span>' +
      '</div>';
    cell.appendChild(bar);
    bar.addEventListener('click', e => {
      if (e.target.closest('[data-via-add]')) {
        const md = masterDefault(custName());
        write({ k: md ? md.k : 'via', v: md ? md.v : '' });
        sync();
        setTimeout(() => { const n = $('qfViaName'); if (n && !n.value) n.focus(); }, 0);
        return;
      }
      const b = e.target.closest('button[data-k]');
      if (!b) return;
      const cur = curVal() || masterDefault(custName()) || { k: 'via', v: '' };
      const wasItaku = cur.k === 'itaku' || ((masterRec(custName()) || {}).details || {}).contractType === '業務委託';
      const next = { k: b.dataset.k, v: cur.v || (masterDefault(custName()) || {}).v || '' };
      if (cur.o && next.k !== 'direct') next.o = 1;   // 打診ありは直接にしたら外す（もう決まったため）
      write(next);
      sync();
      if (next.k === 'direct' && wasItaku && typeof window.quoteShowToast === 'function') {
        window.quoteShowToast('業務委託の同業者のお客様です。直接取引にする前に、契約の取り決め（お客様と直接取引しない約束など）を確かめてください', 'warn', 6000);
      }
    });
    bar.addEventListener('change', e => {
      if (e.target.id === 'qfViaName') {
        const cur = curVal() || masterDefault(custName()) || { k: 'via' };
        const o = Object.assign({}, cur, { v: e.target.value.trim() });
        delete o.auto; delete o.src;
        if (!o.o) delete o.o;
        write(o.v || o.k === 'direct' || o.o ? o : null);   // 名前を消して経由も打診も無ければ「決めていない」に戻す
        sync();
      } else if (e.target.id === 'qfViaOffer') {
        const cur = curVal() || masterDefault(custName()) || { k: 'via', v: '' };
        const o = Object.assign({}, cur);
        delete o.auto; delete o.src;
        if (e.target.checked) o.o = 1; else delete o.o;
        write(o);
        sync();
      }
    });
    return bar;
  }
  let _lastCust = null;   // お客様欄を押したときの名前（null＝まだ押していない）
  function sync() {
    const bar = ensureBar();
    if (!bar) return;
    const cust = custName();
    const own = curVal();
    const md = masterDefault(cust);
    const show = own || md;
    bar.classList.toggle('is-open', !!show);
    bar.classList.toggle('is-empty', !show);
    const k = show ? show.k : '';
    bar.querySelectorAll('button[data-k]').forEach(b => {
      const on = b.dataset.k === k;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    bar.dataset.viaK = k;
    const name = $('qfViaName'), offer = $('qfViaOffer'), note = $('qfViaNote');
    if (name && document.activeElement !== name) name.value = show ? (show.v || '') : '';
    const nameLbl = bar.querySelector('.qf-via-name > span');
    if (nameLbl) nameLbl.textContent = k === 'direct' ? '元の経由先' : '経由する同業者';
    if (offer) offer.checked = !!(own && own.o);
    if (note) {
      const t = !own && md ? 'お客様マスターのとおり' : (own && own.auto ? 'お客様マスターから入れました' : '');
      if (note.textContent !== t) note.textContent = t;
    }
  }
  window.qfViaSync = sync;
  // お客様を（人が）変えたとき：まだ人が決めていなければ、マスターの値を入れ直す
  function onCustomerChanged() {
    const cust = custName();
    if (_lastCust !== null && cust === _lastCust) return;
    _lastCust = cust;
    const own = curVal();
    if (own && !own.auto) { sync(); return; }
    const md = masterDefault(cust);
    write(md ? { k: md.k, v: md.v, auto: 1 } : null);
    sync();
  }
  function init() {
    ensureBar();
    const inp = $('qf-customer');
    if (inp) {
      // 人が入れたとき（isTrusted）だけマスターの値を入れる。案件を開いたとき（イベントなし）は保存値のまま
      const h = e => { if (e.isTrusted) onCustomerChanged(); else sync(); };
      inp.addEventListener('change', h);
      inp.addEventListener('input', e => { if (e.isTrusted && e.inputType === 'insertReplacementText') onCustomerChanged(); else sync(); });
    }
    // お客様の詳細ボタンの更新（案件を開く・お客様を変える）に合わせて見た目を直す
    const orig = window.qfRefreshCustomerDetailBtn;
    if (typeof orig === 'function' && !orig.__via) {
      const w = function () { const r = orig.apply(this, arguments); try { sync(); } catch (e) {} return r; };
      w.__via = true;
      window.qfRefreshCustomerDetailBtn = w;
    }
    // 案件を開いたときは隠し項目の値がイベントなしで入るので、しばらくごとに見た目を合わせる
    let last = null;
    setInterval(() => {
      const v = ($(HID)?.value || '') + '|' + custName();
      if (v !== last) { last = v; sync(); }
    }, 700);
    // 同業者の候補は、欄を押したときに作り直す（マスターはあとから読み込まれるため）
    document.addEventListener('focusin', e => {
      if (e.target && e.target.id === 'qfViaName') { const dl = $('qfViaDealers'); if (dl) dl.innerHTML = dealerNames().map(n => '<option value="' + esc(n) + '">').join(''); }
      if (e.target && e.target.id === 'qf-customer') _lastCust = custName();   // 打ち始める前の名前（変わったかを比べる）
    });
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
