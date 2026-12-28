// 🤖 メールから AI が読んだことを作業カードへ入れる（フォワーダー支援/js/quote/ops-ai.js）の試験
// 実行: node scripts/ops-mail-tests/ops-ai-test.js
const path = require('path');
const A = require(path.join(__dirname, '../../フォワーダー支援/js/quote/ops-ai.js'));
let pass = 0, fail = 0;
const ok = (c, n, x) => { if (c) pass++; else { fail++; console.log('✗ NG:', n, x === undefined ? '' : JSON.stringify(x)); } };
const NOW = '2026-12-13T10:00:00.000Z';
const mk = () => ({ tpl: 'exp-fcl', s: [{ id: 's1', l: 'ブッキング' }, { id: 's2', l: 'バンニング', dk: 'd2' }, { id: 's3', l: 'SI 提出', w: 'doing' }, { id: 's4', l: '本船出港', d: true }],
  dl: [{ id: 'd1', k: 'cy_open', d: '' }, { id: 'd2', k: 'cy_cut', d: '' }, { id: 'd3', k: 'etd', d: '2026-12-20' }] });
const row = (ai, o) => Object.assign({ id: 'c1', created_at: NOW, from: 'yamada@cust.jp', name: '山田', subject: 'Re: ブッキング', known: true, ai }, o || {});

{ // 締め切り：空は入れる・人の日付は候補・無い種類は足す・つないだ作業の期限もそろえる
  const st = mk();
  const r = A.apply(st, row({ dls: [{ k: 'cy_cut', g: -1, d: '2026-12-18', t: '12:00', q: 'CY カットは 12/18 正午です' }, { k: 'etd', g: -1, d: '2026-12-21', q: 'ETD 12/21' }, { k: 'vgm_cut', g: -1, d: '2026-12-17', q: 'VGM 12/17' }],
    steps: [{ id: 's1', a: 'done', q: 'ブッキング確定しました' }, { id: 's3', a: 'wait', wn: '山田', q: '確認します' }, { id: 's4', a: 'done', q: 'x' }, { id: 'zz', a: 'done', q: 'x' }] }), { now: NOW, mkDlId: () => 'dnew' });
  const cut = st.dl.find(x => x.id === 'd2');
  ok(cut.d === '2026-12-18' && cut.note === '12:00' && cut.ai && cut.ai.q === 'CY カットは 12/18 正午です' && cut.ai.f === '山田', '空の締め切りに入れて 🤖 札と根拠', cut);
  ok(st.s.find(x => x.id === 's2').due === '2026-12-18', 'つないだ作業の期限もそろえる');
  const etd = st.dl.find(x => x.id === 'd3');
  ok(etd.d === '2026-12-20' && !etd.ai && etd.aic && etd.aic.d === '2026-12-21', '人が入れた日付は上書きせず候補', etd);
  const vgm = st.dl.find(x => x.k === 'vgm_cut');
  ok(vgm && vgm.id === 'dnew' && vgm.d === '2026-12-17' && vgm.ai.add === 1, '無い種類の締め切りは足す（札に「足した」印）', vgm);
  const s1 = st.s.find(x => x.id === 's1');
  ok(s1.d && s1.by === A.AI_BY && s1.at === NOW && s1.ai.a === 'done' && s1.ai.q === 'ブッキング確定しました', '作業を済みに（AI の印・根拠）', s1);
  ok(st.s.find(x => x.id === 's3').w === 'doing' && !st.s.find(x => x.id === 's3').ai, '人が決めた状態（作業中）は返事待ちにしない');
  ok(st.mx.includes('c1') && r.changes.map(c => c.kind).join(',') === 'dl,dlcand,dl,done', '変えた内容の一覧・覚えたメール', r.changes);
  // 二度目は何もしない
  const r2 = A.apply(st, row({ dls: [{ k: 'cy_open', d: '2026-12-15', q: 'q' }] }), { now: NOW });
  ok(r2.skipped === 'done' && !st.dl.find(x => x.id === 'd1').d, '同じメールは二度入れない');
  // AI が入れたままの日付は、新しいメールで入れ替え・前の値は最初の値のまま
  A.apply(st, row({ dls: [{ k: 'cy_cut', g: -1, d: '2026-12-19', q: 'カットが 12/19 に変わりました' }] }, { id: 'c2' }), { now: NOW });
  ok(cut.d === '2026-12-19' && cut.ai.c === 'c2' && cut.ai.prev.d === '', 'AI が入れたままの日付は新しいメールで入れ替え', cut);
  // 元に戻す
  ok(A.undo(st, 'dl', 'd2', NOW) && cut.d === '' && !cut.ai && st.s.find(x => x.id === 's2').due === '', '元に戻す（日付・つないだ期限）');
  ok(A.undo(st, 'dl', 'dnew', NOW) && !st.dl.find(x => x.id === 'dnew'), '足した締め切りを元に戻すと消える');
  ok(A.undo(st, 's', 's1', NOW) && !s1.d && !s1.by && !s1.ai, '済みを元に戻す');
  ok(!A.undo(st, 's', 's1', NOW), '札が無いものは戻さない');
  // 候補を入れる・捨てる
  ok(A.takeCand(st, 'd3', NOW) && etd.d === '2026-12-21' && etd.ai && etd.ai.prev.d === '2026-12-20' && !etd.aic, '候補を入れる（札つき・前の値を覚える）');
  ok(A.confirm(st, 'dl', 'd3') && !etd.ai && etd.d === '2026-12-21', '確認したで札だけ外す');
}
{ // 返事待ち・未確認の差出人・往復
  const st = mk();
  const r = A.apply(st, row({ steps: [{ id: 's1', a: 'wait', wn: 'ABC 物流', q: '回答をお待ちください' }] }, { known: false }), { now: NOW });
  ok(r.skipped === 'unknown' && !st.s[0].w && !(st.mx || []).length, '未確認の差出人は自動では入れない（覚えもしない）');
  const r2 = A.apply(st, row({ steps: [{ id: 's1', a: 'wait', wn: 'ABC 物流', q: '回答をお待ちください' }] }, { known: false }), { now: NOW, force: true });
  ok(!r2.skipped && st.s[0].w === 'wait' && st.s[0].wn === 'ABC 物流' && st.s[0].ai.a === 'wait', '［反映する］なら入れる（返事待ち・相手）');
  ok(A.undo(st, 's', 's1') && !st.s[0].w && !st.s[0].wn, '返事待ちを元に戻す');
  const two = { tpl: 'exp-fcl+imp-fcl', s: [], dl: [{ id: 'a', k: 'eta', g: 0, d: '' }, { id: 'b', k: 'eta', g: 1, d: '' }] };
  A.apply(two, row({ dls: [{ k: 'eta', g: 1, d: '2027-01-05', q: '復路 ETA 1/5' }] }), { now: NOW });
  ok(!two.dl[0].d && two.dl[1].d === '2027-01-05', '往復の案件は復路の締め切りへ');
  const e = A.apply(mk(), row({ dls: [], steps: [] }), { now: NOW });
  ok(e.skipped === 'empty', '入れることが無いメール');
  ok(A.changeText({ kind: 'dl', k: 'cy_cut', g: 1, d: '2026-12-18' }, true) === '【復路】CY カットを 12/18 に' && A.changeText({ kind: 'wait', l: 'SI', wn: '山田' }) === '「SI」を返事待ち（山田）に', '変えた内容の文');
}
{ // ⛓ 締め切りとつなぐ・📅 作業の期限（2026-12）
  const st = { tpl: 'exp-fcl', s: [{ id: 'a', l: 'SI（船積指示）の提出' }, { id: 'b', l: 'バンニング', due: '2026-12-10' }, { id: 'c', l: 'インボイスの受け取り' }, { id: 'd', l: 'パッキングリストの受け取り', due: '2026-12-11' }, { id: 'e', l: '本船出港', d: true }],
    dl: [{ id: 'd1', k: 'cy_cut', d: '' }] };
  const r = A.apply(st, row({ dls: [{ k: 'si_cut', g: -1, d: '2026-12-16', q: 'SI カット 12/16' }, { k: 'cy_cut', g: -1, d: '2026-12-18', q: 'CY カット 12/18' }, { k: 'etd', g: -1, d: '2026-12-21', q: 'ETD 12/21' }],
    steps: [{ id: 'c', a: 'due', due: '2026-12-15', q: 'INV は 12/15 までに' }, { id: 'd', a: 'due', due: '2026-12-14', q: 'P/L は 12/14 までに' }, { id: 'a', a: 'due', due: '2026-12-12', q: 'SI は 12/12 までに' }] }), { now: NOW, mkDlId: (() => { let n = 0; return () => 'n' + (++n); })() });
  const a = st.s.find(x => x.id === 'a'), b = st.s.find(x => x.id === 'b'), c = st.s.find(x => x.id === 'c'), d = st.s.find(x => x.id === 'd'), e = st.s.find(x => x.id === 'e');
  const si = st.dl.find(x => x.k === 'si_cut');
  ok(a.dk === si.id && a.due === '2026-12-16' && a.aid && a.aid.how === 'link' && a.aid.q === 'SI カット 12/16', '⛓ 足した締め切りと名前の合う作業をつなぎ、期限をそろえる（🤖 札）', a);
  ok(!b.dk && b.due === '2026-12-10' && !b.aid, '⛓ 人が入れた期限が違う作業はつながない', b);
  ok(!e.dk, '⛓ 済みの作業はつながない');
  ok(c.due === '2026-12-15' && c.aid && c.aid.how === 'due' && c.aid.prev.due === '', '📅 作業の期限を入れる（🤖 札・前の値）', c);
  ok(d.due === '2026-12-11' && !d.aid, '📅 人が入れた期限は変えない', d);
  ok(a.due === '2026-12-16', '📅 締め切りとつないだ作業の期限は締め切りに従う');
  ok(r.changes.filter(x => x.kind === 'link').length === 1 && r.changes.some(x => x.kind === 'due') && r.changes.some(x => x.kind === 'duecand'), '変えた内容に link・due・duecand', r.changes);
  ok(A.changeText({ kind: 'link', l: 'SI', k: 'si_cut', g: 0, d: '2026-12-16' }) === '「SI」をSI カットとつなぎ、期限を 12/16 に' && /期限はメールでは 12\/14/.test(A.changeText({ kind: 'duecand', l: 'P/L', d: '2026-12-14' })), '変えた内容の文（つなぐ・期限）');
  // AI が入れたままの期限は新しいメールで入れ替え
  A.apply(st, row({ steps: [{ id: 'c', a: 'due', due: '2026-12-17', q: 'INV は 12/17 に延びます' }] }, { id: 'c2' }), { now: NOW });
  ok(c.due === '2026-12-17' && c.aid.c === 'c2' && c.aid.prev.due === '', '📅 AI が入れたままの期限は新しいメールで入れ替え');
  ok(A.undo(st, 'due', 'c', NOW) && c.due === '' && !c.aid, '📅 元に戻す（期限を前の値へ）');
  ok(A.undo(st, 'due', 'a', NOW) && !a.dk && a.due === '' && !a.aid, '⛓ 元に戻す（つなぎを外し期限も前へ）');
  ok(A.confirm(st, 'due', 'a') === false, '札が無いものは確認できない');
  // 足した締め切りを元に戻すと、つないだ作業も戻る
  const st2 = { tpl: 'exp-fcl', s: [{ id: 'x', l: 'SI（船積指示）の提出' }], dl: [] };
  A.apply(st2, row({ dls: [{ k: 'si_cut', g: -1, d: '2026-12-16', q: 'SI カット 12/16' }] }), { now: NOW, mkDlId: () => 'z1' });
  ok(st2.s[0].dk === 'z1' && A.undo(st2, 'dl', 'z1', NOW) && !st2.s[0].dk && st2.s[0].due === '' && !st2.s[0].aid, '⛓ 足した締め切りを元に戻すと、つないだ作業も戻る', st2.s[0]);
  // 往復：復路の締め切りは復路の作業とだけつなぐ
  const two = { tpl: 'exp-fcl+imp-fcl', s: [{ id: 'o', l: '【往路】本船の入港' }, { id: 'p', l: '【復路】本船の入港' }], dl: [{ id: 'e0', k: 'eta', g: 0, d: '' }, { id: 'e1', k: 'eta', g: 1, d: '' }] };
  A.apply(two, row({ dls: [{ k: 'eta', g: 1, d: '2027-01-05', q: '復路 ETA 1/5' }] }), { now: NOW });
  ok(!two.s[0].dk && two.s[1].dk === 'e1' && two.s[1].due === '2027-01-05', '⛓ 往復の案件は同じ側の作業とだけつなぐ', two.s);
}
{ // 📦 分納の読み分け：famPlan／famOpen
  const ai = { fam: { self: 1, ns: [1, 2] }, dls: [{ k: 'cy_cut', g: -1, d: '2026-12-22', q: 'a', sp: '2' }, { k: 'eta', g: -1, d: '2027-01-05', q: 'b', sp: 'all' }, { k: 'etd', g: -1, d: '2026-12-25', q: 'c', sp: '?' }],
    steps: [{ id: 's1', l: '【往路】SI 受領', a: 'done', q: 'd', sp: '1' }, { id: 's1', l: '【往路】SI 受領', a: 'done', q: 'e', sp: '2' }, { id: 's2', l: '通関', a: 'done', q: 'f', sp: '2' }] };
  const m1 = { n: 1, st: { s: [{ id: 's1', l: '【往路】SI 受領' }] } }, m2 = { n: 2, st: { s: [{ id: 'x9', l: 'SI 受領' }] } };
  let p = A.famPlan({ id: 'c9', ai }, [m1, m2], {});
  const p1 = p.find(x => x.n === 1), p2 = p.find(x => x.n === 2);
  ok(p.length === 2 && p1.id === 'c9' && p1.dls.map(x => x.k).join() === 'eta' && p1.steps.map(x => x.id + x.q).join() === 's1d', '分納：分納1 には 1 と all だけ', p1);
  ok(p2.id === 'c9' && p2.dls.map(x => x.k).join() === 'cy_cut,eta' && p2.steps.map(x => x.id + x.q).join() === 'x9e', '分納：分納2 は作業を同じ名前（往路の印を除く）の x9 に置き換え・名前の無い作業は入れない', p2);
  ok(A.famOpen(ai, {}).join() === 'd2', '分納：だれも決めていない ? は d2');
  p = A.famPlan({ id: 'c9', ai }, [m1, m2], { d2: { to: '2' } });
  const r2 = p.find(x => x.n === 2 && x.id === 'c9~d2');
  ok(r2 && r2.dls.length === 1 && r2.dls[0].k === 'etd' && !p.some(x => x.n === 1 && x.id === 'c9~d2') && A.famOpen(ai, { d2: { to: '2' } }).length === 0, '分納：人が決めた ? は「id~d2」で分納2 へ', p);
  ok(!A.famPlan({ id: 'c9', ai }, [m1, m2], { d2: { to: 'none' } }).some(x => /~/.test(x.id)), '分納：［入れない］はどこにも入れない');
  ok(A.famPlan({ id: 'c9', ai: { dls: [], steps: [] } }, [m1], {}).length === 0, '分納：fam が無ければ何もしない');
  const st2 = JSON.parse(JSON.stringify(m2.st)); st2.tpl = 'exp-fcl'; st2.dl = [{ id: 'q1', k: 'cy_cut', d: '' }];
  A.apply(st2, row({ dls: p2.dls, steps: p2.steps }, { id: p2.id }), { now: NOW, mkDlId: () => 'qn' });
  ok(st2.dl.find(x => x.id === 'q1').d === '2026-12-22' && st2.s[0].d === true && st2.mx.includes('c9'), '分納：分けた結果を apply で分納2 に入れられる', st2);
}
{ // ⚠ おかしな日付は入れずに候補（2026-12・打ち間違いの対策）
  const base = () => ({ tpl: 'exp-fcl', s: [{ id: 's1', l: 'バンニング' }, { id: 's2', l: 'SI 提出' }], dl: [{ id: 'd1', k: 'cy_cut', d: '' }, { id: 'd2', k: 'etd', d: '2026-12-20' }] });
  // カットが ETD より後
  let st = base(), r = A.apply(st, row({ dls: [{ k: 'cy_cut', g: -1, d: '2026-12-28', q: 'カットは 12/28 です' }] }), { now: NOW });
  let cut = st.dl.find(x => x.id === 'd1');
  ok(cut.d === '' && cut.aic && cut.aic.d === '2026-12-28' && /ETD（12\/20）より後/.test(cut.aic.why) && r.changes[0].kind === 'dlodd', 'カットが ETD より後 → 入れずに候補（理由つき）', cut);
  ok(!st.s[0].dk && !st.s[0].due, 'おかしな日付では作業とつながない');
  ok(/⚠ ETD（12\/20）より後になります。入れずに候補/.test(A.changeText(r.changes[0])), '変えた内容の文に理由', A.changeText(r.changes[0]));
  ok(A.takeCand(st, 'd1', NOW) && cut.d === '2026-12-28' && cut.ai && !cut.aic, '候補は［こちらにする］で入れられる');
  // ETA が ETD より前
  st = base(); A.apply(st, row({ dls: [{ k: 'eta', g: -1, d: '2026-12-10', q: 'ETA 12/10' }] }), { now: NOW, mkDlId: () => 'dn' });
  const eta = st.dl.find(x => x.k === 'eta');
  ok(eta && eta.d === '' && eta.aic && eta.aic.add === 1 && /ETD（12\/20）より前/.test(eta.aic.why), '欄の無い締め切りは、空の欄に候補だけ置く', eta);
  ok(A.dropCand(st, 'dn') && !st.dl.find(x => x.k === 'eta'), '［このままにする］で、候補のために足した欄は消える');
  // 届いた日より 7 日以上前・180 日より先
  st = base(); A.apply(st, row({ dls: [{ k: 'cy_cut', g: -1, d: '2026-12-01', q: 'x' }] }), { now: NOW });
  ok(st.dl[0].d === '' && /より前の日付/.test((st.dl[0].aic || {}).why || ''), '届いた日より前の日付は候補', st.dl[0]);
  st = base(); A.apply(st, row({ dls: [{ k: 'cy_cut', g: -1, d: '2027-12-18', q: 'x' }] }), { now: NOW });
  ok(st.dl[0].d === '' && /年の打ち間違い/.test((st.dl[0].aic || {}).why || ''), 'ずいぶん先の日付（年の打ち間違い）は候補', st.dl[0]);
  // AI が入れたままの日付から大きくずれる
  st = base(); A.apply(st, row({ dls: [{ k: 'cy_cut', g: -1, d: '2026-12-18', q: 'a' }] }), { now: NOW });
  A.apply(st, row({ dls: [{ k: 'cy_cut', g: -1, d: '2026-11-18', q: 'b' }] }, { id: 'c2' }), { now: NOW });
  ok(st.dl[0].d === '2026-12-18' && st.dl[0].aic && /前の日付/.test(st.dl[0].aic.why + ''), 'AI の日付から大きくずれるものは候補（前の日付は残す）', st.dl[0]);
  // ふつうの日付は今までどおり入る
  st = base(); A.apply(st, row({ dls: [{ k: 'cy_cut', g: -1, d: '2026-12-18', q: 'a' }] }), { now: NOW });
  ok(st.dl[0].d === '2026-12-18' && !st.dl[0].aic, 'ふつうの日付はそのまま入る');
  // 往復は同じ側どうしで比べる
  const two = { tpl: 'exp-fcl+imp-fcl', s: [], dl: [{ id: 'a', k: 'etd', g: 0, d: '2026-12-20' }, { id: 'b', k: 'cy_cut', g: 1, d: '' }] };
  A.apply(two, row({ dls: [{ k: 'cy_cut', g: 1, d: '2026-12-28', q: 'x' }] }), { now: NOW });
  ok(two.dl[1].d === '2026-12-28', '往復：ほかの側（往路）の ETD とは比べない', two.dl);
  // 作業の期限も同じ
  st = base(); r = A.apply(st, row({ steps: [{ id: 's2', a: 'due', due: '2026-10-01', q: 'x' }] }), { now: NOW });
  ok(!st.s[1].due && r.changes[0].kind === 'duecand' && r.changes[0].why, '作業の期限：おかしな日付は入れない', r.changes);
}
{ // ↩ 訂正のメール（2026-12）
  const st = { tpl: 'exp-fcl', s: [{ id: 's1', l: 'バンニング' }, { id: 's2', l: 'SI 提出' }, { id: 's3', l: '請求書' }], dl: [{ id: 'd1', k: 'cy_cut', d: '' }, { id: 'd2', k: 'etd', d: '2026-12-20' }] };
  A.apply(st, row({ dls: [{ k: 'cy_cut', g: -1, d: '2026-12-18', q: 'a' }], steps: [{ id: 's2', a: 'done', q: 'SI 送りました' }] }), { now: NOW });
  st.s[2].d = true; st.s[2].by = 'me@x';
  const r = A.apply(st, row({ dls: [], steps: [], fix: { on: 1, q: '先ほどのメールは誤りです', dls: [{ k: 'cy_cut', g: -1, q: '先ほどのメールは誤りです' }, { k: 'etd', g: -1, q: '先ほどのメールは誤りです' }], steps: [{ id: 's2', q: 'SI はまだでした' }, { id: 's3', q: '請求書もまだ' }] } }, { id: 'c3' }), { now: NOW });
  ok(st.dl[0].d === '' && !st.dl[0].ai, '訂正：AI が入れたままの日付は元に戻す', st.dl[0]);
  ok(st.dl[1].d === '2026-12-20' && st.dl[1].aiw && st.dl[1].aiw.q === '先ほどのメールは誤りです', '訂正：人の日付は変えず ⚠ の知らせ', st.dl[1]);
  ok(!st.s[1].d && !st.s[1].ai, '訂正：AI が済みにした作業は元に戻す', st.s[1]);
  ok(st.s[2].d === true && st.s[2].aiw, '訂正：人が済みにした作業は変えず ⚠', st.s[2]);
  ok(r.changes.map(c => c.kind).join() === 'retract,warn,sretract,swarn' && st.mx.includes('c3'), '訂正：変えた内容', r.changes);
  ok(A.warnOk(st, 'dl', 'd2') && !st.dl[1].aiw && A.warnOk(st, 's', 's3') && !st.s[2].aiw, '［✓ 確かめた］で知らせを外す');
  // 訂正で新しい日付も書いてある：人の日付と違えば候補（理由「訂正」）・大きくずれても候補にしない
  const st2 = { tpl: 'exp-fcl', s: [], dl: [{ id: 'e', k: 'etd', d: '2026-12-20' }, { id: 'c', k: 'cy_cut', d: '' }] };
  A.apply(st2, row({ dls: [{ k: 'cy_cut', g: -1, d: '2026-12-16', q: 'a' }] }), { now: NOW });
  A.apply(st2, row({ dls: [{ k: 'cy_cut', g: -1, d: '2026-12-17', q: '正しくは 12/17' }], fix: { on: 1, q: '正しくは 12/17', dls: [{ k: 'cy_cut', g: -1, q: '正しくは 12/17' }], steps: [] } }, { id: 'c4' }), { now: NOW });
  ok(st2.dl[1].d === '2026-12-17' && st2.dl[1].ai && st2.dl[1].ai.c === 'c4', '訂正＋新しい日付：取り消してから新しい日付を入れる', st2.dl[1]);
  A.apply(st2, row({ dls: [{ k: 'etd', g: -1, d: '2026-12-21', q: '正しくは 12/21' }], fix: { on: 1, q: '正しくは 12/21', dls: [], steps: [] } }, { id: 'c5' }), { now: NOW });
  ok(st2.dl[0].d === '2026-12-20' && st2.dl[0].aic && st2.dl[0].aic.why === '訂正のメールです', '訂正＋人の日付と違う → 候補（理由「訂正」）', st2.dl[0]);
  // 分納：訂正も分納ごとに分ける（? は入れない）
  const ai = { fam: { self: 1, ns: [1, 2] }, dls: [], steps: [], fix: { on: 1, q: 'q', dls: [{ k: 'cy_cut', g: -1, q: 'q', sp: '2' }, { k: 'etd', g: -1, q: 'q', sp: '?' }], steps: [] } };
  const p = A.famPlan({ id: 'c9', ai }, [{ n: 1, st: { s: [] } }, { n: 2, st: { s: [] } }], {});
  ok(p.length === 1 && p[0].n === 2 && p[0].fdls.map(x => x.k).join() === 'cy_cut', '分納：訂正は分かる分納だけへ', p);
}
{ // 📦 まとめた分納（2026-12）：「全部の分納」はメールを読んだときにあった分納だけ・まとめた進行は元の分納の話を受け持つ
  const st = () => ({ s: [{ id: 'x1', l: '書類の受領' }] });
  const m3 = { n: 3, st: st(), al: [3, 1, 2], since: '2026-12-18T05:30:00Z' }, m4 = { n: 4, st: st() }, m5 = { n: 5, st: st() };
  // まとめる前（分納1・2 のとき）に読んだ「全部の分納」のメール → あとから作った分納4・5 には入れない
  const old = { fam: { self: 2, ns: [1, 2] }, dls: [{ k: 'si_cut', g: -1, d: '2026-12-23', q: 'q', sp: 'all' }, { k: 'eta', g: -1, d: '2027-01-01', q: 'q', sp: '2' }, { k: 'etd', g: -1, d: '2026-12-20', q: 'q', sp: '?' }], steps: [{ id: 's9', l: '書類の受領', a: 'wait', q: 'q', sp: 'all' }] };
  let p = A.famPlan({ id: 'c1', ai: old }, [m3, m4, m5], {});
  ok(!p.some(x => x.n === 4 || x.n === 5), 'まとめた分納：あとから作った分納に「全部の分納」を入れない', p);
  ok(p.length === 0, 'まとめた分納：まとめる前のメール（元の分納に入れ済み）は自動ではまとめた進行に入れない', p);
  // まとめる前のメールの ? を、まとめたあとに人が「分納1」と選んだ → まとめた進行へ
  p = A.famPlan({ id: 'c1', ai: old }, [m3, m4, m5], { d2: { to: '1', at: '2026-12-28T00:00:00Z' } });
  ok(p.length === 1 && p[0].n === 3 && p[0].id === 'c1~d2' && p[0].dls[0].k === 'etd', 'まとめた分納：あとで人が選んだ元の分納の話はまとめた進行へ', p);
  // まとめる前に人が選んだもの（元の分納に入れ済み）はもう一度入れない
  ok(A.famPlan({ id: 'c1', ai: old }, [m3, m4, m5], { d2: { to: '1', at: '2026-12-17T00:00:00Z' } }).length === 0, 'まとめた分納：まとめる前に選んだものは入れ直さない');
  // まとめたあとに読んだメール（ns に 3 がある）は今までどおり
  const now = { fam: { self: 3, ns: [3, 4, 5] }, dls: [{ k: 'etd', g: -1, d: '2026-12-30', q: 'q', sp: '3' }, { k: 'si_cut', g: -1, d: '2026-12-24', q: 'q', sp: 'all' }], steps: [] };
  p = A.famPlan({ id: 'c2', ai: now }, [m3, m4, m5], {});
  ok(p.length === 3 && p.find(x => x.n === 3).dls.length === 2 && p.find(x => x.n === 4).dls.length === 1, 'まとめた分納：まとめたあとのメールは今までどおり分ける', p);
  // 元の分納 1・2 の話が 1 通に両方あっても、同じ締め切りは 1 つだけ
  const both = { fam: { self: 1, ns: [1, 2] }, dls: [{ k: 'eta', g: -1, d: '2027-01-01', q: 'a', sp: '?' }, { k: 'eta', g: -1, d: '2027-01-02', q: 'b', sp: '?' }], steps: [] };
  p = A.famPlan({ id: 'c3', ai: both }, [m3], { d0: { to: 'all', at: '2026-12-28T00:00:00Z' }, d1: { to: '2', at: '2026-12-28T00:00:00Z' } });
  ok(p.length === 2 && p.every(x => x.n === 3), 'まとめた分納：人が選んだものはまとめた進行へ（選んだものごと）', p);
}
console.log(`\n${fail ? '❌' : '✅'} ops-ai：${pass} 件 OK / ${fail} 件 NG`);
process.exit(fail ? 1 : 0);
