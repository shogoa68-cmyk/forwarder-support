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

// ---- 🏢 受け取った人が不審に思わないように（2026-12）----
// チームの設定 app_settings key='mail_brand'＝{ company:会社名, sig:署名と案内文を付けるか（既定 付ける）, footer:ひな形（空なら既定）, cc:本人の会社アドレスを CC に入れるか（既定 入れる） }
// 設定が無い（会社名が空）ときは、今までどおり何も足さない
export const FOOT_DEFAULT = [
  '――――――――――',
  '{会社名}',
  '{名前}',
  '{会社アドレス}',
  '',
  '※このメールは{会社名}の案件連絡用アドレス（{送信元}）からお送りしています。ご返信は、このメールにそのまま返信してください。',
  '※担当者の会社のアドレス（{会社アドレス}）にも写し（CC）をお送りしています。',
].join('\n');
export const FOOT_MAX = 1500;
export function brandOf(v: any): { company: string; sig: boolean; footer: string; cc: boolean } {
  const o = v && typeof v === 'object' ? v : {};
  return { company: cleanName(o.company).slice(0, 40), sig: o.sig !== false, footer: String(o.footer == null ? '' : o.footer).replace(/\r\n?/g, '\n').slice(0, FOOT_MAX), cc: o.cc !== false };
}
// 相手に見える名前：会社名がまだ入っていなければ「山田 太郎（株式会社JCT）」
export function brandName(name: unknown, company: unknown): string {
  const n = cleanName(name), c = cleanName(company);
  if (!c) return n;
  if (!n) return c;
  const sq = (t: string) => t.replace(/\s+/g, '').toLowerCase();
  return sq(n).includes(sq(c)) ? n : cleanName(n + '（' + c + '）');
}
// 本人の会社アドレス（CC に入れる先）として使えるか。受け取り用ドメインのアドレスは使えない
export function ccAddrOk(a: unknown, ownDomain: string): boolean {
  const s = String(a == null ? '' : a).trim().toLowerCase();
  const own = String(ownDomain || '').toLowerCase();
  return !!s && isEmail(s) && !(own && (s.endsWith('@' + own) || s.endsWith('.' + own)));
}
// 署名・案内文：{会社名}{名前}{会社アドレス}{送信元} を埋める。値が空の差し込みがある行は、行ごと省く
export function renderFooter(tpl: string, vars: { company: string; name: string; ccAddr: string; from: string }): string {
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
export function applyBrand(p: { brand: any; name: string; ccAddr?: string | null; fromAddr: string; to: string[]; cc: string[]; ownDomain: string }): { name: string; cc: string[]; addCc: string; foot: string } {
  const b = brandOf(p.brand);
  const ca = ccAddrOk(p.ccAddr, p.ownDomain) ? String(p.ccAddr).trim().toLowerCase() : '';
  const cc = p.cc.slice();
  let addCc = '';
  if (b.cc && ca && !p.to.includes(ca) && !cc.includes(ca)) { cc.push(ca); addCc = ca; }
  if (!b.company) return { name: cleanName(p.name), cc, addCc, foot: '' };
  const name = brandName(p.name, b.company);
  const foot = b.sig ? renderFooter(b.footer.trim() ? b.footer : FOOT_DEFAULT, { company: b.company, name: cleanName(p.name), ccAddr: (b.cc && ca) ? ca : '', from: p.fromAddr }) : '';
  return { name, cc, addCc, foot };
}
// 本文に署名・案内文をつなぐ（本文の最後の空行はそろえる）
export function withFooter(body: string, foot: string): string {
  return foot ? String(body || '').replace(/\s+$/, '') + '\n\n' + foot : String(body || '');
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
export function sentRow(p: { target: string; by: string; fromAddr: string; fromName: string; to: string[]; cc: string[]; subject: string; body: string; mid: string; re: string; pid: string; nowIso: string; files?: { n: string; s: number; t: string; p: string }[]; foot?: string; addCc?: string; quoted?: string }): any {
  const mail: any = { from: p.fromAddr, name: p.fromName, by: p.by, to: p.to, cc: p.cc, subject: p.subject, date: p.nowIso, re: p.re || null, pid: p.pid || null, n: p.to.length + p.cc.length, known: true };
  if (p.files && p.files.length) mail.files = p.files;
  if (p.foot) mail.foot = p.foot;          // 本文の後ろに付けた署名・案内文（チャットでは畳んで見せる）
  if (p.addCc) mail.autoCc = p.addCc;      // 自動で CC に入れた本人の会社アドレス
  if (p.quoted) mail.quoted = p.quoted;    // 付けた引用（チャットでは畳んで見せる・本文には入れない）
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

// ↩ 返信に付ける前のメールの引用（Outlook と同じ＝返信元のメールと、それより前のやりとり・2026-12）
// 形は Gmail（日本語）と同じ「2026年12月15日(火) 14:00 山田 <yamada@cust.jp>:」の見出し＋行頭「> 」。
// ops-mail-in の splitQuoted がこの見出しで引用を切り分けるので、相手の返事が戻ってきたときも本文と引用が分かれる。
export const QUOTE_MAX = 20000;      // 引用の長さの上限（文字）
export const QUOTE_HIST_MAX = 5;     // 返信元に引用が無い（チャットに同じものがあるため保存していない）ときに、チャットから足す前のやりとりの数
const WD = ['日', '月', '火', '水', '木', '金', '土'];
export function quoteHead(r: any): string {
  const ml = (r && r.mail) || {};
  const iso = String(ml.date || r.created_at || '');
  const t = new Date(iso);
  const j = isNaN(t.getTime()) ? null : new Date(t.getTime() + 9 * 3600e3);
  const p2 = (n: number) => String(n).padStart(2, '0');
  const when = j ? j.getUTCFullYear() + '年' + (j.getUTCMonth() + 1) + '月' + j.getUTCDate() + '日(' + WD[j.getUTCDay()] + ') ' + p2(j.getUTCHours()) + ':' + p2(j.getUTCMinutes()) : '';
  const name = String(ml.name || '').replace(/[\r\n<>]+/g, ' ').trim(), from = normAddr(ml.from);
  return (when ? when + ' ' : '') + (name ? name + ' ' : '') + '<' + from + '>:';
}
// 社外の関係者（自分たちのドメイン・案件のアドレスは除く）
function partiesOf(r: any, ourDomain: string): string[] {
  const ml = (r && r.mail) || {}, d = String(ourDomain || '').toLowerCase();
  const all = (r && r.kind === 'mail' ? [ml.from] : []).concat(ml.to || [], ml.cc || []).map(normAddr);
  return all.filter((a: string) => a && !/^c-[a-z0-9]{10}(\+[^@]*)?@/.test(a) && !(d && (a.endsWith('@' + d) || a.endsWith('.' + d))));
}
// 返信元に引用（mail.quoted）が残っていれば、それが前のやりとり。
// 無ければ（チャットに同じものがあるため保存していない＝qdrop）、チャットの前のメール・送ったメールのうち、
// 返信元と同じ社外の人がかかわるもの（お客様のメールに代理店のやりとりが混ざらないように）を新しい順にぜんぶ
export function historyAll(orig: any, older: any[], ourDomain: string): any[] {
  const ml = (orig && orig.mail) || {};
  if (String(ml.quoted || '').trim() || !ml.qdrop) return [];
  const mine = new Set(partiesOf(orig, ourDomain));
  if (!mine.size) return [];
  const t0 = Date.parse(orig.created_at || '') || Infinity;
  return (older || []).filter((r: any) => r && r.id !== orig.id && (r.kind === 'mail' || r.kind === 'sent') && (Date.parse(r.created_at || '') || 0) < t0 && partiesOf(r, ourDomain).some((a) => mine.has(a)))
    .sort((a: any, b: any) => (Date.parse(b.created_at || '') || 0) - (Date.parse(a.created_at || '') || 0));
}
// 全文で引用するのは新しい順に QUOTE_HIST_MAX 通まで
export function pickHistory(orig: any, older: any[], ourDomain: string): any[] {
  return historyAll(orig, older, ourDomain).slice(0, QUOTE_HIST_MAX);
}

// 📜 引用から外れた古いやりとりは、1 通 1 行の要点にして引用の最後に並べる（2026-12）
//   要点＝届いたときに AI が作った 1 行（ai.sum）。無ければ本文のはじめの意味のある 1 行（あいさつ・宛名は飛ばす）。
//   機密の印のあるメール・AI に読ませない設定のメールは並べない（件名・中身を外に出さない）。
// 一覧のすぐ上に出す一言（受け取った人に、古いやりとりを要点にしている理由を伝える）
export const DIGEST_NOTE = '※ メールが長くなりすぎないよう、ここから前のやりとりは 1 通 1 行の要点にしています。全文が必要なときはお知らせください。';
export const DIGEST_MAX = 40;         // 要点を並べる数の上限（これより古いものは「…ほか N 通」）
export const DIGEST_FETCH = QUOTE_HIST_MAX + DIGEST_MAX + 15; // チャットから読む数
export function mailConfidential(subject: unknown, body: unknown): boolean {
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
export function digestPoint(r: any): string {
  const a = (r && r.ai) || {};
  let t = String(a.sum || '').trim();
  if (!t) {
    const lines = String((r && r.body) || '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter((l) => l && !/^>/.test(l) && !/^[-―─=＿_]{2,}/.test(l));
    t = lines.find((l) => !GREET_RE.test(l)) || lines[0] || '';
  }
  t = t.replace(/\s+/g, ' ');
  return t.length > 60 ? t.slice(0, 59) + '…' : t;
}
function digestWho(r: any): string {
  const ml = (r && r.mail) || {};
  const name = String(ml.name || '').replace(/[\r\n<>]+/g, ' ').trim();
  const who = name || normAddr(ml.from).split('@')[0] || '';
  return r && r.kind === 'sent' ? '自社 ' + who : who;
}
function digestDate(r: any): string {
  const ml = (r && r.mail) || {};
  const t = new Date(String(ml.date || (r && r.created_at) || ''));
  if (isNaN(t.getTime())) return '';
  const j = new Date(t.getTime() + 9 * 3600e3);
  return String(j.getUTCMonth() + 1).padStart(2, '0') + '/' + String(j.getUTCDate()).padStart(2, '0');
}
// rows は新しい順（historyAll の QUOTE_HIST_MAX 通目より後ろ）。返すのは古い順の行
export function buildDigest(rows: any[], max = DIGEST_MAX): string {
  const vis = (rows || []).filter((r: any) => !digestHidden(r));
  if (!vis.length) return '';
  const take = vis.slice(0, max), more = vis.length - take.length;
  const lines = take.slice().reverse().map((r: any) => {
    const p = digestPoint(r), d = digestDate(r), w = digestWho(r);
    return (d ? d + ' ' : '') + w + '：' + (p || '（本文なし）');
  });
  const head = '──── これより前のやりとり（要点・古い順）────';
  return [head, DIGEST_NOTE].concat(more > 0 ? ['…ほか ' + more + ' 通（さらに前）'] : [], lines).join('\n');
}
export function buildQuote(orig: any, older: any[], ourDomain: string, max = QUOTE_MAX): string {
  if (!orig) return '';
  const ml = orig.mail || {};
  const parts: string[] = [quoteHead(orig), String(orig.body || '').replace(/\s+$/, '')];
  const q = String(ml.quoted || '').trim();
  let dg = '';
  if (q) parts.push('', q);
  else {
    const all = historyAll(orig, older, ourDomain);
    all.slice(0, QUOTE_HIST_MAX).forEach((r: any) => { parts.push('', quoteHead(r), String(r.body || '').replace(/\s+$/, '') + (r.kind === 'sent' && r.mail && r.mail.foot ? '\n\n' + String(r.mail.foot) : '')); });
    dg = buildDigest(all.slice(QUOTE_HIST_MAX));
  }
  let text = parts.join('\n').replace(/\r\n?/g, '\n');
  // 要点の一覧は必ず残す（長いときは全文の引用の方を切る）
  const room = Math.max(0, max - (dg ? dg.length + 2 : 0));
  if (text.length > room) text = text.slice(0, room) + '\n…（長いため、ここまで）';
  if (dg) text += '\n\n' + dg;
  return text.split('\n').map((l) => (l ? '> ' + l : '>')).join('\n');
}
export function withQuote(text: string, quote: string): string {
  return quote ? String(text || '').replace(/\s+$/, '') + '\n\n' + quote : String(text || '');
}
