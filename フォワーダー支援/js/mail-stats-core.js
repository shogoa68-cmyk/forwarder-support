/* ============================================================
 * 📨 メールの統計：CSV の読み取りと集計（画面を持たない純粋な関数）
 *   ブラウザ＝window.MailStatsCore／Node＝require（試験用）。
 *   ・parseCSV(text)            … CSV（, ; タブ を自動判別・"…" の中の改行も可）→ { header, rows }
 *   ・detect(header)            … 列の役割（日時・差出人・CC・件名…）を見出しの名前から推測
 *   ・toRecords(rows, map, opt) … 1 行 → 送る「要点」（本文・件名・メールアドレスは含めない）
 *   ・subjectKeys(件名)          … 件名から番号（B/L・ブッキング・コンテナ・基幹 REF#）だけを取り出す
 *   ・aggregate(records, opt)   … 件数・時間帯・相手先・スレッドの往復・返信までの時間・案件とのつながり
 * ============================================================ */
(function (root) {
  'use strict';
  const JST = 9 * 3600 * 1000;

  // ---------- CSV ----------
  function parseCSV(text) {
    let s = String(text || '');
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    const first = (s.split(/\r?\n/)[0] || '');
    const count = ch => { let n = 0, q = false; for (const c of first) { if (c === '"') q = !q; else if (!q && c === ch) n++; } return n; };
    const cand = [[',', count(',')], ['\t', count('\t')], [';', count(';')]].sort((a, b) => b[1] - a[1]);
    const D = cand[0][1] > 0 ? cand[0][0] : ',';
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) {
        if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
      } else if (c === '"' && f === '') q = true;
      else if (c === D) { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && s[i + 1] === '\n') i++;
        row.push(f); f = ''; if (row.some(x => x !== '')) rows.push(row); row = [];
      } else f += c;
    }
    row.push(f); if (row.some(x => x !== '')) rows.push(row);
    const header = (rows.shift() || []).map(h => String(h).trim());
    return { header, rows, delimiter: D };
  }
  // JSON（配列）も受ける：[{列: 値}] → { header, rows }
  function parseJSON(text) {
    const a = JSON.parse(String(text || '').replace(/^﻿/, ''));
    const list = Array.isArray(a) ? a : (a && Array.isArray(a.value) ? a.value : null);
    if (!list) throw new Error('配列ではありません');
    const flat = (o, p, out) => { Object.keys(o || {}).forEach(k => { const v = o[k], key = p ? p + '.' + k : k; if (v && typeof v === 'object' && !Array.isArray(v)) flat(v, key, out); else out[key] = Array.isArray(v) ? v.map(x => (x && typeof x === 'object') ? (x.Address || x.address || x.EmailAddress || JSON.stringify(x)) : x).join('; ') : v; }); return out; };
    const objs = list.map(o => flat(o, '', {}));
    const header = []; objs.forEach(o => Object.keys(o).forEach(k => { if (!header.includes(k)) header.push(k); }));
    return { header, rows: objs.map(o => header.map(h => o[h] == null ? '' : String(o[h]))) };
  }

  // ---------- 列の役割 ----------
  const FIELDS = [
    { k: 'time',    label: '受信日時', need: true, cands: ['datetimereceived', 'receivedtime', 'received', 'receiveddatetime', '受信日時', '受信日', 'datetimesent', 'senttime', 'sentdatetime', '送信日時', '日時', 'date'] },
    { k: 'from',    label: '差出人（ドメインだけ使う）', need: true, cands: ['sender.address', 'sender.emailaddress', 'sender.emailaddress.address', 'from.address', 'from.emailaddress.address', 'fromaddress', 'senderemailaddress', 'senderaddress', 'sender', 'from', '差出人のアドレス', '差出人', '送信者'] },
    { k: 'to',      label: '宛先（送信のときの相手のドメインに使う）', cands: ['torecipients', 'displayto', 'to', '宛先'] },
    { k: 'cc',      label: 'CC（人数だけ数える）', cands: ['ccrecipients', 'displaycc', 'cc', 'ccのアドレス'] },
    { k: 'subject', label: '件名（番号を取り出すだけ・送りません）', cands: ['subject', '件名'] },
    { k: 'conv',    label: 'スレッドの ID', cands: ['conversationid', 'attributes.conversationid', 'conversation.id', 'conversationindex', 'スレッドid', '会話id'] },
    { k: 'id',      label: 'メールの ID（重複を防ぐ）', cands: ['internetmessageid', 'messageid', 'message-id', 'id.uniqueid', 'uniqueid', 'itemid', 'id', 'メッセージid'] },
    { k: 'cat',     label: '分類項目（色タグ）', cands: ['categories', 'category', '分類項目', '分類'] },
    { k: 'folder',  label: 'フォルダ（送信済みを見分ける）', cands: ['folderpath', 'folder', 'フォルダー', 'フォルダ', 'フォルダーパス'] },
    { k: 'dir',     label: '受信／送信', cands: ['direction', '方向', '受信送信', '受信/送信'] },
  ];
  const hnorm = h => String(h || '').normalize('NFKC').toLowerCase().replace(/[\s_]/g, '');
  function detect(header) {
    const H = (header || []).map(hnorm), map = {};
    FIELDS.forEach(F => {
      for (const c of F.cands) { const i = H.indexOf(hnorm(c)); if (i >= 0 && !Object.values(map).includes(i)) { map[F.k] = i; return; } }
      map[F.k] = -1;
    });
    return map;
  }

  // ---------- 値の読み方 ----------
  const EMAIL_RE = /[A-Za-z0-9._%+'-]+@([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+)/g;
  const DOMAIN_ONLY = /^@?([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)$/;
  function domainsIn(v) {
    const s = String(v || ''), out = []; let m; EMAIL_RE.lastIndex = 0;
    while ((m = EMAIL_RE.exec(s))) { const d = m[1].toLowerCase(); out.push(d); }
    return out;
  }
  function domainOf(v) {
    const s = String(v || '').trim();
    if (!s) return '';
    const ds = domainsIn(s); if (ds.length) return ds[0];
    if (/^\/o=/i.test(s) || /^\/cn=/i.test(s)) return 'internal';   // Exchange の社内の差出人（X.500 の書き方）
    const m = s.toLowerCase().match(DOMAIN_ONLY); return m ? m[1] : '';
  }
  function countPeople(v) {
    const s = String(v || '').trim(); if (!s) return 0;
    const n = domainsIn(s).length; if (n) return n;
    return s.split(/[;；]/).map(x => x.trim()).filter(Boolean).length;
  }
  const own = (d, owns) => !!d && (d === 'internal' || owns.some(o => d === o || d.endsWith('.' + o)));

  // 日時：ISO（Z・+09:00 つき）はそのまま／時差の印が無いものは日本時間として読む／Excel の数値（日付のシリアル値）も可
  function parseTime(v) {
    let s = String(v || '').trim().normalize('NFKC'); if (!s) return null;
    if (/^\d{5}(\.\d+)?$/.test(s)) { const n = parseFloat(s); return new Date(Math.round((n - 25569) * 86400000) - JST); }
    if (/(Z|[+-]\d{2}:?\d{2})$/i.test(s) && /\d{4}-\d{2}-\d{2}T/.test(s)) { const t = Date.parse(s); return isNaN(t) ? null : new Date(t); }
    s = s.replace(/年|月/g, '/').replace(/日/g, '');
    const m = s.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})(?:[ T]+(午前|午後|AM|PM)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM|午前|午後)?)?$/i);
    if (!m) return null;
    let h = +(m[5] || 0); const ap = (m[4] || m[8] || '').toUpperCase();
    if ((ap === 'PM' || ap === '午後') && h < 12) h += 12;
    if ((ap === 'AM' || ap === '午前') && h === 12) h = 0;
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3], h, +(m[6] || 0), +(m[7] || 0)) - JST;
    return isNaN(t) ? null : new Date(t);
  }

  // 件名の頭の「RE:」「FW:」などを外す（スレッドの ID が無いときの代わりの目印）
  function cleanSubject(s) {
    let t = String(s || '').normalize('NFKC').trim(), prev;
    do { prev = t; t = t.replace(/^\s*(\[[^\]]{0,20}\]\s*)?(re|fw|fwd|aw|wg|tr|rv|sv|antw|返信|転送)\s*(\[\d+\])?\s*[:：]\s*/i, '').trim(); } while (t !== prev);
    return t.replace(/\s+/g, ' ').toLowerCase();
  }
  // 件名から番号だけを取り出す（最大 10 個）
  function subjectKeys(s) {
    const t = ' ' + String(s || '').normalize('NFKC').toUpperCase().replace(/[‐‑–—ー－]/g, '-') + ' ';
    const out = [];
    const add = k => { k = String(k || '').replace(/^-+|-+$/g, ''); if (/^[A-Z0-9][A-Z0-9-]{3,29}$/.test(k) && /\d/.test(k) && !out.includes(k) && out.length < 10) out.push(k); };
    let m;
    const REF = /(?:^|[^A-Z0-9])((?:EXP|IMP)\d{7}-\d{2})(?![0-9])/g; while ((m = REF.exec(t))) add(m[1]);
    const CTN = /(?:^|[^A-Z0-9])([A-Z]{3}U\d{7})(?![0-9])/g; while ((m = CTN.exec(t))) add(m[1]);
    const LAB = /(?:B\/L|BL|HBL|MBL|HB\/L|MB\/L|BKG|BOOKING|BK|S\/O|SO|AWB|HAWB|MAWB)\s*(?:NO\.?|NUMBER|#)?\s*[:：#.]?\s*([A-Z0-9][A-Z0-9-]{4,24})/g;
    while ((m = LAB.exec(t))) add(m[1]);
    return out;
  }

  // ---------- 1 行 → 要点 ----------
  //   opt: { mailbox, owns: [自社のドメイン] }
  //   返す：{ records: [{ idRaw, convRaw, at(Date), d, s, n, k, g }], skipped: [{ line, why }] }
  //   ※ idRaw・convRaw はハッシュにする前の値（画面がハッシュにしてから送る。送る前に消す）
  function toRecords(rows, map, opt) {
    opt = opt || {}; const owns = (opt.owns || []).map(x => String(x).toLowerCase().replace(/^@/, '').trim()).filter(Boolean);
    const col = (r, k) => (map[k] >= 0 ? String(r[map[k]] == null ? '' : r[map[k]]) : '');
    const records = [], skipped = [];
    (rows || []).forEach((r, i) => {
      const at = parseTime(col(r, 'time'));
      if (!at) { skipped.push({ line: i + 2, why: '日時が読めません' }); return; }
      const fromDom = domainOf(col(r, 'from'));
      const dv = col(r, 'dir').trim().toLowerCase(), fv = col(r, 'folder');
      let d = '';
      if (/^(in|inbound|received|受信)/.test(dv)) d = 'in';
      else if (/^(out|outbound|sent|送信)/.test(dv)) d = 'out';
      else if (/sent|送信済/i.test(fv)) d = 'out';
      else d = own(fromDom, owns) ? 'out' : 'in';
      // 相手のドメイン：受信＝差出人／送信＝宛先の最初の社外のドメイン
      let s = fromDom;
      if (d === 'out') { const to = domainsIn(col(r, 'to')).find(x => !own(x, owns)); s = to || ''; }
      if (s && s !== 'internal' && own(s, owns)) s = 'internal';
      if (!s && !fromDom && d === 'in') { skipped.push({ line: i + 2, why: '差出人が読めません' }); return; }
      const subj = col(r, 'subject');
      const cats = col(r, 'cat').split(/[;,；、]/).map(x => x.trim()).filter(x => x && x.length <= 40 && !/@/.test(x)).slice(0, 5);
      const idRaw = col(r, 'id').trim() || ['gen', at.toISOString(), col(r, 'from').trim().toLowerCase(), subj].join('|');
      const convRaw = col(r, 'conv').trim() || (cleanSubject(subj) ? 'subj|' + cleanSubject(subj) : '');
      records.push({ idRaw, convRaw, at, d, s, n: Math.min(500, countPeople(col(r, 'cc'))), k: subjectKeys(subj), g: cats });
    });
    return { records, skipped };
  }

  // ---------- 集計 ----------
  const ymd = t => { const x = new Date(t + JST); return x.getUTCFullYear() + '-' + String(x.getUTCMonth() + 1).padStart(2, '0') + '-' + String(x.getUTCDate()).padStart(2, '0'); };
  const median = a => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y), h = b.length >> 1; return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };
  //   records: [{ conv, at(ms か Date か ISO), d, s, n, k, g, box }]
  //   opt: { now(ms), label(ドメイン)→名前|'', caseOf(番号)→{id,name}|null, unrepliedH(既定 24) }
  function aggregate(records, opt) {
    opt = opt || {}; const now = opt.now || Date.now(), limH = opt.unrepliedH || 24;
    const R = (records || []).map(r => Object.assign({}, r, { t: r.at instanceof Date ? r.at.getTime() : (typeof r.at === 'number' ? r.at : Date.parse(r.at)) })).filter(r => !isNaN(r.t)).sort((a, b) => a.t - b.t);
    const out = { total: R.length, inN: 0, outN: 0, days: {}, heat: Array.from({ length: 7 }, () => Array(24).fill(0)), domains: [], cats: [], ccAvg: 0, ccRate: 0,
      threads: 0, avgMsgs: 0, rounds: {}, replyMed: null, replyBuckets: { '1時間以内': 0, '当日中': 0, '翌日': 0, '2日以上': 0 }, replied: 0, unreplied: [], cases: [], linkedThreads: 0,
      firstAt: R.length ? R[0].t : null, lastAt: R.length ? R[R.length - 1].t : null };
    const dom = {}, cat = {}; let ccSum = 0, ccHit = 0;
    R.forEach(r => {
      const day = ymd(r.t); (out.days[day] = out.days[day] || { in: 0, out: 0 })[r.d]++;
      if (r.d === 'in') { out.inN++; const x = new Date(r.t + JST); out.heat[x.getUTCDay()][x.getUTCHours()]++; ccSum += r.n || 0; if (r.n > 0) ccHit++; }
      else out.outN++;
      const key = r.s || '(不明)'; const o = dom[key] = dom[key] || { dom: key, in: 0, out: 0 }; o[r.d]++;
      (r.g && r.g.length ? r.g : ['(分類なし)']).forEach(g => { cat[g] = (cat[g] || 0) + 1; });
    });
    out.ccAvg = out.inN ? ccSum / out.inN : 0; out.ccRate = out.inN ? ccHit / out.inN : 0;
    out.domains = Object.values(dom).map(o => Object.assign(o, { label: opt.label ? (opt.label(o.dom) || '') : '' })).sort((a, b) => (b.in + b.out) - (a.in + a.out));
    out.cats = Object.keys(cat).map(k => ({ name: k, n: cat[k] })).sort((a, b) => b.n - a.n);
    // スレッド
    const th = {}; R.forEach(r => { if (!r.conv) return; (th[r.conv] = th[r.conv] || []).push(r); });
    const firsts = [], caseMap = {};
    Object.keys(th).forEach(c => {
      const list = th[c]; out.threads++;
      const n = list.length, b = n >= 6 ? '6通以上' : n + '通'; out.rounds[b] = (out.rounds[b] || 0) + 1;
      const fi = list.findIndex(x => x.d === 'in');
      if (fi >= 0) {
        const fo = list.slice(fi + 1).find(x => x.d === 'out');
        if (fo) {
          out.replied++; const min = (fo.t - list[fi].t) / 60000; firsts.push(min);
          const dd = Math.round((Date.parse(ymd(fo.t)) - Date.parse(ymd(list[fi].t))) / 86400000);
          out.replyBuckets[min <= 60 ? '1時間以内' : dd === 0 ? '当日中' : dd === 1 ? '翌日' : '2日以上']++;
        }
      }
      const last = list[n - 1];
      if (last.d === 'in' && last.s !== 'internal' && (now - last.t) / 3600000 >= limH) out.unreplied.push({ conv: c, dom: last.s, label: opt.label ? (opt.label(last.s) || '') : '', at: last.t, ageH: (now - last.t) / 3600000, n, keys: [...new Set(list.flatMap(x => x.k || []))] });
      if (opt.caseOf) {
        const keys = [...new Set(list.flatMap(x => x.k || []))]; let hit = null;
        for (const k of keys) { hit = opt.caseOf(k); if (hit) break; }
        if (hit) { out.linkedThreads++; const cm = caseMap[hit.id] = caseMap[hit.id] || { id: hit.id, name: hit.name, mails: 0, threads: 0 }; cm.mails += n; cm.threads++; }
      }
    });
    out.avgMsgs = out.threads ? R.filter(r => r.conv).length / out.threads : 0;
    out.replyMed = median(firsts);
    out.unreplied.sort((a, b) => a.at - b.at);
    out.cases = Object.values(caseMap).sort((a, b) => b.mails - a.mails);
    return out;
  }

  // ---------- ハッシュ（SHA-256・16 進） ----------
  async function sha256(s) {
    const data = new TextEncoder().encode(String(s));
    if (root.crypto && root.crypto.subtle) { const h = await root.crypto.subtle.digest('SHA-256', data); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); }
    return require('crypto').createHash('sha256').update(String(s)).digest('hex');
  }
  // 送る形へ（ID はハッシュ・元の値は消す）。salt＝取り込み先の名前（同じメールでも取り込み先ごとに別の記録）
  async function toPayload(records, mailbox) {
    const box = String(mailbox || '').trim(), out = [];
    for (const r of records) {
      out.push({ m: await sha256('m|' + box + '|' + r.idRaw), c: r.convRaw ? await sha256('c|' + box + '|' + r.convRaw) : '', b: box, t: r.at.toISOString(), d: r.d, s: r.s, n: r.n, k: r.k, g: r.g });
    }
    return out;
  }

  const api = { FIELDS, parseCSV, parseJSON, detect, domainOf, countPeople, parseTime, cleanSubject, subjectKeys, toRecords, aggregate, sha256, toPayload, ymd };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MailStatsCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
