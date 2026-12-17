// 🌍 国別の注意点を見積に出す（2026-12・第 2〜3 段）
//   積み港（POL）・揚げ港（POD）の国から、その見積に当てはまる注意点（data/country-rules.js）を出す。
//   ① 全体リマークの文章欄の上の帯 #cyhBar：項目と［＋ リマークに入れる］
//   ② ② ルートの画面（#zoneBuilder の下）の要約 #cyhRoute：国・必須の題名・［⑤ リマークで入れる ›］
//   向き：輸出＝揚げ地の国の dir=to／both、輸入＝積み地の国の dir=from／both、
//         往復（export_import／import_export）＝往路・復路ごとに、その区間の相手国と向きで分けて出す
//         （航路の往路／復路の指定 → 指定なしは 1 本目＝往路・2 本目＝復路 → 無ければ POL／POD の日本以外の国を往復の両方に）、
//         向き未設定＝POL・POD の国の全部の向き。
//   モード：航空なら mode に air のもの、海上なら sea のもの（未設定はすべて）。
//   英語の御見積書（quoteDocLangEnOn）のときは、英文の例（remark_en）を入れる（無ければ日本語）。
//   出力前の確認（preview.js preOutputValidationGate）には window.cyhGateItems() が「必須」で例文（日本語か英文）がリマークに無いものを返す。
//   ③ 国ごとに［📡 事前申告 ›］＝「📡 ファイリングルール」のその国（js/filing-page.js filingOpen）。AI ファクトチェックで
//      変わっているかもの国は ⚠。輸出の海上（モード未設定も）は ② に VGM の一行（2026-12）。
//   読むだけ・保存データは変えない。SQL 不要。
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  const LV_RANK = { must: 0, caution: 1, info: 2 };
  const LV_TXT = { must: '必須', caution: '要注意', info: '参考' };
  const PREF = 'cyhDict_v1';
  const ST = { open: false, sig: '', sigR: '', lvAll: false };

  const codeOf = o => (o && o.c ? String(o.c.code || '').toUpperCase() : '');
  const portCc = name => { const f = window.zscCountryForPort; const c = typeof f === 'function' ? f(name) : null; return c ? String(c.code || '').toUpperCase() : ''; };
  function sides() {
    const f = window.zscCountryOf;
    return { pol: typeof f === 'function' ? codeOf(f(1)) : '', pod: typeof f === 'function' ? codeOf(f(3)) : '' };
  }
  function direction() { return ($('cond-direction') || {}).value || ''; }
  function modeKey() {
    const m = ($('cond-mode') || {}).value || '';
    if (/航空|AIR/i.test(m)) return 'air';
    if (/海上|FCL|LCL|RO|在来|SEA/i.test(m)) return 'sea';
    return '';
  }
  function langEn() { try { return typeof window.quoteDocLangEnOn === 'function' && !!window.quoteDocLangEnOn(); } catch (e) { return false; } }

  // 往復案件の航路：往路・復路ごとの POL／POD の国（航路の往路／復路の指定 → 指定なしは 1 本目＝往路・2 本目＝復路）
  function legRoutes() {
    let arr = [];
    try { arr = JSON.parse(($('z2-routes-data') || {}).value || '[]') || []; } catch (e) { arr = []; }
    arr = arr.filter(r => r && r.enabled !== false && !r.ng && (r.pol || r.pod));
    const out = arr.find(r => r.leg === 'out'), ret = arr.find(r => r.leg === 'ret');
    const free = arr.filter(r => !r.leg);
    const pick = r => r ? { pol: portCc(r.pol), pod: portCc(r.pod) } : null;
    return { out: pick(out || free[0]), ret: pick(ret || (out ? free[0] : free[1])) };
  }

  // 当てはまる国と項目：[{cc, name, side:'POL'|'POD', leg:''|'往路'|'復路', lead:'日本→米国', items:[...]}]
  function targets() {
    const CR = window.CountryRules;
    if (!CR) return [];
    const { pol, pod } = sides();
    const dir = direction();
    const md = modeKey();
    const out = [];
    const seen = new Set();   // 同じ国の同じ項目は 1 回だけ（往路と復路の「両方向」の項目など）
    const add = (cc, side, dirs, leg, lead) => {
      if (!cc || cc === 'JP' || !CR.has(cc) || out.some(o => o.cc === cc && o.leg === (leg || ''))) return;
      const items = CR.get(cc).filter(x => dirs.includes(x.dir) && (!md || (x.mode || []).includes(md)) && !seen.has(cc + '|' + x._id))
        .sort((a, b) => (LV_RANK[a.level] - LV_RANK[b.level]) || (a._from === 'EU') - (b._from === 'EU'));
      items.forEach(x => seen.add(cc + '|' + x._id));
      if (items.length) out.push({ cc, name: CR.nameOf(cc), side, leg: leg || '', lead: lead || '', items });
    };
    const nm = cc => CR.nameOf(cc);
    if (dir === 'export') add(pod, 'POD', ['to', 'both'], '', '日本→' + nm(pod));
    else if (dir === 'import') add(pol, 'POL', ['from', 'both'], '', nm(pol) + '→日本');
    else if (dir === 'export_import' || dir === 'import_export') {
      const firstEx = dir === 'export_import';
      const lr = legRoutes();
      const foreign = (pod && pod !== 'JP') ? pod : pol;
      const legOf = (r, isEx) => {   // その区間の相手国（輸出の区間は揚げ地・輸入の区間は積み地）
        if (r) { const cc = isEx ? r.pod : r.pol; if (cc && cc !== 'JP') return cc; const o = isEx ? r.pol : r.pod; if (o && o !== 'JP') return o; }
        return foreign;
      };
      const exCc = legOf(firstEx ? lr.out : lr.ret, true);
      const imCc = legOf(firstEx ? lr.ret : lr.out, false);
      const exLeg = firstEx ? '往路' : '復路', imLeg = firstEx ? '復路' : '往路';
      const exT = () => add(exCc, 'POD', ['to', 'both'], exLeg, '日本→' + nm(exCc));
      const imT = () => add(imCc, 'POL', ['from', 'both'], imLeg, nm(imCc) + '→日本');
      if (firstEx) { exT(); imT(); } else { imT(); exT(); }
    } else { add(pod, 'POD', ['to', 'from', 'both']); add(pol, 'POL', ['to', 'from', 'both']); }
    return out;
  }
  // 📡 事前申告（ファイリング）のページへのリンク（js/filing-page.js）。AI ファクトチェックで「変わっているかも」があれば ⚠
  const fKey = cc => (typeof window.filingKeyOf === 'function' ? window.filingKeyOf(cc) : '');
  function filingBtn(cc, label) {
    const k = fKey(cc); if (!k) return '';
    const s = typeof window.ffcStatus === 'function' ? window.ffcStatus(k) : null;
    const warn = s && s.n && s.n.changed;
    return '<button type="button" class="cyh-link cyh-fil' + (warn ? ' is-warn' : '') + '" data-cyh="filing" data-cc="' + esc(cc) + '"'
      + (warn ? ' title="AI ファクトチェックで、変わっているかもしれない記載があります"' : '') + '>' + (warn ? '⚠ ' : '') + '📡 ' + esc(label || '事前申告') + ' ›</button>';
  }
  const ffcSig = () => { try { return typeof window.ffcStatus === 'function' ? ['VGM'].concat(targets().map(t => fKey(t.cc))).map(k => { const s = k && window.ffcStatus(k); return s ? s.n.changed : '-'; }).join('') : ''; } catch (e) { return ''; } };
  // 輸出の海上（またはモード未設定）なら VGM の一行を出す
  function vgmOn() { const d = direction(); return /export/.test(d) && modeKey() !== 'air'; }
  const tLabel = t => t.name + (t.leg ? '・' + t.leg : '') + (t.lead ? '（' + t.lead + '）' : '（' + t.side + '）');

  function remarkText() { return norm(($('remarkTextarea') || {}).value || ''); }
  function inRemark(x, txt) {
    const a = norm(x.remark || ''), b = norm(x.remark_en || '');
    return (!!a && txt.indexOf(a) >= 0) || (!!b && txt.indexOf(b) >= 0);
  }
  const textFor = (x, en) => ((en && x.remark_en) ? x.remark_en : x.remark || '').trim();

  function insert(list) {
    const ta = $('remarkTextarea'); if (!ta) return 0;
    if (typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode()) { toast('閲覧中はリマークに入れられません。編集を始めてから入れてください', 'info'); return 0; }
    const txt = remarkText();
    const en = langEn();
    const add = list.filter(x => x.remark && !inRemark(x, txt));
    if (!add.length) { toast('入れる文がありません（同じ文はすでにリマークにあります）', 'info'); return 0; }
    const cur = ta.value.replace(/\s+$/, '');
    ta.value = (cur ? cur + '\n' : '') + add.map(x => textFor(x, en)).join('\n');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    if (typeof window.syncRemarkChips === 'function') try { window.syncRemarkChips(); } catch (e) {}
    if (typeof window.updateRemarkChar === 'function') try { window.updateRemarkChar(); } catch (e) {}
    let dictN = 0;
    if (!en && dictOn() && typeof window.jeAdd === 'function') {
      const pairs = add.filter(x => x.remark_en).map(x => [x.remark.trim(), x.remark_en.trim()]);
      dictN = pairs.length;
      if (dictN) (async () => { for (const [j, e] of pairs) { try { await window.jeAdd(j, e); } catch (_) {} } })();
    }
    toast('📝 リマークに ' + add.length + ' 件を' + (en ? '英文で' : '') + '入れました' + (dictN ? '（英文 ' + dictN + ' 件を英訳辞書に登録）' : '') + '。内容を確かめてください', 'success');
    render(true);
    return add.length;
  }
  function toast(m, t) { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info'); }
  function dictOn() { try { return localStorage.getItem(PREF) === '1'; } catch (e) { return false; } }

  function itemHtml(ti, x, i, txt, en) {
    const has = inRemark(x, txt);
    const main = textFor(x, en), sub = en ? (x.remark_en ? x.remark : '') : (x.remark_en || '');
    return '<li class="cyh-it lv-' + esc(x.level) + '">'
      + '<div class="cyh-ih"><span class="cyh-lv">' + esc(LV_TXT[x.level] || '') + '</span>'
      + '<b>' + esc(x.title) + '</b>' + (x._from === 'EU' ? '<span class="cyh-eu">EU 共通</span>' : '')
      + (x.deadline ? '<span class="cyh-dl">⏱ ' + esc(x.deadline) + '</span>' : '')
      + (x.confidence === 'low' ? '<span class="cyh-low">要確認</span>' : '') + '</div>'
      + '<p class="cyh-body">' + esc(x.body) + '</p>'
      + (x.remark
        ? '<div class="cyh-rm"><span class="cyh-rm-t">' + esc(main) + (sub ? '<small class="cyh-rm-s">' + esc(sub) + '</small>' : '') + '</span>'
          + (has ? '<span class="cyh-in">✓ リマークに入っています</span>'
                 : '<button type="button" class="cyh-btn" data-cyh="ins" data-t="' + ti + '" data-i="' + i + '">＋ リマークに' + (en && x.remark_en ? '英文で' : '') + '入れる</button>') + '</div>'
        : '')
      + '</li>';
  }

  function counts(ts, txt) {
    let must = 0, caution = 0, missing = 0;
    ts.forEach(t => t.items.forEach(x => {
      if (x.level === 'must') { must++; if (x.remark && !inRemark(x, txt)) missing++; } else if (x.level === 'caution') caution++;
    }));
    return { must, caution, missing };
  }
  const nBadges = c => (c.must ? '<span class="cyh-n is-must">必須 ' + c.must + '</span>' : '')
    + (c.caution ? '<span class="cyh-n is-cau">要注意 ' + c.caution + '</span>' : '')
    + (c.missing ? '<span class="cyh-n is-miss">リマーク未記入 ' + c.missing + '</span>' : '');

  function render(force) {
    const ts = targets();
    const txt = remarkText();
    const en = langEn();
    renderRoute(ts, txt, force);
    const ta = $('remarkTextarea'); if (!ta) return;
    let bar = $('cyhBar');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'cyhBar'; bar.className = 'cyh-bar';
      ta.parentNode.insertBefore(bar, ta);
      bar.addEventListener('click', onClick);
      bar.addEventListener('change', e => { if (e.target.id === 'cyhDict') { try { localStorage.setItem(PREF, e.target.checked ? '1' : '0'); } catch (_) {} } });
    }
    const sig = JSON.stringify([ts.map(t => t.cc + t.leg + ':' + t.items.length), txt, ST.open, ST.lvAll, en, ffcSig()]);
    if (!force && sig === ST.sig) return;
    ST.sig = sig;
    if (!ts.length) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    const c = counts(ts, txt);
    const head = '<div class="cyh-head"><button type="button" class="cyh-tog" data-cyh="tog" aria-expanded="' + ST.open + '">'
      + '<span class="cyh-ico">🌍</span><b>国別の注意点</b>'
      + '<span class="cyh-cs">' + ts.map(t => esc(t.name) + '<small>（' + esc(t.leg || t.side) + '）</small>').join('・') + '</span>'
      + nBadges(c) + '<span class="cyh-car">' + (ST.open ? '▾' : '▸') + '</span></button></div>';
    let body = '';
    if (ST.open) {
      body = '<div class="cyh-body-w">'
        + '<p class="cyh-note">積み港・揚げ港の国と、輸出入の向き・輸送モードから選んだ注意点です。制度はよく変わるので、お客様に伝える前に出典で確かめてください。'
        + (en ? '<b>英語の御見積書なので、英文の例を入れます。</b>' : '') + '</p>';
      ts.forEach((t, ti) => {
        const list = ST.lvAll ? t.items : t.items.filter(x => x.level !== 'info');
        const withRm = list.filter(x => x.remark && !inRemark(x, txt) && x.level === 'must');
        body += '<section class="cyh-c"><div class="cyh-ch"><b>' + esc(tLabel(t)) + '</b> <small>' + esc(t.cc) + '</small>'
          + (withRm.length > 1 ? '<button type="button" class="cyh-btn" data-cyh="insall" data-t="' + ti + '">必須の例文をまとめて入れる（' + withRm.length + '）</button>' : '')
          + filingBtn(t.cc) + '<button type="button" class="cyh-link" data-cyh="open" data-cc="' + esc(t.cc) + '">詳しく見る ↗</button></div>'
          + '<ul class="cyh-ul">' + list.map(x => itemHtml(ti, x, t.items.indexOf(x), txt, en)).join('') + '</ul>'
          + (!ST.lvAll && list.length < t.items.length ? '<p class="cyh-more-n">参考の項目 ' + (t.items.length - list.length) + ' 件は「参考も表示」で出ます</p>' : '')
          + '</section>';
      });
      body += '<div class="cyh-foot"><label><input type="checkbox" id="cyhAll"' + (ST.lvAll ? ' checked' : '') + ' data-cyh="lv"> 参考も表示</label>'
        + (en ? '' : '<label title="入れた文の英文を英訳辞書（チームで共有）にも登録し、英語の御見積書で英文になるようにします"><input type="checkbox" id="cyhDict"' + (dictOn() ? ' checked' : '') + '> 英文を英訳辞書にも登録する</label>')
        + '</div></div>';
    }
    bar.innerHTML = head + body;
    bar.classList.toggle('is-open', ST.open);
  }

  // ② ルートの画面の要約（入れる操作は ⑤ リマークで）
  function renderRoute(ts, txt, force) {
    const host = $('zoneBuilder'); if (!host) return;
    let el = $('cyhRoute');
    if (!el) {
      el = document.createElement('div'); el.id = 'cyhRoute'; el.className = 'cyh-route';
      host.parentNode.insertBefore(el, host.nextSibling);
      el.addEventListener('click', onClick);
    }
    const vgm = vgmOn();
    const sig = JSON.stringify([ts.map(t => t.cc + t.leg + ':' + t.items.length), txt, vgm, ffcSig()]);
    if (!force && sig === ST.sigR) return;
    ST.sigR = sig;
    if (!ts.length && !vgm) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    if (!ST.ffcAsked && typeof window.ffcEnsure === 'function') { ST.ffcAsked = true; try { window.ffcEnsure(); } catch (e) {} }
    const c = counts(ts, txt);
    el.innerHTML = '<div class="cyh-r-h"><span class="cyh-ico">🌍</span><b>この区間の国別の注意点</b>' + nBadges(c)
      + (ts.length ? '<button type="button" class="cyh-btn" data-cyh="goremark">⑤ リマークで確かめて入れる ›</button>' : '') + '</div>'
      + ts.map(t => {
        const must = t.items.filter(x => x.level === 'must');
        return '<div class="cyh-r-c"><span class="cyh-r-n">' + esc(tLabel(t)) + '</span>'
          + (must.length ? must.slice(0, 6).map(x => '<span class="cyh-r-t' + (x.remark && !inRemark(x, txt) ? ' is-miss' : '') + '" title="' + esc(x.body) + '">' + esc(x.title) + '</span>').join('') + (must.length > 6 ? '<span class="cyh-r-more">ほか ' + (must.length - 6) + '</span>' : '')
            : '<span class="cyh-r-more">必須の項目はありません（要注意・参考は ⑤ で）</span>')
          + filingBtn(t.cc) + '<button type="button" class="cyh-link" data-cyh="open" data-cc="' + esc(t.cc) + '">詳しく見る ↗</button></div>';
      }).join('')
      + (vgm ? '<div class="cyh-r-c cyh-r-vgm"><span class="cyh-r-n">⚖️ VGM（輸出コンテナ）</span><span class="cyh-r-more">どの国向けでも、船社の VGM 締め切りまでに総重量を出す</span>' + filingBtn('VGM', 'VGM') + '</div>' : '');
  }

  function goRemark() {
    const s5 = document.querySelector('#e2Steps [data-e2s="5"]');
    if (s5 && document.documentElement.classList.contains('editor-v2')) s5.click();
    else if (typeof window.rmsOpen === 'function') { try { window.rmsOpen(); } catch (e) {} }
    ST.open = true; render(true);
    setTimeout(() => { const b = $('cyhBar'); if (b && b.scrollIntoView) b.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 120);
  }

  function itemsOf(ti) { const t = targets()[+ti]; return t ? t.items : []; }
  function onClick(e) {
    const b = e.target.closest('[data-cyh]'); if (!b) return;
    const k = b.dataset.cyh;
    if (k === 'tog') { ST.open = !ST.open; render(true); }
    else if (k === 'lv') { ST.lvAll = !!b.checked; render(true); }
    else if (k === 'open') { if (typeof window.countryRulesOpen === 'function') window.countryRulesOpen(b.dataset.cc); }
    else if (k === 'filing') { if (typeof window.filingOpen === 'function') window.filingOpen(b.dataset.cc); }
    else if (k === 'ins') { const x = itemsOf(b.dataset.t)[+b.dataset.i]; if (x) insert([x]); }
    else if (k === 'insall') { insert(itemsOf(b.dataset.t).filter(x => x.level === 'must')); }
    else if (k === 'goremark') goRemark();
  }

  // 出力前の確認：必須で、例文（日本語か英文）がリマークに無いもの
  window.cyhGateItems = function () {
    try {
      const txt = remarkText();
      const out = [];
      targets().forEach(t => {
        const miss = t.items.filter(x => x.level === 'must' && x.remark && !inRemark(x, txt));
        if (miss.length) out.push({ msg: '🌍 ' + tLabel(t) + 'の「必須」の注意点 ' + miss.length + ' 件が、リマークに入っていません：'
          + miss.slice(0, 3).map(x => '「' + x.title + '」').join('') + (miss.length > 3 ? ' ほか' : '')
          + '。全体リマークの上の「🌍 国別の注意点」から入れられます（不要なら、このまま出力して構いません）', focusEl: $('cyhBar') || null });
      });
      return out;
    } catch (e) { return []; }
  };
  window.cyhTargets = targets;
  window.cyhRefresh = () => render(true);
  window.cyhInsert = (ti, i) => { const x = itemsOf(ti)[i]; return x ? insert([x]) : 0; };
  window.cyhGoRemark = goRemark;

  function init() {
    if (!$('remarkTextarea') || !window.CountryRules) { setTimeout(init, 600); return; }
    render(true);
    const rr = () => setTimeout(() => render(false), 0);
    document.addEventListener('change', e => { if (e.target && e.target.closest && e.target.closest('#tab-quote-make, #quoteDocOverlay')) rr(); }, true);
    document.addEventListener('input', e => { if (e.target && e.target.id === 'remarkTextarea') rr(); }, true);
    document.addEventListener('ffc:changed', rr);
    // 方向・モード・航路はボタンで隠し項目を書き換えるだけで change が出ないことがあるため、軽い見張りで追う
    setInterval(() => { if (document.visibilityState === 'visible' && $('tab-quote-make')?.classList.contains('active')) render(false); }, 2000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
