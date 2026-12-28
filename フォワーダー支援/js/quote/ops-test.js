// ============================================================
// 🧪 テスト運用（2026-12・ユーザーの依頼「案件にテストのラベルを付け、完了したらレポートを作る。テストの案件は検索できる」）
//
// ・案件の画面の見出しの［⋯］→「🧪 テスト運用の案件にする」で札を付ける（表 ops_test_cases・1 案件 1 行）。
//   一覧・左の一覧・案件の題の横に「🧪 テスト」。検索欄に「テスト」「test」と打つと出てくる（ops-progress.js testWord）。
// ・札の付いた案件が完了（作業がすべて済み／進行が完了）になったら、そのときに 1 回だけレポートを作って ops_test_cases.report に残す。
//   ［⋯］→「📊 テスト運用のレポート」でいつでも開ける・作り直せる。
// ・レポート＝① AI が作業カード・予定を正しく直せたか（変更履歴 ops_change_log：AI の書き込み・あとで元に戻した・7 日以内に人が直した）
//             ② まとめはフォローアップに役立ったか（まとめの［👍／👎］・手直し・質問の回数）
//             ③ AI の使った量（ai_usage_log の target＝案件の名札。名札の無い古い記録は時刻から推定）
//   数字はサーバーの関数 ops_test_report() が数えて返す（メールの中身は読まない＝通信量が小さい）。
// ・📝 まとめの下の［👍 役に立った／👎 ずれている］は、テストの案件だけに出す（ops-mail.js sumHtml → window.opsTestVoteHtml）。
// SQL：docs/sql/ops-test-run.sql。受け口 ops-mail-in は AI の使った量に案件の名札を付ける。
// ============================================================
(function () {
  'use strict';
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const me = () => (typeof window.cloudCurrentEmail === 'function' ? String(window.cloudCurrentEmail() || '').toLowerCase() : '');
  const nameOf = e => (e && typeof window.cloudNameFor === 'function') ? (window.cloudNameFor(e) || e) : (e || '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const toast = (m, t, ms) => { if (typeof window.showToast === 'function') window.showToast(m, t || 'info', ms); else if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms); };
  const RELOAD_MS = 5 * 60 * 1000;
  const T = { map: new Map(), loaded: false, loading: null, missing: false, at: 0, busy: new Set() };

  // ---------- 札の一覧（小さな列だけ・5 分に 1 回まで・裏のタブでは読まない） ----------
  function load(force) {
    const c = client(); if (!c || T.missing) return Promise.resolve();
    if (T.loading) return T.loading;
    if (!force && T.loaded && Date.now() - T.at < RELOAD_MS) return Promise.resolve();
    if (!force && T.loaded && document.visibilityState === 'hidden') return Promise.resolve();
    T.loading = (async () => {
      try {
        const { data, error } = await c.from('ops_test_cases').select('key,title,on_by,on_at,report_at');
        if (error) { if (/ops_test_cases|does not exist|schema cache/i.test(error.message || '')) T.missing = true; return; }
        const m = new Map(); (data || []).forEach(r => m.set(r.key, r));
        const changed = m.size !== T.map.size || [...m.keys()].some(k => !T.map.has(k) || (T.map.get(k).report_at || '') !== (m.get(k).report_at || ''));
        T.map = m; T.loaded = true; T.at = Date.now();
        if (changed && typeof window.opsRefreshUi === 'function') window.opsRefreshUi();
        checkDone();
      } catch (e) { /* 次の機会に */ } finally { T.loading = null; }
    })();
    return T.loading;
  }
  // 札の付いた行（案件のキー、または受注前の見積 q:<見積 id> に付けた札）
  function rowOf(key, preset) { return T.map.get(key) || (preset ? T.map.get('q:' + preset) : null) || null; }
  function presetOf(key) {
    if (!/^j:/.test(key) || typeof window.opsCaseKeys !== 'function') return '';
    const o = window.opsCaseKeys().find(x => x.key === key); return o ? o.preset : '';
  }
  window.opsTestIs = (key, preset) => { if (!T.loaded) load(); return !!rowOf(key, preset); };
  // 案件チャットの宛先（j:<id>:<便> など）からテストの案件か
  function isTestTarget(t) {
    const m = /^([qj]):([^:\s]+)/.exec(String(t || '')); if (!m) return false;
    const key = m[1] + ':' + m[2]; if (T.map.has(key)) return true;
    if (m[1] === 'j') return !!rowOf(key, presetOf(key));
    // 見積の宛先 q:<id> のまま、進行（分納）の側に札が付いている
    if (typeof window.opsCaseKeys === 'function') return window.opsCaseKeys().some(o => o.preset === m[2] && T.map.has(o.key));
    return false;
  }

  // ---------- 見出しの［⋯］ ----------
  window.opsTestMenuHtml = (key, preset) => {
    if (T.missing) return [];
    const r = rowOf(key, preset);
    if (!r) return [['testtoggle', '🧪 テスト運用の案件にする', '札を付けると、完了したときに AI の働き（作業カード・予定の更新・まとめ・使った量）のレポートを作ります']];
    return [['testreport', '📊 テスト運用のレポート' + (r.report_at ? '' : '（途中経過）'), '完了したときのレポート。完了前は途中までの数字を見られます'],
            ['testtoggle', '🧪 テスト運用から外す', '札とレポートを消します（メール・作業の記録は消えません）']];
  };
  window.opsTestAct = async (act, key) => {
    if (!/^[qj]:/.test(String(key || ''))) return;
    if (act === 'testreport') return openReport(key);
    const c = client(); if (!c) return;
    const info = typeof window.opsCaseInfo === 'function' ? window.opsCaseInfo(key) : null;
    const r = rowOf(key, info ? info.preset : '');
    if (r) {
      const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'テスト運用から外しますか？', lines: ['「🧪 テスト」の札と、作ったレポートを消します。', 'メール・作業・変更の記録はそのまま残ります（あとで札を付け直せば、またレポートを作れます）。'], okLabel: '外す', danger: true }) : true;
      if (!ok) return;
      const { error } = await c.from('ops_test_cases').delete().eq('key', r.key);
      if (error) { toast('⚠️ 札を外せませんでした：' + error.message, 'warn', 5000); return; }
      T.map.delete(r.key); toast('🧪 テスト運用から外しました');
    } else {
      const row = { key, title: String((info && info.title) || '').slice(0, 200) };
      const { data, error } = await c.from('ops_test_cases').insert(row).select('key,title,on_by,on_at,report_at');
      if (error) {
        if (/ops_test_cases|does not exist|schema cache/i.test(error.message || '')) { T.missing = true; toast('⚠️ テスト運用の準備がまだです（管理者が docs/sql/ops-test-run.sql を実行してください）', 'warn', 6000); }
        else toast('⚠️ 札を付けられませんでした：' + error.message, 'warn', 5000);
        return;
      }
      T.map.set(key, (data && data[0]) || Object.assign({ on_at: new Date().toISOString(), on_by: me() }, row));
      toast('🧪 テスト運用の案件にしました。完了するとレポートを作ります（📝 まとめの下に［👍／👎］も出ます）', 'success', 5000);
    }
    if (typeof window.opsRefreshUi === 'function') window.opsRefreshUi();
    try { document.dispatchEvent(new CustomEvent('ops:test-changed')); } catch (e) { /* 何もしない */ }
  };

  // ---------- 完了したら 1 回だけレポートを作る ----------
  let _chk = 0;
  function checkDone() {
    clearTimeout(_chk);
    _chk = setTimeout(() => {
      if (!T.loaded || !T.map.size || typeof window.opsCaseKeys !== 'function') return;
      window.opsCaseKeys().forEach(o => {
        const r = rowOf(o.key, o.preset); if (!r || r.report_at || !o.all || T.busy.has(r.key)) return;
        makeReport(o.key, r, true);
      });
    }, 1500);
  }
  document.addEventListener('ops:changed', () => { load(); checkDone(); });
  document.addEventListener('ops:saved', () => checkDone());
  document.addEventListener('lazy:loaded', () => load());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });

  // 作業の側の数字（端末の中で数える）：メールから足した作業・いらないにした候補・まだ 🤖 の札が付いている作業
  function stepStats(sts) {
    const o = { total: 0, done: 0, fromMail: 0, dropped: 0, aiMark: 0, fromSum: 0 };
    (sts || []).forEach(st => {
      (st && st.s || []).forEach(x => { if (x.k === 'irr') return; o.total++; if (x.d) o.done++; if (x.ml) o.fromMail++; if (x.ai) o.aiMark++; if (x.sumFrom || x.fromSum) o.fromSum++; });
      const tx = st && st.tx; o.dropped += Array.isArray(tx) ? tx.length : (tx && typeof tx === 'object' ? Object.keys(tx).length : 0);
    });
    return o;
  }
  async function compute(key, row) {
    const c = client(); if (!c) return null;
    const info = typeof window.opsCaseInfo === 'function' ? window.opsCaseInfo(key) : null;
    const targets = info ? info.targets.slice(0, 40) : [key];
    const { data, error } = await c.rpc('ops_test_report', { p_targets: targets });
    if (error || !data || !data.ok) throw new Error((error && error.message) || (data && data.error) || 'report');
    return { v: 1, made: new Date().toISOString(), key, title: (info && info.title) || (row && row.title) || '', customer: (info && info.customer) || '',
      on_at: row && row.on_at, all: !!(info && info.all), targets, steps: stepStats(info && info.sts), srv: data };
  }
  async function makeReport(key, row, auto) {
    const k = row.key; T.busy.add(k);
    try {
      const rep = await compute(key, row); if (!rep) return null;
      if (auto || rep.all) {
        const { error } = await client().from('ops_test_cases').update({ report: rep }).eq('key', k);
        if (!error) { row.report_at = rep.made; T.map.set(k, row); }
      }
      if (auto) toastOpen('📊 テスト運用の案件「' + (rep.title || '（名前なし）') + '」が完了したので、レポートを作りました', key);
      return rep;
    } catch (e) {
      if (!auto) toast('⚠️ レポートを作れませんでした：' + (e.message || e), 'warn', 6000);
      return null;
    } finally { T.busy.delete(k); }
  }
  function toastOpen(msg, key) {
    const d = document.createElement('div'); d.className = 'otr-toast ui-in-up'; d.setAttribute('role', 'status');
    d.innerHTML = '<span>' + esc(msg) + '</span><button type="button" class="ui-btn is-pri" data-a="open">開く</button><button type="button" class="ui-btn is-text" data-a="x" aria-label="閉じる">✕</button>';
    d.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; d.remove(); if (b.dataset.a === 'open') openReport(key); });
    document.body.appendChild(d); setTimeout(() => d.remove(), 20000);
  }

  // ---------- レポートの窓 ----------
  let _open = null;
  async function openReport(key) {
    const c = client(); if (!c) return;
    const info = typeof window.opsCaseInfo === 'function' ? window.opsCaseInfo(key) : null;
    const row = rowOf(key, info ? info.preset : ''); if (!row) return;
    ensureModal(); _open = { key, row, rep: null, saved: false };
    paint('<p class="otr-wait">数えています…</p>');
    $('otrModal').hidden = false; document.body.classList.add('otr-open');
    let rep = null;
    if (row.report_at) {   // 完了したときに作ったレポート（保存してある）
      const { data } = await c.from('ops_test_cases').select('report').eq('key', row.key).limit(1);
      rep = data && data[0] && data[0].report; if (rep) _open.saved = true;
    }
    if (!rep) rep = await makeReport(key, row, false);
    if (!_open || _open.key !== key) return;
    _open.rep = rep;
    paint(rep ? reportHtml(rep, _open.saved) : '<p class="otr-wait">レポートを作れませんでした。</p>');
  }
  const $ = id => document.getElementById(id);
  function ensureModal() {
    if ($('otrModal')) return;
    const ov = document.createElement('div'); ov.id = 'otrModal'; ov.className = 'otr-overlay'; ov.hidden = true;
    ov.innerHTML = '<div class="otr-box ui-pop" role="dialog" aria-modal="true" aria-labelledby="otrTitle">' +
      '<div class="otr-head"><b id="otrTitle">📊 テスト運用のレポート</b><button type="button" class="otr-x" data-otr="close" aria-label="閉じる">✕</button></div>' +
      '<div class="otr-body" id="otrBody"></div>' +
      '<div class="otr-foot"><button type="button" class="ui-btn" data-otr="copy">📋 文としてコピー</button><button type="button" class="ui-btn" data-otr="remake">↻ いまの数字で作り直す</button><button type="button" class="ui-btn is-pri" data-otr="close">閉じる</button></div></div>';
    ov.addEventListener('click', async e => {
      const b = e.target.closest('[data-otr]'); if (!b) { if (e.target === ov) close(); return; }
      const a = b.dataset.otr;
      if (a === 'close') close();
      else if (a === 'copy' && _open && _open.rep) {
        const txt = reportText(_open.rep);
        try { await navigator.clipboard.writeText(txt); toast('📋 レポートをコピーしました'); } catch (er) { toast('⚠️ コピーできませんでした', 'warn'); }
      } else if (a === 'remake' && _open) {
        b.disabled = true; paint('<p class="otr-wait">数え直しています…</p>');
        const info = typeof window.opsCaseInfo === 'function' ? window.opsCaseInfo(_open.key) : null;
        const rep = await makeReport(_open.key, _open.row, false);
        if (rep && info && info.all) { await client().from('ops_test_cases').update({ report: rep }).eq('key', _open.row.key); _open.saved = true; }
        b.disabled = false; if (rep) { _open.rep = rep; paint(reportHtml(rep, _open.saved)); }
      }
    });
    window.addEventListener('keydown', e => { if (e.key === 'Escape' && $('otrModal') && !$('otrModal').hidden) { e.stopImmediatePropagation(); e.preventDefault(); close(); } }, true);   // 裏の案件の画面は閉じない
    document.body.appendChild(ov);
  }
  function close() { const m = $('otrModal'); if (m) m.hidden = true; document.body.classList.remove('otr-open'); _open = null; }
  function paint(h) { const b = $('otrBody'); if (b) b.innerHTML = h; }

  // ---------- 数字を読みやすく ----------
  const YEN_PER_USD = 155;   // 目安（実際の請求は Claude Console で確かめる）
  const usd = v => '$' + (Math.round((+v || 0) * 10000) / 10000).toFixed(4);
  const yen = v => '約 ' + Math.max(0, Math.round((+v || 0) * YEN_PER_USD * 10) / 10).toLocaleString('ja-JP') + ' 円';
  const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
  const dt = s => { if (!s) return ''; const d = new Date(s); return isNaN(d) ? '' : (d.getMonth() + 1) + '/' + d.getDate(); };
  const ACT = { mailAi: '✉ メールを読む', mailSummary: '📝 まとめを書き直す', mailAsk: '💬 まとめに質問' };
  function numbers(rep) {
    const s = rep.srv || {}, m = s.mails || {}, c = s.chg || {}, v = s.votes || {};
    const ok = Math.max(0, (c.ai || 0) - (c.undone || 0) - (c.edited || 0));
    const use = {}; let tot = 0, est = 0;
    Object.keys(ACT).forEach(a => {
      const u = (s.usage || {})[a] || { n: 0, usd: 0 }, e = (s.usage_est || {})[a] || { n: 0, usd: 0 };
      use[a] = { n: (u.n || 0) + (e.n || 0), usd: (+u.usd || 0) + (+e.usd || 0), est: e.n || 0 };
      tot += use[a].usd; est += e.n || 0;
    });
    const sums = s.sums || [];
    return { s, m, c, v, ok, use, tot, est, sums, human: sums.some(x => x.human), mails: (m.mail || 0) };
  }
  function verdictAi(N) {
    const a = N.c.ai || 0; if (!a) return ['—', 'AI が作業カード・予定を書きかえた記録はありません'];
    const r = N.ok / a;
    return r >= 0.9 ? ['◎', 'ほぼそのまま使えた'] : r >= 0.7 ? ['○', 'おおむね正しい（ときどき人が直した）'] : r >= 0.5 ? ['△', '3〜5 割ほど人が直した'] : ['×', '半分より多く人が直した'];
  }
  function verdictSum(N) {
    const up = N.v.up || 0, dn = N.v.down || 0;
    if (!up && !dn) return ['—', '［👍／👎］の答えがまだありません'];
    const r = up / (up + dn);
    return r >= 0.8 ? ['◎', 'フォローアップに役立った'] : r >= 0.6 ? ['○', 'おおむね役立った'] : r >= 0.4 ? ['△', '半々'] : ['×', 'ずれていることが多かった'];
  }
  function reportHtml(rep, saved) {
    const N = numbers(rep), st = rep.steps || {};
    const va = verdictAi(N), vs = verdictSum(N);
    const row = (k, v, sub) => '<tr><th>' + k + '</th><td>' + v + (sub ? '<small>' + sub + '</small>' : '') + '</td></tr>';
    let h = '<div class="otr-case"><b>' + esc(rep.title || '（名前なし）') + '</b>' + (rep.customer ? '<span>' + esc(rep.customer) + '</span>' : '') +
      '<small>' + (saved ? '完了したときのレポート（' + dt(rep.made) + ' 作成）' : rep.all ? '完了済み' : '⏳ まだ完了していません（途中経過）') +
      ' ・ メール ' + N.mails + ' 通' + (N.m.first ? '（' + dt(N.m.first) + '〜' + dt(N.m.last) + '）' : '') + '</small></div>';
    h += '<div class="otr-cards">' +
      '<div class="otr-card"><small>① 作業カード・予定の更新</small><b class="otr-v">' + va[0] + '</b><span>' + (N.c.ai ? pct(N.ok, N.c.ai) + ' がそのまま' : '') + '</span><em>' + va[1] + '</em></div>' +
      '<div class="otr-card"><small>② まとめ</small><b class="otr-v">' + vs[0] + '</b><span>👍 ' + (N.v.up || 0) + ' ・ 👎 ' + (N.v.down || 0) + '</span><em>' + vs[1] + '</em></div>' +
      '<div class="otr-card"><small>③ AI の使った量</small><b class="otr-v otr-v-sm">' + usd(N.tot) + '</b><span>' + yen(N.tot) + '</span><em>メール 1 通あたり ' + (N.mails ? yen(N.tot / N.mails) : '—') + '</em></div></div>';
    h += '<h4>① AI が作業カード・予定を正しく直せたか</h4><table class="otr-t">' +
      row('AI の書き込み', (N.c.ai || 0) + ' 回', '予定の日付 ' + (N.c.ai_date || 0) + ' ・ 作業の状態 ' + (N.c.ai_task || 0)) +
      row('そのまま使えた', N.ok + ' 回（' + pct(N.ok, N.c.ai) + '）') +
      row('［元に戻す］された', (N.c.undone || 0) + ' 回', 'AI の読み違い') +
      row('7 日以内に人が直した', (N.c.edited || 0) + ' 回', '日付が変わった・読み違いのどちらも含む') +
      row('人だけで入れた変更', (N.c.human_only || 0) + ' 回', 'AI が拾えなかった可能性のあるもの（もともと人が入れる項目も含む）') +
      row('メールからの新しい作業の候補', (N.s.tsk || 0) + ' 件', '［＋ 作業に足す］で足した ' + (st.fromMail || 0) + ' ・ いらない ' + (st.dropped || 0)) +
      row('作業', (st.done || 0) + ' / ' + (st.total || 0) + ' 済み') + '</table>';
    const items = (N.s.items || []);
    if (items.length) h += '<details class="otr-items"><summary>直された書き込み ' + items.length + ' 件を見る</summary><ul>' + items.map(x =>
      '<li><b>' + esc(x.item) + '</b> ' + esc(x.from || '（空）') + ' → ' + esc(x.to || '（空）') + ' <em class="' + (x.ng === 'undo' ? 'is-undo' : '') + '">' + (x.ng === 'undo' ? '元に戻した' : '人が直した') + '</em>' + (x.q ? '<small>根拠：' + esc(x.q) + '</small>' : '') + '</li>').join('') + '</ul></details>';
    h += '<h4>② まとめはフォローアップに役立ったか</h4><table class="otr-t">' +
      row('［👍 役に立った］', (N.v.up || 0) + ' 回') + row('［👎 ずれている］', (N.v.down || 0) + ' 回') +
      row('まとめの書き直し', ((N.use.mailSummary || {}).n || 0) + ' 回', 'メールが届くたびに AI が書き直す') +
      row('人の手直し', N.human ? 'あり' : 'なし') + row('まとめへの質問', ((N.use.mailAsk || {}).n || 0) + ' 回') + '</table>';
    if ((N.v.notes || []).length) h += '<div class="otr-notes"><b>👎 のときのひとこと</b><ul>' + N.v.notes.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul></div>';
    h += '<h4>③ AI の使った量</h4><table class="otr-t">' + Object.keys(ACT).map(a => row(ACT[a], (N.use[a].n || 0) + ' 回', usd(N.use[a].usd) + '（' + yen(N.use[a].usd) + '）')).join('') +
      row('合計', usd(N.tot), yen(N.tot) + '（1 ドル ' + YEN_PER_USD + ' 円の目安）') + '</table>' +
      (N.est ? '<p class="otr-note">※ ' + N.est + ' 回分は、案件の名札が付く前の記録のため、メールが届いた時刻から「この案件の分」と推定しています。</p>' : '') +
      '<p class="otr-note">※ 料金は公開価格からの目安です。実際の請求は Claude Console で確かめてください。</p>';
    return h;
  }
  function reportText(rep) {
    const N = numbers(rep), st = rep.steps || {}, va = verdictAi(N), vs = verdictSum(N);
    return [
      '【テスト運用のレポート】' + (rep.title || '') + (rep.customer ? '（' + rep.customer + '）' : ''),
      'メール ' + N.mails + ' 通' + (N.m.first ? '（' + dt(N.m.first) + '〜' + dt(N.m.last) + '）' : '') + (rep.all ? ' ・ 完了' : ' ・ 途中経過'),
      '',
      '① 作業カード・予定の更新：' + va[0] + ' ' + va[1],
      '  AI の書き込み ' + (N.c.ai || 0) + ' 回（予定 ' + (N.c.ai_date || 0) + '・作業 ' + (N.c.ai_task || 0) + '）／そのまま ' + N.ok + '（' + pct(N.ok, N.c.ai) + '）／元に戻した ' + (N.c.undone || 0) + '／人が直した ' + (N.c.edited || 0),
      '  人だけで入れた変更 ' + (N.c.human_only || 0) + ' 回／新しい作業の候補 ' + (N.s.tsk || 0) + ' 件（足した ' + (st.fromMail || 0) + '・いらない ' + (st.dropped || 0) + '）',
      '② まとめ：' + vs[0] + ' ' + vs[1],
      '  👍 ' + (N.v.up || 0) + '／👎 ' + (N.v.down || 0) + '／書き直し ' + ((N.use.mailSummary || {}).n || 0) + ' 回／手直し ' + (N.human ? 'あり' : 'なし') + '／質問 ' + ((N.use.mailAsk || {}).n || 0) + ' 回',
      ...(N.v.notes || []).map(t => '  👎 ' + t),
      '③ AI の使った量：' + usd(N.tot) + '（' + yen(N.tot) + '）' + (N.mails ? '・メール 1 通あたり ' + yen(N.tot / N.mails) : ''),
      ...Object.keys(ACT).map(a => '  ' + ACT[a] + ' ' + N.use[a].n + ' 回 ' + usd(N.use[a].usd)),
    ].join('\n');
  }

  // ---------- 📝 まとめの［👍／👎］（テストの案件だけ） ----------
  const V = new Map();   // target|at → {vote, note} | null（読んだ）| undefined（まだ）
  window.opsTestVoteHtml = (target, sm) => {
    if (T.missing || !sm || !sm.at || !isTestTarget(target)) return '';
    const k = target + '|' + sm.at, v = V.get(k);
    if (v === undefined) { V.set(k, null); readVote(target, sm.at); }
    return '<div class="otr-vote" data-otv-t="' + esc(target) + '" data-otv-at="' + esc(sm.at) + '">' + voteInner(v) + '</div>';
  };
  function voteInner(v) {
    const on = v && v.vote;
    return '<span class="otr-vote-q">🧪 このまとめは、次の動き（フォローアップ）に役立ちましたか？</span>' +
      '<button type="button" class="ui-btn' + (on === 1 ? ' is-pri' : '') + '" data-otv="1" aria-pressed="' + (on === 1) + '">👍 役に立った</button>' +
      '<button type="button" class="ui-btn' + (on === -1 ? ' is-danger' : '') + '" data-otv="-1" aria-pressed="' + (on === -1) + '">👎 ずれている</button>' +
      (on === -1 ? '<span class="otr-vote-n"><input type="text" maxlength="300" placeholder="どこがずれていた？（なくても可）" value="' + esc((v && v.note) || '') + '" aria-label="ずれていたところ"><button type="button" class="ui-btn is-text" data-otv="note">送る</button></span>' : '') +
      (on ? '<small class="otr-vote-ok">✓ 答えました（押し直せます）</small>' : '');
  }
  function paintVote(target, at) {
    document.querySelectorAll('.otr-vote').forEach(el => { if (el.dataset.otvT === target && el.dataset.otvAt === at) el.innerHTML = voteInner(V.get(target + '|' + at)); });
  }
  async function readVote(target, at) {
    const c = client(), e = me(); if (!c || !e) return;
    const { data, error } = await c.from('ops_summary_votes').select('vote,note').eq('target', target).eq('sum_at', at).eq('created_by', e).limit(1);
    if (error) { if (/ops_summary_votes|does not exist|schema cache/i.test(error.message || '')) T.missing = true; return; }
    V.set(target + '|' + at, (data && data[0]) || null); paintVote(target, at);
  }
  async function sendVote(target, at, vote, note) {
    const c = client(); if (!c) return;
    const k = target + '|' + at;
    V.set(k, { vote, note: note || '' }); paintVote(target, at);
    const { error } = await c.from('ops_summary_votes').upsert({ target, sum_at: at, vote, note: String(note || '').slice(0, 300) }, { onConflict: 'target,sum_at,created_by' });
    if (error) { toast('⚠️ 答えを保存できませんでした：' + error.message, 'warn', 5000); V.delete(k); readVote(target, at); }
    else if (note != null && vote === -1) toast('🧪 ありがとうございます。レポートに入れます');
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-otv]'); if (!b) return;
    const box = b.closest('.otr-vote'); if (!box) return;
    e.preventDefault(); e.stopPropagation();
    const t = box.dataset.otvT, at = box.dataset.otvAt, a = b.dataset.otv;
    if (a === 'note') { const i = box.querySelector('input'); sendVote(t, at, -1, i ? i.value.trim() : ''); return; }
    sendVote(t, at, +a, a === '-1' ? ((V.get(t + '|' + at) || {}).note || '') : '');
    if (a === '-1') setTimeout(() => { const i = box.querySelector('input'); if (i) i.focus(); }, 0);
  }, true);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing || !e.target.closest || !e.target.closest('.otr-vote input')) return;
    e.preventDefault(); const box = e.target.closest('.otr-vote'); sendVote(box.dataset.otvT, box.dataset.otvAt, -1, e.target.value.trim());
  });

  // テスト用の窓口
  window.opsTestState = () => ({ loaded: T.loaded, missing: T.missing, keys: [...T.map.keys()] });
  window.opsTestReportText = reportText;
  window.opsTestReportHtml = reportHtml;
  if (document.readyState !== 'loading') load(); else document.addEventListener('DOMContentLoaded', () => load());
})();
