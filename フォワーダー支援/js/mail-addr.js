/* ============================================================
 * ✉ 届いたメールアドレスの管理（マスター管理の 4 つ目のタブ「✉ メールアドレス」・2026-12・第 1 段）
 *
 *   ・全部の案件のチャットに出てきたアドレス（差出人＝届いたメール、宛先・CC＝届いた／送ったメール）を @ドメインごとに並べる
 *     数えるのはサーバーの関数 ops_mail_addr_stats（docs/sql/ops-mail.sql ⑫）。まだ無いときは、ここでチャットを読んで数える
 *   ・だれのアドレスかは差出人の判定（js/quote/ops-sender.js）と同じ決まり：自社 → マスターの担当者 → 会社のドメイン
 *   ・絞り込み：すべて／⚠ 未登録／🙋 お客様／🌏 代理店／🚚 サブコン／👤 自社／✓ 信頼／🙈 無視、と検索
 *   ・未登録のアドレス：［担当者として登録］（マスターにある会社の担当者に足す）
 *                       ［＋ 新しい会社として登録］（種類と会社名を選ぶ。会社名は署名・ドメインから下書き。
 *                         管理者はそのまま登録、承認制のメンバーは申請＝承認されると担当者も入る）
 *                       ［✓ 信頼］（チーム全体・どの案件に届いても「知っている人」。関数 ops-mail-in も読む）
 *                       ［🙈 無視］（未登録の一覧から外すだけ。メールはこれまでどおり届く）
 *                       ［👤 自社］（管理者だけ・app_settings の own_mail）
 *   ・ドメインの見出しから、同じ会社の人をまとめて登録・信頼・無視・自社にできる（gmail.com などは除く）
 *   ・右の「決まりの一覧」：自社のドメイン・アドレス／チーム全体の信頼／案件ごとの信頼／無視。✕ で外す
 *   ・送るのを止める（ブロック）は第 2 段（作っていない）
 *   表：ops_mail_addr_rules（addr・kind＝trust／ignore）。窓口：window.maddrRender（stats.js の masterSetPane から）
 * ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const isAdmin = () => window._myRole === 'admin';
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'success', ms || 3200); };
  const isMissing = e => !!e && (e.code === '42P01' || e.code === 'PGRST205' || e.code === 'PGRST202' || e.code === '42883' || /(does not exist|Could not find)/i.test(e.message || ''));
  const denied = e => !!e && (e.code === '42501' || /row-level security|permission/i.test(e.message || ''));
  const norm = a => String(a || '').trim().toLowerCase();
  const domOf = a => { const m = /@([^@\s>]+)$/.exec(norm(a)); return m ? m[1] : ''; };
  const isFree = d => !d || !!(window.OpsSender && window.OpsSender.FREE.has(d));
  const opsDom = () => String((window.CLOUD_CONFIG || {}).opsMailDomain || '').trim().toLowerCase();
  const dt = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate(); };
  const KIND = {
    customer: { ic: '🙋', t: 'お客様', cls: 'cust' }, agent: { ic: '🌏', t: '代理店', cls: 'agent' }, sv: { ic: '🚚', t: 'サブコン', cls: 'sv' },
    own: { ic: '👤', t: '自社', cls: 'own' }, '': { ic: '⚠', t: '未登録', cls: 'none' },
  };
  const FILTERS = [['all', 'すべて'], ['none', '⚠ 未登録'], ['customer', '🙋 お客様'], ['agent', '🌏 代理店'], ['sv', '🚚 サブコン'], ['both', '🔁 兼ねる'], ['own', '👤 自社'], ['trust', '✓ 信頼'], ['ignore', '🙈 無視']];

  const st = { rows: [], rules: new Map(), boxes: [], roles: new Map(), loading: false, loaded: false, err: '', noRpc: false, noRules: false,
    filter: 'all', lbl: '', q: '', form: null, cases: new Set(), titles: new Map(), requested: new Set(), at: 0 };

  // ---- 読み込み ----
  async function aggregateHere(c) {
    // 関数 ops_mail_addr_stats がまだ無いとき：チャットのメールを読んで、ここで数える（同じ決まり）
    const r = await c.from('ops_chat').select('target,kind,mail,created_at').in('kind', ['mail', 'sent']).order('created_at', { ascending: false }).limit(3000);
    if (r.error) throw r.error;
    const M = new Map();
    const add = (a, nm, f, t, at, tg) => {
      a = norm(a); if (!/^[^@\s]+@[^@\s]+$/.test(a) || /^c-[a-z0-9]{10}(\+[^@]*)?@/.test(a)) return;
      const x = M.get(a) || { addr: a, name: '', n_from: 0, n_to: 0, last_at: '', targets: [], _nat: '' };
      x.n_from += f; x.n_to += t;
      if (!x.last_at || at > x.last_at) x.last_at = at;
      if (nm && (!x._nat || at > x._nat)) { x.name = nm; x._nat = at; }
      if (tg && !x.targets.includes(tg)) x.targets.push(tg);
      M.set(a, x);
    };
    (r.data || []).forEach(m => {
      const ml = m.mail || {};
      if (m.kind === 'mail' && ml.from) add(ml.from, String(ml.name || '').trim(), 1, 0, m.created_at, m.target);
      [].concat(Array.isArray(ml.to) ? ml.to : [], Array.isArray(ml.cc) ? ml.cc : []).forEach(a => add(a, '', 0, 1, m.created_at, m.target));
    });
    return [...M.values()].map(x => { delete x._nat; return x; });
  }
  async function load(force) {
    const c = client();
    if (!c) { st.err = 'login'; render(); return; }
    if (st.loading || (!force && st.loaded && Date.now() - st.at < 60000)) { render(); return; }
    st.loading = true; st.err = ''; render();
    try {
      if (typeof window.opsOwnMailLoad === 'function') await window.opsOwnMailLoad(true);
      if (typeof window.statsEnsureMasterData === 'function') { try { await window.statsEnsureMasterData(); } catch (e) { /* 手元のマスターで出す */ } }
      let rows;
      const r = await c.rpc('ops_mail_addr_stats');
      if (!r.error && Array.isArray(r.data)) { rows = r.data; st.noRpc = false; }
      else { st.noRpc = true; rows = await aggregateHere(c); }
      await loadRules(c);
      let bx = await c.from('ops_mailboxes').select('target,trusted,roles').limit(3000);
      if (bx.error) bx = await c.from('ops_mailboxes').select('target,trusted').limit(3000);   // ⑬（roles）の SQL がまだ
      st.roles = new Map((bx.error ? [] : bx.data || []).filter(b => b.roles && typeof b.roles === 'object' && Object.keys(b.roles).length).map(b => [b.target, b.roles]));
      st.boxes = bx.error ? [] : (bx.data || []).filter(b => Array.isArray(b.trusted) && b.trusted.length);
      const od = opsDom();
      st.rows = (rows || []).map(x => ({ addr: norm(x.addr), name: String(x.name || '').trim(), nf: +x.n_from || 0, nt: +x.n_to || 0, last: x.last_at || '', targets: Array.isArray(x.targets) ? x.targets.filter(Boolean) : [] }))
        .filter(x => x.addr && !(od && (domOf(x.addr) === od || domOf(x.addr).endsWith('.' + od))));   // チームの送信用アドレス（○○@受け取り用ドメイン）は出さない
      st.loaded = true; st.at = Date.now();
    } catch (e) { st.err = String((e && (e.message || e.code)) || e); }
    st.loading = false;
    render();
  }
  async function loadRules(c) {
    const rr = await c.from('ops_mail_addr_rules').select('addr,kind,note,created_by,created_at').limit(5000);
    if (rr.error) { st.noRules = isMissing(rr.error); st.rules = new Map(); }
    else { st.noRules = false; st.rules = new Map((rr.data || []).map(x => [norm(x.addr), x])); }
    publishTrust();
  }
  // チャットの「知っている差出人」にも、チーム全体の信頼を使う（ops-mail.js の isKnown が見る）
  function publishTrust() {
    window.__opsTeamTrust = [...st.rules.values()].filter(x => x.kind === 'trust').map(x => norm(x.addr));
    if (window.OpsSender) window.OpsSender.reset();
  }
  window.maddrLoadTrust = async function () { const c = client(); if (c) { try { await loadRules(c); } catch (e) { /* 表がまだ */ } } };

  // ---- だれのアドレスか ----
  const ruleOf = a => st.rules.get(a) || st.rules.get('@' + domOf(a)) || null;
  function classify(x) {
    const rule = ruleOf(x.addr);
    let kind = '', company = '', person = '', look = null, role = '', both = false, per = [];
    if (window.OpsSender) {
      const w = window.OpsSender.who({ from: x.addr, name: x.name }, window.OpsSender.current(), {});
      role = w.role;
      if (w.role === 'team' || w.role === 'teamdom') { kind = 'own'; person = w.person; }
      else if (w.role === 'contact' || w.role === 'domain') { kind = w.field || 'customer'; company = w.company; person = w.role === 'contact' ? w.person : ''; }
      look = (w.warn || []).find(v => v.k === 'look') || null;
      // 🔁 案件ごとに役が変わる会社（2026-12）：両方に登録してある・案件によってお客様の欄／明細のサブコン欄に入る・手で役を決めた案件がある
      if (kind && kind !== 'own') {
        const G = { customer: 'cust', sv: 'sv', agent: 'sv' }, gs = new Set((w.alts || []).map(f => G[f]).filter(Boolean));
        per = (x.targets || []).slice(0, 30).map(t => {
          let v = null; try { v = window.OpsSender.whoIn({ from: x.addr, name: x.name }, t, st.roles.get(t) || null); } catch (e) { v = null; }
          if (v && G[v.field]) gs.add(G[v.field]);
          return { t, field: v && v.field || '', by: v && v.roleBy || '', stance: v && v.stance || '' };
        });
        both = gs.size > 1;
      }
    }
    return Object.assign({}, x, { kind, role, company, person, look, both, per, rule: rule ? rule.kind : '', ruleKey: rule ? norm(rule.addr) : '', req: st.requested.has(x.addr) });
  }
  const passes = (x, f) => f === 'all' ? true : f === 'both' ? !!x.both : f === 'none' ? !x.kind && !x.rule : f === 'trust' || f === 'ignore' ? x.rule === f : x.kind === f;

  // ---- 会社の一覧（マスター） ----
  function companies(field) {
    const s = new Set();
    try { (window.statsGetMasters ? window.statsGetMasters() : []).forEach(m => { if (m.field === field && m.value) s.add(m.value); }); } catch (e) { /* 無ければ空 */ }
    return [...s].sort((a, b) => a.localeCompare(b, 'ja'));
  }
  const isMaster = (field, name) => companies(field).includes(name) || (typeof window.synGetGroups === 'function' && window.synGetGroups(field).some(g => g.canonical === name));
  // 会社名の下書き：ドメインから（cust-logistics.co.jp → Cust Logistics）
  function guessFromDomain(d) {
    const parts = String(d || '').split('.');
    const base = parts.length > 2 && /^(co|ne|or|ac|com|net|org)$/.test(parts[parts.length - 2]) ? parts[parts.length - 3] : parts[0];
    return String(base || '').split(/[-_]/).filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }
  // 会社名の下書き：最後に届いたメールの署名から（会社らしい行）
  const CO_RE = /(株式会社|有限会社|合同会社|\b(?:Co\.,?\s*Ltd\.?|Company\s+Limited|Limited|Ltd\.?|Inc\.?|Incorporated|Corporation|Corp\.?|LLC|L\.L\.C\.|GmbH|S\.A\.|S\.A\.S\.|B\.V\.|Pte\.?\s*Ltd\.?|Pvt\.?\s*Ltd\.?|Sdn\.?\s*Bhd\.?|PLC)\b)/i;
  function pickCompanyLine(body, dom) {
    const lines = String(body || '').replace(/\r/g, '').split('\n').map(s => s.replace(/^[\s>|*_\-=~・]+|[\s*_|]+$/g, '').trim()).filter(Boolean);
    const tail = lines.slice(-30), base = (String(dom || '').split('.')[0] || '').toLowerCase();
    const hits = tail.filter(l => l.length <= 70 && CO_RE.test(l) && !/@|https?:|tel|fax|〒|\d{3}-\d{4}/i.test(l));
    const best = hits.find(l => base.length >= 3 && l.toLowerCase().replace(/[^a-z]/g, '').includes(base)) || hits[hits.length - 1] || '';
    return best.replace(/\s{2,}/g, ' ').slice(0, 60);
  }
  async function sigDraft(addrs) {
    const c = client(); if (!c || !addrs.length) return '';
    try {
      const r = await c.from('ops_chat').select('body,mail,created_at').eq('kind', 'mail').in('mail->>from', addrs.slice(0, 20)).order('created_at', { ascending: false }).limit(3);
      if (r.error) return '';
      for (const m of r.data || []) { const t = pickCompanyLine(m.body, domOf(addrs[0])); if (t) return t; }
    } catch (e) { /* 下書きはドメインから */ }
    return '';
  }

  // ---- 案件の名前 ----
  function titleOf(t) {
    const k = String(t || '').split(':').slice(0, 2).join(':');
    const v = typeof window.opsTargetTitle === 'function' ? window.opsTargetTitle(k) : '';
    if (v) return v;
    if (st.titles.has(k)) return st.titles.get(k) || '（名前の分からない案件）';
    st.titles.set(k, ''); loadTitle(k);
    return '…';
  }
  async function loadTitle(k) {
    const c = client(), m = /^(q|j):([0-9a-f-]{36})$/i.exec(k); if (!c || !m) return;
    try {
      const r = m[1] === 'q' ? await c.from('quote_presets').select('name,customer,ref').eq('id', m[2]).limit(1) : await c.from('ops_jobs').select('title,customer').eq('id', m[2]).limit(1);
      const x = (r.data || [])[0];
      if (x) { st.titles.set(k, [x.name || x.title || x.ref || '', x.customer].filter(Boolean).join(' ・ ')); render(); }
    } catch (e) { /* 名前なしで出す */ }
  }

  // ---- 画面 ----
  function pane() { return $('statsPane-mailaddr'); }
  function tagHtml(x) {
    const k = KIND[x.kind] || KIND[''];
    let h = '<span class="maddr-tag is-' + k.cls + '">' + k.ic + ' ' + esc(x.kind ? k.t + (x.company ? '：' + x.company : '') : '未登録') + '</span>';
    if (x.role === 'domain') h += '<span class="maddr-sub">担当者は未登録</span>';
    if (x.both) h += '<span class="maddr-tag is-both" title="案件によって、お客様になったりサブコン・代理店になったりする会社です。チャットの札は案件ごとの役で出ます（［案件 ▾］で案件ごとの役が見られます）">🔁 お客様・業者を兼ねる</span>';
    if (x.rule === 'trust') h += '<span class="maddr-tag is-trust" title="' + esc(x.ruleKey.charAt(0) === '@' ? x.ruleKey + ' の人はみんな信頼' : 'このアドレスを信頼') + '">✓ 信頼' + (x.ruleKey.charAt(0) === '@' ? '（' + esc(x.ruleKey) + '）' : '') + '</span>';
    if (x.rule === 'ignore') h += '<span class="maddr-tag is-ignore">🙈 無視' + (x.ruleKey.charAt(0) === '@' ? '（' + esc(x.ruleKey) + '）' : '') + '</span>';
    if (x.req) h += '<span class="maddr-tag is-req">📨 申請中</span>';
    if (x.look) h += '<span class="maddr-tag is-look" title="登録済みの会社のドメインとよく似ています（なりすましに注意）">⚠ ' + esc(x.look.dom ? x.look.dom + ' に似ています' : 'よく似たドメイン') + '</span>';
    return h;
  }
  function rowActs(x) {
    const b = (a, t, cls, title) => '<button type="button" class="maddr-btn' + (cls ? ' ' + cls : '') + '" data-ma="' + a + '" data-a="' + esc(x.addr) + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>' + t + '</button>';
    let h = '';
    if (!x.kind || x.role === 'domain') {
      h += b('contact', '担当者として登録', '', 'マスターにある会社の担当者にこのアドレスを足します');
      if (!x.kind) h += b('newco', '＋ 新しい会社として登録', 'is-pri', 'マスターにまだ無い会社として登録します（承認制のメンバーは申請）');
    }
    if (x.rule && x.ruleKey === x.addr) h += b('unrule', x.rule === 'trust' ? '信頼をやめる' : '無視をやめる', 'is-link');
    else if (!x.rule && x.kind !== 'own') {
      h += b('trust', '✓ 信頼', '', 'チーム全体で信頼します。どの案件に届いても「知っている人」になります');
      if (!x.kind) h += b('ignore', '🙈 無視', '', '未登録の一覧から外します（メールはこれまでどおり届きます）');
    }
    if (!x.kind && isAdmin()) h += b('own', '👤 自社', '', '自社のアドレスにします（管理者だけ）');
    if (x.company && typeof window.statsJumpToMaster === 'function' && x.kind !== 'own') h += '<button type="button" class="maddr-btn is-link" data-ma="master" data-f="' + esc(x.kind) + '" data-c="' + esc(x.company) + '">マスターで開く ›</button>';
    return h;
  }
  function casesHtml(x) {
    if (!st.cases.has(x.addr)) return '';
    const pr = t => { const p = (x.per || []).find(y => y.t === t); if (!p || !KIND[p.field] || !p.field) return ''; const k = KIND[p.field], st2 = p.stance && window.OpsSender && window.OpsSender.STANCE ? window.OpsSender.STANCE[p.stance] : '';
      return '<span class="maddr-tag is-' + k.cls + ' is-case" title="この案件での役' + (p.by === 'manual' ? '（チャットで手で決めた）' : p.by === 'case' ? '（案件の明細の名前から）' : '') + '">' + k.ic + ' ' + k.t + (st2 ? '・' + esc(st2) : '') + (p.by === 'manual' ? '（指定）' : '') + '</span>'; };
    return '<ul class="maddr-cases">' + x.targets.slice(0, 30).map(t => '<li>' + pr(t) + '<span>' + esc(titleOf(t)) + '</span>' +
      (typeof window.opsMailOpen === 'function' ? '<button type="button" class="maddr-btn is-link" data-ma="chat" data-t="' + esc(t) + '">💬 チャット</button>' : '') +
      (typeof window.opsOpenTarget === 'function' && /^(q|j):/.test(t) ? '<button type="button" class="maddr-btn is-link" data-ma="case" data-t="' + esc(t) + '">📂 案件を見る ›</button>' : '') + '</li>').join('') +
      (x.targets.length > 30 ? '<li class="maddr-more">ほか ' + (x.targets.length - 30) + ' 件</li>' : '') + '</ul>';
  }
  function kindSel(f, id) {
    return '<label>種類 <select id="' + id + '">' + ['customer', 'agent', 'sv'].map(k => '<option value="' + k + '"' + (k === f ? ' selected' : '') + '>' + KIND[k].ic + ' ' + KIND[k].t + '</option>').join('') + '</select></label>';
  }
  const NEW_CO = '__newco';   // 担当者の登録で「マスターに無い会社」を選んだとき（2026-12・ユーザー依頼）
  function formHtml(F) {
    if (F.type === 'contact') {
      const list = companies(F.field);
      return '<div class="maddr-form" role="group" aria-label="担当者として登録"><b>' + esc(F.addrs[0]) + ' を担当者として登録</b>' + kindSel(F.field, 'maddrFKind') +
        '<label>会社 <select id="maddrFCo">' + (list.length ? list.map(v => '<option value="' + esc(v) + '"' + (v === F.company ? ' selected' : '') + '>' + esc(v) + '</option>').join('') : '<option value="">（この種類のマスターがありません）</option>') + '<option value="' + NEW_CO + '">＋ マスターに無い会社を登録…</option></select></label>' +
        '<label>名前 <input type="text" id="maddrFName" maxlength="60" value="' + esc(F.name || '') + '"></label>' +
        '<span class="maddr-form-acts"><button type="button" class="maddr-btn is-pri" data-ma="fsave"' + (list.length ? '' : ' disabled') + '>登録する</button><button type="button" class="maddr-btn is-link" data-ma="fclose">やめる</button></span>' +
        '<small>マスターの「担当者」に入ります。次から、このアドレスのメールは「' + KIND[F.field].t + '：会社名 名前」と分かります。</small></div>';
    }
    const req = typeof window.statsIsApprovalOn === 'function' && window.statsIsApprovalOn();
    const exists = F.company && isMaster(F.field, F.company.trim());
    return '<div class="maddr-form" role="group" aria-label="新しい会社として登録"><b>＋ 新しい会社として登録' + (F.addrs.length > 1 ? '（@' + esc(F.dom) + ' の ' + F.addrs.length + ' 人）' : '') + '</b>' + kindSel(F.field, 'maddrFKind') +
      '<label>会社名 <input type="text" id="maddrFCo" maxlength="80" value="' + esc(F.company || '') + '" placeholder="例：Linklog Co., Ltd."></label>' +
      (F.draftFrom ? '<small class="maddr-draft">下書き：' + (F.draftFrom === 'sig' ? 'メールの署名から' : 'ドメインから') + '（直せます）</small>' : '') +
      (exists ? '<small class="maddr-warn">「' + esc(F.company.trim()) + '」はもう' + KIND[F.field].t + 'のマスターにあります。担当者として足します。</small>' : '') +
      '<div class="maddr-form-ppl">' + F.addrs.map((a, i) => '<label><input type="checkbox" data-mi="' + i + '"' + (F.pick[i] ? ' checked' : '') + '> 担当者：<input type="text" class="maddr-fn" data-mn="' + i + '" maxlength="60" value="' + esc(F.names[i] || '') + '" placeholder="名前"> <code>' + esc(a) + '</code></label>').join('') + '</div>' +
      '<span class="maddr-form-acts"><button type="button" class="maddr-btn is-pri" data-ma="fsave">' + (req && !exists ? '📨 申請する' : '登録する') + '</button><button type="button" class="maddr-btn is-link" data-ma="fclose">やめる</button></span>' +
      '<small>' + (req && !exists ? '申請すると、管理者が承認したときにマスターに入り、担当者のアドレスも一緒に入ります。' : 'マスターに会社を登録し、担当者にアドレスを入れます。') + '</small></div>';
  }
  function groupActs(dom, items) {
    if (isFree(dom)) return '<span class="maddr-free" title="だれでも作れるアドレスなので、会社としてまとめません">フリーメール</span>';
    const unreg = items.filter(x => !x.kind && !x.rule);
    const dr = st.rules.get('@' + dom);
    const b = (a, t, title) => '<button type="button" class="maddr-btn" data-ma="' + a + '" data-d="' + esc(dom) + '" title="' + esc(title) + '">' + t + '</button>';
    let h = '';
    if (dr) h += '<span class="maddr-tag is-' + dr.kind + '">' + (dr.kind === 'trust' ? '✓ @' + esc(dom) + ' を信頼' : '🙈 @' + esc(dom) + ' を無視') + '</span>' + b('dunrule', 'やめる', 'ドメインの決まりを外します');
    if (unreg.length > 1) h += b('dnewco', '＋ この会社を登録（' + unreg.length + ' 人）', '未登録の ' + unreg.length + ' 人を、新しい会社の担当者としてまとめて登録します');
    if (unreg.length && !dr) {
      h += b('dtrust', '✓ @' + esc(dom) + ' を信頼', '@' + dom + ' の人はみんな信頼します（チーム全体）');
      h += b('dignore', '🙈 @' + esc(dom) + ' を無視', '@' + dom + ' の人を未登録の一覧から外します');
      if (isAdmin()) h += b('down', '👤 @' + esc(dom) + ' を自社', '@' + dom + ' の人はみんな自社にします（管理者だけ）');
    }
    return h;
  }
  function sideHtml() {
    const own = window.__opsOwnMail || { domains: [], addrs: [] }, ad = isAdmin();
    const x = (a, k, v, title) => '<button type="button" class="maddr-x" data-ma="' + a + '" data-k="' + esc(k) + '" data-v="' + esc(v) + '" title="' + esc(title) + '" aria-label="' + esc(title) + '">✕</button>';
    const sec = (h, items, empty) => '<section class="maddr-sec"><h4>' + h + '</h4>' + (items.length ? '<ul>' + items.join('') + '</ul>' : '<p class="maddr-empty">' + empty + '</p>') + '</section>';
    const ownL = (own.domains || []).map(d => '<li><code>@' + esc(d) + '</code>' + (ad ? x('delown', 'dom', d, '自社から外す') : '') + '</li>')
      .concat((own.addrs || []).map(a => '<li><code>' + esc(a) + '</code>' + (ad ? x('delown', 'addr', a, '自社から外す') : '') + '</li>'));
    const R = kind => [...st.rules.values()].filter(r => r.kind === kind).sort((a, b) => String(a.addr).localeCompare(String(b.addr)))
      .map(r => '<li><code>' + esc(r.addr) + '</code><small>' + esc(String(r.created_by || '').split('@')[0]) + '</small>' + x('delrule', '', r.addr, kind === 'trust' ? '信頼をやめる' : '無視をやめる') + '</li>');
    const box = st.boxes.flatMap(bx => bx.trusted.map(a => '<li><code>' + esc(a) + '</code><small>' + esc(titleOf(bx.target)) + '</small>' + x('delbox', bx.target, a, 'この案件での信頼をやめる') + '</li>'));
    return '<aside class="maddr-side" aria-label="決まりの一覧"><h3>決まりの一覧</h3>' +
      sec('👤 自社のドメイン・アドレス' + (ad ? '' : '<small>（変えられるのは管理者）</small>'), ownL, 'まだありません（チームの名簿のアドレスは自動で自社）') +
      sec('✓ チーム全体で信頼', R('trust'), 'まだありません') +
      sec('✓ 案件ごとに信頼', box, 'まだありません（チャットの［この差出人を信頼する］）') +
      sec('🙈 無視', R('ignore'), 'まだありません') + '</aside>';
  }
  function render() {
    const P = pane(); if (!P) return;
    if (!P.classList.contains('is-active') && P.innerHTML) return;
    const head = '<div class="maddr-head"><div><b>✉ 届いたメールアドレス</b><span class="maddr-lead">案件のチャットに届いた・やりとりしたアドレスの一覧です。だれのアドレスか分からないもの（⚠ 未登録）を、マスターの担当者に登録したり、信頼・無視を決めたりできます。</span></div>' +
      '<button type="button" class="maddr-btn" data-ma="reload"' + (st.loading ? ' disabled' : '') + '>' + (st.loading ? '読み込み中…' : '↻ 読み直す') + '</button></div>';
    if (st.err === 'login') { P.innerHTML = head + '<p class="maddr-empty">ログインすると見られます。</p>'; return; }
    if (!st.loaded) { P.innerHTML = head + (st.err ? '<p class="maddr-err">読み込めませんでした：' + esc(st.err) + '</p>' : '<p class="maddr-empty">読み込み中…</p>'); return; }
    const all = st.rows.map(classify);
    const cnt = {}; FILTERS.forEach(([k]) => { cnt[k] = all.filter(x => passes(x, k)).length; });
    const q = st.q.trim().toLowerCase();
    // 🏷 チームで付けたラベル（ops-labels.js）で絞る・探す
    const L = window.OpsLabels, lblOf = x => (L ? L.of(x.addr).map(r => r.label) : []);
    if (st.lbl && !(L && L.names().some(n => n.label === st.lbl))) st.lbl = '';
    const vis = all.filter(x => passes(x, st.filter) && (!st.lbl || lblOf(x).includes(st.lbl)) && (!q || (x.addr + ' ' + x.name + ' ' + x.company + ' ' + x.person + ' ' + lblOf(x).join(' ')).toLowerCase().includes(q)));
    const G = new Map();
    vis.forEach(x => { const d = domOf(x.addr); if (!G.has(d)) G.set(d, []); G.get(d).push(x); });
    const groups = [...G.entries()].map(([d, l]) => ({ d, l: l.sort((a, b) => String(b.last).localeCompare(String(a.last))), last: l.reduce((m, x) => x.last > m ? x.last : m, ''), unreg: l.some(x => !x.kind && !x.rule) }))
      .sort((a, b) => (b.unreg - a.unreg) || String(b.last).localeCompare(String(a.last)));
    const notice = (st.noRpc || st.noRules) ? '<p class="maddr-note">サーバー側の準備（SQL ⑫）がまだのため、' + (st.noRules ? '［信頼］［無視］は保存できません。' : '') + (st.noRpc ? '数えるのに少し時間がかかります。' : '') + '</p>' : '';
    const bar = '<div class="maddr-bar" role="toolbar" aria-label="絞り込み">' + FILTERS.map(([k, t]) => '<button type="button" class="maddr-chip' + (st.filter === k ? ' is-on' : '') + (k === 'none' && cnt[k] ? ' is-warn' : '') + '" data-ma="filter" data-f="' + k + '" aria-pressed="' + (st.filter === k) + '">' + t + ' <span>' + cnt[k] + '</span></button>').join('') +
      '<input type="search" id="maddrQ" class="maddr-q" placeholder="アドレス・名前・会社・ラベルで探す" value="' + esc(st.q) + '"></div>' +
      (L && L.names().length ? '<div class="ma-lbl-filter" role="toolbar" aria-label="ラベルで絞る"><small>🏷 ラベル：</small>' + L.names().map(n => '<button type="button" class="oml-chip is-' + esc(n.color || 'gray') + (st.lbl === n.label ? ' is-on' : '') + '" data-ma="lbl" data-l="' + esc(n.label) + '" aria-pressed="' + (st.lbl === n.label) + '">' + esc(n.label) + '</button>').join('') + '</div>' : '');
    const F = st.form;
    const list = groups.length ? groups.map(g => {
      const company = (g.l.find(x => x.company) || {}).company;
      return '<section class="maddr-grp" data-d="' + esc(g.d) + '"><div class="maddr-gh"><b>@' + esc(g.d) + '</b><small>' + g.l.length + ' 人</small>' + (company ? '<span class="maddr-gco">' + esc(company) + '</span>' : '') + '<span class="maddr-gacts">' + groupActs(g.d, g.l) + '</span></div>' +
        (F && F.key === 'd:' + g.d ? formHtml(F) : '') +
        '<ul class="maddr-rows">' + g.l.map(x => '<li class="maddr-row is-' + (KIND[x.kind] || KIND['']).cls + (x.rule ? ' has-' + x.rule : '') + '" data-a="' + esc(x.addr) + '">' +
          '<div class="maddr-main">' + tagHtml(x) + '<b class="maddr-name">' + esc(x.person || x.name || '（名前なし）') + '</b><code class="maddr-addr">' + esc(x.addr) + '</code>' + (L ? L.chipsHtml(x.addr) + L.btnHtml(x.addr) : '') + '</div>' +
          '<div class="maddr-meta"><span>届いた ' + x.nf + '</span><span>宛先・CC ' + x.nt + '</span><span>最後 ' + esc(dt(x.last)) + '</span>' +
          '<button type="button" class="maddr-btn is-link" data-ma="cases" data-a="' + esc(x.addr) + '" aria-expanded="' + st.cases.has(x.addr) + '">案件 ' + x.targets.length + (st.cases.has(x.addr) ? ' ▴' : ' ▾') + '</button></div>' +
          '<div class="maddr-acts">' + rowActs(x) + '</div>' + casesHtml(x) + (F && F.key === 'a:' + x.addr ? formHtml(F) : '') + '</li>').join('') + '</ul></section>';
    }).join('') : '<p class="maddr-empty">' + (st.rows.length ? '当てはまるアドレスはありません。' : 'まだメールのアドレスがありません。案件のアドレスを CC に入れると、ここに出てきます。') + '</p>';
    const keep = document.activeElement && document.activeElement.id === 'maddrQ' ? document.activeElement.selectionStart : null;
    P.innerHTML = head + notice + bar + '<div class="maddr-body"><div class="maddr-list">' + list + '</div>' + sideHtml() + '</div>';
    if (keep != null) { const i = $('maddrQ'); if (i) { i.focus(); try { i.setSelectionRange(keep, keep); } catch (e) { /* 何もしない */ } } }
  }

  // ---- 書き込み ----
  async function setRule(addr, kind) {
    const c = client(); if (!c) return;
    const { error } = await c.from('ops_mail_addr_rules').upsert({ addr, kind }, { onConflict: 'addr' });
    if (error) { toast(isMissing(error) ? 'サーバー側の準備（SQL ⑫）がまだのため保存できません' : denied(error) ? '見るだけの人は変えられません' : '保存できませんでした：' + (error.message || error.code), 'warn', 5000); return; }
    await loadRules(c);
    toast((kind === 'trust' ? '✓ 信頼にしました：' : '🙈 無視にしました：') + addr);
    render();
  }
  async function delRule(addr) {
    const c = client(); if (!c) return;
    const { error } = await c.from('ops_mail_addr_rules').delete().eq('addr', addr);
    if (error) { toast('外せませんでした：' + (error.message || error.code), 'warn'); return; }
    await loadRules(c); toast('外しました：' + addr, 'info'); render();
  }
  async function ownChange(kind, v, add) {
    const c = client(); if (!c) return;
    if (!isAdmin()) { toast('自社の登録は管理者だけができます。管理者に頼んでください', 'info', 4200); return; }
    if (typeof window.opsOwnMailLoad === 'function') await window.opsOwnMailLoad(true);
    const cur = window.__opsOwnMail || { domains: [], addrs: [] };
    const nv = { domains: (cur.domains || []).slice(), addrs: (cur.addrs || []).slice() };
    const k = kind === 'dom' ? 'domains' : 'addrs';
    if (add) { if (!nv[k].includes(v)) nv[k].push(v); } else nv[k] = nv[k].filter(x => x !== v);
    const { data, error } = await c.from('app_settings').upsert({ key: 'own_mail', value: nv }, { onConflict: 'key' }).select('key');
    if (error || (Array.isArray(data) && !data.length)) { toast(denied(error) || (Array.isArray(data) && !data.length) ? '自社の登録は管理者だけができます' : '保存できませんでした：' + ((error && (error.message || error.code)) || ''), 'warn', 4200); return; }
    window.__opsOwnMail = nv;
    if (window.OpsSender) window.OpsSender.reset();
    toast(add ? '👤 自社にしました：' + (kind === 'dom' ? '@' + v : v) : '自社から外しました：' + (kind === 'dom' ? '@' + v : v), add ? 'success' : 'info');
    render();
  }
  async function delBoxTrust(target, addr) {
    const c = client(); if (!c) return;
    const bx = st.boxes.find(b => b.target === target); if (!bx) return;
    const nt = bx.trusted.filter(a => a !== addr);
    const { error } = await c.from('ops_mailboxes').update({ trusted: nt }).eq('target', target);
    if (error) { toast('外せませんでした：' + (error.message || error.code), 'warn'); return; }
    bx.trusted = nt; st.boxes = st.boxes.filter(b => b.trusted.length);
    if (window.OpsSender) window.OpsSender.reset();
    toast('この案件での信頼をやめました：' + addr, 'info'); render();
  }
  // マスターの会社の担当者にアドレスを足す（同じアドレス・同じ名前の人がいれば、そこへ）
  async function addContacts(field, co, people) {
    const rec = (typeof window.mdGet === 'function' ? window.mdGet(field, co) : null) || (window.mdGetAll ? window.mdGetAll(field).find(x => x.value === co) : null);
    const details = JSON.parse(JSON.stringify((rec && rec.details) || {}));
    const cs = (typeof window.mdContactsOf === 'function' ? window.mdContactsOf(details) : (details.contacts || [])).slice();
    people.forEach(p => {
      const hit = cs.find(c => norm(c.email) === p.email || (p.name && !c.email && String(c.name || '').trim() === p.name));
      if (hit) { hit.email = hit.email || p.email; if (!hit.name && p.name) hit.name = p.name; } else cs.push({ name: p.name, phone: '', email: p.email, other: '' });
    });
    details.contacts = cs; delete details.contact;
    const ok = typeof window.mdSave === 'function' && await window.mdSave(field, co, details);
    if (ok && window.OpsSender) window.OpsSender.reset();
    return !!ok;
  }
  async function saveForm() {
    const F = st.form; if (!F) return;
    readForm();
    const co = String(F.company || '').trim();
    if (!co) { toast('会社名を入れてください', 'warn'); return; }
    if (F.type === 'contact') {
      if (await addContacts(F.field, co, [{ email: F.addrs[0], name: String(F.name || '').trim() }])) { toast('担当者に登録しました：' + co + (F.name ? ' ' + F.name : '')); st.form = null; render(); }
      return;
    }
    const people = F.addrs.map((a, i) => ({ email: a, name: String(F.names[i] || '').trim() })).filter((p, i) => F.pick[i]);
    if (!people.length) { toast('担当者を 1 人以上選んでください', 'warn'); return; }
    const r = await registerCompany(F.field, co, people, '✉ メールアドレスの管理から');
    if (r === 'requested') people.forEach(p => st.requested.add(p.email));
    if (r) { st.form = null; render(); }
  }
  // マスターに無い会社を登録して担当者を入れる（承認制のメンバーは申請＝承認されると担当者も入る）。
  //   戻り値：'requested'（申請した）／'added'（新しく登録した）／'contact'（もうある会社に担当者を足した）／''（できなかった）
  //   ✉ メールアドレスのタブと、案件チャットの［担当者として登録する］（ops-mail.js）が使う
  async function registerCompany(field, co, people, from) {
    co = String(co || '').trim(); if (!co || !people.length) return '';
    const exists = isMaster(field, co);
    if (!exists && typeof window.statsIsApprovalOn === 'function' && window.statsIsApprovalOn()) {
      const contacts = people.map(p => ({ name: p.name || '', phone: '', email: p.email, other: '' }));
      const ok = typeof window.statsMasterRequest === 'function' && await window.statsMasterRequest(field, co, null, { details: { contacts }, note: (from || '') + '（' + people.map(p => p.email).join(', ') + '）' });
      return ok ? 'requested' : '';
    }
    if (!exists) {
      if (typeof window.statsEnsureMaster === 'function') await window.statsEnsureMaster(field, co);
      if (!isMaster(field, co)) { toast('マスターに登録できませんでした', 'warn'); return ''; }
    }
    if (!(await addContacts(field, co, people))) return '';
    toast((exists ? '担当者に登録しました：' : '＋ ' + KIND[field].t + 'のマスターに登録しました：') + co + '（' + people.length + ' 人）');
    return exists ? 'contact' : 'added';
  }
  window.maddrRegisterCompany = registerCompany;
  window.maddrIsMaster = isMaster;
  window.maddrNeedsRequest = () => typeof window.statsIsApprovalOn === 'function' && window.statsIsApprovalOn();
  // 会社名の下書き：そのメールの署名 → ドメイン（フリーメールはドメインから作らない）
  window.maddrGuessCompany = function (body, email) {
    const dom = domOf(email);
    return pickCompanyLine(body, dom) || (dom && !isFree(dom) ? guessFromDomain(dom) : '');
  };
  function readForm() {
    const F = st.form; if (!F) return;
    const k = $('maddrFKind'); if (k) F.field = k.value;
    const c = $('maddrFCo'); if (c) { if (F.type === 'newco' && c.value !== F.company) F.draftFrom = ''; F.company = c.value; }
    const n = $('maddrFName'); if (n) F.name = n.value;
    document.querySelectorAll('#statsPane-mailaddr [data-mi]').forEach(e => { F.pick[+e.dataset.mi] = e.checked; });
    document.querySelectorAll('#statsPane-mailaddr [data-mn]').forEach(e => { F.names[+e.dataset.mn] = e.value; });
  }
  function openForm(type, key, addrs, x) {
    const dom = domOf(addrs[0]);
    const all = st.rows.map(classify);
    const nameOf = a => ((all.find(y => y.addr === a) || {}).name || '');
    const field = x && x.kind && x.kind !== 'own' ? x.kind : 'customer';
    const F = { type, key, addrs, dom, field, company: x && x.company || '', name: nameOf(addrs[0]), names: addrs.map(nameOf), pick: addrs.map(() => true), draftFrom: '' };
    if (type === 'newco') {
      if (!isFree(dom)) { F.company = guessFromDomain(dom); F.draftFrom = F.company ? 'dom' : ''; }
      sigDraft(addrs).then(t => { if (t && st.form === F && (F.draftFrom || !F.company)) { F.company = t; F.draftFrom = 'sig'; render(); } });
    } else if (!F.company) {
      const l = companies(field); F.company = l[0] || '';
    }
    st.form = F; render();
    const f = document.querySelector('#statsPane-mailaddr .maddr-form input, #statsPane-mailaddr .maddr-form select');
    if (f) f.focus();
  }

  // ---- 操作 ----
  function onClick(e) {
    const b = e.target.closest('[data-ma]'); if (!b || !pane() || !pane().contains(b)) return;
    const a = b.dataset.ma, addr = b.dataset.a, d = b.dataset.d;
    const row = addr ? classify(st.rows.find(x => x.addr === addr) || { addr }) : null;
    const grpUnreg = d ? st.rows.map(classify).filter(x => domOf(x.addr) === d && !x.kind && !x.rule).map(x => x.addr) : [];
    switch (a) {
      case 'reload': load(true); break;
      case 'filter': st.filter = b.dataset.f; render(); break;
      case 'lbl': st.lbl = st.lbl === b.dataset.l ? '' : b.dataset.l; render(); break;
      case 'cases': st.cases.has(addr) ? st.cases.delete(addr) : st.cases.add(addr); render(); break;
      case 'chat': if (typeof window.opsMailOpen === 'function') window.opsMailOpen(b.dataset.t, titleOf(b.dataset.t)); break;
      case 'case': if (typeof window.opsOpenTarget === 'function') window.opsOpenTarget(b.dataset.t); break;
      case 'master': window.statsJumpToMaster(b.dataset.f, b.dataset.c, true); break;
      case 'contact': openForm('contact', 'a:' + addr, [addr], row); break;
      case 'newco': openForm('newco', 'a:' + addr, [addr], row); break;
      case 'dnewco': if (grpUnreg.length) openForm('newco', 'd:' + d, grpUnreg, null); break;
      case 'fclose': st.form = null; render(); break;
      case 'fsave': saveForm(); break;
      case 'trust': setRule(addr, 'trust'); break;
      case 'ignore': setRule(addr, 'ignore'); break;
      case 'unrule': delRule(addr); break;
      case 'dtrust': setRule('@' + d, 'trust'); break;
      case 'dignore': setRule('@' + d, 'ignore'); break;
      case 'dunrule': delRule('@' + d); break;
      case 'own': ownChange('addr', addr, true); break;
      case 'down': ownChange('dom', d, true); break;
      case 'delown': ownChange(b.dataset.k, b.dataset.v, false); break;
      case 'delrule': delRule(b.dataset.v); break;
      case 'delbox': delBoxTrust(b.dataset.k, b.dataset.v); break;
    }
  }
  function onChange(e) {
    const P = pane(); if (!P || !P.contains(e.target)) return;
    if (e.target.id === 'maddrFKind') {
      readForm();
      const F = st.form; if (F && F.type === 'contact') { const l = companies(F.field); if (!l.includes(F.company)) F.company = l[0] || ''; }
      render();
    } else if (e.target.id === 'maddrFCo' && st.form && st.form.type === 'contact' && e.target.value === NEW_CO) {
      const F = st.form, x = classify(st.rows.find(y => y.addr === F.addrs[0]) || { addr: F.addrs[0] });
      openForm('newco', F.key, F.addrs, Object.assign({}, x, { kind: F.field, company: '' }));
    } else if (e.target.id === 'maddrFCo' && st.form && st.form.type === 'newco') { readForm(); render(); }
  }
  function onInput(e) {
    if (e.target.id === 'maddrQ') { st.q = e.target.value; render(); }
    else if (st.form && pane() && pane().contains(e.target) && e.target.closest('.maddr-form')) readForm();
  }
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);

  document.addEventListener('opslabels', () => { const P = pane(); if (P && P.classList.contains('is-active')) render(); });
  window.maddrRender = function () { render(); load(false); if (window.OpsLabels) window.OpsLabels.load(); };
  window.maddrClassify = classify;   // 試験用
  window.maddrPickCompanyLine = pickCompanyLine;
  window.maddrGuessFromDomain = guessFromDomain;
})();
