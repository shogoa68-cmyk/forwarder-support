#!/usr/bin/env node
// バックアップの仕組みの試験（本物の Supabase・ドライブには接続しない）。
//   使い捨ての PostgreSQL（TEST_DB_ADMIN_URL＝createdb できる接続先）に Supabase の簡易な再現を作り、
//   ファイル（Storage）・Google の許可・ドライブは、この中の小さなにせものサーバーで代わりをする。
//   使い方：TEST_DB_ADMIN_URL=postgres://postgres:pw@localhost:5432/postgres node scripts/backup/backup-test.mjs
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pickTrash } from './backup.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const ADMIN = process.env.TEST_DB_ADMIN_URL || 'postgres://postgres:pw@localhost:5432/postgres';
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('✗ NG ' + name + (extra ? '（' + extra + '）' : '')); } };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });

// ── 練習用のデータベース ──
const DB = 'fwdbk_test_' + process.pid;
sh('psql', ['-d', ADMIN, '-Xqc', `drop database if exists ${DB}`]);
if (sh('psql', ['-d', ADMIN, '-Xqc', `create database ${DB}`]).status !== 0) { console.error('データベースを作れません'); process.exit(1); }
const DBURL = ADMIN.replace(/\/[^/]*$/, '/' + DB);
const psql = (q) => sh('psql', ['-d', DBURL, '-XqAt', '-v', 'ON_ERROR_STOP=1', '-c', q]);
psql(`create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text);
insert into auth.users values ('11111111-1111-1111-1111-111111111111','a@example.com');
create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (id serial, bucket_id text, name text, metadata jsonb, created_at timestamptz default now(), updated_at timestamptz default now());
insert into storage.buckets values ('ops-files','ops-files',false),('quote-temp','quote-temp',false);
create table public.quote_presets (id text primary key, name text, data jsonb);
insert into public.quote_presets select 'p'||g, '案件'||g, jsonb_build_object('n',g) from generate_series(1,25) g;
create table public.bookmarks (id serial primary key, url text);
insert into public.bookmarks (url) values ('https://example.com');`);
const addObj = (b, n, body, upd = 'now()') => psql(`insert into storage.objects (bucket_id,name,metadata,updated_at) values ('${b}','${n}','{"size":${Buffer.byteLength(body)},"mimetype":"application/pdf"}',${upd})`);
const BODIES = { 'ops-files/2026-11/a.pdf': 'AAA-本文', 'ops-files/2026-11/b.pdf': 'BBBBBB', 'quote-temp/p1/t.pdf': 'TEMP' };
for (const [k, v] of Object.entries(BODIES)) { const [b, ...r] = k.split('/'); addObj(b, r.join('/'), v); }

// ── にせものサーバー（Storage・Google の許可・ドライブ）──
const drive = new Map(); let seq = 0; const storageHits = []; let tokenCalls = 0;
const read = (req) => new Promise((res) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => res(Buffer.concat(c))); });
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); const body = await read(req);
  const json = (o, code = 200, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/token') { tokenCalls++; return json(new URLSearchParams(body.toString()).get('refresh_token') === 'rt' ? { access_token: 'at' } : { error: 'invalid_grant' }, 200); }
  if (u.pathname.startsWith('/storage/v1/object/authenticated/')) {
    if (req.headers.authorization !== 'Bearer svc') return json({}, 401);
    const key = u.pathname.slice('/storage/v1/object/authenticated/'.length).split('/').map(decodeURIComponent).join('/');
    storageHits.push(key);
    if (!(key in BODIES)) return json({}, 404);
    res.writeHead(200); return res.end(BODIES[key]);
  }
  // アップロード先（/session）は Authorization なしで呼ばれる
  const ss = u.pathname.match(/^\/session\/(.+)$/);
  if (ss) { const f = drive.get(ss[1]); f.data = body; f.size = String(body.length); delete f.pending; return json({ id: f.id, size: f.size }); }
  if (req.headers.authorization !== 'Bearer at') return json({}, 401);
  // ドライブ
  if (u.pathname === '/drive/v3/files' && req.method === 'GET') {
    const qs = u.searchParams.get('q');
    let files = [...drive.values()].filter((f) => !f.trashed);
    if (/fwdBackupRoot/.test(qs)) files = files.filter((f) => f.appProperties?.fwdBackupRoot === '1');
    else if (/fwdBackupIndex/.test(qs)) files = files.filter((f) => f.appProperties?.fwdBackupIndex === '1');
    else { const p = (qs.match(/'([^']+)' in parents/) || [])[1]; files = files.filter((f) => (f.parents || []).includes(p)); }
    return json({ files: files.map(({ data, ...f }) => f) });
  }
  if (u.pathname === '/drive/v3/files' && req.method === 'POST') { const m = JSON.parse(body); const id = 'f' + ++seq; drive.set(id, { id, ...m }); return json({ id }); }
  const one = u.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
  if (one && req.method === 'GET' && u.searchParams.get('alt') === 'media') { const f = drive.get(one[1]); res.writeHead(200); return res.end(f.data); }
  if (one && req.method === 'PATCH') { Object.assign(drive.get(one[1]), JSON.parse(body)); return json({}); }
  const up = u.pathname.match(/^\/upload\/drive\/v3\/files\/?([^/]*)$/);
  if (up && u.searchParams.get('uploadType') === 'resumable' && req.method === 'POST') {
    const m = JSON.parse(body); const id = 'f' + ++seq; drive.set(id, { id, ...m, createdTime: new Date().toISOString(), pending: true });
    return json({}, 200, { Location: `http://127.0.0.1:${server.address().port}/session/${id}` });
  }
  if (up && up[1] && u.searchParams.get('uploadType') === 'media') { drive.get(up[1]).data = body; return json({ id: up[1] }); }
  if (up && u.searchParams.get('uploadType') === 'multipart') {
    const txt = body.toString(); const parts = txt.split(/--fwdb\d+/);
    const meta = JSON.parse(parts[1].split('\r\n\r\n')[1].trim()); const data = parts[2].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, '');
    const id = 'f' + ++seq; drive.set(id, { id, ...meta, data: Buffer.from(data) }); return json({ id });
  }
  json({ error: 'unknown ' + req.method + ' ' + u.pathname }, 404);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

// ── 鍵（2 人分）──
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fwdbkt-'));
const keys = [1, 2].map((i) => { const f = path.join(tmp, `key${i}.txt`); sh('age-keygen', ['-o', f]); return { f, pub: fs.readFileSync(f, 'utf8').match(/age1[0-9a-z]+/)[0] }; });

const ENV = { ...process.env, SUPABASE_DB_URL: DBURL, SUPABASE_URL: BASE, SUPABASE_SERVICE_ROLE_KEY: 'svc', BACKUP_AGE_RECIPIENTS: keys.map((k) => k.pub).join('\n'),
  GDRIVE_CLIENT_ID: 'cid', GDRIVE_CLIENT_SECRET: 'csec', GDRIVE_REFRESH_TOKEN: 'rt', BACKUP_GOOGLE_TOKEN_URL: BASE + '/token', BACKUP_DRIVE_API: BASE, GITHUB_STEP_SUMMARY: '' };
async function bk(args, extra) {
  const { spawn } = await import('node:child_process');
  return new Promise((res) => {
    const p = spawn('node', [path.join(ROOT, 'scripts/backup/backup.mjs'), ...args], { env: { ...ENV, ...extra } });
    let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); p.on('close', (code) => res({ code, out }));
  });
}
const unpack = (file, key, dir) => { fs.mkdirSync(dir, { recursive: true }); return sh('sh', ['-c', `age -d -i "${key}" "${file}" | tar -xz -C "${dir}"`]); };
const backups = () => [...drive.values()].filter((f) => f.appProperties?.fwdBackup === '1' && !f.trashed).sort((a, b) => (a.appProperties.at < b.appProperties.at ? -1 : 1));

try {
  // 1) 測るだけ
  let r = await bk(['--measure'], { BACKUP_AGE_RECIPIENTS: '', GDRIVE_REFRESH_TOKEN: '' });
  check('測るだけ：鍵やドライブの設定なしで動く', r.code === 0, r.out);
  check('測るだけ：通信量の見込みと判定を出す', /1 か月の通信量の見込み/.test(r.out) && /判定：/.test(r.out));
  check('測るだけ：ファイルは取りに行かない・ドライブにも触らない', storageHits.length === 0 && tokenCalls === 0);
  check('測るだけ：一時ファイルは対象外の数に入らない（2 個）', /ファイル：2 個/.test(r.out), r.out);

  // 2) 1 回目（全部）
  r = await bk([]);
  check('1 回目：成功する', r.code === 0, r.out);
  check('1 回目：ドライブにフォルダを作る', [...drive.values()].some((f) => f.appProperties?.fwdBackupRoot === '1'));
  const b1 = backups();
  check('1 回目：暗号化したバックアップが 1 つ・名前は -full', b1.length === 1 && /-full\.tar\.gz\.age$/.test(b1[0].name), b1.map((f) => f.name).join());
  check('1 回目：一時ファイル（quote-temp）は取らない', !storageHits.some((k) => k.startsWith('quote-temp/')) && storageHits.length === 2, storageHits.join());
  check('記録に件数・ファイル名・接続文字列が出ない', !/a\.pdf|案件|25 件|pw@|svc\b/.test(r.out), r.out);
  const f1 = path.join(tmp, 'b1.age'); fs.writeFileSync(f1, b1[0].data);
  check('暗号化されている（中身の文字が見えない）', !fs.readFileSync(f1).includes('AAA') && fs.readFileSync(f1).slice(0, 20).toString().includes('age-encryption.org'));
  for (const [i, k] of keys.entries()) { const d = path.join(tmp, `u1k${i}`); check(`鍵 ${i + 1} 人目で開ける`, unpack(f1, k.f, d).status === 0 && fs.existsSync(path.join(d, 'backup/manifest.json'))); }
  const other = path.join(tmp, 'other.txt'); sh('age-keygen', ['-o', other]);
  check('ほかの鍵では開けない', unpack(f1, other, path.join(tmp, 'x')).status !== 0);
  const m1 = JSON.parse(fs.readFileSync(path.join(tmp, 'u1k0/backup/manifest.json'), 'utf8'));
  check('目録に表の件数が入る（中だけ）', m1.tables.quote_presets === 25 && m1.tables.bookmarks === 1);
  check('ファイルの実体が入る', fs.readFileSync(path.join(tmp, 'u1k0/backup/storage/ops-files/2026-11/a.pdf'), 'utf8') === 'AAA-本文');

  // 3) データベースを練習用の別のデータベースへ戻せる
  const R = DB + '_r'; sh('psql', ['-d', ADMIN, '-Xqc', `create database ${R}`]);
  const RURL = ADMIN.replace(/\/[^/]*$/, '/' + R);
  const rr = sh('bash', [path.join(ROOT, 'scripts/backup/restore-db.sh'), path.join(tmp, 'u1k0/backup/db/public.dump')], { env: { ...process.env, TARGET_DB_URL: RURL } });
  check('データベースを戻せる（件数が同じ）', rr.status === 0 && sh('psql', ['-d', RURL, '-XAtc', 'select count(*) from quote_presets']).stdout.trim() === '25', rr.stderr);
  sh('psql', ['-d', ADMIN, '-Xqc', `drop database ${R}`]);

  // 4) 2 回目（差分）：ファイルを 1 つ足す・1 つ変える
  BODIES['ops-files/2026-12/c.pdf'] = 'CCC'; addObj('ops-files', '2026-12/c.pdf', 'CCC');
  BODIES['ops-files/2026-11/b.pdf'] = 'BBBBBB-2'; psql(`update storage.objects set updated_at=now()+interval '1 min', metadata='{"size":8}' where name='2026-11/b.pdf'`);
  storageHits.length = 0;
  r = await bk([]);
  const b2 = backups();
  check('2 回目：差分（-inc）になる', r.code === 0 && b2.length === 2 && /-inc\./.test(b2[1].name), r.out);
  check('2 回目：増えた・変わったファイルだけ取る', storageHits.sort().join() === ['ops-files/2026-11/b.pdf', 'ops-files/2026-12/c.pdf'].join(), storageHits.join());
  check('2 回目：つながる「全部の回」を覚えている', b2[1].appProperties.base === b2[0].name);

  // 5) 3 回目：何も変わらなければファイルは取らない／ファイルを 1 つ消す
  psql(`delete from storage.objects where name='2026-11/a.pdf'`); storageHits.length = 0;
  r = await bk([]);
  check('3 回目：変わっていないファイルは取らない', r.code === 0 && storageHits.length === 0, storageHits.join());

  // 6) ファイルの戻し（全部 → 差分 → 差分）
  const dirs = backups().map((f, i) => { const fp = path.join(tmp, `c${i}.age`); fs.writeFileSync(fp, f.data); const d = path.join(tmp, `c${i}`); unpack(fp, keys[1].f, d); return d; });
  const rs = sh('node', [path.join(ROOT, 'scripts/backup/restore-storage.mjs'), '--dry-run', ...dirs]);
  check('ファイルの戻し：最後の時点にあった 2 個だけ（消したものは戻さない）', rs.status === 0 && /戻したファイル 2 個/.test(rs.stdout), rs.stdout + rs.stderr);
  const rs2 = sh('node', [path.join(ROOT, 'scripts/backup/restore-storage.mjs'), '--dry-run', dirs[1]]);
  check('ファイルの戻し：先頭が全部の回でないと止める', rs2.status !== 0);
  // 実際に戻す（にせものの戻し先へ）
  const put = [];
  const rsrv = http.createServer(async (req, res) => { const b = await read(req); put.push([decodeURIComponent(req.url), b.toString(), req.headers['x-upsert']]); res.writeHead(200); res.end('{}'); });
  await new Promise((r) => rsrv.listen(0, '127.0.0.1', r));
  const rs3 = await new Promise(async (res) => { const { spawn } = await import('node:child_process'); const p = spawn('node', [path.join(ROOT, 'scripts/backup/restore-storage.mjs'), ...dirs], { env: { ...process.env, TARGET_SUPABASE_URL: `http://127.0.0.1:${rsrv.address().port}`, TARGET_SERVICE_ROLE_KEY: 'k' } }); let o = ''; p.stdout.on('data', (d) => (o += d)); p.on('close', (c) => res({ c, o })); });
  rsrv.close();
  const got = Object.fromEntries(put.map(([u, b]) => [u.replace('/storage/v1/object/', ''), b]));
  check('ファイルの戻し：新しい中身で戻る', rs3.c === 0 && got['ops-files/2026-11/b.pdf'] === 'BBBBBB-2' && got['ops-files/2026-12/c.pdf'] === 'CCC' && !got['ops-files/2026-11/a.pdf'], JSON.stringify(got) + rs3.o);

  // 7) 許可が切れたとき
  r = await bk([], { GDRIVE_REFRESH_TOKEN: 'bad' });
  check('ドライブの許可が切れたら、分かる文で止める', r.code !== 0 && /ドライブの許可を取れませんでした/.test(r.out), r.out);
  r = await bk([], { BACKUP_AGE_RECIPIENTS: '' });
  check('鍵をかける鍵が無ければ止める（暗号化せずに送らない）', r.code !== 0 && /BACKUP_AGE_RECIPIENTS/.test(r.out));
  r = await bk([], { SUPABASE_DB_URL: DBURL.replace(DB, 'nope_db') });
  check('データベースのエラーでも接続文字列を出さない', r.code !== 0 && !/pw@|postgres:\/\/postgres/.test(r.out), r.out);

  // 8) 古い世代の整理（純粋な関数）
  const mk = (i, kind, base) => ({ id: 'x' + i, name: 'n' + i, appProperties: { fwdBackup: '1', kind, base: base || 'n' + i, at: `2026-01-${String(i).padStart(2, '0')}T00:00:00Z` } });
  const fl = []; let curFull = null;
  for (let i = 1; i <= 40; i++) { const full = i === 1 || i === 15 || i === 30; if (full) curFull = 'n' + i; fl.push(mk(i, full ? 'full' : 'inc', curFull)); }
  const tr = new Set(pickTrash(fl, 10, 12).map((f) => f.name));
  check('整理：新しい 10 個は残す', [...Array(10)].every((_, k) => !tr.has('n' + (40 - k))));
  check('整理：残す差分がつながる「全部の回」とその後は残す', !tr.has('n30') && !tr.has('n31'));
  check('整理：古い差分はごみ箱へ・古い「全部の回」は残す', tr.has('n2') && tr.has('n29') && !tr.has('n1') && !tr.has('n15'));
  const tr2 = new Set(pickTrash(fl, 5, 1).map((f) => f.name));
  check('整理：毎月分は新しい数だけ残す', tr2.has('n1') && tr2.has('n15') && !tr2.has('n30'));
} finally {
  server.close();
  sh('psql', ['-d', ADMIN, '-Xqc', `drop database if exists ${DB}`]);
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} 件成功・${fail} 件失敗`);
process.exit(fail ? 1 : 0);
