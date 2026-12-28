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
 *   ・⚠ おかしな日付は入れない（2026-12・ユーザーの選択「案1＋案2」＝打ち間違いの対策）：oddDate で
 *     メールが届いた日より 7 日以上前／180 日より先／ほかの締め切りと順番が合わない（カット＞ETD・ETD＞ETA など）／
 *     AI が入れたままの日付から 14 日以上ずれる（訂正のメールのときは見ない）日付は、入れずに候補（x.aic・why＝理由）にする。
 *     締め切りの欄が無いときは、日付が空の欄を足して候補を置く（aic.add＝［このままにする］で欄ごと消す）。作業の期限も同じ（入れない）。
 *   ・↩ 訂正のメール（ai.fix＝{on:1, dls:[{k,g,q}], steps:[{id,q}]}）：前のメールの値が誤り・取り消しと書いてあるもの。
 *     AI が入れたまま（🤖 の札が残っている）値は元に戻す。人が入れた・確かめた値は変えず、⚠ の札（x.aiw）で知らせる。
 *     訂正のメールで新しい日付が書いてあれば、今までどおり dls で入れる（人の値と違えば候補・理由「訂正のメール」）。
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

  // ⚠ おかしな日付（打ち間違いの見込み）を見つける。返り値＝理由の文（問題なければ ''）
  //   ref＝メールが届いた日（YYYY-MM-DD）。順番は同じ便（往路／復路）の締め切りどうしで比べる（同じ日は問題なし）
  const DAY = 864e5;
  const ymdMs = v => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };
  const ORDER = { cy_open: 0, cy_cut: 1, cfs_cut: 1, wh_cut: 1, si_cut: 1, vgm_cut: 1, etd: 2, eta: 3, ft_end: 4, pickup: 4 };
  const PAST_DAYS = 7, FUTURE_DAYS = 180, JUMP_DAYS = 14;
  function oddDate(st, k, g, d, ref, self, opts) {
    opts = opts || {};
    const t = ymdMs(d), r = ymdMs(ref);
    if (!isNaN(r)) {
      if (t < r - PAST_DAYS * DAY) return 'メールが届いた日（' + md(ref) + '）より前の日付です';
      if (t > r + FUTURE_DAYS * DAY) return 'ずいぶん先の日付です（年の打ち間違い？）';
    }
    if (k in ORDER) {
      const two = !!opts.two;
      for (const o of (st.dl || [])) {
        if (!o || o === self || !o.d || !(o.k in ORDER) || ORDER[o.k] === ORDER[k]) continue;
        if (two && (o.g || 0) !== (g || 0)) continue;
        const ot = ymdMs(o.d); if (isNaN(ot)) continue;
        if (ORDER[k] < ORDER[o.k] && t > ot) return (DL_NAMES[o.k] || o.k) + '（' + md(o.d) + '）より後になります';
        if (ORDER[k] > ORDER[o.k] && t < ot) return (DL_NAMES[o.k] || o.k) + '（' + md(o.d) + '）より前になります';
      }
    }
    if (!opts.fix && self && self.d && self.ai) {
      const pt = ymdMs(self.d);
      if (!isNaN(pt) && Math.abs(t - pt) > JUMP_DAYS * DAY) return '前の日付（' + md(self.d) + '）から大きく変わります';
    }
    return '';
  }
  function oddDue(d, ref) {
    const t = ymdMs(d), r = ymdMs(ref); if (isNaN(r)) return '';
    if (t < r - PAST_DAYS * DAY) return 'メールが届いた日（' + md(ref) + '）より前の日付です';
    if (t > r + FUTURE_DAYS * DAY) return 'ずいぶん先の日付です（年の打ち間違い？）';
    return '';
  }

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
    const fix = ai.fix && ai.fix.on ? ai.fix : null, fdls = fix && Array.isArray(fix.dls) ? fix.dls : [], fsteps = fix && Array.isArray(fix.steps) ? fix.steps : [];
    if (!dls.length && !steps.length && !fdls.length && !fsteps.length) { out.skipped = 'empty'; return out; }
    if (row.known === false && !opts.force) { out.skipped = 'unknown'; return out; }
    const src = srcOf(row), two = String(st.tpl || '').split('+').length > 1;
    const ref = String(row.mailAt || row.created_at || now).slice(0, 10);
    if (!Array.isArray(st.dl)) st.dl = [];
    // ↩ 訂正のメール：前の値の取り消し（新しい日付より先に）
    fdls.forEach(it => {
      if (!it || !it.k) return;
      const g = two ? (it.g === 1 ? 1 : 0) : 0;
      const x = st.dl.find(e => e && e.k === it.k && (e.g || 0) === g); if (!x) return;
      if (x.aic && !x.d && x.aic.add) { st.dl.splice(st.dl.indexOf(x), 1); return; }
      if (x.aic) delete x.aic;
      if (x.ai) { const lb = x.d; if (undo(st, 'dl', x.id, now)) out.changes.push({ kind: 'retract', k: it.k, g, d: lb, q: short(it.q, 120) }); return; }
      if (x.d) { x.aiw = Object.assign({}, src, { q: short(it.q, 120) }); out.changes.push({ kind: 'warn', k: it.k, g, d: x.d, q: short(it.q, 120) }); }
    });
    fsteps.forEach(it => {
      const x = st.s.find(s => s && s.id === (it && it.id)); if (!x) return;
      let n = 0;
      if (x.aid && x.aid.how === 'due' && undo(st, 'due', x.id, now)) n++;
      if (x.ai && undo(st, 's', x.id, now)) n++;
      if (n) { out.changes.push({ kind: 'sretract', l: x.l, q: short(it.q, 120) }); return; }
      if (x.d || x.w || x.due) { x.aiw = Object.assign({}, src, { q: short(it.q, 120) }); out.changes.push({ kind: 'swarn', l: x.l, q: short(it.q, 120) }); }
    });
    const touched = [];   // この回に AI が日付を入れた締め切り（あとで作業とつなぐ）
    dls.forEach(it => {
      if (!it || !it.k || it.k === 'free' || !isYmd(it.d)) return;
      const g = two ? (it.g === 1 ? 1 : 0) : 0;
      const tag = Object.assign({}, src, { q: short(it.q, 120) });
      let x = st.dl.find(e => e && e.k === it.k && (e.g || 0) === g);
      // ⚠ おかしな日付は入れずに候補にする（人の値と同じ日付・空の欄に置くときも同じ）
      const why = x && x.d === it.d ? '' : oddDate(st, it.k, g, it.d, ref, x, { two, fix: !!fix });
      if (why) {
        if (!x) { x = { id: opts.mkDlId ? opts.mkDlId() : newId('d'), k: it.k, l: '', d: '', g }; st.dl.push(x); tag.add = 1; }
        else if (x.aic && x.aic.add && !x.d) tag.add = 1;
        x.aic = Object.assign(tag, { d: it.d, why });
        out.changes.push({ kind: 'dlodd', k: it.k, g, d: it.d, why, q: tag.q }); return;
      }
      if (x && x.aic && x.aic.add && !x.d) {   // 前に候補だけ置いた空の欄 → 今度は入れる（足したものとして）
        delete x.aic;
        x.d = it.d; x.dAt = now; if (it.t && !x.note) x.note = it.t;
        x.ai = Object.assign(tag, { add: 1, prev: { d: '' } });
        syncDue(st, x, now); touched.push({ x, q: tag.q });
        out.changes.push({ kind: 'dl', k: it.k, g, d: it.d, q: tag.q }); return;
      }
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
      x.aic = Object.assign(tag, { d: it.d }, fix ? { why: '訂正のメールです' } : {});   // 人が入れた日付と違う → 候補だけ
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
        const why = x.due === it.due ? '' : oddDue(it.due, ref);
        if (x.due === it.due) { /* 同じ */ }
        else if (why) out.changes.push({ kind: 'duecand', l: x.l, d: it.due, why, q: tag.q });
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
    x.ai = Object.assign({ c: c.c, f: c.f, at: c.at, s: c.s, q: c.q, prev: { d: x.d || '', note: x.note || '' } }, c.add && !x.d ? { add: 1 } : {});
    x.d = c.d; x.dAt = now; delete x.cx; syncDue(st, x, now); return true;
  }
  function dropCand(st, id) {
    const i = (st.dl || []).findIndex(e => e && e.id === id), x = st.dl[i]; if (!x || !x.aic) return false;
    if (x.aic.add && !x.d && !(st.s || []).some(s => s && s.dk === id)) { st.dl.splice(i, 1); return true; }   // 候補を置くために足した空の欄は消す
    delete x.aic; return true;
  }
  // ⚠ 訂正のメールの知らせ（x.aiw）を確認した＝知らせだけ外す
  function warnOk(st, kind, id) {
    const x = kind === 'dl' ? (st.dl || []).find(e => e && e.id === id) : (st.s || []).find(s => s && s.id === id);
    if (!x || !x.aiw) return false; delete x.aiw; return true;
  }
  // 人がその欄を直したら札を外す（ops-progress.js から）
  function clearTag(x) { if (x) { delete x.ai; delete x.aic; delete x.aiw; } }
  function clearDueTag(x) { if (x) delete x.aid; }   // 人が作業の期限・つなぎを直したら ⛓ の札を外す

  // 変えた内容の短い文（チャット・保存の記録に）
  const DL_NAMES = { cy_open: 'CY オープン', cy_cut: 'CY カット', cfs_cut: 'CFS カット', wh_cut: '倉庫の搬入締め切り', si_cut: 'SI カット', vgm_cut: 'VGM カット', etd: 'ETD', eta: 'ETA', ft_end: 'フリータイムの終わり', pickup: '搬出期限', ret: '空コンテナの返却期限', deliv: '配送日' };
  const md = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? (+m[2]) + '/' + (+m[3]) : ''; };
  function changeText(c, two) {
    const leg = two && c.g >= 0 ? (c.g ? '【復路】' : '【往路】') : '';
    if (c.kind === 'dl') return leg + (DL_NAMES[c.k] || c.k) + 'を ' + md(c.d) + ' に';
    if (c.kind === 'dlodd') return leg + (DL_NAMES[c.k] || c.k) + 'はメールでは ' + md(c.d) + '（⚠ ' + (c.why || 'ほかの日付と合いません') + '。入れずに候補にしました）';
    if (c.kind === 'retract') return leg + (DL_NAMES[c.k] || c.k) + 'の ' + md(c.d) + ' を、訂正のメールのため取り消し';
    if (c.kind === 'warn') return leg + (DL_NAMES[c.k] || c.k) + '（' + md(c.d) + '）に訂正のメール（⚠ 確かめてください）';
    if (c.kind === 'sretract') return '「' + c.l + '」を、訂正のメールのため元に戻し';
    if (c.kind === 'swarn') return '「' + c.l + '」に訂正のメール（⚠ 確かめてください）';
    if (c.kind === 'dlcand') return leg + (DL_NAMES[c.k] || c.k) + 'はメールでは ' + md(c.d) + '（人が入れた日付と違うため候補）';
    if (c.kind === 'link') return '「' + c.l + '」を' + leg + (DL_NAMES[c.k] || c.k) + 'とつなぎ、期限を ' + md(c.d) + ' に';
    if (c.kind === 'due') return '「' + c.l + '」の期限を ' + md(c.d) + ' に';
    if (c.kind === 'duecand') return '「' + c.l + '」の期限はメールでは ' + md(c.d) + '（' + (c.why ? '⚠ ' + c.why + '。' : '人が入れた期限と違うため') + '入れていません）';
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
    const out = [], ns = (Array.isArray(fam.ns) ? fam.ns : []).map(String);
    (members || []).forEach(m => {
      if (!m || !m.n) return;
      const me = String(m.n), self = m.n === fam.self;
      // 📦 そのメールを読んだときにあった分納だけ（あとから作った分納に「全部の分納」を入れない・2026-12）。
      //   まとめた進行（al＝まとめた元の番号も）は、元の分納の話を受け持つ。まとめる前に読んだメール（ns に自分の番号が無い）は、
      //   元の分納にもう入れてあり、日付もまとめたときに写したので、まとめたあとに人が選んだもの（famSet の at が since より後）だけ入れる
      const al = (Array.isArray(m.al) && m.al.length ? m.al : [m.n]).map(String);
      const was = al.filter(x => ns.includes(x));
      if (!was.length) return;
      const now = ns.includes(me), since = String(m.since || '');
      const stepFor = it => {
        if (self) return it.id;
        const lb = stripLeg(it.l || ''); if (!lb) return '';
        const x = ((m.st && m.st.s) || []).find(s => s && s.id && stripLeg(s.l) === lb);
        return x ? x.id : '';
      };
      const take = (it, key) => { const sp = String(it && it.sp || '?'); if (sp !== '?' && now) return sp === me || sp === 'all' ? row.id : null;
        const f = famSet[key]; if (!f || !(f.to === 'all' || was.includes(String(f.to)))) return null;
        if (!now && !(since && String(f.at || '') > since)) return null;
        return row.id + '~' + key; };
      const by = new Map(), seen = new Set();
      const put = (id, kind, v) => {   // 元の分納 2 つ分の話が 1 つの進行に来ても、同じ締め切り・作業は最初の 1 つだけ
        const dk = id + '|' + kind + '|' + (kind === 'dls' || kind === 'fdls' ? v.k + '|' + (v.g || 0) : v.id);
        if (seen.has(dk)) return; seen.add(dk);
        if (!by.has(id)) by.set(id, { n: m.n, id, dls: [], steps: [], fdls: [], fsteps: [] }); by.get(id)[kind].push(v); };
      (Array.isArray(ai.dls) ? ai.dls : []).forEach((it, i) => { const id = take(it, 'd' + i); if (id) put(id, 'dls', it); });
      (Array.isArray(ai.steps) ? ai.steps : []).forEach((it, i) => { const id = take(it, 's' + i); if (!id) return; const sid = stepFor(it); if (sid) put(id, 'steps', Object.assign({}, it, { id: sid })); });
      // ↩ 訂正（取り消し）：分納が分かるものだけ（? は入れない）
      const fx = ai.fix && ai.fix.on && now ? ai.fix : null;
      if (fx) {
        const own = it => { const sp = String(it && it.sp || '?'); return sp === me || sp === 'all'; };
        (fx.dls || []).forEach(it => { if (own(it)) put(row.id, 'fdls', it); });
        (fx.steps || []).forEach(it => { if (!own(it)) return; const sid = stepFor(it); if (sid) put(row.id, 'fsteps', Object.assign({}, it, { id: sid })); });
      }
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

  const api = { AI_BY, apply, oddDate, famPlan, famOpen, undo, confirm, warnOk, takeCand, dropCand, clearTag, clearDueTag, changeText, DL_NAMES, LINK_RULES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OpsAi = api;
})(typeof window !== 'undefined' ? window : this);
