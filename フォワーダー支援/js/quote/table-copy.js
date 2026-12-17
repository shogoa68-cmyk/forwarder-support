// ================================================================
//  明細テーブルをテキストでコピー（2026-12）
//  見積もりテーブルの明細を、画面に見えているとおり（仕入・乗せ幅・売・小計・粗利つき）にクリップボードへ写す。
//  形は 2 つ：
//    'text' … メール・チャットに貼る文章（サブコン ■／パターン ◆ の見出し・1 行 1 明細・合計）
//    'tsv'  … Excel・スプレッドシートに貼る表（タブ区切り・数字はカンマなし）
//  範囲：全体／1 つのサブコン／1 つのパターン／選んだ行（opts.rows）
//  社内用（仕入・利益を含む）。お客様向けの書類は御見積書（PDF）を使う。保存データは変えない（読むだけ）。
//  入口：window.quoteTableCopy({ format, rows, sv, pt })
// ================================================================
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const v = (id) => { const e = $(id); return e ? e.value : ''; };
  const num = (id) => { const n = parseFloat(String(v(id)).replace(/,/g, '')); return isFinite(n) ? n : 0; };
  const F = n => (typeof window.fmt === 'function' ? window.fmt(n) : (+n || 0).toLocaleString('ja-JP', { maximumFractionDigits: 2 }));
  const raw = n => { const x = Math.round((+n || 0) * 100) / 100; return String(x); };
  const toJ = (a, c) => (c && c !== 'JPY' && typeof window.toJPY === 'function') ? window.toJPY(a, c) : a;
  const minOf = (amt, id, side) => (typeof window.applyRowMin === 'function' ? window.applyRowMin(amt, id, side) : amt);
  const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const norm = s => (typeof window.subconNormKey === 'function' ? window.subconNormKey(s || '') : String(s || '').trim().toLowerCase());
  const isData = tr => tr && !tr.dataset.virtual && !tr.dataset.type && (tr.id || '').indexOf('row-') === 0;
  const NOSV = '（サブコン未設定）';

  function catLabel(c) {
    try { const f = (window.CATEGORIES || (typeof CATEGORIES !== 'undefined' ? CATEGORIES : [])).find(x => x.value === c); return f ? f.label.replace(/^[^\wぁ-んァ-ン一-龥A-Za-z]+\s*/, '') : ''; } catch (e) { return ''; }
  }

  // 行の状態（画面の札と同じ考え方）
  function flagsOf(tr, id) {
    const f = [];
    const ds = tr.dataset;
    if (ds.excluded === '1') f.push('見積書から外したグループ');
    if (ds.outRange === '1') {
      const r = ds.outReason || 'period';
      if (r === 'incoterms') f.push('貿易条件外');
      else if (r === 'condition') f.push('表示条件外');
      else if (r === 'container') f.push('コンテナ 0 本');
      else if (r === 'route') f.push('航路を採用していない');
      else { const a = v('vf-' + id), b = v('vt-' + id); f.push('期間外' + (a || b ? '（' + [a, b].map(d => d ? d.slice(5).replace('-', '/') : '').join('〜') + '）' : '')); }
    }
    if (ds.hideQuote === '1') f.push('見積書に出さない');
    if (ds.pending === '1') f.push('要調査');
    if (ds.profitShare === '1') f.push('PROFIT SHARE');
    if (ds.actual === '1') f.push('実費');
    if (ds.cond === '1') f.push('発生時のみ');
    if (ds.refInfo === '1') f.push('参考');
    if (ds.estimate === '1') f.push('概算');
    if (v('zc-' + id) === '1') f.push('あえて¥0');
    return f;
  }
  // 合計・小計に数える行か（_updateGroupSums と同じ）
  const counts = tr => !(tr.dataset.excluded === '1' || tr.dataset.hideQuote === '1' || tr.dataset.outRange === '1'
    || tr.dataset.actual === '1' || tr.dataset.profitShare === '1' || tr.dataset.cond === '1' || tr.dataset.refInfo === '1');

  function readRow(tr) {
    const id = tr.id.replace('row-', '');
    const pq = num('pq-' + id), bq = num('bq-' + id) || pq, pp = num('pp-' + id), bp = num('bp-' + id), mk = num('mk-' + id);
    const pc = v('pc-' + id) || 'JPY', bc = v('bc-' + id) || 'JPY';
    const cost = minOf(pq * pp, id, 'cost'), bill = minOf(bq * bp, id, 'sell');
    const st = $('st-' + id), pr = $('pr-' + id);
    const stMain = txt(st && st.querySelector('.st-main')), stJpy = txt(st && st.querySelector('.st-sub.jpy'));
    const prMain = txt(pr && pr.querySelector('.pr-main')), prRate = txt(pr && pr.querySelector('.pr-rate'));
    const billJ = Math.ceil(toJ(bill, bc)), costJ = Math.ceil(toJ(cost, pc));
    return {
      tr, id, name: v('nm-' + id).trim().replace(/^[*＊]+\s*/, ''),   // 品名の頭の「*」は課税の印（画面用）なので外し、課税は別の印で示す
      cat: v('cat-' + id), sv: v('sv-' + id).trim(), pt: v('pt-' + id).trim(),
      pq, un: v('un-' + id).trim(), pc, pp, ppmin: num('ppmin-' + id), mk, bc, bp, bpmin: num('bpmin-' + id), bphi: num('bphi-' + id),
      bill, cost, billJ, costJ, taxed: !!($('tx-' + id) || {}).checked, note: v('nt-' + id).trim(),
      stMain, stJpy, prMain, prRate, flags: flagsOf(tr, id), counts: counts(tr),
      actual: tr.dataset.actual === '1', noProfit: tr.dataset.noProfit === '1',
    };
  }

  // 表を上から読んで、サブコン → パターン → 明細（リマーク行も）にまとめる
  function collect(filter) {
    const out = [];   // [{sv, role, excluded, pts:[{pt, items:[]}]}]
    let role = '', hdrExcluded = false, last = null;
    const body = $('tableBody'); if (!body) return out;
    [...body.querySelectorAll('tr')].forEach(tr => {
      if (tr.classList.contains('subcon-group-header')) { role = txt(tr.querySelector('.sv-hdr-role')); hdrExcluded = tr.classList.contains('is-excluded'); return; }
      if (tr.dataset.virtual) return;
      let item = null, sv, pt;
      if (isData(tr)) {
        if (filter && !filter(tr)) { last = null; return; }
        item = readRow(tr); sv = item.sv; pt = item.pt;
      } else if (tr.dataset.type === 'remark' && last) {
        const t = (tr.querySelector('.remark-row-input') || {}).value || '';
        if (!t.trim()) return;
        item = { remark: t.trim(), internal: tr.dataset.internal === '1' }; sv = last.sv; pt = last.pt;
      } else return;
      let g = out[out.length - 1];
      if (!g || norm(g.sv) !== norm(sv)) { g = { sv, role, excluded: hdrExcluded, pts: [] }; out.push(g); }
      let p = g.pts[g.pts.length - 1];
      if (!p || p.pt !== pt) { p = { pt, items: [] }; g.pts.push(p); }
      p.items.push(item);
      if (!item.remark) last = item;
    });
    return out;
  }

  const sumOf = items => {
    let s = 0, c = 0, mixed = false;
    items.forEach(r => { if (r.remark || !r.counts) return; s += r.billJ; c += r.costJ; if (r.bc !== 'JPY' || r.pc !== 'JPY') mixed = true; });
    return { s, c, mixed };
  };
  const sumText = (o, withCost) => {
    if (!Math.round(o.s) && !Math.round(o.c)) return '';
    const mk = o.mixed ? '※' : '';
    const m = o.s ? '粗利 ' + ((o.s - o.c) / o.s * 100).toFixed(1) + '%' : '';
    return '売 ¥' + F(Math.round(o.s)) + mk + (withCost ? '・仕入 ¥' + F(Math.round(o.c)) + mk : '') + (m ? '・' + m : '');
  };

  function priceText(ccy, p, min) { return ccy + ' ' + F(p) + (min > 0 ? '（MIN ' + F(min) + '）' : ''); }

  function lineOf(r) {
    if (r.remark) return '    ' + (r.internal ? '🔒 社内メモ：' : '💬 ') + r.remark.replace(/\n+/g, ' ');
    const parts = [];
    parts.push((r.name || '（品名なし）') + (r.taxed ? '＊' : ''));
    parts.push(F(r.pq) + (r.un ? ' × ' + r.un : ''));
    if (r.actual) parts.push('実費');
    else {
      parts.push('仕入 ' + priceText(r.pc, r.pp, r.ppmin) + ' ＋' + F(r.mk) + ' → 売 ' + priceText(r.bc, r.bp, r.bpmin) + (r.bphi > r.bp ? '〜' + F(r.bphi) : ''));
      if (r.stMain && r.stMain !== '—') parts.push('小計 ' + (r.bc !== 'JPY' ? r.bc + ' ' : '') + r.stMain + (r.stJpy ? ' ' + r.stJpy : ''));
      if (r.prMain && r.prMain !== '—') parts.push('粗利 ' + r.prMain + (r.prRate ? '（' + r.prRate.replace(/^粗利\s*/, '') + '）' : ''));
    }
    let s = '  ・' + parts.join('　');
    if (r.flags.length) s += '　［' + r.flags.join('・') + '］';
    if (r.note) s += '　※' + r.note.replace(/\n+/g, ' ');
    return s;
  }

  function headerLines(scopeLabel) {
    const ref = v('qf-ref').trim();
    const nm = v('qf-case-name').trim() || (v('qf-memo').split('\n')[0] || '').trim();
    const cust = v('qf-customer').trim();
    const L = ['【明細' + (scopeLabel ? '：' + scopeLabel : '') + '】' + [ref, nm].filter(Boolean).join(' / ')];
    if (cust) L.push('お客様：' + cust);
    const d = new Date(); const ds = d.getFullYear() + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0');
    L.push('（' + ds + ' 時点・社内用：仕入と利益を含みます）');
    return L;
  }

  function buildText(groups, scopeLabel) {
    const L = headerLines(scopeLabel);
    const all = [];
    groups.forEach(g => {
      const items = g.pts.flatMap(p => p.items);
      all.push(...items);
      L.push('');
      const st = sumText(sumOf(items), true);
      L.push('■ ' + (g.sv || NOSV) + (g.role ? '（' + g.role + '）' : '') + (g.excluded ? '［見積書から外しています］' : '') + (st ? '　' + st : ''));
      const multi = g.pts.length > 1 || g.pts.some(p => p.pt);
      g.pts.forEach(p => {
        if (multi) {
          const n = p.items.filter(x => !x.remark).length;
          const ps = sumText(sumOf(p.items), false);
          L.push(' ◆ ' + (p.pt || 'パターンなし') + '（' + n + '行）' + (ps ? '　' + ps : ''));
        }
        p.items.forEach(r => L.push(lineOf(r)));
      });
    });
    const tot = sumOf(all);
    L.push('');
    L.push('─────');
    const t = sumText(tot, true);
    L.push('合計（JPY 換算）：' + (t || '—'));
    if (all.some(r => !r.remark && r.taxed)) L.push('＊＝課税');
    if (tot.mixed) L.push('※ 外貨は換算レートで円にして合算');
    if (all.some(r => !r.remark && !r.counts)) L.push('［ ］の札が付いた行（期間外・見積書に出さない など）は合計に入れていません');
    return L.join('\n');
  }

  function buildTsv(groups, scopeLabel) {
    const H = ['サブコン', 'パターン', 'カテゴリ', '項目名', '数量', '単位', '仕入通貨', '仕入単価', '仕入MIN', '乗せ幅', '売通貨', '売単価', '売MIN', '小計', '小計（円換算）', '仕入（円換算）', '粗利（円換算）', '粗利率', '課税', '状態', '備考'];
    const L = headerLines(scopeLabel).map(s => s.replace(/\t/g, ' '));
    L.push('');
    L.push(H.join('\t'));
    const clean = s => String(s == null ? '' : s).replace(/[\t\r\n]+/g, ' ');
    const all = [];
    groups.forEach(g => g.pts.forEach(p => p.items.forEach(r => {
      all.push(r);
      if (r.remark) { L.push([g.sv || NOSV, p.pt, '', (r.internal ? '🔒 社内メモ：' : '💬 リマーク：') + r.remark].map(clean).join('\t')); return; }
      const pr = r.billJ - r.costJ;
      const rate = r.billJ > 0 ? (pr / r.billJ * 100).toFixed(1) + '%' : '';
      L.push([g.sv || NOSV, p.pt, catLabel(r.cat), r.name, raw(r.pq), r.un, r.pc, r.actual ? '実費' : raw(r.pp), r.ppmin > 0 ? raw(r.ppmin) : '', r.actual ? '' : raw(r.mk),
        r.bc, r.actual ? '実費' : raw(r.bp) + (r.bphi > r.bp ? '〜' + raw(r.bphi) : ''), r.bpmin > 0 ? raw(r.bpmin) : '', r.actual ? '' : raw(r.bill), r.actual ? '' : String(r.billJ), r.actual ? '' : String(r.costJ),
        r.actual || r.noProfit ? '' : String(pr), r.actual || r.noProfit ? '' : rate, r.taxed ? '課税' : '', r.flags.join('・'), r.note].map(clean).join('\t'));
    })));
    const tot = sumOf(all);
    const row = H.map(() => '');
    row[3] = '合計（JPY 換算・状態の札が付いた行は除く）'; row[14] = String(Math.round(tot.s)); row[15] = String(Math.round(tot.c)); row[16] = String(Math.round(tot.s - tot.c));
    row[17] = tot.s ? ((tot.s - tot.c) / tot.s * 100).toFixed(1) + '%' : '';
    L.push(row.join('\t'));
    return L.join('\n');
  }

  function writeClip(text) {
    const fallback = () => {
      const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0'; document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e) {} ta.remove(); return ok;
    };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(() => true, () => fallback());
    return Promise.resolve(fallback());
  }

  // opts: { format:'text'|'tsv', rows:[tr], sv:'名前', pt:'名前'（sv と一緒に）, label:'範囲の名前' }
  function quoteTableCopy(opts) {
    opts = opts || {};
    const fmtK = opts.format === 'tsv' ? 'tsv' : 'text';
    let filter = null, label = opts.label || '';
    if (opts.rows) { const set = new Set(opts.rows); filter = tr => set.has(tr); if (!label) label = '選んだ ' + opts.rows.length + ' 行'; }
    else if (opts.sv != null) {
      const k = norm(opts.sv), hasPt = opts.pt != null;
      filter = tr => { const id = tr.id.replace('row-', ''); return norm(v('sv-' + id)) === k && (!hasPt || v('pt-' + id).trim() === opts.pt); };
      if (!label) label = (opts.sv || NOSV) + (hasPt ? ' ／ ' + (opts.pt || 'パターンなし') : '');
    }
    const groups = collect(filter);
    const n = groups.reduce((a, g) => a + g.pts.reduce((b, p) => b + p.items.filter(x => !x.remark).length, 0), 0);
    const toast = (m, t) => { try { (window.quoteShowToast || function () {})(m, t || 'success'); } catch (e) {} };
    if (!n) { toast('コピーする明細がありません', 'info'); return Promise.resolve(''); }
    const text = fmtK === 'tsv' ? buildTsv(groups, label) : buildText(groups, label);
    return writeClip(text).then(ok => {
      if (ok === false) { toast('⚠️ コピーできませんでした', 'error'); return text; }
      toast(fmtK === 'tsv'
        ? '📊 明細 ' + n + ' 行を表の形でコピーしました（Excel・スプレッドシートに貼り付けできます）'
        : '📋 明細 ' + n + ' 行をテキストでコピーしました（仕入・利益を含む社内用です）');
      return text;
    });
  }

  window.quoteTableCopy = quoteTableCopy;
  window.quoteTableCopyText = (opts) => { opts = opts || {}; const g = collect(opts.filter || null); return opts.format === 'tsv' ? buildTsv(g, opts.label || '') : buildText(g, opts.label || ''); };
})();
