/* logout-clean.js — ログアウトしたら、ログイン中に見た情報を画面とこの端末から消す（2026-12）
 *
 *   以前はログアウトしても supabase の signOut だけで、画面（開いた案件・一覧・窓）、プログラムが覚えている情報、
 *   定期の読み込み、この端末に控えた情報（新着メールの読んだ記録・見積一覧の控えなど）がそのまま残っていた。
 *   いまはログアウトのあと、①下の「消すもの」をこの端末から消し ②ページを読み直す（画面・覚えている情報・
 *   定期の読み込みが全部はじめからになる）。
 *   ・自分で［ログアウト］を押したとき（cloud.js cloudLogout）と、ほかのタブでログアウトした・ログインが切れたとき
 *     （cloud.js の onAuthStateChange の SIGNED_OUT）の両方。
 *   ・この端末だけにある下書き・メモ（DRAFTS）があるときは、ログアウトの前に件数を見せて確かめる（cloudLogout）。
 *   ・ブラウザの「戻る」でログアウト前の画面が出てこないよう、戻ってきたページ（bfcache）は読み直す。
 *   ・画面の好み（並べ方・表示の切り替えなど）・ログインしていないときに使う端末の保存（マスター・プリセット）は消さない。
 *
 *   window.logoutClean = { drafts(), begin(), busy(), wipe({drafts}), reload() }
 *   消すものを足すときは、ログイン中にクラウドから読んだ中身（案件名・メール・お客様など）を控えるキーだけ LS_WIPE／SS_WIPE へ。
 */
(function () {
  'use strict';
  // ログイン中にクラウドから読んだ情報の控え（消しても次のログインでまた読む）
  const LS_WIPE = [
    'opsMailReadCache_v1', 'opsMailRead_v1', 'opsNewSeen_v1', 'opsUrgentSeen_v1',   // 新着・急ぎメールの読んだ記録と見た印（メールの id）
    'fwd.quoteOwner_v1',     // 見積を開いているタブの印（案件名）
    'omcOlPend_v1',          // Outlook で返信中の案件（案件・件名）
    'fwd.uxQueue_v1', 'fwd.perfQueue_v1',   // まだ送っていない操作・速さの記録（次の人の名前で送らない）
  ];
  const SS_WIPE = ['rsUses_v1', 'fwd.helpSeen_v1', 'fwd.caseLinkPending_v1', 'fwd.bugRec_v1'];
  const IDB_WIPE = ['fwdQuoteListCache'];   // 見積一覧の控え（cloud.js）
  // この端末だけにある下書き・メモ（消す前に件数を見せる）。omcDrafts_v1 のうちクラウドに写したもの（cl）はクラウドに残るので数えない
  const DRAFTS = [
    { k: 'quoteIdleDrafts_v1', label: '見積の未保存の下書き' },
    { k: 'omcDrafts_v1', label: 'メールの下書き（クラウドに写していないもの）', mail: true },
    { k: 'opsCallDraft_v1', label: '電話メモの書きかけ' },
    { k: 'eiReviewDrafts_v1', label: 'メール取込の確認の途中' },
    { k: 'salesKitNote_v1', label: '営業資料の「担当者からのひとこと」' },
    { k: 'salesKitPitch_v1', label: '営業資料の提案文' },
  ];
  let _busy = false;

  const lsJSON = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const lsDel = k => { try { localStorage.removeItem(k); } catch (e) { /* 何もしない */ } };
  function countOf(d) {
    const v = lsJSON(d.k);
    if (v == null) return 0;
    if (typeof v === 'string') return v.trim() ? 1 : 0;
    if (Array.isArray(v)) return v.length;
    if (typeof v === 'object') return Object.keys(v).filter(id => !(d.mail && v[id] && v[id].cl)).length;
    return 0;
  }
  // この端末だけにある下書き・メモ [{label, n}]
  function drafts() { return DRAFTS.map(d => ({ label: d.label, n: countOf(d) })).filter(x => x.n > 0); }

  function idbDel(name) {
    return new Promise(res => {
      let q; try { q = window.indexedDB && window.indexedDB.deleteDatabase(name); } catch (e) { res(); return; }
      if (!q) { res(); return; }
      const t = setTimeout(res, 1500);   // ほかのタブが開いたままなどで待たされても、ログアウトは止めない
      q.onsuccess = q.onerror = q.onblocked = () => { clearTimeout(t); res(); };
    });
  }
  async function wipe(opt) {
    opt = opt || {};
    LS_WIPE.forEach(lsDel);
    SS_WIPE.forEach(k => { try { sessionStorage.removeItem(k); } catch (e) { /* 何もしない */ } });
    // メールの下書きのうちクラウドに写したものは、いつでも消してよい（次のログインでクラウドから戻る）
    const md = lsJSON('omcDrafts_v1');
    if (md && typeof md === 'object' && !opt.drafts) {
      Object.keys(md).forEach(id => { if (md[id] && md[id].cl) delete md[id]; });
      try { if (Object.keys(md).length) localStorage.setItem('omcDrafts_v1', JSON.stringify(md)); else localStorage.removeItem('omcDrafts_v1'); } catch (e) { /* 何もしない */ }
    }
    if (opt.drafts) DRAFTS.forEach(d => lsDel(d.k));
    await Promise.all(IDB_WIPE.map(idbDel));
  }
  function begin() { _busy = true; window.__fwdLoggingOut = true; }
  // ページを読み直す（#view= などは付けない）。離れるときの確認（未保存の入力など）は出さない＝確認はログアウトの前に済ませている
  function reload() {
    begin();
    const u = location.href.split('#')[0];
    try { location.replace(u); } catch (e) { location.reload(); }
  }

  // 「戻る」でログアウト前の画面（bfcache）が出てきたら、読み直す
  const hasToken = () => { try { return Object.keys(localStorage).some(k => /^sb-.*-auth-token$/.test(k)); } catch (e) { return true; } };
  window.addEventListener('pageshow', e => {
    if (!e.persisted) return;
    const was = typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn();
    if (was && !hasToken()) reload();
  });

  window.logoutClean = { drafts, begin, busy: () => _busy, wipe, reload, LS_WIPE, SS_WIPE, IDB_WIPE, DRAFTS };
})();
