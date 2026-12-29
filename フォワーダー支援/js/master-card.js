/* master-card.js — マスター詳細の「担当者」に、メール署名の貼り付け／名刺の写真（AI）から入れる（2026-12）
 *
 * ✍️ 署名から追加：貼り付けた署名を、規則だけ（AI・外部送信なし）で 氏名・ふりがな・部署・役職・電話・E-MAIL・その他・所在地 に振り分ける。
 *    結果は必ず人が確かめて直してから「担当者に追加」。同じ E-MAIL（無ければ同じ氏名）の担当者がいれば、その担当者を更新する。
 * 📇 名刺を AI で読む：名刺は個人情報のため、管理者が「利用開始の確認」（GATE）をすべて済ませるまで鍵がかかる。
 *    確認はチーム共有（表 app_settings の key='ai_card_gate'・docs/sql/app-settings.sql）。管理者だけが付け外しでき、付けた人・日時が残る。
 *    鍵が外れると写真を選んで送れる（Edge Function「ai-ocr」の readCard。サーバー側でも同じ確認がそろっていないと断る）。
 *    送るのは長辺 1600px の JPEG に作り直した画像だけ。画像はアプリに保存しない。読み取った結果は同じ確認の欄に入る。
 * 入口：マスター詳細の担当者の欄の［✍️ 署名から追加］［📇 名刺を AI で読む］（stats.js）→ mcOpen(担当者の欄の id, 'sig'|'card')
 * 試験：scripts/design-tests/master-card-test.js */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t) => { if (window.quoteShowToast) window.quoteShowToast(m, t || 'info'); };
  const kata2hira = (s) => String(s || '').replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

  // ================= ① 署名の読み取り（規則だけ） =================
  const EMAIL_RE = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g;
  const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'（）()]+/gi;
  const PHONE_LABEL_RE = /(直通|代表|携帯電話|携帯|電話|ファックス|ファクス|DIRECT|DID|TEL|PHONE|MOBILE|MOB|CELL|FAX|T|M|F|D)\s*[.:：]?\s*(\(?\+?\d[\d\-\s().]{6,}\d)/gi;
  const PHONE_BARE_RE = /\(?\+?\d[\d\-\s().]{7,}\d/g;
  const POSTAL_RE = /〒\s*\d{3}\s*-?\s*\d{4}|^\d{3}-\d{4}(?=\s|$)/;
  const PREF_RE = /(北海道|東京都|大阪府|京都府|(青森|岩手|宮城|秋田|山形|福島|茨城|栃木|群馬|埼玉|千葉|神奈川|新潟|富山|石川|福井|山梨|長野|岐阜|静岡|愛知|三重|滋賀|兵庫|奈良|和歌山|鳥取|島根|岡山|広島|山口|徳島|香川|愛媛|高知|福岡|佐賀|長崎|熊本|大分|宮崎|鹿児島|沖縄)県)/;
  const ADDR_RE = /[市区町村郡].*(\d|丁目|番地|番|号)/;
  const BLDG_RE = /(ビル|タワー|会館|センター|\d+\s*(階|F)\b|\d+F$|号室)/i;
  const COMPANY_RE = /(株式会社|有限会社|合同会社|合資会社|一般社団法人|一般財団法人|公益社団法人|\(株\)|㈱|\(有\)|㈲|\bCo\.,?\s*Ltd\.?|\bInc\.?(?=\s|$)|\bCorporation\b|\bCorp\.|\bLLC\b|\bLimited\b|\bK\.K\.|\bLtd\.)/i;
  const TITLE_WORDS = ['代表取締役社長', '代表取締役会長', '代表取締役', '取締役社長', '取締役', '執行役員', '副社長', '社長', '会長', '専務', '常務', '本部長', '事業部長', '部長代理', '副部長', '部長', '次長', '課長代理', '課長補佐', '課長', '係長', '主任', '主査', '室長', '所長', '支店長', 'センター長', 'グループ長', 'チームリーダー', 'リーダー', 'ゼネラルマネージャー', 'マネージャー', 'マネジャー', 'GM'];
  const TITLE_EN_RE = /^(General Manager|Assistant Manager|Sales Manager|Senior Manager|Manager|Director|Managing Director|President|Vice President|CEO|COO|CFO|CTO|Supervisor|Executive Officer|Officer|Sales Representative|Representative|Coordinator|Specialist|Staff|Leader|Chief)$/i;
  const DEPT_RE = /(本部|事業部|部|課|室|グループ|チーム|センター|支店|支社|営業所|事業所|出張所|Division|Dept\.?|Department|Section|Team|Group|Unit)$/i;
  const JNAME_CH = /^[一-鿿々〆ヶぁ-んァ-ヶー]+$/;
  const KANA_LINE = /^[ぁ-んァ-ヶー\s・]+$/;
  const EN_NAME_RE = /^(Mr\.|Ms\.|Mrs\.)?\s*[A-Z][a-zA-Z'\-]+(\s[A-Z]\.?)?\s[A-Z][a-zA-Z'\-]+$/;
  const SEP_RE = /^[\s\-=_*~#+.。・･━─―‐ー＝＊■□◆◇●○★☆※>|]+$/;
  const LABELS_RE = /^(氏名|お名前|名前|Name|会社名|会社|Company|部署|所属|Dept|役職|Title|住所|所在地|Address|Add)\s*[.:：]\s*/i;
  const MSG_RE = /(よろしくお願い|お世話になって|いたします|下さい|ください|ございます|申し上げ|以上です|宜しく)/;
  const OTHER_RE = /\b(LINE|WeChat|Skype|WhatsApp|Teams|Kakao|Telegram)\b\s*(ID)?\s*[.:：]?\s*(\S+)/i;

  function telOf(s) { const v = String(s).replace(/[()]/g, ' ').replace(/[.\s]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, ''); return (v.replace(/\D/g, '').length >= 9) ? v : ''; }
  function phoneKind(lb) {
    lb = String(lb || '').toUpperCase();
    if (/携帯|MOBILE|MOB|CELL|^M$/.test(lb)) return 'mobile';
    if (/FAX|ファ|^F$/.test(lb)) return 'fax';
    return 'phone';
  }
  function titleOf(tok) {
    if (TITLE_EN_RE.test(tok)) return tok;
    for (const w of TITLE_WORDS) { if (tok === w || (tok.endsWith(w) && tok.length <= w.length + 6 && JNAME_CH.test(tok.replace(/[・]/g, '')))) return tok; }
    return '';
  }

  // 署名の文 → {name, furigana, dept, title, phone, mobile, fax, email, url, address, company, other, unused[]}
  function parseSignature(text) {
    const r = { name: '', furigana: '', dept: '', title: '', phone: '', mobile: '', fax: '', email: '', url: '', address: '', company: '', other: '', nameEn: '', unused: [] };
    const others = [], depts = [];
    let lastAddr = false, kanaPending = '';   // 漢字の名前より先に書いたカタカナの読み（意地悪テスト 2026-12-29）
    const noHon = (t) => t.replace(/(様|殿)$/, '');
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    for (let raw of lines) {
      let l = raw.normalize('NFKC').replace(/[​﻿]/g, '').replace(/^[\s>]+/, '').replace(/^[■□◆◇●○★☆※・▼▽►▶]+\s*/, '').replace(/\s+/g, ' ').trim();
      if (!l || SEP_RE.test(l)) { lastAddr = false; continue; }
      l = l.replace(/^[【\[](.*)[】\]]$/, '$1').trim();
      if (!l) continue;
      const orig = l;
      // メール
      l = l.replace(/mailto:/gi, '').replace(/(E-?mail|Mail|メール|Ｅメール)\s*[.:：]?\s*(?=[A-Za-z0-9._%+\-]+@)/gi, '');
      const mails = l.match(EMAIL_RE) || [];
      mails.forEach((m) => { if (!r.email) r.email = m; else others.push(m); });
      l = l.replace(EMAIL_RE, ' ');
      if (mails.length) l = l.replace(/[<>;]/g, ' ');   // 「<a@b>」「a@b; c@d」の残り
      // ウェブサイト
      l = l.replace(/(URL|HP|Web|Website|ホームページ)\s*[.:：]\s*/gi, '');
      (l.match(URL_RE) || []).forEach((m) => { if (!r.url) r.url = m.replace(/[、。,.]+$/, ''); });
      l = l.replace(URL_RE, ' ');
      // その他の連絡手段（LINE など）
      const om = l.match(OTHER_RE);
      if (om) { others.push(om[1] + (om[2] ? ' ' + om[2] : '') + ' ' + om[3]); l = l.replace(om[0], ' '); }
      // 郵便番号・住所（電話の数字と混ざらないよう、先に見る）
      const isAddr = POSTAL_RE.test(l) || PREF_RE.test(l) || (ADDR_RE.test(l) && !COMPANY_RE.test(l));
      // 電話（ラベルつき）
      let hadTel = false, telKey = '';
      l = l.replace(PHONE_LABEL_RE, (m, lb, num) => {
        const t = telOf(num); if (!t) return m;
        hadTel = true; const k = phoneKind(lb);
        if (!r[k]) { r[k] = t; telKey = k; } else others.push((k === 'fax' ? 'FAX ' : k === 'mobile' ? '携帯 ' : 'TEL ') + t);
        return ' ';
      });
      if (isAddr) {
        const a = l.replace(/^(住所|所在地|Address|Add)\s*[.:：]\s*/i, '').replace(/\s*[/／|｜]\s*$/, '').trim();
        if (a) { r.address = r.address ? r.address + ' ' + a : a; lastAddr = true; }
        continue;
      }
      // 電話（ラベルなし）
      if (!hadTel) {
        l = l.replace(PHONE_BARE_RE, (m) => { const t = telOf(m); if (!t) return m; if (!r.phone) { r.phone = t; telKey = 'phone'; } else others.push('TEL ' + t); hadTel = true; return ' '; });
      }
      if (hadTel) {   // 「（代表）」は外し、内線は電話の後ろにつける
        l = l.replace(/[(（]\s*代表\s*[)）]/g, ' ');
        l = l.replace(/(内線|ext\.?|EXT\.?)\s*(\d{1,6})(?!\d)/i, (m, a, n) => { if (!telKey) return m; r[telKey] += ' ' + a + n; return ' '; });
      }
      l = l.replace(/[/／|｜、]+/g, ' ').replace(/\s+/g, ' ').replace(/^[,\s]+|[,\s]+$/g, '').trim();
      if (/^[\s.,;:：<>()（）]*$/.test(l) || (hadTel && /^(TEL|FAX|PHONE|MOBILE|電話)?\s*[.:：]?$/i.test(l))) l = '';
      if (!l) { lastAddr = false; continue; }
      // 住所の続き（ビル名・階）
      if (lastAddr && BLDG_RE.test(l) && !COMPANY_RE.test(l) && !titleOf(l)) { r.address += ' ' + l; continue; }
      lastAddr = false;
      if (MSG_RE.test(l)) { r.unused.push(orig); continue; }
      l = l.replace(LABELS_RE, '');
      // 会社名（同じ行の後ろに部署が続くことがある）
      const cm = l.match(COMPANY_RE);
      if (cm) {
        const toks = l.split(' ');
        const rest = [], comp = [], nameT = [];
        let afterComp = false, sawDT = false;
        toks.forEach((t) => {
          if (afterComp && (DEPT_RE.test(t) || titleOf(t))) { rest.push(t); sawDT = true; }
          else if (afterComp && sawDT && JNAME_CH.test(noHon(t))) { if (noHon(t)) nameT.push(noHon(t)); }   // 「テスト株式会社 営業部 部長 山田 太郎」の名前
          else { comp.push(t); if (COMPANY_RE.test(t) || /^(Co\.?,?|Ltd\.?|Inc\.?)$/i.test(t)) afterComp = true; }
        });
        if (!r.company) r.company = comp.join(' '); else r.unused.push(comp.join(' '));
        const nmc = nameT.join(' ');
        if (nameT.length && nameT.length <= 3 && nmc.replace(/\s/g, '').length >= 2 && nmc.replace(/\s/g, '').length <= 8 && !r.name) r.name = nmc;
        else if (nameT.length) r.unused.push(nmc);
        rest.forEach((t) => { const tt = titleOf(t); if (tt) { if (!r.title) r.title = tt; } else depts.push(t); });
        continue;
      }
      l = l.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
      // 括弧の英語の名前「山田 太郎（Taro Yamada）」・「Taro Yamada (Mr.)」
      l = l.replace(/\(\s*((?:Mr\.|Ms\.|Mrs\.)?\s*[A-Za-z][A-Za-z'\- .]*)\s*\)/, (m, e) => {
        const v = e.replace(/^(Mr\.|Ms\.|Mrs\.)\s*/, '').trim();
        if (/^(Mr|Ms|Mrs)\.?$/i.test(e.trim())) return ' ';
        if (EN_NAME_RE.test(v)) { if (!r.nameEn) r.nameEn = v; return ' '; }
        return m;
      }).replace(/\s+/g, ' ').trim();
      if (!l) continue;
      // 英語の部署（「Sales Dept.」「Overseas Sales Division」）は行ごと
      if (/^[A-Za-z&.\s]+$/.test(l) && /\b(Dept\.?|Department|Division|Section|Team|Group|Unit)$/i.test(l)) { depts.push(l); continue; }
      // ふりがなの行
      if (!r.furigana && KANA_LINE.test(l) && l.replace(/\s/g, '').length <= 16 && (/[ぁ-ん]/.test(l) || r.name)) {
        r.furigana = kata2hira(l).replace(/・/g, ' ').trim(); continue;
      }
      if (!r.furigana && !kanaPending && KANA_LINE.test(l) && l.replace(/\s/g, '').length <= 16 && !titleOf(l) && !DEPT_RE.test(l) && l.split(' ').length <= 3) {
        kanaPending = l; continue;   // カタカナだけの行：後に漢字の名前が来ればふりがな、来なければ氏名
      }
      // 英語の名前
      if (EN_NAME_RE.test(l) && !TITLE_EN_RE.test(l)) { if (!r.nameEn) r.nameEn = l.replace(/^(Mr\.|Ms\.|Mrs\.)\s*/, ''); continue; }
      if (TITLE_EN_RE.test(l)) { if (!r.title) r.title = l; continue; }
      // 部署・役職・氏名が 1 行に並ぶ形（「海外営業部 第2課 課長 山田 太郎（やまだ たろう）」）
      let furi = '';
      l = l.replace(/[（(]([ぁ-んァ-ヶー\s・]+)[）)]/, (m, f) => { furi = f; return ' '; }).replace(/\s+/g, ' ').trim();
      const toks = l.split(' ').filter(Boolean);
      const nameToks = [], leftover = [];
      toks.forEach((t) => {
        const tt = titleOf(t);
        if (tt) { if (!r.title) r.title = tt; else leftover.push(t); return; }
        if (DEPT_RE.test(t) && (t.length >= 3 || /[\dA-Za-z]/.test(t))) { depts.push(t); return; }   // 「阿部」のような 2 文字の姓は部署にしない
        if (t === '様' || t === '殿') return;
        if (JNAME_CH.test(noHon(t))) { nameToks.push(noHon(t)); return; }   // 「山田様」の敬称は外す
        leftover.push(t);
      });
      // 名前の後ろの英語の名前（「山田 太郎 Taro Yamada」「山田 太郎 / Taro Yamada」）
      if (nameToks.length && leftover.length && EN_NAME_RE.test(leftover.join(' '))) { if (!r.nameEn) r.nameEn = leftover.join(' ').replace(/^(Mr\.|Ms\.|Mrs\.)\s*/, ''); leftover.length = 0; }
      const nm = nameToks.join(' ');
      if (nameToks.length && nameToks.length <= 3 && nm.replace(/\s/g, '').length >= 2 && nm.replace(/\s/g, '').length <= 8 && !r.name) {
        r.name = nm; if (furi && !r.furigana) r.furigana = kata2hira(furi).trim();
        if (leftover.length) r.unused.push(leftover.join(' '));
      } else if (nameToks.length || leftover.length) {
        r.unused.push(orig);
      }
    }
    if (kanaPending) {
      if (r.name) { if (!r.furigana) r.furigana = kata2hira(kanaPending).replace(/・/g, ' ').trim(); }
      else r.name = kanaPending;
    }
    if (!r.name && r.nameEn) r.name = r.nameEn;
    r.dept = depts.join(' ');
    r.other = others.join(' / ');
    return r;
  }
  // 担当者の欄の形にする（携帯・FAX は電話が無いときだけ電話へ、ほかは「その他」へ）
  function toContact(p) {
    const other = [];
    let phone = p.phone || '';
    if (p.mobile) { if (!phone) phone = p.mobile; else other.push('携帯 ' + p.mobile); }
    if (p.fax) other.push('FAX ' + p.fax);
    if (p.other) other.push(p.other);
    return { name: p.name || '', furigana: p.furigana || '', dept: p.dept || '', title: p.title || '', phone, email: p.email || '', other: other.join(' / '), location: p.address || '', nameEn: p.nameEn || '' };
  }

  // ================= ② 名刺の利用開始の確認（GATE） =================
  const GATE = [
    { id: 'owner', label: '社内の個人情報の担当者（または専門家）に、名刺の画像を AI で読み取ることの了承を得た' },
    { id: 'purpose', label: '個人情報の利用目的（取引先の連絡先の管理）を、プライバシーポリシーなどで公表している' },
    { id: 'overseas', label: '処理を海外の事業者（Anthropic・米国）に委託すること、米国の個人情報の制度を把握したことを、本人が知りうる状態にした', note: '外国にある第三者・外的環境の把握' },
    { id: 'training', label: '提供元の規約で、送った画像を学習に使わないこと・保持される期間を確認した', note: 'Anthropic の API は既定で学習に使いません' },
    { id: 'rule', label: '読み取ってよい名刺（業務で受け取ったもの）と、送る前に関係のない写り込みを外すことを、メンバーに周知した' },
    { id: 'review', label: '読み取った結果は人が確認・修正してから登録し、画像はアプリに保存しないことを確認した' },
  ];
  const GATE_KEY = 'ai_card_gate';
  let _gate = null;   // {missing, items:{id:{by,at}}, at}
  const isAdmin = () => window._myRole === 'admin';
  function client() { return typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null; }
  const isMissing = (e) => !!e && /PGRST205|42P01|does not exist|Could not find the table|relation/i.test((e.code || '') + ' ' + (e.message || ''));
  async function loadGate() {
    const c = client();
    if (!c || !c.from) { _gate = { nologin: true, items: {} }; return _gate; }
    try {
      const { data, error } = await c.from('app_settings').select('value,updated_by,updated_at').eq('key', GATE_KEY).maybeSingle();
      if (error) { _gate = isMissing(error) ? { missing: true, items: {} } : { error: error.message || 'error', items: {} }; return _gate; }
      const items = (data && data.value && data.value.items && typeof data.value.items === 'object') ? data.value.items : {};
      _gate = { items, by: data ? data.updated_by : '', at: data ? data.updated_at : '' };
    } catch (e) { _gate = { error: String(e && e.message || e), items: {} }; }
    return _gate;
  }
  const gateDone = (g) => !!g && !g.missing && !g.error && !g.nologin && GATE.every((x) => g.items[x.id] && g.items[x.id].at);
  async function setGateItem(id, on) {
    if (!isAdmin()) { toast('⚠️ 確認を付け外しできるのは管理者だけです', 'warn'); return; }
    const c = client(); if (!c) return;
    await loadGate();   // ほかの管理者の変更を消さないよう、読み直してから書く
    if (_gate.missing || _gate.error) { renderCard(); return; }
    const items = Object.assign({}, _gate.items);
    if (on) items[id] = { by: ((window.cloudCurrentUser && window.cloudCurrentUser()) || {}).email || '', at: new Date().toISOString() };
    else delete items[id];
    const { error } = await c.from('app_settings').upsert({ key: GATE_KEY, value: { items } }, { onConflict: 'key' });
    if (error) { toast('⚠️ 確認を保存できませんでした（' + (error.message || 'error') + '）', 'warn'); }
    else { const was = gateDone(_gate); _gate.items = items; if (!was && gateDone(_gate)) toast('🔓 すべての確認が済みました。名刺を AI で読めるようになりました', 'success'); }
    renderCard();
  }

  // ================= ③ 画面 =================
  let _target = '', _mode = 'sig', _img = null, _rot = 0, _busy = false;
  const F = [['name', '氏名'], ['furigana', 'ふりがな'], ['dept', '所属部署・課'], ['title', '役職'], ['phone', '電話番号'], ['email', 'E-MAIL'], ['other', 'その他連絡手段'], ['location', '所在地'], ['nameEn', '英語表記']];
  function ensure() {
    if ($('mcModal')) return;
    const m = document.createElement('div');
    m.id = 'mcModal'; m.className = 'mc-modal'; m.hidden = true;
    m.innerHTML = `<div class="mc-box" role="dialog" aria-modal="true" aria-labelledby="mcTitle">
      <div class="mc-head"><b id="mcTitle">担当者を取り込む</b><button type="button" class="mc-x" data-mc="close" aria-label="閉じる">✕</button></div>
      <div class="mc-seg" role="tablist"><button type="button" role="tab" data-mc="mode" data-v="sig">✍️ 署名を貼り付け</button><button type="button" role="tab" data-mc="mode" data-v="card">📇 名刺の写真（AI）<span class="mc-lock" id="mcLockMark" hidden>🔒</span></button></div>
      <div class="mc-body">
        <div class="mc-pane" id="mcSigPane">
          <label class="mc-l" for="mcSig">メールの署名を貼り付けてください（AI は使いません・外部に送りません）</label>
          <textarea id="mcSig" class="mc-sig" rows="7" placeholder="例）&#10;株式会社〇〇物流　海外営業部&#10;課長　山田 太郎（やまだ たろう）&#10;〒100-0001 東京都千代田区…&#10;TEL: 03-1234-5678 / FAX: 03-1234-5679&#10;E-mail: taro@example.co.jp"></textarea>
        </div>
        <div class="mc-pane" id="mcCardPane" hidden></div>
        <div class="mc-review" id="mcReview" hidden>
          <div class="mc-review-h">読み取った内容（確かめて、違うところは直してください）</div>
          <div class="mc-grid">${F.map(([k, l]) => `<label class="mc-f"><span>${l}</span><input type="text" class="mc-in" data-k="${k}"></label>`).join('')}</div>
          <div class="mc-ref" id="mcRef"></div>
          <div class="mc-match" id="mcMatch" hidden></div>
          <details class="mc-unused" id="mcUnused" hidden><summary></summary><ul></ul></details>
        </div>
      </div>
      <div class="mc-foot"><button type="button" class="mc-btn" data-mc="close">キャンセル</button><button type="button" class="mc-btn mc-pri" id="mcAdd" data-mc="add" disabled>担当者に追加</button></div>
    </div>`;
    document.body.appendChild(m);
    m.addEventListener('click', onClick);
    m.addEventListener('change', onChange);
    $('mcSig').addEventListener('input', () => fillReview(parseSignature($('mcSig').value), 'sig'));
    m.querySelectorAll('.mc-in').forEach((i) => i.addEventListener('input', syncAdd));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('mcModal').hidden) { e.preventDefault(); e.stopPropagation(); close(); } }, true);
  }
  function open(target, mode) {
    ensure();
    _target = target || ''; _img = null; _rot = 0;
    $('mcSig').value = '';
    $('mcModal').querySelectorAll('.mc-in').forEach((i) => { i.value = ''; });
    $('mcReview').hidden = true;
    $('mcModal').hidden = false;
    setMode(mode === 'card' ? 'card' : 'sig');
    loadGate().then(() => { const lk = $('mcLockMark'); if (lk) lk.hidden = gateDone(_gate); if (_mode === 'card') renderCard(); });
  }
  function close() { const m = $('mcModal'); if (m) m.hidden = true; _img = null; }
  function setMode(v) {
    _mode = v;
    $('mcModal').querySelectorAll('[data-mc="mode"]').forEach((b) => { const on = b.dataset.v === v; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    $('mcSigPane').hidden = v !== 'sig';
    $('mcCardPane').hidden = v !== 'card';
    $('mcTitle').textContent = v === 'sig' ? '✍️ 署名から担当者を追加' : '📇 名刺から担当者を追加（AI）';
    if (v === 'sig') { if ($('mcSig').value.trim()) fillReview(parseSignature($('mcSig').value), 'sig'); else $('mcReview').hidden = true; setTimeout(() => { try { $('mcSig').focus(); } catch (_) {} }, 0); }
    else { $('mcReview').hidden = true; renderCard(); }
    syncAdd();
  }
  const fmtAt = (s) => { const d = new Date(s); return isNaN(d) ? '' : (d.getMonth() + 1) + '/' + d.getDate(); };
  const nameOf = (e) => (typeof window.cloudNameFor === 'function' && window.cloudNameFor(e)) || String(e || '').split('@')[0];
  function renderCard() {
    const pane = $('mcCardPane'); if (!pane || _mode !== 'card') return;
    const g = _gate;
    const lk = $('mcLockMark'); if (lk) lk.hidden = gateDone(g);
    if (!g) { pane.innerHTML = '<div class="mc-note">確認の状態を読み込んでいます…</div>'; return; }
    if (g.nologin) { pane.innerHTML = '<div class="mc-note">ログインすると使えます。</div>'; return; }
    if (!gateDone(g)) {
      const n = GATE.filter((x) => g.items[x.id] && g.items[x.id].at).length;
      const admin = isAdmin(), dis = !admin || g.missing || g.error;
      pane.innerHTML = `<div class="mc-gate">
        <div class="mc-gate-h">🔒 名刺は個人情報のため、次の確認がすべて済むまで使えません <span class="mc-gate-n" id="mcGateN">${n} / ${GATE.length}</span></div>
        ${g.missing ? '<div class="mc-warn">確認を残す設定の表がまだありません。管理者が <code>docs/sql/app-settings.sql</code> を Supabase で実行してください。</div>' : ''}
        ${g.error ? `<div class="mc-warn">確認の状態を読めませんでした（${esc(g.error)}）</div>` : ''}
        ${admin ? '<div class="mc-gate-sub">管理者が確認して印を付けます。付けた人と日時はチームで共有されます。</div>' : '<div class="mc-gate-sub">印を付けられるのは管理者だけです。確認が済むまでお待ちください。</div>'}
        <ul class="mc-gate-list">${GATE.map((x) => { const it = g.items[x.id]; return `<li><label class="mc-gate-item${it ? ' is-on' : ''}"><input type="checkbox" data-mc="gate" data-id="${x.id}"${it ? ' checked' : ''}${dis ? ' disabled' : ''}><span>${esc(x.label)}${x.note ? `<small>（${esc(x.note)}）</small>` : ''}${it ? `<em>✓ ${esc(nameOf(it.by))} ${esc(fmtAt(it.at))}</em>` : ''}</span></label></li>`; }).join('')}</ul>
        <div class="mc-gate-foot">署名の貼り付けは AI を使わないので、いまも使えます。<button type="button" class="mc-link" data-mc="mode" data-v="sig">✍️ 署名を貼り付ける</button></div>
      </div>`;
      return;
    }
    pane.innerHTML = `<div class="mc-card">
      <div class="mc-gate-ok">🔓 利用開始の確認は済んでいます${isAdmin() ? '<button type="button" class="mc-link" data-mc="gateview">確認の内容を見る</button>' : ''}</div>
      <div class="mc-gate-list mc-gate-mini" id="mcGateMini" hidden>${GATE.map((x) => { const it = g.items[x.id]; return `<label class="mc-gate-item is-on"><input type="checkbox" data-mc="gate" data-id="${x.id}" checked${isAdmin() ? '' : ' disabled'}><span>${esc(x.label)}<em>✓ ${esc(nameOf(it.by))} ${esc(fmtAt(it.at))}</em></span></label>`; }).join('')}<div class="mc-gate-sub">印を外すと、ふたたび鍵がかかります。</div></div>
      <label class="mc-file"><input type="file" id="mcFile" accept="image/jpeg,image/png,image/webp,image/*">📷 名刺の写真を選ぶ</label>
      <div class="mc-prev" id="mcPrev" hidden><canvas id="mcCanvas"></canvas><button type="button" class="mc-btn" data-mc="rot">↻ 回す</button></div>
      <label class="mc-agree"><input type="checkbox" id="mcAgree"> この名刺の画像を AI（Anthropic・米国）に送ります。名刺 1 枚だけが写っていて、関係のないものは写っていません</label>
      <div class="mc-sendrow"><button type="button" class="mc-btn mc-pri" id="mcSend" data-mc="send" disabled>AI で読む（外部に送る）</button><span class="mc-usage" id="mcUsage"></span></div>
      <div class="mc-note">画像はアプリに保存しません。読み取った結果は下の欄に入るので、確かめてから「担当者に追加」を押してください。AI の読み取りはまちがえることがあります（とくに電話番号・メールアドレス）。<a href="#" class="man-link ai-safe-link" data-man="ai-safety">📘 AI を使うときの注意</a></div>
    </div>`;
    $('mcFile').addEventListener('change', onFile);
    $('mcAgree').addEventListener('change', syncSend);
    syncSend();
  }
  function syncSend() { const b = $('mcSend'); if (b) b.disabled = _busy || !_img || !($('mcAgree') && $('mcAgree').checked); }
  function onFile(e) {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    if (!/^image\//.test(f.type)) { toast('⚠️ 画像のファイルを選んでください', 'warn'); return; }
    const url = URL.createObjectURL(f), im = new Image();
    im.onload = () => { _img = im; _rot = 0; draw(); URL.revokeObjectURL(url); if ($('mcAgree')) $('mcAgree').checked = false; syncSend(); };
    im.onerror = () => { URL.revokeObjectURL(url); toast('⚠️ 画像を読み込めませんでした', 'warn'); };
    im.src = url;
  }
  function draw() {
    const cv = $('mcCanvas'); if (!cv || !_img) return;
    const MAX = 1600, w0 = _img.naturalWidth || _img.width, h0 = _img.naturalHeight || _img.height;
    const k = Math.min(1, MAX / Math.max(w0, h0)), w = Math.round(w0 * k), h = Math.round(h0 * k);
    const sw = _rot % 180 ? h : w, sh = _rot % 180 ? w : h;
    cv.width = sw; cv.height = sh;
    const x = cv.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, sw, sh);
    x.translate(sw / 2, sh / 2); x.rotate(_rot * Math.PI / 180); x.drawImage(_img, -w / 2, -h / 2, w, h);
    $('mcPrev').hidden = false;
  }
  async function send() {
    if (_busy || !_img) return;
    if (typeof window.aiOcrPost !== 'function') { toast('⚠️ AI 読み取りの部品が読み込まれていません', 'warn'); return; }
    const b64 = $('mcCanvas').toDataURL('image/jpeg', 0.85).split(',')[1];
    _busy = true; syncSend(); $('mcSend').textContent = '読んでいます…';
    let r;
    try { r = await window.aiOcrPost({ action: 'readCard', image: b64, mediaType: 'image/jpeg' }); } catch (e) { r = { ok: false, message: String(e && e.message || e) }; }
    _busy = false; if ($('mcSend')) $('mcSend').textContent = 'AI で読む（外部に送る）';
    if ($('mcUsage')) $('mcUsage').textContent = r && r.usage && window.aiUsageText ? window.aiUsageText(r.usage) : '';
    if (window.aiUsageDirty) window.aiUsageDirty();
    if (!r || !r.ok || !r.card) {
      if (r && r.error === 'card_locked') { await loadGate(); renderCard(); }
      toast('⚠️ ' + ((r && r.message) || '読み取れませんでした'), 'warn'); syncSend(); return;
    }
    if ($('mcAgree')) $('mcAgree').checked = false;   // 次の名刺を送るときは、もう一度確かめてから
    syncSend();
    fillReview(r.card, 'card');
    toast('📇 名刺を読み取りました。内容を確かめてから「担当者に追加」を押してください', 'success');
  }

  // 確認の欄
  let _parsed = null;
  function fillReview(p, from) {
    _parsed = p;
    const c = toContact(p);
    const any = F.some(([k]) => c[k]);
    $('mcReview').hidden = !any && from === 'sig';
    $('mcModal').querySelectorAll('.mc-in').forEach((i) => { i.value = c[i.dataset.k] || ''; });
    const ref = [];
    if (p.company) ref.push('会社名：' + esc(p.company));
    if (p.url) ref.push('ウェブサイト：' + esc(p.url));
    if (p.nameEn && p.nameEn !== c.name) ref.push('英語の名前：' + esc(p.nameEn));
    $('mcRef').innerHTML = ref.length ? '<span class="mc-ref-h">参考（担当者には入りません）</span>' + ref.map((x) => `<span>${x}</span>`).join('') : '';
    const un = $('mcUnused'), list = (p.unused || []);
    un.hidden = !list.length;
    if (list.length) { un.querySelector('summary').textContent = '振り分けなかった行（' + list.length + ' 行）'; un.querySelector('ul').innerHTML = list.map((x) => `<li>${esc(x)}</li>`).join(''); }
    syncAdd();
  }
  const normName = (s) => String(s || '').normalize('NFKC').replace(/\s+/g, '').replace(/(様|さま|殿)$/, '').toLowerCase();
  function rowVal(row, cls) { const i = row.querySelector('.md-contact-' + cls); return i ? i.value.trim() : ''; }
  function findMatch(c) {
    const wrap = $(_target); if (!wrap) return null;
    const rows = Array.from(wrap.querySelectorAll('.md-contact-row'));
    if (c.email) { const m = rows.find((r) => rowVal(r, 'email').toLowerCase() === c.email.toLowerCase()); if (m) return { row: m, by: 'E-MAIL' }; }
    if (c.name) { const m = rows.find((r) => normName(rowVal(r, 'name')) && normName(rowVal(r, 'name')) === normName(c.name)); if (m) return { row: m, by: '氏名' }; }
    return null;
  }
  function current() { const c = {}; $('mcModal').querySelectorAll('.mc-in').forEach((i) => { c[i.dataset.k] = i.value.trim(); }); return c; }
  function syncAdd() {
    const m = $('mcModal'); if (!m || m.hidden) return;
    const c = current(), has = !!(c.name || c.email || c.phone);
    $('mcAdd').disabled = !has || $('mcReview').hidden;
    const box = $('mcMatch');
    const mt = has ? findMatch(c) : null;
    if (mt) {
      const nm = rowVal(mt.row, 'name') || rowVal(mt.row, 'email');
      const keep = box.dataset.sep === '1';
      box.hidden = false;
      box.innerHTML = `同じ${mt.by}の担当者（${esc(nm)}）がいます。${keep ? '別の担当者として追加します。' : 'この担当者の内容を、入力した値で更新します。'}<label><input type="checkbox" data-mc="sep"${keep ? ' checked' : ''}> 別の担当者として追加する</label>`;
      $('mcAdd').textContent = keep ? '担当者に追加' : '担当者を更新';
    } else { box.hidden = true; box.innerHTML = ''; box.dataset.sep = ''; $('mcAdd').textContent = '担当者に追加'; }
  }
  const CLS = { name: 'name', furigana: 'furi', dept: 'dept', title: 'title', phone: 'phone', email: 'email', other: 'other', location: 'location', nameEn: 'nameen' };
  function add() {
    const wrap = $(_target);
    if (!wrap) { toast('⚠️ 担当者の欄が見つかりません。詳細を開き直してください', 'warn'); return; }
    const c = current();
    if (!(c.name || c.email || c.phone)) return;
    const mt = findMatch(c), sep = $('mcMatch').dataset.sep === '1';
    let row = mt && !sep ? mt.row : null;
    const update = !!row;
    if (!row) {
      const rows = Array.from(wrap.querySelectorAll('.md-contact-row'));
      const empty = rows.find((r) => Array.from(r.querySelectorAll('input')).every((i) => !i.value.trim()));
      if (empty) row = empty;
      else { if (typeof window.statsAddContactRow === 'function') window.statsAddContactRow(_target); row = wrap.querySelector('.md-contact-row:last-child'); }
    }
    if (!row) return;
    Object.keys(CLS).forEach((k) => {
      const i = row.querySelector('.md-contact-' + CLS[k]); if (!i) return;
      if (update && !c[k]) return;   // 更新のときは、空の欄で消さない
      if (i.value === (c[k] || '')) return;
      i.value = c[k] || '';
      i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true }));
    });
    row.classList.remove('mc-flash'); void row.offsetWidth; row.classList.add('mc-flash');
    try { row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) {}
    close();
    toast(update ? '✍️ 担当者の内容を更新しました（保存すると反映されます）' : '✍️ 担当者に追加しました（保存すると反映されます）', 'success');
  }
  function onClick(e) {
    const t = e.target.closest('[data-mc]');
    if (e.target === $('mcModal')) { close(); return; }
    if (!t) return;
    const a = t.dataset.mc;
    if (a === 'close') close();
    else if (a === 'mode') setMode(t.dataset.v);
    else if (a === 'add') add();
    else if (a === 'send') send();
    else if (a === 'rot') { _rot = (_rot + 90) % 360; draw(); if ($('mcAgree')) $('mcAgree').checked = false; syncSend(); }
    else if (a === 'gateview') { const g = $('mcGateMini'); if (g) g.hidden = !g.hidden; }
  }
  function onChange(e) {
    const t = e.target;
    if (t.dataset.mc === 'gate') setGateItem(t.dataset.id, t.checked);
    else if (t.dataset.mc === 'sep') { $('mcMatch').dataset.sep = t.checked ? '1' : ''; syncAdd(); }
  }

  window.mcOpen = open;
  window.mcClose = close;
  window.mcParseSignature = parseSignature;
  window.mcToContact = toContact;
  window.mcGate = { items: GATE, load: loadGate, done: () => gateDone(_gate), set: setGateItem };
})();
