// ========== ☁️ チーム共有（Supabase クラウド連携） ==========
//
// 見積プリセットを複数ユーザー間で共有するためのモジュール。
//   - 認証：Google ログイン（Supabase Auth / OAuth）
//   - 保護：RLS（allowed_emails に登録されたメンバーのみ読み書き可）
//   - 保存先：quote_presets テーブル（{ id, name, data(jsonb), owner_email, updated_at }）
//
// 旧「ブラウザ保存」（localStorage 'quotePresets_v1'）は廃止。残っている分はダッシュボードの案内から移せる（cloudMigrateLocalPresets）。
// クラウド側はプリセット管理モーダル内の「☁️ チーム共有」セクションで操作する。
//
// 依存（全てグローバル関数）：
//   supabase.createClient        … supabase-js（<head> で defer ロード）
//   gatherAllData / _applyQuoteData / calcLiveUpdate / setCurrentQuoteName
//   closePresetMgr / quoteShowToast / escHtml

  let _sbClient   = null;   // Supabase クライアント（遅延生成）
  let _cloudUser  = null;   // ログイン中ユーザー（null = 未ログイン）
  let _authReady  = false;  // ログインの確認が終わったか（終わるまでダッシュボードは「案内」も「一覧」も出さない＝ログイン済みの人に案内が一瞬映らないように）
  let _cloudInited = false;

  // 案件ステータス定義（順序＝表示順、key は DB 保存値）
  const CLOUD_STATUSES = ['下書き中', '提出済み', '改定中', '情報待ち', 'ヨコヨコ提示', '受注', '失注', '辞退', '保留'];
  const CLOUD_STATUS_DEFAULT = '下書き中';
  // ダッシュボード上部の集計タイルでは「下書き中」「改定中」「情報待ち」を1枚に統合して
  // 表示する（いずれも客先へまだ提示できていない＝作業中の案件のため）。案件ごとの
  // ステータス選択肢（STATUS_CHOICES）や詳細検索チップ（_renderStatusChips）は従来通り区別する。
  const DRAFT_GROUP_STATUSES = ['下書き中', '改定中', '情報待ち'];
  const DRAFT_GROUP_FILTER = '__draft_revising__';
  // 「完了」＝受注のうち進行（業務）が最後まで済んだ案件（保存上は受注のまま・判定は ops-progress.js の opsCaseComplete）
  const DONE_FILTER = '__done__';

  // 「保留」のまま何日更新されなかったら下書きに自動的に戻すか（放置防止のリマインド）
  const HOLD_STALE_DAYS = 14;

  // 一覧キャッシュ＋絞り込み状態（フェーズ1：クライアント側フィルタ）
  let _cloudRows = [];          // 取得した全件
  let _cloudSearch = '';        // 検索語（名前・顧客・担当）
  let _cloudStatusFilter = '';  // '' = すべて
  // 詳細検索フィルター
  let _cloudFilterMode    = '';
  let _cloudFilterInco    = '';
  let _cloudFilterPol     = '';
  let _cloudFilterPod     = '';
  let _cloudFilterCarrier = '';
  let _cloudFilterCustomer = '';  // お客様別ランキングからの絞り込み（正規化キー）
  let _cloudFilterTags    = [];   // タグ絞り込み（複数選択・空＝すべて）
  let _cloudTagMode       = 'and'; // 複数タグの組み合わせ：'and'＝すべて含む／'or'＝どれか含む
  const _RECENT_TAGS_KEY  = 'qpdRecentTags_v1';   // 「最近使ったタグ」（このブラウザに保存）
  function _recentTags() { try { const a = JSON.parse(localStorage.getItem(_RECENT_TAGS_KEY) || '[]'); return Array.isArray(a) ? a.filter(x => typeof x === 'string') : []; } catch (e) { return []; } }
  function _pushRecentTag(t) { try { const a = [t].concat(_recentTags().filter(x => x !== t)).slice(0, 10); localStorage.setItem(_RECENT_TAGS_KEY, JSON.stringify(a)); } catch (e) { /* 保存できなくても動く */ } }
  function _tagMatch(r) {
    const have = Array.isArray(r.tags) ? r.tags : [];
    return _cloudTagMode === 'or' ? _cloudFilterTags.some(t => have.includes(t)) : _cloudFilterTags.every(t => have.includes(t));
  }
  let _cloudFollowFilter  = false; // 🔔 料金更新フォロー（要フォロー）だけに絞り込む
  let _cloudFilterFollower = '';   // 🙋 フォロー担当での絞り込み（メール／'__none'＝未フォロー）
  let _cloudFilterPrio = '';       // ⭐ 自分の優先度での絞り込み（'1'＝高／'2'＝中／'3'＝低／'0'＝なし・空＝絞らない）js/quote/case-priority.js
  let _cloudFilterPerson = '';     // 👤 担当者（作成・更新した人＝関わった全員）での絞り込み（メール・小文字）
  // 案件の範囲：全体／組織／チーム／自分（作成者の所属で絞る。見える範囲は変えない＝全員が全案件を見られる）。
  //   _cloudScopeSel＝組織・チームの id（空＝自分の所属）。選択は端末に覚える（qpdScope_v1）。組織とチームの所属は js/org-teams.js
  let _cloudScope = 'all';
  let _cloudScopeSel = '';
  try {
    const _sc = JSON.parse(localStorage.getItem('qpdScope_v1') || 'null');
    if (_sc && ['all', 'org', 'team', 'mine'].indexOf(_sc.scope) >= 0) { _cloudScope = _sc.scope; _cloudScopeSel = _sc.sel || ''; }
  } catch (e) {}
  let _cloudPendingFilter = false; // 📩 未取込（自由入力で保管・まだ表に取り込んでいない）だけに絞り込む
  let _followEditId       = null;  // 料金フォローのインライン編集中の案件ID
  let _cloudAdvOpen       = false;
  // ダッシュボード：並び替え・表示形式
  let _cloudSort = 'updated';   // updated|updated_asc|created|created_asc|prio|status|who|person|customer|tags
  let _noCreatedCol = false;    // created_at 列がまだ無い環境（SQL 未適用）。作成日の並びは更新日で代用
  let _cloudView = 'card';      // card|list
  // ダッシュボード段階表示（重さ対策：上位から N 件ずつ描画し「さらに読み込む」で追加）
  const DASH_PAGE = 10;         // 1 ページ＝10 件
  let _dashLimit = DASH_PAGE;   // 現在の表示上限（絞り込み変更でリセット・「さらに読み込む」で加算）
  let _dashFilterSig = null;    // 絞り込みシグネチャ（変わった時だけ先頭ページへ戻す）
  let _dashFilteredRows = [];   // 直近の絞り込み済み・ソート済み行（追加読み込み用）
  // 🌳 メイン／サブ：サブは必ずメインの直下に並べ、右へインデントする（カード表示・リスト表示とも）
  let _linkParents = new Map();     // サブの案件 id → メインの案件 id（全案件ぶん。quote_preset_links.parent_id から）
  let _linkParentsSig = '';
  let _linkParentsState = 'none';   // 'none'（未取得／取り直し待ち）| 'loading' | 'loaded'
  let _dashLinkGen = 0;             // 関連付けが変わるたびに増やす（古い取得結果でキャッシュを上書きしない）
  let _dashDepth = new Map();       // 今の並びでの深さ（0＝メインや単独・1＝サブ・2＝サブのサブ）
  let _dashKidCount = new Map();    // メインごとの直下のサブ件数（全案件ぶん）
  let _dashShownIds = new Set();    // いまカードとして描いている案件の id（メインの中のツリーから重複を除くため）
  // プレビュー
  let _cpId        = null;   // プレビュー中のプリセット ID
  let _cpRows      = [];     // プレビュー中の行データ（v3形式）
  let _cpRemarksByIdx = {};  // 明細行（_cpRenderTable の dataRows の添字）→ 直下に紐づくリマーク行（💬／🔒）の配列
  let _cpFullName  = '';     // プレビュー中のプリセット名
  let _cpFields    = {};     // プレビュー中の案件の項目（類似案件から取り込んだ行に、見積の提示日・発行日を持たせるため）
  // #cloudPreviewModal は #tab-quote-make の子要素（display:none の祖先を持つと中身は
  // 見た目上どうやっても表示できない）。統計タブ等、見積タブ以外から開いた場合は
  // 表示直前に見積タブへ一時的に切り替え、「閉じる」で元のタブへ戻す。
  let _cpReturnTabId = null;
  // メンバープロフィール（email → display_name / avatar）
  let _profileMap  = {};     // { 'email': 'name', ... }（後方互換）
  window.cloudKnownPeople = () => Object.values(_profileMap);   // メール取込の伏せ字（人名を伏せる）用
  let _profileAv   = {};     // { 'email': { color, emoji }, ... }
  // 同時編集（フェーズ1：保存競合検知）用にロード中の案件を追跡
  let _loadedCloudId = null;
  let _loadedCloudTs = null;
  // プロフィール編集（アバター）の選択肢
  const PROFILE_COLORS = ['#8a6d3b','#2b7bb0','#1e7e44','#9a7bbf','#b07d5a','#c0856a','#5a8a8a','#a8632e','#c0392b','#b8860b'];
  const PROFILE_EMOJIS = ['','🚚','🚢','✈️','📦','🛃','🌏','💼','📋','🧑‍💼','⭐','🔥','🍀','🐱','🐶','🌸','🎯','😀'];
  function _avatarHashColor(email) {
    let h = 0; const s = email || '';
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return PROFILE_COLORS[h % PROFILE_COLORS.length];
  }
  // アバター描画情報（プロフィール優先・無ければハッシュ色＋頭文字）
  function _avatarFor(email, name) {
    const p = _profileAv[email] || {};
    const color = p.color || _avatarHashColor(email || '');
    const initial = (name || email || '?').trim().charAt(0).toUpperCase();
    return { color, label: p.emoji || initial, emoji: p.emoji || '' };
  }
  window.quoteAvatarFor = _avatarFor;

  // チャット（申し送り）メタ行の先頭に出す小さな丸アバター（色＋絵文字/頭文字）
  function _chatAvatarHtml(email, name) {
    const a = _avatarFor(email, name);
    return '<span class="cp-chat-av" style="background:' + a.color + '" title="' + escHtml(name || '') + '">' +
      escHtml(a.label || '?') + '</span>';
  }

  // 設定が実値で埋まっているか（プレースホルダのままなら false）
  function cloudIsConfigured() {
    const c = window.CLOUD_CONFIG;
    return !!(c && c.url && c.publishableKey
              && !/YOUR_|xxxx/i.test(c.url)
              && !/YOUR_|xxxx/i.test(c.publishableKey));
  }

  function _getClient() {
    if (_sbClient) return _sbClient;
    if (!cloudIsConfigured()) return null;
    if (typeof supabase === 'undefined' || !supabase.createClient) {
      console.warn('[cloud] supabase-js が未ロードです');
      return null;
    }
    _sbClient = supabase.createClient(
      window.CLOUD_CONFIG.url,
      window.CLOUD_CONFIG.publishableKey
    );
    return _sbClient;
  }

  function _table() { return window.CLOUD_CONFIG.table || 'quote_presets'; }

  // ---------- 認証 ----------
  async function cloudLogin() {
    const c = _getClient();
    if (!c) { quoteShowToast('⚠️ クラウド共有の設定が未完了です', 'warn'); return; }
    // 現在のページ（ハッシュを除く）へ戻す。Supabase の Redirect URLs に登録済みであること。
    const redirectTo = window.location.href.split('#')[0];
    const { error } = await c.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    if (error) {
      quoteShowToast('⚠️ ログイン開始に失敗しました：' + error.message, 'warn', 5000);
    }
  }

  // ログアウト（2026-12）：signOut だけでは画面・覚えている情報・端末の控えが残っていたため、
  // 消すもの（js/logout-clean.js）を消してページを読み直す。未保存の見積・この端末だけの下書きがあれば先に確かめる。
  async function cloudLogout() {
    const c = _getClient();
    if (!c) return;
    const LC = window.logoutClean;
    if (LC && LC.busy()) return;
    const dirty = _shareMode === 'edit' && _dirtyNow();
    const drafts = LC ? LC.drafts() : [];
    if ((dirty || drafts.length) && typeof window.uiConfirm === 'function') {
      const lines = [];
      if (dirty) lines.push('開いている見積に、保存していない入力があります。ログアウトすると消えます。');
      if (drafts.length) lines.push('この端末だけに残っている次のものも消します：' + drafts.map(d => d.label + ' ' + d.n + '件').join('、') + '。');
      lines.push('ログイン中に見た案件・メール・お客様などの情報も、この端末と画面から消します。');
      const ok = await window.uiConfirm({ title: 'ログアウトしますか？', lines, irreversible: '消したものは元に戻せません。', okLabel: 'ログアウトする', danger: true });
      if (!ok) return;
    }
    if (LC) LC.begin();
    const held = _lockHeldId;
    _stopLockHeartbeat(); _lockHeldId = null;
    if (held) { try { await _releaseLock(held); } catch (e) { /* 90 秒で自動で外れる */ } }   // ログインのあるうちに編集権を返す
    try { await c.auth.signOut(); } catch (e) { console.warn('[cloud] signOut に失敗', e); }
    _bodyCache = new Map(); _cloudRows = [];
    if (LC) { await LC.wipe({ drafts: true }); LC.reload(); }
  }

  // ---------- 認証 UI 反映 ----------
  function _cloudDisplayName(u) {
    if (!u) return '';
    const m = u.user_metadata || {};
    // display_name（登録済みカスタム名）を優先、なければ Google の表示名
    return m.display_name || m.full_name || m.name || m.user_name || u.email || 'ログイン中';
  }
  function _renderCloudAuth() {
    if (typeof window.qfRefreshCopiedFromInfo === 'function') window.qfRefreshCopiedFromInfo();   // 代替わり元の紐づけボタン（ログイン中だけ）
    if (typeof _renderQpdAuth === 'function') _renderQpdAuth();   // ダッシュボードのログイン出し分けも同期
    const stateEl   = document.getElementById('cloudAuthState');
    const hint      = document.getElementById('cloudLoginHint');
    const body      = document.getElementById('cloudShareBody');
    // ヘッダー右上ウィジェット
    const hdrWrap   = document.getElementById('cloudHeaderAuth');
    const hdrLogin  = document.getElementById('hdrCloudLogin');
    const hdrUser   = document.getElementById('hdrCloudUser');
    const hdrName   = document.getElementById('hdrCloudName');
    const hdrAvatar = document.getElementById('hdrCloudAvatar');

    const configured = cloudIsConfigured();
    // 未設定ならヘッダーウィジェットごと隠す
    if (hdrWrap) hdrWrap.hidden = !configured;

    if (!stateEl) return;

    if (!configured) {
      stateEl.textContent = '未設定';
      stateEl.classList.remove('is-on');
      if (hint) hint.style.display = 'none';
      if (body) body.style.display = 'none';
      return;
    }
    if (_cloudUser) {
      const name = _cloudDisplayName(_cloudUser);
      stateEl.textContent = '✅ ' + (_cloudUser.email || 'ログイン中');
      stateEl.classList.add('is-on');
      if (hint) hint.style.display = 'none';
      if (body) body.style.display = '';
      _refreshStorageInfo();
      // ログイン後に共有リマークプリセットをロード
      if (typeof window.loadSharedRemarkPresets === 'function') window.loadSharedRemarkPresets();
      // ヘッダー：ユーザー名表示
      if (hdrLogin) hdrLogin.style.display = 'none';
      if (hdrUser)  hdrUser.style.display  = '';
      if (hdrName)  hdrName.textContent = name;
      if (hdrAvatar) {
        const prof = _profileAv[_cloudUser.email] || {};
        const av = (_cloudUser.user_metadata || {}).avatar_url;
        if (prof.color || prof.emoji) {           // 本人が設定したアバターを最優先
          const a = _avatarFor(_cloudUser.email, name);
          hdrAvatar.style.backgroundImage = ''; hdrAvatar.style.backgroundColor = a.color;
          hdrAvatar.textContent = a.label; hdrAvatar.classList.remove('has-img');
        } else if (av) {
          hdrAvatar.style.backgroundImage = `url("${av}")`; hdrAvatar.style.backgroundColor = '';
          hdrAvatar.textContent = ''; hdrAvatar.classList.add('has-img');
        } else {
          const a = _avatarFor(_cloudUser.email, name);
          hdrAvatar.style.backgroundImage = ''; hdrAvatar.style.backgroundColor = a.color;
          hdrAvatar.textContent = a.label; hdrAvatar.classList.remove('has-img');
        }
      }
      // FB受信一覧タブを表示
      if (typeof refreshFbAdminTab === 'function') refreshFbAdminTab(_cloudUser);
      // チーム管理：ロール取得＆入口の出し分け
      if (typeof window.umOnAuth === 'function') window.umOnAuth(_cloudUser);
    } else {
      stateEl.textContent = '未ログイン';
      stateEl.classList.remove('is-on');
      if (hint) hint.style.display = '';
      if (body) body.style.display = 'none';
      // ヘッダー：ログインボタン表示
      if (hdrLogin) hdrLogin.style.display = '';
      if (hdrUser)  hdrUser.style.display  = 'none';
      // FB受信一覧タブを隠す
      if (typeof refreshFbAdminTab === 'function') refreshFbAdminTab(null);
      // チーム管理：入口を隠す
      if (typeof window.umOnAuth === 'function') window.umOnAuth(null);
    }
  }

  // ---------- プロフィール（email → 表示名）----------
  async function _loadProfiles() {
    const c = _getClient();
    if (!c) return;
    let { data, error } = await c.from('user_profiles').select('email,display_name,avatar_color,avatar_emoji');
    if (error) { ({ data } = await c.from('user_profiles').select('email,display_name')); }  // avatar列が未作成でも名前は読む
    if (data) data.forEach(r => {
      if (!r.email) return;
      if (r.display_name) _profileMap[r.email] = r.display_name;
      _profileAv[r.email] = { color: r.avatar_color || '', emoji: r.avatar_emoji || '' };
    });
  }

  function _nameFor(email) {
    if (!email) return '—';
    return _profileMap[email] || email.split('@')[0];
  }

  function _fmtWhen(v) {
    if (!v) return '';
    const d = new Date(v);
    return isNaN(d.getTime()) ? ''
      : d.toLocaleString('ja-JP', { month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' });
  }

  // 更新者の履歴（editors 列）。新しい順。列が未マイグレーションの案件は
  // 分かる範囲（最終更新者）で代用し、表示が空にならないようにする。
  function _editorsOf(r) {
    const list = Array.isArray(r.editors) ? r.editors.filter(e => e && e.email) : [];
    if (list.length) return list;
    return r.owner_email ? [{ email: r.owner_email, at: r.updated_at, count: 0 }] : [];
  }

  // カード/行の「誰が作って誰が触ったか」ツールチップ
  function _whoTitle(r) {
    const editors = _editorsOf(r);
    const lines = [
      '作成：' + _nameFor(r.created_by) + (_createdAt(r) ? '・' + _fmtWhen(_createdAt(r)) + (r.created_at ? '' : '（だいたい）') : ''),
      '最終更新：' + _nameFor(r.owner_email) + (r.updated_at ? '・' + _fmtWhen(r.updated_at) : ''),
    ];
    if (editors.length) {
      lines.push('');
      lines.push('更新した人（' + editors.length + '名）');
      editors.forEach(e => {
        const cnt = Number(e.count) > 0 ? Number(e.count) + '回' : '';
        const at  = _fmtWhen(e.at);
        const sub = [cnt, at].filter(Boolean).join(' / ');
        lines.push('・' + _nameFor(e.email) + (sub ? '（' + sub + '）' : ''));
      });
    }
    return lines.join('\n');
  }

  // ---------- 案件の本体（data）の使い回し（通信量の削減） ----------
  // 以前は一覧を開き直すたびに全案件の本体を丸ごと取っていた（保存・ダッシュボードに戻る・他の人の編集開始・ログイン状態の通知など）。
  // いまは、本体は「目印が変わった案件」だけ取り直す。
  //   目印 = updated_at ＋ editors（データ・ステータスが変わると DB のトリガーが editors を必ず更新する。
  //          ロックの更新・取得・解放では変わらない。updated_at を変えない書き込みもこれで拾える）
  //   editors の列が無い環境では目印が弱いので、5 分たった本体は取り直す。
  // 一覧の他の列（ロック状態・ステータスなど）は毎回最新を取るので、削除・ロックの反映も従来どおり。
  const _BODY_CHUNK = 40;                       // 1 回に取る本体の件数（URL が長くなりすぎないように）
  const _BODY_PARALLEL = 6;                     // 本体の取得を同時に走らせる本数
  const _BODY_NOEDITORS_TTL = 5 * 60 * 1000;
  let _bodyCache = new Map();                   // id -> { sig, at, data }
  function _bodySig(r) {
    return String(r.updated_at || '') + '|' + (r.editors === undefined ? '-' : JSON.stringify(r.editors));
  }
  function _bodyCacheDrop(id) { _bodyCache.delete(id); }
  async function _attachBodies(c, rows) {
    const now = Date.now();
    const need = [];
    const next = new Map();
    for (const r of rows) {
      const hit = _bodyCache.get(r.id);
      const sig = _bodySig(r);
      if (hit && hit.sig === sig && (r.editors !== undefined || now - hit.at < _BODY_NOEDITORS_TTL)) {
        r.data = hit.data;
        next.set(r.id, hit);
      } else {
        need.push(r);
      }
    }
    const gone = new Set();
    // チャンクごとの取得は互いに独立なので、数本ずつ並列に取る（以前は 1 本ずつ順番に待っていたため、
    // 案件が多いと「往復の待ち時間 × チャンク数」がそのまま読み込み時間になっていた）
    const parts = [];
    for (let i = 0; i < need.length; i += _BODY_CHUNK) parts.push(need.slice(i, i + _BODY_CHUNK));
    let nextPart = 0;
    const worker = async () => {
      while (nextPart < parts.length) {
        const part = parts[nextPart++];
        const { data: got, error } = await c.from(_table()).select('id,data').in('id', part.map(r => r.id));
        if (error) throw error;
        const m = new Map((got || []).map(g => [g.id, g.data]));
        for (const r of part) {
          if (!m.has(r.id)) { gone.add(r.id); continue; }      // 取得の合間に削除された案件
          r.data = m.get(r.id);
          next.set(r.id, { sig: _bodySig(r), at: now, data: r.data });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(_BODY_PARALLEL, parts.length) }, worker));
    _bodyCache = next;
    // 元の並び順（更新が新しい順）を保つ
    return rows.filter(r => !gone.has(r.id));
  }

  // ---------- 端末に覚えておく一覧（IndexedDB・2026-12） ----------
  // 以前は本体の使い回し（_bodyCache）がメモリだけだったため、アプリを開き直すたびに全案件の本体（約 9MB）を取り直し、
  // そろうまで一覧を出さなかった（iPhone のモバイル通信で数秒待つ）。いまは最後に取った一覧を端末（IndexedDB）に覚えておき、
  //   ①開いた直後は覚えている一覧をすぐ描く（そのあと最新の一覧で描き直す）
  //   ②本体は「目印（_bodySig）が変わった案件」だけ取り直す
  // 人ごとに分けて覚え（メールアドレスごとの鍵）、ログアウトしたら消す。30 日より古いものは使わない。
  // 端末に覚えられない（プライベートブラウズなど）ときは今までどおり全部取る。
  const _LC_DB = 'fwdQuoteListCache', _LC_STORE = 'lists', _LC_MAXAGE = 30 * 24 * 60 * 60 * 1000;
  let _lcPrimed = null;          // このページで端末から読んだか（Promise）
  let _lcFromDevice = false;     // 今の _cloudRows は端末に覚えていた一覧（まだ最新でない）
  let _lcSaveT = null, _lcSavedSig = '';
  function _lcKey(email) { return 'v1|' + _table() + '|' + String(email || '').toLowerCase(); }
  function _lcOpen() {
    return new Promise((res, rej) => {
      let q;
      try { q = window.indexedDB && window.indexedDB.open(_LC_DB, 1); } catch (e) { rej(e); return; }
      if (!q) { rej(new Error('no indexedDB')); return; }
      q.onupgradeneeded = () => { try { q.result.createObjectStore(_LC_STORE); } catch (e) {} };
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
      q.onblocked = () => rej(new Error('indexedDB blocked'));
    });
  }
  async function _lcDo(mode, fn) {
    const db = await _lcOpen();
    try {
      return await new Promise((res, rej) => {
        const tx = db.transaction(_LC_STORE, mode);
        const r = fn(tx.objectStore(_LC_STORE));
        tx.oncomplete = () => res(r && 'result' in r ? r.result : undefined);
        tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
      });
    } finally { try { db.close(); } catch (e) {} }
  }
  function _lcSig(rows) {
    return rows.map(r => r.id + '|' + _bodySig(r) + '|' + (r.status || '') + '|' + (r.locked_by || '') + '|' + (r.name || '')).join('\n');
  }
  // 端末に覚えている一覧を読み、本体の使い回しに入れる。まだ一覧が無ければ、それですぐ描く
  function _lcPrime() {
    if (_lcPrimed) return _lcPrimed;
    const email = _cloudUser && _cloudUser.email;
    if (!email) return Promise.resolve();
    _lcPrimed = _lcDo('readonly', st => st.get(_lcKey(email))).then(saved => {
      if (!saved || !Array.isArray(saved.rows) || Date.now() - (saved.savedAt || 0) > _LC_MAXAGE) return;
      if (!_cloudUser || _cloudUser.email !== email) return;        // 読んでいる間に人が変わった
      const ats = saved.ats || {};
      saved.rows.forEach(r => {
        if (!r || !r.id || r.data === undefined || _bodyCache.has(r.id)) return;
        _bodyCache.set(r.id, { sig: _bodySig(r), at: ats[r.id] || saved.savedAt || 0, data: r.data });
      });
      _lcSavedSig = _lcSig(saved.rows);
      if (!_cloudRows.length && saved.rows.length) {
        _cloudRows = saved.rows;
        _lcFromDevice = true;
        try { _renderList(); } catch (e) { console.warn('[cloud] 覚えていた一覧の描画に失敗', e); }
      }
    }).catch(() => {});
    return _lcPrimed;
  }
  // 最新の一覧を端末に覚える（少し待ってまとめる・中身が変わっていなければ書かない）
  function _lcSave() {
    clearTimeout(_lcSaveT);
    _lcSaveT = setTimeout(() => {
      const email = _cloudUser && _cloudUser.email;
      const rows = _cloudRows;
      if (!email || !rows || _lcFromDevice) return;
      const sig = _lcSig(rows);
      if (sig === _lcSavedSig) return;
      const ats = {};
      rows.forEach(r => { const h = _bodyCache.get(r.id); if (h) ats[r.id] = h.at; });
      const put = val => _lcDo('readwrite', st => st.put(val, _lcKey(email)));
      const val = { savedAt: Date.now(), rows, ats };
      put(val).catch(e => (e && e.name === 'DataCloneError') ? put(JSON.parse(JSON.stringify(val))) : Promise.reject(e))
        .then(() => { _lcSavedSig = sig; })
        .catch(e => console.warn('[cloud] 一覧を端末に覚えられませんでした', e && e.message));
    }, 2500);
  }
  // ログアウトしたら、この端末に覚えた一覧をすべて消す
  function _lcClear() {
    clearTimeout(_lcSaveT);
    _lcPrimed = null; _lcSavedSig = ''; _lcFromDevice = false;
    _lcDo('readwrite', st => st.clear()).catch(() => {});
  }
  window.cloudListCacheClear = _lcClear;
  // 全案件を本体（data）つきで（👷 サブコン別行挿入・仕向地からのサブコン提案が使う・2026-12 通信量を減らす）。
  // 以前は 5 分ごとに全案件の本体（約 9MB）を丸ごと取り直していた。いまは本体以外の列だけ取り、本体は一覧と同じ
  // 使い回し（_bodyCache・端末に覚えた一覧）から出して、目印が変わった案件だけ取り直す。戻り値は { data, error }（supabase と同じ形）
  window.cloudAllPresetsWithData = async function () {
    const c = _getClient();
    if (!c || !_cloudUser) return null;
    await _lcPrime();
    const BASE = 'id,name,customer,person,status,transport_mode,pol,pod,updated_at';
    let res = null;
    for (const ex of [',tags,editors', ',editors', ',tags', '']) {
      res = await c.from(_table()).select(BASE + ex).order('updated_at', { ascending: false });
      if (!res.error) break;
    }
    if (res.error) return res;
    try {
      // _attachBodies は渡した行だけを使い回しに残すので、全件を渡す（一覧の使い回しを減らさない）
      const rows = await _attachBodies(c, (res.data || []).map(r => Object.assign({}, r)));
      return { data: rows, error: null };
    } catch (e) { return { data: null, error: e }; }
  };
  window.cloudListFromDevice = () => _lcFromDevice;

  function _renderList() {
    _renderScopeBar();
    _renderStatusChips();
    _renderTagChips();
    _renderQpdStats();
    _renderAdvancedFilters();
    _applyCloudFilter();
  }

  // ---------- 一覧 ----------
  async function cloudListPresets(silent) {
    const c = _getClient();
    const wrap = document.getElementById('cloudPresetListWrap');
    if (!c || !_cloudUser) return;
    if (wrap && !silent && !_cloudRows.length) wrap.innerHTML = '<div class="preset-empty">読み込み中…</div>';
    // 端末に覚えている一覧があれば、通信を待たずにすぐ描く（最新の一覧が届いたら描き直す）
    const primed = _lcPrime();
    // 同義グループ（お客様名等の表記ゆれマッピング）を最新化してから集計する。
    // _custKey() がこのキャッシュを参照するため、ランキング描画より前に解決させる必要がある。
    // ここでは待たず、案件一覧の取得と同時に走らせる（待つのは描画の直前）。以前は先に待っていたため、往復 1 回ぶん遅れていた
    const pre = Promise.all([
      _loadProfiles(),
      (typeof window.synLoadCloud === 'function' ? window.synLoadCloud() : Promise.resolve()),
    ]).catch(() => {});
    // editors（更新者履歴）・locked_by/locked_at（編集ロック）・ref（見積もり番号）・
    // tags（案件タグ）も取得。列が未マイグレーションでも動くよう、段階的にフォールバックする。
    // 一覧は「本体（data）以外の列」だけを毎回取り、本体は変わった案件の分だけ取り直す（通信量の削減。_attachBodies）。
    const META_COLS = 'id,name,status,customer,person,owner_email,created_by,updated_at,incoterms,transport_mode,pol,pod,carrier';
    const EXTRA_COLS = [
      ',ref,tags,locked_by,locked_at,editors',
      ',ref,locked_by,locked_at,editors',
      ',locked_by,locked_at,editors',
      ',locked_by,locked_at',
      '',
    ];
    let data, error, usedExtra = '';
    for (const ex0 of EXTRA_COLS) {
      // 作成日時（created_at）は docs/sql/quote-preset-created-at.sql で足す列。無い環境では外して取り直す
      const ex = (_noCreatedCol ? '' : ',created_at') + ex0;
      ({ data, error } = await c
        .from(_table())
        .select(META_COLS + ex)
        .order('updated_at', { ascending: false }));
      if (error && !_noCreatedCol && /created_at/.test(String(error.message || ''))) {
        _noCreatedCol = true;
        ({ data, error } = await c
          .from(_table())
          .select(META_COLS + ex0)
          .order('updated_at', { ascending: false }));
        if (!error) { usedExtra = ex0; break; }
        continue;
      }
      if (!error) { usedExtra = ex; break; }
    }
    if (error && _lcFromDevice && _cloudRows.length) {
      // 端末に覚えていた一覧を出している（通信できないなど）：一覧は消さずに知らせる
      quoteShowToast('⚠️ 最新の見積一覧を取れませんでした。前回の一覧を表示しています（' + (error.message || '') + '）', 'warn', 6000);
      return;
    }
    if (error) {
      if (wrap) wrap.innerHTML =
        '<div class="preset-empty">⚠️ 取得に失敗：' + escHtml(error.message) +
        '<br><small>許可リスト（allowed_emails）に登録されていない可能性があります</small></div>';
      return;
    }
    await primed;   // 端末に覚えていた本体を使い回しに入れてから、変わった案件だけ取る
    try {
      data = await _attachBodies(c, data || []);
    } catch (e) {
      // 本体の取得に失敗したら、従来どおり本体つきで全件を取り直す（確実さを優先）
      _bodyCache = new Map();
      ({ data, error } = await c
        .from(_table())
        .select(META_COLS + ',data' + usedExtra)
        .order('updated_at', { ascending: false }));
      if (error) {
        if (wrap) wrap.innerHTML = '<div class="preset-empty">⚠️ 取得に失敗：' + escHtml(error.message) + '</div>';
        return;
      }
    }
    await pre;   // 表記ゆれのマッピング（_custKey が参照）とプロフィールが揃ってから描画する
    if (!_cloudUser) return;   // 取得の間にログアウトした
    _cloudRows = data || [];
    _lcFromDevice = false;
    await _checkStaleHolds();
    _notifyPriceFollows();
    _renderList();
    _lcSave();
  }

  // 「保留」のまま HOLD_STALE_DAYS 日以上更新が無い案件を「下書き中」へ自動的に戻し、
  // 案件カードに「🔔 保留から自動復帰」バッジを出す（放置された保留案件の見落とし防止）。
  // updated_at はステータス変更でも更新されるため、これを「保留になってからの経過日数」の近似値として使う。
  async function _checkStaleHolds() {
    const c = _getClient();
    if (!c || !_cloudUser) return;
    const now = Date.now();
    const staleMs = HOLD_STALE_DAYS * 24 * 60 * 60 * 1000;
    const stale = _cloudRows.filter(r => {
      if (_normalizeStatus(r.status) !== '保留') return false;
      if (_lockedByOther(r)) return false;   // 編集中のものは触らない
      if (r.data && r.data.holdReminderOff) return false;   // ユーザーがこの案件だけリマインドを止めている
      const upd = r.updated_at ? new Date(r.updated_at).getTime() : 0;
      return upd && (now - upd) > staleMs;
    });
    if (!stale.length) return;
    for (const r of stale) {
      const heldDays = Math.floor((now - new Date(r.updated_at).getTime()) / (24 * 60 * 60 * 1000));
      const newData = Object.assign({}, r.data, { remindedFromHold: { at: new Date().toISOString(), heldDays } });
      const { error } = await c.from(_table())
        .update({ status: CLOUD_STATUS_DEFAULT, data: newData, updated_at: new Date().toISOString() })
        .eq('id', r.id);
      if (!error) {
        r.status = CLOUD_STATUS_DEFAULT;
        r.data = newData;
        r.updated_at = new Date().toISOString();
      }
    }
    quoteShowToast('🔔 保留から' + HOLD_STALE_DAYS + '日以上経過した案件を' + stale.length + '件、下書きに戻しました', 'info', 6000);
  }

  // ログイン/一覧取得時に、料金更新フォローの「期限到来・超過」をまとめてトースト通知。
  // 「要フォロー」タイルへの絞り込みボタン付き。
  function _notifyPriceFollows() {
    const due = _cloudRows.filter(r => {
      const pf = _priceFollow(r); if (!pf) return false;
      const lvl = _followLevel(pf);
      return lvl === 'over' || lvl === 'today';
    });
    if (!due.length) return;
    const over = due.filter(r => _followLevel(_priceFollow(r)) === 'over').length;
    const msg = '🔔 料金更新フォローの確認期限が来ています：' + due.length + '件' + (over ? '（うち期限超過 ' + over + '件）' : '');
    quoteShowToast(msg, over ? 'warn' : 'info', 7000, {
      label: '要フォローを表示',
      fn: () => { if (!_cloudFollowFilter) cloudToggleFollowFilter(); },
    });
  }

  // 検索語・ステータス・詳細フィルターで絞り込んで描画
  // 検索対象はカード表示と同じ導出値（data.fields 由来の仮REF#/顧客/担当/メモ/サブコン）＋DB列。
  // DB列（name/customer/person）だけだと列昇格前の旧案件や仮REF#・表示名でヒットしない。
  function _searchHayFor(r) {
    if (r.__hay == null) {
      const m = (window.quotePresetMeta && r.data) ? window.quotePresetMeta({ data: r.data }) : null;
      r.__hay = [
        r.name, r.customer, r.person, r.owner_email, r.created_by,
        m && m.ref, m && m.customer, m && m.person, m && m.memo,
        m && Array.isArray(m.subcons) && m.subcons.map(s => s.name).join(' '),
        m && Array.isArray(m.related) && m.related.map(e => e.v).join(' '),   // 関連番号・メール件名
      ].filter(Boolean).join(' ').toLowerCase();
    }
    // 表示名（プロフィール）は後追いロードされるためキャッシュに含めず毎回付加
    const names = [_nameFor(r.owner_email), _nameFor(r.created_by)]
      .concat(_editorsOf(r).map(e => _nameFor(e.email)))
      .concat(_editorsOf(r).map(e => e.email))
      .filter(Boolean).join(' ').toLowerCase();
    // タグもダッシュボードのカード編集からその場で書き換わる（_cloudUpdateTags は
    // 行オブジェクトを直接書き換えるだけで __hay を更新しない）ため、キャッシュに
    // 含めず毎回付加して古いタグで検索されないようにする
    const tags = (Array.isArray(r.tags) && r.tags.length) ? r.tags.join(' ').toLowerCase() : '';
    return r.__hay + (names ? ' ' + names : '') + (tags ? ' ' + tags : '');
  }
  // お客様名の正規化キー（表記ゆれを吸収してランキングを寄せる）。
  // 全角半角・大小文字・空白の吸収に加え、マスター管理タブ「🔀 エイリアス是正」の
  // 同義グループ（例：「早川運輸」を別名として「早川運輸株式会社」に登録）が
  // 設定されていれば、その代表表記へ寄せてから正規化する。これにより「株式会社」
  // の有無等の差が原因で同じお客様の案件がランキング上で分裂するのを防ぐ。
  // 同義グループ未登録の組み合わせ（法人格の差だけでは自動では吸収されない）は
  // 従来通り別お客様として扱われる。
  // 案件の輸送モード・貿易条件（全部の案）。本体（data）が手元にあれば本体から求める（保存し直す前の古い案件も、
  // 開いていた案のモードだけでなく全部の案で当たる）。本体が無ければ一覧の列の値（保存時に全部の案をつないだもの）
  const _ccCache = new WeakMap();   // 本体（data）ごとに 1 回だけ計算（絞り込みは描くたびに全件を見るため）
  function _rowCC(r) {
    if (!r || !r.data || !r.data.fields || !window.quoteCaseConds) return null;
    let c = _ccCache.get(r.data);
    if (!c) { c = window.quoteCaseConds(r.data.fields); _ccCache.set(r.data, c); }
    return c;
  }
  function _rowMode(r) { const c = _rowCC(r); return c ? c.mode : (r && r.transport_mode) || ''; }
  function _rowInco(r) { const c = _rowCC(r); return c ? c.incoterms : (r && r.incoterms) || ''; }
  window.cloudRowConds = r => ({ mode: _rowMode(r), incoterms: _rowInco(r) });

  function _custKey(name) {
    const raw = String(name == null ? '' : name).trim();
    let canon = raw;
    if (raw && typeof window.synGetNormalizeMap === 'function') {
      const map = window.synGetNormalizeMap('customer');
      if (map && Object.prototype.hasOwnProperty.call(map, raw)) canon = map[raw];
    }
    if (typeof window.subconNormKey === 'function') return window.subconNormKey(canon);
    return canon.toLowerCase();
  }

  // 検索語を空白区切りの語に分ける。語の前後の引用符（" ' ` “ ” ‘ ’ ＂ ＇ 「 」 『 』 など）は無視する
  // （管理番号のコピーは「"99-261106-008"」の形で入るため、そのまま貼り付けても検索できるようにする）。
  const _QUOTE_EDGE = /^[\s"'`´‘’‚‛“”„‟＂＇｀「」『』〝〞〟«»‹›]+|[\s"'`´‘’‚‛“”„‟＂＇｀「」『』〝〞〟«»‹›]+$/g;
  function _searchTerms(str) {
    return String(str || '').toLowerCase().split(/[\s　]+/)
      .map(t => t.replace(_QUOTE_EDGE, '')).filter(Boolean);
  }
  // 絞り込み条件に一致するか。opts.skipCustomer=true でお客様絞り込みだけ、
  // opts.skipTag=true でタグ絞り込みだけを無視する（各ランキングが「他の条件は
  // 効かせたまま、自分自身の軸だけは選び直せる」よう、その条件だけ外して集計するため）。
  // 案件に関わった社内の人（作成者・最終更新者・更新した人の履歴）のメール（小文字）
  function _involvedOf(r) {
    const set = new Set();
    const add = e => { const v = String(e || '').trim().toLowerCase(); if (v) set.add(v); };
    add(r.created_by); add(r.owner_email);
    _editorsOf(r).forEach(e => add(e.email));
    return set;
  }
  // ⭐ 自分の優先度（1＝高・2＝中・3＝低・0＝なし。js/quote/case-priority.js）
  function _prioOf(r) { return (r && typeof window.casePrioOf === 'function') ? (window.casePrioOf(r.id) || 0) : 0; }
  function _rowMatchesFilters(r, opts) {
    const skipCustomer = !!(opts && opts.skipCustomer);
    const skipTag = !!(opts && opts.skipTag);
    const terms = _searchTerms(_cloudSearch);
    const pol = _cloudFilterPol.trim().toLowerCase();
    const pod = _cloudFilterPod.trim().toLowerCase();
    const car = _cloudFilterCarrier.trim().toLowerCase();
    if (!_inScope(r, _cloudScope, _cloudScopeSel)) return false;   // 全体／組織／チーム／自分
    if (_cloudFollowFilter && !_priceFollow(r)) return false;   // 🔔 要フォローのみ
    if (_cloudPendingFilter && !_pendingImport(r)) return false; // 📩 未取込のみ
    if (_cloudFilterPerson && !(opts && opts.skipPerson) && !_involvedOf(r).has(_cloudFilterPerson)) return false;
    if (_cloudFilterPrio && !(opts && opts.skipPrio) && String(_prioOf(r)) !== _cloudFilterPrio) return false;   // ⭐ 自分の優先度   // 👤 担当者（作成・更新した人）
    if (_cloudFilterFollower) {   // 🙋 フォロー担当：進行中の案件だけ（受注・失注・辞退・保留は割り振りの対象外）
      if (!_isActiveCase(r)) return false;
      const fo = _followerOf(r);
      if (_cloudFilterFollower === '__none' ? !!fo : fo !== _cloudFilterFollower) return false;
    }
    if (_cloudStatusFilter) {
      const st = _normalizeStatus(r.status) || CLOUD_STATUS_DEFAULT;
      const matchesStatus = (_cloudStatusFilter === DRAFT_GROUP_FILTER)
        ? DRAFT_GROUP_STATUSES.includes(st)
        : (_cloudStatusFilter === DONE_FILTER) ? (st === '受注' && _caseDone(r))
        : st === _normalizeStatus(_cloudStatusFilter);
      if (!matchesStatus) return false;
    }
    // 案が複数ある案件は「海上（FCL）／航空（AIR）」のように持つので、どれかの案が当てはまれば当たり
    if (_cloudFilterMode    && !caseCondHas(_rowMode(r), _cloudFilterMode)) return false;
    if (_cloudFilterInco    && !caseCondHas(_rowInco(r), _cloudFilterInco)) return false;
    if (pol && !(r.pol     || '').toLowerCase().includes(pol)) return false;
    if (pod && !(r.pod     || '').toLowerCase().includes(pod)) return false;
    if (car && !(r.carrier || '').toLowerCase().includes(car)) return false;
    if (!skipTag && _cloudFilterTags.length && !_tagMatch(r)) return false;
    if (!skipCustomer && _cloudFilterCustomer && _custKey(r.customer) !== _cloudFilterCustomer) return false;
    if (!terms.length) return true;
    const hay = _searchHayFor(r);
    return terms.every(t => hay.includes(t));   // スペース区切りで AND 検索
  }

  // サブをメインの直下へ（深さ優先）。メインの位置は「その家族のうち最初に並んだ人」の位置＝緊急タグ・並び替えの意味を保つ。
  // 絞り込みでメインが見えていないサブは、単独のカードとして元の位置に残す（カードの「↳ サブ」行で親が分かる）
  // Design 42-7：サブ案件をやめたので、メイン／サブの並び替え・字下げはしない（カードには「🔗 関連 N件」だけ）
  function _groupByHierarchy(rows) {
    _dashKidCount = new Map(); _dashDepth = new Map();
    return rows;
  }
  // 全案件のメイン／サブの対応を 1 クエリで取る（描画は取得前の状態で先に出し、変わったときだけ描き直す）
  function _ensureLinkParents() {
    if (_linkParentsState !== 'none') return;
    const c = _getClient();
    if (!c || !_cloudUser) return;
    _linkParentsState = 'loading';
    const gen = _dashLinkGen;
    (async () => {
      const map = new Map();
      if (!_linkHierarchyMissing) {
        const r = await _selectLinks(c, q => q.not('parent_id', 'is', null));
        if (!r.error && r.data) r.data.forEach(l => {
          if (l.parent_id && l.preset_a !== l.preset_b) map.set(l.preset_a === l.parent_id ? l.preset_b : l.preset_a, l.parent_id);
        });
      }
      if (gen !== _dashLinkGen) { _linkParentsState = 'none'; _applyCloudFilter(); return; }   // 取得中に関連付けが変わった：取り直す
      const sig = JSON.stringify(Array.from(map).sort());
      const changed = sig !== _linkParentsSig;
      _linkParents = map; _linkParentsSig = sig; _linkParentsState = 'loaded';
      if (changed) _applyCloudFilter();
    })().catch(() => { _linkParentsState = 'loaded'; });
  }

  function _applyCloudFilter() {
    const rows = _groupByHierarchy(_sortCloudRows(_cloudRows.filter(r => _rowMatchesFilters(r))));
    _ensureLinkParents();
    // 絞り込み・並び替えが変わったときだけ先頭ページに戻す（ステータス変更や Presence 等の
    // 付随的な再描画では表示件数を保つ＝スクロール位置・展開状態を崩さない）
    const sig = JSON.stringify([_cloudSearch, _cloudStatusFilter, _cloudFilterCustomer, _cloudFilterTags.join('\u0001'), _cloudTagMode,
      _cloudFilterMode, _cloudFilterInco, _cloudFilterPol, _cloudFilterPod, _cloudFilterCarrier, _cloudSort, _cloudView, _cloudFollowFilter, _cloudPendingFilter, _cloudFilterFollower, _cloudFilterPerson, _cloudFilterPrio, _cloudScope, _cloudScopeSel]);
    if (sig !== _dashFilterSig) { _dashFilterSig = sig; _dashLimit = DASH_PAGE; }
    _renderCloudList(rows);
    _renderTagChips();        // タグチップは現在の絞り込み（ステータス等）に連動して件数・顔ぶれを更新
    _renderActiveQpdRank();   // タブで隠れている側は再計算しない（切替時に改めて描画する）
    _syncResetAllBtn();
    if (typeof window.dtRefresh === 'function') window.dtRefresh();   // ダッシュボード上部の組み替え（js/quote/dash-top.js）
  }

  // 「さらに読み込む」：ダッシュボードの表示上限を DASH_PAGE 件ぶん増やして再描画
  function qpdLoadMore() {
    _dashLimit += DASH_PAGE;
    _renderCloudList(_dashFilteredRows);
  }

  // 何らかの絞り込みが効いているか（「すべて解除」ボタンの出し分けに使う）
  function _anyFilterActive() {
    return !!(_cloudScope !== 'all' || _cloudSearch.trim() || _cloudStatusFilter || _cloudFilterCustomer || _cloudFilterTags.length ||
              _cloudFilterMode || _cloudFilterInco || _cloudFollowFilter || _cloudPendingFilter || _cloudFilterFollower || _cloudFilterPerson || _cloudFilterPrio ||
              _cloudFilterPol.trim() || _cloudFilterPod.trim() || _cloudFilterCarrier.trim());
  }
  function _syncResetAllBtn() {
    const b = document.getElementById('qpdResetAll');
    if (b) b.hidden = !_anyFilterActive();
  }
  // 絞り込みを一括解除して全件表示に戻す。
  // 条件が複数種類（ステータス・検索・詳細検索・お客様）に分かれていて、
  // それぞれ別の場所で解除する必要があり「元に戻せない」状態になりやすいため。
  function qpdResetAllFilters() {
    clearTimeout(_cloudSearchDebounceTimer);
    _cloudSearch = '';
    _cloudStatusFilter = '';
    _cloudFilterCustomer = '';
    _cloudFilterTags = [];
    _cloudFollowFilter = false;
    _cloudFilterFollower = '';
    _cloudFilterPerson = '';
    _cloudFilterPrio = '';
    _cloudPendingFilter = false;
    _cloudScope = 'all'; _cloudScopeSel = ''; _saveScope();
    _cloudFilterMode = _cloudFilterInco = _cloudFilterPol = _cloudFilterPod = _cloudFilterCarrier = '';
    ['qpdSearch', 'cloudSearchInput'].forEach(id => { const e = document.getElementById(id); if (e) e.value = ''; });
    ['qpdFilterMode','qpdFilterInco','qpdFilterPol','qpdFilterPod','qpdFilterCarrier']
      .forEach(id => { const e = document.getElementById(id); if (e) e.value = ''; });
    const clr = document.getElementById('qpdSearchClear');
    if (clr) clr.hidden = true;
    _renderScopeBar();
    _renderStatusChips();
    _renderTagChips();
    _renderQpdStats();
    _applyCloudFilter();
  }

  // ダッシュボードの並び替え
  const _STATUS_ORDER = { '下書き中': 0, '提出済み': 1, '改定中': 2, '情報待ち': 3, 'ヨコヨコ提示': 4, '受注': 5, '失注': 6, '辞退': 7, '保留': 8 };
  // 「緊急」「至急」「URGENT」のいずれかのタグが付いた案件は、並び替えの設定にかかわらず、タグを外すまでダッシュボードの一番上に出す
  // （全角・半角、大文字・小文字の違いは同じタグとみなす）
  const URGENT_TAGS = ['緊急', '至急', 'urgent'];
  function _isUrgentTag(t) {
    return URGENT_TAGS.indexOf(String(t == null ? '' : t).normalize('NFKC').trim().toLowerCase()) >= 0;
  }
  // 「情報待ち」（相手の返事待ち）の案件は、カード・行をグレーアウトして目立たなくする（自分が動く案件を見つけやすくする）
  //   「失注」はグレーアウト＋バッテン（✕）で、終わった案件だと一目で分かるようにする
  //   「受注」は王冠（👑）を被せてお祝いの見た目にする（_crownHtml）
  //   「辞退」はグレーアウト（情報待ちと同じ）
  //   受注のうち、進行が最後まで済んだ案件は「完了」＝王冠の代わりに「COMPLETE」のスタンプ（判定は ops-progress.js の opsCaseComplete・保存上のステータスは受注のまま）
  function _caseDone(r) { try { if (typeof window.wonPastOf === 'function' && window.wonPastOf(r)) return true; return typeof window.opsCaseComplete === 'function' && !!window.opsCaseComplete(r); } catch (e) { return false; } }
  // 📜 旧フォーマットの見積（案件タグ「旧フォーマット取込」）＝ダッシュボードで古い紙の見た目（css/old-quote-look.css）
  function _isOldFmt(r) { return (Array.isArray(r && r.tags) ? r.tags : []).some(t => /旧フォーマット取込/.test(String(t))); }
  function _waitCls(r) { const st = r && r.status; return st === '情報待ち' ? ' is-waiting' : st === '辞退' ? ' is-waiting is-declined' : st === '失注' ? ' is-lost' : st === '受注' ? (_caseDone(r) ? ' is-won is-complete' : ' is-won') : ''; }
  function _crownHtml(r) {
    if (!r || r.status !== '受注') return '';
    if (typeof window.wonPastOf === 'function' && window.wonPastOf(r)) return '<span class="cc-stamp is-past" role="img" aria-label="過去の受注（進行は作っていません）" title="📜 過去の受注：もう終わった仕事として受注にしました（進行は作っていません）"><b>COMPLETE</b><small>過去の受注</small></span>';
    if (_caseDone(r)) return '<span class="cc-stamp" role="img" aria-label="完了（進行がすべて済みました）" title="完了：受注のあと、進行（業務）が最後まで済みました"><b>COMPLETE</b><small>完了</small></span>';
    return '<span class="cc-crown" aria-hidden="true">👑</span>';
  }
  function _isUrgent(r) {
    return !!(r && Array.isArray(r.tags) && r.tags.some(_isUrgentTag));
  }
  // 作成日時（ISO 文字列）。列が無い・空の案件は、更新の記録のいちばん古い日時→更新日時で代用
  function _createdAt(r) {
    if (!r) return '';
    const iso = v => { const d = v ? new Date(v) : null; return (d && !isNaN(d.getTime())) ? d.toISOString() : ''; };
    if (r.created_at) return iso(r.created_at);
    let min = iso(r.updated_at);
    (Array.isArray(r.editors) ? r.editors : []).forEach(e => {
      const at = iso(e && e.at);
      if (at && (!min || at < min)) min = at;
    });
    return min;
  }
  // カード・行に出す日時：作成日で並べているときは「作成 MM/DD HH:MM」、ふだんは更新日時
  function _sortIsCreated() { return _cloudSort === 'created' || _cloudSort === 'created_asc'; }
  function _tsLabel(r) {
    if (_sortIsCreated()) { const c = _createdAt(r); return c ? '作成 ' + _fmtWhen(c) : ''; }
    return null;
  }
  function _sortCloudRows(rows) {
    const s = _cloudSort || 'updated';
    const upd = e => e.updated_at || '';
    const crt = e => _createdAt(e);
    const who = e => _nameFor(e.owner_email) || '';
    const r = rows.slice();
    if (s === 'updated_asc')      r.sort((a, b) => upd(a).localeCompare(upd(b)));   // 更新日の古い順
    else if (s === 'created')     r.sort((a, b) => crt(b).localeCompare(crt(a)) || upd(b).localeCompare(upd(a)));   // 作成日の新しい順
    else if (s === 'created_asc') r.sort((a, b) => crt(a).localeCompare(crt(b)) || upd(a).localeCompare(upd(b)));   // 作成日の古い順
    else if (s === 'due') {
      const dueOf = e => { const mm = (window.quotePresetMeta && e.data) ? window.quotePresetMeta({ data: e.data }) : null; return (mm && mm.due) || '9999-12-31'; };
      r.forEach(e => { e.__due = dueOf(e); });
      r.sort((a, b) => a.__due.localeCompare(b.__due) || upd(b).localeCompare(upd(a)));   // 期限が近い順（未設定は最後）
    }
    else if (s === 'prio')     r.sort((a, b) => ((_prioOf(a) || 9) - (_prioOf(b) || 9)) || upd(b).localeCompare(upd(a)));   // ⭐ 自分の優先度の高い順（なしは最後）
    else if (s === 'status')   r.sort((a, b) => (_STATUS_ORDER[a.status] ?? 9) - (_STATUS_ORDER[b.status] ?? 9) || upd(b).localeCompare(upd(a)));
    else if (s === 'who')      r.sort((a, b) => who(a).localeCompare(who(b), 'ja') || upd(b).localeCompare(upd(a)));
    else if (s === 'person')   r.sort((a, b) => (a.person   || '').localeCompare(b.person   || '', 'ja') || upd(b).localeCompare(upd(a)));
    else if (s === 'customer') r.sort((a, b) => (a.customer || '').localeCompare(b.customer || '', 'ja') || upd(b).localeCompare(upd(a)));
    else if (s === 'tags') {
      const tagKey = e => (Array.isArray(e.tags) && e.tags.length) ? e.tags.slice().sort().join(',') : '￿';   // タグ無しは最後
      r.sort((a, b) => tagKey(a).localeCompare(tagKey(b), 'ja') || upd(b).localeCompare(upd(a)));
    }
    else                       r.sort((a, b) => upd(b).localeCompare(upd(a)));   // updated（既定）
    // 緊急タグの案件を先頭へ（それぞれの中は、上で並べた順のまま＝安定した振り分け）
    return r.filter(_isUrgent).concat(r.filter(e => !_isUrgent(e)));
  }

  // 詳細検索ドロップダウンをロード済みデータから生成（モーダル＋ダッシュボード両方）
  function _renderAdvancedFilters() {
    // 選択肢は 1 つずつ（「海上（FCL）／航空（AIR）」の案件は FCL と AIR の両方に数える）
    const unique = (get) => [...new Set(_cloudRows.flatMap(r => caseCondList(get(r))))].sort();
    const modes  = unique(_rowMode);
    const incos  = unique(_rowInco);
    const fill = (el, head, list, cur) => {
      if (!el) return;
      el.innerHTML = '<option value="">' + head + '</option>' +
        list.map(v => '<option value="' + escHtml(v) + '"' + (cur === v ? ' selected' : '') + '>' + escHtml(v) + '</option>').join('');
    };
    fill(document.getElementById('cloudFilterMode'), '輸送モード：すべて', modes, _cloudFilterMode);
    fill(document.getElementById('cloudFilterInco'), 'インコタームズ：すべて', incos, _cloudFilterInco);
    fill(document.getElementById('qpdFilterMode'),   'すべて', modes, _cloudFilterMode);
    fill(document.getElementById('qpdFilterInco'),   'すべて', incos, _cloudFilterInco);
    // ダッシュボード側のテキスト系も現在値へ同期
    const setv = (id, v) => { const e = document.getElementById(id); if (e && e.value !== v) e.value = v; };
    setv('qpdFilterPol', _cloudFilterPol); setv('qpdFilterPod', _cloudFilterPod); setv('qpdFilterCarrier', _cloudFilterCarrier);
    // クリアボタン表示制御
    const hasAdv = _cloudFilterMode || _cloudFilterInco || _cloudFilterPol || _cloudFilterPod || _cloudFilterCarrier;
    const clearBtn = document.getElementById('cloudAdvClearBtn');
    if (clearBtn) clearBtn.hidden = !hasAdv;
  }

  function toggleCloudAdvSearch() {
    _cloudAdvOpen = !_cloudAdvOpen;
    const body    = document.getElementById('cloudAdvBody');
    const chevron = document.getElementById('cloudAdvChevron');
    if (body)    body.hidden = !_cloudAdvOpen;
    if (chevron) chevron.textContent = _cloudAdvOpen ? '▼' : '▶';
  }

  function cloudFilterAdvanced() {
    _cloudFilterMode    = document.getElementById('cloudFilterMode')?.value    || '';
    _cloudFilterInco    = document.getElementById('cloudFilterInco')?.value    || '';
    _cloudFilterPol     = document.getElementById('cloudFilterPol')?.value     || '';
    _cloudFilterPod     = document.getElementById('cloudFilterPod')?.value     || '';
    _cloudFilterCarrier = document.getElementById('cloudFilterCarrier')?.value || '';
    const hasAdv = _cloudFilterMode || _cloudFilterInco || _cloudFilterPol || _cloudFilterPod || _cloudFilterCarrier;
    const clearBtn = document.getElementById('cloudAdvClearBtn');
    if (clearBtn) clearBtn.hidden = !hasAdv;
    _applyCloudFilter();
  }

  function clearCloudAdvSearch() {
    _cloudFilterMode = _cloudFilterInco = _cloudFilterPol = _cloudFilterPod = _cloudFilterCarrier = '';
    _cloudFilterCustomer = '';
    ['cloudFilterMode','cloudFilterInco','cloudFilterPol','cloudFilterPod','cloudFilterCarrier'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const clearBtn = document.getElementById('cloudAdvClearBtn');
    if (clearBtn) clearBtn.hidden = true;
    _applyCloudFilter();
  }

  // ステータス絞り込みチップ（件数バッジ付き）
  // ---------- 案件の範囲（全体／組織／チーム／自分） ----------
  function _creatorOf(r) { return (r && (r.created_by || r.owner_email)) || ''; }
  function _inScope(r, scope, sel) {
    if (!scope || scope === 'all') return true;
    const who = String(_creatorOf(r)).trim().toLowerCase();
    if (scope === 'mine') return !!who && !!_cloudUser && who === String(_cloudUser.email || '').trim().toLowerCase();
    if (!(window.orgDir && window.orgDir.available())) return true;     // 組織・チームの表が無いあいだは絞らない
    return window.orgDir.scopeMatch(who, scope, sel);
  }
  function _saveScope() { try { localStorage.setItem('qpdScope_v1', JSON.stringify({ scope: _cloudScope, sel: _cloudScopeSel })); } catch (e) {} }
  function _renderScopeBar() {
    const box = document.getElementById('qpdScope');
    if (!box) return;
    if (!_cloudUser) { box.hidden = true; box.innerHTML = ''; return; }
    const od = window.orgDir, hasOrg = !!(od && od.available());
    // 組織・チームの表が無いのに「組織／チーム」が選ばれたまま残っていたら、全体に戻す
    if (!hasOrg && (_cloudScope === 'org' || _cloudScope === 'team')) { _cloudScope = 'all'; _cloudScopeSel = ''; }
    const selFor = sc => (_cloudScope === sc ? _cloudScopeSel : '');
    const count = sc => _cloudRows.filter(r => _inScope(r, sc, selFor(sc))).length;
    const defs = [['all', '🌐 全体']];
    if (hasOrg) defs.push(['org', '🏢 組織'], ['team', '👥 チーム']);
    defs.push(['mine', '🙋 自分']);
    let html = '<span class="qpd-scope-lbl">案件の範囲</span>' + defs.map(d =>
      '<button type="button" class="qpd-scope-chip' + (_cloudScope === d[0] ? ' is-active' : '') + '" aria-pressed="' + (_cloudScope === d[0]) + '" onclick="cloudFilterScope(\'' + d[0] + '\')">' +
      escHtml(d[1]) + '<span class="cloud-chip-n">' + count(d[0]) + '</span></button>').join('');
    if (hasOrg && _cloudScope === 'org') {
      const mine = od.myOrgId();
      html += '<select class="qpd-scope-sel" aria-label="組織を選ぶ" onchange="cloudScopeSelect(this.value)">' +
        '<option value="">' + (mine ? '自分の組織（' + escHtml(od.orgName(mine)) + '）' : '組織を選んでください') + '</option>' +
        od.orgs().filter(o => o.id !== mine).map(o => '<option value="' + escHtml(o.id) + '"' + (_cloudScopeSel === o.id ? ' selected' : '') + '>' + escHtml(o.name) + '</option>').join('') + '</select>';
      if (!mine && !_cloudScopeSel) html += '<span class="qpd-scope-hint">あなたは組織に所属していません。上のリストから組織を選べます。</span>';
    } else if (hasOrg && _cloudScope === 'team') {
      const mineIds = od.myTeamIds();
      const label = t => (od.orgs().length > 1 ? od.orgName(t.org_id) + ' / ' : '') + t.name;
      html += '<select class="qpd-scope-sel" aria-label="チームを選ぶ" onchange="cloudScopeSelect(this.value)">' +
        '<option value="">' + (mineIds.length ? '自分のチーム（' + mineIds.map(id => escHtml(od.teamName(id))).join('・') + '）' : 'チームを選んでください') + '</option>' +
        od.teams().map(t => '<option value="' + escHtml(t.id) + '"' + (_cloudScopeSel === t.id ? ' selected' : '') + '>' + escHtml(label(t)) + '</option>').join('') + '</select>';
      if (!mineIds.length && !_cloudScopeSel) html += '<span class="qpd-scope-hint">あなたはチームに所属していません。上のリストから、チームを選べます。</span>';
    }
    box.innerHTML = html;
    box.hidden = false;
    if (typeof window.dtRefresh === 'function') window.dtRefresh();
  }
  function cloudFilterScope(scope) {
    _cloudScope = scope; _cloudScopeSel = ''; _saveScope();
    _renderScopeBar(); _renderStatusChips(); _renderTagChips(); _renderQpdStats(); _applyCloudFilter();
  }
  function cloudScopeSelect(val) {
    _cloudScopeSel = val || ''; _saveScope();
    _renderScopeBar(); _renderStatusChips(); _renderTagChips(); _renderQpdStats(); _applyCloudFilter();
  }
  // 組織・チームの所属を読み込み終えた（ログイン直後・管理画面での変更後）：範囲のチップと一覧を描き直す
  document.addEventListener('orgdir:loaded', () => { if (_cloudRows.length || _cloudUser) { _renderScopeBar(); _renderQpdStats(); _applyCloudFilter(); } });

  function _renderStatusChips() {
    const box = document.getElementById('cloudStatusChips');
    if (!box) return;
    const count = st => _cloudRows.filter(r => _normalizeStatus(r.status || CLOUD_STATUS_DEFAULT) === _normalizeStatus(st)).length;
    const chip = (val, label, n) =>
      '<button type="button" class="cloud-chip' + (_cloudStatusFilter === val ? ' is-active' : '') +
      (val ? ' cloud-chip--' + _statusClass(val) : '') +
      '" onclick="cloudFilterStatus(\'' + val + '\')">' + escHtml(label) +
      '<span class="cloud-chip-n">' + n + '</span></button>';
    let html = chip('', 'すべて', _cloudRows.length);
    html += CLOUD_STATUSES.map(st => chip(st, _statusLabel(st), count(st))).join('');
    box.innerHTML = html;
  }

  // タグごとの使用件数（多い順）。チップ・タグ別ランキング・クイック絞り込みの候補
  // すべてでこの並びを共通利用する。
  function _tagCounts() {
    const counts = {};
    // タグ以外の現在の絞り込み（ステータス・検索・詳細検索・お客様）に一致する案件だけを集計。
    // 例：「下書き中」で絞り込み中は、その下書き案件に付いているタグだけがチップに出る。
    // 自分の軸（タグ）は skipTag で外し、絞り込み中でも他タグへ選び直せるようにする。
    _cloudRows.filter(r => _rowMatchesFilters(r, { skipTag: true }))
      .forEach(r => (Array.isArray(r.tags) ? r.tags : []).forEach(t => { counts[t] = (counts[t] || 0) + 1; }));
    return Object.keys(counts).map(t => ({ tag: t, count: counts[t] }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'ja'));
  }

  // タグ絞り込みチップ（使用件数の多い順・クリックで単一選択トグル）。
  // 件数が多いと横に大量に並んで見づらくなるため、既定は上位のみ表示し
  // 「▼ もっと見る」で全件展開する（右レールのサブコン名チップと同じパターン）。
  const QPD_TAG_CHIP_TOP_N = 12;
  let _cloudTagChipsExpanded = false;
  let _cloudTagChipList = [];   // 直近描画したチップの並び（常に全件）。onclick に生の
                                 // タグ文字列を埋め込むとクォート等を含む場合に壊れるため
                                 // インデックス経由にする。折りたたみ表示中も先頭からの
                                 // スライスなのでインデックスは全件リストと一致する。
  function _renderTagChips() {
    const box = document.getElementById('qpdTagChips');
    _renderTagQuickFilterOptions();
    if (!box) return;
    const list = _tagCounts();
    _cloudTagChipList = list;
    if (!list.length) { box.innerHTML = ''; return; }
    const shown = _cloudTagChipsExpanded ? list : list.slice(0, QPD_TAG_CHIP_TOP_N);
    const remaining = list.length - shown.length;
    box.innerHTML = shown.map((c, i) =>
      '<button type="button" class="cloud-tag-filter-chip' + (_cloudFilterTags.includes(c.tag) ? ' is-active' : '') + '" ' +
      'onclick="cloudFilterTag(' + i + ')" title="このタグで絞り込み">🏷️ ' + escHtml(c.tag) +
      '<span class="cloud-chip-n">' + c.count + '</span></button>'
    ).join('')
    + (remaining > 0
        ? '<button type="button" class="cloud-tag-filter-more" onclick="cloudTagChipsToggleExpand()">▼ もっと見る（+' + remaining + '件）</button>'
        : (_cloudTagChipsExpanded && list.length > QPD_TAG_CHIP_TOP_N
            ? '<button type="button" class="cloud-tag-filter-more" onclick="cloudTagChipsToggleExpand()">▲ 折りたたむ</button>'
            : ''))
    + (_cloudFilterTags.length
      ? '<button type="button" class="cloud-tag-filter-clear" onclick="cloudFilterTag(-1)">✕ 解除</button>'
      : '');
  }
  function cloudTagChipsToggleExpand() {
    _cloudTagChipsExpanded = !_cloudTagChipsExpanded;
    _renderTagChips();
  }
  // タグ名でのクイック絞り込み入力欄（<datalist> 候補・全タグを対象、チップの
  // 折りたたみ状態とは無関係に選べる）。入力中は完全一致した瞬間に即絞り込み、
  // Enter では前方一致/部分一致でも確定できるようにして「一覧から探す」手間を省く。
  function _renderTagQuickFilterOptions() {
    const dl = document.getElementById('qpdTagSuggestions');
    if (!dl) return;
    dl.innerHTML = _cloudTagChipList.map(c => '<option value="' + escHtml(c.tag) + '">').join('');
  }
  // タグの選択を 1 つ足す／外す（複数選択）。足したタグは「最近使った」に記録する
  function _tagSet(tag, on) {
    const has = _cloudFilterTags.includes(tag);
    if (on && !has) { _cloudFilterTags = _cloudFilterTags.concat(tag); _pushRecentTag(tag); }
    else if (!on && has) _cloudFilterTags = _cloudFilterTags.filter(t => t !== tag);
    else return;
    _renderTagChips(); _applyCloudFilter();
  }
  function cloudTagToggle(tag) { _tagSet(tag, !_cloudFilterTags.includes(tag)); }
  function cloudTagClear() { if (!_cloudFilterTags.length) return; _cloudFilterTags = []; _renderTagChips(); _applyCloudFilter(); }
  function cloudTagSetMode(m) { _cloudTagMode = m === 'or' ? 'or' : 'and'; _renderTagChips(); _applyCloudFilter(); }
  // 旧入力欄（#qpdTagQuickFilter・新しい画面では隠している）の互換：完全一致で足す／Enter で前方・部分一致で足す
  function qpdTagQuickFilterInput(val) {
    const v = (val || '').trim();
    if (!v) return;
    const hit = _cloudTagChipList.find(c => c.tag === v);
    if (hit) _tagSet(hit.tag, true);
  }
  function qpdTagQuickFilterCommit(val) {
    const v = (val || '').trim();
    if (!v) return;
    const exact = _cloudTagChipList.find(c => c.tag === v);
    const hit = exact || _cloudTagChipList.find(c => c.tag.toLowerCase().includes(v.toLowerCase()));
    if (!hit) {
      if (typeof quoteShowToast === 'function') quoteShowToast('⚠️ 該当するタグが見つかりません', 'warn', 2000);
      return;
    }
    const inp = document.getElementById('qpdTagQuickFilter');
    if (inp) inp.value = '';
    _tagSet(hit.tag, true);
  }
  function cloudFilterTag(idx) {
    if (idx < 0) { cloudTagClear(); return; }
    const c = _cloudTagChipList[idx];
    if (!c) return;
    cloudTagToggle(c.tag);   // 同じものを再クリックで外す
  }
  // タグパネル（js/quote/dash-top.js）が読む状態
  // 👤 担当者（作成・更新した人）の絞り込み：候補と件数（ほかの絞り込みは効かせたまま、担当者の条件だけ外して数える）
  function cloudPersonState() {
    const me = String((_cloudUser && _cloudUser.email) || '').toLowerCase();
    const cnt = new Map();
    _cloudRows.forEach(r => { if (!_rowMatchesFilters(r, { skipPerson: true })) return; _involvedOf(r).forEach(e => cnt.set(e, (cnt.get(e) || 0) + 1)); });
    if (_cloudFilterPerson && !cnt.has(_cloudFilterPerson)) cnt.set(_cloudFilterPerson, 0);   // 選んだ人は 0 件でも残す（外せるように）
    const people = [...cnt.entries()].map(([email, n]) => {
      const name = _nameFor(email), av = _avatarFor(email, name);
      return { email, name, n, me: !!me && email === me, color: av.color, label: av.label };
    }).sort((a, b) => (b.me - a.me) || (b.n - a.n) || a.name.localeCompare(b.name, 'ja'));
    return { sel: _cloudFilterPerson, selName: _cloudFilterPerson ? _nameFor(_cloudFilterPerson) : '', people };
  }
  // ⭐ 自分の優先度の絞り込み：件数（ほかの絞り込みは効かせたまま、優先度の条件だけ外して数える）
  function cloudPrioState() {
    const n = { 1: 0, 2: 0, 3: 0, 0: 0 };
    _cloudRows.forEach(r => { if (_rowMatchesFilters(r, { skipPrio: true })) n[_prioOf(r)]++; });
    return { sel: _cloudFilterPrio, n, any: (n[1] + n[2] + n[3]) > 0 || !!_cloudFilterPrio, logged: !!_cloudUser };
  }
  function cloudFilterPrio(v) {
    v = String(v == null ? '' : v);
    _cloudFilterPrio = (/^[0-3]$/.test(v) && v !== _cloudFilterPrio) ? v : '';
    _applyCloudFilter();
  }
  function cloudFilterPerson(email) {
    const v = String(email || '').trim().toLowerCase();
    _cloudFilterPerson = (v && v !== _cloudFilterPerson) ? v : '';
    _applyCloudFilter();
  }
  function cloudTagState() {
    return { customer: _cloudFilterCustomer ? ((_qpdCustomerRanking().find(x => x.key === _cloudFilterCustomer) || {}).label || _cloudFilterCustomer) : '', tags: _cloudFilterTags.slice(), mode: _cloudTagMode, list: _tagCounts(), recent: _recentTags(), shown: (_dashFilteredRows || []).length };
  }

  // 旧値「提示済み」→「提出済み」に正規化（DB 移行前の既存データ対応）
  function _normalizeStatus(st) {
    return st === '提示済み' ? '提出済み' : (st || '');
  }
  function _statusClass(st) {
    return { '下書き中':'draft', '提出済み':'sent', '提示済み':'sent', '改定中':'revising', '情報待ち':'draft', 'ヨコヨコ提示':'yoko', '受注':'won', '失注':'lost', '辞退':'declined', '保留':'hold' }[st] || 'draft';
  }

  // ダッシュボードのステータス変更プルダウンの選択肢。
  // 見積編集画面のボタン（qf-status-btn）と同じ表記に揃える。
  // DB には「提出済み」と「提示済み」の両方が混在し得るため、
  // 現在値との照合は _normalizeStatus を通して行う。
  const STATUS_CHOICES = ['下書き中', '提示済み', '改定中', '情報待ち', 'ヨコヨコ提示', '受注', '失注', '辞退', '保留'];

  // 画面に出す表記。CLOUD_STATUSES は DB の正規値「提出済み」を持つが、
  // 見積編集画面のボタンとダッシュボードのプルダウンは「提示済み」と表示するため、
  // ステータスカード・チップの見出しもそちらへ揃える（値・集計は変えない）。
  function _statusLabel(st) { return st === '提出済み' ? '提示済み' : st; }

  // 案件一覧の行／カードに置くステータス変更プルダウン。
  // 他メンバーが編集ロック中の案件は変更させない（保存時の競合検知を壊さないため）。
  function _statusSelect(idAttr, status, lockedBy, extraCls) {
    const cur = _normalizeStatus(status || CLOUD_STATUS_DEFAULT);
    const cls = 'cloud-status-sel cloud-status--' + _statusClass(status) + (extraCls ? ' ' + extraCls : '');
    if (lockedBy) {
      return '<span class="cloud-status-badge cloud-status--' + _statusClass(status) + (extraCls ? ' ' + extraCls : '') + '" ' +
        'title="' + escHtml(_nameFor(lockedBy)) + ' さんが作業中のため変更できません">' + escHtml(status) + ' 🔒</span>';
    }
    const opts = STATUS_CHOICES.map(st =>
      '<option value="' + escHtml(st) + '"' + (_normalizeStatus(st) === cur ? ' selected' : '') + '>' + escHtml(st) + '</option>'
    ).join('');
    return '<select class="' + cls + '" title="ステータスを変更（チーム全員に反映されます）" ' +
      'onclick="event.stopPropagation()" onchange="cloudSetStatus(\'' + idAttr + '\', this.value)">' + opts + '</select>';
  }

  // 依頼受信日・提出期限から経過日／残り日数バッジを生成（ダッシュボード優先度表示）
  function _todayStart() { var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime(); }
  function _dueBadge(dueStr) {
    if (!dueStr) return '';
    var d = new Date(dueStr); if (isNaN(d.getTime())) return '';
    var days = Math.round((d.getTime() - _todayStart()) / 86400000);
    var lvl, txt;
    if (days < 0)       { lvl = 'over';  txt = '締切超過 ' + (-days) + '日'; }
    else if (days === 0){ lvl = 'today'; txt = '締切 本日'; }
    else if (days <= 2) { lvl = 'soon';  txt = '締切まで ' + days + '日'; }
    else                { lvl = 'ok';    txt = '締切まで ' + days + '日'; }
    return '<span class="cloud-due cloud-due--' + lvl + '" title="提出期限：' + escHtml(dueStr) + '">⏰ ' + txt + '</span>';
  }
  function _receivedBadge(recvStr) {
    if (!recvStr) return '';
    var d = new Date(recvStr); if (isNaN(d.getTime())) return '';
    var days = Math.floor((_todayStart() - d.getTime()) / 86400000);
    if (days < 0) return '';
    return '<span class="cloud-recv" title="依頼受信日：' + escHtml(recvStr) + '">📥 受信から ' + days + '日</span>';
  }
  // 保留放置による自動復帰（_checkStaleHolds）で戻された案件に出す気づきバッジ
  function _remindBadge(data) {
    const rf = data && data.remindedFromHold;
    if (!rf) return '';
    const atStr = rf.at ? new Date(rf.at).toLocaleDateString('ja-JP') : '';
    return '<span class="cloud-remind" title="保留のまま' + (rf.heldDays || 0) + '日経過したため ' + escHtml(atStr) + ' に自動的に下書きへ戻されました">🔔 保留から自動復帰</span>';
  }

  // 🔔 料金更新フォロー（暫定料金で提示し、最新料金が出たら更新したい案件）
  function _priceFollow(r) { return (r && r.data && r.data.priceFollow) || null; }

  // お客様種別（マスターの取引形態 details.dealType）。荷主（直接）／同業者（フォワーダー・代理店）／その他。
  // 別名で入力された名前でも代表名のマスターを引く（mdGetCanon）。未設定・マスター未登録・未読込は '' を返す（空欄で目立たせない）。
  const _DEAL_CHIPS = {
    '荷主（直接）':                   { k: 'ship',  ico: '🏭', lbl: '荷主' },
    '同業者（フォワーダー・代理店）': { k: 'fwd',   ico: '🤝', lbl: '同業者' },
    '海外代理店':                     { k: 'agent', ico: '🌏', lbl: '海外代理店' },
    '乙仲':                           { k: 'otsu',  ico: '🛃', lbl: '乙仲' },
    'その他':                         { k: 'other', ico: '📁', lbl: 'その他' },
  };
  const nameCanonOrSelf = v => (typeof window.nameCanon === 'function' ? window.nameCanon('customer', v) : v) || v;   // 同業者の名前が変わっていても代表名で出す
  // 取引のかたち（この見積だけ・deal-via.js）。viaRaw＝見積の隠し項目 qf-via の値（無ければマスターの経由どおり）
  function _viaInfo(customer, viaRaw) {
    if (typeof window.quoteViaOf === 'function') return window.quoteViaOf({ 'qf-via': viaRaw || '' }, customer);
    const rec = customer && typeof window.mdGetCanon === 'function' ? window.mdGetCanon('customer', String(customer).trim()) : null;
    const d = rec && rec.details;
    return d && d.via ? { k: 'via', v: nameCanonOrSelf(d.via), o: false, src: 'master' } : null;
  }
  function _custDealChip(customer, viaRaw) {
    const name = String(customer == null ? '' : customer).trim();
    if (!name || typeof window.mdGetCanon !== 'function') return '';
    const rec = window.mdGetCanon('customer', name);
    const d = rec && rec.details;
    const def = d && _DEAL_CHIPS[d.dealType];
    const vi = _viaInfo(name, viaRaw);
    const offer = vi && vi.o ? '<span class="cloud-via-offer" title="お客様から直接取引の打診があります（まだ決まっていません）">💬</span>' : '';
    if (!def) return offer;
    const via = typeof window.quoteViaTitle === 'function' ? window.quoteViaTitle(vi) : (d.via ? '／経由：' + (nameCanonOrSelf(d.via)) : '');   // 同業者の先のお客様なら経由先も添える
    return '<span class="cloud-deal cloud-deal--' + def.k + '" title="取引形態：' + escHtml(d.dealType + via) + '">' +
      def.ico + ' ' + def.lbl + '</span>' + offer;
  }
  window.quoteCustomerDealChip = _custDealChip;
  // 案件カード（詳細表示）の左ブロック：お客様・取引形態の札・担当者・経由する同業者（Design 21「C-3」）。色は取引形態ごと（data-deal）
  function _cc3Left(customer, personH, viaRaw) {
    const name = String(customer == null ? '' : customer).trim();
    const rec = name && typeof window.mdGetCanon === 'function' ? window.mdGetCanon('customer', name) : null;
    const d = rec && rec.details;
    const def = d && _DEAL_CHIPS[d.dealType];
    const vi = name ? _viaInfo(name, viaRaw) : null;
    return '<div class="cc3-left"' + (def ? ' data-deal="' + def.k + '"' : '') + '>' +
      '<span class="cc3-lbl">' + (def ? '<span class="cc3-kind" title="取引形態：' + escHtml(d.dealType) + '">' + escHtml(def.lbl) + '</span>' : '') +
        (name && typeof window.customerCardBtnHtml === 'function' ? window.customerCardBtnHtml(name, 'cc3-card-btn') : '') + '</span>' +
      (name ? (rec
        ? '<b class="cc3-cust is-link" role="button" tabindex="0" title="' + escHtml(name) + '（クリックでお客様の詳細）" onclick="event.stopPropagation();dashShowCustomerDetail(\'' + encodeURIComponent(name).replace(/'/g, '%27') + '\')" onkeydown="if(event.key===\'Enter\'){event.preventDefault();this.click();}">' + escHtml(name) + '</b>'
        : '<b class="cc3-cust" title="' + escHtml(name) + '">' + escHtml(name) + '</b>' + _custRegHtml(name))
        : '<b class="cc3-cust is-empty">（お客様未入力）</b>') +
      (personH ? '<span class="cc3-person" title="' + escHtml(personH) + '">' + escHtml(personH) + '</span>' : '<span class="cc3-person is-empty">（担当者なし）</span>') +
      (vi ? (typeof window.quoteViaLineHtml === 'function' ? window.quoteViaLineHtml(vi)
        : '<span class="cc3-via" title="経由する同業者：' + escHtml(vi.v) + '">↳ 経由：' + escHtml(vi.v) + '</span>') : '') +
    '</div>';
  }
  // 作業者の 1 行：作成者と更新した人（editors＝新しい順・最大 20 名）を全員並べる。丸いアイコン＋名前＋作成／更新（自分は「あなた」）
  function _cc3Who(r, lockedBy) {
    const me = (_cloudUser && _cloudUser.email) || '';
    const people = [], idx = {};
    const add = (email, role) => {
      if (!email) return;
      if (!(email in idx)) { idx[email] = people.length; people.push({ email, roles: [] }); }
      if (!people[idx[email]].roles.includes(role)) people[idx[email]].roles.push(role);
    };
    add(r.created_by, '作成');
    _editorsOf(r).forEach(e => { if (e.email !== r.created_by) add(e.email, '更新'); });   // 名前ごとにラベルは 1 つだけ（作成者が更新もしていれば「作成」のみ）
    const flw = _followChipHtml(r, lockedBy);
    if (!people.length && !flw) return '';
    return '<div class="cc3-who">' + flw + (people.length ? '<span class="cc3-who-l">作業者</span>' : '') + people.map(p => {
      const nm = _nameFor(p.email) || p.email, a = _avatarFor(p.email, nm);
      return '<span class="cc3-p' + (p.email === me ? ' is-me' : '') + '" title="' + escHtml(p.email + (p.email === me ? '（あなた）' : '')) + '"><span class="cc3-av" style="background:' + a.color + '">' + escHtml(a.label || '?') + '</span>' +
        '<b>' + escHtml(nm) + '</b><small>' + escHtml(p.roles[0]) + '</small></span>';
    }).join('') + '</div>';
  }
  // お客様名。マスターに登録済みなら押せるボタンにし、押すとその場でお客様詳細（担当者・連絡先・取引形態・添付など）を
  // 読み取り専用のポップアップで開く（見積タブの「詳細」ボタンと同じ mdShowDetailPopup）。未登録は従来どおり文字のまま。
  // マスターに無いお客様名の横に出す「マスター登録」のショートカット（登録済み・別名で入力・読み込み前・未ログインは出さない）。
  // 承認制で申請済みなら「申請中」の印だけ。押すと、種別＝お客様・名前入りの登録モーダル（stats.js statsOpenRegister）をその場で開く
  function _custRegHtml(name) {
    if (!name || !_cloudUser || typeof window.statsMasterState !== 'function' || typeof window.statsOpenRegister !== 'function') return '';
    const canon = typeof window.nameCanon === 'function' ? (window.nameCanon('customer', name) || name) : name;
    if (canon !== name) return '';   // 別名として登録済み
    const st = window.statsMasterState('customer', name);
    if (st === 'pending') return '<span class="cust-reg-pend" title="マスター登録を申請済みです（管理者の承認待ち）">📨 申請中</span>';
    if (st !== 'none') return '';
    const req = typeof window.statsIsApprovalOn === 'function' && window.statsIsApprovalOn();
    return '<button type="button" class="cust-reg-btn" onclick="event.stopPropagation();statsOpenRegister(\'customer\',decodeURIComponent(\'' + encodeURIComponent(name).replace(/'/g, '%27') + '\'))" ' +
      'title="このお客様はマスターに未登録です。' + (req ? '登録を申請します（管理者の承認でマスターになります）' : 'マスター登録の画面を開きます') + '">' + (req ? '📨 マスター申請' : '＋ マスター登録') + '</button>';
  }
  function _custNameHtml(customer) {
    const name = String(customer == null ? '' : customer).trim();
    if (!name) return '';
    const has = typeof window.mdGetCanon === 'function' && window.mdGetCanon('customer', name);
    if (!has) return escHtml(name) + _custRegHtml(name);
    return '<button type="button" class="cloud-cust-link" onclick="event.stopPropagation();dashShowCustomerDetail(\'' + encodeURIComponent(name).replace(/'/g, '%27') + '\')" ' +
      'title="お客様の詳細を見る（担当者・連絡先・取引形態・添付など）">' + escHtml(name) + '</button>';
  }
  window.quoteCustomerNameHtml = _custNameHtml;
  window.dashShowCustomerDetail = function (enc) {
    if (typeof window.mdShowDetailPopup === 'function') window.mdShowDetailPopup('customer', decodeURIComponent(enc));
  };
  // マスターが後から読み込まれたとき、取引形態の印を出すために一覧だけ描き直す（見積タブ初期化の mdLoadCloud 完了後に呼ぶ）
  window.cloudRefreshDashList = function () { if (_cloudRows && _cloudRows.length) _applyCloudFilter(); };

  // 📩 未取込（自由入力で保管した原文のうち、まだ表に取り込んでいないもの＝配列・無ければ null）。判定は email-import.js の eiPendingOf
  function _pendingImport(r) { return (r && r.data && typeof window.eiPendingOf === 'function') ? window.eiPendingOf(r.data) : null; }
  function _mmdd(dateStr) {
    var d = new Date(dateStr); if (isNaN(d.getTime())) return escHtml(dateStr);
    return (d.getMonth() + 1) + '/' + d.getDate();
  }
  // フォローの緊急度レベル（期限との差）。due 未設定は 'none'
  function _followLevel(pf) {
    if (!pf || !pf.due) return 'none';
    var d = new Date(pf.due); if (isNaN(d.getTime())) return 'none';
    var days = Math.round((d.getTime() - _todayStart()) / 86400000);
    if (days < 0)  return 'over';
    if (days === 0) return 'today';
    if (days <= 3)  return 'soon';
    return 'ok';
  }
  // フォロー設定/編集のUI（カードのバッジ領域に出す）。編集中はインライン入力を出す。
  function _followControl(r, idAttr, lockedBy) {
    const pf = _priceFollow(r);
    if (_followEditId === r.id && !lockedBy) {
      const due = (pf && pf.due) || '';
      const note = (pf && pf.note) || '';
      return '<div class="cloud-follow-edit" data-fid="' + escHtml(r.id) + '" onclick="event.stopPropagation()">' +
        '<span class="cloud-follow-edit-lbl">🔔 次回確認日</span>' +
        '<input type="date" class="cloud-follow-date" value="' + escHtml(due) + '">' +
        '<input type="text" class="cloud-follow-note" placeholder="メモ（任意。例：船社回答待ち）" value="' + escHtml(note) + '">' +
        '<button type="button" class="cloud-follow-save" onclick="cloudSaveFollow(\'' + idAttr + '\')">保存</button>' +
        (pf ? '<button type="button" class="cloud-follow-clear" onclick="cloudClearFollow(\'' + idAttr + '\')">更新済み（解除）</button>' : '') +
        '<button type="button" class="cloud-follow-cancel" onclick="cloudCancelFollowEdit()">✕</button>' +
      '</div>';
    }
    if (pf) {
      const lvl = _followLevel(pf);
      let txt;
      if (lvl === 'over')  txt = '料金更新 期限超過';
      else if (lvl === 'today') txt = '料金更新 本日';
      else if (lvl === 'soon')  txt = '料金更新 〜' + _mmdd(pf.due);
      else if (lvl === 'ok')    txt = '料金更新 〜' + _mmdd(pf.due);
      else txt = '料金更新フォロー';
      const tip = '最新料金が出たら更新（クリックで編集・解除）' + (pf.due ? '／次回確認：' + escHtml(pf.due) : '') + (pf.note ? '／' + escHtml(pf.note) : '');
      return '<button type="button" class="cloud-follow cloud-follow--' + lvl + '" ' +
        (lockedBy ? '' : 'onclick="event.stopPropagation();cloudEditFollow(\'' + idAttr + '\')" ') +
        'title="' + tip + '">🔔 ' + escHtml(txt) + '</button>';
    }
    // 未設定：控えめな設定ボタン
    if (lockedBy) return '';
    return '<button type="button" class="cloud-follow-set" onclick="event.stopPropagation();cloudEditFollow(\'' + idAttr + '\')" ' +
      'title="最新料金が出たら更新したい案件としてフォロー登録">🔔 料金フォロー</button>';
  }

  // 役割ラベル＝費用行のカテゴリ（CATEGORIES の value → 短縮ラベル）
  const _SUBCON_ROLE = {
    'domestic':'国内作業', 'export-local':'輸出ローカル', 'ocean':'海上', 'air':'航空',
    'surcharge':'サーチャージ', 'import-local':'輸入ローカル', 'overseas':'海外作業',
    'customs-export':'通関(輸出)', 'customs-import':'通関(輸入)', 'insurance':'保険', 'other':'その他',
  };
  // 見積データ（gatherAllData 形式）の費用行から、サブコン名ごとに役割（カテゴリ）を1つ割り当てて配列化
  function _extractSubcons(data) {
    const rows = (data && data.rows) || [];
    const order = [], map = {};
    rows.forEach(r => {
      if (!r || r._type !== 'data' || !Array.isArray(r.cells)) return;
      const cat = (r.cells[1] || '').trim();   // ROW_CELL_FIELDS[0] = 'cat'
      const sv  = (r.cells[2] || '').trim();   // ROW_CELL_FIELDS[1] = 'sv'（サブコン）
      if (!sv) return;
      if (!map[sv]) { map[sv] = { name: sv, role: _SUBCON_ROLE[cat] || '' }; order.push(sv); }
      else if (!map[sv].role && _SUBCON_ROLE[cat]) map[sv].role = _SUBCON_ROLE[cat];
    });
    return order.map(k => map[k]);
  }
  // ブラウザ保存（ui.js renderPresetList）からも共通利用する
  window.quoteExtractSubcons = _extractSubcons;

  // 新しい見積を始める入口（かんたん表示）：案件の先頭の点線カード／0 件のときの案内。どちらも qpNewQuoteChoose()（新規見積の入口＝js/quote/new-quote-chooser.js）を呼ぶだけ
  function _newCaseCardHtml() {
    return '<button type="button" class="qpd-newcard" onclick="qpNewQuoteChoose()">'
      + '<span class="qpd-newcard-plus" aria-hidden="true">＋</span>'
      + '<span class="qpd-newcard-text"><b>新しい見積を作る</b><small>お客様名とご担当者を入れるところから始めます</small></span></button>';
  }
  function _newCaseWelcomeHtml() {
    const steps = ['条件', '貨物', '費用', '出力'].map((t, i) => '<span class="qpd-welcome-step"><i>' + (i + 1) + '</i>' + t + '</span>').join('');
    return '<div class="qpd-welcome">'
      + '<h3>最初の見積を作ってみましょう</h3>'
      + '<p>お客様の名前と担当者を入れるところから始まります。あとからいつでも直せるので、まずは1件作ってみてください。</p>'
      + '<div class="qpd-welcome-steps">' + steps + '</div>'
      + '<button type="button" class="qpd-welcome-btn" onclick="qpNewQuoteChoose()"><span aria-hidden="true">＋</span>新しい見積を作る</button>'
      + '<small>メールの文面を貼って始めたい場合は、右上の「自由入力で保管」から。</small>'
      + '</div>';
  }

  function _renderCloudList(rows) {
    // チーム共有モーダルの一覧と、ダッシュボードの一覧の両方へ描画
    const wraps = [document.getElementById('cloudPresetListWrap'), document.getElementById('qpdListWrap')].filter(Boolean);
    if (!wraps.length) return;
    let html;
    if (!_cloudRows.length) {
      html = '<div class="preset-empty">共有案件はまだありません<br>'
        + '<small style="color:#9bb;">「新しい見積を作る」から保存できます</small></div>';
      // かんたん表示のダッシュボードは、0 件のとき「ここから始める」の大きな案内を出す（モーダルは従来の文言のまま）
      wraps.forEach(w => { w.innerHTML = (w.id === 'qpdListWrap') ? _newCaseWelcomeHtml() : html; });
      return;
    }
    if (!rows.length) {
      html = '<div class="preset-empty">条件に合う案件がありません<br>'
        + '<small style="color:#9bb;">検索語・ステータスを変えてください</small></div>';
      wraps.forEach(w => w.innerHTML = html);
      return;
    }
    // 1 案件カードの HTML を組み立てる（モーダル一覧・ダッシュボードの両方から使う）
    // simpleDash: ダッシュボード（#qpdListWrap）の「かんたん表示」用。チーム共有モーダルは常に従来の見た目。
    function _cloudCardHtml(r, simpleDash) {
      const sd = simpleDash === true && window.uiIsSimple && window.uiIsSimple();
      const ts = _tsLabel(r) ?? (r.updated_at
        ? new Date(r.updated_at).toLocaleString('ja-JP',
            { month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' })
        : '');
      const status = r.status || CLOUD_STATUS_DEFAULT;
      const updWho = _nameFor(r.owner_email);
      const crtWho = _nameFor(r.created_by);
      // 最終更新者以外に何名が触ったか（＋N バッジ用）
      const edOthers = _editorsOf(r).filter(e => e.email !== r.owner_email).length;
      const whoDd =
        '<span class="cloud-card-crt" title="作成者">👤 ' + escHtml(crtWho || '—') +
          (window.adminCreatorEditBtn ? window.adminCreatorEditBtn(r.id) : '') + '</span>' +   // 管理者の一時機能（admin-creator-edit.js）
        '<span class="cloud-card-upd" title="' + escHtml(_whoTitle(r)) + '">✏️ ' + escHtml(updWho || '—') +
          (edOthers > 0 ? '<span class="cloud-card-edn" title="ほかに ' + edOthers + ' 名が更新">+' + edOthers + '</span>' : '') +
        '</span>';
      const idAttr = encodeURIComponent(r.id);
      const lockedBy = _lockedByOther(r);   // 他メンバーが編集ロック中なら そのemail

      // 表示はブラウザ保存（renderPresetList）と同じく案件 data から算出する
      const m = (window.quotePresetMeta && r.data) ? window.quotePresetMeta({ data: r.data }) : null;
      const pol     = m ? m.pol       : r.pol;
      const pod     = m ? m.pod       : r.pod;
      const carrier = m ? m.carrier   : r.carrier;
      const inco    = _rowInco(r);   // 案が複数あるときは全部の案（「／」区切り）
      const mode    = _rowMode(r);
      const customer = m ? m.customer : r.customer;
      const person   = m ? m.person   : r.person;
      const subcons  = (m && Array.isArray(m.subcons)) ? m.subcons : (Array.isArray(r.subcons) ? r.subcons : []);

      const routeMeta = m || { pol, pod, routes: [] };
      const route = (window.quoteRouteHtml)
        ? window.quoteRouteHtml(routeMeta, 'cloud-kv-arrow')
        : ((pol || pod) ? [pol, pod].filter(Boolean).map(escHtml).join(' <span class="cloud-kv-arrow">→</span> ') : '');
      const condHtml =
        caseCondList(inco).filter(v => v !== '設定なし').map(v => '<span class="cloud-tag cloud-tag-inco">' + escHtml(String(v).split('（')[0]) + '</span>').join('') +
        caseCondList(mode).map(v => '<span class="cloud-tag cloud-tag-mode" data-m="' + (/航空|AIR/i.test(v) ? 'air' : /陸|トラック|TRUCK/i.test(v) ? 'land' : 'sea') + '">' + escHtml(v) + '</span>').join('');
      const personH = person && (window.formatPersonWithHonorific ? window.formatPersonWithHonorific(person) : person);
      const custDd = _custDealChip(customer, m && m.viaRaw) + [customer && _custNameHtml(customer), personH && escHtml(personH)].filter(Boolean).join('・');
      const titleText = (m && m.ref) ? m.ref : r.name;   // 見出しは仮REF#のみ（顧客/担当は下に別掲）
      const memoLine  = (m && m.memo) ? m.memo : '';
      // 締切バッジ（締切超過／締切まで）は下書き中の案件のみ表示。提出済み以降は締切が無意味なため出さない
      const isDraftStatus = _normalizeStatus(status) === '下書き中';
      const dueBadge    = isDraftStatus ? _dueBadge(m && m.due) : '';
      const recvBadge   = _receivedBadge(m && m.received);
      const remindBadge = isDraftStatus ? _remindBadge(r.data) : '';
      // 保留放置の自動復帰を個別に止める/再開するトグル。「保留」中、または直前に自動復帰
      // させられた（remindBadge が出ている）案件でだけ意味を持つため、そのときだけ出す。
      const holdOff     = !!(r.data && r.data.holdReminderOff);
      const holdToggle  = (_normalizeStatus(status) === '保留' || remindBadge)
        ? '<button type="button" class="cloud-hold-toggle' + (holdOff ? ' is-off' : '') + '" ' +
          'onclick="event.stopPropagation();cloudToggleHoldReminder(\'' + idAttr + '\',' + (!holdOff) + ')" ' +
          'title="' + (holdOff
            ? 'この案件は保留のまま放置してもリマインドしません。クリックでリマインドを再開'
            : HOLD_STALE_DAYS + '日間動きが無いと自動的に下書きへ戻ります。クリックでこの案件だけリマインドを止める') + '">' +
          (holdOff ? '🔕 リマインド停止中' : '🔔 リマインド止める') + '</button>'
        : '';
      // 🔔 料金更新フォロー（暫定提示→最新料金が出たら更新）。どのステータスでも付けられる
      const followCtl   = _followControl(r, idAttr, lockedBy);
      // かんたん表示の見出し：メモ1行目 → ルート → REF#（「（無題）」とは出さない）
      const _rt0 = (routeMeta.routes && routeMeta.routes[0]) || { pol: pol, pod: pod };
      const _routePlain = [(_rt0.pol || '').trim(), (_rt0.pod || '').trim()].filter(Boolean).join(' → ');
      const headline = memoLine || _routePlain || titleText;
      const pendBadge   = _pendingImport(r)
        ? '<button type="button" class="cloud-pend-badge" onclick="event.stopPropagation();cloudOpenPendingImport(\'' + idAttr + '\')" ' +
          'title="自由入力で保管したまま、まだ表に取り込んでいない原文があります。クリックで案件を開いて取り込みます">📩 未取込 ' + _pendingImport(r).length + '件 · 取り込む</button>'
        : '';
      const prioRow     = (pendBadge || dueBadge || recvBadge || remindBadge || holdToggle || followCtl) ? '<div class="cloud-card-prio">' + pendBadge + dueBadge + recvBadge + remindBadge + holdToggle + followCtl + '</div>' : '';

      // サブコン（役割ラベル付き・5件目以降は +N）
      const subShown = subcons.slice(0, 4);
      const subMore  = subcons.length - subShown.length;
      const subHtml = subShown.map(s =>
        '<span class="cloud-sc-item">' +
          (s.role ? '<span class="cloud-sc-role">' + escHtml(s.role) + '</span>' : '') +
          '<span class="cloud-sc-name">' + escHtml(s.name) + '</span>' +
        '</span>').join('') + (subMore > 0 ? '<span class="cloud-sc-more">+' + subMore + '</span>' : '');

      // ステータスは一覧上でそのまま変更できる（開かずに進捗を更新できるように）
      const statusBadge = _statusSelect(idAttr, status, lockedBy);

      // 同時編集（Presence）：他メンバーが開いていれば「作業中」を名前入りで表示
      const others = _presenceOthers(r.id);
      const editBadge = others.length
        ? '<div class="cloud-card-editing" title="他のメンバーがこの案件を開いています">' +
            '<span class="cloud-editing-dot"></span>' +
            '<span class="cloud-editing-text">🔒 <b>' + escHtml(others.join('、')) + '</b> さんが作業中です</span>' +
          '</div>'
        : '';

      var progressHtml = (window.quoteProgressBarHtml && r.data) ? window.quoteProgressBarHtml(r.data) : '';
      const cf = r.data && r.data.copiedFrom;
      const origId = cf && cf.id;
      const origExists = origId && _cloudRows.some(row => row.id === origId);
      const cfRefBadge = (cf && cf.ref) ? ' <span class="preset-cf-ref">(' + escHtml(cf.ref) + ')</span>' : '';
      // 世代：オリジナル=1・最初のコピー=2・コピーのコピー=3…。旧データ（gen 無し）は表示しない。
      // 世代バッジは「この案件自身」の世代なので、コピー元の行ではなく自分のREF#の横に出す
      // （コピー元の行に付けると、コピー元が○代目のように読めてしまうため）
      const selfGenBadge = (cf && cf.gen) ? '<span class="preset-cf-gen preset-cf-gen--self" title="この案件は、オリジナルから数えて' + cf.gen + '代目です（コピー元は ' + (cf.gen - 1) + '代目）">' + cf.gen + '代目</span>' : '';
      // ルート（一番最初のオリジナル）。3代目以降で、直近のコピー元と別人物のときだけ追加表示する。
      const root = cf && cf.root;
      const rootExists = !!(root && root.id && _cloudRows.some(row => row.id === root.id));
      const rootHtml = (root && cf.gen > 2)
        ? '<div class="cloud-copied-from cloud-copied-from--root">🌱 オリジナル：<span class="cloud-cf-name">' + escHtml(root.name || '不明') +
            (root.ref ? ' <span class="preset-cf-ref">(' + escHtml(root.ref) + ')</span>' : '') + '</span>' +
            (rootExists ? ' <button class="btn-cf-preview" onclick="cloudPreviewPreset(\'' + encodeURIComponent(root.id) + '\')" title="オリジナルをプレビュー">プレビュー</button>' : '') +
          '</div>'
        : '';
      const copiedFromHtml = cf
        ? '<div class="cloud-copied-from">📋 コピー元：<span class="cloud-cf-name">' + escHtml(cf.name || '不明') + cfRefBadge + '</span>' +
          (origExists ? ' <button class="btn-cf-preview" onclick="cloudPreviewPreset(\'' + encodeURIComponent(origId) + '\')" title="コピー元をプレビュー">プレビュー</button>' : '') +
          '</div>' + rootHtml
        : '';

      // 🔗 関連案件（ダッシュボードのみ）。表示中カードのリンクを _loadDashLinks が一括取得して埋める。
      // 関連が無いカードは空divのまま（CSS の :empty で非表示）＝一覧を汚さない。
      const linksSection = '<div class="cloud-card-links" data-lid="' + escHtml(r.id) + '">' +
        (r.id in _dashLinkCache ? _dashLinksInnerHtml(r.id, _dashLinkCache[r.id]) : '') + '</div>';
      // この案件が他のメイン案件のサブのとき、カード上部に「↳ サブ／メイン：○○」を出す（関連が読み込まれたら埋まる）
      const parentLine = '<div class="cloud-card-parentline" data-pid="' + escHtml(r.id) + '">' +
        (r.id in _dashLinkCache ? _dashParentLineHtml(r.id, _dashLinkCache[r.id]) : '') + '</div>';

      // 💬 申し送り（ダッシュボードのみ表示・CSS で制御）。既定で展開表示。
      // 一括取得済み（_dashChatCache）ならスレッド本文をその場で描画（追加クエリなし）、
      // 未取得なら「読み込み中…」を出し _loadDashChatSummaries が後追いで埋める。
      const _chatC = _dashChatCache[r.id];
      const _chatLoaded = _chatC && Array.isArray(_chatC.rows);
      const _chatListHtml = _chatLoaded ? _cardThreadHtml(_chatC.rows) : '<span class="cp-chat-loading">読み込み中…</span>';
      const chatFooter =
        '<div class="cloud-card-chat' + (_chatC && _chatC.count ? ' ccc-has' : '') + '" data-cid="' + escHtml(r.id) + '"' + (_chatLoaded ? ' data-loaded="1"' : '') + '>' +
          '<button type="button" class="ccc-toggle" onclick="dashToggleCardChat(this)">' +
            '<span class="ccc-ico">💬</span>' +
            '<span class="onew-chip" data-onew="q:' + escHtml(r.id) + '" hidden></span>' +
            '<span class="ccc-count">' + (_chatC && _chatC.count ? '申し送り ' + (_chatC.count - (_chatC.mails || 0)) + (_chatC.mails ? ' ・ ✉ ' + _chatC.mails : '') : '申し送り') + '</span>' +
            '<span class="ccc-preview">' + (_chatC ? escHtml(_chatC.count ? _truncateChat(_chatC.body, 28) : '（まだありません）') : '') + '</span>' +
            '<span class="ccc-caret">▾</span>' +
          '</button>' +
          // 💬 メールが届いている見積は、カードからすぐチャットの画面を開ける（2026-12・入り口を分かりやすく）
          '<button type="button" class="ccc-chat-open" data-omc="open" data-t="q:' + escHtml(r.id) + '" data-title="' + escHtml(r.name || '') + '" title="この見積のメールとチャットを開く"' + (_chatC && _chatC.mails ? '' : ' hidden') + '>💬 チャット ' + (_chatC && _chatC.mails ? _chatC.count : '') + ' ›</button>' +
          (window.OpsRally ? window.OpsRally.slotHtml('q:' + r.id, 'ccc-rally') : '') +   // 🔁 メールのラリー数（ops-rally.js・2026-12 案件の重みの目安）
          '<div class="ccc-panel" hidden>' +
            '<div class="ccc-panelbar"><button type="button" class="ccc-expand" onclick="event.stopPropagation();dashExpandCardChat(this)" title="申し送りを大きく表示">⤢ 拡大</button></div>' +
            '<div class="ccc-mailstrip"></div>' +
            '<div class="ccc-compose">' +   // 新しい順（最新が上）なので、書く欄は一覧の上
              '<input type="text" class="ccc-input" placeholder="申し送りを入力…" onkeydown="dashCardChatKey(event,this)">' +
              '<button type="button" class="ccc-send" onclick="dashPostCardComment(this)">送信</button>' +
            '</div>' +
            '<div class="ccc-list">' + _chatListHtml + '</div>' +
          '</div>' +
        '</div>';

      // 🔖 関連番号・メール件名：管理番号の直下にツリー表示（クリックでその値をコピー。メーラーでの検索用）
      const relRowHtml = (m && Array.isArray(m.related) && m.related.length)
        ? '<div class="cloud-ref-tree">' + m.related.map(e =>
            '<button type="button" class="cloud-ref-tree-line" data-v="' + escHtml(e.v) + '" ' +
              'onclick="event.stopPropagation();copyRelValue(this)" title="クリックでコピー">' +
              '<span class="cloud-ref-tree-br">|_</span> ' + escHtml(e.v) + '</button>'
          ).join('') + '</div>'
        : '';

      // 🏷️ 案件タグ（ダッシュボードから直接追加/削除できる）
      const rowTags = Array.isArray(r.tags) ? r.tags : [];
      const tagsRowHtml =
        '<div class="cloud-preset-tags">' +
          rowTags.map((t, ti) =>
            '<span class="cloud-tag-chip' + (_isUrgentTag(t) ? ' is-urgent' : '') + (!_isUrgentTag(t) && rowTags.filter(x => !_isUrgentTag(x)).indexOf(t) >= 3 ? ' cc3-tag-x' : '') + '">' + (_isUrgentTag(t) ? '🚨 ' : '🏷️ ') + escHtml(t) +
              '<button type="button" onclick="event.stopPropagation();cloudRemoveTag(\'' + idAttr + '\',' + ti + ')" title="このタグを外す">×</button>' +
            '</span>'
          ).join('') +
          (rowTags.filter(x => !_isUrgentTag(x)).length > 3 ? '<button type="button" class="cc3-tag-more" onclick="event.stopPropagation();cc3ToggleTags(this)" data-n="' + (rowTags.filter(x => !_isUrgentTag(x)).length - 3) + '">+' + (rowTags.filter(x => !_isUrgentTag(x)).length - 3) + '</button>' : '') +
          '<button type="button" class="cloud-tag-add-btn" onclick="event.stopPropagation();cloudAddTag(\'' + idAttr + '\')" title="タグを追加">＋ タグ</button>' +
        '</div>';
      // 🚨 緊急は 1 行目の札に出す（外す操作はここ 1 か所）
      const _urgIdx = rowTags.findIndex(_isUrgentTag);
      const urgentPill = _urgIdx >= 0
        ? '<button type="button" class="cc3-urgent" onclick="event.stopPropagation();cc3RemoveUrgent(\'' + idAttr + '\',' + _urgIdx + ')" title="緊急の印を外す">🚨 ' + escHtml(String(rowTags[_urgIdx]).replace(/^🚨\s*/, '')) + ' ✕</button>' : '';
      // 主ルート 1 本（3 地点まで全部／4 地点以上は中間を省略）＋「＋N」（複数の航路があるとき）
      const _rts = (routeMeta.routes || []).filter(x => x.pol || x.pod);
      let route2 = '';
      if (_rts.length) {
        const m0 = _rts[0], via = String(m0.via || '').split(/[,、／\/→>]+/).map(x => x.trim()).filter(Boolean);
        const pts = [m0.pol].concat(via, [m0.pod]).filter(Boolean);
        const shown = pts.length <= 3 ? pts : [pts[0], '…（経由 ' + (pts.length - 2) + '）', pts[pts.length - 1]];
        route2 = '<dd data-kv="route2" class="cc3-route2"><b>' + shown.map(escHtml).join(' <span class="cloud-kv-arrow">→</span> ') + '</b>' +
          (m0.carrier ? ' <span class="cc3-rt-car">🚢 ' + escHtml(m0.carrier) + '</span>' : '') +
          (m0.plan ? ' <span class="cc3-rt-plan' + (m0.adopt ? ' is-' + m0.adopt : '') + '" title="ルート案">' + escHtml(m0.plan) + (m0.adopt === 'adopt' ? ' ✓' : m0.adopt === 'reject' ? ' ✕' : '') + '</span>' : '') +
          (_rts.length > 1 ? ' <button type="button" class="cc3-rt-more" onclick="event.stopPropagation();cc3ShowRoutes(\'' + idAttr + '\',this)" title="ほかの航路を見る">＋' + (_rts.length - 1) + ' ルート</button>' : '') + '</dd>';
      }

      const linkChk = _cloudLinkMode
        ? '<input type="checkbox" class="cloud-link-chk" onclick="event.stopPropagation();cloudToggleLinkSel(\'' + idAttr + '\')"' +
            (_cloudLinkSel.has(r.id) ? ' checked' : '') + ' title="この案件を選択して他の案件と関連付ける">'
        : '';
      return '' +
        '<div class="cloud-card cloud-card-labeled' + (others.length ? ' is-editing' : '') + (_cloudLinkMode ? ' cloud-card--linkmode' : '') + (_isUrgent(r) ? ' is-urgent' : '') + _waitCls(r) +
          (_isOldFmt(r) ? ' is-oldfmt' : '') +   // 📜 旧フォーマットは古い紙の見た目（css/old-quote-look.css）
          (simpleDash ? _hierCls(r) : '') + '"' + (simpleDash ? _hierStyle(r) : '') + '>' +
          _crownHtml(r) +
          '<div class="cloud-card-main">' +
          '<div class="cc3-title' + (memoLine ? '' : ' is-empty') + '" title="' + escHtml(memoLine || '（案件名なし）') + '">' + (typeof window.casePrioMark === 'function' ? window.casePrioMark(r.id) : '') + escHtml(memoLine || '（案件名なし）') + '</div>' +
          _cc3Left(customer, personH, m && m.viaRaw) +
          '<div class="cloud-card-row1">' +
            linkChk +
            statusBadge +
            '<span class="cloud-card-name" title="' + escHtml(r.name) + '">' + escHtml(titleText) + selfGenBadge + '</span>' +
            '<button class="btn-ref-copy" data-ref="' + escHtml(titleText) + '" onclick="copyRefNumber(this.dataset.ref,this)" title="管理番号をコピー（&quot;番号&quot;形式）"><svg class="icon-copy" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="1" width="9" height="9" rx="1.5"/><rect x="1" y="4" width="9" height="9" rx="1.5"/></svg></button>' +
            urgentPill +
          '</div>' +
          parentLine +
          relRowHtml +
          ((window.qvCardBadge && m) ? window.qvCardBadge(r.data) : '') +
          // かんたん表示用：見出し（メモ1行目→ルート→REF#）とお客様名。詳細表示では CSS で非表示
          '<div class="cloud-card-headline" title="' + escHtml(headline) + '">' + escHtml(headline) + '</div>' +
          (custDd ? '<div class="cloud-card-cust">' + custDd + '</div>' : '') +
          prioRow +
          (memoLine ? '<div class="cloud-card-memo" title="' + escHtml(memoLine) + '">' + escHtml(memoLine) + '</div>' : '') +
          editBadge +
          progressHtml +
          '<div class="cc3-row2">' +
          '<dl class="cloud-kv">' +
            (route    ? '<dt data-kv="route">ルート</dt><dd data-kv="route">' + route + '</dd>' : '') +
            route2 +
            (condHtml ? '<dt data-kv="cond">条件</dt><dd data-kv="cond" class="cloud-kv-tags">' + condHtml + '</dd>' : '') +
            (carrier  ? '<dt data-kv="carrier">幹線</dt><dd data-kv="carrier">🚢 ' + escHtml(carrier) + '</dd>' : '') +
            (subHtml  ? '<dt data-kv="sub">サブコン</dt><dd data-kv="sub" class="cloud-kv-sub">' + subHtml + '</dd>' : '') +
            (custDd   ? '<dt data-kv="cust">お客様 / 担当</dt><dd data-kv="cust" class="cloud-kv-cust">' + custDd + '</dd>' : '') +
            '<dt data-kv="who">作成 / 更新</dt><dd data-kv="who" class="cloud-kv-who">' + whoDd + '</dd>' +
          '</dl>' +
          tagsRowHtml +
          '</div>' +
          copiedFromHtml +
          linksSection +
          _cc3Who(r, lockedBy) +
          (typeof window.helpCardHtml === 'function' ? window.helpCardHtml(r) : '') +
          (typeof window.opsCardHtml === 'function' ? window.opsCardHtml(r, lockedBy) : '') +
          // 🚢 過去の出荷記録とつながっていれば札（shipment-history.js・基幹 REF# か手でつないだもの）
          (typeof window.shpQuoteBadgeHtml === 'function' ? window.shpQuoteBadgeHtml(r) : '') +
          (sd ? '' : chatFooter) +
          '<div class="cloud-card-foot">' +
            '<span class="cloud-card-who" title="' + escHtml(_whoTitle(r)) + '">🕒 ' + ts + '</span>' +
            '<div class="cloud-card-acts">' +
              '<button class="btn-preset-preview" onclick="cloudPreviewPreset(\'' + idAttr + '\')" title="内容をプレビュー">プレビュー</button>' +
              '<button class="btn-preset-pdf" onclick="cloudPdfPreset(\'' + idAttr + '\')" title="この案件を開いて御見積書PDFを出力">📄 PDF</button>' +
              '<button class="btn-preset-load" onclick="cloudLoadPreset(\'' + idAttr + '\')"><span class="lbl-d">読込</span><span class="lbl-s">開く</span></button>' +
              '<button class="btn-preset-copy" onclick="cloudDuplicatePreset(\'' + idAttr + '\')" title="コピーして新規案件を作成">📋 コピー</button>' +
              '<button class="btn-preset-copy btn-preset-sub" onclick="cloudCreateSubPreset(\'' + idAttr + '\')" title="この案件をコピーして、サブ案件として関連付けます（この案件がメイン）">🌱 サブ作成</button>' +
              (lockedBy
                ? '<button class="btn-preset-del is-locked" disabled title="' + escHtml(_nameFor(lockedBy)) + ' さんが作業中のため削除できません">🔒</button>'
                : '<button class="btn-preset-del"  onclick="cloudDeletePreset(\'' + idAttr + '\')" title="削除（全員から消えます）">✕</button>') +
              _cardMenuHtml(idAttr, lockedBy, { hold: holdToggle ? { off: holdOff } : null, follow: (_followOn() && _isActiveCase(r)) ? { has: !!_followerOf(r), mine: _followerOf(r) === ((_cloudUser && _cloudUser.email) || '') } : null }) +
            '</div>' +
          '</div>' +
          '</div>' +
          (sd ? chatFooter : '') +
        '</div>';
    }
    // モーダル一覧：開いているときだけ全件ビルド（閉じている間の無駄な全件描画を避ける。
    // 開くと cloudOnPresetMgrOpen → cloudListPresets が改めて描画する）
    const modalWrap = document.getElementById('cloudPresetListWrap');
    const dashWrap  = document.getElementById('qpdListWrap');
    const modalOpen = document.getElementById('presetMgrModal')?.classList.contains('open');
    if (modalWrap && modalOpen) modalWrap.innerHTML = rows.map(r => _cloudCardHtml(r)).join('');
    if (dashWrap) {
      _dashFilteredRows = rows;                       // 追加読み込み用に保持（絞り込み済み・ソート済み全件）
      const weekMode = _cloudView === 'week' && typeof window.qwkRender === 'function';
      dashWrap.classList.toggle('qpd-list--week', weekMode);
      if (weekMode) {                                 // 📅 週：絞り込み済みの全件から、日付のある見積を 7 日に並べる（js/quote/quote-week.js）
        dashWrap.classList.remove('qpd-list--rows', 'qpd-list--simple');
        dashWrap.innerHTML = window.qwkRender(rows, { followerOf: _followerOf, nameFor: _nameFor });
        return;
      }
      const listMode = _cloudView === 'list';
      let nShown = _dashLimit;                        // 上位 _dashLimit 件だけ描画（ただし家族は途中で切らない＝サブはメインの続きまで出す）
      while (nShown < rows.length && (_dashDepth.get(rows[nShown].id) || 0) > 0) nShown++;
      const shown  = rows.slice(0, nShown);
      _dashShownIds = new Set(shown.map(r => r.id));
      const remain = rows.length - shown.length;
      const moreBtn = remain > 0
        ? '<button type="button" class="qpd-load-more" onclick="qpdLoadMore()">さらに読み込む（残り ' + remain + ' 件）</button>'
        : '';
      dashWrap.classList.toggle('qpd-list--rows', listMode);
      const simpleList = !!(window.uiIsSimple && window.uiIsSimple());   // かんたん表示：7列（状態／案件名／お客様／ルート／更新日／開く／⋯）
      dashWrap.classList.toggle('qpd-list--simple', simpleList);
      dashWrap.innerHTML = listMode
        ? (_newCaseCardHtml() + '<div class="qpd-rows-head' + (simpleList ? ' qpd-rows-head--simple' : '') + (_cloudLinkMode ? ' qpd-row--linkmode' : '') + '">' +
              (_cloudLinkMode ? '<span></span>' : '') +
              (simpleList
                ? '<span>状態</span><span>案件名</span><span>お客様</span><span>ルート</span><span>更新日</span><span></span><span></span></div>'
                : '<span>状態</span><span>見積番号</span><span>お客様 / 担当</span><span>作業者</span><span>更新</span><span></span></div>')
            + shown.map(r => _cloudListRow(r, simpleList)).join('') + moreBtn)
        : (_newCaseCardHtml() + shown.map(r => _cloudCardHtml(r, true)).join('') + moreBtn);
      if (!listMode) _loadDashChatSummaries(shown);   // 💬 申し送りの件数/最新は描画済みぶんだけ取得
      if (window.OpsRally) window.OpsRally.load();   // 🔁 ラリー数（読み終わるとカードの置き場を埋める）
      if (!listMode) _loadDashLinks(shown);           // 🔗 関連案件も描画済みぶんだけ一括取得
    }
  }

  // 「⋯」メニュー（かんたん表示のみ表示。項目は従来のボタンと同じ処理を呼ぶ）。開閉は js/ui-mode.js
  function _cardMenuHtml(idAttr, lockedBy, opt) {
    opt = opt || {};
    const mi = (js, label, cls, small) => '<button type="button" role="menuitem" class="cloud-menu-item' + (cls ? ' ' + cls : '') + '" onclick="uiCloseMenus();' + js + '">' + label + (small ? '<small>' + small + '</small>' : '') + '</button>';
    const sep = '<div class="cloud-menu-sep" role="separator"></div>';
    return '<span class="cloud-menu">' +
      '<button type="button" class="cloud-menu-btn" aria-label="その他の操作" aria-haspopup="menu" aria-expanded="false" onclick="event.stopPropagation();uiToggleMenu(this)">⋯</button>' +
      '<div class="cloud-menu-panel" role="menu" hidden onclick="event.stopPropagation()">' +
        mi("cloudPreviewPreset(\'" + idAttr + "\')", 'プレビュー') +
        mi("cloudPdfPreset(\'" + idAttr + "\')", 'PDF を出力') +
        mi("cloudDuplicatePreset(\'" + idAttr + "\')", 'コピーして新規作成') +
        mi("cloudCreateSubPreset(\'" + idAttr + "\')", '🌱 サブ案件を作成', '', 'この案件をコピーして、サブ案件として関連付ける') +
        sep +
        mi("cloudAddTag(\'" + idAttr + "\')", '🏷 タグを追加', 'cc3-mi') +
        (opt.hold ? mi("cloudToggleHoldReminder(\'" + idAttr + "\'," + (!opt.hold.off) + ")", opt.hold.off ? '🔔 リマインドを再開' : '🔕 リマインド止める', 'cc3-mi') : '') +
        (lockedBy ? '' : mi("cloudEditFollow(\'" + idAttr + "\')", '🔔 料金フォロー', 'cc3-mi')) +
        mi("dashOpenCardChat(\'" + idAttr + "\')", '💬 申し送りを開く', 'cc3-mi') +
        (typeof window.helpMenuHtml === 'function' ? window.helpMenuHtml(idAttr) : '') +
        (typeof window.casePrioMenuHtml === 'function' ? window.casePrioMenuHtml(idAttr) : '') +
        (opt.follow && !lockedBy ? sep + (opt.follow.mine ? '' : mi("cloudFollowMe(\'" + idAttr + "\')", opt.follow.has ? '🔁 担当を引き継ぐ' : '🙋 フォローする', 'cc3-mi')) +
          mi("cloudFollowAssign(\'" + idAttr + "\')", '👥 担当を渡す…', 'cc3-mi') +
          (opt.follow.has ? mi("cloudFollowRelease(\'" + idAttr + "\')", '🙌 フォローを外す', 'cc3-mi') : '') + sep : '') +
        mi("cloudPickPredecessor(\'" + idAttr + "\')", '🧬 代替わり元を設定…', '', '前の案件を選ぶ') +
        mi("eiOpenStoreForCard(\'" + idAttr + "\')", '📝 自由入力を追加', '', 'この案件に、提示した見積の原文を足す') +
        (lockedBy && window._myRole === 'admin' ? sep + mi("cloudAdminReleaseLock(\'" + idAttr + "\')", '🔓 強制解放（管理者）', 'cloud-menu-admin') : '') +
        sep +
        (lockedBy
          ? '<button type="button" role="menuitem" class="cloud-menu-item cloud-menu-danger is-locked" disabled>削除…<small>' + escHtml(_nameFor(lockedBy)) + ' さんが作業中のため削除できません</small></button>'
          : mi("cloudDeletePreset(\'" + idAttr + "\')", '削除…', 'cloud-menu-danger')) +
      '</div>' +
    '</span>';
  }
  window.cc3ToggleTags = function (btn) {
    const box = btn.closest('.cloud-preset-tags'); if (!box) return;
    const open = box.classList.toggle('is-open');
    btn.textContent = open ? '▲ 閉じる' : '+' + btn.dataset.n;
  };
  window.cc3RemoveUrgent = async function (idAttr, idx) {
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '緊急の印を外しますか？', lines: ['この案件の「緊急」のタグを外します。'], okLabel: '外す' }) : true;
    if (ok) cloudRemoveTag(idAttr, idx);
  };
  window.cc3ShowRoutes = function (idAttr, btn) {
    const id = decodeURIComponent(idAttr), r = _cloudRows.find(x => x.id === id); if (!r) return;
    const m = window.quotePresetMeta && r.data ? window.quotePresetMeta({ data: r.data }) : null;
    const list = ((m && m.routes) || []).filter(x => x.pol || x.pod);
    document.querySelectorAll('.cc3-rt-pop').forEach(e => e.remove());
    const pop = document.createElement('div'); pop.className = 'cc3-rt-pop'; pop.setAttribute('role', 'dialog');
    pop.innerHTML = '<div class="cc3-rt-pop-h"><b>航路（' + list.length + '）</b><button type="button" aria-label="閉じる">✕</button></div>' + list.map((x, i) =>
      '<div class="cc3-rt-row' + (i === 0 ? ' is-main' : '') + '">' + (i === 0 ? '<span class="cc3-rt-tag">表示中</span>' : '') +
      '<b>' + [x.pol].concat(String(x.via || '').split(/[,、／\/→>]+/).map(y => y.trim()).filter(Boolean), [x.pod]).filter(Boolean).map(escHtml).join(' → ') + '</b>' +
      (x.carrier ? '<span>🚢 ' + escHtml(x.carrier) + '</span>' : '') +
      (x.plan ? '<span class="cc3-rt-plan' + (x.adopt ? ' is-' + x.adopt : '') + '">' + escHtml(x.plan) + (x.adopt === 'adopt' ? ' ✓採用' : x.adopt === 'reject' ? ' ✕不採用' : '') + '</span>' : '') +
      ((x.segs || []).length ? '<span class="cc3-rt-segs" title="区間">' + x.segs.map(g => escHtml(g.mode || '—') + (g.carrier ? ':' + escHtml(g.carrier) : '') + (g.etd ? '（' + escHtml(g.etd.slice(5).replace('-', '/')) + '）' : '')).join(' ▸ ') + '</span>' : '') + '</div>').join('');
    document.body.appendChild(pop);
    const rc = btn.getBoundingClientRect();
    pop.style.top = Math.max(8, Math.min(innerHeight - pop.offsetHeight - 8, rc.bottom + 6)) + 'px'; pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, rc.left)) + 'px';
    const close = () => { pop.remove(); document.removeEventListener('click', away, true); };
    const away = e => { if (!pop.contains(e.target)) close(); };
    pop.querySelector('button').onclick = close; setTimeout(() => document.addEventListener('click', away, true), 0);
  };

  // ダッシュボード：リスト（行）表示の1行
  // 🌳 メイン／サブの印（カード・リスト共通）。深さ＝サブなら 1 以上
  function _hierCls(r) {
    const d = _dashDepth.get(r.id) || 0, k = _dashKidCount.get(r.id) || 0;
    return (d > 0 ? ' is-sub' : '') + (k > 0 ? ' has-subs' : '');
  }
  function _hierStyle(r) {
    const d = _dashDepth.get(r.id) || 0;
    return d > 0 ? ' style="--sub-depth:' + Math.min(d, 3) + '"' : '';
  }
  // リスト行の見積番号の欄に入れる印：サブ＝「↳」（メインの名前はホバーで）・メイン＝「👑 サブ N」
  function _hierListMark(r) {
    return { pre: '', post: '' };   // Design 42-7：メイン／サブの印は出さない
  }

  function _cloudListRow(r, simpleList) {
    const m = (window.quotePresetMeta && r.data) ? window.quotePresetMeta({ data: r.data }) : null;
    const title  = (m && m.ref) ? m.ref : r.name;
    const status = r.status || CLOUD_STATUS_DEFAULT;
    const cust   = (m ? m.customer : r.customer) || '';
    const person = (m ? m.person : r.person) || '';
    const who    = _nameFor(r.owner_email) || '—';
    const others = _editorsOf(r).filter(e => e.email !== r.owner_email).length;
    const ts     = _tsLabel(r) ?? _fmtWhen(r.updated_at);
    const idAttr = encodeURIComponent(r.id);
    const lockedBy = _lockedByOther(r);
    const rowClick = _cloudLinkMode
      ? "cloudToggleLinkSel('" + idAttr + "')"
      : "cloudLoadPreset('" + idAttr + "')";
    const linkChk = _cloudLinkMode
      ? '<input type="checkbox" class="cloud-link-chk qpd-row-chk" onclick="event.stopPropagation();cloudToggleLinkSel(\'' + idAttr + '\')"' +
          (_cloudLinkSel.has(r.id) ? ' checked' : '') + ' title="この案件を選択して他の案件と関連付ける">'
      : '';
    if (simpleList) {
      const mem = (m && m.memo) ? m.memo : '';
      const rt0 = (m && m.routes && m.routes[0]) || { pol: (m ? m.pol : r.pol), pod: (m ? m.pod : r.pod) };
      const routePlain = [(rt0.pol || '').trim(), (rt0.pod || '').trim()].filter(Boolean).join(' → ');
      const headline = mem || routePlain || title;
      const hm = _hierListMark(r);
      return '<div class="qpd-row qpd-row--simple' + (_cloudLinkMode ? ' qpd-row--linkmode' : '') + (_isUrgent(r) ? ' is-urgent' : '') + (_isOldFmt(r) ? ' is-oldfmt' : '') + _waitCls(r) + _hierCls(r).replace('is-sub', 'qpd-row--sub') + '"' + _hierStyle(r) + ' onclick="' + rowClick + '" title="' + (_cloudLinkMode ? 'クリックで選択' : 'クリックで開く') + '">' + _crownHtml(r) +
        linkChk +
        _statusSelect(idAttr, status, lockedBy, 'qpd-row-status') +
        '<span class="qpd-row-title">' + hm.pre + (_pendingImport(r) ? '<span class="qpd-pend-mark" title="自由入力で保管したまま、まだ表に取り込んでいない原文があります">📩 未取込 ' + _pendingImport(r).length + '件</span>' : '') + (typeof window.casePrioMark === 'function' ? window.casePrioMark(r.id) : '') + '<b class="qpd-row-headline">' + escHtml(headline) + '</b><small class="qpd-row-ref">' + escHtml(title) + '</small>' + ((m && m.ref && window.refCopyHtml) ? window.refCopyHtml(m.ref) : '') + hm.post + '</span>' +
        '<span class="qpd-row-cust">' + _custDealChip(cust, m && m.viaRaw) + _custNameHtml(cust) + (person ? ' <small>/ ' + escHtml(person) + '</small>' : '') + '</span>' +
        '<span class="qpd-row-route">' + escHtml(routePlain) + '</span>' +
        '<span class="qpd-row-ts">' + ts + '</span>' +
        '<span class="qpd-row-open" onclick="event.stopPropagation()"><button type="button" class="btn-preset-load qpd-row-open-btn" onclick="cloudLoadPreset(\'' + idAttr + '\')">開く</button></span>' +
        '<span class="qpd-row-menu" onclick="event.stopPropagation()">' + _cardMenuHtml(idAttr, lockedBy) + '</span>' +
      '</div>';
    }
    const hm = _hierListMark(r);
    return '<div class="qpd-row' + (_cloudLinkMode ? ' qpd-row--linkmode' : '') + (_isUrgent(r) ? ' is-urgent' : '') + (_isOldFmt(r) ? ' is-oldfmt' : '') + _waitCls(r) + _hierCls(r).replace('is-sub', 'qpd-row--sub') + '"' + _hierStyle(r) + ' onclick="' + rowClick + '" title="' + (_cloudLinkMode ? 'クリックで選択' : 'クリックで開く') + '">' + _crownHtml(r) +
      linkChk +
      _statusSelect(idAttr, status, lockedBy, 'qpd-row-status') +
      '<span class="qpd-row-title">' + hm.pre + (_pendingImport(r) ? '<span class="qpd-pend-mark" title="自由入力で保管したまま、まだ表に取り込んでいない原文があります">📩 未取込 ' + _pendingImport(r).length + '件</span>' : '') + (typeof window.casePrioMark === 'function' ? window.casePrioMark(r.id) : '') + escHtml(title) + hm.post + '</span>' +
      '<span class="qpd-row-cust">' + _custDealChip(cust, m && m.viaRaw) + _custNameHtml(cust) + (person ? ' <small>/ ' + escHtml(person) + '</small>' : '') + '</span>' +
      '<span class="qpd-row-who" title="' + escHtml(_whoTitle(r)) + '">' + escHtml(who) +
        (others > 0 ? '<span class="cloud-card-edn">+' + others + '</span>' : '') + '</span>' +
      '<span class="qpd-row-ts">' + ts + '</span>' +
      '<span class="qpd-row-acts" onclick="event.stopPropagation()">' +
        '<button class="qpd-row-btn" onclick="cloudPreviewPreset(\'' + idAttr + '\')" title="プレビュー">👁</button>' +
        '<button class="qpd-row-btn" onclick="cloudPdfPreset(\'' + idAttr + '\')" title="この案件を開いて御見積書PDFを出力">📄</button>' +
        '<button class="qpd-row-btn" onclick="cloudDuplicatePreset(\'' + idAttr + '\')" title="コピーして新規案件を作成">📋</button>' +
        (lockedBy
          ? '<button class="qpd-row-btn is-locked" disabled title="' + escHtml(_nameFor(lockedBy)) + ' さんが作業中">🔒</button>'
          : '<button class="qpd-row-btn" onclick="cloudDeletePreset(\'' + idAttr + '\')" title="削除">✕</button>') +
      '</span>' +
    '</div>';
  }

  // ダッシュボードの統計カード（ステータス別件数・クリックで絞り込み）
  function _renderQpdStats() {
    const box = document.getElementById('qpdStats');
    if (!box) return;
    const count = st => _cloudRows.filter(r => _normalizeStatus(r.status || CLOUD_STATUS_DEFAULT) === _normalizeStatus(st)).length;
    const card = (val, label, n, cls) =>
      '<button type="button" class="qpd-stat' + (_cloudStatusFilter === val ? ' is-active' : '') +
        (cls ? ' qpd-stat--' + cls : '') + '" onclick="cloudFilterStatus(\'' + val + '\')">' +
        '<span class="qpd-stat-n">' + n + '</span><span class="qpd-stat-l">' + escHtml(label) + '</span></button>';
    let html = card('', '全体', _cloudRows.length, 'all');
    // 「下書き中」の位置に、DRAFT_GROUP_STATUSES（下書き中＋改定中＋情報待ち）を
    // 合算した統合タイルを1枚だけ出す
    const draftGroupN = DRAFT_GROUP_STATUSES.reduce((sum, st) => sum + count(st), 0);
    html += card(DRAFT_GROUP_FILTER, '下書き中・改定中・情報待ち', draftGroupN, 'draft');
    html += CLOUD_STATUSES.filter(st => !DRAFT_GROUP_STATUSES.includes(st))
      .map(st => card(st, _statusLabel(st), count(st), _statusClass(st))).join('');
    // ✅ 完了（受注のうち進行まで済んだ案件・受注の件数にも含まれる）
    html += card(DONE_FILTER, '完了', _cloudRows.filter(r => _normalizeStatus(r.status) === '受注' && _caseDone(r)).length, 'done');
    // 🔔 料金更新フォロー（要フォロー）タイル。期限超過があれば件数を強調
    const follows = _cloudRows.filter(_priceFollow);
    if (follows.length) {
      const overdue = follows.filter(r => _followLevel(_priceFollow(r)) === 'over').length;
      const lbl = overdue ? '要フォロー（超過' + overdue + '）' : '要フォロー';
      html += '<button type="button" class="qpd-stat qpd-stat--follow' + (_cloudFollowFilter ? ' is-active' : '') +
        (overdue ? ' qpd-stat--follow-over' : '') + '" onclick="cloudToggleFollowFilter()" title="最新料金が出たら更新したい案件（料金更新フォロー）だけに絞り込み">' +
        '<span class="qpd-stat-n">🔔 ' + follows.length + '</span><span class="qpd-stat-l">' + escHtml(lbl) + '</span></button>';
    }
    // 📩 未取込（自由入力で保管・まだ表に取り込んでいない案件）タイル
    const pends = _cloudRows.filter(_pendingImport);
    if (pends.length) {
      html += '<button type="button" class="qpd-stat qpd-stat--pend' + (_cloudPendingFilter ? ' is-active' : '') +
        '" onclick="cloudTogglePendingFilter()" title="自由入力で保管したまま、まだ表に取り込んでいない案件だけに絞り込み">' +
        '<span class="qpd-stat-n">📩 ' + pends.length + '</span><span class="qpd-stat-l">未取込</span></button>';
    }
    // 📋 結果待ち（提示したまま受注・失注が決まっていない見積）をまとめて付ける窓（js/quote/result-bulk.js）
    if (typeof window.resultBulkTile === 'function') html += window.resultBulkTile(_cloudRows);
    box.innerHTML = html;
    if (typeof window.dtRefresh === 'function') window.dtRefresh();
  }

  // ---------- ダッシュボード右カラム：ランキングカードのタブ切替 ----------
  // 「お客様別」「タグ別」は別カード（縦積み）だと場所を取るため、1枚のカード内で
  // タブ切替できるようにする。データ自体は _applyCloudFilter() 経由で両方とも
  // 常に最新化されるので、ここでは表示するペインを切り替えるだけでよい。
  function qpdRankSetTab(tab) {
    document.querySelectorAll('#qpdRankCard .qpd-rank-tab').forEach(b => b.classList.toggle('is-active', b.dataset.ranktab === tab));
    document.querySelectorAll('#qpdRankCard .qpd-rank-pane').forEach(p => { p.hidden = p.id !== 'qpdRankPane-' + tab; });
    _renderActiveQpdRank();   // 検索・絞り込み中にタブを切り替えた場合に備え、表示側を最新化する
  }

  // 現在アクティブなタブのランキングだけを再計算・再描画する（負荷軽減：検索・
  // 絞り込みのたびに毎回2種類とも集計し直すのは無駄なため、見えている方だけにする）
  function _renderActiveQpdRank() {
    const activeBtn = document.querySelector('#qpdRankCard .qpd-rank-tab.is-active');
    const tab = activeBtn ? activeBtn.dataset.ranktab : 'customer';
    if (tab === 'tag') _renderQpdTagRank();
    else _renderQpdCustomerRank();
  }

  // ---------- ダッシュボード右カラム：お客様別 見積件数ランキング ----------
  // 集計対象は「お客様絞り込み以外の条件に一致する行」。
  // ステータス絞り込み（受注 など）と連動するので「受注が多いお客様」も見られる。
  const QPD_RANK_TOP = 8;      // 既定の表示件数（残りは「すべて表示」で展開）
  let _qpdRankExpanded = false;

  // 受注率の分母になる「提示後」のステータス（統計タブの _SENT_STATUSES と同じ。提示済みは提出済みに正規化される）
  const _QPD_SENT = ['提出済み', 'ヨコヨコ提示', '受注', '失注'];
  function _qpdCustomerRanking() {
    const map = new Map();   // key -> { key, label, total, won, lost }
    _cloudRows.forEach(r => {
      if (!_rowMatchesFilters(r, { skipCustomer: true })) return;
      const raw = (r.customer || '').trim();
      const key = _custKey(raw);
      if (!key) return;                       // お客様名が未入力の案件は集計対象外
      let e = map.get(key);
      if (!e) { e = { key, label: raw, total: 0, sent: 0, won: 0, lost: 0, labels: {} }; map.set(key, e); }
      e.total++;
      e.labels[raw] = (e.labels[raw] || 0) + 1;   // 表記ゆれは最頻の綴りで表示する
      const st = _normalizeStatus(r.status || CLOUD_STATUS_DEFAULT);
      if (st === _normalizeStatus('受注')) e.won++;
      else if (st === _normalizeStatus('失注')) e.lost++;
      if (_QPD_SENT.includes(st)) e.sent++;
    });
    const list = [...map.values()];
    list.forEach(e => {
      e.label = Object.keys(e.labels).sort((a, b) => e.labels[b] - e.labels[a] || a.localeCompare(b, 'ja'))[0] || e.label;
      // 受注率の定義は統計タブと共通：受注 ÷ 提示後の案件（提出済み・ヨコヨコ提示・受注・失注）。
      // 受注 ÷（受注＋失注）だと失注がほとんど記録されず 100% になり、総件数だと下書きで薄まる。
      e.winRate = e.sent ? Math.round(e.won / e.sent * 100) : 0;
    });
    list.sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'ja'));
    return list;
  }

  function _renderQpdCustomerRank() {
    const box = document.getElementById('qpdRankList');
    if (!box) return;
    const list = _qpdCustomerRanking();
    if (!list.length) {
      box.innerHTML = '<p class="qpd-rank-empty">該当する案件がありません。</p>';
      return;
    }
    const max = list[0].total || 1;
    const shown = _qpdRankExpanded ? list : list.slice(0, QPD_RANK_TOP);
    // 解除ボタンは必ず先頭に置く。末尾だと一覧が長いときスクロールしないと見えず、
    // 「絞り込んだあと戻せない」状態になるため。
    let h = '';
    if (_cloudFilterCustomer) {
      const cur = list.find(x => x.key === _cloudFilterCustomer);
      h += '<div class="qpd-rank-active">' +
        '<span class="qpd-rank-active-l">絞り込み中：<b>' + escHtml(cur ? cur.label : '') + '</b></span>' +
        '<button type="button" class="qpd-rank-clear" onclick="qpdFilterCustomer(\'\')">✕ 解除</button>' +
      '</div>';
    }
    h += shown.map((e, i) => {
      const on = _cloudFilterCustomer === e.key;
      // 受注が 1 件も無いお客様には出さない（0% を並べても読み取れる情報が無いため）。
      // ステータス絞り込み中は分母が絞り込み後の件数になり比率の意味が変わるので出さない
      // （例：「受注」で絞ると全社 100% になり読み取れる情報が無い）。
      const rate = (e.won && !_cloudStatusFilter) ? '<span class="qpd-rank-rate" title="提示後 ' + e.sent + ' 件のうち受注 ' + e.won +
        ' 件（' + e.winRate + '%）' + (e.lost ? '／失注 ' + e.lost + ' 件' : '') + '">受注 ' +
        e.won + '（' + e.winRate + '%）</span>' : '';
      return '<button type="button" class="qpd-rank-item' + (on ? ' is-active' : '') + '" ' +
          'onclick="qpdFilterCustomer(\'' + jsAttr(encodeURIComponent(e.key)) + '\')" ' +
          'title="' + escHtml(e.label) + ' の案件だけに絞り込む（もう一度押すと解除）">' +
        '<span class="qpd-rank-no">' + (i + 1) + '</span>' +
        '<span class="qpd-rank-body">' +
          '<span class="qpd-rank-name">' + escHtml(e.label) + '</span>' +
          '<span class="qpd-rank-bar"><i style="width:' + Math.max(4, Math.round(e.total / max * 100)) + '%"></i></span>' +
          (rate ? '<span class="qpd-rank-meta">' + rate + '</span>' : '') +
        '</span>' +
        '<span class="qpd-rank-n">' + e.total + '</span>' +
      '</button>';
    }).join('');
    if (list.length > QPD_RANK_TOP) {
      h += '<button type="button" class="qpd-rank-more" onclick="qpdRankToggleAll()">' +
           (_qpdRankExpanded ? '▲ 上位 ' + QPD_RANK_TOP + '件だけ表示' : '▼ すべて表示（' + list.length + '社）') +
           '</button>';
    }
    box.innerHTML = h;
  }

  // ランキングのお客様をクリック → 一覧をそのお客様だけに絞る（再クリックで解除）。
  // 引数は onclick 属性に埋める都合で encodeURIComponent 済みのキー。
  function qpdFilterCustomer(rawKey) {
    const key = rawKey ? decodeURIComponent(rawKey) : '';
    _cloudFilterCustomer = (key && key !== _cloudFilterCustomer) ? key : '';
    _applyCloudFilter();
  }
  function qpdRankToggleAll() {
    _qpdRankExpanded = !_qpdRankExpanded;
    _renderQpdCustomerRank();
  }

  // ---------- ダッシュボード右カラム：タグ別 見積件数ランキング ----------
  // お客様別ランキングと同じ考え方：タグ絞り込み以外の条件（ステータス・検索・
  // 詳細検索・お客様）に一致する行を対象に、タグごとの件数を集計する。
  // 1案件に複数タグが付いていれば、そのタグそれぞれに +1 する（延べ件数）。
  let _qpdTagRankExpanded = false;

  function _qpdTagRanking() {
    const map = new Map();   // tag -> { key, label, total }
    _cloudRows.forEach(r => {
      if (!_rowMatchesFilters(r, { skipTag: true })) return;
      (Array.isArray(r.tags) ? r.tags : []).forEach(t => {
        let e = map.get(t);
        if (!e) { e = { key: t, label: t, total: 0 }; map.set(t, e); }
        e.total++;
      });
    });
    const list = [...map.values()];
    list.sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'ja'));
    return list;
  }

  function _renderQpdTagRank() {
    const box = document.getElementById('qpdTagRankList');
    if (!box) return;
    const list = _qpdTagRanking();
    if (!list.length) {
      box.innerHTML = '<p class="qpd-rank-empty">タグが付いた案件がありません。</p>';
      return;
    }
    const max = list[0].total || 1;
    const shown = _qpdTagRankExpanded ? list : list.slice(0, QPD_RANK_TOP);
    let h = '';
    if (_cloudFilterTags.length) {
      h += '<div class="qpd-rank-active">' +
        '<span class="qpd-rank-active-l">絞り込み中：<b>🏷️ ' + escHtml(_cloudFilterTags.join(_cloudTagMode === 'or' ? ' または ' : ' ＋ ')) + '</b></span>' +
        '<button type="button" class="qpd-rank-clear" onclick="qpdFilterTagRank(\'\')">✕ 解除</button>' +
      '</div>';
    }
    h += shown.map((e, i) => {
      const on = _cloudFilterTags.includes(e.key);
      return '<button type="button" class="qpd-rank-item' + (on ? ' is-active' : '') + '" ' +
          'onclick="qpdFilterTagRank(\'' + encodeURIComponent(e.key) + '\')" ' +
          'title="🏷️ ' + escHtml(e.label) + ' の案件だけに絞り込む（もう一度押すと解除）">' +
        '<span class="qpd-rank-no">' + (i + 1) + '</span>' +
        '<span class="qpd-rank-body">' +
          '<span class="qpd-rank-name">🏷️ ' + escHtml(e.label) + '</span>' +
          '<span class="qpd-rank-bar"><i style="width:' + Math.max(4, Math.round(e.total / max * 100)) + '%"></i></span>' +
        '</span>' +
        '<span class="qpd-rank-n">' + e.total + '</span>' +
      '</button>';
    }).join('');
    if (list.length > QPD_RANK_TOP) {
      h += '<button type="button" class="qpd-rank-more" onclick="qpdTagRankToggleAll()">' +
           (_qpdTagRankExpanded ? '▲ 上位 ' + QPD_RANK_TOP + '件だけ表示' : '▼ すべて表示（' + list.length + '件）') +
           '</button>';
    }
    box.innerHTML = h;
  }

  // ランキングのタグをクリック → 一覧をそのタグだけに絞る（再クリックで解除）。
  // 上部のタグ絞り込みチップ（_cloudFilterTags）と状態を共有するため、チップ側の
  // 表示も同期させる。引数は onclick 属性に埋める都合で encodeURIComponent 済み。
  function qpdFilterTagRank(rawKey) {
    const key = rawKey ? decodeURIComponent(rawKey) : '';
    if (!key) cloudTagClear(); else cloudTagToggle(key);   // 複数選択：押すと足す／外す
  }
  function qpdTagRankToggleAll() {
    _qpdTagRankExpanded = !_qpdTagRankExpanded;
    _renderQpdTagRank();
  }

  // ---------- Presence（同時編集の可視化／フェーズ2） ----------
  let _presenceCh  = null;
  let _presence    = {};     // presetId -> [{ email, name }]
  let _myEditingId = null;

  // ---------- 非アクティブ自動解放 ----------
  // 放置の解放は、下の「編集ロック」側の 10 分タイマー（LOCK_IDLE_LIMIT_MS・_onSelfIdleRelease）に一本化。
  // 以前ここにあった 5 分タイマーは「閲覧モードに戻りました」と出すだけで、実際はロックも編集画面も
  // そのままだった（表示と実際がずれていた）ため廃止した。
  function _startInactivityWatch() {}
  function _stopInactivityWatch() {}

  function _presenceOthers(presetId) {
    const arr = _presence[presetId] || [];
    const me = _cloudUser && _cloudUser.email;
    return arr.filter(u => u.email !== me).map(u => u.name);
  }
  function _rebuildPresence() {
    _presence = {};
    if (!_presenceCh) return;
    let state = {};
    try { state = _presenceCh.presenceState() || {}; } catch (e) { return; }
    Object.values(state).forEach(metas => (metas || []).forEach(mt => {
      if (!mt || !mt.presetId) return;
      (_presence[mt.presetId] = _presence[mt.presetId] || []).push({ email: mt.email, name: mt.name });
    }));
    const modal = document.getElementById('presetMgrModal');
    if (modal && modal.classList.contains('open')) {
      _applyCloudFilter();                 // Presence ラベルを即時反映（キャッシュ描画）
      _scheduleLockRefresh();              // ロック列(locked_by/at)を裏で再取得し🔒を最新化
    }
  }
  // 誰かが編集開始/終了したら、共有一覧のロック状態を静かに再取得して反映（デバウンス）
  let _lockRefreshT = null;
  function _scheduleLockRefresh() {
    if (_lockRefreshT) return;
    _lockRefreshT = setTimeout(() => {
      _lockRefreshT = null;
      const m = document.getElementById('presetMgrModal');
      if (m && m.classList.contains('open') && document.visibilityState !== 'hidden') {
        cloudListPresets(true);   // silent（「読み込み中」を出さず差し替え）
      }
    }, 1000);
  }
  function _trackEditing() {
    if (!_presenceCh || !_cloudUser) return;
    try {
      _presenceCh.track({
        email: _cloudUser.email,
        name: _cloudDisplayName(_cloudUser),
        presetId: _myEditingId || null,
        at: Date.now(),
      });
    } catch (e) {}
  }
  function _setEditing(presetId) {
    _myEditingId = presetId || null;
    _trackEditing();
    if (_myEditingId) _startInactivityWatch();
    else _stopInactivityWatch();
  }
  function _initPresence() {
    const c = _getClient();
    if (!c || !_cloudUser || _presenceCh) return;
    try {
      _presenceCh = c.channel('quote-presence', { config: { presence: { key: _cloudUser.email } } });
      _presenceCh
        .on('presence', { event: 'sync' }, _rebuildPresence)
        .subscribe(st => { if (st === 'SUBSCRIBED') _trackEditing(); });
    } catch (e) { _presenceCh = null; }
  }
  function _teardownPresence() {
    _stopInactivityWatch();
    if (_presenceCh) { try { _presenceCh.untrack(); _getClient() && _getClient().removeChannel(_presenceCh); } catch (e) {} }
    _presenceCh = null; _presence = {}; _myEditingId = null;
    _dropLock();
  }

  // ---------- 編集ロック（サーバ側 RLS で削除＋上書きを拒否） ----------
  const LOCK_STALE_MS     = 90 * 1000;       // RLS と一致：90秒でフリー化（クラッシュ/タブ閉じ対策）
  const LOCK_HEARTBEAT_MS = 30 * 1000;       // 保持中は30秒ごとに更新（renew-only）
  const LOCK_IDLE_LIMIT_MS = 10 * 60 * 1000; // 10分 無操作が続いたら「放置」とみなし自分でロックを解放（開きっぱなし対策）
  let _lockHeldId = null;                     // 自分がロック保持中の案件id
  let _lockTimer  = null;
  let _lockGotAt  = 0;                        // ロックを取った時刻（それ以降に管理者が強制解放したかを見分ける）
  let _lastLockActivity = 0;                  // 編集中の最終操作時刻（放置判定用）
  let _lockActivityBound = false;             // 操作リスナー登録済みフラグ

  async function _acquireLock(id) {
    const c = _getClient();
    if (!c || !id) return null;
    try {
      const { data, error } = await c.rpc('quote_acquire_lock', { p_id: String(id) });
      return error ? null : data;   // null=RPC未適用（ロック機能オフ＝従来挙動）／'OK'／他者email／'DENIED'/'NOTFOUND'
    } catch (e) { return null; }
  }
  async function _releaseLock(id) {
    const c = _getClient();
    if (!c || !id) return;
    try { await c.rpc('quote_release_lock', { p_id: String(id) }); } catch (e) {}
  }
  // ロック更新（保持の延命のみ）。true=まだ自分が保持／false=解放済み・奪取済み／null=不明。
  // quote_renew_lock 未適用（スキーマ未反映）時は従来の acquire にフォールバックして延命する。
  async function _renewLock(id) {
    const c = _getClient();
    if (!c || !id) return null;
    try {
      const { data, error } = await c.rpc('quote_renew_lock', { p_id: String(id) });
      if (!error) return data === true;
      // renew RPC 未適用 → 従来の acquire で延命（他者が email を保持中なら「失った」扱い）
      const r = await _acquireLock(id);
      return !(typeof r === 'string' && r.indexOf('@') >= 0);
    } catch (e) { return null; }
  }
  function _stopLockHeartbeat() { if (_lockTimer) { clearInterval(_lockTimer); _lockTimer = null; } }
  // 編集中の操作を拾って放置判定をリセット（保持中のみ意味を持つ・1度だけ登録）
  function _bindLockActivity() {
    if (_lockActivityBound) return;
    _lockActivityBound = true;
    const tab = document.getElementById('tab-quote-make') || document;
    const mark = () => { if (_lockHeldId) _lastLockActivity = Date.now(); };
    ['pointerdown', 'keydown', 'input'].forEach(ev => tab.addEventListener(ev, mark, true));
    // スクロール・マウス／指の動きも「操作」と数える（画面を見ながら読んでいる・考えているだけで放置扱いにしない）。
    // 画面全体で拾う（右の引き出し・ヘッダーなど .quote-main の外の操作も含む）。保持中でなければ何もしない軽い処理。
    ['scroll', 'wheel', 'mousemove', 'touchstart', 'touchmove'].forEach(ev =>
      window.addEventListener(ev, mark, { capture: true, passive: true }));
  }
  function _importBusy() {
    return !!document.querySelector('#emailImportModal.open, #aoModal.open, #importChooser.open');
  }
  function _startLockHeartbeat(id) {
    _stopLockHeartbeat();
    _lastLockActivity = Date.now();
    _bindLockActivity();
    _lockTimer = setInterval(async () => {
      if (_lockHeldId !== id) return;
      // 10分以上 無操作なら「放置」とみなし、自分でロックを解放して閲覧モードへ
      // 取り込み（メール・PDF・画像の AI 読み取り）の画面を開いている間は、確認に時間がかかるので放置とみなさない
      if (_importBusy()) _lastLockActivity = Date.now();
      if (Date.now() - _lastLockActivity > LOCK_IDLE_LIMIT_MS) { _onSelfIdleRelease(id); return; }
      await _lockCheck(id);
    }, LOCK_HEARTBEAT_MS);
  }
  // 管理者がこの案件を、自分がロックを取ったあとに強制解放したか（true／false／null＝分からない）。
  // 以前は「強制解放から 60 秒だけ再取得を断る」だけだったため、タブが裏に回ってハートビートが
  // 遅れる（ブラウザが裏のタブのタイマーを 1 分に 1 回などへ間引く）と、60 秒を過ぎてから
  // 黙ってロックを取り直し、トーストも出ずにそのまま保存できてしまっていた（2026-12・利用者の報告）。
  async function _forceReleasedMe(id) {
    const c = _getClient();
    if (!c || !id || !_cloudUser) return null;
    try {
      const { data, error } = await c.from(_table()).select('force_released_from, force_released_at').eq('id', id).maybeSingle();
      if (error || !data) return null;
      const me = String(_cloudUser.email || '').toLowerCase();
      if (!data.force_released_from || String(data.force_released_from).toLowerCase() !== me) return false;
      const at = Date.parse(data.force_released_at || '');
      return !isNaN(at) && at >= _lockGotAt - 5000;   // 端末とサーバーの時計の小さなずれは許す
    } catch (e) { return null; }
  }
  // いまもロックを持っているかを確かめる（ハートビート・画面に戻ったとき・保存の直前）。true＝持っている
  let _lockChecking = null;
  function _lockCheck(id) {
    if (_lockChecking) return _lockChecking;
    _lockChecking = (async () => {
      const held = await _renewLock(id);     // 更新のみ
      // 通信中に自分で保存・解放・放置解放した場合は何もしない（解放済みのロックを握り直さない）
      if (_lockHeldId !== id) return false;
      if (held !== false) return true;
      // 更新できない＝ロックが自分名義でない。管理者が強制解放したなら、時間がたっていても取り直さない
      if (await _forceReleasedMe(id)) { if (_lockHeldId === id) _onLockLost(id); return false; }
      // 「自分の別タブが放置/クローズでクリアしただけ」なら握り直せる。管理者が強制解放した直後は
      // acquire が 'COOLDOWN' を返して拒否される（＝本当に失った）。
      const r = await _acquireLock(id);
      if (_lockHeldId !== id) { if (r === 'OK') _releaseLock(id); return false; }   // 通信中に解放済み→握ったロックを返す
      if (r === 'OK') { _lockGotAt = Date.now(); return true; }   // 握り直せた（自分の別タブがクリア等）→ 継続
      if (r === 'COOLDOWN' || (typeof r === 'string' && r.indexOf('@') >= 0)) { _onLockLost(id); return false; }
      return true;   // r === null / 'NOTFOUND' / 'DENIED' は不明 → 誤った閲覧モード化を避けて継続
    })().finally(() => { _lockChecking = null; });
    return _lockChecking;
  }
  // 裏に回っていたタブが前に戻ったら、すぐに確かめる（ハートビートの遅れを待たずにトーストを出す）
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && _lockHeldId) _lockCheck(_lockHeldId);
  });
  // ロックを失った（管理者が強制解放 or 他メンバーが引き継ぎ）→ 閲覧モードへ落とす
  function _onLockLost(id) {
    const _realDirty = _dirtyNow();   // 中身が開いたときと同じなら、未保存の印を下ろしてから判定する
    _dirtyKept = _realDirty;   // 未保存の入力は残る。再度「編集」しても未保存の印を消さない
    const _drafted = _realDirty ? _draftSave(id, 'lost') : null;   // 未保存の入力があれば、下書きとしてこの端末に控える
    _stopLockHeartbeat();
    if (_lockHeldId === id) _lockHeldId = null;
    _setEditing(null);
    _applyShareMode('view');
    quoteShowToast('🔓 この案件の編集権が解放されました（管理者操作または他メンバーの引き継ぎ）。閲覧モードに切り替えました。' + _draftToastTail(_drafted), 'warn', 9000);
  }
  // 自分が長時間放置 → 自分でロックを解放して閲覧モードへ（他メンバーが編集できるように）
  function _onSelfIdleRelease(id) {
    const _realDirty = _dirtyNow();   // 中身が開いたときと同じなら、未保存の印を下ろしてから判定する
    _dirtyKept = _realDirty;   // 未保存の入力は残る。再度「編集」しても未保存の印を消さない
    const _drafted = _realDirty ? _draftSave(id, 'idle') : null;   // 未保存の入力があれば、解放と同時に下書きとしてこの端末に控える
    _stopLockHeartbeat();
    _releaseLock(id);
    if (_lockHeldId === id) _lockHeldId = null;
    _setEditing(null);
    _applyShareMode('view');
    quoteShowToast('💤 10分間操作がなかったため編集権を解放し、閲覧モードに切り替えました。続けるには「✏️ 編集」を押してください。' + _draftToastTail(_drafted), 'info', 9000);
  }

  // ---------- 放置・編集権の解放時の「未保存の下書き」（この端末の localStorage・案件ごとに 1 件） ----------
  //   ・保存先はクラウドではなくこの端末（チームの案件データは「保存」を押したときだけ書き換える＝勝手に上書きしない）。
  //   ・画面の入力はそのまま残る。下書きは、ページを閉じた・再読み込みした・他の人に編集を引き継がれた、に備えた控え。
  //   ・案件を開いたとき、下書きがあれば帯（#qmDraftBar）で「復元して編集／破棄」を出す。保存（作業終了）すると消える。
  const DRAFT_KEY = 'quoteIdleDrafts_v1', DRAFT_MAX = 8;
  function _draftsRead() {
    try { const o = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; }
  }
  function _draftsWrite(o) { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(o)); return true; } catch (e) { return false; } }
  function _draftSave(id, reason) {
    if (!id || !_cloudUser) return null;
    let data = null;
    try { data = gatherAllData(); } catch (e) { return null; }
    const all = _draftsRead();
    all[id] = {
      at: Date.now(), reason: reason || 'idle', by: _cloudUser.email, base: _loadedCloudTs || null,
      name: (document.getElementById('currentQuoteName')?.dataset.name || '').trim(), data
    };
    // 古い下書きから順に整理（件数の上限）。容量が足りなければ、ほかの下書きを減らして 1 度だけやり直す
    const trim = (o, max) => {
      const ids = Object.keys(o).sort((a, b) => (o[b].at || 0) - (o[a].at || 0));
      ids.slice(max).forEach(k => { if (k !== id) delete o[k]; });
    };
    trim(all, DRAFT_MAX);
    if (_draftsWrite(all)) return { ok: true, at: all[id].at };
    Object.keys(all).forEach(k => { if (k !== id) delete all[k]; });
    return _draftsWrite(all) ? { ok: true, at: all[id].at } : { ok: false };
  }
  function _draftGet(id) {
    const d = _draftsRead()[id];
    if (!d || !d.data || !_cloudUser || d.by !== _cloudUser.email) return null;   // 共有 PC で他の人の下書きは出さない
    return d;
  }
  function _draftClear(id) {
    if (!id) return;
    const all = _draftsRead();
    if (all[id]) { delete all[id]; _draftsWrite(all); }
  }
  function _draftToastTail(r) {
    if (!r) return '';
    return r.ok ? ' 📝 未保存の入力は下書きとしてこの端末に控えました。' : ' ⚠️ 下書きを控えられませんでした（保存領域の不足）。画面の入力は残っています。早めに保存してください。';
  }
  function _draftBarHide() { const b = document.getElementById('qmDraftBar'); if (b) b.remove(); }
  function _draftBarShow(id) {
    _draftBarHide();
    const d = _draftGet(id);
    const tb = document.getElementById('saveToolbar');
    if (!d || !tb) return;
    const when = new Date(d.at);
    const w = (when.getMonth() + 1) + '/' + when.getDate() + ' ' + String(when.getHours()).padStart(2, '0') + ':' + String(when.getMinutes()).padStart(2, '0');
    const changed = d.base && _loadedCloudTs && Date.parse(d.base) !== Date.parse(_loadedCloudTs);
    const bar = document.createElement('div');
    bar.id = 'qmDraftBar';
    bar.className = 'qm-draft-bar';
    bar.setAttribute('role', 'status');
    bar.innerHTML =
      '<span class="qmd-msg"><b>📝 未保存の下書きがあります</b>（' + w + ' に' + (d.reason === 'lost' ? '編集権が外れた' : '放置で解放した') + 'ときの入力）' +
      (changed ? '<br><span class="qmd-warn">⚠️ この案件は、下書きのあとに更新されています。復元すると、その更新を上書きします。</span>' : '') + '</span>' +
      '<span class="qmd-btns"><button type="button" class="qmd-go" data-act="restore">復元して編集</button>' +
      '<button type="button" class="qmd-no" data-act="discard">破棄</button></span>';
    bar.addEventListener('click', async e => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'discard') {
        if (typeof uiConfirm === 'function' && !(await uiConfirm({ title: '未保存の下書きを破棄しますか？', lines: ['この端末に控えた下書きを消します。'], irreversible: '破棄した下書きは元に戻せません。', okLabel: '破棄する', danger: true }))) return;
        _draftClear(id); _draftBarHide();
        quoteShowToast('🗑 下書きを破棄しました', 'info', 3000);
        return;
      }
      // 復元：先に編集を始め（ロック取得）、取れたときだけ下書きの内容を画面へ入れる
      if (_loadedCloudId !== id) return;
      _dirtyKept = true;                                                 // quoteModeEdit が「未保存あり」で編集を始める（0 秒の未保存リセットに消されない）
      if (_shareMode === 'view') await quoteModeEdit();
      if (_shareMode !== 'edit' || _loadedCloudId !== id) { _dirtyKept = false; return; }      // 他の人が作業中などで編集できなかった
      _applyQuoteData(d.data);
      if (typeof calcLiveUpdate === 'function') calcLiveUpdate();
      _dirtyKept = false; _quoteDirty = true;                            // 下書きは未保存の入力として扱う（保存するまで下書きも残す）
      _draftBarHide();
      quoteShowToast('📝 下書きを復元しました。内容を確認して保存してください', 'success', 5000);
    });
    tb.insertAdjacentElement('afterend', bar);
  }
  // 案件のロックを取得。{ok:true}=取得 ／ {ok:true,unmanaged:true}=ロック未適用
  //   ／ {ok:false,cooldown:true}=管理者が強制解放した直後（数十秒は再取得不可）
  //   ／ {ok:false,by:email}=他者保持中
  async function _takeLock(id) {
    if (_lockHeldId && _lockHeldId !== id) { await _releaseLock(_lockHeldId); _lockHeldId = null; _stopLockHeartbeat(); }
    const r = await _acquireLock(id);
    if (r === 'OK')               { _lockHeldId = id; _lockGotAt = Date.now(); _startLockHeartbeat(id); return { ok: true }; }
    if (r === null || r === 'NOTFOUND' || r === 'DENIED') { _lockHeldId = null; _stopLockHeartbeat(); return { ok: true, unmanaged: true }; }
    _lockHeldId = null; _stopLockHeartbeat();
    if (r === 'COOLDOWN') return { ok: false, cooldown: true };
    return { ok: false, by: r };
  }
  function _dropLock() {
    _stopLockHeartbeat();
    if (_lockHeldId) { const id = _lockHeldId; _lockHeldId = null; _releaseLock(id); }
  }
  // 案件行が「他メンバーにロックされている（90秒以内）」か
  function _lockedByOther(row) {
    if (!row || !row.locked_by || !row.locked_at) return null;
    const fresh = (Date.now() - new Date(row.locked_at).getTime()) < LOCK_STALE_MS;
    const me = _cloudUser && _cloudUser.email;
    return (fresh && row.locked_by !== me) ? row.locked_by : null;
  }

  // ========== 作業モード（閲覧／編集）：開く=閲覧、編集でロック取得、保存=作業終了で解放 ==========
  var _dirtyKept = false;   // 編集権を失って閲覧に落ちたとき、未保存の入力があったか（再編集しても未保存扱いを続ける）
  let _shareMode = 'edit';   // 'edit'（新規・自分が編集中）| 'view'（共有案件を閲覧中・読み取り専用）

  // 閲覧モードでは、費用ツリー（右の引き出し）の「行追加・メモ・除外・見積書に出す／出さない・行コピー」と、案バーの「追加・メニュー・削除・改名・並べ替え」を受け付けない（描き直されるため、イベントを手前で止める）
  var _VIEW_BLOCK_SEL = '.qsp-dig-grp-add, .qsp-dig-grp-note, .qsp-dig-grp-excl, .qsp-dig-row-hide, .qsp-dig-row-copy, #qtyPatternBar .qpat-add, #qtyPatternBar .qpat-more, #qtyPatternBar .qpat-x';
  function _viewBlock(e) {
    if (!e.target || !e.target.closest || !document.querySelector('#tab-quote-make.qmode-view')) return;   // qmode-view＝_applyShareMode('view') が付ける印
    const hit = e.target.closest(_VIEW_BLOCK_SEL) || (e.type === 'dblclick' || e.type === 'dragstart' ? e.target.closest('#qtyPatternBar .qpat-chip') : null);
    if (!hit) return;
    if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault(); e.stopImmediatePropagation();
  }
  ['click', 'dblclick', 'dragstart', 'keydown'].forEach(t => document.addEventListener(t, _viewBlock, true));

  function _applyShareMode(mode) {
    const _prevMode = _shareMode;
    _shareMode = mode;
    if (typeof _renderFollowInfo === 'function') _renderFollowInfo();   // 🙋 編集画面の担当表示（閲覧中は操作できないので文字だけ）
    const main = document.querySelector('#tab-quote-make .quote-main');
    if (main) main.inert = (mode === 'view');   // 閲覧中はフォーム全体を操作不可（マウス・キーボード）
    // 右の引き出し・上部の案バーは .quote-main の外にあるため、行や案を変えられるものは別に止める（閲覧・ジャンプ・案の切替は残す）
    ['scPanel', 'siPanel'].forEach(id => { const e = document.getElementById(id); if (e) e.inert = (mode === 'view'); });   // 数量の一括変更・サブコン別の行挿入
    if (typeof window.rmsApplyMode === 'function') window.rmsApplyMode(mode === 'view');   // 画面下の全体リマーク（引き出し）も閲覧中は読むだけ
    if (_prevMode !== mode && typeof window.crqSync === 'function') window.crqSync();   // 依頼事項の一覧は描いたときのモードで読み取り専用が決まるので、モードが変わったら描き直す
    const tab = document.getElementById('tab-quote-make');
    if (tab) tab.classList.toggle('qmode-view', mode === 'view');
    const banner = document.getElementById('qmBanner');
    if (banner) {
      if (mode === 'view') {
        banner.hidden = false;
        banner.className = 'qm-banner qm-banner-view';
        banner.textContent = '🔒 閲覧モード — 編集するには「✏️ 編集」';
      } else if (_lockHeldId) {
        banner.hidden = false;
        banner.className = 'qm-banner qm-banner-edit';
        banner.textContent = '✏️ 編集中（あなたが作業中）';
      } else {
        banner.hidden = true;
      }
    }
    _updateModeButtons();
  }
  function _updateModeButtons() {
    const view = _shareMode === 'view';
    // 右下ドックの1ボタンをモード連動で切替（閲覧＝編集／編集＝保存）
    const dock = document.getElementById('qadMode');
    if (dock) {
      dock.disabled = false;
      if (view) { dock.textContent = '✏️ 編集'; dock.classList.remove('qad-save'); dock.classList.add('qad-edit'); }
      else      { dock.textContent = '💾 保存'; dock.classList.remove('qad-edit'); dock.classList.add('qad-save'); }
    }
  }
  // 右下ドックのアクション：閲覧中→編集開始（ロック取得）／編集中→保存して作業終了
  function qpDockAction() {
    if (_shareMode === 'view') quoteModeEdit();
    else quoteModeSaveDone();
  }

  // 共有案件を閲覧で開いた状態から「編集」開始＝ロック取得＋作業中（Presence）
  async function quoteModeEdit() {
    if (!_loadedCloudId) { quoteShowToast('ℹ️ 先にチーム共有から案件を開いてください', 'info', 3000); return; }
    const lock = await _takeLock(_loadedCloudId);
    if (!lock.ok) {
      if (lock.cooldown) {
        quoteShowToast('⏳ 管理者がこの案件のロックを解放した直後です。数十秒おいてから「✏️ 編集」をお試しください。', 'warn', 6000);
      } else {
        quoteShowToast('🔒 ' + _nameFor(lock.by) + ' さんが作業中のため編集できません', 'warn', 6000);
      }
      return;
    }
    _setEditing(_loadedCloudId);     // Presence：あなたが作業中
    _applyShareMode('edit');
    if (_dirtyKept) { _dirtyKept = false; _quoteDirty = true; }   // 放置・奪取で閲覧に落ちた時の未保存の入力は残っている
    else _resetQuoteDirty();         // 編集開始直後は未保存なし
    quoteShowToast('✏️ 編集を開始しました（あなたが作業中・他メンバーは削除/上書き不可）', 'success', 3500);
  }

  // 保存して作業終了：クラウド保存 → ロック解放 → 閲覧モードへ（cloudSaveCurrent 内で解放）
  // 保存できたら true を返す（未保存の確認の「保存して進む」が、この結果で先へ進むかを決める）
  async function quoteModeSaveDone(opts) {
    if (_shareMode === 'view') {
      quoteShowToast('🔒 閲覧中です。編集するには「✏️ 編集」を押してください', 'warn', 4000);
      return false;
    }
    return (await cloudSaveCurrent(opts)) === true;
  }

  // 入力を空にして新規案件（保持ロックは解放）
  function quoteModeNew() {
    if (!confirm('入力中の内容を破棄して新規案件を作成しますか？\n（未保存の変更は失われます）')) return;
    _exitShareEditing();
    _clearQuoteForm();
    _loadedCloudId = null; _loadedCloudTs = null;
    _resetQspChat();   // 右レールの「申し送り」に前の案件の内容を残さない
    if (typeof setCurrentQuoteName === 'function') setCurrentQuoteName('');
    _applyShareMode('edit');
    quoteShowToast('🆕 新規案件を作成しました', 'success');
  }
  // 入力中の内容をクリア（保持ロックは解放）
  function quoteModeClear() {
    if (!confirm('入力中の内容をクリアしますか？')) return;
    _exitShareEditing();
    _clearQuoteForm();
    _loadedCloudId = null; _loadedCloudTs = null;
    _resetQspChat();   // 右レールの「申し送り」に前の案件の内容を残さない
    if (typeof setCurrentQuoteName === 'function') setCurrentQuoteName('');
    _applyShareMode('edit');
    _resetQuoteDirty();
    quoteShowToast('🧹 入力をクリアしました', 'info');
  }
  // 作業中状態の解除（Presence untrack 相当 + ロック解放）
  function _exitShareEditing() {
    _setEditing(null);   // Presence：どの案件も作業中でない
    _dropLock();
  }
  // フォーム全消去：既存の復元経路に「空データ」を流して安全にクリア（多重エントリ状態も同期）
  function _clearQuoteForm() {
    _draftBarHide();
    if (typeof _applyQuoteData !== 'function') return;
    const SKIP = ['rowInsertPos','rowPatternInsertPos','bulkCatSet','bulkSubconSet','selectAllChk'];
    const emptyFields = {};
    // フォーム本体（.quote-main）配下のみ対象。ツールバー/コマンドバーは除外
    document.querySelectorAll('#tab-quote-make .quote-main input[id], #tab-quote-make .quote-main select[id], #tab-quote-make .quote-main textarea[id], #rmSheet input[id], #rmSheet select[id], #rmSheet textarea[id]').forEach(el => {   // #rmSheet＝画面下の全体リマーク（引き出し）
      if (SKIP.includes(el.id) || el.closest('.quote-cmdbar')) return;
      emptyFields[el.id] = (el.type === 'checkbox') ? false : '';
    });
    _applyQuoteData({ fields: emptyFields, rows: [], _rowFormat: 'v3-mixed-rows' });
    if (typeof addRow === 'function') addRow();   // 空の入力行を1行用意
    if (typeof window.eiRefreshPendingBanner === 'function') window.eiRefreshPendingBanner();   // 📩 未取込の帯を消す
  }

  // ========== ページ切替（ダッシュボード／エディタ） ==========
  // 未保存検知：編集モード中のユーザー入力で dirty=true、保存/読込/新規でクリア
  var _quoteDirty = false;
  window.quoteIsViewMode = () => _shareMode === 'view';   // 閲覧モード中か（ショートカットを止めるため・ui.js）
  function _markQuoteDirty() { if (_shareMode === 'edit') { _quoteDirty = true; _dirtyMemo.t = 0; } }
  function _resetQuoteDirty() {
    _dirtyKept = false; _rowSigQuietUntil = Date.now() + 400;
    const gen = ++_dirtyGen;
    setTimeout(function () {
      _quoteDirty = false; _rowSig = _calcRowSig(); _dirtyBase = _dirtySnap();
      // 開いた直後は表の組み立て・正規化などで値が少し動くことがある。1.5 秒のあいだに入力が無ければ、その時点を基準に取り直す
      setTimeout(function () { if (gen === _dirtyGen && !_quoteDirty) _dirtyBase = _dirtySnap(); }, 1500);
    }, 0);
  }
  // 「未保存の変更がある」の印は、入力・ボタン操作のたびに立てる（軽い）。ただし、開いた（保存した）ときと同じ内容に
  // 戻っている／行の詳細や貿易条件のボタンを開いただけ、など中身が変わっていないときに確認を出さないよう、
  // 確認を出す直前に、開いた（保存した）ときの内容（_dirtyBase）と今の内容を比べる。同じなら印を下ろす。
  // 比べるのは案件の中身だけ（保存日時・グループの開閉・ダッシュボードの検索欄・右の引き出しの入力などは除く）。
  var _dirtyBase = null, _dirtyGen = 0;
  const _DIRTY_SKIP_IN = '#qpDashboard, #emailImportModal, #importChooser, .quote-right-col, #sqPanel';
  function _dirtySnap() {
    try {
      if (typeof gatherAllData !== 'function') return null;
      const d = gatherAllData();
      const fields = {};
      Object.keys(d.fields || {}).sort().forEach(k => {
        const el = document.getElementById(k);
        if (!el || !el.closest) return;
        if (!el.closest('#tab-quote-make, #rmSheet')) return;   // 見積の画面の外（ほかのタブ・ダイアログ）の欄は案件の中身ではない
        if (el.closest(_DIRTY_SKIP_IN)) return;
        fields[k] = d.fields[k];
      });
      return JSON.stringify({ f: fields, r: d.rows, i: d.remarkImages, a: d.subconAliases, m: d.subconRemarks, n: d.groupNotes,
        x: d.fxSnapshot && d.fxSnapshot.rates });
    } catch (e) { return null; }
  }
  function _dirtyNow() {
    if (!_quoteDirty) return false;
    if (_dirtyBase == null) return true;
    const s = _dirtySnap();
    if (s != null && s === _dirtyBase) { _quoteDirty = false; _dirtyKept = false; return false; }
    return true;
  }
  let _dirtyMemo = { t: 0, v: false };
  function _dirtyNowCached() {   // 画面の表示（未保存の点など）から何度も呼ばれるため、0.8 秒は同じ答えを返す
    if (!_quoteDirty) return false;
    const now = Date.now();
    if (now - _dirtyMemo.t < 800) return _dirtyMemo.v;
    _dirtyMemo = { t: now, v: _dirtyNow() };
    return _dirtyMemo.v;
  }
  window.cloudMarkDirty = function () { _markQuoteDirty(); };   // input/change を出さない変更（航路の追加など）から呼ぶ
  // アプリが自動で入れる値（ログイン後の見積もり番号の自動採番など）は、ユーザーの変更ではない。
  // 変更の前に未保存の入力が無ければ、変更後の内容を「保存済みと同じ」の基準にして、未保存の確認を出さない。
  window.cloudAutoChange = function (fn) {
    const clean = !_quoteDirty && !_dirtyKept;
    try { fn(); } finally { if (clean) _resetQuoteDirty(); }
  };
  // 行の追加・削除・複製・並べ替えは input/change を出さないため、明細の行の並び（id の列）の変化で数える。
  // 案件を開いた直後・新規作成の直後（表を作り直す間）は数えない。
  var _rowSig = null, _rowSigQuietUntil = 0;
  function _calcRowSig() {
    return [...document.querySelectorAll('#tableBody > tr[id^="row-"]:not([data-virtual])')].map(tr => tr.id).join(',');
  }
  // 未保存の変更があるときの確認ダイアログ（保存／破棄／中止の 3 択）。
  // ブラウザ標準の confirm は 2 択しか作れず「その場で保存する」導線が作れないため、
  // 専用のモーダルを出す。戻り値 true＝そのまま進んでよい／false＝操作を中止する。
  function _confirmLeaveUnsaved(actionLabel) {
    if (!(_shareMode === 'edit' && _dirtyNow())) return Promise.resolve(true);
    return new Promise(resolve => {
      let ov = document.getElementById('qpLeaveConfirm');
      if (!ov) {
        ov = document.createElement('div');
        ov.id = 'qpLeaveConfirm';
        ov.innerHTML =
          '<div class="qplc-box" role="dialog" aria-modal="true" aria-labelledby="qplcTitle">' +
            '<div class="qplc-title" id="qplcTitle">⚠️ 保存していない変更があります</div>' +
            '<p class="qplc-msg">この案件には保存していない変更があります。<br>' +
              'このまま<span class="qplc-act"></span>と、変更は失われます。</p>' +
            '<div class="qplc-btns">' +
              '<button type="button" class="qplc-btn qplc-save">💾 保存して進む</button>' +
              '<button type="button" class="qplc-btn qplc-discard">保存せずに進む</button>' +
              '<button type="button" class="qplc-btn qplc-cancel">キャンセル</button>' +
            '</div>' +
          '</div>';
        document.body.appendChild(ov);
      }
      ov.querySelector('.qplc-act').textContent = actionLabel || '進む';
      ov.classList.add('open');

      const finish = (result) => {
        ov.classList.remove('open');
        document.removeEventListener('keydown', onKey, true);
        resolve(result);
      };
      const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); finish(false); } };
      // 既存ハンドラを毎回作り直さないよう、押下時に一度だけ使う形で差し替える
      ov.querySelector('.qplc-save').onclick = async () => {
        ov.classList.add('is-busy');
        // stay：保存後の「ダッシュボードに戻りますか？」を出さない（このあと選んだ操作へ進むため）
        let ok = false;
        try { ok = await quoteModeSaveDone({ stay: true }); } finally { ov.classList.remove('is-busy'); }
        // 保存に失敗した場合は進まずに留まる。以前は「未保存の印」で判定していたが、印は 1 拍遅れて下ろす作り
        // （_resetQuoteDirty の setTimeout）のため、保存できても「中止」と同じ扱いになっていた
        finish(ok === true);
      };
      ov.querySelector('.qplc-discard').onclick = () => { _quoteDirty = false; _dirtyKept = false; finish(true); };
      ov.querySelector('.qplc-cancel').onclick  = () => finish(false);
      ov.onclick = e => { if (e.target === ov) finish(false); };
      document.addEventListener('keydown', onKey, true);
      ov.querySelector('.qplc-save').focus();
    });
  }

  // 「ダッシュボードに戻る」：未保存があれば保存するか尋ねる
  async function qpBackToDashboard() {
    if (!(await _confirmLeaveUnsaved('ダッシュボードに戻る'))) return;
    qpShowDashboard();
  }
  function qpShowDashboard() {
    if (window.qtOwn) window.qtOwn.release();   // 見積の作業から離れた＝ほかのタブで見積を開いてよい（js/tab-sync.js）
    document.getElementById('tab-quote-make')?.classList.add('qp-dash');
    document.body.classList.add('qp-dash-active');
    _renderQpdAuth();
    if (typeof window.dtRefresh === 'function') window.dtRefresh();
    if (_cloudUser) cloudListPresets(true);   // 一覧・統計を最新化（silent）
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  // 作業中の見積があるか（保存済みの案件を開いている／未保存の入力がある）。ダッシュボードの「作業中の見積に戻る」の出し分け
  window.qpHasWorkingQuote = function () { return !!_loadedCloudId || !!_quoteDirty; };
  window.quoteIsDirty = function () { return _dirtyNowCached(); };
  // 軽量化（2026-12）：画面の表示（作業状態の札・未保存の点）用。打っている最中は見積全体をまとめ直して比べず、
  // 「未保存」とすぐ答え、入力が 1.2 秒止まってから 1 回だけ比べる（結果が変わったら quote:dirtychange を出す）。
  let _dirtyLazyT = 0;
  window.quoteIsDirtyLazy = function () {
    if (!_quoteDirty) return false;
    if (Date.now() - _dirtyMemo.t < 800) return _dirtyMemo.v;
    clearTimeout(_dirtyLazyT);
    _dirtyLazyT = setTimeout(() => {
      const before = _dirtyMemo.v; _dirtyMemo.t = 0; const v = _dirtyNowCached();
      if (v !== before || !v) document.dispatchEvent(new CustomEvent('quote:dirtychange', { detail: { dirty: v } }));
    }, 1200);
    return true;
  };
  // 別のタブへ見積を移すとき（未保存の変更が無いときだけ呼ばれる）：編集をやめ、画面を空にしてダッシュボードへ
  window.quoteHandOff = function () { _exitShareEditing(); _clearQuoteForm(); _loadedCloudId = null; _loadedCloudTs = null; _resetQuoteDirty(); qpShowDashboard(); };   // 未保存の変更があるか（見積入力の新画面の作業状態の札が読む）
  function qpShowEditor() {
    if (window.qtOwn) window.qtOwn.claim();     // このタブが見積の作業中（同時に開ける見積は 1 つ）
    document.getElementById('tab-quote-make')?.classList.remove('qp-dash');
    document.body.classList.remove('qp-dash-active');
  }
  // ダッシュボードのログイン有無で表示を出し分け
  function _renderQpdAuth() {
    const login = document.getElementById('qpdLogin');
    const main  = document.getElementById('qpdMain');
    // 確認中（_authReady=false）は、どちらも出さない。確認が終わった時点で _renderCloudAuth から改めて呼ばれる
    if (login) login.hidden = !_authReady || !!_cloudUser;
    if (main)  main.hidden  = !_authReady || !_cloudUser;
    _renderLocalMigrateNotice();
  }

  // ========== 旧「ブラウザ保存」（廃止）→ チーム共有への移行 ==========
  // 保存は ☁️ チーム共有に一本化した。このブラウザ（localStorage）に残っている旧データは、ダッシュボードの案内から移せる。
  // 移したあと、元データは控え（quotePresets_v1_migrated）として残す。「移さない」で破棄もできる。
  const _LOCAL_PRESET_KEY = 'quotePresets_v1';
  const _LOCAL_PRESET_BACKUP_KEY = 'quotePresets_v1_migrated';
  function _legacyLocalPresets() {
    try {
      const a = JSON.parse(localStorage.getItem(_LOCAL_PRESET_KEY) || '[]');
      return Array.isArray(a) ? a.filter(p => p && p.data && typeof p.data === 'object') : [];
    } catch (e) { return []; }
  }
  function _renderLocalMigrateNotice() {
    const el = document.getElementById('qpdLocalMigrate');
    if (!el) return;
    const list = _legacyLocalPresets();
    if (!_cloudUser || !list.length) { el.hidden = true; el.innerHTML = ''; return; }
    const names = list.slice(0, 3).map(p => escHtml(p.name || '（名称なし）')).join('、') + (list.length > 3 ? ' ほか' : '');
    el.innerHTML =
      '<p class="notice-title">📦 このブラウザに、旧「ブラウザ保存」の案件が残っています</p>' +
      '<div class="counts"><div><b>' + list.length + '</b><span>案件</span></div></div>' +
      '<p class="notice-ex">例：' + names + '</p>' +
      '<p>保存は ☁️ チーム共有に一本化しました。チームへ移すと、チーム共有に新しい案件として保存されます（作成者はあなた）。</p>' +
      '<div class="notice-actions">' +
      '<button type="button" class="ar-add-btn btn-primary" id="qpdLocalMigrateBtn" onclick="cloudMigrateLocalPresets()">☁️ チームへ移す</button>' +
      '<button type="button" class="ar-del-btn btn-skip" onclick="cloudDiscardLocalPresets()" title="移さずに、このブラウザの分を破棄します">移さない…</button>' +
      '<span class="skip-warn">「移さない」は元に戻せません</span></div>';
    el.hidden = false;
  }
  async function cloudMigrateLocalPresets() {
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ 先に Google でログインしてください', 'warn'); return; }
    const list = _legacyLocalPresets();
    if (!list.length) { _renderLocalMigrateNotice(); return; }
    const ok = await uiConfirm({
      title: 'このブラウザの案件をチーム共有へ移しますか？',
      lines: [list.length + ' 件を、チーム共有に新しい案件として保存します。',
              '同じ名前の案件がチーム共有にある場合は、名前の後ろに「（ブラウザ保存から移行）」を付けて別の案件にします（上書きはしません）。',
              '移したあとも、このブラウザの元データは控えとして残ります。'],
      okLabel: 'チームへ移す',
    });
    if (!ok) return;
    const btn = document.getElementById('qpdLocalMigrateBtn');
    if (btn) { btn.disabled = true; btn.textContent = '移しています…'; }
    const names = new Set();
    const { data: ex } = await c.from(_table()).select('name');
    (ex || []).forEach(r => r && r.name && names.add(r.name));
    const failed = [];
    let done = 0;
    for (const p of list) {
      const base = ((p.name || '').trim() || '（名称なし）');
      let name = base;
      if (names.has(name)) name = base + '（ブラウザ保存から移行）';
      for (let n = 2; names.has(name); n++) name = base + '（ブラウザ保存から移行）_' + n;
      names.add(name);
      const data = p.data;
      const col = _presetColumns(data);
      const resp = await _withOptionalCols(['ref', 'tags'], excluded => c.from(_table())
        .insert(Object.assign(
          { name, data, subcons: _extractSubcons(data), status: col.status, customer: col.customer, person: col.person,
            incoterms: col.incoterms, transport_mode: col.transport_mode, pol: col.pol, pod: col.pod, carrier: col.carrier,
            owner_email: _cloudUser.email, created_by: _cloudUser.email },
          excluded.has('ref')  ? {} : { ref: col.ref },
          excluded.has('tags') ? {} : { tags: col.tags }
        )).select('id').single());
      if (resp.error) failed.push(p); else done++;
    }
    // 控えを残してから、移せたものを元の置き場から外す（失敗したものは残して、もう一度移せるようにする）
    try {
      const prev = JSON.parse(localStorage.getItem(_LOCAL_PRESET_BACKUP_KEY) || '[]');
      localStorage.setItem(_LOCAL_PRESET_BACKUP_KEY, JSON.stringify((Array.isArray(prev) ? prev : []).concat(list)));
    } catch (e) { /* 容量不足などは控えを諦める（移せたぶんはクラウドにある） */ }
    try {
      if (failed.length) localStorage.setItem(_LOCAL_PRESET_KEY, JSON.stringify(failed));
      else localStorage.removeItem(_LOCAL_PRESET_KEY);
    } catch (e) {}
    _renderLocalMigrateNotice();
    cloudListPresets();
    if (failed.length) quoteShowToast('⚠️ ' + done + ' 件を移しました。' + failed.length + ' 件は移せませんでした（もう一度お試しください）', 'warn', 7000);
    else quoteShowToast('✅ ' + done + ' 件をチーム共有へ移しました', 'success', 5000);
  }
  async function cloudDiscardLocalPresets() {
    const list = _legacyLocalPresets();
    if (!list.length) { _renderLocalMigrateNotice(); return; }
    const ok = await uiConfirm({
      title: 'このブラウザの案件を破棄しますか？',
      lines: ['旧「ブラウザ保存」の ' + list.length + ' 件を、チーム共有へ移さずに破棄します。'],
      irreversible: '破棄した案件は元に戻せません。',
      okLabel: '破棄する', danger: true,
    });
    if (!ok) return;
    try { localStorage.removeItem(_LOCAL_PRESET_KEY); } catch (e) {}
    _renderLocalMigrateNotice();
    quoteShowToast('🗑️ このブラウザの旧「ブラウザ保存」を破棄しました', 'info', 3500);
  }
  window.cloudMigrateLocalPresets = cloudMigrateLocalPresets;
  window.cloudDiscardLocalPresets = cloudDiscardLocalPresets;
  // 新規見積（ダッシュボード or 未ログインの「ログインせず作成」から）→ エディタへ
  // まだ保存していない新しい案件の番号（使い回し用）。保存済みの案件を開いていたら空。
  function _unsavedRefForReuse() {
    if (_loadedCloudId) return '';
    const el = document.getElementById('qf-ref');
    return el ? el.value.trim() : '';
  }
  function qpNewQuote() {
    if (window.qtOwnGuard && window.qtOwnGuard(() => qpNewQuote())) return;   // 別のタブで見積を開いているときは止めて聞く
    const prevRef = _unsavedRefForReuse();
    _exitShareEditing();
    _clearQuoteForm();
    _loadedCloudId = null; _loadedCloudTs = null;
    _resetQspChat();   // 右レールの「申し送り」に前の案件の内容を残さない
    if (typeof setCurrentQuoteName === 'function') setCurrentQuoteName('');
    _applyShareMode('edit');
    // 新しい案件にも見積もり番号を自動で付ける（以前は起動時・ログイン時にしか付かず、2件目以降は空のままだった）
    if (typeof window.maybeAutoFillRef === 'function') window.maybeAutoFillRef({ reuse: prevRef });
    qpShowEditor();
    window.scrollTo({ top: 0, behavior: 'instant' });   // ダッシュボードを下までスクロールしていても、新規は先頭から
    qfRenderAttachments();
    if (typeof window.ciApplyNewCaseDefaults === 'function') window.ciApplyNewCaseDefaults();
    _resetQuoteDirty();
    if (typeof window.quoteHistoryReset === 'function') window.quoteHistoryReset();   // 前の案件の「元に戻す」履歴を持ち越さない
    if (typeof window.e2CaseChanged === 'function') window.e2CaseChanged();   // 新しい画面のステップの「!」の記録を消して ① から
    quoteShowToast('🆕 新規見積を作成します', 'success', 2500);
  }

  // ---------- ダッシュボード：詳細検索・並び替え・表示切替 ----------
  function qpdToggleAdv() {
    const body = document.getElementById('qpdAdv');
    const tgl  = document.getElementById('qpdAdvToggle');
    if (!body) return;
    body.hidden = !body.hidden;
    if (tgl) tgl.textContent = body.hidden ? '🔎 詳細検索 ▶' : '🔎 詳細検索 ▼';
  }
  function qpdApplyAdv() {
    _cloudFilterMode    = document.getElementById('qpdFilterMode')?.value    || '';
    _cloudFilterInco    = document.getElementById('qpdFilterInco')?.value    || '';
    _cloudFilterPol     = document.getElementById('qpdFilterPol')?.value     || '';
    _cloudFilterPod     = document.getElementById('qpdFilterPod')?.value     || '';
    _cloudFilterCarrier = document.getElementById('qpdFilterCarrier')?.value || '';
    _applyCloudFilter();
  }
  function qpdClearAdv() {
    _cloudFilterMode = _cloudFilterInco = _cloudFilterPol = _cloudFilterPod = _cloudFilterCarrier = '';
    _cloudFilterPerson = '';
    _cloudFilterCustomer = '';
    ['qpdFilterMode','qpdFilterInco','qpdFilterPol','qpdFilterPod','qpdFilterCarrier'].forEach(id => { const e = document.getElementById(id); if (e) e.value = ''; });
    _applyCloudFilter();
  }
  function qpdSetSort(v) { _cloudSort = v || 'updated'; _applyCloudFilter(); }
  // 表示：card（既定）／list／week（📅 週＝js/quote/quote-week.js）。週から戻るときのために、最後のカード／リストを覚える
  let _cloudViewPrev = 'card';
  function qpdSetView(v) {
    _cloudView = (v === 'list' || v === 'week') ? v : 'card';
    if (_cloudView !== 'week') _cloudViewPrev = _cloudView;
    const c = document.getElementById('qpdViewCard'), l = document.getElementById('qpdViewList'), w = document.getElementById('qpdViewWeek');
    if (c) c.classList.toggle('is-active', _cloudView === 'card');
    if (l) l.classList.toggle('is-active', _cloudView === 'list');
    if (w) w.classList.toggle('is-active', _cloudView === 'week');
    const wb = document.getElementById('dtWeekBtn'); if (wb) wb.setAttribute('aria-pressed', String(_cloudView === 'week'));
    _applyCloudFilter();
  }
  // 道具の行の［📅 週］：押すたびに 週 ⇔ 前のカード／リスト
  function qpdToggleWeek() { qpdSetView(_cloudView === 'week' ? _cloudViewPrev : 'week'); }

  // ========== 添付ファイル：管理番号入力セクションの📎フィールド ==========
  // 既存の添付テーブル(quote_attachments: storage_path/file_name/file_size/mime_type)と
  // バケット(_ATTACH_BUCKET)・画像圧縮(_compressImage)を共用する。
  var ATT_TTL_DAYS = 14;      // 14日で自動削除（実削除は Edge Function storage-purge）。UIは残日数を表示
  var ATT_QUOTA_MB = 1024;    // ストレージ目安（無料枠1GB。プランに応じて調整）
  async function qfAttachUpload(files) {
    files = Array.prototype.slice.call(files || []);
    if (!files.length) return;
    var c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ 添付にはログインが必要です', 'warn', 4000); return; }
    if (!_loadedCloudId)   { quoteShowToast('⚠️ 先に案件を保存してから添付してください（💾 保存）', 'warn', 5500); return; }
    var id = _loadedCloudId, okN = 0;
    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      if (file.size > 25 * 1024 * 1024) { quoteShowToast('⚠️ ' + file.name + ' は25MB超のため添付不可', 'warn', 5000); continue; }
      var src = await _compressImage(file);   // 画像は圧縮、その他はそのまま
      // Storage キーは ASCII 安全のみ（日本語/全角は Invalid key）。表示名は file_name に原文保持
      var nm = src.name || 'file';
      var dot = nm.lastIndexOf('.');
      var ext = dot >= 0 ? nm.slice(dot).replace(/[^A-Za-z0-9.]/g, '') : '';
      var base = (dot >= 0 ? nm.slice(0, dot) : nm).replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_{2,}/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'file';
      var path = id + '/' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '_' + base + ext;
      var up = await c.storage.from(_ATTACH_BUCKET()).upload(path, src, { contentType: src.type || undefined, upsert: false });
      if (up.error) { quoteShowToast('⚠️ アップロード失敗：' + up.error.message, 'warn', 6000); continue; }
      var ins = await c.from('quote_attachments').insert({ preset_id: id, storage_path: path, file_name: file.name, file_size: src.size, mime_type: src.type || null, uploaded_by: _cloudUser.email });
      if (ins.error) { quoteShowToast('⚠️ 記録失敗：' + ins.error.message, 'warn', 6000); try { await c.storage.from(_ATTACH_BUCKET()).remove([path]); } catch (e) {} continue; }
      okN++;
    }
    if (okN) quoteShowToast('📎 ' + okN + ' 件を添付しました', 'success', 2500);
    qfRenderAttachments();
  }
  async function qfRenderAttachments() {
    var wrap = document.getElementById('qfAttachList');
    if (!wrap) return;
    var c = _getClient();
    if (!c || !_cloudUser) { wrap.innerHTML = '<div class="qf-attach-empty">ファイルはログインすると保存・閲覧できます</div>'; if (window.srcSyncEmpty) window.srcSyncEmpty(); return; }
    if (!_loadedCloudId)   { wrap.innerHTML = '<div class="qf-attach-empty">ファイルは案件を保存すると添付できます（💾 保存）</div>'; if (window.srcSyncEmpty) window.srcSyncEmpty(); return; }
    var res = await c.from('quote_attachments').select('id,file_name,file_size,mime_type,storage_path,uploaded_by,created_at').eq('preset_id', _loadedCloudId).order('created_at', { ascending: false });
    if (res.error) { wrap.innerHTML = '<div class="qf-attach-empty">⚠️ 取得失敗：' + escHtml(res.error.message) + '</div>'; return; }
    var now = Date.now();
    var data = (res.data || []).filter(function (a) {
      return !a.created_at || (now - new Date(a.created_at).getTime()) < ATT_TTL_DAYS * 86400000;
    });
    qfRenderStorageMeter();
    if (window.srcSyncEmpty) setTimeout(window.srcSyncEmpty, 0);
    if (!data.length) { wrap.innerHTML = ''; if (window.srcSyncEmpty) window.srcSyncEmpty(); return; }   // 「資料はまだありません」は資料カード側（sources.js）が URL と合わせて判定する
    wrap.innerHTML = data.map(function (a) {
      var who = _nameFor(a.uploaded_by);
      var ts = a.created_at ? new Date(a.created_at).toLocaleDateString('ja-JP', { month: '2-digit', day: '2-digit' }) : '';
      var sz = a.file_size ? (a.file_size > 1048576 ? (a.file_size / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(a.file_size / 1024)) + 'KB') : '';
      var icon = /pdf/i.test(a.mime_type || '') ? '📄' : (/image/i.test(a.mime_type || '') ? '🖼️' : '📎');
      var left = a.created_at ? Math.max(0, Math.ceil(ATT_TTL_DAYS - (now - new Date(a.created_at).getTime()) / 86400000)) : ATT_TTL_DAYS;
      var dayCls = left <= 3 ? ' is-soon' : '';
      return '<div class="qf-attach-item">' +
        '<button type="button" class="qf-att-open" onclick="qfAttachOpen(\'' + encodeURIComponent(a.storage_path) + '\')" title="開く／ダウンロード">' + icon + ' ' + escHtml(a.file_name) + '</button>' +
        '<span class="qf-att-meta">' + (sz ? sz + ' · ' : '') + escHtml(who) + ' · ' + ts + '</span>' +
        '<span class="qf-att-ttl' + dayCls + '" title="アップロードから14日で自動削除">あと' + left + '日</span>' +
        '<button type="button" class="qf-att-del" onclick="qfAttachDelete(\'' + a.id + '\',\'' + encodeURIComponent(a.storage_path) + '\')" title="削除">✕</button>' +
      '</div>';
    }).join('');
    if (window.srcSyncEmpty) window.srcSyncEmpty();
  }
  // ストレージ残量インジケーター（チーム全体の添付合計 ÷ 目安容量）
  async function qfRenderStorageMeter() {
    var box = document.getElementById('qfAttachMeter');
    if (!box) return;
    var c = _getClient();
    if (!c || !_cloudUser) { box.innerHTML = ''; return; }
    var now = Date.now();
    var res = await c.from('quote_attachments').select('file_size,created_at');
    if (res.error) { box.innerHTML = ''; return; }
    var usedBytes = (res.data || []).reduce(function (s, a) {
      if (a.created_at && (now - new Date(a.created_at).getTime()) >= ATT_TTL_DAYS * 86400000) return s;  // 期限切れは除外
      return s + (a.file_size || 0);
    }, 0);
    var usedMb = usedBytes / 1048576;
    var pct = Math.min(100, Math.round(usedMb / ATT_QUOTA_MB * 1000) / 10);
    var lvl = pct >= 90 ? ' is-full' : (pct >= 70 ? ' is-warn' : '');
    box.innerHTML =
      '<div class="qf-meter-row"><span>📦 ストレージ</span>' +
        '<span class="qf-meter-num">' + (usedMb < 10 ? usedMb.toFixed(1) : Math.round(usedMb)) + ' / ' + ATT_QUOTA_MB + ' MB（' + pct + '%）</span></div>' +
      '<div class="qf-meter-bar"><div class="qf-meter-fill' + lvl + '" style="width:' + pct + '%"></div></div>';
  }
  async function qfAttachOpen(rawPath) {
    var c = _getClient(); if (!c) return;
    var res = await c.storage.from(_ATTACH_BUCKET()).createSignedUrl(decodeURIComponent(rawPath), 120);
    if (res.error || !res.data) { quoteShowToast('⚠️ リンク作成に失敗しました', 'warn'); return; }
    window.open(res.data.signedUrl, '_blank', 'noopener');
  }
  async function qfAttachDelete(attId, rawPath) {
    if (!confirm('この添付ファイルを削除しますか？（チーム全員から消えます）')) return;
    var c = _getClient(); if (!c) return;
    var del = await c.from('quote_attachments').delete().eq('id', attId);
    if (del.error) { quoteShowToast('⚠️ 削除に失敗：' + del.error.message, 'warn', 6000); return; }
    try { await c.storage.from(_ATTACH_BUCKET()).remove([decodeURIComponent(rawPath)]); } catch (e) {}
    quoteShowToast('🗑️ 添付を削除しました', 'info', 2200);
    qfRenderAttachments();
  }

  // 検索ボックス入力。空（空白のみ含む）になった時点で ✕ クリアと同じ扱いにする。
  // 絞り込み本体（一覧の再描画＋ランキング再集計）は1文字ごとに即実行せず、
  // 短い間隔でまとめて1回にする（連続タイプ中に毎回フル再描画が走ると重くなるため）。
  let _cloudSearchDebounceTimer = null;
  function cloudSearchInput(val) {
    if (!(val || '').trim()) { qpdClearSearch(); return; }
    _cloudSearch = val;
    _syncSearchInputs();
    const clr = document.getElementById('qpdSearchClear');
    if (clr) clr.hidden = false;
    clearTimeout(_cloudSearchDebounceTimer);
    _cloudSearchDebounceTimer = setTimeout(_applyCloudFilter, 200);
  }

  // ダッシュボード／チーム共有モーダルの検索窓を同期（入力中の窓は触らず IME を壊さない）
  function _syncSearchInputs() {
    ['qpdSearch', 'cloudSearchInput'].forEach(id => {
      const e = document.getElementById(id);
      if (e && e !== document.activeElement && e.value !== _cloudSearch) e.value = _cloudSearch;
    });
  }

  function qpdClearSearch() {
    clearTimeout(_cloudSearchDebounceTimer);
    _cloudSearch = '';
    ['qpdSearch', 'cloudSearchInput'].forEach(id => {
      const e = document.getElementById(id);
      if (e) e.value = '';
    });
    const clr = document.getElementById('qpdSearchClear');
    if (clr) clr.hidden = true;
    _applyCloudFilter();
  }

  // ステータス絞り込み切替
  function cloudFilterStatus(val) {
    _cloudStatusFilter = (val === _cloudStatusFilter) ? '' : val;  // 同じものを再クリックで解除
    _renderStatusChips();
    _renderQpdStats();
    _applyCloudFilter();
  }

  // 一覧のキャッシュ（_cloudRows）は読込後に他メンバーが保存していると古い。そのまま data 全体を
  // 書き戻すと相手の保存を巻き戻してしまうため、書く直前に最新の data を取り直す。
  // 取得に失敗したときは、従来どおりキャッシュの data を使う。
  // 🤝 重ねて保存するとき用：中身と、最後に保存した人・時刻（同じ 1 行・列を 2 つ足すだけ）
  async function _freshRowMeta(id) {
    try {
      const c = _getClient();
      const { data, error } = await c.from(_table()).select('data,owner_email,updated_at').eq('id', id).single();
      if (!error && data && data.data) return data;
    } catch (e) {}
    return null;
  }
  async function _freshRowData(id, row) {
    try {
      const c = _getClient();
      const { data, error } = await c.from(_table()).select('data').eq('id', id).single();
      if (!error && data && data.data) return data.data;
    } catch (e) {}
    return (row && row.data) || undefined;
  }

  // 行のステータス変更
  // opts（📋 結果をまとめて付ける result-bulk.js から）：
  //   quiet＝知らせ（トースト）・失注理由の確認を出さない／noRender＝一覧を描き直さない（まとめて変えたあとに 1 回だけ cloudRerenderDash）
  //   lost＝{reason, note}：失注・辞退の理由を同じ 1 回の書き込みで残す（null の項目は触らない）
  //   戻り値：true＝変えた／'same'＝もともと同じ／false＝変えられなかった（作業中・失敗）
  async function cloudSetStatus(rawId, status, opts) {
    opts = opts || {};
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ 先に Google でログインしてください', 'warn'); return false; }
    const id = decodeURIComponent(rawId);
    const row = _cloudRows.find(r => r.id === id);
    const prev = row ? (row.status || CLOUD_STATUS_DEFAULT) : '';
    if (prev === status && !opts.lost) return 'same';  // 変化なし（プルダウンの選び直し）
    // 他メンバーが編集ロック中は変更しない。updated_at を動かすと
    // その人の保存時の競合検知が誤作動するため。
    const lockedBy = row ? _lockedByOther(row) : null;
    if (lockedBy) {
      if (!opts.quiet) quoteShowToast('🔒 ' + _nameFor(lockedBy) + ' さんが作業中のため変更できません', 'warn', 4000);
      if (!opts.noRender) _applyCloudFilter();         // プルダウンの見た目を元に戻す
      return false;
    }
    // 📜 旧フォーマットの見積を受注にするときは「過去の受注」の印を付ける（進行を作らない・won-past.js）
    let _wonPast = null;
    if (opts && typeof opts.wonPast === 'boolean') _wonPast = opts.wonPast;
    else if (typeof window.wonPastFlagFor === 'function') _wonPast = window.wonPastFlagFor(row, status);
    // status 列だけでなく data.fields['qf-status'] も一緒に更新する。ここを揃えて
    // おかないと、次にこの案件を開いたとき（_applyQuoteData が data.fields から
    // 復元する）古いステータスに戻って見えてしまう（例：「🔄 更新」ボタンが出ない）。
    const baseData = row ? await _freshRowData(id, row) : undefined;
    const newData = baseData ? Object.assign({}, baseData, {
      fields: Object.assign({}, baseData.fields, { 'qf-status': status }),
    }) : undefined;
    if (newData && _wonPast !== null) newData.fields['qf-won-past'] = _wonPast ? '1' : '';
    if (newData && opts.lost) {
      if (opts.lost.reason != null) newData.fields['qf-lost-reason'] = String(opts.lost.reason);
      if (opts.lost.note != null) newData.fields['qf-lost-note'] = String(opts.lost.note);
    }
    // 提示済み／ヨコヨコ提示にしたとき、その時点の客先向け内容を提示履歴（版）に積む（quote-versions.js）
    if (newData && typeof window.qvOnPresentedData === 'function') {
      const vj = window.qvOnPresentedData(newData, status, _cloudUser.email);
      if (vj) newData.fields['qf-versions'] = vj;
    }
    // 回答スピードの記録：初めて提示済みにした日時を 1 度だけ残す（quote-versions.js と同じ）
    if (newData && ['提示済み', '提出済み', 'ヨコヨコ提示'].includes(status) && !newData.fields['qf-first-presented']) newData.fields['qf-first-presented'] = new Date().toISOString();
    const updatePayload = { status, owner_email: _cloudUser.email, updated_at: new Date().toISOString() };
    if (newData) updatePayload.data = newData;
    const { data: upd, error } = await c.from(_table())
      .update(updatePayload)
      .eq('id', id).select('id');
    if (error || (opts.quiet && Array.isArray(upd) && !upd.length)) {   // 0 行＝他の人が作業中（RLS）
      if (!opts.quiet) quoteShowToast('⚠️ ステータス更新に失敗：' + error.message, 'warn', 5000);
      if (!opts.noRender) _applyCloudFilter();         // 失敗時も見た目を元に戻す
      return false;
    }
    // ローカルキャッシュも更新して即時反映
    if (row) {
      row.status = status; row.owner_email = _cloudUser.email; row.updated_at = new Date().toISOString();
      if (newData) row.data = newData;
    }
    // いま開いている案件のステータスなら、編集画面側の表示も合わせる
    if (_loadedCloudId === id && typeof window.setQuoteStatus === 'function') {
      const el = document.getElementById('qf-status');
      if (_wonPast !== null) { const wp = document.getElementById('qf-won-past'); if (wp) wp.value = _wonPast ? '1' : ''; }
      if (el && el.value !== status) window.setQuoteStatus(status);
      else if (typeof window.wonPastRenderNote === 'function') window.wonPastRenderNote();
    }
    if (!opts.noRender) {
      _renderStatusChips();
      _renderQpdStats();                               // 上部の件数カードも更新する
      _applyCloudFilter();
    }
    if (opts.quiet) return true;
    quoteShowToast('🔖 ステータスを「' + status + '」に変更しました', 'success', 3000, {
      label: '元に戻す',
      fn: () => cloudSetStatus(rawId, prev),
    });
    // 失注・辞退にしたら、理由を記録できるようにする（あとで統計の受注分析に使う。スキップ可）
    if ((status === '失注' || status === '辞退') && row && !(row.data && row.data.fields && row.data.fields['qf-lost-reason'])) {
      _askLostReason(id, status);
    }
    return true;
  }


  // 失注・辞退の理由を聞く小さな確認画面（ダッシュボードでステータスを変えた直後）。「あとで」で何も保存しない。
  function _askLostReason(id, status) {
    document.getElementById('lostReasonOverlay')?.remove();
    const reasons = window.QF_LOST_REASONS || [];
    const ov = document.createElement('div');
    ov.id = 'lostReasonOverlay'; ov.className = 'confirm-overlay';
    ov.innerHTML =
      '<div class="confirm-dialog" role="dialog" aria-modal="true">' +
        '<h3 class="confirm-title">「' + escHtml(status) + '」の理由を記録しますか？</h3>' +
        '<div class="confirm-body">' +
          '<p>あとで見積の傾向（価格が原因か、当て馬か等）を振り返るのに使います。社内用で、見積書には出ません。</p>' +
          '<select id="lrReason" style="width:100%;margin:6px 0">' +
            '<option value="">— 理由を選ぶ —</option>' + reasons.map(r => '<option value="' + escHtml(r) + '">' + escHtml(r) + '</option>').join('') + '</select>' +
          '<input type="text" id="lrNote" maxlength="200" placeholder="補足（競合の金額・先方のコメントなど）" style="width:100%">' +
        '</div>' +
        '<div class="confirm-actions"><button type="button" class="btn-cancel" id="lrSkip">あとで</button><button type="button" class="btn-primary" id="lrSave">記録する</button></div>' +
      '</div>';
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.querySelector('#lrSkip').onclick = close;
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    ov.querySelector('#lrSave').onclick = async () => {
      const reason = ov.querySelector('#lrReason').value, note = ov.querySelector('#lrNote').value.trim();
      if (!reason && !note) { close(); return; }
      const c = _getClient(); const row = _cloudRows.find(r => r.id === id);
      if (!c || !row || !row.data) { close(); return; }
      const newData = Object.assign({}, row.data, { fields: Object.assign({}, row.data.fields, { 'qf-lost-reason': reason, 'qf-lost-note': note }) });
      const { error } = await c.from(_table()).update({ data: newData, owner_email: _cloudUser.email, updated_at: new Date().toISOString() }).eq('id', id);
      if (error) { quoteShowToast('⚠️ 理由の保存に失敗：' + error.message, 'warn', 5000); return; }
      row.data = newData;
      close();
      quoteShowToast('📉 理由を記録しました', 'success', 2500);
    };
    ov.querySelector('#lrReason').focus();
  }

  // 保留放置の自動復帰（_checkStaleHolds）を、この案件だけ個別に止める/再開する。
  // 意図的に長期保留したい案件で、下書きへ戻されるのを煩わしく感じる場合に使う。
  async function cloudToggleHoldReminder(rawId, off) {
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ 先に Google でログインしてください', 'warn'); return; }
    const id = decodeURIComponent(rawId);
    const row = _cloudRows.find(r => r.id === id);
    if (!row) return;
    const lockedBy = _lockedByOther(row);
    if (lockedBy) {
      quoteShowToast('🔒 ' + _nameFor(lockedBy) + ' さんが作業中のため変更できません', 'warn', 4000);
      return;
    }
    const newData = Object.assign({}, await _freshRowData(id, row), { holdReminderOff: !!off });
    const { error } = await c.from(_table()).update({ data: newData }).eq('id', id);
    if (error) {
      quoteShowToast('⚠️ 更新に失敗：' + error.message, 'warn', 5000);
      return;
    }
    _bodyCacheDrop(id);
    row.data = newData;
    _applyCloudFilter();
    quoteShowToast(off ? '🔕 この案件の保留リマインドを停止しました' : '🔔 この案件の保留リマインドを再開しました', 'success', 3000, {
      label: '元に戻す',
      fn: () => cloudToggleHoldReminder(rawId, !off),
    });
  }

  // ---------- 🔔 料金更新フォロー（暫定提示→最新料金が出たら更新） ----------
  function cloudEditFollow(rawId) { _followEditId = decodeURIComponent(rawId); _applyCloudFilter(); _focusFollowDate(); }
  function cloudCancelFollowEdit() { _followEditId = null; _applyCloudFilter(); }
  function _focusFollowDate() {
    setTimeout(() => { document.querySelector('#qpdListWrap .cloud-follow-edit .cloud-follow-date')?.focus(); }, 0);
  }
  async function _writeFollow(rawId, pf) {   // pf=object で設定／null で解除
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ 先に Google でログインしてください', 'warn'); return false; }
    const id = decodeURIComponent(rawId);
    const row = _cloudRows.find(r => r.id === id);
    if (!row) return false;
    const lockedBy = _lockedByOther(row);
    if (lockedBy) { quoteShowToast('🔒 ' + _nameFor(lockedBy) + ' さんが作業中のため変更できません', 'warn', 4000); return false; }
    const newData = Object.assign({}, await _freshRowData(id, row));
    if (pf) newData.priceFollow = pf; else delete newData.priceFollow;
    const { error } = await c.from(_table()).update({ data: newData }).eq('id', id);
    if (error) { quoteShowToast('⚠️ 更新に失敗：' + error.message, 'warn', 5000); return false; }
    _bodyCacheDrop(id);
    row.data = newData;
    _followEditId = null;
    _applyCloudFilter();
    return true;
  }
  async function cloudSaveFollow(rawId) {
    const wrap = document.getElementById('qpdListWrap');
    const box = wrap && wrap.querySelector('.cloud-follow-edit');
    const due  = (box && box.querySelector('.cloud-follow-date')?.value || '').trim();
    const note = (box && box.querySelector('.cloud-follow-note')?.value || '').trim();
    const ok = await _writeFollow(rawId, { due: due || '', note: note || '', setAt: new Date().toISOString(), setBy: _cloudUser && _cloudUser.email });
    if (ok) quoteShowToast('🔔 料金更新フォローを登録しました' + (due ? '（次回確認：' + due + '）' : ''), 'success', 3000);
  }
  async function cloudClearFollow(rawId) {
    const ok = await _writeFollow(rawId, null);
    if (ok) quoteShowToast('✅ 料金更新フォローを解除しました（更新済み）', 'success', 2500);
  }
  function cloudToggleFollowFilter() {
    _cloudFollowFilter = !_cloudFollowFilter;
    _renderQpdStats();
    _applyCloudFilter();
  }
  function cloudTogglePendingFilter() {
    _cloudPendingFilter = !_cloudPendingFilter;
    _renderQpdStats();
    _applyCloudFilter();
  }

  // ---------- 📝 自由入力で保管 → 📩 未取込 ----------
  // 自由入力で提示した見積の原文を、明細なしの新しい案件として保存してダッシュボードへ戻る。
  // 原文は #qf-import-src（案件データ fields）に持たせるだけで、列の追加（SQL）は不要。
  // 「未取込」は原文あり＋品名のある明細が 0 件の自動判定（email-import.js eiPendingOf）。
  async function cloudStoreRawQuote(o) {
    o = o || {};
    if (!_getClient() || !_cloudUser) { quoteShowToast('⚠️ 保管するには先に Google でログインしてください', 'warn'); return false; }
    // 未保存の確認は、モーダルを開く前（eiOpenStoreFromDashboard → cloudConfirmLeaveUnsaved）に済んでいる
    const prevRef = _unsavedRefForReuse();
    _exitShareEditing();
    _clearQuoteForm();
    _loadedCloudId = null; _loadedCloudTs = null;
    _resetQspChat();
    if (typeof setCurrentQuoteName === 'function') setCurrentQuoteName('');
    _applyShareMode('edit');
    // 保管した案件にも見積もり番号を付ける（あとで取り込む前から、メールの件名・検索に使えるように）
    if (typeof window.maybeAutoFillRef === 'function') window.maybeAutoFillRef({ reuse: prevRef });
    const setV = (id, v) => { const e = document.getElementById(id); if (e && v) e.value = v; };
    setV('qf-customer', o.customer);
    setV('qf-memo', o.memo);
    // 原文は「保管した自由入力」の 1 件目として持たせる（件名があれば、その保管のメモにも）
    const fe = document.getElementById('qf-free-entries');
    if (fe && typeof window.eiMakeEntry === 'function') fe.value = JSON.stringify([window.eiMakeEntry({ text: o.rawText, label: o.memo })]);
    if (typeof window.eiRefreshPendingBanner === 'function') window.eiRefreshPendingBanner();
    const before = _loadedCloudId;
    await cloudSaveCurrent({ toDashboard: true, noFollow: true });
    return !!_loadedCloudId && _loadedCloudId !== before;
  }
  // 既存の案件へ「保管した自由入力」を 1 件足す（案件は開かない・ダッシュボードのカードの「⋯」から）。
  // 案件データだけを更新する（編集ロックで他メンバーが作業中のときは RLS で拒否＝0 行）
  async function cloudAddFreeEntry(rawId, entry) {
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ 保管するには先に Google でログインしてください', 'warn'); return false; }
    const id = decodeURIComponent(rawId);
    const { data: cur, error } = await c.from(_table()).select('data,updated_at').eq('id', id).single();
    if (error || !cur) { quoteShowToast('⚠️ 案件を読み込めませんでした' + (error ? '：' + error.message : ''), 'warn', 5000); return false; }
    const newData = Object.assign({}, cur.data || {});
    newData.fields = Object.assign({}, newData.fields);
    const list = (typeof window.eiFreeEntriesOf === 'function') ? window.eiFreeEntriesOf(cur.data) : [];   // 旧形式の原文も 1 件として引き継ぐ
    list.push(entry);
    newData.fields['qf-free-entries'] = JSON.stringify(list);
    const nowIso = new Date().toISOString();
    const { data: upd, error: e2 } = await c.from(_table())
      .update({ data: newData, owner_email: _cloudUser.email, updated_at: nowIso }).eq('id', id).select('id');
    if (e2) { quoteShowToast('⚠️ 保管に失敗：' + e2.message, 'warn', 5000); return false; }
    if (!upd || !upd.length) { quoteShowToast('🔒 他メンバーが編集中のため保管できません（作業が終わってからお試しください）', 'warn', 6500); return false; }
    // この案件を画面で開いている場合は、画面側にも反映（あとの保存で消さない）
    if (_loadedCloudId === id) {
      const el = document.getElementById('qf-free-entries');
      if (el) el.value = JSON.stringify(list);
      _loadedCloudTs = nowIso;
      if (typeof window.eiRefreshPendingBanner === 'function') window.eiRefreshPendingBanner();
    }
    quoteShowToast('📝 自由入力を保管しました（📩 未取込）', 'success', 3500);
    cloudListPresets(true);
    return true;
  }
  // 案件を開かずに、案件データ fields の一部だけを書き換える共通の入口（📦 受注後の業務の進捗 ops-progress.js が使う）。
  // patch＝{ 'qf-xxx': 文字列 }。他メンバーが編集中なら書かない（RLS でも 0 行）。画面で開いている案件なら隠し入力にも反映（あとの保存で消さない）。
  // opts.comment があれば申し送り（quote_comments）にも 1 行残す。戻り値 true＝書けた
  async function cloudWriteCaseFields(rawId, patch, opts) {
    opts = opts || {};
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ 先に Google でログインしてください', 'warn'); return false; }
    const id = decodeURIComponent(rawId);
    const row = _cloudRows.find(r => r.id === id);
    const lockedBy = row ? _lockedByOther(row) : null;
    if (lockedBy) { quoteShowToast('🔒 ' + _nameFor(lockedBy) + ' さんが作業中のため変更できません（作業が終わってからお試しください）', 'warn', 5000); return false; }
    const me = _cloudUser.email;
    let base, newData, nowIso, upd, error;
    // 🤝 opts.merge（2026-12・同時に直しても消えない）：読み直した最新の中身を渡し、重ねた patch を返してもらう。
    //   読み直してから書くまでの間にほかの人が保存していたら（updated_at が変わっていたら）、もう 1 回だけ読み直して重ね直す
    for (let tries = 0; ; tries++) {
      let fresh = null;
      if (typeof opts.merge === 'function') {
        fresh = await _freshRowMeta(id);
        base = fresh ? fresh.data : ((row && row.data) || undefined);
      } else base = await _freshRowData(id, row);
      if (!base) { quoteShowToast('⚠️ 案件を読み込めませんでした', 'warn', 4000); return false; }
      if (typeof opts.merge === 'function') {
        const mp = await opts.merge(base.fields || {}, { by: fresh ? fresh.owner_email || '' : '', at: fresh ? fresh.updated_at || '' : '' });
        if (!mp) return false;   // やめた（ぶつかった所を選ぶ窓で［やめる］）
        patch = mp;
      }
      nowIso = new Date().toISOString();
      newData = Object.assign({}, base, { fields: Object.assign({}, base.fields, patch) });
      let q = c.from(_table()).update({ data: newData, owner_email: me, updated_at: nowIso }).eq('id', id);
      if (fresh && fresh.updated_at) q = q.eq('updated_at', fresh.updated_at);
      ({ data: upd, error } = await q.select('id'));
      if (error || (upd && upd.length) || !fresh || !fresh.updated_at || tries >= 2) break;
      const now2 = await _freshRowMeta(id);   // 0 行：ほかの人が先に保存した（もう一度重ねる）か、編集ロック
      if (!now2 || now2.updated_at === fresh.updated_at) break;
    }
    if (error) { quoteShowToast('⚠️ 保存に失敗：' + error.message, 'warn', 5000); return false; }
    if (!upd || !upd.length) { quoteShowToast('🔒 他メンバーが編集中のため変更できません（作業が終わってからお試しください）', 'warn', 6000); return false; }
    if (row) { row.data = newData; row.owner_email = me; row.updated_at = nowIso; }
    _bodyCacheDrop(id);
    if (_loadedCloudId === id) {
      Object.keys(patch).forEach(k => { const el = document.getElementById(k); if (el) el.value = patch[k]; });
      _loadedCloudTs = nowIso;
    }
    if (opts.comment) await _followPostComment(c, id, opts.comment);
    if (!opts.noRender) _applyCloudFilter();
    return true;
  }
  // 👀 進行管理で開いている案件を、ほかの人が保存したとき（ops-progress.js presOnSaved）：その案件の fields だけを読み直して一覧の控えへ入れる。
  //   明細（rows）は読まない（fields だけ・通信量）。戻り値＝控えの行（読めなければ null）
  async function cloudReloadCaseFields(id) {
    const c = _getClient();
    if (!c || !_cloudUser) return null;
    const row = _cloudRows.find(r => r.id === id); if (!row) return null;
    let r = null;
    try { const res = await c.from(_table()).select('updated_at,owner_email,fields:data->fields').eq('id', id).single(); if (!res.error && res.data) r = res.data; } catch (e) { r = null; }
    const fields = r && (r.fields || (r.data && r.data.fields));
    if (!fields || typeof fields !== 'object') return null;
    row.data = Object.assign({}, row.data, { fields: Object.assign({}, (row.data && row.data.fields) || {}, fields) });
    if (r.updated_at) row.updated_at = r.updated_at;
    if (r.owner_email) row.owner_email = r.owner_email;
    _bodyCacheDrop(id);
    if (_loadedCloudId === id) { const el = document.getElementById('qf-ops'); if (el && typeof fields['qf-ops'] === 'string') el.value = fields['qf-ops']; }   // 見積の画面でも開いていれば、作業カードの隠し項目だけそろえる
    return row;
  }
  // ================================================================
  // ========== 🙋 フォロー担当（案件ごとに 1 人・アプリ内で宣言／引き継ぎ） ==========
  // ================================================================
  // 「誰がこの案件を見ているか」を口頭ではなくアプリで宣言する。案件データ fields の qf-follower（メール・空＝未フォロー）と
  // qf-follow-log（引き継ぎの履歴・新しい順・最大 30 件）に持つ＝SQL 不要。評価・集計ではなく、割り振りの目安のための表示。
  // ※ 「🔔 要フォロー」（料金フォロー＝価格の更新確認）とは別の概念。
  // 画面への表示は今は止めている（機能・データの扱いは残してある）。出すとき：localStorage `fwd.follow`＝'1'、または URL に ?follow=1、
  // 恒久的に出すなら下の関数を `return true` にする。止めている間は、保存・コピーでも担当を書かない（表示を戻した時に過去分が食い違わないように）
  function _followOn() {
    try { return localStorage.getItem('fwd.follow') === '1' || /[?&]follow=1(&|$)/.test(location.search); } catch (e) { return false; }
  }
  const FOLLOW_ENDED = ['受注', '失注', '辞退', '保留'];
  const FOLLOW_LOG_MAX = 30;
  function _followerOf(r) {
    const f = r && r.data && r.data.fields && r.data.fields['qf-follower'];
    return (typeof f === 'string' && f.trim()) ? f.trim() : '';
  }
  function _followLogOf(r) {
    try {
      const v = JSON.parse((r && r.data && r.data.fields && r.data.fields['qf-follow-log']) || '[]');
      return Array.isArray(v) ? v.filter(e => e && typeof e === 'object') : [];
    } catch (e) { return []; }
  }
  // 進行中の案件（受注・失注・辞退・保留は担当の割り振り対象にしない）
  function _isActiveCase(r) { return !FOLLOW_ENDED.includes(_normalizeStatus(r && r.status) || CLOUD_STATUS_DEFAULT); }
  // 担当に選べる人（プロフィールのあるメンバー＋いま担当になっている人＋自分）
  function _followMembers() {
    const set = new Set(Object.keys(_profileMap).concat(Object.keys(_profileAv)));
    _cloudRows.forEach(r => { const f = _followerOf(r); if (f) set.add(f); });
    if (_cloudUser && _cloudUser.email) set.add(_cloudUser.email);
    return Array.from(set).filter(Boolean).sort((a, b) => _nameFor(a).localeCompare(_nameFor(b), 'ja'));
  }
  function _followChipHtml(r, lockedBy) {
    if (!_followOn()) return '';
    const f = _followerOf(r), me = (_cloudUser && _cloudUser.email) || '';
    const ended = !_isActiveCase(r);
    const idAttr = encodeURIComponent(r.id).replace(/'/g, '%27');
    if (!f) {
      if (ended) return '';
      return '<span class="cc3-follow is-none" title="まだ誰もフォローを宣言していません"><span class="cc3-fl-l">担当</span><b>未フォロー</b>' +
        (lockedBy ? '' : '<button type="button" class="cc3-fl-btn" onclick="event.stopPropagation();cloudFollowMe(\'' + idAttr + '\')">🙋 フォローする</button>') + '</span>';
    }
    const nm = _nameFor(f), a = _avatarFor(f, nm), mine = f === me;
    return '<span class="cc3-follow' + (mine ? ' is-me' : '') + (ended ? ' is-ended' : '') + '" title="' + escHtml(f + (mine ? '（あなた）' : '')) + '">' +
      '<span class="cc3-fl-l">担当</span><span class="cc3-av" style="background:' + a.color + '">' + escHtml(a.label || '?') + '</span>' +
      '<b>' + escHtml(nm) + (mine ? '・あなた' : '') + '</b><small>フォロー中</small>' +
      ((ended || lockedBy || mine) ? '' : '<button type="button" class="cc3-fl-btn" onclick="event.stopPropagation();cloudFollowMe(\'' + idAttr + '\')">🔁 引き継ぐ</button>') +
      '</span>';
  }
  // 申し送りへ自動で 1 行残す（失敗しても担当の変更は成功のまま）
  async function _followPostComment(c, id, body) {
    try { await c.from('quote_comments').insert({ preset_id: id, body, created_by: _cloudUser.email }); } catch (e) {}
    delete _dashChatCache[id];
  }
  // 担当を書き換える本体。toEmail が空なら担当を外す。戻り値 true＝書けた
  async function _followWrite(rawId, toEmail, note) {
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ 先に Google でログインしてください', 'warn'); return false; }
    const id = decodeURIComponent(rawId);
    const row = _cloudRows.find(r => r.id === id);
    const lockedBy = row ? _lockedByOther(row) : null;
    if (lockedBy) { quoteShowToast('🔒 ' + _nameFor(lockedBy) + ' さんが作業中のため変更できません（作業が終わってからお試しください）', 'warn', 5000); return false; }
    const base = await _freshRowData(id, row);
    if (!base) { quoteShowToast('⚠️ 案件を読み込めませんでした', 'warn', 4000); return false; }
    const fromEmail = _followerOf({ data: base });
    toEmail = toEmail || '';
    if (fromEmail === toEmail) return true;
    const me = _cloudUser.email, nowIso = new Date().toISOString();
    const log = _followLogOf({ data: base });
    log.unshift({ from: fromEmail, to: toEmail, at: nowIso, by: me, note: note || '' });
    if (log.length > FOLLOW_LOG_MAX) log.length = FOLLOW_LOG_MAX;
    const newData = Object.assign({}, base, { fields: Object.assign({}, base.fields, { 'qf-follower': toEmail, 'qf-follow-log': JSON.stringify(log) }) });
    const { data: upd, error } = await c.from(_table())
      .update({ data: newData, owner_email: me, updated_at: nowIso }).eq('id', id).select('id');
    if (error) { quoteShowToast('⚠️ フォローの変更に失敗：' + error.message, 'warn', 5000); return false; }
    if (!upd || !upd.length) { quoteShowToast('🔒 他メンバーが編集中のため変更できません（作業が終わってからお試しください）', 'warn', 6000); return false; }
    if (row) { row.data = newData; row.owner_email = me; row.updated_at = nowIso; }
    _bodyCacheDrop(id);
    if (_loadedCloudId === id) {   // 画面で開いている案件：編集画面側にも反映（あとの保存で戻さない）
      const f1 = document.getElementById('qf-follower'), f2 = document.getElementById('qf-follow-log');
      if (f1) f1.value = toEmail;
      if (f2) f2.value = JSON.stringify(log);
      _loadedCloudTs = nowIso;
      _renderFollowInfo();
    }
    const who = _nameFor(me);
    let msg;
    if (!toEmail) msg = '🙌 ' + _nameFor(fromEmail) + ' さんがフォローを外しました' + (note ? '（' + note + '）' : '');
    else if (!fromEmail) msg = toEmail === me ? '🙋 ' + who + ' さんがフォローします' : '🙋 ' + _nameFor(toEmail) + ' さんをフォロー担当にしました（' + who + ' さんが指定）' + (note ? '／' + note : '');
    else msg = '🔁 ' + _nameFor(fromEmail) + ' → ' + _nameFor(toEmail) + ' に引き継ぎ' + (toEmail === me ? '' : '（' + who + ' さんが指定）') + (note ? '／' + note : '');
    await _followPostComment(c, id, msg);
    _applyCloudFilter();
    return true;
  }
  // 確認画面に差し込む入力部品（引き継ぎ先の選択・ひと言メモ）
  function _followDialogBody(opt) {
    const box = document.createElement('div'); box.className = 'fl-dlg';
    let sel = null;
    if (opt.pick) {
      const lab = document.createElement('label'); lab.textContent = '担当にする人';
      sel = document.createElement('select'); sel.className = 'fl-dlg-sel';
      _followMembers().forEach(em => { const o = document.createElement('option'); o.value = em; o.textContent = _nameFor(em) + (em === (_cloudUser && _cloudUser.email) ? '（あなた）' : ''); if (em === opt.pick) o.selected = true; sel.appendChild(o); });
      lab.appendChild(sel); box.appendChild(lab);
    }
    const lab2 = document.createElement('label'); lab2.textContent = 'ひと言（任意・申し送りに残ります）';
    const note = document.createElement('input'); note.type = 'text'; note.className = 'fl-dlg-note'; note.maxLength = 120; note.placeholder = '例：見積は作成済み。お客様の返答待ちです';
    lab2.appendChild(note); box.appendChild(lab2);
    return { el: box, sel, note };
  }
  async function _followConfirm(opts) {
    if (typeof window.uiConfirm !== 'function') return { ok: true, note: '', to: opts.pick || '' };
    const b = _followDialogBody(opts);
    const ok = await window.uiConfirm({ title: opts.title, lines: opts.lines, okLabel: opts.okLabel, content: b.el });
    return { ok, note: (b.note.value || '').trim(), to: b.sel ? b.sel.value : '' };
  }
  // 確認画面を出す前に、編集ロック中（他メンバーが作業中）なら止める（入力してから拒否されないように）
  function _followBlocked(rawId) {
    const id = decodeURIComponent(rawId), row = _cloudRows.find(r => r.id === id);
    const lb = row ? _lockedByOther(row) : null;
    if (lb) quoteShowToast('🔒 ' + _nameFor(lb) + ' さんが作業中のため変更できません（作業が終わってからお試しください）', 'warn', 5000);
    return !!lb;
  }
  // 「フォローする」：誰も担当でなければその場で宣言／ほかの人が担当なら引き継ぐ（ひと言つき）
  async function cloudFollowMe(rawId) {
    if (!_cloudUser) { quoteShowToast('⚠️ 先に Google でログインしてください', 'warn'); return; }
    const id = decodeURIComponent(rawId), row = _cloudRows.find(r => r.id === id);
    if (_followBlocked(rawId)) return;
    const cur = row ? _followerOf(row) : '', me = _cloudUser.email;
    if (cur === me) { quoteShowToast('ℹ️ すでにあなたがフォロー中です', 'info', 2500); return; }
    if (!cur) {
      if (await _followWrite(rawId, me, '')) quoteShowToast('🙋 この案件をフォローします', 'success', 3000);
      return;
    }
    const r = await _followConfirm({ title: '担当を引き継ぎますか？', lines: ['いまは ' + _nameFor(cur) + ' さんがフォローしています。あなたが引き継ぎます（申し送りに記録されます）。'], okLabel: '引き継ぐ' });
    if (!r.ok) return;
    if (await _followWrite(rawId, me, r.note)) quoteShowToast('🔁 ' + _nameFor(cur) + ' さんから引き継ぎました', 'success', 3000);
  }
  // 「担当を渡す…」：メンバーを選んで担当にする（未フォローの案件を割り振るときにも）
  async function cloudFollowAssign(rawId) {
    if (!_cloudUser) { quoteShowToast('⚠️ 先に Google でログインしてください', 'warn'); return; }
    const id = decodeURIComponent(rawId), row = _cloudRows.find(r => r.id === id);
    if (_followBlocked(rawId)) return;
    const cur = row ? _followerOf(row) : '';
    const r = await _followConfirm({ title: '担当を割り当てますか？', lines: [cur ? 'いまの担当は ' + _nameFor(cur) + ' さんです。' : 'いまは誰もフォローしていません。'], okLabel: '担当にする', pick: cur || _cloudUser.email });
    if (!r.ok || !r.to) return;
    if (r.to === cur) { quoteShowToast('ℹ️ すでにその人が担当です', 'info', 2500); return; }
    if (await _followWrite(rawId, r.to, r.note)) quoteShowToast('🙋 ' + _nameFor(r.to) + ' さんを担当にしました', 'success', 3000);
  }
  async function cloudFollowRelease(rawId) {
    if (!_cloudUser) { quoteShowToast('⚠️ 先に Google でログインしてください', 'warn'); return; }
    const id = decodeURIComponent(rawId), row = _cloudRows.find(r => r.id === id);
    if (_followBlocked(rawId)) return;
    const cur = row ? _followerOf(row) : '';
    if (!cur) return;
    const r = await _followConfirm({ title: 'フォローを外しますか？', lines: [_nameFor(cur) + ' さんの担当を外し、「未フォロー」に戻します。'], okLabel: '外す' });
    if (!r.ok) return;
    if (await _followWrite(rawId, '', r.note)) quoteShowToast('🙌 フォローを外しました', 'success', 3000, { label: '元に戻す', fn: () => _followWrite(rawId, cur, '') });
  }
  // 編集画面の「担当」表示（案件名の下）。未保存の新規案件は「保存するとあなたが担当になります」
  function _renderFollowInfo() {
    const box = document.getElementById('qfFollowInfo');
    if (!box) return;
    const f = ((document.getElementById('qf-follower') || {}).value || '').trim();
    const me = (_cloudUser && _cloudUser.email) || '';
    if (!_cloudUser || !_followOn()) { box.hidden = true; return; }
    box.hidden = false;
    if (!_loadedCloudId) { box.innerHTML = '<span class="fl-i-l">担当</span><span class="fl-i-t">保存すると、あなたがフォロー担当になります</span>'; return; }
    const id = encodeURIComponent(_loadedCloudId).replace(/'/g, '%27');
    const canAct = _shareMode !== 'view';   // 閲覧中はフォーム全体が操作不可（inert）なので、ボタンは編集中だけ（ダッシュボードのカードからも変えられる）
    if (!f) { box.innerHTML = '<span class="fl-i-l">担当</span><b class="fl-i-none">未フォロー</b>' + (canAct ? '<button type="button" class="fl-i-btn" onclick="cloudFollowMe(\'' + id + '\')">🙋 フォローする</button>' : ''); return; }
    const nm = _nameFor(f), a = _avatarFor(f, nm);
    box.innerHTML = '<span class="fl-i-l">担当</span><span class="cc3-av" style="background:' + a.color + '">' + escHtml(a.label || '?') + '</span><b>' + escHtml(nm) + (f === me ? '・あなた' : '') + '</b><small>フォロー中</small>' +
      (!canAct ? '' : f === me ? '<button type="button" class="fl-i-btn" onclick="cloudFollowAssign(\'' + id + '\')">担当を渡す…</button>' : '<button type="button" class="fl-i-btn" onclick="cloudFollowMe(\'' + id + '\')">🔁 引き継ぐ</button>');
  }
  window.cloudRenderFollowInfo = _renderFollowInfo;
  // ダッシュボード上部の「人ごとの持ち件数」（js/quote/dash-top.js）。数と期限が近い件数だけ（順位や色の判定は付けない）
  window.cloudFollowSummary = function () {
    if (!_followOn()) return null;
    const me = (_cloudUser && _cloudUser.email) || '';
    const today = _todayStart(), per = {};
    let none = 0;
    _followMembers().forEach(em => { per[em] = { email: em, name: _nameFor(em), n: 0, soon: 0, me: em === me }; });
    _cloudRows.forEach(r => {
      if (!_isActiveCase(r)) return;
      const f = _followerOf(r);
      if (!f) { none++; return; }
      const p = per[f] || (per[f] = { email: f, name: _nameFor(f), n: 0, soon: 0, me: f === me });
      p.n++;
      const due = r.data && r.data.fields && r.data.fields['qf-due'];
      if (due) { const d = new Date(due); if (!isNaN(d.getTime()) && Math.round((d.getTime() - today) / 86400000) <= 1) p.soon++; }
    });
    const people = Object.keys(per).map(k => per[k]).sort((a, b) => (b.me - a.me) || (b.n - a.n) || a.name.localeCompare(b.name, 'ja'));
    return { people, none, filter: _cloudFilterFollower };
  };
  // 担当での絞り込み：メール＝その人／'__none' ＝未フォロー（進行中のみ）。同じものをもう一度押すと解除
  function cloudFilterFollower(v) {
    v = v || '';
    _cloudFilterFollower = (_cloudFilterFollower === v) ? '' : v;
    _applyCloudFilter();
  }

  // ダッシュボードの「📩 未取込」から、その案件を開いて保管した原文の取り込みを始める
  async function cloudOpenPendingImport(rawId) {
    if (!(await _confirmLeaveUnsaved('別の案件を開く'))) return;
    await cloudLoadPreset(rawId);
    if (typeof window.eiOpenStored === 'function') window.eiOpenStored();
  }

  // ---------- 🏷️ 案件タグ（ダッシュボードから直接編集） ----------
  async function _cloudUpdateTags(rawId, nextTags) {
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ 先に Google でログインしてください', 'warn'); return false; }
    const id = decodeURIComponent(rawId);
    const row = _cloudRows.find(r => r.id === id);
    if (!row) return false;
    const lockedBy = _lockedByOther(row);
    if (lockedBy) {
      quoteShowToast('🔒 ' + _nameFor(lockedBy) + ' さんが作業中のため変更できません', 'warn', 4000);
      return false;
    }
    const { error } = await c.from(_table()).update({ tags: nextTags }).eq('id', id);
    if (error) {
      const msg = /schema cache|could not find the .?tags.? column|does not exist/i.test(error.message || '')
        ? '⚠️ タグ列が未作成です（docs/sql/quote-preset-tags.sql を実行してください）'
        : '⚠️ タグの更新に失敗：' + error.message;
      quoteShowToast(msg, 'warn', 6000);
      return false;
    }
    row.tags = nextTags;
    _renderTagChips();
    _applyCloudFilter();
    return true;
  }

  function cloudAddTag(rawId) {
    const t = (prompt('追加するタグを入力してください（例：至急／リピート客）') || '').trim();
    if (!t) return;
    const id = decodeURIComponent(rawId);
    const row = _cloudRows.find(r => r.id === id);
    const cur = (row && Array.isArray(row.tags)) ? row.tags : [];
    if (cur.includes(t)) { quoteShowToast('ℹ️ すでに付いています', 'info', 2500); return; }
    _cloudUpdateTags(rawId, [...cur, t]);
  }

  function cloudRemoveTag(rawId, tagIdx) {
    const id = decodeURIComponent(rawId);
    const row = _cloudRows.find(r => r.id === id);
    const cur = (row && Array.isArray(row.tags)) ? row.tags : [];
    const tag = cur[tagIdx];
    if (tag == null) return;
    _cloudUpdateTags(rawId, cur.filter((_, i) => i !== tagIdx));
  }

  window.cloudFilterTag  = cloudFilterTag;
  window.cloudTagChipsToggleExpand = cloudTagChipsToggleExpand;
  window.dashOpenCardChat = function (idAttr) {
    const id = decodeURIComponent(idAttr), c = [...document.querySelectorAll('#qpdListWrap .cloud-card-chat')].find(x => x.dataset.cid === id);
    if (!c) return;
    if (!c.classList.contains('ccc-open')) { const t = c.querySelector('.ccc-toggle'); if (t) t.click(); }
    c.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const i = c.querySelector('.ccc-input'); if (i) setTimeout(() => i.focus(), 150);
  };
  window.cloudTagToggle = cloudTagToggle; window.cloudTagClear = cloudTagClear; window.cloudTagSetMode = cloudTagSetMode; window.cloudTagState = cloudTagState;
  window.cloudPersonState = cloudPersonState; window.cloudFilterPerson = cloudFilterPerson;
  window.cloudPrioState = cloudPrioState; window.cloudFilterPrio = cloudFilterPrio;
  window.qpdTagQuickFilterInput  = qpdTagQuickFilterInput;
  window.qpdTagQuickFilterCommit = qpdTagQuickFilterCommit;
  window.cloudAddTag     = cloudAddTag;
  window.cloudRemoveTag  = cloudRemoveTag;

  // ref（見積もり番号）・tags（案件タグ）のように後から追加した列は、
  // マイグレーション未実行の環境でも保存自体は落ちないようにしたい。
  // "column ... <col> ... does not exist" エラーのときだけ、その列を除いて
  // 自動的に再試行する（複数列が未マイグレーションでも1列ずつ間引いて収束する）。
  // buildAndRun(excluded: Set<string>) は、excluded に入っている列名を payload から
  // 除いて実際に Supabase を呼ぶ関数。
  async function _withOptionalCols(colNames, buildAndRun) {
    const excluded = new Set();
    for (;;) {
      const resp = await buildAndRun(excluded);
      if (!resp.error) return resp;
      const msg = resp.error.message || '';
      const missing = colNames.find(col => !excluded.has(col) &&
        new RegExp('column .*\\b' + col + '\\b.* does not exist|could not find the .?' + col + '.? column', 'i').test(msg));
      if (!missing) return resp;   // 無関係のエラー、またはこれ以上間引けない
      excluded.add(missing);
    }
  }

  // 案件 data（gatherAllData() の出力）から、一覧・検索用に列へ昇格する値を取り出す。
  // 保存（cloudSaveCurrent）とブラウザ保存からの移行（cloudMigrateLocalPresets）で共通。
  function _presetColumns(data) {
    const f = (data && data.fields) || {};
    const customer       = (f['qf-customer']    || '').trim() || null;
    const person         = (f['qf-person']      || '').trim() || null;
    const ref            = (f['qf-ref']         || '').trim() || null;
    // 案（パターン）が複数あるときは、全部の案の輸送モード・貿易条件を「／」でつなぐ（constants.js quoteCaseConds）
    const _cc = window.quoteCaseConds ? window.quoteCaseConds(f) : null;
    const incoterms      = (_cc ? _cc.incoterms : (f['cond-incoterms'] || '').trim()) || null;
    const transport_mode = (_cc ? _cc.mode      : (f['cond-mode']       || '').trim()) || null;
    const status         = (f['qf-status']      || '').trim() || CLOUD_STATUS_DEFAULT;
    // 複数航路（z2-routes-data）対応：単一フィールドが空なら航路配列から収集
    let pol     = (f['z2Pol']     || '').trim() || null;
    let pod     = (f['z2Pod']     || '').trim() || null;
    let carrier = (f['z2Carrier'] || '').trim() || null;
    if (!pol && !pod && !carrier) {
      try {
        const rts = JSON.parse(f['z2-routes-data'] || '[]');
        if (Array.isArray(rts) && rts.length) {
          pol     = rts.map(r => r.pol).filter(Boolean).join(', ')     || null;
          pod     = rts.map(r => r.pod).filter(Boolean).join(', ')     || null;
          carrier = rts.map(r => r.carrier).filter(Boolean).join(', ') || null;
        }
      } catch(e) {}
    }
    // 案件タグ（qf-tags-data は編集画面のタグ入力が書き込む JSON 配列文字列）
    let tags = [];
    try {
      const parsed = JSON.parse(f['qf-tags-data'] || '[]');
      if (Array.isArray(parsed)) tags = parsed.map(t => String(t || '').trim()).filter(Boolean);
    } catch(e) {}

    return { customer, person, ref, incoterms, transport_mode, status, pol, pod, carrier, tags };
  }

  // ---------- 保存（同名は上書き） ----------
  // 保存中の二重実行（Ctrl+S 連打・ボタン連打）を防ぐ。新規案件だと同名の行が2件できてしまうため。
  let _saveInFlight = false;
  async function cloudSaveCurrent(opts) {
    if (_saveInFlight) return;
    _saveInFlight = true;
    const _frz = [document.querySelector('#tab-quote-make .quote-main'), document.getElementById('rmSheet')].filter(e => e && !e.inert);
    _frz.forEach(e => { e.inert = true; e.classList.add('qm-saving'); });
    try { return await _cloudSaveCurrentImpl(opts); }
    finally {
      _saveInFlight = false;
      // 保存に成功すると閲覧モード（_applyShareMode が inert を決める）。失敗して編集中のままなら元に戻す
      _frz.forEach(e => { e.classList.remove('qm-saving'); if (e.id === 'rmSheet' || _shareMode === 'edit') e.inert = false; });   // 引き出しの中は rmsApplyMode が決める
    }
  }
  async function _cloudSaveCurrentImpl(opts) {
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ 先に Google でログインしてください', 'warn'); return; }
    // 保存名：読込中の案件名を優先（コピー元と名前が被っても混同しない）。未ロードなら自動生成
    const _loadedDisplayName = (document.getElementById('currentQuoteName')?.dataset.name || '').trim();
    const name = _loadedDisplayName
      || ((typeof _buildDefaultPresetName === 'function')
          ? _buildDefaultPresetName()
          : ('一時保存_' + new Date().toISOString().slice(0, 10).replace(/-/g, '')));

    const data = gatherAllData();
    const subcons = _extractSubcons(data);
    // 検索・一覧用の主要項目を data から昇格（顧客名・担当者・航路・タグなど）
    const { customer, person, ref, incoterms, transport_mode, status, pol, pod, carrier, tags } = _presetColumns(data);

    // ロード済みIDがある場合はID直接更新（コピー元と名前が被っても安全）。なければ同名チェック
    let existingId = _loadedCloudId || null;
    if (!existingId) {
      const { data: byName, error: selErr } = await c
        .from(_table()).select('id').eq('name', name).limit(1);
      if (selErr) { quoteShowToast('⚠️ 確認に失敗：' + selErr.message, 'warn', 5000); return; }
      if (byName && byName.length) existingId = byName[0].id;
    }

    let resp;
    if (existingId) {
      const exId = existingId;
      // 保存の直前に、いまも編集権を持っているかを確かめる（管理者が強制解放していたら保存しない）
      if (_lockHeldId === exId && !(await _lockCheck(exId))) return;
      // フェーズ1：競合検知 — 自分がロードした後に他者が更新していないか
      let confirmed = false;
      if (exId === _loadedCloudId && _loadedCloudTs) {
        const { data: cur } = await c.from(_table())
          .select('updated_at,owner_email').eq('id', exId).single();
        if (cur && cur.updated_at && cur.updated_at !== _loadedCloudTs) {
          const who  = _nameFor(cur.owner_email);
          const when = new Date(cur.updated_at).toLocaleString('ja-JP',
            { month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' });
          if (!confirm('⚠️ あなたが読み込んだ後に ' + who + ' さんが ' + when +
                       ' に更新しています。\nこのまま保存すると相手の変更を上書きします。続けますか？')) return;
          confirmed = true;   // 競合確認＝上書き合意とみなす
        }
      }
      // ロードしていない同名レコード（既存別案件）を上書きする場合のみ確認
      if (!confirmed && exId !== _loadedCloudId && !confirm('共有プリセット「' + name + '」が既にあります。上書きしますか？')) return;
      const nowIso = new Date().toISOString();
      // 上書き時は作成者は維持（ステータスはフォームの qf-status 値で更新）
      resp = await _withOptionalCols(['ref', 'tags'], excluded => c.from(_table())
        .update(Object.assign(
          { data, subcons, status, customer, person, incoterms, transport_mode, pol, pod, carrier,
            owner_email: _cloudUser.email, updated_at: nowIso },
          excluded.has('ref')  ? {} : { ref },
          excluded.has('tags') ? {} : { tags }
        ))
        .eq('id', exId)
        .select('id'));
      // 編集ロックで拒否されると エラー無しで 0 行（RLS）。他メンバー編集中＝上書き不可。
      if (!resp.error && (!resp.data || !resp.data.length)) {
        quoteShowToast('🔒 他メンバーが編集中のため上書き保存できません（読込し直すと最新になります）', 'warn', 6500);
        return;
      }
      if (!resp.error) { _loadedCloudId = exId; _loadedCloudTs = nowIso; }  // 自分の保存を基準時刻に更新
    } else {
      // 新しく作った案件は、作った人が最初のフォロー担当（自由入力の保管だけは「未フォロー」のまま＝割り振り待ち）
      if (_followOn() && (!opts || !opts.noFollow)) {
        data.fields = data.fields || {};
        if (!String(data.fields['qf-follower'] || '').trim()) data.fields['qf-follower'] = _cloudUser.email;
      }
      resp = await _withOptionalCols(['ref', 'tags'], excluded => c.from(_table())
        .insert(Object.assign(
          { name, data, subcons, status, customer, person, incoterms, transport_mode, pol, pod, carrier,
            owner_email: _cloudUser.email,
            created_by:  _cloudUser.email },
          excluded.has('ref')  ? {} : { ref },
          excluded.has('tags') ? {} : { tags }
        ))
        .select('id,updated_at').single());
      if (!resp.error && resp.data) {   // 新規作成：競合検知の基準にも採用
        _loadedCloudId = resp.data.id;
        _loadedCloudTs = resp.data.updated_at || new Date().toISOString();
        _resetQspChat();   // 保存した案件の申し送りに切り替える（まだ無ければ「まだコメントはありません」）
        if (window.adminApplyCreatorToNew) await window.adminApplyCreatorToNew(resp.data.id);   // 管理者の一時機能：指定した作成者に付け替え（admin-creator-edit.js）
      }
    }
    if (resp.error) { quoteShowToast('⚠️ 保存に失敗：' + resp.error.message, 'warn', 5000); return; }

    // 保存＝作業終了：ロックと Presence（作業中）を解放し、閲覧モードへ移行
    const savedId = existingId || (resp.data && resp.data.id);
    if (savedId) { _loadedCloudId = savedId; }
    if (typeof window.sqOnActivate === 'function') window.sqOnActivate();
    _exitShareEditing();          // Presence untrack + ロック解放
    _applyShareMode('view');      // 閲覧モードへ（他メンバーが編集可能に）
    qfRenderAttachments();        // 保存後は添付フィールドが使える（preset_id 確定）
    _resetQuoteDirty();           // 保存済み＝未保存なし
    _draftClear(savedId); _draftBarHide();   // 保存できたので、放置時の下書きは不要

    cloudListPresets();
    // 保存後の遷移：stay＝この案件に留まる／toDashboard＝ダッシュボードへ戻る。
    // どちらでもないときは、この見積を表示したまま、お知らせに［📊 ダッシュボードへ］を出す。
    // （以前はブラウザ標準の confirm で聞いていたが、閉じるまで画面全体が止まり、
    //   速さの記録にも「押してから 5〜30 秒」と残っていたため、止まらないお知らせにした・2027-01）
    if (opts && opts.toDashboard === true) {
      quoteShowToast('💾 「' + name + '」を保存して作業終了しました', 'success', 3500);
      qpShowDashboard(); return true;
    }
    if (opts && opts.stay === true) {
      quoteShowToast('💾 「' + name + '」を保存して作業終了しました', 'success', 3500);
      return true;
    }
    quoteShowToast('💾 「' + name + '」を保存しました', 'success', 8000,
      { label: '📊 ダッシュボードへ', fn: () => qpShowDashboard() });
    return true;   // 保存できた
  }

  // ---------- 読込 ----------
  // ---------- 簡易プレビュー ----------

  function _cpKV(k, v) {
    return `<div class="cp-kv"><span class="cp-kv-k">${escHtml(k)}</span><span class="cp-kv-v">${escHtml(String(v || ''))}</span></div>`;
  }

  // プレビュー中の案件の航路（チェックして現在の見積へ追加できる）。添字は data-ridx
  let _cpRoutes = [];
  function _cpRouteKV(k, v, idx, checked) {
    return `<div class="cp-kv cp-kv-route"><label class="cp-route-pick"><input type="checkbox" class="cp-route-chk" data-ridx="${idx}"${checked ? ' checked' : ''} onchange="cpUpdateRouteCount()" title="この航路を現在の見積へ追加する"></label>`
      + `<span class="cp-kv-k">${escHtml(k)}</span><span class="cp-kv-v">${escHtml(String(v || ''))}</span></div>`;
  }

  function _cpRenderCondInfo(fields, opts) {
    _cpRoutes = [];
    const canCopyRoutes = !(opts && opts.noRouteCopy);
    if (!fields || !Object.keys(fields).length) {
      return '<div class="cp-cond-empty">引き合い条件情報なし</div>';
    }
    const f = fields;
    const condRows = [];

    const dir = f['cond-direction'];
    if (dir) condRows.push(_cpKV('方向', dirLabel(dir) || dir));
    if (f['cond-incoterms']) condRows.push(_cpKV('インコタームズ', f['cond-incoterms']));
    if (f['cond-handling']) condRows.push(_cpKV('荷役条件', f['cond-handling']));
    if (f['cond-mode'])      condRows.push(_cpKV('輸送モード', f['cond-mode']));
    const ins = f['cond-insurance-on'] === 'true' || f['cond-insurance-on'] === true;
    if (ins) condRows.push(_cpKV('保険', '付保あり'));

    const z1On = f['cond-zone1-on'] === 'true' || f['cond-zone1-on'] === true;
    if (z1On) {
      const z1 = [[f['z1Place'], f['z1Country']]].concat((() => { try { const a = JSON.parse(f['z1PlacesMore'] || '[]'); return Array.isArray(a) ? a.map(x => [x && x.p, x && x.c]) : []; } catch (_) { return []; } })()).map(x => x.filter(Boolean).join(', ')).filter(Boolean).join(' ／ ');
      if (z1) condRows.push(_cpKV('出発地', z1));
    }
    // 複数航路（z2-routes-data）対応。なければ単一フィールドにフォールバック
    const routeEntries = [];
    const ngRoutes = [];   // 使用不可として記録された候補（社内向けに別行で残す）
    try {
      const rts = JSON.parse(f['z2-routes-data'] || '[]');
      if (Array.isArray(rts)) rts.forEach(r => {
        if (!r) return;
        if (r.ng) ngRoutes.push(r);
        else if (r.enabled !== false) routeEntries.push(r);
      });
    } catch(e) {}
    const _cpLine = r => {
      const leg  = [r.pol, r.via, r.pod].filter(Boolean).join(' → ');
      const tt   = r.tt ? `T/T: ${r.tt}` : '';
      const carrierLine = (typeof window.formatRouteCarrierLine === 'function')
        ? window.formatRouteCarrierLine(r)
        : [r.carrier, r.service ? `(${r.service})` : ''].filter(Boolean).join(' ');
      return [carrierLine, leg, r.icd ? `ICD: ${r.icd}` : '', tt].filter(Boolean).join('  ');
    };
    const _cpAddRoute = (label, r, checked) => {
      const line = _cpLine(r);
      if (!line) return;
      if (!canCopyRoutes) { condRows.push(_cpKV(label, line)); return; }
      _cpRoutes.push(r);
      condRows.push(_cpRouteKV(label, line, _cpRoutes.length - 1, checked));
    };
    if (routeEntries.length) {
      routeEntries.forEach((r, i) => _cpAddRoute(i === 0 ? '航路' : '　', r, true));
    } else {
      if (f['z2Pol'] || f['z2Pod']) {
        condRows.push(_cpKV('POL → POD', [f['z2Pol'] || '—', f['z2Pod'] || '—'].join(' → ')));
      }
      if (f['z2Carrier']) condRows.push(_cpKV('キャリア', f['z2Carrier']));
      // 複数航路の記録が無い古い案件：単一の入力欄を 1 本の航路として追加できるようにする
      if (canCopyRoutes && (f['z2Pol'] || f['z2Pod'] || f['z2Carrier'])) {
        const one = { carrier: f['z2Carrier'] || '', service: f['z2Service'] || '', pol: f['z2Pol'] || '', via: f['z2Via'] || '', pod: f['z2Pod'] || '', icd: f['z2Icd'] || '', tt: f['z2Tt'] || '' };
        _cpRoutes.push(one);
        condRows.push(_cpRouteKV('→ 追加用', _cpLine(one), _cpRoutes.length - 1, true));
      }
    }
    ngRoutes.forEach((r, i) => {
      const leg  = [r.pol, r.via, r.pod].filter(Boolean).join(' → ');
      const line = [r.carrier || '—', leg, r.ngReason ? `理由: ${r.ngReason}` : ''].filter(Boolean).join('  ');
      if (!canCopyRoutes) { condRows.push(_cpKV(i === 0 ? '🚫 使用不可' : '　', line)); return; }
      _cpRoutes.push(r);   // 使用不可の記録も追加できる（既定はチェックなし）
      condRows.push(_cpRouteKV(i === 0 ? '🚫 使用不可' : '　', line, _cpRoutes.length - 1, false));
    });
    const z3On = f['cond-zone3-on'] === 'true' || f['cond-zone3-on'] === true;
    if (z3On) {
      const z3 = [[f['z3Place'], f['z3Country']]].concat((() => { try { const a = JSON.parse(f['z3PlacesMore'] || '[]'); return Array.isArray(a) ? a.map(x => [x && x.p, x && x.c]) : []; } catch (_) { return []; } })()).map(x => x.filter(Boolean).join(', ')).filter(Boolean).join(' ／ ');
      if (z3) condRows.push(_cpKV('到着地', z3));
    }

    const cargoRows = [];
    if (f['cond-cargo']) cargoRows.push(_cpKV('品名', f['cond-cargo']));
    if (f['cond-hs'])    cargoRows.push(_cpKV('HSコード', f['cond-hs']));
    const basicRate = f['cond-hs-basic'];
    const prefRate  = f['cond-hs-pref'];
    if (basicRate || prefRate) {
      const rates = [basicRate ? '基本 ' + basicRate : '', prefRate ? '特恵 ' + prefRate : ''].filter(Boolean).join(' / ');
      cargoRows.push(_cpKV('関税率', rates));
    }
    if (f['cond-hazmat']) cargoRows.push(_cpKV('危険品', f['cond-hazmat']));

    const volRows = [];
    try {
      const containers = JSON.parse(f['cond-container-data'] || '[]');
      if (Array.isArray(containers) && containers.length) {
        volRows.push(_cpKV('コンテナ', containers.map(c => `${c.type} × ${c.count}`).join(', ')));
      }
    } catch(e) {}
    try {
      const packings = JSON.parse(f['cond-packing-data'] || '[]');
      if (Array.isArray(packings) && packings.length) {
        const lines = packings.map(p => {
          const dims = [p.l, p.w, p.h].filter(Boolean).join('×');
          return [p.pkg, p.qty ? p.qty + '個' : '', dims ? dims + 'cm' : '', p.kg ? p.kg + 'kg' : ''].filter(Boolean).join(' ');
        }).filter(Boolean);
        if (lines.length) volRows.push(_cpKV('梱包', lines.join(' / ')));
      }
    } catch(e) {}

    let html = '';
    const _routeBar = (canCopyRoutes && _cpRoutes.length)
      ? `<div class="cp-route-copybar"><button type="button" class="cp-btn-route" id="cpRouteCopyBtn" onclick="cpCopyRoutes()" title="チェックした航路（キャリア・サービス・POL・経由・POD・T/T）を、現在編集中の見積の航路へ追加します。同じ航路は重ねません。">🚢 選択した航路を見積に追加</button><span class="cp-route-count" id="cpRouteCount"></span></div>`
      : '';
    if (condRows.length) html += `<div class="cp-cond-section"><div class="cp-cond-section-title">貿易条件・輸送</div><div class="cp-cond-rows">${condRows.join('')}</div>${_routeBar}</div>`;
    if (cargoRows.length) html += `<div class="cp-cond-section"><div class="cp-cond-section-title">貨物情報</div><div class="cp-cond-rows">${cargoRows.join('')}</div></div>`;
    if (volRows.length)   html += `<div class="cp-cond-section"><div class="cp-cond-section-title">物量</div><div class="cp-cond-rows">${volRows.join('')}</div></div>`;
    return html || '<div class="cp-cond-empty">引き合い条件情報なし</div>';
  }

  const _CAT_LABEL = (() => {
    const cats = (window.QuoteApp?.data?.CATEGORIES) || [];
    const m = {};
    cats.forEach(c => { m[c.value] = c.label; });
    Object.entries(window.LEGACY_CATEGORY_MAP || {}).forEach(([k, v]) => { if (m[v]) m[k] = m[v]; });   // 廃止したカテゴリは「その他」の表示
    return m;
  });

  async function cloudPreviewPreset(rawId) {
    const c = _getClient();
    if (!c) return;
    const id = decodeURIComponent(rawId);
    const { data, error } = await c
      .from(_table())
      .select('id,name,data,incoterms,transport_mode,pol,pod,carrier,customer,person,status,updated_at')
      .eq('id', id).single();
    if (error || !data) { quoteShowToast('⚠️ 取得失敗', 'warn'); return; }

    _cpId = id;
    _cpFullName = data.name || '（無題）';
    try { document.dispatchEvent(new CustomEvent('cloud:preview-open', { detail: { id } })); } catch (e) { /* 何もしない */ }   // 🔔 この見積の申し送りへのメンションを「見た」に（js/mentions.js）
    const rawData = data.data;
    _cpFields = (rawData && rawData.fields) || {};
    // マイグレーション（グローバル関数として公開されていないため簡易版を行う）
    const rows = (rawData?.rows || []).map(r => {
      if (!r) return null;
      if (r._type) return r;
      return { _type: 'data', cells: Array.isArray(r) ? r : [] };
    }).filter(Boolean);
    _cpRows = rows;

    // メタ情報（ステータス・顧客・担当・更新日）
    const metaParts = [];
    const validUntil = rawData?.fields?.['qf-valid-until'];
    if (validUntil && new Date(validUntil) < new Date(new Date().toDateString())) {
      metaParts.push(`<span class="cp-expired-warn">⚠️ 有効期限切れ（${escHtml(validUntil)}）</span>`);
    }
    if (data.status) metaParts.push(`<span class="cp-status-badge cp-status--${_statusClass(data.status)}">${escHtml(data.status)}</span>`);
    const _cpRef = (rawData?.fields?.['qf-ref'] || '').trim();
    if (_cpRef) metaParts.push(`<span class="cp-ref">🔖 ${escHtml(_cpRef)}</span>`);
    if (data.customer) metaParts.push(`👤 ${escHtml(data.customer)}`);
    if (typeof window.shpQuoteBadgeHtml === 'function') { const sb = window.shpQuoteBadgeHtml(data); if (sb) metaParts.push(sb); }
    if (data.person)   metaParts.push(`🧑‍💼 ${escHtml(data.person)}`);
    if (data.updated_at) {
      const dt = new Date(data.updated_at).toLocaleString('ja-JP', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
      metaParts.push(`更新: ${dt}`);
    }

    document.getElementById('cpTitle').textContent = _cpFullName;
    document.getElementById('cpMeta').innerHTML = metaParts.join(' · ');

    // 引き合い条件セクション
    const condEl = document.getElementById('cpCondInfo');
    if (condEl) {
      // 自分自身（編集中の案件）の航路は追加の意味が無いので、航路のチェック・ボタンは出さない
      condEl.innerHTML = _cpRenderCondInfo(rawData?.fields || {}, { noRouteCopy: _loadedCloudId === _cpId });
      cpUpdateRouteCount();
    }

    _cpRenderTable(rows);
    _cpUpdateSelCount();
    const curActive = document.querySelector('.tab-content.active');
    if (curActive && curActive.id !== 'tab-quote-make') {
      _cpReturnTabId = curActive.id.replace(/^tab-/, '');
      if (typeof window.switchTab === 'function') window.switchTab('quote-make');
    } else {
      _cpReturnTabId = null;
    }
    document.getElementById('cloudPreviewModal').style.display = 'flex';
    cpSwitchRightPane('summary');
    _loadAttachments(_cpId);

    // 「現在の案件に関連付ける」は、編集中の案件がありプレビュー中の案件と別のときだけ出す
    const linkBtn = document.getElementById('cpLinkBtn');
    if (linkBtn) linkBtn.hidden = !_loadedCloudId || _loadedCloudId === _cpId;
    // 「内容を引用」はプレビュー中の案件そのものを見ているときだけ隠す（自分自身への引用は無意味）
    const quoteBtn = document.getElementById('cpQuoteBtn');
    if (quoteBtn) quoteBtn.hidden = (_loadedCloudId === _cpId);
  }

  // プレビュー中の案件を、現在編集中（読み込み済み）の案件に関連付ける（常に双方向）
  function cloudLinkFromPreview() {
    if (!_cpId) return;
    if (!_loadedCloudId) { quoteShowToast('⚠️ 先に案件を保存・読み込みしてから関連付けてください', 'warn'); return; }
    if (_loadedCloudId === _cpId) { quoteShowToast('ℹ️ 現在編集中の案件と同じです', 'info'); return; }
    cloudLinkPresets(_loadedCloudId, _cpId);
  }

  // プレビュー中の案件の内容を、現在編集中の案件へ「引用」する。
  // 「管理番号入力」セクション（見積もり番号・お客様名称・担当・受信日・提出期限・
  // 発行日・有効期限・ステータス・タグ・メモ・参照URL 等）は現在の値のまま維持し、
  // それ以外（引き合い条件・貨物情報・作業範囲・全体リマーク・見積もりテーブル）だけを
  // プレビュー中の案件の内容で上書きする。「📂 全体を読み込む」（cloudPreviewLoadFull）
  // は cloudLoadPreset を呼びプレビュー中の案件そのものを開く（管理番号入力も含め
  // すべて切り替わる）のに対し、こちらは現在の案件の管理情報を保ったまま中身だけ
  // 取り込む点が異なる。
  async function cloudQuoteFromPreview() {
    if (!_cpId) return;
    if (!confirm(
      '「' + (_cpFullName || 'プレビュー中の案件') + '」の内容（引き合い条件・貨物情報・見積もりテーブル・全体リマーク等）を、\n' +
      '現在編集中の案件へ取り込みます。\n\n' +
      '「管理番号入力」セクション（見積もり番号・お客様名称・担当・ステータス・タグ等）は現在の値のまま維持されます。\n' +
      'それ以外の内容（見積もりテーブルを含む）は上書きされます。よろしいですか？'
    )) return;
    const c = _getClient();
    if (!c) return;
    const { data, error } = await c.from(_table()).select('data').eq('id', _cpId).single();
    if (error || !data) { quoteShowToast('⚠️ 取得に失敗しました：' + (error?.message || ''), 'warn', 6000); return; }
    const importData = JSON.parse(JSON.stringify(data.data || {}));
    if (!importData.fields) importData.fields = {};
    // コピー元案件自体の「コピー元」表示を引き継がない（内容の引用であり複製ではないため）
    delete importData.copiedFrom;
    // 「管理番号入力」セクションの現在値をそのまま維持する
    const _keep = el => { importData.fields[el.id] = (el.type === 'checkbox') ? el.checked : el.value; };
    document.querySelectorAll('#section-ref input[id], #section-ref select[id], #section-ref textarea[id]').forEach(_keep);
    // 新しい画面では、ステータス・日付・REF# などを右の列（#sbAside）へ移すため、id でも守る
    ['qf-status','qf-date','qf-valid-until','qf-due','qf-received','qf-recv-time','qf-core-ref','qf-core-ref2',
     'qf-related-data','qf-tags-data','qf-first-presented','qf-lost-reason','qf-route','qf-ref','qf-customer','qf-person','qf-via',
     'qf-case-name','qf-memo','qf-refurl','qf-cp-keys','qf-cp-keys-ai','qf-core-ref-ai','qf-cp-sub','qf-ship-docs','qf-ops','qf-won-past','qf-follower','qf-follow-log','qf-free-entries',
     'qf-requests']   // 依頼事項（お客様から頼まれていること）はその案件だけのもの。引用で上書きしない
      .forEach(id => { const el = document.getElementById(id); if (el) _keep(el); });
    document.getElementById('cloudPreviewModal').style.display = 'none';
    _applyQuoteData(importData);
    if (typeof calcLiveUpdate === 'function') calcLiveUpdate();
    _markQuoteDirty();   // 取り込んだ内容は、まだ保存していない
    quoteShowToast('📥 「' + (_cpFullName || '') + '」の内容を引用しました（管理番号入力は現在の値のまま）', 'success', 5000);
  }
  window.cloudQuoteFromPreview = cloudQuoteFromPreview;
  window.cloudLinkFromPreview = cloudLinkFromPreview;

  // 数値パース／通貨つき金額表示（JPYは¥、非JPYは通貨コード併記）
  function _cpNum(v) { const n = parseFloat(String(v == null ? '' : v).replace(/[, ]/g, '')); return isFinite(n) ? n : null; }
  function _cpMoney(v, ccy) {
    const n = _cpNum(v);
    if (n == null) return '—';
    const cur = (ccy || 'JPY').trim() || 'JPY';
    return cur === 'JPY' ? '¥' + Math.round(n).toLocaleString('ja-JP')
                         : cur + ' ' + n.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
  }
  // 行の粗利率（売上ベース）。通貨が異なる場合は JPY 換算（為替未取得なら null）
  function _cpMarginPct(pp, pc, pq, bp, bc, bq) {
    const ppN = _cpNum(pp), bpN = _cpNum(bp);
    if (ppN == null || bpN == null) return null;
    const pqN = (_cpNum(pq) > 0) ? _cpNum(pq) : 1;
    const bqN = (_cpNum(bq) > 0) ? _cpNum(bq) : 1;
    let cost = ppN * pqN, bill = bpN * bqN;
    if ((pc || 'JPY') !== (bc || 'JPY')) {
      if (typeof toJPY !== 'function') return null;
      cost = toJPY(cost, pc || 'JPY'); bill = toJPY(bill, bc || 'JPY');
      if (!isFinite(cost) || !isFinite(bill)) return null;
    }
    if (!window.SharedCalc || bill <= 0) return null;
    return SharedCalc.grossMarginPct(bill, cost);
  }

  // 明細ごとの「入力完了」の日時・ユーザー（引用元で確認された時期の目安）。インポートすると、この情報も行に付く
  function _cpDoneTag(row) {
    const at = row && (row.doneAt || row.srcDoneAt);
    if (!at || typeof window.rowDoneFormat !== 'function') return '';
    const isSrc = !row.doneAt;
    const f = window.rowDoneFormat(at, isSrc ? row.srcDoneBy : row.doneBy);
    if (!f.text) return '';
    const tip = (isSrc ? '引用元の入力完了' : '入力完了') + '：' + f.text + (isSrc && row.srcFrom ? '（案件「' + row.srcFrom + '」）' : '');
    return `<span class="cp-done-tag${isSrc ? ' is-src' : ''}" title="${escHtml(tip)}">${isSrc ? '📥' : '✓'} ${escHtml(f.text)}</span>`;
  }

  function _cpRenderTable(rows) {
    const catLabel = _CAT_LABEL();
    const tbody = document.getElementById('cpTableBody');
    if (!tbody) return;
    const dataRows = rows.filter(r => r._type === 'data' && r.cells?.length);
    // 明細行に紐づくリマーク行：保存形式（v3）では「明細行の直後に続くリマーク行」が子（小計行・次の明細行で切れる）
    _cpRemarksByIdx = {};
    {
      let di = -1, cur = -1;
      rows.forEach(r => {
        if (r._type === 'data') { if (r.cells?.length) { di++; cur = di; } else cur = -1; }
        else if (r._type === 'subtotal') cur = -1;
        else if (r._type === 'remark' && cur >= 0) (_cpRemarksByIdx[cur] = _cpRemarksByIdx[cur] || []).push(r);
      });
    }
    const remarkTotal = Object.values(_cpRemarksByIdx).reduce((n, a) => n + a.length, 0);
    const remOpt = document.getElementById('cpRemarkOpt');
    if (remOpt) {
      remOpt.hidden = !remarkTotal;
      const chk = document.getElementById('cpIncludeRemarks');
      if (chk) chk.checked = true;
      const cnt = document.getElementById('cpRemarkCnt');
      if (cnt) cnt.textContent = remarkTotal ? '（' + remarkTotal + '件）' : '';
    }
    if (!dataRows.length) {
      tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:#9bb;padding:16px;">行データがありません</td></tr>';
      return;
    }
    // サブコン単位でグループ化（順序維持）
    const groups = [];
    const groupMap = {};
    dataRows.forEach((r, i) => {
      const sv = (r.cells[2] || '').trim() || '（サブコン未設定）';
      if (!groupMap[sv]) {
        groupMap[sv] = { sv, rows: [] };
        groups.push(groupMap[sv]);
      }
      groupMap[sv].rows.push({ row: r, idx: i });
    });

    tbody.innerHTML = groups.map(g => {
      const svEsc = escHtml(g.sv);
      const header = `<tr class="cp-group-head">
        <td><input type="checkbox" class="cp-group-chk" data-group="${escHtml(g.sv)}" checked onchange="cpToggleGroup(this,'${jsAttr(g.sv)}')" title="このサブコンを一括選択"></td>
        <td colspan="8" class="cp-group-label">🏢 ${svEsc} <span class="cp-group-cnt">${g.rows.length}行</span></td>
      </tr>`;

      // サブコン内をパターン（cells[19]）でサブグループ化。パターンが1種類も無いか
      // 「（未設定）」のみなら見出しは出さない（御見積書PDF/プレビューと同じ基準：
      // 2種以上、または名前付きパターンが1種類だけでも表示する）
      const patternSet = new Set(g.rows.map(({ row }) => (row.cells[19] || '').trim()));
      const showPattern = patternSet.size >= 2 || (patternSet.size === 1 && !patternSet.has(''));

      let currentPt = null;
      const rowHtml = g.rows.map(({ row, idx }) => {
        const cells = row.cells;
        const pt = (cells[19] || '').trim();
        let ptHeader = '';
        if (showPattern && pt !== currentPt) {
          currentPt = pt;
          ptHeader = `<tr class="cp-pattern-head">
            <td></td>
            <td colspan="8" class="cp-pattern-label">📋 ${escHtml(pt || '（パターン未設定）')}</td>
          </tr>`;
        }
        const cat = cells[1] || '';
        const nm  = cells[4] || '';
        const pq  = cells[5] || '';
        const un  = cells[6] || '';
        const bq  = cells[7] || '';
        const pc  = cells[8] || 'JPY';
        const bc  = cells[9] || 'JPY';
        const pp  = cells[10] || '';   // 仕入単価
        const bp  = cells[11] || '';   // 売単価（= 仕入 + 載せ幅）
        const mk  = cells[13] || '';   // 載せ幅
        const nt  = cells[14] || '';
        const ac  = (cells[18] === '1' || cells[18] === true);  // 実費（金額未確定）
        const catLbl = catLabel[cat] || cat;
        const qty    = (bq && un) ? `${escHtml(bq)} ${escHtml(un)}` : escHtml(bq || un || '—');
        const mPct   = ac ? null : _cpMarginPct(pp, pc, pq, bp, bc, bq);
        const mCls   = mPct == null ? '' : (mPct > 0 ? 'cp-margin-pos' : mPct < 0 ? 'cp-margin-neg' : '');
        const mCell  = mPct == null ? '—' : mPct.toFixed(1) + '%';
        const rowCls = 'cp-row cp-row-in-group' + (showPattern ? ' cp-row-in-pattern' : '');
        return ptHeader + `<tr class="${rowCls}" data-sv="${escHtml(g.sv)}" data-idx="${idx}">
          <td><input type="checkbox" class="cp-chk" checked onchange="cpUpdateSelCount()"></td>
          <td class="cp-cat">${escHtml(catLbl)}</td>
          <td class="cp-nm">${escHtml(nm)}${_cpDoneTag(row)}</td>
          <td class="cp-qty">${qty}</td>
          <td class="cp-price cp-pp">${ac ? '実費' : _cpMoney(pp, pc)}</td>
          <td class="cp-price cp-mk">${ac ? '—' : (_cpNum(mk) ? _cpMoney(mk, bc) : '—')}</td>
          <td class="cp-price cp-bp">${ac ? '実費' : _cpMoney(bp, bc)}</td>
          <td class="cp-price cp-margin ${mCls}">${mCell}</td>
          <td class="cp-nt">${escHtml(nt)}</td>
        </tr>` + (_cpRemarksByIdx[idx] || []).map(m =>
          `<tr class="cp-remark-row${m.internal ? ' is-internal' : ''}" data-idx="${idx}" data-sv="${escHtml(g.sv)}">` +
          `<td></td><td colspan="8" class="cp-remark-cell"><span class="cp-remark-mark">${m.internal ? '🔒 社内メモ' : '💬 リマーク'}</span> ${escHtml(m.text || '')}</td></tr>`).join('');
      }).join('');
      return header + rowHtml;
    }).join('');
  }

  function cpToggleGroup(chk, sv) {
    document.querySelectorAll(`#cpTableBody .cp-row[data-sv="${CSS.escape(sv)}"] .cp-chk`).forEach(c => {
      c.checked = chk.checked;
    });
    _cpUpdateSelCount();
  }

  function cpToggleAll(chk) {
    document.querySelectorAll('#cpTableBody .cp-chk, #cpTableBody .cp-group-chk').forEach(c => { c.checked = chk.checked; });
    _cpUpdateSelCount();
  }

  function _cpUpdateSelCount() {
    const total = document.querySelectorAll('#cpTableBody .cp-chk').length;
    const sel   = document.querySelectorAll('#cpTableBody .cp-chk:checked').length;
    const el = document.getElementById('cpSelCount');
    if (el) el.textContent = `${sel} / ${total} 行選択中`;
    const allChk = document.getElementById('cpSelectAll');
    if (allChk) allChk.checked = sel > 0 && sel === total;
    // グループチェックボックスの indeterminate 更新
    document.querySelectorAll('#cpTableBody .cp-group-chk').forEach(gChk => {
      const sv = gChk.dataset.group;
      const rows = document.querySelectorAll(`#cpTableBody .cp-row[data-sv="${CSS.escape(sv)}"] .cp-chk`);
      const chked = [...rows].filter(c => c.checked).length;
      gChk.indeterminate = chked > 0 && chked < rows.length;
      if (!gChk.indeterminate) gChk.checked = chked === rows.length;
    });
  }

  function closeCloudPreview(e) {
    if (e && e.target.id !== 'cloudPreviewModal') return;
    document.getElementById('cloudPreviewModal').style.display = 'none';
    _cpId = null; _cpRows = [];
    if (_cpReturnTabId && typeof window.switchTab === 'function') {
      const backTo = _cpReturnTabId;
      _cpReturnTabId = null;
      window.switchTab(backTo);
    }
  }

  function cpUpdateRouteCount() {
    const total = document.querySelectorAll('#cpCondInfo .cp-route-chk').length;
    const sel   = document.querySelectorAll('#cpCondInfo .cp-route-chk:checked').length;
    const el = document.getElementById('cpRouteCount');
    if (el) el.textContent = `${sel} / ${total} 本選択中`;
    const btn = document.getElementById('cpRouteCopyBtn');
    if (btn) btn.disabled = sel === 0;
  }

  // プレビュー中の案件の、チェックした航路を現在の見積の航路へ追加する
  function cpCopyRoutes() {
    const picked = [...document.querySelectorAll('#cpCondInfo .cp-route-chk:checked')]
      .map(c => _cpRoutes[parseInt(c.dataset.ridx, 10)]).filter(Boolean);
    if (!picked.length) { quoteShowToast('⚠️ 追加する航路にチェックを入れてください', 'warn'); return; }
    if (typeof window.appendRouteEntries !== 'function') { quoteShowToast('⚠️ 航路追加の関数が未ロードです', 'warn'); return; }
    const r = window.appendRouteEntries(picked);
    if (r && r.added) _markQuoteDirty();   // 航路の一覧は隠し項目なので input/change が出ない
    document.getElementById('cloudPreviewModal').style.display = 'none';
    quoteShowToast(r.added
      ? `✅ 航路を ${r.added} 本追加しました` + (r.skipped ? `（同じ航路 ${r.skipped} 本は追加済みのため除く）` : '')
      : 'ℹ️ 選んだ航路はすべて追加済みです', r.added ? 'success' : 'info', 3500);
  }
  window.cpUpdateRouteCount = cpUpdateRouteCount;
  window.cpCopyRoutes = cpCopyRoutes;

  function cloudImportSelectedRows() {
    const dataRows = _cpRows.filter(r => r._type === 'data' && r.cells?.length);
    // チェックされた行は、表示順（サブコンごとにまとめた順）ではなく data-idx（dataRows の添字）で特定する
    const checked = new Set([...document.querySelectorAll('#cpTableBody .cp-row .cp-chk:checked')]
      .map(c => parseInt(c.closest('tr')?.dataset.idx, 10)));
    const withRemarks = !!document.getElementById('cpIncludeRemarks')?.checked;
    const selected = [];
    let remarkN = 0;
    dataRows.forEach((r, i) => {
      if (!checked.has(i)) return;
      // 引用元で「入力完了」が押されていた日時・ユーザーを、インポートした行に「引用元の入力完了」として持たせる
      // （入力完了マーク自体は付けない＝この案件では未確認。引用元の行がさらに引用だったときも、その記録を引き継ぐ）
      const at = r.doneAt || r.srcDoneAt;
      const imp = { k: 'case', at: new Date().toISOString(), by: (window.cloudCurrentUser && window.cloudCurrentUser()?.email) || '', from: _cpFullName || '' };
      // 目印を押したときに出す日付の元（2026-12）：引用元の「✓ 入力完了」の日時（無ければ空）と、引用元の見積の提示日・発行日
      if (at) { imp.done = at; imp.doneBy = r.doneAt ? (r.doneBy || '') : (r.srcDoneBy || ''); }
      if (_cpFields['qf-first-presented']) imp.pres = _cpFields['qf-first-presented'];
      if (_cpFields['qf-date']) imp.issued = _cpFields['qf-date'];
      selected.push(Object.assign({}, r, { imp }, at ? { srcDoneAt: at, srcDoneBy: r.doneAt ? (r.doneBy || '') : (r.srcDoneBy || ''), srcFrom: r.doneAt ? (_cpFullName || '') : (r.srcFrom || '') } : {}));
      // 明細に紐づくリマーク行（💬 見積書に表示／🔒 社内メモ）も、明細の直後へ一緒に追加する
      if (withRemarks) (_cpRemarksByIdx[i] || []).forEach(m => { selected.push(m); remarkN++; });
    });
    const lineN = selected.length - remarkN;
    if (!lineN) { quoteShowToast('⚠️ 行を選択してください', 'warn'); return; }
    if (typeof window.appendQuoteRows !== 'function') {
      quoteShowToast('⚠️ 行追加関数が未ロードです', 'warn'); return;
    }
    window.appendQuoteRows(selected);
    if (typeof renderSubconGroups === 'function') renderSubconGroups();   // 追加行をサブコン別グループ表示へ反映
    document.getElementById('cloudPreviewModal').style.display = 'none';
    quoteShowToast(`✅ ${lineN} 行を見積テーブルに追加しました` + (remarkN ? `（リマーク ${remarkN} 件を含む）` : ''), 'success', 3500);
  }

  function cloudPreviewLoadFull() {
    if (!_cpId) return;
    document.getElementById('cloudPreviewModal').style.display = 'none';
    cloudLoadPreset(_cpId);
  }

  // プレビュー中の案件を、現在の入力内容を上書きせずに新しい案件として複製する。
  // 類似見積パネルからプレビューを開いた場合など、_cloudRows（ダッシュボード一覧）が
  // 未取得の文脈でも cloudDuplicatePreset 側のフォールバック取得で動く。
  function cloudCopyFromPreview() {
    if (!_cpId) return;
    document.getElementById('cloudPreviewModal').style.display = 'none';
    cloudDuplicatePreset(encodeURIComponent(_cpId));
  }

  async function cloudLoadPreset(rawId) {
    if (window.qtOwnGuard && window.qtOwnGuard(() => cloudLoadPreset(rawId))) return;   // 別のタブで見積を開いているときは止めて聞く
    const c = _getClient();
    if (!c) return;
    // 編集中の入力を確認なしで捨てないよう、開く前に確認する（類似案件の「全体を読み込む」・進行管理・情報共有からも）
    if (!(await _confirmLeaveUnsaved('別の案件を開く'))) return;
    const id = decodeURIComponent(rawId);
    let { data, error } = await c
      .from(_table()).select('name,data,status,tags,updated_at').eq('id', id).single();
    if (error && /tags/i.test(error.message || '')) {
      // tags 列が未マイグレーションの環境でも読込自体は失敗させない
      ({ data, error } = await c
        .from(_table()).select('name,data,status,updated_at').eq('id', id).single());
    }
    if (error || !data) { quoteShowToast('⚠️ 読み込みに失敗しました', 'warn'); return; }

    // 直前に自分が別案件を編集中だったら解放してから開く
    _exitShareEditing();
    _draftBarHide();

    // 競合検知の基準として、ロードした案件 id と更新時刻を記録
    _loadedCloudId = id;
    _loadedCloudTs = data.updated_at || null;
    // 類似見積パネルの「🔗 関連付けた案件」を、開いた案件に合わせて更新
    if (typeof window.sqOnActivate === 'function') window.sqOnActivate();

    // ダッシュボードのステータス変更（cloudSetStatus）は status 列だけを更新し、
    // data.fields['qf-status'] は書き換えないため、両者が食い違うことがある
    // （例：ダッシュボードで「提示済み」に変更した直後にこの案件を開くと、古い
    // data.fields の値で復元されてしまい「🔄 更新」ボタンが出ない）。
    // status 列を正として、復元前に fields 側へ反映しておく。
    if (data.status && data.data) {
      if (!data.data.fields) data.data.fields = {};
      data.data.fields['qf-status'] = data.status;
    }
    // タグも同じ理由で食い違う：ダッシュボードのカードから直接タグを追加/削除
    // （cloudAddTag/cloudRemoveTag → _cloudUpdateTags）すると tags 列だけが更新され
    // data.fields['qf-tags-data'] は書き換わらないため、直後にこの案件をエディタで
    // 開くと前回エディタ保存時点の古いタグで復元されてしまう。tags 列を正として、
    // 復元前に fields 側へ反映しておく（status と同じ対処）。
    if (Array.isArray(data.tags) && data.data) {
      if (!data.data.fields) data.data.fields = {};
      data.data.fields['qf-tags-data'] = JSON.stringify(data.tags);
    }

    // 右レールの「申し送り」を、開いた案件のものに入れ替える（前の案件の内容・書きかけを残さない）
    _resetQspChat();

    // 復元処理（開く＝閲覧モード：ロックも Presence も取得しない）
    // 保存内容どおりに復元する（お客様名・担当者等が空の案件でも、前に開いていた案件の値を残さない）
    _applyQuoteData(data.data);
    if (typeof calcLiveUpdate === 'function') calcLiveUpdate();
    if (typeof setCurrentQuoteName === 'function') setCurrentQuoteName(data.name);
    if (typeof closePresetMgr === 'function') closePresetMgr();
    _applyShareMode('view');   // 読み取り専用。編集するには「✏️ 編集」
    qpShowEditor();            // ダッシュボードからエディタ画面へ
    window.scrollTo({ top: 0, behavior: 'instant' });   // 一覧を下までスクロールして開いても、案件は先頭（管理番号）から見せる
    if (typeof window.eiRefreshPendingBanner === 'function') window.eiRefreshPendingBanner();   // 📩 未取込の帯
    qfRenderAttachments();     // この案件の添付一覧を表示
    _resetQuoteDirty();        // 読込直後は未保存なし
    if (typeof window.quoteHistoryReset === 'function') window.quoteHistoryReset();   // 前の案件の「元に戻す」履歴を持ち越さない
    if (typeof window.e2CaseChanged === 'function') window.e2CaseChanged();   // 別の案件：ステップの記録を消して ① から
    _draftBarShow(id);         // 放置などで解放したときの未保存の下書きがあれば、復元／破棄の帯を出す
    const lk = _cloudRows.find(r => r.id === id);
    const by = lk ? _lockedByOther(lk) : null;
    if (by) {
      quoteShowToast('📂 共有「' + data.name + '」を開きました（閲覧）。🔒 ' + _nameFor(by) + ' さんが作業中です', 'warn', 6000);
    } else {
      quoteShowToast('📂 共有「' + data.name + '」を開きました（閲覧モード）。編集するには「✏️ 編集」', 'success', 4500);
    }
  }

  // ダッシュボードのカード／行から、案件を開いてそのまま御見積書 PDF を出力する。
  // 出力後はその案件を開いたまま（閲覧モード）にする。出力前チェックで
  // 入力の不足が見つかった場合、そのまま直せるようにするため。
  async function cloudPdfPreset(rawId) {
    if (!(await _confirmLeaveUnsaved('別の案件を開く'))) return;
    await cloudLoadPreset(rawId);
    if (typeof window.quickQuotePdf === 'function') window.quickQuotePdf();
    else quoteShowToast('⚠️ PDF 出力を初期化できませんでした', 'warn');
  }

  // ---------- 削除 ----------
  async function cloudDeletePreset(rawId) {
    const c = _getClient();
    if (!c) return;
    const id = decodeURIComponent(rawId);
    const row = _cloudRows.find(r => r.id === id);
    const label = row && row.name ? '「' + row.name + '」' : '';
    // 同時編集の警告（Presence）：編集中なら強めの確認に切替
    const others = _presenceOthers(id);
    if (others.length) {
      if (!confirm('🚫 ' + others.join('、') + ' さんがこの案件' + label +
          'を編集中です。\n削除するとその作業が失われます。本当に削除しますか？')) return;
    } else {
      if (!confirm('この共有プリセット' + label + 'を削除しますか？\n（チーム全員から消えます）')) return;
    }
    const { data: del, error } = await c.from(_table()).delete().eq('id', id).select('id');
    if (error) { quoteShowToast('⚠️ 削除に失敗：' + error.message, 'warn'); return; }
    // 編集ロックで拒否されると エラー無しで 0 行（RLS）
    if (!del || !del.length) {
      quoteShowToast('🔒 他メンバーが編集中のため削除できません（ロック解除後に再試行してください）', 'warn', 6500);
      cloudListPresets();
      return;
    }
    if (_lockHeldId === id) _dropLock();
    // 画面に開いている案件を消した場合、読込済みIDを残すと次の保存が「存在しない行の更新」になり
    // 0行＝「他メンバーが編集中」と誤表示されて保存できなくなる。新規扱いに戻す。
    _draftClear(id);   // 削除した案件の下書きも消す
    if (_loadedCloudId === id) { _loadedCloudId = null; _loadedCloudTs = null; if (_shareMode === 'view') _applyShareMode('edit'); }
    quoteShowToast('🗑️ 共有プリセットを削除しました', 'info');
    cloudListPresets();
  }

  // ---------- 🔓 管理者による編集ロックの強制解放 ----------
  // 作業者がタブを開いたまま帰宅する等でロックが残り、他メンバーが「作業中」
  // 状態から抜け出せなくなった案件を、管理者が即時フリー化する。
  // サーバ側 quote_admin_release_lock（get_my_role()='admin' 判定）で保護。
  async function cloudAdminReleaseLock(rawId) {
    const c = _getClient();
    if (!c) return;
    if (window._myRole !== 'admin') { quoteShowToast('⚠️ 管理者のみ実行できます', 'warn'); return; }
    const id  = decodeURIComponent(rawId);
    const row = _cloudRows.find(r => r.id === id);
    const holder = (row && row.locked_by) ? _nameFor(row.locked_by) : '';
    const label  = (row && row.name) ? '「' + row.name + '」' : '';
    if (!confirm('🔓 管理者として' + label + 'の編集ロックを強制解放しますか？\n' +
        (holder ? holder + ' さんの「作業中」状態が解除され、その人が保存していない変更は反映されません。'
                : 'この案件の「作業中」状態を解除します。'))) return;
    let res;
    try {
      res = await c.rpc('quote_admin_release_lock', { p_id: id });
    } catch (e) { res = { error: e }; }
    const error = res && res.error;
    const data  = res && res.data;
    if (error) {
      // RPC 未適用（スキーマ未反映）の可能性 — データは変更されない安全な失敗
      quoteShowToast('⚠️ 強制解放に失敗しました。docs/supabase-schema.sql の quote_admin_release_lock が未適用の可能性があります。', 'warn', 8000);
      return;
    }
    if (data === 'DENIED')   { quoteShowToast('⚠️ 管理者権限がありません', 'warn'); return; }
    if (data === 'NOTFOUND') { quoteShowToast('⚠️ 対象の案件が見つかりませんでした', 'warn'); return; }
    quoteShowToast('🔓 編集ロックを解放しました' + (data ? '（' + _nameFor(data) + ' さんの作業中を解除）' : '（元々ロックなし）'), 'success', 4500);
    // 自分がこの案件を開いていたら整合を取る（通常は他者ロックなので該当しない）
    if (_lockHeldId === id) { _stopLockHeartbeat(); _lockHeldId = null; }
    cloudListPresets();
  }

  // ---------- 🔗 案件同士の関連付け（quote_preset_links・常に双方向） ----------
  // コピー（copiedFrom）とは別に、多レグ分割・代替提案・取引先の過去案件参照など、
  // 任意の2案件を手動でつなげる。テーブル未作成時は carrier_relations と同じ方針で
  // 「関連なし」として黙ってスキップする（読み取り側）。
  // ---- メイン／サブ（親子）：quote_preset_links.parent_id＝その関連付けの「メイン」側の案件 ----
  // parent_id が NULL の行は従来どおりの「ただの関連付け」。列が無い環境（docs/sql/quote-preset-links-hierarchy.sql
  // が未実行）では、列なしで読み書きし、すべて「ただの関連付け」として扱う（メイン／サブを選ぶと案内を出す）。
  let _linkHierarchyMissing = false;
  const LINK_TREE_DEPTH = 3;   // メインの下に何段までツリーで取るか（サブ→そのサブ→…）
  function _isMissingParentCol(err) {
    return !!err && /parent_id/.test(err.message || '') && /column|schema cache|does not exist/i.test(err.message || '');
  }
  const _HIER_SQL_HINT = '⚠️ メイン／サブの設定には docs/sql/quote-preset-links-hierarchy.sql の実行が必要です';
  // quote_preset_links の読み取り（parent_id 列が無ければ列なしで取り直す）。filt は query を受けて絞り込みを足す関数
  async function _selectLinks(c, filt) {
    const base = 'id,preset_a,preset_b,note';
    let r = await filt(c.from('quote_preset_links').select(_linkHierarchyMissing ? base : base + ',parent_id'));
    if (r.error && !_linkHierarchyMissing && _isMissingParentCol(r.error)) {
      _linkHierarchyMissing = true;
      r = await filt(c.from('quote_preset_links').select(base));
    }
    return r;
  }
  // ある案件（selfId）から見た相手の位置づけ。child＝相手がこの案件のサブ／parent＝相手がこの案件のメイン／peer＝ただの関連
  function _linkRel(row, selfId) {
    const other = row.preset_a === selfId ? row.preset_b : row.preset_a;
    let rel = 'peer';
    if (row.parent_id) rel = (row.parent_id === selfId) ? 'child' : 'parent';
    return { other, rel };
  }
  // 指定した案件たちの「サブ」ぶら下がりを最大 maxDepth 段ぶん取る（parent_id でメインを引くので OR なしの 1 段 1 クエリ）。
  // 戻り値は { メインID: [{ linkId, id(サブ), note }] }。ダッシュボードで複数カードぶんをまとめて取るために使う。
  async function _fetchKidMap(c, rootIds, maxDepth) {
    const kidMap = {}, seenLink = new Set(), expanded = new Set();
    let frontier = Array.from(new Set(rootIds));
    for (let d = 0; d < maxDepth && frontier.length && !_linkHierarchyMissing; d++) {
      frontier.forEach(x => expanded.add(x));
      const { data, error } = await _selectLinks(c, q => q.in('parent_id', frontier));
      if (error || !data) break;
      const next = [];
      data.forEach(l => {
        if (!l.parent_id || seenLink.has(l.id)) return;
        seenLink.add(l.id);
        const child = l.preset_a === l.parent_id ? l.preset_b : l.preset_a;
        (kidMap[l.parent_id] = kidMap[l.parent_id] || []).push({ linkId: l.id, id: child, note: l.note || '' });
        if (!expanded.has(child)) next.push(child);
      });
      frontier = Array.from(new Set(next));
    }
    return kidMap;
  }
  // kidMap と案件メタから、id の下のサブ案件ツリー（入れ子の配列）を作る。path で循環を断つ
  function _buildKidTree(kidMap, id, metaMap, path, depth) {
    return (kidMap[id] || []).filter(k => !path.has(k.id) && metaMap[k.id]).map(k =>
      Object.assign({}, metaMap[k.id], {
        linkId: k.linkId, note: k.note,
        kids: depth < LINK_TREE_DEPTH ? _buildKidTree(kidMap, k.id, metaMap, new Set([...path, k.id]), depth + 1) : [],
      }));
  }
  function _kidMapIds(kidMap) {
    const ids = new Set();
    Object.keys(kidMap).forEach(p => kidMap[p].forEach(k => ids.add(k.id)));
    return Array.from(ids);
  }
  // ツリー内の件数（孫以降も数える）
  function _treeCount(kids) { return (kids || []).reduce((n, k) => n + 1 + _treeCount(k.kids), 0); }

  // メイン／サブにしてよいか：①サブにする案件が、この関連付け以外ですでに別のメインのサブでないこと（1 サブ 1 メイン）
  // ②メイン→…→サブの鎖がぐるっと回って循環しないこと。戻り値 { ok, reason }
  async function _checkHierarchy(c, parentId, childId, ignoreLinkId) {
    if (_linkHierarchyMissing) return { ok: false, reason: 'nocol' };
    const r = await _selectLinks(c, q => q.or(`preset_a.eq.${childId},preset_b.eq.${childId}`));
    if (r.error) return { ok: false, reason: 'error', message: r.error.message };
    if (_linkHierarchyMissing) return { ok: false, reason: 'nocol' };
    const hasParent = (r.data || []).find(l => l.id !== ignoreLinkId && l.parent_id && l.parent_id !== childId);
    if (hasParent) return { ok: false, reason: 'hasParent' };
    let cur = parentId;   // メイン側から祖先をたどり、サブ側の案件に着いたら循環
    for (let i = 0; i < 12; i++) {
      const rr = await _selectLinks(c, q => q.or(`preset_a.eq.${cur},preset_b.eq.${cur}`));
      const up = (rr.data || []).find(l => l.id !== ignoreLinkId && l.parent_id && l.parent_id !== cur);
      if (!up) break;
      if (up.parent_id === childId) return { ok: false, reason: 'cycle' };
      cur = up.parent_id;
    }
    return { ok: true };
  }
  function _hierarchyMsg(res) {
    if (res.reason === 'nocol')     return _HIER_SQL_HINT;
    if (res.reason === 'hasParent') return '⚠️ この案件はすでに別のメイン案件のサブです（1つのサブに付けられるメインは1つです）。先に関連付けを解除してから付け直してください';
    if (res.reason === 'cycle')     return '⚠️ メインとサブが循環してしまうため設定できません';
    return '⚠️ メイン／サブの設定に失敗：' + (res.message || '');
  }

  // 現在の案件（id）に関連付けた案件の一覧。各要素は { linkId, otherId, note, rel, preset, kids }。
  // rel＝'child'（相手がこの案件のサブ）／'parent'（相手がこの案件のメイン）／'peer'（ただの関連）。
  // kids＝rel が 'child' のとき、その相手の下にぶら下がるサブ案件ツリー（入れ子）。
  async function cloudFetchPresetLinks(id) {
    const c = _getClient();
    if (!c || !id) return [];
    const { data, error } = await _selectLinks(c, q => q.or(`preset_a.eq.${id},preset_b.eq.${id}`));
    if (error) return [];   // テーブル未作成などは黙ってスキップ（関連なし扱い）
    const links = (data || []).map(r => {
      const { other, rel } = _linkRel(r, id);
      return { linkId: r.id, otherId: other, note: r.note || '', rel };
    });
    if (!links.length) return [];
    const kidMap = await _fetchKidMap(c, links.filter(l => l.rel === 'child').map(l => l.otherId), LINK_TREE_DEPTH);
    const allIds = Array.from(new Set(links.map(l => l.otherId).concat(_kidMapIds(kidMap))));
    const { data: others, error: err2 } = await c.from('quote_presets')
      .select('id,name,ref,status,customer,updated_at').in('id', allIds);
    if (err2) return [];
    const map = {};
    (others || []).forEach(o => { map[o.id] = o; });
    return links.map(l => Object.assign({}, l, {
      preset: map[l.otherId] || null,
      kids: l.rel === 'child' ? _buildKidTree(kidMap, l.otherId, map, new Set([id, l.otherId]), 1) : [],
    })).filter(l => l.preset);
  }

  // 既存の関連付け 1 行のメイン／サブを変える。parentId＝メイン側の案件 ID（null で「ただの関連」に戻す）
  async function _writeLinkParent(c, linkId, parentId, silent) {
    const toast = silent ? function () {} : quoteShowToast;
    const { error } = await c.from('quote_preset_links').update({ parent_id: parentId || null }).eq('id', linkId);
    if (error) {
      toast(_isMissingParentCol(error) ? _HIER_SQL_HINT : '⚠️ 変更に失敗：' + error.message, 'warn', 6000);
      return false;
    }
    _invalidateDashLinks();
    return true;
  }
  // 関連付けの位置づけを変える。anchorId＝基準にする案件（ダッシュボードのカード／編集中の案件）、
  // role＝基準から見た相手：'none'（ただの関連）／'sub'（相手は基準のサブ）／'main'（相手は基準のメイン）
  async function cloudSetLinkRole(linkId, anchorId, role) {
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ ログインが必要です', 'warn'); return false; }
    const { data, error } = await _selectLinks(c, q => q.eq('id', linkId));
    const row = !error && data && data[0];
    if (!row) { quoteShowToast('⚠️ 関連付けが見つかりません', 'warn'); return false; }
    const other = row.preset_a === anchorId ? row.preset_b : row.preset_a;
    let parentId = null;
    if (role === 'sub') parentId = anchorId;
    else if (role === 'main') parentId = other;
    if (parentId) {
      const childId = parentId === anchorId ? other : anchorId;
      const chk = await _checkHierarchy(c, parentId, childId, linkId);
      if (!chk.ok) { quoteShowToast(_hierarchyMsg(chk), 'warn', 7000); return false; }
    } else if (_linkHierarchyMissing) {
      return true;   // 列が無ければもともと「ただの関連」
    }
    if (!(await _writeLinkParent(c, linkId, parentId, false))) return false;
    quoteShowToast(role === 'sub' ? '🌱 サブ案件にしました' : role === 'main' ? '🌳 メイン案件にしました' : '🔗 ただの関連付けに戻しました', 'success', 2500);
    return true;
  }

  // opts.silent: true のときトーストを出さない（ダッシュボードの複数選択→まとめて関連付け
  // で1ペアごとにトーストが乱立しないようにするため）。opts.parent: idA か idB を渡すと、その案件を「メイン」、
  // もう片方を「サブ」として関連付ける（省略は従来どおりのただの関連付け。すでに関連付け済みならその行をメイン／サブに更新）。
  // 戻り値は常に { ok, reason, message }。
  // reason: 'guard'（未ログイン等）/'duplicate'（既存あり）/'error'（DBエラー）/'created'（成功）/'updated'（既存をメイン／サブに更新）/'hierarchy'（メイン／サブにできない）
  async function cloudLinkPresets(idA, idB, note, opts) {
    const silent = !!(opts && opts.silent);
    const parent = (opts && opts.parent) || null;
    const toast = silent ? function () {} : quoteShowToast;
    const c = _getClient();
    if (!c || !_cloudUser) { toast('⚠️ ログインが必要です', 'warn'); return { ok: false, reason: 'guard' }; }
    if (!idA || !idB || idA === idB) { toast('⚠️ 関連付ける案件を正しく選んでください', 'warn'); return { ok: false, reason: 'guard' }; }
    if (parent && parent !== idA && parent !== idB) { toast('⚠️ メインにする案件が関連付ける2案件の中にありません', 'warn'); return { ok: false, reason: 'guard' }; }
    const { data: existing, error: existErr } = await c.from('quote_preset_links')
      .select('id')
      .or(`and(preset_a.eq.${idA},preset_b.eq.${idB}),and(preset_a.eq.${idB},preset_b.eq.${idA})`)
      .limit(1);
    const dupId = (!existErr && existing && existing.length) ? existing[0].id : null;
    let chk = null;
    if (parent) {
      chk = await _checkHierarchy(c, parent, parent === idA ? idB : idA, dupId);
      if (!chk.ok) { toast(_hierarchyMsg(chk), 'warn', 7000); return { ok: false, reason: 'hierarchy', message: chk.reason }; }
    }
    if (dupId) {
      if (parent) {   // すでに関連付け済み：その行をメイン／サブに更新する
        if (!(await _writeLinkParent(c, dupId, parent, silent))) return { ok: false, reason: 'error' };
        toast('🌳 すでに関連付け済みだったので、メイン／サブに設定しました', 'success', 3000);
        return { ok: true, reason: 'updated' };
      }
      toast('ℹ️ すでに関連付けられています', 'info', 3000);
      return { ok: false, reason: 'duplicate' };
    }
    const row = { preset_a: idA, preset_b: idB, note: (note || '').trim() || null, created_by: _cloudUser.email };
    if (parent) row.parent_id = parent;
    const { error } = await c.from('quote_preset_links').insert(row);
    if (error) {
      let msg;
      if (parent && _isMissingParentCol(error)) { _linkHierarchyMissing = true; msg = _HIER_SQL_HINT; }
      else if (/schema cache|could not find the table|does not exist/i.test(error.message || '')) msg = '⚠️ テーブル未作成です（docs/sql/quote-preset-links.sql を実行してください）';
      else msg = '⚠️ 関連付けに失敗：' + error.message;
      toast(msg, 'warn', 8000);
      return { ok: false, reason: 'error', message: error.message };
    }
    toast(parent ? '🌳 メイン／サブとして関連付けました' : '🔗 案件を関連付けました', 'success', 2500);
    _invalidateDashLinks();   // ダッシュボードカードの関連案件を次回描画で取り直す
    return { ok: true, reason: 'created' };
  }

  // ---------- 🔗 ダッシュボード：チェックボックスでまとめて関連付け ----------
  // 選択したN件の全ペア（N=2なら1組、N=3なら3組…）を一括でリンクする。
  // 個別トーストは出さず、完了後にまとめて1つのトーストで結果を報告する。
  let _cloudLinkMode = false;      // 関連付けモード（選択チェックボックスを表示中か）
  const _cloudLinkSel = new Set(); // 選択中のプリセットID

  function cloudToggleLinkMode() {
    _cloudLinkMode = !_cloudLinkMode;
    if (!_cloudLinkMode) {
      _cloudLinkSel.clear();
      const nt = document.getElementById('qpdLinkBarNote'); if (nt) nt.value = '';   // 理由入力をリセット
      const rl = document.getElementById('qpdLinkBarRole'); if (rl) rl.value = 'plain';
    }
    document.getElementById('qpdLinkModeBtn')?.classList.toggle('is-on', _cloudLinkMode);
    _applyCloudFilter();
    _renderCloudLinkBar();
  }

  function cloudToggleLinkSel(rawId) {
    const id = decodeURIComponent(rawId);
    if (_cloudLinkSel.has(id)) _cloudLinkSel.delete(id); else _cloudLinkSel.add(id);
    _renderCloudLinkBar();
  }

  // 一括関連付けの付け方：'plain'＝選んだ全ペアをただ関連付け／'main'＝最初に選んだ案件をメインに、残りをそのサブに
  function _linkBarRole() { return document.getElementById('qpdLinkBarRole')?.value === 'main' ? 'main' : 'plain'; }
  function _renderCloudLinkBar() {
    const bar = document.getElementById('qpdLinkBar');
    if (!bar) return;
    bar.hidden = !_cloudLinkMode;
    if (!_cloudLinkMode) return;
    const n = _cloudLinkSel.size;
    const asMain = _linkBarRole() === 'main';
    const pairs = n >= 2 ? (asMain ? n - 1 : n * (n - 1) / 2) : 0;
    const countEl = document.getElementById('qpdLinkBarCount');
    if (countEl) {
      let t = n + '件選択中';
      if (asMain && n >= 1) {
        const first = _cloudRows.find(r => r.id === Array.from(_cloudLinkSel)[0]);
        const m = first && window.quotePresetMeta && first.data ? window.quotePresetMeta({ data: first.data }) : null;
        t += '（メイン：' + ((m && m.ref) || (first && first.name) || '—') + (pairs ? '／サブ ' + pairs + '件' : '') + '）';
      } else if (pairs) t += '（' + pairs + '組を関連付け）';
      countEl.textContent = t;
    }
    const btn = document.getElementById('qpdLinkBarBtn');
    if (btn) btn.disabled = n < 2;
  }

  async function cloudLinkSelected() {
    const ids = Array.from(_cloudLinkSel);
    if (ids.length < 2) return;
    const note = (document.getElementById('qpdLinkBarNote')?.value || '').trim() || null;
    const asMain = _linkBarRole() === 'main';
    let created = 0, updated = 0, duplicate = 0, failed = 0;
    const tally = res => { if (res.ok) { if (res.reason === 'updated') updated++; else created++; } else if (res.reason === 'duplicate') duplicate++; else failed++; };
    if (asMain) {
      // 最初に選んだ案件＝メイン。残りはすべてそのサブ（サブ同士は関連付けない）
      for (let j = 1; j < ids.length; j++) tally(await cloudLinkPresets(ids[0], ids[j], note, { silent: true, parent: ids[0] }));
    } else {
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) tally(await cloudLinkPresets(ids[i], ids[j], note, { silent: true }));
      }
    }
    const parts = [];
    if (created)   parts.push(created + (asMain ? '件をサブに' : '組を関連付け'));
    if (updated)   parts.push(updated + '件を既存の関連付けからメイン／サブに設定');
    if (duplicate) parts.push(duplicate + '組は関連付け済み');
    if (failed)    parts.push(failed + '組は失敗（メイン／サブにできない案件が含まれていないか確認してください）');
    quoteShowToast('🔗 ' + (parts.join('・') || '完了'), failed ? 'warn' : 'success', 4500);
    cloudToggleLinkMode();   // 選択モードを終了（選択もクリア）
  }

  window.cloudToggleLinkMode = cloudToggleLinkMode;
  window.cloudToggleLinkSel  = cloudToggleLinkSel;
  window.cloudLinkSelected   = cloudLinkSelected;
  window.cloudLinkBarRefresh = _renderCloudLinkBar;

  async function cloudUnlinkPreset(linkId) {
    const c = _getClient();
    if (!c) return false;
    const { error } = await c.from('quote_preset_links').delete().eq('id', linkId);
    if (error) { quoteShowToast('⚠️ 解除に失敗：' + error.message, 'warn', 5000); return false; }
    quoteShowToast('🔗 関連付けを解除しました', 'info', 2000);
    _invalidateDashLinks();   // ダッシュボードカードの関連案件を次回描画で取り直す
    return true;
  }

  // 関連付けの理由（note）を更新する。空文字なら null（理由なし）に戻す。
  async function cloudUpdateLinkNote(linkId, note) {
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ ログインが必要です', 'warn'); return false; }
    const { error } = await c.from('quote_preset_links')
      .update({ note: (note || '').trim() || null }).eq('id', linkId);
    if (error) { quoteShowToast('⚠️ 理由の保存に失敗：' + error.message, 'warn', 5000); return false; }
    _invalidateDashLinks();
    quoteShowToast('📝 関連付けの理由を保存しました', 'success', 2000);
    return true;
  }

  window.cloudFetchPresetLinks = cloudFetchPresetLinks;
  window.cloudLinkPresets      = cloudLinkPresets;
  window.cloudUnlinkPreset     = cloudUnlinkPreset;
  window.cloudUpdateLinkNote   = cloudUpdateLinkNote;
  window.cloudSetLinkRole      = cloudSetLinkRole;

  // ---------- コピー ----------
  // asSub（「サブ案件を作成」）：コピーした案件を、コピー元のサブとして関連付ける（メイン＝コピー元）。
  // 代替わり（copiedFrom・前回提示との差分ハイライト）は付けない（サブは「別の関連案件」であって「次の版」ではないため）
  //
  // 通常のコピー（「📋 コピー」）と関連付け（2026-11）：関連付けは案件のデータの外（quote_preset_links）にあるため、
  //   ・サブ案件をコピーしたとき → コピーも同じメインのサブ（兄弟）として付ける
  //   ・サブが付いたメインをコピーしたとき → 確認画面で選んだサブも一緒にコピーし、コピーしたメインのサブとして付ける（ツリーごと）
  //   ・ただの関連（peer）は引き継がない
  const _dupBusy = new Set();
  async function cloudDuplicatePreset(rawId, opts) {
    if (_dupBusy.has(rawId)) return;
    _dupBusy.add(rawId);
    try { return await _cloudDuplicatePresetImpl(rawId, opts); }
    finally { _dupBusy.delete(rawId); }
  }
  async function _cloudDuplicatePresetImpl(rawId, opts) {
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ ログインが必要です', 'warn'); return; }
    const id = decodeURIComponent(rawId);
    if (opts && opts.asSub) return _dupCore(c, id, opts);   // サブ案件を作成：その 1 件だけ
    const links = (typeof cloudFetchPresetLinks === 'function') ? await cloudFetchPresetLinks(id) : [];   // 表が無い等は []
    const parentLink = links.find(l => l.rel === 'parent') || null;
    const kidNodes = links.filter(l => l.rel === 'child').map(l => Object.assign({}, l.preset, { kids: l.kids || [] }));
    let picked = null;
    if (kidNodes.length) {
      const srcRow = _cloudRows.find(r => r.id === id);
      picked = await _pickSubsToCopy(srcRow ? srcRow.name : 'この案件', kidNodes);
      if (!picked) return;   // やめる
    }
    const usedNames = new Set(), usedRefs = new Set();
    // サブをコピーしたとき、コピーは同じメインの兄弟＝メインの番号に (A)(B)… を付ける
    const main = await _dupCore(c, id, { parentId: parentLink ? parentLink.otherId : null, parentRef: parentLink ? ((parentLink.preset && parentLink.preset.ref) || '') : '', usedNames, usedRefs });
    if (!main || !main.id) return;
    let copiedSubs = 0, failedSubs = 0;
    const copyTree = async (nodes, newParentId, newParentRef) => {
      for (const n of nodes) {
        if (!picked.has(n.id)) continue;   // 外したサブは、その下のサブもコピーしない
        const r = await _dupCore(c, n.id, { parentId: newParentId, parentRef: newParentRef, usedNames, usedRefs });
        if (!r || !r.id) { failedSubs++; continue; }
        copiedSubs++;
        await copyTree(n.kids || [], r.id, r.ref);
      }
    };
    if (picked && picked.size) await copyTree(kidNodes, main.id, main.ref);
    let msg = '📋 「' + main.srcName + '」をコピーしました → 「' + main.name + '」';
    if (parentLink) msg += main.linked ? '（同じメイン「' + (parentLink.preset.name || '') + '」のサブとして関連付けました）' : '（メインへの関連付けはできませんでした）';
    if (copiedSubs) msg += '／サブ ' + copiedSubs + ' 件も一緒にコピー';
    quoteShowToast(failedSubs ? '⚠️ ' + msg + '（サブ ' + failedSubs + ' 件はコピーできませんでした）' : msg, failedSubs ? 'warn' : 'success', 5000);
    cloudListPresets();
  }

  // 🔢 サブ案件の採番：親（メイン）の見積番号の末尾に (A)(B)(C)…（26 を超えたら (AA)(AB)…）を付ける。
  // すでにある同じ親のサブ（番号が「親の番号(英字)」の案件）の最大の次を使う（途中が消えていても詰め直さない＝番号の使い回しを避ける）
  function _subRefLetters(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function _subRefIndex(letters) { let n = 0; for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }
  const _sessionSubRefs = new Set();   // この画面で作ったサブの番号（一覧の取り直しが間に合う前に続けて作っても重ならないように）
  function _nextSubRef(parentRef, usedRefs) {
    const esc = parentRef.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('^' + esc + '\\(([A-Z]+)\\)$');
    let max = -1;
    const scan = ref => { const m = re.exec((ref || '').trim()); if (m) max = Math.max(max, _subRefIndex(m[1])); };
    _cloudRows.forEach(r => scan((r.data && r.data.fields && r.data.fields['qf-ref']) || r.ref));
    if (usedRefs) usedRefs.forEach(scan);
    _sessionSubRefs.forEach(scan);
    return parentRef + '(' + _subRefLetters(max + 1) + ')';
  }

  // 「サブも一緒にコピーしますか？」：サブ案件ツリーのチェック一覧。戻り値＝コピーする案件の id の Set（やめる＝null）
  // 親のチェックを外すと、その下のサブは自動でチェックが外れて選べなくなる（親が無いとぶら下げられないため）
  async function _pickSubsToCopy(srcName, nodes) {
    const wrap = document.createElement('div');
    const count = (ns) => ns.reduce((n, k) => n + 1 + count(k.kids || []), 0);
    const build = (ns) => {
      const ul = document.createElement('ul'); ul.className = 'dup-subs';
      ns.forEach(n => {
        const li = document.createElement('li');
        const lb = document.createElement('label');
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = true; cb.value = n.id;
        const nm = document.createElement('span'); nm.textContent = n.name || '（無題）';
        lb.appendChild(cb); lb.appendChild(nm);
        if (n.ref) { const rf = document.createElement('small'); rf.textContent = n.ref; lb.appendChild(rf); }
        li.appendChild(lb);
        if (n.kids && n.kids.length) {
          const sub = build(n.kids); li.appendChild(sub);
          cb.addEventListener('change', () => sub.querySelectorAll('input').forEach(x => { x.checked = cb.checked; x.disabled = !cb.checked; }));
        }
        ul.appendChild(li);
      });
      return ul;
    };
    wrap.appendChild(build(nodes));
    const ok = (typeof uiConfirm === 'function')
      ? await uiConfirm({
          title: 'サブ案件も一緒にコピーしますか？',
          lines: ['「' + srcName + '」にはサブ案件が ' + count(nodes) + ' 件あります。チェックを入れたサブは、コピーしたメインのサブとして一緒にコピーします（チェックをすべて外すと、メインだけをコピーします）。'],
          okLabel: 'コピーする', content: wrap,
        })
      : confirm('サブ案件 ' + count(nodes) + ' 件も一緒にコピーしますか？');
    if (!ok) return null;
    const set = new Set();
    wrap.querySelectorAll('input[type=checkbox]').forEach(x => { if (x.checked && !x.disabled) set.add(x.value); });
    if (typeof uiConfirm !== 'function') nodes.forEach(function add(n) { set.add(n.id); (n.kids || []).forEach(add); });
    return set;
  }

  // コピーの本体。opts：asSub（サブ案件を作成）／parentId（コピーをこの案件のサブとして付ける）／usedNames（まとめてコピーするときの名前の重複避け）
  // 戻り値：{ id, name, srcName, linked }（失敗は undefined。asSub は従来どおり自分でトーストと一覧の更新まで行う）
  async function _dupCore(c, id, opts) {
    opts = opts || {};
    const asSub = !!opts.asSub;
    let src = _cloudRows.find(r => r.id === id);
    if (!src) {
      // ダッシュボード一覧（_cloudRows）が未取得の文脈（類似見積パネルからの直接コピー等）
      // でも動くよう、見つからなければ直接1件取得する
      const { data: row, error: fetchErr } = await c.from(_table())
        .select('id,name,data').eq('id', id).single();
      if (!fetchErr && row) src = row;
    }
    if (!src || !src.data) { quoteShowToast('⚠️ コピー元が見つかりません', 'warn'); return; }
    const newData = JSON.parse(JSON.stringify(src.data));
    if (!newData.fields) newData.fields = {};
    // 新規案件としてのコピーのため、コピー元の「入力完了」マークは引き継がない
    if (Array.isArray(newData.rows)) newData.rows.forEach(r => { if (r) { delete r.done; delete r.doneAt; delete r.doneBy; delete r.srcDoneAt; delete r.srcDoneBy; delete r.srcFrom; delete r.imp; } });
    // ステータスもコピー元を引き継がず「下書き中」に戻す（下の insert の status 列と揃える）。
    // ここを揃えないと、コピー直後にこの案件を開いた際 data.fields の古いステータスで
    // 復元されてしまう（cloudSetStatus と同じ理由の食い違い）。
    newData.fields['qf-status'] = CLOUD_STATUS_DEFAULT;
    // コピー元の内容を「前回提示分」として記録し、改定中の案件と同じ仕組みで
    // コピー先の追加/変更行をハイライトできるようにする（行の uid はそのままコピー
    // されるため、以降コピー先を編集すればそこから差分が出る）。
    if (!asSub && typeof window.buildRevisionSnapshotFromRowsData === 'function') {
      const baseline = window.buildRevisionSnapshotFromRowsData(src.data.rows);
      if (baseline.rows.length) newData.fields['qf-revision-baseline'] = JSON.stringify(baseline);
    }
    const srcRef = (newData.fields['qf-ref'] || '').trim();
    // gen：オリジナル=1、その最初のコピー=2、コピーのコピー=3…と数える。
    // root：チェーンの先頭（最初のオリジナル）を常に指す。コピー元自体がコピーで
    // あれば root を引き継ぎ、そうでなければコピー元自身が root になる。
    const srcCf = src.data && src.data.copiedFrom;
    if (asSub) {
      delete newData.copiedFrom;   // コピー元自身が代替わりの印を持っていても、サブには引き継がない
      delete newData.fields['qf-revision-baseline'];
    } else {
      newData.copiedFrom = {
        id: src.id, name: src.name, ref: srcRef,
        gen: (srcCf && srcCf.gen ? srcCf.gen : 1) + 1,
        root: (srcCf && srcCf.root) || { id: src.id, name: src.name, ref: srcRef },
      };
    }
    // 発番ID取得済みなら新REF#をコピー時点で採番（未取得の場合はコピー元番号を保持）
    // サブ（サブ案件を作成・サブのコピー・メインと一緒にコピーするサブ）は、親の番号 + (A)(B)… で採番する。
    // 親の番号が無いときは、通常のコピーと同じ（新しい番号／無ければコピー元の番号）
    const subParentRef = asSub ? srcRef : (opts.parentId ? (opts.parentRef || '').trim() : '');
    const newRef = subParentRef
      ? _nextSubRef(subParentRef, opts.usedRefs)
      : (typeof generateQuoteRefValue === 'function' ? generateQuoteRefValue() : null);
    if (newRef) newData.fields['qf-ref'] = newRef;
    if (newRef && opts.usedRefs) opts.usedRefs.add(newRef);
    if (newRef && subParentRef) _sessionSubRefs.add(newRef);
    delete newData.fields['qf-core-ref'];   // 基幹REF#は手配した案件に固有のため、コピーには引き継がない
    ['qf-lost-reason', 'qf-lost-note', 'qf-inq-kind', 'qf-inq-channel', 'qf-inq-spec', 'qf-result-snooze'].forEach(k => delete newData.fields[k]);   // 失注理由・引き合いの経路は元の案件／依頼に固有
    delete newData.fields['qf-first-presented'];   // 初回の提示日時（回答スピード）もコピー元のもの
    delete newData.fields['qf-recv-time'];   // 受信時刻も元の依頼に固有
    delete newData.fields['qf-versions'];   // 提示履歴（版）はコピー元の案件のものなので引き継がない
    // 発行日・有効期限・提出期限はコピー元の古い日付のまま出力されないよう、新しい案件と同じ初期値にする
    // （発行日＝今日・有効期限＝今月末。有効期限が日付でない文字（スポットの「本船〇〇まで」等）はそのまま）
    {
      const _d = new Date(), _p = n => String(n).padStart(2, '0');
      const _today = _d.getFullYear() + '-' + _p(_d.getMonth() + 1) + '-' + _p(_d.getDate());
      const _eom = new Date(_d.getFullYear(), _d.getMonth() + 1, 0);
      newData.fields['qf-date'] = _today;
      const _vu = String(newData.fields['qf-valid-until'] || '');
      if (!_vu || /^\d{4}-\d{2}-\d{2}$/.test(_vu)) newData.fields['qf-valid-until'] = _eom.getFullYear() + '-' + _p(_eom.getMonth() + 1) + '-' + _p(_eom.getDate());
      delete newData.fields['qf-due'];
    }
    if (_followOn()) newData.fields['qf-follower'] = (_cloudUser && _cloudUser.email) || ''; else delete newData.fields['qf-follower'];   // フォロー担当はコピーした人から（引き継ぎ履歴はコピー元のものなので消す）
    delete newData.fields['qf-follow-log'];
    delete newData.fields['qf-ops'];   // 受注後の業務の進捗はコピー元の案件のもの
    delete newData.fields['qf-won-past'];   // 📜 過去の受注の印もコピー元の案件のもの
    // 📜 旧フォーマットの札（案件タグ「旧フォーマット取込」）も外す。コピーは新しい見積なので、古い紙の見た目・「過去の受注」にしない（2026-12・意地悪チェック）
    if (typeof window.wonPastStripOldTag === 'function') newData.fields['qf-tags-data'] = window.wonPastStripOldTag(newData.fields['qf-tags-data']);
    delete newData.fields['qf-core-ref2'];   // 基幹 ID（復路）も手配した案件に固有
    delete newData.fields['qf-cp-keys'];     // B/L・ブッキング・コンテナ番号も手配した案件に固有
    delete newData.fields['qf-cp-keys-ai']; delete newData.fields['qf-core-ref-ai']; delete newData.fields['qf-cp-sub'];   // メールから読んだ印・提出の控えも
    delete newData.fields['qf-ship-docs'];   // AI で読んだ SI の内容も手配した案件に固有
    delete newData.fields['qf-requests'];    // 依頼されていること（① 基本の一覧）も元の引き合いに固有
    delete newData.fields['qf-related-data'];   // 関連番号・メール件名も元の引き合いに固有のため引き継がない
    const existingNames = _cloudRows.map(r => r.name).concat(opts.usedNames ? Array.from(opts.usedNames) : []);
    let baseName = src.name + (asSub ? ' のサブ' : ' のコピー');
    let copyName = baseName;
    let n = 2;
    while (existingNames.includes(copyName)) copyName = baseName + '_' + (n++);
    const f = newData.fields || {};
    const customer       = (f['qf-customer']    || '').trim() || null;
    const person         = (f['qf-person']      || '').trim() || null;
    const _cc = window.quoteCaseConds ? window.quoteCaseConds(f) : null;   // 全部の案の値（_presetColumns と同じ）
    const incoterms      = (_cc ? _cc.incoterms : (f['cond-incoterms'] || '').trim()) || null;
    const transport_mode = (_cc ? _cc.mode      : (f['cond-mode']       || '').trim()) || null;
    let pol = (f['z2Pol'] || '').trim() || null;
    let pod = (f['z2Pod'] || '').trim() || null;
    let carrier = (f['z2Carrier'] || '').trim() || null;
    try {
      const rts = JSON.parse(f['z2-routes-data'] || '[]');
      if (Array.isArray(rts) && rts.length) {
        if (!pol) pol = rts.map(r => r.pol).filter(Boolean).join(', ') || null;
        if (!pod) pod = rts.map(r => r.pod).filter(Boolean).join(', ') || null;
        if (!carrier) carrier = rts.map(r => r.carrier).filter(Boolean).join(', ') || null;
      }
    } catch(e) {}
    const subcons = _extractSubcons(newData);
    const ref = (f['qf-ref'] || '').trim() || null;
    let tags = [];
    try {
      const parsed = JSON.parse(f['qf-tags-data'] || '[]');
      if (Array.isArray(parsed)) tags = parsed.map(t => String(t || '').trim()).filter(Boolean);
    } catch(e) {}
    const { data: ins, error } = await _withOptionalCols(['ref', 'tags'], excluded => {
      const q = c.from(_table()).insert(Object.assign(
        { name: copyName, data: newData, subcons, status: CLOUD_STATUS_DEFAULT,
          customer, person, incoterms, transport_mode, pol, pod, carrier,
          owner_email: _cloudUser.email, created_by: _cloudUser.email },
        excluded.has('ref')  ? {} : { ref },
        excluded.has('tags') ? {} : { tags }
      ));
      return q.select('id').single();   // できた案件の id が要る（サブにするとき・関連を引き継ぐとき）
    });
    if (error) { quoteShowToast('⚠️ ' + (asSub ? 'サブ案件の作成' : 'コピー') + 'に失敗：' + error.message, 'warn', 5000); return; }
    const newId = ins && ins.id;
    if (opts.usedNames) opts.usedNames.add(copyName);
    if (!asSub) {
      // 関連を引き継ぐ：コピーを parentId のサブとして付ける（トーストと一覧の更新は呼び出し側）
      let linked = false;
      if (opts.parentId && newId) {
        const lk = await cloudLinkPresets(opts.parentId, newId, '', { silent: true, parent: opts.parentId });
        linked = !!lk.ok;
      }
      return { id: newId, name: copyName, srcName: src.name, linked, ref: (newData.fields['qf-ref'] || '').trim() };
    }
    // ---- サブ案件：できた案件をコピー元のサブとして関連付ける ----
    if (!newId) { quoteShowToast('⚠️ サブ案件は作成しましたが、関連付けできませんでした（一覧から関連付けてください）', 'warn', 7000); cloudListPresets(); return; }
    let lk = await cloudLinkPresets(src.id, newId, '', { silent: true, parent: src.id });
    if (lk.ok) {
      quoteShowToast('🌱 「' + src.name + '」のサブ案件を作成しました → 「' + copyName + '」' + (newData.fields['qf-ref'] ? '（番号 ' + newData.fields['qf-ref'] + '）' : ''), 'success', 4000);
    } else {
      // メイン／サブの列が無い（SQL 未実行）ときなどは、ただの関連として付けておく
      const plain = await cloudLinkPresets(src.id, newId, '', { silent: true });
      quoteShowToast(plain.ok
        ? (_linkHierarchyMissing ? _HIER_SQL_HINT + '（サブ案件は作成し、ただの関連として付けました）'
                                 : '⚠️ サブ案件は作成しましたが、メイン／サブには設定できず、ただの関連として付けました')
        : '⚠️ サブ案件は作成しましたが、関連付けに失敗しました（一覧の「関連付けモード」から付けてください）', 'warn', 8000);
    }
    cloudListPresets();
    return { id: newId, name: copyName, srcName: src.name, linked: !!lk.ok, ref: (newData.fields['qf-ref'] || '').trim() };
  }
  // 「🌱 サブ作成」＝この案件をコピーして、サブ案件として関連付ける
  function cloudCreateSubPreset(rawId) { return cloudDuplicatePreset(rawId, { asSub: true }); }

  // ---------- 🧬 代替わり元（前の案件）をあとから紐づける ----------
  // 代替わりは、新しい案件の data.copiedFrom（コピー元・世代 gen・オリジナル root）で持つ。
  // 「コピーして新規作成」以外にも、新規作成した案件へ、あとから前の案件を紐づけて代替わりを設定できる。
  const _succRef  = r => ((r.data && r.data.fields && r.data.fields['qf-ref']) || r.ref || '').trim();
  const _succGen  = r => ((r.data && r.data.copiedFrom && r.data.copiedFrom.gen) || 1);
  const _succRoot = r => ((r.data && r.data.copiedFrom && r.data.copiedFrom.root) || { id: r.id, name: r.name, ref: _succRef(r) });
  // この案件から代替わりした案件（子・孫…）の id。選べない候補（循環を防ぐ）と世代の再計算に使う
  function _succDescendants(id) {
    const out = new Set(), queue = [id];
    while (queue.length) {
      const cur = queue.shift();
      _cloudRows.forEach(r => {
        const cf = r.data && r.data.copiedFrom;
        if (cf && cf.id === cur && !out.has(r.id) && r.id !== id) { out.add(r.id); queue.push(r.id); }
      });
    }
    return out;
  }
  function _makeCopiedFrom(pred) {
    return { id: pred.id, name: pred.name, ref: _succRef(pred), gen: _succGen(pred) + 1, root: _succRoot(pred) };
  }
  // 紐づけ先に選べる案件の一覧（自分自身・自分から代替わりした案件は除く）
  window.cloudSuccessionCandidates = function (selfId) {
    const ex = new Set();
    if (selfId) { ex.add(selfId); _succDescendants(selfId).forEach(x => ex.add(x)); }
    return _cloudRows.filter(r => !ex.has(r.id)).map(r => ({
      id: r.id, name: r.name, ref: _succRef(r), customer: r.customer || '', person: r.person || '',
      status: r.status || '', updated_at: r.updated_at || '', gen: _succGen(r),
    }));
  };
  window.cloudSuccessionDescendantCount = id => _succDescendants(id).size;
  window.cloudMakeCopiedFrom = function (predId) {
    const pred = _cloudRows.find(r => r.id === predId);
    return pred ? _makeCopiedFrom(pred) : null;
  };
  window.cloudLoadedId = () => _loadedCloudId;
  window.cloudHasRows = () => _cloudRows.length > 0;
  // この案件から代替わりした案件の「世代」「オリジナル」を、新しいつながりに合わせて数え直す
  async function _cascadeSuccession(parent) {
    const c = _getClient();
    let n = 0, failed = 0;
    const seen = new Set([parent.id]), queue = [parent];
    while (queue.length) {
      const p = queue.shift();
      const kids = _cloudRows.filter(r => r.data && r.data.copiedFrom && r.data.copiedFrom.id === p.id && !seen.has(r.id));
      for (const k of kids) {
        seen.add(k.id);
        const { data: cur } = await c.from(_table()).select('data').eq('id', k.id).single();
        if (!cur || !cur.data || !cur.data.copiedFrom) continue;
        const nd = Object.assign({}, cur.data);
        nd.copiedFrom = Object.assign({}, nd.copiedFrom, { gen: p.gen + 1, root: p.root });
        const { data: u, error } = await c.from(_table()).update({ data: nd }).eq('id', k.id).select('id');   // 最終更新者・日時は変えない（世代の数え直しだけ）
        if (error || !u || !u.length) { failed++; continue; }
        k.data = nd; n++; _bodyCacheDrop(k.id);
        queue.push({ id: k.id, gen: p.gen + 1, root: p.root });
      }
    }
    return { updated: n, failed };
  }
  // predId を代替わり元（前の案件）に設定する。null で解除。案件を開かずに、案件データだけ更新する
  async function cloudSetPredecessor(rawId, predId) {
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ 先に Google でログインしてください', 'warn'); return false; }
    const id = decodeURIComponent(rawId);
    const row = _cloudRows.find(r => r.id === id);
    if (!row) { quoteShowToast('⚠️ 案件が見つかりません', 'warn'); return false; }
    const lockedBy = _lockedByOther(row);
    if (lockedBy) { quoteShowToast('🔒 ' + _nameFor(lockedBy) + ' さんが作業中のため変更できません', 'warn', 4000); return false; }
    let cf = null;
    if (predId) {
      const pred = _cloudRows.find(r => r.id === predId);
      if (!pred) { quoteShowToast('⚠️ 選んだ案件が見つかりません', 'warn'); return false; }
      if (predId === id || _succDescendants(id).has(predId)) { quoteShowToast('⚠️ 自分自身や、自分から代替わりした案件は選べません', 'warn', 4000); return false; }
      cf = _makeCopiedFrom(pred);
    }
    const { data: cur, error } = await c.from(_table()).select('data').eq('id', id).single();
    if (error || !cur) { quoteShowToast('⚠️ 案件を読み込めませんでした' + (error ? '：' + error.message : ''), 'warn', 5000); return false; }
    const newData = Object.assign({}, cur.data || {});
    if (cf) newData.copiedFrom = cf; else delete newData.copiedFrom;
    const nowIso = new Date().toISOString();
    const { data: upd, error: e2 } = await c.from(_table())
      .update({ data: newData, owner_email: _cloudUser.email, updated_at: nowIso }).eq('id', id).select('id');
    if (e2) { quoteShowToast('⚠️ 設定に失敗：' + e2.message, 'warn', 5000); return false; }
    if (!upd || !upd.length) { quoteShowToast('🔒 他メンバーが編集中のため設定できません（作業が終わってからお試しください）', 'warn', 6500); return false; }
    row.data = newData; row.owner_email = _cloudUser.email; row.updated_at = nowIso;
    // この案件から代替わりした案件の世代・オリジナルを数え直す
    const self = { id, gen: cf ? cf.gen : 1, root: cf ? cf.root : { id, name: row.name, ref: _succRef(row) } };
    const cas = await _cascadeSuccession(self);
    // 画面で開いている案件なら、画面側にも反映（あとの保存で消さない・競合検知の基準も更新）
    if (_loadedCloudId === id) {
      _loadedCloudTs = nowIso;
      if (typeof window.qfSetCopiedFrom === 'function') window.qfSetCopiedFrom(cf, { fromDb: true });
    }
    quoteShowToast(cf ? '🧬 「' + (row.name || '') + '」を ' + cf.gen + ' 代目として、「' + (cf.name || '') + '」の代替わりに設定しました'
                      : '🧬 代替わり元の設定を解除しました（オリジナルに戻しました）', 'success', 4500);
    if (cas.updated) quoteShowToast('🔁 この案件から代替わりした ' + cas.updated + ' 件の世代も数え直しました', 'info', 3500);
    if (cas.failed) quoteShowToast('⚠️ 編集中などで ' + cas.failed + ' 件の世代は更新できませんでした', 'warn', 6000);
    cloudListPresets(true);
    return true;
  }
  window.cloudSetPredecessor = cloudSetPredecessor;

  // プリセット管理モーダルが開かれたとき ui.js の openPresetMgr から呼ばれる
  function cloudOnPresetMgrOpen() {
    _renderCloudAuth();
    if (_cloudUser) cloudListPresets();
  }

  // OAuth リダイレクトで戻ってきた際の認証エラーを拾って画面に出す。
  // Supabase は失敗時に ?error=... と #error=... の両方を付けて戻すことがある。
  function _surfaceOAuthError() {
    const parse = str => {
      const out = {};
      (str || '').replace(/^[?#]/, '').split('&').forEach(kv => {
        const [k, v] = kv.split('=');
        if (k) out[decodeURIComponent(k)] = decodeURIComponent((v || '').replace(/\+/g, ' '));
      });
      return out;
    };
    const q = parse(window.location.search);
    const h = parse(window.location.hash);
    const err  = q.error || h.error;
    if (!err) return;
    const desc = q.error_description || h.error_description || err;
    quoteShowToast('⚠️ ログインに失敗しました：' + desc, 'warn', 8000);
    console.error('[cloud] OAuth error:', q, h);
    // URL からエラーを掃除（履歴を汚さない・リロードで再表示しない）
    if (window.history && window.history.replaceState) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }

  // ---------- 初期化 ----------
  function _initCloud() {
    if (_cloudInited) return;
    _cloudInited = true;
    _surfaceOAuthError();
    // 初期モード（新規＝編集可）。ボタン状態を整える
    _applyShareMode('edit');
    // 未保存検知：編集中のユーザー入力で dirty フラグを立てる
    var _qtab = document.getElementById('tab-quote-make');
    // メール取込モーダルの入力欄（原文・お客様名など）と、ダッシュボードの検索・絞り込み欄は案件の内容ではないので、未保存の変更とは数えない
    const _markUnlessImportModal = e => { if (e.target && e.target.closest && e.target.closest('#emailImportModal, #qpDashboard')) return; _markQuoteDirty(); };
    if (_qtab) { _qtab.addEventListener('input', _markUnlessImportModal); _qtab.addEventListener('change', _markUnlessImportModal); }
    // 行の状態を変えるボタン（入力完了・見積書に出さない・要調査・単価のオプション・グループの除外など）も未保存に数える
    const _ROW_STATE_BTN = '.row-done-btn, .row-hidequote-btn, .row-pending-btn, .row-mode-btns button, [class*="-mode-btn"], ' +
      '.subcon-group-excl, .subcon-subgroup-excl, .row-del-btn, .row-dup-btn, .row-add-btn, .ca-done-btn, .ca-hide-btn';
    if (_qtab) _qtab.addEventListener('click', e => {
      const b = e.target && e.target.closest && e.target.closest(_ROW_STATE_BTN);
      if (b && b.closest('#tableBody')) _markQuoteDirty();
    }, true);
    const _tb = document.getElementById('tableBody');
    if (_tb) { _rowSig = _calcRowSig(); new MutationObserver(() => {
      const sig = _calcRowSig();
      if (_rowSig === null || Date.now() < _rowSigQuietUntil) { _rowSig = sig; return; }
      if (sig !== _rowSig) { _rowSig = sig; _markQuoteDirty(); }
    }).observe(_tb, { childList: true }); }
    // タブを閉じる/離れる時はロックを即時解放（best-effort。失敗しても90秒で自動失効）
    window.addEventListener('pagehide', () => { if (_lockHeldId) _dropLock(); });
    window.addEventListener('beforeunload', (e) => {
      // 編集中に未保存の変更があるまま再読込・タブを閉じようとしたら、ブラウザ標準の確認を出す（自動保存は廃止済みで、そのままだと入力が消える）。
      // 実際に離れるとき（pagehide）にロックは解放されるので、ここでは確認を出す場合は解放しない（「このページに留まる」を選んでも編集を続けられる）。
      if (!window.__fwdLoggingOut && _shareMode === 'edit' && _dirtyNow()) { e.preventDefault(); e.returnValue = ''; return; }   // ログアウトの読み直しは、確認を済ませている
      if (_lockHeldId) _dropLock();
    });
    const c = _getClient();
    if (!c) { _authReady = true; _renderCloudAuth(); return; }
    // 確認が長引いても（通信が遅い等）、案内が永久に出ないことがないよう、4 秒で「未ログイン」として確定する
    setTimeout(() => { if (!_authReady) { _authReady = true; _renderCloudAuth(); } }, 4000);

    // 「いま画面に反映済みのログインの人」。同じ人のままの通知では何も読み直さない（通信量の削減）。
    // supabase-js は、別のタブから戻ったとき・トークン更新のたびにも「ログインした」通知を出すため、
    // 以前はそのたびに案件一覧・マスターの全件を取り直していた（Free プランの転送量が超過した原因）。
    let _authUid = null;

    // 既存セッション復元（OAuth リダイレクト直後もここで拾える）
    c.auth.getSession().then(({ data }) => {
      const u = (data && data.session && data.session.user) || null;
      if (u && _authUid === u.id) return;          // 通知側（INITIAL_SESSION）が先に処理済み
      _cloudUser = u;
      _authUid = u ? u.id : null;
      _authReady = true;                           // ログインの確認が終わった（これまでは案内も一覧も出さない）
      _renderCloudAuth();
      if (_cloudUser) {
        _loadProfiles().then(_renderCloudAuth); _initPresence();
        if (typeof window.statsLoadMasterCache === 'function') window.statsLoadMasterCache();   // クラウドのマスターを入力補完（品名・サブコン等）へ
        if (document.body.classList.contains('qp-dash-active')) cloudListPresets(true);
      }
    }).catch(() => { _authReady = true; _renderCloudAuth(); });

    // ログイン状態変化を監視
    c.auth.onAuthStateChange((_event, session) => {
      const u = (session && session.user) || null;
      const wasIn = !!_authUid;
      const same = !!u && _authUid === u.id;
      _cloudUser = u;   // トークンなど最新のユーザー情報には差し替える
      _authUid = u ? u.id : null;
      _authReady = true;                           // ログインの確認が終わった（同じ人のままでも、確認自体は終わっている）
      if (same) {
        // 同じ人のまま（タブに戻った・トークン更新）：表示名などを変えたとき以外は何も読み直さない
        if (_event === 'USER_UPDATED') _renderCloudAuth();
        return;
      }
      _renderCloudAuth();
      if (_cloudUser) {
        _loadProfiles().then(_renderCloudAuth);   // 自分のアバター/名前を反映
        _initPresence();
        if (typeof window.statsLoadMasterCache === 'function') window.statsLoadMasterCache();   // クラウドのマスターを入力補完へ
        const modal = document.getElementById('presetMgrModal');
        if (modal && modal.classList.contains('open')) cloudListPresets();
        if (document.body.classList.contains('qp-dash-active')) cloudListPresets(true);
      } else {
        _teardownPresence();
        if (_event === 'SIGNED_OUT') { _bodyCache = new Map(); _cloudRows = []; _lcClear(); }   // 端末に覚えた一覧も消す
        // ほかのタブでログアウトした・ログインが切れた：見た情報の控えを消して読み直す（下書きは本人のものなので残す）
        const LC = window.logoutClean;
        if (_event === 'SIGNED_OUT' && wasIn && LC && !LC.busy()) { LC.begin(); LC.wipe({ drafts: false }).then(LC.reload, LC.reload); }
      }
    });
  }

  // ---------- プロフィール編集（表示名＋アバター） ----------
  let _profEditColor = '';
  let _profEditEmoji = '';
  function openProfileEdit() {
    if (!_cloudUser) { quoteShowToast('⚠️ ログインが必要です', 'warn'); return; }
    const email = _cloudUser.email;
    const cur = _profileAv[email] || {};
    _profEditColor = cur.color || _avatarHashColor(email);
    _profEditEmoji = cur.emoji || '';
    const nameInp = document.getElementById('profNameInput');
    if (nameInp) nameInp.value = _cloudDisplayName(_cloudUser);
    const idEl = document.getElementById('profMemberNo');
    if (idEl) idEl.textContent = (window._myMemberNo != null) ? String(window._myMemberNo).padStart(2, '0') : '未割当';
    const emojiInp = document.getElementById('profEmojiInput');
    if (emojiInp) emojiInp.value = _profEditEmoji;
    const colWrap = document.getElementById('profColors');
    if (colWrap) colWrap.innerHTML = PROFILE_COLORS.map(c =>
      '<button type="button" class="prof-color' + (c === _profEditColor ? ' is-sel' : '') +
      '" style="background:' + c + '" data-c="' + c + '" onclick="profPickColor(\'' + c + '\')"></button>').join('');
    const emWrap = document.getElementById('profEmojis');
    if (emWrap) emWrap.innerHTML = PROFILE_EMOJIS.map(e =>
      '<button type="button" class="prof-emoji' + (e === _profEditEmoji ? ' is-sel' : '') +
      '" data-e="' + e + '" onclick="profPickEmoji(\'' + e + '\')">' + (e || '頭文字') + '</button>').join('');
    profUpdatePreview();
    document.getElementById('profOverlay').classList.add('open');
  }
  function closeProfileEdit(ev) {
    if (ev && ev.target && ev.target.id !== 'profOverlay' && ev.type === 'click') return;
    document.getElementById('profOverlay') && document.getElementById('profOverlay').classList.remove('open');
  }
  function profPickColor(c) {
    _profEditColor = c;
    document.querySelectorAll('#profColors .prof-color').forEach(b => b.classList.toggle('is-sel', b.dataset.c === c));
    profUpdatePreview();
  }
  function profPickEmoji(e) {
    _profEditEmoji = e;
    const inp = document.getElementById('profEmojiInput'); if (inp) inp.value = e;
    document.querySelectorAll('#profEmojis .prof-emoji').forEach(b => b.classList.toggle('is-sel', b.dataset.e === e));
    profUpdatePreview();
  }
  function profUpdatePreview() {
    const name = (document.getElementById('profNameInput') || {}).value || '';
    const emojiInp = ((document.getElementById('profEmojiInput') || {}).value || '').trim();
    const emoji = emojiInp || _profEditEmoji;
    const initial = (name.trim() || (_cloudUser && _cloudUser.email) || '?').trim().charAt(0).toUpperCase();
    const av = document.getElementById('profPreviewAv');
    const nm = document.getElementById('profPreviewName');
    if (av) { av.style.background = _profEditColor; av.textContent = emoji || initial; }
    if (nm) nm.textContent = name.trim() || '（名前未設定）';
  }
  async function saveProfile() {
    if (!_cloudUser) return;
    const c = _getClient(); if (!c) return;
    const name = ((document.getElementById('profNameInput') || {}).value || '').trim();
    if (!name) { quoteShowToast('⚠️ 表示名を入力してください', 'warn'); return; }
    const emojiInp = ((document.getElementById('profEmojiInput') || {}).value || '').trim();
    const emoji = emojiInp || _profEditEmoji || '';
    const color = _profEditColor || _avatarHashColor(_cloudUser.email);
    const saveBtn = document.querySelector('#profModal .prof-save');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '保存中…'; }
    // 表示名は auth にも反映（既存仕様）
    await c.auth.updateUser({ data: { display_name: name } });
    if (_cloudUser.user_metadata) _cloudUser.user_metadata.display_name = name;
    const { error } = await c.from('user_profiles').upsert(
      { email: _cloudUser.email, display_name: name, avatar_color: color, avatar_emoji: emoji,
        updated_at: new Date().toISOString() }, { onConflict: 'email' });
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '保存'; }
    if (error) {
      // avatar 列が未作成のときは表示名だけ保存（フォールバック）
      await c.from('user_profiles').upsert(
        { email: _cloudUser.email, display_name: name, updated_at: new Date().toISOString() },
        { onConflict: 'email' });
      quoteShowToast('✅ 表示名を保存しました（アバター列が未作成のため色/絵文字は未保存）', 'warn', 6000);
    } else {
      quoteShowToast('✅ プロフィールを保存しました', 'success');
    }
    _profileMap[_cloudUser.email] = name;
    _profileAv[_cloudUser.email] = { color, emoji };
    _renderCloudAuth();
    _trackEditing();   // Presence の表示名も更新
    const modal = document.getElementById('presetMgrModal');
    if (modal && modal.classList.contains('open')) _applyCloudFilter();
    if (typeof window.umRefreshIfOpen === 'function') window.umRefreshIfOpen();
    closeProfileEdit();
  }

  // ================================================================
  // ========== 💬 見積サマリパネル チャット ==========
  // ================================================================

  async function _loadQspComments() {
    const wrap = document.getElementById('qspChatList');
    if (!wrap) return;
    const c = _getClient();
    if (!c || !_cloudUser) {
      wrap.innerHTML = '<span class="cp-chat-login">ログインするとコメントを表示できます</span>';
      return;
    }
    if (!_loadedCloudId) {
      wrap.innerHTML = '<span class="cp-chat-login">チーム共有から案件を開くとチャットが表示されます</span>';
      return;
    }
    wrap.innerHTML = '<span class="cp-chat-loading">読み込み中…</span>';
    const id = _loadedCloudId, target = 'q:' + id;
    try { document.dispatchEvent(new CustomEvent('cloud:preview-open', { detail: { id } })); } catch (e) { /* 何もしない */ }   // 🔔 申し送りを開いた＝この見積へのメンションを「見た」に（js/mentions.js）
    // ✉️ この見積に届いたメール（進行管理と同じ ops_chat・js/quote/ops-mail.js）も一緒に読む
    const mailP = typeof window.opsMailQuoteLoad === 'function' ? window.opsMailQuoteLoad(target) : Promise.resolve(null);
    const [{ data, error }, mr] = await Promise.all([c
      .from('quote_comments')
      .select('id,body,created_by,created_at')
      .eq('preset_id', id)
      .order('created_at', { ascending: true }), mailP]);
    if (_loadedCloudId !== id) return;   // 読んでいる間に別の案件へ切り替わった
    _renderQspMailStrip(target);
    if (error) {
      console.error('[cloud] quote_comments fetch error:', error);
      wrap.innerHTML = '<span class="cp-chat-err">⚠️ 取得失敗：' + escHtml(error.message || String(error)) + '</span>';
      return;
    }
    const mails = (mr && mr.mails) || [];
    _renderQspComments((data || []).concat(mails.map(m => Object.assign({ _mail: true }, m)))
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))));
    wrap.scrollTop = 0;   // 新しい順なので先頭（最新）へ
  }

  // 案件が切り替わった（新規・クリア・別の案件を開く・新規保存）とき、申し送りの表示を空にして作り直す。
  // 一覧は案件ごとに取得して描画するため、そのままだと前の案件の申し送りと書きかけのメモが残る。
  // 申し送りのタブが開いていれば、いまの案件のものを取得し直す（案件が無ければ案内文）。閉じていれば開いたときに取得される。
  function _qspTitle() { return String((document.getElementById('qf-customer') || {}).value || '').trim(); }
  function _renderQspMailStrip(target) {
    const el = document.getElementById('qspMailStrip'); if (!el) return;
    el.innerHTML = target && typeof window.opsMailQuoteStripHtml === 'function' ? window.opsMailQuoteStripHtml(target, _qspTitle()) : '';
  }
  function _resetQspChat() {
    const strip = document.getElementById('qspMailStrip'); if (strip) strip.innerHTML = '';
    const input = document.getElementById('qspChatInput');
    if (input) input.value = '';
    const wrap = document.getElementById('qspChatList');
    if (wrap) wrap.innerHTML = '';
    if (document.getElementById('qspPane-chat')?.classList.contains('is-active')) _loadQspComments();
  }

  function _renderQspComments(rows) {
    const wrap = document.getElementById('qspChatList');
    if (!wrap) return;
    if (!rows.length) { wrap.innerHTML = '<span class="cp-chat-empty">まだコメントはありません</span>'; return; }
    // 編集画面の右レールは「新しい投稿が上」（取得は古い順のまま、表示のときだけ反転）
    wrap.innerHTML = rows.slice().reverse().map(r => {
      if (r._mail) return typeof window.opsMailQuoteItemHtml === 'function' ? window.opsMailQuoteItemHtml(r, _qspTitle()) : '';
      const isMine = _cloudUser && r.created_by === _cloudUser.email;
      const rawName = _nameFor(r.created_by);
      const name = escHtml(rawName);
      const dt   = new Date(r.created_at).toLocaleString('ja-JP', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
      return `<div class="cp-chat-item${isMine ? ' cp-chat-item--mine' : ''}">
        <div class="cp-chat-meta">${_chatAvatarHtml(r.created_by, rawName)}<span class="cp-chat-metatext">${name} · ${dt}</span></div>
        <div class="cp-chat-body">${escHtml(r.body)}</div>
      </div>`;
    }).join('');
  }

  async function qspPostComment() {
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ ログインが必要です', 'warn'); return; }
    if (!_loadedCloudId) { quoteShowToast('⚠️ チーム共有から案件を開いてください', 'warn'); return; }
    const input = document.getElementById('qspChatInput');
    const body  = input?.value.trim();
    if (!body) return;
    const btn = document.querySelector('#qspPane-chat .cp-chat-send');
    if (btn) btn.disabled = true;
    try {
      const { error } = await c.from('quote_comments').insert({
        preset_id:  _loadedCloudId,
        body,
        created_by: _cloudUser.email,
      });
      if (error) throw error;
      if (input) input.value = '';
      if (typeof window.mentionNotify === 'function') window.mentionNotify({ src: 'comment', target: _loadedCloudId, body });   // 🔔 @名前（js/mentions.js）
      await _loadQspComments();
    } catch(e) {
      quoteShowToast('⚠️ 送信失敗：' + (e.message || e), 'warn', 5000);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // ================================================================
  // ========== 💬 ダッシュボードカード内 申し送り（簡易表示＋投稿） ==========
  // ================================================================
  const _dashChatCache = {};   // presetId -> { count, body }

  // 一覧描画後に一括取得（N+1 回避：表示中の preset 全 ID を 1 クエリ）
  async function _loadDashChatSummaries(rows) {
    const c = _getClient();
    if (!c || !_cloudUser) return;
    const ids = (rows || []).map(r => r.id).filter(Boolean);
    if (!ids.length) return;
    // カード一覧は検索・絞り込み・並び替えのたびに毎回再描画されるが、申し送り
    // 件数はそれで変わるものではない。取得済みの案件はキャッシュから即時反映し、
    // まだ一度も取得していない案件だけをサーバーへ問い合わせる（さもないと
    // 検索ボックスへの1文字入力ごとに quote_comments へ問い合わせが飛んでしまう）
    const uncached = ids.filter(id => !(id in _dashChatCache));
    ids.forEach(id => { if (id in _dashChatCache) _applyDashChatSummary(id); });
    if (!uncached.length) return;
    // ✉️ この見積に届いたメール（ops_chat・target='q:<id>'）も数える。本文は読まない（件名・差出人だけ＝転送量を抑える）
    const mailQ = c.from('ops_chat')
      .select('id,target,created_at,subject:mail->>subject,mname:mail->>name,mfrom:mail->>from,mto:mail->to,mcc:mail->cc')   // 宛先は「誰から → 誰宛」の 1 行用
      .eq('kind', 'mail').in('target', uncached.map(id => 'q:' + id))
      .order('created_at', { ascending: true }).limit(1000);
    const [{ data, error }, mres] = await Promise.all([c
      .from('quote_comments')
      .select('id,preset_id,body,created_by,created_at')
      .in('preset_id', uncached)
      .order('created_at', { ascending: true }), mailQ.then(r => r, () => ({ data: null }))]);
    if (error) { console.error('[cloud] dash chat summary error:', error); return; }
    const map = {};
    const all = (data || []).concat(((mres && !mres.error && mres.data) || []).map(m => ({
      _mail: true, id: m.id, target: m.target, preset_id: String(m.target).slice(2), created_at: m.created_at,
      body: '✉ ' + (m.subject || '（件名なし）'), mail: { subject: m.subject || '', name: m.mname || '', from: m.mfrom || '', to: Array.isArray(m.mto) ? m.mto : [], cc: Array.isArray(m.mcc) ? m.mcc : [] },
    }))).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    all.forEach(r => {
      const e = map[r.preset_id] || (map[r.preset_id] = { count: 0, mails: 0, body: '', rows: [] });
      e.count++; if (r._mail) e.mails++; e.body = r.body;   // 昇順なので最後に残るのが最新
      e.rows.push(r);                       // 常時展開でスレッド全文を描画するため全行を保持
    });
    uncached.forEach(id => { _dashChatCache[id] = map[id] || { count: 0, body: '', rows: [] }; _applyDashChatSummary(id); });
  }

  function _applyDashChatSummary(presetId) {
    const wrap = document.getElementById('qpdListWrap');
    if (!wrap) return;
    const sel = (window.CSS && CSS.escape) ? CSS.escape(presetId) : presetId;
    const box = wrap.querySelector('.cloud-card-chat[data-cid="' + sel + '"]');
    if (!box) return;
    const s = _dashChatCache[presetId] || { count: 0, body: '', rows: [] };
    const cnt  = box.querySelector('.ccc-count');
    const prev = box.querySelector('.ccc-preview');
    if (cnt)  cnt.textContent  = s.count ? ('申し送り ' + (s.count - (s.mails || 0)) + (s.mails ? ' ・ ✉ ' + s.mails : '')) : '申し送り';
    if (prev) prev.textContent = s.count ? _truncateChat(s.body, 28) : '（まだありません）';
    box.classList.toggle('ccc-has', !!s.count);
    const co = box.querySelector('.ccc-chat-open');
    if (co) { co.hidden = !s.mails; co.textContent = '💬 チャット ' + (s.count || '') + ' ›'; }
    // 常時展開：スレッド本文をキャッシュから描画（追加クエリなし）。折り畳み状態（hidden）は変えない
    const listEl = box.querySelector('.ccc-list');
    if (listEl && Array.isArray(s.rows)) { _renderCardThread(listEl, s.rows); box.dataset.loaded = '1'; }
  }

  function _truncateChat(str, n) {
    str = String(str || '').replace(/\s+/g, ' ').trim();
    return str.length > n ? str.slice(0, n) + '…' : str;
  }

  window.dashToggleCardChat = function (btn) {
    const box = btn.closest('.cloud-card-chat'); if (!box) return;
    const panel = box.querySelector('.ccc-panel');
    if (panel.hasAttribute('hidden')) {
      panel.removeAttribute('hidden');
      box.classList.add('ccc-open');
      if (!box.dataset.loaded) _loadCardThread(box);
      _loadCardMailStrip(box);
    } else {
      panel.setAttribute('hidden', '');
      box.classList.remove('ccc-open');
    }
  };

  async function _loadCardThread(box) {
    const listEl = box.querySelector('.ccc-list');
    const presetId = box.dataset.cid;
    const c = _getClient();
    if (!c || !_cloudUser) { listEl.innerHTML = '<span class="cp-chat-login">ログインが必要です</span>'; return; }
    listEl.innerHTML = '<span class="cp-chat-loading">読み込み中…</span>';
    const { data, error } = await c
      .from('quote_comments')
      .select('id,body,created_by,created_at')
      .eq('preset_id', presetId)
      .order('created_at', { ascending: true });
    if (error) { listEl.innerHTML = '<span class="cp-chat-err">⚠️ 取得失敗</span>'; return; }
    box.dataset.loaded = '1';
    _renderCardThread(listEl, data || []);
    listEl.scrollTop = 0;   // 新しい順なので先頭（最新）へ
  }

  function _cardThreadHtml(rows) {
    if (!rows || !rows.length) return '<span class="cp-chat-empty">まだ申し送りはありません</span>';
    // ダッシュボードのカードは「新しい投稿が上」（取得・キャッシュは古い順のまま、表示のときだけ反転）
    return rows.slice().reverse().map(r => {
      const dt   = new Date(r.created_at).toLocaleString('ja-JP', { month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' });
      if (r._mail) {   // ✉️ 届いたメール（件名だけ）。押すとチャットの画面が開く（js/quote/ops-mail.js）
        const ml = r.mail || {};
        const flow = typeof window.opsMailFlowShort === 'function' && window.OpsSender ? window.opsMailFlowShort(ml, r.target) : '';   // 誰から → 誰宛
        return '<div class="cp-chat-item cp-chat-item--mail"><div class="cp-chat-meta"><span class="cp-chat-av cp-chat-av--mail" aria-hidden="true">✉</span><span class="cp-chat-metatext">' +
          escHtml(flow || ml.name || ml.from || '（差出人不明）') + ' · ' + dt + '</span></div>' +
          '<button type="button" class="cp-chat-mailbtn" data-omc="open" data-t="' + escHtml(r.target) + '"><b>' + escHtml(ml.subject || '（件名なし）') + '</b></button></div>';
      }
      const isMine = _cloudUser && r.created_by === _cloudUser.email;
      const rawName = _nameFor(r.created_by);
      const name = escHtml(rawName);
      return '<div class="cp-chat-item' + (isMine ? ' cp-chat-item--mine' : '') + '">' +
        '<div class="cp-chat-meta">' + _chatAvatarHtml(r.created_by, rawName) + '<span class="cp-chat-metatext">' + name + ' · ' + dt + '</span></div>' +
        '<div class="cp-chat-body">' + escHtml(r.body) + '</div></div>';
    }).join('');
  }
  function _renderCardThread(listEl, rows) {
    listEl.innerHTML = _cardThreadHtml(rows);
  }

  // 申し送りの拡大表示（モーダル）。投稿・新しい順の表示はカードと同じ（キャッシュ _dashChatCache を共有）
  window.dashExpandCardChat = function (btn) {
    const box = btn.closest('.cloud-card-chat'); if (!box) return;
    const id = box.dataset.cid;
    const title = (box.closest('.cloud-card') && box.closest('.cloud-card').querySelector('.cloud-card-name')?.textContent) || '';
    const s = _dashChatCache[id] || { rows: [] };
    document.getElementById('cccModal')?.remove();
    const w = document.createElement('div');
    w.id = 'cccModal'; w.className = 'ccc-overlay';
    w.innerHTML =
      '<div class="ccc-modal-box" role="dialog" aria-label="申し送り">' +
        '<div class="ccc-modal-head"><span>💬 申し送り <small>' + escHtml(title) + '（新しい順）</small></span>' +
          '<button type="button" class="ccc-modal-close" title="閉じる（Esc）">✕</button></div>' +
        '<div class="cloud-card-chat ccc-open" data-cid="' + escHtml(id) + '">' +
          '<div class="ccc-mailstrip"></div>' +
          '<div class="ccc-compose"><input type="text" class="ccc-input" placeholder="申し送りを入力…" onkeydown="dashCardChatKey(event,this)">' +
            '<button type="button" class="ccc-send" onclick="dashPostCardComment(this)">送信</button></div>' +
          '<div class="ccc-list ccc-list--big">' + _cardThreadHtml(s.rows) + '</div>' +
        '</div>' +
      '</div>';
    (document.getElementById('tab-quote-make') || document.body).appendChild(w);   // 見積タブ内のスタイル（チャットの見た目）を使うためタブ内に置く
    const close = () => { w.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    w.addEventListener('click', e => { if (e.target === w) close(); });
    w.querySelector('.ccc-modal-close').onclick = close;
    w.querySelector('.ccc-input').focus();
    _loadCardMailStrip(w.querySelector('.cloud-card-chat'), title);
  };
  // ✉️ カードの申し送りにも、この見積のアドレスの帯（発行・コピー・開く）を出す（開いたときだけ読む＝一覧の全部は読まない・js/quote/ops-mail.js）
  async function _loadCardMailStrip(box, title) {
    const el = box && box.querySelector('.ccc-mailstrip');
    if (!el || typeof window.opsMailQuoteLoad !== 'function' || !_cloudUser) return;
    const id = box.dataset.cid, t = 'q:' + id;
    if (title == null) title = (box.closest('.cloud-card') && box.closest('.cloud-card').querySelector('.cloud-card-name')?.textContent) || '';
    await window.opsMailQuoteLoad(t);
    if (!el.isConnected) return;
    el.innerHTML = window.opsMailQuoteStripHtml(t, title) || '';
  }

  window.dashCardChatKey = function (ev, input) {
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); window.dashPostCardComment(input); }
  };

  window.dashPostCardComment = async function (el) {
    const box = el.closest('.cloud-card-chat'); if (!box) return;
    const input = box.querySelector('.ccc-input');
    const body  = input && input.value.trim();
    if (!body) return;
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ ログインが必要です', 'warn'); return; }
    const send = box.querySelector('.ccc-send');
    if (send) send.disabled = true;
    try {
      const { error } = await c.from('quote_comments').insert({
        preset_id: box.dataset.cid, body, created_by: _cloudUser.email,
      });
      if (error) throw error;
      input.value = '';
      if (typeof window.mentionNotify === 'function') window.mentionNotify({ src: 'comment', target: box.dataset.cid, body });   // 🔔 @名前（js/mentions.js）
      const id = box.dataset.cid;
      const s = _dashChatCache[id] || (_dashChatCache[id] = { count: 0, body: '', rows: [] });
      if (!Array.isArray(s.rows)) s.rows = [];
      s.count = (s.count || 0) + 1; s.body = body;
      s.rows.push({ id: 'local-' + Date.now(), body, created_by: _cloudUser.email, created_at: new Date().toISOString() });
      _applyDashChatSummary(id);          // キャッシュから件数・プレビュー・スレッドを再描画（追加クエリなし）
      const listEl = box.querySelector('.ccc-list');
      if (listEl) listEl.scrollTop = 0;   // 新しい順なので先頭（最新）へ
      const big = document.querySelector('#cccModal .ccc-list');   // 拡大表示を開いていれば、そちらも更新
      if (big) { _renderCardThread(big, s.rows); big.scrollTop = 0; }
    } catch (e) {
      quoteShowToast('⚠️ 送信失敗：' + (e.message || e), 'warn', 5000);
    } finally {
      if (send) send.disabled = false;
    }
  };

  // ================================================================
  // ========== 🔗 ダッシュボードカード内 関連案件（quote_preset_links・双方向） ==========
  // ================================================================
  const DASH_LINKS_TOP_N = 3;
  // presetId -> { parent: メイン案件|null, kids: [サブ案件ツリー], peers: [ただの関連案件] }（各要素は { id,name,ref,status,note,linkId,kids? }）
  const _dashLinkCache = {};
  const _dashLinkExpanded = new Set(); // 「さらに表示」中の presetId
  function _invalidateDashLinks() {
    for (const k in _dashLinkCache) delete _dashLinkCache[k];
    _dashLinkGen++;                       // 取得中の古い結果は捨てる
    _linkParentsState = 'none';           // メイン／サブの対応も取り直す（それまでは前の対応で描く）
  }
  const _emptyLinks = () => ({ parent: null, kids: [], peers: [] });

  // 表示中カードの関連案件を一括取得（N+1 回避：リンク1クエリ＋サブのツリー最大3段ぶん＋相手案件メタ1クエリ）
  async function _loadDashLinks(rows) {
    const c = _getClient();
    if (!c || !_cloudUser) return;
    const ids = (rows || []).map(r => r.id).filter(Boolean);
    if (!ids.length) return;
    const gen = _dashLinkGen;
    const uncached = ids.filter(id => !(id in _dashLinkCache));
    ids.forEach(id => { if (id in _dashLinkCache) _applyDashLinks(id); });
    if (!uncached.length) return;
    const inList = '(' + uncached.join(',') + ')';
    const { data: links, error } = await _selectLinks(c, q => q.or('preset_a.in.' + inList + ',preset_b.in.' + inList));
    if (gen !== _dashLinkGen) return _loadDashLinks(rows);   // 取得中に関連付けが変わった：古い結果は使わず取り直す
    if (error) { uncached.forEach(id => { _dashLinkCache[id] = _emptyLinks(); }); return; }  // テーブル未作成等は関連なし扱い
    const set = new Set(uncached);
    const direct = {}; uncached.forEach(id => (direct[id] = []));   // 各カードのメイン／ただの関連（サブはツリーで別取得）
    const otherIds = new Set();
    (links || []).forEach(l => {
      [l.preset_a, l.preset_b].forEach(self => {
        if (!set.has(self) || l.preset_a === l.preset_b) return;
        const { other, rel } = _linkRel(l, self);
        if (rel === 'child') return;
        direct[self].push({ oid: other, rel, note: l.note || '', linkId: l.id });
        otherIds.add(other);
      });
    });
    const kidMap = await _fetchKidMap(c, uncached, LINK_TREE_DEPTH);
    _kidMapIds(kidMap).forEach(x => otherIds.add(x));
    const metaMap = {};
    if (otherIds.size) {
      const { data: metas } = await c.from('quote_presets')
        .select('id,name,ref,status').in('id', Array.from(otherIds));
      (metas || []).forEach(m => { metaMap[m.id] = m; });
    }
    if (gen !== _dashLinkGen) return _loadDashLinks(rows);   // 同上（後半の取得中に変わった場合）
    uncached.forEach(id => {
      const e = _emptyLinks(); const seen = new Set();
      direct[id].forEach(x => {
        const m = metaMap[x.oid]; if (!m || seen.has(m.id)) return; seen.add(m.id);
        const item = Object.assign({}, m, { note: x.note, linkId: x.linkId });
        if (x.rel === 'parent') { if (!e.parent) e.parent = item; } else e.peers.push(item);
      });
      e.kids = _buildKidTree(kidMap, id, metaMap, new Set([id]), 1);
      _dashLinkCache[id] = e;
      _applyDashLinks(id);
    });
  }

  function _applyDashLinks(presetId) {
    const wrap = document.getElementById('qpdListWrap');
    if (!wrap) return;
    const sel = (window.CSS && CSS.escape) ? CSS.escape(presetId) : presetId;
    const e = _dashLinkCache[presetId] || _emptyLinks();
    const box = wrap.querySelector('.cloud-card-links[data-lid="' + sel + '"]');
    if (box) box.innerHTML = _dashLinksInnerHtml(presetId, e);
    const pl = wrap.querySelector('.cloud-card-parentline[data-pid="' + sel + '"]');
    if (pl) pl.innerHTML = _dashParentLineHtml(presetId, e);
  }

  // 位置づけの選択（基準の案件から見た相手：関連／サブ／メイン）。基準 anchorId は、カード自身か、ツリー内の親ノード
  function _roleSelectHtml(m, anchorId, cur) {
    const opt = (v, label) => '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + label + '</option>';
    return '<select class="clink-role" onclick="event.stopPropagation()" title="位置づけを変える（基準の案件から見た相手）" ' +
      'onchange="dashSetLinkRole(\'' + encodeURIComponent(m.linkId) + '\',\'' + encodeURIComponent(anchorId) + '\',this.value)">' +
      opt('none', '🔗 関連') + opt('sub', '🌱 サブ') + opt('main', '👑 メイン') + '</select>';
  }
  // 1 件ぶんの行（プレビューのボタン＋位置づけ選択＋解除＋関連付けの理由）
  function _clinkRowHtml(m, anchorId, cur) {
    const st = m.status || CLOUD_STATUS_DEFAULT;
    const badge = '<span class="cloud-status-badge cloud-status--' + _statusClass(st) + '">' + escHtml(st) + '</span>';
    const ref = m.ref ? '<span class="clink-ref">' + escHtml(m.ref) + '</span>' : '';
    const note = m.note ? '<div class="clink-note" title="関連付けの理由">📝 ' + escHtml(m.note) + '</div>' : '';
    const role = m.linkId ? _roleSelectHtml(m, anchorId, cur) : '';
    const unlink = m.linkId
      ? '<button type="button" class="clink-unlink" onclick="event.stopPropagation();dashUnlinkCardLink(\'' + encodeURIComponent(m.linkId) + '\')" title="この関連付けを解除（双方のカードから外れます）">✕</button>'
      : '';
    return '<div class="cloud-clink-wrap">' +
      '<div class="cloud-clink-row">' +
      '<button type="button" class="cloud-clink" onclick="cloudPreviewPreset(\'' + encodeURIComponent(m.id) + '\')" title="内容をプレビュー">' +
      badge + '<span class="clink-name">' + escHtml(m.name || '（無題）') + '</span>' + ref + '</button>' +
      role + unlink + '</div>' + note + '</div>';
  }
  // サブ案件ツリーの 1 ノード（入れ子）。anchorId＝このノードの親（メイン）の案件
  function _clinkTreeNodeHtml(node, anchorId) {
    const kids = (node.kids && node.kids.length)
      ? '<ul class="clink-tree">' + node.kids.map(k => _clinkTreeNodeHtml(k, node.id)).join('') + '</ul>' : '';
    return '<li class="clink-tree-node">' + _clinkRowHtml(node, anchorId, 'sub') + kids + '</li>';
  }
  // カード上部の「↳ サブ／メイン：○○」（この案件がサブのとき）
  function _dashParentLineHtml(presetId, e) {
    return '';   // Design 42-7：「↳ サブ：○○」は出さない（関連の一覧に入る）
  }
  // Design 42-7：メイン・サブ・関連を 1 つの「🔗 関連 N件」にまとめる（札を押すと一覧が開く）
  const _dashLinkOpen = new Set();
  window.dashToggleLinkList = function (pid) {
    const id = decodeURIComponent(pid);
    if (_dashLinkOpen.has(id)) _dashLinkOpen.delete(id); else _dashLinkOpen.add(id);
    _applyDashLinks(id);
  };
  function _dashLinksInnerHtml(presetId, e) {
    if (!e) return '';
    const flat = [];
    const seen = new Set([presetId]);
    const push = (m, anchor) => { if (!m || seen.has(m.id)) return; seen.add(m.id); flat.push({ m, anchor }); };
    if (e.parent) push(e.parent, presetId);
    const walk = (ns, anchor) => (ns || []).forEach(n => { push(n, anchor); walk(n.kids, n.id); });
    walk(e.kids, presetId);
    (e.peers || []).forEach(m => push(m, presetId));
    if (!flat.length) return '';   // 関連なしは何も描かない（:empty で非表示）
    const open = _dashLinkOpen.has(presetId);
    return '<button type="button" class="cloud-link-badge" aria-expanded="' + (open ? 'true' : 'false') + '" onclick="event.stopPropagation();dashToggleLinkList(\'' + encodeURIComponent(presetId) + '\')">🔗 関連 ' + flat.length + '件 ' + (open ? '▴' : '▾') + '</button>' +
      (open ? '<div class="cloud-clink-list">' + flat.map(x => _clinkRowHtml(x.m, x.anchor, 'none')).join('') + '</div>' : '');
  }

  window.dashToggleCardLinks = function (encId) {
    const id = decodeURIComponent(encId);
    if (_dashLinkExpanded.has(id)) _dashLinkExpanded.delete(id); else _dashLinkExpanded.add(id);
    _applyDashLinks(id);
  };

  // ダッシュボードのカードから関連付けを解除（双方向リンクを1行削除）
  window.dashUnlinkCardLink = async function (encLinkId) {
    const linkId = decodeURIComponent(encLinkId);
    if (!confirm('この関連付けを解除しますか？（双方のカードから外れます。案件自体は削除されません）')) return;
    if (typeof cloudUnlinkPreset !== 'function') return;
    const ok = await cloudUnlinkPreset(linkId);   // 成功時は _invalidateDashLinks 済み
    if (ok) _applyCloudFilter();                   // ダッシュボードを再描画して関連案件を取り直す
  };

  // 位置づけ（関連／サブ／メイン）の変更。基準はカード自身かツリー内の親ノード
  window.dashSetLinkRole = async function (encLinkId, encAnchorId, role) {
    const ok = await cloudSetLinkRole(decodeURIComponent(encLinkId), decodeURIComponent(encAnchorId), role);
    _applyCloudFilter();   // 失敗時も、選択肢の見た目を実際の状態へ戻すために描き直す
    return ok;
  };

  // ================================================================
  // ========== 📦 ストレージ使用量表示 ==========
  // ================================================================

  async function _refreshStorageInfo() {
    const el = document.getElementById('cloudStorageInfo');
    if (!el) return;
    const c = _getClient();
    if (!c || !_cloudUser) { el.textContent = ''; return; }
    const { data } = await c.from('quote_attachments').select('file_size');
    const totalBytes = (data || []).reduce((s, r) => s + (r.file_size || 0), 0);
    const fmt = totalBytes < 1024 * 1024
      ? (totalBytes / 1024).toFixed(0) + ' KB'
      : (totalBytes / (1024 * 1024)).toFixed(1) + ' MB';
    el.textContent = `📦 添付合計 ${fmt}`;
  }

  // ================================================================
  // ========== 💬 案件チャット ==========
  // ================================================================

  function cpSwitchRightPane(name) {
    ['summary', 'chat'].forEach(n => {
      const tab  = document.getElementById('cpRTab_' + n);
      const pane = document.getElementById('cpPane_' + n);
      const active = n === name;
      if (tab)  tab.classList.toggle('cp-rtab--active', active);
      if (pane) pane.style.display = active ? '' : 'none';
    });
    if (name === 'chat') _loadComments(_cpId);
  }

  async function _loadComments(presetId) {
    const c    = _getClient();
    const wrap = document.getElementById('cpChatList');
    if (!wrap) return;
    if (!c || !_cloudUser) {
      wrap.innerHTML = '<span class="cp-chat-login">ログインするとコメントを表示できます</span>';
      return;
    }
    wrap.innerHTML = '<span class="cp-chat-loading">読み込み中…</span>';
    const { data, error } = await c
      .from('quote_comments')
      .select('id,body,created_by,created_at')
      .eq('preset_id', presetId)
      .order('created_at', { ascending: true });
    if (error) {
      console.error('[cloud] quote_comments fetch error:', error);
      wrap.innerHTML = '<span class="cp-chat-err">⚠️ 取得失敗：' + escHtml(error.message || String(error)) + '</span>';
      return;
    }
    _renderComments(data || []);
    wrap.scrollTop = 0;   // 新しい順なので先頭（最新）へ
  }

  function _renderComments(rows) {
    const wrap = document.getElementById('cpChatList');
    if (!wrap) return;
    if (!rows.length) {
      wrap.innerHTML = '<span class="cp-chat-empty">まだコメントはありません</span>';
      return;
    }
    // 新しい投稿が上（取得は古い順のまま、表示のときだけ反転・2026-12）
    wrap.innerHTML = rows.slice().reverse().map(r => {
      const isMine = _cloudUser && r.created_by === _cloudUser.email;
      const rawName = _nameFor(r.created_by);
      const name = escHtml(rawName);
      const dt   = new Date(r.created_at).toLocaleString('ja-JP', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
      return `<div class="cp-chat-item${isMine ? ' cp-chat-item--mine' : ''}">
        <div class="cp-chat-meta">${_chatAvatarHtml(r.created_by, rawName)}<span class="cp-chat-metatext">${name} · ${dt}</span></div>
        <div class="cp-chat-body">${escHtml(r.body)}</div>
      </div>`;
    }).join('');
  }

  async function cpPostComment() {
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ ログインが必要です', 'warn'); return; }
    if (!_cpId) return;
    const input = document.getElementById('cpChatInput');
    const body  = input?.value.trim();
    if (!body) return;
    const btn = document.querySelector('.cp-chat-send');
    if (btn) btn.disabled = true;
    try {
      const { error } = await c.from('quote_comments').insert({
        preset_id:  _cpId,
        body,
        created_by: _cloudUser.email,
      });
      if (error) throw error;
      if (input) input.value = '';
      if (typeof window.mentionNotify === 'function') window.mentionNotify({ src: 'comment', target: _cpId, body });   // 🔔 @名前（js/mentions.js）
      await _loadComments(_cpId);
    } catch(e) {
      quoteShowToast('⚠️ 送信失敗：' + (e.message || e), 'warn', 5000);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // ================================================================
  // ========== 📎 添付ファイル管理 ==========
  // ================================================================

  const _ATTACH_BUCKET = () => window.CLOUD_CONFIG?.attachmentBucket || 'quote-attachments';
  const _ATTACH_MAX_W  = 1920;   // 画像リサイズ上限（px）
  const _ATTACH_QUALITY = 0.82;  // JPEG 圧縮品質

  // 画像をクライアント側で圧縮（非画像はそのまま返す）
  function _compressImage(file) {
    return new Promise(resolve => {
      if (!file.type.startsWith('image/')) { resolve(file); return; }
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, _ATTACH_MAX_W / img.width);
        const canvas = document.createElement('canvas');
        canvas.width  = Math.round(img.width  * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          blob => resolve(new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' })),
          'image/jpeg', _ATTACH_QUALITY
        );
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  // 添付ファイル一覧を取得してレンダリング
  async function _loadAttachments(presetId) {
    const c = _getClient();
    if (!c || !presetId) return;
    const wrap = document.getElementById('cpAttachList');
    if (!wrap) return;
    wrap.innerHTML = '<span class="cp-attach-loading">読み込み中…</span>';
    const { data, error } = await c
      .from('quote_attachments')
      .select('id,file_name,file_size,mime_type,storage_path,uploaded_by,created_at')
      .eq('preset_id', presetId)
      .order('created_at', { ascending: false });
    if (error) { wrap.innerHTML = '<span class="cp-attach-err">⚠️ 取得失敗</span>'; return; }
    _renderAttachments(data || []);
  }

  function _renderAttachments(rows) {
    const wrap = document.getElementById('cpAttachList');
    if (!wrap) return;
    if (!rows.length) { wrap.innerHTML = '<span class="cp-attach-empty">添付ファイルなし</span>'; return; }
    wrap.innerHTML = rows.map(r => {
      const kb   = r.file_size ? (r.file_size / 1024).toFixed(0) + ' KB' : '';
      const icon = (r.mime_type || '').startsWith('image/') ? '🖼' : '📄';
      const idEnc = encodeURIComponent(r.id);
      const pathEnc = encodeURIComponent(r.storage_path);
      return `<div class="cp-attach-item">
        <span class="cp-attach-icon">${icon}</span>
        <span class="cp-attach-name" title="${escHtml(r.file_name)}">${escHtml(r.file_name)}</span>
        <span class="cp-attach-size">${escHtml(kb)}</span>
        <button class="cp-attach-dl"  onclick="cpDownloadAttachment('${pathEnc}')" title="ダウンロード">⬇</button>
        <button class="cp-attach-del" onclick="cpDeleteAttachment('${idEnc}','${pathEnc}')" title="削除">✕</button>
      </div>`;
    }).join('');
  }

  // ファイル選択後にアップロード
  async function cpUploadAttachment(input) {
    const c = _getClient();
    if (!c || !_cloudUser) { quoteShowToast('⚠️ ログインが必要です', 'warn'); return; }
    if (!_cpId) { quoteShowToast('⚠️ 先にプレビューで案件を開いてください', 'warn'); return; }
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';

    const btn = document.getElementById('cpAttachUploadBtn');
    if (btn) { btn.disabled = true; btn.textContent = '圧縮・送信中…'; }
    try {
      const compressed = await _compressImage(file);
      const path = `${_cpId}/${Date.now()}_${compressed.name.replace(/[^\w.\-]/g, '_')}`;
      const { error: upErr } = await c.storage.from(_ATTACH_BUCKET()).upload(path, compressed, { upsert: false });
      if (upErr) throw upErr;
      const { error: dbErr } = await c.from('quote_attachments').insert({
        preset_id:    _cpId,
        storage_path: path,
        file_name:    file.name,
        file_size:    compressed.size,
        mime_type:    compressed.type,
        uploaded_by:  _cloudUser.email,
      });
      if (dbErr) throw dbErr;
      quoteShowToast('📎 添付しました', 'success', 2500);
      _loadAttachments(_cpId);
      _refreshStorageInfo();
    } catch(e) {
      quoteShowToast('⚠️ アップロード失敗：' + (e.message || e), 'warn', 5000);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '📎 ファイルを添付'; }
    }
  }

  // ダウンロード（署名付き URL を 60 秒発行）
  async function cpDownloadAttachment(rawPath) {
    const c = _getClient();
    if (!c) return;
    const path = decodeURIComponent(rawPath);
    const { data, error } = await c.storage.from(_ATTACH_BUCKET()).createSignedUrl(path, 60);
    if (error || !data?.signedUrl) { quoteShowToast('⚠️ URL 取得失敗', 'warn'); return; }
    const a = document.createElement('a');
    a.href = data.signedUrl;
    a.download = path.split('/').pop();
    a.click();
  }

  // 削除
  async function cpDeleteAttachment(rawId, rawPath) {
    if (!confirm('この添付ファイルを削除しますか？')) return;
    const c = _getClient();
    if (!c) return;
    const id   = decodeURIComponent(rawId);
    const path = decodeURIComponent(rawPath);
    const { error: stErr } = await c.storage.from(_ATTACH_BUCKET()).remove([path]);
    if (stErr) { quoteShowToast('⚠️ Storage 削除失敗：' + stErr.message, 'warn'); return; }
    const { error: dbErr } = await c.from('quote_attachments').delete().eq('id', id);
    if (dbErr) { quoteShowToast('⚠️ DB 削除失敗：' + dbErr.message, 'warn'); return; }
    quoteShowToast('✅ 削除しました', 'success', 2000);
    _loadAttachments(_cpId);
    _refreshStorageInfo();
  }

  // ---------- window 公開（onclick 用） ----------
  window.openProfileEdit     = openProfileEdit;
  window.closeProfileEdit    = closeProfileEdit;
  window.profPickColor       = profPickColor;
  window.profPickEmoji       = profPickEmoji;
  window.profUpdatePreview   = profUpdatePreview;
  window.saveProfile         = saveProfile;
  window.cloudLogin          = cloudLogin;
  window.cloudLogout         = cloudLogout;
  window.cloudSaveCurrent    = cloudSaveCurrent;
  window.cloudLoadPreset      = cloudLoadPreset;
  window.cloudPdfPreset       = cloudPdfPreset;
  window.qpdRankSetTab        = qpdRankSetTab;
  window.qpdFilterCustomer    = qpdFilterCustomer;
  window.qpdRankToggleAll     = qpdRankToggleAll;
  window.qpdFilterTagRank     = qpdFilterTagRank;
  window.qpdTagRankToggleAll  = qpdTagRankToggleAll;
  window.qpdResetAllFilters   = qpdResetAllFilters;
  window.cloudDeletePreset    = cloudDeletePreset;
  window.cloudAdminReleaseLock = cloudAdminReleaseLock;
  window.cloudDuplicatePreset = cloudDuplicatePreset;
  window.cloudCreateSubPreset = cloudCreateSubPreset;
  window.cloudListPresets    = cloudListPresets;
  window.cloudGetAllRows     = () => (_cloudRows || []).slice();
  // 開いている案件を、ほかのメンバーが編集ロック中なら {email, name}（一覧の読み込み時点の情報＝目安）。見積入力の新画面の「🔒 ○○さんが編集中」の札が読む
  window.quoteLockedByOther = function () {
    try {
      const r = (_cloudRows || []).find(x => String(x.id) === String(_loadedCloudId)); const by = r && _lockedByOther(r);
      return by ? { email: by, name: _nameFor(by) } : null;
    } catch (e) { return null; }
  };
  window.cloudGetClient      = _getClient;
  window.cloudCurrentUser    = () => _cloudUser;
  window.cloudOnPresetMgrOpen = cloudOnPresetMgrOpen;
  window.cloudSearchInput      = cloudSearchInput;
  window.cloudFilterStatus     = cloudFilterStatus;
  window.cloudFilterScope      = cloudFilterScope;
  window.cloudScopeSelect      = cloudScopeSelect;
  window.cloudSetStatus        = cloudSetStatus;
  window.cloudToggleHoldReminder = cloudToggleHoldReminder;
  window.cloudEditFollow        = cloudEditFollow;
  window.cloudCancelFollowEdit  = cloudCancelFollowEdit;
  window.cloudSaveFollow        = cloudSaveFollow;
  window.cloudClearFollow       = cloudClearFollow;
  window.cloudToggleFollowFilter = cloudToggleFollowFilter;
  window.cloudTogglePendingFilter = cloudTogglePendingFilter;
  window.cloudStoreRawQuote = cloudStoreRawQuote;
  window.cloudOpenPendingImport = cloudOpenPendingImport;
  window.cloudIsLoggedIn = () => !!_cloudUser;
  window.cloudConfirmLeaveUnsaved = _confirmLeaveUnsaved;
  window.cloudAddFreeEntry = cloudAddFreeEntry;
  window.cloudWriteCaseFields = cloudWriteCaseFields;
  window.cloudReloadCaseFields = cloudReloadCaseFields;
  window.cloudIsLockedByOther = id => { const r = (_cloudRows || []).find(x => x.id === id); return r ? _lockedByOther(r) : null; };
  window.cloudFollowMe = cloudFollowMe;
  window.cloudFollowAssign = cloudFollowAssign;
  window.cloudFollowRelease = cloudFollowRelease;
  window.cloudFilterFollower = cloudFilterFollower;
  window.cloudCurrentEmail = () => (_cloudUser && _cloudUser.email) || '';
  window.cloudTeamMembers = () => _followMembers();   // 担当に選べる人（進行管理の作業カードから）
  window.cloudNameFor = e => _nameFor(e);
  window.toggleCloudAdvSearch  = toggleCloudAdvSearch;
  window.cloudFilterAdvanced   = cloudFilterAdvanced;
  window.clearCloudAdvSearch   = clearCloudAdvSearch;
  window.cloudPreviewPreset    = cloudPreviewPreset;
  window.closeCloudPreview     = closeCloudPreview;
  window.cloudImportSelectedRows = cloudImportSelectedRows;
  window.cloudPreviewLoadFull  = cloudPreviewLoadFull;
  window.cloudCopyFromPreview  = cloudCopyFromPreview;
  window.cpToggleAll           = cpToggleAll;
  window.cpToggleGroup         = cpToggleGroup;
  window.cpUpdateSelCount      = _cpUpdateSelCount;
  window.cpUploadAttachment    = cpUploadAttachment;
  window.cpDownloadAttachment  = cpDownloadAttachment;
  window.cpDeleteAttachment    = cpDeleteAttachment;
  window.cpSwitchRightPane     = cpSwitchRightPane;
  window.cpPostComment         = cpPostComment;
  window.qspPostComment        = qspPostComment;
  window.qspLoadChat           = _loadQspComments;
  // 作業モード（閲覧／編集）操作
  window.quoteModeEdit     = quoteModeEdit;
  window.quoteModeSaveDone = quoteModeSaveDone;
  window.quoteModeNew      = quoteModeNew;
  window.quoteModeClear    = quoteModeClear;
  // ページ切替（ダッシュボード／エディタ）
  window.qpShowDashboard   = qpShowDashboard;
  window.qpBackToDashboard = qpBackToDashboard;
  window.qpShowEditor      = qpShowEditor;
  window.cloudIsUnsavedNew = () => !_loadedCloudId;   // 管理者の一時機能（admin-creator-edit.js）：未保存の新規案件か
  window.qpNewQuote        = qpNewQuote;
  window.qpDockAction      = qpDockAction;
  // ダッシュボード：詳細検索・並び替え・表示切替
  window.qpdToggleAdv   = qpdToggleAdv;
  window.cloudRerenderDash = function () { try { _renderStatusChips(); _renderQpdStats(); _applyCloudFilter(); } catch (e) {} };   // 表示モード切替・📋 結果をまとめて付けたあと（js/ui-mode.js・result-bulk.js）   // 表示モード切替時に一覧を描き直す（js/ui-mode.js）
  window.qpdApplyAdv    = qpdApplyAdv;
  window.qpdClearAdv    = qpdClearAdv;
  window.qpdClearSearch = qpdClearSearch;
  window.qpdSetSort     = qpdSetSort;
  window.qpdSetView     = qpdSetView;
  window.qpdToggleWeek  = qpdToggleWeek;
  window.qpdGetView     = () => _cloudView;
  window.qpdLoadMore    = qpdLoadMore;
  // 添付ファイル
  window.qfAttachUpload     = qfAttachUpload;
  window.qfAttachOpen       = qfAttachOpen;
  window.qfAttachDelete     = qfAttachDelete;
  window.qfRenderAttachments = qfRenderAttachments;
  window.qfRenderStorageMeter = qfRenderStorageMeter;
  // 資料を追加ダイアログ（sources.js）が、ファイルを添付できる状態かを知るための読み取り口
  // 「案件のファイル」（case-files.js）用：この案件の添付の一覧（14 日以内のもの）と、確認なしの削除
  window.qfAttachList = async function () {
    var c = _getClient();
    if (!c || !_cloudUser) return { state: 'nologin', rows: [] };
    if (!_loadedCloudId) return { state: 'unsaved', rows: [] };
    var res = await c.from('quote_attachments').select('id,file_name,file_size,mime_type,storage_path,uploaded_by,created_at').eq('preset_id', _loadedCloudId).order('created_at', { ascending: false });
    if (res.error) return { state: 'error', error: res.error.message, rows: [] };
    var now = Date.now();
    var rows = (res.data || []).filter(function (a) { return !a.created_at || (now - new Date(a.created_at).getTime()) < ATT_TTL_DAYS * 86400000; })
      .map(function (a) { a.expires_at = a.created_at ? new Date(new Date(a.created_at).getTime() + ATT_TTL_DAYS * 86400000).toISOString() : null; return a; });
    return { state: 'ok', rows: rows };
  };
  window.qfAttachRemove = async function (attId, rawPath) {
    var c = _getClient(); if (!c) return false;
    var del = await c.from('quote_attachments').delete().eq('id', attId);
    if (del.error) { quoteShowToast('⚠️ 削除に失敗：' + del.error.message, 'warn', 6000); return false; }
    try { await c.storage.from(_ATTACH_BUCKET()).remove([decodeURIComponent(rawPath)]); } catch (e) {}
    qfRenderAttachments();
    return true;
  };
  window.qfAttachState = function () { return { loggedIn: !!_cloudUser, saved: !!_loadedCloudId, configured: !!_getClient() }; };

  // ---------- 他モジュール（行パターン等）からのログイン情報参照用 ----------
  window.quoteCloudUser   = function () { return _cloudUser; };
  window.quoteCloudClient = function () { return _getClient(); };
  window.quoteCurrentUserEmail = function () { return (_cloudUser && _cloudUser.email) || ''; };   // 提示履歴（quote-versions.js）等が使う
  window.quoteCloudLoadedId = function () { return _loadedCloudId; };
  window.quoteDisplayName = function (email) { return (email && _profileMap[email]) || email || '—'; };
  window.quoteLoadProfiles = _loadProfiles;

  // supabase-js は <head> で defer 読み込みのため DOMContentLoaded を待つ
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _initCloud);
  } else {
    _initCloud();
  }
