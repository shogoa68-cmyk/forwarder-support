// 🕘 作業カードの変更履歴（js/quote/ops-hist.js）の試験：node scripts/ops-mail-tests/ops-hist-test.js
const H = require('../../フォワーダー支援/js/quote/ops-hist.js');
const OA = require('../../フォワーダー支援/js/quote/ops-ai.js');
let pass = 0, fail = 0;
const ok = (c, n, x) => { if (c) pass++; else { fail++; console.log('✗ NG:', n, x === undefined ? '' : JSON.stringify(x)); } };
const clone = o => JSON.parse(JSON.stringify(o));
const lab = (st, x) => OA.DL_NAMES[x.k] || x.l || x.k;
const base = { tpl: 'exp-fcl', s: [{ id: 's1', l: 'ブッキング' }, { id: 's2', l: 'SI 提出' }], dl: [{ id: 'd1', k: 'etd', d: '2026-12-18' }] };

// 人が直す
let a = clone(base); a.s[0].d = true; a.dl[0].d = '2026-12-20'; a.s[1].w = 'wait'; a.s[1].wn = '山田様';
let r = H.diff(base, a, { dlLabel: lab });
ok(r.length === 3 && r.every(x => x.kind === 'edit'), '人：3 つの変更', r);
ok(r.some(x => x.item === '📅 ETD' && x.from === '12/18' && x.to === '12/20'), '人：締め切りの日付', r);
ok(r.some(x => x.item === '☑ ブッキング' && x.from === '未着手' && x.to === '済み'), '人：作業を済みに', r);
ok(r.some(x => x.item === '☑ SI 提出' && x.to === '返事待ち（山田様）'), '人：返事待ち（相手つき）', r);
ok(H.diff(base, clone(base)).length === 0, '変わっていなければ何も無い');

// AI が入れる → 元に戻す
const row = { id: 'C1', name: '山田', subject: 'Re', ai: { dls: [{ k: 'cy_cut', g: -1, d: '2026-12-16', q: 'CY カット 12/16' }, { k: 'etd', g: -1, d: '2026-12-21', q: 'ETD 12/21' }], steps: [{ id: 's1', a: 'done', q: '確定しました' }] } };
const hum = clone(base); hum.dl[0].d = ''; // ETD は空 → AI が入れる
const ai1 = clone(hum); OA.apply(ai1, row, { mkDlId: () => 'd9' });
r = H.diff(hum, ai1, { dlLabel: lab });
ok(r.length === 3 && r.every(x => x.kind === 'ai' && x.c === 'C1' && x.f === '山田'), 'AI：3 つとも 🤖・根拠のメール・差出人', r);
ok(r.some(x => x.item === '📅 CY カット' && x.from === '' && x.to === '12/16' && x.q === 'CY カット 12/16'), 'AI：新しい締め切り（前は空）・根拠の文', r);
ok(r.some(x => x.item === '📅 ETD' && x.from === '未定' && x.to === '12/21'), 'AI：空の締め切りに入れた', r);
const un = clone(ai1); OA.undo(un, 'dl', 'd1'); OA.undo(un, 'step', 's1'); OA.undo(un, 'dl', 'd9');
r = H.diff(ai1, un, { dlLabel: lab });
ok(r.length === 3 && r.every(x => x.kind === 'undo'), '元に戻す：3 つとも ↩', r);
ok(r.some(x => x.item === '📅 CY カット' && x.to === '（消した）'), '元に戻す：AI が足した締め切りは消える', r);
const conf = clone(ai1); OA.confirm(conf, 'dl', 'd1');
ok(H.diff(ai1, conf).length === 0, '［✓ 確認した］は値が変わらないので記録しない');
const hfix = clone(ai1); const d1 = hfix.dl.find(x => x.id === 'd1'); OA.clearTag(d1); d1.d = '2026-12-25';
r = H.diff(ai1, hfix, { dlLabel: lab });
ok(r.length === 1 && r[0].kind === 'edit' && r[0].from === '12/21' && r[0].to === '12/25', 'AI の値を人が直したら ✏', r);
// まだ保存していない（前が無い）
r = H.diff(null, ai1, { dlLabel: lab });
ok(r.every(x => !/作業を追加/.test(x.to)), '前が無いときは作業の追加を数えない', r);
// 多すぎるときは MAX まで
const big = { s: Array.from({ length: 50 }, (_, i) => ({ id: 'x' + i, l: 'w' + i })) }, big2 = clone(big); big2.s.forEach(x => { x.d = true; });
ok(H.diff(big, big2).length === H.MAX, '1 回の保存で最大 ' + H.MAX + ' 行');
console.log((fail ? '❌' : '✅') + ' ops-hist：' + pass + ' 件 OK / ' + fail + ' 件 NG');
process.exit(fail ? 1 : 0);
