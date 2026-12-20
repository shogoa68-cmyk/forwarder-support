/* web-profile.js — 🌐 お客様のホームページから事業・特徴を集める（2026-12）
 *
 * お客様マスターの詳細（#mdDetailModal）の「会社の詳細・タグ」タブのいちばん上に箱を出す。
 *   ・［🌐 ホームページから調べる］＝AI（ai-ocr の webProfile）がウェブサイトの欄の URL を読み、
 *     事業内容・特徴・主な商品・所在地・英語名称をまとめる。URL が空なら会社名で公式サイトを探す。
 *   ・結果は「候補」として並べるだけ。［入れる］を押した欄だけ入力欄に入る（いつもの［💾 保存］で反映）。
 *     今の値があるときは［書きかえる］（押すまで変えない）。
 *   ・送るのは会社名と URL だけ（案件・メールの中身は送らない）。送る前に確かめる窓を出す。
 *   ・調べた結果は details.webProfile にチームで残す（開き直しても同じ候補が出る・もう一度払わない・SQL 不要）。
 *     同じ名前の別の会社を読むことがあるので、「同じ会社か」の判定（yes／maybe／no）と読んだページ（出典）を必ず見せる。
 *
 * お客様カード（customer-card.js）は「事業内容」「特徴・強み」の欄を表示し、［🌐 ホームページから調べる］でここへ来る。
 * 窓口：window.wpCandidates(profile, details)（候補の一覧・試験用）／ window.wpOpen(field, value)（詳細の会社タブを開く）
 * 試験：scripts/design-tests/web-profile-test.js
 */
(function () {
  'use strict';
  const FIELDS = new Set(['customer']);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms); };
  const norm = (s) => String(s == null ? '' : s).normalize('NFKC').replace(/\s+/g, ' ').trim();
  const safeUrl = (u) => (/^https?:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : '');
  const hostOf = (u) => { try { return new URL(/^https?:/i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
  const dt = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate(); };
  const MATCH = {
    yes: ['ok', '✓ この会社の公式サイトと確かめました'],
    maybe: ['maybe', '⚠ 同じ会社かどうか、はっきりしません。入れる前にサイトを開いて確かめてください'],
    no: ['no', '✕ この会社の公式サイトが見つかりませんでした。「ウェブサイト」の欄に URL を入れてから、もう一度調べてください'],
  };

  // ---------- 候補を作る（入れ先の欄・入れる文） ----------
  function candidates(p, details) {
    if (!p || p.matched === 'no') return [];
    const d = details || {};
    const out = [];
    const add = (key, label, value, multi) => {
      value = String(value || '').trim(); if (!value) return;
      const cur = String(d[key] || '').trim();
      if (norm(cur) === norm(value)) return;   // もう同じ値が入っている
      out.push({ key, label, value, cur, multi: !!multi });
    };
    if (p.site && !String(d.website || '').trim()) add('website', 'ウェブサイト', p.site);
    add('business', '事業内容', [p.industry ? '【' + p.industry + '】' : '', p.business].filter(Boolean).join(''), true);
    const feat = [].concat(
      (p.features || []).map((x) => '・' + x),
      (p.trade || []).map((x) => '・（海外）' + x),
      (p.logistics || []).map((x) => '・（物流）' + x));
    add('features', '特徴・強み', feat.join('\n'), true);
    add('mainGoods', 'メイン商材', (p.products || []).join('、'));
    add('location', '所在地', p.location);
    add('enName', '英語名称', p.enName);
    return out;
  }

  // ---------- 詳細の入力欄へ入れる ----------
  const fire = (el) => { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
  function apply(modal, c) {
    const el = modal.querySelector('#md_' + c.key); if (!el) return false;
    el.value = c.value; fire(el);
    const pn = el.closest('.mt-panel');
    if (pn && pn.hidden) { const t = modal.querySelector('.mt-tab[data-mt="' + pn.dataset.mt + '"]'); if (t) t.click(); }
    const lb = el.closest('.master-detail-label') || el;
    lb.classList.remove('mg-flash'); void lb.offsetWidth; lb.classList.add('mg-flash');
    return true;
  }
  const curOf = (modal, key) => { const el = modal.querySelector('#md_' + key); return el ? String(el.value || '') : ''; };

  // ---------- AI に頼む ----------
  async function research(modal, box, field, value) {
    if (box.dataset.busy) return;
    if (typeof window.aiOcrPost !== 'function') { toast('⚠️ AI の部品が読み込まれていません', 'warn'); return; }
    const st = typeof window.aiOcrStatus === 'function' ? await window.aiOcrStatus(false) : null;
    if (!st || !st.ready) { toast('🤖 ' + ((typeof window.aiOcrStatusText === 'function' && window.aiOcrStatusText(st)) || 'AI はまだ使えません（準備中）'), 'warn', 7000); return; }
    const site = norm(curOf(modal, 'website'));
    const conf = document.createElement('div'); conf.className = 'ei-ai-preview';
    conf.innerHTML = '<div class="ei-ai-pv-h">AI（Claude）に送るのは、次の 2 つだけです</div>' +
      '<dl class="wp-send"><dt>会社名</dt><dd></dd><dt>ウェブサイト</dt><dd></dd></dl>' +
      '<p class="ai-safe-note">AI がそのホームページを読みに行きます（見積・メールの中身は送りません）。AI のまとめはまちがえることがあるので、入れる前に読んで確かめてください。</p>';
    const dd = conf.querySelectorAll('.wp-send dd');
    dd[0].textContent = value;
    dd[1].textContent = site || '（空なので、会社名で公式サイトを探します。同じ名前の別の会社のこともあります）';
    if (typeof window.aiUsageLoad === 'function') { try { const sum = await window.aiUsageLoad(false); const hh = typeof window.aiUsageHtml === 'function' ? window.aiUsageHtml(sum) : ''; if (hh) conf.insertAdjacentHTML('beforeend', '<div class="ei-ai-cost">' + hh + '</div>'); } catch (e) { /* 無視 */ } }
    const go = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: '🌐 ホームページから事業・特徴を調べますか？', lines: ['1 回で数円〜数十円ほどかかります（読むページの数で変わります）。1 分ほどかかることがあります。'], content: conf, okLabel: '調べる（外部の AI に送る）' })
      : window.confirm('ホームページから事業・特徴を調べますか？（会社名と URL を外部の AI に送ります）');
    if (!go || !document.body.contains(box)) return;
    box.dataset.busy = '1'; render(modal, box, field, value);
    let r = null;
    try { r = await window.aiOcrPost({ action: 'webProfile', name: value, site }); } catch (e) { r = { ok: false, message: '通信できませんでした' }; }
    delete box.dataset.busy;
    if (r && r.usage && typeof window.aiUsageDirty === 'function') window.aiUsageDirty();
    const cost = (r && r.usage && typeof window.aiUsageText === 'function') ? '　' + window.aiUsageText(r.usage) : '';
    if (!r || !r.ok || !r.profile) {
      toast('⚠️ ' + ((r && r.error === 'bad_action') ? 'サーバー側の AI の部品が古いため、まだ使えません（管理者が ai-ocr を入れ直す必要があります）' : ((r && r.message) || '調べられませんでした')) + cost, 'warn', 8000);
      if (document.body.contains(box)) render(modal, box, field, value);
      return;
    }
    const prof = Object.assign({}, r.profile, { at: new Date().toISOString(), askedSite: site });
    box._prof = prof;
    // チームで残す（次に開いたときも同じ候補が出る）。保存できなくても、この画面の候補は出す
    try {
      const prev = ((typeof window.mdGet === 'function' && window.mdGet(field, value)) || {}).details;
      if (prev && typeof window.mdSave === 'function') await window.mdSave(field, value, Object.assign({}, prev, { webProfile: prof }));
    } catch (e) { /* 無視 */ }
    toast((prof.matched === 'no' ? '🌐 公式サイトが見つかりませんでした' : '🌐 ホームページから候補を作りました。読んで［入れる］を押してください') + cost, prof.matched === 'no' ? 'warn' : 'success', 7000);
    if (document.body.contains(box)) render(modal, box, field, value);
  }

  // ---------- 箱 ----------
  function render(modal, box, field, value) {
    const p = box._prof || null;
    const busy = !!box.dataset.busy;
    const site = norm(curOf(modal, 'website'));
    const live = {}; ['website', 'business', 'features', 'mainGoods', 'location', 'enName'].forEach((k) => { live[k] = curOf(modal, k); });
    const list = p ? candidates(p, live) : [];
    const m = p ? (MATCH[p.matched] || MATCH.maybe) : null;
    let h = '<div class="wp-head"><span class="wp-title">🌐 ホームページから事業・特徴を集める</span>' +
      `<button type="button" class="wp-go" data-wp="go"${busy ? ' disabled' : ''}>${busy ? '調べています…' : (p ? '🔄 もう一度調べる' : '🌐 ホームページから調べる')}</button></div>`;
    if (busy) h += '<p class="wp-note wp-busy">AI がホームページを読んでいます。1 分ほどかかることがあります（この窓を閉じても大丈夫です。結果はチームで残ります）。</p>';
    else if (!p) h += `<p class="wp-note">${site ? '「ウェブサイト」の欄の <b>' + esc(hostOf(site) || site) + '</b> を AI が読み、' : '「ウェブサイト」の欄が空なので、会社名で公式サイトを探してから、'}事業内容・特徴・主な商品をまとめます。結果は候補として出すので、確かめてから［入れる］を押してください。</p>`;
    if (p && !busy) {
      h += `<p class="wp-meta">${esc(dt(p.at))} に調べた結果${p.site ? '・<a href="' + esc(safeUrl(p.site)) + '" target="_blank" rel="noopener noreferrer">' + esc(hostOf(p.site) || p.site) + '</a>' : ''}</p>`;
      h += `<p class="wp-match is-${m[0]}">${m[1]}${p.matchNote ? '<small>（' + esc(p.matchNote) + '）</small>' : ''}</p>`;
      if (p.askedSite && hostOf(p.askedSite) !== hostOf(site) && site) h += '<p class="wp-note">※ 調べたあとで「ウェブサイト」の欄が変わっています。必要ならもう一度調べてください。</p>';
      if (list.length) {
        h += '<ul class="wp-list">' + list.map((c, i) => `<li class="wp-item" data-i="${i}"><span class="wp-what">${esc(c.label)}</span>` +
          `<span class="wp-val${c.multi ? ' is-multi' : ''}">${esc(c.value)}</span>` +
          (c.cur ? `<span class="wp-cur">いまの値：${esc(c.cur.length > 60 ? c.cur.slice(0, 60) + '…' : c.cur)}</span>` : '') +
          `<span class="wp-acts"><button type="button" class="${c.cur ? 'wp-rep' : 'wp-add'}" data-wp="add" data-i="${i}">${c.cur ? '書きかえる' : '入れる'}</button></span></li>`).join('') + '</ul>';
        const empties = list.filter((c) => !c.cur).length;
        if (empties > 1) h += `<button type="button" class="wp-all" data-wp="all">空いている欄に ${empties} つ まとめて入れる</button>`;
        h += '<p class="wp-note">［入れる］のあと［💾 保存］で反映されます。</p>';
      } else if (p.matched !== 'no') h += '<p class="wp-note">✓ 入れられる候補はありません（もう同じ内容が入っています）。</p>';
      const src = (p.sources || []).filter((s) => safeUrl(s.url));
      if (src.length) h += '<details class="wp-src"><summary>読んだページ ' + src.length + '</summary><ul>' + src.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title || hostOf(s.url) || s.url)}</a></li>`).join('') + '</ul></details>';
    }
    box.innerHTML = h;
    box.onclick = (e) => {
      const b = e.target.closest('[data-wp]'); if (!b) return;
      const a = b.dataset.wp;
      if (a === 'go') { research(modal, box, field, value); return; }
      if (a === 'all') {
        let n = 0; list.forEach((c) => { if (!c.cur && apply(modal, c)) n++; });
        toast(n ? '🌐 ' + n + 'つの欄に入れました（［💾 保存］で反映されます）' : '入れられる欄がありませんでした', n ? 'success' : 'warn');
        render(modal, box, field, value); return;
      }
      const c = list[+b.dataset.i]; if (!c) return;
      if (apply(modal, c)) toast('🌐 ' + c.label + 'に入れました（［💾 保存］で反映されます）', 'success');
      render(modal, box, field, value);
    };
  }

  function mount(field, value) {
    const modal = document.getElementById('mdDetailModal'); if (!modal || !FIELDS.has(field) || !value) return;
    if (modal.querySelector('.wp-box')) return;
    const panel = modal.querySelector('.mt-panel[data-mt="company"]') || modal.querySelector('.master-detail-form');
    if (!panel || !modal.querySelector('#md_website')) return;
    const box = document.createElement('div'); box.className = 'wp-box'; box.setAttribute('aria-live', 'polite');
    panel.insertBefore(box, panel.firstChild);
    const rec = typeof window.mdGet === 'function' ? window.mdGet(field, value) : null;
    const wp = rec && rec.details && rec.details.webProfile;
    if (wp && typeof wp === 'object') box._prof = wp;
    render(modal, box, field, value);
    // 「ウェブサイト」の欄を書き換えたら説明を合わせる
    const w = modal.querySelector('#md_website'); if (w) w.addEventListener('change', () => { if (!box.dataset.busy) render(modal, box, field, value); });
  }

  function hook() {
    const orig = window.statsToggleMasterDetail;
    if (typeof orig !== 'function' || orig.__wp) return false;
    const w = function (field, value) {
      const r = orig.apply(this, arguments);
      // 会社のタブ（master-tabs.js の並べ替え）ができてから置く
      if (FIELDS.has(field) && value) Promise.resolve().then(() => { try { mount(field, value); } catch (e) { /* 箱が出せなくても詳細は開く */ } });
      return r;
    };
    w.__wp = true; window.statsToggleMasterDetail = w; return true;
  }
  if (!hook()) window.addEventListener('load', hook);
  window.addEventListener('load', () => setTimeout(hook, 0));

  window.wpCandidates = candidates;
  // お客様カードなどから：詳細を「会社の詳細」タブで開く
  window.wpOpen = function (field, value) {
    if (typeof window.statsJumpToMaster === 'function') window.statsJumpToMaster(field || 'customer', value, 'company');
  };
})();
