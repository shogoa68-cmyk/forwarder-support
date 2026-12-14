// ============================================================
// ops-mail-send の「判断」部分（外に出ない純粋な関数だけ）。
// Deno（Edge Function）と Node（scripts/ops-mail-tests/ops-mail-send-test.mjs）の両方で動かして試験する。
// ※ 型の注釈だけを使い、enum など Node で動かせない書き方はしない。
// ============================================================

// 宛先（To と CC の合計）の上限
export const MAX_RCPT = 10;
export const MAX_SUBJECT = 200;
export const MAX_BODY = 20000;
// 1 日（24 時間）に送れる数（宛先の数で数える＝送信サービスも宛先ごとに 1 通と数えるため）。
// Resend の無料プランは 1 日 100 通・月 3,000 通。余裕を残して既定はチーム 90・1 人 40（秘密の設定で変えられる）
export const DAY_TEAM = 90;
export const DAY_MEMBER = 40;
// 送信用の名前（アドレスの @ の前）として使えないもの（案件のアドレス c-… と、よくある管理用の名前）
export const RESERVED_LOCAL = ['postmaster', 'abuse', 'admin', 'root', 'noreply', 'no-reply', 'mailer-daemon', 'info', 'support', 'hostmaster', 'webmaster', 'security'];

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
export function isEmail(s: unknown): boolean {
  const t = String(s == null ? '' : s);
  return t.length <= 254 && EMAIL_RE.test(t) && !/\.\./.test(t);
}
export function normAddr(a: unknown): string {
  const s = String(a == null ? '' : a).trim();
  const m = s.match(/<([^<>\s]+@[^<>\s]+)>/);
  return (m ? m[1] : s).replace(/^mailto:/i, '').trim().toLowerCase();
}
// 「a@x.jp, 山田 <b@y.jp>; c@z」や配列から、アドレスの並びへ（重なりは 1 つ）。形のおかしいものは bad に
export function parseAddrs(v: unknown): { ok: string[]; bad: string[] } {
  const raw: string[] = Array.isArray(v) ? v.map((x) => String(x == null ? '' : x)) : String(v == null ? '' : v).split(/[,;、，\n]+/);
  const ok: string[] = [], bad: string[] = [];
  for (const r of raw) {
    if (!r.trim()) continue;
    const a = normAddr(r);
    if (!isEmail(a)) { bad.push(r.trim().slice(0, 80)); continue; }
    if (!ok.includes(a)) ok.push(a);
  }
  return { ok, bad };
}
// 送信用の名前（@ の前）が使えるか
export function localOk(local: unknown): boolean {
  const s = String(local == null ? '' : local);
  return /^[a-z0-9][a-z0-9._-]{1,30}$/.test(s) && !/^c-/.test(s) && !/[._-]$/.test(s) && !/\.\./.test(s) && !RESERVED_LOCAL.includes(s);
}
// 表示名（相手に見える名前）から、メールの見出しを壊す文字を除く
export function cleanName(n: unknown): string {
  return String(n == null ? '' : n).replace(/[\r\n"<>\\]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}
export function fromHeader(name: string, local: string, domain: string): string {
  const n = cleanName(name), a = local + '@' + domain;
  return n ? '"' + n + '" <' + a + '>' : a;
}
// 返信の件名（Re: が無ければ足す）
export function replySubject(s: unknown): string {
  const t = String(s == null ? '' : s).trim();
  if (!t) return '';
  return /^(re|ｒｅ)\s*[:：]/i.test(t) ? t : 'Re: ' + t;
}
// 送る内容を確かめる。err は画面で日本語に直すための記号
export function checkSend(input: any, ownDomain: string): { err: string; bad?: string[]; to: string[]; cc: string[]; subject: string; body: string } {
  const o = input && typeof input === 'object' ? input : {};
  const T = parseAddrs(o.to), C = parseAddrs(o.cc);
  const to = T.ok, cc = C.ok.filter((x) => !to.includes(x));
  const subject = String(o.subject == null ? '' : o.subject).replace(/[\r\n]+/g, ' ').trim();
  const body = String(o.body == null ? '' : o.body).replace(/\r\n?/g, '\n');
  const res = { err: '', to, cc, subject, body };
  const bad = T.bad.concat(C.bad);
  if (bad.length) return { ...res, err: 'bad_addr', bad };
  if (!to.length) return { ...res, err: 'no_to' };
  if (to.length + cc.length > MAX_RCPT) return { ...res, err: 'too_many' };
  const own = String(ownDomain || '').toLowerCase();
  // 自分たちの受け取り用ドメインへは送らない（チャットへの書き写しと、送り合いの繰り返しを防ぐ）
  if (own && to.concat(cc).some((a) => a.endsWith('@' + own))) return { ...res, err: 'own_domain' };
  if (!subject) return { ...res, err: 'no_subject' };
  if (subject.length > MAX_SUBJECT) return { ...res, err: 'subject_long' };
  if (!body.trim()) return { ...res, err: 'no_body' };
  if (body.length > MAX_BODY) return { ...res, err: 'body_long' };
  return res;
}
// 過去 24 時間に送った数（宛先の数）を数えて、まだ送れるか
export function dayLeft(rows: any[], me: string, n: number, limTeam = DAY_TEAM, limMember = DAY_MEMBER): { ok: boolean; team: number; mine: number; why: string } {
  let team = 0, mine = 0;
  for (const r of rows || []) {
    const k = Math.max(1, Number(r && r.mail && r.mail.n) || 1);
    team += k;
    if (String(r && r.created_by || '').toLowerCase() === me) mine += k;
  }
  if (mine + n > limMember) return { ok: false, team, mine, why: 'day_member' };
  if (team + n > limTeam) return { ok: false, team, mine, why: 'day_team' };
  return { ok: true, team, mine, why: '' };
}
export function newMessageId(uuid: string, domain: string): string {
  return '<' + String(uuid).replace(/[^A-Za-z0-9-]/g, '') + '@' + domain + '>';
}
// ---------- 📎 添付ファイル（2026-12） ----------
// 画面が保存領域 ops-mail の out/<案件>/<送るたびの id>/ に置いたファイル（k='up'）か、
// このチャットに届いたメールの添付（k='mail'・id＝チャットの行・i＝何番目）を付ける。
// 1 つ 10MB（保存領域の上限）・1 通の合計 20MB（相手のメールサーバーが断ることが多い大きさより下）・10 個まで
export const MAX_ATT = 10;
export const MAX_ATT_FILE = 10 * 1024 * 1024;
export const MAX_ATT_TOTAL = 20 * 1024 * 1024;
export const ATT_DAYS = 7;   // 届いた添付を残す日数（ops-mail-in の ATTACH_DAYS と同じ）
// 送ると相手のメールソフト・会社で止められる・危ない種類のファイル
export const BLOCK_EXT = ['exe', 'bat', 'cmd', 'com', 'scr', 'pif', 'msi', 'msp', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'ps1', 'psm1', 'jar', 'lnk', 'reg', 'hta', 'cpl', 'dll', 'sys', 'iso', 'img', 'vhd', 'apk', 'app', 'scf', 'inf'];
export function extOf(n: unknown): string {
  const s = String(n == null ? '' : n).trim().toLowerCase(), i = s.lastIndexOf('.');
  return i > 0 ? s.slice(i + 1) : '';
}
export function attExtOk(n: unknown): boolean { return !BLOCK_EXT.includes(extOf(n)); }
// 案件の印（q:… / j:…）を、保存領域のフォルダー名に使える形へ（ops-mail-in と同じ）
export function targetDir(target: string): string {
  return String(target || '').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 120) || 'x';
}
// 保存領域の名前に使える形（ASCII だけ。元の名前は表に残す・ops-mail-in と同じ）
export function safeName(n: unknown): string {
  const s = String(n == null ? '' : n).normalize('NFKC').split(/[\\/]/).pop() || '';
  const dot = s.lastIndexOf('.');
  const ext = dot > 0 ? s.slice(dot + 1).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toLowerCase() : '';
  const base = (dot > 0 ? s.slice(0, dot) : s).replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'file';
  return ext ? base + '.' + ext : base;
}
// 画面から届いた添付の指定を確かめる。dir＝画面が置いたフォルダー（1 通に 1 つ）
export function checkAtts(v: unknown, target: string): { err: string; dir: string; up: { p: string; n: string }[]; mail: { id: string; i: number }[] } {
  const out = { err: '', dir: '', up: [] as { p: string; n: string }[], mail: [] as { id: string; i: number }[] };
  if (v == null) return out;
  if (!Array.isArray(v)) return { ...out, err: 'att_bad' };
  if (v.length > MAX_ATT) return { ...out, err: 'att_many' };
  const pre = 'out/' + targetDir(target) + '/';
  for (const x of v) {
    const k = x && (x as any).k;
    if (k === 'up') {
      const p = String((x as any).p || '');
      const m = p.startsWith(pre) ? /^([A-Za-z0-9-]{8,40})\/([^/]{1,120})$/.exec(p.slice(pre.length)) : null;
      if (!m) return { ...out, err: 'att_bad' };
      const dir = pre + m[1];
      if (out.dir && out.dir !== dir) return { ...out, err: 'att_bad' };
      out.dir = dir;
      const n = String((x as any).n || '').replace(/[\r\n"\\/]+/g, ' ').trim().slice(0, 200) || m[2];
      if (!attExtOk(n) || !attExtOk(m[2])) return { ...out, err: 'att_type' };
      if (out.up.some((u) => u.p === p)) continue;
      out.up.push({ p, n });
    } else if (k === 'mail') {
      const id = String((x as any).id || ''), i = Number((x as any).i);
      if (!/^[A-Za-z0-9-]{8,60}$/.test(id) || !Number.isInteger(i) || i < 0 || i > 50) return { ...out, err: 'att_bad' };
      if (out.mail.some((r) => r.id === id && r.i === i)) continue;
      out.mail.push({ id, i });
    } else return { ...out, err: 'att_bad' };
  }
  return out;
}
// 集めた添付（名前・大きさ）が送れるか
export function attTotalErr(files: { n: string; s: number }[]): string {
  let t = 0;
  for (const f of files || []) {
    if (!attExtOk(f.n)) return 'att_type';
    const s = Number(f.s) || 0;
    if (s > MAX_ATT_FILE) return 'att_large';
    t += s;
  }
  if ((files || []).length > MAX_ATT) return 'att_many';
  return t > MAX_ATT_TOTAL ? 'att_total' : '';
}
// 届いた添付がまだ残っているか（ATT_DAYS 日で消える）
export function mailFileAlive(row: any, nowMs: number): boolean {
  if (!row || row.files_gone) return false;
  const t = Date.parse(String(row.created_at || ''));
  return !t || nowMs - t <= ATT_DAYS * 86400000;
}

// 送信サービス（Resend）に渡す形。attachments＝{ filename, path（期限つきのリンク） }
export function resendPayload(p: { from: string; to: string[]; cc: string[]; replyTo: string; subject: string; text: string; messageId: string; inReplyTo?: string; attachments?: { filename: string; path: string }[] }): any {
  const headers: Record<string, string> = { 'Message-ID': p.messageId };
  if (p.inReplyTo) { headers['In-Reply-To'] = p.inReplyTo; headers['References'] = p.inReplyTo; }
  const o: any = { from: p.from, to: p.to, reply_to: p.replyTo, subject: p.subject, text: p.text, headers };
  if (p.cc.length) o.cc = p.cc;
  if (p.attachments && p.attachments.length) o.attachments = p.attachments.map((a) => ({ filename: a.filename, path: a.path }));
  return o;
}
// チャットに残す 1 行（kind='sent'）。files＝付けたファイル（受け取ったメールと同じ形 {n,s,t,p}）
export function sentRow(p: { target: string; by: string; fromAddr: string; fromName: string; to: string[]; cc: string[]; subject: string; body: string; mid: string; re: string; pid: string; nowIso: string; files?: { n: string; s: number; t: string; p: string }[] }): any {
  const mail: any = { from: p.fromAddr, name: p.fromName, by: p.by, to: p.to, cc: p.cc, subject: p.subject, date: p.nowIso, re: p.re || null, pid: p.pid || null, n: p.to.length + p.cc.length, known: true };
  if (p.files && p.files.length) mail.files = p.files;
  return { target: p.target, kind: 'sent', body: p.body, mid: p.mid, created_by: p.by, mail };
}
// 送信サービスの返事のエラーを、画面に出す記号へ
export function providerErr(status: number, j: any): string {
  const name = String(j && (j.name || j.error) || '').toLowerCase();
  if (status === 401 || status === 403) return /domain|verif/.test(name + JSON.stringify(j || {}).toLowerCase()) ? 'domain_unverified' : 'provider_auth';
  if (status === 429) return 'provider_limit';
  if (status === 422 && /domain|verif/.test(JSON.stringify(j || {}).toLowerCase())) return 'domain_unverified';
  return 'provider_failed';
}
