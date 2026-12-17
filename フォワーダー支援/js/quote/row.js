// ========== 行管理 (app-row.js) ==========

  // ========== カテゴリ変更 ==========
  function onCatChange(id) {
    const tr = document.getElementById(`row-${id}`);
    const cat = document.getElementById(`cat-${id}`)?.value;
    // cat-* クラスを全削除
    tr.className = tr.className.split(' ').filter(c => !c.startsWith('cat-')).join(' ').trim();
    if (cat) {
      const catObj = getAllCategories().find(c => c.value === cat);
      if (catObj?.cls) tr.classList.add(catObj.cls);
    }
    // 有効期限（vf/vt）はサーチャージ専用。サーチャージ以外に変更したら値を消す
    // （CSS で欄は隠れるが、値が残るとプレビューのバッジ・期間外判定に漏れるため）。
    // 復元時は _applyCells で値をセットした後にここが呼ばれるので、旧データの掃除も兼ねる。
    if (cat !== 'surcharge') {
      const vf = document.getElementById(`vf-${id}`);
      const vt = document.getElementById(`vt-${id}`);
      if (vf && vf.value) vf.value = '';
      if (vt && vt.value) vt.value = '';
      if (tr && !rowIncotermsMismatch(tr) && !rowCondMismatch(tr)) { delete tr.dataset.outRange; delete tr.dataset.outReason; tr.classList.remove('row-out-of-range'); }   // 貿易条件による除外は、カテゴリに関係なく維持
    }
    _scheduleCatHeaderRefresh();   // Industry テーマのときだけカテゴリ見出しを更新
  }

  // サーチャージ有効期限：開始日だけ入れたとき、終了日が未入力ならその月の月末を自動セットする
  function autoFillValidTo(id) {
    const vf = document.getElementById(`vf-${id}`);
    const vt = document.getElementById(`vt-${id}`);
    if (!vf || !vt) return;
    if (vf.value && !vt.value) {
      const d = new Date(vf.value + 'T00:00:00');
      if (!isNaN(d)) {
        const last = new Date(d.getFullYear(), d.getMonth() + 1, 0); // 翼月 0 日 = 当月末日
        const z = n => String(n).padStart(2, '0');
        vt.value = `${last.getFullYear()}-${z(last.getMonth() + 1)}-${z(last.getDate())}`;
      }
    }
    updateTotals();   // 適用期間の再判定（客先非表示・合計除外）を反映
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }

  // ===== サーチャージ適用期間（vf〜vt）の判定 =====
  // 見積が生きている期間＝発行日(qf-date・無ければ今日) 〜 有効期限(qf-valid-until・無ければ発行日と同じ)。
  // サーチャージはこの期間のどこかで重なっていれば適用対象（客先へ表示）とする。
  function _quoteRefRange() {
    const start = (document.getElementById('qf-date')?.value || '').trim() || (() => {
      const d = new Date();
      const z = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
    })();
    // SPOT表記（日付以外の自由記述）は期間の終わりを判定できないため未指定（=start）扱い
    const rawEnd = (document.getElementById('qf-valid-until')?.value || '').trim();
    const isIsoDate = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd);
    const end = (isIsoDate ? rawEnd : '') || start;
    // SPOT中は end=start（1日だけ）に潰れてしまい、未来日のサーチャージが軒並み
    // 「期間外」判定されて非表示になってしまうため、判定側で SPOT かどうかを区別できるようにする
    return { start, end, isSpot: !!rawEnd && !isIsoDate };
  }
  // 行の適用期間が見積の生きている期間と一切重ならなければ true（期間未設定の行は常に有効＝false）。
  // 日付は ISO(YYYY-MM-DD) なので文字列比較で大小判定できる。
  function isRowOutOfRange(tr) { return !!rowOutReason(tr); }
  // 行が客先向けの出力・合計から外れる理由：'incoterms'（いまの貿易条件に合わない）／'condition'（表示条件に合わない）／'period'（サーチャージの適用期間外）／''（対象）
  function rowOutReason(tr) {
    if (rowIncotermsMismatch(tr)) return 'incoterms';
    if (rowCondMismatch(tr)) return 'condition';
    if (typeof window.ctnLinkOut === 'function' && window.ctnLinkOut(tr)) return 'container';   // 本数と連動（ctn-link.js）でその種類が 0 本
    if (rowRouteMismatch(tr)) return 'route';
    return _rowOutOfPeriod(tr) ? 'period' : '';
  }
  window.rowOutReason = rowOutReason;
  // 明細のパターン（またはサブコン）を航路につないだとき（js/quote/pt-route-link.js）、つないだ航路を採用していなければ外す。
  // つないだ航路が見つからない（消した）ときは外さない
  function rowRouteMismatch(tr) {
    if (typeof window.ptRouteLinkOf !== 'function' || typeof window.routeAdoptedByRid !== 'function') return false;
    const pt = _rowPattern(tr);
    // パターンのつなぎが優先（複数の航路につなげる＝どれかを採用していれば出す。つないだ航路が全部消されていたら、サブコンのつなぎを引き継ぐ）
    if (pt && typeof window.ptRouteOut === 'function') {
      const o = window.ptRouteOut(pt, _rowSubcon(tr) || '');
      if (o !== null && o !== undefined) return o;
    } else if (pt) {
      const rid = window.ptRouteLinkOf(pt, _rowSubcon(tr) || '');
      const ad = rid ? window.routeAdoptedByRid(rid) : null;
      if (ad !== null && ad !== undefined) return ad === false;
    }
    // パターンにつなぎが無い（「パターンなし」を含む）ときは、サブコンのつなぎを引き継ぐ：
    // サブコンを航路につないでいれば、つないだ航路をどれも採用していないとき外す
    if (typeof window.svRouteOut !== 'function') return false;
    const sv = _rowSubcon(tr);
    return !!sv && window.svRouteOut(sv);
  }
  function _rowOutOfPeriod(tr) {
    if (!tr || !tr.id || !tr.id.startsWith('row-')) return false;
    const id = tr.id.replace('row-', '');
    // 有効期限はサーチャージ専用。他カテゴリの行は（値が残っていても）対象外
    if ((document.getElementById(`cat-${id}`)?.value || '') !== 'surcharge') return false;
    const vf = document.getElementById(`vf-${id}`)?.value || '';
    const vt = document.getElementById(`vt-${id}`)?.value || '';
    if (!vf && !vt) return false;        // 適用期間の指定がない行は対象外
    const { start, end, isSpot } = _quoteRefRange();
    // 見積の有効期限が SPOT（自由記述）のときは終了日を判定できないため、
    // 適用期間による絞り込みは行わず常に表示する
    if (isSpot) return false;
    if (vt && vt < start) return true;   // 見積が生きている期間より前にサーチャージが終了済み
    if (vf && vf > end)   return true;   // 見積の有効期限までにサーチャージがまだ開始しない
    return false;
  }
  window.isRowOutOfRange = isRowOutOfRange;

  // 全データ行の適用期間状態を再計算し dataset.outRange とクラスを更新。期間外の件数を返す。
  function recomputeRowValidity() {
    let n = 0;
    document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(tr => {
      const reason = rowOutReason(tr);
      if (reason) {
        tr.dataset.outRange = '1';
        tr.dataset.outReason = reason;
        tr.classList.add('row-out-of-range');
        n++;
      } else {
        delete tr.dataset.outRange;
        delete tr.dataset.outReason;
        tr.classList.remove('row-out-of-range');
      }
    });
    return n;
  }
  window.recomputeRowValidity = recomputeRowValidity;

  // ===== 適用する貿易条件（行ごと・インコタームズ）=====
  // 行の ic（カンマ区切りのコード。例 "EXW,FCA"）が空ならどの貿易条件でも有効。値があれば、見積の貿易条件（往復案件は往路＝cond-incoterms）が
  // その中に無い行は「適用期間外」と同じ扱い（画面には薄く残り、客先向けの出力と合計から外れる）。貿易条件が未設定のときは判定しない。
  function _incotermsCode(v) { return String(v || '').split('（')[0].split('(')[0].trim(); }
  function currentIncotermsCode() {
    const v = document.getElementById('cond-incoterms')?.value || '';
    return (v === '設定なし') ? '' : _incotermsCode(v);
  }
  function _incotermsChoices() {
    const sel = document.getElementById('cond-incoterms');
    if (!sel) return [];
    return [...sel.options].map(o => _incotermsCode(o.value)).filter(c => c && c !== '設定なし');
  }
  function rowIcList(id) {
    return String(document.getElementById(`ic-${id}`)?.value || '').split(',').map(s => s.trim()).filter(Boolean);
  }
  function rowIncotermsMismatch(tr) {
    if (!tr || !tr.id || !tr.id.startsWith('row-')) return false;
    const list = rowIcList(tr.id.replace('row-', ''));
    if (!list.length) return false;
    const cur = currentIncotermsCode();
    if (!cur) return false;
    return !list.includes(cur);
  }
  window.rowIncotermsMismatch = rowIncotermsMismatch;
  function renderIcChips(id) {
    const wrap = document.querySelector(`#row-${id} .ic-chips`);
    if (!wrap) return;
    const sel = new Set(rowIcList(id));
    wrap.replaceChildren(..._incotermsChoices().map(code => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ic-chip' + (sel.has(code) ? ' is-on' : ''); b.dataset.ic = code; b.textContent = code;
      b.setAttribute('aria-pressed', sel.has(code) ? 'true' : 'false');
      b.onclick = () => toggleIcCode(id, code);
      return b;
    }));
  }
  function toggleIcCode(id, code) {
    const el = document.getElementById(`ic-${id}`);
    if (!el) return;
    const list = rowIcList(id);
    const i = list.indexOf(code);
    if (i >= 0) list.splice(i, 1); else list.push(code);
    const order = _incotermsChoices();
    list.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    el.value = list.join(',');
    renderIcChips(id);
    updateTotals();   // 適用の再判定（客先非表示・合計除外）を反映
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  // 行の見た目（ボタンの ON/OFF・欄の開閉・説明）を値に合わせる。復元・複製・貿易条件の変更のたびに呼ばれる（軽い処理）
  function syncIcUi(id) {
    const tr = document.getElementById(`row-${id}`);
    if (!tr) return;
    const list = rowIcList(id);
    if (list.length) tr.classList.add('row-ic-mode');
    const on = tr.classList.contains('row-ic-mode');
    tr.querySelector('.ic-mode-btn')?.classList.toggle('is-on', on);
    tr.querySelector('.ic-mode-btn')?.classList.toggle('is-empty', on && !list.length);
    if (on) {
      const chips = tr.querySelector('.ic-chips');
      if (chips && chips.children.length !== _incotermsChoices().length) renderIcChips(id);
      const cur = currentIncotermsCode();
      const hint = tr.querySelector('.ic-hint');
      if (hint) {
        const mm = rowIncotermsMismatch(tr);
        hint.textContent = !list.length ? '選ぶと、その貿易条件のときだけ有効になります（未選択＝どの条件でも有効）'
          : !cur ? '見積の貿易条件が未設定のため、判定していません'
          : mm ? `いまの貿易条件（${cur}）には合わないため、出力と合計から外れています`
          : `いまの貿易条件（${cur}）に合うため、出力に含まれます`;
        hint.classList.toggle('is-out', mm);
      }
    }
  }
  function toggleIcMode(id) {
    const tr = document.getElementById(`row-${id}`);
    if (!tr) return;
    const on = !tr.classList.contains('row-ic-mode');
    tr.classList.toggle('row-ic-mode', on);
    const el = document.getElementById(`ic-${id}`);
    if (!on && el) el.value = '';
    if (on) renderIcChips(id);
    syncIcUi(id);
    updateTotals();
    if (on && window.rowDetailToggle && !tr.querySelector('.ic-group')?.offsetParent) window.rowDetailToggle(tr, true);
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.toggleIcMode = toggleIcMode;
  // 貿易条件の値を（イベントなしで）差し替えたあと、全行の適用（貿易条件・表示条件）だけ判定し直す（案ごとの貿易条件で出力するときに使う）
  window.rowRefreshIncoterms = function () {
    document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(tr => { syncIcUi(tr.id.replace('row-', '')); syncCnUi(tr.id.replace('row-', '')); });
    recomputeRowValidity();   // 行の「適用期間外／貿易条件外／表示条件外」の印（dataset.outRange）を引き直す
  };
  // 見積の貿易条件を変えたら、全行の適用を判定し直す
  document.addEventListener('change', e => {
    if (e.target && e.target.id === 'cond-incoterms') {
      document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(tr => { syncIcUi(tr.id.replace('row-', '')); syncCnUi(tr.id.replace('row-', '')); });
      if (typeof updateTotals === 'function') updateTotals();
    }
  });

  // ===== 表示条件（行ごと・if 構文）=====
  // 行の cn（JSON {k:項目, o:比較, a:値, b:範囲の上限}。空＝常に表示）。条件に合わない行は「適用期間外」「貿易条件外」と同じ扱い
  // （画面には薄く残り、客先向けの出力と合計から外れる＝dataset.outReason='condition'）。条件は 1 行に 1 つ。
  // 条件に使う値が空（数量が未入力・コンテナ未選択・輸送モード未選択など）のときは判定できないため表示のままにして、注意を出す。
  //   項目：qty＝この行の数量／pcs＝総個数／cnt＝コンテナ本数（合計）／cnt:<種別>＝その種別の本数／mode＝輸送モード／inco＝貿易条件
  //   比較（数値）：ge 以上／gt 超／le 以下／lt 未満／eq 等しい／ne 等しくない／between 範囲（a 以上 b 以下）　（文字）：eq／ne
  const CN_NUM_OPS = [['between', '範囲（以上〜以下）'], ['ge', '以上'], ['le', '以下'], ['gt', '超'], ['lt', '未満'], ['eq', 'と等しい'], ['ne', 'と等しくない']];
  const CN_TXT_OPS = [['eq', 'である'], ['ne', 'ではない']];
  function _cnItems(extraKey) {
    const items = [
      { k: 'qty', label: 'この行の数量', kind: 'num', unit: '' },
      { k: 'pcs', label: '総個数', kind: 'num', unit: '個' },
      { k: 'kg', label: '総重量（出荷全体）', kind: 'num', unit: 'KGS' },
      { k: 'cbm', label: '総容積（出荷全体）', kind: 'num', unit: 'M3' },
      { k: 'cnt', label: 'コンテナ本数（合計）', kind: 'num', unit: '本' },
    ];
    const seen = new Set();
    const add = t => { if (t && !seen.has(t)) { seen.add(t); items.push({ k: 'cnt:' + t, label: 'コンテナ本数（' + t + '）', kind: 'num', unit: '本' }); } };
    (typeof window.getContainerEntries === 'function' ? window.getContainerEntries() : []).forEach(e => add(e.type));
    if (extraKey && extraKey.startsWith('cnt:')) add(extraKey.slice(4));   // 保存済みの条件の種別が、いまの案件に無くても選択肢に残す
    items.push({ k: 'mode', label: '輸送モード', kind: 'text' }, { k: 'inco', label: '貿易条件', kind: 'text' });
    return items;
  }
  function _cnChoices(k) {
    if (k === 'mode') {
      const sel = document.getElementById('cond-mode');
      const base = sel ? [...sel.options].map(o => o.value).filter(Boolean).map(v => [v, v]) : [];
      return [['海上*', '海上（すべて）'], ['航空*', '航空（すべて）'], ...base];
    }
    if (k === 'inco') return _incotermsChoices().map(c => [c, c]);
    return [];
  }
  function rowCnGet(id) {
    const raw = document.getElementById(`cn-${id}`)?.value || '';
    if (!raw) return null;
    try { const o = JSON.parse(raw); return (o && typeof o === 'object' && o.k) ? o : null; } catch (e) { return null; }
  }
  // 条件に使う「いまの値」。null＝まだ分からない（判定できない）
  function _cnCurrent(k, id) {
    const m = (typeof window.getCargoMetrics === 'function') ? window.getCargoMetrics() : {};
    // LCL・航空・国内に切り替えたあとは、前に入れたコンテナの本数を「0 本」として判定する（FCL 用の行が残らないように）
    const notFcl = (typeof window.quoteIsFcl === 'function') && window.quoteIsFcl() === false;
    if (notFcl && (k === 'cnt' || k.startsWith('cnt:'))) return 0;
    const entries = (typeof window.getContainerEntries === 'function') ? window.getContainerEntries() : [];
    const num = v => { const n = parseFloat(v); return isNaN(n) ? null : n; };
    // 数量の欄が空なら「まだ分からない」（以前は数量の写し bq の 0 を読み、条件外として合計から黙って外していた）
    if (k === 'qty') { const p = document.getElementById(`pq-${id}`)?.value; return (p === '' || p == null) ? null : num(p); }
    if (k === 'pcs') return (m.qty > 0) ? m.qty : null;
    // 総重量・総容積：物量情報（荷姿・貨物明細の合計）。未入力（0）は判定できない。小数の誤差を丸める（KGS は 2 桁・M3 は 3 桁）
    if (k === 'kg') return (m.kg > 0) ? Math.round(m.kg * 100) / 100 : null;
    if (k === 'cbm') return (m.cbm > 0) ? Math.round(m.cbm * 1000) / 1000 : null;
    if (k === 'cnt') return entries.length ? entries.reduce((a, e) => a + e.count, 0) : null;
    if (k.startsWith('cnt:')) { if (!entries.length) return null; const e = entries.find(x => x.type === k.slice(4)); return e ? e.count : 0; }
    if (k === 'mode') { const v = (document.getElementById('cond-mode')?.value || '').trim(); return v || null; }
    if (k === 'inco') return currentIncotermsCode() || null;
    return null;
  }
  function _cnLabel(k) { const it = _cnItems(k).find(x => x.k === k); return it ? it.label : k; }
  function _cnOpLabel(kind, o) { return ((kind === 'num' ? CN_NUM_OPS : CN_TXT_OPS).find(x => x[0] === o) || [o, o])[1]; }
  function _cnCondText(c) {
    const it = _cnItems(c.k).find(x => x.k === c.k) || { kind: 'num', unit: '' };
    if (it.kind === 'text') { const ch = _cnChoices(c.k).find(x => x[0] === c.a); return `${_cnLabel(c.k)}が ${ch ? ch[1] : c.a} ${_cnOpLabel('text', c.o)}`; }
    const u = it.unit || '';
    if (c.o === 'between') return `${_cnLabel(c.k)}が ${c.a}${u} 以上 ${c.b}${u} 以下`;
    return `${_cnLabel(c.k)}が ${c.a}${u} ${_cnOpLabel('num', c.o)}`;
  }
  // 行の表示条件の判定。status：none（条件なし）／ok（合う）／out（合わない）／unknown（値が未入力で判定できない）／incomplete（条件の入力が途中）
  function rowCondEval(tr) {
    if (!tr || !tr.id || !tr.id.startsWith('row-')) return { status: 'none' };
    const id = tr.id.replace('row-', '');
    const c = rowCnGet(id);
    if (!c) return { status: 'none' };
    const it = _cnItems(c.k).find(x => x.k === c.k);
    if (!it) return { status: 'incomplete', cond: c };
    const cur = _cnCurrent(c.k, id);
    if (it.kind === 'text') {
      if (!c.a) return { status: 'incomplete', cond: c, cur };
      if (cur === null) return { status: 'unknown', cond: c, cur };
      const hit = String(c.a).endsWith('*') ? String(cur).startsWith(String(c.a).slice(0, -1)) : String(cur) === String(c.a);
      return { status: (c.o === 'ne' ? !hit : hit) ? 'ok' : 'out', cond: c, cur };
    }
    const a = parseFloat(c.a), b = parseFloat(c.b);
    if (isNaN(a) || (c.o === 'between' && isNaN(b))) return { status: 'incomplete', cond: c, cur };
    if (cur === null) return { status: 'unknown', cond: c, cur };
    let ok;
    switch (c.o) {
      case 'ge': ok = cur >= a; break;
      case 'gt': ok = cur > a; break;
      case 'le': ok = cur <= a; break;
      case 'lt': ok = cur < a; break;
      case 'eq': ok = cur === a; break;
      case 'ne': ok = cur !== a; break;
      default:   ok = cur >= Math.min(a, b) && cur <= Math.max(a, b);   // between（上下が逆でも範囲として扱う）
    }
    return { status: ok ? 'ok' : 'out', cond: c, cur };
  }
  function rowCondMismatch(tr) { return rowCondEval(tr).status === 'out'; }
  window.rowCondEval = rowCondEval;
  window.rowCondMismatch = rowCondMismatch;

  function _cnSave(id, c) {
    const el = document.getElementById(`cn-${id}`);
    if (el) el.value = c ? JSON.stringify(c) : '';
  }
  // 条件の入力欄（項目・比較・値）を作る。項目・比較を変えたときだけ作り直し、値の入力中は作り直さない（入力欄の焦点を保つ）
  function renderCnUi(id) {
    const tr = document.getElementById(`row-${id}`);
    const box = tr && tr.querySelector('.cn-ctrl');
    if (!box) return;
    const c = rowCnGet(id) || { k: 'qty', o: 'between', a: '', b: '' };
    const items = _cnItems(c.k);
    const it = items.find(x => x.k === c.k) || items[0];
    const mk = (tag, cls) => { const e = document.createElement(tag); e.className = cls; return e; };
    const keySel = mk('select', 'cn-key');
    items.forEach(x => { const o = document.createElement('option'); o.value = x.k; o.textContent = x.label; if (x.k === it.k) o.selected = true; keySel.appendChild(o); });
    const opSel = mk('select', 'cn-op');
    (it.kind === 'num' ? CN_NUM_OPS : CN_TXT_OPS).forEach(([v, l]) => { const o = document.createElement('option'); o.value = v; o.textContent = l; if (v === c.o) o.selected = true; opSel.appendChild(o); });
    const parts = [keySel];
    let aEl, bEl;
    if (it.kind === 'num') {
      aEl = mk('input', 'cn-a'); aEl.type = 'number'; aEl.step = 'any'; aEl.placeholder = '値'; aEl.value = c.a ?? '';
      parts.push(aEl);
      const to = mk('span', 'cn-to'); to.textContent = it.unit ? it.unit + ' 〜' : '〜';
      bEl = mk('input', 'cn-b'); bEl.type = 'number'; bEl.step = 'any'; bEl.placeholder = '上限'; bEl.value = c.b ?? '';
      const unit = mk('span', 'cn-unit'); unit.textContent = it.unit || '';
      parts.push(to, bEl, unit, opSel);
    } else {
      aEl = mk('select', 'cn-a');
      const blank = document.createElement('option'); blank.value = ''; blank.textContent = '— 選択 —'; aEl.appendChild(blank);
      _cnChoices(it.k).forEach(([v, l]) => { const o = document.createElement('option'); o.value = v; o.textContent = l; if (v === c.a) o.selected = true; aEl.appendChild(o); });
      parts.push(aEl, opSel);
    }
    box.replaceChildren(...parts);
    tr.classList.toggle('cn-between', it.kind === 'num' && opSel.value === 'between');
    const read = () => {
      const k = keySel.value, cur = items.find(x => x.k === k) || it;
      const o = opSel.value;
      _cnSave(id, { k, o, a: aEl.value, b: (cur.kind === 'num' && o === 'between') ? (bEl ? bEl.value : '') : '' });
    };
    // 項目を変えたら（数値⇔文字で比較・値の形が変わるため）既定の比較で作り直す。比較を変えたら（範囲の上限欄の出し入れのため）値を保って作り直す
    keySel.onchange = () => {
      const k = keySel.value, nit = _cnItems(k).find(x => x.k === k);
      _cnSave(id, { k, o: nit.kind === 'num' ? 'between' : 'eq', a: '', b: '' });
      renderCnUi(id); syncCnUi(id); updateTotals(); if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    };
    opSel.onchange = () => { read(); renderCnUi(id); syncCnUi(id); updateTotals(); if (typeof scheduleAutoSave === 'function') scheduleAutoSave(); };
    const onVal = () => { read(); syncCnUi(id); updateTotals(); if (typeof scheduleAutoSave === 'function') scheduleAutoSave(); };
    aEl.oninput = onVal; aEl.onchange = onVal;
    if (bEl) { bEl.oninput = onVal; bEl.onchange = onVal; }
    tr._cnSig = c.k + '|' + c.o;
    tr._cnItemsSig = items.map(x => x.k).join('|');   // 項目の選択肢（コンテナ種別）が変わったら作り直すための目印
    if (!rowCnGet(id)) _cnSave(id, { k: it.k, o: opSel.value, a: aEl.value, b: bEl ? bEl.value : '' });
  }
  // 行の見た目（ボタンの ON/OFF・説明・判定）を値に合わせる。復元・複製・値の変更のたびに呼ばれる（軽い処理）
  function syncCnUi(id) {
    const tr = document.getElementById(`row-${id}`);
    if (!tr) return;
    const c = rowCnGet(id);
    if (c) tr.classList.add('row-cn-mode');
    const on = tr.classList.contains('row-cn-mode');
    tr.querySelector('.cn-mode-btn')?.classList.toggle('is-on', on);
    const ev = rowCondEval(tr);
    tr.classList.toggle('cn-unknown', ev.status === 'unknown' || ev.status === 'incomplete');
    if (ev.status === 'unknown' || ev.status === 'incomplete') tr.dataset.cnUnknown = '1'; else delete tr.dataset.cnUnknown;
    if (!on) return;
    const sig = c ? c.k + '|' + c.o : '';
    const isig = _cnItems(c && c.k).map(x => x.k).join('|');
    if (!tr._cnSig || (c && tr._cnSig !== sig) || tr._cnItemsSig !== isig || !tr.querySelector('.cn-ctrl')?.children.length) renderCnUi(id);
    const hint = tr.querySelector('.cn-hint');
    if (hint) {
      const it = c ? _cnItems(c.k).find(x => x.k === c.k) : null;
      const curTxt = (ev.cur === null || ev.cur === undefined) ? '' : (it && it.kind === 'text' ? String(ev.cur) : String(ev.cur) + (it && it.unit ? it.unit : ''));
      hint.textContent = !c ? '条件を選ぶと、条件に合うときだけこの行が有効になります（解除は「表示条件」をもう一度押す）'
        : ev.status === 'incomplete' ? '条件の値が未入力です（判定していません・表示のまま）'
        : ev.status === 'unknown' ? `⚠ 判定できません：${_cnLabel(c.k)}が未入力・未選択のため、表示のままにしています`
        : ev.status === 'out' ? `いまの${_cnLabel(c.k)}（${curTxt}）は条件に合わないため、出力と合計から外れています`
        : `いまの${_cnLabel(c.k)}（${curTxt}）は条件に合うため、出力に含まれます`;
      hint.classList.toggle('is-out', ev.status === 'out');
      hint.classList.toggle('is-warn', ev.status === 'unknown' || ev.status === 'incomplete');
    }
  }
  function toggleCnMode(id) {
    const tr = document.getElementById(`row-${id}`);
    if (!tr) return;
    const on = !tr.classList.contains('row-cn-mode');
    tr.classList.toggle('row-cn-mode', on);
    const el = document.getElementById(`cn-${id}`);
    if (!on) { if (el) el.value = ''; delete tr._cnSig; }
    if (on) renderCnUi(id);
    syncCnUi(id);
    updateTotals();
    if (on && window.rowDetailToggle && !tr.querySelector('.cn-group')?.offsetParent) window.rowDetailToggle(tr, true);
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.toggleCnMode = toggleCnMode;
  // 条件に使う値（物量・輸送モード・貿易条件・コンテナ）が変わったとき、表示条件のある行だけ判定し直す。結果が変わった行があるときだけ再集計する
  let _cnRefreshTimer = null;
  function refreshRowConditions() {
    clearTimeout(_cnRefreshTimer);
    _cnRefreshTimer = setTimeout(() => {
      let changed = false;
      document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(tr => {
        const id = tr.id.replace('row-', '');
        if (!document.getElementById(`cn-${id}`)?.value) return;
        const ev = rowCondEval(tr);
        const wasOut = tr.dataset.outReason === 'condition';
        const wasUnk = tr.dataset.cnUnknown === '1';
        const isUnk = ev.status === 'unknown' || ev.status === 'incomplete';
        syncCnUi(id);
        if ((ev.status === 'out') !== wasOut || isUnk !== wasUnk) changed = true;
      });
      if (changed && typeof updateTotals === 'function') updateTotals();
    }, 60);
  }
  window.refreshRowConditions = refreshRowConditions;
  document.addEventListener('change', e => { if (e.target && e.target.id === 'cond-mode') refreshRowConditions(); });

  // ========== 未入力グレーアウト ==========
  function checkUnfilled(id) {
    const tr = document.getElementById(`row-${id}`);
    const nm = document.getElementById(`nm-${id}`);
    if (!tr || !nm) return;
    nm.value.trim() === ''
      ? tr.classList.add('row-unfilled')
      : tr.classList.remove('row-unfilled');
  }

  // ========== ドラッグ＆ドロップ（ポインタ操作による自前実装） ==========
  // ネイティブ HTML5 D&D は使わない。ブラウザ側のドラッグループが正常終了しないと
  // クリックもキー入力も一切ページへ届かなくなる（＝フリーズしたように見える）ため。
  // 詳細は constants.js の startPointerDrag を参照。
  //
  // ドロップ先の解決・マーク描画・後始末は #tableBody 単位で一箇所にまとめる。
  // 行ごとにリスナーを張ると、再描画のたびに累積し、また initDrag を通らずに
  // 作られた行がドロップ先にならない（掴めるのに落とせない）不具合になる。
  let _tableDragInited = false;
  function initTableDragDelegation() {
    if (_tableDragInited) return;
    const tbody = document.getElementById('tableBody');
    if (!tbody) return;
    _tableDragInited = true;

    const clearMarks = () => {
      if (_lastDragOverRow) {
        _lastDragOverRow.classList.remove('drag-over-top', 'drag-over-bottom', 'drag-over-cross');
        _lastDragOverRow = null;
      }
      tbody.querySelectorAll('tr.drag-over-top, tr.drag-over-bottom, tr.drag-over-cross')
        .forEach(r => r.classList.remove('drag-over-top', 'drag-over-bottom', 'drag-over-cross'));
    };
    const resetDrag = () => {
      tbody.querySelectorAll('tr.dragging').forEach(r => r.classList.remove('dragging'));
      clearMarks();
      dragSrcRow = null;
      dragSrcRows = null;
    };
    window._resetTableRowDrag = resetDrag;

    // 座標からドロップ先を解決する。
    // - 通常行／小計・リマーク行 … その行の前後へ挿入
    // - グループ見出し（仮想行）  … そのグループの先頭へ挿入（最上段へ移動する導線）
    // 戻り値 null は「ドロップ不可」。
    // - 別のサブコン／パターンのグループへ（データ行）… 移動の確認ダイアログを出し、承諾されたら移動先のサブコン・パターンの明細にする（cross）
    function resolveTarget(x, y) {
      if (!dragSrcRows || !dragSrcRows.length) return null;
      const el = document.elementFromPoint(x, y);
      const tr = el && el.closest ? el.closest('#tableBody tr') : null;
      if (!tr) return null;
      const src = dragSrcRows[0];
      const srcSv = _rowSubcon(src);
      const dataSrcs = dragSrcRows.filter(r => !r.dataset.type);
      const norm = v => subconNormKey(v || '') || '';
      // 移動先の行（destRow＝そのグループの明細）に対し、ドラッグ中のデータ行のサブコン・パターンが違えば cross 情報を返す
      const crossFor = (destRow) => {
        if (srcSv === null || !destRow) return null;
        const dsv = _rowSubcon(destRow) ?? '', dpt = _rowInnerKey(destRow);
        const differs = dataSrcs.some(r => norm(_rowSubcon(r)) !== norm(dsv) || norm(_rowInnerKey(r)) !== norm(dpt));
        return differs ? { sv: dsv, pt: dpt, fromSv: _rowSubcon(src) ?? '', fromPt: _rowInnerKey(src) } : null;
      };

      // グループ見出し（サブコン見出し／パターン見出し）… そのグループの先頭へ
      if (tr.classList.contains('subcon-group-header') || tr.classList.contains('subcon-subgroup-header')) {
        if (srcSv === null) return null;   // データ行のみ見出しへドロップ可
        // 見出し直後の最初の実行行を探す（配下にパターン見出し等の仮想行が挟まる）
        let first = tr.nextSibling;
        while (first && first.dataset && first.dataset.virtual) first = first.nextSibling;
        if (!first || dragSrcRows.includes(first)) return null;
        const destRow = first.dataset.type ? null : first;
        const cross = crossFor(destRow);
        if (!cross && tr.classList.contains('subcon-group-header') &&
            (subconNormKey(srcSv) || _UNSET_KEY) !== tr.dataset.svKey) return null;   // destRow が取れないときの保険
        return { mark: tr, markCls: 'drag-over-bottom', insertBefore: first, cross };
      }

      if (tr.dataset.virtual) return null;              // 小計等は対象外
      if (dragSrcRows.includes(tr)) return null;        // ドラッグ中の行の上には出さない
      // 移動先の「グループの明細」＝その行（データ行）、または備考・小計行ならその直前のデータ行
      let destRow = tr;
      if (tr.dataset.type) {
        destRow = tr.previousElementSibling;
        while (destRow && !destRow.dataset.virtual && destRow.dataset.type) destRow = destRow.previousElementSibling;
        if (destRow && destRow.dataset.virtual) destRow = null;
      }
      let cross = null;
      if (srcSv !== null) {
        cross = crossFor(destRow);
        if (!destRow) return null;
      }
      const rect = tr.getBoundingClientRect();
      const after = y >= rect.top + rect.height / 2;
      let insertBefore = after ? tr.nextSibling : tr;
      while (insertBefore && insertBefore.dataset && insertBefore.dataset.virtual) {
        insertBefore = insertBefore.nextSibling;
      }
      return { mark: tr, markCls: after ? 'drag-over-bottom' : 'drag-over-top', insertBefore, cross };
    }

    // ---- 別グループへ移動するときの確認ダイアログ（「今後は確認しない」で省略可）----
    const CROSS_SKIP_KEY = 'fwd.dragMoveNoConfirm';
    const crossSkipped = () => { try { return localStorage.getItem(CROSS_SKIP_KEY) === '1'; } catch (e) { return false; } };
    function confirmCrossMove(cross, count) {
      if (crossSkipped()) return Promise.resolve({ ok: true, skipped: true });
      return new Promise(resolve => {
        const esc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const svLbl = v => v || '（サブコン未設定）', ptLbl = v => v || '（パターンなし）';
        const lines = [];
        if ((subconNormKey(cross.fromSv) || '') !== (subconNormKey(cross.sv) || '')) lines.push('サブコン：<b>' + esc(svLbl(cross.fromSv)) + '</b> → <b>' + esc(svLbl(cross.sv)) + '</b>');
        if ((subconNormKey(cross.fromPt) || '') !== (subconNormKey(cross.pt) || '')) lines.push('パターン：<b>' + esc(ptLbl(cross.fromPt)) + '</b> → <b>' + esc(ptLbl(cross.pt)) + '</b>');
        const w = document.createElement('div');
        w.id = 'crossMoveDlg'; w.className = 'cross-move-overlay';
        w.innerHTML = '<div class="cross-move-box" role="dialog" aria-label="別のグループへ移動">' +
          '<div class="cross-move-title">↔ 別のグループへ移動します</div>' +
          '<div class="cross-move-body">' + (count > 1 ? count + ' 行' : 'この行') + 'を、ドロップ先のグループの明細として移動します。<br>' +
            '<div class="cross-move-diff">' + lines.join('<br>') + '</div></div>' +
          '<label class="cross-move-skip"><input type="checkbox"> 今後は確認せずに移動する</label>' +
          '<div class="cross-move-actions"><button type="button" class="cross-move-cancel">キャンセル</button><button type="button" class="cross-move-ok">移動する</button></div></div>';
        (document.getElementById('tab-quote-make') || document.body).appendChild(w);
        const done = ok => { const skip = w.querySelector('input').checked; w.remove(); document.removeEventListener('keydown', onKey, true);
          if (ok && skip) { try { localStorage.setItem(CROSS_SKIP_KEY, '1'); } catch (e) {} }
          resolve({ ok, skipped: ok && skip }); };
        const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } else if (e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); done(true); } };
        document.addEventListener('keydown', onKey, true);
        w.addEventListener('click', e => { if (e.target === w) done(false); });
        w.querySelector('.cross-move-cancel').onclick = () => done(false);
        w.querySelector('.cross-move-ok').onclick = () => done(true);
        w.querySelector('.cross-move-ok').focus();
      });
    }

    // 承諾された別グループへの移動：行のサブコン・パターンをドロップ先に合わせ、位置へ入れる
    function applyCrossMove(moving, t, skipNow) {
      if (t.insertBefore && t.insertBefore.parentNode !== tbody) {
        if (typeof quoteShowToast === 'function') quoteShowToast('⚠️ 表が更新されたため移動できませんでした。もう一度ドラッグしてください', 'warn', 4000);
        return;
      }
      moving.forEach(srcTr => {
        if (!srcTr.dataset.type) {   // データ行：サブコン・パターンを移動先に合わせる（備考等の付随行は位置だけ運ぶ）
          const id = srcTr.id.replace('row-', '');
          const svEl = document.getElementById('sv-' + id), ptEl = document.getElementById('pt-' + id);
          if (svEl) svEl.value = t.cross.sv;
          if (ptEl) ptEl.value = t.cross.pt;
          delete srcTr.dataset.portPair;   // 旧データの港ペアはパターンへ統合済み扱い（移動先に合わせる）
        }
        tbody.insertBefore(srcTr, t.insertBefore);
      });
      updateTotals();
      renderSubconGroups();
      if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
      if (typeof scheduleSnapshot === 'function') scheduleSnapshot();   // 元に戻す（Ctrl+Z）の履歴へ
      if (typeof quoteShowToast === 'function') {
        const msg = '↔ 移動先のグループの明細に移しました（Ctrl+Z で元に戻せます）' + (skipNow ? '／今後は確認せずに移動します' : '');
        if (crossSkipped()) quoteShowToast(msg, 'success', 6000, { label: '確認を再開', fn: () => { try { localStorage.removeItem(CROSS_SKIP_KEY); } catch (e) {} quoteShowToast('別グループへ移動するときに確認を出します', 'info', 2500); } });
        else quoteShowToast(msg, 'success', 3500);
      }
    }

    // 行ドラッグを開始する（ハンドル列の pointerdown から呼ぶ）
    function beginRowDrag(tr, ev, multi) {
      dragSrcRow = tr;
      if (multi) {
        const myChk = tr.querySelector('.row-select-chk');
        if (myChk && myChk.checked) {
          const selected = Array.from(
            document.querySelectorAll('#tableBody tr .row-select-chk:checked')
          ).map(c => c.closest('tr')).filter(Boolean);
          dragSrcRows = selected.length > 1 ? selected : [tr];
        } else {
          dragSrcRows = [tr];
        }
        // 詳細行に子リマーク行がある場合は一緒に運ぶ
        const addedIds = new Set(dragSrcRows.map(r => r.id));
        const expanded = [];
        dragSrcRows.forEach(r => {
          expanded.push(r);
          if (!r.dataset.type) {
            getChildRemarks(r.id.replace('row-', '')).forEach(c => {
              if (!addedIds.has(c.id)) { expanded.push(c); addedIds.add(c.id); }
            });
          }
        });
        // 統合中の行は塊（統合先＋統合元）ごと動かす
        expanded.slice().forEach(r => {
          if (r.dataset.type) return;
          _unitNodes(r).forEach(n => { if (!addedIds.has(n.id)) { expanded.push(n); addedIds.add(n.id); } });
        });
        expanded.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1);
        dragSrcRows = expanded;
      } else {
        dragSrcRows = [tr];   // 小計・リマーク行は常に単独
      }
      const moving = dragSrcRows;
      let moved = false;
      const crossSkippedBefore = crossSkipped();   // このドラッグの開始時点で「確認しない」設定だったか（トースト文面用）

      window.startPointerDrag(ev, {
        onStart() { moving.forEach(r => r.classList.add('dragging')); },
        onMove(x, y) {
          window.pointerDragAutoScroll(y);
          const t = resolveTarget(x, y);
          if (!t) { clearMarks(); return; }
          if (_lastDragOverRow === t.mark && t.mark.classList.contains(t.markCls)) return;
          if (_lastDragOverRow && _lastDragOverRow !== t.mark) {
            _lastDragOverRow.classList.remove('drag-over-top', 'drag-over-bottom', 'drag-over-cross');
          }
          t.mark.classList.remove('drag-over-top', 'drag-over-bottom', 'drag-over-cross');
          t.mark.classList.add(t.markCls);
          if (t.cross) t.mark.classList.add('drag-over-cross');   // 別グループへ（確認あり）の目印
          _lastDragOverRow = t.mark;
        },
        onDrop(x, y) {
          const t = resolveTarget(x, y);
          if (t && t.cross) {
            // 別のサブコン／パターンへ：確認（省略設定なら即移動）してから、移動先のグループの明細にする。
            // 確認は非同期のため、ここでは何も動かさない（onEnd は moved=false で何も再描画しない）
            const nData = moving.filter(r => !r.dataset.type).length;
            confirmCrossMove(t.cross, nData).then(r => { if (r.ok) applyCrossMove(moving, t, r.skipped && !crossSkippedBefore); });
            return;
          }
          if (t) {
            moving.forEach(srcTr => { tbody.insertBefore(srcTr, t.insertBefore); });
            moved = true;
          } else if (typeof quoteShowToast === 'function') {
            quoteShowToast('⚠️ この位置には移動できません', 'warn', 2400);
          }
        },
        onEnd() {
          resetDrag();
          // 実際に動いていないなら再計算・再描画はしない（大きい表での無駄な固まりを防ぐ）
          if (!moved) return;
          updateTotals();
          renderSubconGroups();
          if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
        },
      });
    }

    // ハンドル列の pointerdown を委譲で受ける。
    // ⠿ 要素ピンポイントではなくハンドル列（セル）全体を起点にする理由：
    // 行にホバーすると .row-acts のボタン群（👁🔍✓➕📋🗑️）が display:none から現れ、
    // セルの中身が縦に伸びる。セルは vertical-align:middle なので ⠿ は押す前に
    // 上へずれ、狙った位置には .row-acts が来る。ピンポイント判定では掴めない。
    tbody.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const t = e.target;
      if (!t || typeof t.closest !== 'function') return;
      if (t.closest('button, input, select, textarea, a')) return;   // クリック操作を邪魔しない
      const cell = t.closest('td.handle-cell, td.subtotal-drag-cell, td.remark-drag-cell');
      if (!cell) return;
      const tr = cell.closest('tr');
      if (!tr) return;
      e.preventDefault();
      beginRowDrag(tr, e, !tr.dataset.type);
    });
  }

  function initDrag(tr) {
    initTableDragDelegation();
    // ネイティブ D&D を確実に無効化（過去に draggable="true" を付けていた行の後始末も兼ねる）
    tr.setAttribute('draggable', 'false');

    // ▲▼ ボタンによる行移動
    const upBtn   = tr.querySelector('.row-move-up');
    const downBtn = tr.querySelector('.row-move-down');
    if (upBtn)   upBtn.addEventListener('click',  () => moveRow(tr, -1));
    if (downBtn) downBtn.addEventListener('click', () => moveRow(tr, +1));
  }

  // 行を「見積書（客先出力）に出さない」状態に切り替える。
  // 作業テーブル・社内プレビューには目印付きで残り、合計・PDF・Excel・CSV・客先プレビューからは除外。
  // 「見積書に出さない」ボタンのアイコン（👁／🚫）と文字ラベルを切り替える。
  // ラベル付きの表示（.row-act-ico／.row-act-label）が無い場合は、従来どおりボタンの文字そのものを書き換える。
  function _setHideBtnIcon(btn, hidden) {
    const ico = btn.querySelector('.row-act-ico'), lab = btn.querySelector('.row-act-label');
    if (ico) { ico.textContent = hidden ? '🚫' : '👁'; if (lab) lab.textContent = hidden ? '見積書に出す' : '見積書に出さない'; }
    else btn.textContent = hidden ? '🚫' : '👁';
  }
  window._setHideBtnIcon = _setHideBtnIcon;

  function toggleRowHideQuote(btn) {
    const tr = btn?.closest('tr');
    if (!tr) return;
    const hidden = tr.dataset.hideQuote === '1';
    if (hidden) {
      delete tr.dataset.hideQuote;
      tr.classList.remove('row-hidden-quote');
      btn.classList.remove('is-on');
      _setHideBtnIcon(btn, false);
      btn.title = 'この行を見積書（プレビュー客先表示・PDF・Excel・CSV）に出力しない';
    } else {
      tr.dataset.hideQuote = '1';
      tr.classList.add('row-hidden-quote');
      btn.classList.add('is-on');
      _setHideBtnIcon(btn, true);
      btn.title = '見積書で非表示中（クリックで出力に戻す）';
    }
    _recordPatternHideState(tr, btn);
    updateTotals();   // グループ小計（_updateGroupSums）も内部で更新される
    // ※ renderSubconGroups() は呼ばない：行の並べ替え（同名サブコンの集約）が走り、
    //   下方の行が上のグループへ移動してしまうため。非表示は並び順を変える操作ではない。
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.toggleRowHideQuote = toggleRowHideQuote;

  // ユーザーがこの行の見積書 表示/非表示（👁/🚫）を直接切り替えた場合のみ、
  // 現在アクティブな物量パターンへ紐付けを記録する（_recordPatternQty と同じ考え方）。
  // toggleRowHideQuote は内部の再計算経路からは呼ばれず、常にユーザー操作起点のため
  // ここに直接記録ロジックを置いてよい（onPay のような誤記録の懸念が無い）。
  function _recordPatternHideState(tr, btn) {
    if (typeof _packingPatterns === 'undefined' || _packingPatterns.length < 2) return;
    const pat = _packingPatterns[_packingActiveIdx];
    const uid = tr.querySelector('[data-field="uid"]')?.value;
    if (!pat || !uid) return;
    if (!pat.hideLinks) pat.hideLinks = {};
    pat.hideLinks[uid] = tr.dataset.hideQuote === '1';
    if (btn) {
      btn.classList.add('hide-pattern-linked');
      btn.classList.remove('hide-pattern-needs-check');
    }
  }

  // 行 ID 指定で見積書非表示をトグル（右カラム ジャンプタブ等の外部 UI 用）。
  // テーブル行のボタンがあればそれを押して既存ロジックを共用し、無ければ dataset を直接操作。
  function toggleRowHideQuoteById(rowId) {
    const tr = document.getElementById('row-' + String(rowId).replace(/^row-/, ''));
    if (!tr) return false;
    const btn = tr.querySelector('.row-hidequote-btn');
    if (btn) { toggleRowHideQuote(btn); }
    else {
      const hidden = tr.dataset.hideQuote === '1';
      if (hidden) { delete tr.dataset.hideQuote; tr.classList.remove('row-hidden-quote'); }
      else { tr.dataset.hideQuote = '1'; tr.classList.add('row-hidden-quote'); }
      _recordPatternHideState(tr);
      updateTotals();
      if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    }
    return tr.dataset.hideQuote === '1';
  }
  window.toggleRowHideQuoteById = toggleRowHideQuoteById;

  // ========== 行の統合（複数行を1行にまとめたことを視覚的に示す） ==========
  // 「👁/🚫 見積書非表示」だけでは、単に非表示にした行なのか、他の行へ内容を
  // まとめた（統合した）意図的な操作なのかが区別できない。統合された行には
  // dataset.mergedInto（統合先行の uid）を付けたうえで見積書非表示（hideQuote）
  // にし、統合先行には件数バッジ、統合された行には「統合先：◯◯」ラベルを表示する。
  // 仕入・売は「統合先＋統合される行」全体の合計（JPY換算）を統合先行へ一度だけ
  // 反映する（以降はライブ同期せず、通常の行と同じように自由に編集できる）。
  function mergeSelectedRows(rowIds) {
    const ids = Array.from(new Set((rowIds || []).map(id => String(id).replace(/^row-/, ''))));
    if (ids.length < 2) {
      if (typeof quoteShowToast === 'function') quoteShowToast('⚠️ 統合するには2行以上選択してください', 'warn');
      return;
    }
    const trs = ids.map(id => document.getElementById('row-' + id)).filter(Boolean);
    if (trs.length < 2) return;
    if (trs.some(tr => tr.dataset.mergedInto)) {
      if (typeof quoteShowToast === 'function') quoteShowToast('⚠️ すでに統合済みの行が含まれています。先に統合を解除してください', 'warn');
      return;
    }
    const parentTr = trs[0];
    const parentId = parentTr.id.replace('row-', '');
    const childTrs = trs.slice(1);

    // 選択行全体（統合先を含む）の仕入通貨・売通貨がすべて一致していれば、
    // 換算せずその通貨のまま合算する（無用なJPY強制変換・換算誤差を避ける）。
    // 通貨が混在している場合のみ、従来通りJPYへ換算して合算する。
    const rowCcys = trs.map(tr => {
      const id = tr.id.replace('row-', '');
      return {
        pc: document.getElementById(`pc-${id}`)?.value || 'JPY',
        bc: document.getElementById(`bc-${id}`)?.value || 'JPY',
      };
    });
    const commonCcy = rowCcys[0].pc;
    const sameCurrency = rowCcys.every(c => c.pc === commonCcy && c.bc === commonCcy);
    const targetCcy = sameCurrency ? commonCcy : 'JPY';

    // 選択行全体（統合先を含む）の仕入・売合計を算出
    let totalCost = 0, totalBill = 0, fxMissing = false;
    trs.forEach(tr => {
      const id = tr.id.replace('row-', '');
      const pq = val(`pq-${id}`), pp = val(`pp-${id}`);
      const bq = val(`bq-${id}`), bp = val(`bp-${id}`);
      const cost = applyRowMin(pq * pp, id, 'cost'), bill = applyRowMin(bq * bp, id, 'sell');
      if (sameCurrency) {
        totalCost += cost;
        totalBill += bill;
      } else {
        const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
        const bc = document.getElementById(`bc-${id}`)?.value || 'JPY';
        const costJpy = pc === 'JPY' ? cost : (typeof toJPY === 'function' ? toJPY(cost, pc) : NaN);
        const billJpy = bc === 'JPY' ? bill : (typeof toJPY === 'function' ? toJPY(bill, bc) : NaN);
        if (isNaN(costJpy) || isNaN(billJpy)) fxMissing = true;
        else { totalCost += costJpy; totalBill += billJpy; }
      }
    });
    // JPYは整数、外貨はセント単位まで丸める
    const roundCcy = v => targetCcy === 'JPY' ? Math.round(v) : Math.round(v * 100) / 100;

    // 統合先行を合計値へ上書き（独立通貨モードは解除し、連動モード・共通通貨へ統一）
    delete parentTr.dataset.bcIndep;
    if (typeof _setRowBcIndepUI === 'function') _setRowBcIndepUI(parentId, false);
    const pcEl = document.getElementById('pc-' + parentId);
    const pqEl = document.getElementById('pq-' + parentId);
    const ppEl = document.getElementById('pp-' + parentId);
    const mkEl = document.getElementById('mk-' + parentId);
    if (pcEl) pcEl.value = targetCcy;
    if (pqEl) pqEl.value = 1;
    if (ppEl) ppEl.value = roundCcy(totalCost);
    if (mkEl) mkEl.value = roundCcy(totalBill - totalCost);
    onPay(parentId);

    // 統合元の品名を備考へ自動記録（すでに備考があるときは上書きしない）
    const ntEl = document.getElementById('nt-' + parentId);
    if (ntEl && !ntEl.value.trim()) {
      const names = childTrs
        .map(tr => (document.getElementById('nm-' + tr.id.replace('row-', ''))?.value || '').trim())
        .filter(Boolean);
      if (names.length) ntEl.value = '統合元：' + names.join('＋');
    }

    const parentUid = document.getElementById('uid-' + parentId)?.value || parentId;
    childTrs.forEach(tr => {
      const id = tr.id.replace('row-', '');
      tr.dataset.mergedInto = parentUid;
      tr.dataset.hideQuote  = '1';
      tr.classList.add('row-hidden-quote', 'row-merged-child');
      const hb = tr.querySelector('.row-hidequote-btn');
      if (hb) { hb.classList.add('is-on'); _setHideBtnIcon(hb, true); hb.title = '統合済み（クリックで統合を解除せず単に出力に戻すことも可能）'; }
      const chk = tr.querySelector('.row-select-chk');
      if (chk) chk.checked = false;   // 統合後は選択状態を解除（選択ツールバーの誤操作防止）
    });

    childTrs.forEach(_mergeSnap);
    // 統合元は統合先の直後にまとめ、サブコン・パターンも統合先に合わせる（統合中は 1 つの塊として動くため）
    let alignedSv = false;
    {
      const psv = document.getElementById('sv-' + parentId)?.value || '', ppt = document.getElementById('pt-' + parentId)?.value || '';
      let anchorNode = parentTr;
      getChildRemarks(parentId).forEach(c => { anchorNode = c; });
      childTrs.forEach(tr => {
        const cid = tr.id.replace('row-', '');
        const sEl = document.getElementById('sv-' + cid), tEl = document.getElementById('pt-' + cid);
        if (sEl && (sEl.value || '') !== psv) { sEl.value = psv; alignedSv = true; }
        if (tEl && (tEl.value || '') !== ppt) { tEl.value = ppt; alignedSv = true; }
        [tr, ...getChildRemarks(cid)].forEach(n => { anchorNode.insertAdjacentElement('afterend', n); anchorNode = n; });
      });
      if (typeof renderSubconGroups === 'function') renderSubconGroups();
    }
    refreshMergeBadges();
    updateTotals();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof quoteShowToast === 'function') {
      const label = (document.getElementById('nm-' + parentId)?.value || '').trim() || '（無題）';
      const warn = fxMissing ? '\n⚠️ 為替レート未取得の通貨があり、合算額がずれている可能性があります。確認してください' : '';
      quoteShowToast('🔗 ' + childTrs.length + ' 行を「' + label + '」へ統合しました（解除するまで 1 つの塊として動きます）' + (alignedSv ? '\n統合元のサブコン・パターンは統合先に合わせました' : '') + warn, fxMissing ? 'warn' : 'success', fxMissing ? 6000 : 3500);
    }
  }
  window.mergeSelectedRows = mergeSelectedRows;

  // 統合を解除：対象行を通常表示へ戻す（金額はそのまま。統合先行の金額は自動では
  // 戻さない＝統合後に統合先を編集している場合があるため、意図せず上書きしない）
  function unmergeRow(rowId) {
    const tr = document.getElementById('row-' + String(rowId).replace(/^row-/, ''));
    if (!tr || !tr.dataset.mergedInto) return;
    _mergeSubtractChild(tr);   // 統合先の合計から、この行の分を差し引く
    delete tr.dataset.mergedInto;
    delete tr.dataset.hideQuote;
    tr.classList.remove('row-hidden-quote', 'row-merged-child');
    const hb = tr.querySelector('.row-hidequote-btn');
    if (hb) { hb.classList.remove('is-on'); _setHideBtnIcon(hb, false); hb.title = 'この行を見積書（プレビュー客先表示・PDF・Excel・CSV）に出力しない'; }
    refreshMergeBadges();
    updateTotals();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof quoteShowToast === 'function') quoteShowToast('🔓 統合を解除しました', 'success', 2500);
  }
  window.unmergeRow = unmergeRow;

  // 統合バッジ（統合先：🔗 N行を統合 / 統合された行：↳ 🔗 統合先：◯◯）を全行ぶん再描画。
  // 統合先の行が削除されて参照が宙に浮いた場合は、統合を自動解除して通常表示に戻す。
  function refreshMergeBadges() {
    const tbody = document.getElementById('tableBody');
    if (!tbody) return;
    const rows = Array.from(tbody.querySelectorAll('tr[id^="row-"]')).filter(tr => !tr.dataset.type);
    const nameByUid = {};
    rows.forEach(tr => {
      const id = tr.id.replace('row-', '');
      const uid = document.getElementById('uid-' + id)?.value || id;
      nameByUid[uid] = (document.getElementById('nm-' + id)?.value || '').trim() || '（無題）';
    });
    // 統合先が消えている行は自動的に統合解除する
    let orphaned = 0;
    rows.forEach(tr => {
      if (tr.dataset.mergedInto && !(tr.dataset.mergedInto in nameByUid)) {
        delete tr.dataset.mergedInto;
        delete tr.dataset.hideQuote;
        tr.classList.remove('row-hidden-quote', 'row-merged-child');
        const hb = tr.querySelector('.row-hidequote-btn');
        if (hb) { hb.classList.remove('is-on'); _setHideBtnIcon(hb, false); }
        orphaned++;
      }
    });
    if (orphaned && typeof quoteShowToast === 'function') {
      quoteShowToast('🔗 統合先の行が削除されたため、' + orphaned + ' 行の統合を自動解除しました', 'info', 4500);
    }
    const childCount = {};
    rows.forEach(tr => {
      if (tr.dataset.mergedInto) childCount[tr.dataset.mergedInto] = (childCount[tr.dataset.mergedInto] || 0) + 1;
    });
    rows.forEach(tr => {
      const id = tr.id.replace('row-', '');
      const nmEl = document.getElementById('nm-' + id);
      if (!nmEl) return;
      let badge = tr.querySelector('.row-merge-badge');
      // 印は品名の欄のすぐ後ろに置く。元に戻す／やり直し・案件を開くで表を組み直すと、印を作ったあとで
      // 新しい画面（cost-a.js）が品名の欄だけを別の箱（.ca-name）へ移し、印が取り残されて CSS で隠れていた
      // （［統合解除］が見えず押せない・2026-12）。ずれていたら品名の欄の後ろへ戻す。
      if (badge && badge.previousElementSibling !== nmEl) nmEl.insertAdjacentElement('afterend', badge);
      if (tr.dataset.mergedInto) {
        const parentLabel = nameByUid[tr.dataset.mergedInto] || '';
        if (!badge) {
          badge = document.createElement('div');
          badge.className = 'row-merge-badge';
          nmEl.insertAdjacentElement('afterend', badge);
        }
        badge.className = 'row-merge-badge row-merge-badge--child';
        badge.innerHTML = '';
        const label = document.createElement('span');
        label.className = 'row-merge-badge-label';
        label.textContent = '↳ 🔗 統合先：' + parentLabel;
        const undoBtn = document.createElement('button');
        undoBtn.type = 'button';
        undoBtn.className = 'row-merge-undo-btn';
        undoBtn.title = '統合を解除（この行を通常表示に戻す）';
        undoBtn.textContent = '統合解除';
        undoBtn.addEventListener('click', e => { e.stopPropagation(); unmergeRow(id); });
        badge.appendChild(label);
        badge.appendChild(undoBtn);
      } else {
        const uid = document.getElementById('uid-' + id)?.value || id;
        const n = childCount[uid] || 0;
        if (n > 0) {
          if (!badge) {
            badge = document.createElement('div');
            badge.className = 'row-merge-badge';
            nmEl.insertAdjacentElement('afterend', badge);
          }
          badge.className = 'row-merge-badge row-merge-badge--parent';
          const childNames = rows.filter(t => t.dataset.mergedInto === uid)
            .map(t => (document.getElementById('nm-' + t.id.replace('row-', ''))?.value || '').trim())
            .filter(Boolean);
          badge.textContent = '🔗 ' + n + '行を統合';
          badge.title = childNames.length ? '統合元：' + childNames.join('、') : '';
        } else if (badge) {
          badge.remove();
        }
      }
    });
  }
  window.refreshMergeBadges = refreshMergeBadges;

  // ========== 統合元の金額を変えたら、統合先へも反映する（連動・2026-11） ==========
  // 統合先の仕入・乗せ幅は「統合先＋統合元」の合計。統合元の数量・単価・通貨・乗せ幅・MINを変えると、
  // 変える前後の差（円換算せず統合先の通貨へ換算）を統合先の仕入単価・乗せ幅へ足し引きする。
  // 差分方式なので、統合後に統合先を手で直していても、その調整は消えない。
  // 変える前の値は「入力欄に焦点が入った時点」（focusin）と統合した時点で、統合元の行に控える（dataset.mergeContrib）。
  function _mergeContribOf(tr) {
    const id = tr.id.replace('row-', '');
    const pq = val('pq-' + id), pp = val('pp-' + id), bq = val('bq-' + id), bp = val('bp-' + id);
    return {
      cost: applyRowMin(pq * pp, id, 'cost'),
      bill: applyRowMin(bq * bp, id, 'sell'),
      pc: document.getElementById('pc-' + id)?.value || 'JPY',
      bc: document.getElementById('bc-' + id)?.value || 'JPY',
    };
  }
  function _mergeSnap(tr) {
    try { tr.dataset.mergeContrib = JSON.stringify(_mergeContribOf(tr)); } catch (e) {}
  }
  function _mergeConv(amount, from, to) {
    if (from === to) return amount;
    const a = from === 'JPY' ? 1 : toJPY(1, from), b = to === 'JPY' ? 1 : toJPY(1, to);
    if (!(a > 0) || !(b > 0) || isNaN(a) || isNaN(b)) return NaN;
    return amount * a / b;
  }
  function syncMergedParent(childTr) {
    if (!childTr || !childTr.dataset.mergedInto) return;
    let old; try { old = JSON.parse(childTr.dataset.mergeContrib || 'null'); } catch (e) { old = null; }
    const now = _mergeContribOf(childTr);
    if (!old) { childTr.dataset.mergeContrib = JSON.stringify(now); return; }
    if (old.cost === now.cost && old.bill === now.bill && old.pc === now.pc && old.bc === now.bc) return;
    return _mergeApplyDelta(childTr, old, now);
  }
  // 統合元の寄与が old → now に変わった分（now が 0 なら取り除く）を統合先の仕入単価・乗せ幅へ反映する
  function _mergeApplyDelta(childTr, old, now) {
    const parentTr = Array.from(document.querySelectorAll('#tableBody tr[id^="row-"]'))
      .find(t => !t.dataset.type && (document.getElementById('uid-' + t.id.replace('row-', ''))?.value || t.id.replace('row-', '')) === childTr.dataset.mergedInto);
    if (!parentTr) return;
    const pid = parentTr.id.replace('row-', '');
    const pcEl = document.getElementById('pc-' + pid), bcEl = document.getElementById('bc-' + pid);
    const ppEl = document.getElementById('pp-' + pid), mkEl = document.getElementById('mk-' + pid);
    if (!pcEl || !ppEl || !mkEl) return;
    const pCcy = pcEl.value || 'JPY', bCcy = (bcEl && bcEl.value) || pCcy;
    if (parentTr.dataset.bcIndep || pCcy !== bCcy) {
      if (typeof quoteShowToast === 'function') quoteShowToast('⚠️ 統合先の仕入・売の通貨が別になっているため、統合先へは自動で反映しませんでした', 'warn', 4500);
      childTr.dataset.mergeContrib = JSON.stringify(now);
      return;
    }
    const costD = _mergeConv(now.cost, now.pc, pCcy) - _mergeConv(old.cost, old.pc, pCcy);
    const billD = _mergeConv(now.bill, now.bc, pCcy) - _mergeConv(old.bill, old.bc, pCcy);
    if (isNaN(costD) || isNaN(billD)) {
      if (typeof quoteShowToast === 'function') quoteShowToast('⚠️ 為替レートが未取得の通貨があるため、統合先へは反映できませんでした', 'warn', 4500);
      return;
    }
    const pq = val('pq-' + pid) || 1;
    const rnd = v => pCcy === 'JPY' ? Math.round(v) : Math.round(v * 100) / 100;
    ppEl.value = rnd(val('pp-' + pid) + costD / pq);
    mkEl.value = rnd(val('mk-' + pid) + (billD - costD) / pq);
    onPay(pid);
    childTr.dataset.mergeContrib = JSON.stringify(now);
    updateTotals();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  // 統合解除：その統合元が統合先の合計へ足していた分を、統合先から差し引く（統合先の手調整は残る）
  function _mergeSubtractChild(childTr) {
    let old; try { old = JSON.parse(childTr.dataset.mergeContrib || 'null'); } catch (e) { old = null; }
    if (!old) old = _mergeContribOf(childTr);
    const r = _mergeApplyDelta(childTr, old, { cost: 0, bill: 0, pc: old.pc, bc: old.bc });
    delete childTr.dataset.mergeContrib;
    return r;
  }
  window.syncMergedParent = syncMergedParent;
  (function wireMergeSync() {
    const tbody = document.getElementById('tableBody');
    if (!tbody || tbody.dataset.mergeSyncWired) return;
    tbody.dataset.mergeSyncWired = '1';
    const childOf = e => { const tr = e.target && e.target.closest && e.target.closest('tr[id^="row-"]'); return tr && tr.dataset.mergedInto ? tr : null; };
    tbody.addEventListener('focusin', e => { const tr = childOf(e); if (tr) _mergeSnap(tr); });
    const run = e => { const tr = childOf(e); if (tr) syncMergedParent(tr); };
    tbody.addEventListener('input', run);
    tbody.addEventListener('change', run);
    // 統合中の行のサブコン・パターンを変えたら、塊の全員に合わせる（別グループに分かれて塊が崩れないように）
    tbody.addEventListener('change', e => {
      const f = e.target && e.target.dataset && e.target.dataset.field;
      if (f !== 'sv' && f !== 'pt') return;
      const tr = e.target.closest('tr[id^="row-"]');
      if (!tr || tr.dataset.type || !_mergeKeyOf(tr)) return;
      const v = e.target.value;
      let changed = false;
      _unitNodes(tr).forEach(n => {
        if (n.dataset.type || n === tr) return;
        const el = document.getElementById(f + '-' + n.id.replace('row-', ''));
        if (el && el.value !== v) { el.value = v; changed = true; }
      });
      if (changed && typeof renderSubconGroups === 'function') renderSubconGroups();
    });
  })();

  // 明細行を同一グループ内で並べ替え（右カラム ジャンプタブのドラッグ用）。
  // グループ跨ぎ（サブコン/パターンが異なる移動）はテーブル本体のドラッグと同じく禁止し false を返す。
  // 同一グループ（サブコン正規化キー＋パターン内側キー）に属するかを判定。
  // ドラッグ中の dragover から毎フレーム呼ぶため、DOM 参照のみで副作用なし。
  function canMoveTableRowWithinGroup(srcRowId, targetRowId) {
    const src = document.getElementById('row-' + String(srcRowId).replace(/^row-/, ''));
    const tgt = document.getElementById('row-' + String(targetRowId).replace(/^row-/, ''));
    if (!src || !tgt || src === tgt) return false;
    return subconNormKey(_rowSubcon(src) ?? '') === subconNormKey(_rowSubcon(tgt) ?? '')
        && (_rowInnerKey(src) || '') === (_rowInnerKey(tgt) || '');
  }
  window.canMoveTableRowWithinGroup = canMoveTableRowWithinGroup;

  function moveTableRowWithinGroup(srcRowId, targetRowId, placeAfter) {
    const tbody = document.getElementById('tableBody');
    if (!tbody) return false;
    const src = document.getElementById('row-' + String(srcRowId).replace(/^row-/, ''));
    const tgt = document.getElementById('row-' + String(targetRowId).replace(/^row-/, ''));
    if (!src || !tgt || src === tgt) return false;
    if (!canMoveTableRowWithinGroup(srcRowId, targetRowId)) return false;
    // src に付随する子リマーク行（統合中なら統合先・統合元の塊ごと）も一緒に運ぶ。挿入位置は tgt（の塊）の前／後。
    // （仮想行スキップは不要：renderSubconGroups が直後に仮想行を再構築するため）
    const block = _unitNodes(src);
    if (block.includes(tgt)) return false;
    const tgtUnit = _unitNodes(tgt);
    const anchor = placeAfter ? tgtUnit[tgtUnit.length - 1].nextSibling : tgtUnit[0];
    block.forEach(node => { tbody.insertBefore(node, anchor); });
    updateTotals();
    renderSubconGroups();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
    return true;
  }
  window.moveTableRowWithinGroup = moveTableRowWithinGroup;

  // 行を「要調査（後で記入）」状態に切り替える。
  // サーチャージ等、最新情報を調べてから埋める項目を見失わないための目印。
  // 合計・出力には通常どおり含まれるが、視覚的に強調し、出力前ゲートで警告される。
  function toggleRowPending(btn) {
    const tr = btn?.closest('tr');
    if (!tr) return;
    const on = tr.dataset.pending === '1';
    if (on) {
      delete tr.dataset.pending;
      tr.classList.remove('row-pending');
      btn.classList.remove('is-on');
      btn.title = '後で調べて記入（要調査マーク）。サーチャージ等、最新情報を調べてから埋める項目に。';
    } else {
      tr.dataset.pending = '1';
      tr.classList.add('row-pending');
      btn.classList.add('is-on');
      btn.title = '要調査（後で記入）中。最新情報を調べたらクリックで解除。';
      // 完了と要調査は排他：要調査にしたら完了マークを外す
      if (tr.dataset.done === '1') {
        delete tr.dataset.done; delete tr.dataset.doneAt; delete tr.dataset.doneBy;
        tr.classList.remove('row-input-done');
        _syncDoneBtn(tr);
        if (typeof updateDoneCounter === 'function') updateDoneCounter();
      }
    }
    updatePendingCounter();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.toggleRowPending = toggleRowPending;

  // ===== 入力完了の記録（いつ・だれが押したか）=====
  // 「入力完了」を押した日時とユーザー（ログイン中の Google アカウントのメール）を、行に持つ（data-done-at／data-done-by）。
  // 保存は行オブジェクトの doneAt／doneBy。ログインしていないときはユーザーなし（日時だけ）。解除すると記録も消える。
  // 以前は行ごとの「更新日」（lu）を手で付けていたが、廃止し、この記録に置き換えた。
  const _DONE_TIP_OFF = '入力完了の目印。作成を再開したとき、どこまで終わったか分かります。押すと日時とユーザー名が記録されます（もう一度クリックで解除）。';
  function _doneMe() {
    try { const u = typeof window.cloudCurrentUser === 'function' ? window.cloudCurrentUser() : null; return (u && u.email) || ''; } catch (e) { return ''; }
  }
  function _doneNameOf(email) {
    if (!email) return '';
    if (typeof window.cloudNameFor === 'function') { const n = window.cloudNameFor(email); if (n && n !== '—') return n; }
    return String(email).split('@')[0];
  }
  // 「11/13 14:05」（今年でなければ「2025/11/13 14:05」）
  function _doneWhen(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return '';
    const z = n => String(n).padStart(2, '0');
    const y = d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() + '/' : '';
    return y + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + z(d.getHours()) + ':' + z(d.getMinutes());
  }
  // 行の入力完了の記録：{ at, by, name, when, text }（完了マークが無い行・記録の無い旧データは null）
  function rowDoneInfo(tr) {
    if (!tr || tr.dataset.done !== '1') return null;
    const at = tr.dataset.doneAt || '', by = tr.dataset.doneBy || '';
    const when = _doneWhen(at), name = _doneNameOf(by);
    if (!when && !name) return null;
    return { at, by, name, when, text: [when, name].filter(Boolean).join(' ') };
  }
  window.rowDoneInfo = rowDoneInfo;
  // 日時とユーザー（メール）を「11/13 14:05」「山田太郎」の形にする（類似案件のプレビューでも使う）
  window.rowDoneFormat = function (at, by) {
    const when = _doneWhen(at), name = _doneNameOf(by);
    return { when, name, text: [when, name].filter(Boolean).join(' ') };
  };
  // 類似案件から行をインポートしたとき、引用元で「入力完了」が押されていた日時・ユーザー・案件名を、
  // この行に「引用元の入力完了」として持つ（data-src-done-at／-by／-from）。この案件ではまだ確認していない行なので、
  // 入力完了マーク自体は付けない。インポートした人が内容の鮮度（いつ確認された情報か）を判断するための情報。
  // 自分で「入力完了」を押す（＝この案件で確認した）と、この記録は自分の記録に置き換わって消える。
  function rowSrcDoneInfo(tr) {
    if (!tr || !tr.dataset.srcDoneAt) return null;
    const f = window.rowDoneFormat(tr.dataset.srcDoneAt, tr.dataset.srcDoneBy || '');
    if (!f.when && !f.name) return null;
    const from = tr.dataset.srcFrom || '';
    return { at: tr.dataset.srcDoneAt, by: tr.dataset.srcDoneBy || '', from, when: f.when, name: f.name, text: f.text,
             tip: '引用元の入力完了：' + f.text + (from ? '（案件「' + from + '」）' : '') + '\nこの案件ではまだ確認していません。内容を確かめて「入力完了」を押すと、この記録は自分の記録に置き換わります。' };
  }
  window.rowSrcDoneInfo = rowSrcDoneInfo;
  function _clearSrcDone(tr) {
    delete tr.dataset.srcDoneAt; delete tr.dataset.srcDoneBy; delete tr.dataset.srcFrom;
    tr.classList.remove('row-src-done');
  }
  window.rowClearSrcDone = _clearSrcDone;
  // 完了ボタンの吹き出し（title）を、いまの状態に合わせる
  function _syncDoneBtn(tr) {
    const btn = tr && tr.querySelector('.row-done-btn');
    if (!btn) return;
    const on = tr.dataset.done === '1';
    btn.classList.toggle('is-on', on);
    const info = rowDoneInfo(tr);
    btn.title = on ? ('入力完了' + (info ? '（' + info.text + '）' : '') + '（クリックで解除）') : _DONE_TIP_OFF;
  }
  window.rowSyncDoneBtn = _syncDoneBtn;

  // 行を「入力完了」状態に切り替える。作成再開時にどこまで終わったかの目印。押した日時とユーザーも記録する。
  // 合計・出力には通常どおり含まれる（純粋な作業マーカー）。要調査とは排他。
  function toggleRowDone(btn) {
    const tr = btn?.closest('tr');
    if (!tr) return;
    const on = tr.dataset.done === '1';
    if (on) {
      delete tr.dataset.done; delete tr.dataset.doneAt; delete tr.dataset.doneBy;
      tr.classList.remove('row-input-done');
    } else {
      _clearSrcDone(tr);
      tr.dataset.done = '1';
      tr.dataset.doneAt = new Date().toISOString();
      const me = _doneMe();
      if (me) tr.dataset.doneBy = me; else delete tr.dataset.doneBy;
      tr.classList.add('row-input-done');
      // 完了と要調査は排他：完了にしたら要調査マークを外す
      if (tr.dataset.pending === '1') {
        delete tr.dataset.pending;
        tr.classList.remove('row-pending');
        const pb = tr.querySelector('.row-pending-btn');
        if (pb) { pb.classList.remove('is-on'); pb.title = '後で調べて記入（要調査マーク）。サーチャージ等、最新情報を調べてから埋める項目に。'; }
        updatePendingCounter();
      }
    }
    _syncDoneBtn(tr);
    updateDoneCounter();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.toggleRowDone = toggleRowDone;

  // 行アイコンからの 追加(➕)／複製(📋)／削除(🗑️)
  function rowAddBelow(btn) {
    const tr = btn?.closest('tr');
    if (!tr) return;
    const id = tr.id.replace('row-', '');
    const newId = addRowAfter(id);
    updateTotals();
    const savedScrollY = window.scrollY;
    renderSubconGroups();
    window.scrollTo({ top: savedScrollY, behavior: 'instant' });
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    setTimeout(() => document.getElementById(`nm-${newId}`)?.focus(), 0);
  }
  window.rowAddBelow = rowAddBelow;

  function rowDuplicate(btn) {
    const tr = btn?.closest('tr');
    if (!tr) return;
    duplicateRow(tr.id.replace('row-', ''));  // 内部で renderSubconGroups + 自動保存
    updateTotals();
  }
  window.rowDuplicate = rowDuplicate;

  function rowDelete(btn) {
    const tr = btn?.closest('tr');
    if (!tr) return;
    const id = tr.id.replace('row-', '');
    if (!window.confirm('この行を削除します。よろしいですか？')) return;
    delRow(id);
    const savedScrollY = window.scrollY;
    renderSubconGroups();
    window.scrollTo({ top: savedScrollY, behavior: 'instant' });
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.rowDelete = rowDelete;

  // 入力完了の進捗バッジ（完了件数 / データ行総数）を更新。0 行なら非表示。
  function updateDoneCounter() {
    if (_quoteBulkUpdate) return;   // 一括更新中はまとめて後で 1 回だけ実行する
    const dataRows = document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])');
    const total = dataRows.length;
    let done = 0;
    dataRows.forEach(tr => { if (tr.dataset.done === '1') done++; });
    const ind = document.getElementById('doneIndicator');
    if (ind) ind.hidden = (done === 0);
    const dc = document.getElementById('doneCount');  if (dc) dc.textContent = done;
    const dt = document.getElementById('doneTotal');  if (dt) dt.textContent = total;
    const rst = document.getElementById('doneResetBtn');
    if (rst) rst.hidden = (done === 0);
  }
  window.updateDoneCounter = updateDoneCounter;

  // 入力完了マークを全行分まとめて解除する（過去案件のコピー直後の一括リセット等に使用）。
  function clearAllDoneMarks() {
    const dataRows = document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])');
    let count = 0;
    dataRows.forEach(tr => {
      if (tr.dataset.done !== '1') return;
      delete tr.dataset.done; delete tr.dataset.doneAt; delete tr.dataset.doneBy;
      tr.classList.remove('row-input-done');
      _syncDoneBtn(tr);
      count++;
    });
    updateDoneCounter();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
    if (window.quoteShowToast) quoteShowToast('✅ 入力完了マークを' + count + '件解除しました', 'success');
    return count;
  }
  window.clearAllDoneMarks = clearAllDoneMarks;

  function confirmClearAllDoneMarks() {
    const dataRows = document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])');
    const doneCount = Array.from(dataRows).filter(tr => tr.dataset.done === '1').length;
    if (!doneCount) { if (window.quoteShowToast) quoteShowToast('入力完了マークの付いた行がありません', 'info'); return; }
    if (!confirm('入力完了マークを全行分（' + doneCount + '件）解除します。よろしいですか？')) return;
    clearAllDoneMarks();
  }
  window.confirmClearAllDoneMarks = confirmClearAllDoneMarks;

  // 未完了（＝続きから作業する）行へ移動。完了マークの無い最初のデータ行へスクロール。
  function jumpToNextUnfinished() {
    const rows = Array.from(document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])'));
    const target = rows.find(tr => tr.dataset.done !== '1');
    if (!target) { if (window.quoteShowToast) quoteShowToast('すべての行が入力完了です 🎉', 'success'); return; }
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const nm = target.querySelector('[data-field="nm"]');
    if (nm) { nm.focus(); if (nm.select) nm.select(); }
  }
  window.jumpToNextUnfinished = jumpToNextUnfinished;

  // 要調査（後で記入）行の件数バッジを更新。0 件なら非表示。
  function updatePendingCounter() {
    if (_quoteBulkUpdate) return;   // 一括更新中はまとめて後で 1 回だけ実行する
    const n = document.querySelectorAll('#tableBody tr[data-pending="1"]').length;
    const ind = document.getElementById('pendingIndicator');
    if (ind) ind.hidden = (n === 0);
    const cnt = document.getElementById('pendingCount');
    if (cnt) cnt.textContent = n;
  }
  window.updatePendingCounter = updatePendingCounter;

  // 要調査行を順に巡回スクロール（クリックのたびに次の要調査行へ）。
  function jumpToFirstPending() {
    const rows = Array.from(document.querySelectorAll('#tableBody tr[data-pending="1"]'));
    if (!rows.length) return;
    const cur = window.__pendingJumpIdx || 0;
    const tr  = rows[cur % rows.length];
    window.__pendingJumpIdx = (cur + 1) % rows.length;
    tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const nm = tr.querySelector('[data-field="nm"]');
    if (nm) { nm.focus(); if (nm.select) nm.select(); }
  }
  window.jumpToFirstPending = jumpToFirstPending;

  // 品名マスターの詳細情報（デフォルト単位・デフォルト備考）を選択時に自動入力。
  // ユーザーが手入力した単位/備考は上書きしないが、まだ「マスター由来の自動入力値」の
  // ままなら（dataset.unAuto/ntAuto='1'）、項目名を別の品名に変えたときも追従して更新する。
  // これにより、行複製後や既存行の品名だけ変更した場合でも入力支援が効くようにする。
  // 品名マスター詳細へのジャンプボタン（行ごと）：入力値がマスター登録済みのときだけ表示。
  // お客様マスターの qfRefreshCustomerDetailBtn と同じ考え方（内容ではなく登録有無で出し分け）。
  function _refreshRowMasterDetailBtn(tr) {
    if (!tr) return;
    const nmEl = tr.querySelector('[data-field="nm"]');
    const btn  = tr.querySelector('.master-detail-jump-btn');
    if (!nmEl || !btn) return;
    const value = (nmEl.value || '').replace(/^\*+/, '').trim();
    const has = !!(value && typeof window.mdGet === 'function' && (window.mdGetCanon || window.mdGet)('nm', value));
    btn.hidden = !has;
  }
  function refreshAllRowMasterDetailBtns() {
    document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type])').forEach(_refreshRowMasterDetailBtn);
  }
  window.refreshAllRowMasterDetailBtns = refreshAllRowMasterDetailBtns;

  // サブコンのマスター状態の印（サブコン別明細グループの見出しに 1 つだけ）：マスターに無いサブコン名は「⚠ サブコン未登録」、
  // 申請済みで承認待ちなら「📨 サブコン申請中」を、見出し（📦 サブコン名・行数の並び）に出す。行ごとには出さない。
  // 未登録の印を押すと、その場で登録（承認制のメンバーは申請）の確認が出る。
  // 登録済み・サブコン未設定・マスターが未整備／読込前・未ログインのときは出さない（入力の邪魔をしない）。
  function _svResolve(v) {
    let st = (v && typeof window.statsMasterState === 'function') ? window.statsMasterState('sv', v) : 'unknown';
    let canon = v;
    if (st === 'none' && typeof window.nameCanon === 'function') {
      const c = window.nameCanon('sv', v);   // 別名（統合表記）で入力された場合は、代表名が登録済みなら未登録扱いにしない
      if (c && c !== v && window.statsMasterState('sv', c) === 'master') { st = 'master'; canon = c; }
    }
    return { st, canon };
  }
  function _svChipState(v) { return _svResolve(v).st; }
  function _refreshSvHeaderChips() {
    document.querySelectorAll('#tableBody tr.subcon-group-header').forEach(hdr => {
      const chip = hdr.querySelector('.sv-master-chip');
      if (!chip) return;
      const v = (hdr.dataset.svLabel || '').trim();
      const st = v ? _svChipState(v) : 'unknown';
      const show = st === 'none' || st === 'pending';
      chip.hidden = !show;
      chip.classList.toggle('is-none', st === 'none');
      chip.classList.toggle('is-pending', st === 'pending');
      hdr.dataset.svState = show ? st : '';
      // 登録済み（別名で入力しても代表名）なら「詳細」。種別がキャリアなら「BOOKMARK」も
      const r = v ? _svResolve(v) : { st: 'unknown', canon: '' };
      const reg = r.st === 'master';
      const detBtn = hdr.querySelector('.sv-hdr-detail');
      const bmBtn = hdr.querySelector('.sv-hdr-bm');
      // マスター登録済みのサブコンだけ：このサブコンのメール（見積）を取り込む（読み取りルールはマスター詳細に保存）
      const impBtn = hdr.querySelector('.sv-hdr-import');
      if (impBtn) {
        impBtn.hidden = !reg;
        impBtn.dataset.canon = reg ? r.canon : '';
        if (reg) impBtn.title = 'サブコン「' + r.canon + '」からのメール（見積）を取り込み、このサブコンの明細に追加します（読み取りルールを覚えさせられます）';
      }
      // 代理店のマスター（2026-12）に入っている名前なら、詳細は代理店のマスターを開き、見出しに「🌏 代理店」と出す
      const isAg = reg && typeof window.statsIsAgent === 'function' && window.statsIsAgent(r.canon);
      hdr.dataset.svKind = isAg ? 'agent' : '';
      if (detBtn) {
        detBtn.hidden = !reg;
        detBtn.dataset.canon = reg ? r.canon : '';
        detBtn.dataset.field = isAg ? 'agent' : 'sv';
        if (reg) detBtn.title = (isAg ? '代理店「' + r.canon + '」のマスター詳細（担当者・所在地・添付など）を見る' : 'サブコン「' + r.canon + '」のマスター詳細（種別・担当者・所在地・添付など）を見る');
        // 所属グループ（例：CMA CGM グループ）があれば、見出しに小さく出す
        const grec = reg && typeof window.mdGet === 'function' ? window.mdGet(isAg ? 'agent' : 'sv', r.canon) : null;
        const grp = grec && grec.details && grec.details.group ? String(grec.details.group).trim() : '';
        let gEl = hdr.querySelector('.sv-hdr-group');
        if (grp) {
          if (!gEl) { gEl = document.createElement('span'); gEl.className = 'sv-hdr-group'; detBtn.after(gEl); }
          gEl.textContent = '🏢 ' + grp; gEl.title = '所属グループ：' + grp; gEl.hidden = false;
        } else if (gEl) gEl.hidden = true;
        // 役割（マスターのサブコン種別：FCL CARRIER／通関／国内陸送など）を見出しに小さく出す（読み取り表示のみ・マスターの値）
        const types = isAg ? ['🌏 代理店'] : grec && grec.details && Array.isArray(grec.details.svTypes) ? grec.details.svTypes.map(t => String(t).trim()).filter(Boolean) : [];
        let rEl = hdr.querySelector('.sv-hdr-role');
        if (types.length) {
          if (!rEl) { rEl = document.createElement('span'); rEl.className = 'sv-hdr-role'; (hdr.querySelector('.sv-hdr-group') || detBtn).after(rEl); }
          rEl.textContent = types.slice(0, 2).join('・') + (types.length > 2 ? ' ほか' + (types.length - 2) : '');
          rEl.title = isAg ? '代理店のマスターに登録されている会社です' : 'サブコンの役割（マスターの種別）：' + types.join('・'); rEl.hidden = false;
        } else if (rEl) rEl.hidden = true;
        // 🚢 船会社の代理店（js/master-agency.js）：「SITC 日本総代理店」／船会社なら「日本の代理店：○○」
        const ag = reg && !isAg && typeof window.maHeaderChip === 'function' ? window.maHeaderChip(r.canon) : null;
        let aEl = hdr.querySelector('.sv-hdr-agency');
        if (ag) {
          if (!aEl) { aEl = document.createElement('span'); aEl.className = 'sv-hdr-agency'; (hdr.querySelector('.sv-hdr-role') || hdr.querySelector('.sv-hdr-group') || detBtn).after(aEl); }
          aEl.textContent = ag.text; aEl.title = ag.title; aEl.hidden = false;
        } else if (aEl) aEl.hidden = true;
      }
      if (bmBtn) {
        const rec = reg && typeof window.mdGetCanon === 'function' ? window.mdGetCanon('sv', v) : null;
        const types = rec && rec.details && Array.isArray(rec.details.svTypes) ? rec.details.svTypes : [];
        const isCarrier = types.some(t => typeof window.mdIsCarrierType === 'function' ? window.mdIsCarrierType(t) : /^\s*(FCL|LCL|AIR)\s*CARRIER\s*$/i.test(String(t)));
        // マスターの種別がキャリアでなくても、その名前（別名・代表名含む）でブックマークが登録されていれば出す
        // （マスター未登録のサブコン名でも可）。種別がキャリアなら未登録でも出して「追加」できるようにする。
        const hasBm = !!v && typeof window.bmHasBookmarks === 'function'
          && (window.bmHasBookmarks(v) || (reg && r.canon !== v && window.bmHasBookmarks(r.canon)));
        const showBm = isCarrier || hasBm;
        const bmName = reg ? r.canon : v;
        bmBtn.hidden = !showBm;
        bmBtn.dataset.canon = showBm ? bmName : '';
        if (showBm) bmBtn.title = '「' + bmName + '」のブックマーク（リンク）を見る・追加する';
      }
      if (show) {
        const label = (window.statsIsApprovalOn && window.statsIsApprovalOn()) ? '登録を申請' : '登録';
        chip.textContent = st === 'none' ? '⚠ サブコン未登録' : '📨 サブコン申請中';
        chip.title = st === 'none'
          ? '「' + v + '」はサブコンのマスターに未登録です。そのまま使えますが、押すと' + label + 'の確認が出ます（登録すると、チーム全員の入力候補に出ます）'
          : '「' + v + '」は、マスターへの登録を申請済みです（管理者の承認待ち）';
      }
    });
  }
  // マスター登録済みのサブコンは、明細行の「サブコン詳細」から確認できる（別名で入力しても代表名の詳細）
  function _refreshRowSvDetailBtns() {
    const memo = {};
    document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])').forEach(tr => {
      const btn = tr.querySelector('.sv-detail-btn');
      if (!btn) return;
      const v = (tr.querySelector('[data-field="sv"]')?.value || '').trim();
      const r = memo[v] || (memo[v] = v ? _svResolve(v) : { st: 'unknown', canon: '' });
      const on = r.st === 'master';
      btn.hidden = !on;
      btn.dataset.canon = on ? r.canon : '';
      if (on) btn.title = 'サブコン「' + r.canon + '」はマスター登録済みです。クリックで詳細（別名・使用している案件）を見る／マスター管理へ';
    });
  }
  window.refreshAllRowSvChips = function () { _refreshSvHeaderChips(); _refreshRowSvDetailBtns(); };
  window.refreshRowSvChip = window.refreshAllRowSvChips;   // 互換（行単位の呼び出しは、全体の更新に置き換え）

  function initNmAutofill() {
    const tbody = document.getElementById('tableBody');
    if (!tbody) return;
    tbody.addEventListener('change', e => {
      const nmEl = e.target;
      if (!nmEl.matches || !nmEl.matches('[data-field="nm"]')) return;
      if (typeof window.mdGet !== 'function') return;
      const value = (nmEl.value || '').replace(/^\*+/, '').trim();
      _refreshRowMasterDetailBtn(nmEl.closest('tr'));
      if (!value) return;
      const rec = (window.mdGetCanon || window.mdGet)('nm', value);   // 別名で入力しても代表名の詳細で補完
      const details = (rec && rec.details) || {};
      const tr = nmEl.closest('tr');
      if (!tr) return;
      const rid = tr.id.replace('row-', '');
      const unEl = tr.querySelector('[data-field="un"]');
      const ntEl = tr.querySelector('[data-field="nt"]');
      const catEl = document.getElementById('cat-' + rid);
      let filled = false;
      // 単位：空・自動入力のまま・複製元から引き継いだままのときは、新しい品名の単位で置き換える
      //   （複製して品名だけ変えたとき、複製元の単位が残って手で直す手間をなくす）。
      //   単位の出どころは、マスターの既定単位 → この見積の同じ品名の行の単位 の順。
      if (unEl && (!unEl.value.trim() || tr.dataset.unAuto === '1' || tr.dataset.unInherit === '1')) {
        const nu = details.defaultUnit || _peerValue(tr, value, 'un');
        if (nu && unEl.value !== nu) {
          unEl.value = nu; tr.dataset.unAuto = '1'; delete tr.dataset.unInherit; filled = true;
        }
      }
      if (details.defaultNote && ntEl && (!ntEl.value.trim() || tr.dataset.ntAuto === '1' || tr.dataset.ntInherit === '1')) {
        ntEl.value = details.defaultNote; tr.dataset.ntAuto = '1'; delete tr.dataset.ntInherit; filled = true;
      }
      // カテゴリ：未選択のときだけマスターの既定カテゴリを補完
      if (details.defaultCat && catEl && !catEl.value) {
        catEl.value = normCat(details.defaultCat); onCatChange(rid); updateTotals(); filled = true;
      }
      // 課税区分：ユーザーがこの行のチェックを一度でも手動操作したら（dataset.txUserSet）以後は追従しない
      if ((details.defaultTax === 'taxed' || details.defaultTax === 'nontaxed') && tr.dataset.txUserSet !== '1') {
        const txEl = document.getElementById('tx-' + rid);
        const wantChecked = details.defaultTax === 'taxed';
        if (txEl && txEl.checked !== wantChecked) {
          txEl.checked = wantChecked;
          toggleTax(rid);
          filled = true;
        }
      }
      if (filled && typeof window.quoteShowToast === 'function') {
        window.quoteShowToast('📇 マスターから単位・備考・カテゴリ・課税区分を自動入力しました', 'info', 2200);
      }
      // 代表単価は自動入力せず「参考」として通知のみ（案件・時期で変動するため）
      const ccy = details.refCcy || 'JPY';
      const refParts = [];
      if (details.refCost) refParts.push('仕入 ' + _fmtRef(details.refCost, ccy));
      if (details.refSell) refParts.push('売 ' + _fmtRef(details.refSell, ccy));
      if (refParts.length && typeof window.quoteShowToast === 'function') {
        window.quoteShowToast('📇 代表単価（参考）: ' + refParts.join(' / '), 'info', 3200);
      }
    });
    // ユーザーが単位/備考を手入力したら「自動入力状態」を解除し、以後は上書きしない
    tbody.addEventListener('input', e => {
      const el = e.target;
      if (!el.matches) return;
      const tr = el.closest('tr');
      if (!tr) return;
      if (el.matches('[data-field="un"]')) { delete tr.dataset.unAuto; delete tr.dataset.unInherit; }
      else if (el.matches('[data-field="nt"]')) { delete tr.dataset.ntAuto; delete tr.dataset.ntInherit; }
    });
  }
  window.initNmAutofill = initNmAutofill;

  // この見積の中で、同じ品名（大文字小文字・空白・先頭の * を無視）の行が使っている値（単位など）のうち、いちばん多いもの
  function _peerValue(selfTr, name, field) {
    const norm = x => String(x || '').replace(/^\*+/, '').replace(/\s+/g, '').toLowerCase();
    const want = norm(name); if (!want) return '';
    const cnt = {};
    document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-type]):not([data-virtual])').forEach(r => {
      if (r === selfTr) return;
      if (norm(r.querySelector('[data-field="nm"]')?.value) !== want) return;
      const v = (r.querySelector('[data-field="' + field + '"]')?.value || '').trim();
      if (v) cnt[v] = (cnt[v] || 0) + 1;
    });
    const k = Object.keys(cnt).sort((x, y) => cnt[y] - cnt[x]);
    return k[0] || '';
  }

  // 代表単価の参考表示フォーマット
  function _fmtRef(v, ccy) {
    const n = parseFloat(v); if (!isFinite(n)) return String(v);
    return (ccy && ccy !== 'JPY')
      ? n.toLocaleString('ja-JP', { maximumFractionDigits: 2 }) + ' ' + ccy
      : '¥' + Math.round(n).toLocaleString('ja-JP');
  }

  // マスター登録の確認（取り消しにくい操作なので標準の confirm ではなく uiConfirm。無ければ confirm）
  async function _mregAsk(title, lines, okLabel) {
    if (typeof window.uiConfirm === 'function') return !!(await window.uiConfirm({ title, lines, okLabel }));
    return confirm(title + '\n\n' + lines.join('\n'));
  }
  // 📇 この行をマスター登録：品名（単位/備考/カテゴリ/代表単価）＋サブコンを upsert。
  // 既存マスターは非破壊マージ（行が空の項目は既存値を残す）。価格は明示クリックなので常に更新。
  // opts.nameOnly＝品名だけを登録（新画面の［＋ マスターに登録］の近道。サブコンの確認・登録はしない）
  async function registerRowToMaster(id, opts) {
    const nameOnly = !!(opts && opts.nameOnly);
    if (typeof window.mdSave !== 'function') {
      if (window.quoteShowToast) quoteShowToast('⚠️ マスター機能が利用できません', 'warn'); return;
    }
    const g = f => (document.getElementById(f + '-' + id)?.value || '').trim();
    let nm = g('nm').replace(/^\*+/, '').trim();
    if (!nm) {
      if (window.quoteShowToast) quoteShowToast('⚠️ 品名を入力してから登録してください', 'warn');
      document.getElementById('nm-' + id)?.focus();
      return;
    }
    const un = g('un'), nt = g('nt'), cat = g('cat');
    let sv = nameOnly ? '' : g('sv');
    const pp = g('pp'), bp = g('bp'), bc = g('bc') || 'JPY';
    // 別名として登録済みの名前は、代表名のマスターを更新する（別名がマスターとして増え、表記の揺れの元になるのを防ぐ）
    const canonNm = typeof window.nameCanon === 'function' ? window.nameCanon('nm', nm) : nm;
    const canonSv = sv && typeof window.nameCanon === 'function' ? window.nameCanon('sv', sv) : sv;
    const aliasNote = [
      canonNm !== nm && '品名「' + nm + '」は「' + canonNm + '」の別名です。',
      canonSv !== sv && 'サブコン「' + sv + '」は「' + canonSv + '」の別名です。',
    ].filter(Boolean);
    if (aliasNote.length) {
      if (!(await _mregAsk('代表名のマスターに登録しますか？', aliasNote.concat(['代表名のほうのマスターに登録します。']), '登録する'))) return;
      nm = canonNm; sv = canonSv;
    }
    // 既存マスターとマージ（ふりがな等の既存項目を保持）
    const prev = (typeof window.mdGet === 'function' && window.mdGet('nm', nm))?.details || {};
    const details = Object.assign({}, prev);
    if (un)  details.defaultUnit = un;
    if (nt)  details.defaultNote = nt;
    if (cat) details.defaultCat  = cat;
    // 代表単価（0/空は登録しない）。通貨は売通貨基準
    if (parseFloat(pp) > 0) details.refCost = pp;
    if (parseFloat(bp) > 0) details.refSell = bp;
    if (details.refCost || details.refSell) details.refCcy = bc;
    // 登録前の確認：マスターはチーム共通の自動入力・参考単価に使われるため、上書きされる項目は変更前→変更後を見せる
    const catSel = document.getElementById('cat-' + id);
    const catLabel = v => (catSel && [...catSel.options].find(o => o.value === v)?.textContent.trim()) || v;
    const LABELS = { defaultUnit: '単位', defaultNote: '備考', defaultCat: 'カテゴリ', refCost: '代表 仕入単価', refSell: '代表 売単価', refCcy: '単価の通貨' };
    const show = (k, v) => (k === 'defaultCat' ? catLabel(v) : v);
    const isNew = !(typeof window.mdGet === 'function' && window.mdGet('nm', nm));
    const changes = Object.keys(LABELS).filter(k => prev[k] && details[k] && String(prev[k]) !== String(details[k]))
      .map(k => '・' + LABELS[k] + '：' + show(k, prev[k]) + ' → ' + show(k, details[k]));
    // 承認制（docs/sql/master-approval.sql 実行後）のメンバーは、マスターへの登録が「申請」になる
    const asRequest = typeof window.statsIsApprovalOn === 'function' && window.statsIsApprovalOn();
    // 一緒に保存する内容（この行から）
    const keep = [un && '単位「' + un + '」', cat && 'カテゴリ「' + catLabel(cat) + '」', nt && '備考', (details.refCost || details.refSell) && '代表単価', sv && 'サブコン「' + sv + '」'].filter(Boolean);
    const withLine = keep.length ? '一緒に保存するもの：' + keep.join('・') : '';
    const ask = isNew
      ? (asRequest
        ? ['品名「' + nm + '」のマスター登録を申請しますか？', ['管理者の承認後に、チーム全員の入力候補に出ます。', '単位・カテゴリなどの詳細は今すぐ保存されます。', withLine], '申請する']
        : ['品名「' + nm + '」をマスターに登録しますか？', ['チーム全員の入力候補・自動入力に使われます。', withLine], '登録する'])
      : changes.length
        ? ['品名「' + nm + '」のマスターを更新しますか？', ['この行の内容で更新します。チーム全員の自動入力・参考単価が変わります。'].concat(changes), '更新する']
        : ['品名「' + nm + '」のマスターに登録しますか？', ['この行の内容を登録します（既存の値は変わりません）。'], '登録する'];
    if (!(await _mregAsk(ask[0], ask[1].filter(Boolean), ask[2]))) return;
    // ① マスター一覧へ登録（マスター管理タブに出る本体。詳細ストアとは別）
    if (typeof window.statsEnsureMaster === 'function') await window.statsEnsureMaster('nm', nm);
    // ② 詳細（単位/備考/カテゴリ/代表単価）を保存
    await window.mdSave('nm', nm, details);
    // サブコンも登録（一覧＋詳細。ふりがな等は既存維持）
    let svMsg = '';
    if (sv) {
      if (typeof window.statsEnsureMaster === 'function') await window.statsEnsureMaster('sv', sv);
      const svPrev = (typeof window.mdGet === 'function' && window.mdGet('sv', sv))?.details || {};
      await window.mdSave('sv', sv, svPrev);
      svMsg = '・サブコン「' + sv + '」';
    }
    // マスター管理タブを開いていれば即時反映
    if (typeof window.statsRerenderActive === 'function') window.statsRerenderActive();
    if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();
    const bits = [un && '単位', nt && '備考', cat && 'カテゴリ',
      (details.refCost || details.refSell) && '代表単価'].filter(Boolean).join('/');
    const wasMaster = typeof window.statsGetMasters === 'function' && window.statsGetMasters().some(m => m.field === 'nm' && m.value === nm);
    if (window.quoteShowToast && !(asRequest && !wasMaster)) {   // 申請になったときは申請の通知（stats.js）を残す
      quoteShowToast('📇 「' + nm + '」をマスター登録しました（' + (bits || '品名') + '）' + svMsg, 'success', 3200);
    }
  }
  window.registerRowToMaster = registerRowToMaster;

  function moveRow(tr, dir) {
    const tbody = document.getElementById('tableBody');
    if (!tr.dataset.type && tr.id) {   // 明細行：統合中の塊も 1 つの単位として動かす
      const unit = _unitNodes(tr);
      const rowOf = n => (n.dataset.type === 'remark' && n.dataset.parentId) ? document.getElementById('row-' + n.dataset.parentId) : n;
      if (dir < 0) {
        let prev = unit[0].previousElementSibling;
        while (prev && unit.includes(prev)) prev = prev.previousElementSibling;
        while (prev?.dataset?.virtual) prev = prev.previousElementSibling;
        if (prev) {
          const pu = _unitNodes(rowOf(prev) || prev);
          const anchor = pu[0];
          unit.forEach(n => tbody.insertBefore(n, anchor));
        }
      } else {
        let next = unit[unit.length - 1].nextElementSibling;
        while (next && unit.includes(next)) next = next.nextElementSibling;
        while (next?.dataset?.virtual) next = next.nextElementSibling;
        if (next) {
          const nu = _unitNodes(rowOf(next) || next);
          const anchor = unit[0];
          nu.forEach(n => tbody.insertBefore(n, anchor));
        }
      }
      updateTotals();
      renderSubconGroups();
      return;
    }
    // 詳細行の場合は子リマーク（data-parent-id が一致するリマーク行）を連動させる
    const rowId = tr.dataset.type ? null : tr.id.replace('row-', '');
    const children = rowId ? getChildRemarks(rowId) : [];

    // 子リマークをまとめて親の直後に再配置するヘルパー
    const reattachChildren = () => {
      let after = tr;
      children.forEach(c => { after.insertAdjacentElement('afterend', c); after = c; });
    };

    if (dir < 0) {
      let prev = tr.previousElementSibling;
      while (prev?.dataset?.virtual) prev = prev.previousElementSibling;
      // 直前が別の明細行にぶら下がるリマークなら、その親行ごと飛び越える（親とリマークを引き離さない）
      if (rowId && prev?.dataset?.type === 'remark' && prev.dataset.parentId) {
        const pRow = document.getElementById(`row-${prev.dataset.parentId}`);
        if (pRow && pRow !== tr) prev = pRow;
      }
      if (prev) {
        tbody.insertBefore(tr, prev);
        reattachChildren();
      }
    } else {
      // 下移動：自分の子リマークをスキップして次の行を探す
      let next = tr.nextElementSibling;
      while (next && children.includes(next)) next = next.nextElementSibling;
      while (next?.dataset?.virtual) next = next.nextElementSibling;
      if (next) {
        // 次の行にぶら下がるリマークも一緒に上へ運ぶ（置き去りにすると親と離れてしまう）
        const nextKids = (next.dataset.type || !next.id) ? [] : getChildRemarks(next.id.replace('row-', ''));
        tbody.insertBefore(next, tr);
        nextKids.forEach(k => tbody.insertBefore(k, tr));
        reattachChildren();
      }
    }
    updateTotals();
    renderSubconGroups();
  }

  // ========== 十字キー（↑↓）移動 ==========
  // Phase 2b：DOMContentLoaded ではなく initQuoteKeyNav() として呼び出すように変更
  function initQuoteKeyNav() {
    // ホイールスクロールで input[type=number] の値が変わるブラウザ標準動作を抑制
    document.getElementById('tableBody').addEventListener('wheel', e => {
      if (e.target && e.target.type === 'number') e.preventDefault();
    }, { passive: false });

    // ---- 見積テーブルの行まわり（Industry 層のレイアウトを支える小さな補助） ----
    const _tb = document.getElementById('tableBody');
    // 単位欄が狭くて名称が切れても全文が分かるよう、title に値を入れる
    const _syncUnitTitle = e => { const u = e.target; if (u && u.classList && u.classList.contains('w-unit')) u.title = u.value || ''; };
    ['input', 'focusin', 'mouseover'].forEach(ev => _tb.addEventListener(ev, _syncUnitTitle));
    // 行の操作ボタン（つまみの下に重ねて出す）が、表の下端で切れないよう、足りないときだけ上向きにする（tr.is-flip）
    _tb.addEventListener('mouseover', e => {
      const tr = e.target.closest && e.target.closest('tr');
      if (!tr || tr.dataset.virtual || tr.dataset.type || !tr.id) return;
      if (tr.classList.contains('is-detail-open')) return;   // 「その他 ▾」パネルを開いている間は、向きを動かさない
      const wrap = document.getElementById('tableScrollWrap'); if (!wrap) return;
      const r = tr.getBoundingClientRect(), w = wrap.getBoundingClientRect();
      const need = 150;   // 操作ボタン（3×2・文字付き）の高さの目安
      const below = Math.min(w.bottom, window.innerHeight) - r.bottom;
      const above = r.top - Math.max(w.top, 0);
      tr.classList.toggle('is-flip', below < need && above > below);
    });
    // タッチ端末：行をタップしたら、その行の操作を出す（tr.is-active）。ほかの行は閉じる
    _tb.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch') return;
      const tr = e.target.closest && e.target.closest('tr');
      _tb.querySelectorAll('tr.is-active').forEach(x => { if (x !== tr) x.classList.remove('is-active'); });
      if (tr && tr.id && !tr.dataset.virtual && !tr.dataset.type) tr.classList.add('is-active');
    });

    document.getElementById('tableBody').addEventListener('keydown', e => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const el  = e.target;
      const col = el.dataset.col;
      if (col === undefined) return;
      e.preventDefault();
      const tr = el.closest('tr');

      // ===== 単価セル内の縦スタック移動（仕入(pp/col=4) ↕ 乗せ幅(mk/col=5)）=====
      // 視覚順は 仕→＋乗せ幅→売(自動) の縦並び。編集可能な 仕↔＋ を ↑↓ で行き来し、
      // 端では隣の行の対応フィールドへ連続接続（↓連打で 仕→＋→次行の仕→＋… と縦に流れる）。
      if (col === '4' || col === '5') {
        const id = tr.id.replace('row-', '');
        const dataRows = Array.from(document.querySelectorAll('#tableBody tr'))
                          .filter(r => r.querySelector('[data-field="pp"]'));
        const di = dataRows.indexOf(tr);
        const focusField = (rowEl, field) => {
          const t = rowEl && rowEl.querySelector(`[data-field="${field}"]`);
          // Industry では % 率の欄が「その他 ▾」パネルの中にあり、閉じていると focus できない
          if (t && !t.offsetParent && t.closest('.row-detail-panel') && window.rowDetailToggle) window.rowDetailToggle(rowEl, true);
          if (t) { t.focus(); if (t.select) t.select(); }
          return !!t;
        };
        if (col === '4') {                 // 仕入れ単価（or pprate in pct mode）
          if (e.key === 'ArrowDown') focusField(tr, 'mk');           // ↓ → ＋乗せ幅
          else if (di > 0)           focusField(dataRows[di - 1], 'mk'); // ↑ → 前行の＋乗せ幅
        } else {                            // 乗せ幅（＋）
          if (e.key === 'ArrowUp') {
            const isPct = tr.classList.contains('row-pct-mode');
            focusField(tr, isPct ? 'pprate' : 'pp');  // % モードは rate へ、通常は仕入れ単価へ
          }
          else if (di < dataRows.length - 1) focusField(dataRows[di + 1], 'pp'); // ↓ → 次行の仕入れ
          else {                            // 末尾なら新規行を追加して仕入れへ
            const newId = addRowAfter(id);
            setTimeout(() => focusField(document.getElementById(`row-${newId}`), 'pp'), 0);
          }
        }
        return;
      }

      // 小計行・リマーク行をスキップして data-col を持つ行のみでナビゲーション（E-12）
      const navRows = Array.from(document.querySelectorAll('#tableBody tr'))
                       .filter(r => r.querySelector(`[data-col="${col}"]`));
      const navIdx  = navRows.indexOf(tr);
      const navNext = e.key === 'ArrowUp' ? navIdx - 1 : navIdx + 1;
      if (navNext >= 0 && navNext < navRows.length) {
        const nextEl = navRows[navNext].querySelector(`[data-col="${col}"]`);
        if (nextEl) {
          nextEl.focus();
          if (nextEl.type === 'text' || nextEl.type === 'number') nextEl.select();
        }
      } else if (e.key === 'ArrowDown' && navNext === navRows.length) {
        const newId = addRowAfter(tr.id.replace('row-', ''));
        setTimeout(() => {
          document.querySelector(`#row-${newId} [data-col="${col}"]`)?.focus();
        }, 0);
      }
    });
  }

  // ========== 行操作 ==========
  function addRowAfter(afterId) {
    rowCount++;
    const id = rowCount;
    const tr = document.createElement('tr');
    tr.id = `row-${id}`;
    // 継承元の行からカテゴリ・通貨・サブコン・パターンを取得
    const srcCat = document.getElementById(`cat-${afterId}`)?.value || '';
    const srcCur = document.getElementById(`pc-${afterId}`)?.value  || 'JPY';
    const srcSv  = document.getElementById(`sv-${afterId}`)?.value  || '';
    const srcPt  = document.getElementById(`pt-${afterId}`)?.value  || '';
    tr.replaceChildren(buildRowHTML(id, srcCat, srcCur, srcSv));
    if (srcPt) { const ptEl = tr.querySelector('[data-field="pt"]'); if (ptEl) ptEl.value = srcPt; }
    tr.classList.add('row-unfilled');
    const refRow = document.getElementById(`row-${afterId}`);
    // afterId に子リマーク行（dataset.parentId===afterId）が付いている場合、その直後に
    // 挿入すると「afterId と子リマークの間」に新規行が割り込み、リマークが見た目上
    // 新規行の直後（＝新規行に付随しているよう）に見えてしまう。子リマーク群の末尾を
    // 挿入位置の基準にすることで、既存のリマークは元の親行に固定されたままにする。
    const childRemarks = refRow ? getChildRemarks(afterId) : [];
    const anchor = childRemarks.length ? childRemarks[childRemarks.length - 1] : refRow;
    if (anchor?.nextSibling) anchor.parentNode.insertBefore(tr, anchor.nextSibling);
    else if (anchor)         anchor.parentNode.appendChild(tr);
    else                     document.getElementById('tableBody').appendChild(tr);
    initDrag(tr);
    onCatChange(id);  // カテゴリ色を適用
    onPay(id);
    return id;
  }

  function addRow() {
    rowCount++;
    const id = rowCount;
    // 末尾行からカテゴリ・通貨・サブコンを継承（仮想グループヘッダーはスキップ）
    // ※ パターン（pt）は継承しない：addRow はプリセット復元・諸チャージ挿入・行パターン挿入
    //   など多数の経路から呼ばれ、pt が漏れると旧データ復元で誤ったパターンに入るため。
    //   pt 継承は行の＋ボタン系（addRowAfter）のみ。
    const rows = Array.from(document.querySelectorAll('#tableBody tr')).filter(r => !r.dataset.virtual);
    const lastRow = rows.length ? rows[rows.length - 1] : null;
    const lastId  = lastRow ? lastRow.id.replace('row-', '') : null;
    const srcCat  = lastId ? (document.getElementById(`cat-${lastId}`)?.value || '') : '';
    const srcCur  = lastId ? (document.getElementById(`pc-${lastId}`)?.value  || 'JPY') : 'JPY';
    const srcSv   = lastId ? (document.getElementById(`sv-${lastId}`)?.value  || '')    : '';
    const tr = document.createElement('tr');
    tr.id = `row-${id}`;
    tr.replaceChildren(buildRowHTML(id, srcCat, srcCur, srcSv));
    tr.classList.add('row-unfilled');
    document.getElementById('tableBody').appendChild(tr);
    initDrag(tr);
    onCatChange(id);  // カテゴリ色を適用
    onPay(id);
  }

  // ========== 行複製（Ctrl+D） ==========
  function duplicateRow(srcId) {
    // addRowAfter は srcId の直後（＝既存の子リマーク行の手前）に新規行を挿入するため、
    // 子リマーク行の取得は addRowAfter より前に行う（後で取得すると新規行が間に入り
    // 「直後の兄弟」判定が外れて空配列になり、リマークが複製先側に取り残されるバグになる）
    const srcChildren = getChildRemarks(srcId);
    const newId = addRowAfter(srcId);

    // テキスト・数値・日付フィールドをコピー（zc = 0円確認済みフラグ／vf・vt = 有効期限を含む）
    ['nm','pq','un','pp','mk','nt','sv','pt','zc','ac','ps','co','ri','es','vf','vt','ppmode','pprate','ppbase','ppref','ppmin','bpmin','ic','cn','bphi','ins'].forEach(f => {
      const srcEl = document.getElementById(`${f}-${srcId}`);
      const dstEl = document.getElementById(`${f}-${newId}`);
      if (srcEl && dstEl) dstEl.value = srcEl.value;
    });

    // セレクトをコピー（請求通貨 bc を含む）
    ['cat','pc','bc'].forEach(f => {
      const srcEl = document.getElementById(`${f}-${srcId}`);
      const dstEl = document.getElementById(`${f}-${newId}`);
      if (srcEl && dstEl) dstEl.value = srcEl.value;
    });

    // チェックボックスをコピー
    const srcTx = document.getElementById(`tx-${srcId}`);
    const dstTx = document.getElementById(`tx-${newId}`);
    if (srcTx && dstTx) dstTx.checked = srcTx.checked;

    // マスター自動入力フラグ（un/nt）を引き継ぐ：複製元が自動入力のままなら複製先も
    // 「自動入力状態」として扱い、複製後に項目名を変えたときマスターの新しい値で更新できるようにする
    const srcTrEl = document.getElementById(`row-${srcId}`);
    const dstTrEl = document.getElementById(`row-${newId}`);
    if (srcTrEl && dstTrEl) {
      if (srcTrEl.dataset.unAuto === '1') dstTrEl.dataset.unAuto = '1'; else delete dstTrEl.dataset.unAuto;
      if (srcTrEl.dataset.ntAuto === '1') dstTrEl.dataset.ntAuto = '1'; else delete dstTrEl.dataset.ntAuto;
      // 手で入れた単位・備考も「複製元から引き継いだだけ」の印を付ける（品名を変えたとき、新しい品名の単位・備考に置き換えられる）
      delete dstTrEl.dataset.unInherit; delete dstTrEl.dataset.ntInherit;
      if (dstTrEl.dataset.unAuto !== '1' && (document.getElementById(`un-${newId}`)?.value || '').trim()) dstTrEl.dataset.unInherit = '1';
      if (dstTrEl.dataset.ntAuto !== '1' && (document.getElementById(`nt-${newId}`)?.value || '').trim()) dstTrEl.dataset.ntInherit = '1';
    }

    // 売通貨独立モード（pc≠bc）を引き継ぐ：onPay で上書きされないよう先にフラグ・UI を設定
    const srcIndep = document.getElementById(`row-${srcId}`)?.dataset.bcIndep === '1';
    const dstTr = document.getElementById(`row-${newId}`);
    if (srcIndep && dstTr) {
      dstTr.dataset.bcIndep = '1';
      _setRowBcIndepUI(newId, true);
      // 売単価（bp）を直接コピー
      const srcBp = document.getElementById(`bp-${srcId}`);
      const dstBp = document.getElementById(`bp-${newId}`);
      if (srcBp && dstBp) { dstBp.dataset.base = srcBp.value; dstBp.value = srcBp.value; }
      _updateBpBaseHint(newId);
    }

    // 再計算・色・状態の更新
    onCatChange(newId);
    if (dstTx?.checked) toggleTax(newId);
    checkUnfilled(newId);
    onPay(newId);

    // 子リマーク行の複製：srcId の子リマーク（duplicateRow 冒頭で取得済み）を
    // 新親（newId）の下に複製する。newRow は srcId の子リマーク群の後ろへ移動してから複製。
    const newRow = document.getElementById(`row-${newId}`);
    if (newRow && srcChildren.length) {
      // newId_row を子リマーク群の末尾の後ろへ移動（元の挿入位置が子リマークの前になるため）
      const lastChild = srcChildren[srcChildren.length - 1];
      lastChild.insertAdjacentElement('afterend', newRow);
      // 子リマークを複製して newId_row の直後に挿入
      let insertAfter = newRow;
      srcChildren.forEach(srcR => {
        remarkCount++;
        const cloned = srcR.cloneNode(true);
        cloned.id = `row-remark-${remarkCount}`;
        cloned.dataset.parentId = String(newId);
        insertAfter.insertAdjacentElement('afterend', cloned);
        initSubtotalDrag(cloned);
        insertAfter = cloned;
      });
    }

    // % 計算モード／売値ベースモードを復元（コピー元が同じモードなら複製先も引き継ぐ）
    const srcPpmode = document.getElementById(`ppmode-${srcId}`)?.value;
    if (srcPpmode === 'pct') {
      _setPctModeUI(newId, true);
    } else if (srcPpmode === 'sell') {
      _setSellModeUI(newId, true);
      _calcFromSell(newId);
    }

    // subcon-child クラス等のグループ連結を即時反映（DOM並替でスクロール位置が変わらないよう保持）
    const savedScrollY = window.scrollY;
    renderSubconGroups();
    window.scrollTo({ top: savedScrollY, behavior: 'instant' });
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();

    return newId;
  }

  // ========== カテゴリー順ソート ==========
  function sortBy(type) {
    const tbody = document.getElementById('tableBody');
    const allRows = Array.from(tbody.querySelectorAll('tr:not([data-virtual])'));
    if (allRows.length < 2) return;
    const getId = tr => tr.id.replace('row-', '');
    const _catOrderList = (typeof getCategoryOrder === 'function') ? getCategoryOrder() : CAT_VALUES;
    const catOrder = cat => { const i = _catOrderList.indexOf(cat); return i === -1 ? 999 : i; };

    // データ行＋直後の子リマークを1ブロックとして扱う（ソートで親から離れないように）。
    // 小計行（手動区切り）は従来通りソート対象外・末尾へ（E-6）。
    const blocks = [];
    const subtotalRows = [];
    for (let i = 0; i < allRows.length; ) {
      const tr = allRows[i];
      if (tr.dataset.type === 'subtotal') { subtotalRows.push(tr); i++; continue; }
      if (tr.dataset.type === 'remark') {
        // 親を辿れない孤立リマーク（通常は発生しない）は単独ブロックとして現在位置を維持
        blocks.push({ anchor: null, rows: [tr] });
        i++; continue;
      }
      const rid = getId(tr);
      const children = [];
      let j = i + 1;
      while (j < allRows.length && allRows[j].dataset.type === 'remark' && allRows[j].dataset.parentId === rid) {
        children.push(allRows[j]); j++;
      }
      blocks.push({ anchor: tr, rows: [tr, ...children] });
      i = j;
    }

    blocks.sort((a, b) => {
      if (!a.anchor || !b.anchor) return 0;   // 孤立リマークは相対順序を維持（安定ソート前提）
      const idA = getId(a.anchor), idB = getId(b.anchor);
      switch (type) {
        case 'category': {
          const cA = document.getElementById(`cat-${idA}`)?.value || '';
          const cB = document.getElementById(`cat-${idB}`)?.value || '';
          return catOrder(cA) - catOrder(cB);
        }
        case 'currency': {
          const cA = document.getElementById(`pc-${idA}`)?.value || '';
          const cB = document.getElementById(`pc-${idB}`)?.value || '';
          return cA.localeCompare(cB);
        }
        case 'unit': {
          const uA = document.getElementById(`un-${idA}`)?.value.trim() || '';
          const uB = document.getElementById(`un-${idB}`)?.value.trim() || '';
          if (!uA && !uB) return 0;
          if (!uA) return 1;
          if (!uB) return -1;
          return uA.localeCompare(uB, 'ja');
        }
        case 'tax': {
          const tA = document.getElementById(`tx-${idA}`)?.checked ? 0 : 1;
          const tB = document.getElementById(`tx-${idB}`)?.checked ? 0 : 1;
          return tA - tB;
        }
        case 'name': return _nameCmp(idA, idB);
        case 'subcon': {
          const sA = document.getElementById(`sv-${idA}`)?.value.trim() || '';
          const sB = document.getElementById(`sv-${idB}`)?.value.trim() || '';
          if (!sA && !sB) return 0;
          if (!sA) return 1;
          if (!sB) return -1;
          return sA.localeCompare(sB, 'ja');
        }
        default: return 0;
      }
    });
    blocks.forEach(b => b.rows.forEach(r => tbody.appendChild(r)));
    subtotalRows.forEach(r => tbody.appendChild(r));
    updateTotals();
    renderSubconGroups();
  }

  function sortByCategory() { sortBy('category'); }

  // 品名の順（英語は A→Z・日本語は あいうえお順・大文字小文字は区別しない・数字は数の大きさで・品名が空の行は最後）
  const _nameCollator = (typeof Intl !== 'undefined' && Intl.Collator)
    ? new Intl.Collator('ja', { sensitivity: 'base', numeric: true }) : null;
  function _nameCmp(idA, idB) {
    const a = (document.getElementById(`nm-${idA}`)?.value || '').trim();
    const b = (document.getElementById(`nm-${idB}`)?.value || '').trim();
    if (!a && !b) return 0;
    if (!a) return 1;
    if (!b) return -1;
    return _nameCollator ? _nameCollator.compare(a, b) : a.localeCompare(b, 'ja');
  }

  // サブコン別 / サブコン×パターン別グループ内のみ並べ替え（type: 'category'＝カテゴリ順／'name'＝品名順）
  function sortGroupByCategory(svKey, ptKey) { sortGroupBy(svKey, ptKey, 'category'); }
  function sortGroupByName(svKey, ptKey) { sortGroupBy(svKey, ptKey, 'name'); }
  function sortGroupBy(svKey, ptKey, type) {
    const tbody = document.getElementById('tableBody');
    const members = _groupMemberRows(svKey, ptKey);
    if (members.length < 2) return;
    const _catOrderList = (typeof getCategoryOrder === 'function') ? getCategoryOrder() : CAT_VALUES;
    const catOrder = cat => { const i = _catOrderList.indexOf(cat); return i === -1 ? 999 : i; };
    // データ行＋直後の子リマークを1ブロックとして扱う（ソートで親から離れないように）
    const blocks = members.map(tr => ({ row: tr, rows: [tr, ...getChildRemarks(tr.id.replace('row-', ''))] }));
    const sorted = [...blocks].sort((a, b) => {
      const idA = a.row.id.replace('row-', ''), idB = b.row.id.replace('row-', '');
      if (type === 'name') return _nameCmp(idA, idB);
      return catOrder(document.getElementById(`cat-${idA}`)?.value || '') -
             catOrder(document.getElementById(`cat-${idB}`)?.value || '');
    });
    // すでにソート済みなら skip
    const alreadySorted = blocks.every((b, i) => b === sorted[i]);
    if (alreadySorted) return;
    // グループ末尾（子リマークも含めた本当の末尾）の次ノードを挿入基準にする。
    // 先頭ノード基準だと sorted[0]===blocks[0] のとき insertBefore が no-op になり
    // 後続行がその前に積まれてしまい順序が崩れるバグを防ぐ。
    const lastBlockRows = blocks[blocks.length - 1].rows;
    const afterGroup = lastBlockRows[lastBlockRows.length - 1].nextSibling;
    sorted.forEach(b => b.rows.forEach(tr => {
      if (afterGroup) tbody.insertBefore(tr, afterGroup);
      else tbody.appendChild(tr);
    }));
    updateTotals();
    renderSubconGroups();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.sortGroupByCategory = sortGroupByCategory;
  window.sortGroupByName = sortGroupByName;

  function buildRowHTML(id, initCat = '', initCur = 'JPY', initSv = '') {
    const tpl  = document.getElementById('row-tpl');
    const frag = tpl.content.cloneNode(true);
    const q    = f => frag.querySelector(`[data-field="${f}"]`);

    // IDs
    ['cat','tx','nm','pq','un','pc','pp','cd','bq','bc','bp','mk','st','pr','nt','sv','pt','zc','ac','ps','co','ri','es','vf','vt','ppmode','pprate','ppbase','uid','ppref','ppmin','bpmin','ic','cn','bphi','ins']
      .forEach(f => { const el = q(f); if (el) el.id = `${f}-${id}`; });
    const zcBtn = frag.querySelector('.zero-confirm-btn');
    if (zcBtn) zcBtn.onclick = () => toggleZeroConfirmed(id);;
    const acBtn = frag.querySelector('.actual-cost-btn');
    if (acBtn) acBtn.onclick = () => toggleActualCost(id);
    const psBtn = frag.querySelector('.profit-share-btn');
    if (psBtn) psBtn.onclick = () => toggleProfitShare(id);
    const coBtn = frag.querySelector('.cond-charge-btn');
    if (coBtn) coBtn.onclick = () => toggleConditional(id);
    const riBtn = frag.querySelector('.ref-info-btn');
    if (riBtn) riBtn.onclick = () => toggleRefInfo(id);
    const esBtn = frag.querySelector('.est-btn');
    if (esBtn) esBtn.onclick = () => toggleEstimate(id);
    const pctBtn = frag.querySelector('.pct-mode-btn');
    if (pctBtn) pctBtn.onclick = () => togglePctMode(id);
    const sellBtn = frag.querySelector('.sell-mode-btn');
    if (sellBtn) sellBtn.onclick = () => toggleSellMode(id);
    const minBtn = frag.querySelector('.min-mode-btn');
    if (minBtn) minBtn.onclick = () => toggleMinMode(id);
    const icBtn = frag.querySelector('.ic-mode-btn');
    if (icBtn) icBtn.onclick = () => toggleIcMode(id);
    const cnBtn = frag.querySelector('.cn-mode-btn');
    if (cnBtn) cnBtn.onclick = () => toggleCnMode(id);
    const insBtn = frag.querySelector('.ins-mode-btn');
    if (insBtn) insBtn.onclick = () => toggleInsMode(id);
    { const g = frag.querySelector('.ins-group');
      if (g) { g.querySelectorAll('.ins-v,.ins-k,.ins-r,.ins-m').forEach(e => { e.oninput = () => _calcIns(id); });
      g.querySelectorAll('.ins-iv').forEach(e => { e.onchange = () => { _calcIns(id); }; });
               const c = g.querySelector('.ins-c'); if (c) { c.innerHTML = curOpts(initCur); c.onchange = () => _calcIns(id); } } }
    ['ppmin', 'bpmin'].forEach(f => { const el = q(f); if (el) el.oninput = () => { calc(id); _recalcPctDependents(id); }; });   // 売の最低料金が変わると、この行を基準にした % 行も変わる
    const rangeBtn = frag.querySelector('.range-mode-btn');
    if (rangeBtn) rangeBtn.onclick = () => toggleRangeMode(id);
    { const el = q('bphi'); if (el) el.oninput = () => calc(id); }   // 幅（売単価の上限）
    const mregBtn = frag.querySelector('.master-reg-btn');
    if (mregBtn) mregBtn.onclick = () => registerRowToMaster(id);
    const svDetBtn = frag.querySelector('.sv-detail-btn');
    if (svDetBtn) svDetBtn.onclick = e => {
      const canon = svDetBtn.dataset.canon || (document.getElementById('sv-' + id)?.value || '').trim();
      if (canon && typeof window.statsShowUsage === 'function') window.statsShowUsage('sv', canon, e, { info: true });
    };
    const mdetBtn = frag.querySelector('.master-detail-jump-btn');
    if (mdetBtn) mdetBtn.onclick = () => {
      const value = (document.getElementById('nm-' + id)?.value || '').replace(/^\*+/, '').trim();
      if (value && typeof window.mdShowDetailPopup === 'function') window.mdShowDetailPopup('nm', value);
    };
    const pprateEl = frag.querySelector('[data-field="pprate"]');
    if (pprateEl) pprateEl.oninput = () => _calcPct(id);
    const ppbaseEl = frag.querySelector('[data-field="ppbase"]');
    if (ppbaseEl) ppbaseEl.oninput = () => _calcPct(id);
    const pickBtn = frag.querySelector('.ppref-pick');
    if (pickBtn) pickBtn.onclick = e => { e.stopPropagation(); pprefStartPick(id); };
    const whereBtn = frag.querySelector('.ppref-where-go');
    if (whereBtn) whereBtn.onclick = e => { e.stopPropagation(); pprefShowRef(id); };
    const pprefSelEl = frag.querySelector('.w-ppref');
    if (pprefSelEl) {
      pprefSelEl.id = `pprefsel-${id}`;
      pprefSelEl.onfocus = () => _populatePprefSelect(id);
      pprefSelEl.onchange = () => {
        const hid = document.getElementById(`ppref-${id}`);
        if (hid) hid.value = pprefSelEl.value;
        _onPprefChange(id);
      };
    }
    const uidEl = q('uid');
    if (uidEl) uidEl.value = 'r' + Math.random().toString(36).slice(2, 8);
    const remBtn = frag.querySelector('.btn-row-rem');
    const intBtn = frag.querySelector('.btn-row-int');
    if (remBtn) remBtn.onclick = () => rowInsertRemarkBelow(id);
    if (intBtn) intBtn.onclick = () => rowInsertInternalBelow(id);

    // Select options & initial values
    q('cat').innerHTML = catOpts(initCat);
    q('pc').innerHTML  = curOpts(initCur);
    q('bc').innerHTML  = curOpts('JPY');
    if (initSv) q('sv').value = initSv;

    // Event handlers
    q('cat').onchange  = () => { onCatChange(id); updateTotals(); _insAutoOn(id); };  // 期間外判定・合計を即反映
    // ユーザーが課税チェックを直接操作したら、以後はマスターの既定課税区分による自動追従をしない
    q('tx').onchange   = () => { const r = document.getElementById(`row-${id}`); if (r) r.dataset.txUserSet = '1'; toggleTax(id); };
    q('tx').onkeydown  = e  => { if (e.key === 'Enter') { e.preventDefault(); e.target.checked = !e.target.checked; const r = document.getElementById(`row-${id}`); if (r) r.dataset.txUserSet = '1'; toggleTax(id); } };
    q('nm').oninput    = () => checkUnfilled(id);
    // 他の行を基準にした % 行は、基準額がこの行の数量・仕入通貨しだいで変わる（参照行の金額 ÷ この行の数量・通貨換算）ため計算し直す
    const _isRefPct = () => !!document.getElementById(`ppref-${id}`)?.value && document.getElementById(`row-${id}`)?.classList.contains('row-pct-mode');
    q('pq').oninput    = () => { _recordPatternQty(id); if (_isRefPct()) _calcPct(id); else onPay(id); };
    q('pc').onchange   = () => { if (_isRefPct()) _calcPct(id); else if (document.getElementById(`row-${id}`)?.classList.contains('row-ins-mode')) _calcIns(id); else onPay(id); };
    q('pp').oninput    = () => {
      if (_isSellMode(id)) { _calcFromSell(id); _recalcPctDependents(id); return; }   // 売値ベース：仕入入力→乗せ幅を算出
      onPay(id);
    };
    q('mk').oninput    = () => {
      if (_isSellMode(id)) { _calcFromSell(id); _recalcPctDependents(id); return; }   // 乗せ幅は自動算出（編集不可）
      calc(id); _recalcPctDependents(id);
    };
    q('bc').onchange   = () => onBillCur(id);          // 売通貨を仕入通貨と別建てに
    { const bpEl2 = q('bp'); if (bpEl2) bpEl2.oninput = () => {
        // 売値ベースモードでは売単価が入力値。仕入単価はそのまま、乗せ幅を算出し直す
        if (_isSellMode(id)) { _calcFromSell(id); _recalcPctDependents(id); if (typeof scheduleAutoSave === 'function') scheduleAutoSave(); return; }
        // 独立モードでは売単価を直接入力できる。基準額は換算値のままにして
        // 乗せ幅を逆算する（乗せ幅・売単価のどちらから入れても整合する）
        const base = parseFloat(bpEl2.dataset.base) || 0;
        const mkEl2 = document.getElementById(`mk-${id}`);
        if (mkEl2) mkEl2.value = Math.round(((parseFloat(bpEl2.value) || 0) - base) * 100) / 100;
        calc(id); _recalcPctDependents(id);
        if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
      }; }
    q('sv').onchange   = () => renderSubconGroups();
    { const ptEl = q('pt'); if (ptEl) { ptEl.onchange = () => renderSubconGroups(); ptEl.onfocus = () => _showPatternPopup(ptEl); } }  // パターン変更でグループ再描画＋航路サジェスト
    // サーチャージ有効期限：開始日を入れたら終了日を月末で自動補完（「通常はひと月」）
    q('vf').onchange   = () => autoFillValidTo(id);
    q('vt').onchange   = () => updateTotals();   // 終了日変更で適用期間の再判定

    return frag;
  }

  function toggleTax(id) {
    const tr = document.getElementById(`row-${id}`);
    const nm = document.getElementById(`nm-${id}`);
    if (!tr || !nm) return;
    const checked = document.getElementById(`tx-${id}`)?.checked;
    if (checked) {
      tr.classList.add('taxed');
      // 課税マーク * は「自動付与した場合」だけ後で外す。ユーザーが品名先頭に自分で
      // 打った * を税OFF時に消してデータを壊さないよう、付与有無を data 属性で記録する。
      if (!nm.value.startsWith('*')) { nm.value = '*' + nm.value; tr.dataset.taxAuto = '1'; }
      else { tr.dataset.taxAuto = '0'; }
    } else {
      tr.classList.remove('taxed');
      // 自動付与した * のみ除去（taxAuto 未設定＝リロード後の旧データは従来通り先頭1文字除去）
      if (nm.value.startsWith('*') && tr.dataset.taxAuto !== '0') nm.value = nm.value.slice(1);
      delete tr.dataset.taxAuto;
    }
    // 消費税サマリ更新 + st セルの消費税表示を再描画（calc が updateTotals を内包）
    calc(id);
  }

  // 課税の行の「*」と見た目（tr.taxed）を、課税のチェックに合わせる（2026-11）。
  //   以前は「*」を品名の文字として付けるだけだったため、課税にしたあと品名を打ち直す・
  //   候補から選ぶと「*」が消え、課税のままなのに印が無くなっていた（税の計算と出力は
  //   チェックで決まるので正しいまま）。品名を確定したとき・案件を開いたとき・行を差し込んだときに付け直す。
  function syncTaxMark(id) {
    const tr = document.getElementById(`row-${id}`);
    const nm = document.getElementById(`nm-${id}`);
    const tx = document.getElementById(`tx-${id}`);
    if (!tr || !nm || !tx) return;
    if (tx.checked) {
      tr.classList.add('taxed');
      if (!nm.value.startsWith('*')) { nm.value = '*' + nm.value; tr.dataset.taxAuto = '1'; }
    } else {
      tr.classList.remove('taxed');
    }
  }
  function syncAllTaxMarks() {
    document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-virtual])').forEach(tr => {
      const id = tr.id.replace('row-', '');
      if (document.getElementById(`tx-${id}`)) syncTaxMark(id);
    });
  }
  window.syncTaxMark = syncTaxMark;
  window.syncAllTaxMarks = syncAllTaxMarks;
  // 品名の確定（change／欄を離れる）のあとに付け直す。ほかの change の処理（マスター名へのそろえ等）より後に。
  ['change', 'focusout'].forEach(ev => document.addEventListener(ev, e => {
    const el = e.target;
    if (!el || !el.matches || !el.matches('#tableBody input[data-field="nm"]')) return;
    const tr = el.closest('tr[id^="row-"]'); if (!tr) return;
    const id = tr.id.replace('row-', '');
    setTimeout(() => syncTaxMark(id), 0);
  }, true));

  // ========== 計算 ==========
  // 通貨換算（from→to）。FX 未ロード時は素の値を返す
  function _convCur(amount, from, to) {
    if (!amount) return 0;
    if (!from || !to || from === to) return amount;
    if (typeof toJPY !== 'function') return amount;
    const jpy = toJPY(amount, from);
    return to === 'JPY' ? jpy : jpy / toJPY(1, to);
  }

  // 外貨へ換算した単価の端数処理（2026-12・QA の指摘で切り捨て→切り上げに変更）。
  // 換算値をそのまま出すと 66.6667 のような半端な単価が客先に出るため丸める。
  //   ・絶対値 100 以上 → 10 単位で切り上げ（1,234.5 → 1,240）
  //   ・100 未満        → 小数 2 桁で切り上げ（66.6667 → 66.67／5.2 → 5.2）
  // 以前は 10 以上を 10 単位で「切り捨て」ていたため、¥10,000→USD 66.67 が 60 になり、
  // 乗せ幅 0 でも売単価が原価を下回って赤字になっていた。切り上げなので原価を下回らない。
  function _floorUnit(n) {
    const v = Number(n) || 0;
    if (!v) return 0;
    const sgn = v < 0 ? -1 : 1, a = Math.abs(v);
    const r = a >= 100
      ? Math.ceil(a / 10 - 1e-9) * 10
      : Math.ceil(a * 100 - 1e-7) / 100;
    return sgn * r;
  }

  // 独立モード（仕入通貨 ≠ 売通貨）の基準額＝仕入単価を売通貨へ換算して切り上げた値（_floorUnit）。
  // 売単価はこれに乗せ幅（売通貨建て）を足したもの。
  function _indepBase(id) {
    const pp = val(`pp-${id}`);
    const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
    const bc = document.getElementById(`bc-${id}`)?.value || 'JPY';
    return _floorUnit(_convCur(pp, pc, bc));
  }

  // 保存済みデータの復元用。独立モードの行について、保存されていた売単価をそのまま
  // 再現したうえで、基準額（換算後の仕入単価）と乗せ幅（その差分）に分解する。
  // 旧データは乗せ幅が無効だったため、実際の差分＝売単価−換算後仕入 を乗せ幅として復元する。
  // これにより既存案件の金額は一切変わらず、以降の編集からは乗せ幅が効くようになる。
  window.restoreIndepPricing = function (id, savedBp) {
    const bpEl = document.getElementById(`bp-${id}`);
    const mkEl = document.getElementById(`mk-${id}`);
    if (!bpEl) return;
    const bp = (savedBp === undefined || savedBp === null || savedBp === '')
      ? (parseFloat(bpEl.value) || 0)
      : (parseFloat(savedBp) || 0);
    const base = _indepBase(id);
    bpEl.dataset.base = base;
    bpEl.value = bp;
    if (mkEl) {
      mkEl.value = Math.round((bp - base) * 100) / 100;
      mkEl.dataset.ccy = document.getElementById(`bc-${id}`)?.value || 'JPY';
    }
    if (typeof _updateBpBaseHint === 'function') _updateBpBaseHint(id);
  };

  // 行の売通貨（bc）を仕入通貨（pc）と別建てにするか（独立モード）の UI 反映。
  // 独立モード：売単価＝換算後の仕入単価（切り上げ）＋乗せ幅（売通貨建て）。
  //             乗せ幅・売単価のどちらからでも入力でき、もう一方が追従する。
  function _setRowBcIndepUI(id, indep) {
    const bpEl = document.getElementById(`bp-${id}`);
    const mkEl = document.getElementById(`mk-${id}`);
    const tr   = document.getElementById(`row-${id}`);
    if (bpEl) {
      bpEl.readOnly = !indep;
      bpEl.tabIndex = indep ? 0 : -1;
      bpEl.classList.toggle('display-field', !indep);
    }
    if (mkEl) {
      // 通貨が違っても乗せ幅は使える（売通貨建てで加算する）
      mkEl.readOnly = false;
      mkEl.tabIndex = 0;
      mkEl.classList.remove('mk-disabled');
      const bc = document.getElementById(`bc-${id}`)?.value || 'JPY';
      mkEl.title = indep
        ? `乗せ幅（${bc} 建て）：換算後の仕入単価に加算して売単価になります`
        : '乗せ幅：仕入単価に加算して売単価になります';
    }
    if (tr) tr.classList.toggle('row-bc-indep', indep);
    if (!indep) {
      const hint = tr?.querySelector('.bp-base-hint');
      if (hint) hint.hidden = true;
    }
  }

  // 独立モード（仕入通貨≠売通貨）のとき、売単価欄の近くに「原価換算」の目安
  // （＝これを下回ると赤字になるライン）を表示する。数値は一切変更しない参考表示のみ。
  // dataset.base（＝_indepBase の戻り値）は丸めた（切り上げた）値なので、ここでは
  // 丸める前の正確な換算原価を計算して表示する（bp/dataset.base の更新有無に依存しない）。
  function _updateBpBaseHint(id) {
    const tr = document.getElementById(`row-${id}`);
    const hint = tr?.querySelector('.bp-base-hint');
    if (!hint) return;
    const bpEl = document.getElementById(`bp-${id}`);
    // Industry では .bp-base-hint 自体は隠す（行の高さを固定するため）。同じ情報を ①売単価欄の title ②「その他 ▾」パネルの内訳 に出す
    const _bpTip = txt => { if (bpEl) { if (txt) bpEl.title = txt + '（これを下回る売単価は赤字）'; else bpEl.removeAttribute('title'); } };
    if (tr.dataset.bcIndep !== '1') { hint.hidden = true; _bpTip(''); window._rowStateRefresh?.(tr); return; }
    const pp = val(`pp-${id}`);
    const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
    const bc = document.getElementById(`bc-${id}`)?.value || 'JPY';
    const trueCost = (typeof _convCur === 'function') ? _convCur(pp, pc, bc) : 0;
    hint.hidden = false;
    hint.textContent = '原価換算 ' + fmt(trueCost) + ' ' + bc;
    _bpTip(hint.textContent);
    window._rowStateRefresh?.(tr);
  }

  // 売通貨（bc）変更時：pc と一致なら連動モードへ戻し、異なれば独立モードへ
  function onBillCur(id) {
    const tr = document.getElementById(`row-${id}`);
    const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
    const bc = document.getElementById(`bc-${id}`)?.value || 'JPY';
    if (bc === pc) {
      if (tr) delete tr.dataset.bcIndep;
      _setRowBcIndepUI(id, false);
      const mkEl0 = document.getElementById(`mk-${id}`);
      if (mkEl0) {
        const prevBc = mkEl0.dataset.ccy || pc;
        if (prevBc !== pc) mkEl0.value = _floorUnit(_convCur(val(`mk-${id}`), prevBc, pc));
        mkEl0.dataset.ccy = pc;
      }
      onPay(id);   // 連動モードで bp = 仕入単価 + 乗せ幅 を再計算
    } else {
      if (tr) tr.dataset.bcIndep = '1';
      _setRowBcIndepUI(id, true);
      // 乗せ幅も売通貨建てへ換算する（直前の売通貨＝旧 bc）。
      // 換算せずに数値だけ残すと、¥2,000 の乗せ幅がそのまま $2,000 になってしまう。
      const mkEl = document.getElementById(`mk-${id}`);
      if (mkEl) {
        const prevBc = mkEl.dataset.ccy || pc;   // 直前に乗せ幅を入力したときの通貨
        if (prevBc !== bc) mkEl.value = _floorUnit(_convCur(val(`mk-${id}`), prevBc, bc));
        mkEl.dataset.ccy = bc;
      }
      // 基準額＝仕入単価を売通貨へ換算して切り上げた値。売単価はこれ＋乗せ幅
      const bpEl = document.getElementById(`bp-${id}`);
      if (bpEl) {
        const base = _indepBase(id);
        bpEl.dataset.base = base;
        bpEl.value = base + val(`mk-${id}`);
      }
      _updateBpBaseHint(id);
      calc(id);
      _recalcPctDependents(id);   // この行を基準にした % 行は、売通貨が変わると換算も変わる
    }
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }

  // 物量パターンが2件以上ある場合、数量（pq）の変更を現在アクティブなパターンに記録する。
  // 「1コンテナの場合／2コンテナの場合」等、パターンごとに見積もりテーブルの数量を
  // 保存・切替するための紐付け（個数・R/T・W/M・C/W等、単位は問わない）。
  // pq の input イベント（ユーザーの直接入力・reflectToQuote()・一括反映等、いずれも
  // dispatchEvent で発火）からのみ呼ぶ。onPay() 自体は addRow() 等の内部初期化からも
  // 呼ばれるため、そちら側に置くと「触っていない行」まで誤って記録されてしまう。
  // 適用側は conditions.js の switchPackingPattern() / _applyPatternQtyLinks()。
  function _recordPatternQty(id) {
    if (typeof _packingPatterns === 'undefined' || _packingPatterns.length < 2) return;
    const pat = _packingPatterns[_packingActiveIdx];
    const uid = document.getElementById(`uid-${id}`)?.value;
    if (!pat || !uid) return;
    if (!pat.qtyLinks) pat.qtyLinks = {};
    pat.qtyLinks[uid] = val(`pq-${id}`);
    // 紐付け済みになった以上「要確認」（＝他パターンには紐付けがあるが今のパターンには無い）
    // という状態ではなくなるため、直前の描画で付いていた警告表示を消す
    const pqEl = document.getElementById(`pq-${id}`);
    pqEl?.classList.add('pq-pattern-linked');
    pqEl?.classList.remove('pq-pattern-needs-check');
    if (pqEl) pqEl.title = '';
    if (typeof window.renderQtyPatternBar === 'function') window.renderQtyPatternBar();   // 表の上の「要確認 N 行」を更新
  }

  function onPay(id) {
    const pq = val(`pq-${id}`);
    const pc = document.getElementById(`pc-${id}`)?.value;
    const pp = val(`pp-${id}`);
    const mk = val(`mk-${id}`);
    const tr = document.getElementById(`row-${id}`);
    const indep = tr?.dataset.bcIndep === '1';
    const sellMode = _isSellMode(id);
    const bqEl = document.getElementById(`bq-${id}`);
    const bcEl = document.getElementById(`bc-${id}`);
    const bpEl = document.getElementById(`bp-${id}`);
    if (bqEl) bqEl.value = pq;
    if (sellMode) {
      // 売値ベースモード：売単価が入力値のため、ここでは仕入通貨＝売通貨に揃えるだけ。
      // 乗せ幅（mk）の再算出は pp/bp の oninput（_calcFromSell）側で行う
      if (bcEl) bcEl.value = pc;
    } else if (!indep) {
      // 連動モード：売通貨＝仕入通貨、売単価＝仕入単価＋乗せ幅
      if (bcEl) bcEl.value = pc;
      if (bpEl) { bpEl.dataset.base = pp; bpEl.value = _addPrice(pp, mk); }
    } else if (bpEl) {
      // 独立モード：売通貨は保持したまま、基準額（換算後の仕入単価）を追随させる。
      // 売単価＝基準額＋乗せ幅（売通貨建て）
      const base = _indepBase(id);
      bpEl.dataset.base = base;
      bpEl.value = _addPrice(base, mk);
      _updateBpBaseHint(id);
    }
    calc(id);
    _recalcPctDependents(id);
  }

  // 売単価＝基準額＋乗せ幅。小数の足し算の誤差（0.1 + 0.05 = 0.15000000000000002）を表示・計算に持ち込まない
  function _addPrice(a, b) { return Math.round((a + b) * 1e6) / 1e6; }

  function calc(id) {
    const pq = val(`pq-${id}`);
    const pp = val(`pp-${id}`);
    const bq = val(`bq-${id}`);
    const mk = val(`mk-${id}`);
    const bpEl = document.getElementById(`bp-${id}`);
    // 売単価＝基準額＋乗せ幅。基準額は連動モードなら仕入単価、
    // 独立モードなら仕入単価を売通貨へ換算し 切り上げた値（_floorUnit）。
    // 売値ベースモードでは売単価そのものが入力値のため上書きしない
    if (bpEl && !_isSellMode(id)) bpEl.value = _addPrice(parseFloat(bpEl.dataset.base) || 0, mk);
    // PROFIT SHARE：代理店へ仕入の金額（最低料金を含む）を返す扱い。売には数字を入れない（売単価 0・売の小計 0）
    // → 行の利益は −仕入（例：−EUR 40）で、社内利益（PS込み）から差し引く。売値ベースの入力値は toggleProfitShare が控えて戻す
    // 仕入が 0 で乗せ幅（売）に金額がある PS の行は「代理店から受け取る」＝売をそのままプラスで計上する
    {
      const trP = document.getElementById(`row-${id}`);
      if (bpEl && psPayMode(id)) {
        if (trP && _isSellMode(id) && trP.dataset.psPrevBp == null && (parseFloat(bpEl.value) || 0)) trP.dataset.psPrevBp = bpEl.value;
        bpEl.value = 0;
      } else if (bpEl && trP && trP.dataset.psPrevBp != null && _isSellMode(id)) {
        // 仕入を 0 にした（受け取る側に変わった）・PS を外した：控えた売単価を戻し、乗せ幅を算出し直す
        bpEl.value = trP.dataset.psPrevBp; delete trP.dataset.psPrevBp;
        const mkEl = document.getElementById(`mk-${id}`), pcv = document.getElementById(`pc-${id}`)?.value || 'JPY';
        if (mkEl) { const raw = val(`bp-${id}`) - val(`pp-${id}`); mkEl.value = pcv === 'JPY' ? Math.round(raw) : Math.round(raw * 100) / 100; }
      }
    }
    const bp = val(`bp-${id}`);
    const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
    const bc = document.getElementById(`bc-${id}`)?.value || 'JPY';
    // 行の請求小計・支払い合計（数量 × 単価。ミニマム＝最低料金があれば、それを下回らない）
    const costAmt  = applyRowMin(pq * pp, id, 'cost');
    const subtotal = applyRowMin(bq * bp, id, 'sell');
    const profit   = subtotal - costAmt;  // 行の利益（小計 - 支払い合計）
    {
      const trM = document.getElementById(`row-${id}`);
      syncIcUi(id);   // 適用する貿易条件の見た目（復元した行・貿易条件を変えた直後も）
      syncCnUi(id);   // 表示条件の見た目・判定の説明
      syncInsUi(id);  // 保険料の計算の見た目・説明
      const hasMin = (parseFloat(document.getElementById(`ppmin-${id}`)?.value) || 0) > 0 ||
                     (parseFloat(document.getElementById(`bpmin-${id}`)?.value) || 0) > 0;
      if (trM) {
        if (hasMin) trM.classList.add('row-min-mode');
        trM.querySelector('.min-mode-btn')?.classList.toggle('is-on', trM.classList.contains('row-min-mode'));
        const applied = subtotal > bq * bp || costAmt > pq * pp;
        if (applied) trM.dataset.minApplied = '1'; else delete trM.dataset.minApplied;
        // Industry の見た目用：ミニマムがオンなのに未入力／適用中の売値に「Min. 28.00 適用」／最低料金の通貨
        const minOn = trM.classList.contains('row-min-mode');
        trM.querySelector('.min-mode-btn')?.classList.toggle('is-empty', minOn && !hasMin);
        ['ppmin', 'bpmin'].forEach(f => document.getElementById(`${f}-${id}`)?.classList.toggle('is-empty', minOn && !hasMin));
        const mnote = trM.querySelector('.min-note');
        if (mnote) {
          const bpmin = parseFloat(document.getElementById(`bpmin-${id}`)?.value) || 0;
          const dec = bc === 'JPY' ? 0 : 2;
          mnote.textContent = (subtotal > bq * bp && bpmin > 0)
            ? 'Min. ' + bpmin.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : '';   // 「適用」は小計の状態チップ「MIN 適用」で示す（売値の欄は狭いため短く）
        }
        const mhint = trM.querySelector('.min-hint');
        if (mhint) mhint.textContent = pc === bc ? bc : '仕 ' + pc + ' ／ 売 ' + bc;
      }
      // 幅（売単価の上限）：売単価〜上限を「1,000〜2,500」と客先向けに示す。合計・小計は売単価（主）で計算する
      if (trM) {
        const hi = parseFloat(document.getElementById(`bphi-${id}`)?.value) || 0;
        const hasRange = hi > 0;
        if (hasRange) trM.classList.add('row-range-mode');
        const rangeOn = trM.classList.contains('row-range-mode');
        trM.querySelector('.range-mode-btn')?.classList.toggle('is-on', rangeOn);
        trM.querySelector('.range-mode-btn')?.classList.toggle('is-empty', rangeOn && !hasRange);
        document.getElementById(`bphi-${id}`)?.classList.toggle('is-empty', rangeOn && !hasRange);
        const rg = typeof rowRange === 'function' ? rowRange(bp, hi) : null;
        if (rg) trM.dataset.range = '1'; else delete trM.dataset.range;
        const rhint = trM.querySelector('.range-hint');
        if (rhint) {
          const dec = bc === 'JPY' ? 0 : 2, f = n => Number(n).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
          rhint.textContent = rg ? f(rg.lo) + '〜' + f(rg.hi) + ' ' + bc + '（合計は ' + f(bp) + ' で計算）' : (rangeOn && hasRange ? '上限は売単価（' + f(bp) + '）より大きい値にしてください' : '');
        }
      }
    }
    const canFx = typeof toJPY === 'function';
    const taxed = document.getElementById(`tx-${id}`)?.checked;
    const taxRate = (typeof getEffectiveTaxRate === 'function') ? getEffectiveTaxRate() : 0.10;
    // 実費フラグ（金額未確定・別途精算）。単価・金額を「実費」表示し合計から除外
    const isActualCost = document.getElementById(`ac-${id}`)?.value === '1';
    const trEl0 = document.getElementById(`row-${id}`);
    if (trEl0) {
      trEl0.classList.toggle('row-actual-cost', isActualCost);
      if (isActualCost) trEl0.dataset.actual = '1'; else delete trEl0.dataset.actual;
    }
    const acBtn0 = trEl0?.querySelector('.actual-cost-btn');
    if (acBtn0) acBtn0.classList.toggle('is-on', isActualCost);
    // PROFIT SHARE（代理店収益）：客先非表示・社内利益に計上。金額は通常表示
    const isProfitShare = document.getElementById(`ps-${id}`)?.value === '1';
    if (trEl0) {
      trEl0.classList.toggle('row-profit-share', isProfitShare);
      if (isProfitShare) trEl0.dataset.profitShare = '1'; else delete trEl0.dataset.profitShare;
    }
    const psBtn0 = trEl0?.querySelector('.profit-share-btn');
    if (psBtn0) psBtn0.classList.toggle('is-on', isProfitShare);
    // 都度請求（発生時のみ）：金額は通常表示、合計には加算しない
    const isConditional = document.getElementById(`co-${id}`)?.value === '1';
    if (trEl0) {
      trEl0.classList.toggle('row-conditional', isConditional);
      if (isConditional) trEl0.dataset.cond = '1'; else delete trEl0.dataset.cond;
    }
    const coBtn0 = trEl0?.querySelector('.cond-charge-btn');
    if (coBtn0) coBtn0.classList.toggle('is-on', isConditional);
    // 参考情報：金額は通常表示、合計には加算しない（都度とは別目的の注記）
    const isRefInfo = document.getElementById(`ri-${id}`)?.value === '1';
    if (trEl0) {
      trEl0.classList.toggle('row-ref-info', isRefInfo);
      if (isRefInfo) trEl0.dataset.refInfo = '1'; else delete trEl0.dataset.refInfo;
    }
    const riBtn0 = trEl0?.querySelector('.ref-info-btn');
    if (riBtn0) riBtn0.classList.toggle('is-on', isRefInfo);
    // 概算（金額は目安）：合計には通常どおり加算するが、金額の前に「約」を付けて表示する
    const isEstimate = document.getElementById(`es-${id}`)?.value === '1';
    if (trEl0) {
      trEl0.classList.toggle('row-estimate', isEstimate);
      if (isEstimate) trEl0.dataset.estimate = '1'; else delete trEl0.dataset.estimate;
    }
    const esBtn0 = trEl0?.querySelector('.est-btn');
    if (esBtn0) esBtn0.classList.toggle('is-on', isEstimate);
    // 小計セル
    const st = document.getElementById(`st-${id}`);
    if (st) {
      let stHTML;
      const isZeroConfirmed = document.getElementById(`zc-${id}`)?.value === '1';
      if (isActualCost) {
        stHTML = '<div class="st-main"><span class="actual-cost-badge actual-cost-badge--cell">実費</span></div><div class="st-state"></div>';
        st.innerHTML = stHTML;
        st.className = 'subtotal-cell subtotal-actual';
        // 利益は算出不能 → —
        const prAc = document.getElementById(`pr-${id}`);
        if (prAc) { prAc.innerHTML = '<div class="pr-main">—</div>'; prAc.className = 'profit-cell profit-zero'; }
        // ¥0✓ とは排他：0円バッジ/ボタンの ON を解除
        const zcBtnA = trEl0?.querySelector('.zero-confirm-btn');
        if (zcBtnA) zcBtnA.classList.remove('is-on');
        window._rowStateRefresh?.(trEl0);
        scheduleUpdateTotals();
        return;
      }
      const estPrefix = isEstimate ? '<span class="est-prefix" title="概算（目安の金額）">約</span>' : '';
      // 構造：.st-main（金額）／.st-sub.jpy（円換算の目安）／.st-sub.tax（消費税の目安）／.st-state（状態チップ＝_rowStateRefresh が埋める）
      // classic では .st-sub を縦に並べるだけ（従来の「文字＋br＋small」と同じ見た目）。Industry は 2 段目に 1 つだけ出す（円換算を優先）
      if (bc !== 'JPY' && canFx && subtotal) {
        const jpySub = Math.ceil(toJPY(subtotal, bc));
        stHTML = '<div class="st-main">' + estPrefix + fmt(subtotal) + '</div><div class="st-sub jpy"><small class="jpy-conv-hint">(≈¥' + fmt(jpySub) + ')</small></div>';
        if (taxed) stHTML += '<div class="st-sub tax"><small class="tax-hint">（消費税：≈¥' + fmt(Math.floor(jpySub * taxRate + 1e-7)) + '）</small></div>';
      } else {
        if (subtotal) {
          stHTML = '<div class="st-main">' + estPrefix + fmt(subtotal) + '</div>';
          if (taxed) stHTML += '<div class="st-sub tax"><small class="tax-hint">（消費税：' + fmt(Math.floor(subtotal * taxRate + 1e-7)) + '円）</small></div>';
        } else if (isZeroConfirmed) {
          stHTML = '<div class="st-main"><span class="zero-confirmed-badge">あえて¥0</span></div>';
        } else {
          stHTML = '<div class="st-main">—</div>';
        }
      }
      st.innerHTML = stHTML + '<div class="st-state"></div>';
      st.className = 'subtotal-cell' + (subtotal ? ' subtotal-has-value' : '');
      // ¥0✓ボタンの表示状態を同期
      const zcBtn = document.getElementById(`row-${id}`)?.querySelector('.zero-confirm-btn');
      if (zcBtn) zcBtn.classList.toggle('is-on', isZeroConfirmed);
    }
    // 利益セル
    const pr = document.getElementById(`pr-${id}`);
    // 仕入通貨と売通貨が異なる場合、profit（= subtotal - pq*pp）は異なる通貨の数値を
    // そのまま引き算した無意味な値になる（例：売 20 USD − 仕入 1939 INR ＝ 見かけ上 -1919）。
    // その場合は円換算後の差額のみを正として表示し、無意味な生の差は出さない。
    const ccyMismatch = pc !== bc;
    const isFx = canFx && (bc !== 'JPY' || pc !== 'JPY') && (subtotal || profit);
    // 仕入側だけミニマム（最低料金）が入っていて、売値側のミニマムが空の行（PROFIT SHARE など売が未確定のもの）：
    // 売の小計（数量×売単価）と仕入のミニマムを引き算しても意味のある利益にならない（数量しだいで赤字に見える）ため、
    // 利益・粗利率は計算せず「—」にする。仕入のミニマムは従来どおり仕入側に効く（costAmt）。合計・診断など他の集計は従来どおり
    const _ppminV = parseFloat(document.getElementById(`ppmin-${id}`)?.value) || 0;
    const _bpminV = parseFloat(document.getElementById(`bpmin-${id}`)?.value) || 0;
    const noProfitCalc = _ppminV > 0 && !(_bpminV > 0) && document.getElementById(`ps-${id}`)?.value !== '1';   // PS の行は −仕入 をそのまま利益に出す
    if (trEl0) { if (noProfitCalc) trEl0.dataset.noProfit = '1'; else delete trEl0.dataset.noProfit; }
    if (noProfitCalc) {
      pr.innerHTML = '<div class="pr-main">—</div>';
      pr.className = 'profit-cell profit-zero';
      pr.title = '仕入側だけミニマムが設定されていて、売値側のミニマムが空のため、利益・粗利率は計算しません';
    } else if (ccyMismatch && canFx) {
      const jpyProfit = Math.ceil(toJPY(subtotal, bc) - toJPY(costAmt, pc));
      const jpySub = toJPY(subtotal, bc);
      // 粗利率（Industry のみ表示）は 3 段目に分ける（2 段目は 1 行で、並べると換算の注記が切れるため）
      const rate = jpySub > 0 ? '<div class="pr-sub"><small class="pr-rate">粗利 ' + (jpyProfit / jpySub * 100).toFixed(1) + '%</small></div>' : '';
      pr.innerHTML = '<div class="pr-main">≈¥' + fmt(jpyProfit) + '</div>' +
        '<div class="pr-sub"><small class="jpy-conv-hint" title="仕入（' + pc + '）と売（' + bc + '）の通貨が異なるため、円換算後の差額のみを表示しています">円換算後</small></div>' + rate;
      pr.className = `profit-cell ${pClass(jpyProfit)}`; pr.title = '';
    } else if (isFx) {
      const jpyProfit = Math.ceil(toJPY(subtotal, bc) - toJPY(costAmt, pc));
      const rate = subtotal > 0 ? '<div class="pr-sub"><small class="pr-rate">粗利 ' + (profit / subtotal * 100).toFixed(1) + '%</small></div>' : '';
      pr.innerHTML = '<div class="pr-main">' + fmt(profit) + '</div><div class="pr-sub"><small class="jpy-conv-hint">(≈¥' + fmt(jpyProfit) + ')</small></div>' + rate;
      pr.className = `profit-cell ${pClass(profit)}`; pr.title = '';
    } else {
      // 粗利率（Industry のみ表示。classic は .pr-rate を CSS で隠す）
      const rate = subtotal > 0 ? ' <small class="pr-rate">粗利 ' + (profit / subtotal * 100).toFixed(1) + '%</small>' : '';
      pr.innerHTML = '<div class="pr-main">' + fmt(profit) + '</div>' + (rate ? '<div class="pr-sub">' + rate + '</div>' : '');
      pr.className = `profit-cell ${pClass(profit)}`; pr.title = '';
    }
    window._rowStateRefresh?.(trEl0);
    scheduleUpdateTotals();
  }

  function pClass(p) {
    return p > 0 ? 'profit-pos' : p < 0 ? 'profit-neg' : 'profit-zero';
  }

  // ¥0✓ / 実費 / PS / 都度 / 参考 は排他。指定 id 以外のフラグをクリア
  function _clearRowFlagsExcept(id, keep) {
    ['zc', 'ac', 'ps', 'co', 'ri'].forEach(f => {
      if (f === keep) return;
      const el = document.getElementById(`${f}-${id}`);
      if (el) el.value = '';
    });
  }
  // ========== 0円確認済みトグル ==========
  function toggleZeroConfirmed(id) {
    const zcEl = document.getElementById(`zc-${id}`);
    if (!zcEl) return;
    zcEl.value = zcEl.value === '1' ? '' : '1';
    if (zcEl.value === '1') _clearRowFlagsExcept(id, 'zc');
    calc(id);
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }

  // ========== 実費トグル（金額未確定・合計から除外） ==========
  function toggleActualCost(id) {
    const acEl = document.getElementById(`ac-${id}`);
    if (!acEl) return;
    acEl.value = acEl.value === '1' ? '' : '1';
    if (acEl.value === '1') _clearRowFlagsExcept(id, 'ac');
    calc(id);
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.toggleActualCost = toggleActualCost;

  // ========== PROFIT SHARE トグル（客先非表示・社内利益に計上） ==========
  function toggleProfitShare(id) {
    const psEl = document.getElementById(`ps-${id}`);
    if (!psEl) return;
    psEl.value = psEl.value === '1' ? '' : '1';
    if (psEl.value === '1') _clearRowFlagsExcept(id, 'ps');
    // 売値ベースの行は売単価が手入力のため、PS の間は控えておき、外したときに戻す（連動の行は calc が仕入＋乗せ幅で作り直す）
    const tr = document.getElementById(`row-${id}`), bpEl = document.getElementById(`bp-${id}`);
    if (tr && bpEl && _isSellMode(id) && psEl.value !== '1' && tr.dataset.psPrevBp != null) { bpEl.value = tr.dataset.psPrevBp; delete tr.dataset.psPrevBp; }   // 控えるのは calc（返す側のとき）
    if (psEl.value !== '1' && _isSellMode(id)) _calcFromSell(id);   // 乗せ幅を戻した売単価から算出し直す
    calc(id);
    _recalcPctDependents(id);
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.toggleProfitShare = toggleProfitShare;

  // ========== 都度請求トグル（発生時のみ／必要時のみ。金額は表示・合計に加算しない） ==========
  function toggleConditional(id) {
    const coEl = document.getElementById(`co-${id}`);
    if (!coEl) return;
    coEl.value = coEl.value === '1' ? '' : '1';
    if (coEl.value === '1') _clearRowFlagsExcept(id, 'co');
    calc(id);
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.toggleConditional = toggleConditional;

  // ========== 参考情報トグル（金額は表示・合計に加算しない。都度＝発生時のみ請求とは別目的） ==========
  function toggleRefInfo(id) {
    const riEl = document.getElementById(`ri-${id}`);
    if (!riEl) return;
    riEl.value = riEl.value === '1' ? '' : '1';
    if (riEl.value === '1') _clearRowFlagsExcept(id, 'ri');
    calc(id);
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.toggleRefInfo = toggleRefInfo;

  // ========== 概算トグル（金額は目安。合計には通常どおり加算する） ==========
  // ¥0✓/実費/PS/都度/参考とは異なり、合計からの除外や客先非表示を伴わない独立したフラグ
  // なので、_clearRowFlagsExcept の排他グループには含めない（他フラグと併用可能）。
  function toggleEstimate(id) {
    const esEl = document.getElementById(`es-${id}`);
    if (!esEl) return;
    esEl.value = esEl.value === '1' ? '' : '1';
    calc(id);
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.toggleEstimate = toggleEstimate;

  // ========== ミニマム（最低料金）==========
  // ON：最低料金の入力欄を出す（Industry は「その他 ▾」の中）。OFF：最低料金を消して通常の「数量 × 単価」に戻す
  function toggleMinMode(id) {
    const tr = document.getElementById(`row-${id}`);
    if (!tr) return;
    const on = !tr.classList.contains('row-min-mode');
    tr.classList.toggle('row-min-mode', on);
    if (!on) ['ppmin', 'bpmin'].forEach(f => { const el = document.getElementById(`${f}-${id}`); if (el) el.value = ''; });
    calc(id);
    if (on) {
      if (window.rowDetailToggle && !document.getElementById(`bpmin-${id}`)?.offsetParent) window.rowDetailToggle(tr, true);
      setTimeout(() => { const el = document.getElementById(`bpmin-${id}`); if (el && el.offsetParent) el.focus(); }, 0);
    }
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.toggleMinMode = toggleMinMode;

  // ========== 幅（金額の範囲：売単価〜上限） ==========
  // ON：上限の入力欄を出す（Industry は「その他 ▾」の中）。OFF：上限を消して通常の単価に戻す。
  // 客先向けの出力は単価・金額を「1,000〜2,500」と示し、合計・小計は売単価（主）で計算する
  function toggleRangeMode(id) {
    const tr = document.getElementById(`row-${id}`);
    if (!tr) return;
    const on = !tr.classList.contains('row-range-mode');
    tr.classList.toggle('row-range-mode', on);
    const el = document.getElementById(`bphi-${id}`);
    if (!on && el) el.value = '';
    calc(id);
    if (on) {
      if (window.rowDetailToggle && !el?.offsetParent) window.rowDetailToggle(tr, true);
      setTimeout(() => { const e2 = document.getElementById(`bphi-${id}`); if (e2 && e2.offsetParent) e2.focus(); }, 0);
    }
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.toggleRangeMode = toggleRangeMode;

  // ========== % 計算モード ==========
  // ========== 保険料の計算（保険カテゴリの行・2026-11） ==========
  // 保険料 ＝ 貨物価額（インボイス金額・通貨を選べる）× 保険価額率（既定 110%）× 保険料率（%）
  // 結果をこの行の仕入単価（pp・仕入通貨）に入れる。売単価は従来どおり 仕入＋乗せ幅。最低保険料は仕入の MIN（ppmin）。
  // 入力値は行の隠し欄 ins-<id> に JSON {v:貨物価額, c:通貨, k:保険価額率, r:料率} で持つ（保存・複製・貼り付けは他の欄と同じ）。
  function rowInsGet(id) {
    const raw = document.getElementById(`ins-${id}`)?.value || '';
    if (!raw) return null;
    try { const o = JSON.parse(raw); return (o && typeof o === 'object') ? o : null; } catch (e) { return null; }
  }
  window.rowInsGet = rowInsGet;
  // 御見積書に表記する「インボイス価格」（保険料の計算がONで、貨物価額が入っていて、表記がONの行だけ）。{ c:通貨, v:金額 } か null
  function rowInsInvoice(id) {
    const tr = document.getElementById(`row-${id}`);
    if (!tr || !tr.classList.contains('row-ins-mode')) return null;
    const o = rowInsGet(id);
    if (!o || o.iv === 0 || o.iv === '0' || o.iv === false) return null;
    const v = parseFloat(o.v);
    if (!(v > 0)) return null;
    const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
    return { c: o.c || pc, v };
  }
  window.rowInsInvoice = rowInsInvoice;
  // 表記の文面：「インボイス価格 5,000,000円として」「インボイス価格 USD 50,000として」／英語「Based on invoice value of USD 50,000」
  window.insInvoiceText = function (inv, en) {
    if (!inv) return '';
    const n = (inv.c === 'JPY' ? Math.round(inv.v) : Math.round(inv.v * 100) / 100)
      .toLocaleString(en ? 'en-US' : 'ja-JP', { maximumFractionDigits: inv.c === 'JPY' ? 0 : 2 });
    if (en) return `Based on invoice value of ${inv.c} ${n}`;
    return inv.c === 'JPY' ? `インボイス価格 ${n}円として` : `インボイス価格 ${inv.c} ${n}として`;
  };
  function _insRoundPremium(x, ccy) {
    // 保険料は 1 円（外貨は小数 2 桁）の端数を切り上げる（計算タブの「保険料計算」と同じ慣行）
    return ccy === 'JPY' ? Math.ceil(x - 1e-9) : Math.ceil(x * 100 - 1e-9) / 100;
  }
  // 計算：{ insured（保険価額・貨物価額の通貨）, premium（仕入通貨）, premSrc（貨物価額の通貨のままの保険料）, ok, reason }
  function _insCompute(id) {
    const o = rowInsGet(id) || {};
    const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
    const v = parseFloat(o.v), r = parseFloat(o.r);
    const k = (o.k === '' || o.k === undefined || o.k === null) ? 110 : parseFloat(o.k);
    const c = o.c || pc;
    if (!(v > 0) || !(r > 0) || !(k > 0)) return { ok: false, reason: 'incomplete', c, pc, v, k, r };
    const insured = v * k / 100;
    const premSrc = insured * r / 100;
    const conv = _convCur(premSrc, c, pc);
    if (!isFinite(conv)) return { ok: false, reason: 'fx', c, pc, v, k, r, insured, premSrc };
    const premium = _insRoundPremium(conv, pc);
    // マージン方式：実際の保険料＝売、マージン（保険料の m%）＝乗せ幅、仕入＝保険料−マージン。m が空・0 なら従来どおり（仕入＝保険料）
    const m = Math.min(Math.max(parseFloat(o.m) || 0, 0), 100);
    const margin = m > 0 ? (pc === 'JPY' ? Math.round(premium * m / 100) : Math.round(premium * m) / 100) : 0;
    const cost = (m > 0) ? Math.round((premium - margin) * 100) / 100 : premium;
    return { ok: true, c, pc, v, k, r, m, insured, premSrc, premium, margin, cost };
  }
  function _insFmt(x, ccy) {
    const n = ccy === 'JPY' ? Math.round(x) : Math.round(x * 100) / 100;
    return n.toLocaleString('ja-JP', { maximumFractionDigits: ccy === 'JPY' ? 0 : 2 });
  }
  function _insReadUi(id) {
    const tr = document.getElementById(`row-${id}`);
    if (!tr) return null;
    const g = sel => tr.querySelector(sel);
    const o = { v: g('.ins-v')?.value ?? '', c: g('.ins-c')?.value || '', k: g('.ins-k')?.value ?? '', r: g('.ins-r')?.value ?? '', m: g('.ins-m')?.value ?? '', iv: g('.ins-iv')?.checked === false ? 0 : 1 };
    const el = document.getElementById(`ins-${id}`);
    if (el) el.value = JSON.stringify(o);
    return o;
  }
  // 入力のたびに計算して仕入単価に入れる（入力が足りないあいだは仕入単価を上書きしない）
  function _calcIns(id) {
    _insReadUi(id);
    const res = _insCompute(id);
    if (res.ok) {
      const ppEl = document.getElementById(`pp-${id}`);
      if (ppEl) ppEl.value = res.cost;
      { const mkEl = document.getElementById(`mk-${id}`);
        if (mkEl) {
          if (res.m > 0) mkEl.value = res.margin;   // マージン方式：乗せ幅も自動
          else if (mkEl.dataset.insLocked === '1') mkEl.value = 0;   // マージン率を 0 に戻した：自動で入れていた乗せ幅も外す（仕入＝保険料に戻るのに、前の乗せ幅が残って売が膨らむのを防ぐ）
        } }
      onPay(id);     // calc → syncInsUi（説明を更新）
    } else {
      syncInsUi(id);
    }
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.rowInsCalc = _calcIns;
  // 行の見た目（ボタンの ON/OFF・仕入単価の読み取り専用・説明）を値に合わせる。復元・複製・値の変更のたびに呼ばれる（軽い処理・値は計算しない）
  function syncInsUi(id) {
    const tr = document.getElementById(`row-${id}`);
    if (!tr) return;
    const o = rowInsGet(id);
    if (o) tr.classList.add('row-ins-mode');
    const on = tr.classList.contains('row-ins-mode');
    tr.querySelector('.ins-mode-btn')?.classList.toggle('is-on', on);
    const ppEl = document.getElementById(`pp-${id}`);
    if (ppEl) {
      const lock = on && !tr.classList.contains('row-pct-mode');
      if (ppEl.dataset.insLocked === '1' && !lock) { ppEl.readOnly = false; ppEl.setAttribute('data-col', '4'); delete ppEl.dataset.insLocked; }
      if (lock) { ppEl.readOnly = true; ppEl.removeAttribute('data-col'); ppEl.dataset.insLocked = '1'; }
    }
    // マージン方式（マージン率が入っているあいだ）は乗せ幅も計算結果なので読み取り専用にする。外れたら元に戻す
    {
      const mkEl = document.getElementById(`mk-${id}`);
      if (mkEl) {
        const lockMk = on && (parseFloat((o || {}).m) || 0) > 0;
        if (lockMk) { mkEl.readOnly = true; mkEl.dataset.insLocked = '1'; }
        else if (mkEl.dataset.insLocked === '1') { mkEl.readOnly = false; delete mkEl.dataset.insLocked; }
      }
    }
    if (!on) return;
    const g = sel => tr.querySelector(sel);
    // 復元した行：保存された値を入力欄へ（入力中の欄は触らない）
    if (o && !tr._insFilled) {
      const set = (sel, v) => { const e = g(sel); if (e && v !== undefined && v !== null && document.activeElement !== e) e.value = v; };
      set('.ins-v', o.v); set('.ins-k', (o.k === '' || o.k === undefined) ? 110 : o.k); set('.ins-r', o.r); set('.ins-m', o.m);
      { const iv = g('.ins-iv'); if (iv) iv.checked = !(o.iv === 0 || o.iv === '0' || o.iv === false); }   // 見積書にインボイス価格を表記（保存値が無い旧データは ON）
      const c = g('.ins-c'); if (c && o.c) { if (![...c.options].some(op => op.value === o.c)) c.add(new Option(o.c, o.c)); c.value = o.c; }
      tr._insFilled = true;
    }
    const hint = g('.ins-hint');
    if (hint) {
      const res = _insCompute(id);
      let txt = '', warn = false;
      if (res.ok) {
        txt = `保険価額 ${res.c} ${_insFmt(res.insured, res.c)}（貨物価額 ${_insFmt(res.v, res.c)} × ${res.k}%）→ 保険料 ${res.c} ${_insFmt(res.premSrc, res.c)}（${res.r}%）`;
        if (res.c !== res.pc) txt += ` ≈ ${res.pc} ${_insFmt(res.premium, res.pc)}`;
        txt += res.m > 0
          ? `　→ 売 ${res.pc} ${_insFmt(res.premium, res.pc)}／マージン ${res.m}% ${res.pc} ${_insFmt(res.margin, res.pc)}／仕入 ${res.pc} ${_insFmt(res.cost, res.pc)}`
          : '　→ 仕入単価に反映';
      } else if (res.reason === 'fx') { txt = '⚠ 為替レートが未取得のため通貨を換算できません（仕入単価は変えていません）'; warn = true; }
      else { txt = '貨物価額と保険料率を入れると、保険料を仕入単価に自動で入れます（解除は「🛡️ 保険料」をもう一度押す）'; }
      if (hint.textContent !== txt) hint.textContent = txt;
      hint.classList.toggle('is-warn', warn);
    }
  }
  window.syncInsUi = syncInsUi;
  function toggleInsMode(id, force) {
    const tr = document.getElementById(`row-${id}`);
    if (!tr) return;
    const on = (force === undefined) ? !tr.classList.contains('row-ins-mode') : !!force;
    if (on === tr.classList.contains('row-ins-mode')) return;
    if (on && (tr.classList.contains('row-pct-mode') || _isSellMode(id))) {
      if (typeof quoteShowToast === 'function') quoteShowToast('「%」または「売値ベース」がONのため、保険料の計算は使えません。先に解除してください', 'warning');
      return;
    }
    tr.classList.toggle('row-ins-mode', on);
    const el = document.getElementById(`ins-${id}`);
    if (!on) {
      if (el) el.value = '';
      delete tr._insFilled;
    } else {
      // 通貨は仕入通貨を初期値に。保険価額率は 110%
      const c = tr.querySelector('.ins-c');
      if (c && !c.value) c.value = document.getElementById(`pc-${id}`)?.value || 'JPY';
      const k = tr.querySelector('.ins-k'); if (k && k.value === '') k.value = 110;
      const mg = tr.querySelector('.ins-m'); if (mg && mg.value === '') mg.value = 10;   // マージン率の初期値（実際の保険料の 10%）
      _insReadUi(id);
      tr._insFilled = true;
    }
    syncInsUi(id);
    if (on) {
      if (window.rowDetailToggle && !tr.querySelector('.ins-group')?.offsetParent) window.rowDetailToggle(tr, true);
      setTimeout(() => { const v = tr.querySelector('.ins-v'); if (v && v.offsetParent) v.focus(); }, 0);
    }
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.toggleInsMode = toggleInsMode;
  // 保険料カテゴリを選んだとき（手で変えたときだけ・復元では呼ばない）：仕入単価が未入力で、他のモードを使っていなければ保険料の計算を ON にして入力欄を出す
  function _insAutoOn(id) {
    const tr = document.getElementById(`row-${id}`);
    if (!tr || document.getElementById(`cat-${id}`)?.value !== 'insurance') return;
    if (tr.classList.contains('row-ins-mode') || tr.classList.contains('row-pct-mode') || _isSellMode(id)) return;
    if ((parseFloat(document.getElementById(`pp-${id}`)?.value) || 0) > 0) return;
    toggleInsMode(id, true);
  }
  // 為替レートを変えたとき・仕入通貨を変えたとき、保険料の行を計算し直す（入力が揃っている行だけ）
  function recalcInsRows() {
    document.querySelectorAll('#tableBody tr.row-ins-mode[id^="row-"]:not([data-virtual])').forEach(tr => {
      const rid = tr.id.replace('row-', '');
      if (_insCompute(rid).ok) _calcIns(rid); else syncInsUi(rid);
    });
  }
  window.recalcInsRows = recalcInsRows;

  function togglePctMode(id) {
    const tr = document.getElementById(`row-${id}`);
    if (!tr) return;
    if (!tr.classList.contains('row-pct-mode') && tr.classList.contains('row-ins-mode')) { if (typeof quoteShowToast === 'function') quoteShowToast('「保険料の計算」がONのため、%計算は使えません。先に解除してください', 'warning'); return; }
    const on = !tr.classList.contains('row-pct-mode');
    _setPctModeUI(id, on);
    const ppmode = document.getElementById(`ppmode-${id}`);
    if (ppmode) ppmode.value = on ? 'pct' : '';
    if (on) {
      _calcPct(id);
      if (typeof quoteShowToast === 'function') quoteShowToast('% 計算モードをONにしました。%率と基準額を入力してください。', 'info');
      setTimeout(() => { const r = document.getElementById(`pprate-${id}`); if (r && r.offsetParent) { r.focus(); r.select(); } }, 0);
    } else {
      // 直接入力モードに戻す：pp を再び編集可能に
      const ppEl = document.getElementById(`pp-${id}`);
      if (ppEl) {
        ppEl.readOnly = false;
        ppEl.setAttribute('data-col', '4');
        ppEl.value = 0;
      }
      onPay(id);
    }
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }

  function _setPctModeUI(id, on) {
    const tr = document.getElementById(`row-${id}`);
    if (!tr) return;
    tr.classList.toggle('row-pct-mode', on);
    const btn = tr.querySelector('.pct-mode-btn');
    if (btn) btn.classList.toggle('is-on', on);
    const ppEl     = document.getElementById(`pp-${id}`);
    const pprateEl = document.getElementById(`pprate-${id}`);
    if (ppEl) {
      ppEl.readOnly = on;
      ppEl.tabIndex = on ? -1 : 0;
      if (on) ppEl.removeAttribute('data-col'); else ppEl.setAttribute('data-col', '4');
    }
    if (pprateEl) {
      pprateEl.tabIndex = on ? 0 : -1;
      if (on) pprateEl.setAttribute('data-col', '4'); else pprateEl.removeAttribute('data-col');
    }
    const ppbaseEl2 = document.getElementById(`ppbase-${id}`);
    if (!on && ppbaseEl2) ppbaseEl2.readOnly = false;
  }

  // 参照行（「○○の ○%」の ○○）の金額を、この行の 1 単位あたりの基準額にして返す（この行の仕入通貨建て）。
  //   参照行の小計（数量×売単価。ミニマムがあれば適用後）を、この行の数量で割る。
  //   ・この行の数量が参照行の数量と同じなら、従来どおり「参照行の売単価」と同じ値（1 単位あたりの % ）
  //   ・この行が 1 件（JOB・AWB など）で参照行が 500 C/W なら、参照行の「金額」そのものが基準（A/F の 5% など）
  //   以前は参照行の売単価（1.95 EUR）をそのまま円として 5% にし、0.0975 円→0 円になっていた（数量も通貨も無視）。
  //   通貨が違うときは、この行の仕入通貨へ換算する（為替が未取得で換算できないときは null）
  function _pctRefBase(id, refId) {
    const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
    const refBc = document.getElementById(`bc-${refId}`)?.value || 'JPY';
    const refQty = val(`bq-${refId}`) || val(`pq-${refId}`);
    const refAmt = applyRowMin(refQty * val(`bp-${refId}`), refId, 'sell');
    const myQty = val(`pq-${id}`);
    const per = refAmt / (myQty > 0 ? myQty : 1);
    const conv = _convCur(per, refBc, pc);
    return isFinite(conv) ? conv : null;
  }

  function _calcPct(id) {
    const rate = val(`pprate-${id}`);
    const pprefUid = document.getElementById(`ppref-${id}`)?.value;
    let base;
    if (pprefUid) {
      const refId = _findRowIdByUid(pprefUid);
      if (refId !== null) {
        base = _pctRefBase(id, refId);
        if (base === null) return;   // 為替が未取得で換算できない：仕入単価を 0 などで上書きしない
        const ppbaseEl = document.getElementById(`ppbase-${id}`);
        if (ppbaseEl) { ppbaseEl.value = Math.round(base * 100) / 100; ppbaseEl.readOnly = true; }
      } else {
        base = val(`ppbase-${id}`);
      }
    } else {
      base = val(`ppbase-${id}`);
    }
    const pc   = document.getElementById(`pc-${id}`)?.value || 'JPY';
    const raw  = base * rate / 100;
    const computed = pc === 'JPY' ? Math.round(raw) : Math.round(raw * 100) / 100;
    const ppEl = document.getElementById(`pp-${id}`);
    if (ppEl) ppEl.value = computed;
    onPay(id);
  }
  // 為替レートを変えたとき、他の行を基準にしている % 行を計算し直す（外から呼ぶ）
  window.recalcPctRows = function () {
    recalcInsRows();   // 保険料の行（貨物価額の通貨 → 仕入通貨）も為替の変更に追従
    document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-virtual])').forEach(tr => {
      const rid = tr.id.replace('row-', '');
      if (document.getElementById(`ppref-${rid}`)?.value && tr.classList.contains('row-pct-mode')) _calcPct(rid);
    });
  };

  // 保存データ復元時に conditions.js から呼び出す
  function _restorePctMode(id) {
    _setPctModeUI(id, true);
    _calcPct(id);
  }
  window._restorePctMode = _restorePctMode;

  // ========== 売値ベースモード（既存システムから売値のみを移植する場合向け）==========
  // 通常は 仕入単価(pp)＋乗せ幅(mk)＝売単価(bp) が入力の向き（pp が真の入力値）。
  // 既存システムからの移植やメール取込では売値しか分からないことが多いため、
  // この行に限り「売値を先に決め、仕入を入力して乗せ幅を割り出す」向きにする：
  //   売単価(bp)＝入力（固定）／仕入単価(pp)＝入力／乗せ幅(mk)＝bp－pp を自動算出（編集不可）。
  // 仕入が未入力（空欄）の間は乗せ幅も空欄のまま（売値＝全額が利益に見えないよう、仕入を入れた時点で算出）。
  // ppmode フィールド（% 計算モードと同じ保存領域）に 'sell' を記録することでこの状態を保存・復元する。
  function _isSellMode(id) {
    return document.getElementById(`ppmode-${id}`)?.value === 'sell';
  }

  function _setSellModeUI(id, on) {
    const tr = document.getElementById(`row-${id}`);
    if (!tr) return;
    tr.classList.toggle('row-sell-mode', on);
    tr.querySelector('.sell-mode-btn')?.classList.toggle('is-on', on);
    const ppEl = document.getElementById(`pp-${id}`);
    const bpEl = document.getElementById(`bp-${id}`);
    const mkEl = document.getElementById(`mk-${id}`);
    if (ppEl) {
      ppEl.readOnly = false;
      ppEl.tabIndex = 0;
      ppEl.classList.remove('display-field');
      ppEl.setAttribute('data-col', '4');
      ppEl.placeholder = on ? '仕入を入力' : '';
      ppEl.title = on ? '仕入単価を入力すると、売単価との差が乗せ幅として自動算出されます（売値ベースモード）' : '';
    }
    if (bpEl) {
      bpEl.readOnly = !on;
      bpEl.tabIndex = on ? 0 : -1;
      bpEl.classList.toggle('display-field', !on);
    }
    if (mkEl) {
      mkEl.readOnly = on;
      mkEl.tabIndex = on ? -1 : 0;
      mkEl.classList.toggle('display-field', on);
      mkEl.title = on
        ? '乗せ幅＝売単価－仕入単価（自動算出・売値ベースモード）。仕入単価を入力すると表示されます'
        : '乗せ幅：仕入単価に加算して売単価になります';
    }
  }

  function _calcFromSell(id) {
    const ppEl = document.getElementById(`pp-${id}`);
    const mkEl = document.getElementById(`mk-${id}`);
    const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
    if (mkEl) {
      if (ppEl && String(ppEl.value).trim() !== '') {
        const raw = val(`bp-${id}`) - val(`pp-${id}`);
        mkEl.value = pc === 'JPY' ? Math.round(raw) : Math.round(raw * 100) / 100;
      } else {
        mkEl.value = '';   // 仕入が未入力の間は乗せ幅も出さない
      }
    }
    onPay(id);
  }

  // 売値ベースのオン／オフ（行の「売値ベース」ボタン）。
  //  オフ：売単価・乗せ幅は今の値のまま、通常の入力（仕入＋乗せ幅＝売値。乗せ幅が入力・売値は表示専用）に戻す。
  //        仕入が空欄のままなら 仕入 0・乗せ幅＝売値 にして、売値が消えないようにする。
  //  オン：売値を先に決める向きへ。乗せ幅は 売−仕入 の自動算出になり、今の売値は変わらない。
  function toggleSellMode(id) {
    const tr = document.getElementById(`row-${id}`);
    const modeEl = document.getElementById(`ppmode-${id}`);
    if (!tr || !modeEl) return;
    const toast = (m, t) => { if (typeof quoteShowToast === 'function') quoteShowToast(m, t || 'info', 4500); };
    if (!_isSellMode(id) && tr.classList.contains('row-ins-mode')) { toast('「保険料の計算」がONのため、売値ベースは使えません。先に解除してください', 'warning'); return; }
    if (_isSellMode(id)) {
      const ppEl = document.getElementById(`pp-${id}`);
      const mkEl = document.getElementById(`mk-${id}`);
      const bp = val(`bp-${id}`);
      if (ppEl && String(ppEl.value).trim() === '') {
        const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
        ppEl.value = 0;
        if (mkEl) mkEl.value = pc === 'JPY' ? Math.round(bp) : Math.round(bp * 100) / 100;
      }
      modeEl.value = '';
      _setSellModeUI(id, false);
      onPay(id);   // 売単価＝仕入単価＋乗せ幅（売値は変わらない）
      toast('売値ベースを解除しました（仕入＋乗せ幅＝売値の通常入力に戻りました）');
    } else {
      if (tr.classList.contains('row-pct-mode') || modeEl.value === 'pct') {
        toast('⚠️ % 計算モードを解除してから、売値ベースにしてください', 'warn'); return;
      }
      if (tr.dataset.bcIndep === '1') {
        toast('⚠️ 仕入と売値の通貨が違う行は、売値ベースにできません（通貨を同じにしてください）', 'warn'); return;
      }
      modeEl.value = 'sell';
      _setSellModeUI(id, true);
      _calcFromSell(id);
      toast('売値ベースにしました。売値を決め、仕入単価を入力すると乗せ幅が自動で出ます');
    }
    modeEl.dispatchEvent(new Event('change', { bubbles: true }));   // 未保存の目印・バッジ更新
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  window.toggleSellMode = toggleSellMode;

  // 保存データ復元時に conditions.js から呼び出す
  function _restoreSellMode(id) {
    _setSellModeUI(id, true);
    _calcFromSell(id);
  }
  window._restoreSellMode = _restoreSellMode;

  // ========== % 行リンク ==========
  const _pctRecalcInFlight = new Set();

  function _findRowIdByUid(uid) {
    if (!uid) return null;
    for (const tr of document.querySelectorAll('#tableBody tr[id^="row-"]')) {
      if (tr.dataset.virtual) continue;
      const uidEl = tr.querySelector('[data-field="uid"]');
      if (uidEl && uidEl.value === uid) return parseInt(tr.id.replace('row-', ''));
    }
    return null;
  }

  // 参照行の見分けやすい名前：「品名（サブコン／パターン）」＝同じ品名が複数あっても区別できる
  function _pprefLabel(rowId) {
    const nm = document.getElementById(`nm-${rowId}`)?.value?.trim() || `行 ${rowId}`;
    const sv = document.getElementById(`sv-${rowId}`)?.value?.trim() || '', pt = document.getElementById(`pt-${rowId}`)?.value?.trim() || '';
    const where = [sv, pt].filter(Boolean).join('／');
    return where ? `${nm}（${where}）` : nm;
  }
  // 参照先の表示（行の中の「参照：…」と 📍 ボタン）を更新
  function _syncPprefWhere(id) {
    const tr = document.getElementById(`row-${id}`);
    const box = tr && tr.querySelector('.ppref-where');
    if (!box) return;
    const uid = document.getElementById(`ppref-${id}`)?.value || '';
    const refId = uid ? _findRowIdByUid(uid) : null;
    const txt = box.querySelector('.ppref-where-txt');
    if (!uid) { box.hidden = true; if (txt) txt.textContent = ''; return; }
    box.hidden = false;
    if (txt) txt.textContent = refId ? '参照：' + _pprefLabel(refId) : '参照先の行が見つかりません';
    box.classList.toggle('is-missing', !refId);
  }
  function _flashRow(tr) {
    if (!tr) return;
    try { tr.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
    tr.classList.remove('ppref-flash'); void tr.offsetWidth; tr.classList.add('ppref-flash');
    setTimeout(() => tr.classList.remove('ppref-flash'), 2200);
  }
  // ％の基準として他の行から指定されている行に「％の参照元」の印を出す（品名の下）
  let _pctRefRaf = 0;
  function refreshPctRefBadges() {
    _pctRefRaf = 0;
    const tbody = document.getElementById('tableBody');
    if (!tbody) return;
    const rows = Array.from(tbody.querySelectorAll('tr[id^="row-"]')).filter(t => !t.dataset.type && !t.dataset.virtual);
    const users = {};   // 参照元 uid → それを基準にしている行の id 一覧
    rows.forEach(t => {
      const id = t.id.replace('row-', '');
      const ref = document.getElementById('ppref-' + id)?.value;
      if (ref && t.classList.contains('row-pct-mode')) (users[ref] = users[ref] || []).push(id);
    });
    rows.forEach(t => {
      const id = t.id.replace('row-', '');
      const nmEl = document.getElementById('nm-' + id);
      if (!nmEl) return;
      let badge = t.querySelector('.row-pctref-badge');
      const uid = document.getElementById('uid-' + id)?.value;
      const list = (uid && users[uid]) || [];
      t.classList.toggle('is-pct-ref', list.length > 0);
      if (!list.length) { if (badge) badge.remove(); return; }
      if (!badge) {
        badge = document.createElement('button');
        badge.type = 'button';
        badge.className = 'row-pctref-badge';
        const anchor = t.querySelector('.row-merge-badge') || nmEl;
        anchor.insertAdjacentElement('afterend', badge);
        badge.addEventListener('click', e => {
          e.stopPropagation();
          (badge._users || []).forEach((uid2, i) => { const r = document.getElementById('row-' + uid2); if (r) { if (i === 0) r.scrollIntoView({ block: 'center', behavior: 'smooth' }); r.classList.remove('ppref-flash'); void r.offsetWidth; r.classList.add('ppref-flash'); setTimeout(() => r.classList.remove('ppref-flash'), 2200); } });
        });
      }
      badge._users = list;
      badge.textContent = '％の参照元 ×' + list.length;
      badge.title = 'この行は、次の行の％の基準額として使われています（押すと表で光らせます）：\n' + list.map(i => '・' + _pprefLabel(i)).join('\n');
    });
  }
  function schedulePctRefBadges() { if (!_pctRefRaf) _pctRefRaf = requestAnimationFrame(refreshPctRefBadges); }
  window.refreshPctRefBadges = refreshPctRefBadges;
  (function wirePctRefBadges() {
    const tbody = document.getElementById('tableBody');
    if (!tbody || tbody.dataset.pctRefWired) return;
    tbody.dataset.pctRefWired = '1';
    tbody.addEventListener('change', schedulePctRefBadges);
    tbody.addEventListener('input', e => { const f = e.target && e.target.dataset && e.target.dataset.field; if (f === 'nm' || f === 'sv' || f === 'pt') schedulePctRefBadges(); });
    tbody.addEventListener('click', schedulePctRefBadges);   // ％ボタン・削除など
    new MutationObserver(schedulePctRefBadges).observe(tbody, { childList: true });
    setTimeout(schedulePctRefBadges, 0);
  })();

  function pprefShowRef(id) {
    const uid = document.getElementById(`ppref-${id}`)?.value || '';
    const refId = uid ? _findRowIdByUid(uid) : null;
    if (!refId) { if (typeof quoteShowToast === 'function') quoteShowToast('⚠️ 参照先の行が見つかりません', 'warn', 2500); return; }
    const tr = document.getElementById('row-' + refId);
    if (tr && tr.offsetParent === null && typeof expandAllGroups === 'function') { try { expandAllGroups(); } catch (e) {} }
    _flashRow(document.getElementById('row-' + refId));
  }
  window.pprefShowRef = pprefShowRef;

  // 明細テーブルの行を直接クリックして、％の基準にする行を選ぶ
  let _pprefPick = null;
  function pprefEndPick() {
    if (!_pprefPick) return;
    const { onClick, onKey, banner } = _pprefPick;
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
    document.body.classList.remove('ppref-picking');
    document.querySelectorAll('#tableBody tr.ppref-cand, #tableBody tr.ppref-self').forEach(r => r.classList.remove('ppref-cand', 'ppref-self'));
    if (banner) banner.remove();
    _pprefPick = null;
  }
  function pprefStartPick(id) {
    if (_pprefPick) pprefEndPick();
    const selfTr = document.getElementById(`row-${id}`);
    if (!selfTr) return;
    // 統合元の行は統合先の中身なので選べない
    document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(r => {
      if (r.dataset.type || r.dataset.virtual) return;
      if (r === selfTr) r.classList.add('ppref-self');
      else if (!r.dataset.mergedInto) r.classList.add('ppref-cand');
    });
    document.body.classList.add('ppref-picking');
    const banner = document.createElement('div');
    banner.id = 'pprefBanner';
    banner.innerHTML = '<span>🎯 「' + String(_pprefLabel(id)).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])) + '」の％の基準にする明細行を、表の中でクリックしてください</span><button type="button" class="ppref-cancel">やめる（Esc）</button>';
    (document.getElementById('tab-quote-make') || document.body).appendChild(banner);
    banner.querySelector('.ppref-cancel').onclick = () => pprefEndPick();
    const onClick = e => {
      if (e.target.closest && e.target.closest('#pprefBanner')) return;
      const tr = e.target.closest && e.target.closest('#tableBody tr[id^="row-"]');
      if (!tr || tr.dataset.type || tr.dataset.virtual) return;   // 表の外・見出し行などは通常の操作のまま
      e.preventDefault(); e.stopPropagation();
      if (tr === selfTr) { if (typeof quoteShowToast === 'function') quoteShowToast('⚠️ 自分自身は基準にできません。ほかの行を選んでください', 'warn', 2500); return; }
      if (tr.dataset.mergedInto) { if (typeof quoteShowToast === 'function') quoteShowToast('⚠️ 統合元の行は選べません（統合先の行を選んでください）', 'warn', 3000); return; }
      const rid = tr.id.replace('row-', '');
      const uid = document.getElementById(`uid-${rid}`)?.value;
      if (!uid) return;
      if (document.getElementById(`ppref-${rid}`)?.value === document.getElementById(`uid-${id}`)?.value) {
        if (typeof quoteShowToast === 'function') quoteShowToast('⚠️ その行はこの行を基準にしているため選べません（循環になります）', 'warn', 3500);
        return;
      }
      const hid = document.getElementById(`ppref-${id}`);
      if (hid) hid.value = uid;
      pprefEndPick();
      _populatePprefSelect(id);
      _onPprefChange(id);
      if (typeof quoteShowToast === 'function') quoteShowToast('🎯 基準を「' + _pprefLabel(rid) + '」にしました', 'success', 3000);
      if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); pprefEndPick(); } };
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    _pprefPick = { onClick, onKey, banner };
  }
  window.pprefStartPick = pprefStartPick;
  window.pprefEndPick = pprefEndPick;

  function _populatePprefSelect(id) {
    const sel = document.getElementById(`pprefsel-${id}`);
    const hid = document.getElementById(`ppref-${id}`);
    if (!sel) return;
    const savedUid = hid?.value || '';
    sel.innerHTML = '<option value="">—（なし）</option>';
    document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(tr => {
      if (tr.dataset.virtual) return;
      const rowId = tr.id.replace('row-', '');
      if (rowId === String(id)) return;
      const uid = tr.querySelector('[data-field="uid"]')?.value;
      if (!uid) return;
      const opt = document.createElement('option');
      opt.value = uid;
      opt.textContent = _pprefLabel(rowId);
      sel.appendChild(opt);
    });
    sel.value = savedUid;
    const ppbaseEl = document.getElementById(`ppbase-${id}`);
    if (ppbaseEl) ppbaseEl.readOnly = !!sel.value;
    _syncPprefWhere(id);
    schedulePctRefBadges();
  }
  window._populatePprefSelect = _populatePprefSelect;

  function _onPprefChange(id) {
    const pprefUid = document.getElementById(`ppref-${id}`)?.value;
    const ppbaseEl = document.getElementById(`ppbase-${id}`);
    if (ppbaseEl) ppbaseEl.readOnly = !!pprefUid;
    _syncPprefWhere(id);
    _calcPct(id);
    schedulePctRefBadges();
  }

  function _recalcPctDependents(changedId) {
    if (_pctRecalcInFlight.has(changedId)) return;
    _pctRecalcInFlight.add(changedId);
    try {
      const changedUid = document.getElementById(`uid-${changedId}`)?.value;
      if (!changedUid) return;
      document.querySelectorAll('#tableBody tr[id^="row-"]').forEach(tr => {
        if (tr.dataset.virtual) return;
        const rowId = parseInt(tr.id.replace('row-', ''));
        if (isNaN(rowId) || rowId === changedId) return;
        const pprefUid = document.getElementById(`ppref-${rowId}`)?.value;
        if (pprefUid === changedUid) _calcPct(rowId);
      });
    } finally {
      _pctRecalcInFlight.delete(changedId);
    }
  }

  function val(id) {
    let v = document.getElementById(id)?.value;
    if (v == null || v === '') return 0;
    // 全角数字・小数点・マイナスを半角化（IME 確定ミスやコピペでの 0 欠落を防ぐ）
    v = String(v).replace(/[０-９．－]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    return parseFloat(v) || 0;
  }

  // updateTotals() はテーブル全体を6回ほどフルスキャンする重い処理（進捗バッジ・有効期限
  // 判定・合計・小計行・サブコン別集計）。calc()/onPay() から数量・単価・乗せ幅の入力の
  // たびに同期で呼ぶと、行数が多い案件でキー入力ごとに毎回フルスキャンが走り体感が重くなる。
  // 行自体の小計セル（st-id）は calc() 内で即時反映済みなので、全体合計側は少し遅れても
  // 実用上問題ない。短時間にまとまった入力を1回にまとめて実行する。
  let _totalsDebounceTimer = null;
  function scheduleUpdateTotals() {
    if (_quoteBulkUpdate) return;   // 一括更新中はまとめて後で 1 回だけ実行する（呼び出し元が updateTotals() を直接呼ぶ）
    clearTimeout(_totalsDebounceTimer);
    _totalsDebounceTimer = setTimeout(updateTotals, 180);
  }

  function updateTotals() {
    if (_quoteBulkUpdate) return;   // 一括更新中はまとめて後で 1 回だけ実行する
    updatePendingCounter();
    updateDoneCounter();      // 入力完了の進捗バッジを更新
    recomputeRowValidity();   // 適用期間外の行を判定（客先非表示・合計除外）
    const rows = document.querySelectorAll('#tableBody tr');
    if (!rows.length) {
      ['tot-cost','tot-billing','tot-subtotal','tot-profit'].forEach(id =>
        document.getElementById(id).textContent = '—');
      document.getElementById('tot-profit').className = 'profit-cell profit-zero';
      const lbl0 = document.getElementById('tot-row-label');
      if (lbl0) lbl0.textContent = '合　計';
      const fxn0 = document.getElementById('tot-fx-note');
      if (fxn0) fxn0.textContent = '';
      window.renderQuoteFxBar?.();
      return;
    }
    let totCost = 0, totBill = 0, totMk = 0, totSub = 0;
    let totCostJPY = 0, totBillJPY = 0, totSubJPY = 0;
    let psBillJPY = 0, psCostJPY = 0;   // PROFIT SHARE（代理店収益）社内計上分（JPY）
    let hasFx = false;
    let rangeAny = false, rangeExtraBill = 0, rangeExtraJPY = 0;   // 幅（売単価〜上限）のある行の上限分（合計の「下限〜上限」表示用）
    // 通貨別集計: { bc: { sub, taxedSub, exemptSub } }
    const ccyData = {};
    rows.forEach(tr => {
      if (tr.dataset.type === 'subtotal') return; // 小計行をスキップ
      if (tr.dataset.excluded === '1') return;    // 除外グループはスキップ
      if (tr.dataset.hideQuote === '1') return;   // 見積書非表示の行は合計から除外
      if (tr.dataset.outRange === '1') return;    // 適用期間外のサーチャージは合計から除外
      if (tr.dataset.actual === '1') return;      // 実費（金額未確定）の行は合計から除外
      if (tr.dataset.cond === '1') return;        // 都度請求（発生時のみ）の行は合計に加算しない
      if (tr.dataset.refInfo === '1') return;     // 参考情報の行は合計に加算しない
      if (tr.dataset.profitShare === '1') {       // PROFIT SHARE：客先合計から除外し社内利益へ計上
        const pid = tr.id.replace('row-', '');
        const ppc = document.getElementById(`pc-${pid}`)?.value || 'JPY';
        const pbc = document.getElementById(`bc-${pid}`)?.value || 'JPY';
        psBillJPY += SharedCalc.jpyRound(toJPY(applyRowMin(val(`bq-${pid}`) * val(`bp-${pid}`), pid, 'sell'), pbc));
        psCostJPY += SharedCalc.jpyRound(toJPY(applyRowMin(val(`pq-${pid}`) * val(`pp-${pid}`), pid, 'cost'), ppc));
        return;
      }
      const id  = tr.id.replace('row-', '');
      const pc  = document.getElementById(`pc-${id}`)?.value || 'JPY';
      const bc  = document.getElementById(`bc-${id}`)?.value || 'JPY';
      const pq  = val(`pq-${id}`);
      const pp  = val(`pp-${id}`);
      const bq  = val(`bq-${id}`);
      const bp  = val(`bp-${id}`);
      const taxed = document.getElementById(`tx-${id}`)?.checked || false;
      const cost = applyRowMin(pq * pp, id, 'cost');
      const sub  = applyRowMin(bq * bp, id, 'sell');
      totCost += cost;
      totBill += sub;
      totSub  += sub;
      totMk   += val(`mk-${id}`);
      { const rgT = rowRangeAmt(bq, bp, val(`bphi-${id}`), document.getElementById(`bpmin-${id}`)?.value);
        if (rgT) { rangeAny = true; rangeExtraBill += rgT.hi - sub; rangeExtraJPY += SharedCalc.jpyRound(toJPY(rgT.hi, bc)) - SharedCalc.jpyRound(toJPY(sub, bc)); } }
      // JPY換算（行ごとに SharedCalc.jpyRound で丸めてから合計・4経路統一）
      totCostJPY += SharedCalc.jpyRound(toJPY(cost, pc));
      totBillJPY += SharedCalc.jpyRound(toJPY(sub, bc));
      totSubJPY  += SharedCalc.jpyRound(toJPY(sub, bc));
      if (pc !== 'JPY' || bc !== 'JPY') hasFx = true;
      // 通貨別集計
      if (!ccyData[bc]) ccyData[bc] = { sub: 0, taxedSub: 0, exemptSub: 0 };
      ccyData[bc].sub += sub;
      if (taxed) ccyData[bc].taxedSub += sub;
      else       ccyData[bc].exemptSub += sub;
    });
    const totPr    = totBill - totCost;
    const totPrJPY = totBillJPY - totCostJPY;
    const labelEl  = document.getElementById('tot-row-label');
    const pEl      = document.getElementById('tot-profit');
    const fxNote   = document.getElementById('tot-fx-note');
    if (fxNote) fxNote.textContent = [hasFx ? '※ 外貨の金額は、換算レートで円にして合算しています' : '', rangeAny ? '※ 幅（〜）のある項目を含むため、売上・利益は下限〜上限で表示しています' : ''].filter(Boolean).join('　');
    // 幅のある項目を含むときは、売上・利益を「下限〜上限」で表示する（下限＝売単価で計算した合計）
    const rgTxt = (lo, hi, pre) => (rangeAny && Math.round(hi) !== Math.round(lo)) ? pre + fmt(Math.round(lo)) + '〜' + pre + fmt(Math.round(hi)) : pre + fmt(Math.round(lo));
    if (hasFx) {
      // 外貨混在時：単純加算は無意味なので JPY 換算合計を「合計」行に表示
      if (labelEl) labelEl.innerHTML = '合計<small class="tot-jpy-note">（JPY換算）</small>';
      document.getElementById('tot-cost').textContent     = '¥' + fmt(Math.round(totCostJPY));
      document.getElementById('tot-subtotal').textContent = rgTxt(totSubJPY, totSubJPY + rangeExtraJPY, '¥');
      const mkPctJpy = (window.SharedCalc ? SharedCalc.grossMarginPct(totBillJPY, totCostJPY) : 0);
      const mkPctJpyHi = (rangeAny && window.SharedCalc) ? SharedCalc.grossMarginPct(totBillJPY + rangeExtraJPY, totCostJPY) : mkPctJpy;
      pEl.innerHTML = rgTxt(totPrJPY, totPrJPY + rangeExtraJPY, '¥') + `<small class="tot-margin">粗利 ${rangeAny && mkPctJpyHi.toFixed(1) !== mkPctJpy.toFixed(1) ? mkPctJpy.toFixed(1) + '〜' + mkPctJpyHi.toFixed(1) : mkPctJpy.toFixed(1)}%</small>`;
      pEl.className = `profit-cell ${pClass(totPrJPY)}`;
    } else {
      if (labelEl) labelEl.textContent = '合　計';
      document.getElementById('tot-cost').textContent     = fmt(Math.round(totCost));
      document.getElementById('tot-billing').textContent  = fmt(Math.round(totBill));
      document.getElementById('tot-subtotal').textContent = rgTxt(totSub, totSub + rangeExtraBill, '');
      const mkPct = (window.SharedCalc ? SharedCalc.grossMarginPct(totBill, totCost) : 0);
      const mkPctHi = (rangeAny && window.SharedCalc) ? SharedCalc.grossMarginPct(totBill + rangeExtraBill, totCost) : mkPct;
      pEl.innerHTML = rgTxt(totPr, totPr + rangeExtraBill, '') + `<small class="tot-margin">粗利 ${rangeAny && mkPctHi.toFixed(1) !== mkPct.toFixed(1) ? mkPct.toFixed(1) + '〜' + mkPctHi.toFixed(1) : mkPct.toFixed(1)}%</small>`;
      pEl.className = `profit-cell ${pClass(totPr)}`;
    }
    // 社内利益（PROFIT SHARE 込み）行：PS 行があるときだけ表示
    const psRow = document.getElementById('totPsRow');
    if (psRow) {
      if (psBillJPY || psCostJPY) {
        psRow.hidden = false;
        const psProfit = psBillJPY - psCostJPY;
        const internalProfit = totPrJPY + psProfit;     // 客先利益(JPY) ＋ 代理店収益の利益
        const internalBill   = totBillJPY + psBillJPY;
        const mk = (window.SharedCalc ? SharedCalc.grossMarginPct(internalBill, totCostJPY + psCostJPY) : 0);
        const revEl = document.getElementById('tot-ps-rev');
        const prEl  = document.getElementById('tot-ps-profit');
        if (revEl) { const n = Math.round(psBillJPY - psCostJPY); revEl.textContent = (n < 0 ? '−' : n > 0 ? '＋' : '') + '¥' + fmt(Math.abs(n)); }   // 代理店へ返す＝マイナス／代理店から受け取る＝プラス
        const lblEl = document.getElementById('tot-ps-label');
        if (lblEl) lblEl.textContent = psCostJPY && psBillJPY ? 'PS（代理店との精算）' : psCostJPY ? 'PS（代理店へ返す）' : 'PS（代理店から受け取る）';
        if (prEl) {
          prEl.innerHTML = '¥' + fmt(Math.round(internalProfit)) + `<small class="tot-margin">粗利 ${mk.toFixed(1)}%</small>`;
          prEl.className = `profit-cell pr-cell ${pClass(internalProfit)}`;
        }
      } else {
        psRow.hidden = true;
      }
    }
    updateSubtotalRows();
    _updateGroupSums();
    window.updateQuoteSummary?.();
    window.renderFclLcl?.();   // FCL/LCL 比較パネル（表示中のときだけ再描画）
    window.renderQuoteFxBar?.();
  }

  // ========== 小計行 ==========
  let subtotalCount = 0;
  let remarkCount   = 0;

  // 小計行ドラッグ初期化（通常行の initDrag と同じロジック）
  function initSubtotalDrag(tr) {
    initTableDragDelegation();
    // 掴む／落とすは #tableBody の委譲（.subtotal-drag-cell / .remark-drag-cell）で処理する。
    tr.setAttribute('draggable', 'false');
    const upBtn   = tr.querySelector('.subtotal-move-up');
    const downBtn = tr.querySelector('.subtotal-move-down');
    if (upBtn)   upBtn.addEventListener('click',  () => moveRow(tr, -1));
    if (downBtn) downBtn.addEventListener('click', () => moveRow(tr, +1));
  }

  /**
   * 小計行を挿入する。
   * afterId が指定された場合はその行の直後に、省略時は末尾に追加。
   */
  function insertSubtotalRow(afterId) {
    subtotalCount++;
    const id = `subtotal-${subtotalCount}`;
    const tr = document.createElement('tr');
    tr.id = `row-${id}`;
    tr.dataset.type = 'subtotal';
    tr.className = 'subtotal-row';
    // 19 列構成（tfoot の合計行と同じ列レイアウト）。
    // 行アクションは左端へ統一（regular row のアクションセル位置に合わせる）。
    tr.innerHTML = `
      <td class="check-cell">
        <input type="checkbox" class="row-select-chk" tabindex="-1" title="この行を選択（パターン保存・削除用）" style="width:13px;height:13px;cursor:pointer;margin:0;vertical-align:middle;" />
      </td>
      <td class="subtotal-drag-cell">
        <span class="drag-handle" title="ドラッグして並び替え">⠿</span>
      </td>
      <td colspan="6" class="subtotal-label-cell">
        <span class="subtotal-marker">━━ 小計</span>
        <input type="text" class="subtotal-label" placeholder="グループ名（任意）" oninput="updateSubtotalRows()" />
        <span class="subtotal-group-billing" style="display:none;">—</span>
      </td>
      <td class="subtotal-group-subtotal subtotal-cell">—</td>
      <td class="subtotal-group-profit profit-cell profit-zero"><span class="stp-amt">—</span></td>
    `;
    const tbody = document.getElementById('tableBody');
    if (afterId) {
      const afterRow = document.getElementById(`row-${afterId}`);
      if (afterRow?.nextSibling) tbody.insertBefore(tr, afterRow.nextSibling);
      else if (afterRow)         tbody.appendChild(tr);
      else                       tbody.appendChild(tr);
    } else {
      tbody.appendChild(tr);
    }
    initSubtotalDrag(tr);
    updateSubtotalRows();
  }

  function removeSubtotalRow(id) {
    document.getElementById(`row-${id}`)?.remove();
    updateSubtotalRows();
    updateTotals();
  }

  // ========== リマーク行 ==========
  function insertRemarkRow(afterId, opts) {
    remarkCount++;
    const id = `remark-${remarkCount}`;
    const tr = document.createElement('tr');
    tr.id = `row-${id}`;
    tr.dataset.type = 'remark';
    tr.className = 'remark-row';
    tr.innerHTML = `
      <td class="check-cell">
        <input type="checkbox" class="row-select-chk" tabindex="-1" title="この行を選択（パターン保存・削除用）" style="width:13px;height:13px;cursor:pointer;margin:0;vertical-align:middle;" />
      </td>
      <td class="remark-drag-cell">
        <span class="drag-handle" title="ドラッグして並び替え">⠿</span>
      </td>
      <td colspan="8" class="remark-row-cell">
        <span class="remark-row-marker">💬 リマーク</span>
        <input type="text" class="remark-row-input" placeholder="テーブル内コメント・注記を入力" />
        <button type="button" class="remark-scope-btn" onclick="toggleRemarkInternal(this)"
                title="クリックで「社内メモ（見積書には出力しない）」に切替">📄 見積書に表示</button>
      </td>
    `;
    if (opts?.internal) applyRemarkInternalState(tr, true);
    // 親明細行の紐づけ：afterId が詳細行なら直接の親、リマーク行なら同じ親を引き継ぐ
    if (afterId) {
      const afterRow = document.getElementById(`row-${afterId}`);
      if (afterRow) {
        if (!afterRow.dataset.type) {
          tr.dataset.parentId = String(afterId);
        } else if (afterRow.dataset.type === 'remark' && afterRow.dataset.parentId) {
          tr.dataset.parentId = afterRow.dataset.parentId;
        }
      }
    }
    const tbody = document.getElementById('tableBody');
    if (afterId) {
      const afterRow = document.getElementById(`row-${afterId}`);
      if (afterRow?.nextSibling) tbody.insertBefore(tr, afterRow.nextSibling);
      else if (afterRow)         tbody.appendChild(tr);
      else                       tbody.appendChild(tr);
    } else {
      tbody.appendChild(tr);
    }
    initSubtotalDrag(tr);
    const inp = tr.querySelector('.remark-row-input');
    if (opts?.text) inp.value = opts.text;
    // テキスト付き挿入（ツールバー入力欄から）はフォーカスしない（入力欄に戻るため）
    if (!opts?.noFocus && !opts?.text) inp?.focus();
  }

  function removeRemarkRow(id) {
    document.getElementById(`row-${id}`)?.remove();
  }

  // 明細行 id の直後に続く「子リマーク行」を順に返す。
  // data-parent-id が id に一致するリマーク行のみ対象（連続している間だけ）。
  // ========== 統合中の行は「ブロック」で動く（統合を解除するまで・2026-11） ==========
  // 統合先（親）と統合元（子）とそれぞれのリマーク行を 1 つの塊として扱う。
  // どの行を動かしても（ドラッグ・▲▼・右パネルのドラッグ）塊ごと動く。
  function _mergeKeyOf(row) {
    if (!row || row.dataset.type || !row.id) return '';
    if (row.dataset.mergedInto) return row.dataset.mergedInto;
    const id = row.id.replace('row-', '');
    const uid = document.getElementById('uid-' + id)?.value || id;
    return document.querySelector('#tableBody tr[data-merged-into="' + (window.CSS && CSS.escape ? CSS.escape(uid) : uid) + '"]') ? uid : '';
  }
  function _unitNodes(row) {
    if (!row) return [];
    if (row.dataset.type || !row.id) return [row];
    const key = _mergeKeyOf(row);
    const rows = key
      ? Array.from(document.querySelectorAll('#tableBody tr[id^="row-"]')).filter(r => {
          if (r.dataset.type || r.dataset.virtual) return false;
          if (r.dataset.mergedInto === key) return true;
          return (document.getElementById('uid-' + r.id.replace('row-', ''))?.value || r.id.replace('row-', '')) === key && !r.dataset.mergedInto;
        })
      : [row];
    const nodes = [];
    rows.forEach(r => { nodes.push(r); getChildRemarks(r.id.replace('row-', '')).forEach(c => nodes.push(c)); });
    return nodes;
  }
  window._mergeUnitNodes = _unitNodes;

  function getChildRemarks(parentId) {
    const result = [];
    const parentRow = document.getElementById(`row-${parentId}`);
    if (!parentRow) return result;
    let sib = parentRow.nextElementSibling;
    while (sib && sib.dataset.type === 'remark' && sib.dataset.parentId === String(parentId)) {
      result.push(sib);
      sib = sib.nextElementSibling;
    }
    return result;
  }

  // ※ 旧「社内メモ行」（dataset.type='internal' の独立行タイプ）は廃止。
  //   リマーク行の internal 状態（insertRemarkRow + {internal:true}）に一本化。
  //   旧データの復元互換は conditions.js 側で remark 行へ変換する。

  // リマーク行：見積書に表示 ⇔ 社内メモ（見積書・PDF・メールに出力しない）の切替
  function applyRemarkInternalState(tr, internal) {
    if (!tr) return;
    tr.dataset.internal = internal ? '1' : '0';
    tr.classList.toggle('remark-internal', internal);
    const marker = tr.querySelector('.remark-row-marker');
    const btn = tr.querySelector('.remark-scope-btn');
    const inp = tr.querySelector('.remark-row-input');
    if (marker) marker.textContent = internal ? '🔒 社内メモ' : '💬 リマーク';
    if (inp) inp.placeholder = internal ? '社内向けメモ（見積書には出力されません）' : 'テーブル内コメント・注記を入力';
    if (btn) {
      btn.textContent = internal ? '🔒 社内メモ' : '📄 見積書に表示';
      btn.title = internal
        ? 'クリックで「見積書に表示」に切替（現在：見積書・PDF・メールには出力されない社内メモ）'
        : 'クリックで「社内メモ（見積書には出力しない）」に切替';
    }
  }
  window.applyRemarkInternalState = applyRemarkInternalState;
  window.toggleRemarkInternal = function (btn) {
    const tr = btn.closest('tr');
    applyRemarkInternalState(tr, tr.dataset.internal !== '1');
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  };

  // 幅（「下限〜上限」）の金額は、桁が多いと狭い小計セルから溢れる。「〜」の後ろに改行できる位置（<wbr>）を入れ、
  // 上限を次の行へ送れるようにする（textContent は変わらないので、プレビュー・Excel・PDF が読む値はそのまま）
  function _wbrRange(el) {
    if (el && el.textContent.indexOf('〜') >= 0) el.innerHTML = el.innerHTML.replace(/〜/g, '〜<wbr>');
  }

  function updateSubtotalRows() {
    if (_quoteBulkUpdate) return;   // 一括更新中はまとめて後で 1 回だけ実行する
    const tbody = document.getElementById('tableBody');
    const allRows = Array.from(tbody.querySelectorAll('tr'));
    // 通貨は混在し得るため、JPY 換算で集計する（_fxRates 経由）
    // ただし単一通貨グループは原通貨のまま表示する
    let groupBillJPY = 0;     // JPY 換算後の請求合計
    let groupCostJPY = 0;     // JPY 換算後の支払い合計
    let groupBillRaw = 0;     // 原通貨の請求合計（単一通貨グループ用）
    let groupCostRaw = 0;     // 原通貨の支払い合計（単一通貨グループ用）
    let groupBillCurrencies = new Set();  // 請求通貨セット（単一通貨判定用）
    let groupCostCurrencies = new Set();  // 支払い通貨セット
    // 幅（売単価〜上限）のある行の「上限ぶんの上乗せ」。小計は下限（売単価）で計算し、上乗せを足した値を上限として「下限〜上限」で示す
    let groupRange = false, groupBillJPYHi = 0, groupBillRawHi = 0;
    allRows.forEach(tr => {
      if (tr.dataset.type === 'subtotal') {
        const billingEl  = tr.querySelector('.subtotal-group-billing');
        const subtotalEl = tr.querySelector('.subtotal-group-subtotal');
        const profitEl   = tr.querySelector('.subtotal-group-profit');
        const mixedBill = groupBillCurrencies.size > 1;
        const mixedCost = groupCostCurrencies.size > 1;
        const billCur0 = (!mixedBill && groupBillCurrencies.size === 1) ? [...groupBillCurrencies][0] : null;
        const costCur0 = (!mixedCost && groupCostCurrencies.size === 1) ? [...groupCostCurrencies][0] : null;
        // native 表示は「請求・仕入が完全に同一の単一通貨」のときだけ。
        // それ以外（通貨混在 or 請求通貨≠仕入通貨）は通貨混同を避け全て JPY 換算で表示する。
        const pureSame = !!(billCur0 && costCur0 && billCur0 === costCur0);
        const billCur  = pureSame ? billCur0 : null;
        const billAmt  = pureSame ? groupBillRaw : groupBillJPY;
        const costAmt  = pureSame ? groupCostRaw : groupCostJPY;
        const profit   = billAmt - costAmt;
        const prefix   = pureSame ? '' : '≈ ';
        const curSuffix = (billCur && billCur !== 'JPY') ? ' ' + billCur : '';
        // 幅のある行を含むグループは「下限〜上限」で示す（合計行と同じ考え方。下限＝売単価で計算した小計）
        const billHi   = billAmt + (pureSame ? groupBillRawHi : groupBillJPYHi);
        const hasRg    = groupRange && fmt(billHi) !== fmt(billAmt);
        const rgFmt    = (lo, hi) => hasRg ? fmt(lo) + '〜' + fmt(hi) : fmt(lo);
        const profitHi = billHi - costAmt;

        if (billingEl) {
          billingEl.textContent = billAmt ? prefix + rgFmt(billAmt, billHi) + curSuffix : '—';
          _wbrRange(billingEl);
          billingEl.title = pureSame ? '' : '通貨を JPY に換算して合計（FX パネルのレート使用）';
        }
        if (subtotalEl) {
          subtotalEl.textContent = billAmt ? prefix + rgFmt(billAmt, billHi) + curSuffix : '—';
          _wbrRange(subtotalEl);
          subtotalEl.className   = 'subtotal-group-subtotal subtotal-cell' + (billAmt ? ' subtotal-has-value' : '') + (hasRg ? ' subtotal-has-range' : '');
          subtotalEl.title = (pureSame ? '' : '通貨を JPY に換算して合計（FX パネルのレート使用）') + (hasRg ? (pureSame ? '' : '\n') + '幅（〜）のある項目を含むため、下限〜上限で表示しています（下限は売単価で計算した小計）' : '');
        }
        if (profitEl) {
          const amtEl = profitEl.querySelector('.stp-amt') || profitEl;
          amtEl.textContent = (billAmt || costAmt) ? prefix + rgFmt(profit, profitHi) + curSuffix : '—';
          _wbrRange(amtEl);
          // 粗利率（売上ベース）を総合計と同じ書式で併記。プレビューは dataset から読む（幅があるときは「下限〜上限」）
          const mPct = (billAmt && window.SharedCalc) ? SharedCalc.grossMarginPct(billAmt, costAmt) : null;
          const mPctHi = (billAmt && window.SharedCalc && hasRg) ? SharedCalc.grossMarginPct(billHi, costAmt) : mPct;
          const mTxt = (mPct !== null && hasRg && mPctHi.toFixed(1) !== mPct.toFixed(1)) ? mPct.toFixed(1) + '〜' + mPctHi.toFixed(1) : (mPct !== null ? mPct.toFixed(1) : '');
          let mEl = profitEl.querySelector('.tot-margin');
          if (mPct !== null) {
            if (!mEl) { mEl = document.createElement('small'); mEl.className = 'tot-margin'; profitEl.appendChild(mEl); }
            mEl.textContent = `粗利 ${mTxt}%`;
            mEl.classList.toggle('pv-neg', mPct < 0);
            tr.dataset.marginPct = mTxt;
          } else {
            if (mEl) mEl.remove();
            delete tr.dataset.marginPct;
          }
          profitEl.className = `subtotal-group-profit profit-cell ${pClass(profit)}`;
          profitEl.title = pureSame ? '' : '通貨を JPY に換算して合計（FX パネルのレート使用）';
        }
        groupBillJPY = 0; groupCostJPY = 0;
        groupBillRaw = 0; groupCostRaw = 0;
        groupBillCurrencies = new Set(); groupCostCurrencies = new Set();
        groupRange = false; groupBillJPYHi = 0; groupBillRawHi = 0;
      } else {
        // 見積書非表示・適用期間外の行は小計セパレータの集計に含めない（除外グループも総合計・プレビューと同じく含めない）
        if (tr.dataset.excluded === '1' || tr.dataset.hideQuote === '1' || tr.dataset.outRange === '1' || tr.dataset.actual === '1' || tr.dataset.profitShare === '1' || tr.dataset.cond === '1' || tr.dataset.refInfo === '1') return;
        const id = tr.id.replace('row-', '');
        const bq = val(`bq-${id}`);
        const bp = val(`bp-${id}`);
        const pq = val(`pq-${id}`);
        const pp = val(`pp-${id}`);
        const bc = document.getElementById(`bc-${id}`)?.value || 'JPY';
        const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
        const billRaw = applyRowMin(bq * bp, id, 'sell');
        const costRaw = applyRowMin(pq * pp, id, 'cost');
        // JPY 換算は行ごと ceil で積み上げ（小計セパレータの小数表示を排除・合計と整合）
        groupBillJPY += SharedCalc.jpyRound(toJPY(billRaw, bc));
        groupCostJPY += SharedCalc.jpyRound(toJPY(costRaw, pc));
        // 単一通貨グループ表示用。JPY は行ごと ceil で整数化（外貨は native のまま）
        groupBillRaw += (bc === 'JPY' ? Math.ceil(billRaw) : billRaw);
        groupCostRaw += (pc === 'JPY' ? Math.ceil(costRaw) : costRaw);
        if (billRaw && bc) groupBillCurrencies.add(bc);
        if (costRaw && pc) groupCostCurrencies.add(pc);
        // 幅（売単価〜上限）：上限との差を別に積む（下限の積み上げ方は上と同じ丸め）
        const rg = rowRangeAmt(bq, bp, val(`bphi-${id}`), document.getElementById(`bpmin-${id}`)?.value);
        if (rg) {
          groupRange = true;
          groupBillJPYHi += SharedCalc.jpyRound(toJPY(rg.hi, bc)) - SharedCalc.jpyRound(toJPY(billRaw, bc));
          groupBillRawHi += (bc === 'JPY' ? Math.ceil(rg.hi) - Math.ceil(billRaw) : rg.hi - billRaw);
        }
      }
    });
  }

  function delRow(id) {
    // 子リマーク行（data-parent-id が一致するリマーク）を先に削除
    getChildRemarks(id).forEach(r => r.remove());
    document.getElementById(`row-${id}`)?.remove();
    updateTotals();
    // 削除した行が統合先だった場合、統合先を失った行を自動的に統合解除する
    if (typeof refreshMergeBadges === 'function') refreshMergeBadges();
  }

  // ========== ツールバーからの行挿入（末尾／選択行の下） ==========
  // 挿入位置セレクト #rowInsertPos の値で afterId を決定。
  // 'selected' かつチェック行ありなら最後のチェック行の直後、なければ末尾(null)。
  function _toolbarInsertAfterId() {
    const sel = document.getElementById('rowInsertPos');
    if (sel && sel.value === 'selected') {
      const checked = document.querySelectorAll('#tableBody tr .row-select-chk:checked');
      if (checked.length) {
        const lastTr = checked[checked.length - 1].closest('tr');
        if (lastTr) return lastTr.id.replace('row-', '');
      } else {
        quoteShowToast('⚠️ 選択行がありません。末尾に追加します', 'warn', 3000);
      }
    }
    return null; // 末尾
  }
  function toolbarInsertRow() {
    const newId = addRowAfter(_toolbarInsertAfterId());
    updateTotals();
    const nm = document.getElementById(`nm-${newId}`);
    if (nm) nm.focus();
  }
  function toolbarInsertSubtotal() { insertSubtotalRow(_toolbarInsertAfterId()); }
  function toolbarInsertRemark() {
    insertRemarkRow(_toolbarInsertAfterId());
    if (typeof updateTotals === 'function') updateTotals();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  function toolbarInsertInternal() {
    insertRemarkRow(_toolbarInsertAfterId(), { internal: true });
    if (typeof updateTotals === 'function') updateTotals();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }

  // ========== 行直下への備考行・社内メモ挿入（w-note フィールドのテキストを引用） ==========
  function rowInsertRemarkBelow(id) {
    const nt = document.getElementById(`nt-${id}`);
    const text = nt ? nt.value.trim() : '';
    insertRemarkRow(id, text ? { text } : undefined);
    if (nt) { nt.value = ''; checkUnfilled(id); }
    if (typeof updateTotals === 'function') updateTotals();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  function rowInsertInternalBelow(id) {
    const nt = document.getElementById(`nt-${id}`);
    const text = nt ? nt.value.trim() : '';
    insertRemarkRow(id, text ? { internal: true, text } : { internal: true });
    if (nt) { nt.value = ''; checkUnfilled(id); }
    if (typeof updateTotals === 'function') updateTotals();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }

  // 未入力行（row-unfilled）を一括削除
  function deleteEmptyRows() {
    // row-unfilled（名前空）かつ単価・請求単価もゼロの行のみ削除（E-8：価格入力済み行の誤削除防止）
    const empties = [...document.querySelectorAll('#tableBody tr.row-unfilled')].filter(tr => {
      if (tr.dataset.pending === '1') return false; // 要調査マーク行は誤削除しない
      const id = tr.id.replace('row-', '');
      const pp = parseFloat(document.getElementById(`pp-${id}`)?.value) || 0;
      const bp = parseFloat(document.getElementById(`bp-${id}`)?.value) || 0;
      return pp === 0 && bp === 0;
    });
    if (!empties.length) {
      quoteShowToast('🧹 未入力行はありません', 'success', 2500);
      return;
    }
    empties.forEach(tr => tr.remove());
    updateTotals();
    quoteShowToast(`🧹 未入力行を ${empties.length} 件削除しました`, 'success');
  }

  function resetAll() {
    document.getElementById('tableBody').innerHTML = '';
    rowCount = 0;
    updateTotals();
    quoteShowToast('🗑️ 全行をリセットしました（Ctrl+Z で元に戻せます）', 'info', 4000);
  }

  // ========== サブコン別グループ表示 ==========

  // 行のサブコン値を返す（仮想行・非データ行は null）
  function _rowSubcon(tr) {
    if (!tr || tr.dataset.virtual) return null;
    const id = tr.id?.replace('row-', '');
    if (!id || tr.dataset.type) return null;
    return document.getElementById(`sv-${id}`)?.value.trim() ?? '';
  }
  // 行のパターン名（サブコン内の入れ子キー）。無ければ空
  function _rowPattern(tr) {
    if (!tr || tr.dataset.virtual || tr.dataset.type) return '';
    const id = tr.id?.replace('row-', '');
    return (document.getElementById(`pt-${id}`)?.value || '').trim();
  }
  // サブコン内の内側グループキー：パターン優先、無ければ港ペア（航路）
  function _rowInnerKey(tr) {
    return _rowPattern(tr) || (tr.dataset.portPair || '').trim();
  }

  // サブコン（svKey）／サブコン×パターン（svKey+ptKey）に属する実データ行を返す
  function _groupMemberRows(svKey, ptKey) {
    return Array.from(document.querySelectorAll('#tableBody tr:not([data-virtual])'))
      .filter(tr => !tr.dataset.type && tr.id && tr.id.startsWith('row-'))
      .filter(tr => {
        const k = subconNormKey(_rowSubcon(tr) ?? '') || _UNSET_KEY;
        if (k !== svKey) return false;
        return ptKey ? ((_rowInnerKey(tr) || _PT_UNSET) === ptKey) : true;
      });
  }
  // サブコン／パターン見出しのチェック：配下の全明細行の選択チェック（.row-select-chk）を一括で ON/OFF
  function selectGroupRows(svKey, ptKey, on) {
    _groupMemberRows(svKey, ptKey).forEach(tr => {
      const c = tr.querySelector('.row-select-chk');
      if (c) c.checked = on;
    });
    if (typeof window.refreshRowSelectionMode === 'function') window.refreshRowSelectionMode();   // 内部で見出しチェックも同期
    else _syncGroupSelectChecks();
  }
  // 見出しチェックの状態を配下の行チェックから算出（全選択=ON／一部=中間／なし=OFF）
  function _syncGroupSelectChecks() {
    // 軽量化（2026-12）：行を 1 回だけ数えて、見出しごとに使い回す（見出しの数 × 行数の探し直しをやめた）
    const memo = {};
    document.querySelectorAll('#tableBody tr:not([data-virtual])').forEach(tr => {
      if (tr.dataset.type || !tr.id || !tr.id.startsWith('row-')) return;
      const c = tr.querySelector('.row-select-chk'); if (!c) return;
      const sk = subconNormKey(_rowSubcon(tr) ?? '') || _UNSET_KEY;
      (memo[sk + '\u0001'] = memo[sk + '\u0001'] || []).push(c);
      const pk = sk + '\u0001' + (_rowInnerKey(tr) || _PT_UNSET);
      (memo[pk] = memo[pk] || []).push(c);
    });
    document.querySelectorAll('#tableBody tr.subcon-group-header, #tableBody tr.subcon-subgroup-header.is-pattern').forEach(h => {
      const chk = h.querySelector('.subcon-group-chk');
      if (!chk) return;
      const svKey = h.dataset.svKey || _UNSET_KEY;
      const ptKey = h.classList.contains('subcon-subgroup-header') ? (h.dataset.ptKey || '') : '';
      const boxes = (memo[svKey + '\u0001' + ptKey] || []);
      const n = boxes.filter(c => c.checked).length;
      chk.checked = boxes.length > 0 && n === boxes.length;
      chk.indeterminate = n > 0 && n < boxes.length;
    });
  }
  window.syncGroupSelectChecks = _syncGroupSelectChecks;

  // パターン名を変更し、配下の全行の「パターン」欄へ一括反映する（親ツリー → 子項目）。
  // 折りたたみ／除外／申し送りメモの状態は新しいパターン名のキーへ引き継ぐ。
  // 変更後の名前が既存の別パターンと一致する場合は、そのグループへ合流する。
  function renamePatternGroup(svKey, ptKey) {
    const members = _groupMemberRows(svKey, ptKey);
    if (!members.length) return;
    const isUnset = ptKey === _PT_UNSET;
    const next = prompt(isUnset
      ? 'パターン名を付けます（パターン未設定の ' + members.length + ' 行すべてに反映されます）'
      : 'パターン名を変更します（配下の ' + members.length + ' 行すべてに反映されます）', isUnset ? '' : ptKey);
    if (next === null) return;
    const trimmed = next.trim();
    if (!trimmed) {
      alert('パターン名を空にはできません。行ごとに解除する場合は各行のパターン欄を個別に消してください。');
      return;
    }
    if (trimmed === ptKey) return;

    const willMerge = _groupMemberRows(svKey, trimmed).length > 0;

    members.forEach(tr => {
      const id = tr.id.replace('row-', '');
      const el = document.getElementById('pt-' + id);
      if (el) el.value = trimmed;
    });

    // 折りたたみ／除外／申し送りメモの状態を新しいキーへ引き継ぐ
    const oldComp = svKey + '\x00' + ptKey, newComp = svKey + '\x00' + trimmed;
    if (_collapsedPatterns.has(oldComp)) { _collapsedPatterns.delete(oldComp); _collapsedPatterns.add(newComp); }
    if (_excludedPatterns.has(oldComp))  { _excludedPatterns.delete(oldComp);  _excludedPatterns.add(newComp); }
    if (typeof window.ptRouteRename === 'function') window.ptRouteRename(ptKey, trimmed, svKey);   // 航路のつなぎも新しい名前へ写す
    const oldNote = (typeof window.getSubconGroupNote === 'function') ? window.getSubconGroupNote(svKey, ptKey) : null;
    if (oldNote && typeof window.setSubconGroupNote === 'function') {
      window.setSubconGroupNote(svKey, trimmed, oldNote.text);
      window.setSubconGroupNote(svKey, ptKey, '');
    }

    renderSubconGroups();
    if (typeof calcLiveUpdate === 'function') calcLiveUpdate();
    if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
    if (typeof quoteShowToast === 'function') {
      const mergeNote = willMerge ? '（既存の同名パターンに合流しました）' : '';
      quoteShowToast('🔖 パターン名を「' + trimmed + '」に一括変更しました（' + members.length + ' 行）' + mergeNote, 'success', 3500);
    }
  }
  window.renamePatternGroup = renamePatternGroup;

  // パターン名の末尾「（N）」を見つけて次の番号にする。既存の別パターンと衝突する場合は
  // さらに番号を進める（例：既に「（2）」があれば「（3）」を使う）。
  function _nextPatternCopyName(svKey, base) {
    const m = base.match(/^(.*)（(\d+)）$/);
    const root = m ? m[1] : base;
    let n = m ? parseInt(m[2], 10) + 1 : 2;
    let candidate = `${root}（${n}）`;
    while (_groupMemberRows(svKey, candidate).length > 0) {
      n++;
      candidate = `${root}（${n}）`;
    }
    return candidate;
  }

  // パターン（サブコン内の1レーン）配下の明細行を丸ごと複製する。
  // 複製先のパターン名には「（2）」等の連番を付け、新パターンとして独立させる。
  // duplicateRow を1行ずつ呼ぶと元の行と複製行が交互に並んでしまい、パターンのグループ化
  // （同じキーの連続行を1ブロックとみなす仕組み）が崩れるため、複製後に複製ブロックを
  // まとめて元パターンの末尾へ移動してから、まとめてパターン名を付け替える。
  function duplicatePatternGroup(svKey, ptKey) {
    const srcIds = _groupMemberRows(svKey, ptKey).map(tr => tr.id.replace('row-', ''));
    if (!srcIds.length) return;
    const newName = _nextPatternCopyName(svKey, ptKey);

    const lastSrcId = srcIds[srcIds.length - 1];
    const lastSrcChildren = getChildRemarks(lastSrcId);
    let tailAnchor = lastSrcChildren.length
      ? lastSrcChildren[lastSrcChildren.length - 1]
      : document.getElementById(`row-${lastSrcId}`);

    const newIds = [];
    srcIds.forEach(srcId => {
      const newId = duplicateRow(srcId);
      newIds.push(newId);
      const newRow = document.getElementById(`row-${newId}`);
      if (!newRow || !tailAnchor) return;
      const block = [newRow, ...getChildRemarks(newId)];
      block.forEach(node => {
        tailAnchor.parentNode.insertBefore(node, tailAnchor.nextSibling);
        tailAnchor = node;
      });
    });

    newIds.forEach(id => {
      const el = document.getElementById('pt-' + id);
      if (el) el.value = newName;
    });

    renderSubconGroups();
    if (typeof calcLiveUpdate === 'function') calcLiveUpdate();
    if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
    if (typeof quoteShowToast === 'function') {
      quoteShowToast('📋 「' + ptKey + '」を「' + newName + '」として複製しました（' + newIds.length + ' 行）', 'success', 3500);
    }
    // 複製先のパターン見出しまでスクロール＋一時ハイライト
    const newHdr = document.querySelector(
      '#tableBody tr.subcon-subgroup-header[data-sv-key="' + (svKey === _UNSET_KEY ? _UNSET_KEY : CSS.escape(svKey)) + '"][data-pt-key="' + CSS.escape(newName) + '"]'
    );
    if (newHdr) {
      newHdr.scrollIntoView({ block: 'center', behavior: 'smooth' });
      newHdr.classList.add('grp-flash');
      setTimeout(() => newHdr.classList.remove('grp-flash'), 1200);
    }
  }
  window.duplicatePatternGroup = duplicatePatternGroup;

  // ===== サブコン別明細をまるごと複製（見出しの「📋 複製」） =====
  // サブコン別グループは明細行のサブコン欄で決まるため、同じ名前のまま複製すると同じグループに合流してしまう。
  // そこで複製先のサブコン名を聞き、複製した明細のサブコン欄をその名前にして、元のグループの直後に置く。
  // パターン名・子リマーク行・サブコン別／パターン別の注記はそのまま引き継ぐ（客先表示名は元の会社の名前なので引き継がない）。
  // 入力完了の記録は引き継がない（duplicateRow と同じ＝この行はまだ確認していない）。
  function _dupSubconName(svKey, label) {
    const base = label || 'サブコン';
    const used = new Set(_realRows().map(tr => subconNormKey(_rowSubcon(tr) ?? '')).filter(Boolean));
    let n = 2, cand = `${base}（コピー）`;
    while (used.has(subconNormKey(cand))) cand = `${base}（コピー${n++}）`;
    return cand;
  }
  function duplicateSubconGroup(svKey, newName) {
    const name = String(newName || '').trim();
    if (!name) { if (typeof quoteShowToast === 'function') quoteShowToast('複製先のサブコン名を入力してください', 'warn'); return null; }
    const newKey = subconNormKey(name);
    if (newKey === svKey) { if (typeof quoteShowToast === 'function') quoteShowToast('元と同じサブコン名には複製できません（同じ枠に合流してしまいます）。別の名前を入れてください', 'warn', 4000); return null; }
    const srcIds = _groupMemberRows(svKey, '').map(tr => tr.id.replace('row-', ''));
    if (!srcIds.length) return null;
    const merge = _realRows().some(tr => subconNormKey(_rowSubcon(tr) ?? '') === newKey);
    const savedScrollY = window.scrollY;

    // 元のグループの最後（子リマーク行を含む）の後ろへ、複製した行を順に並べる
    const lastSrcId = srcIds[srcIds.length - 1];
    const lastKids = getChildRemarks(lastSrcId);
    let tail = lastKids.length ? lastKids[lastKids.length - 1] : document.getElementById(`row-${lastSrcId}`);
    const newIds = [];
    srcIds.forEach(srcId => {
      const newId = duplicateRow(srcId);
      newIds.push(newId);
      const nr = document.getElementById(`row-${newId}`);
      if (!nr || !tail) return;
      [nr, ...getChildRemarks(newId)].forEach(node => { tail.parentNode.insertBefore(node, tail.nextSibling); tail = node; });
      const svEl = document.getElementById(`sv-${newId}`);
      if (svEl) svEl.value = name;
    });

    // サブコン別・パターン別の注記を引き継ぐ（複製先にまだ無いときだけ）
    if (svKey !== _UNSET_KEY) Object.keys(_subconRemark).forEach(k => {
      const m = k === svKey ? '' : (k.startsWith(svKey + '||') ? k.slice(svKey.length) : null);
      if (m === null) return;
      const dst = newKey + m;
      if (!_subconRemark[dst]) _subconRemark[dst] = Object.assign({}, _subconRemark[k]);
    });
    // パターンの航路のつなぎ（サブコン × パターンごと）も写す
    if (typeof window.ptRouteCopySv === 'function') window.ptRouteCopySv(svKey, newKey);

    renderSubconGroups();
    window.scrollTo({ top: savedScrollY, behavior: 'instant' });
    if (typeof calcLiveUpdate === 'function') calcLiveUpdate();
    if (typeof updateTotals === 'function') updateTotals();
    if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
    if (typeof quoteShowToast === 'function') {
      quoteShowToast('📋 「' + (svKey === _UNSET_KEY ? '（サブコン未設定）' : (_rowSubcon(document.getElementById('row-' + srcIds[0])) || svKey)) + '」の明細 ' + newIds.length + ' 行を「' + name + '」として複製しました' +
        (merge ? '（同じ名前の既存の枠に合流しました）' : ''), 'success', 4000);
    }
    const newHdr = Array.from(document.querySelectorAll('#tableBody tr.subcon-group-header')).find(h => h.dataset.svKey === newKey);
    if (newHdr) {
      newHdr.scrollIntoView({ block: 'center', behavior: 'smooth' });
      newHdr.classList.add('grp-flash');
      setTimeout(() => newHdr.classList.remove('grp-flash'), 1200);
    }
    return newIds;
  }
  // 「📋 複製」：複製先のサブコン名を小さな吹き出しで聞く（初期値は「○○（コピー）」・全選択なので、そのまま打てば置き換わる）
  function openDupSubconGroup(svKey, label, anchor) {
    document.getElementById('sfPop')?.remove();
    const cnt = _groupMemberRows(svKey, '').length;
    const pop = document.createElement('div');
    pop.id = 'sfPop'; pop.className = 'sf-pop sf-pop-dup'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'サブコン別明細を複製');
    pop.innerHTML =
      '<div class="sf-pop-t">「' + _escHdr(label || '（サブコン未設定）') + '」の明細を複製</div>' +
      '<div class="sf-pop-d">明細 ' + cnt + ' 行をまるごとコピーして、新しいサブコンの枠をつくります。複製先のサブコン名を入れてください（あとから見出しや各行で変えられます）。</div>' +
      '<div class="sf-pop-row"><input type="text" class="sf-pop-in" list="svSuggestions" autocomplete="off" maxlength="40" placeholder="複製先のサブコン名（例：別の船会社）">' +
      '<button type="button" class="sf-pop-ok">複製する</button></div>';
    document.body.appendChild(pop);
    const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 24, top: 100, bottom: 120 };
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + 'px';
    { const h = pop.offsetHeight, vh = window.innerHeight;
      let top = r.bottom + 6;
      if (top + h > vh - 8) top = (r.top - h - 6 >= 8) ? r.top - h - 6 : Math.max(8, vh - h - 8);
      pop.style.top = Math.max(8, Math.min(top, vh - h - 8)) + 'px'; }   // ボタンが画面外でも、吹き出しは画面内に出す
    const inp = pop.querySelector('.sf-pop-in');
    inp.value = _dupSubconName(svKey, label);
    const close = () => { pop.remove(); document.removeEventListener('pointerdown', onOut, true); document.removeEventListener('keydown', onKey, true); };
    const ok = () => {
      const v = inp.value.trim();
      if (!v) { inp.focus(); return; }
      if (subconNormKey(v) === svKey) { duplicateSubconGroup(svKey, v); inp.focus(); inp.select(); return; }
      close(); duplicateSubconGroup(svKey, v);
    };
    const onOut = e => { if (!pop.contains(e.target) && e.target !== anchor) close(); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    pop.querySelector('.sf-pop-ok').addEventListener('click', ok);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ok(); } });
    setTimeout(() => { document.addEventListener('pointerdown', onOut, true); document.addEventListener('keydown', onKey, true); }, 0);
    inp.focus(); inp.select();
  }
  window.duplicateSubconGroup = duplicateSubconGroup;
  window.openDupSubconGroup = openDupSubconGroup;


  // ===== パターン入力：幹線輸送の航路チップ（POL→via→POD、サブコン=キャリア除く）をサジェスト =====
  function _patternRouteOptions() {
    try {
      const rts = JSON.parse(document.getElementById('z2-routes-data')?.value || '[]');
      const seen = new Set(), out = [];
      (Array.isArray(rts) ? rts : []).forEach(r => {
        const s = [r.pol, r.via, r.pod].map(x => (x || '').trim()).filter(Boolean).join(' → ');
        if (s && !seen.has(s)) { seen.add(s); out.push(s); }
      });
      return out;
    } catch (e) { return []; }
  }
  let _ptPopupEl = null;
  function _hidePtPopup() { if (_ptPopupEl) _ptPopupEl.hidden = true; }
  window._hidePtPopup = _hidePtPopup;
  function _ensurePtPopup() {
    if (_ptPopupEl) return _ptPopupEl;
    const p = document.createElement('div');
    p.id = 'ptRoutePopup'; p.className = 'pt-route-popup'; p.hidden = true;
    document.body.appendChild(p);
    document.addEventListener('mousedown', (e) => {
      if (_ptPopupEl && !_ptPopupEl.hidden && !_ptPopupEl.contains(e.target)
        && !(e.target.classList && e.target.classList.contains('w-pattern'))) _hidePtPopup();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') _hidePtPopup(); });
    window.addEventListener('scroll', _hidePtPopup, true);
    _ptPopupEl = p; return p;
  }
  function _showPatternPopup(input) {
    const opts = _patternRouteOptions();
    if (!opts.length) return;                 // 航路が無ければ出さない
    const p = _ensurePtPopup();
    p.innerHTML = '<div class="pt-route-popup-ttl">🚢 幹線航路からパターンを選択</div>' +
      opts.map(s => `<button type="button" class="pt-route-opt">${_escHdr(s)}</button>`).join('') +
      '<button type="button" class="pt-route-opt pt-route-clear">（パターンなしにする）</button>';
    Array.from(p.querySelectorAll('.pt-route-opt')).forEach((b, i) => {
      b.addEventListener('mousedown', (e) => {   // blur より先に発火させる
        e.preventDefault();
        input.value = b.classList.contains('pt-route-clear') ? '' : opts[i];
        input.dispatchEvent(new Event('change', { bubbles: true }));
        _hidePtPopup();
      });
    });
    const r = input.getBoundingClientRect();
    p.style.left = (window.scrollX + r.left) + 'px';
    p.style.top  = (window.scrollY + r.bottom + 2) + 'px';
    p.style.minWidth = Math.max(180, r.width) + 'px';
    p.hidden = false;
  }
  window._showPatternPopup = _showPatternPopup;

  // サブコン別グループヘッダーを再描画する
  // ---- 折りたたみ・除外状態（セッション中保持・再描画後も維持） ----
  const _UNSET_KEY       = '￿';
  // パターン未設定の行をまとめる内側グループのキー（表示専用。行のパターン欄は空のまま）。
  // 空文字は「サブコン全体」を表す箇所（_groupMemberRows 等）があるため、別の値にする
  const _PT_UNSET        = '\uFFFE';
  const _PT_UNSET_LABEL  = 'パターンなし';
  window.PT_UNSET_KEY    = _PT_UNSET;
  const _collapsedGroups   = new Set();
  const _excludedGroups    = new Set();
  const _collapsedPatterns = new Set(); // svKey + '\x00' + ptKey
  const _collapsedCats     = new Set(); // svKey + '\x00' + ptKey + '\x00' + catKey（Industry テーマのカテゴリ見出し用）
  const _excludedPatterns  = new Set(); // svKey + '\x00' + ptKey
  // サブコン別小計の「客先用表示名」（sv キー → 置換テキスト）。客先向け出力でサブコン名を隠すために使う。
  const _subconAlias     = Object.create(null);
  // サブコン別小計の「客先向けリマーク」（sv キー → {text, show}）。show=false は見積書・PDF・メールに出力しない。
  // パターン単位のリマークも同じマップに同居させる。サブコン単位は従来どおり svKey のみのキー（後方互換）、
  // パターン単位は 'svKey||ptKey'。区切りに NUL 文字（\x00）は使わない（Supabase/jsonb 保存時に
  // "unsupported Unicode escape sequence" エラーになるため。_groupNotes の _gnKey と同じ '||' 方式に揃える）。
  const _subconRemark    = Object.create(null);
  const _remarkKey = (svKey, pt) => pt ? (svKey + '||' + pt) : svKey;
  // グループ（サブコンブロック）ドラッグ並べ替え中の掴んでいるグループキー
  let _draggingGroupKey  = null;
  // パターン（サブコン内の入れ子ブロック）ドラッグ並べ替え中の掴んでいるパターンキー
  let _draggingPatternKey = null;

  function toggleSubconGroup(key) {
    if (_collapsedGroups.has(key)) _collapsedGroups.delete(key);
    else                            _collapsedGroups.add(key);
    _applyGroupStates();
    // _applyGroupStates は右カラム費用サマリー（ジャンプパネル）を再描画しないため、
    // ここで明示的に反映する（表側の▼/▶と右カラムの折りたたみ状態がズレるのを防ぐ）
    if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
  }

  function toggleSubconExclude(key) {
    if (_excludedGroups.has(key)) {
      _excludedGroups.delete(key);
    } else {
      _excludedGroups.add(key);
      _collapsedGroups.add(key); // 除外時は自動折りたたみ
    }
    _recordPatternGroupExclude(key, _excludedGroups.has(key));
    _applyGroupStates();
    if (typeof updateTotals === 'function') updateTotals();
    if (typeof window.updateSectionSummaries === 'function') window.updateSectionSummaries();
    if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
  }

  function togglePatternGroup(compKey) {
    if (_collapsedPatterns.has(compKey)) _collapsedPatterns.delete(compKey);
    else _collapsedPatterns.add(compKey);
    _applyGroupStates();
    if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
  }

  function togglePatternExclude(compKey) {
    if (_excludedPatterns.has(compKey)) {
      _excludedPatterns.delete(compKey);
    } else {
      _excludedPatterns.add(compKey);
      _collapsedPatterns.add(compKey); // 除外時は自動折りたたみ
    }
    _recordPatternGroupExclude(compKey, _excludedPatterns.has(compKey));
    _applyGroupStates();
    if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
    if (typeof updateTotals === 'function') updateTotals();
    if (typeof window.updateSectionSummaries === 'function') window.updateSectionSummaries();
  }

  // ユーザーがサブコン／サブコン×パターン見出しの「含む/除外」を直接切り替えた場合のみ、
  // 現在アクティブな物量パターンへ紐付けを記録する（_recordPatternQty と同じ考え方）。
  // key はサブコン単体なら svKey、サブコン×パターンなら svKey + '\x00' + ptKey。
  function _recordPatternGroupExclude(key, excluded) {
    if (typeof _packingPatterns === 'undefined' || _packingPatterns.length < 2) return;
    const pat = _packingPatterns[_packingActiveIdx];
    if (!pat || !key) return;
    if (!pat.groupExcludeLinks) pat.groupExcludeLinks = {};
    pat.groupExcludeLinks[key] = excluded;
  }

  // 指定パターンに記録された、サブコン・サブコン×パターン見出しの「含む/除外」を
  // 実際のテーブルへ適用する。switchPackingPattern() 等から conditions.js 経由で呼ばれる。
  function _applyPatternGroupExcludeLinks(i) {
    const pat = _packingPatterns[i];
    const links = (pat && pat.groupExcludeLinks) || {};
    let changed = false;
    document.querySelectorAll('#tableBody tr[data-virtual]').forEach(tr => {
      if (tr.dataset.catHeader) return;   // カテゴリ見出し（Industry テーマ）は対象外
      const svKey = tr.dataset.svKey;
      if (!svKey) return;
      const key = tr.dataset.subGroup ? (svKey + '\x00' + (tr.dataset.ptKey || '')) : svKey;
      if (!Object.prototype.hasOwnProperty.call(links, key)) return;
      const shouldExclude = !!links[key];
      const set = tr.dataset.subGroup ? _excludedPatterns : _excludedGroups;
      const isExcluded = set.has(key);
      if (shouldExclude !== isExcluded) {
        if (shouldExclude) set.add(key); else set.delete(key);
        changed = true;
      }
    });
    if (changed) {
      _applyGroupStates();
      if (typeof updateTotals === 'function') updateTotals();
      if (typeof window.updateSectionSummaries === 'function') window.updateSectionSummaries();
      if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
    }
  }
  window._applyPatternGroupExcludeLinks = _applyPatternGroupExcludeLinks;

  // ========== 物量パターン別の見積合計・出力用の行状態（FCL案／LCL案の比較・併記出力用） ==========
  // 各パターンに記録された紐付け（数量 qtyLinks・見積書表示 hideLinks・サブコン含む/除外 groupExcludeLinks）を
  // 現在のテーブルへ当てはめた「そのパターンを表示したときの行状態」を算出する。画面の状態は一切変えない（読み取りのみ）。
  // 紐付けが無い行・グループは「現在の状態のまま」とみなす（パターン切替時の挙動と同じ）。
  // 行を DOM 順に走査し、各行が属するグループキーを確定する（_applyGroupStates と同じ追跡）
  function _patternWalkRows() {
    const rows = [];
    let currentKey = null, currentCompKey = null;
    document.querySelectorAll('#tableBody tr').forEach(tr => {
      if (tr.dataset.ptSum || tr.dataset.subSum) return;
      if (tr.dataset.subGroup) {
        const svKey = tr.dataset.svKey || null, ptKey = tr.dataset.ptKey || null;
        currentCompKey = svKey && ptKey != null ? svKey + '\x00' + ptKey : null;
        return;
      }
      if (tr.dataset.catHeader) return;   // カテゴリ見出し（Industry テーマ）は透過
      if (tr.dataset.virtual) { currentKey = tr.dataset.svKey || null; currentCompKey = null; return; }
      if (tr.dataset.type) {
        // 小計・リマーク・社内メモ行：直前のサブコングループに属する
        rows.push({ tr, kind: 'misc', key: currentKey, compKey: currentCompKey });
        return;
      }
      const id = tr.id.replace('row-', '');
      const uid = document.getElementById(`uid-${id}`)?.value || '';
      const sv = _rowSubcon(tr) ?? '';
      rows.push({ tr, kind: 'data', id, uid, compKey: currentCompKey, key: subconNormKey(sv) || _UNSET_KEY });
    });
    return rows;
  }

  // パターン i の行状態。戻り値：Map（tr.id → { excluded, hidden, qty }）。qty はデータ行のみ
  window.patternRowStates = function (i) {
    const pat = (typeof _packingPatterns !== 'undefined') ? _packingPatterns[i] : null;
    const out = new Map();
    if (!pat) return out;
    const qtyL = pat.qtyLinks || {}, hideL = pat.hideLinks || {}, grpL = pat.groupExcludeLinks || {};
    const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    _patternWalkRows().forEach(r => {
      const scEx = r.key != null ? (has(grpL, r.key) ? !!grpL[r.key] : _excludedGroups.has(r.key)) : false;
      const ptEx = r.compKey ? (has(grpL, r.compKey) ? !!grpL[r.compKey] : _excludedPatterns.has(r.compKey)) : false;
      const excluded = scEx || ptEx;
      if (r.kind === 'misc') { out.set(r.tr.id, { excluded }); return; }
      const hidden = (r.uid && has(hideL, r.uid)) ? !!hideL[r.uid] : r.tr.dataset.hideQuote === '1';
      const qty = (r.uid && has(qtyL, r.uid)) ? (parseFloat(qtyL[r.uid]) || 0) : val(`pq-${r.id}`);
      out.set(r.tr.id, { excluded, hidden, qty });
    });
    return out;
  };

  // 集計規則は updateTotals() と同じ（除外・見積書非表示・期間外・実費・都度請求・参考情報・PROFIT SHARE は客先合計外、
  // JPY換算は行ごとに jpyRound）。消費税は課税チェックのJPY行のみ、行ごと切り上げ（御見積書PDFと同じ）。
  window.calcPatternTotals = function () {
    const pats = (typeof _packingPatterns !== 'undefined') ? _packingPatterns : [];
    if (!pats.length) return [];
    const rate = (typeof getEffectiveTaxRate === 'function') ? getEffectiveTaxRate() : 0.10;
    return pats.map((pat, i) => {
      const states = window.patternRowStates(i);
      let billJPY = 0, costJPY = 0, taxJPY = 0, n = 0, fxMissing = false;
      const billByCur = {};
      _patternWalkRows().forEach(r => {
        if (r.kind !== 'data') return;
        const st = states.get(r.tr.id);
        if (!st || st.excluded || st.hidden) return;
        const d = r.tr.dataset;
        if (d.outRange === '1' || d.actual === '1' || d.cond === '1' || d.refInfo === '1' || d.profitShare === '1') return;
        const id = r.id;
        const qty = st.qty;
        const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
        const bc = document.getElementById(`bc-${id}`)?.value || 'JPY';
        const bill = qty * val(`bp-${id}`), cost = qty * val(`pp-${id}`);
        const b = toJPY(bill, bc), c = toJPY(cost, pc);
        if (!isFinite(b) || !isFinite(c)) fxMissing = true;
        billJPY += SharedCalc.jpyRound(isFinite(b) ? b : 0);
        costJPY += SharedCalc.jpyRound(isFinite(c) ? c : 0);
        billByCur[bc] = (billByCur[bc] || 0) + (bc === 'JPY' ? SharedCalc.jpyRound(bill) : bill);
        if (document.getElementById(`tx-${id}`)?.checked && bc === 'JPY') taxJPY += Math.ceil(SharedCalc.jpyRound(b) * rate);   // 御見積書PDFと同じ：行ごと切り上げ
        n++;
      });
      const profit = billJPY - costJPY;
      return {
        idx: i, name: pat.name || `パターン${i + 1}`, mode: pat.mode || '',
        rows: n, billJPY, taxJPY, totalJPY: billJPY + taxJPY, costJPY, profitJPY: profit,
        marginPct: SharedCalc.grossMarginPct(billJPY, costJPY), billByCur, fxMissing,
      };
    });
  };

  function _applyGroupStates() {
    const tbody = document.getElementById('tableBody');
    if (!tbody) return;
    // DOM 順に全行を走査し、直前の仮想ヘッダーのグループキーを引き継ぐ
    // → 小計・リマーク行は「直前のサブコングループ」に属するとして扱う
    let currentKey = null, currentCompKey = null, currentCatCollapsed = false;
    Array.from(tbody.querySelectorAll('tr')).forEach(tr => {
      if (tr.dataset.ptSum || tr.dataset.subSum || tr.dataset.subGroup) currentCatCollapsed = false;
      if (tr.dataset.ptSum) {
        // パターン小計行：所属サブコン折りたたみ OR パターン折りたたみに追従
        const svKey = tr.dataset.svKey || null;
        const ptKey = tr.dataset.ptKey || null;
        const compKey   = svKey && ptKey != null ? svKey + '\x00' + ptKey : null;
        const collapsed = (svKey && _collapsedGroups.has(svKey)) || (compKey && _collapsedPatterns.has(compKey));
        const excluded  = (svKey && _excludedGroups.has(svKey))  || (compKey && _excludedPatterns.has(compKey));
        tr.style.display = collapsed ? 'none' : '';
        tr.classList.toggle('is-collapsed', !!collapsed);
        tr.classList.toggle('is-excluded',  !!excluded);
        return;
      }
      if (tr.dataset.subSum) {
        // グループ小計行：自分の svKey の折りたたみ・除外状態に追従
        const key = tr.dataset.svKey || null;
        const collapsed = key && _collapsedGroups.has(key);
        const excluded  = key && _excludedGroups.has(key);
        tr.style.display = collapsed ? 'none' : '';
        tr.classList.toggle('is-collapsed', !!collapsed);
        tr.classList.toggle('is-excluded',  !!excluded);
        return;
      }
      if (tr.dataset.subGroup) {
        // パターンサブヘッダー：サブコン折りたたみ OR パターン折りたたみ/除外に追従
        const svKey = tr.dataset.svKey || null;
        const ptKey = tr.dataset.ptKey || null;
        const compKey   = svKey && ptKey != null ? svKey + '\x00' + ptKey : null;
        const scCollapsed = svKey && _collapsedGroups.has(svKey);
        const ptCollapsed = compKey && _collapsedPatterns.has(compKey);
        const excluded    = compKey && _excludedPatterns.has(compKey);
        tr.style.display = scCollapsed ? 'none' : '';
        tr.classList.toggle('is-collapsed', !!(scCollapsed || ptCollapsed));
        tr.classList.toggle('is-excluded',  !!excluded);
        const toggleBtn = tr.querySelector('.subcon-subgroup-toggle');
        const exclBtn   = tr.querySelector('.subcon-subgroup-excl');
        if (toggleBtn) toggleBtn.textContent = ptCollapsed ? '▶' : '▼';
        if (exclBtn) {
          exclBtn.textContent = excluded ? '含む' : '除外';
          exclBtn.classList.toggle('is-excluded', !!excluded);
        }
        currentCompKey = compKey;
        return;
      }
      if (tr.dataset.catHeader) {
        // カテゴリ見出し（Industry テーマ）：サブコン／パターンの折りたたみに追従し、自身の折りたたみで配下の明細を隠す
        const svKey = tr.dataset.svKey || '', ptKey = tr.dataset.ptKey || '';
        const compKey = svKey && ptKey ? svKey + '\x00' + ptKey : null;
        const hidden = (svKey && _collapsedGroups.has(svKey)) || (compKey && _collapsedPatterns.has(compKey));
        const catCollapsed = _collapsedCats.has(svKey + '\x00' + ptKey + '\x00' + (tr.dataset.catKey || ''));
        tr.style.display = hidden ? 'none' : '';
        tr.classList.toggle('is-collapsed', catCollapsed);
        const tg = tr.querySelector('.subcon-cat-toggle');
        if (tg) tg.textContent = catCollapsed ? '▶' : '▼';
        currentCatCollapsed = catCollapsed;
        return;
      }
      if (tr.dataset.virtual) {
        currentCatCollapsed = false;
        currentKey = tr.dataset.svKey || null;
        currentCompKey = null; // サブコンヘッダーでパターン追跡をリセット
        if (!currentKey) return;
        const collapsed = _collapsedGroups.has(currentKey);
        const excluded  = _excludedGroups.has(currentKey);
        const toggleBtn = tr.querySelector('.subcon-group-toggle');
        const exclBtn   = tr.querySelector('.subcon-group-excl');
        if (toggleBtn) toggleBtn.textContent = collapsed ? '▶' : '▼';
        if (exclBtn) {
          exclBtn.textContent = excluded ? '含む' : '除外';
          exclBtn.classList.toggle('is-excluded', excluded);
        }
        tr.classList.toggle('is-collapsed', collapsed);
        tr.classList.toggle('is-excluded',  excluded);
        return;
      }
      if (!tr.dataset.type) {
        // データ行：サブコン除外 OR パターン除外を確認
        const sv        = _rowSubcon(tr) ?? '';
        const key       = subconNormKey(sv) || _UNSET_KEY;
        const scCollapsed = _collapsedGroups.has(key);
        const ptCollapsed = currentCompKey && _collapsedPatterns.has(currentCompKey);
        const scExcluded  = _excludedGroups.has(key);
        const ptExcluded  = currentCompKey && _excludedPatterns.has(currentCompKey);
        const collapsed   = scCollapsed || ptCollapsed || currentCatCollapsed;
        const excluded    = scExcluded  || ptExcluded;
        tr.style.display    = collapsed ? 'none' : '';
        tr.dataset.excluded = excluded ? '1' : '';
        tr.classList.toggle('row-excluded', excluded);
      } else if (tr.dataset.type === 'subtotal' || tr.dataset.type === 'remark' || tr.dataset.type === 'internal') {
        // 小計・リマーク・社内メモ行：DOM 上の位置で直前のグループに属する
        if (currentKey !== null) {
          const scCollapsed = _collapsedGroups.has(currentKey);
          const ptCollapsed = currentCompKey && _collapsedPatterns.has(currentCompKey);
          const scExcluded  = _excludedGroups.has(currentKey);
          const ptExcluded  = currentCompKey && _excludedPatterns.has(currentCompKey);
          const collapsed   = scCollapsed || ptCollapsed || currentCatCollapsed;
          const excluded    = scExcluded  || ptExcluded;
          tr.style.display    = collapsed ? 'none' : '';
          tr.dataset.excluded = excluded ? '1' : '';
          // ツリー帰属：レール表示用。リマーク・社内メモは明細の1段下（nested）
          tr.classList.add('subcon-grp-member');
          tr.classList.toggle('subcon-grp-nested',
            tr.dataset.type === 'remark' || tr.dataset.type === 'internal');
        } else {
          tr.style.display    = '';
          tr.dataset.excluded = '';
          tr.classList.remove('subcon-grp-member', 'subcon-grp-nested');
        }
      }
    });
  }

  // ========== 折りたたみ・除外状態の一括操作・保存/復元 ==========
  // 現在テーブルに存在するサブコン／パターンの見出しをすべて折りたたむ（除外状態は変更しない）
  function collapseAllGroups() {
    const tbody = document.getElementById('tableBody');
    if (!tbody) return;
    tbody.querySelectorAll('tr.subcon-group-header').forEach(tr => {
      const key = tr.dataset.svKey;
      if (key) _collapsedGroups.add(key);
    });
    tbody.querySelectorAll('tr.subcon-subgroup-header.is-pattern').forEach(tr => {
      const svKey = tr.dataset.svKey, ptKey = tr.dataset.ptKey;
      if (svKey && ptKey != null) _collapsedPatterns.add(svKey + '\x00' + ptKey);
    });
    _applyGroupStates();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
  }
  window.collapseAllGroups = collapseAllGroups;

  // すべてのサブコン／パターンの見出しを展開する（除外状態は変更しない）
  function expandAllGroups() {
    _collapsedGroups.clear();
    _collapsedPatterns.clear();
    _collapsedCats.clear();
    _applyGroupStates();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
  }
  window.expandAllGroups = expandAllGroups;

  // 折りたたみ・除外状態の取得／復元（保存データへの永続化用）
  // パターンキーは内部的に NUL 文字（\x00）区切りの合成キーだが、そのまま
  // 保存すると Postgres(jsonb) が   を含む文字列を拒否し保存失敗になる
  // ため、[svKey, ptKey] のペア配列に変換してから永続化する。
  function _splitPatternKey(compKey) {
    const idx = compKey.indexOf('\x00');
    return idx === -1 ? [compKey, ''] : [compKey.slice(0, idx), compKey.slice(idx + 1)];
  }
  window.getGroupDisplayState = () => ({
    collapsedGroups:   Array.from(_collapsedGroups),
    excludedGroups:    Array.from(_excludedGroups),
    collapsedPatterns: Array.from(_collapsedPatterns).map(_splitPatternKey),
    excludedPatterns:  Array.from(_excludedPatterns).map(_splitPatternKey),
    // カテゴリ見出し（Industry テーマ）の折りたたみ：[svKey, ptKey, catKey] の配列（空のときは出力しない＝現行の保存形式のまま）
    ...(_collapsedCats.size ? { collapsedCats: Array.from(_collapsedCats).map(k => k.split('\x00')) } : {}),
  });
  window.setGroupDisplayState = (state) => {
    _collapsedGroups.clear(); _excludedGroups.clear();
    _collapsedPatterns.clear(); _excludedPatterns.clear(); _collapsedCats.clear();
    if (!state) return;
    (state.collapsedCats || []).forEach(t => { if (Array.isArray(t) && t.length === 3) _collapsedCats.add(t.join('\x00')); });
    (state.collapsedGroups   || []).forEach(k => _collapsedGroups.add(k));
    (state.excludedGroups    || []).forEach(k => _excludedGroups.add(k));
    (state.collapsedPatterns || []).forEach(pair => {
      if (Array.isArray(pair)) _collapsedPatterns.add(pair[0] + '\x00' + pair[1]);
    });
    (state.excludedPatterns  || []).forEach(pair => {
      if (Array.isArray(pair)) _excludedPatterns.add(pair[0] + '\x00' + pair[1]);
    });
  };

  // サブコングループ別アクセント色（案B：カードの左スパイン＋ヘッダーティント）。
  // 出現順にパレットを循環。同じサブコン名は再描画後も同色を維持（_grpColorMap でキャッシュ）。
  const _GRP_PALETTE = ['#b0772f', '#2a6f9e', '#3d7a52', '#9c5a3c', '#6f5aa0', '#1f7d8c', '#c2722e', '#4a6aa0'];
  const _grpColorMap = new Map();
  let _grpColorSeq = 0;
  function _groupAccent(key) {
    if (key === _UNSET_KEY) return '#b9a883';
    if (!_grpColorMap.has(key)) {
      _grpColorMap.set(key, _GRP_PALETTE[_grpColorSeq % _GRP_PALETTE.length]);
      _grpColorSeq++;
    }
    return _grpColorMap.get(key);
  }

  // - 仮想 TR（data-virtual）を全削除してから再挿入
  // - グループ順：出現順。未設定グループは末尾
  // - グループが 1 つ以下のとき（全行同サブコン or 全行未設定）はヘッダー不要
  function renderSubconGroups() {
    if (_quoteBulkUpdate) return;   // 一括更新中はまとめて後で 1 回だけ実行する
    const tbody = document.getElementById('tableBody');
    if (!tbody) return;
    // DOM 再構築でブラウザがスクロール位置をリセットするのを防ぐ。
    // window.scrollY は読むだけで同期レイアウトを誘発するため、scroll イベントで
    // 控えておいた値を使う（143 行の表で 1 回あたり数百 ms かかっていた）。
    const _savedScrollY = _lastScrollY;
    _inGroupRender = true;
    try {
      // 既存の仮想ヘッダーを削除
      tbody.querySelectorAll('[data-virtual]').forEach(r => r.remove());

      // 実データ行を DOM 順に収集してサブコンごとにグルーピング
      const realRows = Array.from(tbody.querySelectorAll('tr:not([data-virtual])'))
        .filter(tr => !tr.dataset.type); // 小計・リマーク・社内メモは対象外
      if (!realRows.length) return;

      const groupOrder = [];
      const groups = Object.create(null);
      const groupLabel = Object.create(null);  // 正規化キー → 表示名（最初に出現した綴り）
      realRows.forEach(tr => {
        const svRaw = _rowSubcon(tr) ?? '';
        const key = subconNormKey(svRaw) || _UNSET_KEY;  // 揺らぎ吸収：正規化キーで判定
        if (!groups[key]) { groups[key] = []; groupOrder.push(key); groupLabel[key] = svRaw.trim(); }
        groups[key].push(tr);
      });

      // 港ペア（子グループ）の有無：サブコンが1つでも、港ペアが2つ以上あればグループ表示する
      const distinctPP = new Set(realRows.map(tr => _rowInnerKey(tr)).filter(Boolean));

      // （単一グループ・単一パターンでも常にグループ表示する）

      // グループ表示中：配下の各データ行をツリー風インデント（subcon-child）にする
      realRows.forEach(tr => tr.classList.add('subcon-child'));

      // 物理的にグループを連続化：同名サブコン行を1つのグループへ集約する。
      // （テーブル末尾に追加した同名サブコン行が、既存グループへ自動で移動する）
      // 各データ行に「直後の付随行（リマーク/社内メモ/手動小計）」を束ねたブロック単位で並べ替え、
      // グループの出現順・グループ内の並びを保持したまま DOM を再配置する。
      (function reorderToGroups() {
        const blocks  = [];   // { key, pp, rows: [dataTr, ...付随行] }
        const leading = [];   // 先頭データ行より前の非データ行（通常なし）
        let cur = null;
        // この時点で仮想行は削除済み。tbody 直下の行のみを走査
        Array.from(tbody.children).forEach(tr => {
          if (!tr.dataset.type) {                 // データ行
            const key = subconNormKey(_rowSubcon(tr) ?? '') || _UNSET_KEY;
            cur = { key, pp: _rowInnerKey(tr), rows: [tr] };
            blocks.push(cur);
          } else if (cur) {                       // 直前データ行の付随行
            cur.rows.push(tr);
          } else {                                // 先頭データ行より前の行
            leading.push(tr);
          }
        });
        const byKey = Object.create(null);
        blocks.forEach(b => { (byKey[b.key] || (byKey[b.key] = [])).push(b); });
        // サブコン内では港ペアの出現順でブロックを安定ソートし、同じ港ペアの行を連続させる
        Object.keys(byKey).forEach(k => {
          const ppOrder = [];
          byKey[k].forEach(b => { if (!ppOrder.includes(b.pp)) ppOrder.push(b.pp); });
          byKey[k].sort((a, b) => ppOrder.indexOf(a.pp) - ppOrder.indexOf(b.pp));
        });
        // 目標の並び順を先に確定する
        const desired = [];
        leading.forEach(tr => desired.push(tr));
        groupOrder.forEach(k => {
          (byKey[k] || []).forEach(b => b.rows.forEach(tr => desired.push(tr)));
        });
        // 既に目標どおりなら DOM を触らない。全行を fragment 経由で付け替えると
        // テーブル全体の再レイアウトが走り、143 行規模で 500ms 前後かかるため、
        // 並び替えが不要なケース（＝大半の再描画）ではスキップして固まりを防ぐ。
        const curChildren = tbody.children;
        let same = curChildren.length === desired.length;
        if (same) {
          for (let i = 0; i < desired.length; i++) {
            if (curChildren[i] !== desired[i]) { same = false; break; }
          }
        }
        if (!same) {
          const frag = document.createDocumentFragment();
          desired.forEach(tr => frag.appendChild(tr));
          tbody.appendChild(frag);
        }
      })();

      // reorder 後の DOM 順で groups を再構築（港ペア並べ替えで先頭/末尾行がずれるため、
      // ヘッダー/小計の挿入位置を DOM 順に正す）
      groupOrder.forEach(k => { groups[k] = []; });
      Array.from(tbody.children).forEach(tr => {
        if (tr.dataset.type || tr.dataset.virtual) return;
        const key = subconNormKey(_rowSubcon(tr) ?? '') || _UNSET_KEY;
        if (groups[key]) groups[key].push(tr);
      });

      // グループヘッダー TR を各グループの先頭行の直前に挿入
      groupOrder.forEach(key => {
        const label     = key === _UNSET_KEY ? '（サブコン未設定）' : (groupLabel[key] || '');
        const firstRow  = groups[key][0];
        const count     = groups[key].length;
        const collapsed = _collapsedGroups.has(key);
        const hdr = document.createElement('tr');
        hdr.dataset.virtual = '1';
        hdr.dataset.svKey   = key;
        hdr.dataset.svLabel = key === _UNSET_KEY ? '' : label;
        hdr.className = 'subcon-group-header' + (collapsed ? ' is-collapsed' : '');
        const excluded = _excludedGroups.has(key);
        hdr.innerHTML =
          // display:flex は td ではなく内側 div に持たせる。td を flex 化すると
          // table-cell でなくなり colspan が無効化され、セルが 1 列分（約30px）に潰れて
          // 中身がはみ出す＝見出しの右側がドロップ対象にならない（小計行と同じ既知バグ）。
          `<td colspan="10" class="subcon-group-header-cell">` +
            `<div class="subcon-group-header-inner">` +
            `<span class="subcon-group-grip" title="ドラッグでグループ（ブロック）を並び替え">⠿</span>` +
            `<button type="button" class="subcon-group-toggle" title="折りたたみ/展開">${collapsed ? '▶' : '▼'}</button>` +
            `<input type="checkbox" class="subcon-group-chk" title="このサブコンの全明細を選択／解除（一部だけ選択中は中間表示）">` +
            // サブコン名をクリックすると、客先表示名（客先向け出力の小計に出る名前）をその場で変更できる。
            // 設定済みのときは名前の右に「→ 客先表示名」を出す（これもクリックで変更）。入力欄は編集中だけ出す
            `<span class="subcon-group-label subcon-alias-trigger" role="button" tabindex="0" title="クリックで客先表示名を設定・変更（客先向けの出力で、このサブコンの小計に出る名前。空欄ならサブコン名のまま）">📦 ${_escHdr(label)}</span>` +
            `<span class="subcon-alias-view subcon-alias-trigger" role="button" tabindex="0" hidden title="客先向けの出力に出る名前。クリックで変更"></span>` +
            `<input type="text" class="subcon-alias-input" hidden placeholder="客先表示名（空欄＝御見積書にサブコン名を出さない）" value="${_escAttr(_subconAlias[key] || '')}" />` +
            `<span class="subcon-group-count">${count} 行</span>` +
            `<button type="button" class="sv-master-chip" hidden></button>` +
            `<button type="button" class="sv-hdr-btn sv-hdr-detail" hidden>📇 詳細</button>` +
            `<button type="button" class="sv-hdr-btn sv-hdr-bm" hidden>🔖 BOOKMARK</button>` +
            `<button type="button" class="sv-hdr-btn sv-hdr-import" hidden>📥 取り込み</button>` +
            `<button type="button" class="sv-hdr-btn sv-hdr-past"${key === _UNSET_KEY ? ' hidden' : ''} title="このサブコンの過去の明細（ほかの案件で使った費用の行）を右のパネルに出します。そこから選んで挿入できます">🕘 過去の明細</button>` +
            `<button type="button" class="sv-hdr-btn sv-hdr-dup" title="このサブコンの明細をまるごと複製して、別のサブコン名の枠をつくります（例：別の船会社で同じ明細の見積をつくる）">📋 複製</button>` +
            // 客先表示名・サブコン別リマークの入力は、この見出しの行内に置く（以前はグループ末尾の小計行にあった）
            `<span class="hdr-notes">` +
              `<span class="hdr-note hdr-note-remark" title="このサブコンに関する注記。「見積書に表示」がONの間だけ客先向け出力（プレビュー・御見積書PDF）にも表示されます。">` +
                `<i>📝 このサブコンへの注記</i>` +
                `<input type="text" class="subcon-remark-input" placeholder="このサブコンへの注記（任意）" value="${_escAttr((_subconRemark[key] || {}).text || '')}" />` +
                `<button type="button" class="subcon-remark-toggle${(_subconRemark[key] || { show: true }).show ? ' is-shown' : ''}" ` +
                  `title="${(_subconRemark[key] || { show: true }).show ? 'クリックで見積書には表示しない（社内用）にする' : 'クリックで見積書にも表示する'}">` +
                  `${(_subconRemark[key] || { show: true }).show ? '📄 見積書に表示' : '🔒 非表示'}</button>` +
              `</span>` +
            `</span>` +
            `<span class="subcon-group-sum"></span>` +
            `<span class="subcon-group-cm"></span>` +
            `<button type="button" class="subcon-group-excl${excluded ? ' is-excluded' : ''}" ` +
              `title="見積もりへの含める/除外を切り替え">${excluded ? '含む' : '除外'}</button>` +
            `<button type="button" class="subcon-group-add-btn" ` +
              `data-sv="${_escAttr(key === _UNSET_KEY ? '' : label)}" ` +
              `title="${_escAttr(label)} に明細（費用の行）を追加">＋ 明細を追加</button>` +
            `<button type="button" class="subcon-group-sort-btn" title="このグループ内をカテゴリ順に並び替え">⇅カテゴリ</button>` +
            `<button type="button" class="subcon-group-sort-btn subcon-group-sort-name" title="このグループ内を品名の順（A→Z・あいうえお順）に並び替え">⇅品名</button>` +
            `</div>` +
          `</td>`;
        hdr.querySelector('.subcon-group-toggle').addEventListener('click', () => toggleSubconGroup(key));
        { const gchk = hdr.querySelector('.subcon-group-chk');
          gchk.addEventListener('click', e => e.stopPropagation());
          gchk.addEventListener('change', () => selectGroupRows(key, '', gchk.checked)); }
        hdr.querySelector('.sv-master-chip').addEventListener('click', e => {
          e.stopPropagation();
          if (hdr.dataset.svState === 'pending') { if (window.quoteShowToast) quoteShowToast('📨 すでに申請済みです（管理者の承認待ち）', 'info', 2500); return; }
          const svInp = (groups[key][0] || document).querySelector('[data-field="sv"]');   // 登録の確認は、この見出しの下に出す
          if (window.arCheckSubconRow && svInp) window.arCheckSubconRow(svInp, e.currentTarget);
        });
        // マスター登録済みのサブコン：「詳細」でマスターの詳細（種別・担当者・所在地・添付など）を見る。
        // 種別が FCL／LCL／AIR CARRIER のときは「BOOKMARK」で、そのキャリアのブックマーク（リンク）を見る
        hdr.querySelector('.sv-hdr-detail').addEventListener('click', e => {
          e.stopPropagation();
          const canon = e.currentTarget.dataset.canon || label;
          if (canon && typeof window.mdShowDetailPopup === 'function') window.mdShowDetailPopup(e.currentTarget.dataset.field === 'agent' ? 'agent' : 'sv', canon);
        });
        hdr.querySelector('.sv-hdr-import').addEventListener('click', e => {
          e.stopPropagation();
          const canon = e.currentTarget.dataset.canon;
          if (canon && typeof window.openImportChooser === 'function') window.openImportChooser(canon);
        });
        hdr.querySelector('.sv-hdr-past').addEventListener('click', e => {
          e.stopPropagation();
          if (typeof window.siFocusSubcon === 'function') window.siFocusSubcon(label, { reset: true });
        });
        hdr.querySelector('.sv-hdr-dup').addEventListener('click', e => {
          e.stopPropagation();
          openDupSubconGroup(key, key === _UNSET_KEY ? '' : label, e.currentTarget);
        });
        hdr.querySelector('.sv-hdr-bm').addEventListener('click', e => {
          e.stopPropagation();
          const canon = e.currentTarget.dataset.canon || label;
          if (canon && typeof window.bmShowForCarrier === 'function') window.bmShowForCarrier(canon, e);
        });
        hdr.querySelector('.subcon-group-excl').addEventListener('click', () => toggleSubconExclude(key));
        hdr.querySelector('.subcon-group-add-btn').addEventListener('click', () => {
          addRowToSubconGroup(key === _UNSET_KEY ? '' : label);
        });
        hdr.querySelector('.subcon-group-sort-btn').addEventListener('click', e => {
          e.stopPropagation();
          sortGroupByCategory(key, '');
        });
        hdr.querySelector('.subcon-group-sort-name').addEventListener('click', e => {
          e.stopPropagation();
          sortGroupByName(key, '');
        });
        // 客先表示名・サブコン別リマーク（見出しの行内の入力欄）
        { const aliasInp = hdr.querySelector('.subcon-alias-input');
          const aliasLbl  = hdr.querySelector('.subcon-group-label');
          const aliasView = hdr.querySelector('.subcon-alias-view');
          if (aliasInp) {
            // 見た目の更新：設定済みなら「→ 客先表示名」を名前の右に出す
            const paintAlias = () => {
              const v = (_subconAlias[key] || '').trim();
              if (aliasView) { aliasView.hidden = !v || !aliasInp.hidden; aliasView.innerHTML = v ? '→ <b>' + _escHdr(v) + '</b>' : ''; }
              hdr.classList.toggle('has-alias', !!v);
            };
            let before = '';
            const open = () => {
              before = aliasInp.value;
              aliasInp.hidden = false;           // サブコン名は残したまま、その右に入力欄を出す（どのサブコンの名前を決めているか分かるように）
              if (aliasView) aliasView.hidden = true;
              aliasInp.focus(); aliasInp.select();
            };
            const close = (cancel) => {
              if (cancel) { aliasInp.value = before; const v = before.trim(); if (v) _subconAlias[key] = v; else delete _subconAlias[key]; }
              aliasInp.hidden = true;
              paintAlias();
              if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
            };
            aliasInp.addEventListener('input', () => {
              const v = aliasInp.value.trim();
              if (v) _subconAlias[key] = v; else delete _subconAlias[key];
              if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
            });
            aliasInp.addEventListener('keydown', e => {
              if (e.isComposing) return;   // IME 変換中の Enter では確定しない
              if (e.key === 'Enter') { e.preventDefault(); close(false); }
              else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
            });
            aliasInp.addEventListener('blur', () => { if (!aliasInp.hidden) close(false); });
            hdr.querySelectorAll('.subcon-alias-trigger').forEach(el => {
              el.addEventListener('click', e => { e.stopPropagation(); open(); });
              el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); open(); } });
            });
            // 入力欄クリックで折りたたみ等の親ハンドラに伝播しないように
            aliasInp.addEventListener('click', e => e.stopPropagation());
            paintAlias();
          }
          const remarkInp    = hdr.querySelector('.subcon-remark-input');
          const remarkToggle = hdr.querySelector('.subcon-remark-toggle');
          if (remarkInp) {
            remarkInp.addEventListener('input', () => {
              const t = remarkInp.value;
              if (t.trim()) {
                const cur = _subconRemark[key] || { show: true };
                cur.text = t;
                _subconRemark[key] = cur;
              } else {
                delete _subconRemark[key];
              }
              if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
            });
            remarkInp.addEventListener('click', e => e.stopPropagation());
          }
          if (remarkToggle) {
            remarkToggle.addEventListener('click', e => {
              e.stopPropagation();
              const t = remarkInp ? remarkInp.value : '';
              const cur = _subconRemark[key] || { text: t, show: true };
              cur.show = !cur.show;
              cur.text = t;
              if (t.trim()) _subconRemark[key] = cur; else delete _subconRemark[key];
              remarkToggle.classList.toggle('is-shown', cur.show);
              remarkToggle.textContent = cur.show ? '📄 見積書に表示' : '🔒 非表示';
              remarkToggle.title = cur.show ? 'クリックで見積書には表示しない（社内用）にする' : 'クリックで見積書にも表示する';
              if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
            });
          }
        }
        initGroupHeaderDrag(hdr, key);
        // 案B：グループ別アクセント色をヘッダー＋配下データ行に伝播（左スパイン／ティント用）
        const _accent = _groupAccent(key);
        hdr.style.setProperty('--grp-accent', _accent);
        // CSS カスタムプロパティの書き込みは配下要素の再スタイルを誘発するため、
        // 値が変わらない行はスキップする（143 行規模で約 150ms の削減）
        groups[key].forEach(tr => {
          if (tr.style.getPropertyValue('--grp-accent') !== _accent) {
            tr.style.setProperty('--grp-accent', _accent);
          }
        });
        tbody.insertBefore(hdr, firstRow);
      });

      // 各グループの末尾行の直後に、グループ小計の仮想行（data-virtual）を挿入。
      // 金額は _updateGroupSums で同期。保存・CSV/Excel/PDF 出力には含まれない。
      groupOrder.forEach(key => {
        const label    = key === _UNSET_KEY ? '（サブコン未設定）' : (groupLabel[key] || '');
        const lastRow  = groups[key][groups[key].length - 1];
        const sub = document.createElement('tr');
        sub.dataset.virtual = '1';
        sub.dataset.svKey   = key;
        sub.dataset.subSum  = '1';
        sub.className = 'subcon-group-subtotal';
        sub.innerHTML =
          `<td colspan="10" class="subcon-group-subtotal-cell">` +
            `<div class="subcon-subtotal-inner">` +
              `<span class="subcon-subtotal-label">↳ ${_escHdr(label)} 小計</span>` +
              `<span class="st-metric st-cost"><i>仕入合計</i><b class="subcon-subtotal-cost">¥0</b></span>` +
              `<span class="st-metric st-sell"><i>売値合計</i><b class="subcon-subtotal-sum">¥0</b></span>` +
              `<span class="st-metric st-margin"><i>粗利率</i><b class="subcon-subtotal-margin">—</b></span>` +
              `<button type="button" class="subcon-subtotal-add-btn" ` +
                `title="${_escAttr(label)} に行を追加（このサブコン末尾）">＋ 行追加</button>` +
            `</div>` +
          `</td>`;
        // 末尾行の次（既存の小計・リマーク行があればその手前）に挿入
        const addBtn = sub.querySelector('.subcon-subtotal-add-btn');
        if (addBtn) {
          addBtn.addEventListener('click', e => {
            e.stopPropagation();
            addRowToSubconGroup(key === _UNSET_KEY ? '' : label, '');
          });
        }
        // lastRow の直後に付随する typed 行（社内メモ・備考等）をスキップして小計を挿入
        let lastGroupRow = lastRow;
        let nextSib = lastGroupRow.nextSibling;
        while (nextSib && !nextSib.dataset.virtual && nextSib.dataset.type) {
          lastGroupRow = nextSib;
          nextSib = lastGroupRow.nextSibling;
        }
        sub.style.setProperty('--grp-accent', _groupAccent(key));
        tbody.insertBefore(sub, lastGroupRow.nextSibling);
      });
      // 内側グループ（サブコン配下のパターン／港ペア）を挿入：
      //   ・境界に区切り見出し（🔖 パターン ／ 🛳 港ペア）を入れ、配下行を深インデント化。
      //   ・パターンの内側グループには末尾に小計行（data-ptSum）も挿入し、入れ子テーブル化する。
      (function insertInnerGroups() {
        let curSvKey = null, curKey = null, curKind = null, runOpen = false;
        // 名前付きのパターンがあるサブコン。パターン未設定のまとまりの小計は、そのサブコンに名前付きのパターンがあるときだけ出す
        // （未設定だけのサブコンでは、サブコン小計と同じ内容が並ぶだけになるため）
        const _svHasNamed = new Set();
        Array.from(tbody.children).forEach(tr => {
          if (tr.dataset.virtual || tr.dataset.type || !(tr.id || '').startsWith('row-')) return;
          if (_rowInnerKey(tr)) _svHasNamed.add(subconNormKey(_rowSubcon(tr) ?? '') || _UNSET_KEY);
        });
        const closeRun = (beforeNode) => {
          if (runOpen && curKind === 'pattern' && curKey && !(curKey === _PT_UNSET && !_svHasNamed.has(curSvKey || _UNSET_KEY))) {
            const _ptLabel = curKey === _PT_UNSET ? _PT_UNSET_LABEL : curKey;
            const sub = document.createElement('tr');
            sub.dataset.virtual = '1';
            sub.dataset.ptSum   = '1';
            sub.dataset.svKey   = curSvKey || _UNSET_KEY;
            sub.dataset.ptKey   = curKey || '';
            sub.className = 'subcon-pattern-subtotal';
            const _svLabel = curSvKey === _UNSET_KEY ? '' : (groupLabel[curSvKey] || '');
            sub.innerHTML =
              `<td colspan="10" class="subcon-pattern-subtotal-cell">` +
                `<div class="subcon-subtotal-inner subcon-subtotal-inner--pt">` +
                  `<span class="subcon-subtotal-label">↳ 🔖 ${_escHdr(_ptLabel)} 小計</span>` +
                  `<span class="st-metric st-cost"><i>仕入合計</i><b class="subcon-subtotal-cost">¥0</b></span>` +
                  `<span class="st-metric st-sell"><i>売値合計</i><b class="subcon-subtotal-sum">¥0</b></span>` +
                  `<span class="st-metric st-margin"><i>粗利率</i><b class="subcon-subtotal-margin">—</b></span>` +
                  `<button type="button" class="subcon-subtotal-add-btn subcon-pt-add-btn" ` +
                    `data-sv="${_escAttr(_svLabel)}" data-pt="${_escAttr(curKey)}" ` +
                    `title="${_escAttr(_ptLabel)} に行を追加（このパターン末尾）">＋ 行追加</button>` +
                `</div>` +
              `</td>`;
            sub.querySelector('.subcon-pt-add-btn')?.addEventListener('click', (e => {
              e.stopPropagation();
              const sv = sub.querySelector('.subcon-pt-add-btn').dataset.sv;
              const pt = sub.querySelector('.subcon-pt-add-btn').dataset.pt;
              addRowToSubconGroup(sv, pt);
            }));
            tbody.insertBefore(sub, beforeNode);
          }
          runOpen = false; curKey = null; curKind = null;
        };
        Array.from(tbody.children).forEach(tr => {
          if (tr.dataset.ptSum) return;             // 既存のパターン小計（再描画では作り直し済み）
          if (tr.dataset.subSum) { closeRun(tr); return; }  // サブコン小計の直前で内側を締める
          if (tr.dataset.virtual) {                 // サブコングループ見出し → 新サブコン
            closeRun(tr);
            if (tr.classList.contains('subcon-group-header')) curSvKey = tr.dataset.svKey || _UNSET_KEY;
            return;
          }
          if (tr.dataset.type) return;              // 付随行（リマーク等）は直前の内側グループに属する
          // パターン未設定の行も「（パターン設定なし）」のまとまりに入れ、サブコン → パターン → 明細のツリーをそろえる
          const key = _rowInnerKey(tr) || _PT_UNSET, kind = 'pattern';
          if (key) {
            tr.classList.add('subcon-subchild');
            if (!runOpen || key !== curKey) {
              closeRun(tr);                          // 直前の内側グループを締める（小計を tr の前に挿入）
              const sh = document.createElement('tr');
              const _svK = curSvKey || _UNSET_KEY;
              const _compK = _svK + '\x00' + key;
              const _ptCollapsed = _collapsedPatterns.has(_compK);
              const _ptExcluded  = _excludedPatterns.has(_compK);
              sh.dataset.virtual  = '1';
              sh.dataset.subGroup = '1';
              sh.dataset.svKey    = _svK;
              sh.dataset.ptKey    = key;
              const _isUnsetPt = key === _PT_UNSET;
              sh.className = 'subcon-subgroup-header is-pattern' + (_isUnsetPt ? ' is-pt-unset' : '') + (_ptExcluded ? ' is-excluded' : '');
              const icon = '🔖';
              // パターン別リマークの入力は、このパターン見出しの行内に置く（以前はパターン末尾の小計行にあった）。
              // 小計行を出す条件（名前付きのパターンがあるサブコン）と同じ場合だけ出す
              const _ptHasNotes = !(key === _PT_UNSET && !_svHasNamed.has(_svK));
              const _rmKey = _remarkKey(_svK, key);
              const _remarkObj = _subconRemark[_rmKey] || { text: '', show: true };
              const _ptNotesHtml = !_ptHasNotes ? '' :
                `<span class="hdr-notes hdr-notes--pt">` +
                  `<span class="hdr-note hdr-note-remark" title="このパターンに関する注記。「見積書に表示」がONの間だけ客先向け出力（プレビュー・御見積書PDF・メール）にも表示されます。">` +
                    `<i>📝 このパターンへの注記</i>` +
                    `<input type="text" class="subcon-remark-input" placeholder="このパターンへの注記（任意）" value="${_escAttr(_remarkObj.text || '')}" />` +
                    `<button type="button" class="subcon-remark-toggle${_remarkObj.show ? ' is-shown' : ''}" ` +
                      `title="${_remarkObj.show ? 'クリックで見積書には表示しない（社内用）にする' : 'クリックで見積書にも表示する'}">` +
                      `${_remarkObj.show ? '📄 見積書に表示' : '🔒 非表示'}</button>` +
                  `</span>` +
                `</span>`;
              sh.innerHTML =
                // 同上：flex は内側 div へ（td を flex 化すると colspan が潰れる）
                `<td colspan="10" class="subcon-subgroup-cell">` +
                  `<div class="subcon-subgroup-inner">` +
                  `<span class="subcon-subgroup-grip" title="ドラッグでこのパターンを並び替え（同じサブコン内のみ）">⠿</span>` +
                  `<button type="button" class="subcon-subgroup-toggle" title="${_ptCollapsed ? '展開' : '折りたたみ/展開'}">${_ptCollapsed ? '▶' : '▼'}</button>` +
                  `<input type="checkbox" class="subcon-group-chk" title="このパターンの全明細を選択／解除（一部だけ選択中は中間表示）">` +
                  `<span class="subcon-subgroup-leg">${_isUnsetPt ? '' : icon + ' '}${_escHdr(_isUnsetPt ? _PT_UNSET_LABEL : key)}</span>` +
                  `<button type="button" class="subcon-subgroup-rename" title="${_isUnsetPt ? 'パターン名を付ける（配下の行すべてに反映）' : 'このパターン名を変更（配下の行すべてに反映）'}">✎</button>` +
                  (_isUnsetPt ? '' : `<button type="button" class="subcon-subgroup-dup" title="このパターンの明細行をすべて複製（新しいパターンとして「（2）」等が付きます）">📋</button>`) +
                  `<button type="button" class="subcon-subgroup-excl${_ptExcluded ? ' is-excluded' : ''}" title="見積もりへの含める/除外を切り替え">${_ptExcluded ? '含む' : '除外'}</button>` +
                  `<button type="button" class="subcon-group-sort-btn" title="このパターン内をカテゴリ順に並び替え">⇅カテゴリ</button>` +
                  `<button type="button" class="subcon-group-sort-btn subcon-group-sort-name" title="このパターン内を品名の順（A→Z・あいうえお順）に並び替え">⇅品名</button>` +
                  _ptNotesHtml +
                  `</div>` +
                `</td>`;
              sh.querySelector('.subcon-subgroup-toggle').addEventListener('click', () => togglePatternGroup(_compK));
              { const _ptRemarkInp    = sh.querySelector('.subcon-remark-input');
                const _ptRemarkToggle = sh.querySelector('.subcon-remark-toggle');
                if (_ptRemarkInp) {
                  _ptRemarkInp.addEventListener('input', () => {
                    const t = _ptRemarkInp.value;
                    if (t.trim()) {
                      const cur = _subconRemark[_rmKey] || { show: true };
                      cur.text = t;
                      _subconRemark[_rmKey] = cur;
                    } else {
                      delete _subconRemark[_rmKey];
                    }
                    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
                  });
                  _ptRemarkInp.addEventListener('click', e => e.stopPropagation());
                }
                if (_ptRemarkToggle) {
                  _ptRemarkToggle.addEventListener('click', e => {
                    e.stopPropagation();
                    const t = _ptRemarkInp ? _ptRemarkInp.value : '';
                    const cur = _subconRemark[_rmKey] || { text: t, show: true };
                    cur.show = !cur.show;
                    cur.text = t;
                    if (t.trim()) _subconRemark[_rmKey] = cur; else delete _subconRemark[_rmKey];
                    _ptRemarkToggle.classList.toggle('is-shown', cur.show);
                    _ptRemarkToggle.textContent = cur.show ? '📄 見積書に表示' : '🔒 非表示';
                    _ptRemarkToggle.title = cur.show ? 'クリックで見積書には表示しない（社内用）にする' : 'クリックで見積書にも表示する';
                    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
                  });
                }
              }
              { const gchk = sh.querySelector('.subcon-group-chk');
                gchk.addEventListener('click', e => e.stopPropagation());
                gchk.addEventListener('change', () => selectGroupRows(_svK, key, gchk.checked)); }
              sh.querySelector('.subcon-subgroup-rename').addEventListener('click', e => {
                e.stopPropagation();
                renamePatternGroup(_svK, key);
              });
              sh.querySelector('.subcon-subgroup-dup')?.addEventListener('click', e => {
                e.stopPropagation();
                duplicatePatternGroup(_svK, key);
              });
              sh.querySelector('.subcon-subgroup-excl').addEventListener('click', () => togglePatternExclude(_compK));
              sh.querySelector('.subcon-group-sort-btn').addEventListener('click', e => {
                e.stopPropagation();
                sortGroupByCategory(_svK, key);
              });
              sh.querySelector('.subcon-group-sort-name').addEventListener('click', e => {
                e.stopPropagation();
                sortGroupByName(_svK, key);
              });
              initPatternHeaderDrag(sh, _svK, key);
              tbody.insertBefore(sh, tr);
              curKey = key; curKind = kind; runOpen = true;
            }
          }
        });
        closeRun(null);   // 末尾グループを締める
        // 見出しの省略（Industry の見た目用。DOM は残し、CSS で隠す）：サブコンのパターンが「パターンなし」1つだけなら、そのパターン見出しを隠す。
        // 折りたたみ・除外中は隠さない（隠すと展開・含める操作の入口が無くなるため）
        const _ptHdrs = new Map();
        tbody.querySelectorAll('tr.subcon-subgroup-header.is-pattern').forEach(h => {
          const k = h.dataset.svKey || '';
          if (!_ptHdrs.has(k)) _ptHdrs.set(k, []);
          _ptHdrs.get(k).push(h);
        });
        _ptHdrs.forEach((hs, k) => {
          const h = hs[0], comp = k + '\x00' + _PT_UNSET;
          if (hs.length === 1 && h.dataset.ptKey === _PT_UNSET && !_collapsedPatterns.has(comp) && !_excludedPatterns.has(comp)) h.classList.add('is-pt-solo');
        });
      })();

      _insertCatHeaders();   // Industry テーマのときだけ、カテゴリ見出し（L2）を挟む

      // 全行の折りたたみ・除外状態を適用（小計・リマーク行を含む）
      _applyGroupStates();
      _updateGroupSums();
      _syncGroupSelectChecks();
      if (typeof refreshMergeBadges === 'function') refreshMergeBadges();
      window.refreshAllRowSvChips();   // サブコン見出しの「サブコン未登録」の印・明細行の「サブコン詳細」
    } finally {
      _inGroupRender = false;
      try { updateFrameHint(); } catch (e) {}
      // DOM 再構築後にスクロール位置を復元（パターン変更時のページトップへの強制移動を防ぐ）
      // 比較のために window.scrollY を読み直すと再び強制レイアウトが走るため、
      // スクロールしている場合だけ無条件に戻す（0 のときは何もしない＝初回読込は無コスト）
      if (_savedScrollY) window.scrollTo({ top: _savedScrollY, behavior: 'instant' });
      // 右サマリ「要約」のテーブル内ジャンプリンクをグループ構成に追従させる
      if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
      // 👷 サブコンタブ「現案件」ペインを更新
      if (typeof window.renderCurrentQuoteSubconPanel === 'function') window.renderCurrentQuoteSubconPanel();
    }
  }

  // ---- グループ（サブコンブロック）のドラッグ並べ替え ----
  // グループヘッダーのグリップを掴んでドラッグし、別グループのヘッダー上にドロップすると、
  // 掴んだグループの配下行（データ行＋付随する社内メモ/備考/小計行）をブロックごと移動する。
  function initGroupHeaderDrag(hdr, key) {
    // ネイティブ D&D は使わない（constants.js の startPointerDrag を参照）
    hdr.setAttribute('draggable', 'false');
    const clearMarks = () => document.querySelectorAll('#tableBody .subcon-group-header')
      .forEach(h => h.classList.remove('grp-drop-before', 'grp-drop-after'));

    const grip = hdr.querySelector('.subcon-group-grip');
    if (!grip) return;
    grip.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();          // 行ドラッグの委譲ハンドラと二重起動しない
      let dropTarget = null;        // { key, after }
      window.startPointerDrag(e, {
        onStart() {
          _draggingGroupKey = key;
          hdr.classList.add('grp-dragging');
        },
        onMove(x, y) {
          window.pointerDragAutoScroll(y);
          clearMarks();
          dropTarget = null;
          const el = document.elementFromPoint(x, y);
          const over = el && el.closest ? el.closest('#tableBody tr.subcon-group-header') : null;
          if (!over || over === hdr) return;
          const r = over.getBoundingClientRect();
          const after = y > r.top + r.height / 2;
          over.classList.add(after ? 'grp-drop-after' : 'grp-drop-before');
          dropTarget = { key: over.dataset.svKey, after };
        },
        onDrop() {
          if (dropTarget && dropTarget.key != null && dropTarget.key !== key) {
            moveSubconGroupBlock(key, dropTarget.key, dropTarget.after);
          }
        },
        onEnd() {
          _draggingGroupKey = null;
          hdr.classList.remove('grp-dragging');
          clearMarks();
        },
      });
    });
  }

  // srcKey のグループブロックを targetKey の前／後ろへ移動して再描画する
  function moveSubconGroupBlock(srcKey, targetKey, placeAfter) {
    const tbody = document.getElementById('tableBody');
    if (!tbody || srcKey === targetKey) return;
    _inGroupRender = true;
    try {
      // 仮想行（ヘッダー・小計）を一旦除去して実行行ブロックのみで並べ替える
      tbody.querySelectorAll('[data-virtual]').forEach(r => r.remove());

      // ブロック化：データ行＋直後の付随行（社内メモ/備考/手動小計）を1単位に
      const blocks = [];
      const leading = [];
      let cur = null;
      Array.from(tbody.children).forEach(tr => {
        if (!tr.dataset.type) {
          const k = subconNormKey(_rowSubcon(tr) ?? '') || _UNSET_KEY;
          cur = { key: k, rows: [tr] };
          blocks.push(cur);
        } else if (cur) {
          cur.rows.push(tr);
        } else {
          leading.push(tr);
        }
      });

      // 現在のグループ出現順
      const keyOrder = [];
      blocks.forEach(b => { if (!keyOrder.includes(b.key)) keyOrder.push(b.key); });
      const without = keyOrder.filter(k => k !== srcKey);
      const ti = without.indexOf(targetKey);
      if (ti < 0) { return; }   // 対象が見つからなければ何もしない（finally で復帰）
      without.splice(placeAfter ? ti + 1 : ti, 0, srcKey);

      // 新しい順でブロックを再配置
      const byKey = Object.create(null);
      blocks.forEach(b => { (byKey[b.key] || (byKey[b.key] = [])).push(b); });
      const frag = document.createDocumentFragment();
      leading.forEach(tr => frag.appendChild(tr));
      without.forEach(k => (byKey[k] || []).forEach(b => b.rows.forEach(tr => frag.appendChild(tr))));
      tbody.appendChild(frag);
    } finally {
      _inGroupRender = false;
    }
    renderSubconGroups();   // ヘッダー・小計を新しい順で再生成
    if (typeof updateTotals === 'function') updateTotals();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }

  // ---- パターン（サブコン内の入れ子ブロック）のドラッグ並べ替え ----
  // パターン見出しのグリップを掴んでドラッグし、同じサブコン内の別パターン見出し上に
  // ドロップすると、掴んだパターンの配下行をブロックごと移動する。
  // サブコンをまたぐドロップは対象外（サブコン間の移動は行のサブコン欄を変える別操作のため）。
  function initPatternHeaderDrag(sh, svKey, ptKey) {
    sh.setAttribute('draggable', 'false');
    const clearMarks = () => document.querySelectorAll('#tableBody .subcon-subgroup-header.is-pattern')
      .forEach(h => h.classList.remove('grp-drop-before', 'grp-drop-after'));

    const grip = sh.querySelector('.subcon-subgroup-grip');
    if (!grip) return;
    grip.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();          // 行ドラッグ・サブコングループドラッグと二重起動しない
      let dropTarget = null;        // { key, after }
      window.startPointerDrag(e, {
        onStart() {
          _draggingPatternKey = ptKey;
          sh.classList.add('grp-dragging');
        },
        onMove(x, y) {
          window.pointerDragAutoScroll(y);
          clearMarks();
          dropTarget = null;
          const el = document.elementFromPoint(x, y);
          const over = el && el.closest ? el.closest('#tableBody tr.subcon-subgroup-header.is-pattern') : null;
          if (!over || over === sh || over.dataset.svKey !== svKey) return;   // 別サブコンへは移動不可
          const r = over.getBoundingClientRect();
          const after = y > r.top + r.height / 2;
          over.classList.add(after ? 'grp-drop-after' : 'grp-drop-before');
          dropTarget = { key: over.dataset.ptKey, after };
        },
        onDrop() {
          if (dropTarget && dropTarget.key != null && dropTarget.key !== ptKey) {
            movePatternGroupBlock(svKey, ptKey, dropTarget.key, dropTarget.after);
          }
        },
        onEnd() {
          _draggingPatternKey = null;
          sh.classList.remove('grp-dragging');
          clearMarks();
        },
      });
    });
  }

  // svKey サブコン内で、srcPtKey のパターンブロックを targetPtKey の前／後ろへ移動して再描画する。
  // サブコンの並び・他サブコンの行順は一切変えない（renderSubconGroups により同一サブコンの
  // ブロックは常に連続しているため、その連続範囲だけを新しい順で差し替える）。
  function movePatternGroupBlock(svKey, srcPtKey, targetPtKey, placeAfter) {
    const tbody = document.getElementById('tableBody');
    if (!tbody || srcPtKey === targetPtKey) return;
    _inGroupRender = true;
    try {
      tbody.querySelectorAll('[data-virtual]').forEach(r => r.remove());

      const blocks = [];
      const leading = [];
      let cur = null;
      Array.from(tbody.children).forEach(tr => {
        if (!tr.dataset.type) {
          const k = subconNormKey(_rowSubcon(tr) ?? '') || _UNSET_KEY;
          cur = { svKey: k, ptKey: _rowInnerKey(tr) || '', rows: [tr] };
          blocks.push(cur);
        } else if (cur) {
          cur.rows.push(tr);
        } else {
          leading.push(tr);
        }
      });

      // 対象サブコンのブロック範囲（連続しているはず）を特定
      let start = -1, end = -1;
      blocks.forEach((b, i) => { if (b.svKey === svKey) { if (start < 0) start = i; end = i + 1; } });
      if (start < 0) return;
      const scoped = blocks.slice(start, end);

      const ptOrder = [];
      scoped.forEach(b => { if (!ptOrder.includes(b.ptKey)) ptOrder.push(b.ptKey); });
      if (!ptOrder.includes(srcPtKey) || !ptOrder.includes(targetPtKey)) return;
      const without = ptOrder.filter(k => k !== srcPtKey);
      const ti = without.indexOf(targetPtKey);
      if (ti < 0) return;
      without.splice(placeAfter ? ti + 1 : ti, 0, srcPtKey);

      const byPt = Object.create(null);
      scoped.forEach(b => { (byPt[b.ptKey] || (byPt[b.ptKey] = [])).push(b); });
      const newScoped = [];
      without.forEach(k => (byPt[k] || []).forEach(b => newScoped.push(b)));

      const newBlocks = blocks.slice(0, start).concat(newScoped, blocks.slice(end));

      const frag = document.createDocumentFragment();
      leading.forEach(tr => frag.appendChild(tr));
      newBlocks.forEach(b => b.rows.forEach(tr => frag.appendChild(tr)));
      tbody.appendChild(frag);
    } finally {
      _inGroupRender = false;
    }
    renderSubconGroups();   // ヘッダー・小計を新しい順で再生成
    if (typeof updateTotals === 'function') updateTotals();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }

  // ---- カテゴリ見出し（Industry テーマ限定・表示専用の仮想行） ----
  // 3階層表示（サブコン › パターン › カテゴリ › 明細）の L2。現在の行順のまま、カテゴリが変わる所で見出しを挟む
  // （行順は変えない。同じカテゴリが離れて複数回出れば、そのつど見出しを出す）。
  // テーマが「現行」のときは何も挿入しない＝従来どおりの表。保存・CSV/Excel/PDF/メール出力には含まれない（data-virtual）。
  function _catLabelPlain(cat) {
    if (!cat) return '（カテゴリなし）';
    const o = (typeof getAllCategories === 'function' ? getAllCategories() : []).find(c => c.value === cat);
    const raw = o ? o.label : cat;
    return raw.replace(/^[^\p{L}\p{N}]+/u, '').trim() || raw;   // 先頭の絵文字を除く
  }
  function _insertCatHeaders() {
    if (!document.documentElement.classList.contains('theme-industry')) return;
    const tbody = document.getElementById('tableBody');
    if (!tbody) return;
    const runs = [];   // { before, sv, pt, cat, count }
    let sv = '', pt = '', last, cur = null;
    Array.from(tbody.children).forEach(tr => {
      if (tr.dataset.virtual) {
        if (tr.dataset.ptSum || tr.dataset.subSum) { last = undefined; return; }
        if (tr.dataset.subGroup) { pt = tr.dataset.ptKey || ''; last = undefined; return; }
        sv = tr.dataset.svKey || ''; pt = ''; last = undefined; return;   // サブコンのグループ見出し
      }
      if (tr.dataset.type) return;                       // 小計・リマーク・社内メモ行は明細に付随
      const cat = document.getElementById('cat-' + tr.id.replace('row-', ''))?.value || '';
      if (cat !== last) { cur = { before: tr, sv, pt, cat, count: 0 }; runs.push(cur); last = cat; }
      cur.count++;
    });
    // 見出しの省略：パターン（サブコン × パターン）のカテゴリが 1 つだけなら、カテゴリ見出しを隠し、名前をパターン見出しの右に出す
    // （折りたたみ中は隠さない＝展開の入口を残す）。DOM は残し、CSS（Industry）で隠す
    const _runsPer = {};
    runs.forEach(r => { const k = r.sv + '\x00' + r.pt; _runsPer[k] = (_runsPer[k] || 0) + 1; });
    const _ptHdrOf = {};
    tbody.querySelectorAll('tr.subcon-subgroup-header.is-pattern').forEach(h => { _ptHdrOf[(h.dataset.svKey || '') + '\x00' + (h.dataset.ptKey || '')] = h; });
    runs.forEach(r => {
      const hr = document.createElement('tr');
      hr.dataset.virtual = '1';
      hr.dataset.catHeader = '1';
      hr.dataset.svKey = r.sv;
      hr.dataset.ptKey = r.pt;
      hr.dataset.catKey = r.cat;
      hr.className = 'subcon-cat-header';
      hr.innerHTML =
        `<td colspan="10" class="subcon-cat-cell"><div class="subcon-cat-inner">` +
        `<button type="button" class="subcon-cat-toggle" title="折りたたみ/展開">▼</button>` +
        `<span class="subcon-cat-label">${_escHdr(_catLabelPlain(r.cat))}</span>` +
        `<span class="subcon-cat-count">${r.count} 行</span>` +
        `<span class="subcon-cat-sum"></span>` +
        `</div></td>`;
      const ck = r.sv + '\x00' + r.pt + '\x00' + r.cat;
      const _pk = r.sv + '\x00' + r.pt;
      if (_runsPer[_pk] === 1 && !_collapsedCats.has(ck) && _ptHdrOf[_pk]) {
        hr.classList.add('is-cat-solo');
        const leg = _ptHdrOf[_pk].querySelector('.subcon-subgroup-leg');
        if (leg && !_ptHdrOf[_pk].querySelector('.pt-cat-inline')) {
          const sp = document.createElement('span');
          sp.className = 'pt-cat-inline';
          sp.textContent = _catLabelPlain(r.cat) + '（' + r.count + ' 行）';
          leg.insertAdjacentElement('afterend', sp);
        }
      }
      hr.querySelector('.subcon-cat-toggle').addEventListener('click', e => {
        e.stopPropagation();
        if (_collapsedCats.has(ck)) _collapsedCats.delete(ck); else _collapsedCats.add(ck);
        _applyGroupStates();
        if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
      });
      tbody.insertBefore(hr, r.before);
    });
  }
  // カテゴリを変えたとき、Industry テーマならカテゴリ見出しを引き直す（まとめて 1 回）
  let _catHdrTimer = null;
  function _scheduleCatHeaderRefresh() {
    if (!document.documentElement.classList.contains('theme-industry') || _catHdrTimer) return;
    _catHdrTimer = setTimeout(() => { _catHdrTimer = null; if (typeof renderSubconGroups === 'function') renderSubconGroups(); }, 0);
  }

  // 各サブコングループヘッダーに、その配下データ行の請求小計合計（¥）を表示する。
  // DOM 順に走査し、仮想ヘッダーごとに直後のデータ行の billing 小計（bq×bp）を集計。
  // 非 JPY 行は toJPY があれば換算して合算（無ければ素の値）。
  function _updateGroupSums() {
    const tbody = document.getElementById('tableBody');
    if (!tbody) return;
    // サブコン小計（外側）とパターン小計（内側）の2階層を同時集計する
    let scSumEl = null, scSubRow = null, scSell = 0, scCost = 0, scMixed = false, scHi = 0;
    let ptSell = 0, ptCost = 0, ptMixed = false, ptHi = 0;
    // 幅（売単価〜上限）のある行の上限ぶんの上乗せ（hi）。売値の小計は「下限〜上限」で示す（粗利率も同様）
    const rgYen = (lo, hi, mark) => (Math.round(hi) !== Math.round(lo) ? '¥' + fmt(Math.round(lo)) + '〜¥' + fmt(Math.round(hi)) : '¥' + fmt(Math.round(lo))) + mark;
    const writeSub = (row, sell, cost, mixed, hi) => {
      const mark = mixed ? '※' : '';
      const ttl = mixed ? '複数通貨を JPY 換算して合算（FX パネルのレート使用）' : '';
      const cEl = row.querySelector('.subcon-subtotal-cost');
      const sEl = row.querySelector('.subcon-subtotal-sum');
      const mEl = row.querySelector('.subcon-subtotal-margin');
      if (cEl) { cEl.textContent = '¥' + fmt(Math.round(cost)) + mark; cEl.title = ttl; }
      if (sEl) { sEl.textContent = rgYen(sell, sell + (hi || 0), mark); _wbrRange(sEl); sEl.title = ttl; }
      if (mEl) {
        if (Math.round(sell) > 0) {
          const m = (sell - cost) / sell * 100;
          const mHi = (hi && Math.round(hi) > 0) ? (sell + hi - cost) / (sell + hi) * 100 : m;
          mEl.textContent = (hi && mHi.toFixed(1) !== m.toFixed(1)) ? m.toFixed(1) + '〜' + mHi.toFixed(1) + '%' : m.toFixed(1) + '%';
          mEl.classList.toggle('is-neg', m < 0);
        } else { mEl.textContent = '—'; mEl.classList.remove('is-neg'); }
      }
    };
    const flushSc = () => {
      const ttl = scMixed ? '複数通貨を JPY 換算して合算（FX パネルのレート使用）' : '';
      if (scSumEl) { const s = Math.round(scSell); scSumEl.textContent = s ? rgYen(scSell, scSell + scHi, scMixed ? '※' : '') : ''; _wbrRange(scSumEl); scSumEl.title = ttl; }
      if (scSumEl) { const cm = scSumEl.parentNode && scSumEl.parentNode.querySelector('.subcon-group-cm'); if (cm) { const sl = Math.round(scSell), t = sl ? '仕入 ¥' + fmt(Math.round(scCost)) + '・粗利 ' + ((scSell - scCost) / scSell * 100).toFixed(1) + '%' + (scMixed ? '※' : '') : ''; if (cm.textContent !== t) cm.textContent = t; } }
      if (scSubRow) writeSub(scSubRow, scSell, scCost, scMixed, scHi);
    };
    const resetPt = () => { ptSell = 0; ptCost = 0; ptMixed = false; ptHi = 0; };
    // カテゴリ見出し（Industry テーマ）の売値小計
    let catSumEl = null, catSell = 0, catMixed = false, catHi = 0;
    const flushCat = () => {
      if (catSumEl) {
        const s = Math.round(catSell);
        catSumEl.textContent = s ? rgYen(catSell, catSell + catHi, catMixed ? '※' : '') : '';
        _wbrRange(catSumEl);
        catSumEl.title = catMixed ? '複数通貨を JPY 換算して合算（FX パネルのレート使用）' : '';
      }
      catSumEl = null; catSell = 0; catMixed = false; catHi = 0;
    };
    Array.from(tbody.querySelectorAll('tr')).forEach(tr => {
      if (tr.dataset.catHeader) { flushCat(); catSumEl = tr.querySelector('.subcon-cat-sum'); return; }
      if (tr.dataset.ptSum || tr.dataset.subSum || tr.dataset.subGroup || tr.dataset.virtual) flushCat();
      if (tr.dataset.ptSum) {                // パターン小計行：内側累計を書き込み、内側だけリセット
        writeSub(tr, ptSell, ptCost, ptMixed, ptHi);
        resetPt();
        return;
      }
      if (tr.dataset.subGroup) { resetPt(); return; }  // 内側グループ見出し：内側累計を開始（透過）
      if (tr.dataset.subSum) {               // サブコン小計行
        scSubRow = tr; flushSc(); return;
      }
      if (tr.dataset.virtual) {              // サブコングループ見出し
        flushSc();
        scSumEl = tr.querySelector('.subcon-group-sum');
        scSubRow = null; scSell = 0; scCost = 0; scMixed = false; scHi = 0; resetPt();
        return;
      }
      if (tr.dataset.type) return;           // 小計・リマーク・社内メモ行は除外
      if (tr.dataset.hideQuote === '1') return;
      if (tr.dataset.outRange === '1') return;
      if (tr.dataset.actual === '1') return;
      if (tr.dataset.profitShare === '1') return;   // PROFIT SHARE は客先小計から除外
      if (tr.dataset.cond === '1') return;          // 都度請求は客先小計から除外
      if (tr.dataset.refInfo === '1') return;       // 参考情報は客先小計から除外
      const id = tr.id?.replace('row-', '');
      if (!id || !scSumEl) return;
      const bq = val(`bq-${id}`) || val(`pq-${id}`) || 0;
      const bp = val(`bp-${id}`) || 0;
      const pp = val(`pp-${id}`) || 0;
      const pq = val(`pq-${id}`) || bq;   // 仕入数量（calc/総合計と同じく仕入は pq × pp）
      let sell = applyRowMin(bq * bp, id, 'sell'), cost = applyRowMin(pq * pp, id, 'cost');
      const bc = document.getElementById(`bc-${id}`)?.value || 'JPY';
      const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
      let mixed = false;
      if (bc !== 'JPY') { mixed = true; if (typeof toJPY === 'function') sell = toJPY(sell, bc); }
      if (pc !== 'JPY') { mixed = true; if (typeof toJPY === 'function') cost = toJPY(cost, pc); }
      // 幅（売単価〜上限）：上限との差（円換算）を別に積む
      let hiX = 0;
      { const rgG = rowRangeAmt(bq, bp, val(`bphi-${id}`), document.getElementById(`bpmin-${id}`)?.value);
        if (rgG) { hiX = rgG.hi - applyRowMin(bq * bp, id, 'sell'); if (bc !== 'JPY' && typeof toJPY === 'function') hiX = toJPY(rgG.hi, bc) - toJPY(applyRowMin(bq * bp, id, 'sell'), bc); } }
      scSell += sell; scCost += cost; scHi += hiX; if (mixed) scMixed = true;
      if (catSumEl) { catSell += sell; catHi += hiX; if (mixed) catMixed = true; }
      ptSell += sell; ptCost += cost; ptHi += hiX; if (mixed) ptMixed = true;
    });
    flushCat();
    flushSc();
    if (typeof window.gbSync === 'function') window.gbSync();   // 見出しの金額のまとまり（Design 43・新画面）を写す
  }

  function _escHdr(s) {
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
  function _escAttr(s) {
    return s.replace(/&/g,'&amp;').replace(/"/g,'&quot;');
  }

  // 指定サブコングループの末尾に行を追加
  function addRowToSubconGroup(sv, pt) {
    const tbody = document.getElementById('tableBody');
    const realRows = Array.from(tbody.querySelectorAll('tr:not([data-virtual])'))
      .filter(tr => !tr.dataset.type);
    // pt 指定あり → パターン末尾（sv + pt 両方一致する最後の行）
    // pt 指定なし → サブコン末尾（sv 一致する最後の行）
    // pt がパターン未設定のグループ（_PT_UNSET）→ パターン欄が空の行の末尾に、パターン欄は空のまま
    const targetKey = subconNormKey(sv);
    const unsetPt = pt === _PT_UNSET;
    if (unsetPt) pt = '';
    let lastInGroup = null;
    realRows.forEach(tr => {
      const rowSv = _rowSubcon(tr) ?? '';
      if (subconNormKey(rowSv) !== targetKey) return;
      if (pt || unsetPt) {
        const rowPt = tr.querySelector('[data-field="pt"]')?.value || '';
        if (rowPt !== pt) return;
      }
      lastInGroup = tr;
    });
    let newId;
    if (lastInGroup) {
      newId = addRowAfter(lastInGroup.id.replace('row-', ''));
    } else {
      addRow();
      const all = Array.from(tbody.querySelectorAll('tr:not([data-virtual])')).filter(tr => !tr.dataset.type);
      newId = all.length ? all[all.length - 1].id.replace('row-', '') : null;
    }
    if (newId) {
      if (sv) {
        const svEl = document.getElementById(`sv-${newId}`);
        if (svEl) svEl.value = sv;
      }
      // pt は常に明示設定（addRowAfter が直前行の pt を継承するため、
      // サブコンレベル追加（pt=''）では継承値をクリアする）
      const ptEl = document.getElementById(`pt-${newId}`);
      if (ptEl) ptEl.value = pt || '';
    }
    renderSubconGroups();
    setTimeout(() => document.getElementById(`nm-${newId}`)?.focus(), 40);
    return newId;
  }
  // ===== サブコンの「枠」を先につくる（その中へ明細を入れ子で入力する流れ） =====
  // サブコン別グループは明細行のサブコン欄から作られる仮想の見出しなので、枠＝最初の 1 行にサブコン名を入れたもの。
  // 未入力で空の行（サブコン・品名・金額が空）があればそれを使い、無ければ新しい行を作る。
  // すでに同名のサブコンがあるときは、そのグループの末尾へ明細行を足す。
  function _isBlankRow(tr) {
    const id = tr.id.replace('row-', '');
    const g = f => (document.getElementById(`${f}-${id}`)?.value || '').trim();
    return !g('sv') && !g('nm') && !(parseFloat(g('pp')) || 0) && !(parseFloat(g('bp')) || 0) && !g('pt');
  }
  // opts.cat＝新しくつくった行に入れるカテゴリ（ルートのサブコンから足すとき。カテゴリが空の行だけ）
  function addSubconFrame(name, opts) {
    const sv = String(name || '').trim();
    if (!sv) { if (typeof quoteShowToast === 'function') quoteShowToast('サブコン名を入力してください', 'warn'); return null; }
    const tbody = document.getElementById('tableBody');
    const real = Array.from(tbody.querySelectorAll('tr:not([data-virtual])')).filter(tr => !tr.dataset.type);
    const exists = real.some(tr => subconNormKey(_rowSubcon(tr) ?? '') === subconNormKey(sv));
    const blank = exists ? null : real.find(_isBlankRow);
    // 空の行を使うときはカテゴリが空のときだけ、新しくつくった行（直前の行のカテゴリを引き継いでいる）は入れ替える
    const setCat = (id, force) => {
      const cat = opts && opts.cat, el = id && document.getElementById(`cat-${id}`);
      if (!cat || !el || (el.value && !force) || ![...el.options].some(o => o.value === cat)) return;
      el.value = cat; if (typeof onCatChange === 'function') onCatChange(id);
    };
    if (blank) {
      const id = blank.id.replace('row-', '');
      const svEl = document.getElementById(`sv-${id}`);
      if (svEl) { svEl.value = sv; svEl.dispatchEvent(new Event('change', { bubbles: true })); }
      if (!exists) setCat(id);
      renderSubconGroups();
      setTimeout(() => document.getElementById(`nm-${id}`)?.focus(), 40);
      return id;
    }
    const nid = addRowToSubconGroup(sv, '');
    if (!exists && nid) { setCat(nid, true); renderSubconGroups(); }
    return nid || true;
  }
  // ② ルートで入力したサブコン（conditions.js routeSubcons）のうち、表にまだ枠が無いもの／あるもの
  function _routeSvState() {
    const list = (typeof window.routeSubcons === 'function') ? window.routeSubcons() : [];
    const have = new Set(_realRows().map(tr => subconNormKey(_rowSubcon(tr) ?? '')).filter(Boolean));
    return list.map(x => Object.assign({}, x, { added: have.has(subconNormKey(x.name)) }));
  }
  // 候補のボタン群（明細が無いときの案内と「＋ サブコンを追加」の吹き出しで共用）
  const _sfEsc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function _routeSvHtml() {
    const st = _routeSvState();
    if (!st.length) return '';
    const left = st.filter(x => !x.added && x.rst !== 'ng');
    const RST = { cand: ['検討中', '採用していない航路のサブコン'], ng: ['使用不可', '「使用不可」にした航路のサブコン'] };
    return '<div class="sf-rt"><div class="sf-rt-h">ルートで入力したサブコンから選ぶ' +
      (left.length >= 2 ? `<button type="button" class="sf-rt-all">ルートのサブコンをすべて追加（${left.length}社）</button>` : '') + '</div>' +
      '<div class="sf-rt-list">' + st.map((x, i) =>
        `<button type="button" class="sf-rt-chip${x.added ? ' is-added' : ''}" data-i="${i}"${x.added ? ' disabled title="すでに表に枠があります"' : ` title="「${_sfEsc(x.name)}」の枠をつくる"`}>` +
        `<span class="sf-rt-side sf-rt-${x.side}">${x.sideLabel}</span><span class="sf-rt-name">${_sfEsc(x.name)}</span>` +
        (RST[x.rst] ? `<span class="sf-rt-st sf-rt-st-${x.rst}" title="${RST[x.rst][1]}">${RST[x.rst][0]}</span>` : '') +
        (x.added ? '<span class="sf-rt-ok">✓ 追加済み</span>' : '<span class="sf-rt-plus">＋</span>') + '</button>').join('') +
      '</div></div>';
  }
  function _wireRouteSv(root, after) {
    const st = _routeSvState();
    root.querySelectorAll('.sf-rt-chip:not(.is-added)').forEach(b => b.addEventListener('click', () => {
      const x = st[+b.dataset.i]; if (!x) return;
      if (after) after();
      addSubconFrame(x.name, { cat: x.cat });
    }));
    const all = root.querySelector('.sf-rt-all');
    if (all) all.addEventListener('click', () => {
      const left = st.filter(x => !x.added && x.rst !== 'ng');   // 使用不可の航路のサブコンは「すべて追加」に入れない（1 社ずつなら追加できる）
      if (after) after();
      let first = null;
      left.forEach(x => { const id = addSubconFrame(x.name, { cat: x.cat }); if (!first && id && id !== true) first = id; });
      if (first) setTimeout(() => document.getElementById(`nm-${first}`)?.focus(), 60);
      if (typeof quoteShowToast === 'function') quoteShowToast(`✅ ルートのサブコン ${left.length} 社の枠をつくりました`, 'success');
    });
  }
  // 「＋ サブコンを追加」：名前の入力（サブコンのマスター候補つき）を小さな吹き出しで出す
  function openAddSubconFrame(anchor) {
    document.getElementById('sfPop')?.remove();
    const pop = document.createElement('div');
    pop.id = 'sfPop'; pop.className = 'sf-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'サブコンを追加');
    pop.innerHTML =
      '<div class="sf-pop-t">サブコンを追加</div>' +
      '<div class="sf-pop-d">先にサブコン（費用の取引先）の枠をつくり、その中に明細（運賃・THCなど）を入力します。</div>' +
      '<div class="sf-pop-row"><input type="text" class="sf-pop-in" list="svSuggestions" autocomplete="off" maxlength="40" placeholder="サブコン名（例：○○運輸）">' +
      '<button type="button" class="sf-pop-ok">追加</button></div>' +
      _routeSvHtml() +
      (typeof window.dsPopHtml === 'function' ? window.dsPopHtml() : '') +   // 仕向地でよく使ったサブコン（dest-subcon.js）
      '<button type="button" class="sf-pop-none">サブコンを決めずに明細を追加</button>';
    document.body.appendChild(pop);
    const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 24, bottom: 120 };
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + 'px';
    { // ボタンの下に出す。下に入りきらなければ上へ、それでも収まらなければ画面内に寄せる
      const h = pop.offsetHeight, vh = window.innerHeight;
      let top = r.bottom + 6;
      if (top + h > vh - 8) top = (r.top - h - 6 >= 8) ? r.top - h - 6 : Math.max(8, vh - h - 8);
      pop.style.top = top + 'px';
    }
    const inp = pop.querySelector('.sf-pop-in');
    const close = () => { pop.remove(); document.removeEventListener('pointerdown', onOut, true); document.removeEventListener('keydown', onKey, true); };
    const ok = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } close(); addSubconFrame(v); };
    const onOut = e => { if (!pop.contains(e.target) && e.target !== anchor && !(anchor && anchor.contains && anchor.contains(e.target))) close(); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    pop.querySelector('.sf-pop-ok').addEventListener('click', ok);
    pop.querySelector('.sf-pop-none').addEventListener('click', () => { close(); addRowWithoutSubcon(); });
    _wireRouteSv(pop, close);
    if (typeof window.dsWirePop === 'function') window.dsWirePop(pop, close);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ok(); } });
    setTimeout(() => { document.addEventListener('pointerdown', onOut, true); document.addEventListener('keydown', onKey, true); }, 0);
    inp.focus();
  }
  // 明細がまだ 1 行も無い（＝最初の空の 1 行だけ）の間は、空の行と「（サブコン未設定）」の見出しを出さず、
  // 表の位置に案内（［＋ サブコンを追加］／サブコンを決めずに明細を追加）を 1 つだけ出す。
  // 「サブコンを決めずに明細を追加」を選んだら、その空の行に印（data-sf-show）を付けて表示する。
  function _realRows() {
    return Array.from(document.querySelectorAll('#tableBody tr:not([data-virtual])')).filter(tr => !tr.dataset.type);
  }
  // 自動テスト（navigator.webdriver）では、最初の空の行へ直接入力する既存の試験のため従来どおり行を出す
  // （localStorage 'fwd.sfEmpty'='1' で有効にして試験する。新画面の既定と同じ扱い）
  function _sfEmptyOn() {
    try { if (navigator.webdriver) return localStorage.getItem('fwd.sfEmpty') === '1'; } catch (e) {}
    return true;
  }
  function _isEmptyTable() {
    if (!_sfEmptyOn()) return false;
    const tb = document.getElementById('tableBody'); if (!tb) return false;
    if (tb.querySelector('tr[data-type]')) return false;               // 小計行・リマーク行がある
    const real = _realRows();
    if (real.length > 1) return false;
    if (real.length === 1 && (!_isBlankRow(real[0]) || real[0].dataset.sfShow)) return false;
    if (tb.contains(document.activeElement)) return false;            // 入力中の行は隠さない
    return true;
  }
  // 「サブコンを決めずに明細を追加」：空の行があればそれを出す（無ければ 1 行足す）
  function addRowWithoutSubcon() {
    let tr = _isEmptyTable() ? _realRows()[0] : null;
    if (!tr) {
      addRow();   // addRow は末尾行のサブコンを引き継ぐので、サブコン未設定に戻す
      const all = _realRows(); tr = all[all.length - 1];
      const id0 = tr && tr.id.replace('row-', '');
      const svEl = id0 && document.getElementById(`sv-${id0}`); if (svEl) svEl.value = '';
    }
    if (!tr) return null;
    tr.dataset.sfShow = '1';
    renderSubconGroups();
    const id = tr.id.replace('row-', '');
    setTimeout(() => document.getElementById(`nm-${id}`)?.focus(), 40);
    if (document.body.classList.contains('mc-on') && window.mcSheetOpen) setTimeout(() => window.mcSheetOpen(tr.id), 60);
    return id;
  }
  function updateFrameHint() {
    const wrap = document.getElementById('tableWrap'); if (!wrap) return;
    let h = document.getElementById('sfHint');
    const empty = _isEmptyTable();
    wrap.classList.toggle('sf-empty', empty);
    if (!empty) { if (h) h.hidden = true; return; }
    if (!h) {
      h = document.createElement('div'); h.id = 'sfHint'; h.className = 'sf-hint sf-empty-card';
      const sw = document.getElementById('mcHost') || document.getElementById('tableScrollWrap');
      if (sw && sw.parentNode) sw.parentNode.insertBefore(h, sw); else wrap.appendChild(h);
    }
    // ルートのサブコンは開くたびに入力が変わり得るので、出すたびに描き直す
    h.innerHTML = '<div class="sf-e-t">まだ明細がありません</div>' +
      '<div class="sf-e-d"><b>① サブコン（費用の取引先）を追加</b>して枠をつくり、<b>② その枠の中に明細（運賃・THC など）を入力</b>します。</div>' +
      _routeSvHtml() +
      '<button type="button" class="sf-hint-btn">＋ サブコンを追加</button>' +
      '<button type="button" class="sf-e-none">サブコンを決めずに明細を追加</button>';
    h.querySelector('.sf-hint-btn').addEventListener('click', e => openAddSubconFrame(e.currentTarget));
    h.querySelector('.sf-e-none').addEventListener('click', () => addRowWithoutSubcon());
    _wireRouteSv(h);
    h.hidden = false;
  }
  window.addSubconFrame = addSubconFrame;
  window.openAddSubconFrame = openAddSubconFrame;
  window.updateFrameHint = updateFrameHint;
  window.addRowWithoutSubcon = addRowWithoutSubcon;
  // 明細行を別ブランチ（サブコン/パターン）末尾へコピー（元行は残す）。newId を返す
  function copyRowToSubconGroup(srcRowId, sv, pt) {
    const sid = String(srcRowId).replace('row-', '');
    if (!document.getElementById(`row-${sid}`)) return null;
    const tbody = document.getElementById('tableBody');
    const realRows = Array.from(tbody.querySelectorAll('tr:not([data-virtual])'))
      .filter(tr => !tr.dataset.type);
    const targetKey = subconNormKey(sv);
    let lastInGroup = null;
    realRows.forEach(tr => {
      const rowSv = _rowSubcon(tr) ?? '';
      if (subconNormKey(rowSv) !== targetKey) return;
      if (pt) {
        const rowPt = tr.querySelector('[data-field="pt"]')?.value || '';
        if (rowPt !== pt) return;
      }
      lastInGroup = tr;
    });
    let newId;
    if (lastInGroup) {
      newId = addRowAfter(lastInGroup.id.replace('row-', ''));
    } else {
      addRow();
      const all = Array.from(tbody.querySelectorAll('tr:not([data-virtual])')).filter(tr => !tr.dataset.type);
      newId = all.length ? all[all.length - 1].id.replace('row-', '') : null;
    }
    if (!newId) return null;
    // 値フィールド＋行フラグ（実費/PROFIT SHARE/都度/0円確認）を複製。sv/pt はコピー先の値
    const COPY_VALS = ['cat','nm','pq','un','bq','pc','bc','pp','bp','mk','nt','vf','vt','ac','ps','co','ri','es','zc','ppmin','bpmin','ic'];
    COPY_VALS.forEach(f => {
      const s = document.getElementById(`${f}-${sid}`);
      const d = document.getElementById(`${f}-${newId}`);
      if (s && d) d.value = s.value;
    });
    const stx = document.getElementById(`tx-${sid}`);
    const dtx = document.getElementById(`tx-${newId}`);
    if (stx && dtx) dtx.checked = stx.checked;
    // マスター自動入力フラグ（un/nt）も引き継ぐ（duplicateRow と同じ考え方）。
    // これを怠ると、コピー先の単位欄には値が入っているのに「マスター由来の自動入力」
    // としては扱われず、コピー後に品名だけ別のマスター項目（例：20'→40'）へ変えても
    // 単位がそのマスターの値へ追従して更新されない不具合になる。
    const srcTrEl2 = document.getElementById(`row-${sid}`);
    const dstTrEl2 = document.getElementById(`row-${newId}`);
    if (srcTrEl2 && dstTrEl2) {
      if (srcTrEl2.dataset.unAuto === '1') dstTrEl2.dataset.unAuto = '1'; else delete dstTrEl2.dataset.unAuto;
      if (srcTrEl2.dataset.ntAuto === '1') dstTrEl2.dataset.ntAuto = '1'; else delete dstTrEl2.dataset.ntAuto;
    }
    const svEl = document.getElementById(`sv-${newId}`);
    if (svEl) svEl.value = sv || '';
    const ptEl = document.getElementById(`pt-${newId}`);
    if (ptEl) ptEl.value = pt || '';
    if (typeof toggleTax === 'function') toggleTax(newId);
    if (typeof checkUnfilled === 'function') checkUnfilled(newId);
    if (typeof onCatChange === 'function') onCatChange(newId);
    onPay(newId);
    renderSubconGroups();
    if (typeof updateTotals === 'function') updateTotals();
    return newId;
  }
  window.copyRowToSubconGroup = copyRowToSubconGroup;
  window.addRowToSubconGroup  = addRowToSubconGroup;
  window.toggleSubconGroup    = toggleSubconGroup;
  window.toggleSubconExclude  = toggleSubconExclude;
  // サブコン別小計の「客先用表示名」マップ（保存・復元・客先出力で参照）
  // ========== ブランチ別 申し送りメモ（進捗管理用） ==========
  // キー：`${subconNormKey}||${pt}`（サブコンレベルは pt=''）。
  // 保存データの groupNotes に永続化（gatherAllData / _applyQuoteData）。
  const _groupNotes = {};
  const _gnKey = (svKey, pt) => (svKey || '') + '||' + (pt || '');
  window.getSubconGroupNotes = () => Object.assign({}, _groupNotes);
  window.setSubconGroupNotes = (obj) => {
    Object.keys(_groupNotes).forEach(k => delete _groupNotes[k]);
    if (obj && typeof obj === 'object') {
      Object.keys(obj).forEach(k => {
        const v = obj[k];
        if (v && typeof v.text === 'string' && v.text.trim()) _groupNotes[k] = v;
      });
    }
  };
  window.getSubconGroupNote = (svKey, pt) => _groupNotes[_gnKey(svKey, pt)] || null;
  window.setSubconGroupNote = (svKey, pt, text) => {
    const k = _gnKey(svKey, pt);
    const t = (text || '').trim();
    if (t) {
      const u = (typeof window.quoteCloudUser === 'function' && window.quoteCloudUser()) || null;
      _groupNotes[k] = { text: t, ts: new Date().toISOString(), by: (u && u.email) || '' };
    } else {
      delete _groupNotes[k];
    }
  };

  window.getSubconAliases = () => Object.assign({}, _subconAlias);
  window.setSubconAliases = (obj) => {
    Object.keys(_subconAlias).forEach(k => delete _subconAlias[k]);
    if (obj && typeof obj === 'object') {
      // 旧プリセットは生の綴りでキー化されている場合があるため正規化キーへ寄せる（idempotent）
      Object.keys(obj).forEach(k => {
        if (!obj[k]) return;
        const nk = subconNormKey(k) || k;
        _subconAlias[nk] = obj[k];
      });
    }
  };

  window.getSubconRemarks = () => {
    const out = {};
    Object.keys(_subconRemark).forEach(k => {
      const v = _subconRemark[k];
      if (v && typeof v.text === 'string' && v.text.trim()) out[k] = { text: v.text, show: v.show !== false };
    });
    return out;
  };
  window.setSubconRemarks = (obj) => {
    Object.keys(_subconRemark).forEach(k => delete _subconRemark[k]);
    if (obj && typeof obj === 'object') {
      Object.keys(obj).forEach(k => {
        const v = obj[k];
        if (!v || typeof v.text !== 'string' || !v.text.trim()) return;
        // パターン単位キー（'svKey||ptKey'）は sv 側のみ正規化し直し、pt 側（生テキスト）は
        // そのまま保つ。subconNormKey を合成キー全体にかけると pt 部分の大文字・空白も
        // 変わってしまい実際のパターンキーと一致しなくなるため
        const sep = k.indexOf('||');
        const nk = sep === -1
          ? (subconNormKey(k) || k)
          : (subconNormKey(k.slice(0, sep)) || k.slice(0, sep)) + '||' + k.slice(sep + 2);
        _subconRemark[nk] = { text: v.text, show: v.show !== false };
      });
    }
  };

  // ========== 行クリップボード（任意位置貼り付け） ==========
  let _rowClipboard = [];

  function _gatherRowData(id) {
    const data = {};
    ['nm','pq','un','pp','mk','nt','sv','pt','zc','ac','ps','co','ri','es','vf','vt','cat','pc','bc','bp','ppmode','pprate','ppbase','uid','ppref','ppmin','bpmin','ic','cn','bphi','ins'].forEach(f => {
      const el = document.getElementById(`${f}-${id}`);
      if (el) data[f] = el.value;
    });
    data.tx = !!document.getElementById(`tx-${id}`)?.checked;
    return data;
  }

  function _pasteOneRow(data, insertBefore) {
    rowCount++;
    const newId = rowCount;
    const newTr = document.createElement('tr');
    newTr.id = `row-${newId}`;
    newTr.replaceChildren(buildRowHTML(newId, data.cat || '', data.pc || 'JPY', data.sv || ''));
    const tbody = document.getElementById('tableBody');
    if (insertBefore?.parentNode === tbody) {
      tbody.insertBefore(newTr, insertBefore);
    } else {
      tbody.appendChild(newTr);
    }
    ['nm','pq','un','pp','mk','nt','pt','zc','ac','ps','co','ri','es','vf','vt','ppmode','pprate','ppbase','ppref','ppmin','bpmin','ic','cn','bphi','ins'].forEach(f => {
      const el = document.getElementById(`${f}-${newId}`);
      if (el && data[f] !== undefined) el.value = data[f];
    });
    ['cat','pc','bc'].forEach(f => {
      const el = document.getElementById(`${f}-${newId}`);
      if (el && data[f] !== undefined) el.value = data[f];
    });
    // 売通貨独立モード（pc≠bc）を復元：onPay に上書きされないよう先に設定
    const _indep = data.bc !== undefined && data.pc !== undefined && data.bc !== data.pc;
    if (_indep) {
      newTr.dataset.bcIndep = '1';
      _setRowBcIndepUI(newId, true);
      const bpEl = document.getElementById(`bp-${newId}`);
      if (bpEl && data.bp !== undefined) { bpEl.dataset.base = data.bp; bpEl.value = data.bp; }
      _updateBpBaseHint(newId);
    }
    initDrag(newTr);
    onCatChange(newId);
    if (data.tx) toggleTax(newId);
    checkUnfilled(newId);
    onPay(newId);
    if (_indep && typeof calc === 'function') calc(newId);
    if (data.ppmode === 'pct') {
      _setPctModeUI(newId, true);
      _populatePprefSelect(newId);
      _calcPct(newId);
    } else if (data.ppmode === 'sell') {
      _setSellModeUI(newId, true);
      _calcFromSell(newId);
    }
    return newId;
  }

  function _syncClipboardUI() {
    const count = _rowClipboard.length;
    const ind = document.getElementById('clipboardIndicator');
    if (ind) {
      ind.hidden = count === 0;
      const cnt = document.getElementById('clipIndicatorCount');
      if (cnt) cnt.textContent = count;
    }
    const pasteBtn = document.getElementById('btnPasteClipboard');
    if (pasteBtn) pasteBtn.disabled = count === 0;
  }

  window.copyRowsToClipboard = function () {
    const checkboxes = document.querySelectorAll('.row-select-chk:checked');
    if (!checkboxes.length) {
      quoteShowToast('⚠️ コピーしたい行のチェックボックスにチェックを入れてください', 'warn', 3000);
      return;
    }
    const srcRows = Array.from(checkboxes)
      .map(chk => chk.closest('tr'))
      .filter(tr => tr && !tr.dataset.type);
    if (!srcRows.length) {
      quoteShowToast('⚠️ 小計行・リマーク行はコピーできません。通常行を選択してください', 'warn', 3000);
      return;
    }
    _rowClipboard = srcRows.map(tr => _gatherRowData(tr.id.replace('row-', ''))).filter(Boolean);
    _syncClipboardUI();
    quoteShowToast(`📋 ${_rowClipboard.length}行を保持しました。挿入したい行を選択して「📌 貼付」を押してください`, 'success', 4000);
  };

  window.pasteClipboardRows = function () {
    if (!_rowClipboard.length) {
      quoteShowToast('⚠️ クリップボードが空です。先に行を選択して「📋 保持」してください', 'warn', 3000);
      return;
    }
    const checkboxes = document.querySelectorAll('.row-select-chk:checked');
    const insertBefore = checkboxes.length ? checkboxes[0].closest('tr') : null;
    _rowClipboard.forEach(data => _pasteOneRow(data, insertBefore));
    updateTotals();
    quoteShowToast(`📌 ${_rowClipboard.length}行を貼り付けました`, 'success');
    _rowClipboard = [];
    _syncClipboardUI();
    window.refreshRowSelectionMode?.();
  };

  window.clearRowClipboard = function () {
    _rowClipboard = [];
    _syncClipboardUI();
    quoteShowToast('クリップボードをクリアしました', 'info', 2000);
  };

  window.syncClipboardUI = _syncClipboardUI;

  // ローカルチャージから見積行を一括追加（local-charges.js から呼ぶ）
  window.addChargeRows = function (charges) {
    if (!charges || !charges.length) return;
    const tbody = document.getElementById('tableBody');
    if (!tbody) return;
    const lastPc = document.querySelector('#tableBody tr:last-child [id^="pc-"]');
    const lastCur = lastPc?.value || 'JPY';
    charges.forEach(ch => {
      rowCount++;
      const id = rowCount;
      const tr = document.createElement('tr');
      tr.id = 'row-' + id;
      tr.replaceChildren(buildRowHTML(id, ch.cat || '', ch.currency || lastCur, ch.sv || ''));
      tbody.appendChild(tr);
      const set = (prefix, val) => { const e = document.getElementById(prefix + id); if (e) e.value = val ?? ''; };
      set('nm-', ch.name  || '');
      set('nt-', ch.note  || '');
      set('un-', ch.unit  || '');
      set('pp-', ch.amount != null ? ch.amount : '');
      set('bp-', ch.amount != null ? ch.amount : '');
      if (ch.vf) set('vf-', ch.vf);
      if (ch.vt) set('vt-', ch.vt);
      // 通貨を両欄に適用
      const pcEl = document.getElementById('pc-' + id);
      if (pcEl) pcEl.value = ch.currency || lastCur;
      initDrag(tr);
      onCatChange(id);
      if (ch.tx) {
        const txEl = document.getElementById('tx-' + id);
        if (txEl) { txEl.checked = true; toggleTax(id); }
      }
      onPay(id);
    });
    updateTotals();
    if (typeof quoteShowToast === 'function')
      quoteShowToast('✅ ローカルチャージ ' + charges.length + '件を追加しました', 'success');
  };

// ---- 行の操作（👁 🔍 ✓ ➕ 📋 🗑）：どれかを押したら、操作の吹き出しをすぐ閉じる ----
// 以前は、押したあともカーソルが行の上にあるあいだ出たままで、続けて押し間違えやすかった。
// 押した行のハンドル欄に .acts-dismissed を付けて隠し（css/button-layout.css）、カーソルが離れる／ほかの場所を押すと外す。
(function () {
  if (window.__rowActsDismissInit) return; window.__rowActsDismissInit = true;
  const clear = (except) => document.querySelectorAll('td.handle-cell.acts-dismissed').forEach(c => { if (c !== except) c.classList.remove('acts-dismissed'); });
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('#tab-quote-make .row-acts button');
    if (!b) return;
    const cell = b.closest('td.handle-cell'); if (!cell) return;
    cell.classList.add('acts-dismissed');
    try { b.blur(); } catch (er) {}   // 押したボタンに焦点が残ると、焦点つきの行として吹き出しが出続ける
  }, true);
  // カーソルがハンドル欄から出たら元に戻す（次にホバーしたときにまた出る）
  document.addEventListener('mouseout', e => {
    const cell = e.target.closest && e.target.closest('td.handle-cell.acts-dismissed');
    if (!cell) return;
    if (e.relatedTarget && cell.contains(e.relatedTarget)) return;
    cell.classList.remove('acts-dismissed');
  });
  // タッチ端末はカーソルが無いので、ほかの場所を押したときに外す
  document.addEventListener('pointerdown', e => {
    const cell = e.target.closest && e.target.closest('td.handle-cell');
    clear(cell);
  }, true);
})();
