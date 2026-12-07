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
    '(?<![\\d/.:])(\\d{1,2})\\s*/\\s*(\\d{1,2})(?![\\d/])',                                                    // 12/5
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
      const line = raw.replace(/^\s*>+\s*/, '').trim();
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
          push({ kind: 'deadline', type: h.k, name: '', date: d ? d.v : '', note: tm, src: line, ln });
        });
        return;
      }
      // やること（「〜までに」「お願いします」など）
      if (INFO_RE.test(line.replace(BULLET_RE, ''))) return;
      if (!ACT_RE.test(line)) return;
      const name = taskName(line, dates);
      if (!name || name.length < 2) return;
      push({ kind: 'task', type: '', name, date: dates[0] ? dates[0].v : '', note: timeOf(line), src: line, ln });
    });
    return items.slice(0, 40);
  }

  // ---------- 画面 ----------
  const S = { items: [], via: '', busy: false };
  function api() { return window.opsImportApi; }
  function ensureModal() {
    if ($('opiModal')) return;
    const ov = document.createElement('div');
    ov.id = 'opiModal'; ov.className = 'opi-overlay'; ov.hidden = true;
    ov.innerHTML = '<div class="opi-box" role="dialog" aria-modal="true" aria-labelledby="opiTitle">' +
      '<div class="opi-head"><b id="opiTitle">📥 メール・メモから作業・締め切りを追加</b><button type="button" class="opi-x" data-opi="close" aria-label="閉じる">✕</button></div>' +
      '<div class="opi-body" id="opiBody"></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', e => {
      if (e.target === ov) return close();
      const b = e.target.closest('[data-opi]'); if (!b) return;
      const a = b.dataset.opi;
      if (a === 'close') close();
      else if (a === 'rule') readRule();
      else if (a === 'ai') readAi();
      else if (a === 'back') { S.items = []; S.via = ''; paint(); }
      else if (a === 'apply') apply();
      else if (a === 'all') { const on = b.dataset.v === '1'; S.items.forEach(x => { x.on = on; }); paint(); }
    });
    ov.addEventListener('change', e => {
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
  function close() { const ov = $('opiModal'); if (ov) ov.hidden = true; S.items = []; S.via = ''; }
  function open() {
    const A = api(); if (!A || !A.cur() || A.readOnly()) { toast('いまは記録できません（見るだけ）', 'warn'); return; }
    ensureModal(); S.items = []; S.via = ''; S.text = '';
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
    const n = S.items.filter(x => x.on).length, b = document.querySelector('#opiBody [data-opi="apply"]');
    if (b) { b.textContent = n + ' 件を追加'; b.disabled = !n; }
  }
  function paint() {
    const A = api(); if (!A || !A.cur()) return close();
    const two = A.legs() > 1;
    let h = '';
    if (!S.items.length) {
      const prev = S.text || '';
      h += '<p class="opi-note">メール・メモを貼り付けて読むと、CY カット・SI カット・ETD などの<b>締め切り</b>と、「〜までに」「お願いします」などの<b>やること</b>を拾います。読んだあとに確かめてから足すので、そのまま入ることはありません。</p>' +
        '<textarea id="opiText" class="opi-text" rows="10" placeholder="例）\nCY CUT：12/5 12:00\nSI CUT：12/4\nETD：12/8\n・インボイスを 12/3 までにご送付ください">' + esc(prev) + '</textarea>' +
        '<div class="opi-acts"><button type="button" class="opi-btn opi-btn-pri" data-opi="rule">🔍 決まりで読む</button><small>このブラウザの中だけで読みます（外部に送りません）</small></div>' +
        '<div class="opi-acts"><button type="button" class="opi-btn" data-opi="ai">🤖 AI で読む</button><small>書き方がばらばらで決まりで読めないとき。社名・人名・連絡先を伏せた文を、確認してから外部の AI（Claude）に送ります</small></div>';
    } else {
      h += '<p class="opi-note">' + (S.via === 'ai' ? '🤖 AI が読んだ結果です。' : '🔍 決まりで読んだ結果です。') + '日付・種類を確かめて、足すものにチェックを入れてください。</p>' +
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
            (x.src ? '<small class="opi-src">元の文：' + esc(x.src) + '</small>' : '') + '</div></li>').join('') + '</ul>' +
        '<div class="opi-foot"><button type="button" class="opi-link" data-opi="back">← 読み直す</button><button type="button" class="opi-btn opi-btn-pri" data-opi="apply"></button></div>';
    }
    $('opiBody').innerHTML = h;
    if (S.items.length) paintFoot();
  }
  function textNow() { const ta = $('opiText'); S.text = ta ? ta.value : (S.text || ''); return S.text; }
  function setItems(list, via) {
    S.via = via;
    S.items = list.map(x => ({ kind: x.kind === 'deadline' ? 'deadline' : 'task', type: x.kind === 'deadline' ? (x.type || 'free') : '', name: x.name || '', date: x.date || '', note: x.note || '', src: x.src || '', g: 0, on: !!(x.date || x.kind === 'task') }));
    paint();
  }
  function readRule() {
    const t = textNow();
    if (!t.trim()) { toast('メール・メモを貼り付けてください', 'warn'); return; }
    const list = opsParseTasks(t, api().todayStr());
    if (!list.length) { toast('締め切り・やることを見つけられませんでした。「🤖 AI で読む」も使えます', 'warn', 6000); return; }
    setItems(list, 'rule');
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
    const masked = maskText(t).slice(0, 20000);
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
    if (!list.length) { toast('締め切り・やることは見つかりませんでした' + costTxt, 'warn', 7000); return; }
    if (!$('opiModal') || $('opiModal').hidden) return;
    setItems(list, 'ai');
    toast('🤖 AI が ' + list.length + ' 件を読みました。日付を確かめてから足してください' + costTxt, 'success', 7000);
  }
  function apply() {
    const A = api(), cur = A && A.cur();
    if (!cur || A.readOnly()) { toast('いまは記録できません（見るだけ）', 'warn'); return; }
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
    st.s.forEach(s => { if (s.dueAt === undefined) delete s.dueAt; });
    if (!nd && !nt) { toast('足すものがありません', 'warn'); return; }
    const via = S.via === 'ai' ? 'AI' : '決まり';
    close();
    if (nd) cur.dlOpen = true;
    A.commit('📥 業務：メール・メモから（' + via + 'で読む）' + [nd ? '締め切り ' + nd + ' 件' : '', nt ? '作業 ' + nt + ' 件' : ''].filter(Boolean).join('・') + 'を追加');
    toast('📥 ' + [nd ? '締め切り ' + nd + ' 件' : '', nt ? '作業 ' + nt + ' 件' : ''].filter(Boolean).join('・') + 'を追加しました', 'success');
  }

  window.opsParseTasks = opsParseTasks;
  window.opsImportOpen = open;
  window.opsImportClose = close;
})();
