/* ============================================================
 * 👤 案件のチャットに届いたメールの「差出人はだれか」を判定する（2026-12・メール連携）
 *
 *   上から順に照らし合わせる（AI は使わない）
 *     ① 自社のメンバー（チームの名簿のアドレス）                         → role 'team'
 *     ② マスターの担当者のメール（お客様・サブコンの「担当者」）            → role 'contact'
 *     ③ 会社のドメイン（@ より後ろ）が、マスターの担当者のどれかと同じ      → role 'domain'
 *        ※ gmail.com など、だれでも使えるアドレスのドメインでは判定しない
 *     ④ 受け口が「知っている」とした人（信頼した差出人・前のやりとりの宛先）→ role 'thread'
 *     どれにも当たらない                                                    → role ''
 *   あわせて
 *     ・この案件の関係者か（案件のお客様・サブコンにその会社が入っているか）  → inCase true／false／null（分からない）
 *     ・なりすましの疑い（名前は登録の担当者なのに、アドレスが違う）           → warn に 'name'
 *     ・送信元の確かめ（受け口の mail.auth＝SPF・DKIM・DMARC）               → auth 'ok'／'ng'／''（確かめられない）
 *     ・AI の自動反映をしてよいか（だれか分かる＋送信元を確認済み＋疑いなし）  → auto
 *   純粋な関数（画面の表示は ops-mail.js、自動反映の判断は ops-progress.js）
 * ============================================================ */
(function (root) {
  'use strict';
  // だれでも作れるメールのドメイン（会社の判定に使わない）
  const FREE = new Set(['gmail.com', 'googlemail.com', 'yahoo.co.jp', 'ymail.ne.jp', 'yahoo.com', 'outlook.com', 'outlook.jp', 'hotmail.com', 'hotmail.co.jp', 'live.jp', 'live.com', 'msn.com',
    'icloud.com', 'me.com', 'mac.com', 'aol.com', 'docomo.ne.jp', 'ezweb.ne.jp', 'au.com', 'softbank.ne.jp', 'i.softbank.jp', 'ybb.ne.jp', 'nifty.com', 'biglobe.ne.jp', 'so-net.ne.jp', 'ocn.ne.jp',
    'qq.com', '163.com', '126.com', 'sina.com', 'naver.com', 'daum.net', 'protonmail.com', 'proton.me', 'gmx.com', 'gmx.net', 'mail.com', 'zoho.com', 'yandex.com', 'rediffmail.com']);
  const norm = a => String(a || '').trim().toLowerCase();
  const domOf = a => { const m = /@([^@\s>]+)$/.exec(norm(a)); return m ? m[1] : ''; };
  const isFree = d => !d || FREE.has(d);
  const nameKey = s => String(s || '').normalize('NFKC').replace(/\s+/g, '').replace(/(様|さま|殿|御中|さん)$/, '').toLowerCase();
  const ROLE_FIELD = { customer: 'cust', sv: 'sv' };

  // 照らし合わせの表を作る
  //   team＝[メール]、nameOf(email)→名前、masters＝{ customer:[{value, details}], sv:[...] }、ownDomains＝自社のドメイン（名簿から自動）、own＝{domains, addrs}（自社として登録したもの）
  function build(o) {
    o = o || {};
    const team = new Map(), byMail = new Map(), byDom = new Map(), byName = new Map(), ownDom = new Set();
    (o.team || []).forEach(e => { const k = norm(e); if (!k) return; team.set(k, (o.nameOf && o.nameOf(e)) || ''); const d = domOf(k); if (!isFree(d)) ownDom.add(d); });
    // 「自社」として登録したドメイン・アドレス（チームの設定 app_settings の own_mail・管理者が［担当者として登録する → 自社］で足す）
    const ownAddr = new Set();
    const own = o.own || {};
    (own.domains || []).forEach(d => { d = String(d || '').trim().toLowerCase().replace(/^@/, ''); if (d && !isFree(d)) ownDom.add(d); });
    (own.addrs || []).forEach(a => { const k = norm(a); if (k) ownAddr.add(k); });
    // お客様とサブコンを兼ねる会社（2026-12・master-twin.js）：もう一方の登録（details.twin・同じ名前で両方に登録）も控え、
    //   担当者・ドメインをもう一方の役にも当てる（どちらの役かは、この案件に入っている方を選ぶ＝who）
    const OTH = { customer: 'sv', sv: 'customer' }, tw = new Map(), K = (f, c) => f + '\u0001' + c;
    const ms = o.masters || {};
    ['customer', 'sv'].forEach(f => (ms[f] || []).forEach(m => {
      const t = m && m.value && m.details && String(m.details.twin || '').trim();
      if (t) { tw.set(K(f, m.value), t); if (!tw.has(K(OTH[f], t))) tw.set(K(OTH[f], t), m.value); }
    }));
    { const sv = new Set((ms.sv || []).map(m => m && m.value).filter(Boolean));
      (ms.customer || []).forEach(m => { const v = m && m.value; if (v && sv.has(v)) { if (!tw.has(K('customer', v))) tw.set(K('customer', v), v); if (!tw.has(K('sv', v))) tw.set(K('sv', v), v); } }); }
    const twinOf = (f, c) => { if (!OTH[f]) return ''; if (typeof o.twinOf === 'function') { try { const t = o.twinOf(f, c); if (t) return t; } catch (e) { /* 表で探す */ } } return tw.get(K(f, c)) || ''; };
    const byMailAll = new Map();
    const addDom = (d, field, company) => { const l = byDom.get(d) || []; if (!l.some(x => x.field === field && x.company === company)) l.push({ field, company }); byDom.set(d, l); };
    Object.keys(ms).forEach(field => {
      (ms[field] || []).forEach(m => {
        if (!m || !m.value) return;
        const cs = Array.isArray(m.details && m.details.contacts) ? m.details.contacts : [];
        cs.forEach(c => {
          const em = norm(c && c.email);
          const hit = { field, company: m.value, person: String((c && c.name) || '').trim(), honor: (c && c.honor) || '', email: em };
          if (em) {
            if (!byMail.has(em)) byMail.set(em, hit);
            const t = twinOf(field, m.value);
            const all = byMailAll.get(em) || [];
            [hit].concat(t ? [Object.assign({}, hit, { field: OTH[field], company: t, twin: true })] : []).forEach(x => { if (!all.some(y => y.field === x.field && y.company === x.company)) all.push(x); });
            byMailAll.set(em, all);
            const d = domOf(em);
            if (!isFree(d) && !ownDom.has(d)) { addDom(d, field, m.value); if (t) addDom(d, OTH[field], t); }
          }
          const nk = nameKey(hit.person); if (nk && nk.length >= 2) { const l = byName.get(nk) || []; l.push(hit); byName.set(nk, l); }
        });
      });
    });
    // 同じ役の本当の登録を先に（もう一方の役として足したものは後ろ）
    byMailAll.forEach(l => l.sort((a, b) => (a.twin ? 1 : 0) - (b.twin ? 1 : 0)));
    return { team, byMail, byMailAll, byDom, byName, ownDom, ownAddr };
  }

  // ml＝メール（ops_chat.mail＝{from, name, known, auth}）、ctx＝{ cust:[案件のお客様名], sv:[案件のサブコン名], canon(field, 名前)→代表名 }
  function who(ml, idx, ctx) {
    ml = ml || {}; ctx = ctx || {}; idx = idx || build({});
    const from = norm(ml.from), dom = domOf(from), disp = String(ml.name || '').trim();
    const canon = (f, v) => { try { return (ctx.canon && ctx.canon(f, v)) || v; } catch (e) { return v; } };
    const r = { role: '', field: '', company: '', person: '', honor: '', inCase: null, warn: [], auth: '', auto: false, from, name: disp };
    if (idx.team.has(from)) { r.role = 'team'; r.person = idx.team.get(from) || disp; }
    else if (idx.byMail.has(from)) {
      // 同じアドレスがお客様・サブコンの両方にある（兼ねる会社）ときは、この案件に入っている方の役で
      const hs = (idx.byMailAll && idx.byMailAll.get(from)) || [idx.byMail.get(from)];
      const h = hs.find(x => inCaseOf(x.field, x.company, ctx, canon) === true) || hs[0];
      Object.assign(r, { role: 'contact', field: h.field, company: h.company, person: h.person || disp, honor: h.honor });
    }
    else if ((idx.ownAddr && idx.ownAddr.has(from)) || (!isFree(dom) && idx.ownDom.has(dom))) { r.role = 'teamdom'; r.person = disp; }
    else if (!isFree(dom) && idx.byDom.has(dom)) {
      const l = idx.byDom.get(dom);
      // 同じドメインの会社が複数あるときは、この案件の関係者を先に
      const inC = l.find(x => inCaseOf(x.field, x.company, ctx, canon) === true) || l[0];
      Object.assign(r, { role: 'domain', field: inC.field, company: inC.company, person: disp });
    } else if (ml.known) { r.role = 'thread'; r.person = disp; }
    if (r.company) r.inCase = inCaseOf(r.field, r.company, ctx, canon);
    // 名前は登録の担当者なのに、アドレスが違う（なりすましでよくある形）
    const nk = nameKey(disp);
    if (nk && idx.byName.has(nk) && r.role !== 'team') {
      const hs = idx.byName.get(nk);
      if (!hs.some(h => h.email === from) && !(r.role === 'contact')) r.warn.push({ k: 'name', company: hs[0].company, person: hs[0].person });
    }
    const a = ml.auth;
    if (a && typeof a === 'object') r.auth = a.ok ? 'ok' : (a.dmarc === 'fail' || (/fail/.test(a.spf || '') && /fail|none/.test(a.dkim || '')) ? 'ng' : '');
    const named = r.role === 'team' || r.role === 'contact' || r.role === 'domain' || r.role === 'thread' || r.role === 'teamdom';
    // 送信元の確かめが付く前のメール（auth が無い）は、受け口の「知っている」で決める
    r.auto = !r.warn.length && r.inCase !== false && (a && typeof a === 'object' ? named && r.auth === 'ok' : !!ml.known);
    return r;
  }
  function inCaseOf(field, company, ctx, canon) {
    const list = ctx[ROLE_FIELD[field] || field];
    if (!Array.isArray(list) || !list.length) return null;
    const c = canon(field, company);
    return list.some(v => v && (v === company || canon(field, v) === c));
  }
  // 画面に出す 1 行（札の文字・色の種類）
  function label(r) {
    const per = r.person ? r.person + (r.honor === 'none' ? '' : r.role === 'team' || r.role === 'teamdom' ? '' : ' 様') : '';
    if (r.role === 'team') return { ic: '👤', cls: 'team', t: '自社：' + (r.person || r.from) };
    if (r.role === 'teamdom') return { ic: '👤', cls: 'team', t: '自社' + (per ? '：' + per : '（名簿に無い人）') };
    const kind = r.field === 'sv' ? 'サブコン' : 'お客様';
    if (r.role === 'contact') return { ic: r.field === 'sv' ? '🤝' : '🙋', cls: r.field === 'sv' ? 'sv' : 'cust', t: kind + '：' + r.company + (per ? ' ' + per : '') };
    if (r.role === 'domain') return { ic: r.field === 'sv' ? '🤝' : '🙋', cls: r.field === 'sv' ? 'sv' : 'cust', t: kind + '：' + r.company + 'の方' + (r.person ? '（' + r.person + '・担当者は未登録）' : '（担当者は未登録）') };
    if (r.role === 'thread') return { ic: '🔁', cls: 'thread', t: 'これまでのやりとりにいた人' + (r.person ? '：' + r.person : '') };
    return { ic: '❓', cls: 'none', t: 'だれか分かりません' };
  }

  // 画面用：アプリの名簿・マスターから表を作る（5 秒は作り直さない）
  let _cache = null, _at = 0;
  function current() {
    if (_cache && Date.now() - _at < 5000) return _cache;
    const w = root;
    const get = f => { try { return typeof w.mdGetAll === 'function' ? w.mdGetAll(f) : []; } catch (e) { return []; } };
    let team = [];
    try { team = typeof w.cloudTeamMembers === 'function' ? w.cloudTeamMembers() : []; } catch (e) { team = []; }
    _cache = build({ team, nameOf: e => { try { return typeof w.cloudNameFor === 'function' ? w.cloudNameFor(e) : ''; } catch (x) { return ''; } }, masters: { customer: get('customer'), sv: get('sv') }, twinOf: typeof w.mdTwinOf === 'function' ? (f, c) => w.mdTwinOf(f, c) : null, own: w.__opsOwnMail || null });
    _at = Date.now();
    return _cache;
  }
  function reset() { _cache = null; }
  // 案件（target）の関係者・名前の正規化つきで判定する
  function whoIn(ml, target) {
    const w = root;
    const parties = typeof w.opsCaseParties === 'function' ? (w.opsCaseParties(target) || {}) : {};
    return who(ml, current(), { cust: parties.cust, sv: parties.sv, canon: (f, v) => (typeof w.nameCanon === 'function' && w.nameCanon(f, v)) || v });
  }

  const api = { FREE, build, who, label, domOf, nameKey, current, reset, whoIn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OpsSender = api;
})(typeof window !== 'undefined' ? window : this);
