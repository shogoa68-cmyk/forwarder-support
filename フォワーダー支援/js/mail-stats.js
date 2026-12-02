/* ============================================================
 * 📨 メールの統計（「📂 その他 → 📨 メールの統計」・#tab-mailstats／#msRoot・window.initMailStatsTab）
 *   第 1 段階＝CSV の取り込み：Outlook（Excel Power Query）で書き出したグループメールの CSV を
 *   この画面で読み、要点だけを見る／チームの保存先（表 mail_log＝docs/sql/mail-stats.sql）へ送る。
 *   ・読み取り・集計は js/mail-stats-core.js（window.MailStatsCore）。
 *   ・本文・件名・メールアドレスは送らない。件名からは番号（B/L・ブッキング・コンテナ・基幹 REF#）だけを取り出す。
 *     メールの ID・スレッドの ID はこの画面でハッシュにしてから送る。
 *   ・保存しなくても「このファイルだけで分析」できる（SQL 未実行・未ログインでも使える）。
 *   ・相手先の名前：マスター（お客様・サブコン）の詳細「メールのドメイン」（mailDomains）から引く。
 *   ・案件とのつながり：件名の番号を、見積の案件の基幹 REF#（往路・復路）・見積もり番号・手がかり（B/L・ブッキング・コンテナ）と照らす。
 * ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const C = () => window.MailStatsCore;
  const client = () => typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null;
  const user = () => typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null;
  const missing = e => /relation|does not exist|schema cache|not find|PGRST20[25]|42P01|42883/i.test(String((e && (e.message || e.code)) || ''));
  const toast = (m, k) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, k || 'info'); };
  const fmt = n => Number(n || 0).toLocaleString('ja-JP');
  const OWN_KEY = 'mailStatsOwn_v1', BOX_KEY = 'mailStatsBox_v1';
  const CACHE_MS = 5 * 60 * 1000, PAGE = 1000, MAX_ROWS = 30000;
  const WD = ['日', '月', '火', '水', '木', '金', '土'];

  const ST = {
    state: '', rows: [], loadedAt: 0, loading: null, boxes: [],
    src: 'saved',            // saved＝チームに保存した記録／file＝読み込んだファイルだけ
    box: '', days: 60,       // 保存済みの絞り込み
    file: null,              // { name, header, rows, map, recs, skipped }
    mailbox: (() => { try { return localStorage.getItem(BOX_KEY) || ''; } catch (e) { return ''; } })(),
    own: (() => { try { return localStorage.getItem(OWN_KEY) || ''; } catch (e) { return ''; } })(),
    saving: false, progress: '', msg: '', msgErr: false,
  };
  const canWrite = () => !!user() && ST.state !== 'missing' && window._myRole !== 'viewer';
  const saveWhy = () => !user() ? 'ログインすると保存できます' : ST.state === 'missing' ? 'サーバー側の準備（SQL）がまだのため保存できません' : window._myRole === 'viewer' ? '閲覧のみの権限のため保存できません' : !ST.mailbox.trim() ? '取り込み先の名前を入れてください' : '';
  const owns = () => ST.own.split(/[\s,、;；]+/).map(x => x.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);

  // ---------- 保存済みの記録を読む（必要な列だけ・ページ送り） ----------
  async function load(force) {
    if (!force && ST.loadedAt && Date.now() - ST.loadedAt < CACHE_MS && !(ST.state === 'login' && user())) return;
    if (ST.loading) return ST.loading;
    ST.loading = (async () => {
      const c = client();
      if (!c || !user()) { ST.state = 'login'; ST.rows = []; return; }
      try {
        const since = new Date(Date.now() - 400 * 86400000).toISOString();
        let all = [];
        for (let from = 0; from < MAX_ROWS; from += PAGE) {
          const r = await c.from('mail_log').select('conv_hash,mailbox,received_at,direction,sender_domain,cc_count,keys,categories').gte('received_at', since).order('received_at').range(from, from + PAGE - 1);
          if (r.error) { ST.state = missing(r.error) ? 'missing' : 'error'; ST.rows = []; return; }
          all = all.concat(r.data || []);
          if (!r.data || r.data.length < PAGE) break;
        }
        ST.rows = all; ST.state = 'ok'; ST.loadedAt = Date.now();
        ST.boxes = [...new Set(all.map(x => x.mailbox))].sort();
        if (ST.box && !ST.boxes.includes(ST.box)) ST.box = '';
      } catch (e) { ST.state = 'error'; ST.rows = []; }
    })().finally(() => { ST.loading = null; });
    return ST.loading;
  }

  // ---------- 相手先の名前（マスターの「メールのドメイン」） ----------
  function domainIndex() {
    const idx = [];
    ['customer', 'sv'].forEach(field => {
      const all = typeof window.mdGetAll === 'function' ? (window.mdGetAll(field) || []) : [];
      all.forEach(m => {
        const v = m && m.details && m.details.mailDomains; if (!v) return;
        String(v).split(/[\s,、;；]+/).map(x => x.trim().toLowerCase().replace(/^@/, '').replace(/^.*@/, '')).filter(x => /\./.test(x))
          .forEach(d => idx.push({ d, name: m.value, field }));
      });
    });
    return idx.sort((a, b) => b.d.length - a.d.length);
  }
  function labeler() {
    const idx = domainIndex(), memo = {};
    return dom => {
      if (!dom) return '';
      if (dom === 'internal') return '社内';
      if (dom in memo) return memo[dom];
      const hit = idx.find(x => dom === x.d || dom.endsWith('.' + x.d));
      return (memo[dom] = hit ? (hit.field === 'sv' ? '🤝 ' : '🏢 ') + hit.name : '');
    };
  }

  // ---------- 案件とのつながり（件名の番号 → 見積の案件） ----------
  function caseIndex() {
    const rows = typeof window.cloudGetAllRows === 'function' ? (window.cloudGetAllRows() || []) : [];
    const map = {}; let n = 0;
    const put = (k, r) => { k = String(k || '').normalize('NFKC').toUpperCase().replace(/\s+/g, ''); if (k.length < 4 || map[k]) return; map[k] = r; };
    rows.forEach(r => {
      const f = (r && r.data && r.data.fields) || {}; if (!r || !r.id) return; n++;
      const name = (f['qf-case-name'] || '').trim() || r.name || f['qf-ref'] || '（名前なし）';
      const info = { id: r.id, name: (f['qf-ref'] ? f['qf-ref'] + ' / ' : '') + name };
      ['qf-core-ref', 'qf-core-ref2', 'qf-ref'].forEach(k => put(f[k], info));
      try { const ks = JSON.parse(f['qf-cp-keys'] || 'null') || {}; Object.values(ks).forEach(v => { if (!v) return; put(v.bl, info); put(v.bk, info); String(v.ctn || '').split(/[\s,、]+/).forEach(x => put(x, info)); }); } catch (e) {}
    });
    return { n, of: k => map[String(k || '').toUpperCase()] || null };
  }

  // ---------- 画面 ----------
  function render() {
    const root = $('msRoot'); if (!root) return;
    if (!C()) { root.innerHTML = '<p>読み込み中…</p>'; return; }
    root.innerHTML = headHtml() + importHtml() + analysisHtml();
  }
  function headHtml() {
    return '<div class="ms-head"><h2>📨 メールの統計</h2>' +
      '<details class="ms-help"><summary aria-label="説明">?</summary><div>' +
      '<p>グループメールに、いつ・どこから・どれくらいメールが来ているか、返信までにどれくらいかかっているかを数えます。</p>' +
      '<p><b>CSV の作り方（Excel）</b>：［データ］→［データの取得］→［オンライン サービスから］→［Microsoft Exchange Online］で、グループメールに接続 → 「Mail」を選んで、受信日時・差出人・宛先・CC・件名・分類項目・フォルダ・ID の列を残し、CSV で保存します。受信トレイと送信済みの両方を入れると、返信までの時間が出せます。</p>' +
      '<p><b>保存しないもの</b>：本文・件名そのもの・メールアドレス・人の名前。件名からは番号（B/L・ブッキング・コンテナ・基幹 REF#）だけを取り出します。読み込みはこのブラウザの中で行い、送るのは「要点」だけです。</p>' +
      '</div></details>' +
      '<p class="ms-sub">グループメールの件数・時間帯・相手先・返信までの時間を数えます。本文・件名・メールアドレスは保存しません。</p></div>';
  }
  function msgHtml() { return ST.msg ? '<p class="ms-note' + (ST.msgErr ? ' is-err' : ' is-ok') + '" role="status">' + esc(ST.msg) + '</p>' : ''; }

  function importHtml() {
    const F = ST.file, core = C();
    let h = '<section class="ms-card ms-import" aria-labelledby="msImpH"><h3 id="msImpH">① CSV を取り込む</h3>' +
      '<div class="ms-form">' +
      '<label>取り込み先（グループメールの名前）<input id="msBox" type="text" maxlength="60" list="msBoxList" placeholder="例）営業部" value="' + esc(ST.mailbox) + '"></label>' +
      '<datalist id="msBoxList">' + ST.boxes.map(b => '<option value="' + esc(b) + '">').join('') + '</datalist>' +
      '<label>自社のメールのドメイン（送信を見分ける）<input id="msOwn" type="text" placeholder="例）example.co.jp, example-logi.com" value="' + esc(ST.own) + '"></label>' +
      '</div>' +
      '<div class="ms-drop" id="msDrop" tabindex="0" role="button" aria-label="CSV ファイルを選ぶ">' +
      '<b>CSV（または JSON）をここに落とす</b><span>か、押してファイルを選ぶ</span><input id="msFile" type="file" accept=".csv,.txt,.tsv,.json,text/csv" hidden></div>';
    if (F) {
      h += '<div class="ms-file"><b>📄 ' + esc(F.name) + '</b>　' + fmt(F.rows.length) + ' 行' +
        '<button type="button" class="ms-link" data-ms="clearfile">ファイルを外す</button></div>';
      h += '<details class="ms-map"' + (F.needMap ? ' open' : '') + '><summary>列の対応（自動で推測しました・違っていたら直す）</summary><div class="ms-map-grid">' +
        core.FIELDS.map(f => '<label><span>' + esc(f.label) + (f.need ? ' <i>必須</i>' : '') + '</span><select data-ms-map="' + f.k + '"><option value="-1">（使わない）</option>' +
          F.header.map((x, i) => '<option value="' + i + '"' + (F.map[f.k] === i ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></label>').join('') +
        '</div></details>';
      const ok = F.recs.length, sk = F.skipped.length;
      h += '<p class="ms-readres">読み取れたメール <b>' + fmt(ok) + '</b> 通（受信 ' + fmt(F.recs.filter(r => r.d === 'in').length) + '・送信 ' + fmt(F.recs.filter(r => r.d === 'out').length) + '）' +
        (sk ? '　<span class="ms-warn">読めなかった行 ' + fmt(sk) + '（' + esc(F.skipped.slice(0, 3).map(x => x.line + ' 行目：' + x.why).join('／')) + (sk > 3 ? ' ほか' : '') + '）</span>' : '') + '</p>';
      if (ok) {
        h += '<div class="ms-prev-wrap"><p class="ms-prev-h">送る内容（先頭 5 通）：<b>件名・本文・メールアドレスは送りません</b></p><table class="ms-tbl ms-prev"><thead><tr><th>日時</th><th>受信／送信</th><th>相手のドメイン</th><th>CC</th><th>番号</th><th>分類</th></tr></thead><tbody>' +
          F.recs.slice(0, 5).map(r => '<tr><td>' + esc(when(r.at.getTime())) + '</td><td>' + (r.d === 'in' ? '受信' : '送信') + '</td><td>' + esc(r.s === 'internal' ? '社内' : (r.s || '—')) + '</td><td>' + r.n + '</td><td>' + esc(r.k.join(', ') || '—') + '</td><td>' + esc(r.g.join(', ') || '—') + '</td></tr>').join('') +
          '</tbody></table></div>';
        if (!F.recs.some(r => r.d === 'out')) h += '<p class="ms-note">送信のメールが入っていません。送信済みのフォルダも書き出すか、「自社のメールのドメイン」を入れると、返信までの時間を数えられます。</p>';
        const why = saveWhy();
        h += '<div class="ms-acts"><button type="button" class="ms-btn" data-ms="viewfile">📊 このファイルで分析する（保存しない）</button>' +
          '<button type="button" class="ms-btn is-pri" data-ms="save"' + (why || ST.saving ? ' disabled' : '') + '>' + (ST.saving ? '保存しています… ' + esc(ST.progress) : '☁️ チームに保存する（' + fmt(ok) + ' 通）') + '</button>' +
          '<span class="ms-why" id="msWhy">' + esc(why) + '</span>' + '</div>';
      }
    }
    return h + msgHtml() + '</section>';
  }

  const when = t => { const x = new Date(t + 9 * 3600000); return (x.getUTCMonth() + 1) + '/' + x.getUTCDate() + ' ' + String(x.getUTCHours()).padStart(2, '0') + ':' + String(x.getUTCMinutes()).padStart(2, '0'); };
  const dur = min => min == null ? '—' : min < 60 ? Math.round(min) + ' 分' : min < 1440 ? (min / 60).toFixed(1) + ' 時間' : (min / 1440).toFixed(1) + ' 日';

  function records() {
    if (ST.src === 'file') return ST.file ? ST.file.recs.map(r => ({ conv: r.convRaw, at: r.at, d: r.d, s: r.s, n: r.n, k: r.k, g: r.g })) : [];
    const since = Date.now() - ST.days * 86400000;
    return ST.rows.filter(r => (!ST.box || r.mailbox === ST.box) && Date.parse(r.received_at) >= since)
      .map(r => ({ conv: r.conv_hash, at: r.received_at, d: r.direction, s: r.sender_domain, n: r.cc_count, k: r.keys || [], g: r.categories || [] }));
  }

  function analysisHtml() {
    let h = '<section class="ms-card" aria-labelledby="msAnH"><h3 id="msAnH">② 分析</h3><div class="ms-tools">' +
      '<div class="ms-seg" role="group" aria-label="見るもの"><button type="button" data-ms-src="saved" aria-pressed="' + (ST.src === 'saved') + '">チームに保存した記録</button>' +
      '<button type="button" data-ms-src="file" aria-pressed="' + (ST.src === 'file') + '"' + (ST.file ? '' : ' disabled') + '>読み込んだファイルだけ</button></div>';
    if (ST.src === 'saved') {
      h += '<label class="ms-inl">取り込み先 <select data-ms-box><option value="">すべて</option>' + ST.boxes.map(b => '<option' + (b === ST.box ? ' selected' : '') + '>' + esc(b) + '</option>').join('') + '</select></label>' +
        '<div class="ms-seg" role="group" aria-label="期間">' + [7, 30, 60, 90, 365].map(d => '<button type="button" data-ms-days="' + d + '" aria-pressed="' + (ST.days === d) + '">' + (d === 365 ? '1 年' : d + ' 日') + '</button>').join('') + '</div>' +
        '<button type="button" class="ms-btn ms-reload" data-ms="reload" aria-label="読み直す" title="読み直す">↻</button>';
    }
    h += '</div>';
    if (ST.src === 'saved') {
      if (ST.state === 'login') return h + '<p class="ms-note">ログインすると、チームに保存した記録を見られます。ファイルを読み込めば、ログインしなくても分析だけはできます。</p></section>';
      if (ST.state === 'missing') return h + '<p class="ms-note">サーバー側の準備がまだです（管理者が Supabase で docs/sql/mail-stats.sql を実行すると保存できるようになります）。ファイルを読み込めば、分析だけはできます。</p></section>';
      if (ST.state === 'error') return h + '<p class="ms-note is-err">記録を読み込めませんでした。［↻］で読み直してください。</p></section>';
      if (!ST.state || ST.loading) return h + '<p class="ms-note">読み込み中…</p></section>';
    }
    const recs = records();
    if (!recs.length) return h + '<div class="ms-empty">📭 まだ数えるメールがありません。<br>① で CSV を読み込んでください。</div></section>';
    const ci = caseIndex();
    const A = C().aggregate(recs, { label: labeler(), caseOf: ci.n ? ci.of : null });
    const days = Math.max(1, Object.keys(A.days).length);
    h += '<p class="ms-range">' + esc(when(A.firstAt)) + ' 〜 ' + esc(when(A.lastAt)) + '（' + fmt(A.total) + ' 通）</p>';
    // 数字のカード
    const tile = (n, l, s) => '<div class="ms-tile"><b>' + n + '</b><span>' + esc(l) + '</span>' + (s ? '<small>' + esc(s) + '</small>' : '') + '</div>';
    h += '<div class="ms-tiles">' +
      tile(fmt(A.inN), '受信', '1 日平均 ' + (A.inN / days).toFixed(1) + ' 通') +
      tile(fmt(A.outN), '送信', '') +
      tile(fmt(A.threads), 'スレッド', '1 スレッド平均 ' + A.avgMsgs.toFixed(1) + ' 通') +
      tile(A.outN ? dur(A.replyMed) : '—', '初回返信まで（中央値）', A.outN ? '返信あり ' + fmt(A.replied) + ' スレッド' : '送信が無いため数えられません') +
      tile(A.outN ? fmt(A.unreplied.length) : '—', '返信していないスレッド', '最後が受信で 24 時間以上') +
      tile(Math.round(A.ccRate * 100) + '%', 'CC つきの受信', 'CC 平均 ' + A.ccAvg.toFixed(1) + ' 人') +
      '</div>';
    h += dayChart(A) + heatHtml(A);
    // 相手先
    const top = A.domains.slice(0, 15), mx = Math.max(1, ...top.map(d => d.in + d.out));
    const unk = A.domains.filter(d => d.dom !== 'internal' && d.dom !== '(不明)' && !d.label).length;
    h += '<h4>相手先（多い順・上位 15）</h4><table class="ms-tbl ms-dom"><thead><tr><th>相手のドメイン</th><th>名前（マスター）</th><th class="num">受信</th><th class="num">送信</th><th>件数</th></tr></thead><tbody>' +
      top.map(d => '<tr><td>' + esc(d.dom === 'internal' ? '社内' : d.dom) + '</td><td>' + (d.label ? esc(d.label) : '<span class="ms-dim">未登録</span>') + '</td><td class="num">' + fmt(d.in) + '</td><td class="num">' + fmt(d.out) + '</td><td><span class="ms-bar" style="width:' + Math.round((d.in + d.out) / mx * 100) + '%"></span></td></tr>').join('') +
      '</tbody></table>' +
      (unk ? '<p class="ms-hint">名前の分からないドメインが ' + fmt(unk) + ' 件あります。マスター管理のお客様・サブコンの詳細「メールのドメイン」に入れると、ここに名前が出ます。</p>' : '');
    // 分類・往復
    const cm = Math.max(1, ...A.cats.map(c => c.n));
    h += '<div class="ms-2col"><div><h4>分類項目（色タグ）</h4><table class="ms-tbl"><tbody>' +
      A.cats.slice(0, 12).map(c => '<tr><td>' + esc(c.name) + '</td><td class="num">' + fmt(c.n) + '</td><td><span class="ms-bar" style="width:' + Math.round(c.n / cm * 100) + '%"></span></td></tr>').join('') + '</tbody></table></div>';
    const rk = ['1通', '2通', '3通', '4通', '5通', '6通以上'], rm = Math.max(1, ...rk.map(k => A.rounds[k] || 0));
    h += '<div><h4>1 スレッドのメールの数</h4><table class="ms-tbl"><tbody>' +
      rk.map(k => '<tr><td>' + k + '</td><td class="num">' + fmt(A.rounds[k] || 0) + '</td><td><span class="ms-bar" style="width:' + Math.round((A.rounds[k] || 0) / rm * 100) + '%"></span></td></tr>').join('') + '</tbody></table></div></div>';
    if (A.outN) {
      const bk = Object.keys(A.replyBuckets), bm = Math.max(1, ...bk.map(k => A.replyBuckets[k]));
      h += '<div class="ms-2col"><div><h4>初回返信までの時間</h4><table class="ms-tbl"><tbody>' +
        bk.map(k => '<tr><td>' + k + '</td><td class="num">' + fmt(A.replyBuckets[k]) + '</td><td><span class="ms-bar" style="width:' + Math.round(A.replyBuckets[k] / bm * 100) + '%"></span></td></tr>').join('') + '</tbody></table></div>' +
        '<div><h4>返信していないスレッド（古い順・上位 10）</h4>' + (A.unreplied.length ? '<table class="ms-tbl"><thead><tr><th>最後の受信</th><th>相手</th><th class="num">通数</th><th>番号</th></tr></thead><tbody>' +
          A.unreplied.slice(0, 10).map(u => '<tr><td>' + esc(when(u.at)) + '<small class="ms-dim">（' + Math.floor(u.ageH / 24) + ' 日前）</small></td><td>' + esc(u.label || u.dom || '—') + '</td><td class="num">' + u.n + '</td><td>' + esc(u.keys.join(', ') || '—') + '</td></tr>').join('') + '</tbody></table>' : '<p class="ms-dim">ありません</p>') +
        '</div></div>';
    }
    // 案件
    h += '<h4>案件とのつながり（件名の番号で）</h4>';
    if (!ci.n) h += '<p class="ms-hint">見積の案件の一覧がまだ読み込まれていません。<button type="button" class="ms-link" data-ms="loadcases">案件を読み込んでつなげる</button></p>';
    else h += '<p class="ms-hint">番号で案件につながったスレッド <b>' + fmt(A.linkedThreads) + '</b> ／ ' + fmt(A.threads) + '（基幹 REF#・見積もり番号・B/L・ブッキング・コンテナ番号で照らしています）</p>' +
      (A.cases.length ? '<table class="ms-tbl"><thead><tr><th>案件</th><th class="num">スレッド</th><th class="num">メール</th></tr></thead><tbody>' +
        A.cases.slice(0, 10).map(c => '<tr><td><button type="button" class="ms-link" data-ms-case="' + esc(c.id) + '">' + esc(c.name) + '</button></td><td class="num">' + fmt(c.threads) + '</td><td class="num">' + fmt(c.mails) + '</td></tr>').join('') + '</tbody></table>' : '');
    if (ST.src === 'saved' && window._myRole === 'admin' && ST.box) h += '<p class="ms-admin"><button type="button" class="ms-link is-danger" data-ms="delbox">「' + esc(ST.box) + '」の記録をすべて消す…</button></p>';
    return h + '</section>';
  }
  function dayChart(A) {
    const keys = Object.keys(A.days).sort(); if (!keys.length) return '';
    const mx = Math.max(1, ...keys.map(k => A.days[k].in + A.days[k].out));
    return '<h4>日ごとの件数 <small class="ms-legend"><i class="in"></i>受信 <i class="out"></i>送信</small></h4><div class="ms-days" role="img" aria-label="日ごとの件数">' +
      keys.map(k => { const d = A.days[k], wd = new Date(k + 'T00:00:00Z').getUTCDay(); return '<div class="ms-day' + (wd === 0 || wd === 6 ? ' is-we' : '') + '" title="' + esc(k + '（' + WD[wd] + '）受信 ' + d.in + '・送信 ' + d.out) + '"><span class="out" style="height:' + (d.out / mx * 100) + '%"></span><span class="in" style="height:' + (d.in / mx * 100) + '%"></span></div>'; }).join('') +
      '</div><div class="ms-days-ax"><span>' + esc(keys[0].slice(5).replace('-', '/')) + '</span><span>' + esc(keys[keys.length - 1].slice(5).replace('-', '/')) + '</span></div>';
  }
  function heatHtml(A) {
    const mx = Math.max(1, ...A.heat.flat());
    const order = [1, 2, 3, 4, 5, 6, 0];
    let h = '<h4>曜日 × 時間の受信（日本時間）</h4><div class="ms-heat-wrap"><table class="ms-heat"><thead><tr><th></th>' + Array.from({ length: 24 }, (_, i) => '<th>' + (i % 3 === 0 ? i : '') + '</th>').join('') + '</tr></thead><tbody>';
    order.forEach(w => {
      h += '<tr><th>' + WD[w] + '</th>' + A.heat[w].map((n, hr) => '<td style="--a:' + (n / mx).toFixed(3) + '" title="' + WD[w] + '曜 ' + hr + '時台：' + n + ' 通">' + (n ? '' : '') + '</td>').join('') + '</tr>';
    });
    return h + '</tbody></table></div>';
  }

  // ---------- ファイル ----------
  async function readFile(file) {
    if (!file) return;
    if (file.size > 30 * 1024 * 1024) { setMsg('ファイルが大きすぎます（30MB まで）', true); render(); return; }
    let text = '';
    try {
      const buf = await file.arrayBuffer();
      text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch (e) {
      try { text = new TextDecoder('shift_jis').decode(await file.arrayBuffer()); } catch (e2) { setMsg('ファイルを読めませんでした', true); render(); return; }
    }
    let P;
    try { P = /\.json$/i.test(file.name) || /^\s*[\[{]/.test(text) ? C().parseJSON(text) : C().parseCSV(text); }
    catch (e) { setMsg('ファイルの形が読めませんでした（CSV か JSON の配列）', true); render(); return; }
    if (!P.header.length || !P.rows.length) { setMsg('ファイルにメールの行がありません', true); render(); return; }
    const map = C().detect(P.header);
    ST.file = { name: file.name, header: P.header, rows: P.rows, map, needMap: map.time < 0 || map.from < 0, recs: [], skipped: [] };
    reparse(); ST.src = 'file'; setMsg('', false); render();
  }
  function reparse() {
    const F = ST.file; if (!F) return;
    if (F.map.time < 0 || F.map.from < 0) { F.recs = []; F.skipped = [{ line: 1, why: '受信日時と差出人の列を選んでください' }]; F.needMap = true; return; }
    const r = C().toRecords(F.rows, F.map, { owns: owns() }); F.recs = r.records; F.skipped = r.skipped;
  }
  function setMsg(m, err) { ST.msg = m; ST.msgErr = !!err; }

  async function save() {
    const F = ST.file, c = client(); if (!F || !F.recs.length || !c || ST.saving) return;
    const box = ST.mailbox.trim(); if (!box) return;
    ST.saving = true; ST.progress = ''; setMsg('', false); render();
    let added = 0, updated = 0, skipped = 0, err = '';
    try {
      const payload = await C().toPayload(F.recs, box);
      for (let i = 0; i < payload.length; i += 500) {
        ST.progress = Math.min(i + 500, payload.length) + ' / ' + payload.length; render();
        const r = await c.rpc('mail_log_import', { p_items: payload.slice(i, i + 500) });
        if (r.error) { err = missing(r.error) ? 'サーバー側の準備（SQL）がまだのため保存できません' : '保存できませんでした：' + (r.error.message || r.error); if (missing(r.error)) ST.state = 'missing'; break; }
        const d = r.data || {};
        if (d.ok === false) { err = d.error === 'viewer' ? '閲覧のみの権限のため保存できません' : d.error === 'member' ? 'チームのメンバーだけが保存できます' : '保存できませんでした（' + d.error + '）'; break; }
        added += d.added || 0; updated += d.updated || 0; skipped += d.skipped || 0;
      }
    } catch (e) { err = '保存できませんでした：' + (e.message || e); }
    ST.saving = false; ST.progress = '';
    if (err) setMsg(err + (added + updated ? '（それまでの ' + fmt(added + updated) + ' 通は保存済み）' : ''), true);
    else {
      setMsg('保存しました：新しく ' + fmt(added) + ' 通・前に取り込んだもの ' + fmt(updated) + ' 通' + (skipped ? '・形が合わず入れなかったもの ' + fmt(skipped) + ' 通' : ''), false);
      toast('メールの記録を保存しました（' + fmt(added) + ' 通）', 'success');
      ST.src = 'saved'; ST.box = box; await load(true);
    }
    render();
  }
  async function delBox() {
    const c = client(), box = ST.box; if (!c || !box) return;
    const go = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '記録を消しますか？', lines: ['「' + box + '」のメールの記録をすべて消します。', 'CSV があれば、あとで取り込み直せます。'], okLabel: '消す', danger: true, irreversible: true }) : confirm('「' + box + '」の記録をすべて消します');
    if (!go) return;
    const r = await c.rpc('mail_log_delete', { p_mailbox: box });
    if (r.error || (r.data && r.data.ok === false)) { setMsg('消せませんでした', true); render(); return; }
    setMsg('「' + box + '」の記録を ' + fmt((r.data || {}).deleted || 0) + ' 通消しました', false);
    ST.box = ''; await load(true); render();
  }

  // ---------- 操作 ----------
  function wire() {
    const root = $('msRoot'); if (!root || root.__wired) return; root.__wired = true;
    root.addEventListener('click', e => {
      const b = e.target.closest('button,[data-ms],#msDrop'); if (!b || !root.contains(b)) return;
      if (b.id === 'msDrop') { $('msFile').click(); return; }
      if (b.dataset.msSrc) { ST.src = b.dataset.msSrc; render(); return; }
      if (b.dataset.msDays) { ST.days = +b.dataset.msDays; render(); return; }
      if (b.dataset.msCase) { openCase(b.dataset.msCase); return; }
      const a = b.dataset.ms;
      if (a === 'clearfile') { ST.file = null; if (ST.src === 'file') ST.src = 'saved'; setMsg('', false); render(); }
      else if (a === 'viewfile') { ST.src = 'file'; render(); const s = $('msAnH'); if (s && s.scrollIntoView) s.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
      else if (a === 'save') save();
      else if (a === 'reload') { load(true).then(render); render(); }
      else if (a === 'delbox') delBox();
      else if (a === 'loadcases') { if (typeof window.cloudListPresets === 'function') { b.disabled = true; b.textContent = '読み込み中…'; Promise.resolve(window.cloudListPresets(true)).catch(() => {}).then(render); } }
    });
    root.addEventListener('keydown', e => { if (e.target.id === 'msDrop' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); $('msFile').click(); } });
    root.addEventListener('change', e => {
      const t = e.target;
      if (t.id === 'msFile') { readFile(t.files && t.files[0]); t.value = ''; }
      else if (t.dataset.msMap) { ST.file.map[t.dataset.msMap] = +t.value; reparse(); render(); }
      else if (t.matches('[data-ms-box]')) { ST.box = t.value; render(); }
      else if (t.id === 'msOwn') { ST.own = t.value; try { localStorage.setItem(OWN_KEY, ST.own); } catch (x) {} reparse(); render(); }
    });
    // 取り込み先の名前は打つたびに覚える（描き直さない＝焦点と、続けて押す［保存］を失わない）
    root.addEventListener('input', e => {
      if (e.target.id !== 'msBox') return;
      ST.mailbox = e.target.value.trim(); try { localStorage.setItem(BOX_KEY, ST.mailbox); } catch (x) {}
      const b = root.querySelector('[data-ms="save"]'), w = $('msWhy'), why = saveWhy();
      if (b && !ST.saving) b.disabled = !!why; if (w) w.textContent = why;
    });
    root.addEventListener('dragover', e => { const d = e.target.closest('#msDrop'); if (d) { e.preventDefault(); d.classList.add('is-drag'); } });
    root.addEventListener('dragleave', e => { const d = e.target.closest('#msDrop'); if (d) d.classList.remove('is-drag'); });
    root.addEventListener('drop', e => { const d = e.target.closest('#msDrop'); if (!d) return; e.preventDefault(); d.classList.remove('is-drag'); readFile(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]); });
  }
  function openCase(id) {
    const btn = document.querySelector('.cat-btn[aria-controls="tab-quote-make"]');
    if (typeof window.switchCategory === 'function') window.switchCategory('quote', btn);
    if (typeof window.cloudLoadPreset === 'function') setTimeout(() => window.cloudLoadPreset(id), 50);
  }

  window.initMailStatsTab = function () { wire(); render(); load(false).then(render); };
  window.mailStats = { state: ST, render, load, readText: (name, text) => readFile(new File([text], name, { type: 'text/csv' })) };
})();
