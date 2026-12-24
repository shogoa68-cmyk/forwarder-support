/* ===================================================================
 * 🪪 お客様カード（2026-12）
 *
 * お客様 1 社について、あちこちの画面に散っている指標を 1 枚にまとめて見せる（読み取りのみ・保存しない）。
 *   ・実績（受注分析と同じ基準）：案件数・受注率（95% の幅）・平均粗利率・回答の速さ・結果待ち・失注理由・よく出る品目・ルート
 *   ・マスター：取引形態・契約形態・紹介元・経由する同業者・先のお客様・担当者
 *   ・チームの記録：取引ルール（厳守・要確認・再確認）・顧客カルテ（未解決）・ニュース
 *   ・気づき：上の数字から、根拠つきで自動で拾う（歩留まり注意・厳守ルール・未解決の事例・記録漏れの疑い ほか）
 * 総合点・ランクは付けない（どの指標をどの重さで数えるかは決めていないため。並べて見せるだけ）。
 *
 * 窓口：window.customerCardOpen(name) ／ customerCardClose() ／ customerCardData(name)
 * 数字は stats.js の statsCustomerProfile(name)。
 * =================================================================== */
(function () {
  'use strict';

  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const enc = s => encodeURIComponent(String(s == null ? '' : s)).replace(/'/g, '%27');
  const ymd = t => { if (!t) return '—'; const d = new Date(t); return isNaN(d) ? '—' : d.getFullYear() + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0'); };
  const pct = v => v == null || !isFinite(v) ? '—' : v.toFixed(1) + '%';
  const DAY = 86400000;
  const LOW_MARGIN = 5;          // 受注した案件の平均粗利率がこれ未満なら「採算要確認」
  const QUIET_DAYS = 180;        // 最後の受注からこれ以上あいたら「しばらく受注がない」
  const DEAL = { '荷主（直接）': ['ship', '荷主（直接）'], '同業者（フォワーダー・代理店）': ['fwd', '同業者'], '海外代理店': ['agent', '海外代理店'], '乙仲': ['otsu', '乙仲'], 'その他': ['other', 'その他'] };
  const ST_CLS = { '受注': 'won', '失注': 'lost', '辞退': 'lost', '提示済み': 'sent', '提出済み': 'sent', 'ヨコヨコ提示': 'sent' };

  let _name = '', _lastFocus = null, _loadingRows = false, _loadingOps = false;

  const canonOf = v => typeof window.nameCanon === 'function' ? (window.nameCanon('customer', v) || v) : v;
  const masterRec = v => {
    try { return (window.mdGetCanon || window.mdGet) ? (window.mdGetCanon || window.mdGet)('customer', v) : null; } catch (e) { return null; }
  };

  // 画面に出す材料をまとめる（試験からも呼べる）
  function data(name) {
    const raw = String(name || '').trim(); if (!raw) return null;
    const canon = canonOf(raw);
    const prof = typeof window.statsCustomerProfile === 'function' ? window.statsCustomerProfile(raw) : null;
    const rec = masterRec(canon) || masterRec(raw);
    const det = (rec && rec.details) || {};
    const allRules = (typeof window.crAll === 'function' ? window.crAll() : []).filter(r => r.status !== 'retired' && canonOf(r.customer) === canon);
    const crs = typeof window.crStats === 'function' ? window.crStats(canon) : { n: allRules.length, strict: 0, stale: 0 };
    const cases = typeof window.ccFor === 'function' ? window.ccFor(canon) : [];
    const news = typeof window.mnFor === 'function' ? window.mnFor('customer', canon) : [];
    const kids = typeof window.mdViaChildren === 'function' ? window.mdViaChildren(canon) : [];
    const state = typeof window.statsMasterState === 'function' ? window.statsMasterState('customer', canon) : 'unknown';
    // 過去の出荷記録（基幹システムから取り込んだもの・shipment-history.js）。読み込み前は null
    let shp = null;
    try { shp = typeof window.shpCustomerStats === 'function' ? window.shpCustomerStats(canon) : null; if (shp && !shp.n && raw !== canon) shp = window.shpCustomerStats(raw); } catch (e) { shp = null; }
    // 進行管理（ops-progress.js・あとから読む組 ops）。読み込み前は null
    let ops = null;
    try { ops = typeof window.opsCustomerSummary === 'function' ? window.opsCustomerSummary(canon) : null; } catch (e) { ops = null; }
    return { raw, canon, prof, rec, det, rules: allRules, crs, cases, news, kids, state, shp, ops };
  }

  // ---- 気づき（根拠つき）：lv＝warn（要注意）／info（参考）／good（良い点） ----
  function findings(d) {
    const p = d.prof, out = [];
    if (p) {
      if (p.watch) out.push({ lv: 'warn', t: '歩留まり注意', why: p.why + (p.chance ? '（ただし件数が少なく、偶然の可能性もあります）' : '') });
      if (p.ci && p.sent.n >= 5 && p.overall != null && p.ci[0] > p.overall) out.push({ lv: 'good', t: '受注率が全体より高い', why: `受注率 ${p.rate}%（95% の幅 ${p.ci[0]}〜${p.ci[1]}%）が全体の ${p.overall}% をはっきり上回っています` });
      if (p.marginWon != null && p.marginWon < LOW_MARGIN) out.push({ lv: 'warn', t: '採算要確認', why: `受注した案件の平均粗利率が ${pct(p.marginWon)}（${LOW_MARGIN}% 未満）` + (p.overallMarginWon != null ? `。全体の受注案件は ${pct(p.overallMarginWon)}` : '') });
      if (p.stale) out.push({ lv: 'warn', t: '結果の記録漏れの疑い', why: `提示から ${p.staleDays} 日以上「結果待ち」のままの案件が ${p.stale} 件あります。受注・失注を記録してください` });
      if (p.specKnown >= 3 && p.priceOnly / p.specKnown >= 0.5) out.push({ lv: 'info', t: '金額だけの問い合わせが多い', why: `引き合いの経路を記録した ${p.specKnown} 件のうち ${p.priceOnly} 件が「金額のみの問い合わせ」です（相見積もりの可能性）` });
      if (p.lastWon && Date.now() - p.lastWon > QUIET_DAYS * DAY) out.push({ lv: 'info', t: 'しばらく受注がない', why: `最後の受注は ${ymd(p.lastWon)}（${Math.floor((Date.now() - p.lastWon) / DAY)} 日前）` });
      if (p.resp != null && p.overallResp != null && p.respN >= 3 && p.resp > p.overallResp + 1) out.push({ lv: 'info', t: '回答に時間がかかっている', why: `依頼から初回の提示まで中央値 ${p.resp} 日（全体は ${p.overallResp} 日）` });
    }
    const s = d.shp;
    if (s && s.n) {
      if (s.prev6 >= 3 && s.last6 <= s.prev6 / 2) out.push({ lv: 'warn', t: '出荷が減っている', why: `直近 6 か月の出荷は ${s.last6} 件（その前の 6 か月は ${s.prev6} 件）。基幹システムの出荷記録から数えています` });
      else if (s.prev12 >= 3 && s.last12 >= 4 && s.last12 >= s.prev12 * 1.5) out.push({ lv: 'good', t: '出荷が増えている', why: `直近 12 か月の出荷は ${s.last12} 件（その前の 12 か月は ${s.prev12} 件）` });
      if (s.n >= 4 && s.medGap != null && s.sinceLast != null && s.sinceLast > Math.max(s.medGap * 2, 60)) out.push({ lv: 'info', t: 'しばらく出荷がない', why: `最後の出荷は ${ymd(s.last)}（${s.sinceLast} 日前）。いつもは ${s.medGap} 日くらいの間隔で出荷しています` });
      const qn = p ? p.total : 0;
      if (s.n >= 5 && qn <= s.n / 5) out.push({ lv: 'info', t: '出荷のわりに見積が少ない', why: `基幹の出荷 ${s.n} 件に対して、このアプリの見積は ${qn} 件です。決まった料金で動いているか、見積を別の方法で出しているのかもしれません` });
      (s.routesDown || []).slice(0, 1).forEach(r => out.push({ lv: 'info', t: '減っているルート', why: `${r.label}：直近 12 か月 ${r.now} 件（その前の 12 か月は ${r.prev} 件）` }));
    }
    const o = d.ops;
    if (o && o.cases) {
      if (o.overdue) out.push({ lv: 'warn', t: '期限切れの作業 ' + o.overdue + ' 件', why: `進行中の ${o.overdueCases} 案件で、期限を過ぎてもまだ済んでいない作業があります（進行管理の作業カード）` });
      if (o.irrOpen) out.push({ lv: 'warn', t: '済んでいないイレギュラー ' + o.irrOpen + ' 件', why: '進行管理で「⚠ イレギュラー」にした作業のうち、まだ済んでいないもの：' + o.irr.filter(i => !i.done).slice(0, 2).map(i => i.l).join('、') });
      else if (o.irr.length >= 3) out.push({ lv: 'info', t: 'イレギュラーが多い（' + o.irr.length + ' 件）', why: 'これまでの進行で予定外の作業が何度も起きています。下の「進行管理」で中身を確かめてください' });
      if (o.irr.length && !d.cases.length) out.push({ lv: 'info', t: 'イレギュラーがカルテに残っていません', why: `進行管理のイレギュラー ${o.irr.length} 件のうち、くり返しそうなものは顧客カルテ（事例）に書いておくと、次の担当者にも伝わります` });
      if (o.doneDue >= 5 && o.late / o.doneDue >= 0.3) out.push({ lv: 'info', t: '期限より遅れて済む作業が多い', why: `期限のある作業 ${o.doneDue} 件のうち ${o.late} 件が、期限の日より後に済んでいます` });
    }
    if (d.crs.strict) out.push({ lv: 'warn', t: '厳守の取引ルール ' + d.crs.strict + ' 件', why: '見積・手配の前に、下の「取引ルール」を確かめてください' });
    if (d.crs.stale) out.push({ lv: 'info', t: '再確認が必要なルール ' + d.crs.stale + ' 件', why: '最後の確認から半年以上たっています' });
    const open = d.cases.filter(c => c.status === 'open').length;
    if (open) out.push({ lv: 'warn', t: '未解決の事例 ' + open + ' 件', why: '顧客カルテに、まだ解決していない事例があります' });
    if (d.state === 'none') out.push({ lv: 'info', t: 'マスターに未登録', why: '登録すると、取引形態・担当者・取引ルールを持てます' });
    else if (d.rec && !d.det.dealType) out.push({ lv: 'info', t: '取引形態が未設定', why: 'マスターの詳細で「荷主／同業者…」を選ぶと、一覧で色分けされます' });
    const ord = { warn: 0, info: 1, good: 2 };
    return out.sort((a, b) => ord[a.lv] - ord[b.lv]);
  }

  // ---- 描画 ----
  const tile = (label, val, sub, cls) => `<div class="ccd-tile${cls ? ' ' + cls : ''}"><span class="ccd-tl">${label}</span><b class="ccd-tv">${val}</b>${sub ? `<span class="ccd-ts">${sub}</span>` : ''}</div>`;
  const chips = (list, n) => list.slice(0, n || 5).map(x => `<span class="ccd-chip">${esc(x.label)} <small>${x.n}</small></span>`).join('');
  function section(title, body, cls) { return body ? `<section class="ccd-sec${cls ? ' ' + cls : ''}"><h4>${title}</h4>${body}</section>` : ''; }

  // マスターにある名前は、押すとマスターの詳細を開く（shipment-history.js shpMasterLink）
  const lchips = (col, list, n) => typeof window.shpMasterLink !== 'function' ? chips(list, n)
    : list.slice(0, n || 5).map(x => `<span class="ccd-chip">${window.shpMasterLink(col, x.label)} <small>${x.n}</small></span>`).join('');
  // 🚢 出荷の実績（基幹システムから取り込んだ過去の出荷記録）
  function shpSection(s) {
    if (!s || !s.n) return '';
    const max = Math.max(1, ...s.months.map(m => m.n));
    const bars = '<div class="ccd-bars" role="img" aria-label="直近 12 か月の出荷件数">' + s.months.map(m => `<div class="ccd-bar" title="${esc(m.key)}：${m.n} 件・${m.teu} TEU"><i style="height:${Math.round(m.n / max * 100)}%"></i><b>${m.n || ''}</b><span>${esc(m.label)}</span></div>`).join('') + '</div>';
    const trend = s.prev12 ? (s.last12 >= s.prev12 ? 'is-good' : (s.last12 <= s.prev12 / 2 ? 'is-warn' : '')) : '';
    return `<section class="ccd-sec ccd-shp"><h4>🚢 出荷の実績（基幹システム）</h4><div class="ccd-tiles">` +
      tile('出荷', s.n + ' 件', ymd(s.first) + ' 〜 ' + ymd(s.last)) +
      tile('コンテナ', s.ctn + ' 本', s.teu + ' TEU') +
      tile('直近 12 か月', s.last12 + ' 件', 'その前の 12 か月 ' + s.prev12 + ' 件' + (s.teu12 || s.teuPrev12 ? `<br>${s.teu12} TEU（前 ${s.teuPrev12} TEU）` : ''), trend) +
      tile('最後の出荷', ymd(s.last), s.sinceLast != null ? s.sinceLast + ' 日前' : '') +
      tile('出荷の間隔（中央値）', s.medGap == null ? '—' : s.medGap + ' 日', s.medGap == null ? '2 件以上で出ます' : '') +
      '</div>' + bars +
      (s.routes.length ? `<div class="ccd-row"><span class="ccd-rl">ルート</span>${chips(s.routes, 4)}</div>` : '') +
      (s.carriers.length ? `<div class="ccd-row"><span class="ccd-rl">船会社</span>${lchips('carrier', s.carriers, 4)}</div>` : '') +
      (s.goods.length ? `<div class="ccd-row"><span class="ccd-rl">品名</span>${chips(s.goods, 5)}</div>` : '') +
      (s.agents.length ? `<div class="ccd-row"><span class="ccd-rl">代理店</span>${lchips('agent', s.agents, 3)}</div>` : '') +
      '<p class="ccd-sub-note">マスター管理の「📥 過去の出荷記録」で取り込んだ記録のうち、このお客様（シッパー・コンサイニーとして出てくるものも）の分です。</p></section>';
  }

  // 🗂 進行管理（そのお客様の進行の数・期限切れ・イレギュラーの作業）
  function opsSection(o) {
    if (!o) return _loadingOps ? section('🗂 進行管理', '<p class="ccd-none">進行管理を読み込んでいます…</p>') : '';
    if (!o.cases) return section('🗂 進行管理', '<p class="ccd-none">このお客様の進行はまだありません（受注した見積・見積なしの進行から数えます）。</p>');
    const tiles = '<div class="ccd-tiles">' +
      tile('進行', o.cases + ' 件', '進行中 ' + o.active + '・済み ' + o.done + (o.noQuote ? '<br>見積なし ' + o.noQuote : '')) +
      tile('期限切れの作業', o.overdue + ' 件', o.overdue ? o.overdueCases + ' 案件' : '', o.overdue ? 'is-warn' : '') +
      tile('イレギュラー', o.irr.length + ' 件', o.irrOpen ? '未完了 ' + o.irrOpen : (o.irr.length ? 'すべて済み' : ''), o.irrOpen ? 'is-warn' : '') +
      (o.doneDue ? tile('期限より遅れて済んだ作業', o.late + ' 件', '期限のある作業 ' + o.doneDue + ' 件のうち') : '') +
      '</div>';
    const irr = o.irr.length ? '<div class="ccd-sub"><b>⚠ イレギュラーの作業（新しい順）</b><ul class="ccd-list ccd-irr">' + o.irr.slice(0, 6).map(i =>
      `<li${i.done ? '' : ' class="is-open"'}><span class="ccd-lv">${i.done ? '済み' : '未完了'}</span><b>${esc(i.l)}</b><small>${esc(i.title || '')}${i.at ? '・' + ymd(i.at) : ''}</small>${i.ir ? `<span class="ccd-irr-n">${esc(i.ir)}</span>` : ''}</li>`).join('') +
      '</ul>' + (o.irr.length > 6 ? `<p class="ccd-sub-note">ほか ${o.irr.length - 6} 件</p>` : '') + '</div>' : '';
    const canOpen = typeof window.opsOpenTarget === 'function';
    const list = o.list.length ? '<div class="ccd-sub"><b>進行中の案件</b><ul class="ccd-cases">' + o.list.map(x => {
      const inner = `<span class="ccd-st" data-st="${x.overdue ? 'lost' : 'sent'}">${x.overdue ? '期限切れ ' + x.overdue : x.done + '/' + x.total}</span><span class="ccd-cn">${esc(x.title)}</span><span class="ccd-cm">${x.next ? '次：' + esc(x.next) : ''}${x.irrOpen ? '・⚠ イレギュラー ' + x.irrOpen : ''}</span>`;
      return '<li>' + (canOpen ? `<button type="button" class="ccd-case" data-ccd="ops" data-key="${esc(x.key)}" title="進行管理でこの案件を開く">${inner}</button>` : `<span class="ccd-case">${inner}</span>`) + '</li>';
    }).join('') + '</ul></div>' : '';
    return section('🗂 進行管理（作業カード）', tiles + irr + list, 'ccd-ops');
  }

  function render() {
    const box = document.getElementById('ccdBody'); if (!box) return;
    const d = data(_name);
    if (!d) { box.innerHTML = '<p class="ccd-empty">お客様名がありません。</p>'; return; }
    const p = d.prof, det = d.det;
    const head = document.getElementById('ccdHead');
    const deal = DEAL[det.dealType];
    if (head) {
      head.innerHTML = `<span class="ccd-title">🪪 <b>${esc(d.canon)}</b></span>` +
        (deal ? `<span class="ccd-deal" data-deal="${deal[0]}">${esc(deal[1])}</span>` : '') +
        (det.contractType === '業務委託' ? '<span class="ccd-badge">業務委託契約</span>' : '') +
        (d.state === 'pending' ? '<span class="ccd-badge is-pend">📨 マスター申請中</span>' : '');
    }
    let h = '';
    // 気づき
    const fs = findings(d);
    h += `<section class="ccd-sec ccd-find"><h4>📌 気づき（自動判定・根拠つき）</h4>` +
      (fs.length ? '<ul>' + fs.map(f => `<li class="is-${f.lv}"><b>${f.lv === 'warn' ? '⚠ ' : f.lv === 'good' ? '◎ ' : 'ℹ '}${esc(f.t)}</b><span>${esc(f.why)}</span></li>`).join('') + '</ul>'
        : '<p class="ccd-none">気になる点は見つかりませんでした。</p>') + '</section>';

    // 実績の数字
    if (!p || !p.total) {
      h += section('📊 実績', `<p class="ccd-empty">${_loadingRows ? '案件を読み込んでいます…' : 'このお客様の案件はまだありません（チーム共有の案件から数えます）。'}</p>`);
    } else {
      const rateSub = p.ci ? `${p.sent.won}/${p.sent.n} 件・95% の幅 ${p.ci[0]}〜${p.ci[1]}%` : '提示した案件なし';
      const active = p.byStatus.filter(s => !['受注', '失注', '辞退', '保留'].includes(s.label)).reduce((a, s) => a + s.n, 0);
      h += `<section class="ccd-sec"><h4>📊 実績（全期間）</h4><div class="ccd-tiles">` +
        tile('案件', p.total + ' 件', '進行中 ' + active + ' 件') +
        tile('受注率', p.rate == null ? '—' : p.rate + '%', rateSub + (p.overall != null ? `<br>全体 ${p.overall}%` : ''), p.watch ? 'is-warn' : '') +
        tile('平均粗利率（受注）', pct(p.marginWon), (p.overallMarginWon != null ? '全体 ' + pct(p.overallMarginWon) : '') + (p.marginLost != null ? '<br>失注 ' + pct(p.marginLost) : ''), p.marginWon != null && p.marginWon < LOW_MARGIN ? 'is-warn' : '') +
        tile('回答の速さ（中央値）', p.resp == null ? '—' : (p.resp === 0 ? '当日' : p.resp + ' 日'), p.respN ? p.respN + ' 件から' + (p.overallResp != null ? '・全体 ' + (p.overallResp === 0 ? '当日' : p.overallResp + ' 日') : '') : '受信日の記録なし') +
        tile('結果待ち', (p.sent.n - p.sent.won - p.sent.lost) + ' 件', p.stale ? `うち ${p.staleDays} 日以上 ${p.stale} 件` : '', p.stale ? 'is-warn' : '') +
        tile('最後の提示／受注', ymd(p.lastSent), '受注 ' + ymd(p.lastWon)) +
        '</div>' +
        `<div class="ccd-row"><span class="ccd-rl">状態の内訳</span>${p.byStatus.map(s => `<span class="ccd-st" data-st="${ST_CLS[s.label] || 'other'}">${esc(s.label)} ${s.n}</span>`).join('')}</div>` +
        '</section>';

      // 引き合い・失注
      const inq = [
        p.kind.length ? `<div class="ccd-row"><span class="ccd-rl">新規／既存</span>${chips(p.kind)}</div>` : '',
        p.channel.length ? `<div class="ccd-row"><span class="ccd-rl">依頼の受け方</span>${chips(p.channel)}</div>` : '',
        p.spec.length ? `<div class="ccd-row"><span class="ccd-rl">要件</span>${chips(p.spec)}</div>` : '',
        p.lost.length ? `<div class="ccd-row"><span class="ccd-rl">失注・辞退の理由</span>${chips(p.lost)}</div>` : '',
      ].join('');
      h += section('🔍 引き合い・失注', inq || '<p class="ccd-none">引き合いの経路・失注理由の記録はまだありません（見積入力の「その他」の欄）。</p>');

      // 取引の中身
      const items = p.items.length ? '<table class="ccd-tbl"><thead><tr><th>よく出る品目</th><th>案件</th><th>受注</th><th>粗利率</th></tr></thead><tbody>' +
        p.items.map(it => `<tr><td>${esc(it.label)}</td><td>${it.cases}</td><td>${it.won}</td><td>${pct(it.margin)}</td></tr>`).join('') + '</tbody></table>' : '';
      const trade = [
        p.routes.length ? `<div class="ccd-row"><span class="ccd-rl">ルート</span>${chips(p.routes, 4)}</div>` : '',
        p.modes.length ? `<div class="ccd-row"><span class="ccd-rl">輸送モード</span>${chips(p.modes, 4)}</div>` : '',
        p.persons.length ? `<div class="ccd-row"><span class="ccd-rl">ご担当者</span>${chips(p.persons, 4)}</div>` : '',
        items,
      ].join('');
      h += section('🚢 取引の中身', trade);
    }

    // 過去の出荷（基幹）
    h += shpSection(d.shp);
    // 進行管理（作業カード・イレギュラー）
    h += opsSection(d.ops);

    // マスター
    const mrows = [];
    if (d.rec) {
      // 🌐 事業内容・特徴（ホームページから集めたもの・web-profile.js）
      if (det.business) mrows.push(['事業内容', `<span class="ccd-pre">${esc(det.business)}</span>`]);
      if (det.features) mrows.push(['特徴・強み', `<span class="ccd-pre">${esc(det.features)}</span>`]);
      if (det.mainGoods) mrows.push(['メイン商材', esc(det.mainGoods)]);
      if (det.referrer) mrows.push(['紹介元', esc(det.referrer) + (det.referralNote ? ` <small>${esc(det.referralNote)}</small>` : '')]);
      if (det.via) mrows.push(['経由する同業者', esc(canonOf(det.via))]);
      if (d.kids.length) mrows.push(['先のお客様', d.kids.slice(0, 6).map(k => `<button type="button" class="ccd-link" data-ccd="go" data-name="${esc(k)}">${esc(k)}</button>`).join('、') + (d.kids.length > 6 ? ` ほか ${d.kids.length - 6} 社` : '')]);
      const cts = Array.isArray(det.contacts) ? det.contacts.filter(c => c && c.name) : [];
      if (cts.length) mrows.push(['担当者', cts.slice(0, 4).map(c => esc(c.name) + (c.dept ? ` <small>${esc(c.dept)}</small>` : '')).join('、') + (cts.length > 4 ? ` ほか ${cts.length - 4} 名` : '')]);
      const tags = Array.isArray(det.tags) ? det.tags : [];
      if (tags.length) mrows.push(['タグ', tags.map(t => `<span class="ccd-chip">${esc(t)}</span>`).join('')]);
      // 🤖 自動のタグ（js/master-autotags.js・あとから入れる。見るだけ・外すのはマスターの詳細で）
      if (window.MAT) mrows.push(['🤖 自動のタグ', `<span class="ccd-mat" data-name="${esc(d.canon)}">…</span>`]);
    }
    const mbody = d.rec ? (mrows.length ? '<dl class="ccd-dl">' + mrows.map(r => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('') + '</dl>' : '<p class="ccd-none">詳細はまだ入っていません。</p>')
      : (d.state === 'none' && typeof window.statsOpenRegister === 'function' ? `<p class="ccd-none">マスターに未登録です。 <button type="button" class="ccd-btn" data-ccd="register">＋ マスター登録</button></p>` : '<p class="ccd-none">マスターに未登録です。</p>');
    const wpBtn = d.rec && typeof window.wpOpen === 'function'
      ? `<p class="ccd-wp"><button type="button" class="ccd-btn" data-ccd="web" title="マスターの「会社の詳細」で、AI がこの会社のホームページを読んで事業・特徴の候補を作ります">🌐 ${det.webProfile ? 'ホームページの候補を見る' : 'ホームページから事業・特徴を調べる'}</button>${!det.business && !det.features ? '<small>事業内容・特徴がまだ入っていません</small>' : ''}</p>` : '';
    h += section('🏢 マスター', mbody + wpBtn);

    // チームの記録
    const LV = window.CR_LEVELS || {};
    const rules = d.rules.slice().sort((a, b) => ((LV[a.level] || {}).order ?? 9) - ((LV[b.level] || {}).order ?? 9)).slice(0, 5);
    const rec = [];
    if (rules.length) rec.push('<div class="ccd-sub"><b>📌 取引ルール ' + d.rules.length + ' 件</b><ul class="ccd-list">' + rules.map(r => `<li class="lv-${esc(r.level)}"><span class="ccd-lv">${esc(((LV[r.level] || {}).icon || '') + ' ' + ((LV[r.level] || {}).label || ''))}</span>${esc(r.body)}${r.contact ? ` <small>（${esc(r.contact)} 様）</small>` : ''}</li>`).join('') + '</ul></div>');
    if (d.cases.length) rec.push('<div class="ccd-sub"><b>🗂 顧客カルテ ' + d.cases.length + ' 件</b><ul class="ccd-list">' + d.cases.slice(0, 4).map(c => `<li${c.status === 'open' ? ' class="is-open"' : ''}><span class="ccd-lv">${c.status === 'open' ? '未解決' : '解決済み'}</span>${esc(c.title)} <small>${esc(c.occurred_on || '')}</small></li>`).join('') + '</ul></div>');
    if (d.news.length) rec.push('<div class="ccd-sub"><b>📰 ニュース ' + d.news.length + ' 件</b><ul class="ccd-list">' + d.news.slice(0, 3).map(n => `<li><span class="ccd-lv">${esc(n.news_date || '')}</span>${esc(n.title)}</li>`).join('') + '</ul></div>');
    h += section('📝 チームの記録', rec.join('') || '<p class="ccd-none">取引ルール・事例・ニュースの記録はまだありません。</p>');

    // 直近の案件
    if (p && p.recent.length) {
      h += section('🕘 直近の案件', '<ul class="ccd-cases">' + p.recent.map(c => {
        const inner = `<span class="ccd-st" data-st="${ST_CLS[c.status] || 'other'}">${esc(c.status)}</span><span class="ccd-cn">${esc(c.name)}</span><span class="ccd-cm">${ymd(c.ts)} · 粗利 ${pct(c.margin)}</span>`;
        return '<li>' + (c.id ? `<button type="button" class="ccd-case" data-ccd="case" data-id="${esc(c.id)}" title="案件をプレビュー">${inner}</button>` : `<span class="ccd-case">${inner}</span>`) + '</li>';
      }).join('') + '</ul>');
    }
    h += '<p class="ccd-note">数字はチーム共有の案件（全期間）から数えています。受注率＝受注 ÷ 提示した案件（提示済み・提出済み・ヨコヨコ提示・受注・失注）。総合の点数は付けていません。</p>';
    box.innerHTML = h;
    const mat = box.querySelector('.ccd-mat');
    if (mat && window.MAT) window.MAT.collect('customer', mat.dataset.name).then(list => {
      const auto = (list || []).filter(x => x.auto);
      const dd = mat.closest('dd'), dt = dd && dd.previousElementSibling;
      if (!auto.length) { if (dd) dd.remove(); if (dt) dt.remove(); return; }
      mat.innerHTML = auto.map(x => `<span class="ccd-chip" title="${esc(x.src)}">${(window.MAT.KIND_IC[x.kind] || '')} ${esc(x.t)}</span>`).join('');
    }).catch(() => { });
    const foot = document.getElementById('ccdFoot');
    if (foot) foot.innerHTML = (typeof window.salesKitOpen === 'function' ? '<button type="button" class="ccd-btn" data-ccd="sales" title="このお客様の営業資料（お客様に渡す版・社内の商談準備版）を作る">📄 営業資料を作る</button>' : '') + (d.rec && typeof window.mdShowDetailPopup === 'function' ? '<button type="button" class="ccd-btn" data-ccd="detail">📇 マスターの詳細</button>' : '') +
      (typeof window.statsJumpToMaster === 'function' && d.rec ? '<button type="button" class="ccd-btn" data-ccd="master">🗂 マスター管理で開く</button>' : '') +
      '<button type="button" class="ccd-btn" data-ccd="share" title="' + (canShare() ? 'スマホの共有メニューを開く（メール・LINE・ファイルに保存・プリント など）' : 'このカードだけを印刷する（PDF にも保存できます）') + '">' + (canShare() ? '📤 共有・印刷' : '🖨 印刷') + '</button>' +
      '<button type="button" class="ccd-btn is-pri" data-ccd="close">閉じる</button>';
  }

  // ---- 共有・印刷（2026-12） ----
  // スマホ（共有メニューがある端末）は、カードを 1 つの HTML ファイルにして共有メニューを開く
  //   （メール・LINE・「ファイル」に保存・プリントなどを選べる）。ファイルを渡せない端末は文字で共有する。
  // PC（共有メニューが無い）は、このカードだけを印刷する（印刷のときだけカード以外を隠す＝css の @media print）。
  const canShare = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (window.matchMedia ? window.matchMedia('(pointer: coarse)').matches : true);
  function shareTitle() { return 'お客様カード_' + _name + '_' + ymd(Date.now()).replace(/\//g, ''); }
  // 画面の文字（ボタンは文字だけ・畳んだ所も入れる）
  function cardText() {
    const head = document.getElementById('ccdHead'), body = document.getElementById('ccdBody');
    const t = el => el ? String(el.innerText || el.textContent || '').replace(/\n{3,}/g, '\n\n').trim() : '';
    return ['🪪 お客様カード　' + _name, t(head), t(body), '（' + ymd(Date.now()) + ' 時点・フォワーダー支援）'].filter(Boolean).join('\n\n');
  }
  // カードの見た目の決まり（.ccd- の CSS）を集める。束ねた公開版でも同じオリジンなので読める
  function cardCss() {
    let out = '';
    for (const sh of Array.from(document.styleSheets)) {
      let rules; try { rules = sh.cssRules; } catch (e) { continue; }
      for (const r of Array.from(rules || [])) {
        const txt = r.cssText || '';
        if (/\.ccd-/.test(txt) && !/@media print/.test(txt)) out += txt + '\n';
      }
    }
    return out;
  }
  function cardHtml() {
    const head = document.getElementById('ccdHead'), body = document.getElementById('ccdBody');
    const wrap = document.createElement('div');
    wrap.innerHTML = '<div class="ccd-top"><div class="ccd-head">' + (head ? head.innerHTML : '') + '</div></div><div class="ccd-body">' + (body ? body.innerHTML : '') + '</div>';
    // 押しても動かないボタンは、ただの文字の箱にする
    wrap.querySelectorAll('button').forEach(b => { const sp = document.createElement('span'); sp.className = b.className; sp.innerHTML = b.innerHTML; b.replaceWith(sp); });
    wrap.querySelectorAll('details').forEach(d => { d.open = true; });
    return '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + esc(shareTitle()) + '</title><style>' +
      'body{margin:0;padding:12px;background:#fff;font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Yu Gothic",Meiryo,sans-serif;}' +
      cardCss() +
      '.ccd-overlay{position:static!important;background:none!important;padding:0!important;display:block!important}.ccd-box{width:auto!important;max-height:none!important;box-shadow:none!important;border:1px solid #e4e7ec}.ccd-body{overflow:visible!important}' +
      '@page{size:A4 portrait;margin:12mm}@media print{body{padding:0}.ccd-box{border:0}}' +
      '</style></head><body><div class="ccd-overlay"><div class="ccd-box">' + wrap.innerHTML +
      '<p class="ccd-note" style="padding:0 16px 12px">' + esc(ymd(Date.now())) + ' 時点・フォワーダー支援より</p></div></div></body></html>';
  }
  async function share() {
    if (!canShare()) { printCard(); return 'print'; }
    const title = shareTitle();
    let data = null;
    try {
      const f = new File([cardHtml()], title + '.html', { type: 'text/html' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) data = { files: [f], title };
    } catch (e) { /* ファイルを作れない端末は文字で */ }
    if (!data) data = { title, text: cardText() };
    try { await navigator.share(data); return data.files ? 'file' : 'text'; }
    catch (e) {
      if (e && e.name === 'AbortError') return 'cancel';   // 共有メニューを閉じただけ
      // ファイルで断られたら文字でもう一度
      if (data.files) { try { await navigator.share({ title, text: cardText() }); return 'text'; } catch (e2) { if (e2 && e2.name === 'AbortError') return 'cancel'; } }
      printCard(); return 'print';
    }
  }
  function printCard() {
    document.body.classList.add('ccd-printing');
    const done = () => { document.body.classList.remove('ccd-printing'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    if (window.__ccdNoPrint) return;
    try { window.print(); } catch (e) { /* 無視 */ }
  }

  // ---- 開閉 ----
  function ensure() {
    let m = document.getElementById('ccdModal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'ccdModal'; m.className = 'ccd-overlay'; m.hidden = true;
    m.innerHTML = '<div class="ccd-box" role="dialog" aria-modal="true" aria-labelledby="ccdHead" tabindex="-1">' +
      '<div class="ccd-top"><div id="ccdHead" class="ccd-head"></div><button type="button" class="ccd-x" data-ccd="close" title="閉じる（Esc）" aria-label="閉じる">✕</button></div>' +
      '<div id="ccdBody" class="ccd-body"></div><div id="ccdFoot" class="ccd-foot"></div></div>';
    m.addEventListener('click', e => {
      if (e.target === m) return close();
      const ml = e.target.closest('[data-shp="md"]');
      if (ml && typeof window.shpOpenMaster === 'function') { window.shpOpenMaster(ml.dataset.mf, ml.dataset.mv); return; }
      const b = e.target.closest('[data-ccd]'); if (!b) return;
      const k = b.dataset.ccd;
      if (k === 'close') close();
      else if (k === 'case') { const id = b.dataset.id; close(); if (typeof window.cloudPreviewPreset === 'function') window.cloudPreviewPreset(id); }
      else if (k === 'go') open(b.dataset.name);
      else if (k === 'ops') { const key = b.dataset.key; close(); window.opsOpenTarget(key); }
      else if (k === 'detail') { const n = canonOf(_name); close(); window.mdShowDetailPopup('customer', n); }
      else if (k === 'master') { const n = canonOf(_name); close(); window.statsJumpToMaster('customer', n, true); }
      else if (k === 'web') { const n = canonOf(_name); close(); window.wpOpen('customer', n); }
      else if (k === 'sales') { const n = _name; close(); window.salesKitOpen(n); }
      else if (k === 'share') share();
      else if (k === 'register') { const n = _name; close(); window.statsOpenRegister('customer', n); }
    });
    document.body.appendChild(m);
    return m;
  }
  function onKey(e) {
    if (e.key !== 'Escape') return;
    const m = document.getElementById('ccdModal');
    if (!m || m.hidden || document.querySelector('.confirm-overlay, .ui-confirm-overlay')) return;
    e.preventDefault(); e.stopPropagation(); close();
  }
  function open(name) {
    const n = String(name || '').trim(); if (!n) return;
    _name = n;
    const m = ensure();
    if (m.hidden) _lastFocus = document.activeElement;
    m.hidden = false;
    document.body.classList.add('ccd-open');
    render();
    const box = m.querySelector('.ccd-box'); if (box) { box.scrollTop = 0; const b = document.getElementById('ccdBody'); if (b) b.scrollTop = 0; box.focus({ preventScroll: true }); }
    document.addEventListener('keydown', onKey, true);
    // まだ読み込んでいない記録・案件があれば読み込んでから描き直す
    const loads = [];
    ['crLoad', 'ccLoad', 'mnLoad'].forEach(f => { if (typeof window[f] === 'function') { try { loads.push(Promise.resolve(window[f]()).catch(() => {})); } catch (e) { /* 無視 */ } } });
    const rows = typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : [];
    const user = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null;
    if (!rows.length && user && typeof window.cloudListPresets === 'function') {
      _loadingRows = true; render();
      loads.push(Promise.resolve(window.cloudListPresets(true)).catch(() => {}).then(() => { _loadingRows = false; }));
    }
    // 進行管理（あとから読む組 ops の中）
    if (user) {
      const jobs = () => (typeof window.opsLoadJobs === 'function' ? window.opsLoadJobs() : null);
      const pj = typeof window.opsLoadJobs === 'function' ? jobs() : (typeof window.lazyLoad === 'function' ? Promise.resolve(window.lazyLoad('ops')).then(jobs) : null);
      if (pj) { if (typeof window.opsCustomerSummary !== 'function' || !window.opsCustomerSummary(n)) { _loadingOps = true; render(); } loads.push(Promise.resolve(pj).catch(() => {}).then(() => { _loadingOps = false; })); }
    }
    // 過去の出荷記録（あとから読む組 sales の中）
    if (user) {
      const shp = () => (typeof window.shpAll === 'function' ? window.shpAll() : null);
      const p = typeof window.shpAll === 'function' ? shp() : (typeof window.lazyLoad === 'function' ? Promise.resolve(window.lazyLoad('sales')).then(shp) : null);
      if (p) loads.push(Promise.resolve(p).catch(() => {}));
    }
    if (loads.length) Promise.all(loads).then(() => { const mm = document.getElementById('ccdModal'); if (mm && !mm.hidden && _name === n) render(); });
  }
  function close() {
    const m = document.getElementById('ccdModal'); if (!m || m.hidden) return;
    m.hidden = true;
    document.body.classList.remove('ccd-open');
    document.removeEventListener('keydown', onKey, true);
    if (_lastFocus && typeof _lastFocus.focus === 'function' && document.contains(_lastFocus)) { try { _lastFocus.focus({ preventScroll: true }); } catch (e) { /* 無視 */ } }
  }

  window.customerCardOpen = open;
  window.customerCardClose = close;
  window.customerCardShare = share;
  window.customerCardHtml = () => cardHtml();
  window.customerCardText = () => cardText();
  window.customerCardData = name => { const d = data(name); return d ? Object.assign({}, d, { findings: findings(d) }) : null; };
  // HTML の onclick から（名前は encodeURIComponent 済み）
  window.customerCardOpenEnc = (enc, ev) => { if (ev && ev.stopPropagation) ev.stopPropagation(); open(decodeURIComponent(enc)); };
  window.customerCardBtnHtml = (name, cls, label) => {
    const n = String(name || '').trim(); if (!n) return '';
    return `<button type="button" class="ccd-open-btn${cls ? ' ' + cls : ''}" onclick="customerCardOpenEnc('${enc(n)}', event)" title="お客様カード（実績・取引ルール・事例を 1 枚で見る）">${label || '🪪 カード'}</button>`;
  };
})();
