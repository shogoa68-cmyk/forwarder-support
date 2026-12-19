/* master-grow.js — マスターを見積とメールから育てる（2026-12）
 *
 * お客様・サブコン・代理店のマスター詳細を開くと、上に「💡 見積・メールから埋められる候補 N件」を出す。
 *   ・対象は「空いている欄」と「まだいない担当者」だけ。今の値は書き換えない。
 *   ・［入れる］＝詳細の入力欄に入れるだけ（いつもの［💾 保存］で反映）。［いらない］＝チームで覚えて次から出さない
 *     （details.growSkip に候補の印を残す・SQL 不要）。
 *   ・AI は使わない。数えるだけ・決まりで読むだけ。
 *
 * どこから拾うか
 *   見積（quote_presets・subcon-insert.js の siFetchAllPresets＝5 分間使い回し）
 *     お客様：見積の「ご担当者」→ 担当者／貨物（cond-cargo）→ メイン商材／相手の国（輸出は POD・輸入は POL）→ 仕向国/輸入国
 *             輸出入・輸送モード・貿易条件のくせ → 傾向
 *     サブコン・代理店：明細のカテゴリ（通関・海上運賃・航空運賃・海外作業・保険）→ サブコン種別、
 *             船会社・海外の役の明細の相手の国 → 得意エリア
 *   メール（ops_chat の届いたメール・5 分間使い回し）
 *     その会社の担当者のアドレス・同じドメイン（gmail.com などは除く）・ウェブサイトのドメインから届いたメールの署名を、
 *     master-card.js の「✍️ 署名から追加」と同じ決まり（mcParseSignature）で読む
 *     → 担当者の空いている欄（電話・部署・役職・所在地・英語表記）／まだいない担当者の追加／会社の住所・ウェブサイト・英語名称
 *
 * 窓口：window.mgCandidates(field, value)＝候補の一覧（試験用）、window.mgSigOf(body)＝本文から署名の部分
 * 試験：scripts/design-tests/master-grow-test.js
 */
(function () {
  'use strict';
  const FIELDS = new Set(['customer', 'sv', 'agent']);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info'); };
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const norm = (s) => String(s == null ? '' : s).normalize('NFKC').trim();
  const normName = (s) => norm(s).replace(/\s+/g, '').replace(/(様|さま|殿|御中)$/, '').toLowerCase();
  const normAddr = (a) => { const m = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/.exec(String(a || '')); return m ? m[0].toLowerCase() : ''; };
  const domOf = (a) => { const m = /@([^@\s>]+)$/.exec(normAddr(a)); return m ? m[1] : ''; };
  const isFree = (d) => !d || !!(window.OpsSender && window.OpsSender.FREE && window.OpsSender.FREE.has(d));
  const webDom = (u) => { const m = /^(?:https?:\/\/)?(?:www\.)?([^\/\s:?#]+)/i.exec(String(u || '').trim()); return m ? m[1].toLowerCase() : ''; };
  const dt = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate(); };

  // ---------- 名前のそろえ方（別名で入っていても同じ会社として数える） ----------
  function canonOf(field, v) {
    v = norm(v); if (!v) return '';
    if (typeof window.nameCanon === 'function') { try { return window.nameCanon(field, v) || v; } catch (e) { /* そのまま */ } }
    return v;
  }
  function sameCo(field, raw, value) {
    const v = norm(raw); if (!v) return false;
    if (v === value) return true;
    const fs = field === 'customer' ? ['customer'] : ['sv', 'agent'];
    return fs.some((f) => canonOf(f, v) === value);
  }

  // ---------- 見積 ----------
  let _presets = null, _presetsAt = 0, _presetsLoading = null;
  async function loadPresets() {
    if (_presets && Date.now() - _presetsAt < 5 * 60 * 1000) return _presets;
    if (_presetsLoading) return _presetsLoading;
    _presetsLoading = (async () => {
      try {
        if (typeof window.siFetchAllPresets === 'function') {
          const l = await window.siFetchAllPresets();
          if (Array.isArray(l)) { _presets = l; _presetsAt = Date.now(); }
        }
      } catch (e) { /* 見積が読めなくてもメールの候補は出す */ }
      _presetsLoading = null;
      return _presets || [];
    })();
    return _presetsLoading;
  }
  const portParts = (s) => String(s == null ? '' : s).split(/[,，、\/／;；\n]/).map((x) => norm(x).toUpperCase().replace(/[（(][^）)]*[）)]/g, ' ').replace(/(\s+PORT|港)$/g, '').trim()).filter(Boolean);
  function countryOf(port, typed) {
    const fc = window.findCountry;
    if (typed && typeof fc === 'function') { const c = fc(String(typed)); if (c) return c.code; }
    if (port && typeof window.guessPortCountry === 'function') { const g = window.guessPortCountry(port); if (g) return g; }
    // 「YUL-モントリオール…」のような空港コードつきの名前は、後ろの名前でもう一度
    if (port && /-/.test(port) && typeof window.guessPortCountry === 'function') { const g = window.guessPortCountry(port.split('-').slice(1).join('-')); if (g) return g; }
    return '';
  }
  function sideCountries(p, side) {   // side＝'pod'｜'pol'
    const f = (p.data && p.data.fields) || {};
    const key = side === 'pod' ? 'Pod' : 'Pol';
    const ports = [];
    portParts(p[side]).forEach((x) => ports.push(x));
    portParts(f['z2' + key]).forEach((x) => ports.push(x));
    try { const rts = JSON.parse(f['z2-routes-data'] || '[]'); if (Array.isArray(rts)) rts.forEach((r) => portParts(r && r[side]).forEach((x) => ports.push(x))); } catch (e) { /* 無視 */ }
    const out = new Set();
    const typed = countryOf('', f['z2' + key + 'Country']); if (typed) out.add(typed);
    ports.forEach((x) => { const c = countryOf(x, ''); if (c) out.add(c); });
    return [...out];
  }
  const dirOf = (p) => String(((p.data && p.data.fields) || {})['cond-direction'] || '').split('_')[0];
  // 相手の国：輸出は仕向地（POD）、輸入は積み地（POL）。日本は除く
  const otherCountries = (p) => (dirOf(p) === 'import' ? sideCountries(p, 'pol') : sideCountries(p, 'pod')).filter((c) => c !== 'JP');
  const cName = (code) => (typeof window.countryJa === 'function' ? window.countryJa(code) : code);
  function top(map, n) { return [...map.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'ja')).slice(0, n); }
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);

  // カテゴリ → サブコン種別（行の役から言える種別だけ）
  function typeOfRow(cat, mode) {
    const c = String(cat || '');
    if (c === 'customs-export' || c === 'customs-import') return '通関業者';
    if (c === 'air') return 'AIR CARRIER';
    if (c === 'ocean') { if (/FCL/i.test(mode)) return 'FCL CARRIER'; if (/LCL/i.test(mode)) return 'LCL CARRIER'; if (/RORO/i.test(mode)) return 'RORO CARRIER'; return ''; }
    if (c === 'overseas') return '海外代理店';
    if (c === 'insurance') return '保険会社';
    return '';
  }
  // 得意エリアに数える役（船会社・海外の役）
  function areaRole(cat, dir) {
    const c = String(cat || '');
    if (c === 'ocean' || c === 'air' || c === 'surcharge' || c === 'overseas') return true;
    if (dir !== 'import' && (c === 'import-local' || c === 'customs-import')) return true;
    return false;
  }
  function splitPersons(s) {
    return String(s || '').split(/[、,，\/／;；]|\s{2,}|・(?=\S{2,})/).map((x) => norm(x).replace(/\s*(様|さま|殿)$/, '').trim())
      .filter((x) => x.length >= 2 && x.length <= 24 && !/@|株式会社|有限会社|御中|担当者?$|^各位$/.test(x));
  }

  function fromQuotes(field, value, details, presets) {
    const out = [];
    const mine = [];
    const rowsOf = (p) => ((p.data && Array.isArray(p.data.rows)) ? p.data.rows : []).filter((r) => r && r._type === 'data' && Array.isArray(r.cells));
    if (field === 'customer') {
      presets.forEach((p) => { if (sameCo('customer', p.customer || ((p.data && p.data.fields) || {})['qf-customer'], value)) mine.push(p); });
      if (!mine.length) return out;
      const src = (n) => '📄 見積 ' + n + '件から';
      // 担当者（見積の「ご担当者」）
      const have = new Set((typeof window.mdContactsOf === 'function' ? window.mdContactsOf(details) : (details.contacts || [])).map((c) => normName(c && c.name)).filter(Boolean));
      const persons = new Map();
      mine.forEach((p) => splitPersons(p.person || ((p.data && p.data.fields) || {})['qf-person']).forEach((n) => bump(persons, n)));
      top(persons, 6).forEach(([n, k]) => {
        if (have.has(normName(n))) return;
        out.push({ kind: 'contact', id: 'c|' + normName(n), label: '担当者を追加', contact: { name: n }, text: n, src: src(k) });
      });
      // メイン商材
      if (!norm(details.mainGoods)) {
        const g = new Map();
        mine.forEach((p) => { const v = norm(((p.data && p.data.fields) || {})['cond-cargo']); if (v && v.length <= 30 && !/[。？?]/.test(v)) bump(g, v); });
        const t = top(g, 3);
        if (t.length) out.push({ kind: 'field', key: 'mainGoods', id: 'f|mainGoods', label: 'メイン商材', value: t.map((x) => x[0]).join('、'), src: src(t.reduce((a, x) => a + x[1], 0)) });
      }
      // 仕向国/輸入国（相手の国）
      if (!norm(details.destCountry)) {
        const cs = new Map(); let n = 0;
        mine.forEach((p) => { const l = otherCountries(p); if (l.length) n++; l.forEach((c) => bump(cs, c)); });
        const t = top(cs, 3);
        if (t.length) out.push({ kind: 'field', key: 'destCountry', id: 'f|destCountry', label: '仕向国/輸入国', value: t.map((x) => cName(x[0])).join('、'), src: src(n) });
      }
      // 傾向（2 件以上のときだけ）
      if (!norm(details.tendency) && mine.length >= 2) {
        const parts = [];
        const dirs = new Map(), modes = new Map(), incos = new Map();
        mine.forEach((p) => {
          const f = (p.data && p.data.fields) || {};
          const d = dirOf(p); if (d) bump(dirs, d);
          const m = norm(p.transport_mode || f['cond-mode']).replace(/[（(]\s*(.+?)\s*[）)]/, ' $1').replace(/^航空 AIR$/i, '航空'); if (m) bump(modes, m);
          const ic = norm(f['cond-incoterms']).split(/[（(\s]/)[0]; if (ic && ic !== '設定なし') bump(incos, ic);
        });
        const lead = (m, total, word) => { const t = top(m, 1)[0]; return t && t[1] / total >= 0.6 ? word(t[0]) : ''; };
        const dTot = [...dirs.values()].reduce((a, b) => a + b, 0);
        if (dTot) parts.push(lead(dirs, dTot, (d) => (d === 'import' ? '輸入が中心' : '輸出が中心')) || '輸出・輸入どちらも');
        const mTot = [...modes.values()].reduce((a, b) => a + b, 0);
        if (mTot) { const s = lead(modes, mTot, (m) => m + ' が中心'); if (s) parts.push(s); }
        const iTot = [...incos.values()].reduce((a, b) => a + b, 0);
        if (iTot >= 2) { const s = lead(incos, iTot, (i) => '貿易条件は ' + i + ' が多い'); if (s) parts.push(s); }
        if (parts.length) out.push({ kind: 'field', key: 'tendency', id: 'f|tendency', label: '傾向', value: parts.join('・'), src: src(mine.length) });
      }
      return out;
    }
    // サブコン・代理店：明細の行で使われている所
    const types = new Map(), areas = new Map(), qTypes = new Map(), qAreas = new Map();
    presets.forEach((p) => {
      const f = (p.data && p.data.fields) || {};
      const mode = norm(p.transport_mode || f['cond-mode']), dir = dirOf(p);
      const tSeen = new Set(), aSeen = new Set();
      rowsOf(p).forEach((r) => {
        if (!sameCo(field, r.cells[2], value)) return;
        const t = typeOfRow(r.cells[1], mode); if (t) tSeen.add(t);
        if (field !== 'customer' && areaRole(r.cells[1], dir)) otherCountries(p).forEach((c) => aSeen.add(c));
      });
      tSeen.forEach((t) => bump(qTypes, t));
      aSeen.forEach((c) => bump(qAreas, c));
    });
    if (field === 'sv') {
      const have = new Set(Array.isArray(details.svTypes) ? details.svTypes : []);
      // 「船会社代理店」などで登録してあれば、CARRIER は出さない（代理店を船会社と取り違えない）
      const agentLike = [...have].some((t) => /代理店/.test(t));
      top(qTypes, 4).forEach(([t, k]) => {
        if (have.has(t) || (agentLike && /CARRIER/.test(t))) return;
        out.push({ kind: 'tag', key: 'svTypes', id: 't|' + t, label: 'サブコン種別', value: t, text: t, src: '📄 見積 ' + k + '件の明細から' });
      });
    }
    const curAreas = Array.isArray(details.areas) ? details.areas : [];
    top(qAreas, 5).forEach(([c, k]) => {
      if (typeof window.areaCovers === 'function' ? window.areaCovers(curAreas, c) : curAreas.includes(c)) return;
      out.push({ kind: 'area', key: 'areas', id: 'a|' + c, label: '得意エリア', value: c, text: cName(c), src: '📄 見積 ' + k + '件の明細から' });
    });
    return out;
  }

  // ---------- メール ----------
  let _mails = null, _mailsAt = 0, _mailsLoading = null;
  async function loadMails() {
    if (_mails && Date.now() - _mailsAt < 5 * 60 * 1000) return _mails;
    if (_mailsLoading) return _mailsLoading;
    _mailsLoading = (async () => {
      try {
        const c = client();
        if (c) {
          const r = await c.from('ops_chat').select('mail,body,created_at').eq('kind', 'mail').order('created_at', { ascending: false }).limit(2000);
          if (!r.error && Array.isArray(r.data)) { _mails = r.data; _mailsAt = Date.now(); }
        }
      } catch (e) { /* チャットが無い環境では出さない */ }
      _mailsLoading = null;
      return _mails || [];
    })();
    return _mailsLoading;
  }
  // 本文のいちばん下から署名の部分を取り出す（ops-mail-in の cutSignature と同じ見つけ方）
  const SIG_SEP = /^\s*([-―─━=＝_＿*＊~〜・■□◆◇]{3,}|--)\s*$/;
  const SIG_CONTACT = /^\s*(tel|fax|mobile|mob|phone|cell|e-?mail|mail|〒|t\s*[:：.]|m\s*[:：.]|f\s*[:：.]|address|add\s*[:：]|住所|電話|携帯|direct|内線|url|web|https?:)/i;
  const SIG_REGARDS = /^\s*(((best|kind|warm|with\s+best|many)\s+)?(regards|wishes)|sincerely( yours)?|yours (sincerely|faithfully|truly)|thanks? (and|&) (best )?regards|br|b\.r\.|cheers|rgds)\s*[,.!]?\s*$/i;
  function sigOf(body) {
    const L = String(body || '').replace(/\r\n?/g, '\n').replace(/\n（署名は省きました）\s*$/, '').split('\n');
    let end = L.length; while (end > 0 && !L[end - 1].trim()) end--;
    const from = Math.max(0, end - 25);
    for (let i = from; i < end; i++) {
      const l = L[i];
      if (SIG_REGARDS.test(l)) return L.slice(i + 1, end).join('\n');
      if (SIG_SEP.test(l) || SIG_CONTACT.test(l)) {
        let k = i, n = 0;
        while (k > 0 && n < 4) {
          const p = L[k - 1].trim();
          if (!p || p.length > 40 || /[。？?！!]$|です|ます|ください|下さい|お願い/.test(p) || SIG_REGARDS.test(p)) break;
          k--; n++;
        }
        return L.slice(k, end).join('\n');
      }
    }
    return '';
  }
  // 担当者の空欄に入れる欄（署名の住所は会社の住所として別に出すので、担当者の「所在地」には入れない）
  const CFIELDS = [['dept', '部署'], ['title', '役職'], ['phone', '電話'], ['other', 'その他'], ['nameEn', '英語表記'], ['furigana', 'ふりがな']];
  function fromMails(field, value, details, mails) {
    const out = [];
    const contacts = (typeof window.mdContactsOf === 'function' ? window.mdContactsOf(details) : (details.contacts || []));
    const byMail = new Map(); contacts.forEach((c) => { const a = normAddr(c && c.email); if (a) byMail.set(a, c); });
    const doms = new Set();
    byMail.forEach((_, a) => { const d = domOf(a); if (!isFree(d)) doms.add(d); });
    const wd = webDom(details.website); if (wd && !isFree(wd)) doms.add(wd);
    // 自社のドメインは除く（自分たちのメールを相手の会社の人と取り違えない）
    const own = String((window.CLOUD_CONFIG || {}).opsMailDomain || '').toLowerCase();
    if (own) doms.delete(own);
    if (!byMail.size && !doms.size) return out;
    // 差出人ごとに、署名の読めたいちばん新しいメール
    const per = new Map();
    mails.forEach((m) => {
      const ml = m.mail || {}; const a = normAddr(ml.from); if (!a) return;
      if (!byMail.has(a) && !doms.has(domOf(a))) return;
      const sig = sigOf(m.body);
      const p = sig && typeof window.mcParseSignature === 'function' ? window.mcParseSignature(sig) : null;
      const cur = per.get(a);
      const good = !!(p && (p.phone || p.mobile || p.dept || p.title || p.address));
      if (!cur || (!cur.good && good)) per.set(a, { addr: a, name: norm(ml.name), at: m.created_at, p, good });
    });
    const co = { location: new Map(), url: new Map(), en: new Map() };
    per.forEach((x) => {
      const src = '✉ ' + (dt(x.at) ? dt(x.at) + ' の' : '') + 'メール' + (x.good ? 'の署名' : '') + 'から';
      const c = x.p && typeof window.mcToContact === 'function' ? window.mcToContact(x.p) : {};
      c.email = x.addr;
      if (!c.name) c.name = x.name && !/@/.test(x.name) ? x.name : '';
      const had = byMail.get(x.addr);
      if (had) {
        // 登録済みの担当者：空いている欄だけ
        const fill = {};
        CFIELDS.forEach(([k]) => { if (c[k] && !norm(had[k])) fill[k] = c[k]; });
        if (Object.keys(fill).length) {
          out.push({ kind: 'contactFill', id: 'u|' + x.addr + '|' + Object.keys(fill).sort().join(','), label: '担当者の空欄を埋める', email: x.addr, fill,
            text: (norm(had.name) || x.addr) + '：' + CFIELDS.filter(([k]) => fill[k]).map(([k, l]) => l + ' ' + fill[k]).join('・'), src });
        }
      } else {
        const sameName = c.name && contacts.some((h) => normName(h && h.name) === normName(c.name));
        if (!sameName) out.push({ kind: 'contact', id: 'c|' + x.addr, label: '担当者を追加', contact: c,
          text: [c.name || x.addr, c.name ? x.addr : '', c.dept, c.title, c.phone].filter(Boolean).join('・'), src });
      }
      if (x.p) {
        if (x.p.address) bump(co.location, x.p.address);
        if (x.p.url) bump(co.url, x.p.url);
        if (x.p.company && /^[\x20-\x7E]+$/.test(x.p.company)) bump(co.en, x.p.company);
      }
    });
    const add = (key, label, m) => {
      if (norm(details[key])) return;
      const t = top(m, 1)[0]; if (!t) return;
      out.push({ kind: 'field', key, id: 'f|' + key + '|' + t[0], label, value: t[0], src: '✉ メールの署名 ' + t[1] + '通から' });
    };
    add('location', field === 'customer' ? '所在地' : '住所（所在地）', co.location);
    add('website', 'ウェブサイト', co.url);
    add('enName', '英語名称', co.en);
    return out;
  }

  async function candidates(field, value) {
    if (!FIELDS.has(field) || !value) return [];
    const rec = typeof window.mdGet === 'function' ? window.mdGet(field, value) : null;
    const details = (rec && rec.details) || {};
    const [presets, mails] = await Promise.all([loadPresets(), loadMails()]);
    const list = fromQuotes(field, value, details, presets || []).concat(fromMails(field, value, details, mails || []));
    // 同じ人を見積とメールの両方から出さない（メールの方が中身が多いので残す）
    const seen = new Set(); const out = [];
    list.slice().sort((a, b) => (a.kind === 'contact' && /^✉/.test(a.src) ? -1 : 0) - (b.kind === 'contact' && /^✉/.test(b.src) ? -1 : 0)).forEach((c) => {
      if (c.kind === 'contact') { const k = normName(c.contact.name); if (k && seen.has(k)) return; if (k) seen.add(k); }
      if (c.kind === 'field' && out.some((o) => o.kind === 'field' && o.key === c.key)) return;
      out.push(c);
    });
    const skip = new Set(Array.isArray(details.growSkip) ? details.growSkip : []);
    const order = { contact: 0, contactFill: 1, field: 2, tag: 3, area: 4 };
    return out.filter((c) => !skip.has(c.id)).sort((a, b) => order[a.kind] - order[b.kind]);
  }

  // ---------- 詳細の入力欄へ入れる ----------
  const fire = (el) => { if (!el) return; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
  function showPanelOf(modal, el) {
    const pn = el && el.closest('.mt-panel');
    if (pn && pn.hidden) { const t = modal.querySelector('.mt-tab[data-mt="' + pn.dataset.mt + '"]'); if (t) t.click(); }
  }
  function flash(el) { if (!el) return; el.classList.remove('mg-flash'); void el.offsetWidth; el.classList.add('mg-flash'); try { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* 無視 */ } }
  const CLS = { name: 'name', furigana: 'furi', dept: 'dept', title: 'title', phone: 'phone', email: 'email', other: 'other', location: 'location', nameEn: 'nameen' };
  function apply(modal, c) {
    if (c.kind === 'field') {
      const el = modal.querySelector('#md_' + c.key); if (!el) return false;
      if (norm(el.value)) return false;   // 入力中に誰かが入れていたら、上書きしない
      el.value = c.value; fire(el); showPanelOf(modal, el); flash(el.closest('.master-detail-label') || el); return true;
    }
    if (c.kind === 'tag') {
      if (typeof window.statsAddTagPreset !== 'function' || !modal.querySelector('#md_' + c.key)) return false;
      window.statsAddTagPreset('md_' + c.key, c.value); const inp = modal.querySelector('#md_' + c.key + '_input'); if (inp) { inp.blur(); fire(inp); }
      const box = modal.querySelector('#md_' + c.key); showPanelOf(modal, box); flash(box); return true;
    }
    if (c.kind === 'area') {
      const box = modal.querySelector('#md_areas'); if (!box || typeof window.statsToggleArea !== 'function') return false;
      if (![...box.querySelectorAll('.stats-md-area-chip')].some((x) => x.dataset.area === c.value)) window.statsToggleArea('md_areas', c.value);
      fire(modal.querySelector('#md_areas_input')); showPanelOf(modal, box); flash(box); return true;
    }
    const wrap = modal.querySelector('#md_contacts'); if (!wrap) return false;
    const rows = [...wrap.querySelectorAll('.md-contact-row')];
    const val = (r, k) => { const i = r.querySelector('.md-contact-' + k); return i ? norm(i.value) : ''; };
    if (c.kind === 'contactFill') {
      const row = rows.find((r) => normAddr(val(r, 'email')) === c.email); if (!row) return false;
      Object.keys(c.fill).forEach((k) => { const i = row.querySelector('.md-contact-' + CLS[k]); if (i && !norm(i.value)) { i.value = c.fill[k]; fire(i); } });
      showPanelOf(modal, row); flash(row); return true;
    }
    // 担当者を追加：同じアドレス・氏名の行があれば空欄だけ、無ければ空の行か新しい行へ
    const ct = c.contact || {};
    let row = rows.find((r) => (ct.email && normAddr(val(r, 'email')) === normAddr(ct.email)) || (ct.name && normName(val(r, 'name')) === normName(ct.name)));
    if (!row) row = rows.find((r) => [...r.querySelectorAll('input')].every((i) => !i.value.trim()));
    if (!row) { if (typeof window.statsAddContactRow === 'function') window.statsAddContactRow('md_contacts'); row = wrap.querySelector('.md-contact-row:last-child'); }
    if (!row) return false;
    Object.keys(CLS).forEach((k) => { const i = row.querySelector('.md-contact-' + CLS[k]); if (i && ct[k] && !norm(i.value)) { i.value = ct[k]; fire(i); } });
    showPanelOf(modal, row); flash(row); return true;
  }

  // ［いらない］：チームで覚える（details.growSkip）。詳細の［保存］は知らない項目を引き継ぐので消えない
  async function skip(field, value, id) {
    const prev = ((typeof window.mdGet === 'function' && window.mdGet(field, value)) || {}).details || {};
    const list = (Array.isArray(prev.growSkip) ? prev.growSkip : []).filter((x) => x !== id).concat([id]).slice(-200);
    if (typeof window.mdSave !== 'function') return false;
    return window.mdSave(field, value, Object.assign({}, prev, { growSkip: list }));
  }

  // ---------- 詳細の上の箱 ----------
  const KIND_IC = { contact: '👤', contactFill: '👤', field: '📝', tag: '🏷', area: '🌏' };
  async function mount(field, value) {
    const modal = document.getElementById('mdDetailModal'); if (!modal || !FIELDS.has(field)) return;
    const form = modal.querySelector('.master-detail-form'); if (!form || modal.dataset.mg) return;
    modal.dataset.mg = '1';
    let box = modal.querySelector('.mg-box');
    if (!box) {
      box = document.createElement('div'); box.className = 'mg-box'; box.setAttribute('aria-live', 'polite');
      if (window.innerWidth <= 600) box.dataset.open = '0';   // スマホは畳んで始める（詳細の入力欄が下に押し出されないように）
      form.insertBefore(box, form.firstChild);   // いちばん上（基本情報の欄が長いので、下に置くと気づかれない）
    }
    box.innerHTML = '<div class="mg-head"><span class="mg-title">💡 見積・メールから埋められる候補を探しています…</span></div>';
    let list = [];
    try { list = await candidates(field, value); } catch (e) { list = []; }
    if (document.getElementById('mdDetailModal') !== modal) return;   // 探している間に閉じた・別の詳細を開いた
    render(modal, box, field, value, list);
  }
  function render(modal, box, field, value, list) {
    if (!list.length) { box.remove(); return; }
    const open = box.dataset.open !== '0';
    const SHOW = 6, more = box.dataset.more === '1';
    const rows = list.map((c, i) => `<li class="mg-item${!more && i >= SHOW ? ' mg-hidden' : ''}" data-i="${i}">` +
      `<span class="mg-ic">${KIND_IC[c.kind] || '💡'}</span>` +
      `<span class="mg-what">${esc(c.label)}</span>` +
      `<span class="mg-val">${esc(c.text != null ? c.text : c.value)}</span>` +
      `<span class="mg-src">${esc(c.src)}</span>` +
      `<span class="mg-acts"><button type="button" class="mg-add" data-mg="add" data-i="${i}">入れる</button>` +
      `<button type="button" class="mg-skip" data-mg="skip" data-i="${i}" title="この候補はチームで覚えて、次から出しません">いらない</button></span></li>`).join('');
    box.innerHTML = `<div class="mg-head"><button type="button" class="mg-toggle" data-mg="toggle" aria-expanded="${open}">💡 見積・メールから埋められる候補 <b>${list.length}</b>件 <span class="mg-caret">${open ? '▴' : '▾'}</span></button>` +
      (open ? `<button type="button" class="mg-all" data-mg="all">すべて入れる</button>` : '') + `</div>` +
      (open ? `<p class="mg-note">空いている欄とまだいない担当者だけです。今の値は書き換えません。［入れる］のあと［💾 保存］で反映されます。</p>` +
        `<ul class="mg-list">${rows}</ul>` + (list.length > SHOW && !more ? `<button type="button" class="mg-more" data-mg="more">ほか ${list.length - SHOW}件を見る</button>` : '') : '');
    box.onclick = async (e) => {
      const b = e.target.closest('[data-mg]'); if (!b) return;
      const a = b.dataset.mg, i = +b.dataset.i;
      if (a === 'toggle') { box.dataset.open = open ? '0' : '1'; render(modal, box, field, value, list); return; }
      if (a === 'more') { box.dataset.more = '1'; render(modal, box, field, value, list); return; }
      if (a === 'all') {
        let n = 0; list.forEach((c) => { if (apply(modal, c)) n++; });
        toast(n ? '💡 ' + n + '件を入れました（［💾 保存］で反映されます）' : '入れられる候補がありませんでした', n ? 'success' : 'warn');
        render(modal, box, field, value, []); return;
      }
      const c = list[i]; if (!c) return;
      if (a === 'add') {
        if (apply(modal, c)) toast('💡 ' + c.label + 'に入れました（［💾 保存］で反映されます）', 'success');
        else toast('入れられませんでした（もう入力されています）', 'warn');
      } else if (a === 'skip') {
        b.disabled = true;
        const ok = await skip(field, value, c.id);
        if (!ok) { b.disabled = false; return; }
        toast('この候補は次から出しません', 'info');
      }
      const rest = list.filter((_, k) => k !== i);
      render(modal, box, field, value, rest);
    };
  }

  function hook() {
    const orig = window.statsToggleMasterDetail;
    if (typeof orig !== 'function' || orig.__mg) return false;
    const w = function (field, value) {
      const r = orig.apply(this, arguments);
      try { if (FIELDS.has(field) && value) mount(field, value); } catch (e) { /* 候補が出せなくても詳細は開く */ }
      return r;
    };
    w.__mg = true; window.statsToggleMasterDetail = w; return true;
  }
  if (!hook()) window.addEventListener('load', hook);
  // ほかのファイルが後から包み直したときに備えて、読み込み後にもう一度
  window.addEventListener('load', () => setTimeout(hook, 0));

  window.mgCandidates = candidates;
  window.mgSigOf = sigOf;
  window.mgReset = () => { _presets = null; _mails = null; };
})();
