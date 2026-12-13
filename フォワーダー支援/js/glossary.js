/* ============================================================
 * 📖 用語集（js/glossary.js・CSS は css/glossary.css）
 *   ・画面：「📂 その他 → 📖 用語集」（#tab-glossary／#glRoot・window.initGlossaryTab）
 *   ・記事の中のリンク：window.Glossary.linkify(文, seen) が、文の中の用語を
 *     <button class="gl-term"> にして返す（同じ用語は 1 つの記事で最初の 1 か所だけ）。
 *     押すと小さな吹き出し（#glPop）に説明が出て、［用語集でくわしく見る］でこのタブへ。
 *   ・用語＝アプリに入っている標準の用語（BUILTIN）＋チームで足した用語（表 glossary_terms
 *     ＝docs/sql/glossary.sql）。同じ名前ならチームの方が優先（標準の用語を直す＝上書き）。
 *     表が無い（SQL 未実行）・未ログインのあいだは標準の用語だけ。
 * ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s+/g, '');
  const keyOf = s => String(s || '').normalize('NFKC').trim().toLowerCase();
  const CACHE_MS = 5 * 60 * 1000;
  const CATS = ['運賃・料金', 'コンテナ・貨物', '船・航路', '港・物流', '書類・通関', '取引条件', '環境・規制', '市況・指数', '見積の画面'];

  // ---------- 標準の用語（一般的な業界用語の説明・アプリが持つ） ----------
  //   [用語, 読み・正式名, 別の書き方, 分類, ひと言, くわしい説明]
  const B = [
    ['BAF', 'Bunker Adjustment Factor', ['バンカーサーチャージ', '燃油サーチャージ'], '運賃・料金', '燃料（重油）の値段の上下に合わせて、海上運賃に足す割増料金。', '燃料の値段は大きく変わるため、運賃とは別に BAF として決め、定期的に見直します。LSS（低硫黄燃料の割増）と一緒に案内されることもあります。'],
    ['CAF', 'Currency Adjustment Factor', [], '運賃・料金', '為替の変動に合わせて運賃に足す（引く）割増料金。', ''],
    ['GRI', 'General Rate Increase', ['一律運賃値上げ'], '運賃・料金', '船会社が航路の運賃を一律に上げること。日付を決めて事前に案内される。', '市況によっては案内どおりに浸透しないこともあります。お客様への見積の有効期限と合わせて確かめます。'],
    ['PSS', 'Peak Season Surcharge', ['繁忙期割増'], '運賃・料金', '荷物が多い時期に、運賃に足される割増料金。', ''],
    ['THC', 'Terminal Handling Charge', ['ターミナル・ハンドリング・チャージ'], '運賃・料金', 'コンテナターミナルでコンテナを積み下ろし・取り扱う料金。', '積み地側（輸出 THC）と揚げ地側（輸入 THC）でそれぞれかかります。'],
    ['LSS', 'Low Sulphur Surcharge', ['低硫黄燃料サーチャージ'], '運賃・料金', '硫黄分の少ない燃料（規制対応）を使う分の割増料金。', ''],
    ['DEM', 'Demurrage', ['デマレージ'], '運賃・料金', 'コンテナをターミナル（CY）に置いたまま、無料期間を過ぎたときの保管料。', '無料期間（フリータイム）は船会社・港で違います。DET と合わせて「DEM/DET」と呼ばれます。'],
    ['DET', 'Detention', ['ディテンション'], '運賃・料金', 'コンテナをターミナルの外へ持ち出したまま、返却期限を過ぎたときの延滞料。', ''],
    ['フリータイム', 'Free Time', [], '運賃・料金', 'コンテナを無料で置いておける・借りておける日数。過ぎると DEM・DET がかかる。', ''],
    ['スポット運賃', 'Spot Rate', ['スポット', 'スポットレート'], '運賃・料金', 'その時々の市況で決まる、1 回ごとの運賃。長期契約の運賃より動きが大きい。', ''],
    ['長期契約運賃', 'Contract Rate', ['長期契約', 'コントラクト運賃'], '運賃・料金', '荷主と船会社が、一定期間（多くは 1 年）の運賃をあらかじめ決めて結ぶ契約の運賃。', ''],
    ['R/T', 'Revenue Ton（運賃トン）', ['RT', 'W/M', '運賃トン'], '運賃・料金', '重さ（トン）と容積（CBM）の大きい方で数える、LCL の運賃の単位。', '1 R/T＝1 トンまたは 1 CBM。'],
    ['C/W', 'Chargeable Weight（課金重量）', ['課金重量'], '運賃・料金', '航空運賃を計算する重さ。実際の重さと容積重量の大きい方。', '容積重量は 縦×横×高さ（cm）÷ 6,000 で求めます。'],
    ['TEU', 'Twenty-foot Equivalent Unit', [], 'コンテナ・貨物', '20 フィートのコンテナ 1 本分を 1 とする、輸送量・船の大きさの単位。', '40 フィートのコンテナは 2 TEU（＝1 FEU）です。'],
    ['FEU', 'Forty-foot Equivalent Unit', [], 'コンテナ・貨物', '40 フィートのコンテナ 1 本分を 1 とする単位（＝2 TEU）。', ''],
    ['FCL', 'Full Container Load', [], 'コンテナ・貨物', 'コンテナ 1 本を 1 つの荷主で貸し切って運ぶこと。', ''],
    ['LCL', 'Less than Container Load', ['混載'], 'コンテナ・貨物', 'いくつかの荷主の荷物を 1 本のコンテナにまとめて運ぶこと（混載）。', ''],
    ['CBM', 'Cubic Meter（立方メートル）', ['M3', '立米'], 'コンテナ・貨物', '荷物の容積。縦×横×高さ（m）。', ''],
    ['リーファー', 'Reefer（冷凍・冷蔵コンテナ）', ['リーファーコンテナ', '冷凍コンテナ'], 'コンテナ・貨物', '温度を保てる冷凍・冷蔵のコンテナ。電源につないで使う。', ''],
    ['空コンテナ', 'Empty Container', ['空コン', 'エンプティ'], 'コンテナ・貨物', '荷物の入っていないコンテナ。地域ごとの過不足（偏在）が運賃にも影響する。', ''],
    ['アライアンス', 'Alliance', ['海運アライアンス'], '船・航路', 'いくつかの船会社が船を出し合い、航路を共同で運航するしくみ。', '組み合わせは数年ごとに見直されることがあり、寄港地や所要日数が変わることがあります。'],
    ['ブランクセーリング', 'Blank Sailing', ['欠便', '抜港', 'ブランク・セーリング'], '船・航路', '予定していた便を出さない（欠便にする）こと。荷物が少ない時期の調整に使われる。', '似た言葉の「抜港」は、ある港に寄らないこと。どちらもブッキング・納期に影響します。'],
    ['スケジュール遵守率', 'Schedule Reliability', ['定時性', 'スケジュール信頼性'], '船・航路', '船が予定どおりの日に着いた割合。', ''],
    ['トランシップ', 'Transshipment', ['積み替え', 'T/S', 'トランシップメント'], '船・航路', '途中の港で別の船に積み替えて運ぶこと。', ''],
    ['フィーダー', 'Feeder', ['フィーダー船'], '船・航路', '大きな港（ハブ）と周りの小さな港を結ぶ、小さめの船・航路。', ''],
    ['本船', 'Mother Vessel', [], '船・航路', '幹線の航路を走る大きな船。フィーダーに対していう。', ''],
    ['NVOCC', 'Non-Vessel Operating Common Carrier', ['NVO'], '船・航路', '自社の船を持たず、船会社のスペースを使って運送を引き受ける事業者。', ''],
    ['用船', 'Chartering', ['傭船', 'チャーター'], '船・航路', '船を持ち主から借りること。期間で借りる・1 航海だけ借りる などがある。', ''],
    ['喜望峰回り', 'Cape of Good Hope Routing', ['喜望峰経由'], '船・航路', 'スエズ運河を通らず、アフリカ南端を回る航路。日数と燃料が増える。', ''],
    ['ETD', 'Estimated Time of Departure', [], '船・航路', '出港（出発）の予定日時。', ''],
    ['ETA', 'Estimated Time of Arrival', [], '船・航路', '入港（到着）の予定日時。', ''],
    ['CY', 'Container Yard', ['コンテナヤード'], '港・物流', '港でコンテナを受け渡し・保管する場所。', ''],
    ['CFS', 'Container Freight Station', [], '港・物流', 'LCL の荷物を集めてコンテナに積み込む（取り出す）倉庫。', ''],
    ['CYカット', 'CY Cut', ['CY CUT'], '港・物流', '輸出のコンテナを CY に搬入できる締め切り。', ''],
    ['滞船', 'Port Congestion', ['港湾混雑', '沖待ち', 'コンジェスチョン'], '港・物流', '港が混んで、船が入港・荷役を待つこと。遅れやサーチャージの原因になる。', ''],
    ['ハブ港', 'Hub Port', [], '港・物流', '多くの航路が集まり、積み替えの拠点になる大きな港。', ''],
    ['ICD', 'Inland Container Depot', ['インランドデポ'], '港・物流', '内陸にあるコンテナの受け渡し・通関の拠点。', ''],
    ['B/L', 'Bill of Lading（船荷証券）', ['船荷証券'], '書類・通関', '船会社が荷物を受け取った証拠で、荷物を受け取る権利を表す書類。', ''],
    ['D/O', 'Delivery Order（荷渡指図書）', ['荷渡指図書'], '書類・通関', '輸入で、荷物を引き取るために必要な書類。', ''],
    ['S/I', 'Shipping Instruction（船積指図書）', ['船積指図書'], '書類・通関', 'B/L を作るための情報を船会社に伝える書類。', ''],
    ['VGM', 'Verified Gross Mass', [], '書類・通関', 'コンテナの総重量を確かめて、船に積む前に届け出るもの（国際的な決まり）。', ''],
    ['AFR', 'Advance Filing Rules', ['出港前報告'], '書類・通関', '日本へ入る海上コンテナの荷物の情報を、積み地を出る前に届け出る決まり。', ''],
    ['AMS', 'Automated Manifest System', [], '書類・通関', '米国へ入る荷物の情報を、積む前に届け出る決まり。', ''],
    ['HSコード', 'HS Code', ['関税分類'], '書類・通関', '品物を分類する世界共通の番号。関税率や規制を調べるときに使う。', ''],
    ['インコタームズ', 'Incoterms', [], '取引条件', '売り手と買い手が、費用とリスクをどこまで持つかを決める世界共通の取引条件。', 'EXW・FOB・CIF・DAP などがあります。'],
    ['FOB', 'Free On Board', [], '取引条件', '売り手が積み地で本船に積むまでの費用とリスクを持つ取引条件。', ''],
    ['CIF', 'Cost, Insurance and Freight', [], '取引条件', '売り手が揚げ地までの運賃と保険料を持つ取引条件（リスクは積み地で移る）。', ''],
    ['CII', 'Carbon Intensity Indicator', [], '環境・規制', '船が貨物を運ぶときの CO2 の出し方を格付けする国際的な決まり。', ''],
    ['EU ETS', 'EU Emissions Trading System', ['ETS', '排出量取引'], '環境・規制', 'EU の排出量取引の制度。海運も対象になり、運賃の割増につながることがある。', ''],
    ['LNG燃料', 'LNG Fuel', ['LNG燃料船'], '環境・規制', '液化天然ガスを燃料にすること。重油より CO2 などが少ない。', ''],
    ['IMO', 'International Maritime Organization（国際海事機関）', ['国際海事機関'], '環境・規制', '船の安全や環境の決まりを作る国連の機関。', ''],
    ['SCFI', 'Shanghai Containerized Freight Index', ['上海輸出コンテナ運賃指数'], '市況・指数', '上海から各地へのコンテナのスポット運賃の動きを表す指数。毎週出る。', ''],
    ['WCI', 'World Container Index', [], '市況・指数', '主な航路のコンテナ運賃の動きを表す指数。毎週出る。', ''],
    ['運賃指数', 'Freight Index', [], '市況・指数', '運賃の動きを数字で表したもの。運賃の上がり下がりをつかむ目安。', ''],
    ['サブコン', 'Sub-Contractor', ['協力会社'], '見積の画面', '見積の行ごとの費用の支払い先（集荷・通関・配送の業者や船会社など）。', ''],
    ['乗せ幅', 'Mark-up', ['マークアップ'], '見積の画面', '仕入に足す自社の利益の分。仕入＋乗せ幅＝売値。', ''],
  ];
  const BUILTIN = B.map(a => ({ term: a[0], reading: a[1], aliases: a[2], category: a[3], short: a[4], body: a[5], src: 'builtin' }));

  // ---------- データ ----------
  const ST = { state: '', rows: [], loadedAt: 0, loading: null, q: '', cat: '', open: '', edit: null, saving: false, msg: '', noAi: false, checks: [], noChecks: false, ngOpen: '', ckBusy: false };
  const listeners = new Set();
  const client = () => typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null;
  const user = () => typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null;
  const missing = e => /relation|does not exist|schema cache|not find|PGRST205|42P01/i.test(String((e && (e.message || e.code)) || ''));
  const canWrite = () => !!user() && ST.state === 'ok' && window._myRole !== 'viewer';
  const canAi = () => canWrite() && !ST.noAi;
  const canCheck = () => canWrite() && !ST.noChecks;
  const me = () => String((user() || {}).email || '').toLowerCase();
  const nameOf = e => typeof window.cloudNameFor === 'function' ? window.cloudNameFor(e) : String(e || '').split('@')[0];

  async function load(force) {
    if (!force && ST.loadedAt && Date.now() - ST.loadedAt < CACHE_MS && !(ST.state === 'login' && user())) return;
    if (ST.loading) return ST.loading;
    ST.loading = (async () => {
      const c = client();
      if (!c || !user()) { ST.state = 'login'; ST.rows = []; return; }
      try {
        const COLS = 'id,term,reading,aliases,category,short,body,no_link,created_by,updated_by,updated_at';
        let r = await c.from('glossary_terms').select(COLS + ',ai_draft,ai_model').order('term').limit(2000);
        ST.noAi = false;
        // AI の印の列がまだ無い（docs/sql/glossary-ai.sql が未実行）ときは、列なしで読み直す
        if (r.error && /ai_draft|ai_model/i.test(String(r.error.message || ''))) { ST.noAi = true; r = await c.from('glossary_terms').select(COLS).order('term').limit(2000); }
        if (r.error) { ST.state = missing(r.error) ? 'missing' : 'error'; ST.rows = []; return; }
        ST.rows = r.data || []; ST.state = 'ok'; ST.loadedAt = Date.now();
        await loadChecks(c);
      } catch (e) { ST.state = 'error'; ST.rows = []; }
    })().finally(() => { ST.loading = null; rebuild(); listeners.forEach(fn => { try { fn(); } catch (e) { } }); });
    return ST.loading;
  }

  // ファクトチェック（AI が支援した用語への ⭕／❌）。表が無い（glossary-ai.sql が未実行）ときは出さない
  async function loadChecks(c) {
    c = c || client(); if (!c) return;
    try {
      const r = await c.from('glossary_checks').select('id,term_id,user_email,verdict,note,updated_at').limit(5000);
      if (r.error) { ST.noChecks = true; ST.checks = []; return; }
      ST.noChecks = false; ST.checks = r.data || [];
    } catch (e) { ST.noChecks = true; ST.checks = []; }
  }
  // 用語ごとの確認。説明を直したあとに付けた確認だけを数える（直す前の確認は「直す前」として別に）
  function checksOf(t) {
    const list = t && t.id ? ST.checks.filter(x => x.term_id === t.id) : [];
    const since = t && t.updatedAt ? Date.parse(t.updatedAt) || 0 : 0;
    const fresh = [], old = [];
    list.forEach(x => ((Date.parse(x.updated_at) || 0) + 1000 >= since ? fresh : old).push(x));
    const mine = list.find(x => x.user_email === me()) || null;
    return { fresh, old, ok: fresh.filter(x => x.verdict === 'ok'), ng: fresh.filter(x => x.verdict === 'ng'), mine, mineFresh: !!(mine && fresh.includes(mine)) };
  }

  // 標準の用語＋チームの用語（同じ名前はチームが優先）
  let ALL = [], BYKEY = new Map(), MATCH = null;
  function rebuild() {
    const m = new Map();
    BUILTIN.forEach(t => m.set(keyOf(t.term), Object.assign({ key: keyOf(t.term) }, t)));
    ST.rows.forEach(r => {
      const k = keyOf(r.term), base = m.get(k);
      m.set(k, { key: k, id: r.id, term: r.term, reading: r.reading || '', aliases: Array.isArray(r.aliases) ? r.aliases.map(String).filter(Boolean) : [], category: r.category || '', short: r.short || '', body: r.body || '', noLink: !!r.no_link, ai: !!r.ai_draft, aiModel: r.ai_model || '', src: 'team', over: !!(base && base.src === 'builtin'), createdBy: r.created_by, updatedBy: r.updated_by, updatedAt: r.updated_at });
    });
    ALL = [...m.values()].sort((a, b) => sortKey(a).localeCompare(sortKey(b), 'ja'));
    BYKEY = m; MATCH = null;
  }
  const sortKey = t => (/^[\x20-\x7e]/.test(t.term) ? 'z' : '') + norm(t.term);
  rebuild();

  // ---------- 記事の中の言葉をリンクにする ----------
  //   長い言葉が先（「CYカット」を「CY」より先に）。英数字の言葉は前後が英数字でないときだけ（「TEUS」の TEU は取らない）。
  function matcher() {
    if (MATCH) return MATCH;
    const words = new Map();
    ALL.forEach(t => {
      if (t.noLink) return;
      [t.term].concat(t.aliases || []).forEach(w => {
        w = String(w || '').trim(); if ([...w].length < 2) return;
        const k = w.toLowerCase(); if (!words.has(k)) words.set(k, t.key);
      });
    });
    const list = [...words.keys()].sort((a, b) => b.length - a.length);
    const rx = list.length ? new RegExp(list.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi') : null;
    MATCH = { rx, words };
    return MATCH;
  }
  const isAsc = c => /[A-Za-z0-9]/.test(c || '');
  // text をエスケープしつつ、用語を <button class="gl-term"> にする。seen（Set）に入った用語はもうリンクしない
  function linkify(text, seen) {
    const s = String(text == null ? '' : text), M = matcher();
    if (!M.rx || !s) return esc(s);
    seen = seen || new Set();
    let out = '', last = 0, m;
    M.rx.lastIndex = 0;
    while ((m = M.rx.exec(s))) {
      const w = m[0], i = m.index;
      if (/^[A-Za-z0-9]/.test(w) && isAsc(s[i - 1])) continue;
      if (/[A-Za-z0-9]$/.test(w) && isAsc(s[i + w.length])) continue;
      const key = M.words.get(w.toLowerCase());
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const t = BYKEY.get(key);
      out += esc(s.slice(last, i)) + '<button type="button" class="gl-term" data-gl="' + esc(key) + '" title="' + esc(t.term + '：' + t.short) + '">' + esc(w) + '</button>';
      last = i + w.length;
    }
    return out + esc(s.slice(last));
  }

  // ---------- 吹き出し ----------
  function closePop() { const p = $('glPop'); if (p) p.remove(); window.removeEventListener('keydown', popKey, true); }
  function popKey(e) { if (e.key === 'Escape' && $('glPop')) { e.stopPropagation(); e.preventDefault(); const k = $('glPop').dataset.from; closePop(); const b = k && document.querySelector('.gl-term[data-gl="' + CSS.escape(k) + '"]'); if (b) b.focus(); } }
  function showPop(btn, keyArg, rectArg) {
    const t = BYKEY.get(keyArg || btn.dataset.gl); if (!t) return;
    closePop();
    const p = document.createElement('div');
    p.id = 'glPop'; p.className = 'gl-pop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', '用語の説明：' + t.term); p.dataset.from = t.key;
    p.innerHTML = '<div class="gl-pop-h"><b>' + esc(t.term) + '</b>' + (t.reading ? '<span>' + esc(t.reading) + '</span>' : '') + '<button type="button" class="gl-pop-x" data-gl-act="close" aria-label="閉じる">✕</button></div>' +
      '<p class="gl-pop-s">' + esc(t.short) + '</p>' +
      (t.ai ? (() => { const c = checksOf(t); return '<p class="gl-pop-ai' + (c.ng.length ? ' is-ng' : '') + '">🤖 AI が作成を支援' + (ST.noChecks ? '' : '　⭕ ' + c.ok.length + '・❌ ' + c.ng.length + (c.ng.length ? '（間違いの指摘あり）' : !c.ok.length ? '（まだ確認されていません）' : '')) + '</p>'; })() : '') +
      '<div class="gl-pop-f">' + (t.category ? '<span class="gl-cat">' + esc(t.category) + '</span>' : '') +
      '<button type="button" class="gl-pop-go" data-gl-act="go" data-gl-k="' + esc(t.key) + '">📖 用語集でくわしく見る ›</button></div>';
    document.body.appendChild(p);
    const phone = window.matchMedia && window.matchMedia('(max-width: 600px)').matches;
    if (phone) p.classList.add('is-sheet');
    else {
      const r = rectArg || btn.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight;
      let x = Math.min(Math.max(8, r.left), window.innerWidth - w - 8), y = r.bottom + 6;
      if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 6);
      p.style.left = x + 'px'; p.style.top = y + 'px';
    }
    window.addEventListener('keydown', popKey, true);
    const go = p.querySelector('.gl-pop-go'); if (go) go.focus({ preventScroll: true });
  }
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-gl-act]');
    if (a && a.closest('#glPop')) { e.preventDefault(); if (a.dataset.glAct === 'go') { const k = a.dataset.glK; closePop(); openTerm(k); } else closePop(); return; }
    const b = e.target.closest('.gl-term[data-gl]');
    if (b) { e.preventDefault(); e.stopPropagation(); if ($('glPop') && $('glPop').dataset.from === b.dataset.gl) closePop(); else showPop(b); return; }
    if ($('glPop') && !e.target.closest('#glPop')) closePop();
  }, true);
  window.addEventListener('scroll', e => { const p = $('glPop'); if (p && !p.classList.contains('is-sheet') && !(e.target && e.target.closest && e.target.closest('#glPop'))) closePop(); }, true);

  // このタブでその用語を開く
  function openTerm(key) {
    const btn = document.querySelector('.cat-btn[aria-controls="tab-glossary"]');
    ST.q = ''; ST.cat = ''; ST.open = key || ''; ST.edit = null;
    if (typeof window.switchCategory === 'function') window.switchCategory('glossary', btn);
    else render();
    setTimeout(() => { const c = document.querySelector('#glRoot .gl-card[data-k="' + CSS.escape(key) + '"]'); if (c) { try { c.scrollIntoView({ block: 'center' }); } catch (e) { } const h = c.querySelector('.gl-card-h'); if (h) h.focus({ preventScroll: true }); } }, 30);
  }

  // ---------- 🤖 AI に下書きを作らせる（Edge Function news-ask の {action:'term'}） ----------
  //   送るのは「用語・その言葉が出てきた 1 文・分類の候補」だけ。下書きは人が確かめて直してから保存する（保存すると「AI が支援」の印）。
  const fnUrl = () => String((window.CLOUD_CONFIG || {}).url || '').replace(/\/$/, '') + '/functions/v1/news-ask';
  async function aiPost(body) {
    const c = client(); let ses = null;
    try { ses = c ? (await c.auth.getSession()).data.session : null; } catch (e) { ses = null; }
    if (!ses) return { ok: false, message: 'ログインすると使えます' };
    let res;
    try { res = await fetch(fnUrl(), { method: 'POST', headers: { Authorization: 'Bearer ' + ses.access_token, apikey: (window.CLOUD_CONFIG || {}).publishableKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
    catch (e) { return { ok: false, message: 'AI に接続できませんでした' }; }
    const j = await res.json().catch(() => ({}));
    if (res.status === 404 && !j.error) return { ok: false, message: 'AI の下書きはまだ準備中です（管理者の設定がまだです）' };
    if (j.error === 'bad_action') return { ok: false, message: 'AI の下書きはまだ準備中です（管理者が news-ask を入れ直すと使えます）' };
    if (!res.ok || j.ok === false) return Object.assign({ ok: false, message: j.message || ('エラー（' + res.status + '）') }, j);
    return j;
  }
  const usageLine = u => !u ? '' : typeof window.aiUsageText === 'function' ? window.aiUsageText(u) : '🔢 ' + (u.total || 0) + ' トークン';
  function aiNote(form, html, cls) {
    let n = form.querySelector('.gl-ai-note');
    if (!n) { n = document.createElement('div'); n.className = 'gl-ai-note'; n.setAttribute('role', 'status'); const b = form.querySelector('[data-gl-add="ai"], [data-gl-act2="ai"]'); (b ? b.parentNode : form).insertBefore(n, b ? b.nextSibling : null); }
    n.className = 'gl-ai-note' + (cls ? ' ' + cls : ''); n.innerHTML = html;
  }
  async function aiFill(form, btn) {
    const term = String((form.querySelector('[name="term"]') || {}).value || '').trim();
    if (!term) { aiNote(form, '先に用語を入れてください。', 'is-err'); return; }
    btn.disabled = true; const label = btn.textContent; btn.textContent = '🤖 AI が下書きを作っています…';
    aiNote(form, '少し待ってください（10 秒ほど）。');
    const isNew = !form.querySelector('[name="term"][readonly]');
    const j = await aiPost({ action: 'term', term, context: form.dataset.ctx || '', cats: CATS, known: isNew ? knownList() : [] });
    btn.disabled = false;
    if (typeof window.aiUsageDirty === 'function') window.aiUsageDirty();
    if (!j || !j.ok || !j.draft) { btn.textContent = label; aiNote(form, esc((j && j.message) || '下書きを作れませんでした') + (j && j.usage ? '<small>' + esc(usageLine(j.usage)) + '</small>' : ''), 'is-err'); return; }
    btn.textContent = '🤖 AI にもう一度作らせる';
    const d = j.draft, set = (n, v, force) => { const el = form.querySelector('[name="' + n + '"]'); if (el && v && (force || !el.value.trim())) el.value = v; };
    set('reading', d.reading); set('short', d.short, true); set('body', d.body, true); set('category', d.category);
    const ai = form.querySelector('[name="ai"]'); if (ai) ai.value = (j.usage && j.usage.model) || 'ai';
    // 同じ意味の用語がある（AI の判断）→ 登録の前に確かめてもらう（規則で見つかったものが先）
    if (isNew && d.same_as && !ruleSame(term)) {
      const t = ALL.find(x => keyOf(x.term) === keyOf(d.same_as));
      if (t && keyOf(t.term) !== keyOf(term)) { form.dataset.dupSrc = 'ai'; form.dataset.dupTerm = keyOf(term); showDup(form, { t, why: d.same_reason || '', src: 'ai', already: (t.aliases || []).some(w => keyOf(w) === keyOf(term)) }); }
    }
    aiNote(form, '<b>🤖 AI の下書きです。</b>間違いがないか確かめて、直してから保存してください。保存すると「AI が作成を支援」の印が付き、みんなで ⭕／❌ を付けられます。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a>' +
      (d.confidence === 'low' ? '<span class="gl-ai-low">⚠ AI は自信がありません' + (d.note ? '：' + esc(d.note) : '') + '</span>' : d.note ? '<span>メモ：' + esc(d.note) + '</span>' : '') +
      (j.usage ? '<small>' + esc(usageLine(j.usage)) + '</small>' : ''), 'is-ok');
  }
  const aiFields = v => v ? { ai_draft: true, ai_model: v === 'ai' ? '' : String(v).slice(0, 60) } : {};

  // ---------- ファクトチェック（⭕ 合っている／❌ 間違いがある・1 人 1 つ） ----------
  function checkHtml(t) {
    if (!t.ai) return '';
    const c = checksOf(t), w = canCheck(), nm = x => esc(nameOf(x.user_email));
    let h = '<div class="gl-fc"><p class="gl-fc-h">🤖 この説明は AI が作成を支援しました' + (t.aiModel ? '（' + esc(t.aiModel) + '）' : '') + '。合っているか確かめて、⭕ か ❌ を付けてください。</p>';
    if (ST.noChecks) return h + '<p class="gl-note">⭕／❌ を付けるには、サーバー側の準備（docs/sql/glossary-ai.sql の実行）が必要です。</p></div>';
    const on = v => !!(c.mineFresh && c.mine.verdict === v);
    h += '<div class="gl-fc-btns" role="group" aria-label="ファクトチェック">' +
      '<button type="button" class="gl-fc-b is-ok' + (on('ok') ? ' is-on' : '') + '" data-gl-act2="fc" data-v="ok" aria-pressed="' + on('ok') + '"' + (w ? '' : ' disabled') + '>⭕ 合っている <b>' + c.ok.length + '</b></button>' +
      '<button type="button" class="gl-fc-b is-ng' + (on('ng') ? ' is-on' : '') + '" data-gl-act2="fc" data-v="ng" aria-pressed="' + on('ng') + '"' + (w ? '' : ' disabled') + '>❌ 間違いがある <b>' + c.ng.length + '</b></button>' +
      (c.mineFresh ? '<span class="gl-fc-mine">あなたは ' + (c.mine.verdict === 'ok' ? '⭕' : '❌') + ' を付けました（もう一度押すと取り消し）</span>' : '') + '</div>';
    if (ST.ngOpen === t.key) h += '<form class="gl-fc-form" data-gl-fcform="1"><label><span>どこが違うか（任意・300 字まで）</span><textarea name="note" maxlength="300" rows="2" placeholder="例）料率は 2025 年から変わっている">' + esc(c.mine && c.mine.verdict === 'ng' ? c.mine.note : '') + '</textarea></label>' +
      '<div class="gl-form-f"><button type="button" class="gl-btn" data-gl-act2="fccancel">やめる</button><button type="submit" class="gl-btn is-pri"' + (ST.ckBusy ? ' disabled' : '') + '>❌ を付ける</button></div></form>';
    if (c.ok.length) h += '<p class="gl-fc-who">⭕ ' + c.ok.map(nm).join('、') + '</p>';
    if (c.ng.length) h += '<ul class="gl-fc-ng">' + c.ng.map(x => '<li><b>❌ ' + nm(x) + '</b>' + (x.note ? '：' + esc(x.note) : '') + '</li>').join('') + '</ul>';
    if (c.old.length) h += '<p class="gl-fc-old">説明を直す前の確認：⭕ ' + c.old.filter(x => x.verdict === 'ok').length + '・❌ ' + c.old.filter(x => x.verdict === 'ng').length + '（直したあとに、もう一度確かめてください）</p>';
    if (!w && !canWrite()) h += '<p class="gl-fc-old">ログインしたメンバーが付けられます（閲覧のみの人は付けられません）。</p>';
    return h + '</div>';
  }
  const fcBadge = t => { if (!t.ai) return ''; const c = checksOf(t); return '<span class="gl-ai' + (c.ng.length ? ' is-ng' : !c.ok.length ? ' is-wait' : '') + '" title="AI が作成を支援した説明">🤖 AI 支援' + (ST.noChecks ? '' : c.ok.length || c.ng.length ? ' ⭕' + c.ok.length + ' ❌' + c.ng.length : ' · 確認待ち') + '</span>'; };
  async function setCheck(t, v, note) {
    const c = client(); if (!c || !t.id || ST.ckBusy) return;
    const k = checksOf(t);
    ST.ckBusy = true;
    try {
      let r;
      if (v === null) r = await c.from('glossary_checks').delete().eq('id', k.mine.id).select('id');
      else if (k.mine) r = await c.from('glossary_checks').update({ verdict: v, note: note || '' }).eq('id', k.mine.id).select('id');
      else r = await c.from('glossary_checks').insert({ term_id: t.id, verdict: v, note: note || '' }).select('id');
      if (r.error || !(r.data || []).length) throw r.error || new Error('保存できませんでした');
      ST.ngOpen = '';
      await loadChecks(c);
      if (typeof window.quoteShowToast === 'function') window.quoteShowToast(v === null ? '確認を取り消しました' : v === 'ok' ? '⭕ を付けました' : '❌ を付けました', 'success');
    } catch (e) { if (typeof window.quoteShowToast === 'function') window.quoteShowToast('付けられませんでした（' + String((e && e.message) || e).slice(0, 60) + '）', 'error'); }
    finally { ST.ckBusy = false; render(); }
  }

  // ---------- 画面 ----------
  const hay = t => norm([t.term, t.reading, (t.aliases || []).join(' '), t.category, t.short, t.body].join(' '));
  function filtered() {
    const words = String(ST.q || '').split(/\s+/).map(norm).filter(Boolean);
    return ALL.filter(t => (!ST.cat || (ST.cat === '__ai' ? t.ai : (t.category || 'その他') === ST.cat)) && words.every(w => hay(t).includes(w)));
  }
  function catsInUse() {
    const c = new Map(); ALL.forEach(t => { const k = t.category || 'その他'; c.set(k, (c.get(k) || 0) + 1); });
    const order = CATS.concat(['その他']);
    return [...c.entries()].sort((a, b) => (order.indexOf(a[0]) + 1 || 99) - (order.indexOf(b[0]) + 1 || 99));
  }
  const bodyHtml = s => esc(s).replace(/https?:\/\/[^\s<>"']+/g, u => '<a href="' + u + '" target="_blank" rel="noopener">' + u + '</a>').replace(/\n/g, '<br>');
  function noteHtml() {
    if (ST.state === 'login') return '<p class="gl-note">ログインすると、チームで足した用語も見られ、用語を足せます（いまはアプリの標準の用語だけ）。</p>';
    if (ST.state === 'missing') return '<p class="gl-note">チームで用語を足すには、サーバー側の準備（docs/sql/glossary.sql の実行）が必要です。いまは標準の用語だけです。</p>';
    if (ST.state === 'error') return '<p class="gl-note is-err">チームの用語を読み込めませんでした。［↻］でもう一度読み込めます。</p>';
    if (window._myRole === 'viewer') return '<p class="gl-note">閲覧のみの権限のため、用語の追加・編集はできません。</p>';
    return '';
  }
  function formHtml(t) {
    const d = ST.edit && ST.edit.draft, v = d || t || {};
    return '<form class="gl-form" data-gl-form="1">' +
      '<h3>' + (t ? (t.src === 'builtin' ? '標準の用語を直す（チームの説明として保存）' : '用語を直す') : '＋ 用語を追加') + '</h3>' +
      '<label><span>用語 <i>必須</i></span><input name="term" maxlength="60" required value="' + esc(v.term || '') + '"' + (t ? ' readonly' : '') + ' placeholder="例）TEU"></label>' +
      '<input type="hidden" name="ai" value="' + esc(v.ai || '') + '">' +
      (canAi() ? '<div class="gl-ai-row"><button type="button" class="gl-btn gl-ai-btn" data-gl-act2="ai">🤖 AI に下書きを作らせる</button><span>ひと言・くわしい説明を AI が書きます（保存の前に確かめて直す）</span></div>' : '') +
      '<label><span>読み・正式名</span><input name="reading" maxlength="80" value="' + esc(v.reading || '') + '" placeholder="例）Twenty-foot Equivalent Unit"></label>' +
      '<label><span>別の書き方（記事の中で見つける言葉・「、」で区切る）</span><input name="aliases" value="' + esc((v.aliases || []).join('、')) + '" placeholder="例）20フィート換算"></label>' +
      '<label><span>分類</span><input name="category" maxlength="30" list="glCatList" value="' + esc(v.category || '') + '"><datalist id="glCatList">' + CATS.map(c => '<option value="' + esc(c) + '">').join('') + '</datalist></label>' +
      '<label><span>ひと言の説明 <i>必須</i>（記事の中の吹き出しに出る・200 字まで）</span><textarea name="short" maxlength="200" rows="2" required>' + esc(v.short || '') + '</textarea></label>' +
      '<label><span>くわしい説明（任意）</span><textarea name="body" maxlength="3000" rows="4">' + esc(v.body || '') + '</textarea></label>' +
      '<label class="gl-chk"><input type="checkbox" name="no_link"' + (v.noLink || v.no_link ? ' checked' : '') + '> 記事の中ではリンクにしない</label>' +
      (ST.msg ? '<p class="gl-note is-err">' + esc(ST.msg) + '</p>' : '') +
      '<div class="gl-form-f"><button type="button" class="gl-btn" data-gl-act2="cancel">やめる</button><button type="submit" class="gl-btn is-pri"' + (ST.saving ? ' disabled' : '') + '>' + (ST.saving ? '保存しています…' : '保存する') + '</button></div></form>';
  }
  function cardHtml(t) {
    const open = ST.open === t.key, w = canWrite();
    const src = t.src === 'builtin' ? '<span class="gl-src">標準</span>' : t.over ? '<span class="gl-src is-team">チームで直した</span>' : '<span class="gl-src is-team">チーム</span>';
    return '<li class="gl-card' + (open ? ' is-open' : '') + '" data-k="' + esc(t.key) + '">' +
      '<button type="button" class="gl-card-h" data-gl-act2="toggle" aria-expanded="' + open + '"><b>' + esc(t.term) + '</b>' + (t.reading ? '<span class="gl-read">' + esc(t.reading) + '</span>' : '') + '<span class="gl-short">' + esc(t.short) + '</span>' + fcBadge(t) + '</button>' +
      (open ? '<div class="gl-card-b">' +
        '<p class="gl-short-full">' + esc(t.short) + '</p>' +
        (t.body ? '<p class="gl-body">' + bodyHtml(t.body) + '</p>' : '') +
        '<div class="gl-meta">' + (t.category ? '<span class="gl-cat">' + esc(t.category) + '</span>' : '') + src +
          (t.aliases && t.aliases.length ? '<span>別の書き方：' + esc(t.aliases.join('、')) + '</span>' : '') +
          (t.noLink ? '<span>記事の中ではリンクにしない</span>' : '') +
          (t.src === 'team' && t.updatedBy ? '<span>最後に直した人：' + esc(nameOf(t.updatedBy)) + '</span>' : '') + '</div>' +
        checkHtml(t) +
        (w ? '<div class="gl-acts"><button type="button" class="gl-btn" data-gl-act2="edit">✎ 直す</button>' +
          (t.src === 'team' && (t.createdBy === me() || window._myRole === 'admin') ? '<button type="button" class="gl-btn is-danger" data-gl-act2="del">' + (t.over ? '標準の説明に戻す' : '削除') + '</button>' : '') + '</div>' : '') +
        (ST.edit && ST.edit.key === t.key ? formHtml(t) : '') +
      '</div>' : '') + '</li>';
  }
  function render() {
    const root = $('glRoot'); if (!root) return;
    const ae = document.activeElement, keepQ = ae && ae.matches && ae.matches('[data-gl-q]') ? ae.selectionStart : null;
    const list = filtered(), cats = catsInUse();
    root.innerHTML = '<div class="gl-head"><h2>📖 用語集</h2>' +
        '<details class="gl-help"><summary aria-label="この画面について">?</summary><p>業界の言葉と、この画面で使う言葉の説明です。業界ニュースの記事の中で、ここにある言葉は点線の下線つきになり、押すと説明が出ます。チームで用語を足したり、説明を直したりできます。</p></details>' +
        '<button type="button" class="gl-btn gl-reload" data-gl-act2="reload" title="読み込み直す" aria-label="読み込み直す">↻</button>' +
        (canWrite() ? '<button type="button" class="gl-btn is-pri" data-gl-act2="new">＋ 用語を追加</button>' : '') + '</div>' +
      noteHtml() +
      (ST.edit && ST.edit.key === '' ? formHtml(null) : '') +
      '<div class="gl-tools"><input type="search" class="gl-q" data-gl-q="1" value="' + esc(ST.q) + '" placeholder="🔍 用語・読み・説明で探す" aria-label="用語を探す"></div>' +
      '<div class="gl-chips" role="group" aria-label="分類"><button type="button" class="gl-chip' + (!ST.cat ? ' is-on' : '') + '" data-gl-cat="">すべて ' + ALL.length + '</button>' +
        (ALL.some(t => t.ai) ? '<button type="button" class="gl-chip gl-chip-ai' + (ST.cat === '__ai' ? ' is-on' : '') + '" data-gl-cat="__ai">🤖 AI 支援 ' + ALL.filter(t => t.ai).length + (ST.noChecks ? '' : '（確認待ち ' + ALL.filter(t => t.ai && !checksOf(t).fresh.length).length + '）') + '</button>' : '') +
        cats.map(([c, n]) => '<button type="button" class="gl-chip' + (ST.cat === c ? ' is-on' : '') + '" data-gl-cat="' + esc(c) + '">' + esc(c) + ' ' + n + '</button>').join('') + '</div>' +
      '<p class="gl-count">' + list.length + ' 件' + (ST.q || ST.cat ? ' ・ <button type="button" class="gl-link" data-gl-act2="clear">条件をクリア</button>' : '') + '</p>' +
      (list.length ? '<ul class="gl-list">' + list.map(cardHtml).join('') + '</ul>'
        : '<div class="gl-empty"><p>「' + esc(ST.q) + '」は見つかりませんでした。</p>' + (canWrite() ? '<button type="button" class="gl-btn is-pri" data-gl-act2="newq">＋ 「' + esc(ST.q) + '」を用語集に追加</button>' : '') + '</div>');
    const nf = ST.edit && ST.edit.key === '' && root.querySelector('.gl-form[data-gl-form]');
    if (nf) { if (ST.edit.dupOk) nf.dataset.dupOk = ST.edit.dupOk; checkDupLive(nf); }
    if (keepQ != null) { const q = root.querySelector('[data-gl-q]'); if (q) { q.focus(); try { q.setSelectionRange(keepQ, keepQ); } catch (e) { } } }
  }

  // 1 件を表へ書く（用語集の画面の入力欄・記事の中から登録する小さな窓の両方で使う）。成功で true
  async function saveRow(row, opts) {
    opts = opts || {};
    const k = keyOf(row.term), cur = BYKEY.get(k);
    if (opts.isNew && cur) throw new Error('「' + cur.term + '」はもう用語集にあります');
    const c = client(); if (!c) throw new Error('ログインしてください');
    const r = cur && cur.src === 'team' && cur.id ? await c.from('glossary_terms').update(row).eq('id', cur.id).select('id') : await c.from('glossary_terms').insert(row).select('id');
    if (r.error || !(r.data || []).length) throw r.error || new Error('保存できませんでした');
    await load(true);
    return k;
  }
  const errText = e => /duplicate/i.test(String(e && e.message)) ? '同じ名前の用語がもうあります' : String((e && e.message) || e).slice(0, 100);
  async function save(form) {
    const f = new FormData(form), term = String(f.get('term') || '').trim(), short = String(f.get('short') || '').trim();
    if (!term || !short) { ST.msg = '用語とひと言の説明を入れてください'; render(); return; }
    const row = { term, reading: String(f.get('reading') || '').trim(), aliases: String(f.get('aliases') || '').split(/[、,，\n]/).map(s => s.trim()).filter(Boolean).slice(0, 20), category: String(f.get('category') || '').trim(), short, body: String(f.get('body') || '').trim(), no_link: !!f.get('no_link') };
    const aiV = String(f.get('ai') || '');
    Object.assign(row, aiFields(aiV));
    if (ST.edit) ST.edit.draft = { term, reading: row.reading, aliases: row.aliases, category: row.category, short, body: row.body, no_link: row.no_link, ai: aiV };
    if (ST.edit && ST.edit.key === '' && blockDup(form)) return;
    const cur = BYKEY.get(keyOf(term));
    if (ST.edit && ST.edit.key === '' && cur) { ST.msg = '「' + cur.term + '」はもう用語集にあります（直すときはその用語の［✎ 直す］から）'; render(); return; }
    ST.saving = true; ST.msg = ''; render();
    try {
      const k = await saveRow(row);
      ST.edit = null; ST.open = k; ST.q = ''; ST.cat = '';
      if (typeof window.quoteShowToast === 'function') window.quoteShowToast('用語集に保存しました', 'success');
    } catch (e) {
      ST.msg = /duplicate/i.test(String(e && e.message)) ? '同じ名前の用語がもうあります' : '保存できませんでした（' + String((e && e.message) || e).slice(0, 80) + '）';
    } finally { ST.saving = false; render(); }
  }
  async function del(t) {
    const go = typeof window.uiConfirm === 'function'
      ? await window.uiConfirm({ title: t.over ? '標準の説明に戻しますか？' : '「' + t.term + '」を削除しますか？', lines: [t.over ? 'チームで直した説明を消して、アプリの標準の説明に戻します。' : 'チームの用語集から消えます。'], okLabel: t.over ? '標準に戻す' : '削除する', danger: true })
      : window.confirm('削除しますか？');
    if (!go) return;
    const c = client(); if (!c) return;
    const r = await c.from('glossary_terms').delete().eq('id', t.id).select('id');
    if (r.error || !(r.data || []).length) { if (typeof window.quoteShowToast === 'function') window.quoteShowToast('削除できませんでした（作った人と管理者だけ消せます）', 'error'); return; }
    await load(true); render();
  }

  function wire() {
    const root = $('glRoot'); if (!root || root.__wired) return; root.__wired = true;
    root.addEventListener('click', e => {
      const ch = e.target.closest('[data-gl-cat]');
      if (ch) { ST.cat = ch.dataset.glCat; ST.open = ''; render(); return; }
      const b = e.target.closest('[data-gl-act2]'); if (!b) return;
      const a = b.dataset.glAct2, card = b.closest('.gl-card'), k = card && card.dataset.k, t = k && BYKEY.get(k);
      if (a === 'toggle') { ST.open = ST.open === k ? '' : k; if (ST.edit && ST.edit.key !== '') ST.edit = null; render(); }
      else if (a === 'new' || a === 'newq') { ST.edit = { key: '' }; ST.ngOpen = ''; ST.msg = ''; render(); const f = root.querySelector('.gl-form input[name="term"]'); if (f) { if (a === 'newq') f.value = ST.q; f.focus(); } }
      else if (a === 'edit' && t) { ST.edit = { key: k }; ST.msg = ''; render(); const f = root.querySelector('.gl-card[data-k="' + CSS.escape(k) + '"] textarea[name="short"]'); if (f) f.focus(); }
      else if (a === 'cancel') { ST.edit = null; ST.msg = ''; render(); }
      else if (a === 'del' && t) del(t);
      else if (a === 'clear') { ST.q = ''; ST.cat = ''; render(); }
      else if (a === 'reload') { load(true).then(render); }
      else if (a === 'ai') { const f = b.closest('form'); if (f) aiFill(f, b); }
      else if (a === 'fc' && t) {
        const v = b.dataset.v, c = checksOf(t);
        if (c.mineFresh && c.mine.verdict === v) setCheck(t, null);
        else if (v === 'ok') setCheck(t, 'ok', '');
        else { ST.ngOpen = k; render(); const n = root.querySelector('.gl-fc-form textarea'); if (n) n.focus(); }
      }
      else if (a === 'fccancel') { ST.ngOpen = ''; render(); }
    });
    root.addEventListener('submit', e => {
      if (e.target.matches('[data-gl-form]')) { e.preventDefault(); save(e.target); }
      else if (e.target.matches('[data-gl-fcform]')) { e.preventDefault(); const card = e.target.closest('.gl-card'), t = card && BYKEY.get(card.dataset.k); if (t) setCheck(t, 'ng', String(new FormData(e.target).get('note') || '').trim()); }
    });
    root.addEventListener('compositionstart', e => { if (e.target.matches('[data-gl-q]')) e.target.__composing = true; });
    root.addEventListener('compositionend', e => { if (e.target.matches('[data-gl-q]')) { e.target.__composing = false; ST.q = e.target.value; render(); } });
    root.addEventListener('input', e => { if (e.target.matches('[data-gl-q]') && !e.target.__composing) { ST.q = e.target.value; ST.open = ''; render(); } });
  }
  window.initGlossaryTab = function () { wire(); render(); load(false).then(render); };


  // ---------- 見つけた言葉を用語集へ（記事・チームの質問の文字を選ぶと出るボタン） ----------
  //   選んだ文字（2〜40 字・1 行）が用語集にある → 「説明を見る」／ない → 書ける人は「用語集に登録」、
  //   書けない人（未ログイン・閲覧のみ・準備がまだ）は「追加をお願いする」（💡 アイデアの下書き）。
  const PICK_AREAS = '#inModal .in-drawer-body, #inRoot .in-msg, #inRoot .in-tqopen, #glRoot .gl-body, #glRoot .gl-short-full';
  const trimPick = s => String(s || '').replace(/\s+/g, ' ').trim().replace(/^[「『（(【\[〈《"'“‘・\s]+|[」』）)】\]〉》"'”’、。，．,.:：；;!?！？\s]+$/g, '');
  function findKey(txt) {
    const k = keyOf(txt); if (BYKEY.has(k)) return k;
    const M = matcher(); return M.words.get(String(txt).toLowerCase()) || '';
  }
  function hidePick() { const p = $('glPick'); if (p) p.remove(); }
  function pickTarget() {
    const s = window.getSelection && window.getSelection();
    if (!s || s.isCollapsed || !s.rangeCount) return null;
    const raw = String(s.toString());
    if (/[\r\n]/.test(raw.trim())) return null;
    const txt = trimPick(raw), n = [...txt].length;
    if (n < 2 || n > 40) return null;
    const rg = s.getRangeAt(0), node = rg.commonAncestorContainer, el = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!el || !el.closest(PICK_AREAS) || el.closest('input, textarea, select, [contenteditable="true"], button')) return null;
    const rect = rg.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) return null;
    const blk = el.closest('li, p, .in-bubble, .in-sales, .gl-body') || el;
    return { txt, rect, ctx: String(blk.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 600) };
  }
  function showPick(t) {
    hidePick();
    const key = findKey(t.txt), p = document.createElement('div');
    p.id = 'glPick'; p.className = 'gl-pick'; p.setAttribute('role', 'toolbar'); p.setAttribute('aria-label', '選んだ言葉');
    p.dataset.txt = t.txt; p.dataset.key = key; p.dataset.ctx = t.ctx || '';
    const lbl = '「' + ([...t.txt].length > 14 ? [...t.txt].slice(0, 14).join('') + '…' : t.txt) + '」';
    p.innerHTML = key ? '<button type="button" data-gl-pick="see">📖 ' + esc(lbl) + 'の説明を見る</button>'
      : canWrite() ? '<button type="button" data-gl-pick="add">📖 ' + esc(lbl) + 'を用語集に登録</button>'
      : '<button type="button" data-gl-pick="ask">💡 ' + esc(lbl) + 'の追加をお願いする</button>';
    const r = t.rect;
    p.__rect = r;
    // スマホ・タブレット：選んだ文字のすぐ上下には OS のメニュー（コピーなど）と選択のつまみが出て重なるため、
    // 画面の下に固定の帯として出す（2026-12）
    if (dockMode()) { p.classList.add('is-dock'); document.body.appendChild(p); return; }
    document.body.appendChild(p);
    const w = p.offsetWidth, h = p.offsetHeight;
    let x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8), y = r.top - h - 8;
    if (y < 8) y = Math.min(window.innerHeight - h - 8, r.bottom + 8);
    p.style.left = x + 'px'; p.style.top = y + 'px';
  }
  function dockMode() {
    try { if (window.matchMedia('(pointer: coarse)').matches) return true; } catch (e) { }
    return window.innerWidth <= 600;
  }
  let pickTm = 0, pickTouchAt = 0;
  function pickCheck() {
    const t = pickTarget(); if (t) { showPick(t); return; }
    if (Date.now() - pickTouchAt < 800) return;   // 帯を押している最中（選択が外れても消さない）
    if (!document.activeElement || !document.activeElement.closest || !document.activeElement.closest('#glPick')) hidePick();
  }
  document.addEventListener('pointerdown', e => { if (e.target.closest && e.target.closest('#glPick')) pickTouchAt = Date.now(); }, true);
  document.addEventListener('touchstart', e => { if (e.target.closest && e.target.closest('#glPick')) pickTouchAt = Date.now(); }, { capture: true, passive: true });
  document.addEventListener('selectionchange', () => { clearTimeout(pickTm); pickTm = setTimeout(pickCheck, 250); });
  document.addEventListener('mousedown', e => { if (e.target.closest && e.target.closest('#glPick')) e.preventDefault(); }, true);   // 押しても選択を外さない
  window.addEventListener('scroll', e => { const p = $('glPick'); if (p && !p.classList.contains('is-dock') && !(e.target && e.target.closest && e.target.closest('#glPick'))) hidePick(); }, true);
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && $('glPick') && !$('glAdd')) { hidePick(); } }, true);
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-gl-pick]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const p = $('glPick'), txt = p ? p.dataset.txt : '', key = p ? p.dataset.key : '', ctx = p ? p.dataset.ctx : '', rect = p && p.__rect;
    hidePick();
    try { window.getSelection().removeAllRanges(); } catch (x) { }
    if (b.dataset.glPick === 'see' && key) showPop(null, key, rect);
    else if (b.dataset.glPick === 'add') openAdd(txt, ctx);
    else askAdd(txt);
  }, true);

  // 書けない人：💡 アイデアとして「用語の追加：○○」を下書き（送るのは本人）
  function askAdd(word) {
    if (typeof window.fbOpenIdea !== 'function') { if (typeof window.quoteShowToast === 'function') window.quoteShowToast('用語の追加は、管理者に伝えてください', 'info'); return; }
    window.fbOpenIdea();
    setTimeout(() => {
      const t = document.getElementById('fbTitle'); if (t && !t.value) { t.value = '用語の追加：' + word; t.dispatchEvent(new Event('input', { bubbles: true })); }
      const w = document.getElementById('fbIdeaWhy'); if (w && !w.value) { w.value = '記事を読んでいて「' + word + '」の意味が分からなかった'; w.dispatchEvent(new Event('input', { bubbles: true })); }
    }, 90);
  }

  // ---------- 🔁 表記ゆれ・同じ意味の用語の確認（登録の前） ----------
  //   ①規則：名前・別の書き方・読み・正式名が、記号・空白・大小・全角半角・ひらがな／カタカナの違いを除いて同じ
  //   ②AI：下書きを作るとき、いまある用語の名前と別の書き方だけを渡し、同じ意味の用語を 1 つ答えてもらう
  //   見つけたら［『X』の別の書き方に足す］（新しい用語は作らない）か［別の用語として登録する］を選ぶ。自動ではまとめない。
  const loose = v => norm(v).replace(/[\-‐－―ー_/／.．・･()（）［］[\]'’"“”,，、:：&＆]/g, '');
  function ruleSame(term) {
    const k = loose(term), kk = keyOf(term); if (!k) return null;
    for (const t of ALL) {
      if (keyOf(t.term) === kk) return { t, exact: true };
      if (loose(t.term) === k) return { t, why: '書き方の違い（記号・空白・大文字小文字など）で同じ言葉です' };
      const al = (t.aliases || []).find(w => loose(w) === k);
      if (al) return { t, why: '「' + al + '」は、もう『' + t.term + '』の別の書き方として登録されています', already: true };
      if (t.reading && [...String(t.reading)].length >= 2 && loose(t.reading) === k) return { t, why: '『' + t.term + '』の読み・正式名と同じです' };
    }
    return null;
  }
  const knownList = () => ALL.slice(0, 600).map(t => ({ t: t.term, a: (t.aliases || []).slice(0, 5) }));
  function dupBox(form) {
    let b = form.querySelector('.gl-dup');
    if (!b) {
      b = document.createElement('div'); b.className = 'gl-dup'; b.setAttribute('role', 'alert');
      const lab = form.querySelector('[name="term"]'); const at = lab && lab.closest('label');
      (at ? at.parentNode : form).insertBefore(b, at ? at.nextSibling : form.firstChild);
    }
    return b;
  }
  function clearDup(form) { const b = form.querySelector('.gl-dup'); if (b) b.remove(); delete form.dataset.dupKey; }
  // hit = { t（いまある用語）, why, exact, already, src: 'rule'|'ai' }
  function showDup(form, hit) {
    if (!hit || !hit.t) { clearDup(form); return; }
    const t = hit.t, term = String((form.querySelector('[name="term"]') || {}).value || '').trim();
    if (!hit.exact && form.dataset.dupOk === keyOf(term) + '|' + t.key) { clearDup(form); return; }
    const b = dupBox(form);
    form.dataset.dupKey = t.key;
    b.innerHTML = hit.exact
      ? '<p><b>⚠ 『' + esc(t.term) + '』はもう用語集にあります。</b>直すときは用語集のその用語の［✎ 直す］から。</p><div class="gl-dup-f"><button type="button" class="gl-btn" data-gl-dup="open">📖 『' + esc(t.term) + '』を見る</button></div>'
      : '<p><b>⚠ 『' + esc(t.term) + '』と同じ意味のようです' + (hit.src === 'ai' ? '（🤖 AI の判断）' : '') + '</b>' + (hit.why ? '<span>' + esc(hit.why) + '</span>' : '') +
        '<span>同じ意味なら新しい用語は作らず、『' + esc(t.term) + '』の「別の書き方」に足すと、記事の中のこの言葉も同じ説明につながります。</span></p>' +
        '<div class="gl-dup-f">' + (hit.already ? '<button type="button" class="gl-btn" data-gl-dup="open">📖 『' + esc(t.term) + '』を見る</button>'
          : '<button type="button" class="gl-btn is-pri" data-gl-dup="alias">『' + esc(t.term) + '』の別の書き方に足す</button>') +
        '<button type="button" class="gl-btn" data-gl-dup="sep">別の用語として登録する</button></div>';
  }
  // 『t』の別の書き方に word を足す（標準の用語は、チームの説明として写してから足す）
  async function addAliasTo(t, word) {
    word = String(word || '').trim(); if (!t || !word) return false;
    const c = client(); if (!c || !canWrite()) throw new Error('ログインしてください');
    const list = [...new Set((t.aliases || []).concat([word]).map(v => String(v).trim()).filter(Boolean))].slice(0, 20);
    let r;
    if (t.src === 'team' && t.id) r = await c.from('glossary_terms').update({ aliases: list }).eq('id', t.id).select('id');
    else r = await c.from('glossary_terms').insert({ term: t.term, reading: t.reading || '', aliases: list, category: t.category || '', short: t.short || '', body: t.body || '', no_link: !!t.noLink }).select('id');
    if (r.error || !(r.data || []).length) throw r.error || new Error('保存できませんでした');
    await load(true);
    return true;
  }
  function checkDupLive(form) {
    if (!form || form.querySelector('[name="term"][readonly]')) return;
    const term = String((form.querySelector('[name="term"]') || {}).value || '').trim();
    const hit = term ? ruleSame(term) : null;
    if (hit) showDup(form, Object.assign({ src: 'rule' }, hit));
    else if (form.dataset.dupSrc !== 'ai' || form.dataset.dupTerm !== keyOf(term)) { clearDup(form); delete form.dataset.dupSrc; }
  }
  // 保存の前の最後の確認。止めたら true
  function blockDup(form) {
    const term = String((form.querySelector('[name="term"]') || {}).value || '').trim();
    const hit = ruleSame(term);
    if (hit && (hit.exact || form.dataset.dupOk !== keyOf(term) + '|' + hit.t.key)) { showDup(form, Object.assign({ src: 'rule' }, hit)); const b = form.querySelector('.gl-dup'); if (b && b.scrollIntoView) b.scrollIntoView({ block: 'nearest' }); return true; }
    if (form.dataset.dupKey && form.dataset.dupSrc === 'ai' && form.dataset.dupOk !== keyOf(term) + '|' + form.dataset.dupKey) { const b = form.querySelector('.gl-dup'); if (b && b.scrollIntoView) b.scrollIntoView({ block: 'nearest' }); return true; }
    return false;
  }
  document.addEventListener('input', e => {
    const f = e.target.closest && e.target.matches('[name="term"]') && e.target.closest('[data-gl-addform], [data-gl-form]');
    if (f) { delete f.dataset.dupOk; checkDupLive(f); }
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest && e.target.closest('[data-gl-dup]'); if (!b) return;
    const form = b.closest('form'); if (!form) return;
    e.preventDefault(); e.stopPropagation();
    const t = BYKEY.get(form.dataset.dupKey || ''), term = String((form.querySelector('[name="term"]') || {}).value || '').trim();
    const a = b.dataset.glDup;
    if (a === 'sep') { form.dataset.dupOk = keyOf(term) + '|' + (t ? t.key : ''); if (ST.edit && form.matches('[data-gl-form]')) ST.edit.dupOk = form.dataset.dupOk; clearDup(form); const s = form.querySelector('[name="short"]'); if (s) s.focus(); return; }
    if (a === 'open' && t) { const m = $('glAdd'); if (m) closeAdd(); if (form.matches('[data-gl-form]')) { ST.edit = null; ST.q = ''; ST.cat = ''; render(); } openTerm(t.key); return; }
    if (a === 'alias' && t) {
      b.disabled = true; b.textContent = '足しています…';
      try {
        await addAliasTo(t, term);
        if (typeof window.quoteShowToast === 'function') window.quoteShowToast('「' + term + '」を『' + t.term + '』の別の書き方に足しました', 'success');
        if (form.matches('[data-gl-addform]')) { const m = $('glAdd'); closeAdd(m && m.__back); }
        else { ST.edit = null; ST.open = t.key; ST.q = ''; ST.cat = ''; }
        if ($('glRoot') && document.querySelector('#tab-glossary.active')) render();
      } catch (x) {
        b.disabled = false; b.textContent = '『' + t.term + '』の別の書き方に足す';
        const p = form.querySelector('.gl-dup'); if (p) p.insertAdjacentHTML('beforeend', '<p class="gl-dup-err">足せませんでした（' + esc(errText(x)) + '）</p>');
      }
    }
  }, true);

  // 書ける人：その場で登録する小さな窓（用語・読み・ひと言・分類だけ。くわしくは用語集で）
  function closeAdd(back) { const m = $('glAdd'); if (!m) return; m.remove(); window.removeEventListener('keydown', addKey, true); if (back && back.focus) try { back.focus({ preventScroll: true }); } catch (e) { } }
  function addKey(e) { if (e.key === 'Escape' && $('glAdd')) { e.stopPropagation(); e.preventDefault(); closeAdd(); } }
  function openAdd(word, ctx) {
    word = trimPick(word || '');
    if (!canWrite()) { askAdd(word); return; }
    closeAdd(); closePop();
    const back = document.activeElement;
    const m = document.createElement('div');
    m.id = 'glAdd'; m.className = 'gl-add-bg';
    m.innerHTML = '<form class="gl-add" role="dialog" aria-modal="true" aria-labelledby="glAddTtl" data-gl-addform="1" novalidate>' +
      '<div class="gl-add-h"><b id="glAddTtl">📖 用語集に登録</b><button type="button" class="gl-pop-x" data-gl-add="close" aria-label="閉じる">✕</button></div>' +
      '<p class="gl-add-d">チームの用語集に入ります。保存すると、記事の中のこの言葉が押せるようになります。</p>' +
      '<label><span>用語 <i>必須</i></span><input name="term" maxlength="60" required value="' + esc(word) + '"></label>' +
      '<input type="hidden" name="ai" value="">' +
      (canAi() ? '<div class="gl-ai-row"><button type="button" class="gl-btn gl-ai-btn" data-gl-add="ai">🤖 AI に下書きを作らせる</button></div>' : '') +
      '<label><span>読み・正式名</span><input name="reading" maxlength="80" placeholder="例）Twenty-foot Equivalent Unit"></label>' +
      '<label><span>ひと言の説明 <i>必須</i>（200 字まで）</span><textarea name="short" maxlength="200" rows="3" required placeholder="例）20 フィートのコンテナ 1 本を 1 とした数え方。"></textarea></label>' +
      '<label><span>くわしい説明（任意）</span><textarea name="body" maxlength="3000" rows="3"></textarea></label>' +
      '<label><span>分類</span><input name="category" maxlength="30" list="glAddCats"><datalist id="glAddCats">' + CATS.map(c => '<option value="' + esc(c) + '">').join('') + '</datalist></label>' +
      '<p class="gl-add-msg" role="alert" hidden></p>' +
      '<div class="gl-add-f"><button type="button" class="gl-link" data-gl-add="more">くわしく書く（用語集で開く）›</button><span></span>' +
      '<button type="button" class="gl-btn" data-gl-add="close">やめる</button><button type="submit" class="gl-btn is-pri">登録する</button></div></form>';
    document.body.appendChild(m);
    m.__back = back;
    m.querySelector('form').dataset.ctx = String(ctx || '').replace(/\s+/g, ' ').trim().slice(0, 600);
    window.addEventListener('keydown', addKey, true);
    const f = m.querySelector(word ? '[name="short"]' : '[name="term"]'); if (f) f.focus();
    checkDupLive(m.querySelector('form'));
  }
  function addMsg(t) { const el = document.querySelector('#glAdd .gl-add-msg'); if (el) { el.textContent = t; el.hidden = !t; } }
  document.addEventListener('click', e => {
    const m = $('glAdd'); if (!m) return;
    if (e.target === m) { closeAdd(m.__back); return; }
    const a = e.target.closest('[data-gl-add]'); if (!a || !m.contains(a)) return;
    e.preventDefault();
    if (a.dataset.glAdd === 'close') closeAdd(m.__back);
    else if (a.dataset.glAdd === 'ai') aiFill(m.querySelector('form'), a);
    else if (a.dataset.glAdd === 'more') {
      const fd = new FormData(m.querySelector('form')), term = String(fd.get('term') || '').trim();
      closeAdd();
      const btn = document.querySelector('.cat-btn[aria-controls="tab-glossary"]');
      ST.q = ''; ST.cat = ''; ST.open = ''; ST.msg = ''; ST.edit = { key: '', draft: { term, reading: String(fd.get('reading') || ''), category: String(fd.get('category') || ''), short: String(fd.get('short') || ''), body: String(fd.get('body') || ''), ai: String(fd.get('ai') || '') } };
      if (typeof window.switchCategory === 'function') window.switchCategory('glossary', btn); else render();
      setTimeout(() => {
        const r = $('glRoot'); if (!r) return; render();
        const s = r.querySelector('.gl-form [name="body"]'); if (s) s.focus();
      }, 40);
    }
  });
  document.addEventListener('submit', async e => {
    const form = e.target; if (!form.matches || !form.matches('[data-gl-addform]')) return;
    e.preventDefault();
    const fd = new FormData(form), term = String(fd.get('term') || '').trim(), short = String(fd.get('short') || '').trim();
    if (!term || !short) { addMsg('用語とひと言の説明を入れてください'); return; }
    if (blockDup(form)) return;
    const sub = form.querySelector('[type="submit"]'); sub.disabled = true; sub.textContent = '登録しています…'; addMsg('');
    try {
      await saveRow(Object.assign({ term, reading: String(fd.get('reading') || '').trim(), aliases: [], category: String(fd.get('category') || '').trim(), short, body: String(fd.get('body') || '').trim(), no_link: false }, aiFields(String(fd.get('ai') || ''))), { isNew: true });
      const m = $('glAdd'); closeAdd(m && m.__back);
      if (typeof window.quoteShowToast === 'function') window.quoteShowToast('「' + term + '」を用語集に登録しました', 'success');
      if ($('glRoot') && document.querySelector('#tab-glossary.active')) render();
    } catch (x) {
      addMsg('登録できませんでした（' + errText(x) + '）');
      sub.disabled = false; sub.textContent = '登録する';
    }
  });

  window.Glossary = {
    load, linkify, openTerm,
    terms: () => ALL.slice(),
    get: k => BYKEY.get(keyOf(k)) || null,
    onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    state: () => ST.state,
    closePop,
    openAdd, askAdd, canWrite, checksOf: k => checksOf(BYKEY.get(keyOf(k))),
  };
})();
