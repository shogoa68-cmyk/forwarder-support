/* ============================================================
 * 🕘 作業カードの変更履歴（2026-12・メール連携）
 *
 *   作業カード（チェックリスト・締め切り）を保存するたびに、保存の前と後の st を比べて
 *   「何が・何から何に変わったか」を書き出す（純粋な関数・保存は ops-progress.js、表示は ops-mail.js）。
 *   保存先は表 ops_change_log（docs/sql/ops-mail.sql ⑤）。1 回の保存で最大 MAX 行。
 *
 *   だれが変えたか（kind）
 *   ・ai   ＝ AI がメールから入れた（後の値に新しい 🤖 の札＝x.ai.c がある。根拠のメール c・根拠の文 q を残す）
 *   ・undo ＝［元に戻す］（前に 🤖 の札があって、後は札が無く、値が札の「前の値」に戻った）
 *   ・edit ＝ 人が直した（それ以外）
 * ============================================================ */
(function (root) {
  'use strict';
  const MAX = 30;
  const WST = { '': '未着手', doing: '作業中', wait: '返事待ち' };
  const md = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? (+m[2]) + '/' + (+m[3]) : String(d || ''); };
  const short = (s, n) => String(s == null ? '' : s).slice(0, n);
  const byId = arr => { const m = new Map(); (Array.isArray(arr) ? arr : []).forEach(x => { if (x && x.id) m.set(x.id, x); }); return m; };
  const wText = x => !x ? '' : x.d ? '済み' : (WST[x.w || ''] || '未着手') + (x.w === 'wait' && x.wn ? '（' + x.wn + '）' : '');

  // 変えたのはだれか：b＝前の要素、a＝後の要素、back＝後の値が「札の前の値」に戻ったか
  function whoOf(b, a, back) {
    const ta = a && a.ai, tb = b && b.ai;
    if (ta && ta.c && (!tb || tb.c !== ta.c || tb.a !== ta.a)) return { kind: 'ai', c: ta.c, q: short(ta.q, 120), f: short(ta.f, 60) };
    if (tb && !ta && back) return { kind: 'undo', c: tb.c || '', q: '', f: '' };
    return { kind: 'edit', c: '', q: '', f: '' };
  }

  // before・after＝保存の前と後の st。opts.dlLabel(st, x)＝締め切りの名前（無ければ x.l か種類）
  // 返り値＝[{ kind, item, from, to, c, q, f }]
  function diff(before, after, opts) {
    opts = opts || {};
    const out = [];
    if (!after || !Array.isArray(after.s)) return out;
    const B = before && Array.isArray(before.s) ? before : { s: [], dl: [] };
    const lab = x => short(opts.dlLabel ? opts.dlLabel(after, x) : (x.l || x.k || '締め切り'), 40);
    const push = (w, item, from, to) => { if (String(from) === String(to)) return; out.push(Object.assign({ item: short(item, 60), from: short(from, 80), to: short(to, 80) }, w)); };

    // 📅 締め切り
    const bd = byId(B.dl), ad = byId(after.dl);
    ad.forEach((a, id) => {
      const b = bd.get(id);
      if (!b) { if (a.d) push(whoOf(null, a, false), '📅 ' + lab(a), '', md(a.d)); return; }
      if ((b.d || '') !== (a.d || '')) push(whoOf(b, a, !!(b.ai && b.ai.prev && (b.ai.prev.d || '') === (a.d || ''))), '📅 ' + lab(a), b.d ? md(b.d) : '未定', a.d ? md(a.d) : '未定');
    });
    bd.forEach((b, id) => {
      if (ad.has(id) || !b.d) return;
      push(b.ai && b.ai.add && !opts.noUndo ? { kind: 'undo', c: b.ai.c || '', q: '', f: '' } : { kind: 'edit', c: '', q: '', f: '' }, '📅 ' + lab(b), md(b.d), '（消した）');
    });

    // ☑ 作業
    const bs = byId(B.s), as = byId(after.s);
    as.forEach((a, id) => {
      const b = bs.get(id), name = '☑ ' + short(a.l || '作業', 40);
      if (!b) { if (before && Array.isArray(before.s) && before.s.length) push({ kind: 'edit', c: '', q: '', f: '' }, name, '', '（作業を追加）'); return; }
      const wb = wText(b), wa = wText(a);
      if (wb !== wa) {
        const p = b.ai && b.ai.prev, back = !!p && !a.d && (a.w || '') === (p.w || '') && (a.wn || '') === (p.wn || '');
        push(whoOf(b, a, back), name, wb, wa);
      }
      if ((b.due || '') !== (a.due || '') && !a.dk) push({ kind: 'edit', c: '', q: '', f: '' }, name + ' の期限', b.due ? md(b.due) : '未定', a.due ? md(a.due) : '未定');
    });
    bs.forEach((b, id) => { if (!as.has(id)) push({ kind: 'edit', c: '', q: '', f: '' }, '☑ ' + short(b.l || '作業', 40), wText(b), '（作業を消した）'); });
    return out.slice(0, MAX);
  }

  const KIND_LABEL = { ai: '🤖 AI（メールから）', undo: '↩ 元に戻した', edit: '✏ 人が直した', mail: '✉ メールに書いてあった変更' };
  const api = { diff, KIND_LABEL, MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OpsHist = api;
})(typeof window !== 'undefined' ? window : this);
