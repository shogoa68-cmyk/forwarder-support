// 🔁 メールのラリー数（2026-12・ユーザー「案件ごとの重みを測るのに使いたい」）
//   案件のチャット（ops_chat）のメールのうち、話が進んだもの（届いた＋送った）だけを数える。
//   数えないもの：お礼・了解・受け取りだけのメール（ops-mail-in の thanksOnly／AI の thanks_only・人が［🙏 お礼・了解だけにする］）、
//                 別の案件のメールと見分けて止めているもの（🔀）、チャットの書き込み（note）。
//   お礼の判定は OPS_ACK_FOLD（畳む・畳まない）とは別に、いつも使う（畳むのをやめても数え方は変わらない）。
//   AI が読まなかったメール（送ったメール・自社の人のメール・見積の段階）は、ops-mail-in の thanksOnly と同じ決まりで本文を見る。
//   窓口：OpsRally.judge(row)／count(rows)／load(force)／of(target)／chipHtml(target)／title(stat)。読み直すと document に 'opsrally'。
(function (root) {
  'use strict';
  // ---- お礼・了解だけ（supabase/functions/ops-mail-in/logic.ts の thanksOnly・urgentWord と同じ決まり） ----
  const URG_NEG = /(至急|急ぎ|急ぐ|お急ぎ)(では|じゃ)?(ない|なく|ありません|ございません|ません)|お急ぎでなければ|お急ぎでない|急ぎませんので|取り急ぎ|\bnot\s+(?:urgent|in\s+a\s+(?:rush|hurry))\b|\bno\s+(?:rush|hurry)\b|\bnon[-\s]?urgent\b/gi;
  const URG_RES = [/大至急|至急/, /緊急/, /(お)?急ぎ(で|の|ます|ください|下さい|願|いただ|頂)/, /早急に/, /(本日|今日)(中|じゅう)/, /(本日|今日)の?\s*\d{1,2}\s*(時|:|：)\d{0,2}\s*(まで|迄)/,
    /(明朝|明日の?(朝|午前|午前中|昼|正午|中)?)\s*(\d{1,2}\s*(時|:|：)\d{0,2})?\s*(まで|迄)に?/, /今すぐ|ただちに|直ちに/, /\burgent(ly)?\b|\burgency\b/i, /\basap\b|\bas\s+soon\s+as\s+possible\b/i,
    /\bimmediate(ly)?\b/i, /\b(by|before)\s+(today|tonight|eod|cob|end\s+of\s+(the\s+)?(day|business))\b/i, /\b(by|before)\s+tomorrow(\s+(morning|noon|am))?\b/i];
  const urgent = (s, b) => { const t = (String(s || '') + '\n' + String(b || '')).replace(URG_NEG, ' '); return URG_RES.some(re => re.test(t)); };
  const ACK_WORD = /(ありがと|有難|有り難|感謝|承知|了解|かしこまりました|拝受|受領(いた)?しました|受け取りました|確認(いた)?しました|\bthanks?\b|\bthank you\b|\bnoted\b|well received|\backnowledged?\b|\breceived with thanks\b)/i;
  const ACK_SKIP_LINE = /^(.{0,40}(様|さま|御中|各位|殿|さん)[\s、,。:：]*$|(株式会社|有限会社|\(株\)|（株）).{0,30}$|お世話に|いつも|お疲れ|おつかれ|ご連絡(いただき|頂き)?ありがとう.{0,12}$|(引き続き|今後とも|何卒|なにとぞ)?.{0,16}(よろしく|宜しく)お願い.{0,12}$|以上.{0,6}$|取り急ぎ.{0,24}$|dear\b|hi\b|hello\b|(best|kind|warm)?\s*regards\b|sincerely\b|br,?$|thanks? (and|&) (best )?regards)/i;
  const ACK_NG = /[?？]|https?:\/\/|[0-9０-９]|ください|下さい|願います|頂けますか|いただけますか|頂けますでしょうか|いただけますでしょうか|ご確認|ご連絡ください|ご手配|ご教示|ご回答|お知らせください|教えて|でしょうか|\bplease\b|\bkindly\b|could you|can you|would you|\bneed\b|\brequire|\bconfirm\b|\badvise\b/i;
  function thanksOnly(subject, body) {
    const lines = [];
    for (const raw of String(body == null ? '' : body).replace(/\r\n?/g, '\n').split('\n')) {
      const l = raw.replace(/\s+/g, ' ').trim();
      if (!l) continue;
      if (/^([-―─━=＝_＿*＊~〜・]{3,}|--)\s*$/.test(l) || /^(tel|fax|mobile|mail|e-?mail|〒|phone|t:|m:)/i.test(l)) break;
      if (/^>/.test(l)) continue;
      if (ACK_SKIP_LINE.test(l)) continue;
      lines.push(l);
    }
    const core = lines.join(' ');
    if (!core || core.length > 60) return false;
    if (ACK_NG.test(core) || ACK_NG.test(String(subject == null ? '' : subject).replace(/^((re|fw|fwd)\s*[:：]\s*)+/i, '').replace(/[0-9０-９]/g, ''))) return false;
    if (urgent(subject, core)) return false;
    return ACK_WORD.test(core);
  }

  // ---- 1 通ずつの判定 ----
  // 書類の添付があれば話が進んだと見る。画像（Outlook の署名の image001.png など・本文に貼った絵）は書類に数えない
  const isImg = f => /^image\//i.test(String(f.t || '')) || /\.(png|jpe?g|gif|bmp|webp)$/i.test(String(f.n || ''));
  const realFiles = ml => !!(ml && Array.isArray(ml.files) && ml.files.some(f => f && !f.inl && !isImg(f)));
  function isTeam(row) {
    const S = root.OpsSender; if (!S || !S.whoIn || !row.target) return false;
    try { const w = S.whoIn(row.mail || {}, row.target); return !!w && (w.role === 'team' || w.role === 'teamdom'); } catch (e) { return false; }
  }
  // 返す値：{ c: 'count'|'ack'|'stray'|'skip', out: 送った側（自社）なら true }
  function judge(row) {
    if (!row || (row.kind !== 'mail' && row.kind !== 'sent')) return { c: 'skip', out: false };
    const ml = row.mail || {}, ai = row.ai || {};
    if (row.kind === 'sent') {
      if (realFiles(ml)) return { c: 'count', out: true };
      return { c: thanksOnly(ml.subject, row.body) ? 'ack' : 'count', out: true };
    }
    const out = isTeam(row);
    if ((ml.stray || ai.other) && !ml.strayOk && !ml.moved) return { c: 'stray', out };
    const set = ml.ackSet && ml.ackSet.v;
    if (set === 'yes') return { c: 'ack', out };
    if (set === 'no') return { c: 'count', out };
    if (realFiles(ml) || ml.urg || ai.urg || ml.pay) return { c: 'count', out };
    if (ml.ack || ai.ack === true) return { c: 'ack', out };
    // AI が読んでいない自社のメール（サーバーの言葉の判定は自社の人のメールを見ない）は、ここで本文を見る
    if (out && !row.aiRan && typeof row.body === 'string') return { c: thanksOnly(ml.subject, row.body) ? 'ack' : 'count', out };
    return { c: 'count', out };
  }
  function count(rows, target) {
    const s = { n: 0, inN: 0, outN: 0, ack: 0, stray: 0, last: '' };
    (rows || []).forEach(r => {
      const j = judge(Object.assign({ aiRan: !!(r && r.ai && Object.keys(r.ai).length), target: target || '' }, r));
      if (j.c === 'count') { s.n++; if (j.out) s.outN++; else s.inN++; if (r.created_at && r.created_at > s.last) s.last = r.created_at; }
      else if (j.c === 'ack') s.ack++;
      else if (j.c === 'stray') s.stray++;
    });
    return s;
  }
  const title = s => !s ? '' : 'メールのラリー ' + s.n + ' 通（届いた ' + s.inN + ' ・ 送った ' + s.outN + '）' +
    (s.ack || s.stray ? '\n数えていないもの：' + [s.ack ? 'お礼・了解だけ ' + s.ack + ' 通' : '', s.stray ? '別の案件らしいメール ' + s.stray + ' 通' : ''].filter(Boolean).join(' ・ ') : '') +
    '\n話が進んだメールだけを数えています（案件の重みの目安）';

  // ---- 全部の案件をまとめて読む（2 分ごとまで） ----
  const client = () => (typeof root.cloudGetClient === 'function' ? root.cloudGetClient() : null);
  const S = { map: new Map(), at: 0, loading: null, missing: false };
  const COLS = 'id,target,kind,created_at,msubj:mail->>subject,mname:mail->>name,mfrom:mail->>from,mto:mail->to,mcc:mail->cc,mack:mail->ack,mackset:mail->ackSet,mfiles:mail->files,murg:mail->urg,mpay:mail->pay,mstray:mail->stray,mstrayok:mail->strayOk,mmoved:mail->moved,aack:ai->ack,aurg:ai->urg,aother:ai->other,asum:ai->>sum';
  function rowOf(r) {
    if (r && r.mail && typeof r.mail === 'object') return Object.assign({ aiRan: !!(r.ai && Object.keys(r.ai).length) }, r);   // 列をまるごと持っている行（試験の作り物など）
    return {
      id: r.id, target: r.target, kind: r.kind, created_at: r.created_at,
      mail: { subject: r.msubj || '', name: r.mname || '', from: r.mfrom || '', to: r.mto || [], cc: r.mcc || [], ack: r.mack || null, ackSet: r.mackset || null, files: r.mfiles || [], urg: r.murg || null, pay: r.mpay || false, stray: r.mstray || null, strayOk: r.mstrayok || null, moved: r.mmoved || null },
      ai: r.aack != null || r.aurg != null || r.aother != null || r.asum != null ? { ack: r.aack === true, urg: r.aurg || null, other: r.aother || null } : null,
      aiRan: r.asum != null || r.aack != null,
    };
  }
  async function doLoad() {
    const c = client(); if (!c) return;
    if (typeof root.opsOwnMailLoad === 'function') { try { await root.opsOwnMailLoad(); } catch (e) { /* 読めなくても続ける */ } }   // 自社の人のメールを見分けるため
    const { data, error } = await c.from('ops_chat').select(COLS).in('kind', ['mail', 'sent']).order('created_at', { ascending: true }).limit(20000);
    if (error) { if (error.code === '42P01' || /does not exist|schema cache/i.test(error.message || '')) S.missing = true; return; }
    const rows = (data || []).map(rowOf);
    // 本文が要るもの（送ったメール・AI が読んでいない自社のメールで、添付が無いもの）だけ、本文を読む
    const need = rows.filter(r => !realFiles(r.mail) && (r.kind === 'sent' || (!r.aiRan && !r.mail.ack && !(r.mail.ackSet && r.mail.ackSet.v) && isTeam(r))));
    for (let i = 0; i < need.length; i += 80) {
      const part = need.slice(i, i + 80), by = new Map(part.map(r => [r.id, r]));
      try {
        const b = await c.from('ops_chat').select('id,body').in('id', part.map(r => r.id));
        (b.data || []).forEach(x => { const r = by.get(x.id); if (r) r.body = String(x.body || '').slice(0, 4000); });
      } catch (e) { /* 読めなければ数える側に入れる */ }
    }
    const g = new Map();
    rows.forEach(r => { if (!r.target) return; if (!g.has(r.target)) g.set(r.target, []); g.get(r.target).push(r); });
    const m = new Map(); g.forEach((list, t) => m.set(t, count(list)));
    S.map = m; S.at = Date.now();
    try { document.dispatchEvent(new CustomEvent('opsrally')); } catch (e) { /* 古いブラウザ */ }
  }
  function load(force) {
    if (S.loading) return S.loading;
    if (S.missing || !client() || (!force && S.at && Date.now() - S.at < 120000)) return Promise.resolve();
    S.loading = doLoad().catch(() => {}).then(() => { S.loading = null; });
    return S.loading;
  }
  const of = t => (t && S.map.get(t)) || null;
  // 札：🔁 12（ラリーが 1 通も無い案件には出さない）
  function chipHtml(t, cls) {
    const s = of(t); if (!s || !s.n) return '';
    const e = v => String(v).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    return '<span class="ops-rally' + (cls ? ' ' + cls : '') + (s.n >= 20 ? ' is-heavy' : s.n >= 10 ? ' is-mid' : '') + '" title="' + e(title(s)) + '">🔁 ' + s.n + '</span>';
  }
  // 置き場（<span data-rally="q:…">）：描いた時点で読み込み済みなら札を入れ、まだなら読み終わったときに埋める（見積ダッシュボードのカード）
  const slotHtml = (t, cls) => '<span class="ops-rally-slot" data-rally="' + String(t || '').replace(/[&<>"]/g, '') + '"' + (cls ? ' data-rcls="' + cls + '"' : '') + '>' + chipHtml(t, cls) + '</span>';
  function fill(el) { (el || document).querySelectorAll('[data-rally]').forEach(sp => { sp.innerHTML = chipHtml(sp.dataset.rally, sp.dataset.rcls || ''); }); }
  if (typeof document !== 'undefined') document.addEventListener('opsrally', () => fill(document));
  const api = { judge, count, load, of, chipHtml, slotHtml, fill, title, thanksOnly, _map: () => S.map };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OpsRally = api;
})(typeof window !== 'undefined' ? window : this);
