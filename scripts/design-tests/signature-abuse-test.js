// マスター詳細の「✍️ 署名から追加」（担当者の署名の読み取り・mcParseSignature）の意地悪テスト（2026-12-29）：ブラウザなしで動かす。
//   ①カタカナの読みを漢字の名前より先に書くと、カタカナが氏名になり、漢字の名前が「振り分けなかった行」に回っていた
//   ②「山田 太郎 様」「山田様」の敬称が氏名に残っていた（表示で「様」を足すので「山田様様」になる）
//   ③「山田 太郎（Taro Yamada）」「山田 太郎 / Taro Yamada」の英語の名前を読めず、氏名が欠けたり振り分けなかった行に回っていた
//   ④「テスト株式会社 営業部 部長 山田 太郎」の名前が会社名に入っていた
//   ⑤メールアドレス・電話を読み取れた行も「mailto:」「<>」「;」「内線123」が残ると、行ごと「振り分けなかった行」に出ていた
// 架空の名前・番号だけを使う。
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = { console, setTimeout }; ctx.window = ctx;
ctx.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, readyState: 'complete' };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../フォワーダー支援/js/master-card.js'), 'utf8'), ctx);
const P = (t) => ctx.mcParseSignature(t);
let pass = 0, fail = 0;
const eq = (n, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n, JSON.stringify(a), '期待', JSON.stringify(b)); } };
let r;
r = P('ヤマダ タロウ\n山田 太郎');
eq('①カタカナの読みが先：氏名は漢字', r.name, '山田 太郎'); eq('①読みはふりがなへ', r.furigana, 'やまだ たろう'); eq('①振り分けなかった行なし', r.unused, []);
r = P('ヤマダ タロウ');
eq('①カタカナだけなら今までどおり氏名', r.name, 'ヤマダ タロウ');
eq('②「山田 太郎 様」', P('山田 太郎 様').name, '山田 太郎');
eq('②「山田様」', P('山田様').name, '山田');
eq('②「山田太郎殿」', P('山田太郎殿').name, '山田太郎');
r = P('山田 太郎（Taro Yamada）');
eq('③括弧の英語名：氏名', r.name, '山田 太郎'); eq('③括弧の英語名：英語表記', r.nameEn, 'Taro Yamada'); eq('③振り分けなかった行なし', r.unused, []);
r = P('山田 太郎 / Taro Yamada');
eq('③「/」の後ろの英語名', r.nameEn, 'Taro Yamada'); eq('③「/」でも氏名', r.name, '山田 太郎'); eq('③「/」振り分けなかった行なし', r.unused, []);
r = P('Taro Yamada (Mr.)');
eq('③「(Mr.)」つきの英語名', r.nameEn, 'Taro Yamada');
r = P('テスト株式会社 営業部 部長 山田 太郎');
eq('④会社名に名前を入れない', r.company, 'テスト株式会社'); eq('④氏名', r.name, '山田 太郎'); eq('④部署', r.dept, '営業部'); eq('④役職', r.title, '部長');
eq('④今までどおり「株式会社 テスト」は会社名', P('株式会社 テスト').company, '株式会社 テスト');
eq('④今までどおり「ABC Logistics Co., Ltd.」', P('ABC Logistics Co., Ltd.').company, 'ABC Logistics Co., Ltd.');
r = P('mailto:taro@example.co.jp'); eq('⑤mailto:', [r.email, r.unused], ['taro@example.co.jp', []]);
r = P('<taro@example.co.jp>'); eq('⑤<>', [r.email, r.unused], ['taro@example.co.jp', []]);
r = P('taro@example.co.jp.'); eq('⑤末尾の点', [r.email, r.unused], ['taro@example.co.jp', []]);
r = P('E-mail: taro@example.co.jp; jiro@example.co.jp'); eq('⑤「;」区切りの 2 つ', [r.email, r.other, r.unused], ['taro@example.co.jp', 'jiro@example.co.jp', []]);
r = P('TEL：03-1234-5678（代表） 内線123'); eq('⑤内線は電話につける', [r.phone, r.unused], ['03-1234-5678 内線123', []]);
r = P('TEL 03-1234-5678 ext.123'); eq('⑤ext. も電話につける', [r.phone, r.unused], ['03-1234-5678 ext.123', []]);
// 今までどおり
r = P('--\n株式会社テスト物流\n海外営業部　第2課　課長\n山田　太郎（やまだ たろう）\n〒105-0014 東京都港区芝1-2-3 テストビル5F\nTEL：03-1234-5678　FAX：03-1234-5679\n携帯：090-1234-5678\nE-mail：taro.yamada@example.co.jp');
eq('今までどおりの署名', [r.name, r.furigana, r.dept, r.title, r.phone, r.mobile, r.fax, r.email, r.company, r.unused],
  ['山田 太郎', 'やまだ たろう', '海外営業部 第2課', '課長', '03-1234-5678', '090-1234-5678', '03-1234-5679', 'taro.yamada@example.co.jp', '株式会社テスト物流', []]);
eq('今までどおり「山田 太郎\\nヤマダ タロウ」', [P('山田 太郎\nヤマダ タロウ').name, P('山田 太郎\nヤマダ タロウ').furigana], ['山田 太郎', 'やまだ たろう']);
eq('今までどおり「Mr. Taro Yamada」', P('Mr. Taro Yamada').nameEn, 'Taro Yamada');
eq('今までどおり「TEL 2026/12/29」は電話にしない', P('TEL 2026/12/29').phone, '');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
