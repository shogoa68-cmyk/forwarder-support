// 🚚 国内陸送の注意点を見積に出す（2026-12・data/road-rules.js）
//   見積の入力（コンテナの種類と本数・荷姿ごとの寸法と重さ・危険品の区分と消防法の類・出発地側／到着地側の ON）から、
//   当てはまる注意点を ③ 貨物・物量の「物量情報」の先頭の帯 #rdhBar に出し、見積書のリマークの例を 1 クリックで入れる。
//   当てはまる条件は TRIG（項目の trig の名前 → 理由の文 or null）。理由は画面に「当てはまった理由」として出す。
//   国内の陸送（出発地側・到着地側が ON で日本側／国内輸送）が無い見積でも、寸法・危険物の注意は出す（お客様の手配の参考）。
//   読むだけ・保存データは変えない（入れた文はふつうのリマークの文として保存される）。SQL 不要。
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFKC').replace(/\s+/g, '');
  const LV_RANK = { must: 0, caution: 1, info: 2 };
  const LV_TXT = { must: '必須', caution: '要注意', info: '参考' };
  const ST = { open: false, sig: '', all: false };
  // 消防法：一緒に積める類の組み合わせ（危険物の規制に関する規則の混載の基準）
  const FIRE_OK = new Set(['1-6', '2-4', '2-5', '3-4', '4-5']);

  function arr(id) { try { const v = JSON.parse(($(id) || {}).value || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function zoneOn(n) { return String(($('cond-zone' + n + '-on') || {}).value) === 'true'; }
  function isJapan(n) {
    const f = window.zscCountryOf;
    const c = typeof f === 'function' ? f(n) : null;
    const code = c && c.code ? String(c.code).toUpperCase() : '';
    return !code || code === 'JP';
  }
  function legs() {
    const out = [];
    const mode = ($('cond-mode') || {}).value || '';
    if (/国内|陸送/.test(mode)) out.push('国内輸送');
    if (zoneOn(1) && isJapan(1)) out.push('出発地側（集荷）');
    if (zoneOn(3) && isJapan(3)) out.push('到着地側（配送）');
    return out;
  }
  function hazEntries() {
    const list = arr('hz-entries-data').slice();
    const v = id => (($(id) || {}).value || '').trim();
    const form = { name: v('hz-name'), un: v('hz-un'), cls: v('hz-class'), fireLaw: v('hz-fire-law') };
    if (form.un || form.cls || form.fireLaw) list.push(form);   // まだ「追加」していない入力欄の値も見る
    return list;
  }

  // 見積の入力をまとめる
  function context() {
    const haz = (($('cond-hazmat') || {}).value || '');
    const conts = (typeof window.getContainerEntries === 'function' ? window.getContainerEntries() : []).filter(e => e.count > 0);
    // 個数が 0・マイナスの行（今回は出さない荷姿）は見ない。空は 1 個（荷姿の合計と同じ数え方・意地悪テスト 2026-12-23）
    const qOk = e => e.qty === '' || e.qty == null || parseInt(e.qty, 10) > 0;
    const pcs = arr('cond-packing-data').filter(e => e && (+e.l || +e.w || +e.h || +e.kg) && qOk(e));
    const n = x => parseFloat(x) || 0;
    let maxH = 0, maxW = 0, maxL = 0, maxKg = 0;
    pcs.forEach(e => {
      const a = n(e.l), b = n(e.w);
      // 幅＝長さと幅の短い方。長さだけで幅が空の行は、幅が分からないので幅の注意に使わない（以前は長さを幅と読んでいた）
      const wd = a > 0 && b > 0 ? Math.min(a, b) : (b > 0 ? b : 0);
      maxH = Math.max(maxH, n(e.h)); maxW = Math.max(maxW, wd); maxL = Math.max(maxL, Math.max(a, b)); maxKg = Math.max(maxKg, n(e.kg));
    });
    const he = hazEntries();
    const fire = [...new Set(he.map(e => (String(e.fireLaw || '').match(/第\s*(\d)\s*類/) || [])[1]).filter(Boolean))].sort();
    let totalKg = 0;
    try { totalKg = n((window.getCargoMetrics && window.getCargoMetrics() || {}).kg); } catch (e) {}
    return {
      legs: legs(), conts, pcs, maxH, maxW, maxL, maxKg, totalKg,
      hazChip: /^危険品/.test(haz), heavyChip: /^重量物/.test(haz),
      he, fire, classes: he.map(e => String(e.cls || '')),
    };
  }
  const cm = v => (v / 100).toFixed(2).replace(/0$/, '') + 'm';
  const kgTxt = v => v >= 1000 ? (v / 1000).toFixed(1).replace(/\.0$/, '') + 't' : Math.round(v) + 'kg';
  const contTxt = list => list.map(e => e.type + '×' + e.count).join('・');

  // 項目の trig ごとの判定：当てはまれば理由の文、当てはまらなければ null
  const TRIG = {
    fcl: c => c.conts.length ? 'コンテナ：' + contTxt(c.conts) : null,
    hc: c => { const l = c.conts.filter(e => /HC|HQ|45/i.test(e.type)); return l.length ? 'コンテナ：' + contTxt(l) : null; },
    c45: c => { const l = c.conts.filter(e => /45/.test(e.type)); return l.length ? 'コンテナ：' + contTxt(l) : null; },
    oog: c => { const l = c.conts.filter(e => /FR|OT|フラット|オープン/i.test(e.type)); return l.length ? 'コンテナ：' + contTxt(l) : null; },
    cntHeavy: c => {
      const cnt = c.conts.reduce((s, e) => s + e.count, 0);
      if (!cnt || !c.totalKg) return null;
      const per = c.totalKg / cnt;
      return per >= 20000 ? '貨物の総重量 ' + kgTxt(c.totalKg) + ' ÷ ' + cnt + ' 本 ＝ 1 本あたり約 ' + kgTxt(per) : null;
    },
    wide: c => c.maxW > 250 ? '荷姿の幅（短い方の辺）' + cm(c.maxW) + '（2.5m 超）' : null,
    tall: c => c.maxH >= 240 && c.maxH < 380 ? '荷姿の高さ ' + cm(c.maxH) + '（荷台の高さ約 1.0〜1.4m を足すと 3.8m を超えるおそれ）' : null,
    tallOver: c => c.maxH >= 380 ? '荷姿の高さ ' + cm(c.maxH) + '（3.8m 以上）' : null,
    long: c => c.maxL >= 900 ? '荷姿の長さ ' + cm(c.maxL) : null,
    heavyPiece: c => c.maxKg >= 10000 ? '1 個の重さ ' + kgTxt(c.maxKg) : null,
    heavyChip: c => c.heavyChip && !c.pcs.length ? '区分が「重量物・大型貨物」で、荷姿の寸法・重さが未入力' : null,
    haz: c => (c.hazChip || c.fire.length) ? '危険品' + (c.fire.length ? '（消防法 第' + c.fire.join('・') + '類）' : '') : null,
    hazNoFire: c => c.hazChip && !c.he.some(e => e.fireLaw) ? '区分が「危険品」で、消防法の類別が未選択' : null,
    fire: c => c.fire.length ? '消防法 第' + c.fire.join('・') + '類' : null,
    fireMix: c => {
      const f = c.fire.map(Number); const bad = [];
      for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++) if (!FIRE_OK.has(f[i] + '-' + f[j])) bad.push('第' + f[i] + '類と第' + f[j] + '類');
      return bad.length ? bad.join('、') + 'は一緒に積めない組み合わせ' : null;
    },
    gas: c => c.classes.some(s => /クラス2/.test(s)) ? 'クラス 2（ガス）' : null,
    poison: c => c.classes.some(s => /クラス6\.1/.test(s)) ? 'クラス 6.1（毒物）' : null,
    explosive: c => c.classes.some(s => /クラス1（/.test(s)) ? 'クラス 1（火薬類）' : null,
    radio: c => c.classes.some(s => /クラス7/.test(s)) ? 'クラス 7（放射性物質）' : null,
    leg: c => c.legs.length ? '国内の陸送：' + c.legs.join('・') : null,
  };

  // 当てはまる項目：[{...rule, why}]
  function targets() {
    const R = window.ROAD_RULES || [];
    const c = context();
    const out = [];
    R.forEach(r => {
      const f = TRIG[r.trig]; if (!f) return;
      let why = null; try { why = f(c); } catch (e) {}
      if (why) out.push(Object.assign({}, r, { why }));
    });
    // 高さは「3.8m 以上」があれば「おそれ」は出さない（同じことを二重に言わない）
    if (out.some(x => x.trig === 'tallOver')) for (let i = out.length - 1; i >= 0; i--) if (out[i].trig === 'tall') out.splice(i, 1);
    out.sort((a, b) => LV_RANK[a.level] - LV_RANK[b.level]);
    return { items: out, ctx: c };
  }

  function remarkText() { return norm(($('remarkTextarea') || {}).value || ''); }
  function inRemark(x, txt) { const r = norm(x.remark || ''); return !!r && txt.indexOf(r) >= 0; }
  function toast(m, t) { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info'); }

  function insert(list) {
    const ta = $('remarkTextarea'); if (!ta) return 0;
    if (typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode()) { toast('閲覧中はリマークに入れられません。編集を始めてから入れてください', 'info'); return 0; }
    const txt = remarkText();
    const add = list.filter(x => x.remark && !inRemark(x, txt));
    if (!add.length) { toast('入れる文がありません（同じ文はすでにリマークにあります）', 'info'); return 0; }
    const cur = ta.value.replace(/\s+$/, '');
    ta.value = (cur ? cur + '\n' : '') + add.map(x => x.remark.trim()).join('\n');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    if (typeof window.syncRemarkChips === 'function') try { window.syncRemarkChips(); } catch (e) {}
    if (typeof window.updateRemarkChar === 'function') try { window.updateRemarkChar(); } catch (e) {}
    toast('📝 リマークに ' + add.length + ' 件を入れました（⑤ リマーク）。内容を確かめてください', 'success');
    render(true);
    return add.length;
  }

  function isOld(d) { const t = Date.parse(d || ''); return isFinite(t) && (Date.now() - t) / 864e5 > 365; }
  function srcHtml(x) {
    return (x.src || []).filter(s => s && /^https:\/\//.test(s.url)).map(s => '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + ' ↗</a>').join(' ');
  }
  function itemHtml(x, i, txt, hit) {
    const has = inRemark(x, txt);
    return '<li class="rdh-it lv-' + esc(x.level) + (hit ? '' : ' is-off') + '">'
      + '<div class="rdh-ih"><span class="rdh-lv">' + esc(hit ? LV_TXT[x.level] : '当てはまらない') + '</span>'
      + '<b>' + esc(x.title) + '</b><span class="rdh-law">' + esc(x.law) + '</span>'
      + (x.confidence === 'low' ? '<span class="rdh-low">要確認</span>' : '') + '</div>'
      + (hit ? '<p class="rdh-why">当てはまった理由：' + esc(x.why) + '</p>' : '')
      + '<p class="rdh-body">' + esc(x.body) + '</p>'
      + (hit && x.remark
        ? '<div class="rdh-rm"><span class="rdh-rm-t">' + esc(x.remark) + '</span>'
          + (has ? '<span class="rdh-in">✓ リマークに入っています</span>'
                 : '<button type="button" class="rdh-btn" data-rdh="ins" data-i="' + i + '">＋ リマークに入れる</button>') + '</div>'
        : '')
      + '<p class="rdh-src">出典：' + srcHtml(x) + '<span>（' + esc(x.checked || '') + ' 時点）</span>' + (isOld(x.checked) ? '<span class="rdh-old" title="最後に確かめてから 1 年以上たっています。法改正で変わっていないか出典で確かめてください">⏳ 1年以上前の確認</span>' : '') + '</p>'
      + '</li>';
  }

  function render(force) {
    const host = $('volumeBody'); if (!host) return;
    let bar = $('rdhBar');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'rdhBar'; bar.className = 'rdh-bar';
      host.insertBefore(bar, host.firstChild);
      bar.addEventListener('click', onClick);
    }
    const { items, ctx } = targets();
    const txt = remarkText();
    const sig = JSON.stringify([items.map(x => x.id + ':' + x.why), txt, ST.open, ST.all]);
    if (!force && sig === ST.sig) return;
    ST.sig = sig;
    // 陸送の区間だけ（過積載の参考だけ）では帯を出さない＝寸法・重さ・コンテナ・危険物のどれかがあるとき
    const real = items.filter(x => x.trig !== 'leg');
    if (!real.length) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    let must = 0, caution = 0, missing = 0;
    items.forEach(x => {
      if (x.level === 'must') { must++; if (x.remark && !inRemark(x, txt)) missing++; } else if (x.level === 'caution') caution++;
    });
    const legTxt = ctx.legs.length ? ctx.legs.join('・') : '国内の陸送の手配なし';
    const head = '<div class="rdh-head"><button type="button" class="rdh-tog" data-rdh="tog" aria-expanded="' + ST.open + '">'
      + '<span class="rdh-ico">🚚</span><b>国内陸送の注意点</b>'
      + '<span class="rdh-cs">' + esc(legTxt) + '</span>'
      + (must ? '<span class="rdh-n is-must">必須 ' + must + '</span>' : '')
      + (caution ? '<span class="rdh-n is-cau">要注意 ' + caution + '</span>' : '')
      + (missing ? '<span class="rdh-n is-miss">リマーク未記入 ' + missing + '</span>' : '')
      + '<span class="rdh-car">' + (ST.open ? '▾' : '▸') + '</span></button></div>';
    let body = '';
    if (ST.open) {
      const R = window.ROAD_RULES || [];
      const withRm = items.filter(x => x.level === 'must' && x.remark && !inRemark(x, txt));
      body = '<div class="rdh-body-w">'
        + '<p class="rdh-note">コンテナ・荷姿の寸法と重さ・危険品の区分から選んだ、道路交通法・道路法（車両制限令）・消防法などの注意点です。'
        + (ctx.legs.length ? '' : '出発地側・到着地側が OFF（または海外）のため、お客様が国内の陸送を手配する場合の参考として出しています。')
        + '数値は一般的な制限値です。実際の可否は車両・経路・許可の内容で決まるため、運送会社に確かめてください。</p>'
        + (withRm.length > 1 ? '<div class="rdh-acts"><button type="button" class="rdh-btn" data-rdh="insall">必須の例文をまとめてリマークに入れる（' + withRm.length + '）</button></div>' : '')
        + '<ul class="rdh-ul">' + items.map((x, i) => itemHtml(x, i, txt, true)).join('') + '</ul>';
      if (ST.all) {
        const rest = R.filter(r => !items.some(x => x.id === r.id));
        body += '<h4 class="rdh-rest-h">当てはまらない項目（' + rest.length + '）</h4><ul class="rdh-ul">' + rest.map(r => itemHtml(r, -1, txt, false)).join('') + '</ul>';
      }
      body += '<div class="rdh-foot"><label><input type="checkbox" data-rdh="all"' + (ST.all ? ' checked' : '') + '> 当てはまらない項目も表示（陸送の決まりの一覧）</label></div></div>';
    }
    bar.innerHTML = head + body;
    bar.classList.toggle('is-open', ST.open);
  }

  function onClick(e) {
    const b = e.target.closest('[data-rdh]'); if (!b) return;
    const k = b.dataset.rdh;
    if (k === 'tog') { ST.open = !ST.open; render(true); }
    else if (k === 'all') { ST.all = !!b.checked; render(true); }
    else if (k === 'ins') { const x = targets().items[+b.dataset.i]; if (x) insert([x]); }
    else if (k === 'insall') { insert(targets().items.filter(x => x.level === 'must')); }
  }

  window.rdhTargets = () => targets().items;
  window.rdhContext = () => context();
  window.rdhRefresh = () => render(true);
  window.rdhInsert = i => { const x = targets().items[i]; return x ? insert([x]) : 0; };

  function init() {
    if (!$('volumeBody') || !window.ROAD_RULES) { setTimeout(init, 600); return; }
    render(true);
    const rr = () => setTimeout(() => render(false), 0);
    document.addEventListener('change', e => { if (e.target && e.target.closest && e.target.closest('#tab-quote-make')) rr(); }, true);
    document.addEventListener('input', e => { if (e.target && e.target.id === 'remarkTextarea') rr(); }, true);
    // コンテナ・荷姿・危険品の区分はボタンで隠し項目を書き換えるだけで change が出ないことがあるため、軽い見張りで追う
    setInterval(() => { if (document.visibilityState === 'visible' && $('tab-quote-make')?.classList.contains('active')) render(false); }, 2000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
