// ===== 仕向地からサブコンを提案する（2026-12） =====
//  見積で POD（揚げ港）を入れると、チームの過去の案件から「その仕向地でよく使ったサブコン」を数えて候補に出す。
//  AI は使わず、過去の案件（quote_presets）の明細のサブコンを数えるだけ（案件が増えるほど候補が当たるようになる）。
//  ・手がかり：POD（港の名前の書き方の違いはそろえる＝「KEELUNG, KEELUNG」「Keelung」）／国（港名から推測・
//    data/countries.js guessPortCountry。同じ港が少ないときは同じ国の案件も、点数を下げて数える）／輸出・輸入／海上・航空。
//  ・出すのは「仕向地で変わる役割」だけ（明細のカテゴリで見分ける）：
//      🚢 船会社・航空会社＝ocean・air・surcharge／🌏 到着地側＝輸出なら overseas・import-local、輸入なら import-local・domestic ほか／
//      🛃 輸入通関＝customs-import。日本側の作業（輸出の domestic・export-local・customs-export）は出発地で決まるので出さない。
//  ・並べ方：使った案件の数（同じ港＝1・同じ国だけ＝0.4）。最近 1 年の案件は 1、それより古い案件は 0.5 として数える。
//  ・読み込み：subcon-insert.js の過去案件の取得（5 分間使い回し）をそのまま使う＝SQL 不要。ログインしていないときは出さない。
//  ・置き場所：① ルート（#section-cond）の「ゾーン」の下の帯 #dsBar（押すと、船会社はルートのキャリア欄・到着地側は
//    到着地側のサブコン欄へ入れる。入れられないときは費用の表に枠をつくる）② 費用の表の［＋ サブコンを追加］の吹き出し
//    （row.js openAddSubconFrame から window.dsPopHtml／dsWirePop。押すとその会社の枠をつくる）。
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAY = 86400000;
  const PER_ROLE = 4;

  // ---------- 名前・港のそろえ方 ----------
  function normPort(s) {
    let v = String(s == null ? '' : s);
    try { v = v.normalize('NFKC'); } catch (e) {}
    v = v.toUpperCase().replace(/[（(][^）)]*[）)]/g, ' ').replace(/(\s+PORT|港)$/g, '');
    return v.replace(/[\s.・]+/g, ' ').trim();
  }
  // 1 つの欄に「港, 都市」や「港A, 港B」と書かれていることがあるので、区切って港の候補にする
  function portParts(s) {
    return String(s == null ? '' : s).split(/[,，、\/／;；\n]/).map(normPort).filter(Boolean);
  }
  function countryOf(port, countryText) {
    const fc = window.findCountry;
    if (countryText && typeof fc === 'function') { const c = fc(String(countryText)); if (c) return c.code; }
    if (port && typeof window.guessPortCountry === 'function') { const g = window.guessPortCountry(port); if (g) return g; }
    return '';
  }
  function countryName(code) {
    if (!code || typeof window.findCountry !== 'function') return code || '';
    const c = window.findCountry(code); return (c && (c.ja || c.name)) || code;
  }
  function svCanon(n) {
    let v = String(n == null ? '' : n).trim();
    if (v && typeof window.nameCanon === 'function') { try { v = window.nameCanon('sv', v) || v; } catch (e) {} }
    return v;
  }
  function svKey(n) {
    const v = svCanon(n);
    if (typeof window.subconNormKey === 'function') { try { return window.subconNormKey(v) || ''; } catch (e) {} }
    return v.toLowerCase().replace(/\s+/g, '');
  }
  function modeClass(t) {
    const v = String(t || '');
    if (/^海上|sea|ocean|fcl|lcl/i.test(v)) return 'sea';
    if (/^航空|air/i.test(v)) return 'air';
    if (/国内/.test(v)) return 'domestic';
    return '';
  }
  function dirLegs(d) { return String(d || '').split('_').filter(Boolean); }

  // ---------- 役割 ----------
  const ROLE_DEF = {
    carrier: { icon: '🚢', label: '船会社・航空会社' },
    dest:    { icon: '🌏', label: '到着地側' },
    customs: { icon: '🛃', label: '輸入通関' },
  };
  const ROLE_ORDER = ['carrier', 'dest', 'customs'];
  function roleOf(cat, dir) {
    const c = String(cat || '').trim();
    if (c === 'ocean' || c === 'air' || c === 'surcharge') return 'carrier';
    if (c === 'customs-import') return 'customs';
    const legs = dirLegs(dir);
    const imp = legs[0] === 'import';
    if (imp) { if (['import-local', 'domestic', 'domestic-transport', 'warehouse'].includes(c)) return 'dest'; return ''; }
    if (c === 'overseas' || c === 'import-local') return 'dest';
    return '';
  }
  function roleLabel(role, mode) {
    if (role === 'carrier') return mode === 'air' ? '航空会社' : (mode === 'sea' ? '船会社' : ROLE_DEF.carrier.label);
    return ROLE_DEF[role].label;
  }

  // ---------- いまの見積の条件 ----------
  const val = id => { const e = $(id); return e ? String(e.value || '').trim() : ''; };
  function currentKey() {
    const pods = [];
    let routes = [];
    try { routes = JSON.parse(val('z2-routes-data') || '[]'); } catch (e) {}
    if (Array.isArray(routes)) routes.forEach(r => portParts(r && r.pod).slice(0, 1).forEach(p => pods.push(p)));
    portParts(val('z2Pod')).slice(0, 1).forEach(p => pods.push(p));
    const ports = Array.from(new Set(pods));
    const countries = new Set();
    const typed = countryOf('', val('z2PodCountry')) || countryOf('', val('z3Country'));
    if (typed) countries.add(typed);
    ports.forEach(p => { const c = countryOf(p, ''); if (c) countries.add(c); });
    return { ports, countries: Array.from(countries), dir: val('cond-direction'), mode: modeClass(val('cond-mode')) };
  }

  // ---------- 過去の案件を数える ----------
  let _presets = null, _loading = null, _loadedAt = 0;
  async function ensureLoaded() {
    if (typeof window.siFetchAllPresets !== 'function') return null;
    if (_presets && Date.now() - _loadedAt < 5 * 60 * 1000) return _presets;
    if (_loading) return _loading;
    _loading = (async () => {
      try {
        const list = await window.siFetchAllPresets();
        if (Array.isArray(list)) { _presets = list; _loadedAt = Date.now(); }
      } catch (e) {}
      _loading = null;
      return _presets;
    })();
    return _loading;
  }

  function presetInfo(p) {
    const f = (p.data && p.data.fields) || {};
    const pods = [];
    portParts(p.pod).forEach(x => pods.push(x));
    portParts(f['z2Pod']).forEach(x => pods.push(x));
    try {
      const rts = JSON.parse(f['z2-routes-data'] || '[]');
      if (Array.isArray(rts)) rts.forEach(r => portParts(r && r.pod).forEach(x => pods.push(x)));
    } catch (e) {}
    const ports = Array.from(new Set(pods));
    const countries = new Set();
    const typed = countryOf('', f['z2PodCountry']) || countryOf('', f['z3Country']);
    if (typed) countries.add(typed);
    ports.forEach(x => { const c = countryOf(x, ''); if (c) countries.add(c); });
    return {
      ports, countries: Array.from(countries),
      dir: String(f['cond-direction'] || '').trim(),
      mode: modeClass(p.transport_mode || f['cond-mode'] || ''),
      ts: p.updated_at ? new Date(p.updated_at).getTime() : 0,
    };
  }
  function dirOk(a, b) {
    if (!a || !b) return true;
    const la = dirLegs(a), lb = dirLegs(b);
    return la[0] === lb[0];   // 往復案件は往路の方向で比べる
  }

  // 結果：{ key, roles: { carrier:[{name,cat,score,exact,near,last}], ... }, total }
  function compute(list) {
    const key = currentKey();
    const out = { key, roles: {}, total: 0 };
    if (!key.ports.length || !Array.isArray(list)) return out;
    const curId = typeof window.cloudLoadedId === 'function' ? String(window.cloudLoadedId() || '') : '';
    const now = Date.now();
    const portSet = new Set(key.ports), cSet = new Set(key.countries);
    const agg = {};   // role -> svKey -> {...}
    list.forEach(p => {
      if (!p || (curId && String(p.id) === curId)) return;
      const info = presetInfo(p);
      if (!dirOk(key.dir, info.dir)) return;
      const exact = info.ports.some(x => portSet.has(x));
      const near = !exact && info.countries.some(c => cSet.has(c));
      if (!exact && !near) return;
      const age = info.ts ? (now - info.ts) / DAY : 9999;
      const w = (exact ? 1 : 0.4) * (age <= 365 ? 1 : 0.5);
      const seen = {};   // 1 つの案件で同じ会社・同じ役割は 1 回だけ数える
      const dir = info.dir || key.dir;
      ((p.data && p.data.rows) || []).forEach(r => {
        if (!r || r._type !== 'data' || !Array.isArray(r.cells)) return;
        const sv = String(r.cells[2] || '').trim(); if (!sv) return;
        const cat = String(r.cells[1] || '').trim();
        const role = roleOf(cat, dir); if (!role) return;
        // 船会社は輸送モードが分かっていて違う案件（海上と航空）を数えない
        if (role === 'carrier' && key.mode && info.mode && key.mode !== info.mode) return;
        const k = svKey(sv); if (!k) return;
        const sk = role + '|' + k; if (seen[sk]) return; seen[sk] = 1;
        const m = (agg[role] = agg[role] || {});
        const x = m[k] || (m[k] = { name: svCanon(sv), cats: {}, score: 0, exact: 0, near: 0, last: 0 });
        x.cats[cat] = (x.cats[cat] || 0) + 1;
        x.score += w;
        if (exact) x.exact++; else x.near++;
        if (info.ts > x.last) x.last = info.ts;
      });
    });
    ROLE_ORDER.forEach(role => {
      const arr = Object.values(agg[role] || {}).map(x => {
        const cat = Object.keys(x.cats).sort((a, b) => x.cats[b] - x.cats[a])[0] || '';
        return { name: x.name, cat, score: x.score, exact: x.exact, near: x.near, last: x.last };
      }).sort((a, b) => b.score - a.score || b.last - a.last).slice(0, PER_ROLE);
      if (arr.length) { out.roles[role] = arr; out.total += arr.length; }
    });
    return out;
  }

  // ---------- いまの見積で使っている会社 ----------
  function usedKeys() {
    const set = new Set();
    document.querySelectorAll('#tableBody [data-field="sv"]').forEach(e => { const k = svKey(e.value); if (k) set.add(k); });
    ['z2Carrier', 'z3DefaultSc'].forEach(id => { const k = svKey(val(id)); if (k) set.add(k); });
    document.querySelectorAll('#zone3Pieces .sc-input').forEach(e => { const k = svKey(e.value); if (k) set.add(k); });
    try {
      const rts = JSON.parse(val('z2-routes-data') || '[]');
      if (Array.isArray(rts)) rts.forEach(r => { const k = svKey(r && r.carrier); if (k) set.add(k); });
    } catch (e) {}
    return set;
  }
  function inTableKeys() {
    const set = new Set();
    document.querySelectorAll('#tableBody [data-field="sv"]').forEach(e => { const k = svKey(e.value); if (k) set.add(k); });
    return set;
  }

  function fmtDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return d.getFullYear() + '/' + (d.getMonth() + 1);
  }
  function countText(x) {
    if (x.exact) return x.exact + '件' + (x.near ? '＋同じ国 ' + x.near + '件' : '');
    return '同じ国 ' + x.near + '件';
  }
  function placeText(key) {
    const port = key.ports.join('・');
    const cn = key.countries.map(countryName).filter(Boolean).join('・');
    return cn ? port + '（' + cn + '）' : port;
  }
  function chipsHtml(res, used, cls) {
    let flat = [];
    const rows = ROLE_ORDER.filter(r => res.roles[r]).map(role => {
      const chips = res.roles[role].map(x => {
        const i = flat.length; flat.push(Object.assign({ role }, x));
        const on = used.has(svKey(x.name));
        const tip = `「${x.name}」 ${countText(x)}（最後に使った案件：${fmtDate(x.last) || '不明'}）`;
        return `<button type="button" class="ds-chip${on ? ' is-used' : ''}" data-ds-i="${i}"${on ? ' disabled' : ''} title="${esc(tip + (on ? ' ・ この見積で使用中' : ''))}">` +
          `<span class="ds-chip-name">${esc(x.name)}</span>` +
          `<span class="ds-chip-n">${esc(countText(x))}${x.last ? ' ・ ' + esc(fmtDate(x.last)) : ''}</span>` +
          (on ? '<span class="ds-chip-ok">✓ 使用中</span>' : '<span class="ds-chip-plus">＋</span>') + '</button>';
      }).join('');
      return `<div class="ds-role"><span class="ds-role-l">${ROLE_DEF[role].icon} ${esc(roleLabel(role, res.key.mode))}</span><span class="ds-role-chips">${chips}</span></div>`;
    }).join('');
    return { html: `<div class="${cls}">${rows}</div>`, flat };
  }

  // ---------- ① ルートの下の帯 ----------
  let _barFlat = [];
  function ensureBar() {
    let bar = $('dsBar');
    if (bar) return bar;
    const zb = $('zoneBuilder'); if (!zb || !zb.parentNode) return null;
    bar = document.createElement('div');
    bar.id = 'dsBar'; bar.className = 'ds-bar'; bar.hidden = true;
    bar.setAttribute('aria-live', 'polite');
    zb.parentNode.insertBefore(bar, zb.nextSibling);
    bar.addEventListener('click', onBarClick);
    return bar;
  }
  function renderBar() {
    const bar = ensureBar(); if (!bar) return;
    const key = currentKey();
    if (!key.ports.length || !_presets) { bar.hidden = true; return; }
    const res = compute(_presets);
    if (!res.total) { bar.hidden = true; return; }
    const c = chipsHtml(res, usedKeys(), 'ds-list');
    _barFlat = c.flat;
    bar.innerHTML = `<div class="ds-h">💡 <b>${esc(placeText(res.key))}</b> でよく使ったサブコン` +
      `<span class="ds-h-sub">チームの過去の案件から数えています。押すとルートの欄に入ります</span></div>` + c.html;
    bar.hidden = false;
  }
  function setVal(el, v) {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function visible(el) { return !!(el && el.offsetParent !== null && !el.disabled); }
  function toast(msg) { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(msg, 'success'); }
  function toFrame(x) {
    if (typeof window.addSubconFrame !== 'function') return false;
    window.addSubconFrame(x.name, { cat: x.cat });
    toast(`✅ 費用の表に「${x.name}」の枠をつくりました`);
    return true;
  }
  function onBarClick(e) {
    const b = e.target.closest && e.target.closest('.ds-chip'); if (!b || b.disabled) return;
    const x = _barFlat[+b.dataset.dsI]; if (!x) return;
    let done = false;
    if (x.role === 'carrier') {
      const car = $('z2Carrier');
      if (visible(car) && !car.value.trim()) {
        setVal(car, x.name);
        if (typeof window.onZ2CarrierChange === 'function') { try { window.onZ2CarrierChange(); } catch (er) {} }
        toast(`✅ キャリアに「${x.name}」を入れました`);
        done = true;
      }
    } else {
      const card = $('zone3Card');
      if (card && card.offsetParent !== null) {
        if (card.classList.contains('zone-off') && typeof window.toggleZone === 'function') window.toggleZone(3);
        if (x.role === 'customs') {
          const cb = $('piece-customs-i'), inp = document.querySelector('#sc-customs-i .sc-input');
          if (cb && inp && !cb.disabled) {
            if (!cb.checked) { cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); }
            if (!inp.value.trim() || inp.dataset.auto === '1') {
              inp.value = x.name; delete inp.dataset.auto;
              inp.dispatchEvent(new Event('input', { bubbles: true }));
              toast(`✅ 輸入通関に「${x.name}」を入れました`);
              done = true;
            }
          }
        } else {
          const def = $('z3DefaultSc');
          if (def && !def.disabled && !def.value.trim()) {
            setVal(def, x.name);
            toast(`✅ 到着地側のサブコンに「${x.name}」を入れました`);
            done = true;
          }
        }
      }
    }
    if (!done) toFrame(x);   // 欄が埋まっている・見えていないときは、費用の表に枠をつくる
    renderBar();
  }

  // ---------- ② ［＋ サブコンを追加］の吹き出し ----------
  //  row.js openAddSubconFrame が html を差し込み、dsWirePop(pop, close) で押したときの動きをつなぐ。
  //  まだ読み込んでいないときは「読み込み中」の場所だけ置き、届いたら描き直す。
  function popInner() {
    const key = currentKey();
    if (!key.ports.length) return '';
    if (!_presets) return '<div class="ds-pop-h">💡 この仕向地でよく使ったサブコン</div><div class="ds-pop-wait">過去の案件を読み込み中…</div>';
    const res = compute(_presets);
    if (!res.total) return '';
    const c = chipsHtml(res, inTableKeys(), 'ds-list');
    _popFlat = c.flat;
    return `<div class="ds-pop-h">💡 <b>${esc(placeText(res.key))}</b> でよく使ったサブコン</div>` + c.html;
  }
  let _popFlat = [];
  function dsPopHtml() {
    if (!currentKey().ports.length) return '';
    if (typeof window.quoteCloudUser === 'function' && !window.quoteCloudUser()) return '';
    return `<div class="ds-pop">${popInner()}</div>`;
  }
  function dsWirePop(pop, close) {
    const box = pop && pop.querySelector('.ds-pop'); if (!box) return;
    box.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('.ds-chip'); if (!b || b.disabled) return;
      const x = _popFlat[+b.dataset.dsI]; if (!x) return;
      if (close) close();
      toFrame(x);
      renderBar();
    });
    if (!_presets) ensureLoaded().then(() => {
      if (!box.isConnected) return;
      const h = popInner();
      if (h) box.innerHTML = h; else box.remove();
    });
  }

  // ---------- 入力が変わったら描き直す ----------
  let _sig = '', _t = null;
  function sig() {
    return [currentKey().ports.join('|'), val('z2PodCountry'), val('z3Country'), val('cond-direction'), val('cond-mode'),
      typeof window.cloudLoadedId === 'function' ? String(window.cloudLoadedId() || '') : '',
      Array.from(usedKeys()).sort().join('|')].join('#');
  }
  function refresh(force) {
    const s = sig();
    if (!force && s === _sig) return;
    _sig = s;
    if (!currentKey().ports.length) { const bar = $('dsBar'); if (bar) bar.hidden = true; return; }
    if (typeof window.quoteCloudUser === 'function' && !window.quoteCloudUser()) { const bar = $('dsBar'); if (bar) bar.hidden = true; return; }
    if (_presets) renderBar();
    ensureLoaded().then(() => renderBar());
  }
  function later() { clearTimeout(_t); _t = setTimeout(() => refresh(false), 400); }
  ['input', 'change', 'click'].forEach(ev => document.addEventListener(ev, e => {
    const t = e.target;
    if (t && t.closest && (t.closest('#section-cond') || t.closest('#tableBody'))) later();
  }, true));
  // 案件を開いた・新しくした（値が一度に入れ替わる）ときにも気づけるよう、軽い見張り（条件の文字を比べるだけ）
  setInterval(() => { if (!document.hidden) refresh(false); }, 3000);

  Object.assign(window, {
    dsPopHtml, dsWirePop, dsRefresh: () => refresh(true),
    // 試験用：過去の案件を外から渡して数える
    dsCompute: list => compute(list || _presets || []),
    dsSetPresets: list => { _presets = list; _loadedAt = Date.now(); refresh(true); },
  });
})();
