/* ===================================================================
 * 🚢 過去の出荷記録（基幹システムの CSV から取り込む・2026-12）
 *
 * 見積（quote_presets）とは別の表 shipment_history（docs/sql/shipment-history.sql）に、1 件＝1 つの job# で入れる。料金は持たない。
 *   ・マスター管理のタブ「📥 過去の出荷記録」（stats.js masterSetPane('ship') → shpRender）
 *       ① CSV を選ぶ（Shift_JIS／UTF-8 は自動で見分ける・1 行目は見出し）
 *       ② 列の見出しを自動で当てはめ、合わない列だけ手で選ぶ（見出しの並びごとにこの端末で覚える）
 *       ③ 取り込む前の確かめ：新しく入る／上書き／変わらない／飛ばす（合計の行など）の件数、気になる行、マスターに無い名前
 *       ④［取り込む］。取り込んだ回は shipment_import_batches に記録し、最後の回は［取り消す］で戻せる
 *       下に記録の一覧（探す・輸出入・年・お客で絞り込み）
 *   ・マスター詳細の「📂 案件」タブ（master-cases.js mlkMount が shpMountMaster を呼ぶ）に、その会社の過去の出荷
 *       名前と別名（nameSame）で見るときに照らし合わせる＝取り込んだあとに名寄せ・登録しても自動でつながる
 * 窓口：shpRender() ／ shpMountMaster(el, field, value) ／ shpAll(force) ／ shpParseCsv(text) ／ shpDecode(buf)
 *       shpAutoMap(headers) ／ shpConvert(headers, rows, map, opts)（試験用にも使う）
 * =================================================================== */
(function () {
  'use strict';

  const TABLE = 'shipment_history', BATCH = 'shipment_import_batches';
  const COLS = 'id,job_no,dir,service,customer,agent,shipper,consignee,carrier,carrier_agent,por,pol,pod,del,etd,staff,incoterms,containers,ctn_count,teu,cargo_kind,goods,gw,m3,cw,note,batch_id,imported_at';
  const CMP_KEYS = ['dir', 'service', 'customer', 'agent', 'shipper', 'consignee', 'carrier', 'carrier_agent', 'por', 'pol', 'pod', 'del', 'etd', 'eta', 'vessel', 'hbl', 'mbl', 'entry_no', 'carrier_code', 'staff', 'incoterms', 'containers', 'ctn_count', 'teu', 'cargo_kind', 'goods', 'gw', 'm3', 'cw', 'note'];
  const MAP_KEY = 'shpColMap_v1';
  const PAGE = 50, CACHE_MS = 5 * 60 * 1000;

  const _c = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const _me = () => { const u = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null; return u ? (u.email || '') : ''; };
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'success', ms || 3200); };
  const isMissing = e => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /shipment_history|shipment_import_batches/.test(e.message || '') && /(does not exist|Could not find|schema cache)/i.test(e.message || ''));
  const uuid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const ymd = s => (s ? String(s).slice(0, 10).replace(/-/g, '/') : '');
  // 出荷の日付：出港日（ETD）。輸入で出港日が無く入港日（ETA）だけのときは入港日（2026-12）
  const sd = r => (r && (r.etd || r.eta)) || null;
  const dTxt = r => (r && r.etd ? esc(ymd(r.etd)) : r && r.eta ? esc(ymd(r.eta)) + '<small class="shp-eta">入港</small>' : '—');
  const colName = i => { let s = '', n = i + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

  // ---- CSV を読む ----
  // 文字コード：UTF-8 として読めなければ Shift_JIS（基幹システムの CSV に多い）
  function decode(buf) {
    const u8 = new Uint8Array(buf);
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^\uFEFF/, ''), enc: 'UTF-8' }; }
    catch (e) { return { text: new TextDecoder('shift_jis').decode(u8), enc: 'Shift_JIS' }; }
  }
  // 「"」で囲んだ値（中のカンマ・改行・""）にも対応。区切りは 1 行目にタブが多ければタブ
  function parseCsv(text) {
    const first = text.split(/\r?\n/, 1)[0] || '';
    const sep = (first.split('\t').length > first.split(',').length) ? '\t' : ',';
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"' && cell === '') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = ''; rows.push(row); row = [];
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => String(c).trim() !== ''));
  }

  // ---- 列の当てはめ ----
  // key：アプリの項目、re：見出しの名前の当てはめ方（上から順に、まだ使っていない列を選ぶ）
  const FIELDS = [
    { key: 'job_no', label: 'job#（基幹 REF#）', re: /^(job|ジョブ|案件番号|案件no|ref|ﾘﾌｧﾚﾝｽ|リファレンス)/i, need: true },
    { key: 'service', label: 'サービス区分', re: /service|サービス/i },
    { key: 'customer', label: 'お客様', re: /^(お客|顧客|荷主|得意先|customer|client|客$|客先)/i },
    { key: 'agent', label: '代理店', re: /代理店|^agent/i },
    { key: 'note', label: '備考', re: /^(備考|remark|note|memo)/i },
    { key: 'shipper', label: 'シッパー', re: /shipper|シッパー|荷送/i },
    { key: 'consignee', label: 'コンサイニー', re: /consignee|コンサイニー|荷受/i },
    { key: 'carrier', label: '船会社', re: /船会社|carrier|キャリア|航空会社|airline/i },
    { key: 'por', label: '受け地', re: /受け?地|集荷地|receipt|^por$/i },
    { key: 'pol', label: '積地（POL）', re: /積み?地|船積港|積港|^pol$|loading/i },
    { key: 'pod', label: '荷おろし地（POD）', re: /荷おろし|荷降|揚げ?地|陸揚|^pod$|discharg/i },
    { key: 'del', label: '配送地', re: /配送地|配達地|最終仕向|delivery|^del$/i },
    { key: 'etd', label: '出港日', re: /出港日|出航日|^etd|積日|on board/i },
    { key: 'eta', label: '入港日（ETA）', re: /^eta|入港日|着日|到着日|arrival/i },
    { key: 'vessel', label: '本船名', re: /本船|^vessel|^船名/i },
    { key: 'hbl', label: 'HBL#', re: /^h\.?\s?b\.?\/?\s?l|house ?b/i },
    { key: 'mbl', label: 'MBL#', re: /^m\.?\s?b\.?\/?\s?l|master ?b/i },
    { key: 'entry_no', label: '搬入確認番号（頭が SCAC）', re: /搬入確認|^entry ?no/i },
    { key: 'staff', label: '業務担当', re: /担当|staff|pic/i },
    { key: 'incoterms', label: '貿易条件', re: /貿易条件|incoterm|terms/i },
    { key: 'dir', label: '輸出・輸入', re: /輸出入|輸出\/輸入|^方向|bound/i },
    { key: 'normal', label: '普通品', re: /^普通品/ },
    { key: 'dg', label: '危険品', re: /^危険品|^dg$|hazard/i },
    { key: 'fire', label: '消防法', re: /消防法/ },
    { key: 'goods1', label: '品名 1', re: /品物|品名|商品|貨物名|commodity|description/i },
    { key: 'goods2', label: '品名 2', re: /品物|品名|商品|貨物名|commodity|description/i },
    { key: 'goods3', label: '品名 3', re: /品物|品名|商品|貨物名|commodity|description/i },
    { key: 'gw', label: '重さ GW（kg）', re: /^gw|総重量|gross|重量/i },
    { key: 'm3', label: '容積 M3', re: /^m3|^m³|容積|cbm|measure/i },
    { key: 'cw', label: 'CW', re: /^cw|chargeable|請求重量/i },
  ];
  const CTN_RE = { size: /コンテナサイズ|^サイズ|^size|ctn ?size/i, type: /^(コンテナ)?タイプ|^(container ?)?type|ctn ?type/i, n: /^本数|^数量|^qty|^ctn ?qty|^count/i };
  function headerSig(h) { return h.map(x => String(x).trim()).join('\x1f'); }
  function autoMap(headers) {
    const used = new Set(), map = {};
    const H = headers.map(x => String(x).trim());
    // コンテナ（サイズ・タイプ・本数の組が何組も続く）：サイズの列から、その後ろのタイプ・本数を 1 組にする
    const ctn = [];
    H.forEach((h, i) => {
      if (!CTN_RE.size.test(h)) return;
      const g = { size: i, type: -1, n: -1 };
      for (let j = i + 1; j < Math.min(H.length, i + 4); j++) {
        if (g.type < 0 && CTN_RE.type.test(H[j])) g.type = j;
        else if (g.n < 0 && CTN_RE.n.test(H[j])) g.n = j;
      }
      ctn.push(g); used.add(g.size); if (g.type >= 0) used.add(g.type); if (g.n >= 0) used.add(g.n);
    });
    FIELDS.forEach(f => {
      const i = H.findIndex((h, k) => !used.has(k) && h && f.re.test(h));
      if (i >= 0) { map[f.key] = i; used.add(i); }
    });
    // 覚えた当てはめ（同じ見出しの並び）があれば、それを優先
    try { const saved = (JSON.parse(localStorage.getItem(MAP_KEY) || '{}') || {})[headerSig(headers)]; if (saved && saved.map) return { map: Object.assign({}, saved.map), ctn: saved.ctn || ctn, remembered: true }; } catch (e) { /* 無視 */ }
    return { map, ctn, remembered: false };
  }
  function rememberMap(headers, m) {
    try { const all = JSON.parse(localStorage.getItem(MAP_KEY) || '{}') || {}; all[headerSig(headers)] = { map: m.map, ctn: m.ctn, at: Date.now() }; localStorage.setItem(MAP_KEY, JSON.stringify(all)); } catch (e) { /* 無視 */ }
  }

  // ---- 1 行 → 1 件 ----
  const NIL = /^(nil|none|n\/a|na|null|-|－|―|ー|なし|無し)$/i;
  const clean = v => { const s = String(v == null ? '' : v).replace(/\u3000/g, ' ').replace(/\s+/g, ' ').trim(); return NIL.test(s) ? '' : s; };
  const num = v => { const s = clean(v).replace(/[,，]/g, ''); if (!s) return null; const n = parseFloat(s); return isFinite(n) ? n : null; };
  const truthy = v => { const s = clean(v); return !!s && !/^(0|no|n|false|無|×)$/i.test(s); };
  function parseDate(v) {
    const s = clean(v); if (!s || s === '0') return null;
    let y, m, d, x;
    if ((x = s.match(/^(\d{4})(\d{2})(\d{2})(?:\.0+)?$/))) [y, m, d] = [+x[1], +x[2], +x[3]];
    else if ((x = s.match(/^(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/))) [y, m, d] = [+x[1], +x[2], +x[3]];
    else if ((x = s.match(/^(\d{2})[\/\-.](\d{1,2})[\/\-.](\d{1,2})(?:\s|$)/))) [y, m, d] = [2000 + +x[1], +x[2], +x[3]];   // 年 2 けた（25/02/14＝2025 年）
    else if ((x = s.match(/^(令和|R|平成|H)\s*(\d{1,2}|元)[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/i))) {   // 和暦（R7.2.14・令和7年2月14日・H31/4/30）
      const e = x[2] === '元' ? 1 : +x[2];
      [y, m, d] = [(/^(令和|R)$/i.test(x[1]) ? 2018 : 1988) + e, +x[3], +x[4]];
    }
    else if (/^\d{5}(\.\d+)?$/.test(s)) { const t = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 864e5); [y, m, d] = [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()]; }   // エクセルの日付の数
    else return null;
    const t = new Date(Date.UTC(y, m - 1, d));
    if (y < 1990 || y > 2100 || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  // 「SITC（ダイトーコーポレーション）」＝船会社 SITC と日本の代理店ダイトーコーポレーション
  function splitCarrier(s) {
    // 「XXX (JAPAN)」のような英語の会社名の一部は分けない：全角の（）か、中に日本語があるときだけ
    const v = clean(s), x = v.match(/^(.+?)\s*[（(]\s*(.+?)\s*[)）]\s*$/);
    return x && (/（/.test(v) || /[^\x00-\x7f]/.test(x[2])) ? { carrier: x[1].trim(), carrier_agent: x[2].trim() } : { carrier: v, carrier_agent: '' };
  }
  const teuOf = size => { const n = parseInt(String(size).replace(/\D/g, ''), 10); return n >= 40 ? 2 : 1; };
  function dirOf(job, cell, opt) {
    if (opt === 'export' || opt === 'import') return opt;
    const c = clean(cell);
    if (/輸出|export|^ex/i.test(c)) return 'export';
    if (/輸入|import|^im/i.test(c)) return 'import';
    if (/^(EXP|EX|E)\d/i.test(job)) return 'export';
    if (/^(IMP|IM|I)\d/i.test(job)) return 'import';
    return null;
  }
  // SCAC（船会社の 4 文字の記号）→ 船会社。サブコンマスターに別名として登録した記号（例：22AA）が先、なければよく使う記号の表
  const SCAC = { ONEY: 'ONE', MAEU: 'MAERSK', MSCU: 'MSC', MEDU: 'MSC', CMDU: 'CMA CGM', COSU: 'COSCO', EGLV: 'EVERGREEN', HLCU: 'HAPAG-LLOYD', OOLU: 'OOCL', YMLU: 'YANG MING', WHLC: 'WAN HAI LINES', ZIMU: 'ZIM', HDMU: 'HMM', APLU: 'APL' };
  // s の頭 4 文字（英数字）。lettersOnly＝MBL# のときは英字 4 文字だけ（数字だけの MBL# を記号と見なさない）
  function scacOf(s, lettersOnly) {
    const v = String(s || '').toUpperCase().replace(/^[^A-Z0-9]+/, '');
    const x = lettersOnly ? v.match(/^([A-Z]{4})/) : v.match(/^([A-Z0-9]{4})/);
    return x && /[A-Z]/.test(x[1]) ? x[1] : null;
  }
  function carrierByCode(code) {
    const c = typeof window.nameCanon === 'function' ? window.nameCanon('sv', code) : code;
    if (c && c !== code) return c;
    const t = SCAC[code];
    return t ? ((typeof window.nameCanon === 'function' ? window.nameCanon('sv', t) : t) || t) : code;
  }
  window.shpScacOf = scacOf; window.shpCarrierByCode = carrierByCode;
  // headers：見出しの行、rows：中身の行、m：autoMap の結果、opts.dir：'auto'／'export'／'import'
  function convert(headers, rows, m, opts) {
    opts = opts || {};
    const map = m.map || {}, ctn = m.ctn || [];
    const g = (r, k) => (map[k] == null || map[k] < 0 ? '' : r[map[k]]);
    const hdr = headers.map((h, i) => { const b = String(h).trim() || colName(i); const dup = headers.slice(0, i).filter(x => String(x).trim() === String(h).trim()).length; return dup ? b + '#' + (dup + 1) : b; });
    const recs = [], skipped = [], seen = new Map();
    rows.forEach((r, ix) => {
      const line = ix + 2;
      const job = clean(g(r, 'job_no')).toUpperCase();
      // 合計・見出しの行は飛ばす：job# に数字が無い（「Z」）か、日本語などが入っている（「合計 3件」）（2026-12・意地悪チェック）
      if (!job || !/\d/.test(job) || /[^\x20-\x7e]/.test(job)) { skipped.push({ line, job, why: !job ? 'job# が空' : !/\d/.test(job) ? '合計・見出しの行（job# に数字がない）' : '合計・見出しの行（job# に日本語などが入っている）' }); return; }
      const cs = splitCarrier(g(r, 'carrier'));
      const containers = [];
      const ctnWarn = [];
      ctn.forEach(c => {
        // 本数は頭の数だけ読む（「2本」＝2）。「1.5」のように整数でないときは四捨五入して気になる行に出す（以前は数字以外を消して 15 本になっていた）
        const nRaw = clean(r[c.n]).replace(/[,，]/g, ''), nm = nRaw.match(/^\d+(?:\.\d+)?/), nf = nm ? parseFloat(nm[0]) : 0;
        const n = Math.round(nf) || 0;
        if (nf && nf !== Math.floor(nf)) ctnWarn.push('コンテナの本数「' + nRaw + '」が整数ではありません（' + n + ' 本として入れます）');
        const size = clean(r[c.size]).replace(/['’]|FT|ft/g, ''), type = clean(c.type >= 0 ? r[c.type] : '').toUpperCase();
        if (n > 0 && (size || type)) containers.push({ size, type, n });
      });
      const goods = ['goods1', 'goods2', 'goods3'].map(k => clean(g(r, k))).filter(Boolean);
      const zero = v => (v == null || v === 0 ? null : v);
      const rec = {
        job_no: job, dir: dirOf(job, g(r, 'dir'), opts.dir), service: clean(g(r, 'service')),
        customer: clean(g(r, 'customer')), agent: clean(g(r, 'agent')), shipper: clean(g(r, 'shipper')), consignee: clean(g(r, 'consignee')),
        carrier: cs.carrier, carrier_agent: cs.carrier_agent,
        por: clean(g(r, 'por')), pol: clean(g(r, 'pol')), pod: clean(g(r, 'pod')), del: clean(g(r, 'del')),
        etd: parseDate(g(r, 'etd')), eta: parseDate(g(r, 'eta')), vessel: clean(g(r, 'vessel')).toUpperCase(), hbl: clean(g(r, 'hbl')), mbl: clean(g(r, 'mbl')), entry_no: clean(g(r, 'entry_no')).toUpperCase(), carrier_code: null,
        staff: clean(g(r, 'staff')), incoterms: clean(g(r, 'incoterms')).toUpperCase(),
        containers, ctn_count: containers.reduce((a, c) => a + c.n, 0) || null, teu: containers.reduce((a, c) => a + c.n * teuOf(c.size), 0) || null,
        cargo_kind: truthy(g(r, 'dg')) ? 'dg' : truthy(g(r, 'fire')) ? 'fire' : 'normal',
        goods, gw: zero(num(g(r, 'gw'))), m3: zero(num(g(r, 'm3'))), cw: zero(num(g(r, 'cw'))), note: clean(g(r, 'note')),
        raw: Object.fromEntries(hdr.map((h, i) => [h, r[i] == null ? '' : String(r[i])])),
      };
      Object.keys(rec).forEach(k => { if (rec[k] === '') rec[k] = null; });
      // 🚢 FCL（CY のサービス・コンテナあり）は、搬入確認番号（なければ MBL#）の頭 4 文字＝SCAC（ONEY・22AA など）で船会社を見分ける（2026-12）
      //   混載（CFS）は頭が混載業者の記号のことが多いので使わない。船会社の列に名前があればそれを優先
      const fcl = /CY/i.test(rec.service || '') || containers.length > 0;
      const code = scacOf(rec.entry_no) || scacOf(rec.mbl, true);
      if (fcl && code) { rec.carrier_code = code; if (!rec.carrier) { rec.carrier = carrierByCode(code); rec.carrier_from_code = true; } }
      const warn = [];
      if (!rec.etd && !rec.eta) {
        const raw0 = clean(g(r, 'etd')) || clean(g(r, 'eta'));
        warn.push(raw0 && raw0 !== '0' ? '日付「' + raw0 + '」が日付として読めません' : (map.eta != null ? '出港日・入港日がありません' : '出港日がありません'));
      }
      const jm = job.match(/^[A-Z]+(\d{2})(\d{2})/), d0 = rec.etd || rec.eta, dLab = rec.etd ? '出港日' : '入港日';
      if (d0 && jm && +jm[2] >= 1 && +jm[2] <= 12) {
        const a = (2000 + +jm[1]) * 12 + +jm[2], b = +d0.slice(0, 4) * 12 + +d0.slice(5, 7);
        if (Math.abs(a - b) > 2) warn.push(dLab + ' ' + ymd(d0) + ' が job# の年月（20' + jm[1] + ' 年 ' + (+jm[2]) + ' 月）と離れています');
      }
      if (rec.gw == null && rec.m3 == null) warn.push('重さ・容積が 0（「不明」として入れます）');
      warn.push(...ctnWarn);
      if (!rec.dir) warn.push('輸出か輸入か分かりません（上で選べます）');
      if (seen.has(job)) { const prev = seen.get(job); skipped.push({ line: prev.line, job, why: 'この CSV の中で同じ job# が後ろにもある（後ろの行を使います）' }); recs.splice(recs.indexOf(prev.rec), 1); }
      const item = { line, rec, warn };
      seen.set(job, { line, rec: item });
      recs.push(item);
    });
    return { items: recs, skipped };
  }

  // ---- 読み込み（チーム全体・5 分キャッシュ）----
  let _cache = null, _cacheAt = 0, _loadP = null, _missing = false;
  // 見積とのつなぎ（2026-12・docs/sql/shipment-history.sql の ⑵）。列がまだ無い本番では、つなぎの列なしで読む
  const QCOLS = ',quote_id,quote_link_by,quote_link_at';
  let _noQCol = false;
  // 輸入の欄（2026-12・同じ SQL の ⑶）：入港日・本船名・HBL#・MBL#・搬入確認番号・SCAC。列がまだ無い本番では読まず、入れるときも外す
  const XKEYS = ['eta', 'vessel', 'hbl', 'mbl', 'entry_no', 'carrier_code'], XCOLS = ',' + XKEYS.join(',');
  let _noXCol = false;
  const isXColMissing = e => !!e && (e.code === '42703' || e.code === 'PGRST204') && /(eta|vessel|hbl|mbl|entry_no|carrier_code)/.test(e.message || '');
  const isColMissing = e => !!e && (e.code === '42703' || /quote_(id|link)/.test(e.message || ''));
  async function loadAll(force) {
    const c = _c(); if (!c || !_me()) return { error: 'login' };
    if (!force && _cache && Date.now() - _cacheAt < CACHE_MS) return { rows: _cache };
    if (_loadP) return _loadP;
    _loadP = (async () => {
      const out = [];
      for (let from = 0; from < 200000; from += 1000) {
        const sel = () => COLS + (_noQCol ? '' : QCOLS) + (_noXCol ? '' : XCOLS);
        let r = await c.from(TABLE).select(sel()).order('etd', { ascending: false }).range(from, from + 999);
        if (r.error && !_noXCol && isXColMissing(r.error)) { _noXCol = true; r = await c.from(TABLE).select(sel()).order('etd', { ascending: false }).range(from, from + 999); }
        if (r.error && !_noQCol && isColMissing(r.error)) { _noQCol = true; r = await c.from(TABLE).select(sel()).order('etd', { ascending: false }).range(from, from + 999); }
        if (r.error) { if (isMissing(r.error)) { _missing = true; return { missing: true }; } return { error: r.error.message || String(r.error) }; }
        out.push(...(r.data || []));
        if (!r.data || r.data.length < 1000) break;
      }
      out.sort((a, b) => String(sd(b) || '').localeCompare(String(sd(a) || '')));   // 輸入は入港日で並べる
      _missing = false; _cache = out; _cacheAt = Date.now();
      return { rows: out };
    })().finally(() => { _loadP = null; });
    return _loadP;
  }
  window.shpAll = async function (force) { const r = await loadAll(force); return r.rows || []; };
  async function loadBatches() {
    const c = _c(); if (!c) return [];
    const r = await c.from(BATCH).select('id,file_name,dir,n_new,n_upd,n_skip,new_jobs,undone_at,created_by,created_at').order('created_at', { ascending: false }).limit(20);
    return r.error ? [] : (r.data || []).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  }

  // ---- 名前とマスター ----
  // 列 → その名前を照らすマスターの種類
  const NAME_COLS = { customer: ['customer'], agent: ['agent', 'sv'], carrier: ['sv', 'carrier'], carrier_agent: ['sv', 'agent'] };
  const COL_LABEL = { customer: 'お客様', agent: '代理店', carrier: '船会社', carrier_agent: '船会社の代理店', shipper: 'シッパー', consignee: 'コンサイニー' };
  const canon = (f, v) => (typeof window.nameCanon === 'function' ? window.nameCanon(f, v) : v);
  function masterKnown(fields, v) {
    let unknown = true;
    for (const f of fields) {
      const c = canon(f, v);
      const st = typeof window.statsMasterState === 'function' ? window.statsMasterState(f, c) : 'unknown';
      if (st === 'master') return 'yes';
      if (typeof window.mdGet === 'function' && window.mdGet(f, c)) return 'yes';
      if (st !== 'unknown') unknown = false;
    }
    return unknown ? 'unknown' : 'no';
  }
  // マスターにある名前は、押すとマスターの詳細を開くリンクにする（2026-12）
  //   列 → 探すマスターの種類（前から順に）。シッパー・コンサイニーはお客様マスターで探す
  const LINK_COLS = { customer: ['customer'], shipper: ['customer'], consignee: ['customer'], agent: ['agent', 'sv'], carrier: ['sv'], carrier_agent: ['sv', 'agent'] };
  const FIELD_JA = { customer: 'お客様', sv: 'サブコン', agent: '代理店' };
  function masterOf(col, v) {
    const fields = LINK_COLS[col]; if (!fields || !v) return null;
    for (const f of fields) {
      const c = canon(f, v) || v;
      const st = typeof window.statsMasterState === 'function' ? window.statsMasterState(f, c) : 'unknown';
      if (st === 'master' || (typeof window.mdGet === 'function' && window.mdGet(f, c))) return { f, c };
    }
    return null;
  }
  function mlink(col, v, cls) {
    if (!v) return '';
    const m = masterOf(col, v);
    if (!m) return esc(v);
    return '<button type="button" class="shp-mlink' + (cls ? ' ' + cls : '') + '" data-shp="md" data-mf="' + esc(m.f) + '" data-mv="' + esc(m.c) + '" title="' + esc(FIELD_JA[m.f] + 'マスターの詳細を開く（' + m.c + '）') + '">' + esc(v) + '</button>';
  }
  function openMaster(f, v) {
    if (!f || !v) return;
    if (typeof window.customerCardClose === 'function') window.customerCardClose();
    if (typeof window.statsToggleMasterDetail === 'function') window.statsToggleMasterDetail(f, v);
    else if (typeof window.mdShowDetailPopup === 'function') window.mdShowDetailPopup(f, v);
  }
  window.shpMasterLink = mlink;
  window.shpOpenMaster = openMaster;
  function unknownNames(items) {
    const m = new Map();
    items.forEach(({ rec }) => Object.keys(NAME_COLS).forEach(col => {
      const v = rec[col]; if (!v) return;
      const k = col + '\x00' + v;
      if (!m.has(k)) m.set(k, { col, name: v, n: 0, known: masterKnown(NAME_COLS[col], v) });
      m.get(k).n++;
    }));
    return [...m.values()].filter(x => x.known === 'no').sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'ja'));
  }

  // ---- 表示の部品 ----
  const ctnText = cs => (cs || []).map(c => (c.size ? c.size + "'" : '') + (c.type || '') + '×' + c.n).join('・');
  const DIR_LABEL = { export: '輸出', import: '輸入' };
  const KIND_LABEL = { dg: '危険品', fire: '消防法' };
  const route = r => [r.pol, r.pod].filter(Boolean).join(' → ');
  // 比べるときは中の項目の並びをそろえる（保存先の jsonb はコンテナの {size,type,n} を {n,size,type} に並べ替えて返すため・2026-12 意地悪チェック）
  const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, kk) => { o[kk] = x[kk]; return o; }, {}) : x));
  const sameRec = (a, b) => CMP_KEYS.filter(k => !(_noXCol && XKEYS.includes(k))).every(k => stable(a[k] == null || (Array.isArray(a[k]) && !a[k].length) ? null : a[k]) === stable(b[k] == null || (Array.isArray(b[k]) && !b[k].length) ? null : (k === 'gw' || k === 'm3' || k === 'cw' || k === 'teu' || k === 'ctn_count') ? +b[k] : b[k]));

  // ====================================================================
  // マスター管理のタブ「📥 過去の出荷記録」
  // ====================================================================
  const S = { imp: null, q: '', dir: '', year: '', cust: '', limit: PAGE, rows: [], batches: [], res: null };
  const pane = () => document.getElementById('statsPane-ship');

  window.shpRender = async function (force) {
    const p = pane(); if (!p) return;
    if (!p.__wired) wire(p);
    if (!S.res) p.innerHTML = '<div class="shp"><p class="shp-note">読み込んでいます…</p></div>';
    const [r] = await Promise.all([loadAll(force), ensureQuotes()]);
    S.res = r; S.rows = r.rows || [];
    S.batches = r.rows ? await loadBatches() : [];
    paint();
  };

  function wire(p) {
    p.__wired = true;
    p.addEventListener('click', onClick);
    p.addEventListener('input', onInput);
    p.addEventListener('change', onChange);
    p.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('shp-drop')) { e.preventDefault(); onClick(e); } });
    p.addEventListener('dragover', e => { if (e.target.closest('.shp-drop')) { e.preventDefault(); e.target.closest('.shp-drop').classList.add('is-over'); } });
    p.addEventListener('dragleave', e => { const d = e.target.closest('.shp-drop'); if (d) d.classList.remove('is-over'); });
    p.addEventListener('drop', e => { const d = e.target.closest('.shp-drop'); if (!d) return; e.preventDefault(); d.classList.remove('is-over'); const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) readFile(f); });
  }

  function paint() {
    const p = pane(); if (!p) return;
    const r = S.res || {};
    const head = '<div class="shp-head"><div class="shp-title"><h3>📥 過去の出荷記録</h3>' +
      '<p class="shp-lead">基幹システムで手配した出荷を、CSV からまとめて取り込みます。見積とは別に置き、マスターの「📂 案件」タブに出ます（料金は入りません）。</p></div>' +
      (r.rows ? '<div class="shp-acts"><button type="button" class="ui-btn is-pri shp-pick" data-shp="pick">＋ CSV を取り込む</button>' +
        '<input type="file" class="shp-file" accept=".csv,.txt,.tsv,text/csv" hidden aria-label="CSV ファイルを選ぶ"></div>' : '') + '</div>';
    if (r.error === 'login') { p.innerHTML = '<div class="shp">' + head + '<p class="shp-note">🔒 ログインすると、過去の出荷記録を取り込んだり見たりできます。</p></div>'; return; }
    if (r.missing) { p.innerHTML = '<div class="shp">' + head + '<p class="shp-note">⚠️ 過去の出荷記録の保存先（shipment_history）がまだありません。管理者が <code>docs/sql/shipment-history.sql</code> を Supabase で実行すると使えます。</p></div>'; return; }
    if (r.error) { p.innerHTML = '<div class="shp">' + head + '<p class="shp-note">⚠️ 読み込めませんでした：' + esc(r.error) + ' <button type="button" class="ui-btn" data-shp="reload">もう一度</button></p></div>'; return; }
    p.innerHTML = '<div class="shp">' + head + (S.imp ? impHtml() : dropHtml()) + batchesHtml() + listHtml() + '</div>';
  }
  function dropHtml() {
    return '<div class="shp-drop" data-shp="pick" role="button" tabindex="0"><b>CSV をここに落とすか、押して選んでください</b>' +
      '<span>1 行目は見出し（job#・お客・船会社・積地…）。文字コードは Shift_JIS／UTF-8 のどちらでも読めます。エクセル（.xlsx）は「CSV で保存」してから入れてください。</span></div>';
  }

  // ---- 取り込み ----
  async function readFile(file) {
    if (!/\.(csv|txt|tsv)$/i.test(file.name || '') && !/csv|text/.test(file.type || '')) {
      if (/\.xlsx?$/i.test(file.name || '')) { toast('エクセルのファイルはそのままでは読めません。エクセルで「名前を付けて保存 → CSV」にしてから入れてください', 'warning', 6000); return; }
    }
    const buf = await file.arrayBuffer();
    const { text, enc } = decode(buf);
    const table = parseCsv(text);
    if (table.length < 2) { toast('中身の行が見つかりませんでした（1 行目は見出し、2 行目から出荷）', 'warning', 5000); return; }
    const headers = table[0], rows = table.slice(1);
    const m = autoMap(headers);
    S.imp = { file: file.name || 'CSV', enc, headers, rows, m, dir: 'auto', mapOpen: !m.remembered && m.map.job_no == null };
    calc(); paint();
    const box = pane() && pane().querySelector('.shp-imp'); if (box && box.scrollIntoView) box.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function calc() {
    const I = S.imp; if (!I) return;
    const { items, skipped } = convert(I.headers, I.rows, I.m, { dir: I.dir });
    const byJob = new Map(S.rows.map(r => [r.job_no, r]));
    let nNew = 0, nUpd = 0, nSame = 0;
    items.forEach(it => { const old = byJob.get(it.rec.job_no); it.kind = !old ? 'new' : sameRec(it.rec, old) ? 'same' : 'upd'; it.old = old || null; if (it.kind === 'new') nNew++; else if (it.kind === 'upd') nUpd++; else nSame++; });
    I.items = items; I.skipped = skipped; I.nNew = nNew; I.nUpd = nUpd; I.nSame = nSame;
    I.unknown = unknownNames(items);
  }
  function impHtml() {
    const I = S.imp;
    const needJob = I.m.map.job_no == null;
    const opts = i => '<option value="-1">— 使わない —</option>' + I.headers.map((h, k) => '<option value="' + k + '"' + (i === k ? ' selected' : '') + '>' + colName(k) + '列：' + esc(String(h).trim() || '（見出しなし）') + '</option>').join('');
    const mapRows = FIELDS.map(f => '<tr><th scope="row">' + esc(f.label) + (f.need ? ' <i class="shp-need">必須</i>' : '') + '</th><td><select class="shp-map" data-key="' + f.key + '" aria-label="' + esc(f.label) + 'に使う列">' + opts(I.m.map[f.key] == null ? -1 : I.m.map[f.key]) + '</select></td></tr>').join('');
    const ctnLine = I.m.ctn.length ? 'コンテナ：「サイズ・タイプ・本数」の組を ' + I.m.ctn.length + ' 組見つけました（' + I.m.ctn.map(c => colName(c.size) + '〜' + colName(Math.max(c.size, c.type, c.n)) + '列').join('・') + '）' : 'コンテナの列（サイズ・タイプ・本数）は見つかりませんでした';
    const warnItems = I.items.filter(it => it.warn.length);
    const seg = (v, l) => '<button type="button" class="ui-seg-b shp-seg-b' + (I.dir === v ? ' is-on' : '') + '" data-shp="dir" data-v="' + v + '" aria-pressed="' + (I.dir === v) + '">' + l + '</button>';
    const tile = (n, l, cls, sub) => '<div class="shp-tile ' + cls + '"><b>' + n + '</b><span>' + l + '</span>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>';
    const nGo = I.nNew + I.nUpd;
    const prev = I.items.slice(0, 5).map(it => '<tr><td>' + esc(it.rec.job_no) + '</td><td>' + esc(DIR_LABEL[it.rec.dir] || '—') + '</td><td>' + dTxt(it.rec) + '</td><td>' + mlink('customer', it.rec.customer) + '</td><td>' + esc(route(it.rec)) + '</td><td>' + mlink('carrier', it.rec.carrier) + (it.rec.carrier_agent ? '<small>（' + mlink('carrier_agent', it.rec.carrier_agent) + '）</small>' : '') + '</td><td>' + esc(ctnText(it.rec.containers)) + '</td><td>' + esc((it.rec.goods || []).join('・')) + '</td></tr>').join('');
    return '<section class="shp-imp" aria-label="取り込む前の確かめ">' +
      '<div class="shp-imp-h"><b>📄 ' + esc(I.file) + '</b><span class="shp-imp-meta">' + I.rows.length + ' 行・' + esc(I.enc) + '・見出し ' + I.headers.length + ' 列' + (I.m.remembered ? '・前回の当てはめを使用' : '') + '</span>' +
        '<span class="ui-seg shp-seg" role="group" aria-label="輸出か輸入か">' + seg('auto', 'job# で見分ける') + seg('export', 'すべて輸出') + seg('import', 'すべて輸入') + '</span></div>' +
      (needJob ? '<p class="shp-err">⚠️ job#（基幹 REF#）の列が見つかりません。下の「列の当てはめ」で選んでください。同じ出荷を 2 回入れないための目じるしです。</p>' : '') +
      '<div class="shp-tiles">' + tile(I.nNew, '新しく入る', 'is-new') + tile(I.nUpd, '上書きする', 'is-upd', '同じ job# があり中身が違う') + tile(I.nSame, '変わらない', 'is-same', '取り込みません') + tile(I.skipped.length, '飛ばす行', 'is-skip', '合計の行など') + '</div>' +
      '<details class="shp-map-box"' + (I.mapOpen || needJob ? ' open' : '') + '><summary>列の当てはめ <small>（どの列をどの項目に入れるか）</small></summary>' +
        '<p class="shp-ctn">' + esc(ctnLine) + '</p><table class="shp-map-t">' + mapRows + '</table>' +
        '<p class="shp-hint">ここで直した当てはめは、同じ見出しの CSV を次に入れるとき、この端末で覚えておきます。</p></details>' +
      (I.skipped.length ? '<details class="shp-sec"><summary>飛ばす行 ' + I.skipped.length + '</summary><ul class="shp-ul">' + I.skipped.map(s => '<li>' + s.line + ' 行目' + (s.job ? '（' + esc(s.job) + '）' : '') + '：' + esc(s.why) + '</li>').join('') + '</ul></details>' : '') +
      (warnItems.length ? '<details class="shp-sec is-warn" open><summary>⚠ 気になる行 ' + warnItems.length + ' <small>（このまま取り込めます）</small></summary><ul class="shp-ul">' + warnItems.map(it => '<li><b>' + esc(it.rec.job_no) + '</b>：' + it.warn.map(esc).join('／') + '</li>').join('') + '</ul></details>' : '') +
      (I.unknown.length ? '<details class="shp-sec is-names"><summary>マスターに無い名前 ' + I.unknown.length + ' <small>（あとで登録・名寄せしても自動でつながります）</small></summary><ul class="shp-names">' +
        I.unknown.map(u => '<li><span class="shp-col">' + esc(COL_LABEL[u.col]) + '</span>' + esc(u.name) + ' <i>' + u.n + ' 件</i></li>').join('') + '</ul>' +
        '<button type="button" class="ui-btn is-text" data-shp="fix">🔧 名前の整理を開く</button></details>' : '') +
      (prev ? '<div class="shp-prev-w"><p class="shp-prev-h">入る形（はじめの 5 件）</p><table class="shp-prev"><thead><tr><th>job#</th><th>輸出入</th><th>出港日<small>（輸入は入港日）</small></th><th>お客様</th><th>積地 → 荷おろし地</th><th>船会社</th><th>コンテナ</th><th>品名</th></tr></thead><tbody>' + prev + '</tbody></table></div>' : '') +
      '<div class="shp-imp-foot"><button type="button" class="ui-btn" data-shp="cancel">やめる</button>' +
        '<button type="button" class="ui-btn is-pri" data-shp="go"' + (needJob || !nGo ? ' disabled' : '') + '>取り込む（' + nGo + ' 件）</button></div>' +
    '</section>';
  }
  async function doImport(btn) {
    const I = S.imp; const c = _c(); if (!I || !c) return;
    const go = I.items.filter(it => it.kind !== 'same');
    if (!go.length) return;
    btn.disabled = true; btn.textContent = '取り込んでいます…';
    const bid = uuid();
    const strip = o => { const x = Object.assign({}, o); delete x.id; delete x.imported_at; return x; };
    const batch = { id: bid, file_name: I.file, dir: I.dir === 'auto' ? null : I.dir, n_new: I.nNew, n_upd: I.nUpd, n_skip: I.skipped.length,
      new_jobs: go.filter(it => it.kind === 'new').map(it => it.rec.job_no), prev: go.filter(it => it.kind === 'upd').map(it => strip(it.old)) };
    let r = await c.from(BATCH).insert(batch);
    if (r.error) { btn.disabled = false; btn.textContent = '取り込む'; toast(isMissing(r.error) ? '保存先の表がまだありません（docs/sql/shipment-history.sql）' : '取り込めませんでした：' + (r.error.message || r.error), 'error', 6000); return; }
    const recs = go.map(it => { const x = Object.assign({}, it.rec, { batch_id: bid, imported_by: _me() }); delete x.carrier_from_code; if (_noXCol) XKEYS.forEach(k => delete x[k]); return x; });
    for (let i = 0; i < recs.length; i += 500) {
      r = await c.from(TABLE).upsert(recs.slice(i, i + 500), { onConflict: 'job_no' });
      if (r.error) { toast('途中で止まりました（' + i + ' 件まで入りました）：' + (r.error.message || r.error), 'error', 8000); break; }
    }
    rememberMap(I.headers, I.m);
    const n = recs.length;
    S.imp = null;
    await window.shpRender(true);
    if (!r.error) toast('過去の出荷記録を ' + n + ' 件取り込みました（新しく ' + batch.n_new + '・上書き ' + batch.n_upd + '）');
  }
  async function undoBatch(id) {
    const b = S.batches.find(x => x.id === id); const c = _c(); if (!b || !c) return;
    const ok = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: 'この回の取り込みを取り消しますか？', lines: ['「' + (b.file_name || 'CSV') + '」で新しく入った ' + (b.n_new || 0) + ' 件を消し、上書きした ' + (b.n_upd || 0) + ' 件を前の中身に戻します。'], okLabel: '取り消す' })
      : window.confirm('この回の取り込みを取り消しますか？');
    if (!ok) return;
    const full = await c.from(BATCH).select('id,new_jobs,prev').eq('id', id).maybeSingle();
    const fb = (full && full.data) || b;
    const jobs = fb.new_jobs || [];
    for (let i = 0; i < jobs.length; i += 200) {
      const r = await c.from(TABLE).delete().in('job_no', jobs.slice(i, i + 200)).eq('batch_id', id);
      if (r.error) { toast('取り消せませんでした：' + (r.error.message || r.error), 'error', 6000); return; }
    }
    const prev = fb.prev || [];
    for (let i = 0; i < prev.length; i += 500) {
      const r = await c.from(TABLE).upsert(prev.slice(i, i + 500), { onConflict: 'job_no' });
      if (r.error) { toast('戻せませんでした：' + (r.error.message || r.error), 'error', 6000); return; }
    }
    await c.from(BATCH).update({ undone_at: new Date().toISOString() }).eq('id', id);
    await window.shpRender(true);
    toast('取り込みを取り消しました');
  }
  function batchesHtml() {
    const bs = S.batches || []; if (!bs.length) return '';
    const latest = bs.find(b => !b.undone_at);
    return '<details class="shp-batches"><summary>取り込んだ回 ' + bs.length + '</summary><ul class="shp-ul">' + bs.map(b =>
      '<li class="shp-batch' + (b.undone_at ? ' is-undone' : '') + '"><span>' + esc(String(b.created_at || '').slice(0, 16).replace('T', ' ').replace(/-/g, '/')) + '</span> <b>' + esc(b.file_name || 'CSV') + '</b> 新しく ' + (b.n_new || 0) + '・上書き ' + (b.n_upd || 0) +
      (b.created_by ? ' <small>' + esc(b.created_by) + '</small>' : '') + (b.undone_at ? ' <i>取り消し済み</i>' : '') +
      (latest && latest.id === b.id ? ' <button type="button" class="ui-btn is-text shp-undo" data-shp="undo" data-id="' + esc(b.id) + '">この回を取り消す</button>' : '') + '</li>').join('') +
      '</ul><p class="shp-hint">取り消せるのは、いちばん新しい回だけです。</p></details>';
  }

  // ====================================================================
  // 💼 見積とつなぐ（2026-12）
  //   ①自動：見積の「基幹システム REF#」（qf-core-ref）の末尾の「-00」などを外した番号が job# と同じなら、つながったと見なす（保存しない）
  //   ②手で：出荷記録の行の［＋ 見積につなぐ］→ 候補（同じお客様・同じルート・出港日の前 2 か月以内）から選ぶ＝quote_id に保存
  //   手でつないだもの（quote_id）が自動より優先。
  // ====================================================================
  const refKey = v => String(v || '').toUpperCase().replace(/\s+/g, '').replace(/-\d{1,3}$/, '');
  const qRows = () => (typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : []);
  const qFields = q => (q && q.data && q.data.fields) || {};
  const qName = q => String((q && q.name) || qFields(q)['qf-ref'] || '（無題）');
  // 見積の日付：見積書の日付（qf-date）を先に。旧フォーマットで取り込んだ見積は created_at が取り込んだ日になるため
  const dayMs = s0 => { const t = Date.parse(String(s0 || '').slice(0, 10) + 'T00:00:00'); return isNaN(t) ? 0 : t; };
  const qTime = q => dayMs(qFields(q)['qf-date']) || (() => { const t = Date.parse((q && (q.created_at || q.updated_at)) || ''); return isNaN(t) ? 0 : t; })();
  const qValid = q => dayMs(qFields(q)['qf-valid-until']);
  const qIsOld = q => /旧フォーマット取込/.test(String(qFields(q)['qf-tags-data'] || ''));   // old-quote-import.js が付ける案件タグ
  // 進行（ops_jobs）が持つ基幹 REF#：分納の data.coreId／coreId2、レギュラーの便ごとの ships[].coreId／coreId2（2026-12・意地悪チェック）
  //   見積の「基幹 REF#」欄に無い番号でも、その進行の元の見積（preset_id）とつなぐ。進行管理をまだ読んでいなければ見積の欄だけ
  const qJobs = () => { try { return typeof window.opsJobsAll === 'function' ? (window.opsJobsAll() || []) : []; } catch (e) { return []; } };
  function jobRefs(j) {
    const d = (j && j.data) || {};
    const out = [d.coreId, d.coreId2];
    (Array.isArray(d.ships) ? d.ships : []).forEach(sh => { if (sh) out.push(sh.coreId, sh.coreId2); });
    return out.map(refKey).filter(Boolean);
  }
  let _qIdx = null, _qIdxRows = null, _qIdxJobs = null, _qIdxAt = 0;
  function quoteIndex() {
    const rows = qRows(), jobs = qJobs();
    if (_qIdx && _qIdxRows === rows.length && _qIdxJobs === jobs.length && Date.now() - _qIdxAt < 3000) return _qIdx;
    _qIdxAt = Date.now();
    const byRef = new Map(), byId = new Map(), refsOf = new Map();
    const addRef = (q, k) => { if (!k) return; if (!byRef.has(k)) byRef.set(k, q); if (!refsOf.has(q.id)) refsOf.set(q.id, new Set()); refsOf.get(q.id).add(k); };
    rows.forEach(q => { byId.set(q.id, q); addRef(q, refKey(qFields(q)['qf-core-ref'])); });
    jobs.forEach(j => { const q = j && j.preset_id ? byId.get(j.preset_id) : null; if (q) jobRefs(j).forEach(k => addRef(q, k)); });
    _qIdx = { byRef, byId, refsOf }; _qIdxRows = rows.length; _qIdxJobs = jobs.length;
    return _qIdx;
  }
  // 出荷記録 → つながった見積 { q, how: 'hand'|'auto' }（見積が見つからない手のつなぎは q=null）
  function linkOf(r) {
    if (!r) return null;
    const ix = quoteIndex();
    if (r.quote_id) return { q: ix.byId.get(r.quote_id) || null, id: r.quote_id, how: 'hand' };
    const q = ix.byRef.get(refKey(r.job_no));
    return q ? { q, id: q.id, how: 'auto' } : null;
  }
  // 見積 → つながった出荷記録（読み込み済みの記録だけ）
  let _sIdx = null, _sIdxOf = null, _sIdxAt = 0;
  function shipsOfQuote(q) {
    if (!_cache || !q) return [];
    if (_sIdxOf !== _cache || Date.now() - _sIdxAt > 3000) {
      _sIdx = { byRef: new Map(), byId: new Map() }; _sIdxOf = _cache; _sIdxAt = Date.now();
      const add = (m, k, r) => { if (!m.has(k)) m.set(k, []); m.get(k).push(r); };
      _cache.forEach(r => { if (r.quote_id) add(_sIdx.byId, r.quote_id, r); else add(_sIdx.byRef, refKey(r.job_no), r); });
    }
    const ks = new Set([refKey(qFields(q)['qf-core-ref'])].concat([...(quoteIndex().refsOf.get(q.id) || [])]).filter(Boolean));
    const out = (_sIdx.byId.get(q.id) || []).slice();
    ks.forEach(k => (_sIdx.byRef.get(k) || []).forEach(r => { if (!out.includes(r)) out.push(r); }));
    return out;
  }
  // 手でつなぐときの候補：同じお客様・同じ積地／荷おろし地・出港日の前 2 か月以内（点の高い順）
  const portKey = v => String(v || '').toUpperCase().split(/[,(（]/)[0].replace(/[^A-Z0-9]/g, '');
  function candidates(r, q) {
    const same = (a, b) => !!a && !!b && (typeof window.nameSame === 'function' ? window.nameSame('customer', a, b) : String(a).trim().toLowerCase() === String(b).trim().toLowerCase());
    const etd = Date.parse(String(sd(r) || '') + 'T00:00:00');
    const qs = String(q || '').trim().toLowerCase();
    return qRows().map(x => {
      const f = qFields(x);
      if (qs) {
        const hay = [qName(x), x.customer, f['qf-ref'], f['qf-core-ref'], x.pol, x.pod].join(' ').toLowerCase();
        if (!hay.includes(qs)) return null;
      }
      let sc = 0; const why = [];
      if ([r.customer, r.shipper, r.consignee].some(n => same(x.customer, n))) { sc += 3; why.push('同じお客様'); }
      if (portKey(x.pol) && portKey(x.pol) === portKey(r.pol)) { sc += 1; why.push('積地'); }
      if (portKey(x.pod) && portKey(x.pod) === portKey(r.pod)) { sc += 2; why.push('荷おろし地'); }
      const t = qTime(x);
      if (!isNaN(etd) && t && t <= etd + 86400000 && t >= etd - 62 * 86400000) { sc += 2; why.push('出港の前 2 か月以内'); }
      if (x.status === '受注') sc += 1;
      if (!qs && sc < 3) return null;
      return { x, sc, why, t };
    }).filter(Boolean).sort((a, b) => b.sc - a.sc || b.t - a.t).slice(0, qs ? 20 : 8);
  }
  // 💡 つながりの候補（見積日と出港日から・2026-12）：まだつながっていない出荷記録ごとに、いちばん合う見積を 1 つ出す。
  //   条件＝同じお客様（お客・シッパー・コンサイニー）・同じ荷おろし地・出港日が見積日から 0〜62 日あと（有効期限があれば期限＋14 日まで）
  //   ［ちがう］を押した組はこの端末で覚えて出さない（localStorage shpQSuggNo_v1）
  const NO_KEY = 'shpQSuggNo_v1';
  const noSet = () => { try { return new Set(JSON.parse(localStorage.getItem(NO_KEY) || '[]')); } catch (e) { return new Set(); } };
  const noAdd = k => { const st = noSet(); st.add(k); try { localStorage.setItem(NO_KEY, JSON.stringify([...st].slice(-2000))); } catch (e) { /* 無視 */ } };
  function proposals(rows) {
    if (_noQCol) return [];
    const same = (a, b) => !!a && !!b && (typeof window.nameSame === 'function' ? window.nameSame('customer', a, b) : String(a).trim().toLowerCase() === String(b).trim().toLowerCase());
    const qs = qRows(), no = noSet(), D = 86400000, out = [];
    rows.forEach(r => {
      if (linkOf(r)) return;
      const etd = dayMs(sd(r)); if (!etd) return;
      let best = null;
      qs.forEach(x => {
        if (no.has(r.job_no + '|' + x.id)) return;
        if (!portKey(x.pod) || portKey(x.pod) !== portKey(r.pod)) return;
        if (![r.customer, r.shipper, r.consignee].some(n => same(x.customer, n))) return;
        const qt = qTime(x); if (!qt) return;
        const d = Math.round((etd - qt) / D), vu = qValid(x);
        const lim = vu ? Math.max(Math.round((vu - qt) / D) + 14, 14) : 62;
        if (d < 0 || d > Math.min(lim, 120)) return;
        const inValid = vu ? etd <= vu : false;
        const sc = (inValid ? 4 : 2) + (portKey(x.pol) && portKey(x.pol) === portKey(r.pol) ? 1 : 0) + (x.status === '受注' ? 1 : 0) - d / 100;
        if (!best || sc > best.sc) best = { x, sc, d, inValid, vu };
      });
      if (best) out.push({ r, q: best.x, d: best.d, inValid: best.inValid, vu: best.vu, old: qIsOld(best.x) });
    });
    return out.sort((a, b) => String(sd(b.r) || '').localeCompare(String(sd(a.r) || '')));
  }
  function suggHtml() {
    const ps = proposals(S.rows); if (!ps.length) return '';
    const dstr = t => t ? ymd(new Date(t + 9 * 3600000).toISOString().slice(0, 10)) : '—';
    return '<details class="shp-sugg" open><summary>💡 見積とのつながりの候補 ' + ps.length + ' 件 <small>見積日と出港日・お客様・荷おろし地から見つけました</small></summary>' +
      '<ul class="shp-sugg-l">' + ps.slice(0, 30).map(p => '<li><div class="shp-sugg-t"><b>' + esc(p.r.job_no) + '</b> ' + (p.r.etd ? '出港 ' : '入港 ') + esc(ymd(sd(p.r))) + '　' + esc(route(p.r)) +
        '<span class="shp-sugg-arrow">↔</span><button type="button" class="shp-qlink" data-shp="qopen" data-id="' + esc(p.q.id) + '">💼 ' + esc(qName(p.q)) + '</button>' + (p.old ? '<span class="shp-sugg-old">旧フォーマット</span>' : '') + '</div>' +
        '<div class="shp-sugg-why">見積日 ' + esc(dstr(qTime(p.q))) + (p.vu ? '・有効期限 ' + esc(dstr(p.vu)) : '') + ' → 出港はその ' + p.d + ' 日あと' + (p.inValid ? '（有効期限の中）' : '') + '・同じお客様・同じ荷おろし地</div>' +
        '<div class="shp-sugg-a"><button type="button" class="ui-btn is-pri" data-shp="sgo" data-id="' + esc(p.r.id) + '" data-q="' + esc(p.q.id) + '">つなぐ</button><button type="button" class="ui-btn is-text" data-shp="sno" data-job="' + esc(p.r.job_no) + '" data-q="' + esc(p.q.id) + '">ちがう</button></div></li>').join('') + '</ul>' +
      (ps.length > 1 ? '<div class="shp-sugg-all"><button type="button" class="ui-btn" data-shp="sall">候補を ' + Math.min(ps.length, 30) + ' 件まとめてつなぐ</button></div>' : '') + '</details>';
  }
  window.shpProposals = () => proposals(S.rows.length ? S.rows : (_cache || [])).map(p => ({ job: p.r.job_no, quote: p.q.id, days: p.d, inValid: p.inValid, old: p.old }));
  function quoteCell(r) {
    const l = linkOf(r);
    if (l && l.q) return '<button type="button" class="shp-qlink" data-shp="qopen" data-id="' + esc(l.id) + '" title="見積をプレビュー' + (l.how === 'auto' ? '（基幹 REF# が同じなので自動でつながっています）' : '') + '">💼 ' + esc(qName(l.q)) + '</button>' +
      (l.how === 'auto' ? '<small class="shp-qhow">REF# で自動</small>' : (_noQCol ? '' : '<button type="button" class="ui-btn is-text shp-qoff" data-shp="qoff" data-id="' + esc(r.id) + '" title="この見積とのつなぎを外す（見積も記録も消えません）">外す</button>'));
    if (l && !l.q) return '<small class="shp-qhow">つないだ見積が見つかりません</small>' + (_noQCol ? '' : '<button type="button" class="ui-btn is-text shp-qoff" data-shp="qoff" data-id="' + esc(r.id) + '">外す</button>');
    if (_noQCol) return '';
    return '<button type="button" class="ui-btn is-text shp-qadd" data-shp="qpick" data-id="' + esc(r.id) + '">＋ 見積につなぐ</button>';
  }
  async function saveLink(rowId, quoteId) {
    const c = _c(); if (!c) return false;
    const patch = { quote_id: quoteId || null, quote_link_by: quoteId ? _me() : null, quote_link_at: quoteId ? new Date().toISOString() : null };
    const r = await c.from(TABLE).update(patch).eq('id', rowId);
    if (r.error) { toast((isColMissing(r.error) ? 'つなぐための欄がまだありません。管理者が docs/sql/shipment-history.sql をもう一度実行すると使えます' : 'つなげませんでした：' + (r.error.message || r.error)), 'error', 7000); return false; }
    [S.rows, _cache || []].forEach(list => list.forEach(x => { if (x.id === rowId) Object.assign(x, patch); }));
    _sIdxOf = null;
    if (typeof window.cloudRerenderDash === 'function') { try { window.cloudRerenderDash(); } catch (e) { /* 無視 */ } }
    return true;
  }
  // 見積を選ぶ窓
  function openPicker(rowId) {
    const r = S.rows.find(x => x.id === rowId); if (!r) return;
    let ov = document.getElementById('shpQPick'); if (ov) ov.remove();
    ov = document.createElement('div'); ov.id = 'shpQPick'; ov.className = 'shp-qp-ov';
    ov.innerHTML = '<div class="shp-qp" role="dialog" aria-modal="true" aria-labelledby="shpQPickH"><div class="shp-qp-top"><h4 id="shpQPickH">💼 見積につなぐ</h4><button type="button" class="shp-qp-x" data-qp="close" aria-label="閉じる">✕</button></div>' +
      '<p class="shp-qp-sub"><b>' + esc(r.job_no) + '</b>　' + esc(ymd(sd(r)) || '—') + '　' + esc(r.customer || '') + '　' + esc(route(r)) + '</p>' +
      '<input type="search" class="shp-qp-q" placeholder="見積の名前・お客様・番号・港で探す" aria-label="見積を探す">' +
      '<ul class="shp-qp-list"></ul><p class="shp-qp-note">候補は「同じお客様」「同じ積地・荷おろし地」「出港の前 2 か月以内」に当てはまる見積です。探す欄に入れると、すべての見積から探します。</p>' +
      '<div class="shp-qp-foot"><button type="button" class="ui-btn" data-qp="close">キャンセル</button></div></div>';
    document.body.appendChild(ov);
    const list = ov.querySelector('.shp-qp-list'), qi = ov.querySelector('.shp-qp-q');
    const draw = () => {
      const cs = candidates(r, qi.value);
      list.innerHTML = cs.length ? cs.map(({ x, why }) => '<li><button type="button" class="shp-qp-item" data-qp="pick" data-id="' + esc(x.id) + '"><b>' + esc(qName(x)) + '</b>' +
        '<span>' + esc([x.customer, [x.pol, x.pod].filter(Boolean).join(' → '), x.status].filter(Boolean).join('　')) + '　見積日 ' + esc(qTime(x) ? ymd(new Date(qTime(x) + 9 * 3600000).toISOString().slice(0, 10)) : '—') + '</span>' +
        (why.length ? '<small>' + esc(why.join('・')) + '</small>' : '') + '</button></li>').join('')
        : '<li class="shp-qp-none">' + (qi.value ? '見つかりませんでした。' : '候補になる見積はありませんでした。上の欄で探してください。') + '</li>';
    };
    const close = () => { ov.remove(); document.removeEventListener('keydown', onEsc, true); };
    const onEsc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onEsc, true);
    qi.addEventListener('input', draw);
    ov.addEventListener('click', async e => {
      if (e.target === ov) return close();
      const b = e.target.closest('[data-qp]'); if (!b) return;
      if (b.dataset.qp === 'close') return close();
      if (b.dataset.qp === 'pick') { b.disabled = true; if (await saveLink(r.id, b.dataset.id)) { close(); toast('💼 見積につなぎました'); paint(); } else b.disabled = false; }
    });
    draw(); setTimeout(() => qi.focus(), 0);
  }
  async function ensureQuotes() {
    if (qRows().length) return;
    const user = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null;
    if (user && typeof window.cloudListPresets === 'function') { try { await window.cloudListPresets(true); } catch (e) { /* 無視 */ } }
  }
  // 見積ダッシュボードのカード・プレビューに出す札
  window.shpQuoteBadgeHtml = function (q) {
    const ss = shipsOfQuote(q); if (!ss.length) return '';
    const t = ss.map(r => r.job_no + '（' + (ymd(sd(r)) || '—') + (ctnText(r.containers) ? '・' + ctnText(r.containers) : '') + '）').join('、');
    return '<span class="shp-qbadge" title="' + esc('過去の出荷記録：' + t) + '">🚢 出荷記録あり' + (ss.length > 1 ? ' ' + ss.length : '') + '<small>' + esc(ymd(sd(ss[0])) || '') + '</small></span>';
  };
  window.shpShipsOfQuote = q => shipsOfQuote(typeof q === 'string' ? quoteIndex().byId.get(q) : q);
  window.shpLinkOf = linkOf;
  window.shpRefKey = refKey;
  window.shpQuoteCandidates = (jobNo, q) => { const r = (S.rows.length ? S.rows : (_cache || [])).find(x => x.job_no === jobNo); return r ? candidates(r, q).map(c => ({ id: c.x.id, name: qName(c.x), why: c.why })) : []; };

  // ---- 一覧 ----
  function filteredRows() {
    const q = S.q.trim().toLowerCase();
    return S.rows.filter(r => {
      if (S.dir && r.dir !== S.dir) return false;
      if (S.year && String(sd(r) || '').slice(0, 4) !== S.year) return false;
      if (S.cust && r.customer !== S.cust) return false;
      if (q && ![r.job_no, r.customer, r.agent, r.shipper, r.consignee, r.carrier, r.carrier_agent, r.por, r.pol, r.pod, r.del, r.staff, r.vessel, r.hbl, r.mbl, r.entry_no, r.carrier_code, (r.goods || []).join(' '), (linkOf(r) && linkOf(r).q) ? qName(linkOf(r).q) : ''].join(' ').toLowerCase().includes(q)) return false;
      return true;
    });
  }
  function rowHtml(r) {
    return '<tr data-job="' + esc(r.job_no) + '"><td class="shp-d">' + dTxt(r) + '</td><td class="shp-j">' + esc(r.job_no) + (r.dir ? ' <span class="shp-dir is-' + r.dir + '">' + DIR_LABEL[r.dir] + '</span>' : '') + '</td>' +
      '<td>' + mlink('customer', r.customer) + (r.shipper || r.consignee ? '<small>' + (r.shipper ? 'シッパー ' + mlink('shipper', r.shipper) : '') + (r.shipper && r.consignee ? '・' : '') + (r.consignee ? 'コンサイニー ' + mlink('consignee', r.consignee) : '') + '</small>' : '') + (r.agent ? '<small>代理店 ' + mlink('agent', r.agent) + '</small>' : '') + '</td>' +
      '<td>' + esc(route(r)) + (r.del && r.del !== r.pod ? '<small>配送 ' + esc(r.del) + '</small>' : '') + '</td>' +
      '<td>' + mlink('carrier', r.carrier) + (r.carrier_code && r.carrier_code !== r.carrier ? '<small class="shp-scac" title="搬入確認番号・MBL# の頭の SCAC">SCAC ' + esc(r.carrier_code) + '</small>' : '') + (r.carrier_agent ? '<small>' + mlink('carrier_agent', r.carrier_agent) + '</small>' : '') +
        (r.vessel ? '<small>本船 ' + esc(r.vessel) + '</small>' : '') + (r.hbl || r.mbl ? '<small>' + [r.hbl ? 'HBL ' + esc(r.hbl) : '', r.mbl ? 'MBL ' + esc(r.mbl) : ''].filter(Boolean).join('・') + '</small>' : '') + '</td>' +
      '<td>' + esc(ctnText(r.containers)) + (r.cargo_kind && KIND_LABEL[r.cargo_kind] ? ' <span class="shp-kind">' + KIND_LABEL[r.cargo_kind] + '</span>' : '') + '</td>' +
      '<td>' + esc((r.goods || []).join('・')) + '</td><td>' + esc(r.staff || '') + '</td><td class="shp-qc">' + quoteCell(r) + '</td></tr>';
  }
  function listHtml() {
    if (!S.rows.length) return '<p class="shp-empty">まだ記録はありません。基幹システムから出した CSV を入れると、ここに並びます。</p>';
    const years = [...new Set(S.rows.map(r => String(sd(r) || '').slice(0, 4)).filter(Boolean))].sort().reverse();
    const custs = new Map(); S.rows.forEach(r => { if (r.customer) custs.set(r.customer, (custs.get(r.customer) || 0) + 1); });
    const list = filteredRows(), shown = list.slice(0, S.limit);
    const teu = list.reduce((a, r) => a + (+r.teu || 0), 0), ctn = list.reduce((a, r) => a + (+r.ctn_count || 0), 0);
    const sel = (f, cur, o, l) => '<select class="shp-f" data-f="' + f + '" aria-label="' + l + '">' + o.map(([v, t]) => '<option value="' + esc(v) + '"' + (cur === v ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select>';
    return suggHtml() + '<section class="shp-list" aria-label="過去の出荷記録の一覧"><div class="shp-tools">' +
      '<input type="search" class="shp-q" data-f="q" value="' + esc(S.q) + '" placeholder="job#・お客様・港・船会社・品名・本船・B/L# で探す" aria-label="記録を探す">' +
      sel('dir', S.dir, [['', '輸出・輸入'], ['export', '輸出'], ['import', '輸入']], '輸出入で絞る') +
      sel('year', S.year, [['', 'すべての年']].concat(years.map(y => [y, y + ' 年'])), '年で絞る') +
      sel('cust', S.cust, [['', 'すべてのお客様']].concat([...custs.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => [c, c + '（' + n + '）'])), 'お客様で絞る') +
      '<span class="shp-count">' + list.length + ' 件' + (ctn ? '・コンテナ ' + ctn + ' 本（' + teu + ' TEU）' : '') + '</span></div>' +
      (list.length ? '<div class="shp-tw"><table class="shp-t"><thead><tr><th>出港日<small>（輸入は入港日）</small></th><th>job#</th><th>お客様</th><th>積地 → 荷おろし地</th><th>船会社</th><th>コンテナ</th><th>品名</th><th>担当</th><th>見積</th></tr></thead><tbody>' + shown.map(rowHtml).join('') + '</tbody></table></div>' +
        (list.length > shown.length ? '<button type="button" class="ui-btn shp-more" data-shp="more">もっと見る（残り ' + (list.length - shown.length) + ' 件）</button>' : '')
        : '<p class="shp-empty">条件に合う記録はありません。</p>') + '</section>';
  }

  // ---- 操作 ----
  function onClick(e) {
    const b = e.target.closest('[data-shp]'); if (!b) return;
    const a = b.dataset.shp, p = pane();
    if (a === 'pick') { const f = p.querySelector('.shp-file'); if (f) { f.value = ''; f.click(); } }
    else if (a === 'reload') window.shpRender(true);
    else if (a === 'cancel') { S.imp = null; paint(); }
    else if (a === 'dir') { S.imp.dir = b.dataset.v; calc(); paint(); }
    else if (a === 'go') doImport(b);
    else if (a === 'undo') undoBatch(b.dataset.id);
    else if (a === 'more') { S.limit += PAGE; paint(); }
    else if (a === 'md') openMaster(b.dataset.mf, b.dataset.mv);
    else if (a === 'qopen') { if (typeof window.cloudPreviewPreset === 'function') window.cloudPreviewPreset(encodeURIComponent(b.dataset.id)); }
    else if (a === 'qpick') openPicker(b.dataset.id);
    else if (a === 'sgo') { b.disabled = true; saveLink(b.dataset.id, b.dataset.q).then(ok => { if (ok) { toast('💼 見積につなぎました'); paint(); } else b.disabled = false; }); }
    else if (a === 'sno') { noAdd(b.dataset.job + '|' + b.dataset.q); paint(); }
    else if (a === 'sall') {
      const ps = proposals(S.rows).slice(0, 30);
      const go = async () => { b.disabled = true; let n = 0; for (const p0 of ps) { if (await saveLink(p0.r.id, p0.q.id)) n++; else break; } toast('💼 ' + n + ' 件を見積につなぎました'); paint(); };
      if (typeof window.uiConfirm === 'function') Promise.resolve(window.uiConfirm({ title: '候補を ' + ps.length + ' 件まとめてつなぎますか？', lines: ['あとから 1 件ずつ［外す］で外せます。'], okLabel: 'つなぐ' })).then(ok => { if (ok) go(); }); else go();
    }
    else if (a === 'qoff') { const r0 = S.rows.find(x => x.id === b.dataset.id); const go = () => saveLink(b.dataset.id, null).then(ok => { if (ok) { toast('つなぎを外しました'); paint(); } }); if (typeof window.uiConfirm === 'function') Promise.resolve(window.uiConfirm({ title: '見積とのつなぎを外しますか？', lines: ['「' + (r0 ? r0.job_no : '') + '」と見積のつなぎを外します。見積も出荷記録も消えません。'], okLabel: '外す' })).then(ok => { if (ok) go(); }); else go(); }
    else if (a === 'fix') { if (typeof window.masterSetPane === 'function') window.masterSetPane('fix'); }
  }
  function onChange(e) {
    const t = e.target;
    if (t.classList.contains('shp-file')) { const f = t.files && t.files[0]; if (f) readFile(f); return; }
    if (t.classList.contains('shp-map')) {
      const k = t.dataset.key, v = +t.value;
      if (v < 0) delete S.imp.m.map[k]; else S.imp.m.map[k] = v;
      S.imp.mapOpen = true; calc(); paint(); return;
    }
    if (t.dataset.f && t.dataset.f !== 'q') { S[t.dataset.f] = t.value; S.limit = PAGE; paint(); }
  }
  let _qT = null;
  function onInput(e) {
    const t = e.target; if (t.dataset.f !== 'q') return;
    S.q = t.value; S.limit = PAGE;
    clearTimeout(_qT); _qT = setTimeout(() => {
      const box = pane() && pane().querySelector('.shp-list'); if (!box) return;
      const pos = t.selectionStart;
      box.outerHTML = listHtml();
      const n = pane().querySelector('.shp-q'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (er) { /* 無視 */ } }
    }, 200);
  }

  // ====================================================================
  // マスター詳細の「📂 案件」タブ：その会社の過去の出荷
  // ====================================================================
  // マスターの種類 → 照らす列と、その列での役の名前
  const ROLE_COLS = {
    customer: [['customer', 'お客様'], ['shipper', 'シッパー'], ['consignee', 'コンサイニー']],
    agent: [['agent', '代理店'], ['carrier_agent', '船会社の代理店']],
    sv: [['carrier', '船会社'], ['carrier_agent', '船会社の代理店'], ['agent', '代理店']],
  };
  function matchFor(rows, field, value) {
    const cols = ROLE_COLS[field]; if (!cols || !value) return [];
    const same = (a, b) => (typeof window.nameSame === 'function' ? window.nameSame(field, a, b) : String(a).trim().toLowerCase() === String(b).trim().toLowerCase());
    const out = [];
    rows.forEach(r => { const roles = cols.filter(([c]) => r[c] && same(r[c], value)).map(([, l]) => l); if (roles.length) out.push({ r, roles }); });
    return out;
  }
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'ja')).slice(0, n);
  window.shpMatch = async function (field, value) { const r = await loadAll(); return r.rows ? matchFor(r.rows, field, value) : []; };
  window.shpMountMaster = async function (el, field, value) {
    if (!el || !ROLE_COLS[field]) return;
    el.hidden = true;
    const r = await loadAll();
    if (!r.rows) return;
    const hits = matchFor(r.rows, field, value);
    if (!hits.length) return;
    const st = { limit: 10 };
    const paintM = () => {
      const routes = new Map(), goods = new Map(), roles = new Map();
      let ctn = 0, teu = 0, first = '', last = '';
      hits.forEach(({ r: x, roles: rs }) => {
        const rt = route(x); if (rt) routes.set(rt, (routes.get(rt) || 0) + 1);
        (x.goods || []).forEach(g => goods.set(g, (goods.get(g) || 0) + 1));
        rs.forEach(l => roles.set(l, (roles.get(l) || 0) + 1));
        ctn += +x.ctn_count || 0; teu += +x.teu || 0;
        if (sd(x)) { if (!first || sd(x) < first) first = sd(x); if (!last || sd(x) > last) last = sd(x); }
      });
      const chips = arr => arr.map(([k, n]) => '<span class="mlk-chip">' + esc(k) + ' <i>' + n + '</i></span>').join('');
      const list = hits.slice(0, st.limit).map(({ r: x, roles: rs }) =>
        '<li class="shp-mi"><span class="shp-md">' + dTxt(x) + '</span><span class="shp-mj">' + esc(x.job_no) + (x.dir ? ' <span class="shp-dir is-' + x.dir + '">' + DIR_LABEL[x.dir] + '</span>' : '') + '</span>' +
        '<span class="shp-mr">' + esc(route(x)) + (x.carrier ? '<span class="mlk-dot">・</span>' + mlink('carrier', x.carrier) : '') + '</span>' +
        '<span class="shp-mc">' + esc(ctnText(x.containers)) + ((x.goods || []).length ? '<span class="mlk-dot">・</span>' + esc(x.goods.join('・')) : '') + (field !== 'customer' && x.customer ? '<span class="mlk-dot">・</span>👤 ' + mlink('customer', x.customer) : '') + '</span>' +
        (field === 'customer' && rs.join() === 'お客様' ? '' : '<span class="shp-mroles">' + rs.map(l => '<span class="mlk-role">' + esc(l) + '</span>').join('') + '</span>') + '</li>').join('');
      el.innerHTML = '<h4 class="shp-mh">🚢 過去の出荷 <small>基幹システムから取り込んだ記録</small></h4>' +
        '<div class="mlk-tiles"><div class="mlk-tile"><span class="mlk-tl">出荷</span><b>' + hits.length + '</b><span class="mlk-ts">件</span></div>' +
        '<div class="mlk-tile"><span class="mlk-tl">コンテナ</span><b>' + ctn + '</b><span class="mlk-ts">本（' + teu + ' TEU）</span></div>' +
        '<div class="mlk-tile"><span class="mlk-tl">期間</span><b class="mlk-tv-s">' + (first ? ymd(first) : '—') + '</b><span class="mlk-ts">〜 ' + (last ? ymd(last) : '—') + '</span></div></div>' +
        '<div class="mlk-facts">' + (routes.size ? '<div class="mlk-fact"><span class="mlk-fl">よく出るルート</span>' + chips(top(routes, 3)) + '</div>' : '') +
          (goods.size ? '<div class="mlk-fact"><span class="mlk-fl">品名</span>' + chips(top(goods, 4)) + '</div>' : '') +
          (roles.size > 1 || field !== 'customer' ? '<div class="mlk-fact"><span class="mlk-fl">どの立場で出てくるか</span>' + chips(top(roles, 5)) + '</div>' : '') + '</div>' +
        '<ul class="shp-ml">' + list + '</ul>' +
        (hits.length > st.limit ? '<button type="button" class="mlk-more" data-shpm="more">もっと見る（残り ' + (hits.length - st.limit) + ' 件）</button>' : '') +
        '<p class="mlk-foot">マスター管理の「📥 過去の出荷記録」で取り込んだ記録のうち、この名前（または別名）が出てくるものです。</p>';
      el.hidden = false;
    };
    el.onclick = e => {
      if (e.target.closest('[data-shpm="more"]')) { st.limit += 20; paintM(); return; }
      const l = e.target.closest('[data-shp="md"]'); if (l) openMaster(l.dataset.mf, l.dataset.mv);
    };
    paintM();
  };

  // ====================================================================
  // お客様カード・営業資料のための集計（2026-12）
  //   読み込み済みの記録だけで数える（まだなら null）。先に shpAll() を呼んでおく。
  //   now を渡すと「今日」をその日にする（試験用）。
  // ====================================================================
  const monthKey = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const toDate = s => { if (!s) return null; const d = new Date(String(s).slice(0, 10) + 'T00:00:00'); return isNaN(d) ? null : d; };
  function custStats(name, now) {
    if (!_cache || !name) return null;
    const hits = matchFor(_cache, 'customer', name);
    if (!hits.length) return { n: 0 };
    const today = now ? new Date(now) : new Date();
    const D = 86400000, t0 = today.getTime();
    const routes = new Map(), carriers = new Map(), goods = new Map(), agents = new Map(), dirs = new Map(), roles = new Map();
    const rNow = new Map(), rPrev = new Map();
    let ctn = 0, teu = 0, first = '', last = '', l12 = 0, p12 = 0, l6 = 0, p6 = 0, teu12 = 0, teuP12 = 0;
    const months = [];
    for (let i = 11; i >= 0; i--) { const d = new Date(today.getFullYear(), today.getMonth() - i, 1); months.push({ key: monthKey(d), label: (d.getMonth() + 1) + '月', n: 0, teu: 0 }); }
    const mIdx = new Map(months.map((m, i) => [m.key, i]));
    const dates = [];
    const add = (m, k) => { if (k) m.set(k, (m.get(k) || 0) + 1); };
    hits.forEach(({ r, roles: rs }) => {
      const rt = route(r);
      add(routes, rt); add(carriers, r.carrier); add(agents, r.agent); add(dirs, DIR_LABEL[r.dir]);
      (r.goods || []).forEach(g => add(goods, g)); rs.forEach(l => add(roles, l));
      ctn += +r.ctn_count || 0; teu += +r.teu || 0;
      const d = toDate(sd(r)); if (!d) return;
      dates.push(d.getTime());
      if (!first || sd(r) < first) first = sd(r); if (!last || sd(r) > last) last = sd(r);
      const age = (t0 - d.getTime()) / D;
      if (age >= 0 && age < 365) { l12++; teu12 += +r.teu || 0; add(rNow, rt); } else if (age >= 365 && age < 730) { p12++; teuP12 += +r.teu || 0; add(rPrev, rt); }
      if (age >= 0 && age < 182) l6++; else if (age >= 182 && age < 365) p6++;
      const mi = mIdx.get(monthKey(d)); if (mi != null) { months[mi].n++; months[mi].teu += +r.teu || 0; }
    });
    dates.sort((a, b) => a - b);
    const gaps = []; for (let i = 1; i < dates.length; i++) gaps.push((dates[i] - dates[i - 1]) / D);
    gaps.sort((a, b) => a - b);
    const medGap = gaps.length ? Math.round(gaps.length % 2 ? gaps[(gaps.length - 1) / 2] : (gaps[gaps.length / 2 - 1] + gaps[gaps.length / 2]) / 2) : null;
    const lastD = toDate(last);
    const list = (m, n) => top(m, n).map(([label, c]) => ({ label, n: c }));
    // 前の 12 か月より減ったルート（前に 2 件以上）
    const down = [...rPrev.entries()].filter(([k, c]) => c >= 2 && (rNow.get(k) || 0) <= c / 2).map(([label, c]) => ({ label, prev: c, now: rNow.get(label) || 0 })).sort((a, b) => (b.prev - b.now) - (a.prev - a.now)).slice(0, 3);
    return {
      n: hits.length, ctn, teu, first, last, last12: l12, prev12: p12, last6: l6, prev6: p6, teu12, teuPrev12: teuP12,
      months, medGap, sinceLast: lastD ? Math.floor((t0 - lastD.getTime()) / D) : null,
      routes: list(routes, 5), carriers: list(carriers, 4), goods: list(goods, 5), agents: list(agents, 3), dirs: list(dirs, 2), roles: list(roles, 3),
      routesDown: down,
      recent: hits.slice().sort((a, b) => String(sd(b.r) || '').localeCompare(String(sd(a.r) || ''))).slice(0, 5).map(({ r }) => ({ job: r.job_no, etd: sd(r), route: route(r), carrier: r.carrier || '', ctn: ctnText(r.containers), goods: (r.goods || []).join('・') })),
    };
  }
  window.shpCustomerStats = custStats;
  window.shpLoaded = () => !!_cache;
  window.shpMissing = () => _missing;

  // 見積ダッシュボードの札のために、読み込んだら出荷記録も読む（見積とつながっていれば描き直す）
  setTimeout(async () => {
    if (!_c() || !_me()) return;
    const r = await loadAll(); if (!r.rows || !r.rows.length) return;
    _qIdx = null;
    if (qRows().some(q => shipsOfQuote(q).length) && typeof window.cloudRerenderDash === 'function') { try { window.cloudRerenderDash(); } catch (e) { /* 無視 */ } }
  }, 0);

  // 試験用の窓口
  window.shpDecode = decode;
  window.shpParseCsv = parseCsv;
  window.shpAutoMap = autoMap;
  window.shpConvert = convert;
  window.shpReadFile = readFile;
  window.shpCacheClear = () => { _cache = null; _cacheAt = 0; };
})();
