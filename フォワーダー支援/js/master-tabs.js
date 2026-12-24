// お客様マスター詳細のタブ化（Design 回答 2026-11・案1）：上に基本情報（名称・ふりがな・英語名称・取引形態・経由する同業者／先のお客様）、
// タブ「担当者｜会社の詳細・タグ｜取引ルール｜メモ・添付」（要約つき）、保存バーは下に常時表示。
// stats.js の statsToggleMasterDetail が作る詳細（#mdDetailModal）の要素を並べ替えるだけ（入力欄の id・保存処理・添付・取引ルールは変えない）。
(function () {
  'use strict';
  const $ = (r, s) => r.querySelector(s);
  function holder(root, id, cls) { const e = root.querySelector('#' + id); return e ? (e.closest(cls) || e) : null; }
  function organize(modal) {
    const form = $(modal, '.master-detail-form'), body = $(modal, '.md-modal-body'), box = $(modal, '.md-modal');
    if (!form || !body || !box || modal.dataset.mtDone) return; modal.dataset.mtDone = '1';
    const actions = $(form, '.master-detail-actions'), attach = $(modal, '.master-attach-box'), cr = $(modal, '.cr-section'), mn = $(modal, '.mn-section'), cc = $(modal, '.cc-section'), ir = $(modal, '.ir-section'), nt = $(modal, '.nt-section');
    const L = (id) => holder(form, id, '.master-detail-label');
    const isAg = modal.dataset.mtField === 'agent';   // 代理店（2026-12）：サブコンと同じ並び（メール取込ルールは無い）
    const isSv = modal.dataset.mtField === 'sv' || isAg;
    const basic = [L('md_furigana'), L('md_enName'), L('md_dealType'), L('md_contractType'), L('md_via'), L('md_referrer'), L('md_referralNote'), holder(form, 'md_viaChildren', '.master-detail-via'), holder(form, 'md_twin', '.master-detail-twin')].filter(Boolean);
    const people = [holder(form, 'md_contacts', '.master-detail-contacts')].filter(Boolean);
    const company = isSv
      ? [L('md_location'), L('md_website'), holder(form, 'md_svTypes', '.master-detail-tags'), L('md_hqCountry'), holder(form, 'md_agencyOf', '.master-detail-agency'), holder(form, 'md__agents', '.master-detail-agents'), holder(form, 'md_areas', '.master-detail-areas'), L('md_group')].filter(Boolean)
      : [L('md_business'), L('md_features'), L('md_location'), L('md_mainGoods'), L('md_destCountry'), L('md_tendency'), L('md_website'), holder(form, 'md_tags', '.master-detail-tags')].filter(Boolean);
    const sites = [holder(form, 'md_sites', '.master-detail-contacts')].filter(Boolean);
    const memo = [L('md_memo')].filter(Boolean);
    // 基本情報
    const top = document.createElement('div'); top.className = 'mt-basic';
    basic.forEach(e => top.appendChild(e));
    // 🤝 お互いさま（2026-12・js/reciprocity.js）：お客様としてもサブコンとしても見積に出てくる会社だけ、もらった仕事と出した仕事のつり合いを出す
    if (typeof window.rcpMount === 'function') { const rb = document.createElement('div'); rb.className = 'rcp-md'; rb.hidden = true; top.appendChild(rb); window.rcpMount(rb, modal.dataset.mtField, modal.dataset.mtValue || ''); }
    // タブ
    const bar = document.createElement('div'); bar.className = 'mt-tabs'; bar.setAttribute('role', 'tablist');
    const panels = {};
    const defs = isSv
      ? (isAg ? [['people', '担当者'], ['jobs', '📂 案件'], ['company', '会社の詳細・エリア'], ['news', 'ニュース'], ['memo', 'メモ・添付']] : [['people', '担当者'], ['jobs', '📂 案件'], ['company', '会社の詳細・種別・エリア'], ['mail', 'メール取込ルール'], ['news', 'ニュース'], ['memo', 'メモ・添付']])
      : [['people', '担当者'], ['jobs', '📂 案件'], ['sites', '倉庫・配送先'], ['company', '会社の詳細・タグ'], ['cases', '顧客カルテ'], ['rules', '取引ルール'], ['news', 'ニュース'], ['memo', 'メモ・添付']];
    // 📂 案件（2026-12・js/master-cases.js）：この会社が出てくる見積・進行の一覧。保存ボタンとは関係なく、その場で読み込む
    defs.forEach(([k, label]) => {
      const p = document.createElement('div'); p.className = 'mt-panel'; p.dataset.mt = k; p.setAttribute('role', 'tabpanel'); panels[k] = p;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'mt-tab'; b.dataset.mt = k; b.setAttribute('role', 'tab');
      b.innerHTML = label + ' <span class="mt-sum"></span>'; b.addEventListener('click', () => show(k)); bar.appendChild(b);
    });
    people.forEach(e => panels.people.appendChild(e)); if (panels.sites) sites.forEach(e => panels.sites.appendChild(e)); company.forEach(e => panels.company.appendChild(e));
    if (cr) panels.rules.appendChild(cr); if (mn) panels.news.appendChild(mn); if (nt) panels.news.appendChild(nt); if (cc) panels.cases.appendChild(cc); if (ir && panels.mail) panels.mail.appendChild(ir); memo.forEach(e => panels.memo.appendChild(e)); if (attach) panels.memo.appendChild(attach);
    if (panels.jobs && typeof window.mlkMount === 'function') window.mlkMount(panels.jobs, modal.dataset.mtField, modal.dataset.mtValue || '', t => { const s = bar.querySelector('.mt-tab[data-mt="jobs"] .mt-sum'); if (s) { s.textContent = t || ''; s.hidden = !t; } });
    form.innerHTML = ''; form.appendChild(top); form.appendChild(bar); defs.forEach(([k]) => form.appendChild(panels[k]));
    // 保存バー：下に常時表示（本文のスクロールの外）
    if (actions) { const foot = document.createElement('div'); foot.className = 'mt-foot'; foot.appendChild(actions); box.appendChild(foot); }
    body.classList.add('mt-body');
    function show(k) {
      bar.querySelectorAll('.mt-tab').forEach(b => { const on = b.dataset.mt === k; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
      defs.forEach(([kk]) => panels[kk].hidden = kk !== k);
    }
    // 取引形態に応じた条件表示：同業者のときだけ「先のお客様」を出す
    const deal = modal.querySelector('#md_dealType'), kids = holder(form, 'md_viaChildren', '.master-detail-via');
    const fwd = window.MD_DEAL_FWD || '同業者（フォワーダー・代理店）';
    const cond = () => { if (kids) kids.hidden = !!deal && deal.value !== fwd && deal.value !== '海外代理店' && !kids.querySelector('.stats-md-via-chip'); };
    if (deal) deal.addEventListener('change', cond); cond();
    // 要約
    const sum = (k, t) => { const s = bar.querySelector('.mt-tab[data-mt="' + k + '"] .mt-sum'); if (s) { s.textContent = t || ''; s.hidden = !t; } };
    function refresh() {
      const named = [...modal.querySelectorAll('#md_contacts .md-contact-name')].filter(i => i.value.trim()).length;
      sum('people', named ? named + '名' : '');
      const siteN = [...modal.querySelectorAll('#md_sites .md-site-row')].filter(r => [...r.querySelectorAll('input')].some(i => i.value.trim())).length;
      sum('sites', siteN ? siteN + '件' : '');
      const tags = modal.querySelectorAll(isSv ? '#md_svTypes .stats-md-tag-chip, #md_areas .stats-md-tag-chip' : '#md_tags .stats-md-tag-chip').length;
      const filled = (isSv ? ['md_location', 'md_website', 'md_group'] : ['md_business', 'md_features', 'md_location', 'md_mainGoods', 'md_destCountry', 'md_tendency', 'md_website']).filter(i => (modal.querySelector('#' + i)?.value || '').trim()).length;
      sum('company', [filled ? filled + '項目' : '', tags ? (isSv ? '種別・エリア' : 'タグ') + tags : ''].filter(Boolean).join('・'));
      const items = modal.querySelectorAll('#crPanel .cr-item:not(.is-retired)'), strict = modal.querySelectorAll('#crPanel .cr-item.cr-lv-strict:not(.is-retired)').length;
      sum('rules', items.length ? items.length + '件' + (strict ? '・厳守' + strict : '') : '');
      const cItems = modal.querySelectorAll('#ccPanel .cc-item'), cOpen = modal.querySelectorAll('#ccPanel .cc-st-open').length; sum('cases', cItems.length ? cItems.length + '件' + (cOpen ? '・未解決' + cOpen : '') : '');
      const nItems = modal.querySelectorAll('#mnPanel .mn-item').length; sum('news', nItems ? nItems + '件' : '');
      const irN = modal.querySelectorAll('#irPanel .ir-row').length, irC = (modal.querySelector('#irPanel .ir-ccy')?.value || ''); sum('mail', [irN ? irN + '件' : '', irC].filter(Boolean).join('・'));
      const att = modal.querySelectorAll('#mdAttachList .master-attach-item').length, memoV = (modal.querySelector('#md_memo')?.value || '').trim();
      sum('memo', [memoV ? 'メモあり' : '', att ? '添付' + att : ''].filter(Boolean).join('・'));
    }
    ['input', 'change', 'click'].forEach(t => modal.addEventListener(t, () => setTimeout(refresh, 0)));
    ['#mdAttachList', '#crPanel', '#mnPanel', '#ccPanel', '#irPanel'].forEach(s => { const e = modal.querySelector(s); if (e) new MutationObserver(refresh).observe(e, { childList: true, subtree: true }); });
    const strictInit = () => modal.querySelector('#crPanel .cr-item.cr-lv-strict:not(.is-retired)');
    // 他の画面から「このタブで開く」と頼まれたとき（statsJumpToMaster(field, name, 'news') など）はそのタブ
    const want = window.__mtWantTab; window.__mtWantTab = '';
    show(want && panels[want] ? want : 'people'); refresh();
    if (want && panels[want]) bar.querySelector('.mt-tab[data-mt="' + want + '"]').scrollIntoView({ block: 'nearest', inline: 'nearest' });
    // 厳守の取引ルールがあるときは「取引ルール」タブを開いて見せる（取りこぼし防止・タブの指定があるときは除く）
    setTimeout(() => { if (!(want && panels[want]) && strictInit()) show('rules'); refresh(); }, 600);
  }

  // ---- 詳細ドロワー（Design 29・④）：「● 編集中（未保存）」の印と、未保存で閉じるときの確認・背景クリックで閉じる ----
  function dirtyHook() {
    const close0 = window.statsCloseMasterDetail;
    if (typeof close0 !== 'function' || close0.__mtd) return false;
    const closeG = function (opt) {
      const m = document.getElementById('mdDetailModal');
      if (!m || !m.dataset.mtDirty || m.dataset.mtSkip || (opt && opt.force) || typeof window.uiConfirm !== 'function') return close0.apply(this, arguments);
      if (m.dataset.mtAsking) return;
      m.dataset.mtAsking = '1';
      window.uiConfirm({ title: '保存していない変更があります', lines: ['このまま閉じると、入力した内容は失われます。', m.dataset.mtDirty ? '変更：' + m.dataset.mtDirty : ''].filter(Boolean), okLabel: '破棄して閉じる', danger: true }).then(ok => {
        delete m.dataset.mtAsking; if (ok) close0.call(window);
      });
    };
    closeG.__mtd = true; window.statsCloseMasterDetail = closeG;
    ['statsSaveMasterDetail', 'statsDeleteMasterDetail'].forEach(n => {   // 保存・削除のあとの閉じるは確認なし
      const f = window[n]; if (typeof f !== 'function' || f.__mtd) return;
      const w = function () { const m = document.getElementById('mdDetailModal'); if (m) m.dataset.mtSkip = '1'; try { return f.apply(this, arguments); } finally { if (m) setTimeout(() => { delete m.dataset.mtSkip; }, 15000); } };
      w.__mtd = true; window[n] = w;
    });
    return true;
  }
  function setupDrawer(m) {
    if (!m || m.dataset.mtDrawer) return; m.dataset.mtDrawer = '1';
    const head = m.querySelector('.md-modal-head'), closeBtn = head && head.querySelector('.md-modal-close');
    if (head) { const d = document.createElement('span'); d.className = 'mt-dirty'; d.hidden = true; d.textContent = '● 編集中（未保存）'; head.insertBefore(d, closeBtn); }
    const names = new Set();
    const mark = (e) => {
      const t = e.target; if (!t || !/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || t.type === 'file' || !t.closest('.master-detail-form, .mt-basic, .mt-panel')) return;
      if (t.closest('#crPanel, #ccPanel, #mnPanel, .mlk-wrap')) return;   // ルール・カルテ・ニュースは、それぞれの画面で保存するため対象外
      const lb = t.closest('.master-detail-label, .master-detail-contacts, .master-detail-tags, .master-detail-areas, .master-detail-via, .master-detail-twin'); const nm = lb ? (lb.textContent || '').trim().split(/[\n：:]/)[0].slice(0, 12) : '';
      if (nm) names.add(nm); m.dataset.mtDirty = [...names].join('・') || '入力あり';
      const d = m.querySelector('.mt-dirty'); if (d) { d.hidden = false; d.title = '変更：' + m.dataset.mtDirty; }
    };
    m.addEventListener('input', mark); m.addEventListener('change', mark);
    m.addEventListener('mousedown', e => { if (e.target === m) m.dataset.mtBd = '1'; else delete m.dataset.mtBd; });
    m.addEventListener('click', e => { if (e.target === m && m.dataset.mtBd) { delete m.dataset.mtBd; window.statsCloseMasterDetail(); } });
  }

  // 他の画面から飛んできたときは、詳細の見出しにも［← ○○に戻る］（上部の戻るバーは詳細の裏に隠れるため）
  function backBtn(m) {
    if (!m) return;
    const head = m.querySelector('.md-modal-head'); if (!head) return;
    const label = typeof window.statsMasterReturnLabel === 'function' ? window.statsMasterReturnLabel() : '';
    let b = head.querySelector('.md-back-btn');
    if (!label) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'md-back-btn';
      b.addEventListener('click', () => window.statsMasterGoBack && window.statsMasterGoBack());
      head.insertBefore(b, head.firstChild);
    }
    b.textContent = '← ' + label + 'に戻る';
  }
  function hook() {
    const orig = window.statsToggleMasterDetail;
    if (typeof orig !== 'function' || orig.__mt) return false;
    const w = function (field, value, btn) {
      const r = orig.apply(this, arguments);
      dirtyHook(); setupDrawer(document.getElementById('mdDetailModal'));
      if (field === 'customer' || field === 'sv' || field === 'agent') { const m = document.getElementById('mdDetailModal'); if (m) { m.dataset.mtField = field; m.dataset.mtValue = value || ''; organize(m); } }
      window.__mtWantTab = '';
      backBtn(document.getElementById('mdDetailModal'));
      return r;
    };
    w.__mt = true; window.statsToggleMasterDetail = w; return true;
  }
  if (!hook()) window.addEventListener('load', hook);
})();
