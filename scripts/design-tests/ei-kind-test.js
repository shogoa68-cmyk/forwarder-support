// 見積の読み取りで「実費」「必要時（都度）」「％」の行も拾う（2026-12）
//   表（AI の画像読み取りの結果＝タブ区切り／メールの表）と、AI の文読み取り（🤖 AI で読む）の両方を確かめる
//   node scripts/design-tests/ei-kind-test.js        （THEME=1 で Industry）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + ' → ' + JSON.stringify(x)); } };

// AI（画像）の結果の形（ai-ocr の rows）
const AI_ROWS = [
  { name: 'OCEAN FREIGHT', qty: '1', unit: '20GP', ccy: 'USD', price: '1200', amount: '', note: '', basis: 'amount', ifRequired: false, pct: '', pctOf: '' },
  { name: 'DRAYAGE', qty: '', unit: '', ccy: '', price: '', amount: '', note: '', basis: 'at_cost', ifRequired: false, pct: '', pctOf: '' },
  { name: 'CUSTOMS INSPECTION', qty: '', unit: '', ccy: 'JPY', price: '', amount: '', note: '', basis: 'at_cost', ifRequired: true, pct: '', pctOf: '' },
  { name: 'X-RAY', qty: '1', unit: 'CNTR', ccy: 'JPY', price: '15000', amount: '', note: '', basis: 'amount', ifRequired: true, pct: '', pctOf: '' },
  { name: 'BAF', qty: '1', unit: '', ccy: '', price: '', amount: '', note: '', basis: 'percent', ifRequired: false, pct: '10', pctOf: 'O/F' },
  { name: 'CARGO INSURANCE', qty: '1', unit: '', ccy: 'JPY', price: '', amount: '', note: '', basis: 'percent', ifRequired: false, pct: '0.3', pctOf: 'CIF value x 110%' },
  { name: 'HANDLING', qty: '1', unit: '', ccy: '', price: '', amount: '', note: '', basis: 'percent', ifRequired: false, pct: '5', pctOf: 'something unknown' },
];

(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
  await ctx.addInitScript(() => { try { localStorage.setItem('fwd.uiMode', 'detail'); } catch (e) {} });
  if (process.env.THEME) await ctx.addInitScript(() => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify({ site: true, doc: true })); } catch (e) {} });
  await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); p.setDefaultTimeout(8000);
  await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  await p.evaluate(() => { const t = document.querySelector('[onclick*="quote-make"]'); t && t.click(); }); await p.waitForTimeout(1000);
  await p.evaluate(() => window.qpShowEditor && window.qpShowEditor()); await p.waitForTimeout(400);

  const review = () => p.evaluate(() => [...document.querySelectorAll('#eiReviewWrap .ei-table tbody tr')].map(tr => ({
    name: tr.querySelector('.ei-name').value, price: tr.querySelector('.ei-price').value, ph: tr.querySelector('.ei-price').placeholder,
    chk: tr.dataset.chk, flags: tr.querySelector('.ei-flags').textContent })));
  const table = () => p.evaluate(() => [...document.querySelectorAll('#tableBody tr[id^="row-"]:not([data-virtual])')].filter(tr => tr.querySelector('[data-field="nm"]')).map(tr => {
    const g = f => { const e = tr.querySelector(`[data-field="${f}"]`); return e ? (e.type === 'checkbox' ? e.checked : e.value) : null; };
    return { nm: g('nm'), ac: g('ac'), co: g('co'), ppmode: g('ppmode'), pprate: g('pprate'), ppref: g('ppref'), uid: g('uid'), pp: g('pp'), pc: g('pc'), nt: g('nt'), ins: g('ins'), cat: g('cat'),
      pct: tr.classList.contains('row-pct-mode'), insMode: tr.classList.contains('row-ins-mode') };
  }));
  const clearTable = () => p.evaluate(() => { document.querySelectorAll('#tableBody tr').forEach(tr => tr.remove()); });

  // ── ① AI（画像）の結果 → 表の文 → ルールの読み取り ──
  const text = await p.evaluate(rows => window.aiOcrDebug.rowsToText({ rows, remarks: [] }), AI_ROWS);
  const lines = text.split('\n');
  ok('表の文：実費の行は単価の欄に「実費」', /^DRAYAGE\t.*\t実費\t/.test(lines[2]), lines[2]);
  ok('表の文：必要時の行は備考の頭に「必要時」', /\t必要時$/.test(lines[3]) && /\t15000\t\t必要時$/.test(lines[4]), [lines[3], lines[4]]);
  ok('表の文：％の行は「10% of O/F」', lines[5].includes('\t10% of O/F\t'), lines[5]);

  await clearTable();
  await p.evaluate(t => { window.openEmailImport(); document.getElementById('eiText').value = t; window.eiSetSrcKind('ocr'); window.eiParse(); }, text); await p.waitForTimeout(400);
  let rv = await review();
  ok('確かめる画面に 7 行（金額の無い行も消えない）', rv.length === 7, rv.map(r => r.name));
  const byName = n => rv.find(r => r.name === n) || {};
  ok('実費の行：読み方に「実費」・単価の欄に「実費」の薄字', byName('DRAYAGE').flags.includes('実費') && byName('DRAYAGE').ph === '実費', byName('DRAYAGE'));
  ok('必要時（金額なし）：都度＋実費。品名から「必要時」を外す', byName('CUSTOMS INSPECTION').flags.includes('都度') && byName('CUSTOMS INSPECTION').flags.includes('実費'), byName('CUSTOMS INSPECTION'));
  ok('必要時（金額あり）：都度で金額は残る', byName('X-RAY').flags.includes('都度') && byName('X-RAY').price === '15000', byName('X-RAY'));
  ok('％の行：札「％を確認」・読み方「％ 10%（O/F の）」・単価の欄は空で「10%」の薄字', byName('BAF').chk === '％を確認' && byName('BAF').flags.includes('10%（O/F の）') && byName('BAF').price === '' && byName('BAF').ph === '10%', byName('BAF'));
  ok('保険料率の行は「→保険料の計算」', byName('CARGO INSURANCE').flags.includes('保険料の計算'), byName('CARGO INSURANCE'));

  await p.evaluate(() => window.eiInsertRows()); await p.waitForTimeout(600);
  let tb = await table();
  const T = n => tb.find(r => r.nm.replace(/^\*/, '') === n) || {};
  ok('挿入：7 行入る', tb.length === 7, tb.map(r => r.nm));
  ok('実費の行は実費（ac）', T('DRAYAGE').ac === true || T('DRAYAGE').ac === '1', T('DRAYAGE'));
  ok('必要時の行は都度（co）', (T('CUSTOMS INSPECTION').co === true || T('CUSTOMS INSPECTION').co === '1') && (T('X-RAY').co === true || T('X-RAY').co === '1'), [T('CUSTOMS INSPECTION'), T('X-RAY')]);
  const of = T('OCEAN FREIGHT'), baf = T('BAF');
  ok('BAF 10% は「％の計算」の行で、OCEAN FREIGHT につながる', baf.pct && baf.ppmode === 'pct' && baf.pprate === '10' && of.uid && baf.ppref === of.uid, { baf, of });
  ok('つないだ％の行は元の行の通貨（USD）で 1200×10%＝120', baf.pc === 'USD' && Number(baf.pp) === 120, baf);
  const ins = T('CARGO INSURANCE');
  let insO = {}; try { insO = JSON.parse(ins.ins || '{}'); } catch (e) {}
  ok('保険料率 0.3% は「保険料の計算」の行（料率 0.3・保険価額率 110）', ins.insMode && insO.r === '0.3' && Number(insO.k) === 110 && ins.ppmode !== 'pct', ins);
  const h = T('HANDLING');
  ok('元が見つからない％の行は備考に「要確認」', h.pct && !h.ppref && /要確認：5%（something unknown の）/.test(h.nt), h);

  // ── ② AI の文読み取り（🤖 AI で読む） ──
  await clearTable();
  await p.evaluate(rows => {
    window.uiConfirm = async (o) => { const c = o && o.content && o.content.querySelector('.ei-ai-ck'); if (c) c.checked = true; return true; };
    window.aiOcrPost = async () => ({ ok: true, rows, remarks: [] });
    window.aiOcrStatus = async () => ({ ready: true });
    window.openEmailImport(); document.getElementById('eiText').value = 'OCEAN FREIGHT USD 1,200\nBAF 10% of O/F\nDRAYAGE at cost\nCARGO INSURANCE 0.3%';
  }, AI_ROWS);
  await p.evaluate(() => window.eiAiRead('all')); await p.waitForTimeout(500);
  rv = await review();
  ok('AI の文読み取りでも 7 行', rv.length === 7, rv.map(r => r.name));
  ok('AI：％の行に札「％を確認」・実費の行に「実費」', (rv.find(r => r.name === 'BAF') || {}).chk === '％を確認' && (rv.find(r => r.name === 'DRAYAGE') || {}).flags.includes('実費'), rv);
  await p.evaluate(() => window.eiInsertRows()); await p.waitForTimeout(600);
  tb = await table();
  ok('AI：挿入で BAF が OCEAN FREIGHT につながる', T('BAF').ppref && T('BAF').ppref === T('OCEAN FREIGHT').uid, tb);

  // ── ③ ふつうのメールの表（見出しつき・言葉のまま） ──
  await clearTable();
  const MAIL = '項目\t数量\t単位\t通貨\t単価\t備考\nO/F\t1\tCNTR\tUSD\t800\t\nTHC\t1\tCNTR\tJPY\tAs actual\t\nRE-WEIGHING\t1\tCNTR\tJPY\t8,000\tif required\nLSS\t1\tCNTR\t\t5%\t';
  await p.evaluate(t => { window.openEmailImport(); document.getElementById('eiText').value = t; window.eiSetSrcKind('mail'); window.eiParse(); }, MAIL); await p.waitForTimeout(400);
  rv = await review();
  ok('メールの表：4 行（As actual・if required・5% も）', rv.length === 4, rv.map(r => r.name + ':' + r.flags));
  const rw = rv.find(r => r.name === 'RE-WEIGHING') || {};
  ok('メールの表：if required は都度・備考から外す', rw.flags.includes('都度') && rw.price === '8000', rw);

  ok('ページのエラーなし', !errs.length, errs);
  console.log(`\n${pass} 項目 OK / ${fail} 件 NG`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
