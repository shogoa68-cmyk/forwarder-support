#!/usr/bin/env node
/* design-lint.js — 画面の「見た目の決まり」（css/ui-kit.css）の見張り役（2026-12）
 *
 * 機能が増えるたびに、新しい画面が色・文字の大きさ・角の丸みを自分で決めてしまい、画面が散らかっていく。
 * 決まり（ui-kit.css の --ui-* と tokens.css の --text-*）を使わせるために、3 つの使い方を用意する。
 *
 *   node scripts/design-lint.js --diff [基準]     … 基準（既定 origin/main）から足した行だけを調べ、決まりにない値を知らせる
 *                                                   （PR ごとに .github/workflows/design-lint.yml が実行・知らせるだけで止めない）
 *   node scripts/design-lint.js --stats [--json]  … アプリ全体の「散らかり度」の数字（毎週の点検で前の週と比べる）
 *   node scripts/design-lint.js --fix <CSS…>      … 決まりの値に近い色・文字の大きさ・角の丸みを、決まりの名前（var(--…)）へ置き換える
 *                                                   （色は見た目の差が小さいもの＝ΔE ≦ 12 だけ。遠い色はそのまま残して知らせる）
 *
 * 決まり（くわしくは DESIGN_VISION.md「🧱 見た目の決まり」）：
 *   ・色      ＝ var(--ui-*)。白 #fff・黒 #000・rgba()・transparent は直接書いてよい
 *   ・文字    ＝ var(--text-xs|sm|base|lg|xl|2xl)・var(--ui-fs-h1)・em／%／inherit。24px 以上の大きな数字だけは px でよい
 *   ・角の丸み ＝ var(--ui-r-sm)(4) ／ var(--ui-r)(8) ／ var(--ui-r-lg)(12)・丸い形は 999px／50%・0
 *   どうしても決まりの外の値が要る行は、行の末尾に  /* ui-ok: 理由 *\/  を書く（印刷・出力用など）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'フォワーダー支援');
const CSS_DIR = path.join(APP, 'css');

/* 見張らないファイル：決まりそのもの・テーマの生成物・御見積書など「紙に出す」もの・外から取り込んだ部品 */
const SKIP = [
  /css\/ui-(kit|motion|apply(-2)?)\.css$/, /css\/tokens(-doc)?\.css$/, /css\/theme-industry(-doc)?\.css$/,
  /css\/quote-pdf\.css$/, /css\/doc-revision\.css$/, /css\/doc-text-outputs\.css$/,
  /js\/quote\/(quote-pdf|quote-email|preview)\.js$/, /js\/vendor\//, /\/test\//,
  /^docs\//, /^scripts\//, /^見積支援\//, /qr\.html$/, /index-src\.html$/,
];

// ── 決まりの色を ui-kit.css の :root から読む ──
function readTokens() {
  const src = fs.readFileSync(path.join(CSS_DIR, 'ui-kit.css'), 'utf8');
  const root = src.slice(src.indexOf(':root'), src.indexOf('}', src.indexOf(':root')));
  const out = [];
  // --ui-on（選んだチップの地）・--ui-surface（白）は置き換え先にしない（文字の色が「チップの地」になるのを避ける）
  root.replace(/(--ui-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\b/g, (_, n, v) => { if (!/--ui-(on|surface)$/.test(n)) out.push({ name: n, hex: normHex(v) }); });
  return out;
}
function normHex(h) {
  h = h.toLowerCase();
  if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
  return h;
}
function lab(hex) {
  const n = parseInt(hex.slice(1), 16);
  let [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92; });
  let x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047, y = r * 0.2126 + g * 0.7152 + b * 0.0722, z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  [x, y, z] = [f(x), f(y), f(z)];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const dE = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function nearest(hex, tokens, isBg) {
  const L = lab(hex);
  let best = null;
  const list = isBg ? tokens.concat(ON_TOKEN) : tokens;   // 地の色だけ「選んだ地（紺）」も候補にする
  for (const t of list) { const d = dE(L, t.lab || (t.lab = lab(t.hex))); if (!best || d < best.d) best = { t, d }; }
  return best;
}
const ON_TOKEN = [{ name: '--ui-on', hex: '#1e2a3a' }];
const isWhiteBlack = h => ['#ffffff', '#000000'].includes(normHex(h));

// ── 文字の大きさ・角の丸みの段 ──
// PC の段（tokens.css）と、スマホ（〜600px）で一段上がった段。スマホの指定の中ではスマホの段で読み替える。
const FS_PC = [[12.5, '--text-xs'], [13.5, '--text-sm'], [15, '--text-base'], [17, '--text-lg'], [22, '--text-xl'], [24, '--ui-fs-h1']];
const FS_SP = [[13.5, '--text-xs'], [15, '--text-sm'], [16.5, '--text-base'], [18.5, '--text-lg'], [22, '--text-xl']];
function fsVar(px, phone) {
  if (px >= 26) return null;                    // 大きな数字はそのまま
  for (const [max, name] of (phone ? FS_SP : FS_PC)) if (px <= max) return name;
  return phone ? '--ui-fs-h1' : null;
}
function rVar(px) {
  if (px === 0) return null;
  if (px >= 30) return null;                    // 999px などの丸い形
  if (px <= 5) return '--ui-r-sm';
  if (px <= 10) return '--ui-r';
  return '--ui-r-lg';
}

// ── 行ごとに「スマホの指定の中か」を数える（@media (max-width: ≦600px) の中） ──
function phoneLines(text) {
  const lines = text.split('\n');
  const res = new Array(lines.length).fill(false);
  const stack = [];  // 開いている { ごとに「スマホか」
  let pendingPhone = null;
  lines.forEach((ln, i) => {
    const m = ln.match(/@media[^{]*max-width\s*:\s*(\d+)px/);
    if (m) pendingPhone = +m[1] <= 600; else if (/@media/.test(ln)) pendingPhone = false;
    const inPhone = stack.some(Boolean);
    res[i] = inPhone;
    for (const ch of ln.replace(/\/\*.*?\*\//g, '')) {
      if (ch === '{') { stack.push(pendingPhone === true); pendingPhone = null; }
      else if (ch === '}') stack.pop();
    }
    if (stack.some(Boolean)) res[i] = res[i] || /:/.test(ln);
  });
  return res;
}

// ── 1 行を調べる（CSS の宣言） ──
function checkCssLine(ln) {
  const out = [];
  if (/ui-ok/.test(ln)) return out;
  const code = ln.replace(/\/\*.*?\*\//g, '');
  const vfree = code.replace(/var\([^()]*(\([^()]*\))?[^()]*\)/g, '');   // var(--x, #fff) の予備の値は数えない
  for (const m of vfree.matchAll(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g)) {
    if (/url\(/.test(vfree) || /^\s*#[\w-]+\s*[,{]/.test(code) || /(^|[\s,>+~(])#[a-zA-Z_-][\w-]*/.test(m[0])) continue;
    if (!isWhiteBlack(m[0])) out.push({ kind: 'color', val: m[0] });
  }
  const fsM = code.match(/font-size\s*:\s*([0-9.]+)px/);
  if (fsM && +fsM[1] < 24) out.push({ kind: 'font', val: fsM[1] + 'px' });
  const rM = code.match(/border(?:-[a-z]+)*-radius\s*:\s*([^;]+)/);
  if (rM) for (const p of rM[1].matchAll(/([0-9.]+)px/g)) { const v = +p[1]; if (v > 0 && v < 30) { out.push({ kind: 'radius', val: p[0] }); break; } }
  const tM = code.match(/transition(?:-duration)?\s*:\s*([^;]+)/);
  if (tM && /(^|[\s,])\.?[0-9.]+m?s\b/.test(tM[1].replace(/var\([^)]*\)/g, '')) && !/\b0s\b|0\.01ms/.test(tM[1])) out.push({ kind: 'motion', val: tM[1].trim().slice(0, 40) });
  const kM = code.match(/@keyframes\s+([\w-]+)/);
  if (kM && !/^ui-/.test(kM[1])) out.push({ kind: 'keyframes', val: kM[1] });
  return out;
}
// JS／HTML は「見た目を直接書いている行」の色だけ（style=・.style.・cssText）
function checkJsLine(ln) {
  if (/ui-ok/.test(ln)) return [];
  if (!/style|color|background|border/i.test(ln)) return [];
  const out = [];
  for (const m of ln.replace(/var\([^)]*\)/g, '').matchAll(/(?<![&\w])#[0-9a-fA-F]{6}\b|(?<![&\w])#[0-9a-fA-F]{3}\b(?![\w-])/g)) {
    if (!isWhiteBlack(m[0])) out.push({ kind: 'color', val: m[0] });
  }
  return out;
}
const MSG = {
  color: v => `決まりにない色 ${v}（var(--ui-*) を使う。近い色: ${suggestColor(v)}）`,
  font: v => `文字の大きさを px で直書き ${v}（var(--text-*) を使う）`,
  radius: v => `角の丸みを px で直書き ${v}（var(--ui-r-sm|--ui-r|--ui-r-lg) を使う）`,
  motion: v => `動きの長さを直書き「${v}」（var(--ui-dur-fast|--ui-dur|--ui-dur-slow) と var(--ui-ease) を使う）`,
  keyframes: v => `新しい動き @keyframes ${v}（共通の .ui-flash／.ui-in-right／.ui-in-up／.ui-pop で足りないか確かめる）`,
};
let TOKENS = null;
function suggestColor(v) {
  TOKENS = TOKENS || readTokens();
  const n = nearest(normHex(v), TOKENS);
  return `var(${n.t.name}) ${n.t.hex}・差 ${n.d.toFixed(0)}`;
}

// ── --diff：足した行だけを調べる ──
function runDiff(base) {
  base = base || 'origin/main';
  let diff;
  try {
    // 分かれた所（merge-base）から、まだコミットしていない変更も含めて比べる（CI ではコミット済みの中身と同じ）
    const mb = execSync(`git merge-base ${base} HEAD`, { cwd: ROOT, encoding: 'utf8' }).trim();
    diff = execSync(`git -c core.quotepath=false diff -U0 ${mb} -- '*.css' '*.js' '*.html'`, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }); }
  catch (e) { console.error('git diff に失敗しました：' + e.message); process.exit(0); }
  const hits = [];
  let file = null, line = 0;
  for (const ln of diff.split('\n')) {
    if (ln.startsWith('+++ ')) { file = ln.slice(6); continue; }
    const h = ln.match(/^@@ -\S+ \+(\d+)/);
    if (h) { line = +h[1]; continue; }
    if (!file || ln.startsWith('---')) continue;
    if (ln.startsWith('+')) {
      if (!SKIP.some(r => r.test(file))) {
        const isCss = file.endsWith('.css');
        for (const f of (isCss ? checkCssLine(ln.slice(1)) : checkJsLine(ln.slice(1)))) hits.push({ file, line, ...f });
      }
      line++;
    }
  }
  const by = { color: 0, font: 0, radius: 0, motion: 0, keyframes: 0 };
  hits.forEach(h => by[h.kind]++);
  const gha = !!process.env.GITHUB_ACTIONS;
  hits.slice(0, 60).forEach(h => {
    const msg = MSG[h.kind](h.val);
    if (gha) console.log(`::warning file=${h.file},line=${h.line},title=見た目の決まり::${msg}`);
    else console.log(`${h.file}:${h.line}  ${msg}`);
  });
  const sum = hits.length
    ? `見た目の決まりの外の値が ${hits.length} か所（色 ${by.color}・文字の大きさ ${by.font}・角の丸み ${by.radius}・動き ${by.motion + by.keyframes}）。\n` +
      `決まりの値に置き換えるには: node scripts/design-lint.js --fix <CSS ファイル>（色は近いものだけ）。どうしても要る行は末尾に /* ui-ok: 理由 */。`
    : '見た目の決まりの外の値はありません。';
  console.log('\n' + sum);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const rows = hits.slice(0, 60).map(h => `| \`${h.file}:${h.line}\` | ${MSG[h.kind](h.val)} |`).join('\n');
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## 🎨 見た目の決まり（design-lint）\n\n${sum}\n\n` + (hits.length ? `| 場所 | 内容 |\n|---|---|\n${rows}\n` : ''));
  }
  // 知らせるだけで止めない（最初の段階）。止めたくなったら DESIGN_LINT_STRICT=1
  process.exit(process.env.DESIGN_LINT_STRICT && hits.length ? 1 : 0);
}

// ── --stats：アプリ全体の散らかり度 ──
function runStats(asJson) {
  const files = fs.readdirSync(CSS_DIR).filter(f => f.endsWith('.css'));
  let all = '', bytes = 0;
  const perFile = [];
  for (const f of files) {
    const t = fs.readFileSync(path.join(CSS_DIR, f), 'utf8');
    all += t + '\n'; bytes += Buffer.byteLength(t);
    const skip = SKIP.some(r => r.test('css/' + f));
    if (skip) continue;
    let off = 0;
    t.split('\n').forEach(ln => { off += checkCssLine(ln).length; });
    perFile.push({ file: f, offRule: off, usesUi: /var\(--ui-/.test(t) });
  }
  const uniq = re => new Set((all.match(re) || []).map(s => s.replace(/\s+/g, '').toLowerCase())).size;
  const js = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  const s = {
    date: new Date().toISOString().slice(0, 10),
    cssFiles: files.length,
    cssKB: Math.round(bytes / 1024),
    filesUsingUiKit: perFile.filter(p => p.usesUi).length,
    distinctColors: new Set((all.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g) || []).map(normHex)).size,
    distinctFontSizes: uniq(/font-size\s*:\s*[0-9.]+px/g),
    distinctRadius: uniq(/border-radius\s*:\s*[0-9.]+px/g),
    distinctZIndex: uniq(/z-index\s*:\s*\d+/g),
    important: (all.match(/!important/g) || []).length,
    distinctDurations: new Set((all.match(/transition[a-z-]*\s*:[^;]*/g) || []).join(' ').match(/(?<![\w.-])\.?\d*\.?\d+m?s\b/g) || []).size,
    keyframes: new Set((all.match(/@keyframes\s+[\w-]+/g) || []).map(k => k.replace(/@keyframes\s+/, ""))).size,
    disabledOpacities: new Set((all.match(/:disabled[^{]*\{[^}]*opacity\s*:\s*[0-9.]+/g) || []).map(x => x.replace(/.*opacity\s*:\s*/, '').replace(/^0\./, '.'))).size,
    offRuleTotal: perFile.reduce((a, p) => a + p.offRule, 0),
    worstFiles: perFile.sort((a, b) => b.offRule - a.offRule).slice(0, 10).map(p => ({ file: p.file, offRule: p.offRule })),
    uiBtnInJs: 0,
  };
  try { s.uiBtnInJs = Number(execSync(`grep -rl "ui-btn\\|ui-chip" "${path.join(APP, 'js')}" | wc -l`, { encoding: 'utf8' }).trim()); } catch (e) {}
  void js;
  if (asJson) { console.log(JSON.stringify(s, null, 2)); return; }
  console.log(`📊 見た目の散らかり度（${s.date}）
  CSS ファイル            ${s.cssFiles} 本・${s.cssKB} KB
  決まり（--ui-*）を使う  ${s.filesUsingUiKit} 本
  色の種類                ${s.distinctColors}
  文字の大きさ（px）      ${s.distinctFontSizes} 種
  角の丸み（px）          ${s.distinctRadius} 種
  重なり順（z-index）     ${s.distinctZIndex} 種
  !important              ${s.important}
  動きの長さ              ${s.distinctDurations} 種
  動き（@keyframes）      ${s.keyframes} 種
  押せないときの薄さ      ${s.disabledOpacities} 種
  決まりの外の値（合計）  ${s.offRuleTotal}
  部品 .ui-btn/.ui-chip を使う JS  ${s.uiBtnInJs} 本
  決まりの外が多いファイル: ${s.worstFiles.map(w => w.file + ' ' + w.offRule).join(' / ')}`);
}

// ── --fix：決まりの値へ寄せる ──
const COLOR_TH = 12;   // 見た目の差（ΔE）がこれ以下の色だけ置き換える
function fixFile(file) {
  TOKENS = TOKENS || readTokens();
  const src = fs.readFileSync(file, 'utf8');
  const phone = phoneLines(src);
  const left = new Map();
  let nC = 0, nF = 0, nR = 0, nM = 0;
  const out = src.split('\n').map((ln, i) => {
    if (/ui-ok/.test(ln)) return ln;
    // コメントの中は触らない（行の中のコメントを一度よける）
    const parts = ln.split(/(\/\*.*?\*\/)/);
    return parts.map(seg => {
      if (seg.startsWith('/*')) return seg;
      // 宣言の値の部分だけ（セレクタの #id はよける）
      return seg.replace(/([a-z-]+\s*:\s*)([^;{}]+)/gi, (all, prop, val) => {
        if (/^\s*(--ui-|--text-)/.test(prop)) return all;
        let v = val;
        // var(--x, #hex) の予備の値の中は触らない
        const keep = [];
        v = v.replace(/var\([^()]*(\([^()]*\))?[^()]*\)/g, s => { keep.push(s); return `\u0000${keep.length - 1}\u0000`; });
        v = v.replace(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g, h => {
          if (isWhiteBlack(h)) return h;
          const n = nearest(normHex(h), TOKENS, !/^\s*color\s*:/i.test(prop));
          if (n.d <= COLOR_TH) { nC++; return `var(${n.t.name})`; }
          left.set(normHex(h), (left.get(normHex(h)) || 0) + 1);
          return h;
        });
        if (/^\s*font-size\s*:/i.test(prop)) {
          v = v.replace(/^(\s*)([0-9.]+)px/, (s, sp, px) => { const n = fsVar(+px, phone[i]); if (!n) return s; nF++; return `${sp}var(${n})`; });
        }
        if (/^\s*transition(-duration)?\s*:/i.test(prop)) {
          v = v.replace(/(^|[\s,])(\.?[0-9.]+)(m?s)\b/g, (s, pre, n, u) => {
            const sec = u === 'ms' ? +n / 1000 : +n;
            if (!sec || sec > 0.45) return s;
            nM++; return pre + (sec <= 0.14 ? 'var(--ui-dur-fast)' : sec <= 0.22 ? 'var(--ui-dur)' : 'var(--ui-dur-slow)');
          });
          v = v.replace(/\b(ease-out|ease-in-out|ease)\b/g, () => 'var(--ui-ease)');
        }
        if (/^\s*border(-[a-z]+)*-radius\s*:/i.test(prop)) {
          v = v.replace(/([0-9.]+)px/g, (s, px) => { const n = rVar(+px); if (!n) return s; nR++; return `var(${n})`; });
        }
        v = v.replace(/\u0000(\d+)\u0000/g, (_, k) => keep[+k]);
        return prop + v;
      });
    }).join('');
  }).join('\n');
  if (out !== src) fs.writeFileSync(file, out);
  const rest = [...left.entries()].sort((a, b) => b[1] - a[1]).map(([h, c]) => `${h}×${c}`).join(' ');
  console.log(`${path.relative(ROOT, file)}: 色 ${nC}・文字 ${nF}・丸み ${nR}・動き ${nM} を決まりへ` + (rest ? `（決まりから遠く残した色: ${rest}）` : ''));
}

// ── 入口 ──
const args = process.argv.slice(2);
if (args[0] === '--diff') runDiff(args[1]);
else if (args[0] === '--stats') runStats(args.includes('--json'));
else if (args[0] === '--fix') { args.slice(1).forEach(f => fixFile(path.resolve(f))); }
else if (args[0] === '--nearest') { TOKENS = readTokens(); args.slice(1).forEach(h => console.log(h, suggestColor(h))); }
else {
  console.log('使い方: node scripts/design-lint.js --diff [基準] | --stats [--json] | --fix <CSS…> | --nearest <#色…>');
}
