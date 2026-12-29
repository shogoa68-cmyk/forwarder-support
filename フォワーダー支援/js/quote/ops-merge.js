/* ============================================================
 * 🤝 同時に直しても消えない：3 方向の重ね合わせ（2026-12・ユーザーの選択「A＋B」の A）
 *
 *   以前は、作業カード（qf-ops／ops_jobs.data）を保存するたびに「自分の画面にある中身」でまるごと置きかえていたため、
 *   2 人が同じ案件を開いて直すと、あとから保存した人が先の人の変更を消していた。
 *   いまは保存の直前に最新の中身（theirs）を読み直し、
 *     base＝自分が開いたとき（前に保存したとき）の中身／mine＝自分の画面の中身／theirs＝いまサーバーにある中身
 *   の 3 つを比べて、「自分が変えたところだけ」を最新の中身に重ねる。
 *     ・片方だけが変えた所 → 変えた方
 *     ・両方が同じに変えた所 → そのまま
 *     ・両方が違う値に変えた所 → ぶつかった（conflicts に積む）。既定は自分の値・pick で選べる
 *     ・id のある並び（作業 s・チェックポイント dl・便 ships・料金 charges など）は id ごとに重ねる。
 *       片方が消して、もう片方が直した行は残す（消えて困る方を選ぶ）。
 *     ・id の無い並び（mx・pre など）は「足した・消した」を集合として重ねる。
 *   まだ一度も保存していない作業カードは、開くたびに別の id でひな形を作るため、
 *   base／mine と theirs の作業の id が 1 つも重ならないときは、作業は名前・チェックポイントは種類で id をそろえてから重ねる（remapSt）。
 *
 *   純粋な関数だけ（画面・保存は ops-progress.js）。窓口 window.OpsMerge。試験は scripts/design-tests/ops-merge-test.js
 * ============================================================ */
(function (root) {
  'use strict';
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  // キーの順番に左右されない文字列（同じかどうかを比べるため）
  function sj(v) {
    if (Array.isArray(v)) return '[' + v.map(sj).join(',') + ']';
    if (isObj(v)) return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + sj(v[k])).join(',') + '}';
    return v === undefined ? 'u' : JSON.stringify(v);
  }
  const same = (a, b) => sj(a) === sj(b);
  const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const hasId = v => isObj(v) && (typeof v.id === 'string' || typeof v.id === 'number') && v.id !== '';
  const pk = p => p.join('\u0001');

  // 3 方向の重ね合わせ。ctx＝{ conflicts:[], pick(pathKey)→'m'|'t'|undefined, def:'m'|'t' }
  function merge3(b, m, t, path, ctx) {
    if (same(m, t)) return clone(m);
    if (same(b, m)) return clone(t);
    if (same(b, t)) return clone(m);
    // どちらかが消して、もう片方が直した → 直した方を残す
    if (m === undefined) return clone(t);
    if (t === undefined) return clone(m);
    if (isObj(m) && isObj(t)) {
      const bb = isObj(b) ? b : {}, out = {};
      const keys = Object.keys(m).concat(Object.keys(t).filter(k => !(k in m)), Object.keys(bb).filter(k => !(k in m) && !(k in t)));
      keys.forEach(k => { const v = merge3(bb[k], m[k], t[k], path.concat(k), ctx); if (v !== undefined) out[k] = v; });
      return out;
    }
    if (Array.isArray(m) && Array.isArray(t)) return mergeArr(Array.isArray(b) ? b : [], m, t, path, ctx);
    // 両方が違う値に変えた
    const key = pk(path), c = { path: path.slice(), key, b: clone(b), m: clone(m), t: clone(t) };
    ctx.conflicts.push(c);
    const p = (ctx.pick && ctx.pick(key)) || ctx.def || 'm';
    return clone(p === 't' ? t : m);
  }

  function mergeArr(b, m, t, path, ctx) {
    const all = b.concat(m, t);
    if (all.length && all.every(hasId)) return mergeById(b, m, t, path, ctx);
    // id の無い並び：要素の集合として「足した・消した」を重ねる（並びは自分の順＋相手が足した分を後ろへ）
    const kb = new Set(b.map(sj)), km = new Set(m.map(sj)), kt = new Set(t.map(sj));
    const out = [], seen = new Set();
    m.forEach(v => { const k = sj(v); if (seen.has(k)) return; if (kb.has(k) && !kt.has(k)) return; seen.add(k); out.push(clone(v)); });   // 相手が消した分は消す
    t.forEach(v => { const k = sj(v); if (seen.has(k)) return; if (kb.has(k) && !km.has(k)) return; seen.add(k); out.push(clone(v)); });   // 自分が消した分は戻さない
    return out;
  }

  function mergeById(b, m, t, path, ctx) {
    const mp = a => { const o = new Map(); a.forEach(v => { if (!o.has(String(v.id))) o.set(String(v.id), v); }); return o; };
    const B = mp(b), M = mp(m), T = mp(t);
    const ord = a => a.map(v => String(v.id));
    // 並び：自分が並びを変えていなくて相手が変えていれば相手の順、それ以外は自分の順
    const ob = ord(b), om = ord(m), ot = ord(t);
    const keepB = ids => ids.filter(id => B.has(id));
    const mMoved = !same(keepB(om).filter(id => T.has(id)), ob.filter(id => M.has(id) && T.has(id)));
    const tMoved = !same(keepB(ot).filter(id => M.has(id)), ob.filter(id => M.has(id) && T.has(id)));
    const pri = (!mMoved && tMoved) ? ot : om, sec = pri === ot ? om : ot;
    const val = new Map();
    new Set(om.concat(ot)).forEach(id => {
      const inB = B.has(id), inM = M.has(id), inT = T.has(id);
      let v;
      if (inM && inT) v = merge3(B.get(id), M.get(id), T.get(id), path.concat(id), ctx);
      else if (inM) v = inB ? (same(B.get(id), M.get(id)) ? undefined : clone(M.get(id))) : clone(M.get(id));   // 相手が消した（自分が直していなければ消す）／自分が足した
      else v = inB ? (same(B.get(id), T.get(id)) ? undefined : clone(T.get(id))) : clone(T.get(id));          // 自分が消した（相手が直していなければ消す）／相手が足した
      if (v !== undefined) val.set(id, v);
    });
    const out = pri.filter(id => val.has(id));
    // もう片方の並びにだけある分は、そちらで前にあった行のすぐ後ろへ
    let prev = null;
    sec.forEach(id => {
      if (!val.has(id)) return;
      if (out.indexOf(id) < 0) { const at = prev === null ? -1 : out.indexOf(prev); out.splice(at + 1, 0, id); }
      prev = id;
    });
    return out.map(id => val.get(id));
  }

  // ---------- 作業カード（st＝{ v, tpl, s:[作業], dl:[チェックポイント], … }） ----------
  const ids = st => new Set(((st && st.s) || []).map(x => String(x && x.id)));
  const overlap = (a, b) => { const A = ids(a); for (const id of ids(b)) if (A.has(id)) return true; return false; };
  // st の作業・チェックポイントの id を ref のものにそろえる（作業は名前・チェックポイントは種類＋往路/復路＋名前で探す）
  function remapSt(st, ref) {
    if (!st || !ref) return st;
    const map = new Map();
    const used = new Set();
    (st.s || []).forEach(x => {
      const y = (ref.s || []).find(r => !used.has(r.id) && r.l === x.l);
      if (y) { used.add(y.id); if (y.id !== x.id) map.set(String(x.id), y.id); }
    });
    const usedD = new Set();
    (st.dl || []).forEach(x => {
      const y = (ref.dl || []).find(r => !usedD.has(r.id) && r.k === x.k && (r.g || 0) === (x.g || 0) && (r.l || '') === (x.l || ''));
      if (y) { usedD.add(y.id); if (y.id !== x.id) map.set(String(x.id), y.id); }
    });
    if (!map.size) return st;
    const walk = v => {
      if (Array.isArray(v)) return v.map(walk);
      if (isObj(v)) { const o = {}; Object.keys(v).forEach(k => { o[k] = walk(v[k]); }); return o; }
      return (typeof v === 'string' && map.has(v)) ? map.get(v) : v;
    };
    return walk(st);
  }
  // 作業カード 1 枚の重ね合わせの前の準備：まだ保存していないひな形どうしなら id をそろえる
  function prepSt(b, m, t, tpl) {
    if (!t || !Array.isArray(t.s)) return { b, m, t };
    if (!b) b = typeof tpl === 'function' ? tpl() : null;
    if (b && t.s.length && b.s && b.s.length && !overlap(b, t)) b = remapSt(b, t);
    if (m && t.s.length && m.s && m.s.length && !overlap(m, t)) m = remapSt(m, t);
    return { b: b || {}, m, t };
  }
  // 見積から始まった案件の作業カード（qf-ops）
  function mergeSt(b, m, t, opt) {
    opt = opt || {};
    const ctx = { conflicts: [], pick: opt.pick, def: opt.def || 'm' };
    if (!t || !Array.isArray(t.s)) return { value: clone(m), conflicts: [] };   // まだだれも保存していない
    const p = prepSt(b, m, t, opt.tpl);
    return { value: merge3(p.b, p.m, p.t, [], ctx), conflicts: ctx.conflicts };
  }
  // 見積なしの進行（ops_jobs の行の一部＝{ title, customer, status, kind, preset_id, data }）
  function mergeJob(b, m, t, opt) {
    opt = opt || {};
    const ctx = { conflicts: [], pick: opt.pick, def: opt.def || 'm' };
    b = clone(b) || {}; m = clone(m) || {}; t = clone(t) || {};
    const bd = b.data || {}, md = m.data || {}, td = t.data || (t.data = {});
    // 作業カード：相手の行にまだ無ければ（画面がひな形を出しているだけ）base と同じとみなす。ひな形どうしなら id をそろえる
    const fix = (bs, ms, ts, set) => {
      if (!ms) return;
      if (!(ts && Array.isArray(ts.s))) { set(clone(bs || ms)); return; }
      const p = prepSt(bs, ms, ts, () => clone(bs || ms));
      return p;
    };
    const p0 = fix(bd.st, md.st, td.st, v => { td.st = v; });
    if (p0) { bd.st = p0.b; md.st = p0.m; }
    (md.ships || []).forEach(ms => {
      if (!ms || !ms.st) return;
      const bs = (bd.ships || []).find(x => x && x.id === ms.id), ts = (td.ships || []).find(x => x && x.id === ms.id);
      if (!ts) return;
      const p = fix(bs && bs.st, ms.st, ts.st, v => { ts.st = v; });
      if (p) { if (bs) bs.st = p.b; ms.st = p.m; }
    });
    return { value: merge3(b, m, t, [], ctx), conflicts: ctx.conflicts };
  }

  // ---------- ぶつかった所の名前（人に聞くもの・聞かないもの） ----------
  const STEP_F = { l: '作業の名前', d: '済み', due: '期限', who: '担当', wn: '待っている相手' };
  const DL_F = { d: '日付', t: '時刻', l: '名前', note: 'メモ' };
  const JOB_F = { title: '案件名', customer: 'お客様', status: '状態', pol: '積出港', pod: '揚げ港', dir: '輸出入', mode: '輸送モード', note: '社内メモ', coreId: 'REF#', coreId2: 'REF#（2 つ目）' };
  const CHG_F = { name: '料金の項目', qty: '料金の数量', unit: '料金の単位', ccy: '料金の通貨', price: '料金の単価' };
  // path から { what:'作業「ブッキング」の期限', kind:'s'|'dl'|'job' }。人に聞かない所は null
  function describe(c, mine, theirs, dlName) {
    const p = c.path, n = p.length;
    const at = (root, pp) => { let v = root; for (const k of pp) { if (Array.isArray(v)) v = v.find(x => x && String(x.id) === String(k)); else v = v && v[k]; if (v === undefined) return undefined; } return v; };
    const item = pp => at(mine, pp) || at(theirs, pp) || {};
    if (n >= 3 && p[n - 3] === 's' && STEP_F[p[n - 1]]) {
      const x = item(p.slice(0, n - 1));
      return { what: '作業「' + (x.l || '（名前なし）') + '」の' + STEP_F[p[n - 1]], kind: 's', f: p[n - 1] };
    }
    if (n >= 3 && p[n - 3] === 'dl' && DL_F[p[n - 1]]) {
      const x = item(p.slice(0, n - 1)), st = item(p.slice(0, n - 3));
      const nm = typeof dlName === 'function' ? dlName(st, x) : (x.l || x.k || '');
      return { what: 'チェックポイント「' + nm + '」の' + DL_F[p[n - 1]], kind: 'dl', f: p[n - 1] };
    }
    if (n >= 3 && p[n - 3] === 'charges' && CHG_F[p[n - 1]]) return { what: CHG_F[p[n - 1]], kind: 'job', f: p[n - 1] };
    if (n === 1 && JOB_F[p[0]]) return { what: JOB_F[p[0]], kind: 'job', f: p[0] };
    if (n === 2 && p[0] === 'data' && JOB_F[p[1]]) return { what: JOB_F[p[1]], kind: 'job', f: p[1] };
    return null;
  }
  function showVal(v, f) {
    if (f === 'd' && typeof v === 'boolean') return v ? '✓ 済み' : 'まだ';
    if (v === undefined || v === null || v === '') return '（空）';
    if (typeof v === 'boolean') return v ? 'はい' : 'いいえ';
    return String(v);
  }

  root.OpsMerge = { merge3: (b, m, t, opt) => { const ctx = { conflicts: [], pick: opt && opt.pick, def: (opt && opt.def) || 'm' }; return { value: merge3(b, m, t, [], ctx), conflicts: ctx.conflicts }; },
    mergeSt, mergeJob, remapSt, describe, showVal, same, sj };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.OpsMerge;
})(typeof window !== 'undefined' ? window : globalThis);
