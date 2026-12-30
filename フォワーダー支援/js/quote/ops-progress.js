/* 📦 受注後の業務の進捗（ops-progress.js・2026-11）
 * 受注した案件ごとに「ブッキング → SI 提出 → 通関 → 出港 → B/L → 請求」のような作業のチェックリストを持ち、
 * どこまで済んだか・次は何か・期限はいつかをダッシュボードで見られるようにする。
 *  - 保存先：案件データ fields の `qf-ops`（JSON・SQL 不要）。{ v:1, tpl:'exp-fcl', s:[{id, l(作業名), d(済み), at, by, due}] }
 *    まだ一度も触っていない案件は、輸出入の向き（cond-direction）と輸送モード（cond-mode）からひな形を出すだけ（保存しない）。
 *  - 書き込み：cloud.js の cloudWriteCaseFields（案件を開かずに fields の一部だけ更新・他メンバーが編集中なら拒否）。
 *  - 表示：①案件カードの札（受注の案件・または記録のある案件）②ダッシュボード上部の帯（進行中・期限切れ・今日まで）
 *    ③チェックリストの画面（#opmModal）④独立したタブ「📦 進行管理」（#tab-ops・進行中／期限切れ／今日まで／7日以内…の一覧）。
 */
(function () {
  'use strict';
  const FIELD = 'qf-ops';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id);
  const toast = (m, t, ms) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'info', ms || 3000); };

  // ---------- ひな形（よくある作業の並び。案件ごとに足す・消す・名前を変えられる） ----------
  const TPL = {
    'exp-fcl': { name: '輸出・海上（FCL）', s: ['ブッキング依頼', 'ブッキング確定（B/K 番号の受領）', 'バンニング・CY 搬入の手配', 'SI（船積指示）の提出', '輸出通関', '本船出港', 'B/L の発行・送付', '請求書の発行'] },
    'exp-lcl': { name: '輸出・海上（LCL）', s: ['ブッキング依頼', 'ブッキング確定', 'CFS 搬入の手配', 'SI（船積指示）の提出', '輸出通関', '本船出港', 'B/L の発行・送付', '請求書の発行'] },
    'exp-air': { name: '輸出・航空', s: ['ブッキング（スペースの確保）', '搬入の手配', '輸出通関', '搭載・出発', 'AWB の送付', '請求書の発行'] },
    'imp-fcl': { name: '輸入・海上（FCL）', s: ['到着案内（A/N）の受領', '本船の入港（到着）', '書類の受領（B/L・INV・P/L）', '輸入通関', 'D/O の取得・搬出', '配送', '空コンテナの返却', '請求書の発行'] },
    'imp-lcl': { name: '輸入・海上（LCL）', s: ['到着案内（A/N）の受領', '本船の入港（到着）', '書類の受領（B/L・INV・P/L）', '輸入通関', '貨物の引き取り（CFS）', '配送', '請求書の発行'] },
    'imp-air': { name: '輸入・航空', s: ['到着案内の受領', '書類の受領（AWB・INV・P/L）', '輸入通関', '貨物の引き取り', '配送', '請求書の発行'] },
    'dom':     { name: '国内の手配', s: ['手配', '実施（集荷・配送など）', '請求書の発行'] },
    'gen':     { name: '一般', s: ['手配（ブッキング）', '書類の準備', '通関', '輸送', '請求書の発行'] },
  };
  function modeKind(mode) {
    mode = String(mode || '');
    if (/航空/.test(mode)) return 'air';
    if (/LCL/i.test(mode)) return 'lcl';
    if (/陸上のみ|国内手配/.test(mode)) return 'dom';
    return 'fcl';   // 海上（FCL・RORO・在来船・海上＋陸上）と未選択
  }
  // 案件データから使うひな形のキー（往復は「往路＋復路」の 2 つ）
  function tplKeysOf(data) {
    const f = (data && data.fields) || {};
    const dir = String(f['cond-direction'] || ''), mk = modeKind(f['cond-mode']);
    if (mk === 'dom') return ['dom'];
    const k = d => d + '-' + mk;
    if (dir === 'export') return [k('exp')];
    if (dir === 'import') return [k('imp')];
    if (dir === 'export_import') return [k('exp'), k('imp')];
    if (dir === 'import_export') return [k('imp'), k('exp')];
    return ['gen'];
  }
  const newId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function fromTemplate(data) {
    const keys = tplKeysOf(data), two = keys.length > 1;
    const s = [];
    keys.forEach((k, i) => {
      const base = s.length;
      TPL[k].s.forEach(l => s.push({ id: newId(), l: (two ? (i ? '【復路】' : '【往路】') : '') + l, d: false, at: '', by: '', due: '' }));
      const pm = TPL_PRE[k] || {};
      Object.keys(pm).forEach(j => { const x = s[base + +j]; if (x) x.pre = pm[j].map(q => s[base + q] && s[base + q].id).filter(Boolean); });
    });
    const st = { v: 1, tpl: keys.join('+'), s };
    ensureDl(st);
    return st;
  }
  // ひな形の「前の作業」（作業の番号 → 前に済ませる作業の番号）。新しく作るチェックリストだけに付く
  const TPL_PRE = {
    'imp-fcl': { 4: [0, 1] },   // D/O の取得・搬出 ← 到着案内（A/N）・本船の入港
    'imp-lcl': { 4: [0, 1] },   // 貨物の引き取り（CFS）← 到着案内（A/N）・本船の入港
  };

  // ---------- ⛓ 前の作業・後続の作業（作業 x.pre＝前に済ませる作業の id の配列・SQL 不要） ----------
  const preIds = (st, x) => { const ids = new Set(st.s.map(s => s.id)); return Array.isArray(x && x.pre) ? x.pre.filter(id => id !== x.id && ids.has(id)) : []; };
  const preSteps = (st, x) => preIds(st, x).map(id => st.s.find(s => s.id === id)).filter(Boolean);
  const waitingOn = (st, x) => x.d ? [] : preSteps(st, x).filter(p => !p.d);
  const sucSteps = (st, x) => st.s.filter(s => s !== x && preIds(st, s).indexOf(x.id) >= 0);
  // y を x の前の作業にしてよいか（x が y の前の作業を（たどって）含むと、ぐるぐる回るので不可）
  function canPre(st, x, y) {
    if (!x || !y || x === y) return false;
    const seen = new Set(), q = [y];
    while (q.length) { const c = q.shift(); if (c === x) return false; if (seen.has(c.id)) continue; seen.add(c.id); preSteps(st, c).forEach(p => q.push(p)); }
    return true;
  }
  // 前の作業より前に並んでいる作業を、前の作業のすぐ後ろへ動かす（並びを変えたら true）
  function orderByPre(arr) {
    const st = { s: arr }; let changed = false;
    for (let n = 0; n < arr.length * 2; n++) {
      let moved = false;
      for (let i = 0; i < arr.length; i++) {
        const x = arr[i], last = Math.max(-1, ...preIds(st, x).map(id => arr.findIndex(s => s.id === id)));
        if (last > i) { arr.splice(i, 1); arr.splice(last, 0, x); moved = changed = true; break; }
      }
      if (!moved) break;
    }
    return changed;
  }

  // ---------- 📅 日程・締め切り（st.dl＝[{id,k,l,d,note,g,ok}]・作業 x.dk＝つないだ締め切りの id） ----------
  // k：種類のキー（free＝自由な名前 l）／d：日付（YYYY-MM-DD）／g：往路 0・復路 1／ok：つないだ作業が無い締め切りを手で「済み」にした印
  const DL_TYPES = {
    cy_open: ['CY オープン', 'export'], cy_cut: ['CY カット', 'export'], cfs_cut: ['CFS カット', 'export'], wh_cut: ['倉庫の搬入締め切り', 'export'],
    si_cut: ['SI カット', 'export'], vgm_cut: ['VGM カット', 'export'], etd: ['ETD（出港予定日）', 'export'],
    eta: ['ETA（入港予定日）', 'import'], ft_end: ['フリータイムの終わり', 'import'], pickup: ['搬出期限', 'import'], ret: ['空コンテナの返却期限', 'import'], deliv: ['配送日', 'import'],
    free: ['（自由な名前）', ''],
  };
  const DL_CUT = new Set(['cy_cut', 'cfs_cut', 'wh_cut', 'si_cut', 'vgm_cut', 'ft_end', 'pickup', 'ret', 'free']);   // 過ぎたら「期限切れ」にするチェックポイント（ほかは予定日＝過ぎたら灰色）
  const DL_DEF = {
    'exp-fcl': ['cy_open', 'cy_cut', 'si_cut', 'vgm_cut', 'etd'], 'exp-lcl': ['cfs_cut', 'wh_cut', 'si_cut', 'etd'], 'exp-air': ['wh_cut', 'etd'],
    'imp-fcl': ['eta', 'ft_end', 'pickup', 'ret', 'deliv'], 'imp-lcl': ['eta', 'ft_end', 'pickup', 'deliv'], 'imp-air': ['eta', 'pickup', 'deliv'],
    dom: ['deliv'], gen: ['etd', 'eta'],
  };
  // 作業の名前 → つなぐ締め切りの種類（ひな形の作業）
  const DL_STEP = [[/バンニング|CY 搬入/, 'cy_cut'], [/CFS 搬入/, 'cfs_cut'], [/^搬入の手配/, 'wh_cut'], [/SI（船積指示）/, 'si_cut'], [/本船出港|搭載・出発/, 'etd'],
    [/本船の入港/, 'eta'], [/D\/O の取得・搬出|貨物の引き取り/, 'pickup'], [/空コンテナの返却/, 'ret'], [/^配送$/, 'deliv']];
  const legOf = l => /^【復路】/.test(l || '') ? 1 : 0;
  const stripLeg = l => String(l || '').replace(/^【(往路|復路)】/, '');
  function dlLabel(st, x) {
    if (x.virt) return x.l;
    // 名前を変えたチェックポイント（2026-12・ユーザー「チェックポイントの名前が変更できない」）は x.l を使う。種類（x.k）はそのまま
    let l = x.k === 'free' || x.l ? (x.l || '（名前なし）') : (DL_TYPES[x.k] || [x.k])[0];
    const keys = String(st.tpl || '').split('+'), tk = keys[x.g || 0] || '';
    if (/-air$/.test(tk)) l = l.replace('出港予定日', '出発予定日').replace('入港予定日', '到着予定日');
    return (keys.length > 1 ? (x.g ? '【復路】' : '【往路】') : '') + l;
  }
  function ensureDl(st) {
    if (Array.isArray(st.dl)) return st;
    const keys = String(st.tpl || 'gen').split('+'), two = keys.length > 1;
    st.dl = [];
    keys.forEach((tk, g) => (DL_DEF[tk] || []).forEach(k => st.dl.push({ id: 'd' + newId().slice(1), k, l: '', d: '', note: '', g: two ? g : 0 })));
    (st.s || []).forEach(x => {
      if (x.dk) return;
      const m = DL_STEP.find(r => r[0].test(stripLeg(x.l))); if (!m) return;
      const dl = st.dl.find(d => d.k === m[1] && (d.g || 0) === (two ? legOf(x.l) : 0));
      if (dl) x.dk = dl.id;
    });
    return st;
  }
  const dlOf = st => (st && Array.isArray(st.dl)) ? st.dl : [];
  // ---------- 🚢 スケジュール遵守率（2026-12）：ETD・ETA に「オリジナル」（最初に入った日付）を控える ----------
  //   x.o＝オリジナルの日付／x.oAt＝控えた日時／x.oq＝1（この仕組みより前から日付があった＝推定。集計では変更履歴の方を優先）
  //   保存のたび（save・saveJob・commit）に、前に保存した内容 before から引き継ぐ。日付を直してもオリジナルは変わらない。
  const ORIG_K = new Set(['etd', 'eta']);
  function origStamp(st, before) {
    if (!st || !Array.isArray(st.dl)) return st;
    const bm = new Map(dlOf(before).map(x => [x.id, x])), now = new Date().toISOString();
    st.dl.forEach(x => {
      if (!x || !ORIG_K.has(x.k) || x.o) return;
      const b = bm.get(x.id);
      if (b && b.o) { x.o = b.o; x.oAt = b.oAt || ''; if (b.oq) x.oq = 1; return; }
      if (b && b.d) { x.o = b.d; x.oAt = now; x.oq = 1; return; }
      if (x.d) { x.o = x.d; x.oAt = now; }
    });
    return st;
  }
  // 実際に出港・入港した日（COLINS の追跡の実績 ATD・ATA）。無ければ ''
  const ymdLocal = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  function dlAct(x, targets, dir) {
    if (!x || !ORIG_K.has(x.k) || !targets || !targets.length) return '';
    const ld = legDirs(dir)[x.g || 0] || '';
    for (const t of targets) {
      if (ld && t.direction && t.direction !== ld) continue;
      const ev = autoEvents(t), d = x.k === 'etd' ? ev.dep : ev.arr;
      if (d) return ymdLocal(d);
    }
    return '';
  }
  // 締め切りの行に出す「オリジナル 12/21・+3日・実際 12/24」（オリジナルと今の日付が違うか、実際の日が分かったときだけ）
  function origHtml(x, act) {
    if (!x || !ORIG_K.has(x.k) || !x.o) return '';
    if (x.o === x.d && !act) return '';
    const cmp = act || x.d, n = cmp ? daysBetween(x.o, cmp) : 0, cls = !cmp ? '' : Math.abs(n) <= 1 ? ' is-on' : n > 0 ? ' is-late' : ' is-early';
    const diff = !cmp ? '' : n === 0 ? '・オリジナルどおり' : '・' + (n > 0 ? '+' : '') + n + '日';
    return '<small class="opm-dl-orig' + cls + '" title="オリジナル＝最初に入った予定日' + (x.oq ? '（この仕組みより前からの日付なので推定）' : '') + '。船会社のスケジュール遵守率（統計 → 🚢 船会社の遵守率）に使います">' +
      'オリジナル ' + esc(md(x.o)) + (x.oq ? '（推定）' : '') + esc(diff) + (act ? '・実際 ' + esc(md(act)) + ' ✓' : '') + '</small>';
  }
  function dlOrigToCur(i) {
    if (readOnly()) return; const x = dlOf(_cur.st)[i]; if (!x || !x.d) return;
    const old = x.o || ''; x.o = x.d; x.oAt = new Date().toISOString(); delete x.oq;
    commit('📅 業務：' + dlLabel(_cur.st, x) + ' のオリジナルを ' + md(x.d) + ' にしました' + (old ? '（前は ' + md(old) + '）' : ''));
  }
  // 締め切りとつないだ作業の期限がずれているか（以前の記録・どちらかが空のとき）
  // ⛳ チェックポイントの「前」「後」（2026-12・ユーザー「作業カードはチェックポイントの前後に差し込まれる」）：x.dkp='after' は「後（〜のあとで）」。
  // 無い＝前（〜までに・今までのつなぎ）。前の作業が全部済むとチェックポイントは通過。後の作業は通過に数えず、日付もそろえない（SQL 不要）
  const isAft = s => !!(s && s.dkp === 'after');
  const befOf = (st, id) => ((st && st.s) || []).filter(s => s.dk === id && !isAft(s));
  const dlDiff = (x, dl) => !!(x && dl && x.dk === dl.id && !isAft(x) && (x.due || '') !== (dl.d || '') && (x.due || dl.d));
  // ずれているものは、あとから入れた（日時の新しい）ほうに合わせる。どちらも日時の記録が無い古い記録は、そのまま（カードでそろえる）
  function dlReconcile(st) {
    const out = [];
    (st && st.s || []).forEach(x => {
      const dl = x.dk ? dlOf(st).find(d => d.id === x.dk) : null;
      if (!dl || !dlDiff(x, dl)) return;
      const ts = x.dueAt || '', td = dl.dAt || '';
      if (!ts && !td) return;
      if (ts > td) { dl.d = x.due || ''; dl.dAt = ts; delete dl.cx; (st.s || []).forEach(o => { if (o !== x && o.dk === dl.id && !isAft(o)) { o.due = x.due || ''; o.dueAt = ts; } }); out.push({ l: dlLabel(st, dl), d: dl.d, from: '作業「' + x.l + '」の期限' }); }
      else { x.due = dl.d || ''; x.dueAt = td; out.push({ l: dlLabel(st, dl), d: dl.d, from: 'チェックポイント' }); }
    });
    return out;
  }
  function dlReconcileCur() {
    if (!_cur || readOnly()) return;
    const fx = dlReconcile(_cur.st); if (!fx.length) return;
    commit('📅 業務：チェックポイントと作業の期限のずれを、あとから入れた日付に合わせました（' + fx.map(f => f.l + ' ' + (f.d ? md(f.d) : '日付なし') + '・' + f.from + 'から').join('／') + '）');
  }
  // 期限を入れた作業は、締め切りの一覧にも「作業の期限」として出す（締め切りとつないだ作業は、その締め切りで出ているので除く）。保存はしない＝作業の期限そのもの
  function stepDls(st) {
    const ids = new Set(dlOf(st).map(d => d.id));
    return (st && st.s || []).filter(x => x.due && !(x.dk && ids.has(x.dk)))
      .map(x => ({ id: 's:' + x.id, sid: x.id, virt: true, k: 'step', l: x.l, d: x.due, g: legOf(x.l) }));
  }
  const allDls = st => dlOf(st).concat(stepDls(st));
  function addDays(ymd, n) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd); if (!m) return ''; const t = new Date(+m[1], +m[2] - 1, +m[3] + n); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }
  function daysBetween(a, b) { const p = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; }; return Math.round((p(b) - p(a)) / 86400000); }
  // 締め切りの状態：met（間に合った）／over（過ぎた）／soon（48 時間以内＝今日・明日）／later／past（予定日が過ぎた・知らせない）／none（日付なし）
  // ready（2026-12・ユーザー「前行程が完了していて予定の日付が過ぎたら通過」）：チェックポイントの前の作業は全部済んだが、日付がまだ過ぎていない
  //   （当日も含む）＝まだ通過ではない。知らせの一覧には出さない（することは無いので）。日付が過ぎた翌日から met（通過）。
  //   日付の無いチェックポイントは、今までどおり前の作業が全部済めば通過。手で［済み］にしたもの（x.ok）はすぐ通過。作業の期限（virt）は作業が済めば済み
  function dlState(st, x, today) {
    const linked = x.virt ? (st.s || []).filter(s => s.id === x.sid) : befOf(st, x.id);
    today = today || todayStr();
    if (x.ok) return 'met';
    if (linked.length && linked.every(s => s.d)) return x.virt || !x.d || x.d < today ? 'met' : 'ready';
    if (!x.d) return 'none';
    if (x.d < today) return DL_CUT.has(x.k) || linked.length ? 'over' : 'past';
    if (x.d <= addDays(today, 1)) return 'soon';
    return 'later';
  }
  function dlRemain(x, state, today) {
    if (state === 'met') return '✅ 済み';
    if (state === 'ready') { const n = daysBetween(today || todayStr(), x.d); return '前の作業は済み・' + (n === 0 ? '今日' : n === 1 ? '明日' : 'あと ' + n + ' 日') + '（日付が過ぎると通過）'; }
    if (state === 'none') return '—';
    const n = daysBetween(today || todayStr(), x.d);
    if (n < 0) return state === 'past' ? '過ぎました' : '⚠ ' + (-n) + ' 日過ぎています';
    return n === 0 ? '今日' : n === 1 ? '明日' : 'あと ' + n + ' 日';
  }
  // ---- 🛰 COLINS（朝夕の自動確認の写し）からの締め切りの候補。勝手には書き換えず、［反映］で入れる ----
  const JST_MS = 9 * 3600000;
  function jstYmd(v) {
    const s0 = String(v == null ? '' : v).trim(); if (!s0) return '';
    let m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(s0);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(s0); if (!m) return '';
    if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(s0)) return m[1] + '-' + m[2] + '-' + m[3];   // 時差の印が無い＝日本の日時として読む
    const t = Date.parse(s0); if (isNaN(t)) return '';
    const d = new Date(t + JST_MS);
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }
  // 締め切りの種類 → 写しの項目（k の形）。min＝コンテナが複数あるときはいちばん早いもの
  const CAND = {
    cy_open: { re: /^v:.*:cyOpen$/, name: 'CYオープン' }, cy_cut: { re: /^v:.*:cyCut$/, name: 'CYカット' }, cfs_cut: { re: /^v:.*:cfsCut$/, name: 'CFSカット' },
    etd: { re: /^v:.*:pol:etd$/, name: '出港予定（ETD）' }, eta: { re: /^v:.*:pod:eta$/, tr: /^v:.*:tr(\d+)pod:eta$/, name: '入港予定（ETA）' },
    pickup: { re: /^c:.*:pickDue$/, min: true, name: '搬出期限' }, ret: { re: /^c:.*:retDue$/, min: true, name: '返却期限' },
  };
  function candOf(t, k) {
    const c = CAND[k], items = Array.isArray(t && t.snapshot) ? t.snapshot : []; if (!c) return null;
    let hits = items.filter(it => it && it.val && c.re.test(String(it.k || '')));
    if (c.tr) {   // 入港：積み替えがあれば最後の積み替え本船の入港予定
      const tr = items.filter(it => it && it.val && c.tr.test(String(it.k || '')));
      if (tr.length) hits = [tr.sort((a, b) => +c.tr.exec(b.k)[1] - +c.tr.exec(a.k)[1])[0]];
    }
    const vals = hits.map(it => ({ ymd: jstYmd(it.val), it })).filter(v => v.ymd);
    if (!vals.length) return null;
    vals.sort((a, b) => a.ymd.localeCompare(b.ymd));
    const v = c.min ? vals[0] : vals[0];
    return { ymd: v.ymd, src: 'COLINS の' + c.name + '（' + (v.it.scope || '') + '）' };
  }
  // st の締め切り x に当てはまる候補（往復は締め切りの往路／復路と、追跡の向きを合わせる）
  function dlCand(x, targets, dir) {
    if (!targets || !targets.length || !CAND[x.k]) return null;
    const ld = legDirs(dir)[x.g || 0] || '';
    for (const t of targets) {
      if (ld && t.direction && t.direction !== ld) continue;
      const c = candOf(t, x.k); if (c) return c;
    }
    return null;
  }
  // 画面に出す候補：日付が違い、無視していないもの
  const dlCandShow = (x, c) => !!c && c.ymd !== x.d && c.ymd !== x.cx;
  function ctxTargets(kind, id, shipId) {
    if (kind === 'quote' || kind === 'case') { const r = rowById(id); return { ts: r ? targetsForCase(r) : [], dir: r && r.data && r.data.fields ? r.data.fields['cond-direction'] : '' }; }
    const j = jobById(id); return { ts: j ? targetsForJob(j, shipId) : [], dir: j ? j.data.dir : '' };
  }
  // 作業の状態（チェックのほか）：''＝未着手／doing＝作業中／wait＝返事待ち（x.wn＝待っている相手）／x.who＝担当
  const WSTATE = [['', '未着手'], ['doing', '作業中'], ['wait', '返事待ち']];
  // 作業の種類（2026-11）：通常（自社の作業）／外部＝お客様がする作業・サブコンがする作業（こちらは確認するだけ）／イレギュラー＝予定外に発生した作業（何が起きたかを記録）
  const KINDS = [['', '通常', ''], ['extc', '外部（お客様）', '🙋'], ['exts', '外部（サブコン）', '🤝'], ['irr', 'イレギュラー', '⚠']];
  const kindOf = x => (x && KINDS.some(k => k[0] === x.k) && x.k) || '';
  const kindLbl = k => { const v = KINDS.find(a => a[0] === k); return v ? v[1] : ''; };
  // ---------- 🏐 コアポイント（作業 x.core＝1・x.bn＝ボールを持っている相手）：済むまで、並びでそれより後の作業はすべて止まる ----------
  // 「いまボールは相手側にある」ことをチームに見せるための印（SQL 不要＝qf-ops／ops_jobs の st に入る）
  function ballOf(x, cust) {
    if (!x) return '';
    if (x.bn) return x.bn;
    const k = kindOf(x);
    if (k === 'extc') return cust ? cust + '（お客様）' : 'お客様';
    if (k === 'exts') return x.sv || 'サブコン';
    if (x.w === 'wait' && x.wn) return x.wn;
    return x.sv || '相手';
  }
  // x を止めているコアポイント（並びで x より前にある、まだ済んでいないコアポイント）
  function blockedBy(st, x) {
    if (!x || x.d) return null;
    const o = st.s.slice(); sortAll(o);
    const c = o.find(s => !s.d && s.core);
    if (c) return c !== x && o.indexOf(x) > o.indexOf(c) ? c : null;
    return gateBlocks(st, x);
  }
  // ---------- ⛩ 締め切りの関所（2026-12・ユーザーの選択「締め切りを作業の関所にする」＝🏐 コアポイントの代わり）----------
  // つないだ作業のある締め切り（日付あり）は関所：つないだ作業がすべて済む（か締め切りを済みにする）まで、
  // 日付がその締め切りより後の作業（時間の線で後ろの段にある作業）は止まる。いちばん早い、まだ済んでいない関所だけが効く。
  // 前からある 🏐 コアポイントの印（x.core）があればそちらを優先（古い記録のため・新しくは付けない）。保存の形は変えない（SQL 不要）
  function gateOf(st) {
    const S = (st && st.s) || [];
    return dlOf(st).filter(d => { const B = befOf(st, d.id); return d.d && !d.ok && B.length && !B.every(s => s.d); })
      .sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0)[0] || null;
  }
  // 後の作業は、つないだチェックポイントの前の作業が済んでも、日付が過ぎて通過になるまで止まる（2026-12）
  function aftWait(st, x) {
    if (!x || x.d || !isAft(x) || !x.dk) return null;
    const c = dlOf(st).find(d => d.id === x.dk);
    return c && dlState(st, c) === 'ready' ? { id: '', l: stripLeg(dlLabel(st, c)), gate: c, d: c.d } : null;
  }
  function gatePos(st) {   // 作業ごとの段の日付（時間の線と同じ決め方）
    const t = tlData(st), m = new Map();
    t.rows.forEach(r => r.steps.forEach(o => m.set(st.s[o.i], { d: r.d, und: !!o.und })));
    return m;
  }
  function gateBlocks(st, x, g, pos) {
    if (!x || x.d) return null;
    { const own = aftWait(st, x); if (own) return own; }
    g = g === undefined ? gateOf(st) : g; if (!g) return null;
    if (x.dk === g.id) return isAft(x) ? { id: '', l: stripLeg(dlLabel(st, g)), gate: g, d: g.d } : null;   // 後の作業は、そのチェックポイントを通るまで止まる
    const q = (pos || gatePos(st)).get(x);   // 関所の段に「前の作業のあと」で入った日付なしの作業も、関所より後ろとみなす
    return q && (q.d > g.d || (q.d === g.d && q.und)) ? { id: '', l: stripLeg(dlLabel(st, g)), gate: g, d: g.d } : null;
  }
  function tplName(st) { return String((st && st.tpl) || '').split('+').map(k => (TPL[k] || {}).name || '').filter(Boolean).join('＋'); }

  // ---------- 読み取り ----------
  function savedOf(r) {
    try {
      const raw = r && r.data && r.data.fields && r.data.fields[FIELD];
      if (!raw) return null;
      const v = JSON.parse(raw);
      return v && Array.isArray(v.s) ? v : null;
    } catch (e) { return null; }
  }
  const statusOf = r => String((r && (r.status || (r.data && r.data.fields && r.data.fields['qf-status']))) || '').trim();
  // 進捗を出す案件：受注の案件、または（受注を取り消したあとでも）記録がある案件
  // 📜 過去の受注（won-past.js・旧フォーマットの見積など）は進行を作らない＝進行管理・作業の帯に出さない
  const isWonPast = r => typeof window.wonPastOf === 'function' && !!window.wonPastOf(r);
  const isTarget = r => !isWonPast(r) && (statusOf(r) === '受注' || !!savedOf(r));
  const stateOf = r => savedOf(r) || fromTemplate(r && r.data);
  const todayStr = () => { const t = new Date(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
  // 期限のある未完了の作業は、期限の早い順に自動で並べる（期限のある作業が入っていた位置の中だけで入れ替える・
  // 期限のない作業と済んだ作業の位置は変えない・同じ期限は今までの順）。st.s をその場で並べ替え、変わったら true
  const isAutoStep = x => !!(x && !x.d && x.due);
  function sortStepsArr(arr) {
    const slots = [], items = [];
    arr.forEach((x, i) => { if (isAutoStep(x)) { slots.push(i); items.push(x); } });
    if (items.length < 2) return false;
    const sorted = items.map((x, k) => [x, k]).sort((a, b) => (a[0].due < b[0].due ? -1 : a[0].due > b[0].due ? 1 : a[1] - b[1])).map(a => a[0]);
    let changed = false;
    slots.forEach((pos, k) => { if (arr[pos] !== sorted[k]) { arr[pos] = sorted[k]; changed = true; } });
    return changed;
  }
  // 済んだ作業（チェック済み）はすべて一番下へ送る（済んだもの同士は今までの順）。まだの作業だけで期限の並べ替え・前後の順をそろえる
  function sortAll(arr) {
    const before = arr.slice();
    const open0 = arr.filter(x => !(x && x.d)), done = arr.filter(x => x && x.d);
    // 🏐 コアポイントは区切り：期限の並べ替えはコアポイントをまたがない（コアポイントより後の作業は後のまま）
    const open = []; let seg = [];
    const flush = () => { sortStepsArr(seg); open.push(...seg); seg = []; };
    open0.forEach(x => { if (x && x.core) { flush(); open.push(x); } else seg.push(x); }); flush();
    orderByPre(open);
    const next = open.concat(done);
    let changed = false;
    next.forEach((x, k) => { if (before[k] !== x) changed = true; arr[k] = x; });
    return changed;
  }
  function sortSteps(st) { return !!(st && Array.isArray(st.s)) && sortAll(st.s); }
  function summary(st) {
    const total = st.s.length, done = st.s.filter(x => x.d).length;
    const ordered = st.s.slice(); sortAll(ordered);
    const core = ordered.find(x => !x.d && x.core) || null, cIdx = core ? ordered.indexOf(core) : -1;
    const free = (x, k) => !x.d && (cIdx < 0 || k <= cIdx);   // コアポイントより後の作業は止まっている
    const gate = core ? null : gateOf(st), gp = gate ? gatePos(st) : null;
    const gFree = x => !aftWait(st, x) && (!gate || !gateBlocks(st, x, gate, gp));
    const blocked = cIdx < 0 ? ordered.filter(x => !gFree(x)).length : ordered.filter((x, k) => !x.d && k > cIdx).length;
    const next = ordered.find((x, k) => free(x, k) && gFree(x) && !waitingOn(st, x).length) || ordered.find((x, k) => free(x, k) && gFree(x)) || ordered.find(x => !x.d) || null;
    const today = todayStr();
    const overdue = st.s.filter(x => !x.d && x.due && x.due < today).length;
    const dueToday = st.s.filter(x => !x.d && x.due === today).length;
    // 期限の近い未完了の作業（期限のあるもののうち最も早い）
    const dues = st.s.filter(x => !x.d && x.due).map(x => x.due).sort();
    const irr = st.s.filter(x => x.k === 'irr').length, irrOpen = st.s.filter(x => x.k === 'irr' && !x.d).length;
    return { total, done, next, overdue, dueToday, irr, irrOpen, nearest: dues[0] || '', all: total > 0 && done === total, core, blocked, gate };
  }
  const md = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? (+m[2]) + '/' + (+m[3]) : ''; };
  function whenText(iso) {
    const d = new Date(iso); if (isNaN(d.getTime())) return '';
    const p = n => String(n).padStart(2, '0');
    return (d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() + '/' : '') + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  const AUTO_BY = 'auto:colins';   // サイバーポートの自動確認（COLINS の実績）で入ったチェックの印
  const nameOf = e => e === AUTO_BY ? '🛰 サイバーポート（自動）' : e === 'auto:ai' ? '🤖 AI（メールから）' : (e && typeof window.cloudNameFor === 'function') ? (window.cloudNameFor(e) || e) : (e || '');
  const rowsAll = () => (typeof window.cloudGetAllRows === 'function' ? window.cloudGetAllRows() : []);
  const rowById = id => rowsAll().find(r => r.id === id);
  const caseTitle = r => {
    const f = (r && r.data && r.data.fields) || {};
    const memo = String(f['qf-case-name'] || '').trim() || String(f['qf-memo'] || '').split('\n')[0].trim();
    return [f['qf-ref'] || r.ref || '', memo || r.name || ''].filter(Boolean).join(' / ');
  };
  const refOf = r => { const f = (r && r.data && r.data.fields) || {}; return String(f['qf-ref'] || (r && r.ref) || '').trim(); };
  const refBtn = ref => (window.refCopyHtml ? window.refCopyHtml(ref) : '');
  const dueCls = (due, today) => !due ? '' : (due < today ? ' is-over' : (due === today ? ' is-today' : ''));

  // ---------- ①案件カードの札 ----------
  function opsCardHtml(r) {
    const js = splitsOf(r.id);
    if (js.length) return jobsCardHtml(r, js);
    if (!isTarget(r)) return '';
    const st = stateOf(r), sm = summary(st), started = !!savedOf(r);
    const idAttr = encodeURIComponent(r.id).replace(/'/g, '%27');
    const today = todayStr();
    const segs = st.s.map(x => '<i class="' + (x.d ? 'is-done' : (x.due && x.due < today ? 'is-over' : '')) + '"></i>').join('');
    let nextH;
    if (sm.all) nextH = '<span class="ops-next is-all">✅ すべて完了</span>';
    else if (!sm.total) nextH = '<span class="ops-next">作業がありません</span>';
    else nextH = '<span class="ops-next">次：<b>' + esc(sm.next.l) + '</b>' + (sm.next.due ? '<span class="ops-due' + dueCls(sm.next.due, today) + '">期限 ' + md(sm.next.due) + '</span>' : '') + '</span>';
    const warn = (sm.overdue ? '<span class="ops-warn">⚠ 期限切れ ' + sm.overdue + '</span>' : '') + (sm.irr ? '<span class="ops-irr" title="予定外に発生した作業（イレギュラー）">⚠ イレギュラー ' + sm.irr + '</span>' : '');
    const nd = nearestDl(st, today);
    if (!sm.core && sm.gate) nextH += '<span class="ops-ball is-gate" title="' + esc('チェックポイント「' + stripLeg(dlLabel(st, sm.gate)) + '」（' + md(sm.gate.d) + '）の前の作業が済むまで、以降の作業は止まっています') + '">⛳ 次のチェックポイント：' + esc(stripLeg(dlLabel(st, sm.gate))) + ' ' + md(sm.gate.d) + '</span>';
    if (sm.core) nextH += '<span class="ops-ball" title="' + esc('コアポイント「' + sm.core.l + '」が済むまで、以降の作業は止まっています') + '">🏐 ボールは相手側：' + esc(ballOf(sm.core, r.customer)) + '</span>';
    nextH += nd ? '<span class="ops-dl is-' + nd.state + '">📅 ' + esc(stripLeg(dlLabel(st, nd.x))) + ' ' + md(nd.x.d) + '</span>' : '';
    return '<div class="ops-card' + (sm.all ? ' is-all' : '') + (sm.overdue ? ' has-over' : '') + '">' +
      '<button type="button" class="ops-chip" onclick="event.stopPropagation();opsOpen(\'' + idAttr + '\')" title="受注後の業務の進み具合（押すとチェックリストを開きます）">' +
        '<span class="ops-lbl">📦 業務</span><span class="ops-segs" aria-hidden="true">' + segs + '</span>' +
        '<span class="ops-n">' + sm.done + '/' + sm.total + '</span>' + nextH + warn +
        (started ? '' : '<span class="ops-new">未着手</span>') +
      '</button></div>';
  }

  // いちばん近い、まだ済んでいない締め切り（過ぎたものが先）
  function nearestDl(st, today) {
    const xs = allDls(st).map(x => ({ x, state: dlState(st, x, today) })).filter(o => o.state === 'over' || o.state === 'soon' || o.state === 'later');
    xs.sort((a, b) => (a.state === 'over' ? 0 : 1) - (b.state === 'over' ? 0 : 1) || a.x.d.localeCompare(b.x.d));
    return xs[0] || null;
  }

  // ---------- 書き込み（同じ案件への書き込みは順番に） ----------
  let _queue = Promise.resolve();
  // 🕘 変更履歴（2026-12）：保存の前と後を比べて、表 ops_change_log に書く（js/quote/ops-hist.js）。
  //   表がまだ無い（SQL 未実行）ときは黙ってやめる。書けなくても保存は止めない
  const HIST = { missing: false };
  function histLog(target, before, after) {
    try {
      if (HIST.missing || !window.OpsHist || !target) return;
      const rows = window.OpsHist.diff(before, after, { dlLabel });
      if (!rows.length) return;
      const c = client(); if (!c) return;
      const body = rows.map(r => ({ target, kind: r.kind, item: r.item, v_from: r.from, v_to: r.to, chat_id: r.c || null, q: r.q || '', src: r.f || '' }));
      Promise.resolve(c.from('ops_change_log').insert(body)).then(res => {
        const e = res && res.error;
        if (e && (e.code === '42P01' || e.code === 'PGRST205' || /ops_change_log/.test(e.message || ''))) HIST.missing = true;
        if (!e) { try { document.dispatchEvent(new CustomEvent('ops:hist', { detail: { target } })); } catch (er) { /* 何もしない */ } }
      }, () => {});
    } catch (e) { /* 何もしない */ }
  }
  // 🤝 同時に直しても消えない（2026-12・ユーザーの選択「A＋B」・js/quote/ops-merge.js）
  //   opts.base＝この中身を作ったもとの保存済みの中身（開いている案件は _cur.base・省略＝一覧が覚えている中身）
  //   opts.auto＝AI・自動の書き込み（ぶつかったら人の値を残し、聞かない）／opts.done(merged)＝重ねて保存できた中身
  const OM = () => window.OpsMerge || null;
  const deepSame = (a, b) => (OM() ? OM().same(a, b) : JSON.stringify(a) === JSON.stringify(b));
  // 重ねる。人に聞くべきぶつかりがあれば窓で選んでもらう（answers は読み直しをくり返しても覚えておく）
  async function mergeAsk(run, meta, opts, answers) {
    let res = run(k => answers[k]);
    if (opts.auto) return res.value;
    const asks = res.conflicts.filter(c => !(c.key in answers)).map(c => ({ c, d: OM().describe(c, res.mine, res.theirs, dlLabel) })).filter(o => o.d);
    if (!asks.length) return res.value;
    const pick = await askConflicts(asks, meta && meta.by);
    asks.forEach(o => { answers[o.c.key] = pick[o.c.key] || 't'; });
    res = run(k => answers[k]);
    return res.value;
  }
  // ぶつかった所を選ぶ窓：項目ごとに［相手の値｜自分の値］（既定は自分）。やめる・Esc＝相手の値にそろえる（相手の変更を消さない）
  async function askConflicts(asks, by) {
    const who = by && by !== me() ? nameOf(by) + ' さん' : 'ほかのメンバー';
    const pick = {};
    asks.forEach(o => { pick[o.c.key] = 'm'; });
    if (typeof window.uiConfirm !== 'function') return pick;
    const box = document.createElement('div');
    box.className = 'omg-ask';
    box.innerHTML = asks.map((o, i) => '<fieldset class="omg-row"><legend>' + esc(o.d.what) + '</legend>' +
      '<label class="omg-opt"><input type="radio" name="omg' + i + '" value="t"><small>' + esc(who) + 'の値</small><b>' + esc(OM().showVal(o.c.t, o.d.f)) + '</b></label>' +
      '<label class="omg-opt"><input type="radio" name="omg' + i + '" value="m" checked><small>あなたの値</small><b>' + esc(OM().showVal(o.c.m, o.d.f)) + '</b></label></fieldset>').join('');
    const ok = await window.uiConfirm({ title: '⚠ ' + who + 'も同じところを直していました', lines: ['あなたが開いたあとに、' + who + 'が保存しています。同じところはどちらにしますか？ ほかの所の変更は、両方とも残ります。'], content: box, okLabel: '選んだとおりに保存', cancelLabel: who + 'の値にそろえる' });
    asks.forEach((o, i) => { const r = box.querySelector('input[name="omg' + i + '"]:checked'); pick[o.c.key] = ok && r ? r.value : 't'; });
    return pick;
  }
  function save(id, st, comment, opts) {
    opts = opts || {};
    const run = async () => {
      if (typeof window.cloudWriteCaseFields !== 'function') return false;
      const r0 = rowById(id), sv0 = r0 ? savedOf(r0) : null;
      const base = opts.base !== undefined ? opts.base : sv0;
      origStamp(st, sv0);   // 🚢 ETD・ETA のオリジナルを引き継ぐ／初めて入った日付を控える
      let before = sv0 ? JSON.parse(JSON.stringify(sv0)) : null, merged = st;   // まだ保存していない（ひな形のまま）なら作業の差は数えない
      const answers = {};
      const wopts = { comment: comment || '' };
      if (OM()) wopts.merge = async (fields, meta) => {
        let theirs = null;
        try { theirs = fields[FIELD] ? JSON.parse(fields[FIELD]) : null; } catch (e) { theirs = null; }
        if (!(theirs && Array.isArray(theirs.s))) theirs = null;
        const v = await mergeAsk(pk => Object.assign(OM().mergeSt(base, st, theirs, { tpl: () => fromTemplate(r0 && r0.data), pick: pk, def: opts.auto ? 't' : 'm' }), { mine: st, theirs }), meta, opts, answers);
        if (!v) return null;
        origStamp(v, theirs);
        before = theirs ? JSON.parse(JSON.stringify(theirs)) : null; merged = v;
        return { [FIELD]: JSON.stringify(v) };
      };
      const ok = await window.cloudWriteCaseFields(encodeURIComponent(id), { [FIELD]: JSON.stringify(st) }, wopts);
      if (ok) {
        histLog('q:' + id, before, merged);
        presSaved('q:' + id);
        if (typeof opts.done === 'function') { try { opts.done(merged); } catch (e) { /* 何もしない */ } }
      }
      return ok;
    };
    const p = _queue.then(run, run);
    _queue = p.catch(() => {});
    return p;
  }

  // ---------- 👀 同じ案件を開いている人・だれかが保存したら最新に（2026-12・ユーザーの選択「A＋B」の B・js/quote/ops-presence.js） ----------
  //   札：案件の見出しに「👀 田中さんも開いています」（3 人以上は「ほか N 人」）。
  //   知らせ：保存した人が「この案件を保存した」とだけ送る → 開いている人だけ、その案件 1 件ぶんを読み直し、
  //   自分が直していない所は最新に・直した所は重ねる（ops-merge.js）。変わった作業を光らせ、だれが変えたかを知らせる。
  //   文字を入力している間は読み直さない（入力欄が消えるため）。入力を終えたら読み直す。
  const recKey = () => !_cur ? '' : _cur.kind === 'job' ? 'j:' + _cur.jobId : 'q:' + _cur.id;
  function presSaved(key) { try { if (window.OpsPresence) window.OpsPresence.saved(key); } catch (e) { /* 何もしない */ } }
  function presPaint() {
    const P = window.OpsPresence, el = $('opmPeers'); if (!el) return;
    const k = recKey(); if (P) P.setKey(k);
    const os = P && k ? P.others(k) : [];
    el.hidden = !os.length;
    if (!os.length) { el.innerHTML = ''; el.removeAttribute('title'); return; }
    const nm = os.map(o => o.name || nameOf(o.email));
    const txt = nm[0] + ' さん' + (nm.length > 1 ? ' ほか ' + (nm.length - 1) + ' 人' : '') + 'も開いています';
    el.innerHTML = os.slice(0, 3).map(o => '<span class="opm-peer-av" aria-hidden="true">' + esc(String(o.name || o.email || '?').slice(0, 1)) + '</span>').join('') + '<span class="opm-peers-t">👀 ' + esc(txt) + '</span>';
    el.title = nm.join('、') + ' さんがこの案件を開いています。同時に直しても、ほかの所の変更は両方とも残ります';
    el.setAttribute('aria-label', '👀 ' + txt);
  }
  const PRS = { pend: null, busy: null };
  function editingNow() {
    const a = document.activeElement, m = $('opmModal');
    return !!(a && m && m.contains(a) && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable));
  }
  async function presOnSaved(p) {
    if (!p || !p.key || p.key !== recKey()) return;
    if (editingNow() || PRS.busy) { PRS.pend = p; return; }
    PRS.pend = null;
    PRS.busy = (async () => {
      await _queue.catch(() => {});   // 自分の保存が終わってから
      const cur = _cur; if (!cur || p.key !== recKey()) return;
      const c = client(); if (!c) return;
      let theirs = null, tpl = null;
      if (cur.kind === 'job') {
        let fr = null; try { fr = await c.from('ops_jobs').select('*').eq('id', cur.jobId).limit(1); } catch (e) { fr = null; }
        const r0 = fr && !fr.error && fr.data && fr.data[0]; if (!r0) return;
        const old = jobById(cur.jobId), raw = rawJob(r0);
        if (old) {   // まだ作業カードを保存していない行は、いま覚えている作業カードのまま（ひな形の id を変えない）
          if (!(raw.data.st && Array.isArray(raw.data.st.s)) && old.data.st) raw.data.st = old.data.st;
          raw.data.ships.forEach(sh => { const o = (old.data.ships || []).find(x => x.id === sh.id); if (!(sh.st && Array.isArray(sh.st.s)) && o && o.st) sh.st = o.st; });
        }
        const nj = normJob(raw), k = JOBS.list.findIndex(x => x.id === nj.id); if (k >= 0) JOBS.list[k] = nj;
        theirs = cur.shipId ? ((nj.data.ships || []).find(x => x.id === cur.shipId) || {}).st : nj.data.st;
      } else {
        if (typeof window.cloudReloadCaseFields !== 'function') return;
        const row = await window.cloudReloadCaseFields(cur.id); if (!row) return;
        theirs = savedOf(row); tpl = () => fromTemplate(row.data);
      }
      if (_cur !== cur || !theirs || !Array.isArray(theirs.s)) { renderTab(); return; }
      if (editingNow()) { PRS.pend = p; return; }
      const old = cur.st;
      const nst = deepSame(cur.st, cur.base) || !OM() ? theirs : OM().mergeSt(cur.base, cur.st, theirs, { tpl }).value;
      cur.base = JSON.parse(JSON.stringify(theirs));
      if (deepSame(nst, old)) { renderTab(); return; }
      cur.st = ensureDl(JSON.parse(JSON.stringify(nst)));
      const om = new Map((old.s || []).map(x => [x.id, x]));
      const changed = cur.st.s.filter(x => !deepSame(om.get(x.id), x));
      const dlCh = !deepSame(old.dl || [], cur.st.dl || []);
      render(); renderTab();
      changed.forEach(x => { const b = $('opmModal') && $('opmModal').querySelector('.opm-step-l[data-id="' + (window.CSS && CSS.escape ? CSS.escape(x.id) : x.id) + '"]'); const li = b && b.closest('.opm-step'); if (li) { li.classList.remove('ui-flash'); void li.offsetWidth; li.classList.add('ui-flash'); li.addEventListener('animationend', () => li.classList.remove('ui-flash'), { once: true }); } });
      const who = p.by && p.by !== me() ? (p.name || nameOf(p.by)) + ' さん' : 'ほかのメンバー';
      const what = changed.length ? '「' + changed[0].l + '」' + (changed.length > 1 ? 'ほか ' + (changed.length - 1) + ' 件' : '') : dlCh ? '予定（チェックポイント）' : 'この案件';
      toast('↻ ' + who + 'が' + what + 'を更新しました（画面を最新にしました）', 'info', 4500);
    })().finally(() => { PRS.busy = null; if (PRS.pend) { const q = PRS.pend; setTimeout(() => presOnSaved(q), 50); } });
    return PRS.busy;
  }
  if (window.OpsPresence) {
    window.OpsPresence.onChange(() => { if (_cur) presPaint(); });
    window.OpsPresence.onSaved(p => { presOnSaved(p); });
  }
  // 入力を終えたら、そのあいだに届いた知らせの分を読み直す
  document.addEventListener('focusout', () => setTimeout(() => { if (PRS.pend && !editingNow() && !PRS.busy) presOnSaved(PRS.pend); }, 300));

  // ---------- ③チェックリストの画面 ----------
  let _cur = null;   // 見積の進行＝{ id, st }／見積なしの進行＝{ kind:'job', jobId, shipId, st }
  // Design 61：［＋ 追加 ▾］の中身（作業の表の上の文字リンク・表の下の追加欄をまとめた）
  const ADD_MENU = '<button type="button" role="menuitem" data-opm="addopen">☑ 作業を追加</button>' +
    '<button type="button" role="menuitem" data-opm="import" title="メールやメモを貼り付けて、チェックポイント・作業を読み取って足す">📥 メール・メモから読み取る</button>' +
    '<button type="button" role="menuitem" data-opm="dladdopen">⛳ チェックポイントを追加</button>';
  function ensureModal() {
    if ($('opmModal')) return;
    const ov = document.createElement('div');
    ov.id = 'opmModal'; ov.className = 'opm-overlay'; ov.hidden = true;
    // Design 63：案件の画面＝［左の一覧（PC）］＋［頭（題・＋追加・📞・⋯）／タブ（作業・予定・メール・チャット・情報）／中身＋右の列］
    ov.innerHTML = '<div class="opm-box is63" role="dialog" aria-modal="true" aria-labelledby="opmTitle">' +
      '<aside class="opm-left" id="opmLeft" aria-label="案件の一覧" hidden></aside>' +
      '<div class="opm-cpane">' +
      '<div class="opm-head"><button type="button" class="opm-back" id="opmBack" data-opm="back" hidden>‹ 戻る</button><button type="button" class="opm-link opm-l-show" id="opmLShow" data-opm="lshow" hidden title="左に案件の一覧を出す">☰ 一覧を出す</button>' +
      '<div class="opm-head-t"><b id="opmTitle"></b><small id="opmSub"></small><span id="opmRef" class="o-refs"></span><span class="opm-peers" id="opmPeers" role="status" hidden></span><div class="opm-ships" id="opmShips" hidden></div></div>' +
      '<div class="opm-head-prog" id="opmHeadProg"></div>' +
      '<span class="opm-head-add" id="opmHeadAdd"><button type="button" class="opm-btn opm-head-ab" data-opm="menu" aria-haspopup="menu" aria-expanded="false" title="作業・チェックポイントを足す／メール・メモから読み取る">＋ 追加 ▾</button><div class="opm-menu opm-add-menu" role="menu" hidden>' + ADD_MENU + '</div></span>' +
      '<button type="button" class="opm-btn opm-head-call" id="opmHeadCall" data-ocall="open" hidden title="電話で話したことを、この案件のチャットにメモとして残す（次にやることは作業カードにできます）">📞 電話メモ</button>' +
      '<span class="opm-head-more"><button type="button" class="opm-more-b opm-head-mb" data-opm="headmore" aria-haspopup="menu" aria-expanded="false" aria-label="そのほかの操作" title="見積を開く・案件の形を変える・見せる／調べる">⋯</button><div class="opm-menu opm-head-menu" id="opmHeadMenu" role="menu" hidden></div></span>' +
      '<span class="opm-nav" id="opmNav" hidden><button type="button" class="opm-btn opm-nav-b" data-opm="navprev" aria-label="前の案件" title="前の案件（Alt+←）"><span class="opm-nav-pc">‹</span><span class="opm-nav-ph">∧</span></button><small class="opm-nav-n"></small><button type="button" class="opm-btn opm-nav-b" data-opm="navnext" aria-label="次の案件" title="次の案件（Alt+→）"><span class="opm-nav-pc">›</span><span class="opm-nav-ph">∨</span></button></span>' +
      '<button type="button" class="opm-x" data-opm="close" aria-label="閉じる">✕</button></div>' +
      '<div class="opm-tabs" id="opmTabs" role="tablist" aria-label="案件の中身"></div>' +
      '<div class="opm-cbody"><div class="opm-body" id="opmBody"></div>' +
      '<aside class="opm-drawer" id="opmDrawer" aria-label="作業カード" hidden></aside></div>' +
      '<div class="opm-phbar" id="opmPhBar"></div></div></div>';
    // 第 3 段：窓ではなく、進行管理の画面（#tab-ops）の中に #opsRoot のとなりで置く（#opsRoot の中は renderTab が書き直すので入れない）
    { const host = $('tab-ops'); if (host) { ov.classList.add('is-page'); ov.querySelector('.opm-box').removeAttribute('aria-modal'); ov.querySelector('.opm-box').setAttribute('role', 'region'); host.appendChild(ov); new MutationObserver(pageSync).observe(host, { attributes: true, attributeFilter: ['class'] }); } else document.body.appendChild(ov); }
    ov.addEventListener('click', e => {
      { const hm = e.target.closest && e.target.closest('.opm-head-more'); if (!hm || (e.target.closest && e.target.closest('#opmHeadMenu [data-opm]'))) headMenu(false); }
      if (e.target === ov) return isPage() ? undefined : close();
      const b = e.target.closest('[data-opm]'); if (!b) { if (!e.target.closest('.opm-menu')) closeMenus(); return; }
      const act = b.dataset.opm, i = +b.dataset.i;
      if (act !== 'menu') closeMenus();
      if (act === 'close') close();
      else if (act === 'navprev' || act === 'navnext') navGo(act === 'navprev' ? -1 : 1);
      else if (act === 'lgo') { if (b.dataset.key !== curKey()) openItem(caseList().find(x => x.key === b.dataset.key), true); }
      else if (act === 'lhide' || act === 'lshow') { try { localStorage.setItem(LEFT_KEY, act === 'lhide' ? '1' : '0'); } catch (er) { /* 何もしない */ } leftSync(); if (act === 'lshow') { const q = $('opmLeftQ'); if (q) q.focus(); } else { const bk = $('opmBack'); if (bk) bk.focus(); } }
      else if (act === 'shipgo') { const sid = b.dataset.sid; if (_cur && _cur.kind === 'job' && sid !== _cur.shipId) { const jid = _cur.jobId, tb = _cur.tab; pendFlush(); afterFlush(() => { _nextTab = tb === 'mail' ? 'work' : tb; openJobSteps(jid, sid); _nextTab = ''; }); } }
      else if (act === 'shipadd') { if (_cur && _cur.kind === 'job') { const jid = _cur.jobId; pendFlush(); afterFlush(async () => { await addShip(encodeURIComponent(jid)); const j = jobById(jid), sh = j && (j.data.ships || []).slice().sort((x, y) => String(y.at || '').localeCompare(String(x.at || '')))[0]; if (sh && _cur && _cur.jobId === jid) openJobSteps(jid, sh.id); }); } }
      else if (act === 'jobgo') { const jid = b.dataset.jid; if (_cur && _cur.jobId !== jid) { pendFlush(); afterFlush(() => openJobFromList(encodeURIComponent(jid))); } }
      else if (act === 'help') { _cur.help = !_cur.help; render(); }
      else if (act === 'ms') msOpen();
      else if (act === 'share') { const t = shareTargetOf(); if (t && typeof window.opsShareOpen === 'function') window.opsShareOpen(t); }
      else if (act === 'msgo') msGo(b.dataset.sid, b.dataset.dl);
      else if (act === 'split') splitFromQuote(b.dataset.pid);
      else if (act === 'regular') regularFromQuote(b.dataset.pid);
      else if (act === 'grow') { const jid = b.dataset.jid; afterFlush(() => growJob(jid)); }
      else if (act === 'refgo') {   // 見出しの［REF# を入れる］：📇 案件の情報の「番号・手がかり」へ
        setTab('info'); const m = $('opmBody').querySelector('.opm-ibox-ids'); if (m) { m.scrollIntoView({ block: 'start' }); const t = m.querySelector('input:not([type="hidden"]):not([disabled]), button[data-opm]'); if (t) t.focus(); }
      }
      else if (act === 'splitmerge') { const jid = b.dataset.jid; afterFlush(() => mergeSplits(encodeURIComponent(jid))); }
      else if (act === 'quote') { const pid = b.dataset.pid; pendFlush(); close(); openQuote(pid); }
      else if (act === 'openjob') { const jid = b.dataset.jid; close(); afterFlush(() => openJob(encodeURIComponent(jid))); }
      else if (act === 'bmall') { if (typeof window.bmShowForCarrier === 'function') window.bmShowForCarrier(b.dataset.name, e); }
      else if (act === 'bmadd') { if (typeof window.openAddBmModal === 'function') window.openAddBmModal({ carrier: b.dataset.name }); }
      else if (act === 'bmfile') { if (typeof window.bmOpenFilePath === 'function') window.bmOpenFilePath(b.dataset.path); }
      else if (act === 'menu') toggleMenu(b);
      else if (act === 'dltoggle') { if (_cur.tab !== 'plan') setTab('plan'); else if (window.matchMedia && matchMedia('(max-width: 759px)').matches) { _cur.pv = 'dl'; render(); } }   // チェックポイントの編集＝予定のタブの右の列
      else if (act === 'dladdopen') { _cur.dlOpen = true; _cur.dlAddOpen = true; if (window.matchMedia && matchMedia('(max-width: 759px)').matches) _cur.pv = 'dl'; setTab('plan'); const t = $('opmDlType'); if (t) t.focus(); }
      else if (act === 'tab') setTab(b.dataset.v);
      else if (act === 'mdopen') { if (typeof window.mdShowDetailPopup === 'function') window.mdShowDetailPopup(b.dataset.f, b.dataset.v); }
      else if (act === 'pv') { _cur.pv = b.dataset.v || 'tl'; _cur.zuSet = false; render(); }
      else if (act === 'back') goBack();
      else if (act === 'drclose') { drawerClose(); }
      else if (act === 'import') { if (typeof window.opsImportOpen === 'function') window.opsImportOpen(); }
      else if (act === 'addopen') { _cur.addOpen = true; render(); const t = $('opmAddIn'); if (t) { t.scrollIntoView({ block: 'center' }); t.focus(); } }
      else if (act === 'addclose') { _cur.addOpen = false; _cur.addDue = ''; _cur.addDk = null; render(); }
      else if (act === 'stepview') { setStepView(b.dataset.v === 'table' ? 'table' : 'tl'); render(); }
      else if (act === 'tlins') { _cur.addOpen = true; _cur.addDk = null; _cur.addDue = b.dataset.d || ''; render(); const t = $('opmAddIn'); if (t) { t.scrollIntoView({ block: 'center' }); t.focus(); } }
      else if (act === 'rtall' || act === 'rtseg' || act === 'rtgo') rtAct(act, b);
      else if (act === 'tlinsdk') { const dl = dlOf(_cur.st).find(d => d.id === b.dataset.dl); if (!dl) return; _cur.addOpen = true; _cur.addDue = ''; _cur.addDk = { id: dl.id, p: b.dataset.p === 'after' ? 'after' : 'before' }; render(); const t = $('opmAddIn'); if (t) { t.scrollIntoView({ block: 'center' }); t.focus(); } }
      else if (act === 'adddk0') { _cur.addDk = null; render(); const t = $('opmAddIn'); if (t) t.focus(); }
      else if (act === 'adddue0') { _cur.addDue = ''; render(); const t = $('opmAddIn'); if (t) t.focus(); }
      else if (act === 'grp') { const g = b.dataset.g; _cur.grp = _cur.grp || {}; _cur.grp[g] = !grpOpen(g); render(); }
      else if (act === 'ptab') setTab(b.dataset.v === 'plan' ? 'plan' : 'work');
      else if (act === 'addfocus') { const t = $('opmAddIn'); if (t) { t.scrollIntoView({ block: 'center' }); t.focus(); } }
      else if (act === 'aiinfo') { const k = b.dataset.kind + ':' + b.dataset.id; _cur.aiOpen = _cur.aiOpen === k ? '' : k; render(); }
      else if (/^ai(ok|undo|take|drop|wok)$/.test(act)) aiAct(act, b.dataset.kind, b.dataset.id);
      else if (act === 'aimail') aiMailGo(b.dataset.c, b.dataset.kind, b.dataset.id);
      else if (act === 'dueclear') setDue(i, '');
      else if (act === 'dlclear') dlSetDate(i, '');
      else if (act === 'dlorig') dlOrigToCur(i);
      else if (act === 'duefocus') { const t = $('opmModal').querySelector('.opm-due[data-i="' + i + '"]'); if (t) { t.focus(); try { t.showPicker(); } catch (e) {} } }
      else if (act === 'whofocus') { const x = _cur.st.s[i]; if (x) { _cur.open = x.id; onOpenCard(); render(); const w = $('opmModal').querySelector('.opc-who'); if (w) w.focus(); } }
      else if (act === 'toggle') toggle(i);
      else if (act === 'up') move(i, -1);
      else if (act === 'down') move(i, 1);
      else if (act === 'del') del(i);
      else if (act === 'tocp') toCheckpoint(i);
      else if (act === 'dup') dup(i);
      else if (act === 'add') add();
      else if (act === 'prenew') addLinked(i, b.dataset.s === '1');
      else if (act === 'prenewx') { _cur.preNew = null; render(); }
      else if (act === 'rename') rename(i);
      else if (act === 'cardrename') cardRename(i, b);
      else if (act === 'reset') { headMenu(false); reset(); }
      else if (act === 'inhuse') inhApply(inhBest());
      else if (act === 'inhpick') { headMenu(false); inhPickOpen(); }
      else if (act === 'inhno') inhNo();
      else if (act === 'headmore') headMenu($('opmHeadMenu').hidden);
      else if (act === 'manual') manualOpen();
      else if (act === 'caselink') { headMenu(false); caseLinkShareCur(); }
      else if (act === 'testtoggle' || act === 'testreport') { headMenu(false); if (typeof window.opsTestAct === 'function') window.opsTestAct(act, curKey()); }
      else if (act === 'ws') setTab('info');
      else if (act === 'wsaddopen') { _cur.wsAdd = !_cur.wsAdd; render(); const u = $('opmDrawer') && $('opmDrawer').querySelector('.opw-ln-u'); if (u) u.focus(); }
      else if (act === 'wsaddclose') { _cur.wsAdd = false; render(); }
      else if (act === 'wslnadd') wsAddLinks();
      else if (act === 'wslndel') wsDelLink(+b.dataset.k);
      else if (act === 'wsren') wsRename(+b.dataset.k);
      else if (act === 'wsrensave') { const t = $('opmDrawer').querySelector('.opw-ren'); wsRenameSave(+b.dataset.k, t ? t.value : ''); }
      else if (act === 'wsmlname') wsMlName(b.dataset.u);
      else if (act === 'wsmlkeep') { const d = $('opmDrawer'), t = d && d.querySelector('.opw-ml-ren'), kd = d && d.querySelector('.opw-ml-kd'); wsMlKeep(b.dataset.u, t ? t.value : '', kd ? kd.value : ''); }
      else if (act === 'wsmlcancel') { _cur.wsMlEdit = ''; render(); }
      else if (act === 'wsmlhide') wsMlHide(b.dataset.u);
      else if (act === 'wsmlunhide') wsMlUnhide();
      else if (act === 'wsmlnoise') { _cur.wsMlNoise = !_cur.wsMlNoise; render(); }
      else if (act === 'wsmlreload') wsMlLoad(true);
      else if (act === 'wsbm') wsToBm(b.dataset.u, b.dataset.t || '');
      else if (act === 'wsfopen') wsOpenFile(b.dataset.id, false);
      else if (act === 'wsfdl') wsOpenFile(b.dataset.id, true);
      else if (act === 'wsfdel') wsDelFile(b.dataset.id, true);
      else if (act === 'wsfdel1') wsDelFile(b.dataset.id, false);
      else if (act === 'wsver') { _cur.wsVer = _cur.wsVer === b.dataset.id ? '' : b.dataset.id; render(); }
      else if (act === 'wsctn') wsCtnLive(+b.dataset.n || 1);
      else if (act === 'wscp') wsCpGo(b.dataset.a, +b.dataset.n || 1);
      else if (act === 'wsgomore') { setTab('info'); const m = $('opmBody').querySelector('.opm-ibox-ids'); if (m) { m.scrollIntoView({ block: 'start' }); const k = m.querySelector('.oid-in'); if (k) k.focus(); } }
      else if (act === 'list') { close(); opsGoTab('active'); }
      else if (act === 'card') { if (b.classList.contains('opm-dr-back') || b.classList.contains('opc-close')) drawerClose(); else toggleCard(b.dataset.id); }   // スマホの全画面の作業カードの ‹／✕ は閉じる（Design 63 で toggleCard がいつも開く形になり、戻れなくなっていた）
      else if (act === 'wstate') setWState(i, b.dataset.v);
      else if (act === 'dkp') { if (readOnly()) return; const x = _cur.st.s[i]; if (!x || !x.dk) return; const p = b.dataset.v === 'after' ? 'after' : 'before'; if ((p === 'after') === isAft(x)) return; setDk(x, x.dk, p); commit(); }
      else if (act === 'core') { headMenu(false); setCore(i, b.dataset.v === '1'); }
      else if (act === 'kind') setKind(i, b.dataset.v);
      else if (act === 'predel') setPre(i, b.dataset.id, false);
      else if (act === 'sucdel') setPre(i, b.dataset.id, false, true);
      else if (act === 'lnadd') addLinks(i);
      else if (act === 'lndel') delLink(i, +b.dataset.k);
      else if (act === 'whome') setWho(i, me());
      else if (act === 'gedit') { _cur.gedit = b.dataset.id + '|' + (b.dataset.s || 'all') + '|' + (b.dataset.k || ''); _cur.gnew = false; _cur.gpre = ''; _cur.gsrc = null; render(); const ta = $('opmModal').querySelector('.opc-g-in'); if (ta) ta.focus(); }
      else if (act === 'gadd') { const x = _cur.st.s[i]; if (x) { _cur.gedit = x.id + '|' + defScope(x) + '|' + (b.dataset.k || ''); _cur.gnew = true; _cur.gpre = ''; _cur.gsrc = null; render(); const ta = $('opmModal').querySelector('.opc-g-in'); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } } }
      else if (act === 'gscope') { const p0 = (_cur.gedit || '').split('|'); const ta = $('opmModal').querySelector('.opc-g-in'); if (ta && _cur.gpre === '') _cur.gpre = ''; _cur.gedit = p0[0] + '|' + (b.dataset.s || 'all') + '|' + (p0[2] || ''); render(); const t2 = $('opmModal').querySelector('.opc-g-in'); if (t2) t2.focus(); }
      else if (act === 'gcancel') { _cur.gedit = ''; _cur.gnew = false; _cur.gpre = ''; _cur.gsrc = null; render(); }
      else if (act === 'gsave') saveGuide(i, b.dataset.s || 'all', b.dataset.k || '');
      else if (act === 'gdel') delGuide(i, b.dataset.s || 'all', b.dataset.k || '');
      else if (act === 'gup') upGuide(i, b.dataset.k || '');
      else if (act === 'chip') { const x = _cur.st.s[i]; if (x) { const c = b.dataset.c; _cur.chip = _cur.chip && _cur.chip.id === x.id && _cur.chip.c === c ? null : { id: x.id, c }; render(); } }
      else if (act === 'recopen') { const id = b.dataset.id; _cur.rec = _cur.rec || {}; _cur.rec[id] = true; _cur.ctab = _cur.ctab || {}; _cur.ctab[id] = 'rec'; if (_cur.open !== id) toggleCard(id); else render(); }
      else if (act === 'rec') { const id = b.dataset.id; _cur.rec = _cur.rec || {}; _cur.rec[id] = !_cur.rec[id]; render(); }
      else if (act === 'ctab') { _cur.ctab = _cur.ctab || {}; _cur.ctab[b.dataset.id] = b.dataset.v; render(); }
      else if (act === 'recwrite') { const id = b.dataset.id; _cur.rec = _cur.rec || {}; _cur.rec[id] = true; _cur.ctab = _cur.ctab || {}; _cur.ctab[id] = 'rec'; render(); const ta = $('opmModal').querySelector('.opc-n-in[data-i="' + i + '"]'); if (ta) ta.focus(); }
      else if (act === 'promote') promote(i, b.dataset.t, b.dataset.id);
      else if (act === 'sadd') { const x = _cur.st.s[i]; if (x) { _cur.sampleAdd = { id: x.id, scope: defScope(x) }; render(); } }
      else if (act === 'sscope') { if (_cur.sampleAdd) { _cur.sampleAdd.scope = b.dataset.s || 'all'; render(); } }
      else if (act === 'scancel') { _cur.sampleAdd = null; render(); }
      else if (act === 'scopy') sampleCommit(i, null);
      else if (act === 'nadd') addNote(i);
      else if (act === 'ndel') delNote(b.dataset.id);
      else if (act === 'fopen') openFile(b.dataset.id, false);
      else if (act === 'fdl') openFile(b.dataset.id, true);
      else if (act === 'fdel') delFile(b.dataset.id);
      else if (act === 'dladd') dlAdd();
      else if (act === 'dlai') { if (typeof window.calAiOpen === 'function') window.calAiOpen({ target: 'ops' }); }
      else if (act === 'dlsync') dlSyncFix(i, b.dataset.v);
      else if (act === 'dlapply') { dlSetDate(i, b.dataset.v, '🛰 COLINS'); }
      else if (act === 'dlignore') { if (readOnly()) return; const x = dlOf(_cur.st)[i]; if (x) { x.cx = b.dataset.v; commit(); } }
      else if (act === 'dldel') dlDel(i);
      else if (act === 'dlrename') { $('opmModal').querySelectorAll('.opm-menu:not([hidden])').forEach(m => { m.hidden = true; }); dlRename(b.dataset.dl, b); }
    });
    ov.addEventListener('change', e => {
      const t = e.target;
      if (t.matches('.opm-due')) setDue(+t.dataset.i, t.value);
      if (t.matches('.opc-due')) setDue(+t.dataset.i, t.value);
      if (t.matches('.opc-sample-in')) { const fl = Array.from(t.files || []); t.value = ''; sampleCommit(+t.dataset.i, fl); }
      else if (t.matches('.opc-who')) setWho(+t.dataset.i, t.value);
      else if (t.matches('.opc-pre-add, .opc-suc-add') && t.value === '__new') { const x = _cur.st.s[+t.dataset.i]; if (x) { _cur.preNew = { id: x.id, suc: t.matches('.opc-suc-add') }; render(); const n = $('opmModal').querySelector('.opc-pre-new'); if (n) n.focus(); } }
      else if (t.matches('.opc-pre-add') && t.value) setPre(+t.dataset.i, t.value, true);
      else if (t.matches('.opc-suc-add') && t.value) setPre(+t.dataset.i, t.value, true, true);
      else if (t.matches('.opc-sv')) { if (readOnly()) return; const x = _cur.st.s[+t.dataset.i]; if (!x) return; const v = t.value.trim().slice(0, 80); if ((x.sv || '') === v) return; if (v) x.sv = v; else delete x.sv; _cur.gedit = ''; commit(); }
      else if (t.matches('.opc-f-in')) { const fl = Array.from(t.files || []); t.value = ''; uploadFiles(+t.dataset.i, fl); }
      else if (t.matches('.opw-f-in')) { const fl = Array.from(t.files || []); t.value = ''; wsUpload(fl); }
      else if (t.matches('.opw-rep-in')) { const fl = Array.from(t.files || []).slice(0, 1); t.value = ''; wsUpload(fl, t.dataset.name); }
      else if (t.matches('.opw-kd-sel')) wsSetKind(+t.dataset.k, t.value);
      else if (t.matches('.opc-ir')) { if (readOnly()) return; const x = _cur.st.s[+t.dataset.i]; if (!x) return; const v = t.value.trim().slice(0, 400); if ((x.ir || '') === v) return; if (v) x.ir = v; else delete x.ir; commit(v ? '⚠ 業務：イレギュラー「' + x.l + '」：' + v : ''); }
      else if (t.matches('.opc-bn')) { if (readOnly()) return; const x = _cur.st.s[+t.dataset.i]; if (x) { const v = t.value.trim().slice(0, 80); if (v) x.bn = v; else delete x.bn; commit(); } }
      else if (t.matches('.opc-wn')) { if (readOnly()) return; const x = _cur.st.s[+t.dataset.i]; if (x) { x.wn = t.value.trim().slice(0, 80); commit(); } }
      else if (t.matches('.opc-dk')) { if (readOnly()) return; const x = _cur.st.s[+t.dataset.i]; if (x) { setDk(x, t.value); commit(); } }
      else if (t.matches('.opm-dl-d')) dlSetDate(+t.dataset.i, t.value);
      else if (t.matches('.opm-dl-note')) { if (readOnly()) return; const x = dlOf(_cur.st)[+t.dataset.i]; if (x) { x.note = t.value.trim().slice(0, 80); commit(); } }
      else if (t.matches('.opm-dl-ok')) { if (readOnly()) return; const x = dlOf(_cur.st)[+t.dataset.i]; if (x) { x.ok = t.checked; commit(); } }
      else if (t.id === 'opmDlType') { const f = $('opmDlFree'); if (f) f.hidden = t.value !== 'free'; }
    });
    ov.addEventListener('pointerdown', e => {
      const g = e.target.closest && e.target.closest('.opm-grip');
      if (g && !g.classList.contains('is-auto')) { dragStart(e, g); return; }
      // 作業と予定をドラッグでつなぐ（PC だけ・2026-12）：期限で自動に並ぶ作業（📅）は、つなぐためだけにつかめる／右の「📅 予定」からも作業へ運べる
      if (g && g.closest('.opm-step:not(.is-done)')) { lkPress(e, 'step', g.closest('.opm-step')); return; }
      const pr = e.target.closest && e.target.closest('.opm-side .opm-plan-r[data-dl]:not([data-dl=""]), #opmDrawer .opm-dl-row[data-dl] .opm-dl-l');
      if (pr) { lkPress(e, 'dl', pr.closest('[data-dl]')); return; }
      // スマホ・タブレット（指）：作業カードの右の「つまみ」⠿ だけで運ぶ（ほかの所は今までどおりスクロール・2026-12）
      const tg = e.target.closest && e.target.closest('.opm-tlc-grip');
      if (tg && tg.closest('.opm-tlc:not(.is-done)')) { lkPress(e, 'step', tg.closest('.opm-tlc'), true); return; }
      // 予定のタブ（Design 63）：時間の線の作業（名前の所）をつかんで、右のチェックポイントの行へ
      const tc = e.target.closest && e.target.closest('.opm-tlc:not(.is-done)');
      if (tc && !e.target.closest('input, select, label, textarea, .opm-chk, .opm-tlc-due')) lkPress(e, 'step', tc);
    });
    // 期限の文字（「12/1 明日」「未定」）を押したら日付の選択を開く
    ov.addEventListener('click', e => { const t = e.target; if (t.matches && t.matches('.opm-due-w .opm-due') && !t.disabled) { try { t.showPicker(); } catch (er) {} } });
    // 左の一覧：探す（最初の画面の検索と同じ TAB.q）・↑↓ で案件を移る
    ov.addEventListener('input', e => { if (e.target.id !== 'opmLeftQ') return; TAB.q = e.target.value; leftRender(); });
    ov.addEventListener('keydown', e => {
      const li = e.target.closest && e.target.closest('#opmLeft .opm-li');
      if (li && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        const all = [...$('opmLeft').querySelectorAll('.opm-li')], i = all.indexOf(li), n = all[i + (e.key === 'ArrowDown' ? 1 : -1)];
        if (n) { e.preventDefault(); n.focus(); }
        return;
      }
      if (e.target.id === 'opmLeftQ' && e.key === 'ArrowDown') { const f = $('opmLeft').querySelector('.opm-li'); if (f) { e.preventDefault(); f.focus(); } }
    });
    ov.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.id === 'opmAddIn' && !e.isComposing) { e.preventDefault(); add(); }
      else if (e.key === 'Enter' && !e.isComposing && e.target.matches && e.target.matches('.opc-ln-u, .opc-ln-t')) { e.preventDefault(); addLinks(+e.target.dataset.i); }
      else if (e.key === 'Enter' && !e.isComposing && e.target.matches && e.target.matches('.opw-ln-u, .opw-ln-t')) { e.preventDefault(); wsAddLinks(); }
      else if (e.target.matches && e.target.matches('.opw-ml-ren') && !e.isComposing && (e.key === 'Enter' || e.key === 'Escape')) {
        e.preventDefault(); e.stopPropagation();
        if (e.key === 'Enter') { const kd = $('opmDrawer').querySelector('.opw-ml-kd'); wsMlKeep(e.target.dataset.u, e.target.value, kd ? kd.value : ''); } else { _cur.wsMlEdit = ''; render(); }
      }
      else if (e.target.matches && e.target.matches('.opw-ren') && !e.isComposing && (e.key === 'Enter' || e.key === 'Escape')) {
        e.preventDefault(); e.stopPropagation();
        if (e.key === 'Enter') wsRenameSave(+e.target.dataset.k, e.target.value); else { _cur.wsEdit = null; render(); }
      }
      else if (e.target.matches && e.target.matches('.opc-pre-new') && !e.isComposing) {
        if (e.key === 'Enter') { e.preventDefault(); addLinked(+e.target.dataset.i, e.target.dataset.s === '1'); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); _cur.preNew = null; render(); }
      }
    });
    // 添付ファイルの欄へドラッグ＆ドロップ
    ov.addEventListener('dragover', e => { const z = e.target.closest && e.target.closest('.opw-files.is-drop'); if (!z) return; e.preventDefault(); z.classList.add('is-drag'); });
    ov.addEventListener('dragleave', e => { const z = e.target.closest && e.target.closest('.opw-files.is-drop'); if (z && !z.contains(e.relatedTarget)) z.classList.remove('is-drag'); });
    ov.addEventListener('drop', e => { const z = e.target.closest && e.target.closest('.opw-files.is-drop'); if (!z) return; e.preventDefault(); z.classList.remove('is-drag'); wsUpload(e.dataTransfer && e.dataTransfer.files); });
    ov.addEventListener('dragover', e => { const z = e.target.closest && e.target.closest('.opc-files'); if (!z || readOnlyFiles()) return; e.preventDefault(); z.classList.add('is-drag'); });
    ov.addEventListener('dragleave', e => { const z = e.target.closest && e.target.closest('.opc-files'); if (z && !z.contains(e.relatedTarget)) z.classList.remove('is-drag'); });
    ov.addEventListener('drop', e => { const z = e.target.closest && e.target.closest('.opc-files'); if (!z) return; e.preventDefault(); z.classList.remove('is-drag'); if (readOnlyFiles()) return; uploadFiles(+z.dataset.i, e.dataTransfer && e.dataTransfer.files); });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (e.target && e.target.matches && e.target.matches('#opmModal .opc-pre-new')) return;
      if (e.target && e.target.matches && e.target.matches('#opmModal .opm-rename')) return;   // 名前を直している欄は、その欄だけやめる（rename／cardRename の keydown）
      if ($('opsManual') && !$('opsManual').hidden) return;   // 📘 手順書が開いていれば、そちらを先に閉じる（ensureManual の keydown）   // 新しい作業の名前の欄は、その欄だけ閉じる（下の ov の keydown）
      if ($('opmMs') && !$('opmMs').hidden) { e.stopPropagation(); e.__opsHandled = true; msClose(); return; }   // 🗺 マイルストーンを先に閉じる
      if (isPage() && (($('ossModal') && !$('ossModal').hidden) || ($('ojModal') && !$('ojModal').hidden))) return;   // Design 63：上に開いた窓（🔗 関係者に見せるリンク・基本情報）は、その窓だけ閉じる（それぞれの keydown）
      if ($('opmModal') && !$('opmModal').hidden && !document.querySelector('.confirm-overlay') && (!isPage() || opsTabOn())) {
        if (isPage() && e.target && e.target.id === 'opmLeftQ' && e.target.value) return;   // 探す欄に字があれば、まず字を消す（ブラウザの決まり）
        e.stopPropagation(); e.__opsHandled = true;
        if ($('opmHeadMenu') && !$('opmHeadMenu').hidden) { headMenu(false); return; }
        if (closeMenus()) return;   // 開いている［⋯］を先に閉じる
        if (isPage() && _cur && _cur.tab === 'mail' && !drawerOpen()) { setTab(_cur.tabPrev || 'work'); return; }   // メール・チャットのタブ → 前のタブ（ブラウザの戻ると同じ）
        goBack();   // スマホの作業カード → 案件 → 元の画面（Design 63）
      }
    }, true);
    ov.addEventListener('toggle', e => { if (e.target.matches && e.target.matches('.opm-more') && _cur) _cur.moreOpen = e.target.open; }, true);
  }
  function readOnly() {
    if (!_cur) return true;
    if (typeof window.cloudIsLoggedIn === 'function' && !window.cloudIsLoggedIn()) return true;
    if (_cur.kind === 'job') return false;
    return !!(typeof window.cloudIsLockedByOther === 'function' && window.cloudIsLockedByOther(_cur.id));
  }
  // 行の［⋯］（Design 53）：中の項目は従来のボタン（data-opm）をそのまま並べる
  function closeMenus() {
    const ms = document.querySelectorAll('#opmModal .opm-menu:not([hidden])');
    ms.forEach(m => { m.hidden = true; const b = m.parentElement && m.parentElement.querySelector('[data-opm="menu"]'); if (b) b.setAttribute('aria-expanded', 'false'); });
    return ms.length > 0;
  }
  function toggleMenu(b) {
    const m = b.parentElement.querySelector('.opm-menu'); if (!m) return;
    const open = m.hidden; closeMenus();
    if (open) { m.hidden = false; b.setAttribute('aria-expanded', 'true'); fitMenu(m, b); const f = m.querySelector('button:not(:disabled)'); if (f) f.focus({ preventScroll: true }); }
  }
  // ［⋯］などの小窓を画面の中に収める（2026-12・スマホで下の行の小窓が画面の下・下の帯の裏にはみ出していた）
  // 下に入りきらず上のほうが広ければ上に開く。どちらにも入りきらなければ広いほうに開いて、小窓の中をスクロール。左右も画面の中へ寄せる
  function fitMenu(m, b) {
    m.classList.remove('is-up'); m.style.maxHeight = ''; m.style.overflowY = ''; m.style.transform = '';
    const vv = window.visualViewport, vTop = vv ? vv.offsetTop : 0, vH = vv ? vv.height : innerHeight, vW = document.documentElement.clientWidth || innerWidth;
    let bottom = vTop + vH;
    const bar = $('opmPhBar'); if (bar && !bar.hidden && bar.offsetParent && !bar.contains(m)) { const t = bar.getBoundingClientRect().top; if (t > vTop && t < bottom) bottom = t; }
    // 上の限り＝スクロールする箱の上の端（タブ・見出しの裏に入らない）
    let top = vTop;
    for (let e = b.parentElement; e && e !== document.body; e = e.parentElement) { const oy = getComputedStyle(e).overflowY; if ((oy === 'auto' || oy === 'scroll') && e.scrollHeight > e.clientHeight) { const t = e.getBoundingClientRect().top; if (t > top && t < bottom - 120) top = t; break; } }
    const br = b.getBoundingClientRect(), mh = m.scrollHeight + 2, gap = 8;
    const below = bottom - br.bottom - gap, above = br.top - top - gap;
    if (mh > below && above > below) { m.classList.add('is-up'); if (mh > above) { m.style.maxHeight = Math.max(120, above) + 'px'; m.style.overflowY = 'auto'; } }
    else if (mh > below) { m.style.maxHeight = Math.max(120, below) + 'px'; m.style.overflowY = 'auto'; }
    const r = m.getBoundingClientRect();
    if (r.right > vW - 4) m.style.transform = 'translateX(' + Math.round(vW - 4 - r.right) + 'px)';
    else if (r.left < 4) m.style.transform = 'translateX(' + Math.round(4 - r.left) + 'px)';
  }
  const dateIn = (cls, i, v, lbl, dis) => '<span class="opm-dw' + (v ? '' : ' is-empty') + '"><span class="opm-dw-un" aria-hidden="true">未定</span>' +
    '<input type="date" class="' + cls + '" data-i="' + i + '" value="' + esc(v || '') + '" aria-label="' + esc(lbl) + '"' + dis + '></span>';
  // ---- Design 61 段階 3：右からの引き出し（作業カード／予定の編集）。左の作業の表は見えたまま ----
  function drawerRender(st, ro, today) {
    const d = $('opmDrawer'), box = $('opmModal') && $('opmModal').querySelector('.opm-box'); if (!d || !box) return;
    // Design 63：右の列はタブで決まる（作業＝作業カード・予定＝チェックポイントの編集・情報＝リンク・ファイル・チャット＝なし）
    const tab = _cur.tab || 'work';
    const ox = tab === 'work' && _cur.open ? st.s.find(s => s.id === _cur.open) : null;
    const key = ox ? 'c:' + ox.id : tab === 'plan' ? 'plan' : tab === 'info' ? 'ws' : '';
    if (key === 'plan') _cur.dlOpen = true;   // 予定のタブの右の列は、チェックポイントの表を開いたまま
    const old = d.querySelector('.opm-dr-body'), keep = old && d.dataset.key === key ? old.scrollTop : 0;
    if (!key) { d.hidden = true; d.innerHTML = ''; d.dataset.key = ''; box.classList.remove('has-drawer'); return; }
    d.innerHTML = ox ? cardHtml(ox, st.s.indexOf(ox), st, ro) : key === 'ws' ? wsHtml(ro)
      : '<div class="opm-dr-head"><button type="button" class="opm-dr-back" data-opm="drclose" aria-label="チェックリストへ戻る">‹</button><div class="opc-head-t"><b>⛳ チェックポイントの編集</b><small>チェックポイントの日付・メモ・追加</small></div>' +
        '<button type="button" class="opm-btn opm-dr-ms" data-opm="ms" title="流れの図（マイルストーン）を見る">⤢ 図</button><button type="button" class="opm-x opm-dr-x" data-opm="drclose" aria-label="予定の編集を閉じる">✕</button></div>' +
        '<div class="opm-dr-body">' + dlSecHtml(st, ro, today) + '</div>';
    d.hidden = false; d.dataset.key = key; d.setAttribute('aria-label', ox ? '作業カード：' + ox.l : key === 'ws' ? 'ワークスペース' : 'チェックポイントの編集');
    box.classList.add('has-drawer');
    const nb = d.querySelector('.opm-dr-body'); if (nb && keep) nb.scrollTop = keep;
  }
  // 右の列はいつも出ている（Design 63）。スマホで作業カードを開いているときだけ「閉じる」＝作業の表へ戻る
  function isPhone() { return window.matchMedia && window.matchMedia('(max-width: 759px)').matches; }
  function drawerOpen() { return !!(_cur && (_cur.phCard || (isPhone() && _cur.tab === 'plan' && _cur.pv === 'dl'))); }
  function drawerClose() { if (!_cur) return; if (_cur.tab === 'plan' && _cur.pv === 'dl' && isPhone()) _cur.pv = 'tl'; _cur.phCard = false; _cur.chip = null; _cur.wsAdd = false; _cur.wsEdit = null; _cur.wsVer = ''; render(); }
  // ---- Design 61 段階 2：チェックリストの部品 ----
  // まとまり（止まっている作業・済んだ作業）を開いているか。済みは 4 件以上なら畳んで始める。開いた作業カードがあれば開く
  function grpOpen(g) {
    const o = (_cur && _cur.grp) || {};
    if (g in o) return !!o[g];
    if (g === 'done') return ((_cur && _cur.st && _cur.st.s) || []).filter(x => x.d).length < 4;
    return true;
  }
  // 📅 予定の箱：締め切り・作業の期限を日付の順に 1 行ずつ（過ぎた・今日・明日は橙）
  function planBoxHtml(st, today) {
    const all = allDls(st), ord = dlOrder(st, today, all);
    const ctx = _cur.kind === 'job' ? ctxTargets('job', _cur.jobId, _cur.shipId) : ctxTargets('case', _cur.id);
    const nCand = all.filter(x => !x.virt && dlCandShow(x, dlCand(x, ctx.ts, ctx.dir))).length;
    const nAi = all.filter(x => !x.virt && x.aic).length, nWarn = all.filter(x => !x.virt && x.aiw).length;
    const rows = ord.map(i => {
      const x = all[i], stt = dlState(st, x, today), lb = stripLeg(x.virt ? x.l : dlLabel(st, x));
      const hot = stt !== 'met' && stt !== 'ready' && x.d && x.d <= addDays(today, 1);
      return '<li><button type="button" class="opm-dlc opm-plan-r is-' + (x.d ? stt : 'none') + (hot ? ' is-hot' : '') + '" data-opm="msgo" data-sid="' + esc(x.virt ? x.sid : '') + '" data-dl="' + esc(x.virt ? '' : x.id) + '" title="' + esc(lb + (x.d ? '（' + relText(x.d, today) + '）' : '（日付は未定）')) + '">' +
        '<span class="opm-plan-l">' + (stt === 'met' ? '✓ ' : '') + (x.ai ? '<i class="opm-plan-ai" title="AI がメールから入れました（編集で確かめられます）">🤖</i> ' : '') + esc(lb) + '</span><span class="opm-plan-d">' + (x.d ? md(x.d) + (hot || stt === 'over' ? ' ' + relText(x.d, today) : '') : '未定') + '</span></button></li>';
    }).join('');
    return '<section class="opm-sbox opm-plan" aria-label="予定"><div class="opm-sbox-hd"><h5 class="opm-sbox-h">📅 予定</h5>' +
      '<span class="opm-sbox-acts"><button type="button" class="opm-link opm-msi-big" data-opm="ms" title="流れの図（マイルストーン）を大きく見る">⤢ 図</button> ・ ' +
      '<button type="button" class="opm-link opm-dl-edit" data-opm="dltoggle" aria-expanded="' + !!_cur.dlOpen + '" title="チェックポイントの日付・メモを直す／足す">' + (_cur.dlOpen ? '編集を閉じる' : '編集') + '</button></span></div>' +
      (rows ? '<ol class="opm-plan-l-w">' + rows + '</ol>' : '<p class="opm-sbox-none">まだありません。チェックポイントや作業の期限に日付を入れると、ここに並びます。</p>') +
      (nCand ? '<button type="button" class="opm-link opm-plan-cand" data-opm="dltoggle">🛰 COLINS の新しい日付 ' + nCand + '</button>' : '') +
      (nAi ? '<button type="button" class="opm-link opm-plan-cand is-ai" data-opm="dltoggle" title="メールの日付のうち、人の日付と違う・ほかの日付と合わないため、まだ入れていないもの">🤖 メールの日付の候補 ' + nAi + '</button>' : '') +
      (nWarn ? '<button type="button" class="opm-link opm-plan-cand is-warn" data-opm="dltoggle" title="訂正・取り消しのメールが来ているチェックポイント">⚠ 訂正のメール ' + nWarn + '</button>' : '') + '</section>';
  }
  // 🗺 時間の線のとき：予定の箱は出さないので、COLINS・AI の日付の知らせだけ線の上に出す
  function planNoticeHtml(st) {
    const all = allDls(st), ctx = _cur.kind === 'job' ? ctxTargets('job', _cur.jobId, _cur.shipId) : ctxTargets('case', _cur.id);
    const nCand = all.filter(x => !x.virt && dlCandShow(x, dlCand(x, ctx.ts, ctx.dir))).length;
    const nAi = all.filter(x => !x.virt && x.aic).length, nWarn = all.filter(x => !x.virt && x.aiw).length;
    const h = (nCand ? '<button type="button" class="opm-link opm-plan-cand" data-opm="dltoggle">🛰 COLINS の新しい日付 ' + nCand + '</button>' : '') +
      (nAi ? '<button type="button" class="opm-link opm-plan-cand is-ai" data-opm="dltoggle" title="メールの日付のうち、人の日付と違う・ほかの日付と合わないため、まだ入れていないもの">🤖 メールの日付の候補 ' + nAi + '</button>' : '') +
      (nWarn ? '<button type="button" class="opm-link opm-plan-cand is-warn" data-opm="dltoggle" title="訂正・取り消しのメールが来ているチェックポイント">⚠ 訂正のメール ' + nWarn + '</button>' : '');
    return h ? '<div class="opm-tl-notes">' + h + '</div>' : '';
  }
  // 作業名の下の小さな字（Design 61：札をやめて 1 行に。担当・締め切りは右の列）
  function stepMeta(x, st) {
    const b = [], k = kindOf(x);
    if (k === 'extc') b.push('<span class="opm-mt is-ext" title="お客様がする作業（こちらは確認するだけ）">🙋 お客様の作業</span>');
    else if (k === 'exts') b.push('<span class="opm-mt is-ext" title="サブコンがする作業（こちらは確認するだけ）">🤝 サブコンの作業' + (x.sv ? '：' + esc(x.sv) : '') + '</span>');
    else if (k === 'irr') b.push('<span class="opm-mt is-irr" title="' + esc('予定外に発生した作業' + (x.ir ? '：' + x.ir : '')) + '">⚠ イレギュラー</span>');
    if (x.ph && !x.d) b.push('<span class="opm-mt opm-b-ph" title="' + esc('電話メモから作った作業（' + x.ph + '）・元のメモは案件のチャット') + '">📞 電話メモから</span>');
    if (x.sm && !x.d) b.push('<span class="opm-mt opm-b-ml opm-b-sm" title="' + esc('案件チャットの 📝 まとめ（' + ({ done: '決まったこと', wait: '待っていること', next: '次にやること' }[x.sm.k] || '') + '）から作った作業\n「' + (x.sm.t || '') + '」\nAI のまとめです。元のメールで確かめてください') + '">📝 まとめから</span>');
    if (x.ml && !x.d) b.push(x.ml.c
      ? '<button type="button" class="opm-mt opm-b-ml opm-b-go" data-opm="aimail" data-c="' + esc(x.ml.c) + '" data-kind="ml" data-id="' + esc(x.id) + '" title="' + esc('メールの頼みごとから作った作業' + (x.ml.f ? '（' + x.ml.f + '）' : '') + (x.ml.dn ? '\n期限：' + x.ml.dn : '') + (x.ml.q ? '\n「' + x.ml.q + '」' : '') + '\n押すと元のメールを開きます') + '">✉ メールから' + (x.ml.dn ? '：' + esc(x.ml.dn) : '') + ' ›</button>'
      : '<span class="opm-mt opm-b-ml" title="' + esc('メールの頼みごとから作った作業' + (x.ml.f ? '（' + x.ml.f + '）' : '') + (x.ml.dn ? '\n期限：' + x.ml.dn : '') + (x.ml.q ? '\n「' + x.ml.q + '」' : '') + '\n元のメールは案件のチャット') + '">✉ メールから' + (x.ml.dn ? '：' + esc(x.ml.dn) : '') + '</span>');
    if (x.ai) b.push(aiTagHtml('s', x));
    if (x.aid && !x.d) b.push(aiTagHtml('due', x));
    if (x.aiw) b.push(aiwTagHtml('s', x));
    if (x.core && !x.d) b.push('<span class="opm-mt is-core" title="コアポイント：済むまで、それより後の作業はすべて止まります">🏐 ' + esc(ballOf(x, curCustomer())) + '</span>');
    else if (x.core) b.push('<span class="opm-mt" title="コアポイント（済み）">🏐 コアポイント</span>');
    { const w = waitingOn(st, x); if (w.length && !blockedBy(st, x)) b.push('<span class="opm-mt is-pre" title="' + esc('前の作業が済んでから：' + w.map(p => p.l).join('、')) + '">⛓ 待ち：' + esc(w.map(p => stripLeg(p.l)).join('・')) + '</span>'); }
    if (!x.d && x.w === 'doing') b.push('<span class="opm-mt is-doing">作業中</span>');
    if (!x.d && x.w === 'wait') b.push('<span class="opm-mt is-wait" title="返事待ち">⏳ 返事待ち' + (x.wn ? '：' + esc(x.wn) : '') + '</span>');
    const dl = x.dk ? dlOf(st).find(d => d.id === x.dk) : null;
    if (dl && !x.d && dlDiff(x, dl)) b.push('<span class="opm-mt is-diff" title="つないだチェックポイントと、この作業の期限の日付が違います（作業カードでそろえられます）">⚠ ' + esc(stripLeg(dlLabel(st, dl))) + 'と違う</span>');
    { const rc = recChipsHtml(x); if (rc) b.push(rc); }
    if (hasGuide(x)) b.push('<span class="opm-mt" title="手順メモがあります">📖</span>');
    if (x.d && x.at) b.push('<span class="opm-mt opm-done-by">' + esc(whenText(x.at)) + (x.by ? ' ' + esc(nameOf(x.by)) : '') + ' が完了' + (x.src ? '（' + esc(x.src) + '）' : '') + '</span>');
    return b.length ? '<span class="opm-meta">' + b.join('<i aria-hidden="true"> ・ </i>') + '</span>' : '';
  }
  // 🗂 この案件の記録に書いたもの（やりとり・リンク・添付）の札。押すと作業カードの記録を開く（2026-12・ユーザー「記録に書き込んだら時間の線・表の両方にチップ」）
  function recChipsHtml(x) {
    const n = notesOf(x).length, nl = linksOf(x).length, nf = filesOf(x).length;
    if (!n && !nl && !nf) return '';
    const lst = n ? notesOf(x)[n - 1] : null, tip = '記録：' + [n ? 'やりとり ' + n : '', nl ? 'リンク ' + nl : '', nf ? '添付 ' + nf : ''].filter(Boolean).join('・') + (lst ? '\n最新：' + String(lst.body || '').slice(0, 60) : '') + '\n押すと記録を開く';
    return '<button type="button" class="opm-rec" data-opm="recopen" data-id="' + esc(x.id) + '" title="' + esc(tip) + '">' +
      (n ? '<span>💬 ' + n + '</span>' : '') + (nl ? '<span>🔗 ' + nl + '</span>' : '') + (nf ? '<span>📎 ' + nf + '</span>' : '') + '</button>';
  }
  function stepLiHtml(x, i, st, sm, ro, today, hid) {
    const isNext = sm.next === x, open = _cur.open === x.id;
    const dueTxt = x.due ? md(x.due) + (x.due < today ? ' 過ぎ' : x.due === today ? ' 今日' : x.due === addDays(today, 1) ? ' 明日' : '') : '';
    const dl = x.dk ? dlOf(st).find(d => d.id === x.dk) : null;
    return '<li class="opm-step' + (x.d ? ' is-done' : '') + (isNext ? ' is-next' : '') + (open ? ' is-open' : '') + (x.w === 'wait' && !x.d ? ' is-wait' : '') + (kindOf(x) ? ' is-k-' + kindOf(x) : '') + (x.core ? ' is-core' : '') + (blockedBy(st, x) ? ' is-blocked' : '') + (hid ? ' is-gh' : '') + '" data-i="' + i + '">' +
      (ro || st.s.length < 2 ? '<span class="opm-grip-sp" aria-hidden="true"></span>' : x.d ? '<span class="opm-grip is-auto" title="済んだ作業は一番下にまとめて並びます" aria-label="済んだ作業は下にまとめて並びます">✓</span>' : isAutoStep(x) ? '<span class="opm-grip is-auto" title="期限のある作業は、期限の早い順に自動で並びます（パソコンでは、右の「📅 予定」へドラッグするとつなげます）" aria-label="期限の順に自動で並びます">📅</span>' : '<span class="opm-grip" data-i="' + i + '" title="ドラッグで並べ替え（パソコンでは、右の「📅 予定」へ落とすとつなげます）" aria-hidden="true">⠿</span>') +
      '<button type="button" class="opm-chk" data-opm="toggle" data-i="' + i + '" role="checkbox" aria-checked="' + x.d + '"' + (ro ? ' disabled' : '') + ' title="' + (x.d ? '完了を取り消す' : '完了にする') + '">' + (x.d ? '✓' : '') + '</button>' +
      '<div class="opm-step-main"><button type="button" class="opm-step-l" data-opm="card" data-id="' + esc(x.id) + '" aria-expanded="' + open + '" title="' + (open ? '作業カードを閉じる' : '作業カード（手順・担当・やりとり・リンク・添付）を開く') + '">' + (isNext ? '<em class="opm-next-tag">次</em>' : '') + esc(x.l) + '</button>' +
        stepMeta(x, st) + (x.ai && _cur.aiOpen === 's:' + x.id ? aiPopHtml('s', x, ro) : '') + (x.aid && _cur.aiOpen === 'due:' + x.id ? aiPopHtml('due', x, ro) : '') + (x.aiw && _cur.aiOpen === 'ws:' + x.id ? aiwPopHtml('s', x, ro) : '') + '</div>' +
      '<div class="opm-step-due' + dueCls(x.d ? '' : x.due, today) + (x.due && !x.d && x.due === addDays(today, 1) ? ' is-tmr' : '') + '">' +
        (x.d ? '<span class="opm-dash">—</span>' : '<label class="opm-due-w' + (x.due ? '' : ' is-empty') + '"><span class="opm-due-t">' + (dueTxt ? esc(dueTxt) : '未定') + '</span>' +
          '<input type="date" class="opm-due" data-i="' + i + '" value="' + esc(x.due || '') + '" aria-label="' + esc(x.l) + 'の期限"' + (ro ? ' disabled' : '') + '></label>') +
        (dl && !x.d ? '<small class="opm-due-dl" title="つないだチェックポイント">📅 ' + esc(stripLeg(dlLabel(st, dl))) + '</small>' : '') + '</div>' +
      '<div class="opm-step-who">' + (x.who ? esc(nameOf(x.who)) : (x.d ? '' : '<span class="is-none">担当なし</span>')) + '</div>' +
      '<div class="opm-step-more"><button type="button" class="opm-more-b" data-opm="menu" aria-haspopup="menu" aria-expanded="false" aria-label="この作業の操作" title="この作業の操作">⋯</button>' +
        '<div class="opm-menu" role="menu" hidden>' +
          '<button type="button" role="menuitem" data-opm="card" data-id="' + esc(x.id) + '">' + (open ? '詳細を閉じる' : '詳細を開く') + '</button>' +
          (ro ? '' : '<button type="button" role="menuitem" data-opm="rename" data-i="' + i + '">名前を変える</button>' +
            (x.d ? '' : '<button type="button" role="menuitem" data-opm="duefocus" data-i="' + i + '">期限を変える</button>' +
              (x.due ? '<button type="button" role="menuitem" data-opm="dueclear" data-i="' + i + '">期限を消す（日付なしにする）</button>' : '')) +
            '<button type="button" role="menuitem" data-opm="whofocus" data-i="' + i + '">担当を変える</button>' +
            (x.core ? '<button type="button" role="menuitem" data-opm="core" data-i="' + i + '" data-v="0">🏐 コアポイントを外す</button>' : '') +
            (x.d ? '<span class="opm-menu-note">✓ 済んだ作業は一番下にまとめて並びます</span>' : isAutoStep(x) ? '<span class="opm-menu-note">📅 期限の早い順に自動で並びます</span>' :
            '<button type="button" role="menuitem" data-opm="up" data-i="' + i + '"' + (i ? '' : ' disabled') + '>上へ</button>' +
            '<button type="button" role="menuitem" data-opm="down" data-i="' + i + '"' + (i < st.s.length - 1 ? '' : ' disabled') + '>下へ</button>') +
            (canCp(x) ? '<button type="button" role="menuitem" data-opm="tocp" data-i="' + i + '">⛳ チェックポイントにする</button>' : '') +
            '<button type="button" role="menuitem" data-opm="dup" data-i="' + i + '">複製する</button>' +
            '<button type="button" role="menuitem" class="is-danger" data-opm="del" data-i="' + i + '">削除</button>') +
        '</div></div>' +
      '</li>';
  }
  // 並び：① 次の作業 → ② 止まっている作業のまとまり → ③ ほかの作業 → ④ 済んだ作業のまとまり（data-i は保存の並びの番号のまま）
  function stepsHtml(st, sm, ro, today) {
    const S = st.s, nextI = sm.next ? S.indexOf(sm.next) : -1, idx = S.map((x, i) => i);
    const blk = idx.filter(i => i !== nextI && blockedBy(st, S[i]));
    const done = idx.filter(i => i !== nextI && S[i].d);
    const rest = idx.filter(i => i !== nextI && !S[i].d && blk.indexOf(i) < 0);
    const hasOpen = arr => arr.some(i => S[i].id === _cur.open);
    const li = (i, hid) => stepLiHtml(S[i], i, st, sm, ro, today, hid);
    let h = nextI >= 0 ? li(nextI, false) : '';
    if (blk.length) {
      const on = grpOpen('blk') || hasOpen(blk), core = blockedBy(st, S[blk[0]]);
      h += '<li class="opm-grp is-blk"><button type="button" class="opm-grp-b" data-opm="grp" data-g="blk" aria-expanded="' + on + '">⛓ この ' + blk.length + ' 件は「' + esc(stripLeg(core ? core.l : '')) + '」が済むまで止まっています<span class="opm-grp-ic" aria-hidden="true">' + (on ? '▴' : '▾') + '</span></button></li>';
      h += blk.map(i => li(i, !on)).join('');
    }
    h += rest.map(i => li(i, false)).join('');
    if (done.length) {
      const on = grpOpen('done') || hasOpen(done);
      h += '<li class="opm-grp is-done"><button type="button" class="opm-grp-b" data-opm="grp" data-g="done" aria-expanded="' + on + '">✓ 済み ' + done.length + '<span class="opm-grp-ic" aria-hidden="true">' + (on ? '▴ 畳む' : '▾ 開く') + '</span></button></li>';
      h += done.map(i => li(i, !on)).join('');
    }
    return h;
  }
  // ---- 🗺 時間の線（2026-12・ユーザーの選択「作業カードとマイルストーンを 1 つの画面にまとめる（表の形にも切り替えられる）」）----
  // 左の列の作業を、締め切り（📅）と作業（☑）を日付の順に 1 本の縦の線に並べて見せる。［☰ 表］で今までの表に戻せる。
  // 作業の位置＝期限（due）→ 無ければつないだ締め切りの日付 → 無ければ「前の作業（保存の並びで前の、日付のある作業）」のすぐ後ろ。
  // 前に日付のある作業が無い作業と、日付の無い締め切りは、いちばん上の「日付の決まっていないもの」に置く。保存の形は変えない（見せ方だけ）。
  // 表示は端末ごとに覚える（localStorage opsStepView_v1＝'tl'｜'table'）。自動テスト（navigator.webdriver）は既定が表＝今までの試験のまま。
  const STEP_VIEW_KEY = 'opsStepView_v1';
  function stepView() {
    try { const v = localStorage.getItem(STEP_VIEW_KEY); if (v === 'tl' || v === 'table') return v; } catch (e) { /* 何もしない */ }
    return navigator.webdriver ? 'table' : 'tl';
  }
  function setStepView(v) { try { localStorage.setItem(STEP_VIEW_KEY, v); } catch (e) { /* 何もしない */ } }
  // やり方（手順・注意点）の頭だけ：手順は 2 行まで、注意点は 1 つ（範囲の札つき）
  function guidePeek(x) {
    const lines = kd => { for (const sc of GSCOPES) { const k = guideKeyFor(x, sc[0], kd), g = k && GUIDE.map.get(k); if (g && g.body) return { sc: sc[1], ls: String(g.body).split(/\n+/).map(s => s.replace(/^\s*(?:[-・*]|\d+[.)．])\s*/, '').trim()).filter(Boolean) }; } return null; };
    return { st: lines(''), nt: lines('n') };
  }
  function tlData(st) {
    const S = st.s || [], dls = dlOf(st), dlById = new Map(dls.map(d => [d.id, d]));
    const dateOf = x => x.due || (x.dk && dlById.get(x.dk) && dlById.get(x.dk).d) || '';
    const groups = new Map(), top = { dls: [], steps: [] };
    const g = d => { if (!groups.has(d)) groups.set(d, { d, dls: [], steps: [] }); return groups.get(d); };
    dls.forEach((d, k) => { if (d.d) g(d.d).dls.push(k); else top.dls.push(k); });
    let prev = '';
    S.forEach((x, i) => {
      const d = dateOf(x);
      if (d) { g(d).steps.push({ i, und: false }); prev = d; }
      else if (prev) g(prev).steps.push({ i, und: true });
      else top.steps.push({ i, und: 'top' });
    });
    return { top, rows: [...groups.values()].sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0), dateOf };
  }
  // ---- 🚉 駅の線（2026-12・ユーザーの選択「B＋C」＝チェックポイントを駅にした路線図＋上の小さな路線・いまの区間だけ開く）----
  // チェックポイントを駅として線の上に並べ（日付の順。日付の決まっていない駅は、ひな形の並びで前にある駅のすぐ後ろ）、
  // 作業は「次の駅までにすること」として駅と駅の間（区間）に並べる。区間の決め方は関所（gateBlocks）と同じ tlData の段の日付を使う＝止まっている作業は止めている駅の後ろに出る。
  // いまの区間（まだ通過していない最初の駅の手前）と、済んでいない作業がある前の区間・「次」の作業がある区間だけ開き、ほかは 1 行にたたむ（押すと開く・［すべて開く］）。保存の形は変えない（見せ方だけ）
  const RT_ORD = ['cy_open', 'cfs_cut', 'wh_cut', 'si_cut', 'vgm_cut', 'cy_cut', 'etd', 'eta', 'ft_end', 'pickup', 'deliv', 'ret'];   // 日付が未定の駅を置く、ふだんの順番
  function rtRoute(st) {
    const D = dlOf(st), dated = D.filter(d => d.d).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0), out = dated.slice();
    const rk = d => RT_ORD.indexOf(d.k);
    D.forEach((d, n) => {
      if (d.d) return;
      let p = -1;
      if (rk(d) >= 0) {   // ふだんの順番（CY オープン → … → CY カット → ETD → ETA → …）で、前に来る駅のすぐ後ろ。無ければ後ろに来る駅のすぐ前
        for (let q = out.length - 1; q >= 0 && p < 0; q--) { const o = out[q]; if ((o.g || 0) === (d.g || 0) && rk(o) >= 0 && rk(o) <= rk(d)) p = q + 1; }
        if (p < 0) { const q = out.findIndex(o => (o.g || 0) === (d.g || 0) && rk(o) > rk(d)); if (q >= 0) p = q; }
      }
      if (p < 0) {   // 自由な名前の駅など：ひな形の並びで前にある（もう置いた）駅のすぐ後ろ。無ければ、後ろにある駅のすぐ前
        for (let j = n - 1; j >= 0 && p < 0; j--) { const q = out.indexOf(D[j]); if (q >= 0) p = q + 1; }
        if (p < 0) { for (let j = n + 1; j < D.length && p < 0; j++) { const q = out.indexOf(D[j]); if (q >= 0) p = q; } }
      }
      out.splice(p < 0 ? out.length : p, 0, d);
    });
    return out;
  }
  function rtData(st, today) {
    const S = st.s || [], R = rtRoute(st), t = tlData(st), pos = new Map();
    t.rows.forEach(r => r.steps.forEach(o => pos.set(o.i, { d: r.d, und: o.und })));
    t.top.steps.forEach(o => pos.set(o.i, { d: '', und: 'top' }));
    const segs = R.map(() => []).concat([[]]), ix = new Map(R.map((d, k) => [d.id, k]));
    let prevK = 0;   // 日付もつながりも無い作業は、保存の並びで前の作業と同じ区間（前の作業のあと）
    S.forEach((x, i) => {
      let k;
      if (x.dk && ix.has(x.dk)) k = ix.get(x.dk) + (isAft(x) ? 1 : 0);
      else {
        const q = pos.get(i) || { d: '' };
        if (!q.d) k = prevK;
        else { k = R.findIndex(d => d.d && (d.d > q.d || (d.d === q.d && !q.und))); if (k < 0) k = R.length; }
      }
      segs[k].push({ i, aft: !!(x.dk && isAft(x) && ix.has(x.dk)), d: (pos.get(i) || {}).d || '' });
      prevK = k;
    });
    // 区間の中：チェックポイントの後の作業を先に、あとは日付の順（同じ日付なら保存の並び）
    segs.forEach(a => a.sort((p, q) => (q.aft - p.aft) || (p.d && q.d && p.d !== q.d ? (p.d < q.d ? -1 : 1) : p.i - q.i)));
    const st8 = R.map(d => dlState(st, d, today));
    // いまの駅＝まだ通過していない最初の駅（日付が未定で、つないだ作業も無い駅は飛ばす）
    // 予定日が過ぎただけの駅（past）も飛ばす・日付のある駅が 1 つも無い案件は最初の駅（Design 64）
    const noDate = !R.some(d => d.d);
    let cur = R.findIndex((d, k) => st8[k] !== 'met' && st8[k] !== 'past' && (d.d || noDate || befOf(st, d.id).length)); if (cur < 0) cur = R.length;
    // 今日の印を入れる区間＝今日以降の最初の日付のある駅の手前。無ければ最後の日付のある駅のすぐ後ろ。日付のある駅が 1 つも無ければ出さない
    let now = R.findIndex(d => d.d && d.d >= today);
    if (now < 0) { let last = -1; R.forEach((d, k) => { if (d.d) last = k; }); now = last < 0 ? -1 : last + 1; }
    return { R, segs, st8, cur, now, pos };
  }
  const rtShort = l => stripLeg(l).replace(/（[^）]*）/g, '').trim();
  function tlCardHtml(x, i, st, sm, ro, today) {
    const open = _cur.open === x.id, k = kindOf(x), blk = !x.d && blockedBy(st, x), next = sm.next === x, two = String(st.tpl || '').split('+').length > 1;
    const tags = [];
    if (x.d) {   // 済んでいない作業の「お客様・サブコン・イレギュラー」は stepMeta が出す（2 回出さない）
      if (k === 'extc') tags.push('<span class="opm-tlt is-cu">🙋 お客様</span>');
      else if (k === 'exts') tags.push('<span class="opm-tlt is-sv">🤝 ' + esc(x.sv ? 'サブコン：' + x.sv : 'サブコン') + '</span>');
      else if (k === 'irr') tags.push('<span class="opm-tlt is-irr">⚠ イレギュラー</span>');
    }
    if (x.who) tags.push('<span class="opm-tlt is-who">' + esc(nameOf(x.who)) + '</span>');
    if (x.d) { const rc = recChipsHtml(x); if (rc) tags.push(rc); }
    if (x.d && x.at) tags.push('<span class="opm-tlt is-ok">' + esc(whenText(x.at)) + ' に済み</span>');
    // やり方（手順・注意点）の頭は「次」の作業だけ（ほかは作業カードで）
    const pk = !x.d && next ? guidePeek(x) : null;
    let body = '';
    if (pk && (pk.st || pk.nt)) {
      body = '<div class="opm-tlc-how">' +
        (pk.st ? '<p class="opm-tlc-hs"><b>📖 やり方</b>' + pk.st.ls.slice(0, 2).map((l, n) => '<span>' + (n + 1) + '. ' + esc(l.slice(0, 80)) + '</span>').join('') + (pk.st.ls.length > 2 ? '<small>ほか ' + (pk.st.ls.length - 2) + ' 行</small>' : '') + '</p>' : '') +
        (pk.nt ? '<p class="opm-tlc-hn">⚠ <b>' + esc(pk.nt.sc) + '</b>：' + esc(pk.nt.ls[0].slice(0, 90)) + '</p>' : '') + '</div>';
    }
    const late = !x.d && x.due && x.due < today, dueT = x.due ? md(x.due) + (late ? ' 過ぎ' : x.due === today ? ' 今日' : '') : '📅';
    const due = !x.d && !ro ? '<label class="opm-tlc-due' + (x.due ? '' : ' is-empty') + (late ? ' is-late' : '') + '" title="' + (x.due ? '期限を変える' : '期限を入れる（入れるとその日付の区間に移ります）') + '"><span>' + dueT + '</span>' +
      '<input type="date" class="opm-due" data-i="' + i + '" value="' + esc(x.due || '') + '" aria-label="' + esc(x.l) + 'の期限"></label>' : (x.d || !x.due ? '' : '<span class="opm-tlc-due is-ro' + (late ? ' is-late' : '') + '">' + dueT + '</span>');
    const meta = x.d ? '' : stepMeta(x, st).replace('class="opm-meta"', 'class="opm-meta opm-tlc-meta"');
    const blkT = blk ? (blk.gate ? 'チェックポイント「' + blk.l + '」を通るまで' : 'コアポイント「' + blk.l + '」が済むまで') + '止まっています' : '';
    const sub = (tags.length ? '<span class="opm-tlc-tags">' + tags.join('') + '</span>' : '') + meta;
    return '<li class="opm-tlc' + (x.d ? ' is-done' : '') + (next ? ' is-next' : '') + (open ? ' is-open' : '') + (k ? ' is-k-' + k : '') + (blk ? ' is-blocked' : '') + '" data-i="' + i + '"' + (blk ? ' title="' + esc(blkT) + '"' : '') + '>' +
      (x.d || ro ? '' : '<span class="opm-tlc-grip" aria-hidden="true" title="つかんだまま、駅の上か下へ運ぶ">⠿</span>') +
      '<div class="opm-tlc-h"><button type="button" class="opm-chk" data-opm="toggle" data-i="' + i + '" role="checkbox" aria-checked="' + !!x.d + '" aria-label="' + esc(x.l) + '"' + (ro ? ' disabled' : '') + ' title="' + (x.d ? '完了を取り消す' : '完了にする') + '"><span>' + (x.d ? '✓' : '') + '</span></button>' +
      '<button type="button" class="opm-tlc-l" data-opm="card" data-id="' + esc(x.id) + '" aria-expanded="' + open + '" title="作業カード（やり方・担当・やりとり・リンク・添付）を開く">' + (next ? '<em class="opm-next-tag">次</em>' : '') + (blk ? '<i class="opm-tlc-lock" aria-label="' + esc(blkT) + '">🔒</i>' : '') + (two ? '<em class="opm-rt-lg">' + (legOf(x.l) ? '復路' : '往路') + '</em>' : '') + esc(two ? stripLeg(x.l) : x.l) + '</button>' + due + tlMenuHtml(x, i, ro, open) + '</div>' +
      (sub ? '<div class="opm-tlc-sub">' + sub + '</div>' : '') + body + '</li>';
  }
  // 時間の線の作業の［⋯］（2026-12・ユーザー「タイムラインから作業カードの削除ができない」）：表の［⋯］から並べ替え（上へ・下へ）を除いたもの
  function tlMenuHtml(x, i, ro, open) {
    const it = (opm, txt, cls) => '<button type="button" role="menuitem"' + (cls ? ' class="' + cls + '"' : '') + ' data-opm="' + opm + '" data-i="' + i + '">' + txt + '</button>';
    return '<div class="opm-step-more opm-tlc-more"><button type="button" class="opm-more-b" data-opm="menu" aria-haspopup="menu" aria-expanded="false" aria-label="この作業の操作" title="この作業の操作">⋯</button>' +
      '<div class="opm-menu" role="menu" hidden>' +
        '<button type="button" role="menuitem" data-opm="card" data-id="' + esc(x.id) + '">' + (open ? '詳細を閉じる' : '詳細を開く') + '</button>' +
        (ro ? '' : it('rename', '名前を変える') +
          (x.d ? '' : (x.due ? it('dueclear', '期限を消す（日付なしにする）') : '')) +
          it('whofocus', '担当を変える') +
          (x.core ? '<button type="button" role="menuitem" data-opm="core" data-i="' + i + '" data-v="0">🏐 コアポイントを外す</button>' : '') +
          (canCp(x) ? it('tocp', '⛳ チェックポイントにする') : '') +
          it('dup', '複製する') + it('del', '削除', 'is-danger')) +
      '</div></div>';
  }
  // 駅（⛳ チェックポイント）：帯を押すと日付・メモの編集。［✎ 名前］［＋ 前に作業］［＋ 後に作業］は［⋯］の中
  function tlDlHtml(st, x, stt, today, nWait, isCur) {
    const g = gateOf(st), L = befOf(st, x.id), ro = readOnly(), left = L.filter(s => !s.d).length;
    const gate = L.length && x.d && stt !== 'met' && stt !== 'ready', isNow = g && g.id === x.id;
    const two = String(st.tpl || '').split('+').length > 1;
    const menu = ro ? '' : '<div class="opm-step-more opm-tld-more"><button type="button" class="opm-more-b" data-opm="menu" aria-haspopup="menu" aria-expanded="false" aria-label="このチェックポイントの操作" title="このチェックポイントの操作">⋯</button>' +
      '<div class="opm-menu opm-tld-ins" role="menu" hidden><button type="button" role="menuitem" data-opm="msgo" data-dl="' + esc(x.id) + '">📅 日付・メモを直す</button>' +
      '<button type="button" role="menuitem" data-opm="dlrename" data-dl="' + esc(x.id) + '" title="このチェックポイントの名前を変える">✎ 名前を変える</button>' +
      '<button type="button" role="menuitem" data-opm="tlinsdk" data-dl="' + esc(x.id) + '" data-p="before" title="このチェックポイントまでに済ませる作業を足す">＋ 前に作業を足す</button>' +
      '<button type="button" role="menuitem" data-opm="tlinsdk" data-dl="' + esc(x.id) + '" data-p="after" title="このチェックポイントのあとでする作業を足す">＋ 後に作業を足す</button></div></div>';
    const when = x.d ? '<b>' + md(x.d) + '</b><i>' + (x.d === today ? '今日' : relText(x.d, today)) + '</i>' : '<i>未定</i>';
    const ask = !x.d && !ro && stt !== 'met' && isCur;
    return '<li class="opm-tld opm-rt-st is-' + (x.d || stt === 'met' ? stt : 'none') + (gate ? ' is-gate' : '') + (isNow ? ' is-gate-now' : '') + (isCur ? ' is-cur' : '') + '" data-dl="' + esc(x.id) + '" id="opmSt-' + esc(x.id) + '"' + (isCur ? ' aria-current="step"' : '') + '>' +
      '<span class="opm-rt-stn" aria-hidden="true">' + (stt === 'met' ? '✓' : '') + '</span>' +
      '<button type="button" class="opm-tld-b" data-opm="msgo" data-dl="' + esc(x.id) + '" title="チェックポイントの日付・メモを直す">' +
      '<span class="opm-tld-n">' + (two ? '<em class="opm-rt-lg">' + (x.g ? '復路' : '往路') + '</em>' : '') + '<span class="opm-tld-l">' + esc(stripLeg(dlLabel(st, x))) + '</span>' + (stt === 'met' ? '<span class="opm-rt-ok">通過</span>' : '') + '</span>' +
      '<small class="opm-tld-s opm-rt-when">' + when + '</small>' +
      (ask ? '<small class="opm-rt-ask">📅 日付を入れる</small>' : '') +
      (stt === 'ready' ? '<small class="opm-tld-g is-ready" title="前の作業はすべて済みました。日付が過ぎると通過になります">前の作業はすべて済み ・ ' + md(x.d) + ' を過ぎると通過</small>' : '') +
      (gate ? '<small class="opm-tld-g" title="' + (isNow ? 'ここで止まっています。' : '') + '前の作業（' + L.filter(s => s.d).length + '/' + L.length + ' 済み）がすべて済むまで、この日より後の作業は止まります">' + (isNow ? '🔒 ' : '') + '前の作業 あと ' + left + ' 件' + (isNow && nWait ? ' ・ 先 ' + nWait + ' 件待ち' : '') + '</small>' : '') +
      (x.note ? '<small class="opm-tld-s opm-rt-note">' + esc(String(x.note).slice(0, 40)) + '</small>' : '') + '</button>' + menu + '</li>';
  }
  function tlHtml(st, sm, ro, today) {
    if (!GUIDE.loaded && !GUIDE.loading) setTimeout(loadGuides, 0);   // 「次」の作業のやり方の頭を出すため（読み終わると描き直す）
    const S = st.s || [], r = rtData(st, today), R = r.R;
    if (!S.length && !R.length) return ro ? '' : '<p class="opm-tl-hint">チェックポイントや作業を足すと、駅（チェックポイント）と、その間の作業の線になります。</p>';
    const segKey = k => k < R.length ? R[k].id : '_end';
    const seen = _cur.rtSeg || (_cur.rtSeg = {});
    const nWait = S.filter(x => !x.d && blockedBy(st, x)).length;
    const nextK = sm.next ? r.segs.findIndex(a => a.some(o => S[o.i] === sm.next)) : -1;
    const noDate = R.length > 0 && !R.some(d => d.d), two = String(st.tpl || '').split('+').length > 1;
    const isOpen = k => {
      if (_cur.rtAll) return true;
      const v = seen[segKey(k)]; if (v != null) return v;
      return k === r.cur || k === nextK || (k < r.cur && r.segs[k].some(o => !S[o.i].d));
    };
    // 上の小さな路線（駅の丸だけ・押すとその駅へ）。往復は、往路／復路が変わる所に札
    let h = '';
    if (R.length) {
      h += '<div class="opm-rtm" role="list" aria-label="チェックポイントの路線（押すとその駅へ）">' + R.map((d, k) => {
        const s = r.st8[k], c = [s === 'met' ? 'is-met' : s === 'past' ? 'is-gone' : s === 'over' ? 'is-over' : !d.d ? 'is-tbd' : '', k === r.cur ? 'is-cur' : ''].join(' ');
        const leg = two && (!k || (R[k - 1].g || 0) !== (d.g || 0)) ? '<em>' + (d.g ? '復路' : '往路') + '</em>' : '';
        return '<button type="button" role="listitem" class="opm-rtm-b ' + c + '" data-opm="rtgo" data-dl="' + esc(d.id) + '" title="' + esc(stripLeg(dlLabel(st, d)) + '（' + (d.d ? md(d.d) : '日付未定') + (s === 'met' ? '・通過' : '') + '）') + '">' +
          leg + '<b aria-hidden="true">' + (s === 'met' ? '✓' : '') + '</b><span>' + esc(rtShort(dlLabel(st, d))) + '</span><small>' + (d.d ? md(d.d) : '未定') + '</small></button>';
      }).join('') + '</div>';
    }
    const cd = R[r.cur], cLeft = cd ? befOf(st, cd.id).filter(s => !s.d).length : 0;
    h += '<div class="opm-rt-tools"><span class="opm-rt-cap">' + (cd ? '次の駅 <b>' + esc(rtShort(dlLabel(st, cd))) + '</b>' + (cd.d ? ' ' + md(cd.d) + '（' + relText(cd.d, today) + '）' : '（日付未定）') + (cLeft ? '<span class="opm-rt-left">あと ' + cLeft + ' 件</span>' : '') : R.length ? '✓ すべての駅を通過しました' : '') + '</span>' +
      '<span class="opm-rt-acts">' + (ro || _cur.addOpen ? '' : '<button type="button" class="opm-link" data-opm="addopen" title="作業を足す（期限を入れると、その日付の区間に移ります）">＋ 作業</button>') +
      '<button type="button" class="opm-link opm-rt-all" data-opm="rtall" aria-pressed="' + !!_cur.rtAll + '">' + (_cur.rtAll ? 'いまの区間だけ' : 'すべて開く') + '</button></span></div>';
    if (noDate && !ro) {   // 日付が 1 つも無い案件：まず入れる 1 つだけを案内（ETA か ETD。無ければ最初の駅）
      const a = R.find(d => d.k === 'eta' || d.k === 'etd') || R[0];
      h += '<div class="opm-rt-tbd"><p><b>まだ日付がありません</b>1 つ入れると、駅と作業が日付の順に並びます。</p><button type="button" class="ui-btn" data-opm="msgo" data-dl="' + esc(a.id) + '">📅 ' + esc(rtShort(dlLabel(st, a))) + ' の日付を入れる</button></div>';
    }
    const todayLi = () => '<li class="opm-rt-now"><span><b>今日</b> ' + md(today) + '</span></li>';
    h += '<ol class="opm-tl opm-rt" aria-label="駅（チェックポイント）と、その間の作業">';
    for (let k = 0; k <= R.length; k++) {
      const a = r.segs[k], past = k < r.cur && a.every(o => S[o.i].d), hasNow = k === r.now;   // 線を緑にするのは、通った区間で作業も全部済んだときだけ
      if (a.length || hasNow) {
        const cls = 'opm-rt-seg' + (past ? ' is-past' : '') + (k === r.cur ? ' is-cur' : '');
        if (k === R.length && R.length && a.length) h += '<li class="opm-rt-cap2' + (past ? ' is-past' : '') + '">' + esc(rtShort(dlLabel(st, R[k - 1]))) + ' のあと</li>';
        if (a.length && !isOpen(k)) {
          const nd = a.filter(o => S[o.i].d).length, nb = a.filter(o => !S[o.i].d && blockedBy(st, S[o.i])).length, all = nd === a.length;
          const nm = a.filter(o => all || !S[o.i].d).map(o => stripLeg(S[o.i].l)).join('、');   // 済んでいない作業の名前（全部済みなら全部）
          h += '<li class="' + cls + ' is-fold" data-seg="' + esc(segKey(k)) + '"><button type="button" class="opm-rt-fold" data-opm="rtseg" data-seg="' + esc(segKey(k)) + '" aria-expanded="false" title="' + esc(nm) + '"><span class="opm-rt-ar" aria-hidden="true">▸</span>' +
            '<b>' + (all ? '✓ 済み ' + nd + ' 件' : (nb === a.length - nd ? '🔒 ' : '') + '作業 ' + (a.length - nd) + ' 件') + '</b><span class="opm-rt-nm">' + esc(nm) + '</span>' +
            (nb && nb !== a.length - nd ? '<small>🔒 ' + nb + '</small>' : '') + (hasNow ? '<small class="is-now">今日</small>' : '') + '</button></li>';
        } else {
          let body = '', put = !hasNow;
          a.forEach(o => {
            if (!put && (!o.d || o.d > today)) { body += todayLi(); put = true; }
            body += tlCardHtml(S[o.i], o.i, st, sm, ro, today);
          });
          if (!put) body += todayLi();
          const fb = a.length && (seen[segKey(k)] === true || (!_cur.rtAll && k !== r.cur && k !== nextK)) ? '<button type="button" class="opm-link opm-rt-close" data-opm="rtseg" data-seg="' + esc(segKey(k)) + '" aria-expanded="true">たたむ ▴</button>' : '';
          h += '<li class="' + cls + '" data-seg="' + esc(segKey(k)) + '"><ul class="opm-tl-items">' + body + '</ul>' + fb + '</li>';
        }
      }
      if (k < R.length) h += tlDlHtml(st, R[k], r.st8[k], today, R[k] === gateOf(st) ? nWait : 0, k === r.cur);
    }
    h += '</ol>';
    return h;
  }
  // 上の小さな路線で、いまの駅を真ん中へ（render() のあと）
  function rtCenter() {
    const m = $('opmBody') && $('opmBody').querySelector('.opm-rtm'), c = m && m.querySelector('.is-cur');
    if (c) m.scrollLeft = c.offsetLeft - (m.clientWidth - c.offsetWidth) / 2;
  }
  // 駅の線の操作：区間を開く／たたむ・すべて開く・上の路線から駅へ
  function rtAct(act, b) {
    if (!_cur) return;
    if (act === 'rtall') { _cur.rtAll = !_cur.rtAll; if (!_cur.rtAll) _cur.rtSeg = {}; render(); return; }
    if (act === 'rtseg') { const s = _cur.rtSeg || (_cur.rtSeg = {}); if (_cur.rtAll) { dlOf(_cur.st).forEach(d => { s[d.id] = true; }); s._end = true; } const k = b.dataset.seg; s[k] = b.getAttribute('aria-expanded') !== 'true'; _cur.rtAll = false; render(); const e = $('opmBody') && $('opmBody').querySelector('.opm-rt-seg[data-seg="' + CSS.escape(k) + '"]'); if (e && s[k]) e.scrollIntoView({ block: 'nearest' }); return; }
    if (act === 'rtgo') {
      const id = b.dataset.dl, s = _cur.rtSeg || (_cur.rtSeg = {}); s[id] = true; render();
      const e = $('opmSt-' + id); if (!e) return;
      const sg = e.previousElementSibling && e.previousElementSibling.classList.contains('opm-rt-seg') ? e.previousElementSibling : e;
      sg.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      e.classList.add('ui-flash'); setTimeout(() => e.classList.remove('ui-flash'), 1600);
    }
  }
  // チャット・電話メモに渡す案件の名前（題＋2 行目）
  const curTitleText = () => [($('opmTitle') || {}).textContent, ($('opmSub') || {}).textContent].filter(Boolean).join(' ・ ');
  // ---- 前／次の案件（Design 63：どの表示から開いても出す。並びは左の一覧＝「期限の近い順」・絞り込みと検索は最初の画面と同じ）----
  let _navKey = '';   // 以前の名残（一覧の［開く］で開いたときの印）。いまは並びを caseList() で決める
  const curKey = () => !_cur ? '' : _cur.kind === 'job' ? 'j:' + _cur.jobId : 'q:' + _cur.id;
  function navKeys() { return caseList().map(x => x.key); }
  function navSync() {
    const n = $('opmNav'); if (!n) return;
    const ks = navKeys(), i = ks.indexOf(curKey());
    n.hidden = i < 0 || ks.length < 2; if (n.hidden) return;
    n.querySelector('[data-opm="navprev"]').disabled = i <= 0;
    n.querySelector('[data-opm="navnext"]').disabled = i >= ks.length - 1;
    n.querySelector('.opm-nav-n').textContent = (i + 1) + ' / ' + ks.length;
  }
  // 案件を開く（一覧の行・左の一覧・‹ › から）
  let _fromLeft = false;
  function openItem(x, fromLeft) {
    if (!x) return;
    pendFlush();
    if (fromLeft) { _fromLeft = true; setTimeout(() => { _fromLeft = false; }, 0); }
    if (x.src === 'quote') opsOpen(encodeURIComponent(x.id));
    else afterFlush(() => { _fromLeft = !!fromLeft; try { openJobFromList(encodeURIComponent(x.id)); } finally { _fromLeft = false; } });
  }
  function navGo(d) {
    const L = caseList(), i = L.findIndex(x => x.key === curKey()), x = L[i + d]; if (i < 0 || !x) return;
    openItem(x);
  }
  document.addEventListener('keydown', e => {
    if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    const n = $('opmNav'); if (!n || n.hidden || !$('opmModal') || $('opmModal').hidden) return;
    if (e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    e.preventDefault(); navGo(e.key === 'ArrowLeft' ? -1 : 1);
  });
  // ================================================================
  // ---- Design 63 第 3 段：窓をやめて 2 列（左の一覧＋案件）。戻るは 1 つ（来た所へ）・Esc・ブラウザの戻る ----
  // ================================================================
  const isPage = () => { const ov = $('opmModal'); return !!(ov && ov.classList.contains('is-page')); };
  const caseShown = () => { const ov = $('opmModal'); return !!(ov && !ov.hidden); };
  const opsTabOn = () => { const t = $('tab-ops'); return !!(t && t.classList.contains('active')); };
  const LEFT_KEY = 'opsCaseLeftHide_v1';
  const leftHidden = () => { try { return localStorage.getItem(LEFT_KEY) === '1'; } catch (e) { return false; } };
  const leftFits = () => window.innerWidth >= 1100;   // 900px ほどの画面では左の一覧を出さない（［‹ 週に戻る］だけ）
  let _origin = null;     // 来た所：{ k:'ops', view } ／ { k:'ret', label }（ほかの画面のボタンから＝return-nav の戻り先）
  const VIEW_BACK = { week: '週', list: '一覧', cal: '月', tree: '系譜', load: '負担' };
  function originNow() { return { k: 'ops', view: TAB.view || 'week' }; }
  function backLabel() {
    const o = _origin || originNow();
    if (o.k === 'ret' && o.label) return '‹ ' + o.label + 'に戻る';
    return '‹ ' + (VIEW_BACK[o.view] || '一覧') + 'に戻る';
  }
  // 進行管理の画面でないところから開いたら、進行管理の画面へ移る（元の画面は return-nav が覚える＝［‹ 見積に戻る］）
  let _originNext = null;   // opsOpenTarget がほかの画面から移ってきたときの戻り先
  function enterOpsTab() {
    if (opsTabOn()) return;
    const before = typeof window.retNavState === 'function' ? window.retNavState().length : 0;
    const btn = document.querySelector('.cat-btn[aria-controls="tab-ops"]');
    if (typeof window.switchCategory === 'function') window.switchCategory('ops', btn);
    const st = typeof window.retNavState === 'function' ? window.retNavState() : [];
    if (st.length > before) _originNext = { k: 'ret', label: String(st[st.length - 1].label || '').replace(/^[^\p{L}\p{N}]+/u, '').replace(/を作る$/, '') || '前の画面' };
  }
  function pageSync() {
    const ov = $('opmModal'); if (!ov || !isPage()) return;
    const open = !ov.hidden, host = $('tab-ops');
    host.classList.toggle('opm-has-case', open);
    document.body.classList.toggle('opm-page', open && opsTabOn());
    if (open && opsTabOn()) fitPage();
  }
  // 画面の高さに合わせる（上のナビの下から画面の下まで）。スマホは CSS で全画面
  function fitPage() {
    const ov = $('opmModal'); if (!ov || ov.hidden || !isPage()) return;
    const top = ov.getBoundingClientRect().top + window.scrollY, vh = window.innerHeight;
    const h = top < vh * 0.45 ? vh - top - 12 : vh - 24;
    ov.style.setProperty('--opm-h', Math.max(480, Math.round(h)) + 'px');
  }
  window.addEventListener('resize', () => { if (caseShown() && isPage()) { fitPage(); leftSync(); } }, { passive: true });
  // ---- ブラウザの「戻る」：メール・作業カード → 案件 → 元の画面（スマホの戻る動作でアプリの外に出ないように）----
  let _hDepth = 0, _ignorePop = 0, _popping = false;
  function histPush(lv) {
    if (!isPage() || _hDepth >= lv) return;
    try { while (_hDepth < lv) { _hDepth++; history.pushState(Object.assign({}, history.state || {}, { opm: _hDepth }), ''); } } catch (e) { /* 何もしない */ }
  }
  function histPop(lv) {
    const n = _hDepth - lv; if (n <= 0 || _popping) return;
    _hDepth = lv; _ignorePop++;
    try { history.go(-n); } catch (e) { _ignorePop--; }
  }
  window.addEventListener('popstate', e => {
    if (_ignorePop) { _ignorePop--; return; }
    const lv = (e.state && e.state.opm) || 0;
    if (lv >= _hDepth) { _hDepth = lv; return; }
    _hDepth = lv;
    if (!_cur || !caseShown()) return;
    _popping = true;
    try {
      if (lv >= 1) { if (drawerOpen()) drawerClose(); else if (_cur.tab === 'mail') setTab(_cur.tabPrev || 'work'); }
      else leaveCase();
    } finally { _popping = false; }
  });
  // 案件を開いたまま上のナビでほかの画面へ移ったら、ブラウザの「戻る」の段を外す（案件は裏で開いたまま）。
  // 以前は段が残り、ほかの画面で押した次の「戻る」が裏の案件を閉じるだけで何も起きないように見えた（2026-12 意地悪チェック）。
  // 進行管理に戻ってきて案件がまだ出ていれば、段を付け直す
  (function watchOpsTab() {
    const t = $('tab-ops'); if (!t || typeof MutationObserver !== 'function') return;
    let was = opsTabOn();
    new MutationObserver(() => {
      const on = opsTabOn(); if (on === was) return; was = on;
      if (!isPage() || !caseShown()) return;
      if (!on) histPop(0);
      else { histPush(1); if (_cur && (_cur.tab === 'mail' || drawerOpen())) histPush(2); }
    }).observe(t, { attributes: true, attributeFilter: ['class'] });
  })();
  // 案件の画面を出す（opsOpen・openJobSteps から）。もう出ていれば中身だけ替える
  function showCase(fromLeft) {
    const ov = $('opmModal'), was = !ov.hidden;
    if (!was) { if (isPage()) enterOpsTab(); _origin = _originNext || originNow(); _originNext = null; }
    ov.hidden = false;
    document.body.classList.add('opm-open');   // 上に出る小さな窓（読み取りなど）の見た目がこの印を見る。背景を止める役目は無い（Design 63）
    pageSync(); leftSync();
    if (!was) { histPush(1); if (isPage() && window.scrollY > 0) { const y = ov.getBoundingClientRect().top + window.scrollY - 8; if (window.scrollY > y) window.scrollTo(0, Math.max(0, y)); fitPage(); } }
    if (fromLeft) { const li = $('opmLeft') && $('opmLeft').querySelector('.opm-li[data-key="' + CSS.escape(curKey()) + '"]'); if (li) li.focus(); return; }   // 左の一覧で押したら、位置は一覧に残す
    if (!was) { const f = $('opmModal').querySelector(isPage() ? '.opm-tab.is-on' : '.opm-chk:not([disabled])') || $('opmModal').querySelector('.opm-x'); if (f) f.focus(); }
  }
  // 来た所へ戻る（［‹ 週に戻る］・Esc・ブラウザの戻る）
  function leaveCase() {
    const o = _origin; _origin = null;
    close();
    histPop(0);
    if (o && o.k === 'ret' && typeof window.retNavBack === 'function' && window.retNavState && window.retNavState().length) window.retNavBack();
    else if (opsTabOn()) renderTab();
  }
  // ---- 左の一覧（PC・288px）：期限の近い順。期限切れ／今日・明日／7日以内／それより先／期限なし。1 件 3 行 ----
  function leftSync() {
    const ov = $('opmModal'), L = $('opmLeft'); if (!ov || !L) return;
    const on = isPage() && !ov.hidden && leftFits() && !leftHidden();
    L.hidden = !on;
    const box = ov.querySelector('.opm-box');
    box.classList.toggle('has-left', on);
    box.classList.toggle('left-off', isPage() && leftFits() && leftHidden());
    const bk = $('opmBack');
    if (bk) { bk.hidden = !isPage() || on; bk.textContent = backLabel(); }
    { const ls = $('opmLShow'); if (ls) ls.hidden = !(isPage() && !ov.hidden && leftFits() && leftHidden()); }
    if (on) leftRender();
  }
  function leftItemHtml(x, today, cur) {
    const nm = (x.src === 'quote' ? ((ttlParts('quote', x.id) || {}).val || x.title) : x.title) || '（名前なし）';
    const d = x.sm.nearest || '', dc = !d ? '' : x.sm.overdue ? ' is-over' : d <= addDays(today, 1) ? ' is-soon' : '';
    const mailN = chatN(x) || (typeof window.opsMailCount === 'function' ? window.opsMailCount(x.key) : 0);
    const nx = x.sm.next, who = nx && nx.who ? nameOf(nx.who) : '';
    return '<button type="button" class="opm-li' + (x.key === cur ? ' is-on' : '') + '" data-opm="lgo" data-key="' + esc(x.key) + '"' + (x.key === cur ? ' aria-current="true"' : '') + '>' +
      '<span class="opm-li-1"><b>' + esc(nm) + '</b>' + testChip(x) + (d ? '<em class="opm-li-d' + dc + '">' + md(d) + '</em>' : '') + '</span>' +
      '<span class="opm-li-2"><span>' + esc(x.customer || '') + '</span>' + (mailN ? '<em class="opm-li-m">💬 ' + mailN + '</em>' : '') + '</span>' +
      '<span class="opm-li-3">' + (x.sm.all ? '✅ すべて完了' : nx ? '次 ' + esc(nx.l) + (who ? ' ・ ' + esc(who) : '') : '') + '</span></button>';
  }
  function leftRender() {
    const L = $('opmLeft'); if (!L) return;
    if (!L.querySelector('.opm-l-list')) {
      L.innerHTML = '<div class="opm-l-head"><button type="button" class="opm-back opm-l-back" data-opm="back"></button><button type="button" class="opm-link opm-l-hide" data-opm="lhide" title="左の一覧をしまう（この端末で覚えます）">しまう</button></div>' +
        '<div class="opm-l-q"><input type="search" class="opm-l-in" id="opmLeftQ" placeholder="🔍 案件をさがす" aria-label="案件をさがす（REF#・お客様・作業の名前）"></div>' +
        '<div class="opm-l-list" role="list" aria-label="案件"></div>';
    }
    L.querySelector('.opm-l-back').textContent = backLabel();
    const q = $('opmLeftQ'); if (q && document.activeElement !== q && q.value !== (TAB.q || '')) q.value = TAB.q || '';
    const list = caseList(), today = todayStr(), cur = curKey(), wk = addDays(today, 7), tmr = addDays(today, 1);
    let h = '';
    if (TAB.sort === 'due' || !TAB.sort) {
      const G = [['over', '期限切れ'], ['today', '今日・明日'], ['week', '7日以内'], ['later', 'それより先'], ['none', '期限なし']];
      const by = {}; list.forEach(x => { const d = x.sm.nearest; const k = !d ? 'none' : x.sm.overdue ? 'over' : d <= tmr ? 'today' : d <= wk ? 'week' : 'later'; (by[k] = by[k] || []).push(x); });
      G.forEach(g => { const a = by[g[0]]; if (!a || !a.length) return; h += '<div class="opm-l-g is-' + g[0] + '">' + g[1] + ' ' + a.length + '</div>' + a.map(x => leftItemHtml(x, today, cur)).join(''); });
    } else h = list.map(x => leftItemHtml(x, today, cur)).join('');
    if (!list.length) h = '<p class="opm-l-none">' + (TAB.q ? '「' + esc(TAB.q) + '」に合う案件はありません' : '進行中の案件はありません') + '</p>';
    const box = L.querySelector('.opm-l-list'), y = box.scrollTop;
    const fk = document.activeElement && document.activeElement.closest && document.activeElement.closest('#opmLeft .opm-li') ? document.activeElement.dataset.key : '';
    box.innerHTML = h; box.scrollTop = y;
    if (fk) { const li = box.querySelector('.opm-li[data-key="' + CSS.escape(fk) + '"]'); if (li) li.focus(); }
    // 開いている案件が見えるように（一覧の外にあれば）
    const on = box.querySelector('.opm-li.is-on'); if (on && (on.offsetTop < box.scrollTop || on.offsetTop + on.offsetHeight > box.scrollTop + box.clientHeight)) on.scrollIntoView({ block: 'nearest' });
  }
  // 便（レギュラー）・分納のボタン（題の下）
  function shipsHtml(j) {
    if (!j) return '';
    const ro = readOnly();
    if (j.kind === 'regular') {
      const ships = (j.data.ships || []).slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.at || '').localeCompare(String(b.at || '')));
      if (!ships.length) return '';
      return ships.map(sh => '<button type="button" class="opm-shp' + (sh.id === _cur.shipId ? ' is-on' : '') + '" data-opm="shipgo" data-sid="' + esc(sh.id) + '"' + (sh.id === _cur.shipId ? ' aria-current="true"' : '') + (summary(sh.st).all ? ' title="済み"' : '') + '>' + esc(sh.label || '便') + (summary(sh.st).all ? ' ✓' : '') + '</button>').join('') +
        (ro ? '' : '<button type="button" class="opm-shp is-add" data-opm="shipadd" title="次の便を足す（前の便と同じ並びで始めます）">＋ 便</button>');
    }
    const js = j.preset_id ? splitsOf(j.preset_id) : [];
    if (js.length < 2) return '';
    return js.map(o => '<button type="button" class="opm-shp' + (o.id === j.id ? ' is-on' : '') + '" data-opm="jobgo" data-jid="' + esc(o.id) + '"' + (o.id === j.id ? ' aria-current="true"' : '') + '>' + esc(splitLbl(o)) + (o.status === 'done' ? ' ✓' : '') + '</button>').join('');
  }
  // ---- Design 63：案件の画面のタブ（☑ 作業｜📅 予定｜💬 メール・チャット｜📇 案件の情報）----
  const CASE_FIRST_TAB = 'work';   // 案件を開いたとき最初に見せるタブ（2026-12 ユーザー決定。'plan' にすれば予定から）。最後に予定を見ていた人は予定から
  const CASE_TAB_KEY = 'opsCaseTab_v1';
  let _nextTab = '', _nextChatTab = '';
  function firstTab() { try { if (localStorage.getItem(CASE_TAB_KEY) === 'plan') return 'plan'; } catch (e) { /* 何もしない */ } return CASE_FIRST_TAB; }
  function setTab(t) {
    if (!_cur || !['work', 'plan', 'mail', 'info'].includes(t)) return;
    if (t !== 'mail') chatUndock();
    if (t === 'mail' && _cur.tab && _cur.tab !== 'mail') _cur.tabPrev = _cur.tab;
    const mb = t !== 'mail' ? _cur.mailBack : null;   // ✉ 根拠のメールから戻る（aiMailGo）
    if (t !== 'mail') _cur.mailBack = null;
    if (mb && mb.tab === t) { _cur.aiOpen = mb.aiOpen; if (t === 'work' && mb.open && (_cur.st.s || []).some(s => s.id === mb.open)) _cur.open = mb.open; }
    _cur.tab = t; _cur.phCard = false;
    if (t === 'info') wsLoadForInfo();
    if (t === 'work' || t === 'plan') { try { localStorage.setItem(CASE_TAB_KEY, t); } catch (e) { /* 何もしない */ } }
    render();
    if (mb && mb.tab === t) requestAnimationFrame(() => aiMailBackPaint(mb));
    const b = $('opmTabs') && $('opmTabs').querySelector('[data-v="' + t + '"]'); if (b && document.activeElement && document.activeElement.closest && document.activeElement.closest('#opmTabs')) b.focus();
  }
  // チャットの箱（ops-mail.js の #omcModal）を、メール・チャットのタブに入れる／外す。読み込むのはこのタブを見たときだけ（通信量）
  function chatUndock() { const om = $('omcModal'); if (om && om.classList.contains('is-dock') && typeof window.opsMailClose === 'function') window.opsMailClose(); }
  function chatDock() {
    const host = $('opmChatHost'), t = curTarget(); if (!host || !t || typeof window.opsMailOpen !== 'function') return;
    const om = $('omcModal'), cur = typeof window.opsMailTarget === 'function' ? window.opsMailTarget() : null;
    if (om && om.classList.contains('is-dock') && cur && cur.target === t && !_cur.chatForce) { if (om.parentNode !== host) host.appendChild(om); return; }
    _cur.chatForce = false;
    const ct = _cur.chatTab || ''; _cur.chatTab = '';
    window.opsMailOpen(t, curTitleText(), { dock: host, tab: ct });
  }
  // 作業のタブの右の列に出す作業：選んだ作業 → 次の作業 → 済んでいない最初 → 最初
  function defaultStepId(st, sm) {
    const S = st.s || []; const x = sm.next || S.find(s => !s.d) || S[0]; return x ? x.id : '';
  }
  function render() {
    if (!_cur) return;
    navSync();
    const isJob = _cur.kind === 'job';
    const r = isJob ? null : rowById(_cur.id);
    sortSteps(_cur.st);
    const st = _cur.st, sm = summary(st), ro = readOnly(), today = todayStr();
    const lockedBy = (!isJob && typeof window.cloudIsLockedByOther === 'function') ? window.cloudIsLockedByOther(_cur.id) : null;
    // Design 63：題は案件名。2 行目にお客様・番号・向きと輸送モード・区間・REF#（空なら［REF# を入れる］）
    {
      const j = isJob ? jobById(_cur.jobId) : null, sh = j && _cur.shipId ? (j.data.ships || []).find(x => x.id === _cur.shipId) : null;
      const f = (r && r.data && r.data.fields) || {};
      const x = isJob ? (j ? { src: j.kind, job: j, dir: j.data.dir || '', mode: j.data.mode || '' } : null) : r ? { src: 'quote', r, dir: f['cond-direction'] || '', mode: f['cond-mode'] || '' } : null;
      const qr = isJob ? (j && j.preset_id ? rowById(j.preset_id) : null) : r;
      const shH = isPage() ? shipsHtml(j) : '';
      { const sb = $('opmShips'); if (sb) { sb.innerHTML = shH; sb.hidden = !shH; } }
      const name = isJob ? (j ? (j.title || '（名前なし）') + (sh && !shH ? '　' + (sh.label || '便') : '') : '') : r ? ((ttlParts('quote', _cur.id) || {}).val || caseTitle(r) || '（案件名なし）') : '';
      const pt = x ? portsText(x) : '', dm = x ? [dirLbl(x), x.mode].filter(Boolean).join(' ') : '';
      const sub = [isJob ? (j ? j.customer : '') : r ? r.customer : '', isJob && j ? KIND_LBL[j.kind].replace(/^\S+\s/, '') : '', dm, pt].filter(Boolean);
      $('opmTitle').textContent = name;
      $('opmTitle').title = name;
      { const tc = isTestCase(isJob ? (j ? { key: 'j:' + j.id, src: j.kind, job: j } : null) : { key: 'q:' + _cur.id, src: 'quote' }), h = $('opmTitle').parentNode;
        let c = h && h.querySelector(':scope > .otr-chip'); if (tc && !c && h) { c = document.createElement('span'); c.className = 'otr-chip'; c.textContent = '🧪 テスト'; c.title = 'テスト運用の案件（完了するとレポートを作ります）'; $('opmTitle').after(c); } else if (!tc && c) c.remove(); }
      $('opmSub').innerHTML = (qr && refOf(qr) ? refBtn(refOf(qr)) + ' ' : '') + esc(sub.join(' ・ '));
      const ids = isJob ? jobIds(j, _cur.shipId) : caseIds(r);
      const rf = $('opmRef'); if (rf) rf.innerHTML = ids && ids.length ? refTagsHtml(ids) : readOnly() ? refTagsHtml([], true) : '<button type="button" class="opm-link o-reftag is-empty is-go" data-opm="refgo" title="基幹 REF#（サイバーポートの取引名）を入れる">REF# を入れる</button>';
    }
    presPaint();   // 👀 同じ案件を開いている人
    const pct = sm.total ? Math.round(sm.done / sm.total * 100) : 0;
    $('opmHeadProg').innerHTML = '<span class="opm-bar"><span style="width:' + pct + '%"></span></span><b>' + sm.done + '/' + sm.total + ' 完了</b>';
    if (!_cur.tab) { _cur.tab = _nextTab || firstTab(); _cur.chatTab = _nextChatTab || ''; _nextTab = ''; _nextChatTab = ''; }
    const tab = _cur.tab;
    if (tab === 'work' && (!_cur.open || !st.s.some(s => s.id === _cur.open))) _cur.open = defaultStepId(st, sm);
    $('opmHeadMenu').innerHTML = headMenuHtml(isJob, ro);
    { const ha = $('opmHeadAdd'); if (ha) ha.hidden = ro; }
    const t = curTarget(), title = curTitleText();
    { const hk = $('opmHeadCall'); if (hk) { const ok = !!t && !!window.OpsCall; hk.hidden = !ok; if (ok) { hk.dataset.t = t; hk.dataset.title = title; } } }   // 📞 電話メモ（js/quote/ops-call.js）
    // メールの数：一覧で数えた数（追加の読み込みなし）→ なければチャットの数え（1 回だけ・今までの［💬 チャット］の帯と同じ）
    let mailN = (typeof window.opsMailCount === 'function' ? window.opsMailCount(t) : 0) || (t && CHC.map.get(t)) || 0;
    if (t && typeof window.opsMailBarHtml === 'function') window.opsMailBarHtml(t);   // 案件ごとに 1 回だけ数える（覚えていれば読まない＝今までの帯と同じ量・⚠ 未確認の差出人もここで）
    const ctx = isJob ? ctxTargets('job', _cur.jobId, _cur.shipId) : ctxTargets('case', _cur.id);
    const nPlan = allDls(st).filter(x => !x.virt && (dlCandShow(x, dlCand(x, ctx.ts, ctx.dir)) || x.aic || x.aiw)).length;
    // 🤖 メールから読んだ REF#・手がかり（確認待ち）：今までの畳んだ見出しの印を［情報］タブと番号の欄の見出しに（見積の案件だけ・今までと同じ）
    const aiRef = !isJob && idLegs('case', _cur.id).some(L => refMarkOf('case', _cur.id, L.n, L.val));
    const aiKeys = !isJob && idLegs('case', _cur.id).some(L => Object.keys(keysMarksOf('case', _cur.id, L.n)).length);
    _cur.aiIdNote = (aiRef ? ' <span class="o-refai is-sum">🤖 メールから読んだ REF#・確認待ち</span>' : '') + (aiKeys ? ' <span class="o-refai is-sum">🤖 メールから読んだ手がかり・確認待ち</span>' : '');
    // ---- タブ ----
    $('opmTabs').innerHTML = [['work', '☑ 作業', '', '', '作業'], ['plan', '📅 予定', nPlan, '', '予定'], ['mail', '💬 メール・チャット', mailN, draftHas(t), 'メール'], ['info', '📇 案件の情報', '', '', '情報']].map(v =>
      '<button type="button" role="tab" class="opm-tab' + (tab === v[0] ? ' is-on' : '') + '" data-opm="tab" data-v="' + v[0] + '" aria-selected="' + (tab === v[0]) + '"' + (v[0] === 'mail' ? ' data-t="' + esc(t || '') + '" title="この案件のメールとチャット' + (v[3] ? '・書きかけの下書きがあります' : '') + '"' : '') + '>' +
        '<span class="opm-tab-l">' + v[1] + '</span><span class="opm-tab-s">' + v[4] + '</span>' + (v[2] ? '<em class="opm-tab-n">' + v[2] + '</em>' : '') + (v[3] ? '<span class="opt-chat-dr">📝</span>' : '') + (v[0] === 'info' && (aiRef || aiKeys) ? '<span class="o-refai opm-tab-ai" title="メールから読んだ番号・手がかりの確認待ちがあります">🤖</span>' : '') + '</button>').join('');
    if (t && typeof window.opsMailPaintTabs === 'function') window.opsMailPaintTabs(t);   // ⚠ 未確認の差出人など（チャットで数えた分）
    const box = $('opmModal').querySelector('.opm-box');
    ['work', 'plan', 'mail', 'info'].forEach(k => box.classList.toggle('tab-' + k, k === tab));
    box.classList.toggle('ph-card', tab === 'work' && !!_cur.phCard);
    box.classList.toggle('pv-dl', tab === 'plan' && _cur.pv === 'dl');
    // ---- 上の知らせ（作業・予定のタブ）----
    let note = '';
    if (_cur.help) note += '<p class="opm-note">' + (isJob ? (_cur.shipId ? 'この便の' : 'この進行の') : '受注した案件の') + '、手配から請求までの作業を記録します（チームで共有）。チェックを入れると、日時と名前が残ります。作業名を押すと、右に手順・担当・やりとり・リンク・添付のカードが出ます。' +
      (tplName(st) ? '<br><small>ひな形：' + esc(tplName(st)) + '</small>' : '') + ' <button type="button" class="opm-link" data-opm="help">閉じる</button></p>';
    if (!isJob && targetsForCase(rowById(_cur.id)).length || isJob && autoTargetOfJob(jobById(_cur.jobId), _cur.shipId)) note += '<p class="opm-auto">🛰 サイバーポートで追跡中：出港・入港の実績、空コンテナの返却が入ると、当てはまる作業に自動でチェックが入ります（朝夕の自動確認の結果から）。</p>';
    if (lockedBy) note += '<p class="opm-lock">🔒 ' + esc(nameOf(lockedBy)) + ' さんがこの案件を編集中のため、いまは見るだけです。</p>';
    else if (ro) note += '<p class="opm-lock">ログインすると記録できます。</p>';
    const addBox = !ro && _cur.addOpen ? '<div class="opm-add"><select id="opmAddKind" aria-label="作業の種類">' + KINDS.map(k => '<option value="' + k[0] + '">' + (k[2] ? k[2] + ' ' : '') + k[1] + '</option>').join('') + '</select>' +
      (_cur.addDue ? '<span class="opm-add-due">📅 ' + md(_cur.addDue) + ' に挟みます<button type="button" class="opm-link" data-opm="adddue0" aria-label="日付を付けずに足す" title="日付を付けずに足す">✕</button></span>' : '') +
      (_cur.addDk && dlOf(st).find(d => d.id === _cur.addDk.id) ? '<span class="opm-add-due is-dk">⛳ ' + esc(stripLeg(dlLabel(st, dlOf(st).find(d => d.id === _cur.addDk.id)))) + (_cur.addDk.p === 'after' ? ' の後' : ' の前') + 'に挟みます<button type="button" class="opm-link" data-opm="adddk0" aria-label="チェックポイントにつながずに足す" title="チェックポイントにつながずに足す">✕</button></span>' : '') +
      '<input type="text" id="opmAddIn" maxlength="60" placeholder="作業を追加（例：保険の手配）"><button type="button" class="opm-btn" data-opm="add">＋ 追加</button><button type="button" class="opm-link" data-opm="addclose" aria-label="追加の欄を閉じる">閉じる</button></div>' +
      '<small class="opm-add-hint">外部＝お客様・サブコンがする作業（こちらは確認するだけ）／イレギュラー＝予定外に発生した作業</small>' : '';
    let h = '';
    if (tab === 'work') {
      h += note;
      if (!isJob) h += splitSecHtml(_cur.id, ro);
      h += inhBannerHtml(ro);
      // 🏐 ボールは相手側・⛳ ここで止まっている・🤖🛰 新しい日付は、表の上に 1 行の帯で（Design 63・4-2）
      if (sm.core) h += '<button type="button" class="opm-band is-ball" data-opm="card" data-id="' + esc(sm.core.id) + '">🏐 ボールは相手側：<b>' + esc(ballOf(sm.core, curCustomer())) + '</b> ・ 「' + esc(stripLeg(sm.core.l)) + '」' + (sm.blocked ? '<small>（あとの ' + sm.blocked + ' 件が待っています）</small>' : '') + '</button>';
      else if (sm.gate && sm.blocked) h += '<button type="button" class="opm-band is-gate" data-opm="tab" data-v="plan">⛳ ここで止まっています：<b>' + esc(stripLeg(dlLabel(st, sm.gate))) + ' ' + md(sm.gate.d) + '（' + relText(sm.gate.d, today) + '）</b><small>あとの ' + sm.blocked + ' 件が待っています</small></button>';
      if (nPlan) h += '<button type="button" class="opm-band is-new" data-opm="tab" data-v="plan">🤖 チェックポイントに新しい日付・候補が ' + nPlan + ' 件あります<span class="opm-band-go">予定で確かめる ›</span></button>';
      h += '<ol class="opm-steps">' + stepsHtml(st, sm, ro, today) + '</ol>';
      if (!st.s.length) h += '<p class="opm-empty">作業がありません。' + (ro ? '' : '［＋ 作業を足す］から足してください。') + '</p>';
      h += addBox;
      if (!ro && !_cur.addOpen) h += '<button type="button" class="opm-btn opm-add-step" data-opm="addopen">＋ 作業を足す</button>';
    } else if (tab === 'plan') {
      const pv = _cur.pv || 'tl';
      h += note;
      h += '<div class="opm-pv" role="group" aria-label="予定の見せ方">' + [['tl', '<span class="opm-tab-l">縦の線</span><span class="opm-tab-s">時間の線</span>', 'チェックポイントと作業を日付の順に 1 本の線に'], ['zu', '横の図', '流れの図（マイルストーン）'], ['dl', 'チェックポイント', 'チェックポイントの日付・メモを直す／足す']].map(v =>
        '<button type="button" class="opm-pv-b opm-pv-' + v[0] + (pv === v[0] ? ' is-on' : '') + '" data-opm="pv" data-v="' + v[0] + '" aria-pressed="' + (pv === v[0]) + '" title="' + v[2] + '">' + v[1] + '</button>').join('') + '</div>';
      h += planNoticeHtml(st);
      h += pv === 'zu' ? '<div class="opm-msi63">' + msBodyHtml(true) + '</div>' : tlHtml(st, sm, ro, today);
      h += addBox;
    } else if (tab === 'mail') {
      h += '<div class="opm-chat-host" id="opmChatHost"></div>';
    } else {
      h += infoHtml(isJob, r, st, ro);
    }
    // チャットの箱が中にあれば、描き直す前に外へ出しておく（innerHTML で消えないように）
    { const om = $('omcModal'); if (om && $('opmBody').contains(om)) document.body.appendChild(om); }
    $('opmBody').innerHTML = h;
    $('opmBody').dataset.tab = tab;
    rtCenter();
    drawerRender(st, ro, today);
    // ---- スマホの下の帯は 1 本だけ（Design 63）：作業・予定・情報＝［＋ 追加］［📞 電話メモ］［⋯］。作業カード・チャットは中の帯を使う ----
    $('opmPhBar').innerHTML = ro || tab === 'mail' || _cur.phCard ? '' : '<span class="opm-ph-w"><button type="button" class="opm-btn" data-opm="menu" aria-haspopup="menu" aria-expanded="false">＋ 追加</button><div class="opm-menu opm-ph-menu" role="menu" hidden>' + ADD_MENU + '</div></span>' +
      (t && window.OpsCall ? '<button type="button" class="opm-btn opm-ph-call" data-ocall="open" data-t="' + esc(t) + '" data-title="' + esc(title) + '" title="電話メモを残す">📞 電話メモ</button>' : '') +
      '<span class="opm-ph-w"><button type="button" class="opm-btn" data-opm="menu" aria-haspopup="menu" aria-expanded="false" aria-label="そのほかの操作">⋯</button><div class="opm-menu opm-ph-menu is-r" role="menu" hidden>' + headMenuHtml(isJob, ro) + '</div></span>';
    $('opmPhBar').hidden = !$('opmPhBar').innerHTML;
    if (tab === 'mail') chatDock();
    if (tab === 'plan' && _cur.pv === 'zu') { const sc = $('opmBody').querySelector('.opm-ms-scroll'), tn = sc && sc.querySelector('.opm-ms-node.is-today'); if (sc && tn && sc.scrollWidth > sc.clientWidth && !_cur.zuSet) { sc.scrollLeft = Math.max(0, tn.offsetLeft - sc.clientWidth / 3); _cur.zuSet = true; } }
    if ($('opmMs') && !$('opmMs').hidden) msRender();
    // 左の一覧・戻るの文字・ブラウザの戻る（メール・作業カードを見ている間は 1 段深い）
    if (isPage() && caseShown()) {
      leftSync();
      if (!_popping) { const sub = tab === 'mail' || drawerOpen(); if (sub && _hDepth === 1) histPush(2); else if (!sub && _hDepth === 2) histPop(1); }
    }
  }
  // 📇 案件の情報（Design 63・4-4）：番号・手がかり／基本情報／関係者。リンク・ファイル（ワークスペース）は右の列
  function infoHtml(isJob, r, st, ro) {
    const j = isJob ? jobById(_cur.jobId) : null, f = (r && r.data && r.data.fields) || {};
    const x = j ? { src: j.kind, job: j, dir: j.data.dir || '', mode: j.data.mode || '' } : r ? { src: 'quote', r, dir: f['cond-direction'] || '', mode: f['cond-mode'] || '' } : null;
    const row = (k, v) => v ? '<div class="opm-kv"><dt>' + k + '</dt><dd>' + v + '</dd></div>' : '';
    const tot = j ? totalsText(chargeTotals(j.data.charges)) : '';
    const memo = j ? String(j.data.note || '').trim() : String(f['qf-memo'] || '').trim();
    const ids = isJob ? idSecHtml('job', _cur.jobId) : idSecHtml('case', _cur.id);
    const whos = [...new Set((st.s || []).map(s => s.who).filter(Boolean))].map(nameOf);
    const pid = j ? (j.preset_id && rowById(j.preset_id) ? j.preset_id : '') : _cur.id;
    let h = '<div class="opm-info">';
    h += '<section class="opm-ibox opm-ibox-ids"><h4>🔢 番号・手がかり<small>REF#・B/L・ブッキング・コンテナなど（サイバーポートも）</small>' + (_cur.aiIdNote || '') + '</h4>' + (ids || '<p class="opm-sbox-none">番号の欄はありません。</p>') + '</section>';
    h += '<section class="opm-ibox opm-ibox-basic"><h4>📋 基本情報' + (j ? (idReadOnly('job', j.id) ? '' : '<button type="button" class="opm-btn opm-ibox-ed" data-opm="openjob" data-jid="' + esc(j.id) + '">✎ 直す</button>') : pid ? '<button type="button" class="opm-btn opm-ibox-ed" data-opm="quote" data-pid="' + esc(encodeURIComponent(pid)) + '" title="見積の入力画面で直します">💼 見積で直す</button>' : '') + '</h4><dl>' +
      row('お客様', esc(j ? j.customer || '' : r ? r.customer || '' : '')) + row('種類', esc(j ? KIND_LBL[j.kind] : '📦 見積から受注')) +
      row('向き・輸送', esc(x ? [dirLbl(x), x.mode].filter(Boolean).join(' ') : '')) + row('区間', esc(x ? portsText(x) : '')) +
      row('番号', esc(refOf(j ? (j.preset_id ? rowById(j.preset_id) : null) : r))) + row('請求の控え', esc(tot ? tot + (j && j.kind === 'regular' ? '／便' : '') : '')) +
      row('ひな形', esc(tplName(st) || '')) + row('メモ', esc(memo).replace(/\n/g, '<br>')) + '</dl></section>';
    h += partiesHtml(isJob, r, st);
    return h + '</div>';
  }
  // 👥 関係者（2026-12・ユーザーの依頼「関連するプレイヤーはすべて情報として渡したい」）
  //   6 つの組：お客様（ご担当者・立場・SI の名前）／取引のかたち（qf-via）／サブコン・代理店（明細のサブコン欄＋作業の相手）／
  //   船会社（手がかり・見積の航路）／メールの相手（チャットの件数を数えたときに読んだメール＝ops-mail.js opsMailParties・新しい読み込みなし）／社内。
  //   マスターにある会社は名前を押すとマスターの詳細（mdShowDetailPopup）
  const P_FIELD = { customer: ['🙋', 'お客様', 'cust'], agent: ['🌏', '代理店', 'agent'], sv: ['🚚', 'サブコン', 'sv'], team: ['👤', '自社', 'team'] };
  function mdHas(f, v) { try { return !!(v && typeof window.mdGet === 'function' && (window.mdGetCanon || window.mdGet)(f, v)); } catch (e) { return false; } }
  function pName(f, v, quiet) {
    v = String(v || '').trim(); if (!v) return '';
    const fs = f === 'agent' ? ['agent', 'sv'] : [f];
    const hit = fs.find(x => mdHas(x, v));
    return hit && typeof window.mdShowDetailPopup === 'function'
      ? '<button type="button" class="opm-link opm-pl-md" data-opm="mdopen" data-f="' + hit + '" data-v="' + esc(v) + '" title="マスターの詳細を開く">' + esc(v) + '</button>'
      : '<span class="opm-pl-nm">' + esc(v) + (f === 'team' || quiet ? '' : '<small class="opm-pl-unreg" title="マスターに登録がありません">未登録</small>') + '</span>';
  }
  const isAgentName = v => { try { return typeof window.statsIsAgent === 'function' && !!window.statsIsAgent(v); } catch (e) { return false; } };
  const coKeyP = v => String(v || '').toLowerCase().replace(/(株式会社|有限会社|\(株\)|（株）|co\.?,?\s*ltd\.?|inc\.?|corp(oration)?\.?|limited|company|[\s.,・()（）])/g, '');
  function partiesData(isJob, r, st) {
    const j = isJob ? jobById(_cur.jobId) : null, q = j ? (j.preset_id ? rowById(j.preset_id) : null) : r;
    const f = (q && q.data && q.data.fields) || {}, kind = isJob ? 'job' : 'case', id = isJob ? _cur.jobId : _cur.id;
    const cust = String((j ? j.customer : r && r.customer) || (q && q.customer) || f['qf-customer'] || '').trim();
    const person = String(f['qf-person'] || (q && q.person) || '').trim();
    const dir = j ? (j.data.dir || '') : (f['cond-direction'] || '');
    const t = curTarget(), mail = typeof window.opsMailParties === 'function' ? window.opsMailParties(t) : null;
    // 立場：メールの画面で手で決めた役 → AI で読んだ SI の名前 → 輸出入の向き
    let ship = shipNames(kind, id); if (!ship && isJob && q) ship = shipNames('case', q.id);
    let stance = '', stanceBy = '';
    const man = (mail || []).find(p => p.field === 'customer' && p.stanceBy === 'manual' && p.stance);
    if (man) { stance = man.stance; stanceBy = 'manual'; }
    else if (cust && ship) { const ck = coKeyP(cust); const hit = ck.length >= 2 && ['shipper', 'consignee', 'notify'].find(k => (ship[k] || []).some(v => { const vk = coKeyP(v); return vk.length >= 2 && (vk.includes(ck) || ck.includes(vk)); })); if (hit) { stance = hit; stanceBy = 'si'; } }
    if (!stance && cust) { if (/^export/.test(dir)) { stance = 'shipper'; stanceBy = 'dir'; } else if (/^import/.test(dir)) { stance = 'consignee'; stanceBy = 'dir'; } }
    // サブコン・代理店：明細のサブコン欄（行の数）＋作業の相手（作業の名前）
    const svs = new Map(), svAdd = (name, how) => { const v = String(name || '').trim(); if (!v) return; const k = canonName('sv', v) || v; let o = svs.get(k); if (!o) svs.set(k, o = { name: k, rows: 0, steps: [] }); how(o); };
    const rows = (q && q.data && q.data.rows) || [];
    rows.forEach(x => { if (x && x._type === 'data' && Array.isArray(x.cells)) svAdd(x.cells[2], o => o.rows++); });
    ((st && st.s) || []).forEach(x => { if (x && x.sv) svAdd(x.sv, o => { const nm = String(x.l || "").trim(); if (nm && !o.steps.includes(nm)) o.steps.push(nm); }); });
    // 船会社：手がかりの欄（往路・復路）→ 見積の航路のキャリア → 見積の船会社
    const crs = [], crAdd = (v, why) => { v = String(v || '').trim(); if (v && !crs.some(c => c.name === v)) crs.push({ name: v, why }); };
    idLegs(kind, id).forEach(L => { const k = idKeys(kind, id, L.n); crAdd(k.cr, (L.label ? L.label + 'の' : '') + '手がかり'); });
    if (isJob && q) idLegs('case', q.id).forEach(L => crAdd(idKeys('case', q.id, L.n).cr, '見積の手がかり'));
    try { (JSON.parse(f['z2-routes-data'] || '[]') || []).forEach(x => { if (x && x.enabled !== false && !x.ng && x.carrier) crAdd(x.carrier, '見積の航路'); }); } catch (e) { /* 何もしない */ }
    crAdd(f.z2Carrier, '見積の航路'); crAdd(q && q.carrier, '見積');
    // 社内
    const team = [], tAdd = (e, what) => { if (!e) return; let o = team.find(x => x.e === e); if (!o) team.push(o = { e, what: [] }); if (!o.what.includes(what)) o.what.push(what); };
    ((st && st.s) || []).forEach(x => { if (x && x.who) tAdd(x.who, '作業の担当'); });
    tAdd(f['qf-follower'], 'フォロー');
    tAdd(j ? j.created_by : q && q.created_by, j ? '進行を作った' : '見積を作った');
    const via = q && typeof window.quoteViaOf === 'function' ? window.quoteViaOf(f, cust) : null;
    return { cust, person, honor: String(f['qf-person-honor'] || '').trim(), stance, stanceBy, ship, via, svs: [...svs.values()], crs, mail, team, t };
  }
  function partiesHtml(isJob, r, st) {
    const d = partiesData(isJob, r, st), ST = (window.OpsSender && window.OpsSender.STANCE) || {};
    const grp = (cls, title, body, sub) => '<div class="opm-pl-g opm-pl-' + cls + '"><h5>' + title + (sub ? '<small>' + sub + '</small>' : '') + '</h5>' + body + '</div>';
    const none = t => '<p class="opm-pl-none">' + t + '</p>';
    const li = (a, b) => '<li><span class="opm-pl-a">' + a + '</span>' + (b ? '<span class="opm-pl-b">' + b + '</span>' : '') + '</li>';
    let h = '<section class="opm-ibox opm-ibox-who"><h4>👥 関係者<small>この案件にかかわる会社・人</small></h4><div class="opm-pl">';
    // ① お客様
    {
      let b = '';
      if (d.cust) {
        const by = d.stanceBy === 'manual' ? 'メールの画面で決めた立場' : d.stanceBy === 'si' ? 'SI の名前からの目安' : d.stanceBy === 'dir' ? '輸出入の向きからの目安' : '';
        b += '<ul class="opm-pl-ul">' + li(pName('customer', d.cust), (d.stance && ST[d.stance] ? '<span class="opm-pl-chip is-cust" title="' + esc(by) + '">' + esc(ST[d.stance]) + '</span>' : '') +
          (d.person ? '<span class="opm-pl-sm">ご担当：' + esc(d.person) + (d.honor === 'none' ? '' : ' ' + esc(d.honor || '様')) + '</span>' : '')) + '</ul>';
      } else b += none('お客様が未設定です。');
      if (d.ship) {
        const SL = { shipper: '荷送人', consignee: '荷受人', notify: '通知先' };
        b += '<ul class="opm-pl-ul opm-pl-si">' + Object.keys(SL).filter(k => (d.ship[k] || []).length).map(k => li('<small class="opm-pl-k">SI の' + SL[k] + '</small>', [...new Set(d.ship[k])].map(v => pName('customer', v, true)).join('、'))).join('') + '</ul>';
      }
      h += grp('cust', '🙋 お客様', b);
    }
    // ② 取引のかたち
    if (d.via && (d.via.v || d.via.k === 'direct' || d.via.o)) {
      const v = d.via, lbl = v.k === 'itaku' ? '🤝 業務委託' : v.k === 'direct' ? '🏭 直接' : '↳ 同業者経由';
      const nm = v.v ? pName(isAgentName(v.v) ? 'agent' : mdHas('sv', v.v) ? 'sv' : 'customer', v.v) : '';
      h += grp('via', '🤝 取引のかたち', '<ul class="opm-pl-ul">' + li('<span class="opm-pl-chip">' + lbl + '</span>', (nm ? (v.k === 'direct' ? '元の経由先：' : v.k === 'itaku' ? '委託元：' : '経由：') + nm : '') + (v.o ? ' <span class="opm-pl-sm">💬 直接の打診あり</span>' : '') + (v.src === 'master' ? ' <span class="opm-pl-sm">（マスターから）</span>' : '')) + '</ul>');
    }
    // ③ サブコン・代理店
    {
      const ag = d.svs.filter(o => isAgentName(o.name)), sv = d.svs.filter(o => !isAgentName(o.name));
      const one = (o, f) => li(pName(f, o.name), [o.rows ? '<span class="opm-pl-sm">見積の明細 ' + o.rows + ' 行</span>' : '', o.steps.length ? '<span class="opm-pl-sm">作業：' + o.steps.slice(0, 3).map(esc).join('、') + (o.steps.length > 3 ? ' ほか ' + (o.steps.length - 3) : '') + '</span>' : ''].join(''));
      h += grp('sv', '🚚 サブコン・🌏 代理店', (ag.length || sv.length) ? '<ul class="opm-pl-ul">' + ag.map(o => one(o, 'agent')).join('') + sv.map(o => one(o, 'sv')).join('') + '</ul>' : none('見積の明細のサブコン欄・作業の相手に、まだ会社がありません。'));
    }
    // ④ 船会社
    if (d.crs.length) h += grp('cr', '🚢 船会社', '<ul class="opm-pl-ul">' + d.crs.map(c => li(pName('sv', c.name), '<span class="opm-pl-sm">' + esc(c.why) + '</span>')).join('') + '</ul>');
    // ⑤ メールの相手
    {
      const ms = (d.mail || []).filter(p => p.field !== 'team');
      let b;
      if (!d.mail) b = none(d.t ? 'メールを数えています…' : 'この案件にはメールのアドレスがありません。');
      else if (!ms.length) b = none('社外からのメールはまだありません。');
      else b = '<ul class="opm-pl-ul">' + ms.map(p => {
        const F = P_FIELD[p.field] || null;
        const chip = F ? '<span class="opm-pl-chip is-' + F[2] + '">' + F[0] + ' ' + F[1] + (p.field === 'customer' && p.stance && ST[p.stance] ? '・' + esc(ST[p.stance]) : '') + '</span>' : '<span class="opm-pl-chip is-none" title="マスターに登録のない差出人">❓ 未登録</span>';
        const who = p.company ? pName(p.field === 'agent' ? 'agent' : p.field || 'customer', p.company) : '<span class="opm-pl-nm">' + esc(p.dom ? '@' + p.dom : (p.people[0] || {}).from || '') + '</span>';
        const ppl = p.people.map(x => esc(x.name || x.from)).filter(Boolean);
        return li(who + chip + (p.warn ? '<span class="opm-pl-chip is-warn" title="なりすましの疑い・送信元の確認に失敗したメールがあります">⚠ 確認</span>' : ''),
          '<span class="opm-pl-sm">' + p.n + ' 通' + (ppl.length ? '・' + ppl.slice(0, 4).join('、') + (ppl.length > 4 ? ' ほか' : '') : '') + '</span>');
      }).join('') + '</ul>';
      h += grp('mail', '✉ メールの相手', b + '<button type="button" class="opm-link opm-pl-go" data-opm="tab" data-v="mail">💬 メール・チャットを開く ›</button>', 'この案件に届いたメールの差出人');
    }
    // ⑥ 社内
    {
      const tm = d.team.slice();
      (d.mail || []).filter(p => p.field === 'team').forEach(p => p.people.forEach(x => { const e = x.from; let o = tm.find(y => y.e === e); if (!o) tm.push(o = { e, what: [], nm: x.name }); if (!o.what.includes('メールを送った')) o.what.push('メールを送った'); }));
      h += grp('team', '👤 社内', tm.length ? '<ul class="opm-pl-ul">' + tm.map(o => li('<span class="opm-pl-nm">' + esc(nameOf(o.e) || o.nm || o.e) + '</span>', '<span class="opm-pl-sm">' + o.what.map(esc).join('・') + '</span>')).join('') + '</ul>' : none('作業に担当がまだいません。'));
    }
    return h + '</div></section>';
  }
  // メールの相手は、チャットの件数を数え終わったときに届く（ops-mail.js）→ 開いている［案件の情報］の関係者だけ描き直す
  document.addEventListener('ops:mailparties', e => {
    if (!_cur || _cur.tab !== 'info' || !e.detail || e.detail.target !== curTarget()) return;
    const old = $('opmModal') && $('opmModal').querySelector('.opm-ibox-who'); if (!old) return;
    const isJob = _cur.kind === 'job';
    old.outerHTML = partiesHtml(isJob, isJob ? null : rowById(_cur.id), _cur.st);
  });
  // 🤝 重ねて保存できたあと：ほかの人の変更が入っていれば画面にも入れる（保存している間に自分がさらに直した分は残す）
  function afterMerge(cur, snap, merged) {
    if (!cur || !merged) return;
    cur.base = JSON.parse(JSON.stringify(merged));
    if (_cur !== cur || deepSame(merged, snap)) return;
    cur.st = ensureDl(JSON.parse(JSON.stringify(deepSame(cur.st, snap) ? merged : OM().mergeSt(snap, cur.st, merged).value)));
    render();
  }
  async function commit(comment, copts) {
    if (!_cur) return;
    if (_lkUndo) lkUndoHide();   // ほかの変更をしたら、ドラッグでつないだ直後の［元に戻す］は消す（あとの変更まで戻さない）
    if (_cur.kind === 'job') return commitJobSteps(copts);
    sortSteps(_cur.st);
    origStamp(_cur.st, savedOf(rowById(_cur.id)));
    const id = _cur.id, snapshot = JSON.parse(JSON.stringify(_cur.st)), cur = _cur;
    render();
    const ok = await save(id, snapshot, comment, { base: cur.base, auto: !!(copts && copts.auto), done: m => afterMerge(cur, snapshot, m) });
    renderTab();
    if (ok) { try { document.dispatchEvent(new CustomEvent('ops:saved', { detail: { target: 'q:' + id } })); } catch (e) { /* 何もしない */ } }
    if (!ok && _cur && _cur.id === id) {   // 書けなかったら、保存されている内容へ戻す
      const r = rowById(id); _cur.st = r ? ensureDl(JSON.parse(JSON.stringify(stateOf(r)))) : _cur.st; _cur.base = r ? savedOf(r) : _cur.base; render();
    }
    return ok;
  }
  async function toggle(i) {
    if (readOnly()) return;
    const x = _cur.st.s[i]; if (!x) return;
    const me = typeof window.cloudCurrentEmail === 'function' ? window.cloudCurrentEmail() : '';
    const wait = waitingOn(_cur.st, x);
    const cb = blockedBy(_cur.st, x);
    // ⛩ 締め切りの関所で止まっている作業は、確かめずに済みにできる（日付の目安なので・試しに済ませる流れを止めない）
    if (!x.d && cb && !cb.gate && typeof window.uiConfirm === 'function') {
      const ok = await window.uiConfirm({ title: 'コアポイントがまだ済んでいません', lines: ['🏐 コアポイント「' + cb.l + '」が済むまで、それより後の作業は止まっています（ボールは ' + ballOf(cb, curCustomer()) + ' 側）。', '「' + x.l + '」を、それでも完了にしますか？'], okLabel: 'それでも完了にする' });
      if (!ok || !_cur || _cur.st.s[i] !== x) return;
    }
    if (!x.d && wait.length && typeof window.uiConfirm === 'function') {
      const ok = await window.uiConfirm({ title: '前の作業がまだ済んでいません', lines: ['「' + x.l + '」は、次の作業が済んでから行う決まりです：', ...wait.map(p => '・' + p.l), 'それでも完了にしますか？'], okLabel: 'それでも完了にする' });
      if (!ok || !_cur || _cur.st.s[i] !== x) return;
    }
    x.d = !x.d; delete x.ai;   // 人が直したら 🤖 の札は外す
    if (x.d) { x.at = new Date().toISOString(); x.by = me; } else { x.at = ''; x.by = ''; }
    x.src = '';   // 自動で入ったチェックを外しても、同じ作業へは二度と自動で入れない（st.ax に残る）
    const sm = summary(_cur.st);
    const freed = x.d ? sucSteps(_cur.st, x).filter(s => !s.d && !waitingOn(_cur.st, s).length) : [];
    const coreBack = x.d && x.core ? (sm.core ? '（次のコアポイント「' + sm.core.l + '」でまた止まります）' : '') : '';
    commit(x.d ? ('✅ 業務：「' + x.l + '」を完了' + (x.core ? '（🏐 コアポイント：ボールがこちらに戻りました）' : '') + (sm.all ? '（すべての作業が完了）' : '')) : '');
    if (x.d && x.core) toast('🏐 ボールがこちらに戻りました。以降の作業に取りかかれます' + coreBack, 'success', 4000);
    else if (freed.length) toast('⛓ 次に取りかかれます：' + freed.map(s => s.l).join('、'));
  }
  // 前の作業・後続の作業を足す／外す（どちらも x.pre を書き換える）
  function setPre(xi, yid, on, suc) {
    if (readOnly()) return; const st = _cur.st;
    let x = st.s[xi], y = st.s.find(s => s.id === yid); if (!x || !y) return;
    if (suc) { const t = x; x = y; y = t; }   // 後続＝y の前の作業に x を入れる
    const cur = preIds(st, x);
    if (on) { if (cur.indexOf(y.id) >= 0) return; if (!canPre(st, x, y)) { toast('⚠️ 順番がぐるぐる回ってしまうため、つなげません', 'warn', 3000); return; } x.pre = cur.concat(y.id); }
    else { const n = cur.filter(id => id !== y.id); if (n.length) x.pre = n; else delete x.pre; }
    // 片方だけに日付（期限）があるときは、日付の無いほうを同じ日にする（前の作業＝その日以前・後続＝その日以降を満たす・2026-12）
    let auto = '';
    if (on && !!x.due !== !!y.due) {
      const from = x.due ? x : y, to = x.due ? y : x;
      applyDue(to, from.due);
      auto = '（日付の無かった「' + to.l + '」の期限を、' + (to === y ? '後続' : '前') + 'の作業「' + from.l + '」と同じ ' + md(from.due) + ' にしました）';
      toast('📅 「' + to.l + '」の期限を ' + md(from.due) + ' にしました（' + (to === y ? 'この日以前' : 'この日以降') + 'に行う作業のため・あとで直せます）', 'info', 4500);
    }
    commit(on ? '⛓ 業務：「' + x.l + '」は「' + y.l + '」のあとに' + auto : '');
  }
  function move(i, d) {
    if (readOnly()) return;
    const s = _cur.st.s, j = i + d; if (j < 0 || j >= s.length) return;
    [s[i], s[j]] = [s[j], s[i]]; commit();
  }
  // ドラッグで並べ替え（作業の左端の ⠿ をつかむ・マウスでも指でも）。to＝入れたい位置（0〜件数）
  function moveTo(from, to) {
    if (readOnly()) return;
    const s = _cur.st.s; if (from < 0 || from >= s.length) return;
    if (to > from) to--;
    if (to === from || to < 0 || to > s.length - 1) return;
    const [x] = s.splice(from, 1); s.splice(to, 0, x); commit();
  }
  let _drag = null;
  // kind='step'＝作業（ol.opm-steps > li.opm-step・番号＝並びの位置）／'dl'＝締め切り（.opm-dl-list > .opm-dl-row・番号＝表示の位置）
  const DRAG_ITEM = { step: '.opm-step', dl: '.opm-dl-row' };
  function dragStart(e, grip) {
    if (readOnly() || e.button > 0) return;
    const kind = grip.dataset.kind === 'dl' ? 'dl' : 'step', sel = DRAG_ITEM[kind];
    const li = grip.closest(sel), ol = li && li.parentElement; if (!li) return;
    e.preventDefault();
    const lis = Array.from(ol.querySelectorAll(':scope > ' + sel)), from = lis.indexOf(li);
    _drag = { kind, sel, from, to: from, li, ol, id: e.pointerId, lk: kind === 'step' && lkOn() && !li.classList.contains('is-done') ? { kind: 'step', el: li } : null };
    li.classList.add('is-dragging'); document.body.classList.add('opm-dragging');
    try { grip.setPointerCapture(e.pointerId); } catch (_) {}
    const mv = ev => dragMove(ev), up = ev => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); dragEnd(ev.type === 'pointercancel'); };
    grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  }
  function dragMove(e) {
    if (!_drag) return;
    if (_drag.lk) {   // 並べ替えの途中で右の「📅 予定」の上に来たら、つなぐ動きに切り替える
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      if (hit && hit.closest && hit.closest('#opmModal .opm-side')) {
        lkHover(_drag.lk, e);
        _drag.ol.querySelectorAll('.drop-before').forEach(l => l.classList.remove('drop-before')); _drag.ol.classList.remove('drop-end'); _drag.to = _drag.from;
        return;
      }
      lkClear(_drag.lk, true);
    }
    const lis = Array.from(_drag.ol.querySelectorAll(':scope > ' + _drag.sel));
    let to = lis.length;
    for (let k = 0; k < lis.length; k++) { const r = lis[k].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { to = k; break; } }
    _drag.to = to;
    lis.forEach((l, k) => { l.classList.toggle('drop-before', k === to && to !== _drag.from && to !== _drag.from + 1); });
    _drag.ol.classList.toggle('drop-end', to === lis.length && to !== _drag.from + 1);
    // 画面の端に近づいたら、中身をスクロール
    const box = _drag.ol.closest('.opm-body'); if (box) { const r = box.getBoundingClientRect(); if (e.clientY < r.top + 40) box.scrollTop -= 12; else if (e.clientY > r.bottom - 40) box.scrollTop += 12; }
  }
  function dragEnd(cancel) {
    const d = _drag; _drag = null; if (!d) return;
    document.body.classList.remove('opm-dragging');
    d.li.classList.remove('is-dragging'); d.ol.classList.remove('drop-end');
    d.ol.querySelectorAll('.drop-before').forEach(l => l.classList.remove('drop-before'));
    const lt = d.lk && d.lk.tgt; if (d.lk) lkClear(d.lk);
    if (cancel) return;
    if (lt) { lkDrop(d.lk, lt); return; }
    if (d.kind === 'dl') dlMoveTo(d.from, d.to);
    else {   // 作業は表示の並び（次・まとまり）と保存の並びが違うため、行の data-i（保存の番号）で動かす（Design 61）
      const lis = Array.from(d.ol.querySelectorAll(':scope > ' + d.sel)), fi = +d.li.dataset.i;
      if (d.to === d.from || d.to === d.from + 1) return;
      const ti = d.to < lis.length ? +lis[d.to].dataset.i : (lis.length ? +lis[lis.length - 1].dataset.i + 1 : 0);
      if (isNaN(fi) || isNaN(ti)) return;
      moveTo(fi, ti);
    }
  }
  // ---------- ⛓ 作業と予定（締め切り）をドラッグでつなぐ（PC だけ・2026-12） ----------
  // 作業の ⠿／📅 をつかんで右の「📅 予定」へ、または右の予定をつかんで作業の行へ落とすと、作業カードの「締め切り」の選択と同じ決まりでつなぐ。
  // つないだあと 8 秒は［元に戻す］（つなぐ前の st に戻す）。スマホ・タッチの端末・右の欄が無い幅では従来どおり作業カードの選択欄で。
  function setDk(x, id, p) {   // 作業 x をチェックポイント id につなぐ（空＝外す）。日付は「予定に日付があれば作業へ／未定なら作業の期限を予定へ」
    x.dk = id; delete x.aid;
    if (!id || p === 'before') delete x.dkp; else if (p === 'after') x.dkp = 'after';   // p を省くと、前／後は今のまま
    if (isAft(x)) return;   // 後（〜のあとで）の作業は日付をそろえない（自分の期限が無ければ、チェックポイントの日付の段に並ぶ）
    const dl = dlOf(_cur.st).find(d => d.id === x.dk), nw = new Date().toISOString();
    if (dl && dl.d) { x.due = dl.d; x.dueAt = nw; } else if (dl && x.due) { dl.d = x.due; dl.dAt = nw; }
  }
  let _lk = null, _lkUndo = null;
  function lkOn() {
    if (readOnly()) return false;
    if (window.matchMedia && !window.matchMedia('(pointer: fine)').matches) return false;
    const side = $('opmModal') && $('opmModal').querySelector('.opm-side .opm-plan, #opmDrawer .opm-dl-list, .opm-rt .opm-tld');
    return !!(side && side.getClientRects().length && getComputedStyle(side).visibility !== 'hidden');
  }
  function lkPress(e, kind, el, touch) {   // 押しただけ（クリック）と区別するため、5px 動いてからつかむ。touch＝指のつまみ（右の欄が無くても、時間の線の ⛳ へ運べる）
    if (e.button > 0 || (touch ? readOnly() : !lkOn())) return;
    const sx = e.clientX, sy = e.clientY, pid = e.pointerId;
    const cleanup = () => { document.removeEventListener('pointermove', mv, true); document.removeEventListener('pointerup', up, true); document.removeEventListener('pointercancel', cc, true); window.removeEventListener('keydown', esc_, true); };
    const mv = ev => {
      if (ev.pointerId !== pid) return;
      if (!_lk) { if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 5) return; _lk = { kind, el, touch: !!touch }; el.classList.add('is-lk-src'); document.body.classList.add('opm-lk-dragging'); try { window.getSelection().removeAllRanges(); } catch (_) {} lkAutoScroll(_lk); }
      ev.preventDefault(); _lk.ev = { clientX: ev.clientX, clientY: ev.clientY }; lkHover(_lk, _lk.ev);
    };
    const up = ev => { if (ev.pointerId !== pid) return; cleanup(); const d = _lk; _lk = null; if (!d) return; const t = d.tgt; lkClear(d);
      // 運んだあとのクリック（予定の行＝その場所へ移る）を 1 回だけ止める
      const stop = c => { c.stopPropagation(); c.preventDefault(); }; document.addEventListener('click', stop, true); setTimeout(() => document.removeEventListener('click', stop, true), 0);
      if (t) lkDrop(d, t); };
    const cc = ev => { if (ev.pointerId !== pid) return; cleanup(); const d = _lk; _lk = null; if (d) lkClear(d); };
    const esc_ = ev => { if (ev.key !== 'Escape' || !_lk) return; ev.preventDefault(); ev.stopImmediatePropagation(); ev.__opsHandled = true; cleanup(); const d = _lk; _lk = null; lkClear(d); };
    document.addEventListener('pointermove', mv, true); document.addEventListener('pointerup', up, true); document.addEventListener('pointercancel', cc, true); window.addEventListener('keydown', esc_, true);
    if (kind === 'step' || touch) e.preventDefault();   // ⠿ をつかんだときは文字の選択を始めない（予定の行はボタンなので押したままにする）
  }
  // 運んでいる間、画面（中身の箱）の上下の端に近づいたら自動でスクロールする（止まっていても続ける・指でも PC でも）
  function lkScroller(x, y) {
    const ov = $('opmModal'); let e = document.elementFromPoint(x, y);
    while (e && e !== document.body) { if (ov && !ov.contains(e)) break; const cs = getComputedStyle(e); if (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 2) return e; e = e.parentElement; }
    return (ov && ov.querySelector('.opm-body')) || document.scrollingElement;
  }
  function lkAutoScroll(d) {
    const tick = () => {
      if (_lk !== d) return;
      const ev = d.ev;
      if (ev) {
        const box = lkScroller(ev.clientX, ev.clientY), r = box === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : box.getBoundingClientRect();
        const top = Math.max(r.top, 0), bot = Math.min(r.bottom, window.innerHeight), edge = d.touch ? 72 : 48;
        let v = 0;
        if (ev.clientY < top + edge) v = -Math.ceil((top + edge - ev.clientY) / edge * 14);
        else if (ev.clientY > bot - edge) v = Math.ceil((ev.clientY - (bot - edge)) / edge * 14);
        if (v) { const b0 = box.scrollTop; box.scrollTop += Math.max(-20, Math.min(20, v)); if (box.scrollTop !== b0) lkHover(d, ev); }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  function lkSrc(d) {   // 運んでいるもの → { x: 作業, dl: チェックポイント }
    const st = _cur && _cur.st; if (!st) return {};
    if (d.kind === 'step') return { x: st.s[+d.el.dataset.i] };
    return { dl: dlOf(st).find(o => o.id === d.el.dataset.dl) };
  }
  // 落とす位置で「前（〜までに）」か「後（〜のあとで）」かを決める（2026-12・ユーザー「予定の前か後かをドラッグする位置で直感的に」）。
  // 作業 → チェックポイント：チェックポイントの上半分＝前・下半分＝後（作業がチェックポイントの上／下に入る）。
  // チェックポイント → 作業：作業の上半分＝チェックポイントが作業の上に入る＝作業は後・下半分＝作業は前。
  const SIDE_TXT = { before: '前', after: '後' };
  const lkBar = el => (el.classList.contains('opm-tld') && el.querySelector(':scope > .opm-tld-b')) || el;   // 時間の線の ⛳ は、帯（ボタン）の上下で決める（下の［＋ 前に作業］の段は「下」）
  function lkSide(d, el, e) {
    const r = lkBar(el).getBoundingClientRect(), top = e.clientY < r.top + r.height / 2;
    return d.kind === 'step' ? (top ? 'before' : 'after') : (top ? 'after' : 'before');
  }
  function lkTip(x, dl, side, kind) {
    const st = _cur.st, lb = stripLeg(dlLabel(st, dl)), af = side === 'after', cur = x.dk === dl.id ? (isAft(x) ? 'after' : 'before') : '';
    const what = af ? '<b>' + esc(lb) + ' の後</b>（通ってからする作業）' : '<b>' + esc(lb) + ' の前</b>（それまでに済ませる作業）';
    if (cur === side) return '⛓ 「' + esc(stripLeg(x.l)) + '」は、もう ' + what + ' です';
    const prev = x.dk ? dlOf(st).find(o => o.id === x.dk) : null;
    let t = (af ? '▼ ' : '▲ ') + '「' + esc(stripLeg(x.l)) + '」を ' + what + ' にします';
    if (!af) {
      if (dl.d) { if (x.due !== dl.d) t += '<br>作業の期限' + (x.due ? '（いま ' + esc(md(x.due)) + '）' : '') + 'が <b>' + esc(md(dl.d)) + '</b> になります'; }
      else if (x.due) t += '<br>未定の予定に、作業の期限 <b>' + esc(md(x.due)) + '</b> が入ります';
    } else t += '<br><small>' + esc(lb) + ' を通るまで、この作業は止まります</small>';
    if (cur) t += '<br><small>いまは「' + SIDE_TXT[cur] + '」です。「' + SIDE_TXT[side] + '」に変えます</small>';
    else if (prev) t += '<br><small>いまの「' + esc(stripLeg(dlLabel(st, prev))) + '」からつなぎ替えます</small>';
    return t + '<br><small class="opm-lk-tip-k">「' + SIDE_TXT[af ? 'before' : 'after'] + '」にするには、少し' + ((kind === 'step') === af ? '上' : '下') + 'へ</small>';
  }
  function lkMark(d, el, side) {   // 入る場所に線と札（作業 → ⛳ は ⛳ の上か下、⛳ → 作業は作業の上か下）
    let m = d.mark;
    if (!m) { m = d.mark = document.createElement('div'); m.className = 'opm-lk-mark'; m.setAttribute('aria-hidden', 'true'); m.innerHTML = '<span></span>'; document.body.appendChild(m); }
    const r = lkBar(el).getBoundingClientRect(), top = d.kind === 'step' ? side === 'before' : side === 'after';
    m.classList.toggle('is-aft', side === 'after'); m.classList.toggle('is-top', top);
    m.style.left = r.left + 'px'; m.style.width = r.width + 'px'; m.style.top = (top ? r.top - 2 : r.bottom - 2) + 'px';
    m.firstChild.textContent = d.kind === 'step' ? (side === 'after' ? '▼ 後（のあとで）' : '▲ 前（までに）') : '⛳ ここに入る → 作業は「' + SIDE_TXT[side] + '」';
  }
  function lkHover(d, e) {
    const st = _cur && _cur.st; if (!st) return null;
    const ov = $('opmModal'), s = lkSrc(d);
    if (!d.ghost) {
      const g = d.ghost = document.createElement('div'); g.className = 'opm-lk-ghost'; g.setAttribute('aria-hidden', 'true');
      g.textContent = d.kind === 'step' ? '☐ ' + (s.x ? stripLeg(s.x.l) : '') : '📅 ' + (s.dl ? stripLeg(dlLabel(st, s.dl)) + (s.dl.d ? ' ' + md(s.dl.d) : '') : '');
      document.body.appendChild(g);
      const s0 = ov.querySelector('.opm-step, .opm-tlc');
      const zone = d.kind === 'step' ? ov.querySelector('.opm-side .opm-plan, #opmDrawer .opm-dl-list') : s0 && (s0.closest('.opm-tl') || s0.parentElement);
      if (zone) { zone.classList.add('is-lk-zone'); d.zone = zone; }
    }
    if (d.touch) { d.ghost.style.left = Math.max(4, e.clientX - 150) + 'px'; d.ghost.style.top = Math.max(4, e.clientY - 64) + 'px'; }   // 指の左上に出す（指で隠れない）
    else { d.ghost.style.left = (e.clientX + 14) + 'px'; d.ghost.style.top = (e.clientY + 10) + 'px'; }
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    let tgt = null, x = s.x, dl = s.dl;
    if (d.kind === 'step') { const b = hit && hit.closest && hit.closest('.opm-side .opm-plan-r[data-dl]:not([data-dl=""]), #opmDrawer .opm-dl-row[data-dl], #opmModal .opm-tld[data-dl]'); if (b) { dl = dlOf(st).find(o => o.id === b.dataset.dl); if (dl) tgt = b; } }
    else { const li = hit && hit.closest && hit.closest('#opmModal .opm-step:not(.is-done), #opmModal .opm-tlc:not(.is-done)'); if (li && li.dataset.i != null) { x = st.s[+li.dataset.i]; if (x) tgt = li; } }
    const side = tgt && x && dl ? lkSide(d, tgt, e) : '';
    if (tgt !== d.tgtEl || side !== d.side) {
      if (d.tgtEl) d.tgtEl.classList.remove('is-lk-tgt');
      if (d.tip) { d.tip.remove(); d.tip = null; }
      if (d.mark && !side) { d.mark.remove(); d.mark = null; }
      d.tgtEl = tgt; d.side = side;
      if (tgt && x && dl) {
        tgt.classList.add('is-lk-tgt'); lkMark(d, tgt, side);
        const tip = d.tip = document.createElement('div'); tip.className = 'opm-lk-tip'; tip.setAttribute('role', 'status'); tip.innerHTML = lkTip(x, dl, side, d.kind);
        document.body.appendChild(tip);
        const r = tgt.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
        const inTl = tgt.classList.contains('opm-tld');   // 時間の線の ⛳ に落とすときは、説明を右に（左は案件の一覧）
        let left = d.kind === 'step' ? (inTl ? r.right + 12 : r.left - tw - 12) : r.left + 40, top = d.kind === 'step' ? r.top + r.height / 2 - th / 2 : r.bottom + 6;
        if (d.kind === 'dl' && side === 'before') top += 28;   // 下の端の線と札の下へ
        if (d.kind === 'dl' && top + th > window.innerHeight - 8) top = r.top - th - (side === 'after' ? 34 : 6);
        if (d.touch) {   // 指で隠れないよう、画面の上か下の端に横長で（指が下半分なら上・上半分なら下）
          tip.classList.add('is-touch'); left = 8; top = e.clientY > window.innerHeight / 2 ? 8 : window.innerHeight - tip.offsetHeight - 8;
        }
        tip.style.left = Math.max(8, Math.min(left, window.innerWidth - tw - 8)) + 'px'; tip.style.top = Math.max(8, top) + 'px';
      }
    }
    else if (d.mark && d.tgtEl) lkMark(d, d.tgtEl, side);   // 中身が動いた（スクロール）ときも線を合わせる
    d.tgt = tgt && x && dl ? { x, dl, side } : null;
    return d.tgt;
  }
  function lkClear(d, keep) {   // keep＝並べ替えに戻るとき（影の札だけ片づけ、つかんだ印は残す）
    if (!d) return;
    if (d.tgtEl) d.tgtEl.classList.remove('is-lk-tgt'); d.tgtEl = null; d.tgt = null;
    if (d.tip) { d.tip.remove(); d.tip = null; }
    if (d.mark) { d.mark.remove(); d.mark = null; } d.side = '';
    if (d.ghost) { d.ghost.remove(); d.ghost = null; }
    if (d.zone) { d.zone.classList.remove('is-lk-zone'); d.zone = null; }
    if (!keep) { if (d.el) d.el.classList.remove('is-lk-src'); document.body.classList.remove('opm-lk-dragging'); }
  }
  function lkDrop(d, t) {
    if (readOnly() || !_cur) return;
    const st = _cur.st, x = t.x, dl = t.dl;
    if (!x || !dl || x.d || st.s.indexOf(x) < 0) return;
    const lb = stripLeg(dlLabel(st, dl));
    const side = t.side === 'after' ? 'after' : 'before';
    if (x.dk === dl.id && isAft(x) === (side === 'after')) { toast('「' + stripLeg(x.l) + '」は、もう「' + lb + '」の' + SIDE_TXT[side] + 'です', 'info', 2500); return; }
    const before = JSON.parse(JSON.stringify(st)), id = _cur.id;
    setDk(x, dl.id, side);
    commit();
    const msg = '⛓ 「' + stripLeg(x.l) + '」を「' + lb + '」の' + SIDE_TXT[side] + 'にしました' + (side === 'before' && dl.d ? '（期限 ' + md(dl.d) + '）' : '');
    lkFlash(dl.id);
    lkUndoShow(id, before, msg);
  }
  function lkFlash(dlId) {   // つながった作業と予定を少しのあいだ黄色く光らせる
    const ov = $('opmModal'); if (!ov || !_cur) return;
    const els = [];
    _cur.st.s.forEach((s, i) => { if (s.dk === dlId) { const li = ov.querySelector('.opm-step[data-i="' + i + '"], .opm-tlc[data-i="' + i + '"]'); if (li) els.push(li); } });
    ov.querySelectorAll('.opm-plan-r[data-dl], #opmDrawer .opm-dl-row[data-dl], .opm-tld[data-dl]').forEach(b => { if (b.dataset.dl === dlId) els.push(b); });
    els.forEach(el => el.classList.add('is-lk-hi'));
    setTimeout(() => els.forEach(el => el.classList.remove('is-lk-hi')), 1800);
  }
  function lkUndoShow(id, before, msg) {
    const ov = $('opmModal'); if (!ov) return;
    let bar = ov.querySelector('.opm-lk-undo');
    if (!bar) { bar = document.createElement('div'); bar.className = 'opm-lk-undo'; bar.setAttribute('role', 'status'); ov.appendChild(bar); }
    bar.innerHTML = '<span></span><button type="button" class="opm-lk-undo-b">元に戻す</button>';
    bar.firstChild.textContent = msg; bar.hidden = false;
    if (_lkUndo && _lkUndo.tm) clearTimeout(_lkUndo.tm);
    _lkUndo = { id, before, tm: setTimeout(lkUndoHide, 8000) };
    bar.querySelector('button').addEventListener('click', () => {
      const u = _lkUndo; lkUndoHide();
      if (!u || !_cur || _cur.id !== u.id || readOnly()) return;
      _cur.st = u.before; commit(); toast('つなぐ前に戻しました', 'info', 2000);
    });
  }
  function lkUndoHide() {
    if (_lkUndo && _lkUndo.tm) clearTimeout(_lkUndo.tm); _lkUndo = null;
    const bar = $('opmModal') && $('opmModal').querySelector('.opm-lk-undo'); if (bar) bar.hidden = true;
  }
  async function del(i) {
    if (readOnly()) return;
    const x = _cur.st.s[i]; if (!x) return;
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '作業を消しますか？', lines: ['「' + x.l + '」をこの案件のチェックリストから消します。'], okLabel: '消す', danger: true }) : true;
    if (!ok || !_cur) return;
    _cur.st.s.splice(i, 1);
    _cur.st.s.forEach(s => { if (Array.isArray(s.pre)) { s.pre = s.pre.filter(id => id !== x.id); if (!s.pre.length) delete s.pre; } });
    commit();
  }
  // ⛳ 日付のある作業カードをチェックポイントに変える（2026-12・ユーザーの選択「カードがチェックポイントに変わる」）。
  // カードは消え、同じ名前・日付のチェックポイント（自由な名前）になる。済みのカードは通過済み。このカードを「前の作業」にしていた作業は、
  // チェックポイントの「後」の作業になる。やりとり・リンク・添付のあるカードは記録が消えるので変えない
  function canCp(x) { return !!(x && x.due && !x.dk); }
  async function toCheckpoint(i) {
    if (readOnly()) return;
    const x = _cur.st.s[i]; if (!canCp(x)) return;
    const rec = notesOf(x).length + filesOf(x).length + linksOf(x).length;
    if (rec) { toast('⚠️ 「' + stripLeg(x.l) + '」には、やりとり・リンク・添付があるので、チェックポイントに変えられません', 'warn', 4000); return; }
    const suc = _cur.st.s.filter(s => s !== x && Array.isArray(s.pre) && s.pre.indexOf(x.id) >= 0);
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'チェックポイントに変えますか？', lines: ['「' + stripLeg(x.l) + '」（' + md(x.due) + '）を ⛳ チェックポイントにします。作業カードはなくなります。'].concat(x.who ? ['担当（' + nameOf(x.who) + '）の記録はなくなります。'] : []).concat(suc.length ? ['このあとの作業（' + suc.map(s => stripLeg(s.l)).join('・') + '）は、チェックポイントの「後」の作業になります。'] : []), okLabel: 'チェックポイントにする' }) : true;
    if (!ok || !_cur) return;
    const k = _cur.st.s.indexOf(x); if (k < 0) return;
    const dl = { id: 'd' + newId().slice(1), k: 'free', l: stripLeg(x.l).slice(0, 40), d: x.due, dAt: new Date().toISOString(), note: '', g: (String(_cur.st.tpl || '').split('+').length > 1) ? legOf(x.l) : 0 };
    if (x.d) dl.ok = true;
    ensureDl(_cur.st).dl.push(dl);
    _cur.st.s.splice(k, 1);
    _cur.st.s.forEach(s => {
      if (!Array.isArray(s.pre) || s.pre.indexOf(x.id) < 0) return;
      s.pre = s.pre.filter(id => id !== x.id); if (!s.pre.length) delete s.pre;
      if (!s.dk) { s.dk = dl.id; s.dkp = 'after'; }
    });
    if (_cur.open === x.id) _cur.open = '';
    commit('⛳ 業務：作業「' + stripLeg(x.l) + '」をチェックポイントにしました（' + md(dl.d) + '）');
    toast('⛳ 「' + dl.l + '」をチェックポイントにしました', 'success', 3000);
  }
  // 作業のリンク（x.ln＝[{u, t, by, at}]・http/https だけ・10 件まで）
  const linksOf = x => (x && Array.isArray(x.ln)) ? x.ln.filter(l => l && /^https?:\/\//i.test(l.u || '')) : [];
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } };
  function addLinks(i) {
    if (readOnly()) return; const x = _cur.st.s[i]; if (!x) return;
    const box = $('opmModal').querySelector('.opm-card[data-step="' + (window.CSS && CSS.escape ? CSS.escape(x.id) : x.id) + '"]') || $('opmBody');
    const ui = box.querySelector('.opc-ln-u'), ti = box.querySelector('.opc-ln-t');
    const raw = (ui && ui.value || '').trim(), title = (ti && ti.value || '').trim().slice(0, 60);
    const urls = (raw.match(/https?:\/\/[^\s<>"'、。）)]+/gi) || []).filter(u => !(window.isUnsafeUrl && window.isUnsafeUrl(u)));
    if (!urls.length) { toast(raw ? '⚠️ http:// か https:// で始まる URL を入れてください' : 'URL を貼り付けてください', 'warn', 3000); if (ui) ui.focus(); return; }
    const cur = linksOf(x), have = new Set(cur.map(l => l.u)); let added = 0;
    urls.forEach(u => { if (have.has(u) || cur.length >= 10) return; cur.push({ u: u.slice(0, 1000), t: urls.length === 1 ? title : '', by: me(), at: new Date().toISOString() }); have.add(u); added++; });
    if (!added) { toast(cur.length >= 10 ? '⚠️ リンクは 1 つの作業に 10 件までです' : 'このリンクはもう入っています', 'warn', 3000); return; }
    x.ln = cur; commit('🔗 業務：「' + x.l + '」にリンクを追加（' + urls.slice(0, added).map(hostOf).join('、') + '）');
  }
  function delLink(i, k) {
    if (readOnly()) return; const x = _cur.st.s[i]; if (!x) return;
    const cur = linksOf(x); if (!cur[k]) return; cur.splice(k, 1);
    if (cur.length) x.ln = cur; else delete x.ln; commit();
  }
  function setKind(i, v) {
    if (readOnly()) return; const x = _cur.st.s[i]; if (!x) return;
    v = KINDS.some(k => k[0] === v) ? v : '';
    if (kindOf(x) === v) return;
    if (v) x.k = v; else delete x.k;
    if (v === 'irr' && !x.ia) x.ia = new Date().toISOString();
    commit('🏷 業務：「' + x.l + '」の種類を「' + kindLbl(v) + '」に');
  }
  // 作業カードの複製：名前・種類・担当・相手（サブコン）・イレギュラーの内容・リンクを写す。
  // 完了・期限・状態（作業中／返事待ち）・締め切りとのつなぎ・やりとり・添付ファイルは写さない（新しい作業として始める）。
  function dup(i) {
    if (readOnly()) return; const x = _cur.st.s[i]; if (!x) return;
    const base = String(x.l || '').replace(/（コピー\d*）$/, '');
    const names = new Set(_cur.st.s.map(s => s.l));
    let l = base + '（コピー）', n = 2;
    while (names.has(l)) l = base + '（コピー' + (n++) + '）';
    l = l.slice(0, 60);
    const y = { id: newId(), l, d: false, at: '', by: '', due: '' };
    if (x.k) y.k = x.k;
    if (x.k === 'irr') { y.ia = new Date().toISOString(); if (x.ir) y.ir = x.ir; }
    if (x.who) y.who = x.who;
    if (x.sv) y.sv = x.sv;
    { const p = preIds(_cur.st, x); if (p.length) y.pre = p; }
    if (Array.isArray(x.ln) && x.ln.length) y.ln = x.ln.map(o => ({ u: o.u, t: o.t || '', by: me(), at: new Date().toISOString() }));
    _cur.st.s.splice(i + 1, 0, y);
    _cur.open = y.id;
    commit('📋 業務：「' + x.l + '」を複製（' + l + '）');
    toast('作業を複製しました（' + l + '）');
  }
  function add() {
    if (readOnly()) return;
    const inp = $('opmAddIn'); const v = (inp && inp.value || '').trim();
    if (!v) { if (inp) inp.focus(); return; }
    const ks = $('opmAddKind'), k = ks ? ks.value : '';
    const x = { id: newId(), l: v, d: false, at: '', by: '', due: /^\d{4}-\d{2}-\d{2}$/.test(_cur.addDue || '') ? _cur.addDue : '' };
    _cur.addDue = '';
    { const ad = _cur.addDk; _cur.addDk = null; if (ad && dlOf(_cur.st).find(d => d.id === ad.id)) setDk(x, ad.id, ad.p); }
    if (k) x.k = k;
    if (k === 'irr') x.ia = new Date().toISOString();
    _cur.st.s.push(x);
    if (k === 'irr') _cur.open = x.id;   // 何が起きたかを書けるようにカードを開く
    commit(k === 'irr' ? '⚠ 業務：イレギュラーの作業「' + v + '」を追加' : '').then(() => { const n = $('opmAddIn'); if (n) n.focus(); });
  }
  // 前の作業・後続の作業を、その場で新しく作ってつなぐ（前＝この作業の直前・後続＝直後に入れる）
  function addLinked(i, suc) {
    if (readOnly()) return;
    const x = _cur.st.s[i], n = $('opmModal').querySelector('.opc-pre-new'); if (!x) return;
    const v = (n && n.value || '').trim().slice(0, 60);
    if (!v) { if (n) n.focus(); return; }
    const y = { id: newId(), l: v, d: false, at: '', by: '', due: '' };
    _cur.st.s.splice(suc ? i + 1 : i, 0, y);
    _cur.preNew = null;
    setPre(_cur.st.s.indexOf(x), y.id, true, suc);
    toast('＋ 作業「' + v + '」を足して、' + (suc ? '後続' : '前') + 'の作業につなぎました', 'success', 3000);
  }
  function rename(i) {
    if (readOnly()) return;
    const li = $('opmBody').querySelector('.opm-step[data-i="' + i + '"], .opm-tlc[data-i="' + i + '"]'); const x = _cur.st.s[i]; if (!li || !x) return;
    const span = li.querySelector('.opm-step-l, .opm-tlc-l');
    const inp = document.createElement('input'); inp.type = 'text'; inp.className = 'opm-rename'; inp.maxLength = 60; inp.value = x.l;
    span.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const fin = ok => {
      if (done) return; done = true;
      const v = inp.value.trim();
      if (ok && v && v !== x.l) { x.l = v; commit(); } else render();
    };
    inp.addEventListener('keydown', e => { if (e.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); fin(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fin(false); } });
    inp.addEventListener('blur', () => fin(true));
  }
  // ⛳ チェックポイントの名前を変える（時間の線の帯・チェックポイントの編集の行）。種類の名前に戻したい・空にしたときは元の名前（自由な名前は空にできない）
  function dlRename(id, from) {
    if (readOnly()) return;
    const x = dlOf(_cur.st).find(d => d.id === id); if (!x) return;
    const sel = '[data-dl="' + CSS.escape(id) + '"]', q = '.opm-tld' + sel + ' .opm-tld-l, .opm-dl-row' + sel + ' .opm-dl-l';
    // 押したボタンと同じ所（引き出し＝チェックポイントの編集／時間の線）の名前を入れ替える。スマホは引き出しが画面を覆うので、裏の時間の線に欄を出すと見えない（2026-12）
    const box = from && from.closest && from.closest('#opmDrawer');
    const span = (box && box.querySelector(q)) || $('opmModal').querySelector(q);
    const cur = stripLeg(dlLabel(_cur.st, x)), def = x.k === 'free' ? '' : (DL_TYPES[x.k] || [''])[0];
    const inp = document.createElement('input'); inp.type = 'text'; inp.className = 'opm-rename opm-dl-rename'; inp.maxLength = 40; inp.value = cur; inp.defaultValue = cur;
    inp.setAttribute('aria-label', 'チェックポイントの名前'); inp.setAttribute('data-mg-ignore', '');
    if (span) { const bt = span.closest('button'); (bt || span).replaceWith(inp); } else return;
    inp.focus(); inp.select();
    let done = false;
    const fin = ok => {
      if (done) return; done = true;
      const v = inp.value.trim().slice(0, 40);
      if (!ok || v === cur || (!v && x.k === 'free')) { render(); return; }
      const nl = !v || v === def ? '' : v;
      if (x.k === 'free') x.l = v; else if (nl) x.l = nl; else delete x.l;
      commit('⛳ 業務：チェックポイント「' + cur + '」の名前を「' + stripLeg(dlLabel(_cur.st, x)) + '」に');
    };
    inp.addEventListener('keydown', e => { if (e.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); fin(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fin(false); } });
    inp.addEventListener('blur', () => fin(true));
  }
  // 作業カードの上の名前を押すと、その場で直す（2026-12・一覧・系譜の件名と同じ動き）。Enter／外を押す＝保存・Esc＝やめる
  function cardRename(i, btn) {
    if (readOnly()) return;
    const x = _cur.st.s[i]; if (!x || !btn) return;
    const inp = document.createElement('input'); inp.type = 'text'; inp.className = 'opm-rename opc-name-in'; inp.maxLength = 60; inp.value = x.l;
    inp.defaultValue = x.l; inp.setAttribute('aria-label', '作業の名前'); inp.setAttribute('data-mg-ignore', '');
    btn.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const fin = ok => {
      if (done) return; done = true;
      const v = inp.value.trim();
      if (ok && v && v !== x.l) { x.l = v; commit(); } else render();
    };
    inp.addEventListener('keydown', e => { if (e.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); fin(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fin(false); } });
    inp.addEventListener('blur', () => fin(true));
  }
  // 作業の期限を入れる（締め切りとつないだ作業は、締め切りの日付と、同じ締め切りにつないだほかの作業の期限も同じにする＝同期・2026-11）。変えた締め切りを返す
  function applyDue(x, v) {
    delete x.aid;   // 人が期限を直したら 🤖 の札は外す
    x.due = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; x.dueAt = new Date().toISOString();
    const dl = x.dk && !isAft(x) ? dlOf(_cur.st).find(d => d.id === x.dk) : null;
    if (dl && (dl.d || '') !== x.due) {
      dl.d = x.due; dl.dAt = x.dueAt; delete dl.cx;
      _cur.st.s.forEach(s => { if (s.dk === dl.id && !isAft(s)) { s.due = x.due; s.dueAt = x.dueAt; } });
      return dl;
    }
    return null;
  }
  function setDue(i, v) {
    if (readOnly()) return;
    const x = _cur.st.s[i]; if (!x) return;
    const had = x.due || '';
    const dl = applyDue(x, v);
    commit(dl && x.due ? '📅 業務：' + dlLabel(_cur.st, dl) + ' を ' + md(x.due) + ' に（作業「' + x.l + '」の期限から）'
      : (had && !x.due ? '📅 業務：作業「' + x.l + '」の期限を消しました' + (dl ? '（つないだ ' + dlLabel(_cur.st, dl) + ' も日付なし）' : '') : ''));
  }
  // 以前の記録で、締め切りとつないだ作業の期限がずれているとき、どちらかにそろえる
  function dlSyncFix(i, side) {
    if (readOnly()) return; const x = _cur.st.s[i]; if (!x) return;
    const dl = x.dk ? dlOf(_cur.st).find(d => d.id === x.dk) : null; if (!dl) return;
    if (side === 'step') setDue(i, x.due || ''); else dlSetDate(dlOf(_cur.st).indexOf(dl), dl.d || '');
  }
  async function reset() {
    if (readOnly()) return;
    let nt;
    if (_cur.kind === 'job') { const j = jobById(_cur.jobId); nt = fromTemplate(jobTplData(j)); }
    else { const r = rowById(_cur.id); nt = fromTemplate(r && r.data); }
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'ひな形から作り直しますか？', lines: ['いまのチェックリスト（完了の記録・期限を含む）を消して、「' + (tplName(nt) || '一般') + '」のひな形に戻します。', '貿易条件の向き・輸送モードを変えたときに使います。'], okLabel: '作り直す', danger: true }) : true;
    if (!ok || !_cur) return;
    if (_cur.st && _cur.st.ws) nt.ws = _cur.st.ws;   // 🧰 ワークスペースのリンクは作り直しても残す
    nt.inh = { no: 1 };   // 🧬 自分でひな形に戻したので、似た案件の帯は出さない
    _cur.st = nt; commit('📦 業務のチェックリストをひな形から作り直しました');
  }
  // ================================================================
  // 🧬 作業の並びの引き継ぎ（2026-12・ユーザーの選択「便も新しい案件も引き継ぐ」）
  //   前の便・似た過去の案件のチェックリストから、作業の名前・並び（足した／消したを含む）・担当・相手（サブコン）・
  //   種類・コアポイント・前後のつなぎ・リンク・締め切りの種類（日付は空）を写す。
  //   済みの印・期限・状態・やりとり・添付・イレギュラーの作業・ワークスペースは写さない。
  //   st.inh＝{ k: 写した元のキー, t: 元の名前, at, by }（写した印）／{ no: 1 }（黄色い帯を閉じた）。保存の形は今のまま（SQL 不要）
  // ================================================================
  function inheritSt(src) {
    const team = members(), idMap = new Map(), dlMap = new Map();
    const st = { v: 1, tpl: String((src && src.tpl) || 'gen'), s: [] };
    if (Array.isArray(src && src.dl)) {
      st.dl = [];
      src.dl.forEach(x => {
        if (!x || x.virt || !x.k) return;
        const y = { id: 'd' + newId().slice(1), k: x.k, l: String(x.l || ''), d: '', note: '', g: x.g || 0 };
        dlMap.set(x.id, y.id); st.dl.push(y);
      });
    }
    ((src && src.s) || []).forEach(x => {
      if (!x || x.k === 'irr' || !String(x.l || '').trim()) return;   // イレギュラーはその案件だけの出来事なので写さない
      const y = { id: newId(), l: String(x.l), d: false, at: '', by: '', due: '' };
      if (x.k) y.k = x.k;
      if (x.who && (!team.length || team.indexOf(x.who) >= 0)) y.who = x.who;   // もうチームにいない人は空に
      if (x.sv) y.sv = x.sv;
      if (x.core) y.core = 1;
      if (x.dk && dlMap.has(x.dk)) { y.dk = dlMap.get(x.dk); if (isAft(x)) y.dkp = 'after'; }
      const ln = linksOf(x);
      if (ln.length) y.ln = ln.map(o => ({ u: o.u, t: o.t || '', by: me(), at: new Date().toISOString() }));
      idMap.set(x.id, y.id); st.s.push(y);
    });
    ((src && src.s) || []).forEach(x => {
      const yid = idMap.get(x && x.id); if (!yid) return;
      const p = preIds(src, x).map(id => idMap.get(id)).filter(Boolean);
      if (p.length) st.s.find(s => s.id === yid).pre = p;
    });
    return ensureDl(st);
  }
  window.opsInheritSt = inheritSt;   // 自動テスト用
  // ひな形の作業の名前（往復は【往路】【復路】つき）
  function tplLabels(tpl) {
    const keys = String(tpl || 'gen').split('+').filter(k => TPL[k]), two = keys.length > 1;
    const out = [];
    keys.forEach((k, i) => TPL[k].s.forEach(l => out.push((two ? (i ? '【復路】' : '【往路】') : '') + l)));
    return out;
  }
  // ひな形からの違い：足した作業・消した作業（イレギュラーは数えない）・並び替え・担当などの有無
  function tplDiff(st) {
    const base = tplLabels(st && st.tpl), ls = ((st && st.s) || []).filter(x => x && x.k !== 'irr').map(x => x.l);
    const bs = new Set(base), cs = new Set(ls);
    const added = ls.filter(l => !bs.has(l)), removed = base.filter(l => !cs.has(l));
    const same = ls.filter(l => bs.has(l)), bOrd = base.filter(l => cs.has(l));
    const moved = same.some((l, i) => l !== bOrd[i]);
    const extra = ((st && st.s) || []).some(x => x && x.k !== 'irr' && (x.who || x.sv || linksOf(x).length));
    return { added, removed, moved, extra, irr: ((st && st.s) || []).filter(x => x && x.k === 'irr').length, any: !!(added.length || removed.length || moved || extra) };
  }
  // いまの案件・進行のお客様と港（似ている順に並べるため）
  function inhCurX() {
    if (!_cur) return null;
    if (_cur.kind === 'job') { const j = jobById(_cur.jobId); return j ? { src: j.kind, job: j } : null; }
    const r = rowById(_cur.id); return r ? { src: 'quote', r } : null;
  }
  // 候補：同じひな形（輸出入・輸送モード。往復は往路・復路とも）の、見積の案件・スポット・レギュラーの便
  function inhCands() {
    if (!_cur) return [];
    const tpl = String(_cur.st.tpl || ''), curKey = curTarget();
    const cx = inhCurX(), cust = canonName('customer', curCustomer()), pl = cx ? placesOf(cx) : { pol: '', pod: '' };
    const out = [];
    const push = (key, title, customer, x, st, date, extra) => {
      if (!st || !Array.isArray(st.s) || String(st.tpl || '') !== tpl || key === curKey) return;
      const p = placesOf(x), dif = tplDiff(st), sm = summary(st);
      const same = { c: !!cust && canonName('customer', customer) === cust, r: !!pl.pol && !!pl.pod && p.pol === pl.pol && p.pod === pl.pod, d: !!pl.pod && p.pod === pl.pod };
      const score = (same.c ? 8 : 0) + (same.r ? 4 : same.d ? 2 : 0) + (dif.any ? 1 : 0);
      out.push(Object.assign({ key, title, customer, st, date: String(date || ''), pol: p.pol, pod: p.pod, dif, sm, same, score }, extra || {}));
    };
    const linked = new Set(JOBS.list.map(j => j.preset_id).filter(Boolean));
    rowsAll().forEach(r => {
      if (!r || linked.has(r.id) || isWonPast(r)) return;
      const sv = savedOf(r); if (!sv) return;
      const t = caseTitle(r), ref = refOf(r);
      push('q:' + r.id, t, r.customer || '', { src: 'quote', r }, sv, r.updated_at, { ref: ref && t.indexOf(ref) < 0 ? ref : '' });
    });
    JOBS.list.forEach(j => {
      if (!j || j.status === 'archived') return;
      if (j.kind === 'regular') {
        const ships = (j.data.ships || []).filter(sh => sh && sh.st && 'j:' + j.id + ':' + sh.id !== curKey);
        const sh = ships.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.at || '').localeCompare(String(a.at || '')))[0];
        if (sh) push('j:' + j.id + ':' + sh.id, (j.title || '') + '（' + (sh.label || '便') + '）', j.customer || '', { src: j.kind, job: j }, sh.st, sh.date || j.updated_at, { reg: true });
      } else push('j:' + j.id, j.title || '', j.customer || '', { src: j.kind, job: j }, j.data.st, j.updated_at, {});
    });
    out.sort((a, b) => b.score - a.score || (b.sm.done ? 1 : 0) - (a.sm.done ? 1 : 0) || b.date.localeCompare(a.date));
    return out;
  }
  // 黄色い帯を出すか：まだ何も済ませておらず、期限も入れておらず、作業の並びがひな形のまま（写した・閉じた印も無い）
  function inhUntouched(st) {
    if (!st || st.inh || !Array.isArray(st.s)) return false;
    if (st.s.some(x => x.d || x.due || x.who || x.sv)) return false;
    const base = tplLabels(st.tpl), ls = st.s.map(x => x.l);
    return ls.length === base.length && ls.every((l, i) => l === base[i]);
  }
  function inhBest() {
    if (!_cur) return null;
    if (_cur.inhKey !== curTarget()) { _cur.inhKey = curTarget(); _cur.inhBestC = inhCands().find(c => c.dif.any) || null; }
    return _cur.inhBestC;
  }
  function inhBannerHtml(ro) {
    if (ro || !_cur || _cur.inhHide) return '';
    if (_cur.kind === 'job') {   // 🔁 レギュラーの便は［＋ 便］で前の便から写すので、ほかの便が無いときだけ
      const j = jobById(_cur.jobId); if (!j) return '';
      if (j.kind === 'regular' && (j.data.ships || []).length > 1) return '';
    }
    if (!inhUntouched(_cur.st)) return '';
    const c = inhBest(); if (!c) return '';
    const n = c.st.s.filter(x => x.k !== 'irr').length, d = c.dif;
    const why = [c.same.c ? '同じお客様' : '', c.same.r ? '同じ航路' : c.same.d ? '同じ揚げ地' : ''].filter(Boolean).join('・');
    const dt = md(String(c.date).slice(0, 10));
    return '<div class="opm-inh" role="region" aria-label="似た過去の案件">' +
      '<p class="opm-inh-t">🧬 <b>似た過去の案件があります</b></p>' +
      '<p class="opm-inh-cs">' + (c.ref ? '<span class="opm-inh-ref">' + esc(c.ref) + '</span> ' : '') + esc(c.title) +
        '<small>（' + [c.sm.all ? (dt ? dt + ' ' : '') + '完了' : '進行中', why, '作業 ' + n, 'ひな形から ' + ['＋' + d.added.length, '−' + d.removed.length].join(' ')].filter(Boolean).join(' ・ ') + '）</small></p>' +
      '<div class="opm-inh-acts"><button type="button" class="opm-btn opm-btn-pri" data-opm="inhuse">この並びで始める</button>' +
      '<button type="button" class="opm-btn" data-opm="inhpick">ほかの案件から選ぶ…</button>' +
      '<button type="button" class="opm-link" data-opm="inhno">このまま（いつものひな形）</button></div></div>';
  }
  async function inhApply(c) {
    if (!_cur || readOnly() || !c) return false;
    const st = _cur.st, used = st.s.some(x => x.d || x.due);
    if (!inhUntouched(st) && typeof window.uiConfirm === 'function') {
      const ok = await window.uiConfirm({ title: '作業の並びを入れ替えますか？', lines: ['いまのチェックリストを、「' + c.title + '」の作業の並びに入れ替えます。', used ? '済みの印・期限は消えます。' : '', '担当・前後のつなぎ・チェックポイントの種類も写します（済みの印・期限・やりとりは写しません）。'].filter(Boolean), okLabel: '入れ替える', danger: used });
      if (!ok || !_cur) return false;
    }
    const nt = inheritSt(c.st);
    if (_cur.st && _cur.st.ws) nt.ws = _cur.st.ws;   // 🧰 ワークスペースは今の案件のまま
    nt.inh = { k: c.key, t: String(c.title || '').slice(0, 80), at: new Date().toISOString(), by: me() };
    _cur.st = nt; _cur.open = null;
    commit('🧬 業務：作業の並びを「' + c.title + '」から写しました');
    toast('🧬 「' + c.title + '」の並びで始めました（作業 ' + nt.s.length + '）');
    return true;
  }
  function inhNo() {
    if (!_cur || readOnly()) return;
    _cur.inhHide = true; _cur.st.inh = { no: 1 };
    commit('');
  }
  // ---- 選ぶ画面（左：候補／右：写したときの並び） ----
  const INH = { list: [], sel: '', q: '', fc: false, fr: false };
  function inhPickOpen() {
    if (!_cur) return;
    let ov = $('opmInhPick');
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'opmInhPick'; ov.className = 'opm-overlay opm-inh-ov'; ov.hidden = true;
      ov.innerHTML = '<div class="opm-box opm-inh-box" role="dialog" aria-modal="true" aria-labelledby="opmInhT">' +
        '<div class="opm-head"><div class="opm-head-t"><b id="opmInhT">🧬 過去の案件の並びで始める</b><small id="opmInhSub"></small></div><button type="button" class="opm-x" data-inh="close" aria-label="閉じる">✕</button></div>' +
        '<div class="opm-inh-grid"><div class="opm-inh-l">' +
          '<input type="search" id="opmInhQ" class="opm-inh-q" placeholder="お客様・REF#・港で探す" aria-label="案件を探す">' +
          '<div class="opm-inh-fl"><button type="button" class="opm-inh-chip" data-inh="fc" aria-pressed="false">同じお客様</button><button type="button" class="opm-inh-chip" data-inh="fr" aria-pressed="false">同じ航路</button></div>' +
          '<div class="opm-inh-list" id="opmInhList" role="listbox" aria-label="過去の案件"></div></div>' +
          '<div class="opm-inh-r" id="opmInhPv" aria-live="polite"></div></div>' +
        '<div class="opm-foot"><button type="button" class="opm-btn" data-inh="close">キャンセル</button><button type="button" class="opm-btn opm-btn-pri" data-inh="ok" id="opmInhOk">この並びで始める</button></div></div>';
      document.body.appendChild(ov);
      ov.addEventListener('click', e => {
        if (e.target === ov) return inhPickClose();
        const b = e.target.closest('[data-inh]'); if (!b) return;
        const a = b.dataset.inh;
        if (a === 'close') inhPickClose();
        else if (a === 'sel') { INH.sel = b.dataset.k; inhPickRender(); }
        else if (a === 'fc' || a === 'fr') { INH[a] = !INH[a]; inhPickRender(); }
        else if (a === 'ok') { const c = INH.list.find(x => x.key === INH.sel); if (c) { inhPickClose(); inhApply(c); } }
      });
      ov.addEventListener('input', e => { if (e.target.id === 'opmInhQ') { INH.q = e.target.value; inhPickRender(); } });
      ov.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); inhPickClose(); } }, true);
    }
    INH.list = inhCands(); INH.q = ''; INH.fc = false; INH.fr = false;
    const best = INH.list[0]; INH.sel = best ? best.key : '';
    $('opmInhQ').value = '';
    $('opmInhSub').textContent = (tplName(_cur.st) || '一般') + 'の案件から（' + INH.list.length + ' 件）';
    inhPickRender();
    ov.hidden = false;
    $('opmInhQ').focus();
  }
  function inhPickClose() { const ov = $('opmInhPick'); if (ov) ov.hidden = true; }
  function inhPickRender() {
    const q = String(INH.q || '').trim().toLowerCase();
    const vis = INH.list.filter(c => (!INH.fc || c.same.c) && (!INH.fr || c.same.r) &&
      (!q || [c.title, c.customer, c.ref, c.pol, c.pod].join(' ').toLowerCase().indexOf(q) >= 0));
    document.querySelectorAll('#opmInhPick .opm-inh-chip').forEach(b => { const on = !!INH[b.dataset.inh]; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
    if (!vis.some(c => c.key === INH.sel)) INH.sel = vis[0] ? vis[0].key : '';
    $('opmInhList').innerHTML = vis.length ? vis.slice(0, 60).map(c => {
      const tags = [c.same.c ? '同じお客様' : '', c.same.r ? '同じ航路' : c.same.d ? '同じ揚げ地' : '', c.dif.any ? '' : 'いつものひな形のまま'].filter(Boolean);
      const dt = md(String(c.date).slice(0, 10));
      return '<button type="button" class="opm-inh-c' + (c.key === INH.sel ? ' is-sel' : '') + '" role="option" aria-selected="' + (c.key === INH.sel) + '" data-inh="sel" data-k="' + esc(c.key) + '">' +
        '<b>' + (c.reg ? '🔁 ' : '') + (c.ref ? esc(c.ref) + ' ' : '') + esc(c.title) + '</b>' +
        '<small>' + esc([c.customer, c.pol || c.pod ? (c.pol || '?') + '→' + (c.pod || '?') : '', (c.sm.all ? (dt ? dt + ' ' : '') + '完了' : '進行中'), '作業 ' + c.st.s.filter(x => x.k !== 'irr').length].filter(Boolean).join(' ・ ')) + '</small>' +
        (tags.length ? '<span class="opm-inh-tags">' + tags.map(t => '<i>' + esc(t) + '</i>').join('') + '</span>' : '') + '</button>';
    }).join('') : '<p class="opm-empty">同じ輸出入・輸送モードの過去の案件がありません。</p>';
    const c = vis.find(x => x.key === INH.sel);
    $('opmInhOk').disabled = !c;
    if (!c) { $('opmInhPv').innerHTML = ''; return; }
    const base = new Set(tplLabels(c.st.tpl)), steps = c.st.s.filter(x => x.k !== 'irr');
    const team = members();
    let h = '<h4 class="opm-inh-pvh">写したときの並び（作業 ' + steps.length + '）</h4><ol class="opm-inh-steps">';
    steps.forEach(x => {
      const pre = preSteps(c.st, x).map(p => stripLeg(p.l));
      h += '<li><span>' + esc(x.l) + (base.has(x.l) ? '' : '<i class="opm-inh-add">＋ 足した</i>') + (pre.length ? '<small class="opm-inh-pre">⛓ 前：' + esc(pre.join('、')) + '</small>' : '') + '</span>' +
        (x.who && (!team.length || team.indexOf(x.who) >= 0) ? '<em>👤 ' + esc(nameOf(x.who)) + '</em>' : x.sv ? '<em>🚚 ' + esc(x.sv) + '</em>' : '') + '</li>';
    });
    c.dif.removed.forEach(l => { h += '<li class="is-del"><span>' + esc(l) + '<i class="opm-inh-del">− 消した（写さない）</i></span></li>'; });
    h += '</ol>';
    if (c.dif.irr) h += '<p class="opm-inh-note">イレギュラーの作業 ' + c.dif.irr + ' 件は、その案件だけの出来事なので写しません。</p>';
    h += '<p class="opm-inh-note">済みの印・期限・やりとり・添付は写しません。チェックポイントは種類だけ写します（日付は空）。</p>';
    $('opmInhPv').innerHTML = h;
  }
  // ================================================================
  // 🗂 作業カード（手順メモ・担当・状態・やりとり）と 📅 日程・締め切りの欄
  // ================================================================
  const linkify = t => esc(t).replace(/https?:\/\/[^\s<>"']+/g, u => '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + u + '</a>').replace(/\n/g, '<br>');
  const isMissingRel = e => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /(does not exist|Could not find the table)/i.test(e.message || ''));
  const guideKey = l => stripLeg(l).normalize('NFKC').replace(/\s+/g, '').toLowerCase().slice(0, 120);
  const GUIDE = { map: new Map(), loaded: false, loading: false, missing: false };
  // 手順メモの「範囲」：共通（作業の名前だけで判定）／お客様ごと（この進行のお客様）／サブコンごと（作業カードの「相手（サブコン）」）
  // key＝共通は作業の名前、範囲つきは「作業の名前（70 字まで）|c:お客様」「…|s:サブコン」（名前は代表名にそろえ、空白・大小・全角半角を無視）
  // 2026-12：「この案件だけ」（k）を足した（ユーザー「レギュラー化を念頭に案件毎に」）。並びは細かい順＝この案件 → お客様 → サブコン → 共通
  const GSCOPES = [['k', 'この案件'], ['c', 'お客様'], ['s', 'サブコン'], ['all', '共通']];
  const normName = v => String(v || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  const canonName = (f, v) => { v = String(v || '').trim(); if (!v) return ''; try { return (typeof window.nameCanon === 'function' && window.nameCanon(f, v)) || v; } catch (e) { return v; } };
  function curCustomer() {
    if (!_cur) return '';
    if (_cur.kind === 'job') { const j = jobById(_cur.jobId); return j ? (j.customer || '') : ''; }
    const r = rowById(_cur.id); return r ? (r.customer || '') : '';
  }
  function guideScopeName(x, scope) { return scope === 'c' ? canonName('customer', curCustomer()) : scope === 's' ? canonName('sv', x.sv) : scope === 'k' ? (caseScopeIds()[0] ? 'この案件' : '') : ''; }
  // 「この案件だけ」の id：見積の案件＝q:<見積 id>。見積なしの進行＝j:<進行 id>、ただし見積から作った進行（レギュラー・分納）は q:<見積 id>
  // ＝見積からレギュラーにしても・分納にしても同じやり方が出る（スポット→レギュラーに育てても進行 id は同じ）。
  // 2 つ目＝あとから見積に紐づけた進行の、紐づける前の j:<進行 id>（そちらにだけ書いてあれば、そちらを使う）
  function caseScopeIds() {
    if (!_cur) return [];
    if (_cur.kind === 'job') { const j = jobById(_cur.jobId); if (!j) return _cur.jobId ? ['j:' + _cur.jobId] : []; return j.preset_id ? ['q:' + j.preset_id, 'j:' + j.id] : ['j:' + j.id]; }
    return _cur.id ? ['q:' + _cur.id] : [];
  }
  const isRegularCur = () => !!(_cur && _cur.kind === 'job' && (jobById(_cur.jobId) || {}).kind === 'regular');
  // kind＝''（手順）／'p'（使うページ）／'n'（注意点）。手順以外は key の末尾に「#p」「#n」（ops_guides の 1 行＝1 区画・SQL 不要）
  function guideKeyFor(x, scope, kind) {
    const b = guideKey(x.l); if (!b) return '';
    const sfx = kind ? '#' + kind : '';
    if (scope === 'all') return (sfx ? b.slice(0, 110) : b) + sfx;
    if (scope === 'k') {
      const ids = caseScopeIds(); if (!ids.length) return '';
      const keys = ids.map(id => b.slice(0, 70) + '|k:' + String(id).slice(0, 44) + sfx);
      if (keys.length > 1 && !GUIDE.map.get(keys[0]) && GUIDE.map.get(keys[1])) return keys[1];
      return keys[0];
    }
    const n = normName(guideScopeName(x, scope)); if (!n) return '';
    return b.slice(0, 70) + '|' + scope + ':' + n.slice(0, 40) + sfx;
  }
  const hasGuide = x => ['', 'p', 'n'].some(kd => GSCOPES.some(sc => { const k = guideKeyFor(x, sc[0], kd), g = k && GUIDE.map.get(k); return !!(g && g.body); }));
  // 作業カードの「相手（サブコン）」の候補：この案件の明細のサブコン＋サブコンのマスター
  function svCandidates() {
    const out = [], seen = new Set(), add = v => { v = String(v || '').trim(); if (v && !seen.has(normName(v))) { seen.add(normName(v)); out.push(v); } };
    const r = _cur && _cur.kind !== 'job' ? rowById(_cur.id) : null;
    if (r && typeof window.quoteExtractSubcons === 'function') { try { window.quoteExtractSubcons(r.data).forEach(o => add(canonName('sv', o.name))); } catch (e) {} }
    try { (typeof window.statsGetMasters === 'function' ? window.statsGetMasters() : []).filter(m => m.field === 'sv').forEach(m => add(m.value)); } catch (e) {}
    return out;
  }
  async function loadGuides(force) {
    const c = client(); if (!c || GUIDE.loading || (GUIDE.loaded && !force)) return;
    GUIDE.loading = true;
    try {
      const { data, error } = await c.from('ops_guides').select('key,label,body,updated_by,updated_at').limit(2000);
      if (error) { if (isMissingRel(error)) GUIDE.missing = true; }
      else { GUIDE.map = new Map((data || []).map(g => [g.key, g])); GUIDE.missing = false; }
      GUIDE.loaded = true;
    } catch (e) { /* 何もしない */ }
    GUIDE.loading = false;
    if (_cur) render();
    if ($('opsManual') && !$('opsManual').hidden) manualRender();
  }
  const NOTES = { target: '', list: [], loading: false, missing: false, err: '' };
  const curTarget = () => !_cur ? '' : _cur.kind === 'job' ? 'j:' + _cur.jobId + (_cur.shipId ? ':' + _cur.shipId : '') : 'q:' + _cur.id;
  async function loadNotes() {
    const c = client(), t = curTarget(); if (!c || !t) return;
    NOTES.loading = true; NOTES.target = t; NOTES.err = '';
    try {
      const { data, error } = await c.from('ops_notes').select('id,step_id,body,created_by,created_at').eq('target', t).order('created_at', { ascending: true }).limit(1000);
      if (curTarget() !== t) return;
      if (error) { if (isMissingRel(error)) NOTES.missing = true; else NOTES.err = error.message || error.code || ''; NOTES.list = []; }
      else { NOTES.list = data || []; NOTES.missing = false; }
    } catch (e) { NOTES.err = String(e && e.message || e); }
    NOTES.loading = false;
    if (_cur) render();
  }
  const notesOf = x => NOTES.target === curTarget() ? NOTES.list.filter(n => n.step_id === x.id) : [];
  // ---- 📎 添付ファイル（表 ops_files＋非公開バケット ops-files＝docs/sql/ops-files.sql）。先に保存領域へ置き、そのあと行を作る ----
  const OPF_BUCKET = 'ops-files', OPF_MAX = 10 * 1024 * 1024;
  const FILES = { target: '', list: [], loading: false, missing: false, err: '', busy: 0 };
  async function loadFiles() {
    const c = client(), t = curTarget(); if (!c || !t) return;
    FILES.loading = true; FILES.target = t; FILES.err = '';
    try {
      const { data, error } = await c.from('ops_files').select('id,step_id,storage_path,file_name,file_size,mime_type,uploaded_by,created_at').eq('target', t).order('created_at', { ascending: true }).limit(500);
      if (curTarget() !== t) return;
      if (error) { if (isMissingRel(error)) FILES.missing = true; else FILES.err = error.message || error.code || ''; FILES.list = []; }
      else { FILES.list = data || []; FILES.missing = false; }
    } catch (e) { FILES.err = String(e && e.message || e); }
    FILES.loading = false;
    if (_cur) render();
  }
  const filesOf = x => FILES.target === curTarget() ? FILES.list.filter(f => f.step_id === x.id) : [];
  // 📎 書類の見本（Design 60）：同じ ops_files に target＝「g:<作業名の key（範囲つき）>#f」で置く＝同じ名前の作業すべてに出る（SQL 不要）
  const SAMPLES = { list: [], loaded: false, loading: false };
  const sampleTarget = (x, scope) => { const k = guideKeyFor(x, scope, 'f'); return k ? 'g:' + k : ''; };
  async function loadSamples(force) {
    const c = client(); if (!c || SAMPLES.loading || (SAMPLES.loaded && !force) || FILES.missing) return;
    SAMPLES.loading = true;
    try {
      const { data, error } = await c.from('ops_files').select('id,target,step_id,storage_path,file_name,file_size,mime_type,uploaded_by,created_at').like('target', 'g:%').order('created_at', { ascending: true }).limit(2000);
      if (!error) SAMPLES.list = data || [];
      SAMPLES.loaded = true;
    } catch (e) { /* 何もしない */ }
    SAMPLES.loading = false;
    if (_cur) render();
    if ($('opsManual') && !$('opsManual').hidden) manualRender();
  }
  const samplesAt = t => t ? SAMPLES.list.filter(f => f.target === t) : [];
  const fileById = id => FILES.list.find(x => x.id === id) || SAMPLES.list.find(x => x.id === id);
  // 書類の見本を置く：ファイルを選んで置く（files）か、この案件の添付を写す（fromId＝元の行・保存領域でダウンロードして置き直す）
  async function sampleCommit(i, files) {
    const sa = _cur && _cur.sampleAdd, x = _cur && _cur.st.s[i]; if (!sa || !x) return;
    const scope = sa.scope || 'all', from = sa.from || '';
    const ok = await addSamples(i, scope, files, from);
    if (!ok) return;
    _cur.sampleAdd = null;
    if (from) { const t = sampleTarget(x, scope), pm = (x.pm || []).filter(p => p.s !== 'file:' + from); pm.push({ s: 'file:' + from, t: 'file', key: t, at: new Date().toISOString() }); x.pm = pm.slice(-40); commit(); }
    else render();
  }
  async function addSamples(i, scope, files, fromId) {
    const x = _cur && _cur.st.s[i], c = client(); if (!x || !c) return false;
    const t = sampleTarget(x, scope); if (!t) return false;
    let list = Array.from(files || []);
    if (fromId) {
      const f = FILES.list.find(q => q.id === fromId); if (!f) return false;
      const dl = await c.storage.from(OPF_BUCKET).download(f.storage_path);
      if (dl.error || !dl.data) { toast('⚠️ ファイルを写せませんでした：' + ((dl.error && dl.error.message) || ''), 'warn', 5000); return false; }
      list = [new File([dl.data], f.file_name, { type: f.mime_type || dl.data.type || '' })];
    }
    let okN = 0;
    for (const file of list) {
      if (file.size > OPF_MAX) { toast('⚠️ ' + file.name + ' は 10MB を超えるため置けません', 'warn', 5000); continue; }
      const path = fileKey(file);
      try {
        const up = await c.storage.from(OPF_BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false });
        if (up.error) throw new Error(up.error.message || up.error);
        const ins = await c.from('ops_files').insert({ target: t, step_id: 'sample', storage_path: path, file_name: file.name, mime_type: file.type || null }).select().single();
        if (ins.error) { try { await c.storage.from(OPF_BUCKET).remove([path]); } catch (e) {} throw new Error(ins.error.message || ins.error.code); }
        SAMPLES.list.push(ins.data); okN++;
      } catch (e) { toast('⚠️ ' + file.name + ' を書類の見本にできませんでした：' + String(e && e.message || e), 'warn', 6500); }
    }
    if (okN) toast('📎 書類の見本を ' + okN + ' 個置きました（同じ名前の作業すべてに出ます）', 'success', 3000);
    return okN > 0;
  }
  const fmtSize = n => n >= 1048576 ? (Math.round(n / 104857.6) / 10) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : (n || 0) + ' B';
  const canDelFile = f => !!f && (f.uploaded_by === me() || window._myRole === 'admin');
  function fileKey(file) {
    const nm = file.name || 'file', dot = nm.lastIndexOf('.');
    const ext = dot >= 0 ? nm.slice(dot).replace(/[^A-Za-z0-9.]/g, '').slice(0, 10) : '';
    const base = (dot >= 0 ? nm.slice(0, dot) : nm).replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_{2,}/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'file';
    const t = new Date(), ym = t.getFullYear() + String(t.getMonth() + 1).padStart(2, '0');
    return ym + '/' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '_' + base + ext;
  }
  async function uploadFiles(i, list) {
    const x = _cur && _cur.st.s[i], c = client(); if (!x || !c) return;
    list = Array.from(list || []).filter(Boolean); if (!list.length) return;
    const t = curTarget(); let okN = 0;
    for (const file of list) {
      if (file.size > OPF_MAX) { toast('⚠️ ' + file.name + ' は 10MB を超えるため付けられません', 'warn', 5000); continue; }
      if (/[\\/]/.test(file.name) || file.name.length > 200) { toast('⚠️ ' + file.name + '：ファイル名に / \\ は使えません', 'warn', 5000); continue; }
      FILES.busy++; render();
      const path = fileKey(file);
      try {
        const up = await c.storage.from(OPF_BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false });
        if (up.error) throw new Error(up.error.message || up.error);
        const ins = await c.from('ops_files').insert({ target: t, step_id: x.id, storage_path: path, file_name: file.name, mime_type: file.type || null }).select().single();
        if (ins.error) { try { await c.storage.from(OPF_BUCKET).remove([path]); } catch (e) {} throw new Error(ins.error.message || ins.error.code); }
        if (FILES.target === t) FILES.list.push(ins.data);
        okN++;
      } catch (e) {
        const m = String(e && e.message || e);
        if (/ops_files|ops-files|does not exist|Bucket not found|Could not find/i.test(m)) FILES.missing = true;
        toast('⚠️ ' + file.name + ' を付けられませんでした：' + m, 'warn', 6500);
      } finally { FILES.busy--; render(); }
    }
    if (okN) toast('📎 ' + okN + ' 個のファイルを付けました（チームで共有）', 'success', 2800);
  }
  async function openFile(id, download) {
    const f = fileById(id), c = client(); if (!f || !c) return;
    const res = await c.storage.from(OPF_BUCKET).createSignedUrl(f.storage_path, 300, download ? { download: f.file_name } : undefined);
    if (res.error || !res.data) { toast('⚠️ ファイルを開けませんでした：' + ((res.error && res.error.message) || ''), 'warn', 4500); return; }
    if (download) { const a = document.createElement('a'); a.href = res.data.signedUrl; a.download = f.file_name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
    else window.open(res.data.signedUrl, '_blank', 'noopener');
  }
  async function delFile(id) {
    const f = fileById(id), c = client(); if (!f || !c) return;
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'このファイルを消しますか？', lines: ['・' + f.file_name], irreversible: '消したファイルは元に戻せません。', okLabel: '消す', danger: true }) : true;
    if (!ok) return;
    try { await c.storage.from(OPF_BUCKET).remove([f.storage_path]); } catch (e) { /* 失敗しても行は消す。残りは掃除が消す */ }
    const del = await c.from('ops_files').delete().eq('id', id).select('id');
    if (del.error || !(del.data && del.data.length)) { toast('⚠️ 消せませんでした' + (del.error ? '：' + del.error.message : '（置いた本人と管理者だけが消せます）'), 'warn', 5000); return; }
    FILES.list = FILES.list.filter(x => x.id !== id); SAMPLES.list = SAMPLES.list.filter(x => x.id !== id); render();
  }
  // ================================================================
  // 🧰 ワークスペース（2026-12）：案件ごとに、作業で使うファイル（エクセルなど）とリンク（ブッキング・動静の画面など）を置く場所
  //  - ファイル：作業カードの添付と同じ表 ops_files・バケット ops-files に step_id＝'ws' で置く（SQL 不要・自動では消さない）。
  //    同じ名前のファイルを置くと「新しい版」として扱い、1 つ前の版だけ残す（それより古い版は、消せる人が置いたときに消す）。
  //  - リンク：案件＝qf-ops の st.ws.ln／見積なしの進行＝data.ws.ln（レギュラーは取引全体で 1 つ）＝[{u, t, k, by, at}]（SQL 不要）。
  //  - 自動：船会社の追跡・本船の動静（trkHtml）とルートの会社のブックマーク（bmSecHtml）・作業カードに付けたリンク／添付を集めて見せる。
  //  - 置き場所は右の引き出し（作業カード・予定の編集と同じ。1 つだけ開く）。
  // ================================================================
  const WS_KINDS = [['bk', 'ブッキング'], ['trk', '追跡・動静'], ['xl', 'エクセル・共有ファイル'], ['doc', '書類'], ['etc', 'その他']];
  const WS_LINK_MAX = 30;
  const wsKindLbl = k => (WS_KINDS.find(a => a[0] === k) || WS_KINDS[4])[1];
  // URL から種類の目安（入れたあとで選び直せる）
  function wsGuessKind(u) {
    u = String(u || '').toLowerCase();
    if (/sharepoint\.com|onedrive|1drv\.ms|docs\.google\.com\/spreadsheets|\.xlsx?(\?|#|$)|\.csv(\?|#|$)|dropbox\.com|box\.com/.test(u)) return 'xl';
    if (/track|tracing|cargo-?tracking|vessel|schedule|marinetraffic|vesselfinder/.test(u)) return 'trk';
    if (/book/.test(u)) return 'bk';
    return 'etc';
  }
  // ファイルを置く先：案件＝q:<id>／見積なしの進行＝j:<進行 id>（レギュラーの便から開いても、取引全体で 1 つ）
  const wsTarget = () => !_cur ? '' : _cur.kind === 'job' ? 'j:' + _cur.jobId : 'q:' + _cur.id;
  const WSF = { target: '', list: [], loading: false, missing: false, err: '', busy: 0 };
  async function wsLoadFiles() {
    const c = client(), t = wsTarget(); if (!c || !t) return;
    WSF.loading = true; WSF.target = t; WSF.err = '';
    try {
      const { data, error } = await c.from('ops_files').select('id,step_id,storage_path,file_name,file_size,mime_type,uploaded_by,created_at').eq('target', t).eq('step_id', 'ws').order('created_at', { ascending: true }).limit(500);
      if (wsTarget() !== t) return;
      if (error) { if (isMissingRel(error)) WSF.missing = true; else WSF.err = error.message || error.code || ''; WSF.list = []; }
      else { WSF.list = data || []; WSF.missing = false; }
    } catch (e) { WSF.err = String(e && e.message || e); }
    WSF.loading = false;
    WSC.map.set(t, WSF.list.length ? wsGroups().length : 0);
    if (_cur) render();
  }
  // 同じ名前（大文字小文字・全角半角は区別しない）のファイルを 1 つにまとめる：[{ name, cur（いちばん新しい版）, old:[前の版…新しい順] }]
  const wsNameKey = n => String(n || '').normalize('NFKC').toLowerCase().trim();
  function wsGroups() {
    const m = new Map();
    (WSF.target === wsTarget() ? WSF.list : []).forEach(f => { const k = wsNameKey(f.file_name); if (!m.has(k)) m.set(k, []); m.get(k).push(f); });
    return Array.from(m.values()).map(a => {
      a.sort((x, y) => String(y.created_at || '').localeCompare(String(x.created_at || '')));
      return { name: a[0].file_name, cur: a[0], old: a.slice(1) };
    }).sort((x, y) => String(y.cur.created_at || '').localeCompare(String(x.cur.created_at || '')));
  }
  // ワークスペースのリンク（案件＝st.ws／進行＝data.ws）
  function wsData() {
    if (!_cur) return {};
    if (_cur.kind === 'job') { const j = jobById(_cur.jobId); return (j && j.data && j.data.ws) || {}; }
    return (_cur.st && _cur.st.ws) || {};
  }
  const wsLinks = () => (Array.isArray(wsData().ln) ? wsData().ln : []).filter(l => l && /^https?:\/\//i.test(l.u || ''));
  const wsReadOnly = () => readOnly();
  // patch＝{ ln?: [...], lnx?: [...] }（空の配列はキーごと消す）
  async function wsSavePatch(patch, comment) {
    if (!_cur) return false;
    const apply = ws => { ws = Object.assign({}, ws || {}, patch); Object.keys(patch).forEach(k => { if (Array.isArray(ws[k]) && !ws[k].length) delete ws[k]; }); return ws; };
    if (_cur.kind === 'job') {
      const j = jobById(_cur.jobId); if (!j) return false;
      const d = jobData(j); d.ws = apply(d.ws);
      if (!Object.keys(d.ws).length) delete d.ws;
      const ok = await saveJob(j.id, { data: d });
      render(); return ok;
    }
    _cur.st.ws = apply(_cur.st.ws);
    if (!Object.keys(_cur.st.ws).length) delete _cur.st.ws;
    return commit(comment || '');
  }
  const wsSaveLinks = (ln, comment) => wsSavePatch({ ln }, comment);
  function wsAddLinks() {
    if (wsReadOnly()) return;
    const d = $('opmDrawer'); if (!d) return;
    const ui = d.querySelector('.opw-ln-u'), ti = d.querySelector('.opw-ln-t'), ki = d.querySelector('.opw-ln-k');
    const raw = (ui && ui.value || '').trim(), title = (ti && ti.value || '').trim().slice(0, 60);
    const urls = (raw.match(/https?:\/\/[^\s<>"'、。）)]+/gi) || []).filter(u => !(window.isUnsafeUrl && window.isUnsafeUrl(u)));
    if (!urls.length) { toast(raw ? '⚠️ http:// か https:// で始まる URL を入れてください' : 'URL を貼り付けてください', 'warn', 3000); if (ui) ui.focus(); return; }
    const cur = wsLinks().slice(), have = new Set(cur.map(l => l.u)); let added = 0;
    const kSel = ki && ki.value || '';
    urls.forEach(u => {
      if (have.has(u) || cur.length >= WS_LINK_MAX) return;
      cur.push({ u: u.slice(0, 1000), t: urls.length === 1 ? title : '', k: kSel || wsGuessKind(u), by: me(), at: new Date().toISOString() });
      have.add(u); added++;
    });
    if (!added) { toast(cur.length >= WS_LINK_MAX ? '⚠️ リンクは 1 つの案件に ' + WS_LINK_MAX + ' 件までです' : 'このリンクはもう入っています', 'warn', 3000); return; }
    _cur.wsAdd = false;
    wsSaveLinks(cur, '🧰 ワークスペース：リンクを追加（' + urls.slice(0, added).map(hostOf).join('、') + '）');
  }
  function wsDelLink(k) {
    if (wsReadOnly()) return;
    const cur = wsLinks().slice(); if (!cur[k]) return;
    cur.splice(k, 1); wsSaveLinks(cur);
  }
  function wsSetKind(k, v) {
    if (wsReadOnly()) return;
    const cur = wsLinks().map(l => Object.assign({}, l)); if (!cur[k] || !WS_KINDS.some(a => a[0] === v) || cur[k].k === v) return;
    cur[k].k = v; wsSaveLinks(cur);
  }
  function wsRename(k) {
    if (wsReadOnly()) return;
    const cur = wsLinks().map(l => Object.assign({}, l)); if (!cur[k]) return;
    _cur.wsEdit = k; render();
    const t = $('opmDrawer') && $('opmDrawer').querySelector('.opw-ren'); if (t) { t.focus(); t.select(); }
  }
  function wsRenameSave(k, v) {
    const cur = wsLinks().map(l => Object.assign({}, l)); _cur.wsEdit = null;
    if (!cur[k]) { render(); return; }
    v = String(v || '').trim().slice(0, 60);
    if ((cur[k].t || '') === v) { render(); return; }
    cur[k].t = v; wsSaveLinks(cur);
  }
  // ---------- ✉ メールで共有されたリンク（2026-12）----------
  //  案件のメール（届いた・送った）とチャットの本文から URL を拾い、ワークスペースの「🔗 リンク」の下に自動で並べる（SQL・関数なし）。
  //  - 引用（前のメール）は拾わない（本文 body だけ。引用は mail.quoted に分けて保存されている）。
  //  - 署名の SNS・会社のトップページ・住所の地図・配信停止・画像・メールの安全確認の中継などは「よけたもの」に分ける（見て戻せる）。
  //  - Outlook の安全なリンク（safelinks）・Google の中継（google.com/url）は元の URL に戻す。
  //  - ［🏷 名前を付けて残す］＝ふつうのリンク（ln に src:'mail'・mf＝共有した人）として残す。✕＝この案件では出さない（ws.lnx＝URL の控え）。
  //  - どのリンクも［🔖 BOOKMARK へ］でチームのブックマーク登録の窓（bookmarks.js openAddBmModal）を、名前と URL を入れて開ける。
  const WS_ML_HIDE_MAX = 200;
  const ML_SNS = /(^|\.)(linkedin\.com|facebook\.com|fb\.com|fb\.me|twitter\.com|x\.com|instagram\.com|youtube\.com|youtu\.be|tiktok\.com|line\.me|lin\.ee|weibo\.com|threads\.net|pinterest\.com|wa\.me|whatsapp\.com|skype\.com)$/i;
  const ML_SCAN = /(^|\.)(hornetsecurity\.com|mimecast\.com|barracudanetworks\.com|trendmicro\.com|urldefense\.com|urldefense\.proofpoint\.com|protection\.outlook\.com)$/i;
  const ML_OPT = /(unsubscribe|opt-?out|optout|list-manage\.com|\/privacy|privacy-?policy|gdpr|complycloud|hsforms|mailchimp|\/disclaimer)/i;
  const ML_REASON = { sns: 'SNS', top: '会社のトップページ', map: '住所の地図（署名）', scan: 'メールの安全確認の中継', opt: '配信停止・個人情報の案内', img: '画像' };
  // 末尾にくっついた記号（。、）> など）・Outlook が付ける %3E（>）を外す
  function mlClean(u) {
    let s = String(u || ''), prev;
    do { prev = s; s = s.replace(/(%3E|%3C|&gt;|&lt;|&amp;$|[.,;:!?'"*\]}>）」』】。、・])+$/i, ''); if (/\)$/.test(s) && (s.split('(').length < s.split(')').length)) s = s.slice(0, -1); } while (s !== prev);
    return s;
  }
  // 中継の URL（Outlook の安全なリンク・Google の中継）を元に戻す
  function mlUnwrap(u) {
    try {
      const x = new URL(u), h = x.hostname.toLowerCase();
      let inner = '';
      if (/(^|\.)safelinks\.protection\.outlook\.com$/.test(h)) inner = x.searchParams.get('url') || '';
      else if (/(^|\.)google\.[a-z.]+$/.test(h) && x.pathname === '/url') inner = x.searchParams.get('q') || x.searchParams.get('url') || '';
      if (inner && /^https?:\/\//i.test(inner)) return mlClean(inner);
    } catch (e) { /* 読めない URL はそのまま */ }
    return u;
  }
  function mlExtract(text) {
    const out = [], seen = new Set();
    (String(text || '').match(/https?:\/\/[^\s<>"'`、。「」『』【】（）\u3000]+/gi) || []).forEach(raw => {
      let u = mlUnwrap(mlClean(raw));
      if (!/^https?:\/\/[^/?#]+\.[^/?#]+/i.test(u) || u.length > 1000) return;
      if (window.isUnsafeUrl && window.isUnsafeUrl(u)) return;
      const k = mlKey(u); if (seen.has(k)) return; seen.add(k); out.push(u);
    });
    return out;
  }
  // 同じリンクかを見る鍵（ホスト名の大文字小文字・末尾の / を気にしない）
  function mlKey(u) {
    try { const x = new URL(u); return (x.protocol + '//' + x.host.toLowerCase().replace(/^www\./, '') + x.pathname.replace(/\/+$/, '') + x.search + x.hash).replace(/^http:/, 'https:'); }
    catch (e) { return String(u || '').trim().replace(/\/+$/, ''); }
  }
  // よけるもの（理由のキー）。空＝役に立ちそうなリンク
  function mlNoise(u) {
    let x; try { x = new URL(u); } catch (e) { return 'top'; }
    const h = x.hostname.toLowerCase(), path = x.pathname.replace(/\/+$/, '');
    if (ML_SNS.test(h)) return 'sns';
    if (ML_SCAN.test(h)) return 'scan';
    if (/(^|\.)google\.[a-z.]+$/.test(h) && /^\/maps\/(search|place\/[^/]*\d{3}-?\d{4})/.test(x.pathname)) return 'map';   // Outlook が署名の住所に付ける地図
    if (ML_OPT.test(u)) return 'opt';
    if (/\.(png|jpe?g|gif|bmp|svg|webp|ico)(\?|#|$)/i.test(x.pathname)) return 'img';
    if ((!path || /^\/(index\.(html?|php|aspx?)|(ja|jp|en|english|japanese|home|top))$/i.test(path)) && !x.search && (!x.hash || x.hash === '#')) return 'top';
    return '';
  }
  // メール・チャット（新しい順）から、リンクごとに 1 つへまとめる：最初に共有した人・回数・最後に出た日
  function mlCollect(rows) {
    const m = new Map();
    rows.slice().sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || ''))).forEach(r => {
      const ml = r.mail || {};
      const from = r.kind === 'mail' ? (ml.from || r.created_by || '') : (r.created_by || '');
      mlExtract(r.body).forEach(u => {
        const k = mlKey(u), x = m.get(k);
        if (x) { x.n++; x.last = r.created_at; return; }
        m.set(k, { u, k, n: 1, at: r.created_at, last: r.created_at, kind: r.kind, from, name: r.kind === 'mail' ? (ml.name || '') : '', subj: ml.subject || '', noise: mlNoise(u) });
      });
    });
    return Array.from(m.values()).sort((a, b) => String(b.last || '').localeCompare(String(a.last || '')));
  }
  const WSM = { target: '', list: [], loading: false, err: '', bmAt: 0, bmUrls: new Set(), bmHost: new Map(), bmLoading: false };
  async function wsMlLoad(force) {
    const c = client(), t = wsTarget(); if (!c || !t || readOnlyFiles()) return;
    if (WSM.target !== t) WSM.list = [];   // 前の案件のリンクを出さない（同じ案件なら、読み直すあいだも今の一覧を出しておく）
    WSM.loading = true; WSM.target = t; WSM.err = ''; if (force) render();
    try {
      // 案件＝q:<id>、見積なしの進行＝j:<id>（レギュラーは便ごとの j:<id>:<便> も含めて取引全体）
      const { data, error } = await c.from('ops_chat').select('id,target,kind,body,mail,created_by,created_at').like('target', t + '%')
        .in('kind', ['mail', 'sent', 'note']).order('created_at', { ascending: false }).limit(400);
      if (wsTarget() !== t) { WSM.loading = false; return; }
      if (error) { WSM.list = []; WSM.err = isMissingRel(error) ? '' : (error.message || error.code || ''); }
      else WSM.list = mlCollect((data || []).filter(r => r && (r.target === t || String(r.target || '').startsWith(t + ':'))));
    } catch (e) { WSM.err = String(e && e.message || e); }
    WSM.loading = false;
    wsBmCheck();
    if (_cur) render();
  }
  // チームの BOOKMARK にもう入っているか（URL）・ホスト名から会社の目安（5 分に 1 回まとめて読む）
  async function wsBmCheck(force) {
    const c = client(); if (!c || WSM.bmLoading || readOnlyFiles() || (!force && Date.now() - WSM.bmAt < 300000)) return;
    WSM.bmLoading = true;
    try {
      const { data, error } = await c.from('bookmarks').select('url,carrier').not('url', 'is', null).limit(3000);
      if (!error) {
        const urls = new Set(), cnt = new Map();
        (data || []).forEach(r => {
          if (!r || !r.url) return; urls.add(mlKey(r.url));
          if (!r.carrier) return; let h = ''; try { h = new URL(r.url).hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { return; }
          const m = cnt.get(h) || new Map(); m.set(r.carrier, (m.get(r.carrier) || 0) + 1); cnt.set(h, m);
        });
        const host = new Map(); cnt.forEach((m, h) => { const top = Array.from(m.entries()).sort((a, b) => b[1] - a[1])[0]; if (top) host.set(h, top[0]); });
        WSM.bmUrls = urls; WSM.bmHost = host;
      }
      WSM.bmAt = Date.now();
    } catch (e) { /* BOOKMARK を読めなくても、ワークスペースはそのまま */ }
    WSM.bmLoading = false;
    if (_cur && _cur.tab === 'info') render();
  }
  const wsMlHidden = () => new Set((Array.isArray(wsData().lnx) ? wsData().lnx : []).map(String));
  // いま並べるメールのリンク（残したもの・✕ にしたものは除く）
  function wsMlView() {
    if (!_cur || WSM.target !== wsTarget()) return { show: [], noise: [], hidden: 0 };
    const saved = new Set(wsLinks().map(l => mlKey(l.u))), hid = wsMlHidden();
    const rest = WSM.list.filter(x => !saved.has(x.k));
    const vis = rest.filter(x => !hid.has(x.k));
    return { show: vis.filter(x => !x.noise), noise: vis.filter(x => x.noise), hidden: rest.length - vis.length };
  }
  const wsMlFind = k => WSM.list.find(x => x.k === k);
  function wsMlName(k) {
    if (wsReadOnly() || !wsMlFind(k)) return;
    _cur.wsMlEdit = k; render();
    const t = $('opmDrawer') && $('opmDrawer').querySelector('.opw-ml-ren'); if (t) { t.focus(); t.select(); }
  }
  function wsMlKeep(k, title, kind) {
    if (wsReadOnly()) return;
    const x = wsMlFind(k); _cur.wsMlEdit = ''; if (!x) { render(); return; }
    const cur = wsLinks().slice();
    if (cur.length >= WS_LINK_MAX) { toast('⚠️ リンクは 1 つの案件に ' + WS_LINK_MAX + ' 件までです。いらないリンクを外してから残してください', 'warn', 4000); render(); return; }
    if (cur.some(l => mlKey(l.u) === k)) { render(); return; }
    const l = { u: x.u.slice(0, 1000), t: String(title || '').trim().slice(0, 60), k: WS_KINDS.some(a => a[0] === kind) ? kind : wsGuessKind(x.u), by: me(), at: new Date().toISOString(), src: 'mail' };
    if (x.from) l.mf = String(x.from).slice(0, 200);
    cur.push(l);
    wsSaveLinks(cur, '🧰 ワークスペース：メールのリンクを残す（' + hostOf(x.u) + (l.t ? '・' + l.t : '') + '）');
  }
  function wsMlHide(k) {
    if (wsReadOnly()) return;
    const a = (Array.isArray(wsData().lnx) ? wsData().lnx : []).filter(v => v !== k);
    a.push(k);
    wsSavePatch({ lnx: a.slice(-WS_ML_HIDE_MAX) });
  }
  function wsMlUnhide() {
    if (wsReadOnly()) return;
    wsSavePatch({ lnx: [] });
  }
  // 🔖 チームの BOOKMARK へ（いつもの登録の窓を、名前・URL・会社の目安を入れて開く。保存はその窓で）
  function wsToBm(u, t) {
    const open = window.openAddBmModal;
    if (typeof open !== 'function' || !$('bmAddModal')) { toast('⚠️ BOOKMARK の登録画面を開けませんでした', 'warn', 3000); return; }
    let host = ''; try { host = new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { /* なし */ }
    const kd = wsGuessKind(u);
    const fn = /schedule|vessel-?schedule/i.test(u) ? 'スケジュール' : kd === 'bk' ? 'ブッキング' : kd === 'trk' ? '追跡' : '';
    open({ label: t || '', url: u, fn });
    const car = WSM.bmHost.get(host), ce = $('bmFormCarrier');
    if (car && ce && !ce.value) ce.value = car;   // 会社名は目安だけ入れる（入れ直せる）
    // 窓が閉じたら、BOOKMARK に入ったかを読み直す
    const m = $('bmAddModal');
    if (m && window.MutationObserver) {
      const ob = new MutationObserver(() => { if (!m.classList.contains('open')) { ob.disconnect(); setTimeout(() => wsBmCheck(true), 600); } });
      ob.observe(m, { attributes: true, attributeFilter: ['class'] });
    }
  }
  function wsBmBtnHtml(u, t, ro) {
    if (WSM.bmUrls.has(mlKey(u))) return '<span class="opw-bm-done" title="チームの BOOKMARK に入っています">🔖 BOOKMARK 済み</span>';
    if (ro || readOnlyFiles()) return '';
    return '<button type="button" class="opw-x opw-bm" data-opm="wsbm" data-u="' + esc(u) + '" data-t="' + esc(t || '') + '" aria-label="チームの BOOKMARK に入れる" title="チームの BOOKMARK に入れる（みんなが使うリンクに）">🔖</button>';
  }
  function wsMlItemHtml(x, ro) {
    const kd = wsGuessKind(x.u);
    const who = x.kind === 'mail' ? (x.name || nameOf(x.from) || x.from) : nameOf(x.from) || x.from;
    const how = x.kind === 'mail' ? 'のメール' : x.kind === 'sent' ? 'が送ったメール' : 'のチャット';
    const meta = esc(who || '') + how + ' ・ ' + esc(wsAgo(x.at)) + (x.n > 1 ? ' ・ ' + x.n + ' 回' : '') + (x.subj ? ' ・ ' + esc(String(x.subj).slice(0, 40)) : '');
    let path = ''; try { const y = new URL(x.u); path = decodeURIComponent(y.pathname + y.search + y.hash).replace(/^\/$/, ''); } catch (e) { path = ''; }
    if (_cur.wsMlEdit === x.k && !ro) return '<li class="opw-l opw-ml is-edit">' +
      '<input type="text" class="opw-ml-ren" data-u="' + esc(x.k) + '" maxlength="60" placeholder="名前（例：ONE のブッキング画面）・空でも可" aria-label="リンクの名前">' +
      '<select class="opw-ml-kd" aria-label="種類">' + WS_KINDS.map(a => '<option value="' + a[0] + '"' + (a[0] === kd ? ' selected' : '') + '>' + a[1] + '</option>').join('') + '</select>' +
      '<button type="button" class="opm-btn opm-btn-pri opw-sm" data-opm="wsmlkeep" data-u="' + esc(x.k) + '">残す</button><button type="button" class="opm-link" data-opm="wsmlcancel">やめる</button>' +
      '<small class="opw-ml-meta">' + esc(hostOf(x.u)) + ' ・ ' + meta + '</small></li>';
    return '<li class="opw-l opw-ml' + (x.noise ? ' is-noise' : '') + '"><span class="opw-kd is-' + kd + '">' + esc(wsKindLbl(kd)) + '</span>' +
      '<a class="opw-a" href="' + esc(x.u) + '" target="_blank" rel="noopener noreferrer" title="' + esc(x.u) + '">' + esc(hostOf(x.u)) + (path ? '<span class="opw-ml-path">' + esc(path.slice(0, 60)) + '</span>' : '') + ' ↗</a>' +
      (x.noise ? '<span class="opw-ml-why">' + esc(ML_REASON[x.noise] || '') + '</span>' : '') +
      '<small class="opw-ml-meta">' + meta + '</small>' +
      (ro ? '' : '<span class="opw-ml-acts"><button type="button" class="opm-btn opw-sm opw-ml-keep" data-opm="wsmlname" data-u="' + esc(x.k) + '" title="名前と種類を付けて、上のリンクに残す">🏷 名前を付けて残す</button>' +
        wsBmBtnHtml(x.u, '', ro) +
        '<button type="button" class="opw-x" data-opm="wsmlhide" data-u="' + esc(x.k) + '" aria-label="この案件では出さない" title="この案件では出さない">✕</button></span>') + '</li>';
  }
  function wsMlHtml(ro) {
    if (readOnlyFiles()) return '';
    const v = wsMlView();
    let h = '<div class="opw-ml-box"><div class="opw-ml-h"><b>✉ メールで共有されたリンク' + (v.show.length ? ' <span class="opw-ml-n">' + v.show.length + '</span>' : '') + '</b>' +
      '<small>この案件のメール・チャットから自動で拾っています（前のメールの引用は除く）</small>' +
      '<button type="button" class="opm-link opw-ml-re" data-opm="wsmlreload" title="メールを読み直す">↻</button></div>';
    if (WSM.loading && !WSM.list.length) h += '<p class="opw-none">メールを読んでいます…</p>';
    else if (WSM.err) h += '<p class="opw-none">メールを読めませんでした：' + esc(WSM.err) + '</p>';
    else if (!v.show.length) h += '<p class="opw-none">' + (WSM.list.length ? 'メールのリンクは、上に残したもの・よけたものだけです。' : 'この案件のメールに、まだリンクはありません。') + '</p>';
    if (v.show.length) h += '<ul class="opw-llist opw-ml-list">' + v.show.map(x => wsMlItemHtml(x, ro)).join('') + '</ul>';
    const foot = [];
    if (v.noise.length) foot.push('<button type="button" class="opm-link" data-opm="wsmlnoise" aria-expanded="' + !!_cur.wsMlNoise + '">' + (_cur.wsMlNoise ? 'よけたものを隠す' : '署名・SNS などでよけたもの ' + v.noise.length + ' 件を見る') + '</button>');
    if (v.hidden && !ro) foot.push('<button type="button" class="opm-link" data-opm="wsmlunhide">✕ で出さないことにした ' + v.hidden + ' 件を戻す</button>');
    if (_cur.wsMlNoise && v.noise.length) h += '<ul class="opw-llist opw-ml-list is-noise">' + v.noise.map(x => wsMlItemHtml(x, ro)).join('') + '</ul>';
    if (foot.length) h += '<p class="opw-ml-foot">' + foot.join(' ・ ') + '</p>';
    return h + '</div>';
  }
  // ファイルを置く（name＝差し替えのときの名前。同じ名前があれば新しい版になる）
  async function wsUpload(list, asName) {
    const c = client(); if (!c || !_cur) return;
    if (readOnlyFiles()) { toast('ログインするとファイルを置けます', 'info'); return; }
    list = Array.from(list || []).filter(Boolean); if (!list.length) return;
    const t = wsTarget(); let okN = 0, verN = 0;
    for (let file of list) {
      if (file.size > OPF_MAX) { toast('⚠️ ' + file.name + ' は 10MB を超えるため置けません', 'warn', 5000); continue; }
      if (asName && asName !== file.name) { try { file = new File([file], asName, { type: file.type || '' }); } catch (e) { /* 名前を変えられないブラウザは元の名前のまま */ } }
      if (/[\\/]/.test(file.name) || file.name.length > 200) { toast('⚠️ ' + file.name + '：ファイル名に / \\ は使えません', 'warn', 5000); continue; }
      const had = WSF.list.filter(f => wsNameKey(f.file_name) === wsNameKey(file.name));
      WSF.busy++; render();
      const path = fileKey(file);
      try {
        const up = await c.storage.from(OPF_BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false });
        if (up.error) throw new Error(up.error.message || up.error);
        const ins = await c.from('ops_files').insert({ target: t, step_id: 'ws', storage_path: path, file_name: file.name, mime_type: file.type || null }).select().single();
        if (ins.error) { try { await c.storage.from(OPF_BUCKET).remove([path]); } catch (e) {} throw new Error(ins.error.message || ins.error.code); }
        if (WSF.target === t) WSF.list.push(ins.data);
        okN++; if (had.length) verN++;
        // 1 つ前の版だけ残す：それより古い版は、消せるとき（置いた本人・管理者）に消す
        const olds = had.slice().sort((x, y) => String(y.created_at || '').localeCompare(String(x.created_at || ''))).slice(1);
        for (const f of olds) { if (canDelFile(f)) await wsRemoveRow(f, true); }
      } catch (e) {
        const m = String(e && e.message || e);
        if (/ops_files|ops-files|does not exist|Bucket not found|Could not find/i.test(m)) WSF.missing = true;
        toast('⚠️ ' + file.name + ' を置けませんでした：' + m, 'warn', 6500);
      } finally { WSF.busy--; }
    }
    WSC.map.set(t, wsGroups().length);
    render(); renderTab();
    if (okN) toast(verN ? '🧰 ' + okN + ' 個を置きました（うち ' + verN + ' 個は新しい版。1 つ前の版も残しています）' : '🧰 ' + okN + ' 個のファイルをワークスペースに置きました（チームで共有）', 'success', 3500);
  }
  async function wsRemoveRow(f, quiet) {
    const c = client(); if (!f || !c) return false;
    try { await c.storage.from(OPF_BUCKET).remove([f.storage_path]); } catch (e) { /* 失敗しても行は消す。残りは掃除が消す */ }
    const del = await c.from('ops_files').delete().eq('id', f.id).select('id');
    if (del.error || !(del.data && del.data.length)) { if (!quiet) toast('⚠️ 消せませんでした' + (del.error ? '：' + del.error.message : '（置いた本人と管理者だけが消せます）'), 'warn', 5000); return false; }
    WSF.list = WSF.list.filter(x => x.id !== f.id); return true;
  }
  async function wsDelFile(id, all) {
    const f = WSF.list.find(x => x.id === id); if (!f) return;
    const g = wsGroups().find(q => q.cur.id === id || q.old.some(o => o.id === id));
    const targets = all && g ? [g.cur].concat(g.old) : [f];
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: all && targets.length > 1 ? 'このファイルを前の版ごと消しますか？' : 'このファイルを消しますか？', lines: ['・' + f.file_name + (all && targets.length > 1 ? '（' + targets.length + ' 版）' : '')], irreversible: '消したファイルは元に戻せません。', okLabel: '消す', danger: true }) : true;
    if (!ok) return;
    for (const x of targets) await wsRemoveRow(x, false);
    WSC.map.set(wsTarget(), wsGroups().length);
    render(); renderTab();
  }
  const wsFileById = id => WSF.list.find(x => x.id === id);
  async function wsOpenFile(id, download) {
    const f = wsFileById(id), c = client(); if (!f || !c) return;
    const res = await c.storage.from(OPF_BUCKET).createSignedUrl(f.storage_path, 300, download ? { download: f.file_name } : undefined);
    if (res.error || !res.data) { toast('⚠️ ファイルを開けませんでした：' + ((res.error && res.error.message) || ''), 'warn', 4500); return; }
    if (download) { const a = document.createElement('a'); a.href = res.data.signedUrl; a.download = f.file_name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
    else window.open(res.data.signedUrl, '_blank', 'noopener');
  }
  const wsAgo = iso => { const d = iso ? new Date(iso) : null; if (!d || isNaN(d)) return ''; return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  // 船会社の追跡・動静（自動）：往路・復路の手がかりから。見積なしの進行は、その進行（無ければ紐づいた見積）の手がかり
  function wsTrkHtml() {
    const kind = _cur.kind === 'job' ? 'job' : 'case', id = _cur.kind === 'job' ? _cur.jobId : _cur.id;
    let h = '';
    try {
      const legs = idLegs(kind, id);
      legs.forEach(L => {
        const t = trkHtml(kind, id, L.n, idKeys(kind, id, L.n));
        if (t) h += (legs.length > 1 ? '<div class="opw-leg">' + esc(L.label) + '</div>' : '') + t;
      });
    } catch (e) { /* 何もしない */ }
    if (h) h = '<div class="oid-sec opw-trk" data-oid-kind="' + kind + '" data-oid-id="' + esc(id) + '">' + h + '</div>';
    else h = '<p class="opw-none">船会社・ブッキング番号・B/L・本船名が分からないため、まだ出せません。' + (kind === 'case' ? '［基幹 ID・手がかり・船会社のリンク］（チェックリストのいちばん下）に入れると、ここに追跡・動静のページが並びます。' : '進行の画面の「🆔 基幹 ID・サイバーポート」に入れると、ここに並びます。') +
      (kind === 'case' ? ' <button type="button" class="opm-link" data-opm="wsgomore">手がかりを入れる ›</button>' : '') + '</p>';
    const pid = kind === 'case' ? id : (jobById(id) || {}).preset_id;
    try { h += bmSecHtml(pid); } catch (e) { /* 何もしない */ }
    return h;
  }
  // 作業カードに付けたリンク・添付（見るだけ。置き場はそのまま）
  function wsStepItemsHtml() {
    const st = _cur.st, rows = [];
    (st.s || []).forEach(x => {
      linksOf(x).forEach(l => rows.push('<li><a class="opw-a" href="' + esc(l.u) + '" target="_blank" rel="noopener noreferrer" title="' + esc(l.u) + '">🔗 ' + esc(l.t || hostOf(l.u)) + ' ↗</a><button type="button" class="opw-from" data-opm="card" data-id="' + esc(x.id) + '" title="この作業のカードを開く">「' + esc(stripLeg(x.l)) + '」</button></li>'));
      filesOf(x).forEach(f => rows.push('<li><button type="button" class="opw-a" data-opm="fopen" data-id="' + esc(f.id) + '" title="開く（新しいタブ）">' + FILE_ICON(f) + ' ' + esc(f.file_name) + '</button><button type="button" class="opw-from" data-opm="card" data-id="' + esc(x.id) + '" title="この作業のカードを開く">「' + esc(stripLeg(x.l)) + '」</button></li>'));
    });
    return rows.length ? '<ul class="opw-steps">' + rows.join('') + '</ul>' : '<p class="opw-none">作業カードに付けたリンク・添付ファイルは、ここにも集まります（いまはありません）。</p>';
  }
  function wsCount() {
    const nf = WSF.target === wsTarget() ? wsGroups().length : (WSC.map.get(wsTarget()) || 0);
    return wsLinks().length + nf;
  }
  // ---------- 🛰 ワークスペースの「サイバーポート」の欄（状態と入口だけ・2026-12） ----------
  // 仕組みは今の「基幹 ID・サイバーポート」（idSecHtml）のまま。ここでは状態を読んで見せ、ボタンで今の画面の操作を呼ぶ。
  //  状態＝基幹 ID・追跡の札（WST）・取引番号・最後の自動確認／出港・入港・空コン返却（実績＝autoEvents、無ければ予定＝candOf）
  //  帳票＝AI で読んだ SI（shipDocsAll）・船積依頼書などの提出（cpSubAll＝提出したときにアプリ側へ控えたもの）
  function cpSubAll(kind, id) {
    try {
      if (kind === 'case') { const r = rowById(id), raw = r && r.data && r.data.fields && r.data.fields['qf-cp-sub']; return raw ? JSON.parse(raw) || {} : {}; }
      const j = jobById(id); return (j && j.data.cpSub) ? JSON.parse(JSON.stringify(j.data.cpSub)) : {};
    } catch (e) { return {}; }
  }
  // 帳票を提出したら、だれが・いつ・どの帳票を出したかを案件（fields の qf-cp-sub）／進行（data.cpSub）に控える（往路 1／復路 2 ・帳票の種類ごと）
  async function cpSubSave(kind, id, n, type, rec) {
    const all = cpSubAll(kind, id);
    all[n] = Object.assign({}, all[n] || {}, { [type]: rec });
    try {
      if (kind === 'case') return await saveFields(id, { 'qf-cp-sub': JSON.stringify(all) }, '🛰 ' + (REP_W[type] ? REP_W[type].name : '帳票') + 'をサイバーポートに提出しました');
      const j = jobById(id); if (!j) return false; const d = jobData(j); d.cpSub = all; return await saveJob(id, { data: d });
    } catch (e) { return false; }
  }
  function wsCpMs(t) {
    const ev = t ? autoEvents(t) : {}, box = (lbl, act, plan, planLbl) => {
      if (act) return '<div class="opw-ms is-done"><span>' + lbl + '</span><b>' + (act.getMonth() + 1) + '/' + act.getDate() + ' ✓</b><small>実績</small></div>';
      if (plan) return '<div class="opw-ms is-plan"><span>' + lbl + '</span><b>' + esc(md(plan.ymd)) + '</b><small>' + planLbl + '</small></div>';
      return '<div class="opw-ms is-none"><span>' + lbl + '</span><b>—</b><small>' + (t ? 'まだ' : '追跡なし') + '</small></div>';
    };
    return '<div class="opw-mss">' + box('出港', ev.dep, t && candOf(t, 'etd'), '予定') + box('入港', ev.arr, t && candOf(t, 'eta'), '予定') + box('空コン返却', ev.ret, t && candOf(t, 'ret'), '返却期限') + '</div>';
  }
  // ---- 📦 コンテナ追跡（2026-12）：朝夕の自動確認の写し（c:<番号>:<項目>）から、コンテナごとの進み具合を出す。
  //      ［🔄 今すぐ調べる］は COLINS にその場で問い合わせ、画面の表示だけ新しくする（読むだけ・どこにも書かない）
  const CTN_FLOW = {
    export: [['emptyOut', '空コン搬出'], ['delivAct', '搬入'], ['gateIn', 'ゲートイン'], ['shipDate', '船積']],
    import: [['pickAvail', '搬出可能'], ['pickAct', '搬出'], ['gateOut', 'ゲートアウト'], ['retAct', '空コン返却']],
  };
  // COLINS の応答（コンテナ 1 件）→ 写しと同じ項目名（cp-proxy/watch.ts containerItems と同じ道すじ）
  const CTN_PATH = {
    customs: 'containerStatus.customClearanceStatus', emptyOut: 'emptyContainerPickup.actualAt', delivAct: 'loadedContainerDelivery.actualAt',
    gateIn: 'gateInDate', shipDate: 'shipmentDate', pickAvail: 'loadedContainerPickup.availableAt', pickDue: 'loadedContainerPickup.dueAt',
    pickAct: 'loadedContainerPickup.actualAt', gateOut: 'gateOutDate', retDue: 'emptyContainerReturn.dueAt', retAct: 'emptyContainerReturn.actualAt',
  };
  const CTNL = new Map();   // 今すぐ調べた結果（ページを開いている間だけ）：'kind:id:n' → { loading, at, err, recs: { 番号: {項目: 値} } }
  const ctnKey = (kind, id, n) => kind + ':' + id + ':' + n;
  function ctnFromSnap(t) {
    const out = {};
    (Array.isArray(t && t.snapshot) ? t.snapshot : []).forEach(it => {
      const m = /^c:([^:]+):(\w+)$/.exec(String(it && it.k || '')); if (!m || m[1] === '(番号なし)') return;
      const no = normId(m[1]); (out[no] = out[no] || {})[m[2]] = it.val == null ? '' : it.val;
    });
    return out;
  }
  function ctnRows(kind, id, L, t) {
    const snap = ctnFromSnap(t), live = CTNL.get(ctnKey(kind, id, L.n)), lr = (live && live.recs) || {};
    const nos = uniq(Object.keys(snap).concat(ctnList(idKeys(kind, id, L.n).ctn), Object.keys(lr))).filter(no => /^[A-Z]{4}\d{7}$/.test(no)).slice(0, 20);
    return nos.map(no => ({ no, v: Object.assign({}, snap[no] || {}, lr[no] || {}), has: !!(snap[no] || lr[no]), live: !!lr[no] }));
  }
  function ctnLink(kind, id, n, no) {
    try {
      const cr = trkCarrier(kind, id, idKeys(kind, id, n)), c = cr && cr.key ? CR()[cr.key] : null;
      if (!c || typeof c.tracking !== 'function') return '';
      const u = String(c.tracking(encodeURIComponent(no)) || '');
      return /^https?:\/\//.test(u) ? '<a class="opw-a" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(cr.name || '船会社') + ' で追跡 ↗</a>' : '';
    } catch (e) { return ''; }
  }
  function ctnDlHtml(lbl, v, today) {
    const ymd = jstYmd(v); if (!ymd) return '';
    const cls = ymd < today ? ' is-over' : ymd <= addDays(today, 2) ? ' is-near' : '';
    return '<span class="opw-ctn-dl' + cls + '">' + lbl + ' ' + esc(md(ymd)) + (ymd < today ? '（過ぎています）' : ymd === today ? '（今日）' : '') + '</span>';
  }
  function wsCtnHtml(kind, id, L, t, ro) {
    const dir = L.dir || (t && t.direction) || idDir(normId(L.val)) || 'export';
    const flow = CTN_FLOW[dir === 'import' ? 'import' : 'export'], rows = ctnRows(kind, id, L, t), live = CTNL.get(ctnKey(kind, id, L.n)) || {}, today = todayStr();
    const k = idKeys(kind, id, L.n), canLive = !ro && !!window.CyberPort && (rows.length || (dir === 'import' ? k.bl : k.bk));
    let h = '<div class="opw-ctns"><div class="opw-ctns-h"><b>📦 コンテナ追跡' + (rows.length ? '（' + rows.length + ' 本）' : '') + '</b>' +
      (canLive ? '<button type="button" class="opm-btn opw-sm" data-opm="wsctn" data-n="' + L.n + '"' + (live.loading ? ' disabled' : '') + '>' + (live.loading ? '⏳ 調べています…' : '🔄 今すぐ調べる') + '</button>' : '') + '</div>';
    if (live.err) h += '<p class="opw-none">今すぐ調べられませんでした：' + esc(live.err) + '</p>';
    else if (live.at && !live.loading) h += '<p class="opw-cp-meta">' + esc(wsAgo(live.at)) + ' に COLINS で調べた結果です' + (live.none ? '（見つからなかったコンテナがあります）' : '') + '。</p>';
    if (!rows.length) return h + '<p class="opw-none">コンテナ番号がまだありません。' + (canLive ? '［🔄 今すぐ調べる］で' + (dir === 'import' ? 'B/L 番号' : 'ブッキング番号') + 'から探せます。' : '「手がかり」にコンテナ番号を入れると、ここに並びます。') + '</p></div>';
    rows.forEach(r => {
      const v = r.v; let last = -1;
      flow.forEach((f, i) => { if (jstYmd(v[f[0]])) last = i; });
      const steps = flow.map((f, i) => { const y = jstYmd(v[f[0]]); return '<span class="opw-step' + (i === last ? ' is-now' : y ? ' is-ok' : '') + '" title="' + esc(f[1] + (y ? ' ' + y : ' まだ')) + '">' + esc(f[1]) + (i === last ? ' ' + esc(md(y)) : '') + '</span>'; }).join('');
      const cu = String(v.customs || '').trim();
      let note = '';
      if (!r.has) note = '<span class="opw-cp-meta">まだ COLINS の情報がありません</span>';
      else if (last === flow.length - 1) note = '<span class="opw-ctn-ok">' + esc(flow[last][1]) + ' 済み ✓</span>';
      else if (dir === 'import') note = [!jstYmd(v.pickAct) ? ctnDlHtml('搬出期限', v.pickDue, today) : '', !jstYmd(v.retAct) ? ctnDlHtml('返却期限', v.retDue, today) : ''].filter(Boolean).join(' ・ ');
      const lk = ctnLink(kind, id, L.n, r.no);
      h += '<div class="opw-ctn"><div class="opw-ctn-no">' + esc(r.no) + (cu ? '<small>通関 ' + esc(cu) + '</small>' : '') + '</div>' +
        (r.has ? '<div class="opw-flow">' + steps + '</div>' : '') + ((note || lk) ? '<div class="opw-ctn-f">' + [note, lk].filter(Boolean).join(' ・ ') + '</div>' : '') + '</div>';
    });
    return h + '</div>';
  }
  async function wsCtnLive(n) {
    if (!_cur || !window.CyberPort) return;
    const kind = _cur.kind === 'job' ? 'job' : 'case', id = kind === 'job' ? _cur.jobId : _cur.id;
    const L = idLegs(kind, id).find(x => x.n === n); if (!L) return;
    const key = ctnKey(kind, id, n), t = L.val && AUTO.trades ? AUTO.trades.get(normId(L.val)) : null;
    const dir = L.dir || (t && t.direction) || idDir(normId(L.val)) || 'export', k = idKeys(kind, id, n);
    const known = ctnRows(kind, id, L, t).map(r => r.no);
    const ask = known.length ? known.slice(0, 10) : [dir === 'import' ? k.bl : k.bk].filter(Boolean);
    if (!ask.length) return;
    CTNL.set(key, Object.assign({}, CTNL.get(key) || {}, { loading: true, err: '' })); render();
    const recs = {}; let none = false, err = '';
    for (const q of ask) {
      try {
        const r = await window.CyberPort.colinsContainers(dir, q, {});
        const list = Array.isArray(r && r.data) ? r.data : (r && r.data && Array.isArray(r.data.items) ? r.data.items : []);
        if (!list.length) none = true;
        list.forEach(rec => {
          const no = normId(gv(rec, 'container.containerNo')); if (!/^[A-Z]{4}\d{7}$/.test(no)) return;
          const o = recs[no] = {}; Object.keys(CTN_PATH).forEach(f => { const x = gv(rec, CTN_PATH[f]); if (x != null && x !== '') o[f] = String(x); });
        });
      } catch (e) { err = cpErrText(e); break; }
    }
    CTNL.set(key, { loading: false, at: new Date().toISOString(), err: Object.keys(recs).length ? '' : err, none, recs });
    if (_cur) render();
  }
  function wsCpHtml(ro) {
    const kind = _cur.kind === 'job' ? 'job' : 'case', id = kind === 'job' ? _cur.jobId : _cur.id;
    let legs = [];
    try { legs = idLegs(kind, id); } catch (e) { legs = []; }
    if (!AUTO.loaded && !AUTO.busy && !AUTO.missing) autoRefreshTargets();
    const admin = isCpAdmin(), sds = shipDocsAll(kind, id), subs = cpSubAll(kind, id);
    let h = '<section class="opw-sec opw-cp oid-sec" data-oid-kind="' + kind + '" data-oid-id="' + esc(id) + '" aria-label="サイバーポート"><div class="opw-h"><h4>🛰 サイバーポート<small>状態と入口（入力・登録はチェックリストの「基幹 ID・手がかり」のまま）</small></h4></div>';
    if (!legs.length || !legs.some(L => L.val)) {
      return h + '<p class="opw-none">基幹 ID がまだありません。入れると、サイバーポートの取引とつながり、出港・入港などがここに出ます。' +
        (ro ? '' : ' <button type="button" class="opm-link" data-opm="wscp" data-a="ids" data-n="1">基幹 ID を入れる ›</button>') + '</p></section>';
    }
    legs.forEach(L => {
      if (legs.length > 1) h += '<div class="opw-leg">' + esc(L.label) + (L.dir ? '（' + DIR_LBL[L.dir] + '）' : '') + '</div>';
      if (!L.val) { h += '<p class="opw-none">基幹 ID がまだありません。' + (ro ? '' : ' <button type="button" class="opm-link" data-opm="wscp" data-a="ids" data-n="' + L.n + '">入れる ›</button>') + '</p>'; return; }
      const v = normId(L.val), t = AUTO.trades ? AUTO.trades.get(v) : null, ws = WST(t);
      h += '<div class="opw-cp-st"><span class="opw-cp-id">基幹 ID <b>' + esc(v) + '</b></span>' +
        (ws ? '<span class="oid-st ' + ws[1] + '">' + ws[0] + '</span>' : (cpMarkHtml(v) || '<span class="oid-st is-none">追いかけていません</span>')) + '</div>';
      const meta = [t && t.trade_no ? '取引番号 ' + esc(t.trade_no) : '', t && t.last_checked_at ? '最後の自動確認 ' + esc(wsAgo(t.last_checked_at)) : ''].filter(Boolean);
      if (meta.length) h += '<p class="opw-cp-meta">' + meta.join(' ・ ') + '</p>';
      else if (!t) h += '<p class="opw-cp-meta">' + (AUTO.missing ? '追いかけの名簿（サーバー側の準備）がまだのため、自動確認は動きません。' : '［サイバーポートで確認］から取引を追いかけると、朝夕に自動で確かめて、ここに出港・入港が出ます。') + '</p>';
      h += wsCpMs(t);
      h += wsCtnHtml(kind, id, L, t, ro);
      // 帳票
      const sd = sds[L.n], d = sd && sd.si, sub = subs[L.n] || {};
      const sum = d ? [d.shipper && d.shipper.name ? '荷主 ' + d.shipper.name : '', (d.containers || []).length ? 'コンテナ ' + d.containers.length + ' 本' : '', sd.at ? wsAgo(sd.at) + ' 保存' : ''].filter(Boolean).join(' ・ ') : '';
      h += '<ul class="opw-docs"><li><span class="opw-doc-i" aria-hidden="true">📄</span><span class="opw-doc-t"><b>SI（AI で読んだもの）</b><small>' + (d ? esc(sum || '読み取り済み') : 'まだ読んでいません') + '</small></span>' +
        (d ? '<span class="opw-doc-b is-ok">読み取り済み</span>' : '<span class="opw-doc-b">未</span>') + '</li>';
      ['si', 'bkr', 'ii'].forEach(ty => {
        const s = sub[ty]; if (!s && ty !== 'si') return;
        h += '<li><span class="opw-doc-i" aria-hidden="true">📝</span><span class="opw-doc-t"><b>' + esc(REP_W[ty].name.replace('（SI）', '')) + '（サイバーポート）</b><small>' +
          (s ? esc(wsAgo(s.at)) + ' ' + esc(nameOf(s.by)) + ' が提出' + (s.si ? '（SI の内容も）' : '') : 'このアプリからはまだ提出していません') + '</small></span>' +
          (s ? '<span class="opw-doc-b is-ok">提出済み</span>' : '<span class="opw-doc-b">未</span>') + '</li>';
      });
      h += '</ul>';
      if (!ro) h += '<div class="opw-cp-acts"><button type="button" class="opm-btn" data-opm="wscp" data-a="check" data-n="' + L.n + '">🛰 サイバーポートで確認</button>' +
        '<button type="button" class="opm-btn" data-oid="sdread" data-n="' + L.n + '">📄 ' + (d ? 'SI を開く・直す' : 'SI を AI で読む') + '</button>' +
        (L.dir !== 'import' ? '<button type="button" class="opm-btn" data-oid="bcread" data-n="' + L.n + '" title="船会社のブッキング確認書から、ブッキング番号・本船・港・チェックポイントを読んで SI の空いている欄に入れます">📋 ブッキング確認書を AI で読む</button>' : '') +
        (L.dir !== 'export' ? '<button type="button" class="opm-btn" data-oid="iiread" data-n="' + L.n + '">📥 ' + (sd && sd.ii ? '輸入指図書を開く・直す' : '輸入指図書を入れる') + '</button>' : '') +
        (admin ? '<button type="button" class="opm-btn opm-btn-pri" data-opm="wscp" data-a="write" data-n="' + L.n + '" title="サイバーポートの帳票を提出して、番号・SI の内容を書き込む（管理者だけ）">📝 SI を書き込む<small>管理者</small></button>' : '') +
        '<button type="button" class="opm-btn" data-opm="wscp" data-a="ids" data-n="' + L.n + '">✎ 基幹 ID・手がかりを直す</button></div>';
    });
    return h + '</section>';
  }
  // 入口ボタン：ワークスペースを閉じて、今の「基幹 ID・サイバーポート」の欄で操作する（案件＝チェックリストのいちばん下／進行＝進行の画面）
  async function wsCpGo(a, n) {
    if (!_cur) return;
    const kind = _cur.kind === 'job' ? 'job' : 'case', id = kind === 'job' ? _cur.jobId : _cur.id;
    // Design 63：番号・サイバーポートの欄は 📇 案件の情報のタブ（見積の案件も進行も）
    setTab('info');
    const sec = $('opmBody') && $('opmBody').querySelector('.opm-ibox-ids .oid-sec');
    const focusRow = () => {
      const root = $('opmBody'); if (!root) return;
      const el = root.querySelector('.oid-pane') || root.querySelector('.oid-in[data-oid-n="' + n + '"]') || root.querySelector('.oid-sec');
      if (el) { try { el.scrollIntoView({ block: 'center' }); } catch (e) {} }
      return root;
    };
    if (sec) { try { sec.scrollIntoView({ block: 'start' }); } catch (e) {} }
    if (a === 'ids') { const go = () => { const root = focusRow(); const k = root && (root.querySelector('.oid-in[data-oid-n="' + n + '"]') || root.querySelector('.oid-in')); if (k && !k.disabled) k.focus(); }; go(); setTimeout(go, 60); return; }   // タブを描き直した後にもう一度（描き直しで欄が作り直されることがある）
    await idCheck(kind, id, n);
    if (a === 'write' && _idp && _idp.trade && !_idp.rep) await repLoad(kind, id, n);
    focusRow();
    if (a === 'write') { const root = kind === 'case' ? $('opmBody') : $('ojModal'), w = root && root.querySelector('.oid-repw'); if (w) { try { w.scrollIntoView({ block: 'center' }); } catch (e) {} } }
  }
  function wsHtml(ro) {
    const fro = readOnlyFiles(), gs = wsGroups(), ln = wsLinks();
    const isJob = _cur.kind === 'job', j = isJob ? jobById(_cur.jobId) : null;
    let h = '<div class="opm-dr-head"><button type="button" class="opm-dr-back" data-opm="drclose" aria-label="チェックリストへ戻る">‹</button>' +
      '<div class="opc-head-t"><b>🧰 ワークスペース</b><small>' + (j && j.kind === 'regular' ? 'この取引（全部の便）で使うもの' : 'この案件で使うもの') + 'をまとめて置く場所 ・ チームで共有</small></div>' +
      '<button type="button" class="opm-x opm-dr-x" data-opm="drclose" aria-label="ワークスペースを閉じる">✕</button></div><div class="opm-dr-body opw">';
    // 🛰 サイバーポート（状態と入口だけ）
    h += wsCpHtml(ro);
    // ① ファイル
    h += '<section class="opw-sec opw-files' + (fro ? '' : ' is-drop') + '" aria-label="ファイル"><div class="opw-h"><h4>📄 ファイル<small>エクセル・PDF など（1 つ 10MB まで）</small></h4>' +
      (fro || WSF.missing ? '' : '<label class="opm-btn opw-add-f"><input type="file" class="opw-f-in" multiple hidden>＋ ファイルを置く</label>') + '</div>';
    if (WSF.missing) h += '<p class="opw-none">ファイルを置く準備（サーバー側の docs/sql/ops-files.sql）がまだのため、置けません。</p>';
    else if (fro) h += '<p class="opw-none">ログインすると、ファイルを置いたり開いたりできます。</p>';
    else {
      if (WSF.err) h += '<p class="opw-none">読み込めませんでした：' + esc(WSF.err) + '</p>';
      if (WSF.loading && !gs.length) h += '<p class="opw-none">読み込み中…</p>';
      if (gs.length) h += '<ul class="opw-flist">' + gs.map(g => {
        const f = g.cur, open = _cur.wsVer === f.id;
        return '<li class="opw-f"><div class="opw-f-r"><button type="button" class="opw-f-name" data-opm="wsfopen" data-id="' + esc(f.id) + '" title="開く（エクセルはパソコンに保存されます）">' + FILE_ICON(f) + ' <span>' + esc(f.file_name) + '</span></button>' +
          '<small class="opw-f-meta">' + esc(nameOf(f.uploaded_by)) + ' ' + wsAgo(f.created_at) + ' ・ ' + fmtSize(+f.file_size) + (g.old.length ? ' ・ <button type="button" class="opm-link opw-ver-b" data-opm="wsver" data-id="' + esc(f.id) + '" aria-expanded="' + open + '">前の版 ' + g.old.length + '</button>' : '') + '</small>' +
          '<span class="opw-f-acts"><button type="button" class="opm-btn opw-sm" data-opm="wsfdl" data-id="' + esc(f.id) + '" title="パソコンに保存する">⬇ 保存</button>' +
          '<label class="opm-btn opw-sm" title="直したファイルを、新しい版として置く（いまの版は「前の版」として残ります）"><input type="file" class="opw-rep-in" data-name="' + esc(f.file_name) + '" hidden>⟳ 差し替え</label>' +
          (canDelFile(f) ? '<button type="button" class="opw-x" data-opm="wsfdel" data-id="' + esc(f.id) + '" aria-label="' + esc(f.file_name) + ' を消す" title="消す">✕</button>' : '') + '</span></div>' +
          (open ? '<ul class="opw-vers">' + g.old.map(o => '<li><button type="button" class="opw-f-name" data-opm="wsfopen" data-id="' + esc(o.id) + '">🕘 ' + esc(nameOf(o.uploaded_by)) + ' ' + wsAgo(o.created_at) + ' の版</button><small>' + fmtSize(+o.file_size) + '</small>' +
            '<button type="button" class="opm-btn opw-sm" data-opm="wsfdl" data-id="' + esc(o.id) + '">⬇ 保存</button>' + (canDelFile(o) ? '<button type="button" class="opw-x" data-opm="wsfdel1" data-id="' + esc(o.id) + '" aria-label="この版を消す" title="この版を消す">✕</button>' : '') + '</li>').join('') + '</ul>' : '') + '</li>';
      }).join('') + '</ul>';
      if (WSF.busy) h += '<p class="opw-none">⏳ 置いています…</p>';
      h += '<p class="opw-drop">ここにファイルをドラッグしても置けます。同じ名前のファイルを置くと<b>新しい版</b>になり、1 つ前の版も残ります。<br><small>何人かで同時に直すエクセルは、OneDrive などに置いて、下の「リンク」に貼るのがおすすめです。</small></p>';
    }
    h += '</section>';
    // ② リンク
    h += '<section class="opw-sec" aria-label="リンク"><div class="opw-h"><h4>🔗 リンク<small>ブッキングの画面・共有エクセル（OneDrive など）・お客様のサイト</small></h4>' +
      (ro ? '' : '<button type="button" class="opm-btn" data-opm="wsaddopen" aria-expanded="' + !!_cur.wsAdd + '">＋ リンクを貼る</button>') + '</div>';
    if (!ro && _cur.wsAdd) h += '<div class="opw-add"><input type="text" class="opw-ln-u" placeholder="URL を貼り付け（複数まとめても OK）" aria-label="URL">' +
      '<input type="text" class="opw-ln-t" maxlength="60" placeholder="名前（例：ONE のブッキング画面）・空でも可" aria-label="名前">' +
      '<select class="opw-ln-k" aria-label="種類"><option value="">種類：URL から自動</option>' + WS_KINDS.map(k => '<option value="' + k[0] + '">' + k[1] + '</option>').join('') + '</select>' +
      '<span class="opw-add-b"><button type="button" class="opm-btn opm-btn-pri" data-opm="wslnadd">＋ 追加</button><button type="button" class="opm-link" data-opm="wsaddclose">やめる</button></span></div>';
    if (ln.length) {
      const order = WS_KINDS.map(k => k[0]);
      const idx = ln.map((l, k) => k).sort((a, b) => order.indexOf(ln[a].k || 'etc') - order.indexOf(ln[b].k || 'etc') || a - b);
      h += '<ul class="opw-llist">' + idx.map(k => {
        const l = ln[k], kd = WS_KINDS.some(a => a[0] === l.k) ? l.k : 'etc';
        if (_cur.wsEdit === k) return '<li class="opw-l is-edit"><input type="text" class="opw-ren" data-k="' + k + '" maxlength="60" value="' + esc(l.t || '') + '" placeholder="' + esc(hostOf(l.u)) + '" aria-label="リンクの名前"><button type="button" class="opm-btn opm-btn-pri opw-sm" data-opm="wsrensave" data-k="' + k + '">保存</button></li>';
        return '<li class="opw-l"><span class="opw-kd is-' + kd + '">' + esc(wsKindLbl(kd)) + '</span><a class="opw-a" href="' + esc(l.u) + '" target="_blank" rel="noopener noreferrer" title="' + esc(l.u) + '">' + esc(l.t || hostOf(l.u)) + ' ↗</a>' +
          '<small class="opw-host">' + (l.src === 'mail' ? '<span class="opw-ml-from" title="' + esc((l.mf ? nameOf(l.mf) + ' の' : '') + 'メールで共有されたリンク') + '">✉ メールから</span>' + (l.t ? ' ・ ' : '') : '') + esc(l.t ? hostOf(l.u) : '') + '</small>' + wsBmBtnHtml(l.u, l.t || '', ro) +
          (ro ? '' : '<select class="opw-kd-sel" data-k="' + k + '" aria-label="種類を変える">' + WS_KINDS.map(a => '<option value="' + a[0] + '"' + (a[0] === kd ? ' selected' : '') + '>' + a[1] + '</option>').join('') + '</select>' +
            '<button type="button" class="opw-x" data-opm="wsren" data-k="' + k + '" aria-label="名前を変える" title="名前を変える">✎</button>' +
            '<button type="button" class="opw-x" data-opm="wslndel" data-k="' + k + '" aria-label="このリンクを外す" title="外す">✕</button>') + '</li>';
      }).join('') + '</ul>';
    } else if (!_cur.wsAdd) h += '<p class="opw-none">' + (ro ? 'リンクはまだありません。' : '［＋ リンクを貼る］で、船会社のブッキング画面や共有エクセルの場所を置いておけます。') + '</p>';
    h += wsMlHtml(ro);
    h += '</section>';
    // ③ 船会社のページ（自動）
    h += '<section class="opw-sec opw-auto" aria-label="船会社のページ"><div class="opw-h"><h4>🚢 船会社のページ<small>手がかり（番号・本船名・船会社）から自動で並べます</small></h4></div>' + wsTrkHtml() + '</section>';
    // ④ 作業カードのもの
    h += '<section class="opw-sec" aria-label="作業カードに付けたもの"><div class="opw-h"><h4>🗂 作業カードに付けたもの<small>' + (j && j.kind === 'regular' ? 'この便の' : '') + '作業ごとのリンク・添付（見るだけ）</small></h4></div>' + wsStepItemsHtml() + '</section>';
    return h + '</div>';
  }
  // ワークスペース（リンク・ファイル）は 📇 案件の情報のタブの右の列（Design 63）
  function wsLoadForInfo() {
    if (!_cur) return;
    if (WSF.target !== wsTarget() && !WSF.loading) { WSF.target = ''; WSF.list = []; wsLoadFiles(); }
    if (!WSM.loading) wsMlLoad();
    if (FILES.target !== curTarget() && !FILES.loading) loadFiles();
  }
  function wsOpen(on) {
    if (!_cur || on === false) return;
    setTab('info');
  }
  // 進行管理の一覧の札「🧰 N」：ワークスペースのファイルの数（名前でまとめた数）を、ログイン中に 1 回まとめて読む（5 分ごとまで）
  const WSC = { map: new Map(), at: 0, loading: false };
  async function wsCountLoad(force) {
    const c = client(); if (!c || WSC.loading || (!force && Date.now() - WSC.at < 300000)) return;
    if (readOnlyFiles()) return;
    WSC.loading = true;
    try {
      const { data, error } = await c.from('ops_files').select('target,file_name').eq('step_id', 'ws').limit(5000);
      if (!error) {
        const m = new Map(), seen = new Set();
        (data || []).forEach(r => { const k = r.target + '|' + wsNameKey(r.file_name); if (seen.has(k)) return; seen.add(k); m.set(r.target, (m.get(r.target) || 0) + 1); });
        WSC.map = m;
      }
      WSC.at = Date.now();
    } catch (e) { /* 何もしない */ }
    WSC.loading = false;
    renderTab();
  }
  // 進行管理の一覧・週の札「💬 N」：案件のチャット（メール・チャット）の数を、まとめて 1 回読む（2 分ごとまで・2026-12 入り口を分かりやすく）
  const CHC = { map: new Map(), at: 0, loading: false, missing: false };
  async function chatCountLoad(force) {
    const c = client(); if (!c || CHC.loading || CHC.missing || (!force && Date.now() - CHC.at < 120000)) return;
    CHC.loading = true;
    try {
      if (window.OpsRally) window.OpsRally.load(force);
      const { data, error } = await c.from('ops_chat').select('target').limit(10000);
      if (error) { if (isMissingRel(error)) CHC.missing = true; }
      else { const m = new Map(); (data || []).forEach(r => { if (r && r.target) m.set(r.target, (m.get(r.target) || 0) + 1); }); CHC.map = m; }
      CHC.at = Date.now();
    } catch (e) { /* 何もしない */ }
    CHC.loading = false;
    if (CHC.map.size) renderTab();
  }
  // 🔁 メールのラリー数（ops-rally.js・2026-12 案件の重みの目安）：チャットの数と一緒に読み、読み終わったら描き直す
  const rallyHtml = x => (window.OpsRally && x && x.key ? window.OpsRally.chipHtml(x.key) : '');
  { let tm = null; document.addEventListener('opsrally', () => { clearTimeout(tm); tm = setTimeout(() => { const a = document.activeElement; if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.closest && a.closest('#tab-ops')) return; renderTab(true); }, 200); }); }
  const chatN = x => (x && x.key && CHC.map.get(x.key)) || 0;
  // 一覧の行：押すとチャットの画面がすぐ開く札（メールもチャットも無い案件には出さない）
  // 📝 書きかけのメールの下書きがある案件（ops-mail-drafts.js・ほかの端末で書いたものも・2026-12）
  const draftHas = t => !!t && !!window.OpsMailDrafts && window.OpsMailDrafts.has(t);
  function chatChipHtml(x) {
    const n = chatN(x), dr = draftHas(x && x.key); if (!n && !dr) return '';
    return '<button type="button" class="opt-chat' + (dr ? ' has-draft' : '') + '" data-omc="open" data-t="' + esc(x.key) + '" data-title="' + esc((x.title || '') + (portsText(x) ? ' ・ ⚓ ' + portsText(x) : '')) + '" title="この案件のメールとチャットを開く' + (n ? '（' + n + ' 件）' : '') + (dr ? '・書きかけのメールの下書きがあります' : '') + '">💬 チャット' + (n ? ' ' + n : '') + (dr ? '<span class="opt-chat-dr">📝 下書き</span>' : '') + '</button>' + rallyHtml(x);
  }
  { let tm = null; document.addEventListener('opsmaildrafts', () => { clearTimeout(tm); tm = setTimeout(() => { const a = document.activeElement; if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.closest && a.closest('#tab-ops')) return; renderTab(true); }, 400); }); }
  window.opsChatCountReload = () => chatCountLoad(true);   // 試験・新しいメールのあと
  // 一覧の行の札：案件＝保存したリンクの数＋ファイル、見積なしの進行＝data.ws のリンク＋ファイル
  function wsChipHtml(x) {
    let nl = 0, t = '';
    if (x.src === 'quote') { const sv = savedOf(x.r); nl = sv && sv.ws && Array.isArray(sv.ws.ln) ? sv.ws.ln.length : 0; t = 'q:' + x.id; }
    else if (x.job) { nl = x.job.data && x.job.data.ws && Array.isArray(x.job.data.ws.ln) ? x.job.data.ws.ln.length : 0; t = 'j:' + x.job.id; }
    const n = nl + (WSC.map.get(t) || 0);
    return n ? '<button type="button" class="opt-ws" data-opt="ws" data-id="' + esc(encodeURIComponent(x.src === 'quote' ? x.id : x.job.id)) + '" data-src="' + esc(x.src) + '" title="ワークスペース（ファイル・リンク）を開く">🧰 ' + n + '</button>' : '';
  }
  const FILE_ICON = f => /^image\//.test(f.mime_type || '') ? '🖼' : /pdf/i.test(f.mime_type || f.file_name) ? '📄' : /sheet|excel|\.xlsx?$|\.csv$/i.test((f.mime_type || '') + f.file_name) ? '📊' : /word|\.docx?$/i.test((f.mime_type || '') + f.file_name) ? '📝' : '📎';
  const members = () => { try { return typeof window.cloudTeamMembers === 'function' ? window.cloudTeamMembers() : []; } catch (e) { return []; } };
  function stepBadges(x, st) {
    const b = [], k = kindOf(x);
    if (k === 'extc') b.push('<span class="opm-b opm-b-ext" title="お客様がする作業（こちらは確認するだけ）">🙋 お客様の作業</span>');
    else if (k === 'exts') b.push('<span class="opm-b opm-b-ext" title="サブコンがする作業（こちらは確認するだけ）">🤝 サブコンの作業' + (x.sv ? '：' + esc(x.sv) : '') + '</span>');
    else if (k === 'irr') b.push('<span class="opm-b opm-b-irr" title="' + esc('予定外に発生した作業' + (x.ir ? '：' + x.ir : '')) + '">⚠ イレギュラー</span>');
    if (x.core) b.push(x.d ? '<span class="opm-b opm-b-core is-done" title="コアポイント（済み）">🏐 コアポイント</span>'
      : '<span class="opm-b opm-b-core" title="コアポイント：済むまで、それより後の作業はすべて止まります">🏐 ボールは相手側：' + esc(ballOf(x, curCustomer())) + '</span>');
    { const cb = blockedBy(st, x); if (cb) b.push('<span class="opm-b opm-b-blk" title="' + esc((cb.gate ? 'チェックポイント「' : 'コアポイント「') + cb.l + '」が済むまで止まっています') + '">⛔ 止まっています：「' + esc(stripLeg(cb.l)) + '」待ち</span>'); }
    if (x.who) b.push('<span class="opm-b opm-b-who" title="担当">👤 ' + esc(nameOf(x.who)) + '</span>');
    if (x.ai) b.push(aiTagHtml('s', x));
    if (x.aiw) b.push(aiwTagHtml('s', x));
    { const w = waitingOn(st, x); if (w.length) b.push('<span class="opm-b opm-b-pre" title="' + esc('前の作業が済んでから：' + w.map(p => p.l).join('、')) + '">⛓ 待ち：' + esc(w.map(p => stripLeg(p.l)).join('・')) + '</span>'); }
    if (!x.d && x.w === 'doing') b.push('<span class="opm-b opm-b-doing">作業中</span>');
    if (!x.d && x.w === 'wait') b.push('<span class="opm-b opm-b-wait" title="返事待ち">⏳ 返事待ち' + (x.wn ? '：' + esc(x.wn) : '') + '</span>');
    const dl = x.dk ? dlOf(st).find(d => d.id === x.dk) : null;
    if (dl) { const diff = dlDiff(x, dl);
      b.push('<span class="opm-b opm-b-dl is-' + dlState(st, dl) + (diff ? ' is-diff' : '') + '" title="' + (diff ? 'つないだチェックポイントと、この作業の期限の日付が違います（作業カードでそろえられます）' : 'つないだチェックポイント') + '">📅 ' + esc(stripLeg(dlLabel(st, dl))) + (dl.d ? ' ' + md(dl.d) : '') + (diff ? ' ⚠ 期限と違う' : '') + '</span>'); }
    const n = notesOf(x).length; if (n) b.push('<span class="opm-b" title="やりとり・記録">💬 ' + n + '</span>');
    const nl = linksOf(x).length; if (nl) b.push('<span class="opm-b" title="リンク">🔗 ' + nl + '</span>');
    const nf = filesOf(x).length; if (nf) b.push('<span class="opm-b" title="添付ファイル">📎 ' + nf + '</span>');
    if (hasGuide(x)) b.push('<span class="opm-b" title="手順メモがあります">📖</span>');
    return b.length ? '<span class="opm-badges">' + b.join('') + '</span>' : '';
  }
  // 作業カード（Design 60 案A・2026-12）：① この案件で（チップ）→ ② この作業のやり方（手順書になる部分・共有）→ ③ この案件の記録（畳む）
  const SCOPE_TAG = (scope, nm) => {
    const cut = v => { v = String(v || ''); return v.length > 10 ? v.slice(0, 10) + '…' : v; };
    if (scope === 'all') return '<span class="opc-tag is-all">チーム共通</span>';
    if (scope === 'c') return '<span class="opc-tag is-c">' + esc(cut(nm || 'お客様')) + 'だけ</span>';
    if (scope === 's') return '<span class="opc-tag is-s">' + esc(cut(nm || 'サブコン')) + 'だけ</span>';
    return '<span class="opc-tag is-case">この案件だけ</span>';
  };
  const HOW_KINDS = [['', '手順'], ['p', '使うページ'], ['n', '注意点']];
  const scopeBtnLabel = (x, sc) => sc === 'all' ? 'チーム共通' : sc === 'k' ? 'この案件だけ' : sc === 'c' ? esc(guideScopeName(x, 'c') || 'お客様') + 'だけ' : esc(guideScopeName(x, 's') || 'サブコン') + 'だけ';
  const scopeOffTitle = sc => sc === 'c' ? 'この進行にお客様が入っていません' : sc === 'k' ? 'この案件はまだ保存されていません' : '相手を入れると選べます';
  // 書くときに最初に選んでおく範囲：この案件だけ（ほかの案件に勝手に出ない）。案件が無いときはチーム共通
  const defScope = x => (guideKeyFor(x, 'k', '') ? 'k' : 'all');
  // 「使うページ」の 1 行＝「名前 URL」（URL だけでもよい）
  function pageItems(body) {
    return String(body || '').split(/\n+/).map(l => {
      const m = l.match(/https?:\/\/[^\s<>"']+/); if (!m) return null;
      const u = typeof window.SharedFmt === 'object' && window.SharedFmt && window.SharedFmt.httpUrl ? window.SharedFmt.httpUrl(m[0]) : m[0];
      if (!u) return null;
      const t = l.replace(m[0], '').replace(/[\s:：|｜\-–—]+$/, '').replace(/^[\s・\-*]+/, '').trim();
      return { u, t: t || hostOf(u) };
    }).filter(Boolean);
  }
  function howBodyHtml(kind, body) {
    if (kind === 'p') { const ps = pageItems(body); return ps.length ? '<div class="opc-pages">' + ps.map(p => '<a class="opc-page" href="' + esc(p.u) + '" target="_blank" rel="noopener noreferrer" title="' + esc(p.u) + '">🔗 ' + esc(p.t) + '</a>').join('') + '</div>' : '<div class="opc-guide">' + linkify(body) + '</div>'; }
    if (kind === 'n') return '<div class="opc-note-b">' + linkify(body) + '</div>';
    return '<div class="opc-guide">' + linkify(body) + '</div>';
  }
  function chipHtml(c, i, open, label, opt) {
    opt = opt || {};
    return '<button type="button" class="opc-chip' + (opt.empty ? ' is-empty' : '') + (opt.tone ? ' is-' + opt.tone : '') + (open === c ? ' is-open' : '') + '" data-opm="chip" data-c="' + c + '" data-i="' + i + '" aria-expanded="' + (open === c) + '">' + label + '</button>';
  }
  function cardHtml(x, i, st, ro) {
    const logged = typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn();
    const dis = ro ? ' disabled' : '';
    const k = kindOf(x), open = _cur.chip && _cur.chip.id === x.id ? _cur.chip.c : '';
    const ka = KINDS.find(a => a[0] === k) || KINDS[0];
    const cust = curCustomer(), svNm = guideScopeName(x, 's');
    // Design 61 段階 3：右からの引き出し（560px）。見出し → いまの状態 → この案件での設定（表）→ やり方 → 記録 → 下に固定の［✓ この作業を済みにする］
    let h = '<div class="opm-card" data-step="' + esc(x.id) + '">';
    h += '<div class="opc-head opm-dr-head"><button type="button" class="opm-dr-back" data-opm="card" data-id="' + esc(x.id) + '" aria-label="作業の一覧へ戻る">‹</button>' +
      '<div class="opc-head-t">' + (ro ? '<b>' + esc(x.l) + '</b>' : '<button type="button" class="opc-name-b" data-opm="cardrename" data-i="' + i + '" title="押すと作業の名前をここで直せます"><b>' + esc(x.l) + '</b><span class="opc-name-ic" aria-hidden="true">✎</span></button>') + '<small>作業 ' + (i + 1) + ' / ' + st.s.length + (cust ? ' ・ ' + esc(cust) : '') + '</small></div>' +
      (ro ? '' : '<button type="button" class="opm-btn opc-dup" data-opm="dup" data-i="' + i + '">📋 複製</button>') +
      '<button type="button" class="opm-x opc-close" data-opm="card" data-id="' + esc(x.id) + '" aria-label="作業カードを閉じる">✕</button></div>';
    h += '<div class="opm-dr-body">';
    const ms = members(); if (x.who && ms.indexOf(x.who) < 0) ms.push(x.who);
    const dls = dlOf(st).filter(d => (d.g || 0) === (String(st.tpl || '').split('+').length > 1 ? legOf(x.l) : 0));
    const dlx = x.dk ? dlOf(st).find(d => d.id === x.dk) : null;
    const pre = preSteps(st, x), suc = sucSteps(st, x);
    const PN = {}, pn0 = c => PN[c] || '';
    const pnl = (c, inner) => (PN[c] = '<div class="opc-pnl" data-c="' + c + '"' + (open === c ? '' : ' hidden') + '>' + inner + '</div>');
    let pn = '';
    pn += pnl('kind', '<div class="opc-row"><span class="opc-l">種類</span><span class="opc-seg opc-kind" role="group" aria-label="作業の種類">' + KINDS.map(a => '<button type="button" data-opm="kind" data-i="' + i + '" data-v="' + a[0] + '" aria-pressed="' + (k === a[0]) + '"' + dis + '>' + (a[2] ? a[2] + ' ' : '') + a[1] + '</button>').join('') + '</span>' +
      (k === 'extc' || k === 'exts' ? '<small class="opc-hint">' + (k === 'extc' ? 'お客様' : 'サブコン') + 'がする作業です。こちらは済んだかを確認してチェックします</small>' : '') + '</div>');
    if (!x.d) pn += pnl('state', '<div class="opc-row"><span class="opc-l">状態</span><span class="opc-seg" role="group" aria-label="状態">' + WSTATE.map(w => '<button type="button" data-opm="wstate" data-i="' + i + '" data-v="' + w[0] + '" aria-pressed="' + ((x.w || '') === w[0]) + '"' + dis + '>' + w[1] + '</button>').join('') + '</span></div>' +
      (x.w === 'wait' ? '<div class="opc-row"><span class="opc-l">待っている相手</span><input type="text" class="opc-wn" data-i="' + i + '" maxlength="80" value="' + esc(x.wn || '') + '" placeholder="例）お客様（INV の確認）"' + dis + '></div>' : ''));
    pn += pnl('core', '<div class="opc-row"><span class="opc-l">コアポイント</span><span class="opc-seg" role="group" aria-label="コアポイント">' +
        '<button type="button" data-opm="core" data-i="' + i + '" data-v="1" aria-pressed="' + !!x.core + '"' + dis + '>🏐 コアポイントにする</button>' +
        '<button type="button" data-opm="core" data-i="' + i + '" data-v="0" aria-pressed="' + !x.core + '"' + dis + '>ふつうの作業</button></span>' +
        '<small class="opc-hint">コアポイントは「相手の返事・作業が済まないと先へ進めない」作業です。チェックが入るまで、それより後の作業はすべて止まり、「ボールは相手側」とチームに表示されます</small></div>' +
      (x.core ? '<div class="opc-row"><span class="opc-l">ボールを持っている相手</span><input type="text" class="opc-bn" data-i="' + i + '" maxlength="80" value="' + esc(x.bn || '') + '" placeholder="' + esc('例）' + ballOf(Object.assign({}, x, { bn: '' }), cust) + '（INV の確認）') + '"' + dis + '>' +
        '<small class="opc-hint">空なら作業の種類・相手から決めます</small></div>' : ''));
    pn += pnl('who', '<div class="opc-row"><span class="opc-l">担当</span><select class="opc-who" data-i="' + i + '"' + dis + '><option value="">（決めていない）</option>' +
      ms.map(e => '<option value="' + esc(e) + '"' + (x.who === e ? ' selected' : '') + '>' + esc(nameOf(e)) + '</option>').join('') + '</select>' +
      (!ro && x.who !== me() ? '<button type="button" class="opm-link" data-opm="whome" data-i="' + i + '">自分にする</button>' : '') + '</div>');
    pn += pnl('due', '<div class="opc-row"><span class="opc-l">期限</span>' + (x.d ? '<span class="opm-dash">—（済み）</span>' : '<input type="date" class="opc-due" data-i="' + i + '" value="' + esc(x.due || '') + '" aria-label="' + esc(x.l) + 'の期限"' + dis + '>' +
        (x.due && !ro ? '<button type="button" class="opm-link opc-due-x" data-opm="dueclear" data-i="' + i + '" title="期限を消して「未定」に戻します">✕ 期限を消す</button>' : '')) + '</div>' +
      '<div class="opc-row"><span class="opc-l">チェックポイント</span>' + (x.dk ? '<span class="opc-seg opc-dkp" role="group" aria-label="チェックポイントの前か後か">' +
        [['before', '前（〜までに）'], ['after', '後（〜のあとで）']].map(v => '<button type="button" data-opm="dkp" data-i="' + i + '" data-v="' + v[0] + '" aria-pressed="' + ((v[0] === 'after') === isAft(x)) + '"' + dis + '>' + v[1] + '</button>').join('') + '</span>' : '') +
      '<select class="opc-dk" data-i="' + i + '"' + dis + '><option value="">（つながない）</option>' +
      dls.map(d => '<option value="' + esc(d.id) + '"' + (x.dk === d.id ? ' selected' : '') + '>' + esc(dlLabel(st, d)) + (d.d ? '（' + md(d.d) + '）' : '') + '</option>').join('') + '</select>' +
      '<small class="opc-hint">' + (isAft(x) ? '後：チェックポイントを通ってからする作業です（例：搬入日のあとに入庫票を入手）。通るまで止まります' : '前：チェックポイントまでに済ませる作業です。つなぐと、チェックポイントの日付とこの作業の期限が同じになり、前の作業が全部済むと通過になります') + '</small></div>');
    pn += pnl('pre', preHtml(x, i, st, ro, 'pre'));
    pn += pnl('suc', preHtml(x, i, st, ro, 'suc'));
    pn += pnl('sv', '<div class="opc-row"><span class="opc-l">相手（サブコン）</span><input type="text" class="opc-sv" data-i="' + i + '" maxlength="80" list="opcSvList" value="' + esc(x.sv || '') + '" placeholder="例）○○運送（この作業でやりとりする会社）"' + dis + '>' +
      '<datalist id="opcSvList">' + svCandidates().map(v => '<option value="' + esc(v) + '"></option>').join('') + '</datalist>' +
      '<small class="opc-hint">入れると、そのサブコンだけのやり方を書けます</small></div>');
    // ① いまの状態：［未着手｜作業中｜返事待ち］（済みのときは済んだ日時）＋ボールの 1 行
    h += '<section class="opc-case"><h5 class="opc-sub">いまの状態</h5>';
    if (x.d) h += '<div class="opc-done-st">✅ 済み' + (x.at ? ' <small>' + esc(whenText(x.at)) + (x.by ? ' ' + esc(nameOf(x.by)) : '') + '</small>' : '') + '</div>';
    else {
      h += '<div class="opc-wseg" role="group" aria-label="いまの状態">' + WSTATE.map(w => '<button type="button" data-opm="wstate" data-i="' + i + '" data-v="' + w[0] + '" aria-pressed="' + ((x.w || '') === w[0]) + '"' + dis + '>' + w[1] + '</button>').join('') + '</div>';
      if (x.w === 'wait') h += '<label class="opc-wait-r"><span>相手：</span><input type="text" class="opc-wn" data-i="' + i + '" maxlength="80" value="' + esc(x.wn || '') + '" placeholder="例）お客様（INV の確認）"' + dis + '></label>';
    }
    h += x.core ? '<div class="opc-ballr"><span>🏐 コアポイント ・ ' + (x.d ? '済み' : 'ボールは <b>' + esc(ballOf(x, cust)) + '</b> 側') + '</span>' + chipHtml('core', i, open, '変える', { tone: 'core' }) + '</div>'
      : '';   // ⛩ チェックポイントに置き換えた（2026-12）：新しくコアポイントは付けない
    h += pn0('core');
    // ② この案件での設定：左に名前・右に値の表（押すとその行だけ直せる）
    const row = (c, lbl, val, empty, extra) => '<div class="opc-tr' + (open === c ? ' is-open' : '') + '"><span class="opc-tl">' + lbl + '</span>' +
      chipHtml(c, i, open, '<span class="opc-tv-t">' + val + '</span><span class="opc-tv-ic" aria-hidden="true">' + (empty ? '＋' : open === c ? '▴' : '✎') + '</span>', { empty }) + (extra || '') + '</div>' + pn0(c);
    let sync = '';
    if (dlx && dlDiff(x, dlx)) sync = '<span class="opc-dlsync"><span class="opc-dlw" title="つないだチェックポイントと、この作業の期限の日付が違います">⚠ ' + esc(stripLeg(dlLabel(st, dlx))) + 'は ' + (dlx.d ? md(dlx.d) : '未定') + '</span>' +
      (ro ? '' : '<span class="opc-sync-w"><button type="button" class="opm-link" data-opm="menu" aria-haspopup="menu" aria-expanded="false">そろえる ▾</button><div class="opm-menu" role="menu" hidden>' +
        '<button type="button" role="menuitem" data-opm="dlsync" data-i="' + i + '" data-v="dl">チェックポイントの日付（' + (dlx.d ? md(dlx.d) : 'なし') + '）にそろえる</button>' +
        '<button type="button" role="menuitem" data-opm="dlsync" data-i="' + i + '" data-v="step">作業の期限（' + (x.due ? md(x.due) : 'なし') + '）にそろえる</button></div></span>') + '</span>';
    h += '<h5 class="opc-sub">この案件での設定</h5><div class="opc-tbl">' +
      row('who', '担当', x.who ? '👤 ' + esc(nameOf(x.who)) : '担当を決める', !x.who) +
      row('due', '期限', x.d ? '—（済み）' : (x.due ? md(x.due) + '（' + relText(x.due, todayStr()) + '）' : '未定') + (dlx ? ' <small>⛳ ' + esc(stripLeg(dlLabel(st, dlx))) + (isAft(x) ? 'のあとで' : 'までに') + '</small>' : ''), !x.due && !dlx, sync) +
      row('pre', '前の作業', pre.length ? pre.map(y => esc(stripLeg(y.l)) + (y.d ? ' ✓' : '')).join('、') : 'なし', !pre.length) +
      row('suc', '後の作業', suc.length > 2 ? suc.length + ' 件（' + esc(stripLeg(suc[0].l)) + ' ほか）' : suc.length ? suc.map(y => esc(stripLeg(y.l))).join('、') : 'なし', !suc.length) +
      row('sv', '相手', x.sv ? '🤝 ' + esc(x.sv) : 'なし', !x.sv) +
      row('kind', '種類', (ka[2] ? ka[2] + ' ' : '') + esc(ka[1]), false) + '</div>';
    if (k === 'irr') h += '<div class="opc-row opc-irr"><span class="opc-l">何が起きたか</span><textarea class="opc-ir" data-i="' + i + '" rows="2" maxlength="400" placeholder="例）本船の遅延で CY カットが変更になり、搬入をやり直した"' + dis + '>' + esc(x.ir || '') + '</textarea>' +
      (x.ia ? '<small class="opc-hint">追加：' + esc(whenText(x.ia)) + '</small>' : '') + '</div>';
    h += '</section>';
    // スマホだけ：［📖 やり方｜🗂 記録 N］のタブ（開いたときは「やり方」）
    const ctab = (_cur.ctab && _cur.ctab[x.id]) || 'how';
    const nRec = (NOTES.missing ? 0 : notesOf(x).length) + (FILES.missing ? 0 : filesOf(x).length) + linksOf(x).length + (k === 'irr' ? 1 : 0);
    h += '<div class="opc-tabs" role="tablist"><button type="button" role="tab" data-opm="ctab" data-id="' + esc(x.id) + '" data-v="how" aria-selected="' + (ctab === 'how') + '">📖 やり方</button><button type="button" role="tab" data-opm="ctab" data-id="' + esc(x.id) + '" data-v="rec" aria-selected="' + (ctab === 'rec') + '">🗂 記録 ' + nRec + '</button></div>';
    // ② この作業のやり方（手順書になる部分・共有）
    h += '<section class="opc-how' + (ctab === 'how' ? ' is-tab' : '') + '"><div class="opc-how-h"><h5>📖 この作業のやり方</h5><small>手順書になる部分 ・ 札の範囲（この案件・お客様・サブコン・チーム共通）の案件に出ます</small></div><div class="opc-how-b">';
    if (GUIDE.missing) h += '<p class="opc-miss">やり方を共有するには、管理者が Supabase で <code>docs/sql/ops-cards.sql</code> を実行してください。</p>';
    else {
      let any = false;
      HOW_KINDS.forEach(kd => GSCOPES.forEach(sc => {
        const scope = sc[0], key = guideKeyFor(x, scope, kd[0]), g = key ? GUIDE.map.get(key) : null;
        const editing = _cur.gedit === x.id + '|' + scope + '|' + kd[0];
        if (!(g && g.body) && !editing) return;
        any = true;
        const nm = guideScopeName(x, scope), from = (x.pm || []).find(p => p.key === key && Date.now() - Date.parse(p.at) < 7 * 864e5);
        h += '<div class="opc-gs opc-gs-' + scope + ' opc-gk-' + (kd[0] || 'g') + (g && g.body ? ' has-body' : '') + '" data-scope="' + scope + '" data-kind="' + kd[0] + '"><div class="opc-gs-h">' + SCOPE_TAG(scope, nm) + '<b>' + kd[1] + '</b>' +
          (from ? '<span class="opc-from">' + (from.t === 'note' ? '💬 やりとり' : from.t === 'link' ? '🔗 リンク' : '⚠ イレギュラー') + 'から入れました</span>' : '') +
          (scope === 'all' && !editing ? '<small class="opc-gs-all">「' + esc(stripLeg(x.l)) + '」の全案件に出ます</small>' : '') +
          (scope === 'k' && !editing ? '<small class="opc-gs-all">' + (isRegularCur() ? 'この取引のどの便にも出ます' : 'この案件だけに出ます') + '</small>' : '') +
          (scope === 'k' && !editing && logged && g && g.body ? '<button type="button" class="opm-link opc-gs-up" data-opm="gup" data-i="' + i + '" data-k="' + kd[0] + '" title="' + (guideKeyFor(x, 'c', kd[0]) ? 'お客様「' + esc(guideScopeName(x, 'c')) + '」のほかの案件にも出すようにします' : 'チーム共通にして、同じ名前の作業すべてに出します') + '">↑ ' + (guideKeyFor(x, 'c', kd[0]) ? esc(guideScopeName(x, 'c')) + 'のやり方にする' : 'チーム共通にする') + '</button>' : '') +
          (!editing && logged ? '<button type="button" class="opm-link opc-gs-ed" data-opm="gedit" data-id="' + esc(x.id) + '" data-s="' + scope + '" data-k="' + kd[0] + '">✎ 直す</button><button type="button" class="opm-link opc-gs-del" data-opm="gdel" data-i="' + i + '" data-s="' + scope + '" data-k="' + kd[0] + '" title="' + (scope === 'k' ? 'このやり方を消します（この案件から消えます）' : 'このやり方を消します（同じ名前の作業すべてから消えます）') + '">🗑 消す</button>' : '') + '</div>';
        if (editing) {
          const pre = _cur.gpre ? (g && g.body ? g.body + '\n' : '') + _cur.gpre : (g ? g.body : '');
          if (_cur.gnew) h += '<div class="opc-gscope" role="group" aria-label="出す範囲">' + GSCOPES.map(s2 => { const ok = !!guideKeyFor(x, s2[0], kd[0]); return '<button type="button" class="opc-gsc" data-opm="gscope" data-i="' + i + '" data-s="' + s2[0] + '" aria-pressed="' + (s2[0] === scope) + '"' + (ok ? '' : ' disabled title="' + scopeOffTitle(s2[0]) + '"') + '>' + scopeBtnLabel(x, s2[0]) + '</button>'; }).join('') + '</div>';
          h += '<textarea class="opc-g-in" rows="5" maxlength="4000" placeholder="' + (kd[0] === 'p' ? '1 行に 1 つ：名前 と URL（例：ONE ブッキング https://…）' : kd[0] === 'n' ? '例）金曜の午後の依頼は月曜扱い。木曜までに送る。' : '例）&#10;1. 船会社の Web で予約&#10;2. ブッキング番号を手がかりへ') + '">' + esc(pre) + '</textarea>' +
            '<div class="opc-acts">' + (g && g.body && !_cur.gnew ? '<button type="button" class="opm-link opc-gs-del" data-opm="gdel" data-i="' + i + '" data-s="' + scope + '" data-k="' + kd[0] + '">🗑 消す</button>' : '') + '<button type="button" class="opm-link" data-opm="gcancel">やめる</button><button type="button" class="opm-btn opm-btn-pri" data-opm="gsave" data-i="' + i + '" data-s="' + scope + '" data-k="' + kd[0] + '">保存</button></div>';
        } else h += howBodyHtml(kd[0], g.body) + '<small class="opc-meta">最後に直した人：' + esc(nameOf(g.updated_by)) + (g.updated_at ? '（' + esc(whenText(g.updated_at)) + '）' : '') + '</small>';
        h += '</div>';
      }));
      // 📎 書類の見本（範囲ごと）
      if (!FILES.missing) GSCOPES.forEach(sc => {
        const t = sampleTarget(x, sc[0]), fl = samplesAt(t); if (!fl.length) return;
        any = true;
        const nm = guideScopeName(x, sc[0]), from = (x.pm || []).find(p => p.key === t && Date.now() - Date.parse(p.at) < 7 * 864e5);
        h += '<div class="opc-gs opc-gs-' + sc[0] + ' opc-gk-f has-body" data-scope="' + sc[0] + '" data-kind="f"><div class="opc-gs-h">' + SCOPE_TAG(sc[0], nm) + '<b>書類の見本</b>' + (from ? '<span class="opc-from">📎 添付から入れました</span>' : '') + '</div><ul class="opc-files-list opc-samples">' +
          fl.map(f => '<li><button type="button" class="opc-f-name" data-opm="fopen" data-id="' + esc(f.id) + '" title="開く（新しいタブ）">' + FILE_ICON(f) + ' ' + esc(f.file_name) + '</button><small>' + fmtSize(+f.file_size) + '・' + esc(nameOf(f.uploaded_by)) + '</small>' +
            '<button type="button" class="opc-f-btn" data-opm="fdl" data-id="' + esc(f.id) + '" title="ダウンロード" aria-label="' + esc(f.file_name) + ' をダウンロード">⬇</button>' +
            (canDelFile(f) ? '<button type="button" class="opc-f-btn" data-opm="fdel" data-id="' + esc(f.id) + '" title="消す（置いた本人と管理者）" aria-label="' + esc(f.file_name) + ' を消す">✕</button>' : '') + '</li>').join('') + '</ul></div>';
      });
      const sa = _cur.sampleAdd && _cur.sampleAdd.id === x.id ? _cur.sampleAdd : null;
      if (sa && logged) {
        const srcF = sa.from ? FILES.list.find(f => f.id === sa.from) : null;
        h += '<div class="opc-gs opc-gk-f opc-sample-add"><div class="opc-gs-h"><b>書類の見本を置く</b>' + (srcF ? '<small>この案件の添付「' + esc(srcF.file_name) + '」を写します（元の添付も残ります）</small>' : '') + '</div>' +
          '<div class="opc-gscope" role="group" aria-label="出す範囲">' + GSCOPES.map(s2 => { const ok = !!sampleTarget(x, s2[0]); return '<button type="button" class="opc-gsc" data-opm="sscope" data-s="' + s2[0] + '" aria-pressed="' + ((sa.scope || 'all') === s2[0]) + '"' + (ok ? '' : ' disabled title="' + scopeOffTitle(s2[0]) + '"') + '>' + scopeBtnLabel(x, s2[0]) + '</button>'; }).join('') + '</div>' +
          (srcF ? '<div class="opc-acts"><button type="button" class="opm-link" data-opm="scancel">やめる</button><button type="button" class="opm-btn opm-btn-pri" data-opm="scopy" data-i="' + i + '">写す</button></div>'
            : '<label class="opc-f-drop"><input type="file" class="opc-sample-in" data-i="' + i + '" multiple hidden>＋ 見本にするファイルを選ぶ</label><div class="opc-acts"><button type="button" class="opm-link" data-opm="scancel">やめる</button></div>') + '</div>';
      }
      if (!any) h += '<p class="opc-empty opc-how-empty">まだやり方がありません。書いておくと次の案件から出ます。</p>';
      if (logged) h += '<div class="opc-how-add">' + HOW_KINDS.map(kd => '<button type="button" class="opm-link" data-opm="gadd" data-i="' + i + '" data-k="' + kd[0] + '">＋ ' + kd[1] + '</button>').join('') +
        (FILES.missing ? '' : '<button type="button" class="opm-link" data-opm="sadd" data-i="' + i + '">＋ 書類の見本</button>') +
        '<small>書くときに「この案件だけ」「' + esc(cust || 'お客様') + 'だけ」「' + esc(svNm || '相手') + 'だけ」「チーム共通」から選べます</small></div>';
    }
    h += '</div></section>';
    // ③ この案件の記録（畳む）
    const ns = NOTES.missing ? [] : notesOf(x), fs = FILES.missing ? [] : filesOf(x), ln = linksOf(x);
    const recOpen = !!(_cur.rec && _cur.rec[x.id]);
    const pmHas = s => (x.pm || []).some(p => p.s === s);
    const promo = (src, id, txt) => ro || !logged || GUIDE.missing ? '' : pmHas(src + ':' + id)
      ? '<span class="opc-promo is-done">✓ 手順に入れた</span>'
      : '<button type="button" class="opc-promo" data-opm="promote" data-i="' + i + '" data-t="' + src + '" data-id="' + esc(id) + '">📖 手順に入れる</button>';
    h += '<section class="opc-rec' + (recOpen ? ' is-open' : '') + (ctab === 'rec' ? ' is-tab' : '') + '"><div class="opc-rec-h"><button type="button" class="opc-rec-tog" data-opm="rec" data-id="' + esc(x.id) + '" aria-expanded="' + recOpen + '">' + (recOpen ? '▾' : '▸') + ' 🗂 この案件の記録</button>' + SCOPE_TAG('case') +
      '<small class="opc-rec-sum">💬 やりとり ' + ns.length + ' ・ 📎 添付 ' + fs.length + ' ・ 🔗 リンク ' + ln.length + ' ・ ⚠ イレギュラー ' + (k === 'irr' ? 1 : 0) + '</small>' +
      (logged && !NOTES.missing ? '<button type="button" class="opm-btn opc-rec-write" data-opm="recwrite" data-i="' + i + '" data-id="' + esc(x.id) + '">💬 書く</button>' : '') + '</div>';
    h += '<div class="opc-rec-b"' + (recOpen ? '' : ' hidden') + '>';
    if (k === 'irr' && x.ir) h += '<div class="opc-rec-row is-irr"><span>⚠</span><div><b>何が起きたか</b> ' + esc(x.ir) + '</div>' + promo('irr', x.id, x.ir) + '</div>';
    // やりとり
    h += '<div class="opc-sec"><h5>💬 やりとり</h5>';
    if (NOTES.missing) h += '<p class="opc-miss">やりとりを残すには、管理者が Supabase で <code>docs/sql/ops-cards.sql</code> を実行してください。</p>';
    else {
      if (NOTES.loading && NOTES.target === curTarget()) h += '<p class="opc-empty">読み込み中…</p>';
      else if (NOTES.err) h += '<p class="opc-miss">読み込めませんでした：' + esc(NOTES.err) + '</p>';
      h += ns.length ? '<ul class="opc-notes">' + ns.slice().reverse().map(n => '<li><div class="opc-n-h"><b>' + esc(nameOf(n.created_by)) + '</b><small>' + esc(whenText(n.created_at)) + '</small>' + promo('note', n.id, n.body) +
        (n.created_by && n.created_by === me() ? '<button type="button" class="opc-n-del" data-opm="ndel" data-id="' + esc(n.id) + '" title="この記録を消す">✕</button>' : '') + '</div><div class="opc-n-b">' + linkify(n.body) + '</div></li>').join('') + '</ul>' : '';
      if (logged) h += '<div class="opc-n-add"><textarea class="opc-n-in" data-i="' + i + '" rows="2" maxlength="2000" placeholder="例）お客様に INV の確認を依頼（11/20）"></textarea><button type="button" class="opm-btn" data-opm="nadd" data-i="' + i + '">記録する</button></div>';
    }
    h += '</div>';
    // リンク（この案件だけ）
    h += '<div class="opc-sec opc-links"><h5>🔗 リンク<small>この案件だけ。次の案件にも使うページは［📖 手順に入れる］で「使うページ」へ</small></h5>' +
      (ln.length ? '<ul class="opc-ln-list">' + ln.map((l, kk) => '<li><a href="' + esc(l.u) + '" target="_blank" rel="noopener noreferrer" title="' + esc(l.u) + '">' + esc(l.t || hostOf(l.u)) + ' ↗</a>' +
        (l.t ? '<small class="opc-ln-host">' + esc(hostOf(l.u)) + '</small>' : '') + promo('link', String(kk) + ':' + l.u.slice(0, 80), '') +
        (ro ? '' : '<button type="button" class="opc-n-del" data-opm="lndel" data-i="' + i + '" data-k="' + kk + '" title="このリンクを外す">✕</button>') + '</li>').join('') + '</ul>'
        : '<p class="opc-empty">まだリンクがありません。</p>') +
      (ro ? '' : '<div class="opc-ln-add"><input type="url" class="opc-ln-u" data-i="' + i + '" maxlength="1000" placeholder="URL を貼り付け（https://…）">' +
        '<input type="text" class="opc-ln-t" data-i="' + i + '" maxlength="60" placeholder="名前（任意・例：ONE トラッキング）">' +
        '<button type="button" class="opm-btn" data-opm="lnadd" data-i="' + i + '">＋ 追加</button></div>') + '</div>';
    // 添付ファイル
    h += '<div class="opc-sec opc-files" data-i="' + i + '"><h5>📎 添付ファイル<small>この案件の書類（チームで共有・1 ファイル 10MB まで）</small></h5>';
    if (FILES.missing) h += '<p class="opc-miss">ファイルを付けるには、管理者が Supabase で <code>docs/sql/ops-files.sql</code> を実行してください。</p>';
    else {
      if (FILES.loading && FILES.target === curTarget()) h += '<p class="opc-empty">読み込み中…</p>';
      else if (FILES.err) h += '<p class="opc-miss">読み込めませんでした：' + esc(FILES.err) + '</p>';
      if (fs.length) h += '<ul class="opc-files-list">' + fs.map(f => '<li><button type="button" class="opc-f-name" data-opm="fopen" data-id="' + esc(f.id) + '" title="開く（新しいタブ）">' + FILE_ICON(f) + ' ' + esc(f.file_name) + '</button>' +
        '<small>' + fmtSize(+f.file_size) + '・' + esc(nameOf(f.uploaded_by)) + '・' + esc(whenText(f.created_at)) + '</small>' + promo('file', f.id, '') +
        '<button type="button" class="opc-f-btn" data-opm="fdl" data-id="' + esc(f.id) + '" title="ダウンロード" aria-label="' + esc(f.file_name) + ' をダウンロード">⬇</button>' +
        (canDelFile(f) ? '<button type="button" class="opc-f-btn" data-opm="fdel" data-id="' + esc(f.id) + '" title="消す（置いた本人と管理者）" aria-label="' + esc(f.file_name) + ' を消す">✕</button>' : '') + '</li>').join('') + '</ul>';
      if (FILES.busy) h += '<p class="opc-empty">アップロード中…</p>';
      if (logged) h += '<label class="opc-f-drop"><input type="file" class="opc-f-in" data-i="' + i + '" multiple hidden>＋ ファイルを選ぶ<small>またはここへドラッグ</small></label>';
    }
    h += '</div></div></section>';
    h += '</div>';   // .opm-dr-body
    // いちばん下に固定：［✓ この作業を済みにする］（済みなら［↩ 済みを取り消す］）
    if (!ro) h += '<div class="opc-foot">' + (logged && !NOTES.missing ? '<button type="button" class="opm-btn opc-foot-w" data-opm="recwrite" data-i="' + i + '" data-id="' + esc(x.id) + '">💬 書く</button>' : '') +
      '<button type="button" class="opm-btn opc-done-b' + (x.d ? ' is-undo' : '') + '" data-opm="toggle" data-i="' + i + '">' + (x.d ? '↩ 済みを取り消す' : '✓ この作業を済みにする') + '</button></div>';
    return h + '</div>';
  }
  // ⛓ 前の作業・後続の作業の欄（作業カードの中）
  function preHtml(x, i, st, ro, which) {
    const chip = (y, kind) => '<span class="opc-pre-chip' + (y.d ? ' is-done' : '') + '">' + (y.d ? '✓ ' : '') + esc(y.l) +
      (ro ? '' : '<button type="button" class="opc-n-del" data-opm="' + kind + '" data-i="' + i + '" data-id="' + esc(y.id) + '" title="つなぎを外す" aria-label="' + esc(y.l) + ' とのつなぎを外す">✕</button>') + '</span>';
    const opts = (list) => list.map(y => '<option value="' + esc(y.id) + '">' + esc(y.l) + '</option>').join('');
    const pre = preSteps(st, x), suc = sucSteps(st, x);
    // 選択肢に無い作業は、その場で作ってつなぐ（名前を入れて［追加してつなぐ］・Enter でも）
    const newRow = sc => ro || !(_cur.preNew && _cur.preNew.id === x.id && !!_cur.preNew.suc === sc) ? '' :
      '<span class="opc-pre-newrow"><input type="text" class="opc-pre-new" data-i="' + i + '" data-s="' + (sc ? 1 : 0) + '" maxlength="60" placeholder="' + (sc ? '後続' : '前') + 'の作業の名前（例：' + (sc ? '請求書の発行' : '書類の受領') + '）" aria-label="新しい' + (sc ? '後続' : '前') + 'の作業の名前">' +
      '<button type="button" class="opm-btn opm-btn-pri" data-opm="prenew" data-i="' + i + '" data-s="' + (sc ? 1 : 0) + '">追加してつなぐ</button><button type="button" class="opm-link" data-opm="prenewx">やめる</button></span>';
    const canP = st.s.filter(y => y !== x && pre.indexOf(y) < 0 && canPre(st, x, y));
    const canS = st.s.filter(y => y !== x && suc.indexOf(y) < 0 && canPre(st, y, x));
    let h = '<div class="opc-row opc-pre"><span class="opc-l">前の作業</span><span class="opc-pre-list">' +
      (pre.length ? pre.map(y => chip(y, 'predel')).join('') : '<small class="opc-empty-in">なし</small>') + '</span>' +
      (ro ? '' : '<select class="opc-pre-add" data-i="' + i + '" aria-label="前の作業を足す"><option value="">＋ 前の作業を足す</option>' + opts(canP) + '<option value="__new">＋ 新しい作業を作って入れる…</option></select>') + newRow(false) +
      '<small class="opc-hint">ここに入れた作業が済むまで、この作業に「⛓ 待ち」の札が付き、並びもその後ろになります</small></div>';
    if (which === 'pre') return h;
    if (which === 'suc') h = '';
    h += '<div class="opc-row opc-pre"><span class="opc-l">後続の作業</span><span class="opc-pre-list">' +
      (suc.length ? suc.map(y => chip(y, 'sucdel')).join('') : '<small class="opc-empty-in">なし</small>') + '</span>' +
      (ro ? '' : '<select class="opc-suc-add" data-i="' + i + '" aria-label="後続の作業を足す"><option value="">＋ 後続の作業を足す</option>' + opts(canS) + '<option value="__new">＋ 新しい作業を作って入れる…</option></select>') + newRow(true) +
      '<small class="opc-hint">この作業が済んでから行う作業（例：本船入港・A/N のあとの D/O リリース）</small></div>';
    return h;
  }
  // 作業カードを出す（Design 63：作業のタブの右の列。予定のタブから押したら作業のタブへ。スマホは 1 画面）
  function toggleCard(id) {
    if (!_cur) return;
    if (_cur.tab && _cur.tab !== 'work') { chatUndock(); _cur.tab = 'work'; }
    _cur.open = id; _cur.gedit = ''; _cur.phCard = true;
    if (_cur.open) { loadGuides(); loadSamples(); if (NOTES.target !== curTarget() && !NOTES.loading) loadNotes(); if (FILES.target !== curTarget() && !FILES.loading) loadFiles(); }
    render();
  }
  function setWState(i, v) {
    if (readOnly()) return; const x = _cur.st.s[i]; if (!x || x.d) return;
    x.w = v || ''; if (x.w !== 'wait') delete x.wn; delete x.ai;
    if (!x.w) delete x.w;
    commit(x.w === 'wait' ? '⏳ 業務：「' + x.l + '」を返事待ちに' : '');
  }
  function setCore(i, on) {
    if (readOnly()) return; const x = _cur.st.s[i]; if (!x) return;
    if (on) x.core = 1; else { delete x.core; delete x.bn; }
    commit(on ? '🏐 業務：「' + x.l + '」をコアポイントに（済むまで以降の作業は止まります・ボールは ' + ballOf(x, curCustomer()) + ' 側）' : '🏐 業務：「' + x.l + '」のコアポイントを外しました');
  }
  function setWho(i, email) {
    if (readOnly()) return; const x = _cur.st.s[i]; if (!x) return;
    if ((x.who || '') === (email || '')) return;
    if (email) x.who = email; else delete x.who;
    commit(email ? '👤 業務：「' + x.l + '」の担当を ' + nameOf(email) + ' に' : '');
  }
  // 記録（やりとり・リンク・イレギュラー）を「やり方」へ写す：入れる区画と範囲を選び、文を整えてから保存（元の記録は残す）
  function promote(i, t, id) {
    const x = _cur && _cur.st.s[i]; if (!x) return;
    let kind = 'n', text = '';
    if (t === 'note') { const n = (NOTES.list || []).find(n => n.id === id); text = n ? n.body : ''; }
    else if (t === 'link') { const l = linksOf(x)[+String(id).split(':')[0]]; if (l) { kind = 'p'; text = (l.t ? l.t + ' ' : '') + l.u; } }
    else if (t === 'irr') text = x.ir ? '起きたこと：' + x.ir : '';
    else if (t === 'file') { _cur.sampleAdd = { id: x.id, scope: defScope(x), from: id }; render(); const b = $('opmModal').querySelector('.opc-sample-add'); if (b) b.scrollIntoView({ block: 'center' }); return; }
    if (!text) return;
    _cur.gedit = x.id + '|' + defScope(x) + '|' + kind; _cur.gnew = true; _cur.gpre = text; _cur.gsrc = { s: t + ':' + id, t };
    render();
    const ta = $('opmModal').querySelector('.opc-g-in'); if (ta) { ta.focus(); ta.scrollIntoView({ block: 'center' }); }
  }
  async function saveGuide(i, scope, kind) {
    const x = _cur && _cur.st.s[i], c = client(); if (!x || !c) return;
    scope = scope || 'all'; kind = kind || '';
    const ta = $('opmModal').querySelector('.opc-g-in'); const body = (ta ? ta.value : '').replace(/\s+$/, '');
    const key = guideKeyFor(x, scope, kind); if (!key) return;
    const nm = guideScopeName(x, scope);
    const label = guideLabel(x.l, scope, kind, scope === 'k' ? caseLabel() : nm);
    const src = _cur.gsrc;
    const { data, error } = await c.from('ops_guides').upsert({ key, label, body }, { onConflict: 'key' }).select('key,label,body,updated_by,updated_at');
    if (error) { if (isMissingRel(error)) GUIDE.missing = true; toast('⚠️ 手順を保存できませんでした：' + (error.message || error.code), 'warn', 5000); render(); return; }
    const row = (data && data[0]) || { key, label, body, updated_by: me(), updated_at: new Date().toISOString() };
    GUIDE.map.set(key, row); if (_cur) { _cur.gedit = ''; _cur.gnew = false; _cur.gpre = ''; _cur.gsrc = null; }
    // 記録から入れたときは、その記録に「✓ 手順に入れた」の印（作業の pm・7 日はやり方の区画に「…から入れました」）
    if (src && body) { const pm = (x.pm || []).filter(p => p.s !== src.s); pm.push({ s: src.s, t: src.t, key, at: new Date().toISOString() }); x.pm = pm.slice(-40); commit(); }
    toast('📖 手順を保存しました（' + (scope === 'all' ? '同じ名前の作業すべてに出ます' : scope === 'k' ? (isRegularCur() ? 'この取引のどの便にも出ます' : 'この案件だけに出ます') : scope === 'c' ? 'このお客様の同じ名前の作業に出ます' : 'このサブコンが相手の同じ名前の作業に出ます') + '）', 'success', 3000); render();
  }
  // やり方（手順・使うページ・注意点）を消す：表 ops_guides の行を消す（同じ名前の作業すべてから消える）
  async function delGuide(i, scope, kind) {
    const x = _cur && _cur.st.s[i], c = client(); if (!x || !c) return;
    scope = scope || 'all'; kind = kind || '';
    const key = guideKeyFor(x, scope, kind); if (!key) return;
    const nm = guideScopeName(x, scope);
    const what = kind === 'p' ? '使うページ' : kind === 'n' ? '注意点' : '手順';
    const where = scope === 'all' ? '「' + stripLeg(x.l) + '」という名前の作業すべて' : scope === 'k' ? 'この案件の「' + stripLeg(x.l) + '」' : (scope === 'c' ? 'お客様「' + nm + '」' : 'サブコン「' + nm + '」') + 'の「' + stripLeg(x.l) + '」';
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'この' + what + 'を消しますか？', lines: [where + 'から消えます。', '消したやり方は元に戻せません。'], okLabel: '消す', danger: true }) : true;
    if (!ok) return;
    const { error } = await c.from('ops_guides').delete().eq('key', key);
    if (error) { if (isMissingRel(error)) GUIDE.missing = true; toast('⚠️ 消せませんでした：' + (error.message || error.code), 'warn', 5000); render(); return; }
    GUIDE.map.delete(key);
    if (_cur) { _cur.gedit = ''; _cur.gnew = false; _cur.gpre = ''; _cur.gsrc = null; }
    toast('🗑 ' + what + 'を消しました', 'success', 3000); render();
  }
  // 「この案件だけ」のやり方を、お客様だけ（お客様が無ければチーム共通）へ上げる。上げた先に書いてあれば下に足す。元の「この案件だけ」は消す
  async function upGuide(i, kind) {
    const x = _cur && _cur.st.s[i], c = client(); if (!x || !c) return;
    kind = kind || '';
    const from = guideKeyFor(x, 'k', kind), g = from ? GUIDE.map.get(from) : null; if (!g || !g.body) return;
    const scope = guideKeyFor(x, 'c', kind) ? 'c' : 'all', to = guideKeyFor(x, scope, kind); if (!to) return;
    const nm = guideScopeName(x, scope), cur = GUIDE.map.get(to);
    const what = kind === 'p' ? '使うページ' : kind === 'n' ? '注意点' : '手順';
    const dest = scope === 'c' ? 'お客様「' + nm + '」のほかの案件' : '「' + stripLeg(x.l) + '」という名前の作業すべて';
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'この' + what + 'を' + (scope === 'c' ? nm + 'のやり方' : 'チーム共通') + 'にしますか？', okLabel: scope === 'c' ? '↑ ' + nm + 'のやり方にする' : '↑ チーム共通にする', lines: [
      dest + 'にも出るようになります。',
      cur && cur.body ? 'すでに書いてある' + (scope === 'c' ? nm + 'だけ' : 'チーム共通') + 'の' + what + 'の下に足します。' : '',
      '「この案件だけ」の' + what + 'は、移したあと消します。'].filter(Boolean) }) : true;
    if (!ok) return;
    const body = (cur && cur.body ? cur.body.replace(/\s+$/, '') + '\n' : '') + g.body;
    const { data, error } = await c.from('ops_guides').upsert({ key: to, label: guideLabel(x.l, scope, kind, nm), body: body.slice(0, 4000) }, { onConflict: 'key' }).select('key,label,body,updated_by,updated_at');
    if (error) { if (isMissingRel(error)) GUIDE.missing = true; toast('⚠️ 移せませんでした：' + (error.message || error.code), 'warn', 5000); render(); return; }
    GUIDE.map.set(to, (data && data[0]) || { key: to, label: '', body, updated_by: me(), updated_at: new Date().toISOString() });
    const del = await c.from('ops_guides').delete().eq('key', from);
    if (!del || !del.error) GUIDE.map.delete(from);
    toast('↑ ' + what + 'を' + (scope === 'c' ? nm + 'のやり方' : 'チーム共通') + 'にしました', 'success', 3000); render();
  }
  // 「この案件だけ」の名前（ops_guides の label に入れる・見るだけ）
  function caseLabel() {
    if (!_cur) return '';
    if (_cur.kind === 'job') { const j = jobById(_cur.jobId); return j ? String(j.title || '').slice(0, 40) : ''; }
    const r = rowById(_cur.id); return r ? String(refOf(r) || r.name || '').slice(0, 40) : '';
  }
  async function addNote(i) {
    const x = _cur && _cur.st.s[i], c = client(); if (!x || !c) return;
    const ta = $('opmModal').querySelector('.opc-n-in[data-i="' + i + '"]'); const body = (ta ? ta.value : '').trim();
    if (!body) { if (ta) ta.focus(); return; }
    const t = curTarget();
    const { data, error } = await c.from('ops_notes').insert({ target: t, step_id: x.id, body }).select('id,step_id,body,created_by,created_at');
    if (error) { if (isMissingRel(error)) NOTES.missing = true; toast('⚠️ 記録できませんでした：' + (error.message || error.code), 'warn', 5000); render(); return; }
    if (NOTES.target === t) NOTES.list.push((data && data[0]) || { id: 'tmp' + Date.now(), step_id: x.id, body, created_by: me(), created_at: new Date().toISOString() });
    render();
    const n = $('opmModal').querySelector('.opc-n-in[data-i="' + i + '"]'); if (n) n.focus();
  }
  async function delNote(id) {
    const c = client(); if (!c) return;
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'この記録を消しますか？', lines: ['消した記録は元に戻せません。'], okLabel: '消す', danger: true }) : true;
    if (!ok) return;
    const { error } = await c.from('ops_notes').delete().eq('id', id);
    if (error) { toast('⚠️ 消せませんでした：' + (error.message || error.code), 'warn', 4000); return; }
    NOTES.list = NOTES.list.filter(n => n.id !== id); render();
  }
  // ---- 📅 日程・締め切りの欄 ----
  // 締め切りの並び（表示だけ）：まだの締め切りのうち日付のあるもの（日付の早い順）→ 日付のないもの（手で並べた順）→ 済みのもの（同じ規則）
  function dlOrder(st, today, dls) {
    dls = dls || dlOf(st); const idx = dls.map((x, i) => i);
    const grp = i => (dlState(st, dls[i], today) === 'met' ? 2 : 0) + (dls[i].d ? 0 : 1);
    return idx.sort((a, b) => grp(a) - grp(b) || (dls[a].d && dls[b].d && dls[a].d !== dls[b].d ? (dls[a].d < dls[b].d ? -1 : 1) : a - b));
  }
  // ドラッグで並べ替え（日付のない締め切りだけ・日付のあるものは日付順に自動で並ぶ）。from／to＝表示の位置
  function dlMoveTo(from, to) {
    if (readOnly()) return;
    const st = _cur.st, all = allDls(st), ord = dlOrder(st, todayStr(), all);
    if (from < 0 || from >= ord.length) return;
    const moved = ord[from]; if (all[moved].d) return;
    const disp = ord.slice(); disp.splice(from, 1); disp.splice(to > from ? to - 1 : to, 0, moved);
    const manual = disp.filter(i => !all[i].d), before = ord.filter(i => !all[i].d);
    if (manual.join() === before.join()) return;
    st.dl = dlOf(st).filter(x => x.d).concat(manual.map(i => all[i]));
    commit();
  }
  function dlSecHtml(st, ro, today) {
    const dls = dlOf(st), two = String(st.tpl || '').split('+').length > 1, dis = ro ? ' disabled' : '';
    const ctx = _cur.kind === 'job' ? ctxTargets('job', _cur.jobId, _cur.shipId) : ctxTargets('case', _cur.id);
    const manualN = dls.filter(x => !x.d).length, all = allDls(st);
    // たたんだ帯（Design 53）：日付のある中でいちばん近い 1 件＋ほか N 件
    const ord0 = dlOrder(st, today, all);
    const live = ord0.map(i => ({ x: all[i], state: dlState(st, all[i], today) })).filter(o => o.state !== 'met' && o.state !== 'past');
    const top = live.find(o => o.x.d);
    const nCand = all.filter(x => !x.virt && dlCandShow(x, dlCand(x, ctx.ts, ctx.dir))).length;
    // 締め切りの表は開いた状態で始めない（2026-12・ユーザー「案件ごとに最初の画面が違う」）。COLINS の新しい日付は帯と予定の札で知らせる
    if (_cur.dlOpen === undefined) _cur.dlOpen = false;
    const others = all.filter(x => !top || x !== top.x);
    const otherNames = others.slice(0, 5).map(x => stripLeg(x.virt ? x.l : dlLabel(st, x))).join('・') + (others.length > 5 ? ' ほか' : '');
    const bandTxt = !all.length ? '日程・チェックポイント（まだありません）'
      : top ? '<b class="is-' + top.state + '">' + esc(stripLeg(top.x.virt ? top.x.l : dlLabel(st, top.x))) + ' ' + md(top.x.d) + '（' + relText(top.x.d, today) + '）</b>' + (others.length ? '<span class="opm-dl-oth"> ・ ほか ' + others.length + '件（' + esc(otherNames) + '）</span>' : '')
      : '日程・チェックポイント（' + all.length + '件・日付は未定）';
    // 締め切りのチップ 1 行（Design 60）：過ぎた＝赤・未定＝点線・押すとその場所へ・［編集 ▾］で表
    const chipOf = i => { const x = all[i], stt = dlState(st, x, today), lb = stripLeg(x.virt ? x.l : dlLabel(st, x));
      return '<button type="button" class="opm-dlc is-' + (x.d ? stt : 'none') + '" data-opm="msgo" data-sid="' + esc(x.virt ? x.sid : '') + '" data-dl="' + esc(x.virt ? '' : x.id) + '" title="' + esc(lb + (x.d ? '（' + relText(x.d, today) + '）' : '（日付は未定）')) + '">' + esc(lb) + ' ' + (x.d ? md(x.d) + (stt === 'over' ? ' ・ ' + relText(x.d, today) : '') : '未定') + '</button>'; };
    let h = '<section class="opm-dl' + (_cur.dlOpen ? ' is-open' : '') + '">' +
      '<div class="opm-dl-band' + (top ? ' is-' + top.state : '') + '"><span class="opm-dl-band-l">⛳ チェックポイント</span><span class="opm-dl-chips">' +
      (all.length ? ord0.filter(i => { const stt = dlState(st, all[i], today); return stt !== 'met'; }).map(chipOf).join('') : '<small class="opm-dl-none">まだありません</small>') +
      (nCand ? '<em class="opm-dl-band-c">🛰 COLINS の新しい日付 ' + nCand + '</em>' : '') + '</span>' +
      '<button type="button" class="opm-link opm-dl-edit" data-opm="dltoggle" aria-expanded="' + !!_cur.dlOpen + '">' + (_cur.dlOpen ? '閉じる ▴' : '編集 ▾') + '</button></div>' +
      '<div class="opm-dl-body"><p class="opm-dl-hint">日付の早い順に自動で並びます（日付のないものは ⠿ で並べ替え）。作業とつないだチェックポイントは、その作業が済むと「済み」になります。</p>';
    h += all.length ? '<div class="opm-dl-list">' + dlOrder(st, today, all).map(i => {
      const x = all[i], state = dlState(st, x, today);
      if (x.virt) return dlStepRowHtml(st, x, state, ro, today);
      const linked = befOf(st, x.id);
      const grip = ro ? '' : (x.d ? '<span class="opm-grip is-auto" title="日付のあるチェックポイントは、日付の早い順に自動で並びます" aria-hidden="true">📅</span>'
        : (manualN > 1 ? '<span class="opm-grip" data-kind="dl" title="ドラッグで並べ替え（日付のないチェックポイント）" aria-hidden="true">⠿</span>' : '<span class="opm-grip is-auto" aria-hidden="true"></span>'));
      return '<div class="opm-dl-row is-' + state + '" data-dl="' + esc(x.id) + '">' + grip + '<span class="opm-dl-l">' + esc(dlLabel(st, x)) + (x.ai ? aiTagHtml('dl', x) : '') + (x.aiw ? aiwTagHtml('dl', x) : '') + (x.aic && !x.d ? '<span class="opm-ai-tag is-odd" title="メールの日付を、まだ入れていません（下の候補から選べます）">🤖 候補</span>' : '') + origHtml(x, dlAct(x, ctx.ts, ctx.dir)) + '</span>' +
        dateIn('opm-dl-d', i, x.d, dlLabel(st, x) + 'の日付', dis) +
        '<span class="opm-dl-st">' + dlRemain(x, state, today) + '</span>' +
        (linked.length ? '<span class="opm-dl-link" title="つないだ作業">→ ' + linked.map(s => esc(stripLeg(s.l)) + (s.d ? ' ✓' : '')).join('、') + '</span>'
          : '<span class="opm-dl-link is-none">' + (x.ok ? '✓ 済み' : '') + '</span>') +
        '<input type="text" class="opm-dl-note" data-i="' + i + '" maxlength="80" value="' + esc(x.note || '') + '" placeholder="メモ" aria-label="メモ"' + dis + '>' +
        (ro ? '' : '<div class="opm-step-more"><button type="button" class="opm-more-b" data-opm="menu" aria-haspopup="menu" aria-expanded="false" aria-label="このチェックポイントの操作" title="このチェックポイントの操作">⋯</button>' +
          '<div class="opm-menu" role="menu" hidden>' + (linked.length ? '' : '<label class="opm-dl-okw" role="menuitemcheckbox"><input type="checkbox" class="opm-dl-ok" data-i="' + i + '"' + (x.ok ? ' checked' : '') + dis + '> 済みにする</label>') +
          '<button type="button" role="menuitem" data-opm="dlrename" data-dl="' + esc(x.id) + '">名前を変える</button>' +
          (x.d ? '<button type="button" role="menuitem" data-opm="dlclear" data-i="' + i + '">日付を消す（未定にする）</button>' : '') +
          (ORIG_K.has(x.k) && x.d && x.o !== x.d ? '<button type="button" role="menuitem" data-opm="dlorig" data-i="' + i + '" title="最初に入った日付が仮の見込みだったときなど。船会社の遵守率はオリジナルと実際の日を比べます">オリジナルを今の日付（' + md(x.d) + '）にする</button>' : '') +
          '<button type="button" role="menuitem" class="is-danger opm-dl-x" data-opm="dldel" data-i="' + i + '">削除</button></div></div>') +
        (x.ai && _cur.aiOpen === 'dl:' + x.id ? aiPopHtml('dl', x, ro) : '') + (x.aiw && _cur.aiOpen === 'wdl:' + x.id ? aiwPopHtml('dl', x, ro) : '') + (x.aic ? aiCandHtml(x, ro) : '') +
        (() => { const c = dlCand(x, ctx.ts, ctx.dir);
          if (dlCandShow(x, c)) return '<div class="opm-dl-cand"><span>🛰 ' + (x.d ? 'COLINS の日付が違います：<b>' + md(c.ymd) + '</b>（いまは ' + md(x.d) + '）' : 'COLINS に日付があります：<b>' + md(c.ymd) + '</b>') + '<small>' + esc(c.src) + '</small></span>' +
            (ro ? '' : '<button type="button" class="opm-btn" data-opm="dlapply" data-i="' + i + '" data-v="' + c.ymd + '">反映する</button><button type="button" class="opm-link" data-opm="dlignore" data-i="' + i + '" data-v="' + c.ymd + '">このままにする</button>') + '</div>';
          if (c && c.ymd === x.d) return '<div class="opm-dl-cand is-same"><small>🛰 COLINS と同じ日付（' + esc(c.src) + '）</small></div>';
          return ''; })() + '</div>';
    }).join('') + '</div>' : '<p class="opm-empty">チェックポイントがありません。下から足してください。</p>';
    if (!ro) h += (_cur.dlAddOpen ? '' : '<button type="button" class="opm-link opm-dl-addlink" data-opm="dladdopen">＋ チェックポイントを追加</button>') +
      '<button type="button" class="opm-link opm-dl-ailink" data-opm="dlai" title="ブッキング確認・本船スケジュールのメールや画像から、AI が日付を読み取ります（確かめてから入れます）">🤖 お知らせの文・画像から読み取る</button>' +
      '<div class="opm-dl-add"' + (_cur.dlAddOpen ? '' : ' hidden') + '><select id="opmDlType" aria-label="チェックポイントの種類">' + Object.keys(DL_TYPES).map(k => '<option value="' + k + '">' + esc(DL_TYPES[k][0]) + '</option>').join('') + '</select>' +
      (two ? '<select id="opmDlLeg" aria-label="往路・復路"><option value="0">往路</option><option value="1">復路</option></select>' : '') +
      '<input type="text" id="opmDlFree" maxlength="40" placeholder="名前（例：通関書類の提出）" hidden><button type="button" class="opm-btn" data-opm="dladd">＋ 追加</button></div>';
    return h + '</div></section>';
  }
  // 作業の期限の行：日付は作業の期限そのもの（直すと作業の期限が変わる）・消す／メモ／済みのチェックは作業の側で
  function dlStepRowHtml(st, x, state, ro, today) {
    const si = (st.s || []).findIndex(s => s.id === x.sid), step = st.s[si] || {};
    return '<div class="opm-dl-row is-step is-' + state + '" data-dl="' + esc(x.id) + '">' +
      (ro ? '' : '<span class="opm-grip is-auto" title="日付のあるチェックポイントは、日付の早い順に自動で並びます" aria-hidden="true">📅</span>') +
      '<span class="opm-dl-l">' + esc(x.l) + '<small class="opm-dl-kind">作業の期限</small></span>' +
      dateIn('opm-due opm-dl-sd', si, x.d, x.l + 'の期限', ro || step.d ? ' disabled' : '') +
      '<span class="opm-dl-st">' + dlRemain(x, state, today) + '</span>' +
      '<span class="opm-dl-link">→ 作業「' + esc(stripLeg(x.l)) + '」' + (step.d ? ' ✓' : '') + '（チェックリストの期限から自動で表示）</span>' +
      '<span class="opm-dl-note is-step"></span></div>';
  }
  function dlSetDate(i, v, via) {
    if (readOnly()) return; const x = dlOf(_cur.st)[i]; if (!x) return;
    const old = x.d || ''; x.d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; x.dAt = new Date().toISOString(); delete x.cx; delete x.ai; delete x.aic;
    // つないだ作業の期限は、締め切りの日付と同じにそろえる（同期・2026-11）
    _cur.st.s.forEach(s => { if (s.dk === x.id && !isAft(s)) { s.due = x.d; s.dueAt = x.dAt; } });
    commit(x.d ? '📅 業務：' + dlLabel(_cur.st, x) + ' を ' + md(x.d) + ' に' + (via ? '（' + via + ' の日付を反映' + (old ? '・前は ' + md(old) : '') + '）' : '') : (old ? '📅 業務：' + dlLabel(_cur.st, x) + ' の日付を消しました' : ''));
  }
  function dlAdd() {
    if (readOnly()) return;
    const k = ($('opmDlType') || {}).value || 'free', g = +(($('opmDlLeg') || {}).value || 0), l = (($('opmDlFree') || {}).value || '').trim();
    if (k === 'free' && !l) { const f = $('opmDlFree'); if (f) { f.hidden = false; f.focus(); } return; }
    ensureDl(_cur.st).dl.push({ id: 'd' + newId().slice(1), k, l: k === 'free' ? l : '', d: '', note: '', g });
    commit();
  }
  async function dlDel(i) {
    if (readOnly()) return; const x = dlOf(_cur.st)[i]; if (!x) return;
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'チェックポイントを消しますか？', lines: ['「' + dlLabel(_cur.st, x) + '」を消します。つないだ作業の期限はそのまま残ります。'], okLabel: '消す', danger: true }) : true;
    if (!ok || !_cur) return;
    _cur.st.dl.splice(i, 1); _cur.st.s.forEach(s => { if (s.dk === x.id) { delete s.dk; delete s.dkp; } }); commit();
  }
  // 案件を開いたとき：メモ・添付・ワークスペースを読む。案件の画面の中で次々に切り替えたときは 0.3 秒待ち、まだその案件なら読む（通り過ぎた案件の分を読まない・通信量）
  let _ocTimer = 0;
  function onOpenCard() {
    NOTES.target = ''; NOTES.list = []; FILES.target = ''; FILES.list = []; WSF.target = ''; WSF.list = []; WSF.err = '';
    clearTimeout(_ocTimer);
    const t = curTarget(), go = () => { if (!_cur || curTarget() !== t) return; loadGuides(); loadNotes(); loadFiles(); wsLoadFiles(); };
    if ($('opmModal') && !$('opmModal').hidden) _ocTimer = setTimeout(go, 300); else go();
  }
  const readOnlyFiles = () => !(typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn());

  function opsOpen(idAttr) {
    const id = decodeURIComponent(idAttr), r = rowById(id);
    if (!r) { toast('⚠️ 案件が見つかりません', 'warn'); return; }
    ensureModal();
    pendFlush();
    const ov = typeof ovrOf === 'function' ? ovrOf('q:' + id) : null;   // 保存中の［次を完了］があれば、その内容から開く
    _cur = { id, st: ensureDl(JSON.parse(JSON.stringify(ov && ov.st ? ov.st : stateOf(r)))), base: savedOf(r) };   // base＝重ねて保存するときのもと（保存済みの中身・まだ無ければ null）
    onOpenCard();
    render(); dlReconcileCur();
    showCase(_fromLeft);
  }
  // ================================================================
  // ---------- 🗺 マイルストーン（日付のある作業・締め切りを日付の順につないだサブ画面） ----------
  // ================================================================
  // 締め切り（dl）と期限のある作業（stepDls）を日付ごとの点にまとめ、線でつなぐ。今日の位置にも印。日付のないものは下に「日付未定」。
  // 点の中の項目を押すと、チェックリストのその作業のカード（締め切りは締め切りの表）へ移る。読むだけ（保存しない）。
  function msItems(st, today) {
    const out = [];
    allDls(st).forEach(x => {
      const state = dlState(st, x, today);
      const linked = x.virt ? (st.s || []).filter(s => s.id === x.sid) : befOf(st, x.id);
      out.push({ d: x.d || '', l: dlLabel(st, x), kind: x.virt ? 'step' : 'dl', state, sid: x.virt ? x.sid : '', dlid: x.virt ? '' : x.id,
        sub: x.virt ? '' : linked.map(s => stripLeg(s.l)).join('・'), who: x.virt && linked[0] && linked[0].who ? nameOf(linked[0].who) : '' });
    });
    return out;
  }
  function msData(st, today) {
    const items = msItems(st, today), dated = items.filter(x => x.d).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
    const nodes = [];
    dated.forEach(x => { const n = nodes[nodes.length - 1]; if (n && n.d === x.d) n.items.push(x); else nodes.push({ d: x.d, items: [x] }); });
    // 今日の印（同じ日の点があればその点に印・無ければ間に入れる）
    if (nodes.length) {
      const at = nodes.findIndex(n => n.d >= today);
      if (at >= 0 && nodes[at].d === today) nodes[at].today = true;
      else nodes.splice(at < 0 ? nodes.length : at, 0, { d: today, items: [], todayOnly: true, today: true });
    }
    nodes.forEach(n => {
      const sts = n.items.map(x => x.state);
      n.state = n.todayOnly ? 'today' : sts.every(v => v === 'met') ? 'met' : sts.includes('over') ? 'over' : sts.includes('soon') ? 'soon' : n.d < today ? 'past' : 'later';
    });
    return { nodes, undated: items.filter(x => !x.d), dated };
  }
  const MS_STATE = { met: '済み', ready: '前の作業は済み（日付が過ぎると通過）', over: '過ぎた', soon: '今日・明日', later: 'これから', past: '予定日が過ぎた', none: '日付なし', today: '今日' };
  function msItemHtml(x, inl) {
    return '<button type="button" class="opm-ms-it is-' + x.state + ' is-' + x.kind + '" ' + (inl ? 'data-opm="msgo"' : 'data-ms="go"') + ' data-sid="' + esc(x.sid) + '" data-dl="' + esc(x.dlid) + '"' +
      ' title="' + esc((x.kind === 'dl' ? 'チェックポイント' : '作業の期限') + '：' + x.l + '（' + MS_STATE[x.state] + '）' + (x.sub ? '\nつないだ作業：' + x.sub : '')) + '">' +
      '<span class="opm-ms-k">' + (x.kind === 'dl' ? '📅' : '☑') + '</span><span class="opm-ms-l">' + esc(x.l) + '</span>' +
      (x.state === 'met' ? '<span class="opm-ms-ok">✓</span>' : '') +
      (x.who ? '<small class="opm-ms-who">' + esc(x.who) + '</small>' : '') + '</button>';
  }
  function msLineHtml(dt, today, inl) {
    return '<div class="opm-ms-scroll"><ol class="opm-ms-line">' + dt.nodes.map((n, k) => {
        const prev = dt.nodes[k - 1], gap = prev ? daysBetween(prev.d, n.d) : 0;
        const segCls = prev ? (n.d <= today ? ' is-past' : '') : '';
        return '<li class="opm-ms-node is-' + n.state + (n.today ? ' is-today' : '') + segCls + '" data-d="' + n.d + '">' +
          (prev ? '<span class="opm-ms-gap">' + (gap > 0 ? gap + '日' : '') + '</span>' : '') +
          '<div class="opm-ms-date"><b>' + md(n.d) + '</b><small>' + (n.today ? '今日' : relText(n.d, today)) + '</small></div>' +
          '<span class="opm-ms-dot" aria-hidden="true">' + (n.state === 'met' ? '✓' : '') + '</span>' +
          '<div class="opm-ms-items">' + (n.todayOnly ? '<span class="opm-ms-now">▲ 今日</span>' : n.items.map(x => msItemHtml(x, inl)).join('')) + '</div></li>';
      }).join('') + '</ol></div>';
  }
  // ---------- 🔗 関係者に見せるリンク（js/quote/ops-share.js）へ渡す「見せてよい分だけ」の写し ----------
  // target：'q:<見積 id>'／'j:<進行 id>'／'j:<進行 id>:<便 id>'。社内メモ・料金・担当者名・お客様名・サブコン名は入れない。
  // 載せる日付（2026-12 ユーザーの選択「締め切り＋相手に関係する作業」）：締め切りすべて＋期限のある作業のうち種類が外部（お客様／サブコン）のもの。
  // 状態は日付から公開ページが毎日判断する（写しに「今日」を入れない＝日が変わるだけでは書き直さない）
  const DL_EN = { cy_open: 'CY open', cy_cut: 'CY cut-off', cfs_cut: 'CFS cut-off', wh_cut: 'Warehouse cut-off', si_cut: 'SI cut-off', vgm_cut: 'VGM cut-off',
    etd: 'ETD (estimated departure)', eta: 'ETA (estimated arrival)', ft_end: 'Free time ends', pickup: 'Pick-up deadline', ret: 'Empty container return deadline', deliv: 'Delivery date' };
  function shareTargetOf() { return !_cur ? '' : _cur.kind === 'job' ? 'j:' + _cur.jobId + (_cur.shipId ? ':' + _cur.shipId : '') : 'q:' + _cur.id; }
  function shareResolve(target) {
    const m = /^(q|j):([^:]+)(?::(.+))?$/.exec(String(target || '')); if (!m) return null;
    const live = _cur && shareTargetOf() === target ? _cur.st : null;
    if (m[1] === 'q') {
      const r = rowById(m[2]); if (!r) return null;
      const f = (r.data && r.data.fields) || {};
      return { st: ensureDl(JSON.parse(JSON.stringify(live || stateOf(r)))), title: String(f['qf-case-name'] || '').trim(), ids: caseIds(r), pl: placesOf({ src: 'quote', r }), mode: f['cond-mode'] || '', dir: f['cond-direction'] || '' };
    }
    const j = jobById(m[2]); if (!j) return null;
    const sh = m[3] ? (j.data.ships || []).find(x => x.id === m[3]) : null; if (m[3] && !sh) return null;
    return { st: ensureDl(JSON.parse(JSON.stringify(live || (sh ? sh.st : j.data.st) || { s: [] }))), title: String(j.title || '').trim(), ids: jobIds(j, m[3] || ''), pl: placesOf({ src: j.kind, job: j }), mode: j.data.mode || '', dir: j.data.dir || '' };
  }
  function shareEn(l) {
    try { if (typeof window.jeTranslateEx === 'function') { const r = window.jeTranslateEx(l); if (r && !r.missing.length && r.text !== l) return r.text; } } catch (e) { /* 何もしない */ }
    return '';
  }
  function shareSnap(target, opts) {
    const o = shareResolve(target); if (!o) return null;
    const st = o.st, two = String(st.tpl || '').split('+').length > 1, keys = String(st.tpl || '').split('+'), items = [];
    allDls(st).forEach(x => {
      let linked;
      if (x.virt) { const s = (st.s || []).find(z => z.id === x.sid); if (!s || !['extc', 'exts'].includes(kindOf(s))) return; linked = [s]; }
      else linked = befOf(st, x.id);   // 後の作業は通過に数えない（アプリの中と同じ）
      const l = stripLeg(dlLabel(st, x)), air = /-air$/.test(keys[x.g || 0] || '');
      let en = x.virt || x.k === 'free' || x.l ? shareEn(l) : (DL_EN[x.k] || '');
      if (air && en) en = en.replace('estimated departure', 'estimated flight departure').replace('estimated arrival', 'estimated flight arrival');
      items.push({ d: x.d || '', l, en, g: two ? (x.g || 0) : 0, kind: x.virt ? (kindOf(linked[0]) === 'extc' ? 'c' : 's') : 'dl',
        // チェックポイントは前の作業が済んでも日付が過ぎるまで通過にしない：rdy＝前の作業は済み（見る日に ms.html が日付と比べる）
        met: !!(x.ok || (linked.length && linked.every(s => s.d) && (x.virt || !x.d))), rdy: !!(!x.virt && !x.ok && x.d && linked.length && linked.every(s => s.d)), cut: !!(DL_CUT.has(x.k) || linked.length) });
    });
    items.sort((a, b) => (a.d ? 0 : 1) - (b.d ? 0 : 1) || (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
    const md0 = String(o.mode || ''), k = dirKind({ dir: o.dir, mode: o.mode }), air = /航空|AIR/i.test(md0), land = /陸|国内/.test(md0);
    const brand = window.__opsMailBrand && typeof window.__opsMailBrand === 'object' ? window.__opsMailBrand : {};
    return {
      v: 1, co: String(brand.company || '').slice(0, 40), coEn: String(brand.companyEn || '').slice(0, 60),
      ids: o.ids || [], title: opts && opts.title ? o.title.slice(0, 80) : '',
      pol: o.pl.pol || '', pod: o.pl.pod || '', two,
      mode: { d: k === 'imp' || k === 'ie' ? 'imp' : k ? 'exp' : '', t: air ? 'AIR' : /LCL/i.test(md0) ? 'LCL' : /FCL/i.test(md0) ? 'FCL' : land ? 'LAND' : '' },
      items,
    };
  }
  window.__opsShareApi = { target: shareTargetOf, snap: shareSnap, exists: t => !!shareResolve(t),
    label: t => { const o = shareResolve(t); return o ? [o.ids[0] ? '#' + o.ids[0] : '', o.title, [o.pl.pol, o.pl.pod].filter(Boolean).join(' → ')].filter(Boolean).join('　') : ''; } };
  // チェックリストの上に常に出す小さなマイルストーン（押すとその場所へ・［⤢ 大きく表示］で全体のサブ画面）
  function msKeyOf() { return _cur ? (_cur.kind === 'job' ? 'j:' + _cur.jobId + ':' + (_cur.shipId || '') : 'q:' + _cur.id) : ''; }
  // チェックリストの上の 1 行（Design 60）：期間・小さな線（点＝締め切り・作業の期限／縦の線＝今日）・次・［⤢ 図］
  function msInlineHtml(st, today) {
    const dt = msData(st, today), N = dt.dated.length;
    const met = dt.dated.filter(x => x.state === 'met').length, over = dt.dated.filter(x => x.state === 'over').length;
    const next = dt.dated.find(x => x.state !== 'met' && x.state !== 'past' && x.d >= today);
    let h = '<section class="opm-msi is-compact" aria-label="マイルストーン"><span class="opm-msi-t">🗺 ' + (N ? md(dt.dated[0].d) + '〜' + md(dt.dated[N - 1].d) : 'マイルストーン') + '</span>';
    if (!N) h += '<p class="opm-msi-empty">チェックポイントや作業の期限に日付を入れると、ここに日付の順に並びます。</p>';
    else {
      const ds = dt.nodes.map(n => n.d), a = ds[0], z = ds[ds.length - 1], span = Math.max(1, daysBetween(a, z));
      const pos = d => Math.round(daysBetween(a, d) / span * 1000) / 10;
      h += '<ol class="opm-msi-track" aria-hidden="false">' + dt.nodes.map(n => n.todayOnly
        ? '<li class="opm-msi-now" style="left:' + pos(n.d) + '%" title="今日"></li>'
        : '<li class="opm-ms-node is-' + n.state + (n.today ? ' is-today' : '') + '" data-d="' + n.d + '" style="left:' + pos(n.d) + '%">' + n.items.map(x => msItemHtml(x, true)).join('') + '</li>').join('') + '</ol>';
      h += '<span class="opm-msi-sum">' + (next ? '次：<b>' + esc(next.l) + ' ' + md(next.d) + '（' + relText(next.d, today) + '）</b>' : '済み ' + met + '/' + N) +
        '<span class="opm-msi-sub"> ・ 済み ' + met + '/' + N + (over ? ' ・ <b class="is-over">過ぎた ' + over + '</b>' : '') + '</span></span>';
    }
    return h + '<button type="button" class="opm-link opm-msi-big" data-opm="ms" title="大きな図で全体を見る（凡例・日付未定の一覧つき）">⤢ 図</button></section>';
  }
  // 案件の［⋯］（Design 63・写真 07）：見積を開く／案件の形を変える／見せる・調べる の 3 つの組
  function headMenuHtml(isJob, ro) {
    const it = (opm, txt, extra) => '<button type="button" role="menuitem" data-opm="' + opm + '"' + (extra || '') + '>' + txt + '</button>';
    const grp = (lbl, items) => { const b = items.filter(Boolean).join(''); return b ? '<div class="opm-mgrp" role="group" aria-label="' + lbl + '"><small class="opm-mgrp-h">' + lbl + '</small>' + b + '</div>' : ''; };
    const j = isJob ? jobById(_cur.jobId) : null, pid = isJob ? (j && j.preset_id && rowById(j.preset_id) ? j.preset_id : '') : _cur.id;
    const jid = isJob ? ' data-jid="' + esc(_cur.jobId) + '"' : '';
    let h = pid ? it('quote', '💼 見積を開く', ' data-pid="' + esc(encodeURIComponent(pid)) + '" title="見積の入力画面を開く"') : '';
    if (isJob) h += it('openjob', '⚙ 基本情報・料金を編集', jid);
    const shape = [];
    if (!isJob && !ro && !JOBS.missing && JOBS.loaded && !splitsOf(_cur.id).length) {
      const pidA = esc(encodeURIComponent(_cur.id));
      shape.push(it('split', '📦 分納に分ける', ' data-pid="' + pidA + '" title="同じ見積の貨物を何回かに分けて出すとき"'), it('regular', '🔁 レギュラーにする（料金固定）', ' data-pid="' + pidA + '" title="料金が固定で繰り返す取引のとき"'));
    }
    // 一覧の行の ⋯ にあった「合わせ出荷」「レギュラーに育てる」はここへ（Design 63）
    if (isJob && j && j.kind === 'spot' && j.preset_id && j.data.split && splitsOf(j.preset_id).length > 1 && !idReadOnly('job', j.id)) shape.push(it('splitmerge', '📦 ほかの分納とまとめる（合わせ出荷）', jid));
    if (isJob && !ro && canGrow(j)) shape.push(it('grow', '🔁 レギュラーに育てる（料金固定）', jid + ' title="同じ取引がくり返すようになったとき。いままでの作業は「便1」に引き継ぎます"'));
    if (!ro) shape.push(it('inhpick', '🧬 過去の案件の並びで作り直す…', ' title="似た過去の案件の作業の並び（足した作業・担当・前後のつなぎ）を写す"'), it('reset', 'ひな形から作り直す…'));
    h += grp('案件の形を変える', shape);
    h += grp('見せる・調べる', [
      typeof window.caseLinkShare === 'function' ? it('caselink', (typeof window.caseLinkCanShare === 'function' && window.caseLinkCanShare() ? '📤 この案件のリンクを送る' : '🔗 この案件のリンクをコピー'), ' title="ログインできるメンバーがこのリンクを押すと、この案件が開きます（社外の人は見られません）"') : '',
      typeof window.opsShareOpen === 'function' ? it('share', '🔗 関係者に見せるリンク', ' title="マイルストーン（チェックポイント・予定日）だけを、社外の人がログインなしで見られるページにする"') : '',
      it('manual', '📘 作業手順書（社内用）', ' title="同じひな形（＋お客様）の記録とチーム共有のやり方から、作業手順書を作る"'),
      it('help', '❔ この画面の説明'),
    ]);
    if (typeof window.opsTestMenuHtml === 'function') h += grp('テスト運用', window.opsTestMenuHtml(curKey(), isJob && j ? j.preset_id || '' : '').map(o => it(o[0], o[1], o[2] ? ' title="' + esc(o[2]) + '"' : '')));
    if (!isPage()) h += it('list', '📦 進行管理で一覧を見る');
    return h;
  }
  // 🔗 この案件のリンク（js/case-link.js）：見積から始まった案件は q:<見積 id>（受注前は見積画面・進行中は案件画面へ）、見積なしの進行は j:<進行 id>
  function caseLinkShareCur() {
    if (!_cur || typeof window.caseLinkShare !== 'function') return;
    const isJob = _cur.kind === 'job';
    const p = ttlParts(isJob ? 'job' : 'quote', isJob ? _cur.jobId : _cur.id);
    window.caseLinkShare(isJob ? 'j:' + _cur.jobId : 'q:' + _cur.id, p ? p.val : '');
  }
  function headMenu(on) {
    const m = $('opmHeadMenu'), b = $('opmModal') && $('opmModal').querySelector('.opm-head-mb'); if (!m) return;
    m.hidden = !on; if (b) b.setAttribute('aria-expanded', String(!!on));
  }
  function msInlinePlace() {
    const sc = $('opmBody') && $('opmModal').querySelector('.opm-msi .opm-ms-scroll'); if (!sc) return;
    const key = msKeyOf();
    if (_cur.msKey === key && typeof _cur.msSL === 'number') { sc.scrollLeft = _cur.msSL; return; }
    _cur.msKey = key;
    const tn = sc.querySelector('.opm-ms-node.is-today');
    if (tn && sc.scrollWidth > sc.clientWidth) sc.scrollLeft = Math.max(0, tn.offsetLeft - sc.clientWidth / 3);
    _cur.msSL = sc.scrollLeft;
  }
  function msRender() {
    const box = $('opmMs'); if (!box || !_cur) return;
    $('opmMsSub').textContent = ($('opmSub') ? $('opmSub').textContent : '').trim();
    $('opmMsBody').innerHTML = msBodyHtml();
    // 今日の位置が見えるように横へ動かす（PC）
    const sc = $('opmMsBody').querySelector('.opm-ms-scroll'), tn = $('opmMsBody').querySelector('.opm-ms-node.is-today');
    if (sc && tn && sc.scrollWidth > sc.clientWidth) sc.scrollLeft = Math.max(0, tn.offsetLeft - sc.clientWidth / 3);
  }
  // 流れの図（マイルストーン）の中身。予定のタブの［横の図］でも使う（Design 63）
  function msBodyHtml(inl) {   // inl＝予定のタブの「横の図」（Design 63・押すと案件の画面の中で動く）
    const st = _cur.st, today = todayStr(), dt = msData(st, today), N = dt.dated.length;
    const met = dt.dated.filter(x => x.state === 'met').length, over = dt.dated.filter(x => x.state === 'over').length;
    const next = dt.dated.find(x => x.state !== 'met' && x.state !== 'past' && x.d >= today);
    let h = '';
    if (!N) {
      h = '<div class="opm-ms-empty">📭 日付の入った作業・チェックポイントがまだありません。<br>チェックリストで作業の期限やチェックポイントの日付を入れると、ここに日付の順につながって並びます。</div>';
    } else {
      const first = dt.dated[0].d, last = dt.dated[N - 1].d;
      h += '<div class="opm-ms-sum">' +
        '<span><small>期間</small><b>' + md(first) + ' 〜 ' + md(last) + '</b><small>（' + (daysBetween(first, last) + 1) + '日間）</small></span>' +
        '<span><small>済み</small><b>' + met + ' / ' + N + '</b></span>' +
        '<span class="' + (over ? 'is-over' : '') + '"><small>過ぎた</small><b>' + over + '</b></span>' +
        '<span><small>次</small><b>' + (next ? esc(next.l) + '（' + md(next.d) + '・' + relText(next.d, today) + '）' : '—') + '</b></span></div>';
      h += msLineHtml(dt, today, !!inl);
      h += '<div class="opm-ms-legend"><span class="is-met">済み</span><span class="is-over">過ぎた</span><span class="is-soon">今日・明日</span><span class="is-later">これから</span><span class="is-past">予定日が過ぎた</span><span>⛳ チェックポイント ・ ☑ 作業の期限</span></div>';
    }
    if (dt.undated.length) h += '<div class="opm-ms-und"><b>日付未定 ' + dt.undated.length + '件</b>' + dt.undated.map(x => msItemHtml(x, !!inl)).join('') + '</div>';
    return h;
  }
  function ensureMs() {
    if ($('opmMs')) return;
    const ov = document.createElement('div');
    ov.id = 'opmMs'; ov.className = 'opm-ms-overlay'; ov.hidden = true;
    ov.innerHTML = '<div class="opm-ms-box" role="dialog" aria-modal="true" aria-labelledby="opmMsTitle">' +
      '<div class="opm-ms-head"><div><b id="opmMsTitle">🗺 マイルストーン</b><small id="opmMsSub"></small></div>' +
      '<small class="opm-ms-hint">日付のある作業・チェックポイントを、日付の順につないでいます。押すとチェックリストのその場所へ。</small>' +
      '<button type="button" class="opm-x" data-ms="close" aria-label="閉じる">✕</button></div>' +
      '<div class="opm-ms-body" id="opmMsBody"></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', e => {
      if (e.target === ov) return msClose();
      const b = e.target.closest('[data-ms]'); if (!b) return;
      if (b.dataset.ms === 'close') msClose();
      else if (b.dataset.ms === 'go') msGo(b.dataset.sid, b.dataset.dl);
    });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !$('opmMs') || $('opmMs').hidden) return;
      e.stopPropagation(); e.__opsHandled = true; msClose();
    }, true);
  }
  function msOpen() { if (!_cur) return; ensureMs(); $('opmMs').hidden = false; msRender(); const x = $('opmMs').querySelector('.opm-x'); if (x) x.focus(); }
  function msClose() { if ($('opmMs')) $('opmMs').hidden = true; }
  function msGo(sid, dlid) {
    msClose(); if (!_cur) return;
    if (sid) {
      if (_cur.tab && _cur.tab !== 'work') setTab('work');   // Design 63：横の図（予定のタブ）から → 作業のタブでその作業のカードを開く
      if (_cur.open !== sid) toggleCard(sid);
      const li = Array.from($('opmBody').querySelectorAll('.opm-step, .opm-tlc')).find(l => l.querySelector('[data-opm="card"][data-id="' + CSS.escape(sid) + '"]'));
      if (li) { li.scrollIntoView({ block: 'center' }); li.classList.add('opm-flash'); setTimeout(() => li.classList.remove('opm-flash'), 1600); }
    } else if (dlid) {
      _cur.dlOpen = true; if (_cur.tab === 'plan' && _cur.pv === 'zu') _cur.pv = 'dl';   // 横の図から → チェックポイントの表
      if (isPhone()) _cur.pv = 'dl';   // スマホはチェックポイントの表（［⋯］→［済みにする］）が引き出しの中にしか無いので、時間の線・作業のタブから来ても開く
      if (_cur.tab !== 'plan') setTab('plan'); else render();
      const row = $('opmModal').querySelector('.opm-dl-row[data-dl="' + CSS.escape(dlid) + '"]');
      if (row) { row.scrollIntoView({ block: 'center' }); row.classList.add('opm-flash'); setTimeout(() => row.classList.remove('opm-flash'), 1600); }
    }
  }
  window.opsMilestoneOpen = msOpen;
  window.opsMilestoneData = () => _cur ? msData(_cur.st, todayStr()) : null;

  // 戻る（Design 63）：スマホで作業カードを開いていれば案件へ、それ以外は来た画面へ
  function goBack() { if (drawerOpen()) { drawerClose(); return; } if (isPage()) leaveCase(); else close(); }
  function close() {
    _navKey = '';
    if (window.OpsPresence) window.OpsPresence.setKey('');   // 👀 開いている案件はなし
    chatUndock();   // メール・チャットのタブを見ていたら、書きかけを残して閉じる
    msClose();
    if ($('opmModal')) $('opmModal').hidden = true;
    pageSync();
    const wasJob = _cur && _cur.kind === 'job' ? _cur.jobId : null;
    _cur = null;
    if (wasJob && $('ojModal') && !$('ojModal').hidden) renderJob();   // 進行の画面の上から開いていたら、そちらを描き直す
    else if (!$('ojModal') || $('ojModal').hidden) document.body.classList.remove('opm-open');
  }

  // ================================================================
  // ---------- 見積とつながらない進行（スポット／レギュラー）＝表 ops_jobs ----------
  // ================================================================
  // 1 行＝1 進行。kind：spot（1 回きり）／regular（同じ料金で繰り返す取引）。status：active（進行中）／done（完了）／archived（しまう）
  // data：{ dir（輸出入の向き）, mode（輸送モード）, route（区間の文字）, note, charges:[{id,name,qty,unit,ccy,price}]（請求料金の控え・1 回あたり）,
  //         st:{v,tpl,s}（スポットのチェックリスト）, ships:[{id,label,date,billed,note,st}]（レギュラーの便・新しい順） }
  // preset_id：紐づけた見積の案件（無ければ null）。SQL は docs/sql/ops-jobs.sql（未実行の間は「見積から」の進行だけ動く）
  const KIND_LBL = { quote: '💼 見積から', spot: '⚡ スポット', regular: '🔁 レギュラー' };
  const DIRS = [['', '（未設定）'], ['export', '輸出'], ['import', '輸入'], ['export_import', '往復（輸出→輸入）'], ['import_export', '往復（輸入→輸出）']];
  const MODES = ['', '海上（FCL）', '海上（LCL）', '海上（RORO）', '海上（在来船）', '航空（AIR）', '海上＋陸上', '航空＋陸上', '陸上のみ', '国内手配のみ'];
  const CCYS = ['JPY', 'USD', 'EUR', 'CNY', 'HKD', 'SGD', 'THB', 'KRW', 'TWD', 'GBP', 'AUD', 'PLN'];
  const JOBS = { list: [], loaded: false, loading: false, missing: false, err: '' };
  const me = () => (typeof window.cloudCurrentEmail === 'function' ? window.cloudCurrentEmail() : '');
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const jobById = id => JOBS.list.find(j => j.id === id) || null;
  const jobTplData = j => ({ fields: { 'cond-direction': (j && j.data && j.data.dir) || '', 'cond-mode': (j && j.data && j.data.mode) || '' } });
  const isMissingTable = e => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /ops_jobs/.test(e.message || '') && /(does not exist|Could not find)/i.test(e.message || ''));
  function normJob(j) {
    j = Object.assign({}, j);
    j.data = Object.assign({ dir: '', mode: '', route: '', note: '', charges: [], ships: [] }, j.data || {});
    if (!Array.isArray(j.data.charges)) j.data.charges = [];
    if (!Array.isArray(j.data.ships)) j.data.ships = [];
    if (j.kind === 'spot' && !(j.data.st && Array.isArray(j.data.st.s))) j.data.st = fromTemplate(jobTplData(j));
    j.data.ships.forEach(sh => { if (!(sh.st && Array.isArray(sh.st.s))) sh.st = fromTemplate(jobTplData(j)); });
    return j;
  }
  async function loadJobs(force) {
    if (JOBS.loading || (JOBS.loaded && !force)) return;
    const c = client(); if (!c || typeof window.cloudIsLoggedIn !== 'function' || !window.cloudIsLoggedIn()) return;
    JOBS.loading = true;
    try {
      const { data, error } = await c.from('ops_jobs').select('*').neq('status', 'archived').order('updated_at', { ascending: false });
      if (error) { if (isMissingTable(error)) JOBS.missing = true; else JOBS.err = error.message || String(error); }
      else { JOBS.list = (data || []).map(normJob); JOBS.missing = false; JOBS.err = ''; }
    } catch (e) { JOBS.err = String(e && e.message || e); }
    JOBS.loading = false; JOBS.loaded = true;
    refreshAll();
  }
  // 書き込みは順番に（同じ進行へ続けて書いても取りこぼさない）。失敗したら元の内容へ戻す
  // 見積なしの進行の 1 行を、手元の中身から実際の行へ（作業カードは作らない＝相手の行にまだ無ければ重ねる側で base を使う）
  function rawJob(r) {
    const j = JSON.parse(JSON.stringify(r || {}));
    j.data = Object.assign({ dir: '', mode: '', route: '', note: '', charges: [], ships: [] }, j.data || {});
    return j;
  }
  // opts.base＝この patch を作ったもとの行（開いている作業カードは _cur.base を入れた行・省略＝一覧が覚えている行）／opts.auto／opts.done(row)
  function saveJob(id, patch, opts) {
    opts = opts || {};
    const run = async () => {
      const c = client(), j = jobById(id); if (!c || !j) return false;
      const before = JSON.parse(JSON.stringify(j)), baseRow = opts.base || before;
      if (patch.data) {   // 🚢 ETD・ETA のオリジナルを引き継ぐ／初めて入った日付を控える
        const bd = before.data || {};
        if (patch.data.st) origStamp(patch.data.st, bd.st);
        (patch.data.ships || []).forEach(sh => { if (sh && sh.st) origStamp(sh.st, ((bd.ships || []).find(x => x && x.id === sh.id) || {}).st); });
      }
      Object.assign(j, JSON.parse(JSON.stringify(patch)));   // 先に画面へ反映
      refreshAll();
      let body = Object.assign({}, patch, { updated_by: me() }), data = null, error = null, histFrom = before.data || {};
      const answers = {}, keys = Object.keys(patch);
      const part = o => { const x = {}; keys.forEach(k => { x[k] = o ? o[k] : undefined; }); return x; };
      for (let tries = 0; ; tries++) {
        // 🤝 保存の直前に最新の行を読み直し、自分が変えた所だけを重ねる（1 行・数 KB）。読めなければ今までどおり
        let fresh = null;
        if (OM()) { try { const fr = await c.from('ops_jobs').select('*').eq('id', id).limit(1); fresh = !fr.error && fr.data && fr.data[0] ? rawJob(fr.data[0]) : null; } catch (e) { fresh = null; } }
        let q;
        if (fresh) {
          const mine = Object.assign(part(baseRow), JSON.parse(JSON.stringify(patch)));
          const v = await mergeAsk(pk => { const r = OM().mergeJob(part(baseRow), mine, part(fresh), { pick: pk, def: opts.auto ? 't' : 'm' }); return Object.assign(r, { mine, theirs: part(fresh) }); }, { by: fresh.updated_by, at: fresh.updated_at }, opts, answers);
          if (!v) { error = { message: 'やめました' }; break; }
          body = Object.assign({}, v, { updated_by: me() });
          histFrom = fresh.data || {};
          q = c.from('ops_jobs').update(body).eq('id', id);
          if (fresh.updated_at) q = q.eq('updated_at', fresh.updated_at);
        } else q = c.from('ops_jobs').update(body).eq('id', id);
        ({ data, error } = await q.select('*'));
        if (error || (data && data.length) || !fresh || !fresh.updated_at || tries >= 2) break;   // 0 行＝読み直したあとにほかの人が保存した → もう一度重ねる
      }
      if (error || !data || !data.length) {
        const k = JOBS.list.indexOf(j); if (k >= 0) JOBS.list[k] = before;
        toast(isDupErr(error) ? 'ℹ️ ' + SPLIT_SQL_MSG : '⚠️ 保存できませんでした' + (error ? '：' + error.message : ''), 'warn', isDupErr(error) ? 7000 : 5000);
        refreshAll(); return false;
      }
      const k = JOBS.list.findIndex(x => x.id === id); if (k >= 0) JOBS.list[k] = normJob(data[0]);
      presSaved('j:' + id);
      if (typeof opts.done === 'function') { try { opts.done(JOBS.list[k >= 0 ? k : 0] && JOBS.list[k].id === id ? JOBS.list[k] : normJob(data[0])); } catch (e) { /* 何もしない */ } }
      if (body.data) {   // 🕘 変更履歴：進行そのもの（j:<id>）と、便ごと（j:<id>:<便 id>）。比べるのは保存の直前の行と、重ねたあとの中身
        const bd = histFrom, ad = body.data;
        if (ad.st) histLog('j:' + id, bd.st, ad.st);
        (ad.ships || []).forEach(sh => { if (sh && sh.id && sh.st) histLog('j:' + id + ':' + sh.id, ((bd.ships || []).find(x => x && x.id === sh.id) || {}).st, sh.st); });
      }
      refreshAll(); return true;
    };
    const p = _queue.then(run, run);
    _queue = p.catch(() => {});
    return p;
  }
  function jobData(j) { return JSON.parse(JSON.stringify(j.data)); }
  async function commitJobSteps(copts) {
    const cur = _cur, j = jobById(cur.jobId); if (!j) return;
    sortSteps(cur.st);
    { const sh0 = cur.shipId ? (j.data.ships || []).find(x => x.id === cur.shipId) : null; origStamp(cur.st, sh0 ? sh0.st : j.data.st); }
    const d = jobData(j), snap = JSON.parse(JSON.stringify(cur.st));
    if (cur.shipId) { const sh = d.ships.find(x => x.id === cur.shipId); if (!sh) return; sh.st = snap; }
    else d.st = snap;
    render();
    // 🤝 もとの行＝一覧が覚えている行の、この作業カードだけを開いたときの中身（cur.base）にする
    const baseRow = JSON.parse(JSON.stringify(j));
    if (cur.base) { if (cur.shipId) { const bs = (baseRow.data.ships || []).find(x => x.id === cur.shipId); if (bs) bs.st = JSON.parse(JSON.stringify(cur.base)); } else baseRow.data.st = JSON.parse(JSON.stringify(cur.base)); }
    const stOfRow = row => { const sh = row && cur.shipId ? (row.data.ships || []).find(x => x.id === cur.shipId) : null; return row ? (cur.shipId ? sh && sh.st : row.data.st) : null; };
    const ok = await saveJob(j.id, { data: d }, { base: baseRow, auto: !!(copts && copts.auto), done: row => afterMerge(cur, snap, stOfRow(row)) });
    if (!ok && _cur === cur) { const j2 = jobById(cur.jobId); const sh = j2 && cur.shipId ? j2.data.ships.find(x => x.id === cur.shipId) : null; cur.st = JSON.parse(JSON.stringify(sh ? sh.st : j2.data.st)); cur.base = JSON.parse(JSON.stringify(cur.st)); render(); }
    return ok;
  }
  function openJobSteps(jobId, shipId) {
    const j = jobById(jobId); if (!j) return;
    const sh = shipId ? j.data.ships.find(x => x.id === shipId) : null;
    if (shipId && !sh) return;
    ensureModal();
    _cur = { kind: 'job', jobId, shipId: shipId || '', st: ensureDl(JSON.parse(JSON.stringify(sh ? sh.st : j.data.st))), base: JSON.parse(JSON.stringify(sh ? sh.st : j.data.st)) };
    onOpenCard();
    render(); dlReconcileCur();
    showCase(_fromLeft);
    if (isPage() && $('ojModal') && !$('ojModal').hidden) closeJob();   // Design 63：案件の画面は窓ではないので、基本情報の窓を閉じて見せる（［⚙］でまた開ける）
  }
  // レギュラーの進み具合：まだ済んでいない便のうち、いちばん古い便を「いまの便」にする
  function regularInfo(j) {
    const ships = j.data.ships || [];
    const order = ships.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const open = order.filter(sh => !summary(sh.st).all);
    const unbilled = ships.filter(sh => summary(sh.st).all && !sh.billed).length;
    return { ships, open, cur: open[0] || null, unbilled };
  }
  function jobSummary(j) {
    if (j.kind === 'regular') {
      const ri = regularInfo(j);
      const base = ri.cur ? summary(ri.cur.st) : { total: 0, done: 0, next: null, overdue: 0, dueToday: 0, nearest: '', all: false };
      const overdue = ri.open.reduce((n, sh) => n + summary(sh.st).overdue, 0);
      const dueToday = ri.open.reduce((n, sh) => n + summary(sh.st).dueToday, 0);
      const nearest = ri.open.map(sh => summary(sh.st).nearest).filter(Boolean).sort()[0] || '';
      return Object.assign({}, base, { overdue, dueToday, nearest, all: j.status === 'done', ships: ri.ships.length, open: ri.open.length, unbilled: ri.unbilled, curShip: ri.cur });
    }
    const sm = summary(j.data.st);
    return Object.assign({}, sm, { all: j.status === 'done' || sm.all });
  }
  function chargeTotals(charges) {
    const t = {};
    (charges || []).forEach(c => { const v = (parseFloat(c.qty) || 0) * (parseFloat(c.price) || 0); if (!v) return; const k = c.ccy || 'JPY'; t[k] = (t[k] || 0) + v; });
    return t;
  }
  const fmtAmt = (v, ccy) => (ccy === 'JPY' ? '¥' + Math.round(v).toLocaleString('ja-JP') : ccy + ' ' + (Math.round(v * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }));
  const totalsText = t => Object.keys(t).map(k => fmtAmt(t[k], k)).join(' ＋ ');

  // ================================================================
  // ---------- 📦 1 つの見積から複数の進行（分納）／料金固定のレギュラー（2026-12） ----------
  // ================================================================
  // 分納＝同じ見積の貨物を何回かに分けて出す。見積 1 件の下に、スポットの進行を「分納1」「分納2」…と作る（data.split＝番号）。
  // それぞれが自分の基幹 REF#・チェックリスト・締め切り・手がかりを持つ。見積の行は一覧から消え、分納の行がまとまって並ぶ。
  // レギュラー＝料金が固定の繰り返し取引だけ（月ごとに料金が変わるなら、毎回見積を作る）。見積の売単価を請求料金の控えに写す。
  // 保存先の一意の索引（1 つの見積に進行 1 件）を外す SQL＝docs/sql/ops-jobs-split.sql。未実行の間は 2 件目で断られる（案内を出す）
  function splitsOf(pid) {
    if (!pid) return [];
    return JOBS.list.filter(j => j.preset_id === pid && j.status !== 'archived')
      .sort((a, b) => ((a.data && a.data.split) || 99) - ((b.data && b.data.split) || 99) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
  }
  const isDupErr = e => !!e && (e.code === '23505' || /uq_ops_jobs_preset|duplicate key/i.test(e.message || ''));
  const SPLIT_SQL_MSG = '1 つの見積から複数の進行を作るには、先に Supabase で docs/sql/ops-jobs-split.sql を実行してください';
  const fieldsOf = r => (r && r.data && r.data.fields) || {};
  function baseTitle(r) {
    const f = fieldsOf(r);
    return String(f['qf-case-name'] || '').trim() || String(f['qf-memo'] || '').split('\n')[0].trim() || r.name || f['qf-ref'] || r.ref || '見積';
  }
  function quoteRouteText(r) {
    const f = fieldsOf(r);
    const pol = r.pol || f.z2Pol || '', pod = r.pod || f.z2Pod || '';
    return [pol, pod].filter(Boolean).join(' → ');
  }
  // 見積の明細（売単価）から請求料金の控えを作る（保存形式の行：cells[項目+1]）
  function quoteCharges(r) {
    const rows = (r && r.data && Array.isArray(r.data.rows)) ? r.data.rows : [];
    const out = [];
    rows.forEach(row => {
      if (!row || (row._type && row._type !== 'data') || !Array.isArray(row.cells)) return;
      const c = row.cells, name = String(c[4] || '').replace(/^\*+\s*/, '').trim(), price = parseFloat(c[11]);
      if (!name || !(price > 0)) return;
      out.push({ id: newId(), name, qty: parseFloat(c[5]) || 1, unit: String(c[6] || ''), ccy: String(c[9] || 'JPY') || 'JPY', price });
    });
    return out;
  }
  async function insertJob(row) {
    const c = client(); if (!c) return null;
    const { data: rows, error } = await c.from('ops_jobs').insert(Object.assign({ status: 'active', created_by: me(), updated_by: me() }, row)).select('*');
    if (error || !rows || !rows.length) {
      if (isMissingTable(error)) { JOBS.missing = true; refreshAll(); toast('ℹ️ 先に Supabase で docs/sql/ops-jobs.sql を実行してください', 'warn', 6000); }
      else if (isDupErr(error)) toast('ℹ️ ' + SPLIT_SQL_MSG, 'warn', 7000);
      else toast('⚠️ 作れませんでした' + (error ? '：' + error.message : ''), 'warn', 5000);
      return null;
    }
    const j = normJob(rows[0]); JOBS.list.unshift(j); return j;
  }
  function canSplit() {
    if (JOBS.missing) { toast('ℹ️ 先に Supabase で docs/sql/ops-jobs.sql を実行してください', 'warn', 5000); return false; }
    if (!(typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn())) { toast('ログインすると作れます', 'warn'); return false; }
    return true;
  }
  let _splitBusy = false;
  async function splitFromQuote(pidA) {
    const pid = decodeURIComponent(pidA || ''), r = rowById(pid);
    if (!r) { toast('⚠️ 見積が見つかりません', 'warn'); return; }
    if (!canSplit() || _splitBusy) return;
    if (!JOBS.loaded) await loadJobs();
    const sibs = splitsOf(pid), f = fieldsOf(r), base = baseTitle(r);
    const dataBase = () => Object.assign({ dir: f['cond-direction'] || '', mode: f['cond-mode'] || '', route: quoteRouteText(r), note: '', charges: [], ships: [] }, quotePorts(r));
    const conf = async (title, lines) => typeof window.uiConfirm === 'function' ? window.uiConfirm({ title, lines, okLabel: '分納に分ける' }) : true;
    _splitBusy = true;
    try {
      const made = [];
      if (!sibs.length) {
        const saved = savedOf(r), sm = saved ? summary(saved) : null;
        if (!(await conf('分納に分けますか？', ['「' + base + '（分納1）」と「（分納2）」の 2 つの進行を作ります。',
          saved ? 'いまのチェックリスト（' + sm.done + '/' + sm.total + ' 完了）は「分納1」に引き継ぎます。' : '作業のひな形は、見積の輸出入・輸送モードから選びます。',
          (f['qf-core-ref'] ? '基幹 REF#「' + f['qf-core-ref'] + '」は「分納1」に引き継ぎます。分納2 の REF# は別に入れてください。' : '基幹 REF# は分納ごとに入れます（同じ番号は使えません）。'),
          'これからは分納ごとに進み具合を記録します（見積の行は一覧から消え、分納の行が並びます）。']))) return;
        const d1 = dataBase(); d1.split = 1;
        d1.st = ensureDl(JSON.parse(JSON.stringify(saved || fromTemplate(r.data))));
        if (f['qf-core-ref']) d1.coreId = f['qf-core-ref'];
        if (f['qf-core-ref2']) d1.coreId2 = f['qf-core-ref2'];
        try { const k = JSON.parse(f['qf-cp-keys'] || 'null'); if (k && typeof k === 'object') d1.cpKeys = k; } catch (e) {}
        const j1 = await insertJob({ kind: 'spot', title: base + '（分納1）', customer: r.customer || '', preset_id: pid, data: d1 }); if (!j1) return;
        made.push(j1);
        const d2 = dataBase(); d2.split = 2; d2.st = fromTemplate(r.data);
        const j2 = await insertJob({ kind: 'spot', title: base + '（分納2）', customer: r.customer || '', preset_id: pid, data: d2 });
        if (j2) made.push(j2);
      } else {
        if (sibs.some(j => j.kind === 'regular')) { toast('ℹ️ この見積はレギュラーの進行で管理しています。出荷は［＋ 便］で足してください', 'info', 5000); return; }
        if (sibs.length === 1 && !(sibs[0].data && sibs[0].data.split)) {
          if (!(await conf('分納に分けますか？', ['いまの進行「' + sibs[0].title + '」を「分納1」として、「' + base + '（分納2）」を作ります。']))) return;
          const d0 = jobData(sibs[0]); d0.split = 1;
          if (!(await saveJob(sibs[0].id, { data: d0 }))) return;
        }
        const n = splitsOf(pid).reduce((m, j) => Math.max(m, (j.data && j.data.split) || 0), 0) + 1;
        const d = dataBase(); d.split = n; d.st = fromTemplate(r.data);
        const j = await insertJob({ kind: 'spot', title: base + '（分納' + n + '）', customer: r.customer || '', preset_id: pid, data: d });
        if (j) made.push(j);
      }
      if (!made.length) return;
      // 📦 見積のアドレスとチャットは「分納1」へくっつける（2026-12・ユーザー「見積ありで分納したら、チャットは分納1へ」）
      moveQuoteMail(pid);
      try { const c = client(); if (c) c.from('quote_comments').insert({ preset_id: pid, body: '📦 業務：分納の進行を作りました（' + made.map(j => j.title).join('・') + '）', created_by: me() }).then(() => {}, () => {}); } catch (e) {}
      toast('📦 ' + made.map(j => '「' + j.title + '」').join('') + 'を作りました', 'success', 3500);
      if (_cur && !_cur.kind && _cur.id === pid) close();
      refreshAll();
      if ($('ojModal') && !$('ojModal').hidden) renderJob(); else openJob(encodeURIComponent(made[made.length - 1].id));
    } finally { _splitBusy = false; }
  }
  // 📦 分納をまとめて 1 つの出荷に（2026-12・ユーザーの選択「新しい『分納1+2』を作る」）
  //   選んだ分納（2 つ以上）から新しい進行「〜（分納1+2）」を作る。チェックリストはひな形から作り直し（済みの記録は引き継がない）、
  //   締め切りの日付・基幹 REF#・手がかり（番号は空いている所だけ・コンテナは足し合わせる）・読んだ SI を写す。
  //   メール・チャットは ops-mail-in の op 'splitmerge' で新しい進行へ（アドレスは変わらない）。まとめた分納はしまう（archived・data.mergedInto）
  //   表示は「分納3（1+2）」（2026-12 ユーザー依頼）。data.split＝新しい番号、data.splitLbl＝まとめた番号（'1+2'）のまま＝前にまとめた進行も同じ表示になる
  const splitName = j => !j || !j.data ? '' : '分納' + (j.data.splitLbl ? (j.data.split ? j.data.split + '（' + j.data.splitLbl + '）' : j.data.splitLbl) : (j.data.split || ''));
  function mergeData(picked, r, n) {
    const first = picked[0], d0 = jobData(first);
    const d = { dir: d0.dir || '', mode: d0.mode || '', route: d0.route || '', pol: d0.pol || '', pod: d0.pod || '', note: '', charges: [], ships: [] };
    d.split = n; d.splitLbl = picked.map(j => j.data.splitLbl || j.data.split).join('+');
    d.mergedFrom = picked.map(j => ({ id: j.id, split: j.data.split, title: j.title || '' }));
    d.st = ensureDl(fromTemplate(r ? r.data : jobTplData(first)));
    (d.st.dl || []).forEach(x => {   // チェックポイントの日付：同じ種類で日付の入っている最初の分納から
      if (x.d) return;
      for (const j of picked) { const y = ((j.data.st && j.data.st.dl) || []).find(v => v.k && v.k === x.k && (v.g || 0) === (x.g || 0) && v.d); if (y) { x.d = y.d; if (!x.note && y.note) x.note = y.note; break; } }
    });
    ['coreId', 'coreId2'].forEach(k => { const v = picked.map(j => j.data[k]).find(Boolean); if (v) d[k] = v; });
    const keys = {};
    picked.forEach(j => { const ks = j.data.cpKeys || {}; Object.keys(ks).forEach(g => {
      const a = keys[g] = keys[g] || {}, b = ks[g] || {};
      ['bl', 'bk', 'vs', 'cr'].forEach(k => { if (!a[k] && b[k]) a[k] = b[k]; });
      const ctn = String(a.ctn || '').split(/\s+/).filter(Boolean);
      String(b.ctn || '').split(/\s+/).filter(Boolean).forEach(c => { if (!ctn.includes(c)) ctn.push(c); });
      if (ctn.length) a.ctn = ctn.slice(0, 10).join(' ');
    }); });
    if (Object.keys(keys).length) d.cpKeys = keys;
    const sd = {};
    picked.forEach(j => { const x = j.data.shipDocs || {}; Object.keys(x).forEach(g => { if (!sd[g] && x[g]) sd[g] = x[g]; }); });
    if (Object.keys(sd).length) d.shipDocs = sd;
    return d;
  }
  async function mergeSplits(idA) {
    const j0 = jobById(decodeURIComponent(idA || ''));
    if (!j0 || !j0.preset_id || !(j0.data && j0.data.split)) { toast('⚠️ 分納が見つかりません', 'warn'); return; }
    if (!canSplit() || _splitBusy) return;
    const pid = j0.preset_id, r = rowById(pid);
    const sibs = splitsOf(pid).filter(j => j.kind === 'spot' && j.data && j.data.split);
    if (sibs.length < 2) { toast('ℹ️ まとめられるほかの分納がありません', 'info', 3500); return; }
    const base = r ? baseTitle(r) : String(j0.title || '').replace(/（分納[^（）]*(?:（[^）]*）)?）\s*$/, '');
    const n = sibs.reduce((m, j) => Math.max(m, j.data.split || 0), 0) + 1;   // 新しい番号（まとめたあとに足す分納は、この次の番号になる）
    const box = document.createElement('div'); box.className = 'osm-pick';
    box.innerHTML = '<p class="osm-h">まとめる分納（2 つ以上）</p>' + sibs.map(j => '<label class="osm-row"><input type="checkbox" class="osm-ck" value="' + esc(j.id) + '"' + (j.id === j0.id || sibs.length === 2 ? ' checked' : '') + '> <b>' + esc(splitName(j)) + '</b> <span>' + esc(j.title || '') + '</span></label>').join('') +
      '<label class="osm-tl"><span>新しい進行の名前</span><input type="text" class="osm-title" maxlength="80"></label>';
    const ti = box.querySelector('.osm-title'); let typed = false;
    const picks = () => sibs.filter(j => box.querySelector('.osm-ck[value="' + j.id + '"]').checked);
    const sync = () => { if (!typed) ti.value = base + '（分納' + n + '（' + picks().map(j => j.data.splitLbl || j.data.split).join('+') + '））'; };
    box.addEventListener('change', e => { if (e.target.classList.contains('osm-ck')) sync(); });
    ti.addEventListener('input', () => { typed = true; });
    sync();
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '分納をまとめて 1 つの出荷にしますか？', okLabel: 'まとめる', content: box, lines: [
      '選んだ分納から新しい進行を作り、メール・チャット・手がかりをそこへ移します。',
      '選んだ分納のアドレスはそのまま使えます。今後届くメールも、新しい進行のチャットに入ります。',
      'チェックリストはひな形から作り直します（済みの記録は引き継ぎません）。チェックポイントの日付・基幹 REF#・手がかり（ブッキング・B/L・本船など）は写し、コンテナ番号は足し合わせます。',
      'まとめた分納は一覧から外します（記録は消しません）。'] }) : true;
    if (!ok) return;
    const picked = picks(), title = String(ti.value || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (picked.length < 2) { toast('⚠️ 分納を 2 つ以上選んでください', 'warn', 3500); return; }
    if (!title) { toast('⚠️ 新しい進行の名前を入れてください', 'warn', 3500); return; }
    _splitBusy = true;
    try {
      const nj = await insertJob({ kind: 'spot', title, customer: j0.customer || (r && r.customer) || '', preset_id: pid, data: mergeData(picked, r, n) });
      if (!nj) return;
      // 先にメール（アドレスの付け替え・チャットの移動）。そのあと分納をしまう（関数が「同じ見積の進行か」を確かめるため、順番はこのまま）
      let mail = null;
      if (typeof window.opsMailSplitMerge === 'function') mail = await window.opsMailSplitMerge(picked.map(j => 'j:' + j.id), 'j:' + nj.id);
      let bad = 0;
      for (const j of picked) { const d = jobData(j); d.mergedInto = nj.id; if (!(await saveJob(j.id, { status: 'archived', data: d }))) bad++; }
      try { const c = client(); if (c) c.from('quote_comments').insert({ preset_id: pid, body: '📦 業務：' + picked.map(splitName).join('・') + ' をまとめて「' + title + '」にしました', created_by: me() }).then(() => {}, () => {}); } catch (e) {}
      if (mail && !mail.ok) toast('⚠️ メール・チャットは移せませんでした（' + (mail.error === 'auth' || mail.error === 'login' ? 'ログインし直してください' : mail.error === 'bad_input' || mail.error === '400' ? 'メールの受け口が古いかもしれません' : mail.error) + '）。進行はまとめました', 'warn', 7000);
      else toast('📦 「' + title + '」を作り、' + picked.map(splitName).join('・') + ' をまとめました' + (mail && mail.moved ? '（メール・メモ ' + mail.moved + ' 件を移動）' : ''), 'success', 4500);
      if (bad) toast('⚠️ まとめた分納のうち ' + bad + ' 件を一覧から外せませんでした', 'warn', 5000);
      refreshAll();
      openJobFromList(encodeURIComponent(nj.id));
    } finally { _splitBusy = false; }
  }
  async function regularFromQuote(pidA) {
    const pid = decodeURIComponent(pidA || ''), r = rowById(pid);
    if (!r) { toast('⚠️ 見積が見つかりません', 'warn'); return; }
    if (!canSplit() || _splitBusy) return;
    if (!JOBS.loaded) await loadJobs();
    const sibs = splitsOf(pid);
    const reg = sibs.find(j => j.kind === 'regular');
    if (reg) { if (_cur) close(); openJobFromList(encodeURIComponent(reg.id)); return; }   // もうあるレギュラー＝2 回目からは作業の進み具合
    if (sibs.length === 1 && sibs[0].kind === 'spot') { if (_cur) close(); growJob(sibs[0].id); return; }   // 🌱 見積の進行が 1 件だけ＝その進行をレギュラーに育てる
    if (sibs.length) { toast('ℹ️ この見積は分納 ' + sibs.length + ' 件で管理しています。レギュラーに育てるときは、先に分納を 1 つにまとめてください（分納の案件の画面の ⋯「ほかの分納とまとめる」）', 'info', 7000); return; }
    const f = fieldsOf(r), charges = quoteCharges(r), st0 = savedOf(r), sm0 = st0 ? summary(st0) : null;
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '料金固定のレギュラーにしますか？', okLabel: 'レギュラーにする', lines: [
      '同じ料金で繰り返す取引として、進行「' + baseTitle(r) + '」を作ります。出荷のたびに「便」を足して、便ごとに作業を記録します。',
      st0 ? '見積で進めていた作業（' + sm0.done + '/' + sm0.total + ' 済み）と基幹 REF# は、「便1（元のスポット）」として引き継ぎます。' : '',
      charges.length ? '見積の売単価 ' + charges.length + ' 行を「請求料金の控え（1 便あたり）」に写します。' : '請求料金の控えは、作ったあとに入れられます。',
      '月ごとに料金が変わる取引は、毎回見積を作り直してください（レギュラーは料金が固定のときだけ）。'].filter(Boolean) }) : true;
    if (!ok) return;
    _splitBusy = true;
    try {
      const d = Object.assign({ dir: f['cond-direction'] || '', mode: f['cond-mode'] || '', route: quoteRouteText(r), note: '', charges, ships: [] }, quotePorts(r));
      if (st0) {   // 🌱 見積で進めていた 1 回目の出荷＝便1（見積の記録はそのまま残す）
        d.ships.push(firstShip(st0, f['qf-core-ref'], f['qf-core-ref2'], r.updated_at));
        d.grewFrom = { from: 'quote', at: new Date().toISOString(), by: me() };
      } else if (f['qf-core-ref']) d.coreId = f['qf-core-ref'];
      const j = await insertJob({ kind: 'regular', title: baseTitle(r), customer: r.customer || '', preset_id: pid, data: d }); if (!j) return;
      toast('🔁 レギュラーの進行「' + j.title + '」を作りました' + (st0 ? '（1 回目の出荷を「便1」に引き継ぎ）' : ''), 'success', 3500);
      moveQuoteMail(pid);   // 🔁 見積のアドレスとチャットもレギュラーの進行へ（2026-12）
      if (_cur) close();
      refreshAll(); openJob(encodeURIComponent(j.id));
    } finally { _splitBusy = false; }
  }
  // 🌱 スポットからレギュラーに育てる（2026-12・ユーザーの選択「育てる流れをまとめて直す」）
  //   元のスポットの記録（チェックリスト・基幹 REF#）は「便1（元のスポット）」に引き継ぐ。日付は締め切りの ETD（無ければ記録の日）。
  //   ⚡ スポットの進行は、同じ進行のまま種類だけを変える＝案件アドレス・チャット・ワークスペース・手がかりはそのまま。data.grewFrom に印
  const isoDay = t => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(t || '')); return m ? m[1] : ''; };
  function firstShip(st, ref1, ref2, when) {
    const etd = (dlOf(st).find(x => x.k === 'etd' && x.d) || {}).d || '';
    const sh = { id: newId(), label: '便1', date: etd || isoDay(when) || todayStr(), billed: false, note: '', st: JSON.parse(JSON.stringify(st)), from: 'spot', at: '' };
    if (ref1) sh.coreId = normId(ref1);
    if (ref2) sh.coreId2 = normId(ref2);
    return sh;
  }
  const canGrow = j => !!j && j.kind === 'spot' && j.status !== 'archived' && !(j.preset_id && splitsOf(j.preset_id).length > 1);
  async function growJob(jobId) {
    const j = jobById(jobId); if (!j) return;
    if (!canSplit() || _splitBusy) return;
    if (j.kind !== 'spot') { toast('ℹ️ この進行はもうレギュラーです', 'info', 3000); return; }
    if (!canGrow(j)) { toast('ℹ️ この見積は分納が 2 件以上あります。先に分納を 1 つにまとめてから育ててください（行の ⋯「ほかの分納とまとめる」）', 'info', 7000); return; }
    const sm = summary(j.data.st);
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: 'レギュラーに育てますか？', okLabel: '🔁 レギュラーに育てる', lines: [
      '「' + (j.title || '') + '」を、同じ料金で繰り返す取引（レギュラー）に変えます。',
      'いままでの作業（' + sm.done + '/' + sm.total + ' 済み）と基幹 REF# は「便1（元のスポット）」に引き継ぎます。2 回目からは［＋ 便］で足します。',
      '案件のメールアドレス・チャット・ワークスペース・料金の控えは、そのまま使えます。',
      '料金が出荷ごとに変わる取引は、毎回見積を作るほうが合います（レギュラーは料金が固定のとき）。'] }) : true;
    if (!ok) return;
    _splitBusy = true;
    try {
      const d = jobData(j);
      const sh = firstShip(d.st, d.coreId, d.coreId2, j.created_at);
      if (d.coreRefAi) {   // 🤖 メールから読んだ印・入れない番号も便1へ
        const a = d.coreRefAi; sh.refAi = {};
        [1, 2].forEach(n => { if (a[n] && a[n].v) sh.refAi[n] = a[n]; });
        if (Array.isArray(a.rej) && a.rej.length) sh.refRej = a.rej.slice(-20);
      }
      delete d.coreId; delete d.coreId2; delete d.coreRefAi; delete d.st; delete d.split;
      d.ships = [sh];
      d.grewFrom = { from: 'spot', at: new Date().toISOString(), by: me(), title: j.title || '' };
      const okSave = await saveJob(j.id, { kind: 'regular', status: 'active', data: d });
      if (!okSave) return;
      try { const c = client(); if (c && !HIST.missing) c.from('ops_change_log').insert({ target: 'j:' + j.id, kind: 'edit', item: '進行の種類', v_from: 'スポット', v_to: 'レギュラー（便1＝元のスポット）', q: '', src: '' }).then(() => {}, () => {}); } catch (e) { /* 何もしない */ }
      toast('🔁 「' + (j.title || '') + '」をレギュラーに育てました（いままでの作業は「便1」に）', 'success', 4000);
      if (_cur) close();
      refreshAll(); openJob(encodeURIComponent(j.id));
    } finally { _splitBusy = false; }
  }
  // 分納の進み具合のまとめ（一覧の見出し・見積カードの札・見積のチェックリスト）
  function splitAgg(js) {
    const sums = js.map(j => ({ j, sm: jobSummary(j) }));
    const done = sums.filter(o => o.sm.all).length;
    const open = sums.filter(o => !o.sm.all);
    const over = open.reduce((n, o) => n + o.sm.overdue, 0);
    const nearest = open.map(o => o.sm.nearest).filter(Boolean).sort()[0] || '';
    return { sums, done, open: open.length, over, nearest };
  }
  const splitLbl = j => (j.kind === 'regular' ? '🔁 レギュラー' : j.data && j.data.split ? '📦 ' + splitName(j) : '⚡ スポット');
  function jobsCardHtml(r, js) {
    const a = splitAgg(js), today = todayStr(), idAttr = encodeURIComponent(r.id).replace(/'/g, '%27');
    const segs = a.sums.map(o => '<i class="' + (o.sm.all ? 'is-done' : o.sm.overdue ? 'is-over' : '') + '" title="' + esc(o.j.title) + '"></i>').join('');
    const lbl = js.length > 1 ? '分納 ' + js.length + '件' : splitLbl(js[0]).replace(/^\S+\s/, '');
    const cur = a.sums.find(o => !o.sm.all);
    const nextH = !cur ? '<span class="ops-next is-all">✅ すべて完了</span>'
      : '<span class="ops-next">' + (js.length > 1 ? esc(splitLbl(cur.j).replace(/^\S+\s/, '')) + '：' : '') + (cur.sm.next ? '次：<b>' + esc(cur.sm.next.l) + '</b>' : '作業がありません') +
        (a.nearest ? '<span class="ops-due' + dueCls(a.nearest, today) + '">期限 ' + md(a.nearest) + '</span>' : '') + '</span>';
    return '<div class="ops-card ops-card-jobs' + (cur ? '' : ' is-all') + (a.over ? ' has-over' : '') + '">' +
      '<button type="button" class="ops-chip" onclick="event.stopPropagation();opsOpen(\'' + idAttr + '\')" title="この見積から作った進行の進み具合（押すと一覧を開きます）">' +
        '<span class="ops-lbl">📦 業務</span><span class="ops-segs" aria-hidden="true">' + segs + '</span>' +
        '<span class="ops-n">' + esc(lbl) + (js.length > 1 ? ' · 完了 ' + a.done : '') + '</span>' + nextH +
        (a.over ? '<span class="ops-warn">⚠ 期限切れ ' + a.over + '</span>' : '') +
      '</button></div>';
  }
  // 見積のチェックリストの上：分納の一覧／分ける入口
  function splitSecHtml(pid, ro) {
    const js = splitsOf(pid), today = todayStr(), pidA = esc(encodeURIComponent(pid));
    if (js.length) {
      const reg = js.some(j => j.kind === 'regular');
      return '<section class="opm-split"><h4 class="opm-sec-h">📦 ' + (js.length > 1 ? 'この見積は分納 ' + js.length + ' 件に分かれています' : 'この見積は進行で管理しています') +
        '<small>進み具合は、それぞれの進行に記録します（このチェックリストは使いません）</small></h4><ul class="opm-split-list">' +
        js.map(j => { const sm = jobSummary(j);
          return '<li class="opm-split-i' + (sm.all ? ' is-all' : '') + (sm.overdue ? ' has-over' : '') + '"><b>' + esc(splitLbl(j)) + '</b><span class="opm-split-t">' + esc(j.title) + '</span>' +
            '<span class="opt-prog"><span class="ops-segs" aria-hidden="true">' + segsHtml(j.kind === 'regular' ? (sm.curShip ? sm.curShip.st : { s: [] }) : j.data.st, today) + '</span><b>' + (j.kind === 'regular' ? '便 ' + (sm.ships || 0) : sm.done + '/' + sm.total) + '</b></span>' +
            '<span class="opm-split-n">' + (sm.all ? '✅ 完了' : sm.next ? '次：' + esc(sm.next.l) : '') + '</span>' +
            '<button type="button" class="opm-btn" data-opm="openjob" data-jid="' + esc(j.id) + '">開く</button></li>'; }).join('') + '</ul>' +
        (ro || reg ? '' : '<div class="opm-split-foot"><button type="button" class="opm-btn" data-opm="split" data-pid="' + pidA + '">＋ 分納を追加</button></div>') + '</section>';
    }
    return '';   // 分ける入口は見出しの［⋯］へ（Design 60）
    return '<section class="opm-split is-entry"><div class="opm-split-row"><span class="opm-split-q">何回かに分けて出す・同じ料金で繰り返すときは</span>' +
      '<button type="button" class="opm-btn" data-opm="split" data-pid="' + pidA + '" title="同じ見積の貨物を何回かに分けて出すとき。分納ごとに REF#・作業を記録します">📦 分納に分ける</button>' +
      '<button type="button" class="opm-btn" data-opm="regular" data-pid="' + pidA + '" title="料金が固定で繰り返す取引のとき。出荷のたびに「便」を足します">🔁 レギュラーにする（料金固定）</button></div></section>';
  }

  // ---------- 🔖 見積のルートの会社（出発地側・幹線輸送・到着地側のサブコン）のブックマークを、進行に出す ----------
  function routeCos(r) {
    if (!r) return [];
    const f = fieldsOf(r), out = [], seen = new Set();
    const add = (v, side) => { v = canonName('sv', v); if (!v) return; const k = norm(v); if (seen.has(k)) return; seen.add(k); out.push({ name: v, side }); };
    add(f.z1DefaultSc, '出発地側');
    let routes = [];
    try { routes = JSON.parse(f['z2-routes-data'] || '[]') || []; } catch (e) {}
    const use = routes.filter(x => x && !x.ng && x.enabled !== false);
    if (use.length) use.forEach(x => { add(x.carrier, '幹線輸送'); (Array.isArray(x.segs) ? x.segs : []).forEach(sg => sg && add(sg.carrier, '幹線輸送')); });
    else add(f.z2Carrier, '幹線輸送');
    add(f.z3DefaultSc, '到着地側');
    return out;
  }
  const BMC = new Map();   // 会社名 → { at, rows, err, loading }（5 分は使い回す）
  async function bmLoad(name) {
    const c = client(); if (!c) return;
    const o = BMC.get(name) || {}; if (o.loading) return;
    o.loading = true; BMC.set(name, o);
    try {
      const vs = typeof window.nameVariants === 'function' ? window.nameVariants(['carrier', 'sv'], name) : [name];
      const { data, error } = await c.from('bookmarks').select('id,label,url,carrier,function,note,file_path,file_name')
        .in('carrier', [...new Set([name].concat(vs || []))]).or('url.not.is.null,file_path.not.is.null');
      o.rows = error ? [] : (data || []); o.err = error ? (error.message || 'error') : '';
      const rank = b => (window.bmFnRank ? window.bmFnRank(b.function) : 0), clicks = b => (window.bmClickTotal ? window.bmClickTotal(b.id) : 0);
      o.rows.sort((a, b) => rank(a) - rank(b) || clicks(b) - clicks(a) || String(a.label || '').localeCompare(String(b.label || ''), 'ja'));
    } catch (e) { o.rows = []; o.err = String(e && e.message || e); }
    o.at = Date.now(); o.loading = false;
    if (_cur && $('opmModal') && !$('opmModal').hidden) render();
    if ($('ojModal') && !$('ojModal').hidden) renderJob();
  }
  function bmSecHtml(pid) {
    const r = pid ? rowById(pid) : null, cos = routeCos(r);
    if (!cos.length) return '';
    const logged = typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn();
    const rows = cos.map(co => {
      let chips = '';
      if (!logged) chips = '<span class="opm-bm-note">ログインすると見られます</span>';
      else {
        const o = BMC.get(co.name);
        if (!o || (!o.loading && Date.now() - (o.at || 0) > 300000)) { setTimeout(() => bmLoad(co.name), 0); chips = '<span class="opm-bm-note">読み込み中…</span>'; }
        else if (o.loading && !o.rows) chips = '<span class="opm-bm-note">読み込み中…</span>';
        else if (o.err) chips = '<span class="opm-bm-note">読み込めませんでした</span>';
        else if (!o.rows.length) chips = '<span class="opm-bm-note">まだブックマークがありません</span>';
        else chips = o.rows.slice(0, 8).map(b => b.file_path
          ? '<button type="button" class="opm-bm-chip is-file" data-bm-click="' + esc(b.id) + '" data-opm="bmfile" data-oj="bmfile" data-path="' + esc(encodeURIComponent(b.file_path)) + '" title="' + esc(b.note || b.label || '') + '">📎 ' + esc(b.label || b.file_name || '') + '</button>'
          : '<a class="opm-bm-chip" data-bm-click="' + esc(b.id) + '" href="' + esc(b.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(b.note || b.url || '') + '">' + esc(b.label || b.url) + '</a>').join('') +
          (o.rows.length > 8 ? '<button type="button" class="opm-link" data-opm="bmall" data-oj="bmall" data-name="' + esc(co.name) + '">すべて（' + o.rows.length + '）</button>' : '');
      }
      return '<li class="opm-bm-row"><span class="opm-bm-co"><small>' + esc(co.side) + '</small><b>' + esc(co.name) + '</b></span><span class="opm-bm-chips">' + chips + '</span>' +
        (logged ? '<button type="button" class="opm-bm-add" data-opm="bmadd" data-oj="bmadd" data-name="' + esc(co.name) + '" title="「' + esc(co.name) + '」のブックマークを追加">＋</button>' : '') + '</li>';
    }).join('');
    return '<div class="opm-bm oid-bm"><h4 class="opm-sec-h">🔖 ルートの会社のリンク<small>見積のルートに入れたサブコン・キャリアのブックマーク</small></h4><ul class="opm-bm-list">' + rows + '</ul></div>';
  }
  window.opsRouteCos = pid => routeCos(rowById(pid));

  // ---------- 一覧に並べる「進行」（見積から＋スポット＋レギュラー） ----------
  function collect() {
    const linked = new Set(JOBS.list.map(j => j.preset_id).filter(Boolean));   // 進行に紐づけた見積は、進行の側で 1 件として出す
    const qs = rowsAll().filter(r => isTarget(r) && !linked.has(r.id)).map(r => {
      const f = (r.data && r.data.fields) || {};
      const pend = ovrOf('q:' + r.id);   // ［次を完了］の取り消し待ち：見た目だけ先に変える
      const st = pend ? pend.st : stateOf(r);
      return { src: 'quote', key: 'q:' + r.id, id: r.id, title: caseTitle(r), customer: r.customer || '', mode: f['cond-mode'] || '', dir: f['cond-direction'] || '', updated: r.updated_at || '', st, sm: summary(st), started: !!savedOf(r) || !!pend, r };
    });
    const js = JOBS.list.filter(j => j.status !== 'archived').map(j0 => {
      const pj = ovrOf('j:' + j0.id), j = pj ? pj.job : j0;
      const sm = jobSummary(j);
      const st = j.kind === 'regular' ? (sm.curShip ? sm.curShip.st : { s: [] }) : j.data.st;
      return { src: j.kind, key: 'j:' + j.id, id: j.id, title: j.title || '', customer: j.customer || '', mode: j.data.mode || '', dir: j.data.dir || '', updated: j.updated_at || '', st, sm, started: true, job: j0 };
    });
    return js.concat(qs);
  }
  function weekStr() { const t = new Date(); t.setDate(t.getDate() + 7); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }
  function groupsOf(all) {
    const today = todayStr(), wk = weekStr(), tmr = addDays(today, 1);
    const active = all.filter(x => !x.sm.all);
    return {
      active,
      over: active.filter(x => x.sm.overdue),
      // 「今日・明日」（Design 53：締め切り 48h と意味をそろえる）
      today: active.filter(x => !x.sm.overdue && x.sm.nearest && x.sm.nearest <= tmr),
      week: active.filter(x => !x.sm.overdue && x.sm.nearest && x.sm.nearest <= wk),
      nodue: active.filter(x => !x.sm.nearest),
      mine: active.filter(x => mineOf(x)),
      done: all.filter(x => x.sm.all),
      all,
      _today: today,
    };
  }
  const mineOf = x => { const m = me(); return !!m && stsOf(x).some(o => (o.st.s || []).some(s => !s.d && s.who === m)); };
  // ---------- 👥 メンバーごと（2026-12・ユーザーの選択「①と②の両方」）：作業カードの担当（x.who）・期限（x.due）・状態（x.w）を数えるだけ ----------
  const whoHas = (x, m) => stsOf(x).some(o => (o.st.s || []).some(s => !s.d && s.who === m));
  // 案件の一覧の、まだ済んでいない作業（その人の分・m を省くと全部）
  function openStepsOf(list, m) {
    const out = [];
    list.forEach(x => { if (x.sm.all) return; stsOf(x).forEach(o => (o.st.s || []).forEach(s => { if (!s.d && (m === undefined || (s.who || '') === m)) out.push({ s, x }); })); });
    return out;
  }
  // 担当の選択欄：すべて・自分・担当なし・ボール＋メンバー（残りの作業の数つき）
  function whoOpts(all) {
    const act = all.filter(x => !x.sm.all), cnt = {};
    openStepsOf(act).forEach(o => { const w = o.s.who || ''; if (w) cnt[w] = (cnt[w] || 0) + 1; });
    const ms = [...new Set(members().concat(Object.keys(cnt)))].filter(w => w && w !== AUTO_BY && w !== 'auto:ai');
    ms.sort((a, b) => String(nameOf(a)).localeCompare(String(nameOf(b)), 'ja'));
    if (TAB.who.indexOf('m:') === 0 && !ms.includes(TAB.who.slice(2))) ms.push(TAB.who.slice(2));
    return WHO_F.concat(ms.map(w => ['m:' + w, '👤 ' + nameOf(w) + '（' + (cnt[w] || 0) + '）']));
  }
  // 👥 負担の表示：人ごとの数＋今週の山（人 × 日）
  function loadHtml(all, today) {
    const act = all.filter(x => !x.sm.all), tmr = addDays(today, 1), wk = addDays(today, 7), ago = Date.now() - 7 * 864e5;
    const P = {};
    const per = w => P[w] || (P[w] = { w, cases: new Set(), n: 0, over: 0, soon: 0, week: 0, later: 0, wait: 0, doing: 0, done7: 0, day: {} });
    openStepsOf(act).forEach(({ s, x }) => {
      const p = per(s.who || ''); p.n++; p.cases.add(x.key);
      if (s.due && s.due < today) p.over++; else if (s.due && s.due <= tmr) p.soon++; else if (s.due && s.due <= wk) p.week++; else p.later++;
      if (s.w === 'wait') p.wait++; else if (s.w === 'doing') p.doing++;
      if (s.due) { const k = s.due < today ? 'over' : s.due; p.day[k] = (p.day[k] || 0) + 1; }
    });
    all.forEach(x => (x.src === 'regular' ? (x.job.data.ships || []).map(sh => sh.st) : [x.st]).forEach(st => ((st && st.s) || []).forEach(s => {
      if (s.d && s.by && s.by !== AUTO_BY && s.by !== 'auto:ai' && s.at && new Date(s.at).getTime() >= ago) per(s.by).done7++;
    })));
    members().forEach(w => { if (w) per(w); });
    const rows = Object.values(P).filter(p => p.w !== AUTO_BY && p.w !== 'auto:ai' && (p.w || p.n));
    rows.sort((a, b) => (!a.w) - (!b.w) || b.over - a.over || b.n - a.n || String(nameOf(a.w)).localeCompare(String(nameOf(b.w)), 'ja'));
    if (!rows.length) return '<div class="opt-empty">まだ数える作業がありません。</div>';
    const mx = Math.max(1, ...rows.map(p => p.n));
    const go = (p, f, lbl) => '<button type="button" class="old-go" data-opt="loadwho" data-w="' + esc(p.w) + '"' + (f ? ' data-f="' + f + '"' : '') + ' title="' + esc((p.w ? nameOf(p.w) : '担当なし') + 'の作業を一覧で見る') + '">' + lbl + '</button>';
    const seg = (n, c, t) => n ? '<i class="old-' + c + '" style="width:' + (100 * n / mx).toFixed(1) + '%" title="' + t + ' ' + n + '"></i>' : '';
    let h = '<section class="old"><div class="old-box"><h3 class="old-h">👥 メンバーの負担 <small>作業カードの担当・期限・状態を数えています（重さは数えず 1 つ＝1）</small></h3>' +
      '<table class="old-t"><thead><tr><th>メンバー</th><th class="n">案件</th><th class="n">残りの作業</th><th>期限の内訳</th><th class="n">返事待ち</th><th class="n">7日で済ませた</th></tr></thead><tbody>' +
      rows.map(p => '<tr' + (p.w ? '' : ' class="is-none"') + '><td>' + go(p, '', p.w ? '👤 ' + esc(nameOf(p.w)) : '（担当なし）') + '</td><td class="n">' + p.cases.size + '</td><td class="n"><b>' + p.n + '</b></td>' +
        '<td><div class="old-stk">' + seg(p.over, 'over', '期限切れ') + seg(p.soon, 'soon', '今日・明日') + seg(p.week, 'week', '7日以内') + seg(p.later, 'later', 'それより先・期限なし') + '</div>' + (p.over ? '<span class="old-ov">⚠ ' + p.over + '</span>' : '') + '</td>' +
        '<td class="n">' + (p.w ? p.wait : '—') + '</td><td class="n">' + (p.w ? p.done7 : '—') + '</td></tr>').join('') + '</tbody></table>' +
      '<div class="old-lg"><span class="old-over">期限切れ</span><span class="old-soon">今日・明日</span><span class="old-week">7日以内</span><span class="old-later">それより先・期限なし</span></div></div>';
    const days = []; for (let i = 0; i < 7; i++) days.push(addDays(today, i));
    const WD = '日月火水木金土', wd = d => WD[new Date(d + 'T00:00:00').getDay()];
    const lv = n => !n ? 0 : n >= 4 ? 3 : n >= 2 ? 2 : 1;
    const hr = rows.filter(p => p.n);
    h += '<div class="old-box"><h3 class="old-h">📅 今週の山 <small>期限の来る作業の数・押すとその人の一覧</small></h3>' +
      (hr.length ? '<div class="old-heat-w"><table class="old-heat"><thead><tr><th></th><th class="is-over">期限切れ</th>' + days.map(d => '<th>' + md(d) + ' ' + wd(d) + '</th>').join('') + '</tr></thead><tbody>' +
        hr.map(p => '<tr><th>' + (p.w ? esc(nameOf(p.w)) : '担当なし') + '</th>' + ['over'].concat(days).map(d => { const n = p.day[d] || 0;
          return '<td class="' + (d === 'over' ? (n ? 'h-over' : 'h0') : 'h' + lv(n)) + '">' + (n ? go(p, d === 'over' ? 'over' : '', (d === 'over' ? '⚠' : '') + n) : '') + '</td>'; }).join('') + '</tr>').join('') +
        '</tbody></table></div>' : '<p class="old-none">期限の来る作業はありません。</p>') +
      '<p class="old-note">偏りがあれば、作業カードの［担当を変える］で振り直せます。</p></div></section>';
    return h;
  }
  // 一覧の 1 件に含まれるチェックリスト（レギュラーは済んでいない便のすべて）
  function stsOf(x) {
    if (x.src === 'regular') return (x.job.data.ships || []).filter(sh => !summary(sh.st).all).map(sh => ({ st: sh.st, ship: sh }));
    return [{ st: x.st, ship: null }];
  }
  // 全進行の締め切り（済み・日付なし・予定日が過ぎたものは除く）
  function collectDl(all) {
    const today = todayStr(), out = [];
    (all || collect()).filter(x => !x.sm.all).forEach(x => stsOf(x).forEach(o => allDls(o.st).forEach(d => {
      const state = dlState(o.st, d, today);
      if (state === 'over' || state === 'soon' || state === 'later') out.push({ x, ship: o.ship, st: o.st, d, state });
    })));
    out.sort((a, b) => (a.state === 'over' ? 0 : 1) - (b.state === 'over' ? 0 : 1) || a.d.d.localeCompare(b.d.d));
    return out;
  }
  function renderBand() {
    const dash = $('qpDashboard'); if (!dash) return;
    let band = $('opsBand');
    if (!band) {
      band = document.createElement('div'); band.id = 'opsBand'; band.className = 'ops-band'; band.setAttribute('role', 'group'); band.setAttribute('aria-label', '受注後の業務');
      const anchor = $('dtFollow') || $('dtChips');
      if (anchor) anchor.after(band);
      else { const lw = $('qpdListWrap'); if (!lw) return; lw.before(band); }
      band.addEventListener('click', e => { const b = e.target.closest('[data-ops-list]'); if (b) opsGoTab(b.dataset.opsList); });
    }
    const g = groupsOf(collect());
    if (!g.all.length) { band.hidden = true; band.innerHTML = ''; return; }
    band.hidden = false;
    band.innerHTML = '<span class="ops-band-l" title="受注した案件・スポット・レギュラーの、手配から請求までの作業の進み具合">📦 進行</span>' +
      '<button type="button" class="ops-band-b" data-ops-list="active">進行中 <b>' + g.active.length + '</b></button>' +
      (g.over.length ? '<button type="button" class="ops-band-b is-over" data-ops-list="over">⚠ 期限切れ <b>' + g.over.length + '</b></button>' : '') +
      (g.today.length ? '<button type="button" class="ops-band-b is-today" data-ops-list="today">今日・明日 <b>' + g.today.length + '</b></button>' : '') +
      (() => { const dl = collectDl(g.all), n = dl.filter(o => o.state !== 'later').length, ov = dl.some(o => o.state === 'over');
        return n ? '<button type="button" class="ops-band-b ' + (ov ? 'is-over' : 'is-today') + '" data-ops-list="dl" title="CY カット・搬入締め切り・ETA など（過ぎたもの・今日・明日）">⛳ チェックポイント 48時間以内 <b>' + n + '</b></button>' : ''; })() +
      '<button type="button" class="ops-band-b" data-ops-list="done">完了 <b>' + g.done.length + '</b></button>' +
      '<button type="button" class="ops-band-go" data-ops-list="active">進行管理を開く ›</button>';
  }

  // ---------- ④「📦 進行管理」タブ（#tab-ops・独立した画面） ----------
  const TAB = { f: 'active', src: '', q: '', sort: 'due', dir: '', who: '', due: '', loading: false, asked: false, view: 'week', cal: 'month', cur: '', wk: '', wkExp: '', more: '', hmore: false, vmore: false, fsOpen: false, qOpen: false, refEdit: '', refVal: '', ttlEdit: '', ttlVal: '' };
  // 数字の箱（Design 53：「今日まで」→「今日・明日」）。mine／nodue／all は旧い呼び出し（opsGoTab）のため残す
  const FILTERS = [['active', '進行中'], ['over', '期限切れ'], ['today', '今日・明日'], ['week', '7日以内'], ['dl', '⛳ チェックポイント'], ['mine', '👤 自分の担当'], ['nodue', '期限なし'], ['done', '完了'], ['all', 'すべて']];
  const SRCS = [['', 'すべて'], ['quote', '見積から'], ['spot', 'スポット'], ['regular', 'レギュラー']];
  const SORTS = [['due', '期限の近い順'], ['dir', '輸出・輸入で分ける'], ['who', '担当ごとに分ける'], ['progress', '進み具合の少ない順'], ['updated', '更新が新しい順'], ['name', '案件名順']];
  const DIR_F = [['', 'すべて'], ['exp', '輸出'], ['imp', '輸入']];
  const WHO_F = [['', 'すべて'], ['me', '自分'], ['none', '担当なし'], ['ball', '🏐 ボールが相手側']];
  // 前に出す状態の札は 4 つ（進行中・期限切れ・今日・明日・⛳ 48時間以内）。7日以内・完了・すべては「絞り込み ▾」の中（Design 63）
  const STATE_F = [['week', '7日以内'], ['done', '完了'], ['all', 'すべて']];
  const VIEW_MORE = [['cal', '🗓 月', '月のカレンダー'], ['tree', '🌳 系譜', 'お客様 › 輸送モード › 品物 でまとめる'], ['load', '👥 負担', 'メンバーごとの残りの作業・今週の山']];
  const DUE_F = [['', 'すべて'], ['nodue', '期限なし']];
  // 表示（週／月／一覧／系譜）：開いたら必ず「週」。ほかに変えたら、その日のうちだけ覚える（Design 61 確認 1）
  const VIEW_KEY = 'opsView_v1';
  try { const v = JSON.parse(localStorage.getItem(VIEW_KEY) || 'null'); const t = new Date(), d = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); if (v && v.d === d && ['week', 'cal', 'list', 'tree', 'load'].includes(v.v)) TAB.view = v.v; } catch (e) {}
  function setView(v) { TAB.view = v; if (v === 'cal') TAB.cal = 'month'; try { localStorage.setItem(VIEW_KEY, JSON.stringify({ d: todayStr(), v })); } catch (e) {} }
  const tabActive = () => { const t = $('tab-ops'); return !!(t && t.classList.contains('active')); };
  const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  // 輸出入の向き（往復は両方に当てはまる）
  const dirKind = x => { const d = String(x.dir || ''); return d === 'export' ? 'exp' : d === 'import' ? 'imp' : d === 'export_import' ? 'ei' : d === 'import_export' ? 'ie' : ''; };
  const dirHit = (x, f) => { const k = dirKind(x); return !f || k === f || ((k === 'ei' || k === 'ie') && (f === 'exp' || f === 'imp')); };
  const dirLbl = x => ({ exp: '輸出', imp: '輸入', ei: '往復（輸出→輸入）', ie: '往復（輸入→輸出）' })[dirKind(x)] || '';
  // 次の作業の担当（レギュラーはいまの便）
  const nextWho = x => (x.sm.next && x.sm.next.who) || '';
  function sortRows(list) {
    const k = TAB.sort;
    return list.slice().sort((a, b) => {
      if (k === 'progress') return (a.sm.done / (a.sm.total || 1)) - (b.sm.done / (b.sm.total || 1));
      if (k === 'updated') return String(b.updated || '').localeCompare(String(a.updated || ''));
      if (k === 'name') return String(a.title).localeCompare(String(b.title), 'ja');
      // 期限の近い順（輸出・輸入で分けるときも束の中はこの順）：期限切れ → 期限の早い順 → 期限なしは下にまとめる
      return (b.sm.overdue ? 1 : 0) - (a.sm.overdue ? 1 : 0) || (a.sm.nearest || '9999').localeCompare(b.sm.nearest || '9999') ||
        (a.sm.all ? 1 : 0) - (b.sm.all ? 1 : 0);
    });
  }
  // ［✓ 次を完了］：押すと見た目だけ先に変え、5 秒たって取り消されなかったら保存する（Design 53）
  let PEND = null;   // { key, kind:'quote'|'job', id, st|job, label, next, ref, until, timer, tick, commit() }
  const undoMs = () => (typeof window.__opsUndoMs === 'number' ? window.__opsUndoMs : 5000);
  function pendClear() { if (!PEND) return null; const p = PEND; clearTimeout(p.timer); clearInterval(p.tick); PEND = null; return p; }
  const CMT = {};   // 保存中（確定した［次を完了］）：保存が終わるまで見た目を保つ
  function pendFlush() {
    const p = pendClear(); if (!p) return null;
    CMT[p.key] = p;
    p.done = Promise.resolve().then(() => p.commit()).catch(() => {}).then(() => { if (CMT[p.key] === p) delete CMT[p.key]; refreshAll(); });
    return p;
  }
  // 取り消し待ち・保存中の分があれば、保存が終わってから開く（見積なしの進行の画面は保存済みの内容から描くため）
  const afterFlush = fn => { pendFlush(); const ps = Object.keys(CMT).map(k => CMT[k].done).filter(Boolean); return ps.length ? Promise.all(ps).then(fn) : fn(); };
  const ovrOf = key => (PEND && PEND.key === key ? PEND : CMT[key] || null);
  function pendUndo() { const p = pendClear(); if (!p) return; refreshAll(); toast('↩ 「' + p.label + '」の完了を取り消しました', 'info', 2500); }
  function pendStart(p) {
    pendFlush();   // 前の分はその場で確定
    p.until = Date.now() + undoMs();
    PEND = p;
    p.timer = setTimeout(() => { if (PEND === p) pendFlush(); }, undoMs());
    p.tick = setInterval(() => { const n = $('optUndoN'); if (n && PEND === p) n.textContent = Math.max(0, Math.ceil((p.until - Date.now()) / 1000)); }, 250);
    refreshAll();
  }
  window.addEventListener('pagehide', () => pendFlush());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') pendFlush(); });
  window.opsFlushPending = pendFlush;
  // Design 63：一覧の行は、どこを押しても開く（中のボタン・入力欄はそれぞれの動きだけ・文字を選んでいるときは開かない）
  function rowClick(e) {
    const li = e.target.closest && e.target.closest('.opt-row[data-key]'); if (!li) return;
    if (e.target.closest('a, button, input, select, textarea, label, .opt-ttl-edit, .opt-ref-edit, .opt-undo')) return;
    const sel = window.getSelection ? getSelection() : null;
    if (sel && !sel.isCollapsed && String(sel).trim() && li.contains(sel.anchorNode)) return;
    const g = li.querySelector('.opt-go'); if (g) g.click();
  }
  function ensureTab() {
    const root = $('opsRoot'); if (!root || root.dataset.wired) return root;
    root.dataset.wired = '1';
    // タブを離れたら、取り消し待ちの［次を完了］はその場で確定
    try { new MutationObserver(() => { if (!tabActive()) pendFlush(); }).observe($('tab-ops'), { attributes: true, attributeFilter: ['class'] }); } catch (e) {}
    document.addEventListener('click', e => {
      if (!TAB.more && !TAB.hmore && !TAB.vmore) return;
      if (e.target.closest('.opt-rmenu, [data-opt="rmore"], [data-opt="hmore"], [data-opt="vmore"], .opt-hmenu')) return;
      TAB.more = ''; TAB.hmore = false; TAB.vmore = false; if (tabActive()) renderTab();
    });
    root.addEventListener('keydown', e => { if (e.key === 'Escape' && (TAB.more || TAB.hmore || TAB.vmore)) { TAB.more = ''; TAB.hmore = false; TAB.vmore = false; renderTab(); } });
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-opt]'); if (!b) { rowClick(e); return; }
      if (b.closest('.opt-rmenu, .opt-hmenu') && b.dataset.opt !== 'rmore' && b.dataset.opt !== 'hmore') { TAB.more = ''; TAB.hmore = false; }
      const a = b.dataset.opt, id = b.dataset.id;
      if (a === 'list' || a === 'job') _navKey = a + '|' + id;   // チェックリストの［‹］［›］の今の位置
      if (a === 'f') { setF(b.dataset.f); setView('list'); renderTab(); }
      else if (a === 'src') { TAB.src = b.dataset.src; renderTab(); }
      else if (a === 'list') { pendFlush(); opsOpen(id); }
      else if (a === 'ws') {
        pendFlush();
        if (b.dataset.src === 'quote') { opsOpen(id); wsOpen(true); }
        else afterFlush(() => {
          const j = jobById(decodeURIComponent(id)); if (!j) return;
          if (j.kind === 'regular') { const ri = regularInfo(j), sh = ri.cur || ri.ships[ri.ships.length - 1]; if (!sh) { openJob(id); return; } openJobSteps(j.id, sh.id); }
          else openJobSteps(j.id);
          wsOpen(true);
        });
      }
      else if (a === 'quote') { pendFlush(); openQuote(id); }
      else if (a === 'next') quickDone(id, b);
      else if (a === 'job') afterFlush(() => openJobFromList(id));
      else if (a === 'jnext') quickDoneJob(id, b);
      else if (a === 'undo') pendUndo();
      else if (a === 'refedit') {
        const kd = b.dataset.kind, iid = decodeURIComponent(id), k = kd + ':' + iid + ':' + b.dataset.n;
        if (TAB.refEdit !== k) { const L = idLegs(kd, iid).find(v => v.n === +b.dataset.n); TAB.refEdit = k; TAB.refVal = ID_MASK && L && L.dir ? (L.dir === 'import' ? 'IMP' : 'EXP') : ''; }
        renderTab(); refFocus();
      }
      else if (a === 'ttledit') {
        const src = b.dataset.src, iid = decodeURIComponent(id), k = (src === 'quote' ? 'q:' : 'j:') + iid, P = ttlParts(src, iid);
        if (!P || P.ro) return;
        if (TAB.ttlEdit !== k) { TAB.ttlEdit = k; TAB.ttlVal = P.val; }
        TAB.more = ''; renderTab(); ttlFocus();
      }
      else if (a === 'ttlcancel') { TAB.ttlEdit = ''; TAB.ttlVal = ''; renderTab(); }
      else if (a === 'ttlsave') ttlSave(b.dataset.src, id);
      else if (a === 'refcancel') { TAB.refEdit = ''; TAB.refVal = ''; renderTab(); }
      else if (a === 'refsave') refSave(b.dataset.kind, id, +b.dataset.n);
      else if (a === 'ship') afterFlush(() => addShip(id));
      else if (a === 'split') afterFlush(() => splitFromQuote(id));
      else if (a === 'splitmerge') afterFlush(() => mergeSplits(id));
      else if (a === 'grow') afterFlush(() => growJob(decodeURIComponent(id)));
      else if (a === 'new') openCreate();
      else if (a === 'dash') goDash();
      else if (a === 'reload') { pendFlush(); reload(); }
      else if (a === 'manual') { TAB.hmore = false; manualOpen({ cust: '' }); }
      else if (a === 'help') { if (TAB.hmore) { TAB.hmore = false; renderTab(); } const l = root.querySelector('.opt-lead'); if (l) { l.hidden = !l.hidden; b.setAttribute('aria-expanded', String(!l.hidden)); } }
      else if (a === 'chipx') { chipOff(b.dataset.k); renderTab(); }
      else if (a === 'chipclr') { ['f', 'src', 'dir', 'who', 'due', 'q', 'sort'].forEach(chipOff); renderTab(); }
      else if (a === 'fs') { TAB.fsOpen = !TAB.fsOpen; renderTab(); }
      else if (a === 'fsclose') { TAB.fsOpen = false; renderTab(); }
      else if (a === 'qopen') { TAB.qOpen = !TAB.qOpen; renderTab(); if (TAB.qOpen) { const qi = $('optQ'); if (qi) qi.focus(); } }
      else if (a === 'dlopen') afterFlush(() => { if (b.dataset.src === 'quote') opsOpen(id); else openJobSteps(decodeURIComponent(id), b.dataset.ship || ''); });
      else if (a === 'view') { TAB.vmore = false; setView(b.dataset.v); renderTab(); }
      else if (a === 'vmore') { TAB.vmore = !TAB.vmore; TAB.hmore = false; renderTab(); }
      else if (a === 'loadwho') { setView('list'); TAB.who = b.dataset.w ? 'm:' + b.dataset.w : 'none'; TAB.f = b.dataset.f || 'active'; TAB.due = ''; renderTab(); }
      else if (a === 'wknav') { TAB.wk = addDays(TAB.wk || todayStr(), 7 * (+b.dataset.d)); TAB.wkExp = ''; renderTab(); }
      else if (a === 'wktoday') { TAB.wk = ''; TAB.wkExp = ''; renderTab(); }
      else if (a === 'wkexp') { TAB.wkExp = b.dataset.d; renderTab(); }
      else if (a === 'wkopen') wkOpen(b);
      else if (a === 'hmore') { TAB.hmore = !TAB.hmore; TAB.more = ''; renderTab(); }
      else if (a === 'rmore') { TAB.more = TAB.more === b.dataset.k ? '' : b.dataset.k; TAB.hmore = false; renderTab(); }
      else if (a === 'linscope') { LIN.scope = b.dataset.v; linSave(); renderTab(); }
      else if (a === 'linhidedone') { LIN.hideDone = !LIN.hideDone; linSave(); renderTab(); }
      else if (a === 'linmv') { const i = +b.dataset.i, j = i + (+b.dataset.d); const l = LIN.lv; [l[i], l[j]] = [l[j], l[i]]; LIN.open.clear(); LIN.touched = false; linSave(); renderTab(); }
      else if (a === 'lindel') { LIN.lv.splice(+b.dataset.i, 1); LIN.open.clear(); LIN.touched = false; linSave(); renderTab(); }
      else if (a === 'linreset') { LIN.lv = LIN_DEF.slice(); LIN.open.clear(); LIN.touched = false; linSave(); renderTab(); }
      else if (a === 'linopen') { LIN.touched = true; LIN.open.clear(); if (b.dataset.v === '1') linAllPaths(collect()).forEach(p => LIN.open.add(p)); renderTab(); }
      else if (a === 'calmode') { TAB.cal = b.dataset.v; renderTab(); }
      else if (a === 'calnav') { calNav(+b.dataset.d); renderTab(); }
      else if (a === 'caltoday') { TAB.cur = todayStr(); renderTab(); }
      else if (a === 'calday') { TAB.cur = b.dataset.d; TAB.wk = b.dataset.d; TAB.wkExp = ''; setView('week'); renderTab(); }
      else if (a === 'calhol') { HOL.on[b.dataset.k] = !HOL.on[b.dataset.k]; holSave(); renderTab(); }
    });
    root.addEventListener('input', e => { if (e.target.classList.contains('opt-ref-in')) { idMaskInput(e.target, e); TAB.refVal = e.target.value; } });
    root.addEventListener('input', e => { if (e.target.classList.contains('opt-ttl-in')) TAB.ttlVal = e.target.value; });
    root.addEventListener('keydown', e => {
      const t = e.target; if (!t.classList || !t.classList.contains('opt-ttl-in') || e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') { e.preventDefault(); const w = t.closest('.opt-ttl-edit'); TAB.ttlVal = t.value; ttlSave(w.dataset.src, w.dataset.id); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); TAB.ttlEdit = ''; TAB.ttlVal = ''; renderTab(); }
    });
    root.addEventListener('keydown', e => {
      const t = e.target; if (!t.classList || !t.classList.contains('opt-ref-in') || e.isComposing) return;
      if (e.key === 'Enter') { e.preventDefault(); const w = t.closest('.opt-ref-edit'); refSave(w.dataset.kind, w.dataset.id, +w.dataset.n); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); TAB.refEdit = ''; TAB.refVal = ''; renderTab(); }
    });
    root.addEventListener('toggle', e => {
      const d = e.target; if (!d.classList || !d.classList.contains('oln-d')) return;
      if (!LIN.touched) { LIN.touched = true; root.querySelectorAll('details.oln-d[open]').forEach(x => LIN.open.add(x.dataset.path)); }
      if (d.open) LIN.open.add(d.dataset.path); else LIN.open.delete(d.dataset.path);
    }, true);
    root.addEventListener('input', e => { if (e.target.id === 'optQ' && !e.isComposing) { TAB.q = e.target.value; renderTab(true); } });
    root.addEventListener('compositionend', e => { if (e.target.id === 'optQ') { TAB.q = e.target.value; renderTab(true); } });
    root.addEventListener('change', e => {
      const t = e.target;
      if (t.id === 'olnAdd' && t.value) { LIN.lv.push(t.value); LIN.open.clear(); LIN.touched = false; linSave(); renderTab(); return; }
      if (t.id === 'optSort') { TAB.sort = t.value; renderTab(); }
      else if (t.id === 'optF') { TAB.f = t.value || 'active'; renderTab(); }
      else if (t.id === 'optDir') { TAB.dir = t.value; renderTab(); }
      else if (t.id === 'optWho') { TAB.who = t.value; if (TAB.f === 'dl') TAB.f = 'active'; renderTab(); }
      else if (t.id === 'optDue') { TAB.due = t.value; if (TAB.f === 'dl') TAB.f = 'active'; renderTab(); }
    });
    return root;
  }
  // 旧い絞り込み（自分の担当・期限なし・すべて）は、担当・期限の選択欄へ置き換える
  function setF(f) {
    if (f === 'mine') { TAB.who = 'me'; TAB.f = 'active'; }
    else if (f === 'nodue') { TAB.due = 'nodue'; TAB.f = 'active'; }
    else if (f === 'all') TAB.f = 'all';
    else TAB.f = f;
  }
  function filterBar(all0, isCal) {
    const nSrc = k => (k ? all0.filter(x => x.src === k).length : all0.length);
    const sel = (id, lbl, opts, v) => '<label class="opt-sel"><span>' + lbl + '：</span><select id="' + id + '" aria-label="' + lbl + '">' + opts.map(o => '<option value="' + o[0] + '"' + (v === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>';
    const nOn = (TAB.src ? 1 : 0) + (TAB.dir ? 1 : 0) + (TAB.who ? 1 : 0) + (TAB.due ? 1 : 0) + (STATE_F.some(o => o[0] === TAB.f) ? 1 : 0);
    const seg = '<div class="opt-seg opt-seg-src" role="group" aria-label="種類">' + SRCS.map(sv =>
      '<button type="button" class="opt-seg-b' + (TAB.src === sv[0] ? ' is-on' : '') + '" data-opt="src" data-src="' + sv[0] + '" aria-pressed="' + (TAB.src === sv[0]) + '">' + sv[1] + ' <b>' + nSrc(sv[0]) + '</b></button>').join('') + '</div>';
    return '<div class="opt-bar' + (isCal ? ' is-cal' : '') + (TAB.fsOpen ? ' fs-open' : '') + (TAB.qOpen || TAB.q ? ' q-open' : '') + '">' +
      // 表示は［📅 週｜☰ 一覧｜ほかの見方 ▾］（月・系譜・負担は ▾ の中・Design 63）
      '<div class="opt-seg opt-seg-view opt-view" role="group" aria-label="表示">' +
        [['week', '📅 週', '📅 週', '今日から 7 日の作業・チェックポイント'], ['list', '☰ 一覧', '☰ 一覧', '']].map(v =>
          '<button type="button" class="opt-seg-b opt-view-b opt-view-' + v[0] + (TAB.view === v[0] ? ' is-on' : '') + '" data-opt="view" data-v="' + v[0] + '" aria-pressed="' + (TAB.view === v[0]) + '"' + (v[3] ? ' title="' + v[3] + '"' : '') + ' aria-label="' + v[1].replace(/^\S+\s/, '') + '"><span class="opt-v-l">' + v[1] + '</span><span class="opt-v-s">' + (v[2] || v[1]) + '</span></button>').join('') +
        (() => { const cur = VIEW_MORE.find(v => v[0] === TAB.view);
          return '<span class="opt-vmore-w"><button type="button" class="opt-seg-b opt-vmore' + (cur ? ' is-on' : '') + '" data-opt="vmore" aria-haspopup="menu" aria-expanded="' + !!TAB.vmore + '" title="月・系譜・負担の表示">' + (cur ? '<span class="opt-v-l">' + cur[1] + ' ▾</span><span class="opt-v-s">' + cur[1] + ' ▾</span>' : '<span class="opt-v-l">ほかの見方 ▾</span><span class="opt-v-s">ほか ▾</span>') + '</button>' +
            (TAB.vmore ? '<span class="opt-hmenu opt-vmenu" role="menu">' + VIEW_MORE.map(v => '<button type="button" role="menuitem" class="opt-view-b opt-view-' + v[0] + (TAB.view === v[0] ? ' is-on' : '') + '" data-opt="view" data-v="' + v[0] + '" aria-pressed="' + (TAB.view === v[0]) + '"><b>' + v[1] + '</b><small>' + v[2] + '</small></button>').join('') + '</span>' : '') + '</span>'; })() + '</div>' +
      '<button type="button" class="opt-fs-btn" data-opt="fs" aria-expanded="' + TAB.fsOpen + '">絞り込み' + (nOn ? ' <b>' + nOn + '</b>' : '') + ' ▾</button>' +
      '<div class="opt-fs" role="group" aria-label="絞り込み"><div class="opt-fs-h"><b>絞り込み</b><button type="button" class="opt-fs-x" data-opt="fsclose" aria-label="閉じる">✕</button></div>' + seg +
        (TAB.view === 'list' ? sel('optF', '状態', [['', '進行中']].concat(STATE_F), STATE_F.some(o => o[0] === TAB.f) ? TAB.f : '') : '') +
        sel('optDir', '方向', DIR_F, TAB.dir) + (isCal ? '' : sel('optWho', '担当', whoOpts(all0), TAB.who) + sel('optDue', '期限', DUE_F, TAB.due)) +
        (isCal ? '' : '<label class="opt-sel opt-sort"><span>並び順：</span><select id="optSort" aria-label="並び順">' + SORTS.map(s => '<option value="' + s[0] + '"' + (TAB.sort === s[0] ? ' selected' : '') + '>' + s[1] + '</option>').join('') + '</select></label>') +
        '<button type="button" class="opt-btn opt-btn-pri opt-fs-done" data-opt="fsclose">閉じる</button></div>' +
      '<button type="button" class="opt-q-btn" data-opt="qopen" aria-label="検索" title="検索">🔍</button>' +
      '<input type="search" id="optQ" class="opt-q" placeholder="🔍 案件名・お客様・REF#・作業名" value="' + esc(TAB.q) + '" aria-label="検索"></div>';
  }
  // 🔎 いまかけている絞り込みをチップで見せる（✕ で 1 つずつ外す・2 つ以上で［すべて解除］）。一覧以外の表示は種類・方向・検索だけ効くので、それだけ出す
  function chipsBar(all0, narrow) {
    const lab = (arr, v) => { const o = arr.find(x => x[0] === v); return o ? o[1] : v; };
    const c = [];
    if (TAB.view === 'list' && TAB.f && TAB.f !== 'active') c.push(['f', '表示', (FILTERS.find(x => x[0] === TAB.f) || [, TAB.f])[1].replace('📅 ', '')]);
    if (TAB.src) c.push(['src', '種類', lab(SRCS, TAB.src)]);
    if (TAB.dir) c.push(['dir', '方向', lab(DIR_F, TAB.dir)]);
    if (!narrow && TAB.who) c.push(['who', '担当', lab(whoOpts(all0), TAB.who).replace(/^👤 /, '').replace(/（\d+）$/, '')]);
    if (!narrow && TAB.due) c.push(['due', '期限', lab(DUE_F, TAB.due)]);
    if (TAB.q.trim()) c.push(['q', '検索', '「' + TAB.q.trim() + '」']);
    if (!narrow && TAB.view === 'list' && TAB.sort !== 'due') c.push(['sort', '並び', lab(SORTS, TAB.sort)]);
    if (!c.length) return '';
    return '<div class="opt-chips" role="group" aria-label="いまの絞り込み"><span class="opt-chips-l">🔎 絞り込み中</span>' +
      c.map(x => '<button type="button" class="opt-chip opt-chip-' + x[0] + '" data-opt="chipx" data-k="' + x[0] + '" title="この条件を外す" aria-label="' + esc(x[1] + '：' + x[2]) + ' を外す"><span class="opt-chip-k">' + esc(x[1]) + '：</span>' + esc(x[2]) + '<span class="opt-chip-x" aria-hidden="true">✕</span></button>').join('') +
      (c.length > 1 ? '<button type="button" class="opt-chips-clr" data-opt="chipclr">すべて解除</button>' : '') + '</div>';
  }
  function chipOff(k) {
    if (k === 'f') TAB.f = 'active';
    else if (k === 'q') { TAB.q = ''; TAB.qOpen = false; }
    else if (k === 'sort') TAB.sort = 'due';
    else if (k in TAB) TAB[k] = '';
  }
  // 同じ見積から作った進行（分納）が 2 件以上あるときは、見積の見出しの下にまとめて並べる（並びの位置＝最初に出てきた分納）
  function rowsHtml(list, today) {
    const seen = new Set(); let h = '';
    list.forEach(x => {
      const p = x.job && x.job.preset_id;
      if (!p || splitsOf(p).length < 2) { h += rowHtml(x, today); return; }
      if (seen.has(p)) return; seen.add(p);
      const mem = list.filter(y => y.job && y.job.preset_id === p);
      h += grpHtml(p, today) + mem.map(y => rowHtml(y, today, true)).join('');
    });
    return h;
  }
  function grpHtml(pid, today) {
    const js = splitsOf(pid), a = splitAgg(js), q = rowById(pid), id = esc(encodeURIComponent(pid));
    const reg = js.some(j => j.kind === 'regular');
    return '<li class="opt-grp" data-pid="' + esc(pid) + '"><span class="opt-grp-ico" aria-hidden="true">💼</span>' +
      '<span class="opt-grp-t"><b title="' + esc(q ? caseTitle(q) : '') + '">' + esc(q ? caseTitle(q) || '（案件名なし）' : '紐づけた見積') + '</b>' + refBtn(refOf(q)) +
      '<small>' + esc([q && q.customer, '分納 ' + js.length + '件', '進行中 ' + a.open, '完了 ' + a.done].filter(Boolean).join(' · ')) + (a.over ? ' · <em class="opt-grp-over">⚠ 期限切れ ' + a.over + '</em>' : '') + '</small></span>' +
      '<span class="opt-grp-acts">' + (q ? '<button type="button" class="opt-btn opt-btn-ico" data-opt="quote" data-id="' + id + '" title="見積を開く" aria-label="見積を開く">💼</button>' : '') +
      (reg ? '' : '<button type="button" class="opt-btn" data-opt="split" data-id="' + id + '" title="同じ見積から次の分納の進行を作る">＋ 分納</button>') + '</span></li>';
  }
  function listHtml(list, today) {
    const head = '<li class="opt-lhead" aria-hidden="true"><span>期限</span><span>案件</span><span>進み具合</span><span>次の作業・担当</span><span></span></li>';
    if (TAB.sort === 'who') {   // 👥 担当ごとに分ける（次の作業の担当で束ねる・人の名前順・担当なしは最後）
      const ws = [...new Set(list.map(nextWho))].sort((a, b) => (!a) - (!b) || String(nameOf(a)).localeCompare(String(nameOf(b)), 'ja'));
      return ws.map(w => { const ls = list.filter(x => nextWho(x) === w), n = w ? openStepsOf(list, w).length : 0;
        return '<h3 class="opt-dir-h opt-who-h" data-who="' + esc(w || 'none') + '">' + (w ? '👤 ' + esc(nameOf(w)) : '（担当なし）') + ' <small>' + ls.length + '件' + (w ? ' · この人の残りの作業 ' + n : '') + '</small></h3><ul class="opt-list">' + head + rowsHtml(ls, today) + '</ul>'; }).join('');
    }
    if (TAB.sort !== 'dir') return '<ul class="opt-list">' + head + rowsHtml(list, today) + '</ul>';
    const groups = [['exp', '📤 輸出'], ['imp', '📥 輸入'], ['rt', '🔁 往復'], ['', '方向なし']];
    const keyOf = x => { const k = dirKind(x); return k === 'ei' || k === 'ie' ? 'rt' : k; };
    return groups.map(g => { const ls = list.filter(x => keyOf(x) === g[0]); if (!ls.length) return '';
      return '<h3 class="opt-dir-h" data-dir="' + (g[0] || 'none') + '">' + g[1] + ' <small>' + ls.length + '件</small></h3><ul class="opt-list">' + head + rowsHtml(ls, today) + '</ul>'; }).join('');
  }
  // ---------- 🌳 案件の系譜（お客様 > 輸送モード > 品物 > 揚げ地・仕向地 のツリー）。読むだけ ----------
  const LIN_KEY = 'opsLineage_v2';
  const LIN_LV = { cust: '🏢 お客様', person: '👤 ご担当者', dir: '↔ 輸出入', mode: '🚢 輸送モード', pair: '⚓ 港のペア', cargo: '📦 品名', dest: '📍 揚げ地・仕向地', pol: '⚓ 積み地', inco: '📑 貿易条件', title: '📝 案件名' };
  const LIN_DEF = ['cust', 'person', 'dir', 'mode', 'pair', 'cargo'];
  const LIN = { lv: LIN_DEF.slice(), scope: 'ops', hideDone: false, open: new Set(), touched: false };
  try { const v = JSON.parse(localStorage.getItem(LIN_KEY) || 'null'); if (v) { if (Array.isArray(v.lv)) { const l = v.lv.filter(k => LIN_LV[k]); if (l.length) LIN.lv = l; } if (v.scope === 'all') LIN.scope = 'all'; if (v.hideDone === true) LIN.hideDone = true; } } catch (e) {}
  function linSave() { try { localStorage.setItem(LIN_KEY, JSON.stringify({ lv: LIN.lv, scope: LIN.scope, hideDone: LIN.hideDone })); } catch (e) {} }
  const linCanon = (field, v) => { v = String(v || '').trim(); if (!v) return ''; try { return (typeof window.nameCanon === 'function' && window.nameCanon(field, v)) || v; } catch (e) { return v; } };
  const linPort = s => String(s || '').split(/[,，、/／]/).map(t => t.trim()).filter(Boolean);
  // 1 件の案件・進行から、系譜の各段の値を取り出す（空は ''）
  function linVals(f, r, job) {
    const d = (job && job.data) || {};
    const rt = String(d.route || '').split('→').map(t => t.trim());
    const z3 = f['cond-zone3-on'] === 'true' || f['cond-zone3-on'] === '1' || f['cond-zone3-on'] === true ? String(f.z3Place || '').trim() : '';
    const pod = String(d.pod || '').trim() || linPort((r && r.pod) || f.z2Pod)[0] || (rt.length > 1 ? rt[rt.length - 1] : '');
    const pol = String(d.pol || '').trim() || linPort((r && r.pol) || f.z2Pol)[0] || (rt.length > 1 ? rt[0] : '');
    const dir = f['cond-direction'] || d.dir || '';
    return {
      cust: linCanon('customer', (job && job.customer) || (r && r.customer) || f['qf-customer']),
      person: String((r && r.person) || f['qf-person'] || d.person || '').trim().replace(/\s*(様|さま|殿)$/, ''),
      mode: String(f['cond-mode'] || d.mode || '').trim(),
      pair: (pol || pod) ? (linCanon('port', pol) || '（積み地未設定）') + ' → ' + (linCanon('port', pod) || '（揚げ地未設定）') : '',
      cargo: String(f['cond-cargo'] || '').trim(),
      dest: z3 || linCanon('port', pod),
      pol: linCanon('port', pol),
      dir: ({ export: '輸出', import: '輸入', export_import: '往復（輸出→輸入）', import_export: '往復（輸入→輸出）' })[dir] || '',
      inco: String(f['cond-incoterms'] || '').split(/[（(]/)[0].trim(),
      // 案件名（2026-12 ユーザー依頼：系譜の段に足せる）。REF# は付けない。分納の「（分納1）」「（分納1+2）」は外して同じ名前にまとめる
      title: String((job && job.title) || String(f['qf-case-name'] || '').trim() || String(f['qf-memo'] || '').split('\n')[0].trim() || (r && r.name) || '').trim().replace(/\s*[（(]分納[0-9０-９+＋・、,\s]*(?:[（(][0-9０-９+＋・、,\s]*[）)])?[）)]\s*$/, ''),
    };
  }
  // 系譜にのせる案件：進行（進行管理の一覧と同じ）か、すべての見積＋進行
  function linItems(all) {
    const out = [];
    all.forEach(x => {
      const r = x.src === 'quote' ? x.r : (x.job && x.job.preset_id ? rowById(x.job.preset_id) : null);
      const f = (r && r.data && r.data.fields) || {};
      out.push({ x, r, title: x.title, ref: x.src === 'quote' ? refOf(r) : (r ? refOf(r) : ''), status: x.sm.all ? '完了' : '進行中', updated: x.updated, v: linVals(f, r, x.job) });
    });
    if (LIN.scope === 'all') {
      const has = new Set(out.map(o => o.r && o.r.id).filter(Boolean));
      rowsAll().forEach(r => { if (has.has(r.id)) return; const f = (r.data && r.data.fields) || {};
        out.push({ x: null, r, title: caseTitle(r), ref: refOf(r), status: statusOf(r) || '下書き中', updated: r.updated_at || '', v: linVals(f, r, null) }); });
    }
    return out;
  }
  function linTree(items) {
    const root = { kids: new Map(), items: [] };
    items.forEach(it => {
      let n = root;
      LIN.lv.forEach(k => {
        const val = it.v[k] || '', key = norm(val);
        if (!n.kids.has(key)) n.kids.set(key, { label: val, kids: new Map(), items: [], n: 0 });
        n = n.kids.get(key); n.n++;
      });
      n.items.push(it);
    });
    return root;
  }
  const linStat = items => { const c = { won: 0, prog: 0, done: 0, lost: 0 };
    items.forEach(it => { if (it.status === '完了') c.done++; else if (it.status === '進行中' || it.status === '受注') c.prog++; else if (it.status === '失注' || it.status === '辞退') c.lost++; });
    return c; };
  function linAllItems(n) { let a = n.items.slice(); n.kids.forEach(k => { a = a.concat(linAllItems(k)); }); return a; }
  function linNodeHtml(n, depth, path) {
    const sorted = [...n.kids.entries()].sort((a, b) => (a[0] === '' ? 1 : 0) - (b[0] === '' ? 1 : 0) || b[1].n - a[1].n || String(a[1].label).localeCompare(String(b[1].label), 'ja'));
    return sorted.map(([key, c]) => {
      const p = path + '/' + key, lvk = LIN.lv[depth], its = linAllItems(c), s = linStat(its);
      const open = !!TAB.q || LIN.open.has(p) || (!LIN.touched && depth === 0 && sorted.length <= 3);
      const last = depth === LIN.lv.length - 1;
      const meta = [s.prog ? '進行中 ' + s.prog : '', s.done ? '完了 ' + s.done : '', s.lost ? '失注・辞退 ' + s.lost : ''].filter(Boolean).join(' · ');
      return '<li class="oln-node" data-depth="' + depth + '"><details class="oln-d" data-path="' + esc(p) + '"' + (open ? ' open' : '') + '><summary class="oln-s">' +
        '<span class="oln-lv">' + esc(LIN_LV[lvk].split(' ')[0]) + '</span>' +
        '<span class="oln-l' + (c.label ? '' : ' is-empty') + '">' + esc(c.label || '（未設定）') + '</span>' +
        '<b class="oln-n">' + c.n + '件</b>' + (meta ? '<small class="oln-m">' + esc(meta) + '</small>' : '') + '</summary>' +
        (last ? '<ul class="oln-cases">' + c.items.slice().sort((a, b) => String(b.updated).localeCompare(String(a.updated))).map(linCaseHtml).join('') + '</ul>'
          : '<ul class="oln-tree">' + linNodeHtml(c, depth + 1, p) + '</ul>') + '</details></li>';
    }).join('');
  }
  function linCaseHtml(it) {
    const x = it.x, r = it.r, id = esc(encodeURIComponent(x ? x.id : r.id));
    const st = it.status, cls = st === '完了' ? 'is-done' : (st === '進行中' || st === '受注') ? 'is-prog' : (st === '失注' || st === '辞退') ? 'is-lost' : '';
    let btn = '';
    if (x && x.src === 'quote') btn = '<button type="button" class="opt-btn" data-opt="list" data-id="' + id + '">☑ 開く</button>';
    else if (x) btn = '<button type="button" class="opt-btn" data-opt="job" data-id="' + id + '">☑ 開く</button>';
    if (r) btn += '<button type="button" class="opt-btn opt-btn-ico" data-opt="quote" data-id="' + esc(encodeURIComponent(r.id)) + '" title="見積を開く" aria-label="見積を開く">💼</button>';
    const kind = x && x.src === 'spot' ? '<span class="oln-k">スポット</span>' : x && x.src === 'regular' ? '<span class="oln-k">レギュラー</span>' : '';
    const refs = x ? idsOf(x) : caseIds(r);
    return '<li class="oln-case"><span class="oln-st ' + cls + '">' + esc(st) + '</span>' + kind + '<span class="o-refs">' + refTagsHtml(refs, true) + '</span>' +
      ttlHtml(x && x.src !== 'quote' ? 'job' : 'quote', x ? x.id : r.id, it.title, 'span', 'oln-ct', '（名前なし）') +
      '<small class="oln-cu">' + esc(String(it.updated || '').slice(0, 10).replace(/-/g, '/')) + '</small>' +
      '<span class="oln-acts">' + btn + '</span></li>';
  }
  function lineageHtml(all, q) {
    let items = linItems(all);
    if (LIN.scope === 'all') items = items.filter(it => !TAB.src || (it.x ? it.x.src === TAB.src : TAB.src === 'quote'));
    if (q) items = items.filter(it => norm(it.title + ' ' + it.ref + ' ' + Object.values(it.v).join(' ')).includes(q));
    // 完了を隠す（2026-12 ユーザー依頼）：作業がすべて終わった進行（status '完了'）を系譜から外す。隠した件数は横に出す
    const nDone = items.filter(it => it.status === '完了').length;
    if (LIN.hideDone) items = items.filter(it => it.status !== '完了');
    const tree = linTree(items);
    let leaves = 0; (function cnt(n, d) { if (d === LIN.lv.length) { leaves++; return; } n.kids.forEach(k => cnt(k, d + 1)); })(tree, 0);
    const lvBar = '<div class="oln-lvs" role="group" aria-label="系譜の段">' + LIN.lv.map((k, i) =>
      (i ? '<span class="oln-arr" aria-hidden="true">›</span>' : '') +
      '<span class="oln-chip">' + esc(LIN_LV[k]) +
        (i ? '<button type="button" class="oln-cb" data-opt="linmv" data-i="' + i + '" data-d="-1" title="前へ" aria-label="' + esc(LIN_LV[k]) + 'を前へ">◀</button>' : '') +
        (i < LIN.lv.length - 1 ? '<button type="button" class="oln-cb" data-opt="linmv" data-i="' + i + '" data-d="1" title="後ろへ" aria-label="' + esc(LIN_LV[k]) + 'を後ろへ">▶</button>' : '') +
        (LIN.lv.length > 1 ? '<button type="button" class="oln-cb" data-opt="lindel" data-i="' + i + '" title="この段を外す" aria-label="' + esc(LIN_LV[k]) + 'を外す">✕</button>' : '') + '</span>').join('') +
      (Object.keys(LIN_LV).some(k => !LIN.lv.includes(k)) ? '<select id="olnAdd" class="oln-add" aria-label="段を足す"><option value="">＋ 段を足す</option>' +
        Object.keys(LIN_LV).filter(k => !LIN.lv.includes(k)).map(k => '<option value="' + k + '">' + esc(LIN_LV[k]) + '</option>').join('') + '</select>' : '') +
      (LIN.lv.join() !== LIN_DEF.join() ? '<button type="button" class="oln-reset" data-opt="linreset">元の並びに戻す</button>' : '') + '</div>';
    const head = '<div class="oln-head">' + lvBar +
      '<div class="oln-tools"><div class="opt-seg" role="group" aria-label="対象">' +
        '<button type="button" class="opt-seg-b' + (LIN.scope === 'ops' ? ' is-on' : '') + '" data-opt="linscope" data-v="ops" aria-pressed="' + (LIN.scope === 'ops') + '">進行（受注）だけ</button>' +
        '<button type="button" class="opt-seg-b' + (LIN.scope === 'all' ? ' is-on' : '') + '" data-opt="linscope" data-v="all" aria-pressed="' + (LIN.scope === 'all') + '">すべての見積</button></div>' +
        '<button type="button" class="oln-tb oln-hide-done' + (LIN.hideDone ? ' is-on' : '') + '" data-opt="linhidedone" aria-pressed="' + LIN.hideDone + '" title="作業がすべて終わった案件を系譜から外します">' + (LIN.hideDone ? '☑' : '☐') + ' 完了を隠す' + (LIN.hideDone && nDone ? '（' + nDone + '件）' : '') + '</button>' +
        '<span class="oln-sum">' + items.length + '件 · パターン ' + leaves + ' 種類</span>' +
        '<button type="button" class="oln-tb" data-opt="linopen" data-v="1">すべて開く</button><button type="button" class="oln-tb" data-opt="linopen" data-v="0">すべて閉じる</button></div></div>';
    if (!items.length) return '<div class="oln">' + head + '<div class="opt-empty">当てはまる案件はありません。</div></div>';
    return '<div class="oln">' + head + '<ul class="oln-tree oln-root">' + linNodeHtml(tree, 0, '') + '</ul></div>';
  }
  function linAllPaths(all, q) {
    const out = []; const tree = linTree(linItems(all));
    (function walk(n, d, p) { n.kids.forEach((c, k) => { const pp = p + '/' + k; out.push(pp); if (d + 1 < LIN.lv.length) walk(c, d + 1, pp); }); })(tree, 0, '');
    return out;
  }
  // 🧪 テスト運用（ops-test.js）が使う：案件の名前・完了・メールの宛先（分納・便・受注前の見積も含む）
  window.opsCaseInfo = key => {
    const x = collect().find(o => o.key === key); if (!x) return null;
    const targets = [x.key];
    if (x.src !== 'quote') { const j = x.job; if (j && j.preset_id) targets.push('q:' + j.preset_id); ((j && j.data && j.data.ships) || []).forEach(sh => sh && sh.id && targets.push(x.key + ':' + sh.id)); }
    else splitsOf(x.id).forEach(j => targets.push('j:' + j.id));
    const sts = x.src === 'regular' ? ((x.job.data.ships || []).map(sh => sh.st).filter(Boolean)) : [x.st];
    const name = x.src === 'quote' ? ((ttlParts('quote', x.id) || {}).val || x.title) : x.title;
    return { key: x.key, src: x.src, title: name || '', customer: x.customer || '', all: !!x.sm.all, done: x.sm.done || 0, total: x.sm.total || 0, targets, sts, preset: x.src === 'quote' ? '' : (x.job && x.job.preset_id) || '', started: x.started };
  };
  window.opsRefreshUi = () => { refreshAll(); if (_cur && $('opmModal') && !$('opmModal').hidden) render(); };
  window.opsCaseKeys = () => collect().map(o => ({ key: o.key, preset: o.src === 'quote' ? '' : (o.job && o.job.preset_id) || '', all: !!o.sm.all }));
  window.opsLineageData = () => { const all = collect(); return linTree(linItems(all)); };
  // 一覧に出す案件（種類・方向・状態・担当・期限・検索で絞って、並び順に並べる）。左の一覧と ‹ › も同じものを使う（Design 63）
  // useF＝状態（TAB.f）を使う。一覧の表示のときだけ（週・月などから開いたときは「進行中」）
  // 🧪 テスト運用の札（js/quote/ops-test.js）：「テスト」「test」で探せる。札の HTML も同じ所から
  const isTestCase = x => !!(x && typeof window.opsTestIs === 'function' && window.opsTestIs(x.key, x.src === 'quote' ? '' : (x.job && x.job.preset_id) || ''));
  const testWord = x => isTestCase(x) ? ' 🧪テスト test テスト運用' : '';
  const testChip = x => isTestCase(x) ? '<span class="otr-chip" title="テスト運用の案件（完了するとレポートを作ります）">🧪 テスト</span>' : '';
  function caseListOf(all0, useF) {
    const all = all0.filter(x => (!TAB.src || x.src === TAB.src) && dirHit(x, TAB.dir));
    const g = groupsOf(all), q = norm(TAB.q);
    let list = (useF && g[TAB.f]) || g.active;
    if (TAB.who === 'me') list = list.filter(x => mineOf(x));
    else if (TAB.who === 'none') list = list.filter(x => !x.sm.all && x.sm.next && !nextWho(x));
    else if (TAB.who === 'ball') list = list.filter(x => !x.sm.all && stsOf(x).some(o => summary(o.st).core));
    else if (TAB.who.indexOf('m:') === 0) { const m = TAB.who.slice(2); list = list.filter(x => whoHas(x, m)); }
    if (TAB.due === 'nodue') list = list.filter(x => !x.sm.nearest);
    const qId = normId(TAB.q);   // 基幹 ID は「ー」「－」などもハイフンにそろえて探す
    if (q) list = list.filter(x => norm(x.title + ' ' + x.customer + ' ' + idsOf(x, null, true).join(' ') + ' ' + (x.st.s || []).map(s => s.l).join(' ') + testWord(x)).includes(q) || idsOf(x, null, true).some(id => id.includes(qId)));
    return { all, g, list: sortRows(list) };
  }
  // 左の一覧・‹ › の並び。並び順が「輸出・輸入で分ける」「担当ごとに分ける」でも、期限の近い順のまま（見出しは左の一覧で付ける）
  function caseList() {
    return caseListOf(collect(), TAB.view === 'list').list;   // 「分ける」並びでも、束の中と同じ期限の近い順
  }
  function renderTab(keepSearch) {
    const root = ensureTab(); if (!root || !tabActive()) return;
    const logged = typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn();
    if (!logged) {
      root.innerHTML = '<div class="opt-head"><h2>📦 進行管理</h2></div><div class="opt-empty">ログインすると、受注した案件・スポット・レギュラーの作業の進み具合を見られます。<br><small>右上の「ログイン」からどうぞ。</small></div>';
      return;
    }
    if (!JOBS.loaded && !JOBS.loading) loadJobs();
    if (!AUTO.loaded && !AUTO.busy && !AUTO.missing) autoRefreshTargets();   // チェックポイントの COLINS の候補のため
    wsCountLoad();   // 🧰 一覧の札（ワークスペースのファイルの数）
    chatCountLoad();   // 💬 一覧・週の札（チャットの数）
    if (!rowsAll().length && !TAB.asked && typeof window.cloudListPresets === 'function') {   // まだ案件一覧を読んでいない（見積タブを開いていない）
      TAB.asked = true; TAB.loading = true;
      Promise.resolve(window.cloudListPresets(true)).catch(() => {}).then(() => { TAB.loading = false; renderTab(); });
    }
    const all0 = collect();
    const cl = caseListOf(all0, true), all = cl.all, g = cl.g, list = cl.list, today = g._today;
    const q = norm(TAB.q);
    const dlAll = collectDl(all);
    const tile = (k, lbl, n, cls) => '<button type="button" class="opt-tile' + (cls ? ' ' + cls : '') + (n ? '' : ' is-zero') + (TAB.f === k && (TAB.view === 'list' || k === 'active') ? ' is-on' : '') + '" data-opt="f" data-f="' + k + '" aria-pressed="' + (TAB.f === k) + '"><span>' + lbl + '</span><b>' + n + '</b></button>';
    const canNew = !JOBS.missing;
    const lead = '手配から請求までの作業を一覧で見ます。見積から受注した案件のほか、見積を作らない<b>スポット</b>（1 回きり）・<b>レギュラー</b>（同じ料金で繰り返す取引）の進行も、料金の控えといっしょに管理できます。期限切れの行は赤、今日・明日の行は橙で示します。';
    // 見出しの右：［↻］［⋯］［＋ 進行を作る］。手順書・この画面の説明は［⋯］の中（Design 61・0-2）
    // Design 63：上は 2 段だけ（1 段目＝題＋状態の札＋［↻］［⋯］［＋ 進行を作る］／2 段目＝表示＋絞り込み＋検索）
    const tiles = '<div class="opt-tiles" role="group" aria-label="状態">' +
      tile('active', '進行中', g.active.length, 'o-active') + tile('over', '期限切れ', g.over.length, (g.over.length ? 'is-over ' : '') + 'o-over') +
      tile('today', '今日・明日', g.today.length, (g.today.length ? 'is-today ' : '') + 'o-today') +
      (() => { const n = dlAll.filter(o => o.state !== 'later').length, nc = collectCand(all).length; return tile('dl', '⛳ 48時間以内' + (nc ? ' <em class="opt-cand-n" title="COLINS に新しい日付があるチェックポイント">🛰 ' + nc + '</em>' : ''), n, (dlAll.some(o => o.state === 'over') ? 'is-over ' : n ? 'is-today ' : '') + 'o-dl'); })() + '</div>';
    let h = '<div class="opt-head opt-head63"><div class="opt-head-t"><h2>📦 進行管理</h2></div>' + tiles +
      '<div class="opt-head-acts"><button type="button" class="opt-btn opt-btn-ico" data-opt="reload" title="更新" aria-label="更新">↻</button>' +
      '<span class="opt-hmore-w"><button type="button" class="opt-btn opt-btn-ico" data-opt="hmore" aria-haspopup="menu" aria-expanded="' + TAB.hmore + '" title="そのほかの操作" aria-label="そのほかの操作">⋯</button>' +
        (TAB.hmore ? '<span class="opt-hmenu" role="menu"><button type="button" role="menuitem" data-opt="manual">📘 作業手順書（社内用）</button><button type="button" role="menuitem" data-opt="help" aria-expanded="false">❔ この画面の説明</button></span>' : '') + '</span>' +
      (canNew ? '<button type="button" class="opt-btn opt-btn-new" data-opt="new"><span class="opt-new-l">＋ 進行を作る</span><span class="opt-new-s">＋ 作る</span></button>' : '') + '</div>' +
      '<p class="opt-lead" hidden>' + lead + '</p></div>';
    if (JOBS.missing) h += '<p class="opt-warn">ℹ️ 見積とつながらない進行（スポット・レギュラー）を使うには、管理者が Supabase で <code>docs/sql/ops-jobs.sql</code> を実行してください。いまは見積から受注した案件の進行だけが表示されます。</p>';
    else if (JOBS.err) h += '<p class="opt-warn">⚠️ スポット・レギュラーの進行を読み込めませんでした：' + esc(JOBS.err) + '</p>';
    const isCal = TAB.view === 'cal', isTree = TAB.view === 'tree', isWeek = TAB.view === 'week', isLoad = TAB.view === 'load';
    if (isCal) TAB.cal = 'month';
    h += filterBar(all0, isCal || isTree || isWeek || isLoad) + chipsBar(all0, TAB.view !== 'list');
    if ((TAB.loading || JOBS.loading) && !all0.length) h += '<div class="opt-empty">読み込み中…</div>';
    else if (!all0.length) h += '<div class="opt-empty">まだ進行はありません。<br><small>見積ダッシュボードで案件のステータスを「受注」にするか、［＋ 進行を作る］でスポット・レギュラーの進行を作ってください。</small><br>' +
      (canNew ? '<button type="button" class="opt-btn opt-btn-pri" data-opt="new">＋ 進行を作る</button> ' : '') + '<button type="button" class="opt-btn opt-btn-pri" data-opt="dash">💼 見積ダッシュボードへ</button></div>';
    else if (isWeek) h += weekHtml(all, q, today);
    else if (isCal) h += calHtml(all, q, today);
    else if (isTree) h += lineageHtml(all, q);
    else if (isLoad) h += loadHtml(all, today);
    else if (TAB.f === 'dl') h += dlListHtml(dlAll, q, today, collectCand(all));
    else if (!list.length) h += '<div class="opt-empty">当てはまる進行はありません。</div>';
    else h += listHtml(list, today);
    const hadFocus = document.activeElement && document.activeElement.id === 'optQ';
    const pos = hadFocus ? document.activeElement.selectionStart : 0;
    const helpOpen = !!root.querySelector('.opt-lead:not([hidden])');
    root.innerHTML = h;
    if (TAB.refEdit && !hadFocus) refFocus();
    if (TAB.ttlEdit && !hadFocus) ttlFocus();
    if (helpOpen) { const l = root.querySelector('.opt-lead'), hb = root.querySelector('.opt-help'); if (l) l.hidden = false; if (hb) hb.setAttribute('aria-expanded', 'true'); }
    if (hadFocus || keepSearch) { const qi = $('optQ'); if (qi && hadFocus) { qi.focus(); try { qi.setSelectionRange(pos, pos); } catch (e) {} } }
  }
  // ---- 祝日・協力会社の休業日（📂 その他 → 📅 カレンダーの calendar_holidays）を薄く重ねる。読むだけ ----
  const HOL_KEY = 'opsCalHol_v1';
  const HOL_TYPES = [['jp', '🇯🇵 日本の祝日'], ['partner', '🤝 協力会社の休業日'], ['overseas', '🌍 海外の祝日']];
  const HOL = { rows: [], loaded: false, loading: false, missing: false, err: '', on: { jp: true, partner: true, overseas: false } };
  try { const v = JSON.parse(localStorage.getItem(HOL_KEY) || 'null'); if (v && typeof v === 'object') HOL_TYPES.forEach(t => { if (typeof v[t[0]] === 'boolean') HOL.on[t[0]] = v[t[0]]; }); } catch (e) {}
  function holSave() { try { localStorage.setItem(HOL_KEY, JSON.stringify(HOL.on)); } catch (e) {} }
  async function loadHolidays() {
    if (HOL.loading || HOL.loaded) return;
    const c = client(); if (!c) return;
    HOL.loading = true;
    try {
      const { data, error } = await c.from('calendar_holidays').select('*').order('event_date');
      if (error) { if (isMissingTable(error)) HOL.missing = true; else HOL.err = error.message || String(error); }
      else HOL.rows = data || [];
    } catch (e) { HOL.err = String(e && e.message || e); }
    HOL.loading = false; HOL.loaded = true;
    if (TAB.view === 'cal' || TAB.view === 'week') renderTab();
  }
  // 表示する日付ごとの祝日・休業日（期間のあるものは毎日に）
  function holByDay(days) {
    const set = new Set(days), out = {};
    HOL.rows.forEach(h => {
      const k = h.source_type === 'overseas' ? 'overseas' : h.source_type === 'partner' ? 'partner' : 'jp';
      if (!HOL.on[k]) return;
      const from = String(h.event_date || '').slice(0, 10); if (!from) return;
      const to = String(h.end_date || '').slice(0, 10) || from;
      for (let d = from, i = 0; d && d <= to && i < 400; d = addDays(d, 1), i++) {
        if (!set.has(d)) continue;
        (out[d] = out[d] || []).push({ k, name: h.name || '', sub: k === 'partner' ? (h.company_name || '') : k === 'overseas' ? (h.country_code || '') : '', note: h.note || '' });
      }
    });
    return out;
  }
  function holHtml(list, week) {
    if (!list || !list.length) return '';
    const shown = week ? list : list.slice(0, 2);
    return '<div class="opc-hols">' + shown.map(o => '<span class="opc-hol is-' + o.k + '" title="' + esc([HOL_TYPES.find(t => t[0] === o.k)[1], o.sub, o.name, o.note].filter(Boolean).join('　')) + '">' +
      (o.k === 'partner' ? '🤝 ' + esc(o.sub ? o.sub + ' 休' : '休業') : o.k === 'overseas' ? '🌍 ' + esc((o.sub ? o.sub + ' ' : '') + o.name) : '🎌 ' + esc(o.name)) + '</span>').join('') +
      (list.length > shown.length ? '<span class="opc-hol is-more">他 ' + (list.length - shown.length) + '</span>' : '') + '</div>';
  }
  // ---------- 📅 カレンダー表示（月・週）。締め切りと作業の期限を日付のマスに並べる（済み・予定日が過ぎたものは灰色） ----------
  function collectCal(all, q) {
    const today = todayStr(), out = [];
    (all || collect()).forEach(x => {
      const sts = x.src === 'regular' ? (x.job.data.ships || []).map(sh => ({ st: sh.st, ship: sh })) : [{ st: x.st, ship: null }];
      sts.forEach(o => { if (!o.st) return; allDls(o.st).forEach(d => {
        if (!d.d) return;
        const state = dlState(o.st, d, today), lbl = dlLabel(o.st, d);
        if (q && !norm(x.title + ' ' + x.customer + ' ' + idsOf(x, o.ship).join(' ') + ' ' + lbl + ' ' + (o.ship ? o.ship.label : '')).includes(q)) return;
        out.push({ x, ship: o.ship, st: o.st, d, state, lbl, gray: state === 'met' || state === 'past' || !!x.sm.all });
      }); });
    });
    out.sort((a, b) => (a.gray ? 1 : 0) - (b.gray ? 1 : 0) || ({ over: 0, soon: 1, later: 2 }[a.state] || 3) - ({ over: 0, soon: 1, later: 2 }[b.state] || 3) || String(a.x.title).localeCompare(String(b.x.title), 'ja'));
    return out;
  }
  const ymdOf = dt => dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  const dateOf = ymd => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(); };
  const WD = ['日', '月', '火', '水', '木', '金', '土'];
  function calNav(dir) {
    const c = dateOf(TAB.cur || todayStr());
    if (TAB.cal === 'week') TAB.cur = addDays(ymdOf(c), 7 * dir);
    else TAB.cur = ymdOf(new Date(c.getFullYear(), c.getMonth() + dir, 1));
  }
  function calChip(e, wide) {
    const cls = 'opc-ev is-' + e.state + (e.gray ? ' is-gray' : '') + (e.d.virt ? ' is-step' : '');
    const name = e.x.title || '（名前なし）', who = e.d.virt ? (e.st.s || []).find(s => s.id === e.d.sid) : null;
    const tip = e.lbl + '　' + name + (e.ship ? '　' + (e.ship.label || '') : '') + (e.x.customer ? '　' + e.x.customer : '') + '　' + dlRemain(e.d, e.state, todayStr());
    return '<button type="button" class="' + cls + '" data-opt="dlopen" data-src="' + e.x.src + '" data-id="' + esc(encodeURIComponent(e.x.id)) + '" data-ship="' + esc(e.ship ? e.ship.id : '') + '" title="' + esc(tip) + '">' +
      '<span class="opc-ev-k">' + (e.gray ? '✓ ' : e.state === 'over' ? '⚠ ' : '') + esc(e.lbl) + '</span>' +
      '<span class="opc-ev-c">' + refTagsHtml(idsOf(e.x, e.ship)) + esc(name) + (wide && e.ship ? '　' + esc(e.ship.label || '') : '') + '</span>' +
      (wide && e.x.customer ? '<span class="opc-ev-s">' + esc(e.x.customer) + (who && who.who ? '　👤 ' + esc(nameOf(who.who)) : '') + '</span>' : '') + '</button>';
  }
  function calHtml(all, q, today) {
    if (!TAB.cur) TAB.cur = today;
    if (!HOL.loaded && !HOL.loading) loadHolidays();
    const evs = collectCal(all, q), by = {};
    evs.forEach(e => { (by[e.d.d] = by[e.d.d] || []).push(e); });
    const cur = dateOf(TAB.cur), week = TAB.cal === 'week';
    let days, label;
    if (week) {
      const s0 = addDays(TAB.cur, -cur.getDay());
      days = Array.from({ length: 7 }, (_, i) => addDays(s0, i));
      label = md(days[0]) + '（' + WD[0] + '）〜 ' + md(days[6]) + '（' + WD[6] + '）　' + cur.getFullYear() + '年';
    } else {
      const first = new Date(cur.getFullYear(), cur.getMonth(), 1), s0 = addDays(ymdOf(first), -first.getDay());
      const last = new Date(cur.getFullYear(), cur.getMonth() + 1, 0), cells = Math.ceil((first.getDay() + last.getDate()) / 7) * 7;
      days = Array.from({ length: cells }, (_, i) => addDays(s0, i));
      label = cur.getFullYear() + '年 ' + (cur.getMonth() + 1) + '月';
    }
    const inRange = evs.filter(e => days.includes(e.d.d)), open = inRange.filter(e => !e.gray).length;
    const hol = holByDay(days);
    let h = '<div class="opc-cal' + (week ? ' is-week' : ' is-month') + '">' +
      '<div class="opc-cal-bar"><div class="opc-cal-nav"><button type="button" class="opt-btn" data-opt="calnav" data-d="-1" aria-label="前へ">‹</button>' +
      '<button type="button" class="opt-btn" data-opt="caltoday">今日</button><button type="button" class="opt-btn" data-opt="calnav" data-d="1" aria-label="次へ">›</button>' +
      '<b class="opc-cal-t" id="opcCalTitle">' + label + '</b></div>' +
      '<div class="opc-cal-sum">この' + (week ? '週' : '月') + '：まだ <b>' + open + '</b> 件・済み ' + (inRange.length - open) + ' 件</div>' +
      '<div class="opt-view opc-cal-mode" role="group" aria-label="表示の単位"><button type="button" class="opt-view-b' + (!week ? ' is-on' : '') + '" data-opt="calmode" data-v="month" aria-pressed="' + !week + '">月</button>' +
      '<button type="button" class="opt-view-b' + (week ? ' is-on' : '') + '" data-opt="calmode" data-v="week" aria-pressed="' + week + '">週</button></div></div>' +
      '<div class="opc-holbar" role="group" aria-label="重ねて表示"><span class="opc-holbar-l">重ねて表示：</span>' + HOL_TYPES.map(t =>
        '<button type="button" class="opc-holchip is-' + t[0] + (HOL.on[t[0]] ? ' is-on' : '') + '" data-opt="calhol" data-k="' + t[0] + '" aria-pressed="' + !!HOL.on[t[0]] + '">' + (HOL.on[t[0]] ? '✓ ' : '') + t[1] + '</button>').join('') +
        (HOL.missing ? '<small class="opc-holbar-n">祝日・休業日の表がまだありません（📂 その他 → 📅 カレンダーで準備）</small>' : HOL.err ? '<small class="opc-holbar-n">祝日・休業日を読めませんでした：' + esc(HOL.err) + '</small>' : HOL.loaded && !HOL.rows.length ? '<small class="opc-holbar-n">祝日・休業日はまだ登録されていません（📂 その他 → 📅 カレンダーで登録）</small>' : '') + '</div>' +
      '<div class="opc-cal-legend"><span class="opc-lg is-over">過ぎた</span><span class="opc-lg is-soon">今日・明日</span><span class="opc-lg is-later">これから</span><span class="opc-lg is-gray">済み・予定日が過ぎた</span><span class="opc-lg-note">押すとチェックリストが開きます</span></div>' +
      '<div class="opc-grid" role="grid">' + WD.map((w, i) => '<div class="opc-wd' + (i === 0 ? ' is-sun' : i === 6 ? ' is-sat' : '') + '" role="columnheader">' + w + '</div>').join('');
    const MAX = 3;
    h += days.map(d => {
      const dt = dateOf(d), list = by[d] || [], other = !week && dt.getMonth() !== cur.getMonth(), hl = hol[d] || [];
      const offDay = hl.some(o => o.k === 'jp'), ptOff = hl.some(o => o.k === 'partner');
      const cls = 'opc-day' + (d === today ? ' is-today' : '') + (other ? ' is-other' : '') + (dt.getDay() === 0 ? ' is-sun' : dt.getDay() === 6 ? ' is-sat' : '') + (offDay ? ' is-hol' : '') + (ptOff ? ' is-ptoff' : '') +
        (list.some(e => !e.gray) && (offDay || ptOff || dt.getDay() === 0 || dt.getDay() === 6) ? ' is-warn' : '');
      const shown = week ? list : list.slice(0, MAX);
      return '<div class="' + cls + '" role="gridcell" data-day="' + d + '"><div class="opc-day-h">' + (week ? '<span class="opc-day-w">' + WD[dt.getDay()] + '</span>' : '') +
        '<button type="button" class="opc-day-n" data-opt="calday" data-d="' + d + '" title="この週を見る">' + (week || dt.getDate() === 1 ? (dt.getMonth() + 1) + '/' : '') + dt.getDate() + '</button>' +
        (d === today ? '<em class="opc-today-tag">今日</em>' : '') + '</div>' + holHtml(hl, week) +
        '<div class="opc-day-b">' + shown.map(e => calChip(e, week)).join('') +
        (list.length > shown.length ? '<button type="button" class="opc-more" data-opt="calday" data-d="' + d + '">他 ' + (list.length - shown.length) + ' 件</button>' : '') +
        (week && !list.length ? '<span class="opc-none">予定なし</span>' : '') + '</div></div>';
    }).join('') + '</div>';
    if (!evs.length) h += '<p class="opc-cal-empty">日付の入ったチェックポイント・作業の期限はまだありません。チェックリストの「📅 日程・チェックポイント」や作業の「期限」に日付を入れると、ここに並びます。</p>';
    return h + '</div>';
  }
  // ---------- 📅 週（進行管理を開いた最初の画面・Design 61 案B）：今日から 7 日を 7 列に。カードは REF#・輸送モード・地名を大きく ----------
  // 地名：見積はルートの積み地・揚げ地（z2Pol／z2Pod・なければ出発地・到着地の場所）、スポット・レギュラーは「区間」（TOKYO → SHANGHAI）
  function placesOf(x) {
    const r = x.src === 'quote' ? x.r : (x.job && x.job.preset_id ? rowById(x.job.preset_id) : null);
    const f = (r && r.data && r.data.fields) || {}, jd = (x.src !== 'quote' && x.job && x.job.data) || {};
    // 進行に入れた積出港・揚げ港（data.pol／pod・2026-12）＞ 見積のルート ＞ 区間の文字
    let pol = String(jd.pol || '').trim() || linPort(f.z2Pol)[0] || String(f.z1Place || '').trim(), pod = String(jd.pod || '').trim() || linPort(f.z2Pod)[0] || String(f.z3Place || '').trim();
    if ((!pol || !pod) && x.job && x.job.data && x.job.data.route) {
      const rt = String(x.job.data.route).split(/→|->|⇒|＞|>/).map(t => t.trim()).filter(Boolean);
      if (!pol && rt.length) pol = rt[0];
      if (!pod && rt.length > 1) pod = rt[rt.length - 1];
    }
    return { pol: pol.toUpperCase(), pod: pod.toUpperCase() };
  }
  // 「積出港 → 揚げ港」の文字（一覧・見出し・チャットの見出し）。片方だけなら「（積出港未入力）」などを添える
  function portsText(x) {
    const p = placesOf(x);
    if (!p.pol && !p.pod) return '';
    return (p.pol || '（積出港未入力）') + ' → ' + (p.pod || '（揚げ港未入力）');
  }
  window.opsPortsOf = (kind, id) => { const j = kind === 'job' ? jobById(id) : null, r = kind === 'quote' ? rowById(id) : null; return (j || r) ? placesOf(j ? { src: j.kind, job: j } : { src: 'quote', r }) : { pol: '', pod: '' }; };
  // 輸送モードの札：「🚢 輸出 FCL」「✈ 輸入 AIR」
  function modeTag(x) {
    const m = String(x.mode || ''), k = dirKind(x), air = /航空|AIR/i.test(m), land = /陸|国内/.test(m);
    const short = air ? 'AIR' : /LCL/i.test(m) ? 'LCL' : /FCL/i.test(m) ? 'FCL' : land ? '陸送' : m.replace(/^海上（?|）$/g, '').trim();
    const d = k === 'imp' || k === 'ie' ? '輸入' : k ? '輸出' : '';
    if (!d && !short) return '';
    return '<span class="owk-mode is-' + (d === '輸入' ? 'imp' : 'exp') + '">' + (air ? '✈' : land ? '🚚' : '🚢') + ' ' + esc([d, short].filter(Boolean).join(' ')) + '</span>';
  }
  function placeHtml(x) {
    const p = placesOf(x), imp = ['imp', 'ie'].includes(dirKind(x));
    if (!p.pol && !p.pod) return '';
    const sm = t => '<span class="owk-pl-s">' + esc(t) + '</span>', bg = t => '<span class="owk-pl-b" title="' + esc(t) + '">' + esc(t) + '</span>';
    // 揚げ地（着く港・空港）を大きく：輸入なら日本側、輸出なら相手の国（2026-12 ユーザーの希望で輸入も揚げ地に）
    // 片方しか無いときは、その 1 つを大きく
    if (!p.pod) return '<span class="owk-pl' + (imp ? ' is-imp' : '') + '">' + bg(p.pol) + '</span>';
    return '<span class="owk-pl' + (imp ? ' is-imp' : '') + '">' + (p.pol ? sm(p.pol + ' →') : '') + bg(p.pod) + '</span>';
  }
  function wkRefHtml(x) {
    const id = idsOf(x)[0];
    return id ? '<span class="owk-ref" title="基幹 REF#"><i>#</i>' + esc(id) + '</span>' : '';   // Design 63：未入力の札は出さない（カードの中に押す所が重なるため）
  }
  function wkCard(e, today) {
    const x = e.x, st = e.st, step = e.d.virt ? (st.s || []).find(s => s.id === e.d.sid) : befOf(st, e.d.id).find(s => !s.d) || null;
    const core = summary(st).core, ball = step && core && core.id === step.id;
    const done = e.state === 'met' || !!x.sm.all, over = !done && e.state === 'over';
    const cls = 'owk-card' + (e.d.virt ? ' is-step' : ' is-dl') + (over ? ' is-over' : '') + (done || e.gray ? ' is-done' : '');
    const who = step ? step.who : '';
    const name = e.d.virt ? (ball ? '🏐 ' : '') + esc(stripLeg(e.lbl)) : '<span class="owk-dl">📅 ' + esc(stripLeg(e.lbl)) + '</span>';
    const tip = [x.title, x.customer, (e.ship ? e.ship.label : ''), e.lbl + ' ' + md(e.d.d)].filter(Boolean).join('　');
    return '<button type="button" class="' + cls + '" data-opt="wkopen" data-src="' + x.src + '" data-id="' + esc(encodeURIComponent(x.id)) + '" data-ship="' + esc(e.ship ? e.ship.id : '') + '" data-sid="' + esc(step ? step.id : '') + '" title="' + esc(tip) + '">' +
      (x.title ? '<span class="owk-name">' + esc(x.title) + '</span>' : '') + wkRefHtml(x) + modeTag(x) + placeHtml(x) +   // 案件名（2026-12・ユーザー「週の表示でタイトルが隠れている」） (chatN(x) ? '<span class="owk-chat" title="メール・チャット ' + chatN(x) + ' 件（開くと作業カードの［💬 チャット］から見られます）">💬 ' + chatN(x) + '</span>' : '') +
      '<span class="owk-step">' + (e.ship ? '<small>' + esc(e.ship.label || '便') + '：</small>' : '') + name + (over && e.d.d < today ? '<small>（' + md(e.d.d) + '）</small>' : '') + '</span>' +
      (done ? '' : who ? '<span class="owk-who">' + esc(nameOf(who)) + '</span>' : e.d.virt || step ? '<span class="owk-who is-none">担当なし</span>' : '') + '</button>';
  }
  function weekHtml(all, q, today) {
    if (!HOL.loaded && !HOL.loading) loadHolidays();
    const s0 = TAB.wk || today, days = Array.from({ length: 7 }, (_, i) => addDays(s0, i));
    const evs = collectCal(all, q), by = {};
    evs.forEach(e => { (by[e.d.d] = by[e.d.d] || []).push(e); });
    const overs = evs.filter(e => e.state === 'over' && !e.gray && e.d.d < today && !x_all(e));
    const hol = holByDay(days);
    const open = days.reduce((n, d) => n + (by[d] || []).filter(e => !e.gray).length, 0);
    const wd = d => WD[dateOf(d).getDay()];
    const tog = (k, lbl) => '<button type="button" class="owk-tog' + (HOL.on[k] ? ' is-on' : '') + '" data-opt="calhol" data-k="' + k + '" aria-pressed="' + !!HOL.on[k] + '">' + (HOL.on[k] ? '☑' : '☐') + ' ' + lbl + '</button>';
    let h = '<div class="owk">' +
      '<div class="owk-bar"><button type="button" class="opt-btn" data-opt="wknav" data-d="-1" aria-label="前の 7 日">‹</button>' +
        '<button type="button" class="opt-btn" data-opt="wktoday">今週</button><button type="button" class="opt-btn" data-opt="wknav" data-d="1" aria-label="次の 7 日">›</button>' +
        '<b class="owk-t" id="owkTitle"><span class="owk-t-l">' + md(days[0]) + '（' + wd(days[0]) + '）〜 ' + md(days[6]) + '（' + wd(days[6]) + '）</span><span class="owk-t-s">' + md(days[0]) + ' 〜 ' + md(days[6]) + '</span></b>' +
        '<small class="owk-n">まだ ' + open + ' 件</small>' +
        '<span class="owk-togs">' + tog('jp', '日本の祝日') + tog('partner', '協力会社の休み') + '</span></div>';
    if (overs.length) h += '<div class="owk-over" role="group" aria-label="過ぎたもの"><b class="owk-over-l">⚠ 過ぎたもの ' + overs.length + '</b><div class="owk-over-b">' + overs.map(e => wkCard(e, today)).join('') + '</div></div>';
    const MAX = 5;
    h += '<div class="owk-grid" role="grid">' + days.map(d => {
      const list = by[d] || [], hl = hol[d] || [], exp = TAB.wkExp === d;
      const shown = exp || list.length <= MAX ? list : list.slice(0, MAX - 1);
      const warn = hl.length && list.some(e => !e.gray);
      return '<div class="owk-day' + (d === today ? ' is-today' : '') + '" role="gridcell" data-day="' + d + '">' +
        '<div class="owk-day-h"><b>' + dateOf(d).getDate() + '</b><span>' + wd(d) + '</span>' + (d === today ? '<span class="owk-today">今日</span>' : '') + (warn ? '<em class="owk-warn" title="' + esc(hl.map(o => o.name || o.sub).join('・')) + '">⚠ 休みと重なる</em>' : '') + '</div>' +
        '<div class="owk-day-b">' + (list.length ? shown.map(e => wkCard(e, today)).join('') +
          (list.length > shown.length ? '<button type="button" class="owk-more" data-opt="wkexp" data-d="' + d + '">＋ ほか ' + (list.length - shown.length) + ' 件</button>' : '') : '<span class="owk-none">予定なし</span>') + '</div></div>';
    }).join('') + '</div>';
    const nod = all.filter(x => !x.sm.all && !x.sm.nearest && x.sm.next && (!q || norm(x.title + ' ' + x.customer + ' ' + idsOf(x, null, true).join(' ') + ' ' + x.sm.next.l).includes(q)));
    if (nod.length) h += '<div class="owk-nodue"><b>期限なし ' + nod.length + '</b><span class="owk-nodue-b">' + nod.slice(0, 8).map(x =>
      '<button type="button" class="owk-chip" data-opt="wkopen" data-src="' + x.src + '" data-id="' + esc(encodeURIComponent(x.id)) + '" data-ship="' + esc(x.sm.curShip ? x.sm.curShip.id : '') + '" data-sid="' + esc(x.sm.next.id || '') + '">' +
        esc((x.sm.curShip ? (x.sm.curShip.label || '便') + '：' : '') + x.sm.next.l) + (x.customer ? ' ・ ' + esc(x.customer) : '') + '</button>').join('') + (nod.length > 8 ? '<span class="owk-chip is-more">ほか ' + (nod.length - 8) + ' 件</span>' : '') + '</span>' +
      '<button type="button" class="owk-go" data-opt="view" data-v="list">☰ 一覧で見る ›</button></div>';
    if (!evs.length && !nod.length) h += '<p class="opc-cal-empty">日付の入った作業・チェックポイントはまだありません。</p>';
    return h + '</div>';
  }
  const x_all = e => !!(e.x && e.x.sm && e.x.sm.all);
  // 週のカード：チェックリストを開き、その作業の行を光らせる
  function wkOpen(b) {
    const src = b.dataset.src, id = b.dataset.id, sid = b.dataset.sid || '';
    const flash = () => setTimeout(() => {
      if (!sid || !$('opmBody')) return;
      const li = Array.from($('opmBody').querySelectorAll('.opm-step, .opm-tlc')).find(l => l.querySelector('[data-opm="card"][data-id="' + CSS.escape(sid) + '"]'));
      if (li) { li.scrollIntoView({ block: 'center' }); li.classList.add('opm-flash'); setTimeout(() => li.classList.remove('opm-flash'), 1600); }
    }, 60);
    afterFlush(() => { if (src === 'quote') opsOpen(id); else openJobSteps(decodeURIComponent(id), b.dataset.ship || ''); flash(); });
  }
  // 「📅 締め切り」の表示：過ぎた／今日・明日／7 日以内／それ以降 に分けて、日付の順に
  // COLINS の日付が、入っている日付と違う（または空の）締め切り
  function collectCand(all) {
    const out = [];
    (all || collect()).filter(x => !x.sm.all && x.src !== 'regular').forEach(x => {
      const ctx = ctxTargets(x.src === 'quote' ? 'case' : 'job', x.id); if (!ctx.ts.length) return;
      dlOf(x.st).forEach(d => { if (dlState(x.st, d) === 'met') return; const c = dlCand(d, ctx.ts, ctx.dir); if (dlCandShow(d, c)) out.push({ x, st: x.st, d, c }); });
    });
    return out;
  }
  function dlListHtml(dlAll, q, today, cands) {
    let xs = dlAll;
    let ch = '';
    if (cands && cands.length) ch = '<h3 class="opt-dl-h is-cand">🛰 COLINS に新しい日付があります <b>' + cands.length + '</b><small>チェックリストを開いて［反映する］か［このままにする］を選んでください</small></h3><ul class="opt-dl">' + cands.map(o =>
      '<li class="opt-dl-row is-cand"><span class="opt-dl-date">' + md(o.c.ymd) + '<small>' + (o.d.d ? 'いまは ' + md(o.d.d) : 'いまは空') + '</small></span>' +
      '<span class="opt-dl-k">' + esc(dlLabel(o.st, o.d)) + '<small>' + esc(o.c.src) + '</small></span>' +
      '<span class="opt-dl-case"><span class="opt-kind opt-kind-' + o.x.src + '">' + KIND_LBL[o.x.src] + '</span><b>' + esc(o.x.title || '（名前なし）') + '</b>' + (o.x.customer ? '<small>' + esc(o.x.customer) + '</small>' : '') + '</span><span></span>' +
      '<button type="button" class="opt-btn" data-opt="dlopen" data-src="' + o.x.src + '" data-id="' + esc(encodeURIComponent(o.x.id)) + '" data-ship="">☑ 開く</button></li>').join('') + '</ul>';
    if (q) xs = xs.filter(o => norm(o.x.title + ' ' + o.x.customer + ' ' + dlLabel(o.st, o.d) + ' ' + (o.d.note || '') + ' ' + (o.ship ? o.ship.label : '')).includes(q));
    if (!xs.length) return ch + '<div class="opt-empty">これからのチェックポイントはありません。<br><small>チェックリストの「📅 日程・チェックポイント」に CY カット・ETA などの日付を入れると、ここに並びます。</small></div>';
    const wk = addDays(today, 7);
    const secs = [['over', '⚠ 過ぎたチェックポイント', o => o.state === 'over'], ['soon', '今日・明日', o => o.state === 'soon'], ['week', '7 日以内', o => o.state === 'later' && o.d.d <= wk], ['later', 'それ以降', o => o.state === 'later' && o.d.d > wk]];
    return ch + secs.map(sv => {
      const rows = xs.filter(sv[2]); if (!rows.length) return '';
      return '<h3 class="opt-dl-h is-' + sv[0] + '">' + sv[1] + ' <b>' + rows.length + '</b></h3><ul class="opt-dl">' + rows.map(o => {
        const linked = o.d.virt ? (o.st.s || []).filter(s => s.id === o.d.sid) : befOf(o.st, o.d.id);
        return '<li class="opt-dl-row is-' + o.state + '"><span class="opt-dl-date">' + md(o.d.d) + '<small>' + dlRemain(o.d, o.state, today) + '</small></span>' +
          '<span class="opt-dl-k">' + esc(dlLabel(o.st, o.d)) + (o.d.virt ? '<small>作業の期限</small>' : '') + (o.d.note ? '<small>' + esc(o.d.note) + '</small>' : '') + '</span>' +
          '<span class="opt-dl-case"><span class="opt-kind opt-kind-' + o.x.src + '">' + KIND_LBL[o.x.src] + '</span><b>' + esc(o.x.title || '（名前なし）') + '</b>' + (o.ship ? '<small>' + esc(o.ship.label || '') + '</small>' : '') + (o.x.customer ? '<small>' + esc(o.x.customer) + '</small>' : '') + '</span>' +
          '<span class="opt-dl-step">' + (linked.length ? linked.map(s => '作業：' + esc(stripLeg(s.l)) + (s.who ? '（👤 ' + esc(nameOf(s.who)) + '）' : '') + (s.w === 'wait' ? ' ⏳' : '')).join('<br>') : '') + '</span>' +
          '<button type="button" class="opt-btn" data-opt="dlopen" data-src="' + o.x.src + '" data-id="' + esc(encodeURIComponent(o.x.id)) + '" data-ship="' + esc(o.ship ? o.ship.id : '') + '">☑ 開く</button></li>';
      }).join('') + '</ul>';
    }).join('');
  }
  function segsHtml(st, today) {
    return (st.s || []).map(s => '<i class="' + (s.d ? 'is-done' : (s.due && s.due < today ? 'is-over' : '')) + '" title="' + esc(s.l + (s.d ? '（済み）' : (s.due ? '（期限 ' + md(s.due) + '）' : ''))) + '"></i>').join('');
  }
  function nextHtml(sm, today) {
    const nx = sm.next;
    return (sm.all ? '<span class="ops-next is-all">✅ すべて完了</span>' : (nx ? '次：<b>' + esc(nx.l) + '</b>' + (nx.due ? '<span class="ops-due' + dueCls(nx.due, today) + '">期限 ' + md(nx.due) + '</span>' : '') +
      (nx.w === 'wait' ? '<span class="ops-wait">⏳ 返事待ち</span>' : nx.w === 'doing' ? '<span class="ops-doing">作業中</span>' : '') + (nx.who ? '<span class="ops-who">👤 ' + esc(nameOf(nx.who)) + '</span>' : '') : '')) +
      (sm.overdue ? ' <span class="ops-warn">⚠ 期限切れ ' + sm.overdue + '</span>' : '') +
      (sm.irr ? ' <span class="ops-irr" title="予定外に発生した作業（イレギュラー）">⚠ イレギュラー ' + sm.irr + (sm.irrOpen ? '（未完了 ' + sm.irrOpen + '）' : '') + '</span>' : '');
  }
  function dlBadge(x, today, skipDate) {
    const best = stsOf(x).map(o => ({ o, n: nearestDl(o.st, today) })).filter(v => v.n).sort((a, b) => (a.n.state === 'over' ? 0 : 1) - (b.n.state === 'over' ? 0 : 1) || a.n.x.d.localeCompare(b.n.x.d))[0];
    if (!best || (skipDate && best.n.x.d === skipDate)) return '';   // 期限の列と同じ日付なら出さない（Design 53）
    return ' <span class="ops-dl is-' + best.n.state + '">📅 ' + esc(stripLeg(dlLabel(best.o.st, best.n.x))) + ' ' + md(best.n.x.d) + '</span>';
  }
  // ship＝その便（レギュラー）・all＝探すとき用に全部の便の REF# も
  function idsOf(x, ship, all) {
    if (x.src === 'quote') return caseIds(x.r);
    return jobIds(x.job, ship ? ship.id : '', all);
  }
  function caseIds(r) { const f = (r && r.data && r.data.fields) || {}; return [f['qf-core-ref'], f['qf-core-ref2']].map(normId).filter(Boolean); }
  // 🔁 レギュラーは便ごとに基幹 REF# を持つ（2026-12・sh.coreId／coreId2）。便を指定しなければ「いまの便」、便に無ければ取引全体（data.coreId）
  const shipIds = sh => sh ? [sh.coreId, sh.coreId2].map(normId).filter(Boolean) : [];
  function jobIds(j, shipId, all) {
    const d = (j && j.data) || {}, base = [d.coreId, d.coreId2].map(normId).filter(Boolean);
    if (!j || j.kind !== 'regular') return base;
    const ships = d.ships || [];
    if (all) return [...new Set(ships.reduce((a, sh) => a.concat(shipIds(sh)), []).concat(base))];
    const sh = shipId ? ships.find(x => x.id === shipId) : (regularInfo(j).cur || null);
    const v = shipIds(sh);
    return v.length ? v : base;
  }
  // 基幹 REF# の札（🗓 月・🌳 系譜・作業の進み具合の見出し・案件チャットの見出し・2026-12）。往復は 2 つ並べる。
  //   empty＝まだ無いとき「REF# 未入力」を薄く出す（月のカレンダーは狭いので出さない）
  function refTagsHtml(ids, empty) {
    if (!ids || !ids.length) return empty ? '<span class="o-reftag is-empty" title="基幹 REF# はまだ入っていません">REF# 未入力</span>' : '';
    return ids.map(v => '<span class="o-reftag" title="基幹 REF#"><i>#</i>' + esc(v) + '</span>').join('');
  }
  // 案件チャット（ops-mail.js）の見出し用：'q:<見積id>'／'j:<進行id>' の REF#。分からないときは null
  window.opsRefIds = function (target) {
    const m = /^(q|j):(.+)$/.exec(String(target || '')); if (!m) return null;
    if (m[1] === 'q') { const r = rowById(m[2]); return r ? caseIds(r) : null; }
    const j = jobById(m[2]); return j ? jobIds(j) : null;
  };
  // 期限の列：その案件の済んでいない作業のうち、いちばん近い期限（次の作業の期限・つないだ締め切りと同期済み）
  function relText(d, today) {
    const n = daysBetween(today, d);
    return n === 0 ? '今日' : n === 1 ? '明日' : n > 1 ? n + '日後' : (-n) + '日過ぎ';
  }
  function dueCell(x, today) {
    const sm = x.sm, d = sm.all ? '' : sm.nearest;
    if (sm.all) return '<div class="opt-due is-all"><b>✓</b><small>完了</small></div>';
    if (!d) return '<div class="opt-due is-none"><b>—</b><small>期限なし</small></div>';
    const cls = d < today ? ' is-over' : d <= addDays(today, 1) ? ' is-soon' : '';
    const step = (x.st.s || []).find(s => !s.d && s.due === d);
    return '<div class="opt-due' + cls + '"' + (step ? ' title="' + esc('期限：' + stripLeg(step.l)) + '"' : '') + '><b>' + md(d) + '</b><small>' + relText(d, today) + '</small></div>';
  }
  function nextCell(x, today) {
    const sm = x.sm, nx = sm.next, j = x.job;
    if (sm.all) return '<div class="opt-next"><span class="ops-next is-all">✅ すべて完了</span></div>';
    if (j && j.kind === 'regular' && !sm.curShip) return '<div class="opt-next"><span class="ops-next">便がありません（［＋］で次の便を足す）</span></div>';
    if (!nx) return '<div class="opt-next"></div>';
    const ship = j && j.kind === 'regular' && sm.curShip ? esc(sm.curShip.label || '便') + '：' : '';
    const who = nx.who ? '<span class="opt-who">担当 ' + esc(nameOf(nx.who)) + '</span>' : '<span class="opt-who is-none">担当なし</span>';
    const bc = stsOf(x).map(o => summary(o.st).core).find(Boolean);
    const ball = bc ? '<span class="ops-ball" title="' + esc('コアポイント「' + bc.l + '」が済むまで、以降の作業は止まっています') + '">🏐 ' + esc(ballOf(bc, x.customer)) + '</span>' : '';
    return '<div class="opt-next"><div class="opt-next-l">次：<b title="' + esc(nx.l) + '">' + ship + esc(nx.l) + '</b>' + ball + dlBadge(x, today, sm.nearest) +
      (nx.w === 'wait' ? '<span class="ops-wait">⏳ 返事待ち</span>' : nx.w === 'doing' ? '<span class="ops-doing">作業中</span>' : '') +
      (sm.irr ? ' <span class="ops-irr" title="予定外に発生した作業（イレギュラー）">⚠ イレギュラー ' + sm.irr + (sm.irrOpen ? '（未完了 ' + sm.irrOpen + '）' : '') + '</span>' : '') + '</div>' + who + '</div>';
  }
  function progCell(x) {
    const sm = x.sm, j = x.job;
    if (j && j.kind === 'regular') return '<div class="opt-prog opt-prog-reg"><span class="opt-ships">便 ' + sm.ships + '（進行中 ' + sm.open + (sm.unbilled ? '・未請求 ' + sm.unbilled : '') + '）</span></div>';
    const pct = sm.total ? Math.round(sm.done / sm.total * 100) : 0;
    return '<div class="opt-prog"><span class="opt-pbar" role="img" aria-label="' + sm.done + ' / ' + sm.total + ' 完了"><span style="width:' + pct + '%"></span></span><b>' + sm.done + '/' + sm.total + '</b></div>';
  }
  function undoHtml(x) {
    if (!PEND || PEND.key !== x.key) return '';
    const left = Math.max(0, Math.ceil((PEND.until - Date.now()) / 1000));
    return '<li class="opt-undo" role="status"><span>✓ ' + esc(PEND.ref) + '『' + esc(PEND.label) + '』を完了しました' + (PEND.next ? '　<small>次：' + esc(PEND.next) + '</small>' : '') + '</span>' +
      '<button type="button" class="opt-btn opt-undo-b" data-opt="undo">元に戻す（<span id="optUndoN">' + left + '</span>）</button></li>';
  }
  // 行の 1 段目：基幹 REF# → お客様名（REF# が無い進行は「REF# 未入力」を押すと、その場で入力できる）
  // ---- 件名をその場で直す（2026-12 ユーザー依頼：一覧・系譜の件名を押すと入力欄に）----
  // 見積の案件＝案件名（qf-case-name）だけを直す（頭の見積番号「R-B1 /」はそのまま）。進行（スポット・レギュラー・分納）＝進行の名前（ops_jobs.title）。
  // 押しただけでは何も変わらない。Enter／［保存］で保存、Esc／［やめる］で元のまま。見るだけ（未ログイン・ほかの人が見積を編集中）のときは押せない。
  function ttlParts(src, id) {
    if (src === 'quote') {
      const r = rowById(id); if (!r) return null;
      const f = (r.data && r.data.fields) || {};
      const memo = String(f['qf-case-name'] || '').trim() || String(f['qf-memo'] || '').split('\n')[0].trim();
      return { pre: f['qf-ref'] || r.ref || '', val: memo || r.name || '', ro: idReadOnly('case', id) };
    }
    const j = jobById(id); if (!j) return null;
    return { pre: '', val: j.title || '', ro: !(typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn()) };
  }
  // cls＝いまの件名の要素の class（一覧＝'opt-ttl'・系譜＝'oln-ct'）。empty＝名前が無いときの字
  function ttlHtml(src, id, title, tag, cls, empty) {
    const k = (src === 'quote' ? 'q:' : 'j:') + id, P = ttlParts(src, id), idA = esc(encodeURIComponent(id));
    const at = ' data-src="' + (src === 'quote' ? 'quote' : 'job') + '" data-id="' + idA + '"';
    if (P && !P.ro && TAB.ttlEdit === k) {
      return '<span class="opt-ttl-edit"' + at + '>' + (P.pre ? '<span class="opt-ttl-pre">' + esc(P.pre) + ' /</span>' : '') +
        '<input type="text" class="opt-ttl-in" maxlength="80" autocomplete="off" value="' + esc(TAB.ttlVal) + '" placeholder="' + (src === 'quote' ? '案件名（空なら付箋の 1 行目）' : '進行の名前') + '" aria-label="' + (src === 'quote' ? '案件名' : '進行の名前') + '">' +
        '<button type="button" class="opt-btn opt-btn-pri" data-opt="ttlsave"' + at + '>保存</button><button type="button" class="opt-btn" data-opt="ttlcancel">やめる</button></span>';
    }
    const txt = esc(title || empty);
    if (!P || P.ro) return '<' + tag + ' class="' + cls + '" title="' + esc(title) + '">' + txt + '</' + tag + '>';
    // 一覧の行（Design 63）：名前を押すと案件が開く。直すのは横の［✎］だけ（名前を押して編集に入るまちがいを減らす）
    if (cls === 'opt-ttl') return '<' + tag + ' class="' + cls + '" title="' + esc(title) + '">' + txt + '</' + tag + '><button type="button" class="opt-ttl-pen" data-opt="ttledit"' + at + ' title="名前をここで直す" aria-label="名前を直す">✎</button>';
    return '<button type="button" class="' + cls + ' opt-ttl-b" data-opt="ttledit"' + at + ' title="' + esc(title) + '（押すと名前をここで直せます）">' + txt + '</button>';
  }
  async function ttlSave(src, idA) {
    const id = decodeURIComponent(idA), v = String(TAB.ttlVal || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const P = ttlParts(src, id); if (!P || P.ro) { TAB.ttlEdit = ''; renderTab(); return; }
    if (v === P.val) { TAB.ttlEdit = ''; TAB.ttlVal = ''; renderTab(); return; }
    let ok;
    if (src === 'quote') ok = await saveFields(id, { 'qf-case-name': v }, '✎ 案件名を「' + (v || '（空・付箋の 1 行目）') + '」にしました');
    else {
      if (!v) { toast('⚠️ 進行の名前は空にできません', 'warn', 3000); ttlFocus(); return; }
      ok = await saveJob(id, { title: v });
    }
    if (ok) { TAB.ttlEdit = ''; TAB.ttlVal = ''; toast('件名を直しました', 'success', 2000); refreshAll(); renderTab(); }
    else ttlFocus();
  }
  function ttlFocus() {
    if (!TAB.ttlEdit) return;
    const i = document.querySelector('#opsRoot .opt-ttl-in'); if (!i || document.activeElement === i) return;
    i.focus(); try { i.select(); } catch (e) {}
  }
  const refKind = x => x.src === 'quote' ? 'case' : 'job';
  const refKey = (x, n) => refKind(x) + ':' + x.id + ':' + n;
  function refHtml(x) {
    const kind = refKind(x), legs = idLegs(kind, x.id); if (!legs.length) return '';
    const ro = idReadOnly(kind, x.id), idA = esc(encodeURIComponent(x.id));
    return legs.map(L => {
      const lb = L.label ? '<small>' + L.label + '</small>' : '';
      const at = ' data-kind="' + kind + '" data-id="' + idA + '" data-n="' + L.n + '"';
      if (TAB.refEdit === refKey(x, L.n)) {
        return '<span class="opt-ref-edit"' + at + '>' + lb + '<input type="text" class="opt-ref-in" maxlength="40" autocomplete="off" spellcheck="false" inputmode="latin" value="' + esc(TAB.refVal || '') + '" placeholder="' + esc(ID_EX ? '例）' + (ID_MASK ? idExFor(L.dir) : ID_EX) : '基幹 REF#') + '" aria-label="基幹 REF#' + (L.label ? '（' + L.label + '）' : '') + '">' +
          '<button type="button" class="opt-btn opt-btn-pri opt-ref-ok" data-opt="refsave"' + at + '>保存</button><button type="button" class="opt-btn" data-opt="refcancel">やめる</button>' +
          (ID_MASK && ID_RE ? (r => '<span class="oid-fmt ' + r[1] + '">' + r[0] + '</span>')(idFmtHint(TAB.refVal)) : '') + '</span>';
      }
      if (L.val) return '<span class="opt-ref" title="基幹 REF#（サイバーポートの取引名）">' + lb + 'REF# ' + esc(normId(L.val)) + '</span>' + refAiChip(kind, x.id, L) + cpMarkHtml(L.val);
      return ro ? '<span class="opt-ref is-empty" title="基幹 REF# はまだ入っていません">' + lb + 'REF# 未入力</span>'
        : '<button type="button" class="opt-ref is-empty" data-opt="refedit"' + at + ' title="押すと基幹 REF# をここで入力できます">' + lb + 'REF# 未入力 ✎</button>';
    }).join('');
  }
  // 案件の 2 行目（輸送モードの横）の REF#：12px の灰の字。未入力は押すとその場で入力（Design 61・2）
  // 🤖 メールから読んだ REF#（まだ人が確かめていない）の小さな印（2026-12）
  function refAiChip(kind, id, L) {
    const mk = refMarkOf(kind, id, L.n, L.val);
    return mk ? '<span class="o-refai" title="' + esc('メールから自動で入れた番号です（確認待ち）。' + (mk.subj ? '件名：' + mk.subj : '')) + '">🤖</span>' : '';
  }
  // 🔁 レギュラーは「いまの便」の REF#（便ごとに持つ・2026-12）。入れるのは［⚙ 基本情報・料金］の便の欄
  function regMetaRef(x) {
    const j = x.job, cur = regularInfo(j).cur; if (!cur) return null;
    const legs = shipLegs(j, cur); if (!legs.some(L => L.val) && (j.data.coreId || j.data.coreId2)) return null;   // 以前のレギュラー（取引全体の番号だけ）は今までどおり
    const lb0 = cur.label ? '（' + cur.label + '）' : '（いまの便）';
    return legs.map(L => {
      const lb = L.label ? L.label + ' ' : '';
      if (L.val) return ' · <span class="opt-meta-ref" title="' + esc('いまの便' + lb0 + 'の基幹 REF#') + '">' + esc(lb) + 'REF# ' + esc(normId(L.val)) + '</span>' + (cur.refAi && cur.refAi[L.n] && normId(cur.refAi[L.n].v) === normId(L.val) ? '<span class="o-refai" title="メールから自動で入れた番号です（確認待ち）">🤖</span>' : '') + cpMarkHtml(L.val);
      return ' · <span class="opt-meta-ref is-empty" title="いまの便の REF# は［開く］→ 見出しの ⚙ の便の欄で入れます">' + esc(lb) + 'REF# 未入力' + esc(lb0) + '</span>';
    }).join('');
  }
  function metaRef(x) {
    if (x.src === 'regular') { const v = regMetaRef(x); if (v !== null) return v; }
    const kind = refKind(x), legs = idLegs(kind, x.id); if (!legs.length) return '';
    if (legs.some(L => TAB.refEdit === refKey(x, L.n))) return '<span class="opt-meta-ref is-edit">' + refHtml(x) + '</span>';
    const ro = idReadOnly(kind, x.id), idA = esc(encodeURIComponent(x.id));
    return legs.map(L => {
      const lb = L.label ? L.label + ' ' : '';
      if (L.val) return ' · <span class="opt-meta-ref" title="基幹 REF#（サイバーポートの取引名）">' + esc(lb) + 'REF# ' + esc(normId(L.val)) + '</span>' + refAiChip(kind, x.id, L) + cpMarkHtml(L.val);
      return ro ? ' · <span class="opt-meta-ref is-empty">' + esc(lb) + 'REF# 未入力</span>'
        : ' · <button type="button" class="opt-meta-ref is-empty" data-opt="refedit" data-kind="' + kind + '" data-id="' + idA + '" data-n="' + L.n + '" title="押すと基幹 REF# をここで入力できます">' + esc(lb) + 'REF# を入れる</button>';
    }).join('');
  }
  async function refSave(kind, idA, n) {
    const id = decodeURIComponent(idA), raw = TAB.refVal || '';
    if (!normId(raw) || idBlank(idMask(raw, true))) { toast('基幹 REF# を入れてください（例：' + (ID_MASK ? idExFor((idLegs(kind, decodeURIComponent(idA)).find(v => v.n === n) || {}).dir) : ID_EX || '') + '）', 'warn', 3500); return; }
    await idSave(kind, id, n, raw);
    const L = idLegs(kind, id).find(v => v.n === n);
    if (L && L.val && normId(L.val) === idMask(raw, true)) { TAB.refEdit = ''; TAB.refVal = ''; renderTab(); }
    else refFocus();   // 形が違う・ほかで使用中などで保存しなかったときは入力を続ける
  }
  function refFocus() {
    if (!TAB.refEdit) return;
    const i = document.querySelector('#opsRoot .opt-ref-in'); if (!i || document.activeElement === i) return;
    i.focus(); try { i.setSelectionRange(i.value.length, i.value.length); } catch (e) {}
  }
  // 行の［⋯］の小窓：画面の下に入りきらず、上に余裕があるときは上に開く（2026-12）
  // 行の右は［✓ 次を完了／＋ 便］と［›］だけ（Design 63：行のどこを押しても開く。行の ⋯ の項目は案件の ⋯ へ移した）
  const goBtn = (opt, id) => '<button type="button" class="opt-btn opt-a2 opt-go" data-opt="' + opt + '" data-id="' + id + '" title="案件を開く" aria-label="案件を開く">›</button>';
  // 3 行目の［💼 見積］（見積とつながっている案件だけ）
  const quoteLink = pid => ' · <button type="button" class="opt-meta-q" data-opt="quote" data-id="' + esc(encodeURIComponent(pid)) + '" title="見積の入力画面を開く">💼 見積</button>';
  // 一覧の行の 2 行目（お客様・種類・向きと輸送モード・区間）と 3 行目（番号・REF#・見積）
  function rowSub(x, badge, extra) {
    const c = String(x.customer || '').trim();
    const parts = [[dirLbl(x), x.mode].filter(Boolean).join(' '), portsText(x) ? '⚓ ' + portsText(x) : '', extra].filter(Boolean);
    return '<small class="opt-sub63">' + (c ? '<span class="opt-cust" title="お客様：' + esc(c) + '">' + esc(c) + '</span>' : '<span class="opt-cust is-none">お客様未設定</span>') +
      ' · ' + badge + (parts.length ? ' · ' + esc(parts.join(' · ')) : '') + '</small>';
  }
  const refHtml63 = ref => ref ? '<span class="opt-qref">' + esc(ref) + '</span>' + refBtn(ref) : '';
  const rowMeta = h => h.replace(/^\s*·\s*/, '');
  function rowHtml(x, today, child) {
    const sm = x.sm, id = esc(encodeURIComponent(x.id));
    const badge = '<span class="opt-kind opt-kind-' + x.src + '">' + KIND_LBL[x.src].replace(/^\S+\s/, '') + '</span>' +
      (x.src === 'regular' && x.job.data.grewFrom ? '<span class="opt-grew" title="スポットから育ったレギュラー（1 回目の出荷は「便1」）">🌱</span>' : '');
    const d = sm.all ? '' : sm.nearest, tone = d && d < today ? ' is-over' : d && d <= addDays(today, 1) ? ' is-soon' : '';
    const cls = 'opt-row' + (child ? ' is-child' : '') + (sm.all ? ' is-all' : '') + (sm.overdue ? ' has-over' : '') + tone;
    const nextBtn = (act, lock) => !sm.all && sm.next && !lock ? '<button type="button" class="opt-btn opt-btn-ok" data-opt="' + act + '" data-id="' + id + '" title="「' + esc(sm.next.l) + '」を完了にする（5 秒は元に戻せます）"><span class="opt-l-long">✓ 次を完了</span><span class="opt-l-short">✓ 次</span></button>' : '';
    if (x.src === 'quote') {
      const lockedBy = typeof window.cloudIsLockedByOther === 'function' ? window.cloudIsLockedByOther(x.id) : null;
      // Design 63：1 行目＝案件名 ✎ 💬／2 行目＝お客様・種類・向きと輸送モード・区間／3 行目＝番号・REF#・［💼 見積］
      return '<li class="' + cls + '" data-src="quote" data-key="' + esc(x.key) + '">' + dueCell(x, today) +
        '<div class="opt-main"><span class="opt-t">' + ttlHtml('quote', x.id, (ttlParts('quote', x.id) || {}).val || x.title, 'b', 'opt-ttl', '（案件名なし）') + testChip(x) + '<span class="onew-chip" data-onew="' + esc(x.key) + '" hidden></span>' + chatChipHtml(x) + wsChipHtml(x) + '</span>' +
        rowSub(x, badge, '') + '<small class="opt-meta">' + rowMeta(refHtml63(refOf(x.r)) + metaRef(x) + quoteLink(x.id) + (lockedBy ? '<span class="opt-lock"> · 🔒 ' + esc(nameOf(lockedBy)) + ' さんが編集中</span>' : '')) + '</small></div>' +
        progCell(x) + nextCell(x, today) +
        '<div class="opt-acts"><span class="opt-a1">' + nextBtn('next', lockedBy) + '</span>' + goBtn('list', id) + '</div></li>' + undoHtml(x);
    }
    const j = x.job, tot = totalsText(chargeTotals(j.data.charges));
    const linkQ = j.preset_id ? rowById(j.preset_id) : null;
    return '<li class="' + cls + '" data-src="' + x.src + '" data-key="' + esc(x.key) + '">' + dueCell(x, today) +
      '<div class="opt-main"><span class="opt-t">' + ttlHtml('job', x.id, x.title, 'b', 'opt-ttl', '（名前なし）') + testChip(x) + '<span class="onew-chip" data-onew="' + esc(x.key) + '" hidden></span>' + chatChipHtml(x) + wsChipHtml(x) + (j.preset_id ? (j.data.split && splitsOf(j.preset_id).length > 1 ? '<span class="opt-link opt-split" title="同じ見積から作った分納' + (j.data.splitLbl ? '（' + esc(j.data.splitLbl) + ' をまとめた出荷）' : 'の ' + j.data.split + ' 件目') + '">📦 ' + esc(splitName(j)) + (j.data.splitLbl ? '' : '/' + splitsOf(j.preset_id).length) + '</span>' : '') : '') + '</span>' +
      rowSub(x, badge, tot ? '請求 ' + tot + (j.kind === 'regular' ? '／便' : '') : '') + '<small class="opt-meta">' + rowMeta((linkQ ? refHtml63(refOf(linkQ)) : '') + metaRef(x) + (j.preset_id && linkQ ? quoteLink(j.preset_id) : '')) + '</small></div>' +
      progCell(x) + nextCell(x, today) +
      '<div class="opt-acts"><span class="opt-a1">' + (j.kind === 'regular' ? (j.status !== 'done' ? '<button type="button" class="opt-btn opt-btn-ok opt-ship" data-opt="ship" data-id="' + id + '" title="次の便を足す">＋ 便</button>' : '') : nextBtn('jnext', false)) + '</span>' +
        goBtn('job', id) + '</div></li>' + undoHtml(x);
  }
  function quickDone(idAttr, btn) {
    const id = decodeURIComponent(idAttr); pendFlush();
    const r = rowById(id); if (!r) return;
    if (typeof window.cloudIsLockedByOther === 'function' && window.cloudIsLockedByOther(id)) return;
    const st = JSON.parse(JSON.stringify(stateOf(r))), x = st.s.find(s => !s.d); if (!x) return;
    x.d = true; x.at = new Date().toISOString(); x.by = me();
    const all = st.s.every(s => s.d), nx = st.s.find(s => !s.d);
    const ref = ((r.data && r.data.fields && r.data.fields['qf-ref']) || r.ref || '');
    pendStart({ key: 'q:' + id, st, label: x.l, next: nx ? nx.l : '', ref,
      commit: async () => {
        const ok = await save(id, st, '✅ 業務：「' + x.l + '」を完了' + (all ? '（すべての作業が完了）' : ''));
        if (!ok) toast('⚠️ 「' + x.l + '」の完了を保存できませんでした', 'warn', 5000);
        refreshAll();
      } });
  }
  function quickDoneJob(idAttr, btn) {
    pendFlush();
    const j0 = jobById(decodeURIComponent(idAttr)); if (!j0) return;
    const d = jobData(j0);
    let st;
    if (j0.kind === 'regular') { const ri = regularInfo({ data: d }); if (!ri.cur) return; st = d.ships.find(s => s.id === ri.cur.id).st; }
    else st = d.st;
    const x = st.s.find(s => !s.d); if (!x) return;
    x.d = true; x.at = new Date().toISOString(); x.by = me();
    const nx = st.s.find(s => !s.d);
    const job = Object.assign({}, j0, { data: d });
    pendStart({ key: 'j:' + j0.id, job, label: x.l, next: nx ? nx.l : '', ref: j0.title || '',
      commit: async () => { await saveJob(j0.id, { data: d }); } });
  }
  function openQuote(idAttr) {
    const btn = document.querySelector('.cat-btn[aria-controls="tab-quote-make"]');
    if (typeof window.switchCategory === 'function') window.switchCategory('quote', btn);
    setTimeout(() => { if (typeof window.cloudLoadPreset === 'function') window.cloudLoadPreset(idAttr); }, 0);
  }
  function goDash() {
    const btn = document.querySelector('.cat-btn[aria-controls="tab-quote-make"]');
    if (typeof window.switchCategory === 'function') window.switchCategory('quote', btn);
    if (typeof window.qpShowDashboard === 'function') setTimeout(() => window.qpShowDashboard(), 0);
  }
  async function reload() {
    TAB.loading = true; renderTab();
    try { if (typeof window.cloudListPresets === 'function') await window.cloudListPresets(true); } catch (e) {}
    try { await loadJobs(true); } catch (e) {}
    TAB.loading = false; renderTab();
  }
  // ダッシュボードの帯・カードの札から：「進行管理」タブを開いて、その絞り込みにする
  function opsGoTab(filter) {
    if (filter && FILTERS.some(f => f[0] === filter)) { setF(filter); if (filter !== 'active') TAB.view = 'list'; }
    if (_cur) close();
    const btn = document.querySelector('.cat-btn[aria-controls="tab-ops"]');
    if (typeof window.switchCategory === 'function') window.switchCategory('ops', btn);
    else renderTab();
  }
  window.initOpsTab = function () { if (!JOBS.loaded) loadJobs(); renderTab(); };
  window.opsGoDash = goDash;

  // ---------- 進行を作る（スポット／レギュラー） ----------
  function openCreate() {
    if (JOBS.missing) { toast('ℹ️ 先に Supabase で docs/sql/ops-jobs.sql を実行してください', 'warn', 5000); return; }
    let ov = $('ojNew');
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'ojNew'; ov.className = 'opm-overlay'; ov.hidden = true;
      ov.innerHTML = '<div class="opm-box opm-box-sm" role="dialog" aria-modal="true" aria-labelledby="ojNewT">' +
        '<div class="opm-head"><div class="opm-head-t"><b id="ojNewT">＋ 進行を作る</b><small>見積を作らない取引の進行です。料金の控えは、作ったあとに入れられます</small></div><button type="button" class="opm-x" data-ojn="close" aria-label="閉じる">✕</button></div>' +
        '<div class="opm-body">' +
          '<fieldset class="oj-kind"><legend>種類</legend>' +
            '<label class="oj-kind-o"><input type="radio" name="ojNewKind" value="spot" checked><span><b>⚡ スポット</b><small>1 回きりの取引。料金の控えとチェックリスト</small></span></label>' +
            '<label class="oj-kind-o"><input type="radio" name="ojNewKind" value="regular"><span><b>🔁 レギュラー</b><small>同じ料金で繰り返す取引。出荷のたびに「便」を足す</small></span></label>' +
          '</fieldset>' +
          '<label class="oj-f"><span>名前 <em>必須</em></span><input type="text" id="ojNewTitle" maxlength="80" placeholder="例：A社 東京→上海 毎月便"></label>' +
          '<label class="oj-f"><span>お客様</span><input type="text" id="ojNewCust" maxlength="80" list="ojCustList" placeholder="例：株式会社サンプル商事"></label>' +
          '<div class="oj-f2"><label class="oj-f"><span>輸出入</span><select id="ojNewDir">' + DIRS.map(d => '<option value="' + d[0] + '">' + d[1] + '</option>').join('') + '</select></label>' +
          '<label class="oj-f"><span>輸送モード</span><select id="ojNewMode">' + MODES.map(m => '<option value="' + esc(m) + '">' + (m || '（未設定）') + '</option>').join('') + '</select></label></div>' +
          '<div class="oj-f2"><label class="oj-f"><span>⚓ 積出港（POL）</span><input type="text" id="ojNewPol" maxlength="60" list="portSuggestions" placeholder="例：TOKYO"></label>' +
          '<label class="oj-f"><span>⚓ 揚げ港（POD）</span><input type="text" id="ojNewPod" maxlength="60" list="portSuggestions" placeholder="例：SHANGHAI"></label></div>' +
          '<p class="oj-hint">輸出入と輸送モードから、作業のひな形（ブッキング → SI → 通関…）を選びます。</p>' +
          '<div class="opm-foot"><button type="button" class="opm-btn" data-ojn="close">キャンセル</button><button type="button" class="opm-btn opm-btn-pri" data-ojn="ok">作る</button></div>' +
        '</div></div><datalist id="ojCustList"></datalist>';
      document.body.appendChild(ov);
      ov.addEventListener('click', e => {
        if (e.target === ov) return closeCreate();
        const b = e.target.closest('[data-ojn]'); if (!b) return;
        if (b.dataset.ojn === 'close') closeCreate(); else if (b.dataset.ojn === 'ok') doCreate();
      });
      ov.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.target.tagName === 'INPUT' && e.target.type === 'text') { e.preventDefault(); doCreate(); } else if (e.key === 'Escape') { e.stopPropagation(); closeCreate(); } });
    }
    const names = new Set(); rowsAll().forEach(r => r.customer && names.add(r.customer)); JOBS.list.forEach(j => j.customer && names.add(j.customer));
    $('ojCustList').innerHTML = [...names].sort((a, b) => a.localeCompare(b, 'ja')).map(n => '<option value="' + esc(n) + '">').join('');
    $('ojNewTitle').value = ''; $('ojNewCust').value = ''; $('ojNewDir').value = ''; $('ojNewMode').value = ''; $('ojNewPol').value = ''; $('ojNewPod').value = '';
    $('ojNewTitle').classList.remove('is-err');
    ov.hidden = false; document.body.classList.add('opm-open');
    $('ojNewTitle').focus();
  }
  function closeCreate() { if ($('ojNew')) $('ojNew').hidden = true; if ((!$('ojModal') || $('ojModal').hidden) && (!$('opmModal') || $('opmModal').hidden)) document.body.classList.remove('opm-open'); }
  async function doCreate() {
    const title = $('ojNewTitle').value.trim();
    if (!title) { $('ojNewTitle').classList.add('is-err'); $('ojNewTitle').focus(); toast('⚠️ 名前を入れてください', 'warn'); return; }
    const kind = (document.querySelector('input[name="ojNewKind"]:checked') || {}).value || 'spot';
    const data = { dir: $('ojNewDir').value, mode: $('ojNewMode').value, pol: $('ojNewPol').value.trim().toUpperCase(), pod: $('ojNewPod').value.trim().toUpperCase(), route: '', note: '', charges: [], ships: [] };
    data.route = [data.pol, data.pod].filter(Boolean).join(' → ');
    if (kind === 'spot') data.st = fromTemplate({ fields: { 'cond-direction': data.dir, 'cond-mode': data.mode } });
    const c = client(); if (!c) return;
    const btn = document.querySelector('#ojNew [data-ojn="ok"]'); if (btn) btn.disabled = true;
    const { data: rows, error } = await c.from('ops_jobs').insert({ kind, title, customer: $('ojNewCust').value.trim(), status: 'active', data, created_by: me(), updated_by: me() }).select('*');
    if (btn) btn.disabled = false;
    if (error || !rows || !rows.length) { if (isMissingTable(error)) { JOBS.missing = true; renderTab(); } toast('⚠️ 作れませんでした' + (error ? '：' + error.message : ''), 'warn', 5000); return; }
    const j = normJob(rows[0]); JOBS.list.unshift(j);
    closeCreate();
    toast('✅ 「' + title + '」を作りました', 'success', 2500);
    refreshAll();
    openJob(encodeURIComponent(j.id));
  }

  // ---------- 進行の画面（#ojModal：基本・料金の控え・チェックリスト／便・見積との紐付け） ----------
  let _job = null;   // 開いている進行の id
  function ensureJobModal() {
    if ($('ojModal')) return;
    const ov = document.createElement('div'); ov.id = 'ojModal'; ov.className = 'opm-overlay'; ov.hidden = true;
    ov.innerHTML = '<div class="opm-box opm-box-job" role="dialog" aria-modal="true" aria-labelledby="ojTitle">' +
      '<div class="opm-head"><div class="opm-head-t"><b id="ojTitle">進行</b><small id="ojSub"></small></div><button type="button" class="opm-x" data-oj="close" aria-label="閉じる">✕</button></div>' +
      '<div class="opm-body" id="ojBody"></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', e => {
      if (e.target === ov) return closeJob();
      const b = e.target.closest('[data-oj]'); if (!b) return;
      const a = b.dataset.oj, i = +b.dataset.i;
      if (a === 'close') closeJob();
      else if (a === 'steps') openJobSteps(_job, b.dataset.ship || '');
      else if (a === 'cadd') chargeAdd();
      else if (a === 'cdel') chargeDel(i);
      else if (a === 'shipadd') addShip(encodeURIComponent(_job));
      else if (a === 'shipdel') shipDel(b.dataset.ship);
      else if (a === 'shiprefundo') shipRefSave(_job, b.dataset.ship, +b.dataset.n || 1, '', true);
      else if (a === 'grow') growJob(_job);
      else if (a === 'mkquote') makeQuote(_job);
      else if (a === 'openq') { const j = jobById(_job); if (j && j.preset_id) { closeJob(); openQuote(encodeURIComponent(j.preset_id)); } }
      else if (a === 'unlink') unlinkQuote();
      else if (a === 'linkq') linkQuote(b.dataset.pid);
      else if (a === 'split') { const j = jobById(_job); if (j && j.preset_id) splitFromQuote(encodeURIComponent(j.preset_id)); }
      else if (a === 'sib') { const jid = b.dataset.jid; if (jid && jobById(jid)) { _job = jid; renderJob(); } }
      else if (a === 'bmall') { if (typeof window.bmShowForCarrier === 'function') window.bmShowForCarrier(b.dataset.name, e); }
      else if (a === 'bmadd') { if (typeof window.openAddBmModal === 'function') window.openAddBmModal({ carrier: b.dataset.name }); }
      else if (a === 'bmfile') { if (typeof window.bmOpenFilePath === 'function') window.bmOpenFilePath(b.dataset.path); }
      else if (a === 'status') setStatus(b.dataset.v);
      else if (a === 'delete') delJob();
    });
    ov.addEventListener('change', e => {
      const t = e.target, j = jobById(_job); if (!j) return;
      if (t.dataset.ojF) {
        const k = t.dataset.ojF, v = t.value.trim();
        if (k === 'title') { if (!v) { t.value = j.title; toast('⚠️ 名前は空にできません', 'warn'); return; } saveJob(j.id, { title: v }); }
        else if (k === 'customer') saveJob(j.id, { customer: v });
        else if (k === 'pol' || k === 'pod') { const d = jobData(j); d[k] = v.toUpperCase(); t.value = d[k]; syncRoute(d); saveJob(j.id, { data: d }); }
        else { const d = jobData(j); d[k] = t.tagName === 'TEXTAREA' ? t.value : v; saveJob(j.id, { data: d }); }
      } else if (t.dataset.ojC !== undefined) {
        const d = jobData(j), c = d.charges[+t.dataset.ojC]; if (!c) return;
        c[t.dataset.k] = (t.dataset.k === 'qty' || t.dataset.k === 'price') ? (t.value === '' ? '' : parseFloat(t.value) || 0) : t.value.trim();
        saveJob(j.id, { data: d });
      } else if (t.dataset.ojS !== undefined) {
        if (t.dataset.k === 'coreId' || t.dataset.k === 'coreId2') { shipRefSave(j.id, t.dataset.ojS, t.dataset.k === 'coreId2' ? 2 : 1, t.value); return; }
        const d = jobData(j), sh = d.ships.find(x => x.id === t.dataset.ojS); if (!sh) return;
        const k = t.dataset.k; sh[k] = k === 'billed' ? t.checked : t.value.trim();
        saveJob(j.id, { data: d });
      }
    });
    ov.addEventListener('input', e => { if (e.target.id === 'ojLinkQ') renderLinkList(e.target.value); });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.__opsHandled || !$('ojModal') || $('ojModal').hidden) return;
      if ((($('opmModal') && !$('opmModal').hidden)) || document.querySelector('.confirm-overlay')) return;
      e.stopPropagation(); closeJob();
    }, true);
  }
  // 一覧の［開く］（2026-12・ユーザー「案件ごとに最初の画面が違う」）：見積なしの進行も、見積の案件と同じく作業の進み具合から開く。
  //   レギュラーはいまの便（無ければ最後の便）。便がまだ 1 つも無いときだけ基本情報の画面。基本情報・料金は進み具合の見出しの右端の［⚙］から（作ったときだけは基本情報の画面から始まる）
  function openJobFromList(idAttr) {
    const j = jobById(decodeURIComponent(idAttr)); if (!j) { openJob(idAttr); return; }
    if (j.kind === 'regular') { const ri = regularInfo(j), sh = ri.cur || ri.ships[ri.ships.length - 1]; if (!sh) { openJob(idAttr); return; } openJobSteps(j.id, sh.id); return; }
    openJobSteps(j.id);
  }
  function openJob(idAttr) {
    const id = decodeURIComponent(idAttr); if (!jobById(id)) { toast('⚠️ 進行が見つかりません', 'warn'); return; }
    ensureJobModal(); _job = id; renderJob();
    $('ojModal').hidden = false; document.body.classList.add('opm-open');
    const x = $('ojModal').querySelector('.opm-x'); if (x) x.focus();
  }
  function closeJob() { if ($('ojModal')) $('ojModal').hidden = true; _job = null; if (!$('opmModal') || $('opmModal').hidden) document.body.classList.remove('opm-open'); }
  // 区間の文字 ⇔ 積出港・揚げ港（2026-12）。区間（route）は前からの表示・系譜が読むので、港を入れたら作り直す
  const routeSplit = s => String(s || '').split(/→|->|⇒|＞|>/).map(t => t.trim()).filter(Boolean);
  function syncRoute(d) {
    const rt = routeSplit(d.route);
    if (d.pol === undefined && rt.length) d.pol = rt[0].toUpperCase();
    if (d.pod === undefined && rt.length > 1) d.pod = rt[rt.length - 1].toUpperCase();
    d.route = [d.pol, d.pod].filter(Boolean).join(' → ');
  }
  // 見積から進行を作るときに写す港（見積のルートの最初の積み地・揚げ地）
  const quotePorts = r => { const f = fieldsOf(r); return { pol: String(linPort((r && r.pol) || f.z2Pol)[0] || '').toUpperCase(), pod: String(linPort((r && r.pod) || f.z2Pod)[0] || '').toUpperCase() }; };
  function renderJob() {
    const j = jobById(_job); if (!j || !$('ojBody')) return;
    const body = $('ojBody'), active = document.activeElement;
    let keep = null;   // 描き直しても、いま入力している欄に焦点を戻す
    if (active && body.contains(active) && active.matches('input,select,textarea')) {
      if (active.dataset.ojF) keep = '[data-oj-f="' + active.dataset.ojF + '"]';
      else if (active.dataset.ojC !== undefined) keep = '[data-oj-c="' + active.dataset.ojC + '"][data-k="' + active.dataset.k + '"]';
      else if (active.dataset.ojS !== undefined) keep = '[data-oj-s="' + active.dataset.ojS + '"][data-k="' + active.dataset.k + '"]';
      else if (active.id) keep = '#' + active.id;
    }
    $('ojTitle').textContent = KIND_LBL[j.kind] + '　' + (j.title || '');
    $('ojSub').textContent = (j.status === 'done' ? '✅ 完了　' : '') + '作成 ' + nameOf(j.created_by) + (j.updated_at ? '・更新 ' + whenText(j.updated_at) : '');
    const today = todayStr(), d = j.data;
    let h = j.kind === 'regular' && d.grewFrom ? '<p class="oj-grew">🌱 <b>' + (d.grewFrom.from === 'quote' ? '見積で始めたスポット' : '⚡ スポット') + 'から育ったレギュラー</b>（' + esc(md(isoDay(d.grewFrom.at)) || '') + ' に切り替え・' + esc(nameOf(d.grewFrom.by)) + '）。1 回目の出荷は「便1（元のスポット）」です。</p>' : '';
    h += '<section class="oj-sec"><h3>基本</h3><div class="oj-grid">' +
      '<label class="oj-f oj-f-wide"><span>名前</span><input type="text" data-oj-f="title" maxlength="80" value="' + esc(j.title) + '"></label>' +
      '<label class="oj-f"><span>お客様</span><input type="text" data-oj-f="customer" maxlength="80" list="ojCustList" value="' + esc(j.customer || '') + '"></label>' +
      (() => { const rt = routeSplit(d.route);   // 積出港・揚げ港（2026-12・港マスターの候補から選べる）。前の「区間」の文字は、港が空なら初めの値にする
        return '<label class="oj-f"><span>⚓ 積出港（POL）</span><input type="text" data-oj-f="pol" maxlength="60" list="portSuggestions" placeholder="例：TOKYO" value="' + esc(d.pol || rt[0] || '') + '"></label>' +
          '<label class="oj-f"><span>⚓ 揚げ港（POD）</span><input type="text" data-oj-f="pod" maxlength="60" list="portSuggestions" placeholder="例：SHANGHAI" value="' + esc(d.pod || (rt.length > 1 ? rt[rt.length - 1] : '') || '') + '"></label>'; })() +
      '<label class="oj-f"><span>輸出入</span><select data-oj-f="dir">' + DIRS.map(x => '<option value="' + x[0] + '"' + (d.dir === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
      '<label class="oj-f"><span>輸送モード</span><select data-oj-f="mode">' + MODES.map(m => '<option value="' + esc(m) + '"' + (d.mode === m ? ' selected' : '') + '>' + (m || '（未設定）') + '</option>').join('') + '</select></label>' +
      '<label class="oj-f oj-f-wide"><span>メモ</span><textarea data-oj-f="note" rows="2" maxlength="1000" placeholder="社内メモ（お客様には出ません）">' + esc(d.note || '') + '</textarea></label>' +
      '</div></section>';
    // 料金の控え
    const tot = chargeTotals(d.charges);
    h += '<section class="oj-sec"><h3>💴 請求料金の控え' + (j.kind === 'regular' ? '<small>（1 便あたり・どの便も同じ料金）</small>' : '') + '</h3>' +
      (d.charges.length ? '<div class="oj-ctable"><div class="oj-crow oj-chead"><span>項目</span><span>数量</span><span>単位</span><span>通貨</span><span>単価</span><span>金額</span><span></span></div>' +
        d.charges.map((c, i) => {
          const amt = (parseFloat(c.qty) || 0) * (parseFloat(c.price) || 0);
          return '<div class="oj-crow">' +
            '<input type="text" data-oj-c="' + i + '" data-k="name" maxlength="60" placeholder="例：OCEAN FREIGHT" value="' + esc(c.name || '') + '" aria-label="項目">' +
            '<input type="number" data-oj-c="' + i + '" data-k="qty" step="any" min="0" value="' + esc(c.qty === undefined ? '' : c.qty) + '" aria-label="数量">' +
            '<input type="text" data-oj-c="' + i + '" data-k="unit" maxlength="20" list="unit-list" placeholder="例：20\'GP" value="' + esc(c.unit || '') + '" aria-label="単位">' +
            '<select data-oj-c="' + i + '" data-k="ccy" aria-label="通貨">' + CCYS.map(k => '<option' + ((c.ccy || 'JPY') === k ? ' selected' : '') + '>' + k + '</option>').join('') + '</select>' +
            '<input type="number" data-oj-c="' + i + '" data-k="price" step="any" min="0" value="' + esc(c.price === undefined ? '' : c.price) + '" aria-label="単価">' +
            '<span class="oj-amt">' + (amt ? fmtAmt(amt, c.ccy || 'JPY') : '—') + '</span>' +
            '<button type="button" class="oj-icon" data-oj="cdel" data-i="' + i + '" title="この行を消す">✕</button></div>';
        }).join('') + '</div>' : '<p class="oj-empty">まだ料金がありません。</p>') +
      '<div class="oj-crow-foot"><button type="button" class="opm-btn" data-oj="cadd">＋ 料金の行を追加</button>' + (Object.keys(tot).length ? '<b class="oj-total">合計 ' + totalsText(tot) + '</b>' : '') + '</div></section>';
    // 進み具合
    if (j.kind === 'regular') {
      const ships = d.ships.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      h += '<section class="oj-sec"><h3>🚢 便<small>（出荷のたびに足す・新しい順）</small></h3>' +
        (ships.length ? '<ul class="oj-ships">' + ships.map(sh => {
          const sm = summary(sh.st);
          return '<li class="oj-ship' + (sm.all ? ' is-all' : '') + (sm.overdue ? ' has-over' : '') + '">' +
            '<input type="text" class="oj-ship-l" data-oj-s="' + esc(sh.id) + '" data-k="label" maxlength="40" value="' + esc(sh.label || '') + '" aria-label="便の名前">' +
            '<input type="date" data-oj-s="' + esc(sh.id) + '" data-k="date" value="' + esc(sh.date || '') + '" aria-label="出荷日">' +

            '<span class="opt-prog"><span class="ops-segs" aria-hidden="true">' + segsHtml(sh.st, today) + '</span><b>' + sm.done + '/' + sm.total + '</b></span>' +
            '<span class="oj-ship-next">' + nextHtml(sm, today) + (sh.billed && !sm.done && sm.total && sh.date && sh.date < today ? ' <span class="oj-ship-unrec" title="請求済みの過去の便ですが、作業のチェックが 1 つも入っていません">作業が未記録</span>' : '') + '</span>' +
            '<label class="oj-billed"><input type="checkbox" data-oj-s="' + esc(sh.id) + '" data-k="billed"' + (sh.billed ? ' checked' : '') + '> 請求済み</label>' +
            '<button type="button" class="opm-btn" data-oj="steps" data-ship="' + esc(sh.id) + '">☑ チェックリスト</button>' +
            '<button type="button" class="oj-icon" data-oj="shipdel" data-ship="' + esc(sh.id) + '" title="この便を消す">✕</button>' +
            '<span class="oj-ship-meta">' + shipRefHtml(j, sh) + (sh.from === 'spot' ? '<span class="oj-ship-from" title="スポットだったときの記録を、この便に引き継ぎました">🌱 元のスポット</span>' : '') + '</span></li>';
        }).join('') + '</ul>' : '<p class="oj-empty">まだ便がありません。出荷が決まったら［＋ 便を追加］で足してください（作業のひな形が付きます）。</p>') +
        (j.status === 'done' ? '' : '<div class="oj-crow-foot"><button type="button" class="opm-btn" data-oj="shipadd">＋ 便を追加</button></div>') + '</section>';
    } else {
      const sm = summary(d.st), pct = sm.total ? Math.round(sm.done / sm.total * 100) : 0;
      h += '<section class="oj-sec"><h3>☑ 作業の進み具合</h3><div class="opm-prog"><div class="opm-bar"><span style="width:' + pct + '%"></span></div><b>' + sm.done + ' / ' + sm.total + ' 完了</b>' +
        '<span class="oj-ship-next">' + nextHtml(sm, today) + '</span><button type="button" class="opm-btn" data-oj="steps">☑ チェックリストを開く</button></div>' +
        (canGrow(j) ? '<div class="oj-grow"><span>同じ取引がくり返すようになったら：</span><button type="button" class="opm-btn" data-oj="grow" title="いままでの作業と REF# は「便1」に引き継ぎ、アドレス・チャットはそのまま">🔁 レギュラーに育てる（料金固定）</button></div>' : '') + '</section>';
    }
    if (j.kind === 'regular') h += '<p class="oj-hint oj-reg-idnote">🔁 レギュラーの基幹 REF# は、上の 🚢 便の行（# の欄）に便ごとに入れます。下の欄は取引全体で使う番号があるときだけ（ふつうは空のままで大丈夫です）。</p>';
    h += idSecHtml('job', j.id);
    // 見積との紐付け
    const q = j.preset_id ? rowById(j.preset_id) : null;
    h += '<section class="oj-sec"><h3>💼 見積との紐付け</h3>';
    if (j.preset_id) {
      const sibs = splitsOf(j.preset_id);
      h += '<p class="oj-linked">💼 ' + esc(q ? caseTitle(q) : '紐づけた見積（一覧に見当たりません）') + (q && q.customer ? '　' + esc(q.customer) : '') + refBtn(refOf(q)) + '</p>';
      if (sibs.length > 1) h += '<p class="oj-hint">この見積から作った進行（分納）：</p><ul class="oj-sibs">' + sibs.map(x => { const sm = jobSummary(x);
        return '<li class="oj-sib' + (x.id === j.id ? ' is-cur' : '') + (sm.all ? ' is-all' : '') + '">' + (x.id === j.id ? '<b>' + esc(splitLbl(x)) + '（いま開いている）</b>' : '<button type="button" class="opm-link" data-oj="sib" data-jid="' + esc(x.id) + '">' + esc(splitLbl(x)) + '</button>') +
          '<span>' + esc(x.title) + '</span><small>' + (x.kind === 'regular' ? '便 ' + (sm.ships || 0) : sm.done + '/' + sm.total) + (sm.all ? ' ✅' : '') + '</small></li>'; }).join('') + '</ul>';
      h += '<div class="oj-crow-foot">' + (q ? '<button type="button" class="opm-btn" data-oj="openq">💼 見積を開く</button>' : '') +
        (q && j.kind === 'spot' ? '<button type="button" class="opm-btn" data-oj="split" title="同じ見積の貨物を何回かに分けて出すとき">＋ 同じ見積から分納を追加</button>' : '') +
        '<button type="button" class="opm-link" data-oj="unlink">紐付けを外す</button></div>';
    } else {
      h += '<p class="oj-hint">見積書が必要になったら、この進行から見積を作れます（お客様・名前・料金の控えを見積へ写し、保存すると自動で紐づきます）。すでにある見積に紐づけることもできます。</p>' +
        '<div class="oj-crow-foot"><button type="button" class="opm-btn opm-btn-pri" data-oj="mkquote">💼 この進行から見積を作る</button></div>' +
        '<details class="oj-link-pick"><summary>すでにある見積に紐づける</summary><input type="search" id="ojLinkQ" placeholder="🔍 見積もり番号・案件名・お客様で探す" aria-label="見積を探す"><ul id="ojLinkList" class="oj-link-list"></ul></details>';
    }
    h += '</section>';
    h += '<div class="opm-foot"><button type="button" class="opm-link oj-del" data-oj="delete">削除…</button>' +
      (j.status === 'done' ? '<button type="button" class="opm-btn" data-oj="status" data-v="active">↩ 進行中に戻す</button>' : '<button type="button" class="opm-btn" data-oj="status" data-v="done">✅ 完了にする</button>') +
      '<button type="button" class="opm-btn opm-btn-pri" data-oj="close">閉じる</button></div>';
    body.innerHTML = h;
    if (!j.preset_id) renderLinkList('');
    if (keep) { try { const el = body.querySelector(keep); if (el) el.focus(); } catch (e) {} }
  }
  function renderLinkList(qv) {
    const ul = $('ojLinkList'); if (!ul) return;
    const linked = new Set(JOBS.list.map(j => j.preset_id).filter(Boolean));
    const qn = norm(qv);
    const rows = rowsAll().filter(r => (!qn || norm(caseTitle(r) + ' ' + (r.customer || '')).includes(qn)))
      .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || ''))).slice(0, 8);
    ul.innerHTML = rows.length ? rows.map(r => '<li><button type="button" class="oj-link-o" data-oj="linkq" data-pid="' + esc(r.id) + '"><b>' + esc(caseTitle(r) || '（案件名なし）') + '</b><small>' + esc([r.customer, statusOf(r), linked.has(r.id) ? '進行 ' + splitsOf(r.id).length + ' 件あり（分納として追加）' : ''].filter(Boolean).join(' · ')) + '</small></button></li>').join('')
      : '<li class="oj-empty">当てはまる見積はありません。</li>';
  }
  function chargeAdd() { const j = jobById(_job); if (!j) return; const d = jobData(j); d.charges.push({ id: newId(), name: '', qty: 1, unit: '', ccy: 'JPY', price: '' }); saveJob(j.id, { data: d }).then(() => { const ins = $('ojBody') && $('ojBody').querySelectorAll('[data-k="name"][data-oj-c]'); if (ins && ins.length) ins[ins.length - 1].focus(); }); }
  function chargeDel(i) { const j = jobById(_job); if (!j) return; const d = jobData(j); d.charges.splice(i, 1); saveJob(j.id, { data: d }); }
  async function addShip(idAttr) {
    const j = jobById(decodeURIComponent(idAttr)); if (!j || j.kind !== 'regular') return;
    const d = jobData(j), t = new Date();
    // 🧬 前の便（日付がいちばん新しい便）と同じ並びで始める（2026-12・ユーザーの選択「前の便から開始」）。
    //   輸出入・輸送モードを変えてひな形が合わないときは、いつものひな形から
    const tpl = fromTemplate(jobTplData(j));
    const prev = (d.ships || []).filter(x => x && x.st && Array.isArray(x.st.s) && x.st.s.length)
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.at || '').localeCompare(String(a.at || '')))[0];
    let st = tpl;
    if (prev && String(prev.st.tpl || '') === String(tpl.tpl || '')) {
      st = inheritSt(prev.st);
      st.inh = { k: 'j:' + j.id + ':' + prev.id, t: String(prev.label || '前の便').slice(0, 80), at: t.toISOString(), by: me() };
    }
    const sh = { id: newId(), label: (t.getMonth() + 1) + '/' + t.getDate() + ' 便', date: todayStr(), billed: false, note: '', st, at: t.toISOString() };
    d.ships.push(sh);
    if (!(await saveJob(j.id, { data: d }))) return;
    if (st === tpl) { toast('🚢 「' + sh.label + '」を足しました（名前・日付は変えられます）', 'success', 3000); return; }
    inhUndoBar('🚢 「' + sh.label + '」を足しました（前の便「' + (prev.label || '') + '」と同じ並び・作業 ' + st.s.length + '）', 'いつものひな形にする', async () => {
      const j2 = jobById(j.id); if (!j2) return;
      const d2 = jobData(j2), s2 = d2.ships.find(x => x.id === sh.id); if (!s2) return;
      if ((s2.st.s || []).some(x => x.d || x.due)) { toast('ℹ️ もう記録が入っているので、⋯ の「ひな形から作り直す…」から戻してください', 'info', 5000); return; }
      const nt = fromTemplate(jobTplData(j2)); nt.inh = { no: 1 }; if (s2.st.ws) nt.ws = s2.st.ws;
      s2.st = nt;
      if (await saveJob(j2.id, { data: d2 })) {
        if (_cur && _cur.kind === 'job' && _cur.jobId === j2.id && _cur.shipId === sh.id) { _cur.st = ensureDl(JSON.parse(JSON.stringify(nt))); _cur.base = JSON.parse(JSON.stringify(nt)); render(); }
        toast('↺ 「' + sh.label + '」をいつものひな形にしました', 'success', 3000);
      }
    });
  }
  // 画面の下に出す、ボタンつきのお知らせ（8 秒で消える）
  let _inhBar = null;
  function inhUndoBar(msg, btn, fn) {
    let bar = $('opsInhBar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'opsInhBar'; bar.className = 'ops-inh-bar'; bar.setAttribute('role', 'status'); document.body.appendChild(bar); }
    bar.innerHTML = '<span></span><button type="button" class="ops-inh-bar-b"></button><button type="button" class="ops-inh-bar-x" aria-label="閉じる">✕</button>';
    bar.firstChild.textContent = msg; bar.children[1].textContent = btn; bar.hidden = false;
    if (_inhBar) clearTimeout(_inhBar);
    const hide = () => { if (_inhBar) clearTimeout(_inhBar); _inhBar = null; bar.hidden = true; };
    _inhBar = setTimeout(hide, 8000);
    bar.children[1].addEventListener('click', () => { hide(); fn(); });
    bar.children[2].addEventListener('click', hide);
  }
  async function shipDel(shipId) {
    const j = jobById(_job); if (!j) return;
    const sh = j.data.ships.find(x => x.id === shipId); if (!sh) return;
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '便を消しますか？', lines: ['「' + (sh.label || '') + '」とそのチェックリストを消します。元に戻せません。'], okLabel: '消す', danger: true }) : true;
    if (!ok) return;
    const d = jobData(j); d.ships = d.ships.filter(x => x.id !== shipId); saveJob(j.id, { data: d });
  }
  function setStatus(v) { const j = jobById(_job); if (j) saveJob(j.id, { status: v }).then(ok => { if (ok) toast(v === 'done' ? '✅ 完了にしました' : '↩ 進行中に戻しました', 'success', 2500); }); }
  async function delJob() {
    const j = jobById(_job); if (!j) return;
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '進行を削除しますか？', lines: ['「' + j.title + '」を、料金の控え・チェックリスト・便ごと削除します。元に戻せません。', j.preset_id ? '紐づけた見積は消えません。' : ''].filter(Boolean), okLabel: '削除する', danger: true }) : true;
    if (!ok) return;
    const c = client(); if (!c) return;
    const { data, error } = await c.from('ops_jobs').delete().eq('id', j.id).select('id');
    if (error || !data || !data.length) { toast('⚠️ 削除できませんでした' + (error ? '：' + error.message : ''), 'warn', 5000); return; }
    JOBS.list = JOBS.list.filter(x => x.id !== j.id);
    closeJob(); refreshAll(); toast('🗑 削除しました', 'success', 2500);
  }
  function linkQuote(pid) {
    const j = jobById(_job); if (!j || !pid) return;
    const others = splitsOf(pid).filter(x => x.id !== j.id);
    if (!others.length) { saveJob(j.id, { preset_id: pid }).then(ok => { if (ok) { toast('🔗 見積と紐づけました', 'success', 2500); moveQuoteMail(pid); } }); return; }
    if (others.some(x => x.kind === 'regular') || j.kind === 'regular') { toast('⚠️ レギュラーの進行とは、同じ見積に並べられません', 'warn', 4000); return; }
    (async () => {
      const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '分納として紐づけますか？', okLabel: '分納として紐づける', lines: ['この見積には、すでに進行が ' + others.length + ' 件あります（' + others.map(x => x.title).join('・') + '）。', 'この進行を同じ見積の「分納」として並べます。基幹 REF# は分納ごとに別の番号を入れてください。'] }) : true;
      if (!ok) return;
      let n = 0;
      for (const x of others) { n = Math.max(n, (x.data && x.data.split) || 0); }
      for (const x of others) { if (!(x.data && x.data.split)) { const dx = jobData(x); dx.split = ++n; if (!(await saveJob(x.id, { data: dx }))) return; } }
      const d = jobData(j); d.split = n + 1;
      if (await saveJob(j.id, { preset_id: pid, data: d })) { toast('🔗 分納' + d.split + ' として見積と紐づけました', 'success', 3000); moveQuoteMail(pid); }
    })();
  }
  async function unlinkQuote() {
    const j = jobById(_job); if (!j) return;
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({ title: '見積との紐付けを外しますか？', lines: ['進行と見積は、どちらも消えません。'], okLabel: '外す' }) : true;
    if (ok) saveJob(j.id, { preset_id: null });
  }
  // 進行から見積を作る：お客様・名前・料金の控えを新しい見積へ写し、保存されたら自動で紐づける
  let _pendingLink = null;   // { jobId }
  async function makeQuote(jobId) {
    const j = jobById(jobId); if (!j) return;
    const btn = document.querySelector('.cat-btn[aria-controls="tab-quote-make"]');
    if (typeof window.switchCategory === 'function') window.switchCategory('quote', btn);
    if (typeof window.cloudConfirmLeaveUnsaved === 'function' && !(await window.cloudConfirmLeaveUnsaved('新しい見積を作る'))) return;
    closeJob(); if (_cur) close();
    if (typeof window.qpNewQuote !== 'function') return;
    window.qpNewQuote();
    const setV = (id, v) => { const el = $(id); if (el && v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } };
    setV('qf-customer', j.customer); setV('qf-case-name', j.title);
    const rows = (j.data.charges || []).filter(c => c.name || c.price).map(c => {
      const cells = []; cells[4] = c.name || ''; cells[5] = c.qty === '' || c.qty === undefined ? '1' : String(c.qty); cells[6] = c.unit || '';
      cells[8] = c.ccy || 'JPY'; cells[9] = c.ccy || 'JPY'; cells[10] = c.price === '' || c.price === undefined ? '' : String(c.price); cells[13] = '0';
      return { cells };
    });
    if (rows.length && typeof window.appendQuoteRows === 'function') {
      // 新しい見積の最初の空の行は、写した行の前から消す
      const body = $('tableBody');
      if (body) [...body.querySelectorAll('tr')].forEach(tr => { if (tr.dataset.virtual) return; const nm = tr.querySelector('[data-field="nm"]'), pp = tr.querySelector('[data-field="pp"]'); if (nm && !nm.value && (!pp || !parseFloat(pp.value))) tr.remove(); });
      window.appendQuoteRows(rows);
      if (typeof window.renderSubconGroups === 'function') window.renderSubconGroups();
      if (typeof window.updateTotals === 'function') window.updateTotals();
    }
    _pendingLink = { jobId: j.id };
    toast('💼 「' + j.title + '」から見積を作りました。料金は仕入単価に入れてあります（乗せ幅 0）。保存すると、この進行と自動で紐づきます', 'success', 7000);
  }
  // 保存のあとで紐づける（新しい案件として保存されたときだけ）
  function hookSave() {
    const orig = window.cloudSaveCurrent; if (typeof orig !== 'function' || orig.__opsWrapped) return;
    const w = async function () {
      const before = typeof window.cloudLoadedId === 'function' ? window.cloudLoadedId() : null;
      const r = await orig.apply(this, arguments);
      const after = typeof window.cloudLoadedId === 'function' ? window.cloudLoadedId() : null;
      if (_pendingLink && !before && after) {
        const pl = _pendingLink; _pendingLink = null;
        if (jobById(pl.jobId) && await saveJob(pl.jobId, { preset_id: after })) { toast('🔗 見積を進行「' + (jobById(pl.jobId).title || '') + '」に紐づけました', 'success', 3500); moveQuoteMail(after); }
      }
      return r;
    };
    w.__opsWrapped = true; window.cloudSaveCurrent = w;
    const ol = window.cloudLoadPreset;   // 別の案件を開いたら、紐付けの予約は取り消す
    if (typeof ol === 'function' && !ol.__opsWrapped) { const wl = function () { _pendingLink = null; return ol.apply(this, arguments); }; wl.__opsWrapped = true; window.cloudLoadPreset = wl; }
  }

  // ---------- 🆔 基幹 ID（＝サイバーポートの取引番号）で、見積・進行・サイバーポートをつなぐ ----------
  // 基幹システムで採番した番号を、見積の案件（fields の qf-core-ref／往復の復路は qf-core-ref2）と
  // 見積なしの進行（data.coreId／coreId2）に持たせる。番号はサイバーポートの「取引番号」と同じなので、
  //  ①［🛰 サイバーポートで確認］で取引を探し、B/L・コンテナ番号を取ってきて、追いかけの名簿（cp_watch_targets・source='trade'）へ入れる
  //  ②朝夕の自動確認の結果を、取引番号で案件・進行に結び付けて、出港・入港などのチェックを自動で入れる（autoSync）
  // 番号の形（決まった書式）は ID_RE で確かめる（未設定なら空白を除いて大文字にそろえるだけ）。
  // 形：EXP（輸出）／IMP（輸入）＋年 2 桁＋月 2 桁＋連番 3 桁＋「-」＋枝番 2 桁（例 EXP2611303-00）
  let ID_RE = /^(EXP|IMP)\d{2}(0[1-9]|1[0-2])\d{3}-\d{2}$/, ID_EX = 'EXP2612345-00';
  const normId = s => String(s == null ? '' : s).normalize('NFKC').replace(/[\s\u3000]+/g, '').replace(/[\u2010-\u2015\u2212\u30fc\uff70]/g, '-').toUpperCase();
  const idDir = v => /^EXP/.test(v) ? 'export' : /^IMP/.test(v) ? 'import' : '';
  const isRound = d => d === 'export_import' || d === 'import_export';
  const legDirs = d => d === 'export_import' ? ['export', 'import'] : d === 'import_export' ? ['import', 'export'] : [d === 'export' || d === 'import' ? d : ''];
  const DIR_LBL = { export: '輸出', import: '輸入' };
  function idLegs(kind, id) {
    let dir = '', vals = ['', ''];
    if (kind === 'case') { const r = rowById(id), f = (r && r.data && r.data.fields) || {}; dir = f['cond-direction'] || ''; vals = [f['qf-core-ref'] || '', f['qf-core-ref2'] || '']; }
    else { const j = jobById(id); if (!j) return []; dir = j.data.dir || ''; vals = [j.data.coreId || '', j.data.coreId2 || '']; }
    const dirs = legDirs(dir);
    if (isRound(dir)) return [{ n: 1, label: '往路', dir: dirs[0], val: vals[0] }, { n: 2, label: '復路', dir: dirs[1], val: vals[1] }];
    return [{ n: 1, label: '', dir: dirs[0], val: vals[0] }];
  }
  // 同じ ID を使っているほかの案件・進行（見積に紐づいた進行どうしは同じ取引なので除く）
  //   kind 'ship'＝レギュラーの便（id＝進行 id・ship＝便 id）。同じ進行の取引全体の番号・見積とは重なってよい
  function idOwner(v, kind, id, n, ship) {
    if (kind === 'ship') {
      const j0 = jobById(id);
      for (const j of JOBS.list) for (const sh of (j.kind === 'regular' && j.data.ships) || []) for (const [m, x] of [[1, sh.coreId], [2, sh.coreId2]]) {
        if (normId(x) !== v || (j.id === id && sh.id === ship && m === n)) continue;
        return j.id === id ? '同じ取引の「' + (sh.label || '便') + '」' : '進行「' + (j.title || '') + '」の「' + (sh.label || '便') + '」';
      }
      for (const r of rowsAll()) { const f = (r.data && r.data.fields) || {}; if (j0 && j0.preset_id === r.id) continue; if ([f['qf-core-ref'], f['qf-core-ref2']].some(x => normId(x) === v)) return '見積「' + (caseTitle(r) || r.id) + '」'; }
      for (const j of JOBS.list) { if (j.id === id) continue; if ([j.data.coreId, j.data.coreId2].some(x => normId(x) === v)) return '進行「' + (j.title || '') + '」'; }
      return '';
    }
    const self = kind === 'job' ? jobById(id) : null;
    for (const j of JOBS.list) for (const sh of (j.kind === 'regular' && j.data.ships) || []) {   // 🔁 レギュラーの便の番号
      if (![sh.coreId, sh.coreId2].some(x => normId(x) === v)) continue;
      if ((kind === 'job' && j.id === id) || (kind === 'case' && j.preset_id === id)) continue;
      return '進行「' + (j.title || '') + '」の「' + (sh.label || '便') + '」';
    }
    for (const r of rowsAll()) {
      const f = (r.data && r.data.fields) || {};
      for (const [m, x] of [[1, f['qf-core-ref']], [2, f['qf-core-ref2']]]) {
        if (normId(x) !== v) continue;
        if (kind === 'case' && r.id === id && m === n) continue;
        if (self && self.preset_id === r.id) continue;
        return '見積「' + (caseTitle(r) || r.id) + '」';
      }
    }
    for (const j of JOBS.list) {
      for (const [m, x] of [[1, j.data.coreId], [2, j.data.coreId2]]) {
        if (normId(x) !== v) continue;
        if (kind === 'job' && j.id === id && m === n) continue;
        if (kind === 'case' && j.preset_id === id) continue;
        return '進行「' + (j.title || '') + '」';
      }
    }
    return '';
  }
  function idReadOnly(kind, id) {
    if (!(typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn())) return true;
    return kind === 'case' && !!(typeof window.cloudIsLockedByOther === 'function' && window.cloudIsLockedByOther(id));
  }
  // ---- 入力の型（EXP／IMP＋年2桁＋月2桁＋連番3桁－枝番2桁）----
  // 打った文字を型に合わせる：英字は先頭 3 文字まで・数字は 9 桁まで・7 桁目のあとに「-」を自動で入れる
  const ID_DEF_RE = ID_RE; let ID_MASK = true;
  const idExFor = dir => dir === 'import' ? 'IMP2612345-00' : 'EXP2612345-00';
  function idMask(raw, noTrail) {
    if (!ID_MASK) return normId(raw);
    // ラベルや日付ごと貼ったとき（「REF# EXP2611303-00」「2026/11/30 EXP…」）は、EXP／IMP＋数字の所から読む（意地悪テスト 2026-12-22）
    //   EXP／IMP が 2 か所あるとき（先に入っていた EXP の後ろに貼った など）は、型にぴったり合う所を先に使う
    let v = normId(raw); const ks = [...v.matchAll(/(EXP|IMP)(?=\d)/g)].map(x => x.index);
    if (ks.length && (ks[0] > 0 || ks.length > 1)) {
      const fit = ks.find(k => ID_RE && ID_RE.test(idMaskCore(v.slice(k))));
      v = v.slice(fit != null ? fit : ks[0]);
    }
    return idMaskCore(v, noTrail);
  }
  function idMaskCore(v, noTrail) {
    const m = v.match(/^[A-Z]{0,3}/)[0], d = v.slice(m.length).replace(/\D/g, '').slice(0, 9);
    if (!d) return m;
    return m + d.slice(0, 7) + (d.length > 7 || (d.length === 7 && !noTrail) ? '-' + d.slice(7) : '');
  }
  const idBlank = v => ID_MASK && /^(EXP|IMP)?$/.test(v);   // 先頭の EXP／IMP だけ＝まだ入れていない
  // 入力中の案内（形が合っているか・あと何桁か）
  function idFmtHint(raw) {
    const v = idMask(raw, true);
    if (!ID_MASK || !ID_RE) return ['', ''];
    if (idBlank(v)) return ['形：EXP（輸出）／IMP（輸入）＋年2桁＋月2桁＋連番3桁－枝番2桁', ''];
    if (ID_RE.test(v)) return ['✓ 形は合っています（' + v + '）', 'is-ok'];
    if (!/^(EXP|IMP)/.test(v) && v.length >= 3) return ['先頭は EXP（輸出）か IMP（輸入）です', 'is-ng'];
    const d = v.replace(/^[A-Z]*/, '').replace(/\D/g, '');
    if (d.length >= 4 && !/^(0[1-9]|1[0-2])$/.test(d.slice(2, 4))) return ['5〜6 桁目は月（01〜12）です', 'is-ng'];
    return ['あと ' + Math.max(0, 9 - d.length) + ' 桁（枝番 2 桁まで入れてください）', 'is-wip'];
  }
  // 入力欄に型を当てる（input のたび）。消している最中は末尾の「-」を足さない
  function idMaskInput(t, e) {
    if (!ID_MASK || (e && e.isComposing)) return;
    const del = e && /^delete/.test(e.inputType || ''), nv = idMask(t.value, del);
    if (nv !== t.value) { t.value = nv; try { t.setSelectionRange(nv.length, nv.length); } catch (x) {} }
    const h = t.parentElement && t.parentElement.querySelector('.oid-fmt');
    if (h) { const r = idFmtHint(nv); h.textContent = r[0]; h.className = 'oid-fmt ' + r[1]; }
  }
  // 空の欄に入ったら、向きの先頭（EXP／IMP）を入れておく
  function idPrefill(t, dir) {
    if (!ID_MASK || t.value || !dir) return;
    t.value = dir === 'import' ? 'IMP' : 'EXP';
    try { t.setSelectionRange(3, 3); } catch (x) {}
    idMaskInput(t);
  }

  // ---- サイバーポートで取引があるかを自動で照合（入れた直後）----
  // 結果は番号ごとに覚える（ページを開いている間）：loading／found／none／err
  const CPL = new Map();
  async function cpFind(v) {
    const r = await window.CyberPort.tradesSearch({ keyword: v });
    const list = Array.isArray(r.data) ? r.data : (r.data && Array.isArray(r.data.items) ? r.data.items : []);
    // 基幹の番号は、サイバーポートでは「取引名」に入る（取引番号はサイバーポートが振る EXP_2026… の番号）。両方で照合する
    return list.find(x => normId(gv(x, 'tradeNo')) === v) || list.find(x => normId(gv(x, 'tradeName')) === v) || null;
  }
  const cpErrText = e => e && e.code === 'login' ? 'ログインが必要です' : e && e.code === 'nofunction' ? 'サイバーポートとの接続（サーバー側）がまだ準備されていません' : 'サイバーポートに問い合わせできませんでした';
  function cpSet(v, o) { CPL.set(v, o); renderTab(); if ($('ojModal') && !$('ojModal').hidden) renderJob(); }
  async function cpLookup(v) {
    v = normId(v); if (!v || !window.CyberPort) return;
    const c = CPL.get(v); if (c && c.st !== 'err') return;
    cpSet(v, { st: 'loading' });
    try { const tr = await cpFind(v); cpSet(v, tr ? { st: 'found', no: String(gv(tr, 'tradeNo') || v), name: String(gv(tr, 'tradeName') || '') } : { st: 'none' }); }
    catch (e) { cpSet(v, { st: 'err', why: cpErrText(e) }); }
  }
  // 一覧の REF# の札の横に出す照合の結果
  function cpMarkHtml(v) {
    v = normId(v); const c = CPL.get(v), t = AUTO.trades ? AUTO.trades.get(v) : null;
    if (c && c.st === 'loading') return '<span class="opt-cpm is-wip">🛰 照合中…</span>';
    if ((c && c.st === 'found') || t) return '<span class="opt-cpm is-ok" title="サイバーポートに取引があります' + (c && c.no ? '（取引番号 ' + esc(c.no) + '）' : '') + '">🛰 取引あり</span>';
    if (c && c.st === 'none') return '<span class="opt-cpm is-none" title="サイバーポートに、この番号の取引（取引名・取引番号）が見つかりませんでした">サイバーポートに取引なし</span>';
    if (c && c.st === 'err') return '<span class="opt-cpm is-err" title="' + esc(c.why) + '">照合できません</span>';
    return '';
  }
  const WST = t => !t ? null : t.state === 'done' ? ['追跡完了', 'is-done'] : t.state === 'ask' ? ['確認待ち', 'is-ask'] : t.trace === false ? ['一時停止', 'is-off'] : ['🛰 追跡中', 'is-on'];
  let _idp = null;   // 開いている確認の欄 { kind, id, n, loading, err, trade, dir, bl, bk, ctn, title }
  // 手がかり（B/L・ブッキング・コンテナ番号）はアプリ側でも持つ（案件＝fields の qf-cp-keys／進行＝data.cpKeys・往路 1／復路 2）
  function idKeysAll(kind, id) {
    try {
      if (kind === 'case') { const r = rowById(id), raw = r && r.data && r.data.fields && r.data.fields['qf-cp-keys']; return raw ? JSON.parse(raw) || {} : {}; }
      const j = jobById(id); return (j && j.data.cpKeys) ? JSON.parse(JSON.stringify(j.data.cpKeys)) : {};
    } catch (e) { return {}; }
  }
  function idKeys(kind, id, n) { const a = idKeysAll(kind, id)[n] || {}; return { bl: a.bl || '', bk: a.bk || '', ctn: a.ctn || '', vs: a.vs || '', cr: a.cr || '' }; }
  // 🚢 AI で読んだ SI の内容（案件＝fields の qf-ship-docs／進行＝data.shipDocs・往路 1／復路 2 ごとに {si, at, by}）。js/ship-doc-ai.js が読む・直す
  // SI の荷送人・荷受人・通知先の名前（往路・復路のどちらか。お客様の立場の目安に使う）
  function shipNames(kind, id) {
    const all = shipDocsAll(kind, id), o = { shipper: [], consignee: [], notify: [] };
    Object.keys(all || {}).forEach(n => { const si = all[n] && all[n].si; if (si) ['shipper', 'consignee', 'notify'].forEach(k => { const v = si[k] && String(si[k].name || '').trim(); if (v) o[k].push(v); }); });
    return o.shipper.length || o.consignee.length || o.notify.length ? o : null;
  }
  function shipDocsAll(kind, id) {
    try {
      if (kind === 'case') { const r = rowById(id), raw = r && r.data && r.data.fields && r.data.fields['qf-ship-docs']; return raw ? JSON.parse(raw) || {} : {}; }
      const j = jobById(id); return (j && j.data.shipDocs) ? JSON.parse(JSON.stringify(j.data.shipDocs)) : {};
    } catch (e) { return {}; }
  }
  // type：'si'＝船積依頼書（{si, at, by}）／'ii'＝輸入指図書 UL270（{ii, iiAt, iiBy}・手で入れる）。同じ番号の行にもう片方があれば残す
  async function shipDocSave(kind, id, n, doc, type) {
    const all = shipDocsAll(kind, id), now = new Date().toISOString(), ii = type === 'ii';
    const x = Object.assign({}, all[n] || {});
    if (ii) Object.assign(x, { ii: doc, iiAt: now, iiBy: me() || '' }); else Object.assign(x, { si: doc, at: now, by: me() || '' });
    all[n] = x;
    let ok;
    if (kind === 'case') ok = await saveFields(id, { 'qf-ship-docs': JSON.stringify(all) }, ii ? '📄 輸入指図書の内容を保存しました' : '📄 SI の内容を保存しました' + (doc.bookingNo ? '（ブッキング ' + doc.bookingNo + '）' : ''));
    else { const j = jobById(id), d = jobData(j); d.shipDocs = all; ok = await saveJob(id, { data: d }); }
    if (!ok) return false;
    // 空いている手がかりに、SI（輸入指図書）の番号を入れる（入っている値は変えない）
    const k = idKeys(kind, id, n), add = {}, cp = (doc && doc.cp) || {};
    const iiCtn = Object.keys(cp).filter(q => /^containerWithAllDetailsAll\.containerWithAllDetails\[\d+\]\.container\.containerNo$/.test(q)).map(q => ({ no: cp[q] }));
    const src = ii ? { bookingNo: cp['vessel.bookingNo'] || '', blNo: cp['billOfLadingDetail.blNo'] || '', vessel: cp['vessel.vesselName'] || '', voyage: cp['vessel.voyageNo'] || '', containers: iiCtn } : doc;
    if (!k.bk && src.bookingNo) add.bk = src.bookingNo;
    if (!k.bl && src.blNo) add.bl = src.blNo;
    const vs = [src.vessel, src.voyage].filter(Boolean).join(' ');
    if (!k.vs && vs) add.vs = vs;
    const ctns = (src.containers || []).map(c => normId(c.no)).filter(c => /^[A-Z]{4}\d{7}$/.test(c)).slice(0, 10);
    if (!k.ctn && ctns.length) add.ctn = ctns.join(' ');
    if (Object.keys(add).length) await idKeysSave(kind, id, n, Object.assign({}, k, add), true);
    idRerender();
    return true;
  }
  // 📋 ブッキング確認書の日付 → この案件（進行）のチェックリストの締め切り。チェックリストを開いているときだけ（js/ship-doc-ai.js から）
  const bcDlOpen = (kind, id) => !!(_cur && $('opmModal') && !$('opmModal').hidden && (kind === 'case' ? (!_cur.kind && _cur.id === id) : (_cur.kind === 'job' && _cur.jobId === id)));
  function bcDlReason(kind, id) {
    if (!bcDlOpen(kind, id)) return 'この案件のチェックリストを開いているときに入れられます';
    if (readOnly()) return '見るだけのため入れられません';
    return '';
  }
  function bcDlApply(kind, id, n, items) {
    if (bcDlReason(kind, id) || typeof window.opsApplyDeadlines !== 'function') return 0;
    const two = String(_cur.st.tpl || '').split('+').length > 1, g = two && n === 2 ? 1 : 0;
    return window.opsApplyDeadlines((items || []).map(it => Object.assign({}, it, { g })));
  }
  function shipDocRowHtml(kind, id, L, ro) {
    const x = shipDocsAll(kind, id)[L.n], d = x && x.si;
    if (!d && ro) return iiRowHtml(x, L, ro);
    const sum = d ? [d.shipper && d.shipper.name, [d.vessel, d.voyage].filter(Boolean).join(' '), d.bookingNo && 'BKG ' + d.bookingNo, (d.containers || []).length ? 'コンテナ ' + d.containers.length + ' 本' : ''].filter(Boolean).join(' ・ ') : '';
    return '<div class="oid-sd" data-oid-n="' + L.n + '"><span class="oid-keys-l">SI<small>AI で読む</small></span>' +
      (d ? '<span class="oid-sd-sum">📄 ' + esc(sum || '読み取り済み') + ' <small>（' + esc(String(x.at || '').slice(0, 16).replace('T', ' ')) + '）</small></span>' : '<span class="oid-sd-sum is-empty">SI の PDF・写真から、荷主・本船・貨物・コンテナを読み取ります</span>') +
      (ro ? '' : '<button type="button" class="opm-btn" data-oid="sdread" data-n="' + L.n + '">' + (d ? '📄 開く・直す' : '📄 SI を AI で読む') + '</button>' +
        (L.dir !== 'import' ? '<button type="button" class="opm-btn" data-oid="bcread" data-n="' + L.n + '" title="船会社のブッキング確認書から、ブッキング番号・本船・港・チェックポイントを読んで SI の空いている欄に入れます">📋 ブッキング確認書から</button>' : '')) + '</div>' + iiRowHtml(x, L, ro);
  }
  // 📥 輸入指図書（UL270）：輸入の番号の行だけ（向きが決まっていない行にも出す）。AI では読まず、手で入れる
  function iiRowHtml(x, L, ro) {
    if (L.dir === 'export') return '';
    const d = x && x.ii, cp = (d && d.cp) || {}, nf = Object.keys(cp).filter(k => String(cp[k] || '').trim()).length;
    if (!d && ro) return '';
    const sum = d ? [cp['billOfLadingDetail.blNo'] && 'B/L ' + cp['billOfLadingDetail.blNo'], [cp['vessel.vesselName'], cp['vessel.voyageNo']].filter(Boolean).join(' '), nf + ' 欄を入力'].filter(Boolean).join(' ・ ') : '';
    return '<div class="oid-sd oid-ii" data-oid-n="' + L.n + '"><span class="oid-keys-l">輸入指図書<small>UL270</small></span>' +
      (d ? '<span class="oid-sd-sum">📥 ' + esc(sum) + ' <small>（' + esc(String(x.iiAt || '').slice(0, 16).replace('T', ' ')) + '）</small></span>' : '<span class="oid-sd-sum is-empty">搬出期限・フリータイム・D/O・通関など、サイバーポートの輸入指図書の欄を入れます</span>') +
      (ro ? '' : '<button type="button" class="opm-btn" data-oid="iiread" data-n="' + L.n + '">' + (d ? '📥 開く・直す' : '📥 輸入指図書を入れる') + '</button>') + '</div>';
  }
  // 欄ごとに「チームで値を入れた件数」（すべての案件・進行に保存した帳票から数える。js/cp-all-fields.js が「よく使う」に使う）
  function shipDocUsage(type) {
    if (!window.CpAll) return {};
    const docs = [], take = all => { Object.keys(all || {}).forEach(n => { const x = all[n] && all[n][type]; if (x && x.cp) docs.push(x); }); };
    try {
      rowsAll().forEach(r => { const raw = r && r.data && r.data.fields && r.data.fields['qf-ship-docs']; if (raw) { try { take(JSON.parse(raw)); } catch (e) { /* 壊れた値は数えない */ } } });
      (JOBS.list || []).forEach(j => take(j && j.data && j.data.shipDocs));
    } catch (e) { /* 数えられなくても開ける */ }
    return window.CpAll.countUsage(docs);
  }
  const vsNorm = s => String(s || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 60);
  const ctnList = s => String(s || '').split(/[\s,、;]+/).map(normId).filter(Boolean);
  function keysError(k) {
    const ctns = ctnList(k.ctn), bad = ctns.filter(c => !/^[A-Z]{4}\d{7}$/.test(c));
    return bad.length ? 'コンテナ番号の形が違います（英字4文字＋数字7桁）：' + bad.join('、') : ctns.length > 10 ? 'コンテナ番号は10本までです。' : '';
  }
  async function idKeysSave(kind, id, n, k, quiet, opt) {
    const all = idKeysAll(kind, id), old = all[n] || {}, before = JSON.stringify(old);
    const clean = { bl: normId(k.bl), bk: normId(k.bk), ctn: ctnList(k.ctn).join(' ') };
    // 本船名・船会社は、渡されたときだけ書き換える（追いかけ登録など、3 つの番号だけ渡す呼び出しで消さない）
    const vs = 'vs' in k ? vsNorm(k.vs) : (old.vs || ''), cr = 'cr' in k ? String(k.cr || '').normalize('NFKC').trim().replace(/\s+/g, ' ').slice(0, 60) : (old.cr || '');
    if (vs) clean.vs = vs; if (cr) clean.cr = cr;
    if (clean.bl || clean.bk || clean.ctn || clean.vs || clean.cr) all[n] = clean; else delete all[n];
    // 🤖 メールから入れた手がかりの印：値が変わった欄は印を外す（人が消した値は、もう自動で入れない）。opt.marks＝新しく付ける印
    const kai = keysAiOf(kind, id), kaiBefore = JSON.stringify(kai), mk = kai[n] || {};
    KEY_FIELDS.forEach(f => {
      const m = mk[f]; if (!m) return;
      const now = (all[n] || {})[f] || '';
      if (now === m.v) return;
      delete mk[f];
      if (!now) keysRejAdd(kai, f, f === 'ctn' ? ctnList(m.v) : [m.v]);
    });
    if (opt && opt.marks) Object.assign(mk, opt.marks);
    if (opt && opt.rej) Object.keys(opt.rej).forEach(f => keysRejAdd(kai, f, opt.rej[f]));
    if (Object.keys(mk).length) kai[n] = mk; else delete kai[n];
    const kaiCh = JSON.stringify(kai) !== kaiBefore;
    if (JSON.stringify(all[n] || {}) === before && !kaiCh) return true;
    let ok;
    if (kind === 'case') ok = await saveFields(id, Object.assign({ 'qf-cp-keys': JSON.stringify(all) }, kaiCh ? { 'qf-cp-keys-ai': JSON.stringify(kai) } : {}), (opt && opt.comment) || '');
    else { const j = jobById(id), d = jobData(j); d.cpKeys = all; if (kaiCh) d.cpKeysAi = kai; ok = await saveJob(id, { data: d }); }
    // すでに追いかけている取引なら、名簿の手がかりもアプリの値にそろえる
    const L = idLegs(kind, id).find(x => x.n === n), t = L && L.val && AUTO.trades ? AUTO.trades.get(normId(L.val)) : null, c = client();
    if (ok && t && c) {
      const upd = { bl_no: clean.bl || null, booking_no: clean.bk || null, container_nos: ctnList(clean.ctn), updated_by: me(), updated_at: new Date().toISOString() };
      const { error } = await c.from('cp_watch_targets').update(upd).eq('preset_id', t.preset_id);
      if (!error) Object.assign(t, upd);
      else if (!quiet) toast('⚠️ 追いかけの名簿の手がかりは更新できませんでした：' + (error.message || error.code), 'warn', 5000);
    }
    if (ok && !quiet) toast('手がかりを保存しました', 'success', 2000);
    return ok;
  }
  // ---------- 🔎 船会社のトラッキング・本船の動静への近道（COLINS が不安定なときの手動確認を楽にする） ----------
  // 船会社＝手がかりで選んだもの → 番号の頭 4 文字からの推測（CpCarrierGuide）→ 見積の幹線輸送のキャリア の順。
  // 外部のページを新しいタブで開くだけ（アプリからは何も送らない）。番号を URL で受けない船会社は、開くときに番号をコピーする。
  const CR = () => (typeof CARRIERS !== 'undefined' && CARRIERS) ? CARRIERS : {};
  const crNorm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9ぁ-んァ-ヶ一-龠]/g, '');
  // 船会社の欄の候補：マスター管理のサブコンのうち、種別がキャリア系（FCL／LCL／AIR／RORO／在来船 CARRIER）のもの（alias-rules.js mdCarrierNames）。
  // マスターに無い名前も自由に入力できる（その場合は「マスターに登録／申請」を出す）
  function crListSync() {
    let dl = $('oidCrList');
    if (!dl) { dl = document.createElement('datalist'); dl.id = 'oidCrList'; document.body.appendChild(dl); }
    const names = typeof window.mdCarrierNames === 'function' ? window.mdCarrierNames() : [];
    const key = names.join('\n'); if (dl.dataset.key === key) return;
    dl.dataset.key = key; dl.innerHTML = names.map(n => '<option value="' + esc(n) + '"></option>').join('');
  }
  // 正式名でよく使う名前 → data/carriers.js の名前（トラッキングの URL を持つ表）
  const CR_ALIAS = { mediterraneanshipping: 'MSC', oceannetworkexpress: 'ONE', オーシャンネットワークエクスプレス: 'ONE', hyundaimerchantmarine: 'HMM', orientoverseas: 'OOCL',
    pacificinternationallines: 'PIL', koreamarinetransport: 'KMTC', マースク: 'Maersk', エバーグリーン: 'Evergreen', ハパックロイド: 'Hapag-Lloyd', ヤンミン: 'Yang Ming' };
  function crKeyOf(name) {
    const n = crNorm(name); if (!n) return '';
    const ks = Object.keys(CR());
    const hit = ks.find(k => crNorm(k) === n) || ks.find(k => crNorm(k).length >= 3 && n.indexOf(crNorm(k)) === 0);
    if (hit) return hit;
    const a = Object.keys(CR_ALIAS).find(x => n.indexOf(crNorm(x)) === 0);
    return a && CR()[CR_ALIAS[a]] ? CR_ALIAS[a] : '';
  }
  // マスターの別名・代表名も順に試す（例：マスター名「OCEAN NETWORK EXPRESS」・別名「ONE」）
  function crFromName(name) {
    const vs = typeof window.nameVariants === 'function' ? window.nameVariants('sv', name) : [name];
    for (const v of [name].concat(vs)) { const k = crKeyOf(v); if (k) return k; }
    return '';
  }
  const crCanon = v => (typeof window.nameCanon === 'function' ? window.nameCanon('sv', v) : v) || v;
  // マスターの状態：'master'／'pending'（申請中）／'none'（未登録）／'unknown'（判定しない）
  const crState = v => !v ? 'unknown' : typeof window.statsMasterState === 'function' ? window.statsMasterState('sv', crCanon(v)) : 'unknown';
  function crMarkHtml(n, v, ro) {
    const st = crState(v);
    if (st === 'pending') return '<span class="oid-cr-mark is-pending">📨 マスター申請中（管理者の承認待ち）</span>';
    if (st !== 'none') return '';
    const req = typeof window.statsIsApprovalOn === 'function' && window.statsIsApprovalOn();
    return '<span class="oid-cr-mark is-none">⚠ マスターに未登録' + (ro ? '' : '<button type="button" class="opm-link" data-oid="crreg" data-n="' + n + '">' + (req ? '📨 マスター登録を申請' : '☆ マスターに登録') + '</button>') + '</span>';
  }
  // マスターに登録（管理者・承認制でないとき）／申請（承認制のメンバー）。種別は輸送モードからキャリアの種別を付ける
  async function crRegister(kind, id, n) {
    const k = idKeys(kind, id, n), v = String(k.cr || '').trim(); if (!v) return;
    let mode = '';
    if (kind === 'case') { const r = rowById(id); mode = (r && r.data && r.data.fields && r.data.fields['cond-mode']) || ''; } else { const j = jobById(id); mode = (j && j.data.mode) || ''; }
    const type = /航空|AIR/i.test(mode) ? 'AIR CARRIER' : /LCL/i.test(mode) ? 'LCL CARRIER' : /RO\/?RO/i.test(mode) ? 'RORO CARRIER' : /在来/.test(mode) ? '在来船 CARRIER' : 'FCL CARRIER';
    if (typeof window.cloudIsLoggedIn === 'function' && !window.cloudIsLoggedIn()) { toast('ログインすると登録できます', 'info'); return; }
    if (typeof window.statsIsApprovalOn === 'function' && window.statsIsApprovalOn()) {
      if (typeof window.statsMasterRequest !== 'function') return;
      await window.statsMasterRequest('sv', v, '', { details: { svTypes: [type] }, note: '進行管理の「船会社」の欄から（' + type + '）' });
    } else {
      if (typeof window.statsEnsureMaster !== 'function') return;
      await window.statsEnsureMaster('sv', v);
      if (typeof window.mdGet === 'function' && typeof window.mdSave === 'function') {
        const prev = (window.mdGet('sv', v) || {}).details || {};
        const types = Array.isArray(prev.svTypes) ? prev.svTypes.slice() : [];
        if (!types.some(t => typeof window.mdIsCarrierType === 'function' && window.mdIsCarrierType(t))) { types.push(type); await window.mdSave('sv', v, Object.assign({}, prev, { svTypes: types })); }
      }
      if (typeof window.arRefreshDatalist === 'function') window.arRefreshDatalist();
      toast('☆ 「' + v + '」をサブコン（' + type + '）としてマスターに登録しました', 'success', 3500);
    }
    idRerender();
  }
  function quoteCarrier(kind, id) {
    if (kind !== 'case') return '';
    const r = rowById(id), f = (r && r.data && r.data.fields) || {};
    let names = [];
    try { (JSON.parse(f['z2-routes-data'] || '[]') || []).forEach(x => { if (x && x.enabled !== false && !x.ng && x.carrier) names.push(x.carrier); }); } catch (e) { /* 何もしない */ }
    if (f.z2Carrier) names.push(f.z2Carrier);
    for (const nm of names) { const c = crFromName(nm); if (c) return c; }
    return '';
  }
  // 戻り値：{ name（表示する名前）, key（data/carriers.js の名前・トラッキングの URL が無い会社は ''）, why }
  function trkCarrier(kind, id, k) {
    if (k.cr) { const key = CR()[k.cr] ? k.cr : crFromName(k.cr); return { name: k.cr, key, why: '入力した船会社' }; }
    const G = window.CpCarrierGuide;
    if (G) for (const no of [k.bl].concat(ctnList(k.ctn), [k.bk])) { const g = no && G.guess(no); if (g) return { name: g, key: g, why: '番号「' + no + '」の頭文字から推測' }; }
    const q = quoteCarrier(kind, id); if (q) return { name: q, key: q, why: '見積の幹線輸送のキャリアから' };
    return null;
  }
  function trkLink(url, label, copy, pri) {
    if (!url) return '';
    return '<a class="oid-trk-a' + (pri ? ' is-pri' : '') + '" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer"' + (copy ? ' data-cg-copy="' + esc(copy) + '" title="開くときに「' + esc(copy) + '」をコピーします。ページの入力欄に貼り付けてください"' : '') + '>' + label + (copy ? ' 📋' : '') + ' ↗</a>';
  }
  function trkHtml(kind, id, n, k) {
    const ctns = ctnList(k.ctn), cr = trkCarrier(kind, id, k), c = cr && cr.key ? CR()[cr.key] : null;
    let track = '', vessel = '';
    if (c) {
      const tr = no => { if (typeof c.tracking !== 'function') return ''; try { return String(c.tracking(encodeURIComponent(no))); } catch (e) { return ''; } };
      const cp = no => c.trackingClipboard ? no : '';
      if (k.bl) track += trkLink(tr(k.bl), '📄 B/L ' + esc(k.bl), cp(k.bl), true);
      if (k.bk) track += trkLink(tr(k.bk), '📑 ブッキング ' + esc(k.bk), cp(k.bk), !k.bl);
      ctns.forEach(no => { track += trkLink(tr(no), '📦 ' + esc(no), cp(no), false); });
      if (!track && typeof c.tracking === 'function') track = trkLink(tr(''), '🔎 ' + esc(cr.name) + ' のトラッキング', '', true);
      let vu = ''; if (typeof c.vessel === 'function') { try { vu = String(c.vessel(encodeURIComponent(k.vs || ''))); } catch (e) { vu = ''; } }
      vessel += trkLink(vu, '🚢 ' + esc(cr.name) + ' の本船スケジュール', k.vs, true);
      const vss = (typeof VSS_CARRIERS !== 'undefined' ? VSS_CARRIERS : []).find(x => x.name === cr.key);
      if (vss) vessel += trkLink(vss.url, '🗓 VSS（' + esc(cr.name) + '）', k.vs, false);
    }
    (typeof VESSEL_PORTALS !== 'undefined' ? VESSEL_PORTALS : []).forEach(p => { if (p.url && !(c && /VSS/.test(p.name) && vessel.indexOf('VSS') >= 0)) vessel += trkLink(p.url, '🌐 ' + esc(p.name.replace(/\s*\(.*\)$/, '')), k.vs, false); });
    if (!c && !cr && !k.bl && !k.bk && !ctns.length && !k.vs) return '';
    const noUrl = cr && !(c && typeof c.tracking === 'function');   // 入力した船会社のトラッキングページが data/carriers.js に無い
    if (noUrl && typeof window.bmShowForCarrier === 'function') track += '<button type="button" class="oid-trk-a" data-oid="crbm" data-name="' + esc(crCanon(cr.name)) + '">🔖 ' + esc(cr.name) + ' のリンク集を見る</button>';
    return '<div class="oid-trk" data-oid-n="' + n + '"><div class="oid-trk-h">🔎 船会社のページで確認する' +
      (cr ? '<small>船会社：<b>' + esc(cr.name) + '</b>（' + esc(cr.why) + '）</small>' : '<small>船会社が分からないため、上の「船会社」に入力してください</small>') + '</div>' +
      (noUrl ? '<p class="oid-trk-n">この船会社のトラッキングページは、アプリにまだ登録がありません。リンク集（🔖）に登録したページを開くか、下の本船スケジュールのサイトで確認してください。</p>' : '') +
      (track ? '<div class="oid-trk-r"><span>貨物の追跡</span><div>' + track + '</div></div>' : '') +
      (vessel ? '<div class="oid-trk-r"><span>本船の動静</span><div>' + vessel + '</div></div>' : '') +
      '<p class="oid-trk-n">新しいタブで開くだけで、アプリからは何も送りません。「📋」のリンクは、開くときに番号や本船名をコピーします（ページの入力欄に貼り付けてください）。</p></div>';
  }
  document.addEventListener('click', e => {
    if (e.target.closest && e.target.closest('.oid-trk a[data-cg-copy]') && window.CpCarrierGuide) window.CpCarrierGuide.onClick(e);
  });

  function idSecHtml(kind, id) {
    // ルートの会社（サブコン・キャリア）のブックマークも、この欄の最後にまとめる
    const bmPid = kind === 'case' ? id : (jobById(id) || {}).preset_id;
    const bm = bmSecHtml(bmPid);
    const legs = idLegs(kind, id); if (!legs.length) return bm ? '<section class="oj-sec oid-sec">' + bm + '</section>' : '';
    crListSync();
    const ro = idReadOnly(kind, id);
    if (!AUTO.loaded && !AUTO.busy && !AUTO.missing) autoRefreshTargets();
    let h = '<section class="oj-sec oid-sec" data-oid-kind="' + kind + '" data-oid-id="' + esc(id) + '"><h3>🆔 基幹 ID・サイバーポート</h3>' +
      '<p class="oj-hint">基幹システムで採番した番号（サイバーポートの取引番号と同じ）を入れると、サイバーポートの取引とつながり、出港・入港などが自動でチェックされます。' + (legs.length > 1 ? '往路と復路は別の番号です。' : '') + '</p>';
    legs.forEach(L => {
      const t = L.val && AUTO.trades ? AUTO.trades.get(normId(L.val)) : null, ws = WST(t);
      h += '<div class="oid-row">' + (L.label ? '<span class="oid-l">' + L.label + (L.dir ? '<small>' + DIR_LBL[L.dir] + '</small>' : '') + '</span>' : '') +
        '<input type="text" class="oid-in" data-oid-n="' + L.n + '" maxlength="40" autocomplete="off" spellcheck="false" inputmode="latin" value="' + esc(L.val) + '" data-dir="' + (L.dir || '') + '" placeholder="' + esc(ID_EX ? '例）' + (ID_MASK ? idExFor(L.dir) : ID_EX) : '基幹システムの番号') + '" aria-label="基幹 ID' + (L.label ? '（' + L.label + '）' : '') + '"' + (ro ? ' disabled' : '') + '>' +
        (ws ? '<span class="oid-st ' + ws[1] + '">' + ws[0] + '</span>' : L.val ? '<span class="oid-st is-none">サイバーポート未登録</span>' : '') +
        (mk => mk ? '<span class="oid-ai" title="' + esc('メール：' + (mk.subj || '（件名なし）') + (mk.at ? '　' + String(mk.at).slice(0, 16).replace('T', ' ') : '')) + '">🤖 ' + (mk.how === 'sent' ? 'チャットから送ったメール' : 'メール') + (mk.from ? '（' + esc(mk.from) + '）' : '') + 'から読みました' +
          (ro ? '' : '<button type="button" class="opm-link" data-oid="aiok" data-n="' + L.n + '">✓ 確かめた</button><button type="button" class="opm-link" data-oid="aiundo" data-n="' + L.n + '">元に戻す</button>') + '</span>' : '')(refMarkOf(kind, id, L.n, L.val)) +
        (L.val && !ro ? '<button type="button" class="opm-btn" data-oid="check" data-n="' + L.n + '">🛰 サイバーポートで確認</button>' : '') +
        (!ro && ID_MASK && ID_RE ? (r => '<span class="oid-fmt ' + r[1] + '">' + r[0] + '</span>')(idFmtHint(L.val)) : '') + '</div>';
      // 手がかり・SI は REF# がまだ決まっていなくても入れられる（2026-12 ユーザー依頼）。見るだけのときは入っている分だけ
      const k = idKeys(kind, id, L.n), hasK = !!(k.bl || k.bk || k.ctn || k.vs || k.cr), hasSd = !!shipDocsAll(kind, id)[L.n];
      if (L.val || !ro || hasK || hasSd) {
        const dis = ro ? ' disabled' : '', km = keysMarksOf(kind, id, L.n);
        const kb = f => km[f] ? '<b class="oid-kai" title="' + esc(keysMarkTitle(km[f])) + '">🤖</b>' : '';
        h += '<div class="oid-keys' + (L.val ? '' : ' is-noref') + '" data-oid-n="' + L.n + '"><span class="oid-keys-l">手がかり<small>' + (L.val ? 'アプリに保存' : 'REF# が未定でも入れられます') + '</small></span>' +
          '<label><span>B/L 番号' + kb('bl') + '</span><input type="text" class="oid-k" data-oid-n="' + L.n + '" data-k="bl" maxlength="40" value="' + esc(k.bl) + '"' + dis + '></label>' +
          '<label><span>ブッキング番号' + kb('bk') + '</span><input type="text" class="oid-k" data-oid-n="' + L.n + '" data-k="bk" maxlength="40" value="' + esc(k.bk) + '"' + dis + '></label>' +
          '<label class="oid-k-wide"><span>コンテナ番号（空白区切り・10 本まで）' + kb('ctn') + '</span><input type="text" class="oid-k" data-oid-n="' + L.n + '" data-k="ctn" maxlength="200" value="' + esc(k.ctn) + '"' + dis + '></label>' +
          '<label><span>本船名・航海番号' + kb('vs') + '</span><input type="text" class="oid-k" data-oid-n="' + L.n + '" data-k="vs" maxlength="60" value="' + esc(k.vs) + '" placeholder="例）ONE HARMONY 012E"' + dis + '></label>' +
          '<label><span>船会社' + kb('cr') + '<small>（マスターから選ぶ・無ければ入力）</small></span><input type="text" class="oid-k" data-oid-n="' + L.n + '" data-k="cr" maxlength="60" list="oidCrList" autocomplete="off" value="' + esc(k.cr) + '" placeholder="空＝番号から自動で推測"' + dis + '>' + crMarkHtml(L.n, k.cr, ro) + '</label>' + keysAiLineHtml(km, L.n, ro) + '</div>' +
          trkHtml(kind, id, L.n, k) + shipDocRowHtml(kind, id, L, ro);
      }
      if (_idp && _idp.kind === kind && _idp.id === id && _idp.n === L.n) h += idPanelHtml(L, t);
    });
    if (AUTO.missing) h += '<p class="oj-hint">※ 追いかけの名簿（サーバー側の準備 cp-watch.sql）がまだのため、自動チェックは動きません。</p>';
    return h + bm + '</section>';
  }
  function idPanelHtml(L, t) {
    const p = _idp;
    if (p.loading) return '<div class="oid-pane"><p>サイバーポートで取引「' + esc(L.val) + '」を探しています…</p></div>';
    if (p.creating) return '<div class="oid-pane"><p>サイバーポートに取引「' + esc(L.val) + '」を作っています…</p></div>';
    if (p.err) {
      // 取引が見つからないとき：管理者だけ、その番号で取引を作れる（サイバーポートへの書き込み）
      const mk = p.notFound ? (isCpAdmin()
        ? '<p class="oj-hint">管理者は、この番号を取引名にした取引をサイバーポートに作れます（' + (p.dir === 'export' ? '輸出' : p.dir === 'import' ? '輸入' : '向き未定') + '）。作った取引は、最初は自社の組織だけが見られます。</p>'
        : '<p class="oj-hint">サイバーポートに取引を作れるのは管理者だけです。必要なら管理者に頼んでください。</p>') : '';
      const btn = p.notFound && isCpAdmin() && p.dir ? '<button type="button" class="opm-btn opm-btn-pri" data-oid="cpcreate">🛰 サイバーポートに取引を作る</button>' : '';
      return '<div class="oid-pane is-err"><p>' + esc(p.err) + '</p>' + mk + '<div class="oj-crow-foot"><button type="button" class="opm-link" data-oid="cancel">閉じる</button>' + btn + '</div></div>';
    }
    const tr = p.trade || {};
    if (!t && tr.no && AUTO.trades) t = AUTO.trades.get(normId(tr.no)) || null;   // 取引番号ですでに追いかけている
    let h = '<div class="oid-pane"><dl class="oid-dl"><dt>取引番号</dt><dd>' + esc(tr.no) + '</dd>' + (tr.name ? '<dt>取引名</dt><dd>' + esc(tr.name) + '</dd>' : '') +
      (tr.type ? '<dt>種別</dt><dd>' + esc(tr.type) + '</dd>' : '') + (tr.status ? '<dt>状態</dt><dd>' + esc(tr.status) + '</dd>' : '') + '</dl>';
    if (t) {
      const ws = WST(t);
      return h + '<p class="oid-ok">この取引は、すでに追いかけの名簿に入っています（' + ws[0].replace('🛰 ', '') + '）。朝夕の自動確認の結果が、ここのチェックに反映されます。</p>' + repHtml(p) +
        '<div class="oj-crow-foot"><button type="button" class="opm-link" data-oid="cancel">閉じる</button></div></div>';
    }
    h += '<p class="oj-hint">サイバーポートから取れた手がかり（輸入＝B/L 番号・輸出＝ブッキング番号・コンテナ番号）を入れてあります。空のままでも登録でき、朝夕の自動確認のときに取引から取り直します。</p>' +
      '<div class="oj-grid">' +
      '<label class="oj-f"><span>向き</span><select class="oid-f" data-k="dir"><option value="import"' + (p.dir === 'import' ? ' selected' : '') + '>輸入</option><option value="export"' + (p.dir === 'export' ? ' selected' : '') + '>輸出</option></select></label>' +
      '<label class="oj-f"><span>B/L 番号</span><input type="text" class="oid-f" data-k="bl" value="' + esc(p.bl) + '" maxlength="40"></label>' +
      '<label class="oj-f"><span>ブッキング番号</span><input type="text" class="oid-f" data-k="bk" value="' + esc(p.bk) + '" maxlength="40"></label>' +
      '<label class="oj-f oj-f-wide"><span>コンテナ番号（10 本まで・空白区切り）</span><input type="text" class="oid-f" data-k="ctn" value="' + esc(p.ctn) + '" maxlength="200"></label>' +
      '</div>' + (p.ferr ? '<p class="oid-ferr">' + esc(p.ferr) + '</p>' : '') + repHtml(p) +
      '<div class="oj-crow-foot"><button type="button" class="opm-link" data-oid="cancel">やめる</button><button type="button" class="opm-btn opm-btn-pri" data-oid="watch">🛰 この取引を追いかける</button></div></div>';
    return h;
  }
  // ---------- 📄 取引の中の帳票（読み取りだけ・帳票の提出に向けた下調べ） ----------
  // 帳票の種類（apiPath の最後の名前）ごとに、提出したとき取引の記録へ入る主な項目。手がかり（本船・ブッキング・B/L・コンテナ番号）を
  // サイバーポートへ書くときに使う候補の目安（仕様書 v2 の各帳票の項目から）。
  const REP_KEYS = {
    ShippingInstructions: '本船・ブッキング・B/L・コンテナ番号', BookingRequests: '本船・ブッキング', BookingConfirmations: '本船・ブッキング',
    BillOfLadings: '本船・ブッキング・B/L・コンテナ番号', SeaWayBills: '本船・ブッキング・B/L・コンテナ番号', ArrivalNotices: '本船・ブッキング・B/L・コンテナ番号',
    ContainerLoadPlans: '本船・ブッキング・コンテナ番号', DockReceipts: '本船・ブッキング・B/L・コンテナ番号', BillOfLadingNumberNotices: '本船・ブッキング・B/L',
    VanningInstructions: '本船・ブッキング・コンテナ番号', DeliveryOrders: '本船・ブッキング・B/L・コンテナ番号', ImportInstructions: '本船・ブッキング・B/L・コンテナ番号',
  };
  const repSeg = path => String(path || '').split('/').filter(Boolean).pop() || '';
  const UNIT_LBL = { Bl: 'B/L ごと', Cn: 'コンテナごと', Cr: 'コンテナ要求ごと', Dd: '危険物ごと', Ul: '制限なし' };
  const APPLY_LBL = { NEW: '初回', AMEND: '訂正', CANCEL: 'キャンセル' };
  function repParse(creatable, list) {
    const arr = x => Array.isArray(x) ? x : (x && Array.isArray(x.items) ? x.items : x && Array.isArray(x.data) ? x.data : []);
    const ty = t => ({ code: String(gv(t, 'reportCode') || ''), name: String(gv(t, 'reportName') || gv(t, 'reportNameEn') || ''), seg: repSeg(gv(t, 'apiPath')), unit: String(gv(t, 'unit') || '') });
    return {
      creatable: arr(creatable).map(ty).filter(t => t.code || t.name),
      list: arr(list).map(r => {
        const t = ty(gv(r, 'inReport.reportType') || {});
        return Object.assign(t, { id: String(gv(r, 'inReport.reportId') || ''), no: gv(r, 'inReport.reportNo'), apply: String(gv(r, 'applyType') || gv(r, 'inReport.applyType') || ''),
          editing: !!gv(r, 'isEditing'), at: String(gv(r, 'updated.at') || gv(r, 'created.at') || ''), ctn: String(gv(r, 'inReport.container.containerNo') || '') });
      }),
    };
  }
  async function repLoad(kind, id, n) {
    const p = _idp; if (!p || !p.trade || !p.trade.no || !window.CyberPort) return;
    p.rep = { loading: true }; idRerender();
    const tn = encodeURIComponent(p.trade.no);
    const done = r => { if (_idp === p) { p.rep = r; idRerender(); } };
    try {
      const [c, l] = await Promise.all([
        window.CyberPort.get('/API/v2/Trades/Reports/GetCreatable/' + tn).catch(e => ({ err: e })),
        window.CyberPort.get('/API/v2/Trades/Reports/GetList/' + tn).catch(e => ({ err: e })),
      ]);
      if (c.err && l.err) throw c.err;
      const r = repParse(c.err ? [] : c.data, l.err ? [] : l.data);
      r.cErr = c.err ? ((c.err.message) || String(c.err)) : ''; r.lErr = l.err ? ((l.err.message) || String(l.err)) : '';
      done(r);
    } catch (e) { done({ err: (e && e.code === 'path_not_allowed') ? 'サーバー側（cp-proxy）が古いため帳票を読めません。cp-proxy を入れ直してください。' : '帳票を読めませんでした：' + ((e && e.message) || e) }); }
  }
  function repHtml(p) {
    const r = p.rep;
    let h = '<div class="oid-rep"><div class="oid-rep-h">📄 この取引の帳票<small>（読み取りだけ）</small>' +
      (!r || (!r.loading) ? '<button type="button" class="opm-link" data-oid="reports">' + (r && !r.err ? '↻ 読み直す' : '帳票を調べる') + '</button>' : '') + '</div>';
    if (!r) return h + '<p class="oj-hint">この取引で作れる帳票の種類と、すでにある帳票を調べます（サイバーポートには何も書きません）。本船・ブッキング・コンテナ番号を帳票の提出で書き込む準備です。</p></div>';
    if (r.loading) return h + '<p class="oj-hint">サイバーポートで帳票を調べています…</p></div>';
    if (r.err) return h + '<p class="oid-ferr">' + esc(r.err) + '</p></div>';
    const tag = t => REP_KEYS[t.seg] ? '<span class="oid-rep-key" title="提出すると取引の記録に入る主な項目">' + esc(REP_KEYS[t.seg]) + '</span>' : '';
    h += '<p class="oid-rep-sub">すでにある帳票（' + r.list.length + ' 件）</p>';
    h += r.list.length ? '<ul class="oid-rep-ul">' + r.list.map(t => '<li><b>' + esc(t.name || t.code) + '</b>' + (t.no != null && t.no !== '' ? ' <small>No.' + esc(t.no) + '</small>' : '') +
      (t.apply ? ' <small>' + esc(APPLY_LBL[t.apply] || t.apply) + '</small>' : '') + (t.editing ? ' <span class="oid-rep-ed">編集中</span>' : '') + (t.ctn ? ' <small>' + esc(t.ctn) + '</small>' : '') +
      (t.at ? ' <small>' + esc(t.at.slice(0, 16).replace('T', ' ')) + '</small>' : '') + tag(t) + '</li>').join('') + '</ul>'
      : '<p class="oj-hint">' + (r.lErr ? '読めませんでした：' + esc(r.lErr) : 'まだ帳票はありません。') + '</p>';
    const cr = r.creatable.slice().sort((a, b) => (REP_KEYS[b.seg] ? 1 : 0) - (REP_KEYS[a.seg] ? 1 : 0));
    h += '<p class="oid-rep-sub">自社で作れる帳票（' + cr.length + ' 種類）</p>';
    h += cr.length ? '<ul class="oid-rep-ul">' + cr.map(t => '<li><b>' + esc(t.name || t.code) + '</b>' + (t.unit ? ' <small>' + esc(UNIT_LBL[t.unit] || t.unit) + '</small>' : '') + tag(t) + '</li>').join('') + '</ul>'
      : '<p class="oj-hint">' + (r.cErr ? '読めませんでした：' + esc(r.cErr) : '作れる帳票がありません（組織の事業種別・取引の権限による）。') + '</p>';
    return h + repWriteHtml(p, r) + '</div>';
  }
  // ---------- 📝 帳票の提出で、取引の記録へ番号を入れる（管理者だけ・サイバーポートへの書き込み） ----------
  const REP_W = { si: { seg: 'ShippingInstructions', name: '船積依頼書（SI）', ctn: true }, bkr: { seg: 'BookingRequests', name: 'ブッキング依頼書', ctn: false }, ii: { seg: 'ImportInstructions', name: '輸入指図書', ctn: true } };
  // 「ONE HARMONY 012E」→ 本船名 ONE HARMONY・航海番号 012E（最後の語に数字があれば航海番号とみなす）
  function splitVs(vs) {
    const w = String(vs || '').trim().split(/\s+/).filter(Boolean);
    if (w.length > 1 && /\d/.test(w[w.length - 1])) return { vesselName: w.slice(0, -1).join(' '), voyageNo: w[w.length - 1] };
    return { vesselName: w.join(' '), voyageNo: '' };
  }
  function repWriteKeys(p, type) {
    const k = idKeys(p.kind, p.id, p.n), v = splitVs(k.vs);
    const ctns = String(k.ctn || p.ctn || '').split(/[\s,、;]+/).map(normId).filter(Boolean);
    return Object.assign({ reportType: type, tradeNo: p.trade.no, bookingNo: normId(k.bk || p.bk || '') },
      v, REP_W[type].ctn ? { blNo: normId(k.bl || p.bl || ''), containers: ctns } : { blNo: '', containers: [] });
  }
  function repWriteHtml(p, r) {
    if (!isCpAdmin()) return '';
    const segs = new Set(r.creatable.map(t => t.seg).concat(r.list.map(t => t.seg)));
    const types = Object.keys(REP_W).filter(k => segs.has(REP_W[k].seg));
    if (!types.length) return '<p class="oj-hint">船積依頼書・ブッキング依頼書を作れないため、番号の書き込みはできません。</p>';
    const w = p.repw || {};
    const sel = types.includes(w.type) ? w.type : types[0];
    const k = repWriteKeys(p, sel);
    const items = [['本船名', k.vesselName], ['航海番号', k.voyageNo], ['ブッキング番号', k.bookingNo]].concat(REP_W[sel].ctn ? [['B/L 番号', k.blNo], ['コンテナ番号', k.containers.join(' ')]] : []).filter(x => x[1]);
    let h = '<div class="oid-repw"><div class="oid-rep-h">📝 サイバーポートに番号を書き込む<small>（管理者だけ）</small></div>' +
      '<p class="oj-hint">上の「手がかり」に入れた番号を、帳票を提出して取引の記録に入れます。自社以外の組織が加わっている取引には書き込みません（提出すると相手に届くため）。</p>' +
      '<div class="oid-repw-r"><label><span>帳票</span><select class="oid-repw-type">' + types.map(t => '<option value="' + t + '"' + (t === sel ? ' selected' : '') + '>' + esc(REP_W[t].name) + '</option>').join('') + '</select></label></div>';
    h += items.length ? '<ul class="oid-repw-ul">' + items.map(x => '<li><span>' + esc(x[0]) + '</span><b>' + esc(x[1]) + '</b></li>').join('') + '</ul>'
      : '<p class="oid-ferr">書き込む番号がありません。上の「手がかり」に本船名・ブッキング番号などを入れてください。</p>';
    // AI で読んで確かめた SI（js/ship-doc-ai.js で保存したもの）があれば、その中身も書ける（船積依頼書だけ）
    const sd = sel === 'si' ? repShipDoc(p) : null, idoc = sel === 'ii' ? repIiDoc(p) : null;
    if (sd) {
      const on = w.si !== false, ncp = cpCount(sd.si.cp);
      h += '<label class="oid-repw-si"><input type="checkbox" class="oid-repw-sick"' + (on ? ' checked' : '') + '> 📄 AI で読んだ SI の内容も書き込む<small>（荷送人・荷受人・着荷通知先・港・貨物の行 ' + sd.si.goods.length + '・コンテナ ' + sd.si.containers.length + (ncp ? '・ほかの欄 ' + ncp : '') + (sd.at ? '・' + esc(String(sd.at).slice(0, 10)) + ' に保存' : '') + '）</small></label>';
    }
    if (idoc) {
      const on = w.si !== false;
      h += '<label class="oid-repw-si"><input type="checkbox" class="oid-repw-sick"' + (on ? ' checked' : '') + '> 📥 入れた輸入指図書の内容も書き込む<small>（' + cpCount(idoc.cp) + ' 欄' + (idoc.at ? '・' + esc(String(idoc.at).slice(0, 10)) + ' に保存' : '') + '）</small></label>';
    }
    if (w.busy) h += '<p class="oj-hint">' + esc(w.busy) + '</p>';
    if (w.err) h += '<p class="oid-ferr">' + esc(w.err) + '</p>';
    if (w.done) h += '<p class="oid-ok">' + esc(w.done) + '</p>';
    const withDoc = (sd || idoc) && w.si !== false, can = items.length || withDoc;
    return h + '<div class="oj-crow-foot"><button type="button" class="opm-btn opm-btn-pri" data-oid="repw"' + (!can || w.busy ? ' disabled' : '') + '>📝 ' + (withDoc ? '番号と' + (idoc ? '輸入指図書' : ' SI ') + 'の内容を書き込む' : '番号を書き込む') + '（帳票を提出）</button></div></div>';
  }
  const cpCount = cp => Object.keys(cp || {}).filter(k => String(cp[k] || '').trim()).length;
  // 輸入指図書（UL270）として入れた内容（欄が 1 つ以上あるときだけ）
  function repIiDoc(p) {
    const x = shipDocsAll(p.kind, p.id)[p.n], d = x && x.ii;
    return d && cpCount(d.cp) ? { cp: d.cp, at: x.iiAt || '' } : null;
  }
  function repShipDoc(p) {
    const x = shipDocsAll(p.kind, p.id)[p.n];
    if (!(x && x.si && typeof x.si === 'object')) return null;
    const si = Object.assign({ goods: [], containers: [] }, x.si); delete si.bc;   // ブッキング確認書の控えはサイバーポートへ送らない
    return { si, at: x.at || '' };
  }
  async function repWrite(sec) {
    const p = _idp; if (!p || !p.trade || !p.trade.no || !isCpAdmin() || !window.CyberPort || (p.repw && p.repw.busy)) return;
    const selEl = sec.querySelector('.oid-repw-type');
    const type = selEl && REP_W[selEl.value] ? selEl.value : 'si';
    const set = q => { if (_idp === p) { p.repw = Object.assign({ type }, q); idRerender(); } };
    const k = repWriteKeys(p, type);
    const sdEl = sec.querySelector('.oid-repw-sick'), sd = type === 'si' ? repShipDoc(p) || null : type === 'ii' ? repIiDoc(p) : null;
    const withSi = !!(sd && (!sdEl || sdEl.checked));
    if (withSi && type === 'si') { k.si = sd.si; if (cpCount(sd.si.cp)) k.cp = sd.si.cp; }
    if (withSi && type === 'ii') k.cp = sd.cp;
    set({ busy: 'サイバーポートで、帳票と取引の相手先を確かめています…', si: sd ? withSi : undefined });
    let plan;
    try { plan = await window.CyberPort.reportKeys(Object.assign({ dry: true }, k)); }
    catch (e) { return set({ si: sd ? withSi : undefined, err: repErrText(e) }); }
    if (!plan.changed || !plan.changed.length) return set({ si: sd ? withSi : undefined, done: (withSi ? '番号も' + (type === 'ii' ? '輸入指図書' : ' SI ') + 'の内容も' : '書き込む番号は') + '、すでに' + REP_W[type].name + 'に入っています（変更なし）。' });
    set({ si: sd ? withSi : undefined });
    const MAXL = 40, ch = plan.changed.length > MAXL ? plan.changed.slice(0, MAXL).concat(['…ほか ' + (plan.changed.length - MAXL) + ' 項目']) : plan.changed;
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({
      title: withSi ? 'サイバーポートに' + (type === 'ii' ? '輸入指図書の内容' : ' SI ') + 'を書き込んで提出しますか？' : 'サイバーポートに番号を書き込みますか？',
      lines: ['取引：' + p.trade.no, '帳票：' + REP_W[type].name + (plan.existing ? '（いまある帳票を直して提出）' : '（新しく作って提出）')]
        .concat(['変わる所（' + plan.changed.length + ' 項目・前 → 後）：']).concat(ch.map(c => '・' + c))
        .concat(['いまこの取引には自社の組織だけが加わっているため、相手先には届きません。']),
      irreversible: '提出した帳票は、このアプリからは消せません（直すときはもう一度提出し直します）。',
      okLabel: '書き込む' }) : false;
    if (!ok) return;
    set({ si: sd ? withSi : undefined, busy: 'サイバーポートに書き込んでいます（帳票を' + (plan.existing ? 'ロック → 更新 → 提出' : '作成 → 更新 → 提出') + '）…' });
    try {
      const r = await window.CyberPort.reportKeys(k);
      set({ si: sd ? withSi : undefined, done: r.noChange ? '変更はありませんでした。' : '✓ ' + REP_W[type].name + 'を提出しました（' + (r.changed || []).length + ' 項目）。' });
      toast(withSi ? '🛰 サイバーポートに' + (type === 'ii' ? '輸入指図書' : ' SI ') + 'を書き込んで提出しました' : '🛰 サイバーポートに番号を書き込みました', 'success', 4500);
      if (!r.noChange) cpSubSave(p.kind, p.id, p.n, type, { at: new Date().toISOString(), by: me() || '', si: withSi || undefined, items: (r.changed || []).length });
      if (r.logged === false) toast('⚠️ 書き込めましたが、記録（cp_write_log）を残せませんでした：' + (r.logError || '理由不明'), 'warn', 9000);
      repLoad(p.kind, p.id, p.n);
    } catch (e) { set({ si: sd ? withSi : undefined, err: repErrText(e) }); }
  }
  function repErrText(e) {
    const c = e && e.code;
    if (c === 'bad_op') return 'サーバー側（cp-proxy）が古いため書き込めません。cp-proxy を入れ直してください。';
    return '書き込めませんでした：' + ((e && e.message) || e);
  }
  function idRerender() {
    if (_cur && $('opmModal') && !$('opmModal').hidden) render();
    if ($('ojModal') && !$('ojModal').hidden) renderJob();
    renderTab();
  }
  function saveFields(id, patch, comment) {
    const run = async () => (typeof window.cloudWriteCaseFields === 'function' ? window.cloudWriteCaseFields(encodeURIComponent(id), patch, { comment: comment || '' }) : false);
    const p = _queue.then(run, run); _queue = p.catch(() => {}); return p;
  }
  async function idSave(kind, id, n, raw) {
    let v = idMask(raw, true); if (idBlank(v)) v = '';
    const L = idLegs(kind, id).find(x => x.n === n); if (!L) return;
    if (v === normId(L.val)) { idRerender(); return; }
    if (v && ID_RE && !ID_RE.test(v)) { toast('⚠️ 番号の形が違います（例：' + (ID_EX || '') + '。輸入は先頭が IMP）', 'warn', 5000); idRerender(); return; }
    if (v && L.dir && idDir(v) && idDir(v) !== L.dir) { toast('⚠️ この欄は' + DIR_LBL[L.dir] + 'です。番号の先頭は ' + (L.dir === 'export' ? 'EXP' : 'IMP') + ' になるはずです', 'warn', 5000); idRerender(); return; }
    if (v) { const o = idOwner(v, kind, id, n); if (o) { toast('⚠️ この ID は ' + o + ' で使われています', 'warn', 5000); idRerender(); return; } }
    if (_idp && _idp.kind === kind && _idp.id === id && _idp.n === n) _idp = null;
    let ok;
    const aiMk = refMarkOf(kind, id, n, L.val);
    if (aiMk) {   // 🤖 メールから入れた番号を人が直した・消した → 印を外す（消したときは、同じ番号をもう入れない）
      ok = await refWrite(kind, id, n, v, null, v ? null : [normId(L.val)], v ? '🆔 基幹 ID' + (L.label ? '（' + L.label + '）' : '') + 'を「' + v + '」にしました' : '');
    } else if (kind === 'case') {
      ok = await saveFields(id, { [n === 2 ? 'qf-core-ref2' : 'qf-core-ref']: v }, v ? '🆔 基幹 ID' + (L.label ? '（' + L.label + '）' : '') + 'を「' + v + '」にしました' : '');
    } else {
      const j = jobById(id), d = jobData(j); d[n === 2 ? 'coreId2' : 'coreId'] = v; ok = await saveJob(id, { data: d });
    }
    if (ok) toast(v ? '🆔 基幹 ID を保存しました' : '基幹 ID を消しました', 'success', 2500);
    idRerender();
    // 入れた番号は、すぐサイバーポートで取引があるかを照合する（チェックリスト・進行の画面では詳しい確認の欄を開く）
    if (ok && v) {
      const inPane = ($('opmModal') && !$('opmModal').hidden && document.querySelector('#opmModal .oid-sec')) || ($('ojModal') && !$('ojModal').hidden && document.querySelector('#ojModal .oid-sec'));
      if (inPane && !idReadOnly(kind, id)) idCheck(kind, id, n); else cpLookup(v);
    }
  }
  // 応答の中から、コンテナ番号の形（英字 4＋数字 7）の文字をすべて拾う（応答の形が分からなくても取れるように）
  function scanCtns(o, out, depth) {
    out = out || new Set(); depth = depth || 0;
    if (o == null || depth > 8) return out;
    if (typeof o === 'string') { const v = normId(o); if (/^[A-Z]{4}\d{7}$/.test(v)) out.add(v); }
    else if (Array.isArray(o)) o.forEach(x => scanCtns(x, out, depth + 1));
    else if (typeof o === 'object') Object.keys(o).forEach(k => scanCtns(o[k], out, depth + 1));
    return out;
  }
  const gv = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  async function idCheck(kind, id, n) {
    const L = idLegs(kind, id).find(x => x.n === n); if (!L || !L.val) return;
    const v = normId(L.val);
    _idp = { kind, id, n, loading: true }; idRerender();
    const done = p => { if (_idp && _idp.kind === kind && _idp.id === id && _idp.n === n) { _idp = Object.assign({ kind, id, n }, p); idRerender(); } };
    if (!window.CyberPort) return done({ err: 'サイバーポートの連携が読み込まれていません。' });
    try {
      const tr = await cpFind(v);
      CPL.set(v, tr ? { st: 'found', no: String(gv(tr, 'tradeNo') || v), name: String(gv(tr, 'tradeName') || '') } : { st: 'none' });
      if (!tr) return done({ err: 'サイバーポートに「' + v + '」の取引（取引名・取引番号）が見つかりませんでした。番号を確かめるか、サイバーポートに登録されたあとでもう一度確かめてください。', notFound: true, dir: L.dir || idDir(v) || '' });
      const ctns = scanCtns(tr);
      try { const c = await window.CyberPort.get('/API/v2/Trades/GetContainers/' + encodeURIComponent(gv(tr, 'tradeNo'))); scanCtns(c && c.data, ctns); } catch (e) { /* コンテナ一覧が取れなくても続ける */ }
      const no = String(gv(tr, 'tradeNo') || v), type = String(gv(tr, 'tradeType') || '');
      const dir = L.dir || idDir(normId(no)) || (/export|輸出/i.test(type) ? 'export' : 'import');
      const mine = idKeys(kind, id, n);   // アプリに保存した手がかりを優先し、空の欄だけサイバーポートの値で埋める
      done({ trade: { no, name: String(gv(tr, 'tradeName') || ''), type, status: String(gv(tr, 'tradeStatus') || '') }, dir, bl: mine.bl || String(gv(tr, 'blNo') || ''), bk: mine.bk || String(gv(tr, 'bookingNo') || ''), ctn: mine.ctn || [...ctns].slice(0, 10).join(' '), title: (kind === 'case' ? caseTitle(rowById(id)) : (jobById(id) || {}).title) || '' });
    } catch (e) {
      CPL.set(v, { st: 'err', why: cpErrText(e) });
      done({ err: (e && e.code === 'login' ? 'ログインが必要です。' : e && e.code === 'nofunction' ? 'サイバーポートとの接続（サーバー側）がまだ準備されていません。' : 'サイバーポートに問い合わせできませんでした：' + ((e && e.message) || e)) });
    }
  }
  const isCpAdmin = () => window._myRole === 'admin';
  // サイバーポートに取引を作る（管理者だけ・本番への書き込み）。取引名＝基幹 REF#・種別＝向き。組織はサーバー側の設定。
  async function idCreate(kind, id, n) {
    const p = _idp; if (!p || !p.notFound || p.creating || !isCpAdmin()) return;
    const L = idLegs(kind, id).find(x => x.n === n); if (!L || !L.val) return;
    const v = normId(L.val), dir = p.dir, tradeType = dir === 'export' ? 'Export' : dir === 'import' ? 'Import' : '';
    if (!tradeType) { toast('⚠️ 輸出か輸入かが決まっていないため、取引を作れません', 'warn', 4000); return; }
    const ok = typeof window.uiConfirm === 'function' ? await window.uiConfirm({
      title: 'サイバーポートに取引を作りますか？',
      lines: ['取引名：' + v, '種別：' + (tradeType === 'Export' ? '輸出（Export）' : '輸入（Import）'),
        'サイバーポートの本番に、取引を 1 件作ります。最初は自社の組織だけが見られます（相手先は加わりません）。'],
      irreversible: '作った取引は、このアプリからは消せません（消すときはサイバーポートの画面で操作します）。',
      okLabel: '取引を作る' }) : false;
    if (!ok) return;
    const done = q => { if (_idp && _idp.kind === kind && _idp.id === id && _idp.n === n) { _idp = Object.assign({ kind, id, n }, q); idRerender(); } };
    done(Object.assign({}, p, { creating: true }));
    try {
      const r = await window.CyberPort.tradeCreate({ tradeName: v, tradeType });
      const no = String(r.tradeNo || (r.data && r.data.tradeNo) || '');
      CPL.set(v, { st: 'found', no: no || v, name: v });
      toast('🛰 サイバーポートに取引を作りました' + (no ? '（取引番号 ' + no + '）' : ''), 'success', 5000);
      const mine = idKeys(kind, id, n);
      done({ trade: { no: no || v, name: v, type: tradeType, status: '' }, dir, bl: mine.bl, bk: mine.bk, ctn: mine.ctn, title: (kind === 'case' ? caseTitle(rowById(id)) : (jobById(id) || {}).title) || '' });
      renderTab();
      if (r.logged === false) toast('⚠️ 取引は作れましたが、書き込みの記録（cp_write_log）を残せませんでした：' + (r.logError || '理由不明'), 'warn', 9000);
    } catch (e) {
      if (e && e.code === 'exists') { toast('この番号の取引は、すでにサイバーポートにあります' + (e.tradeNo ? '（取引番号 ' + e.tradeNo + '）' : ''), 'info', 4500); CPL.delete(v); idCheck(kind, id, n); return; }
      done(Object.assign({}, p, { creating: false, err: '取引を作れませんでした：' + ((e && e.message) || e) }));
    }
  }
  async function idWatch(sec) {
    const p = _idp; if (!p || !p.trade) return;
    sec.querySelectorAll('.oid-f').forEach(el => { p[el.dataset.k] = el.value; });
    const N = normId, bl = N(p.bl), bk = N(p.bk), ctns = String(p.ctn || '').split(/[\s,、;]+/).map(N).filter(Boolean);
    const bad = ctns.filter(c => !/^[A-Z]{4}\d{7}$/.test(c));
    p.ferr = bad.length ? 'コンテナ番号の形が違います（英字4文字＋数字7桁）：' + bad.join('、') : ctns.length > 10 ? 'コンテナ番号は10本までです。'
      : '';
    if (p.ferr) { idRerender(); return; }
    await idKeysSave(p.kind, p.id, p.n, { bl, bk, ctn: ctns.join(' ') }, true);   // 入れた手がかりはアプリにも保存
    const c = client(), email = me(); if (!c || !email) { p.ferr = 'ログインが必要です。'; idRerender(); return; }
    const { error } = await c.from('cp_watch_targets').insert({ source: 'trade', trade_no: p.trade.no, title: normId(idLegs(p.kind, p.id).find(x => x.n === p.n).val) || p.trade.name || null, direction: p.dir === 'export' ? 'export' : 'import',
      bl_no: bl || null, booking_no: bk || null, container_nos: ctns, trace: true, state: 'active', created_by: email, updated_by: email });
    if (error) {
      const m = error.message || error.code || '';
      if (error.code !== '23505') { p.ferr = (/does not exist|42P01|schema cache|relation|column|violates check/i.test(m) ? 'サーバー側の準備（docs/sql/cp-watch.sql）が足りないため、追いかけられません。' : '追いかけに入れられませんでした。') + '（サーバーの返事：' + m + (error.code ? '・' + error.code : '') + '）'; idRerender(); return; }
      toast('この取引は、すでに追いかけの名簿に入っています', 'info', 3500);
    } else toast('🛰 取引「' + p.trade.no + '」を追いかけます（朝夕に自動で確認します）', 'success', 4000);
    _idp = null; await autoRefreshTargets(); idRerender();
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-oid]'); if (!b) return;
    const sec = b.closest('.oid-sec'); if (!sec) return;
    const kind = sec.dataset.oidKind, id = sec.dataset.oidId, a = b.dataset.oid;
    if (a === 'check') idCheck(kind, id, +b.dataset.n);
    else if (a === 'aiundo' || a === 'aiok') {   // 🤖 メールから入れた REF#：［元に戻す］＝空に戻してこの番号はもう入れない／［✓ 確かめた］＝印だけ外す
      const n = +b.dataset.n, L = idLegs(kind, id).find(x => x.n === n); if (!L || !refMarkOf(kind, id, n, L.val)) return;
      const v = normId(L.val), undo = a === 'aiundo';
      Promise.resolve(refWrite(kind, id, n, undo ? '' : L.val, null, undo ? [v] : null, undo ? '↩ メールから読んだ基幹 REF#「' + v + '」を元に戻しました' : '')).then(ok => { if (ok) toast(undo ? '基幹 REF# を空に戻しました（この番号は、もう自動では入れません）' : '✓ 確かめました', 'success', 3000); idRerender(); });
    }
    else if (a === 'kaiok' || a === 'kaiundo') keysAiAct(kind, id, +b.dataset.n, a === 'kaiundo');
    else if (a === 'cancel') { _idp = null; idRerender(); }
    else if (a === 'watch') idWatch(sec);
    else if (a === 'cpcreate') idCreate(kind, id, _idp ? _idp.n : 0);
    else if (a === 'reports') repLoad(kind, id, _idp ? _idp.n : 0);
    else if (a === 'repw') repWrite(sec);
    else if (a === 'sdread' || a === 'iiread' || a === 'bcread') {
      const n = +b.dataset.n, L = idLegs(kind, id).find(x => x.n === n), type = a === 'iiread' ? 'ii' : 'si';
      if (typeof window.sdaOpen !== 'function') { toast('⚠️ SI の読み取りの部品が読み込まれていません', 'warn'); return; }
      window.sdaOpen({ type, src: a === 'bcread' ? 'bc' : 'si', label: L ? (L.label ? L.label + ' ' : '') + (L.val || 'REF# 未定') : '', title: kind === 'case' ? caseTitle(rowById(id)) : ((jobById(id) || {}).title || ''), doc: shipDocsAll(kind, id)[n] || null,
        usage: shipDocUsage(type), onSave: (doc, ty) => shipDocSave(kind, id, n, doc, ty || type),
        canDates: () => bcDlReason(kind, id), onDates: items => bcDlApply(kind, id, n, items) });
    }
    else if (a === 'crreg') crRegister(kind, id, +b.dataset.n);
    else if (a === 'crbm') { if (typeof window.bmShowForCarrier === 'function') window.bmShowForCarrier(b.dataset.name, e); }
  });
  document.addEventListener('change', e => {
    const t = e.target; if (!t.classList) return;
    const sec = t.closest && t.closest('.oid-sec'); if (!sec) return;
    if (t.classList.contains('oid-repw-type') || t.classList.contains('oid-repw-sick')) {   // 帳票の種類・SI の中身も書くか → ボタンの文字を合わせる
      if (!_idp || _idp.kind !== sec.dataset.oidKind || _idp.id !== sec.dataset.oidId) return;
      const ty = sec.querySelector('.oid-repw-type'), ck = sec.querySelector('.oid-repw-sick');
      const w = _idp.repw || {};
      _idp.repw = Object.assign({}, w, { type: ty ? ty.value : w.type, si: ck ? ck.checked : w.si, err: '', done: '' });
      idRerender(); return;
    }
    if (t.classList.contains('oid-in')) idSave(sec.dataset.oidKind, sec.dataset.oidId, +t.dataset.oidN, t.value);
    else if (t.classList.contains('oid-k')) {
      const n = +t.dataset.oidN, box = sec.querySelector('.oid-keys[data-oid-n="' + n + '"]'), k = {};
      box.querySelectorAll('.oid-k').forEach(el => { k[el.dataset.k] = el.value; });
      const er = keysError(k); if (er) { toast('⚠️ ' + er, 'warn', 4500); return; }
      idKeysSave(sec.dataset.oidKind, sec.dataset.oidId, n, k).then(() => idRerender());
    }
  });
  document.addEventListener('input', e => { const t = e.target; if (t.classList && t.classList.contains('oid-in')) idMaskInput(t, e); });
  document.addEventListener('focusin', e => { const t = e.target; if (t.classList && t.classList.contains('oid-in') && !t.disabled) idPrefill(t, t.dataset.dir); });
  document.addEventListener('focusout', e => {   // 先頭の EXP／IMP だけ入れたまま離れたら、空に戻す（保存はしない）
    const t = e.target; if (t.classList && t.classList.contains('oid-in') && idBlank(normId(t.value)) && t.value && !t.defaultValue) { t.value = ''; idMaskInput(t); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing && e.target.classList && (e.target.classList.contains('oid-in') || e.target.classList.contains('oid-k'))) { e.preventDefault(); e.target.blur(); }
  });

  // ---------- 🛰 サイバーポートの自動確認（COLINS）の実績から、出港・入港・返却のチェックを自動で入れる ----------
  // 朝夕の自動確認（cp_watch_targets.snapshot＝注目項目の写し）を読み、実績が入っていれば当てはまる作業を「済み」にする。
  //  - 当てはまる作業：作業名で判断（出港／搭載・出発、入港・到着（「到着案内」は除く）、空コンテナの返却）
  //  - 往復の案件：【往路】【復路】の作業は、追跡の向き（輸出／輸入）と合う側だけ
  //  - 一度自動で入れた作業は st.ax に控え、人が外したら二度と自動では入れない
  //  - 書き込みは人の操作と同じ入口（他のメンバーが編集中の案件は、次の機会に）。5 分に 1 回まで
  const AUTO = { at: 0, busy: false, missing: false, loaded: false, map: null, trades: null };
  const AUTO_EV = [
    { k: 'dep', re: /出港|出発/, name: '出港実績' },
    { k: 'arr', re: /入港|到着(?!案内)/, name: '入港実績' },
    { k: 'ret', re: /空コンテナの返却|空コン返却/, name: '空コンテナの返却実績' },
  ];
  function parseVal(v) {
    const m = /^(\d{4})[-/](\d{2})[-/](\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(v || ''));
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
    return isNaN(d) ? null : d;
  }
  const valText = d => (d.getMonth() + 1) + '/' + d.getDate() + (d.getHours() || d.getMinutes() ? ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : '');
  // 追跡の写しから「済んだこと」を取り出す（{dep, arr, ret} → Date）
  function autoEvents(t) {
    const items = Array.isArray(t && t.snapshot) ? t.snapshot : [];
    const ev = {};
    const firstVal = re => { for (const it of items) if (re.test(String(it && it.k || '')) && it.val) { const d = parseVal(it.val); if (d) return d; } return null; };
    ev.dep = firstVal(/^v:.*:pol:atd$/);
    // 入港：積み替えがあれば最後の積み替え本船の入港、無ければ本船の荷揚港の入港
    const tr = items.filter(it => /^v:.*:tr(\d+)pod:ata$/.test(String(it && it.k || '')));
    if (tr.length) {
      const last = tr.slice().sort((a, b) => +/tr(\d+)pod/.exec(b.k)[1] - +/tr(\d+)pod/.exec(a.k)[1])[0];
      ev.arr = last.val ? parseVal(last.val) : null;
    } else ev.arr = firstVal(/^v:.*:pod:ata$/);
    const rets = items.filter(it => /^c:.*:retAct$/.test(String(it && it.k || '')));
    if (rets.length && rets.every(it => it.val)) ev.ret = rets.map(it => parseVal(it.val)).filter(Boolean).sort((a, b) => b - a)[0] || null;
    return ev;
  }
  // 作業の並び st に、追跡の結果 t を当てはめる。変えた作業の一覧を返す（st は書き換える）
  function autoApply(st, t, dirField) {
    if (!st || !Array.isArray(st.s) || !t) return [];
    const ev = autoEvents(t);
    if (!ev.dep && !ev.arr && !ev.ret) return [];
    const legDir = { export_import: { '往路': 'export', '復路': 'import' }, import_export: { '往路': 'import', '復路': 'export' } }[dirField] || null;
    st.ax = Array.isArray(st.ax) ? st.ax : [];
    const done = [];
    st.s.forEach(x => {
      if (x.d || st.ax.includes(x.id)) return;
      const m = /^【(往路|復路)】/.exec(x.l || '');
      if (m && legDir && legDir[m[1]] !== t.direction) return;
      const l = String(x.l || '').replace(/^【(往路|復路)】/, '');
      const e = AUTO_EV.find(a => ev[a.k] && a.re.test(l));
      if (!e) return;
      const d = ev[e.k];
      x.d = true; x.at = d.toISOString(); x.by = AUTO_BY; x.src = 'COLINS の' + e.name + ' ' + valText(d);
      st.ax.push(x.id); done.push(x);
    });
    return done;
  }
  // 案件・進行に当てはまる追跡（案件の id で追うもの＋基幹 ID＝取引番号で追うもの）
  const uniq = a => a.filter((x, i) => x && a.indexOf(x) === i);
  function targetsForCase(r) {
    if (!r || !AUTO.map) return [];
    const f = (r.data && r.data.fields) || {}, tm = AUTO.trades || new Map();
    return uniq([AUTO.map.get(r.id), tm.get(normId(f['qf-core-ref'])), tm.get(normId(f['qf-core-ref2']))]);
  }
  function targetsForJob(j, shipId) {
    if (!j || shipId || j.kind !== 'spot' || !AUTO.map) return [];
    // 分納（同じ見積に進行が 2 件以上）のときは、見積の追跡を分納のどれか 1 つに当てはめない（各分納の基幹 ID で追う）
    const solo = j.preset_id && splitsOf(j.preset_id).length <= 1;
    const tm = AUTO.trades || new Map(), q = solo ? rowById(j.preset_id) : null;
    return uniq([solo ? AUTO.map.get(j.preset_id) : null, tm.get(normId(j.data.coreId)), tm.get(normId(j.data.coreId2))].concat(q ? targetsForCase(q) : []));
  }
  const autoTargetOfJob = (j, shipId) => targetsForJob(j, shipId).length > 0;
  async function autoLoad() {
    const c = client(); if (!c) return null;
    let res = await c.from('cp_watch_targets').select('preset_id,direction,snapshot,source,trade_no,title,trace,state,last_checked_at');
    if (res.error && (res.error.code === '42703' || /source|trade_no/.test(res.error.message || ''))) res = await c.from('cp_watch_targets').select('preset_id,direction,snapshot,trace');
    if (res.error) {
      if (res.error.code === '42P01' || res.error.code === 'PGRST205' || /cp_watch_targets/.test(res.error.message || '')) AUTO.missing = true;
      return null;
    }
    const map = new Map(), trades = new Map();
    (res.data || []).forEach(t => {
      if ((t.source || 'case') === 'case' && t.preset_id) map.set(t.preset_id, t);
      else if (t.source === 'trade' && t.trade_no) {
        trades.set(normId(t.trade_no), t);
        if (t.title && !trades.has(normId(t.title))) trades.set(normId(t.title), t);   // 基幹 ID は取引名（＝名簿の名前）でも引く
      }
    });
    return { map, trades };
  }
  // 追いかけの名簿だけを読み直す（基幹 ID の画面の状態の札・登録のあと）
  async function autoRefreshTargets() {
    if (AUTO.busy || AUTO.missing || !(typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn())) return;
    AUTO.busy = true;
    try { const m = await autoLoad(); if (m) { AUTO.map = m.map; AUTO.trades = m.trades; } } catch (e) {}
    finally { AUTO.busy = false; AUTO.loaded = true; }
    idRerender();
  }
  async function autoSync(force) {
    if (AUTO.busy || AUTO.missing) return;
    if (!force && Date.now() - AUTO.at < 5 * 60 * 1000) return;
    if (!(typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn())) return;
    if (!rowsAll().length && !JOBS.list.length) return;
    AUTO.busy = true; AUTO.at = Date.now();
    let n = 0;
    try {
      const m = await autoLoad();
      if (!m) return;
      AUTO.map = m.map; AUTO.trades = m.trades; AUTO.loaded = true;
      for (const r of rowsAll()) {
        const ts = targetsForCase(r); if (!ts.length || !isTarget(r)) continue;
        if (typeof window.cloudIsLockedByOther === 'function' && window.cloudIsLockedByOther(r.id)) continue;
        if (_cur && _cur.id === r.id) continue;   // チェックリストを開いている間は触らない（閉じたあとの機会に）
        const st = JSON.parse(JSON.stringify(stateOf(r)));
        const f = (r.data && r.data.fields) || {};
        const done = [].concat(...ts.map(t => autoApply(st, t, f['cond-direction'])));
        if (!done.length) continue;
        const ok = await save(r.id, st, done.map(x => '🛰 業務：「' + x.l + '」を自動で完了（' + x.src + '）').join('\n'), { auto: true });
        if (ok) n += done.length;
      }
      for (const j of JOBS.list) {
        const ts = targetsForJob(j); if (!ts.length || j.status !== 'active') continue;
        if (_cur && _cur.kind === 'job' && _cur.jobId === j.id) continue;
        const d = jobData(j), done = [].concat(...ts.map(t => autoApply(d.st, t, d.dir || '')));
        if (done.length && await saveJob(j.id, { data: d }, { auto: true })) n += done.length;
      }
    } catch (e) { /* 自動確認の読み取りに失敗しても、画面は止めない */ }
    finally { AUTO.busy = false; }
    if (n) { toast('🛰 サイバーポートの実績から、作業 ' + n + ' 件に自動でチェックを入れました', 'success', 4000); renderBand(); renderTab(); }
  }

  // ---------- 🤖 メールから AI が読んだことを入れる（メール連携 第 2 段・js/quote/ops-ai.js） ----------
  // 受け口 ops-mail-in が ops_chat.ai に書いた結果を、案件の st に当てはめて保存する（自動・人の値は上書きしない）
  const AIM = { at: 0, busy: null, again: false, missing: false, rows: [], fail: {} };   // busy＝走っている同期の Promise、fail＝入れられなかったメール（id→理由）
  const OA = () => window.OpsAi;
  const aiWhen = iso => { const t = whenText(iso); return t ? t : ''; };
  function aiTagHtml(kind, x) {
    const t = (kind === 'due' ? x.aid : x.ai) || {};
    const lb = kind === 'due' ? (t.how === 'link' ? '🤖 ⛓ チェックポイントとつないだ' : '🤖 期限') : '🤖 AI';
    return '<button type="button" class="opm-ai-tag' + (kind === 'due' ? ' is-due' : '') + '" data-opm="aiinfo" data-kind="' + kind + '" data-id="' + esc(x.id) + '" title="' + esc('AI がメールから入れました' + (t.f ? '（' + t.f + '）' : '') + '：押すと根拠') + '">' + lb + '</button>';
  }
  // ✉ 根拠のメールへ飛ぶ・元の画面へ戻る（2026-12・ユーザーの依頼「根拠となったメールへジャンプ（元の画面に戻るも含め）」）
  //   🤖 の札・候補・⚠ 訂正・✉ メールからの作業は、根拠のメールのチャットの行 id（c）を持っている。押すと［💬 メール・チャット］タブでそのメールを選び、
  //   上に［‹ 元の画面に戻る］の帯（ops-mail.js opsMailGo）。戻ると前のタブ・開いていた根拠の小窓・作業カードに戻し、その行へ動かして光らせる。
  //   ブラウザの「戻る」（メールのタブ → 前のタブ）でも同じように戻る。読み込みは増やさない（チャットのタブを開いたときの 1 回だけ）
  function aiMailBtn(c, kind, id) {
    return c ? '<button type="button" class="opm-link opm-ai-go" data-opm="aimail" data-c="' + esc(c) + '" data-kind="' + esc(kind) + '" data-id="' + esc(id) + '" title="根拠のメールを案件のチャットで開きます（上の［‹ 戻る］で、この画面に戻れます）">✉ 根拠のメールを見る ›</button>' : '';
  }
  function aiMailWhat(kind, id) {
    const st = _cur && _cur.st; if (!st) return '';
    const isDl = kind === 'dl' || kind === 'wdl' || kind === 'cand';
    const x = isDl ? dlOf(st).find(e => e.id === id) : (st.s || []).find(e => e.id === id);
    return x ? stripLeg(isDl ? dlLabel(st, x) : x.l) : '';
  }
  function aiMailGo(c, kind, id) {
    if (!_cur || !c) return;
    const from = _cur.tab === 'mail' ? (_cur.tabPrev || 'work') : (_cur.tab || 'work');
    const what = aiMailWhat(kind, id), tabLbl = { work: '作業', plan: '予定', info: '案件の情報' }[from] || '作業';
    const back = { tab: from, aiOpen: _cur.aiOpen || '', open: _cur.open || '', kind: kind || '', id: id || '', y: window.scrollY || 0 };
    setTab('mail');
    _cur.mailBack = back;
    if (typeof window.opsMailGo === 'function') window.opsMailGo(c, { label: '‹ ' + tabLbl + 'に戻る' + (what ? '（' + what + '）' : ''), back: aiMailBack });
  }
  // ［‹ 戻る］の帯から（ブラウザの「戻る」はメールのタブを離れるときに setTab が同じように戻す）
  function aiMailBack() { if (_cur && _cur.mailBack) setTab(_cur.mailBack.tab); }
  // 戻ったあと：根拠を見ていた行へ動かして光らせる
  function aiMailBackPaint(mb) {
    const ov = $('opmModal'); if (!ov) return;
    const q = s => { try { return ov.querySelector(s); } catch (e) { return null; } }, ce = v => window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/"/g, '\\"');
    const el = (mb.aiOpen && q('.opm-ai-pop')) || q('[data-opm="aimail"][data-id="' + ce(mb.id) + '"]') || q('.opm-dl-row[data-dl="' + ce(mb.id) + '"]') || q('[data-opm="aiinfo"][data-id="' + ce(mb.id) + '"]') || q('[data-opm="card"][data-id="' + ce(mb.id) + '"]');
    if (!el) { if (mb.y) window.scrollTo(0, mb.y); return; }
    const row = el.closest('.opm-step, .opm-dl-row, li') || el;
    try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* 何もしない */ }
    row.classList.remove('ui-flash'); void row.offsetWidth; row.classList.add('ui-flash');
    setTimeout(() => row.classList.remove('ui-flash'), 1600);
  }
  function aiPopHtml(kind, x, ro) {
    const t = (kind === 'due' ? x.aid : x.ai) || {};
    const dlx = kind === 'due' && x.dk ? dlOf(_cur.st).find(d => d.id === x.dk) : null;
    const what = kind === 'due' ? (t.how === 'link' ? (dlx ? dlLabel(_cur.st, dlx) : 'チェックポイント') + 'とつなぎ、期限を ' + md(x.due) + ' にしました'
        : '期限を ' + md(x.due) + ' にしました' + (t.prev && t.prev.due ? '（前は ' + md(t.prev.due) + '）' : ''))
      : kind === 'dl' ? (t.add ? 'このチェックポイントを足して ' + md(x.d) + ' にしました' : md(x.d) + ' にしました' + (t.prev && t.prev.d ? '（前は ' + md(t.prev.d) + '）' : ''))
      : t.a === 'done' ? '済みにしました' : '返事待ち' + (x.wn ? '（' + x.wn + '）' : '') + 'にしました';
    return '<div class="opm-ai-pop" role="note"><b>🤖 AI がメールから ' + esc(what) + '</b>' +
      (t.q ? '<blockquote class="opm-ai-q">「' + esc(t.q) + '」</blockquote>' : '') +
      '<small>' + esc([t.f, aiWhen(t.at), t.s ? '件名：' + t.s : ''].filter(Boolean).join(' ・ ')) + '</small>' +
      aiMailBtn(t.c, kind, x.id) +
      (ro ? '' : '<span class="opm-ai-acts"><button type="button" class="opm-btn opm-btn-pri" data-opm="aiok" data-kind="' + kind + '" data-id="' + esc(x.id) + '">✓ 確認した</button>' +
        '<button type="button" class="opm-link" data-opm="aiundo" data-kind="' + kind + '" data-id="' + esc(x.id) + '">元に戻す</button></span>') + '</div>';
  }
  function aiCandHtml(x, ro) {
    const c = x.aic;
    return '<div class="opm-dl-cand is-ai' + (c.why ? ' is-odd' : '') + '"><span>🤖 メールでは <b>' + md(c.d) + '</b>（いまは ' + (x.d ? md(x.d) : '未定') + '）' +
      (c.why ? '<em class="opm-ai-why">⚠ ' + esc(c.why) + '。打ち間違いかもしれないため、まだ入れていません</em>' : '') +
      '<small>「' + esc(c.q || '') + '」' + (c.f ? ' — ' + esc(c.f) : '') + '</small>' + aiMailBtn(c.c, 'cand', x.id) + '</span>' +
      (ro ? '' : '<button type="button" class="opm-btn" data-opm="aitake" data-kind="dl" data-id="' + esc(x.id) + '">こちらにする</button><button type="button" class="opm-link" data-opm="aidrop" data-kind="dl" data-id="' + esc(x.id) + '">このままにする</button>') + '</div>';
  }
  // ⚠ 訂正のメールの知らせ（人が入れた・確かめた値に、訂正・取り消しのメールが来た・js/quote/ops-ai.js の x.aiw）
  function aiwTagHtml(kind, x) {
    const t = x.aiw || {};
    return '<button type="button" class="opm-ai-tag is-warn" data-opm="aiinfo" data-kind="w' + kind + '" data-id="' + esc(x.id) + '" title="' + esc('訂正・取り消しのメールが来ています' + (t.f ? '（' + t.f + '）' : '') + '：押すと内容') + '">⚠ 訂正のメール</button>';
  }
  function aiwPopHtml(kind, x, ro) {
    const t = x.aiw || {};
    return '<div class="opm-ai-pop is-warn" role="note"><b>⚠ 訂正・取り消しのメールが来ています。' + (kind === 'dl' ? '日付（' + (x.d ? md(x.d) : '未定') + '）' : '作業の状態') + 'が合っているか確かめてください</b>' +
      (t.q ? '<blockquote class="opm-ai-q">「' + esc(t.q) + '」</blockquote>' : '') +
      '<small>' + esc([t.f, aiWhen(t.at), t.s ? '件名：' + t.s : ''].filter(Boolean).join(' ・ ')) + '</small>' +
      '<small>人が入れた（確かめた）' + (kind === 'dl' ? '日付' : '状態') + 'なので、自動では変えていません。違っていたら直してください。</small>' +
      aiMailBtn(t.c, 'w' + kind, x.id) +
      (ro ? '' : '<span class="opm-ai-acts"><button type="button" class="opm-btn opm-btn-pri" data-opm="aiwok" data-kind="' + kind + '" data-id="' + esc(x.id) + '">✓ 確かめた</button></span>') + '</div>';
  }
  function aiAct(act, kind, id) {
    if (readOnly() || !OA()) return;
    const st = ensureDl(_cur.st), lbl = () => { const x = kind === 'dl' ? dlOf(st).find(e => e.id === id) : st.s.find(e => e.id === id); return x ? (kind === 'dl' ? dlLabel(st, x) : x.l + (kind === 'due' ? 'の期限' : '')) : ''; };
    const name = lbl();
    let ok = false, msg = '';
    if (act === 'aiok') { ok = OA().confirm(st, kind, id); msg = ''; }
    else if (act === 'aiundo') { ok = OA().undo(st, kind, id); msg = '↩ 業務：AI がメールから入れた「' + name + '」を元に戻しました'; }
    else if (act === 'aitake') { ok = OA().takeCand(st, id); const x = dlOf(st).find(e => e.id === id); msg = x ? '📅 業務：' + dlLabel(st, x) + ' を ' + md(x.d) + ' に（🤖 メールの日付を反映）' : ''; }
    else if (act === 'aidrop') { ok = OA().dropCand(st, id); }
    else if (act === 'aiwok') { ok = OA().warnOk(st, kind, id); }
    _cur.aiOpen = '';
    if (ok) commit(msg); else render();
  }
  // 当てはめる先：q:<見積 id>／j:<進行 id>[:<便 id>]
  function aiTargetOf(target) {
    const m = /^(q|j):([^:]+)(?::(.+))?$/.exec(String(target || '')); if (!m) return null;
    if (m[1] === 'q') { const r = rowById(m[2]); return r && isTarget(r) ? { kind: 'q', id: m[2], r } : null; }
    const j = jobById(m[2]); if (!j || j.status === 'archived') return null;
    return { kind: 'j', id: m[2], shipId: m[3] || '', j };
  }
  const isOpenTarget = t => !!_cur && (t.kind === 'q' ? _cur.kind !== 'job' && _cur.id === t.id : _cur.kind === 'job' && _cur.jobId === t.id && (_cur.shipId || '') === t.shipId);
  // 自動で入れてよいメールか：差出人がだれか分かり、送信元を確認済み（js/quote/ops-sender.js）。判定の部品が無いときは受け口の「知っている」
  const aiAutoOk = r => { const ml = r.mail || {}; if (window.OpsSender && window.OpsSender.strayHold && window.OpsSender.strayHold(r)) return false;   // 🔀 別の案件かもしれない
    return window.OpsSender ? window.OpsSender.whoIn(ml, r.target).auto : ml.known !== false; };
  const aiRowOf = r => ({ id: r.id, created_at: r.created_at, ai: r.ai, from: (r.mail || {}).from || '', name: (r.mail || {}).name || '', subject: (r.mail || {}).subject || '', known: aiAutoOk(r), mailAt: (r.mail || {}).date || r.created_at });
  // 案件の名前（🔥 急ぎのメールの一覧・通知に出す）：q:<見積 id>＝管理番号 / メモ、j:<進行 id>[:<便 id>]＝進行の名前
  window.opsTargetTitle = function (target) {
    const m = /^(q|j):([^:]+)(?::(.+))?$/.exec(String(target || '')); if (!m) return '';
    if (m[1] === 'q') { const r = rowById(m[2]); return r ? caseTitle(r) : ''; }
    const j = jobById(m[2]); if (!j) return '';
    const sh = m[3] ? ((j.data && j.data.ships) || []).find(x => x.id === m[3]) : null;
    return (j.title || '') + (sh && sh.label ? ' ' + sh.label : '') + (j.customer ? ' ・ ' + j.customer : '');
  };
  // 案件の関係者（お客様・サブコンの名前）：差出人がこの案件の関係者かを見るため
  window.opsCaseParties = function (target) {
    const m = /^(q|j):([^:]+)/.exec(String(target || '')); if (!m) return {};
    const cust = [], sv = [];
    const addRows = r => { const rows = (r && r.data && r.data.rows) || []; rows.forEach(x => { const v = x && x._type === 'data' && Array.isArray(x.cells) ? String(x.cells[2] || '').trim() : ''; if (v && !sv.includes(v)) sv.push(v); }); };
    if (m[1] === 'q' && !rowById(m[2]) && typeof window.cloudLoadedId === 'function' && String(window.cloudLoadedId() || '') === m[2]) {
      // 見積画面で開いている見積（進行管理の一覧にまだ無い）：画面のお客様と明細のサブコンから
      const c = (document.getElementById('qf-customer') || {}).value;
      if (c && String(c).trim()) cust.push(String(c).trim());
      document.querySelectorAll('#tab-quote-make [data-field="sv"]').forEach(el => { const v = String(el.value || '').trim(); if (v && !sv.includes(v)) sv.push(v); });
      const r0 = (document.getElementById('cond-direction') || {}).value || '';
      return { cust, sv: sv.length ? sv : null, dir: r0, ship: shipNames('case', m[2]) };
    }
    let dir = '', ship = null;
    const fdir = r => String((r && r.data && r.data.fields && r.data.fields['cond-direction']) || '');
    if (m[1] === 'q') { const r = rowById(m[2]); if (!r) return {}; const c = r.customer || (r.data && r.data.fields && r.data.fields['qf-customer']); if (c) cust.push(c); addRows(r); dir = fdir(r); ship = shipNames('case', m[2]); }
    else { const j = jobById(m[2]); if (!j) return {}; if (j.customer) cust.push(j.customer); const q = j.preset_id ? rowById(j.preset_id) : null; if (q) { if (q.customer && !cust.includes(q.customer)) cust.push(q.customer); addRows(q); dir = fdir(q); } ship = shipNames('job', m[2]); if (!ship && q) ship = shipNames('case', q.id); }
    // 明細を読み込んでいない（一覧だけの）案件は、サブコンが分からない → 空の配列は「分からない」として扱う
    //   dir＝輸出入の向き（cond-direction）、ship＝AI で読んだ SI の荷送人・荷受人・通知先の名前（お客様の立場の目安・2026-12）
    return { cust, sv: sv.length ? sv : null, dir, ship };
  };
  function aiNote(res, row, two) {
    const t = res.changes.map(c => OA().changeText(c, two)).filter(Boolean);
    return t.length ? '🤖 業務：メール' + (row.name || row.from ? '（' + (row.name || row.from) + '）' : '') + 'から AI が ' + t.join('・') : '';
  }
  // 1 通ぶんを 1 つの案件へ当てはめて保存する（force＝未確認の差出人でも入れる）
  async function aiApplyRow(row, force, t0) {
    const t = t0 || aiTargetOf(row.target); if (!t || !OA()) return 0;
    const r = aiRowOf(row);
    if (isOpenTarget(t)) {   // 開いているチェックリストは、その場で入れる
      if (readOnly()) return 0;
      const st = ensureDl(_cur.st), res = OA().apply(st, r, { force, mkDlId: () => 'd' + newId().slice(1) });
      if (res.skipped) return 0;
      await commit(aiNote(res, r, String(st.tpl || '').includes('+')), { auto: true });
      return res.changes.length || 0.5;
    }
    if (t.kind === 'q') {
      if (typeof window.cloudIsLockedByOther === 'function' && window.cloudIsLockedByOther(t.id)) return 0;
      const st = ensureDl(JSON.parse(JSON.stringify(stateOf(t.r))));
      const res = OA().apply(st, r, { force, mkDlId: () => 'd' + newId().slice(1) });
      if (res.skipped) return 0;
      sortSteps(st);
      return (await save(t.id, st, aiNote(res, r, String(st.tpl || '').includes('+')), { auto: true })) ? (res.changes.length || 0.5) : 0;
    }
    const d = jobData(t.j), sh = t.shipId ? (d.ships || []).find(x => x.id === t.shipId) : null;
    const st = t.shipId ? (sh && sh.st) : d.st; if (!st) return 0;
    ensureDl(st);
    const res = OA().apply(st, r, { force, mkDlId: () => 'd' + newId().slice(1) });
    if (res.skipped) return 0;
    sortSteps(st);
    return (await saveJob(t.id, { data: d }, { auto: true })) ? (res.changes.length || 0.5) : 0;
  }
  // 📦 分納の読み分け（2026-12）：ai.fam のあるメールは、分納ごとに分けて（OpsAi.famPlan）それぞれの作業カードへ入れる。
  //   返り値：入れた数／-1＝もう全部入れた（何もすることが無い）／0＝入れられなかった
  const famMembers = j => (j && j.preset_id ? splitsOf(j.preset_id) : []).filter(x => x.data && x.data.split && x.data.st);
  // 📦 まとめた分納（2026-12）：その進行が受け持つ分納の番号（自分＋data.mergedFrom でまとめた元の分納・入れ子もたどる）と、元の分納の進行
  function famSources(j, seen) {
    seen = seen || new Set(); const out = [];
    ((j && j.data && Array.isArray(j.data.mergedFrom)) ? j.data.mergedFrom : []).forEach(f => {
      if (!f || seen.has(f.id)) return; seen.add(f.id);
      const s = jobById(f.id); out.push(s || { id: f.id, data: { split: f.split } });
      if (s) out.push(...famSources(s, seen));
    });
    return out;
  }
  const famAlias = j => [String((j && j.data && j.data.split) || '')].concat(famSources(j).map(s => String((s.data && s.data.split) || ''))).filter(Boolean);
  // チャットの札の呼び名：分納 n の話を、いまどの進行が受け持っているか（まとめたあとは「分納2→分納3（1+2）」）
  window.opsFamName = function (target, n) {
    n = String(n || ''); const m = /^j:([^:]+)$/.exec(String(target || '')), j = m && jobById(m[1]);
    const own = j && famMembers(j).find(x => famAlias(x).includes(n));
    if (!own) return '分納' + n;
    return String(own.data.split) === n ? splitName(own) : '分納' + n + '→' + splitName(own);
  };
  async function aiApplyFam(row, force) {
    const t = aiTargetOf(row.target); if (!t || t.kind !== 'j' || !OA() || !OA().famPlan) return 0;
    const mem = famMembers(t.j);
    const stOf = m => (_cur && _cur.kind === 'job' && _cur.jobId === m.id && !_cur.shipId) ? _cur.st : m.data.st;
    // al＝受け持つ分納の番号（まとめた元も）・since＝進行を作った時刻（まとめる前に読んだメールは、まとめたあとに人が選んだものだけ入れる）
    const plans = OA().famPlan(row, mem.map(m => ({ n: m.data.split, st: stOf(m), id: m.id, al: famAlias(m), since: m.created_at || '' })), (row.mail || {}).famSet);
    const todo = plans.filter(p => { const m = mem.find(x => x.data.split === p.n), st = m && stOf(m); return m && st && !(Array.isArray(st.mx) && st.mx.includes(p.id)); });
    if (!todo.length) return -1;
    let n = 0;
    for (const p of todo) {
      const m = mem.find(x => x.data.split === p.n);
      const fx = row.ai && row.ai.fix && row.ai.fix.on ? { fix: { on: 1, q: row.ai.fix.q, dls: p.fdls || [], steps: p.fsteps || [] } } : { fix: null };
      try { n += await aiApplyRow(Object.assign({}, row, { id: p.id, ai: Object.assign({}, row.ai, { dls: p.dls, steps: p.steps }, fx) }), force, { kind: 'j', id: m.id, shipId: '', j: m }); } catch (e) { /* 次の分納へ */ }
    }
    return n;
  }
  // aiLoad が読む mail の項目（引用 quoted・html・foot 以外のいま使われている項目）
  const AI_MAIL_KEYS = ['from', 'name', 'to', 'cc', 'subject', 'date', 'files', 'auth', 'known', 'replyTo', 'pay', 'urg', 'ack', 'ackSet', 'stray', 'strayOk', 'moved', 'splitMove', 'famSet', 'skipped', 'trunc', 'qdrop', 'sigcut', 'autoCc', 'lang', 're', 'by', 'pid', 'n'];
  // mail を引用ぬきで読む select の列と、読んだ行を { mail: {...} } の形に戻す（列を絞らずに読めた行＝試験などはそのまま）
  const AI_MAIL_COLS = AI_MAIL_KEYS.map(k => 'm_' + k + ':mail->' + k).join(',');
  function aiMailRow(r) {
    if (!r || r.mail) return r;
    const o = {}; Object.keys(r).forEach(k => { if (k.indexOf('m_') !== 0) o[k] = r[k]; }); o.mail = {};
    AI_MAIL_KEYS.forEach(k => { const v = r['m_' + k]; if (v !== null && v !== undefined) o.mail[k] = v; });
    return o;
  }
  // mail を引用ぬきで読む。select の列が通らなければ（古い環境など）mail を丸ごと
  async function slimMailQuery(base, build) {
    let r = await build(base + ',' + AI_MAIL_COLS);
    if (!r.error) return { data: (r.data || []).map(aiMailRow), error: null };
    return build(base + ',mail');
  }
  async function aiLoad() {
    const c = client(); if (!c) return null;
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    // mail は引用（quoted＝前のメール）・HTML・署名を除いた項目だけ読む（2026-12 通信量を減らす。mail の大きさの約 9 割が引用で、
    // 1 回 約 3MB を一覧を描き直すたびに読んでいた。ここでは引用を使わない）。読めなければ今までどおり mail を丸ごと
    const { data, error } = await slimMailQuery('id,target,ai,created_at', cols => c.from('ops_chat').select(cols).eq('kind', 'mail').not('ai', 'is', null).gte('created_at', since).order('created_at', { ascending: true }).limit(300));
    if (error) { if (error.code === '42703' || error.code === '42P01' || error.code === 'PGRST205' || /ai|ops_chat/.test(error.message || '')) AIM.missing = true; return null; }
    return data || [];
  }
  // 自動で当てはめる（一覧を描き直すたび・メールの AI の結果が届いたとき・チャットを開いたとき）。未確認の差出人のメールは入れない
  // 走っている途中にもう一度呼ばれたら（メールが続けて届いた など）、終わったあとにもう 1 回走らせ、呼んだ側はそれが終わるまで待てる
  //   （以前は走っている途中の呼び出しをそのまま捨てていたため、チャットの「作業カードへ入れています…」が、次に一覧を描き直すまで残っていた・2026-12）
  function aiSync(force) {
    if (AIM.busy) { if (force) AIM.again = true; return AIM.busy; }
    if (AIM.missing || !OA()) return Promise.resolve();
    if (!force && Date.now() - AIM.at < 60 * 1000) return Promise.resolve();
    if (!(typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn())) return Promise.resolve();
    if (!rowsAll().length && !JOBS.list.length) return Promise.resolve();
    AIM.at = Date.now();
    AIM.busy = aiSyncRun().finally(() => {
      AIM.busy = null;
      if (AIM.again) { AIM.again = false; return aiSync(true); }
    });
    return AIM.busy;
  }
  async function aiSyncRun() {
    let n = 0;
    try {
      const rows = await aiLoad(); if (!rows) return;
      AIM.rows = rows;
      for (const row of rows) {
        const a = row.ai || {}; if (!(a.dls && a.dls.length) && !(a.steps && a.steps.length) && !(a.fix && a.fix.on)) continue;
        if (!aiAutoOk(row)) continue;   // だれか分からない・送信元を確かめられないメールは、チャットの［反映する］で
        const t = aiTargetOf(row.target); if (!t) continue;
        if (a.fam && t.kind === 'j') {   // 📦 分納の読み分け
          let k = 0; try { k = await aiApplyFam(row, false); } catch (e) { k = 0; }
          if (k) { delete AIM.fail[row.id]; if (k > 0) n += k; } else AIM.fail[row.id] = 'err';
          continue;
        }
        const st = isOpenTarget(t) ? _cur.st : t.kind === 'q' ? stateOf(t.r) : (t.shipId ? ((t.j.data.ships || []).find(x => x.id === t.shipId) || {}).st : t.j.data.st);
        if (st && Array.isArray(st.mx) && st.mx.includes(row.id)) { delete AIM.fail[row.id]; continue; }
        if (!st || !Array.isArray(st.s)) { AIM.fail[row.id] = 'none'; continue; }   // 作業カード（チェックリスト）がまだ無い
        if (t.kind === 'q' && !isOpenTarget(t) && typeof window.cloudIsLockedByOther === 'function' && window.cloudIsLockedByOther(t.id)) { AIM.fail[row.id] = 'lock'; continue; }
        let k = 0;
        try { k = await aiApplyRow(row, false); } catch (e) { k = 0; }
        if (k) { delete AIM.fail[row.id]; n += k; } else AIM.fail[row.id] = 'err';
      }
    } catch (e) { /* 読み取りに失敗しても、画面は止めない */ }
    try { await refSyncRun(); } catch (e) { /* 何もしない */ }   // 🆔 メールから基幹 REF#
    try { await keysSyncRun(); } catch (e) { /* 何もしない */ }   // 🔢 メールから手がかり（B/L・BK・コンテナ・本船・船会社）
    if (n >= 1) { toast('🤖 メールから AI が、作業カードに ' + Math.floor(n) + ' か所入れました（🤖 の札＝確認待ち）', 'success', 4500); renderBand(); renderTab(); }
    try { document.dispatchEvent(new CustomEvent('ops:ai-synced')); } catch (e) { /* 何もしない */ }   // チャットの表示（入れています…）を更新
  }
  window.opsAiSync = () => aiSync(true);
  // ---------- 🆔 メールから基幹 REF# を読む（2026-12・ユーザーの選択「空なら自動で入れる（印つき）」） ----------
  //   チームはお客様へのメールの件名・本文に REF# を書いて渡している → 自社のメール（チャットから送った・Outlook で案件アドレスを CC）と、
  //   お客様の返信の件名（Re: …EXP2612345-00）から、決まった形（ID_RE）の文字を探す。AI は使わない。
  //   入れるのは：REF# が空の欄だけ（人の値は上書きしない）・向き（EXP＝輸出／IMP＝輸入）が合う欄だけ・ほかの案件で使っていない番号だけ・
  //   1 つの欄に候補が 2 つ以上なら入れない・差出人がチーム（sent／自社）か、だれか分かって送信元を確認済み（aiAutoOk）のメールだけ。
  //   入れた欄には 🤖 の印と根拠（どのメール）を残し（見積＝fields 'qf-core-ref-ai'（JSON）／進行＝data.coreRefAi）、［元に戻す］で消せる。
  //   戻した番号・人が消した番号は rej に入れ、同じメールからもう一度は入れない。
  const REFM = { at: 0, busy: false };
  function refScanRe() {
    if (!ID_RE) return null;
    const src = ID_RE.source.replace(/^\^/, '').replace(/\$$/, '');
    return new RegExp('(?:^|[^A-Z0-9])(' + src + ')(?![0-9A-Z])', 'g');
  }
  // メールの文から REF# を拾う：件名と、引用（>・-----Original Message-----・On … wrote: など）より前の本文
  function refsInMail(subject, body) {
    const re = refScanRe(); if (!re) return [];
    let b = String(body || '');
    const cut = b.search(/^(>|-{2,}\s*(Original Message|元のメッセージ|Forwarded message)|From:\s|差出人:\s|On .+wrote:|.+さんは書きました)/mi);
    if (cut >= 0) b = b.slice(0, cut);
    const txt = (String(subject || '') + '\n' + b).normalize('NFKC').toUpperCase().replace(/[\u2010-\u2015\u2212\u30fc\uff70]/g, '-');
    const out = new Set(); let m; re.lastIndex = 0;
    while ((m = re.exec(txt))) out.add(normId(m[1]));
    return [...out];
  }
  function refAiOf(kind, id) {
    try {
      if (kind === 'case') { const r = rowById(id), v = r && r.data && r.data.fields && r.data.fields['qf-core-ref-ai']; return v ? (typeof v === 'string' ? JSON.parse(v) : v) : {}; }
      const j = jobById(id); return (j && j.data && j.data.coreRefAi) ? JSON.parse(JSON.stringify(j.data.coreRefAi)) : {};
    } catch (e) { return {}; }
  }
  const refMarkOf = (kind, id, n, val) => { const a = refAiOf(kind, id)[n]; return a && val && normId(a.v) === normId(val) ? a : null; };
  // 1 つの欄に書く（mark＝🤖 の印・null で外す、rej＝入れない番号を足す）
  async function refWrite(kind, id, n, v, mark, rej, comment) {
    const ai = refAiOf(kind, id);
    if (mark) ai[n] = mark; else delete ai[n];
    if (rej) ai.rej = [...new Set((ai.rej || []).concat(rej))].slice(-20);
    if (kind === 'case') return saveFields(id, { [n === 2 ? 'qf-core-ref2' : 'qf-core-ref']: v, 'qf-core-ref-ai': JSON.stringify(ai) }, comment || '');
    const j = jobById(id); if (!j) return false;
    const d = jobData(j); d[n === 2 ? 'coreId2' : 'coreId'] = v; d.coreRefAi = ai;
    return saveJob(id, { data: d });
  }
  // 1 通のメールから、入れる欄と番号を決める（入れないときは null）
  function refPlan(kind, id, ids) {
    const legs = idLegs(kind, id); if (!legs.length) return [];
    const rej = new Set((refAiOf(kind, id).rej || []).map(normId));
    const plan = [];
    for (const L of legs) {
      if (normId(L.val)) continue;   // 人（または前に）入れた番号は上書きしない
      const c = ids.filter(v => !rej.has(v) && (!L.dir || !idDir(v) || idDir(v) === L.dir) && !idOwner(v, kind, id, L.n) && !legs.some(o => normId(o.val) === v));
      if (c.length === 1 && !plan.some(p => p.v === c[0])) plan.push({ n: L.n, v: c[0], label: L.label });
    }
    return plan;
  }
  // ---------- 🔁 レギュラーの便ごとの基幹 REF#（2026-12）----------
  //   便＝sh.coreId（往復の復路は coreId2）。🤖 メールから入れた印は sh.refAi＝{1:{v,mid,how,from,subj,at},2:…}・入れない番号は sh.refRej
  function shipLegs(j, sh) {
    const dir = (j && j.data && j.data.dir) || '', dirs = legDirs(dir);
    if (isRound(dir)) return [{ n: 1, label: '往路', dir: dirs[0], val: (sh && sh.coreId) || '' }, { n: 2, label: '復路', dir: dirs[1], val: (sh && sh.coreId2) || '' }];
    return [{ n: 1, label: '', dir: dirs[0], val: (sh && sh.coreId) || '' }];
  }
  // 便より前のメール（sh.at より前）は読まない（前の便の話のため）。便1（元のスポット）は at が空＝前のメールも読む
  async function shipRefAuto(w, row, ids) {
    const j = jobById(w.id); if (!j || j.kind !== 'regular') return false;
    const d = jobData(j), sh = d.ships.find(x => x.id === w.ship); if (!sh) return false;
    if (sh.at && row.created_at && String(row.created_at) < String(sh.at)) return false;
    const rej = new Set((sh.refRej || []).map(normId)), ml = row.mail || {};
    let wrote = 0;
    for (const L of shipLegs(j, sh)) {
      if (normId(L.val)) continue;
      const c = ids.filter(v => !rej.has(v) && (!L.dir || !idDir(v) || idDir(v) === L.dir) && !idOwner(v, 'ship', j.id, L.n, sh.id) && ![sh.coreId, sh.coreId2].some(x => normId(x) === v));
      if (c.length !== 1) continue;
      sh[L.n === 2 ? 'coreId2' : 'coreId'] = c[0];
      sh.refAi = Object.assign({}, sh.refAi, { [L.n]: { v: c[0], mid: row.id, how: row.kind === 'sent' ? 'sent' : 'mail', from: ml.name || ml.from || '', subj: String(ml.subject || '').slice(0, 120), at: row.created_at || '' } });
      wrote++;
    }
    return wrote ? saveJob(j.id, { data: d }) : false;
  }
  async function shipRefSave(jobId, shipId, n, raw, undo) {
    const j = jobById(jobId); if (!j) return;
    let v = undo ? '' : idMask(raw, true); if (idBlank(v)) v = '';
    const d = jobData(j), sh = d.ships.find(x => x.id === shipId); if (!sh) return;
    const k = n === 2 ? 'coreId2' : 'coreId', old = normId(sh[k]), L = shipLegs(j, sh).find(x => x.n === n) || {};
    if (v === old) { renderJob(); return; }
    if (v && ID_RE && !ID_RE.test(v)) { toast('⚠️ 番号の形が違います（例：' + (ID_EX || '') + '。輸入は先頭が IMP）', 'warn', 5000); renderJob(); return; }
    if (v && L.dir && idDir(v) && idDir(v) !== L.dir) { toast('⚠️ この欄は' + DIR_LBL[L.dir] + 'です。番号の先頭は ' + (L.dir === 'export' ? 'EXP' : 'IMP') + ' になるはずです', 'warn', 5000); renderJob(); return; }
    if (v) { const o = idOwner(v, 'ship', jobId, n, shipId); if (o) { toast('⚠️ この REF# は ' + o + ' で使われています', 'warn', 5000); renderJob(); return; } }
    sh[k] = v;
    if (sh.refAi && sh.refAi[n]) { if (!v && old) sh.refRej = [...new Set((sh.refRej || []).concat(old))].slice(-20); delete sh.refAi[n]; }
    if (await saveJob(jobId, { data: d })) toast(undo ? '↩ メールから入れた REF# を外しました' : v ? '🆔 「' + (sh.label || '便') + '」の REF# を保存しました' : 'REF# を消しました', 'success', 2500);
  }
  function shipRefHtml(j, sh) {
    return '<span class="oj-ship-refs">' + shipLegs(j, sh).map(L => {
      const ai = sh.refAi && sh.refAi[L.n] && L.val && normId(sh.refAi[L.n].v) === normId(L.val) ? sh.refAi[L.n] : null;
      return '<label class="oj-ship-ref' + (ai ? ' is-ai' : '') + '" title="この便の基幹 REF#' + (L.label ? '（' + L.label + '）' : '') + '・例 ' + esc(idExFor(L.dir)) + '"><i>#</i>' +
        '<input type="text" data-oj-s="' + esc(sh.id) + '" data-k="' + (L.n === 2 ? 'coreId2' : 'coreId') + '" maxlength="20" autocomplete="off" spellcheck="false" placeholder="' + (L.label ? L.label + ' ' : '') + 'REF#" value="' + esc(L.val) + '" aria-label="この便の基幹 REF#' + (L.label ? '（' + L.label + '）' : '') + '"></label>' +
        (ai ? '<span class="o-refai" title="' + esc('メール' + (ai.from ? '（' + ai.from + '）' : '') + (ai.subj ? '「' + ai.subj + '」' : '') + 'から読んで入れました（確認待ち）') + '">🤖</span><button type="button" class="opm-link oj-ship-refundo" data-oj="shiprefundo" data-ship="' + esc(sh.id) + '" data-n="' + L.n + '">元に戻す</button>' : '');
    }).join('') + '</span>';
  }
  async function refLoad(targets) {
    const c = client(); if (!c || !targets.length) return [];
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    const { data, error } = await slimMailQuery('id,target,kind,body,created_at', cols => c.from('ops_chat').select(cols).in('kind', ['mail', 'sent']).in('target', targets.slice(0, 200)).gte('created_at', since).order('created_at', { ascending: true }).limit(500));   // 引用ぬき（通信量を減らす）
    return error ? [] : (data || []);
  }
  // REF# が空の欄がある案件・進行の、届いた・送ったメールを読んで入れる。返り値＝入れた数
  async function refSyncRun() {
    if (REFM.busy || !ID_RE) return 0;
    REFM.busy = true; let n = 0;
    try {
      const want = new Map();   // target → { kind, id }
      rowsAll().forEach(r => { if (isTarget(r) && idLegs('case', r.id).some(L => !normId(L.val))) want.set('q:' + r.id, { kind: 'case', id: r.id }); });
      JOBS.list.forEach(j => {
        if (j.status === 'archived') return;
        if (j.kind === 'regular') {   // 🔁 レギュラー：いまの便の REF# が空なら、その便へ（2026-12）
          const cur = regularInfo(j).cur; if (cur && shipLegs(j, cur).some(L => !normId(L.val))) want.set('j:' + j.id, { kind: 'reg', id: j.id, ship: cur.id });
          return;
        }
        if (idLegs('job', j.id).some(L => !normId(L.val))) want.set('j:' + j.id, { kind: 'job', id: j.id });
      });
      if (!want.size) return 0;
      const rows = await refLoad([...want.keys()]);
      for (const row of rows) {
        const w = want.get(String(row.target || '').split(':').slice(0, 2).join(':')); if (!w) continue;
        if (row.kind === 'mail' && !aiAutoOk(row)) continue;   // だれか分からない・送信元を確かめられないメールからは入れない
        if (w.kind === 'case' && typeof window.cloudIsLockedByOther === 'function' && window.cloudIsLockedByOther(w.id)) continue;
        const ml = row.mail || {}, ids = refsInMail(ml.subject, row.body);
        if (!ids.length) continue;
        if (w.kind === 'reg') { if (await shipRefAuto(w, row, ids)) n++; continue; }
        for (const p of refPlan(w.kind, w.id, ids)) {
          const mark = { v: p.v, mid: row.id, how: row.kind === 'sent' ? 'sent' : 'mail', from: ml.name || ml.from || '', subj: String(ml.subject || '').slice(0, 120), at: row.created_at || '' };
          const ok = await refWrite(w.kind, w.id, p.n, p.v, mark, null, '🤖 基幹 REF#' + (p.label ? '（' + p.label + '）' : '') + 'を、メール' + (mark.from ? '（' + mark.from + '）' : '') + 'から「' + p.v + '」と読んで入れました');
          if (ok) n++;
        }
      }
    } catch (e) { /* 読めなくても画面は止めない */ }
    finally { REFM.busy = false; }
    if (n) { toast('🤖 メールから基幹 REF# を ' + n + ' 件入れました（🤖 の印＝確認待ち・［元に戻す］で消せます）', 'success', 5000); idRerender(); }
    return n;
  }
  window.opsRefSync = refSyncRun;
  window.opsRefsInMail = refsInMail;   // 試験用
  // ---------- 🔢 メールから手がかり（B/L・ブッキング・コンテナ・本船・船会社）を読む（2026-12・ユーザーの選択「5 つとも空なら自動（🤖 印つき）」） ----------
  //   ① AI（ops-mail-in）がメール 1 通ごとに書き出した ai.keys（本文に本当にある値だけ・コンテナはチェック数字も確かめ済み）
  //   ② コンテナ番号は AI を使わずにも拾う（件名・引用より前の本文から、英字 4＋数字 7 でチェック数字の合うもの。チームが送ったメールも）
  //   入れる決まりは REF# と同じ：空の欄だけ（人の値は上書きしない）・だれか分かって送信元を確認済みのメール（aiAutoOk）かチームのメールだけ・
  //   同じ欄に違う候補が 2 つ以上あれば入れない・ほかの案件で使っている番号は入れない・往復は向きが分かるときだけ・分納は自分の分納の話だけ・
  //   船会社はマスター（キャリアの種別）かトラッキングの表にある名前だけ。コンテナは、空か 🤖 で入れたままの欄に足す（10 本まで）。
  //   印は 見積＝fields 'qf-cp-keys-ai'（JSON）／進行＝data.cpKeysAi に {n:{欄:{v,mid,how,from,subj,at}}, rej:{欄:[値]}}。［元に戻す］で消せる。
  const KEY_FIELDS = ['bl', 'bk', 'ctn', 'vs', 'cr'];
  const KEY_LBL = { bl: 'B/L 番号', bk: 'ブッキング番号', ctn: 'コンテナ番号', vs: '本船名', cr: '船会社' };
  const KEYM = { busy: false };
  function keysAiOf(kind, id) {
    try {
      if (kind === 'case') { const r = rowById(id), v = r && r.data && r.data.fields && r.data.fields['qf-cp-keys-ai']; const o = v ? (typeof v === 'string' ? JSON.parse(v) : v) : {}; return o && typeof o === 'object' ? JSON.parse(JSON.stringify(o)) : {}; }
      const j = jobById(id); return (j && j.data && j.data.cpKeysAi) ? JSON.parse(JSON.stringify(j.data.cpKeysAi)) : {};
    } catch (e) { return {}; }
  }
  function keysRejAdd(kai, f, vals) {
    const rej = kai.rej && typeof kai.rej === 'object' ? kai.rej : (kai.rej = {});
    rej[f] = [...new Set((rej[f] || []).concat((vals || []).filter(Boolean)))].slice(-30);
  }
  // いまも 🤖 で入れたままの欄の印（値が変わった欄は数えない）
  function keysMarksOf(kind, id, n) {
    const mk = (keysAiOf(kind, id)[n]) || {}, k = idKeys(kind, id, n), out = {};
    KEY_FIELDS.forEach(f => { if (mk[f] && mk[f].v && mk[f].v === k[f]) out[f] = mk[f]; });
    return out;
  }
  const keysMarkTitle = m => 'メールから読みました：' + (m.subj || '（件名なし）') + (m.from ? '（' + m.from + '）' : '') + (m.at ? '　' + String(m.at).slice(0, 16).replace('T', ' ') : '');
  function keysAiLineHtml(km, n, ro) {
    const fs = KEY_FIELDS.filter(f => km[f]); if (!fs.length) return '';
    const m = km[fs[0]];
    return '<div class="oid-kai-line" title="' + esc(keysMarkTitle(m)) + '">🤖 ' + esc(fs.map(f => KEY_LBL[f]).join('・')) + 'は、' + (m.how === 'sent' ? 'チャットから送ったメール' : 'メール') + (m.from ? '（' + esc(m.from) + '）' : '') + 'から読んで入れました' +
      (ro ? '' : '<button type="button" class="opm-link" data-oid="kaiok" data-n="' + n + '">✓ 確かめた</button><button type="button" class="opm-link" data-oid="kaiundo" data-n="' + n + '">元に戻す</button>') + '</div>';
  }
  // ［✓ 確かめた］＝印だけ外す／［元に戻す］＝🤖 で入れた欄を空に戻し、その値はもう入れない
  async function keysAiAct(kind, id, n, undo) {
    const km = keysMarksOf(kind, id, n), fs = Object.keys(km); if (!fs.length) return;
    const k = idKeys(kind, id, n), kai = keysAiOf(kind, id), mk = kai[n] || {};
    let ok;
    if (undo) {
      const nk = Object.assign({}, k); fs.forEach(f => { nk[f] = ''; });
      ok = await idKeysSave(kind, id, n, nk, true, { comment: '↩ メールから読んだ手がかり（' + fs.map(f => KEY_LBL[f]).join('・') + '）を元に戻しました' });
    } else {
      fs.forEach(f => { delete mk[f]; });
      if (Object.keys(mk).length) kai[n] = mk; else delete kai[n];
      if (kind === 'case') ok = await saveFields(id, { 'qf-cp-keys-ai': JSON.stringify(kai) });
      else { const j = jobById(id); if (!j) return; const d = jobData(j); d.cpKeysAi = kai; ok = await saveJob(id, { data: d }); }
    }
    if (ok) toast(undo ? '手がかりを空に戻しました（この値は、もう自動では入れません）' : '✓ 確かめました', 'success', 3000);
    idRerender();
  }
  // コンテナ番号のチェック数字（ISO 6346）
  function ctnCheckOk(no) {
    const t = normId(no).replace(/[^A-Z0-9]/g, ''); if (!/^[A-Z]{3}[UJZ]\d{7}$/.test(t)) return false;
    let sum = 0;
    for (let i = 0; i < 10; i++) { let v = t.charCodeAt(i); if (i < 4) { v -= 55; v += Math.floor((v - 1) / 10); } else v -= 48; sum += v * Math.pow(2, i); }
    return (sum % 11) % 10 === +t[10];
  }
  // メールの文からコンテナ番号を拾う（件名と、引用より前の本文）
  function ctnsInMail(subject, body) {
    let b = String(body || '');
    const cut = b.search(/^(>|-{2,}\s*(Original Message|元のメッセージ|Forwarded message)|From:\s|差出人:\s|On .+wrote:|.+さんは書きました)/mi);
    if (cut >= 0) b = b.slice(0, cut);
    const txt = (String(subject || '') + '\n' + b).normalize('NFKC').toUpperCase().replace(/[\u2010-\u2015\u2212\u30fc\uff70]/g, '-');
    const re = /(?:^|[^A-Z0-9])([A-Z]{3}[UJZ])[ -]?(\d{6})[ -]?(\d)(?![0-9])/g, out = new Set(); let m;
    while ((m = re.exec(txt))) { const c = m[1] + m[2] + m[3]; if (ctnCheckOk(c)) out.add(c); }
    return [...out].slice(0, 10);
  }
  // ほかの案件・進行で同じ番号（B/L・ブッキング）を使っているか（見積と、その見積の進行どうしは同じ貨物なので除く）
  function keyOwner(f, v, kind, id) {
    const self = kind === 'job' ? jobById(id) : null;
    for (const r of rowsAll()) {
      if ((kind === 'case' && r.id === id) || (self && self.preset_id === r.id)) continue;
      let ks = {}; try { ks = JSON.parse((r.data && r.data.fields && r.data.fields['qf-cp-keys']) || '{}') || {}; } catch (e) { ks = {}; }
      if (Object.values(ks).some(x => x && normId(x[f]) === v)) return true;
    }
    for (const j of JOBS.list) {
      if ((kind === 'job' && j.id === id) || (kind === 'case' && j.preset_id === id)) continue;
      const ks = (j.data && j.data.cpKeys) || {};
      if (Object.values(ks).some(x => x && normId(x[f]) === v)) return true;
    }
    return false;
  }
  // 船会社：マスター（キャリアの種別）の代表名か、トラッキングの表（data/carriers.js）の名前にそろえる。どちらにも無ければ入れない
  function keysCarrier(v) {
    v = String(v || '').normalize('NFKC').trim().replace(/\s+/g, ' '); if (!v) return '';
    const names = typeof window.mdCarrierNames === 'function' ? window.mdCarrierNames() : [];
    const c = crCanon(v), hit = names.find(x => crNorm(x) === crNorm(c) || crNorm(x) === crNorm(v));
    if (hit) return hit;
    return crKeyOf(v) || '';
  }
  // 1 通のメールの手がかり：{ n|-1, sp, bl, bk, vs, cr, ctn[] }
  function keysOfRow(row, w) {
    const legs = idLegs(w.kind, w.id); if (!legs.length) return null;
    const a = (row.ai && row.ai.keys) || null, ml = row.mail || {};
    const fam = w.kind === 'job' && (() => { const j = jobById(w.id); return j && j.data && j.data.split && famMembers(j).length >= 2 ? +j.data.split : 0; })();
    const o = { bl: '', bk: '', vs: '', cr: '', ctn: [] };
    const aOk = a && (!fam || String(a.sp || '') === String(fam));   // 分納：自分の分納の話と分かるものだけ
    if (aOk) { o.bl = normId(a.bl); o.bk = normId(a.bk); o.vs = vsNorm(a.vs); o.cr = keysCarrier(a.cr); o.ctn = (Array.isArray(a.ctn) ? a.ctn : []).map(normId).filter(ctnCheckOk); }
    if (!fam) o.ctn = [...new Set(o.ctn.concat(ctnsInMail(ml.subject, row.body)))];   // 分納の案件は、どの分納の番号か分からないので AI の分だけ
    if (!o.bl && !o.bk && !o.vs && !o.cr && !o.ctn.length) return null;
    // 往復：向きが分かるときだけ（AI の leg）。片道は 1
    let n = legs.length === 1 ? legs[0].n : (a && aOk && (a.g === 0 || a.g === 1) ? legs[a.g].n : -1);
    return n < 0 ? null : Object.assign(o, { n });
  }
  async function keysSyncRun() {
    if (KEYM.busy) return 0;
    KEYM.busy = true; let n = 0;
    try {
      const want = new Map();   // target → { kind, id }
      const gap = (kind, id) => idLegs(kind, id).some(L => { const k = idKeys(kind, id, L.n), km = keysMarksOf(kind, id, L.n); return KEY_FIELDS.some(f => !k[f] || (f === 'ctn' && km.ctn && ctnList(k.ctn).length < 10)); });
      rowsAll().forEach(r => { if (isTarget(r) && gap('case', r.id)) want.set('q:' + r.id, { kind: 'case', id: r.id }); });
      JOBS.list.forEach(j => { if (j.status !== 'archived' && gap('job', j.id)) want.set('j:' + j.id, { kind: 'job', id: j.id }); });
      if (!want.size) return 0;
      const rows = await keysLoad([...want.keys()]);
      // 案件・欄ごとに候補を集める（違う値が 2 つ以上なら入れない）
      const cand = new Map();   // target|n → { w, n, f: { bl: Map(v→row) … }, ctn: Map(no→row) }
      for (const row of rows) {
        const key = String(row.target || '').split(':').slice(0, 2).join(':'), w = want.get(key); if (!w) continue;
        if (row.kind === 'mail' && !aiAutoOk(row)) continue;   // だれか分からない・送信元を確かめられないメールからは入れない
        const ko = keysOfRow(row, w); if (!ko) continue;
        const ck = key + '|' + ko.n;
        const c = cand.get(ck) || { w, n: ko.n, f: { bl: new Map(), bk: new Map(), vs: new Map(), cr: new Map() }, ctn: new Map() };
        ['bl', 'bk', 'vs', 'cr'].forEach(f => { if (ko[f] && !c.f[f].has(ko[f])) c.f[f].set(ko[f], row); });
        ko.ctn.forEach(x => { if (!c.ctn.has(x)) c.ctn.set(x, row); });
        cand.set(ck, c);
      }
      for (const c of cand.values()) {
        const { w } = c;
        if (w.kind === 'case' && typeof window.cloudIsLockedByOther === 'function' && window.cloudIsLockedByOther(w.id)) continue;
        const k = idKeys(w.kind, w.id, c.n), km = keysMarksOf(w.kind, w.id, c.n), rej = (keysAiOf(w.kind, w.id).rej) || {};
        const add = {}, marks = {};
        const mark = (v, row) => { const ml = row.mail || {}; return { v, mid: row.id, how: row.kind === 'sent' ? 'sent' : 'mail', from: ml.name || ml.from || '', subj: String(ml.subject || '').slice(0, 120), at: row.created_at || '' }; };
        ['bl', 'bk', 'vs', 'cr'].forEach(f => {
          if (k[f]) return;
          const vs = [...c.f[f].keys()].filter(v => !(rej[f] || []).includes(v) && !((f === 'bl' || f === 'bk') && keyOwner(f, v, w.kind, w.id)));
          if (vs.length !== 1) return;
          add[f] = vs[0]; marks[f] = mark(f === 'vs' ? vsNorm(vs[0]) : vs[0], c.f[f].get(vs[0]));
        });
        // コンテナ：空の欄か、🤖 で入れたままの欄に足す（10 本まで）
        if (!k.ctn || km.ctn) {
          const have = ctnList(k.ctn), news = [...c.ctn.keys()].filter(x => !have.includes(x) && !(rej.ctn || []).includes(x));
          if (news.length) {
            const list = have.concat(news).slice(0, 10);
            if (list.length > have.length) { add.ctn = list.join(' '); marks.ctn = mark(add.ctn, c.ctn.get(news[0])); }
          }
        }
        const fs = Object.keys(add); if (!fs.length) continue;
        const m0 = marks[fs[0]];
        const ok = await idKeysSave(w.kind, w.id, c.n, Object.assign({}, k, add), true, { marks, comment: '🤖 手がかり（' + fs.map(f => KEY_LBL[f]).join('・') + '）を、メール' + (m0.from ? '（' + m0.from + '）' : '') + 'から読んで入れました' });
        if (ok) n += fs.length;
      }
    } catch (e) { /* 読めなくても画面は止めない */ }
    finally { KEYM.busy = false; }
    if (n) { toast('🤖 メールから手がかり（B/L・ブッキング・コンテナ・本船・船会社）を ' + n + ' か所入れました（🤖 の印＝確認待ち・［元に戻す］で消せます）', 'success', 5000); idRerender(); }
    return n;
  }
  async function keysLoad(targets) {
    const c = client(); if (!c || !targets.length) return [];
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    const { data, error } = await slimMailQuery('id,target,kind,body,ai,created_at', cols => c.from('ops_chat').select(cols).in('kind', ['mail', 'sent']).in('target', targets.slice(0, 200)).gte('created_at', since).order('created_at', { ascending: true }).limit(500));   // 引用ぬき（通信量を減らす）
    return error ? [] : (data || []);
  }
  window.opsKeysSync = keysSyncRun;
  window.opsCtnsInMail = ctnsInMail;   // 試験用
  // チャットの［反映する］（未確認の差出人のメールも入れる）
  window.opsAiApplyNow = async function (row) {
    let n = 0; try { n = row.ai && row.ai.fam ? await aiApplyFam(row, true) : await aiApplyRow(row, true); } catch (e) { n = 0; }
    if (n < 0) n = 0.5;
    if (n) { delete AIM.fail[row.id]; toast('🤖 作業カードに入れました', 'success', 3000); renderBand(); renderTab(); }
    else if (!(window.opsAiApplied && window.opsAiApplied(row.target, row.id) === true)) { AIM.fail[row.id] = 'err'; toast('作業カードへ入れられませんでした。少し待ってからもう一度お試しください', 'error', 5000); }
    return n;
  };
  // そのメールを、もう案件に入れたか（チャットの表示用）
  // 返り値：true＝入れた／false＝まだ（入れている途中）／'lock'＝ほかの人が編集中で入れられない／'err'＝入れられなかった／
  //   'none'＝入れる先が無い（受注前の見積・作業カードが無い・一覧をまだ読んでいない）
  // ⚠ そのメールの日付のうち、おかしな日付として候補にとどめたものの数（チャットの表示に・2026-12）
  window.opsAiOdd = function (target, chatId) {
    const t = aiTargetOf(target); if (!t) return 0;
    const st = isOpenTarget(t) ? _cur.st : t.kind === 'q' ? savedOf(t.r) : (t.shipId ? ((t.j.data.ships || []).find(x => x.id === t.shipId) || {}).st : t.j.data.st);
    const sts = [st].concat(t.kind === 'j' && !t.shipId ? famMembers(t.j).map(m => m.data.st) : []);
    let n = 0; sts.forEach(x => { if (x && Array.isArray(x.dl)) n += x.dl.filter(d => d && d.aic && d.aic.why && d.aic.c === chatId).length; });
    return n;
  };
  window.opsAiApplied = function (target, chatId) {
    const t = aiTargetOf(target); if (!t) return (rowsAll().length || JOBS.list.length) ? 'none' : false;
    const st = isOpenTarget(t) ? _cur.st : t.kind === 'q' ? savedOf(t.r) : (t.shipId ? ((t.j.data.ships || []).find(x => x.id === t.shipId) || {}).st : t.j.data.st);
    if (st && Array.isArray(st.mx) && st.mx.includes(chatId)) return true;
    // 📦 分納：どれかの分納に入れていれば「入れた」
    if (t.kind === 'j' && !t.shipId && famMembers(t.j).some(m => Array.isArray(m.data.st.mx) && m.data.st.mx.some(x => x === chatId || String(x).indexOf(chatId + '~') === 0))) return true;
    // まとめる前に、元の分納（いまはしまってある）に入れたメール
    if (t.kind === 'j' && !t.shipId && famSources(t.j).some(s => s.data && s.data.st && Array.isArray(s.data.st.mx) && s.data.st.mx.some(x => x === chatId || String(x).indexOf(chatId + '~') === 0))) return true;
    return AIM.busy ? false : (AIM.fail[chatId] || false);
  };

  // 📞 電話メモの「次にやること」を作業カードにする（2026-12・js/quote/ops-call.js から）
  //   opsStepTargetOk(target)＝入れる先があるか（受注した見積・進行）。opsAddStepTo(target, {l, due, who, ph})＝作業を 1 つ足して保存（成功で作業 id）
  //   開いているチェックリストはその場で、ほかは保存されている内容に足す（aiApplyRow と同じ流れ）。ほかの人が編集中の見積には入れない
  window.opsStepTargetOk = function (target) {
    const t = aiTargetOf(target); if (!t) return false;
    if (!(typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn())) return false;
    if (t.kind === 'q' && !isOpenTarget(t) && typeof window.cloudIsLockedByOther === 'function' && window.cloudIsLockedByOther(t.id)) return false;
    return true;
  };
  window.opsAddStepTo = async function (target, o) {
    const l = String((o && o.l) || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!l) return '';
    const mk = () => { const y = { id: newId(), l, d: false, at: '', by: '', due: /^\d{4}-\d{2}-\d{2}$/.test(o.due || '') ? o.due : '' }; if (o.who) y.who = String(o.who); if (o.ph) y.ph = String(o.ph).slice(0, 80); return y; };
    let id = '';
    const ok = await stEdit(target, st => { const y = mk(); st.s.push(y); id = y.id; return true; }, '📞 業務：電話メモから作業「' + l + '」を追加');
    return ok ? id : '';
  };
  // 案件の作業カード（st）を 1 回だけ書き換えて保存する（開いているチェックリストはその場で・ほかは保存されている内容に）。
  //   fn(st) が false を返したら保存しない。返り値＝保存できたか
  async function stEdit(target, fn, msg) {
    const t = aiTargetOf(target); if (!t) return false;
    if (isOpenTarget(t)) {
      if (readOnly()) return false;
      if (fn(_cur.st) === false) return false;
      return (await commit(msg)) !== false;
    }
    if (t.kind === 'q') {
      if (typeof window.cloudIsLockedByOther === 'function' && window.cloudIsLockedByOther(t.id)) return false;
      const st0 = stateOf(t.r); if (!st0 || !Array.isArray(st0.s)) return false;
      const st = ensureDl(JSON.parse(JSON.stringify(st0)));
      if (fn(st) === false) return false;
      sortSteps(st);
      return !!(await save(t.id, st, msg));
    }
    const d = jobData(t.j), sh = t.shipId ? (d.ships || []).find(x => x.id === t.shipId) : null;
    const st = t.shipId ? (sh && sh.st) : d.st; if (!st || !Array.isArray(st.s)) return false;
    if (fn(st) === false) return false;
    sortSteps(st);
    return !!(await saveJob(t.id, { data: d }));
  }
  // 💡 メールの頼みごとから作った新しい作業の候補（2026-12・ユーザーの選択「候補を出して人が足す」）
  //   受け口 ops-mail-in が ai.tsk＝[{l, nx?, due?, dn?, q}] を書く。チャットの［＋ 作業に足す］で作業カードへ（自動では入れない）。
  //   足した作業には x.ml＝{c:チャットの行 id, i:何番目, q:根拠, f:差出人, at, s:件名, dn:期限の言い方}（札「✉ メールから」）。
  //   続けてすること（nx）も足すときは、続きの作業を「足した作業のあと」（x.pre）につなぐ。［いらない］は st.tx に覚える（チームで同じ）
  const TX_MAX = 300;
  const mtKey = (c, i) => String(c) + '#' + i;
  function mailTaskSt(target) {
    const t = aiTargetOf(target); if (!t) return null;
    return isOpenTarget(t) ? _cur.st : t.kind === 'q' ? stateOf(t.r) : (t.shipId ? ((t.j.data.ships || []).find(x => x.id === t.shipId) || {}).st : t.j.data.st);
  }
  const normLbl = v => String(v || '').replace(/^【(往路|復路)】/, '').replace(/[\s　・、。「」（）()]/g, '').toLowerCase();
  // 返り値：'added'＝足した（{st:'added', id, l}）／'dropped'＝いらないにした／'have'＝同じ名前の作業がもうある／'none'＝作業カードが無い／''＝まだ
  window.opsMailTaskState = function (target, chatId, i, l) {
    const st = mailTaskSt(target);
    if (!st || !Array.isArray(st.s)) return { st: rowsAll().length || JOBS.list.length ? 'none' : 'wait' };
    const k = mtKey(chatId, i), x = st.s.find(e => e && e.ml && mtKey(e.ml.c, e.ml.i) === k);
    if (x) return { st: 'added', id: x.id, l: x.l, d: !!x.d };
    if (Array.isArray(st.tx) && st.tx.includes(k)) return { st: 'dropped' };
    const n = normLbl(l); if (n && st.s.some(e => e && normLbl(e.l) === n)) return { st: 'have' };
    return { st: '' };
  };
  // row＝{ id, target, name, from, subject, created_at, mailAt }、it＝ai.tsk の 1 つ、withNext＝続けてすることも足すか
  window.opsMailTaskAdd = async function (row, i, it, withNext) {
    const l = String((it && it.l) || '').replace(/\s+/g, ' ').trim().slice(0, 60), nx = withNext ? String((it && it.nx) || '').replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    if (!row || !row.id || !l) return false;
    const src = { c: row.id, i, q: String(it.q || '').slice(0, 120), f: String(row.name || row.from || '').slice(0, 60), at: row.mailAt || row.created_at || '', s: String(row.subject || '').slice(0, 80) };
    if (it.dn) src.dn = String(it.dn).slice(0, 30);
    const due = /^\d{4}-\d{2}-\d{2}$/.test(it.due || '') ? it.due : '';
    const ok = await stEdit(row.target, st => {
      const k = mtKey(row.id, i);
      if (st.s.some(e => e && e.ml && mtKey(e.ml.c, e.ml.i) === k)) return false;   // ほかの人がもう足した
      const y = { id: newId(), l, d: false, at: '', by: '', due, ml: src };
      st.s.push(y);
      if (nx) st.s.push({ id: newId(), l: nx, d: false, at: '', by: '', due: '', pre: [y.id], ml: Object.assign({}, src, { nx: 1 }) });
      if (Array.isArray(st.tx)) st.tx = st.tx.filter(v => v !== k);
      return true;
    }, '✉ 業務：メール' + (src.f ? '（' + src.f + '）' : '') + 'の頼みごとから作業「' + l + '」' + (nx ? 'と続きの「' + nx + '」' : '') + 'を追加');
    if (ok) { renderBand(); renderTab(); }
    return ok;
  };
  window.opsMailTaskDrop = async function (row, i, undo) {
    if (!row || !row.id) return false;
    const k = mtKey(row.id, i);
    return stEdit(row.target, st => {
      const tx = Array.isArray(st.tx) ? st.tx : [];
      if (undo) { if (!tx.includes(k)) return false; st.tx = tx.filter(v => v !== k); return true; }
      if (tx.includes(k)) return false;
      st.tx = tx.concat(k).slice(-TX_MAX); return true;
    }, '');
  };

  // 📝 まとめから作業カードへ（2026-12・ユーザーの選択「チャットの中のまとめタブ＋両方の書き方」・js/quote/ops-mail.js の［＋ 作業カードへ］）
  //   ①新しい作業として足す＝作業に x.sm＝{t:まとめの文, k:'done'|'wait'|'next', at:まとめの時刻}（札「📝 まとめから」）
  //   ②いまある作業の記録（やりとり＝ops_notes）に書く＝本文の頭に SUM_NOTE。AI は呼ばない・新しい読み込みもしない（作業名が近いかはこの端末で比べる）
  const SUM_NOTE = '📝 まとめから';
  const sumNoteText = b => { const m = String(b || '').match(/^📝 まとめから(?:（[^）]*）)?：([\s\S]*)$/); return m ? m[1] : null; };
  // 作業カードがあるか・書けるか・作業の一覧（済んでいないものを先に）
  window.opsSumCard = function (target) {
    const st = mailTaskSt(target);
    if (!st || !Array.isArray(st.s)) return { ok: false, why: rowsAll().length || JOBS.list.length ? 'none' : 'wait' };
    const can = window.opsStepTargetOk(target);
    const steps = st.s.filter(x => x && x.id && x.l).map(x => ({ id: x.id, l: stripLeg(x.l), d: !!x.d }));
    return { ok: can, why: can ? '' : 'lock', steps: steps.filter(x => !x.d).concat(steps.filter(x => x.d)) };
  };
  // まとめの 1 行が、もう作業・記録になっているか：'added'＝まとめから足した／'noted'＝記録に書いた／'have'＝同じ名前の作業がある／''＝まだ
  window.opsSumItemState = function (target, text) {
    const st = mailTaskSt(target), n = normLbl(text); if (!n || !st || !Array.isArray(st.s)) return { st: '' };
    const a = st.s.find(e => e && e.sm && normLbl(e.sm.t) === n);
    if (a) return { st: 'added', id: a.id, l: stripLeg(a.l), d: !!a.d };
    if (NOTES.target === target) {
      const nt = NOTES.list.find(x => normLbl(sumNoteText(x.body)) === n);
      if (nt) { const y = st.s.find(e => e && e.id === nt.step_id); return { st: 'noted', id: nt.step_id, l: y ? stripLeg(y.l) : '' }; }
    }
    const h = st.s.find(e => e && normLbl(e.l) === n);
    return h ? { st: 'have', id: h.id, l: stripLeg(h.l), d: !!h.d } : { st: '' };
  };
  // ①新しい作業として足す。o＝{t, k, at, due}。返り値＝足した作業の id（足せなかったら ''）
  window.opsSumTaskAdd = async function (target, o) {
    const t = String((o && o.t) || '').replace(/\s+/g, ' ').trim(), l = t.slice(0, 60);
    if (!l || !window.opsStepTargetOk(target)) return '';
    const n = normLbl(l), due = /^\d{4}-\d{2}-\d{2}$/.test(o.due || '') ? o.due : '';
    let id = '';
    const ok = await stEdit(target, st => {
      if (st.s.some(e => e && e.sm && normLbl(e.sm.t) === n)) return false;   // ほかの人がもう足した
      const y = { id: newId(), l, d: false, at: '', by: '', due, sm: { t: t.slice(0, 120), k: ['done', 'wait', 'next'].includes(o.k) ? o.k : 'next', at: String(o.at || '').slice(0, 30) } };
      st.s.push(y); id = y.id; return true;
    }, '📝 業務：まとめから作業「' + l + '」を追加');
    if (ok) { renderBand(); renderTab(); }
    return ok ? id : '';
  };
  // ②いまある作業の記録（やりとり）に書く。返り値＝書けたか
  window.opsSumNoteAdd = async function (target, stepId, o) {
    const c = client(), st = mailTaskSt(target), t = String((o && o.t) || '').replace(/\s+/g, ' ').trim();
    if (!c || !t || !st || !Array.isArray(st.s) || !st.s.some(e => e && e.id === stepId) || !window.opsStepTargetOk(target)) return false;
    const lb = { done: '決まったこと', wait: '待っていること', next: '次にやること' }[o.k] || '';
    const body = SUM_NOTE + (lb ? '（' + lb + '）' : '') + '：' + t.slice(0, 300);
    const { data, error } = await c.from('ops_notes').insert({ target, step_id: stepId, body }).select('id,step_id,body,created_by,created_at');
    if (error) { if (isMissingRel(error)) NOTES.missing = true; toast('⚠️ 記録に書けませんでした：' + (error.message || error.code), 'warn', 5000); return false; }
    if (NOTES.target === target) { NOTES.list.push((data && data[0]) || { id: 'tmp' + Date.now(), step_id: stepId, body, created_by: me(), created_at: new Date().toISOString() }); if (_cur) render(); }
    return true;
  };

  // 一覧が描き直されるたび（cloud.js → dtRefresh）に、帯とタブを更新する
  // 見積から受注→進行へ進み、進行が最後まで済んだ案件＝「完了」（2026-11）
  //   保存上のステータスは「受注」のまま（統計の受注率・サイバーポートの自動確認・基幹 REF# の表示が「受注」を見ているため）、画面にだけ「完了」として出す。
  //   判定：受注の案件で、①紐づけた進行（ops_jobs）が「完了」になっている（スポットはチェックリストがすべて済みでも可）、または
  //   ②紐づけた進行が無く、案件のチェックリスト（qf-ops）を始めていて、すべて済み。
  function caseComplete(r) {
    if (!r || statusOf(r) !== '受注') return false;
    if (isWonPast(r)) return true;   // 📜 過去の受注は終わった仕事
    const j = JOBS.list.find(x => x.preset_id && x.preset_id === r.id);
    if (j) return j.status === 'done' || (j.kind === 'spot' && !!(j.data.st && summary(j.data.st).all));
    const sv = savedOf(r);
    return !!sv && summary(sv).all;
  }
  // 完了の顔ぶれが変わったら（チェックを入れた・進行を読み込んだ）、ダッシュボードのカードを描き直してスタンプを付け外しする
  let _doneSig = null;
  function syncDoneCards() {
    let sig = '';
    try { sig = rowsAll().filter(caseComplete).map(r => r.id).sort().join(','); } catch (e) { return; }
    if (_doneSig !== null && sig !== _doneSig) { _doneSig = sig; if (typeof window.cloudRerenderDash === 'function') window.cloudRerenderDash(); return; }
    _doneSig = sig;
  }
  function refreshAll() { syncDoneCards(); renderBand(); renderTab(); autoSync(); aiSync(); if ($('ojModal') && !$('ojModal').hidden) renderJob(); try { document.dispatchEvent(new CustomEvent('ops:changed')); } catch (e) {} }
  function hook() {
    const orig = window.dtRefresh;
    window.dtRefresh = function () { const r = orig ? orig.apply(this, arguments) : undefined; setTimeout(refreshAll, 0); if (!JOBS.loaded) setTimeout(() => loadJobs(), 0); return r; };
  }
  hook();
  document.addEventListener('DOMContentLoaded', () => {
    hookSave();
    const lw = $('qpdListWrap');
    if (lw && 'MutationObserver' in window) {
      let t = 0; new MutationObserver(() => { clearTimeout(t); t = setTimeout(refreshAll, 50); }).observe(lw, { childList: true });
    }
  });
  setTimeout(hookSave, 0);


  // 🤖 お知らせから読み取った締め切りを、開いているチェックリストへ入れる（js/cal-ai.js から）
  //  items＝[{dl:種類のキー, name, date:'YYYY-MM-DD', note, g:0|1}]。同じ種類・同じ往路／復路の締め切りがあれば日付を入れ替え、無ければ足す
  window.opsDlContext = function () {
    if (!_cur || !$('opmModal') || $('opmModal').hidden) return null;
    return { two: String(_cur.st.tpl || '').split('+').length > 1, ro: readOnly(), types: Object.keys(DL_TYPES).map(k => [k, DL_TYPES[k][0]]), title: ($('opmSub') || {}).textContent || '' };
  };
  window.opsApplyDeadlines = function (items) {
    if (!_cur || readOnly()) return 0;
    const st = ensureDl(_cur.st), at = new Date().toISOString(); let n = 0;
    (items || []).forEach(it => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(it.date || '')) return;
      const k = DL_TYPES[it.dl] ? it.dl : 'free', g = it.g ? 1 : 0;
      let x = k === 'free' ? null : st.dl.find(d => d.k === k && (d.g || 0) === g);
      if (!x) { x = { id: 'd' + newId().slice(1), k, l: k === 'free' ? String(it.name || '').slice(0, 40) : '', d: '', note: '', g }; st.dl.push(x); }
      x.d = it.date; x.dAt = at; delete x.cx;
      if (it.note && !x.note) x.note = String(it.note).slice(0, 80);
      st.s.forEach(s2 => { if (s2.dk === x.id) { s2.due = x.d; s2.dueAt = at; } });
      n++;
    });
    if (n) { _cur.dlOpen = true; _cur.open = ''; commit('🤖 業務：お知らせからチェックポイントを ' + n + ' 件入れました'); }
    return n;
  };
  // ================================================================
  // 📘 作業手順書（Design 60・段階 3）：同じひな形（＋お客様）の過去の記録とチーム共有のやり方から作る・社内用
  // ================================================================
  const MAN = { tpl: '', cust: '', sv: '', inc: { all: true, c: true, s: true, irr: true }, open: false };
  const custKey = v => normName(canonName('customer', v));
  const gkey = (l, scope, name, kind) => {
    const b = guideKey(l); if (!b) return '';
    const sfx = kind ? '#' + kind : '';
    if (scope === 'all') return (sfx ? b.slice(0, 110) : b) + sfx;
    const n = normName(name); if (!n) return '';
    return b.slice(0, 70) + '|' + scope + ':' + n.slice(0, 40) + sfx;
  };
  // 同じひな形（＋お客様）のチェックリストを集める（見積の案件・スポット・レギュラーの便）
  function manualSources(tpl, cust) {
    const out = [], ck = cust ? custKey(cust) : '';
    const okC = c => !ck || custKey(c) === ck;
    rowsAll().forEach(r => { const st = savedOf(r); if (st && st.tpl === tpl && okC(r.customer)) out.push({ st, cust: r.customer || '', at: r.updated_at || '' }); });
    (JOBS.list || []).forEach(j => {
      if (!okC(j.customer)) return;
      const add = st => { if (st && st.tpl === tpl && Array.isArray(st.s)) out.push({ st, cust: j.customer || '', at: j.updated_at || '' }); };
      add(j.data && j.data.st); ((j.data && j.data.ships) || []).forEach(sh => add(sh.st));
    });
    return out;
  }
  const atDay = iso => { const d = new Date(iso); return isNaN(d.getTime()) ? '' : d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const stepKey = l => legOf(l) + '|' + guideKey(l);
  function manualBuild() {
    const tpl = MAN.tpl, cust = MAN.cust, srcs = manualSources(tpl, cust);
    const base = { tpl, s: [] };
    tpl.split('+').forEach((k, i, a) => (TPL[k] ? TPL[k].s : []).forEach(l => base.s.push({ l: (a.length > 1 ? (i ? '【復路】' : '【往路】') : '') + l })));
    const order = base.s.map(x => x.l), seen = new Set(order.map(stepKey)), extra = new Map();
    srcs.forEach(o => o.st.s.forEach(x => { if (x.k === 'irr') return; const k = stepKey(x.l); if (seen.has(k)) return; const e = extra.get(k) || { l: x.l, n: 0 }; e.n++; extra.set(k, e); }));
    const cur = _cur && _cur.st && _cur.st.tpl === tpl ? _cur.st : null;
    if (cur) cur.s.forEach(x => { if (x.k === 'irr') return; const k = stepKey(x.l); if (!seen.has(k)) { seen.add(k); order.push(x.l); } });
    extra.forEach((e, k) => { if (!seen.has(k) && e.n >= 2) { seen.add(k); order.push(e.l); } });
    const steps = order.map((l, idx) => {
      const k = stepKey(l), inst = [];
      srcs.forEach(o => o.st.s.forEach(x => { if (stepKey(x.l) === k && x.k !== 'irr') inst.push({ x, st: o.st, cust: o.cust }); }));
      // だれ：種類の多いほう
      const cnt = { self: 0, c: 0, s: 0 }, svs = new Map();
      inst.forEach(o => { const kd = o.x.k || ''; if (kd === 'extc') cnt.c++; else if (kd === 'exts') { cnt.s++; if (o.x.sv) svs.set(o.x.sv, (svs.get(o.x.sv) || 0) + 1); } else cnt.self++; });
      const svTop = [...svs.entries()].sort((a, b) => b[1] - a[1])[0];
      const who = cnt.c > cnt.self && cnt.c >= cnt.s ? 'お客様' + (cust ? '（' + cust + '）' : '') : cnt.s > cnt.self ? 'サブコン' + (svTop ? '（' + svTop[0] + '）' : '') : '自分';
      const whoK = /^お客様/.test(who) ? 'c' : /^サブコン/.test(who) ? 's' : '';
      // いつ：済みにした日 − つないだ締め切りの日（締め切りの種類ごと・いちばん多い種類で）
      const byDl = new Map();
      inst.forEach(o => {
        if (!o.x.d || !o.x.at || !o.x.dk) return;
        const dl = dlOf(o.st).find(d => d.id === o.x.dk); if (!dl || !dl.d) return;
        const lb = stripLeg(dlLabel(o.st, dl)), dd = atDay(o.x.at); if (!dd) return;
        const a = byDl.get(lb) || []; a.push(daysBetween(dl.d, dd)); byDl.set(lb, a);
      });
      const top = [...byDl.entries()].sort((a, b) => b[1].length - a[1].length)[0];
      let when = null;
      if (top) {
        const v = top[1], avg = Math.round(v.reduce((a, b) => a + b, 0) / v.length), mn = Math.min(...v), mx = Math.max(...v);
        const rel = n => n === 0 ? '当日' : n < 0 ? -n + ' 日前' : n + ' 日後';
        when = { dl: top[0], n: v.length, avg, short: top[0] + ' ' + (avg === 0 ? '当日' : (avg > 0 ? '+' : '−') + Math.abs(avg) + '日'),
          text: v.length >= 3 ? top[0] + 'の ' + rel(avg) + '（目安・' + v.length + ' 件の平均。早い ' + rel(mn) + '／遅い ' + rel(mx) + '）' : '目安なし（' + v.length + ' 件）' };
        if (v.length < 3) when.short = '';
      }
      // 前の作業：今の案件か、最初に見つかった記録のつなぎ
      const cx = cur && cur.s.find(x => stepKey(x.l) === k);
      const refs = (cx ? [{ x: cx, st: cur }] : []).concat(inst);
      const ref = refs.find(o => preSteps(o.st, o.x).length);
      const pre = ref ? preSteps(ref.st, ref.x).map(y => stripLeg(y.l)) : [];
      const svName = MAN.sv || (svTop ? svTop[0] : '');
      const how = [];
      [['', '手順'], ['p', '使うページ'], ['n', '注意点']].forEach(kd => [['all', ''], ['c', cust], ['s', svName]].forEach(sc => {
        if (!MAN.inc[sc[0]] || (sc[0] !== 'all' && !sc[1])) return;
        const key = gkey(l, sc[0], sc[0] === 'c' ? canonName('customer', sc[1]) : sc[0] === 's' ? canonName('sv', sc[1]) : '', kd[0]);
        const g = key && GUIDE.map.get(key); if (g && g.body) how.push({ kind: kd[0], scope: sc[0], name: sc[1], body: g.body });
      }));
      [['all', ''], ['c', cust], ['s', svName]].forEach(sc => {
        if (!MAN.inc[sc[0]] || (sc[0] !== 'all' && !sc[1])) return;
        const key = gkey(l, sc[0], sc[0] === 'c' ? canonName('customer', sc[1]) : sc[0] === 's' ? canonName('sv', sc[1]) : '', 'f');
        const fl = key ? samplesAt('g:' + key) : []; if (fl.length) how.push({ kind: 'f', scope: sc[0], name: sc[1], files: fl });
      });
      return { no: idx + 1, l, who, whoK, when, pre, how, n: inst.length };
    });
    // よくあるイレギュラー：同じ単位の記録のイレギュラーの作業を名前でまとめ、多い順に
    const irr = new Map();
    srcs.forEach(o => o.st.s.forEach(x => { if (x.k !== 'irr') return; const k = guideKey(x.l); const e = irr.get(k) || { l: stripLeg(x.l), n: 0, ir: [] }; e.n++; if (x.ir && e.ir.indexOf(x.ir) < 0) e.ir.push(x.ir); irr.set(k, e); }));
    const irrs = [...irr.values()].sort((a, b) => b.n - a.n).slice(0, 5);
    const ats = srcs.map(o => o.at).filter(Boolean).sort();
    return { tpl, cust, srcs, steps, irrs, from: ats[0] || '', to: ats[ats.length - 1] || '' };
  }
  const ym = iso => { const d = new Date(iso); return isNaN(d.getTime()) ? '' : d.getFullYear() + '/' + (d.getMonth() + 1); };
  function manualPaperHtml(m) {
    const title = (tplName({ tpl: m.tpl }) || '一般') + (m.cust ? ' ・ ' + m.cust : '');
    const n = m.srcs.length, today = todayStr();
    const tag = (sc, nm) => sc === 'all' ? '<span class="omn-tag is-all">チーム共通</span>' : sc === 'c' ? '<span class="omn-tag is-c">' + esc(nm) + 'だけ</span>' : '<span class="omn-tag is-s">' + esc(nm) + 'だけ</span>';
    let h = '<div class="omn-paper"><p class="omn-int">社内用 ・ お客様には出さない</p><h2 class="omn-title">📘 作業手順書：' + esc(title) + '</h2>' +
      '<p class="omn-meta">' + today.replace(/-/g, '/') + ' 作成 ・ 作業 ' + m.steps.length + ' つ ・ ' + (n ? esc((m.cust || '全お客様') + 'の' + (tplName({ tpl: m.tpl }) || '') + ' ' + n + ' 件の記録から') : 'まだ記録がありません（ひな形とチーム共有のやり方から作りました）') + '</p>';
    h += '<section class="omn-flow"><h3>流れ（基準のチェックポイントからの日数）</h3><ol>' + m.steps.map(s => '<li><span class="omn-fl-when">' + esc(s.when && s.when.short || '') + '</span><span class="omn-no">' + s.no + '</span><b>' + esc(s.l) + '</b><span class="omn-fl-who">' + esc(s.who) + '</span></li>').join('') + '</ol></section>';
    m.steps.forEach(s => {
      h += '<section class="omn-step"><h3><span class="omn-no">' + s.no + '</span>' + esc(s.l) + '<span class="omn-who is-' + (s.whoK || 'self') + '">' + esc(s.who) + '</span></h3><dl class="omn-kv">' +
        '<dt>いつ</dt><dd>' + (s.when ? '<b>' + esc(s.when.text) + '</b>' : '<span class="omn-muted">目安なし（済みにした記録がまだありません）</span>') + '</dd>' +
        (s.pre.length ? '<dt>前の作業</dt><dd>' + esc(s.pre.join('、')) + '</dd>' : '') + '</dl>';
      const pages = s.how.filter(x => x.kind === 'p'), steps = s.how.filter(x => x.kind === ''), notes = s.how.filter(x => x.kind === 'n'), smp = s.how.filter(x => x.kind === 'f');
      if (pages.length) h += '<div class="omn-row"><span class="omn-l">使うページ</span><div>' + pages.map(p => tag(p.scope, p.name) + ' ' + pageItems(p.body).map(q => '<a href="' + esc(q.u) + '" target="_blank" rel="noopener noreferrer">' + esc(q.t) + '</a>').join(' ・ ')).join('<br>') + '</div></div>';
      steps.forEach(x => { h += '<div class="omn-guide">' + tag(x.scope, x.name) + '<div class="omn-gb">' + linkify(x.body) + '</div></div>'; });
      notes.forEach(x => { h += '<div class="omn-note">' + tag(x.scope, x.name) + ' ' + linkify(x.body) + '</div>'; });
      if (smp.length) h += '<div class="omn-row"><span class="omn-l">書類の見本</span><div>' + smp.map(x => tag(x.scope, x.name) + ' ' + x.files.map(f => '<button type="button" class="omn-file" data-omn="fopen" data-id="' + esc(f.id) + '">📎 ' + esc(f.file_name) + '</button>').join(' ・ ')).join('<br>') + '</div></div>';
      if (!s.how.length) h += '<p class="omn-muted omn-nohow">やり方はまだ書かれていません（作業カードの「📖 この作業のやり方」に書くと、ここに出ます）。</p>';
      h += '</section>';
    });
    if (MAN.inc.irr && m.irrs.length) h += '<section class="omn-irr"><h3>⚠ よくあるイレギュラー</h3><ul>' + m.irrs.map(e => '<li><b>' + esc(e.l) + '</b>（' + n + ' 件中 ' + e.n + ' 件）' + (e.ir.length ? '：' + esc(e.ir.slice(0, 2).join(' ／ ')) : '') + '</li>').join('') + '</ul></section>';
    return h + '<p class="omn-foot">社内用 ・ ' + today.replace(/-/g, '/') + ' 作成</p></div>';
  }
  function ensureManual() {
    if ($('opsManual')) return;
    const ov = document.createElement('div');
    ov.id = 'opsManual'; ov.className = 'omn-overlay'; ov.hidden = true;
    ov.innerHTML = '<div class="omn-box" role="dialog" aria-modal="true" aria-label="作業手順書"><aside class="omn-side" id="omnSide"></aside><div class="omn-main" id="omnMain"></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', e => {
      if (e.target === ov) return manualClose();
      const b = e.target.closest && e.target.closest('[data-omn]'); if (!b) return;
      const a = b.dataset.omn;
      if (a === 'close') manualClose();
      else if (a === 'print') manualPrint();
      else if (a === 'nocust') { MAN.cust = ''; manualRender(); }
      else if (a === 'nosv') { MAN.sv = ''; manualRender(); }
      else if (a === 'fopen') openFile(b.dataset.id, false);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !ov.hidden && !document.querySelector('.confirm-overlay')) { e.stopPropagation(); e.__opsHandled = true; manualClose(); } }, true);
    ov.addEventListener('change', e => {
      const t = e.target;
      if (t.id === 'omnTpl') { MAN.tpl = t.value; manualRender(); }
      else if (t.id === 'omnCust') { MAN.cust = t.value.trim(); manualRender(); }
      else if (t.id === 'omnSv') { MAN.sv = t.value.trim(); manualRender(); }
      else if (t.matches('[data-inc]')) { MAN.inc[t.dataset.inc] = t.checked; manualRender(); }
    });
  }
  function manualRender() {
    if (!$('opsManual')) return;
    const m = manualBuild();
    const tpls = new Set(Object.keys(TPL)); rowsAll().forEach(r => { const st = savedOf(r); if (st && st.tpl) tpls.add(st.tpl); }); if (MAN.tpl) tpls.add(MAN.tpl);
    const custs = new Set(); rowsAll().forEach(r => { const st = savedOf(r); if (st && st.tpl === MAN.tpl && r.customer) custs.add(r.customer); });
    const svs = new Set(); try { (typeof window.statsGetMasters === 'function' ? window.statsGetMasters() : []).filter(x => x.field === 'sv').forEach(x => svs.add(x.value)); } catch (e) {}
    m.srcs.forEach(o => o.st.s.forEach(x => { if (x.sv) svs.add(x.sv); }));
    const chk = (k, lb) => '<label class="omn-chk"><input type="checkbox" data-inc="' + k + '"' + (MAN.inc[k] ? ' checked' : '') + '> ' + lb + '</label>';
    $('omnSide').innerHTML = '<h4>手順書の単位</h4>' +
      '<label class="omn-f"><span>ひな形</span><select id="omnTpl">' + [...tpls].map(k => '<option value="' + esc(k) + '"' + (k === MAN.tpl ? ' selected' : '') + '>' + esc(tplName({ tpl: k }) || k) + '</option>').join('') + '</select></label>' +
      '<label class="omn-f"><span>お客様</span><span class="omn-in"><input type="text" id="omnCust" list="omnCustList" value="' + esc(MAN.cust) + '" placeholder="（全お客様）">' + (MAN.cust ? '<button type="button" class="omn-x" data-omn="nocust" aria-label="お客様を外す">✕</button>' : '') + '</span>' +
      '<datalist id="omnCustList">' + [...custs].map(c => '<option value="' + esc(c) + '"></option>').join('') + '</datalist></label>' +
      '<label class="omn-f"><span>サブコンで絞る</span><span class="omn-in"><input type="text" id="omnSv" list="omnSvList" value="' + esc(MAN.sv) + '" placeholder="（作業ごとの相手）">' + (MAN.sv ? '<button type="button" class="omn-x" data-omn="nosv" aria-label="サブコンを外す">✕</button>' : '') + '</span>' +
      '<datalist id="omnSvList">' + [...svs].map(c => '<option value="' + esc(c) + '"></option>').join('') + '</datalist></label>' +
      '<h4>載せるもの</h4>' + chk('all', 'チーム共通') + chk('c', (MAN.cust || 'お客様') + 'だけ') + chk('s', 'サブコンだけ') + chk('irr', 'よくあるイレギュラー') +
      '<h4>元にした記録</h4><p class="omn-src">' + (m.srcs.length ? esc((MAN.cust || '全お客様') + 'の ' + m.srcs.length + ' 件') + (m.from ? '<br><small>' + ym(m.from) + '〜' + ym(m.to) + '</small>' : '') : 'まだありません') + '</p>' +
      '<button type="button" class="opm-btn opm-btn-pri omn-print" data-omn="print">🖨️ 印刷・PDF</button>' +
      '<button type="button" class="opm-btn omn-close" data-omn="close">✕ 閉じる</button>';
    $('omnMain').innerHTML = manualPaperHtml(m);
  }
  function manualOpen(opt) {
    opt = opt || {};
    ensureManual(); loadGuides(); loadSamples();
    if (!JOBS.loaded && !JOBS.loading) { try { Promise.resolve(loadJobs()).then(() => { if ($('opsManual') && !$('opsManual').hidden) manualRender(); }); } catch (e) {} }
    MAN.tpl = opt.tpl || (_cur && _cur.st && _cur.st.tpl) || MAN.tpl || 'exp-fcl';
    MAN.cust = opt.cust !== undefined ? opt.cust : (_cur ? curCustomer() : '');
    MAN.sv = '';
    manualRender();
    $('opsManual').hidden = false; document.body.classList.add('omn-on');
    const f = $('opsManual').querySelector('#omnTpl'); if (f) f.focus();
  }
  function manualClose() { const m = $('opsManual'); if (m) m.hidden = true; document.body.classList.remove('omn-on'); }
  function manualPrint() {
    const t = document.title; document.title = '作業手順書_' + (tplName({ tpl: MAN.tpl }) || '') + (MAN.cust ? '_' + MAN.cust : '');
    document.body.classList.add('omn-printing');
    const done = () => { document.body.classList.remove('omn-printing'); document.title = t; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    try { window.print(); } catch (e) {} setTimeout(done, 1500);
  }
  window.opsManualOpen = manualOpen;
  window.opsManualData = () => manualBuild();
  window.opsCardHtml = opsCardHtml;
  window.opsCaseComplete = caseComplete;
  // ---------- 🚢 スケジュール遵守率の元データ（2026-12・統計の「🚢 船会社の遵守率」＝js/quote/ops-sched-rel.js が集計・表示） ----------
  //   1 件＝1 つの案件（進行・便）の往路／復路の ETD または ETA。航空・国内は数えない。
  //   オリジナル：作業カードの x.o（推定 oq でないもの）→ 無ければ 🕘 変更履歴（ops_change_log・2026-12-14 から）のいちばん古い記録の「前の日付」
  //     （前が未定なら「後の日付」）。どちらも無い（推定だけ）ものは数えない。
  //   実際の日：COLINS の実績（ATD・ATA）→ 無ければ、つないだ作業が済み（または締め切りを済み）なら最後の予定日。どちらも無ければ「まだ」。
  const SCHED = { log: null, at: 0 };
  async function schedLog(force) {
    if (SCHED.log && !force && Date.now() - SCHED.at < 5 * 60000) return SCHED.log;
    const c = client(); if (!c || HIST.missing) return SCHED.log || [];
    try {
      const { data, error } = await c.from('ops_change_log').select('target,item,v_from,v_to,created_at').ilike('item', '📅%').order('created_at', { ascending: true }).limit(20000);
      if (error) return SCHED.log || [];
      SCHED.log = (data || []).slice().sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || ''))); SCHED.at = Date.now();
    } catch (e) { return SCHED.log || []; }
    return SCHED.log;
  }
  // 変更履歴の「12/21」（年なし）を、記録した日に近い年の YYYY-MM-DD にする
  function mdToYmd(v, refYmd) {
    const m = /^(\d{1,2})\/(\d{1,2})$/.exec(String(v || '').trim()); if (!m) return '';
    const ry = +(String(refYmd || '').slice(0, 4)) || new Date().getFullYear(), ref = refYmd || todayStr();
    let best = '', bd = Infinity;
    [ry - 1, ry, ry + 1].forEach(y => { const d = y + '-' + String(+m[1]).padStart(2, '0') + '-' + String(+m[2]).padStart(2, '0'), n = Math.abs(daysBetween(ref, d)); if (n < bd) { bd = n; best = d; } });
    return best;
  }
  function schedOne(out, byT, target, kind, id, shipId, st, title, ref, dirField) {
    if (!st || !Array.isArray(st.dl)) return;
    const keys = String(st.tpl || 'gen').split('+'), two = keys.length > 1;
    const ts = kind === 'case' ? (rowById(id) ? targetsForCase(rowById(id)) : []) : (jobById(id) ? targetsForJob(jobById(id), shipId) : []);
    // 港（⏱ 輸送日数＝js/quote/ops-transit.js が航路ごとに数える）：進行の積出港・揚げ港 ＞ 見積のルート。復路は逆向き
    let pl = { pol: '', pod: '' };
    try { const r0 = kind === 'case' ? rowById(id) : null, j0 = kind === 'case' ? null : jobById(id); if (r0 || j0) pl = placesOf(r0 ? { src: 'quote', r: r0 } : { src: j0.kind, job: j0 }); } catch (e) {}
    st.dl.forEach(x => {
      if (!x || !ORIG_K.has(x.k)) return;
      const tk = keys[x.g || 0] || '';
      if (/-air$/.test(tk) || tk === 'dom') return;
      const item = ('📅 ' + dlLabel(st, x).slice(0, 40)).slice(0, 60), hist = byT.get(target + '|' + item) || [];
      let orig = '', origSrc = '';
      if (x.o && !x.oq) { orig = x.o; origSrc = 'card'; }
      else if (hist.length) { const e = hist[0], r0 = String(e.created_at || '').slice(0, 10); orig = mdToYmd(e.v_from, r0) || mdToYmd(e.v_to, r0); origSrc = orig ? 'log' : ''; }
      const changes = hist.filter(e => mdToYmd(e.v_from) && mdToYmd(e.v_to)).length;
      let act = dlAct(x, ts, dirField), actSrc = act ? 'colins' : '';
      if (!act && x.d && (x.ok || (st.s || []).some(s => s.dk === x.id && s.d))) { act = x.d; actSrc = 'done'; }
      const n = two ? (x.g || 0) + 1 : 1, kk = idKeys(kind === 'case' ? 'case' : 'job', id, n);
      const cr = trkCarrier(kind === 'case' ? 'case' : 'job', id, kk);
      const dir = legDirs(dirField)[x.g || 0] || (/^exp/.test(tk) ? 'export' : /^imp/.test(tk) ? 'import' : '');
      out.push({ target, kind, id, shipId: shipId || '', title: title || '', ref: ref || '', leg: two ? (x.g ? '復路' : '往路') : '', k: x.k,
        carrier: cr ? (cr.key || crCanon(cr.name) || cr.name) : '', vessel: vsNorm(kk.vs), dir, g: x.g || 0,
        pol: two && x.g ? pl.pod : pl.pol, pod: two && x.g ? pl.pol : pl.pod, orig, origSrc, guess: !!(x.o && x.oq), plan: x.d || '', act, actSrc, changes,
        hist: hist.map(e => ({ from: e.v_from || '', to: e.v_to || '', at: e.created_at || '' })) });
    });
  }
  async function schedRecords(opt) {
    opt = opt || {};
    if (!(typeof window.cloudIsLoggedIn === 'function' && window.cloudIsLoggedIn())) return { ok: false, why: 'login', recs: [] };
    await loadJobs();
    if (!AUTO.loaded && !AUTO.missing) await autoRefreshTargets();
    const log = await schedLog(opt.force), byT = new Map();
    log.forEach(e => { const k = e.target + '|' + e.item; if (!byT.has(k)) byT.set(k, []); byT.get(k).push(e); });
    const out = [];
    rowsAll().forEach(r => { const st = savedOf(r); if (st) schedOne(out, byT, 'q:' + r.id, 'case', r.id, '', st, caseTitle(r), refOf(r), ((r.data && r.data.fields) || {})['cond-direction'] || ''); });
    (JOBS.list || []).forEach(j => {
      const d = j.data || {};
      if (j.kind === 'regular') (d.ships || []).forEach(sh => schedOne(out, byT, 'j:' + j.id + ':' + sh.id, 'job', j.id, sh.id, sh.st, (j.title || '') + ' ' + (sh.label || ''), d.coreId || '', d.dir || ''));
      else schedOne(out, byT, 'j:' + j.id, 'job', j.id, '', d.st, j.title || '', d.coreId || '', d.dir || '');
    });
    return { ok: true, recs: out, histMissing: HIST.missing };
  }
  window.opsSchedRecords = schedRecords;
  window.opsOrigStamp = origStamp;   // 試験用
  window.opsOpen = opsOpen;
  // 📥 メール・メモから追加（js/quote/ops-import.js）が使う窓口
  // 手順書（やり方）の取り込み：作業名で ops_guides に書く（同じ名前の作業すべてに出る）
  async function guideUpsert(key, label, body) {
    const c = client(); if (!c) return { error: { message: 'ログインしていません' } };
    const { data, error } = await c.from('ops_guides').upsert({ key, label, body }, { onConflict: 'key' }).select('key,label,body,updated_by,updated_at');
    if (error) { if (isMissingRel(error)) GUIDE.missing = true; return { error }; }
    GUIDE.map.set(key, (data && data[0]) || { key, label, body, updated_by: me(), updated_at: new Date().toISOString() });
    return { error: null };
  }
  function guideLabel(name, scope, kind, nm) {
    return (stripLeg(name) + (kind === 'p' ? '・使うページ' : kind === 'n' ? '・注意点' : '') + (scope === 'all' ? '' : '（' + (scope === 'c' ? 'お客様' : scope === 'k' ? 'この案件' : 'サブコン') + '：' + nm + '）')).slice(0, 120);
  }
  // いまのチェックリストの案件の管理番号（顧客カルテの「案件」に入れる）
  function curRef() {
    if (!_cur) return '';
    if (_cur.kind === 'job') { const j = jobById(_cur.jobId); if (!j) return ''; const r = j.preset_id ? rowById(j.preset_id) : null; return (j.kind === 'regular' ? jobIds(j, _cur.shipId)[0] : '') || (r && refOf(r)) || (j.data && j.data.coreId) || ''; }
    return refOf(rowById(_cur.id));
  }
  window.opsImportApi = {
    cur: () => _cur, readOnly, render, commit, ensureDl, dlLabel, dlOf, DL_TYPES, DL_STEP, stripLeg, legOf, newId, todayStr, md,
    legs: () => (_cur ? String(_cur.st.tpl || '').split('+').length : 1),
    guideKeyFor, guideScopeName, guideLabel, guideUpsert, loadGuides, svCandidates, curCustomer, curRef,
    guide: key => GUIDE.map.get(key) || null, guideMissing: () => GUIDE.missing, canonName,
  };
  window.opsGoTab = opsGoTab;
  window.__opsTest = { openJobSteps, dlState, blockedBy };   // 試験用（ops-workspace-test.js）：見積なしの進行のチェックリストを直接開く・dlState／blockedBy は ops-timeline-test.js
  // 案件の画面を開く（✉ 新着の一覧の［📂 案件を開く］から）：q:<見積 id>＝見積の入力画面、j:<進行 id>[:<便 id>]＝進行管理タブの進行カード
  window.opsOpenTarget = async function (target) {
    const m = /^(q|j):([^:]+)/.exec(String(target || '')); if (!m) return false;
    if (m[1] === 'q') {
      // 受注して進行中の見積は、進行管理タブを開いてその案件の作業の進み具合へ（2026-12・ユーザー「進行中の案件なら進行管理の画面へ」）。
      //   受注前の見積（見積だけの段階）は今までどおり見積の入力画面
      if (!rowById(m[2]) && typeof window.cloudListPresets === 'function') { try { await window.cloudListPresets(); } catch (e) { /* 見つからなければ見積の画面へ */ } }
      // 見積から作った進行（分納・レギュラー・つないだ進行）があれば、そちらを優先（2026-12・ユーザー「見積と進行がある場合は進行を優先で開いて」）。
      //   いくつもあれば、済んでいないもののうち最初（分納1 から）。全部済んでいれば最初のもの
      if (!JOBS.loaded) { try { await loadJobs(); } catch (e) { /* 読めなければ見積の進み具合で開く */ } }
      const js = splitsOf(m[2]);
      if (js.length) { const j = js.find(x => x.status !== 'done') || js[0]; return window.opsOpenTarget('j:' + j.id); }
      const r = rowById(m[2]);
      if (r && isTarget(r)) {
        if (_cur) close();
        enterOpsTab();   // ほかの画面から来たら、その画面を戻り先に（［‹ 見積に戻る］）
        opsOpen(encodeURIComponent(m[2]));
        return true;
      }
      openQuote(encodeURIComponent(m[2])); return true;
    }
    if (!jobById(m[2])) { try { await loadJobs(true); } catch (e) { /* 下で知らせる */ } }
    if (!jobById(m[2])) { toast('⚠️ 進行が見つかりません（消されたか、見る権限がありません）', 'warn'); return false; }
    if (_cur) close();
    enterOpsTab();
    openJobFromList(encodeURIComponent(m[2]));   // 基本情報は作ったときだけ。あとは作業の進み具合から（⚙ で基本情報）
    return true;
  };
  // ［📂 案件を開く］の行き先が進行管理か（受注して進行中の見積・進行）。ボタンの説明の文に使う
  // 💬 チャットを開く（ops-mail.js open から）：進行管理の案件は、案件の画面の［メール・チャット］タブで開く（Design 63）。引き受けたら true
  window.opsCaseChat = function (target, title, opt) {
    if (opt && opt.tab === 'docs' && !/^(q|j):/.test(String(target || ''))) return false;
    if (!window.opsTargetGoesOps(target)) return false;
    const ct = opt && opt.tab === 'docs' ? 'docs' : '';
    if (_cur && $('opmModal') && !$('opmModal').hidden && curTarget() === target) { enterOpsTab(); _cur.chatTab = ct; _cur.chatForce = true; setTab('mail'); return true; }   // 開いている案件なら、メールのタブで読み直す（今までの「開き直す」と同じ）。
    //   ほかの画面（ホームなど）へ移っても案件は進行管理の画面の裏に開いたまま。そのときは進行管理の画面へ移ってから（2026-12・以前は裏でタブだけ変わり、［チャットで開く］を押しても何も起きなかった）
    _nextTab = 'mail'; _nextChatTab = ct;
    Promise.resolve(window.opsOpenTarget(target)).then(ok => { if (!ok) { _nextTab = ''; _nextChatTab = ''; if (typeof window.opsMailOpen === 'function') window.opsMailOpen(target, title, Object.assign({}, opt || {}, { noCase: true })); } });   // 案件を開けなければ、今までの窓でチャットだけ出す（何も出ないままにしない）
    return true;
  };
  window.opsTargetGoesOps = function (target) {
    const m = /^(q|j):([^:]+)/.exec(String(target || '')); if (!m) return false;
    if (m[1] === 'j') return true;
    const r = rowById(m[2]); return !!(r && isTarget(r)) || splitsOf(m[2]).length > 0;
  };
  // その案件の画面がもう開いているか（案件のチャットの［📂 案件を開く］：開いていれば、チャットを閉じて戻るだけ・2026-12）
  window.opsTargetIsOpen = function (target) {
    const m = /^(q|j):([^:]+)/.exec(String(target || '')); if (!m) return false;
    const opm = $('opmModal'), opmOn = !!(opm && !opm.hidden && _cur && (!isPage() || opsTabOn()));   // 進行管理の画面を離れていれば、裏に開いていても「開いていない」（戻るだけでは見えないため）
    if (m[1] === 'j') { const oj = $('ojModal'); return (opmOn && _cur.kind === 'job' && _cur.jobId === m[2]) || (!!(oj && !oj.hidden) && _job === m[2]); }
    if (opmOn && _cur.kind !== 'job' && _cur.id === m[2]) return true;
    const tab = document.getElementById('tab-quote-make');   // 見積の入力画面（ダッシュボードではない）でこの見積を開いている
    return !!(tab && tab.offsetParent !== null && !tab.classList.contains('qp-dash') && !opmOn && typeof window.cloudLoadedId === 'function' && window.cloudLoadedId() === m[2]);
  };
  // 📦 分納にした見積の「分納1」の進行（無ければ null）。見積のチャット・申し送りから「分納1 で扱います」と案内する
  //   🔁 レギュラー・🔗 見積なしの進行に後からつないだ見積も同じ（2026-12・ユーザーの選択 A＝最初に作った進行へ）。kind＝split／regular／link
  function mailJobOf(pid) {
    const sibs = splitsOf(pid); if (!sibs.length) return null;
    const s1 = sibs.find(x => x.data && x.data.split === 1) || sibs.find(x => x.data && Array.isArray(x.data.mergedFrom) && x.data.mergedFrom.some(m => m && m.split === 1));
    if (s1) return { id: s1.id, title: s1.title || '', kind: 'split' };
    const reg = sibs.find(x => x.kind === 'regular');
    const j = reg || sibs.slice().sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))[0];
    return { id: j.id, title: j.title || '', kind: j.kind === 'regular' ? 'regular' : 'link' };
  }
  // 見積のアドレスとチャットを、見積の進行（分納1／レギュラー／つないだ進行）へ移す。自動のとき（ask なし）は黙って試す
  function moveQuoteMail(pid, opt) {
    const m = mailJobOf(pid);
    if (m && typeof window.opsMailSplitMove === 'function') window.opsMailSplitMove('q:' + pid, 'j:' + m.id, Object.assign({ title: m.title, kind: m.kind }, opt || {}));
  }
  window.opsSplitNameOf = splitName;   // 分納の呼び名（「分納3（1+2）」）・試験用
  window.opsSplit1Of = async function (pid) {
    if (!pid) return null;
    if (!JOBS.loaded) { try { await loadJobs(); } catch (e) { return null; } }
    return mailJobOf(pid);
  };
  window.opsOpenList = opsGoTab;   // 互換（以前の一覧モーダルの入口）
  window.opsRenderBand = renderBand;
  window.opsRenderTab = renderTab;
  window.opsOpenJob = openJob;
  window.opsOpenJobSteps = openJobSteps;   // 🚢 船会社の遵守率の一覧から作業カードを開く
  window.opsCreateJob = openCreate;
  window.opsReloadJobs = () => loadJobs(true);
  window.opsLoadJobs = () => loadJobs(false);
  window.opsJobsAll = () => JOBS.list.slice();   // 読み込み済みの進行（shipment-history.js が便・分納ごとの基幹 REF# で見積とつなぐのに使う）
  // 🪪 お客様カード（2026-12）：そのお客様の進行（見積から始めた案件・見積なしの進行）の数・期限切れの作業・イレギュラーの作業
  //   読み込み済みのものだけで数える（JOBS がまだなら null）。名前は別名もふくめて同じかどうかで見る。
  window.opsCustomerSummary = function (name) {
    if (!name || !JOBS.loaded) return null;
    const same = (a, b) => (typeof window.nameSame === 'function' ? window.nameSame('customer', a, b) : String(a).trim().toLowerCase() === String(b).trim().toLowerCase());
    const today = todayStr();
    const all = collect().filter(x => x.customer && same(x.customer, name));
    let overdue = 0, overdueCases = 0, late = 0, doneDue = 0;
    const irr = [];
    all.forEach(x => {
      const sts = x.src === 'regular' ? (x.job.data.ships || []).map(sh => sh.st).filter(Boolean) : [x.st];
      let ov = 0;
      sts.forEach(st => (st.s || []).forEach(s => {
        if (!s.d && s.due && s.due < today) ov++;
        if (s.d && s.due) { doneDue++; if (s.at && String(s.at).slice(0, 10) > s.due) late++; }
        if (s.k === 'irr') irr.push({ l: s.l || '', ir: s.ir || '', done: !!s.d, at: s.ia || s.at || '', title: x.title, key: x.key });
      }));
      overdue += ov; if (ov) overdueCases++;
    });
    irr.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const act = all.filter(x => !x.sm.all);
    return {
      cases: all.length, active: act.length, done: all.length - act.length,
      noQuote: all.filter(x => x.src !== 'quote' && !(x.job && x.job.preset_id)).length,
      overdue, overdueCases, late, doneDue, irr, irrOpen: irr.filter(i => !i.done).length,
      list: act.slice().sort((a, b) => (b.sm.overdue - a.sm.overdue) || String(a.sm.nearest || '9').localeCompare(String(b.sm.nearest || '9'))).slice(0, 6)
        .map(x => ({ key: x.key, title: x.title, overdue: x.sm.overdue, irrOpen: x.sm.irrOpen || 0, next: x.sm.next ? x.sm.next.l : '', done: x.sm.done, total: x.sm.total })),
    };
  };
  window.opsTemplateKeys = tplKeysOf;   // 試験・ほかの機能から
  window.opsAutoSync = () => autoSync(true);
  window.opsAutoApply = autoApply;   // 試験用
  window.opsSetIdFormat = (re, ex) => { ID_RE = re || null; ID_EX = ex || ''; ID_MASK = ID_RE === ID_DEF_RE; };   // 基幹 ID の形（試験・形が変わったとき）
  // ホーム画面（js/home.js）の数字：進行中・期限切れ・今日／明日の締め切り（読むだけ）
  window.opsHomeCounts = function () {
    if (!JOBS.loaded && !JOBS.loading) loadJobs();
    const g = groupsOf(collect());
    const soon = collectDl(g.all).filter(o => o.state === 'soon').length;
    return { active: g.active.length, over: g.over.length, soon, ready: JOBS.loaded || JOBS.missing };
  };
  window.opsSummaryOf = r => (isTarget(r) ? summary(stateOf(r)) : null);
})();
