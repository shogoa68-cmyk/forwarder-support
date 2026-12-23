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
 *   なりすまし対策（2026-12 追加）
 *     ・登録済みの会社と 1〜2 文字だけ違う・よく似たドメイン（xn-- の国際化ドメインも）  → warn に 'look'
 *     ・［返信］の行き先（Reply-To）が差出人と別の会社のアドレス                           → warn に 'reply'
 *     ・振込先・口座の変更の話（件名・本文の言葉から。だれからでも）                      → pay（auto にしない）
 *     ・「信頼した」「前のやりとりにいた」人でも、送信元の確認に通らないメールは「だれか分からない」に戻す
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
  // 会社名をくらべる形（株式会社・Co., Ltd. などを外す）
  const coKey = s => String(s || '').normalize('NFKC').toLowerCase().replace(/株式会社|有限会社|合同会社|\(株\)|㈱|co\.?,?\s*ltd\.?|corporation|corp\.?|inc\.?|limited|ltd\.?|llc|gmbh|[\s.,()・]/g, '');
  const nameKey = s => String(s || '').normalize('NFKC').replace(/\s+/g, '').replace(/(様|さま|殿|御中|さん)$/, '').toLowerCase();
  const ROLE_FIELD = { customer: 'cust', sv: 'sv', agent: 'sv' };
  const GRP = { customer: 'cust', sv: 'sv', agent: 'sv' };
  // お客様の中の立場（案件ごとに手で決める・'customer:shipper' の形で持つ）
  const STANCE = { shipper: 'シッパー', consignee: 'コンサイニー', notify: 'ノーティファイ', billto: '請求先', client: '依頼主' };   // 役の組：お客様／業者（サブコン・代理店）   // 代理店（2026-12）は見積の明細のサブコン欄に入る＝案件の sv の名前で見る

  // ---- 振込先・口座の変更の話（いちばん多い詐欺の手口）。言葉だけで見る（AI は使わない） ----
  const PAY_RES = [
    /(振込|振り込み|振込み|お振込|送金|支払|お支払い?|入金|受取)\s*(先|口座)[^\n。]{0,15}(変更|変わ|新し|切り?替|移行)/,
    /(口座|銀行|取引銀行|振込口座)[^\n。]{0,12}(を|が|の)?\s*(変更|変わり|変わります|新しく|新設|切り?替|移行|閉鎖)/,
    /(新しい|新)\s*(口座|振込先|お振込先|銀行口座)/,
    /\b(new|updated?|changed?|change\s+(?:of|in|to)|update\s+(?:of|to))\b[^\n.]{0,30}\b(bank|banking|beneficiary|remittance|bank\s+account|account\s+(?:details|information|info|number)|payment\s+(?:details|information|instructions?)|wire\s+instructions?)\b/i,
    /\b(bank|banking|beneficiary|remittance)\b[^\n.]{0,30}\b(has|have|had|was|were|will\s+be|is|are)?\s*(changed|updated|replaced|closed)\b/i,
  ];
  function payAlert(subject, body) {
    const t = String(subject || '') + '\n' + String(body || '');
    return PAY_RES.some(re => re.test(t));
  }

  // ---- よく似たドメイン（登録済みの会社のドメインを 1〜2 文字だけ変えたもの・見た目の似た文字） ----
  const skel = d => String(d || '').replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/[0]/g, 'o').replace(/[1il|]/g, 'l').replace(/5/g, 's').replace(/[-_.]/g, '');
  const baseOf = d => String(d || '').split('.')[0];
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 3;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  // a（届いたドメイン）が b（登録のドメイン）に似せたものか
  function lookalike(a, b) {
    a = String(a || '').toLowerCase(); b = String(b || '').toLowerCase();
    if (!a || !b || a === b || a.endsWith('.' + b) || b.endsWith('.' + a)) return false;   // 同じ・その会社のサブドメイン
    if (skel(a) === skel(b)) return true;
    if (a.startsWith(b + '.') || a.includes('.' + b + '.')) return true;
    if (skel(baseOf(a)) === skel(b)) return true;                                        // cust-jp.com（本物 cust.jp を 1 つの名前に）                     // fwd.co.jp.mailer.biz のように本物を頭・途中に入れたもの                                                // 0 と o、rn と m など
    const bb = baseOf(b), ba = baseOf(a);
    if (bb.length >= 4 && ba === bb) return true;                                        // jctyo.co.jp と jctyo.com
    if (bb.length >= 4 && a.startsWith(bb + '-') || bb.length >= 5 && (a.startsWith(bb + '.') && a.length > b.length || ba.includes(bb) && ba.length <= bb.length + 4)) return true;   // jctyo-jp.com・jctyo.co.jp.xyz.com・jctyoo
    const n = Math.min(a.length, b.length);
    return n >= 6 && lev(a, b) <= (n >= 10 ? 2 : 1);                                     // 1〜2 文字だけ違う
  }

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
    // 似せたドメインの見張りに使う「本物」のドメイン（チーム・自社・マスターの担当者）
    const realDom = new Map();
    ownDom.forEach(d => realDom.set(d, { company: '自社' }));
    byDom.forEach((l, d) => { if (!realDom.has(d)) realDom.set(d, { company: l[0].company }); });
    byMail.forEach((h, em) => { const d = domOf(em); if (!isFree(d) && !realDom.has(d)) realDom.set(d, { company: h.company }); });
    return { team, byMail, byMailAll, byDom, byName, ownDom, ownAddr, realDom };
  }

  // ml＝メール（ops_chat.mail＝{from, name, known, auth}）、ctx＝{ cust:[案件のお客様名], sv:[案件のサブコン名], canon(field, 名前)→代表名 }
  function who(ml, idx, ctx) {
    ml = ml || {}; ctx = ctx || {}; idx = idx || build({});
    const from = norm(ml.from), dom = domOf(from), disp = String(ml.name || '').trim();
    const canon = (f, v) => { try { return (ctx.canon && ctx.canon(f, v)) || v; } catch (e) { return v; } };
    const r = { role: '', field: '', company: '', person: '', honor: '', inCase: null, warn: [], auth: '', auto: false, pay: false, from, name: disp };
    const a = ml.auth, hasAuth = !!a && typeof a === 'object';
    if (hasAuth) r.auth = a.ok ? 'ok' : (a.dmarc === 'fail' || (/fail/.test(a.spf || '') && /fail|none/.test(a.dkim || '')) ? 'ng' : '');
    if (idx.team.has(from)) { r.role = 'team'; r.person = idx.team.get(from) || disp; }
    else if (idx.byMail.has(from)) {
      // 同じアドレスがお客様・サブコンの両方にある（兼ねる会社）ときは、この案件に入っている方の役で
      const hs = (idx.byMailAll && idx.byMailAll.get(from)) || [idx.byMail.get(from)];
      const h = hs.find(x => inCaseOf(x.field, x.company, ctx, canon) === true) || hs[0];
      Object.assign(r, { role: 'contact', field: h.field, company: h.company, person: h.person || disp, honor: h.honor });
      r.alts = hs.map(x => x.field);
    }
    else if ((idx.ownAddr && idx.ownAddr.has(from)) || (!isFree(dom) && idx.ownDom.has(dom))) { r.role = 'teamdom'; r.person = disp; }
    else if (!isFree(dom) && idx.byDom.has(dom)) {
      const l = idx.byDom.get(dom);
      // 同じドメインの会社が複数あるときは、この案件の関係者を先に
      const inC = l.find(x => inCaseOf(x.field, x.company, ctx, canon) === true) || l[0];
      Object.assign(r, { role: 'domain', field: inC.field, company: inC.company, person: disp });
      r.alts = l.map(x => x.field);
    } else if (ml.known && (!hasAuth || !a.src || r.auth === 'ok')) { r.role = 'thread'; r.person = disp; }   // 信頼・前のやりとり：送信元の確認に通ったときだけ
    if (r.company) r.inCase = inCaseOf(r.field, r.company, ctx, canon);
    // 案件ごとに役が変わる会社（2026-12）
    //   ① 片方の役にしか登録していなくても、この案件のもう一方の欄（お客様欄／明細のサブコン欄）に会社の名前があれば、その役で見る
    if (r.company && r.inCase === false) {
      const grp = GRP[r.field] || 'cust';
      const oth = grp === 'cust' ? 'sv' : 'customer';
      if (inCaseOf(oth, r.company, ctx, canon) === true) {
        r.field = oth === 'sv' && typeof ctx.isAgent === 'function' && ctx.isAgent(r.company) ? 'agent' : oth;
        r.inCase = true; r.roleBy = 'case';
        (r.alts = r.alts || []).push(r.field);
      }
    }
    //   ② 案件ごとに手で決めた役（ops_mailboxes.roles＝{ アドレス か '@ドメイン': 'customer'|'sv'|'agent' }）がいちばん強い
    const rl = ctx.roles && typeof ctx.roles === 'object' ? ctx.roles : null;
    const ovv = String(rl ? (rl[from] || (dom ? rl['@' + dom] : '')) : ''), ov = ovv.split(':')[0];   // 'customer:shipper' のように立場を添えてもよい
    if (ov && GRP[ov] && (r.role === 'contact' || r.role === 'domain' || r.role === 'thread')) {
      r.field = ov; r.roleBy = 'manual'; r.roleKey = rl[from] ? from : '@' + dom; r.stance = ov === 'customer' ? (ovv.split(':')[1] || '') : '';
      if (r.company) { const ic = inCaseOf(ov, r.company, ctx, canon); r.inCase = ic === false ? null : ic; }
    }
    //   ④ お客様の中の立場の目安（手で決めていないとき）：AI で読んだ SI の荷送人・荷受人・通知先に会社の名前があればそれ、無ければ輸出＝シッパー・輸入＝コンサイニー
    if (r.field === 'customer' && r.company && !r.stance) {
      const ck = coKey(r.company), sh = ctx.ship || null;
      const hit = sh && ['shipper', 'consignee', 'notify'].find(k => (sh[k] || []).some(v => { const vk = coKey(v); return ck.length >= 2 && vk.length >= 2 && (vk.includes(ck) || ck.includes(vk)); }));
      if (hit) { r.stance = hit; r.stanceBy = 'si'; }
      else if (/^export/.test(ctx.dir || '')) { r.stance = 'shipper'; r.stanceBy = 'dir'; }
      else if (/^import/.test(ctx.dir || '')) { r.stance = 'consignee'; r.stanceBy = 'dir'; }
    }
    //   ③ お客様と業者（サブコン・代理店）の両方になりうる会社
    const gs = new Set((r.alts || []).map(f => GRP[f]).filter(Boolean));
    r.both = gs.size > 1;
    // 名前は登録の担当者なのに、アドレスが違う（なりすましでよくある形）
    const nk = nameKey(disp);
    if (nk && idx.byName.has(nk) && r.role !== 'team') {
      const hs = idx.byName.get(nk);
      if (!hs.some(h => h.email === from) && !(r.role === 'contact')) r.warn.push({ k: 'name', company: hs[0].company, person: hs[0].person });
    }
    // 似せたドメイン（本物の会社・自社と 1〜2 文字違い、または国際化ドメイン xn--）
    if (dom && r.role !== 'team' && r.role !== 'contact' && r.role !== 'teamdom' && r.role !== 'domain') {
      let hit = null;
      if (idx.realDom) idx.realDom.forEach((v, d) => { if (!hit && lookalike(dom, d)) hit = { k: 'look', dom: d, company: v.company }; });
      if (!hit && !isFree(dom)) FREE.forEach(d => { if (!hit && d.length >= 8 && lookalike(dom, d) && baseOf(dom) !== baseOf(d)) hit = { k: 'look', dom: d, company: '' }; });
      if (!hit && /(^|\.)xn--/.test(dom)) hit = { k: 'look', dom: '', company: '' };
      if (hit) r.warn.push(hit);
    }
    // ［返信］の行き先のすり替え（Reply-To が差出人と別の会社。案件のアドレス・自社・登録済みの人は除く）
    const rts = (Array.isArray(ml.replyTo) ? ml.replyTo : []).map(norm).filter(x => x && x !== from && !/^c-[a-z0-9]{10}(\+[^@]*)?@/.test(x));
    const odd = rts.find(x => { const d = domOf(x); return d !== dom && !idx.team.has(x) && !idx.byMail.has(x) && !(idx.ownAddr && idx.ownAddr.has(x)) && !(!isFree(d) && idx.ownDom.has(d)); });
    if (odd) r.warn.push({ k: 'reply', to: odd });
    // 振込先・口座の変更（受け口の印 mail.pay、無ければ件名・本文から）
    r.pay = !!ml.pay || payAlert(ml.subject, ml.body);
    const named = r.role === 'team' || r.role === 'contact' || r.role === 'domain' || r.role === 'thread' || r.role === 'teamdom';
    // 送信元の確かめが付く前のメール（auth が無い）は、受け口の「知っている」で決める
    r.auto = !r.warn.length && !r.pay && r.inCase !== false && (hasAuth ? named && r.auth === 'ok' : !!ml.known);
    // 🔀 別の案件のメールかもしれない（受け口の印 mail.stray）うちは、自動では入れない（［この案件で合っている］で戻る）
    if (strayHold({ mail: ml })) { r.auto = false; r.stray = true; }
    return r;
  }
  // 🔀 別の案件のメールかもしれず、まだだれも確かめていない（受け口の mail.stray か、AI の ai.other）
  function strayHold(row) {
    const ml = (row && row.mail) || {}, a = (row && row.ai) || {};
    return !!((ml.stray || a.other) && !ml.strayOk && !ml.moved);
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
    // 差出人の札（2026-12）：🙋 お客様（緑）／🌏 代理店（紫）／🚚 サブコン（青）
    const K3 = r.field === 'agent' ? { kind: '代理店', ic: '🌏', cls: 'agent' } : r.field === 'sv' ? { kind: 'サブコン', ic: '🚚', cls: 'sv' } : { kind: 'お客様', ic: '🙋', cls: 'cust' };
    const kind = K3.kind + (r.field === 'customer' && r.stance && STANCE[r.stance] ? '・' + STANCE[r.stance] : '');
    const by = r.roleBy === 'manual' ? '（この案件で指定）' : '';
    if (r.role === 'contact') return { ic: K3.ic, cls: K3.cls, t: kind + '：' + r.company + (per ? ' ' + per : '') + by };
    if (r.role === 'domain') return { ic: K3.ic, cls: K3.cls, t: kind + '：' + r.company + 'の方' + (r.person ? '（' + r.person + '・担当者は未登録）' : '（担当者は未登録）') + by };
    if (r.role === 'thread' && r.roleBy === 'manual') return { ic: K3.ic, cls: K3.cls, t: kind + (r.person ? '：' + r.person : '') + by };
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
    _cache = build({ team, nameOf: e => { try { return typeof w.cloudNameFor === 'function' ? w.cloudNameFor(e) : ''; } catch (x) { return ''; } }, masters: { customer: get('customer'), sv: get('sv'), agent: get('agent') }, twinOf: typeof w.mdTwinOf === 'function' ? (f, c) => w.mdTwinOf(f, c) : null, own: w.__opsOwnMail || null });
    _at = Date.now();
    return _cache;
  }
  function reset() { _cache = null; }
  // 案件（target）の関係者・名前の正規化つきで判定する
  //   roles＝この案件で手で決めた役（ops_mailboxes.roles）。渡さないときは、チャットを開いたときに控えたもの（setRoles）
  const _roles = new Map();
  function setRoles(target, roles) { if (target) { if (roles && typeof roles === 'object') _roles.set(target, roles); else _roles.delete(target); } }
  function whoIn(ml, target, roles) {
    const w = root;
    roles = roles || _roles.get(target) || null;
    const parties = typeof w.opsCaseParties === 'function' ? (w.opsCaseParties(target) || {}) : {};
    return who(ml, current(), { cust: parties.cust, sv: parties.sv, dir: parties.dir || '', ship: parties.ship || null, roles: roles || null, isAgent: typeof w.statsIsAgent === 'function' ? v => w.statsIsAgent(v) : null, canon: (f, v) => (typeof w.nameCanon === 'function' && w.nameCanon(f, v)) || v });
  }

  // 🙏 お礼・了解だけのメール（2026-12・畳んで 1 行に・新着／通知に数えない）。受け口の言葉の判定（mail.ack）か AI（ai.ack）。
  //   人が決めたもの（mail.ackSet.v＝'yes'|'no'）が先。添付・急ぎ・振込先の話・別の案件の印があるものは畳まない
  //   【やめた（2026-12 ユーザーの判断「大事なメールを見落とすと危ない」）】いつも false＝畳まない・新着／通知から外さない。
  //   受け口（ops-mail-in）は今も mail.ack／ai.ack を記録するが、画面では使わない。window.OPS_ACK_FOLD = true で戻る（試験用）
  function isAck(ml, ai) {
    if (root.OPS_ACK_FOLD !== true) return false;
    ml = ml || {}; ai = ai || {};
    const set = ml.ackSet && ml.ackSet.v;
    if (set === 'yes') return true;
    if (set === 'no') return false;
    if (!(ml.ack || ai.ack)) return false;
    return !(ml.files && ml.files.some(f => f && !f.inl)) && !ml.urg && !ai.urg && !ml.pay && !strayHold({ mail: ml, ai });
  }
  const api = { FREE, STANCE, build, who, label, domOf, nameKey, current, reset, whoIn, setRoles, payAlert, lookalike, strayHold, isAck };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OpsSender = api;
})(typeof window !== 'undefined' ? window : this);
