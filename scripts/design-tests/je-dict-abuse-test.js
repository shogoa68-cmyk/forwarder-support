// 英訳辞書（意地悪テスト・2026-12-19）：ブラウザなしで node の vm に ja-en-dict.js を読み込み、変な入力で確かめる。
//   ① 検索欄で日本語を変換している途中（isComposing）に画面を作り直さない（作り直すと変換が切れる）。変換が終わったら絞り込む
//   ② 検索は全角・半角、ひらがな・カタカナ、大文字・小文字を同じに扱う
//   ③ 英語の「:」の後ろ・「(」の前に空白を入れる（「Ocean Freight:USD100」「Fee(B/L)」にしない）。時刻・URL は変えない
//   ④ 行頭の「①　」の全角の空白は半角にする
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../../フォワーダー支援/js/quote/ja-en-dict.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('✓ ' + name); } else { fail++; console.log('✗ ' + name, extra === undefined ? '' : JSON.stringify(extra)); } };

// ---- 小さな偽の DOM（英訳辞書の画面が使う分だけ）----
const store = {};
let modal = null, paints = 0, searchEl = null;
const unesc = s => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function mkEl(tag) {
  const el = { tag, id: '', className: '', style: {}, value: '', dataset: {}, _ls: {}, _html: '',
    classList: { add() {}, remove() {}, contains: c => (el.className || '').split(' ').includes(c) },
    setAttribute(k, v) { el[k] = v; }, addEventListener(t, f) { (el._ls[t] = el._ls[t] || []).push(f); },
    remove() { if (modal === el) modal = null; }, focus() {}, setSelectionRange() {},
    querySelector(sel) { if (sel === '#jeBody') return el._body || null; if (sel === '#jeSearch') return searchEl; return null; },
    querySelectorAll() { return []; } };
  Object.defineProperty(el, 'innerHTML', { get() { return el._html; }, set(v) {
    el._html = v;
    if (/id="jeBody"/.test(v)) { const b = mkEl('div'); b.id = 'jeBody'; el._body = b; }
    if (el.id === 'jeBody') { paints++; const m = v.match(/id="jeSearch"[^>]*value="([^"]*)"/); searchEl = mkEl('input'); searchEl.id = 'jeSearch'; searchEl.value = m ? unesc(m[1]) : ''; }
  } });
  return el;
}
const document = {
  createElement: mkEl, body: { appendChild(e) { modal = e; }, classList: { add() {}, remove() {} } },
  getElementById: id => (id === 'jeModal' ? modal : null), querySelector: () => null, querySelectorAll: () => [], addEventListener() {},
};
const ctx = { console, document, localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } }, setTimeout, clearTimeout, Promise };
vm.createContext(ctx); vm.runInContext('var window = this;', ctx); vm.runInContext(src, ctx);
const tick = () => new Promise(r => setTimeout(r, 0));
const fire = (type, target, extra) => (modal._ls[type] || []).forEach(f => f(Object.assign({ type, target }, extra || {})));
const listed = () => (modal._body._html.match(/class="je-row je-saved"><div class="je-ja">([^<]*)</g) || []).map(s => s.replace(/.*je-ja">/, '').replace(/<$/, ''));

(async () => {
  // ---- ③④ 変換の規則 ----
  const T = s => ctx.jeTranslateEx(s).text;
  ok('「：」の後ろに空白（Ocean Freight: USD100）', T('海上運賃：USD100') === 'Ocean Freight: USD100', T('海上運賃：USD100'));
  ok('「（」の前に空白（Documentation Fee (B/L)）', T('書類作成料（B/L）') === 'Documentation Fee (B/L)', T('書類作成料（B/L）'));
  ok('括弧の前に空白がもうあれば重ねない', T('海上運賃 (20GP)') === 'Ocean Freight (20GP)', T('海上運賃 (20GP)'));
  ok('時刻の「:」はそのまま（10:30）', T('海上運賃 10:30') === 'Ocean Freight 10:30', T('海上運賃 10:30'));
  ok('URL の「:」はそのまま', T('海上運賃 https://example.com/a') === 'Ocean Freight https://example.com/a', T('海上運賃 https://example.com/a'));
  ok('行頭の「①　」の全角の空白は半角に', T('①　海上運賃') === '① Ocean Freight', T('①　海上運賃'));
  ok('これまでの訳は変わらない（・でつなぐ）', T('書類作成料・D/O料') === 'Documentation Fee/D/O Fee', T('書類作成料・D/O料'));
  ok('これまでの訳は変わらない（句点→ピリオド）', T('別途ご相談ください。') === 'Please consult us separately.', T('別途ご相談ください。'));

  // ---- ①② 辞書の画面の検索 ----
  await ctx.jeAdd('特別海上運賃', 'Special Ocean Freight');
  await ctx.jeAdd('検査立会料', 'Inspection Attendance Fee');
  await ctx.jeAdd('ドレージ割増', 'Drayage Surcharge');
  ctx.jeOpenDialog(); await tick(); await tick();
  ok('辞書の画面が開き、登録した 3 件が並ぶ', modal && listed().length === 3, listed());
  const before = paints, el0 = searchEl;
  el0.value = 'とくべ';
  fire('input', el0, { isComposing: true }); await tick(); await tick();
  ok('日本語を変換している途中は、画面を作り直さない（変換が切れない）', paints === before && searchEl === el0, { paints, before });
  el0.value = '特別';
  fire('compositionend', el0); await tick(); await tick();
  ok('変換が終わったら絞り込む', paints > before && listed().join() === '特別海上運賃', listed());
  searchEl.value = 'ＳＰＥＣＩＡＬ';
  fire('input', searchEl, { isComposing: false }); await tick(); await tick();
  ok('全角・大文字の英語でも見つかる', listed().join() === '特別海上運賃', listed());
  searchEl.value = 'どれーじ';
  fire('input', searchEl, { isComposing: false }); await tick(); await tick();
  ok('ひらがなでカタカナの語句が見つかる', listed().join() === 'ドレージ割増', listed());
  searchEl.value = '';
  fire('input', searchEl, { isComposing: false }); await tick(); await tick();
  ok('検索を消すと全部に戻る', listed().length === 3, listed());

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
