// 見積ダッシュボード上部の整理（Design 20「案D＋タグ T2」・2026-11）。
// 既存の DOM（統計タイル・範囲チップ・検索・並び替え・カード／リスト・詳細検索・タグ欄）は残したまま、表示だけ組み替える薄い層。
//  ・見出し行：要フォロー／未取込の札（0 件は出さない）・［＋ 新しい見積を作る］・［▶ 作業中の見積に戻る］（作業中だけ）・［⋯］（自由入力で保管／かんたん・詳細表示）
//  ・ステータスのチップ 1 行（全体・作業中・提示済み・受注・完了＋「その他 ▾」）…隠したタイルを押して既存の絞り込みを動かす
//  ・道具の 1 行：範囲 ▾／検索／🏷 タグ ▾／🔎 絞り込み／表示 ▾（スマホは下から出るシート）
//  ・タグのパネル：検索・選択中（すべて含む／どれか含む）・よく使う 10・最近使った・すべてのタグ・N 件を見る
// 絞り込みの状態は cloud.js が持つ（cloudTagState／cloudTagToggle ほか）。ここは見せ方だけ。
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const OTHERS = ['ヨコヨコ提示', '失注', '辞退', '保留'];
  let built = false, tagQuery = '', tagAll = false, openId = '', raf = 0;

  function root() { return $('qpDashboard'); }

  function build() {
    const d = root(); if (!d || built) return;
    const head = d.querySelector('.qpd-head'), tools = d.querySelector('.qpd-tools'), stats = $('qpdStats');
    if (!head || !tools || !stats) return;
    built = true;
    d.classList.add('dt-on');

    // --- 見出し行 ---
    const title = head.querySelector('.qpd-title');
    const badges = document.createElement('span'); badges.id = 'dtBadges'; badges.className = 'dt-badges';
    title.after(badges);
    const acts = head.querySelector('.qpd-head-actions');
    const more = document.createElement('div'); more.className = 'dt-pop-wrap';
    more.innerHTML = '<button type="button" class="dt-icon-btn" id="dtMoreBtn" aria-haspopup="true" aria-expanded="false" title="その他（自由入力で保管・かんたん／詳細表示）">⋯</button>' +
      '<div class="dt-pop dt-pop-right" id="dtMorePop" role="menu" hidden><p class="dt-pop-lbl">表示モード</p><div id="dtUimSlot"></div><hr><div id="dtStoreSlot"></div></div>';
    acts.appendChild(more);
    const sw = acts.querySelector('.uim-switch'); if (sw) $('dtUimSlot').appendChild(sw);
    const st = acts.querySelector('.qpd-store'); if (st) $('dtStoreSlot').appendChild(st);

    // --- ステータスのチップ ---
    const chips = document.createElement('div'); chips.id = 'dtChips'; chips.className = 'dt-chips'; chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'ステータス');
    stats.before(chips);
    // --- 担当（フォロー）の帯：人ごとの進行中の件数。押すとその人の案件だけ／「未フォロー」だけに絞る（順位や色の判定は付けない）---
    const flw = document.createElement('div'); flw.id = 'dtFollow'; flw.className = 'dt-follow'; flw.setAttribute('role', 'group'); flw.setAttribute('aria-label', 'フォロー担当');
    chips.after(flw);
    // --- ⭐ 自分の優先度の絞り込み（ステータスのチップの下・js/quote/case-priority.js）---
    const pri = document.createElement('div'); pri.id = 'dtPrio'; pri.className = 'dt-prio'; pri.setAttribute('role', 'group'); pri.setAttribute('aria-label', '自分の優先度で絞り込み');
    chips.after(pri);

    // --- 道具の 1 行 ---
    const bar = document.createElement('div'); bar.id = 'dtBar'; bar.className = 'dt-bar';
    bar.innerHTML =
      '<label class="dt-scope" id="dtScopeWrap"><span class="dt-sr">案件の範囲</span><select id="dtScope" aria-label="案件の範囲"></select></label>' +
      '<div class="dt-scope-seg" id="dtScopeSeg" role="group" aria-label="案件の範囲" hidden></div>' +
      '<div class="dt-search-slot" id="dtSearchSlot"></div>' +
      '<div class="dt-pop-wrap"><button type="button" class="dt-btn" id="dtTagBtn" aria-haspopup="true" aria-expanded="false">🏷 タグ <span class="dt-n" id="dtTagN" hidden></span> ▾</button>' +
        '<div class="dt-pop dt-sheet" id="dtTagPop" role="dialog" aria-label="タグで絞り込み" hidden></div></div>' +
      '<div class="dt-pop-wrap"><button type="button" class="dt-btn" id="dtFilterBtn" aria-haspopup="true" aria-expanded="false">🔎 絞り込み <span class="dt-n" id="dtFilterN" hidden></span></button>' +
        '<div class="dt-pop dt-sheet" id="dtFilterPop" role="dialog" aria-label="絞り込み" hidden><div class="dt-sheet-head"><b>🔎 絞り込み</b><button type="button" class="dt-x" data-dt-close aria-label="閉じる">✕</button></div><div id="dtFilterSlot"></div></div></div>' +
 '<button type="button" class="dt-btn" id="dtRankBtn" aria-expanded="false" aria-controls="qpdSide">🏆 ランキング</button>' +
      '<button type="button" class="dt-btn" id="dtWeekBtn" aria-pressed="false" title="提出期限・有効期限などを、今日から 7 日の予定表で見る" onclick="qpdToggleWeek()">📅 週</button>' +
      '<div class="dt-pop-wrap"><button type="button" class="dt-btn" id="dtViewBtn" aria-haspopup="true" aria-expanded="false">表示 ▾</button>' +
        '<div class="dt-pop dt-sheet" id="dtViewPop" role="dialog" aria-label="表示" hidden><div class="dt-sheet-head"><b>表示</b><button type="button" class="dt-x" data-dt-close aria-label="閉じる">✕</button></div><div id="dtViewSlot"></div></div></div>';
    tools.prepend(bar);
    const sel = $('qpdSelectedTags') || document.createElement('div');   // 選んだタグの行（道具の下）
    sel.id = 'dtSelTags'; sel.className = 'dt-seltags'; sel.hidden = true; bar.after(sel);

    // 既存の部品を新しい場所へ「要素ごと」移す（id・onclick・状態はそのまま）
    const sw2 = tools.querySelector('.qpd-search-wrap'); if (sw2) $('dtSearchSlot').appendChild(sw2);
    const adv = $('qpdAdv'); if (adv) { adv.classList.add('dt-adv'); $('dtFilterSlot').appendChild(adv); adv.hidden = false; }
    const sort = tools.querySelector('.qpd-sort'); if (sort) $('dtViewSlot').appendChild(sort);
    const seg = tools.querySelector('.qpd-view-seg'); if (seg) $('dtViewSlot').appendChild(seg);
    const link = $('qpdLinkModeBtn'); if (link) $('dtViewSlot').appendChild(link);
    $('dtViewSlot').insertAdjacentHTML('beforeend', '<button type="button" class="dt-btn dt-rank-in" id="dtRankBtn2">🏆 ランキング</button>');
    $('dtViewSlot').insertAdjacentHTML('beforeend', '<div class="dt-pop-foot"><button type="button" class="dt-btn dt-primary" data-dt-close>閉じる</button></div>');
    // 絞り込み（F3）：最初は「輸送モード」と「ルート（積み地→揚げ地）」だけ。インコタームズ・船会社は［さらに条件］の中。
    // 元の select／入力欄は移すだけ（値・onchange・id はそのまま）。チップは見た目だけで、同じ select に値を入れる
    const mkGrp = (cls, label, ...els) => { const g = document.createElement('div'); g.className = 'dt-fgrp ' + cls; g.insertAdjacentHTML('beforeend', '<span class="dt-flbl">' + esc(label) + '</span>'); els.forEach(e => e && g.appendChild(e)); return g; };
    const selMode = $('qpdFilterMode'), selInco = $('qpdFilterInco'), inPol = $('qpdFilterPol'), inPod = $('qpdFilterPod'), inCar = $('qpdFilterCarrier');
    if (selMode && selInco && inPol && inPod && inCar && !$('dtModeChips')) {
      const chipsMode = document.createElement('div'); chipsMode.className = 'dt-chips'; chipsMode.id = 'dtModeChips';
      const gMode = mkGrp('dt-g-mode', '輸送モード', chipsMode); gMode.appendChild(selMode); selMode.classList.add('dt-hide');
      const rowRoute = document.createElement('div'); rowRoute.className = 'dt-route';
      inPol.setAttribute('placeholder', '積み地'); inPod.setAttribute('placeholder', '揚げ地');
      rowRoute.appendChild(inPol); rowRoute.insertAdjacentHTML('beforeend', '<span class="dt-arrow">→</span>'); rowRoute.appendChild(inPod);
      const gRoute = mkGrp('dt-g-route', 'ルート', rowRoute);
      const chipsInco = document.createElement('div'); chipsInco.className = 'dt-chips'; chipsInco.id = 'dtIncoChips';
      const gInco = mkGrp('dt-g-inco', 'インコタームズ', chipsInco); gInco.appendChild(selInco); selInco.classList.add('dt-incosel');
      const gCar = mkGrp('dt-g-car', '船会社・NVOCC・航空会社', inCar);
      const more = document.createElement('div'); more.id = 'dtFilterMore'; more.className = 'dt-fmore'; more.hidden = true; more.append(gInco, gCar);
      const moreBtn = document.createElement('button'); moreBtn.type = 'button'; moreBtn.id = 'dtFilterMoreBtn'; moreBtn.className = 'dt-btn dt-morebtn';
      moreBtn.innerHTML = '<span>さらに条件<b id="dtFilterMoreN"></b></span><span id="dtFilterMoreArw">▾</span>';
      moreBtn.addEventListener('click', e => { e.stopPropagation(); setMore(more.hidden); });
      // 👤 担当者（作成・更新した人＝関わった全員）。チップは cloudPersonState() から毎回作る
      const chipsPer = document.createElement('div'); chipsPer.className = 'dt-chips dt-perchips'; chipsPer.id = 'dtPersonChips';
      const gPer = mkGrp('dt-g-person', '担当者（作成・更新した人）', chipsPer);
      adv.prepend(gMode, gRoute, gPer, moreBtn, more);
    }
    const advClr = $('dtFilterSlot').querySelector('.qpd-adv-clear'); if (advClr) advClr.classList.add('dt-hide');
    $('dtFilterSlot').insertAdjacentHTML('beforeend', '<div class="dt-pop-foot dt-bar2"><button type="button" class="dt-btn" id="dtFilterReset">リセット</button><button type="button" class="dt-btn dt-primary" id="dtFilterSee" data-dt-close>件を見る</button></div>');

    wire();
    refresh();
  }

  // ---- 絞り込み（F3）：チップは元の select と同じ値を入れるだけ ----
  function setMore(open) { const m = $('dtFilterMore'); if (!m) return; m.hidden = !open; fitPop($('dtFilterPop')); const a = $('dtFilterMoreArw'); if (a) a.textContent = open ? '▴' : '▾'; }
  function chipsHtml(items, cur, kind) {
    return items.map(it => '<button type="button" class="dt-fchip" data-dt-fchip="' + kind + '" data-v="' + esc(it.v) + '" aria-pressed="' + (cur === it.v) + '">' + esc(it.t) + '</button>').join('');
  }
  function syncFilterChips() {
    const selMode = $('qpdFilterMode'), selInco = $('qpdFilterInco'); if (!selMode || !selInco) return;
    const opts = sel => [...sel.options].map(o => o.value).filter(Boolean);
    const cm = $('dtModeChips'); if (cm) cm.innerHTML = chipsHtml([{ v: '', t: 'すべて' }].concat(opts(selMode).map(v => ({ v, t: v }))), selMode.value, 'mode');
    const top = ['EXW', 'FOB', 'CIF', 'DAP'], all = opts(selInco);
    const shown = top.filter(v => all.includes(v)), others = all.filter(v => !top.includes(v));
    const ci = $('dtIncoChips');
    if (ci) ci.innerHTML = chipsHtml([{ v: '', t: 'すべて' }].concat(shown.map(v => ({ v, t: v }))), selInco.value, 'inco') +
      (others.length ? '<button type="button" class="dt-fchip" data-dt-fother="1" aria-pressed="' + (!!selInco.value && !top.includes(selInco.value)) + '">その他</button>' : '');
    selInco.classList.toggle('dt-open', !!selInco.value && !top.includes(selInco.value) || selInco.classList.contains('dt-open') && others.length > 0);
    // さらに条件の数（インコタームズ・船会社）。使っているときは自動で開く
    const n = ['qpdFilterInco', 'qpdFilterCarrier'].filter(id => { const e = $(id); return e && String(e.value || '').trim(); }).length;
    const nb = $('dtFilterMoreN'); if (nb) nb.textContent = n ? '（' + n + '）' : '';
    if (n && $('dtFilterMore') && $('dtFilterMore').hidden && !$('dtFilterMore').dataset.userClosed) setMore(true);
  }
  function syncPersonChips() {
    const box = $('dtPersonChips'); if (!box || typeof window.cloudPersonState !== 'function') return;
    const st = window.cloudPersonState();
    if (!st.people.length) { box.innerHTML = '<span class="dt-muted">まだ案件がありません</span>'; return; }
    box.innerHTML = '<button type="button" class="dt-fchip" data-dt-person="" aria-pressed="' + !st.sel + '">すべて</button>' +
      st.people.map(p => '<button type="button" class="dt-fchip dt-perchip' + (p.me ? ' is-me' : '') + '" data-dt-person="' + esc(p.email) + '" aria-pressed="' + (st.sel === p.email) + '" title="' + esc(p.name + ' さんが作成または更新した案件 ' + p.n + ' 件') + '">' +
        '<span class="dt-perav" style="background:' + esc(p.color) + '">' + esc(p.label || '?') + '</span>' + esc(p.name) + (p.me ? '（あなた）' : '') + '<b class="dt-pern">' + p.n + '</b></button>').join('');
  }
  function onFilterChipClick(e) {
    const pc = e.target.closest('[data-dt-person]');
    if (pc) { e.stopPropagation(); if (typeof window.cloudFilterPerson === 'function') window.cloudFilterPerson(pc.dataset.dtPerson === '' ? '' : (window.cloudPersonState().sel === pc.dataset.dtPerson ? '' : pc.dataset.dtPerson)); return true; }
    const t = e.target.closest('[data-dt-fchip],[data-dt-fother]'); if (!t) return false;
    e.stopPropagation();
    if (t.dataset.dtFother) { const s = $('qpdFilterInco'); s.classList.toggle('dt-open'); return true; }
    const sel = $(t.dataset.dtFchip === 'mode' ? 'qpdFilterMode' : 'qpdFilterInco'); if (!sel) return true;
    sel.value = t.dataset.v; if (t.dataset.dtFchip === 'inco') sel.classList.remove('dt-open');
    sel.dispatchEvent(new Event('change', { bubbles: true })); syncFilterChips(); return true;
  }

  // ---- 開閉 ----
  const POPS = { dtMore: ['dtMoreBtn', 'dtMorePop'], dtTag: ['dtTagBtn', 'dtTagPop'], dtFilter: ['dtFilterBtn', 'dtFilterPop'], dtView: ['dtViewBtn', 'dtViewPop'], dtChipMore: ['dtChipMoreBtn', 'dtChipMorePop'] };
  function closeAll(except) {
    Object.keys(POPS).forEach(k => {
      if (k === except) return;
      const b = $(POPS[k][0]), p = $(POPS[k][1]); if (!b || !p) return;
      p.hidden = true; b.setAttribute('aria-expanded', 'false');
    });
    if (!except) { openId = ''; document.body.classList.remove('dt-sheet-open'); }
  }
  // 右の道具のパネルが画面の右へはみ出すとき（1100px 前後）は、ボタンの右端にそろえて内側へ開く
  function fitPop(p) {
    if (!p || p.hidden || p.id === 'dtMorePop') return;
    p.classList.remove('dt-pop-right');
    if (window.matchMedia('(max-width:600px)').matches) return;
    const r = p.getBoundingClientRect(), vw = document.documentElement.clientWidth;
    if (r.right > vw - 8) p.classList.add('dt-pop-right');
  }
  function toggle(key) {
    const b = $(POPS[key][0]), p = $(POPS[key][1]); if (!b || !p) return;
    const open = p.hidden; closeAll(open ? key : null);
    p.hidden = !open; b.setAttribute('aria-expanded', open ? 'true' : 'false'); openId = open ? key : '';
    document.body.classList.toggle('dt-sheet-open', open && /Tag|Filter|View|ChipMore/.test(key) && window.matchMedia('(max-width:600px)').matches);
    if (open) fitPop(p);
    if (open && key === 'dtTag') { renderTagPop(); const i = $('dtTagSearch'); if (i && !window.matchMedia('(pointer:coarse)').matches) i.focus(); }
  }
  function wire() {
    const d = root();
    d.addEventListener('click', e => {
      const b = e.target.closest('#dtMoreBtn,#dtTagBtn,#dtFilterBtn,#dtViewBtn,#dtChipMoreBtn');
      if (b) { e.stopPropagation(); toggle({ dtMoreBtn: 'dtMore', dtTagBtn: 'dtTag', dtFilterBtn: 'dtFilter', dtViewBtn: 'dtView', dtChipMoreBtn: 'dtChipMore' }[b.id]); return; }
      if (e.target.closest('[data-dt-close]')) { closeAll(null); return; }
      if (e.target.closest('#dtChipMorePop button[data-dt-st]')) { setTimeout(() => closeAll(null), 0); }
      if (e.target.closest('#dtMorePop .uim-switch button, #dtMorePop .qpd-store')) { setTimeout(() => closeAll(null), 0); }
    });
    document.addEventListener('click', e => { if (openId && !e.target.closest('.dt-pop-wrap')) closeAll(null); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && openId) { const k = POPS[openId][0]; closeAll(null); const b = $(k); if (b) b.focus(); } });
    // ステータスのチップ：隠したタイルを押す（既存の絞り込みがそのまま動く）
    $('dtChips').addEventListener('click', e => {
      const c = e.target.closest('[data-dt-st]'); if (!c) return;
      const tile = tileOf(c.dataset.dtSt); if (tile) tile.click();
    });
    $('dtPrio').addEventListener('click', e => {
      const b = e.target.closest('[data-dt-pr]'); if (!b) return;
      if (typeof window.cloudFilterPrio === 'function') window.cloudFilterPrio(b.dataset.dtPr);
    });
    $('dtFollow').addEventListener('click', e => {
      const b = e.target.closest('[data-dt-fl]'); if (!b) return;
      if (typeof window.cloudFilterFollower === 'function') window.cloudFilterFollower(b.dataset.dtFl);
    });
    $('dtBadges').addEventListener('click', e => {
      const c = e.target.closest('[data-dt-tile]'); if (!c) return;
      const t = document.querySelector('#qpdStats .qpd-stat--' + c.dataset.dtTile); if (t) t.click();
    });
    $('dtRankBtn').addEventListener('click', e => { e.stopPropagation(); toggleRank(); });
    $('dtRankBtn2').addEventListener('click', e => { e.stopPropagation(); closeAll(null); toggleRank(true); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && root().classList.contains('dt-rank-open')) toggleRank(false); });
    document.addEventListener('click', e => { if (root().classList.contains('dt-rank-open') && !e.target.closest('#qpdSide, #dtRankBtn')) toggleRank(false); });
    const sideClose = document.createElement('button'); sideClose.type = 'button'; sideClose.className = 'dt-x dt-side-x'; sideClose.setAttribute('aria-label', '閉じる'); sideClose.textContent = '✕';
    sideClose.addEventListener('click', () => toggleRank(false)); const side = $('qpdSide'); if (side) side.prepend(sideClose);
    $('dtScopeSeg').addEventListener('click', e => { const b = e.target.closest('[data-dt-scope]'); if (b && typeof window.cloudFilterScope === 'function') window.cloudFilterScope(b.dataset.dtScope); });
    $('dtScope').addEventListener('change', e => { if (typeof window.cloudFilterScope === 'function') window.cloudFilterScope(e.target.value); });
    // タグのパネル
    $('dtTagPop').addEventListener('click', onTagClick);
    $('dtTagPop').addEventListener('input', e => { if (e.target.id === 'dtTagSearch') { tagQuery = e.target.value; renderTagPop(true); } });
    $('dtTagPop').addEventListener('keydown', e => {
      if (e.target.id === 'dtTagSearch' && e.key === 'Enter' && !e.isComposing) {
        e.preventDefault(); const q = tagQuery.trim().toLowerCase(); if (!q) return;
        const st = window.cloudTagState(); const hit = st.list.find(c => c.tag.toLowerCase() === q) || st.list.find(c => c.tag.toLowerCase().includes(q));
        if (hit) { window.cloudTagToggle(hit.tag); tagQuery = ''; }
        else if (typeof window.quoteShowToast === 'function') window.quoteShowToast('⚠️ 該当するタグが見つかりません', 'warn', 2000);
      }
    });
    $('dtSelTags').addEventListener('click', onTagClick);
    // 絞り込み欄は入力のたびに件数バッジを更新
    $('dtFilterReset').addEventListener('click', e => { e.stopPropagation(); if (typeof window.qpdClearAdv === 'function') window.qpdClearAdv(); schedule(); });
    $('dtFilterPop').addEventListener('click', onFilterChipClick, true);
    $('dtFilterPop').addEventListener('input', schedule);
    $('dtFilterPop').addEventListener('change', schedule);
  }
  function toggleRank(force) {
    const d = root(), on = force === undefined ? !d.classList.contains('dt-rank-open') : !!force;
    d.classList.toggle('dt-rank-open', on);
    const b = $('dtRankBtn'); if (b) { b.setAttribute('aria-expanded', on ? 'true' : 'false'); b.classList.toggle('is-open', on); }
    document.body.classList.toggle('dt-rank-body', on && window.matchMedia('(max-width:600px)').matches);
  }
  function tileOf(val) {
    const tiles = [...document.querySelectorAll('#qpdStats .qpd-stat')];
    return tiles.find(t => (t.getAttribute('onclick') || '').indexOf("cloudFilterStatus('" + val + "')") >= 0);
  }

  // ---- タグ ----
  function onTagClick(e) {
    const t = e.target.closest('[data-dt-tag],[data-dt-tagx],[data-dt-mode],[data-dt-tagclear],[data-dt-tagall],[data-dt-custx],[data-dt-perx],[data-dt-prx],[data-dt-advx]'); if (!t) return;
    e.stopPropagation();
    if (t.dataset.dtAdvx) { const el = $(t.dataset.dtAdvx); if (el) { el.value = ''; el.classList.remove('dt-open'); } if (typeof window.qpdApplyAdv === 'function') window.qpdApplyAdv(); schedule(); return; }
    if (t.dataset.dtPrx != null) { if (typeof window.cloudFilterPrio === 'function') window.cloudFilterPrio(''); return; }
    if (t.dataset.dtPerx != null) { if (typeof window.cloudFilterPerson === 'function') window.cloudFilterPerson(''); return; }
    if (t.dataset.dtCustx != null) { if (typeof window.qpdFilterCustomer === 'function') window.qpdFilterCustomer(''); return; }
    if (t.dataset.dtTag != null) window.cloudTagToggle(t.dataset.dtTag);
    else if (t.dataset.dtTagx != null) window.cloudTagToggle(t.dataset.dtTagx);
    else if (t.dataset.dtMode) window.cloudTagSetMode(t.dataset.dtMode);
    else if (t.dataset.dtTagclear != null) window.cloudTagClear();
    else if (t.dataset.dtTagall != null) { tagAll = !tagAll; renderTagPop(); }
  }
  // ⭐ 自分の優先度のチップ（高・中・低・なし＋件数。押すとその優先度だけ・もう一度で外す）
  const PRIO_LAB = { 1: '高', 2: '中', 3: '低', 0: 'なし' };
  function renderPrio() {
    const box = $('dtPrio'); if (!box) return;
    const ps = typeof window.cloudPrioState === 'function' ? window.cloudPrioState() : null;
    if (!ps) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    const chip = v => { const on = ps.sel === String(v);
      return '<button type="button" class="dt-pr dt-pr' + v + (on ? ' is-on' : '') + (ps.n[v] ? '' : ' is-zero') + '" data-dt-pr="' + v + '" aria-pressed="' + on + '">' + PRIO_LAB[v] + '<b>' + ps.n[v] + '</b></button>'; };
    box.innerHTML = '<span class="dt-pr-l" title="あなただけの優先度です（ほかのメンバーには見えません）。案件の「⋯」から付けられます">優先度</span>' +
      chip(1) + chip(2) + chip(3) + chip(0) +
      (ps.any ? '' : '<span class="dt-pr-hint">案件の「⋯」から 高・中・低 を付けられます（自分だけ）</span>');
  }
  const ADV = [['qpdFilterMode', '輸送モード'], ['qpdFilterInco', 'インコタームズ'], ['qpdFilterPol', '積み地'], ['qpdFilterPod', '揚げ地'], ['qpdFilterCarrier', '船会社']];
  function renderSelTags() {
    const st = window.cloudTagState(), box = $('dtSelTags'); if (!box) return;
    const ps = typeof window.cloudPersonState === 'function' ? window.cloudPersonState() : { sel: '' };
    const pr = typeof window.cloudPrioState === 'function' ? window.cloudPrioState().sel : '';
    // 🔎 絞り込み（輸送モード・インコタームズ・積み地・揚げ地・船会社）もチップで見せる（✕ で外す）
    const adv = ADV.map(a => { const e = $(a[0]); return [a[0], a[1], e ? String(e.value || '').trim() : '']; }).filter(a => a[2]);
    const nAll = st.tags.length + (st.customer ? 1 : 0) + (ps.sel ? 1 : 0) + (pr ? 1 : 0) + adv.length;
    box.hidden = !nAll;
    const custChip = (st.customer || ps.sel || pr || adv.length ? '<span class="dt-seltags-l">絞り込み中</span>' : '') +
      adv.map(a => '<button type="button" class="dt-tagchip is-on" data-dt-advx="' + a[0] + '" title="外す">' + a[1] + '：' + esc(a[2]) + ' ✕</button>').join('') +
      (pr ? '<button type="button" class="dt-tagchip is-on" data-dt-prx title="外す">優先度：' + PRIO_LAB[pr] + ' ✕</button>' : '') +
      (st.customer ? '<button type="button" class="dt-tagchip is-on" data-dt-custx title="外す">お客様：' + esc(st.customer) + ' ✕</button>' : '') +
      (ps.sel ? '<button type="button" class="dt-tagchip is-on" data-dt-perx title="外す">担当者：' + esc(ps.selName) + ' ✕</button>' : '');
    box.innerHTML = custChip + (st.tags.length ? '<span class="dt-seltags-l">タグ</span>' + st.tags.map(t => '<button type="button" class="dt-tagchip is-on" data-dt-tagx="' + esc(t) + '" title="外す">🏷 ' + esc(t) + ' ✕</button>').join('') +
      (st.tags.length > 1 ? '<span class="dt-seltags-m">' + (st.mode === 'or' ? 'どれか含む' : 'すべて含む') + '</span>' : '') +
      '<button type="button" class="dt-link" data-dt-tagclear>すべて外す</button>' : '');   // 全部まとめて外すのは下の［✕ 絞り込みをすべて解除］（#qpdResetAll）
    const n = $('dtTagN'); if (n) { n.hidden = !st.tags.length; n.textContent = st.tags.length; }
  }
  function renderTagPop(keepFocus) {
    const pop = $('dtTagPop'); if (!pop) return;
    const st = window.cloudTagState(), q = tagQuery.trim().toLowerCase();
    const chip = c => '<button type="button" class="dt-tagchip' + (st.tags.includes(c.tag) ? ' is-on' : '') + '" data-dt-tag="' + esc(c.tag) + '">🏷 ' + esc(c.tag) + '<span class="dt-tagn">' + c.count + '</span></button>';
    const byTag = new Map(st.list.map(c => [c.tag, c]));
    let h = '<div class="dt-sheet-head"><b>🏷 タグで絞り込み</b><button type="button" class="dt-x" data-dt-close aria-label="閉じる">✕</button></div>' +
      '<input type="search" id="dtTagSearch" class="dt-tagsearch" autocomplete="off" placeholder="タグ名で絞り込み（候補から選択 or Enter）" value="' + esc(tagQuery) + '">';
    if (q) {
      const hits = st.list.filter(c => c.tag.toLowerCase().includes(q));
      h += '<p class="dt-pop-lbl">候補 ' + hits.length + ' 件</p><div class="dt-tagwrap">' + (hits.map(chip).join('') || '<span class="dt-muted">該当するタグはありません</span>') + '</div>';
    } else {
      if (st.tags.length) {
        h += '<p class="dt-pop-lbl">選択中</p><div class="dt-tagwrap">' + st.tags.map(t => '<button type="button" class="dt-tagchip is-on" data-dt-tagx="' + esc(t) + '">🏷 ' + esc(t) + ' ✕</button>').join('') + '</div>' +
          (st.tags.length > 1 ? '<div class="dt-seg" role="group" aria-label="複数タグの組み合わせ"><button type="button" class="' + (st.mode === 'and' ? 'is-on' : '') + '" data-dt-mode="and">すべて含む</button><button type="button" class="' + (st.mode === 'or' ? 'is-on' : '') + '" data-dt-mode="or">どれか含む</button></div>' : '');
      }
      const top = st.list.slice(0, 10);
      h += '<p class="dt-pop-lbl">よく使う</p><div class="dt-tagwrap">' + (top.map(chip).join('') || '<span class="dt-muted">タグが付いた案件がありません</span>') + '</div>';
      const recent = st.recent.map(t => byTag.get(t)).filter(Boolean).slice(0, 3);
      if (recent.length) h += '<p class="dt-pop-lbl">最近使った</p><div class="dt-tagwrap">' + recent.map(chip).join('') + '</div>';
      if (st.list.length > 10) {
        h += '<button type="button" class="dt-link dt-allbtn" data-dt-tagall>' + (tagAll ? '▲ 折りたたむ' : 'すべてのタグを見る（' + st.list.length + '）') + '</button>';
        if (tagAll) h += '<div class="dt-tagwrap dt-tagall">' + st.list.map(chip).join('') + '</div>';
      }
    }
    h += '<div class="dt-pop-foot"><button type="button" class="dt-btn dt-primary" data-dt-close>' + st.shown + ' 件を見る</button></div>';
    pop.innerHTML = h;
    if (keepFocus) { const i = $('dtTagSearch'); if (i) { i.focus(); try { i.setSelectionRange(i.value.length, i.value.length); } catch (e) {} } }
  }

  // ---- 更新（絞り込みや描き直しのたびに）----
  function schedule() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; refresh(); }); }
  function refresh() {
    if (!built) { build(); if (!built) return; }
    // 「作業中の見積に戻る」は出さない（案件は一覧から探して開けるため）。要素と判定関数は残す
    const rs = document.querySelector('#qpDashboard .qpd-resume');
    if (rs) rs.hidden = true;
    // ステータスのチップ・札
    const tiles = [...document.querySelectorAll('#qpdStats .qpd-stat')];
    const info = {};
    tiles.forEach(t => {
      const m = /cloudFilterStatus\('([^']*)'\)/.exec(t.getAttribute('onclick') || '');
      const val = m ? m[1] : null; if (val == null) return;
      info[val] = { n: (t.querySelector('.qpd-stat-n') || {}).textContent || '0', on: t.classList.contains('is-active') };
    });
    const chip = (val, label) => {
      const i = info[val] || { n: '0', on: false };
      return '<button type="button" class="dt-chip' + (i.on ? ' is-on' : '') + '" data-dt-st="' + esc(val) + '" aria-pressed="' + i.on + '">' + esc(label) + '<span class="dt-chip-n">' + esc(i.n) + '</span></button>';
    };
    const otherOn = OTHERS.find(o => (info[o] || {}).on);
    let h = chip('', '全体') + chip('__draft_revising__', '作業中') + chip('提出済み', '提示済み') + chip('受注', '受注') + chip('__done__', '完了');
    h += '<div class="dt-pop-wrap"><button type="button" class="dt-chip dt-chip-more' + (otherOn ? ' is-on' : '') + '" id="dtChipMoreBtn" aria-haspopup="true" aria-expanded="false">' + esc(otherOn || 'その他') + ' ▾</button>' +
      '<div class="dt-pop dt-sheet dt-chipmore" id="dtChipMorePop" role="menu" hidden><div class="dt-sheet-head"><b>その他のステータス</b><button type="button" class="dt-x" data-dt-close aria-label="閉じる">✕</button></div>' +
      OTHERS.map(o => '<button type="button" class="dt-menu' + ((info[o] || {}).on ? ' is-on' : '') + '" data-dt-st="' + esc(o) + '">' + esc(o) + '<span class="dt-chip-n">' + esc((info[o] || { n: '0' }).n) + '</span></button>').join('') + '</div></div>';
    const keepOpen = $('dtChipMorePop') && !$('dtChipMorePop').hidden;
    $('dtChips').innerHTML = h;
    if (keepOpen) { $('dtChipMorePop').hidden = false; $('dtChipMoreBtn').setAttribute('aria-expanded', 'true'); }
    renderPrio();
    // 担当の帯（進行中の件数・期限が近い件数だけ。ログインしていない・メンバーがいないときは出さない）
    const fb = $('dtFollow');
    if (fb) {
      const fs = (typeof window.cloudFollowSummary === 'function') ? window.cloudFollowSummary() : null;
      if (!fs || (!fs.people.length && !fs.none)) { fb.hidden = true; fb.innerHTML = ''; }
      else {
        fb.hidden = false;
        fb.innerHTML = '<span class="dt-fl-l" title="進行中（受注・失注・辞退・保留を除く）の案件を、フォロー担当ごとに数えています。評価ではなく、割り振りの目安です">担当</span>' +
          fs.people.map(p => '<button type="button" class="dt-fl' + (p.me ? ' is-me' : '') + (fs.filter === p.email ? ' is-on' : '') + '" data-dt-fl="' + esc(p.email) + '" aria-pressed="' + (fs.filter === p.email) + '" title="' + esc(p.name + ' さんの進行中 ' + p.n + ' 件' + (p.soon ? '（期限が明日までのもの ' + p.soon + ' 件）' : '')) + '">' +
            esc(p.name) + (p.me ? '（あなた）' : '') + '<b>' + p.n + '</b>' + (p.soon ? '<small>期限間近 ' + p.soon + '</small>' : '') + '</button>').join('') +
          '<button type="button" class="dt-fl dt-fl-none' + (fs.filter === '__none' ? ' is-on' : '') + (fs.none ? ' has-n' : '') + '" data-dt-fl="__none" aria-pressed="' + (fs.filter === '__none') + '" title="まだ誰もフォローを宣言していない進行中の案件">未フォロー<b>' + fs.none + '</b></button>';
      }
    }
    // 札（要フォロー・未取込：0 件なら出ない＝タイルが無い）
    const bd = [];
    const fl = tiles.find(t => t.classList.contains('qpd-stat--follow')), pe = tiles.find(t => t.classList.contains('qpd-stat--pend'));
    if (fl) bd.push('<button type="button" class="dt-badge' + (fl.classList.contains('is-active') ? ' is-on' : '') + '" data-dt-tile="follow">🔔 要フォロー ' + esc((fl.querySelector('.qpd-stat-n').textContent || '').replace(/[^\d]/g, '')) + '</button>');
    if (pe) bd.push('<button type="button" class="dt-badge' + (pe.classList.contains('is-active') ? ' is-on' : '') + '" data-dt-tile="pend">📩 未取込 ' + esc((pe.querySelector('.qpd-stat-n').textContent || '').replace(/[^\d]/g, '')) + '</button>');
    // 📋 結果を付ける（js/quote/result-bulk.js・押すと窓が開く）
    const rbt = document.querySelector('#qpdStats .qpd-stat--result');
    if (rbt) bd.unshift('<button type="button" class="dt-badge dt-badge--result" data-dt-tile="result" title="' + esc(rbt.title || '') + '">📋 結果を付ける ' + esc((rbt.querySelector('.qpd-stat-n').textContent || '').replace(/[^\d]/g, '')) + '</button>');
    $('dtBadges').innerHTML = bd.join('');
    // 範囲（select）
    const chipsS = [...document.querySelectorAll('#qpdScope .qpd-scope-chip')];
    const sc = $('dtScope'), wrap = $('dtScopeWrap'), seg = $('dtScopeSeg');
    if (sc && wrap && seg) {
      const opts = chipsS.map(c => {
        const m = /cloudFilterScope\('([^']*)'\)/.exec(c.getAttribute('onclick') || ''); const v = m ? m[1] : '';
        const lab = (c.firstChild ? c.firstChild.textContent : '').trim(), n = (c.querySelector('.cloud-chip-n') || {}).textContent || '';
        return { v, lab, n, on: c.classList.contains('is-active') };
      });
      // 選択肢が 1 つなら出さない／2 つなら小さな切替／3 つ以上は select
      wrap.hidden = opts.length < 3; seg.hidden = opts.length !== 2;
      sc.innerHTML = opts.map(o => '<option value="' + esc(o.v) + '"' + (o.on ? ' selected' : '') + '>' + esc(o.lab + ' ' + o.n) + '</option>').join('');
      seg.innerHTML = opts.length === 2 ? opts.map(o => '<button type="button" class="' + (o.on ? 'is-on' : '') + '" data-dt-scope="' + esc(o.v) + '">' + esc(o.lab) + '<span class="dt-n2">' + esc(o.n) + '</span></button>').join('') : '';
    }
    // タグ・絞り込みのバッジ
    renderSelTags();
    if ($('dtTagPop') && !$('dtTagPop').hidden) renderTagPop(document.activeElement && document.activeElement.id === 'dtTagSearch');
    const adv = ['qpdFilterMode', 'qpdFilterInco', 'qpdFilterPol', 'qpdFilterPod', 'qpdFilterCarrier'].filter(id => { const e = $(id); return e && String(e.value || '').trim(); }).length +
      (typeof window.cloudPersonState === 'function' && window.cloudPersonState().sel ? 1 : 0);
    const fn = $('dtFilterN'); if (fn) { fn.hidden = !adv; fn.textContent = adv; }
    const see = $('dtFilterSee'); if (see) see.textContent = window.cloudTagState().shown + ' 件を見る';
    syncFilterChips();
    syncPersonChips();
    const rs2 = $('dtFilterReset'); if (rs2) rs2.disabled = !adv;
  }

  window.dtRefresh = schedule;
  function init() { build(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
