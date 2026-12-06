#!/usr/bin/env node
// データの自動バックアップ（Supabase の外へ・暗号化して Google ドライブへ）
//
//   node scripts/backup/backup.mjs --measure   … 大きさと通信量の見込みだけ測る（データはほぼ読まない）
//   node scripts/backup/backup.mjs             … 書き出し → 暗号化 → ドライブへ保存 → 古い世代を整理
//   node scripts/backup/backup.mjs --no-upload --out DIR … ドライブへ送らず、暗号化したファイルを DIR に置く（試験用）
//   追加：--full-storage（ファイルを全部取り直す）
//
// ⚠ このリポジトリは公開。GitHub Actions の記録も公開されるため、
//    表の件数・ファイル名・お客様名など中身に関わることは絶対に記録へ出さない（合計の数字だけ）。
//
// 必要な環境変数（GitHub の Secrets／Variables に入れる。値はチャットやリポジトリに書かない）
//   SUPABASE_DB_URL            … データベースの接続文字列（Session pooler）
//   SUPABASE_SERVICE_ROLE_KEY  … ファイル（Storage）を読むためのサーバーの鍵
//   BACKUP_AGE_RECIPIENTS      … 鍵をかける鍵（age1… を 2 人分。改行かカンマ区切り。公開してよい値）
//   GDRIVE_CLIENT_ID / GDRIVE_CLIENT_SECRET / GDRIVE_REFRESH_TOKEN … ドライブへ保存する許可
// 任意
//   SUPABASE_URL               … 省略時は cloud-config.js の値
//   GDRIVE_FOLDER_ID           … 保存先のフォルダを固定するとき（省略時は自分で作ったフォルダ）
//   GDRIVE_FOLDER_NAME         … 新しく作るフォルダの名前
//   BACKUP_EXCLUDE_BUCKETS     … 対象外の保存領域（既定 quote-temp＝3 時間で消える一時ファイル）
//   BACKUP_KEEP_DAILY（30）／BACKUP_KEEP_MONTHLY（12）／BACKUP_FULL_DAY（1＝毎月 1 日にファイルを全部取り直す）
import { spawnSync, spawn } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const args = new Set(process.argv.slice(2));
const argVal = (k) => { const a = process.argv.slice(2); const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
const MEASURE = args.has('--measure');
const NO_UPLOAD = args.has('--no-upload');
const FORCE_FULL = args.has('--full-storage');
const OUT_DIR = argVal('--out');

const env = (k, d = '') => (process.env[k] ?? d).toString().trim();
const DB_URL = env('SUPABASE_DB_URL');
const SB_URL = (env('SUPABASE_URL') || 'https://uqofdnsolmrzxckmtpzv.supabase.co').replace(/\/+$/, '');
const SB_KEY = env('SUPABASE_SERVICE_ROLE_KEY');
const EXCLUDE = env('BACKUP_EXCLUDE_BUCKETS', 'quote-temp').split(/[,\s]+/).filter(Boolean);
const KEEP_DAILY = Math.max(1, parseInt(env('BACKUP_KEEP_DAILY', '30'), 10) || 30);
const KEEP_MONTHLY = Math.max(0, parseInt(env('BACKUP_KEEP_MONTHLY', '12'), 10) || 12);
const FULL_DAY = Math.min(28, Math.max(1, parseInt(env('BACKUP_FULL_DAY', '1'), 10) || 1));
const TOKEN_URL = env('BACKUP_GOOGLE_TOKEN_URL', 'https://oauth2.googleapis.com/token');
const DRIVE = env('BACKUP_DRIVE_API', 'https://www.googleapis.com').replace(/\/+$/, '');
const FREE_EGRESS = 5 * 1024 ** 3;

const summary = [];
const log = (s) => { console.log(s); };
const note = (s) => { summary.push(s); log(s); };
const die = (s) => { console.error('✗ ' + s); writeSummary('❌ ' + s); process.exit(1); };
function writeSummary(extra) {
  const f = process.env.GITHUB_STEP_SUMMARY; if (!f) return;
  try { fs.appendFileSync(f, ['## バックアップ', ...summary.map((s) => '- ' + s), extra ? '\n' + extra : ''].join('\n') + '\n'); } catch {}
}
const mb = (n) => (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 2 : 1) + ' MB';

// ── 外部コマンド ──
function run(cmd, argv, opt = {}) {
  const r = spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, ...opt });
  if (r.error) throw r.error;
  return r;
}
function need(cmd) { if (run('sh', ['-c', `command -v ${cmd}`]).status !== 0) die(`${cmd} が見つかりません`); }
// 接続文字列（パスワード入り）は記録に出さない（エラー文も scrub で消す）
const pgEnv = () => ({ ...process.env, PGCONNECT_TIMEOUT: '20' });
function sql(q) {
  const r = run('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', DB_URL, '-c', q], { env: pgEnv() });
  if (r.status !== 0) die('データベースに問い合わせできませんでした：' + scrub(r.stderr));
  return r.stdout.trim();
}
// エラー文から接続文字列・鍵らしきものを消す（記録が公開のため）
function scrub(s) {
  let t = String(s || '').slice(0, 400);
  for (const v of [DB_URL, SB_KEY, env('GDRIVE_CLIENT_SECRET'), env('GDRIVE_REFRESH_TOKEN')]) if (v) t = t.split(v).join('***');
  return t.replace(/postgres(ql)?:\/\/[^\s'"]+/g, 'postgres://***').replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '***').trim();
}

// ── データベースの大きさとファイルの一覧 ──
function dbSizes() {
  const j = sql(`select json_build_object(
    'pub', coalesce((select sum(pg_table_size(c.oid)) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p')),0),
    'auth', coalesce((select sum(pg_table_size(c.oid)) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='auth' and c.relkind='r'),0),
    'stmeta', coalesce((select sum(pg_table_size(c.oid)) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='storage' and c.relkind='r'),0),
    'tables', (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p')))`);
  return JSON.parse(j);
}
function storageList() {
  const has = sql(`select to_regclass('storage.objects') is not null`);
  if (has !== 't') return [];
  const j = sql(`select coalesce(json_agg(json_build_object('b',bucket_id,'n',name,'s',coalesce((metadata->>'size')::bigint,0),
    'u',coalesce(updated_at,created_at),'c',created_at,'m',metadata->>'mimetype') order by bucket_id,name),'[]')
    from storage.objects where name is not null and right(name,1) <> '/' and name not like '%.emptyFolderPlaceholder'`);
  return JSON.parse(j || '[]');
}
function tableCounts() {
  // 件数はアーカイブの中（暗号化）にだけ入れる。記録には出さない。
  const names = sql(`select string_agg(quote_ident(c.relname), ',') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p')`);
  if (!names) return {};
  const parts = names.split(',').map((t) => `select '${t.replace(/'/g, "''")}' as t, count(*) as n from public.${t}`);
  const j = sql(`select json_object_agg(t, n) from (${parts.join(' union all ')}) x`);
  return JSON.parse(j || '{}');
}

// ── Google ドライブ ──
let _tok = null;
async function gToken() {
  if (_tok) return _tok;
  const body = new URLSearchParams({ grant_type: 'refresh_token', client_id: env('GDRIVE_CLIENT_ID'), client_secret: env('GDRIVE_CLIENT_SECRET'), refresh_token: env('GDRIVE_REFRESH_TOKEN') });
  const r = await fetch(TOKEN_URL, { method: 'POST', body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) die('ドライブの許可を取れませんでした（' + (j.error || r.status) + '）。許可の鍵が切れていないか確かめてください');
  return (_tok = j.access_token);
}
async function g(pathq, opt = {}) {
  const r = await fetch(DRIVE + pathq, { ...opt, headers: { Authorization: 'Bearer ' + (await gToken()), ...(opt.headers || {}) } });
  if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error('ドライブ ' + r.status + ' ' + scrub(t).slice(0, 200)); }
  return r;
}
const q = (s) => encodeURIComponent(s);
async function gFind(query, fields = 'files(id,name,size,createdTime,appProperties)') {
  const out = []; let page = '';
  do {
    const r = await g(`/drive/v3/files?q=${q(query)}&fields=nextPageToken,${q(fields)}&pageSize=1000&spaces=drive${page ? '&pageToken=' + q(page) : ''}`);
    const j = await r.json(); out.push(...(j.files || [])); page = j.nextPageToken || '';
  } while (page);
  return out;
}
async function gFolder() {
  const fixed = env('GDRIVE_FOLDER_ID');
  if (fixed) return fixed;
  const hit = await gFind(`appProperties has { key='fwdBackupRoot' and value='1' } and mimeType='application/vnd.google-apps.folder' and trashed=false`, 'files(id,name)');
  if (hit.length) return hit[0].id;
  const r = await g('/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: env('GDRIVE_FOLDER_NAME', 'フォワーダー支援_バックアップ'), mimeType: 'application/vnd.google-apps.folder', appProperties: { fwdBackupRoot: '1' } }) });
  const j = await r.json(); note('ドライブにバックアップ用のフォルダを作りました（あとで好きな場所へ移したり、名前を変えたりして構いません）');
  return j.id;
}
async function gUpload(folder, file, name, appProperties, mime = 'application/octet-stream') {
  const size = (await fsp.stat(file)).size;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const init = await g('/upload/drive/v3/files?uploadType=resumable&fields=id,size', { method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(size) },
        body: JSON.stringify({ name, parents: [folder], appProperties }) });
      const loc = init.headers.get('location');
      if (!loc) throw new Error('アップロード先が返ってきませんでした');
      const r = await fetch(loc, { method: 'PUT', headers: { 'Content-Type': mime, 'Content-Length': String(size) }, body: Readable.toWeb(fs.createReadStream(file)), duplex: 'half' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error('アップロード ' + r.status);
      if (j.size != null && Number(j.size) !== size) throw new Error('保存した大きさが合いません');
      return j.id;
    } catch (e) {
      if (attempt === 3) throw e;
      log(`  ドライブへの保存をやり直します（${attempt}/3）：${scrub(e.message)}`);
      await new Promise((res) => setTimeout(res, 5000 * attempt));
    }
  }
}
async function gReadIndex(folder) {
  const hit = await gFind(`'${folder}' in parents and appProperties has { key='fwdBackupIndex' and value='1' } and trashed=false`, 'files(id)');
  if (!hit.length) return { id: null, data: null };
  try { const r = await g(`/drive/v3/files/${hit[0].id}?alt=media`); return { id: hit[0].id, data: await r.json() }; }
  catch { return { id: hit[0].id, data: null }; }
}
async function gWriteIndex(folder, id, data) {
  const body = JSON.stringify(data);
  if (id) { await g(`/upload/drive/v3/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body }); return id; }
  const boundary = 'fwdb' + Date.now();
  const multi = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: '_index（消さないでください）.json', parents: [folder], appProperties: { fwdBackupIndex: '1' } })}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
  const r = await g('/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multi });
  return (await r.json()).id;
}

// ── 古い世代の整理（ごみ箱へ移すだけ＝30 日はドライブのごみ箱から戻せる）──
//   残すもの：新しい順に KEEP_DAILY 個／そのうち最も古いものが頼る「全部取り直した回」以降のすべて（ファイルの差分のつながりを切らない）／
//             全部取り直した回のうち新しい KEEP_MONTHLY 個。
export function pickTrash(files, keepDaily, keepMonthly) {
  const list = files.filter((f) => f.appProperties && f.appProperties.fwdBackup === '1')
    .map((f) => ({ ...f, at: f.appProperties.at || f.createdTime || '' }))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const keep = new Set(list.slice(0, keepDaily).map((f) => f.id));
  const oldest = list.slice(0, keepDaily).at(-1);
  if (oldest) {
    const base = oldest.appProperties.kind === 'full' ? oldest : list.find((f) => f.name === oldest.appProperties.base);
    const from = base ? base.at : '';
    for (const f of list) if (from && f.at >= from) keep.add(f.id);
  }
  for (const f of list.filter((f) => f.appProperties.kind === 'full').slice(0, keepMonthly)) keep.add(f.id);
  return list.filter((f) => !keep.has(f.id));
}

// ── ファイル（Storage）の取得 ──
function safeRel(bucket, name) {
  const segs = String(name).split('/').filter((s) => s && s !== '.' && s !== '..');
  return path.join(bucket.replace(/[^\w.-]/g, '_'), ...segs);
}
async function fetchObject(o, dest) {
  const url = `${SB_URL}/storage/v1/object/authenticated/${encodeURIComponent(o.b)}/${String(o.n).split('/').map(encodeURIComponent).join('/')}`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY } });
      if (r.status === 404 || r.status === 400) return -1;   // 一覧のあとに消えたもの
      if (!r.ok) throw new Error('HTTP ' + r.status);
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(dest));
      return (await fsp.stat(dest)).size;
    } catch (e) {
      if (attempt === 3) throw new Error('ファイルを取れませんでした（' + scrub(e.message) + '）');
      await new Promise((res) => setTimeout(res, 2000 * attempt));
    }
  }
}
async function pool(items, n, fn) {
  let i = 0; const errs = [];
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const it = items[i++]; try { await fn(it); } catch (e) { errs.push(e); } }
  }));
  if (errs.length) throw errs[0];
}
const sha256File = (f) => new Promise((res, rej) => { const h = createHash('sha256'); fs.createReadStream(f).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });

// ────────────────────────────────────────
async function main() {
  if (!DB_URL) die('SUPABASE_DB_URL が設定されていません');
  for (const c of ['psql', 'pg_dump', 'pg_restore', 'tar', 'age']) need(c);
  const t0 = Date.now();
  const sz = dbSizes();
  const objs = storageList();
  const inObjs = objs.filter((o) => !EXCLUDE.includes(o.b));
  const stTotal = inObjs.reduce((a, o) => a + Number(o.s || 0), 0);
  const month = Date.now() - 30 * 864e5;
  const stNew30 = inObjs.filter((o) => new Date(o.u || o.c).getTime() >= month).reduce((a, o) => a + Number(o.s || 0), 0);
  const dbBytes = Number(sz.pub) + Number(sz.auth) + Number(sz.stmeta);

  if (MEASURE) {
    const monthly = dbBytes * 30 + stTotal + stNew30;
    note(`データベース：表 ${sz.tables} 個・約 ${mb(dbBytes)}（1 回の書き出しで読む量の目安）`);
    note(`ファイル：${inObjs.length} 個・約 ${mb(stTotal)}（対象外：${EXCLUDE.join('、') || 'なし'}）／最近 30 日に増えた・変わった分 約 ${mb(stNew30)}`);
    note(`毎日動かしたときの 1 か月の通信量の見込み：約 ${mb(monthly)}（無料枠 5 GB の ${(monthly / FREE_EGRESS * 100).toFixed(1)}%）`);
    note(monthly < FREE_EGRESS * 0.15 ? '判定：毎日動かしても問題ない大きさです' : monthly < FREE_EGRESS * 0.35 ? '判定：毎日でも動かせますが、ふだんの利用と合わせて枠を見ておく必要があります' : '判定：毎日は多すぎます。週 1 回などに減らす相談が必要です');
    writeSummary(); return;
  }

  const recipients = env('BACKUP_AGE_RECIPIENTS').split(/[\s,]+/).filter((s) => /^age1[0-9a-z]{20,}$/.test(s));
  if (!recipients.length) die('BACKUP_AGE_RECIPIENTS（鍵をかける鍵 age1…）が設定されていません');
  if (recipients.length < 2) note('⚠ 鍵をかける鍵が 1 つだけです（2 人分を入れることをすすめます）');
  if (!SB_KEY && inObjs.length) die('SUPABASE_SERVICE_ROLE_KEY が無いため、ファイルを取れません');
  const upload = !NO_UPLOAD;
  if (upload && !(env('GDRIVE_CLIENT_ID') && env('GDRIVE_CLIENT_SECRET') && env('GDRIVE_REFRESH_TOKEN'))) die('ドライブの許可（GDRIVE_*）が設定されていません');

  const now = new Date();
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');   // 20261206-031500
  const work = await fsp.mkdtemp(path.join(os.tmpdir(), 'fwdbk-'));
  const root = path.join(work, 'backup'); await fsp.mkdir(path.join(root, 'db'), { recursive: true });
  try {
    // 1) データベース
    const dumps = [
      { f: 'db/public.dump', a: ['-n', 'public'], must: true },
      { f: 'db/auth-data.dump', a: ['--data-only', '-n', 'auth'] },
      { f: 'db/storage-data.dump', a: ['--data-only', '-t', 'storage.buckets', '-t', 'storage.objects'] },
      { f: 'db/cron-jobs.dump', a: ['--data-only', '-t', 'cron.job'] },
    ];
    const dumped = [];
    for (const d of dumps) {
      const r = run('pg_dump', ['-d', DB_URL, '-Fc', '--no-owner', '--no-privileges', ...d.a, '-f', path.join(root, d.f)], { env: pgEnv() });
      if (r.status !== 0) { if (d.must) die('データベースを書き出せませんでした：' + scrub(r.stderr)); log(`  （${d.f} は書き出せなかったため飛ばしました）`); continue; }
      const chk = run('pg_restore', ['-l', path.join(root, d.f)]);
      if (chk.status !== 0) die(`書き出したデータベースのファイルが壊れています（${d.f}）`);
      dumped.push(d.f);
    }
    // 2) ファイル（前回から増えた・変わった分だけ。月に 1 回は全部）
    const hkey = env('BACKUP_INDEX_KEY') || SB_KEY || 'fwd';
    const hid = (o) => createHmac('sha256', hkey).update(`${o.b}\n${o.n}\n${o.u}\n${o.s}`).digest('hex').slice(0, 20);
    let folder = null, idx = { id: null, data: null };
    if (upload) { folder = await gFolder(); idx = await gReadIndex(folder); }
    const prev = idx.data && idx.data.v === 1 ? idx.data : null;
    const lastFull = prev && prev.lastFullAt ? new Date(prev.lastFullAt) : null;
    const fullDue = !prev || !lastFull || FORCE_FULL || !upload ||
      (now.getUTCDate() >= FULL_DAY && (lastFull.getUTCFullYear() !== now.getUTCFullYear() || lastFull.getUTCMonth() !== now.getUTCMonth()));
    const known = new Set(fullDue ? [] : prev.objects || []);
    const todo = inObjs.filter((o) => !known.has(hid(o)));
    let got = 0, gone = 0;
    await pool(todo, 6, async (o) => { const n = await fetchObject(o, path.join(root, 'storage', safeRel(o.b, o.n))); if (n < 0) gone++; else { got += n; o.inArchive = true; } });
    const kind = fullDue ? 'full' : 'inc';
    const baseName = kind === 'full' ? null : prev.lastFullName;
    const name = `fwd-backup-${stamp}-${kind}.tar.gz.age`;

    // 3) 目録（中身の件数・ファイルの一覧は暗号化した中にだけ入れる）
    const files = {};
    for (const f of dumped) files[f] = await sha256File(path.join(root, f));
    const manifest = {
      v: 1, createdAt: now.toISOString(), name, kind, base: baseName, gitSha: env('GITHUB_SHA'),
      tables: tableCounts(), dbFiles: files, excludedBuckets: EXCLUDE,
      storage: inObjs.map((o) => ({ bucket: o.b, name: o.n, size: o.s, updatedAt: o.u, mime: o.m, path: safeRel(o.b, o.n), inArchive: !!o.inArchive })),
    };
    await fsp.writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest, null, 1));
    await fsp.writeFile(path.join(root, 'README.txt'), '戻し方は リポジトリの docs/バックアップ-セットアップ.md の「戻し方」を見てください。\n');

    // 4) まとめて暗号化（暗号化前の中身は書き出した場所から消す）
    const outDir = OUT_DIR ? path.resolve(OUT_DIR) : work;
    await fsp.mkdir(outDir, { recursive: true });
    const outFile = path.join(outDir, name);
    await new Promise((res, rej) => {
      const tar = spawn('tar', ['-C', work, '-czf', '-', 'backup']);
      const age = spawn('age', [...recipients.flatMap((r) => ['-r', r]), '-o', outFile]);
      tar.stdout.pipe(age.stdin);
      let n = 0; const done = (c) => { if (c) rej(new Error('暗号化に失敗しました')); else if (++n === 2) res(); };
      tar.on('close', done); age.on('close', done); tar.on('error', rej); age.on('error', rej);
    });
    await fsp.rm(root, { recursive: true, force: true });
    const encSize = (await fsp.stat(outFile)).size;
    note(`データベース：表 ${sz.tables} 個を書き出しました（読んだ量の目安 約 ${mb(dbBytes)}）`);
    note(`ファイル：${kind === 'full' ? '全部取り直し' : '前回からの差分'} ${todo.length - gone} 個・${mb(got)}（全体 ${inObjs.length} 個）`);
    note(`暗号化したバックアップ：${mb(encSize)}（鍵 ${recipients.length} 人分）`);

    // 5) ドライブへ保存 → 目印を更新 → 古い世代をごみ箱へ
    if (upload) {
      await gUpload(folder, outFile, name, { fwdBackup: '1', kind, base: baseName || name, at: now.toISOString() });
      note('ドライブへ保存しました：' + name);
      const nextObjs = inObjs.filter((o) => known.has(hid(o)) || o.inArchive).map(hid);
      await gWriteIndex(folder, idx.id, { v: 1, lastFullAt: kind === 'full' ? now.toISOString() : prev.lastFullAt, lastFullName: kind === 'full' ? name : prev.lastFullName, updatedAt: now.toISOString(), objects: nextObjs });
      const all = await gFind(`'${folder}' in parents and trashed=false`);
      const trash = pickTrash(all, KEEP_DAILY, KEEP_MONTHLY);
      for (const f of trash) await g(`/drive/v3/files/${f.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
      if (trash.length) note(`古いバックアップ ${trash.length} 個をドライブのごみ箱へ移しました（30 日はごみ箱から戻せます）`);
      await fsp.rm(outFile, { force: true });
    } else {
      note('ドライブへは送っていません（試験用）');
    }
    note(`かかった時間：${Math.round((Date.now() - t0) / 1000)} 秒`);
    writeSummary();
  } finally {
    await fsp.rm(path.join(work, 'backup'), { recursive: true, force: true }).catch(() => {});
    if (!OUT_DIR) await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => die(scrub(e.message || e)));
