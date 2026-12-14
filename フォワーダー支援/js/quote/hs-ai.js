// ============================================================
// 🏷️ 貨物名から HS コードを AI で推測する（2026-12）
//   ③ 貨物の「HS コード」の欄の右に［🤖 AI で推測］。押すと小さな窓が開き、
//   貨物名（と任意の補足＝材質・用途・形状など）を Edge Function「ai-ocr」の {action:'guessHs'} へ送る。
//   返ってきた候補（6 桁まで・確度・理由）と「分類を決めるのに足りない情報（お客様への質問）」を並べ、
//   人が［この番号を入れる］を押したときだけ #cond-hs に入れる（勝手には入れない）。
//   ・送るのは窓の 2 つの欄の文だけ（お客様名・案件の中身は送らない）
//   ・結果は目安。正式な分類は税関の事前教示・通関業者で確かめる旨を必ず出す
//   ・AI が使えない（準備中・未ログイン）ときは理由を出し、WEBタリフへの近道だけ使える
// 窓口：window.hsAiOpen()／hsAiClose()／hsAiApply(hs)（試験用）／hsAiFlag()／hsAiSync()／hsAiConfirm()
//   AI で入れた番号は #cond-hs-ai に控え、欄の値と同じ間は見積書（PDF・プレビュー）に「AIによる推定」と書く（2026-12）
// ============================================================
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms); };
  const TARIFF = 'https://www.kanzei.or.jp/statistical/tariff/top/index/j/';
  const CONF = { high: ['ほぼ確実', 'is-high'], mid: ['有力（条件しだい）', 'is-mid'], low: ['目安（情報が足りない）', 'is-low'] };
  let st = { busy: false, res: null, err: '', usage: null, asked: '' };

  const viewMode = () => typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode();
  const dirOf = () => { const v = ($('cond-direction') || {}).value || ''; return /^export/.test(v) ? 'export' : /^import/.test(v) ? 'import' : ''; };

  function mountBtn() {
    const hs = $('cond-hs'); if (!hs) return false;
    const had = $('hsAiBtn');
    if (had) { if (had.previousElementSibling !== hs) hs.after(had); return true; }   // cargo-flow.js が欄を移したあとは隣へ付け直す
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'hsAiBtn'; b.className = 'cg-opt hsa-btn';
    b.innerHTML = '🤖 AI で推測'; b.title = '貨物名から HS コードの候補を AI に挙げてもらいます（目安）';
    b.addEventListener('click', () => open());
    // cargo-flow.js が HS の欄を .cg-row に入れたあとならその中（入力欄の直後）、まだなら欄の直後
    hs.after(b);
    return true;
  }

  function ensureBox() {
    let m = $('hsaModal'); if (m) return m;
    m = document.createElement('div'); m.id = 'hsaModal'; m.className = 'hsa-modal'; m.hidden = true;
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-labelledby', 'hsaTitle');
    m.innerHTML = '<div class="hsa-box"><div class="hsa-head"><b id="hsaTitle">🤖 HS コードを AI で推測</b><button type="button" class="hsa-x" data-hsa="close" aria-label="閉じる">✕</button></div>' +
      '<div class="hsa-body" id="hsaBody"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', e => {
      if (e.target === m) return close();
      const t = e.target.closest('[data-hsa]'); if (!t) return;
      const a = t.dataset.hsa;
      if (a === 'close') close();
      else if (a === 'go') guess();
      else if (a === 'apply') apply(t.dataset.hs);
    });
    // Esc は窓の中に焦点が無くても効くように document で受ける（ほかの Esc の処理より先に）
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || m.hidden) return;
      e.preventDefault(); e.stopPropagation(); close();
    }, true);
    m.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target && e.target.id === 'hsaCargo' && !e.isComposing) { e.preventDefault(); guess(); }
    });
    return m;
  }

  function formHtml(cargo, detail) {
    return '<label class="hsa-lbl" for="hsaCargo">貨物名</label>' +
      '<input type="text" id="hsaCargo" class="hsa-in" maxlength="200" value="' + esc(cargo) + '" placeholder="例）USB ケーブル（コネクター付き）">' +
      '<label class="hsa-lbl" for="hsaDetail">補足 <small>任意・材質・用途・形状・セット品かどうか など</small></label>' +
      '<textarea id="hsaDetail" class="hsa-in hsa-ta" rows="2" maxlength="600" placeholder="例）銅線・樹脂被覆、長さ 1m、パソコンの充電用">' + esc(detail) + '</textarea>' +
      '<p class="hsa-send">この 2 つの欄の文だけを AI に送ります（お客様名・社名は書かないでください）。</p>' +
      '<div class="hsa-acts"><button type="button" class="hsa-go" id="hsaGo" data-hsa="go">🔍 推測する</button>' +
      '<a class="hsa-link" href="' + TARIFF + '" target="_blank" rel="noopener">WEBタリフで調べる ↗</a></div>';
  }

  function resultHtml() {
    if (st.busy) return '<div class="hsa-wait" role="status">🤖 候補を考えています…</div>';
    if (st.err) return '<div class="hsa-note is-warn" role="alert">' + esc(st.err) + '</div>';
    const r = st.res; if (!r) return '';
    const cur = (($('cond-hs') || {}).value || '').trim();
    const vm = viewMode();
    let h = '<div class="hsa-res" aria-live="polite"><div class="hsa-res-h">「' + esc(st.asked) + '」の候補</div>';
    if (!r.candidates.length) h += '<div class="hsa-note">候補を挙げられませんでした。補足（材質・用途など）を足してもう一度お試しください。</div>';
    r.candidates.forEach((c, i) => {
      const cf = CONF[c.confidence] || CONF.low;
      const same = cur && cur.replace(/[^0-9]/g, '').startsWith(c.hs.replace(/[^0-9]/g, ''));
      h += '<div class="hsa-cand' + (i === 0 ? ' is-first' : '') + '">' +
        '<div class="hsa-cand-top"><span class="hsa-code">' + esc(c.hs) + '</span><span class="hsa-conf ' + cf[1] + '">' + cf[0] + '</span></div>' +
        (c.desc ? '<div class="hsa-desc">' + esc(c.desc) + '</div>' : '') +
        (c.reason ? '<div class="hsa-why">' + esc(c.reason) + '</div>' : '') +
        '<div class="hsa-cand-acts">' +
          (same ? '<span class="hsa-same">✓ 入力済み</span>'
            : '<button type="button" class="hsa-apply" data-hsa="apply" data-hs="' + esc(c.hs) + '"' + (vm ? ' disabled title="閲覧中は入れられません"' : '') + '>' + (cur ? 'この番号に置き換える' : 'この番号を入れる') + '</button>') +
        '</div></div>';
    });
    if (r.questions.length) h += '<div class="hsa-qs"><b>分類を決めるのに確かめたいこと</b><ul>' + r.questions.map(q => '<li>' + esc(q) + '</li>').join('') + '</ul></div>';
    if (r.note) h += '<div class="hsa-note">📌 ' + esc(r.note) + '</div>';
    h += '<div class="hsa-disc">AI の推測は目安です。正式な分類は、WEBタリフ・税関の事前教示・通関業者で確かめてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></div>';
    const u = (typeof window.aiUsageText === 'function' && st.usage) ? window.aiUsageText(st.usage) : '';
    if (u) h += '<div class="hsa-usage">' + esc(u) + '</div>';
    return h + '</div>';
  }

  function render(focusId) {
    const body = $('hsaBody'); if (!body) return;
    const c = $('hsaCargo'), d = $('hsaDetail');
    const cargo = c ? c.value : (($('cond-cargo') || {}).value || '').trim();
    const detail = d ? d.value : '';
    const hadFocus = body.contains(document.activeElement) ? document.activeElement : null;
    body.innerHTML = formHtml(cargo, detail) + '<div id="hsaOut">' + resultHtml() + '</div>';
    const go = $('hsaGo'); if (go) { go.disabled = st.busy; go.textContent = st.busy ? '推測しています…' : '🔍 推測する'; }
    const fid = focusId || (hadFocus && hadFocus.id);
    if (fid && $(fid)) $(fid).focus();
  }

  async function open() {
    const m = ensureBox();
    st = { busy: false, res: null, err: '', usage: null, asked: '' };
    m.hidden = false; document.body.classList.add('hsa-open');
    const body = $('hsaBody'); if (body) body.innerHTML = '';
    render('hsaCargo');
    const inp = $('hsaCargo'); if (inp) inp.select();
    // AI が使えるかを先に確かめる（使えないときは理由を出す）
    if (typeof window.aiOcrStatus !== 'function') { st.err = 'AI 読み取りの部品が読み込まれていません。WEBタリフで調べてください。'; render(); return; }
    const s = await window.aiOcrStatus(false);
    if (!s || !s.ready) { st.err = '🤖 ' + ((typeof window.aiOcrStatusText === 'function' && window.aiOcrStatusText(s)) || 'AI はまだ使えません（準備中）') + ' WEBタリフで調べてください。'; render(); }
  }
  function close() {
    const m = $('hsaModal'); if (m) m.hidden = true;
    document.body.classList.remove('hsa-open');
    const b = $('hsAiBtn'); if (b) b.focus();
  }

  async function guess() {
    if (st.busy) return;
    const cargo = (($('hsaCargo') || {}).value || '').trim(), detail = (($('hsaDetail') || {}).value || '').trim();
    if (!cargo) { st.err = '貨物名を入れてください。'; st.res = null; render('hsaCargo'); return; }
    if (typeof window.aiOcrPost !== 'function') { st.err = 'AI 読み取りの部品が読み込まれていません。'; render(); return; }
    st = { busy: true, res: null, err: '', usage: null, asked: cargo }; render();
    let r;
    try { r = await window.aiOcrPost({ action: 'guessHs', cargo, detail, dir: dirOf() }); }
    catch (_) { r = { ok: false, message: '通信できませんでした' }; }
    st.busy = false; st.usage = r && r.usage || null;
    if (!r || !r.ok) {
      st.err = (r && r.error === 'bad_action') ? 'サーバー側の ai-ocr が古いため、HS コードの推測はまだ使えません（管理者が Edge Function を入れ直す必要があります）' : ((r && r.message) || '推測できませんでした');
    } else {
      st.res = { candidates: Array.isArray(r.candidates) ? r.candidates : [], questions: Array.isArray(r.questions) ? r.questions : [], note: r.note || '' };
    }
    render();
  }

  function apply(hs) {
    hs = String(hs || '').trim(); if (!hs) return false;
    if (viewMode()) { toast('閲覧中は入れられません（編集を始めてください）', 'warn'); return false; }
    const el = $('cond-hs'); if (!el) return false;
    const prev = el.value;
    const ai = $('cond-hs-ai'); if (ai) ai.value = hs;   // 「AI が入れた番号」として控える（見積書に「AIによる推定」と書く）
    el.value = hs;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    toast('🏷️ HS コードに ' + hs + ' を入れました' + (prev && prev !== hs ? '（前は ' + prev + '）' : '') + '。目安なので WEBタリフで確かめてください', 'success', 6000);
    render();
    return true;
  }

  // ── 🤖 AI推定の札（2026-12）──────────────────────────────
  //   #cond-hs-ai＝AI で入れた番号。欄（#cond-hs）の値と同じ間だけ「AI推定」。
  //   人が番号を書き直すと控えを消す（印も消える）。番号はそのままで確かめたときは［✓ 確かめた］で消す。
  const norm = v => String(v || '').replace(/\s+/g, '').toUpperCase();
  function flag() {
    const ai = $('cond-hs-ai'), hs = $('cond-hs');
    return !!(ai && hs && norm(ai.value) && norm(ai.value) === norm(hs.value));
  }
  function sync() {
    const hs = $('cond-hs'); if (!hs) return;
    let tag = $('hsAiTag');
    if (!flag()) { if (tag) tag.hidden = true; return; }
    if (!tag) {
      tag = document.createElement('span');
      tag.id = 'hsAiTag'; tag.className = 'hsa-tag';
      tag.innerHTML = '<span class="hsa-tag-lbl" title="AI で推測した番号です。見積書に「AIによる推定」と書きます">🤖 AI推定</span>' +
        '<button type="button" class="hsa-tag-ok" title="WEBタリフなどで確かめたら押してください。見積書の「AIによる推定」の注記が消えます">✓ 確かめた</button>';
      tag.querySelector('.hsa-tag-ok').addEventListener('click', confirmHs);
    }
    const anchor = $('hsAiBtn') || hs;
    if (anchor.nextElementSibling !== tag) anchor.after(tag);
    tag.hidden = false;
    const ok = tag.querySelector('.hsa-tag-ok');
    if (ok) { ok.disabled = viewMode(); }
  }
  function confirmHs() {
    if (viewMode()) { toast('閲覧中は変えられません（編集を始めてください）', 'warn'); return false; }
    const ai = $('cond-hs-ai'); if (!ai || !ai.value) return false;
    ai.value = '';
    ai.dispatchEvent(new Event('input', { bubbles: true }));
    ai.dispatchEvent(new Event('change', { bubbles: true }));
    sync();
    toast('✓ HS コードを確かめた番号にしました（見積書の「AIによる推定」の注記を外しました）', 'success', 4000);
    const hs = $('cond-hs'); if (hs) hs.focus();
    return true;
  }
  // 人が番号を書き直したら、AI の控えを消す（同じ番号に戻しても、AI の推定には戻さない）
  document.addEventListener('input', e => {
    if (!e.target || e.target.id !== 'cond-hs') return;
    const ai = $('cond-hs-ai');
    if (ai && ai.value && !flag()) ai.value = '';
    sync();
  }, true);
  window.hsAiFlag = flag;
  window.hsAiSync = sync;
  window.hsAiConfirm = confirmHs;

  window.hsAiOpen = open;
  window.hsAiClose = close;
  window.hsAiApply = apply;

  function init() { if (!mountBtn()) return; sync(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 0)); else setTimeout(init, 0);
  window.addEventListener('load', init);
})();
