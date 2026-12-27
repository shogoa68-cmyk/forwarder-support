/* 🔍 書類の食い違いチェック（2026-12・ユーザーの依頼「案件に届いた書類にチェックボタンをつけて品名の相違などを発見する」）
 *   案件チャットの［📎 書類］で、札を付けた書類（インボイス・パッキングリスト・SI・B/L・A/N・ブッキング確認書など）に
 *   チェックを入れて［🔍 食い違いを調べる］→ 品名・個数・重量・容積・コンテナ番号などを項目 × 書類の表で見比べる。
 *   ・AI がするのは「書類を決まった欄に読む」ことだけ（ai-ocr の docCheck・op:'read'）。1 回読んだ書類は ops_doc_fields に覚える
 *   ・比べるのはこのファイルのプログラム（毎回同じ結果）。品名の言いかえだけ安い AI に「同じ意味？」と聞く（op:'same'・Haiku）
 *   ・機密（2026-12 ユーザー「AI を使用する場合は機密情報に気をつけて」）：
 *       文字のある PDF・Excel → このパソコンの中で社名・住所・電話・メール・金額を〈会社①〉のような札に置きかえてから送り、
 *         返ってきた答えの札を元に戻してから保存する（AI は本当の名前を見ない）
 *       画像・スキャン（ラスター）→ 文字が読めないので、ai-ocr.js の画面で黒く塗ってから送る（同じ書式は塗った場所を覚える）
 *       金額は読まない（AI の答えの形に金額の欄が無い・文では伏せる）
 *   ・判断の記録：［問題なし］［相手に確認する］を ops_doc_checks に残す（だれが・いつ）
 *   表（SQL）：docs/sql/doc-check.sql（無いときはボタンを出さない）
 *   窓口：window.DocCheck = { barHtml, ckHtml, grpBtnHtml, run, openLast, compare, maskText, unmask, normParty, … }
 *   試験：scripts/design-tests/doc-check-test.js
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'success', ms || 3500); };
  const isMissing = e => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /(does not exist|Could not find the table)/i.test(e.message || ''));
  const canWrite = () => window._myRole !== 'viewer';
  const nameOf = e => (e && typeof window.cloudNameFor === 'function') ? (window.cloudNameFor(e) || e) : (e || '');
  const dShort = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const p = x => String(x).padStart(2, '0'); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
  const BUCKET = 'ops-mail';
  const MAX_PAGES = 4, MAX_TEXT = 18000, MAX_DOCS = 8;
  // 書類の並び（左から）。インボイス → パッキングリスト → SI → ブッキング → B/L → A/N …
  const ORDER = ['インボイス', 'パッキングリスト', 'S/I', 'ブッキング', 'D/R', 'B/L', 'A/N', '原産地証明', '許可書'];
  const SERVER_KINDS = ['インボイス', 'パッキングリスト', 'S/I', 'B/L', 'A/N', 'ブッキング', 'D/R', '原産地証明', '許可書', 'その他'];
  const NOT_DOC = ['写真', '見積', '請求書', '保険'];   // 比べる相手にならない札（選べないようにはしない・説明だけ）

  // ================================================================
  // ① 比べる（プログラムだけ・AI を使わない）
  // ================================================================
  const nfkc = v => { let x = String(v == null ? '' : v); try { x = x.normalize('NFKC'); } catch (e) { /* 古いブラウザ */ } return x; };
  const normText = v => nfkc(v).toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const normId = v => nfkc(v).toUpperCase().replace(/[^A-Z0-9]/g, '');
  // 会社名の書き方の違い（CO., LTD.／LIMITED／株式会社 など）をそろえる
  function normCo(v) {
    let t = ' ' + normText(v) + ' ';
    t = t.replace(/ COMPANY /g, ' CO ').replace(/ LIMITED /g, ' LTD ').replace(/ CORPORATION /g, ' CORP ').replace(/ INCORPORATED /g, ' INC ')
      .replace(/ PRIVATE /g, ' PTE ').replace(/ CO LTD /g, ' ').replace(/ (LTD|INC|CORP|LLC|PTE|GMBH|SA|BV|AG|PLC|CO) /g, ' ')
      .replace(/株式会社|有限会社|合同会社|\(株\)|㈱|\(有\)|㈲/g, ' ');
    return t.replace(/\s+/g, ' ').trim();
  }
  const firstLine = v => nfkc(v).split('\n').map(x => x.trim()).filter(Boolean)[0] || '';
  function normParty(v) { return { name: normCo(firstLine(v)), full: normText(v).replace(/ (CO|LTD|LIMITED|INC|CORP|CORPORATION|COMPANY) /g, ' ') }; }
  const PKG = [[/^(CTNS?|CARTONS?|C\/T|CT)$/, 'CTN'], [/^(PLTS?|PALLETS?|PLT|P\/T)$/, 'PLT'], [/^(PKGS?|PACKAGES?|PK)$/, 'PKG'], [/^(CS|CASES?|C\/S)$/, 'CASE'], [/^(UNITS?|UNT)$/, 'UNIT'],
    [/^(BDLS?|BUNDLES?)$/, 'BDL'], [/^(DRUMS?|DRS?)$/, 'DRUM'], [/^(BAGS?|BGS?)$/, 'BAG'], [/^(PCS?|PIECES?|PC)$/, 'PCS'], [/^(CRATES?|CRT)$/, 'CRATE'], [/^(ROLLS?|RLS?)$/, 'ROLL'], [/^(SETS?)$/, 'SET'], [/^(BOX|BOXES|BX)$/, 'BOX'], [/^(SKIDS?)$/, 'SKID']];
  function normPkg(v) { const t = nfkc(v).toUpperCase().replace(/[\s.]/g, ''); if (!t) return ''; for (const [re, k] of PKG) if (re.test(t)) return k; return t; }
  const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(/[,\s]/g, '')); return isFinite(n) ? n : null; };
  const toKg = (v, u) => { const n = num(v); if (n == null) return null; return u === 'LB' ? n * 0.45359237 : u === 'MT' ? n * 1000 : n; };
  const toM3 = (v, u) => { const n = num(v); if (n == null) return null; return u === 'CFT' ? n * 0.0283168 : n; };
  const fmtN = (n, d) => n == null ? '' : (Math.round(n * Math.pow(10, d)) / Math.pow(10, d)).toLocaleString('en-US', { maximumFractionDigits: d });
  const sumOf = (list, k) => { let s = 0, any = false; list.forEach(g => { const n = num(g[k]); if (n != null) { s += n; any = true; } }); return any ? s : null; };

  const ROWS = [
    { k: 'invoiceNo', l: 'インボイス番号', t: 'id' },
    { k: 'bookingNo', l: 'ブッキング番号', t: 'id' },
    { k: 'blNo', l: 'B/L 番号', t: 'id' },
    { k: 'shipper', l: '荷送人', t: 'party' },
    { k: 'consignee', l: '荷受人', t: 'party' },
    { k: 'notify', l: '通知先', t: 'party' },
    { k: 'goods', l: '品名', t: 'goods' },
    { k: 'hs', l: 'HS コード', t: 'hs' },
    { k: 'pkgs', l: '個数・荷姿', t: 'pkgs' },
    { k: 'gross', l: '総重量', t: 'kg' },
    { k: 'net', l: '正味重量', t: 'kg' },
    { k: 'cbm', l: '容積', t: 'm3' },
    { k: 'containers', l: 'コンテナ番号', t: 'ctn' },
    { k: 'seals', l: 'シール番号', t: 'seal' },
    { k: 'vessel', l: '本船', t: 'text' },
    { k: 'voyage', l: '航海番号', t: 'id' },
    { k: 'pol', l: '積む港', t: 'place' },
    { k: 'pod', l: '揚げる港', t: 'place' },
    { k: 'placeOfReceipt', l: '荷受地', t: 'place' },
    { k: 'placeOfDelivery', l: '荷渡地', t: 'place' },
    { k: 'incoterms', l: '貿易条件', t: 'text' },
    { k: 'origin', l: '原産国', t: 'text' },
    { k: 'marks', l: '荷印（マーク）', t: 'text' },
  ];
  // 書類の番号（docNo）を、書類の種類に合う欄へ
  function prep(label, f) {
    const x = Object.assign({}, f || {});
    x.goods = Array.isArray(x.goods) ? x.goods : []; x.containers = Array.isArray(x.containers) ? x.containers : []; x.total = x.total || {};
    if (x.docNo) {
      if (label === 'B/L' && !x.blNo) x.blNo = x.docNo;
      else if ((label === 'インボイス' || label === 'パッキングリスト') && !x.invoiceNo) x.invoiceNo = x.docNo;
      else if (label === 'ブッキング' && !x.bookingNo) x.bookingNo = x.docNo;
    }
    return x;
  }
  // 1 つの書類の 1 項目：{show（見せる文）, key（比べる値）} か null（書いていない）
  function valueOf(f, r) {
    const t = r.t, tot = f.total || {}, goods = f.goods || [];
    if (t === 'id') { const v = String(f[r.k] || '').trim(); return v ? { show: v, key: normId(v) } : null; }
    if (t === 'text' || t === 'place') { const v = String(f[r.k] || '').trim(); return v ? { show: v, key: normText(v) } : null; }
    if (t === 'party') { const v = String(f[r.k] || '').trim(); return v ? { show: v, key: normParty(v) } : null; }
    if (t === 'goods') { const ds = goods.map(g => String(g.description || '').trim()).filter(Boolean); return ds.length ? { show: ds.join('\n'), key: ds.map(normText).sort(), list: ds } : null; }
    if (t === 'hs') { const hs = Array.from(new Set(goods.map(g => String(g.hs || '').replace(/\D/g, '').slice(0, 6)).filter(h => h.length >= 4))); return hs.length ? { show: hs.join(' / '), key: hs.slice().sort() } : null; }
    if (t === 'pkgs') {
      const n = num(tot.packages) != null ? num(tot.packages) : sumOf(goods, 'packages');
      const u = normPkg(tot.packageType || (goods.find(g => g.packageType) || {}).packageType || '');
      return n != null ? { show: fmtN(n, 3) + (u ? ' ' + (tot.packageType || (goods.find(g => g.packageType) || {}).packageType) : ''), key: { n, u } } : null;
    }
    if (t === 'kg') {
      const k = r.k === 'gross' ? 'gross' : 'net';
      let n = toKg(tot[k], tot.weightUnit), raw = tot[k], u = tot.weightUnit;
      if (n == null) { let s = 0, any = false; goods.forEach(g => { const v = toKg(g[k], g.weightUnit); if (v != null) { s += v; any = true; } }); if (any) { n = s; raw = ''; u = ''; } }
      return n != null ? { show: (raw && u && u !== 'KG' ? raw + ' ' + u + '（' + fmtN(n, 2) + ' kg）' : fmtN(n, 3) + ' kg'), key: n } : null;
    }
    if (t === 'm3') {
      let n = toM3(tot.cbm, tot.cbmUnit), raw = tot.cbm, u = tot.cbmUnit;
      if (n == null) { let s = 0, any = false; goods.forEach(g => { const v = toM3(g.cbm, g.cbmUnit); if (v != null) { s += v; any = true; } }); if (any) { n = s; raw = ''; u = ''; } }
      return n != null ? { show: (raw && u === 'CFT' ? raw + ' CFT（' + fmtN(n, 3) + ' m³）' : fmtN(n, 3) + ' m³'), key: n } : null;
    }
    if (t === 'ctn') { const cs = Array.from(new Set((f.containers || []).map(c => normId(c.no)).filter(Boolean))); return cs.length ? { show: cs.join('\n'), key: cs.slice().sort() } : null; }
    if (t === 'seal') {
      const m = {}; (f.containers || []).forEach(c => { const s = normId(c.seal); if (s) m[normId(c.no) || ('#' + Object.keys(m).length)] = s; });
      const ks = Object.keys(m); return ks.length ? { show: ks.map(k => (k[0] === '#' ? '' : k + '：') + m[k]).join('\n'), key: m } : null;
    }
    return null;
  }
  const setEq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  // base と比べた cell の状態：'ok'（合っている）／'minor'（書き方・端数の違い）／'diff'（食い違い）／'ask'（AI に同じ意味か聞く）
  function cmp(t, a, b, same) {
    if (t === 'id') return a.key === b.key ? 'ok' : 'diff';
    if (t === 'text' || t === 'place') {
      if (a.key === b.key) return 'ok';
      const ca = a.key.replace(/ /g, ''), cb = b.key.replace(/ /g, '');
      if (ca === cb) return 'minor';
      const wa = a.key.split(' '), wb = b.key.split(' ');
      if (t === 'place' && (wa.every(w => wb.includes(w)) || wb.every(w => wa.includes(w)))) return 'minor';   // TOKYO と TOKYO, JAPAN
      return t === 'text' && wa.length > 3 && (wa.every(w => wb.includes(w)) || wb.every(w => wa.includes(w))) ? 'minor' : 'diff';
    }
    if (t === 'party') {
      if (a.key.full === b.key.full) return 'ok';
      if (a.key.name && a.key.name === b.key.name) return 'minor';   // 会社名は同じ・住所の書き方が違う
      if (a.key.name.replace(/ /g, '') === b.key.name.replace(/ /g, '')) return 'minor';
      return 'diff';
    }
    if (t === 'goods') {
      if (setEq(a.key, b.key)) return 'ok';
      if (setEq(a.key.map(x => x.replace(/ /g, '')), b.key.map(x => x.replace(/ /g, '')))) return 'minor';
      const v = same && same[sameKey(a.show, b.show)];
      if (!v) return 'ask';
      return v.verdict === 'same' ? 'minor' : 'diff';
    }
    if (t === 'hs') {
      if (setEq(a.key, b.key)) return 'ok';
      const a6 = a.key.map(h => h.slice(0, 6)), b6 = b.key.map(h => h.slice(0, 6));
      return a6.every(h => b6.some(x => x.indexOf(h) === 0 || h.indexOf(x) === 0)) && b6.every(h => a6.some(x => x.indexOf(h) === 0 || h.indexOf(x) === 0)) ? 'minor' : 'diff';
    }
    if (t === 'pkgs') { if (Math.abs(a.key.n - b.key.n) > 1e-9) return 'diff'; return !a.key.u || !b.key.u || a.key.u === b.key.u ? 'ok' : 'minor'; }
    if (t === 'kg') { const d = Math.abs(a.key - b.key), m = Math.max(a.key, b.key); return d <= 0.05 ? 'ok' : d <= Math.max(0.5, m * 0.005) ? 'minor' : 'diff'; }
    if (t === 'm3') { const d = Math.abs(a.key - b.key), m = Math.max(a.key, b.key); return d <= 0.0005 ? 'ok' : d <= Math.max(0.005, m * 0.01) ? 'minor' : 'diff'; }
    if (t === 'ctn') return setEq(a.key, b.key) ? 'ok' : 'diff';
    if (t === 'seal') {
      const ka = Object.keys(a.key), kb = Object.keys(b.key);
      const common = ka.filter(k => k[0] !== '#' && kb.includes(k));
      if (common.length) return common.every(k => a.key[k] === b.key[k]) ? 'ok' : 'diff';
      return setEq(Object.values(a.key).sort(), Object.values(b.key).sort()) ? 'ok' : 'diff';
    }
    return 'ok';
  }
  const RANK = { ok: 0, minor: 1, ask: 2, diff: 3 };
  function sameKey(a, b) { const x = normText(a), y = normText(b); return x < y ? x + '‖' + y : y + '‖' + x; }
  // docs：[{id, label, title, fields}] → {rows:[{k, l, status, base, cells:[{st, v}]}], ask:[{a,b}], counts}
  function compare(docs, same) {
    const ds = docs.map(d => Object.assign({}, d, { f: prep(d.label, d.fields) }));
    const rows = [], ask = [], seen = new Set();
    ROWS.forEach(r => {
      const vals = ds.map(d => valueOf(d.f, r));
      const filled = vals.map((v, i) => v ? i : -1).filter(i => i >= 0);
      if (!filled.length) return;
      const base = filled[0];
      const cells = vals.map((v, i) => {
        if (!v) return { st: 'none', v: null };
        if (i === base) return { st: 'base', v };
        const st = cmp(r.t, vals[base], v, same);
        if (st === 'ask') { const k = sameKey(vals[base].show, v.show); if (!seen.has(k)) { seen.add(k); ask.push({ a: vals[base].show.slice(0, 300), b: v.show.slice(0, 300) }); } }
        return { st, v };
      });
      let status = filled.length < 2 ? 'one' : 'ok';
      if (status !== 'one') cells.forEach(c => { if (RANK[c.st] != null && RANK[c.st] > RANK[status]) status = c.st; });
      rows.push({ k: r.k, l: r.l, t: r.t, status, base, cells });
    });
    const counts = { diff: rows.filter(r => r.status === 'diff').length, minor: rows.filter(r => r.status === 'minor').length, ask: rows.filter(r => r.status === 'ask').length, ok: rows.filter(r => r.status === 'ok').length, one: rows.filter(r => r.status === 'one').length };
    return { rows, ask, counts };
  }
  // 違う文字に印（LCS・短い文だけ）。a＝基準・b＝比べる相手。b の側で、a に無い文字を <mark>
  function diffHtml(a, b) {
    a = String(a || ''); b = String(b || '');
    if (!a || !b || a.length * b.length > 90000) return esc(b);
    const A = Array.from(a.toUpperCase()), B = Array.from(b.toUpperCase()), Bs = Array.from(b);
    const n = A.length, m = B.length, L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const keep = new Array(m).fill(false);
    let i = 0, j = 0;
    while (i < n && j < m) { if (A[i] === B[j]) { keep[j] = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
    let h = '', open = false;
    Bs.forEach((ch, k) => {
      const mk = !keep[k] && !/\s/.test(ch);
      if (mk && !open) { h += '<mark>'; open = true; } else if (!mk && open) { h += '</mark>'; open = false; }
      h += esc(ch);
    });
    return h + (open ? '</mark>' : '');
  }

  // ================================================================
  // ② 伏せる（このパソコンの中だけ）：社名・人名・住所・連絡先・金額を〈札〉に置きかえ、答えを元に戻す
  // ================================================================
  const PARTY_H = /^\s*(SHIPPER|EXPORTER|CONSIGNOR|SELLER|CONSIGNEE|BUYER|IMPORTER|NOTIFY(?:\s+PARTY)?|ALSO\s+NOTIFY|MESSRS\.?|SOLD\s+TO|SHIP\s+TO|BILL\s+TO|DELIVER(?:Y)?\s+(?:TO|AGENT)|FORWARDING\s+AGENT|荷送人|荷受人|通知先|輸出者|輸入者|買主|売主|荷主)\b\s*(?:\([^)]*\))?\s*[:：]?\s*/i;
  const FIELD_H = /(B\/L|BOOKING|VESSEL|VOYAGE|PORT\s+OF|PLACE\s+OF|INVOICE\s+NO|DATE|NO\.|NUMBER|MARKS|DESCRIPTION|CONTAINER|SEAL|GROSS|WEIGHT|MEASUREMENT|FREIGHT|TERMS|ORIGIN|PAYMENT|L\/C|REF)/i;
  const FIELD_CELL = /^(B\/L|BOOKING|VESSEL|VOYAGE|PORT\s+OF|PLACE\s+OF|INVOICE|DATE|MARKS|DESCRIPTION|CONTAINER|SEAL|GROSS|WEIGHT|MEASUREMENT|FREIGHT|TERMS|ORIGIN|PAYMENT|L\/C|REF)\b/i;   // 横のマスが別の欄の見出しか
  const CO_RE = [/\S*(?:株式会社|有限会社|合同会社|合資会社|㈱|㈲|\(株\)|\(有\))\S*/g,
    // 英語の社名は大文字・小文字を問わない（B/L・インボイスはほとんど大文字＝以前は「ABC TRADING CO., LTD.」を伏せられなかった・2026-12 意地悪チェック）
    /\b[A-Za-z][\w&.,'-]*(?:\s+[A-Za-z][\w&.,'-]*){0,5}\s+(?:Co\.?,?\s*Ltd\.?|Ltd\.?|Inc\.?|Corp\.?|Corporation|Company|Co\.(?=\s|,|$)|LLC|GmbH|Pte\.?(?:\s*Ltd\.?)?|Pvt\.?\s*Ltd\.?|Sdn\.?\s*Bhd\.?|K\.K\.?|Limited|S\.A\.?|B\.V\.?|PLC|JSC)(?![A-Za-z])/gi];
  const MONEY_RE = /(?:USD|JPY|EUR|CNY|RMB|GBP|HKD|SGD|THB|KRW|TWD|AUD|CAD|US\$|\$|¥|￥|€|£)\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:USD|JPY|EUR|CNY|RMB|GBP|円|ドル|元)(?![A-Za-z])/g;
  const MONEY_LINE = /(AMOUNT|PRICE|VALUE|TOTAL\s+(?:INVOICE|VALUE)|(?:INVOICE|GRAND)\s+TOTAL|C\.?I\.?F\.?\s+VALUE|F\.?O\.?B\.?\s+VALUE|金額|単価|価格|合計金額)/i;
  // 金額の行・列で、単位の付いていない数字（個数・重量・容積は残す）
  const NUM_NOT_QTY = /(?<![\d.,])\d[\d,]*(?:\.\d+)?(?![\d.,])(?!\s*(?:KGS?|KG|M3|CBM|MT|LBS?|CFT|PCS|PIECES?|CTNS?|CARTONS?|PKGS?|PACKAGES?|CASES?|SETS?|UNITS?|PALLETS?|ケース|個|箱|台))/gi;
  const MONEY_COL = /^(?:UNIT\s*)?(?:AMOUNT|PRICE|VALUE|TOTAL(?:\s+AMOUNT)?|金額|単価|価格|合計)\b/i;
  const HONOR = /\b(Mr|Mrs|Ms|Miss|Dr)\.?\s+([A-Z][A-Za-z'-]*(?:\s+[A-Z][A-Za-z'-]*){0,2})/g;
  const isHonor = w => /^(Mr|Mrs|Ms|Miss|Dr)\.?$/i.test(w);
  // 名前の一覧（画面にある候補・アプリが知っている社名と人名）。短すぎる名前は普通の語を壊すので使わない
  function knownNames() {
    const co = new Set(), pp = new Set();
    const list = (id, set) => { const dl = $(id); if (dl && dl.children) Array.from(dl.children).forEach(o => o && o.value && set.add(String(o.value).trim())); };
    list('svSuggestions', co); list('custSuggestions', co);
    try { (typeof window.cloudKnownPeople === 'function' ? window.cloudKnownPeople() : []).forEach(n => { n = String(n || '').trim(); if (!n) return; pp.add(n); n.split(/[\s　]+/).forEach(t => pp.add(t)); }); } catch (e) { /* 無ければ無いまま */ }
    const ok = n => n && (/[^\x00-\x7F]/.test(n) ? n.length >= 2 : n.length >= 3);
    return { co: [...co].filter(ok), pp: [...pp].filter(ok) };
  }
  const reEsc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const nameRe = list => list.length ? new RegExp(list.slice().sort((a, b) => b.length - a.length).map(n => /^[\x00-\x7F]+$/.test(n) ? '(?<![A-Za-z0-9])' + reEsc(n) + '(?![A-Za-z0-9])' : reEsc(n)).join('|'), 'gi') : null;
  const CIRC = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  // text（行は \n・列の切れ目は \t）→ {text（伏せた文）, map（札 → 元の文字）, n（種類ごとの数）}
  function maskText(text, opts) {
    opts = opts || {};
    const kn = opts.names || knownNames();
    const map = {}, rev = {}, n = { 会社: 0, 住所: 0, 人名: 0, 連絡先: 0, 金額: 0 };
    const tok = (kind, orig) => {
      const o = String(orig).trim(); if (!o) return orig;
      const k = kind + '|' + o; if (rev[k]) return rev[k];
      n[kind] = (n[kind] || 0) + 1;
      const t = kind === '連絡先' || kind === '金額' ? '〈' + kind + '〉' : '〈' + kind + (CIRC[n[kind] - 1] || n[kind]) + '〉';
      if (kind !== '連絡先' && kind !== '金額') { rev[k] = t; map[t] = o; }
      return t;
    };
    const lines = nfkc(text).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let party = 0;   // 何者かの欄の中（あと何行）
    let moneyCols = null;   // 表の金額の列（見出しの行で決める・空の行で終わり）
    const rc = nameRe(kn.co || []), rp = nameRe(kn.pp || []);
    lines.forEach(line0 => {
      let segs = line0.split('\t');
      const hd = segs[0].match(PARTY_H);
      if (hd) {
        party = 5;
        const rest = segs[0].slice(hd[0].length).trim();
        if (rest) { segs[0] = segs[0].slice(0, hd[0].length) + tok('会社', rest); party = 4; }
        else {   // Excel の「Consignee｜社名｜住所…」のように横のマスに書いてある（以前は伏せていなかった）
          //   ただし「SHIPPER｜INVOICE NO. …」のように横が別の欄の見出しなら触らない（社名は次の行）
          const k = segs.findIndex((x, i) => i > 0 && x.trim());
          if (k > 0 && !FIELD_CELL.test(segs[k].trim())) { segs[k] = tok('会社', segs[k]); for (let i = k + 1; i < segs.length; i++) if (segs[i].trim() && !FIELD_CELL.test(segs[i].trim())) segs[i] = tok('住所', segs[i]); party = 4; }
        }
        out.push(segs.join('\t').replace(/\s+$/, '') + ''); return;
      }
      if (party > 0) {
        const first = segs[0].trim();
        if (!first) { party = 0; }
        else if (FIELD_H.test(first) && !/\b(CO|LTD|INC|CORP)\b/i.test(first)) { party = 0; }
        else {
          const isName = party >= 4 && !/\d{3,}/.test(first);
          segs[0] = segs[0].replace(first, tok(isName ? '会社' : '住所', first));
          party = isName ? 3 : party - 1;
          out.push(segs.join('\t')); return;
        }
      }
      let l = segs.join('\t');
      l = l.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, () => tok('連絡先', 'x')).replace(/https?:\/\/\S+|www\.[\w-]+\.\S+/gi, () => tok('連絡先', 'x'));
      l = l.replace(/((?:TEL|FAX|PHONE|MOBILE|電話|携帯)\s*(?:NO)?\s*[.:：]?\s*)([+\d()\-‐ ]{6,}\d)/gi, (m0, a) => a + tok('連絡先', 'x'));
      l = l.replace(/(?:\+\d{1,3}[- ]?)?\(?0\d{1,4}\)?[-‐ ]\d{1,4}[-‐ ]\d{3,4}(?!\d)/g, () => tok('連絡先', 'x'));
      l = l.replace(/〒\s*\d{3}\s*-?\s*\d{4}[^\t]*/g, m0 => tok('住所', m0));
      l = l.replace(/(?:北海道|東京都|大阪府|京都府|[一-龥]{2,3}県)[^\s\t,、]*?[市区町村郡][^\t,、]*/g, m0 => tok('住所', m0));
      // 都道府県から始まらない住所（大阪市北区梅田1-1-1）・ローマ字の日本の住所（1-2-3 MARUNOUCHI CHIYODA-KU）
      l = l.replace(/[一-龥]{1,5}[市郡][一-龥ぁ-んァ-ヶ]{0,8}?(?:区|町|村)?[一-龥ぁ-んァ-ヶ]*[0-9０-９][^\t,、\s]*/g, m0 => tok('住所', m0));
      l = l.replace(/\b\d{1,4}(?:-\d{1,4}){1,3}\s+[A-Za-z][A-Za-z ,-]*?-(?:KU|SHI|CHO|MACHI|GUN|KEN)\b[^\t]*/gi, m0 => tok('住所', m0));
      CO_RE.forEach(re => { l = l.replace(re, m0 => tok('会社', m0)); });
      if (rc) l = l.replace(rc, m0 => tok('会社', m0));
      if (rp) l = l.replace(rp, m0 => tok('人名', m0));
      // 敬称の付いた英語の名前（Mr. John Smith）・連絡先の欄（Contact／Attn／担当。区切りの「:」が無くても）
      l = l.replace(HONOR, (m0, a, b) => a + '. ' + tok('人名', b));
      l = l.replace(/(\S{1,20}?)\s*(様|殿|御中|さん)(?![一-龥ぁ-ん])/g, (m0, a, b) => /(仕様|同様|模様|多様|客様|皆様|皆さん|みなさん|客さん|奥さん)$/.test(a + b) || /〈/.test(a) ? m0 : tok('人名', a) + b);
      const who = (m0, a, b) => (/〈/.test(b) || isHonor(b.split(/\s/)[0])) ? m0 : a + tok('人名', b);
      l = l.replace(/((?:ATTN|ATTENTION|CONTACT(?:\s+PERSON)?|PIC|担当者?|ご担当)\s*[.:：]\s*)(\S+(?:\s\S+)?)/gi, who);
      l = l.replace(/((?:^|\t)\s*(?:ATTN|CONTACT|担当者?|ご担当)\s+)(\S+(?:\s\S+)?)/gi, who);
      // 金額：通貨の付いた数字・金額の行の数字・インボイスの小数（単位の付いた重量・容積は残す）
      l = l.replace(MONEY_RE, () => tok('金額', 'x'));
      // 表の見出しに「Amount」「Unit Price」などの列があれば、下の行のその列の数字を伏せる（以前は小数 2 桁のものだけ）
      const cells = l.split('\t');
      if (cells.length > 1 && cells.some(x => MONEY_COL.test(x.trim()))) { moneyCols = cells.map(x => MONEY_COL.test(x.trim())); out.push(l); return; }
      if (!l.trim()) moneyCols = null;
      else if (moneyCols && cells.length > 1) l = cells.map((x, i) => moneyCols[i] && /\d/.test(x) ? x.replace(NUM_NOT_QTY, () => tok('金額', 'x')) : x).join('\t');
      if (MONEY_LINE.test(l.replace(/〈[^〉]*〉/g, ''))) l = l.replace(NUM_NOT_QTY, m0 => /^\d{1,2}$/.test(m0) ? m0 : tok('金額', 'x'));
      else if (opts.invoice && !(moneyCols && cells.length > 1) && !/\b(?:HS|H\.S\.|HTS|TARIFF)\b|統計品目|税番/i.test(l)) l = l.replace(/(^|[\s\t])(\d[\d,]*\.\d{2,4})(?=[\s\t]|$)(?!\s*(?:KGS?|KG|M3|CBM|MT|LBS?|CFT))/gi, (m0, a) => a + tok('金額', 'x'));
      out.push(l);
    });
    return { text: out.join('\n'), map, n };
  }
  // 答えの中の〈札〉を元の文字に戻す（文字・配列・入れ子をすべて）
  function unmask(v, map) {
    const ks = Object.keys(map || {}); if (!ks.length) return v;
    const re = new RegExp(ks.map(reEsc).join('|'), 'g');
    const go = x => typeof x === 'string' ? x.replace(re, t => map[t]) : Array.isArray(x) ? x.map(go) : (x && typeof x === 'object') ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, go(y)])) : x;
    return go(v);
  }

  // ================================================================
  // ③ 書類を開いて文字を取り出す（PDF の文字・Excel）／文字が無ければ画像として黒塗りへ
  // ================================================================
  async function fileOf(d) {
    const c = client(); if (!c || !d.path) return null;
    try { const { data, error } = await c.storage.from(BUCKET).download(d.path); if (error || !data) return null; return new File([data], d.name || 'file', { type: data.type || d.ftype || '' }); } catch (e) { return null; }
  }
  const isPdf = f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
  const isXls = f => /\.(xlsx|xlsm|xls|csv)$/i.test(f.name) || /spreadsheet|excel|csv/i.test(f.type);
  const isImg = f => /^image\/(jpe?g|png|webp|gif|bmp)$/i.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name);
  async function pdfText(f) {
    if (typeof window.pdfjsLib === 'undefined') return null;
    const L = window.pdfjsLib;
    if (!L.GlobalWorkerOptions.workerSrc) L.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/' + L.version + '/pdf.worker.min.js';
    const pdf = await L.getDocument({ data: await f.arrayBuffer() }).promise;
    const pages = [];
    for (let p = 1; p <= Math.min(pdf.numPages, MAX_PAGES); p++) {
      const page = await pdf.getPage(p), tc = await page.getTextContent();
      const runs = (tc.items || []).filter(it => it && typeof it.str === 'string' && it.str.trim() && it.transform).map(it => ({ s: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0, h: Math.abs(it.transform[3]) || it.height || 8 }));
      runs.sort((a, b) => b.y - a.y || a.x - b.x);
      const lines = [];
      runs.forEach(r => { const l = lines[lines.length - 1]; if (l && Math.abs(l.y - r.y) < Math.min(l.h, r.h) * 0.5) { l.r.push(r); l.h = Math.max(l.h, r.h); } else lines.push({ y: r.y, h: r.h, r: [r] }); });
      pages.push(lines.map(l => { l.r.sort((a, b) => a.x - b.x); let s = ''; l.r.forEach((r, i) => { if (i) { const pv = l.r[i - 1], gap = r.x - (pv.x + pv.w); s += gap > Math.max(pv.h, r.h) * 1.5 ? '\t' : (gap > Math.min(pv.h, r.h) * 0.2 ? ' ' : ''); } s += r.s; }); return s; }).join('\n'));
    }
    const text = pages.join('\n\n');
    return { text, chars: text.replace(/\s/g, '').length, pages: pdf.numPages };
  }
  async function xlsText(f) {
    if (typeof window.XLSX === 'undefined') return null;
    const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array' });
    const t = wb.SheetNames.slice(0, 3).map(n => window.XLSX.utils.sheet_to_csv(wb.Sheets[n], { FS: '\t', blankrows: false }).split('\n').map(l => l.replace(/\t+$/, '')).filter(l => l.trim()).join('\n')).join('\n\n');
    return { text: t, chars: t.replace(/\s/g, '').length };
  }
  // 書類 1 つの読み方を決める：{mode:'text', text} ／ {mode:'image', file} ／ {mode:'no', why}
  async function prepare(d) {
    const f = await fileOf(d);
    if (!f) return { mode: 'no', why: 'ファイルを開けませんでした（保存期間が過ぎて消えたか、つながりません）' };
    try {
      if (isPdf(f)) {
        const r = await pdfText(f);
        if (r && r.chars >= 80) return { mode: 'text', text: r.text.slice(0, MAX_TEXT), more: r.pages > MAX_PAGES };
        return { mode: 'image', file: f };
      }
      if (isXls(f)) { const r = await xlsText(f); if (r && r.chars >= 20) return { mode: 'text', text: r.text.slice(0, MAX_TEXT) }; return { mode: 'no', why: 'Excel の中身を読めませんでした' }; }
      if (isImg(f)) return { mode: 'image', file: f };
    } catch (e) { return { mode: 'no', why: 'ファイルを開けませんでした' }; }
    return { mode: 'no', why: 'PDF・画像・Excel ではないため読めません' };
  }

  // ================================================================
  // ④ 表（SQL）：読んだ欄・見比べた記録
  // ================================================================
  const st = { fields: new Map(), checks: new Map(), missing: false, sel: new Set(), list: null, target: '', busy: false, cur: null };
  async function loadFields(ids) {
    const c = client(); if (!c || !ids.length) return;
    const need = ids.filter(id => !st.fields.has(id));
    if (!need.length) return;
    const { data, error } = await c.from('ops_doc_fields').select('doc_id,fields,how,model,read_by,read_at').in('doc_id', need);
    if (error) { if (isMissing(error)) st.missing = true; return; }
    (data || []).forEach(r => st.fields.set(r.doc_id, r));
  }
  async function saveFields(id, fields, how, model) {
    const c = client(); if (!c) return false;
    const row = { doc_id: id, fields, how, model: String(model || '').slice(0, 60) };
    const { data, error } = await c.from('ops_doc_fields').upsert(row, { onConflict: 'doc_id' }).select('doc_id,fields,how,model,read_by,read_at');
    if (error) { if (isMissing(error)) st.missing = true; return false; }
    st.fields.set(id, (data && data[0]) || Object.assign({ read_at: new Date().toISOString() }, row));
    return true;
  }
  async function loadChecks(target, force) {
    const c = client(); if (!c || !target) return [];
    if (!force && st.checks.has(target)) return st.checks.get(target);
    const { data, error } = await c.from('ops_doc_checks').select('id,target,doc_ids,summary,same,decisions,created_by,created_at,updated_at').eq('target', target).order('created_at', { ascending: false }).limit(20);
    if (error) { if (isMissing(error)) st.missing = true; return []; }
    st.missing = false;
    st.checks.set(target, data || []);
    return data || [];
  }
  async function saveCheck(target, ids, summary, same) {
    const c = client(); if (!c) return null;
    const { data, error } = await c.from('ops_doc_checks').insert({ target, doc_ids: ids, summary, same, decisions: {} }).select('id,target,doc_ids,summary,same,decisions,created_by,created_at,updated_at');
    if (error) return null;
    const row = (data && data[0]) || null;
    if (row) st.checks.set(target, [row].concat(st.checks.get(target) || []));
    return row;
  }
  async function saveDecisions(chk) {
    const c = client(); if (!c || !chk || !chk.id) return false;
    const { error } = await c.from('ops_doc_checks').update({ decisions: chk.decisions, summary: chk.summary }).eq('id', chk.id);
    return !error;
  }

  // ================================================================
  // ⑤ 書類タブ（ops-docs.js tabHtml）に出す部品
  // ================================================================
  function setCase(list, target) {
    if (st.target !== target) st.sel.clear();
    st.list = list; st.target = target || '';
    if (target && !st.checks.has(target)) loadChecks(target).then(() => { if (st.target === target) document.dispatchEvent(new CustomEvent('opsdocs')); }).catch(() => {});
  }
  const verTitle = (r, vv) => r.label + (r.ref ? ' ' + r.ref : '') + (vv && vv.n > 1 ? ' 第' + vv.v + '版' : '');
  function barHtml(rows) {
    if (st.missing || !rows || rows.length < 2) return '';
    const last = (st.checks.get(st.target) || [])[0];
    const n = rows.filter(r => st.sel.has(r.id)).length;
    let h = '<div class="dck-bar" data-dck-bar>' +
      '<div class="dck-bar-t">🔍 <b>書類の食い違いを調べる</b><small>比べたい書類にチェックを入れてください（2 つ以上）。品名・個数・重量・容積・コンテナ番号などを表で見比べます。</small></div>' +
      '<button type="button" class="opm-btn opm-btn-pri dck-go" data-odoc="dcgo"' + (n >= 2 ? '' : ' disabled') + '>🔍 食い違いを調べる' + (n ? '（' + n + ' 通）' : '') + '</button>';
    if (last) {
      const s = last.summary || {}, open = (s.diff || 0) - (s.okd || 0);
      h += '<div class="dck-last">前回 ' + esc(dShort(last.created_at)) + '・' + esc(nameOf(last.created_by)) + '：' +
        (s.diff ? '<span class="dck-pill is-diff">⚠ 食い違い ' + s.diff + '</span>' : '<span class="dck-pill is-ok">✓ 食い違いなし</span>') +
        (s.minor ? ' <span class="dck-pill is-minor">△ 書き方の違い ' + s.minor + '</span>' : '') +
        (s.diff && open <= 0 ? ' <span class="dck-pill is-done">確かめ済み</span>' : '') +
        ' <button type="button" class="opm-link" data-odoc="dclast">結果を見る ›</button></div>';
    }
    return h + '</div>';
  }
  function ckHtml(r) {
    if (st.missing) return '';
    return '<label class="dck-ck" title="食い違いを調べる書類に選ぶ"><input type="checkbox" class="dck-cb" data-dck-id="' + esc(r.id) + '"' + (st.sel.has(r.id) ? ' checked' : '') + '><span class="dck-ck-t">比べる</span></label>' +
      (st.fields.has(r.id) ? '<span class="dck-read" title="AI で読んだ内容を覚えています（もう一度 AI には送りません）">🔍 読み取り済み</span>' : '');
  }
  function grpBtnHtml(g) {
    if (st.missing || !g || g.length < 2) return '';
    const s = g.slice().sort((a, b) => String(a.mail_at || a.created_at).localeCompare(String(b.mail_at || b.created_at)));
    const a = s[s.length - 2], b = s[s.length - 1];
    return '<button type="button" class="opm-link dck-prev" data-odoc="dcprev" data-ids="' + esc(a.id + ',' + b.id) + '" title="いちばん新しい版と 1 つ前の版を見比べます">🔍 前の版と比べる</button>';
  }
  document.addEventListener('change', e => {
    const cb = e.target && e.target.classList && e.target.classList.contains('dck-cb') ? e.target : null; if (!cb) return;
    const id = cb.getAttribute('data-dck-id');
    if (cb.checked) { if (st.sel.size >= MAX_DOCS) { cb.checked = false; toast('一度に比べられるのは ' + MAX_DOCS + ' 通までです', 'info'); return; } st.sel.add(id); } else st.sel.delete(id);
    const bar = cb.closest('[data-odoc-scope]') && cb.closest('[data-odoc-scope]').querySelector('[data-dck-bar] .dck-go');
    if (bar) { const n = st.sel.size; bar.disabled = n < 2; bar.textContent = '🔍 食い違いを調べる' + (n ? '（' + n + ' 通）' : ''); }
  });
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-odoc="dcgo"],[data-odoc="dcprev"],[data-odoc="dclast"]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const a = b.getAttribute('data-odoc');
    if (a === 'dcgo') run(Array.from(st.sel));
    else if (a === 'dcprev') run(String(b.dataset.ids || '').split(',').filter(Boolean));
    else if (a === 'dclast') openLast();
  }, true);

  // ================================================================
  // ⑥ 調べる流れ
  // ================================================================
  function caseDocs() {
    const rows = window.OpsDocs && typeof window.OpsDocs.caseRows === 'function' ? window.OpsDocs.caseRows(st.list) : [];
    const V = window.OpsDocs && window.OpsDocs.versions ? window.OpsDocs.versions(rows).ver : new Map();
    return rows.map(r => Object.assign({}, r, { _vv: V.get(r.id) }));
  }
  const orderOf = l => { const i = ORDER.indexOf(l); return i < 0 ? 99 : i; };
  async function post(body) { return typeof window.aiOcrPost === 'function' ? window.aiOcrPost(body) : { ok: false, message: 'AI 読み取りの部品が読み込まれていません' }; }
  async function run(ids) {
    if (st.busy) return;
    ids = Array.from(new Set(ids || []));
    const all = caseDocs();
    const docs = ids.map(id => all.find(r => r.id === id)).filter(Boolean)
      .sort((a, b) => orderOf(a.label) - orderOf(b.label) || String(a.mail_at || a.created_at).localeCompare(String(b.mail_at || b.created_at)));
    if (docs.length < 2) { toast('比べる書類を 2 つ以上選んでください', 'info'); return; }
    st.busy = true;
    try {
      await loadFields(docs.map(d => d.id));
      if (st.missing) { toast('書類チェックの表がまだありません（管理者が docs/sql/doc-check.sql を実行すると使えます）', 'warn', 7000); return; }
      const need = docs.filter(d => !st.fields.has(d.id));
      if (need.length) {
        if (!canWrite()) { toast('見るだけの権限では、まだ読んでいない書類を AI で読めません', 'info'); return; }
        const okRead = await readAll(need);
        if (!okRead) return;
      }
      const ready = docs.filter(d => st.fields.has(d.id));
      if (ready.length < 2) { toast('読めた書類が 2 つ未満のため、比べられませんでした', 'warn'); return; }
      const view = ready.map(d => ({ id: d.id, label: d.label, title: verTitle(d, d._vv), name: d.name, path: d.path, gone: window.OpsDocs && window.OpsDocs.gone ? window.OpsDocs.gone(d._m, d._i) : false, fields: st.fields.get(d.id).fields, how: st.fields.get(d.id).how }));
      let same = {};
      let res = compare(view, same);
      if (res.ask.length) {
        toast('🤖 品名の言いかえを確かめています…', 'info', 2500);
        const pairs = res.ask.slice(0, 30).map(p => { const a = maskText(p.a), b = maskText(p.b); return { a: a.text, b: b.text, _a: p.a, _b: p.b }; });
        const r = await post({ action: 'docCheck', op: 'same', pairs: pairs.map(p => ({ a: p.a, b: p.b })) });
        if (r && r.usage && typeof window.aiUsageDirty === 'function') window.aiUsageDirty();
        if (r && r.ok) (r.items || []).forEach(it => { const p = pairs[it.i]; if (p) same[sameKey(p._a, p._b)] = { verdict: it.verdict, reason: it.reason }; });
        res = compare(view, same);
      }
      const summary = { diff: res.counts.diff, minor: res.counts.minor, ok: res.counts.ok, okd: 0 };
      const chk = await saveCheck(st.target, view.map(d => d.id), summary, same);
      st.cur = { view, same, res, chk: chk || { decisions: {}, summary, local: true } };
      document.dispatchEvent(new CustomEvent('opsdocs'));
      show();
    } finally { st.busy = false; }
  }
  // まだ読んでいない書類を読む：文字のある書類はまとめて 1 回確かめて送る → 画像の書類は 1 つずつ黒く塗ってから送る
  async function readAll(need) {
    const sts = typeof window.aiOcrStatus === 'function' ? await window.aiOcrStatus(false) : null;
    if (!sts || !sts.ready) { toast('🤖 ' + ((typeof window.aiOcrStatusText === 'function' && window.aiOcrStatusText(sts)) || 'AI 読み取りはまだ使えません（準備中）'), 'warn', 7000); return false; }
    toast('📎 書類を開いています…', 'info', 2000);
    const prepd = [];
    for (const d of need) prepd.push({ d, p: await prepare(d) });
    const txt = prepd.filter(x => x.p.mode === 'text'), img = prepd.filter(x => x.p.mode === 'image'), no = prepd.filter(x => x.p.mode === 'no');
    if (no.length) toast('読めない書類：' + no.map(x => x.d.name + '（' + x.p.why + '）').join('、'), 'warn', 8000);
    txt.forEach(x => { x.m = maskText(x.p.text, { invoice: x.d.label === 'インボイス' }); });
    // 送る前の確認（文字の書類・画像の書類の数・費用のめやす・伏せた中身）
    const box = document.createElement('div'); box.className = 'dck-pv';
    const nTot = k => txt.reduce((s, x) => s + (x.m.n[k] || 0), 0);
    box.innerHTML = '<p>まだ AI で読んでいない書類が <b>' + (txt.length + img.length) + ' 通</b>あります。読んだ内容は覚えるので、同じ書類をもう一度送ることはありません。</p>' +
      (txt.length ? '<div class="dck-pv-sec"><b>📄 文字のある書類 ' + txt.length + ' 通</b>：このパソコンの中で <b>会社名 ' + nTot('会社') + '・住所 ' + nTot('住所') + '・人名 ' + nTot('人名') + '・連絡先 ' + nTot('連絡先') + '・金額 ' + nTot('金額') + ' か所</b>を〈札〉に置きかえてから送ります。答えが返ったら、このパソコンで元の名前に戻します（AI は本当の名前を見ません）。' +
        txt.map(x => '<details class="dck-pv-doc"><summary>' + esc(verTitle(x.d, x.d._vv)) + '：' + esc(x.d.name) + '（' + x.m.text.length + ' 字）</summary><pre>' + esc(x.m.text.slice(0, 2500)) + (x.m.text.length > 2500 ? '\n…' : '') + '</pre></details>').join('') + '</div>' : '') +
      (img.length ? '<div class="dck-pv-sec"><b>🖼 画像・スキャンの書類 ' + img.length + ' 通</b>（' + img.map(x => esc(x.d.name)).join('、') + '）：中の文字が読めないので、このあと 1 通ずつ<b>黒く塗る画面</b>を開きます。会社名・住所・金額などを塗ってから送ってください。</div>' : '') +
      '<label class="dck-pv-strong"><input type="checkbox" class="dck-strong"> 🎯 精度の高い AI（Opus）で読む<small>ふだんは費用の安い AI（Sonnet）。読み違いが多いときだけ（費用は約 2〜4 倍）</small></label>' +
      '<p class="dck-pv-cost">費用のめやす：文字の書類 1 通 約 1〜3 円・画像の書類 1 枚 約 3〜6 円（精度の高い AI はその約 2〜4 倍）</p>' +
      ['この書類を AI に送ってよいことを、社内の決まり・お客様との約束で確かめた', '関係のない書類・ページが混ざっていない'].map(t => '<label class="dck-pv-ok"><input type="checkbox" class="dck-ok"> ' + esc(t) + '</label>').join('') +
      '<p class="ai-safe-note">AI の読み取りはまちがえることがあります。食い違いが見つかったら、元の書類で確かめてください。</p>';
    if (typeof window.aiUsageLoad === 'function') { try { const sum = await window.aiUsageLoad(false); const hh = typeof window.aiUsageHtml === 'function' ? window.aiUsageHtml(sum) : ''; if (hh) box.insertAdjacentHTML('beforeend', '<div class="dck-pv-usage">' + hh + '</div>'); } catch (e) { /* 出せなくても進める */ } }
    if (!txt.length && !img.length) return false;
    const go = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: '書類を AI で読みますか？', lines: ['外部の AI（Claude）に送ります。送った内容は AI の学習には使われない契約です（Claude API・法人向けの規約）。'], content: box, okLabel: 'AI で読む（外部に送る）' })
      : window.confirm('書類を AI で読みますか？');
    if (!go) return false;
    if (Array.from(box.querySelectorAll('.dck-ok')).some(c => !c.checked)) { toast('送る前の確認にチェックを入れてください（送っていません）', 'warn'); return false; }
    const strong = !!(box.querySelector('.dck-strong') || {}).checked;
    let okN = 0;
    for (let i = 0; i < txt.length; i++) {
      const x = txt[i];
      toast('🤖 読んでいます… ' + (i + 1) + ' / ' + (txt.length + img.length) + '：' + x.d.name, 'info', 4000);
      const r = await post({ action: 'docCheck', op: 'read', kind: SERVER_KINDS.includes(x.d.label) ? x.d.label : 'その他', text: x.m.text, strong });
      if (r && r.usage && typeof window.aiUsageDirty === 'function') window.aiUsageDirty();
      if (!r || !r.ok) { if (!readFail(r, x.d)) return false; continue; }
      if (await saveFields(x.d.id, unmask(r.doc, x.m.map), 'text', r.model)) okN++;
    }
    for (let i = 0; i < img.length; i++) {
      const x = img[i];
      const res = await paint(x);
      if (!res) { toast('「' + x.d.name + '」は読みませんでした（黒く塗る画面を閉じました）', 'info'); continue; }
      toast('🤖 読んでいます… ' + (txt.length + i + 1) + ' / ' + (txt.length + img.length) + '：' + x.d.name, 'info', 4000);
      const r = await post({ action: 'docCheck', op: 'read', kind: SERVER_KINDS.includes(x.d.label) ? x.d.label : 'その他', images: res.images, strong });
      if (r && r.usage && typeof window.aiUsageDirty === 'function') window.aiUsageDirty();
      if (!r || !r.ok) { if (!readFail(r, x.d)) return false; continue; }
      if (await saveFields(x.d.id, r.doc, 'image', r.model)) okN++;
    }
    void okN;
    return true;
  }
  // 読めなかったとき：続けられる失敗なら true（ほかの書類は読む）
  function readFail(r, d) {
    const old = r && r.error === 'bad_action';
    toast('⚠️ 「' + d.name + '」：' + (old ? 'サーバー側（ai-ocr）が古いため読めません。管理者が ai-ocr を入れ直してください' : ((r && r.message) || 'AI で読めませんでした')), 'warn', 8000);
    return !(r && ['disabled', 'not_configured', 'nofunction', 'bad_key', 'spend_limit', 'no_credit', 'user_limit', 'team_limit', 'login', 'forbidden', 'bad_action'].includes(r.error));
  }
  // 画像の書類：ai-ocr.js の画面で黒く塗ってもらい、塗った画像を受け取る（閉じたら null）
  function paint(x) {
    return new Promise(res => {
      if (typeof window.aiOcrOpen !== 'function') { res(null); return; }
      const dom = String(x.d.sender || '').toLowerCase().match(/@([a-z0-9.-]+)/);
      window.aiOcrOpen('', { target: 'doccheck', file: x.p.file, title: verTitle(x.d, x.d._vv) + '（' + x.d.name + '）', memKey: x.d.label + '|' + (dom ? dom[1] : ''), onResult: r => res(r), onCancel: () => res(null) });
    });
  }

  // ================================================================
  // ⑦ 結果の窓
  // ================================================================
  async function openLast() {
    const last = (await loadChecks(st.target))[0];
    if (!last) { toast('まだ調べた記録がありません', 'info'); return; }
    const all = caseDocs();
    await loadFields(last.doc_ids);
    const view = last.doc_ids.map(id => { const d = all.find(r => r.id === id), f = st.fields.get(id); return d && f ? { id, label: d.label, title: verTitle(d, d._vv), name: d.name, path: d.path, gone: window.OpsDocs && window.OpsDocs.gone ? window.OpsDocs.gone(d._m, d._i) : false, fields: f.fields, how: f.how } : null; }).filter(Boolean);
    if (view.length < 2) { toast('前回の書類の札が外されたため、結果を出せません', 'info'); return; }
    const same = last.same || {};
    st.cur = { view, same, res: compare(view, same), chk: last };
    show();
  }
  const ST_ICON = { ok: '✓', minor: '△', diff: '⚠', ask: '？', one: '・' };
  const ST_TEXT = { ok: '合っている', minor: '書き方・端数の違い', diff: '食い違い', ask: '確かめられなかった', one: '1 つの書類だけに書いてある' };
  function ensureModal() {
    if ($('dckModal')) return $('dckModal');
    const m = document.createElement('div');
    m.id = 'dckModal'; m.className = 'dck-overlay'; m.hidden = true;
    m.innerHTML = '<div class="dck-box" role="dialog" aria-modal="true" aria-labelledby="dckTitle"><div class="dck-head"><h3 id="dckTitle">🔍 書類の食い違いチェック</h3><button type="button" class="dck-x" data-dck="close" aria-label="閉じる">✕</button></div><div class="dck-body" id="dckBody"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', onModalClick);
    return m;
  }
  function close() { const m = $('dckModal'); if (m) m.hidden = true; }
  window.addEventListener('keydown', e => { const m = $('dckModal'); if (e.key === 'Escape' && m && !m.hidden && !document.querySelector('.confirm-overlay') && !(document.getElementById('aoModal') || { classList: { contains: () => false } }).classList.contains('open')) { e.stopImmediatePropagation(); e.preventDefault(); close(); } }, true);
  function cellHtml(row, c, baseV) {
    if (c.st === 'none') return '<td class="dck-c is-none">―</td>';
    const show = c.v.show;
    const body = (c.st === 'diff' || c.st === 'minor') && baseV && row.t !== 'kg' && row.t !== 'm3' && row.t !== 'pkgs' ? diffHtml(baseV.show, show) : esc(show);
    const cls = c.st === 'base' ? (row.status === 'one' ? 'is-one' : 'is-base') : 'is-' + c.st;
    return '<td class="dck-c ' + cls + '"><span class="dck-ci">' + (c.st === 'base' ? (row.status === 'one' ? '' : '基準') : ST_ICON[c.st]) + '</span><span class="dck-cv">' + body.replace(/\n/g, '<br>') + '</span></td>';
  }
  function show() {
    const cur = st.cur; if (!cur) return;
    const m = ensureModal(), body = $('dckBody');
    const { view, res, chk, same } = cur, dec = (chk && chk.decisions) || {};
    const c = res.counts, w = canWrite();
    const left = res.rows.filter(r => r.status === 'diff' && !dec[r.k]).length;
    let h = '<div class="dck-sum">' +
      (c.diff ? '<span class="dck-pill is-diff">⚠ 食い違い ' + c.diff + '</span>' : '<span class="dck-pill is-ok">✓ 食い違いは見つかりませんでした</span>') +
      (c.minor ? '<span class="dck-pill is-minor">△ 書き方・端数の違い ' + c.minor + '</span>' : '') +
      (c.ask ? '<span class="dck-pill is-ask">？ 確かめられなかった ' + c.ask + '</span>' : '') +
      '<span class="dck-pill is-ok">✓ 合っている ' + c.ok + '</span>' +
      (c.diff ? (left ? '<small class="dck-left">あと ' + left + ' 件、［問題なし］か［相手に確認する］を選んでください</small>' : '<small class="dck-left is-done">食い違いはすべて確かめました</small>') : '') + '</div>' +
      '<p class="dck-note">いちばん左の書類（基準）と比べた結果です。違う文字には <mark>色</mark> を付けています。' + (chk && chk.created_at ? ' 調べた日時：' + esc(dShort(chk.created_at)) + '・' + esc(nameOf(chk.created_by)) : '') + '</p>';
    h += '<div class="dck-wrap"><div class="dck-scroll"><table class="dck-t"><thead><tr><th class="dck-h0">項目</th>' +
      view.map((d, i) => '<th class="dck-hd"><span class="dck-hl">' + esc(d.title) + '</span><small>' + esc(d.name) + '</small><span class="dck-hm">' + (d.how === 'image' ? '🖼 画像で読んだ' : '📄 文字で読んだ') + '</span>' +
        (d.gone ? '<small class="dck-gone">ファイルは消えました</small>' : '<button type="button" class="opm-link dck-open" data-dck="open" data-i="' + i + '">元の書類を見る</button>') + '</th>').join('') + '<th class="dck-ha">確かめ</th></tr></thead><tbody>';
    const order = res.rows.slice().sort((a, b) => (RANK[b.status] != null ? RANK[b.status] : -1) - (RANK[a.status] != null ? RANK[a.status] : -1));
    order.forEach(r => {
      const baseV = r.cells[r.base] && r.cells[r.base].v;
      const d = dec[r.k];
      h += '<tr class="dck-r is-' + r.status + (d ? ' is-decided' : '') + '" data-k="' + esc(r.k) + '"><th class="dck-rl"><span class="dck-ri" title="' + esc(ST_TEXT[r.status]) + '">' + ST_ICON[r.status] + '</span>' + esc(r.l) +
        (r.t === 'goods' && (r.status === 'minor' || r.status === 'diff') ? goodsNote(r, same) : '') + '</th>' +
        r.cells.map(cc => cellHtml(r, cc, baseV)).join('') + '<td class="dck-a">' +
        (r.status === 'diff' || r.status === 'ask' ? (d ? '<span class="dck-dec is-' + d.v + '">' + (d.v === 'ok' ? '✓ 問題なし' : '✉ 相手に確認する') + '</span><small>' + esc(nameOf(d.by)) + '・' + esc(dShort(d.at)) + '</small>' + (w ? '<button type="button" class="opm-link" data-dck="undo" data-k="' + esc(r.k) + '">取り消す</button>' : '')
          : (w ? '<button type="button" class="opm-btn" data-dck="ok" data-k="' + esc(r.k) + '">✓ 問題なし</button><button type="button" class="opm-btn" data-dck="ask" data-k="' + esc(r.k) + '">✉ 相手に確認する</button>' : '')) : '') + '</td></tr>';
    });
    h += '</tbody></table></div><aside class="dck-side" id="dckSide" hidden><div class="dck-side-h"><b id="dckSideT"></b><button type="button" class="opm-link" data-dck="sidex">閉じる</button></div><div class="dck-side-b" id="dckSideB"></div></aside></div>';
    const asks = res.rows.filter(r => dec[r.k] && dec[r.k].v === 'ask');
    if (asks.length) h += '<div class="dck-mail"><b>✉ 相手に確認する文</b><small>コピーして返信に貼り付けてください（日本語と英語）</small><textarea id="dckMailTx" rows="6" readonly>' + esc(askText(asks, view)) + '</textarea><button type="button" class="opm-btn" data-dck="copy">📋 コピー</button></div>';
    h += '<p class="ai-safe-note">AI の読み取りはまちがえることがあります。食い違いは、元の書類で確かめてから相手に伝えてください。</p>';
    body.innerHTML = h;
    m.hidden = false;
  }
  function goodsNote(r, same) {
    const notes = [];
    r.cells.forEach(c => { if ((c.st === 'minor' || c.st === 'diff') && c.v && r.cells[r.base].v) { const v = same && same[sameKey(r.cells[r.base].v.show, c.v.show)]; if (v && v.reason) notes.push((v.verdict === 'same' ? '🤖 同じ意味：' : '🤖 違う：') + v.reason); } });
    return notes.length ? '<small class="dck-ai">' + notes.map(esc).join('<br>') + '</small>' : '';
  }
  function askText(rows, view) {
    const ja = rows.map(r => '・' + r.l + '：' + r.cells.map((c, i) => c.v ? view[i].title + '「' + c.v.show.replace(/\n/g, ' / ') + '」' : '').filter(Boolean).join('、')).join('\n');
    const EN = { invoiceNo: 'Invoice No.', bookingNo: 'Booking No.', blNo: 'B/L No.', shipper: 'Shipper', consignee: 'Consignee', notify: 'Notify party', goods: 'Description of goods', hs: 'HS code', pkgs: 'No. of packages', gross: 'Gross weight', net: 'Net weight', cbm: 'Measurement', containers: 'Container No.', seals: 'Seal No.', vessel: 'Vessel', voyage: 'Voyage No.', pol: 'Port of loading', pod: 'Port of discharge', placeOfReceipt: 'Place of receipt', placeOfDelivery: 'Place of delivery', incoterms: 'Trade terms', origin: 'Country of origin', marks: 'Shipping marks' };
    const en = rows.map(r => '- ' + (EN[r.k] || r.l) + ': ' + r.cells.map((c, i) => c.v ? view[i].label + ' "' + c.v.show.replace(/\n/g, ' / ').replace(/ kg/g, ' KGS').replace(/ m³/g, ' M3') + '"' : '').filter(Boolean).join(', ')).join('\n');
    return '書類の内容に食い違いがありましたので、ご確認をお願いいたします。\n' + ja + '\nどちらが正しいか、お知らせいただけますでしょうか。\n\n' +
      'We found the following discrepancies between the documents. Could you please check and advise which is correct?\n' + en;
  }
  async function decide(k, v) {
    const cur = st.cur; if (!cur || !cur.chk) return;
    const me = (typeof window.cloudCurrentUser === 'function' && window.cloudCurrentUser()) || {};
    cur.chk.decisions = Object.assign({}, cur.chk.decisions || {});
    if (v) cur.chk.decisions[k] = { v, by: me.email || '', at: new Date().toISOString() }; else delete cur.chk.decisions[k];
    const dec = cur.chk.decisions;
    cur.chk.summary = Object.assign({}, cur.chk.summary || {}, { okd: cur.res.rows.filter(r => r.status === 'diff' && dec[r.k]).length });
    show();
    if (!cur.chk.local && !(await saveDecisions(cur.chk))) toast('記録を保存できませんでした（もう一度お試しください）', 'error');
    else document.dispatchEvent(new CustomEvent('opsdocs'));
  }
  async function openDoc(i) {
    const cur = st.cur, d = cur && cur.view[i]; if (!d) return;
    const c = client(); if (!c || !d.path) return;
    const { data, error } = await c.storage.from(BUCKET).createSignedUrl(d.path, 600);
    if (error || !data || !data.signedUrl) { toast('ファイルを開けませんでした', 'error'); return; }
    const side = $('dckSide'), b = $('dckSideB');
    if (side && b && window.innerWidth >= 900 && /\.(pdf|jpe?g|png|webp)$/i.test(d.name || '')) {
      $('dckSideT').textContent = d.title + '：' + d.name;
      b.innerHTML = /\.pdf$/i.test(d.name) ? '<iframe src="' + esc(data.signedUrl) + '" title="' + esc(d.name) + '"></iframe>' : '<img src="' + esc(data.signedUrl) + '" alt="' + esc(d.name) + '">';
      side.hidden = false; side.closest('.dck-wrap').classList.add('has-side');
    } else window.open(data.signedUrl, '_blank', 'noopener');
  }
  async function onModalClick(e) {
    if (e.target.id === 'dckModal') { close(); return; }
    const b = e.target.closest && e.target.closest('[data-dck]'); if (!b) return;
    const a = b.getAttribute('data-dck');
    if (a === 'close') close();
    else if (a === 'ok' || a === 'ask') decide(b.dataset.k, a);
    else if (a === 'undo') decide(b.dataset.k, null);
    else if (a === 'open') openDoc(+b.dataset.i);
    else if (a === 'sidex') { const s = $('dckSide'); if (s) { s.hidden = true; s.closest('.dck-wrap').classList.remove('has-side'); $('dckSideB').innerHTML = ''; } }
    else if (a === 'copy') { const t = $('dckMailTx'); if (!t) return; try { await navigator.clipboard.writeText(t.value); toast('コピーしました。返信に貼り付けてください', 'info'); } catch (er) { t.select(); try { document.execCommand('copy'); toast('コピーしました', 'info'); } catch (e2) { toast('コピーできませんでした', 'error'); } } }
  }

  window.DocCheck = {
    setCase, barHtml, ckHtml, grpBtnHtml, run, openLast, close,
    compare, maskText, unmask, normParty, normPkg, diffHtml, prep, valueOf, sameKey, ROWS, NOT_DOC,
    get missing() { return st.missing; }, get state() { return st; },
    _reset() { st.fields.clear(); st.checks.clear(); st.sel.clear(); st.missing = false; st.cur = null; },
  };
})();
