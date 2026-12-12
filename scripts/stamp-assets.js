#!/usr/bin/env node
/* stamp-assets.js — デプロイのとき、公開 HTML が読み込むローカルの CSS/JS に
 * 「ファイルの中身のハッシュ」（sha256 の先頭 8 文字）を ?v= として付ける。
 *
 *   ・中身が変わったファイルだけ印が変わる＝変わっていないファイルはブラウザの控え（キャッシュ）を
 *     そのまま使える（以前はデプロイのたびに全ファイルの印が変わり、毎回 約 150 本を読み直していた）。
 *   ・サイト全体の版（コミット SHA）は <meta name="app-version"> として <head> に入れる。
 *     「新しいバージョンがあります」の判定（js/update-check.js）と不具合報告の版はこれを見る。
 *   ・すでに ? の付いた参照・https:// の参照は触らない。見つからないファイルはサイトの版を付ける。
 *
 *   使い方：node scripts/stamp-assets.js <公開フォルダ> <サイトの版>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = process.argv[2] || 'フォワーダー支援';
const siteVer = (process.argv[3] || '').slice(0, 12) || 'dev';

const cache = new Map();
function hashOf(rel) {
  if (cache.has(rel)) return cache.get(rel);
  let h = null;
  try {
    const buf = fs.readFileSync(path.join(root, decodeURI(rel)));
    h = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8);
  } catch (e) { h = null; }
  cache.set(rel, h);
  return h;
}

let files = 0, refs = 0, missing = 0;
for (const name of fs.readdirSync(root)) {
  if (!name.endsWith('.html')) continue;
  const p = path.join(root, name);
  let s = fs.readFileSync(p, 'utf8');
  const stamp = (attr) => (m, rel) => {
    const h = hashOf(rel);
    refs++;
    if (!h) missing++;
    return attr + '="' + rel + '?v=' + (h || siteVer) + '"';
  };
  s = s.replace(/href="(css\/[^"?]+)"/g, stamp('href'));
  s = s.replace(/src="((?:js|shared|data)\/[^"?]+)"/g, stamp('src'));
  if (!/<meta name="app-version"/.test(s)) {
    s = s.replace(/<head([^>]*)>/i, (m) => m + '\n<meta name="app-version" content="' + siteVer + '">');
  }
  fs.writeFileSync(p, s);
  files++;
}
console.log('Stamped ' + refs + ' local assets in ' + files + ' HTML files (site version ' + siteVer +
  (missing ? ', ' + missing + ' not found → site version' : '') + ')');
