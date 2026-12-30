// ========== UI・共通 (app-ui.js) ==========

  // ========== リマーク欄 ==========
  const PRESETS = [
    { label: '📅 有効期限',        text: '本見積もりの有効期限は発行日より30日間とします。', en: 'This quotation is valid for 30 days from the date of issue.' },
    { label: '💱 為替変動',        text: '外貨建て料金は見積もり時の為替レートを基準としており、船積み時のレートにより変動します。', en: 'Charges quoted in foreign currencies are based on the exchange rate at the time of quotation and are subject to change according to the rate at the time of shipment.' },
    { label: '⛽ 燃油サーチャージ', text: '燃油サーチャージ（BAF/FAF）は市況により変動します。適用時点のレートを別途申し受けます。', en: 'Fuel surcharges (BAF/FAF) fluctuate with market conditions. The rate applicable at the time of shipment will be charged separately.' },
    { label: '🚢 スペース確保',     text: '船腹・航空スペースの確保は保証できません。手配状況により変更となる場合があります。', en: 'Vessel and air cargo space cannot be guaranteed. Arrangements are subject to change depending on availability.' },
    { label: '📦 重量・容積',      text: '運賃はW/Mの高い方を適用します（海上：1CBM＝1,000kg、航空：1CBM＝167kg）。', en: 'Freight is charged on a weight or measurement (W/M) basis, whichever is greater (Ocean: 1 CBM = 1,000 kg; Air: 1 CBM = 167 kg).' },
    { label: '🛃 通関費用',        text: '通関費用・関税・消費税等は本見積もりに含まれておりません。', en: 'Customs clearance fees, duties, consumption tax, etc. are not included in this quotation.' },
    { label: '🛡️ 貨物保険',       text: '貨物保険料は含まれておりません。付保をご希望の場合は別途ご相談ください。', en: 'Cargo insurance is not included. Please contact us separately if you wish to arrange coverage.' },
    { label: '⚓ 港湾混雑',        text: '港湾混雑・ストライキ・天災等による遅延・追加費用は含まれておりません。', en: 'Delays and additional costs caused by port congestion, strikes, natural disasters, etc. are not included.' },
    { label: '🌀 遅延の免責',      text: '天候不良・時化（しけ）・港湾混雑・ストライキ・天災等、当社の責に帰さない事由による輸送の遅延・スケジュール変更・不着については、当社は責任を負いかねます。', en: 'We shall not be held liable for any delay, schedule change or non-delivery caused by reasons beyond our control, such as bad weather, rough seas, port congestion, strikes or natural disasters.' },
    { label: '☣️ 危険品',         text: '危険品・温度管理貨物・特殊貨物については別途ご相談ください。条件が異なります。', en: 'Please consult us separately for dangerous goods, temperature-controlled cargo, and special cargo, as different conditions apply.' },
    { label: '🔄 条件変更',        text: '貨物の内容・数量・仕向地等に変更が生じた場合は再見積となります。', en: 'A re-quotation will be required if there are any changes to the cargo description, quantity, destination, etc.' },
    { label: '📋 書類締切',        text: 'B/L・AWB等の書類提出締め切りは船会社・航空会社の指定期日に従います。遅延の場合は追加費用が発生します。', en: 'The deadline for submitting documents such as B/L and AWB follows the date specified by the carrier or airline. Additional charges will apply for late submission.' },
    { label: '🏦 支払条件',        text: '支払いは請求書発行後30日以内とします。期日を超過した場合、法定利率（民法所定）による遅延損害金が発生します。（※社内標準条件に書き換えてからご使用ください）', en: 'Payment is due within 30 days after the invoice is issued. If payment is overdue, delay damages will accrue at the statutory interest rate under the Japanese Civil Code. (Note: Please replace with our standard terms before use.)' },
    { label: '💵 PREPAID限定',     text: 'お見積りはPREPAID限定の料金です。', en: 'This quotation applies to PREPAID freight only.' },
    { label: '📐 単価見積もり',     text: '単価見積もりとなります。', en: 'This is a unit-rate quotation.' },
    { label: '⚖️ 標準取引条件(JIFFA)', text: '本見積書に定めのない条件については、\n一般社団法人 国際フレイトフォワーダーズ協会が策定した\n「標準取引条件(2020)」によるものとします。\n見積り後ご下命頂き契約を交わす場合も、同様です。\n■標準取引条件(2020)全文\nhttps://www.jiffa.or.jp/documents/standard.html\n■弊社運送書類の約款\nhttps://www.jctyo.co.jp/company_info.html', en: 'Terms and conditions not specified in this quotation shall be governed by the "Standard Trading Conditions (2020)"\nestablished by the Japan International Freight Forwarders Association (JIFFA).\nThe same shall apply when a contract is concluded following this quotation.\n■ Standard Trading Conditions (2020) - full text\nhttps://www.jiffa.or.jp/documents/standard.html\n■ Terms and conditions of our transport documents\nhttps://www.jctyo.co.jp/company_info.html' },
  ];

  // 英語出力用：リマーク本文に含まれる定型文（PRESETS の日本語）を英文へ置換する。
  // 定型文の文言をそのまま使っている部分だけが対象で、書き換えた文・自由記述は日本語のまま残る。
  // 長い定型文（複数行）から先に置換する
  function translateRemarkToEn(text) {
    let out = String(text == null ? '' : text);
    PRESETS.concat(_allBuiltinCargoRemarks(), (typeof _sharedRemarkPresets !== 'undefined' ? _sharedRemarkPresets : []), getUserRemarkPresets(), getUserCargoRemarks())
      .filter(p => p && p.en && p.text).sort((a, b) => b.text.length - a.text.length)
      .forEach(p => { if (out.includes(p.text)) out = out.split(p.text).join(p.en); });
    return out;
  }
  window.translateRemarkToEn = translateRemarkToEn;

  // ----- 区切り線 -----
  // 条件文のブロックを視覚的に分けるための水平線。プリセット文と違い
  // 「同じものを何度でも・好きな位置に入れる」使い方をするので、
  // トグル（押すと消える）ではなくカーソル位置への挿入にしている。
  const REMARK_DIVIDERS = [
    { label: '＝ 二重線', text: '＝'.repeat(24), title: '全角の二重線を挿入（見出しの区切りに）' },
    { label: '─ 実線',   text: '─'.repeat(24), title: '全角の実線を挿入' },
    { label: '- 点線',   text: '-'.repeat(48), title: '半角ハイフンの線を挿入' },
  ];

  // 区切り線をカーソル位置へ挿入する（必ず 1 行として入るよう前後の改行を補う）
  function insertRemarkDivider(text) {
    const ta = document.getElementById('remarkTextarea');
    if (!ta) return;
    const start = (ta.selectionStart != null) ? ta.selectionStart : ta.value.length;
    const end   = (ta.selectionEnd   != null) ? ta.selectionEnd   : start;
    const before = ta.value.slice(0, start);
    const after  = ta.value.slice(end);
    const lead  = (!before || before.endsWith('\n')) ? '' : '\n';
    const trail = (!after  || after.startsWith('\n')) ? '' : '\n';
    ta.value = before + lead + text + trail + after;
    const pos = (before + lead + text).length;
    ta.focus();
    try { ta.setSelectionRange(pos, pos); } catch (e) {}
    _remarkChanged(ta);
  }
  window.insertRemarkDivider = insertRemarkDivider;

  // リマーク本文を JS から書き換えたときの共通後処理。
  // value への代入では input が発火しないため、自動保存・操作履歴に乗らない。
  function _remarkChanged(ta) {
    updateRemarkChar();
    if (ta) ta.dispatchEvent(new Event('input', { bubbles: true }));
  }


  // ----- ユーザー定義プリセット（localStorage） -----
  const USER_REMARK_PRESETS_KEY = 'quoteRemarkUserPresets_v1';
  function getUserRemarkPresets() {
    try { return JSON.parse(localStorage.getItem(USER_REMARK_PRESETS_KEY) || '[]'); }
    catch(e) { return []; }
  }
  function saveUserRemarkPresets(arr) {
    localStorage.setItem(USER_REMARK_PRESETS_KEY, JSON.stringify(arr));
  }

  // ----- 品物別リマーク（貨物種別） -----
  // 全体リマーク欄の「📦 品物別リマーク」プルダウンで区分を選ぶと、その区分のリマークボタンだけが出る
  // （常にすべてを並べると画面が煩雑になるため、必要なときだけ選んで表示する）。
  //  ・標準の区分（下の CARGO_TYPE_DEFS）：自動車／医療機器・健康効果。builtin は標準で付く定型文
  //  ・ユーザーが「＋ 区分を追加」で作る区分（個人・localStorage）
  //  ・各区分のリマークは、チーム共有（Supabase remark_presets.cargo_type）／個人（localStorage）／標準 の3種
  //  ・選択中の区分は案件ごとに保存（#remarkCargoSel）。未選択のとき、品名が keywords に一致すれば自動で選ぶ
  const CARGO_TYPE_DEFS = [
    // 🚗 自動車：品名の言い方（CAR／USED CAR／VEHICLE／中古車…）・HS コード（87.02〜87.04）で自動で選ぶ。部品・タイヤ・模型は当てない。
    // 標準の文は「輸出」のときのもの（remark-suggest.js BUILTIN_COND で輸出・モード・国の条件を付け、合う見積では 🎯 おすすめに出る）。
    // 根拠：JETRO「中古車輸出の際の必要書類と手続き」・各運輸支局（輸出抹消仮登録）・NYK RoRo 受入基準・IMDG コード 42-24（UN3166／UN3556）・
    //       経済産業省（対ロシア輸出禁止 2022-04 ぜいたく品／2023-08-09 1,900cc 超・HV・EV）・豪 DAFF／NZ MPI（BMSB 季節措置）
    { key: '自動車', label: '🚗 自動車',
      keywords: ['自動車', '中古車', '新車', '乗用車', '車両', '軽自動車', '普通車', '完成車', 'トラック', 'ミニバン', 'ワゴン車', 'ピックアップ', 'ユーズドカー', 'ハイブリッド車', '電気自動車'],
      words: ['CAR', 'CARS', 'VEHICLE', 'VEHICLES', 'AUTOMOBILE', 'AUTOMOBILES', 'SEDAN', 'SUV', 'TRUCK', 'TRUCKS', 'PICKUP', 'PICK UP', 'MINIVAN', 'HATCHBACK', 'MOTORCAR', 'MOTOR CAR'],
      exclude: ['部品', 'パーツ', '用品', 'タイヤ', 'ホイール', '模型', 'ミニカー', '玩具', 'おもちゃ', 'カーナビ', 'チャイルドシート',
                'PARTS', 'PART', 'SPARE PARTS', 'SPARES', 'TIRE', 'TIRES', 'TYRE', 'TYRES', 'WHEEL', 'WHEELS', 'ACCESSORY', 'ACCESSORIES', 'TOY', 'TOYS', 'MINIATURE', 'CAR SEAT', 'CAR SEATS'],
      hs: ['8702', '8703', '8704'],
      builtin: [
        { label: '🚗 中古車の輸出通関（輸出抹消）',
          text: '【中古車の輸出通関について】\n・登録済みの自動車を輸出する場合、輸出通関には「輸出抹消仮登録証明書」（軽自動車・一時抹消済みの車両は「輸出予定届出証明書」）が必要です。運輸支局（軽自動車は軽自動車検査協会）で、輸出予定日の6ヶ月前から手続きできます。\n・証明書に記載の輸出予定日を過ぎた場合、証明書の返納・再手続きが必要となります。船積みの延期・変更が見込まれる場合は、お早めにご連絡ください。\n・インボイス・証明書の車台番号・年式等が一致しない場合、通関・船積みが遅れることがあります。\n・輸出後に必要となる手続き（自動車リサイクル料金の預託金の取戻し等）は、所有者様・輸出者様にてお願いいたします（当社での代行をご希望の場合は別途お見積りいたします）。',
          en: '[Export customs clearance of used vehicles]\n- For the export of a registered vehicle, an "Export Certificate (Provisional Export Deregistration Certificate)" is required for export customs clearance (for kei cars and vehicles already temporarily deregistered, an "Export Notification Certificate"). It can be obtained at the District Transport Bureau (Light Motor Vehicle Inspection Organization for kei cars) up to 6 months before the scheduled export date.\n- If the scheduled export date stated on the certificate has passed, the certificate must be returned and the procedure redone. Please inform us as early as possible if the shipment may be postponed or changed.\n- If the chassis number, model year, etc. on the invoice and the certificate do not match, customs clearance and loading may be delayed.\n- Procedures required after export (such as refund of the automobile recycling deposit) shall be handled by the owner/exporter (if you would like us to handle them, we will quote separately).' },
        { label: '🚢 RoRo 船積みの条件（車両）',
          text: '【RoRo（自動車専用船）での船積み条件】\n・車両は自走できる状態でご搬入ください。自走できない車両は、別途費用（フォークリフト・レッカー等）がかかる場合や、船会社にお引受けいただけない場合があります。\n・車内・荷台への私物・家財・積荷の積載はできません。見つかった場合、搬入・船積みをお断りされることがあります。\n・燃料は必要最小限（目安：4分の1以下）としてください。燃料・オイル漏れのある車両はお引受けできません。\n・鍵（スペアキー、荷台・工具箱等の鍵を含む）は車両とともにお預けください。\n・搬入時の車両の状態は、ターミナルでの検査記録（ダメージチェック）を基準とします。\n・受入れの条件は、船会社・ターミナルにより異なります。',
          en: '[Loading conditions for RoRo (car carrier) shipment]\n- Vehicles must be delivered in a self-propelled (drivable) condition. Non-runners may incur additional charges (forklift, towing, etc.) or may not be accepted by the carrier.\n- Personal effects, household goods or cargo must not be loaded inside the vehicle or on its cargo bed. If found, receiving or loading may be refused.\n- Fuel must be kept to a minimum (approx. 1/4 tank or less). Vehicles with fuel or oil leaks cannot be accepted.\n- All keys (including spare keys and keys for cargo beds, tool boxes, etc.) must be handed over with the vehicle.\n- The condition of the vehicle on receipt shall be as recorded in the terminal inspection (damage check).\n- Acceptance conditions vary by carrier and terminal.' },
        { label: '📦 自動車のコンテナ積み',
          text: '【自動車のコンテナ積みについて】\n・コンテナに積む自動車は、国際海上危険物規程（IMDG コード）により危険物（クラス9・UN3166 等）として扱われ、危険品の申告・船会社の事前承認・追加費用が必要となる場合があります。燃料タンクを空にし、バッテリーの短絡を防ぐ等の条件を満たす場合は、危険物の扱いから外れることがあります（判断は船会社の基準によります）。\n・リチウムイオン電池で走る電気自動車は、2026年1月から UN3556 として扱われます。ハイブリッド車・電気自動車は、事前にご相談ください。\n・車両はコンテナ内で固縛（ラッシング）して積み付けます。固縛の作業・資材の費用は、お見積りに含まれていない場合は別途申し受けます。\n・部品・付属品を一緒に積む場合は、すべてインボイス・パッキングリストにご記載ください。',
          en: '[Shipping vehicles in containers]\n- Under the IMDG Code, vehicles loaded in containers may be classified as dangerous goods (Class 9, UN3166, etc.), requiring a dangerous goods declaration, the carrier\'s prior approval and additional charges. If conditions such as an empty fuel tank and batteries protected against short circuit are met, the vehicle may be excepted (subject to the carrier\'s rules).\n- Electric vehicles powered by lithium-ion batteries are classified as UN3556 from January 2026. Please consult us in advance for hybrid and electric vehicles.\n- Vehicles will be lashed and secured inside the container. Lashing labour and materials will be charged separately if not included in this quotation.\n- If parts or accessories are loaded together, please list all of them on the invoice and packing list.' },
        { label: '🌏 仕向国の輸入規制・船積前検査',
          text: '【仕向国の輸入規制について】\n・中古車は、仕向国により年式（初度登録からの年数）・ハンドル位置・排出ガス基準等の輸入規制があり、船積前検査（例：JEVIC 等の検査機関による検査）や証明書を求められる場合があります。\n・規制・検査の要否は、事前に荷受人様・現地の通関業者様へご確認ください。検査・証明書の費用は、お見積りに含まれていない場合は別途となります。\n・規制に合わない車両は仕向地で輸入できず、積み戻し・保管料等の費用が発生することがあります。これらの費用は荷主様のご負担となります。\n・当社は、仕向国の輸入規制への適合を判断・保証するものではありません。',
          en: '[Import regulations of the destination country]\n- Used vehicles may be subject to import restrictions in the destination country, such as age limits (years since first registration), steering position and emission standards, and a pre-shipment inspection (e.g. by an inspection body such as JEVIC) or certificates may be required.\n- Please confirm the applicable regulations and inspection requirements with the consignee or a local customs broker in advance. Inspection and certificate costs will be charged separately if not included in this quotation.\n- Vehicles that do not meet the regulations may be refused import at destination, and return shipment, storage and other costs may arise. Such costs shall be borne by the shipper.\n- We do not determine or guarantee compliance with the import regulations of the destination country.' },
        { label: '🐛 豪州・NZ 向け（BMSB 対策）',
          text: '【オーストラリア・ニュージーランド向けの BMSB（クサギカメムシ）対策について】\n・毎年9月から翌年4月ごろの対象期間に船積み・到着する自動車は、出発前または到着時に燻蒸・熱処理等の処理が必要となる場合があります（日本の扱い・対象期間は年により変わります）。\n・処理・証明書の費用、到着時の検査・処理・保管に伴う費用は、お見積りに含まれていない場合は別途となります。\n・車両は、土・泥・植物片等が付着していないよう洗浄してからご搬入ください。付着がある場合、到着地で洗浄・検査の費用がかかることがあります。',
          en: '[BMSB (brown marmorated stink bug) measures for Australia and New Zealand]\n- Vehicles shipped or arriving during the risk season (approx. September to April) may require fumigation, heat treatment or other treatment before departure or on arrival (the treatment of Japan and the season period may change each year).\n- Treatment and certificate costs, and costs for inspection, treatment and storage on arrival, will be charged separately if not included in this quotation.\n- Please clean the vehicle so that it is free of soil, mud and plant material before delivery. Contamination may result in cleaning and inspection charges at destination.' },
        { label: '🇷🇺 ロシア向け（輸出禁止の車両）',
          text: '【ロシア向けの自動車の輸出について】\n・外為法（輸出貿易管理令）により、ロシア向けには、排気量1,900cc を超える自動車、ハイブリッド車・プラグインハイブリッド車・電気自動車、1台あたりの価格が600万円を超える乗用車等の輸出が禁止されています。\n・第三国を経由して最終的にロシアへ向かう場合も対象です。対象となるかのご確認は、荷主様にてお願いいたします。\n・規制の対象となる車両の船積みは、お引受けできません。',
          en: '[Export of vehicles to Russia]\n- Under the Foreign Exchange and Foreign Trade Act (Export Trade Control Order), the export to Russia of vehicles with an engine displacement exceeding 1,900cc, hybrid, plug-in hybrid and electric vehicles, and passenger cars priced over JPY 6 million per unit, among others, is prohibited.\n- This also applies where the final destination is Russia via a third country. The shipper is responsible for confirming whether the vehicle is subject to the restrictions.\n- We cannot accept the shipment of vehicles subject to these restrictions.' },
        { label: '🚗 車両の状態（免責）',
          text: '【車両の状態について】\n・中古車の既存の傷・へこみ・故障、および輸送中の自然な消耗（バッテリー上がり・汚れ等）について、当社は責任を負いかねます。\n・輸送中の事故に備え、貨物海上保険のご付保をおすすめいたします。',
          en: '[Condition of the vehicle]\n- We shall not be liable for pre-existing scratches, dents or mechanical defects of used vehicles, or for natural wear during transit (such as battery discharge or dirt).\n- We recommend arranging marine cargo insurance to cover accidents during transit.' },
      ] },
    { key: '医療機器・健康効果', label: '💊 医療機器・健康効果',
      keywords: ['医療機器', '健康器具', '治療器', 'マッサージ', 'サプリ', '化粧品', '医薬', '美容機器', '低周波'],
      builtin: [
        { label: '💊 薬機法（輸入時の注意）',
          text: '【薬機法に関するご注意】\n医療機器・医薬品・医薬部外品・化粧品、および健康効果・治療効果等を標榜する商品（健康器具・マッサージ器・サプリメント類等を含む）を日本へ輸入する場合、「医薬品、医療機器等の品質、有効性及び安全性の確保等に関する法律（薬機法）」の規制対象となることがあります。\n・商品の形状・成分・表示や広告上の効能効果の標榜内容により、医療機器等に該当すると判断される場合があります。該当の可否は、輸入前に所管の地方厚生局等へご確認ください。\n・事業として輸入する場合、製造販売業の許可、製品の承認・認証・届出、外国製造業者の登録等が必要となることがあり、通関時に関係書類の提示を求められます。\n・必要な許認可・書類が整わない貨物は、輸入が認められず、積み戻し・廃棄となる場合があります。これに伴う保管料・デマレージ・ディテンション等の追加費用は、荷主様のご負担となります。\n・当社は、薬機法上の該当性・適法性について判断・保証を行うものではありません。',
          en: '[Notice regarding the Pharmaceuticals and Medical Devices Act (PMD Act)]\nImporting medical devices, pharmaceuticals, quasi-drugs, cosmetics, or products that claim health or therapeutic benefits (including health appliances, massagers and supplements) into Japan may be subject to the Act on Securing Quality, Efficacy and Safety of Products including Pharmaceuticals and Medical Devices (PMD Act).\n- Depending on the product\'s form, ingredients, labeling and the efficacy claims made in labeling or advertising, it may be classified as a medical device or similar product. Please confirm with the competent Regional Bureau of Health and Welfare before importing.\n- When importing for business purposes, a marketing business license, product approval/certification/notification, and registration of the foreign manufacturer may be required, and related documents may be requested at customs clearance.\n- Cargo for which the required licenses or documents are not in place may be refused import and be re-shipped or destroyed. Any resulting storage charges, demurrage, detention and other additional costs will be borne by the shipper.\n- We do not determine or guarantee whether a product falls under, or complies with, the PMD Act.' },
      ] },
  ];
  const USER_CARGO_TYPES_KEY   = 'quoteCargoTypesUser_v1';     // [{ key, label }]
  const USER_CARGO_REMARKS_KEY = 'quoteCargoRemarksUser_v1';   // [{ type, label, text }]
  function _lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { return []; } }
  function getUserCargoTypes() { return _lsGet(USER_CARGO_TYPES_KEY).filter(t => t && t.key); }
  function getUserCargoRemarks() { return _lsGet(USER_CARGO_REMARKS_KEY).filter(r => r && r.type && r.text); }
  function getAllCargoTypes() {
    const keys = new Set(CARGO_TYPE_DEFS.map(d => d.key));
    const user = getUserCargoTypes().filter(t => !keys.has(t.key)).map(t => ({ key: t.key, label: '📦 ' + t.label, keywords: [], _user: true }));
    return [...CARGO_TYPE_DEFS, ...user];
  }
  function _allBuiltinCargoRemarks() { return CARGO_TYPE_DEFS.flatMap(d => d.builtin || []); }
  // 品名（と HS コード）が区分に当たるか。keywords＝日本語の部分一致／words＝英語の単語（CAR は CARGO・CARTON に当てない）／
  // exclude＝含まれていたら当てない（自動車部品・CAR PARTS など）／hs＝HS コードの頭（8703 など）
  function _wordRe(w) { return new RegExp('(^|[^A-Z0-9])' + String(w).toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s\\-_]*') + '($|[^A-Z0-9])'); }
  function cargoTypeHit(def, text, hs) {
    if (!def) return false;
    const t = String(text || '').normalize('NFKC').trim(), up = t.toUpperCase();
    const h = String(hs || '').normalize('NFKC').replace(/[^0-9]/g, '');
    if (t && (def.exclude || []).some(x => /^[A-Za-z]/.test(x) ? _wordRe(x).test(up) : t.includes(x))) return false;
    if (t && (def.keywords || []).some(kw => kw && t.includes(kw))) return true;
    if (t && (def.words || []).some(w => w && _wordRe(w).test(up))) return true;
    if (h && (def.hs || []).some(x => h.startsWith(x))) return true;
    return false;
  }
  window.cargoTypeHit = cargoTypeHit;
  function _cargoTypeMatches(def) {
    return cargoTypeHit(def, document.getElementById('cond-cargo')?.value || '', document.getElementById('cond-hs')?.value || '');
  }
  function _selectedCargoType() { return document.getElementById('remarkCargoSel')?.value || ''; }
  // 区分に属するリマーク（標準＋チーム共有＋個人）
  function getCargoTypeItems(key) {
    const def = getAllCargoTypes().find(d => d.key === key);
    if (!def) return [];
    return [
      ...(def.builtin || []).map(p => ({ ...p, _cargoType: true, _builtin: true })),
      ..._sharedRemarkPresets.filter(p => p.cargo_type === key).map(p => ({ ...p, _cargoType: true })),
      ...getUserCargoRemarks().filter(r => r.type === key).map(r => ({ label: r.label, text: r.text, _cargoType: true, _cargoLocal: true, _cargoKey: key })),
    ];
  }
  // プルダウンの選択肢を作り直す（選択値は保つ）
  function fillCargoTypeSelect() {
    const sel = document.getElementById('remarkCargoSel');
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML = '<option value="">（区分を選ぶと、その品物のリマークを表示）</option>' +
      getAllCargoTypes().map(d => `<option value="${escapeHtml(d.key)}">${escapeHtml(d.label)}</option>`).join('') +
      '<option value="__add__">＋ 区分を追加…</option>';
    sel.value = getAllCargoTypes().some(d => d.key === cur) ? cur : '';
    const del = document.getElementById('remarkCargoDel');
    if (del) del.hidden = !getUserCargoTypes().some(t => t.key === sel.value);
  }
  function onRemarkCargoSelChange(sel) {
    if (sel.value === '__add__') {
      const name = (prompt('品物の区分名を入力してください（例：食品、化学品、リチウム電池）') || '').trim();
      sel.value = '';
      if (name) {
        const all = getAllCargoTypes();
        if (!all.some(d => d.key === name)) {
          const arr = getUserCargoTypes(); arr.push({ key: name, label: name });
          localStorage.setItem(USER_CARGO_TYPES_KEY, JSON.stringify(arr));
        }
        fillCargoTypeSelect();
        sel.value = name;
      } else { fillCargoTypeSelect(); }
    }
    const del = document.getElementById('remarkCargoDel');
    if (del) del.hidden = !getUserCargoTypes().some(t => t.key === sel.value);
    renderRemarkPresets();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  }
  function deleteRemarkCargoType() {
    const key = _selectedCargoType();
    const t = getUserCargoTypes().find(x => x.key === key);
    if (!t) return;
    if (!confirm(`区分「${t.label}」と、その個人リマークを削除しますか？（チーム共有のリマークは残ります）`)) return;
    localStorage.setItem(USER_CARGO_TYPES_KEY, JSON.stringify(getUserCargoTypes().filter(x => x.key !== key)));
    localStorage.setItem(USER_CARGO_REMARKS_KEY, JSON.stringify(getUserCargoRemarks().filter(r => r.type !== key)));
    const sel = document.getElementById('remarkCargoSel'); if (sel) sel.value = '';
    fillCargoTypeSelect(); renderRemarkPresets();
    if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    quoteShowToast(`🗑️ 区分「${t.label}」を削除しました`, 'info');
  }
  function deleteUserCargoRemark(type, label) {
    if (!confirm(`「${label}」を削除しますか？`)) return;
    localStorage.setItem(USER_CARGO_REMARKS_KEY, JSON.stringify(getUserCargoRemarks().filter(r => !(r.type === type && r.label === label))));
    renderRemarkPresets();
    quoteShowToast(`🗑️ 「${label}」を削除しました`, 'info');
  }
  window.onRemarkCargoSelChange = onRemarkCargoSelChange;
  window.deleteRemarkCargoType = deleteRemarkCargoType;
  window.fillCargoTypeSelect = fillCargoTypeSelect;

  // ----- プリセット確認（検証）記録（bookmark_verifications と同じ考え方） -----
  let _remarkVerif   = {};   // { preset_id: [{ checked_by, checked_at }] }
  let _remarkProfile = {};   // { email: display_name }
  let _remarkMyEmail = '';

  function _remarkNameFor(email) {
    if (!email) return '不明';
    return _remarkProfile[email] || email.split('@')[0];
  }
  function _remarkVfmtDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return isNaN(d) ? '' : d.toLocaleDateString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit' });
  }

  // ----- 共有プリセット（Supabase） -----
  let _sharedRemarkPresets = []; // { id, label, text, use_count, created_by, created_at, cargo_type }

  // cargo_type 列がまだ作成されていない環境（docs/sql/remark-presets-cargo-verify.sql
  // 未実行）でも、既存の共有プリセット機能自体は壊さずに動くようフォールバックする
  let _rpCondCols = null;   // conditions／en 列があるか（docs/sql/remark-presets-conditions.sql 実行済みか）。null＝未判定
  window.rpCondColsReady = () => _rpCondCols === true;
  window.rpCondColsState = () => _rpCondCols;   // true＝列あり／false＝SQL 未実行／null＝まだ読んでいない
  async function _fetchRemarkPresets(c) {
    let { data, error } = await c.from('remark_presets')
      .select('id, label, text, use_count, created_by, created_at, cargo_type, conditions, en')
      .order('use_count', { ascending: false });
    _rpCondCols = !error;
    if (error && /conditions|\ben\b|column/i.test(error.message || '')) {
      ({ data, error } = await c.from('remark_presets')
        .select('id, label, text, use_count, created_by, created_at, cargo_type')
        .order('use_count', { ascending: false }));
    }
    if (error && /cargo_type/i.test(error.message || '')) {
      ({ data, error } = await c.from('remark_presets')
        .select('id, label, text, use_count, created_by, created_at')
        .order('use_count', { ascending: false }));
    }
    return { data, error };
  }

  async function loadSharedRemarkPresets() {
    const c = window.quoteCloudClient && window.quoteCloudClient();
    if (!c) return;
    const user = window.quoteCloudUser && window.quoteCloudUser();
    _remarkMyEmail = (user && user.email) || '';
    const [pRes, vRes, profRes] = await Promise.all([
      _fetchRemarkPresets(c),
      c.from('remark_preset_verifications').select('preset_id, checked_by, checked_at'),
      c.from('user_profiles').select('email, display_name'),
    ]);
    if (!pRes.error && pRes.data) _sharedRemarkPresets = pRes.data;
    _remarkVerif = {};
    if (!vRes.error) (vRes.data || []).forEach(v => { (_remarkVerif[v.preset_id] = _remarkVerif[v.preset_id] || []).push(v); });
    _remarkProfile = {};
    if (!profRes.error) (profRes.data || []).forEach(p => { if (p.display_name) _remarkProfile[p.email] = p.display_name; });
    renderRemarkPresets();
  }

  // プリセット確認バッジのクリック：自分の「確認済み」を追加 / 取消する
  async function remarkToggleVerify(id) {
    const c = window.quoteCloudClient && window.quoteCloudClient();
    if (!c) return;
    if (!_remarkMyEmail) { quoteShowToast('⚠️ 確認の記録にはログインが必要です', 'warn'); return; }
    const list = _remarkVerif[id] || [];
    const mineIdx = list.findIndex(v => v.checked_by === _remarkMyEmail);
    if (mineIdx >= 0) {
      const { error } = await c.from('remark_preset_verifications')
        .delete().eq('preset_id', id).eq('checked_by', _remarkMyEmail);
      if (error) { quoteShowToast('⚠️ 取消に失敗：' + error.message, 'warn', 6000); return; }
      list.splice(mineIdx, 1);
      _remarkVerif[id] = list;
      quoteShowToast('確認を取り消しました', 'info', 2000);
    } else {
      const { data, error } = await c.from('remark_preset_verifications')
        .insert({ preset_id: id, checked_by: _remarkMyEmail }).select();
      if (error) {
        const m = error.message || '不明なエラー';
        const msg = /does not exist/i.test(m) && /relation|table/i.test(m)
          ? '⚠️ 確認テーブル未作成です（docs/sql/remark-presets-cargo-verify.sql を実行してください）'
          : '⚠️ 記録に失敗：' + m;
        quoteShowToast(msg, 'warn', 8000);
        return;
      }
      list.push((data && data[0]) || { preset_id: id, checked_by: _remarkMyEmail, checked_at: new Date().toISOString() });
      _remarkVerif[id] = list;
      quoteShowToast('✅ 「確認済み」に記録しました', 'success', 2500);
    }
    renderRemarkPresets();
  }

  // 確認バッジ（✓＋確認人数）。クリックで自分の確認を追加/取消、ホバーで確認者一覧
  function _remarkVerifyBadge(id) {
    const vlist  = _remarkVerif[id] || [];
    const vcount = vlist.length;
    const mine   = vlist.some(v => v.checked_by === _remarkMyEmail);
    const span = document.createElement('span');
    span.className = 'preset-verify' + (vcount === 0 ? ' preset-verify-0' : (vcount >= 2 ? ' preset-verify-2' : ' preset-verify-1')) + (mine ? ' preset-verify-mine' : '');
    span.textContent = '✓' + (vcount || '');
    span.title = vcount
      ? vlist.map(v => `✓ ${_remarkNameFor(v.checked_by)}（${_remarkVfmtDate(v.checked_at)}）`).join('\n')
        + '\n\n' + (mine ? 'クリックで自分の確認を取消' : 'クリックで「確認済み」に追加')
      : 'まだ確認されていません\nクリックで「確認済み」にできます';
    span.onclick = (e) => { e.stopPropagation(); remarkToggleVerify(id); };
    return span;
  }

  // ----- プリセット追加モーダル（共有／貨物種別／個人 共通） -----
  // ラベル名・本文をそれぞれ別々の prompt() で聞いていたのを、1つのフォームに
  // まとめた（bmAddModal と同じ .bm-modal-* / .bm-form-* を流用）。
  // _rpModalScope: 'shared' | 'user' | { cargoType, cargoLabel }
  let _rpModalScope = null;
  // 直すとき：{ kind:'shared'|'user'|'cargoLocal', id, label, type }（null＝新しく足す）
  let _rmpEdit = null;

  // scope: 'shared' | 'user' | 'any'（共有か個人かをその場で選ぶ）| { cargoType, cargoLabel }
  // opts: { label, text, cond, en, edit }
  function _openRemarkPresetModal(scope, title, labelPlaceholder, opts) {
    opts = opts || {};
    _rpModalScope = scope;
    _rmpEdit = opts.edit || null;
    const titleEl = document.getElementById('rpModalTitle');
    if (titleEl) titleEl.textContent = title;
    const labelEl = document.getElementById('rpFormLabel');
    const textEl  = document.getElementById('rpFormText');
    if (labelEl) { labelEl.value = opts.label || ''; labelEl.placeholder = labelPlaceholder || '例：📄 特別条件'; }
    // 保存先（共有／個人）の選択は、品物別リマークの追加と「選んだ文をプリセットにする」のときだけ出す。未ログインは個人固定
    const isCargo = !!(scope && typeof scope === 'object' && scope.cargoType);
    const choose = (isCargo || scope === 'any') && !_rmpEdit;
    const loggedIn = !!(window.quoteCloudUser && window.quoteCloudUser());
    const destRow = document.getElementById('rpDestRow');
    const personal = document.getElementById('rpFormPersonal');
    if (destRow) destRow.hidden = !choose;
    if (personal) { personal.checked = choose && !loggedIn; personal.disabled = !loggedIn; }
    if (textEl) textEl.value = opts.text || '';
    if (window.rsFormSet) window.rsFormSet(opts.cond || null, opts.en || '', { shared: !_rmpEdit ? scope !== 'user' : _rmpEdit.kind === 'shared' });
    document.getElementById('remarkPresetModal')?.classList.add('open');
    setTimeout(() => (opts.label ? textEl : labelEl)?.focus(), 50);
  }
  function closeRemarkPresetModal(ev) {
    if (ev && ev.target.id !== 'remarkPresetModal') return;
    document.getElementById('remarkPresetModal')?.classList.remove('open');
    _rmpEdit = null;
  }
  // 外から開く入口（remark-suggest.js の「選んだ文をプリセットにする」「候補からプリセットにする」）
  window.rpOpenWith = function (o) {
    o = o || {};
    _openRemarkPresetModal('any', '⭐ リマークをプリセットにする', '例：🇮🇳 インド向け書類', { label: o.label || '', text: o.text || '', cond: o.cond || null, en: o.en || '' });
  };
  // ✎：プリセットを直す（標準の定型文は直せない）
  function editRemarkPreset(p) {
    if (!p) return;
    let edit = null;
    if (p._user) edit = { kind: 'user', label: p.label };
    else if (p._cargoLocal) edit = { kind: 'cargoLocal', label: p.label, type: p._cargoKey };
    else if (p.id) edit = { kind: 'shared', id: p.id, label: p.label };
    if (!edit) return;
    const cond = p.cond || p.conditions || null;
    _openRemarkPresetModal(edit.kind === 'shared' ? 'shared' : 'user', '✎ プリセットを直す', '', { label: p.label, text: p.text, cond, en: p.en || '', edit });
  }
  window.editRemarkPreset = editRemarkPreset;

  const _isCondColErr = m => /conditions|column .*\ben\b|\ben\b.*column|schema cache/i.test(m || '');

  async function saveRemarkPresetModal() {
    const label = (document.getElementById('rpFormLabel')?.value || '').trim();
    const text  = (document.getElementById('rpFormText')?.value  || '').trim();
    if (!label) { quoteShowToast('⚠️ ラベル名を入力してください', 'warn'); return; }
    if (!text)  { quoteShowToast('⚠️ 本文を入力してください', 'warn'); return; }
    const scope = _rpModalScope;
    const ex = window.rsFormGet ? window.rsFormGet() : { cond: null, en: '' };
    const cond = ex.cond || null, en = (ex.en || '').trim();
    const done = (msg) => { renderRemarkPresets(); quoteShowToast(msg, 'success'); closeRemarkPresetModal(); };

    // ---- 直す ----
    if (_rmpEdit) {
      const e = _rmpEdit;
      if (e.kind === 'user') {
        const arr = getUserRemarkPresets();
        if (label !== e.label && arr.some(x => x.label === label)) { quoteShowToast('⚠️ 同名のラベルが既にあります', 'warn'); return; }
        const i = arr.findIndex(x => x.label === e.label); if (i < 0) { quoteShowToast('⚠️ 見つかりませんでした', 'warn'); return; }
        arr[i] = { ...arr[i], label, text, cond, en };
        saveUserRemarkPresets(arr); done(`✅ 「${label}」を直しました`); return;
      }
      if (e.kind === 'cargoLocal') {
        const arr = getUserCargoRemarks();
        const i = arr.findIndex(x => x.type === e.type && x.label === e.label); if (i < 0) { quoteShowToast('⚠️ 見つかりませんでした', 'warn'); return; }
        arr[i] = { ...arr[i], label, text, cond, en };
        localStorage.setItem(USER_CARGO_REMARKS_KEY, JSON.stringify(arr)); done(`✅ 「${label}」を直しました（個人）`); return;
      }
      const c = window.quoteCloudClient && window.quoteCloudClient();
      if (!c) { quoteShowToast('⚠️ ログインが必要です', 'warn'); return; }
      let { error } = await c.from('remark_presets').update({ label, text, conditions: cond, en: en || null }).eq('id', e.id);
      let warn = '';
      if (error && _isCondColErr(error.message)) {
        ({ error } = await c.from('remark_presets').update({ label, text }).eq('id', e.id));
        warn = '（おすすめの条件・英文は保存できませんでした：docs/sql/remark-presets-conditions.sql が未実行です）';
      }
      if (error) { quoteShowToast('⚠️ 保存に失敗しました：' + (error.message || ''), 'warn', 8000); return; }
      const p = _sharedRemarkPresets.find(x => x.id === e.id);
      if (p) Object.assign(p, { label, text }, warn ? {} : { conditions: cond, en: en || null });
      renderRemarkPresets();
      quoteShowToast(`✅ 「${label}」を直しました${warn}`, warn ? 'warn' : 'success', warn ? 9000 : 3000);
      closeRemarkPresetModal();
      return;
    }

    const personalChecked = !!document.getElementById('rpFormPersonal')?.checked;
    // 品物別リマーク：個人（この端末）に保存
    if (scope && typeof scope === 'object' && scope.cargoType && personalChecked) {
      const arr = getUserCargoRemarks();
      if (arr.some(r => r.type === scope.cargoType && r.label === label)) { quoteShowToast('⚠️ 同名のラベルが既にあります', 'warn'); return; }
      arr.push({ type: scope.cargoType, label, text, cond, en });
      localStorage.setItem(USER_CARGO_REMARKS_KEY, JSON.stringify(arr));
      done(`✅ 「${label}」を「${scope.cargoLabel}」に追加しました（個人）`);
      return;
    }

    if (scope === 'user' || (scope === 'any' && personalChecked)) {
      const arr = getUserRemarkPresets();
      if (arr.some(p => p.label === label)) { quoteShowToast('⚠️ 同名のラベルが既にあります', 'warn'); return; }
      arr.push({ label, text, cond, en });
      saveUserRemarkPresets(arr);
      done(`✅ 「${label}」を追加しました（個人）`);
      return;
    }

    const c = window.quoteCloudClient && window.quoteCloudClient();
    const user = window.quoteCloudUser && window.quoteCloudUser();
    if (!c || !user) { quoteShowToast('⚠️ ログインが必要です', 'warn'); return; }
    const cargoType = (scope && scope.cargoType) || null;
    const payload = { label, text, use_count: 0, created_by: user.email };
    if (cargoType) payload.cargo_type = cargoType;
    if (cond) payload.conditions = cond;
    if (en) payload.en = en;
    let { data, error } = await c.from('remark_presets').insert(payload).select().single();
    let warn = '';
    if (error && (cond || en) && _isCondColErr(error.message)) {
      delete payload.conditions; delete payload.en;
      ({ data, error } = await c.from('remark_presets').insert(payload).select().single());
      warn = '（おすすめの条件・英文は保存できませんでした：docs/sql/remark-presets-conditions.sql が未実行です）';
    }
    if (error) {
      const m = error.message || '不明なエラー';
      const msg = cargoType && /cargo_type/i.test(m)
        ? '⚠️ 貨物種別列が未作成です（docs/sql/remark-presets-cargo-verify.sql を実行してください）'
        : '⚠️ 追加に失敗しました：' + m;
      quoteShowToast(msg, 'warn', 8000);
      return;
    }
    _sharedRemarkPresets.push(data);
    renderRemarkPresets();
    quoteShowToast((cargoType
      ? `✅ 「${label}」を「${scope.cargoLabel}」の推奨リマークに追加しました`
      : `✅ 「${label}」を共有プリセットに追加しました`) + warn, warn ? 'warn' : 'success', warn ? 9000 : 3000);
    closeRemarkPresetModal();
  }

  // 貨物種別プリセットを共有に追加
  function addCargoTypeRemarkPreset(cargoType, cargoLabel) {
    // ログイン中は「チーム共有／個人」を選べる（既定は共有）。未ログインは個人（この端末のみ）に保存
    _openRemarkPresetModal({ cargoType, cargoLabel }, `${cargoLabel} のリマークを追加`, '例：🚗 危険物該当の可能性');
  }

  function addSharedRemarkPreset() {
    const user = window.quoteCloudUser && window.quoteCloudUser();
    if (!user) { quoteShowToast('⚠️ ログインが必要です', 'warn'); return; }
    _openRemarkPresetModal('shared', '☁️ 共有プリセットを追加', '例：📄 特別条件');
  }

  async function deleteSharedRemarkPreset(id, label) {
    if (!confirm(`「${label}」を削除しますか？`)) return;
    const c = window.quoteCloudClient && window.quoteCloudClient();
    if (!c) return;
    const { error } = await c.from('remark_presets').delete().eq('id', id);
    if (error) { quoteShowToast('⚠️ 削除に失敗しました：' + error.message, 'warn'); return; }
    _sharedRemarkPresets = _sharedRemarkPresets.filter(p => p.id !== id);
    renderRemarkPresets();
    quoteShowToast(`🗑️ 「${label}」を削除しました`, 'info');
  }

  async function _incrementSharedRemarkUseCount(id) {
    const c = window.quoteCloudClient && window.quoteCloudClient();
    if (!c) return;
    const p = _sharedRemarkPresets.find(x => x.id === id);
    if (!p) return;
    const newCount = (p.use_count || 0) + 1;
    const { error } = await c.from('remark_presets').update({ use_count: newCount }).eq('id', id);
    if (!error) {
      p.use_count = newCount;
      if (newCount >= 5) renderRemarkPresets(); // 昇格時に再描画
    }
  }

  // 全プリセット = 貨物種別（プルダウンで選択中の区分）+ 固定 + チーム人気（use_count>=5）
  //              + チーム共有 + 個人定義
  // 貨物種別プリセットは cargo_type 列を持つ行だけを対象にし、一般の
  // チーム人気／チーム共有からは除外する（専用タブにだけ出す）。
  function getAllRemarkPresets() {
    const general  = _sharedRemarkPresets.filter(p => !p.cargo_type);
    const promoted = general.filter(p => p.use_count >= 5).map(p => ({ ...p, _promoted: true, _shared: true }));
    const shared   = general.filter(p => p.use_count < 5).map(p => ({ ...p, _shared: true }));
    const cargoAll = getCargoTypeItems(_selectedCargoType());   // 「品物別リマーク」で選択中の区分のみ
    return [..._lastSug, ...cargoAll, ...PRESETS, ...promoted, ...shared, ...getUserRemarkPresets().map(p => ({ ...p, _user: true }))];
  }

  function initRemarks() {
    fillCargoTypeSelect();
    renderRemarkPresets();
    renderFixedRemarks();
    document.getElementById('remarkTextarea').addEventListener('input', updateRemarkChar);
    document.getElementById('remarkTextarea').addEventListener('paste', _onRemarkTextareaPaste);
    updateRemarkChar();
    renderRemarkImages();
    loadSharedRemarkPresets();
    // 品名（貨物種別の判定材料）が変わるたびに、貨物種別プリセットタブの
    // 表示・非表示を切り替える
    const cargoEl = document.getElementById('cond-cargo');
    // 区分が未選択のときだけ、品名（HS コード）に合う区分を自動で選ぶ（選び直した区分は上書きしない）
    const autoPick = () => {
      const sel = document.getElementById('remarkCargoSel');
      if (sel && !sel.value) {
        const hit = getAllCargoTypes().find(d => _cargoTypeMatches(d));
        if (hit) { sel.value = hit.key; const del = document.getElementById('remarkCargoDel'); if (del) del.hidden = !hit._user; renderRemarkPresets(); }
      }
    };
    if (cargoEl) { cargoEl.addEventListener('input', autoPick); cargoEl.addEventListener('change', autoPick); }
    const hsEl = document.getElementById('cond-hs');
    if (hsEl) { hsEl.addEventListener('input', autoPick); hsEl.addEventListener('change', autoPick); }
  }

  // 🎯 おすすめに出す候補（描画した時点の並びを保つ＝ボタンの番号と getAllRemarkPresets() の番号をそろえる）
  let _lastSug = [];
  // おすすめの判定に使う全プリセット（標準・品物別の標準・共有・個人・個人の品物別）。印（_shared など）は描画と同じ
  function _rsPool() {
    const out = [];
    PRESETS.forEach(p => out.push({ ...p, _std: true }));
    CARGO_TYPE_DEFS.forEach(d => (d.builtin || []).forEach(p => out.push({ ...p, _cargoType: true, _builtin: true, _cargoKey: d.key })));
    _sharedRemarkPresets.forEach(p => out.push(p.cargo_type ? { ...p, _cargoType: true, _cargoKey: p.cargo_type } : { ...p, _shared: true }));
    getUserRemarkPresets().forEach(p => out.push({ ...p, _user: true }));
    getUserCargoRemarks().forEach(r => out.push({ label: r.label, text: r.text, cond: r.cond, en: r.en, _cargoType: true, _cargoLocal: true, _cargoKey: r.type }));
    return out;
  }
  window.rsPresetPool = _rsPool;
  window.rsCargoTypes = () => getAllCargoTypes().map(d => ({ key: d.key, label: d.label, keywords: d.keywords || [], words: d.words || [], exclude: d.exclude || [], hs: d.hs || [] }));
  window.rsCargoNow = () => {   // いまの見積の品物の区分（選択中＋品名に合うもの）
    const keys = new Set(); const sel = _selectedCargoType(); if (sel) keys.add(sel);
    getAllCargoTypes().forEach(d => { if (_cargoTypeMatches(d)) keys.add(d.key); });
    return [...keys];
  };
  function renderRemarkPresets() {
    const wrap = document.getElementById('presetBtns');
    if (!wrap) return;
    wrap.innerHTML = '';
    try { _lastSug = window.rsSuggest ? window.rsSuggest(_rsPool()) : []; } catch (e) { _lastSug = []; }
    const all = getAllRemarkPresets();
    const isLoggedIn = !!(window.quoteCloudUser && window.quoteCloudUser());

    function addTierLabel(text) {
      const d = document.createElement('div');
      d.className = 'preset-tier-label';
      d.textContent = text;
      wrap.appendChild(d);
    }

    function makeBtn(p, idx) {
      const btn = document.createElement('button');
      let cls = 'preset-btn';
      if (p._cargoType) cls += ' preset-btn-cargo';
      else if (p._promoted) cls += ' preset-btn-promoted';
      else if (p._shared) cls += ' preset-btn-shared';
      else if (p._user) cls += ' preset-btn-user';
      btn.className = cls;
      btn.dataset.index = idx;
      btn.title = p.text;
      const lbl = document.createElement('span');
      lbl.textContent = p.label;
      btn.appendChild(lbl);
      if (p._cargoType && p.id && !p._builtin) btn.appendChild(_remarkVerifyBadge(p.id));
      if (window.rsHasCond && window.rsHasCond(p)) { const m = document.createElement('span'); m.className = 'preset-btn-cond'; m.textContent = '🎯'; m.title = 'おすすめの条件：' + (window.rsCondText ? window.rsCondText(p) : ''); btn.appendChild(m); }
      if ((p._user || p._cargoLocal || ((p._shared || p._cargoType) && p.id)) && !p._builtin) {
        const e = document.createElement('span');
        e.className = 'preset-btn-edit'; e.textContent = '✎';
        e.title = 'ラベル・本文・おすすめの条件・英文を直す';
        e.onclick = (ev) => { ev.stopPropagation(); editRemarkPreset(p); };
        btn.appendChild(e);
      }
      if (p._user) {
        const x = document.createElement('span');
        x.className = 'preset-btn-del'; x.textContent = '✕';
        x.title = 'このプリセットを削除';
        x.onclick = (e) => { e.stopPropagation(); deleteUserRemarkPreset(p.label); };
        btn.appendChild(x);
      } else if (p._cargoLocal) {
        const x = document.createElement('span');
        x.className = 'preset-btn-del'; x.textContent = '✕';
        x.title = 'このリマークを削除（個人）';
        const ck = p._cargoKey, cl = p.label;
        x.onclick = (e) => { e.stopPropagation(); deleteUserCargoRemark(ck, cl); };
        btn.appendChild(x);
      } else if (p._builtin) {
        // 標準の定型文は削除できない
      } else if (p._shared || p._cargoType) {
        const x = document.createElement('span');
        x.className = 'preset-btn-del'; x.textContent = '✕';
        x.title = 'このプリセットを削除';
        const pid = p.id, plabel = p.label;
        x.onclick = (e) => { e.stopPropagation(); deleteSharedRemarkPreset(pid, plabel); };
        btn.appendChild(x);
      }
      btn.onclick = () => togglePreset(idx, btn);
      return btn;
    }

    let idx = 0;

    // ⓪' 🎯 おすすめ（この見積の条件に合うもの・似た条件でよく使われるもの＝remark-suggest.js）
    const sug = _lastSug;
    if (sug.length) {
      addTierLabel('おすすめ（この見積の条件）');
      for (const p of sug) {
        const b = makeBtn(p, idx++); b.classList.add('preset-btn-suggest');
        b.querySelectorAll('.preset-btn-del, .preset-btn-edit').forEach(x => x.remove());   // 消す・直すは元の場所（共有・個人のタブ）で
        if (p._why) { const w = document.createElement('span'); w.className = 'preset-btn-why'; w.textContent = p._whyShort || ''; if (w.textContent) b.appendChild(w); b.title = p._why + '\n\n' + p.text; }
        wrap.appendChild(b);
      }
    }
    wrap.dataset.rsSig = window.rsSignature ? window.rsSignature() : '';

    // ⓪ 品物別リマーク（プルダウンで選んだ区分のぶんだけ表示）
    const selKey = _selectedCargoType();
    const selDef = getAllCargoTypes().find(d => d.key === selKey);
    if (selDef) {
      addTierLabel(selDef.label + '（品物別リマーク）');
      for (const p of getCargoTypeItems(selKey)) wrap.appendChild(makeBtn(p, idx++));
      const ab = document.createElement('button');
      ab.className = 'preset-btn preset-btn-add';
      ab.textContent = '＋ ' + selDef.label + 'に追加';
      ab.onclick = () => addCargoTypeRemarkPreset(selDef.key, selDef.label);
      wrap.appendChild(ab);
    }

    // ① 標準
    for (const p of PRESETS) wrap.appendChild(makeBtn(p, idx++));

    // ①' 区切り線（トグルではなくカーソル位置へ挿入）
    addTierLabel('区切り線');
    for (const d of REMARK_DIVIDERS) {
      const b = document.createElement('button');
      b.className = 'preset-btn preset-btn-divider';
      b.textContent = d.label;
      b.title = d.title + '\n（カーソル位置に挿入します。何度でも入れられます）';
      b.onclick = () => insertRemarkDivider(d.text);
      wrap.appendChild(b);
    }

    // ② チーム人気 ⭐（貨物種別プリセットは専用タブに出すため除外）
    const generalItems  = _sharedRemarkPresets.filter(p => !p.cargo_type);
    const promotedItems = generalItems.filter(p => p.use_count >= 5);
    if (promotedItems.length) {
      addTierLabel('チーム人気 ⭐');
      for (const p of promotedItems) wrap.appendChild(makeBtn({ ...p, _promoted: true, _shared: true }, idx++));
    }

    // ③ チーム共有 ☁️
    const sharedItems = generalItems.filter(p => p.use_count < 5);
    if (sharedItems.length || isLoggedIn) {
      addTierLabel('チーム共有 ☁️');
      for (const p of sharedItems) wrap.appendChild(makeBtn({ ...p, _shared: true }, idx++));
      if (isLoggedIn) {
        const ab = document.createElement('button');
        ab.className = 'preset-btn preset-btn-add';
        ab.textContent = '☁️ 共有に追加';
        ab.onclick = () => addSharedRemarkPreset();
        wrap.appendChild(ab);
      }
    }

    // ④ 個人
    addTierLabel('個人');
    for (const p of getUserRemarkPresets()) wrap.appendChild(makeBtn({ ...p, _user: true }, idx++));
    const pb = document.createElement('button');
    pb.className = 'preset-btn preset-btn-add';
    pb.textContent = '＋ 個人に追加';
    pb.onclick = () => addUserRemarkPreset();
    wrap.appendChild(pb);
    wrap.dataset.rendered = selKey;
    syncRemarkChips();
    if (typeof renderFixedRemarks === 'function') renderFixedRemarks();   // 共有プリセットの読込・追加削除に追随
  }

  function addUserRemarkPreset() {
    _openRemarkPresetModal('user', '個人プリセットを追加', '例：📄 特別条件');
  }

  function deleteUserRemarkPreset(label) {
    if (!confirm(`「${label}」を削除しますか？`)) return;
    const arr = getUserRemarkPresets().filter(p => p.label !== label);
    saveUserRemarkPresets(arr);
    renderRemarkPresets();
    quoteShowToast(`🗑️ 「${label}」を削除しました`, 'info');
  }

  function togglePreset(i, btn) {
    const ta = document.getElementById('remarkTextarea');
    const all = getAllRemarkPresets();
    const preset = all[i];
    const text = preset?.text;
    if (!text) return;
    if (btn.classList.contains('active')) {
      // 複数行の定型文（薬機法・JIFFA 等）は1行ずつの照合では消せないため、本文ごと取り除く
      const _t = text.trim();
      let v = ta.value;
      if (_t.includes('\n') && v.includes(_t)) {
        v = v.includes('\n' + _t) ? v.replace('\n' + _t, '') : v.includes(_t + '\n') ? v.replace(_t + '\n', '') : v.replace(_t, '');
      } else {
        v = v.split('\n').filter(l => l.trim() !== _t).join('\n');
      }
      ta.value = v.replace(/^\n+|\n+$/g, '');
      btn.classList.remove('active');
    } else {
      const cur = ta.value.trim();
      ta.value = cur ? cur + '\n' + text : text;
      btn.classList.add('active');
      if (preset._shared && preset.id) _incrementSharedRemarkUseCount(preset.id);
      if (window.rsRecordUse) { try { window.rsRecordUse(preset); } catch (e) {} }
    }
    _remarkChanged(ta);
    syncRemarkChips();   // 同じ文のボタン（🎯 おすすめと元のタブ）をそろえて点灯・消灯
  }

  function clearRemark() {
    const ta = document.getElementById('remarkTextarea');
    const prev = ta.value;
    ta.value = '';
    document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
    _remarkChanged(ta);
    quoteShowToast('リマーク欄をクリアしました', 'info', 4000);
  }

  function updateRemarkChar() {
    document.getElementById('remarkChar').textContent =
      `${document.getElementById('remarkTextarea').value.length}文字`;
  }
  window.updateRemarkChar = updateRemarkChar;
  window.renderRemarkPresets = renderRemarkPresets;
  window.loadSharedRemarkPresets = loadSharedRemarkPresets;

  // テキストエリアの内容を基準にチップの active 状態を同期する。
  // _applyQuoteData（プリセット読込・新規案件・Undo 等）後に呼ぶ。
  function syncRemarkChips() {
    const ta = document.getElementById('remarkTextarea');
    if (!ta) return;
    // 案件の読込直後など、表示中の区分がプルダウンの選択とずれていれば先に描き直す（描き直し側から再入しない）
    const wrapEl = document.getElementById('presetBtns');
    if (wrapEl && (wrapEl.dataset.rendered || '') !== _selectedCargoType()) { fillCargoTypeSelect(); renderRemarkPresets(); return; }
    const lines = ta.value.split('\n').map(l => l.trim()).filter(Boolean);
    const all = getAllRemarkPresets();
    document.querySelectorAll('#presetBtns .preset-btn[data-index]').forEach(btn => {
      const idx = parseInt(btn.dataset.index, 10);
      const preset = all[idx];
      if (!preset?.text) { btn.classList.remove('active'); return; }
      const _pt = preset.text.trim();
      // 複数行の定型文は1行ずつの照合では見つからないため、本文ごと含まれているかで判定する
      btn.classList.toggle('active', lines.includes(_pt) || (_pt.includes('\n') && ta.value.includes(_pt)));
    });
  }
  window.syncRemarkChips = syncRemarkChips;

  function getRemarkText() {
    return document.getElementById('remarkTextarea')?.value.trim() || '';
  }

  // ----- 常時付記（すべての見積書で、全体リマークの下に自動で付く定型文） -----
  // 毎回ボタンを押さなくても、標準取引条件（JIFFA）のような「必ず付けたい文」が出力の末尾に付く。
  // 設定はこのブラウザに保存（案件には保存しない＝全案件に共通）。全体リマーク欄に同じ文が既に入っていれば重複させない。
  const FIXED_REMARKS_KEY = 'quoteFixedRemarks_v1';   // [{ label, text }]
  function getFixedRemarks() { return _lsGet(FIXED_REMARKS_KEY).filter(f => f && f.text); }
  function saveFixedRemarks(arr) { localStorage.setItem(FIXED_REMARKS_KEY, JSON.stringify(arr)); }
  // 常時付記に選べる文：標準・品物別（全区分）・共有・個人。本文が同じものは1つにまとめる
  function _pinnablePresets() {
    const all = [
      ...PRESETS, ..._allBuiltinCargoRemarks(),
      ...getAllCargoTypes().flatMap(d => getCargoTypeItems(d.key)),
      ..._sharedRemarkPresets.filter(p => !p.cargo_type),
      ...getUserRemarkPresets(),
    ];
    const seen = new Set();
    return all.filter(p => p && p.text && p.label && !seen.has(p.text.trim()) && seen.add(p.text.trim()));
  }
  function getFixedRemarkText() {
    const body = getRemarkText();
    return getFixedRemarks().map(f => f.text.trim()).filter(t => t && !body.includes(t)).join('\n\n');
  }
  // 客先向け出力（プレビュー・メール・Excel 等）に載せる全体リマーク＝入力欄の本文＋常時付記
  function getRemarkTextForOutput() {
    return [getRemarkText(), getFixedRemarkText()].filter(Boolean).join('\n\n');
  }
  window.getFixedRemarkText = getFixedRemarkText;
  window.getRemarkTextForOutput = getRemarkTextForOutput;

  function renderFixedRemarks() {
    const box = document.getElementById('remarkFixedBox');
    if (!box) return;
    const fixed = getFixedRemarks();
    const pinned = new Set(fixed.map(f => f.text.trim()));
    const opts = _pinnablePresets().filter(p => !pinned.has(p.text.trim()));
    const items = fixed.map((f, i) =>
      `<div class="rfx-item"><span class="rfx-lbl">${escapeHtml(f.label)}</span>` +
      `<span class="rfx-txt" title="${escapeHtml(f.text)}">${escapeHtml(f.text.replace(/\s+/g, ' ').slice(0, 70))}${f.text.length > 70 ? '…' : ''}</span>` +
      `<button type="button" class="rfx-del" onclick="unpinFixedRemark(${i})" title="常時付記から外す">✕</button></div>`).join('');
    box.innerHTML =
      `<div class="rfx-head"><b>📎 常時付記</b><span class="rfx-sub">すべての見積書の、全体リマークの下に自動で付きます（このブラウザの設定）</span></div>` +
      (items || '<div class="rfx-empty">設定なし。必ず付けたい文（標準取引条件など）を下から選んで追加できます。</div>') +
      `<select class="rfx-add" onchange="pinFixedRemark(this.value); this.value=''">` +
      `<option value="">＋ 常時付記に追加…</option>` +
      opts.map(p => `<option value="${escapeHtml(p.text.trim())}" data-label="${escapeHtml(p.label)}">${escapeHtml(p.label)}</option>`).join('') +
      `</select>`;
  }
  function pinFixedRemark(text) {
    if (!text) return;
    const opt = [...document.querySelectorAll('#remarkFixedBox .rfx-add option')].find(o => o.value === text);
    const arr = getFixedRemarks();
    if (arr.some(f => f.text.trim() === text)) return;
    arr.push({ label: opt?.dataset.label || '付記', text });
    saveFixedRemarks(arr);
    renderFixedRemarks();
    quoteShowToast(`📎 「${opt?.dataset.label || '付記'}」を常時付記に追加しました`, 'success');
  }
  function unpinFixedRemark(i) {
    const arr = getFixedRemarks();
    const f = arr[i]; if (!f) return;
    arr.splice(i, 1); saveFixedRemarks(arr);
    renderFixedRemarks();
    quoteShowToast(`「${f.label}」を常時付記から外しました`, 'info');
  }
  window.pinFixedRemark = pinFixedRemark;
  window.unpinFixedRemark = unpinFixedRemark;
  window.renderFixedRemarks = renderFixedRemarks;

  // ----- 基幹システム REF#（受注・手配した案件の紐付け） -----
  // 英数字（と - _ / .）だけを受け付ける。全角は半角へ、空白は除去。使えない文字は取り除いて知らせる。
  function normalizeCoreRef(el) {
    if (!el) return;
    const raw = String(el.value || '');
    const norm = raw.normalize('NFKC').replace(/\s+/g, '');
    const clean = norm.replace(/[^A-Za-z0-9\-_\/.]/g, '');
    if (clean !== raw) el.value = clean;
    if (clean !== norm) quoteShowToast('⚠️ 基幹REF#に使えない文字（英数字・- _ / . 以外）を取り除きました', 'warn', 3500);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  window.normalizeCoreRef = normalizeCoreRef;

  // ----- 全体リマーク：添付画像（見積書出力にも表示） -----
  // リサイズ・JPEG圧縮してから data URL のまま案件データに含める
  // （quotePresets_v1 / Supabase quote_presets.data の gatherAllData() 出力に相乗り）。
  const REMARK_IMG_MAX_DIM   = 1400;  // リサイズ後の最大辺（px）
  const REMARK_IMG_QUALITY   = 0.82;  // JPEG 圧縮品質
  const REMARK_IMG_MAX_COUNT = 10;    // 1 案件あたりの添付上限枚数

  let _remarkImages = [];   // [{ id, dataUrl }]

  function getRemarkImages() { return _remarkImages; }
  function setRemarkImages(arr) {
    _remarkImages = Array.isArray(arr) ? arr.filter(im => im && im.dataUrl) : [];
  }
  window.getRemarkImages = getRemarkImages;
  window.setRemarkImages = setRemarkImages;

  // value代入と同様、画像の追加/削除は input/change を自然発火しないため
  // 明示的に change を飛ばして自動保存（scheduleAutoSave）に乗せる。
  function _remarkImagesChanged() {
    renderRemarkImages();
    if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
    const ta = document.getElementById('remarkTextarea');
    if (ta) ta.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function _resizeRemarkImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          let { width, height } = img;
          const scale = Math.min(1, REMARK_IMG_MAX_DIM / Math.max(width, height));
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width; canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff';   // JPEG化で透過部分が黒くならないよう先に白で塗る
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', REMARK_IMG_QUALITY));
        };
        img.onerror = () => reject(new Error('image decode failed'));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error('file read failed'));
      reader.readAsDataURL(file);
    });
  }

  async function handleRemarkImageFiles(fileList) {
    const files = Array.from(fileList || []).filter(f => f.type && f.type.startsWith('image/'));
    if (!files.length) return;
    const room = REMARK_IMG_MAX_COUNT - _remarkImages.length;
    if (room <= 0) {
      quoteShowToast(`⚠️ 添付画像は最大${REMARK_IMG_MAX_COUNT}枚までです`, 'warn');
      return;
    }
    const targets = files.slice(0, room);
    if (files.length > targets.length) {
      quoteShowToast(`⚠️ 上限のため先頭${targets.length}枚のみ追加しました（最大${REMARK_IMG_MAX_COUNT}枚）`, 'warn');
    }
    for (const file of targets) {
      try {
        const dataUrl = await _resizeRemarkImage(file);
        _remarkImages.push({ id: 'ri' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), dataUrl });
      } catch (e) { /* 読み込み失敗の画像はスキップ */ }
    }
    _remarkImagesChanged();
  }
  window.handleRemarkImageFiles = handleRemarkImageFiles;

  function removeRemarkImage(id) {
    _remarkImages = _remarkImages.filter(im => im.id !== id);
    _remarkImagesChanged();
  }
  window.removeRemarkImage = removeRemarkImage;

  function _onRemarkTextareaPaste(e) {
    const items = (e.clipboardData || window.clipboardData)?.items;
    if (!items) return;
    const files = [];
    for (const item of items) {
      if (item.kind === 'file' && item.type && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length) {
      e.preventDefault();
      handleRemarkImageFiles(files);
    }
  }

  function renderRemarkImages() {
    const box = document.getElementById('remarkImgList');
    if (!box) return;
    if (!_remarkImages.length) { box.innerHTML = ''; box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = _remarkImages.map(im =>
      '<div class="remark-img-thumb">' +
        '<img src="' + im.dataUrl + '" alt="添付画像" title="クリックで原寸表示" onclick="window.open(this.src, \'_blank\')">' +
        '<button type="button" class="remark-img-del" onclick="removeRemarkImage(\'' + im.id + '\')" title="削除">✕</button>' +
      '</div>'
    ).join('');
  }
  window.renderRemarkImages = renderRemarkImages;

  // 出力（プレビュー／御見積書PDF）に埋め込む画像ギャラリーの HTML 断片
  function remarkImagesOutputHTML(cssClass) {
    if (!_remarkImages.length) return '';
    return '<div class="' + cssClass + '">' +
      _remarkImages.map(im => '<img src="' + im.dataUrl + '" alt="添付画像">').join('') +
      '</div>';
  }
  window.remarkImagesOutputHTML = remarkImagesOutputHTML;

  function csvEsc(v) {
    const s = String(v == null ? '' : v);
    // 数式インジェクション対策（E-4）: 非数値で = + @ | 始まりの値に ' プレフィックス
    const safe = /^[=+@|]/.test(s) && isNaN(parseFloat(s)) ? "'" + s : s;
    return (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r'))
      ? '"' + safe.replace(/"/g, '""') + '"' : safe;
  }

  function fmtRaw(n) {
    if (isNaN(n) || n === null) return '';
    return Number.isInteger(n) ? String(n) : n.toFixed(2);
  }

  // 画面表示用の金額フォーマッタ（3桁カンマ区切り）。docs/バグ台帳.md E
  //   - 金額セル（小計・利益・単価・JPY換算・税額・乗せ幅・合計）に使う。
  //   - 数量は対象外（fmtRaw のまま）。
  //   - CSV/TSV エクスポートには使わない（カンマが区切りと衝突するため fmtRaw を維持）。
  //   - 空/NaN は fmtRaw と同じく空文字（'—' は呼び出し側の判断に委ねる）。
  function fmtMoney(n) {
    if (n === null || n === undefined || isNaN(n)) return '';
    return Number(n).toLocaleString('ja-JP', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  function escHtml(s) {
    return String(s)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;')
      .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  // onclick="f('…')" の中に入れる値：JS の文字列として（\ と '）、そのあと HTML 属性として（& " < >）処理する。
  // ブラウザは属性を HTML として戻してから JS を動かすため、&#39; では ' に戻って文字列を抜けられてしまう。
  function jsAttr(s) {
    return String(s == null ? '' : s)
      .replace(/\\/g, '\\\\').replace(/'/g, "\\'")
      .replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
  window.jsAttr = jsAttr;

  // ========== テーブル上部 為替レートバー ==========
  // JPY換算に使われている非JPY通貨のレートをコンパクト表示
  window.renderQuoteFxBar = function() {
    if (_quoteBulkUpdate) return;   // 一括更新中はまとめて後で 1 回だけ実行する
    const bar = document.getElementById('quoteFxBar');
    if (!bar) return;
    // テーブル内で使用中の通貨を収集
    const used = new Set();
    document.querySelectorAll('#tableBody tr').forEach(tr => {
      const id = tr.id.replace('row-', '');
      const pc = document.getElementById(`pc-${id}`)?.value;
      const bc = document.getElementById(`bc-${id}`)?.value;
      if (pc && pc !== 'JPY') used.add(pc);
      if (bc && bc !== 'JPY') used.add(bc);
    });
    const order = ['USD','EUR','GBP','CNY'];
    // indexOf が -1 の通貨（order 外）は末尾へ（E-11: -1 の引き算で誤ソートを防ぐ）
    const pos = c => { const i = order.indexOf(c); return i === -1 ? Infinity : i; };
    const list = [...used].sort((a, b) => pos(a) - pos(b));
    if (!list.length) { bar.style.display = 'none'; bar.innerHTML = ''; return; }
    bar.style.display = 'flex';
    const auto = (typeof _fxAutoMode !== 'undefined' && _fxAutoMode);
    bar.innerHTML = '<span class="fx-bar-icon">💱 換算レート</span>'
      + list.map(c => {
          const r = (typeof _fxRates !== 'undefined' && _fxRates[c]) ? _fxRates[c] : null;
          return `<span class="fx-bar-rate"><b>1 ${c}</b> = ${r ? r.toLocaleString() : '—'} 円</span>`;
        }).join('')
      + `<span class="fx-bar-src">${auto ? '🔄 自動取得' : '✎ 手動'}</span>`;
  };

  // ========== 為替レートパネル ==========
  function renderFxPanel() {
    const grid = document.getElementById('fxRateGrid');
    if (!grid) return;
    // 自動/手動モードのトグルを更新
    const autoChk = document.getElementById('fxAutoModeChk');
    if (autoChk) autoChk.checked = _fxAutoMode;
    // 最終取得日時を更新
    const lastFetched = localStorage.getItem(SharedStorage.KEYS.FX_LAST_FETCHED);
    const lastEl = document.getElementById('fxLastFetched');
    if (lastEl) {
      lastEl.textContent = lastFetched
        ? '最終取得: ' + new Date(lastFetched).toLocaleString('ja-JP', { month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' })
        : '未取得（デフォルト値）';
    }
    // レート入力グリッドを再描画（USD/EUR/GBP/CNY のみ表示）
    const displayCurs = (typeof FX_DISPLAY_CURRENCIES !== 'undefined' && FX_DISPLAY_CURRENCIES.length)
      ? FX_DISPLAY_CURRENCIES
      : CURRENCIES.filter(c => c !== 'JPY');
    grid.innerHTML = displayCurs.map(cur => `
      <div class="fx-rate-item">
        <label class="fx-rate-lbl">${cur} =</label>
        <input type="number" class="fx-rate-inp" data-cur="${cur}"
               min="0" step="0.01" value="${_fxRates[cur] || ''}"
               placeholder="レート"
               oninput="updateFxRate('${cur}', this.value)" />
        <span class="fx-rate-unit">JPY</span>
      </div>`).join('');
  }

  function updateFxRate(cur, val) {
    const v = parseFloat(val);
    if (v > 0) {
      if (_fxRates[cur] !== v && typeof markFxManual === 'function') markFxManual(cur);   // 手入力した通貨を記録（為替注記で「手入力」と書く）
      _fxRates[cur] = v;
      saveFxRates();
      if (typeof window.recalcPctRows === 'function') window.recalcPctRows();   // 他の行を基準にした % 行（通貨が違うもの）も換算し直す
      updateTotals();
      // 通知なし（FBにより削除）
    }
  }

  async function doFetchFxRates() {
    const btn = document.getElementById('fxFetchBtn');
    if (btn) { btn.disabled = true; btn.textContent = '取得中…'; }
    const ok = await fetchAutoFxRates();
    renderFxPanel();
    if (typeof window.recalcPctRows === 'function') window.recalcPctRows();
    updateTotals();
    if (btn) { btn.disabled = false; btn.textContent = '🔄 今すぐ取得'; }
    quoteShowToast(ok ? '✅ 為替レートを更新しました' : '⚠️ 取得失敗。デフォルト値を使用します', ok ? 'success' : 'warn', 3000);
  }

  function onFxAutoModeChange(checked) {
    setFxAutoMode(checked);
    if (checked) {
      doFetchFxRates();
    }
  }

  // ========== カスタムカテゴリ管理 ==========
  // カテゴリ色セット（5色ローテーション）
  const USER_CAT_CLASSES = ['cat-user-a','cat-user-b','cat-user-c','cat-user-d','cat-user-e'];

  function renderUserCatPanel() {
    const cats = getUserCategories();
    const list = document.getElementById('userCatList');
    if (!list) return;
    if (!cats.length) {
      list.innerHTML = '<span style="color:#6b7280;font-size:12px;">カスタムカテゴリなし</span>';
      return;
    }
    list.innerHTML = cats.map(c =>
      `<span class="user-cat-chip ${c.cls || ''}">${escHtml(c.label)}
         <button class="user-cat-del" onclick="doDeleteUserCat('${c.value}')" title="削除">✕</button>
       </span>`
    ).join('');
  }

  function doAddUserCat() {
    const input = document.getElementById('newCatInput');
    const label = input?.value.trim();
    if (!label) { quoteShowToast('⚠️ カテゴリ名を入力してください', 'warn'); return; }
    const cats = getUserCategories();
    if (cats.some(c => c.label === label)) { quoteShowToast('⚠️ 同名のカテゴリが既にあります', 'warn'); return; }
    const cls = USER_CAT_CLASSES[cats.length % USER_CAT_CLASSES.length];
    const value = 'user-' + Date.now();
    cats.push({ value, label, cls });
    saveUserCategories(cats);
    if (input) input.value = '';
    renderUserCatPanel();
    refreshAllCategoryDropdowns();
    if (typeof renderCatOrderPanel === 'function') renderCatOrderPanel();   // 新規カテゴリを並び順の末尾に反映
    quoteShowToast(`✅ カテゴリ「${label}」を追加しました`, 'success');
  }

  function doDeleteUserCat(value) {
    const cats = getUserCategories();
    const cat = cats.find(c => c.value === value);
    if (!cat) return;
    if (!confirm(`「${cat.label}」を削除しますか？\n（このカテゴリが設定されている行は「未設定」になります）`)) return;
    saveUserCategories(cats.filter(c => c.value !== value));
    renderUserCatPanel();
    refreshAllCategoryDropdowns();
    if (typeof renderCatOrderPanel === 'function') renderCatOrderPanel();   // 削除したカテゴリを並び順からも除去
    quoteShowToast(`🗑️ 「${cat.label}」を削除しました`, 'info');
  }

  function refreshAllCategoryDropdowns() {
    document.querySelectorAll('#tableBody tr').forEach(tr => {
      const id = tr.id.replace('row-', '');
      const sel = document.getElementById(`cat-${id}`);
      if (!sel) return;
      const curVal = sel.value;
      sel.innerHTML = catOpts(curVal);
    });
    refreshBulkCatSelect();
  }

  // 「カテゴリ一括設定」セレクトを最新カテゴリで再構築（先頭はプレースホルダ）
  function refreshBulkCatSelect() {
    const sel = document.getElementById('bulkCatSet');
    if (!sel) return;
    const userCats = getUserCategories();
    let html = '<option value="__none__">🏷️ カテゴリ一括設定…</option>';
    html += CATEGORIES.map(c => `<option value="${c.value}">${c.label}</option>`).join('');
    if (userCats.length) {
      html += '<option value="" disabled>──────────</option>';
      html += userCats.map(c => `<option value="${c.value}">${c.label}</option>`).join('');
    }
    sel.innerHTML = html;
    sel.value = '__none__';
  }

  // ========== カテゴリ並び順（「⇅カテゴリ」ソートで使う任意順序） ==========
  function renderCatOrderPanel() {
    const order = getCategoryOrder();
    const byValue = Object.create(null);
    getAllCategories().forEach(c => { byValue[c.value] = c; });
    const list = document.getElementById('catOrderList');
    if (!list) return;
    list.innerHTML = order.map(v => {
      const c = byValue[v];
      if (!c) return '';
      return `<div class="cat-order-item" draggable="true" data-value="${escHtml(v)}"
                   ondragstart="_catOrderDragStart(event)" ondragover="_catOrderDragOver(event)"
                   ondrop="_catOrderDrop(event)" ondragend="_catOrderDragEnd()">
                <span class="cat-order-grip" title="ドラッグで並び替え">⠿</span>
                <span class="cat-order-label">${escHtml(c.label)}</span>
              </div>`;
    }).join('');
  }
  window.renderCatOrderPanel = renderCatOrderPanel;

  let _catOrderDragSrc = null;
  function _catOrderDragStart(e) {
    _catOrderDragSrc = e.currentTarget;
    e.dataTransfer.effectAllowed = 'move';
    e.currentTarget.classList.add('is-dragging');
  }
  function _catOrderDragOver(e) {
    e.preventDefault();
    const target = e.currentTarget;
    if (!_catOrderDragSrc || target === _catOrderDragSrc) return;
    const list = document.getElementById('catOrderList');
    if (!list) return;
    const items = Array.from(list.children);
    const srcIdx = items.indexOf(_catOrderDragSrc);
    const tgtIdx = items.indexOf(target);
    if (srcIdx < tgtIdx) list.insertBefore(_catOrderDragSrc, target.nextSibling);
    else list.insertBefore(_catOrderDragSrc, target);
  }
  function _catOrderDrop(e) { e.preventDefault(); }
  function _catOrderDragEnd() {
    if (_catOrderDragSrc) _catOrderDragSrc.classList.remove('is-dragging');
    _catOrderDragSrc = null;
    const list = document.getElementById('catOrderList');
    if (!list) return;
    saveCategoryOrder(Array.from(list.children).map(el => el.dataset.value));
  }
  window._catOrderDragStart = _catOrderDragStart;
  window._catOrderDragOver  = _catOrderDragOver;
  window._catOrderDrop      = _catOrderDrop;
  window._catOrderDragEnd   = _catOrderDragEnd;

  function resetCatOrder() {
    if (!confirm('カテゴリの並び順を既定に戻しますか？')) return;
    saveCategoryOrder([]);   // 空にすると getCategoryOrder() は既定の並びを返す
    renderCatOrderPanel();
    quoteShowToast('↩️ カテゴリの並び順を既定に戻しました', 'info');
  }
  window.resetCatOrder = resetCatOrder;

  // 選択（チェック）行のカテゴリを一括設定。選択は維持し、続けてサブコン設定も可能にする
  function applyBulkCategorySet(sel) {
    if (!sel || sel.value === '__none__') return;
    const checkboxes = document.querySelectorAll('.row-select-chk:checked');
    if (!checkboxes.length) {
      quoteShowToast('⚠️ 設定したい行のチェックボックスにチェックを入れてください', 'warn', 3000);
      sel.value = '__none__';
      return;
    }
    const newCat = sel.value;
    let count = 0;
    checkboxes.forEach(chk => {
      const tr = chk.closest('tr');
      if (!tr || tr.dataset.type === 'subtotal' || tr.dataset.type === 'remark') return;
      const id = tr.id.replace('row-', '');
      const catSel = document.getElementById(`cat-${id}`);
      if (!catSel) return;
      catSel.value = newCat;
      if (typeof onCatChange === 'function') onCatChange(id);
      count++;
    });
    sel.value = '__none__';   // プレースホルダへ戻す（選択行は維持）
    const catLabel = getAllCategories().find(c => c.value === newCat)?.label || '— カテゴリ —';
    quoteShowToast(`🏷️ ${count}行のカテゴリを「${catLabel}」に設定しました`, 'success');
  }

  // 「通貨一括設定」セレクトを CURRENCIES で構築
  function _refreshBulkCurrencySelect() {
    const sel = document.getElementById('bulkCurrencySet');
    if (!sel) return;
    sel.innerHTML = '<option value="__none__">💱 通貨一括設定…</option>'
      + CURRENCIES.map(c => `<option value="${c}">${c}</option>`).join('');
    sel.value = '__none__';
  }

  // 選択（チェック）行の請求通貨（bc）を一括設定。選択は維持
  function applyBulkCurrencySet(sel) {
    if (!sel || sel.value === '__none__') return;
    const checkboxes = document.querySelectorAll('.row-select-chk:checked');
    if (!checkboxes.length) {
      quoteShowToast('⚠️ 設定したい行のチェックボックスにチェックを入れてください', 'warn', 3000);
      sel.value = '__none__';
      return;
    }
    const newCurrency = sel.value;
    let count = 0;
    checkboxes.forEach(chk => {
      const tr = chk.closest('tr');
      if (!tr || tr.dataset.type === 'subtotal' || tr.dataset.type === 'remark') return;
      const id = tr.id.replace('row-', '');
      const bcEl = document.getElementById(`bc-${id}`);
      if (!bcEl) return;
      bcEl.value = newCurrency;
      bcEl.dispatchEvent(new Event('change', { bubbles: true }));
      count++;
    });
    sel.value = '__none__';
    quoteShowToast(`💱 ${count}行の通貨を「${newCurrency}」に設定しました`, 'success');
  }

  // 選択（チェック）行の単位（un）を一括設定。選択は維持
  function applyBulkUnitSet() {
    const inp = document.getElementById('bulkUnitSet');
    const newUnit = inp ? inp.value.trim() : '';
    if (!newUnit) return;
    const checkboxes = document.querySelectorAll('.row-select-chk:checked');
    if (!checkboxes.length) {
      quoteShowToast('⚠️ 設定したい行のチェックボックスにチェックを入れてください', 'warn', 3000);
      return;
    }
    let count = 0;
    checkboxes.forEach(chk => {
      const tr = chk.closest('tr');
      if (!tr || tr.dataset.type === 'subtotal' || tr.dataset.type === 'remark') return;
      const id = tr.id.replace('row-', '');
      const unEl = document.getElementById(`un-${id}`);
      if (!unEl) return;
      unEl.value = newUnit;
      unEl.dispatchEvent(new Event('change', { bubbles: true }));
      count++;
    });
    if (inp) inp.value = '';
    quoteShowToast(`📐 ${count}行の単位を「${newUnit}」に設定しました`, 'success');
  }

  // 選択（チェック）行のサブコンを一括設定（空欄ならクリア）。選択は維持
  function applyBulkSubcon() {
    const inp = document.getElementById('bulkSubconSet');
    if (!inp) return;
    const val = inp.value.trim();
    const checkboxes = document.querySelectorAll('.row-select-chk:checked');
    if (!checkboxes.length) {
      quoteShowToast('⚠️ 設定したい行のチェックボックスにチェックを入れてください', 'warn', 3000);
      return;
    }
    let count = 0;
    checkboxes.forEach(chk => {
      const tr = chk.closest('tr');
      if (!tr || tr.dataset.type === 'subtotal' || tr.dataset.type === 'remark') return;
      const id = tr.id.replace('row-', '');
      const svInp = document.getElementById(`sv-${id}`);
      if (!svInp) return;
      svInp.value = val;
      svInp.dispatchEvent(new Event('input', { bubbles: true }));   // 自動保存・サマリ更新を発火
      count++;
    });
    inp.value = '';
    quoteShowToast(`👷 ${count}行のサブコンを${val ? '「' + val + '」に' : 'クリアに'}設定しました`, 'success');
  }

  // 選択（チェック）行のパターンを一括設定。選択は維持
  function applyBulkPattern() {
    const inp = document.getElementById('bulkPatternSet');
    if (!inp) return;
    const val = inp.value.trim();
    const checkboxes = document.querySelectorAll('.row-select-chk:checked');
    if (!checkboxes.length) {
      quoteShowToast('⚠️ 設定したい行のチェックボックスにチェックを入れてください', 'warn', 3000);
      return;
    }
    let count = 0;
    checkboxes.forEach(chk => {
      const tr = chk.closest('tr');
      if (!tr || tr.dataset.type === 'subtotal' || tr.dataset.type === 'remark') return;
      const id = tr.id.replace('row-', '');
      const ptInp = document.getElementById(`pt-${id}`);
      if (!ptInp) return;
      ptInp.value = val;
      ptInp.dispatchEvent(new Event('input', { bubbles: true }));
      ptInp.dispatchEvent(new Event('change', { bubbles: true }));
      count++;
    });
    inp.value = '';
    quoteShowToast(`📋 ${count}行のパターンを${val ? '「' + val + '」に' : 'クリアに'}設定しました`, 'success');
  }

  // 選択（チェック）行の乗せ幅（mk）を一括設定。選択は維持
  function applyBulkMarkupSet() {
    const inp = document.getElementById('bulkMarkupSet');
    const raw = inp ? inp.value.trim() : '';
    if (raw === '') return;
    const num = Number(raw);
    if (!isFinite(num) || num < 0) {
      quoteShowToast('⚠️ 乗せ幅は 0 以上の数値で入力してください', 'warn', 3000);
      return;
    }
    const checkboxes = document.querySelectorAll('.row-select-chk:checked');
    if (!checkboxes.length) {
      quoteShowToast('⚠️ 設定したい行のチェックボックスにチェックを入れてください', 'warn', 3000);
      return;
    }
    let count = 0;
    checkboxes.forEach(chk => {
      const tr = chk.closest('tr');
      if (!tr || tr.dataset.type) return;   // データ行のみ（小計・リマーク・社内メモは除外）
      const id = tr.id.replace('row-', '');
      const mkEl = document.getElementById(`mk-${id}`);
      if (!mkEl) return;
      mkEl.value = num;
      mkEl.dispatchEvent(new Event('input', { bubbles: true }));  // calc(id) 再計算＋自動保存を発火
      count++;
    });
    if (inp) inp.value = '';
    if (typeof updateTotals === 'function') updateTotals();
    quoteShowToast(`＋ ${count}行の乗せ幅を「${num}」に設定しました`, 'success');
  }

  // ========== 一括コピー機能 ==========
  // position: 'below'（末尾選択行の直後）| 'above'（先頭選択行の直前）
  function copySelectedRows(position) {
    const pos = position || 'below';
    const checkboxes = document.querySelectorAll('.row-select-chk:checked');
    if (!checkboxes.length) {
      quoteShowToast('⚠️ コピーしたい行のチェックボックスにチェックを入れてください', 'warn', 3000);
      return;
    }
    const tbody = document.getElementById('tableBody');
    // querySelectorAll は document order を返すので、元の並びを保持
    // 小計行・リマーク行はコピー対象外（型混同を防止）（E-7）
    const srcRows = Array.from(checkboxes).map(chk => chk.closest('tr')).filter(tr => tr && !tr.dataset.type);
    if (!srcRows.length) {
      quoteShowToast('⚠️ 小計行・リマーク行はコピーできません。通常行を選択してください', 'warn', 3000);
      return;
    }
    // above: 先頭選択行の直前に固定挿入（順序保持）
    // below: 末尾選択行の直後に anchor を更新しながら順番に追加
    let anchor = pos === 'above' ? srcRows[0] : srcRows[srcRows.length - 1];
    const insertRow = (newTr) => {
      if (pos === 'above') {
        tbody.insertBefore(newTr, anchor);
        anchor = newTr.nextSibling; // 次も同じ位置（元先頭行）の直前へ
      } else {
        if (anchor.nextSibling) tbody.insertBefore(newTr, anchor.nextSibling);
        else tbody.appendChild(newTr);
        anchor = newTr;
      }
    };
    srcRows.forEach(srcTr => {
      rowCount++;
      const newId = rowCount;
      const srcId = srcTr.id.replace('row-', '');
      // 元行の値を読み取る
      const srcInputs = srcTr.querySelectorAll('input, select, textarea');
      const cells = Array.from(srcInputs).map(el => el.value);
      const newTr = document.createElement('tr');
      newTr.id = `row-${newId}`;
      newTr.replaceChildren(buildRowHTML(newId,
        document.getElementById(`cat-${srcId}`)?.value || '',
        document.getElementById(`pc-${srcId}`)?.value  || 'JPY'));
      insertRow(newTr);
      // 値を復元
      newTr.querySelectorAll('input, select, textarea').forEach((el, j) => {
        if (cells[j] !== undefined) el.value = cells[j];
      });
      initDrag(newTr);
      checkUnfilled(newId);
      onCatChange(newId);
      onPay(newId);
      // 課税チェックの状態をコピー（checkbox は .value では複製されないため明示的に）。
      // toggleTax で「*」付与・taxed クラス・消費税再計算の副作用も再適用する。
      const srcTx = document.getElementById(`tx-${srcId}`);
      const dstTx = document.getElementById(`tx-${newId}`);
      if (srcTx && dstTx) {
        dstTx.checked = srcTx.checked;
        if (dstTx.checked) toggleTax(newId);
      }
      // チェックを外す
      const chk = newTr.querySelector('.row-select-chk');
      if (chk) chk.checked = false;
    });
    // 元行のチェックも外す
    checkboxes.forEach(chk => { chk.checked = false; });
    // ヘッダーの全選択チェックをリセット
    const allChk = document.getElementById('selectAllChk');
    if (allChk) allChk.checked = false;
    updateTotals();
    quoteShowToast(`📋 ${srcRows.length}行を選択行の${pos === 'above' ? '上' : '下'}にコピーしました`, 'success');
    window.refreshRowSelectionMode?.();
  }

  // ========== 選択行の統合（先頭行を統合先として残りをまとめる） ==========
  function mergeSelectedRowsFromToolbar() {
    const checkboxes = document.querySelectorAll('.row-select-chk:checked');
    if (checkboxes.length < 2) {
      quoteShowToast('⚠️ 統合するには2行以上チェックしてください（先頭のチェック行が統合先になります）', 'warn', 3500);
      return;
    }
    const rows = Array.from(checkboxes).map(chk => chk.closest('tr')).filter(tr => tr && !tr.dataset.type);
    if (rows.length < 2) {
      quoteShowToast('⚠️ 小計行・リマーク行は統合できません。通常行を選択してください', 'warn', 3000);
      return;
    }
    if (typeof window.mergeSelectedRows === 'function') {
      window.mergeSelectedRows(rows.map(tr => tr.id.replace('row-', '')));
    }
    const allChk = document.getElementById('selectAllChk');
    if (allChk) allChk.checked = false;
    window.refreshRowSelectionMode?.();
  }
  window.mergeSelectedRowsFromToolbar = mergeSelectedRowsFromToolbar;

  // ========== 選択行削除 ==========
  function deleteSelectedRows() {
    const checkboxes = document.querySelectorAll('.row-select-chk:checked');
    if (!checkboxes.length) {
      quoteShowToast('⚠️ 削除したい行のチェックボックスにチェックを入れてください', 'warn', 3000);
      return;
    }
    const rows = Array.from(checkboxes).map(chk => chk.closest('tr')).filter(Boolean);
    // 親行にぶら下がる子リマーク行も一緒に消す（1 行ずつ削除する delRow と同じ。残すと宙に浮いたリマークが出る）
    rows.forEach(tr => {
      if (tr.id && !tr.dataset.type && typeof getChildRemarks === 'function') {
        getChildRemarks(tr.id.replace('row-', '')).forEach(r => r.remove());
      }
      tr.remove();
    });
    const allChk = document.getElementById('selectAllChk');
    if (allChk) allChk.checked = false;
    updateTotals();
    // サブコン別グループの見出し・小計（仮想行）を作り直す（全行を消したグループの見出しが残らないように）
    if (typeof renderSubconGroups === 'function') {
      const y = window.scrollY;
      renderSubconGroups();
      window.scrollTo({ top: y, behavior: 'instant' });
    }
    // 削除した行が統合先だった場合、統合先を失った行を自動的に統合解除する
    window.refreshMergeBadges?.();
    quoteShowToast(`🗑️ ${rows.length}行を削除しました`, 'info');
    window.refreshRowSelectionMode?.();
  }

  // ========== 全選択トグル ==========
  function toggleSelectAll(checked) {
    document.querySelectorAll('.row-select-chk').forEach(chk => {
      chk.checked = checked;
    });
  }

  // ========== 初期化 ==========
  // Phase 2b：トップレベル即時実行 → initQuoteState() に集約し initQuoteTab() から呼ぶ
  function initQuoteState() {
    initRemarks();
    _legacyAddCalcRow();  // 旧サイズ計算行（#calcBody が無ければ何もしない）
    addRow();      // 見積もり：初期行
    initFormulaInputs();    // フォーミュラ評価初期化
    // 旧「自動保存」の残りデータを掃除（廃止済み。ブラウザに残った古いデータだけを消す）
    try { localStorage.removeItem('quoteData'); localStorage.removeItem('autoSaveEnabled'); } catch (e) {}
    // carriers-dl datalist をモードに合わせて初期化（conditions.js）
    if (typeof _refreshCarrierDatalist === 'function') _refreshCarrierDatalist();
    // タグ入力のサジェスト（既知のタグ一覧）を先読み
    if (typeof window.qfLoadTagSuggestions === 'function') window.qfLoadTagSuggestions();
    // カスタムカテゴリパネルを描画
    renderUserCatPanel();
    // 為替レート：自動モードなら起動時に取得
    if (_fxAutoMode) {
      fetchAutoFxRates().then(ok => {
        if (ok) updateTotals();
      });
    }
    // 📌 メモ フロート付箋の初期化（IntersectionObserver・ドラッグ・同期）
    if (typeof _initMemoFloat === 'function') _initMemoFloat();
    // Undo/Redo 履歴の初期化（初期スナップショットを採取し input/mutation 監視を開始）
    if (typeof initQuoteHistory === 'function') initQuoteHistory();
    // 品名マスターの詳細情報（単位・備考）自動入力
    if (typeof initNmAutofill === 'function') initNmAutofill();
    // お客様マスター詳細ボタン：入力変更で表示切替、クラウド詳細情報を先読み
    const custInput = document.getElementById('qf-customer');
    if (custInput) {
      custInput.addEventListener('input', () => {
        if (typeof window.qfRefreshCustomerDetailBtn === 'function') window.qfRefreshCustomerDetailBtn();
      });
    }
    if (typeof window.mdLoadCloud === 'function') {
      window.mdLoadCloud().then(() => {
        if (typeof window.qfRefreshCustomerDetailBtn === 'function') window.qfRefreshCustomerDetailBtn();
        if (typeof window.refreshAllRowMasterDetailBtns === 'function') window.refreshAllRowMasterDetailBtns();
        // ダッシュボードのお客様種別（荷主／同業者／その他）はマスターの取引形態から出すため、読み込み後に一覧を描き直す
        if (typeof window.cloudRefreshDashList === 'function') window.cloudRefreshDashList();
      });
    } else {
      if (typeof window.qfRefreshCustomerDetailBtn === 'function') window.qfRefreshCustomerDetailBtn();
      if (typeof window.refreshAllRowMasterDetailBtns === 'function') window.refreshAllRowMasterDetailBtns();
    }
  }

  // ========== トースト通知 ==========
  // action = { label, fn } を渡すとトースト内にボタンを出す（「元に戻す」等）
  function quoteShowToast(msg, type = 'info', duration = 2800, action = null) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = msg;
    if (action && action.label && typeof action.fn === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = action.label;
      btn.addEventListener('click', () => {
        try { action.fn(); } finally {
          el.classList.remove('visible');
          setTimeout(() => el.remove(), 320);
        }
      });
      el.appendChild(btn);
    }
    container.appendChild(el);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => el.classList.add('visible'));
    });
    setTimeout(() => {
      el.classList.remove('visible');
      setTimeout(() => el.remove(), 320);
    }, duration);
  }

  // ========== コマンドパレット ==========
  const CMD_LIST = [
    { icon:'🗂️', label:'管理番号入力セクションへ',  sub:'見積番号 / お客様 / 担当',     action:() => scrollToSection('section-ref')   },
    { icon:'🚢', label:'引き合い条件・貨物情報セクションへ', sub:'ルート・貨物名・CBM・CW 自動計算', action:() => scrollToSection('section-cond') },
    { icon:'💴', label:'見積もり表セクションへ',      sub:'費用行の入力・集計',              action:() => scrollToSection('section-table') },
    { icon:'📝', label:'条件・リマークセクションへ',  sub:'プリセット文を挿入',             action:() => scrollToSection('section-remark')},
    { icon:'➕', label:'行を追加',                    sub:'見積もり表に新しい行を末尾に追加', action:() => { addRow(); quoteShowToast('✅ 行を追加しました', 'success'); } },
    { icon:'📋', label:'選択行を下にコピー (Ctrl+D)',    sub:'チェック行を選択行の直後にコピー。未選択時はフォーカス行を複製', action:() => {
      const checked = document.querySelectorAll('.row-select-chk:checked');
      if (checked.length) { copySelectedRows('below'); return; }
      const tr = document.activeElement?.closest('#tableBody tr');
      if (tr && tr.id.startsWith('row-')) {
        duplicateRow(tr.id.replace('row-', ''));
        quoteShowToast('📋 行を複製しました', 'success');
      } else {
        quoteShowToast('⚠️ 行にフォーカスを当てるかチェックを入れてから実行してください', 'warn', 2500);
      }
    }},
    { icon:'📋', label:'選択行を上にコピー (Ctrl+Shift+D)', sub:'チェック行を選択行の直前にコピー', action:() => copySelectedRows('above') },
    { icon:'↕️', label:'カテゴリ順に並び替え',        sub:'カテゴリ種別でソート',            action:() => { sortByCategory(); quoteShowToast('✅ ソートしました', 'success'); } },
    { icon:'👁️', label:'プレビューを開く',            sub:'印刷・コピー用のプレビュー',      action: openPreview },
    { icon:'☁️', label:'チーム共有（保存・呼び出し）',  sub:'案件をチーム共有に保存・開く・コピー', action: openPresetMgr },
    { icon:'⬇',  label:'CSV ダウンロード',            sub:'見積もり行をCSVファイルとして保存', action: downloadCSV },
    { icon:'🔀', label:'カテゴリ順にソート',          sub:'カテゴリ種別でテーブルを並び替え', action: sortByCategory },
    { icon:'🗑️', label:'全行リセット',               sub:'見積もり表の全行を削除してリセット', action: resetAll },
  ];
  let _cmdActiveIdx = -1;
  let _cmdFiltered  = CMD_LIST;

  function openCmdPalette() {
    const pal = document.getElementById('cmdPalette');
    pal.classList.add('open');
    const inp = document.getElementById('cmdInput');
    inp.value = '';
    _cmdFiltered = CMD_LIST;
    _cmdActiveIdx = 0;
    renderCmdList();
    setTimeout(() => inp.focus(), 40);
  }

  function closeCmdPalette() {
    document.getElementById('cmdPalette').classList.remove('open');
    _cmdActiveIdx = -1;
  }

  function filterCmd() {
    const q = document.getElementById('cmdInput').value.toLowerCase().trim();
    _cmdFiltered = q
      ? CMD_LIST.filter(c =>
          c.label.toLowerCase().includes(q) ||
          (c.sub || '').toLowerCase().includes(q))
      : CMD_LIST;
    _cmdActiveIdx = _cmdFiltered.length ? 0 : -1;
    renderCmdList();
  }

  function renderCmdList() {
    const el = document.getElementById('cmdList');
    if (!_cmdFiltered.length) {
      el.innerHTML = '<div class="cmd-empty">コマンドが見つかりません</div>';
      return;
    }
    el.innerHTML = _cmdFiltered.map((c, i) => `
      <div class="cmd-item${i === _cmdActiveIdx ? ' active' : ''}"
           onclick="execCmdByFiltered(${i})">
        <span class="cmd-icon">${c.icon}</span>
        <div style="flex:1">
          <div class="cmd-label">${c.label}</div>
          ${c.sub ? `<div class="cmd-sub">${escHtml(c.sub)}</div>` : ''}
        </div>
      </div>`).join('');
  }

  function execCmdByFiltered(idx) {
    if (_cmdFiltered[idx]) {
      _cmdFiltered[idx].action();
      closeCmdPalette();
    }
  }

  function cmdKeydown(e) {
    // 日本語入力の変換中（候補選択の ↑↓・確定の Enter・取消の Esc）は、パレットの操作として扱わない
    if (e.isComposing || e.keyCode === 229) return;
    const len = _cmdFiltered.length;
    if (!len) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      _cmdActiveIdx = (_cmdActiveIdx + 1) % len;
      renderCmdList();
      document.querySelectorAll('#cmdList .cmd-item')[_cmdActiveIdx]
        ?.scrollIntoView({ block:'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      _cmdActiveIdx = (_cmdActiveIdx - 1 + len) % len;
      renderCmdList();
      document.querySelectorAll('#cmdList .cmd-item')[_cmdActiveIdx]
        ?.scrollIntoView({ block:'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      execCmdByFiltered(_cmdActiveIdx);
    } else if (e.key === 'Escape') {
      closeCmdPalette();
    }
  }

  function scrollToSection(sectionId) {
    const el = document.getElementById(sectionId);
    if (!el) return;
    if (sectionId === 'section-remark' && typeof window.rmsOpen === 'function') { window.rmsOpen(true); return; }   // 全体リマークは画面下の引き出し
    el.scrollIntoView({ behavior:'smooth', block:'start' });
    const prev = el.style.outline;
    el.style.transition = 'outline .2s';
    el.style.outline = '2px solid #3498db';
    setTimeout(() => { el.style.outline = prev || ''; }, 1400);
  }

  // ========== フォーミュラ評価（ペースト時に計算式を自動評価） ==========
  function safeEvalExpr(expr) {
    try {
      // 数字・演算子以外の文字（USD・GP・e など）を黙って削ると、
      // 「USD 1,200/20GP」→ 60 のような別の値になるため、削るのは先頭の「=」・カンマ・空白だけ。
      // 全角の数字・記号（１２００＋３００・＝・，・．）は半角にそろえる（NFKC）
      const clean = String(expr).normalize('NFKC').replace(/^\s*=/, '').replace(/[,\s]/g, '');
      if (!clean || !/^[0-9+\-*/.()]+$/.test(clean)) return null;
      // 日付（2026-11-24・2026/11/24）と、幅の書き方（1000-1500）は式として扱わない
      if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(clean)) return null;
      // 日-月-年・月/日/年（12-11-2026・11/24/2026）も日付（以前は -2025 や 0.0002 が単価に入った）
      if (/^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(clean)) return null;
      const rg = clean.match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/);
      if (rg && Number(rg[2]) > Number(rg[1])) return null;   // 「1,000-1,500」は幅（引き算ではない）
      // 2 つの値の間に演算子があるときだけ式（「-500」のような符号だけは式ではない）
      if (!/[0-9.)][+\-*/][(0-9.\-]/.test(clean)) return null;
      // eslint-disable-next-line no-new-func
      const result = Function('"use strict"; return (' + clean + ')')();
      return (typeof result === 'number' && isFinite(result)) ? result : null;
    } catch(e) { return null; }
  }

  // 数の欄へ貼り付けた文字から入れる値を決める（入れないときは null＝ブラウザに任せる）。
  //   式 → { value, expr: true }／「1,200」や全角の「１，２００」「１２００」→ { value, expr: false }
  function pasteNumberValue(raw) {
    const text = String(raw == null ? '' : raw).trim();
    const result = safeEvalExpr(text);
    if (result !== null) return { value: result, expr: true };
    const n = text.normalize('NFKC').trim();
    // 「1,200」のようなカンマ区切りの数、全角だけの数（「１２００」）はそのまま数として入れる
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(n)) return { value: Number(n.replace(/,/g, '')), expr: false };
    if (n !== text && /^-?\d+(\.\d+)?$/.test(n)) return { value: Number(n), expr: false };
    return null;
  }

  // 数式セル（#tableBody/#calcBody 内の数値入力）か判定
  function _isFormulaCell(el) {
    return el && el.tagName === 'INPUT' && !el.readOnly
      && el.closest && el.closest('#tableBody, #calcBody');
  }

  // 式を評価して数値に確定（プレーン数値の直打ちも許容）
  function _evalAndShow(expr) {
    let result = safeEvalExpr(expr);
    if (result === null) {
      const n = Number(String(expr).trim());
      if (expr !== '' && isFinite(n)) result = n;
    }
    return result;
  }

  // Excel ライク数式モードへ移行（= を押した瞬間だけ number → text に一時変換）
  function enterFormulaMode(el, seed) {
    if (el.dataset.formulaMode === '1') return;
    el.dataset.formulaMode = '1';
    el.dataset.prevValue = el.value;
    // type 切替で同期的に発火し得る“偽の blur(focusout)”を無視させるため、
    // 切替の前にガードフラグを立てておく。
    el.dataset.formulaJustEntered = '1';
    el.type = 'text';                 // 演算子を受け付けるため一時的に text 化
    el.classList.add('formula-editing');
    el.value = (seed != null ? seed : '=');
    // type 切替でブラウザがフォーカスを外すことがあるため、明示的に取り戻す。
    try { el.focus(); } catch (_) {}
    try { el.setSelectionRange(el.value.length, el.value.length); } catch (_) {}
    // 偽 blur が来なかったブラウザではフラグが残らないよう次フレームで自動解除。
    setTimeout(function () { delete el.dataset.formulaJustEntered; }, 0);
  }

  // 数式モードを抜けて number に戻す（commit=true なら評価結果を確定）
  function exitFormulaMode(el, commit) {
    if (el.dataset.formulaMode !== '1') return;
    const expr = el.value.replace(/^=/, '').trim();
    const prev = el.dataset.prevValue || '';
    el.classList.remove('formula-editing');
    delete el.dataset.formulaMode;
    delete el.dataset.prevValue;
    el.type = 'number';
    if (!commit) { el.value = prev; return; }
    const result = _evalAndShow(expr);
    if (result !== null) {
      el.value = parseFloat(result.toFixed(6));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      if (/[+\-*/]/.test(expr)) {
        quoteShowToast('🧮 ' + expr + ' = ' + result.toLocaleString('ja-JP', {maximumFractionDigits:4}), 'info');
      }
    } else {
      el.value = prev;   // 評価不能なら元の値に復帰
    }
  }

  function initFormulaInputs() {
    // Phase 2b：document 全体ではなく見積タブ内に限定
    const root = document.getElementById('tab-quote-make') || document;
    root.addEventListener('paste', function(e) {
      const el = e.target;
      if (el.type !== 'number') return;
      if (!el.closest('#tableBody, #calcBody')) return;
      const text = (e.clipboardData || window.clipboardData).getData('text').trim();
      const pv = pasteNumberValue(text);
      if (!pv) return;
      e.preventDefault();
      el.value = parseFloat(pv.value.toFixed(6));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      if (pv.expr) quoteShowToast('🧮 ' + text + ' = ' + pv.value.toLocaleString('ja-JP', {maximumFractionDigits:4}), 'info');
    });

    // Excel ライク直打ち数式：number セルで "=" を押すと数式モードに入る。
    // <input type="number"> は "=" や "*" "/" を受け付けず value が空になるため、
    // keydown で "=" を捕捉してそのセルだけ一時的に text 化し、演算子を入力可能にする。
    // Enter / フォーカス離脱で評価 → 数値に確定し number へ戻す（Esc で取消）。
    root.addEventListener('keydown', function(e) {
      const el = e.target;
      if (!_isFormulaCell(el)) return;
      if (el.dataset.formulaMode === '1') {
        if (e.key === 'Enter')  { e.preventDefault(); exitFormulaMode(el, true);  }
        else if (e.key === 'Escape') { e.preventDefault(); exitFormulaMode(el, false); }
        return;
      }
      if (e.key === '=' && el.type === 'number') {
        e.preventDefault();
        enterFormulaMode(el, '=');
      }
    });
    // フォーカスが外れたら確定（Tab・クリック移動など）。
    // ただし type 切替直後にブラウザが出す“偽の blur”では確定しない。
    // 次のイベントループで本当にフォーカスが外れているか（activeElement）で判定する。
    root.addEventListener('focusout', function(e) {
      const el = e.target;
      if (!_isFormulaCell(el) || el.dataset.formulaMode !== '1') return;
      if (el.dataset.formulaJustEntered === '1') {
        // 数式モード突入直後の偽 blur。1回だけ無視してフォーカスを戻す。
        delete el.dataset.formulaJustEntered;
        if (document.activeElement !== el) { try { el.focus(); } catch (_) {} }
        return;
      }
      setTimeout(function() {
        if (el.dataset.formulaMode !== '1') return;
        if (document.activeElement === el) return;   // まだフォーカスあり＝偽 blur
        exitFormulaMode(el, true);
      }, 0);
    });
  }

  // ========== 処理済みマーク（廃止：done-btn を撤去）==========
  // 旧 toggleDone は呼び出しゼロのため削除。インポート時に旧データ
  // (doneStates) は無視される。

  // ========== プリセット管理 ==========
  // 管理番号入力欄からデフォルトプリセット名を作る
  function _buildDefaultPresetName() {
    const ref      = (document.getElementById('qf-ref')?.value      || '').trim();
    const customer = (document.getElementById('qf-customer')?.value || '').trim();
    const person   = (document.getElementById('qf-person')?.value   || '').trim();
    const parts = [ref, customer, person].filter(Boolean);
    if (parts.length) return parts.join('_');
    // 全部空なら日付ベース
    return '一時保存_' + new Date().toLocaleDateString('sv', { timeZone: 'Asia/Tokyo' }).replace(/-/g, '');
  }

  // ========== 仮REF# 自動採番（発番ID2桁 ＋ YYMMDD ＋ 連番3桁） ==========
  // 連番は端末ローカル（localStorage）で日次リセット。発番IDはチーム内で一意のためチーム全体で重複しない。
  const REF_SEQ_KEY = 'refSeq_v1';
  let _lastAutoRef = null;   // 最後に自動採番した番号（maybeAutoFillRef の使い回し判定用）
  function _refTodayYmd() {
    const iso = new Date().toLocaleDateString('sv', { timeZone: 'Asia/Tokyo' }); // "YYYY-MM-DD" JST
    return iso.slice(2).replace(/-/g, ''); // "YYMMDD"
  }
  function _nextRefSeq(ymd) {
    let st = {};
    try { st = JSON.parse(localStorage.getItem(REF_SEQ_KEY) || '{}'); } catch (e) {}
    if (st.date !== ymd) st = { date: ymd, seq: 0 };   // 日付が変わったらリセット
    st.seq = (st.seq || 0) + 1;
    try { localStorage.setItem(REF_SEQ_KEY, JSON.stringify(st)); } catch (e) {}
    return st.seq;
  }
  // 11桁（ID2＋YYMMDD＋連番3）を区切り表示に整形：05-260612-001
  function _formatRef(raw) {
    if (!raw || raw.length < 11) return raw;
    return raw.slice(0, 2) + '-' + raw.slice(2, 8) + '-' + raw.slice(8);
  }
  function generateQuoteRefValue() {
    // 管理者の一時機能（admin-creator-edit.js）：作成者を指定中は、その人の発番IDで採番する
    const ov = window.adminCreatorRefOverride && window.adminCreatorRefOverride();
    if (ov) return ov;
    const no = window._myMemberNo;
    if (no == null) return null;                       // 発番ID未取得（未ログイン or 未登録）
    const id2 = String(no).padStart(2, '0');
    const ymd = _refTodayYmd();
    const seq = String(_nextRefSeq(ymd)).padStart(3, '0');
    return _formatRef(id2 + ymd + seq);                // 例：05-2606100-02
  }
  function _setRefValue(val) {
    const el = document.getElementById('qf-ref');
    if (!el) return;
    el.value = val;
    el.dispatchEvent(new Event('input', { bubbles: true }));   // 自動保存・サマリ更新を発火
    if (typeof window.updateQuoteRefEmpty === 'function') window.updateQuoteRefEmpty();
  }
  // ボタン：明示採番（既存値があれば上書き確認）
  function fillQuoteRef() {
    const el = document.getElementById('qf-ref');
    if (!el) return;
    if (window._myMemberNo == null) {
      quoteShowToast('⚠️ 発番IDが未取得です。ログイン、または管理者にメンバー登録（採番）を依頼してください', 'warn', 5500);
      return;
    }
    if (el.value.trim() && !confirm('現在の見積もり番号「' + el.value.trim() + '」を自動採番で上書きしますか？')) return;
    const v = generateQuoteRefValue();
    if (v) { _lastAutoRef = v; _setRefValue(v); quoteShowToast('🔢 見積もり番号 ' + v + ' を採番しました', 'success'); }
  }
  // 新規（REFが空）のときだけ自動採番。発番ID未取得時は何もしない（取得時に再試行される）
  // opts.reuse：直前の「まだ保存していない新しい案件」の番号。それが最後に自動採番した番号で、
  // 日付が今日なら、新しく採番せずにその番号を使い回す（起動時に付けた番号を捨てて連番が飛ぶのを防ぐ）。
  function _refYmdOf(ref) { return String(ref || '').replace(/-/g, '').slice(2, 8); }
  function maybeAutoFillRef(opts) {
    const el = document.getElementById('qf-ref');
    if (!el || el.value.trim()) return;
    if (window._myMemberNo == null) return;
    const reuse = opts && opts.reuse;
    const override = window.adminCreatorRefOverride && window.adminCreatorRefOverride();
    const v = (!override && reuse && reuse === _lastAutoRef && _refYmdOf(reuse) === _refTodayYmd())
      ? reuse
      : generateQuoteRefValue();
    if (!v) return;
    _lastAutoRef = v;
    // 自動の採番は「ユーザーの入力」ではない（ログイン直後に空の新規画面へ番号が入っただけで「保存していない変更があります」が出ていた）
    if (typeof window.cloudAutoChange === 'function') window.cloudAutoChange(() => _setRefValue(v));
    else _setRefValue(v);
  }
  window.fillQuoteRef     = fillQuoteRef;
  window.generateQuoteRefValue = generateQuoteRefValue;   // 管理者の一時機能（admin-creator-edit.js）からも使う
  window.maybeAutoFillRef = maybeAutoFillRef;

  // 案件の保存・呼び出しは ☁️ チーム共有（クラウド）に一本化（ブラウザ保存は廃止）。
  function openPresetMgr() {
    const modal = document.getElementById('presetMgrModal');
    modal.classList.add('open');
    modal.dataset.mode = 'cloud';
    // ☁️ チーム共有セクションの認証状態・一覧を反映（cloud.js）
    if (typeof cloudOnPresetMgrOpen === 'function') cloudOnPresetMgrOpen();
  }

  function closePresetMgr() {
    document.getElementById('presetMgrModal').classList.remove('open');
  }

  // 保存ツールバーの「編集中の見積名」表示を更新
  function setCurrentQuoteName(name) {
    const el = document.getElementById('currentQuoteName');
    if (!el) return;
    el.textContent = name ? '📝 ' + name : '📝 新規見積';
    el.dataset.name = name || '';
  }

  // 案件ステータス（qf-status）→ ドット色
  const _PRESET_STATUS_DOT = { '下書き中':'#9c8e78', '提出済み':'#3f6a8c', '提示済み':'#3f6a8c', 'ヨコヨコ提示':'#0f9488', '受注':'#1e7e44', '失注':'#c0392b', '保留':'#b8860b', '辞退':'#6b21a8' };
  // プリセットの data.fields から一覧表示用メタを派生
  function _presetMeta(p) {
    const f = (p.data && p.data.fields) || {};
    let pol = (f['z2Pol'] || '').trim(), pod = (f['z2Pod'] || '').trim(), carrier = (f['z2Carrier'] || '').trim();
    // 複数航路（z2-routes-data）を POL/POD ペアの配列として保持
    let routes = [];
    try {
      const rts = JSON.parse(f['z2-routes-data'] || '[]');
      if (Array.isArray(rts)) {
        routes = rts.map(r => ({
          pol:     (r.pol     || '').trim(),
          pod:     (r.pod     || '').trim(),
          via:     (r.via     || '').trim(),
          carrier: (r.carrier || '').trim(),
          plan:    String(r.plan || '').trim(),                                  // ルート案の名前・採用の印（カードの表示用）
          adopt:   r.adopt === 'adopt' || r.adopt === 'reject' ? r.adopt : '',
          segs:    Array.isArray(r.segs) ? r.segs.filter(x => x && typeof x === 'object').map(x => ({ mode: String(x.mode || ''), carrier: String(x.carrier || ''), etd: String(x.etd || '') })) : [],
        })).filter(r => r.pol || r.pod);
      }
    } catch (e) {}
    // 単一フィールドが未設定なら航路配列からフラット文字列を補完（DB列・検索用に従来通り維持）
    if (!pol && !pod && !carrier && routes.length) {
      pol     = routes.map(r => r.pol).filter(Boolean).join(', ');
      pod     = routes.map(r => r.pod).filter(Boolean).join(', ');
      carrier = routes.map(r => r.carrier).filter(Boolean).join(', ');
    }
    // 🔖 関連番号・メール件名（管理番号を取る前に始めた案件のフォロー用）
    let related = [];
    try {
      const rl = JSON.parse(f['qf-related-data'] || '[]');
      if (Array.isArray(rl)) {
        related = rl.map(e => ({ k: (e && (e.k === 'num' || e.k === 'mail')) ? e.k : 'other', v: String((e && e.v) || '').trim() }))
                    .filter(e => e.v);
      }
    } catch (e) {}
    return {
      related,
      ref:       (f['qf-ref']         || '').trim(),
      customer:  (f['qf-customer']    || '').trim(),
      person:    (f['qf-person']      || '').trim(),
      viaRaw:    f['qf-via'] || '',            // 取引のかたち（この見積だけ・deal-via.js）
      incoterms: (f['cond-incoterms'] || '').trim(),
      mode:      (f['cond-mode']      || '').trim(),
      pol, pod, carrier, routes,
      status:    (f['qf-status']      || '').trim(),
      received:  (f['qf-received']    || '').trim(),
      due:       (f['qf-due']         || '').trim(),
      subcons:   (window.quoteExtractSubcons ? window.quoteExtractSubcons(p.data) : []),
      // 案件名：「案件名」欄があればそれ、無ければ付箋（社内メモ）の1行目（2 通りの付け方）
      memo:      (f['qf-case-name']   || '').trim() || (f['qf-memo']        || '').trim().split('\n')[0].trim(),
    };
  }
  // チーム共有カードでも同じ表示にするため公開
  window.quotePresetMeta = _presetMeta;

  // ===== 進捗バー（プリセット管理モーダル） =====
  // ROW_CELL_FIELDS: ['cat','sv','tx','nm','pq','un','bq','pc','bc','pp','bp','cd','mk','nt']
  // cells[0]=checkbox, cells[2]=sv, cells[10]=pp, cells[13]=mk
  function _calcQuoteProgress(data) {
    var f  = (data && data.fields) || {};
    var dr = (data && Array.isArray(data.rows))
      ? data.rows.filter(function(r) { return r && r._type === 'data' && Array.isArray(r.cells); })
      : [];
    // Step1: 貿易条件＋輸送モード
    var s1 = Boolean((f['cond-incoterms'] || '').trim() && (f['cond-mode'] || '').trim());
    // Step2: 貨物情報（品名 or ルート）
    var cargo = (f['cond-cargo'] || '').trim();
    var hasRoute = Boolean((f['z2Pol'] || '').trim() || (f['z2Pod'] || '').trim());
    if (!hasRoute) { try { hasRoute = JSON.parse(f['z2-routes-data'] || '[]').length > 0; } catch(e) {} }
    var s2 = Boolean(cargo || hasRoute);
    // Step3: 仕入＝サブコン別の埋まり具合（サブ進捗）。sv ごとに pp>0 があれば「入力済み」
    var subs = {};
    dr.forEach(function(r) {
      var sv = (r.cells[2] || '').trim();
      if (!sv) return;
      if (!(sv in subs)) subs[sv] = false;
      if (parseFloat(r.cells[10]) > 0) subs[sv] = true;
    });
    var names = Object.keys(subs);
    var total = names.length;
    var filled = names.filter(function(n) { return subs[n]; }).length;
    var anyPp = dr.some(function(r) { return parseFloat(r.cells[10]) > 0; });
    var frac = total > 0 ? (filled / total) : (anyPp ? 1 : 0);   // 仕入のサブ進捗（0〜1）
    var s3 = total > 0 ? (filled === total) : anyPp;
    // Step4: のせ幅（mk>0 の行が1行以上）
    var s4 = dr.some(function(r) { return parseFloat(r.cells[13]) > 0; });
    // Step5: 出力済み（ステータス）
    var st = (f['qf-status'] || '').trim();
    var s5 = st === '提出済み' || st === '受注';
    return { steps: [s1, s2, s3, s4, s5], purchase: { total: total, filled: filled, frac: frac, names: names, subs: subs } };
  }

  var _QP_LABELS = ['条件', '貨物', '仕入', '利益', '出力'];
  var _QP_TITLES = ['貿易条件・輸送モード設定', '貨物情報入力', 'サブコン仕入れ値入力', 'のせ幅・売値設定', '見積書出力済み'];

  // 仕入ステップ：サブコンがあれば社数ぶんのセル＋「2/3」を表示（多いほど工数大が一目で分かる）
  function _purchaseStepHtml(pu) {
    if (!pu.total) {
      var ok = pu.frac >= 1;
      return '<span class="qp-step' + (ok ? ' qp-done' : '') + '" title="サブコン仕入れ値入力">仕入</span>';
    }
    var MAX = 6;
    var shown = pu.names.slice(0, MAX);
    var cells = shown.map(function(n) {
      var done = pu.subs[n];
      return '<span class="qp-sub' + (done ? ' is-done' : '') + '" title="' + escHtml(n) + '：' + (done ? '入力済み' : '未入力') + '"></span>';
    }).join('');
    var more = pu.names.length - shown.length;
    var allDone = pu.filled === pu.total;
    return '<span class="qp-step qp-step--sub' + (allDone ? ' qp-done' : (pu.filled > 0 ? ' qp-part' : '')) +
        '" title="仕入：' + pu.filled + '/' + pu.total + ' 社入力済み（サブコン数が多いほど工数大）">' +
      '<span class="qp-sub-label">仕入 ' + pu.filled + '/' + pu.total + '</span>' +
      '<span class="qp-sub-cells">' + cells + (more > 0 ? '<span class="qp-sub-more">+' + more + '</span>' : '') + '</span>' +
    '</span>';
  }

  function _progressBarHtml(data) {
    var pr = _calcQuoteProgress(data);
    var steps = pr.steps, pu = pr.purchase;
    var doneFloat = (steps[0] ? 1 : 0) + (steps[1] ? 1 : 0) + pu.frac + (steps[3] ? 1 : 0) + (steps[4] ? 1 : 0);
    var pct  = Math.round(doneFloat / 5 * 100);
    var doneN = steps.filter(Boolean).length;
    var dots = steps.map(function(ok, i) {
      if (i === 2) return _purchaseStepHtml(pu);
      return '<span class="qp-step' + (ok ? ' qp-done' : '') + '" title="' + _QP_TITLES[i] + '">' + _QP_LABELS[i] + '</span>';
    }).join('');
    return '<div class="quote-progress" title="進捗 ' + doneN + '/5 (' + pct + '%)">' +
      '<div class="qp-bar"><div class="qp-fill" style="width:' + pct + '%"></div></div>' +
      '<div class="qp-steps">' + dots + '</div>' +
    '</div>';
  }
  window.quoteProgressBarHtml = _progressBarHtml;
  window.quoteCalcProgress = _calcQuoteProgress;   // かんたん表示の道しるべ（js/ui-mode.js）が現在の入力状況を判定するのに使う

  // 航路表示の整形：複数航路は POL ごとにまとめて「POL → POD / POD …」を行単位で表示。
  // 1本・未設定はフラットな pol/pod にフォールバック。両モーダル（ブラウザ保存／チーム共有）で共用。
  function _routeGroups(meta) {
    const legs = (meta && Array.isArray(meta.routes)) ? meta.routes : [];
    if (legs.length >= 1) {
      const groups = [], idx = {};
      legs.forEach(lg => {
        const pol = (lg.pol || '').trim(), pod = (lg.pod || '').trim(), via = (lg.via || '').trim();
        if (!pol && !pod) return;
        if (!(pol in idx)) { idx[pol] = groups.length; groups.push({ pol, pods: [] }); }
        const key = pod + '|' + via;
        if (pod && !groups[idx[pol]].pods.some(p => (p.pod + '|' + p.via) === key)) groups[idx[pol]].pods.push({ pod, via });
      });
      if (groups.length) return groups;
    }
    const pol = ((meta && meta.pol) || '').trim(), pod = ((meta && meta.pod) || '').trim();
    if (!pol && !pod) return [];
    return [{ pol, pods: pod ? [{ pod, via: '' }] : [] }];
  }
  function quoteRouteHtml(meta, arrowClass) {
    const groups = _routeGroups(meta);
    if (!groups.length) return '';
    const arrow = '<span class="' + (arrowClass || 'preset-kv-arrow') + '">→</span>';
    const MAXP = 6;   // 1 グループあたりの POD 表示上限（超過は +N）
    return groups.map(g => {
      const shown = g.pods.slice(0, MAXP), more = g.pods.length - shown.length;
      const pods = shown.map(p =>
        (p.via ? '<span class="route-via" title="経由地（トランシップ等）">⚓経由 ' + escHtml(p.via) + '</span> ' + arrow + ' ' : '')
        + escHtml(p.pod)
      ).join(' <span class="route-sep">/</span> ')
                 + (more > 0 ? ' <span class="route-more">他' + more + '</span>' : '');
      const polH = g.pol ? escHtml(g.pol) : '';
      const body = (polH && pods) ? (polH + ' ' + arrow + ' ' + pods) : (polH || pods);
      return '<div class="route-line">' + body + '</div>';
    }).join('');
  }
  window.quoteRouteHtml = quoteRouteHtml;

  // ========== 行パターン（チェック行を保存・読込／Supabase チーム共有） ==========
  const ROW_PATTERN_KEY = 'quoteRowPatterns_v1';   // ← 旧localStorage（移行取り込み用に参照のみ）
  let _rowPatterns = [];                            // クラウドキャッシュ（id 付き）

  function _rpClient() { return (window.quoteCloudClient && window.quoteCloudClient()) || window.SupabaseClient || null; }
  function _rpUserEmail() {
    const u = window.quoteCloudUser && window.quoteCloudUser();
    return u ? (u.email || null) : null;
  }
  function _rpName(email) { return window.quoteDisplayName ? window.quoteDisplayName(email) : (email || '—'); }

  // クラウドから行パターンを取得してキャッシュ＋再描画
  async function loadRowPatternsFromCloud() {
    const wrap = document.getElementById('rowPatternListWrap');
    const db = _rpClient();
    if (!db || !_rpUserEmail()) {
      _rowPatterns = [];
      if (wrap) wrap.innerHTML = '<div class="preset-empty">☁️ ログインするとチームの保存パターンを利用できます<br><small style="color:#bbb;">ツールバーの「☁️ チーム共有」からログイン</small></div>';
      return;
    }
    if (wrap) wrap.innerHTML = '<div class="preset-empty">読み込み中…</div>';
    if (window.quoteLoadProfiles) { try { await window.quoteLoadProfiles(); } catch (e) {} }
    const { data, error } = await db.from('row_patterns').select('*').order('updated_at', { ascending: false });
    if (error) {
      if (wrap) wrap.innerHTML = '<div class="preset-empty">⚠️ 読み込みエラー：' + escHtml(error.message) + '</div>';
      return;
    }
    _rowPatterns = data || [];
    renderRowPatternList();
  }

  // チェック済み行のデータを抽出（通常行・リマーク行・小計行を含む）
  function _gatherCheckedRowsData() {
    const out = [];
    document.querySelectorAll('#tableBody tr .row-select-chk:checked').forEach(chk => {
      const tr = chk.closest('tr');
      if (!tr) return;
      if (tr.dataset.type === 'remark') {
        out.push({ _type: 'remark', text: tr.querySelector('.remark-row-input')?.value || '', internal: tr.dataset.internal === '1' });
        return;
      }
      if (tr.dataset.type === 'subtotal') {
        out.push({ _type: 'subtotal', label: tr.querySelector('.subtotal-label')?.value || '' });
        return;
      }
      const id = tr.id.replace('row-', '');
      const g = sid => document.getElementById(sid + '-' + id);
      out.push({
        _type: 'data',
        cat:   g('cat')?.value || '',
        name:  g('nm')?.value || '',
        taxed: g('tx')?.checked || false,
        pq:    g('pq')?.value || '',
        un:    g('un')?.value || '',
        pc:    g('pc')?.value || 'JPY',
        pp:    g('pp')?.value || '',
        bq:    g('bq')?.value || '',
        bc:    g('bc')?.value || 'JPY',
        bp:    g('bp')?.value || '',
        mk:    g('mk')?.value || '',
        note:  g('nt')?.value || '',
        sv:    g('sv')?.value || '',
      });
    });
    return out;
  }

  // メール取込画面など、現在の見積テーブル以外から渡された行データを保存する場合に使う
  // （null なら openRowPatternMgr() 経由の通常フロー＝現在のテーブルのチェック行を保存）
  let _pendingPatternRows = null;

  function openRowPatternMgr() {
    const inp = document.getElementById('rowPatternNameInput');
    if (inp && !inp.value) {
      const d = new Date();
      const pad = n => String(n).padStart(2, '0');
      inp.value = `パターン_${pad(d.getMonth()+1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
    }
    document.getElementById('rowPatternModal').classList.add('open');
    loadRowPatternsFromCloud();
    setTimeout(() => inp?.focus(), 50);
  }

  // 外部（メール取込のグループ登録等）から行データを渡してパターン保存モーダルを開く
  function openRowPatternMgrWithRows(rows, defaultName) {
    _pendingPatternRows = rows;
    const inp = document.getElementById('rowPatternNameInput');
    if (inp) inp.value = defaultName || '';
    const noteInp = document.getElementById('rowPatternNoteInput');
    if (noteInp) noteInp.value = '';
    document.getElementById('rowPatternModal').classList.add('open');
    loadRowPatternsFromCloud();
    setTimeout(() => inp?.focus(), 50);
  }
  window.openRowPatternMgrWithRows = openRowPatternMgrWithRows;

  function closeRowPatternMgr() {
    document.getElementById('rowPatternModal').classList.remove('open');
    _pendingPatternRows = null;
  }

  async function saveRowPatternFromChecked() {
    const rows = _pendingPatternRows || _gatherCheckedRowsData();
    if (!rows.length) {
      quoteShowToast('⚠️ 保存する行のチェックボックスを選択してください', 'warn', 3000);
      return;
    }
    const nameInp = document.getElementById('rowPatternNameInput');
    const noteInp = document.getElementById('rowPatternNoteInput');
    const name = (nameInp?.value || '').trim();
    if (!name) {
      quoteShowToast('⚠️ パターン名を入力してください', 'warn');
      nameInp?.focus();
      return;
    }
    const note = (noteInp?.value || '').trim();
    const db = _rpClient();
    const email = _rpUserEmail();
    if (!db || !email) { quoteShowToast('⚠️ チーム共有にはログインが必要です', 'warn', 3500); return; }

    // 同名は上書き、無ければ新規（チーム全員で共有）
    const exist = _rowPatterns.find(p => p.name === name);
    let res;
    if (exist) {
      if (!confirm(`「${name}」を上書きしますか？（チーム全員に反映されます）`)) return;
      res = await db.from('row_patterns')
        .update({ rows, note, updated_by: email, updated_at: new Date().toISOString() })
        .eq('id', exist.id);
    } else {
      res = await db.from('row_patterns')
        .insert({ name, rows, note, created_by: email, updated_by: email });
    }
    if (res.error) { quoteShowToast('⚠️ 保存に失敗：' + res.error.message, 'warn', 6000); return; }
    if (nameInp) nameInp.value = '';
    if (noteInp) noteInp.value = '';
    _pendingPatternRows = null;
    await loadRowPatternsFromCloud();
    quoteShowToast(`💾 行パターン「${name}」を保存（${rows.length}行・チーム共有）`, 'success');
  }

  // 行データ配列を現在のテーブルに挿入（挿入位置セレクトを尊重）。posLabel を返す。
  function _insertPatternRows(patternRows) {
    // 行を 1 本足すたびに表全体の集計が走らないよう一括扱いにする
    // （末尾の updateSubtotalRows / updateTotals で 1 回だけ反映）
    window.beginQuoteBulkUpdate();
    try { return _insertPatternRowsInner(patternRows); }
    finally {
      window.endQuoteBulkUpdate();
      if (typeof updateSubtotalRows === 'function') updateSubtotalRows();
      updateTotals();
      // 挿入した行をサブコン／パターンのグループへ反映（_insertPatternRowsAt と揃える）
      if (typeof renderSubconGroups === 'function') renderSubconGroups();
    }
  }

  function _insertPatternRowsInner(patternRows) {
    const pos = document.getElementById('rowPatternInsertPos')?.value || 'end';
    const tbody = document.getElementById('tableBody');
    let anchor = null;
    let posLabel = '末尾';
    if (pos === 'selected') {
      const checked = document.querySelectorAll('#tableBody tr .row-select-chk:checked');
      if (!checked.length) {
        quoteShowToast('⚠️ 挿入位置「選択行の下」が選ばれていますがチェック行がありません。末尾に追加します', 'warn', 3500);
      } else {
        const lastTr = checked[checked.length - 1].closest('tr');
        anchor = lastTr?.nextSibling || null;
        posLabel = '選択行の下';
      }
    } else if (pos === 'top') {
      anchor = tbody.querySelector('tr') || null;
      posLabel = '先頭';
    }

    (patternRows || []).forEach(rd => {
      if (rd._type === 'remark') {
        insertRemarkRow(null, { noFocus: true, internal: rd.internal });
        const allTrs = document.querySelectorAll('#tableBody tr');
        const tr = allTrs[allTrs.length - 1];
        if (!tr) return;
        if (anchor) tbody.insertBefore(tr, anchor);
        const inp = tr.querySelector('.remark-row-input');
        if (inp) inp.value = rd.text || '';
        return;
      }
      if (rd._type === 'subtotal') {
        insertSubtotalRow(null);
        const allTrs = document.querySelectorAll('#tableBody tr');
        const tr = allTrs[allTrs.length - 1];
        if (!tr) return;
        if (anchor) tbody.insertBefore(tr, anchor);
        const lbl = tr.querySelector('.subtotal-label');
        if (lbl) lbl.value = rd.label || '';
        updateSubtotalRows();
        return;
      }
      addRow();
      const trs = document.querySelectorAll('#tableBody tr');
      const tr = trs[trs.length - 1];
      if (!tr) return;
      if (anchor) tbody.insertBefore(tr, anchor);
      const id = tr.id.replace('row-', '');
      const set = (sid, val, kind) => {
        const el = document.getElementById(sid + '-' + id);
        if (!el) return;
        if (kind === 'check') el.checked = !!val;
        else el.value = val ?? '';
      };
      set('cat', rd.cat);
      set('nm',  rd.name);
      set('tx',  rd.taxed, 'check');
      set('pq',  rd.pq);
      set('un',  rd.un);
      set('pc',  rd.pc);
      set('pp',  rd.pp);
      set('bq',  rd.bq);
      set('bc',  rd.bc);
      set('bp',  rd.bp);
      set('mk',  rd.mk);
      set('nt',  rd.note);
      set('sv',  rd.sv);
      if (rd.vf) set('vf', rd.vf);   // 適用期間（サーチャージ等）。無指定時は上書きしない
      if (rd.vt) set('vt', rd.vt);
      if (typeof toggleTax === 'function') toggleTax(id);
      checkUnfilled(id);
      onCatChange(id);
      onPay(id);
    });
    // 集計は呼び出し元（_insertPatternRows）で一括処理の外に出してから行う
    return posLabel;
  }

  // 行データ配列を指定 <tr> の直前に挿入（ドラッグ＆ドロップ用）。anchorTr=null で末尾。
  function _insertPatternRowsAt(patternRows, anchorTr) {
    const tbody = document.getElementById('tableBody');
    if (!tbody) return;
    // 行を 1 本足すたびに表全体の集計が走らないよう一括扱いにする
    // （末尾の updateSubtotalRows / updateTotals / renderSubconGroups で 1 回だけ反映）
    window.beginQuoteBulkUpdate();
    try { _insertPatternRowsAtInner(patternRows, anchorTr, tbody); }
    finally { window.endQuoteBulkUpdate(); }
    if (typeof updateSubtotalRows === 'function') updateSubtotalRows();
    updateTotals();
    if (typeof renderSubconGroups === 'function') renderSubconGroups();
  }

  function _insertPatternRowsAtInner(patternRows, anchorTr, tbody) {
    (patternRows || []).forEach(rd => {
      if (rd._type === 'remark') {
        insertRemarkRow(null, { noFocus: true, internal: rd.internal });
        const allTrs = document.querySelectorAll('#tableBody tr');
        const tr = allTrs[allTrs.length - 1];
        if (!tr) return;
        if (anchorTr) tbody.insertBefore(tr, anchorTr);
        const inp = tr.querySelector('.remark-row-input');
        if (inp) inp.value = rd.text || '';
        return;
      }
      if (rd._type === 'subtotal') {
        insertSubtotalRow(null);
        const allTrs = document.querySelectorAll('#tableBody tr');
        const tr = allTrs[allTrs.length - 1];
        if (!tr) return;
        if (anchorTr) tbody.insertBefore(tr, anchorTr);
        const lbl = tr.querySelector('.subtotal-label');
        if (lbl) lbl.value = rd.label || '';
        updateSubtotalRows();
        return;
      }
      addRow();
      const trs = document.querySelectorAll('#tableBody tr');
      const tr = trs[trs.length - 1];
      if (!tr) return;
      if (anchorTr) tbody.insertBefore(tr, anchorTr);
      const id = tr.id.replace('row-', '');
      const set = (sid, val, kind) => {
        const el = document.getElementById(sid + '-' + id);
        if (!el) return;
        if (kind === 'check') el.checked = !!val;
        else el.value = val ?? '';
      };
      set('cat', rd.cat);
      set('nm',  rd.name);
      set('tx',  rd.taxed, 'check');
      set('pq',  rd.pq);
      set('un',  rd.un);
      set('pc',  rd.pc);
      set('pp',  rd.pp);
      set('bq',  rd.bq);
      set('bc',  rd.bc);
      set('bp',  rd.bp);
      set('mk',  rd.mk);
      set('nt',  rd.note);
      set('sv',  rd.sv);
      if (rd.vf) set('vf', rd.vf);   // 適用期間（サーチャージ等）。無指定時は上書きしない
      if (rd.vt) set('vt', rd.vt);
      if (typeof toggleTax === 'function') toggleTax(id);
      checkUnfilled(id);
      onCatChange(id);
      onPay(id);
    });
    // 集計・再描画は呼び出し元（_insertPatternRowsAt）で一括処理の外に出してから行う
  }
  window._insertPatternRows   = _insertPatternRows;
  window._insertPatternRowsAt = _insertPatternRowsAt;

  function loadRowPattern(id) {
    const p = _rowPatterns.find(x => x.id === id);
    if (!p) return;
    const posLabel = _insertPatternRows(p.rows);
    closeRowPatternMgr();
    quoteShowToast(`📂 「${p.name}」の ${p.rows.length} 行を${posLabel}に挿入しました`, 'success');
  }

  async function deleteRowPattern(id) {
    const p = _rowPatterns.find(x => x.id === id);
    if (!p) return;
    if (!confirm(`行パターン「${p.name}」を削除しますか？（チーム全員から削除されます）`)) return;
    const db = _rpClient();
    if (!db) return;
    const { error } = await db.from('row_patterns').delete().eq('id', p.id);
    if (error) { quoteShowToast('⚠️ 削除に失敗：' + error.message, 'warn', 6000); return; }
    await loadRowPatternsFromCloud();
    quoteShowToast(`🗑️ 「${p.name}」を削除しました`, 'info');
  }

  // ===== 行パターン：ファイルへの書き出し（クラウドキャッシュから） =====
  window.exportRowPatterns = function() {
    const patterns = _rowPatterns;
    if (!patterns.length) {
      quoteShowToast('⚠️ 保存済みの行パターンがありません', 'warn');
      return;
    }
    const payload = {
      _type:      'rowPatterns',
      _version:   2,
      _app:       'フォワーダー支援ツール',
      exportedAt: new Date().toISOString(),
      patterns:   patterns.map(p => ({ name: p.name, note: p.note || '', rows: p.rows || [], links: p.links || [] })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    const d    = new Date();
    const pad  = n => String(n).padStart(2, '0');
    a.download = `行パターン_${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}.json`;
    a.click();
    URL.revokeObjectURL(url);
    quoteShowToast(`📤 ${patterns.length} 件の行パターンを書き出しました`, 'success');
  };

  // ===== 行パターン：ファイルからの読み込み（クラウドへ取り込み） =====
  window.importRowPatternsFile = function(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (!file.name.endsWith('.json')) {
      quoteShowToast('⚠️ .json ファイルを選択してください', 'error');
      return;
    }
    const db = _rpClient();
    const email = _rpUserEmail();
    if (!db || !email) { quoteShowToast('⚠️ 取り込みにはログインが必要です', 'warn', 3500); return; }
    const reader = new FileReader();
    reader.onload = async function(e) {
      let data;
      try { data = JSON.parse(e.target.result); }
      catch(err) { quoteShowToast('⚠️ ファイルの解析に失敗しました: ' + err.message, 'error'); return; }
      if (data._type !== 'rowPatterns' || !Array.isArray(data.patterns)) {
        quoteShowToast('⚠️ 行パターンのファイルではありません', 'error');
        return;
      }
      const incoming = data.patterns.filter(p => p && p.name && Array.isArray(p.rows));
      if (!incoming.length) { quoteShowToast('ℹ️ 有効なパターンが含まれていません', 'info'); return; }
      const existNames = new Set(_rowPatterns.map(p => p.name));
      const dup = incoming.filter(p => existNames.has(p.name));
      if (!confirm(`${incoming.length} 件をチーム共有に取り込みます。` +
          (dup.length ? `\n▲ 同名 ${dup.length} 件は上書きされます。` : '') + '\n\n続けますか？')) return;
      let ok = 0;
      for (const p of incoming) {
        const exist = _rowPatterns.find(x => x.name === p.name);
        const res = exist
          ? await db.from('row_patterns').update({ rows: p.rows, note: p.note || '', updated_by: email, updated_at: new Date().toISOString() }).eq('id', exist.id)
          : await db.from('row_patterns').insert({ name: p.name, rows: p.rows, note: p.note || '', created_by: email, updated_by: email });
        if (!res.error) ok++;
      }
      await loadRowPatternsFromCloud();
      quoteShowToast(`📥 ${ok} 件の行パターンを取り込みました`, 'success');
    };
    reader.readAsText(file, 'utf-8');
  };

  // 行パターン内の1行を一覧用ラベルに整形（種別アイコン＋カテゴリ＋名称＋単価）
  function _rpRowLabel(rd) {
    if (!rd) return '';
    if (rd._type === 'remark')
      return '<span class="rp-row-ic">📝</span><span class="rp-row-nm">' +
        (escHtml(rd.text) || '<i class="rp-row-empty">（空のリマーク）</i>') + '</span>';
    if (rd._type === 'subtotal')
      return '<span class="rp-row-ic">Σ</span><span class="rp-row-nm">' +
        (escHtml(rd.label) || '小計') + '</span>';
    const cats = (typeof getAllCategories === 'function') ? getAllCategories() : [];
    const catLbl = (cats.find(c => c.value === rd.cat) || {}).label || '';
    const catH = catLbl ? '<span class="rp-row-cat">' + escHtml(catLbl) + '</span>' : '';
    const nmH  = '<span class="rp-row-nm">' +
      (escHtml(rd.name) || '<i class="rp-row-empty">（名称なし）</i>') + '</span>';
    const price = rd.bp || rd.pp;
    const cur   = rd.bp ? (rd.bc || '') : (rd.pc || '');
    const prH   = price ? '<span class="rp-row-price">' + escHtml(cur) + ' ' + escHtml(price) + '</span>' : '';
    return catH + nmH + prH;
  }

  // 全選択トグル（同じカード内の明細チェックを一括）
  function rpToggleAllRows(allChk) {
    const card = allChk.closest('.rp-card');
    if (!card) return;
    card.querySelectorAll('.rp-row-chk').forEach(c => { c.checked = allChk.checked; });
  }
  window.rpToggleAllRows = rpToggleAllRows;

  // 選択した明細だけを挿入（挿入位置セレクトを尊重）
  function insertSelectedPatternRows(id) {
    const p = _rowPatterns.find(x => x.id === id);
    if (!p) return;
    const sel  = (window.CSS && CSS.escape) ? CSS.escape(id) : id;
    const card = document.querySelector('.rp-card[data-pid="' + sel + '"]');
    if (!card) return;
    const idxs = Array.from(card.querySelectorAll('.rp-row-chk:checked'))
      .map(c => parseInt(c.dataset.idx, 10));
    if (!idxs.length) { quoteShowToast('⚠️ 挿入する明細を1つ以上選択してください', 'warn', 3000); return; }
    const subset = idxs.map(i => p.rows[i]).filter(Boolean);
    const posLabel = _insertPatternRows(subset);
    closeRowPatternMgr();
    quoteShowToast(`📂 「${p.name}」から ${subset.length} 行を${posLabel}に挿入しました`, 'success');
  }
  window.insertSelectedPatternRows = insertSelectedPatternRows;

  // ===== 行パターン：編集（名前・メモ・参照URL・明細） =====
  let _rpEdit = null;   // 編集中の作業オブジェクト { id, name, note, links:[{label,url}], rows:[] }

  function _rpLinkHost(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return url; }
  }

  function openRowPatternEdit(id) {
    const p = _rowPatterns.find(x => x.id === id);
    if (!p) return;
    _rpEdit = {
      id:    p.id,
      name:  p.name || '',
      note:  p.note || '',
      links: Array.isArray(p.links) ? p.links.map(l => ({ label: l.label || '', url: l.url || '' })) : [],
      rows:  Array.isArray(p.rows)  ? p.rows.map(r => Object.assign({}, r)) : [],
    };
    const nm = document.getElementById('rpEditName'); if (nm) nm.value = _rpEdit.name;
    const nt = document.getElementById('rpEditNote'); if (nt) nt.value = _rpEdit.note;
    _rpEditRenderLinks();
    _rpEditRenderRows();
    document.getElementById('rpEditOverlay')?.classList.add('open');
  }
  function closeRowPatternEdit() {
    document.getElementById('rpEditOverlay')?.classList.remove('open');
    _rpEdit = null;
  }

  function rpEditAddLink()      { if (_rpEdit) { _rpEdit.links.push({ label: '', url: '' }); _rpEditRenderLinks(); } }
  function rpEditRemoveLink(i)  { if (_rpEdit) { _rpEdit.links.splice(i, 1); _rpEditRenderLinks(); } }
  function rpEditSetLink(i, key, val) { if (_rpEdit && _rpEdit.links[i]) _rpEdit.links[i][key] = val; }
  function _rpEditRenderLinks() {
    const box = document.getElementById('rpEditLinks');
    if (!box || !_rpEdit) return;
    if (!_rpEdit.links.length) {
      box.innerHTML = '<div class="rp-edit-empty">URL未登録。「＋ URLを追加」で参照元を登録できます</div>';
      return;
    }
    box.innerHTML = _rpEdit.links.map((l, i) =>
      '<div class="rp-edit-link-row">' +
        '<input type="text" class="rp-edit-link-label" placeholder="ラベル（例：料率表）" value="' + escHtml(l.label) + '" oninput="rpEditSetLink(' + i + ',\'label\',this.value)">' +
        '<input type="url" class="rp-edit-link-url" placeholder="https://…" value="' + escHtml(l.url) + '" oninput="rpEditSetLink(' + i + ',\'url\',this.value)">' +
        '<button type="button" class="btn-preset-del" onclick="rpEditRemoveLink(' + i + ')" title="このURLを削除">✕</button>' +
      '</div>').join('');
  }

  function rpEditDeleteRow(i) { if (_rpEdit) { _rpEdit.rows.splice(i, 1); _rpEditRenderRows(); } }
  function rpEditMoveRow(i, dir) {
    if (!_rpEdit) return;
    const j = i + dir;
    if (j < 0 || j >= _rpEdit.rows.length) return;
    const t = _rpEdit.rows[i]; _rpEdit.rows[i] = _rpEdit.rows[j]; _rpEdit.rows[j] = t;
    _rpEditRenderRows();
  }
  // セル値の更新（再描画しない＝入力フォーカスを保持）
  function rpEditSetCell(i, key, val) { if (_rpEdit && _rpEdit.rows[i]) _rpEdit.rows[i][key] = val; }
  // 明細を新規追加（費用行／リマーク／小計）
  function rpEditAddRow(type) {
    if (!_rpEdit) return;
    let row;
    if (type === 'remark')        row = { _type: 'remark', text: '', internal: false };
    else if (type === 'subtotal') row = { _type: 'subtotal', label: '' };
    else row = { _type: 'data', cat: '', name: '', taxed: false, pq: '', un: '',
                 pc: 'JPY', pp: '', bq: '', bc: 'JPY', bp: '', mk: '', note: '', sv: '' };
    _rpEdit.rows.push(row);
    _rpEditRenderRows();
    const box = document.getElementById('rpEditRows');
    box?.querySelector('.rp-edit-row:last-child .rp-er-name')?.focus();
  }

  // 1明細ぶんのインライン編集UI
  function _rpEditRowEditor(rd, i, last) {
    const acts =
      '<span class="rp-er-acts">' +
        '<button type="button" onclick="rpEditMoveRow(' + i + ',-1)" title="上へ"' + (i === 0 ? ' disabled' : '') + '>▲</button>' +
        '<button type="button" onclick="rpEditMoveRow(' + i + ',1)" title="下へ"' + (i === last ? ' disabled' : '') + '>▼</button>' +
        '<button type="button" class="btn-preset-del" onclick="rpEditDeleteRow(' + i + ')" title="この明細を削除">✕</button>' +
      '</span>';
    if (rd._type === 'remark') {
      return '<div class="rp-edit-row rp-er--remark">' +
        '<span class="rp-er-ic">📝</span>' +
        '<input type="text" class="rp-er-name" placeholder="リマーク文" value="' + escHtml(rd.text || '') + '" oninput="rpEditSetCell(' + i + ',\'text\',this.value)">' +
        '<label class="rp-er-chk" title="社内用（客先出力に含めない）"><input type="checkbox"' + (rd.internal ? ' checked' : '') + ' onchange="rpEditSetCell(' + i + ',\'internal\',this.checked)">社内</label>' +
        acts +
      '</div>';
    }
    if (rd._type === 'subtotal') {
      return '<div class="rp-edit-row rp-er--subtotal">' +
        '<span class="rp-er-ic">Σ</span>' +
        '<input type="text" class="rp-er-name" placeholder="小計ラベル" value="' + escHtml(rd.label || '') + '" oninput="rpEditSetCell(' + i + ',\'label\',this.value)">' +
        acts +
      '</div>';
    }
    // data 行：カテゴリ・品目名・単位・課税／仕入(単価・通貨)・売上(単価・通貨)・備考
    return '<div class="rp-edit-row rp-er--data">' +
      '<div class="rp-er-l1">' +
        '<select class="rp-er-cat" onchange="rpEditSetCell(' + i + ',\'cat\',this.value)">' + catOpts(rd.cat || '') + '</select>' +
        '<input type="text" class="rp-er-name" placeholder="品目名" value="' + escHtml(rd.name || '') + '" oninput="rpEditSetCell(' + i + ',\'name\',this.value)">' +
        '<select class="rp-er-unit" title="単位" onchange="rpEditSetCell(' + i + ',\'un\',this.value)">' + unitOpts(rd.un || '') + '</select>' +
        '<label class="rp-er-chk" title="課税対象"><input type="checkbox"' + (rd.taxed ? ' checked' : '') + ' onchange="rpEditSetCell(' + i + ',\'taxed\',this.checked)">税</label>' +
        acts +
      '</div>' +
      '<div class="rp-er-l2">' +
        '<span class="rp-er-grp rp-er-grp--cost">仕</span>' +
        '<input type="text" inputmode="decimal" class="rp-er-num" placeholder="単価" value="' + escHtml(rd.pp || '') + '" oninput="rpEditSetCell(' + i + ',\'pp\',this.value)">' +
        '<select class="rp-er-cur" onchange="rpEditSetCell(' + i + ',\'pc\',this.value)">' + curOpts(rd.pc || 'JPY') + '</select>' +
        '<span class="rp-er-grp rp-er-grp--sell">売</span>' +
        '<input type="text" inputmode="decimal" class="rp-er-num" placeholder="単価" value="' + escHtml(rd.bp || '') + '" oninput="rpEditSetCell(' + i + ',\'bp\',this.value)">' +
        '<select class="rp-er-cur" onchange="rpEditSetCell(' + i + ',\'bc\',this.value)">' + curOpts(rd.bc || 'JPY') + '</select>' +
        '<input type="text" class="rp-er-note" placeholder="備考" value="' + escHtml(rd.note || '') + '" oninput="rpEditSetCell(' + i + ',\'note\',this.value)">' +
      '</div>' +
    '</div>';
  }
  function _rpEditRenderRows() {
    const box = document.getElementById('rpEditRows');
    const cnt = document.getElementById('rpEditRowCount');
    if (!box || !_rpEdit) return;
    if (cnt) cnt.textContent = _rpEdit.rows.length + '行';
    if (!_rpEdit.rows.length) {
      box.innerHTML = '<div class="rp-edit-empty">明細がありません。下のボタンで追加してください（保存には最低1行必要）</div>';
      return;
    }
    const last = _rpEdit.rows.length - 1;
    box.innerHTML = _rpEdit.rows.map((rd, i) => _rpEditRowEditor(rd, i, last)).join('');
  }

  async function saveRowPatternEdit() {
    if (!_rpEdit) return;
    const name = (document.getElementById('rpEditName')?.value || '').trim();
    const note = (document.getElementById('rpEditNote')?.value || '').trim();
    if (!name) { quoteShowToast('⚠️ パターン名を入力してください', 'warn'); return; }
    if (!_rpEdit.rows.length) { quoteShowToast('⚠️ 明細が0行です。最低1行は残してください', 'warn', 3500); return; }
    if (_rowPatterns.find(p => p.name === name && p.id !== _rpEdit.id)) {
      quoteShowToast('⚠️ 同名のパターンが既にあります。別名にしてください', 'warn', 3500); return;
    }
    // URL整理：URL空は除外、危険スキームは除外、スキーム無しは https:// 補完
    const links = _rpEdit.links
      .map(l => ({ label: (l.label || '').trim(), url: (l.url || '').trim() }))
      .filter(l => l.url && !/^\s*(javascript|data|vbscript):/i.test(l.url))
      .map(l => ({ label: l.label, url: /^https?:\/\//i.test(l.url) ? l.url : 'https://' + l.url }));
    const db = _rpClient();
    const email = _rpUserEmail();
    if (!db || !email) { quoteShowToast('⚠️ チーム共有にはログインが必要です', 'warn', 3500); return; }
    const base = { name, note, rows: _rpEdit.rows, updated_by: email, updated_at: new Date().toISOString() };
    let { error } = await db.from('row_patterns').update(Object.assign({ links }, base)).eq('id', _rpEdit.id);
    if (error && /links/.test(error.message || '')) {   // links 列が未マイグレーションでも保存は通す
      ({ error } = await db.from('row_patterns').update(base).eq('id', _rpEdit.id));
      if (!error) quoteShowToast('💾 保存しました（URLは links 列の追加SQL適用後に保存できます）', 'warn', 5500);
    }
    if (error) { quoteShowToast('⚠️ 保存に失敗：' + error.message, 'warn', 6000); return; }
    closeRowPatternEdit();
    await loadRowPatternsFromCloud();
    quoteShowToast(`✅ 「${name}」を更新しました（チームに反映）`, 'success');
  }

  function renderRowPatternList() {
    const wrap = document.getElementById('rowPatternListWrap');
    if (!wrap) return;
    if (!_rowPatterns.length) {
      wrap.innerHTML = '<div class="preset-empty">保存済みの行パターンはありません<br><small style="color:#bbb;">行をチェックして上のフォームから保存できます</small></div>';
      return;
    }
    wrap.innerHTML = _rowPatterns.map(p => {
      const ts = p.updated_at
        ? new Date(p.updated_at).toLocaleString('ja-JP', { month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' })
        : '';
      const who = _rpName(p.updated_by || p.created_by);
      const n = (p.rows && p.rows.length) || 0;
      const noteHtml = p.note
        ? '<div class="rp-note"><span class="rp-note-lbl">📝 メモ</span>' + escHtml(p.note) + '</div>'
        : '';
      const rowsHtml = (p.rows || []).map((rd, i) =>
        '<label class="rp-row-item">' +
          '<input type="checkbox" class="rp-row-chk" data-idx="' + i + '" checked>' +
          _rpRowLabel(rd) +
        '</label>').join('');
      const detailHtml = n
        ? '<details class="rp-detail">' +
            '<summary class="rp-detail-sum">📋 明細を選んで挿入</summary>' +
            '<div class="rp-detail-tools">' +
              '<label class="rp-allsel"><input type="checkbox" class="rp-row-allchk" checked onchange="rpToggleAllRows(this)"> すべて</label>' +
              '<button class="btn-preset-load rp-ins-sel" onclick="insertSelectedPatternRows(\'' + p.id + '\')">選択行を挿入</button>' +
            '</div>' +
            '<div class="rp-row-list">' + rowsHtml + '</div>' +
          '</details>'
        : '';
      const links = Array.isArray(p.links) ? p.links.filter(l => l && l.url && /^https?:\/\//i.test(l.url)) : [];
      const linksHtml = links.length
        ? '<div class="rp-links">' + links.map(l =>
            '<a class="rp-link-chip" href="' + escHtml(l.url) + '" target="_blank" rel="noopener noreferrer" title="' + escHtml(l.url) + '">🔗 ' +
              escHtml(l.label || _rpLinkHost(l.url)) + '</a>').join('') + '</div>'
        : '';
      return '<div class="rp-card" data-pid="' + escHtml(p.id) + '">' +
        '<div class="rp-head">' +
          '<span class="rp-name" title="' + escHtml(p.name) + '">' + escHtml(p.name) + '</span>' +
          '<span class="rp-rowcount">' + n + '行</span>' +
          '<button class="btn-preset-load" onclick="loadRowPattern(\'' + p.id + '\')" title="全' + n + '行を挿入">＋ 全挿入</button>' +
          '<button class="btn-preset-edit" onclick="openRowPatternEdit(\'' + p.id + '\')" title="編集（名前・メモ・URL・明細）">✎</button>' +
          '<button class="btn-preset-del"  onclick="deleteRowPattern(\'' + p.id + '\')" title="削除（チーム全員から消えます）">✕</button>' +
        '</div>' +
        noteHtml +
        linksHtml +
        detailHtml +
        '<div class="rp-meta">✏️ ' + escHtml(who) + '・最終更新 ' + ts + '</div>' +
      '</div>';
    }).join('');
  }

  // ========== ファイル出力・読込 ==========

  function exportToFile() {
    // 基本データ収集
    const base = gatherAllData();

    // calc行データを収集（IDがなくクラスのみのため個別取得）
    const calcRows = [];
    document.querySelectorAll('#calcBody tr').forEach(tr => {
      calcRows.push({
        pcs: tr.querySelector('.calc-pcs')?.value ?? '',
        pkg: tr.querySelector('.calc-pkg')?.value ?? '',
        l:   tr.querySelector('.calc-l')?.value   ?? '',
        w:   tr.querySelector('.calc-w')?.value   ?? '',
        h:   tr.querySelector('.calc-h')?.value   ?? '',
        kg:  tr.querySelector('.calc-kg')?.value  ?? '',
        stack: tr.querySelector('.calc-stack')?.value ?? ''
      });
    });

    // ファイル名生成（REF_引き合い元_担当.json）
    const fname = buildFileName('json');

    const payload = {
      _version: 1,
      _app: 'フォワーダー支援',
      exportedAt: new Date().toISOString(),
      _rowFormat: base._rowFormat,
      fields: base.fields,
      rows: base.rows,
      calcRows
    };

    // ダウンロード
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = fname;
    a.click();
    URL.revokeObjectURL(url);
    quoteShowToast('📤 ファイルを出力しました: ' + fname, 'success');
  }

  function importFromFile(event) {
    const file = event.target.files[0];
    event.target.value = ''; // 同じファイルの再選択を可能にする
    if (!file) return;
    if (!file.name.endsWith('.json')) {
      quoteShowToast('⚠️ .json ファイルを選択してください', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = function(e) {
      let data;
      try { data = JSON.parse(e.target.result); }
      catch(err) { alert('ファイルの読み込みに失敗しました。\n' + err.message); return; }

      // 既知アプリ名の許可リスト（旧名「見積支援ツール」→現名「フォワーダー支援」の移行に対応）
      const VALID_APP_NAMES = ['見積支援ツール', 'フォワーダー支援', 'フォワーダー支援ツール'];
      if (!data._version || !VALID_APP_NAMES.includes(data._app)) {
        if (!confirm('このファイルは別のアプリから作成された可能性があります。\n続行しますか？')) return;
      }

      const exportedAt = data.exportedAt
        ? new Date(data.exportedAt).toLocaleString('ja-JP')
        : '不明';
      if (!confirm('出力日時: ' + exportedAt + '\n\n現在のデータを上書きして読み込みますか？')) return;

      // 旧形式（sv 末尾）を新形式（sv@2）へ
      if (typeof migrateRowCells === 'function') data = migrateRowCells(data);

      // ---- フォーム復元 ----
      Object.entries(data.fields || {}).forEach(([id, val]) => {
        const el = document.getElementById(id);
        if (!el) return;
        if (el.type === 'checkbox') el.checked = val;
        else el.value = val;
      });

      // ---- 見積テーブル行復元 ----
      // ※ _rebuildTable を使う（v3形式・subtotal/remark行・checkboxに正しく対応）
      if (typeof migrateRowCells === 'function') data = migrateRowCells(data);
      _rebuildTable(data);
      if (typeof _restoreUiState === 'function') _restoreUiState(data.fields);

      // ---- doneボタン状態（廃止）：旧 JSON との互換のため doneStates は読み飛ばす ----

      // ---- calc行復元（旧サイズ計算パネル。無い環境ではスキップ） ----
      if (document.getElementById('calcBody')) {
      document.getElementById('calcBody').innerHTML = '';
      calcRowCount = 0;
      (data.calcRows || []).forEach(row => {
        _legacyAddCalcRow();
        const tr = document.getElementById('calcBody').lastElementChild;
        if (!tr) return;
        if (row.pcs !== '') tr.querySelector('.calc-pcs').value   = row.pcs;
        if (row.pkg)        tr.querySelector('.calc-pkg').value   = row.pkg;
        if (row.l   !== '') tr.querySelector('.calc-l').value     = row.l;
        if (row.w   !== '') tr.querySelector('.calc-w').value     = row.w;
        if (row.h   !== '') tr.querySelector('.calc-h').value     = row.h;
        if (row.kg  !== '') tr.querySelector('.calc-kg').value    = row.kg;
        if (row.stack)      tr.querySelector('.calc-stack').value = row.stack;
      });
      }

      // ---- グレーアウト状態更新 ----
      document.querySelectorAll('#tableBody tr').forEach(tr => {
        const nm = tr.querySelector('[data-field="nm"]');
        if (nm) checkUnfilled(nm.id.replace('nm-', ''));
      });
      // ---- UI更新 ----
      updateTotals();
      calcLiveUpdate();
      updateRouteModeIcon();
      if (typeof syncHazmatPanel === 'function') syncHazmatPanel();
      if (typeof syncMultiEntryFields === 'function') syncMultiEntryFields();
      if (typeof window.updateSectionSummaries === 'function') window.updateSectionSummaries();
      if (typeof window.renderQuoteMilestones === 'function') window.renderQuoteMilestones();
      quoteShowToast('📥 ファイルを読み込みました', 'success');
      showSaveStatus('📥 ファイル読込完了');
    };
    reader.readAsText(file, 'utf-8');
  }

  // ========== スコーププリセット ダイアログ ==========

  function openScopePresetDlg(scope) {
    _presetPendingScope = scope;
    const presets = SCOPE_PRESETS[scope] || [];
    const scopeLabels = {
      domestic: '🏠 国内のみ',
      export:   '📤 輸出',
      import:   '📥 輸入',
      dtd:      '🌐 Door to Door',
    };
    const title = document.getElementById('scopePresetTitle');
    if (title) title.textContent = '📋 ' + (scopeLabels[scope] || scope) + ' — プリセットを挿入しますか？';

    // プリセット内容リストを生成
    const itemsEl = document.getElementById('scopePresetItems');
    if (itemsEl) {
      itemsEl.innerHTML = presets.map((p, i) =>
        (i + 1) + '. ' + (CATEGORIES.find(c => c.value === p.cat)?.label || p.cat) + ' ／ ' + p.name +
        (p.note ? ' (' + p.note + ')' : '')
      ).join('<br>');
    }

    const modal = document.getElementById('scopePresetModal');
    if (modal) modal.classList.add('open');
  }

  function closeScopePresetDlg() {
    const modal = document.getElementById('scopePresetModal');
    if (modal) modal.classList.remove('open');
    _presetPendingScope = '';
  }

  function applyScopePreset(mode) {
    const scope = _presetPendingScope;
    const presets = SCOPE_PRESETS[scope];
    closeScopePresetDlg();
    if (!presets || presets.length === 0) return;

    if (mode === 'replace') {
      // テーブルをクリアして置換
      document.getElementById('tableBody').innerHTML = '';
      rowCount = 0;
    }

    // 最後の行の通貨を引き継ぐ（追加モード時）
    let lastCur = 'JPY';
    const lastSelect = document.querySelector('#tableBody tr:last-child [id^="pc-"]');
    if (lastSelect) lastCur = lastSelect.value || 'JPY';

    presets.forEach(item => {
      rowCount++;
      const id = rowCount;
      const tbody = document.getElementById('tableBody');
      const tr = document.createElement('tr');
      tr.id = 'row-' + id;
      tr.replaceChildren(buildRowHTML(id, item.cat, lastCur));
      tbody.appendChild(tr);

      // 品名・備考を設定
      const nmEl = document.getElementById('nm-' + id);
      if (nmEl) nmEl.value = item.name;
      const ntEl = document.getElementById('nt-' + id);
      if (ntEl) ntEl.value = item.note || '';

      // カテゴリ変更・計算を初期化
      if (typeof onCatChange === 'function') onCatChange(id);
      if (typeof onPay     === 'function') onPay(id);
      if (typeof initDrag  === 'function') initDrag(tr);
    });

    updateTotals();
    const modeLabel = mode === 'replace' ? '置換' : '追加';
    quoteShowToast('✅ プリセット' + modeLabel + '完了（' + presets.length + '行）', 'success');
  }

  // ========== キーボードショートカット ==========
  // Phase 2c-Step4: フィードバックモーダル (#fbOverlay) はサイト全体スコープなので
  // Esc ハンドラも見積タブガードの外に出して、どのタブからでも閉じられるようにする。
  // Ctrl+K（コマンドパレット）と他モーダル（cmdPalette/presetMgrModal/previewOverlay）
  // は見積タブ専用なので従来通りタブガード配下に残置。
  document.addEventListener('keydown', function(e) {
    // 1) Esc: 優先度順に1つだけ閉じる（電卓 > fb/compare > 見積内モーダル）
    if (e.key === 'Escape') {
      const calcW = document.getElementById('calcWidget');
      if (calcW?.classList.contains('open')) { closeCalcWidget(); return; }
      if (document.getElementById('fbOverlay')?.classList.contains('open')) { closeFeedback(); return; }
      if (document.getElementById('compareOverlay')?.classList.contains('open')) { closeCompare(); return; }
    }
    // 2) 以下は見積タブ active のときのみ動作
    const quoteTab = document.getElementById('tab-quote-make');
    if (!quoteTab || !quoteTab.classList.contains('active')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    // Ctrl+K / Cmd+K → コマンドパレット
    if (ctrl && e.key === 'k') {
      e.preventDefault();
      const pal = document.getElementById('cmdPalette');
      pal.classList.contains('open') ? closeCmdPalette() : openCmdPalette();
    }
    // Ctrl+S → チーム共有へ保存（ダッシュボード表示中は、裏に隠れた編集画面を保存しない）
    if (ctrl && !e.shiftKey && !e.altKey && e.key === 's') {
      e.preventDefault();
      if (quoteTab.classList.contains('qp-dash')) return;
      // 画面の［保存］ボタンと同じ入口（閲覧中は「閲覧中です」で止める＝ロックを取らずに上書きしない）
      if (typeof quoteModeSaveDone === 'function') quoteModeSaveDone();
      else if (typeof cloudSaveCurrent === 'function') cloudSaveCurrent();
      return;
    }
    // Ctrl+P → プレビュー
    if (ctrl && !e.shiftKey && !e.altKey && e.key === 'p') {
      e.preventDefault();
      if (typeof window.openQuotePreview === 'function') window.openQuotePreview();
      else if (typeof openPreview === 'function') openPreview();
      return;
    }
    // 閲覧モード中は、表を書き換えるショートカット（元に戻す・やり直し・行の複製）を止める（2026-12・QA の指摘）。
    // 以前は閲覧中でも Ctrl+Z／Y／D が効き、画面の内容が変わってしまっていた。
    if (ctrl && !e.altKey && /^[zyd]$/i.test(e.key) && typeof window.quoteIsViewMode === 'function' && window.quoteIsViewMode()) {
      e.preventDefault();
      e.stopPropagation();
      quoteShowToast('👁 閲覧中は変更できません。編集するには「✏️ 編集」を押してください', 'info', 2500);
      return;
    }
    // Ctrl+D → 選択行を下にコピー / 未選択はフォーカス行を複製
    // Ctrl+Shift+D → 選択行を上にコピー
    if (ctrl && !e.altKey && (e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      if (e.shiftKey) {
        copySelectedRows('above');
      } else {
        const checked = document.querySelectorAll('.row-select-chk:checked');
        if (checked.length) {
          copySelectedRows('below');
        } else {
          const srcEl = document.activeElement;
          const tr = srcEl?.closest('#tableBody tr');
          if (tr && tr.id.startsWith('row-')) {
            const col = srcEl?.dataset?.col;
            const newId = duplicateRow(tr.id.replace('row-', ''));
            quoteShowToast('📋 行を複製しました', 'success');
            setTimeout(() => {
              const target = col
                ? document.querySelector(`#row-${newId} [data-col="${col}"]`)
                : document.getElementById(`nm-${newId}`);
              if (target) { target.focus(); if (target.select) target.select(); }
            }, 0);
          }
        }
      }
      return;
    }
    // Ctrl/Cmd+Z → Undo（Shift で Redo）。Ctrl/Cmd+Y → Redo。
    if (ctrl && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) { if (typeof quoteRedo === 'function') quoteRedo(); }
      else            { if (typeof quoteUndo === 'function') quoteUndo(); }
      return;
    }
    if (ctrl && !e.altKey && !e.shiftKey && (e.key === 'y' || e.key === 'Y')) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof quoteRedo === 'function') quoteRedo();
      return;
    }
    // Escape → 見積タブ内のモーダルをすべて閉じる（電卓・fb は上の優先度ブロックで処理済み）
    if (e.key === 'Escape') {
      // お客様（マスター）詳細ポップアップ（ダッシュボード・見積入力の「詳細」から開く）
      if (document.getElementById('customerDetailOverlay') && !document.getElementById('customerDetailOverlay').hidden) { qfCloseCustomerDetail(); return; }
      if (document.getElementById('cmdPalette')?.classList.contains('open'))     { closeCmdPalette(); return; }
      if (document.getElementById('rpEditOverlay')?.classList.contains('open'))   { closeRowPatternEdit(); return; }
      if (document.getElementById('rowPatternModal')?.classList.contains('open')) { closeRowPatternMgr(); return; }
      if (document.getElementById('presetMgrModal')?.classList.contains('open')) { closePresetMgr(); return; }
      if (document.getElementById('previewOverlay')?.classList.contains('open')) { closePreview(); return; }
      // 行選択モード中なら全選択解除
      if (document.querySelector('#tableBody .row-select-chk:checked')) {
        window.clearRowSelection?.(); return;
      }
    }
  });

  // ========== 貨物情報フィールド並び替え ==========

  function _cargoModeKey() {
    if (typeof _currentTransport === 'undefined') return 'fcl';
    if (_currentTransport === 'air') return 'air';
    // RORO・在来船はコンテナ詰めを行わないため、荷姿明細優先のLCL用レイアウトを流用
    if (_currentSeaSub === 'lcl' || _currentSeaSub === 'roro' || _currentSeaSub === 'conv') return 'lcl';
    return 'fcl';
  }

  // 貨物情報グリッドの定義（group キーが CARGO_FIELD_ORDER のサブキーに対応）
  const _CARGO_GRIDS = [
    { id: 'cargoCondGrid',  group: 'cargo'  },
    { id: 'volumeCondGrid', group: 'volume' },
  ];

  function _cargoOrderKey(modeKey, group) {
    return `cargoFieldOrder_${group}_${modeKey}_v1`;
  }

  function saveCargoFieldOrder() {
    const modeKey = _cargoModeKey();
    _CARGO_GRIDS.forEach(({ id, group }) => {
      const grid = document.getElementById(id);
      if (!grid) return;
      const order = Array.from(grid.querySelectorAll('.cond-field[data-field-id]'))
        .map(el => el.dataset.fieldId);
      localStorage.setItem(_cargoOrderKey(modeKey, group), JSON.stringify(order));
    });
  }

  function applyCargoFieldOrder(modeKey) {
    modeKey = modeKey || _cargoModeKey();

    // LCL / Air ではサイズ計算 details を自動展開
    const calcDetails = document.querySelector('.cbm-calc-details');
    if (calcDetails && (modeKey === 'lcl' || modeKey === 'air')) {
      calcDetails.open = true;
    }

    _CARGO_GRIDS.forEach(({ id, group }) => {
      const grid = document.getElementById(id);
      if (!grid) return;

      // モード別カスタム保存 → なければ CARGO_FIELD_ORDER デフォルト
      let order = [];
      try { order = JSON.parse(localStorage.getItem(_cargoOrderKey(modeKey, group)) || '[]'); } catch(e) {}
      if (!order.length && typeof CARGO_FIELD_ORDER !== 'undefined') {
        const modeOrder = CARGO_FIELD_ORDER[modeKey] || CARGO_FIELD_ORDER.fcl;
        order = (modeOrder[group] || []).slice();
      }
      if (!order.length) return;

      const fields = {};
      grid.querySelectorAll('.cond-field[data-field-id]').forEach(el => {
        fields[el.dataset.fieldId] = el;
      });
      order.forEach(fid => { if (fields[fid]) grid.appendChild(fields[fid]); });
    });
  }

  function resetCargoFieldOrder() {
    const modeKey = _cargoModeKey();
    _CARGO_GRIDS.forEach(({ group }) => {
      localStorage.removeItem(_cargoOrderKey(modeKey, group));
    });
    applyCargoFieldOrder(modeKey);
    if (typeof quoteShowToast === 'function') quoteShowToast('並び順をリセットしました', 'info', 1800);
  }

  function restoreCargoFieldOrder() {
    applyCargoFieldOrder(_cargoModeKey());
  }

  // グリッド1つ分のドラッグ並び替えを初期化（内部ヘルパー）
  // ネイティブ HTML5 D&D は使わない（constants.js の startPointerDrag を参照）。
  // グリッドへの委譲なので、フィールドが再描画されてもリスナーは増えない。
  function _initGridSort(gridId) {
    const grid = document.getElementById(gridId);
    if (!grid || grid.dataset.sortBound === '1') return;
    grid.dataset.sortBound = '1';

    const clearMarks = () =>
      grid.querySelectorAll('.cond-field').forEach(f => f.classList.remove('cond-field-over'));

    grid.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const handle = e.target.closest('.cond-sort-handle');
      if (!handle) return;
      const field = handle.closest('.cond-field[data-field-id]');
      if (!field) return;
      e.preventDefault();
      let target = null;   // { el, before }
      let moved = false;

      window.startPointerDrag(e, {
        onStart() { field.classList.add('cond-field-dragging'); },
        onMove(x, y) {
          clearMarks();
          target = null;
          const el = document.elementFromPoint(x, y);
          const over = el && el.closest ? el.closest('.cond-field[data-field-id]') : null;
          if (!over || over === field || over.parentNode !== grid) return;
          const r = over.getBoundingClientRect();
          over.classList.add('cond-field-over');
          target = { el: over, before: x < r.left + r.width / 2 };
        },
        onDrop() {
          if (!target) return;
          grid.insertBefore(field, target.before ? target.el : target.el.nextSibling);
          moved = true;
        },
        onEnd() {
          field.classList.remove('cond-field-dragging');
          clearMarks();
          if (moved) saveCargoFieldOrder();
        },
      });
    });
  }

  function initCargoSort() {
    // 並び替え機能は廃止（ドラッグ無効）。順序は CARGO_FIELD_ORDER の既定値で固定。
  }


  // ========== 荷姿カスタムプリセット ==========
  const PACKING_PRESETS_KEY  = 'customPackings_v1';
  const DEFAULT_PACKINGS = ['カートン','パレット','ドラム缶','袋（バッグ）','木箱','スチール缶','バルク','コイル','ロール','梱包なし'];

  function getPackingList() {
    try {
      const saved = JSON.parse(localStorage.getItem(PACKING_PRESETS_KEY) || '[]');
      return [...DEFAULT_PACKINGS, ...saved.filter(p => !DEFAULT_PACKINGS.includes(p))];
    } catch(e) { return DEFAULT_PACKINGS; }
  }
  window.getPackingList = getPackingList;

  function renderPackingPreset() {
    const sel = document.getElementById('cond-packing-preset');
    if (!sel) return;
    const list = getPackingList();
    const cur  = document.getElementById('cond-packing')?.value || '';
    sel.innerHTML = '<option value="">— 荷姿を選択 —</option>' +
      list.map(p => `<option value="${p}"${p===cur?' selected':''}>${p}</option>`).join('') +
      '<option value="__add__">＋ カスタム荷姿を追加...</option>';
  }

  function onPackingPresetChange(sel) {
    const val = sel.value;
    if (val === '__add__') {
      const name = prompt('カスタム荷姿を入力してください');
      if (!name?.trim()) { sel.value = ''; return; }
      const saved = JSON.parse(localStorage.getItem(PACKING_PRESETS_KEY) || '[]');
      if (!saved.includes(name.trim())) {
        saved.push(name.trim());
        localStorage.setItem(PACKING_PRESETS_KEY, JSON.stringify(saved));
      }
      renderPackingPreset();
      const inp = document.getElementById('cond-packing');
      if (inp) inp.value = name.trim();
      sel.value = name.trim();
      quoteShowToast(`✅ 「${name.trim()}」を追加しました`, 'success');
    } else if (val) {
      const inp = document.getElementById('cond-packing');
      if (inp) inp.value = val;
    }
  }


  // ===== レイアウトスケール（大/中/小） =====
  // 大：スマホ向け（小画面で読みやすい大きめ文字）、中：タブレット向け、小：デスクトップ向け（広画面で多くの情報を表示）
  const LAYOUT_SCALE_KEY = 'quoteLayoutScale_v1';
  const LAYOUT_SCALES = {
    lg: { font: 15, label: '大（スマホ）' },
    md: { font: 13, label: '中（タブレット）' },
    sm: { font: 11, label: '小（デスクトップ）' }
  };

  function getQuoteScopeEl() {
    return document.getElementById('tab-quote-make') || document.documentElement;
  }

  // クラス付与とフォントサイズ変数を適用（トースト・保存なし）
  function applyLayoutScale(scale) {
    if (!LAYOUT_SCALES[scale]) scale = 'md';
    const el = getQuoteScopeEl();
    el.classList.remove('scale-sm', 'scale-md', 'scale-lg');
    el.classList.add('scale-' + scale);
    el.style.setProperty('--base-font-size', LAYOUT_SCALES[scale].font + 'px');
    // ボタンの選択状態を反映
    document.querySelectorAll('.layout-scale-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.scale === scale);
    });
  }

  function setLayoutScale(scale) {
    if (!LAYOUT_SCALES[scale]) return;
    applyLayoutScale(scale);
    localStorage.setItem(LAYOUT_SCALE_KEY, scale);
    quoteShowToast(`📐 ${LAYOUT_SCALES[scale].label}`, 'info', 1500);
  }

  function restoreLayoutScale() {
    // 旧 quoteFontSize（px 数値）は破棄してデフォルト md にフォールバック
    const saved = 'md';   // 表示サイズ（大／中／小）の切替は廃止（2026-11）。以前に選んだ値が残っていても標準（中）で表示する
    applyLayoutScale(saved);
  }

  // 後方互換：古い呼び出し（A-/A+ ボタン由来）を新しい3段階に翻訳
  function changeFontSize(delta) {
    const order = ['sm','md','lg'];
    const cur = localStorage.getItem(LAYOUT_SCALE_KEY) || 'md';
    const i = order.indexOf(cur);
    const next = Math.max(0, Math.min(order.length - 1, i + (delta > 0 ? 1 : -1)));
    setLayoutScale(order[next]);
  }

  // 参照セクション（マイルストーン・物量・船会社リンク）が全て空のとき案内文を表示
  window.updateQuoteRefEmpty = function () {
    const empty = document.getElementById('qspRefEmpty');
    if (!empty) return;
    const ids = ['qspMilestones', 'qspCarrierLinks'];   // 物量情報(qspCargoInfo)は「数量」メニューへ移動
    const anyShown = ids.some(id => {
      const el = document.getElementById(id);
      return el && el.style.display !== 'none' && el.innerHTML.trim();
    });
    empty.style.display = anyShown ? 'none' : '';
  };

  // ===== 輸送モード対応マイルストーン表示 =====
  window.renderQuoteMilestones = function () {
    const el = document.getElementById('qspMilestones');
    if (!el) return;
    const st = (typeof window.getTransportState === 'function') ? window.getTransportState() : null;
    if (!st || !st.transport) { el.style.display = 'none'; el.innerHTML = ''; return; }

    const isAir = st.transport === 'air';
    const isImport = dirFirstLeg(st.direction) === 'import';
    const isRound  = dirIsRound(st.direction);   // 輸出→輸入／輸入→輸出（同じ貨物が往復）
    const z1On = !!st.zone1On;   // 出発地側
    const z3On = !!st.zone3On;   // 到着地側

    // フルのドアtoドア物流フロー（各ステップに担当ゾーンを割当）
    // z1=出発地側 / z2=幹線（常時）/ z3=到着地側
    let steps, modeLabel;
    if (isAir) {
      modeLabel = '✈️ Air' + (dirLabel(st.direction) ? '（' + dirLabel(st.direction) + '）' : '（輸出）');
      steps = [
        { l: '集荷',     z: 'z1' },
        { l: '搬入',     z: 'z1' },
        { l: '輸出通関', z: 'z1' },
        { l: '搭載',     z: 'z2' },
        { l: '出発空港', z: 'z2' },
        { l: '到着空港', z: 'z2' },
        { l: '輸入通関', z: 'z3' },
        { l: '搬出',     z: 'z3' },
        { l: '荷渡し',   z: 'z3' },
      ];
    } else {
      const SEA_SUB_META = {
        lcl:  { label: 'LCL',  icon: '🚢' },
        roro: { label: 'RORO', icon: '🚗' },
        conv: { label: '在来船', icon: '⚓' },
      };
      const meta = SEA_SUB_META[st.seaSub] || { label: 'FCL', icon: '🚢' };
      modeLabel = meta.icon + ' Sea ' + meta.label + (dirLabel(st.direction) ? '（' + dirLabel(st.direction) + '）' : '（輸出）');
      if (st.seaSub === 'lcl') {
        steps = [
          { l: '集荷',     z: 'z1' },
          { l: 'CFS搬入',  z: 'z1' },
          { l: '輸出通関', z: 'z1' },
          { l: '船積(POL)', z: 'z2' },
          { l: '海上輸送', z: 'z2' },
          { l: '入港(POD)', z: 'z2' },
          { l: 'デバン',   z: 'z3' },
          { l: '輸入通関', z: 'z3' },
          { l: '荷渡し',   z: 'z3' },
        ];
      } else if (st.seaSub === 'roro') {
        // RORO：自走・台車で積み込むためコンテナ詰め（バンニング/デバン）の工程はない
        steps = [
          { l: '集荷',      z: 'z1' },
          { l: '搬入',      z: 'z1' },
          { l: '輸出通関',  z: 'z1' },
          { l: '船積(RORO)', z: 'z2' },
          { l: '海上輸送',  z: 'z2' },
          { l: '入港(POD)', z: 'z2' },
          { l: '輸入通関',  z: 'z3' },
          { l: '搬出',      z: 'z3' },
          { l: '荷渡し',    z: 'z3' },
        ];
      } else if (st.seaSub === 'conv') {
        // 在来船（コンベンショナル）：クレーン等の個別荷役でコンテナ詰めは行わない
        steps = [
          { l: '集荷',        z: 'z1' },
          { l: '搬入',        z: 'z1' },
          { l: '輸出通関',    z: 'z1' },
          { l: '船積(荷役)',  z: 'z2' },
          { l: '海上輸送',    z: 'z2' },
          { l: '入港(POD)',   z: 'z2' },
          { l: '陸揚げ(荷役)', z: 'z3' },
          { l: '輸入通関',    z: 'z3' },
          { l: '荷渡し',      z: 'z3' },
        ];
      } else {
        steps = [
          { l: '集荷',      z: 'z1' },
          { l: 'バンニング', z: 'z1' },
          { l: '輸出通関',  z: 'z1' },
          { l: '船積(POL)', z: 'z2' },
          { l: '海上輸送',  z: 'z2' },
          { l: '入港(POD)', z: 'z2' },
          { l: '輸入通関',  z: 'z3' },
          { l: 'ドレー',    z: 'z3' },
          { l: '荷渡し',    z: 'z3' },
        ];
      }
    }

    // 往復案件：往路の工程の後に、出発側と到着側を入れ替えた復路の工程を続ける
    // （復路は到着地側(z3)で出発手続きをし、出発地側(z1)へ戻って輸入通関・荷渡し）
    if (isRound) {
      const swapZ = z => (z === 'z1' ? 'z3' : z === 'z3' ? 'z1' : z);
      steps = steps.map(s => ({ l: '往）' + s.l, z: s.z }))
        .concat(steps.map(s => ({ l: '復）' + s.l, z: swapZ(s.z) })));
    }

    const inScope = z => z === 'z2' || (z === 'z1' && z1On) || (z === 'z3' && z3On);

    // モジュール定義（名称・担当ゾーン）
    const MODS = [
      { z: 'z1', name: '出発地側', on: z1On },
      { z: 'z2', name: '幹線輸送', on: true },
      { z: 'z3', name: '到着地側', on: z3On },
    ];
    // サブコン情報を収集
    const subconOf = (z) => {
      if (z === 'z1') return (typeof _getAllScValues === 'function' ? _getAllScValues('z1DefaultScArea') : []).join('、');
      if (z === 'z3') return (typeof _getAllScValues === 'function' ? _getAllScValues('z3DefaultScArea') : []).join('、');
      if (z === 'z2') {
        // 幹線：登録航路のキャリア、無ければ入力欄
        try {
          const routes = JSON.parse(document.getElementById('z2-routes-data')?.value || '[]');
          const cs = routes.map(r => r.carrier).filter(Boolean);
          if (cs.length) return [...new Set(cs)].join('、');
        } catch (e) {}
        return (document.getElementById('z2Carrier')?.value || '').trim();
      }
      return '';
    };

    let n = 0;
    const modHTML = MODS.filter(m => m.on).map(m => {
      const mySteps = steps.filter(s => s.z === m.z);
      const active = m.on;
      const stepHTML = mySteps.map(s => {
        if (active) n++;
        return `<div class="qsp-ms-step ${active ? 'in-scope' : 'out-scope'}">
            <span class="qsp-ms-dot">${active ? n : '·'}</span>
            <span class="qsp-ms-label">${s.l}</span>
          </div>`;
      }).join('');
      const subcon = subconOf(m.z);
      const subconHTML = subcon
        ? `<div class="qsp-ms-subcon" title="サブコン">👷 ${escapeHtml(subcon)}</div>` : '';
      // ※ キャリア／サブコンのリンクチップは右カラム「🔖 ブックマーク」タブへ分離（renderQuoteBookmarkRail）
      const statusBadge = active ? '' : '<span class="qsp-mod-off">対象外</span>';
      return `<div class="qsp-mod ${active ? '' : 'is-off'}" data-zone="${m.z}">
          <div class="qsp-mod-head" onclick="filterQuoteByModule('${m.z}')" title="クリックでこのモジュールの費用だけを絞り込み表示（再クリックで解除）">
            <span class="qsp-mod-name">${m.name}</span>
            ${statusBadge}
            <span class="qsp-mod-filter">🔍 絞り込み</span>
          </div>
          <div class="qsp-mod-steps">${stepHTML}</div>
          ${subconHTML}
        </div>`;
    }).join('');

    // 作業範囲のキャプション
    const activeSteps = steps.filter(s => inScope(s.z));
    const scopeText = activeSteps.length
      ? `作業範囲：${activeSteps[0].l} 〜 ${activeSteps[activeSteps.length - 1].l}`
      : '作業範囲：幹線のみ';

    el.style.display = 'block';
    el.innerHTML = `
      <div class="qsp-ms-head"><span class="qsp-ms-mode">${modeLabel}</span></div>
      <div class="qsp-ms-cap-row">${scopeText}</div>
      <div class="qsp-ms-mods">${modHTML}</div>
      <div class="qsp-ms-filter-hint" id="qspMsFilterHint" style="display:none;"></div>`;
    // フィルタ中ならアクティブ表示を復元
    if (window._activeModuleFilter) applyModuleFilterUI(window._activeModuleFilter);
    // キャリア／サブコンのリンクチップは右カラム「🔖 ブックマーク」タブに分離表示
    if (typeof window.renderQuoteBookmarkRail === 'function') window.renderQuoteBookmarkRail();
  };

  // ===== 案件連動ブックマーク（右カラム「🔖 ブックマーク」タブ）=====
  // 輸送タブのマイルストーンから分離。現在の案件に関係するキャリア（z2 幹線）と
  // 出発地側/到着地側のデフォルトサブコン（z1/z3）のリンクチップを集約表示する。
  // 全面クラウド移行（フェーズ3）：内蔵リンク／ユーザーBM の区別を撤廃し、すべて
  // チーム共有ブックマーク（1セット）として表示。各チップは ✎ で編集可（編集は
  // クラウドへ反映＋履歴記録）。＋＝新規追加。表示にはログイン＋シード実行が前提。
  window.renderQuoteBookmarkRail = function () {
    const wrap = document.getElementById('bmRailChips');
    if (!wrap) return;
    const st = (typeof window.getTransportState === 'function') ? window.getTransportState() : null;
    const bmCache = window._qspBmCache || {};
    const blocks = [];

    // 1チップ（リンク＋✎編集）。✎ は既存ブックマークを編集モードで開く。
    // isRelated: carrier_relations（代理店関係など）経由で表示している他社のリンク。
    // filePath があればファイル添付：署名付きURLを都度取得して開く（bmOpenFilePath）。
    const railChip = (o) => {
      const data = encodeURIComponent(JSON.stringify({
        id: o.id, label: o.label, url: o.url, type: o.type, carrier: o.carrier, fn: o.fn, note: o.note,
        filePath: o.filePath, fileName: o.fileName, fileSize: o.fileSize, mimeType: o.mimeType,
      }));
      const relMark = o.isRelated
        ? `<span class="qsp-ms-cl-rel" title="${escapeHtml((o.relLabel || '代理店') + ': ' + (o.relCarrier || ''))}">🔗${escapeHtml(o.relLabel || '')}</span>`
        : '';
      const ck  = (window.bmClickInfo && o.id) ? window.bmClickInfo(o.id) : { total: 0, mine: 0 };
      const cls = `qsp-ms-cl-chip qsp-ms-cl-chip--user${o.isRelated ? ' qsp-ms-cl-chip--rel' : ''}${o.filePath ? ' qsp-ms-cl-chip--file' : ''}${o.popular ? ' qsp-ms-cl-chip--hot' : ''}`;
      const hotMark = o.popular ? '🔥' : '';
      const ckTitle = ck.total ? `\n👆 クリック ${ck.total}回／自分 ${ck.mine}回` : '';
      const ckAttr  = o.id ? ` data-bm-click="${escapeHtml(o.id)}"` : '';
      const safeUrl = (window.SharedFmt && SharedFmt.httpUrl) ? SharedFmt.httpUrl(o.url) : '';
      const mainEl = o.filePath
        ? `<span class="${cls}"${ckAttr} onclick="bmOpenFilePath('${encodeURIComponent(o.filePath)}')" title="${escapeHtml((o.title || o.label) + ckTitle)}">${relMark}${hotMark}📎${escapeHtml(o.label)}</span>`
        : (safeUrl
          ? `<a class="${cls}"${ckAttr} href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener" title="${escapeHtml((o.title || o.label) + ckTitle)}">${relMark}${hotMark}${escapeHtml(o.label)}</a>`
          // http/https 以外（過去に保存された javascript: など）は、リンクにしない
          : `<span class="${cls}"${ckAttr} title="${escapeHtml((o.title || o.label) + ckTitle)}">${relMark}${hotMark}${escapeHtml(o.label)}</span>`);
      return `<span class="qsp-ms-cl-chip-wrap">`
        + mainEl
        + `<button class="qsp-chip-edit-btn" data-bm="${data}" onclick="openAddBmModal(JSON.parse(decodeURIComponent(this.dataset.bm)))" title="このブックマークを編集">✎</button>`
        + `</span>`;
    };
    const addChip = (carrier) =>
      `<button class="qsp-bm-new-chip" data-bm-carrier="${escapeHtml(carrier)}" onclick="openAddBmModal({carrier:this.dataset.bmCarrier})" title="${escapeHtml(carrier)} のブックマークを追加">＋</button>`;
    const carrierBlock = (icon, name, chipsHtml) =>
      `<div class="qsp-ms-carrier"><div class="qsp-ms-carrier-name">${icon} ${escapeHtml(name)}</div><div class="qsp-ms-cl-chips">${chipsHtml}</div></div>`;

    // z1/z3 サブコン（クラウドBMのみ・編集可＋追加）
    const subconBlock = (subcon) => {
      if (!subcon) return '';
      const fnRank = (b) => (window.bmFnRank ? window.bmFnRank(b.function) : 0);
      const clicks = (b) => (window.bmClickTotal ? window.bmClickTotal(b.id) : 0);
      const scBms = (bmCache[subcon] || []).filter(b => b.url || b.file_path);
      const pop = window.bmPopularIds ? window.bmPopularIds(scBms.map(b => b.id)) : new Set();
      const chips = scBms
        .slice().sort((a, b) => fnRank(a) - fnRank(b) || clicks(b) - clicks(a) || String(a.label || '').localeCompare(String(b.label || ''), 'ja'))
        .map(b => railChip({
        popular: pop.has(b.id),
        id: b.id, label: b.label, url: b.url, title: b.note || b.label,
        type: b.carrier_type, carrier: subcon, fn: b.function, note: b.note,
        filePath: b.file_path, fileName: b.file_name, fileSize: b.file_size, mimeType: b.mime_type,
      })).join('') + addChip(subcon);
      return carrierBlock('👷', subcon, chips);
    };

    // ① 出発地側サブコン（複数登録時はそれぞれ別ブロック）
    if (st && st.zone1On) {
      const scList1 = typeof _getAllScValues === 'function' ? _getAllScValues('z1DefaultScArea') : [];
      scList1.forEach(sc => blocks.push(subconBlock(sc)));
    }
    // ② 幹線輸送キャリア（すべてクラウドBM・編集可＋追加）
    if (typeof window.getCarrierLinkData === 'function') {
      window.getCarrierLinkData().filter(cd => cd.name).forEach(cd => {
        const pop = window.bmPopularIds ? window.bmPopularIds(cd.links.map(l => l.bmId)) : new Set();
        const chips = cd.links.map(l => railChip({
          popular: pop.has(l.bmId),
          id: l.bmId, label: l.label, url: l.url, title: l.title,
          type: l.type, carrier: l.carrier || cd.name, fn: l.fn, note: l.note,
          isRelated: l.isRelated, relLabel: l.relLabel, relCarrier: l.relCarrier,
          filePath: l.filePath, fileName: l.fileName, fileSize: l.fileSize, mimeType: l.mimeType,
        })).join('') + addChip(cd.name);
        blocks.push(carrierBlock(cd.icon || '🚢', cd.name, chips));
      });
    }
    // ③ 到着地側サブコン（複数登録時はそれぞれ別ブロック）
    if (st && st.zone3On) {
      const scList3 = typeof _getAllScValues === 'function' ? _getAllScValues('z3DefaultScArea') : [];
      scList3.forEach(sc => blocks.push(subconBlock(sc)));
    }

    if (!blocks.length) {
      wrap.innerHTML = '<div class="qrc-empty bm-rail-empty"><b>この案件に合うリンクはまだありません</b><span>「貿易条件・輸送モード」でキャリア／サブコンを設定すると、関連するリンクがここに出ます。</span>' + (typeof window.seedCarrierBookmarks === 'function' ? '<button type="button" class="qrc-btn-pri" onclick="seedCarrierBookmarks()">内蔵リンクを取り込む</button>' : '') + '<button type="button" class="qrc-btn-text" onclick="document.querySelector(\'.cat-btn[aria-controls=&quot;tab-bookmark&quot;]\')?.click()">ブックマークを管理</button></div>';
      return;
    }
    wrap.innerHTML = blocks.join('');
  };

  // ===== モジュール（区間）別フィルタ =====
  // ① 出発地側 / ② 幹線 / ③ 到着地側 に対応するカテゴリ集合
  const MODULE_CATS = {
    z1: ['domestic', 'export-local', 'customs-export', 'insurance', 'other'],
    z2: ['ocean', 'air', 'surcharge'],
    z3: ['import-local', 'overseas', 'customs-import', 'insurance', 'other'],
  };
  const MODULE_LABEL = { z1: '出発地側（国内・海外費用）', z2: '幹線輸送費用', z3: '到着地側（国内・海外費用）' };
  window._activeModuleFilter = null;

  window.filterQuoteByModule = function (zone) {
    // 同じモジュールを再クリック → 解除
    if (window._activeModuleFilter === zone) { window.clearModuleFilter(); return; }
    window._activeModuleFilter = zone;
    const cats = MODULE_CATS[zone] || [];
    document.querySelectorAll('#tableBody tr').forEach(tr => {
      const type = tr.dataset.type;
      if (type === 'subtotal' || tr.classList.contains('remark-row')) {
        tr.style.display = 'none';   // 絞り込み中は小計・リマーク行を隠す
        return;
      }
      const id = tr.id.replace('row-', '');
      const cat = document.getElementById(`cat-${id}`)?.value || '';
      tr.style.display = cats.includes(cat) ? '' : 'none';
    });
    applyModuleFilterUI(zone);
  };

  window.clearModuleFilter = function () {
    window._activeModuleFilter = null;
    document.querySelectorAll('#tableBody tr').forEach(tr => { tr.style.display = ''; });
    document.querySelectorAll('#qspMilestones .qsp-mod').forEach(s => s.classList.remove('filter-active'));
    const hint = document.getElementById('qspMsFilterHint');
    if (hint) hint.style.display = 'none';
  };

  function applyModuleFilterUI(zone) {
    document.querySelectorAll('#qspMilestones .qsp-mod').forEach(s =>
      s.classList.toggle('filter-active', s.dataset.zone === zone));
    const hint = document.getElementById('qspMsFilterHint');
    if (hint) {
      hint.style.display = 'block';
      hint.innerHTML = `🔍 <b>${MODULE_LABEL[zone]}</b> で絞り込み中 <button type="button" class="qsp-ms-clear" onclick="clearModuleFilter()">✕ 解除</button>`;
    }
  }

  // ===== 物量情報を見積サマリに表示 =====
  window.renderQuoteCargoInfo = function () {
    if (typeof window.refreshRowConditions === 'function') window.refreshRowConditions();   // 行の表示条件（コンテナ本数・総個数など）を判定し直す
    const el = document.getElementById('qspCargoInfo');
    if (!el) return;
    if (typeof window.renderFclLcl === 'function') window.renderFclLcl();   // FCL/LCL 損益分岐パネルの物量を追随
    const m = (typeof window.getCargoMetrics === 'function') ? window.getCargoMetrics() : null;
    if (!m) { el.style.display = 'none'; return; }
    // [ラベル, 値, reflectKey(省略可)]
    const rows = [];
    if (m.container) rows.push(['コンテナ', m.container]);
    if (m.qty > 0)   rows.push(['総個数', m.qty.toLocaleString() + ' 個', 'pcs']);
    if (m.cbm > 0)   rows.push(['総容積', m.cbm.toFixed(3) + ' CBM', 'cbm']);
    if (m.kg > 0)    rows.push(['総重量', Math.round(m.kg).toLocaleString() + ' kg']);
    if (m.rt > 0) {
      const rtMin = Math.max(m.rt, 1);   // R/T課金は最低1（1を下回る場合はMIN適用）
      const rtLabel = rtMin.toFixed(3) + (rtMin > m.rt ? '（MIN）' : '');
      rows.push(['R/T', rtLabel, 'rt']);
    }
    if (m.cw > 0)    rows.push(['CW', SharedCalc.fmtCw(m.cw) + ' kg', 'cw']);
    if (!rows.length) { el.style.display = 'none'; el.innerHTML = ''; return; }
    el.style.display = 'block';
    el.innerHTML = '<div class="qsp-section-label">📦 物量情報</div>'
      + rows.map(([k, v, rk]) => {
          const btn = rk
            ? `<button class="qsp-reflect-btn" onclick="reflectToQuote('${rk}')" title="${rk === 'pcs' ? '個・PCS・PKG・CTN など' : rk.toUpperCase()} 単位の行に数量を反映">→見積</button>`
            : '';
          return `<div class="qsp-cargo-row"><span class="qsp-cargo-k">${k}</span><span class="qsp-cargo-v">${v}${btn}</span></div>`;
        }).join('');
  };

  // ===== 見積サマリパネル =====
  window.updateQuoteSummary = function updateQuoteSummary() {
    if (_quoteBulkUpdate) return;   // 一括更新中はまとめて後で 1 回だけ実行する
    const panel = document.getElementById('qspFin');
    if (!panel) return;

    const rows = document.querySelectorAll('#tableBody tr:not([data-type="subtotal"])');
    const activeRows = Array.from(rows).filter(tr => {
      // 見積書非表示・適用期間外・実費・PROFIT SHARE・都度請求 の行は客先サマリ（合計・粗利）に含めない
      if (tr.dataset.hideQuote === '1' || tr.dataset.outRange === '1' || tr.dataset.actual === '1' || tr.dataset.profitShare === '1' || tr.dataset.cond === '1' || tr.dataset.refInfo === '1') return false;
      const id = tr.id.replace('row-', '');
      return document.getElementById(`nm-${id}`)?.value?.trim();
    });

    if (!activeRows.length) {
      panel.innerHTML = '<div class="qrc-empty qsp-empty"><b>まだ金額がありません</b><span>費用の明細を入れると、売・仕入・粗利がここにまとまります。</span><button type="button" class="qrc-btn-sub" onclick="qrcGoCost()">④ 費用へ</button></div>';
      window._qspLast = null;
      if (typeof window.qdgRender === 'function') window.qdgRender();
      return;
    }

    const billByCur = {};
    let totalBillJPY = 0, totalCostJPY = 0;
    let hasFx = false;
    // 消費税集計（外貨建ては輸出免税が原則のため消費税額は JPY のみ）
    let taxableJPY = 0, exemptJPY = 0, taxAmtJPY = 0;
    const taxRate = (typeof getEffectiveTaxRate === 'function') ? getEffectiveTaxRate() : 0.10; // 課否は行ごとの「課税」チェックで制御
    let taxBaseJPY = 0;   // 円で請求する課税の行の合計（消費税はここから 1 回だけ計算）

    activeRows.forEach(tr => {
      const id = tr.id.replace('row-', '');
      const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
      const bc = document.getElementById(`bc-${id}`)?.value || 'JPY';
      const pq = parseFloat(document.getElementById(`pq-${id}`)?.value) || 0;
      const pp = parseFloat(document.getElementById(`pp-${id}`)?.value) || 0;
      const bq = parseFloat(document.getElementById(`bq-${id}`)?.value) || 0;
      const bp = parseFloat(document.getElementById(`bp-${id}`)?.value) || 0;
      const billing = applyRowMin(bq * bp, id, 'sell');
      const cost    = applyRowMin(pq * pp, id, 'cost');
      // 通貨別請求小計：JPY は行ごと丸めで積み上げ（売上合計と一致させる）。外貨は native のまま。
      billByCur[bc] = (billByCur[bc] || 0) + (bc === 'JPY' ? SharedCalc.jpyRound(billing) : billing);
      // JPY換算は行ごとに SharedCalc.jpyRound で丸めてから合計（4経路統一・docs/バグ台帳）
      const billingJPY = SharedCalc.jpyRound(toJPY(billing, bc));
      totalBillJPY += billingJPY;
      totalCostJPY += SharedCalc.jpyRound(toJPY(cost, pc));
      if (bc !== 'JPY' || pc !== 'JPY') hasFx = true;
      // 課税/免税判定（行に taxed クラス）
      if (tr.classList.contains('taxed')) {
        taxableJPY += billingJPY;
        if (bc === 'JPY') taxBaseJPY += SharedCalc.jpyRound(billing);
      } else {
        exemptJPY += billingJPY;
      }
    });

    const profit = totalBillJPY - totalCostJPY;
    // 粗利率は売上ベースに統一（業界標準 / 他画面と一致）。docs/バグ台帳.md B
    const mkPct  = SharedCalc.grossMarginPct(totalBillJPY, totalCostJPY);
    const fmtJPY = n => Math.round(n).toLocaleString('ja-JP');
    const profCls = profit >= 0 ? 'qsp-profit-pos' : 'qsp-profit-neg';

    // PROFIT SHARE（代理店収益）：客先サマリ外で社内利益に計上
    let psBillJPY = 0, psCostJPY = 0;
    document.querySelectorAll('#tableBody tr[data-profit-share="1"]').forEach(tr => {
      const id = tr.id.replace('row-', '');
      const pc = document.getElementById(`pc-${id}`)?.value || 'JPY';
      const bc = document.getElementById(`bc-${id}`)?.value || 'JPY';
      const bq = parseFloat(document.getElementById(`bq-${id}`)?.value) || 0;
      const bp = parseFloat(document.getElementById(`bp-${id}`)?.value) || 0;
      const pq = parseFloat(document.getElementById(`pq-${id}`)?.value) || 0;
      const pp = parseFloat(document.getElementById(`pp-${id}`)?.value) || 0;
      psBillJPY += SharedCalc.jpyRound(toJPY(applyRowMin(bq * bp, id, 'sell'), bc));
      psCostJPY += SharedCalc.jpyRound(toJPY(applyRowMin(pq * pp, id, 'cost'), pc));
    });
    const hasPs = psBillJPY || psCostJPY;
    const internalProfit = profit + (psBillJPY - psCostJPY);
    const internalMk = SharedCalc.grossMarginPct(totalBillJPY + psBillJPY, totalCostJPY + psCostJPY);
    const psLines = hasPs
      ? `<div class="qsp-section-label">🤝 社内利益（PROFIT SHARE 込み）</div>
         <div class="qsp-total-row"><span>${psCostJPY && psBillJPY ? 'PS（代理店との精算）' : psCostJPY ? 'PS（代理店へ返す）' : 'PS（代理店から受け取る）'}</span><span>${psBillJPY - psCostJPY < 0 ? '−' : psBillJPY - psCostJPY > 0 ? '＋' : ''}¥${fmtJPY(Math.abs(psBillJPY - psCostJPY))}</span></div>
         <div class="qsp-profit-row ${internalProfit >= 0 ? 'qsp-profit-pos' : 'qsp-profit-neg'}"><span>社内利益</span><span>¥${fmtJPY(internalProfit)}</span></div>
         <div class="qsp-markup-row"><span>社内粗利率</span><span>${internalMk.toFixed(1)}%</span></div>`
      : '';

    const curLines = Object.entries(billByCur)
      .filter(([, v]) => v)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([cur, amt]) =>
        `<div class="qsp-currency-row"><span class="qsp-cur">${cur}</span><span class="qsp-amount">${cur === 'JPY' ? fmtJPY(amt) : fmt(amt)}</span></div>`
      ).join('');

    const taxAmt = SharedCalc.taxAmount(taxBaseJPY, taxRate);   // 合計から 1 回だけ・1 円未満切り捨て（御見積書と同じ）
    const taxLabel = '消費税（' + Math.round(taxRate * 100) + '%）';

    // Design 49（K2）：通貨ごとの請求小計／合計（JPY 換算）／消費税 の 3 グループ（枠 1px・頭は薄い灰）。クラス名・文言は従来どおり
    const _g = (head, body, cls) => `<section class="qrc-group ${cls || ''}"><div class="qrc-group-head qsp-section-label">${head}</div><div class="qrc-group-body">${body}</div></section>`;
    const lowMk = mkPct < 5;
    panel.innerHTML = `
      <div class="qsp-row-count">${activeRows.length} 費用項目</div>
      ${curLines ? _g('通貨ごとの請求小計', curLines, 'qrc-g-cur') : ''}
      ${_g('合計（JPY 換算）', `
        <div class="qsp-total-row"><span>仕入合計</span><span>¥${fmtJPY(totalCostJPY)}</span></div>
        <div class="qsp-total-row"><span>売上合計</span><span>¥${fmtJPY(totalBillJPY)}</span></div>
        <div class="qsp-profit-row ${profCls}"><span>利益</span><span>¥${fmtJPY(profit)}</span></div>
        <div class="qsp-markup-row${lowMk ? ' is-low' : ''}"><span>粗利率</span><span>${mkPct.toFixed(1)}%</span></div>`)}
      ${psLines ? `<section class="qrc-group qrc-g-ps">${psLines}</section>` : ''}
      ${_g('消費税', `
        <div class="qsp-tax-row"><span>課税合計</span><span>¥${fmtJPY(taxableJPY)}</span></div>
        <div class="qsp-tax-row"><span>免税合計</span><span>¥${fmtJPY(exemptJPY)}</span></div>
        <div class="qsp-tax-row qsp-tax-amt"><span>${taxLabel}</span><span>¥${fmtJPY(taxAmt)}</span></div>`)}
      ${hasFx ? '<p class="qsp-fx-note">※ 外貨は現在の参照レートで換算（概算）</p>' : ''}
    `;
    window._qspLast = { count: activeRows.length, bill: totalBillJPY, cost: totalCostJPY, mk: mkPct, hasFx };   // 診断カード（diagnosis.js）が読む
    if (typeof window.qdgRender === 'function') window.qdgRender();
    if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
  };

  // Phase 2b：DOMContentLoaded ではなく initQuoteUI() として呼び出すように変更
  // ===== 列の表示/非表示トグル =====
  const COL_VIS_KEY = 'quoteColVis_v1';
  const COL_NAMES = ['catsv', 'profit', 'note'];

  function toggleColVis(col, visible) {
    const table = document.getElementById('quoteTable');
    if (!table) return;
    table.classList.toggle(`hide-${col}`, !visible);
    const saved = _loadColVis();
    saved[col] = visible;
    localStorage.setItem(COL_VIS_KEY, JSON.stringify(saved));
  }

  function _loadColVis() {
    try { return JSON.parse(localStorage.getItem(COL_VIS_KEY) || '{}'); }
    catch (e) { return {}; }
  }

  function initColVis() {
    const saved = _loadColVis();
    COL_NAMES.forEach(col => {
      const visible = saved[col] !== false; // デフォルト表示
      const chk = document.getElementById(`colVisChk${col.charAt(0).toUpperCase() + col.slice(1)}`);
      if (chk) chk.checked = visible;
      if (!visible) toggleColVis(col, false);
    });
  }
  window.toggleColVis = toggleColVis;

  function initQuoteUI() {
    restoreCargoFieldOrder();
    initCargoSort();
    renderPackingPreset();
    initColVis();
    restoreLayoutScale();      // 大/中/小 スケールを復元
    refreshBulkCatSelect();    // 「選択行 → カテゴリ一括変更」セレクトを初期構築
    _refreshBulkCurrencySelect(); // 「選択行 → 通貨一括変更」セレクトを初期構築
    // 単位一括設定はフリーテキスト入力（unit-list datalist でサジェスト）
    initQuoteViewMode();       // STEP A: 客先/社内モード復元
    initQuoteSectionCollapse(); // 上部セクションの折り畳み状態を復元
    // 見積サマリ：保存済みタブを復元（既定は要約）
    let _savedTab = 'digest';
    try { _savedTab = localStorage.getItem('quoteSummaryTab_v1') || 'digest'; } catch(e) {}
    if (typeof window.qspSetTab === 'function') window.qspSetTab(_savedTab);
    initSectionHelpTooltips(); // 各セクションの説明文を ? アイコンのツールチップ化
    initSummaryLiveUpdate();   // 入力のたびにジャンプ欄の要約を更新
    initSectionNav();          // 左端のセクションナビ（ジャンプ・現在地・入力済みの印）
    initTabOrder();            // Tab で止まる場所の整理（補助ボタンを外す・ボタン群は 1 回）
    if (typeof initPreviewWarningListeners === 'function') initPreviewWarningListeners();
    if (typeof syncHazmatPanel === 'function') syncHazmatPanel(); // 危険品パネルの初期表示
    if (typeof syncMultiEntryFields === 'function') syncMultiEntryFields(); // コンテナ・荷姿の複数エントリ復元
    if (typeof window.renderContainerChipDims === 'function') window.renderContainerChipDims(); // コンテナチップに内寸・外寸を表示
    if (typeof window.renderQuoteMilestones === 'function') window.renderQuoteMilestones();
    if (typeof window.renderQuoteCargoInfo === 'function') window.renderQuoteCargoInfo();
    if (typeof window.renderQuoteCarrierLinks === 'function') window.renderQuoteCarrierLinks();
    // 参照セクションのレンダラをラップし、描画後に必ず空メッセージ判定を走らせる（冪等）
    ['renderQuoteMilestones', 'renderQuoteCargoInfo', 'renderQuoteCarrierLinks'].forEach(fn => {
      const orig = window[fn];
      if (typeof orig === 'function' && !orig.__refEmptyWrapped) {
        const wrapped = function (...args) {
          const r = orig.apply(this, args);
          if (typeof window.updateQuoteRefEmpty === 'function') window.updateQuoteRefEmpty();
          return r;
        };
        wrapped.__refEmptyWrapped = true;
        window[fn] = wrapped;
      }
    });
    if (typeof window.updateQuoteRefEmpty === 'function') window.updateQuoteRefEmpty();
    updateQuoteStatusUI();
    window.updateQuoteSummary();
    // ⚙設定ドロップダウンは外側クリックで閉じる（ネイティブ <details> は外側クリックで閉じないため）
    document.addEventListener('click', function (e) {
      const gear = document.getElementById('cmdbarGear');
      if (gear && gear.open && !gear.contains(e.target)) gear.open = false;
    });
  }

  // ========== フローティング電卓 ==========
  // グローバル関数はスクリプト評価時に定義（HTML の onclick から呼ばれるため）
  // DOM アクセスは DOMContentLoaded 後に実行（電卓 HTML は </body> 直前のため）
  {
    let _calcExpr = '', _calcPrev = null, _justEvaled = false;
    const SAFE_RE = /^[0-9+\-*/.() ]+$/;
    function _calcDisp(v)    { const el = document.getElementById('calcDisplay'); if (el) el.textContent = v; }
    function _calcSub(v)     { const el = document.getElementById('calcSub');     if (el) el.textContent = v; }
    window.calcKey = function(k) {
      if (k === 'C')  { _calcExpr = ''; _calcPrev = null; _justEvaled = false; _calcDisp('0'); _calcSub(''); return; }
      if (k === '←') { _justEvaled = false; _calcExpr = _calcExpr.slice(0, -1); _calcDisp(_calcExpr || '0'); return; }
      if (k === '±') {
        if (_calcExpr && _calcExpr !== '0') {
          _calcExpr = _calcExpr.startsWith('-') ? _calcExpr.slice(1) : '-' + _calcExpr;
          _calcDisp(_calcExpr);
        }
        return;
      }
      if (k === '=') {
        try {
          const safe = _calcExpr.replace(/×/g,'*').replace(/÷/g,'/').replace(/−/g,'-');
          if (!SAFE_RE.test(safe)) { _calcDisp('エラー'); _calcExpr = ''; _justEvaled = false; return; }
          const r = parseFloat(Function('"use strict"; return (' + safe + ')')().toFixed(10));
          _calcSub(_calcExpr + ' =');
          _calcExpr = String(r);
          _calcDisp(r.toLocaleString());
          _calcPrev = r;
          _justEvaled = true;
        } catch { _calcDisp('エラー'); _calcExpr = ''; _calcSub(''); _justEvaled = false; }
        return;
      }
      if (k === '%') {
        try {
          const safe = _calcExpr.replace(/×/g,'*').replace(/÷/g,'/').replace(/−/g,'-');
          if (!SAFE_RE.test(safe)) { _calcDisp('エラー'); _calcExpr = ''; return; }
          const r = parseFloat((Function('"use strict"; return (' + safe + ')')() / 100).toFixed(10));
          _calcExpr = String(r); _calcDisp(r.toLocaleString()); _calcPrev = r; _justEvaled = false;
        } catch { _calcDisp('エラー'); _calcExpr = ''; }
        return;
      }
      // E-14: = の直後に数字を押した場合は新規入力として扱う
      if (_justEvaled && /[0-9.]/.test(k)) {
        _calcExpr = k; _calcPrev = null; _justEvaled = false; _calcDisp(_calcExpr);
        return;
      }
      _justEvaled = false;
      if (_calcPrev !== null && /[0-9.]/.test(k) && /[+\-×÷−]$/.test(_calcExpr)) _calcPrev = null;
      _calcExpr += k;
      _calcDisp(_calcExpr);
    };
    window.toggleCalcWidget = function() {
      const w = document.getElementById('calcWidget');
      if (w) w.classList.toggle('open');
    };
    window.closeCalcWidget = function() {
      const w = document.getElementById('calcWidget');
      if (w) w.classList.remove('open');
    };
    // R-3: 見積タブが非アクティブのときはキー入力を受け付けない（タブ横取り防止）
    // R-4: Esc は上位の main keydown handler で優先処理するためここでは除外
    document.addEventListener('keydown', function(e) {
      const w = document.getElementById('calcWidget');
      if (!w || !w.classList.contains('open')) return;
      const quoteTab = document.getElementById('tab-quote-make');
      if (!quoteTab || !quoteTab.classList.contains('active')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' ||
                 ae.tagName === 'SELECT' || ae.isContentEditable)) return;
      const k = e.key;
      let mapped = null;
      if (/^[0-9]$/.test(k))               mapped = k;
      else if (k === '.')                   mapped = '.';
      else if (k === '+')                   mapped = '+';
      else if (k === '-')                   mapped = '−';
      else if (k === '*')                   mapped = '×';
      else if (k === '/')                   mapped = '÷';
      else if (k === '%')                   mapped = '%';
      else if (k === 'Enter' || k === '=') mapped = '=';
      else if (k === 'Backspace')           mapped = '←';
      else if (k === 'Delete' || k === 'c' || k === 'C') mapped = 'C';
      // Escape は main handler で処理。ここでは何もしない。
      if (mapped === null) return;
      e.preventDefault();
      window.calcKey(mapped);
    });
    // R-5: ドラッグ時に画面外に出ないようにクランプ
    document.addEventListener('DOMContentLoaded', function() {
      const w = document.getElementById('calcWidget');
      const handle = document.getElementById('calcHandle');
      if (!w || !handle) return;
      let sx = 0, sy = 0, ox = 0, oy = 0, drag = false;
      handle.addEventListener('mousedown', e => {
        if (e.target.classList.contains('calc-x')) return;
        drag = true; sx = e.clientX; sy = e.clientY;
        const r = w.getBoundingClientRect(); ox = r.left; oy = r.top;
        e.preventDefault();
      });
      document.addEventListener('mousemove', e => {
        if (!drag) return;
        const maxL = window.innerWidth  - w.offsetWidth;
        const maxT = window.innerHeight - w.offsetHeight;
        const newL = Math.max(0, Math.min(maxL, ox + e.clientX - sx));
        const newT = Math.max(0, Math.min(maxT, oy + e.clientY - sy));
        w.style.left = newL + 'px';
        w.style.top  = newT + 'px';
        w.style.right = 'auto'; w.style.bottom = 'auto';
      });
      document.addEventListener('mouseup', () => { drag = false; });
    });
  }

  // ===== 案件情報（管理番号入力）を右サマリパネルに常時表示 =====
  function fmtJpDate(iso) {
    if (!iso) return '';
    const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return iso;
    return `${m[1]}.${m[2]}.${m[3]}`;
  }
  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ===== 各セクションの説明文を ? ボタンのホバーツールチップに変換 =====
  function initSectionHelpTooltips() {
    const sections = document.querySelectorAll('#tab-quote-make .condition-section');
    sections.forEach(sec => {
      const h2 = sec.querySelector('h2');
      const desc = sec.querySelector('.section-desc');
      if (!h2 || !desc) return;
      // 既に処理済みならスキップ
      if (sec.querySelector('.section-help-wrap')) return;

      // ? ボタンとラッパを生成
      const wrap = document.createElement('span');
      wrap.className = 'section-help-wrap';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'section-help-btn';
      btn.textContent = '?';
      btn.setAttribute('aria-label', 'このセクションの説明');
      btn.tabIndex = 0;
      // 折り畳みヘッダー内にある場合、クリックがトグルに伝播しないように
      btn.addEventListener('click', (e) => e.stopPropagation());

      // ツールチップ用に説明文を移動
      desc.classList.add('section-desc-tip');

      wrap.appendChild(btn);
      wrap.appendChild(desc);
      h2.appendChild(wrap);
    });
  }

  // ===== STEP A: 客先モード／社内モード 切替 =====
  // customer = 客先提示／画面共有用（支払い・乗せ幅・利益・サブコン非表示）
  // internal = 社内編集用（すべて表示）
  window.setQuoteViewMode = function(mode) {
    if (mode !== 'customer' && mode !== 'internal') mode = 'internal';
    const table = document.getElementById('quoteTable');
    const tab = document.getElementById('tab-quote-make');
    if (!table) return;
    table.classList.toggle('customer-mode', mode === 'customer');
    if (tab) tab.classList.toggle('qvm-customer', mode === 'customer');
    document.querySelectorAll('[data-qvm]').forEach(b => {
      b.classList.toggle('is-on', b.dataset.qvm === mode);
    });
    try { localStorage.setItem('quoteViewMode', mode); } catch(e) {}
    if (typeof quoteShowToast === 'function') {
      quoteShowToast(
        mode === 'customer'
          ? '👤 客先モードに切替 — 仕入・利益・サブコン列を非表示'
          : '🔓 社内モードに切替 — 全列表示',
        'info', 2200
      );
    }
  };

  function initQuoteViewMode() {
    // 社内/客先トグルは撤去したため常に社内モード（全列表示）で固定（初期化時はトースト無し）
    const table = document.getElementById('quoteTable');
    const tab = document.getElementById('tab-quote-make');
    if (table) table.classList.remove('customer-mode');
    if (tab) tab.classList.remove('qvm-customer');
    try { localStorage.setItem('quoteViewMode', 'internal'); } catch (e) {}
  }

  // ===== セクション折りたたみは廃止（見積サマリのジャンプ機能で代替） =====
  // 全セクションを常時展開。ヘッダークリック／ダイジェストからの呼び出しは
  // 「そのセクションへスクロール」のみ行う（畳まない）。
  window.QUOTE_ALL_SECTIONS = ['section-ref', 'section-cond', 'section-cargo', 'section-volume', 'section-scope', 'section-remark', 'section-table'];
  window.toggleQuoteSection = function(id) {
    const sec = document.getElementById(id);
    if (!sec) return;
    if (id === 'section-remark' && typeof window.rmsToggle === 'function') { window.rmsToggle(); return; }
    sec.classList.remove('collapsed');   // 念のため常に展開
    sec.scrollIntoView({ block: 'start' });
  };
  // 旧名のエイリアス（下部3セクションの onclick 互換）
  window.toggleQuoteBottomAccordion = window.toggleQuoteSection;

  // 折り畳み時のヘッダー要約を更新
  function updateSectionSummaries() {
    // 管理番号
    const g = id => (document.getElementById(id)?.value || '').trim();
    const refParts = [g('qf-ref'), g('qf-customer'), g('qf-person') && (g('qf-person') + ' 様')].filter(Boolean);
    const sumRef = document.getElementById('sumRef');
    const statusLabel = g('qf-status') || '下書き中';
    if (sumRef) sumRef.textContent = (refParts.length ? '— ' + refParts.join(' / ') : '— 未入力') + '　[' + statusLabel + ']';

    // 引き合い条件
    const condParts = [];
    const inco = g('cond-incoterms'); if (inco && inco !== '設定なし') condParts.push(inco);
    const incoRet = g('cond-incoterms-ret'); if (incoRet && incoRet !== '設定なし' && dirIsRound(_currentDirection)) condParts.push('復路 ' + incoRet);
    if (typeof _currentDirection !== 'undefined' && _currentDirection) {
      condParts.push(dirLabel(_currentDirection));
    }
    if (typeof _currentTransport !== 'undefined' && _currentTransport) {
      let m = _currentTransport === 'air' ? 'Air' : 'Sea';
      if (_currentTransport !== 'air' && typeof _currentSeaSub !== 'undefined' && _currentSeaSub) {
        m += ' ' + _currentSeaSub.toUpperCase();
      }
      condParts.push(m);
    }
    const cargo = g('cond-cargo'); if (cargo) condParts.push(cargo);
    // ※ コンテナ要約は「物量情報」側にのみ表示（貿易条件には出さない）
    const sumCond = document.getElementById('sumCond');
    if (sumCond) sumCond.textContent = condParts.length ? '— ' + condParts.join(' / ') : '— 未入力';

    // 貨物情報
    const cargoParts = [];
    if (cargo) cargoParts.push(cargo);
    const hs = g('cond-hs'); if (hs) cargoParts.push('HS ' + hs);
    const hazmat = g('cond-hazmat'); if (hazmat && hazmat !== 'なし（一般貨物）') cargoParts.push(hazmat);
    const sumCargo = document.getElementById('sumCargo');
    if (sumCargo) sumCargo.textContent = cargoParts.length ? '— ' + cargoParts.join(' / ') : '— 未入力';

    // 物量情報（サイズ・GW・CBM・R/T・CW）
    const volParts = [];
    try {
      const cd = JSON.parse(document.getElementById('cond-container-data')?.value || '[]');
      if (cd.length) volParts.push(cd.map(e => `${e.type}×${e.count}`).join('・'));
    } catch(e) {}
    try {
      const pk = JSON.parse(document.getElementById('cond-packing-data')?.value || '[]');
      const named = pk.filter(e => e.pkg);
      if (named.length) volParts.push(named.map(e => `${e.pkg}×${(e.qty === '' || e.qty == null) ? 1 : Math.max(0, parseInt(e.qty, 10) || 0)}`).join('・')); // 個数は合計と同じ数え方（空＝1・マイナス＝0・小数は切り捨て）
    } catch(e) {}
    // 自動計算メトリクス（GW・CBM・R/T・CW）
    const _m = (typeof window.getCargoMetrics === 'function') ? window.getCargoMetrics() : null;
    const metParts = [];
    if (_m) {
      if (_m.cbm > 0) metParts.push('CBM ' + _m.cbm.toFixed(3));
      if (_m.kg  > 0) metParts.push('GW ' + Math.round(_m.kg).toLocaleString() + 'kg');
      if (_m.rt  > 0) metParts.push('R/T ' + _m.rt.toFixed(3));
      if (_m.cw  > 0 && typeof SharedCalc !== 'undefined') metParts.push('CW ' + SharedCalc.fmtCw(_m.cw) + 'kg');
    }
    const sumVolume = document.getElementById('sumVolume');
    if (sumVolume) sumVolume.textContent = volParts.length ? '— ' + volParts.join(' / ') : '— 未入力';
    // ダイジェスト用：サイズ行＋メトリクス行を改行で（renderQuoteSectionDigest が参照）
    window._volDigest = {
      size: volParts.join(' / '),
      metrics: metParts.join(' / '),
    };
    if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
  }
  window.updateSectionSummaries = updateSectionSummaries;

  // ===== Tab 順の整理 =====
  // Tab で止まらなくてよい部品（マウスや ↑↓、見出しのホバーで使える補助のボタン・参考リンク）。
  // 入力欄の間に挟まって、見積もり番号から明細の品名まで Tab 170 回以上かかっていたため（UI レビュー）
  const TAB_SKIP_SEL = [
    '.cc-step',                 // コンテナ本数の −／＋（数値欄は ↑↓ で増減できる）
    '.section-help-btn',        // 見出しの「?」（ホバーでも説明が出る）
    '.cargo-ref-chip',          // 貨物欄の参考リンク（他法令・税関・各省庁）
    '.hs-tariff-link',          // HS 欄の「WEBタリフ ↗」（参考リンクにも同じものがある）
    '#presetBtns button',       // リマークの定型文・区切り線（本文欄へ直接入れられる）
  ].join(',');
  // グループのボタン：Tab ではグループに 1 回だけ止まり、グループ内は矢印キーで移る（選ぶのは Enter／Space）
  const ROVING_SEL = '#qf-status-btns, #dirBtns, #seaAirBtns, #hazChips, .cc-cat-tabs';
  const ROVING_ON = '.active, .is-on, .is-active, [aria-checked="true"], [aria-pressed="true"], [aria-selected="true"]';

  function _rovingBtns(g) { return [...g.querySelectorAll('button')].filter(b => !b.disabled && b.offsetParent !== null); }
  function _rovingSync(g) {
    const btns = _rovingBtns(g);
    if (!btns.length) return null;
    const cur = btns.find(b => b.matches(ROVING_ON)) || btns[0];
    btns.forEach(b => { b.tabIndex = b === cur ? 0 : -1; });
    return cur;
  }

  function initTabOrder() {
    const tab = document.getElementById('tab-quote-make');
    if (!tab || tab._tabOrder) return;
    tab._tabOrder = true;
    const apply = () => {
      tab.querySelectorAll(TAB_SKIP_SEL).forEach(el => { if (el.getAttribute('tabindex') !== '-1') el.setAttribute('tabindex', '-1'); });
      tab.querySelectorAll(ROVING_SEL).forEach(g => { if (!g.contains(document.activeElement)) _rovingSync(g); });
    };
    let raf = 0;
    // 軽量化（2026-12）：明細の表の中の変化（行の追加・描き直し）では探し直さない（対象の部品は表の中に無い）
    const inTable = n => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return !!(e && e.closest && e.closest('#tableBody, #mcList')); };
    const SEL_ALL = TAB_SKIP_SEL + ',' + ROVING_SEL;
    const relevant = m => !inTable(m.target) && [...m.addedNodes].some(n => n.nodeType === 1 && (n.matches(SEL_ALL) || n.querySelector(SEL_ALL) || !!n.closest(ROVING_SEL)));
    new MutationObserver(muts => { if (!muts.some(relevant)) return; if (!raf) raf = requestAnimationFrame(() => { raf = 0; apply(); }); })
      .observe(tab, { childList: true, subtree: true });
    apply();

    tab.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      const g = e.target.closest && e.target.closest(ROVING_SEL);
      if (!g || e.target.tagName !== 'BUTTON') return;
      const btns = _rovingBtns(g), i = btns.indexOf(e.target);
      if (i < 0) return;
      e.preventDefault();
      const next = btns[(i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + btns.length) % btns.length];
      btns.forEach(b => { b.tabIndex = b === next ? 0 : -1; });
      next.focus();
    });
    // グループへ外から Tab で入ったら、選ばれているボタンに止まる（マウスで押したときは、押したボタンのまま）。出たら、選ばれているボタンに戻す
    let lastPointer = 0;
    tab.addEventListener('pointerdown', () => { lastPointer = Date.now(); }, true);
    tab.addEventListener('focusin', e => {
      const g = e.target.closest && e.target.closest(ROVING_SEL);
      if (!g || (e.relatedTarget && g.contains(e.relatedTarget)) || Date.now() - lastPointer < 600) return;
      const cur = _rovingSync(g);
      if (cur && cur !== e.target && e.target.tagName === 'BUTTON') cur.focus();
    });
    tab.addEventListener('focusout', e => {
      const g = e.target.closest && e.target.closest(ROVING_SEL);
      if (g && !(e.relatedTarget && g.contains(e.relatedTarget))) setTimeout(() => _rovingSync(g), 0);
    });
  }

  // 入力欄ごとに呼び出しを足さずに済むよう、タブ全体の入力・変更と、上部セクションのボタン（方向・輸送モード等）を拾う
  function initSummaryLiveUpdate() {
    const tab = document.getElementById('tab-quote-make');
    if (!tab || tab._sumLive) return;
    tab._sumLive = true;
    let t = null;
    const kick = () => { clearTimeout(t); t = setTimeout(updateSectionSummaries, 300); };
    tab.addEventListener('input', kick);
    tab.addEventListener('change', kick);
    tab.addEventListener('click', e => {
      const sec = e.target.closest && e.target.closest('[id^="section-"]');
      if (sec && sec.id !== 'section-table' && e.target.closest('button')) kick();
    });
  }

  // ===== 左端のセクションナビ（#qSecNav）：管理番号〜費用テーブルの各セクションへのジャンプ =====
  // 押すとそのセクションを開いてスクロール。印（●）＝入力済み（右パネルの要約と同じ判定）。いま見ているセクションを強調する。
  function _updateSecNavMarks(rows) {
    const nav = document.getElementById('qSecNav');
    if (!nav) return;
    nav.querySelectorAll('.q-secnav-btn').forEach(function(btn) {
      const r = rows.find(function(x) { return x[0] === btn.dataset.sec; });
      const filled = !!(r && r[3] && r[3] !== '未入力');
      btn.classList.toggle('is-filled', filled);
      const base = btn.getAttribute('title').replace(/（.*）$/, '');
      btn.setAttribute('title', base + (filled ? '（入力済み）' : '（未入力）'));
    });
  }
  function initSectionNav() {
    const nav = document.getElementById('qSecNav');
    if (!nav || nav._bound) return;
    nav._bound = true;
    nav.addEventListener('click', function(e) {
      const btn = e.target.closest && e.target.closest('.q-secnav-btn');
      if (btn) window.openQuoteSectionFromDigest(btn.dataset.sec);
    });
    // いま見ているセクション：画面の上端（操作バーの下）を過ぎた最後のセクション
    let raf = 0;
    const update = function() {
      raf = 0;
      if (!nav.offsetParent && getComputedStyle(nav).position !== 'fixed') return;
      const ids = Array.from(nav.querySelectorAll('.q-secnav-btn')).map(function(b) { return b.dataset.sec; });
      const line = 190;   // 操作バー・ツールバーの下あたり
      let cur = ids[0];
      ids.forEach(function(id) { const s = document.getElementById(id); if (s && s.getBoundingClientRect().top <= line) cur = id; });
      nav.querySelectorAll('.q-secnav-btn').forEach(function(b) { b.classList.toggle('is-current', b.dataset.sec === cur); });
    };
    window.addEventListener('scroll', function() { if (!raf) raf = requestAnimationFrame(update); }, { passive: true });
    window.addEventListener('resize', function() { if (!raf) raf = requestAnimationFrame(update); });
    update();
  }
  window.initSectionNav = initSectionNav;

  // ===== 見積サマリ：各入力セクションのダイジェスト =====
  // アコーディオンで各セクションが畳まれていても、右パネルで全体を一望できるようにする。
  // クリックでそのセクションを展開（アコーディオン）してスクロール。
  window.renderQuoteSectionDigest = function() {
    if (_quoteBulkUpdate) return;   // 一括更新中はまとめて後で 1 回だけ実行する
    // 下部3セクションの要約を計算（ヘッダー要約スパンにも反映）
    const rowsCount = document.querySelectorAll('#tableBody tr [data-field="nm"]').length;
    const totSell = (document.getElementById('tot-subtotal')?.textContent || '').trim();
    const marginTxt = (document.getElementById('tot-profit')?.querySelector('.tot-margin')?.textContent || '').trim();
    const tableSum = rowsCount ? (rowsCount + '項目' + (totSell && totSell !== '—' ? ' / 売 ' + totSell : '') + (marginTxt ? ' / ' + marginTxt : '')) : '';
    const remarkRaw = ((typeof getRemarkText === 'function' ? getRemarkText() : '') || '').trim();
    // 先頭3行までをプレビュー表示（残りは … で省略）
    const preview3 = (txt) => {
      if (!txt) return '';
      const lines = txt.split(/\r?\n/).map(s => s.trim()).filter(s => s.length);
      const head = lines.slice(0, 3).join('\n');
      return lines.length > 3 ? head + '\n…' : head;
    };
    const remarkImgCount = (typeof getRemarkImages === 'function' ? getRemarkImages().length : 0);
    const remarkSum = preview3(remarkRaw) + (remarkImgCount ? (remarkRaw ? ' ' : '') + `📷${remarkImgCount}` : '');
    const setSum = (id, t) => { const e = document.getElementById(id); if (e) e.textContent = t ? '— ' + t : '— 未入力'; };
    setSum('sumTable', tableSum); setSum('sumRemark', remarkSum);
    if (typeof window.updateQspTabBadges === 'function') window.updateQspTabBadges();

    const el = document.getElementById('qspSectionDigest');
    if (!el) return;
    // 軽量化（2026-12）：右の引き出しを閉じていて見えない間は、費用のツリーを作らない。見えたら 1 回作る（ResizeObserver）
    // 見えているかは ResizeObserver が控えた値で見る（2026-12）。毎回 getClientRects() で確かめると、
    // 1 文字打つたびにその場で画面全体の配置を計算させてしまい重かった（ResizeObserver は見えなくなると幅 0 を知らせる）
    if (el.__digVis === undefined) el.__digVis = el.getClientRects().length > 0;
    if (!el.__digRO && window.ResizeObserver) {
      el.__digRO = new ResizeObserver(ents => {
        const r = ents[ents.length - 1].contentRect; el.__digVis = r.width > 0 || r.height > 0 || el.getClientRects().length > 0;
        if (el.__digVis && el.dataset.stale === '1') { el.dataset.stale = ''; window.renderQuoteSectionDigest(); }
      });
      el.__digRO.observe(el);
    }
    if (!el.__digVis && window.ResizeObserver) { el.dataset.stale = '1'; return; }
    if (!window.ResizeObserver && !el.getClientRects().length) return;
    el.dataset.stale = '';
    const getSpan = id => (document.getElementById(id)?.textContent || '').replace(/^—\s*/, '').trim();
    // 物量情報：サイズ行＋メトリクス行（GW・CBM・R/T・CW）を改行で
    const vd = window._volDigest || {};
    const volText = [vd.size, vd.metrics].filter(Boolean).join('\n');
    const scopeSum = preview3((document.getElementById('qf-scope')?.value || '').trim());
    const rows = [
      ['section-ref',    '🗂️', '管理番号',     getSpan('sumRef')],
      ['section-cond',   '🚢', '貿易条件',     getSpan('sumCond')],
      ['section-cargo',  '📦', '貨物情報',     getSpan('sumCargo')],
      ['section-volume', '📊', '物量情報',     volText],
      ['section-scope',  '🛠️', '作業範囲',     scopeSum],
      ['section-remark', '📑', '全体リマーク', remarkSum],
      ['section-table',  '📋', '費用テーブル', tableSum],
    ];
    _updateSecNavMarks(rows);   // 左端のナビの「入力済み」の印
    // 右パネルは費用テーブルの縮小表示に一本化：各セクションへのジャンプは左端のナビに移したので、ここには費用テーブルの行（合計）とツリーだけを出す
    let html = rows.filter(function(r) { return r[0] === 'section-table'; }).map(function(r) {
      const id = r[0], icon = r[1], label = r[2];
      const empty = !r[3] || r[3] === '未入力';
      const txt = empty ? '未入力' : r[3];
      const open = !document.getElementById(id)?.classList.contains('collapsed');
      return '<button type="button" class="qsp-dig-row' + (open ? ' is-open' : '') + (empty ? ' is-empty' : '') +
        '" onclick="window.openQuoteSectionFromDigest(\'' + id + '\')">' +
        '<span class="qsp-dig-name">' + icon + ' ' + label + '</span>' +
        '<span class="qsp-dig-sum">' + escapeHtml(txt).replace(/\n/g, '<br>') + '</span></button>';
    }).join('');
    // 費用テーブル内のサブコン別／サブコン×パターン別グループへのジャンプ
    const groups = _collectTableGroups();
    window._qspTableGroups = groups;
    if (groups.length) {
      html += '<div class="qsp-dig-tree-actions">' +
        '<button type="button" class="qsp-dig-tree-btn" onclick="window.collapseAllGroups()" title="サブコン・パターンの見出しをすべて折りたたみます（除外状態は変わりません）">▶ すべて折りたたむ</button>' +
        '<button type="button" class="qsp-dig-tree-btn" onclick="window.expandAllGroups()" title="サブコン・パターンの見出しをすべて展開します（除外状態は変わりません）">▼ すべて展開</button>' +
        '</div>';
      let parentSvCollapsed = false, parentPtCollapsed = false;
      // 乗せ幅・粗利率を出すかは表全体で 1 回だけ判定する。
      // 明細ごとに getPreviewVisibility() を呼ぶと行数ぶん DOM 探索が走り、
      // 143 行のプリセット読込で読み込み時間の大半を占めていた。
      const _showInternal = (typeof getPreviewVisibility === 'function')
        ? (getPreviewVisibility().profit !== false) : true;
      // パターンあり・パターン無しの行が同じサブコン内に混在する場合、パターン明けの
      // 「パターン無し」の始点が分かるよう区切りラベルを差し込む（表示専用の合成エントリ）。
      // パターンを一切使っていないサブコンでは元々あいまいさが無いため何も足さない。
      const patternedSv = new Set();
      groups.forEach(function(g) { if (g.level === 1) patternedSv.add(g.sv); });
      const items = [];
      (function() {
        let curSv = null, noPatternOpen = false;
        groups.forEach(function(g, gi) {
          if (g.level === 0) { curSv = g.sv; noPatternOpen = false; }
          if (g.level === 1) { noPatternOpen = false; }
          if (g.level === 2 && patternedSv.has(curSv) && !g.inPattern && !noPatternOpen) {
            noPatternOpen = true;
            let cnt = 0;
            for (let j = gi; j < groups.length && groups[j].level === 2; j++) cnt++;
            items.push({ kind: 'no-pattern', label: 'パターン未設定（' + cnt + '件）', svIdx: gi });
          }
          items.push({ idx: gi, g: g });
        });
      })();
      html += '<div class="qsp-dig-subjumps">' + items.map(function(it) {
        if (it.kind === 'no-pattern') {
          // 直前のサブコン（level0）が折りたたみ中なら区切りラベルも一緒に隠す
          const hiddenByParent = parentSvCollapsed;
          return '<div class="qsp-dig-grp-item qsp-dig-nopattern' + (hiddenByParent ? ' is-parent-collapsed' : '') + '">' +
            '<span class="qsp-dig-subjump is-pattern is-noptn">📎 ' + escapeHtml(it.label) + '</span></div>';
        }
        const g = it.g, i = it.idx;
        if (g.level === 0) { parentSvCollapsed = g.isCollapsed; parentPtCollapsed = false; }
        if (g.level === 1) { parentPtCollapsed = g.isCollapsed; }
        // 親グループが折りたたみ中の行はジャンプタブ側でも非表示
        // レベル2行がパターン折りたたみの影響を受けるのは、その行が実際に
        // 直前のパターンに属している場合のみ（g.inPattern）。パターン明けの
        // 「パターン無し」行が誤って一緒に畳まれる／隠れるのを防ぐ。
        const hiddenByParent = (g.level === 1 && parentSvCollapsed) ||
                               (g.level === 2 && (parentSvCollapsed || (g.inPattern && parentPtCollapsed)));
        const stateCls = (g.isCollapsed ? ' is-collapsed' : '') +
                         (g.isExcluded  ? ' is-excluded'  : '') +
                         (hiddenByParent ? ' is-parent-collapsed' : '');
        const sumHtml = g.sum ? '<span class="qsp-dig-grp-sum">' + escapeHtml(g.sum) + '</span>' : '';
        // 明細行：ドラッグ移動・ジャンプ・表示/非表示トグル・⧉ で別ブランチへコピー
        if (g.level === 2) {
          const hideOn = g.isHidden;
          // 乗せ幅・粗利率（内部指標・利益列が表示中のときのみ）：売値の下に小さく併記
          const showInternal = _showInternal;
          let metaBits = '';
          if (showInternal && !g.isActual) {
            const mkPart = g.mkTxt ? '<span class="qsp-dig-row-mk" title="乗せ幅（単価加算分）">＋' + escapeHtml(g.mkTxt) + '</span>' : '';
            const mgPart = (g.marginPct != null)
              ? '<span class="qsp-dig-row-mg' + (g.marginPct < 0 ? ' is-neg' : '') + '" title="粗利率（JPY換算・行単位）">粗利 ' + g.marginPct.toFixed(1) + '%</span>'
              : '';
            const csPart = g.costTxt ? '<span class="qsp-dig-row-cs" title="仕入（JPY換算）">仕入 ' + escapeHtml(g.costTxt) + '</span>' : '';
            if (csPart || mkPart || mgPart) metaBits = '<span class="qsp-dig-row-meta">' + csPart + mkPart + mgPart + '</span>';
          }
          const priceStack = '<span class="qsp-dig-row-price">' + sumHtml + metaBits + '</span>';
          return '<div class="qsp-dig-grp-item is-row' + stateCls + (hideOn ? ' is-hidden-row' : '') + '" ' +
              'data-qsp-rowid="' + escapeHtml(g.rowId) + '">' +
            '<span class="qsp-dig-row-grip" title="ドラッグでグループ内の並び替え">⠿</span>' +
            '<button type="button" class="qsp-dig-subjump is-detail" ' +
              'onclick="window.jumpToTableRowId(\'' + g.rowId + '\')" title="この行へジャンプ">' +
              '<span class="qsp-dig-row-nm">' + escapeHtml(g.label) + '</span>' + priceStack + '</button>' +
            '<button type="button" class="qsp-dig-row-hide' + (hideOn ? ' is-on' : '') + '" ' +
              'onclick="window._qspToggleRowHide(\'' + g.rowId + '\', event)" ' +
              'title="' + (hideOn ? '見積書で非表示中（クリックで出力に戻す）' : 'この行を見積書（PDF/Excel/CSV/客先プレビュー）に出力しない') + '">' +
              (hideOn ? '🚫' : '👁') + '</button>' +
            '<button type="button" class="qsp-dig-row-copy" ' +
              'onclick="window._qspRowCopyMenu(' + i + ', event)" ' +
              'title="この行を別ブランチ（サブコン/パターン）へコピー">⧉</button>' +
            '</div>';
        }
        const addSv = jsAttr(g.svLabel || '');
        const addPt = jsAttr(g.pt || '');
        // ブランチ別 申し送りメモ（進捗管理）
        const notePt = g.level === 1 ? (g.pt || '') : '';
        const note = (typeof window.getSubconGroupNote === 'function') ? window.getSubconGroupNote(g.sv, notePt) : null;
        const noteTs = note && note.ts ? new Date(note.ts).toLocaleString('ja-JP', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
        const noteBy = note && note.by
          ? ((typeof window.quoteDisplayName === 'function' ? window.quoteDisplayName(note.by) : note.by) || '').replace(/@.*$/, '')
          : '';
        const noteMeta = (noteBy || noteTs)
          ? '<span class="qsp-dig-note-meta">✏️ ' + escapeHtml([noteBy, noteTs].filter(Boolean).join('・')) + '</span>'
          : '';
        const noteLine = note
          ? '<div class="qsp-dig-note-line' + (hiddenByParent ? ' is-parent-collapsed' : '') + '" ' +
              'onclick="window._qspGroupNoteEdit(' + i + ', event)" ' +
              'title="クリックで編集">💬 ' +
              escapeHtml(note.text).replace(/\n/g, '<br>') + noteMeta + '</div>'
          : '';
        return '<div class="qsp-dig-grp-item' + stateCls + '">' +
          '<button type="button" class="qsp-dig-subjump' + (g.level ? ' is-pattern' : ' is-subcon') +
            '" onclick="window.jumpToTableGroupIdx(' + i + ')" title="このグループへジャンプ">' +
            escapeHtml(g.label) + sumHtml + '</button>' +
          '<button type="button" class="qsp-dig-grp-note' + (note ? ' has-note' : '') + '" ' +
            'onclick="window._qspGroupNoteEdit(' + i + ', event)" ' +
            'title="' + (note ? '申し送りを編集' : '申し送りを追加（進捗管理メモ）') + '">💬</button>' +
          '<button type="button" class="qsp-dig-grp-add" ' +
            'onclick="window.addRowToSubconGroup(\'' + addSv + '\',' + (g.pt === window.PT_UNSET_KEY ? 'window.PT_UNSET_KEY' : '\'' + addPt + '\'') + ')" ' +
            'title="このブランチの末尾に行を追加（サブコン/パターンを引き継ぎ）">＋</button>' +
          '<button type="button" class="qsp-dig-grp-collapse" ' +
            'onclick="window._qspGroupAction(' + i + ',\'collapse\')" ' +
            'title="' + (g.isCollapsed ? '展開' : '折りたたみ') + '">' +
            (g.isCollapsed ? '▶' : '▼') + '</button>' +
          '<button type="button" class="qsp-dig-grp-excl" ' +
            'onclick="window._qspGroupAction(' + i + ',\'exclude\')" ' +
            'title="' + (g.isExcluded ? '見積もりに含める' : '見積もりから除外') + '">' +
            (g.isExcluded ? '含む' : '除外') + '</button>' +
          '<button type="button" class="qsp-dig-grp-more" onclick="window._qspGrpMenu(this,event)" title="明細を追加・見積から外す" aria-label="その他の操作">⋯</button>' +
          '</div>' + noteLine;
      }).join('') + '</div>';
    }
    el.innerHTML = html;
    if (typeof window._qspInitRowDrag === 'function') window._qspInitRowDrag();
  };
  // Design 49：会社の頭の［＋］［除外］は［⋯］1 つへ（元のボタンを押すだけ・DOM は残す）
  window._qspGrpMenu = function (btn, ev) {
    if (ev) ev.stopPropagation();
    const old = document.getElementById('qspGrpMenu'); if (old) { old.remove(); return; }
    const item = btn.closest('.qsp-dig-grp-item'); if (!item) return;
    const add = item.querySelector('.qsp-dig-grp-add'), ex = item.querySelector('.qsp-dig-grp-excl');
    const m = document.createElement('div'); m.id = 'qspGrpMenu'; m.className = 'qsp-grp-menu';
    [[add, '＋ 明細を追加'], [ex, ex ? (ex.textContent === '含む' ? '見積に含める' : '見積から外す') : '']].forEach(function (a) {
      if (!a[0]) return; const b = document.createElement('button'); b.type = 'button'; b.textContent = a[1];
      b.onclick = function () { m.remove(); a[0].click(); }; m.appendChild(b);
    });
    document.body.appendChild(m);
    const r = btn.getBoundingClientRect(); m.style.top = (r.bottom + 4) + 'px'; m.style.left = Math.max(8, r.right - 150) + 'px';
    setTimeout(function () { document.addEventListener('click', function f() { m.remove(); document.removeEventListener('click', f); }); }, 0);
  };
  // 費用テーブルのサブコン／パターン見出し行＋明細行を DOM 順に収集（ジャンプ用）
  function _collectTableGroups() {
    const out = [];
    document.querySelectorAll('#tableBody tr').forEach(function(tr) {
      const isCollapsed = tr.classList.contains('is-collapsed');
      const isExcluded  = tr.classList.contains('is-excluded');
      if (tr.classList.contains('subcon-group-header')) {
        const sum = (tr.querySelector('.subcon-group-sum')?.textContent || '').trim();
        out.push({ level: 0, sv: tr.dataset.svKey || '', svLabel: tr.dataset.svLabel || '', pt: '',
                   label: (tr.querySelector('.subcon-group-label')?.textContent || '').trim(),
                   sum, isCollapsed, isExcluded, el: tr });
        return;
      }
      if (tr.classList.contains('subcon-subgroup-header') && tr.classList.contains('is-pattern')) {
        const sv = tr.dataset.svKey || '', pt = tr.dataset.ptKey || '';
        // 親サブコンの表示名を探す
        let svLabel = '';
        const phdr = document.querySelector('#tableBody tr.subcon-group-header[data-sv-key="' + CSS.escape(sv) + '"]');
        if (phdr) svLabel = phdr.dataset.svLabel || '';
        let sum = '';
        const tbody = document.getElementById('tableBody');
        if (tbody) {
          for (const r of tbody.querySelectorAll('tr[data-pt-sum]')) {
            if ((r.dataset.svKey || '') === sv && (r.dataset.ptKey || '') === pt) {
              sum = (r.querySelector('.subcon-subtotal-sum')?.textContent || '').trim();
              break;
            }
          }
        }
        out.push({ level: 1, sv, svLabel, pt,
                   label: '↳ ' + (tr.querySelector('.subcon-subgroup-leg')?.textContent || '').trim(),
                   sum, isCollapsed, isExcluded, el: tr });
        return;
      }
      // 明細行（実データ行）：名称＋売値（JPY換算）を収集
      if (tr.dataset.virtual || tr.dataset.type) return;
      if (!tr.id || tr.id.indexOf('row-') !== 0) return;
      const id = tr.id.slice(4);
      const nm = (document.getElementById('nm-' + id)?.value || '').trim();
      const num = eid => parseFloat(document.getElementById(eid)?.value) || 0;
      const bq = num('bq-' + id) || num('pq-' + id);
      const bp = num('bp-' + id);
      const bc = document.getElementById('bc-' + id)?.value || 'JPY';
      const pq = num('pq-' + id);
      const pp = num('pp-' + id);
      const pc = document.getElementById('pc-' + id)?.value || 'JPY';
      const mkRaw = num('mk-' + id);   // 乗せ幅（請求通貨・単価加算分）
      let sell = applyRowMin(bq * bp, id, 'sell'), mark = '';
      if (bc !== 'JPY' && typeof toJPY === 'function') { sell = toJPY(sell, bc); mark = '※'; }
      let cost = applyRowMin(pq * pp, id, 'cost');
      if (pc !== 'JPY' && typeof toJPY === 'function') cost = toJPY(cost, pc);
      const isActual = tr.dataset.actual === '1';
      const sum = sell ? '¥' + Math.round(sell).toLocaleString('ja-JP') + mark : '';
      // 乗せ幅（請求通貨建て・単価あたり）と粗利率（JPY換算・行単位）
      const mkTxt = mkRaw ? (bc === 'JPY' ? '¥' + Math.round(mkRaw).toLocaleString('ja-JP')
                                          : mkRaw.toLocaleString('ja-JP', { maximumFractionDigits: 2 }) + ' ' + bc) : '';
      let marginPct = null;
      if (!isActual && sell > 0) {
        marginPct = (typeof SharedCalc !== 'undefined' && SharedCalc.grossMarginPct)
          ? SharedCalc.grossMarginPct(sell, cost) : ((sell - cost) / sell * 100);
      }
      const isHidden = tr.dataset.hideQuote === '1';
      const suffix = (tr.dataset.cond === '1' ? '（必要時）' : '') + (tr.dataset.refInfo === '1' ? '（参考）' : '');
      // 直前のパターン見出し（level1）に実際に属するか。renderSubconGroups() が
      // パターン配下の行にのみ付与する subcon-subchild クラスで判定する。
      // これが無いと、パターンの後に続く「パターン無し」の行まで見た目上その
      // パターンの子として並んでしまい、折りたたみ状態も誤って引き継いでしまう。
      const inPattern = tr.classList.contains('subcon-subchild');
      const costTxt = cost ? '¥' + Math.round(cost).toLocaleString('ja-JP') : '';   // 仕入（JPY換算・MIN適用後）
      out.push({ level: 2, rowId: tr.id, mkTxt, costTxt, marginPct, isActual, inPattern,
                 label: (nm || '（名称未入力）') + suffix,
                 sum, isCollapsed: false, isExcluded, isHidden, el: tr });
    });
    return out;
  }
  // ジャンプタブから折りたたみ・除外を操作（既存テーブル見出しのボタンを内部クリック）
  window._qspGroupAction = function(i, action) {
    const g = (window._qspTableGroups || [])[i];
    if (!g || !g.el) return;
    const btnSel = action === 'collapse'
      ? '.subcon-group-toggle, .subcon-subgroup-toggle'
      : '.subcon-group-excl, .subcon-subgroup-excl';
    const btn = g.el.querySelector(btnSel);
    if (btn) btn.click(); // row.js 側が状態更新（_applyGroupStates）
    // _applyGroupStates は renderQuoteSectionDigest を呼ばないため明示的に再描画
    if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
  };
  window.jumpToTableGroupIdx = function(i) {
    const g = (window._qspTableGroups || [])[i];
    if (!g) return;
    const sec = document.getElementById('section-table');
    if (sec && sec.classList.contains('collapsed') && typeof toggleQuoteSection === 'function') toggleQuoteSection('section-table');
    const sel = g.pt ? '#tableBody tr.subcon-subgroup-header.is-pattern' : '#tableBody tr.subcon-group-header';
    let target = null;
    document.querySelectorAll(sel).forEach(function(tr) {
      if (target) return;
      if (g.pt) { if ((tr.dataset.svKey || '') === g.sv && (tr.dataset.ptKey || '') === g.pt) target = tr; }
      else      { if ((tr.dataset.svKey || '') === g.sv) target = tr; }
    });
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    target.classList.add('grp-flash');
    setTimeout(function() { target.classList.remove('grp-flash'); }, 1200);
  };
  // 明細行の「⧉」→ コピー先ブランチ選択メニューを表示
  window._qspRowCopyMenu = function(i, ev) {
    ev.stopPropagation();
    document.getElementById('qspCopyMenu')?.remove();
    const groups = window._qspTableGroups || [];
    const g = groups[i];
    if (!g || g.level !== 2) return;
    // この明細行が属するブランチ（直前の見出し）を特定
    let curSv = null, curPt = '';
    for (let j = i - 1; j >= 0; j--) {
      if (groups[j].level === 1) { curSv = groups[j].svLabel || ''; curPt = groups[j].pt || ''; break; }
      if (groups[j].level === 0) { curSv = groups[j].svLabel || ''; curPt = ''; break; }
    }
    // コピー先候補：全パターンブランチ＋パターンを持たないサブコンブランチ（自ブランチは除外）
    const targets = [];
    groups.forEach(function(h) {
      if (h.level === 0) {
        const hasPt = groups.some(x => x.level === 1 && x.sv === h.sv);
        if (!hasPt) targets.push({ sv: h.svLabel || '', pt: '', label: h.svLabel || '（サブコン未設定）' });
      } else if (h.level === 1) {
        targets.push({ sv: h.svLabel || '', pt: h.pt || '',
                       label: (h.svLabel || '（サブコン未設定）') + ' ▸ ' + (h.pt || '—') });
      }
    });
    const list = targets.filter(t => !(t.sv === curSv && t.pt === curPt));
    if (!list.length) {
      if (typeof quoteShowToast === 'function') quoteShowToast('⚠️ コピー先になる別ブランチがありません', 'warn');
      return;
    }
    const menu = document.createElement('div');
    menu.id = 'qspCopyMenu';
    menu.className = 'qsp-copy-menu';
    const title = document.createElement('div');
    title.className = 'qsp-copy-menu-title';
    title.textContent = '⧉ コピー先ブランチを選択';
    menu.appendChild(title);
    list.forEach(function(t) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'qsp-copy-menu-item';
      b.textContent = t.label;
      b.addEventListener('click', function() {
        menu.remove();
        if (typeof window.copyRowToSubconGroup !== 'function') return;
        const newId = window.copyRowToSubconGroup(g.rowId, t.sv, t.pt);
        if (newId && typeof quoteShowToast === 'function') {
          quoteShowToast('⧉ 「' + t.label + '」の末尾にコピーしました', 'success');
        }
      });
      menu.appendChild(b);
    });
    (document.getElementById('tab-quote-make') || document.body).appendChild(menu);
    const r = ev.currentTarget.getBoundingClientRect();
    menu.style.top  = Math.max(8, Math.min(r.bottom + 4, window.innerHeight - menu.offsetHeight - 8)) + 'px';
    menu.style.left = Math.max(8, Math.min(r.left - 140, window.innerWidth - menu.offsetWidth - 8)) + 'px';
    const closer = function(e2) {
      if (!menu.isConnected || !menu.contains(e2.target)) {
        menu.remove();
        document.removeEventListener('click', closer);
      }
    };
    setTimeout(function() { document.addEventListener('click', closer); }, 0);
  };
  // ブランチの「💬」→ 申し送りメモ編集ポップアップ（進捗管理用）
  window._qspGroupNoteEdit = function(i, ev) {
    ev.stopPropagation();
    document.getElementById('qspNotePop')?.remove();
    const groups = window._qspTableGroups || [];
    const g = groups[i];
    if (!g || g.level === 2) return;
    const pt = g.level === 1 ? (g.pt || '') : '';
    const cur = (typeof window.getSubconGroupNote === 'function') ? window.getSubconGroupNote(g.sv, pt) : null;
    const pop = document.createElement('div');
    pop.id = 'qspNotePop';
    pop.className = 'qsp-note-pop';
    const title = document.createElement('div');
    title.className = 'qsp-note-pop-title';
    title.textContent = '💬 申し送り：' + (g.label || '').replace(/^↳\s*/, '');
    pop.appendChild(title);
    const ta = document.createElement('textarea');
    ta.className = 'qsp-note-pop-ta';
    ta.rows = 3;
    ta.placeholder = '例）見積依頼済み・回答待ち（Ctrl+Enter で保存）';
    ta.value = cur ? cur.text : '';
    pop.appendChild(ta);
    if (cur && (cur.ts || cur.by)) {
      const meta = document.createElement('div');
      meta.className = 'qsp-note-pop-meta';
      const byName = cur.by
        ? ((typeof window.quoteDisplayName === 'function' ? window.quoteDisplayName(cur.by) : cur.by) || '').replace(/@.*$/, '')
        : '';
      meta.textContent = '最終更新: ' + (cur.ts ? new Date(cur.ts).toLocaleString('ja-JP') : '—') +
        (byName ? '（✏️ ' + byName + '）' : '');
      pop.appendChild(meta);
    }
    const btns = document.createElement('div');
    btns.className = 'qsp-note-pop-btns';
    const applyNote = function(text, toastMsg, toastType) {
      window.setSubconGroupNote(g.sv, pt, text);
      pop.remove();
      if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
      if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
      if (typeof scheduleSnapshot === 'function') scheduleSnapshot();
      if (typeof quoteShowToast === 'function') quoteShowToast(toastMsg, toastType);
    };
    const save = document.createElement('button');
    save.type = 'button'; save.className = 'qsp-note-pop-save'; save.textContent = '保存';
    save.addEventListener('click', function() {
      applyNote(ta.value, ta.value.trim() ? '💬 申し送りを保存しました' : '💬 申し送りを削除しました', 'success');
    });
    btns.appendChild(save);
    if (cur) {
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'qsp-note-pop-del'; del.textContent = '削除';
      del.addEventListener('click', function() { applyNote('', '💬 申し送りを削除しました', 'info'); });
      btns.appendChild(del);
    }
    const cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'qsp-note-pop-cancel'; cancel.textContent = 'キャンセル';
    cancel.addEventListener('click', function() { pop.remove(); });
    btns.appendChild(cancel);
    pop.appendChild(btns);
    (document.getElementById('tab-quote-make') || document.body).appendChild(pop);
    const r = ev.currentTarget.getBoundingClientRect();
    pop.style.top  = Math.max(8, Math.min(r.bottom + 4, window.innerHeight - pop.offsetHeight - 8)) + 'px';
    pop.style.left = Math.max(8, Math.min(r.left - 200, window.innerWidth - pop.offsetWidth - 8)) + 'px';
    ta.addEventListener('keydown', function(e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save.click(); }
      if (e.key === 'Escape') { e.stopPropagation(); pop.remove(); }
    });
    setTimeout(function() { ta.focus(); }, 30);
    const closer = function(e2) {
      if (!pop.isConnected) { document.removeEventListener('mousedown', closer); return; }
      if (!pop.contains(e2.target)) { pop.remove(); document.removeEventListener('mousedown', closer); }
    };
    setTimeout(function() { document.addEventListener('mousedown', closer); }, 0);
  };
  // ジャンプタブの明細行クリック → 該当行へスクロール＆ハイライト
  window.jumpToTableRowId = function(rowId) {
    const sec = document.getElementById('section-table');
    if (sec && sec.classList.contains('collapsed') && typeof toggleQuoteSection === 'function') toggleQuoteSection('section-table');
    const tr = document.getElementById(rowId);
    if (!tr) return;
    tr.scrollIntoView({ block: 'center', behavior: 'smooth' });
    tr.classList.add('grp-flash');
    setTimeout(function() { tr.classList.remove('grp-flash'); }, 1200);
  };
  window.openQuoteSectionFromDigest = function(id) {
    const sec = document.getElementById(id);
    if (!sec) return;
    if (id === 'section-remark' && typeof window.rmsOpen === 'function') { window.rmsOpen(); return; }   // 全体リマークは画面下の引き出しを開く
    if (sec.classList.contains('collapsed') && typeof toggleQuoteSection === 'function') toggleQuoteSection(id);
    sec.scrollIntoView({ block: 'start' });
  };
  // ジャンプタブの明細行「👁/🚫」→ 見積書表示/非表示トグル（テーブル行と連動）
  window._qspToggleRowHide = function(rowId, ev) {
    if (ev) { ev.preventDefault(); ev.stopPropagation(); }
    if (typeof window.toggleRowHideQuoteById === 'function') window.toggleRowHideQuoteById(rowId);
    if (typeof window.renderQuoteSectionDigest === 'function') window.renderQuoteSectionDigest();
  };
  // ジャンプタブ明細行のドラッグ並び替え（グループ内のみ）。デリゲートで一度だけ束ねる
  window._qspInitRowDrag = function() {
    const box = document.getElementById('qspSectionDigest');
    if (!box || box.dataset.dragBound === '1') return;
    box.dataset.dragBound = '1';
    // ネイティブ HTML5 D&D は使わない。ブラウザのドラッグループが正常終了しないと
    // クリックもキー入力も一切通らなくなる（＝フリーズしたように見える）ため、
    // pointerdown/move/up による自前実装にしている（constants.js の startPointerDrag）。
    let lastOver = null;   // 直前に挿入マークを付けた要素（全件走査を避ける）
    let lastPos  = null;   // 直前のマーク位置（'qsp-drop-top' | 'qsp-drop-bottom'）
    const clearMarks = () => {
      if (lastOver) { lastOver.classList.remove('qsp-drop-top', 'qsp-drop-bottom'); lastOver = null; }
      lastPos = null;
    };
    const resetAll = () => {
      document.querySelectorAll('#qspSectionDigest .qsp-row-dragging')
        .forEach(el => el.classList.remove('qsp-row-dragging'));
      document.querySelectorAll('#qspSectionDigest .qsp-drop-top, #qspSectionDigest .qsp-drop-bottom')
        .forEach(el => el.classList.remove('qsp-drop-top', 'qsp-drop-bottom'));
      lastOver = null; lastPos = null;
    };

    box.addEventListener('pointerdown', function(e) {
      if (e.button !== 0) return;
      if (e.target.closest('button, input, select, textarea, a')) return;
      const item = e.target.closest('.qsp-dig-grp-item.is-row[data-qsp-rowid]');
      if (!item) return;
      e.preventDefault();
      const srcId = item.dataset.qspRowid;
      let drop = null;   // { tgtId, after }

      window.startPointerDrag(e, {
        onStart() { item.classList.add('qsp-row-dragging'); },
        onMove(x, y) {
          const el = document.elementFromPoint(x, y);
          const over = el && el.closest ? el.closest('.qsp-dig-grp-item.is-row[data-qsp-rowid]') : null;
          drop = null;
          if (!over || over.dataset.qspRowid === srcId) { clearMarks(); return; }
          // 並び替えは同じサブコン／パターン内のみ。別グループの上ではマークを出さない。
          if (typeof window.canMoveTableRowWithinGroup === 'function'
              && !window.canMoveTableRowWithinGroup(srcId, over.dataset.qspRowid)) {
            clearMarks(); return;
          }
          const r = over.getBoundingClientRect();
          const after = y > r.top + r.height / 2;
          const pos = after ? 'qsp-drop-bottom' : 'qsp-drop-top';
          drop = { tgtId: over.dataset.qspRowid, after };
          // 対象・位置が前回と同じなら DOM を書き換えない（143 項目規模での再計算を避ける）
          if (lastOver === over && lastPos === pos) return;
          if (lastOver && lastOver !== over) {
            lastOver.classList.remove('qsp-drop-top', 'qsp-drop-bottom');
          }
          over.classList.remove('qsp-drop-top', 'qsp-drop-bottom');
          over.classList.add(pos);
          lastOver = over; lastPos = pos;
        },
        onDrop() {
          if (!drop) return;
          resetAll();   // 再描画で要素が消える前に後始末する
          const ok = (typeof window.moveTableRowWithinGroup === 'function')
            && window.moveTableRowWithinGroup(srcId, drop.tgtId, drop.after);
          if (!ok && typeof quoteShowToast === 'function') {
            quoteShowToast('⚠️ 並び替えは同じサブコン／パターン内でのみ可能です', 'warn', 2600);
          }
          // 再描画は moveTableRowWithinGroup 内の renderSubconGroups が行う
        },
        onEnd: resetAll,
      });
    });
  };

  // ===== 見積サマリ：タブ切替（要約／輸送／金額／チャット） =====
  window.QSP_TABS = ['digest', 'flow', 'fin', 'chat'];
  window.qspSetTab = function(tab) {
    if (!window.QSP_TABS.includes(tab)) tab = 'digest';
    window.QSP_TABS.forEach(t => {
      const pane = document.getElementById('qspPane-' + t);
      const btn  = document.getElementById('qspTabBtn-' + t);
      const on = (t === tab);
      if (pane) pane.classList.toggle('is-active', on);
      if (btn)  { btn.classList.toggle('is-active', on); btn.setAttribute('aria-selected', on ? 'true' : 'false'); }
    });
    if (tab === 'chat' && typeof window.qspLoadChat === 'function') window.qspLoadChat();
    try { localStorage.setItem('quoteSummaryTab_v1', tab); } catch(e) {}
  };
  window.updateQspTabBadges = function() {
    if (_quoteBulkUpdate) return;   // 一括更新中はまとめて後で 1 回だけ実行する
    // 金額タブ：費用項目数
    const rows = document.querySelectorAll('#tableBody tr [data-field="nm"]').length;
    const finBtn = document.getElementById('qspTabBtn-fin');
    if (finBtn) finBtn.innerHTML = '💰 金額' + (rows ? ' <span class="qsp-tab-badge">' + rows + '</span>' : '') + (window._qdgCount ? ' <span class="qsp-tab-badge qsp-tab-badge-warn" title="見積の診断で要確認の点があります">!</span>' : '');
    // 輸送タブ：作業範囲が出ていれば●
    const hasFlow = document.getElementById('qspMilestones') && document.getElementById('qspMilestones').style.display !== 'none';
    const flowBtn = document.getElementById('qspTabBtn-flow');
    if (flowBtn) flowBtn.innerHTML = '🚚 輸送' + (hasFlow ? ' <span class="qsp-tab-dot"></span>' : '');
  };

  // 起動時に保存済みの折り畳み状態を復元
  function initQuoteSectionCollapse() {
    // 折りたたみは廃止：全セクションを常時展開（見積サマリのジャンプ機能で代替）
    const _all = window.QUOTE_ALL_SECTIONS || ['section-ref','section-cond','section-cargo','section-volume','section-table','section-remark'];
    _all.forEach(id => document.getElementById(id)?.classList.remove('collapsed'));
    try { localStorage.removeItem('quoteSectionCollapse_v1'); } catch(e) {}
    updateSectionSummaries();
  }

  // セクションに意味のある入力があるか
  function _sectionHasContent(id) {
    const g = fid => (document.getElementById(fid)?.value || '').trim();
    if (id === 'section-ref') {
      return !!(g('qf-ref') || g('qf-customer') || g('qf-person'));
    }
    if (id === 'section-cond') {
      if (g('cond-incoterms')) return true;
      if (typeof _currentDirection !== 'undefined' && _currentDirection) return true;
      if (typeof _currentTransport !== 'undefined' && _currentTransport) return true;
      return false;
    }
    if (id === 'section-cargo') {
      if (g('cond-cargo') || g('cond-hs')) return true;
      if (g('cond-hazmat') && g('cond-hazmat') !== 'なし（一般貨物）') return true;
      return false;
    }
    if (id === 'section-volume') {
      try { if (JSON.parse(document.getElementById('cond-container-data')?.value || '[]').length) return true; } catch(e) {}
      try { if (JSON.parse(document.getElementById('cond-packing-data')?.value || '[]').length) return true; } catch(e) {}
      return false;
    }
    return false;
  }

  // ===== 行操作ツールバー：詳細操作の折り畳みトグル =====
  window.toggleRowToolsDetail = function(btn) {
    const panel = document.getElementById('rowToolsDetail');
    if (!panel) return;
    const willOpen = panel.hasAttribute('hidden');
    if (willOpen) panel.removeAttribute('hidden');
    else          panel.setAttribute('hidden', '');
    if (btn) btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  };

  // ===== ツールバー ドロップダウンメニュー =====
  window.toggleTbMenu = function(name, ev) {
    if (ev) ev.stopPropagation();
    const menus = document.querySelectorAll('#tab-quote-make .tb-menu');
    menus.forEach(m => {
      const isTarget = m.dataset.tbMenu === name;
      const open = isTarget && !m.classList.contains('is-open');
      m.classList.toggle('is-open', open);
      const btn = m.querySelector('.save-btn-menu');
      if (btn) btn.classList.toggle('is-open', open);
    });
  };

  window.closeTbMenus = function() {
    document.querySelectorAll('#tab-quote-make .tb-menu.is-open').forEach(m => {
      m.classList.remove('is-open');
      const btn = m.querySelector('.save-btn-menu');
      if (btn) btn.classList.remove('is-open');
    });
  };

  // メニュー外クリックで閉じる
  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('#tab-quote-make .tb-menu')) {
      window.closeTbMenus();
    }
  });
  // Escで閉じる
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') window.closeTbMenus();
  });

  // ===== 「このタブの使い方」をメニューから表示 =====
  window.openQuoteTabHelp = function() {
    const el = document.getElementById('quoteTabHelp');
    if (!el) return;
    el.style.display = '';
    el.open = true;
    // スムーズに位置合わせ（スクロール）
    const rect = el.getBoundingClientRect();
    const top = window.scrollY + rect.top - 80;
    window.scrollTo({ top, behavior: 'smooth' });
  };

  // ===== 用語の説明ドロワー（全画面・全テーマ共通／Design 35 案A2）=====
  // 中身は #quoteGlossary 直後の <ul>（用語集）の <li> から作る（用語集の本文はここ 1 か所だけを直せばよい。
  // 見積入力以外の画面でも、index.html の静的な DOM から読むので使える）。重ねて開く（本文は押し縮めない）。
  // 分類は用語の名前から決めるルール（データは増やさない）。1 つの用語が複数の分類に入ってよい。
  const _GL_GROUPS = [['all', '全部'], ['fav', 'よく使う'], ['table', '見積の表の見方'], ['qty', '数量・重量・コンテナ'], ['party', '港・取引先'], ['charge', 'チャージ'], ['doc', '書類・申告']];
  const _GL_RULES = {
    fav: /仕入|サブコン|R\/T|FCL|POL|THC/,
    table: /仕入|^※|パターン|^CD|サブコン|ヨコヨコ|マスター/,
    qty: /W\/M|R\/T|C\/W|GP|RF|FCL/,
    party: /POL|キャリア|実運送人|NVOCC|コローダー|サブコン/,
    charge: /THC|DEM|BAF|CAF|PSS|GRI/,
    doc: /D\/O|S\/I|VGM|AMS|DGD|MSDS/
  };
  function _glGroupsOf(term) { return Object.keys(_GL_RULES).filter(k => _GL_RULES[k].test(term)); }
  function _glBuild() {
    const ul = document.querySelector('#quoteGlossary + ul');
    if (!ul) return [];
    return Array.from(ul.children).map(li => {
      const c = li.cloneNode(true);
      const st = c.querySelector('strong');
      const term = st ? st.textContent.trim() : '';
      if (st) st.remove();
      const rest = c.innerHTML.replace(/^\s*[：:]\s*/, '');
      // 「正式名（説明）」の形だけ分ける。「A（a）／ B（b）」のように括弧が複数あるものは、そのまま本文に出す
      const m = (rest.match(/[（(]/g) || []).length === 1 ? rest.match(/^([^（(<]*)[（(]([\s\S]*)[）)]\s*$/) : null;
      return { term, full: m ? m[1].trim() : '', body: m ? m[2] : rest, groups: _glGroupsOf(term) };
    });
  }
  let _glGroup = 'fav', _glPinned = false, _glOpenTab = '', _glObs = null;
  const _glEsc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function _glRender(q, group) {
    const list = document.querySelector('#glossaryDrawer .gl-list');
    if (!list) return;
    const needle = (q || '').trim().toLowerCase();
    // 検索語があるときは分類にかかわらず全体から探す（見つからない原因を分類にしない）
    const items = _glBuild().filter(it => (needle || group === 'all' || it.groups.indexOf(group) >= 0) &&
      (!needle || (it.term + ' ' + it.full + ' ' + it.body.replace(/<[^>]+>/g, '')).toLowerCase().includes(needle)));
    list.innerHTML = items.length ? items.map(it =>
      '<div class="gl-item"><div class="gl-term">' + _glEsc(it.term) + '</div><div class="gl-body">' +
      '<div class="gl-full">' + _glEsc(it.full) + '</div><div class="gl-desc">' + it.body + '</div></div></div>').join('')
      : '<div class="gl-empty"><div class="gl-empty-ic" aria-hidden="true">🔍</div>' +
        '<p class="gl-empty-t">「' + _glEsc((q || '').trim()) + '」は見つかりませんでした</p>' +
        '<p class="gl-empty-d">言い方を変えるか、よく使う用語から探してください。それでも無いときは、用語の追加をおくってください。</p>' +
        '<button type="button" class="gl-empty-btn">💡 この用語を追加してほしい</button></div>';
  }
  function _glActiveTabId() { const t = document.querySelector('.tab-content.active'); return t ? t.id : ''; }
  function _glWatch(on) {
    if (_glObs) { _glObs.disconnect(); _glObs = null; }
    if (!on) return;
    _glObs = new MutationObserver(() => {   // 画面（タブ）を切り替えたら閉じる（📌 固定のときは残す）
      const d = document.getElementById('glossaryDrawer');
      if (d && !d.hidden && !_glPinned && _glActiveTabId() !== _glOpenTab) window.closeQuoteGlossary();
    });
    document.querySelectorAll('.tab-content').forEach(t => _glObs.observe(t, { attributes: true, attributeFilter: ['class'] }));
  }
  function _glBuildDrawer() {
    const d = document.createElement('aside');
    d.id = 'glossaryDrawer'; d.className = 'glossary-drawer'; d.hidden = true;
    d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', '用語の説明');
    d.innerHTML = '<div class="gl-handle" aria-hidden="true"></div>' +
      '<div class="gl-head"><span class="gl-title">📖 用語の説明</span>' +
      '<button type="button" class="gl-pin" aria-pressed="false" title="固定する（画面を切り替えても開いたままにします）">📌</button>' +
      '<button type="button" class="gl-close" aria-label="閉じる">✕</button></div>' +
      '<input type="search" class="gl-search" placeholder="用語を検索（例：R/T、燃油）" aria-label="用語を検索">' +
      '<div class="gl-groups">' + _GL_GROUPS.map(g => '<button type="button" data-g="' + g[0] + '">' + g[1] + '</button>').join('') + '</div>' +
      '<div class="gl-list"></div>';
    document.body.appendChild(d);
    const q = d.querySelector('.gl-search');
    q.addEventListener('input', () => _glRender(q.value, _glGroup));
    d.querySelector('.gl-groups').addEventListener('click', e => {
      const b = e.target.closest('button[data-g]'); if (!b) return;
      _glGroup = b.dataset.g;
      d.querySelectorAll('.gl-groups button').forEach(x => x.classList.toggle('is-on', x === b));
      _glRender(q.value, _glGroup);
    });
    d.querySelector('.gl-close').addEventListener('click', () => window.closeQuoteGlossary());
    d.querySelector('.gl-pin').addEventListener('click', e => {
      _glPinned = !_glPinned; e.currentTarget.setAttribute('aria-pressed', _glPinned ? 'true' : 'false');
      e.currentTarget.classList.toggle('is-on', _glPinned);
    });
    d.querySelector('.gl-list').addEventListener('click', e => {
      if (!e.target.closest('.gl-empty-btn')) return;
      const word = q.value.trim();
      window.closeQuoteGlossary();
      if (typeof window.fbOpenIdea === 'function') {
        window.fbOpenIdea();
        setTimeout(() => { const t = document.getElementById('fbTitle'); if (t && !t.value) { t.value = '用語の追加：' + word; t.dispatchEvent(new Event('input', { bubbles: true })); } }, 80);
      }
    });
    // 外側を押したら閉じる（❓のカード・❓ボタン・ⓘの吹き出しは「外側」にしない）
    document.addEventListener('click', e => {
      if (d.hidden || _glPinned || !e.target.isConnected) return;   // 📌 固定のときは外側を押しても閉じない
      if (e.target.closest('#glossaryDrawer, #fbHelpCard, #fbQuickFab, #hintI, .hint-i, .q-glossary-btn')) return;
      window.closeQuoteGlossary();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !d.hidden) { window.closeQuoteGlossary(); } });
    return d;
  }
  window.closeQuoteGlossary = function() {
    const d = document.getElementById('glossaryDrawer');
    if (d) d.hidden = true;
    _glWatch(false);
    document.body.classList.remove('gl-open');
    document.dispatchEvent(new CustomEvent('glossary:toggle', { detail: { open: false } }));
  };
  // 用語の説明を開く。引数に検索語を渡すと、その語を検索した状態で開く。すでに開いているときに引数なしで呼ぶと閉じる（トグル）
  window.openQuoteGlossary = function(query) {
    const word = typeof query === 'string' ? query : '';
    if (!document.querySelector('#quoteGlossary + ul')) return;
    const d = document.getElementById('glossaryDrawer') || _glBuildDrawer();
    if (!d.hidden && !word) { window.closeQuoteGlossary(); return; }
    d.hidden = false;
    document.body.classList.add('gl-open');
    _glOpenTab = _glActiveTabId(); _glWatch(true);
    const q = d.querySelector('.gl-search');
    q.value = word;
    _glGroup = word ? 'all' : 'fav';   // 既定は「よく使う」（初めての人が辞書の全部を見なくて済む）
    d.querySelectorAll('.gl-groups button').forEach(x => x.classList.toggle('is-on', x.dataset.g === _glGroup));
    _glRender(q.value, _glGroup);
    document.dispatchEvent(new CustomEvent('glossary:toggle', { detail: { open: true } }));
    setTimeout(() => { try { q.focus({ preventScroll: true }); } catch (e) { q.focus(); } }, 30);
  };

  // ===== ステータスボタン =====
  function setQuoteStatus(status) {
    const hidden = document.getElementById('qf-status');
    if (hidden) {
      hidden.value = status;
      // change イベントをバブリングさせて auto-save をトリガー
      hidden.dispatchEvent(new Event('change', { bubbles: true }));
    }
    updateQuoteStatusUI();
    if (typeof window.qvOnStatus === 'function') window.qvOnStatus(status);   // 提示済みにした時点の内容を版として記録（quote-versions.js）
    if (typeof window.updateSectionSummaries === 'function') window.updateSectionSummaries();
    if (typeof window.ciSync === 'function') window.ciSync();   // 受注のときだけ基幹システム REF# を出す（case-info.js）
  }
  function updateQuoteStatusUI() {
    const status = document.getElementById('qf-status')?.value || '下書き中';
    // 「提出済み」（クラウド側の正規表記）と「提示済み」（この画面の表記）は同じ状態。
    // 完全一致だけで判定すると、どちらでもないボタンが 1 つも点灯しない状態になる。
    const norm = s => (s === '提出済み' ? '提示済み' : s);
    document.querySelectorAll('#qf-status-btns .qf-status-btn').forEach(btn => {
      btn.classList.toggle('active', norm(btn.dataset.status) === norm(status));
    });
    // 「🔄 更新」は提示済みの案件を改定するための入口。それ以外のステータスでは意味が無いため隠す
    const revBtn = document.getElementById('qfRevisionBtn');
    if (revBtn) revBtn.hidden = norm(status) !== '提示済み';
    // 表示/非表示トグル・種類フィルタは「前回提示分」の記録（qf-revision-baseline）がある間だけ意味を持つ
    const revOptions = document.getElementById('qfRevisionOptions');
    if (revOptions) revOptions.hidden = !(document.getElementById('qf-revision-baseline')?.value || '').trim();
    // 種類フィルタは「表示する」設定のときだけ意味があるので、非表示設定中は畳んで隠す
    const revFilters = document.getElementById('qfRevisionFilters');
    if (revFilters) revFilters.hidden = !!document.getElementById('qf-revision-hide-diff')?.checked;
    if (typeof window.qvRender === 'function') window.qvRender();   // 提示履歴（版）の一覧を更新
  }
  window.setQuoteStatus = setQuoteStatus;
  window.updateQuoteStatusUI = updateQuoteStatusUI;

  // 提示済みの案件を「改定中」にし、現在の内容を「前回提示分」としてスナップショットする。
  // 以降、御見積書PDF・メール本文に前回分との差分（追加/削除/変更）が自動的に表示される。
  window.startQuoteRevision = function () {
    const status = (document.getElementById('qf-status')?.value || '').trim();
    const norm = s => (s === '提出済み' ? '提示済み' : s);
    if (norm(status) !== '提示済み') {
      if (window.quoteShowToast) quoteShowToast('⚠️ 「提示済み」の案件でのみ更新を開始できます', 'warn');
      return;
    }
    if (!confirm('現在の内容を「前回提示分」として記録し、改定中にして編集を再開します。よろしいですか？')) return;
    if (typeof window.qvOnStatus === 'function') window.qvOnStatus(status);   // 提示履歴に未記録なら、提示した内容を版として残してから改定に入る
    const snap = (typeof window.buildRevisionSnapshot === 'function') ? window.buildRevisionSnapshot() : null;
    const hid = document.getElementById('qf-revision-baseline');
    if (hid) {
      hid.value = snap ? JSON.stringify(snap) : '';
      hid.dispatchEvent(new Event('change', { bubbles: true }));
    }
    setQuoteStatus('改定中');
    if (window.quoteShowToast) quoteShowToast('🔄 前回提示分を記録しました。編集後、再度「提示済み」にしてください', 'success', 4000);
  };

  // ===== Phase 2b：見積タブ初回表示時の遅延初期化集約 =====
  window.__quoteInitialized = false;
  window.initQuoteTab = function() {
    if (window.__quoteInitialized) return;
    window.__quoteInitialized = true;
    initQuoteState();            // ui.js：リマーク・初期行・為替自動取得
    initQuoteKeyNav();           // row.js：↑↓キーで行間移動
    initQuoteUI();               // ui.js：貨物フィールド並び替え・フォントサイズ
    if (typeof initSimilarQuotes === 'function') initSimilarQuotes();
    if (typeof initScenarios    === 'function') initScenarios();
    maybeAutoFillRef();          // 新規（REF空）なら仮REF#を自動採番
    // 初回はダッシュボード（ページ1）を表示。以降のタブ切替では現在ページを維持
    if (typeof window.qpShowDashboard === 'function') window.qpShowDashboard();
  };

  // 関連番号・メール件名（ダッシュボードのツリー行）を引用符で囲んでコピー（メーラー検索用）
  window.copyRelValue = function(el) {
    const raw = (el && el.dataset && el.dataset.v) || '';
    if (!raw) return;
    const text = '”' + raw + '”';   // 管理番号コピーと同じ引用符で囲む（Outlook のフレーズ検索の精度向上）
    navigator.clipboard.writeText(text).then(() => {
      if (el) { el.classList.add('copied'); setTimeout(() => el.classList.remove('copied'), 1200); }
      if (typeof quoteShowToast === 'function') quoteShowToast('コピーしました：' + text, 'success', 2000);
    }).catch(() => {
      if (typeof quoteShowToast === 'function') quoteShowToast('⚠️ コピーに失敗しました', 'warn', 2000);
    });
  };

  // 管理番号を "番号" 形式でクリップボードにコピー
  // 管理番号の小さなコピーボタン（各画面で共通。押しても行・カードのクリックは動かさない）
  window.refCopyHtml = function(ref, extraCls) {
    ref = String(ref == null ? '' : ref).trim();
    if (!ref) return '';
    const e = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    return '<button type="button" class="ref-copy-mini' + (extraCls ? ' ' + extraCls : '') + '" data-ref="' + e(ref) + '" onclick="event.stopPropagation();event.preventDefault();copyRefNumber(this.dataset.ref,this)" title="管理番号「' + e(ref) + '」をコピー" aria-label="管理番号をコピー"><svg class="icon-copy" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="1" width="9" height="9" rx="1.5"/><rect x="1" y="4" width="9" height="9" rx="1.5"/></svg></button>';
  };
  window.copyRefNumber = function(ref, btn) {
    const text = '”' + ref + '”'; // “番号”（二重引用符）
    navigator.clipboard.writeText(text).then(() => {
      if (btn) {
        const origHtml = btn.innerHTML;
        btn.innerHTML = '✅';
        btn.classList.add('copied');
        setTimeout(() => { btn.innerHTML = origHtml; btn.classList.remove('copied'); }, 1500);
      }
      if (typeof quoteShowToast === 'function') quoteShowToast('コピーしました：' + text, 'success', 2000);
    }).catch(() => {
      if (typeof quoteShowToast === 'function') quoteShowToast('⚠️ コピーに失敗しました', 'warn', 2000);
    });
  };

// 操作バーの「⋯」「⚙」のパネルは、ボタンの位置（レイアウトで左右に変わる）に関係なく、
// 開いたときに画面の中へ収める（右端そろえで左へ広げると、ボタンが左寄りのとき画面の左に切れていた）。
(function () {
  function clamp(d) {
    const pop = d.querySelector(':scope > .cmdbar-gear-pop, :scope > .cmdbar-more-pop');
    if (!pop) return;
    pop.style.transform = '';
    if (!d.open) return;
    requestAnimationFrame(function () {
      const r = pop.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      let dx = 0;
      if (r.left < 8) dx = 8 - r.left;
      else if (r.right > vw - 8) dx = vw - 8 - r.right;
      if (dx) pop.style.transform = 'translateX(' + Math.round(dx) + 'px)';
    });
  }
  // toggle は泡のように上がらないので、捕まえる側（capture）で受ける
  document.addEventListener('toggle', function (e) {
    const d = e.target;
    if (d && d.matches && d.matches('#cmdbarGear, #cmdbarMore')) clamp(d);
  }, true);
})();
