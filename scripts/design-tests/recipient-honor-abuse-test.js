// 宛先の敬称（意地悪テスト・2026-12-20）：ブラウザなしで preview.js の敬称の関数だけを取り出して確かめる。
//   ① 全角で打った「Ｍｒ．Ｓｍｉｔｈ」、点の後ろに空白の無い「Mr.Smith」に「様」を重ねない
//   ② 「ご担当者各位」「山田部長」「山田サマ」に「様」を重ねない（二重の敬称にしない）
//   ③ 敬称の無い名前は従来どおり「様」が付く・マスター／案件の選択も従来どおり
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../../フォワーダー支援/js/quote/preview.js'), 'utf8');
function grab(name) {
  const i = src.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('not found: ' + name);
  let d = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } }
}
// 関数の前にある定数（HONOR_JA など）も取り出す
const consts = (src.match(/^\s*const HONOR_JA[^\n]*\n/m) || [''])[0] + (src.match(/^\s*const PN_HONOR_RE[^\n]*\n/m) || [''])[0] + (src.match(/^\s*const _pnHas[^\n]*\n/m) || [''])[0];
const fields = {};
const master = { details: { contacts: [{ name: '佐藤花子', honor: '殿' }] } };
const ctx = {
  document: { getElementById: id => (id in fields ? { value: fields[id] } : null) },
  window: { mdGet: (f, n) => (n === 'テスト商事' ? master : null), mdContactsOf: d => d.contacts },
};
vm.createContext(ctx);
vm.runInContext(consts + ['formatPersonWithHonorific', 'getRecipientContact', 'getRecipientHonor', 'formatRecipientPerson'].map(grab).join('\n'), ctx);
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n, JSON.stringify(x)); } };
const R = (co, pn) => vm.runInContext('formatRecipientPerson(' + JSON.stringify(co) + ',' + JSON.stringify(pn) + ')', ctx);
const P = pn => vm.runInContext('formatPersonWithHonorific(' + JSON.stringify(pn) + ')', ctx);
const H = (co, pn) => vm.runInContext('getRecipientHonor(' + JSON.stringify(co) + ',' + JSON.stringify(pn) + ').pnHas', ctx);

ok('敬称の無い名前には「様」（宛先）', R('A社', '山田太郎') === '山田太郎 様', R('A社', '山田太郎'));
ok('敬称の無い名前には「様」（一覧の表示）', P('山田太郎') === '山田太郎 様', P('山田太郎'));
ok('「山田様」には重ねない', R('A社', '山田様') === '山田様');
ok('全角の「Ｍｒ．Ｓｍｉｔｈ」に「様」を重ねない（宛先）', R('A社', 'Ｍｒ．Ｓｍｉｔｈ') === 'Ｍｒ．Ｓｍｉｔｈ', R('A社', 'Ｍｒ．Ｓｍｉｔｈ'));
ok('「Mr.Smith」（空白なし）に「様」を重ねない（宛先）', R('A社', 'Mr.Smith') === 'Mr.Smith', R('A社', 'Mr.Smith'));
ok('「Mr. Smith」は一覧の表示でも「様」を重ねない', P('Mr. Smith') === 'Mr. Smith', P('Mr. Smith'));
ok('「ご担当者各位」に「様」を重ねない（宛先）', R('A社', 'ご担当者各位') === 'ご担当者各位', R('A社', 'ご担当者各位'));
ok('「ご担当者各位」に「様」を重ねない（一覧の表示）', P('ご担当者各位') === 'ご担当者各位', P('ご担当者各位'));
ok('「山田部長」に「様」を重ねない（宛先）', R('A社', '山田部長') === '山田部長', R('A社', '山田部長'));
ok('「山田サマ」に「様」を重ねない（宛先）', R('A社', '山田サマ') === '山田サマ', R('A社', '山田サマ'));
ok('「Dear Mr. Smith」に「様」を重ねない', H('A社', 'Dear Mr. Smith') === true, H('A社', 'Dear Mr. Smith'));
ok('「Mrs Brown」（点なし）は敬称つき', H('A社', 'Mrs Brown') === true);
ok('「Mrsmith」のような名前は敬称ありとみなさない', H('A社', 'Mrsmith') === false);
ok('マスターの担当者の敬称（殿）を使う', R('テスト商事', '佐藤 花子') === '佐藤 花子 殿', R('テスト商事', '佐藤 花子'));
fields['qf-person-honor'] = 'none';
ok('案件で「付けない」を選ぶと名前だけ', R('テスト商事', '佐藤花子') === '佐藤花子');
delete fields['qf-person-honor'];
ok('空の名前は空', R('A社', '') === '' && P('') === '');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
