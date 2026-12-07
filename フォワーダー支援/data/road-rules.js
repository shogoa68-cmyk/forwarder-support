// 🚚 国内陸送の注意点のデータ。手で直さない：原稿 docs/国内陸送の注意点/rules.json を直して
//   node scripts/build-road-rules.js で作り直す（書き方は docs/国内陸送の注意点/README.md）。
window.ROAD_RULES = [
 {
  "id": "cnt-hc",
  "law": "車両制限令（道路法）",
  "level": "must",
  "trig": "hc",
  "confidence": "high",
  "checked": "2026-12-07",
  "title": "背高コンテナ（40'HC・45'）は高さ 4.1m の道路に限られる",
  "body": "車両の高さの一般的制限値は 3.8m（積んだ荷物を含む）。背高コンテナをシャーシに載せると約 4.1m になるため、「高さ指定道路」（4.1m まで通れる道路）か、特殊車両通行許可で認められた経路しか走れない。集荷先・配送先の手前の道路が該当しないと、迂回や手前での積み替えが必要になる。",
  "remark": "背高コンテナの国内陸送は、高さ指定道路（4.1m）または特殊車両通行許可の範囲の経路に限られます。集荷・配送先までの経路によっては、迂回・追加費用が発生する場合があります。",
  "remark_en": "Inland transport of high-cube containers in Japan is limited to designated 4.1m-height roads or routes covered by a special vehicle permit. Detours or additional charges may apply depending on the route to the pickup/delivery site.",
  "src": [
   {
    "name": "車両制限令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/336CO0000000265"
   },
   {
    "name": "道路法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/327AC0000000180"
   }
  ]
 },
 {
  "id": "cnt-45",
  "law": "車両制限令（道路法）",
  "level": "must",
  "trig": "c45",
  "confidence": "medium",
  "checked": "2026-12-07",
  "title": "45 フィートコンテナは走れる経路がさらに限られる",
  "body": "45ft コンテナを載せた車両は長さ・高さが一般的制限値を超えるため、特殊車両通行許可（または通行確認）を受けた経路でしか運べない。対応できる運送会社・経路が少なく、集荷・配送先によっては運べないことがある。手配前に運送会社へ可否を確認する。",
  "remark": "45フィートコンテナの国内陸送は、特殊車両通行許可の範囲の経路に限られます。集荷・配送先によってはお引き受けできない場合があります。",
  "remark_en": "Inland transport of 45ft containers in Japan is limited to routes covered by a special vehicle permit. Pickup or delivery may not be possible at some locations.",
  "src": [
   {
    "name": "車両制限令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/336CO0000000265"
   },
   {
    "name": "道路法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/327AC0000000180"
   }
  ]
 },
 {
  "id": "cnt-tokusha",
  "law": "車両制限令（道路法）",
  "level": "info",
  "trig": "fcl",
  "confidence": "medium",
  "checked": "2026-12-07",
  "title": "海上コンテナのトレーラーは、ふつう特殊車両通行許可で走っている",
  "body": "一般的制限値は 幅 2.5m・長さ 12m・高さ 3.8m・総重量 20t（重さ指定道路は 25t）・軸重 10t。海上コンテナを積んだトレーラーは長さ・重さがこれを超えることが多く、運送会社が特殊車両通行許可（2022 年からは登録車両の「通行確認」も）を取って走っている。許可にない道は通れないため、工場の構内の入口や狭い道があるときは早めに伝える。",
  "remark": "海上コンテナの陸送は、道路法に基づく通行条件（特殊車両通行許可）の範囲で行います。許可経路以外となる場合、迂回・追加費用が発生する場合があります。",
  "remark_en": "Container haulage is carried out within the conditions of the special vehicle permit under the Road Act. Detours or additional charges may apply where the route is outside the permitted route.",
  "src": [
   {
    "name": "車両制限令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/336CO0000000265"
   },
   {
    "name": "道路法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/327AC0000000180"
   }
  ]
 },
 {
  "id": "cnt-heavy",
  "law": "車両制限令（道路法）",
  "level": "caution",
  "trig": "cntHeavy",
  "confidence": "medium",
  "checked": "2026-12-07",
  "title": "コンテナ 1 本あたりの貨物が重い（20t 前後以上）",
  "body": "1 本あたりの貨物が重いと、総重量・軸重の制限から 3 軸シャーシや重量物用の車両が必要になり、運賃が上がる・手配に時間がかかることがある。実際の重さ（VGM）を早めに確かめ、運送会社へ伝える。",
  "remark": "コンテナ1本あたりの貨物重量により、重量物用の車両（3軸シャーシ等）の手配が必要となる場合があり、その場合は別途費用が発生します。",
  "remark_en": "Depending on the cargo weight per container, a heavy-duty chassis (e.g. tri-axle) may be required, which will incur additional charges.",
  "src": [
   {
    "name": "車両制限令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/336CO0000000265"
   }
  ]
 },
 {
  "id": "pc-width",
  "law": "車両制限令（道路法）・道路交通法",
  "level": "must",
  "trig": "wide",
  "confidence": "high",
  "checked": "2026-12-07",
  "title": "幅 2.5m を超える貨物は許可が必要",
  "body": "車両の幅の一般的制限値は 2.5m（積んだ荷物を含む）。超えると道路管理者の特殊車両通行許可が要る。さらに積んだ荷物の幅が「車の幅 ×1.2」を超えるときは、出発地の警察署長の制限外積載許可（道路交通法 57 条）も要る。許可には日数がかかる（特車許可は数週間かかることもある）。",
  "remark": "貨物の寸法により、特殊車両通行許可・制限外積載許可の取得が必要となります。許可の取得に要する日数・費用は別途ご案内いたします。",
  "remark_en": "Due to the cargo dimensions, a special vehicle permit and an over-dimension load permit are required. The lead time and cost for obtaining the permits will be advised separately.",
  "src": [
   {
    "name": "車両制限令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/336CO0000000265"
   },
   {
    "name": "道路交通法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/335AC0000000105"
   },
   {
    "name": "道路交通法施行令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/335CO0000000270"
   }
  ]
 },
 {
  "id": "pc-height",
  "law": "道路交通法・車両制限令（道路法）",
  "level": "caution",
  "trig": "tall",
  "confidence": "high",
  "checked": "2026-12-07",
  "title": "高さのある貨物：荷台の高さを足すと 3.8m を超えるおそれ",
  "body": "積んだ状態の高さは、地面から 3.8m まで（高さ指定道路は 4.1m）。ふつうのトラックの荷台は地面から約 1.0〜1.4m なので、貨物の高さが約 2.4m を超えると超えるおそれがある。低床車（荷台の低い車）にするか、超える場合は制限外積載許可・特殊車両通行許可が要る。",
  "remark": "貨物の高さにより、低床車の手配、または制限外積載許可・特殊車両通行許可の取得が必要となる場合があります。",
  "remark_en": "Depending on the cargo height, a low-bed truck or an over-dimension / special vehicle permit may be required.",
  "src": [
   {
    "name": "道路交通法施行令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/335CO0000000270"
   },
   {
    "name": "車両制限令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/336CO0000000265"
   }
  ]
 },
 {
  "id": "pc-height-over",
  "law": "道路交通法・車両制限令（道路法）",
  "level": "must",
  "trig": "tallOver",
  "confidence": "high",
  "checked": "2026-12-07",
  "title": "貨物だけで高さ 3.8m を超える",
  "body": "どの車に積んでも積載の高さの制限（3.8m・高さ指定道路は 4.1m）を超えるため、制限外積載許可と特殊車両通行許可が要る。電線・歩道橋・高架など経路の高さの確認や、場合によっては分解して運ぶことも考える。",
  "remark": "貨物の寸法により、制限外積載許可・特殊車両通行許可の取得と経路の調査が必要となります。日数・費用は別途ご案内いたします。",
  "remark_en": "Due to the cargo dimensions, an over-dimension load permit, a special vehicle permit and a route survey are required. The lead time and cost will be advised separately.",
  "src": [
   {
    "name": "道路交通法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/335AC0000000105"
   },
   {
    "name": "道路交通法施行令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/335CO0000000270"
   },
   {
    "name": "車両制限令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/336CO0000000265"
   }
  ]
 },
 {
  "id": "pc-length",
  "law": "道路交通法・車両制限令（道路法）",
  "level": "caution",
  "trig": "long",
  "confidence": "medium",
  "checked": "2026-12-07",
  "title": "長い貨物（9m 前後以上）",
  "body": "積んだ荷物の長さは「車の長さ ×1.2」まで、はみ出しは前後それぞれ車の長さの 1 割まで（2022 年の改正）。車両の長さの一般的制限値は 12m。大型トラックの荷台は約 9.6m なので、それより長いとトレーラーや許可が要ることがある。",
  "remark": "貨物の長さにより、トレーラーの手配、または制限外積載許可・特殊車両通行許可の取得が必要となる場合があります。",
  "remark_en": "Depending on the cargo length, a trailer or an over-dimension / special vehicle permit may be required.",
  "src": [
   {
    "name": "道路交通法施行令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/335CO0000000270"
   },
   {
    "name": "車両制限令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/336CO0000000265"
   }
  ]
 },
 {
  "id": "pc-heavy",
  "law": "車両制限令（道路法）・道路交通法",
  "level": "caution",
  "trig": "heavyPiece",
  "confidence": "medium",
  "checked": "2026-12-07",
  "title": "1 個が重い貨物（10t 前後以上）",
  "body": "総重量の一般的制限値は 20t（重さ指定道路は 25t）で、車の重さも含む。1 個が 10t 前後を超えると、ふつうのトラックでは最大積載量や総重量の制限を超えやすく、低床トレーラー・特殊車両通行許可・積み降ろしのクレーンの手配が要ることがある。",
  "remark": "貨物の重量により、重量物用の車両・クレーン等の手配、または特殊車両通行許可の取得が必要となる場合があり、その場合は別途費用が発生します。",
  "remark_en": "Depending on the cargo weight, heavy-haul vehicles, cranes or a special vehicle permit may be required, which will incur additional charges.",
  "src": [
   {
    "name": "車両制限令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/336CO0000000265"
   },
   {
    "name": "道路交通法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/335AC0000000105"
   }
  ]
 },
 {
  "id": "oog",
  "law": "車両制限令（道路法）・道路交通法",
  "level": "caution",
  "trig": "oog",
  "confidence": "medium",
  "checked": "2026-12-07",
  "title": "フラットラック・オープントップ（はみ出す貨物になりやすい）",
  "body": "フラットラック・オープントップは、貨物がコンテナの外寸からはみ出すことが多い。幅 2.5m・高さ 3.8m（4.1m）を超えると、特殊車両通行許可・制限外積載許可が要る。貨物の寸法（はみ出しの量）を早めに確かめる。",
  "remark": "特殊コンテナの陸送は、貨物の寸法により特殊車両通行許可・制限外積載許可が必要となる場合があり、その場合は別途費用・日数を要します。",
  "remark_en": "For special equipment, a special vehicle permit or an over-dimension load permit may be required depending on the cargo dimensions, which will incur additional cost and lead time.",
  "src": [
   {
    "name": "車両制限令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/336CO0000000265"
   },
   {
    "name": "道路交通法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/335AC0000000105"
   }
  ]
 },
 {
  "id": "heavy-chip",
  "law": "道路交通法・車両制限令（道路法）",
  "level": "caution",
  "trig": "heavyChip",
  "confidence": "high",
  "checked": "2026-12-07",
  "title": "「重量物・大型貨物」：寸法と重さを確かめる",
  "body": "区分が「重量物・大型貨物」になっている。1 個ごとの寸法（長さ・幅・高さ）と重さを荷姿・貨物明細に入れると、許可が要るかを自動で確かめられる。一般的制限値は 幅 2.5m・長さ 12m・高さ 3.8m・総重量 20t。",
  "src": [
   {
    "name": "道路交通法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/335AC0000000105"
   },
   {
    "name": "車両制限令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/336CO0000000265"
   }
  ]
 },
 {
  "id": "fire-carry",
  "law": "消防法",
  "level": "must",
  "trig": "fire",
  "confidence": "high",
  "checked": "2026-12-07",
  "title": "消防法の危険物：量に関係なく「運搬の基準」を守る",
  "body": "消防法の危険物を車で運ぶときは、量が少なくても運搬の基準（決められた容器・容器への表示・積み方・日光や雨を避けること など）を守る（消防法 16 条）。指定数量以上になると、さらに車に「危」の標識を付け、消火器を備える。品物ごとの指定数量（例：第 4 類のガソリン 200L、灯油・軽油 1,000L）と量を確かめる。",
  "remark": "消防法上の危険物のため、国内陸送は同法の運搬基準（容器・表示・積載方法）に従います。指定数量以上の場合は、標識・消火設備を備えた車両での運送となります。",
  "remark_en": "As the cargo is classified as hazardous under the Fire Service Act, inland transport follows the Act's transport standards (packaging, labelling and loading). Where the designated quantity is exceeded, a vehicle with the required signage and fire extinguishers will be used.",
  "src": [
   {
    "name": "消防法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/323AC1000000186"
   },
   {
    "name": "危険物の規制に関する政令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/334CO0000000306"
   }
  ]
 },
 {
  "id": "fire-mix",
  "law": "消防法",
  "level": "must",
  "trig": "fireMix",
  "confidence": "high",
  "checked": "2026-12-07",
  "title": "消防法の類の組み合わせ：一緒に積めない",
  "body": "違う類の危険物は、決められた組み合わせ（1 類と 6 類／2 類と 4 類・5 類／3 類と 4 類／4 類と 5 類）しか一緒に積めない（危険物の規制に関する規則の混載の基準。指定数量の 1/10 以下の危険物は対象外）。この見積の組み合わせは一緒に積めないため、車を分ける必要がある。",
  "remark": "消防法上、混載できない危険物の組み合わせのため、別車両での運送となります（費用は別途）。",
  "remark_en": "Under the Fire Service Act, these hazardous materials cannot be loaded together and will be transported in separate vehicles (additional charges apply).",
  "src": [
   {
    "name": "危険物の規制に関する政令（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/334CO0000000306"
   }
  ]
 },
 {
  "id": "fire-check",
  "law": "消防法",
  "level": "caution",
  "trig": "hazNoFire",
  "confidence": "high",
  "checked": "2026-12-07",
  "title": "危険品：消防法の類別がまだ入っていない",
  "body": "危険品（IMDG・IATA の区分）でも、消防法の危険物に当たるかは別に決まる（例：引火性液体の多くは第 4 類）。SDS の「適用法令」を見て、危険品の欄の「国内消防法（危険物 類別）」を選ぶと、国内陸送の注意点を自動で出せる。",
  "src": [
   {
    "name": "消防法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/323AC1000000186"
   }
  ]
 },
 {
  "id": "tunnel",
  "law": "道路法",
  "level": "caution",
  "trig": "haz",
  "confidence": "high",
  "checked": "2026-12-07",
  "title": "危険物を積んだ車は通れないトンネルがある",
  "body": "水底トンネル・長大トンネルなどでは、危険物を積んだ車の通行が禁止・制限されている（道路法 46 条 3 項）。例：東京湾アクアライン、首都高速の一部のトンネル（山手トンネルなど）。迂回で時間・費用が増えることがある。",
  "remark": "危険物を積載した車両は、一部の水底トンネル・長大トンネル（東京湾アクアライン等）を通行できないため、迂回経路での運送となる場合があります。",
  "remark_en": "Vehicles carrying dangerous goods are prohibited from using certain underwater or long tunnels (e.g. Tokyo Bay Aqua-Line), so a detour route may be used.",
  "src": [
   {
    "name": "道路法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/327AC0000000180"
   }
  ]
 },
 {
  "id": "gas",
  "law": "高圧ガス保安法",
  "level": "caution",
  "trig": "gas",
  "confidence": "medium",
  "checked": "2026-12-07",
  "title": "高圧ガス（クラス 2）：移動の基準",
  "body": "高圧ガスの容器を車で運ぶときは、高圧ガス保安法の移動の基準（「高圧ガス」の警戒標・容器の転落や転倒を防ぐ固定・温度 40℃以下 など）を守る。量や種類によっては、知識のある「移動監視者」の同乗や書面の携行も要る。運送会社が対応できるか確かめる。",
  "remark": "高圧ガスに該当する貨物は、高圧ガス保安法の移動基準に従って運送します（対応車両の手配が必要です）。",
  "remark_en": "Cargo classified as high-pressure gas is transported in accordance with the High Pressure Gas Safety Act (a suitable vehicle must be arranged).",
  "src": [
   {
    "name": "高圧ガス保安法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/326AC0000000204"
   }
  ]
 },
 {
  "id": "poison",
  "law": "毒物及び劇物取締法",
  "level": "caution",
  "trig": "poison",
  "confidence": "medium",
  "checked": "2026-12-07",
  "title": "毒物（クラス 6.1）：毒物・劇物に当たるか確かめる",
  "body": "毒物・劇物に当たる品物は、毒物及び劇物取締法の運搬の基準に従う。1 回に大量（5,000kg を超える量など）を車で運ぶときは、「毒」の標識・保護具の備え付け・交代の運転手 などが要る。荷送人は運送会社へ品名・量・事故のときの対応を書面で知らせる必要がある。",
  "remark": "毒物・劇物に該当する場合は、毒物及び劇物取締法の運搬基準に従って運送します。",
  "remark_en": "Where the cargo is classified as a poisonous or deleterious substance, it is transported in accordance with the Poisonous and Deleterious Substances Control Act.",
  "src": [
   {
    "name": "毒物及び劇物取締法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/325AC0000000303"
   }
  ]
 },
 {
  "id": "explosive",
  "law": "火薬類取締法",
  "level": "must",
  "trig": "explosive",
  "confidence": "medium",
  "checked": "2026-12-07",
  "title": "火薬類（クラス 1）：運搬の届出が要る",
  "body": "火薬類を運ぶときは、原則として出発地を管轄する都道府県の公安委員会へ届け出て「運搬証明書」を受け、運搬中は携行する。日数がかかるため、日程に余裕を持つ。",
  "remark": "火薬類の運搬には、事前の届出（運搬証明書の取得）が必要です。届出に要する日数を考慮のうえ、日程をご相談ください。",
  "remark_en": "Transport of explosives requires prior notification and a transport certificate. Please allow sufficient lead time for the procedure.",
  "src": [
   {
    "name": "火薬類取締法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/325AC0000000149"
   }
  ]
 },
 {
  "id": "radio",
  "law": "放射性同位元素等の規制に関する法律 ほか",
  "level": "caution",
  "trig": "radio",
  "confidence": "low",
  "checked": "2026-12-07",
  "title": "放射性物質（クラス 7）：専門の手配が要る",
  "body": "放射性物質の陸送は、法律に基づく運搬の基準・届出があり、対応できる運送会社が限られる。品物ごとに適用される法律が違うため、荷主・専門業者に確かめる。",
  "src": [
   {
    "name": "e-Gov 法令検索",
    "url": "https://laws.e-gov.go.jp/"
   }
  ]
 },
 {
  "id": "overload",
  "law": "道路交通法",
  "level": "info",
  "trig": "leg",
  "confidence": "high",
  "checked": "2026-12-07",
  "title": "過積載：荷主にも責任がある",
  "body": "車の最大積載量を超えて積むことは禁止されている。過積載になると分かっていて運送を求めた荷主には、警察署長から再発防止の命令が出ることがある（道路交通法 58 条の 5）。重さの申告が実際と違うと、当日に車を変える・追加の車が要ることがある。",
  "remark": "実際の貨物重量・寸法がご申告内容と異なる場合、車両の変更・追加により別途費用が発生する場合があります。",
  "remark_en": "If the actual cargo weight or dimensions differ from those declared, additional charges may apply for a change of vehicle or an additional vehicle.",
  "src": [
   {
    "name": "道路交通法（e-Gov 法令検索）",
    "url": "https://laws.e-gov.go.jp/law/335AC0000000105"
   }
  ]
 }
];
window.ROAD_RULES_META = {"laws":{"doko":{"name":"道路交通法","url":"https://laws.e-gov.go.jp/law/335AC0000000105","reviewed":"2026-12-07"},"doko_rei":{"name":"道路交通法施行令","url":"https://laws.e-gov.go.jp/law/335CO0000000270","reviewed":"2026-12-07"},"sharei":{"name":"車両制限令","url":"https://laws.e-gov.go.jp/law/336CO0000000265","reviewed":"2026-12-07"},"doro":{"name":"道路法","url":"https://laws.e-gov.go.jp/law/327AC0000000180","reviewed":"2026-12-07"},"shobo":{"name":"消防法","url":"https://laws.e-gov.go.jp/law/323AC1000000186","reviewed":"2026-12-07"},"kiken_rei":{"name":"危険物の規制に関する政令","url":"https://laws.e-gov.go.jp/law/334CO0000000306","reviewed":"2026-12-07"},"koatsu":{"name":"高圧ガス保安法","url":"https://laws.e-gov.go.jp/law/326AC0000000204","reviewed":"2026-12-07"},"dokugeki":{"name":"毒物及び劇物取締法","url":"https://laws.e-gov.go.jp/law/325AC0000000303","reviewed":"2026-12-07"},"kayaku":{"name":"火薬類取締法","url":"https://laws.e-gov.go.jp/law/325AC0000000149","reviewed":"2026-12-07"}},"reviewed":"2026-12-07"};
