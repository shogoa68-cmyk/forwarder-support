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
console.log(`\n${fail ? '❌' : '✅'} ops-ai：${pass} 件 OK / ${fail} 件 NG`);
process.exit(fail ? 1 : 0);
