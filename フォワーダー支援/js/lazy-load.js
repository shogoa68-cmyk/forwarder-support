// ⚡ あとから読む（軽量化 C 案・2026-12）
// 起動したときの画面（ホーム・見積）に要らない画面のプログラムとデータを、最初には読まず、
// 画面が出たあと（load のあと・手が空いたとき）に順番に読む。その画面を先に開いたら、その組を先に読む。
//
//   index.html の書き方：<script type="text/plain" data-lazy="組の名前" data-tabs="画面のid,…" data-src="js/…"></script>
//     ・type="text/plain" なのでブラウザは実行しない。この見張り役が data-src を読む（同じ組は書いた順に）。
//     ・公開のときは scripts/bundle-assets.js が組ごとに 1 本（js/lazy-<組>.js）に束ねる。
//   窓口：window.lazyTab(tabId) …その画面の組を先に読む（app.js switchTab の頭から呼ぶ）
//         window.lazyLoad(組) → Promise ／ window.lazyAll() → Promise（全部読み終わったら）
//         window.lazyState() …{組: 'wait'|'loading'|'done'}
//   読み終わったとき、いま開いている画面がその組の画面なら、その画面の init（app.js switchTab と同じもの）を呼ぶ。
//   ここに入れてよいのは「ほかのファイルが、読み込みのときに使わない」もの（使うときは typeof で確かめている）。
(function () {
  'use strict';
  // 画面 → 開いたときに呼ぶ init（app.js switchTab と同じ。読み終わる前に開いていたら、読み終わってから呼ぶ）
  const INIT = {
    countryrules: ['initCountryRulesTab'],
    filing: ['initFilingPage', 'initFilingFactCheck'],
    manual: ['initManualTab'],
    glossary: ['initGlossaryTab'],
    industry: ['initIndustryNewsTab'],
    workfolder: ['initWorkFolderTab'],
    cptest: ['initCpTestTab'],
    news: ['initNewsTab'],
    ops: ['initOpsTab'],
  };
  // 組を読み終わったあとにすること（最初に読んでいたときは、読み込みのあとの流れで自然に起きていたこと）
  const AFTER = {
    // 進行管理・メール（2026-12）：見積の一覧のカード（進み具合・COMPLETE の札）とホームの件数を描き直し、
    // 一覧の読み込みのあとに呼ばれる dtRefresh を呼び直す（進行管理の帯・作業の読み込みが動く）
    ops: () => {
      if (typeof window.cloudRerenderDash === 'function') window.cloudRerenderDash();
      if (typeof window.dtRefresh === 'function') window.dtRefresh();
      if (activeTab() === 'home' && typeof window.initHomeTab === 'function') window.initHomeTab();
    },
  };
  // あとから読んだファイルの DOMContentLoaded／load の受け取り手は、もう過ぎているので、その場で呼ぶ（読み込み中だけ）
  let replay = 0;
  [document, window].forEach((tgt) => {
    const add = tgt.addEventListener;
    tgt.addEventListener = function (type, fn, opt) {
      if (replay && typeof fn === 'function' && ((type === 'DOMContentLoaded' && document.readyState !== 'loading') || (type === 'load' && tgt === window && document.readyState === 'complete'))) {
        setTimeout(() => { try { fn.call(tgt, new Event(type)); } catch (e) { console.error(e); } }, 0);
        return;
      }
      return add.call(this, type, fn, opt);
    };
  });
  const groups = new Map();   // 名前 → { tabs:Set, srcs:[], state, promise }
  // 札はこのファイルより後ろに書いてあるので、使うときに探す（まだ読み込み途中なら、そのときまでに見えている札だけ）
  let scanned = false;
  function scan() {
    if (scanned) return;
    if (document.readyState !== 'loading') scanned = true;
    document.querySelectorAll('script[data-lazy]').forEach((s) => {
      if (s.__lazySeen) return; s.__lazySeen = true;
      const name = s.dataset.lazy;
      if (!groups.has(name)) groups.set(name, { tabs: new Set(), srcs: [], state: 'wait', promise: null });
      const g = groups.get(name);
      (s.dataset.tabs || '').split(',').map((t) => t.trim()).filter(Boolean).forEach((t) => g.tabs.add(t));
      if (s.dataset.src) g.srcs.push(s.dataset.src);
    });
  }

  function addScript(src) {
    return new Promise((res) => {
      const el = document.createElement('script');
      el.src = src; el.async = false;
      replay++;
      el.onload = () => { replay--; res(true); };
      el.onerror = () => { replay--; console.warn('[lazy] 読み込めませんでした: ' + src); res(false); };
      document.body.appendChild(el);
    });
  }
  function activeTab() {
    const t = document.querySelector('.tab-content.active');
    return t && t.id ? t.id.replace(/^tab-/, '') : '';
  }
  function load(name) {
    scan();
    const g = groups.get(name);
    if (!g) return Promise.resolve(false);
    if (g.promise) return g.promise;
    g.state = 'loading';
    g.promise = g.srcs.reduce((p, src) => p.then(() => addScript(src)), Promise.resolve()).then(() => {
      g.state = 'done';
      document.querySelectorAll('.lazy-wait').forEach((el) => { if (el.dataset.group === name) el.remove(); });
      const tab = activeTab();
      if (g.tabs.has(tab)) (INIT[tab] || []).forEach((fn) => {
        try { if (typeof window[fn] === 'function') window[fn](); } catch (e) { console.error(e); }
      });
      if (AFTER[name]) setTimeout(() => { try { AFTER[name](); } catch (e) { console.error(e); } }, 0);
      document.dispatchEvent(new CustomEvent('lazy:loaded', { detail: { group: name } }));
      return true;
    });
    return g.promise;
  }
  function groupOfTab(tab) {
    scan();
    for (const [name, g] of groups) if (g.tabs.has(tab)) return name;
    return '';
  }
  let allP = null;
  function all() {
    if (allP) return allP;
    scan();
    const names = [...groups.keys()];
    const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 400 }) : setTimeout(fn, 30));
    // 1 組ずつ、手が空いたときに読む（あいだに画面の操作が入れる）
    allP = names.reduce((p, n) => p.then(() => new Promise((res) => idle(() => load(n).then(res)))), Promise.resolve()).then(() => true);
    return allP;
  }

  window.lazyLoad = load;
  window.lazyAll = all;
  // まだ読んでいない画面を開いたら、空の画面の代わりに「読み込み中…」を出す（読み終わったら消す）
  function showWait(tab, name) {
    const el = document.getElementById('tab-' + tab);
    if (!el || el.innerText.trim() || el.querySelector('.lazy-wait')) return;
    const w = document.createElement('div');
    w.className = 'lazy-wait'; w.dataset.group = name; w.setAttribute('role', 'status');
    w.textContent = '読み込み中…';
    w.style.cssText = 'padding:32px 16px;color:#64748b;font-size:14px;text-align:center';
    el.prepend(w);
  }
  window.lazyTab = function (tab) {
    const n = groupOfTab(tab);
    if (n && groups.get(n).state !== 'done') { load(n); setTimeout(() => { if (groups.get(n).state !== 'done' && activeTab() === tab) showWait(tab, n); }, 0); }
    return n;
  };
  window.lazyState = function () { scan(); const o = {}; groups.forEach((g, n) => { o[n] = g.state; }); return o; };

  // 起動したときにもう開いている画面（#view= で開いた・前回の画面）の組は、すぐ読む
  function start() {
    const n = groupOfTab(activeTab());
    if (n) load(n);
    all();
  }
  if (document.readyState === 'complete') setTimeout(start, 0);
  else window.addEventListener('load', () => setTimeout(start, 0));
})();
