// ============================================================
// 🚢 船積の書類（輸出 SI）を AI で読み、確かめて案件に保存する（2026-12・第 1 段）
//
//  入口：📦 進行管理の「🆔 基幹 ID・サイバーポート」の各番号の行［📄 SI を AI で読む］→ sdaOpen({kind,id,n,label,doc,onSave})
//  流れ：① PDF・画像を選ぶ（または文を貼る）→ ② 送る前の確認（社名・住所は伏せずに送る＝毎回、画面で確認の印を付ける）
//        → Edge Function「ai-ocr」の {action:'readShipDoc', docType:'si'} → ③ 左に元の書類・右に読んだ内容を並べて直す → ［案件に保存］
//  保存：呼び出し側の onSave(doc)（進行管理が案件／進行に保存し、空の手がかり＝ブッキング・B/L・本船・コンテナ番号に入れる）。
//  📋 ブッキング確認書（2026-12）：sdaOpen({src:'bc', …}) か、① の［ブッキング確認書］で選ぶ → {action:'readShipDoc', docType:'bc'}
//        → 読んだ本船・港・ブッキング番号などを SI の空いている欄に入れる（入っている欄は上書きせず「BC では ○○」と出して人が選ぶ）。
//        コンテナの種類と本数・空コンテナの受け取り場所・搬入先・締め切りの日付は「控え」（doc.bc）として残し、
//        日付は呼び出し側の onDates(items) で進行管理の締め切りへ入れる（押したときだけ）。
//  決まり：AI は保存しない（人が確かめてから）。サイバーポートへは進行管理の［🛰 サイバーポートで確認］→帳票の書き込みから書く。
//          元の書類（画像・PDF）はどこにも保存しない（画面で見せるだけ）。
//  2026-12：帳票の「すべての項目」（js/cp-all-fields.js）を足した。基本の欄のほか、サイバーポートの帳票の全部の欄を doc.cp に入れられる。
//          opts.type='ii' は輸入指図書（UL270）：AI では読まず、よく使う項目＋すべての項目を手で入れる（保存は doc.ii 側）。
// ============================================================
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t, ms) => { if (window.quoteShowToast) window.quoteShowToast(m, t || 'info', ms); };
  const MAX_PAGES = 4, LONG = 2000, JPEG_Q = 0.85;

  // 画面の項目（表示名と保存のキー）。会社は名前と住所
  const PARTIES = [['shipper', '荷送人（Shipper）'], ['consignee', '荷受人（Consignee）'], ['notify', '着荷通知先（Notify）']];
  const HEAD = [['carrier', '船会社'], ['vessel', '本船名'], ['voyage', '航海番号'], ['bookingNo', 'ブッキング番号'], ['blNo', 'B/L 番号'],
    ['placeOfReceipt', '荷受地'], ['pol', '積港'], ['pod', '揚港'], ['placeOfDelivery', '荷渡地'], ['finalDestination', '最終仕向地']];
  const GOODS = [['marks', '荷印', 'ta'], ['description', '品名', 'ta'], ['packages', '個数'], ['packageType', '単位'], ['grossKg', '総重量 kg'], ['cbm', '容積 m3'], ['hs', 'HS']];
  const CTNS = [['no', 'コンテナ番号'], ['seal', 'シール番号'], ['size', 'サイズ'], ['packages', '個数'], ['grossKg', '総重量 kg'], ['cbm', '容積 m3']];
  const TOTAL = [['packages', '個数'], ['packageType', '単位'], ['grossKg', '総重量 kg'], ['cbm', '容積 m3']];

  let S = null;   // { o, step:'input'|'review', text, file, pages:[{b64,type,url}], doc, busy, usageTxt, dirty }

  function blankDoc() {
    const p = () => ({ name: '', address: '' });
    const d = { shipper: p(), consignee: p(), notify: p(), freightTerm: '', goods: [], containers: [], total: { packages: '', packageType: '', grossKg: '', cbm: '' }, checks: [], unreadable: [] };
    HEAD.forEach(([k]) => { d[k] = ''; });
    return d;
  }
  function normDoc(x) {
    const d = blankDoc(), o = x && typeof x === 'object' ? x : {};
    PARTIES.forEach(([k]) => { const p = o[k] || {}; d[k] = { name: String(p.name || ''), address: String(p.address || '') }; });
    HEAD.forEach(([k]) => { d[k] = String(o[k] || ''); });
    d.freightTerm = o.freightTerm === 'prepaid' || o.freightTerm === 'collect' ? o.freightTerm : '';
    const rows = (a, keys) => (Array.isArray(a) ? a : []).map(r => Object.fromEntries(keys.map(([k]) => [k, String((r && r[k]) || '')])));
    d.goods = rows(o.goods, GOODS); d.containers = rows(o.containers, CTNS);
    const t = o.total || {}; TOTAL.forEach(([k]) => { d.total[k] = String(t[k] || ''); });
    d.checks = (Array.isArray(o.checks) ? o.checks : []).filter(c => c && c.reason).map(c => ({ field: String(c.field || ''), reason: String(c.reason) }));
    d.unreadable = (Array.isArray(o.unreadable) ? o.unreadable : []).map(String);
    d.cp = cpClean(o.cp);
    if (o.bc && typeof o.bc === 'object') d.bc = bcClean(o.bc);
    return d;
  }
  // ---------- 📋 ブッキング確認書（BC） ----------
  const BC_DATES = [['siCut', 'SI カット', 'si_cut'], ['cyCut', 'CY カット', 'cy_cut'], ['vgmCut', 'VGM カット', 'vgm_cut'], ['cyOpen', 'CY オープン', 'cy_open'], ['etd', 'ETD（出港予定日）', 'etd'], ['eta', 'ETA（入港予定日）', 'eta']];
  // BC の項目 → SI の欄（同じ名前のもの）
  const BC_TO_SI = [['carrier', 'carrier'], ['vessel', 'vessel'], ['voyage', 'voyage'], ['bookingNo', 'bookingNo'], ['placeOfReceipt', 'placeOfReceipt'], ['pol', 'pol'], ['pod', 'pod'],
    ['placeOfDelivery', 'placeOfDelivery'], ['finalDestination', 'finalDestination'], ['freightTerm', 'freightTerm'], ['shipperName', 'shipper.name']];
  function bcClean(x) {
    const o = x && typeof x === 'object' ? x : {}, dt = o.dates || {};
    return { at: String(o.at || ''), bookingNo: String(o.bookingNo || ''), pickupDepot: String(o.pickupDepot || ''), returnCy: String(o.returnCy || ''), note: String(o.note || ''),
      equipment: (Array.isArray(o.equipment) ? o.equipment : []).map(e => ({ size: String((e && e.size) || ''), qty: String((e && e.qty) || '') })).filter(e => e.size || e.qty),
      dates: Object.fromEntries(BC_DATES.map(([k]) => [k, /^\d{4}-\d{2}-\d{2}$/.test(dt[k] || '') ? dt[k] : ''])) };
  }
  const bcNorm = v => String(v || '').toUpperCase().replace(/[\s.,\-_/()]+/g, '');
  function getPath(path) {
    const m = path.match(/^(\w+)\[(\d+)\]\.(\w+)$/);
    if (m) { const r = S.doc[m[1]][+m[2]]; return r ? String(r[m[3]] || '') : ''; }
    const [a, b] = path.split('.');
    return String((b ? (S.doc[a] || {})[b] : S.doc[a]) || '');
  }
  // 読んだ BC を SI の下書きへ：空いている欄は入れる・入っていて違う欄は「BC では ○○」として残す（S.bcDiff）
  function mergeBc(bc) {
    if (!S.doc) S.doc = blankDoc();
    const d = S.doc, diff = {}, filled = [];
    const put = (path, v) => {
      v = String(v || '').trim(); if (!v) return;
      const cur = getPath(path);
      if (!cur) { setPath(path, v); filled.push(path); }
      else { const a = bcNorm(cur), b = bcNorm(v); if (a !== b && !(path === 'shipper.name' && (a.indexOf(b) === 0 || b.indexOf(a) === 0))) diff[path] = v; }   // 会社名は「CO., LTD.」の有無だけの違いは同じとみなす
    };
    BC_TO_SI.forEach(([k, path]) => put(path, bc[k]));
    if (bc.commodity) {
      if (!d.goods.length) { d.goods.push(Object.fromEntries(GOODS.map(([k]) => [k, '']))); }
      put('goods[0].description', bc.commodity);
    }
    const mapF = f => { const hit = BC_TO_SI.find(([k]) => f === k || f.indexOf(k + '.') === 0); return hit ? hit[1] : f === 'commodity' ? 'goods[0].description' : 'bc.' + f; };
    (bc.checks || []).forEach(c => { if (c && c.reason) d.checks.push({ field: mapF(String(c.field || '')), reason: 'BC：' + c.reason }); });
    (bc.unreadable || []).forEach(u => d.unreadable.push('BC：' + u));
    d.bc = bcClean(Object.assign({}, bc, { at: new Date().toISOString() }));
    S.bcDiff = diff; S.bcFilled = filled;
  }
  const bcLabel = path => {
    const h = HEAD.find(([k]) => k === path); if (h) return h[1];
    if (path === 'freightTerm') return '運賃の支払い';
    if (path === 'shipper.name') return '荷送人・会社名';
    if (path === 'goods[0].description') return '貨物 1 行目・品名';
    return path;
  };
  const ftText = v => v === 'prepaid' ? 'PREPAID（元払い）' : v === 'collect' ? 'COLLECT（着払い）' : v;
  function bcHtml() {
    const d = S.doc, b = d.bc; if (!b) return '';
    const diff = S.bcDiff || {}, dk = Object.keys(diff);
    let h = '<section class="sda-bc"><h4>📋 ブッキング確認書から' + (b.at ? '<small>' + esc(String(b.at).slice(0, 16).replace('T', ' ')) + ' に読み取り</small>' : '') + '</h4>';
    if ((S.bcFilled || []).length) h += '<p class="sda-bc-ok">✓ 空いていた ' + S.bcFilled.length + ' か所に入れました（' + esc(S.bcFilled.map(bcLabel).join('・')) + '）。緑の印の欄です。</p>';
    if (dk.length) {
      h += '<div class="sda-bc-diff"><p><b>⚠ SI に入っている内容と違う所が ' + dk.length + ' か所あります</b>（上書きはしていません。BC のほうが正しければ［BC にする］を押してください）</p><ul>' +
        dk.map(p => '<li><span>' + esc(bcLabel(p)) + '</span><span>いま「' + esc(p === 'freightTerm' ? ftText(getPath(p)) : getPath(p)) + '」</span><span>BC では「<b>' + esc(p === 'freightTerm' ? ftText(diff[p]) : diff[p]) + '</b>」</span>' +
          '<button type="button" class="sda-link" data-sda="bcuse" data-bcp="' + esc(p) + '">BC にする</button><button type="button" class="sda-link" data-sda="bckeep" data-bcp="' + esc(p) + '">いまのまま</button></li>').join('') + '</ul></div>';
    }
    const info = [];
    if (b.bookingNo) info.push(['ブッキング番号', b.bookingNo]);
    if (b.equipment.length) info.push(['コンテナの種類と本数', b.equipment.map(e => (e.size || '?') + (e.qty ? ' × ' + e.qty : '')).join('、')]);
    if (b.pickupDepot) info.push(['空コンテナの受け取り場所', b.pickupDepot]);
    if (b.returnCy) info.push(['搬入先（CY）', b.returnCy]);
    if (b.note) info.push(['メモ', b.note]);
    if (info.length) h += '<dl class="sda-bc-info">' + info.map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>').join('') + '</dl>' +
      (b.equipment.length ? '<p class="sda-hint">コンテナ番号・シールはバンニングのあとで決まるため、下の「コンテナ」の行は作っていません。</p>' : '');
    const ds = BC_DATES.filter(([k]) => b.dates[k]);
    if (ds.length) {
      const can = typeof S.o.onDates === 'function' ? (typeof S.o.canDates === 'function' ? S.o.canDates() : '') : 'no';
      h += '<div class="sda-bc-dates"><b>締め切り・予定日</b><ul>' + ds.map(([k, l]) => { const ck = checkOf('bc.dates.' + k); return '<li' + (ck ? ' class="is-check" title="要確認：' + esc(ck.reason) + '"' : '') + '><span>' + esc(l) + '</span><b>' + esc(b.dates[k].replace(/-/g, '/')) + '</b>' + (ck ? '<em>⚠ ' + esc(ck.reason) + '</em>' : '') + '</li>'; }).join('') + '</ul>' +
        (can === 'no' ? '' : '<button type="button" class="sda-btn" data-sda="bcdates"' + (can ? ' disabled title="' + esc(can) + '"' : '') + '>📅 進行管理の締め切りに入れる</button>' + (can ? '<small class="sda-hint">' + esc(can) + '</small>' : '')) + '</div>';
    }
    return h + '</section>';
  }
  const cpClean = (x) => (window.CpAll ? window.CpAll.clean(x) : (x && typeof x === 'object' ? Object.assign({}, x) : {}));
  const isII = () => S && S.type === 'ii';

  // ---------- 画面の枠 ----------
  function ensureModal() {
    if ($('sdaModal')) return;
    const ov = document.createElement('div');
    ov.id = 'sdaModal'; ov.className = 'sda-ov'; ov.hidden = true;
    ov.innerHTML = '<div class="sda-box" role="dialog" aria-modal="true" aria-labelledby="sdaTitle">' +
      '<div class="sda-head"><b id="sdaTitle">📄 SI（船積依頼書）を AI で読む</b><small id="sdaSub"></small>' +
      '<ol class="sda-steps" id="sdaSteps"></ol>' +
      '<button type="button" class="sda-x" data-sda="close" aria-label="閉じる" title="閉じる（Esc）">✕</button></div>' +
      '<div class="sda-body" id="sdaBody"></div>' +
      '<div class="sda-foot" id="sdaFoot"></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', onClick);
    ov.addEventListener('input', onInput);
    ov.addEventListener('change', onInput);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !$('sdaModal') || $('sdaModal').hidden) return;
    if (document.querySelector('.confirm-overlay')) return;   // 確認の窓が先
    e.preventDefault(); e.stopPropagation(); close();
  }, true);

  function open(opts) {
    ensureModal();
    const o = opts || {};
    const type = o.type === 'ii' ? 'ii' : 'si';
    const saved = o.doc && o.doc[type] ? o.doc[type] : null;
    const src = type === 'si' && o.src === 'bc' ? 'bc' : 'si';
    S = { o, type, src, bcDiff: {}, bcFilled: [], step: (saved && src !== 'bc') || type === 'ii' ? 'review' : 'input', text: '', file: null, pages: [], doc: type === 'ii' ? { cp: cpClean(saved && saved.cp) } : saved ? normDoc(saved) : null,
      busy: false, usageTxt: '', dirty: false, savedAt: o.doc && (type === 'ii' ? o.doc.iiAt : o.doc.at), cpUi: { q: '', only: false, open: {}, rows: {} } };
    $('sdaTitle').textContent = type === 'ii' ? '📄 輸入指図書（UL270）を入れる' : src === 'bc' ? '📋 ブッキング確認書から SI を作る' : '📄 SI（船積依頼書）を AI で読む';
    $('sdaSub').textContent = (o.label ? o.label + ' ・ ' : '') + (o.title || '');
    render();
    if (window.CpAll && !window.CP_FIELDS) window.CpAll.load().then(() => { if (S && S.step === 'review') { const f = document.querySelector('#sdaModal .sda-form'), y = f ? f.scrollTop : 0; render(); const g = document.querySelector('#sdaModal .sda-form'); if (g) g.scrollTop = y; } }).catch(() => toast('⚠️ 帳票の項目の一覧を読み込めませんでした', 'warn'));
    $('sdaModal').hidden = false;
    document.body.classList.add('sda-open');
    statusBand();
  }
  async function close(force) {
    if (!$('sdaModal') || !S) return;
    if (!force && S.dirty && S.step === 'review' && typeof window.uiConfirm === 'function') {
      const ok = await window.uiConfirm({ title: '保存せずに閉じますか？', lines: ['読み取った内容・直した内容は消えます。'], okLabel: '保存せずに閉じる', danger: true });
      if (!ok) return;
    }
    (S.pages || []).forEach(p => { if (p.url) URL.revokeObjectURL(p.url); });
    $('sdaModal').hidden = true;
    document.body.classList.remove('sda-open');
    S = null;
  }
  async function statusBand() {
    const el = $('sdaStatus'); if (!el) return;
    const st = typeof window.aiOcrStatus === 'function' ? await window.aiOcrStatus(false) : null;
    if (!S) return;
    if (st && st.ready) { el.hidden = true; return; }
    el.hidden = false;
    el.textContent = '🤖 ' + ((typeof window.aiOcrStatusText === 'function' && window.aiOcrStatusText(st)) || 'AI 読み取りはまだ使えません（準備中）');
  }

  // ---------- 描画 ----------
  function render() {
    if (!S) return;
    const steps = isII() ? [['review', '① 入れる・確かめる'], ['cp', '② サイバーポートへ（進行管理から）']] : [['input', '① 書類を選ぶ'], ['review', '② 確かめる'], ['cp', '③ サイバーポートへ（進行管理から）']];
    $('sdaSteps').innerHTML = steps.map(([k, t]) => '<li class="' + (k === S.step ? 'is-on' : k === 'cp' ? 'is-later' : '') + '">' + t + '</li>').join('');
    if (S.step === 'input') { $('sdaBody').innerHTML = inputHtml(); $('sdaFoot').innerHTML = inputFoot(); }
    else { $('sdaBody').innerHTML = reviewHtml(); $('sdaFoot').innerHTML = reviewFoot(); }
  }
  function inputHtml() {
    const pv = S.pages.length ? '<div class="sda-thumbs">' + S.pages.map((p, i) => '<img src="' + p.url + '" alt="' + (i + 1) + ' ページ目">').join('') + '</div>' : '';
    const bc = S.src === 'bc', nm = bc ? 'ブッキング確認書' : 'SI';
    return '<p class="sda-status" id="sdaStatus" hidden></p>' +
      '<div class="sda-srcsel" role="group" aria-label="読む書類"><span>読む書類</span>' +
        '<button type="button" class="sda-seg' + (!bc ? ' is-on' : '') + '" data-sda="src" data-v="si" aria-pressed="' + !bc + '">📄 SI（船積依頼書）</button>' +
        '<button type="button" class="sda-seg' + (bc ? ' is-on' : '') + '" data-sda="src" data-v="bc" aria-pressed="' + bc + '">📋 ブッキング確認書</button></div>' +
      (bc ? '<p class="sda-hint">船会社のブッキング確認書から、ブッキング番号・本船・港・コンテナの種類と本数・締め切りの日付を読み、SI の<b>空いている欄</b>に入れます。' + (S.doc ? 'いま入っている SI の内容は上書きしません（違うときは次の画面で選べます）。' : '') + '</p>' : '') +
      '<div class="sda-drop" id="sdaDrop">' +
        '<p><b>' + nm + ' の PDF・写真を選ぶ</b>（' + MAX_PAGES + ' ページまで）</p>' +
        '<label class="sda-btn sda-pri">📄 PDF・画像を選ぶ<input type="file" id="sdaFile" accept="application/pdf,image/png,image/jpeg,image/webp" hidden></label>' +
        '<p class="sda-hint">ここにファイルを落としても選べます。</p>' +
        (S.file ? '<p class="sda-file">' + esc(S.file.name) + '（' + S.pages.length + ' ページを送ります） <button type="button" class="sda-link" data-sda="unfile">外す</button></p>' : '') + pv +
      '</div>' +
      '<details class="sda-alt"' + (S.text ? ' open' : '') + '><summary>文で貼り付ける（メール本文の ' + nm + ' など）</summary>' +
        '<textarea id="sdaText" class="sda-text" rows="8" placeholder="' + (bc ? 'BOOKING NO: …&#10;VESSEL/VOY: …&#10;CY CUT: …' : 'SHIPPER: …&#10;CONSIGNEE: …&#10;VESSEL: …') + '">' + esc(S.text) + '</textarea></details>' +
      '<p class="sda-hint">' + nm + ' は社名・住所が中身なので、<b>伏せずに</b>外部の AI（Claude）へ送ります。送る前に毎回確認します。読んだ内容は次の画面で人が確かめ、直してから保存します。元の書類はどこにも保存しません。' +
      '<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></p>';
  }
  function inputFoot() {
    return (S.doc ? '<button type="button" class="sda-btn" data-sda="toreview">← 読んだ内容に戻る</button>' : '<button type="button" class="sda-btn" data-sda="close">やめる</button>') +
      '<button type="button" class="sda-btn sda-pri" data-sda="read"' + (S.busy ? ' disabled' : '') + '>' + (S.busy ? '🤖 読み取っています…' : '🤖 AI で読み取る') + '</button>';
  }

  // 「確かめる」の印が付く項目か
  function checkOf(field) { return (S.doc.checks || []).find(c => c.field === field || c.field.indexOf(field + '.') === 0); }
  function fld(label, path, val, opt) {
    const o = opt || {}, ck = checkOf(path), bd = S.bcDiff && S.bcDiff[path], bf = S.bcFilled && S.bcFilled.indexOf(path) >= 0;
    const input = o.ta ? '<textarea class="sda-in" data-p="' + path + '" rows="' + (o.rows || 2) + '">' + esc(val) + '</textarea>'
      : '<input type="text" class="sda-in" data-p="' + path + '" value="' + esc(val) + '"' + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + '>';
    return '<label class="sda-f' + (o.wide ? ' is-wide' : '') + (ck ? ' is-check' : '') + (bd ? ' is-bcdiff' : '') + (bf ? ' is-bcfill' : '') + '"><span>' + esc(label) + (bf ? '<i class="sda-bc-tag">BC から</i>' : '') + (ck ? '<em>要確認：' + esc(ck.reason) + '</em>' : '') +
      (bd ? '<em class="sda-bc-em">BC では「' + esc(path === 'freightTerm' ? ftText(bd) : bd) + '」</em>' : '') + '</span>' + input + '</label>';
  }
  function srcHtml() {
    if (S.pages.length) return S.pages.map((p, i) => '<figure class="sda-page"><img src="' + p.url + '" alt="' + (i + 1) + ' ページ目"><figcaption>' + (i + 1) + ' / ' + S.pages.length + '</figcaption></figure>').join('');
    if (S.text) return '<pre class="sda-srctext">' + esc(S.text) + '</pre>';
    return '<p class="sda-hint">元の書類は保存していません。もう一度見比べるときは［書類を読み直す］から選んでください。</p>';
  }
  function reviewHtml() {
    if (isII()) {
      const CA = window.CpAll;
      return '<div class="sda-review is-one"><div class="sda-form"><div class="sda-form-h"><b>輸入指図書（UL270）</b><small>A/N・D/O・通関の結果などから入れます。よく使う項目のほか、下の「📚 すべての項目」にサイバーポートの全部の欄があります。</small>' +
        (S.savedAt ? '<small>保存済み（' + esc(String(S.savedAt).slice(0, 16).replace('T', ' ')) + '）</small>' : '') + '</div>' +
        (CA ? CA.featHtml(S) + CA.allHtml(S) : '<section><p class="sda-hint">項目の部品が読み込まれていません。</p></section>') + '</div></div>';
    }
    const d = S.doc, nCk = (d.checks || []).length;
    let h = '<div class="sda-review"><div class="sda-src"><div class="sda-src-h">元の書類' + (S.lastSrc === 'bc' ? '（ブッキング確認書）' : '') + (S.file ? '　<small>' + esc(S.file.name) + '</small>' : '') + '</div><div class="sda-src-b">' + srcHtml() + '</div></div>';
    h += '<div class="sda-form"><div class="sda-form-h"><b>AI が読んだ内容</b>' +
      (nCk ? '<span class="sda-badge is-warn">確かめる ' + nCk + ' か所</span>' : '<span class="sda-badge">確かめる所はありません</span>') +
      (S.savedAt && !S.usageTxt ? '<small>保存済み（' + esc(String(S.savedAt).slice(0, 16).replace('T', ' ')) + '）</small>' : '') +
      (S.usageTxt ? '<small>' + esc(S.usageTxt) + '</small>' : '') + '</div>';
    h += bcHtml();
    h += '<section><h4>関係する会社</h4><div class="sda-grid">' + PARTIES.map(([k, t]) => fld(t + '・会社名', k + '.name', d[k].name) + fld(t + '・住所', k + '.address', d[k].address, { ta: true })).join('') + '</div></section>';
    h += '<section><h4>本船・港</h4><div class="sda-grid sda-g4">' + HEAD.map(([k, t]) => fld(t, k, d[k])).join('') +
      '<label class="sda-f' + (S.bcDiff && S.bcDiff.freightTerm ? ' is-bcdiff' : '') + (S.bcFilled && S.bcFilled.indexOf('freightTerm') >= 0 ? ' is-bcfill' : '') + '"><span>運賃の支払い' + (S.bcDiff && S.bcDiff.freightTerm ? '<em class="sda-bc-em">BC では「' + esc(ftText(S.bcDiff.freightTerm)) + '」</em>' : '') + '</span><select class="sda-in" data-p="freightTerm"><option value=""' + (!d.freightTerm ? ' selected' : '') + '>（書いていない）</option><option value="prepaid"' + (d.freightTerm === 'prepaid' ? ' selected' : '') + '>PREPAID（元払い）</option><option value="collect"' + (d.freightTerm === 'collect' ? ' selected' : '') + '>COLLECT（着払い）</option></select></label></div></section>';
    h += '<section><h4>貨物<button type="button" class="sda-link" data-sda="addgoods">＋ 行を足す</button></h4>' + tableHtml('goods', GOODS, d.goods) +
      '<div class="sda-total"><span>合計</span>' + TOTAL.map(([k, t]) => fld(t, 'total.' + k, d.total[k])).join('') + sumNote() + '</div></section>';
    h += '<section><h4>コンテナ<button type="button" class="sda-link" data-sda="addctn">＋ 行を足す</button></h4>' + tableHtml('containers', CTNS, d.containers) + '</section>';
    if ((d.unreadable || []).length) h += '<section><h4>読めなかった部分</h4><ul class="sda-unread">' + d.unreadable.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></section>';
    if (window.CpAll) h += window.CpAll.featHtml(S) + window.CpAll.allHtml(S);
    return h + '</div></div>';
  }
  function tableHtml(key, cols, rows) {
    if (!rows.length) return '<p class="sda-hint">（読み取った行はありません）</p>';
    const xc = key === 'containers' && window.CpAll;   // コンテナの表に足す列（VGM など・doc.cp に入れる）
    return '<div class="sda-tbl-wrap"><table class="sda-tbl"><thead><tr>' + cols.map(c => '<th>' + esc(c[1]) + '</th>').join('') + (xc ? window.CpAll.ctnHead(S) : '') + '<th></th></tr></thead><tbody>' +
      rows.map((r, i) => '<tr>' + cols.map(([k, , ta]) => {
        const p = key + '[' + i + '].' + k, ck = checkOf(p);
        const ok = key === 'containers' && k === 'no' && r.no ? ctnOk(r.no) : true;
        return '<td class="' + (ck || !ok ? 'is-check' : '') + '"' + (ck ? ' title="要確認：' + esc(ck.reason) + '"' : !ok ? ' title="コンテナ番号の検査数字が合いません"' : '') + '>' +
          (ta ? '<textarea class="sda-in" data-p="' + p + '" rows="2">' + esc(r[k]) + '</textarea>' : '<input type="text" class="sda-in" data-p="' + p + '" value="' + esc(r[k]) + '">') + '</td>';
      }).join('') + (xc ? window.CpAll.ctnCells(S, i) : '') + '<td><button type="button" class="sda-link" data-sda="delrow" data-k="' + key + '" data-i="' + i + '" aria-label="この行を消す">✕</button></td></tr>').join('') + '</tbody></table></div>';
  }
  // 行の合計と合計欄が合うか
  function sumNote() {
    const d = S.doc, sum = (k) => d.goods.reduce((a, g) => a + (parseFloat(g[k]) || 0), 0);
    const bad = [['packages', '個数'], ['grossKg', '総重量'], ['cbm', '容積']].filter(([k]) => d.total[k] && d.goods.some(g => g[k]) && Math.abs(sum(k) - parseFloat(d.total[k])) > 0.0005);
    return bad.length ? '<p class="sda-warn">⚠ 行の合計と合計欄が合いません：' + bad.map(b => b[1]).join('・') + '</p>' : '';
  }
  // コンテナ番号の検査数字（ISO 6346）
  function ctnOk(no) {
    const v = String(no || '').toUpperCase().replace(/\s+/g, '');
    if (!/^[A-Z]{4}\d{7}$/.test(v)) return false;
    let sum = 0;
    for (let i = 0; i < 10; i++) {
      let x; const c = v[i];
      if (/\d/.test(c)) x = +c; else { x = c.charCodeAt(0) - 55; x += Math.floor((x - 1) / 10); }
      sum += x * Math.pow(2, i);
    }
    return (sum % 11) % 10 === +v[10];
  }
  function reviewFoot() {
    if (isII()) return '<span class="sda-foot-note">保存すると、空いている手がかり（B/L・本船・コンテナ番号）にも入れます。サイバーポートへは、進行管理の［🛰 サイバーポートで確認］から書き込みます。</span>' +
      '<button type="button" class="sda-btn" data-sda="close">閉じる</button>' +
      '<button type="button" class="sda-btn sda-pri" data-sda="save"' + (S.busy ? ' disabled' : '') + '>' + (S.busy ? '保存しています…' : '💾 案件に保存') + '</button>';
    return '<button type="button" class="sda-btn" data-sda="reread">📄 書類を読み直す</button>' +
      '<button type="button" class="sda-btn" data-sda="rebc" title="ブッキング確認書から、空いている欄を埋めます（入っている欄は上書きしません）">📋 ブッキング確認書から足す</button>' +
      '<span class="sda-foot-note">保存すると、空いている手がかり（ブッキング・B/L・本船・コンテナ番号）にも入れます。サイバーポートへは、進行管理の［🛰 サイバーポートで確認］から書き込みます。</span>' +
      '<button type="button" class="sda-btn" data-sda="close">閉じる</button>' +
      '<button type="button" class="sda-btn sda-pri" data-sda="save"' + (S.busy ? ' disabled' : '') + '>' + (S.busy ? '保存しています…' : '💾 案件に保存') + '</button>';
  }

  // ---------- 操作 ----------
  function rerenderKeep() {
    const f = document.querySelector('#sdaModal .sda-form'), y = f ? f.scrollTop : 0;
    render();
    const g = document.querySelector('#sdaModal .sda-form'); if (g) g.scrollTop = y;
  }
  function onClick(e) {
    if (S && S.step === 'review' && window.CpAll && e.target.closest('.cpa-sec')) {
      const r = window.CpAll.onClick(S, e, $('sdaModal'));
      if (r === 'rerender') { S.dirty = true; rerenderKeep(); }
      if (r) return;
    }
    const b = e.target.closest('[data-sda]'); if (!b || !S) return;
    const a = b.dataset.sda;
    if (a === 'close') close();
    else if (a === 'read') read();
    else if (a === 'unfile') { S.pages.forEach(p => p.url && URL.revokeObjectURL(p.url)); S.file = null; S.pages = []; render(); }
    else if (a === 'reread') { S.step = 'input'; render(); statusBand(); }
    else if (a === 'rebc') { S.src = 'bc'; S.step = 'input'; S.text = ''; S.pages.forEach(p => p.url && URL.revokeObjectURL(p.url)); S.file = null; S.pages = []; render(); statusBand(); }
    else if (a === 'src') { S.src = b.dataset.v === 'bc' ? 'bc' : 'si'; $('sdaTitle').textContent = S.src === 'bc' ? '📋 ブッキング確認書から SI を作る' : '📄 SI（船積依頼書）を AI で読む'; render(); statusBand(); }
    else if (a === 'bcuse' || a === 'bckeep') {
      const p = b.dataset.bcp; if (!S.bcDiff || !(p in S.bcDiff)) return;
      if (a === 'bcuse') { setPath(p, S.bcDiff[p]); S.bcFilled = (S.bcFilled || []).concat([p]); }
      delete S.bcDiff[p]; S.dirty = true; rerenderKeep();
    }
    else if (a === 'bcdates') bcDates();
    else if (a === 'toreview') { S.step = 'review'; render(); }
    else if (a === 'save') save();
    else if (a === 'addgoods') { S.doc.goods.push(Object.fromEntries(GOODS.map(([k]) => [k, '']))); S.dirty = true; render(); }
    else if (a === 'addctn') { S.doc.containers.push(Object.fromEntries(CTNS.map(([k]) => [k, '']))); S.dirty = true; render(); }
    else if (a === 'delrow') {
      const k = b.dataset.k, i = +b.dataset.i;
      S.doc[k].splice(i, 1);
      if (window.CpAll) window.CpAll.shift(S, k === 'containers' ? window.CpAll.CTN.si.list : 'descriptionOfGoods', i);   // すべての項目の行も詰める
      S.dirty = true; rerenderKeep();
    }
  }
  function setPath(path, v) {
    const m = path.match(/^(\w+)\[(\d+)\]\.(\w+)$/);
    if (m) { const r = S.doc[m[1]][+m[2]]; if (r) r[m[3]] = v; return; }
    const [a, b] = path.split('.');
    if (b) S.doc[a][b] = v; else S.doc[a] = v;
  }
  function onInput(e) {
    if (!S) return;
    const t = e.target;
    if (t.id === 'sdaText') { S.text = t.value; return; }
    if (t.id === 'sdaFile' && e.type === 'change') { pickFile(t.files && t.files[0]); return; }
    if (S.doc && window.CpAll && t.closest && (t.closest('.cpa-sec') || (t.dataset && t.dataset.cp))) {
      if (e.type === 'change' && t.tagName === 'INPUT' && t.type === 'search') return;
      if (window.CpAll.onInput(S, e, $('sdaModal')) && t.dataset && t.dataset.cp) S.dirty = true;
      return;
    }
    if (!t.dataset || !t.dataset.p || !S.doc) return;
    setPath(t.dataset.p, t.value);
    S.dirty = true;
    if (e.type === 'change' && /^(goods|total|containers)/.test(t.dataset.p)) {   // 確定したら合計の確認・コンテナ番号の検査を描き直す（焦点は保つ）
      const p = t.dataset.p; render();
      const el = document.querySelector('#sdaModal [data-p="' + p + '"]'); if (el && document.activeElement === document.body) el.focus();
    }
  }
  // ファイルを落として選ぶ
  document.addEventListener('dragover', (e) => { if (S && S.step === 'input' && e.target.closest && e.target.closest('#sdaDrop')) { e.preventDefault(); e.target.closest('#sdaDrop').classList.add('is-drag'); } });
  document.addEventListener('dragleave', (e) => { const d = e.target.closest && e.target.closest('#sdaDrop'); if (d) d.classList.remove('is-drag'); });
  document.addEventListener('drop', (e) => {
    const d = e.target.closest && e.target.closest('#sdaDrop'); if (!d || !S) return;
    e.preventDefault(); d.classList.remove('is-drag');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) pickFile(f);
  });

  // ---------- ファイル ----------
  async function pickFile(f) {
    if (!f || !S) return;
    if (f.size > 25 * 1024 * 1024) { toast('⚠️ 25MB までのファイルにしてください', 'warn'); return; }
    S.pages.forEach(p => p.url && URL.revokeObjectURL(p.url));
    S.file = f; S.pages = [];
    try {
      if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
        const r = await pdfToImages(f);
        S.pages = r.pages;
        if (!S.pages.length) { toast('⚠️ この PDF を読み込めませんでした', 'warn'); S.file = null; }
        else if (r.total > MAX_PAGES) toast('ℹ️ ' + r.total + ' ページのうち、先頭の ' + MAX_PAGES + ' ページを送ります', 'info', 5000);
      } else if (/^image\//.test(f.type)) {
        const img = await loadImage(f);
        S.pages = [toJpeg(img, img.naturalWidth, img.naturalHeight)];
      } else { toast('⚠️ PDF か画像（PNG・JPEG・WebP）を選んでください', 'warn'); S.file = null; }
    } catch (e) { toast('⚠️ ファイルを読み込めませんでした', 'warn'); S.file = null; S.pages = []; }
    render(); statusBand();
  }
  function loadImage(f) {
    return new Promise((res, rej) => { const u = URL.createObjectURL(f), img = new Image(); img.onload = () => { URL.revokeObjectURL(u); res(img); }; img.onerror = (e) => { URL.revokeObjectURL(u); rej(e); }; img.src = u; });
  }
  // 長辺 2000px の JPEG に作り直す（元のファイルの隠れた情報は落ちる）。画面で見せる url も作る
  function toJpeg(src, w, h) {
    const k = Math.min(1, LONG / Math.max(w, h || 1));
    const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(src, 0, 0, cv.width, cv.height);
    const data = cv.toDataURL('image/jpeg', JPEG_Q);
    return { b64: data.split(',')[1], type: 'image/jpeg', url: data };
  }
  async function pdfToImages(f) {
    if (typeof window.pdfjsLib === 'undefined') return { pages: [], total: 0 };
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/' + pdfjsLib.version + '/pdf.worker.min.js';
    const pdf = await pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
    const pages = [];
    for (let p = 1; p <= Math.min(pdf.numPages, MAX_PAGES); p++) {
      const page = await pdf.getPage(p), vp0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(3, LONG / Math.max(vp0.width, vp0.height)) });
      const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      const data = cv.toDataURL('image/jpeg', JPEG_Q);
      pages.push({ b64: data.split(',')[1], type: 'image/jpeg', url: data });
    }
    return { pages, total: pdf.numPages };
  }

  // ---------- AI で読む ----------
  async function read() {
    if (!S || S.busy) return;
    const text = String(S.text || '').trim();
    const useImg = S.pages.length > 0;
    const bc = S.src === 'bc', nm = bc ? 'ブッキング確認書' : 'SI';
    if (!useImg && !text) { toast(nm + ' の PDF・画像を選ぶか、文を貼り付けてください', 'warn'); return; }
    if (typeof window.aiOcrPost !== 'function') { toast('⚠️ AI 読み取りの部品が読み込まれていません', 'warn'); return; }
    const st = typeof window.aiOcrStatus === 'function' ? await window.aiOcrStatus(false) : null;
    if (!st || !st.ready) { toast('🤖 ' + ((typeof window.aiOcrStatusText === 'function' && window.aiOcrStatusText(st)) || 'AI 読み取りはまだ使えません（準備中）'), 'warn', 7000); return; }
    // 送る前の確認（毎回・伏せずに送るため）
    const box = document.createElement('div'); box.className = 'sda-pv';
    box.innerHTML = '<p>' + (useImg ? '画像 ' + S.pages.length + ' ページ' : '貼り付けた文（' + text.length + ' 字）') + 'を、<b>社名・住所を伏せずに</b>外部の AI（Claude）へ送ります。</p>' +
      ['この ' + nm + ' を AI に送ってよいことを、社内の決まり・お客様との約束で確かめた', '送るのはこの案件の ' + nm + ' だけで、関係のない書類・ページが混ざっていない']
        .map((t) => '<label class="sda-ok"><input type="checkbox" class="sda-ck"> ' + esc(t) + '</label>').join('');
    if (typeof window.aiUsageLoad === 'function') {
      const sum = await window.aiUsageLoad(false);
      const hh = typeof window.aiUsageHtml === 'function' ? window.aiUsageHtml(sum) : '';
      if (hh) box.insertAdjacentHTML('beforeend', '<div class="sda-pv-cost">' + hh + '</div>');
    }
    box.insertAdjacentHTML('beforeend', '<p class="ai-safe-note">AI の読み取りはまちがえることがあります。保存する前に、元の書類と見比べてください。</p>');
    const go = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: nm + ' を AI で読み取りますか？', lines: ['外部の AI（Claude）に送ります。送った書類・結果は AI 側で学習に使われない契約です（Claude API・法人向けの規約）。'], content: box, okLabel: 'AI で読む（外部に送る）' })
      : false;
    if (!go || !S) return;
    if (Array.from(box.querySelectorAll('.sda-ck')).some(c => !c.checked)) { toast('送る前の確認にチェックを入れてください（送っていません）', 'warn'); return; }
    S.busy = true; render();
    const body = useImg
      ? { action: 'readShipDoc', docType: bc ? 'bc' : 'si', images: S.pages.map(p => ({ image: p.b64, mediaType: p.type })) }
      : { action: 'readShipDoc', docType: bc ? 'bc' : 'si', text: text.slice(0, 20000) };
    const r = await window.aiOcrPost(body);
    if (r && r.usage && typeof window.aiUsageDirty === 'function') window.aiUsageDirty();
    if (!S) return;
    S.busy = false;
    const costTxt = r && r.usage && typeof window.aiUsageText === 'function' ? window.aiUsageText(r.usage) : '';
    if (!r || !r.ok) {
      render();
      const old = r && (r.error === 'bad_action' || (bc && r.error === 'bad_doc_type'));
      toast('⚠️ ' + (old ? 'サーバー側（ai-ocr）が古いため ' + nm + ' を読めません。管理者が ai-ocr を入れ直してください' : ((r && r.message) || 'AI で読み取れませんでした')) + (costTxt ? '　' + costTxt : ''), 'warn', 8000);
      return;
    }
    if (bc) { mergeBc(r.doc || {}); S.src = 'si'; }
    else { const keepBc = S.doc && S.doc.bc; S.doc = normDoc(r.doc); if (keepBc) S.doc.bc = keepBc; S.bcDiff = {}; S.bcFilled = []; }
    S.lastSrc = bc ? 'bc' : 'si';
    S.usageTxt = costTxt; S.dirty = true; S.step = 'review';
    render();
  }

  // 📅 BC の日付を進行管理の締め切りへ（呼び出し側の onDates・押したときだけ）
  function bcDates() {
    const b = S && S.doc && S.doc.bc; if (!b || typeof S.o.onDates !== 'function') return;
    const items = BC_DATES.filter(([k]) => b.dates[k]).map(([k, l, dl]) => ({ dl, name: l, date: b.dates[k], note: 'ブッキング確認書' + (b.bookingNo ? '（' + b.bookingNo + '）' : '') }));
    let n = 0;
    try { n = S.o.onDates(items) || 0; } catch (e) { n = 0; }
    toast(n ? '📅 進行管理の締め切りに ' + n + ' 件入れました' : '⚠️ 締め切りに入れられませんでした（チェックリストを開いてからお試しください）', n ? 'success' : 'warn', 5000);
    if (n) rerenderKeep();
  }

  // ---------- 保存 ----------
  async function save() {
    if (!S || S.busy || !S.doc) return;
    if (typeof S.o.onSave !== 'function') { toast('⚠️ 保存先がありません', 'warn'); return; }
    S.busy = true; render();
    let ok = false;
    const out = JSON.parse(JSON.stringify(S.doc));
    out.cp = cpClean(out.cp);
    try { ok = await S.o.onSave(out, S.type); } catch (e) { ok = false; }
    if (!S) return;
    S.busy = false;
    if (ok) { S.dirty = false; toast(isII() ? '💾 輸入指図書の内容を保存しました' : '💾 SI の内容を保存しました', 'success', 3000); close(true); }
    else { render(); toast('⚠️ 保存できませんでした', 'warn', 5000); }
  }

  window.sdaOpen = open;
  window.sdaClose = close;
  window.sdaCtnOk = ctnOk;
  window.sdaState = () => S;   // 試験用
})();
