/* ===================================================================
 * 📄 お客様ごとの営業資料（2026-12・段階 1）
 *
 * 貯まっている見積・マスター・取引ルール・業界ニュースから、お客様 1 社の営業資料を作る（読み取りのみ・SQL 不要）。
 *   ・お客様に渡す版：①これまでのお取引 ②料金の動き ③最近の動き（ニュース） ④次のご提案 ⑤お返事の速さ ＋ 担当者からのひとこと
 *     → 利益・受注率・社内メモ・取引ルールは出さない
 *   ・社内の商談準備版：数字・気づき・結果待ちの見積・失注理由・取引ルール・話題にできるニュース・次に聞くこと
 *   ・画面の右に「この資料に足りないデータ」（どこに何を入れると資料がよくなるか）。印刷には出ない
 *   ・［🖨️ PDF にする］は見えない iframe に資料だけを書いて印刷（画面のほかの印刷用 CSS に左右されない）
 * AI の文章・ほかのお客様の事例・会社紹介は、まだ入れていない（ユーザーの判断待ち・段階 3）。
 *
 * 窓口：window.salesKitOpen(name) ／ salesKitClose() ／ salesKitModel(name)（試験用）／ salesKitDocHtml(name, kind)
 * 数字の元：customer-card.js の customerCardData(name)（＝ stats.js statsCustomerProfile）
 * =================================================================== */
(function () {
  'use strict';

  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const DAY = 86400000;
  const pad = n => String(n).padStart(2, '0');
  const ymd = t => { if (!t) return '—'; const d = new Date(t); return isNaN(d) ? '—' : d.getFullYear() + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()); };
  const ymdIso = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(/[,，\s]/g, '')); return isFinite(n) ? n : null; };
  const fmt = n => n == null ? '—' : Number(n).toLocaleString('ja-JP', { maximumFractionDigits: 2 });
  const pct = v => v == null || !isFinite(v) ? '—' : v.toFixed(1) + '%';

  // 保存行のセル番号（conditions.js ROW_CELL_FIELDS の並び＋先頭 1 つずれ）
  const FIELDS = ['cat', 'sv', 'tx', 'nm', 'pq', 'un', 'bq', 'pc', 'bc', 'pp', 'bp', 'cd', 'mk', 'nt', 'zc', 'vf', 'vt', 'ac', 'pt', 'ps'];
  const CI = {}; FIELDS.forEach((k, i) => { CI[k] = i + 1; });

  // 見積のカテゴリ → お客様に見せるサービス名と、ご提案の一文（サーチャージ・港の諸費用・その他は提案にしない）
  const SERVICE = {
    'ocean':          ['海上輸送', '大きな貨物や定期的な出荷は、海上輸送でもお見積りします。'],
    'air':            ['航空輸送', 'お急ぎの貨物は、航空便でもお見積りします。'],
    'domestic':       ['国内の集荷・配送', '工場・倉庫からの集荷や国内の配送も、まとめて手配します。'],
    'overseas':       ['海外での手配', '海外側の通関・配達まで、現地の協力会社と一緒に手配します。'],
    'customs-export': ['輸出通関', '輸出の通関手続きも、輸送と一緒にお引き受けします。'],
    'customs-import': ['輸入通関', '輸入の通関・関税の手続きもお任せいただけます。'],
    'insurance':      ['貨物保険', '輸送中の事故に備える貨物保険もお手配します。'],
    'export-local':   ['輸出の港での手続き', ''],
    'import-local':   ['輸入の港での手続き', ''],
  };
  const PROPOSE_SHARE = 0.15;   // チーム全体の見積の 15% 以上で使われているサービスを「ご提案」に出す
  const RESP_SHOW_DAYS = 3;     // お返事の速さ（中央値）がこれ以下なら、お客様に渡す版に載せる
  const PAGES = [['deal', 'これまでのお取引'], ['price', '料金の動き'], ['news', '最近の動き'], ['propose', '次のご提案'], ['speed', 'お返事の速さ'], ['note', '担当者からのひとこと']];
  const PAGES_KEY = 'salesKitPages_v1';
  const NOTE_KEY = 'salesKitNote_v1';

  let _name = '', _kind = 'cust', _lastFocus = null, _news = { name: '', state: 'idle', items: [] };

  const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 無視 */ } };
  const pagesOn = () => Object.assign({ deal: true, price: true, news: true, propose: true, speed: true, note: true }, lsGet(PAGES_KEY, {}));
  const noteOf = name => (lsGet(NOTE_KEY, {})[name] || '');
  const setNote = (name, v) => { const all = lsGet(NOTE_KEY, {}); if (v) all[name] = v; else delete all[name]; lsSet(NOTE_KEY, all); };
  const issuerName = () => { const v = lsGet('quoteIssuer_v1', {}); return String((v && v.company) || '').trim(); };

  const tally = (list, fn) => { const m = new Map(); list.forEach(x => { const v = fn(x); if (v) m.set(v, (m.get(v) || 0) + 1); }); return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([label, n]) => ({ label, n })); };
  const dataRows = c => (c.rows || []).filter(r => r && r._type === 'data' && Array.isArray(r.cells) && !r.hideQuote && !r.cells[CI.ps]);
  const caseTime = c => { const r = c.received ? new Date(c.received).getTime() : 0; return (r && !isNaN(r)) ? r : (c.sentAt || c.ts || 0); };

  // ---- チーム全体の見積で、それぞれのサービス（カテゴリ）が使われている割合 ----
  function serviceShares() {
    const rows = typeof window.cloudGetAllRows === 'function' ? (window.cloudGetAllRows() || []) : [];
    const cnt = {}; let n = 0;
    rows.forEach(p => {
      const rs = (p && p.data && Array.isArray(p.data.rows)) ? p.data.rows : []; if (!rs.length) return;
      n++;
      const seen = new Set(dataRows({ rows: rs }).map(r => r.cells[CI.cat]).filter(Boolean));
      seen.forEach(k => { cnt[k] = (cnt[k] || 0) + 1; });
    });
    const out = {}; Object.keys(cnt).forEach(k => { out[k] = cnt[k] / n; });
    return { share: out, n };
  }

  // ---- 料金の動き：よく使うルートごとに、いちばん古い見積といちばん新しい見積の売値を比べる ----
  function priceMoves(cases) {
    const use = cases.filter(c => c.status !== '下書き中' && c.pol && c.pod);
    const byRoute = new Map();
    use.forEach(c => { const k = c.pol + ' → ' + c.pod + (c.mode ? '｜' + c.mode : ''); if (!byRoute.has(k)) byRoute.set(k, []); byRoute.get(k).push(c); });
    const out = [];
    [...byRoute.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 3).forEach(([route, list]) => {
      const s = list.slice().sort((a, b) => caseTime(a) - caseTime(b));
      if (s.length < 2) { out.push({ route, n: s.length, items: [] }); return; }
      const first = s[0], last = s[s.length - 1];
      const map = c => {
        const m = new Map();
        dataRows(c).forEach(r => {
          const nm = String(r.cells[CI.nm] || '').replace(/^\*+/, '').trim(); const bp = num(r.cells[CI.bp]);
          if (!nm || bp == null) return;
          const ccy = String(r.cells[CI.bc] || '').trim(), un = String(r.cells[CI.un] || '').trim();
          const k = nm.toLowerCase().replace(/\s+/g, '') + '|' + ccy + '|' + un.toLowerCase();
          if (!m.has(k)) m.set(k, { nm, ccy, un, bp });
        });
        return m;
      };
      const a = map(first), b = map(last), items = [];
      a.forEach((v, k) => { if (b.has(k)) items.push({ nm: v.nm, ccy: v.ccy, un: v.un, from: v.bp, to: b.get(k).bp }); });
      items.sort((x, y) => Math.abs(y.to - y.from) / (y.from || 1) - Math.abs(x.to - x.from) / (x.from || 1));
      out.push({ route, n: s.length, fromAt: caseTime(first), toAt: caseTime(last), items: items.slice(0, 8) });
    });
    return out;
  }

  // ---- 資料の材料をまとめる（試験からも呼べる） ----
  function model(name) {
    const d = typeof window.customerCardData === 'function' ? window.customerCardData(name) : null;
    if (!d) return null;
    const p = d.prof || null, det = d.det || {};
    const cases = (p && p.cases) || [];
    const live = cases.filter(c => c.status !== '下書き中');
    const times = live.map(caseTime).filter(Boolean);
    // 月ごとの件数（直近 12 か月）
    const now = new Date(), months = [];
    for (let i = 11; i >= 0; i--) { const m = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push({ key: m.getFullYear() + '-' + pad(m.getMonth() + 1), label: (m.getMonth() + 1) + '月', n: 0 }); }
    live.forEach(c => { const t = caseTime(c); if (!t) return; const m = new Date(t); const k = m.getFullYear() + '-' + pad(m.getMonth() + 1); const x = months.find(y => y.key === k); if (x) x.n++; });
    // 使っているサービスと、ご提案
    const used = new Set(); live.forEach(c => dataRows(c).forEach(r => { if (r.cells[CI.cat]) used.add(r.cells[CI.cat]); }));
    const sh = serviceShares();
    const propose = Object.keys(SERVICE).filter(k => SERVICE[k][1] && !used.has(k) && (sh.share[k] || 0) >= PROPOSE_SHARE)
      .sort((a, b) => (sh.share[b] || 0) - (sh.share[a] || 0)).slice(0, 3)
      .map(k => ({ key: k, label: SERVICE[k][0], text: SERVICE[k][1], share: sh.share[k] }));
    const usedList = [...used].filter(k => SERVICE[k]).map(k => SERVICE[k][0]);
    const dirs = tally(live, c => c.dir === 'export' ? '輸出' : c.dir === 'import' ? '輸入' : c.dir === 'cross' ? '三国間' : '');
    const pend = live.filter(c => ['提示済み', '提出済み', 'ヨコヨコ提示'].includes(c.status)).sort((a, b) => (a.sentAt || a.ts) - (b.sentAt || b.ts));
    const lostNoReason = live.filter(c => (c.status === '失注' || c.status === '辞退') && !c.reason).length;
    const noCargo = live.filter(c => !c.cargo).length;
    const contacts = Array.isArray(det.contacts) ? det.contacts.filter(c => c && c.name) : [];

    // 足りないデータ（画面だけ・印刷には出さない）。lv＝need（入れると資料が良くなる）／later（まだ入れる場所が無い）
    const gaps = [];
    if (!live.length) gaps.push({ lv: 'need', t: '見積がまだありません', how: 'このお客様の見積をチーム共有に保存すると、お取引のまとめが作れます。' });
    if (pend.length) gaps.push({ lv: 'need', t: `結果待ちの見積 ${pend.length} 件`, how: '受注・失注・辞退を見積の状態に記録すると、受注率と「選ばれた理由」が正しく出ます。' });
    if (lostNoReason) gaps.push({ lv: 'need', t: `理由の無い失注・辞退 ${lostNoReason} 件`, how: '見積入力の「その他」→ 失注理由に入れると、何を直せばよいかが見えます。' });
    if (d.state === 'none') gaps.push({ lv: 'need', t: 'お客様マスターに未登録', how: 'マスターに登録すると、商材・仕向国・担当者を資料に使えます。' });
    else if (d.rec) {
      if (!det.mainGoods) gaps.push({ lv: 'need', t: 'メイン商材が空欄', how: 'マスターの「メイン商材」に入れると、品目に合ったニュース・注意点を選べます。' });
      if (!det.destCountry) gaps.push({ lv: 'need', t: '仕向国／輸入国が空欄', how: 'マスターに入れると、その国のニュースを「最近の動き」に出せます。' });
      if (!contacts.length) gaps.push({ lv: 'need', t: 'ご担当者が空欄', how: 'マスターの「担当者」に入れると、表紙の宛名に使えます。' });
    }
    if (noCargo && live.length) gaps.push({ lv: 'need', t: `品名の無い見積 ${noCargo} 件`, how: '引き合い条件の「品名」に入れると、運んでいる品目をまとめられます。' });
    if (!issuerName()) gaps.push({ lv: 'need', t: '発行元（自社名）が未設定', how: '御見積書の画面の「自分の設定 → 発行元」に入れると、表紙に自社名が出ます。' });
    gaps.push({ lv: 'later', t: '実際に運んだ量・予定どおり着いたか', how: 'まだ記録する欄がありません（段階 3 で作る予定）。' });
    gaps.push({ lv: 'later', t: '会社紹介（自社の強み・サービス一覧）', how: 'まだ記録する欄がありません（段階 3 で作る予定）。' });
    gaps.push({ lv: 'later', t: '年間の物量・ほかに使っている業者・決める人・困りごと', how: 'まだ記録する欄がありません。下の「次に聞くこと」で商談のときに聞いてください。' });

    // 次に聞くこと（社内版）
    const ask = [];
    if (d.rec && !det.mainGoods) ask.push('主な商品（メイン商材）は何か');
    if (d.rec && !det.destCountry) ask.push('よく送る国・よく輸入する国はどこか');
    ask.push('1 年でどれくらいの量を運ぶか（本数・重さ・回数）');
    ask.push('ほかに使っているフォワーダー・業者はあるか、選ぶときに何を重く見るか');
    ask.push('見積を決めるのは誰か（ご担当者の上の方・購買の方など）');
    ask.push('いま困っていること（遅れ・費用・書類の手間など）');
    pend.slice(0, 3).forEach(c => ask.push(`「${c.name}」の結果（${ymd(c.sentAt || c.ts)} に提示）`));

    return {
      name: d.canon || name, raw: d.raw, card: d, prof: p, det, contacts,
      total: live.length, from: times.length ? Math.min(...times) : 0, to: times.length ? Math.max(...times) : 0,
      months, routes: tally(live, c => c.pol && c.pod ? c.pol + ' → ' + c.pod : '').slice(0, 5), modes: tally(live, c => c.mode).slice(0, 4), dirs,
      cargo: tally(live, c => c.cargo).slice(0, 6), items: p ? p.items.map(i => ({ label: i.label, cases: i.cases })) : [],
      used: usedList, propose, shareN: sh.n, price: priceMoves(cases),
      resp: p ? p.resp : null, respN: p ? p.respN : 0, pend, lostNoReason, gaps, ask,
      issuer: issuerName(), today: Date.now(),
    };
  }

  // ---- 資料の HTML（画面の下書きと印刷で同じものを使う） ----
  const sec = (title, body) => body ? `<section class="sk-sec"><h2>${title}</h2>${body}</section>` : '';
  const bars = months => {
    const max = Math.max(1, ...months.map(m => m.n));
    return '<div class="sk-bars" role="img" aria-label="月ごとのご依頼件数">' + months.map(m => `<div class="sk-bar"><span class="sk-bar-n">${m.n || ''}</span><i style="height:${Math.round(m.n / max * 100)}%"></i><span class="sk-bar-l">${m.label}</span></div>`).join('') + '</div>';
  };
  const chips = list => list.map(x => `<span class="sk-chip">${esc(x.label)}<small>${x.n}</small></span>`).join('');
  const newsFor = (kind) => {
    if (_news.state === 'loading' || _news.state === 'idle') return '<p class="sk-muted">ニュースを読み込んでいます…</p>';
    // お客様に渡す版は「港・国」で選んだ記事だけ（社名で選んだ記事は社内向け）
    const items = _news.items.filter(x => kind === 'int' || !/社名/.test(x.why)).slice(0, kind === 'int' ? 6 : 4);
    if (!items.length) return '';
    return '<ul class="sk-news">' + items.map(x => {
      const a = x.a, sum = String(a.summary || '').slice(0, 110);
      return `<li><b>${esc(a.title)}</b><span class="sk-muted">${esc(String(a.pub_date || '').replace(/-/g, '/'))}${kind === 'int' ? '・' + esc(x.why) : ''}</span>${sum ? `<p>${esc(sum)}${String(a.summary || '').length > 110 ? '…' : ''}</p>` : ''}${kind === 'int' && a.sales_angle ? `<p class="sk-angle">💬 ${esc(a.sales_angle)}</p>` : ''}</li>`;
    }).join('') + '</ul>';
  };

  function custDoc(m) {
    const on = pagesOn();
    const person = m.contacts[0] ? esc(m.contacts[0].name) + ' 様' : '';
    let h = `<header class="sk-cover"><div class="sk-kicker">お取引のまとめとご提案</div><h1>${esc(m.name)} 御中</h1>` +
      (person ? `<div class="sk-to">${person}</div>` : '') +
      `<div class="sk-meta">${ymd(m.today)}${m.issuer ? '　' + esc(m.issuer) : ''}</div></header>`;
    if (on.deal && m.total) {
      h += sec('これまでのお取引',
        `<p>${ymd(m.from)} から ${ymd(m.to)} までに、<b>${m.total} 件</b>のお見積りのご依頼をいただきました。いつもありがとうございます。</p>` +
        bars(m.months) +
        `<table class="sk-kv">` +
        (m.routes.length ? `<tr><th>よくご利用のルート</th><td>${chips(m.routes)}</td></tr>` : '') +
        (m.modes.length ? `<tr><th>輸送のかたち</th><td>${chips(m.modes)}</td></tr>` : '') +
        (m.dirs.length ? `<tr><th>輸出・輸入</th><td>${chips(m.dirs)}</td></tr>` : '') +
        (m.cargo.length ? `<tr><th>お運びした品目</th><td>${chips(m.cargo)}</td></tr>` : '') +
        (m.used.length ? `<tr><th>ご利用のサービス</th><td>${m.used.map(u => `<span class="sk-chip">${esc(u)}</span>`).join('')}</td></tr>` : '') +
        `</table>`);
    }
    if (on.price) {
      const rs = m.price.filter(r => r.items.length);
      if (rs.length) h += sec('料金の動き', '<p class="sk-muted">同じルートで、いちばん前のお見積りと、いちばん新しいお見積りの単価を比べました。</p>' + rs.map(r =>
        `<h3>${esc(r.route)} <small>${ymd(r.fromAt)} → ${ymd(r.toAt)}（${r.n} 件）</small></h3><table class="sk-tbl"><thead><tr><th>項目</th><th>単位</th><th class="n">前</th><th class="n">いま</th><th class="n">変化</th></tr></thead><tbody>` +
        r.items.map(it => { const df = it.to - it.from, rt = it.from ? df / it.from * 100 : null; return `<tr><td>${esc(it.nm)}</td><td>${esc(it.ccy)}${it.un ? ' / ' + esc(it.un) : ''}</td><td class="n">${fmt(it.from)}</td><td class="n">${fmt(it.to)}</td><td class="n ${df > 0 ? 'up' : df < 0 ? 'down' : ''}">${df === 0 ? '±0' : (df > 0 ? '▲ ' : '▼ ') + fmt(Math.abs(df)) + (rt != null ? `（${rt > 0 ? '+' : ''}${rt.toFixed(1)}%）` : '')}</td></tr>`; }).join('') + '</tbody></table>').join(''));
    }
    if (on.news) { const nb = newsFor('cust'); if (nb) h += sec('最近の動き', '<p class="sk-muted">よくご利用の港・国に関係する、業界のニュースです。</p>' + nb); }
    if (on.propose && m.propose.length) {
      h += sec('次のご提案', '<ul class="sk-prop">' + m.propose.map(x => `<li><b>${esc(x.label)}</b><p>${esc(x.text)}</p></li>`).join('') + '</ul>');
    }
    if (on.speed && m.resp != null && m.respN >= 3 && m.resp <= RESP_SHOW_DAYS) {
      h += sec('お返事の速さ', `<p>ご依頼をいただいてから最初のお見積りまで、<b>${m.resp === 0 ? '当日' : m.resp + ' 日'}</b>でお返事しています（${m.respN} 件のまん中の値）。</p>`);
    }
    const note = noteOf(m.name);
    if (on.note && note) h += sec('担当者からのひとこと', `<p class="sk-note">${esc(note).replace(/\n/g, '<br>')}</p>`);
    return h;
  }

  function intDoc(m) {
    const p = m.prof, card = m.card;
    let h = `<header class="sk-cover is-int"><div class="sk-kicker">社内用・持ち出し禁止　商談の準備</div><h1>${esc(m.name)}</h1><div class="sk-meta">${ymd(m.today)} 作成</div></header>`;
    if (p && p.total) {
      const st = p.sent || { n: 0, won: 0, lost: 0 };
      h += sec('数字', '<div class="sk-tiles">' + [
        ['案件', m.total + ' 件', ymd(m.from) + '〜'],
        ['受注率', p.rate == null ? '—' : p.rate + '%', `${st.won}/${st.n} 件${p.overall != null ? '・全体 ' + p.overall + '%' : ''}`],
        ['平均粗利率（受注）', pct(p.marginWon), p.overallMarginWon != null ? '全体 ' + pct(p.overallMarginWon) : ''],
        ['回答の速さ', p.resp == null ? '—' : (p.resp === 0 ? '当日' : p.resp + ' 日'), p.respN ? p.respN + ' 件のまん中' : '記録なし'],
        ['結果待ち', m.pend.length + ' 件', ''],
        ['最後の受注', ymd(p.lastWon), ''],
      ].map(t => `<div class="sk-tile"><span>${t[0]}</span><b>${t[1]}</b><small>${esc(t[2])}</small></div>`).join('') + '</div>');
    }
    const fs = (card.findings || []);
    if (fs.length) h += sec('気づき', '<ul class="sk-find">' + fs.map(f => `<li class="is-${f.lv}"><b>${f.lv === 'warn' ? '⚠ ' : f.lv === 'good' ? '◎ ' : 'ℹ '}${esc(f.t)}</b> ${esc(f.why)}</li>`).join('') + '</ul>');
    if (m.pend.length) h += sec('結果待ちの見積', '<table class="sk-tbl"><thead><tr><th>見積</th><th>状態</th><th>提示した日</th><th class="n">たった日数</th></tr></thead><tbody>' +
      m.pend.slice(0, 10).map(c => { const t = c.sentAt || c.ts; return `<tr><td>${esc(c.name)}</td><td>${esc(c.status)}</td><td>${ymd(t)}</td><td class="n">${t ? Math.floor((m.today - t) / DAY) : '—'}</td></tr>`; }).join('') + '</tbody></table>' +
      (m.pend.length > 10 ? `<p class="sk-muted">ほか ${m.pend.length - 10} 件</p>` : ''));
    if (p && p.lost && p.lost.length) h += sec('失注・辞退の理由', chips(p.lost));
    if (card.rules && card.rules.length) {
      const LV = window.CR_LEVELS || {};
      h += sec('取引ルール', '<ul class="sk-list">' + card.rules.map(r => `<li><span class="sk-lv">${esc(((LV[r.level] || {}).icon || '') + ' ' + ((LV[r.level] || {}).label || ''))}</span>${esc(r.body)}</li>`).join('') + '</ul>');
    }
    if (m.routes.length || m.cargo.length) h += sec('取引の中身', '<table class="sk-kv">' +
      (m.routes.length ? `<tr><th>ルート</th><td>${chips(m.routes)}</td></tr>` : '') +
      (m.modes.length ? `<tr><th>輸送モード</th><td>${chips(m.modes)}</td></tr>` : '') +
      (m.cargo.length ? `<tr><th>品名</th><td>${chips(m.cargo)}</td></tr>` : '') +
      (m.used.length ? `<tr><th>使っているサービス</th><td>${m.used.map(u => `<span class="sk-chip">${esc(u)}</span>`).join('')}</td></tr>` : '') + '</table>');
    const nb = newsFor('int'); if (nb) h += sec('話題にできるニュース', nb);
    if (m.propose.length) h += sec('ご提案の候補', '<ul class="sk-list">' + m.propose.map(x => `<li><b>${esc(x.label)}</b>　チーム全体の見積の ${Math.round(x.share * 100)}% で使われているが、このお客様はまだ使っていない</li>`).join('') + '</ul>');
    h += sec('次に聞くこと', '<ul class="sk-ask">' + m.ask.map(a => `<li>□ ${esc(a)}</li>`).join('') + '</ul>');
    return h;
  }

  function docHtml(m, kind) { return `<article class="sk-doc${kind === 'int' ? ' is-int' : ''}">${kind === 'int' ? intDoc(m) : custDoc(m)}</article>`; }

  // 資料の見た目（画面の下書きと印刷で共通。画面では #skModal の中だけに効くよう、読み込むときに前に付ける）
  const DOC_CSS = `
.sk-doc{font-family:"BIZ UDPGothic","Hiragino Sans","Yu Gothic UI","Meiryo",sans-serif;color:#1f2937;font-size:13px;line-height:1.7;background:#fff}
.sk-doc h1{font-size:24px;margin:6px 0 2px;line-height:1.3}
.sk-doc h2{font-size:16px;margin:0 0 8px;padding:0 0 4px;border-bottom:2px solid #1e4e79;color:#1e4e79}
.sk-doc h3{font-size:13px;margin:12px 0 4px}
.sk-doc h3 small{font-weight:400;color:#6b7280;margin-left:6px}
.sk-doc p{margin:4px 0}
.sk-cover{border-left:6px solid #1e4e79;padding:6px 0 6px 14px;margin:0 0 22px}
.sk-cover.is-int{border-left-color:#b45309}
.sk-kicker{font-size:12px;color:#6b7280;letter-spacing:.06em}
.sk-to{font-size:14px}
.sk-meta{font-size:12px;color:#6b7280;margin-top:4px}
.sk-sec{margin:0 0 20px;break-inside:avoid}
.sk-muted{color:#6b7280;font-size:12px}
.sk-chip{display:inline-block;margin:2px 6px 2px 0;padding:1px 8px;border:1px solid #cbd5e1;border-radius:999px;font-size:12px;white-space:nowrap}
.sk-chip small{margin-left:5px;color:#6b7280}
.sk-kv{border-collapse:collapse;width:100%;margin-top:8px}
.sk-kv th{width:9.5em;text-align:left;vertical-align:top;font-weight:600;color:#374151;padding:5px 8px 5px 0;font-size:12px;white-space:nowrap}
.sk-kv td{padding:4px 0}
.sk-tbl{border-collapse:collapse;width:100%;font-size:12px}
.sk-tbl th,.sk-tbl td{border-bottom:1px solid #e5e7eb;padding:5px 6px;text-align:left}
.sk-tbl th{background:#f3f6fa;font-weight:600}
.sk-tbl .n{text-align:right;white-space:nowrap}
.sk-tbl .up{color:#b91c1c}.sk-tbl .down{color:#047857}
.sk-bars{display:flex;align-items:flex-end;gap:6px;height:120px;margin:10px 0 4px;padding:0 2px;border-bottom:1px solid #cbd5e1}
.sk-bar{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;position:relative;padding-bottom:18px}
.sk-bar i{display:block;width:70%;background:#1e4e79;border-radius:3px 3px 0 0;min-height:0}
.sk-bar-n{font-size:11px;color:#374151}
.sk-bar-l{position:absolute;bottom:0;font-size:10px;color:#6b7280;white-space:nowrap}
.sk-news,.sk-prop,.sk-list,.sk-find,.sk-ask{list-style:none;margin:0;padding:0}
.sk-news li,.sk-prop li{padding:6px 0;border-bottom:1px solid #eef2f7}
.sk-news li b,.sk-prop li b{display:block}
.sk-news .sk-muted{display:block}
.sk-angle{color:#92400e;font-size:12px}
.sk-list li,.sk-find li,.sk-ask li{padding:3px 0}
.sk-lv{display:inline-block;min-width:6em;font-size:12px;color:#6b7280}
.sk-find .is-warn b{color:#b45309}.sk-find .is-good b{color:#047857}
.sk-tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.sk-tile{border:1px solid #e5e7eb;border-radius:8px;padding:8px 10px}
.sk-tile span{display:block;font-size:11px;color:#6b7280}.sk-tile b{display:block;font-size:18px}.sk-tile small{color:#6b7280;font-size:11px}
.sk-note{white-space:normal;padding:8px 12px;background:#f8fafc;border-radius:8px}
`;
  const PRINT_CSS = `@page{size:A4 portrait;margin:14mm 14mm}html,body{margin:0;background:#fff}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}.sk-doc{font-size:12px}`;

  // ---- 画面 ----
  function ensureCss() {
    if (document.getElementById('skDocCss')) return;
    const st = document.createElement('style'); st.id = 'skDocCss';
    // 画面では #skPaper の中だけに効かせる
    st.textContent = DOC_CSS.replace(/(^|\})\s*([^{}]+)\{/g, (all, br, sel) => br + sel.split(',').map(s => '#skPaper ' + s.trim()).join(',') + '{');
    document.head.appendChild(st);
  }
  function ensure() {
    let m = document.getElementById('skModal'); if (m) return m;
    ensureCss();
    m = document.createElement('div'); m.id = 'skModal'; m.className = 'sk-overlay'; m.hidden = true;
    m.innerHTML = '<div class="sk-box" role="dialog" aria-modal="true" aria-labelledby="skTitle" tabindex="-1">' +
      '<div class="sk-top"><div class="sk-top-l"><b id="skTitle">📄 営業資料</b><span id="skSub" class="sk-sub"></span></div>' +
      '<div class="sk-seg" role="tablist"><button type="button" role="tab" data-sk="kind" data-kind="cust">お客様に渡す版</button><button type="button" role="tab" data-sk="kind" data-kind="int">社内の商談準備版</button></div>' +
      '<div class="sk-top-r"><button type="button" class="sk-btn is-pri" data-sk="print" id="skPrintBtn">🖨️ PDF にする</button><button type="button" class="sk-x" data-sk="close" title="閉じる（Esc）" aria-label="閉じる">✕</button></div></div>' +
      '<div class="sk-main"><div class="sk-stage"><div id="skPaper" class="sk-paper"></div></div><aside id="skSide" class="sk-side"></aside></div></div>';
    m.addEventListener('click', e => {
      if (e.target === m) return close();
      const b = e.target.closest('[data-sk]'); if (!b) return;
      const k = b.dataset.sk;
      if (k === 'close') close();
      else if (k === 'kind') { _kind = b.dataset.kind; render(); }
      else if (k === 'print') print();
      else if (k === 'card') { const n = _name; close(); if (typeof window.customerCardOpen === 'function') window.customerCardOpen(n); }
    });
    m.addEventListener('change', e => {
      const t = e.target;
      if (t.matches('[data-sk-page]')) { const on = pagesOn(); on[t.dataset.skPage] = t.checked; lsSet(PAGES_KEY, on); renderPaper(); }
    });
    m.addEventListener('input', e => {
      if (e.target.id === 'skNote') { setNote(model(_name).name, e.target.value.trim()); renderPaper(); }
    });
    document.body.appendChild(m);
    return m;
  }

  let _model = null;
  function renderPaper() {
    const paper = document.getElementById('skPaper'); if (!paper) return;
    _model = model(_name);
    paper.innerHTML = _model ? docHtml(_model, _kind) : '<p>お客様名がありません。</p>';
  }
  function render() {
    const m = document.getElementById('skModal'); if (!m) return;
    renderPaper();
    const md = _model; if (!md) return;
    document.getElementById('skSub').textContent = md.name;
    m.querySelectorAll('[data-sk="kind"]').forEach(b => { const on = b.dataset.kind === _kind; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    const on = pagesOn();
    let s = '';
    if (_kind === 'cust') {
      s += '<section class="sk-side-sec"><h4>載せるページ</h4>' + PAGES.map(([k, l]) => `<label class="sk-ck"><input type="checkbox" data-sk-page="${k}"${on[k] ? ' checked' : ''}> ${l}</label>`).join('') +
        '<p class="sk-hint">データが無いページは、チェックしていても出ません。利益・受注率・社内メモ・取引ルールは、この版には出しません。</p></section>';
      s += `<section class="sk-side-sec"><h4>担当者からのひとこと</h4><textarea id="skNote" rows="4" placeholder="例）来年の出荷計画が決まりましたら、早めにご相談ください。" data-mg-ignore>${esc(noteOf(md.name))}</textarea><p class="sk-hint">このお客様の分として、この端末に残ります。</p></section>`;
    }
    const need = md.gaps.filter(g => g.lv === 'need'), later = md.gaps.filter(g => g.lv === 'later');
    s += '<section class="sk-side-sec sk-gaps"><h4>⚠ この資料に足りないデータ</h4>' +
      (need.length ? '<ul>' + need.map(g => `<li><b>${esc(g.t)}</b><span>${esc(g.how)}</span></li>`).join('') + '</ul>' : '<p class="sk-hint">いま入れられるデータはそろっています。</p>') +
      '<h5>まだ記録する場所が無いもの</h5><ul class="is-later">' + later.map(g => `<li><b>${esc(g.t)}</b><span>${esc(g.how)}</span></li>`).join('') + '</ul>' +
      (typeof window.customerCardOpen === 'function' ? '<button type="button" class="sk-btn" data-sk="card">🪪 お客様カードへ戻る</button>' : '') + '</section>';
    document.getElementById('skSide').innerHTML = s;
  }

  function loadNews(name) {
    const IN = window.industryNews;
    if (!IN || typeof IN.topicsFor !== 'function') { _news = { name, state: 'none', items: [] }; return; }
    _news = { name, state: 'loading', items: [] };
    Promise.resolve(IN.topicsFor(name, { days: 90, limit: 8 })).then(r => {
      if (_news.name !== name) return;
      _news = { name, state: (r && r.state) || 'error', items: (r && r.items) || [] };
      const m = document.getElementById('skModal'); if (m && !m.hidden && _name === name) renderPaper();
    }).catch(() => { if (_news.name === name) { _news = { name, state: 'error', items: [] }; renderPaper(); } });
  }

  function onKey(e) {
    if (e.key !== 'Escape') return;
    const m = document.getElementById('skModal');
    if (!m || m.hidden || document.querySelector('.confirm-overlay, .ui-confirm-overlay')) return;
    e.preventDefault(); e.stopPropagation(); close();
  }
  function open(name, kind) {
    const n = String(name || '').trim(); if (!n) return;
    if (kind) _kind = kind; else if (n !== _name) _kind = 'cust';   // ほかのお客様を開いたら、お客様に渡す版から
    _name = n;
    const m = ensure();
    if (m.hidden) _lastFocus = document.activeElement;
    m.hidden = false; document.body.classList.add('sk-open');
    if (_news.name !== n) loadNews(n);
    render();
    const box = m.querySelector('.sk-box'); if (box) box.focus({ preventScroll: true });
    document.addEventListener('keydown', onKey, true);
  }
  function close() {
    const m = document.getElementById('skModal'); if (!m || m.hidden) return;
    m.hidden = true; document.body.classList.remove('sk-open');
    document.removeEventListener('keydown', onKey, true);
    if (_lastFocus && typeof _lastFocus.focus === 'function' && document.contains(_lastFocus)) { try { _lastFocus.focus({ preventScroll: true }); } catch (e) { /* 無視 */ } }
  }

  // 資料だけの HTML 文書（印刷・試験用）
  function fullHtml(m, kind) {
    const title = (kind === 'int' ? '商談準備_' : '営業資料_') + m.name + '_' + ymdIso(m.today);
    return `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${DOC_CSS}${PRINT_CSS}</style></head><body>${docHtml(m, kind)}</body></html>`;
  }
  function print() {
    const m = model(_name); if (!m) return;
    const old = document.getElementById('skPrintFrame'); if (old) old.remove();
    const f = document.createElement('iframe'); f.id = 'skPrintFrame'; f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(f);
    const doc = f.contentDocument; doc.open(); doc.write(fullHtml(m, _kind)); doc.close();
    const go = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { /* 無視 */ } };
    if (window.__skNoPrint) return;   // 試験では印刷の窓を出さない
    setTimeout(go, 200);
    setTimeout(() => { if (f.parentNode) f.remove(); }, 120000);
  }

  window.salesKitOpen = open;
  window.salesKitClose = close;
  window.salesKitModel = model;
  window.salesKitDocHtml = (name, kind) => { const m = model(name); return m ? fullHtml(m, kind || 'cust') : ''; };
  window.salesKitPrint = print;
})();
