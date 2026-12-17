// マスター詳細の担当者：✍️ 署名から追加／📇 名刺を AI で読む（js/master-card.js）
//   署名の振り分け・担当者の欄への追加と更新・名刺の利用開始の確認（鍵）・名刺の送信（Edge Function は偽物）
//   node scripts/design-tests/master-card-test.js     （THEME=1 で Industry・W=390 でスマホ幅）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');

(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const out = [];
  const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));
  const W = Number(process.env.W) || 1400;
  const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript((theme) => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify(theme ? { site: true, doc: true } : { site: false, doc: false })); } catch (e) {} }, !!process.env.THEME);
  const fn = { reqs: [], fail: false };
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  await ctx.route('**/functions/v1/ai-ocr', async (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    fn.reqs.push(body);
    const send = (status, j) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(j) });
    if (fn.fail) return send(403, { ok: false, error: 'card_locked', message: '名刺の読み取りは、管理者が利用開始の確認をすべて済ませるまで使えません' });
    return send(200, { ok: true, card: { name: '鈴木 一郎', furigana: 'すずき いちろう', company: '株式会社カード', dept: '物流部', title: '部長', phone: '03-1111-2222', mobile: '080-3333-4444', fax: '', email: 'ichiro@card.example', url: '', address: '東京都港区1-2-3', other: '' }, usage: { model: 'claude-opus-5-5', input: 1500, output: 200, cacheRead: 0, cacheWrite: 0, total: 1700, usd: 0.01 }, logged: true });
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);

  // 偽のクラウド：app_settings を 1 行だけ持つ（null＝表なし）
  await p.evaluate(() => {
    window.__db = { gate: undefined, writes: 0 };
    window.cloudCurrentUser = () => ({ email: 'admin@example.com' });
    window.cloudGetClient = () => ({
      auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) },
      rpc: async () => ({ data: null, error: { message: 'x' } }),
      from: (t) => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => window.__db.gate === null ? { data: null, error: { code: '42P01', message: 'relation "app_settings" does not exist' } } : { data: window.__db.gate ? { value: window.__db.gate, updated_by: '', updated_at: '' } : null, error: null } }) }),
        upsert: async (row) => { window.__db.writes++; window.__db.gate = JSON.parse(JSON.stringify(row.value)); return { error: null }; },
      }),
    });
    window.__toasts = []; const o = window.quoteShowToast; window.quoteShowToast = (m, t) => { window.__toasts.push(String(m)); return o && o(m, t); };
    // 担当者の欄（マスター詳細と同じ部品）を置く
    const box = document.createElement('div'); box.id = 'testBox';
    box.innerHTML = '<div id="md_contacts" class="master-contacts-editor"></div>';
    document.body.appendChild(box);
    window.statsAddContactRow('md_contacts');
  });

  // ① マスター詳細の担当者の欄にボタンが出る（新規登録のモーダルで確かめる）
  const btns = await p.evaluate(() => { try { window.statsMasterToggleRegister({ field: 'customer', value: 'テスト社' }); } catch (e) {} const f = document.getElementById('masterNewFields'); const r = !!(f && f.querySelector('.master-contact-sig') && f.querySelector('.master-contact-card')); try { window.statsMasterCloseRegister(); } catch (e) {} return r; });
  ok('担当者の欄に［✍️ 署名から追加］［📇 名刺を AI で読む］', btns);

  // ② 署名から追加
  const SIG = '--------\n株式会社テスト物流　海外営業部 第2課\n課長　山田 太郎（やまだ たろう）\n〒100-0001 東京都千代田区千代田1-1-1\nテストビル 5F\nTEL: 03-1234-5678 / FAX: 03-1234-5679\nE-mail: taro.yamada@example.co.jp\nhttps://www.example.co.jp\n--------';
  await p.evaluate(() => window.mcOpen('md_contacts', 'sig')); await p.waitForTimeout(200);
  ok('署名の画面が開く（追加ボタンは押せない）', await p.evaluate(() => !document.getElementById('mcModal').hidden && !document.getElementById('mcSigPane').hidden && document.getElementById('mcAdd').disabled));
  await p.fill('#mcSig', SIG); await p.waitForTimeout(150);
  const v = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#mcModal .mc-in')].map(i => [i.dataset.k, i.value])));
  ok('氏名・ふりがな・部署・役職', v.name === '山田 太郎' && v.furigana === 'やまだ たろう' && v.dept === '海外営業部 第2課' && v.title === '課長', v);
  ok('電話・E-MAIL・FAX はその他へ・所在地（ビル名まで）', v.phone === '03-1234-5678' && v.email === 'taro.yamada@example.co.jp' && v.other === 'FAX 03-1234-5679' && v.location === '〒100-0001 東京都千代田区千代田1-1-1 テストビル 5F', v);
  ok('会社名・ウェブサイトは参考として出す', await p.evaluate(() => /株式会社テスト物流/.test(document.getElementById('mcRef').textContent) && /example\.co\.jp/.test(document.getElementById('mcRef').textContent)));
  await p.fill('#mcModal .mc-in[data-k="title"]', '課長代理');
  await p.click('#mcAdd'); await p.waitForTimeout(200);
  const row1 = await p.evaluate(() => { const r = document.querySelectorAll('#md_contacts .md-contact-row'); const v = (c) => r[0].querySelector('.md-contact-' + c).value; return { n: r.length, name: v('name'), title: v('title'), email: v('email'), loc: v('location'), furi: v('furi') }; });
  ok('空の行に入る（行は増えない）・直した値が入る', row1.n === 1 && row1.name === '山田 太郎' && row1.title === '課長代理' && row1.email === 'taro.yamada@example.co.jp' && row1.furi === 'やまだ たろう', row1);
  ok('画面は閉じる', await p.evaluate(() => document.getElementById('mcModal').hidden));

  // 同じ E-MAIL → 更新
  await p.evaluate(() => window.mcOpen('md_contacts', 'sig'));
  await p.fill('#mcSig', '山田 太郎\n営業部長\nE-mail: taro.yamada@example.co.jp'); await p.waitForTimeout(150);
  ok('同じ E-MAIL の担当者がいると「更新」と出る', await p.evaluate(() => !document.getElementById('mcMatch').hidden && /更新/.test(document.getElementById('mcAdd').textContent)));
  await p.click('#mcAdd'); await p.waitForTimeout(200);
  const row2 = await p.evaluate(() => { const r = document.querySelectorAll('#md_contacts .md-contact-row'); return { n: r.length, title: r[0].querySelector('.md-contact-title').value, phone: r[0].querySelector('.md-contact-phone').value }; });
  ok('更新：行は増えない・新しい値で上書き・空の欄では消さない', row2.n === 1 && row2.title === '営業部長' && row2.phone === '03-1234-5678', row2);
  // 別の担当者として追加
  await p.evaluate(() => window.mcOpen('md_contacts', 'sig'));
  await p.fill('#mcSig', '山田 太郎\nE-mail: taro.yamada@example.co.jp'); await p.waitForTimeout(150);
  await p.check('#mcMatch input[data-mc="sep"]'); await p.waitForTimeout(80);
  await p.click('#mcAdd'); await p.waitForTimeout(200);
  ok('「別の担当者として追加」で行が増える', await p.evaluate(() => document.querySelectorAll('#md_contacts .md-contact-row').length === 2));
  // 英語の署名・振り分けなかった行
  const en = await p.evaluate(() => window.mcToContact(window.mcParseSignature('Best regards,\nABC Logistics Co., Ltd.\nSales Dept.\nManager\nTaro Yamada\nTel +81-3-1234-5678\nMobile +81-90-1234-5678\ntaro@abc.com')));
  ok('英語の署名', en.name === 'Taro Yamada' && en.dept === 'Sales Dept.' && en.title === 'Manager' && en.phone === '+81-3-1234-5678' && en.other === '携帯 +81-90-1234-5678', en);
  const ab = await p.evaluate(() => window.mcToContact(window.mcParseSignature('㈱サンプル　国際部\n阿部 花子\nあべ はなこ\n直通 ０３－９８７６－５４３２\nhanako_abe@sample.jp\n大阪府大阪市北区梅田1丁目2番3号')));
  ok('全角の数字・「阿部」を部署にしない・住所', ab.name === '阿部 花子' && ab.dept === '国際部' && ab.phone === '03-9876-5432' && ab.location === '大阪府大阪市北区梅田1丁目2番3号', ab);
  await p.evaluate(() => window.mcOpen('md_contacts', 'sig'));
  await p.fill('#mcSig', 'いつもお世話になっております。\n山田 太郎'); await p.waitForTimeout(120);
  ok('あいさつの行は振り分けずに一覧に出す', await p.evaluate(() => !document.getElementById('mcUnused').hidden && /お世話/.test(document.getElementById('mcUnused').textContent)));
  // 入力したあとは Esc では閉じない（modal-guard.js・入力の取りこぼし防止）。✕ で閉じる
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  ok('入力したあとは Esc で閉じない', await p.evaluate(() => !document.getElementById('mcModal').hidden));
  await p.click('#mcModal [data-mc="close"]'); await p.waitForTimeout(100);
  ok('✕ で閉じる', await p.evaluate(() => document.getElementById('mcModal').hidden));

  // ③ 名刺：表が無い
  await p.evaluate(() => { window.__db.gate = null; window._myRole = 'admin'; window.mcOpen('md_contacts', 'card'); }); await p.waitForTimeout(300);
  ok('表が無いときは SQL の案内・印は付けられない', await p.evaluate(() => /app-settings\.sql/.test(document.getElementById('mcCardPane').textContent) && [...document.querySelectorAll('#mcCardPane input[data-mc="gate"]')].every(i => i.disabled)));
  await p.evaluate(() => window.mcClose());
  // 表あり・確認なし・メンバー
  await p.evaluate(() => { window.__db.gate = undefined; window._myRole = 'member'; window.mcOpen('md_contacts', 'card'); }); await p.waitForTimeout(300);
  const mem = await p.evaluate(() => ({ lock: /すべて済むまで使えません/.test(document.getElementById('mcCardPane').textContent), n: document.querySelectorAll('#mcCardPane input[data-mc="gate"]').length, dis: [...document.querySelectorAll('#mcCardPane input[data-mc="gate"]')].every(i => i.disabled), file: !!document.getElementById('mcFile'), mark: !document.getElementById('mcLockMark').hidden }));
  ok('メンバー：鍵がかかり、6 つの確認は押せない・写真は選べない', mem.lock && mem.n === 6 && mem.dis && !mem.file && mem.mark, mem);
  ok('署名の貼り付けへ移れる', await p.evaluate(() => { document.querySelector('#mcCardPane [data-mc="mode"][data-v="sig"]').click(); return !document.getElementById('mcSigPane').hidden; }));
  await p.evaluate(() => window.mcClose());
  // 管理者が 1 つずつ付ける
  await p.evaluate(() => { window._myRole = 'admin'; window.mcOpen('md_contacts', 'card'); }); await p.waitForTimeout(300);
  const ids = await p.evaluate(() => window.mcGate.items.map(x => x.id));
  for (let i = 0; i < ids.length - 1; i++) { await p.click(`#mcCardPane input[data-id="${ids[i]}"]`); await p.waitForTimeout(150); }
  const mid = await p.evaluate(() => ({ n: document.getElementById('mcGateN') && document.getElementById('mcGateN').textContent, file: !!document.getElementById('mcFile'), saved: Object.keys(window.__db.gate.items).length, by: Object.values(window.__db.gate.items)[0].by }));
  ok('5 / 6 ではまだ鍵がかかっている・付けた人が残る', mid.n === '5 / 6' && !mid.file && mid.saved === 5 && mid.by === 'admin@example.com', mid);
  await p.click(`#mcCardPane input[data-id="${ids[ids.length - 1]}"]`); await p.waitForTimeout(200);
  ok('すべて付けると鍵が外れ、写真を選べる', await p.evaluate(() => !!document.getElementById('mcFile') && document.getElementById('mcLockMark').hidden && window.__toasts.some(t => /名刺を AI で読めるように/.test(t))));
  ok('送る前の確認に印が無いと送れない', await p.evaluate(() => document.getElementById('mcSend').disabled));
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
  await p.setInputFiles('#mcFile', { name: 'card.png', mimeType: 'image/png', buffer: PNG }); await p.waitForTimeout(300);
  ok('写真を選んでも、確認の印が無いと送れない', await p.evaluate(() => !document.getElementById('mcPrev').hidden && document.getElementById('mcSend').disabled));
  await p.check('#mcAgree'); await p.waitForTimeout(50);
  await p.click('#mcSend'); await p.waitForTimeout(500);
  const sent = fn.reqs.filter(r => r.action === 'readCard');
  ok('readCard で JPEG の画像を送る', sent.length === 1 && sent[0].mediaType === 'image/jpeg' && /^[A-Za-z0-9+/=]+$/.test(sent[0].image), sent.map(s => s.mediaType));
  const cv = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#mcModal .mc-in')].map(i => [i.dataset.k, i.value])));
  ok('読み取った結果が確認の欄に入る（携帯はその他へ）', cv.name === '鈴木 一郎' && cv.dept === '物流部' && cv.title === '部長' && cv.other === '携帯 080-3333-4444' && cv.location === '東京都港区1-2-3', cv);
  ok('送ったあとは確認の印が外れる・使った量を出す', await p.evaluate(() => !document.getElementById('mcAgree').checked && /トークン/.test(document.getElementById('mcUsage').textContent)));
  await p.click('#mcAdd'); await p.waitForTimeout(200);
  ok('名刺の内容を担当者に追加', await p.evaluate(() => [...document.querySelectorAll('#md_contacts .md-contact-name')].some(i => i.value === '鈴木 一郎')));
  // 管理者が印を外すと、また鍵がかかる
  await p.evaluate(() => window.mcOpen('md_contacts', 'card')); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('#mcCardPane [data-mc="gateview"]').click());
  await p.evaluate(() => { const i = document.querySelector('#mcGateMini input[data-id="owner"]'); i.checked = false; i.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(300);
  ok('印を外すと、また鍵がかかる', await p.evaluate(() => !document.getElementById('mcFile') && /すべて済むまで/.test(document.getElementById('mcCardPane').textContent) && !window.__db.gate.items.owner));
  await p.evaluate(() => window.mcClose());
  // サーバーが断ったとき
  await p.evaluate(() => { window.__db.gate.items.owner = { by: 'admin@example.com', at: new Date().toISOString() }; window.mcOpen('md_contacts', 'card'); }); await p.waitForTimeout(300);
  fn.fail = true;
  await p.setInputFiles('#mcFile', { name: 'card.png', mimeType: 'image/png', buffer: PNG }); await p.waitForTimeout(300);
  await p.check('#mcAgree'); await p.click('#mcSend'); await p.waitForTimeout(500);
  ok('サーバーが断ると理由を出す', await p.evaluate(() => window.__toasts.some(t => /管理者が利用開始の確認/.test(t))));

  ok('ページのエラーなし', errs.length === 0, errs);
  console.log(out.join('\n'));
  const nf = out.filter(x => x.startsWith('FAIL')).length;
  console.log((nf ? '❌ ' : '✅ ') + (out.length - nf) + ' / ' + out.length);
  await b.close(); srv.close();
  process.exit(nf ? 1 : 0);
})();
