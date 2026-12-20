/* ✉ メールを書く欄を Outlook に近づける（2026-12・ユーザーの選択「操作感＋書式（両方）」）
 *   ops-mail.js の書く欄（compHtml）が使う部品だけをここに置く。
 *   ・書式：道具の帯（太字・斜体・下線・取り消し線・文字の大きさ・文字の色・蛍光ペン・箇条書き・番号・字下げ・リンク・書式を消す・元に戻す）
 *           本文は contenteditable の .omc-ed（data-cf="body"）。document.execCommand を使う（どのブラウザでも動く）
 *   ・貼り付け：Excel・Outlook・ウェブの表や書式はそのまま（危ない書き込み・画像は取り除く＝sanitize）
 *   ・文字だけの版：htmlToText（送るメールの text と、チャットに残す本文）
 *   ・宛先・CC・BCC の札（chipField）：Enter・「,」「;」・空白・Tab・焦点が外れたときに札にする。Backspace で最後の札を戻す。
 *   送るとき・サーバー（ops-mail-send の logic.ts sanitizeHtml）でも同じ決まりでもう一度きれいにする。
 *   窓口：window.OpsMailEditor
 */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---- 危ない書き込みを取り除く（サーバーの sanitizeHtml と同じ決まり）----
  const TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'sub', 'sup', 'br', 'p', 'div', 'span', 'font', 'ul', 'ol', 'li', 'a', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'hr', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col', 'pre', 'code']);
  const DROP = new Set(['script', 'style', 'head', 'title', 'meta', 'link', 'iframe', 'object', 'embed', 'noscript', 'template', 'svg', 'math', 'form', 'input', 'button', 'select', 'textarea', 'img', 'video', 'audio', 'canvas', 'base', 'frame', 'frameset', 'xml']);
  const CSS = new Set(['color', 'background-color', 'font-size', 'font-weight', 'font-style', 'font-family', 'text-decoration', 'text-align', 'vertical-align', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-collapse', 'padding', 'padding-left', 'margin-left', 'width', 'white-space']);
  const cssOk = v => /^[#a-z0-9 .,%()'"\-_　-ヿ一-鿿＀-￯]*$/i.test(v) && !/url\s*\(|expression|javascript|@import|\\/i.test(v);
  function cleanStyle(s) {
    return String(s || '').split(';').map(d => {
      const i = d.indexOf(':'); if (i < 0) return '';
      const k = d.slice(0, i).trim().toLowerCase(), v = d.slice(i + 1).trim().replace(/\s*!important$/i, '');
      return CSS.has(k) && v && v.length <= 120 && cssOk(v) ? k + ':' + v : '';
    }).filter(Boolean).join(';');
  }
  const hrefOk = h => /^(https?:\/\/|mailto:)[^\s"'<>]+$/i.test(String(h || '').trim());
  function cleanNode(n, out, depth) {
    if (depth > 40) return;
    for (const c of Array.from(n.childNodes)) {
      if (c.nodeType === 3) { out.appendChild(document.createTextNode(c.nodeValue)); continue; }
      if (c.nodeType !== 1) continue;
      const t = c.tagName.toLowerCase();
      if (DROP.has(t) || t.includes(':') && /^(o|v|w|m):/.test(t) && !c.textContent.trim()) { if (t === 'img') out.__img = true; continue; }
      if (!TAGS.has(t)) { cleanNode(c, out, depth + 1); if (c.__img) out.__img = true; continue; }   // 知らない入れ物は中身だけ残す
      const e = document.createElement(t);
      const st = cleanStyle(c.getAttribute('style'));
      if (st) e.setAttribute('style', st);
      if (t === 'a') { const h = c.getAttribute('href'); if (hrefOk(h)) { e.setAttribute('href', h.trim()); e.setAttribute('target', '_blank'); e.setAttribute('rel', 'noopener'); } }
      if (t === 'font') { const sz = c.getAttribute('size'), co = c.getAttribute('color'); if (/^[1-7]$/.test(sz || '')) e.setAttribute('size', sz); if (co && /^#?[a-z0-9]{3,20}$/i.test(co)) e.setAttribute('color', co); }
      if (t === 'td' || t === 'th') { ['colspan', 'rowspan'].forEach(a => { const v = c.getAttribute(a); if (/^\d{1,2}$/.test(v || '')) e.setAttribute(a, v); }); }
      if (['td', 'th', 'p', 'div', 'h1', 'h2', 'h3', 'h4'].includes(t)) { const al = (c.getAttribute('align') || '').toLowerCase(); if (['left', 'center', 'right'].includes(al)) e.setAttribute('align', al); }
      if (t === 'table' || t === 'td' || t === 'th') {   // Excel の表は線を「class」で引くので、貼ると線が消える → 線が無ければ細い線を足す
        const s0 = e.getAttribute('style') || '';
        if (t === 'table' && !/border-collapse/.test(s0)) e.setAttribute('style', (s0 ? s0 + ';' : '') + 'border-collapse:collapse');
        if (t !== 'table' && !/border/.test(s0)) e.setAttribute('style', (s0 ? s0 + ';' : '') + 'border:1px solid #98a2b3;padding:2px 6px');
      }
      cleanNode(c, e, depth + 1);
      if (e.__img) out.__img = true;
      out.appendChild(e);
    }
  }
  // 返り値：{ html, img }（img＝画像を取り除いた）
  function sanitize(html) {
    const doc = new DOMParser().parseFromString('<body>' + String(html || '') + '</body>', 'text/html');
    const out = document.createElement('div');
    cleanNode(doc.body, out, 0);
    return { html: out.innerHTML, img: !!out.__img };
  }
  function textToHtml(t) { return esc(String(t || '')).replace(/\r\n?/g, '\n').split('\n').map(l => '<div>' + (l || '<br>') + '</div>').join(''); }

  // ---- 文字だけの版（送るメールの text・チャットに残す本文）----
  const BLOCK = new Set(['p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'table', 'ul', 'ol', 'pre', 'hr', 'caption']);
  function htmlToText(root) {
    let el = root;
    if (typeof root === 'string') { el = document.createElement('div'); el.innerHTML = sanitize(root).html; }
    let s = '';
    const nl = () => { if (s && !s.endsWith('\n')) s += '\n'; };
    function walk(n, ctx) {
      for (const c of Array.from(n.childNodes)) {
        if (c.nodeType === 3) { s += c.nodeValue.replace(/ /g, ' ').replace(/[\r\n]+/g, ' '); continue; }
        if (c.nodeType !== 1) continue;
        const t = c.tagName.toLowerCase();
        if (t === 'br') { s += '\n'; continue; }
        if (t === 'hr') { nl(); s += '――――――――――\n'; continue; }
        if (BLOCK.has(t)) nl();
        if (t === 'li') { const ol = ctx.ol; s += ol ? (++ol.n) + '. ' : '・ '; }
        if (t === 'td' || t === 'th') { if (c.previousElementSibling) s += '\t'; }
        if (t === 'blockquote') { const st = s.length; walk(c, ctx); const q = s.slice(st).replace(/^\n+|\n+$/g, ''); s = s.slice(0, st) + q.split('\n').map(l => '> ' + l).join('\n'); nl(); continue; }
        walk(c, t === 'ol' ? { ol: { n: 0 } } : t === 'ul' ? { ol: null } : ctx);
        if (t === 'a') { const h = c.getAttribute('href') || ''; const tx = c.textContent.trim(); if (h && tx && tx !== h && !/^mailto:/i.test(h)) s += ' <' + h + '>'; }
        if (BLOCK.has(t)) nl();
      }
    }
    walk(el, { ol: null });
    return s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\s+$/g, '');
  }

  // ---- 道具の帯 ----
  const COLORS = ['#000000', '#c00000', '#e36c09', '#b8860b', '#00875a', '#0070c0', '#7030a0', '#808080'];
  const MARKS = ['#ffff00', '#00ff00', '#00ffff', '#ff99cc', 'transparent'];
  const SIZES = [['1', '小さい'], ['2', 'やや小さい'], ['3', '標準'], ['4', '大きい'], ['5', 'もっと大きい'], ['6', 'とても大きい']];
  const btn = (c, label, title, extra) => '<button type="button" class="omc-tb-b" data-omc="fmt" data-c="' + c + '" title="' + esc(title) + '" aria-label="' + esc(title) + '"' + (extra || '') + '>' + label + '</button>';
  // lead：道具の帯の先頭に足す部品（📎 添付など・2026-12）
  function toolbarHtml(lead) {
    return '<div class="omc-tb" role="toolbar" aria-label="書式">' + (lead ? lead + '<span class="omc-tb-sep" aria-hidden="true"></span>' : '') +
      '<select class="omc-tb-size" data-omc-sel="size" title="文字の大きさ" aria-label="文字の大きさ">' + SIZES.map(([v, t]) => '<option value="' + v + '"' + (v === '3' ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>' +
      '<span class="omc-tb-sep" aria-hidden="true"></span>' +
      btn('bold', '<b>B</b>', '太字（Ctrl＋B）') + btn('italic', '<i>I</i>', '斜体（Ctrl＋I）') + btn('underline', '<u>U</u>', '下線（Ctrl＋U）') + btn('strikeThrough', '<s>S</s>', '取り消し線') +
      '<span class="omc-tb-pop"><button type="button" class="omc-tb-b omc-tb-color" data-omc="fmtpop" data-p="color" title="文字の色" aria-label="文字の色" aria-haspopup="true"><span>A</span><i class="omc-tb-bar" style="background:#c00000"></i></button>' +
        '<span class="omc-tb-menu" data-pm="color" role="menu" hidden>' + COLORS.map(c => '<button type="button" class="omc-tb-sw" data-omc="fmt" data-c="foreColor" data-v="' + c + '" style="background:' + c + '" title="' + c + '" aria-label="文字の色 ' + c + '"></button>').join('') + '</span></span>' +
      '<span class="omc-tb-pop"><button type="button" class="omc-tb-b omc-tb-color" data-omc="fmtpop" data-p="mark" title="蛍光ペン（文字の背景の色）" aria-label="蛍光ペン" aria-haspopup="true"><span>🖍</span><i class="omc-tb-bar" style="background:#ffff00"></i></button>' +
        '<span class="omc-tb-menu" data-pm="mark" role="menu" hidden>' + MARKS.map(c => '<button type="button" class="omc-tb-sw' + (c === 'transparent' ? ' is-none' : '') + '" data-omc="fmt" data-c="hiliteColor" data-v="' + c + '" style="background:' + (c === 'transparent' ? '#fff' : c) + '" title="' + (c === 'transparent' ? '色なし' : c) + '" aria-label="' + (c === 'transparent' ? '蛍光ペンを消す' : '蛍光ペン ' + c) + '"></button>').join('') + '</span></span>' +
      '<span class="omc-tb-sep" aria-hidden="true"></span>' +
      btn('insertUnorderedList', '•≡', '箇条書き') + btn('insertOrderedList', '1≡', '番号付きの箇条書き') + btn('outdent', '⇤', 'インデントを減らす') + btn('indent', '⇥', 'インデントを増やす') +
      '<span class="omc-tb-sep" aria-hidden="true"></span>' +
      btn('link', '🔗', 'リンクを付ける（Ctrl＋K）') + btn('removeFormat', 'A̸', '書式を消す') +
      '<span class="omc-tb-sep" aria-hidden="true"></span>' +
      btn('undo', '↶', '元に戻す（Ctrl＋Z）') + btn('redo', '↷', 'やり直す（Ctrl＋Y）') +
      '</div>' +
      '<div class="omc-tb-link" hidden><input type="url" class="omc-tb-url" placeholder="https://… または mailto:…" aria-label="リンク先"><button type="button" class="opm-btn" data-omc="fmtlink">付ける</button><button type="button" class="opm-link" data-omc="fmtlinkx">やめる</button></div>';
  }
  function editorHtml(html) {
    return '<div class="omc-ed" contenteditable="true" role="textbox" aria-multiline="true" aria-label="本文" data-cf="body" spellcheck="true">' + sanitize(html).html + '</div>';
  }

  // ---- 選んでいる範囲を覚える（道具の帯を押すと焦点が移るため）----
  let saved = null;
  function edOf(el) { return el && el.closest ? el.closest('#omcComp') && el.closest('#omcComp').querySelector('.omc-ed') : null; }
  function saveSel() {
    const s = window.getSelection(); if (!s || !s.rangeCount) return;
    const r = s.getRangeAt(0), ed = document.querySelector('#omcComp .omc-ed');
    if (ed && ed.contains(r.commonAncestorContainer)) saved = r.cloneRange();
  }
  function restoreSel(ed) {
    ed.focus();
    if (saved && ed.contains(saved.commonAncestorContainer)) { const s = window.getSelection(); s.removeAllRanges(); s.addRange(saved); }
  }
  function exec(ed, cmd, val) {
    restoreSel(ed);
    try { document.execCommand('styleWithCSS', false, cmd === 'foreColor' || cmd === 'hiliteColor'); } catch (e) { /* 古いブラウザ */ }
    if (cmd === 'hiliteColor' && val === 'transparent') { document.execCommand('hiliteColor', false, 'transparent') || document.execCommand('backColor', false, 'transparent'); }
    else if (cmd === 'hiliteColor') { if (!document.execCommand('hiliteColor', false, val)) document.execCommand('backColor', false, val); }
    else document.execCommand(cmd, false, val == null ? null : val);
    saveSel();
    ed.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function closePops(except) { document.querySelectorAll('#omcComp .omc-tb-menu').forEach(m => { if (m !== except) m.hidden = true; }); }
  function openLink(ed) {
    const bar = ed.closest('#omcComp').querySelector('.omc-tb-link'); if (!bar) return;
    saveSel();
    bar.hidden = false;
    const s = window.getSelection(), a = s && s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement);
    const cur = a && a.closest ? a.closest('a') : null;
    const i = bar.querySelector('.omc-tb-url'); i.value = cur ? cur.getAttribute('href') || '' : ''; i.focus();
  }
  function applyLink(comp) {
    const bar = comp.querySelector('.omc-tb-link'), ed = comp.querySelector('.omc-ed'); if (!bar || !ed) return;
    let u = bar.querySelector('.omc-tb-url').value.trim();
    if (u && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u)) u = 'mailto:' + u;
    else if (u && /^www\./i.test(u)) u = 'https://' + u;
    if (u && !hrefOk(u)) { bar.classList.add('is-bad'); return; }
    bar.classList.remove('is-bad'); bar.hidden = true;
    restoreSel(ed);
    const s = window.getSelection();
    if (!u) { document.execCommand('unlink'); }
    else if (s && s.isCollapsed) { document.execCommand('insertHTML', false, '<a href="' + esc(u) + '">' + esc(u.replace(/^mailto:/i, '')) + '</a>&nbsp;'); }
    else document.execCommand('createLink', false, u);
    saveSel();
    ed.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // ---- 宛先・CC・BCC の札 ----
  const SPLIT = /[,;、，\s]+/;
  const isAddr = a => /^[^\s@<>()"',;]+@[^\s@<>()"',;]+\.[a-z0-9-]{2,}$/i.test(a);
  // pick(addr) → { k: 'cust'|'agent'|'sv'|'team'|'', t: '説明' }
  function chipsHtml(list, pick) {
    return list.map((a, i) => { const r = pick ? pick(a) : { k: '', t: '' }, bad = !isAddr(a);
      return '<span class="omc-chip is-' + (bad ? 'bad' : r.k || 'none') + '" data-i="' + i + '" title="' + esc(bad ? 'アドレスの形が正しくありません（押して直す）' : (r.t ? r.t + ' ・ ' : '') + a + '（押して直す）') + '"><button type="button" class="omc-chip-t" data-omc="chipedit" data-i="' + i + '">' + esc(a) + (r.t && !bad ? '<small class="omc-chip-k">' + esc(r.t) + '</small>' : '') + '</button>' +
        '<button type="button" class="omc-chip-x" data-omc="chipx" data-i="' + i + '" aria-label="' + esc(a + ' を外す') + '">✕</button></span>'; }).join('');
  }
  function chipField(k, label, list, pending, pick, extra) {
    return '<div class="omc-cf omc-cf-chips" data-chips="' + k + '"><span class="omc-cf-l">' + label + '</span>' +
      '<div class="omc-chipbox" data-omc="chipfocus"><span class="omc-chiplist">' + chipsHtml(list, pick) + '</span>' +
      '<input type="text" class="omc-chip-in" data-cfq="' + k + '" value="' + esc(pending || '') + '" list="omcAddrList" autocapitalize="off" spellcheck="false" aria-label="' + esc(label) + '"' + (k === 'to' && !list.length ? ' placeholder="名前かアドレスを入れて Enter"' : '') + '></div>' + (extra || '') + '</div>';
  }
  // 入力中の文字から、区切りまでの分を札にする。返り値：{ add: [...], rest }
  // 「山田 <yamada@x.jp>」の形は中のアドレスだけにする。入力の途中（all でない）は「,」「;」までを札に、終わり（Enter・焦点が外れた）は空白でも区切る
  function takeChips(v, all) {
    const t = String(v || '').replace(/"?[^",;、，<>]*"?\s*<([^<>\s]+@[^<>\s]+)>/g, ' $1 ');
    const parts = t.split(all ? SPLIT : /[,;、，]+/);
    const rest = all ? '' : parts.pop();
    return { add: parts.map(x => x.trim().replace(/^<|>$/g, '')).filter(Boolean), rest: rest || '' };
  }

  window.OpsMailEditor = { sanitize, htmlToText, textToHtml, toolbarHtml, editorHtml, chipField, chipsHtml, takeChips, isAddr, exec, saveSel, restoreSel, closePops, openLink, applyLink, edOf, hrefOk };
})();
