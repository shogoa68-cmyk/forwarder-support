#!/usr/bin/env node
/* bundle-assets.js — デプロイのとき、index.html が読み込むローカルの JS・CSS を
 * 「束ねて縮める」（2026-12・軽量化 E 案）。
 *
 *   ・続けて並んでいる <script src="js/…"></script>（属性なし）を 1 本のファイルにまとめる。
 *     間にあるのは空白と HTML のコメントだけのときに限る（間に画面の部品があれば別の束）。
 *     defer / async / 外部（https://）/ 中に直接書いたスクリプトは束ねず、そこで束を切る。
 *   ・続けて並んでいる <link rel="stylesheet" href="css/…">（属性はこの 2 つだけ）も同じ。
 *     media="not all" などの付いたもの（テーマの切替用）はそのまま残す。
 *   ・縮め方は「空白とコメントを取るだけ」（esbuild の minifyWhitespace）。
 *     名前の付け替え・書き換えはしないので、動きは元のまま・エラーの関数名も読める。
 *   ・束の中では、ファイルごとに「;」と /* 元のファイル名 *\/ をはさむ（不具合を追うとき用）。
 *   ・元のファイルは消さない・変えない（ほかのページ・あとから読むコードが使う）。
 *   ・あとから読む組（<script type="text/plain" data-lazy=…>・js/lazy-load.js）は、組ごとに js/lazy-<組>.js に束ねる。
 *   ・元の index.html は index-src.html として残す（束ねる前の形で開ける・困ったときの比べ用）。
 *   ・束は js/bundle-<番号>.js・css/bundle-<番号>.css に書く。印（?v=）は stamp-assets.js が付ける。
 *
 *   使い方：node scripts/bundle-assets.js <公開フォルダ> [--esbuild <esbuild のパス>]
 *   試験：scripts/design-tests/bundle-assets-test.js（束ねる前後で見た目・動きが同じか）。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const root = args[0] || 'フォワーダー支援';
const ebi = args.indexOf('--esbuild');
let esbuild;
try { esbuild = require(ebi >= 0 ? path.resolve(args[ebi + 1]) : 'esbuild'); }
catch (e) { console.error('esbuild が見つかりません（npm i esbuild）'); process.exit(1); }

const htmlPath = path.join(root, 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8');
const original = html;

const GAP = String.raw`(?:\s|<!--(?:(?!-->)[\s\S])*-->)*`;  // コメントは 1 つずつ（--> をまたがない）
const JS_TAG = String.raw`<script src="((?:js|shared|data)/[^"?]+\.js)"></script>`;
const CSS_TAG = String.raw`<link rel="stylesheet" href="(css/[^"?]+\.css)">`;

function minify(code, loader, file) {
  try {
    return esbuild.transformSync(code, { loader, minifyWhitespace: true, charset: 'utf8', legalComments: 'none' }).code;
  } catch (e) {
    throw new Error('縮められませんでした: ' + file + '\n' + e.message);
  }
}

const stat = { js: { files: 0, bundles: 0, before: 0, after: 0 }, css: { files: 0, bundles: 0, before: 0, after: 0 } };

function bundleRuns(tagSrc, kind) {
  const runRe = new RegExp(tagSrc + '(?:' + GAP + tagSrc + ')+', 'g');
  const oneRe = new RegExp(tagSrc, 'g');
  let n = 0;
  html = html.replace(runRe, (run) => {
    const files = [...run.matchAll(oneRe)].map(m => m[1]);
    const parts = [];
    for (const rel of files) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      stat[kind].before += Buffer.byteLength(src);
      const out = minify(src, kind, rel);
      // JS：前のファイルの終わりに ; が無くても次とつながらないように。'use strict' が束全体に効かないよう先頭も ;
      parts.push('/* ' + rel + ' */\n' + (kind === 'js' ? ';' : '') + out);
    }
    const body = parts.join('\n');
    n++;
    const name = (kind === 'js' ? 'js' : 'css') + '/bundle-' + n + '.' + kind;
    fs.writeFileSync(path.join(root, name), body);
    stat[kind].after += Buffer.byteLength(body);
    stat[kind].files += files.length;
    stat[kind].bundles++;
    return kind === 'js'
      ? '<script src="' + name + '"></script>'
      : '<link rel="stylesheet" href="' + name + '">';
  });
}

bundleRuns(JS_TAG, 'js');
bundleRuns(CSS_TAG, 'css');

// あとから読む組（js/lazy-load.js・軽量化 C 案）：同じ組の札を 1 本（js/lazy-<組>.js）に束ねる
const LAZY_TAG = /<script type="text\/plain" data-lazy="([\w-]+)"((?: data-tabs="[^"]*")?) data-src="((?:js|shared|data)\/[^"?]+\.js)"><\/script>/g;
const lazy = new Map();   // 組 → { tabs, files }
for (const m of html.matchAll(LAZY_TAG)) {
  if (!lazy.has(m[1])) lazy.set(m[1], { tabs: m[2], files: [] });
  lazy.get(m[1]).files.push(m[3]);
}
for (const [name, g] of lazy) {
  const parts = g.files.map((rel) => {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    stat.js.before += Buffer.byteLength(src);
    return '/* ' + rel + ' */\n;' + minify(src, 'js', rel);
  });
  const body = parts.join('\n');
  const out = 'js/lazy-' + name + '.js';
  fs.writeFileSync(path.join(root, out), body);
  stat.js.after += Buffer.byteLength(body);
  stat.js.files += g.files.length;
  stat.js.bundles++;
  let first = true;
  html = html.replace(new RegExp(LAZY_TAG.source, 'g'), (m, n) => {
    if (n !== name) return m;
    if (!first) return '';
    first = false;
    return '<script type="text/plain" data-lazy="' + name + '"' + g.tabs + ' data-src="' + out + '"></script>';
  });
}

// 安全確認：読み込みの札とコメント以外（画面の部品）が 1 文字も変わっていないこと。違えば何も書かずに止める。
const strip = (s) => s.replace(/<!--(?:(?!-->)[\s\S])*-->/g, '')
  .replace(/<script src="(?:js|shared|data)\/[^"]+"><\/script>/g, '')
  .replace(/<link rel="stylesheet" href="css\/[^"]+">/g, '')
  .replace(/<script type="text\/plain" data-lazy="[^"]*"(?: data-tabs="[^"]*")? data-src="[^"]+"><\/script>/g, '')
  .replace(/\s+/g, '');
if (strip(original) !== strip(html)) {
  console.error('束ねる前後で画面の部品が変わってしまうため、束ねずに止めました');
  process.exit(1);
}
// 元の index.html は index-src.html として残す（束ねる前の形で開いて比べられるように・検索には出さない）
fs.writeFileSync(path.join(root, 'index-src.html'),
  original.replace(/<head([^>]*)>/i, (m) => m + '\n<meta name="robots" content="noindex">'));
fs.writeFileSync(htmlPath, html);

const kb = (b) => Math.round(b / 1024) + 'KB';
for (const k of ['js', 'css']) {
  const s = stat[k];
  console.log(k.toUpperCase() + ': ' + s.files + ' 本 → ' + s.bundles + ' 本（' + kb(s.before) + ' → ' + kb(s.after) + '）');
}
