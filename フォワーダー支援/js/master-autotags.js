/* master-autotags.js — お客様・サブコン・代理店の「🤖 自動のタグ」（2026-12）
 *
 * 業界ニュースの記事を会社の「ニュース」タブの候補に出すとき、社名の一致（industry-news.js articlesForCompany）に加えて、
 * その会社の「手がかりの言葉」でも記事を探す。手がかりは決まりで集めるだけ（AI は使わない・SQL 不要）。
 *
 * どこから集めるか
 *   ・手で入れたタグ（details.tags）……そのまま手がかりにする（🤖 ではない）
 *   ・見積（siFetchAllPresets）……お客様＝その会社の見積、サブコン・代理店＝明細やサブコン欄にその会社がある見積
 *       よく使う港（日本の港は除く・2 回以上）・相手の国（日本は除く・2 回以上）・品物（cond-cargo）・航空の見積（→「航空貨物」）
 *   ・過去の出荷記録（shpMatch）……港（POL/POD・日本は除く）・船会社（お客様のとき・2 回以上）
 *   ・マスターの欄……メイン商材・仕向国（メールの署名や見積から埋めた値も含む）・事業内容・特徴（ホームページから集めた値）
 *       事業内容・特徴・品物は、決まった言葉の一覧（GOODS）にある言葉だけを取り出す
 *   「日本」「東京」のようにどの記事にも出る言葉、2 文字未満の言葉、「一般貨物」などは使わない。
 *
 * 保存するのは「外した 🤖 タグ」だけ（details.autoTagOff＝'種類|言葉' の一覧・チームで共有）。🤖 タグそのものは開くたびに集め直す。
 * 出す場所：マスター詳細のタグ欄の下（お客様）・会社の「ニュース」タブの候補の上（どの種類でも）・お客様カード（見るだけ）。
 * 窓口：window.MAT = { collect(field, name) → Promise<[{k, t, kind, auto, src, code?}]>, off(field, name, k), on(field, name, k),
 *                     chipsHtml(list, field, name), reset(), GOODS }
 * 試験：scripts/design-tests/master-autotags-test.js
 */
(function () {
  'use strict';
  const FIELDS = new Set(['customer', 'sv', 'agent']);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info'); };
  const norm = (s) => String(s == null ? '' : s).normalize('NFKC').trim();

  // 事業内容・特徴・品物から取り出す言葉（記事の見出し・要点に出やすい品目・業種）。長い言葉を先に見る
  const GOODS = ['自動車部品', '中古車', '完成車', '自動車', '建設機械', '建機', '農業機械', '農機', '工作機械', '産業機械', '精密機器', '医療機器',
    '半導体', '電子部品', '家電', '化学品', '樹脂', 'プラスチック', '危険品', '鉄鋼', '鋼材', 'アルミ', 'スクラップ', '古紙', 'パルプ', '木材',
    '家具', '冷凍食品', '食品', '水産物', '青果', '農産物', '飲料', '日本酒', 'ワイン', 'ウイスキー', '医薬品', '化粧品', 'アパレル', '衣料品', '繊維',
    'タイヤ', 'ゴム', '蓄電池', 'バッテリー', 'リチウム', '太陽光パネル', '石油製品', '穀物', '飼料', '肥料', 'セメント', 'ガラス', '玩具',
    '美術品', '重量物', 'プラント', '越境EC', 'リーファー', '冷凍', '冷蔵'];
  const NG = new Set(['一般貨物', '一般', '雑貨', 'その他', 'サンプル', '貨物', 'fak', 'general', 'general cargo', 'cargo', '日本', '東京', '書類', '機械', '部品', '製品', '商品', '原料']);
  const okWord = (w) => { w = norm(w); return w.length >= 2 && w.length <= 16 && !NG.has(w.toLowerCase()) && !/^[\d\s.,]+$/.test(w); };
  const goodsIn = (txt) => { const s = norm(txt); const out = []; GOODS.forEach((g) => { if (s.includes(g) && !out.some((o) => o.includes(g))) out.push(g); }); return out; };

  function canonOf(field, v) {
    v = norm(v); if (!v) return '';
    if (typeof window.nameCanon === 'function') { try { return window.nameCanon(field, v) || v; } catch (e) { /* そのまま */ } }
    return v;
  }
  const same = (field, a, b) => {
    if (!a || !b) return false;
    if (typeof window.nameSame === 'function') { try { return window.nameSame(field, a, b); } catch (e) { /* 下へ */ } }
    return canonOf(field, a) === canonOf(field, b);
  };
  const portParts = (s) => String(s == null ? '' : s).split(/[,，、\/／;；\n]/).map((x) => norm(x).toUpperCase().replace(/[（(][^）)]*[）)]/g, ' ').replace(/(\s+PORT|港)$/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  function countryOf(port) {
    if (!port || typeof window.guessPortCountry !== 'function') return '';
    let g = ''; try { g = window.guessPortCountry(port) || ''; } catch (e) { g = ''; }
    if (!g && /-/.test(port)) { try { g = window.guessPortCountry(port.split('-').slice(1).join('-')) || ''; } catch (e) { g = ''; } }
    return String(g || '').toUpperCase();
  }
  function countryJa(code) {
    const f = typeof window.findCountry === 'function' ? window.findCountry(code) : null;
    return (f && f.ja) || '';
  }
  function countryCode(typed) {
    const s = norm(typed); if (!s) return '';
    const f = typeof window.findCountry === 'function' ? window.findCountry(s) : null;
    if (f && f.code) return String(f.code).toUpperCase();
    const m = /（([A-Z]{2})）$/.exec(s) || /^([A-Z]{2})$/.exec(s.toUpperCase());
    return m ? m[1] : '';
  }
  const bump = (m, k, n) => m.set(k, (m.get(k) || 0) + (n || 1));
  const top = (m, n, min) => [...m.entries()].filter((x) => x[1] >= (min || 1)).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'ja')).slice(0, n);

  async function presets() {
    if (typeof window.siFetchAllPresets !== 'function') return [];
    try { const l = await window.siFetchAllPresets(); return Array.isArray(l) ? l : []; } catch (e) { return []; }
  }
  async function ships(field, name) {
    if (typeof window.shpMatch !== 'function') return [];
    try { const l = await window.shpMatch(field, name); return Array.isArray(l) ? l.map((x) => x.r || x) : []; } catch (e) { return []; }
  }
  const fieldsOf = (p) => (p && p.data && p.data.fields) || {};
  const rowsOf = (p) => ((p && p.data && Array.isArray(p.data.rows)) ? p.data.rows : []).filter((r) => r && r._type === 'data' && Array.isArray(r.cells));
  function mineOf(field, name, list) {
    if (field === 'customer') return list.filter((p) => same('customer', p.customer || fieldsOf(p)['qf-customer'], name));
    return list.filter((p) => (Array.isArray(p.subcons) && p.subcons.some((s) => same(field, s, name))) || rowsOf(p).some((r) => same(field, r.cells[2], name)));
  }
  function quotePorts(p) {
    const f = fieldsOf(p), out = [];
    ['pol', 'pod'].forEach((side) => {
      const key = side === 'pod' ? 'Pod' : 'Pol';
      portParts(p[side]).forEach((x) => out.push(x));
      portParts(f['z2' + key]).forEach((x) => out.push(x));
      try { const rts = JSON.parse(f['z2-routes-data'] || '[]'); if (Array.isArray(rts)) rts.forEach((r) => portParts(r && r[side]).forEach((x) => out.push(x))); } catch (e) { /* 無視 */ }
    });
    return [...new Set(out)];
  }

  // ---------- 集める ----------
  const _cache = new Map();
  async function collect(field, name) {
    if (!FIELDS.has(field) || !norm(name)) return [];
    const key = field + '\x00' + name;
    const hit = _cache.get(key);
    if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.p;
    const p = build(field, name).catch(() => []);
    _cache.set(key, { at: Date.now(), p });
    return p;
  }
  async function build(field, name) {
    const rec = typeof window.mdGet === 'function' ? window.mdGet(field, name) : null;
    const det = (rec && rec.details) || {};
    const offs = new Set(Array.isArray(det.autoTagOff) ? det.autoTagOff : []);
    const out = [], seen = new Set();
    const add = (o) => {
      const t = norm(o.t); if (!okWord(t)) return;
      const k = o.kind + '|' + t;
      if (seen.has(k) || seen.has('tag|' + t)) return;
      seen.add(k); out.push(Object.assign({ k, t, auto: true }, o, { t }));
    };
    // 手で入れたタグ（🤖 ではない・外すのはタグ欄の ✕）
    (Array.isArray(det.tags) ? det.tags : []).forEach((t) => add({ kind: 'tag', t, auto: false, src: '手で入れたタグ' }));

    const [all, shp] = await Promise.all([presets(), ships(field, name)]);
    const mine = mineOf(field, name, all);
    const ports = new Map(), ctry = new Map(), goods = new Map(), goodsRaw = new Map(), carriers = new Map();
    let air = 0;
    mine.forEach((p) => {
      const f = fieldsOf(p);
      quotePorts(p).forEach((x) => { const c = countryOf(x); if (c === 'JP') return; bump(ports, x); if (c) bump(ctry, c); });
      const g = norm(f['cond-cargo']);
      if (g) { const gs = goodsIn(g); if (gs.length) gs.forEach((w) => bump(goods, w)); else if (g.length <= 12 && !/[。？?\d]/.test(g)) bump(goodsRaw, g); }
      if (/航空|AIR/i.test(String(f['cond-mode'] || '') + ' ' + String(p.mode || ''))) air++;
    });
    shp.forEach((r) => {
      [r.pol, r.pod].forEach((v) => portParts(v).forEach((x) => { const c = countryOf(x); if (c === 'JP') return; bump(ports, x); if (c) bump(ctry, c); }));
      if (field === 'customer' && r.carrier) bump(carriers, norm(r.carrier));
    });
    const nQ = mine.length, nS = shp.length;
    const from = (n) => (nQ ? '見積' + (nS ? '・出荷記録' : '') : '出荷記録') + 'で ' + n + ' 回';
    // 記事の港は日本語（釜山）が多いので、港名のプリセット（data/port-presets.js）の日本語名も添える
    const jaOf = (en) => { const hit = (window.PORT_PRESETS || []).find((x) => x.name === en || x.ja === en); return hit ? (hit.name === en ? hit.ja : hit.name) : ''; };
    top(ports, 6, 2).forEach(([t, n]) => add({ kind: 'port', t, alt: jaOf(t), src: 'よく使う港（' + from(n) + '）' }));
    top(ctry, 5, 2).forEach(([c, n]) => { const ja = countryJa(c); if (ja) add({ kind: 'country', t: ja, code: c, src: '取引のある国（' + from(n) + '）' }); });
    top(carriers, 3, 2).forEach(([t, n]) => add({ kind: 'carrier', t, src: 'よく使う船会社（出荷記録で ' + n + ' 回）' }));
    // 決まった言葉の品物は 1 件から・それ以外の書き方は 2 件以上（1 回だけの「書類」などを手がかりにしない）
    top(goods, 4, 1).concat(top(goodsRaw, 2, 2)).forEach(([t, n]) => add({ kind: 'goods', t, src: '見積の品物（' + n + ' 件）' }));
    if (air >= 2) add({ kind: 'topic', t: '航空貨物', src: '航空の見積（' + air + ' 件）' });

    // マスターの欄（メイン商材・仕向国・事業内容・特徴）
    const mg = norm(det.mainGoods);
    if (mg) {
      const gs = goodsIn(mg);
      gs.forEach((t) => add({ kind: 'goods', t, src: 'メイン商材' }));
      if (!gs.length) mg.split(/[、,，\/／・;；\n]/).map(norm).filter((x) => x.length <= 12).slice(0, 3).forEach((t) => add({ kind: 'goods', t, src: 'メイン商材' }));
    }
    norm(det.destCountry).split(/[、,，\/／;；\n]/).map(countryCode).filter((c) => c && c !== 'JP').slice(0, 4)
      .forEach((c) => { const ja = countryJa(c); if (ja) add({ kind: 'country', t: ja, code: c, src: '仕向国/輸入国' }); });
    const biz = [det.business, det.features].map(norm).filter(Boolean).join('\n');
    if (biz) goodsIn(biz).slice(0, 5).forEach((t) => add({ kind: 'goods', t, src: det.webProfile ? '事業内容・特徴（ホームページから）' : '事業内容・特徴' }));

    return out.filter((x) => !x.auto || !offs.has(x.k));
  }

  // ---------- 外す・戻す（details.autoTagOff・チームで共有） ----------
  async function setOff(field, name, k, on) {
    if (typeof window.mdGet !== 'function' || typeof window.mdSave !== 'function') return false;
    const rec = window.mdGet(field, name);
    if (!rec) { toast('マスターに登録された会社だけ、🤖 タグを外せます', 'warn'); return false; }
    const prev = rec.details || {};
    const list = (Array.isArray(prev.autoTagOff) ? prev.autoTagOff : []).filter((x) => x !== k);
    if (on) list.push(k);
    const ok = await window.mdSave(field, name, Object.assign({}, prev, { autoTagOff: list.slice(-200) }));
    if (ok) { _cache.delete(field + '\x00' + name); fire(field, name); }
    return ok;
  }
  const _subs = new Set();
  const fire = (field, name) => _subs.forEach((f) => { try { f(field, name); } catch (e) { /* 次へ */ } });

  const KIND_IC = { port: '⚓', country: '🌏', carrier: '🚢', goods: '📦', topic: '✈️', tag: '🏷️' };
  function chipsHtml(list, field, name) {
    const auto = (list || []).filter((x) => x.auto);
    if (!auto.length) return '';
    return '<div class="mat-row" data-mf="' + esc(field) + '" data-mv="' + esc(name) + '"><span class="mat-lbl" title="見積・出荷記録・マスターの欄（ホームページ・メールで埋めた値も）から自動で集めた言葉です。業界ニュースの候補を探すのに使います">🤖 自動のタグ</span>' +
      auto.map((x) => '<span class="mat-chip mat-' + esc(x.kind) + '" title="' + esc(x.src) + '">' + (KIND_IC[x.kind] || '') + ' ' + esc(x.t) + (x.alt ? '（' + esc(x.alt) + '）' : '') +
        '<button type="button" data-mat="off" data-k="' + esc(x.k) + '" aria-label="「' + esc(x.t) + '」を外す" title="外す（チームで覚えて、次から使いません）">✕</button></span>').join('') + '</div>';
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('[data-mat="off"]'); if (!b) return;
    const row = b.closest('.mat-row'); if (!row) return;
    e.preventDefault(); e.stopPropagation();
    b.disabled = true;
    const t = (b.parentElement && b.parentElement.textContent || '').replace(/✕$/, '').trim();
    const ok = await setOff(row.dataset.mf, row.dataset.mv, b.dataset.k, true);
    if (ok) { if (b.parentElement) b.parentElement.remove(); toast('🤖 タグ「' + t.replace(/^\S+\s/, '') + '」を外しました（次から記事探しに使いません）', 'success'); }
    else b.disabled = false;
  }, true);

  // ---------- マスター詳細のタグ欄の下に出す ----------
  async function mountDetail(field, name) {
    const modal = document.getElementById('mdDetailModal'); if (!modal) return;
    const tagBox = modal.querySelector('#md_tags');
    const wrap = tagBox && tagBox.closest('.master-detail-tags'); if (!wrap) return;
    const list = await collect(field, name);
    if (document.getElementById('mdDetailModal') !== modal) return;
    let slot = wrap.querySelector('.mat-slot');
    if (!slot) { slot = document.createElement('div'); slot.className = 'mat-slot'; wrap.appendChild(slot); }
    slot.innerHTML = chipsHtml(list, field, name);
  }
  function hook() {
    const orig = window.statsToggleMasterDetail;
    if (typeof orig !== 'function' || orig.__mat) return false;
    const w = function (field, value) {
      const r = orig.apply(this, arguments);
      try { if (FIELDS.has(field) && value) setTimeout(() => mountDetail(field, value), 0); } catch (e) { /* タグが出せなくても詳細は開く */ }
      return r;
    };
    Object.keys(orig).forEach((k) => { try { w[k] = orig[k]; } catch (e) { /* 無視 */ } });
    w.__mat = true; window.statsToggleMasterDetail = w; return true;
  }
  if (!hook()) window.addEventListener('load', hook);
  window.addEventListener('load', () => setTimeout(hook, 0));

  window.MAT = {
    collect, chipsHtml, GOODS, KIND_IC,
    off: (f, n, k) => setOff(f, n, k, true),
    on: (f, n, k) => setOff(f, n, k, false),
    onChange: (fn) => { _subs.add(fn); return () => _subs.delete(fn); },
    reset: () => _cache.clear(),
    mountDetail,
  };
})();
