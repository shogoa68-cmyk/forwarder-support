// ============================================================
// 🤖 依頼の文からルート・貨物を入れる（2026-12）
//   お客様からの依頼のメールなどを貼り付けると、AI（ai-ocr の Edge Function・action:'readRoute'）が
//   貿易条件・向き・輸送モード・POL／経由地／POD（国つき）・キャリア・集荷地／配送先（複数）・
//   貨物名・HS・区分・コンテナ・荷姿を読み取る。結果は確認画面に並べ、人が確かめた項目だけ欄に入れる。
//   ・送る前に社名・人名・連絡先を伏せ、伏せた文を見せて「送ってよい」の確認を取る（メール取込の AI と同じ作法）
//   ・AI が使えない（準備中）ときは「AI を使わずに読む」で、貿易条件・モード・コンテナ・港（マスターにある名前）だけ拾える
//   ・入口：② ルートの上のボタン（#raBar）／「⋯」メニュー／新規見積の入口の「依頼の文から作成」
// 窓口：window.routeAiOpen({fromNew})／routeAiClose()／routeAiRuleParse(text)（試験用）／routeAiApply(result)（試験用）
// ============================================================
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms); };
  const val = id => { const el = $(id); return el ? String(el.value || '').trim() : ''; };

  const INCO = ['EXW', 'FCA', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP', 'FAS', 'FOB', 'CFR', 'CIF'];
  const DIRS = { export: '📤 輸出', import: '📥 輸入', export_import: '🔁 輸出→輸入', import_export: '🔁 輸入→輸出' };
  const MODES = { fcl: '🚢 FCL', lcl: '🚢 LCL', roro: '🚗 RORO', conv: '⚓ 在来船', air: '✈️ Air', domestic: '🚚 国内手配のみ' };
  const MODE_OF_SELECT = { '海上（FCL）': 'fcl', '海上（LCL）': 'lcl', '海上（RORO）': 'roro', '海上（在来船）': 'conv', '航空（AIR）': 'air', '国内手配のみ': 'domestic' };
  const HAZ = { none: 'なし（一般貨物）', dg: '危険品あり（クラス要確認）', chill: '温度管理品（冷蔵）', frozen: '温度管理品（冷凍）', heavy: '重量物・大型貨物', other: 'その他（特記事項参照）' };
  // AI の種類 → 画面のコンテナのチップ（data-ctype）
  const CONT = { '20GP': "20'GP", '40GP': "40'GP", '40HC': "40'HQ", '45HC': "45'HC", '20RF': "20'RF（冷凍）", '40RF': "40'RF（冷凍）",
    '20OT': "20'OT（オープントップ）", '40OT': "40'OT（オープントップ）", '20FR': "20'FR（フラットラック）", '40FR': "40'FR（フラットラック）" };
  const CONT_OF_CHIP = Object.fromEntries(Object.entries(CONT).map(([k, v]) => [v, k]));

  let st = { step: 'paste', result: null, by: '', fromNew: false, usage: null };

  // ---------- 伏せ字（社名・人名・連絡先） ----------
  // キャリア（船会社）の名前は読み取りに要るので伏せない（サブコンの候補は使わず、お客様と人の名前だけ伏せる）
  function knownNames() {
    const co = new Set(), pp = new Set();
    const dl = $('custSuggestions'); if (dl) Array.from(dl.children).forEach(o => o && o.value && co.add(String(o.value).trim()));
    const c = val('qf-customer'); if (c) co.add(c);
    const p = val('qf-person').replace(/\s*(様|殿|さん)$/, ''); if (p) { pp.add(p); p.split(/[\s　]+/).forEach(t => pp.add(t)); }
    try { (typeof window.cloudKnownPeople === 'function' ? window.cloudKnownPeople() : []).forEach(n => { n = String(n || '').trim(); if (!n) return; pp.add(n); n.split(/[\s　]+/).forEach(t => pp.add(t)); }); } catch (_) {}
    const ok = n => n && (/[^\x00-\x7F]/.test(n) ? n.length >= 2 : n.length >= 3);
    return { co: [...co].filter(ok), pp: [...pp].filter(ok) };
  }
  const reEsc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function nameRe(list) {
    if (!list.length) return /(?!)/;
    return new RegExp(list.slice().sort((a, b) => b.length - a.length).map(n => /^[\x00-\x7F]+$/.test(n) ? '(?<![A-Za-z0-9])' + reEsc(n) + '(?![A-Za-z0-9])' : reEsc(n)).join('|'), 'gi');
  }
  function mask(text) {
    let t = String(text || '');
    t = t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<mail>').replace(/https?:\/\/\S+|www\.\S+/gi, '<url>');
    t = t.replace(/〒\s*\d{3}-?\d{4}/g, '〒<郵便番号>');
    t = t.replace(/((?:TEL|FAX|Tel|Fax|tel|fax|電話|携帯|ＴＥＬ|ＦＡＸ)\s*[:：.]?\s*)[+\d()（）\-－‐ ]{6,}/g, '$1<tel>');
    t = t.replace(/(?:\+\d{1,3}[- ]?)?\(?0\d{1,4}\)?[-－‐]\d{1,4}[-－‐]\d{3,4}/g, '<tel>');
    const kn = knownNames();
    try { t = t.replace(nameRe(kn.co), '<社名>').replace(nameRe(kn.pp), '<人名>'); } catch (_) {}
    t = t.replace(/\S*(?:株式会社|有限会社|合同会社|㈱|[（(]株[）)])\S*/g, '<社名>');
    t = t.replace(/\b[A-Za-z][\w&.,'-]*(?:\s+[A-Za-z][\w&.,'-]*)*\s+(?:Co\.?,?\s*Ltd\.?|Ltd\.?|Inc\.?|Corp\.?|LLC|GmbH|Pte\.?(?:\s*Ltd\.?)?|Limited)(?![A-Za-z])/gi, '<社名>');
    t = t.replace(/(\S{1,20})\s*(様|殿|御中)/g, '<宛名>$2');
    return t;
  }

  // ---------- マスター（港・キャリア） ----------
  const canon = (field, v) => { v = String(v || '').trim(); if (!v) return ''; try { if (typeof window.nameCanon === 'function') return window.nameCanon(field, v) || v; } catch (_) {} return v; };
  const masterState = (field, v) => { try { return typeof window.statsMasterState === 'function' ? window.statsMasterState(field, v) : 'unknown'; } catch (_) { return 'unknown'; } };
  const countryName = code => { if (!code) return ''; try { const c = typeof window.findCountry === 'function' ? window.findCountry(code) : null; return c ? c.ja : code; } catch (_) { return code; } };
  const countryCode = text => { if (!text) return ''; try { const c = typeof window.findCountry === 'function' ? window.findCountry(text) : null; return c ? c.code : ''; } catch (_) { return ''; } };

  // ---------- AI を使わずに読む（一部だけ） ----------
  // 貿易条件・向き・モード・コンテナと、港のマスター（と主要港の一覧）にある名前だけ拾う。外部には送らない
  function portNames() {
    const out = [];   // [{name(表示), canon, cc}]
    const add = (n, c, cc) => { n = String(n || '').trim(); if (n.length >= 2) out.push({ name: n, canon: c || n, cc: cc || '' }); };
    try { (typeof window.statsGetMasters === 'function' ? window.statsGetMasters() : []).filter(m => m.field === 'port').forEach(m => add(m.value, m.value)); } catch (_) {}
    try { (typeof window.synGetGroups === 'function' ? window.synGetGroups('port') : []).forEach(g => (g.aliases || []).forEach(a => add(a, g.canonical))); } catch (_) {}
    (window.PORT_PRESETS || []).forEach(p => { add(p.name, p.name, p.cc); if (p.ja) add(p.ja, p.name, p.cc); });
    return out.sort((a, b) => b.name.length - a.name.length);
  }
  function ruleParse(text) {
    const src = String(text || '');
    let t = src; try { t = src.normalize('NFKC'); } catch (_) {}
    const r = emptyResult();
    const im = t.match(new RegExp('\\b(' + INCO.join('|') + ')\\b(?:\\s+([A-Za-z][A-Za-z .\\-]{1,30}?))?(?=[\\s,.、。)）]|$)', 'i'));
    if (im) { r.incoterms = im[1].toUpperCase(); if (im[2] && !/^(TERM|BASIS|PRICE)/i.test(im[2])) r.incotermsPlace = im[2].trim(); }
    if (/輸入|import/i.test(t) && !/輸出|export/i.test(t)) r.direction = 'import';
    else if (/輸出|export/i.test(t) && !/輸入|import/i.test(t)) r.direction = 'export';
    // コンテナ（20'GP×2・40HC x 1・2×40'HQ・40ft 1本）
    const seen = {};
    const typeOf = (sz, kind) => {
      let k = String(kind || 'GP').toUpperCase().replace('DC', 'GP').replace('DRY', 'GP').replace('HQ', 'HC').replace('RH', 'RF');
      const key = sz + k; return CONT[key] ? key : (CONT[sz + 'GP'] ? sz + 'GP' : '');
    };
    //   箱・パレットの寸法（120x100x150cm）・金額（USD 20 x 3）・重さ（1,240 x 2 kg）をコンテナにしないよう、
    //   ①サイズの前が数字でない ②「'」「ft」・種類（GP/HC…）・「本」のどれかがある ③数の後ろに「x 数」や cm・kg などが続かない、ときだけ読む
    const NOT_DIM = "(?!\\d|[.,]\\d|\\s*[x×X\\*]\\s*\\d|\\s*(?:cm|mm|m\\b|kg|kgs|lbs?|in(?:ch)?\\b|ケース|カートン|cartons?|cs\\b|pcs?\\b|pallets?|枚|個|箱|ctn))";
    const SZ_RE1 = new RegExp("(?<![\\d.,])(20|40|45)\\s*(['’])?\\s*(ft|feet|フィート)?\\s*(GP|DC|DRY|HC|HQ|RF|RH|OT|FR)?\\s*(?:[x×X\\*]\\s*(\\d{1,3})" + NOT_DIM + "|(\\d{1,3})\\s*本)", 'gi');
    const SZ_RE2 = new RegExp("(?<![\\d.,])(\\d{1,3})\\s*[x×X\\*]\\s*(20|40|45)\\s*(['’])?\\s*(ft)?\\s*(GP|DC|DRY|HC|HQ|RF|RH|OT|FR)?(?!\\d|[.,]\\d|\\s*[x×X\\*]\\s*\\d|\\s*(?:cm|mm|kg))", 'gi');
    t.replace(SZ_RE1, (m, sz, q, ft, k, n1, n2) => { if (!q && !ft && !k && !n2) return m; const ty = typeOf(sz, k); if (ty) seen[ty] = (seen[ty] || 0) + parseInt(n1 || n2, 10); return m; });
    t.replace(SZ_RE2, (m, n, sz, q, ft, k) => { if (!q && !ft && !k) return m; const ty = typeOf(sz, k); if (ty && !seen[ty]) seen[ty] = parseInt(n, 10); return m; });
    r.containers = Object.keys(seen).filter(k => seen[k] > 0).map(k => ({ type: k, count: String(seen[k]) }));
    if (/\bLCL\b|混載/i.test(t)) r.mode = 'lcl';
    else if (/\bAIR\b|航空|エア便/i.test(t)) r.mode = 'air';
    else if (/\bFCL\b/i.test(t) || r.containers.length) r.mode = 'fcl';
    // 港：マスター・主要港の名前が出てくる順。最初＝POL、最後＝POD（3 つ以上なら真ん中＝経由地）
    const lower = t.toLowerCase(), hits = [];
    const used = [];   // 長い名前が当たった範囲には、短い名前を当てない
    if (im && im[2]) { const a = im.index + im[0].length - im[2].length; used.push([a, a + im[2].length]); }   // 「DAP Hanoi」の指定地は港として数えない
    portNames().forEach(p => {
      const n = p.name.toLowerCase(); let i = -1;
      while ((i = lower.indexOf(n, i + 1)) >= 0) {
        const a = i, b = i + n.length;
        if (/^[a-z0-9 ]+$/.test(n) && (/[a-z0-9]/.test(lower[a - 1] || '') || /[a-z0-9]/.test(lower[b] || ''))) continue;   // 英字の名前は単語の途中で当てない
        if (used.some(u => a < u[1] && b > u[0])) continue;
        if (/^(?:都|県|府|市|区|町|村|の?(?:工場|倉庫|事業所|物流センター|センター|本社|支店))/.test(t.slice(b, b + 8))) continue;   // 「川崎の工場」「東京都」は港ではない
        used.push([a, b]); hits.push({ at: a, canon: p.canon, cc: p.cc });
      }
    });
    const order = []; hits.sort((x, y) => x.at - y.at).forEach(h => { if (!order.some(o => o.canon === h.canon)) order.push(h); });
    if (order.length >= 2) {
      r.pol = order[0].canon; r.polCountry = order[0].cc; r.pod = order[order.length - 1].canon; r.podCountry = order[order.length - 1].cc;
      if (order.length >= 3) r.via = order[1].canon;
    } else if (order.length === 1) r.unclear.push('港が 1 つしか見つかりませんでした（' + order[0].canon + '）。積み地か揚げ地かを確かめてください');
    if (!r.pol && !r.pod) r.unclear.push('港の名前は見つかりませんでした（マスターにある港の名前だけを探します）');
    r.requests = ruleRequests(src);
    r.unclear.push('AI を使わずに読みました。集荷地・配送先・貨物名・荷姿は読んでいません');
    return r;
  }
  // 依頼されていること（AI を使わずに）：「お願いします」「ください」「希望」などで終わる文を拾う
  const REQ_RE = /お願い|願います|ください|下さい|希望|いただけ|頂け|いただき|頂き|ほしい|欲しい|\bplease\b|\bkindly\b|\brequest|\bneed\b/i;
  const REQ_SKIP = /^(?:よろしく|宜しく|何卒|今後とも|引き続き|お世話|お疲れ|いつも|以上|ありがとう|有難|thank|best regards|regards)/i;
  function jstToday() { return new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); }
  function reqDue(s, today) {
    const m = s.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/) || s.match(/(?:^|[^\d\/])(\d{1,2})\/(\d{1,2})(?![\d\/])/);
    if (!m) return '';
    const mo = +m[1], d = +m[2]; if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    let y = +today.slice(0, 4);
    const pad = n => String(n).padStart(2, '0');
    let ds = y + '-' + pad(mo) + '-' + pad(d);
    if (Date.parse(ds) < Date.parse(today) - 60 * 86400e3) ds = (y + 1) + '-' + pad(mo) + '-' + pad(d);
    const dt = new Date(ds + 'T00:00:00Z');
    return dt.getUTCDate() === d ? ds : '';
  }
  function reqKind(s) {
    if (/期限|締め?切|までに|迄に|\bby\b|\bdeadline\b|回答|返信|ご返答/i.test(s) && /\d/.test(s)) return 'due';
    if (/比較|別案|両方|それぞれ|も併せて|案も|FCL.*LCL|LCL.*FCL|\balternative/i.test(s)) return 'alt';
    if (/書類|証明|インボイス|パッキング|B\/L|原産地|\bdocument|\bcertificate/i.test(s)) return 'doc';
    if (/通関|保険|手配|集荷|配送|バンニング|含め|込み|梱包|ラッシング|\bcustoms|\binsurance/i.test(s)) return 'svc';
    if (/[?？]|教えて|確認|ご確認|\badvise/i.test(s)) return 'ask';
    return 'other';
  }
  function ruleRequests(text, today) {
    today = today || jstToday();
    let t = String(text || ''); try { t = t.normalize('NFKC'); } catch (_) {}
    const out = [], seen = new Set();
    t.split(/\n+/).forEach(line => {
      line.split(/(?<=[。！!])/).forEach(raw => {
        const s = raw.replace(/^[\s・\-*●○◆◇■□>＞※]+|^\(?\d{1,2}[.)）]\s*/g, '').trim();
        if (s.length < 4 || s.length > 160 || REQ_SKIP.test(s) || !REQ_RE.test(s)) return;
        if (/@|https?:\/\//i.test(s)) return;
        const k = s.replace(/\s+/g, '').toLowerCase(); if (seen.has(k)) return; seen.add(k);
        out.push({ text: s, kind: reqKind(s), due: reqDue(s, today) });
      });
    });
    return out.slice(0, 20);
  }
  function emptyResult() {
    return { incoterms: '', incotermsPlace: '', direction: '', mode: '', pol: '', polCountry: '', via: '', pod: '', podCountry: '', carrier: '',
      pickups: [], deliveries: [], cargo: '', hs: '', hazmat: '', containers: [], packages: [], totals: { pieces: '', kg: '', cbm: '' }, notes: [], requests: [], unclear: [] };
  }

  // ---------- いまの値 ----------
  function routes() { try { const a = JSON.parse(val('z2-routes-data') || '[]'); return Array.isArray(a) ? a : []; } catch (_) { return []; } }
  function current() {
    const ts = typeof window.getTransportState === 'function' ? window.getTransportState() : {};
    const incoV = val('cond-incoterms'); const inco = (incoV.match(/^[A-Z]{3}/) || [''])[0];
    const cond = typeof window.getConditions === 'function' ? (function () { try { return window.getConditions(); } catch (_) { return {}; } })() : {};
    const conts = (typeof window.getContainerEntries === 'function' ? window.getContainerEntries() : []).filter(e => e.count > 0);
    const morePl = z => { try { return typeof window.zpPlaces === 'function' ? window.zpPlaces(z) : []; } catch (_) { return []; } };
    return {
      incoterms: inco, direction: ts.direction || val('cond-direction'), mode: MODE_OF_SELECT[val('cond-mode')] || '',
      pol: cond.pol || val('z2Pol'), via: val('z2Via'), pod: cond.pod || val('z2Pod'), polCountry: val('z2PolCountry'), podCountry: val('z2PodCountry'), carrier: val('z2Carrier'),
      pickups: morePl(1), deliveries: morePl(3), zone1On: !!ts.zone1On, zone3On: !!ts.zone3On,
      cargo: val('cond-cargo'), hs: val('cond-hs'), hazmat: (/^なし/.test(val('cond-hazmat')) ? '' : val('cond-hazmat')),
      containers: conts, routes: routes().length,
    };
  }

  // ---------- ❓ 足りない情報（お客様に聞くこと・2026-12） ----------
  //   読み取った結果にも、いまの画面の欄にも無い「見積に要る項目」を並べ、聞き返しの文（日本語・英語）を作る。
  //   判定はこの画面の中だけ（外部へは送らない・サーバーの入れ直し不要）。貿易条件・モードによって要る項目を足す
  const MISS_DATE_RE = /\d{1,2}\s*[\/月]\s*\d{0,2}|上旬|中旬|下旬|月末|月初|来週|今週|来月|今月|年内|年明け|\bETD\b|\bETA\b|出荷|積み?出し|搬入|納期|cargo\s*ready|ready\s*date|shipment\s*(?:date|schedule)|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d/i;
  const MISS_HAZ_RE = /危険|非危険|一般貨物|\bDG\b|\bUN\s*\d{4}|\bIMO\b|\bIMDG\b|\b(?:M)?SDS\b|hazard|dangerous|general\s*cargo/i;
  function missingInfo(r, cur, text, by) {
    r = r || emptyResult(); cur = cur || {};
    let t = String(text || ''); try { t = t.normalize('NFKC'); } catch (_) {}
    const all = t + '\n' + (r.notes || []).join('\n');
    const m = (typeof window.getCargoMetrics === 'function' ? (function () { try { return window.getCargoMetrics() || {}; } catch (_) { return {}; } })() : {});
    const inco = r.incoterms || cur.incoterms || '';
    const mode = r.mode || cur.mode || '';
    const packs = r.packages || [], tot = r.totals || {};
    const has = v => v != null && String(v).trim() !== '' && String(v).trim() !== '0';
    const out = [];
    const rule = by === 'rule';
    const ruleNote = 'AI なしでは読まない項目';
    const add = (k, label, why, ja, en, opt) => out.push(Object.assign({ k, label, why, ja, en, on: true }, opt || {}));
    if (!inco) add('inco', '貿易条件', '費用をどこまで持つか（どこからどこまで見積もるか）が決まります', '貿易条件（インコタームズ：FOB・CIF・DAP など）と、その場所', 'Incoterms (e.g. FOB / CIF / DAP) and the named place');
    if (!mode) add('mode', '輸送の方法', 'FCL・LCL・航空で料金の出し方がちがいます', '輸送の方法（海上のコンテナ貸切（FCL）／混載（LCL）／航空 のどれか）', 'Mode of transport (sea FCL / sea LCL / air)');
    const origin = r.pol || cur.pol || (r.pickups || []).length || (cur.pickups || []).length;
    const dest = r.pod || cur.pod || (r.deliveries || []).length || (cur.deliveries || []).length;
    if (!origin) add('from', '出発地', '積み港か集荷地が分からないと、運賃が決まりません', '出発地（積み港、または集荷先の住所）', 'Origin (port of loading or pick-up address)', rule ? { sub: ruleNote } : null);
    if (!dest) add('to', '到着地', '揚げ港か配送先が分からないと、運賃が決まりません', '到着地（揚げ港、または配送先の住所）', 'Destination (port of discharge or delivery address)', rule ? { sub: ruleNote } : null);
    if (!(r.cargo || cur.cargo)) add('cargo', '品名', '貨物によって運べる船・費用・通関がちがいます', '品名（何を運ぶか）と、わかれば HS コード', 'Commodity (and HS code if available)', rule ? { sub: ruleNote } : null);
    const hazKnown = (r.hazmat && r.hazmat !== '') || cur.hazmat || MISS_HAZ_RE.test(all);
    if (!hazKnown) add('haz', '危険品かどうか', '危険品だと運べる船や費用が変わります', '危険品（DG）にあたるかどうか', 'Whether the cargo is dangerous goods (DG) or not');
    if (!MISS_DATE_RE.test(all)) add('date', '出荷の時期', '時期によって本船・運賃が変わります', '出荷の予定（貨物の準備ができる日、または希望の出港日）', 'Cargo ready date or preferred shipping date (ETD)');
    if (mode === 'fcl' && !(r.containers || []).length && !(cur.containers || []).length)
      add('cont', 'コンテナの種類と本数', 'FCL はコンテナ 1 本ごとの料金です', 'コンテナの種類と本数（例：40HC×2）', 'Container type and quantity (e.g. 40HC x 2)');
    if (mode === 'lcl' || mode === 'air') {
      const pcs = packs.some(p => has(p.qty)) || has(tot.pieces) || has(m.qty);
      const kg = packs.some(p => has(p.kgEach) || has(p.kgTotal)) || has(tot.kg) || has(m.kg);
      const size = packs.some(p => has(p.l) && has(p.w) && has(p.h)) || has(tot.cbm) || has(m.cbm);
      const pkNote = rule ? { sub: ruleNote } : null;
      if (!pcs) add('pcs', '個数と荷姿', mode === 'air' ? '航空は個数・荷姿で扱いが変わります' : 'LCL は荷姿・個数で扱いが変わります', '個数と荷姿（パレット・カートンなど）', 'Number of packages and packing type (pallet / carton, etc.)', pkNote);
      if (!kg) add('kg', '重さ', mode === 'air' ? '航空は重さ（と容積重量）で料金が決まります' : 'LCL は重さか容積の大きい方で料金が決まります', '総重量（kg）', 'Gross weight (kg)', pkNote);
      if (!size) add('size', '大きさ', mode === 'air' ? '航空は寸法から容積重量を計算します' : 'LCL は容積（CBM）で料金が決まります', '大きさ（1 個ごとの縦×横×高さ cm、または合計の容積 CBM）', 'Dimensions of each package (L x W x H cm) or total volume (CBM)', pkNote);
    }
    if (inco === 'EXW' && !(r.pickups || []).length && !(cur.pickups || []).length)
      add('pickup', '集荷先の住所', 'EXW は売り手の所で引き取るため、集荷の費用が要ります', '集荷先の住所（工場・倉庫など）', 'Pick-up address (factory / warehouse)', rule ? { sub: ruleNote } : null);
    if (/^(DAP|DPU|DDP)$/.test(inco) && !(r.deliveries || []).length && !(cur.deliveries || []).length)
      add('deliv', '配送先の住所', inco + ' は届け先まで運ぶため、配送の費用が要ります', '配送先の住所（お届け先）', 'Delivery address', rule ? { sub: ruleNote } : null);
    if (inco === 'DDP' && !/関税|消費税|輸入税|\bduty\b|\bduties\b|\bVAT\b|\bGST\b|\btax/i.test(all))
      add('duty', '関税・消費税の扱い', 'DDP は輸入国の関税・消費税もこちらで払います', '輸入国の関税・消費税の扱い（こちらで立て替えてよいか、インボイスの金額）', 'How import duties / taxes should be handled (and the invoice value)');
    if ((r.hazmat === 'dg' || /^危険品/.test(cur.hazmat || '')) && !/\b(?:M)?SDS\b|\bUN\s*\d{4}/i.test(all))
      add('sds', 'SDS と UN 番号', '危険品は SDS（安全データシート）で運べるかを確かめます', 'SDS（安全データシート）と UN 番号・クラス', 'SDS (Safety Data Sheet) and UN number / class');
    if (/^(CIF|CIP)$/.test(inco) && !/インボイス|invoice|保険金額|insured|貨物の?価格|\bvalue\b/i.test(all))
      add('ins', '保険をかける金額', inco + ' は保険もこちらでかけます', '保険をかける金額（インボイスの金額）', 'Invoice value for cargo insurance');
    return out;
  }
  function missDraft(list, lang) {
    const on = (list || []).filter(x => x.on);
    if (!on.length) return '';
    if (lang === 'en') return 'Thank you for your inquiry.\nTo prepare our quotation, could you please let us know the following:\n\n' +
      on.map((x, i) => (i + 1) + '. ' + x.en).join('\n') + '\n\nWe look forward to hearing from you.\nBest regards,';
    return 'お世話になっております。\nお見積りのご依頼をいただき、ありがとうございます。\nお見積りを作成するにあたり、以下の点を教えていただけますでしょうか。\n\n' +
      on.map((x, i) => (i + 1) + '. ' + x.ja).join('\n') + '\n\nお手数をおかけしますが、よろしくお願いいたします。';
  }
  function missHtml() {
    const list = st.miss || [];
    if (!list.length) return '<section class="ra-miss is-ok" id="raMiss"><div class="ra-miss-h">✓ 見積に要るおもな情報はそろっています</div><div class="ra-sub">貿易条件・輸送の方法・出発地・到着地・品名・危険品かどうか・出荷の時期など</div></section>';
    const n = list.filter(x => x.on).length;
    const lang = st.missLang === 'en' ? 'en' : 'ja';
    return '<section class="ra-miss" id="raMiss"><div class="ra-miss-h">❓ 足りない情報（お客様に聞くこと） <span class="ra-miss-n">' + list.length + ' 件</span></div>' +
      '<p class="ra-sub">依頼の文にも、いまの画面にも無い項目です。聞かなくてよいものはチェックを外してください。' +
        (list.some(x => x.sub) ? '<br>※ の項目は「AI を使わずに読む」では読みません。文に書いてあれば、チェックを外してください。' : '') + '</p>' +
      '<ul class="ra-miss-list">' + list.map((x, i) => '<li class="ra-miss-it' + (x.on ? ' is-on' : '') + '" data-mk="' + x.k + '"><label><input type="checkbox" class="ra-miss-ck" data-mi="' + i + '"' + (x.on ? ' checked' : '') + '> <b>' + esc(x.label) + '</b></label>' +
        '<span class="ra-miss-why">' + esc(x.why) + '</span>' + (x.sub ? '<span class="ra-miss-sub">※ ' + esc(x.sub) + '</span>' : '') + '</li>').join('') + '</ul>' +
      '<div class="ra-miss-draft"><div class="ra-miss-tabs" role="tablist" aria-label="聞き返しの文の言葉">' +
        '<button type="button" role="tab" class="ra-miss-tab" data-ra="mlang" data-lang="ja" aria-selected="' + (lang === 'ja') + '">日本語</button>' +
        '<button type="button" role="tab" class="ra-miss-tab" data-ra="mlang" data-lang="en" aria-selected="' + (lang === 'en') + '">English</button>' +
        '<span class="ra-sp"></span><button type="button" class="ra-btn" data-ra="mcopy" id="raMissCopy"' + (n ? '' : ' disabled') + '>📋 聞き返しの文をコピー</button></div>' +
        '<textarea id="raMissText" class="ra-in ra-miss-text" rows="8" aria-label="聞き返しの文（直せます）">' + esc(missDraft(list, lang)) + '</textarea>' +
        '<div class="ra-sub">文は直せます。チェックや言葉を変えると作り直します。</div></div></section>';
  }
  function missRefresh() {
    const ta = $('raMissText'); if (ta) ta.value = missDraft(st.miss, st.missLang === 'en' ? 'en' : 'ja');
    const b = $('raMissCopy'); if (b) b.disabled = !(st.miss || []).some(x => x.on);
  }
  function missCopy() {
    const t = val('raMissText'); if (!t) return;
    const okMsg = () => toast('📋 聞き返しの文をコピーしました。メールに貼り付けて使ってください', 'success', 4000);
    const fb = () => { const ta = $('raMissText'); if (ta) { ta.select(); try { document.execCommand('copy'); okMsg(); } catch (_) { toast('⚠️ コピーできませんでした。文を選んでコピーしてください', 'warn'); } } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(okMsg).catch(fb); else fb();
  }

  // ---------- 画面 ----------
  function ensureModal() {
    if ($('raModal')) return;
    const m = document.createElement('div');
    m.id = 'raModal'; m.className = 'ra-overlay'; m.hidden = true;
    m.innerHTML = '<div class="ra-box" role="dialog" aria-modal="true" aria-labelledby="raTitle">' +
      '<div class="ra-head"><b id="raTitle">🤖 依頼の文からルート・貨物を入れる</b><button type="button" class="ra-x" data-ra="close" aria-label="閉じる">✕</button></div>' +
      '<div class="ra-body" id="raBody"></div><div class="ra-foot" id="raFoot"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', onClick);
    m.addEventListener('change', onChange);
    m.addEventListener('input', onChange);
  }
  async function open(opts) {
    if (typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode()) { toast('👁 閲覧中です。「編集を始める」を押してから使ってください', 'warn', 5000); return; }
    ensureModal();
    st = { step: 'paste', result: null, by: '', fromNew: !!(opts && opts.fromNew), usage: null, text: (st && st.step === 'paste' && st.text) || '' };
    $('raModal').hidden = false;
    document.body.classList.add('ra-open');
    render();
    const ta = $('raText'); if (ta && !window.matchMedia('(pointer: coarse)').matches) ta.focus();
    renderStatus();
  }
  function close() {
    const m = $('raModal'); if (m) m.hidden = true;
    document.body.classList.remove('ra-open');
  }
  async function renderStatus() {
    const box = $('raStatus'); if (!box) return;
    if (typeof window.aiOcrStatus !== 'function') { box.innerHTML = '<div class="ra-note is-warn">AI 読み取りの部品が読み込まれていません。「AI を使わずに読む」は使えます。</div>'; return; }
    const s = await window.aiOcrStatus(false);
    const b = $('raStatus'); if (!b) return;
    st.ready = !!(s && s.ready);
    const ai = $('raAi'); if (ai) ai.disabled = !st.ready;
    if (st.ready) b.innerHTML = '';
    else b.innerHTML = '<div class="ra-note is-warn">🤖 ' + esc((typeof window.aiOcrStatusText === 'function' && window.aiOcrStatusText(s)) || 'AI 読み取りはまだ使えません（準備中）') +
      '<br>いまは「🔍 AI を使わずに読む」で、貿易条件・モード・コンテナ・港（マスターにある名前）だけ拾えます。</div>';
  }

  function render() {
    const body = $('raBody'), foot = $('raFoot'); if (!body || !foot) return;
    if (st.step === 'paste') {
      body.innerHTML = '<p class="ra-desc">お客様からの依頼のメールなどを貼り付けてください。貿易条件・輸出入・輸送モード・積み港／揚げ港・キャリア・集荷地／配送先と、貨物名・コンテナ・荷姿、<b>依頼されていること</b>（回答の期限・通関も含める など）を読み取り、<b>確かめてから</b>欄に入れます（勝手には入りません）。見積に要るのに書かれていない情報は「❓ 足りない情報」に並べ、お客様への聞き返しの文も作ります。</p>' +
        '<div id="raStatus"></div>' +
        '<textarea id="raText" class="ra-text" rows="12" placeholder="例）\n川崎の工場と横浜の倉庫で集荷し、東京港から海防港まで 40HC×2 でお願いします。\nDAP Bac Ninh、品名は自動車部品（HS 8708.99）。12月上旬の出荷予定です。">' + esc(st.text || '') + '</textarea>';
      foot.innerHTML = '<button type="button" class="ra-btn" data-ra="close">やめる</button><span class="ra-sp"></span>' +
        '<button type="button" class="ra-btn" data-ra="rule" title="外部には送りません。貿易条件・モード・コンテナと、マスターにある港の名前だけを拾います">🔍 AI を使わずに読む</button>' +
        '<button type="button" class="ra-btn ra-pri" id="raAi" data-ra="ai"' + (st.ready === false ? ' disabled' : '') + '>🤖 AI で読む（外部に送る）</button>';
      return;
    }
    // 確認画面
    const r = st.result, cur = current();
    const rows = items(r, cur);
    st.items = rows;
    if (!st.miss) st.miss = missingInfo(r, cur, st.text, st.by);
    const n = rows.filter(x => x.on).length;
    const sec = (title, list) => list.length ? '<tbody><tr class="ra-sec"><th colspan="4">' + title + '</th></tr>' + list.map(rowHtml).join('') + '</tbody>' : '';
    const g = k => rows.filter(x => x.g === k);
    const info = [];
    if (r.incotermsPlace) info.push('指定地：' + r.incotermsPlace);
    const tot = r.totals || {};
    if (tot.pieces || tot.kg || tot.cbm) info.push('合計：' + [tot.pieces && tot.pieces + ' 個', tot.kg && tot.kg + ' kg', tot.cbm && tot.cbm + ' CBM'].filter(Boolean).join('・'));
    body.innerHTML = '<p class="ra-desc">読み取った内容です（' + (st.by === 'ai' ? '🤖 AI' : '🔍 AI を使わずに読みました') + '）。<b>チェックした項目だけ</b>欄に入れます。値は直せます。' + (st.by === 'ai' ? '<span class="ai-safe-note">AI の読み取りはまちがえることがあります。港・貿易条件・貨物は元の依頼と見比べてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></span>' : '') +
      (cur.routes ? '<br>航路がすでに ' + cur.routes + ' 本あるため、積み港・揚げ港・キャリアは<b>新しい航路として追加</b>します（採用はあとで選んでください）。' : '') + '</p>' +
      missHtml() +
      (rows.length ? '<table class="ra-tbl"><thead><tr><th class="ra-ck"><span class="ra-sr">入れる</span></th><th>項目</th><th>読み取った値</th><th>いまの値</th></tr></thead>' +
        sec('🙋 依頼されていること（① 基本の一覧に入ります）', g('req')) + sec('🧭 ルート', g('route')) + sec('📍 集荷地・配送先', g('place')) + sec('📦 貨物', g('cargo')) + sec('📝 メモ', g('memo')) + '</table>'
        : '<div class="ra-note is-warn">入れられる項目が見つかりませんでした。文を見直すか、「戻る」で別の文を貼り付けてください。</div>') +
      (info.length ? '<div class="ra-note">ℹ️ ' + info.map(esc).join('　') + '</div>' : '') +
      ((r.unclear || []).length ? '<div class="ra-note is-warn"><b>確かめてください</b><ul>' + r.unclear.map(u => '<li>' + esc(u) + '</li>').join('') + '</ul></div>' : '') +
      (st.usage && typeof window.aiUsageText === 'function' ? '<div class="ra-cost">' + esc(window.aiUsageText(st.usage)) + '</div>' : '');
    foot.innerHTML = '<button type="button" class="ra-btn" data-ra="back">‹ 戻る</button><span class="ra-sp"></span>' +
      '<button type="button" class="ra-btn ra-pri" data-ra="apply" id="raApply"' + (n ? '' : ' disabled') + '>✓ チェックした ' + n + ' 項目を入れる</button>';
  }

  // 確認画面の行（g＝まとまり・k＝種類・on＝入れるか・v＝値・cur＝いまの値の文字・mark＝札）
  function items(r, cur) {
    const out = [];
    const push = (g, k, label, v, curTxt, opt) => {
      const same = curTxt && String(curTxt).trim() === String(opt && opt.cmp != null ? opt.cmp : v).trim();
      out.push(Object.assign({ g, k, label, v, cur: curTxt || '', on: !same && !(curTxt && String(curTxt).trim()), same }, opt || {}));
    };
    if (r.incoterms) push('route', 'inco', '貿易条件', r.incoterms, cur.incoterms, { type: 'sel', opts: INCO.map(c => [c, c]) });
    if (r.direction) push('route', 'dir', '輸出入', r.direction, cur.direction ? (DIRS[cur.direction] || cur.direction) : '', { type: 'sel', opts: Object.entries(DIRS), cmp: DIRS[r.direction] });
    if (r.mode) push('route', 'mode', '輸送モード', r.mode, cur.mode ? MODES[cur.mode] : '', { type: 'sel', opts: Object.entries(MODES), cmp: MODES[r.mode] });
    const port = (k, label, v, cc, curV, curCc) => {
      const c = canon('port', v); const ms = masterState('port', c);
      push('route', k, label, c, curV, { cc: countryName(cc), curCc, mark: ms === 'master' ? '' : ms === 'pending' ? '申請中' : ms === 'none' ? 'マスターに無い' : '', type: 'port' });
    };
    if (r.pol) port('pol', '積み港（POL）', r.pol, r.polCountry, cur.pol, cur.polCountry);
    if (r.via) port('via', '経由地', r.via, '', cur.via, '');
    if (r.pod) port('pod', '揚げ港（POD）', r.pod, r.podCountry, cur.pod, cur.podCountry);
    if (r.carrier) { const c = canon('sv', r.carrier); const ms = masterState('sv', c); push('route', 'carrier', 'キャリア', c, cur.carrier, { mark: ms === 'none' ? 'マスターに無い' : '' }); }
    const plTxt = list => list.map(p => [p.p || p.place, p.c || p.country].filter(Boolean).join(', ')).join(' ／ ');
    if ((r.pickups || []).length) push('place', 'pickups', '集荷地（出発地側）', r.pickups.map(p => ({ place: p.place, country: countryName(p.country) })), cur.zone1On ? plTxt(cur.pickups) : '', { type: 'places', cmp: plTxt(r.pickups.map(p => ({ place: p.place, country: countryName(p.country) }))) });
    if ((r.deliveries || []).length) push('place', 'deliveries', '配送先（到着地側）', r.deliveries.map(p => ({ place: p.place, country: countryName(p.country) })), cur.zone3On ? plTxt(cur.deliveries) : '', { type: 'places', cmp: plTxt(r.deliveries.map(p => ({ place: p.place, country: countryName(p.country) }))) });
    if (r.cargo) push('cargo', 'cargo', '貨物名', r.cargo, cur.cargo);
    if (r.hs) push('cargo', 'hs', 'HS コード', r.hs, cur.hs);
    if (r.hazmat && r.hazmat !== 'none') push('cargo', 'hazmat', '区分', r.hazmat, cur.hazmat, { type: 'sel', opts: Object.entries(HAZ), cmp: HAZ[r.hazmat] });
    if ((r.containers || []).length) {
      const curTxt = cur.containers.map(e => (CONT_OF_CHIP[e.type] || e.type) + '×' + e.count).join('・');
      push('cargo', 'cont', 'コンテナ', r.containers.map(c => ({ type: c.type, count: c.count })), curTxt, { type: 'conts', cmp: r.containers.map(c => c.type + '×' + c.count).join('・') });
    }
    if ((r.packages || []).length) push('cargo', 'pack', '荷姿', r.packages.map(p => Object.assign({}, p)), '', { type: 'packs', note: '荷姿・貨物明細の表の最後に足します' });
    const memo = [];
    if (r.incotermsPlace) memo.push('貿易条件の指定地：' + r.incotermsPlace);
    (r.notes || []).forEach(x => memo.push(x));
    if (memo.length) out.push({ g: 'memo', k: 'memo', label: '社内メモに追記', v: memo.join('\n'), cur: '', on: true, type: 'memo' });
    // 依頼されていること（① 基本の一覧へ・同じ文がすでにあれば「入力済み」でチェックなし）
    const have = new Set((typeof window.crqList === 'function' ? window.crqList() : []).map(q => reqKey(q.t)));
    (r.requests || []).forEach((q, i) => {
      const t = String((q && (q.text || q.t)) || '').trim(); if (!t) return;
      const same = have.has(reqKey(t));
      out.push({ g: 'req', k: 'req' + i, label: (REQ_KINDS()[q.kind] || REQ_KINDS().other), v: { t, k: REQ_KINDS()[q.kind] ? q.kind : 'other', due: q.due || '' }, cur: same ? '入力済み' : '', same, on: !same, type: 'req' });
    });
    return out;
  }
  function REQ_KINDS() { return window.crqKinds || { due: '📅 回答・期限', svc: '🧰 作業・手配', doc: '📄 書類', alt: '🔀 比較・別案', ask: '❓ 質問への回答', other: '📌 その他' }; }
  function reqKey(t) { let s = String(t || ''); try { s = s.normalize('NFKC'); } catch (_) {} return s.replace(/\s+/g, '').toLowerCase(); }
  function rowHtml(x, i) {
    const idx = st.items.indexOf(x);
    const ck = '<input type="checkbox" class="ra-on" data-i="' + idx + '"' + (x.on ? ' checked' : '') + ' aria-label="' + esc(x.label) + 'を入れる">';
    let ed = '';
    if (x.type === 'sel') ed = '<select class="ra-in" data-i="' + idx + '">' + x.opts.map(o => '<option value="' + esc(o[0]) + '"' + (o[0] === x.v ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>';
    else if (x.type === 'port') ed = '<input class="ra-in" data-i="' + idx + '" value="' + esc(x.v) + '">' + (x.cc ? '<span class="ra-cc">🌐 ' + esc(x.cc) + '</span>' : '');
    else if (x.type === 'places') ed = x.v.map((p, j) => '<div class="ra-pl"><input class="ra-in ra-pl-p" data-i="' + idx + '" data-j="' + j + '" data-f="place" value="' + esc(p.place) + '" aria-label="場所"><input class="ra-in ra-pl-c" data-i="' + idx + '" data-j="' + j + '" data-f="country" value="' + esc(p.country) + '" aria-label="国"></div>').join('');
    else if (x.type === 'conts') ed = x.v.map((c, j) => '<span class="ra-ct"><select class="ra-in" data-i="' + idx + '" data-j="' + j + '" data-f="type">' + Object.keys(CONT).map(k => '<option' + (k === c.type ? ' selected' : '') + '>' + k + '</option>').join('') + '</select>×<input class="ra-in ra-num" type="number" min="0" data-i="' + idx + '" data-j="' + j + '" data-f="count" value="' + esc(c.count) + '"></span>').join('');
    else if (x.type === 'packs') ed = '<table class="ra-pk"><tr><th>荷姿</th><th>個数</th><th>長×幅×高 cm</th><th>重さ（1 個）kg</th></tr>' + x.v.map((p, j) => {
      const each = p.kgEach || (p.kgTotal && p.qty ? String(Math.round(Number(p.kgTotal) / Number(p.qty) * 100) / 100) : (p.kgTotal || ''));
      p.kgEach = each;
      return '<tr><td><input class="ra-in" data-i="' + idx + '" data-j="' + j + '" data-f="pkg" value="' + esc(p.pkg) + '"></td><td><input class="ra-in ra-num" data-i="' + idx + '" data-j="' + j + '" data-f="qty" value="' + esc(p.qty) + '"></td>' +
        '<td class="ra-dim"><input class="ra-in ra-num" data-i="' + idx + '" data-j="' + j + '" data-f="l" value="' + esc(p.l) + '">×<input class="ra-in ra-num" data-i="' + idx + '" data-j="' + j + '" data-f="w" value="' + esc(p.w) + '">×<input class="ra-in ra-num" data-i="' + idx + '" data-j="' + j + '" data-f="h" value="' + esc(p.h) + '"></td>' +
        '<td><input class="ra-in ra-num" data-i="' + idx + '" data-j="' + j + '" data-f="kgEach" value="' + esc(each) + '"></td></tr>';
    }).join('') + '</table>';
    else if (x.type === 'req') ed = '<div class="ra-req"><select class="ra-in ra-req-k" data-i="' + idx + '" data-f="k" aria-label="種類">' + Object.entries(REQ_KINDS()).map(o => '<option value="' + o[0] + '"' + (o[0] === x.v.k ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>' +
      '<input class="ra-in ra-req-t" data-i="' + idx + '" data-f="t" value="' + esc(x.v.t) + '" aria-label="依頼の内容">' +
      '<input class="ra-in ra-req-d" type="date" data-i="' + idx + '" data-f="due" value="' + esc(x.v.due) + '" aria-label="期限" title="期限（任意）"></div>';
    else if (x.type === 'memo') ed = '<textarea class="ra-in" data-i="' + idx + '" rows="3">' + esc(x.v) + '</textarea>';
    else ed = '<input class="ra-in" data-i="' + idx + '" value="' + esc(x.v) + '">';
    const mark = x.mark ? '<span class="ra-mark">' + esc(x.mark) + '</span>' : '';
    const curTxt = x.type === 'req' ? (x.same ? '<span class="ra-same">入力済み</span>' : '<span class="ra-empty">（新しく足す）</span>') : x.same ? '<span class="ra-same">同じ</span>' : (x.cur ? esc(x.cur) + (x.on ? '' : '<span class="ra-repl">チェックすると置き換え</span>') : '<span class="ra-empty">（空）</span>');
    const note = x.note ? '<div class="ra-sub">' + esc(x.note) + '</div>' : '';
    return '<tr class="ra-row' + (x.on ? ' is-on' : '') + '" data-k="' + x.k + '"><td class="ra-ck">' + ck + '</td><th scope="row">' + esc(x.label) + mark + '</th><td class="ra-v">' + ed + note + '</td><td class="ra-cur">' + curTxt + '</td></tr>';
  }

  function onChange(e) {
    const t = e.target;
    if (t.id === 'raText') { st.text = t.value; return; }
    if (t.classList && t.classList.contains('ra-miss-ck')) {
      const it = (st.miss || [])[+t.getAttribute('data-mi')]; if (!it) return;
      it.on = t.checked; const li = t.closest('li'); if (li) li.classList.toggle('is-on', it.on);
      missRefresh(); return;
    }
    if (t.id === 'raMissText') return;
    const i = t.getAttribute && t.getAttribute('data-i'); if (i == null || !st.items) return;
    const x = st.items[+i]; if (!x) return;
    if (t.classList.contains('ra-on')) {
      x.on = t.checked; t.closest('tr').classList.toggle('is-on', x.on);
      const n = st.items.filter(y => y.on).length, b = $('raApply');
      if (b) { b.disabled = !n; b.textContent = '✓ チェックした ' + n + ' 項目を入れる'; }
      return;
    }
    const j = t.getAttribute('data-j'), f = t.getAttribute('data-f');
    if (x.type === 'req' && f) x.v[f] = t.value;
    else if (j != null && Array.isArray(x.v)) { if (x.v[+j]) x.v[+j][f] = t.value; }
    else x.v = t.value;
    if (e.type === 'change' && !x.on) { x.on = true; const ck = t.closest('tr').querySelector('.ra-on'); if (ck) { ck.checked = true; onChange({ target: ck }); } }   // 直したら入れる
  }
  async function onClick(e) {
    if (e.target === $('raModal')) { close(); return; }
    const b = e.target.closest && e.target.closest('[data-ra]'); if (!b || b.disabled) return;
    const a = b.getAttribute('data-ra');
    if (a === 'close') close();
    else if (a === 'mlang') { st.missLang = b.getAttribute('data-lang') === 'en' ? 'en' : 'ja'; document.querySelectorAll('#raMiss .ra-miss-tab').forEach(x => x.setAttribute('aria-selected', String(x === b))); missRefresh(); }
    else if (a === 'mcopy') missCopy();
    else if (a === 'back') { st.step = 'paste'; render(); renderStatus(); }
    else if (a === 'rule') {
      const text = val('raText'); if (!text) { toast('⚠️ 依頼の文を貼り付けてください', 'warn'); return; }
      st.text = text; st.result = ruleParse(text); st.by = 'rule'; st.usage = null; st.miss = null; st.step = 'review'; render();
    } else if (a === 'ai') readAi(b);
    else if (a === 'apply') { const n = apply(st.items); if (n) { close(); done(n, st.reqAdded || 0); } }
  }
  async function readAi(btn) {
    const text = val('raText'); if (!text) { toast('⚠️ 依頼の文を貼り付けてください', 'warn'); return; }
    st.text = text;
    if (typeof window.aiOcrPost !== 'function') { toast('⚠️ AI 読み取りの部品が読み込まれていません', 'warn'); return; }
    const s = typeof window.aiOcrStatus === 'function' ? await window.aiOcrStatus(false) : null;
    if (!s || !s.ready) { toast('🤖 ' + ((typeof window.aiOcrStatusText === 'function' && window.aiOcrStatusText(s)) || 'AI 読み取りはまだ使えません（準備中）'), 'warn', 7000); return; }
    const masked = mask(text).slice(0, 20000);
    const box = document.createElement('div');
    box.className = 'ei-ai-preview';
    box.innerHTML = '<div class="ei-ai-pv-h">送る文（社名・人名・連絡先は伏せてあります）</div><pre></pre>' +
      '<label class="ei-ai-ok"><input type="checkbox" class="ei-ai-ck"> 社内の決まり・お客様との約束で、この依頼の内容を送ってよいことを確認した</label>';
    box.querySelector('pre').textContent = masked;
    if (typeof window.aiUsageLoad === 'function') {
      const sum = await window.aiUsageLoad(false);
      const h = typeof window.aiUsageHtml === 'function' ? window.aiUsageHtml(sum) : '';
      if (h) box.insertAdjacentHTML('beforeend', '<div class="ei-ai-cost">' + h + '</div>');
    }
    box.insertAdjacentHTML('beforeend', '<p class="ai-safe-note">AI の読み取りはまちがえることがあります。欄に入れる前に、港・貿易条件・貨物を元の依頼と見比べてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></p>');   // ⚠ AI を使うときの注意
    const go = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: '依頼の文を AI で読みますか？', lines: ['次の文を外部の AI（Claude）に送ります。伏せ忘れがあれば「やめる」を押し、貼り付けた文を直してください。'], content: box, okLabel: 'AI で読む（外部に送る）' })
      : confirm('外部の AI に送りますか？');
    if (!go) return;
    if (!box.querySelector('.ei-ai-ck').checked) { toast('送る前の確認にチェックを入れてください（送っていません）', 'warn'); return; }
    btn.disabled = true; const old = btn.textContent; btn.textContent = '🤖 読み取っています…';
    let r = null;
    try { r = await window.aiOcrPost({ action: 'readRoute', text: masked, today: jstToday() }); } finally { btn.disabled = false; btn.textContent = old; }
    if (r && r.usage && typeof window.aiUsageDirty === 'function') window.aiUsageDirty();
    const costTxt = (r && r.usage && typeof window.aiUsageText === 'function') ? '　' + window.aiUsageText(r.usage) : '';
    if (!r || !r.ok || !r.route) {
      const old = r && r.error === 'bad_action';
      toast('⚠️ ' + (old ? 'サーバー側の AI の部品が古いため、ルートを読めません（管理者が ai-ocr を入れ直す必要があります）' : ((r && r.message) || 'AI で読み取れませんでした')) + costTxt, 'warn', 8000);
      return;
    }
    st.result = Object.assign(emptyResult(), r.route); st.by = 'ai'; st.usage = r.usage || null; st.miss = null; st.step = 'review';
    render();
  }

  // ---------- 欄に入れる ----------
  function fire(el) { if (!el) return; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
  function setVal(id, v) { const el = $(id); if (!el) return false; if (el.value === v) return false; el.value = v; fire(el); return true; }
  function ensureZone(n) {
    const ts = typeof window.getTransportState === 'function' ? window.getTransportState() : {};
    const on = n === 1 ? ts.zone1On : ts.zone3On;
    if (!on && typeof window.toggleZone === 'function') window.toggleZone(n);
  }
  function setPlaces(z, list) {
    list = (list || []).filter(p => String(p.place || '').trim() || String(p.country || '').trim());
    if (!list.length) return;
    ensureZone(z);
    setVal('z' + z + 'Place', String(list[0].place || '').trim());
    setVal('z' + z + 'Country', String(list[0].country || '').trim());
    const more = $('z' + z + 'PlacesMore');
    if (more) { more.value = list.length > 1 ? JSON.stringify(list.slice(1, 10).map(p => ({ p: String(p.place || '').trim(), c: String(p.country || '').trim() }))) : ''; fire(more); }
  }
  function apply(list) {
    if (typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode()) { toast('👁 閲覧中です。「編集を始める」を押してから入れてください', 'warn', 5000); return 0; }
    const on = (list || []).filter(x => x.on);
    if (!on.length) return 0;
    const get = k => on.find(x => x.k === k);
    let n = 0;
    const x = {};
    on.forEach(it => { x[it.k] = it; });
    // ① 貿易条件 → 向き → モード（モードはコンテナより先）
    if (x.inco) {
      const sel = $('cond-incoterms');
      if (sel) { const o = Array.from(sel.options).find(op => (op.value || op.text).indexOf(x.inco.v) === 0); if (o) { sel.value = o.value || o.text; fire(sel); n++; } }
    }
    if (x.dir && DIRS[x.dir.v] && typeof window.setDirection === 'function') { window.setDirection(x.dir.v); n++; }
    if (x.mode && MODES[x.mode.v] && typeof window.setTransport === 'function') { window.setTransport(x.mode.v); n++; }
    // ② コンテナ（いまの本数を置き換える）
    if (x.cont && typeof window.setContainerChip === 'function') {
      const want = {};
      x.cont.v.forEach(c => { const ct = CONT[c.type]; const k = parseInt(c.count, 10) || 0; if (ct && k > 0) want[ct] = (want[ct] || 0) + k; });
      (typeof window.getContainerEntries === 'function' ? window.getContainerEntries() : []).forEach(e => { if (!(e.type in want)) want[e.type] = 0; });
      Object.keys(want).forEach(t => window.setContainerChip(t, want[t]));
      if (typeof window._renderContainerEntries === 'function') try { window._renderContainerEntries(); } catch (_) {}   // 本数の欄にも出す
      if (typeof window._applyContainerView === 'function') try { window._applyContainerView(); } catch (_) {}
      n++;
    }
    // ③ ルート（航路が無ければ入力欄へ・あれば新しい航路として足す）
    const pol = x.pol && x.pol.v.trim(), pod = x.pod && x.pod.v.trim(), via = x.via && x.via.v.trim(), car = x.carrier && x.carrier.v.trim();
    if (pol || pod || via || car) {
      if (routes().length) {
        const cur = current();
        const res = typeof window.appendRouteEntries === 'function' ? window.appendRouteEntries([{ pol: pol || cur.pol || '', pod: pod || cur.pod || '', via: via || '', carrier: car || '' }]) : { added: 0 };
        if (res && res.added) { n += [pol, pod, via, car].filter(Boolean).length; if (typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty(); }
        else toast('ℹ️ 同じ航路がすでにあるため、航路は足していません', 'info', 4000);
      } else {
        if (pol) { if (x.pol.cc) setVal('z2PolCountry', x.pol.cc); setVal('z2Pol', pol); n++; }
        if (via) { if (typeof window.rfOpenVia === 'function') window.rfOpenVia(); setVal('z2Via', via); n++; }
        if (pod) { if (x.pod.cc) setVal('z2PodCountry', x.pod.cc); setVal('z2Pod', pod); n++; }
        if (car) { if (typeof window.rfOpenCarrier === 'function') window.rfOpenCarrier(); setVal('z2Carrier', car); n++; }
      }
    }
    // ④ 集荷地・配送先
    if (x.pickups) { setPlaces(1, x.pickups.v); n++; }
    if (x.deliveries) { setPlaces(3, x.deliveries.v); n++; }
    // ⑤ 貨物
    if (x.cargo) { setVal('cond-cargo', x.cargo.v.trim()); n++; }
    if (x.hs) { setVal('cond-hs', x.hs.v.trim()); n++; }
    if (x.hazmat && HAZ[x.hazmat.v]) {
      const sel = $('cond-hazmat');
      if (sel) { sel.value = HAZ[x.hazmat.v]; fire(sel); if (typeof window.syncHazmatPanel === 'function') try { window.syncHazmatPanel(); } catch (_) {} n++; }
    }
    if (x.pack && typeof window.addPackingRowsBulk === 'function') {
      const rows = x.pack.v.map(p => ({ pkg: String(p.pkg || '').trim(), qty: parseFloat(p.qty) || 1, l: p.l || '', w: p.w || '', h: p.h || '', kg: p.kgEach || '' })).filter(p => p.pkg || p.l || p.kg);
      if (rows.length) { window.addPackingRowsBulk(rows); n++; }
    }
    // ⑥ 社内メモ
    if (x.memo && String(x.memo.v).trim()) {
      const m = $('qf-memo');
      if (m) { const add = '【依頼の文から】\n' + String(x.memo.v).trim(); m.value = m.value.trim() ? m.value.replace(/\s+$/, '') + '\n' + add : add; fire(m); if (typeof window.qmfSync === 'function') try { window.qmfSync(); } catch (_) {} n++; }
    }
    // ⑦ 依頼されていること（① 基本の一覧へ・同じ文は重ねない）
    st.reqAdded = 0;
    const reqs = on.filter(it => it.g === 'req').map(it => ({ text: String(it.v.t || '').trim(), kind: it.v.k, due: it.v.due })).filter(q => q.text);
    if (reqs.length && typeof window.crqAdd === 'function') { const k = window.crqAdd(reqs, { src: st.by === 'ai' ? 'ai' : 'rule' }) || 0; st.reqAdded = k; n += k; }
    // 画面の連動（要約・流れ・案内）
    ['cfSync', 'rfSync', 'zpSync', 'cgSync', 'htSync', 'icdRefresh', 'renderQuoteCargoInfo', 'updateSectionSummaries'].forEach(f => { if (typeof window[f] === 'function') try { window[f](); } catch (_) {} });
    if (n && typeof window.cloudMarkDirty === 'function') window.cloudMarkDirty();
    return n;
  }
  function done(n, reqN) {
    toast('🤖 ' + n + ' 項目を入れました' + (reqN ? '（依頼されていること ' + reqN + ' 件は ① 基本の一覧へ）' : '') + '。中身を確かめてから保存してください', 'success', 6000);
    const only = reqN && reqN === n;
    const s2 = document.querySelector('#e2Steps [data-e2s="' + (only ? 1 : 2) + '"]');
    if (only) { if (s2) s2.click(); else { const b = $('crqBlock'); if (b) b.scrollIntoView({ block: 'center', behavior: 'smooth' }); } return; }
    if (s2) s2.click(); else if (typeof window.openQuoteSectionFromDigest === 'function') window.openQuoteSectionFromDigest('section-cond');
  }

  // ---------- 入口 ----------
  function mountBar() {
    const body = $('condBody'); if (!body || $('raBar')) return;
    const bar = document.createElement('div');
    bar.id = 'raBar'; bar.className = 'ra-bar';
    bar.innerHTML = '<button type="button" class="ra-bar-btn" onclick="routeAiOpen()">🤖 依頼の文からルート・貨物を入れる</button><span class="ra-bar-sub">メールを貼るだけで、港・集荷地・コンテナなどを読み取ります（確かめてから入ります）</span>';
    body.insertBefore(bar, body.firstChild);
  }
  function mountMenu() {
    const m = $('tbMenuMore'); if (!m || $('raMenuItem')) return;
    const ref = m.querySelector('[onclick^="openImportChooser"]');
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'tb-menu-item tb-mi-simple'; b.id = 'raMenuItem';
    b.setAttribute('onclick', 'routeAiOpen(); closeTbMenus()');
    b.innerHTML = '<span class="tb-mi-icon">🤖</span><span class="tb-mi-body"><span class="tb-mi-title">依頼の文からルート・貨物を入れる</span><span class="tb-mi-sub">お客様のメールから港・集荷地・コンテナなどを読み取る</span></span>';
    if (ref && ref.parentNode) ref.parentNode.insertBefore(b, ref.nextSibling); else m.appendChild(b);
  }
  function init() { mountBar(); mountMenu(); }
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const m = $('raModal'); if (!m || m.hidden) return;
    if (document.querySelector('.confirm-overlay:not([hidden]), .ui-confirm-overlay')) return;   // 確認の画面が出ているときは譲る
    close();
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.routeAiOpen = open;
  window.routeAiClose = close;
  window.routeAiRuleParse = ruleParse;
  window.routeAiMask = mask;
  window.routeAiMissing = function (result, text, by) { return missingInfo(Object.assign(emptyResult(), result || {}), current(), text, by); };   // 試験用：足りない情報の一覧
  window.routeAiMissDraft = missDraft;
  window.routeAiApply = function (result, opts) {   // 試験・ほかの入口用：結果をそのまま（全項目チェックして）入れる
    opts = opts || {};
    let its = items(Object.assign(emptyResult(), result || {}), current());
    // opts.only＝入れてよい項目のキー（'req' は依頼されていること全部）。opts.out＝入れた項目の名前を足す配列（📨 メールから自動で入れる＝mail-quote-fill.js）
    if (Array.isArray(opts.only)) { const only = new Set(opts.only); its = its.filter(x => only.has(x.g === 'req' ? 'req' : x.k)); }
    its.forEach(x => { if (!(opts.keepCurrent && x.cur)) x.on = !x.same; });
    if (Array.isArray(opts.out)) its.filter(x => x.on).forEach(x => opts.out.push(x.g === 'req' ? '依頼されていること' : x.label));
    if (opts.quiet) { const keep = st.by; st.by = opts.by || 'ai'; try { return apply(its); } finally { st.by = keep; } }
    return apply(its);
  };
})();
