// ============================================================
// ✉ Outlook で返信（2026-12・ユーザーの判断「パソコンの返信はいつも Outlook・CC に案件アドレス」）
//
//  ・パソコン（指で使う端末でない）では、案件チャットの返信・新規を Outlook（パソコンのアプリ版）で書く。
//    宛先・CC・件名・本文を入れたメールのリンク（mailto）を開くと、既定のメールアプリ（Outlook）の作成画面が開く
//  ・CC に案件のアドレスを必ず入れる＝送ったメールは「🏢 自社」のメールとしてチャットにも残る（相手が「全員に返信」すれば返事も）
//  ・自分のアドレス（ログインのアドレス・登録した「会社のアドレス」）は CC から外す（Outlook から送るのは自分なので）
//  ・本文＝案内の一文（「全員に返信で CC の案件アドレスを残して」・入れないこともできる）＋元のメールの見出しと最初の数行。
//    リンク全体は約 2,000 文字までにする（古い Outlook はそれより長いリンクを切る）＝入りきらない引用の行は後ろから外す
//  ・引用の全文（2026-12・ユーザーの選択「全文を自動でコピー」）：リンクに入る引用は約 2,000 文字までで切れるため、
//    コピーできるブラウザでは、リンクに引用を入れず、［Outlook を開く］を押したときに元のメールの全文（見出し・前のやりとりも）を
//    書式つき（HTML）と文字の両方でコピーする。Outlook の本文のいちばん下で Ctrl+V。リンクには引用を入れないので二重にならない。
//    コピーできないブラウザ（http など）は、いままでどおりリンクに最初の数行だけ入れる
//  ・引用の文字（2026-12・ユーザーの選択「人ごとに選べる」）：コピーする引用のフォントと大きさを窓で選ぶ（この端末に覚える・既定は 游ゴシック 11pt）。
//    書式つき（HTML）の外側の箱にだけ付ける＝送ったメールの中の書式はそのまま。文字（text/plain）には関係しない
//  ・長いラリー（2026-12・ユーザーの選択）：返信元＋前の 5 通は全文、それより前は 1 通 1 行の要点（アプリの返信と同じ・ops-mail.js olQuote）
//  ・文字飾り（2026-12・ユーザーの判断「基本は維持」）：届いたメールの返事の部分の書式（受け口が表 ops_mail_html に置く）を、
//    窓を開いたときに入れる数通だけ読んで使う。無ければ文字。送ったメールは前から書式つき
//  ・添付ファイルはリンクでは渡せない（Outlook で付け直す）
//  ・⏳ Outlook で返信中（この端末だけ・localStorage）：［Outlook を開く］を押したメールに札。自分のアドレスから同じ件名のメールが
//    案件アドレスに届いたら ✓ 対応した にする（ops-mail.js の olCheck）。1 日たっても届かなければ「まだ届いていません」
//  ・スマホはいままでどおりアプリから送る。宛先が多い（6 人以上）ときだけ Outlook の入り口を出す
//  窓口 window.OpsOutlook（ops-mail.js が使う）。試験は scripts/design-tests/ops-outlook-test.js
// ============================================================
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const URL_MAX = 1900;   // mailto の長さの上限（古い Outlook のリンクの上限 2,084 文字より少し短く）
  const MANY = 6;         // スマホで Outlook を勧める宛先＋CC の人数（届いたメールの平均は 6.1 人）
  const PKEY = 'omcOlPend_v1', NKEY = 'omcOlNote_v1', AKEY = 'omcOlAddr_v1', FKEY = 'omcOlFont_v1';
  const WAIT_LATE = 24 * 3600e3, WAIT_DROP = 7 * 24 * 3600e3;
  const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 何もしない */ } } };

  // パソコンか（指で使う端末はスマホ・タブレットとして扱う）。試験は window.__olPC で決められる
  function isPC() {
    if (typeof window.__olPC === 'boolean') return window.__olPC;
    return !(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  }
  const lc = a => String(a || '').trim().toLowerCase();
  const uniq = l => { const o = []; l.map(lc).forEach(a => { if (a && /@/.test(a) && !o.includes(a)) o.push(a); }); return o; };

  // 案内の一文（相手に「全員に返信」で CC の案件アドレスを残してもらう）
  function noteText(lang, caseAddr) {
    return lang === 'en'
      ? '* When replying, please use "Reply All" and keep ' + caseAddr + ' in CC.'
      : '※ご返信の際は「全員に返信」で、CC の ' + caseAddr + ' を残してくださいますようお願いいたします。';
  }
  const noteOn = () => ls.get(NKEY, true) !== false;

  // メールのリンク（mailto）を作る。o = { to:[], cc:[], subject, note, head:[[見出し,値]], lines:[本文の行], lang }
  // 戻り値 { url, kept（入れた引用の行数）, all（引用の行の数）, body }
  function build(o) {
    const enc = s => encodeURIComponent(String(s == null ? '' : s));
    const to = uniq(o.to || []), cc = uniq(o.cc || []).filter(a => !to.includes(a));
    const base = 'mailto:' + to.map(enc).join(',') + '?' + (cc.length ? 'cc=' + cc.map(enc).join(',') + '&' : '') + 'subject=' + enc(o.subject || '');
    const lines = (o.lines || []).map(x => String(x).replace(/\s+$/, ''));
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    const en = o.lang === 'en';
    const make = n => {
      const p = ['', ''];
      if (o.note) p.push(o.note, '');
      if (o.head && o.head.length && n >= 0) {
        p.push(en ? '-----Original Message-----' : '―――― 元のメッセージ ――――');
        o.head.forEach(h => p.push(h[0] + ': ' + h[1]));
        p.push('');
        lines.slice(0, n).forEach(l => p.push(l));
        if (n < lines.length) p.push(en ? '(The rest is omitted.)' : '（以下 省略）');
      }
      return p.join('\r\n');
    };
    let n = lines.length, body = make(n);
    const url = b => base + '&body=' + enc(b);
    while (n > 0 && url(body).length > URL_MAX) { n--; body = make(n); }
    if (url(body).length > URL_MAX) { n = -1; body = make(-1); }   // 見出しも入らない
    if (url(body).length > URL_MAX) body = '';                     // 宛先だけでいっぱい（まれ）
    return { url: body ? url(body) : base, kept: Math.max(0, n), all: lines.length, body, to, cc, headIn: n >= 0 && !!(o.head && o.head.length) };
  }

  // ---- 引用の文字（フォント・大きさ）：この端末に覚える ----
  const FONTS = [
    { k: 'yu', lab: '游ゴシック', css: "'Yu Gothic','游ゴシック',YuGothic,Meiryo,sans-serif" },
    { k: 'meiryo', lab: 'メイリオ', css: "Meiryo,'メイリオ',sans-serif" },
    { k: 'msp', lab: 'MS P ゴシック', css: "'MS PGothic','ＭＳ Ｐゴシック',sans-serif" },
    { k: 'msg', lab: 'MS ゴシック', css: "'MS Gothic','ＭＳ ゴシック',monospace" },
    { k: 'msm', lab: 'MS 明朝', css: "'MS Mincho','ＭＳ 明朝',serif" },
    { k: 'calibri', lab: 'Calibri（英語向け）', css: 'Calibri,Arial,sans-serif' },
    { k: 'arial', lab: 'Arial（英語向け）', css: 'Arial,Helvetica,sans-serif' },
  ];
  const SIZES = ['9', '10', '10.5', '11', '12', '14'];
  function fontGet() {
    const v = ls.get(FKEY, null) || {};
    return { k: FONTS.some(f => f.k === v.k) ? v.k : 'yu', s: SIZES.includes(String(v.s)) ? String(v.s) : '11' };
  }
  const fontSet = v => ls.set(FKEY, { k: v.k, s: String(v.s) });
  // 引用の中身（HTML）を、選んだ文字の箱で包む
  function wrapQuote(inner, f) {
    f = f || fontGet();
    const ff = (FONTS.find(x => x.k === f.k) || FONTS[0]).css.replace(/"/g, "'");
    return '<div style="font-family:' + ff + ';font-size:' + f.s + 'pt">' + String(inner || '') + '</div>';
  }
  const fontHtml = () => {
    const f = fontGet();
    return '<div class="ool-font"><span>引用の文字</span>' +
      '<select data-ool-font="k" aria-label="引用のフォント">' + FONTS.map(x => '<option value="' + x.k + '"' + (x.k === f.k ? ' selected' : '') + '>' + esc(x.lab) + '</option>').join('') + '</select>' +
      '<select data-ool-font="s" aria-label="引用の文字の大きさ">' + SIZES.map(x => '<option value="' + x + '"' + (x === f.s ? ' selected' : '') + '>' + x + ' pt</option>').join('') + '</select>' +
      '<small>この端末に覚えます</small></div>';
  };

  // ---- 📋 引用の全文をコピー（書式つき＋文字）----
  // ボタンを押した流れの中で呼ぶ（待ってから呼ぶとブラウザが断る）
  const canCopy = () => typeof window.__olCopy === 'boolean' ? window.__olCopy : !!(navigator.clipboard && navigator.clipboard.write && window.ClipboardItem && window.isSecureContext);
  function copyQuote(q) {
    if (!q || !q.text) return Promise.reject(new Error('empty'));
    if (q.body != null) q.html = wrapQuote(q.body);   // コピーするときの文字の選択で包み直す
    if (typeof window.__olCopyHook === 'function') return Promise.resolve(window.__olCopyHook(q));
    const it = new window.ClipboardItem({ 'text/html': new Blob([q.html || '', ''], { type: 'text/html' }), 'text/plain': new Blob([q.text], { type: 'text/plain' }) });
    return navigator.clipboard.write([it]);
  }
  function copyToast(ok) {
    if (typeof window.quoteShowToast !== 'function') return;
    if (ok) window.quoteShowToast('📋 元のメールの全文をコピーしました。Outlook の本文のいちばん下で Ctrl+V を押すと入ります', 'success', 9000);
    else window.quoteShowToast('元のメールをコピーできませんでした。もう一度［Outlook で返信］から［📋 引用をコピー］を押してください', 'error', 7000);
  }

  // ---- ⏳ Outlook で返信中（この端末だけ）----
  function pendAll() {
    const all = ls.get(PKEY, {}) || {}, now = Date.now(); let ch = false;
    Object.keys(all).forEach(t => { Object.keys(all[t] || {}).forEach(id => { if (!(now - (+all[t][id].at || 0) < WAIT_DROP)) { delete all[t][id]; ch = true; } }); if (!Object.keys(all[t] || {}).length) { delete all[t]; ch = true; } });
    if (ch) ls.set(PKEY, all);
    return all;
  }
  const pendOf = (target, id) => { const t = pendAll()[target]; return t && t[id] || null; };
  function pendSet(target, id, v) {
    const all = pendAll();
    if (v) { all[target] = all[target] || {}; all[target][id] = v; } else if (all[target]) { delete all[target][id]; if (!Object.keys(all[target]).length) delete all[target]; }
    ls.set(PKEY, all);
  }
  const pendList = target => { const t = pendAll()[target] || {}; return Object.keys(t).map(id => Object.assign({ id }, t[id])); };
  const late = p => !!p && Date.now() - (+p.at || 0) > WAIT_LATE;
  // 件名を比べる形（先頭の Re:／Fw:／返信：などを外す・空白をつめる・小文字）
  const subjKey = s => { let t = String(s || '').trim(); for (let i = 0; i < 5; i++) t = t.replace(/^\s*(re|fw|fwd|aw|wg|sv|tr|rv|回答|返信|転送|ｒｅ|ｆｗ)\s*(\[\d+\])?\s*[:：]\s*/i, ''); return t.replace(/\s+/g, ' ').trim().toLowerCase(); };

  // ---- 自分の Outlook（会社）のアドレス：登録した値（ops_mail_senders.cc_addr）が無ければこの端末に控えた値 ----
  const addrLocal = () => lc(ls.get(AKEY, ''));
  const addrLocalSet = a => ls.set(AKEY, lc(a));

  // ---- 確かめる窓（#omcOlPop）----
  // v = { title, to:[], cc:[{a, lab, on, fixed}], subject, built, note, noteOn, lang, addr（登録済みの会社アドレス）, needAddr, appLabel, phone }
  function popHtml(v) {
    const b = v.built, chip = x => '<label class="ool-cc' + (x.fixed ? ' is-case' : '') + (x.on ? '' : ' is-off') + '" title="' + esc(x.a) + '">' +
      (x.fixed ? '<span>🔒</span>' : '<input type="checkbox" data-ool-cc="' + x.idx + '"' + (x.on ? ' checked' : '') + ' aria-label="' + esc(x.a) + ' を CC に入れる">') +
      '<span>' + esc(x.lab || x.a) + '</span></label>';
    const quote = v.copyMode ? '' : !v.hasQuote ? '' : b.headIn ? (b.kept < b.all ? '元のメールの見出しと最初の ' + b.kept + ' 行（長いメールは入りきらないため）' : '元のメールの見出しと本文') : '元のメールは入りきらないため入れません';
    return '<div class="ool-box" role="dialog" aria-modal="false" aria-labelledby="oolTitle">' +
      '<div class="ool-head"><b id="oolTitle">' + esc(v.title) + '</b><button type="button" class="ool-x" data-ool="close" aria-label="閉じる">✕</button></div>' +
      (v.needAddr ? '<div class="ool-addr"><label>あなたの Outlook（会社）のメールアドレス<input type="email" id="oolAddr" maxlength="254" value="' + esc(v.addr || '') + '" placeholder="例：yamada@jctyo.co.jp" autocapitalize="off" spellcheck="false"></label>' +
        '<button type="button" class="opm-btn" data-ool="addr">登録</button><small>一度だけ。自分を CC から外し、Outlook から送ったメールがチャットに届いたときに「対応した」にするために使います。</small></div>' : '') +
      '<div class="ool-f"><span>宛先</span><div>' + (v.to.length ? v.to.map(a => '<span class="ool-to">' + esc(a) + '</span>').join('') : '<small>（Outlook で入れてください）</small>') + '</div>' +
      '<span>CC</span><div class="ool-ccs">' + v.cc.map(chip).join('') + '</div>' +
      '<span>件名</span><div>' + (v.subject ? esc(v.subject) : '<small>（Outlook で入れてください）</small>') + '</div>' +
      '<span>本文</span><div><label class="ool-note"><input type="checkbox" data-ool="note"' + (v.noteOn ? ' checked' : '') + '> 案内の一文を入れる</label><small class="ool-note-t">' + esc(v.note) + '</small>' +
      (quote ? '<small>＋ ' + esc(quote) + '</small>' : '') +
      (v.copyMode ? '<small class="ool-qcopy">＋ 元のメールの全文' + (v.quote.n > 1 ? '（前のやりとり ' + (v.quote.n - 1) + ' 通も' + (v.quote.dig ? '・それより前の ' + v.quote.dig + ' 通は 1 行の要点' : '') + '）' : v.quote.dig ? '（前のやりとり ' + v.quote.dig + ' 通は 1 行の要点）' : '') + 'は、押したときにコピーします。Outlook の本文の<b>いちばん下で Ctrl+V</b></small>' + fontHtml() : '') + '</div></div>' +
      '<p class="ool-warn">📎 添付ファイルは渡せません。Outlook で付け直してください。' + (v.phone ? '' : '署名は Outlook の設定のものが付きます。') + '</p>' +
      '<div class="ool-acts"><a class="opm-btn opm-btn-pri ool-go" id="oolGo" href="' + esc(b.url) + '" data-ool="go">✉ Outlook を開く</a>' +
      (v.copyMode ? '<button type="button" class="opm-btn" data-ool="qcopy" title="元のメールの全文をもう一度コピーします">📋 引用をコピー</button>' : '') +
      '<button type="button" class="opm-btn" data-ool="copy" title="Outlook にある元のメールに「全員に返信」して CC に貼るときなどに">📋 CC をコピー</button>' +
      (v.appLabel ? '<button type="button" class="opm-link ool-app" data-ool="app">' + esc(v.appLabel) + '</button>' : '') + '</div>' +
      (v.phone ? '' : '<small class="ool-foot">Outlook が開かないときは、パソコンの「既定のメールアプリ」を Outlook にしてください。</small>') + '</div>';
  }
  let P = null;   // いま開いている窓の中身と動き（ops-mail.js から渡す）
  function popEl() {
    let el = document.getElementById('omcOlPop');
    if (!el) { el = document.createElement('div'); el.id = 'omcOlPop'; el.className = 'ool-pop'; el.hidden = true; el.setAttribute('data-wx-off', ''); el.setAttribute('data-mg-off', ''); (document.querySelector('#omcModal .omc-box') || document.body).appendChild(el); }
    return el;
  }
  function paint() {
    if (!P) return;
    const v = P.v, cc = [v.caseAddr].concat(v.cc.filter(x => x.on).map(x => x.a));
    v.note = noteText(v.lang, v.caseAddr); v.noteOn = noteOn();
    v.copyMode = !!(v.quote && v.quote.text && canCopy());
    v.built = build({ to: v.to, cc, subject: v.subject, note: v.noteOn ? v.note : '', head: v.copyMode ? [] : v.head, lines: v.copyMode ? [] : v.lines, lang: v.lang });
    v.hasQuote = !!(v.head && v.head.length);
    const el = popEl(); el.innerHTML = popHtml(Object.assign({}, v, { cc: [{ a: v.caseAddr, lab: '案件のアドレス（自動）', on: true, fixed: true }].concat(v.cc.map((x, idx) => Object.assign({ idx }, x))) }));
  }
  function open(v, cb) {
    P = { v: Object.assign({ cc: [], to: [], lines: [], head: [] }, v), cb: cb || {} };
    P.v.cc = P.v.cc.map(a => typeof a === 'string' ? { a, on: true } : a);
    paint();
    const el = popEl(); el.hidden = false;
    setTimeout(() => { const g = document.getElementById(P && P.v.needAddr ? 'oolAddr' : 'oolGo'); if (g) g.focus(); }, 0);
  }
  function close() { const el = document.getElementById('omcOlPop'); if (el) { el.hidden = true; el.innerHTML = ''; } P = null; }
  const isOpen = () => !!P;

  document.addEventListener('click', e => {
    const t = e.target && e.target.closest ? e.target.closest('[data-ool]') : null;
    if (!t || !P) return;
    const a = t.dataset.ool;
    if (a === 'close') { e.preventDefault(); close(); }
    else if (a === 'note') { ls.set(NKEY, !!t.checked); paint(); }
    else if (a === 'go') {
      // a の href（mailto）をブラウザがそのまま開く。ここでは記録だけ
      const v = P.v, cb = P.cb;
      if (v.copyMode) { try { copyQuote(v.quote).then(() => copyToast(true), () => copyToast(false)); } catch (er) { copyToast(false); } }
      if (cb.onGo) cb.onGo(v.built);
      setTimeout(close, 0);
    }
    else if (a === 'copy') {
      e.preventDefault();
      const txt = [P.v.caseAddr].concat(P.v.cc.filter(x => x.on).map(x => x.a)).join('; ');
      const done = () => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast('CC をコピーしました（案件のアドレス入り）', 'success', 2500); };
      if (typeof window.SharedUI === 'object' && window.SharedUI.copyToClipboard) window.SharedUI.copyToClipboard(txt).then(done, done);
      else if (navigator.clipboard) navigator.clipboard.writeText(txt).then(done, () => {});
    }
    else if (a === 'qcopy') { e.preventDefault(); try { copyQuote(P.v.quote).then(() => copyToast(true), () => copyToast(false)); } catch (er) { copyToast(false); } }
    else if (a === 'app') { e.preventDefault(); const cb = P.cb; close(); if (cb.onApp) cb.onApp(); }
    else if (a === 'addr') {
      e.preventDefault();
      const inp = document.getElementById('oolAddr'), v = lc(inp && inp.value);
      if (!/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v)) { if (typeof window.quoteShowToast === 'function') window.quoteShowToast('メールアドレスの形が正しくありません', 'error', 3000); return; }
      const cb = P.cb; t.disabled = true;
      Promise.resolve(cb.onAddr ? cb.onAddr(v) : true).then(ok => {
        if (!P) return;
        if (ok === false) { t.disabled = false; return; }
        addrLocalSet(v);
        P.v.needAddr = false; P.v.addr = v;
        P.v.cc = P.v.cc.filter(x => lc(x.a) !== v);   // 自分は CC から外す
        paint();
      });
    }
  });
  document.addEventListener('change', e => {
    const t = e.target; if (!P || !t || !t.dataset) return;
    if (t.dataset.oolFont) { const f = fontGet(); f[t.dataset.oolFont] = t.value; fontSet(f); return; }
    if (t.dataset.oolCc == null) return;
    const x = P.v.cc[+t.dataset.oolCc]; if (x) { x.on = !!t.checked; paint(); }
  });
  // Esc はこの窓だけを閉じる（チャットは閉じない）
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && P) { e.stopImmediatePropagation(); e.preventDefault(); close(); } }, true);

  window.OpsOutlook = { isPC, canCopy, copyQuote, wrapQuote, fontGet, fontSet, FONTS, SIZES, build, noteText, noteOn, MANY, URL_MAX, pendOf, pendSet, pendList, late, subjKey, addrLocal, addrLocalSet, open, close, isOpen };
})();
