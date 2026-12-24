// ※ このファイルは scripts/cp-tests/build-edge-single.mjs が自動で作った「貼り付け用の 1 枚版」です。
//    元は supabase/functions/ops-mail-send/{index.ts, logic.ts}。手で直さず、元を直してから作り直してください。
// ============================================================
// 📤 案件のチャットからメールを送る Edge Function（Supabase / Deno）＝メール連携・送信（2026-12）
//
// 役目：ログイン中のチームメンバーが、案件のチャット（💬）から社外へメールを送る。
//   ・送信元はメンバーごとの名前（表 ops_mail_senders）＝ "山田（JCT）" <yamada@<受け取り用ドメイン>>
//   ・返信先（Reply-To）は、その案件のアドレス c-<合言葉>@<ドメイン>＝相手の返事はそのままチャットに入る（ops-mail-in）
//   ・送ったメールはチャットに kind='sent' で残す（直せない・消せない）
//   ・🏢 チームの設定 app_settings 'mail_brand'（会社名・署名と案内文・本人の会社アドレスを CC）があれば、名前に会社名を足し、
//     本文の後ろに署名と案内文を付け、本人の会社アドレス（ops_mail_senders.cc_addr）を CC に入れる（受け取った人が不審に思わないように・2026-12）
//     archive（チームのバックアップのアドレス）があれば、送ったメールの写しを BCC で送る（相手には見えない・2026-12）
//   ・送信サービスは Resend（https://resend.com）。鍵は秘密の設定 RESEND_API_KEY（リポジトリには絶対に書かない）
//   ・1 日（24 時間）に送れる数に上限（宛先の数で数える・既定はチーム 90・1 人 40＝OPS_SEND_DAY_TEAM／OPS_SEND_DAY_MEMBER）
//   ・止めるときは OPS_MAIL_SEND=0
//
// 受けるもの：POST JSON { target, to, cc, bcc?（2026-12）, subject, body（文字だけの版）, html?（書式つきの本文・2026-12＝サーバーでもう一度きれいにする）, re?（返信するメールのチャットの id）,
//   quote?（true＝返信元のメールと前のやりとりを引用して付ける・2026-12）, lang?（'en'＝署名・引用の見出し・要点を英語で・2026-12）, files?（📎 添付・2026-12）：[{ k:'up', p:'out/<案件>/<id>/<名前>', n:元の名前 } | { k:'mail', id:届いたメールの行, i:何番目 }] }
//   添付は保存領域 ops-mail から期限つきのリンクを作って Resend に渡す（Resend がそこから取り出す）。7 日で ops-mail-in が消す
//   ブラウザから呼ぶ（JWT の確認はオン）。呼べる画面の場所は OPS_MAIL_SEND_ORIGINS（無ければ AI_OCR_ALLOWED_ORIGINS と同じ）
// 必要な設定：RESEND_API_KEY／（任意）OPS_MAIL_DOMAIN（既定 fsupport-jct-ops.com）
//   ※ SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY は Supabase が自動で渡す
// 表の作成は docs/sql/ops-mail.sql（④）。手順は docs/メール連携-案件チャット.md
// ============================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

// ======== logic.ts（判断の部分）ここから ========
// ============================================================
// ops-mail-send の「判断」部分（外に出ない純粋な関数だけ）。
// Deno（Edge Function）と Node（scripts/ops-mail-tests/ops-mail-send-test.mjs）の両方で動かして試験する。
// ※ 型の注釈だけを使い、enum など Node で動かせない書き方はしない。
// ============================================================

// 宛先（To と CC の合計）の上限
const MAX_RCPT = 10;
const MAX_SUBJECT = 200;
const MAX_BODY = 20000;
const MAX_HTML = 200000;   // 書式つきの本文（HTML）の長さの上限（文字）
// 1 日（24 時間）に送れる数（宛先の数で数える＝送信サービスも宛先ごとに 1 通と数えるため）。
// Resend の無料プランは 1 日 100 通・月 3,000 通。余裕を残して既定はチーム 90・1 人 40（秘密の設定で変えられる）
const DAY_TEAM = 90;
const DAY_MEMBER = 40;
// 送信用の名前（アドレスの @ の前）として使えないもの（案件のアドレス c-… と、よくある管理用の名前）
const RESERVED_LOCAL = ['postmaster', 'abuse', 'admin', 'root', 'noreply', 'no-reply', 'mailer-daemon', 'info', 'support', 'hostmaster', 'webmaster', 'security'];

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
function isEmail(s: unknown): boolean {
  const t = String(s == null ? '' : s);
  return t.length <= 254 && EMAIL_RE.test(t) && !/\.\./.test(t);
}
function normAddr(a: unknown): string {
  const s = String(a == null ? '' : a).trim();
  const m = s.match(/<([^<>\s]+@[^<>\s]+)>/);
  return (m ? m[1] : s).replace(/^mailto:/i, '').trim().toLowerCase();
}
// 「a@x.jp, 山田 <b@y.jp>; c@z」や配列から、アドレスの並びへ（重なりは 1 つ）。形のおかしいものは bad に
function parseAddrs(v: unknown): { ok: string[]; bad: string[] } {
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
function localOk(local: unknown): boolean {
  const s = String(local == null ? '' : local);
  return /^[a-z0-9][a-z0-9._-]{1,30}$/.test(s) && !/^c-/.test(s) && !/[._-]$/.test(s) && !/\.\./.test(s) && !RESERVED_LOCAL.includes(s);
}
// 表示名（相手に見える名前）から、メールの見出しを壊す文字を除く
function cleanName(n: unknown): string {
  return String(n == null ? '' : n).replace(/[\r\n"<>\\]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}
function fromHeader(name: string, local: string, domain: string): string {
  const n = cleanName(name), a = local + '@' + domain;
  return n ? '"' + n + '" <' + a + '>' : a;
}
// 返信の件名（Re: が無ければ足す）
function replySubject(s: unknown): string {
  const t = String(s == null ? '' : s).trim();
  if (!t) return '';
  return /^(re|ｒｅ)\s*[:：]/i.test(t) ? t : 'Re: ' + t;
}
// 送る内容を確かめる。err は画面で日本語に直すための記号
// bcc（2026-12）：相手どうしには見えない写し。宛先・CC・BCC を合わせて MAX_RCPT まで
// html（2026-12・書く欄の書式）：sanitizeHtml できれいにしたものを返す（無ければ ''）。文字だけの版（body）も必ず要る
function checkSend(input: any, ownDomain: string): { err: string; bad?: string[]; to: string[]; cc: string[]; bcc: string[]; subject: string; body: string; html: string } {
  const o = input && typeof input === 'object' ? input : {};
  const T = parseAddrs(o.to), C = parseAddrs(o.cc), B = parseAddrs(o.bcc);
  const to = T.ok, cc = C.ok.filter((x) => !to.includes(x)), bcc = B.ok.filter((x) => !to.includes(x) && !cc.includes(x));
  const subject = String(o.subject == null ? '' : o.subject).replace(/[\r\n]+/g, ' ').trim();
  const body = String(o.body == null ? '' : o.body).replace(/\r\n?/g, '\n');
  const rawHtml = typeof o.html === 'string' ? o.html : '';
  const res = { err: '', to, cc, bcc, subject, body, html: '' };
  const bad = T.bad.concat(C.bad, B.bad);
  if (bad.length) return { ...res, err: 'bad_addr', bad };
  if (!to.length) return { ...res, err: 'no_to' };
  if (to.length + cc.length + bcc.length > MAX_RCPT) return { ...res, err: 'too_many' };
  const own = String(ownDomain || '').toLowerCase();
  // 自分たちの受け取り用ドメインへは送らない（チャットへの書き写しと、送り合いの繰り返しを防ぐ）
  if (own && to.concat(cc, bcc).some((a) => a.endsWith('@' + own))) return { ...res, err: 'own_domain' };
  if (!subject) return { ...res, err: 'no_subject' };
  if (subject.length > MAX_SUBJECT) return { ...res, err: 'subject_long' };
  if (!body.trim()) return { ...res, err: 'no_body' };
  if (body.length > MAX_BODY) return { ...res, err: 'body_long' };
  if (rawHtml.length > MAX_HTML) return { ...res, err: 'body_long' };
  return { ...res, html: rawHtml.trim() ? sanitizeHtml(rawHtml) : '' };
}
// 過去 24 時間に送った数（宛先の数）を数えて、まだ送れるか
function dayLeft(rows: any[], me: string, n: number, limTeam = DAY_TEAM, limMember = DAY_MEMBER): { ok: boolean; team: number; mine: number; why: string } {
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
function newMessageId(uuid: string, domain: string): string {
  return '<' + String(uuid).replace(/[^A-Za-z0-9-]/g, '') + '@' + domain + '>';
}
// ---------- 📎 添付ファイル（2026-12） ----------
// 画面が保存領域 ops-mail の out/<案件>/<送るたびの id>/ に置いたファイル（k='up'）か、
// このチャットに届いたメールの添付（k='mail'・id＝チャットの行・i＝何番目）を付ける。
// 1 つ 10MB（保存領域の上限）・1 通の合計 20MB（相手のメールサーバーが断ることが多い大きさより下）・10 個まで
const MAX_ATT = 10;
const MAX_ATT_FILE = 10 * 1024 * 1024;
const MAX_ATT_TOTAL = 20 * 1024 * 1024;
const ATT_DAYS = 7;   // 届いた添付を残す日数（ops-mail-in の ATTACH_DAYS と同じ）
// 送ると相手のメールソフト・会社で止められる・危ない種類のファイル
const BLOCK_EXT = ['exe', 'bat', 'cmd', 'com', 'scr', 'pif', 'msi', 'msp', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'ps1', 'psm1', 'jar', 'lnk', 'reg', 'hta', 'cpl', 'dll', 'sys', 'iso', 'img', 'vhd', 'apk', 'app', 'scf', 'inf'];
function extOf(n: unknown): string {
  const s = String(n == null ? '' : n).trim().toLowerCase(), i = s.lastIndexOf('.');
  return i > 0 ? s.slice(i + 1) : '';
}
function attExtOk(n: unknown): boolean { return !BLOCK_EXT.includes(extOf(n)); }
// 案件の印（q:… / j:…）を、保存領域のフォルダー名に使える形へ（ops-mail-in と同じ）
function targetDir(target: string): string {
  return String(target || '').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 120) || 'x';
}
// 保存領域の名前に使える形（ASCII だけ。元の名前は表に残す・ops-mail-in と同じ）
function safeName(n: unknown): string {
  const s = String(n == null ? '' : n).normalize('NFKC').split(/[\\/]/).pop() || '';
  const dot = s.lastIndexOf('.');
  const ext = dot > 0 ? s.slice(dot + 1).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toLowerCase() : '';
  const base = (dot > 0 ? s.slice(0, dot) : s).replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'file';
  return ext ? base + '.' + ext : base;
}
// 画面から届いた添付の指定を確かめる。dir＝画面が置いたフォルダー（1 通に 1 つ）
function checkAtts(v: unknown, target: string): { err: string; dir: string; up: { p: string; n: string }[]; mail: { id: string; i: number }[] } {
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
function attTotalErr(files: { n: string; s: number }[]): string {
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
// 📌 札を付けた添付（表 ops_mail_docs・2026-12）は日数を過ぎても残る＝kept が true で、その添付に gone の印が無ければ残っている
function mailFileAlive(row: any, nowMs: number, kept = false, i = -1): boolean {
  if (!row) return false;
  const f = i >= 0 && row.mail && Array.isArray(row.mail.files) ? row.mail.files[i] : null;
  if (f && f.gone) return false;
  if (kept) return true;
  if (row.files_gone) return false;
  const t = Date.parse(String(row.created_at || ''));
  return !t || nowMs - t <= ATT_DAYS * 86400000;
}

// ---- 🏢 受け取った人が不審に思わないように（2026-12）----
// チームの設定 app_settings key='mail_brand'＝{ company:会社名, sig:署名と案内文を付けるか（既定 付ける）, footer:ひな形（空なら既定）, cc:本人の会社アドレスを CC に入れるか（既定 入れる） }
// 設定が無い（会社名が空）ときは、今までどおり何も足さない
const FOOT_DEFAULT = [
  '――――――――――',
  '{会社名}',
  '{名前}',
  '{会社アドレス}',
  '',
  '※このメールは{会社名}の案件連絡用アドレス（{送信元}）からお送りしています。ご返信は、このメールにそのまま返信してください。',
  '※担当者の会社のアドレス（{会社アドレス}）にも写し（CC）をお送りしています。',
].join('\n');
// 🌐 英語で送るとき（2026-12）の既定のひな形。差し込みの名前は日本語のときと同じ
const FOOT_DEFAULT_EN = [
  '――――――――――',
  '{会社名}',
  '{名前}',
  '{会社アドレス}',
  '',
  '* This email is sent from the project mailbox of {会社名} ({送信元}). To reply, simply reply to this email.',
  '* A copy (CC) is also sent to the company address of the person in charge ({会社アドレス}).',
].join('\n');
const FOOT_MAX = 1500;
// 送る言葉：'en'＝英語／それ以外は日本語
type MailLang = 'ja' | 'en';
const langOf = (v: unknown): MailLang => (v === 'en' ? 'en' : 'ja');
// archive＝📥 送ったメールの写し（BCC）を受け取るチームのアドレス（Outlook などのバックアップ・2026-12）。空なら付けない
function brandOf(v: any): { company: string; sig: boolean; footer: string; cc: boolean; companyEn: string; footerEn: string; archive: string } {
  const o = v && typeof v === 'object' ? v : {};
  const ft = (x: unknown) => String(x == null ? '' : x).replace(/\r\n?/g, '\n').slice(0, FOOT_MAX);
  return { company: cleanName(o.company).slice(0, 40), sig: o.sig !== false, footer: ft(o.footer), cc: o.cc !== false, companyEn: cleanName(o.companyEn).slice(0, 60), footerEn: ft(o.footerEn), archive: String(o.archive == null ? '' : o.archive).trim().toLowerCase().slice(0, 254) };
}
// 相手に見える名前：会社名がまだ入っていなければ「山田 太郎（株式会社JCT）」
function brandName(name: unknown, company: unknown, lang?: MailLang): string {
  const n = cleanName(name), c = cleanName(company);
  if (!c) return n;
  if (!n) return c;
  const sq = (t: string) => t.replace(/\s+/g, '').toLowerCase();
  return sq(n).includes(sq(c)) ? n : cleanName(lang === 'en' ? n + ' (' + c + ')' : n + '（' + c + '）');
}
// 本人の会社アドレス（CC に入れる先）として使えるか。受け取り用ドメインのアドレスは使えない
function ccAddrOk(a: unknown, ownDomain: string): boolean {
  const s = String(a == null ? '' : a).trim().toLowerCase();
  const own = String(ownDomain || '').toLowerCase();
  return !!s && isEmail(s) && !(own && (s.endsWith('@' + own) || s.endsWith('.' + own)));
}
// 署名・案内文：{会社名}{名前}{会社アドレス}{送信元} を埋める。値が空の差し込みがある行は、行ごと省く
function renderFooter(tpl: string, vars: { company: string; name: string; ccAddr: string; from: string }): string {
  const map: Record<string, string> = { '会社名': vars.company || '', '名前': vars.name || '', '会社アドレス': vars.ccAddr || '', '送信元': vars.from || '' };
  const out: string[] = [];
  for (const line of String(tpl || '').replace(/\r\n?/g, '\n').split('\n')) {
    let empty = false;
    const t = line.replace(/\{(会社名|名前|会社アドレス|送信元)\}/g, (_m, k) => { const v = map[k]; if (!v) empty = true; return v; });
    if (!empty) out.push(t);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, FOOT_MAX);
}
// 送る前にまとめて決める：相手に見える名前・足す CC・本文の後ろに付ける文
// lang＝'en'（英語で送る・2026-12）：会社名は英語の会社名（無ければ日本語の会社名）、ひな形は英語のひな形（無ければ英語の既定）
// archive＝📥 写し（BCC）を送る先。宛先・CC・BCC にもう入っていれば付けない（同じメールが 2 通届かないように）
function applyBrand(p: { brand: any; name: string; ccAddr?: string | null; fromAddr: string; to: string[]; cc: string[]; bcc?: string[]; ownDomain: string; lang?: MailLang }): { name: string; cc: string[]; addCc: string; foot: string; archive: string } {
  const b0 = brandOf(p.brand), en = p.lang === 'en';
  const b = en ? { ...b0, company: b0.companyEn || b0.company, footer: b0.footerEn } : b0;
  const ca = ccAddrOk(p.ccAddr, p.ownDomain) ? String(p.ccAddr).trim().toLowerCase() : '';
  const cc = p.cc.slice();
  let addCc = '';
  if (b.cc && ca && !p.to.includes(ca) && !cc.includes(ca)) { cc.push(ca); addCc = ca; }
  const ar = b0.archive;
  const archive = ccAddrOk(ar, p.ownDomain) && !p.to.includes(ar) && !cc.includes(ar) && !(p.bcc || []).includes(ar) ? ar : '';
  if (!b.company) return { name: cleanName(p.name), cc, addCc, foot: '', archive };
  const name = brandName(p.name, b.company, p.lang);
  const foot = b.sig ? renderFooter(b.footer.trim() ? b.footer : (en ? FOOT_DEFAULT_EN : FOOT_DEFAULT), { company: b.company, name: cleanName(p.name), ccAddr: (b.cc && ca) ? ca : '', from: p.fromAddr }) : '';
  return { name, cc, addCc, foot, archive };
}
// 本文に署名・案内文をつなぐ（本文の最後の空行はそろえる）
function withFooter(body: string, foot: string): string {
  return foot ? String(body || '').replace(/\s+$/, '') + '\n\n' + foot : String(body || '');
}

// 送信サービス（Resend）に渡す形。attachments＝{ filename, path（期限つきのリンク） }
function resendPayload(p: { from: string; to: string[]; cc: string[]; bcc?: string[]; replyTo: string; subject: string; text: string; html?: string; messageId: string; inReplyTo?: string; attachments?: { filename: string; path: string }[] }): any {
  const headers: Record<string, string> = { 'Message-ID': p.messageId };
  if (p.inReplyTo) { headers['In-Reply-To'] = p.inReplyTo; headers['References'] = p.inReplyTo; }
  const o: any = { from: p.from, to: p.to, reply_to: p.replyTo, subject: p.subject, text: p.text, headers };
  if (p.cc.length) o.cc = p.cc;
  if (p.bcc && p.bcc.length) o.bcc = p.bcc;
  if (p.html) o.html = p.html;
  if (p.attachments && p.attachments.length) o.attachments = p.attachments.map((a) => ({ filename: a.filename, path: a.path }));
  return o;
}
// チャットに残す 1 行（kind='sent'）。files＝付けたファイル（受け取ったメールと同じ形 {n,s,t,p}）
function sentRow(p: { target: string; by: string; fromAddr: string; fromName: string; to: string[]; cc: string[]; bcc?: string[]; html?: string; subject: string; body: string; mid: string; re: string; pid: string; nowIso: string; files?: { n: string; s: number; t: string; p: string }[]; foot?: string; addCc?: string; archive?: string; quoted?: string; lang?: MailLang }): any {
  const mail: any = { from: p.fromAddr, name: p.fromName, by: p.by, to: p.to, cc: p.cc, subject: p.subject, date: p.nowIso, re: p.re || null, pid: p.pid || null, n: p.to.length + p.cc.length + (p.bcc ? p.bcc.length : 0), known: true };
  if (p.bcc && p.bcc.length) mail.bcc = p.bcc;   // BCC（チームの中だけで見える）
  if (p.html && p.html.length <= MAX_HTML) mail.html = p.html;   // 書式つきの本文（チャットで書式のまま見せる・きれいにしたもの）
  if (p.files && p.files.length) mail.files = p.files;
  if (p.foot) mail.foot = p.foot;          // 本文の後ろに付けた署名・案内文（チャットでは畳んで見せる）
  if (p.addCc) mail.autoCc = p.addCc;      // 自動で CC に入れた本人の会社アドレス
  if (p.archive) mail.archive = p.archive; // 📥 写し（BCC）を送ったチームのアドレス（宛先の数には数えない・2026-12）
  if (p.quoted) mail.quoted = p.quoted;    // 付けた引用（チャットでは畳んで見せる・本文には入れない）
  if (p.lang === 'en') mail.lang = 'en';   // 🌐 英語で送った（署名・引用の見出しを英語に・2026-12）
  return { target: p.target, kind: 'sent', body: p.body, mid: p.mid, created_by: p.by, mail };
}
// 送信サービスの返事のエラーを、画面に出す記号へ
function providerErr(status: number, j: any): string {
  const name = String(j && (j.name || j.error) || '').toLowerCase();
  if (status === 401 || status === 403) return /domain|verif/.test(name + JSON.stringify(j || {}).toLowerCase()) ? 'domain_unverified' : 'provider_auth';
  if (status === 429) return 'provider_limit';
  if (status === 422 && /domain|verif/.test(JSON.stringify(j || {}).toLowerCase())) return 'domain_unverified';
  return 'provider_failed';
}

// ↩ 返信に付ける前のメールの引用（Outlook と同じ＝返信元のメールと、それより前のやりとり・2026-12）
// 形は Gmail（日本語）と同じ「2026年12月15日(火) 14:00 山田 <yamada@cust.jp>:」の見出し＋行頭「> 」。
// ops-mail-in の splitQuoted がこの見出しで引用を切り分けるので、相手の返事が戻ってきたときも本文と引用が分かれる。
const QUOTE_MAX = 20000;      // 引用の長さの上限（文字）
const QUOTE_HIST_MAX = 5;     // 返信元に引用が無い（チャットに同じものがあるため保存していない）ときに、チャットから足す前のやりとりの数
const WD = ['日', '月', '火', '水', '木', '金', '土'];
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// 英語（2026-12）は Gmail（英語）と同じ「On Fri, Dec 19, 2026 at 10:00 Name <addr> wrote:」。時刻は日本時間（JST と書き添える）
function quoteHead(r: any, lang?: MailLang): string {
  const ml = (r && r.mail) || {};
  const iso = String(ml.date || r.created_at || '');
  const t = new Date(iso);
  const j = isNaN(t.getTime()) ? null : new Date(t.getTime() + 9 * 3600e3);
  const p2 = (n: number) => String(n).padStart(2, '0');
  const when = j ? j.getUTCFullYear() + '年' + (j.getUTCMonth() + 1) + '月' + j.getUTCDate() + '日(' + WD[j.getUTCDay()] + ') ' + p2(j.getUTCHours()) + ':' + p2(j.getUTCMinutes()) : '';
  const name = String(ml.name || '').replace(/[\r\n<>]+/g, ' ').trim(), from = normAddr(ml.from);
  if (lang === 'en') {
    const w = j ? WD_EN[j.getUTCDay()] + ', ' + MON_EN[j.getUTCMonth()] + ' ' + j.getUTCDate() + ', ' + j.getUTCFullYear() + ' at ' + p2(j.getUTCHours()) + ':' + p2(j.getUTCMinutes()) + ' JST' : '';
    return 'On ' + (w ? w + ' ' : '') + (name ? name + ' ' : '') + '<' + from + '> wrote:';
  }
  return (when ? when + ' ' : '') + (name ? name + ' ' : '') + '<' + from + '>:';
}
// 🏢 自社（2026-12）：チームの設定 own_mail のドメイン・アドレス、チームのログインのメール、各自の会社アドレス。
//   以前は自社の @会社ドメイン を社外の人と同じに数えていたため、自社の人が CC に入っているだけで
//   お客様・サブコン・代理店とのメールがみな「同じ人がかかわる」とされ、引用に混ざっていた
type SelfMail = { domains?: string[]; addrs?: string[] };
const FREE_DOM = new Set(['gmail.com', 'googlemail.com', 'yahoo.co.jp', 'ymail.ne.jp', 'yahoo.com', 'outlook.com', 'outlook.jp', 'hotmail.com', 'hotmail.co.jp', 'live.jp', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'mac.com', 'aol.com', 'nifty.com', 'docomo.ne.jp', 'ezweb.ne.jp', 'au.com', 'softbank.ne.jp', 'i.softbank.jp', 'qq.com', '163.com', '126.com', 'naver.com', 'protonmail.com', 'proton.me']);
const domOf = (a: string) => { const i = a.lastIndexOf('@'); return i < 0 ? '' : a.slice(i + 1); };
function isSelf(a: string, self?: SelfMail): boolean {
  if (!self) return false;
  if ((self.addrs || []).some((x) => String(x || '').trim().toLowerCase() === a)) return true;
  const d = domOf(a);
  return !!d && (self.domains || []).some((x) => { const y = String(x || '').trim().toLowerCase().replace(/^@/, ''); return !!y && !FREE_DOM.has(y) && (d === y || d.endsWith('.' + y)); });
}
// 社外の関係者（自分たちのドメイン・案件のアドレス・自社は除く）
function partiesOf(r: any, ourDomain: string, self?: SelfMail): string[] {
  const ml = (r && r.mail) || {}, d = String(ourDomain || '').toLowerCase();
  const all = (r && r.kind === 'mail' ? [ml.from] : []).concat(ml.to || [], ml.cc || []).map(normAddr);
  return all.filter((a: string) => a && !/^c-[a-z0-9]{10}(\+[^@]*)?@/.test(a) && !(d && (a.endsWith('@' + d) || a.endsWith('.' + d))) && !isSelf(a, self));
}
// 同じ会社かどうかの目印：会社のドメイン。フリーメールはアドレスそのもの
function partyKey(a: string): string {
  const d = domOf(a);
  return !d || FREE_DOM.has(d) ? a : '@' + d;
}
// 返信元に引用（mail.quoted）が残っていれば、それが前のやりとり。
// 無ければ（チャットに同じものがあるため保存していない＝qdrop）、チャットの前のメール・送ったメールのうち、
// 返信元と同じ会社（ドメイン）の人だけがかかわるもの（2026-12・ユーザーの選択「自社を除き、同じ会社とだけ」）を新しい順にぜんぶ。
//   返信元にいない会社の人が 1 人でも入っているメールは入れない（お客様あての返信にサブコン・代理店とのやりとりが混ざらないように）
function historyAll(orig: any, older: any[], ourDomain: string, self?: SelfMail): any[] {
  const ml = (orig && orig.mail) || {};
  if (String(ml.quoted || '').trim() || !ml.qdrop) return [];
  const mine = new Set(partiesOf(orig, ourDomain, self).map(partyKey));
  if (!mine.size) return [];
  const t0 = Date.parse(orig.created_at || '') || Infinity;
  return (older || []).filter((r: any) => {
    if (!r || r.id === orig.id || (r.kind !== 'mail' && r.kind !== 'sent') || (Date.parse(r.created_at || '') || 0) >= t0) return false;
    const ps = partiesOf(r, ourDomain, self);
    return ps.length > 0 && ps.every((a) => mine.has(partyKey(a)));
  }).sort((a: any, b: any) => (Date.parse(b.created_at || '') || 0) - (Date.parse(a.created_at || '') || 0));
}
// 全文で引用するのは新しい順に QUOTE_HIST_MAX 通まで
function pickHistory(orig: any, older: any[], ourDomain: string, self?: SelfMail): any[] {
  return historyAll(orig, older, ourDomain, self).slice(0, QUOTE_HIST_MAX);
}

// 📜 引用から外れた古いやりとりは、1 通 1 行の要点にして引用の最後に並べる（2026-12）
//   要点＝届いたときに AI が作った 1 行（ai.sum）。無ければ本文のはじめの意味のある 1 行（あいさつ・宛名は飛ばす）。
//   機密の印のあるメール・AI に読ませない設定のメールは並べない（件名・中身を外に出さない）。
// 一覧のすぐ上に出す一言（受け取った人に、古いやりとりを要点にしている理由を伝える）
const DIGEST_NOTE = '※ メールが長くなりすぎないよう、ここから前のやりとりは 1 通 1 行の要点にしています。全文が必要なときはお知らせください。';
const DIGEST_NOTE_EN = '* To keep this email short, earlier messages are listed below as one-line summaries. Please let us know if you need the full text.';
const DIGEST_MAX = 40;         // 要点を並べる数の上限（これより古いものは「…ほか N 通」）
const DIGEST_FETCH = QUOTE_HIST_MAX + DIGEST_MAX + 15; // チャットから読む数
function mailConfidential(subject: unknown, body: unknown): boolean {
  const sj = String(subject == null ? '' : subject);
  if (/(機密|社外秘|極秘|部外秘|取扱注意|confidential|strictly\s+private)/i.test(sj)) return true;
  return /[【\[［(（<〈]\s*(機密|社外秘|極秘|部外秘|取扱注意|confidential)\s*(情報)?\s*[】\]］)）>〉]/i.test(String(body == null ? '' : body));
}
function digestHidden(r: any): boolean {
  const a = (r && r.ai) || {}, ml = (r && r.mail) || {};
  if (a.skip === 'confidential' || a.skip === 'off') return true;
  return mailConfidential(ml.subject, r && r.body);
}
const GREET_RE = /(様|さま|御中|各位|殿)\s*[、,:：]?$|^(お世話に|いつも|お疲れ|おつかれ|ご連絡ありがとう|ありがとうございます|失礼いたします|dear\b|hi\b|hello\b|good (morning|afternoon|evening))/i;
// 英語のとき（2026-12）は英語の要点（ai.sumEn＝ops-mail-in が日本語の要点と一緒に作る）。無い古いメールは本文のはじめの 1 行
function digestPoint(r: any, lang?: MailLang): string {
  const a = (r && r.ai) || {};
  let t = String((lang === 'en' ? a.sumEn : a.sum) || '').trim();
  if (!t) {
    const lines = String((r && r.body) || '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter((l) => l && !/^>/.test(l) && !/^[-―─=＿_]{2,}/.test(l));
    t = lines.find((l) => !GREET_RE.test(l)) || lines[0] || '';
  }
  t = t.replace(/\s+/g, ' ');
  const mx = lang === 'en' ? 120 : 60;
  return t.length > mx ? t.slice(0, mx - 1) + '…' : t;
}
function digestWho(r: any, lang?: MailLang): string {
  const ml = (r && r.mail) || {};
  const name = String(ml.name || '').replace(/[\r\n<>]+/g, ' ').trim();
  const who = name || normAddr(ml.from).split('@')[0] || '';
  return r && r.kind === 'sent' ? (lang === 'en' ? '(us) ' : '自社 ') + who : who;
}
function digestDate(r: any): string {
  const ml = (r && r.mail) || {};
  const t = new Date(String(ml.date || (r && r.created_at) || ''));
  if (isNaN(t.getTime())) return '';
  const j = new Date(t.getTime() + 9 * 3600e3);
  return String(j.getUTCMonth() + 1).padStart(2, '0') + '/' + String(j.getUTCDate()).padStart(2, '0');
}
// rows は新しい順（historyAll の QUOTE_HIST_MAX 通目より後ろ）。返すのは古い順の行
function buildDigest(rows: any[], max = DIGEST_MAX, lang?: MailLang): string {
  const vis = (rows || []).filter((r: any) => !digestHidden(r));
  if (!vis.length) return '';
  const take = vis.slice(0, max), more = vis.length - take.length;
  const lines = take.slice().reverse().map((r: any) => {
    const p = digestPoint(r, lang), d = digestDate(r), w = digestWho(r, lang);
    return lang === 'en' ? (d ? d + ' ' : '') + w + ': ' + (p || '(no text)') : (d ? d + ' ' : '') + w + '：' + (p || '（本文なし）');
  });
  if (lang === 'en') return ['──── Earlier messages (summary, oldest first) ────', DIGEST_NOTE_EN].concat(more > 0 ? ['... and ' + more + ' more (earlier)'] : [], lines).join('\n');
  const head = '──── これより前のやりとり（要点・古い順）────';
  return [head, DIGEST_NOTE].concat(more > 0 ? ['…ほか ' + more + ' 通（さらに前）'] : [], lines).join('\n');
}
function buildQuote(orig: any, older: any[], ourDomain: string, max = QUOTE_MAX, lang?: MailLang, self?: SelfMail): string {
  if (!orig) return '';
  const ml = orig.mail || {};
  const parts: string[] = [quoteHead(orig, lang), String(orig.body || '').replace(/\s+$/, '')];
  const q = String(ml.quoted || '').trim();
  let dg = '';
  if (q) parts.push('', q);
  else {
    const all = historyAll(orig, older, ourDomain, self);
    all.slice(0, QUOTE_HIST_MAX).forEach((r: any) => { parts.push('', quoteHead(r, lang), String(r.body || '').replace(/\s+$/, '') + (r.kind === 'sent' && r.mail && r.mail.foot ? '\n\n' + String(r.mail.foot) : '')); });
    dg = buildDigest(all.slice(QUOTE_HIST_MAX), DIGEST_MAX, lang);
  }
  let text = parts.join('\n').replace(/\r\n?/g, '\n');
  // 要点の一覧は必ず残す（長いときは全文の引用の方を切る）
  const room = Math.max(0, max - (dg ? dg.length + 2 : 0));
  if (text.length > room) text = text.slice(0, room) + (lang === 'en' ? '\n... (truncated)' : '\n…（長いため、ここまで）');
  if (dg) text += '\n\n' + dg;
  return text.split('\n').map((l) => (l ? '> ' + l : '>')).join('\n');
}
function withQuote(text: string, quote: string): string {
  return quote ? String(text || '').replace(/\s+$/, '') + '\n\n' + quote : String(text || '');
}

// ---------- ✍ 書式つきの本文（HTML・2026-12・書く欄を Outlook に近づける） ----------
// 画面（js/quote/ops-mail-editor.js の sanitize）と同じ決まりで、危ない書き込みを取り除く（サーバーでもう一度）。
// Deno には DOM が無いので、タグを 1 つずつ読んで、許したタグ・属性・スタイルだけを書き直す。閉じ忘れは最後に閉じる
const H_TAGS = ['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'sub', 'sup', 'br', 'p', 'div', 'span', 'font', 'ul', 'ol', 'li', 'a', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'hr', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col', 'pre', 'code'];
const H_VOID = ['br', 'hr', 'col'];
const H_DROP_BLOCK = ['script', 'style', 'head', 'title', 'iframe', 'object', 'noscript', 'template', 'svg', 'math', 'textarea', 'select', 'xml', 'frameset', 'video', 'audio', 'canvas', 'button'];
const H_CSS = ['color', 'background-color', 'font-size', 'font-weight', 'font-style', 'font-family', 'text-decoration', 'text-align', 'vertical-align', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-collapse', 'padding', 'padding-left', 'margin-left', 'width', 'white-space'];
const cssValOk = (v: string) => /^[#a-z0-9 .,%()'"\-_\u3000-\u30ff\u4e00-\u9fff\uff00-\uffef]*$/i.test(v) && !/url\s*\(|expression|javascript|@import|\\/i.test(v);
function cleanCss(s: unknown): string {
  return String(s == null ? '' : s).split(';').map((d) => {
    const i = d.indexOf(':'); if (i < 0) return '';
    const k = d.slice(0, i).trim().toLowerCase(), v = d.slice(i + 1).trim().replace(/\s*!important$/i, '');
    return H_CSS.includes(k) && v && v.length <= 120 && cssValOk(v) ? k + ':' + v : '';
  }).filter(Boolean).join(';');
}
const hrefSafe = (h: unknown) => /^(https?:\/\/|mailto:)[^\s"'<>]+$/i.test(String(h == null ? '' : h).trim());
const attrEsc = (v: string) => v.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function attrsOf(s: string): Record<string, string> {
  const o: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) { const k = m[1].toLowerCase(); if (!(k in o)) o[k] = m[2] ?? m[3] ?? m[4] ?? ''; }
  return o;
}
function tagOut(t: string, a: Record<string, string>): string {
  const out: string[] = [];
  let st = cleanCss(a.style);
  if (t === 'a' && hrefSafe(a.href)) out.push('href="' + attrEsc(a.href.trim()) + '"', 'target="_blank"', 'rel="noopener"');
  if (t === 'font') { if (/^[1-7]$/.test(a.size || '')) out.push('size="' + a.size + '"'); if (/^#?[a-z0-9]{3,20}$/i.test(a.color || '')) out.push('color="' + a.color + '"'); }
  if (t === 'td' || t === 'th') ['colspan', 'rowspan'].forEach((k) => { if (/^\d{1,2}$/.test(a[k] || '')) out.push(k + '="' + a[k] + '"'); });
  if (['td', 'th', 'p', 'div', 'h1', 'h2', 'h3', 'h4'].includes(t) && ['left', 'center', 'right'].includes((a.align || '').toLowerCase())) out.push('align="' + a.align.toLowerCase() + '"');
  if (t === 'table' && !/border-collapse/.test(st)) st = (st ? st + ';' : '') + 'border-collapse:collapse';
  if ((t === 'td' || t === 'th') && !/border/.test(st)) st = (st ? st + ';' : '') + 'border:1px solid #98a2b3;padding:2px 6px';
  if (st) out.unshift('style="' + attrEsc(st) + '"');
  return '<' + t + (out.length ? ' ' + out.join(' ') : '') + '>';
}
function sanitizeHtml(html: unknown): string {
  let s = String(html == null ? '' : html).slice(0, MAX_HTML);
  s = s.replace(/<!--[\s\S]*?(-->|$)/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  const out: string[] = [], stack: string[] = [];
  const re = /<\/?([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|<[!?][^>]*>/g;
  let last = 0, m: RegExpExecArray | null;
  const text = (x: string) => x.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  while ((m = re.exec(s))) {
    out.push(text(s.slice(last, m.index)));
    last = re.lastIndex;
    if (!m[1]) continue;   // <!DOCTYPE> など
    const t = m[1].toLowerCase(), close = m[0][1] === '/';
    if (H_DROP_BLOCK.includes(t)) {   // 中身ごと外す（閉じタグまで。無ければ最後まで）
      if (close) continue;
      const end = new RegExp('<\\/' + t + '\\s*>', 'ig'); end.lastIndex = re.lastIndex;
      const e = end.exec(s); last = re.lastIndex = e ? end.lastIndex : s.length;
      continue;
    }
    if (!H_TAGS.includes(t)) continue;   // 知らないタグは外す（中の文字は残す）
    if (close) {
      if (H_VOID.includes(t)) continue;
      const i = stack.lastIndexOf(t); if (i < 0) continue;
      while (stack.length > i) out.push('</' + stack.pop() + '>');
      continue;
    }
    out.push(tagOut(t, attrsOf(m[2] || '')));
    if (!H_VOID.includes(t)) { if (stack.length >= 60) { out.pop(); continue; } stack.push(t); }
  }
  out.push(text(s.slice(last)));
  while (stack.length) out.push('</' + stack.pop() + '>');
  return out.join('');
}
const htmlEsc = (v: unknown) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nl2br = (v: string) => htmlEsc(v).replace(/\r\n?/g, '\n').split('\n').join('<br>');
const HTML_FONT = "font-family:'Yu Gothic','游ゴシック','Meiryo','メイリオ',sans-serif;font-size:10.5pt;color:#000000";
// 送るメールの HTML 版：本文（書式つき）＋署名・案内文＋前のメールの引用（Outlook と同じく灰色の線の下）
function buildHtmlMail(p: { html: string; foot?: string; quote?: string }): string {
  let b = '<div style="' + HTML_FONT + '">' + (p.html || '');
  if (p.foot) b += '<br><div style="color:#333333">' + nl2br(p.foot) + '</div>';
  if (p.quote) {
    const q = String(p.quote).split('\n').map((l) => l.replace(/^> ?/, '')).join('\n');
    b += '<br><div style="border-top:1px solid #e1e1e1;margin-top:6px;padding-top:6px"></div><blockquote style="margin:0 0 0 4px;border-left:2px solid #c8c8c8;padding-left:8px;color:#555555">' + nl2br(q) + '</blockquote>';
  }
  return '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>' + b + '</div></body></html>';
}
// ======== logic.ts ここまで ========

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
const BUCKET = 'ops-mail';
const env = (k: string) => (Deno.env.get(k) || '').trim();

function corsFor(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const list = (env('OPS_MAIL_SEND_ORIGINS') || env('AI_OCR_ALLOWED_ORIGINS')).split(',').map((x) => x.trim().replace(/^["'“”]+|["'“”]+$/g, '').replace(/\/+$/, '')).filter(Boolean);
  const ok = !!origin && (list.length ? list.includes(origin) : /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
  return { 'Access-Control-Allow-Origin': ok ? origin : 'null', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin' };
}
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsFor(req), 'Content-Type': 'application/json' } });
const fail = (req: Request, status: number, code: string, extra: Record<string, unknown> = {}) => json(req, { ok: false, error: code, ...extra }, status);
const log = (o: Record<string, unknown>) => console.log(JSON.stringify(o));

// 本人確認：ログイン中のチームメンバーか
async function authUser(req: Request): Promise<string> {
  const auth = req.headers.get('authorization') ?? '';
  if (!auth.toLowerCase().startsWith('bearer ')) return '';
  const uc = createClient(SB_URL, SB_ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data, error } = await uc.auth.getUser(auth.slice(7));
  if (error || !data?.user?.email) return '';
  const { data: isMember, error: e2 } = await uc.rpc('is_team_member');
  if (e2 || isMember !== true) return '';
  return data.user.email.toLowerCase();
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsFor(req) });
  if (req.method !== 'POST') return fail(req, 405, 'method');
  if (env('OPS_MAIL_SEND') === '0') return fail(req, 503, 'off');
  const key = env('RESEND_API_KEY');
  if (!key) return fail(req, 503, 'not_configured');
  const domain = (env('OPS_MAIL_DOMAIN') || 'fsupport-jct-ops.com').toLowerCase();

  const me = await authUser(req);
  if (!me) return fail(req, 401, 'auth');
  let input: any;
  try { input = await req.json(); } catch (_e) { return fail(req, 400, 'bad_json'); }
  const target = String(input && input.target || '');
  if (!/^(q|j):[^\s]{1,190}$/.test(target)) return fail(req, 400, 'bad_target');
  const chk = checkSend(input, domain);
  const lang = langOf(input && input.lang);   // 🌐 'en'＝署名・案内文・引用の見出し・要点を英語に（2026-12）
  if (chk.err) return fail(req, 400, chk.err, chk.bad ? { bad: chk.bad } : {});

  // 送信元の名前（メンバーごと）・案件のアドレス
  // （cc_addr＝本人の会社アドレス・2026-12。列がまだ無い間は名前とアドレスだけで送る）
  let [{ data: snd, error: se }, { data: box, error: be }, { data: brs }] = await Promise.all([
    admin.from('ops_mail_senders').select('local,name,cc_addr').eq('email', me).limit(1),
    admin.from('ops_mailboxes').select('token,active').eq('target', target).limit(1),
    admin.from('app_settings').select('value').eq('key', 'mail_brand').limit(1),   // 読めなければ（権限がまだ）今までどおり
  ]);
  if (se && /cc_addr/.test(String(se.message || ''))) ({ data: snd, error: se } = await admin.from('ops_mail_senders').select('local,name').eq('email', me).limit(1));
  if (se || be) { log({ event: 'send_lookup_failed', message: String((se || be)!.message).slice(0, 200) }); return fail(req, 500, 'db'); }
  const s: any = (snd || [])[0], b = (box || [])[0];
  if (!s) return fail(req, 400, 'no_sender');
  if (!b || !b.active) return fail(req, 400, 'no_box');
  // 🏢 相手に見える名前に会社名・本人の会社アドレスを CC・本文の後ろに署名と案内文
  const fromAddr = s.local + '@' + domain;
  chk.bcc = chk.bcc.filter((x) => !chk.cc.includes(x) && !chk.to.includes(x));
  const br = applyBrand({ brand: (brs || [])[0] && (brs as any[])[0].value, name: s.name, ccAddr: s.cc_addr, fromAddr, to: chk.to, cc: chk.cc, bcc: chk.bcc, ownDomain: domain, lang });
  chk.cc = br.cc;
  chk.bcc = chk.bcc.filter((x) => !chk.cc.includes(x));   // 自動で CC に入った本人の会社アドレスは BCC から外す
  // 📥 送ったメールの写し（BCC）をチームのバックアップ（Outlook など）へ＝相手には見えない。1 日の上限の数には数えない（2026-12）
  const sendBcc = br.archive ? chk.bcc.concat([br.archive]) : chk.bcc;

  // 返信のとき：元のメールの Message-ID と件名
  // ↩ 前のメールの引用（quote が true のとき・2026-12）：返信元のメールと、それより前のやりとり（行頭「> 」）。チャットには本文だけ残す
  let inReplyTo = '', re = '', quote = '';
  if (input.re) {
    const { data: orig } = await admin.from('ops_chat').select('id,kind,mid,mail,body,created_at').eq('id', String(input.re)).eq('target', target).limit(1);
    const o: any = (orig || [])[0];
    if (o) {
      re = o.id; inReplyTo = String(o.mid || '');
      if (input.quote === true && o.kind === 'mail') {
        let older: any[] = [];
        if (o.mail && !String(o.mail.quoted || '').trim() && o.mail.qdrop) {
          const { data: ol } = await admin.from('ops_chat').select('id,kind,mail,body,ai,created_at').eq('target', target).in('kind', ['mail', 'sent']).lt('created_at', o.created_at).order('created_at', { ascending: false }).limit(DIGEST_FETCH);
          older = ol || [];
        }
        // 🏢 自社のアドレス（own_mail・チームのログイン・各自の会社アドレス）は「相手」に数えない（2026-12）
        let self: SelfMail | undefined;
        if (older.length) {
          const [{ data: om }, { data: tm }, { data: sm }] = await Promise.all([
            admin.from('app_settings').select('value').eq('key', 'own_mail').limit(1),
            admin.from('allowed_emails').select('email').limit(500),
            admin.from('ops_mail_senders').select('email,cc_addr').limit(500),
          ]);
          const ov: any = ((om || [])[0] || {}).value || {};
          const addrs = ([] as string[]).concat(Array.isArray(ov.addrs) ? ov.addrs : [], (tm || []).map((x: any) => x.email), (sm || []).flatMap((x: any) => [x.email, x.cc_addr]), [me]).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
          self = { domains: Array.isArray(ov.domains) ? ov.domains : [], addrs };
        }
        quote = buildQuote(o, older, domain, QUOTE_MAX, lang, self);
      }
    }
  }

  // 1 日に送れる数
  const n = chk.to.length + chk.cc.length + chk.bcc.length;
  const since = new Date(Date.now() - 86400000).toISOString();
  const { data: recent } = await admin.from('ops_chat').select('created_by,mail').eq('kind', 'sent').gte('created_at', since).limit(1000);
  const lim = dayLeft(recent || [], me, n, Number(env('OPS_SEND_DAY_TEAM')) || DAY_TEAM, Number(env('OPS_SEND_DAY_MEMBER')) || DAY_MEMBER);
  if (!lim.ok) return fail(req, 429, lim.why);

  // 📎 添付：画面が置いたファイルは、本当にそこにあるか・大きさを保存領域で確かめる。届いた添付は、まだ残っているものだけ
  const ac = checkAtts(input.files, target);
  if (ac.err) return fail(req, 400, ac.err);
  const files: { n: string; s: number; t: string; p: string }[] = [];
  if (ac.up.length) {
    const { data: objs, error: le } = await admin.storage.from(BUCKET).list(ac.dir, { limit: 100 });
    if (le) { log({ event: 'send_att_lookup_failed', message: String(le.message).slice(0, 200) }); return fail(req, 500, 'db'); }
    for (const u of ac.up) {
      const o: any = (objs || []).find((x: any) => x && x.name === u.p.slice(ac.dir.length + 1));
      if (!o) return fail(req, 400, 'att_missing', { name: u.n });
      files.push({ n: u.n, s: Number(o.metadata && o.metadata.size) || 0, t: String((o.metadata && o.metadata.mimetype) || 'application/octet-stream').slice(0, 100), p: u.p });
    }
  }
  const fwd: number[] = [];   // 届いた添付（写す）の files の位置
  if (ac.mail.length) {
    const ids = [...new Set(ac.mail.map((x) => x.id))];
    const { data: ms, error: me2 } = await admin.from('ops_chat').select('id,mail,files_gone,created_at').eq('target', target).eq('kind', 'mail').in('id', ids);
    if (me2) { log({ event: 'send_att_lookup_failed', message: String(me2.message).slice(0, 200) }); return fail(req, 500, 'db'); }
    // 📌 札を付けて残している添付（表が無い・読めないときは今までどおり 7 日まで）
    const kept = new Set<string>();
    { const { data: kd } = await admin.from('ops_mail_docs').select('chat_id,fidx').in('chat_id', ids).is('removed_at', null).limit(500);
      for (const d of (kd || []) as any[]) kept.add(d.chat_id + ':' + d.fidx); }
    for (const r of ac.mail) {
      const row: any = (ms || []).find((x: any) => x.id === r.id);
      const f = row && mailFileAlive(row, Date.now(), kept.has(r.id + ':' + r.i), r.i) && row.mail && Array.isArray(row.mail.files) ? row.mail.files[r.i] : null;
      if (!f || !f.p) return fail(req, 400, 'att_missing', f && f.n ? { name: String(f.n) } : {});
      fwd.push(files.length);
      files.push({ n: String(f.n || 'file').slice(0, 200), s: Number(f.s) || 0, t: String(f.t || 'application/octet-stream').slice(0, 100), p: String(f.p) });
    }
  }
  const te = attTotalErr(files);
  if (te) return fail(req, 400, te);

  const uuid = crypto.randomUUID();
  const mid = newMessageId(uuid, domain);
  const subject = chk.subject;
  let attachments: { filename: string; path: string }[] = [];
  if (files.length) {
    // 届いた添付は、送るメールの場所へ写す（送った日から 7 日残す）。写せなければ元の場所のまま
    for (const k of fwd) {
      const to = 'out/' + targetDir(target) + '/' + uuid + '/' + (k + 1) + '_' + safeName(files[k].n.replace(/[\\/]/g, '_'));
      const { error: ce } = await admin.storage.from(BUCKET).copy(files[k].p, to);
      if (!ce) files[k].p = to; else log({ event: 'send_att_copy_failed', message: String(ce.message).slice(0, 200) });
    }
    const { data: su, error: ue } = await admin.storage.from(BUCKET).createSignedUrls(files.map((f) => f.p), 900);
    if (ue || !su || su.length !== files.length || su.some((x: any) => !x || !x.signedUrl)) { log({ event: 'send_att_url_failed', message: String(ue && ue.message || '').slice(0, 200) }); return fail(req, 500, 'att_url'); }
    attachments = files.map((f, k) => ({ filename: f.n, path: (su as any[])[k].signedUrl }));
  }
  const html = chk.html ? buildHtmlMail({ html: chk.html, foot: br.foot, quote }) : '';
  const payload = resendPayload({ from: fromHeader(br.name, s.local, domain), to: chk.to, cc: chk.cc, bcc: sendBcc, html, replyTo: 'c-' + b.token + '@' + domain, subject, text: withQuote(withFooter(chk.body, br.foot), quote), messageId: mid, inReplyTo, attachments });
  let pid = '';
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Idempotency-Key': mid.slice(1, -1) }, body: JSON.stringify(payload) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const code = providerErr(r.status, j); log({ event: 'send_provider_failed', status: r.status, code, name: String(j && j.name || '').slice(0, 60) }); return fail(req, 502, code); }
    pid = String(j && j.id || '');
  } catch (e) { log({ event: 'send_provider_failed', message: String((e as Error)?.message ?? e).slice(0, 200) }); return fail(req, 502, 'provider_failed'); }

  const row = sentRow({ target, by: me, fromAddr, fromName: br.name, to: chk.to, cc: chk.cc, bcc: chk.bcc, html: chk.html, subject, body: chk.body, mid, re, pid, nowIso: new Date().toISOString(), files, foot: br.foot, addCc: br.addCc, archive: br.archive, quoted: quote, lang });
  const { data: ins, error: ie } = await admin.from('ops_chat').insert(row).select('id,kind,body,mail,created_by,created_at');
  if (ie) { log({ event: 'send_store_failed', message: String(ie.message).slice(0, 200) }); return json(req, { ok: true, stored: false }); }   // 送れてはいる
  log({ event: 'mail_sent', n, bcc: chk.bcc.length, html: !!html, team: lim.team + n, files: files.length, brand: !!br.foot, autoCc: !!br.addCc, archive: !!br.archive, quote: quote.length });
  // ✓ 返信した → 元のメールに「対応した」を記録（まだ記録が無いときだけ・列が無い間は何もしない）
  if (re) {
    const h = { by: me, at: new Date().toISOString(), how: 'reply' };
    const { error: he } = await admin.from('ops_chat').update({ handled: h, urgent_ack: h }).eq('id', re).eq('kind', 'mail').is('handled', null);
    if (he) log({ event: 'send_handled_failed', message: String(he.message).slice(0, 200) });
  }
  return json(req, { ok: true, row: (ins || [])[0] || null, left: { team: (Number(env('OPS_SEND_DAY_TEAM')) || DAY_TEAM) - lim.team - n, mine: (Number(env('OPS_SEND_DAY_MEMBER')) || DAY_MEMBER) - lim.mine - n } });
});
