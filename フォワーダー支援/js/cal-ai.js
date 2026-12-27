// ============================================================
// 🤖 お知らせの文・画像から日付を読み取って、カレンダー／進行管理の締め切りへ登録する（2026-12）
//
//  入口：
//   ・📅 カレンダーの［🤖 お知らせから読み取る］（#calAiBtn）→ calAiOpen()
//   ・📦 進行管理のチェックリストの「日程・締め切り」の［🤖 お知らせの文・画像から読み取る］→ calAiOpen({target:'ops'})
//  流れ：① 文を貼る／PDF・画像を選ぶ → ② 送る前の確認（文は社名・人名・連絡先を伏せた文を見せる・画像は確認の印）
//        → Edge Function「ai-ocr」の {action:'readDates'} → ③ 結果を直す（種類・名前・日付・会社など）→ ［登録する］
//  登録先：日本の祝日・海外の祝日・協力会社の休業日＝表 calendar_holidays／サーチャージ＝calendar_surcharges（どちらも今までと同じ表・SQL 不要）
//          締め切り＝開いているチェックリスト（window.opsApplyDeadlines・進行管理から開いたときだけ）
//  決まり：AI は登録しない（人が確かめてから）。会社名は AI に渡さず、画面で選ぶ（「だれからのお知らせ」）。
//          同じ出来事がすでに登録済みなら登録しない（件数を知らせる）。
// ============================================================
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t, ms) => { if (window.quoteShowToast) window.quoteShowToast(m, t || 'info', ms); };
  const KINDS = [
    ['partner', '🤝 協力会社の休業日'],
    ['surcharge', '💴 サーチャージ'],
    ['overseas', '🌍 海外の祝日'],
    ['jp', '🇯🇵 日本の祝日'],
    ['deadline', '📦 締め切り（進行管理）'],
  ];
  const DL_DEF = [['cy_open', 'CY オープン'], ['cy_cut', 'CY カット'], ['cfs_cut', 'CFS カット'], ['wh_cut', '倉庫の搬入締め切り'], ['si_cut', 'SI カット'], ['vgm_cut', 'VGM カット'],
    ['etd', 'ETD（出港予定日）'], ['eta', 'ETA（入港予定日）'], ['ft_end', 'フリータイムの終わり'], ['pickup', '搬出期限'], ['ret', '空コンテナの返却期限'], ['deliv', '配送日'], ['free', '（自由な名前）']];
  const MAX_IMAGES = 3;          // PDF（文字の無いもの）は先頭の 3 ページまで
  const LONG = 2000, JPEG_Q = 0.85;

  // いまの状態
  let S = null;   // { ctx, step:'input'|'review', text, file, images:[{b64,type}], items:[], unreadable:[], busy, from }

  function today() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function opsCtx() { return typeof window.opsDlContext === 'function' ? window.opsDlContext() : null; }

  // ---------- 画面の枠 ----------
  function ensureModal() {
    if ($('caiModal')) return;
    const ov = document.createElement('div');
    ov.id = 'caiModal'; ov.className = 'cai-ov'; ov.hidden = true;
    ov.innerHTML = '<div class="cai-box" role="dialog" aria-modal="true" aria-labelledby="caiTitle">' +
      '<div class="cai-head"><b id="caiTitle">🤖 お知らせから日付を読み取る</b><small id="caiSub"></small>' +
      '<button type="button" class="cai-x" data-cai="close" aria-label="閉じる" title="閉じる（Esc）">✕</button></div>' +
      '<div class="cai-body" id="caiBody"></div>' +
      '<div class="cai-foot" id="caiFoot"></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', onClick);
    ov.addEventListener('input', onInput);
    ov.addEventListener('change', onInput);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) ov._downOut = true; else ov._downOut = false; });
    ov.addEventListener('mouseup', (e) => { if (e.target === ov && ov._downOut && !S.busy && S.step === 'input' && !S.text && !S.file) close(); });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !$('caiModal') || $('caiModal').hidden) return;
    if (document.querySelector('.confirm-overlay.open, .confirm-overlay:not([hidden])') && document.querySelector('.confirm-overlay .confirm-dialog')) return;   // 確認の窓が開いているときはそちらが先
    e.preventDefault(); e.stopPropagation(); close();
  }, true);

  function open(opts) {
    ensureModal();
    const o = opts || {};
    const ops = o.target === 'ops' ? opsCtx() : null;
    S = { ctx: ops ? 'ops' : 'cal', ops, step: 'input', text: '', file: null, images: [], items: [], unreadable: [], busy: false, from: '' };
    $('caiSub').textContent = S.ctx === 'ops'
      ? '本船スケジュール・ブッキング確認の日付を、このチェックリストの締め切りへ入れます' + (ops && ops.title ? '（' + ops.title + '）' : '')
      : '休業案内・料金改定・祝日のお知らせから、カレンダーへ登録します';
    render();
    $('caiModal').hidden = false;
    document.body.classList.add('cai-open');
    statusBand();
    setTimeout(() => { const t = $('caiText'); if (t) t.focus(); }, 30);
  }
  function close() {
    if (!$('caiModal')) return;
    $('caiModal').hidden = true;
    document.body.classList.remove('cai-open');
    S = null;
  }

  // 準備中（鍵・使う設定が無い）なら帯を出す
  async function statusBand() {
    const el = $('caiStatus'); if (!el) return;
    const st = typeof window.aiOcrStatus === 'function' ? await window.aiOcrStatus(false) : null;
    if (!S) return;
    if (st && st.ready) { el.hidden = true; return; }
    el.hidden = false;
    el.textContent = '🤖 ' + ((typeof window.aiOcrStatusText === 'function' && window.aiOcrStatusText(st)) || 'AI 読み取りはまだ使えません（準備中）');
  }

  // ---------- 描画 ----------
  function render() {
    if (!S) return;
    const body = $('caiBody'), foot = $('caiFoot');
    if (S.step === 'input') { body.innerHTML = inputHtml(); foot.innerHTML = inputFoot(); }
    else { body.innerHTML = reviewHtml(); foot.innerHTML = reviewFoot(); }
  }
  function inputHtml() {
    return '<p class="cai-status" id="caiStatus" hidden></p>' +
      '<label class="cai-lbl" for="caiText">お知らせの文を貼り付ける</label>' +
      '<textarea id="caiText" class="cai-text" rows="9" placeholder="例）弊社は誠に勝手ながら、12月29日（月）〜1月4日（日）を年末年始休業とさせていただきます。&#10;例）2027年1月15日より、アジア→北米航路に GRI USD 300/20GP を適用いたします。&#10;例）CY OPEN 12/3、CY CUT 12/8 12:00、ETD 12/10">' + esc(S.text) + '</textarea>' +
      '<div class="cai-file">' +
        '<label class="cai-btn cai-file-btn">📄 PDF・画像を選ぶ<input type="file" id="caiFile" accept="application/pdf,image/png,image/jpeg,image/webp" hidden></label>' +
        '<span class="cai-file-name">' + (S.file ? esc(S.file.name) + (S.images.length ? '（画像 ' + S.images.length + ' 枚を送ります）' : '（文字を取り出しました）') + ' <button type="button" class="cai-link" data-cai="unfile">外す</button>' : '文字の入った PDF は、文字を取り出して上の欄に入れます<span class="fdrop-tip">（ここへドラッグ&ドロップしても読み込めます）</span>') + '</span>' +
      '</div>' +
      (S.ctx === 'cal' ? '<label class="cai-lbl" for="caiFrom">だれからのお知らせ？（任意）</label>' +
        '<input type="text" id="caiFrom" class="cai-in" list="svSuggestions" maxlength="80" value="' + esc(S.from) + '" placeholder="例）〇〇運送（協力会社の休業日・サーチャージの船会社に入ります）">' +
        '<p class="cai-hint">会社名は AI に送りません（文の中の社名は伏せます）。ここで選んだ名前を、読み取った結果に入れます。</p>' : '') +
      '<p class="cai-hint">AI は登録しません。読み取った結果を次の画面で確かめ、直してから登録します。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></p>';
  }
  function inputFoot() {
    return '<button type="button" class="cai-btn" data-cai="close">やめる</button>' +
      '<button type="button" class="cai-btn cai-pri" data-cai="read"' + (S.busy ? ' disabled' : '') + '>' + (S.busy ? '🤖 読み取っています…' : '🤖 AI で読み取る') + '</button>';
  }

  function kindOptions(v) {
    return KINDS.map(k => '<option value="' + k[0] + '"' + (k[0] === v ? ' selected' : '') + '>' + k[1] + '</option>').join('');
  }
  function dlOptions(v) {
    const list = (S.ops && S.ops.types) || DL_DEF;
    return list.map(k => '<option value="' + k[0] + '"' + (k[0] === v ? ' selected' : '') + '>' + esc(k[1]) + '</option>').join('');
  }
  // その行を登録できるか（できないときは理由）
  function problem(it) {
    if (!it.name) return '名前を入れてください';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(it.start || '')) return '日付を入れてください';
    if (it.end && it.end < it.start) return '終わりの日付が始まりより前です';
    if (it.kind === 'partner' && !it.company) return '協力会社の名前を入れてください';
    if (it.kind === 'overseas' && !/^[A-Z]{2}$/.test(it.country || '')) return '国コード（2 文字）を入れてください';
    if (it.kind === 'deadline' && !S.ops) return '締め切りは、進行管理のチェックリストから開いたときに入れられます';
    if (it.kind === 'deadline' && S.ops && S.ops.ro) return 'このチェックリストは書き込めません';
    return '';
  }
  function reviewHtml() {
    const n = S.items.length;
    let h = '<p class="cai-sum">' + (n ? '<b>' + n + ' 件</b>読み取りました。種類・名前・日付を確かめ、登録しないものはチェックを外してください。AI の読み取りはまちがえることがあるので、日付は元のお知らせと見比べてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a>' : '日付を持つ出来事を読み取れませんでした。') + '</p>';
    if (S.ctx === 'cal' && n) {
      h += '<div class="cai-bulk"><label>だれからのお知らせ？<input type="text" id="caiFrom2" class="cai-in" list="svSuggestions" maxlength="80" value="' + esc(S.from) + '" placeholder="会社名（任意）"></label>' +
        '<button type="button" class="cai-btn" data-cai="applyfrom">空の行に入れる</button></div>';
    }
    h += '<div class="cai-list">' + S.items.map((it, i) => {
      const pb = problem(it);
      return '<div class="cai-row' + (it.on ? '' : ' is-off') + (pb && it.on ? ' is-bad' : '') + '" data-i="' + i + '" data-k="' + esc(it.kind) + '">' +
        '<label class="cai-ck"><input type="checkbox" data-f="on"' + (it.on ? ' checked' : '') + ' aria-label="登録する"></label>' +
        '<select data-f="kind" aria-label="種類">' + kindOptions(it.kind) + '</select>' +
        '<input type="text" data-f="name" maxlength="60" value="' + esc(it.name) + '" placeholder="名前" aria-label="名前">' +
        '<span class="cai-dates"><input type="date" data-f="start" value="' + esc(it.start) + '" aria-label="日付（始まり）">' +
        '<span class="cai-tilde">〜</span><input type="date" data-f="end" value="' + esc(it.end) + '" aria-label="終わり（1 日だけなら空）"></span>' +
        '<input type="text" class="cai-f-country" data-f="country" maxlength="2" value="' + esc(it.country) + '" placeholder="国" aria-label="国コード（2 文字）">' +
        '<input type="text" class="cai-f-company" data-f="company" list="svSuggestions" maxlength="80" value="' + esc(it.company) + '" placeholder="' + (it.kind === 'surcharge' ? '船会社（任意）' : '協力会社の名前') + '" aria-label="会社">' +
        '<input type="text" class="cai-f-lane" data-f="lane" maxlength="60" value="' + esc(it.lane) + '" placeholder="航路（任意）" aria-label="航路">' +
        '<input type="text" class="cai-f-amount" data-f="amount" maxlength="80" value="' + esc(it.amount) + '" placeholder="金額・詳細（任意）" aria-label="金額・詳細">' +
        '<select class="cai-f-dl" data-f="dl" aria-label="締め切りの種類">' + dlOptions(it.dl || 'free') + '</select>' +
        (S.ops && S.ops.two ? '<select class="cai-f-leg" data-f="g" aria-label="往路・復路"><option value="0"' + (it.g ? '' : ' selected') + '>往路</option><option value="1"' + (it.g ? ' selected' : '') + '>復路</option></select>' : '') +
        '<input type="text" class="cai-f-note" data-f="note" maxlength="120" value="' + esc(it.note) + '" placeholder="メモ（任意）" aria-label="メモ">' +
        (pb ? '<small class="cai-pb">⚠ ' + esc(pb) + '</small>' : '') +
        '</div>';
    }).join('') + '</div>';
    if (S.unreadable.length) {
      h += '<details class="cai-unread"><summary>⚠ 日付が読み取れなかった部分（' + S.unreadable.length + ' 件）</summary><ul>' +
        S.unreadable.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul><p class="cai-hint">必要なら、下の［＋ 行を足す］で手で入れてください。</p></details>';
    }
    h += '<button type="button" class="cai-link cai-addrow" data-cai="addrow">＋ 行を足す</button>';
    if (S.usageTxt) h += '<p class="cai-cost">' + esc(S.usageTxt) + '</p>';
    return h;
  }
  function counts() {
    const ok = S.items.filter(it => it.on && !problem(it));
    return { cal: ok.filter(it => it.kind !== 'deadline').length, dl: ok.filter(it => it.kind === 'deadline').length, bad: S.items.filter(it => it.on && problem(it)).length };
  }
  function reviewFoot() {
    const c = counts();
    const parts = [];
    if (c.cal) parts.push('カレンダーへ ' + c.cal + ' 件');
    if (c.dl) parts.push('締め切りへ ' + c.dl + ' 件');
    return '<span class="cai-foot-sum">' + (parts.join('・') || '登録するものがありません') + (c.bad ? '　<em>⚠ 直すところ ' + c.bad + ' 件</em>' : '') + '</span>' +
      '<button type="button" class="cai-btn" data-cai="back">← 文を直す</button>' +
      '<button type="button" class="cai-btn cai-pri" data-cai="save"' + ((c.cal + c.dl) && !S.busy ? '' : ' disabled') + '>' + (S.busy ? '登録しています…' : '登録する') + '</button>';
  }
  function refreshFoot() { if (S && S.step === 'review') $('caiFoot').innerHTML = reviewFoot(); }

  // ---------- 操作 ----------
  function onClick(e) {
    const b = e.target.closest('[data-cai]'); if (!b || !S) return;
    const a = b.dataset.cai;
    if (a === 'close') close();
    else if (a === 'read') read();
    else if (a === 'unfile') { S.file = null; S.images = []; render(); }
    else if (a === 'back') { S.step = 'input'; render(); statusBand(); }
    else if (a === 'save') save();
    else if (a === 'addrow') { S.items.push(blankItem()); render(); }
    else if (a === 'applyfrom') {
      const v = (($('caiFrom2') || {}).value || '').trim(); S.from = v; if (!v) return;
      S.items.forEach(it => { if ((it.kind === 'partner' || it.kind === 'surcharge') && !it.company) it.company = v; });
      render();
    }
  }
  function onInput(e) {
    if (!S) return;
    const t = e.target;
    if (t.id === 'caiText') { S.text = t.value; return; }
    if (t.id === 'caiFrom' || t.id === 'caiFrom2') { S.from = t.value.trim(); return; }
    if (t.id === 'caiFile' && e.type === 'change') { pickFile(t.files && t.files[0]); return; }
    const row = t.closest('.cai-row'); if (!row || !t.dataset.f) return;
    const it = S.items[+row.dataset.i]; if (!it) return;
    const f = t.dataset.f;
    if (f === 'on') it.on = t.checked;
    else if (f === 'g') it.g = +t.value ? 1 : 0;
    else if (f === 'country') it.country = t.value.trim().toUpperCase();
    else it[f] = t.value;
    if (f === 'kind') {
      if (it.kind === 'jp') it.country = 'JP';
      if (it.kind === 'deadline' && !it.dl) it.dl = 'free';
      render(); return;   // 種類で欄が変わる
    }
    if (e.type === 'change' || f === 'on') {   // 入力中は描き直さない（焦点を保つ）。確定したら問題の表示を更新
      const pb = problem(it);
      row.classList.toggle('is-off', !it.on);
      row.classList.toggle('is-bad', !!pb && it.on);
      let s = row.querySelector('.cai-pb');
      if (pb && !s) { s = document.createElement('small'); s.className = 'cai-pb'; row.appendChild(s); }
      if (s) { if (pb) s.textContent = '⚠ ' + pb; else s.remove(); }
    }
    refreshFoot();
  }
  function blankItem() {
    return { on: true, kind: S.ctx === 'ops' ? 'deadline' : 'partner', name: '', start: '', end: '', country: '', company: S.from || '', lane: '', amount: '', dl: 'free', note: '', g: 0 };
  }

  // ---------- ファイル ----------
  async function pickFile(f) {
    if (!f || !S) return;
    if (f.size > 25 * 1024 * 1024) { toast('⚠️ 25MB までのファイルにしてください', 'warn'); return; }
    S.file = f; S.images = [];
    try {
      if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
        const fn = window.pkiExtractPdfLines;
        const r = typeof fn === 'function' ? await fn(f) : { error: 'x' };
        if (r && r.lines && r.lines.length) {
          const txt = r.lines.map(l => Array.isArray(l) ? l.join('\t') : String(l)).join('\n');
          S.text = (S.text ? S.text + '\n' : '') + txt;
        } else {
          S.images = await pdfToImages(f);   // 文字の無い（スキャンの）PDF は画像として送る
          if (!S.images.length) { toast('⚠️ この PDF を読み込めませんでした', 'warn'); S.file = null; }
        }
      } else if (/^image\//.test(f.type)) {
        const img = await loadImage(f);
        S.images = [toJpeg(img, img.naturalWidth, img.naturalHeight)];
      } else { toast('⚠️ PDF か画像（PNG・JPEG・WebP）を選んでください', 'warn'); S.file = null; }
    } catch (e) { toast('⚠️ ファイルを読み込めませんでした', 'warn'); S.file = null; S.images = []; }
    render(); statusBand();
  }
  function loadImage(f) {
    return new Promise((res, rej) => { const u = URL.createObjectURL(f), img = new Image(); img.onload = () => { URL.revokeObjectURL(u); res(img); }; img.onerror = (e) => { URL.revokeObjectURL(u); rej(e); }; img.src = u; });
  }
  // 長辺 2000px の JPEG に作り直す（元のファイルの隠れた情報は落ちる）
  function toJpeg(src, w, h) {
    const k = Math.min(1, LONG / Math.max(w, h || 1));
    const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(src, 0, 0, cv.width, cv.height);
    return { b64: cv.toDataURL('image/jpeg', JPEG_Q).split(',')[1], type: 'image/jpeg' };
  }
  async function pdfToImages(f) {
    if (typeof window.pdfjsLib === 'undefined') return [];
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/' + pdfjsLib.version + '/pdf.worker.min.js';
    const pdf = await pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
    const out = [];
    for (let p = 1; p <= Math.min(pdf.numPages, MAX_IMAGES); p++) {
      const page = await pdf.getPage(p), vp0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(3, LONG / Math.max(vp0.width, vp0.height)) });
      const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      out.push({ b64: cv.toDataURL('image/jpeg', JPEG_Q).split(',')[1], type: 'image/jpeg' });
    }
    return out;
  }

  // ---------- AI で読む ----------
  function mask(t) {
    if (typeof window.eiAiMask === 'function') return window.eiAiMask(t);
    return String(t || '').replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<mail>').replace(/https?:\/\/\S+|www\.\S+/gi, '<url>');
  }
  async function read() {
    if (!S || S.busy) return;
    const text = String(S.text || '').trim();
    if (!text && !S.images.length) { toast('お知らせの文を貼り付けるか、PDF・画像を選んでください', 'warn'); return; }
    if (typeof window.aiOcrPost !== 'function') { toast('⚠️ AI 読み取りの部品が読み込まれていません', 'warn'); return; }
    const st = typeof window.aiOcrStatus === 'function' ? await window.aiOcrStatus(false) : null;
    if (!st || !st.ready) { toast('🤖 ' + ((typeof window.aiOcrStatusText === 'function' && window.aiOcrStatusText(st)) || 'AI 読み取りはまだ使えません（準備中）'), 'warn', 7000); return; }
    const useImg = !text && S.images.length > 0;
    const masked = useImg ? '' : mask(text).slice(0, 20000);
    // 送る前の確認
    const box = document.createElement('div'); box.className = 'cai-pv';
    if (useImg) {
      box.innerHTML = '<p>画像 ' + S.images.length + ' 枚をそのまま送ります（画像の中の文字は伏せられません）。</p>' +
        ['宛先・署名・連絡先が写っていない（必要なら切り抜いた画像を選び直す）', 'お客様の名前・案件の番号など、送ってはいけないものが写っていない', '社内の決まりで、このお知らせを AI に送ってよい']
          .map((t, i) => '<label class="cai-ok"><input type="checkbox" class="cai-ck2" data-n="' + i + '"> ' + esc(t) + '</label>').join('');
    } else {
      box.innerHTML = '<div class="cai-pv-h">送る文（社名・人名・連絡先は伏せてあります）</div><pre></pre>' +
        '<label class="cai-ok"><input type="checkbox" class="cai-ck2"> 社内の決まりで、このお知らせを AI に送ってよいことを確認した</label>';
      box.querySelector('pre').textContent = masked;
    }
    if (typeof window.aiUsageLoad === 'function') {
      const sum = await window.aiUsageLoad(false);
      const hh = typeof window.aiUsageHtml === 'function' ? window.aiUsageHtml(sum) : '';
      if (hh) box.insertAdjacentHTML('beforeend', '<div class="cai-pv-cost">' + hh + '</div>');
    }
    box.insertAdjacentHTML('beforeend', '<p class="ai-safe-note">AI の読み取りはまちがえることがあります。登録する前に、日付・種類・名前を元のお知らせと見比べてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></p>');   // ⚠ AI を使うときの注意
    const go = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: 'AI で日付を読み取りますか？', lines: ['次の内容を外部の AI（Claude）に送ります。伏せ忘れがあれば「やめる」を押し、文を直してください。'], content: box, okLabel: 'AI で読む（外部に送る）' })
      : confirm('外部の AI に送りますか？');
    if (!go || !S) return;
    const cks = Array.from(box.querySelectorAll('.cai-ck2'));
    if (!cks.length || cks.some(c => !c.checked)) { toast('送る前の確認にチェックを入れてください（送っていません）', 'warn'); return; }
    S.busy = true; render();
    const all = [], unread = []; let usage = null, err = '';
    const reqs = useImg ? S.images.map(im => ({ action: 'readDates', image: im.b64, mediaType: im.type, today: today() })) : [{ action: 'readDates', text: masked, today: today() }];
    for (const body of reqs) {
      const r = await window.aiOcrPost(body);
      if (r && r.usage) usage = addUsage(usage, r.usage);
      if (!r || !r.ok) { err = (r && r.message) || 'AI で読み取れませんでした'; break; }
      (r.items || []).forEach(x => all.push(x));
      (r.unreadable || []).forEach(x => unread.push(x));
    }
    if (usage && typeof window.aiUsageDirty === 'function') window.aiUsageDirty();
    if (!S) return;
    S.busy = false;
    const costTxt = usage && typeof window.aiUsageText === 'function' ? window.aiUsageText(usage) : '';
    if (err && !all.length) { render(); toast('⚠️ ' + err + (costTxt ? '　' + costTxt : ''), 'warn', 7000); return; }
    if (err) toast('⚠️ 一部のページを読めませんでした：' + err, 'warn', 7000);
    S.items = all.map(x => fromAi(x));
    S.unreadable = unread;
    S.usageTxt = costTxt;
    S.step = 'review';
    await markRegistered();
    render();
  }
  function addUsage(a, b) {
    if (!a) return Object.assign({}, b);
    ['input', 'output', 'cacheRead', 'cacheWrite', 'total'].forEach(k => { a[k] = (+a[k] || 0) + (+b[k] || 0); });
    a.usd = (a.usd == null || b.usd == null) ? null : Math.round((a.usd + b.usd) * 1e6) / 1e6;
    return a;
  }
  // AI の結果 → 画面の行。締め切りは進行管理から開いたときだけ既定で登録する
  function fromAi(x) {
    const it = {
      on: true, kind: String(x.kind || 'partner'), name: String(x.name || ''), start: String(x.start || ''), end: String(x.end || ''),
      country: String(x.country || ''), company: '', lane: String(x.lane || ''), amount: String(x.amount || ''), dl: String(x.dl || 'free'), note: String(x.note || ''), g: 0,
    };
    if (it.kind === 'partner' || it.kind === 'surcharge') it.company = S.from || '';
    if (it.kind === 'deadline' && !S.ops) it.on = false;
    if (S.ctx === 'ops' && it.kind !== 'deadline') it.on = false;   // 進行管理から開いたときは、締め切り以外は既定で登録しない（選べばカレンダーへ）
    return it;
  }

  // ---------- 登録済みの確認 ----------
  function db() { return window.SupabaseClient || (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null); }
  const norm = (v) => String(v || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  function keyOf(it) {
    if (it.kind === 'surcharge') return ['s', norm(it.name), it.start, norm(it.company)].join('|');
    return ['h', it.kind, norm(it.name), it.start, it.kind === 'partner' ? norm(it.company) : (it.country || '')].join('|');
  }
  async function existing(items) {
    const c = db(); const out = new Set();
    const cal = items.filter(it => it.kind !== 'deadline' && /^\d{4}-\d{2}-\d{2}$/.test(it.start));
    if (!c || !cal.length) return out;
    const dates = cal.map(it => it.start).sort();
    try {
      const [h, s] = await Promise.all([
        c.from('calendar_holidays').select('source_type,country_code,company_name,event_date,name').gte('event_date', dates[0]).lte('event_date', dates[dates.length - 1]),
        c.from('calendar_surcharges').select('surcharge_name,carrier,valid_from').gte('valid_from', dates[0]).lte('valid_from', dates[dates.length - 1]),
      ]);
      (h.data || []).forEach(r => out.add(['h', r.source_type, norm(r.name), String(r.event_date).slice(0, 10), r.source_type === 'partner' ? norm(r.company_name) : (r.country_code || '')].join('|')));
      (s.data || []).forEach(r => out.add(['s', norm(r.surcharge_name), String(r.valid_from).slice(0, 10), norm(r.carrier)].join('|')));
    } catch (e) { /* 確認できなくても続ける（登録のときに重なりは断られる） */ }
    return out;
  }
  async function markRegistered() {
    const ex = await existing(S.items);
    S.items.forEach(it => { if (ex.has(keyOf(it))) { it.on = false; it.note = it.note || ''; it.dup = true; } });
    const n = S.items.filter(it => it.dup).length;
    if (n) toast('ℹ️ すでに登録済みの ' + n + ' 件はチェックを外しました', 'info', 5000);
  }

  // ---------- 登録 ----------
  async function save() {
    if (!S || S.busy) return;
    const ok = S.items.filter(it => it.on && !problem(it));
    if (!ok.length) return;
    const cal = ok.filter(it => it.kind !== 'deadline'), dls = ok.filter(it => it.kind === 'deadline');
    S.busy = true; refreshFoot();
    let nCal = 0, nDup = 0, nErr = 0, lastErr = '';
    if (cal.length) {
      const c = db();
      const me = typeof window.cloudCurrentEmail === 'function' ? window.cloudCurrentEmail() : null;
      const ex = await existing(cal);
      for (const it of cal) {
        if (ex.has(keyOf(it))) { nDup++; continue; }
        let res;
        try {
          if (it.kind === 'surcharge') {
            res = await c.from('calendar_surcharges').insert({ surcharge_name: it.name, carrier: it.company || null, trade_lane: it.lane || null, valid_from: it.start, valid_to: it.end || null, amount_note: it.amount || null, note: it.note || null, created_by: me || null });
          } else {
            res = await c.from('calendar_holidays').insert({ source_type: it.kind, country_code: it.kind === 'partner' ? null : (it.country || null), company_name: it.kind === 'partner' ? it.company : null, event_date: it.start, end_date: it.end || null, name: it.name, note: it.note || null, created_by: me || null });
          }
        } catch (e) { res = { error: { message: String(e && e.message || e) } }; }
        if (res && res.error) {
          if (res.error.code === '23505') nDup++;
          else { nErr++; lastErr = res.error.message || ''; }
        } else { nCal++; ex.add(keyOf(it)); }
      }
    }
    let nDl = 0;
    if (dls.length && typeof window.opsApplyDeadlines === 'function') {
      nDl = window.opsApplyDeadlines(dls.map(it => ({ dl: it.dl, name: it.name, date: it.start, note: it.note, g: it.g })));
    }
    if (!S) return;
    S.busy = false;
    const msg = [];
    if (nCal) msg.push('カレンダーに ' + nCal + ' 件');
    if (nDl) msg.push('締め切りに ' + nDl + ' 件');
    if (nCal && typeof window.calReload === 'function' && document.querySelector('#tab-calendar.active')) window.calReload();
    if (nErr) {
      refreshFoot();
      toast('⚠️ 登録できなかったものがあります（' + nErr + ' 件）：' + lastErr + (msg.length ? '／' + msg.join('・') + ' は登録しました' : ''), 'warn', 9000);
      return;
    }
    toast(msg.length ? '✅ ' + msg.join('・') + ' 登録しました' + (nDup ? '（登録済みの ' + nDup + ' 件は除きました）' : '') : 'ℹ️ すべて登録済みでした（' + nDup + ' 件）', msg.length ? 'success' : 'info', 5000);
    close();
  }

  window.calAiOpen = open;
  // PDF・画像をこの窓にドラッグ&ドロップしても読み込む（js/file-drop.js）。① 入れる画面のときだけ・読み取り中は受けない
  (window.fileDropZones = window.fileDropZones || []).push({
    sel: '#caiModal:not([hidden])', box: '.cai-box', kinds: ['pdf', 'image'], label: 'ここに PDF・画像を落とすと読み込みます',
    ok: () => !!S && S.step === 'input' && !S.busy,
    onFile: (f) => pickFile(f),
  });
  window.calAiClose = close;
  window.calAiState = () => S;   // 試験用
})();
