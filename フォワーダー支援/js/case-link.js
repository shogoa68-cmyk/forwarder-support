// 🔗 案件をリンク（URL）でメンバーに渡す（2026-12・ユーザーの依頼「URL を渡してすぐに案件に飛べる仕組み」）
//   リンクの形：index.html#case=q:<見積 id>（見積から始まった案件）／#case=j:<進行 id>（見積なしの進行）
//   開く先は window.opsOpenTarget（✉ 新着の［📂 案件を開く］と同じ）＝受注前は見積画面、受注して進行中なら進行管理の案件画面。
//   ・ログインの前に開いたら、リンクを sessionStorage に控え、ログインのあと（Google から戻ったあとも）に開く
//   ・案件の画面（進行管理）のプログラムは「あとから読む」組 ops なので、先に読む（lazyLoad('ops')）
//   ・新しい読み込みは増やさない（opsOpenTarget が今の一覧の読み込みを使う）。SQL なし
//   窓口：caseLinkUrl(target)／caseLinkShare(target, name, btn)／caseLinkPending()
(function () {
  'use strict';
  const KEY = 'fwd.caseLinkPending_v1';
  const MAX_AGE = 15 * 60 * 1000;   // ログインに時間がかかっても 15 分までは覚えておく
  const RE = /^(q|j):[A-Za-z0-9_-]+(?::[A-Za-z0-9_-]+)?$/;

  const toast = (m, t, ms) => {
    if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t, ms);
    else if (window.SharedUI && window.SharedUI.showToast) window.SharedUI.showToast(m, t, ms);
  };
  const loggedIn = () => typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn();

  function urlFor(target) {
    return location.origin + location.pathname + '#case=' + encodeURIComponent(target);
  }
  // アドレスの #case=… を読む（ほかの #view=…・ログインの戻りの印は触らない）
  function fromHash() {
    const m = /^#case=([^&]+)/.exec(location.hash || ''); if (!m) return '';
    let t = ''; try { t = decodeURIComponent(m[1]); } catch (e) { return ''; }
    return RE.test(t) ? t : '';
  }
  function save(t) { try { sessionStorage.setItem(KEY, JSON.stringify({ t, at: Date.now() })); } catch (e) { /* 控えられなくても、このあと開く */ } }
  function pending() {
    try {
      const o = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      if (o && RE.test(o.t) && Date.now() - o.at < MAX_AGE) return o.t;
    } catch (e) { /* 何もしない */ }
    return '';
  }
  function clear() { try { sessionStorage.removeItem(KEY); } catch (e) { /* 何もしない */ } }

  // 控えた案件を開く：ログインと進行管理のプログラムを待つ
  let _busy = false, _tries = 0, _told = false;
  async function run() {
    const t = pending(); if (!t || _busy) return;
    if (!loggedIn()) {
      if (++_tries === 12 && !_told) { _told = true; toast('🔗 ログインすると、渡された案件が開きます', 'info', 6000); }
      if (_tries < 300) setTimeout(run, _tries < 20 ? 500 : 2000);   // 10 秒は細かく、その後 2 秒ごと（約 10 分まで）
      return;
    }
    _busy = true;
    try {
      if (typeof window.opsOpenTarget !== 'function' && typeof window.lazyLoad === 'function') { try { await window.lazyLoad('ops'); } catch (e) { /* 下で知らせる */ } }
      if (typeof window.opsOpenTarget !== 'function') { toast('⚠️ 案件を開けませんでした。もう一度リンクを開いてください', 'warn', 6000); clear(); return; }
      clear();   // 先に消す（開けなくても同じリンクを何度も開こうとしない）
      const ok = await window.opsOpenTarget(t);
      if (ok !== false) setTimeout(showWord, 600);   // 画面が出てから、検索ワードのコピーの帯
    } finally { _busy = false; }
  }
  function take() {
    const t = fromHash(); if (!t) return;
    save(t); _tries = 0; _told = false;
    // アドレスから外す（このあと画面を移ると #view=… に変わる。再読み込みで同じ案件を開き直さない）
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* 何もしない */ }
    setTimeout(run, 0);
  }

  // ---------------- 開いた案件の検索ワードをコピー（2026-12・ユーザー「REF番号 → 案件名 → お客様名の優先順位で」） ----------------
  // リンクから開いたときは、まだ画面が押されていないので自動では書き込めない（ブラウザ・特に iPhone が止める）。
  // 開いた案件の下に［📋 REF# ○○ をコピー］の帯を出し、1 回押してもらう。30 秒で消える
  function searchWord() {
    const op = document.getElementById('opmModal');
    if (op && !op.hidden && typeof window.opsCaseSearchWord === 'function') { const w = window.opsCaseSearchWord(); if (w) return w; }
    const tab = document.getElementById('tab-quote-make');
    if (tab && tab.classList.contains('active')) {
      const v = id => { const e = document.getElementById(id); return e ? String(e.value || '').trim() : ''; };
      if (v('qf-ref')) return { k: 'REF#', v: v('qf-ref') };
      if (v('qf-case-name')) return { k: '案件名', v: v('qf-case-name') };
      if (v('qf-customer')) return { k: 'お客様名', v: v('qf-customer') };
    }
    return null;
  }
  let _wordTimer = 0;
  function hideWord() { clearTimeout(_wordTimer); const b = document.getElementById('clWord'); if (b) b.hidden = true; }
  function showWord() {
    const w = searchWord(); if (!w) return;
    let bar = document.getElementById('clWord');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'clWord'; bar.className = 'cl-word ui-in-up'; bar.setAttribute('role', 'status');
      bar.innerHTML = '<span class="cl-word-t">🔗 リンクの案件を開きました</span><button type="button" class="ui-btn is-pri cl-word-b"></button><button type="button" class="ui-btn is-text cl-word-x" aria-label="閉じる">✕</button>';
      document.body.appendChild(bar);
      bar.querySelector('.cl-word-x').onclick = hideWord;
      bar.querySelector('.cl-word-b').onclick = async () => {
        const v = bar.dataset.v || '', k = bar.dataset.k || '';
        const ok = await copy(v);
        toast(ok ? '✓ ' + k + '「' + v + '」をコピーしました' : '⚠️ コピーできませんでした', ok ? 'success' : 'warn', 3500);
        if (ok) hideWord();
      };
    }
    bar.dataset.v = w.v; bar.dataset.k = w.k;
    const b = bar.querySelector('.cl-word-b'); b.textContent = '📋 ' + w.k + '「' + w.v + '」をコピー'; b.title = '検索に使えるよう、' + w.k + 'をクリップボードに入れます';
    bar.hidden = false;
    clearTimeout(_wordTimer); _wordTimer = setTimeout(hideWord, 30000);
  }

  // ---------------- リンクを渡す ----------------
  // 指の端末で共有メニューがあれば共有メニュー、なければコピー
  const canShare = () => !!navigator.share && !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  async function copy(text) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* 下の方法で */ }
    if (window.SharedUI && window.SharedUI.copyToClipboard) { try { return !!(await window.SharedUI.copyToClipboard(text)); } catch (e) { /* 失敗 */ } }
    return false;
  }
  // share は押した流れの中で待たずに呼ぶ（待つと iPhone が断る）
  function share(target, name) {
    if (!RE.test(String(target || ''))) { toast('⚠️ この案件はまだ保存されていないので、リンクを作れません', 'warn', 5000); return Promise.resolve('none'); }
    const url = urlFor(target), nm = String(name || '').trim();
    if (canShare()) {
      return navigator.share({ title: nm ? '案件：' + nm : '案件のリンク', text: nm ? '案件「' + nm + '」' : '', url })
        .then(() => 'share')
        .catch(e => e && e.name === 'AbortError' ? 'cancel' : copy(url).then(ok => { toast(ok ? '✓ リンクをコピーしました' : '⚠️ コピーできませんでした：' + url, ok ? 'success' : 'warn', ok ? 3500 : 9000); return ok ? 'copy' : 'fail'; }));
    }
    return copy(url).then(ok => {
      toast(ok ? '✓ 案件のリンクをコピーしました。チャットやメールに貼ってください（見られるのはログインできるメンバーだけ）' : '⚠️ コピーできませんでした：' + url, ok ? 'success' : 'warn', ok ? 4500 : 9000);
      return ok ? 'copy' : 'fail';
    });
  }

  // ---------------- 見積画面の上の帯に［🔗 リンク］ ----------------
  // 保存済みの見積を開いているときだけ出す（新規でまだ番号が無いときは出さない）
  function quoteBtn() {
    const g = document.getElementById('qmGroup'); if (!g) return null;
    let b = document.getElementById('qmCaseLink');
    if (!b) {
      b = document.createElement('button');
      b.type = 'button'; b.id = 'qmCaseLink'; b.className = 'save-btn qm-btn qm-caselink'; b.hidden = true;
      b.title = 'この案件のリンクをコピー（ログインできるメンバーが押すと、この案件が開きます）';
      b.onclick = () => {
        const id = typeof window.cloudLoadedId === 'function' ? window.cloudLoadedId() : '';
        const n = document.getElementById('currentQuoteName');
        share(id ? 'q:' + id : '', n ? (n.dataset.name || '') : '');
      };
      g.appendChild(b);
    }
    b.textContent = canShare() ? '📤 共有' : '🔗 リンク';
    return b;
  }
  function syncQuoteBtn() {
    const b = quoteBtn(); if (!b) return;
    const id = typeof window.cloudLoadedId === 'function' ? window.cloudLoadedId() : '';
    b.hidden = !(id && loggedIn());
  }

  function boot() {
    take();
    window.addEventListener('hashchange', take);
    syncQuoteBtn();
    const n = document.getElementById('currentQuoteName');
    if (n) new MutationObserver(syncQuoteBtn).observe(n, { attributes: true, childList: true, characterData: true, subtree: true });
    const tab = document.getElementById('tab-quote-make');
    if (tab) new MutationObserver(syncQuoteBtn).observe(tab, { attributes: true, attributeFilter: ['class'] });
    // ログインの前に開いたリンク（Google から戻ってきたとき）
    if (pending()) setTimeout(run, 0);
  }

  window.caseLinkUrl = urlFor;
  window.caseLinkShare = share;
  window.caseLinkPending = pending;
  window.caseLinkCanShare = canShare;
  window.caseLinkSync = syncQuoteBtn;
  window.caseLinkSearchWord = searchWord;
  // ログインの戻り（#access_token=…）でアドレスが書き換わる前に、#case=… を控える
  if (fromHash()) save(fromHash());
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
