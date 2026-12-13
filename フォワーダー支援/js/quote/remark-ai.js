// ============================================================
// 🤖 リマーク（条件・免責）を AI で読み取る（2026-12）
//   協力会社・船会社・海外代理店の見積や取引条件（メール本文・画像・PDF）から、御見積書の「全体リマーク」に使える条件を
//   AI（ai-ocr の Edge Function・action:'readRemarks'）が書き出す。結果は確認画面に並べ、人が選んで直したものだけ入れる。
//   ・文：送る前に社名・人名・連絡先を伏せ（route-ai と同じ作法＋サブコンの名前も伏せる）、伏せた文を見せて「送ってよい」の確認を取る
//   ・画像・PDF：いつもの「📷 画像を AI で読む」の画面（切り抜き・黒塗り・3 つの確認）を、リマーク用に開く（ai-ocr.js の target）
//   ・英語の条件は日本語にして入れる（英文は「英語で出力」用に英訳辞書へ登録できる）。お客様向けでない条件（社内向け）は最初はチェックなし
//   ・AI が使えない（準備中）ときは「AI を使わずに文を分ける」で、挨拶・署名・連絡先らしい行を除いた文を候補にする
//   ・入口：全体リマークの文章の欄の下（#rsTools の「🤖 AI でリマークを読む」）
// 窓口：window.remarkAiOpen()／remarkAiClose()／remarkAiShowResult(result)（試験・画像の入口から）／remarkAiRuleSplit(text)（試験用）
// ============================================================
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms); };
  const nfkc = s => { try { return String(s || '').normalize('NFKC'); } catch (e) { return String(s || ''); } };
  const key = s => nfkc(s).replace(/[\s　。、,.・※]/g, '').toLowerCase();

  const KINDS = { validity: '📅 有効期限', fx: '💱 為替', surcharge: '⛽ サーチャージ・運賃の変動', space: '🚢 スペース・遅延', freetime: '⏱ フリータイム・保管',
    dg: '☣️ 危険品・特殊', customs: '🛃 通関・法令', insurance: '🛡️ 保険', docs: '📋 書類・締め切り', payment: '🏦 支払い', scope: '🚫 含まない費用・範囲', other: '📌 その他' };

  let st = { step: 'paste', text: '', items: [], unreadable: [], by: '', usage: null, ready: null, failed: [] };

  // ---------- 伏せ字 ----------
  // route-ai の伏せ方（お客様・人・連絡先・会社の形）に、サブコン（協力会社・船会社）の名前も足す
  function subconNames() {
    const out = new Set();
    const dl = $('svSuggestions'); if (dl) Array.from(dl.children).forEach(o => o && o.value && out.add(String(o.value).trim()));
    document.querySelectorAll('#tableBody input[data-field="sv"]').forEach(el => { const v = String(el.value || '').trim(); if (v) out.add(v); });
    return [...out].filter(n => n && (/[^\x00-\x7F]/.test(n) ? n.length >= 2 : n.length >= 3));
  }
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function mask(text) {
    let t = String(text || '');
    if (typeof window.routeAiMask === 'function') { try { t = window.routeAiMask(t); } catch (_) {} }
    else {
      t = t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<mail>').replace(/https?:\/\/\S+|www\.\S+/gi, '<url>');
      t = t.replace(/(?:\+\d{1,3}[- ]?)?\(?0\d{1,4}\)?[-－‐]\d{1,4}[-－‐]\d{3,4}/g, '<tel>');
    }
    const sv = subconNames();
    if (sv.length) {
      try {
        const re = new RegExp(sv.sort((a, b) => b.length - a.length).map(n => /^[\x00-\x7F]+$/.test(n) ? '(?<![A-Za-z0-9])' + reEsc(n) + '(?![A-Za-z0-9])' : reEsc(n)).join('|'), 'gi');
        t = t.replace(re, '<社名>');
      } catch (_) {}
    }
    return t;
  }

  // ---------- AI を使わずに文を分ける ----------
  // 挨拶・署名・連絡先・金額だけの行を除き、1 行（長い行は「。」）を 1 件の候補にする。外部には送らない
  const SKIP = /^(お世話になって|いつもお世話|よろしくお願い|以上|ご確認|宜しくお願い|dear\b|hi\b|hello\b|best regards|regards|thanks|thank you|sincerely|from:|to:|cc:|subject:|件名|差出人|宛先|送信日時|--+$|_{3,}|={3,}|─{3,}|＝{3,})/i;
  function ruleSplit(text) {
    const out = [], seen = new Set();
    String(text || '').split(/\r?\n/).forEach(line => {
      let l = line.replace(/^[\s>・\-\*※●○◆■□▶►•＊]+/, '').replace(/^[（(]?\d{1,2}[\.．、)）]\s*/, '').trim();
      if (!l || l.length < 8 || SKIP.test(l)) return;
      if (/[\w.+-]+@[\w-]+\.|https?:\/\/|(?:TEL|FAX|電話)\s*[:：]/i.test(l)) return;
      if (/^[\d\s,.\-／/:()（）]+$/.test(l)) return;
      if (/(様|殿|御中)$/.test(l) && l.length < 30) return;
      const parts = l.length > 80 && l.includes('。') ? l.split(/(?<=。)/) : [l];
      parts.forEach(p => { p = p.trim(); const k = key(p); if (p.length >= 8 && !seen.has(k)) { seen.add(k); out.push({ ja: p, en: /^[\x00-\x7F]+$/.test(p) ? p : '', kind: 'other', audience: 'customer' }); } });
    });
    return out.slice(0, 60);
  }

  // ---------- いまのリマーク欄・定型文との照合 ----------
  function remarkKeys() {
    const ta = $('remarkTextarea'); const v = ta ? ta.value : '';
    return v.split(/\n/).map(key).filter(Boolean);
  }
  function presetMatch(ja) {
    const k = key(ja); if (!k) return null;
    const pool = typeof window.rsPresetPool === 'function' ? window.rsPresetPool() : [];
    return pool.find(p => p && p.text && key(p.text) === k) || null;
  }

  // ---------- 画面 ----------
  function ensureModal() {
    if ($('rmaModal')) return;
    const m = document.createElement('div');
    m.id = 'rmaModal'; m.className = 'ra-overlay rma-overlay'; m.hidden = true;
    m.innerHTML = '<div class="ra-box rma-box" role="dialog" aria-modal="true" aria-labelledby="rmaTitle">' +
      '<div class="ra-head"><b id="rmaTitle">🤖 リマーク（条件・免責）を AI で読む</b><button type="button" class="ra-x" data-rma="close" aria-label="閉じる">✕</button></div>' +
      '<div class="ra-body" id="rmaBody"></div><div class="ra-foot" id="rmaFoot"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', onClick);
    m.addEventListener('input', onInput);
    m.addEventListener('change', onInput);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('rmaModal') && !$('rmaModal').hidden && !document.querySelector('.confirm-overlay.open, .confirm-overlay:not([hidden])')) { e.stopPropagation(); close(); } }, true);
  }
  function viewMode() { return typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode(); }
  function open() {
    if (viewMode()) { toast('👁 閲覧中です。「編集を始める」を押してから使ってください', 'warn', 5000); return; }
    ensureModal();
    st = { step: 'paste', text: st.step === 'paste' ? st.text : '', items: [], unreadable: [], by: '', usage: null, ready: st.ready, failed: [] };
    show();
    render(); renderStatus();
    const ta = $('rmaText'); if (ta && !window.matchMedia('(pointer: coarse)').matches) ta.focus();
  }
  function show() { $('rmaModal').hidden = false; document.body.classList.add('ra-open'); }
  function close() { const m = $('rmaModal'); if (m) m.hidden = true; document.body.classList.remove('ra-open'); }
  async function renderStatus() {
    const box = $('rmaStatus'); if (!box) return;
    if (typeof window.aiOcrStatus !== 'function') { box.innerHTML = '<div class="ra-note is-warn">AI 読み取りの部品が読み込まれていません。「AI を使わずに文を分ける」は使えます。</div>'; return; }
    const s = await window.aiOcrStatus(false);
    const b = $('rmaStatus'); if (!b) return;
    st.ready = !!(s && s.ready);
    ['rmaAi', 'rmaImg'].forEach(id => { const x = $(id); if (x) x.disabled = !st.ready; });
    b.innerHTML = st.ready ? '' : '<div class="ra-note is-warn">🤖 ' + esc((typeof window.aiOcrStatusText === 'function' && window.aiOcrStatusText(s)) || 'AI 読み取りはまだ使えません（準備中）') +
      '<br>いまは「✂️ AI を使わずに文を分ける」で、貼り付けた文を 1 文ずつの候補にできます（日本語への言い換え・英訳はしません）。</div>';
  }
  function render() {
    const body = $('rmaBody'), foot = $('rmaFoot'); if (!body || !foot) return;
    if (st.step === 'paste') {
      body.innerHTML = '<p class="ra-desc">協力会社・船会社・海外代理店の見積や取引条件の文を貼り付けてください。御見積書の<b>リマーク（条件・免責事項）</b>に使える文を書き出します。英語の条件は日本語にします。<b>確かめて選んだ文だけ</b>リマーク欄に入れます（勝手には入りません）。</p>' +
        '<div id="rmaStatus"></div>' +
        '<textarea id="rmaText" class="ra-text" rows="11" placeholder="例）\nRates are subject to space and equipment availability.\nFree time: 7 days at destination. Demurrage USD 100/day thereafter.\nBAF will be charged at the rate applicable at the time of shipment.\n危険品は MSDS を事前にご提出ください。">' + esc(st.text || '') + '</textarea>' +
        '<p class="rma-img-row">画像・PDF の場合は <button type="button" class="ra-btn" id="rmaImg" data-rma="img"' + (st.ready === false ? ' disabled' : '') + '>📷 画像・PDF から読む</button>（会社名などを黒く塗ってから送ります）</p>';
      foot.innerHTML = '<button type="button" class="ra-btn" data-rma="close">やめる</button><span class="ra-sp"></span>' +
        '<button type="button" class="ra-btn" data-rma="rule" title="外部には送りません。挨拶・署名・連絡先らしい行を除いて、1 文ずつの候補にします">✂️ AI を使わずに文を分ける</button>' +
        '<button type="button" class="ra-btn ra-pri" id="rmaAi" data-rma="ai"' + (st.ready === false ? ' disabled' : '') + '>🤖 AI で読む（外部に送る）</button>';
      return;
    }
    // 確認画面
    const have = new Set(remarkKeys());
    st.items.forEach(x => {
      if (x._init) return; x._init = true;
      x.dup = have.has(key(x.ja));
      x.preset = presetMatch(x.ja);
      x.on = !x.dup && x.audience !== 'internal';
    });
    const n = st.items.filter(x => x.on).length;
    const withEn = st.items.some(x => x.en && x.en !== x.ja);
    body.innerHTML = '<p class="ra-desc">読み取ったリマークです（' + (st.by === 'rule' ? '✂️ AI を使わずに分けました' : st.by === 'ai-image' ? '📷 画像から AI で読みました' : '🤖 AI で読みました') + '）。<b>チェックした文だけ</b>リマーク欄の最後に足します。文は直せます。' +
      (st.by !== 'rule' ? '<span class="ai-safe-note">AI が書き出した条件はまちがえることがあります。入れる前に、元の文と見比べてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></span>' : '') +
      '<br><span class="rma-legend"><span class="rma-tag is-int">社内向け</span>は見積書に載せない方がよさそうな条件（最初はチェックなし）、<span class="rma-tag is-dup">入力済み</span>はリマーク欄に同じ文があるものです。</span></p>' +
      (st.items.length ? '<div class="rma-tools"><button type="button" class="ra-btn rma-mini" data-rma="all">すべて選ぶ</button><button type="button" class="ra-btn rma-mini" data-rma="none">すべて外す</button></div>' +
        '<ol class="rma-list">' + st.items.map(itemHtml).join('') + '</ol>'
        : '<div class="ra-note is-warn">リマークに使えそうな文が見つかりませんでした。「‹ 戻る」で別の文を貼り付けてください。</div>') +
      (st.unreadable.length ? '<div class="ra-note is-warn"><b>読み取れなかった部分</b>（入れていません）<ul>' + st.unreadable.map(u => '<li>' + esc(u) + '</li>').join('') + '</ul></div>' : '') +
      (st.failed && st.failed.length ? '<div class="ra-note is-warn">読めなかったページ：' + st.failed.join('・') + '</div>' : '') +
      (withEn ? '<label class="rma-dict"><input type="checkbox" id="rmaDict"> 英文を英訳辞書に登録する（御見積書を「🌐 英語で出力」するとき、この英文を使います）</label>' : '') +
      (st.usage && typeof window.aiUsageText === 'function' ? '<div class="ra-cost">' + esc(window.aiUsageText(st.usage)) + '</div>' : '');
    foot.innerHTML = '<button type="button" class="ra-btn" data-rma="back">‹ 戻る</button><span class="ra-sp"></span>' +
      '<button type="button" class="ra-btn ra-pri" data-rma="apply" id="rmaApply"' + (n ? '' : ' disabled') + '>✓ チェックした ' + n + ' 件をリマークに入れる</button>';
  }
  function itemHtml(x, i) {
    const tags = [];
    tags.push('<span class="rma-tag is-kind">' + esc(KINDS[x.kind] || KINDS.other) + '</span>');
    if (x.audience === 'internal') tags.push('<span class="rma-tag is-int" title="協力会社への支払い条件・社内の手配の注意など、お客様に伝えなくてよさそうな条件">社内向け</span>');
    if (x.dup) tags.push('<span class="rma-tag is-dup">入力済み</span>');
    if (x.preset) tags.push('<span class="rma-tag is-pre" title="定型文「' + esc(x.preset.label) + '」と同じ文です">定型文と同じ</span>');
    const en = x.en && x.en !== x.ja ? '<div class="rma-en" title="元の英文（英語で出力するときに使えます）">EN: ' + esc(x.en) + '</div>' : '';
    return '<li class="rma-item' + (x.on ? ' is-on' : '') + '" data-i="' + i + '">' +
      '<label class="rma-ck"><input type="checkbox" data-rma-ck="' + i + '"' + (x.on ? ' checked' : '') + ' aria-label="この文を入れる"></label>' +
      '<div class="rma-main"><textarea class="rma-ja" data-rma-ja="' + i + '" rows="' + Math.min(4, Math.max(1, Math.ceil(String(x.ja).length / 48))) + '">' + esc(x.ja) + '</textarea>' + en +
      '<div class="rma-tags">' + tags.join('') + (x.preset ? '' : '<button type="button" class="rma-star" data-rma="star" data-i="' + i + '" title="この文をプリセット（定型文）として登録します">⭐ プリセットにする</button>') + '</div></div></li>';
  }
  function syncApply() {
    const n = st.items.filter(x => x.on).length;
    const b = $('rmaApply'); if (b) { b.disabled = !n; b.textContent = '✓ チェックした ' + n + ' 件をリマークに入れる'; }
  }
  function onInput(e) {
    const t = e.target;
    if (t.matches && t.matches('[data-rma-ck]')) { const x = st.items[+t.dataset.rmaCk]; if (x) { x.on = t.checked; t.closest('.rma-item').classList.toggle('is-on', t.checked); syncApply(); } }
    else if (t.matches && t.matches('[data-rma-ja]')) { const x = st.items[+t.dataset.rmaJa]; if (x) x.ja = t.value; }
    else if (t.id === 'rmaText') st.text = t.value;
  }
  async function onClick(e) {
    if (e.target === $('rmaModal')) { close(); return; }
    const b = e.target.closest && e.target.closest('[data-rma]'); if (!b || b.disabled) return;
    const a = b.getAttribute('data-rma');
    if (a === 'close') close();
    else if (a === 'back') { st.step = 'paste'; render(); renderStatus(); }
    else if (a === 'rule') {
      const text = String(($('rmaText') || {}).value || '').trim(); if (!text) { toast('⚠️ 条件の文を貼り付けてください', 'warn'); return; }
      st.text = text; showResult({ items: ruleSplit(text), unreadable: [], usage: null, by: 'rule' });
    } else if (a === 'ai') readAi(b);
    else if (a === 'img') readImage();
    else if (a === 'all' || a === 'none') { st.items.forEach(x => { x.on = a === 'all'; }); render(); }
    else if (a === 'star') {
      const x = st.items[+b.dataset.i]; if (!x || typeof window.rpOpenWith !== 'function') return;
      close();
      window.rpOpenWith({ text: x.ja.trim(), en: x.en && x.en !== x.ja ? x.en : '', label: x.ja.replace(/\s+/g, ' ').slice(0, 18) });
      // 登録画面を閉じたら確認画面へ戻す
      const pm = $('remarkPresetModal');
      if (pm) { const mo = new MutationObserver(() => { if (!pm.classList.contains('open')) { mo.disconnect(); x.preset = presetMatch(x.ja); show(); render(); } }); mo.observe(pm, { attributes: true, attributeFilter: ['class'] }); }
    } else if (a === 'apply') apply();
  }
  async function readAi(btn) {
    const text = String(($('rmaText') || {}).value || '').trim(); if (!text) { toast('⚠️ 条件の文を貼り付けてください', 'warn'); return; }
    st.text = text;
    if (typeof window.aiOcrPost !== 'function') { toast('⚠️ AI 読み取りの部品が読み込まれていません', 'warn'); return; }
    const s = typeof window.aiOcrStatus === 'function' ? await window.aiOcrStatus(false) : null;
    if (!s || !s.ready) { toast('🤖 ' + ((typeof window.aiOcrStatusText === 'function' && window.aiOcrStatusText(s)) || 'AI 読み取りはまだ使えません（準備中）'), 'warn', 7000); return; }
    const masked = mask(text).slice(0, 20000);
    const box = document.createElement('div');
    box.className = 'ei-ai-preview';
    box.innerHTML = '<div class="ei-ai-pv-h">送る文（社名・人名・連絡先は伏せてあります）</div><pre></pre>' +
      '<label class="ei-ai-ok"><input type="checkbox" class="ei-ai-ck"> 社内の決まり・取引先との約束で、この文を送ってよいことを確認した</label>';
    box.querySelector('pre').textContent = masked;
    if (typeof window.aiUsageLoad === 'function') {
      const sum = await window.aiUsageLoad(false);
      const h = typeof window.aiUsageHtml === 'function' ? window.aiUsageHtml(sum) : '';
      if (h) box.insertAdjacentHTML('beforeend', '<div class="ei-ai-cost">' + h + '</div>');
    }
    box.insertAdjacentHTML('beforeend', '<p class="ai-safe-note">AI が書き出した条件はまちがえることがあります。リマークに入れる前に、元の文と見比べてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></p>');   // ⚠ AI を使うときの注意
    const go = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: '条件の文を AI で読みますか？', lines: ['次の文を外部の AI（Claude）に送ります。伏せ忘れがあれば「やめる」を押し、貼り付けた文を直してください。'], content: box, okLabel: 'AI で読む（外部に送る）' })
      : confirm('外部の AI に送りますか？');
    if (!go) return;
    if (!box.querySelector('.ei-ai-ck').checked) { toast('送る前の確認にチェックを入れてください（送っていません）', 'warn'); return; }
    btn.disabled = true; const old = btn.textContent; btn.textContent = '🤖 読み取っています…';
    let r = null;
    try { r = await window.aiOcrPost({ action: 'readRemarks', text: masked }); } finally { btn.disabled = false; btn.textContent = old; }
    if (r && r.usage && typeof window.aiUsageDirty === 'function') window.aiUsageDirty();
    const costTxt = (r && r.usage && typeof window.aiUsageText === 'function') ? '　' + window.aiUsageText(r.usage) : '';
    if (!r || !r.ok) {
      const oldFn = r && r.error === 'bad_action';
      toast('⚠️ ' + (oldFn ? 'サーバー側の AI の部品が古いため、リマークを読めません（管理者が ai-ocr を入れ直す必要があります）' : ((r && r.message) || 'AI で読み取れませんでした')) + costTxt, 'warn', 8000);
      return;
    }
    showResult({ items: r.items || [], unreadable: r.unreadable || [], usage: r.usage || null, by: 'ai' });
  }
  function readImage() {
    if (typeof window.aiOcrOpen !== 'function') { toast('⚠️ 画像の AI 読み取りの部品が読み込まれていません', 'warn'); return; }
    close();
    window.aiOcrOpen('', { target: 'remarks', onResult: res => showResult(res) });
  }
  // 結果を確認画面に出す（画像の入口・試験からも呼ぶ）
  function showResult(res) {
    ensureModal();
    res = res || {};
    st.items = (res.items || []).map(x => ({ ja: String(x.ja || '').trim(), en: String(x.en || '').trim(), kind: KINDS[x.kind] ? x.kind : 'other', audience: x.audience === 'internal' ? 'internal' : 'customer' })).filter(x => x.ja);
    st.unreadable = res.unreadable || []; st.usage = res.usage || null; st.by = res.by || 'ai'; st.failed = res.failed || [];
    st.step = 'review';
    show(); render();
  }

  // ---------- リマーク欄に入れる ----------
  function apply() {
    const ta = $('remarkTextarea'); if (!ta) return;
    const have = new Set(remarkKeys());
    const add = [];
    st.items.forEach(x => { if (!x.on) return; const t = String(x.ja || '').trim(); const k = key(t); if (!t || have.has(k)) return; have.add(k); add.push(x); });
    if (!add.length) { toast('入れる文がありません（同じ文はすでにリマーク欄にあります）', 'info'); return; }
    const cur = ta.value.replace(/\s+$/, '');
    ta.value = (cur ? cur + '\n' : '') + add.map(x => x.ja.trim()).join('\n');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    if (typeof window.syncRemarkChips === 'function') window.syncRemarkChips();
    if (typeof window.updateRemarkChar === 'function') window.updateRemarkChar();
    const dk = $('rmaDict');
    const pairs = (dk && dk.checked && typeof window.jeAdd === 'function') ? add.filter(x => x.en && x.en !== x.ja).map(x => [x.ja.trim(), x.en]) : [];
    const dictN = pairs.length;
    if (dictN) (async () => { for (const [j, e] of pairs) { try { await window.jeAdd(j, e); } catch (_) {} } })();   // 順番に（同時に読み直さない）
    close();
    st.step = 'paste'; st.text = '';
    if (typeof window.rmsOpen === 'function' && !document.documentElement.classList.contains('editor-v2')) { try { window.rmsOpen(); } catch (_) {} }
    toast('📝 リマークに ' + add.length + ' 件を入れました' + (dictN ? '（英文 ' + dictN + ' 件を英訳辞書に登録）' : '') + '。内容を確かめてください', 'success', 6000);
  }

  // ---------- 入口（全体リマークの道具の行） ----------
  function mountBtn() {
    if ($('rmaBtn')) return true;
    const row = $('rsTools');
    const ta = $('remarkTextarea');
    if (!row && !ta) return false;
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'rmaBtn'; b.className = 'rs-tool rma-open-btn';
    b.textContent = '🤖 AI でリマークを読む';
    b.title = '協力会社・船会社・海外代理店の見積や取引条件の文（画像・PDF も可）から、リマークに使える条件を AI で書き出します。確かめて選んだ文だけ入れます';
    b.addEventListener('click', open);
    if (row) row.insertBefore(b, row.firstChild);
    else { const w = document.createElement('div'); w.id = 'rsTools'; w.className = 'rs-tools'; w.appendChild(b); ta.after(w); }
    return true;
  }
  // 道具の行（#rsTools）は remark-suggest.js が作る。先に作ってしまうと向こうのボタンが出ないので、しばらく待ってから自分で作る
  let tries = 0;
  function init() {
    if ($('rsTools') || tries > 10) { if (!mountBtn()) setTimeout(init, 500); return; }
    tries++; setTimeout(init, 300);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.addEventListener('load', () => setTimeout(mountBtn, 0));

  window.remarkAiOpen = open;
  window.remarkAiClose = close;
  window.remarkAiShowResult = showResult;
  window.remarkAiRuleSplit = ruleSplit;
  window.remarkAiMask = mask;
})();
