/* 📎 添付の書類の札（2026-12・ユーザーの依頼「添付にラベルを付けて後から参照しやすく」「バージョン管理もできると良い」）
 *   案件チャットのメールの添付（届いた添付・チャットから送った添付）に「書類の札」（インボイス・B/L・A/N など）を付ける。
 *   ・札は表 ops_mail_docs（docs/sql/ops-mail.sql ⑰）にチームで共有。1 つの添付に札は 1 つ＋書類番号（ref）＋メモ（note）
 *   ・📌 札を付けた添付は 7 日で消えない（受け口 ops-mail-in が残す）。札の無い添付は今までどおり 7 日で消える
 *   ・版：同じ案件・同じ札・同じ書類番号の書類を、届いた順に第 1 版・第 2 版…（いちばん新しいものが「最新」）
 *   ・札の候補はファイル名から決まりで出す（AI は使わない・押すまで札にしない）
 *   ・案件チャットの［📎 書類］タブ（tabHtml）と、全部の案件をまたいで探す窓（openSearch・ヘッダーの［📎 書類］）
 *   窓口：window.OpsDocs = { KINDS, suggest, load, of, kept, gone, rowHtml, tabHtml, count, openSearch, edit, missing }
 *   変わったら document に 'opsdocs' を送る（ops-mail.js が描き直す）。表がまだ無いときは札のボタンを出さない。
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const toast = (m, t) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'success', 3000); };
  const isMissing = e => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /(does not exist|Could not find the table)/i.test(e.message || ''));
  const canWrite = () => window._myRole !== 'viewer';
  const fmtSize = n => n >= 1048576 ? (Math.round(n / 104857.6) / 10) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : (n || 0) + ' B';
  const dShort = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const p = x => String(x).padStart(2, '0'); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
  const dYmd = iso => { const d = new Date(iso); if (isNaN(d)) return ''; return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate(); };
  const FILE_DAYS = 7;   // 札の無い添付を残す日数（ops-mail-in の ATTACH_DAYS と同じ）
  const MAXLEN = 20, REFLEN = 40, NOTELEN = 100;
  const BUCKET = 'ops-mail';
  const MOVED_DAYS = 7;   // 🚚 移し替えてからアプリのファイルを消すまでの日数（ops-mail-in の MOVED_DAYS と同じ）
  const DCOLS = 'id,chat_id,fidx,label,ref,note,name,size,path,mail_at,removed_at,moved_at,moved_by,moved_to,purged_at,created_by,created_at,updated_at';
  const nameOf = e => (e && typeof window.cloudNameFor === 'function') ? (window.cloudNameFor(e) || e) : (e || '');
  const TO_KEY = 'opsDocsMovedTo_v1';   // 最後に入れた移し先（この端末）
  const lastTo = () => { try { return localStorage.getItem(TO_KEY) || ''; } catch (e) { return ''; } };
  // 🚚 移し替えの札（まだ／済み・だれが・いつ・どこへ）
  function moveHtml(d, opt) {
    opt = opt || {};
    if (!d) return '';
    if (!d.moved_at) return '<span class="odoc-mv is-todo" title="社内サーバーなど所定の場所へ、まだ移していません">🚚 まだ移し替えていない</span>' +
      (canWrite() && !opt.noBtn ? (srvOn() ? ' <button type="button" class="opm-btn opm-btn-pri odoc-mv-btn" data-odoc="srvsave" data-ids="' + esc(d.id) + '" title="' + esc(srvName() + 'のフォルダへ保存して、「移し替えた」にします') + '">💾 ' + esc(srvName()) + 'へ保存</button>' : '') +
        ' <button type="button" class="opm-btn odoc-mv-btn" data-odoc="move" data-ids="' + esc(d.id) + '">✓ 移し替えた</button>' : '');
    const left = Math.max(0, Math.ceil((Date.parse(d.moved_at) + MOVED_DAYS * 864e5 - Date.now()) / 864e5));
    return '<span class="odoc-mv is-done" title="' + esc('移した人：' + nameOf(d.moved_by) + '・' + dShort(d.moved_at) + (d.moved_to ? '・移し先：' + d.moved_to : '')) + '">✓ 移し替え済み</span>' +
      '<small class="odoc-mv-who">' + esc(nameOf(d.moved_by)) + '・' + esc(dShort(d.moved_at)) + (d.moved_to ? '・<span class="odoc-mv-to">' + esc(d.moved_to) + '</span>' : '') +
      (d.purged_at ? '・アプリのファイルは消しました' : '・アプリのファイルはあと ' + left + ' 日で消えます') + '</small>' +
      (canWrite() && !opt.noBtn && !d.purged_at ? ' <button type="button" class="opm-link odoc-mv-undo" data-odoc="unmove" data-id="' + esc(d.id) + '">まだに戻す</button>' : '');
  }

  // 札の種類（並べる順）。ファイル名の決まり（re）は上から順に見て、最初に合ったものを候補にする
  const KINDS = [
    { k: 'B/L', ic: '🚢', re: /bill\s*of\s*lading|waybill|(^|[^a-z])(h|m|draft[\s_-]*)?b[\/_-]?l([^a-z]|$)|(^|[^a-z])swb([^a-z]|$)|船荷証券|B\/L/i },
    { k: 'A/N', ic: '📬', re: /arrival|(^|[^a-z])a[\/_-]?n([^a-z]|$)|到着案内|アライバル/i },
    { k: 'ブッキング', ic: '📅', re: /booking|(^|[^a-z])bkg|(^|[^a-z])bc([^a-z]|$)|ブッキング/i },
    { k: 'S/I', ic: '📝', re: /shipping\s*instruction|(^|[^a-z])s[\/_-]?i([^a-z]|$)|船積依頼/i },
    { k: 'D/R', ic: '📦', re: /dock\s*receipt|(^|[^a-z])d[\/_-]?r([^a-z]|$)/i },
    { k: '請求書', ic: '💴', re: /請求|debit\s*note|(^|[^a-z])d[\/_-]?n([^a-z]|$)/i },
    { k: 'インボイス', ic: '🧾', re: /invoice|(^|[^a-z])inv([^a-z]|$)|(^|[^a-z])c[\/_-]?i([^a-z]|$)|インボイス/i },
    { k: 'パッキングリスト', ic: '📋', re: /packing|(^|[^a-z])p[\/_-]?l([^a-z]|$)|パッキング/i },
    { k: '見積', ic: '💼', re: /quot|見積|estimate/i },
    { k: '許可書', ic: '🛃', re: /許可|permit|clearance|申告/i },
    { k: '原産地証明', ic: '🏷', re: /origin|原産地|form[\s_-]?[ae]([^a-z]|$)/i },
    { k: '保険', ic: '🛡', re: /insurance|保険/i },
    { k: '写真', ic: '📷', re: null },
    { k: 'その他', ic: '📄', re: null },
  ];
  const kindOf = l => KINDS.find(x => x.k === l) || null;
  const icOf = l => (kindOf(l) || { ic: '🏷' }).ic;
  // ファイル名から札の候補（無ければ ''）。写真（JPG・HEIC）は「写真」。PNG は署名のロゴが多いので候補を出さない
  function suggest(name, type) {
    const n = String(name || '').replace(/\.[a-z0-9]{1,5}$/i, '');
    for (const x of KINDS) if (x.re && x.re.test(n)) return x.k;
    if (/\.(jpe?g|heic|heif)$/i.test(String(name || '')) || /^image\/(jpe?g|heic|heif)$/i.test(String(type || ''))) return '写真';
    return '';
  }

  // ---- 読み込み（チャットを開いたときに、その案件のメールの分だけ） ----
  const st = { by: new Map(), missing: false, loaded: new Set(), all: null, allAt: 0, pop: null, src: null };
  const key = (id, i) => id + ':' + i;
  const changed = () => { try { document.dispatchEvent(new CustomEvent('opsdocs')); } catch (e) { /* 古いブラウザ */ } };
  async function load(ids, force) {
    const c = client(); if (!c) return;
    loadCfg();   // 💾 社内サーバーへ保存の設定（待たない）
    const need = (ids || []).filter(id => id && (force || !st.loaded.has(id)));
    if (!need.length) return;
    for (let k = 0; k < need.length; k += 150) {
      const part = need.slice(k, k + 150);
      try {
        const { data, error } = await c.from('ops_mail_docs').select(DCOLS).in('chat_id', part).limit(3000);
        if (error) { if (isMissing(error)) st.missing = true; return; }
        st.missing = false;
        part.forEach(id => { st.loaded.add(id); for (const kk of Array.from(st.by.keys())) if (kk.indexOf(id + ':') === 0) st.by.delete(kk); });
        (data || []).forEach(r => { if (!r.removed_at) st.by.set(key(r.chat_id, r.fidx), r); });
      } catch (e) { return; }
    }
    changed();
  }
  const of = (id, i) => st.by.get(key(id, i)) || null;
  const kept = (id, i) => !!of(id, i);
  // 添付が消えているか：gone の印／片付け済み（files_gone）で札が無い／7 日を過ぎて札が無い
  function gone(m, i) {
    const f = m && m.mail && (m.mail.files || [])[i];
    if (!f || f.gone) return true;
    if (kept(m.id, i)) return false;
    if (m.files_gone) return true;
    const t = Date.parse(m.created_at || '');
    return !!(t && Date.now() - t > FILE_DAYS * 864e5);
  }
  // 移し替えて消したファイルの説明（ops-mail.js の消えた添付の行に出す）
  function goneNote(m, i) {
    const d = m && of(m.id, i);
    return d && d.purged_at ? '移し替え済みのため、アプリのファイルは消しました（' + nameOf(d.moved_by) + (d.moved_to ? '・移し先：' + d.moved_to : '') + '）' : '';
  }
  const daysLeft = m => { const t = Date.parse(m.created_at || ''); return t ? Math.max(0, Math.ceil((t + FILE_DAYS * 864e5 - Date.now()) / 864e5)) : FILE_DAYS; };

  // ---- 版：同じ札・同じ書類番号の書類を、届いた順に数える ----
  const gkey = r => r.label + '|' + String(r.ref || '').trim().toLowerCase();
  function versions(rows) {
    const g = new Map();
    rows.forEach(r => { const k = gkey(r); if (!g.has(k)) g.set(k, []); g.get(k).push(r); });
    const out = new Map();
    g.forEach(list => {
      list.sort((a, b) => String(a.mail_at || a.created_at).localeCompare(String(b.mail_at || b.created_at)));
      list.forEach((r, i) => out.set(r.id, { v: i + 1, n: list.length, latest: i === list.length - 1, same: i > 0 && list[i - 1].name === r.name && +list[i - 1].size === +r.size }));
    });
    return { groups: g, ver: out };
  }
  // 1 つのチャット（案件）の札：S.list（ops-mail.js の行）から
  function caseRows(list) {
    const rows = [];
    (list || []).forEach(m => (((m.mail || {}).files) || []).forEach((f, i) => { const d = of(m.id, i); if (d) rows.push(Object.assign({}, d, { _m: m, _f: f, _i: i })); }));
    return rows;
  }
  function count(list) { return caseRows(list).length; }

  // ---- メールの添付の 1 行に付ける札（ops-mail.js filesHtml から） ----
  //   札がある：［📌 インボイス 第 2 版］（押すと直す）／候補がある：［＋ B/L？］（押すとすぐ札に）＋［🏷］／どちらも無い：［🏷 札］
  function rowHtml(m, i, list) {
    if (st.missing || !m || !m.id) return '';
    const f = ((m.mail || {}).files || [])[i]; if (!f || f.inl) return '';
    const d = of(m.id, i), w = canWrite();
    if (d) {
      const vv = versions(caseRows(list)).ver.get(d.id);
      return '<span class="odoc-tagw"><button type="button" class="odoc-chip is-kept" data-odoc="edit" data-id="' + esc(m.id) + '" data-i="' + i + '"' + (w ? '' : ' disabled') + ' title="札を付けた書類は 7 日で消えずに残ります' + (w ? '（押すと直せます）' : '') + '">📌 ' + icOf(d.label) + ' ' + esc(d.label) + (d.ref ? ' ' + esc(d.ref) : '') +
        (vv && vv.n > 1 ? ' <b>第' + vv.v + '版' + (vv.latest ? '・最新' : '') + '</b>' : '') + '</button>' +
        (d.moved_at ? '<span class="odoc-mv is-done is-mini" title="' + esc('移し替え済み：' + nameOf(d.moved_by) + '・' + dShort(d.moved_at) + (d.moved_to ? '・' + d.moved_to : '')) + '">✓ 移し替え済み</span>' : '<span class="odoc-mv is-todo is-mini" title="社内サーバーなど所定の場所へ、まだ移していません（［📎 書類］で「移し替えた」にできます）">🚚 まだ</span>') +
        (d.note ? '<small class="odoc-note">' + esc(d.note) + '</small>' : '') + '</span>';
    }
    if (!w || gone(m, i)) return '';
    const sg = suggest(f.n, f.t);
    return '<span class="odoc-tagw">' + (sg ? '<button type="button" class="odoc-chip is-sug" data-odoc="quick" data-id="' + esc(m.id) + '" data-i="' + i + '" data-l="' + esc(sg) + '" title="ファイル名から「' + esc(sg) + '」らしいと思いました。押すと札にして残します（7 日で消えません）">＋ ' + icOf(sg) + ' ' + esc(sg) + '？</button>' : '') +
      '<button type="button" class="odoc-chip is-add" data-odoc="edit" data-id="' + esc(m.id) + '" data-i="' + i + '" title="書類の札を付けて残します（7 日で消えません・後から［📎 書類］で探せます）">🏷' + (sg ? '' : ' 札') + '</button></span>';
  }

  // ---- 案件チャットの［📎 書類］タブ ----
  function tabHtml(list, ctx) {
    ctx = ctx || {};
    if (st.missing) return '<p class="omc-empty">書類の札の表がまだありません（管理者が docs/sql/ops-mail.sql の ⑰ を実行すると使えます）。それまで添付は 7 日で消えます。</p>';
    const rows = caseRows(list), V = versions(rows), w = canWrite();
    st.caseTarget = ctx.target || '';
    // 札の無いファイル（本文に貼られた画像は除く）
    const free = [], lost = [];
    (list || []).slice().reverse().forEach(m => {
      if (m.kind !== 'mail' && m.kind !== 'sent') return;
      (((m.mail || {}).files) || []).forEach((f, i) => { if (!f || f.inl || of(m.id, i)) return; (gone(m, i) ? lost : free).push({ m, f, i }); });
    });
    const labels = Array.from(new Set(rows.map(r => r.label))).sort((a, b) => KINDS.findIndex(x => x.k === a) - KINDS.findIndex(x => x.k === b));
    let h = '<div class="odoc-tab" data-odoc-scope="case">';
    h += '<div class="odoc-top"><input type="search" class="odoc-q" data-odoc-q placeholder="🔍 ファイル名・札・書類番号・差出人" aria-label="書類をさがす">' +
      '<button type="button" class="opm-btn odoc-all-btn" data-odoc="search">🔎 ほかの案件もさがす</button></div>';
    if (labels.length > 1) h += '<div class="odoc-chips" role="group" aria-label="札で絞り込む"><button type="button" class="odoc-fchip is-on" data-odoc="filter" data-l="">すべて <b>' + rows.length + '</b></button>' +
      labels.map(l => '<button type="button" class="odoc-fchip" data-odoc="filter" data-l="' + esc(l) + '">' + icOf(l) + ' ' + esc(l) + ' <b>' + rows.filter(r => r.label === l).length + '</b></button>').join('') + '</div>';
    const todo = rows.filter(r => !r.moved_at);
    if (rows.length) h += '<div class="odoc-mvbar' + (todo.length ? ' is-todo' : ' is-done') + '">' + (todo.length
      ? '🚚 社内サーバーなどへ<b>まだ移し替えていない書類 ' + todo.length + ' 件</b>' + (w && srvOn() ? '<button type="button" class="opm-btn opm-btn-pri odoc-mv-btn" data-odoc="srvsave" data-ids="' + esc(todo.map(r => r.id).join(',')) + '">💾 ' + todo.length + ' 件を' + esc(srvName()) + 'へ保存</button>' : '') +
        (w ? '<button type="button" class="opm-btn odoc-mv-btn" data-odoc="move" data-ids="' + esc(todo.map(r => r.id).join(',')) + '">✓ ' + todo.length + ' 件をまとめて移し替えた</button>' : '') +
        '<label class="odoc-todo-only"><input type="checkbox" data-odoc="todo"> まだのものだけ</label>'
      : '✓ 残している書類は、すべて移し替え済みです') + '<small>移し替えた書類は ' + MOVED_DAYS + ' 日でアプリから消えます（記録は残ります）' +
        (isAdmin() ? ' ・ <button type="button" class="opm-link" data-odoc="srvcfg">⚙ 移し先の設定</button>' : '') + '</small></div>';
    h += '<section class="odoc-sec"><h4>📌 残している書類 <small>' + rows.length + ' 件・7 日で消えません</small></h4>';
    if (!rows.length) h += '<p class="odoc-empty">まだありません。下の「札のないファイル」の［🏷］や候補を押すと、書類として残せます。</p>';
    else {
      // 札の並び → 書類番号 → 新しい版が上
      const gs = Array.from(V.groups.values()).sort((a, b) => (KINDS.findIndex(x => x.k === a[0].label) - KINDS.findIndex(x => x.k === b[0].label)) || String(a[0].ref).localeCompare(String(b[0].ref)));
      h += gs.map(g => {
        const r0 = g[0], s = (r0.label + ' ' + r0.ref).toLowerCase();
        return '<div class="odoc-grp" data-l="' + esc(r0.label) + '"><div class="odoc-gh">' + icOf(r0.label) + ' <b>' + esc(r0.label) + '</b>' + (r0.ref ? ' <span class="odoc-ref">' + esc(r0.ref) + '</span>' : '') +
          (g.length > 1 ? ' <small>' + g.length + ' 版</small>' : '') + '</div><ol class="odoc-vl">' +
          g.slice().reverse().map(r => {
            const vv = V.ver.get(r.id), m = r._m, ml = m.mail || {}, f = r._f;
            const txt = (s + ' ' + f.n + ' ' + (r.note || '') + ' ' + (ml.name || '') + ' ' + (ml.from || '') + ' ' + (ml.subject || '')).toLowerCase();
            return '<li class="odoc-v' + (vv.latest ? ' is-latest' : '') + (r.moved_at ? ' is-moved' : ' is-todo') + '" data-s="' + esc(txt) + '"><span class="odoc-vn">' + (g.length > 1 ? '第' + vv.v + '版' : '') + (vv.latest && g.length > 1 ? '<em>最新</em>' : '') + '</span>' +
              '<div class="odoc-vb">' + (gone(m, r._i) ? '<span class="odoc-gone">📎 ' + esc(f.n) + '</span>' : '<button type="button" class="omc-f" data-omc="file" data-id="' + esc(m.id) + '" data-i="' + r._i + '">📎 ' + esc(f.n) + '</button>') + ' <small>' + fmtSize(+f.s || 0) + '</small>' +
              (vv.same ? ' <small class="odoc-same">前の版と同じファイル</small>' : '') + (r.note ? '<div class="odoc-note">' + esc(r.note) + '</div>' : '') +
              '<div class="odoc-meta">' + esc(dShort(ml.date || m.created_at)) + ' ・ ' + (m.kind === 'sent' ? '送信' : esc(ml.name || ml.from || '')) + (ml.subject ? ' ・ ' + esc(ml.subject) : '') + '</div>' +
              '<div class="odoc-mvl">' + moveHtml(r) + '</div></div>' +
              '<div class="odoc-va">' + (w ? '<button type="button" class="opm-link" data-odoc="edit" data-id="' + esc(m.id) + '" data-i="' + r._i + '">🏷 直す</button>' : '') +
              '<button type="button" class="opm-link" data-omc="histgo" data-id="' + esc(m.id) + '">元のメール ›</button></div></li>';
          }).join('') + '</ol></div>';
      }).join('');
    }
    h += '</section>';
    if (free.length) {
      const docs = free.filter(x => !/\.png$/i.test(x.f.n || '')), pngs = free.filter(x => /\.png$/i.test(x.f.n || ''));
      const li = x => { const ml = x.m.mail || {}, sg = suggest(x.f.n, x.f.t); return '<li class="odoc-free" data-s="' + esc((x.f.n + ' ' + (ml.name || '') + ' ' + (ml.from || '') + ' ' + (ml.subject || '') + ' ' + sg).toLowerCase()) + '">' +
        '<div class="odoc-vb"><button type="button" class="omc-f" data-omc="file" data-id="' + esc(x.m.id) + '" data-i="' + x.i + '">📎 ' + esc(x.f.n) + '</button> <small>' + fmtSize(+x.f.s || 0) + ' ・ あと ' + daysLeft(x.m) + ' 日で消えます</small>' +
        '<div class="odoc-meta">' + esc(dShort(ml.date || x.m.created_at)) + ' ・ ' + (x.m.kind === 'sent' ? '送信' : esc(ml.name || ml.from || '')) + '</div></div>' +
        '<div class="odoc-va">' + (w ? rowHtml(x.m, x.i, list) : '') + '</div></li>'; };
      h += '<section class="odoc-sec odoc-sec-free"><h4>札のないファイル <small>' + free.length + ' 個・届いてから ' + FILE_DAYS + ' 日で消えます</small></h4><ul class="odoc-fl">' + docs.map(li).join('') +
        (pngs.length >= 3 ? '<li class="omc-png-fold"><details><summary>🖼 PNG 画像 ' + pngs.length + ' 個<small>署名のロゴなど・押すと開きます</small></summary><ul class="odoc-fl">' + pngs.map(li).join('') + '</ul></details></li>' : pngs.map(li).join('')) + '</ul></section>';
    }
    if (lost.length) h += '<details class="odoc-lost"><summary>保存期間が過ぎて消えたファイル ' + lost.length + ' 個（名前だけ残っています）</summary><ul>' +
      lost.slice(0, 100).map(x => '<li>📎 ' + esc(x.f.n) + ' <small>' + esc(dYmd((x.m.mail || {}).date || x.m.created_at)) + '</small></li>').join('') + '</ul></details>';
    h += '<p class="odoc-none" hidden>この条件の書類はありません</p></div>';
    return h;
  }
  // 絞り込みは描き直さずに、行を隠すだけ（打っている検索欄を作り直さない＝スマホのキーボードが閉じない）
  function applyFilter(scope) {
    if (!scope) return;
    const q = String((scope.querySelector('[data-odoc-q]') || {}).value || '').trim().toLowerCase();
    const on = scope.querySelector('.odoc-fchip.is-on'), l = on ? on.getAttribute('data-l') || '' : '';
    const words = q.split(/\s+/).filter(Boolean);
    const todoOnly = !!(scope.querySelector('[data-odoc="todo"]') || {}).checked;
    let n = 0;
    scope.querySelectorAll('[data-s]').forEach(li => {
      const grp = li.closest('[data-l]'), lab = grp ? grp.getAttribute('data-l') : '';
      const okL = !l || (grp ? lab === l : false);
      const s = li.getAttribute('data-s') || '';
      const okT = !todoOnly || li.classList.contains('is-todo');
      const ok = okL && okT && words.every(w => s.indexOf(w) >= 0);
      li.hidden = !ok; if (ok) n++;
    });
    scope.querySelectorAll('.odoc-grp').forEach(g => { g.hidden = !g.querySelector('[data-s]:not([hidden])'); });
    scope.querySelectorAll('.odoc-sec-free, .omc-png-fold').forEach(s => { s.hidden = !!l || todoOnly || !s.querySelector('[data-s]:not([hidden])'); });
    const lost = scope.querySelector('.odoc-lost'); if (lost) lost.hidden = !!(q || l || todoOnly);
    const none = scope.querySelector('.odoc-none'); if (none) none.hidden = n > 0 || !(q || l || todoOnly);
  }

  // ---- 札を付ける・直す小窓 ----
  //   メールの行は ops-mail.js が渡す（setSource）。全部の案件の窓からは、その行の写しを使う
  function setSource(fn) { st.src = fn; }
  function mailOf(id) { return typeof st.src === 'function' ? st.src(id) : null; }
  function closePop() { const p = $('odocPop'); if (p) p.remove(); st.pop = null; }
  function edit(id, i, anchor) {
    const m = mailOf(id); if (!m) return;
    const f = ((m.mail || {}).files || [])[i]; if (!f) return;
    if (!canWrite()) { toast('見るだけの権限では札を付けられません', 'info'); return; }
    const d = of(id, i);
    if (!d && gone(m, i)) { toast('このファイルは保存期間が過ぎて消えたため、残せません', 'info'); return; }
    closePop();
    const cur = d ? d.label : suggest(f.n, f.t);
    const p = document.createElement('div');
    p.id = 'odocPop'; p.className = 'odoc-pop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', '書類の札');
    p.innerHTML = '<div class="odoc-pop-h"><b>🏷 書類の札</b><button type="button" class="odoc-pop-x" data-odoc="close" aria-label="閉じる">✕</button></div>' +
      '<div class="odoc-pop-f">📎 ' + esc(f.n) + '</div>' +
      '<div class="odoc-kinds" role="radiogroup" aria-label="書類の種類">' + KINDS.map(x => '<button type="button" role="radio" class="odoc-k' + (x.k === cur ? ' is-on' : '') + '" aria-checked="' + (x.k === cur) + '" data-odoc="kind" data-l="' + esc(x.k) + '">' + x.ic + ' ' + esc(x.k) + '</button>').join('') + '</div>' +
      '<label class="odoc-fld">ほかの言葉<input type="text" id="odocLabel" maxlength="' + MAXLEN + '" value="' + esc(cur && !kindOf(cur) ? cur : '') + '" placeholder="例：衛生証明書（' + MAXLEN + ' 文字まで）"></label>' +
      '<label class="odoc-fld">書類番号<input type="text" id="odocRef" maxlength="' + REFLEN + '" value="' + esc(d ? d.ref : '') + '" placeholder="例：INV-1234（同じ札でも別の書類を分けるとき）"></label>' +
      '<label class="odoc-fld">メモ<input type="text" id="odocNote" maxlength="' + NOTELEN + '" value="' + esc(d ? d.note : '') + '" placeholder="例：訂正版・お客様確認済み"></label>' +
      '<p class="odoc-pop-tip">📌 札を付けた書類は 7 日で消えずに残り、［📎 書類］で探せます。同じ札・同じ書類番号のものは、届いた順に第 1 版・第 2 版…と並びます。</p>' +
      '<div class="odoc-pop-b">' + (d ? '<button type="button" class="opm-link odoc-rm" data-odoc="remove">札を外す</button>' : '') +
      '<span></span><button type="button" class="opm-btn" data-odoc="close">やめる</button><button type="button" class="opm-btn opm-btn-pri" data-odoc="save">' + (d ? '直す' : '札を付けて残す') + '</button></div>';
    p._ctx = { id, i };
    document.body.appendChild(p);
    place(p, anchor);
    st.pop = p;
    const first = p.querySelector('.odoc-k.is-on') || p.querySelector('.odoc-k');
    if (first && !(window.matchMedia && matchMedia('(pointer: coarse)').matches)) first.focus();
  }
  function place(p, a) {
    const W = window.innerWidth, H = window.innerHeight;
    if (W < 600 || !a || !a.getBoundingClientRect) { p.classList.add('is-sheet'); return; }
    const r = a.getBoundingClientRect(), pw = Math.min(420, W - 16), ph = p.offsetHeight || 420;
    let left = Math.min(Math.max(8, r.left), W - pw - 8), top = r.bottom + 6;
    if (top + ph > H - 8) top = Math.max(8, r.top - ph - 6);
    p.style.left = left + 'px'; p.style.top = top + 'px'; p.style.width = pw + 'px';
  }
  function popLabel(p) {
    const free = String(($('odocLabel') || {}).value || '').trim().slice(0, MAXLEN);
    if (free) return free;
    const on = p.querySelector('.odoc-k.is-on'); return on ? on.getAttribute('data-l') : '';
  }
  async function save(id, i, vals) {
    const c = client(), m = mailOf(id); if (!c || !m) return false;
    const f = ((m.mail || {}).files || [])[i]; if (!f) return false;
    const ml = m.mail || {};
    const row = { chat_id: id, fidx: i, label: vals.label, ref: vals.ref || '', note: vals.note || '', name: String(f.n || '').slice(0, 200), size: +f.s || 0, ftype: String(f.t || '').slice(0, 100),
      path: String(f.p || '').slice(0, 500), sender: String(m.kind === 'sent' ? (ml.from || '') : (ml.name ? ml.name + ' <' + (ml.from || '') + '>' : (ml.from || ''))).slice(0, 300), subject: String(ml.subject || '').slice(0, 300),
      mail_at: ml.date && !isNaN(Date.parse(ml.date)) ? new Date(ml.date).toISOString() : m.created_at, removed_at: null };
    const { data, error } = await c.from('ops_mail_docs').upsert(row, { onConflict: 'chat_id,fidx' }).select(DCOLS);
    if (error) { if (isMissing(error)) { st.missing = true; changed(); } toast('札を付けられませんでした：' + (error.message || error.code), 'error'); return false; }
    const r = (data || [])[0]; if (!r) { toast('札を付けられませんでした（権限がありません）', 'error'); return false; }
    st.by.set(key(id, i), r); st.all = null;
    changed(); countTodo(true);
    return true;
  }
  async function remove(id, i) {
    const c = client(), m = mailOf(id), d = of(id, i); if (!c || !m || !d) return;
    const t = Date.parse(m.created_at || ''), old = !!(m.files_gone || (t && Date.now() - t > FILE_DAYS * 864e5));
    if (old) {
      const msg = 'このファイルは届いてから ' + FILE_DAYS + ' 日を過ぎています。札を外すと、ファイルは消えます（名前だけ残ります）。';
      const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '札を外しますか？', lines: [msg], irreversible: '消えたファイルは元に戻せません。', okLabel: '外して消す', danger: true }) : window.confirm(msg);
      if (!ok) return;
    }
    const q = old ? c.from('ops_mail_docs').update({ removed_at: new Date().toISOString() }).eq('id', d.id).select('id') : c.from('ops_mail_docs').delete().eq('id', d.id).select('id');
    const { data, error } = await q;
    if (error || !(data || []).length) { toast('札を外せませんでした' + (error ? '：' + (error.message || error.code) : '（権限がありません）'), 'error'); return; }
    st.by.delete(key(id, i)); st.all = null;
    if (old) { const f = ((m.mail || {}).files || [])[i]; if (f) f.gone = 1; }
    toast(old ? '札を外しました。ファイルは次の片付けで消えます' : '札を外しました（届いてから ' + FILE_DAYS + ' 日で消えます）', 'info');
    changed();
  }

  // ---- 🚚 移し替えた（1 件・まとめて）：移し先を入れて「移し替えた」にする。移した人・日時はサーバーが決める ----
  const docById = id => { for (const d of st.by.values()) if (d.id === id) return d; return (st.all || []).find(x => x.id === id) || null; };
  function openMove(ids, anchor) {
    if (!canWrite()) { toast('見るだけの権限では変えられません', 'info'); return; }
    ids = (ids || []).filter(Boolean); if (!ids.length) return;
    closePop();
    const ds = ids.map(docById).filter(Boolean);
    const p = document.createElement('div');
    p.id = 'odocPop'; p.className = 'odoc-pop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', '移し替えた');
    const me = typeof window.cloudCurrentEmail === 'function' ? window.cloudCurrentEmail() : '';
    p.innerHTML = '<div class="odoc-pop-h"><b>🚚 移し替えた</b><button type="button" class="odoc-pop-x" data-odoc="close" aria-label="閉じる">✕</button></div>' +
      '<div class="odoc-pop-f">' + (ds.length === 1 ? '📎 ' + esc(ds[0].name) : '📎 ' + ds.length + ' 件の書類（' + esc(ds.slice(0, 3).map(d => d.name).join('、')) + (ds.length > 3 ? ' ほか' : '') + '）') + '</div>' +
      '<label class="odoc-fld">移し先（社内サーバーのフォルダなど）<input type="text" id="odocTo" maxlength="300" value="' + esc(lastTo()) + '" placeholder="例：\\\\fileserver\\輸出\\2026\\R-123"></label>' +
      '<p class="odoc-pop-tip">移した人（' + esc(nameOf(me) || '自分') + '）と日時を記録します。アプリのファイルは ' + MOVED_DAYS + ' 日後に消え、札・移し先・移した人の記録は残ります。</p>' +
      '<div class="odoc-pop-b"><span></span><button type="button" class="opm-btn" data-odoc="close">やめる</button><button type="button" class="opm-btn opm-btn-pri" data-odoc="movesave">移し替えたにする</button></div>';
    p._ctx = { ids: ds.map(d => d.id) };
    document.body.appendChild(p);
    place(p, anchor);
    st.pop = p;
    const inp = $('odocTo'); if (inp && !(window.matchMedia && matchMedia('(pointer: coarse)').matches)) inp.focus();
  }
  function applyRow(r) {
    if (!r) return;
    const k = key(r.chat_id, r.fidx); if (st.by.has(k)) st.by.set(k, Object.assign({}, st.by.get(k), r));
    if (st.all) { const x = st.all.find(a => a.id === r.id); if (x) Object.assign(x, r); }
  }
  async function setMoved(ids, moved, to, quiet) {
    const c = client(); if (!c || !ids.length) return false;
    const vals = moved ? { moved_at: new Date().toISOString(), moved_to: String(to || '').slice(0, 300) } : { moved_at: null, moved_to: '' };
    const { data, error } = await c.from('ops_mail_docs').update(vals).in('id', ids).select(DCOLS);
    if (error || !(data || []).length) { toast('変えられませんでした' + (error ? '：' + (error.message || error.code) : '（権限がありません）'), 'error'); return false; }
    (data || []).forEach(applyRow);
    if (quiet) return true;
    if (moved && to) { try { localStorage.setItem(TO_KEY, String(to).slice(0, 300)); } catch (e) { /* 何もしない */ } }
    changed(); refreshSearch(); countTodo();
    return true;
  }
  function refreshSearch() {
    const b = $('odocSearchB'), ov = $('odocSearch'); if (!b || !ov || ov.hidden || !st.all) return;
    const sc = b.querySelector('[data-odoc-scope]'), q = sc && sc.querySelector('[data-odoc-q]'), on = sc && sc.querySelector('.odoc-fchip.is-on');
    const keep = { q: q ? q.value : '', l: on ? on.getAttribute('data-l') || '' : '', old: !!(sc && (sc.querySelector('[data-odoc="oldv"]') || {}).checked), todo: !!(sc && (sc.querySelector('[data-odoc="todo"]') || {}).checked) };
    b.innerHTML = searchHtml(st.all);
    const n = b.querySelector('[data-odoc-scope]'); if (!n) return;
    const q2 = n.querySelector('[data-odoc-q]'); if (q2) q2.value = keep.q;
    const ch = Array.from(n.querySelectorAll('.odoc-fchip')).find(x => (x.getAttribute('data-l') || '') === keep.l); if (ch) n.querySelectorAll('.odoc-fchip').forEach(x => x.classList.toggle('is-on', x === ch));
    const o = n.querySelector('[data-odoc="oldv"]'); if (o) o.checked = keep.old;
    const t = n.querySelector('[data-odoc="todo"]'); if (t) t.checked = keep.todo;
    applyOld(n);
  }
  // ヘッダーの［📎 書類］に「まだ移し替えていない」件数（5 分に 1 回）
  let todoN = 0, todoAt = 0;
  async function countTodo(force) {
    if (!client() || st.missing) return;
    if (!force && st.all && Date.now() - st.allAt < 60000) { todoN = st.all.filter(r => !r.moved_at).length; paintBtn(); return; }
    if (!force && Date.now() - todoAt < 300000) return;
    todoAt = Date.now();
    try {
      const { count, error } = await client().from('ops_mail_docs').select('id', { count: 'exact', head: true }).is('removed_at', null).is('moved_at', null);
      if (error) { if (isMissing(error)) st.missing = true; return; }
      todoN = count || 0; paintBtn();
    } catch (e) { /* 何もしない */ }
  }

  // ---- 💾 社内サーバーへ保存（2026-12・ユーザーの依頼「社内稟議を通してから。条件がそろえば設定できる状態に」）----
  //   チームの設定 app_settings 'doc_move'＝{on, name, path, sub}（書けるのは管理者だけ・既定はオフ＝今までどおり手で移す）。
  //   オンにすると、PC の Chrome・Edge（File System Access API がある・指の端末でない）に［💾 社内サーバーへ保存］が出る。
  //   押すと、最初の 1 回だけ社内サーバーの共有フォルダ（エクスプローラーで開ける \\サーバー\… や Z: など）を選ぶ（この端末のブラウザが覚える）→
  //   案件ごとのフォルダ（sub='case'）にファイルを書き込み → 「移し替えた」（移し先＝設定の path＋案件のフォルダ＋ファイル名・移した人はサーバーが決める）。
  //   アプリのサーバーから社内へ入り口を開けることはしない（ファイルは押した人のパソコンのブラウザが書き込む）。
  const isAdmin = () => window._myRole === 'admin';
  const CFG = { v: null, at: 0 };
  const srvCfg = () => CFG.v || {};
  const fsOk = () => typeof window.showDirectoryPicker === 'function' && !(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  const srvOn = () => !!srvCfg().on && fsOk();
  const srvName = () => String(srvCfg().name || '社内サーバー').slice(0, 20);
  async function loadCfg(force) {
    const c = client(); if (!c || (!force && Date.now() - CFG.at < 300000)) return;
    CFG.at = Date.now();
    try {
      const { data, error } = await c.from('app_settings').select('value').eq('key', 'doc_move').limit(1);
      if (error) return;
      const v = (data && data[0] && data[0].value) || {};
      const nv = { on: !!v.on, name: String(v.name || '').slice(0, 20), path: String(v.path || '').slice(0, 200), sub: v.sub === 'none' ? 'none' : 'case' };
      const ch = JSON.stringify(nv) !== JSON.stringify(CFG.v);
      CFG.v = nv; if (ch) changed();
    } catch (e) { /* 何もしない */ }
  }
  function openCfg(anchor) {
    if (!isAdmin()) { toast('移し先の設定は管理者だけが変えられます', 'info'); return; }
    closePop();
    const v = srvCfg();
    const p = document.createElement('div');
    p.id = 'odocPop'; p.className = 'odoc-pop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', '移し先の設定');
    p.innerHTML = '<div class="odoc-pop-h"><b>⚙ 移し先の設定（チーム・管理者）</b><button type="button" class="odoc-pop-x" data-odoc="close" aria-label="閉じる">✕</button></div>' +
      '<label class="odoc-chk"><input type="checkbox" id="odocCfgOn"' + (v.on ? ' checked' : '') + '> ［💾 社内サーバーへ保存］のボタンを使う</label>' +
      '<p class="odoc-pop-tip">会社の許可（稟議）が出てからオンにしてください。オフの間は、ダウンロードして手で移し、［✓ 移し替えた］を押す今までの形です。<br>' +
      'ボタンが出るのは パソコンの Chrome・Edge だけです（スマホ・Safari・Firefox は今までの形）。最初の 1 回だけ、エクスプローラーで開ける共有フォルダ（例：\\\\fs01\\共有\\輸出 や Z:）を選びます。アプリのサーバーから社内へ入ることはなく、押した人のパソコンが書き込みます。</p>' +
      '<label class="odoc-fld">呼び名（ボタンの文字）<input type="text" id="odocCfgName" maxlength="20" value="' + esc(v.name || '') + '" placeholder="社内サーバー"></label>' +
      '<label class="odoc-fld">フォルダの場所（記録に残す文字）<input type="text" id="odocCfgPath" maxlength="200" value="' + esc(v.path || '') + '" placeholder="例：\\\\fs01\\共有\\輸出"></label>' +
      '<label class="odoc-fld">中の分け方<select id="odocCfgSub"><option value="case"' + (v.sub !== 'none' ? ' selected' : '') + '>案件ごとのフォルダを作る</option><option value="none"' + (v.sub === 'none' ? ' selected' : '') + '>選んだフォルダにそのまま入れる</option></select></label>' +
      (fsOk() ? '' : '<p class="odoc-pop-tip is-warn">この端末のブラウザでは、ボタンでの保存は使えません（パソコンの Chrome・Edge で使えます）。</p>') +
      '<div class="odoc-pop-b"><span></span><button type="button" class="opm-btn" data-odoc="close">やめる</button><button type="button" class="opm-btn opm-btn-pri" data-odoc="cfgsave">保存</button></div>';
    document.body.appendChild(p); place(p, anchor); st.pop = p;
  }
  async function saveCfg() {
    const c = client(); if (!c) return false;
    const v = { on: !!($('odocCfgOn') || {}).checked, name: String(($('odocCfgName') || {}).value || '').trim().slice(0, 20), path: String(($('odocCfgPath') || {}).value || '').trim().slice(0, 200), sub: (($('odocCfgSub') || {}).value === 'none') ? 'none' : 'case' };
    const { data, error } = await c.from('app_settings').upsert({ key: 'doc_move', value: v }, { onConflict: 'key' }).select('key');
    if (error || (Array.isArray(data) && !data.length)) { toast('保存できませんでした' + (error ? '：' + (error.message || error.code) : '（管理者だけが変えられます）'), 'error'); return false; }
    CFG.v = v; CFG.at = Date.now(); changed(); refreshSearch();
    toast(v.on ? '［💾 ' + (v.name || '社内サーバー') + 'へ保存］を使い始めました' : '移し先の設定を保存しました（ボタンは使いません）', 'success');
    return true;
  }
  // 選んだフォルダはこの端末のブラウザ（IndexedDB）に覚える
  const IDB = 'opsDocsDir', IST = 'h';
  function idb() { return new Promise((res, rej) => { const r = indexedDB.open(IDB, 1); r.onupgradeneeded = () => r.result.createObjectStore(IST); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  let memDir = null;   // 開いている間は覚えておく（IndexedDB に入れられない古いブラウザでも続けて使えるように）
  async function dirGet() { if (memDir) return memDir; try { const d = await idb(); return await new Promise(res => { const g = d.transaction(IST).objectStore(IST).get('dir'); g.onsuccess = () => res(g.result || null); g.onerror = () => res(null); }); } catch (e) { return null; } }
  async function dirPut(h) { memDir = h; try { const d = await idb(); await new Promise(res => { const t = d.transaction(IST, 'readwrite'); t.objectStore(IST).put(h, 'dir'); t.oncomplete = res; t.onerror = res; }); } catch (e) { /* 何もしない */ } }
  const safeSeg = n => String(n || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '').trim().slice(0, 80) || '書類';
  async function freeName(dir, name) {
    const m = /^(.*?)(\.[^.]*)?$/.exec(name), base = m[1] || name, ext = m[2] || '';
    for (let k = 1; k < 100; k++) {
      const n = k === 1 ? name : base + ' (' + k + ')' + ext;
      try { await dir.getFileHandle(n); } catch (e) { return n; }   // 無ければ使える
    }
    return base + ' (' + Date.now() + ')' + ext;
  }
  async function srvSave(ids) {
    // 押した流れの中で、まずフォルダの許可（ブラウザが押した直後しか聞けないため、待つ前に）
    let dir = await dirGet();
    try {
      if (dir && (await dir.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') dir = null;
    } catch (e) { dir = null; }
    if (!dir) memDir = null;
    if (!dir) {
      try { dir = await window.showDirectoryPicker({ id: 'odoc', mode: 'readwrite' }); } catch (e) { if (e && e.name === 'AbortError') return; toast('フォルダを開けませんでした：' + (e && e.message || e), 'error'); return; }
      await dirPut(dir);
    }
    const c = client(); if (!c) return;
    const ds = ids.map(docById).filter(d => d && !d.moved_at);
    const done = [], fail = [];
    for (const d of ds) {
      try {
        const m = mailOf(d.chat_id), target = (m && m.target) || d.target || st.caseTarget || '';
        const path = (m && ((m.mail || {}).files || [])[d.fidx] || {}).p || d.path;
        if (!path) throw new Error('no path');
        const { data: blob, error } = await c.storage.from(BUCKET).download(path);
        if (error || !blob) throw error || new Error('download');
        let to = dir, sub = '';
        if (srvCfg().sub !== 'none') { sub = safeSeg(titleOf(target) || target); to = await dir.getDirectoryHandle(sub, { create: true }); }
        const nm = await freeName(to, safeSeg(d.name || 'file'));
        const fh = await to.getFileHandle(nm, { create: true }), w = await fh.createWritable();
        await w.write(blob); await w.close();
        const base = srvCfg().path || dir.name;
        done.push({ id: d.id, to: [base, sub, nm].filter(Boolean).join('\\') });
      } catch (e) { fail.push(d.name); }
    }
    for (const x of done) await setMoved([x.id], true, x.to, true);
    if (done.length) { changed(); refreshSearch(); countTodo(true); toast(done.length + ' 件を' + srvName() + 'へ保存し、「移し替えた」にしました', 'success'); }
    if (fail.length) toast('保存できなかった書類：' + fail.join('、') + '（［✓ 移し替えた］で手で記録できます）', 'error');
  }

  // ---- 全部の案件をまたいで探す窓（ヘッダーの［📎 書類］・チャットの［🔎 ほかの案件もさがす］） ----
  const titleOf = t => (typeof window.opsTargetTitle === 'function' ? (window.opsTargetTitle(t) || '') : '');
  async function loadAll(force) {
    if (st.all && !force && Date.now() - st.allAt < 60000) return st.all;
    const c = client(); if (!c) return [];
    try {
      const { data, error } = await c.from('ops_mail_docs').select(DCOLS + ',ftype,sender,subject,ops_chat(target)').is('removed_at', null).order('mail_at', { ascending: false }).limit(2000);
      if (error) { if (isMissing(error)) st.missing = true; st.all = []; st.allErr = error.message || error.code; return st.all; }
      st.allErr = ''; st.all = (data || []).map(r => Object.assign({}, r, { target: (r.ops_chat && r.ops_chat.target) || '' })).sort((a, b) => String(b.mail_at || b.created_at).localeCompare(String(a.mail_at || a.created_at))); st.allAt = Date.now();
    } catch (e) { st.all = []; }
    return st.all;
  }
  function searchHtml(all) {
    if (st.missing) return '<p class="omc-empty">書類の札の表がまだありません（管理者が docs/sql/ops-mail.sql の ⑰ を実行すると使えます）。</p>';
    if (st.allErr) return '<p class="omc-empty is-err">読み込めませんでした：' + esc(st.allErr) + '</p>';
    if (!all.length) return '<p class="omc-empty">まだ札を付けた書類はありません。案件チャットのメールの添付で［🏷］を押すと、ここから探せます。</p>';
    // 版は案件ごとに数える
    const byT = new Map(); all.forEach(r => { if (!byT.has(r.target)) byT.set(r.target, []); byT.get(r.target).push(r); });
    const ver = new Map(); byT.forEach(list => versions(list).ver.forEach((v, id) => ver.set(id, v)));
    const labels = Array.from(new Set(all.map(r => r.label))).sort((a, b) => KINDS.findIndex(x => x.k === a) - KINDS.findIndex(x => x.k === b));
    return '<div class="odoc-tab" data-odoc-scope="all"><div class="odoc-top"><input type="search" class="odoc-q" data-odoc-q placeholder="🔍 案件名・ファイル名・札・書類番号・差出人" aria-label="書類をさがす"></div>' +
      '<div class="odoc-chips" role="group" aria-label="札で絞り込む"><button type="button" class="odoc-fchip is-on" data-odoc="filter" data-l="">すべて <b>' + all.length + '</b></button>' +
      labels.map(l => '<button type="button" class="odoc-fchip" data-odoc="filter" data-l="' + esc(l) + '">' + icOf(l) + ' ' + esc(l) + ' <b>' + all.filter(r => r.label === l).length + '</b></button>').join('') + '</div>' +
      (isAdmin() ? '<button type="button" class="opm-link odoc-cfg-link" data-odoc="srvcfg">⚙ 移し先の設定</button>' : '') + '<label class="odoc-old"><input type="checkbox" data-odoc="oldv"> 古い版も出す</label><label class="odoc-old odoc-todo-only"><input type="checkbox" data-odoc="todo"> まだ移し替えていないものだけ <b>' + all.filter(r => !r.moved_at).length + '</b></label>' +
      '<ul class="odoc-fl odoc-all">' + all.map(r => {
        const v = ver.get(r.id) || { v: 1, n: 1, latest: true }, tt = titleOf(r.target);
        const s = (r.label + ' ' + r.ref + ' ' + r.name + ' ' + r.note + ' ' + r.sender + ' ' + r.subject + ' ' + tt + ' ' + r.target).toLowerCase();
        return '<li class="odoc-free' + (v.latest ? ' is-latest' : ' is-oldv') + (r.moved_at ? ' is-moved' : ' is-todo') + '" data-l="' + esc(r.label) + '" data-s="' + esc(s) + '"><div class="odoc-vb">' +
          '<span class="odoc-chip is-kept is-static">' + icOf(r.label) + ' ' + esc(r.label) + (r.ref ? ' ' + esc(r.ref) : '') + (v.n > 1 ? ' <b>第' + v.v + '版' + (v.latest ? '・最新' : '') + '</b>' : '') + '</span> ' +
          (r.purged_at ? '<span class="odoc-gone">📎 ' + esc(r.name) + '</span>' : '<button type="button" class="omc-f" data-odoc="dl" data-id="' + esc(r.id) + '">📎 ' + esc(r.name) + '</button>') + ' <small>' + fmtSize(+r.size || 0) + '</small>' +
          (r.note ? '<div class="odoc-note">' + esc(r.note) + '</div>' : '') +
          '<div class="odoc-meta">📂 ' + esc(tt || r.target) + ' ・ ' + esc(dYmd(r.mail_at || r.created_at)) + (r.sender ? ' ・ ' + esc(r.sender) : '') + '</div>' +
          '<div class="odoc-mvl">' + moveHtml(r) + '</div></div>' +
          '<div class="odoc-va">' + (r.target ? '<button type="button" class="opm-link" data-odoc="chat" data-t="' + esc(r.target) + '">チャットで見る ›</button>' : '') + '</div></li>';
      }).join('') + '</ul><p class="odoc-none" hidden>この条件の書類はありません</p></div>';
  }
  async function openSearch() {
    closePop();
    let ov = $('odocSearch');
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'odocSearch'; ov.className = 'odoc-ov';
      ov.innerHTML = '<div class="odoc-box" role="dialog" aria-modal="true" aria-labelledby="odocSearchT"><div class="odoc-box-h"><b id="odocSearchT">📎 書類をさがす</b><small>札を付けた書類（全部の案件）</small>' +
        '<button type="button" class="odoc-pop-x" data-odoc="sclose" aria-label="閉じる">✕</button></div><div class="odoc-box-b" id="odocSearchB"><p class="omc-empty">読み込み中…</p></div></div>';
      ov.addEventListener('click', e => { if (e.target === ov) closeSearch(); });
      document.body.appendChild(ov);
    }
    ov.hidden = false;
    const [all] = await Promise.all([loadAll(true), loadCfg(true)]);
    const b = $('odocSearchB'); if (!b) return;
    b.innerHTML = searchHtml(all);
    applyOld(b.querySelector('[data-odoc-scope]'));
    const q = b.querySelector('[data-odoc-q]'); if (q && !(window.matchMedia && matchMedia('(pointer: coarse)').matches)) q.focus();
  }
  function closeSearch() { const ov = $('odocSearch'); if (ov) ov.hidden = true; }
  // 全部の窓：ふだんは最新の版だけ（［古い版も出す］で全部）
  function applyOld(scope) {
    if (!scope) return;
    applyFilter(scope);
    const show = !!(scope.querySelector('[data-odoc="oldv"]') || {}).checked;
    if (!show) scope.querySelectorAll('li.is-oldv').forEach(li => { li.hidden = true; });
    const none = scope.querySelector('.odoc-none'); if (none) none.hidden = !!scope.querySelector('li[data-s]:not([hidden])');
  }
  async function download(id) {
    const r = (st.all || []).find(x => x.id === id), c = client(); if (!r || !c || !r.path) return;
    const view = /\.(pdf|png|jpe?g|gif|webp|bmp|svg|txt)$/i.test(r.name || '');
    const w = view ? window.open('', '_blank') : null;
    try {
      const { data, error } = await c.storage.from(BUCKET).createSignedUrl(r.path, 300, view ? undefined : { download: String(r.name || 'file') });
      if (error || !data) throw error || new Error('no url');
      if (view) { if (w) w.location.href = data.signedUrl; else window.open(data.signedUrl, '_blank', 'noopener'); }
      else { const a = document.createElement('a'); a.href = data.signedUrl; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); toast('ダウンロードしました：' + r.name, 'info'); }
    } catch (e) { if (w) w.close(); toast('ファイルを開けませんでした', 'error'); }
  }

  // ---- ヘッダーの［📎 書類］（ログインしているときだけ・狭い画面は ✉ の並びに入れない＝チャットの［📎 書類］から） ----
  function ensureBtn() {
    let b = $('hdrDocsBtn'); if (b) return b;
    const auth = $('cloudHeaderAuth'); if (!auth || !auth.parentNode) return null;
    b = document.createElement('button');
    b.type = 'button'; b.id = 'hdrDocsBtn'; b.className = 'hdr-roadmap hdr-docs'; b.hidden = true;
    b.innerHTML = '📎<span class="hdr-w"> 書類</span>'; b.title = '札を付けた書類を、全部の案件からさがす'; b.setAttribute('aria-label', '書類をさがす');
    b.addEventListener('click', e => { e.preventDefault(); openSearch(); });
    const nm = $('hdrNewMailBtn');
    auth.parentNode.insertBefore(b, nm && nm.parentNode === auth.parentNode ? nm : auth);
    return b;
  }
  function paintBtn() {
    const b = ensureBtn(); if (!b) return;
    const ok = !!client() && typeof window.cloudCurrentEmail === 'function' && !!window.cloudCurrentEmail() && !st.missing;
    b.hidden = !ok;
    const h = '📎<span class="hdr-w"> 書類</span>' + (todoN ? ' <b class="hdr-docs-n">' + todoN + '</b>' : '');
    if (b.innerHTML !== h) b.innerHTML = h;
    b.title = todoN ? '札を付けた書類を、全部の案件からさがす（まだ移し替えていない書類 ' + todoN + ' 件）' : '札を付けた書類を、全部の案件からさがす';
    b.classList.toggle('has-todo', !!todoN);
  }
  setInterval(() => { paintBtn(); if (!document.hidden) { countTodo(); loadCfg(); } }, 5000);
  setTimeout(paintBtn, 500);

  // ---- 押したとき ----
  document.addEventListener('click', async e => {
    const b = e.target.closest && e.target.closest('[data-odoc]');
    if (!b) { if (st.pop && !(e.target.closest && e.target.closest('#odocPop'))) closePop(); return; }
    const a = b.getAttribute('data-odoc');
    if (a === 'edit') { e.preventDefault(); e.stopPropagation(); edit(b.dataset.id, +b.dataset.i, b); }
    else if (a === 'quick') {
      e.preventDefault(); e.stopPropagation(); b.disabled = true;
      if (await save(b.dataset.id, +b.dataset.i, { label: b.dataset.l })) toast('「' + b.dataset.l + '」の札を付けて残しました（7 日で消えません）', 'success'); else b.disabled = false;
    }
    else if (a === 'kind') { const p = b.closest('#odocPop'); if (!p) return; p.querySelectorAll('.odoc-k').forEach(x => { const on = x === b; x.classList.toggle('is-on', on); x.setAttribute('aria-checked', String(on)); }); const fl = $('odocLabel'); if (fl) fl.value = ''; }
    else if (a === 'close') closePop();
    else if (a === 'save') {
      const p = b.closest('#odocPop'); if (!p || !p._ctx) return;
      const label = popLabel(p); if (!label) { toast('書類の種類を選ぶか、言葉を入れてください', 'info'); return; }
      b.disabled = true;
      const ok = await save(p._ctx.id, p._ctx.i, { label, ref: String(($('odocRef') || {}).value || '').trim().slice(0, REFLEN), note: String(($('odocNote') || {}).value || '').trim().slice(0, NOTELEN) });
      if (ok) { closePop(); toast('「' + label + '」の札を付けました（7 日で消えずに残ります）', 'success'); } else b.disabled = false;
    }
    else if (a === 'remove') { const p = b.closest('#odocPop'); if (!p || !p._ctx) return; const x = p._ctx; closePop(); await remove(x.id, x.i); }
    else if (a === 'filter') {
      const sc = b.closest('[data-odoc-scope]'); if (!sc) return;
      sc.querySelectorAll('.odoc-fchip').forEach(x => x.classList.toggle('is-on', x === b));
      sc.getAttribute('data-odoc-scope') === 'all' ? applyOld(sc) : applyFilter(sc);
    }
    else if (a === 'oldv') applyOld(b.closest('[data-odoc-scope]'));
    else if (a === 'todo') { const sc = b.closest('[data-odoc-scope]'); sc && sc.getAttribute('data-odoc-scope') === 'all' ? applyOld(sc) : applyFilter(sc); }
    else if (a === 'move') { e.preventDefault(); e.stopPropagation(); openMove(String(b.dataset.ids || '').split(','), b); }
    else if (a === 'movesave') {
      const p = b.closest('#odocPop'); if (!p || !p._ctx) return;
      b.disabled = true;
      const to = String(($('odocTo') || {}).value || '').trim();
      if (await setMoved(p._ctx.ids, true, to)) { closePop(); toast(p._ctx.ids.length + ' 件を「移し替えた」にしました（' + MOVED_DAYS + ' 日後にアプリのファイルを消します）', 'success'); } else b.disabled = false;
    }
    else if (a === 'srvsave') { e.preventDefault(); e.stopPropagation(); if (b.disabled) return; b.disabled = true; try { await srvSave(String(b.dataset.ids || '').split(',').filter(Boolean)); } finally { b.disabled = false; } }
    else if (a === 'srvcfg') { e.preventDefault(); e.stopPropagation(); await loadCfg(true); openCfg(b); }
    else if (a === 'cfgsave') { b.disabled = true; if (await saveCfg()) closePop(); else b.disabled = false; }
    else if (a === 'unmove') { b.disabled = true; if (await setMoved([b.dataset.id], false)) toast('「まだ移し替えていない」に戻しました', 'info'); else b.disabled = false; }
    else if (a === 'search') openSearch();
    else if (a === 'sclose') closeSearch();
    else if (a === 'dl') download(b.dataset.id);
    else if (a === 'chat') { const t = b.dataset.t; closeSearch(); if (typeof window.opsMailOpen === 'function') window.opsMailOpen(t, titleOf(t), { tab: 'docs' }); }
  }, true);
  document.addEventListener('input', e => {
    const q = e.target && e.target.closest && e.target.closest('[data-odoc-q]'); if (!q) return;
    const sc = q.closest('[data-odoc-scope]'); sc && sc.getAttribute('data-odoc-scope') === 'all' ? applyOld(sc) : applyFilter(sc);
  });
  // Esc は小窓・探す窓だけを閉じる（チャットの画面の Esc＝window の捕捉の段より先に受ける。このファイルは ops-mail.js より先に読む）
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || document.querySelector('.confirm-overlay')) return;
    if (st.pop) { e.stopImmediatePropagation(); e.preventDefault(); closePop(); return; }
    const ov = $('odocSearch'); if (ov && !ov.hidden) { e.stopImmediatePropagation(); e.preventDefault(); closeSearch(); }
  }, true);
  window.addEventListener('resize', () => { if (st.pop) closePop(); });

  window.OpsDocs = {
    loadCfg, get cfg() { return srvCfg(); }, srvOn,
    KINDS, suggest, load, of, kept, gone, goneNote, rowHtml, openMove, countTodo, MOVED_DAYS, tabHtml, count, openSearch, closeSearch, edit, setSource, versions, applyFilter,
    get missing() { return st.missing; },
    _reset() { st.by.clear(); st.loaded.clear(); st.all = null; st.missing = false; },
  };
})();
