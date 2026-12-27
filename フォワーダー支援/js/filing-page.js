// ========== 📡 各国の事前申告（ファイリング）のページ（2026-12） ==========
// 「📋 Booking/SI › 📡 ファイリングルール」タブ（#tab-filing）。国を選ぶ → その国の事前申告のカード。
//   ・中身は「🌍 国別の注意点」と同じデータ（window.CountryRules・data/country-rules.js＝原稿 docs/国別の注意点/*.json）の
//     種類 filing の項目。EU 加盟国は EU 共通（ICS2）も出す。1 か所を直せば、こことあちらと見積の画面がそろう。
//   ・このページだけの「くわしい解説」（AFR の項目・ISF の 10 項目・VGM の測り方・ACID の流れ・UAE のシステム）は
//     index.html の <template id="filGuides"> に国ごとに置く（data-cc＝国コード、VGM＝全世界）。
//   ・AI ファクトチェック（js/filing-factcheck.js）の国ごとの結果を、一覧の ⚠ とカードの上に出す。
//   ・窓口：window.filingOpen(cc)（タブを開いてその国）・window.filingTopics()（チェックする国の一覧と文）
//          window.filingTopicText(key)・window.filingKeyOf(cc)（EU 加盟国→EU など、結果を見る国の印）
(function () {
  'use strict';
  const LV = { must: '必須', caution: '要注意', info: '参考' };
  const LV_ORDER = { must: 0, caution: 1, info: 2 };
  const CONF = { high: '公的な出典で確認', medium: '業界の解説で確認', low: '要確認（出典が不十分）' };
  const ST = { cc: 'US', q: '' };

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => (/^https?:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : '');
  const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s　]/g, '').replace(/[ァ-ン]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const CR = () => window.CountryRules || null;
  const data = () => (window.COUNTRY_RULES && window.COUNTRY_RULES.countries) || [];
  const root = () => $('filRoot');

  const nameOf = cc => (cc === 'VGM' ? '全世界（VGM）' : cc === 'EU' ? 'EU（欧州連合）' : (CR() ? CR().nameOf(cc) : cc));
  // その国自身の filing 項目（EU 共通は含めない）
  const ownFiling = cc => { const c = data().find(x => x.cc === cc); return c ? c.items.filter(x => x.cat === 'filing') : []; };
  // 画面に出す項目（EU 加盟国は EU 共通も）
  function filingOf(cc) {
    if (cc === 'VGM' || !CR()) return [];
    return CR().get(cc).filter(x => x.cat === 'filing').sort((a, b) => (LV_ORDER[a.level] ?? 3) - (LV_ORDER[b.level] ?? 3));
  }
  // 事前申告のある国（自分の filing 項目がある国＝ファクトチェックの単位）
  const filingCountries = () => data().filter(c => c.items.some(x => x.cat === 'filing')).map(c => c.cc);
  // 結果を見る国の印：その国に自分の項目があればその国、無くて EU 加盟国なら EU
  function keyOf(cc) {
    cc = String(cc || '').toUpperCase();
    if (cc === 'VGM') return 'VGM';
    if (ownFiling(cc).length) return cc;
    if (CR() && CR().isEu(cc) && ownFiling('EU').length) return 'EU';
    return '';
  }
  function guideOf(cc) {
    const t = $('filGuides');
    return t && t.content ? t.content.querySelector('section[data-cc="' + cc + '"]') : null;
  }
  const clean = s => String(s || '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  function guideText(cc) {
    const g = guideOf(cc); if (!g) return '';
    const box = document.createElement('div');
    box.style.cssText = 'position:absolute;left:-9999px;top:0;width:900px';
    box.appendChild(g.cloneNode(true));
    document.body.appendChild(box);
    const t = clean(box.innerText || box.textContent);
    box.remove();
    return t;
  }
  // AI に確かめさせる文（その国の項目＋くわしい解説）
  function topicText(key) {
    const parts = [];
    ownFiling(key).forEach(x => {
      parts.push('【' + x.title + '】\n'
        + (x.deadline ? '締め切り：' + x.deadline + '\n' : '')
        + (x.who ? 'だれが：' + x.who + '\n' : '')
        + '輸送：' + (x.mode || []).map(m => (m === 'air' ? '航空' : '海上')).join('・') + '\n'
        + x.body);
    });
    const g = guideText(key);
    if (g) parts.push('【くわしい解説：' + ((guideOf(key) || {}).dataset || {}).title + '】\n' + g);
    return parts.join('\n\n').slice(0, 7800);
  }
  // 文（text）は使うときに作る（2026-12・軽量化）。以前は画面を開くたびに全部の国の解説を画面の外に貼って
  // innerText で読み、それだけでスマホ相当 0.4 秒近くかかっていた。一覧に要るのは国の印と名前だけ
  function topics() {
    const keys = ['VGM'].concat(filingCountries());
    return keys.filter(k => ownFiling(k).length || guideOf(k)).map(k => {
      let txt = null;
      return { key: k, name: nameOf(k), get text() { if (txt === null) txt = topicText(k); return txt; } };
    });
  }

  // ---------- 表示 ----------
  const ffc = key => (typeof window.ffcStatus === 'function' ? window.ffcStatus(key) : null);
  function markHtml(key) {
    const s = key && ffc(key);
    if (!s) return '';
    if (s.n.changed) return '<span class="fil-mk is-changed" title="AI ファクトチェックで、変わっているかもしれない記載がありました">⚠</span>';
    if (s.n.unclear) return '<span class="fil-mk is-unclear" title="AI ファクトチェックで、確かめられない記載がありました">❓</span>';
    return '<span class="fil-mk is-ok" title="AI ファクトチェックで合っていました">✓</span>';
  }
  function listHtml() {
    const q = norm(ST.q);
    const hit = cc => !q || norm([cc, nameOf(cc), ((window.COUNTRY_LIST || []).find(x => x.code === cc) || {}).en || ''].join(' ')).indexOf(q) >= 0;
    let h = '';
    if (hit('VGM') || /vgm|総重量|solas|全世界/.test(q)) {
      h += '<div class="fil-lgrp">全世界</div><button type="button" class="fil-lc' + (ST.cc === 'VGM' ? ' is-on' : '') + '" data-fil="cc" data-cc="VGM"><span class="fil-lc-n">⚖️ VGM（輸出コンテナ）</span>' + markHtml('VGM') + '</button>';
    }
    // EU 加盟国の名前で探したときは EU を出す
    const euHit = q && CR() && (window.COUNTRY_LIST || []).some(c => CR().isEu(c.code) && norm([c.code, c.ja, c.en].join(' ')).indexOf(q) >= 0);
    const subs = window.COUNTRY_SUBREGIONS || [];
    const groups = new Map();
    filingCountries().forEach(cc => {
      if (!hit(cc) && !(cc === 'EU' && euHit)) return;
      const r = cc === 'EU' ? { sub: 'WEU' } : (window.countryRegion && window.countryRegion(cc)) || { sub: 'ZZ' };
      if (!groups.has(r.sub)) groups.set(r.sub, []);
      groups.get(r.sub).push(cc);
    });
    subs.map(s => s.key).concat(['ZZ']).forEach(k => {
      const arr = groups.get(k); if (!arr) return;
      h += '<div class="fil-lgrp">' + esc((subs.find(s => s.key === k) || {}).ja || 'その他') + '</div>';
      arr.sort((a, b) => (a === 'EU' ? -1 : b === 'EU' ? 1 : nameOf(a).localeCompare(nameOf(b), 'ja'))).forEach(cc => {
        const on = ST.cc === cc || (cc === 'EU' && keyOf(ST.cc) === 'EU' && ST.cc !== 'EU' && !ownFiling(ST.cc).length);
        const titles = ownFiling(cc).map(x => x.title.replace(/[（(].*$/, '')).slice(0, 2).join('・');
        h += '<button type="button" class="fil-lc' + (on ? ' is-on' : '') + '" data-fil="cc" data-cc="' + esc(cc) + '" title="' + esc(titles) + '">'
          + '<span class="fil-lc-n">' + esc(nameOf(cc)) + '</span><span class="fil-lc-code">' + esc(cc) + '</span>' + markHtml(cc) + '</button>';
      });
    });
    return h || '<p class="fil-empty">「' + esc(ST.q) + '」に当たる国はありません。事前申告がまだ載っていない国かもしれません。</p>';
  }

  function itemHtml(x, cc) {
    const src = (x.src || []).map(s => { const u = safeUrl(s.u); return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(s.t || u) + ' ↗</a>' : ''; }).filter(Boolean).join('');
    const modes = (x.mode || []).map(m => '<span class="fil-tag">' + (m === 'air' ? '✈️ 航空' : '🚢 海上') + '</span>').join('');
    return '<article class="fil-item lv-' + esc(x.level || 'info') + '">'
      + '<div class="fil-ih"><span class="fil-lv">' + esc(LV[x.level] || '参考') + '</span><h4>' + esc(x.title) + '</h4>' + modes
      + (x._from === 'EU' && cc !== 'EU' ? '<span class="fil-tag fil-tag-eu">EU 共通</span>' : '') + '</div>'
      + ((x.deadline || x.who) ? '<dl class="fil-dw">' + (x.deadline ? '<div><dt>⏱ 締め切り</dt><dd>' + esc(x.deadline) + '</dd></div>' : '') + (x.who ? '<div><dt>👤 だれが</dt><dd>' + esc(x.who) + '</dd></div>' : '') + '</dl>' : '')
      + '<p class="fil-body">' + esc(x.body) + '</p>'
      + '<div class="fil-foot">' + (src ? '<span class="fil-src">出典：' + src + '</span>' : '') + '<span class="fil-conf c-' + esc(x.confidence || 'low') + '">' + esc(CONF[x.confidence] || CONF.low) + '</span></div>'
      + '</article>';
  }

  function detailHtml() {
    const cc = ST.cc;
    const key = keyOf(cc);
    const items = filingOf(cc);
    const g = guideOf(cc === 'VGM' ? 'VGM' : cc) || (key && key !== cc ? null : null);
    const own = data().find(x => x.cc === cc);
    let h = '<div class="fil-dh"><h3>' + esc(nameOf(cc)) + (cc !== 'VGM' && cc !== 'EU' ? ' <span class="fil-code">' + esc(cc) + '</span>' : '') + '</h3>'
      + (cc === 'VGM' ? '<p class="fil-sum">輸出の海上コンテナは、どの国向けでも必要です。</p>' : (own && own.summary ? '<p class="fil-sum">' + esc(own.summary) + '</p>' : ''))
      + (cc !== 'EU' && cc !== 'VGM' && CR() && CR().isEu(cc) ? '<p class="fil-note is-info">EU 加盟国なので、EU 共通の事前申告（ICS2）も一緒に出しています。</p>' : '') + '</div>';
    if (key && typeof window.ffcCountryHtml === 'function') h += window.ffcCountryHtml(key, nameOf(key));
    if (items.length) h += '<div class="fil-items">' + items.map(x => itemHtml(x, cc)).join('') + '</div>';
    else if (cc !== 'VGM') h += '<p class="fil-empty">この国の事前申告は、まだ載っていません。船会社・現地の代理店の案内を確かめてください。</p>';
    if (g) {
      const node = g.cloneNode(true);
      h += '<details class="fil-guide" open><summary>📘 くわしい解説：' + esc(g.dataset.title || '') + '</summary><div class="fil-guide-b">' + node.innerHTML + '</div></details>';
    }
    if (cc !== 'VGM' && CR() && CR().has(cc)) h += '<p class="fil-more"><button type="button" class="btn fil-morebtn" data-fil="rules" data-cc="' + esc(cc) + '">🌍 ' + esc(nameOf(cc)) + 'のほかの注意点（書類・輸入規制など）を見る ›</button></p>';
    return h;
  }

  function tableHtml() {
    const rows = [];
    filingCountries().forEach(cc => ownFiling(cc).forEach(x => rows.push([cc, x])));
    rows.sort((a, b) => (a[0] === 'EU' ? -1 : b[0] === 'EU' ? 1 : nameOf(a[0]).localeCompare(nameOf(b[0]), 'ja')));
    return '<details class="fil-all" id="filAll"><summary>📋 全部の国を並べて比べる（早見表・' + rows.length + ' 件）</summary>'
      + '<div class="fil-tblw"><table class="fil-tbl"><thead><tr><th>国</th><th>名前</th><th>締め切り</th><th>だれが</th><th>輸送</th></tr></thead><tbody>'
      + '<tr><td><button type="button" class="fil-link" data-fil="cc" data-cc="VGM">全世界</button>' + markHtml('VGM') + '</td><td>SOLAS VGM（総重量の確認）</td><td>船社の VGM 締め切り（積む前）</td><td>荷送人</td><td>海上</td></tr>'
      + rows.map(([cc, x]) => '<tr><td><button type="button" class="fil-link" data-fil="cc" data-cc="' + esc(cc) + '">' + esc(nameOf(cc)) + '</button>' + markHtml(cc) + '</td><td>' + esc(x.title) + '</td><td>' + esc(x.deadline || '—') + '</td><td>' + esc(x.who || '—') + '</td><td>' + esc((x.mode || []).map(m => (m === 'air' ? '航空' : '海上')).join('・')) + '</td></tr>').join('')
      + '</tbody></table></div></details>';
  }

  function render() {
    const el = root(); if (!el) return;
    if (!window.COUNTRY_RULES) { el.innerHTML = '<p class="fil-empty">データを読み込めませんでした。</p>'; return; }
    const allOpen = !!(el.querySelector('#filAll') || {}).open;
    const listScroll = (el.querySelector('.fil-list') || {}).scrollTop || 0;
    const qFocus = document.activeElement && document.activeElement.id === 'filQ';
    el.innerHTML = '<div class="fil-head"><div class="section-title">📡 各国の事前申告（ファイリング）</div>'
      + '<p class="fil-lead">船に積む前・着く前に、各国の税関へ出す貨物の情報です（' + filingCountries().length + ' か国・地域＋全世界の VGM／最終確認 ' + esc((window.COUNTRY_RULES || {}).checked || '') + '）。中身は「🌍 国別の注意点」と同じデータです。</p>'
      + '<p class="fil-note is-warn"><b>⏱ 締め切りの基準点に注意</b>：米国・EU・カナダ・英国などの海上コンテナは「積み港で<b>積む</b> 24 時間前」が基準です（出港・入港ではありません）。国ごとの「締め切り」の欄と、船会社の締め切りを確かめてください。</p></div>'
      + '<div class="fil-body2"><aside class="fil-side"><input type="search" class="fil-q" id="filQ" placeholder="国名・コードで探す（例：ドイツ、US）" value="' + esc(ST.q) + '" aria-label="国を探す">'
      + '<div class="fil-list" role="list">' + listHtml() + '</div></aside>'
      + '<section class="fil-detail" id="filDetail" aria-live="polite">' + detailHtml() + '</section></div>'
      + tableHtml();
    const l = el.querySelector('.fil-list'); if (l) l.scrollTop = listScroll;
    if (allOpen) { const a = el.querySelector('#filAll'); if (a) a.open = true; }
    if (qFocus) { const q = $('filQ'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }
    if (typeof window.ffcSetSelected === 'function') window.ffcSetSelected(keyOf(ST.cc), nameOf(keyOf(ST.cc)));
  }

  function select(cc) {
    cc = String(cc || '').toUpperCase();
    if (cc !== 'VGM') { const f = window.findCountry ? window.findCountry(cc) : null; if (f && f.code) cc = f.code; }
    ST.cc = cc || 'US';
    render();
  }

  // ---------- つなぎ ----------
  let qT = 0, wired = false;
  function wire() {
    const el = root(); if (!el || wired) return; wired = true;
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-fil]'); if (!b) return;
      if (b.dataset.fil === 'cc') {
        select(b.dataset.cc);
        if (window.matchMedia('(max-width: 760px)').matches) { const d = $('filDetail'); if (d && d.scrollIntoView) d.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
      } else if (b.dataset.fil === 'rules' && typeof window.countryRulesOpen === 'function') window.countryRulesOpen(b.dataset.cc);
    });
    el.addEventListener('input', e => {
      if (e.target.id !== 'filQ') return;
      ST.q = e.target.value;
      clearTimeout(qT);
      qT = setTimeout(() => { const l = el.querySelector('.fil-list'); if (l) l.innerHTML = listHtml(); }, 120);
    });
    document.addEventListener('ffc:changed', () => { if (root() && root().innerHTML) render(); });
  }
  function initFilingPage() { wire(); render(); }
  function open(cc) {
    const cat = document.querySelector('.cat-btn[onclick*="\'booking\'"]');
    if (typeof window.switchCategory === 'function') window.switchCategory('booking', cat);
    const btn = document.querySelector('#sub-booking .tab-btn[onclick*="\'filing\'"]');
    if (typeof window.switchTab === 'function') window.switchTab('filing', btn);
    wire();
    if (cc) select(cc); else render();
    const d = $('filDetail'); if (d && d.scrollIntoView) setTimeout(() => d.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
  }

  window.initFilingPage = initFilingPage;
  window.filingOpen = open;
  window.filingTopics = topics;
  window.filingTopicText = topicText;
  window.filingKeyOf = keyOf;
  window.filingNameOf = nameOf;
  window.filingSelected = () => ST.cc;
})();
