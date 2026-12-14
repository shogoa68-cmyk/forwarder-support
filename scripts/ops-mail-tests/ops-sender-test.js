// 👤 差出人の判定（フォワーダー支援/js/quote/ops-sender.js）の試験
// 実行: node scripts/ops-mail-tests/ops-sender-test.js
const path = require('path');
const S = require(path.join(__dirname, '../../フォワーダー支援/js/quote/ops-sender.js'));
let pass = 0, fail = 0;
const ok = (c, n, x) => { if (c) pass++; else { fail++; console.log('✗ NG:', n, x === undefined ? '' : JSON.stringify(x)); } };
const idx = S.build({
  team: ['tanaka@fwd.co.jp', 'me@gmail.com'], nameOf: e => ({ 'tanaka@fwd.co.jp': '田中' })[e] || '',
  masters: {
    customer: [{ value: 'ABC 商事', details: { contacts: [{ name: '山田 太郎', email: 'Yamada@abc.co.jp' }, { name: '鈴木', email: 'suzuki@gmail.com' }] } }],
    sv: [{ value: 'XX 運送', details: { contacts: [{ name: '佐藤', email: 'sato@xx-unso.jp', honor: 'none' }] } }],
  },
});
const ctx = { cust: ['ABC商事'], sv: ['XX 運送'], canon: (f, v) => v.replace(/\s+/g, '') };
const OK = { spf: 'pass', dkim: 'pass', dmarc: 'pass', ok: true };
let r = S.who({ from: 'tanaka@fwd.co.jp', name: '田中', auth: OK }, idx, ctx);
ok(r.role === 'team' && r.auto && S.label(r).t === '自社：田中', '自社のメンバー', r);
r = S.who({ from: 'yamada@abc.co.jp', name: 'Yamada', auth: OK }, idx, ctx);
ok(r.role === 'contact' && r.company === 'ABC 商事' && r.person === '山田 太郎' && r.inCase === true && r.auto, 'マスターの担当者（大文字小文字は無視・表記ゆれの案件名）', r);
ok(S.label(r).t === 'お客様：ABC 商事 山田 太郎 様', '担当者の札', S.label(r));
r = S.who({ from: 'kato@abc.co.jp', name: '加藤', auth: OK }, idx, ctx);
ok(r.role === 'domain' && r.company === 'ABC 商事' && /ABC 商事の方（加藤・担当者は未登録）/.test(S.label(r).t), '同じドメインの会社（担当者は未登録）', S.label(r));
r = S.who({ from: 'other@gmail.com', name: 'x', auth: OK }, idx, ctx);
ok(r.role === '' && !r.auto && S.label(r).t === 'だれか分かりません', 'フリーメールのドメインでは会社を判定しない', r);
r = S.who({ from: 'suzuki@gmail.com', name: '鈴木', auth: OK }, idx, ctx);
ok(r.role === 'contact' && r.company === 'ABC 商事', 'フリーメールでも担当者のアドレスそのものなら分かる', r);
r = S.who({ from: 'sato@xx-unso.jp', name: '佐藤', auth: { spf: 'fail', dkim: 'none', dmarc: 'fail', ok: false } }, idx, ctx);
ok(r.role === 'contact' && r.auth === 'ng' && !r.auto, '送信元の確認に失敗したら自動では入れない', r);
ok(S.label(r).t === 'サブコン：XX 運送 佐藤', '敬称なしの担当者', S.label(r));
r = S.who({ from: 'sato@xx-unso.jp', name: '佐藤', auth: { spf: '', dkim: '', dmarc: '', ok: false } }, idx, ctx);
ok(r.auth === '' && !r.auto, '送信元を確かめられないときも自動では入れない', r);
r = S.who({ from: 'yamada@abc-shoji.jp', name: '山田 太郎', auth: OK, known: true }, idx, ctx);
ok(r.warn.length && r.warn[0].k === 'name' && r.warn[0].company === 'ABC 商事' && !r.auto, '名前は登録の担当者なのにアドレスが違う（なりすましの疑い）', r);
r = S.who({ from: 'yamada@abc.co.jp', name: '山田', auth: OK }, idx, { cust: ['別の会社'], sv: [], canon: (f, v) => v });
ok(r.inCase === false && !r.auto, 'この案件の関係者でない会社は自動では入れない', r);
r = S.who({ from: 'yamada@abc.co.jp', name: '山田', auth: OK }, idx, {});
ok(r.inCase === null && r.auto, '案件の関係者が分からないときは止めない', r);
r = S.who({ from: 'z@q.jp', name: 'z', known: true }, idx, ctx);
ok(r.role === 'thread' && r.auto, '送信元の確かめが付く前のメールは、受け口の「知っている」で決める', r);
r = S.who({ from: 'z@q.jp', name: 'z', known: false }, idx, ctx);
ok(!r.auto, '知らない差出人（確かめの付く前）', r);
r = S.who({ from: 'new@fwd.co.jp', name: '新人', auth: OK }, idx, ctx);
ok(r.role === 'teamdom' && r.auto, '自社のドメイン（名簿に無い人）', r);
{
  const idx2 = S.build({ team: ['me@gmail.com'], own: { domains: ['@JCTyo.co.jp', 'gmail.com'], addrs: ['boss@yahoo.co.jp'] } });
  let q = S.who({ from: 's-aoki@jctyo.co.jp', name: '青木', auth: OK }, idx2, {});
  ok(q.role === 'teamdom' && q.auto && S.label(q).t === '自社：青木', '自社として登録したドメイン', [q, S.label(q)]);
  q = S.who({ from: 'boss@yahoo.co.jp', name: '社長', auth: OK }, idx2, {});
  ok(q.role === 'teamdom', '自社として登録したアドレス（フリーメール）', q);
  q = S.who({ from: 'x@gmail.com', name: 'x', auth: OK }, idx2, {});
  ok(q.role !== 'teamdom', 'フリーメールのドメインは自社にしない', q);
}
console.log(`\n${fail ? '❌' : '✅'} ops-sender：${pass} 件 OK / ${fail} 件 NG`);
process.exit(fail ? 1 : 0);
