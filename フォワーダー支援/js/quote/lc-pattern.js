// ===== 🧩 ローカルチャージの型（船会社 × 港・2026-12） =====
//  輸出・輸入のローカルチャージは「船会社 × 積み港（輸出）／揚げ港（輸入）」でほぼ決まっている。
//  チームの過去の見積（quote_presets）を数えて「自動の型」をつくり、［✓ チームの型として保存］で
//  「チームの型」（local_charge_patterns・docs/sql/local-charge-patterns.sql）にできる。AI は使わない。
//  ・対象：船会社だけ＝過去の見積の 2 件以上で「海上運賃（ocean）」の行に出てくる会社（混載業者は入る・作業会社は入らない）。
//    海上の見積の export-local（輸出）／import-local（輸入）の行を数える。
//  ・数え方：「〜のコピー」は元の見積と同じ 1 件。3 件以上で型になる（MIN_CASES）。半分以上の見積に出た項目＝「いつも」、
//    2 件以上でそれ未満＝「ときどき」。単価はいちばん新しい見積の仕入単価。会社名・品名はマスターの別名（nameCanon）でそろえる。
//  ・置き場所：① 見積のルートの下（#dsBar の下）の帯 #lcpBar ② 中身の窓 #lcpModal（入れる・型として保存・直す・やめる）
//    ③ 諸チャージ管理の［🧩 ローカルチャージの型］→ 一覧の窓 #lcpListModal。
//  ・まだ 3 件たまっていない組み合わせは「🌱 あと N 件で型になります」（入力の励みに）。
//  ・チームの型と新しい見積の単価が違えば ⚠ で知らせる（勝手には変えない。［この値にする］で直す）。
//  ・読み込みは subcon-insert.js の過去の見積の取得（5 分間使い回し）＝ window.siFetchAllPresets。ログインしていないときは出さない。
(function () {
  'use strict';

  const TABLE = 'local_charge_patterns';
  const MIN_CASES = 3;
  const MIN_ITEM = 2;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const val = id => { const e = $(id); return e ? String(e.value || '').trim() : ''; };
  const toast = (m, k) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, k || 'success'); };
  const DIR_LABEL = { export: '輸出', import: '輸入' };
  const CAT_OF = { export: 'export-local', import: 'import-local' };

  // ---------- 名前・港のそろえ方 ----------
  const JP_PORT = { '東京': 'TOKYO', '横浜': 'YOKOHAMA', '名古屋': 'NAGOYA', '大阪': 'OSAKA', '神戸': 'KOBE', '博多': 'HAKATA', '門司': 'MOJI',
    '清水': 'SHIMIZU', '四日市': 'YOKKAICHI', '千葉': 'CHIBA', '仙台': 'SENDAI', '新潟': 'NIIGATA', '広島': 'HIROSHIMA', '北九州': 'KITAKYUSHU',
    '苫小牧': 'TOMAKOMAI', '富山': 'TOYAMA', '金沢': 'KANAZAWA', '水島': 'MIZUSHIMA', '堺': 'SAKAI', '下関': 'SHIMONOSEKI', '那覇': 'NAHA' };
  function normPort(s) {
    let v = String(s == null ? '' : s);
    try { v = v.normalize('NFKC'); } catch (e) {}
    v = v.replace(/[（(][^）)]*[）)]/g, ' ').replace(/(\s*port|港)$/i, '').trim();
    if (JP_PORT[v]) return JP_PORT[v];
    return v.toUpperCase().replace(/[\s.・]+/g, ' ').trim();
  }
  function portParts(s) { return String(s == null ? '' : s).split(/[,，、\/／;；\n]/).map(normPort).filter(Boolean); }
  function canon(field, raw) {
    let v = String(raw == null ? '' : raw).trim();
    if (field === 'nm') v = v.replace(/^\*+\s*/, '');
    if (!v) return '';
    try { if (typeof window.nameCanon === 'function') v = window.nameCanon(field, v) || v; } catch (e) {}
    return v;
  }
  function key(field, raw) {
    const c = canon(field, raw);
    let k = c;
    try { if (typeof window.nameKey === 'function') k = window.nameKey(field, c); } catch (e) {}
    return String(k || '').toUpperCase().replace(/\s+/g, ' ').trim();
  }
  const unKey = u => String(u == null ? '' : u).normalize('NFKC').toUpperCase().replace(/[’‘`]/g, "'").replace(/\s+/g, '').replace(/^CONTAINER$/, 'CNTR');
  const famOf = p => String((p && p.name) || p.id || '').replace(/(\s*のコピー)+$/, '').trim() || String(p.id);
  const isSea = (mode) => /海上|FCL|LCL|SEA|OCEAN/i.test(String(mode || ''));
  const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : null; };
  const legsOf = d => String(d || '').split('_').filter(x => x === 'export' || x === 'import');

  // ---------- 過去の見積から数える ----------
  let _presets = null, _loading = null, _loadedAt = 0;
  async function ensureLoaded() {
    if (typeof window.siFetchAllPresets !== 'function') return null;
    if (_presets && Date.now() - _loadedAt < 5 * 60 * 1000) return _presets;
    if (_loading) return _loading;
    _loading = (async () => {
      try { const list = await window.siFetchAllPresets(); if (Array.isArray(list)) { _presets = list; _loadedAt = Date.now(); _agg = null; } } catch (e) {}
      _loading = null;
      return _presets;
    })();
    return _loading;
  }

  function presetPorts(p, which) {
    const f = (p.data && p.data.fields) || {};
    const out = [];
    portParts(which === 'pol' ? p.pol : p.pod).forEach(x => out.push(x));
    portParts(f[which === 'pol' ? 'z2Pol' : 'z2Pod']).forEach(x => out.push(x));
    try { const rts = JSON.parse(f['z2-routes-data'] || '[]'); if (Array.isArray(rts)) rts.forEach(r => portParts(r && r[which]).forEach(x => out.push(x))); } catch (e) {}
    return Array.from(new Set(out));
  }

  // list（quote_presets の配列）→ { groups: Map(gk → group), carriers: Set(船会社のキー) }
  let _agg = null, _aggSkip = '';
  function aggregate(list, skipId) {
    list = list || [];
    // ① 船会社＝海上運賃の行に 2 件以上の見積で出てくる会社
    const oceanFam = new Map();
    list.forEach(p => {
      const fam = famOf(p);
      ((p.data && p.data.rows) || []).forEach(r => {
        if (!r || r._type !== 'data' || !Array.isArray(r.cells) || String(r.cells[1] || '').trim() !== 'ocean') return;
        const k = key('sv', r.cells[2]); if (!k) return;
        if (!oceanFam.has(k)) oceanFam.set(k, new Set());
        oceanFam.get(k).add(fam);
      });
    });
    const carriers = new Set(); oceanFam.forEach((s, k) => { if (s.size >= 2) carriers.add(k); });
    // ② 船会社 × 港 × 向きごとに項目を数える
    const groups = new Map();
    list.forEach(p => {
      if (skipId && String(p.id) === String(skipId)) return;
      const f = (p.data && p.data.fields) || {};
      if (!isSea(p.transport_mode || f['cond-mode'])) return;
      const legs = legsOf(f['cond-direction']); if (!legs.length) return;
      const fam = famOf(p), ts = p.updated_at ? new Date(p.updated_at).getTime() : 0;
      legs.forEach(dir => {
        const ports = presetPorts(p, dir === 'export' ? 'pol' : 'pod'); if (!ports.length) return;
        ((p.data && p.data.rows) || []).forEach(r => {
          if (!r || r._type !== 'data' || !Array.isArray(r.cells)) return;
          const c = r.cells;
          if (String(c[1] || '').trim() !== CAT_OF[dir]) return;
          const ck = key('sv', c[2]); if (!ck || !carriers.has(ck)) return;
          const nm = canon('nm', c[4]); if (!nm) return;
          const ik = key('nm', nm) + '|' + unKey(c[6]) + '|' + String(c[8] || 'JPY').toUpperCase();
          ports.forEach(port => {
            const gk = dir + '|' + ck + '|' + port;
            let g = groups.get(gk);
            if (!g) groups.set(gk, g = { gk, dir, ck, carrier: canon('sv', c[2]), port, fams: new Set(), last: 0, items: new Map(), cases: [] });
            if (!g.fams.has(fam)) g.cases.push({ id: p.id, name: p.name || '', ts });
            g.fams.add(fam);
            if (ts >= g.last) { g.last = ts; g.carrier = canon('sv', c[2]) || g.carrier; }
            let it = g.items.get(ik);
            if (!it) g.items.set(ik, it = { ik, nm, un: String(c[6] || ''), pc: String(c[8] || 'JPY').toUpperCase() || 'JPY', cat: CAT_OF[dir], fams: new Set(), ts: -1, pp: null, prices: new Set() });
            it.fams.add(fam);
            const pp = num(c[10]);
            if (pp != null && pp !== 0) it.prices.add(pp);
            if (ts >= it.ts && (pp != null || it.pp == null)) { it.ts = ts; it.pp = pp; it.nm = nm; it.un = String(c[6] || it.un); }
          });
        });
      });
    });
    groups.forEach(g => {
      g.n = g.fams.size;
      g.list = Array.from(g.items.values()).map(it => ({ ik: it.ik, nm: it.nm, un: it.un, pc: it.pc, cat: it.cat, pp: it.pp, ts: it.ts, k: it.fams.size, prices: Array.from(it.prices) }))
        .filter(it => it.k >= MIN_ITEM || g.n < MIN_CASES)
        .map(it => Object.assign(it, { always: it.k * 2 >= g.n }))
        .sort((a, b) => (b.k - a.k) || a.nm.localeCompare(b.nm));
      g.cases.sort((a, b) => b.ts - a.ts);
    });
    return { groups, carriers };
  }
  function agg() {
    const skip = typeof window.cloudLoadedId === 'function' ? String(window.cloudLoadedId() || '') : '';
    if (!_agg || _aggSkip !== skip) { _agg = aggregate(_presets || [], skip); _aggSkip = skip; }
    return _agg;
  }

  // ---------- チームの型（local_charge_patterns） ----------
  let _team = null, _teamAt = 0, _teamLoading = null, _teamMissing = false;
  const _db = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const _me = () => { const u = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null; return u ? (u.email || '') : ''; };
  async function loadTeam(force) {
    if (!force && _team && Date.now() - _teamAt < 5 * 60 * 1000) return _team;
    if (_teamLoading) return _teamLoading;
    const db = _db(); if (!db) return (_team = _team || []);
    _teamLoading = (async () => {
      try {
        const { data, error } = await db.from(TABLE).select('*');
        if (error) { _teamMissing = /does not exist|relation|schema cache/i.test(String(error.message || '')); _team = _team || []; }
        else { _team = data || []; _teamMissing = false; }
      } catch (e) { _team = _team || []; }
      _teamAt = Date.now(); _teamLoading = null;
      return _team;
    })();
    return _teamLoading;
  }
  const teamKey = t => t.direction + '|' + key('sv', t.carrier) + '|' + normPort(t.port);
  function teamOf(gk) { return (_team || []).find(t => teamKey(t) === gk) || null; }

  // 型の中身（チームの型があればそれ・無ければ自動）と、新しい見積との単価のずれ
  function view(gk) {
    const a = agg().groups.get(gk) || null;
    const t = teamOf(gk);
    const [dir, ck, port] = gk.split('|');
    const base = { gk, dir, ck, port, carrier: (t && t.carrier) || (a && a.carrier) || ck, n: a ? a.n : 0, last: a ? a.last : 0, cases: a ? a.cases : [], team: t };
    if (t) {
      const tAt = t.updated_at ? new Date(t.updated_at).getTime() : 0;
      const items = (Array.isArray(t.items) ? t.items : []).map(x => {
        const ik = key('nm', x.nm) + '|' + unKey(x.un) + '|' + String(x.pc || 'JPY').toUpperCase();
        const au = a && a.list.find(i => i.ik === ik);
        const pp = num(x.pp);
        const drift = au && au.ts > tAt && au.pp != null && au.pp !== 0 && pp != null && au.pp !== pp ? { pp: au.pp, ts: au.ts } : null;
        return { ik, nm: x.nm, un: x.un || '', pc: String(x.pc || 'JPY').toUpperCase(), cat: x.cat || CAT_OF[dir], pp, k: au ? au.k : (x.k || 0), always: true, inTeam: true, drift };
      });
      // チームの型に無い「いつも」の項目（新しく増えたもの）は、選べる候補として下に足す
      (a ? a.list : []).forEach(i => { if (!items.some(x => x.ik === i.ik)) items.push(Object.assign({}, i, { always: false, inTeam: false, fresh: i.always })); });
      return Object.assign(base, { state: 'team', items, drift: items.filter(x => x.drift).length });
    }
    if (a && a.n >= MIN_CASES) return Object.assign(base, { state: 'auto', items: a.list.map(i => Object.assign({}, i)), drift: 0 });
    return Object.assign(base, { state: 'grow', items: a ? a.list.map(i => Object.assign({}, i, { always: false })) : [], drift: 0 });
  }

  // ---------- いまの見積 ----------
  function currentCombos() {
    const legs = legsOf(val('cond-direction'));
    if (!legs.length) return [];
    if (!isSea(val('cond-mode')) && val('cond-mode')) return [];
    const cars = [];
    const zc = val('z2Carrier'); if (zc) cars.push(zc);
    let rts = []; try { rts = JSON.parse(val('z2-routes-data') || '[]'); } catch (e) {}
    if (Array.isArray(rts)) rts.forEach(r => { if (r && r.carrier) cars.push(String(r.carrier)); });
    document.querySelectorAll('#tableBody tr:not([data-virtual])').forEach(tr => {
      const id = (tr.id || '').replace('row-', ''); if (!id) return;
      const cat = $('cat-' + id), sv = $('sv-' + id);
      if (cat && sv && cat.value === 'ocean' && sv.value.trim()) cars.push(sv.value.trim());
    });
    const A = agg();
    const carKeys = []; const carName = {};
    cars.forEach(c => { const k = key('sv', c); if (k && !carKeys.includes(k)) { carKeys.push(k); carName[k] = c; } });
    const out = [];
    legs.forEach(dir => {
      const ports = [];
      portParts(val(dir === 'export' ? 'z2Pol' : 'z2Pod')).forEach(p => ports.push(p));
      if (Array.isArray(rts)) rts.forEach(r => portParts(r && r[dir === 'export' ? 'pol' : 'pod']).forEach(p => ports.push(p)));
      Array.from(new Set(ports)).forEach(port => carKeys.forEach(ck => {
        const gk = dir + '|' + ck + '|' + port;
        // 船会社と分かっている会社か、チームの型がある会社だけ
        if (!A.carriers.has(ck) && !teamOf(gk)) return;
        out.push({ gk, typed: carName[ck] });
      }));
    });
    return out.slice(0, 4);
  }
  function inTableSet() {
    const s = new Set();
    document.querySelectorAll('#tableBody tr:not([data-virtual])').forEach(tr => {
      const id = (tr.id || '').replace('row-', ''); if (!id) return;
      const sv = $('sv-' + id), nm = $('nm-' + id);
      if (sv && nm && nm.value.trim()) s.add(key('sv', sv.value) + '|' + key('nm', nm.value));
    });
    return s;
  }

  // ---------- ① ルートの下の帯 ----------
  const fmtDate = ts => { if (!ts) return ''; const d = new Date(ts); return (d.getMonth() + 1) + '/' + d.getDate(); };
  const fmtPrice = (pc, pp) => pp == null ? '（空欄）' : (pc === 'JPY' ? '¥' : pc + ' ') + Number(pp).toLocaleString('ja-JP');
  function placeLabel(v) { return v.carrier + ' × ' + v.port; }
  function ensureBar() {
    let bar = $('lcpBar'); if (bar) return bar;
    const anchor = $('dsBar') || $('zoneBuilder'); if (!anchor || !anchor.parentNode) return null;
    bar = document.createElement('div');
    bar.id = 'lcpBar'; bar.className = 'lcp-bar'; bar.hidden = true;
    bar.setAttribute('aria-live', 'polite');
    anchor.parentNode.insertBefore(bar, anchor.nextSibling);
    bar.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('[data-lcp-act]'); if (!b) return;
      const gk = b.dataset.gk, typed = b.dataset.typed || '';
      if (b.dataset.lcpAct === 'open') openModal(gk, typed);
      if (b.dataset.lcpAct === 'insert') insertAlways(gk, typed);
    });
    return bar;
  }
  function bandHtml(c) {
    const v = view(c.gk);
    const dl = DIR_LABEL[v.dir];
    const used = inTableSet();
    const ins = v.items.filter(i => i.always && !used.has(c.gk.split('|')[1] + '|' + key('nm', i.nm))).length;
    const attrs = `data-gk="${esc(c.gk)}" data-typed="${esc(c.typed || '')}"`;
    if (v.state === 'grow') {
      const left = Math.max(0, MIN_CASES - v.n);
      const meter = Array.from({ length: MIN_CASES }, (_, i) => `<i class="${i < v.n ? 'on' : ''}"></i>`).join('');
      return `<div class="lcp-band is-grow"><span class="lcp-t">🌱 ${esc(placeLabel(v))} の${dl}ローカルチャージ</span><span class="lcp-chip grow">育成中</span>` +
        `<span class="lcp-sub">見積 ${v.n} 件 <span class="lcp-meter" aria-hidden="true">${meter}</span> あと <b>${left} 件</b>で型になります。明細の「サブコン」と「カテゴリ（${dl}ローカルチャージ）」をきちんと入れると数えられます。</span>` +
        (v.items.length ? `<span class="lcp-acts"><button type="button" class="lcp-btn" data-lcp-act="open" ${attrs}>これまでの項目を見る</button></span>` : '') + `</div>`;
    }
    const chip = v.state === 'team'
      ? `<span class="lcp-chip team">✓ チームの型</span>`
      : `<span class="lcp-chip auto">🤖 過去の見積 ${v.n} 件から自動</span>`;
    const always = v.items.filter(i => i.always).length;
    const sub = v.state === 'team'
      ? `${always} 項目・${fmtDate(new Date(v.team.updated_at || 0).getTime())} に更新` + (v.drift ? `・<span class="lcp-warn">⚠ ${v.drift} 項目の単価が新しい見積と違います</span>` : '')
      : `${always} 項目・まだチームの型にはなっていません`;
    return `<div class="lcp-band"><span class="lcp-t">🧩 ${esc(placeLabel(v))} の${dl}ローカルチャージ</span>${chip}<span class="lcp-sub">${sub}</span>` +
      `<span class="lcp-acts"><button type="button" class="lcp-btn" data-lcp-act="open" ${attrs}>中身を見る</button>` +
      (ins ? `<button type="button" class="lcp-btn pri" data-lcp-act="insert" ${attrs}>＋ まとめて入れる（${ins}）</button>` : `<span class="lcp-ok">✓ 入力済み</span>`) + `</span></div>`;
  }
  function renderBar() {
    const bar = ensureBar(); if (!bar) return;
    if (!_presets) { bar.hidden = true; return; }
    const combos = currentCombos();
    if (!combos.length) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.innerHTML = combos.map(bandHtml).join('');
    bar.hidden = false;
  }

  // ---------- 行を入れる ----------
  function groupAnchor(svKey) {
    const tbody = $('tableBody'); if (!tbody) return null;
    let last = null;
    Array.from(tbody.querySelectorAll('tr:not([data-virtual])')).forEach(tr => {
      if (tr.dataset.type) return;
      const id = (tr.id || '').replace('row-', ''); if (!id) return;
      const sv = $('sv-' + id);
      if (sv && key('sv', sv.value) === svKey) last = tr;
    });
    if (!last) return null;
    let next = last.nextSibling;
    while (next && next.dataset && next.dataset.virtual) next = next.nextSibling;
    return next || 'end';
  }
  function insertItems(gk, typed, items) {
    const [, ck] = gk.split('|');
    const used = inTableSet();
    const v = view(gk);
    const svName = typed || v.carrier;
    const rows = items.filter(i => !used.has(ck + '|' + key('nm', i.nm))).map(i => ({
      _type: 'data', cat: i.cat || CAT_OF[v.dir], sv: svName, taxed: false, name: i.nm, pq: '1', un: i.un || '', bq: '1',
      pc: i.pc || 'JPY', bc: i.pc || 'JPY', pp: i.pp == null ? '' : String(i.pp), bp: '', mk: '', note: '', pt: '', vf: '', vt: '',
    }));
    if (!rows.length) { toast('✓ どの項目もすでに入っています', 'info'); return 0; }
    const anchor = groupAnchor(ck);
    if (anchor && anchor !== 'end' && typeof window._insertPatternRowsAt === 'function') window._insertPatternRowsAt(rows, anchor);
    else if (typeof window._insertPatternRows === 'function') window._insertPatternRows(rows);
    else return 0;
    toast(`🧩 ${placeLabel(v)} の${DIR_LABEL[v.dir]}ローカルチャージを ${rows.length} 行入れました`);
    setTimeout(() => refresh(true), 50);
    return rows.length;
  }
  function insertAlways(gk, typed) { return insertItems(gk, typed, view(gk).items.filter(i => i.always)); }

  // ---------- ② 中身の窓 ----------
  let _m = null;   // { gk, typed, edit, v }
  function openModal(gk, typed) {
    closeModal();
    _m = { gk, typed: typed || '', edit: false, v: view(gk) };
    const ov = document.createElement('div');
    ov.id = 'lcpModal'; ov.className = 'lcp-overlay';
    ov.innerHTML = '<div class="lcp-modal" role="dialog" aria-modal="true" aria-labelledby="lcpModalTitle"></div>';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', e => { ov._downOut = e.target === ov; });
    ov.addEventListener('click', e => { if (e.target === ov && ov._downOut) closeModal(); });
    ov.addEventListener('click', onModalClick);
    ov.addEventListener('input', e => { if (e.target.matches('.lcp-pp-in, .lcp-chk')) syncFoot(); });
    ov.addEventListener('change', e => { if (e.target.matches('.lcp-chk')) syncFoot(); });
    document.addEventListener('keydown', onKey, true);
    renderModal();
  }
  function onKey(e) { if (e.key === 'Escape' && $('lcpModal') && !document.querySelector('.confirm-overlay')) { e.stopPropagation(); closeModal(); } }
  function closeModal() {
    const ov = $('lcpModal'); if (ov) ov.remove();
    document.removeEventListener('keydown', onKey, true);
    _m = null;
  }
  function renderModal() {
    const ov = $('lcpModal'); if (!ov || !_m) return;
    const v = _m.v = view(_m.gk);
    const box = ov.querySelector('.lcp-modal');
    const used = inTableSet();
    const ck = _m.gk.split('|')[1];
    const chip = v.state === 'team' ? '<span class="lcp-chip team">✓ チームの型</span>' : v.state === 'auto' ? '<span class="lcp-chip auto">🤖 自動の型</span>' : '<span class="lcp-chip grow">🌱 育成中</span>';
    const inQuote = !!$('tableBody') && isQuoteOpen();
    const rows = v.items.map((it, i) => {
      const done = inQuote && used.has(ck + '|' + key('nm', it.nm));
      const checked = _m.edit ? (it.inTeam !== false && (v.state !== 'team' ? it.always : true)) : (it.always && !done);
      const share = v.n ? `${it.k}/${v.n}` : '—';
      const tag = !it.always ? `<span class="lcp-tag">${it.fresh ? 'いつも（チームの型に無い）' : 'ときどき'}</span>` : '';
      const many = it.prices && it.prices.length > 1 ? `<span class="lcp-note">これまで：${it.prices.map(p => Number(p).toLocaleString('ja-JP')).join(' / ')}</span>` : '';
      const drift = it.drift ? `<span class="lcp-drift">⚠ 見積では ${fmtDate(it.drift.ts)} に ${esc(fmtPrice(it.pc, it.drift.pp))} <button type="button" class="lcp-link" data-lcp-act="use-drift" data-i="${i}">この値にする</button></span>` : '';
      const price = _m.edit
        ? `<input class="lcp-pp-in" type="text" inputmode="decimal" data-i="${i}" value="${it.pp == null ? '' : esc(it.pp)}" aria-label="${esc(it.nm)} の仕入単価"> <span class="lcp-cur">${esc(it.pc)}</span>`
        : esc(fmtPrice(it.pc, it.pp));
      return `<tr class="${done && !_m.edit ? 'is-done' : ''}"><td class="lcp-c"><input type="checkbox" class="lcp-chk" data-i="${i}" ${checked ? 'checked' : ''} ${done && !_m.edit ? 'disabled' : ''} aria-label="${esc(it.nm)}"></td>` +
        `<td>${esc(it.nm)}${tag}${done && !_m.edit ? '<span class="lcp-tag ok">入力済み</span>' : ''}${many}</td><td>${esc(it.un)}</td><td class="lcp-n lcp-share">${share}</td><td class="lcp-n">${price}${drift}</td></tr>`;
    }).join('');
    const sub = v.n
      ? `過去の見積 ${v.n} 件（コピーは 1 件と数える）・最後に使った日 ${v.last ? new Date(v.last).toLocaleDateString('ja-JP') : '—'}`
      : 'この組み合わせの過去の見積はまだありません';
    const teamInfo = v.team ? `・チームの型は ${esc(typeof window.quoteDisplayName === 'function' ? window.quoteDisplayName(v.team.updated_by || v.team.created_by) : (v.team.updated_by || ''))} が ${new Date(v.team.updated_at || v.team.created_at || 0).toLocaleDateString('ja-JP')} に保存` : '';
    const hint = _m.edit
      ? '☑ を付けた項目が型になります。単価は直せます（空欄なら単価なし）。'
      : (v.state === 'grow' ? `あと ${Math.max(0, MIN_CASES - v.n)} 件の見積で自動の型になります。` : '☑ は「いつも」（半分以上の見積に入っていた）項目です。「ときどき」は必要なときだけ選んでください。');
    box.innerHTML =
      `<div class="lcp-mh"><h3 class="lcp-mt" id="lcpModalTitle">🧩 ${esc(placeLabel(v))} ${DIR_LABEL[v.dir]}ローカルチャージ</h3>${chip}<button type="button" class="lcp-x" data-lcp-act="close" aria-label="閉じる">✕</button></div>` +
      `<div class="lcp-mb"><p class="lcp-msub">${sub}${teamInfo}</p>` +
      (v.items.length ? `<div class="lcp-tw"><table class="lcp-table"><thead><tr><th></th><th>項目</th><th>単位</th><th class="lcp-n">出た割合</th><th class="lcp-n">仕入単価</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="lcp-empty">まだ項目がありません。</p>') +
      `<p class="lcp-hint">${hint}</p>` +
      (v.cases.length && !_m.edit ? `<details class="lcp-cases"><summary>📄 もとの見積 ${v.cases.length} 件</summary><ul>${v.cases.slice(0, 20).map(c => `<li>${esc(c.name || c.id)}<span class="lcp-note">${c.ts ? new Date(c.ts).toLocaleDateString('ja-JP') : ''}</span></li>`).join('')}</ul></details>` : '') +
      `</div><div class="lcp-mf">${footHtml(v, inQuote)}</div>`;
    syncFoot();
  }
  function isQuoteOpen() { const t = $('tab-quote-make'); return !!(t && t.offsetParent !== null); }
  function footHtml(v, inQuote) {
    if (_m.edit) {
      return (v.team ? '<button type="button" class="lcp-btn danger-txt" data-lcp-act="delete">🗑 チームの型をやめる</button>' : '') +
        '<span class="lcp-sp"></span><button type="button" class="lcp-btn" data-lcp-act="cancel-edit">やめる</button>' +
        `<button type="button" class="lcp-btn pri" data-lcp-act="save">✓ ${v.team ? 'この内容で型を保存' : 'チームの型として保存'}</button>`;
    }
    const can = !!_me();
    return (can && v.items.length ? `<button type="button" class="lcp-btn txt" data-lcp-act="edit">${v.team ? '✎ 型を直す' : '✓ チームの型として保存…'}</button>` : '') +
      '<span class="lcp-sp"></span><button type="button" class="lcp-btn" data-lcp-act="close">閉じる</button>' +
      (inQuote && v.items.length ? '<button type="button" class="lcp-btn pri" data-lcp-act="insert-sel">＋ 選んだ項目を入れる</button>' : '');
  }
  function syncFoot() {
    const ov = $('lcpModal'); if (!ov) return;
    const n = ov.querySelectorAll('.lcp-chk:checked').length;
    const b = ov.querySelector('[data-lcp-act="insert-sel"]');
    if (b) { b.textContent = `＋ 選んだ ${n} 項目を入れる`; b.disabled = !n; }
    const s = ov.querySelector('[data-lcp-act="save"]');
    if (s) s.disabled = !n;
  }
  function pickedItems() {
    const ov = $('lcpModal'); if (!ov || !_m) return [];
    const out = [];
    ov.querySelectorAll('.lcp-chk').forEach(ch => {
      if (!ch.checked) return;
      const it = Object.assign({}, _m.v.items[+ch.dataset.i]);
      const inp = ov.querySelector(`.lcp-pp-in[data-i="${ch.dataset.i}"]`);
      if (inp) it.pp = num(inp.value);
      out.push(it);
    });
    return out;
  }
  async function onModalClick(e) {
    const b = e.target.closest && e.target.closest('[data-lcp-act]'); if (!b || !_m) return;
    const act = b.dataset.lcpAct;
    if (act === 'close') return closeModal();
    if (act === 'edit') { _m.edit = true; return renderModal(); }
    if (act === 'cancel-edit') { _m.edit = false; return renderModal(); }
    if (act === 'use-drift') {
      const i = +b.dataset.i;
      if (!_m.edit) { _m.edit = true; renderModal(); }
      const inp = $('lcpModal').querySelector(`.lcp-pp-in[data-i="${i}"]`);
      const it = _m.v.items[i];
      if (inp && it && it.drift) { inp.value = it.drift.pp; inp.classList.add('is-changed'); inp.focus(); }
      return;
    }
    if (act === 'insert-sel') { const n = insertItems(_m.gk, _m.typed, pickedItems()); if (n) closeModal(); return; }
    if (act === 'save') return saveTeam();
    if (act === 'delete') return deleteTeam();
  }
  async function saveTeam() {
    const db = _db(); const me = _me();
    if (!db || !me) { toast('⚠ ログインすると保存できます', 'warn'); return; }
    const items = pickedItems().map(i => ({ nm: i.nm, un: i.un || '', pc: i.pc || 'JPY', pp: i.pp, cat: i.cat || CAT_OF[_m.v.dir], k: i.k || 0 }));
    if (!items.length) return;
    const v = _m.v;
    const row = { direction: v.dir, carrier: v.carrier, port: v.port, items, updated_by: me, updated_at: new Date().toISOString() };
    let res;
    try {
      if (v.team && v.team.id) res = await db.from(TABLE).update(row).eq('id', v.team.id);
      else res = await db.from(TABLE).insert(Object.assign({ created_by: me }, row));
    } catch (err) { res = { error: err }; }
    if (res && res.error) {
      const msg = String(res.error.message || res.error);
      toast(/does not exist|relation|schema cache/i.test(msg) ? '⚠ 型を保存する表がまだありません（管理者に SQL の適用を頼んでください）' : '⚠ 保存できませんでした：' + msg, 'warn');
      return;
    }
    await loadTeam(true);
    toast(`✓ ${placeLabel(v)} を${v.team ? '更新' : 'チームの型にしました'}（${items.length} 項目）`);
    _m.edit = false; renderModal(); refresh(true); renderList();
  }
  async function deleteTeam() {
    const v = _m && _m.v; if (!v || !v.team) return;
    const ok = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: 'チームの型をやめますか？', lines: [`${placeLabel(v)} の${DIR_LABEL[v.dir]}ローカルチャージの「チームの型」を消します。`, '過去の見積から数えた「自動の型」は、これまでどおり出ます。'], okLabel: 'やめる（消す）', cancelLabel: '残す', danger: true })
      : false;
    if (!ok) return;
    const db = _db(); if (!db) return;
    const res = await db.from(TABLE).delete().eq('id', v.team.id);
    if (res && res.error) { toast('⚠ 消せませんでした：' + (res.error.message || res.error), 'warn'); return; }
    await loadTeam(true);
    toast(`🗑 ${placeLabel(v)} のチームの型をやめました`);
    _m.edit = false; renderModal(); refresh(true); renderList();
  }

  // ---------- ③ 諸チャージ管理の一覧 ----------
  let _listDir = 'export';
  function listViews(dir) {
    const A = agg();
    const keys = new Set();
    A.groups.forEach((g, gk) => { if (g.dir === dir) keys.add(gk); });
    (_team || []).forEach(t => { if (t.direction === dir) keys.add(teamKey(t)); });
    const order = { team: 0, auto: 1, grow: 2 };
    return Array.from(keys).map(view).filter(v => v.state !== 'grow' || v.n > 0)
      .sort((a, b) => (order[a.state] - order[b.state]) || (b.n - a.n) || placeLabel(a).localeCompare(placeLabel(b)));
  }
  async function openList() {
    closeList();
    const ov = document.createElement('div');
    ov.id = 'lcpListModal'; ov.className = 'lcp-overlay';
    ov.innerHTML = '<div class="lcp-modal lcp-modal-wide" role="dialog" aria-modal="true" aria-labelledby="lcpListTitle">' +
      '<div class="lcp-mh"><h3 class="lcp-mt" id="lcpListTitle">🧩 ローカルチャージの型（船会社 × 港）</h3><button type="button" class="lcp-x" data-lcp-l="close" aria-label="閉じる">✕</button></div>' +
      '<div class="lcp-mb"><div class="lcp-tabs" role="tablist"><button type="button" class="lcp-tab" data-lcp-l="dir" data-dir="export">📤 輸出（積み港）</button><button type="button" class="lcp-tab" data-lcp-l="dir" data-dir="import">📥 輸入（揚げ港）</button></div>' +
      '<div id="lcpListBody" class="lcp-list"><p class="lcp-empty">過去の見積を読み込み中…</p></div>' +
      `<p class="lcp-hint">チームの過去の見積から数えています。同じ船会社 × 港の見積が ${MIN_CASES} 件（コピーは 1 件）たまると自動の型になり、［✓ チームの型として保存］で決まった型にできます。対象は海上運賃の行に出てくる船会社だけです。</p></div>` +
      '<div class="lcp-mf"><span class="lcp-sp"></span><button type="button" class="lcp-btn" data-lcp-l="close">閉じる</button></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', e => { ov._downOut = e.target === ov; });
    ov.addEventListener('click', e => {
      if (e.target === ov && ov._downOut) return closeList();
      const b = e.target.closest && e.target.closest('[data-lcp-l]'); if (!b) return;
      if (b.dataset.lcpL === 'close') return closeList();
      if (b.dataset.lcpL === 'dir') { _listDir = b.dataset.dir; return renderList(); }
      if (b.dataset.lcpL === 'open') return openModal(b.dataset.gk, null);
    });
    ov.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('lcpModal')) closeList(); });
    renderList();
    if (!_me()) { $('lcpListBody').innerHTML = '<p class="lcp-empty">ログインすると、チームの過去の見積から型を数えます。</p>'; return; }
    await Promise.all([ensureLoaded(), loadTeam()]);
    renderList();
  }
  function closeList() { const ov = $('lcpListModal'); if (ov) ov.remove(); }
  function renderList() {
    const ov = $('lcpListModal'); if (!ov) return;
    ov.querySelectorAll('.lcp-tab').forEach(t => { const on = t.dataset.dir === _listDir; t.classList.toggle('is-on', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); });
    const body = $('lcpListBody'); if (!body) return;
    if (!_presets) return;
    const list = listViews(_listDir);
    if (!list.length) { body.innerHTML = '<p class="lcp-empty">まだ型はありません。明細のサブコンに船会社、カテゴリに「' + DIR_LABEL[_listDir] + 'ローカルチャージ」を入れた見積がたまると出てきます。</p>'; return; }
    const st = v => v.state === 'team' ? '<span class="lcp-chip team">✓ チーム</span>' : v.state === 'auto' ? '<span class="lcp-chip auto">🤖 自動</span>' : '<span class="lcp-chip grow">🌱 育成中</span>';
    body.innerHTML = '<div class="lcp-lrow lcp-lhd"><span>型</span><span>状態</span><span>項目</span><span>見積</span><span></span></div>' + list.map(v => {
      const meter = v.state === 'grow' ? ` <span class="lcp-meter" title="あと ${Math.max(0, MIN_CASES - v.n)} 件で型になります">${Array.from({ length: MIN_CASES }, (_, i) => `<i class="${i < v.n ? 'on' : ''}"></i>`).join('')}</span>` : '';
      const items = v.state === 'grow' ? '—' : `${v.items.filter(i => i.always).length} 項目`;
      return `<div class="lcp-lrow"><span class="lcp-lname"><b>${esc(placeLabel(v))}</b></span><span>${st(v)}</span><span>${items}</span>` +
        `<span>${v.n} 件${meter}${v.drift ? ` <span class="lcp-warn">⚠ 単価のずれ ${v.drift}</span>` : ''}</span>` +
        `<button type="button" class="lcp-btn" data-lcp-l="open" data-gk="${esc(v.gk)}">開く</button></div>`;
    }).join('') + (_teamMissing ? '<p class="lcp-warn">⚠ チームの型を保存する表がまだありません（SQL の適用が必要です）。自動の型は見られます。</p>' : '');
  }
  function ensureListButton() {
    if ($('lcpOpenListBtn')) return;
    const right = document.querySelector('#tab-local-charges .lc-topbar-right'); if (!right) return;
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'lcpOpenListBtn'; b.className = 'lc-variant-btn';
    b.textContent = '🧩 ローカルチャージの型';
    b.title = '船会社 × 港ごとのローカルチャージの型（過去の見積から自動・チームで登録）';
    b.addEventListener('click', openList);
    const add = right.querySelector('.lc-add-btn');
    right.insertBefore(b, add || null);
  }

  // ---------- 入力が変わったら描き直す ----------
  let _sig = '', _t = null;
  function sig() {
    return [val('cond-direction'), val('cond-mode'), val('z2Pol'), val('z2Pod'), val('z2Carrier'), val('z2-routes-data'),
      typeof window.cloudLoadedId === 'function' ? String(window.cloudLoadedId() || '') : '',
      Array.from(inTableSet()).sort().join(','), document.querySelectorAll('#tableBody tr').length].join('#');
  }
  function signedIn() { return !(typeof window.quoteCloudUser === 'function' && !window.quoteCloudUser()); }
  function refresh(force) {
    const s = sig();
    if (!force && s === _sig) return;
    _sig = s;
    if (!signedIn()) { const bar = $('lcpBar'); if (bar) bar.hidden = true; return; }
    if (!legsOf(val('cond-direction')).length) { const bar = $('lcpBar'); if (bar) bar.hidden = true; return; }
    if (_presets) renderBar();
    Promise.all([ensureLoaded(), loadTeam()]).then(() => renderBar());
  }
  function later() { clearTimeout(_t); _t = setTimeout(() => refresh(false), 400); }
  ['input', 'change', 'click'].forEach(ev => document.addEventListener(ev, e => {
    const t = e.target;
    if (t && t.closest && (t.closest('#section-cond') || t.closest('#tableBody'))) later();
  }, true));
  setInterval(() => { if (!document.hidden) { refresh(false); ensureListButton(); } }, 3000);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensureListButton); else ensureListButton();

  Object.assign(window, {
    lcpRefresh: () => refresh(true),
    lcpOpenList: openList,
    lcpOpen: (gk, typed) => openModal(gk, typed),
    // 試験用
    lcpAggregate: (list, skipId) => aggregate(list || [], skipId),
    lcpSetPresets: list => { _presets = list; _loadedAt = Date.now(); _agg = null; refresh(true); },
    lcpView: gk => view(gk),
    lcpCombos: () => currentCombos(),
  });
})();
