// ========== 📜 船会社のキャンセル規定（リンク集の会社カード・2026-12） ==========
// 会社ごとに「いつキャンセルしたら → いくらかかるか」の表と注意点を持つ（チーム共有）。
//   保存先：表 carrier_cancel_policies（docs/sql/carrier-cancel-policies.sql）。表が無いときは何も出さない。
//   AI：原文（文・PDF・画像）を Edge Function「ai-ocr」の action:'readCancel' に送り、表の下書きを作る。
//       下書きは人が確かめて直してから保存する。確かめるまでは「🤖 AI の下書き」の印（status='ai'）。
//   リンク集（bookmarks.js）の会社カードに cpolTileHtml(name) を差し込み、見積のサブコン見出しの
//   「🔖 BOOKMARK」の小窓にも cpolPopHtml(names) で要点を出す。
(function () {
  'use strict';
  const TABLE = 'carrier_cancel_policies';
  const MAX_IMAGES = 4, LONG = 2000, JPEG_Q = 0.85;
  let _rows = [];          // 読み込んだ規定
  let _ready = null;       // true＝表がある／false＝表が無い（SQL 未実行）／null＝まだ読んでいない
  let _loadedAt = 0;
  let _loading = null;
  const _open = new Set(); // 原文を開いている規定の id
  let S = null;            // 編集中の状態

  const esc = s => (typeof window.escHtml === 'function' ? window.escHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms || 3000); };
  const db = () => window.SupabaseClient || null;
  const httpUrl = u => { const t = String(u || '').trim(); return /^https?:\/\/\S+$/i.test(t) ? t : ''; };
  const fmtDate = ts => { if (!ts) return ''; const d = new Date(ts); return isNaN(d) ? '' : d.toLocaleDateString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit' }); };
  const who = email => (typeof window._bmNameFor === 'function' ? window._bmNameFor(email) : (email ? String(email).split('@')[0] : '不明'));
  const norm = s => String(s || '').toLowerCase().replace(/[\s　・.,，、()（）-]/g, '');

  // ---------- 読み込み ----------
  async function load(force) {
    if (_loading) return _loading;
    if (!force && _ready !== null && Date.now() - _loadedAt < 5 * 60 * 1000) return;
    const c = db(); if (!c) return;
    _loading = (async () => {
      const { data, error } = await c.from(TABLE).select('*').order('carrier').order('effective_from', { ascending: false, nullsFirst: false }).order('updated_at', { ascending: false });
      if (error) { _ready = /does not exist|schema cache|relation/i.test(error.message || '') ? false : _ready; _rows = []; }
      else { _ready = true; _rows = data || []; }
      _loadedAt = Date.now();
    })();
    try { await _loading; } finally { _loading = null; }
  }
  const forCarrier = name => _rows.filter(r => r.carrier === name);
  function forNames(names) {
    const keys = new Set((names || []).map(norm).filter(Boolean));
    return _rows.filter(r => keys.has(norm(r.carrier)));
  }
  const sumOf = r => (r && r.summary && typeof r.summary === 'object') ? r.summary : {};

  // ---------- 会社カードの中の箱 ----------
  function statusChip(r) {
    return r.status === 'confirmed'
      ? `<span class="cpol-tag cpol-ok" title="人が原文と見比べて確かめました">✓ 確認済み ${esc(who(r.confirmed_by))} ${esc(fmtDate(r.confirmed_at))}</span>`
      : `<span class="cpol-tag cpol-ai" title="AI が作った下書きのままです。原文と見比べて「✎ 直す」→「✓ 確かめて保存」を押してください">🤖 AI の下書き・未確認</span>`;
  }
  function tableHtml(rows) {
    if (!rows || !rows.length) return '';
    return '<table class="cpol-table"><thead><tr><th>いつキャンセルしたか</th><th>かかる料金</th></tr></thead><tbody>' +
      rows.map(x => `<tr><td>${esc(x.when)}${x.note ? `<div class="cpol-rnote">${esc(x.note)}</div>` : ''}</td><td>${esc(x.fee)}</td></tr>`).join('') +
      '</tbody></table>';
  }
  function policyHtml(r) {
    const s = sumOf(r);
    const meta = [r.scope ? esc(r.scope) : '', r.effective_from ? '適用 ' + esc(String(r.effective_from).replace(/-/g, '/')) + '〜' : ''].filter(Boolean).join(' ・ ');
    const notes = (s.notes || []).filter(Boolean);
    const open = _open.has(r.id);
    const src = open ? `<div class="cpol-src">` +
        (httpUrl(r.source_url) ? `<div>🔗 <a href="${esc(httpUrl(r.source_url))}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${esc(r.source_url)}</a></div>` : '') +
        ((s.basis || []).length ? `<div class="cpol-basis"><b>AI が読んだ根拠</b>${s.basis.map(b => `<div>「${esc(b)}」</div>`).join('')}</div>` : '') +
        (r.source_text ? `<pre class="cpol-srctext">${esc(r.source_text)}</pre>` : (httpUrl(r.source_url) ? '' : '<div class="cpol-muted">原文は登録されていません</div>')) +
      `</div>` : '';
    return `<div class="cpol-item${r.status === 'confirmed' ? '' : ' is-ai'}" data-cpol-id="${esc(r.id)}">
      <div class="cpol-ihead">${statusChip(r)}${meta ? `<span class="cpol-meta">${meta}</span>` : ''}</div>
      ${s.summary ? `<div class="cpol-summary">${esc(s.summary)}</div>` : ''}
      ${tableHtml(s.rows)}
      ${notes.length ? `<ul class="cpol-notes">${notes.map(n => `<li>⚠ ${esc(n)}</li>`).join('')}</ul>` : ''}
      <div class="cpol-btns">
        <button type="button" data-cpol="src">${open ? '▾ 原文を閉じる' : '📄 原文を見る'}</button>
        <button type="button" data-cpol="edit">✎ 直す</button>
        <button type="button" data-cpol="hist">🕘 履歴</button>
        <button type="button" data-cpol="del" class="cpol-del" title="この規定を削除">🗑</button>
      </div>${src}
    </div>`;
  }
  // リンク集の会社カードに差し込む HTML（表が無い・未ログインのときは空）
  function tileHtml(name) {
    if (_ready !== true || !name || name === '汎用') return '';
    const list = forCarrier(name);
    const addBtn = `<button type="button" class="cpol-add" data-cpol="add" data-cpol-carrier="${esc(name)}">${list.length ? '＋ 別の規定を追加' : '＋ 📜 キャンセル規定'}</button>`;
    if (!list.length) return `<div class="cpol-row cpol-empty">${addBtn}</div>`;
    return `<div class="cpol-row"><div class="cpol-title">📜 キャンセル規定</div>${list.map(policyHtml).join('')}${addBtn}</div>`;
  }
  // 見積の「🔖 BOOKMARK」小窓に出す要点（names＝代表名・別名）
  function popHtml(names) {
    if (_ready !== true) return '';
    const list = forNames(names);
    if (!list.length) return '';
    return `<div class="cpol-pop"><div class="cpol-pop-h">📜 キャンセル規定</div>` + list.map(r => {
      const s = sumOf(r);
      return `<div class="cpol-pop-item">${statusChip(r)}${r.scope ? ` <span class="cpol-meta">${esc(r.scope)}</span>` : ''}` +
        (s.summary ? `<div class="cpol-summary">${esc(s.summary)}</div>` : '') + tableHtml(s.rows) + `</div>`;
    }).join('') + `</div>`;
  }

  // ---------- 押したときの動き（会社カードの中・委譲） ----------
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-cpol]');
    if (!b || !b.closest('#bmListWrap')) return;
    e.stopPropagation();
    const a = b.dataset.cpol;
    if (a === 'add') { openEditor({ carrier: b.dataset.cpolCarrier }); return; }
    const item = b.closest('[data-cpol-id]'); if (!item) return;
    const r = _rows.find(x => x.id === item.dataset.cpolId); if (!r) return;
    if (a === 'src') { if (_open.has(r.id)) _open.delete(r.id); else _open.add(r.id); rerender(); }
    else if (a === 'edit') openEditor(r);
    else if (a === 'hist') openHistory(r);
    else if (a === 'del') removePolicy(r);
  }, true);
  function rerender() { if (typeof window._bmApply === 'function') window._bmApply(); }

  async function removePolicy(r) {
    const ok = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: 'このキャンセル規定を削除しますか？', lines: [r.carrier + (r.scope ? '（' + r.scope + '）' : ''), '削除した内容は 🕘 履歴に残ります。'], okLabel: '削除する', danger: true })
      : confirm('削除しますか？');
    if (!ok) return;
    const { error } = await db().from(TABLE).delete().eq('id', r.id);
    if (error) { toast('⚠️ 削除できませんでした：' + error.message, 'warn', 6000); return; }
    toast('🗑 キャンセル規定を削除しました', 'success');
    await load(true); rerender();
  }

  // ---------- 登録・直す画面 ----------
  function ensureModal() {
    let m = document.getElementById('cpolModal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'cpolModal'; m.className = 'cpol-modal';
    m.innerHTML = '<div class="cpol-box" role="dialog" aria-modal="true" aria-labelledby="cpolTitle"></div>';
    m.addEventListener('mousedown', e => { if (e.target === m) close(); });
    m.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    m.addEventListener('click', onModalClick);
    m.addEventListener('input', onModalInput);
    m.addEventListener('change', e => { if (e.target.id === 'cpolFile') pickFile(e.target.files && e.target.files[0]); });
    document.body.appendChild(m);
    return m;
  }
  function openEditor(r) {
    const s = sumOf(r);
    S = {
      id: r.id || null, carrier: r.carrier || '', scope: r.scope || '', effective: r.effective_from || '',
      url: r.source_url || '', text: r.source_text || '', images: [], fileName: '',
      summary: s.summary || '', rows: (s.rows || []).map(x => ({ when: x.when || '', fee: x.fee || '', note: x.note || '' })),
      notes: (s.notes || []).join('\n'), basis: (s.basis || []).slice(), unreadable: [],
      status: r.status || 'ai', busy: false, fromAi: false, usage: null,
    };
    if (!S.rows.length) S.rows.push({ when: '', fee: '', note: '' });
    ensureModal().classList.add('open');
    render();
    setTimeout(() => { const t = document.getElementById('cpolText'); if (t && !S.id) t.focus(); }, 30);
  }
  function close() { const m = document.getElementById('cpolModal'); if (m) m.classList.remove('open'); S = null; }

  function render() {
    const m = document.getElementById('cpolModal'); if (!m || !S) return;
    const box = m.querySelector('.cpol-box');
    const rowsHtml = S.rows.map((x, i) => `<tr>
        <td><input class="cpol-in" data-k="when" data-i="${i}" value="${esc(x.when)}" placeholder="例：CY CUT の 6 日前〜2 日前"></td>
        <td><input class="cpol-in" data-k="fee" data-i="${i}" value="${esc(x.fee)}" placeholder="例：USD 100 / 本"></td>
        <td><input class="cpol-in" data-k="note" data-i="${i}" value="${esc(x.note)}" placeholder="（あれば）リーファーだけ など"></td>
        <td><button type="button" class="cpol-x" data-a="delrow" data-i="${i}" title="この行を消す">✕</button></td></tr>`).join('');
    box.innerHTML = `
      <div class="cpol-mhead"><h3 id="cpolTitle">📜 キャンセル規定を${S.id ? '直す' : '登録'}（${esc(S.carrier)}）</h3>
        <button type="button" class="cpol-close" data-a="close" title="閉じる">✕</button></div>
      <div class="cpol-mbody">
        <section class="cpol-col">
          <div class="cpol-step">① 原文を貼る／PDF・画像を入れる</div>
          <textarea id="cpolText" class="cpol-text" placeholder="船会社から届いたキャンセル規定の文を貼り付けます（英語のままで大丈夫です）">${esc(S.text)}</textarea>
          <div class="cpol-filebar">
            <label class="cpol-file">📎 PDF・画像を選ぶ<input type="file" id="cpolFile" accept="application/pdf,.pdf,image/png,image/jpeg,image/webp" hidden></label>
            ${S.fileName ? '' : '<span class="fdrop-tip">ドラッグ&ドロップでも入れられます</span>'}
            ${S.fileName ? `<span class="cpol-muted">${esc(S.fileName)}${S.images.length ? `（画像 ${S.images.length} 枚）` : '（文を取り出しました）'} <button type="button" class="cpol-x" data-a="clearfile" title="外す">✕</button></span>` : ''}
          </div>
          <label class="cpol-lbl">原文の場所（URL・あれば）<input id="cpolUrl" class="cpol-in" value="${esc(S.url)}" placeholder="https://…"></label>
          <button type="button" class="cpol-ai-btn" data-a="ai"${S.busy ? ' disabled' : ''}>${S.busy ? '🤖 要約しています…' : '🤖 AI で要約する'}</button>
          <p class="cpol-muted">AI は表の下書きを作るだけです。まちがえることがあるので、② の表を原文と見比べてから保存してください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></p>
        </section>
        <section class="cpol-col">
          <div class="cpol-step">② 表を確かめる・直す ${S.fromAi ? '<span class="cpol-tag cpol-ai">🤖 AI の下書き</span>' : ''}</div>
          <div class="cpol-grid2">
            <label class="cpol-lbl">当てはまる範囲<input id="cpolScope" class="cpol-in" value="${esc(S.scope)}" placeholder="例：輸出 FCL・日本発全航路"></label>
            <label class="cpol-lbl">適用開始日<input id="cpolEff" type="date" class="cpol-in" value="${esc(S.effective)}"></label>
          </div>
          <label class="cpol-lbl">ひとことで<input id="cpolSum" class="cpol-in" value="${esc(S.summary)}" placeholder="例：CY CUT の 7 日前までは無料、それ以降は 1 本 USD 100〜200"></label>
          <table class="cpol-etable"><thead><tr><th>いつキャンセルしたか</th><th>かかる料金</th><th>この行だけの条件</th><th></th></tr></thead><tbody>${rowsHtml}</tbody></table>
          <button type="button" class="cpol-addrow" data-a="addrow">＋ 行を追加</button>
          <label class="cpol-lbl">注意点（1 行に 1 つ）<textarea id="cpolNotes" class="cpol-notes-in" placeholder="例：キャンセルはメールで連絡（電話は不可）">${esc(S.notes)}</textarea></label>
          ${S.basis.length ? `<details class="cpol-basis"><summary>AI が読んだ根拠（原文の一部）${S.basis.length} 件</summary>${S.basis.map(b => `<div>「${esc(b)}」</div>`).join('')}</details>` : ''}
          ${S.unreadable.length ? `<div class="cpol-warn">⚠ AI が読めなかった部分：${S.unreadable.map(esc).join(' ／ ')}</div>` : ''}
          ${S.usage && typeof window.aiUsageText === 'function' ? `<div class="cpol-muted">${esc(window.aiUsageText(S.usage))}</div>` : ''}
        </section>
      </div>
      <div class="cpol-mfoot">
        <button type="button" data-a="close">閉じる</button>
        <button type="button" data-a="save-ai" title="確かめるのはあとで（「🤖 AI の下書き・未確認」の印のまま残ります）">あとで確かめる（下書きで保存）</button>
        <button type="button" class="cpol-primary" data-a="save-ok">✓ 確かめて保存</button>
      </div>`;
  }
  function onModalInput(e) {
    if (!S) return;
    const t = e.target;
    if (t.matches('.cpol-in[data-k]')) { const r = S.rows[+t.dataset.i]; if (r) r[t.dataset.k] = t.value; return; }
    const map = { cpolText: 'text', cpolUrl: 'url', cpolScope: 'scope', cpolEff: 'effective', cpolSum: 'summary', cpolNotes: 'notes' };
    if (map[t.id]) S[map[t.id]] = t.value;
  }
  function onModalClick(e) {
    const b = e.target.closest('[data-a]'); if (!b || !S) return;
    const a = b.dataset.a;
    if (a === 'close') close();
    else if (a === 'addrow') { S.rows.push({ when: '', fee: '', note: '' }); render(); }
    else if (a === 'delrow') { S.rows.splice(+b.dataset.i, 1); if (!S.rows.length) S.rows.push({ when: '', fee: '', note: '' }); render(); }
    else if (a === 'clearfile') { S.images = []; S.fileName = ''; render(); }
    else if (a === 'ai') readAi();
    else if (a === 'save-ok') save(true);
    else if (a === 'save-ai') save(false);
  }

  // ---------- ファイル（PDF は文を取り出す。文の無い PDF・画像は画像として送る） ----------
  async function pickFile(f) {
    if (!f || !S) return;
    if (f.size > 25 * 1024 * 1024) { toast('⚠️ 25MB までのファイルにしてください', 'warn'); return; }
    S.images = []; S.fileName = f.name;
    try {
      if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
        const txt = await pdfText(f);
        if (txt.trim()) S.text = (S.text.trim() ? S.text.trim() + '\n\n' : '') + txt.trim();
        else { S.images = await pdfToImages(f); if (!S.images.length) { toast('⚠️ この PDF を読み込めませんでした', 'warn'); S.fileName = ''; } }
      } else if (/^image\//.test(f.type)) {
        const img = await loadImage(f);
        S.images = [toJpeg(img, img.naturalWidth, img.naturalHeight)];
      } else { toast('⚠️ PDF か画像（PNG・JPEG・WebP）を選んでください', 'warn'); S.fileName = ''; }
    } catch (_) { toast('⚠️ ファイルを読み込めませんでした', 'warn'); S.images = []; S.fileName = ''; }
    render();
  }
  async function pdfDoc(f) {
    if (typeof window.pdfjsLib === 'undefined') throw new Error('pdfjs');
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/' + pdfjsLib.version + '/pdf.worker.min.js';
    return pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
  }
  async function pdfText(f) {
    const pdf = await pdfDoc(f); const out = [];
    for (let p = 1; p <= Math.min(pdf.numPages, 20); p++) {
      const tc = await (await pdf.getPage(p)).getTextContent();
      let line = '', lastY = null;
      tc.items.forEach(it => { const y = it.transform ? Math.round(it.transform[5]) : 0; if (lastY !== null && Math.abs(y - lastY) > 2) { out.push(line); line = ''; } line += (line && !/\s$/.test(line) ? ' ' : '') + it.str; lastY = y; });
      if (line) out.push(line);
    }
    return out.join('\n');
  }
  async function pdfToImages(f) {
    const pdf = await pdfDoc(f); const out = [];
    for (let p = 1; p <= Math.min(pdf.numPages, MAX_IMAGES); p++) {
      const page = await pdf.getPage(p), vp0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(3, LONG / Math.max(vp0.width, vp0.height)) });
      const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      out.push({ b64: cv.toDataURL('image/jpeg', JPEG_Q).split(',')[1], type: 'image/jpeg' });
    }
    return out;
  }
  function loadImage(f) {
    return new Promise((res, rej) => { const u = URL.createObjectURL(f), img = new Image(); img.onload = () => { URL.revokeObjectURL(u); res(img); }; img.onerror = e => { URL.revokeObjectURL(u); rej(e); }; img.src = u; });
  }
  function toJpeg(src, w, h) {   // 長辺 2000px の JPEG に作り直す（元のファイルの隠れた情報は落ちる）
    const k = Math.min(1, LONG / Math.max(w, h || 1));
    const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(src, 0, 0, cv.width, cv.height);
    return { b64: cv.toDataURL('image/jpeg', JPEG_Q).split(',')[1], type: 'image/jpeg' };
  }

  // ---------- AI で要約 ----------
  function mask(t) {   // 船会社の規定は公開の文が多いが、担当者の連絡先は伏せて送る
    let s = String(t || '');
    s = s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<mail>').replace(/https?:\/\/\S+|www\.\S+/gi, '<url>');
    s = s.replace(/(?:\+\d{1,3}[- ]?)?\(?0\d{1,4}\)?[-－‐]\d{1,4}[-－‐]\d{3,4}/g, '<tel>');
    return s;
  }
  async function readAi() {
    if (!S || S.busy) return;
    const text = String(S.text || '').trim();
    const useImg = !text && S.images.length > 0;
    if (!text && !useImg) { toast('キャンセル規定の文を貼り付けるか、PDF・画像を選んでください', 'warn'); return; }
    if (typeof window.aiOcrPost !== 'function') { toast('⚠️ AI 読み取りの部品が読み込まれていません', 'warn'); return; }
    const st = typeof window.aiOcrStatus === 'function' ? await window.aiOcrStatus(false) : null;
    if (!st || !st.ready) { toast('🤖 ' + ((typeof window.aiOcrStatusText === 'function' && window.aiOcrStatusText(st)) || 'AI 読み取りはまだ使えません（準備中）'), 'warn', 7000); return; }
    const masked = useImg ? '' : mask(text).slice(0, 20000);
    const box = document.createElement('div'); box.className = 'cpol-pv';
    if (useImg) {
      box.innerHTML = '<p>画像 ' + S.images.length + ' 枚をそのまま送ります（画像の中の文字は伏せられません）。</p>' +
        '<label class="cpol-ok"><input type="checkbox" class="cpol-ck"> 担当者の名前・連絡先・お客様の情報が写っていないことを確かめた</label>';
    } else {
      box.innerHTML = '<div class="cpol-pv-h">送る文（メールアドレス・URL・電話番号は伏せてあります）</div><pre></pre>' +
        '<label class="cpol-ok"><input type="checkbox" class="cpol-ck"> 社内の決まりで、この文を AI に送ってよいことを確かめた</label>';
      box.querySelector('pre').textContent = masked;
    }
    if (typeof window.aiUsageLoad === 'function') {
      const sum = await window.aiUsageLoad(false);
      const hh = typeof window.aiUsageHtml === 'function' ? window.aiUsageHtml(sum) : '';
      if (hh) box.insertAdjacentHTML('beforeend', '<div class="cpol-pv-cost">' + hh + '</div>');
    }
    box.insertAdjacentHTML('beforeend', '<p class="ai-safe-note">AI の要約はまちがえることがあります。保存する前に、金額・時期を原文と見比べてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></p>');
    const go = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: 'キャンセル規定を AI で要約しますか？', lines: ['次の内容を外部の AI（Claude）に送ります。'], content: box, okLabel: 'AI で要約する（外部に送る）' })
      : confirm('外部の AI に送りますか？');
    if (!go || !S) return;
    if (!box.querySelector('.cpol-ck').checked) { toast('送る前の確認にチェックを入れてください（送っていません）', 'warn'); return; }
    S.busy = true; render();
    let r = null;
    try {
      r = await window.aiOcrPost(useImg ? { action: 'readCancel', images: S.images.slice(0, MAX_IMAGES).map(im => ({ image: im.b64, mediaType: im.type })) } : { action: 'readCancel', text: masked });
    } finally { if (S) S.busy = false; }
    if (r && r.usage && typeof window.aiUsageDirty === 'function') window.aiUsageDirty();
    if (!S) return;
    if (!r || !r.ok) {
      render();
      const oldFn = r && r.error === 'bad_action';
      toast('⚠️ ' + (oldFn ? 'サーバー側の AI の部品が古いため、キャンセル規定を要約できません（管理者が ai-ocr を入れ直す必要があります）' : ((r && r.message) || 'AI で要約できませんでした')), 'warn', 8000);
      return;
    }
    applyAi(r);
  }
  // AI の結果を画面の欄へ（試験からも呼ぶ）
  function applyAi(r) {
    if (!S) return;
    S.summary = r.summary || S.summary;
    if (r.scope && !S.scope) S.scope = r.scope;
    if (r.effective && !S.effective) S.effective = r.effective;
    const rows = (r.rows || []).map(x => ({ when: x.when || '', fee: x.fee || '', note: x.note || '' })).filter(x => x.when || x.fee);
    if (rows.length) S.rows = rows;
    if ((r.notes || []).length) S.notes = r.notes.join('\n');
    S.basis = r.basis || []; S.unreadable = r.unreadable || []; S.usage = r.usage || null;
    S.fromAi = true; S.status = 'ai';
    render();
    toast('🤖 表の下書きを作りました。原文と見比べてから保存してください', 'info', 4000);
  }

  // ---------- 保存 ----------
  async function save(confirmed) {
    if (!S) return;
    const rows = S.rows.map(x => ({ when: x.when.trim(), fee: x.fee.trim(), note: x.note.trim() })).filter(x => x.when || x.fee);
    const notes = String(S.notes || '').split('\n').map(t => t.trim()).filter(Boolean);
    if (!rows.length && !S.summary.trim() && !notes.length) { toast('表か注意点を 1 つ以上入れてください', 'warn'); return; }
    if (S.url && !httpUrl(S.url)) { toast('原文の場所は https:// から始まる URL を入れてください', 'warn'); return; }
    const c = db(); if (!c) return;
    const { data: sd } = await c.auth.getSession();
    const email = sd?.session?.user?.email || null;
    if (!email) { toast('ログインしてください', 'warn'); return; }
    const row = {
      carrier: S.carrier, scope: S.scope.trim() || null, effective_from: S.effective || null,
      source_text: String(S.text || '').trim() || null, source_url: httpUrl(S.url) || null,
      summary: { summary: S.summary.trim(), rows, notes, basis: S.basis },
      status: confirmed ? 'confirmed' : 'ai',
      confirmed_by: confirmed ? email : null, confirmed_at: confirmed ? new Date().toISOString() : null,
    };
    const q = S.id ? c.from(TABLE).update(row).eq('id', S.id) : c.from(TABLE).insert(row);
    const { error } = await q;
    if (error) {
      toast(/does not exist|schema cache|relation/i.test(error.message || '') ? '⚠️ キャンセル規定の表がまだありません（docs/sql/carrier-cancel-policies.sql を Supabase で実行してください）' : '⚠️ 保存できませんでした：' + error.message, 'warn', 8000);
      return;
    }
    toast(confirmed ? '✅ キャンセル規定を保存しました（確認済み）' : '💾 下書きとして保存しました（🤖 未確認の印が付きます）', 'success', 3000);
    close();
    await load(true); rerender();
  }

  // ---------- 履歴 ----------
  async function openHistory(r) {
    const { data, error } = await db().from('carrier_cancel_policy_history').select('action, changed_by, changed_at, old_data, new_data').eq('policy_id', r.id).order('changed_at', { ascending: false }).limit(50);
    const box = document.createElement('div'); box.className = 'cpol-hist';
    if (error) box.innerHTML = '<p>履歴を読み込めませんでした：' + esc(error.message) + '</p>';
    else if (!(data || []).length) box.innerHTML = '<p>履歴はまだありません。</p>';
    else box.innerHTML = '<ul>' + data.map(h => {
      const nd = h.new_data || {}, od = h.old_data || {};
      const act = h.action === 'INSERT' ? '登録' : h.action === 'DELETE' ? '削除' : (od.status !== 'confirmed' && nd.status === 'confirmed' ? '確認済みにした' : '直した');
      const rows = ((nd.summary || {}).rows || []).length;
      return `<li><b>${esc(fmtDate(h.changed_at))} ${esc(new Date(h.changed_at).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }))}</b> ${esc(who(h.changed_by))}：${act}` +
        (h.action !== 'DELETE' ? `<span class="cpol-muted">（表 ${rows} 行${nd.scope ? '・' + esc(nd.scope) : ''}）</span>` : '') + '</li>';
    }).join('') + '</ul>';
    if (typeof window.uiConfirm === 'function') await window.uiConfirm({ title: '🕘 キャンセル規定の履歴（' + r.carrier + '）', content: box, okLabel: 'OK', cancelLabel: '閉じる' });
  }

  window.cpolLoad = load;
  // PDF・画像をこの窓にドラッグ&ドロップしても読み込む（js/file-drop.js）。要約している間は受けない
  (window.fileDropZones = window.fileDropZones || []).push({
    sel: '#cpolModal.open', box: '.cpol-box', kinds: ['pdf', 'image'], label: 'ここに PDF・画像を落とすと読み込みます',
    ok: () => !!S && !S.busy,
    onFile: (f) => pickFile(f),
  });
  window.cpolTileHtml = tileHtml;
  window.cpolPopHtml = popHtml;
  window.cpolOpenEditor = openEditor;
  window.cpolDebug = { applyAi, state: () => S, rows: () => _rows, ready: () => _ready, setRows: (rows) => { _rows = rows || []; _ready = true; _loadedAt = Date.now(); } };
})();
