// 🌍 国別の注意点（知識・参考 › 国別の注意点・#tab-countryrules）
// データは data/country-rules.js（window.COUNTRY_RULES）。読むだけ・通信なし・SQL なし。
// 窓口：window.CountryRules.get(cc) …その国の項目（EU 加盟国は EU 共通の項目も）／list()／open(cc)
//       window.countryRulesOpen(cc) …タブを開いてその国を出す（見積の画面などから使う）
(function () {
  'use strict';
  const EU_MEMBERS = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' ');
  const CATS = [
    ['filing', '📮 事前申告'], ['docs', '📄 書類の決まり'], ['import', '🚫 輸入規制・許認可'], ['packing', '🪵 梱包・木材'],
    ['port', '⚓ 港・通関の実務'], ['export', '📤 この国から出すとき'], ['sanction', '⚖️ 制裁・輸出管理'], ['other', '📌 その他'],
  ];
  const CAT_LABEL = Object.fromEntries(CATS);
  const LV = { must: ['必須', '守らないと積めない・罰金・通関できない'], caution: ['要注意', '遅れ・追加費用の元'], info: ['参考', '知っておくと良い'] };
  const LV_ORDER = { must: 0, caution: 1, info: 2 };
  const DIR = { to: '日本 → この国', from: 'この国 → 日本', both: '両方向' };
  const CONF = { high: '公的な出典で確認', medium: '業界の解説で確認', low: '要確認（出典が不十分）' };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => /^https?:\/\//i.test(String(u || '')) ? String(u) : '';
  const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s　]/g, '').replace(/[ァ-ン]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));

  function data() { return (window.COUNTRY_RULES && window.COUNTRY_RULES.countries) || []; }
  function byCc(cc) { cc = String(cc || '').toUpperCase(); return data().find(c => c.cc === cc) || null; }
  function nameOf(cc) {
    if (cc === 'EU') return 'EU（欧州連合）共通';
    return (window.countryJa && window.countryJa(cc)) || cc;
  }
  function isEu(cc) { return EU_MEMBERS.indexOf(String(cc || '').toUpperCase()) >= 0; }
  // その国の項目（EU 加盟国は EU 共通の項目を後ろに足す・_from で出どころ）
  function get(cc) {
    cc = String(cc || '').toUpperCase();
    const own = byCc(cc);
    const out = (own ? own.items : []).map((x, i) => Object.assign({ _from: cc, _id: cc + ':' + i }, x));
    if (cc !== 'EU' && isEu(cc)) { const eu = byCc('EU'); if (eu) eu.items.forEach((x, i) => out.push(Object.assign({ _from: 'EU', _id: 'EU:' + i }, x))); }
    return out;
  }
  function has(cc) { cc = String(cc || '').toUpperCase(); return !!byCc(cc) || (isEu(cc) && !!byCc('EU')); }
  function sortItems(a) { return a.slice().sort((x, y) => (LV_ORDER[x.level] ?? 3) - (LV_ORDER[y.level] ?? 3)); }

  // ---------- 状態 ----------
  const ST = { cc: '', q: '', cat: '', dir: '', view: 'country' };

  function root() { return document.getElementById('cyrRoot'); }

  function listHtml() {
    const q = norm(ST.q);
    const subs = window.COUNTRY_SUBREGIONS || [];
    const groups = new Map();
    data().forEach(c => {
      if (q) {
        const hay = norm([c.cc, nameOf(c.cc), (window.COUNTRY_LIST || []).find(x => x.code === c.cc)?.en || '', c.summary].join(' '));
        if (hay.indexOf(q) < 0) return;
      }
      const r = c.cc === 'EU' ? { sub: 'WEU' } : (window.countryRegion && window.countryRegion(c.cc)) || { sub: 'ZZ' };
      if (!groups.has(r.sub)) groups.set(r.sub, []);
      groups.get(r.sub).push(c);
    });
    const order = subs.map(s => s.key).concat(['ZZ']);
    let h = '';
    order.forEach(k => {
      const arr = groups.get(k); if (!arr) return;
      const lab = (subs.find(s => s.key === k) || {}).ja || 'その他';
      h += '<div class="cyr-lgrp">' + esc(lab) + '</div>';
      arr.sort((a, b) => (a.cc === 'EU' ? -1 : b.cc === 'EU' ? 1 : nameOf(a.cc).localeCompare(nameOf(b.cc), 'ja'))).forEach(c => {
        const must = c.items.filter(x => x.level === 'must').length;
        h += '<button type="button" class="cyr-lc' + (c.cc === ST.cc ? ' is-on' : '') + '" data-cyr="cc" data-cc="' + esc(c.cc) + '">'
          + '<span class="cyr-lc-n">' + esc(nameOf(c.cc)) + '</span><span class="cyr-lc-code">' + esc(c.cc) + '</span>'
          + (must ? '<span class="cyr-lc-must" title="必須の項目">' + must + '</span>' : '') + '</button>';
      });
    });
    return h || '<p class="cyr-empty">「' + esc(ST.q) + '」に当たる国はありません。</p>';
  }

  function itemHtml(x) {
    const lv = LV[x.level] || LV.info;
    const src = (x.src || []).map(s => { const u = safeUrl(s.u); return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(s.t || u) + ' ↗</a>' : ''; }).filter(Boolean).join('');
    const modes = (x.mode || []).map(m => '<span class="cyr-tag">' + (m === 'air' ? '✈️ 航空' : '🚢 海上') + '</span>').join('');
    return '<article class="cyr-item lv-' + esc(x.level || 'info') + '">'
      + '<div class="cyr-ih"><span class="cyr-lv" title="' + esc(lv[1]) + '">' + esc(lv[0]) + '</span>'
      + '<h4>' + esc(x.title) + '</h4>'
      + (x._from === 'EU' && ST.cc !== 'EU' ? '<span class="cyr-tag cyr-tag-eu">EU 共通</span>' : '') + '</div>'
      + '<div class="cyr-meta"><span class="cyr-tag">' + esc(CAT_LABEL[x.cat] || x.cat) + '</span><span class="cyr-tag">' + esc(DIR[x.dir] || '') + '</span>' + modes + '</div>'
      + '<p class="cyr-body">' + esc(x.body) + '</p>'
      + ((x.deadline || x.who) ? '<dl class="cyr-dw">' + (x.deadline ? '<dt>締め切り</dt><dd>' + esc(x.deadline) + '</dd>' : '') + (x.who ? '<dt>だれが</dt><dd>' + esc(x.who) + '</dd>' : '') + '</dl>' : '')
      + (x.remark ? '<div class="cyr-rm"><div class="cyr-rm-h">📝 見積書のリマークの例<button type="button" class="cyr-copy" data-cyr="copy" data-id="' + esc(x._id) + '">コピー</button></div><p>' + esc(x.remark) + '</p>' + (x.remark_en ? '<p class="cyr-rm-en">' + esc(x.remark_en) + '</p>' : '') + '</div>' : '')
      + '<div class="cyr-foot">' + (src ? '<span class="cyr-src">出典：' + src + '</span>' : '') + '<span class="cyr-conf c-' + esc(x.confidence || 'low') + '">' + esc(CONF[x.confidence] || CONF.low) + '</span></div>'
      + '</article>';
  }

  function detailHtml() {
    const c = byCc(ST.cc);
    if (!ST.cc || (!c && !isEu(ST.cc))) return '<div class="cyr-pick">左の一覧から国を選んでください。</div>';
    let items = get(ST.cc);
    const cats = CATS.filter(([k]) => items.some(x => x.cat === k));
    if (ST.cat) items = items.filter(x => x.cat === ST.cat);
    if (ST.dir) items = items.filter(x => x.dir === ST.dir || x.dir === 'both');
    items = sortItems(items);
    const chip = (k, v, lab) => '<button type="button" class="cyr-chip' + (ST[k] === v ? ' is-on' : '') + '" data-cyr="f" data-k="' + k + '" data-v="' + esc(v) + '">' + esc(lab) + '</button>';
    let h = '<div class="cyr-dh"><h3>' + esc(nameOf(ST.cc)) + (ST.cc !== 'EU' ? ' <span class="cyr-code">' + esc(ST.cc) + '</span>' : '') + '</h3>'
      + (c && c.summary ? '<p class="cyr-sum">' + esc(c.summary) + '</p>' : '')
      + (ST.cc !== 'EU' && isEu(ST.cc) ? '<p class="cyr-note">EU 加盟国のため、EU 共通の決まり（ICS2 など）も一緒に出しています。</p>' : '') + '</div>';
    h += '<div class="cyr-filters"><div class="cyr-fr">' + chip('dir', '', 'すべての向き') + chip('dir', 'to', '日本 → この国') + chip('dir', 'from', 'この国 → 日本') + '</div>'
      + '<div class="cyr-fr">' + chip('cat', '', 'すべて') + cats.map(([k, l]) => chip('cat', k, l)).join('') + '</div></div>';
    h += items.length ? items.map(itemHtml).join('') : '<p class="cyr-empty">この条件に当たる項目はありません。</p>';
    return h;
  }

  // 横断で見る：事前申告の早見表
  function filingHtml() {
    const rows = [];
    data().forEach(c => c.items.forEach(x => { if (x.cat === 'filing') rows.push([c.cc, x]); }));
    rows.sort((a, b) => nameOf(a[0]).localeCompare(nameOf(b[0]), 'ja'));
    return '<p class="cyr-note">各国の事前申告（積む前・着く前に税関へ出す貨物の情報）を 1 つの表にしています。国名を押すと、その国の注意点を開きます。</p>'
      + '<div class="cyr-tblw"><table class="cyr-tbl"><thead><tr><th>国</th><th>名前</th><th>締め切り</th><th>だれが</th><th>輸送</th><th>重さ</th></tr></thead><tbody>'
      + rows.map(([cc, x]) => '<tr><td><button type="button" class="cyr-link" data-cyr="cc" data-cc="' + esc(cc) + '">' + esc(nameOf(cc)) + '</button></td><td>' + esc(x.title) + '</td><td>' + esc(x.deadline || '—') + '</td><td>' + esc(x.who || '—') + '</td><td>' + esc((x.mode || []).map(m => m === 'air' ? '航空' : '海上').join('・')) + '</td><td><span class="cyr-lv lv-' + esc(x.level) + '">' + esc((LV[x.level] || LV.info)[0]) + '</span></td></tr>').join('')
      + '</tbody></table></div>';
  }

  function render() {
    const el = root(); if (!el) return;
    const meta = window.COUNTRY_RULES || {};
    const n = data().length;
    const listScroll = el.querySelector('.cyr-list')?.scrollTop || 0;
    el.innerHTML = '<div class="cyr-head"><h2>🌍 国別の注意点</h2>'
      + '<p class="cyr-lead">国ごとの事前申告（ファイリング）・書類の決まり・輸入規制・港の癖などをまとめています（' + n + ' か国・地域／最終確認 ' + esc(meta.checked || '') + '）。</p>'
      + '<p class="cyr-warn">⚠️ 規制はよく変わります。お客様に案内する前に、出典のページ・船会社・現地の代理店で最新の内容を確かめてください。</p>'
      + '<div class="cyr-views"><button type="button" class="cyr-chip' + (ST.view === 'country' ? ' is-on' : '') + '" data-cyr="view" data-v="country">国ごとに見る</button>'
      + '<button type="button" class="cyr-chip' + (ST.view === 'filing' ? ' is-on' : '') + '" data-cyr="view" data-v="filing">📮 事前申告の早見表</button></div></div>'
      + (ST.view === 'filing' ? filingHtml()
        : '<div class="cyr-body2"><aside class="cyr-side"><input type="search" class="cyr-q" id="cyrQ" placeholder="国名・コードで探す（例：ベトナム、US）" value="' + esc(ST.q) + '">'
          + '<div class="cyr-list">' + listHtml() + '</div></aside><section class="cyr-detail" id="cyrDetail">' + detailHtml() + '</section></div>');
    const l = el.querySelector('.cyr-list'); if (l) l.scrollTop = listScroll;
  }

  function onClick(e) {
    const b = e.target.closest('[data-cyr]'); if (!b || !root()?.contains(b)) return;
    const k = b.dataset.cyr;
    if (k === 'cc') { ST.cc = b.dataset.cc; ST.cat = ''; ST.view = 'country'; render(); scrollDetail(); }
    else if (k === 'f') { ST[b.dataset.k] = b.dataset.v; render(); }
    else if (k === 'view') { ST.view = b.dataset.v; render(); }
    else if (k === 'copy') {
      const x = get(ST.cc).find(i => i._id === b.dataset.id); if (!x) return;
      const t = x.remark;
      const done = () => { b.textContent = 'コピーしました'; setTimeout(() => { b.textContent = 'コピー'; }, 1500); };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(t).then(done, done); else done();
    }
  }
  function scrollDetail() {
    if (window.matchMedia('(max-width: 760px)').matches) document.getElementById('cyrDetail')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  let qT = 0;
  function onInput(e) {
    if (e.target.id !== 'cyrQ') return;
    ST.q = e.target.value;
    clearTimeout(qT);
    qT = setTimeout(() => { const l = root()?.querySelector('.cyr-list'); if (l) l.innerHTML = listHtml(); }, 120);
  }

  function init() {
    const el = root(); if (!el) return;
    if (!el.__crWired) { el.__crWired = true; el.addEventListener('click', onClick); el.addEventListener('input', onInput); }
    render();
  }
  function open(cc) {
    if (cc) { const f = window.findCountry ? window.findCountry(cc) : null; ST.cc = (f && f.code) || String(cc).toUpperCase(); ST.cat = ''; ST.dir = ''; ST.view = 'country'; }
    const btn = document.querySelector('#sub-ref .tab-btn[onclick*="countryrules"]');
    if (typeof window.switchCategory === 'function') window.switchCategory('ref', document.querySelector('.cat-btn[aria-controls="tab-incoterms"]'));
    if (typeof window.switchTab === 'function') window.switchTab('countryrules', btn);
    init();
  }

  window.initCountryRulesTab = init;
  window.countryRulesOpen = open;
  window.CountryRules = { get, has, list: data, nameOf, isEu, open, CATS, LV };
})();
