// 📨 メールの統計：CSV の読み取りと集計（js/mail-stats-core.js）の試験。メールはすべて架空。
//   node scripts/mail-tests/mail-core-test.js
const C = require('../../フォワーダー支援/js/mail-stats-core.js');
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log('FAIL ' + n + ' → ' + JSON.stringify(x)); } };
(async () => {
  // CSV
  const csv = '﻿Subject,Sender.Address,DisplayCc,DateTimeReceived,Categories,Folder Path,ConversationId,Id\n' +
    '"RE: Booking No: ABC123456 / EXP2611234-00",jim@agent.example.com,"a@x.jp; b@y.com",2026-11-02T00:30:00Z,見積,\\Inbox\\,CONV1,ID1\n' +
    '"Re: Booking No: ABC123456 / EXP2611234-00",sales@ourco.co.jp,,2026/11/02 10:15,,\\Sent Items\\,CONV1,ID2\n' +
    '"Inquiry ""rate""\nline2",tom@shipper.example.co.jp,,2026/11/03 8:00,進捗照会;トラブル,\\Inbox\\,CONV2,ID3\n' +
    'bad,x@y.com,,not a date,,,CONV3,ID4\n';
  const P = C.parseCSV(csv);
  ok('BOM を外して見出しを読む', P.header[0] === 'Subject' && P.header.length === 8, P.header);
  ok('"…" の中の改行・"" を読む（行数 4）', P.rows.length === 4 && P.rows[2][0] === 'Inquiry "rate"\nline2', P.rows[2]);
  ok('タブ区切りも判別', C.parseCSV('a\tb\n1\t2').rows[0][1] === '2', null);
  const M = C.detect(P.header);
  ok('列の役割を見出しから推測', M.subject === 0 && M.from === 1 && M.cc === 2 && M.time === 3 && M.cat === 4 && M.folder === 5 && M.conv === 6 && M.id === 7, M);
  ok('日本語の見出しも推測', (m => m.time === 0 && m.from === 1 && m.subject === 2)(C.detect(['受信日時', '差出人', '件名'])), null);
  // 値
  ok('ドメインだけ取る', C.domainOf('"Jim" <Jim@Agent.Example.COM>') === 'agent.example.com', null);
  ok('Exchange の社内の差出人は internal', C.domainOf('/O=EXCHANGELABS/OU=X/CN=RECIPIENTS/CN=abc') === 'internal', null);
  ok('CC の人数', C.countPeople('a@x.jp; b@y.com') === 2 && C.countPeople('山田; 佐藤; 鈴木') === 3 && C.countPeople('') === 0, null);
  ok('時差の印の無い日時は日本時間', C.parseTime('2026/11/02 10:15').toISOString() === '2026-11-02T01:15:00.000Z', null);
  ok('午後・年月日', C.parseTime('2026年11月2日 午後 3:05').toISOString() === '2026-11-02T06:05:00.000Z', null);
  ok('Excel の日付の数', C.parseTime('46328.5').toISOString() === '2026-11-02T03:00:00.000Z', C.parseTime('46328.5'));
  ok('ISO（Z）はそのまま', C.parseTime('2026-11-02T00:30:00Z').toISOString() === '2026-11-02T00:30:00.000Z', null);
  ok('件名の RE: FW: 返信: を外す', C.cleanSubject('RE: Fw: 返信: [EXT] RE：Hello  World') === 'hello world', C.cleanSubject('RE: Fw: 返信: [EXT] RE：Hello  World'));
  const K = C.subjectKeys('Re: B/L No. ONEYTYO123456 / BKG#ABC1234567 cntr TCLU1234567 ref EXP2611234-00 tel 03-1234-5678');
  ok('件名から番号だけ（B/L・ブッキング・コンテナ・基幹 REF#）', ['EXP2611234-00', 'TCLU1234567', 'ONEYTYO123456', 'ABC1234567'].every(k => K.includes(k)) && !K.some(k => /5678/.test(k)), K);
  ok('番号の無い件名は空', C.subjectKeys('お世話になっております').length === 0, null);
  // 要点
  const T = C.toRecords(P.rows, M, { owns: ['ourco.co.jp'] });
  ok('読めない日時は飛ばす（行番号つき）', T.records.length === 3 && T.skipped.length === 1 && T.skipped[0].line === 5, T.skipped);
  const [a, b, c] = T.records;
  ok('受信：差出人のドメイン・CC の人数・番号・分類', a.d === 'in' && a.s === 'agent.example.com' && a.n === 2 && a.k.includes('ABC123456') && a.g[0] === '見積', a);
  ok('送信済みのフォルダは送信', b.d === 'out', b);
  ok('分類項目は複数（; 区切り）', c.g.join('|') === '進捗照会|トラブル', c.g);
  ok('要点に件名・メールアドレスは入らない', !JSON.stringify(T.records.map(r => ({ d: r.d, s: r.s, n: r.n, k: r.k, g: r.g }))).match(/@|Inquiry|Booking/), null);
  const T2 = C.toRecords([['2026/11/02 9:00', 'me@ourco.co.jp', 'cust@shipper.example.com', 'hello']], { time: 0, from: 1, to: 2, subject: 3 }, { owns: ['ourco.co.jp'] });
  ok('フォルダが無くても自社のドメインの差出人は送信・相手は宛先のドメイン', T2.records[0].d === 'out' && T2.records[0].s === 'shipper.example.com', T2.records[0]);
  ok('ID の列が無くても代わりの目印（件名でスレッド）', T2.records[0].idRaw.startsWith('gen|') && T2.records[0].convRaw === 'subj|hello', T2.records[0]);
  // 送る形
  const PL = await C.toPayload(T.records, '営業部');
  ok('ID はハッシュ（64 桁）・元の値は送らない', PL.every(x => /^[0-9a-f]{64}$/.test(x.m)) && !JSON.stringify(PL).includes('CONV1') && !JSON.stringify(PL).includes('ID1'), PL[0]);
  ok('同じスレッドは同じハッシュ', PL[0].c === PL[1].c && PL[0].c !== PL[2].c, null);
  ok('取り込み先が違えば別のハッシュ', (await C.toPayload([T.records[0]], '業務部'))[0].m !== PL[0].m, null);
  // 集計
  const recs = PL.map(x => ({ conv: x.c, at: x.t, d: x.d, s: x.s, n: x.n, k: x.k, g: x.g }));
  const now = Date.parse('2026-11-05T00:00:00Z');
  const A = C.aggregate(recs, { now, label: d => d === 'agent.example.com' ? '架空代理店' : '', caseOf: k => k === 'EXP2611234-00' ? { id: 'c1', name: '架空案件' } : null });
  ok('件数（受信 2・送信 1）', A.total === 3 && A.inN === 2 && A.outN === 1, A);
  ok('日ごと（日本時間の日付）', A.days['2026-11-02'].in === 1 && A.days['2026-11-02'].out === 1 && A.days['2026-11-03'].in === 1, A.days);
  ok('曜日×時間（月曜 9 時に 1 通）', A.heat[1][9] === 1, A.heat[1]);
  ok('相手先（名前つき・多い順）', A.domains[0].dom === 'agent.example.com' && A.domains[0].label === '架空代理店', A.domains);
  ok('スレッド 2・往復の平均 1.5', A.threads === 2 && A.avgMsgs === 1.5, A);
  ok('初回返信までの時間（中央値 45 分・1 時間以内）', A.replyMed === 45 && A.replyBuckets['1時間以内'] === 1, A.replyBuckets);
  ok('返信なし（24 時間以上）は 1 スレッド', A.unreplied.length === 1 && A.unreplied[0].dom === 'shipper.example.co.jp', A.unreplied);
  ok('案件とのつながり（番号で）', A.linkedThreads === 1 && A.cases[0].name === '架空案件' && A.cases[0].mails === 2, A.cases);
  ok('CC の平均', Math.abs(A.ccAvg - 1) < 1e-9 && A.ccRate === 0.5, A);
  ok('JSON（配列・入れ子）も読める', (j => j.header.includes('Sender.Address') && j.rows[0][j.header.indexOf('Sender.Address')] === 'a@b.com')(C.parseJSON('[{"Subject":"x","Sender":{"Address":"a@b.com"}}]')), null);
  console.log(pass + ' 項目 OK / ' + fail + ' 件 NG'); process.exit(fail ? 1 : 0);
})();
