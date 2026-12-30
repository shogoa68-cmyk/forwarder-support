/* 📥 メール・メモから作業・締め切りを追加（進行管理のチェックリスト・2026-12）
 *  ① 決まりで読む（このブラウザの中だけ・外部に送らない）：CY CUT・SI CUT・ETD などの言葉と日付、「〜までに」「お願いします」の行を拾う
 *  ② AI で読む：社名・人名・連絡先を伏せた文を、確認してから ai-ocr の Edge Function（readTasks）へ送る
 *  どちらも読んだ結果は一覧で確かめてから、チェックした分だけ足す（締め切りは同じ種類があれば日付を入れる・作業は新しく足す）
 *  ops-progress.js の window.opsImportApi を使う。ロジックの関数 opsParseTasks(text, today) は試験からも呼べる */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, k, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, k || 'info', ms); };
  const pad = n => String(n).padStart(2, '0');

  // ---------- ① 決まりで読む ----------
  // 締め切りの言葉 → 種類（上から順に調べる。CFS は CY より先）
  const KW = [
    ['cfs_cut', /CFS\s*[-_]?\s*(?:CUT|カット|CLOSE|クローズ|締め?切?)|CFS\s*搬入\s*締/i],
    ['cy_open', /CY\s*[-_]?\s*(?:OPEN|オープン)|CY\s*搬入\s*開始|搬入開始/i],
    ['cy_cut', /CY\s*[-_]?\s*(?:CUT|カット|CLOSE|クローズ|締め?切?)|CY\s*搬入\s*締/i],
    ['vgm_cut', /VGM/i],
    ['si_cut', /S\s*\/?\s*I\s*[-_]?\s*(?:CUT|カット|締め?切?)|DOC(?:UMENT)?S?\s*[-_]?\s*CUT|書類\s*締め?切?|船積指示.{0,6}締/i],
    ['wh_cut', /倉庫.{0,8}(?:搬入|締め?切)|搬入\s*締め?切/],
    ['ft_end', /フリー\s*タイム|FREE\s*TIME|F\/T/i],
    ['pickup', /搬出\s*期限|引\s*取り?\s*期限|引き取り\s*期限|PICK\s*-?\s*UP/i],
    ['ret', /返却\s*期限|空\s*コン.{0,6}返却|EMPTY\s*RETURN|RETURN\s*DATE/i],
    ['etd', /\bETD\b|出港\s*予定|出港日|本船\s*出港|出発\s*予定|出航/i],
    ['eta', /\bETA\b|入港\s*予定|入港日|到着\s*予定|着\s*予定/i],
    ['deliv', /配送\s*(?:日|予定)|納品\s*(?:日|予定)|配達\s*(?:日|予定)|DELIVERY/i],
  ];
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  const DATE_RE = new RegExp([
    '(\\d{4})\\s*[-/.年]\\s*(\\d{1,2})\\s*[-/.月]\\s*(\\d{1,2})\\s*日?',                                         // 2026-12-05・2026/12/5・2026年12月5日
    '(?<![\\d/])(\\d{1,2})\\s*月\\s*(\\d{1,2})\\s*日',                                                         // 12月5日
    '(?<![\\d/.])(?<!\\d:)(\\d{1,2})\\s*/\\s*(\\d{1,2})(?![\\d/])',                                           // 12/5（「CY CUT:12/5」も。時刻の「10:12/5」は除く）
    '\\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\\.?\\s*(\\d{1,2})(?:st|nd|rd|th)?\\b',      // Dec 5
    '\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*[- ]\\s*(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\\b',  // 5 Dec・5-Dec
  ].join('|'), 'gi');
  const TIME_RE = /(?:^|[^\d])([01]?\d|2[0-3])\s*[:：]\s*([0-5]\d)(?!\d)|([01]?\d|2[0-3])\s*時(?:\s*([0-5]?\d)\s*分)?/;
  const valid = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
  // 年の無い日付は、今日にいちばん近い先の日（今日より 60 日以上前なら来年）
  function guessYear(m, d, today) {
    const ty = +today.slice(0, 4), t0 = Date.parse(today + 'T00:00:00Z');
    for (const y of [ty, ty + 1]) {
      if (!valid(y, m, d)) continue;
      const v = Date.UTC(y, m - 1, d);
      if (v >= t0 - 60 * 86400000) return y;
    }
    return valid(ty + 1, m, d) ? ty + 1 : null;
  }
  function findDates(s, today) {
    const out = []; let m; DATE_RE.lastIndex = 0;
    while ((m = DATE_RE.exec(s))) {
      let y = null, mo, d;
      if (m[1]) { y = +m[1]; mo = +m[2]; d = +m[3]; }
      else if (m[4]) { mo = +m[4]; d = +m[5]; }
      else if (m[6]) { mo = +m[6]; d = +m[7]; }
      else if (m[8]) { mo = MON[m[8].toLowerCase()]; d = +m[9]; }
      else if (m[10]) { mo = MON[m[11].toLowerCase()]; d = +m[10]; }
      if (!mo || !d) continue;
      if (y == null) y = guessYear(mo, d, today);
      if (!y || !valid(y, mo, d)) continue;
      out.push({ i: m.index, end: m.index + m[0].length, raw: m[0], v: y + '-' + pad(mo) + '-' + pad(d) });
    }
    return out;
  }
  const timeOf = s => { const m = TIME_RE.exec(s || ''); if (!m) return ''; return m[1] != null ? pad(+m[1]) + ':' + m[2] : pad(+m[3]) + ':' + pad(+(m[4] || 0)); };
  const SKIP_RE = /^(?:お世話|いつも|平素|よろしく|宜しく|何卒|以上|お疲れ|ご査収|取り急ぎ|引き続き|今後とも|ご不明|お手数|Best regards|Regards|Thanks|Thank you|Dear|Hi\b|Hello)/i;
  const INFO_RE = /^(?:本船|VSL|VESSEL|VOY|BKG|BOOKING|ブッキング|B\/?L|POL|POD|POR|仕向|船社|CNTR|コンテナ|件名|Subject|From|To|Cc|宛先|送信|差出人|TEL|FAX|〒|住所)(?![a-z])\s*[:：]?/i;
  const ACT_RE = /までに|迄に|お願い(?:いた|致)?します|お願いします|お願い申し上げ|ください|下さい|要手配|手配(?:を)?(?:お願い|します|ください)|ご確認|確認(?:を)?(?:お願い|します|ください)|送付|ご提出|提出|ご手配|ご準備|準備|ご連絡|予約|please|kindly|\bASAP\b|need to|must/i;
  const BULLET_RE = /^\s*(?:[・\-*●■□◆◇○▶>]|[①-⑳]|\d{1,2}[.)）]|\(\d{1,2}\)|（\d{1,2}）)\s*/;
  function taskName(line, dates) {
    let s = line;
    dates.slice().sort((a, b) => b.i - a.i).forEach(d => { s = s.slice(0, d.i) + s.slice(d.end); });
    s = s.replace(BULLET_RE, '')
      .replace(/[（(]\s*[月火水木金土日]\s*[)）]/g, '')
      .replace(/(?:[01]?\d|2[0-3])\s*[:：]\s*[0-5]\d/g, '')
      .replace(/(?:を|の)?(?:ご)?(?:手配|確認|準備|対応)?(?:を)?(?:何卒)?(?:よろしく)?お願い(?:いた|致)?し?ます.*$/, (m0) => /手配|確認|準備|対応/.test(m0) ? m0.replace(/(?:を)?(?:何卒)?(?:よろしく)?お願い.*$/, '').replace(/^を/, '') : '')
      .replace(/(?:して|を)?(?:ください|下さい)[。.!！]*$/, '')
      .replace(/^(?:までに|迄に)|(?:までに|迄に)/g, ' ')
      .replace(/\s*ご(送付|提出|手配|確認|準備|連絡)/g, '$1')
      .replace(/\s+(?:by|until|before|no later than)\s*[.,]?\s*$/i, '')
      .replace(/^[\s、,:：。.]+|[\s、,:：。.]+$/g, '')
      .replace(/\s{2,}/g, ' ');
    return s.slice(0, 40);
  }
  function opsParseTasks(text, today) {
    today = /^\d{4}-\d{2}-\d{2}$/.test(today || '') ? today : (window.opsImportApi ? window.opsImportApi.todayStr() : new Date().toISOString().slice(0, 10));
    const items = [], seen = new Set();
    const push = it => { const k = it.kind + '|' + it.type + '|' + it.name + '|' + it.date; if (seen.has(k)) return; seen.add(k); items.push(it); };
    String(text || '').replace(/\r\n?/g, '\n').split('\n').forEach((raw, ln) => {
      // 全角の数字・英字・記号（「ＣＹ　ＣＵＴ：１２／２７」）は半角にそろえてから読む。元の文（src）は貼ったまま（意地悪テスト 2026-12-24）
      const orig = raw.replace(/^\s*[>＞]+\s*/, '').trim();
      const line = orig.normalize('NFKC');
      if (!line || line.length > 200 || SKIP_RE.test(line) || /@|https?:\/\//i.test(line)) return;
      const dates = findDates(line, today);
      // 締め切りの言葉（同じ行に複数あれば、それぞれの後ろの日付）
      const hits = [];
      KW.forEach(([k, re]) => {
        const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'); let m;
        while ((m = g.exec(line))) { if (!hits.some(h => m.index < h.end && m.index + m[0].length > h.i)) hits.push({ k, i: m.index, end: m.index + m[0].length }); if (!m[0].length) g.lastIndex++; }
      });
      hits.sort((a, b) => a.i - b.i);
      if (hits.length) {
        hits.forEach((h, j) => {
          const next = hits[j + 1] ? hits[j + 1].i : line.length;
          let d = dates.find(x => x.i >= h.end && x.i < next);
          if (!d && hits.length === 1) d = dates.find(x => x.i < h.i) || dates[0];
          const seg = line.slice(h.i, next);
          const tm = timeOf(d ? line.slice(d.end, Math.min(next, d.end + 14)) : seg);
          push({ kind: 'deadline', type: h.k, name: '', date: d ? d.v : '', note: tm, src: orig, ln });
        });
        return;
      }
      // やること（「〜までに」「お願いします」など）
      if (INFO_RE.test(line.replace(BULLET_RE, ''))) return;
      if (!ACT_RE.test(line)) return;
      const name = taskName(line, dates);
      if (!name || name.length < 2) return;
      push({ kind: 'task', type: '', name, date: dates[0] ? dates[0].v : '', note: timeOf(line), src: orig, ln });
    });
    return items.slice(0, 40);
  }

  // ---------- ①b 手順書・顧客カルテの形（Gemini NotebookLM などの要約）を読む ----------
  //  「作業名：」「手順：」「注意点：」「範囲：」／「発生日：」「見出し：」「何が起きた：」… の欄を拾う。
  //  欄に当たらなかった行（作業・締め切りの部分）は rest で返し、opsParseTasks で読む
  const KB_FIELDS = [
    ['g', 'name', /^作業名$/], ['g', 'who', /^(?:だれが|誰が|担当)$/], ['g', 'steps', /^(?:手順|やり方)$/], ['g', 'notes', /^(?:注意点|注意)$/], ['g', 'scope', /^(?:範囲|出す範囲)$/],
    ['c', 'date', /^(?:発生日|日付)$/], ['c', 'kind', /^分類$/], ['c', 'title', /^見出し$/], ['c', 'what', /^(?:何が起きた|何が起きたか|状況)$/],
    ['c', 'how', /^(?:どう解決した|どう解決したか|対応|解決策)$/], ['c', 'next', /^(?:次回どうすれば良いか|次回どうすればよいか|次回どうするか|次回|改善案)$/], ['c', 'status', /^状態$/],
  ];
  const clean = l => String(l || '').replace(/\*\*|__/g, '').replace(/^\s*#{1,6}\s*/, '').replace(/^\s*[-*•・]\s+/, '').replace(/\s+$/, '');
  function kbField(line) {
    // 行頭の「・」「•」は空白なしでも外して欄を探す（「・作業名：搬入」・意地悪テスト 2026-12-25）
    const m = /^\s*([^:：]{1,14})\s*[:：]\s*(.*)$/.exec(String(line || '').replace(/^\s*[・•]\s*/, '')); if (!m) return null;
    const lab = m[1].replace(/[\s　【】\[\]]/g, '');
    const f = KB_FIELDS.find(x => x[2].test(lab)); return f ? { g: f[0], k: f[1], v: m[2].trim() } : null;
  }
  const blockOf = l => /ブロック\s*[1１]|作業と締め切り/.test(l) ? 't' : /ブロック\s*[2２]|手順書/.test(l) ? 'g' : /ブロック\s*[3３]|顧客カルテ/.test(l) ? 'c' : '';
  const CK = [['delay', /遅延|遅れ|スケジュール/], ['doc', /書類|手続/], ['cost', /費用|請求|料金/], ['cargo', /貨物|事故|破損/], ['comm', /連絡|手配/]];
  function opsParseKb(text, today) {
    today = /^\d{4}-\d{2}-\d{2}$/.test(today || '') ? today : new Date().toISOString().slice(0, 10);
    const guides = [], cases = [], rest = [];
    let mode = '', cur = null, fld = '';
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    lines.forEach(raw => {
      if (/^\s*[━─=＝\-]{4,}\s*$/.test(raw)) { cur = null; fld = ''; return; }
      const l = clean(raw), blk = /^\s*(?:[【\[▼■]|#|\*\*)/.test(raw) ? blockOf(l) : '';
      if (blk && !kbField(l)) { mode = blk; cur = null; fld = ''; return; }
      const f = kbField(l);
      if (f) {
        if (f.g === 'g' && (f.k === 'name' || !cur || cur.t !== 'g')) { cur = { t: 'g', name: '', who: '', steps: '', notes: '', scope: '' }; guides.push(cur); }
        else if (f.g === 'c' && (!cur || cur.t !== 'c' || ((f.k === 'date' || f.k === 'title') && cur[f.k]))) { cur = { t: 'c', date: '', kind: '', title: '', what: '', how: '', next: '', status: '' }; cases.push(cur); }
        mode = f.g === 'g' ? 'g' : 'c'; fld = f.k;
        cur[fld] = f.v; return;
      }
      if (cur && fld && (mode === 'g' || mode === 'c')) {
        if (!l.trim()) { if (fld === 'steps' || fld === 'notes' || fld === 'what' || fld === 'how' || fld === 'next') return; fld = ''; return; }
        cur[fld] = cur[fld] ? cur[fld] + '\n' + l.trim() : l.trim(); return;
      }
      if (mode === 'g' || mode === 'c') return;   // ブロック2・3の中の見出しなどは作業として読まない
      rest.push(raw);
    });
    const g2 = guides.map(g => {
      const sc = /お客様|顧客/.test(g.scope) ? 'c' : /協力|サブコン|業者/.test(g.scope) ? 's' : 'all';
      const who = /お客様|顧客|荷主/.test(g.who) ? 'extc' : /協力|サブコン|業者|船会社|乙仲/.test(g.who) ? 'exts' : '';
      return { name: g.name.trim().slice(0, 60), who, steps: g.steps.trim(), notes: g.notes.trim(), scope: sc, sv: '' };
    }).filter(g => g.name && (g.steps || g.notes));
    const c2 = cases.map(c => {
      const d = findDates(String(c.date || '').normalize('NFKC'), today)[0];   // 全角の日付も読む
      const kind = (CK.find(k => k[1].test(c.kind)) || ['other'])[0];
      const st = !/未|していない|できていない/.test(c.status) && /解決済|完了|済み/.test(c.status) ? 'resolved' : 'open';   // 「未完了」「未済み」は未解決
      return { date: d ? d.v : '', kind, title: c.title.trim().slice(0, 80), what: c.what.trim(), how: /^未解決[。．.]?$/.test(c.how.trim()) ? '' : c.how.trim(), next: c.next.trim(), status: st };
    }).filter(c => c.title && !/^(?:なし|無し|特になし|該当なし|不明)$/.test(c.title));
    return { guides: g2, cases: c2, rest: rest.join('\n') };
  }

  // ---------- 画面 ----------
  const S = { items: [], guides: [], cases: [], via: '', busy: false };
  const hasAny = () => !!(S.items.length || S.guides.length || S.cases.length);
  const nrm = v => String(v || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  function api() { return window.opsImportApi; }
  function ensureModal() {
    if ($('opiModal')) return;
    const ov = document.createElement('div');
    ov.id = 'opiModal'; ov.className = 'opi-overlay'; ov.hidden = true;
    ov.innerHTML = '<div class="opi-box" role="dialog" aria-modal="true" aria-labelledby="opiTitle">' +
      '<div class="opi-head"><b id="opiTitle">📥 メール・メモ・要約から取り込む</b><button type="button" class="opi-x" data-opi="close" aria-label="閉じる">✕</button></div>' +
      '<div class="opi-body" id="opiBody"></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', e => {
      if (e.target === ov) return close();
      const b = e.target.closest('[data-opi]'); if (!b) return;
      const a = b.dataset.opi;
      if (a === 'close') close();
      else if (a === 'rule') readRule();
      else if (a === 'ai') readAi();
      else if (a === 'back') { S.items = []; S.guides = []; S.cases = []; S.via = ''; paint(); }
      else if (a === 'apply') apply();
      else if (a === 'nbcopy') copyPrompt(b);
      else if (a === 'all') { const on = b.dataset.v === '1'; S.items.forEach(x => { x.on = on; }); paint(); }
    });
    ov.addEventListener('toggle', e => { if (e.target && e.target.id === 'opiNb') S.nbOpen = e.target.open; }, true);
    ov.addEventListener('change', e => {
      const gr = e.target.closest('[data-gk]'), cr = e.target.closest('[data-ck]');
      if (gr || cr) {
        const x = gr ? S.guides[+gr.dataset.gk] : S.cases[+cr.dataset.ck]; if (!x) return;
        const f = e.target.dataset.f; if (!f) return;
        x[f] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
        if (gr && (f === 'name' || f === 'scope' || f === 'sv')) { if (typeof x[f] === 'string' && f !== 'scope') x[f] = x[f].trim(); paint(); }
        else if (f === 'on') { (gr || cr).classList.toggle('is-off', !x.on); paintFoot(); }
        return;
      }
      const r = e.target.closest('[data-k]'); if (!r) return;
      const x = S.items[+r.dataset.k]; if (!x) return;
      const f = e.target.dataset.f;
      if (f === 'on') x.on = e.target.checked;
      else if (f === 'kt') { const v = e.target.value; if (v === 'task') { x.kind = 'task'; x.type = ''; } else { x.kind = 'deadline'; x.type = v; } paint(); }
      else if (f === 'name') x.name = e.target.value.trim();
      else if (f === 'date') x.date = e.target.value;
      else if (f === 'g') x.g = +e.target.value;
      if (f !== 'kt' && f !== 'on') paintTarget(+r.dataset.k);
      if (f === 'on') paintFoot();
    });
    window.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !$('opiModal') || $('opiModal').hidden || document.querySelector('.confirm-overlay')) return;
      e.stopPropagation(); e.__opsHandled = true; close();
    }, true);
  }
  function close() { const ov = $('opiModal'); if (ov) ov.hidden = true; S.items = []; S.guides = []; S.cases = []; S.via = ''; }
  function open() {
    const A = api(); if (!A || !A.cur() || A.readOnly()) { toast('いまは記録できません（見るだけ）', 'warn'); return; }
    ensureModal(); S.items = []; S.guides = []; S.cases = []; S.via = ''; S.text = '';
    if (A.loadGuides) A.loadGuides();
    $('opiModal').hidden = false; paint();
    const ta = $('opiText'); if (ta) ta.focus();
  }
  function kindSelect(x) {
    const A = api(), T = A.DL_TYPES;
    return '<select data-f="kt" aria-label="種類"><option value="task"' + (x.kind === 'task' ? ' selected' : '') + '>☑ 作業</option><optgroup label="📅 締め切り・予定日">' +
      Object.keys(T).map(k => '<option value="' + k + '"' + (x.kind === 'deadline' && x.type === k ? ' selected' : '') + '>' + esc(k === 'free' ? '（自由な名前の締め切り）' : T[k][0]) + '</option>').join('') + '</optgroup></select>';
  }
  // 足し先の説明（同じ種類の締め切りがあれば、その日付を入れる）
  function targetText(x) {
    const A = api(), st = A.cur().st;
    if (x.kind === 'task') return '新しい作業として追加' + (x.date ? '（期限 ' + A.md(x.date) + '）' : '');
    if (x.type === 'free') return '新しい締め切りとして追加';
    const same = A.dlOf(st).find(d => d.k === x.type && (d.g || 0) === (x.g || 0));
    if (!same) return '新しい締め切りとして追加';
    if (!same.d) return '「' + A.dlLabel(st, same) + '」に日付を入れる';
    if (same.d === x.date) return '「' + A.dlLabel(st, same) + '」と同じ日付（変わりません）';
    return '「' + A.dlLabel(st, same) + '」の日付を ' + A.md(same.d) + ' → ' + (x.date ? A.md(x.date) : '未定') + ' に変える';
  }
  function paintTarget(k) { const el = document.querySelector('#opiBody [data-k="' + k + '"] .opi-tg'); if (el) el.textContent = targetText(S.items[k]); }
  function paintFoot() {
    const n = [S.items, S.guides, S.cases].reduce((a, l) => a + l.filter(x => x.on).length, 0), b = document.querySelector('#opiBody [data-opi="apply"]');
    if (b) { b.textContent = S.busy ? '取り込んでいます…' : n + ' 件を取り込む'; b.disabled = !n || S.busy; }
  }
  // ---- 手順書（やり方）の行 ----
  const stepNames = () => { const A = api(); return (A.cur() ? A.cur().st.s : []).map(x => A.stripLeg(x.l)).filter((v, i, a) => v && a.indexOf(v) === i); };
  const stepExists = name => stepNames().some(v => nrm(v) === nrm(name));
  function gKey(g, kind) { return api().guideKeyFor({ l: g.name, sv: g.sv }, g.scope, kind); }
  function guideTarget(g) {
    const A = api();
    if (!g.name) return '作業名を入れてください';
    if (g.scope === 's' && !g.sv) return 'サブコン名を入れてください（このサブコンが相手の作業に出ます）';
    const k1 = gKey(g, ''), k2 = gKey(g, 'n');
    if (!k1) return 'この範囲は選べません';
    const add = (k, t, v) => !v ? '' : (A.guide(k) && A.guide(k).body ? t + 'を書き足す' : t + 'を新しく保存');
    const where = g.scope === 'all' ? '「' + g.name + '」という名前の作業すべて' : g.scope === 'c' ? 'お客様「' + A.guideScopeName({ l: g.name }, 'c') + '」の「' + g.name + '」' : 'サブコン「' + g.sv + '」が相手の「' + g.name + '」';
    return [add(k1, '手順', g.steps), add(k2, '注意点', g.notes)].filter(Boolean).join('・') + ' → ' + where + 'に出ます' + (stepExists(g.name) ? '' : '（このチェックリストに同じ名前の作業はありません）');
  }
  function guideRowHtml(g, k) {
    const A = api(), cust = A.curCustomer ? A.canonName('customer', A.curCustomer()) : '';
    const opt = (v, t, dis) => '<option value="' + v + '"' + (g.scope === v ? ' selected' : '') + (dis ? ' disabled' : '') + '>' + esc(t) + '</option>';
    return '<li class="opi-row opi-kb' + (g.on ? '' : ' is-off') + '" data-gk="' + k + '">' +
      '<label class="opi-ck"><input type="checkbox" data-f="on"' + (g.on ? ' checked' : '') + ' aria-label="取り込む"></label>' +
      '<div class="opi-main"><div class="opi-line"><span class="opi-tag is-g">📖 手順書</span>' +
        '<input type="text" data-f="name" class="opi-name" maxlength="60" list="opiStepList" value="' + esc(g.name) + '" placeholder="作業名" aria-label="作業名">' +
        '<select data-f="scope" aria-label="出す範囲">' + opt('all', 'チーム共通') + opt('c', cust ? cust + 'だけ' : 'お客様だけ（お客様が未設定）', !cust) + opt('s', 'サブコンだけ') + '</select>' +
        (g.scope === 's' ? '<input type="text" data-f="sv" class="opi-name opi-sv" list="opiSvList" value="' + esc(g.sv) + '" placeholder="サブコン名" aria-label="サブコン名">' : '') + '</div>' +
      '<label class="opi-fl"><span>手順</span><textarea data-f="steps" rows="3">' + esc(g.steps) + '</textarea></label>' +
      '<label class="opi-fl"><span>注意点</span><textarea data-f="notes" rows="2">' + esc(g.notes) + '</textarea></label>' +
      '<small class="opi-tg">' + esc(guideTarget(g)) + '</small>' +
      (g.name && !stepExists(g.name) ? '<label class="opi-sub"><input type="checkbox" data-f="addstep"' + (g.addstep ? ' checked' : '') + '> このチェックリストに作業「' + esc(g.name) + '」も追加する</label>' : '') +
      '</div></li>';
  }
  // ---- 顧客カルテの行 ----
  function caseRowHtml(c, k) {
    const K = window.CC_KINDS || { other: { label: 'その他', icon: '📌' } };
    const ta = (f, lab) => '<label class="opi-fl"><span>' + lab + '</span><textarea data-f="' + f + '" rows="2">' + esc(c[f]) + '</textarea></label>';
    return '<li class="opi-row opi-kb' + (c.on ? '' : ' is-off') + '" data-ck="' + k + '">' +
      '<label class="opi-ck"><input type="checkbox" data-f="on"' + (c.on ? ' checked' : '') + ' aria-label="取り込む"></label>' +
      '<div class="opi-main"><div class="opi-line"><span class="opi-tag is-c">🗂 顧客カルテ</span>' +
        '<input type="text" data-f="cust" class="opi-name" list="custSuggestions" value="' + esc(c.cust) + '" placeholder="お客様" aria-label="お客様">' +
        '<input type="date" data-f="date" class="opi-date" value="' + esc(c.date) + '" aria-label="発生日">' +
        '<select data-f="kind" aria-label="分類">' + Object.keys(K).map(x => '<option value="' + x + '"' + (c.kind === x ? ' selected' : '') + '>' + esc(K[x].icon + ' ' + K[x].label) + '</option>').join('') + '</select>' +
        '<select data-f="status" aria-label="状態"><option value="open"' + (c.status === 'resolved' ? '' : ' selected') + '>未解決</option><option value="resolved"' + (c.status === 'resolved' ? ' selected' : '') + '>解決済み</option></select></div>' +
      '<label class="opi-fl"><span>見出し</span><input type="text" data-f="title" maxlength="80" value="' + esc(c.title) + '"></label>' +
      ta('what', '何が起きた') + ta('how', 'どう解決した') + ta('next', '次回どうするか') +
      '<small class="opi-tg">' + (c.cust ? 'お客様「' + esc(c.cust) + '」の顧客カルテに記録' + (c.ref ? '（案件 ' + esc(c.ref) + '）' : '') : 'お客様を入れてください') + '</small></div></li>';
  }
  // Gemini NotebookLM などに渡すプロンプト（要約をこの画面で読める形にしてもらう）
  const NB_PROMPT = "あなたはフォワーディング会社の業務アシスタントです。\n読み込んだメールのやりとり（PDF）だけを根拠にして、次の3つのブロックを書いてください。\n資料に書かれていないことは推測で埋めず「不明」と書いてください。\n日付はすべて「2026-12-05」の形（年・月・日を数字）で書いてください。\n\n━━━━━━━━━━━━━━━━\n【ブロック1：作業と締め切り】\n（社内システムに貼り付けて読み込ませます。下の形を必ず守ってください）\n\n▼締め切り（1行に1つ。言葉は次のものだけを使う）\n使ってよい言葉：CY OPEN／CY CUT／CFS CUT／SI CUT／VGM CUT／倉庫搬入締め切り／フリータイム／搬出期限／返却期限／ETD／ETA／配送日\n書き方：「言葉：日付　メモ」\n例）\nCY CUT：2026-12-05　12:00まで\nSI CUT：2026-12-04\nETD：2026-12-08　本船 ONE HARMONY 012E\n\n▼やること（1行に1つ。必ず「〜までに」か「〜してください」で終える）\n例）\n・インボイスとパッキングリストを 2026-12-03 までに送付してください\n・通関書類の原本を 2026-12-06 までに手配してください\n\n━━━━━━━━━━━━━━━━\n【ブロック2：手順書の材料】\nこのやりとりから分かった「次も同じ作業をするときに役立つこと」を、作業ごとに書いてください。\n\n作業名：（例：ブッキング依頼）\nだれが：自社／お客様／協力会社（社名は書かず役割だけ）\n手順：番号つきで3〜6行\n注意点：失敗しやすい点・確認すべき点を1〜3行\n範囲：チーム共通／このお客様だけ／この協力会社だけ　のどれか\n\n━━━━━━━━━━━━━━━━\n【ブロック3：顧客カルテ（予定外のことが起きたときだけ）】\n遅れ・書類の不備・費用のもめごと・貨物の事故・連絡の行き違いなど、予定外のことがあった場合だけ書いてください。無ければ「なし」。\n\n発生日：\n分類：遅延／書類／費用・請求／貨物・事故／連絡・手配／その他　のどれか\n見出し：（20字以内）\n何が起きた：\nどう解決した：（未解決なら「未解決」）\n次回どうすれば良いか：（ルールとして残せる一文で）\n状態：未解決／解決済み\n\n━━━━━━━━━━━━━━━━\n注意：\n・挨拶、署名、電話番号、メールアドレスは書かないでください。\n・ブロック2・3では、個人の名前は書かず「お客様の担当者」「船会社」のように役割で書いてください。\n・最後に「資料から読み取れなかったこと」を箇条書きで添えてください。";
  window.opsNbPrompt = NB_PROMPT;
  async function copyPrompt(btn) {
    let ok = false;
    try { await navigator.clipboard.writeText(NB_PROMPT); ok = true; } catch (e) {
      try { const t = document.createElement('textarea'); t.value = NB_PROMPT; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); ok = document.execCommand('copy'); t.remove(); } catch (e2) {}
    }
    toast(ok ? '📋 プロンプトをコピーしました。NotebookLM のチャットに貼り付けてください' : 'コピーできませんでした。プロンプトの文を選んでコピーしてください', ok ? 'success' : 'warn', 5000);
    if (ok && btn) { btn.textContent = '✓ コピーしました'; setTimeout(() => { if (btn.isConnected) btn.textContent = '📋 プロンプトをコピー'; }, 2500); }
  }
  function paint() {
    const A = api(); if (!A || !A.cur()) return close();
    const two = A.legs() > 1;
    let h = '';
    if (!hasAny()) {
      const prev = S.text || '';
      h += '<p class="opi-note">メール・メモを貼り付けて読むと、CY カット・SI カット・ETD などの<b>締め切り</b>と、「〜までに」「お願いします」などの<b>やること</b>を拾います。Gemini NotebookLM などの要約で「作業名：／手順：／注意点：／範囲：」「発生日：／見出し：／何が起きた：／どう解決した：／次回どうすれば良いか：」の形があれば、<b>手順書</b>と<b>顧客カルテ</b>にも取り込めます。読んだあとに確かめてから足すので、そのまま入ることはありません。</p>' +
        '<details class="opi-nb" id="opiNb"' + (S.nbOpen ? ' open' : '') + '><summary>📋 Gemini NotebookLM に渡すプロンプト（要約をこの画面で読める形にする）</summary>' +
          '<ol class="opi-nb-steps"><li>関係するメールのやりとりを PDF にして NotebookLM のソースに入れる</li><li>下のプロンプトをコピーして NotebookLM のチャットに貼る</li><li>返ってきた答えを全部コピーして、下の欄に貼り付けて［🔍 決まりで読む］</li></ol>' +
          '<div class="opi-acts"><button type="button" class="opi-btn" data-opi="nbcopy">📋 プロンプトをコピー</button><small>社名・人名は役割で書くよう頼んでいます。中身は NotebookLM（Google）で処理されます</small></div>' +
          '<pre class="opi-nb-pre" tabindex="0">' + esc(NB_PROMPT) + '</pre></details>' +
        '<textarea id="opiText" class="opi-text" rows="10" placeholder="例）\nCY CUT：12/5 12:00\nSI CUT：12/4\nETD：12/8\n・インボイスを 12/3 までにご送付ください">' + esc(prev) + '</textarea>' +
        '<div class="opi-acts"><button type="button" class="opi-btn opi-btn-pri" data-opi="rule">🔍 決まりで読む</button><small>このブラウザの中だけで読みます（外部に送りません）</small></div>' +
        '<div class="opi-acts"><button type="button" class="opi-btn" data-opi="ai">🤖 AI で読む</button><small>書き方がばらばらで決まりで読めないとき。社名・人名・連絡先を伏せた文を、確認してから外部の AI（Claude）に送ります</small></div>';
    } else {
      h += '<p class="opi-note">' + (S.via === 'ai' ? '🤖 AI が読んだ結果です。まちがえていることがあるので、日付は元の文と見比べてください。' : '🔍 決まりで読んだ結果です。') + '中身を確かめて、取り込むものにチェックを入れてください。' + (S.via === 'ai' ? '<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a>' : '') + '</p>';
      if (S.items.length) h += '<h4 class="opi-sh">☑ 作業・締め切り <small>' + S.items.length + '件</small></h4>' +
        '<div class="opi-tools"><button type="button" class="opi-link" data-opi="all" data-v="1">すべて選ぶ</button><button type="button" class="opi-link" data-opi="all" data-v="0">すべて外す</button></div>' +
        '<ul class="opi-list">' + S.items.map((x, k) =>
          '<li class="opi-row' + (x.on ? '' : ' is-off') + '" data-k="' + k + '">' +
            '<label class="opi-ck"><input type="checkbox" data-f="on"' + (x.on ? ' checked' : '') + ' aria-label="追加する"></label>' +
            '<div class="opi-main"><div class="opi-line">' + kindSelect(x) +
              (x.kind === 'task' || x.type === 'free' ? '<input type="text" data-f="name" class="opi-name" maxlength="60" value="' + esc(x.name) + '" placeholder="名前" aria-label="名前">' : '') +
              '<input type="date" data-f="date" class="opi-date" value="' + esc(x.date) + '" aria-label="日付">' +
              (two && x.kind === 'deadline' ? '<select data-f="g" aria-label="往路・復路"><option value="0"' + (x.g ? '' : ' selected') + '>往路</option><option value="1"' + (x.g ? ' selected' : '') + '>復路</option></select>' : '') +
            '</div>' +
            '<small class="opi-tg">' + esc(targetText(x)) + '</small>' +
            (x.note ? '<small class="opi-nt">メモ：' + esc(x.note) + '</small>' : '') +
            (x.src ? '<small class="opi-src">元の文：' + esc(x.src) + '</small>' : '') + '</div></li>').join('') + '</ul>';
      if (S.guides.length) h += '<h4 class="opi-sh">📖 手順書（作業カードの「やり方」） <small>' + S.guides.length + '件・チームで共有</small></h4><ul class="opi-list">' + S.guides.map(guideRowHtml).join('') + '</ul>' +
        '<datalist id="opiStepList">' + stepNames().map(v => '<option value="' + esc(v) + '">').join('') + '</datalist>' +
        '<datalist id="opiSvList">' + (A.svCandidates ? A.svCandidates() : []).map(v => '<option value="' + esc(v) + '">').join('') + '</datalist>';
      if (S.cases.length) h += '<h4 class="opi-sh">🗂 顧客カルテ <small>' + S.cases.length + '件・社内専用</small></h4><ul class="opi-list">' + S.cases.map(caseRowHtml).join('') + '</ul>';
      h += '<div class="opi-foot"><button type="button" class="opi-link" data-opi="back">← 読み直す</button><button type="button" class="opi-btn opi-btn-pri" data-opi="apply"></button></div>';
    }
    $('opiBody').innerHTML = h;
    if (hasAny()) paintFoot();
  }
  function textNow() { const ta = $('opiText'); S.text = ta ? ta.value : (S.text || ''); return S.text; }
  function setItems(list, via, kb) {
    S.via = via;
    const A = api(), cust = A.curCustomer ? A.canonName('customer', A.curCustomer()) : '', ref = A.curRef ? A.curRef() : '';
    kb = kb || { guides: [], cases: [] };
    S.guides = kb.guides.map(g => Object.assign({}, g, { scope: g.scope === 'c' && !cust ? 'all' : g.scope, on: true, addstep: false }));
    S.cases = kb.cases.map(c => Object.assign({}, c, { cust, ref, on: true }));
    S.items = list.map(x => ({ kind: x.kind === 'deadline' ? 'deadline' : 'task', type: x.kind === 'deadline' ? (x.type || 'free') : '', name: x.name || '', date: x.date || '', note: x.note || '', src: x.src || '', g: 0, on: !!(x.date || x.kind === 'task') }));
    paint();
  }
  function readRule() {
    const t = textNow();
    if (!t.trim()) { toast('メール・メモを貼り付けてください', 'warn'); return; }
    const kb = opsParseKb(t, api().todayStr());
    const list = opsParseTasks(kb.rest, api().todayStr());
    if (!list.length && !kb.guides.length && !kb.cases.length) { toast('締め切り・やること・手順書・顧客カルテを見つけられませんでした。「🤖 AI で読む」も使えます', 'warn', 6000); return; }
    setItems(list, 'rule', kb);
  }
  function maskText(t) {
    if (typeof window.eiAiMask === 'function') return window.eiAiMask(t);
    return String(t).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<mail>').replace(/https?:\/\/\S+/gi, '<url>').replace(/(\S{1,20})\s*(様|殿|御中)/g, '<宛名>$2');
  }
  async function readAi() {
    if (S.busy) return;
    const t = textNow();
    if (!t.trim()) { toast('メール・メモを貼り付けてください', 'warn'); return; }
    if (typeof window.aiOcrPost !== 'function') { toast('AI 読み取りの部品が読み込まれていません', 'warn'); return; }
    const st = typeof window.aiOcrStatus === 'function' ? await window.aiOcrStatus(false) : null;
    if (!st || !st.ready) { toast('🤖 ' + ((typeof window.aiOcrStatusText === 'function' && window.aiOcrStatusText(st)) || 'AI 読み取りはまだ使えません（準備中）'), 'warn', 7000); return; }
    const kb = opsParseKb(t, api().todayStr());
    if (!kb.rest.trim() && (kb.guides.length || kb.cases.length)) { setItems([], 'rule', kb); toast('手順書・顧客カルテの形を決まりで読みました（AI には送っていません）', 'info', 5000); return; }
    const masked = maskText(kb.rest).slice(0, 20000);
    const box = document.createElement('div');
    box.className = 'ei-ai-preview';
    box.innerHTML = '<div class="ei-ai-pv-h">送る文（社名・人名・連絡先は伏せてあります。日付は読み取りのため残します）</div><pre></pre>' +
      '<label class="ei-ai-ok"><input type="checkbox" class="ei-ai-ck"> 社内の決まり・お客様やサブコンとの約束で、この文を外部に送ってよいことを確認した</label>';
    box.querySelector('pre').textContent = masked;
    if (typeof window.aiUsageLoad === 'function') {
      const sum = await window.aiUsageLoad(false);
      const hh = typeof window.aiUsageHtml === 'function' ? window.aiUsageHtml(sum) : '';
      if (hh) box.insertAdjacentHTML('beforeend', '<div class="ei-ai-cost">' + hh + '</div>');
    }
    box.insertAdjacentHTML('beforeend', '<p class="ai-safe-note">AI の読み取りはまちがえることがあります。足す前に、日付と作業の中身を元の文と見比べてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></p>');   // ⚠ AI を使うときの注意
    const go = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: '文を AI で読みますか？', lines: ['次の文を外部の AI（Claude）に送ります。伏せ忘れがあれば「やめる」を押し、貼り付けた文を直してください。'], content: box, okLabel: 'AI で読む（外部に送る）' })
      : confirm('外部の AI に送りますか？');
    if (!go) return;
    if (!box.querySelector('.ei-ai-ck').checked) { toast('送る前の確認にチェックを入れてください（送っていません）', 'warn'); return; }
    S.busy = true; toast('🤖 AI が読み取っています…', 'info', 4000);
    let r = null;
    try { r = await window.aiOcrPost({ action: 'readTasks', text: masked, today: api().todayStr() }); } finally { S.busy = false; }
    const costTxt = (r && r.usage && typeof window.aiUsageText === 'function') ? '　' + window.aiUsageText(r.usage) : '';
    if (r && r.usage && typeof window.aiUsageDirty === 'function') window.aiUsageDirty();
    if (!r || !r.ok) { toast('⚠️ ' + ((r && r.message) || 'AI で読み取れませんでした') + costTxt, 'warn', 7000); return; }
    const list = (r.items || []).filter(x => x && (x.kind === 'deadline' || x.kind === 'task'));
    if (!list.length && !kb.guides.length && !kb.cases.length) { toast('締め切り・やることは見つかりませんでした' + costTxt, 'warn', 7000); return; }
    if (!$('opiModal') || $('opiModal').hidden) return;
    setItems(list, 'ai', kb);
    toast('🤖 AI が ' + list.length + ' 件を読みました。日付を確かめてから足してください' + costTxt, 'success', 7000);
  }
  async function apply() {
    const A = api(), cur = A && A.cur();
    if (!cur || A.readOnly()) { toast('いまは記録できません（見るだけ）', 'warn'); return; }
    if (S.busy) return;
    const st = A.ensureDl(cur.st), now = new Date().toISOString();
    let nd = 0, nt = 0;
    S.items.filter(x => x.on).forEach(x => {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? x.date : '';
      if (x.kind === 'task') {
        const name = (x.name || '').trim(); if (!name) return;
        st.s.push({ id: A.newId(), l: name.slice(0, 60), d: false, at: '', by: '', due: date, dueAt: date ? now : undefined });
        nt++; return;
      }
      const g = x.g || 0;
      let dl = x.type === 'free' ? null : st.dl.find(d => d.k === x.type && (d.g || 0) === g);
      if (!dl) {
        if (x.type === 'free' && !(x.name || '').trim()) return;
        dl = { id: 'd' + A.newId().slice(1), k: x.type, l: x.type === 'free' ? x.name.trim().slice(0, 60) : '', d: '', note: '', g };
        st.dl.push(dl);
        // ひな形の作業で、まだ締め切りとつないでいないものをつなぐ
        const two = A.legs() > 1;
        st.s.forEach(s => { if (s.dk) return; const m = A.DL_STEP.find(r => r[0].test(A.stripLeg(s.l))); if (m && m[1] === x.type && (two ? A.legOf(s.l) : 0) === g) s.dk = dl.id; });
      }
      if (date) { dl.d = date; dl.dAt = now; delete dl.cx; st.s.forEach(s => { if (s.dk === dl.id) { s.due = date; s.dueAt = now; } }); }
      if (x.note) dl.note = dl.note ? (dl.note.includes(x.note) ? dl.note : dl.note + ' / ' + x.note) : x.note;
      nd++;
    });
    // 手順書：作業も足すもの
    S.guides.filter(x => x.on && x.addstep && x.name && !stepExists(x.name)).forEach(x => {
      st.s.push({ id: A.newId(), l: x.name.slice(0, 60), d: false, at: '', by: '', due: '', k: x.who || '', sv: x.scope === 's' ? x.sv : undefined }); nt++;
    });
    st.s.forEach(s => { if (s.dueAt === undefined) delete s.dueAt; if (s.sv === undefined) delete s.sv; });
    // 手順書（やり方）と顧客カルテはサーバーへ
    const gs = S.guides.filter(x => x.on), cs = S.cases.filter(x => x.on);
    if (!nd && !nt && !gs.length && !cs.length) { toast('取り込むものがありません', 'warn'); return; }
    for (const g of gs) { if (!g.name) { toast('手順書の作業名を入れてください', 'warn'); return; } if (g.scope === 's' && !g.sv) { toast('手順書「' + g.name + '」のサブコン名を入れてください', 'warn'); return; } }
    for (const c of cs) { if (!c.cust) { toast('顧客カルテのお客様を入れてください', 'warn'); return; } if (!c.title) { toast('顧客カルテの見出しを入れてください', 'warn'); return; } }
    if (cs.length && typeof window.ccSave !== 'function') { toast('顧客カルテの機能が読み込まれていません', 'warn'); return; }
    S.busy = true; paintFoot();
    let ng = 0, nc = 0; const errs = [];
    try {
      for (const g of gs) {
        for (const [kind, val] of [['', g.steps], ['n', g.notes]]) {
          const v = String(val || '').trim(); if (!v) continue;
          const key = gKey(g, kind); if (!key) continue;
          const old = A.guide(key), ob = old && old.body ? String(old.body).trim() : '';
          if (ob && ob.includes(v)) continue;
          const body = ob ? ob + '\n' + v : v;
          const r = await A.guideUpsert(key, A.guideLabel(g.name, g.scope, kind, g.scope === 's' ? g.sv : A.guideScopeName({ l: g.name }, g.scope)), body.slice(0, 4000));
          if (r && r.error) errs.push('手順書「' + g.name + '」：' + (r.error.message || '保存できません'));
          else ng++;
        }
      }
      for (const c of cs) {
        const r = await window.ccSave({ customer: c.cust, occurred_on: /^\d{4}-\d{2}-\d{2}$/.test(c.date) ? c.date : A.todayStr(), kind: c.kind || 'other', ref: c.ref || '',
          title: c.title.slice(0, 80), situation: c.what || '', action: c.how || '', improvement: c.next || '', subcon: '', contact: '', status: c.status === 'resolved' ? 'resolved' : 'open' }, { silent: true });
        if (r === false || (r && r.error)) errs.push('顧客カルテ「' + c.title + '」：' + ((r && r.error && r.error.message) || '保存できません'));
        else nc++;
      }
    } finally { S.busy = false; }
    const via = S.via === 'ai' ? 'AI' : '決まり';
    const parts = [nd ? '締め切り ' + nd + ' 件' : '', nt ? '作業 ' + nt + ' 件' : '', ng ? '手順書 ' + ng + ' 件' : '', nc ? '顧客カルテ ' + nc + ' 件' : ''].filter(Boolean);
    if (errs.length) { paintFoot(); toast('⚠️ ' + errs.join(' / '), 'warn', 9000); if (!parts.length) return; }
    close();
    if (nd) cur.dlOpen = true;
    if (nd || nt) A.commit('📥 業務：メール・メモから（' + via + 'で読む）' + parts.join('・') + 'を取り込み');
    else A.render();
    if (parts.length) toast('📥 ' + parts.join('・') + 'を取り込みました', 'success');
  }

  window.opsParseTasks = opsParseTasks;
  window.opsParseKb = opsParseKb;
  window.opsImportOpen = open;
  window.opsImportClose = close;
})();
