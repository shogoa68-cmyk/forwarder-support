/* ============================================================
 * 🤖 メールから AI が読んだことを、作業カード（チェックリスト・締め切り）へ入れる（2026-12・メール連携 第 2 段）
 *
 *   受け口 ops-mail-in が、届いたメールを AI に読ませて ops_chat.ai に書く：
 *     { v:1, at, sum:'要点', dls:[{k:締め切りの種類, g:0|1|-1(往路/復路/不明), d:'YYYY-MM-DD', t:'HH:MM', q:'根拠の文'}],
 *       steps:[{id:作業の id, a:'done'|'wait', wn:'待っている相手', q:'根拠の文'}] }
 *   ここでは、その結果を案件の st（qf-ops／ops_jobs の st）へ当てはめる（純粋な関数・画面と保存は ops-progress.js）。
 *
 *   決まりごと
 *   ・入れたものには 🤖 の札（x.ai＝{c:チャットの行 id, q:根拠, f:差出人, at:届いた日時, s:件名, prev:前の値}）。
 *     人が［✓ 確認した］を押す・その欄を直すと札は消える。［元に戻す］で prev に戻す。
 *   ・人が入れた日付は上書きしない（違うときは x.aic に候補として置く＝「🤖 メールでは 12/18」）。
 *     AI が入れたまま（札が残っている）日付は、新しいメールで入れ替える。
 *   ・作業の状態：済みは「まだ済んでいない」作業だけ。返事待ちは、状態が未着手（空）の作業だけ。
 *   ・未確認の差出人（なりすましの恐れ）のメールは、自動では入れない（チャットの［反映する］で入れる）。
 *   ・一度当てはめたメールは st.mx に覚え、二度は入れない（元に戻したものも戻ったまま）。
 *   ・⛓ 締め切りとつなぐ・作業の期限（2026-12・ユーザーの選択「つなぐ＋作業の期限も読む」）：札は x.aid＝{…, how:'link'|'due', prev:{dk, due}}
 *     - AI が締め切りを入れたら、まだどれともつながっていない作業のうち名前が合うもの（ひな形と同じ決まり LINK_RULES）をつなぎ、期限をそろえる。
 *       人が入れた期限が締め切りと違う作業はつながない。
 *     - steps[].due（「12/18 までに INV を」）を作業の期限に入れる。済みの作業・締め切りとつないだ作業（期限は締め切りに従う）・人が入れた期限は変えない。
 * ============================================================ */
(function (root) {
  'use strict';
  const AI_BY = 'auto:ai';
  const MX_MAX = 300;
  const isYmd = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  const newId = p => p + Math.random().toString(36).slice(2, 10);
  const short = (s, n) => String(s == null ? '' : s).slice(0, n);

  function srcOf(row) {
    return { c: row.id, f: short(row.name || row.from || '', 60), at: row.mailAt || row.created_at || '', s: short(row.subject || '', 80) };
  }
  // 作業の名前 → つなぐ締め切りの種類（ops-progress.js の DL_STEP と同じ決まり）
  const LINK_RULES = [[/バンニング|CY 搬入/, 'cy_cut'], [/CFS 搬入/, 'cfs_cut'], [/^搬入の手配/, 'wh_cut'], [/SI（船積指示）/, 'si_cut'], [/本船出港|搭載・出発/, 'etd'],
    [/本船の入港/, 'eta'], [/D\/O の取得・搬出|貨物の引き取り/, 'pickup'], [/空コンテナの返却/, 'ret'], [/^配送$/, 'deliv']];
  const stripLeg = l => String(l || '').replace(/^【(往路|復路)】/, '');
  const legOf = l => /^【復路】/.test(l || '') ? 1 : 0;
  // 締め切りの日付を入れたら、つないだ作業の期限もそろえる
  function syncDue(st, dl, now) { (st.s || []).forEach(s => { if (s.dk === dl.id) { s.due = dl.d; s.dueAt = now; } }); }

  // row＝{ id, created_at, from, name, subject, known, ai }。opts＝{ force, now, mkDlId }
  // 返り値＝{ skipped:'done'|'unknown'|'empty'|'', changes:[{kind:'dl'|'dlcand'|'done'|'wait', k?, d?, l?, q}] }
  function apply(st, row, opts) {
    opts = opts || {};
    const now = opts.now || new Date().toISOString();
    const out = { skipped: '', changes: [] };
    if (!st || !Array.isArray(st.s) || !row || !row.id) { out.skipped = 'empty'; return out; }
    st.mx = Array.isArray(st.mx) ? st.mx : [];
    if (st.mx.includes(row.id)) { out.skipped = 'done'; return out; }
    const ai = row.ai || {};
    const dls = Array.isArray(ai.dls) ? ai.dls : [], steps = Array.isArray(ai.steps) ? ai.steps : [];
    if (!dls.length && !steps.length) { out.skipped = 'empty'; return out; }
    if (row.known === false && !opts.force) { out.skipped = 'unknown'; return out; }
    const src = srcOf(row), two = String(st.tpl || '').split('+').length > 1;
    if (!Array.isArray(st.dl)) st.dl = [];
    const touched = [];   // この回に AI が日付を入れた締め切り（あとで作業とつなぐ）
    dls.forEach(it => {
      if (!it || !it.k || it.k === 'free' || !isYmd(it.d)) return;
      const g = two ? (it.g === 1 ? 1 : 0) : 0;
      const tag = Object.assign({}, src, { q: short(it.q, 120) });
      let x = st.dl.find(e => e && e.k === it.k && (e.g || 0) === g);
      if (!x) {
        x = { id: opts.mkDlId ? opts.mkDlId() : newId('d'), k: it.k, l: '', d: it.d, note: it.t || '', g, dAt: now, ai: Object.assign(tag, { add: 1, prev: { d: '' } }) };
        st.dl.push(x); syncDue(st, x, now); touched.push({ x, q: tag.q });
        out.changes.push({ kind: 'dl', k: it.k, g, d: it.d, q: tag.q }); return;
      }
      if (x.d === it.d) { if (x.aic) delete x.aic; touched.push({ x, q: short(it.q, 120) }); return; }
      if (!x.d || x.ai) {   // 空・AI が入れたまま → 入れる（前の値は最初の人の値を覚えたまま）
        const prev = x.ai ? x.ai.prev : { d: x.d || '', note: x.note || '' };
        x.d = it.d; x.dAt = now; delete x.cx; delete x.aic;
        if (it.t && !x.note) x.note = it.t;
        x.ai = Object.assign(tag, { prev });
        syncDue(st, x, now); touched.push({ x, q: tag.q });
        out.changes.push({ kind: 'dl', k: it.k, g, d: it.d, q: tag.q }); return;
      }
      x.aic = Object.assign(tag, { d: it.d });   // 人が入れた日付と違う → 候補だけ
      out.changes.push({ kind: 'dlcand', k: it.k, g, d: it.d, q: tag.q });
    });
    // ⛓ 締め切りと、名前の合う作業をつなぐ
    touched.forEach(({ x: dl, q }) => {
      const rule = LINK_RULES.filter(r => r[1] === dl.k);
      if (!rule.length || !dl.d) return;
      (st.s || []).forEach(s => {
        if (!s || s.d || s.dk || !rule.some(r => r[0].test(stripLeg(s.l)))) return;
        if (two && legOf(s.l) !== (dl.g || 0)) return;
        if (s.due && s.due !== dl.d && !s.aid) return;   // 人が入れた期限が違う → つながない
        const prev = s.aid && s.aid.prev ? s.aid.prev : { dk: s.dk || '', due: s.due || '' };
        s.dk = dl.id; s.due = dl.d; s.dueAt = now;
        s.aid = Object.assign({}, src, { q, how: 'link', k: dl.k, prev });
        out.changes.push({ kind: 'link', l: s.l, k: dl.k, g: dl.g || 0, d: dl.d, q });
      });
    });
    steps.forEach(it => {
      const x = st.s.find(s => s && s.id === it.id); if (!x || x.d) return;
      const tag = Object.assign({}, src, { q: short(it.q, 120), a: it.a });
      // 📅 作業の期限（締め切りとつないだ作業は締め切りに従う・人が入れた期限は変えない）
      if (isYmd(it.due) && !x.dk) {
        if (x.due === it.due) { /* 同じ */ }
        else if (!x.due || x.aid) {
          const prev = x.aid && x.aid.prev ? x.aid.prev : { dk: x.dk || '', due: x.due || '' };
          x.due = it.due; x.dueAt = now;
          x.aid = Object.assign({}, src, { q: short(it.q, 120), how: 'due', prev });
          out.changes.push({ kind: 'due', l: x.l, d: it.due, q: tag.q });
        } else out.changes.push({ kind: 'duecand', l: x.l, d: it.due, q: tag.q });
      }
      if (it.a === 'done') {
        tag.prev = { d: false, w: x.w || '', wn: x.wn || '' };
        x.d = true; x.at = now; x.by = AI_BY; x.src = 'メール' + (src.f ? '（' + src.f + '）' : '') + 'から AI が判断';
        x.ai = tag;
        out.changes.push({ kind: 'done', l: x.l, q: tag.q });
      } else if (it.a === 'wait') {
        if (x.w && !(x.ai && x.ai.a === 'wait')) return;   // 人が決めた状態は変えない
        tag.prev = x.ai && x.ai.prev ? x.ai.prev : { w: x.w || '', wn: x.wn || '' };
        x.w = 'wait'; x.wn = short(it.wn, 40) || x.wn || '';
        x.ai = tag;
        out.changes.push({ kind: 'wait', l: x.l, wn: x.wn, q: tag.q });
      }
    });
    st.mx.push(row.id);
    if (st.mx.length > MX_MAX) st.mx = st.mx.slice(-MX_MAX);
    return out;
  }

  // 🤖 札の付いた締め切り・作業を、AI が入れる前に戻す
  function undo(st, kind, id, now) {
    now = now || new Date().toISOString();
    if (kind === 'dl') {
      const i = (st.dl || []).findIndex(e => e && e.id === id), x = st.dl[i]; if (!x || !x.ai) return false;
      if (x.ai.add) { st.dl.splice(i, 1); (st.s || []).forEach(s => { if (s.dk === id) { delete s.dk; if (s.aid && s.aid.how === 'link') { s.due = (s.aid.prev && s.aid.prev.due) || ''; s.dueAt = now; delete s.aid; } } }); return true; }
      const p = x.ai.prev || {};
      x.d = p.d || ''; if ('note' in p) x.note = p.note; x.dAt = now; delete x.ai;
      syncDue(st, x, now); return true;
    }
    if (kind === 'due') {
      const x = (st.s || []).find(s => s && s.id === id); if (!x || !x.aid) return false;
      const p = x.aid.prev || {};
      if (p.dk) x.dk = p.dk; else delete x.dk;
      x.due = p.due || ''; x.dueAt = now; delete x.aid; return true;
    }
    const x = (st.s || []).find(s => s && s.id === id); if (!x || !x.ai) return false;
    const p = x.ai.prev || {};
    if (x.ai.a === 'done') { x.d = false; delete x.at; delete x.by; delete x.src; }
    x.w = p.w || ''; x.wn = p.wn || '';
    if (!x.w) delete x.w; if (!x.wn) delete x.wn;
    delete x.ai; return true;
  }
  // ［✓ 確認した］：値はそのまま、札だけ外す
  function confirm(st, kind, id) {
    if (kind === 'due') { const s = (st.s || []).find(e => e && e.id === id); if (!s || !s.aid) return false; delete s.aid; return true; }
    const x = kind === 'dl' ? (st.dl || []).find(e => e && e.id === id) : (st.s || []).find(s => s && s.id === id);
    if (!x || !x.ai) return false; delete x.ai; return true;
  }
  // 人の日付と違う候補を入れる／捨てる
  function takeCand(st, id, now) {
    now = now || new Date().toISOString();
    const x = (st.dl || []).find(e => e && e.id === id); if (!x || !x.aic) return false;
    const c = x.aic; delete x.aic;
    x.ai = { c: c.c, f: c.f, at: c.at, s: c.s, q: c.q, prev: { d: x.d || '', note: x.note || '' } };
    x.d = c.d; x.dAt = now; delete x.cx; syncDue(st, x, now); return true;
  }
  function dropCand(st, id) { const x = (st.dl || []).find(e => e && e.id === id); if (!x || !x.aic) return false; delete x.aic; return true; }
  // 人がその欄を直したら札を外す（ops-progress.js から）
  function clearTag(x) { if (x) { delete x.ai; delete x.aic; } }
  function clearDueTag(x) { if (x) delete x.aid; }   // 人が作業の期限・つなぎを直したら ⛓ の札を外す

  // 変えた内容の短い文（チャット・保存の記録に）
  const DL_NAMES = { cy_open: 'CY オープン', cy_cut: 'CY カット', cfs_cut: 'CFS カット', wh_cut: '倉庫の搬入締め切り', si_cut: 'SI カット', vgm_cut: 'VGM カット', etd: 'ETD', eta: 'ETA', ft_end: 'フリータイムの終わり', pickup: '搬出期限', ret: '空コンテナの返却期限', deliv: '配送日' };
  const md = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? (+m[2]) + '/' + (+m[3]) : ''; };
  function changeText(c, two) {
    const leg = two && c.g >= 0 ? (c.g ? '【復路】' : '【往路】') : '';
    if (c.kind === 'dl') return leg + (DL_NAMES[c.k] || c.k) + 'を ' + md(c.d) + ' に';
    if (c.kind === 'dlcand') return leg + (DL_NAMES[c.k] || c.k) + 'はメールでは ' + md(c.d) + '（人が入れた日付と違うため候補）';
    if (c.kind === 'link') return '「' + c.l + '」を' + leg + (DL_NAMES[c.k] || c.k) + 'とつなぎ、期限を ' + md(c.d) + ' に';
    if (c.kind === 'due') return '「' + c.l + '」の期限を ' + md(c.d) + ' に';
    if (c.kind === 'duecand') return '「' + c.l + '」の期限はメールでは ' + md(c.d) + '（人が入れた期限と違うため入れていません）';
    if (c.kind === 'done') return '「' + c.l + '」を済みに';
    if (c.kind === 'wait') return '「' + c.l + '」を返事待ち' + (c.wn ? '（' + c.wn + '）' : '') + 'に';
    return '';
  }

  // 📦 分納の読み分け（2026-12）：受け口が付けた sp（分納の番号／all／?）で、AI の結果を分納ごとに分ける。
  //   ai.fam＝{self, ns}。famSet＝mail.famSet（人が決めた「? の行き先」＝{ 'd0'|'s1': {to:'2'|'all'|'none'} }）。
  //   members＝[{ n:分納の番号, st }]。返り値＝[{ n, id（st.mx に覚える id）, dls, steps }]（中身のあるものだけ）
  //   ・番号・all のものは、そのメールの id で 1 回だけ入れる。? を人が決めたものは「id~d0」の別の id で入れる（あとから決めても入る）。
  //   ・作業は届いた分納の作業の id で来るので、ほかの分納では同じ名前（往路・復路の印を除いて）の作業に置き換える（無ければ入れない）。
  function famPlan(row, members, famSet) {
    const ai = (row && row.ai) || {}, fam = ai.fam || null;
    if (!fam || !row.id) return [];
    famSet = famSet || {};
    const out = [];
    (members || []).forEach(m => {
      if (!m || !m.n) return;
      const me = String(m.n), self = m.n === fam.self;
      const stepFor = it => {
        if (self) return it.id;
        const lb = stripLeg(it.l || ''); if (!lb) return '';
        const x = ((m.st && m.st.s) || []).find(s => s && s.id && stripLeg(s.l) === lb);
        return x ? x.id : '';
      };
      const take = (it, key) => { const sp = String(it && it.sp || '?'); if (sp !== '?') return sp === me || sp === 'all' ? row.id : null;
        const f = famSet[key]; return f && (f.to === me || f.to === 'all') ? row.id + '~' + key : null; };
      const by = new Map();
      const put = (id, kind, v) => { if (!by.has(id)) by.set(id, { n: m.n, id, dls: [], steps: [] }); by.get(id)[kind].push(v); };
      (Array.isArray(ai.dls) ? ai.dls : []).forEach((it, i) => { const id = take(it, 'd' + i); if (id) put(id, 'dls', it); });
      (Array.isArray(ai.steps) ? ai.steps : []).forEach((it, i) => { const id = take(it, 's' + i); if (!id) return; const sid = stepFor(it); if (sid) put(id, 'steps', Object.assign({}, it, { id: sid })); });
      by.forEach(v => out.push(v));
    });
    return out;
  }
  // まだだれも決めていない「どの分納か分からない」もの（チャットに［分納N に入れる］を出す）
  function famOpen(ai, famSet) {
    if (!ai || !ai.fam) return [];
    famSet = famSet || {};
    const o = [];
    (ai.dls || []).forEach((it, i) => { if (String(it.sp || '?') === '?' && !famSet['d' + i]) o.push('d' + i); });
    (ai.steps || []).forEach((it, i) => { if (String(it.sp || '?') === '?' && !famSet['s' + i]) o.push('s' + i); });
    return o;
  }

  const api = { AI_BY, apply, famPlan, famOpen, undo, confirm, takeCand, dropCand, clearTag, clearDueTag, changeText, DL_NAMES, LINK_RULES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OpsAi = api;
})(typeof window !== 'undefined' ? window : this);
