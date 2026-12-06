// 🌍 国別の注意点を見積に出す（2026-12・第 2 段）
//   積み港（POL）・揚げ港（POD）の国から、その見積に当てはまる注意点（data/country-rules.js）を、
//   全体リマークの欄の上の帯 #cyhBar に出し、見積書のリマークの例を 1 クリックで入れる。
//   向き：輸出＝揚げ地の国の dir=to／both、輸入＝積み地の国の dir=from／both、往復・未設定＝両方の国の全部の向き。
//   モード：航空なら mode に air のもの、海上なら sea のもの（未設定はすべて）。
//   出力前の確認（preview.js preOutputValidationGate）には window.cyhGateItems() が「必須」で例文がリマークに無いものを返す。
//   読むだけ・保存データは変えない（入れた文はふつうのリマークの文として保存される）。SQL 不要。
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFKC').replace(/\s+/g, '');
  const LV_RANK = { must: 0, caution: 1, info: 2 };
  const LV_TXT = { must: '必須', caution: '要注意', info: '参考' };
  const PREF = 'cyhDict_v1';
  const ST = { open: false, sig: '', lvAll: false };

  function codeOf(o) { return o && o.c ? String(o.c.code || '').toUpperCase() : ''; }
  // 積み地・揚げ地の国（zone-subcon.js の判定＝場所の国 → POL/POD の国 → 港名）
  function sides() {
    const f = window.zscCountryOf;
    const pol = typeof f === 'function' ? codeOf(f(1)) : '';
    const pod = typeof f === 'function' ? codeOf(f(3)) : '';
    return { pol, pod };
  }
  function direction() { return ($('cond-direction') || {}).value || ''; }
  function modeKey() {
    const m = ($('cond-mode') || {}).value || '';
    if (/航空|AIR/i.test(m)) return 'air';
    if (/海上|FCL|LCL|RO|在来|SEA/i.test(m)) return 'sea';
    return '';
  }

  // 当てはまる国と項目：[{cc, name, side:'POL'|'POD', dirs:[...], items:[...]}]
  function targets() {
    const CR = window.CountryRules;
    if (!CR) return [];
    const { pol, pod } = sides();
    const dir = direction();
    const md = modeKey();
    const out = [];
    const add = (cc, side, dirs) => {
      if (!cc || cc === 'JP' || !CR.has(cc) || out.some(o => o.cc === cc)) return;
      const items = CR.get(cc).filter(x => dirs.includes(x.dir) && (!md || (x.mode || []).includes(md)))
        .sort((a, b) => (LV_RANK[a.level] - LV_RANK[b.level]) || (a._from === 'EU') - (b._from === 'EU'));
      if (items.length) out.push({ cc, name: CR.nameOf(cc), side, items });
    };
    if (dir === 'export') add(pod, 'POD', ['to', 'both']);
    else if (dir === 'import') add(pol, 'POL', ['from', 'both']);
    else { add(pod, 'POD', ['to', 'from', 'both']); add(pol, 'POL', ['to', 'from', 'both']); }   // 往復・未設定は両方向
    return out;
  }

  function remarkText() { return norm(($('remarkTextarea') || {}).value || ''); }
  function inRemark(x, txt) { const r = norm(x.remark || ''); return !!r && txt.indexOf(r) >= 0; }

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
    let dictN = 0;
    if (dictOn() && typeof window.jeAdd === 'function') {
      const pairs = add.filter(x => x.remark_en).map(x => [x.remark.trim(), x.remark_en.trim()]);
      dictN = pairs.length;
      if (dictN) (async () => { for (const [j, e] of pairs) { try { await window.jeAdd(j, e); } catch (_) {} } })();
    }
    toast('📝 リマークに ' + add.length + ' 件を入れました' + (dictN ? '（英文 ' + dictN + ' 件を英訳辞書に登録）' : '') + '。内容を確かめてください', 'success');
    render(true);
    return add.length;
  }
  function toast(m, t) { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info'); }
  function dictOn() { try { return localStorage.getItem(PREF) === '1'; } catch (e) { return false; } }

  function itemHtml(t, x, i, txt) {
    const has = inRemark(x, txt);
    return '<li class="cyh-it lv-' + esc(x.level) + '">'
      + '<div class="cyh-ih"><span class="cyh-lv">' + esc(LV_TXT[x.level] || '') + '</span>'
      + '<b>' + esc(x.title) + '</b>' + (x._from === 'EU' ? '<span class="cyh-eu">EU 共通</span>' : '')
      + (x.deadline ? '<span class="cyh-dl">⏱ ' + esc(x.deadline) + '</span>' : '')
      + (x.confidence === 'low' ? '<span class="cyh-low">要確認</span>' : '') + '</div>'
      + '<p class="cyh-body">' + esc(x.body) + '</p>'
      + (x.remark
        ? '<div class="cyh-rm"><span class="cyh-rm-t">' + esc(x.remark) + '</span>'
          + (has ? '<span class="cyh-in">✓ リマークに入っています</span>'
                 : '<button type="button" class="cyh-btn" data-cyh="ins" data-cc="' + esc(t.cc) + '" data-i="' + i + '">＋ リマークに入れる</button>') + '</div>'
        : '')
      + '</li>';
  }

  function render(force) {
    const ta = $('remarkTextarea'); if (!ta) return;
    let bar = $('cyhBar');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'cyhBar'; bar.className = 'cyh-bar';
      ta.parentNode.insertBefore(bar, ta);
      bar.addEventListener('click', onClick);
      bar.addEventListener('change', e => { if (e.target.id === 'cyhDict') { try { localStorage.setItem(PREF, e.target.checked ? '1' : '0'); } catch (_) {} } });
    }
    const ts = targets();
    const txt = remarkText();
    const sig = JSON.stringify([ts.map(t => t.cc + ':' + t.items.length), txt, ST.open, ST.lvAll, direction(), modeKey()]);
    if (!force && sig === ST.sig) return;
    ST.sig = sig;
    if (!ts.length) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    let must = 0, caution = 0, missing = 0;
    ts.forEach(t => t.items.forEach(x => {
      if (x.level === 'must') { must++; if (x.remark && !inRemark(x, txt)) missing++; } else if (x.level === 'caution') caution++;
    }));
    const head = '<div class="cyh-head"><button type="button" class="cyh-tog" data-cyh="tog" aria-expanded="' + ST.open + '">'
      + '<span class="cyh-ico">🌍</span><b>国別の注意点</b>'
      + '<span class="cyh-cs">' + ts.map(t => esc(t.name) + '<small>（' + t.side + '）</small>').join('・') + '</span>'
      + (must ? '<span class="cyh-n is-must">必須 ' + must + '</span>' : '')
      + (caution ? '<span class="cyh-n is-cau">要注意 ' + caution + '</span>' : '')
      + (missing ? '<span class="cyh-n is-miss">リマーク未記入 ' + missing + '</span>' : '')
      + '<span class="cyh-car">' + (ST.open ? '▾' : '▸') + '</span></button></div>';
    let body = '';
    if (ST.open) {
      body = '<div class="cyh-body-w">'
        + '<p class="cyh-note">積み港・揚げ港の国と、輸出入の向き・輸送モードから選んだ注意点です。制度はよく変わるので、お客様に伝える前に出典で確かめてください。</p>';
      ts.forEach(t => {
        const list = ST.lvAll ? t.items : t.items.filter(x => x.level !== 'info');
        const withRm = list.filter(x => x.remark && !inRemark(x, txt) && x.level === 'must');
        body += '<section class="cyh-c"><div class="cyh-ch"><b>' + esc(t.name) + '</b> <small>' + esc(t.cc) + '・' + (t.side === 'POD' ? '揚げ地' : '積み地') + '</small>'
          + (withRm.length > 1 ? '<button type="button" class="cyh-btn" data-cyh="insall" data-cc="' + esc(t.cc) + '">必須の例文をまとめて入れる（' + withRm.length + '）</button>' : '')
          + '<button type="button" class="cyh-link" data-cyh="open" data-cc="' + esc(t.cc) + '">詳しく見る ↗</button></div>'
          + '<ul class="cyh-ul">' + list.map(x => itemHtml(t, x, t.items.indexOf(x), txt)).join('') + '</ul>'
          + (!ST.lvAll && list.length < t.items.length ? '<p class="cyh-more-n">参考の項目 ' + (t.items.length - list.length) + ' 件は「参考も表示」で出ます</p>' : '')
          + '</section>';
      });
      body += '<div class="cyh-foot"><label><input type="checkbox" id="cyhAll"' + (ST.lvAll ? ' checked' : '') + ' data-cyh="lv"> 参考も表示</label>'
        + '<label title="入れた文の英文を英訳辞書（チームで共有）にも登録し、英語の御見積書で英文になるようにします"><input type="checkbox" id="cyhDict"' + (dictOn() ? ' checked' : '') + '> 英文を英訳辞書にも登録する</label></div></div>';
    }
    bar.innerHTML = head + body;
    bar.classList.toggle('is-open', ST.open);
  }

  function findItems(cc) { const t = targets().find(o => o.cc === cc); return t ? t.items : []; }
  function onClick(e) {
    const b = e.target.closest('[data-cyh]'); if (!b) return;
    const k = b.dataset.cyh;
    if (k === 'tog') { ST.open = !ST.open; render(true); }
    else if (k === 'lv') { ST.lvAll = !!b.checked; render(true); }
    else if (k === 'open') { if (typeof window.countryRulesOpen === 'function') window.countryRulesOpen(b.dataset.cc); }
    else if (k === 'ins') { const x = findItems(b.dataset.cc)[+b.dataset.i]; if (x) insert([x]); }
    else if (k === 'insall') { insert(findItems(b.dataset.cc).filter(x => x.level === 'must')); }
  }

  // 出力前の確認：必須で、例文がリマークに無いもの
  window.cyhGateItems = function () {
    try {
      const txt = remarkText();
      const out = [];
      targets().forEach(t => {
        const miss = t.items.filter(x => x.level === 'must' && x.remark && !inRemark(x, txt));
        if (miss.length) out.push({ msg: '🌍 ' + t.name + '（' + t.side + '）の「必須」の注意点 ' + miss.length + ' 件が、リマークに入っていません：'
          + miss.slice(0, 3).map(x => '「' + x.title + '」').join('') + (miss.length > 3 ? ' ほか' : '')
          + '。全体リマークの上の「🌍 国別の注意点」から入れられます（不要なら、このまま出力して構いません）', focusEl: $('cyhBar') || null });
      });
      return out;
    } catch (e) { return []; }
  };
  window.cyhTargets = targets;
  window.cyhRefresh = () => render(true);
  window.cyhInsert = (cc, i) => { const x = findItems(cc)[i]; return x ? insert([x]) : 0; };

  function init() {
    if (!$('remarkTextarea') || !window.CountryRules) { setTimeout(init, 600); return; }
    render(true);
    const rr = () => setTimeout(() => render(false), 0);
    document.addEventListener('change', e => { if (e.target && e.target.closest && e.target.closest('#tab-quote-make')) rr(); }, true);
    document.addEventListener('input', e => { if (e.target && e.target.id === 'remarkTextarea') rr(); }, true);
    // 方向・モードはボタンで隠し項目を書き換えるだけで change が出ないことがあるため、軽い見張りで追う
    setInterval(() => { if (document.visibilityState === 'visible' && $('tab-quote-make')?.classList.contains('active')) render(false); }, 2000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
