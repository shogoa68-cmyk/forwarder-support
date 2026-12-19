// ============================================================
// 📚 サイバーポートの帳票の「すべての項目」（2026-12・船積依頼書 UL040／輸入指図書 UL270）
//
//  js/ship-doc-ai.js の確かめる画面の中に出す部品。
//   ・よく使う項目（FEAT）を上に並べ、ほかの欄はまとまりごとに畳んだ「📚 すべての項目」に全部入れる。
//   ・項目の一覧は data/cp-fields.js（公式の API の説明書から scripts/build-cp-fields.js で作る・約 170KB）を、開いたときに読む。
//   ・入れた値は doc.cp に { 'contract.incoterms': 'FOB', 'notifyParties[1].companyName': '…' } の形で持つ（配列は [0] [1] …）。
//     日時は日本時間の「YYYY-MM-DDTHH:mm」のまま持ち、サイバーポートへ書くときに cp-proxy が UTC にする。
//   ・欄ごとに「チームで入れた件数」（進行管理に保存された帳票の数え上げ＝opts.usage）を出し、
//     2 件以上入れた欄と ☆ で固定した欄（この端末・localStorage cpFieldPins_v1）は、上の「よく使う」に出す。
//   ・畳んだ欄・見えていない欄の値も消さない（保存・書き込みに使う）。
// ============================================================
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PIN_KEY = 'cpFieldPins_v1', SHOW_MAX = 80, TEAM_MIN = 2;

  // よく使う項目（型の一番上に並べる）。船積依頼書は基本の欄（会社・本船・港・貨物・コンテナ）に足す分だけ
  const FEAT = {
    si: [
      { h: '日付・条件', f: [['cargoTransfer.cyOpenAt', 'CY オープン'], ['cargoTransfer.cyCutAt', 'CY カット'], ['vessel.portOfLoading.estimatedTimeOfDeparture', '積港の ETD（出港予定）'],
        ['vessel.portOfDischarge.estimatedTimeOfArrival', '揚港の ETA（入港予定）'], ['vessel.scacCode', 'SCAC コード'], ['contract.incoterms', 'インコタームズ'], ['invoice.invoiceNo', 'インボイス番号']] },
    ],
    ii: [
      { h: '関係する会社', f: [['shipper.companyNameEn', '荷送人（英語）'], ['consignee.companyName', '荷受人'], ['consignee.companyNameEn', '荷受人（英語）'], ['notifyParties[0].companyNameEn', '着荷通知先（英語）'], ['oceanCarrier.companyNameEn', '船会社（英語）']] },
      { h: '本船・港', f: [['billOfLadingDetail.blNo', 'B/L 番号'], ['vessel.scacCode', 'SCAC コード'], ['vessel.vesselName', '本船名'], ['vessel.voyageNo', '航海番号'],
        ['vessel.portOfLoading.portName', '積港'], ['vessel.portOfDischarge.portName', '揚港'], ['vessel.portOfDischarge.estimatedTimeOfArrival', '揚港の ETA（入港予定）'], ['cargoTransfer.placeOfDelivery.portName', '荷渡地']] },
      { h: '貨物', f: [['summaryOfGoods.name', '品名'], ['summaryOfGoods.totalPackage.quantity', '個数'], ['summaryOfGoods.totalPackage.type', '荷姿'],
        ['summaryOfGoods.totalGrossWeight.weight', '総重量（kg）'], ['summaryOfGoods.totalVolume.volume', '容積（m3）'], ['contract.incoterms', 'インコタームズ']] },
      { h: 'D/O・通関', f: [['deliveryOrderDetail.doNo', 'D/O 番号'], ['deliveryOrderDetail.doLess', 'D/O レス'], ['customsClearance.declarationNo', '申告番号'], ['customsClearance.approvalDate', '輸入許可日']] },
    ],
  };
  // コンテナの表（行＝並びの番号）。'@arr.x' は別の並び arr の同じ番号の行（輸入指図書の搬出・返却）
  const CTN = {
    si: { list: 'containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms', cols: [['containerVerifiedGrossMass.verifiedGrossMass.weight', 'VGM kg']] },
    ii: { list: 'containerWithAllDetailsAll.containerWithAllDetails', cols: [['container.containerNo', 'コンテナ番号'], ['containerStatus.sealNo', 'シール番号'],
      ['@loadedContainerPickups.dueAt', '搬出期限'], ['@loadedContainerPickups.demurrageFreeTime', 'デマレージ FT（日）'], ['@emptyContainerReturns.dueAt', '返却期限'], ['@emptyContainerReturns.detentionFreeTime', 'ディテンション FT（日）']] },
  };
  // 船積依頼書で「基本の欄」（js/ship-doc-ai.js の会社・本船・港・貨物・コンテナ）が書く項目（ここでは入れない）
  const SI_BASE = new Set(['shipper.companyName', 'shipper.companyNameEn', 'shipper.address.addressLine', 'shipper.address.addressLineEn',
    'consignee.companyName', 'consignee.companyNameEn', 'consignee.address.addressLine', 'consignee.address.addressLineEn',
    'oceanCarrier.companyName', 'oceanCarrier.companyNameEn', 'vessel.vesselName', 'vessel.voyageNo', 'vessel.bookingNo',
    'vessel.portOfLoading.portName', 'vessel.portOfDischarge.portName', 'cargoTransfer.placeOfReceipt.portName', 'cargoTransfer.placeOfDelivery.portName', 'cargoTransfer.finalDestination.portName',
    'contract.seaFreightPaymentTerms', 'billOfLadingDetail.blNo', 'summaryOfGoods.name', 'summaryOfGoods.hsCodeRepresentative',
    'summaryOfGoods.totalPackage.type', 'summaryOfGoods.totalPackage.quantity', 'summaryOfGoods.totalGrossWeight.weight', 'summaryOfGoods.totalGrossWeight.unit', 'summaryOfGoods.totalVolume.volume', 'summaryOfGoods.totalVolume.unit',
    'descriptionOfGoods[].goodsProfile.markAndNumber', 'descriptionOfGoods[].goodsProfile.name', 'descriptionOfGoods[].goodsProfile.descriptionOfGoodsNo',
    'descriptionOfGoods[].goodsProfile.grossWeight.weight', 'descriptionOfGoods[].goodsProfile.grossWeight.unit', 'descriptionOfGoods[].goodsProfile.volume.volume', 'descriptionOfGoods[].goodsProfile.volume.unit',
    'descriptionOfGoods[].hsCode', 'descriptionOfGoods[].package.type', 'descriptionOfGoods[].package.quantity',
    'containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].container.containerNo']);
  const NOTIFY0 = /^notifyParties\[0\]\.(companyName|companyNameEn|address\.addressLine|address\.addressLineEn)$/;
  const BOOL = [['', '—'], ['true', 'はい'], ['false', 'いいえ']];

  // ---------- 一覧の読み込み ----------
  let loading = null;
  function load() {
    if (window.CP_FIELDS) return Promise.resolve(window.CP_FIELDS);
    if (loading) return loading;
    loading = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'data/cp-fields.js?v=20261219';
      s.onload = () => res(window.CP_FIELDS);
      s.onerror = () => { loading = null; rej(new Error('cp-fields')); };
      document.head.appendChild(s);
    });
    return loading;
  }
  function cat(type) {
    const c = window.CP_FIELDS && window.CP_FIELDS[type];
    if (!c) return null;
    if (!c._by) { c._by = new Map(); c.fields.forEach((r, i) => { r._i = i; c._by.set(r[0], r); }); }
    return c;
  }
  const pat = (p) => p.replace(/\[\d+\]/g, '[]');
  const idxOf = (p) => (p.match(/\[(\d+)\]/g) || []).map((x) => +x.slice(1, -1));

  // ---------- 固定（☆）・チームの件数 ----------
  function pins(type) { try { const o = JSON.parse(localStorage.getItem(PIN_KEY) || '{}'); return Array.isArray(o[type]) ? o[type] : []; } catch (e) { return []; } }
  function setPins(type, a) { try { const o = JSON.parse(localStorage.getItem(PIN_KEY) || '{}'); o[type] = a.slice(0, 60); localStorage.setItem(PIN_KEY, JSON.stringify(o)); } catch (e) { /* 保存できなくても続ける */ } }
  const useOf = (S, pattern) => (S.o && S.o.usage && S.o.usage[pattern]) || 0;
  // 保存された帳票の一覧から「欄ごとに値が入っている件数」を数える（opts.usage に渡す形）
  function countUsage(docs) {
    const u = {};
    (docs || []).forEach((d) => { const seen = new Set(); Object.keys((d && d.cp) || {}).forEach((k) => { if (String(d.cp[k] || '').trim()) seen.add(pat(k)); }); seen.forEach((p) => { u[p] = (u[p] || 0) + 1; }); });
    return u;
  }

  // ---------- 値 ----------
  const cpOf = (S) => { if (!S.doc.cp || typeof S.doc.cp !== 'object') S.doc.cp = {}; return S.doc.cp; };
  function setVal(S, path, v) {
    const cp = cpOf(S), t = String(v == null ? '' : v);
    if (t.trim()) cp[path] = t; else delete cp[path];
    // 輸入指図書：コンテナ番号を入れたら、同じ行の搬出・返却にも同じ番号を入れる（期限などを入れている行だけ）
    const m = /^containerWithAllDetailsAll\.containerWithAllDetails\[(\d+)\]\.container\.containerNo$/.exec(path);
    if (m && S.type === 'ii') ['loadedContainerPickups', 'emptyContainerReturns'].forEach((a) => syncCtn(S, a, +m[1]));
    const m2 = /^(loadedContainerPickups|emptyContainerReturns)\[(\d+)\]\./.exec(path);
    if (m2 && S.type === 'ii') syncCtn(S, m2[1], +m2[2]);
  }
  function syncCtn(S, arr, i) {
    const cp = cpOf(S), no = cp['containerWithAllDetailsAll.containerWithAllDetails[' + i + '].container.containerNo'] || '';
    const pre = arr + '[' + i + '].', has = Object.keys(cp).some((k) => k.indexOf(pre) === 0 && k !== pre + 'containerNo');
    if (has && no) cp[pre + 'containerNo'] = no;
    else if (!has) delete cp[pre + 'containerNo'];
  }
  // 並びの i 行目を消したとき、後ろの行の番号を 1 つずつ詰める（基本の表の行を消したとき）
  function shift(S, prefix, i) {
    const cp = cpOf(S), re = new RegExp('^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\[(\\d+)\\](.*)$'), next = {};
    Object.keys(cp).forEach((k) => {
      const m = re.exec(k);
      if (!m) { next[k] = cp[k]; return; }
      const n = +m[1];
      if (n === i) return;
      next[prefix + '[' + (n > i ? n - 1 : n) + ']' + m[2]] = cp[k];
    });
    S.doc.cp = next;
  }
  function filled(S) { return Object.keys(cpOf(S)).filter((k) => String(S.doc.cp[k]).trim()).length; }

  // ---------- 並びの行数 ----------
  function rowsOf(S, prefix) {
    const cp = cpOf(S), ui = S.cpUi || {}, esc2 = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), re = new RegExp('^' + esc2 + '\\[(\\d+)\\]');
    let n = Math.max(1, (ui.rows && ui.rows[prefix]) || 0);
    Object.keys(cp).forEach((k) => { const m = re.exec(k); if (m) n = Math.max(n, +m[1] + 1); });
    if (S.type === 'si' && prefix === CTN.si.list) n = Math.max(n, (S.doc.containers || []).length);
    if (S.type === 'si' && prefix === 'descriptionOfGoods') n = Math.max(n, (S.doc.goods || []).length);
    if (S.type === 'ii' && prefix === CTN.ii.list) ['loadedContainerPickups', 'emptyContainerReturns'].forEach((a) => { n = Math.max(n, rowsOf(S, a)); });
    return Math.min(n, 60);
  }
  // 'a[].b[].c' → 具体的な path の一覧（いまの行数ぶん）
  function expand(S, pattern) {
    const parts = pattern.split('[]');
    let acc = [''];
    for (let j = 0; j < parts.length - 1; j++) {
      const nx = [];
      acc.forEach((pre) => { const pfx = pre + parts[j]; for (let i = 0; i < rowsOf(S, pfx); i++) nx.push(pfx + '[' + i + ']'); });
      acc = nx;
    }
    return acc.map((pre) => pre + parts[parts.length - 1]);
  }
  function isBase(S, pattern, path) { return S.type === 'si' && (SI_BASE.has(pattern) || NOTIFY0.test(path)); }
  function rowTag(S, path) {
    const ix = idxOf(path);
    if (!ix.length) return '';
    let t = ix.map((i) => i + 1).join('-') + ' 件目';
    if (S.type === 'si' && path.indexOf(CTN.si.list + '[') === 0) { const c = (S.doc.containers || [])[ix[0]]; if (c && c.no) t += '・' + c.no; }
    if (S.type === 'ii' && path.indexOf(CTN.ii.list + '[') === 0) { const no = cpOf(S)[CTN.ii.list + '[' + ix[0] + '].container.containerNo']; if (no) t += '・' + no; }
    return t;
  }

  // ---------- 入力欄 ----------
  function input(S, path, rec, label, opt) {
    const o = opt || {}, v = cpOf(S)[path] || '', t = rec[3], max = rec[4], enm = rec[5] || 0, pattern = rec[0];
    const base = isBase(S, pattern, path);
    const a = ' class="sda-in" data-cp="' + esc(path) + '"' + (base ? ' disabled' : '') + ' aria-label="' + esc(label) + '"';
    let h;
    if (base) h = '<input type="text"' + a + ' value="" placeholder="上の基本の欄で入れます">';
    else if (enm) h = '<select' + a + '>' + [''].concat(enm).map((x) => '<option value="' + esc(x) + '"' + (x === v ? ' selected' : '') + '>' + esc(x || '—') + '</option>').join('') + '</select>';
    else if (t === 'boolean') h = '<select' + a + '>' + BOOL.map(([k, l]) => '<option value="' + k + '"' + (k === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>';
    else if (t === 'datetime') h = '<input type="datetime-local" step="60"' + a + ' value="' + esc(v) + '">';
    else if (t === 'date') h = '<input type="date"' + a + ' value="' + esc(v) + '">';
    else if (t === 'number' || t === 'integer') h = '<input type="text" inputmode="decimal"' + a + ' value="' + esc(v) + '">';
    else if (max > 300) h = '<textarea rows="2"' + a + (max ? ' maxlength="' + max + '"' : '') + '>' + esc(v) + '</textarea>';
    else h = '<input type="text"' + a + ' value="' + esc(v) + '"' + (max ? ' maxlength="' + max + '"' : '') + (t === 'list' ? ' placeholder="空白で区切って 6 つまで"' : '') + '>';
    if (o.bare) return h;
    const u = useOf(S, pattern), pinned = pins(S.type).includes(pattern);
    return '<label class="sda-f cpa-f' + (v ? ' is-filled' : '') + '"><span>' + esc(label) +
      (o.sub ? '<small class="cpa-sub">' + esc(o.sub) + '</small>' : '') + '</span>' + h +
      '<span class="cpa-meta">' + (u ? '<small class="cpa-used" title="進行管理に保存した帳票のうち、この欄に値が入っている件数">チーム ' + u + ' 件</small>' : '') +
      (base ? '' : '<button type="button" class="cpa-pin' + (pinned ? ' is-on' : '') + '" data-cpa-pin="' + esc(pattern) + '" aria-label="' + (pinned ? '固定を外す' : '上の「よく使う」に固定する') + '" title="' + (pinned ? '固定を外す' : '上の「よく使う」に固定する（この端末）') + '">' + (pinned ? '★' : '☆') + '</button>') + '</span></label>';
  }
  function fieldLabel(rec) { return rec[1]; }

  // ---------- よく使う ----------
  function featHtml(S) {
    const c = cat(S.type);
    if (!c) return '<section class="cpa-sec"><p class="sda-hint">項目の一覧を読み込んでいます…</p></section>';
    let h = '';
    const featSet = new Set();
    (FEAT[S.type] || []).forEach((g) => {
      h += '<section class="cpa-sec"><h4>' + esc(g.h) + (S.type === 'si' ? '<span class="cpa-new">よく使う項目</span>' : '') + '</h4><div class="sda-grid sda-g4">' +
        g.f.map(([p, l]) => { const rec = c._by.get(pat(p)); featSet.add(pat(p)); return rec ? input(S, p, rec, l) : ''; }).join('') + '</div></section>';
    });
    if (S.type === 'ii') h += ctnTableHtml(S);
    CTN[S.type].cols.forEach(([k]) => featSet.add(k[0] === '@' ? k.slice(1).replace('.', '[].') : CTN[S.type].list + '[].' + k));
    // チームでよく使う欄・☆ で固定した欄
    const pn = pins(S.type), u = (S.o && S.o.usage) || {};
    const more = c.fields.filter((r) => !featSet.has(r[0]) && !isBase(S, r[0], r[0].replace(/\[\]/g, '[0]')) && (pn.includes(r[0]) || (u[r[0]] || 0) >= TEAM_MIN))
      .sort((a, b) => (pn.includes(b[0]) - pn.includes(a[0])) || ((u[b[0]] || 0) - (u[a[0]] || 0)) || (a._i - b._i)).slice(0, 24);
    if (more.length) {
      h += '<section class="cpa-sec"><h4>⭐ チームでよく使う欄・固定した欄<small>（2 件以上で入れた欄と ☆ の欄）</small></h4><div class="sda-grid sda-g4">' +
        more.map((r) => expand(S, r[0]).slice(0, 4).map((p) => input(S, p, r, r[1], { sub: r[2] + (idxOf(p).length ? '（' + rowTag(S, p) + '）' : '') })).join('')).join('') + '</div></section>';
    }
    return h;
  }
  // 輸入指図書のコンテナの表
  function ctnTableHtml(S) {
    const c = cat(S.type), C = CTN[S.type], n = rowsOf(S, C.list);
    const cols = C.cols.map(([k, l]) => ({ k, l, rec: c._by.get(k[0] === '@' ? k.slice(1).replace('.', '[].') : C.list + '[].' + k) })).filter((x) => x.rec);
    const pth = (k, i) => k[0] === '@' ? k.slice(1).replace('.', '[' + i + '].') : C.list + '[' + i + '].' + k;
    let h = '<section class="cpa-sec"><h4>コンテナ<button type="button" class="sda-link" data-cpa-add="' + esc(C.list) + '">＋ 行を足す</button></h4><div class="sda-tbl-wrap"><table class="sda-tbl"><thead><tr><th>#</th>' +
      cols.map((x) => '<th>' + esc(x.l) + '</th>').join('') + '</tr></thead><tbody>';
    for (let i = 0; i < n; i++) h += '<tr><td>' + (i + 1) + '</td>' + cols.map((x) => '<td>' + input(S, pth(x.k, i), x.rec, x.l + '（' + (i + 1) + ' 行目）', { bare: true }) + '</td>').join('') + '</tr>';
    return h + '</tbody></table></div><p class="sda-hint">搬出期限・返却期限を入れた行には、同じコンテナ番号を「実入りコンテナ搬出」「空コンテナ返却」にも入れます。</p></section>';
  }
  // 船積依頼書：基本のコンテナの表に足す列
  function ctnHead(S) { return S.type === 'si' && cat('si') ? CTN.si.cols.map(([, l]) => '<th>' + esc(l) + '</th>').join('') : ''; }
  function ctnCells(S, i) {
    const c = cat('si'); if (S.type !== 'si' || !c) return '';
    return CTN.si.cols.map(([k, l]) => { const rec = c._by.get(CTN.si.list + '[].' + k); return rec ? '<td>' + input(S, CTN.si.list + '[' + i + '].' + k, rec, l + '（' + (i + 1) + ' 行目）', { bare: true }) + '</td>' : ''; }).join('');
  }

  // ---------- 📚 すべての項目 ----------
  function allHtml(S) {
    const c = cat(S.type);
    if (!c) return '';
    S.cpUi = S.cpUi || { q: '', only: false, open: {}, rows: {} };
    const ui = S.cpUi, pn = pins(S.type).length;
    return '<section class="cpa-sec cpa-all" id="cpaAll"><h4>📚 すべての項目<small id="cpaCount">' + esc(c.name + '（' + c.code + '）全 ' + c.fields.length + ' 欄 ・ 入力済み ' + filled(S) + (pn ? ' ・ ☆固定 ' + pn : '')) + '</small></h4>' +
      '<p class="sda-hint cpa-lead">サイバーポートの帳票にある欄はすべてここで入れられます。ふだん使わない欄は畳んであります。空の欄は書き込みません（帳票にいまある値はそのまま残ります）。</p>' +
      '<div class="cpa-bar"><input type="search" class="sda-in cpa-q" placeholder="🔍 項目を探す（例：VGM、CY カット、インコタームズ、危険）" value="' + esc(ui.q) + '" aria-label="項目を探す">' +
      '<label class="cpa-only"><input type="checkbox" class="cpa-only-ck"' + (ui.only ? ' checked' : '') + '> 入力した項目だけ</label></div>' +
      '<div id="cpaBody">' + bodyHtml(S) + '</div></section>';
  }
  function bodyHtml(S) {
    const c = cat(S.type), ui = S.cpUi;
    const q = String(ui.q || '').trim().toLowerCase();
    if (q || ui.only) {
      const words = q.split(/\s+/).filter(Boolean), cp = cpOf(S), hits = [];
      for (const r of c.fields) {
        const hay = (r[1] + ' ' + r[2] + ' ' + r[0]).toLowerCase();
        if (words.length && !words.every((w) => hay.indexOf(w) >= 0)) continue;
        for (const p of expand(S, r[0])) {
          if (ui.only && !String(cp[p] || '').trim()) continue;
          hits.push([p, r]);
        }
      }
      if (!hits.length) return '<p class="sda-hint">' + (ui.only ? 'まだ入れた欄はありません。' : '見つかりませんでした。別の言葉で探してください。') + '</p>';
      const show = hits.slice(0, SHOW_MAX);
      return '<div class="sda-grid sda-g3 cpa-hits">' + show.map(([p, r]) => input(S, p, r, r[1], { sub: (r[2] || c.groups.find((g) => g[0] === r[0].split(/[.[]/)[0])?.[1] || '') + (idxOf(p).length ? '（' + rowTag(S, p) + '）' : '') })).join('') + '</div>' +
        (hits.length > SHOW_MAX ? '<p class="sda-hint">…ほか ' + (hits.length - SHOW_MAX) + ' 欄。言葉を足して絞ってください。</p>' : '');
    }
    return c.groups.map(([g, name]) => {
      const fs = c.fields.filter((r) => r[0].split(/[.[]/)[0] === g);
      if (!fs.length) return '';
      const cp = cpOf(S), nf = Object.keys(cp).filter((k) => k.split(/[.[]/)[0] === g && String(cp[k]).trim()).length;
      const open = !!ui.open[g];
      return '<details class="cpa-grp" data-cpa-g="' + esc(g) + '"' + (open ? ' open' : '') + '><summary>' + esc(name) + ' <small>' + fs.length + ' 欄' + (nf ? ' ・ <b>入力 ' + nf + '</b>' : '') + '</small></summary>' +
        '<div class="cpa-grp-b">' + (open ? groupHtml(S, g, fs) : '') + '</div></details>';
    }).join('');
  }
  function groupHtml(S, g, fs) {
    const ent = [];
    fs.forEach((r) => expand(S, r[0]).forEach((p) => ent.push({ p, r, ix: idxOf(p) })));
    ent.sort((a, b) => { for (let j = 0; j < Math.max(a.ix.length, b.ix.length); j++) { const x = a.ix[j] == null ? -1 : a.ix[j], y = b.ix[j] == null ? -1 : b.ix[j]; if (x !== y) return x - y; } return a.r._i - b.r._i; });
    let h = '', cur = null;
    ent.forEach((e) => {
      const tag = rowTag(S, e.p), key = (e.r[2] || '') + '|' + tag;
      if (key !== cur) { if (cur !== null) h += '</div>'; cur = key; h += '<div class="cpa-blk-h">' + esc((e.r[2] || '') + (tag ? '（' + tag + '）' : '')) + '</div><div class="sda-grid sda-g3">'; }
      h += input(S, e.p, e.r, fieldLabel(e.r));
    });
    if (cur !== null) h += '</div>';
    // 並びに 1 件足すボタン（並びごと・いちばん外側の行ごと）
    const pres = new Set();
    fs.forEach((r) => { const parts = r[0].split('[]'); for (let j = 0; j < parts.length - 1; j++) pres.add(parts.slice(0, j + 1).join('[]')); });
    const btns = [];
    pres.forEach((pp) => {
      const parts = pp.split('[]');
      let acc = [''];
      for (let j = 0; j < parts.length - 1; j++) { const nx = []; acc.forEach((pre) => { const pfx = pre + parts[j]; for (let i = 0; i < rowsOf(S, pfx); i++) nx.push(pfx + '[' + i + ']'); }); acc = nx; }
      acc.forEach((pre) => {
        const full = pre + parts[parts.length - 1], first = fs.find((r) => r[0].indexOf(pp + '[]') === 0);
        const nm = first ? (first[2] || '').split(' › ').slice(0, pp.split('[]').length + (pp.indexOf('.') >= 0 ? 1 : 0)).pop() || '' : '';
        btns.push('<button type="button" class="sda-link" data-cpa-add="' + esc(full) + '">＋ ' + esc((nm || '行') + (idxOf(full).length ? '（' + idxOf(full).map((i) => i + 1).join('-') + ' 件目の中）' : '')) + 'を 1 件足す</button>');
      });
    });
    return h + (btns.length ? '<div class="cpa-adds">' + btns.join('') + '</div>' : '');
  }

  // ---------- 操作（ship-doc-ai.js から呼ぶ） ----------
  function refresh(S, root) {
    const b = root.querySelector('#cpaBody'); if (b) b.innerHTML = bodyHtml(S);
    countLine(S, root);
  }
  function countLine(S, root) {
    const c = cat(S.type), el = root.querySelector('#cpaCount'); if (!c || !el) return;
    const pn = pins(S.type).length;
    el.textContent = c.name + '（' + c.code + '）全 ' + c.fields.length + ' 欄 ・ 入力済み ' + filled(S) + (pn ? ' ・ ☆固定 ' + pn : '');
  }
  // 戻り値：'rerender'（全体を描き直す）／true（処理した）／false（関係なし）
  function onClick(S, e, root) {
    const sm = e.target.closest('summary');
    const det = sm && sm.parentElement && sm.parentElement.matches('details.cpa-grp') ? sm.parentElement : null;
    if (det) {
      e.preventDefault();
      const g = det.dataset.cpaG, ui = S.cpUi;
      ui.open[g] = !ui.open[g];
      det.open = ui.open[g];
      const c = cat(S.type), b = det.querySelector('.cpa-grp-b');
      if (b) b.innerHTML = ui.open[g] ? groupHtml(S, g, c.fields.filter((r) => r[0].split(/[.[]/)[0] === g)) : '';
      return true;
    }
    const pin = e.target.closest('[data-cpa-pin]');
    if (pin) {
      e.preventDefault();
      const p = pin.dataset.cpaPin, a = pins(S.type), k = a.indexOf(p);
      if (k >= 0) a.splice(k, 1); else a.unshift(p);
      setPins(S.type, a);
      return 'rerender';
    }
    const add = e.target.closest('[data-cpa-add]');
    if (add) {
      const p = add.dataset.cpaAdd, ui = S.cpUi || (S.cpUi = { q: '', only: false, open: {}, rows: {} });
      ui.rows[p] = rowsOf(S, p) + 1;
      return 'rerender';
    }
    return false;
  }
  function onInput(S, e, root) {
    const t = e.target;
    if (t.classList.contains('cpa-q')) { S.cpUi.q = t.value; refresh(S, root); return true; }
    if (t.classList.contains('cpa-only-ck')) { S.cpUi.only = t.checked; refresh(S, root); return true; }
    if (t.dataset && t.dataset.cp) {
      setVal(S, t.dataset.cp, t.value);
      const lab = t.closest('.cpa-f'); if (lab) lab.classList.toggle('is-filled', !!String(t.value).trim());
      // 同じ欄が画面の 2 か所（よく使う・すべての項目）にあるとき、もう片方もそろえる
      root.querySelectorAll('[data-cp="' + CSS.escape(t.dataset.cp) + '"]').forEach((x) => { if (x !== t) x.value = t.value; });
      countLine(S, root);
      return true;
    }
    return false;
  }
  // 保存する前に値を整える（空を消す）
  function clean(cp) {
    const o = {};
    Object.keys(cp || {}).forEach((k) => { const v = String(cp[k] == null ? '' : cp[k]).trim(); if (v && /^[A-Za-z][\w.[\]]*$/.test(k)) o[k] = v; });
    return o;
  }

  window.CpAll = { load, cat, featHtml, allHtml, ctnHead, ctnCells, onClick, onInput, shift, clean, countUsage, CTN, FEAT };
})();
