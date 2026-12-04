/* 📰 業界ニュース分析：記事の「形」と分類の決まり（画面 js/industry-news.js と、取り込みスクリプト scripts/news/post-news.js の両方で使う）
 *   ブラウザでは window.NewsSchema、Node では require() で読む。
 *   テーマ（topics）はこの一覧から選ぶ（自由に作ると、トレンドの集計がばらけるため）。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NewsSchema = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // テーマ（並び＝画面の並び）。icon は画面の札、hint は分類の目安（取り込みのときの Claude 向けの説明にも使う）
  const TOPICS = [
    { k: '運賃・市況',       icon: '💹', hint: '運賃・サーチャージ・スポット市況・運賃指数・GRI' },
    { k: '航路・サービス',   icon: '🧭', hint: '新航路・寄港地の変更・欠便・船腹の増減・共同運航' },
    { k: '港湾・ターミナル', icon: '⚓', hint: '港の混雑・ターミナル・港湾の整備・荷役・ストライキ' },
    { k: '船社・業界再編',   icon: '🏢', hint: '船会社・フォワーダーの業績・提携・買収・組織' },
    { k: '造船・船舶',       icon: '🚢', hint: '新造船の発注・竣工・船型・用船' },
    { k: '航空貨物',         icon: '✈️', hint: '航空会社・空港・航空運賃・フォワーダーの航空事業' },
    { k: '物流・倉庫',       icon: '📦', hint: '倉庫・陸送・鉄道・3PL・内航・国内物流' },
    { k: '通関・規制',       icon: '📑', hint: '税関・通関制度・法令・規制・関税・検査' },
    { k: '環境・脱炭素',     icon: '🌱', hint: '脱炭素・燃料・排出規制・環境対応' },
    { k: '地政学・リスク',   icon: '⚠️', hint: '紛争・制裁・航路の迂回・災害・治安・密輸' },
    { k: '荷動き・統計',     icon: '📊', hint: '輸出入の荷動き量・統計・需要予測' },
    { k: 'DX・サイバーポート', icon: '💻', hint: 'デジタル化・サイバーポート・電子化（B/L・通関・手続き）・システム連携・データ共有・AI 活用' },
    { k: '人事・その他',     icon: '📌', hint: '人事・行事・提携の記念・その他' },
  ];
  const TOPIC_KEYS = TOPICS.map(t => t.k);
  const FIELDS = ['topics', 'companies', 'ports', 'routes', 'regions'];
  const LIMITS = { topics: 3, companies: 20, ports: 20, routes: 10, regions: 10, points: 5 };

  const str = (v, n) => String(v == null ? '' : v).replace(/\u0000/g, '').trim().slice(0, n);
  const arr = (v, max, len) => {
    const out = [], seen = new Set();
    (Array.isArray(v) ? v : (typeof v === 'string' && v ? v.split(/[、,，]/) : [])).forEach(x => {
      const s = str(x, len); const key = s.toLowerCase();
      if (s && !seen.has(key)) { seen.add(key); out.push(s); }
    });
    return out.slice(0, max);
  };

  // 港・空港の名前の後ろの「港」「空港」を外す（「東京港」→「東京」・マスターの別名「東京」とつながるように）。
  //   外すと 1 文字になる名前（香港・津港）と「〇〇新港」（天津新港）はそのまま。
  function portName(v) {
    const s = String(v == null ? '' : v).trim();
    if (/新港$/.test(s)) return s;
    const m = s.match(/^(.+?)(?:国際空港|空港|港)$/);
    return m && m[1].length >= 2 ? m[1] : s;
  }
  const portArr = (v, max, len) => arr((Array.isArray(v) ? v : arr(v, 99, len)).map(portName), max, len);

  // 1 件の記事を整える。直せない誤り（id・題名・日付が無い）は errors に入れる
  function normalizeArticle(a) {
    const o = (a && typeof a === 'object') ? a : {};
    const errors = [];
    const art = {
      file_id: str(o.file_id, 200),
      pub_date: str(o.pub_date, 10),
      edition: str(o.edition, 60),
      section: str(o.section, 40),
      title: str(o.title, 300),
      summary: str(o.summary, 1200),
      points: arr(o.points, LIMITS.points, 300),
      sales_angle: str(o.sales_angle, 400),
      importance: Math.min(3, Math.max(1, parseInt(o.importance, 10) || 2)),
      topics: arr(o.topics, LIMITS.topics, 30).filter(t => TOPIC_KEYS.includes(t)),
      companies: arr(o.companies, LIMITS.companies, 80),
      ports: portArr(o.ports, LIMITS.ports, 60),
      routes: arr(o.routes, LIMITS.routes, 80),
      regions: arr(o.regions, LIMITS.regions, 40),
      body: str(o.body, 20000),
      url: /^https?:\/\//i.test(str(o.url, 500)) ? str(o.url, 500) : '',
      drive_url: /^https?:\/\//i.test(str(o.drive_url, 500)) ? str(o.drive_url, 500) : '',
      metrics: normalizeMetrics(o.metrics),
    };
    if (!art.file_id) errors.push('file_id がありません');
    if (!art.title) errors.push('title がありません');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(art.pub_date)) errors.push('pub_date は YYYY-MM-DD で入れてください');
    if (!art.summary) errors.push('summary（3 行まとめ）がありません');
    const badTopics = arr(o.topics, 10, 30).filter(t => !TOPIC_KEYS.includes(t));
    if (badTopics.length) errors.push('一覧に無いテーマ：' + badTopics.join('・') + '（使えるのは ' + TOPIC_KEYS.join('／') + '）');
    if (!art.topics.length) art.topics = ['人事・その他'];
    return { article: art, errors };
  }
  // 運賃・指数の名前・区間・単位の書き方をそろえる（記事ごとに書き方が違っても、同じ線につながるように）
  //   例：「米国西岸」「米西岸」→「北米西岸」／「上海 - 欧州」→「上海→欧州」／「ドル/FEU」→「USD/FEU」
  const NAME_CANON = [[/SCFI/i, 'SCFI'], [/CCFI/i, 'CCFI'], [/IACI|域内アジア|アジア域内/i, 'IACI'], [/WCI|ワールド・?コンテナ指数/i, 'WCI']];
  const PLACE_CANON = [
    [/^(北米|米国|米|アメリカ)?西岸$|^USWC$|^北米西岸.*$/i, '北米西岸'], [/^(北米|米国|米|アメリカ)?東岸$|^USEC$|^北米東岸.*$/i, '北米東岸'],
    [/^(北欧州?|欧州(基本港)?|ヨーロッパ|北欧)$/, '欧州'], [/^地中海(基本港)?$/, '地中海'],
    [/^(東南ア(ジア)?)$/, '東南アジア'], [/^(南米)?東岸$|^南米東岸.*$/, '南米東岸'], [/^(南米|中南米)?西岸$|^南米西岸.*$/, '南米西岸'],
    [/^(総合|全体|総合指数|全航路平均)$/, '総合'], [/^(インド・?パキスタン|インド\/パキスタン|印パ)$/, 'インド・パキスタン'],
  ];
  function canonPlace(x) { const t = String(x || '').trim(); for (const [re, v] of PLACE_CANON) if (re.test(t)) return v; return t; }
  function canonRoute(r) {
    let t = String(r || '').normalize('NFKC').replace(/\s+/g, '').replace(/[―－\-–—⇒>＞]+|～|〜/g, '→').replace(/発→?/g, '→').replace(/→+/g, '→').replace(/^→|→$/g, '');
    if (!t) return '';
    // 「北米西岸」「南米東岸」のような 1 語だけのものは、そのまま区間に（上海発の指数で多い）
    return t.split('→').map(canonPlace).join('→');
  }
  function canonUnit(u) {
    const t = String(u || '').normalize('NFKC').replace(/\s+/g, '').replace(/^(USD|US\$|\$|米ドル|ドル)\/?/i, 'USD/');
    if (/^(pt|pts|point|points|ポイント|ポ)$/i.test(t)) return 'ポイント';
    return t.replace(/USD\/(feu|FEU)/, 'USD/FEU').replace(/USD\/(teu|TEU)/, 'USD/TEU');
  }
  function canonName(n) { const t = String(n || '').normalize('NFKC').trim(); for (const [re, v] of NAME_CANON) if (re.test(t)) return v; return t; }
  function canonMetric(m) { return Object.assign({}, m, { name: canonName(m.name), route: canonRoute(m.route), unit: canonUnit(m.unit) }); }
  // 記事の中の運賃・指数の数字（💹 運賃チャート用）。名前と数値の値があるものだけ・12 件まで
  //   {name: 'SCFI', route: '上海→東南アジア', value: 512.5, unit: 'USD/TEU', date: 'YYYY-MM-DD', change: -3.2（前回比 %）, note}
  function normalizeMetrics(list) {
    return (Array.isArray(list) ? list : []).filter(m => m && typeof m === 'object').map(m => {
      const v = typeof m.value === 'number' ? m.value : parseFloat(String(m.value == null ? '' : m.value).replace(/,/g, ''));
      const ch = m.change == null || m.change === '' ? null : (typeof m.change === 'number' ? m.change : parseFloat(String(m.change).replace(/[%,]/g, '')));
      const c = canonMetric({ name: str(m.name, 40), route: str(m.route, 60), unit: str(m.unit, 20) });
      const o = { name: c.name, route: c.route.slice(0, 60), value: v, unit: c.unit.slice(0, 20) };
      const d = str(m.date, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(d)) o.date = d;
      if (ch != null && isFinite(ch)) o.change = ch;
      const n = str(m.note, 80); if (n) o.note = n;
      return o;
    }).filter(o => o.name && isFinite(o.value)).slice(0, 12);
  }
  function normalizeDigest(d) {
    const o = (d && typeof d === 'object') ? d : {};
    const dig = { pub_date: str(o.pub_date, 10), headline: str(o.headline, 300), bullets: arr(o.bullets, 6, 300) };
    const errors = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dig.pub_date)) errors.push('pub_date は YYYY-MM-DD で入れてください');
    if (!dig.headline) errors.push('headline がありません');
    return { digest: dig, errors };
  }
  // 業界紙の PDF の本文から、掲載日・版面・面の種類・URL を読む（日本海事新聞の電子版の印刷の形）
  function parseJmdHeader(text) {
    const t = String(text || '').normalize('NFKC');
    const m = t.match(/(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日\s*([^\n]*?版\s*\d+\s*面)?\s*([^\n]*)/);
    const out = { pub_date: '', edition: '', section: '', url: '' };
    if (m) {
      out.pub_date = m[1] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[3]).padStart(2, '0');
      out.edition = (m[4] || '').replace(/\s+/g, '');
      out.section = (m[4] ? (m[5] || '') : '').trim().slice(0, 40);
    }
    const u = t.match(/https?:\/\/www\.jmd\.co\.jp\/article\.php\?[^\s>)]+/);
    if (u) out.url = u[0];
    return out;
  }
  return { TOPICS, TOPIC_KEYS, FIELDS, LIMITS, normalizeArticle, normalizeDigest, normalizeMetrics, canonMetric, parseJmdHeader, portName };
});
