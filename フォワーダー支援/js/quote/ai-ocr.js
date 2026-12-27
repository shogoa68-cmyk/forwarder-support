/* ai-ocr.js — 📷 画像（見積書の写真・スキャン・文字の無い PDF）を AI で読み、メール取込の確認画面へ流す（2026-11・準備段階）
 *
 * 流れ：画像を選ぶ → 表だけ切り抜く・社名などを黒く塗る → 確認して送る → 料金の行が返る → いつもの確認画面（eiParse）
 *   ・外へ出るのは「切り抜いて黒塗りした画像」だけ。JPEG に作り直すので、元のファイルの中の隠れた情報（作成者など）は落ちる
 *   ・どのサブコンの見積かは画面（サブコン見出しの入口）で決める。AI には伝えない
 *   ・読み取りは Supabase の Edge Function「ai-ocr」（鍵はそこだけ）。管理者が鍵と「使う」設定を入れるまでは送れない（準備だけ）
 *   ・読んだ結果は必ず確認画面で人が確かめてから挿入する
 * 入口：取り込みの選択画面の「📷 画像を AI で読む」（email-import.js icChoose('aiocr') → aiOcrOpen(canon)）
 * 手順は docs/AI-OCR-セットアップ.md、試験は scripts/design-tests/ai-ocr-test.js */
(function () {
  'use strict';
  const MAX_SIDE = 2000;        // 送る画像の長辺（px）
  const JPEG_Q = 0.85;
  let _canon = '', _status = null, _statusAt = 0;
  let _target = null;   // null＝料金の明細（いつもの確認画面へ）／{kind:'remarks', onResult}＝リマーク（remark-ai.js の確認画面へ）
  //   {kind:'doccheck', onResult, onCancel, memKey}＝🔍 書類の食い違いチェック（doc-check.js）：黒く塗った画像を返すだけ（ここでは AI に送らない）
  let _work = null;             // いまの画像（canvas・_raw に黒塗りと切り抜きを当てたもの＝送る画像）
  let _raw = null;              // 加工前の画像（canvas）
  let _ed = null;               // 加工：{crop:{x,y,w,h}|null, blacks:[手で塗った四角], auto:[自動で塗る所], text:文字の有無}（座標はすべて _raw の上）
  let _hist = [];               // 戻すための控え（_ed の写し）
  let _tool = 'crop';           // 'crop'＝表だけ切り抜く／'black'＝黒く塗る
  let _pdf = null, _page = 1;   // PDF のとき
  let _pages = {};              // PDF のページごとの { raw, ed, hist, work }（ページを移っても黒塗り・切り抜きを消さない）
  let _drag = null;
  let _send = {};               // PDF のページごとの「このページを送る」（開いたページだけ・既定は送る）
  let _zoom = 1;                // 表示の拡大（1＝画面に合わせる）
  const ZOOMS = [1, 1.5, 2, 3, 4];
  // 📝 旧見積の読み方（2026-12）：'rates'＝料金も読む／'brief'＝依頼の中身だけ（料金を読まない・安い AI）。最後に選んだほうをこの端末で覚える
  const OQ_MODE_KEY = 'oqReadMode_v1';
  const oqMode = () => { try { return localStorage.getItem(OQ_MODE_KEY) === 'brief' ? 'brief' : 'rates'; } catch (_) { return 'rates'; } };
  function syncOqMode() {
    const box = $('aoOqMode'); if (!box) return;
    box.hidden = !(_target && _target.kind === 'oldquote');
    const m = oqMode();
    box.querySelectorAll('[data-ao="oqmode"]').forEach((b) => { const on = b.dataset.m === m; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on)); });
    const n = $('aoOqNote'); if (n) n.textContent = m === 'brief' ? '頭書き（見積番号・日付・お客様）・ルートと貨物・リマークだけを読みます。料金の表は読まないので、AI の費用は 1 枚 約 3〜5 円です。' : '料金の明細まで読みます（1 枚 約 8〜17 円）。読んだ明細はいつもの確認画面で確かめてから入れます。';
  }
  const OLDQ_MAX = 4;           // 旧フォーマットの見積書：1 回で送れるページ数（サーバーの OLDQ_MAX_PAGES と同じ）

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t, ms) => { if (window.quoteShowToast) window.quoteShowToast(m, t || 'info', ms); };

  // ---------- 通信（Edge Function ai-ocr） ----------
  function cfg() { return window.CLOUD_CONFIG || {}; }
  function fnUrl() { return String(cfg().url || '').replace(/\/$/, '') + '/functions/v1/ai-ocr'; }
  async function post(body) {
    const c = typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null;
    const s = c ? (await c.auth.getSession()).data.session : null;
    if (!s) return { ok: false, error: 'login', message: 'ログインすると使えます' };
    if (!cfg().url) return { ok: false, error: 'network', message: 'クラウドの接続設定がありません' };
    let res;
    try {
      res = await fetch(fnUrl(), { method: 'POST', headers: { Authorization: 'Bearer ' + s.access_token, apikey: cfg().publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch (e) { return { ok: false, error: 'network', message: '通信できませんでした（Edge Function「ai-ocr」の AI_OCR_ALLOWED_ORIGINS にこの画面の URL が入っているか確認してください）' }; }
    const j = await res.json().catch(() => ({}));
    if (res.status === 404 && !j.error) return { ok: false, error: 'nofunction', message: 'サーバー側がまだ準備されていません（Edge Function「ai-ocr」が未配置）' };
    if (!res.ok || j.ok === false) return Object.assign({ ok: false, error: j.error || 'error', message: j.message || ('エラー（' + res.status + '）') }, { status: res.status });
    return j;
  }
  async function loadStatus(force) {
    if (!force && _status && Date.now() - _statusAt < 60_000) return _status;
    const r = await post({ action: 'status' });
    _status = r.ok ? { ready: !!r.ready, reason: r.reason || '', model: r.model || '' } : { ready: false, reason: r.error, message: r.message };
    _statusAt = r.ok ? Date.now() : 0;   // 未ログイン・通信の失敗は覚えない（ログインした直後に使えるように）
    return _status;
  }
  // ---------- 使った量（トークン）と料金の目安 ----------
  // Edge Function が応答に入れる usage と、表 ai_usage_log の合計（ai_usage_summary）を画面に出す。料金は公開価格からの目安
  let _usdJpy = 0, _sum = null, _sumAt = 0;
  const fmtN = (n) => Math.round(+n || 0).toLocaleString('ja-JP');
  function usdJpy() {
    const q = window._fxRates && +window._fxRates.USD; if (q > 0) _usdJpy = q;
    if (!_usdJpy && window.SharedFX && window.SharedFX.getRate) window.SharedFX.getRate('USD', 'JPY').then((v) => { if (+v > 0) _usdJpy = +v; }).catch(() => {});
    return _usdJpy;
  }
  function fmtUsd(v) {
    if (v == null || !isFinite(+v)) return '料金は不明';
    const x = +v, y = usdJpy();
    return '約 $' + (x < 0.01 ? x.toFixed(4) : x.toFixed(x < 1 ? 3 : 2)) + (y ? '（約 ¥' + Math.max(0, Math.round(x * y)).toLocaleString('ja-JP') + '）' : '');
  }
  // 1 回分：「🔢 2,500 トークン · 約 $0.018（約 ¥3）」
  function usageText(u) { if (!u) return ''; return '🔢 ' + fmtN(u.total) + ' トークン · ' + fmtUsd(u.usd); }
  // 合計（今日・今月・自分・全期間・内訳）。表が無いときは {missing:true}
  async function loadUsage(force) {
    if (!force && _sum && Date.now() - _sumAt < 30_000) return _sum;
    const c = typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null;
    if (!c) return null;
    try {
      const { data, error } = await c.rpc('ai_usage_summary');
      if (error) { _sum = /PGRST202|42883|does not exist|Could not find/i.test((error.code || '') + ' ' + (error.message || '')) ? { missing: true } : null; }
      else _sum = data && data.ok ? data : null;
      // 💰 月の上限（app_settings の ai_limits・無ければ上限なし）。本人の残りを出すため
      if (_sum && !_sum.missing) {
        try { const s = await c.from('app_settings').select('value').eq('key', 'ai_limits').maybeSingle(); _sum.limits = (!s.error && s.data && typeof window.auNormLimits === 'function') ? window.auNormLimits(s.data.value) : null; } catch (_e2) { _sum.limits = null; }
      }
    } catch (_e) { _sum = null; }
    _sumAt = _sum ? Date.now() : 0;
    return _sum;
  }
  const _sumLine = (x) => fmtN(x && x.n) + ' 回 · ' + fmtUsd(x && x.usd);
  // 合計の HTML（AI OCR の画面・文を送る前の確認で使う）
  function usageHtml(sum) {
    if (!sum) return '';
    if (sum.missing) return '<div class="ao-cost is-missing">🔢 使った量の記録の表がまだありません（管理者が docs/sql/ai-usage.sql を実行すると、料金の合計が出ます）</div>';
    const nm = (e) => (typeof window.cloudNameFor === 'function' && window.cloudNameFor(e)) || String(e || '').split('@')[0] || '—';
    const ba = sum.byAction || {};
    const users = (sum.byUser || []).slice(0, 8).map((u) => '<li>' + esc(nm(u.who)) + '：' + _sumLine(u) + '</li>').join('');
    // 💰 本人の今月の上限に対して（80% 以上で ⚠）
    const lim = sum.limits, me = String((typeof window.cloudCurrentEmail === 'function' && window.cloudCurrentEmail()) || '').toLowerCase();
    const myLim = lim && typeof window.auLimitFor === 'function' ? window.auLimitFor(lim, me) : 0;
    const myUsd = +(sum.mine && sum.mine.usd) || 0, teamUsd = +(sum.month && sum.month.usd) || 0;
    const myPct = myLim ? Math.round(myUsd / myLim * 100) : null, teamPct = lim && lim.team ? Math.round(teamUsd / lim.team * 100) : null;
    const warn = (myPct != null && myPct >= 80) || (teamPct != null && teamPct >= 80);
    const limLine = (myPct != null ? 'あなたの今月の上限 $' + myLim + ' のうち $' + myUsd.toFixed(2) + '（' + myPct + '%）' : '') +
      (teamPct != null ? (myPct != null ? '／' : '') + 'チームの上限 $' + lim.team + ' のうち ' + teamPct + '%' : '');
    const limHtml = limLine ? '<div class="ao-cost-limit' + (warn ? ' is-warn' : '') + '">' + (warn ? '⚠ ' : '') + esc(limLine) + ((myPct != null && myPct >= 100) || (teamPct != null && teamPct >= 100) ? '。上限に達したため、来月 1 日まで AI は使えません（管理者に連絡してください）' : warn ? '。もうすぐ上限です' : '') + '</div>' : '';
    const adminLink = window._myRole === 'admin' ? '<p class="ao-cost-note"><a href="#" onclick="if(typeof openUserMgr===\'function\'){openUserMgr();setTimeout(function(){switchUmTab(\'ai\')},50)}return false;">🤖 チーム管理の「AI の使用量」で人ごと・月ごとに見る／上限を決める</a></p>' : '';
    return limHtml + '<details class="ao-cost"' + (warn ? ' open' : '') + '><summary>🔢 AI の料金（目安）　<b>今月 ' + _sumLine(sum.month) + '</b>　今日 ' + _sumLine(sum.today) + '</summary>' +
      '<ul><li>あなた（今月）：' + _sumLine(sum.mine) + (myLim ? '（上限 $' + myLim + '）' : '') + '</li>' +
      '<li>今月の内訳：画像 ' + _sumLine(ba.read) + '／文 ' + _sumLine(ba.readText) + '／AI トレーナー ' + _sumLine(ba.ask) + '／用語集の下書き ' + _sumLine(ba.term) + '／ルート・貨物 ' + _sumLine(ba.readRoute) + '／リマーク ' + _sumLine(ba.readRemarks) + (ba.readTasks ? '／進行管理の読み取り ' + _sumLine(ba.readTasks) : '') + (ba.guessHs ? '／HS コードの推測 ' + _sumLine(ba.guessHs) : '') + (ba.translateJe ? '／英訳の下書き ' + _sumLine(ba.translateJe) : '') + (ba.readShipDoc ? '／船積の書類 ' + _sumLine(ba.readShipDoc) : '') + (ba.readCancel ? '／キャンセル規定 ' + _sumLine(ba.readCancel) : '') + (ba.mailAi ? '／届いたメールを読む ' + _sumLine(ba.mailAi) : '') + (ba.mailSummary ? '／案件のまとめ ' + _sumLine(ba.mailSummary) : '') + (ba.newsAsk ? '／記事への質問 ' + _sumLine(ba.newsAsk) : '') + (ba.factCheck ? '／ファクトチェック ' + _sumLine(ba.factCheck) : '') + (ba.salesPitch ? '／営業資料の提案文 ' + _sumLine(ba.salesPitch) : '') + (ba.readOldQuote ? '／旧フォーマットの見積書 ' + _sumLine(ba.readOldQuote) : '') + (ba.docCheck ? '／書類の食い違いチェック ' + _sumLine(ba.docCheck) : '') + '</li>' +
      '<li>これまでの合計：' + _sumLine(sum.all) + '（読めた行 ' + fmtN(sum.all && sum.all.rows) + '）</li></ul>' +
      (users ? '<div class="ao-cost-sub">今月の人ごと（管理者だけに表示）</div><ul>' + users + '</ul>' : '') +
      '<p class="ao-cost-note">料金は Anthropic の公開価格から計算した目安です（失敗した回も含みます）。実際の請求は Claude Console で確認してください。</p>' + adminLink + '</details>';
  }
  async function renderCost(force) {
    const el = $('aoCost'); if (!el) return;
    const sum = await loadUsage(force);
    el.innerHTML = usageHtml(sum);
  }

  const STATUS_TEXT = {
    login: 'ログインすると使えます。切り抜き・黒塗りまでは試せます。',
    nofunction: 'AI 読み取りは準備中です（サーバー側の部品がまだ配置されていません）。切り抜き・黒塗りまでは試せます。',
    not_configured: 'AI 読み取りは準備中です（管理者が鍵を設定するまで送れません）。切り抜き・黒塗りまでは試せます。',
    no_key: 'AI 読み取りは準備中です（管理者が鍵を設定するまで送れません）。切り抜き・黒塗りまでは試せます。',
    disabled: 'AI 読み取りは準備中です（社内の確認が済んで、管理者が「使う」設定にするまで送れません）。切り抜き・黒塗りまでは試せます。',
  };

  // 送る前の 3 つの確認（料金の表・リマーク／旧フォーマットの見積書で文を変える）
  const CK_TEXT = {
    rows: ['宛先・差出人・署名・ロゴは写っていない（切り抜いた・塗った）', '表の中の会社名・人名・区間・本船名・番号は塗った', '社内の決まり・お客様やサブコンとの約束で、料金の表を送ってよいことを確認した'],
    oldquote: ['お客様の会社名・担当者名・住所・連絡先は黒く塗った（お客様は読んだあとで選び直します）', '自社の担当者名・印影・署名・電話番号・メールアドレスは塗った', '社内の決まりで、自社の過去の見積書（料金）を外部の AI に送ってよいことを確認した'],
    doccheck: ['荷送人・荷受人などの会社名・人名・住所・電話・メール・印影・署名は黒く塗った', 'インボイスなどの単価・金額の欄は黒く塗った（金額は比べません）', '社内の決まり・お客様との約束で、この書類を外部の AI に送ってよいことを確認した'],
  };
  // 🔍 書類チェック：同じ書式（札＋差出人のドメイン）で塗った場所を、この端末で覚えて次から先に塗る（ページごと・画像の大きさに対する割合）
  const MASK_MEM_KEY = 'docCheckMask_v1';
  const memAll = () => { try { return JSON.parse(localStorage.getItem(MASK_MEM_KEY) || '{}') || {}; } catch (_) { return {}; } };
  function memApply(n) {
    if (!_target || _target.kind !== 'doccheck' || !_target.memKey || !_ed || !_raw) return false;
    const m = memAll()[_target.memKey], list = m && m.pages && m.pages[n];
    if (!Array.isArray(list) || !list.length || _ed.blacks.length) return false;
    const W = _raw.width, H = _raw.height;
    _ed.blacks = list.map((r) => ({ x: Math.round(r[0] * W), y: Math.round(r[1] * H), w: Math.round(r[2] * W), h: Math.round(r[3] * H) })).filter((r) => r.w > 0 && r.h > 0);
    _target.memUsed = true;
    compose();
    return true;
  }
  function memSave() {
    if (!_target || _target.kind !== 'doccheck' || !_target.memKey) return;
    const pages = {};
    const put = (n, raw, ed) => { if (!raw || !ed || !ed.blacks.length) return; pages[n] = ed.blacks.slice(0, 60).map((r) => [r.x / raw.width, r.y / raw.height, r.w / raw.width, r.h / raw.height].map((v) => Math.round(v * 10000) / 10000)); };
    if (_pdf) Object.keys(_pages).forEach((n) => put(n, _pages[n].raw, _pages[n].ed)); else put(1, _raw, _ed);
    try {
      const all = memAll();
      if (Object.keys(pages).length) all[_target.memKey] = { pages, at: Date.now() }; else delete all[_target.memKey];
      const ks = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0)); ks.slice(80).forEach((k) => delete all[k]);   // 80 書式まで
      localStorage.setItem(MASK_MEM_KEY, JSON.stringify(all));
    } catch (_) { /* 覚えられなくても送れる */ }
  }
  // ---------- 画面 ----------
  function ensureModal() {
    if ($('aoModal')) return;
    const m = document.createElement('div');
    m.id = 'aoModal';
    m.innerHTML =
      '<div class="ao-box" role="dialog" aria-modal="true" aria-labelledby="aoTitle">' +
        '<div class="ao-head"><h3 id="aoTitle">📷 画像を AI で読む</h3><button type="button" class="ao-x" data-ao="close" aria-label="閉じる">✕</button></div>' +
        '<p class="ao-sub" id="aoSub"></p>' +
        '<div class="ao-banner" id="aoBanner" hidden></div>' +
        '<div id="aoCost"></div>' +
        '<div class="ao-pick" id="aoPick"><button type="button" class="ao-primary" data-ao="pick">画像・PDF を選ぶ</button><span>写真・スキャン・文字の無い PDF（開いて確かめたページをまとめて読みます）<span class="fdrop-tip">この窓にドラッグ&ドロップしても読み込めます</span></span></div>' +
        '<div class="ao-edit" id="aoEdit" hidden>' +
          '<div class="ao-tools" role="toolbar" aria-label="画像の加工">' +
            '<button type="button" class="ao-tool" data-ao="tool" data-t="crop" aria-pressed="true">✂️ 表だけ切り抜く</button>' +
            '<button type="button" class="ao-tool" data-ao="tool" data-t="black" aria-pressed="false">⬛ 黒く塗る</button>' +
            '<button type="button" class="ao-tool" data-ao="tool" data-t="pan" aria-pressed="false" title="拡大したとき、画像をつかんで動かす">✋ 動かす</button>' +
            '<button type="button" data-ao="undo" id="aoUndo">↩ 戻す</button>' +
            '<button type="button" data-ao="reset">最初から</button>' +
            '<span class="ao-zoom" role="group" aria-label="表示の大きさ"><button type="button" data-ao="zoomOut" aria-label="縮小">－</button><button type="button" data-ao="zoomFit" id="aoZoom" title="画面に合わせる">100%</button><button type="button" data-ao="zoomIn" aria-label="拡大">＋</button></span>' +
            '<span class="ao-pager" id="aoPager" hidden><button type="button" data-ao="prev" aria-label="前のページ">‹</button><span id="aoPageNo"></span><button type="button" data-ao="next" aria-label="次のページ">›</button>' +
              '<label class="ao-pgsend"><input type="checkbox" id="aoPageSend" checked> このページを送る</label></span>' +
          '</div>' +
          '<p class="ao-hint" id="aoHint"></p>' +
          '<div class="ao-auto" id="aoAuto" hidden></div>' +
          '<p class="ao-pages" id="aoPages" hidden></p>' +
          '<div class="ao-scroll" id="aoScroll"><div class="ao-stage" id="aoStage"><canvas id="aoCanvas"></canvas><div class="ao-sel" id="aoSel" hidden></div><div class="ao-hi" id="aoHi" hidden></div></div></div>' +
          '<p class="ao-size" id="aoSize"></p>' +
          '<div class="ao-oq-mode" id="aoOqMode" hidden><span class="ao-oq-l">読み方</span><span class="ao-oq-seg" role="radiogroup" aria-label="読み方">' +
            '<button type="button" role="radio" data-ao="oqmode" data-m="rates">💴 料金も読む</button><button type="button" role="radio" data-ao="oqmode" data-m="brief">📝 依頼の中身だけ</button></span>' +
            '<small class="ao-oq-note" id="aoOqNote"></small></div>' +
          '<fieldset class="ao-check"><legend>送る前に確かめてください（外部の AI に画像を送ります）</legend>' +
            '<label><input type="checkbox" class="ao-ck"> <span class="ao-ck-t">' + CK_TEXT.rows[0] + '</span></label>' +
            '<label><input type="checkbox" class="ao-ck"> <span class="ao-ck-t">' + CK_TEXT.rows[1] + '</span></label>' +
            '<label><input type="checkbox" class="ao-ck"> <span class="ao-ck-t">' + CK_TEXT.rows[2] + '</span></label>' +
          '</fieldset>' +
          '<p class="ai-safe-note">AI の読み取りはまちがえることがあります。挿入する前に、金額・通貨・数量を元の資料と見比べてください。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></p>' +
          '<div class="ao-foot"><button type="button" data-ao="pick">別の画像にする</button><button type="button" class="ao-primary" id="aoSend" data-ao="send" disabled>AI で読む（外部に送る）</button></div>' +
        '</div>' +
        '<input type="file" id="aoFile" accept="image/*,application/pdf,.pdf" hidden>' +
      '</div>';
    document.body.appendChild(m);
    m.addEventListener('click', onClick);
    m.addEventListener('change', (e) => {
      if (e.target.classList.contains('ao-ck')) syncSend();
      else if (e.target.classList.contains('ao-auto-ck')) toggleAuto([+e.target.dataset.i], e.target.checked);
      else if (e.target.id === 'aoPageSend') { _send[_page] = e.target.checked; syncPages(); syncSend(); }
    });
    // Ctrl（Mac は ⌘）＋ホイールで拡大・縮小
    $('aoScroll').addEventListener('wheel', (e) => { if (!(e.ctrlKey || e.metaKey) || !_work) return; e.preventDefault(); stepZoom(e.deltaY < 0 ? 1 : -1); }, { passive: false });
    window.addEventListener('resize', () => { if ($('aoModal')?.classList.contains('open')) applyZoom(); });
    $('aoFile').addEventListener('change', onFile);
    const cv = $('aoCanvas');
    cv.addEventListener('pointerdown', dragStart);
    cv.addEventListener('pointermove', dragMove);
    cv.addEventListener('pointerup', dragEnd);
    cv.addEventListener('pointercancel', () => { _drag = null; $('aoSel').hidden = true; });
    const au = $('aoAuto');
    au.addEventListener('mouseover', (e) => { const li = e.target.closest('[data-i]'); showHi(li ? +li.dataset.i : -1); });
    au.addEventListener('mouseleave', () => showHi(-1));
    au.addEventListener('focusin', (e) => { const li = e.target.closest('[data-i]'); showHi(li ? +li.dataset.i : -1); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('aoModal')?.classList.contains('open')) { e.stopPropagation(); close(); } }, true);
  }

  async function open(canon, opts) {
    ensureModal();
    _canon = String(canon || '').trim();
    const kind = opts && (opts.target === 'remarks' || opts.target === 'oldquote' || opts.target === 'doccheck') ? opts.target : '';
    if (_target && _target.kind === 'doccheck' && typeof _target.onCancel === 'function' && !_target.done) { const f = _target.onCancel; _target.done = true; f(); }
    _target = kind ? { kind, onResult: opts.onResult, onCancel: opts.onCancel, memKey: opts.memKey || '', hints: opts.hints || null } : null;   // hints＝旧見積の読み取りルール（AI に渡す）
    $('aoTitle').textContent = kind === 'remarks' ? '📷 画像からリマーク（条件）を AI で読む' : kind === 'oldquote' ? '📄 旧フォーマットの見積書を AI で読む' : kind === 'doccheck' ? '🔍 書類を AI で読む前に黒く塗る' + (opts.title ? '：' + opts.title : '') : '📷 画像を AI で読む';
    $('aoSub').textContent = kind === 'doccheck'
      ? '画像・スキャンの書類は、アプリが中の文字を読めないため、名前を自動では伏せられません。会社名・住所・連絡先・印影・金額を「⬛ 黒く塗る」で囲んでから送ってください（品名・数量・重量・コンテナ番号などは塗らずに残します・' + OLDQ_MAX + ' ページまで）。塗った場所は同じ書式の次の書類で先に塗ります。'
      : kind === 'remarks'
      ? '条件・免責事項が書かれた部分だけを切り抜き、会社名などを黒く塗ってから送ります。読んだ結果は確認画面で選んでからリマーク欄に入れます。'
      : kind === 'oldquote'
        ? '以前の書式で作った御見積書（PDF・写真）を読み、新しい見積に移します。お客様名・担当者名など、隠したい所を黒く塗ってから送ってください（ページ全体のまま送れます・' + OLDQ_MAX + ' ページまで）。読んだ結果は確かめてから入れます。'
        : (_canon ? '「' + _canon + '」の明細グループに取り込みます。' : '') + '見積の表の部分だけを切り抜き、会社名などを黒く塗ってから送ります。読んだ結果はいつもの確認画面で確かめてから挿入します。';
    const ck = CK_TEXT[kind === 'oldquote' || kind === 'doccheck' ? kind : 'rows'];
    document.querySelectorAll('#aoModal .ao-ck-t').forEach((el, i) => { el.textContent = ck[i] || ''; });
    resetAll();
    if (kind === 'oldquote' || kind === 'doccheck') { _tool = 'black'; syncTools(); }
    syncOqMode();   // 頭書きもルートも読むので、切り抜かずに塗るところから
    $('aoModal').classList.add('open');
    const st = await loadStatus(false);
    renderBanner(st);
    syncSend();
    renderCost(false);
    if (kind === 'doccheck' && opts.file) await loadFile(opts.file);
  }
  function close() {
    $('aoModal')?.classList.remove('open'); resetAll();
    if (_target && _target.kind === 'doccheck' && !_target.done) { _target.done = true; if (typeof _target.onCancel === 'function') _target.onCancel(); }
  }
  function resetAll() {
    _work = null; _raw = null; _ed = null; _hist = []; _pdf = null; _page = 1; _pages = {}; _send = {}; _zoom = 1; _tool = 'crop';
    if ($('aoEdit')) { $('aoEdit').hidden = true; $('aoPick').hidden = false; $('aoSend').disabled = true; }
    document.querySelectorAll('#aoModal .ao-ck').forEach((c) => { c.checked = false; });
    syncTools();
  }
  function renderBanner(st) {
    const b = $('aoBanner'); if (!b) return;
    if (st && st.ready) { b.hidden = true; return; }
    b.hidden = false;
    b.textContent = (st && STATUS_TEXT[st.reason]) || (st && st.message ? st.message + '（切り抜き・黒塗りまでは試せます）' : '');
  }
  // 送るページ（PDF＝開いて確かめたページのうち「送る」にしたもの・ページ順／画像＝その 1 枚）
  function sendPages() {
    if (!_pdf) return _work ? [0] : [];
    return Object.keys(_send).map(Number).filter((n) => _send[n]).sort((a, b) => a - b);
  }
  function syncPages() {
    const el = $('aoPages'); if (!el) return;
    if (!_pdf) { el.hidden = true; return; }
    const all = Array.from({ length: _pdf.numPages }, (_, i) => i + 1);
    const go = all.filter((n) => _send[n] === true), off = all.filter((n) => _send[n] === false), yet = all.filter((n) => !(n in _send));
    el.hidden = false;
    el.innerHTML = '<b>送るページ：' + (go.length ? go.join('・') : 'なし') + '</b>' +
      (off.length ? '<span>送らない：' + off.join('・') + '</span>' : '') +
      (yet.length ? '<span class="ao-yet">まだ開いていない：' + yet.join('・') + '（開いて確かめたページだけ送ります）</span>' : '');
    const ck = $('aoPageSend'); if (ck) ck.checked = _send[_page] !== false;
  }
  function syncSend() {
    const all = [...document.querySelectorAll('#aoModal .ao-ck')].every((c) => c.checked);
    const btn = $('aoSend'); if (!btn) return;
    const n = sendPages().length;
    btn.disabled = !(_work && n && all && _status && _status.ready);
    if (!btn.dataset.busy) btn.textContent = _pdf ? 'AI で読む（' + n + ' ページを外部に送る）' : 'AI で読む（外部に送る）';
    btn.title = !(_status && _status.ready) ? 'AI 読み取りはまだ使えません（準備中）' : (!n ? '送るページを 1 つ以上選んでください' : (!all ? '3 つの確認にチェックを入れてください' : ''));
  }
  // ---------- 表示の拡大・縮小（画像そのものは変えない・見るためだけ） ----------
  function applyZoom() {
    const cv = $('aoCanvas'), sc = $('aoScroll'); if (!cv || !sc || !_work) return;
    const avail = Math.max(120, sc.clientWidth - 2), maxH = Math.max(200, window.innerHeight * 0.58);
    const base = Math.min(avail, _work.width * maxH / _work.height);
    cv.style.width = Math.round(base * _zoom) + 'px'; cv.style.height = 'auto';
    const z = $('aoZoom'); if (z) z.textContent = Math.round(_zoom * 100) + '%';
    document.querySelectorAll('#aoModal [data-ao="zoomOut"]').forEach((b) => { b.disabled = _zoom <= ZOOMS[0]; });
    document.querySelectorAll('#aoModal [data-ao="zoomIn"]').forEach((b) => { b.disabled = _zoom >= ZOOMS[ZOOMS.length - 1]; });
  }
  function setZoom(z) {
    const sc = $('aoScroll'); if (!sc) return;
    // いま見ている所の真ん中を保って拡大する
    const cx = (sc.scrollLeft + sc.clientWidth / 2) / Math.max(1, sc.scrollWidth), cy = (sc.scrollTop + sc.clientHeight / 2) / Math.max(1, sc.scrollHeight);
    _zoom = z; applyZoom();
    sc.scrollLeft = cx * sc.scrollWidth - sc.clientWidth / 2; sc.scrollTop = cy * sc.scrollHeight - sc.clientHeight / 2;
  }
  function stepZoom(d) {
    let i = ZOOMS.findIndex((z) => z >= _zoom - 1e-6); if (i < 0) i = ZOOMS.length - 1;
    if (d > 0 && ZOOMS[i] <= _zoom + 1e-6) i++;
    else if (d < 0) i--;
    setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i))]);
  }
  function syncTools() {
    document.querySelectorAll('#aoModal .ao-tool').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === _tool)));
    const h = $('aoHint'); if (h) h.textContent = (_tool === 'crop' ? '表の部分を囲むようにドラッグすると、その部分だけが残ります。' : _tool === 'pan' ? '画像をつかんで動かせます（拡大したときに使います）。' : '隠したい所（会社名・人名・区間・番号など）をドラッグで囲むと、黒く塗ります。') + '　＋で拡大すると細かい所まで見えます（Ctrl＋ホイールでも）。';
    const cv = $('aoCanvas'); if (cv) cv.style.cursor = _tool === 'pan' ? 'grab' : 'crosshair';
    const u = $('aoUndo'); if (u) u.disabled = !_hist.length;
  }

  function onClick(e) {
    if (e.target.id === 'aoModal') { close(); return; }
    const b = e.target.closest('[data-ao]'); if (!b) return;
    const a = b.dataset.ao;
    if (a === 'close') close();
    else if (a === 'pick') $('aoFile').click();
    else if (a === 'tool') { _tool = b.dataset.t; syncTools(); }
    else if (a === 'oqmode') { try { localStorage.setItem(OQ_MODE_KEY, b.dataset.m === 'brief' ? 'brief' : 'rates'); } catch (_) {} syncOqMode(); }
    else if (a === 'undo') { if (_hist.length) { _ed = _hist.pop(); compose(); } }
    else if (a === 'reset') { if (_hist.length) { _ed = _hist[0]; _hist = []; compose(); } }
    else if (a === 'autoAll' || a === 'autoNone') { if (_ed) toggleAuto(_ed.auto.map((_, i) => i), a === 'autoAll'); }
    else if (a === 'prev' && _pdf && _page > 1) goPage(_page - 1);
    else if (a === 'next' && _pdf && _page < _pdf.numPages) goPage(_page + 1);
    else if (a === 'zoomIn') stepZoom(1);
    else if (a === 'zoomOut') stepZoom(-1);
    else if (a === 'zoomFit') setZoom(1);
    else if (a === 'send') send();
  }

  // ---------- 画像の読み込み ----------
  async function onFile(e) {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    return loadFile(f);
  }
  async function loadFile(f) {
    // 別のファイルにしたら、確認のチェックはやり直してもらう（同じファイルの中では、ページを移っても・塗り足しても消さない）
    document.querySelectorAll('#aoModal .ao-ck').forEach((c) => { c.checked = false; });
    _send = {}; _zoom = 1;
    try {
      if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
        if (typeof window.pdfjsLib === 'undefined') { toast('⚠️ PDF の部品を読み込めませんでした。時間をおいてもう一度お試しください', 'warn'); return; }
        if (!pdfjsLib.GlobalWorkerOptions.workerSrc) pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/' + pdfjsLib.version + '/pdf.worker.min.js';
        _pdf = await pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
        _pages = {};
        await renderPdfPage(1);
      } else if (/^image\//.test(f.type)) {
        _pdf = null; _pages = {};
        const img = await loadImg(f);
        setWork(fit(img, img.naturalWidth || img.width, img.naturalHeight || img.height), { image: true });
        memApply(1);
      } else { toast('画像（JPEG・PNG など）か PDF を選んでください', 'warn'); }
    } catch (err) { toast('⚠️ ファイルを開けませんでした', 'warn'); }
  }
  function loadImg(file) {
    return new Promise((res, rej) => { const u = URL.createObjectURL(file); const i = new Image(); i.onload = () => { URL.revokeObjectURL(u); res(i); }; i.onerror = () => { URL.revokeObjectURL(u); rej(new Error('img')); }; i.src = u; });
  }
  // ページを移る：いまのページの加工を控え、行き先が加工済みならそれを出す（PDF から描き直さない）
  async function goPage(n) {
    keepPage();
    const saved = _pages[n];
    if (saved) { _page = n; setWork(saved.raw, saved.ed, saved.hist); return; }
    await renderPdfPage(n);
  }
  function keepPage() { if (_pdf && _work) _pages[_page] = { raw: _raw, ed: _ed, hist: _hist, work: _work }; }
  async function renderPdfPage(n) {
    const page = await _pdf.getPage(n);
    const v1 = page.getViewport({ scale: 1 });
    const scale = Math.min(3, MAX_SIDE / Math.max(v1.width, v1.height));
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    // 文字の入った PDF なら、文字とその場所から隠す所を探して自動で塗る（このパソコンの中だけで探す・外へは送らない）
    let auto = [], text = false;
    try {
      if (typeof page.getTextContent === 'function') {
        const tc = await page.getTextContent();
        const items = (tc && tc.items || []).filter((it) => it && typeof it.str === 'string');
        text = items.some((it) => it.str.trim());
        if (text) auto = findSensitive(items, vp);
      }
    } catch (_) { /* 文字が読めなくても手で塗れる */ }
    _page = n;
    setWork(c, { auto, text });
    memApply(n);
  }
  // 長辺を MAX_SIDE 以下にして描き直す（ここで元のファイルの中の隠れた情報も落ちる）
  function fit(src, w, h) {
    const k = Math.min(1, MAX_SIDE / Math.max(w, h));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }
  // c＝加工前の画像。ed＝加工（無ければ新しく・{auto, text, image} を渡すと自動で塗る所つき）
  function setWork(c, ed, hist) {
    _raw = c;
    _ed = ed && ed.blacks ? ed : { crop: null, blacks: [], auto: (ed && ed.auto) || [], text: ed ? (ed.image ? null : !!ed.text) : null };
    _hist = hist || [];
    $('aoPick').hidden = true; $('aoEdit').hidden = false;
    const pg = $('aoPager'); pg.hidden = !_pdf;
    if (_pdf) { $('aoPageNo').textContent = _page + ' / ' + _pdf.numPages + ' ページ'; if (!(_page in _send)) _send[_page] = true; }
    syncPages();
    compose();
  }
  // _raw に黒塗り（自動で塗る所のうち ON のもの・手で塗った所）を当て、切り抜いて _work を作る
  function compose() {
    if (!_raw || !_ed) return;
    const b = document.createElement('canvas'); b.width = _raw.width; b.height = _raw.height;
    const x = b.getContext('2d'); x.drawImage(_raw, 0, 0); x.fillStyle = '#000';
    _ed.auto.forEach((r) => { if (r.on) x.fillRect(r.x, r.y, r.w, r.h); });
    _ed.blacks.forEach((r) => x.fillRect(r.x, r.y, r.w, r.h));
    const cr = _ed.crop;
    if (cr) { const c = document.createElement('canvas'); c.width = cr.w; c.height = cr.h; c.getContext('2d').drawImage(b, cr.x, cr.y, cr.w, cr.h, 0, 0, cr.w, cr.h); _work = c; }
    else _work = b;
    draw();
    syncAuto();
    showHi(-1);
  }
  const cloneEd = (e) => ({ crop: e.crop ? { ...e.crop } : null, blacks: e.blacks.map((r) => ({ ...r })), auto: e.auto.map((r) => ({ ...r })), text: e.text });
  function draw() {
    const cv = $('aoCanvas'); if (!cv || !_work) return;
    cv.width = _work.width; cv.height = _work.height;
    cv.getContext('2d').drawImage(_work, 0, 0);
    applyZoom();
    const kb = Math.round((_work.width * _work.height * 0.12) / 1024);   // 目安（JPEG にしたときの大きさのおおよそ）
    $('aoSize').textContent = '送る画像：' + _work.width + '×' + _work.height + ' px（約 ' + kb + ' KB の JPEG に作り直して送ります）';
    syncTools(); syncSend();
  }

  // ---------- ドラッグで囲む（切り抜き・黒塗り） ----------
  function pt(e) {
    const cv = $('aoCanvas'), r = cv.getBoundingClientRect();
    return { x: Math.max(0, Math.min(cv.width, (e.clientX - r.left) * cv.width / r.width)), y: Math.max(0, Math.min(cv.height, (e.clientY - r.top) * cv.height / r.height)), cx: e.clientX - r.left, cy: e.clientY - r.top };
  }
  function dragStart(e) {
    if (!_work) return; e.preventDefault(); $('aoCanvas').setPointerCapture?.(e.pointerId);
    if (_tool === 'pan') { const sc = $('aoScroll'); _drag = { pan: true, x: e.clientX, y: e.clientY, l: sc.scrollLeft, t: sc.scrollTop }; return; }
    _drag = { a: pt(e), b: pt(e) }; showSel();
  }
  function dragMove(e) {
    if (!_drag) return;
    if (_drag.pan) { const sc = $('aoScroll'); sc.scrollLeft = _drag.l - (e.clientX - _drag.x); sc.scrollTop = _drag.t - (e.clientY - _drag.y); return; }
    _drag.b = pt(e); showSel();
  }
  function showSel() {
    const s = $('aoSel'), d = _drag; if (!d) return;
    s.hidden = false; s.className = 'ao-sel ' + (_tool === 'black' ? 'is-black' : 'is-crop');
    s.style.left = Math.min(d.a.cx, d.b.cx) + 'px'; s.style.top = Math.min(d.a.cy, d.b.cy) + 'px';
    s.style.width = Math.abs(d.a.cx - d.b.cx) + 'px'; s.style.height = Math.abs(d.a.cy - d.b.cy) + 'px';
  }
  function dragEnd(e) {
    if (!_drag) return;
    if (_drag.pan) { _drag = null; return; }
    _drag.b = pt(e);
    const d = _drag; _drag = null; $('aoSel').hidden = true;
    applyRect(Math.min(d.a.x, d.b.x), Math.min(d.a.y, d.b.y), Math.abs(d.a.x - d.b.x), Math.abs(d.a.y - d.b.y));
  }
  // 画像の座標で四角を当てる（試験からも呼べる）
  function applyRect(x, y, w, h) {
    if (!_work || w < 8 || h < 8) return false;
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    x = Math.max(0, x); y = Math.max(0, y); w = Math.min(w, _work.width - x); h = Math.min(h, _work.height - y);
    if (w < 8 || h < 8) return false;
    _hist.push(cloneEd(_ed));
    const ox = _ed.crop ? _ed.crop.x : 0, oy = _ed.crop ? _ed.crop.y : 0;   // 画面の座標 → 加工前の画像の座標
    if (_tool === 'crop') _ed.crop = { x: ox + x, y: oy + y, w, h };
    else _ed.blacks.push({ x: ox + x, y: oy + y, w, h });
    compose();
    return true;
  }

  // ---------- 🤖 自動で塗る（文字の入った PDF）----------
  // PDF の中の文字と場所（pdf.js の getTextContent）から、社名・人名・連絡先・住所・番号などを探して黒く塗る。
  //   探すのはこのパソコンの中だけ。見落としもあるので、塗った所は一覧で見せ、人が確かめて足したり外したりする
  const KIND = { co: '社名', pp: '人名', hon: '宛名', att: '担当・宛先', tel: '電話・FAX', mail: 'メール', url: 'URL', zip: '郵便番号', addr: '住所', no: '番号' };
  // 伏せる名前（画面にある候補から作る・アプリが知っている社名と人名）。短すぎる名前は普通の語を壊すので使わない
  function knownNames() {
    const co = new Set(), pp = new Set();
    const list = (id, set) => { const dl = $(id); if (dl && dl.children) Array.from(dl.children).forEach((o) => o && o.value && set.add(String(o.value).trim())); };
    const val = (id) => { const el = $(id); return el ? String(el.value || '').trim().replace(/\s*(様|殿|さん)$/, '') : ''; };
    list('svSuggestions', co); list('custSuggestions', co);
    const c = val('qf-customer'); if (c) co.add(c);
    if (_canon) co.add(_canon);
    const addP = (n) => { n = String(n || '').trim(); if (!n) return; pp.add(n); n.split(/[\s　]+/).forEach((t) => pp.add(t)); };
    addP(val('qf-person'));
    try { (typeof window.cloudKnownPeople === 'function' ? window.cloudKnownPeople() : []).forEach(addP); } catch (_) {}
    const ok = (n) => n && (/[^\x00-\x7F]/.test(n) ? n.length >= 2 : n.length >= 3);
    return { co: [...co].filter(ok), pp: [...pp].filter(ok) };
  }
  const reEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function nameRe(list) {
    if (!list.length) return null;
    return new RegExp(list.slice().sort((a, b) => b.length - a.length).map((n) => /^[\x00-\x7F]+$/.test(n) ? '(?<![A-Za-z0-9])' + reEsc(n) + '(?![A-Za-z0-9])' : reEsc(n)).join('|'), 'gi');
  }
  const NOT_HON = /(仕様|同様|模様|多様|異様|有様|左様|態様|各様|客様|皆様|殿堂|殿下)$/;
  // 1 行の文字から、隠す範囲 [{s, e, kind}] を探す（文字の位置で返す）
  function scanLine(t, kn) {
    const out = [];
    const add = (re, kind, grp, check) => {
      re.lastIndex = 0; let m;
      while ((m = re.exec(t))) {
        if (!m[0]) { re.lastIndex++; continue; }
        if (check && !check(m)) continue;
        let s = m.index, e = m.index + m[0].length;
        if (grp && m[grp] != null) { s = m.index + m[0].lastIndexOf(m[grp]); e = s + m[grp].length; }
        if (e > s) out.push({ s, e, kind });
      }
    };
    add(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, 'mail');
    add(/https?:\/\/\S+|www\.[\w-]+\.\S+/gi, 'url');
    add(/〒\s*\d{3}\s*-?\s*\d{4}/g, 'zip');
    add(/((?:TEL|FAX|Tel|Fax|tel|fax|Phone|PHONE|Mobile|電話|携帯|直通)\s*(?:番号)?\s*[.:：]?\s*)([+\d()\-‐ ]{6,}\d)/g, 'tel', 2);
    add(/(?:\+\d{1,3}[- ]?)?\(?0\d{1,4}\)?[-‐ ]\d{1,4}[-‐ ]\d{3,4}(?!\d)/g, 'tel');
    add(/(?:北海道|東京都|大阪府|京都府|[一-龥]{2,3}県)[^\s,、]*?[市区町村郡][^\s,、]*/g, 'addr');
    add(/\S*(?:株式会社|有限会社|合同会社|合資会社|㈱|㈲|\(株\)|\(有\))\S*/g, 'co');
    add(/\b[A-Za-z][\w&.,'-]*(?:\s+[A-Za-z][\w&.,'-]*){0,4}\s+(?:Co\.?,?\s*Ltd\.?|Ltd\.?|Inc\.?|Corp\.?|Corporation|LLC|GmbH|Pte\.?(?:\s*Ltd\.?)?|Limited)(?![A-Za-z])/g, 'co');
    add(/(\S{1,20}?(?:[ 　]\S{1,10}?)?)\s*(様|殿|御中)(?![一-龥ぁ-ん])/g, 'hon', 0, (m) => !NOT_HON.test(m[1] + m[2]) && m[1].length + m[2].length >= 2);
    add(/((?:Attn|ATTN|Attention|担当者?|ご担当|宛先|差出人|発行者|作成者)\s*[.:：]\s*)(\S+(?:\s\S+)?)/g, 'att', 2);
    add(/((?:見積番号|見積書番号|お見積番号|見積No|案件番号|管理番号|お問い?合わ?せ番号|Quotation\s*No|Quote\s*No|Ref(?:erence)?\.?\s*No|REF#|Booking\s*No|B\/L\s*No|BL\s*No)\s*[.:：#]?\s*)([A-Za-z0-9][A-Za-z0-9\-\/_]{2,})/gi, 'no', 2);
    const rc = nameRe(kn.co), rp = nameRe(kn.pp);
    if (rc) add(rc, 'co');
    if (rp) add(rp, 'pp');
    // 重なった範囲はまとめる（先に見つけた種類を残す）
    out.sort((a, b) => a.s - b.s || b.e - a.e);
    const m2 = [];
    out.forEach((r) => { const l = m2[m2.length - 1]; if (l && r.s <= l.e) l.e = Math.max(l.e, r.e); else m2.push({ ...r }); });
    return m2;
  }
  // pdf.js の文字（items）と表示の大きさ（vp）から、画像の上の四角 [{x,y,w,h,kind,text,on}] を作る
  function findSensitive(items, vp) {
    const U = window.pdfjsLib && window.pdfjsLib.Util;
    const mul = (m1, m2) => (U && U.transform) ? U.transform(m1, m2) : [m1[0] * m2[0] + m1[2] * m2[1], m1[1] * m2[0] + m1[3] * m2[1], m1[0] * m2[2] + m1[2] * m2[3], m1[1] * m2[2] + m1[3] * m2[3], m1[0] * m2[4] + m1[2] * m2[5] + m1[4], m1[1] * m2[4] + m1[3] * m2[5] + m1[5]];
    const sc = vp.scale || 1;
    const runs = [];
    items.forEach((it) => {
      if (!it.str || !it.transform) return;
      const t = mul(vp.transform || [sc, 0, 0, -sc, 0, vp.height], it.transform);
      const h = Math.hypot(t[2], t[3]) || (it.height || 0) * sc;
      const w = (it.width || 0) * sc;
      if (!h || !w || Math.abs(t[1]) > Math.abs(t[0]) + 0.01) return;   // 縦書き・回った文字は扱わない（手で塗る）
      runs.push({ str: it.str, x: t[4], base: t[5], w, h });
    });
    // 同じ高さの文字を 1 行にまとめる（電話番号などが細切れになっていても続けて読めるように）
    runs.sort((a, b) => a.base - b.base || a.x - b.x);
    const lines = [];
    runs.forEach((r) => { const l = lines[lines.length - 1]; if (l && Math.abs(l.base - r.base) < Math.min(l.h, r.h) * 0.5) { l.runs.push(r); l.h = Math.max(l.h, r.h); } else lines.push({ base: r.base, h: r.h, runs: [r] }); });
    const kn = knownNames();
    const boxes = [];
    lines.forEach((l) => {
      l.runs.sort((a, b) => a.x - b.x);
      let text = ''; const pos = [];   // pos[i]＝i 文字目の {x0, x1, base, h}（間の空白は null）
      l.runs.forEach((r, i) => {
        if (i) { const p = l.runs[i - 1]; if (r.x - (p.x + p.w) > Math.min(p.h, r.h) * 0.25) { text += ' '; pos.push(null); } }
        const chars = Array.from(r.str), n = chars.length || 1;
        chars.forEach((ch, k) => {
          let c = ch; try { const z = ch.normalize('NFKC'); if (z.length === 1) c = z; } catch (_) {}
          text += c.length === 1 ? c : ch.slice(0, 1);
          pos.push({ x0: r.x + r.w * k / n, x1: r.x + r.w * (k + 1) / n, base: r.base, h: r.h });
        });
      });
      scanLine(text, kn).forEach((m) => {
        const ps = pos.slice(m.s, m.e).filter(Boolean); if (!ps.length) return;
        const h = Math.max(...ps.map((p) => p.h)), base = Math.max(...ps.map((p) => p.base));
        const x0 = Math.min(...ps.map((p) => p.x0)), x1 = Math.max(...ps.map((p) => p.x1));
        const pad = Math.max(2, h * 0.15);
        const x = Math.max(0, Math.floor(x0 - pad)), y = Math.max(0, Math.floor(base - h * 1.05 - pad));
        boxes.push({ x, y, w: Math.min(Math.ceil(x1 - x0 + pad * 2), Math.round(vp.width) - x), h: Math.min(Math.ceil(h * 1.35 + pad * 2), Math.round(vp.height) - y), kind: m.kind, text: text.slice(m.s, m.e).trim(), on: true });
      });
    });
    return boxes.filter((b) => b.w > 0 && b.h > 0);
  }
  function toggleAuto(idx, on) {
    if (!_ed || !idx.length) return;
    _hist.push(cloneEd(_ed));
    idx.forEach((i) => { if (_ed.auto[i]) _ed.auto[i].on = on; });
    compose();
  }
  // 自動で塗った所の一覧（1 か所ずつ外せる）
  function syncAuto() {
    const el = $('aoAuto'); if (!el) return;
    if (!_ed) { el.hidden = true; return; }
    el.hidden = false;
    if (_ed.text === null) { el.className = 'ao-auto is-none'; el.innerHTML = '🤖 写真・画像は自動では塗れません。隠したい所を「⬛ 黒く塗る」で囲んでください。'; return; }
    if (!_ed.text) { el.className = 'ao-auto is-none'; el.innerHTML = '🤖 この' + (_pdf ? 'ページ' : '画像') + 'には文字が入っていない（スキャンした PDF など）ため、自動では塗れません。隠したい所を「⬛ 黒く塗る」で囲んでください。'; return; }
    const a = _ed.auto;
    if (!a.length) { el.className = 'ao-auto is-none'; el.innerHTML = '🤖 自動で塗る所（社名・人名・連絡先・住所・番号）は見つかりませんでした。表の中も目で確かめてください。'; return; }
    const on = a.filter((r) => r.on).length;
    const cnt = {}; a.forEach((r) => { if (r.on) cnt[r.kind] = (cnt[r.kind] || 0) + 1; });
    const sum = Object.keys(cnt).map((k) => KIND[k] + ' ' + cnt[k]).join('・');
    const cr = _ed.crop;
    const outside = (r) => cr && (r.x + r.w <= cr.x || r.y + r.h <= cr.y || r.x >= cr.x + cr.w || r.y >= cr.y + cr.h);
    const wasOpen = el.querySelector('details')?.open;
    el.className = 'ao-auto';
    el.innerHTML = '<details' + (wasOpen ? ' open' : '') + '><summary>🤖 自動で <b>' + on + ' か所</b>を黒く塗りました' + (sum ? '（' + esc(sum) + '）' : '') + (on < a.length ? '・外した所 ' + (a.length - on) : '') + '　<span class="ao-auto-more">一覧を見る</span></summary>' +
      '<p class="ao-auto-note">文字の入った PDF から、社名・人名・連絡先・住所・番号の形を探して塗りました。見落としもあるので、画像を見て足りない所は手で塗ってください。読み取りに要る所まで塗っていたら、チェックを外すと元に戻ります。</p>' +
      '<div class="ao-auto-acts"><button type="button" data-ao="autoAll">すべて塗る</button><button type="button" data-ao="autoNone">すべて外す</button></div>' +
      '<ul class="ao-auto-list">' + a.map((r, i) => '<li data-i="' + i + '"' + (outside(r) ? ' class="is-out"' : '') + '><label><input type="checkbox" class="ao-auto-ck" data-i="' + i + '"' + (r.on ? ' checked' : '') + '> <span class="ao-auto-kind">' + esc(KIND[r.kind] || r.kind) + '</span> <span class="ao-auto-txt">' + esc(r.text.length > 40 ? r.text.slice(0, 40) + '…' : r.text) + '</span>' + (outside(r) ? ' <span class="ao-auto-o">切り抜きの外</span>' : '') + '</label></li>').join('') + '</ul></details>';
  }
  // 一覧の上にマウスを置くと、画像のその場所を枠で示す
  function showHi(i) {
    const hi = $('aoHi'), cv = $('aoCanvas'); if (!hi || !cv) return;
    const r = _ed && _ed.auto[i];
    if (!r || !_work) { hi.hidden = true; return; }
    const k = cv.clientWidth / _work.width, ox = _ed.crop ? _ed.crop.x : 0, oy = _ed.crop ? _ed.crop.y : 0;
    hi.hidden = false;
    hi.style.left = (cv.offsetLeft + (r.x - ox) * k) + 'px'; hi.style.top = (cv.offsetTop + (r.y - oy) * k) + 'px';
    hi.style.width = (r.w * k) + 'px'; hi.style.height = (r.h * k) + 'px';
  }

  // ---------- 送る ----------
  // 返ってきた料金の行を、メール取込の表として読める文にする（列は Tab・見出しつき）
  function rowsToText(r) {
    const lines = ['項目\t数量\t単位\t通貨\t単価\t金額\t備考'];
    (r.rows || []).forEach((x) => {
      // 金額の代わりに言葉・率の行（AI が basis で見分けた）：実費は「実費」、％は「5% of O/F」を単価の欄へ。必要時は備考の頭に「必要時」
      let price = x.price, amount = x.amount, note = x.note;
      if (x.basis === 'at_cost' && !price && !amount) price = '実費';
      else if (x.basis === 'percent' && x.pct) { price = x.pct + '%' + (x.pctOf ? ' of ' + x.pctOf : ''); amount = ''; }
      if (x.ifRequired && !/必要時|発生時|都度|if\s+(?:required|any|necessary|applicable)|as\s+required|when\s+(?:required|applicable)/i.test(String(x.name || '') + ' ' + String(note || ''))) note = '必要時' + (note ? ' ' + note : '');
      lines.push([x.name, x.qty, x.unit, x.ccy, price, amount, note].map((v) => String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ')).join('\t'));
    });
    if (r.remarks && r.remarks.length) { lines.push('', '【リマーク】'); r.remarks.forEach((t) => lines.push(t)); }
    return lines.join('\n');
  }
  // 量と料金を足す（料金の分からない回があれば合計の料金も「分からない」）
  function addUsage(sum, u) {
    if (!u) return sum;
    if (!sum) return { ...u };
    return { ...sum, total: (sum.total || 0) + (u.total || 0), input: (sum.input || 0) + (u.input || 0), output: (sum.output || 0) + (u.output || 0), usd: (sum.usd == null || u.usd == null) ? null : sum.usd + u.usd };
  }
  // リマーク（条件）を読む：ページごとに readRemarks を呼び、まとめて remark-ai.js の確認画面へ渡す
  async function sendRemarks(btn, pages) {
    const items = [], unread = [], failed = []; let usage = null, stop = null;
    const seen = new Set();
    try {
      for (let i = 0; i < pages.length; i++) {
        const n = pages[i];
        const cv = _pdf ? (_pages[n] && _pages[n].work) : _work; if (!cv) continue;
        btn.textContent = pages.length > 1 ? '読み取り中… ' + (i + 1) + ' / ' + pages.length + ' ページ' : '読み取り中…';
        const data = cv.toDataURL('image/jpeg', JPEG_Q).split(',')[1];
        let r = await post({ action: 'readRemarks', image: data, mediaType: 'image/jpeg' });
        for (let k = 0; k < 4 && !r.ok && r.error === 'rate_limited'; k++) {
          const ms = window.__aoRetryMs != null ? window.__aoRetryMs : 20000;
          btn.textContent = '混み合っているため待っています…（' + (i + 1) + ' / ' + pages.length + ' ページ）';
          await new Promise((res) => setTimeout(res, ms));
          r = await post({ action: 'readRemarks', image: data, mediaType: 'image/jpeg' });
        }
        usage = addUsage(usage, r.usage);
        if (!r.ok) {
          failed.push({ n, msg: r.error === 'bad_action' ? 'サーバー側の AI の部品が古いため、リマークを読めません（管理者が ai-ocr を入れ直す必要があります）' : (r.message || '読み取れませんでした') });
          if (['disabled', 'not_configured', 'nofunction', 'bad_key', 'spend_limit', 'no_credit', 'user_limit', 'team_limit', 'login', 'forbidden', 'network', 'rate_limited', 'upstream_rate', 'bad_action'].includes(r.error)) { stop = r; break; }
          continue;
        }
        (r.items || []).forEach((x) => { const k = String(x.ja || '').replace(/[\s　。、,.]/g, ''); if (k && !seen.has(k)) { seen.add(k); items.push(x); } });
        (r.unreadable || []).forEach((t) => unread.push(t));
      }
      if (usage) _sumAt = 0;
      if (!items.length) {
        const pgName = (n) => _pdf ? n + ' ページ目' : '画像';
        const why = failed.length ? failed.map((f) => pgName(f.n) + '：' + f.msg).join(' ／ ') : '条件・免責の文が見つかりませんでした。条件が書かれた部分を切り抜き直してお試しください';
        toast('⚠️ ' + why + (usage ? '　' + usageText(usage) : ''), 'warn', 8000); renderCost(true);
        if (stop && ['disabled', 'not_configured', 'nofunction', 'bad_key'].includes(stop.error)) { _status = null; renderBanner(await loadStatus(true)); }
        return;
      }
      const cb = _target && _target.onResult;
      close();
      if (typeof cb === 'function') cb({ items, unreadable: unread, usage, failed: failed.map((f) => f.n), by: 'ai-image' });
    } finally { delete btn.dataset.busy; syncSend(); }
  }
  // 📄 旧フォーマットの見積書を読む：送るページをまとめて 1 回で readOldQuote に送り、結果（頭書き・ルート・明細・リマーク）を返す
  async function sendOldQuote(btn, pages) {
    if (pages.length > OLDQ_MAX) { toast('⚠️ 一度に送れるのは ' + OLDQ_MAX + ' ページまでです。「このページを送る」を外して ' + OLDQ_MAX + ' ページ以下にしてください', 'warn', 6000); return; }
    btn.disabled = true; btn.dataset.busy = '1';
    try {
      const images = pages.map((n) => { const cv = _pdf ? (_pages[n] && _pages[n].work) : _work; return cv ? { image: cv.toDataURL('image/jpeg', JPEG_Q).split(',')[1], mediaType: 'image/jpeg' } : null; }).filter(Boolean);
      btn.textContent = '読み取り中…（' + images.length + ' ページ・' + (oqMode() === 'brief' ? '30 秒' : '1 分') + 'ほどかかります）';
      const brief = oqMode() === 'brief';   // 📝 依頼の中身だけ＝料金を読まない（安い AI・ルールは料金の言い換えなので渡さない）
      const hints = brief ? null : ((_target && _target.hints) || null);   // 旧見積の読み取りルール（言い換え・明細ではない行）を AI に渡す
      const body = (hints && ((hints.aliases || []).length || (hints.ignore || []).length)) ? { action: 'readOldQuote', images, hints } : { action: 'readOldQuote', images };
      if (brief) body.noRates = true;
      let r = await post(body);
      for (let k = 0; k < 4 && !r.ok && r.error === 'rate_limited'; k++) {
        const ms = window.__aoRetryMs != null ? window.__aoRetryMs : 20000;
        btn.textContent = '混み合っているため待っています…';
        await new Promise((res) => setTimeout(res, ms));
        r = await post(body);
      }
      if (r.usage) _sumAt = 0;
      const uTxt = r.usage ? '　' + usageText(r.usage) : '';
      if (!r.ok) {
        const msg = r.error === 'bad_action' ? 'サーバー側の AI の部品が古いため、旧フォーマットの見積書を読めません（管理者が ai-ocr を入れ直す必要があります）' : (r.message || '読み取れませんでした');
        toast('⚠️ ' + msg + uTxt, 'warn', 8000); renderCost(true);
        if (['disabled', 'not_configured', 'nofunction', 'bad_key'].includes(r.error)) { _status = null; renderBanner(await loadStatus(true)); }
        return;
      }
      const q = r.quote || {};
      if (!(q.rows || []).length && !(q.head && (q.head.refNo || q.head.date)) && !(q.route && (q.route.pol || q.route.pod))) {
        toast('⚠️ 見積書の項目が見つかりませんでした。ページを確かめてもう一度お試しください' + uTxt, 'warn', 8000); renderCost(true); return;
      }
      const cb = _target && _target.onResult;
      close();
      if (typeof cb === 'function') cb({ quote: q, usage: r.usage || null, pages: images.length, brief: !!(body.noRates && r.brief) });   // 古いサーバー（noRates を知らない）なら料金も読んだ結果なので、いつもの流れ
    } finally { delete btn.dataset.busy; syncSend(); }
  }
  async function send() {
    const btn = $('aoSend'); if (!btn || btn.disabled || !_work) return;
    if (_target && _target.kind === 'doccheck') {
      keepPage(); const pages = sendPages(); if (!pages.length) return;
      if (pages.length > OLDQ_MAX) { toast('⚠️ 一度に送れるのは ' + OLDQ_MAX + ' ページまでです。「このページを送る」を外して ' + OLDQ_MAX + ' ページ以下にしてください', 'warn', 6000); return; }
      const images = pages.map((n) => { const cv = _pdf ? (_pages[n] && _pages[n].work) : _work; return cv ? { image: cv.toDataURL('image/jpeg', JPEG_Q).split(',')[1], mediaType: 'image/jpeg' } : null; }).filter(Boolean);
      memSave();
      const cb = _target.onResult; _target.done = true;
      close();
      if (typeof cb === 'function') cb({ images });
      return;
    }
    if (_target && _target.kind === 'oldquote') { keepPage(); const pages = sendPages(); if (!pages.length) return; return sendOldQuote(btn, pages); }
    if (_target && _target.kind === 'remarks') {
      keepPage();
      const pages = sendPages(); if (!pages.length) return;
      btn.disabled = true; btn.dataset.busy = '1';
      return sendRemarks(btn, pages);
    }
    keepPage();
    const pages = sendPages(); if (!pages.length) return;
    btn.disabled = true; btn.dataset.busy = '1';
    const rows = [], remarks = [], unread = [], failed = [];
    let usage = null, stop = null;
    try {
      for (let i = 0; i < pages.length; i++) {
        const n = pages[i];
        const cv = _pdf ? (_pages[n] && _pages[n].work) : _work; if (!cv) continue;
        btn.textContent = pages.length > 1 ? '読み取り中… ' + (i + 1) + ' / ' + pages.length + ' ページ' : '読み取り中…';
        const data = cv.toDataURL('image/jpeg', JPEG_Q).split(',')[1];
        let r = await post({ action: 'read', image: data, mediaType: 'image/jpeg' });
        // 1 人 1 分 6 回までの決まり（このアプリの決まり）で断られたら少し待ってやり直す。
        // Claude API 側の混み合い（upstream_rate）はサーバーが 2 回までやり直し済みなので、ここでは重ねない（最大 3 回にそろえる）
        for (let k = 0; k < 4 && !r.ok && r.error === 'rate_limited'; k++) {
          const ms = window.__aoRetryMs != null ? window.__aoRetryMs : 20000;
          btn.textContent = '混み合っているため待っています…（' + (i + 1) + ' / ' + pages.length + ' ページ）';
          await new Promise((res) => setTimeout(res, ms));
          r = await post({ action: 'read', image: data, mediaType: 'image/jpeg' });
        }
        usage = addUsage(usage, r.usage);
        if (!r.ok) {
          failed.push({ n, msg: r.message || '読み取れませんでした' });
          if (['disabled', 'not_configured', 'nofunction', 'bad_key', 'spend_limit', 'no_credit', 'user_limit', 'team_limit', 'login', 'forbidden', 'network', 'rate_limited', 'upstream_rate'].includes(r.error)) { stop = r; break; }
          continue;
        }
        (r.rows || []).forEach((x) => rows.push(x));
        (r.remarks || []).forEach((t) => { if (t && !remarks.includes(t)) remarks.push(t); });
        (r.unreadable || []).forEach((t) => unread.push(t));
      }
      if (usage) _sumAt = 0;   // 使ったので合計を読み直す
      const uTxt = usage ? '　' + usageText(usage) : '';
      const pgName = (n) => _pdf ? n + ' ページ目' : '画像';
      if (!rows.length) {
        const why = failed.length ? failed.map((f) => pgName(f.n) + '：' + f.msg).join(' ／ ') : '料金の行が見つかりませんでした。表の部分を切り抜き直してお試しください';
        toast('⚠️ ' + why + uTxt, 'warn', 8000); renderCost(true);
        if (stop && ['disabled', 'not_configured', 'nofunction', 'bad_key'].includes(stop.error)) { _status = null; renderBanner(await loadStatus(true)); }
        return;
      }
      const canon = _canon;
      close();
      if (canon && typeof window.eiOpenForSubcon === 'function') window.eiOpenForSubcon(canon); else if (typeof window.openEmailImport === 'function') window.openEmailImport();
      const t = $('eiText'); if (!t) return;
      t.value = rowsToText({ rows, remarks });
      if (typeof window.eiSetSrcKind === 'function') window.eiSetSrcKind('ocr');
      if (typeof window.eiParse === 'function') window.eiParse();
      const done = pages.length - failed.length;
      toast('📷 AI が ' + (pages.length > 1 ? done + ' ページから ' : '') + rows.length + ' 行を読みました' +
        (unread.length ? '（読みにくい行 ' + unread.length + ' 件は入れていません）' : '') +
        (failed.length ? '。読めなかったページ：' + failed.map((f) => f.n).join('・') : '') +
        (stop ? '（途中で止めました：' + stop.message + '）' : '') +
        '。金額・単位を確かめてから挿入してください' + uTxt, failed.length ? 'warn' : 'success', 9000);
    } finally { delete btn.dataset.busy; syncSend(); }
  }

  window.aiOcrOpen = open;
  window.aiOcrLoadFile = (f) => { if ($('aoModal')?.classList.contains('open') && f) return loadFile(f); };
  // PDF・画像をこの窓にドラッグ&ドロップしても読み込む（js/file-drop.js）。書類のチェック（doccheck）は読む書類が決まっているので受けない
  (window.fileDropZones = window.fileDropZones || []).push({
    sel: '#aoModal.open', box: '.ao-box', kinds: ['pdf', 'image'], label: 'ここに PDF・画像を落とすと読み込みます',
    ok: () => !(_target && _target.kind === 'doccheck') && !($('aoSend') && $('aoSend').dataset.busy),
    onFile: (f) => loadFile(f),
  });
  window.aiOcrClose = close;
  window.aiOcrStatus = loadStatus;
  window.aiOcrPost = post;
  window.aiUsageText = usageText;                       // 1 回分の量と料金の文
  window.aiUsageLoad = loadUsage;                       // 合計（今日・今月・自分・全期間）
  window.aiUsageHtml = usageHtml;                       // 合計の表示（details）
  window.aiUsageDirty = () => { _sumAt = 0; };   // メール取込の「🤖 AI で読む」（文）も同じ窓口を使う
  window.aiOcrStatusText = (st) => (st && STATUS_TEXT[st.reason]) ? STATUS_TEXT[st.reason].replace(/切り抜き・黒塗りまでは試せます。?/, '').trim() : ((st && st.message) || '');
  window.aiOcrDebug = { applyRect: (t, x, y, w, h) => { _tool = t; return applyRect(x, y, w, h); }, setTool: (t) => { _tool = t; syncTools(); }, size: () => _work ? [_work.width, _work.height] : null, rowsToText, pixel: (x, y) => _work ? [..._work.getContext('2d').getImageData(x, y, 1, 1).data] : null, setCanvas: (c) => setWork(c), zoom: () => _zoom, pages: () => sendPages(), auto: () => _ed ? _ed.auto.map((r) => ({ ...r })) : null, scanLine: (t) => scanLine(t, knownNames()) };
})();
