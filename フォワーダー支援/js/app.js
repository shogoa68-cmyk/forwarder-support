// preview stub
function switchCategory(cat, btn){window.__swCatY=window.scrollY;try{_switchCategory(cat,btn);}finally{window.__swCatY=null;}}
// 2026-12：切り替えの前のスクロール位置を控える（中の画面の名前 .sub-nav-title が消えると、ブラウザがスクロールを詰めてしまい、return-nav.js が覚える位置がずれるため）
function _switchCategory(cat, btn){document.querySelectorAll('.cat-btn').forEach(b=>b.classList.remove('active'));if(btn)btn.classList.add('active');document.querySelectorAll('.sub-nav').forEach(s=>s.classList.remove('active'));const _sub=document.getElementById('sub-'+cat);if(_sub&&_sub.querySelector('.tab-btn'))_sub.classList.add('active');const f=document.querySelector('#sub-'+cat+' .tab-btn');if(f){f.click();}else if(cat==='quote'){switchTab('quote-make');}else if(cat==='bookmark'){switchTab('bookmark');}else if(cat==='calendar'){switchTab('calendar');}else if(cat==='stats'){switchTab('stats');}else if(cat==='master'){switchTab('master');}else if(cat==='bugreports'){switchTab('bugreports');}else if(cat==='workfolder'){switchTab('workfolder');}else if(cat==='ops'){switchTab('ops');}else if(cat==='share'){switchTab('share');}else if(cat==='news'){switchTab('news');}else if(cat==='cptest'){switchTab('cptest');}else if(cat==='manual'){switchTab('manual');}else if(cat==='industry'){switchTab('industry');}else if(cat==='glossary'){switchTab('glossary');}else if(cat==='home'){switchTab('home');}else if(cat==='allfeat'){switchTab('allfeat');}}
function switchTab(tabId, btn){if(window.lazyTab)window.lazyTab(tabId);document.querySelectorAll('.tab-content').forEach(el=>{el.classList.remove('active');el.setAttribute('aria-hidden','true');});document.querySelectorAll('.tab-btn').forEach(el=>el.classList.remove('active'));const _activeTab=document.getElementById('tab-'+tabId);_activeTab?.classList.add('active');_activeTab?.removeAttribute('aria-hidden');if(btn)btn.classList.add('active');if(tabId==='quote-make'&&typeof window.initQuoteTab==='function')window.initQuoteTab();if(tabId==='bookmark'&&typeof window.initBookmarkTab==='function')window.initBookmarkTab();if(tabId==='calendar'&&typeof window.initCalendarTab==='function')window.initCalendarTab();if(tabId==='stats'&&typeof window.initStatsTab==='function')window.initStatsTab();if(tabId==='master'&&typeof window.initMasterTab==='function')window.initMasterTab();if(tabId==='bugreports'&&typeof window.initBugReportsTab==='function')window.initBugReportsTab();if(tabId==='workfolder'&&typeof window.initWorkFolderTab==='function')window.initWorkFolderTab();if(tabId==='ops'&&typeof window.initOpsTab==='function')window.initOpsTab();if(tabId==='news'&&typeof window.initNewsTab==='function')window.initNewsTab();if(tabId==='share'&&typeof window.initShareTab==='function')window.initShareTab();if(tabId==='cptest'&&typeof window.initCpTestTab==='function')window.initCpTestTab();if(tabId==='manual'&&typeof window.initManualTab==='function')window.initManualTab();if(tabId==='industry'&&typeof window.initIndustryNewsTab==='function')window.initIndustryNewsTab();if(tabId==='glossary'&&typeof window.initGlossaryTab==='function')window.initGlossaryTab();if(tabId==='home'&&typeof window.initHomeTab==='function')window.initHomeTab();if(tabId==='allfeat'&&typeof window.initAllFeatTab==='function')window.initAllFeatTab();if(tabId==='filing'){if(typeof window.initFilingPage==='function')window.initFilingPage();if(typeof window.initFilingFactCheck==='function')window.initFilingFactCheck();}if(tabId==='countryrules'&&typeof window.initCountryRulesTab==='function')window.initCountryRulesTab();if(tabId==='local-charges'&&typeof window.initLocalChargesTab==='function'){window.lcInitFormSelects?.();window.initLocalChargesTab();}if(tabId==='rate-notice'&&typeof window.initRateNoticeTab==='function'){window.initRateNoticeTab();}}

// --nav-cat-h をカテゴリーナビの実際の高さに動的同期。
// CSS の固定値（56px/108px）はナビが折り返す中間幅で不正確になるため JS で上書きする。
(function(){
  function _syncNavH(){
    const nav=document.querySelector('.cat-nav');
    if(!nav)return;
    const mb=parseFloat(getComputedStyle(nav).marginBottom)||0;
    document.documentElement.style.setProperty('--nav-cat-h',(nav.offsetHeight+mb)+'px');
  }
  // ResizeObserver はナビ自身のサイズ変化（折り返しによる高さ変化）を直接検知できるため、
  // ウィンドウの resize でも自動的に発火する。両方登録すると1回のウィンドウリサイズで
  // 同じ再計算（offsetHeight読取→style書込＝強制リフロー）が二重に走り、連続リサイズ時の
  // 重さの一因になっていたため、resize リスナーは ResizeObserver 非対応環境向けの
  // フォールバックとしてのみ登録する。
  if(typeof ResizeObserver!=='undefined'){
    new ResizeObserver(_syncNavH).observe(document.querySelector('.cat-nav')||document.body);
  } else {
    window.addEventListener('resize',_syncNavH,{passive:true});
  }
  document.addEventListener('DOMContentLoaded',_syncNavH);
  _syncNavH();
})();

document.addEventListener('DOMContentLoaded',()=>{if(document.getElementById('tab-quote-make')?.classList.contains('active')&&typeof window.initQuoteTab==='function')window.initQuoteTab();});
// 数値入力欄での矢印キーによる増減を無効化（誤操作防止）
document.addEventListener('keydown',function(e){if((e.key==='ArrowUp'||e.key==='ArrowDown')&&e.target&&e.target.matches&&e.target.matches('#tab-quote-make input[type="number"]')){e.preventDefault();}},true);

// ===== 見積もりタブへ戻るフローティングボタン =====
// 見積タブ(#tab-quote-make)以外を表示中だけ表示。switchTab を funnel として visibility を更新。
// あわせて、見積タブから他タブへ移動する直前のスクロール位置を覚えておき、
// 見積タブへ戻ってきたときに復元する（マスター管理タブへジャンプして「戻る」で
// 元の行の位置に戻れるように）。
(function () {
  var _savedQuoteScrollY = null;
  // 2026-12 シンプル化：「← 見積に戻る」は、見積の入力中（ダッシュボードではない）に別の画面へ移ったときだけ出す。
  // 上のタブでホーム・すべての機能へ移ったら消す（上のタブで戻れるので、浮かぶボタンを重ねない）。
  var _fromQuoteEdit = false;
  function quoteEditing() {
    var t = document.getElementById('tab-quote-make');
    if (!t || !t.classList.contains('active')) return false;
    return !(document.body.classList.contains('qp-dash-active') || t.classList.contains('qp-dash'));
  }

  function updateBackToQuoteFab() {
    var fab = document.getElementById('backToQuoteFab');
    if (!fab) return;
    var onQuote = document.getElementById('tab-quote-make')?.classList.contains('active');
    fab.hidden = !!onQuote || !_fromQuoteEdit;
  }
  window.updateBackToQuoteFab = updateBackToQuoteFab;
  // ===== 画面を移るときに、前の画面のメニュー・小窓を閉じる（2026-12） =====
  // 小さなメニュー（⋯・☰・⭐ よく使う・統計の件数の一覧など）は「外側を押したら閉じる」作り。
  // ところが、メニューの中の項目から別の画面へ移ったとき（例：統計の件数の一覧で案件を押す）や、
  // プログラムから画面を移したときは「外側を押した」ことにならず、前の画面のメニューが出たまま残っていた。
  // そこで画面が変わる直前に、画面のどこでもない所（body）を押したのと同じ合図（pointerdown／mousedown／click）を送り、
  // 各メニューの「外側を押したら閉じる」をそのまま働かせる。入力中の窓（暗い背景のある窓）は背景を押したことにならないので閉じない。
  // 合図には印 __navClose を付ける（return-nav.js の「ナビを押した」の判定はこれを数えない。記録系は isTrusted で除外済み）。
  function closeTransientPopups() {
    var b = document.body; if (!b) return;
    ['pointerdown', 'mousedown', 'click'].forEach(function (t) {
      var ev;
      try { ev = (t === 'pointerdown' && typeof PointerEvent === 'function') ? new PointerEvent(t, { bubbles: true, cancelable: true }) : new MouseEvent(t, { bubbles: true, cancelable: true }); } catch (e) { return; }
      try { ev.__navClose = true; } catch (e) {}
      try { b.dispatchEvent(ev); } catch (e) {}
    });
  }
  window.closeTransientPopups = closeTransientPopups;
  var _origSwitchTab = window.switchTab;
  if (typeof _origSwitchTab === 'function') {
    window.switchTab = function (tabId) {
      // 画面が変わるときは、前の画面で開いていた小さなメニュー・小窓を閉じる（下の closeTransientPopups）
      try { var _cur = document.querySelector('.tab-content.active'); if (_cur && _cur.id !== 'tab-' + tabId) closeTransientPopups(); } catch (e) {}
      var wasOnQuote = document.getElementById('tab-quote-make')?.classList.contains('active');
      if (wasOnQuote && tabId !== 'quote-make') _savedQuoteScrollY = window.scrollY;
      if (tabId === 'quote-make' || tabId === 'home' || tabId === 'allfeat') _fromQuoteEdit = false;
      else if (wasOnQuote) _fromQuoteEdit = quoteEditing();
      // 進行管理（Design 53）：見積の画面から開いたときだけ「← 見積もりに戻る」を出す
      // 業界ニュースも同じ（見積から来ていないのに本文に重ならないように）
      if (tabId === 'industry') { if (wasOnQuote) document.body.setAttribute('data-industry-from', 'quote'); else document.body.removeAttribute('data-industry-from'); }
      if (tabId === 'ops') { if (wasOnQuote) document.body.setAttribute('data-ops-from', 'quote'); else document.body.removeAttribute('data-ops-from'); }
      var r = _origSwitchTab.apply(this, arguments);
      try { updateBackToQuoteFab(); } catch (e) {}
      if (tabId === 'quote-make' && _savedQuoteScrollY !== null) {
        var y = _savedQuoteScrollY;
        _savedQuoteScrollY = null;
        // タブ切替直後はレイアウトが確定していないことがあるため次フレームで復元
        requestAnimationFrame(function () { window.scrollTo({ top: y, behavior: 'instant' }); });
      }
      return r;
    };
  }
  document.addEventListener('DOMContentLoaded', updateBackToQuoteFab);
})();
