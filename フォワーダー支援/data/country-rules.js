// 自動生成：node scripts/build-country-rules.js（原稿は docs/国別の注意点/*.json）。手で直さない。
window.COUNTRY_RULES = {
 "checked": "2026-12-18",
 "countries": [
  {
   "cc": "AE",
   "summary": "積地での事前積荷情報（MPCI/ACI）とインボイス認証",
   "items": [
    {
     "cat": "filing",
     "title": "積地での事前積荷情報（MPCI）",
     "body": "UAE国家事前情報センター（NAIC）の海上の積地前積荷情報（MPCI）。2026 年 10 月 1 日から本格適用（猶予期間は 9 月 30 日まで）。UAE へ来る前の最後の外国の積み港で、船社はマスター B/L を積む前に、フォワーダー・NVOCC はハウス B/L を積む 24 時間前までに NAIC へ出す（事前に NAIC で MPCI Party ID の登録が要る）。対象はコンテナ貨物の輸入・積み替え・通過・FROB。無い・不完全なときは Do Not Load（積むな）・留め置きの対象。税関の手続き（ドバイ Mirsal2、アブダビ ATLP）は別に要る。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "container-news: UAE to fully enforce MPCI rules from October",
       "u": "https://container-news.com/uae-to-fully-enforce-maritime-pre-load-cargo-information-rules-from-october/"
      },
      {
       "t": "Hapag-Lloyd: UAE MPCI filing requirement",
       "u": "https://www.hapag-lloyd.com/en/services-information/news/2026/02/here-s-an-update-about-the-uae-s-maritime-preload-cargo-informat.html"
      },
      {
       "t": "MSC: UAE Advance Cargo Manifest Implementation",
       "u": "https://www.msc.com/en/newsroom/customer-advisories/2026/february/uae-advance-cargo-manifest-implementation"
      }
     ],
     "deadline": "最後の積み港で積む前（MBL）／積む24時間前（HBL）",
     "who": "船社（MBL）・フォワーダー/NVOCC（HBL）",
     "remark": "UAE向け海上貨物は積込前の事前申告（MPCI）が必要です。ハウスB/Lの情報は積込24時間前までに必要なため、船社指定の締め切りまでにご提出ください。",
     "remark_en": "UAE-bound sea cargo requires pre-loading filing (MPCI); house B/L data is due 24 hours before loading, so please submit details by the carrier cut-off."
    },
    {
     "cat": "docs",
     "title": "インボイス・原産地証明の認証",
     "body": "UAE向けの商業インボイスと原産地証明は、外務省（MoFA）の電子認証（eDAS 2.0）での認証が必要（手数料は1通150ディルハム）。在外大使館では受け付けていない。通常は輸入者がUAE側で手続きする。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "UAE MoFA: Commercial Invoice Attestation (eDAS 2.0)",
       "u": "https://www.mofa.gov.ae/Services/EDAS-Attestation-v2"
      }
     ],
     "who": "輸入者",
     "remark": "UAE向けの商業インボイス・原産地証明の認証（MoFA eDAS）費用は、本見積に含まれておりません。",
     "remark_en": "Attestation of commercial invoices/COO via UAE MoFA eDAS is not included in this quotation."
    },
    {
     "cat": "port",
     "title": "ジュベル・アリと再輸出",
     "body": "ドバイ（ジュベル・アリ）は中東・アフリカへの再輸出拠点で、フリーゾーン（保税）経由なら関税を払わずに再輸出できる。仕向地が最終国かフリーゾーンかを確認する。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Dubai Customs",
       "u": "https://www.dubaicustoms.gov.ae/"
      }
     ]
    },
    {
     "cat": "other",
     "title": "ラマダン中の業務時間",
     "body": "ラマダン月は官庁・港湾の業務時間が短くなり、通関が遅れやすい。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "UAE Government portal",
       "u": "https://u.ae/"
      }
     ]
    }
   ]
  },
  {
   "cc": "AR",
   "summary": "運送書類に荷受人の CUIT と NCM（6 桁以上）が必須",
   "items": [
    {
     "cat": "docs",
     "title": "CUIT・NCM・品名を運送書類に",
     "body": "アルゼンチン着の運送書類（B/L・AWB）には、荷受人の納税者番号 CUIT、正確な品名、NCM コード（6 桁以上）を品名の下に記載する（RG 2879/10）。荷受人がフォワーダーでない場合、マニフェストにも CUIT と NCM が入る。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "trade.gov: Argentina Import Requirements",
       "u": "https://www.trade.gov/country-commercial-guides/argentina-import-requirements-and-documentation"
      },
      {
       "t": "Maersk: Shipping to and from Argentina",
       "u": "https://www.maersk.com/local-information/latin-america/argentina/import"
      }
     ],
     "remark": "アルゼンチン向けは B/L に荷受人の CUIT と NCM コード（6 桁以上）の記載が必須です。",
     "remark_en": "For Argentina, the consignee's CUIT and NCM code (min. 6 digits) must appear on the B/L."
    },
    {
     "cat": "docs",
     "title": "重量は kg・インボイス日付は B/L より前",
     "body": "B/L の重量は kg で記載する。商業インボイスの日付は B/L の日付より前でなければならない。ノーティファイはアルゼンチン国内の相手を入れる（船社の指示）。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "trade.gov: Argentina Import Requirements",
       "u": "https://www.trade.gov/country-commercial-guides/argentina-import-requirements-and-documentation"
      },
      {
       "t": "Maersk: Argentina import",
       "u": "https://www.maersk.com/local-information/latin-america/argentina/import"
      }
     ],
     "remark": "アルゼンチン向けは B/L の重量を kg 表記とし、インボイス日付を B/L 日付より前にしてください。",
     "remark_en": "For Argentina, show weight in kg on the B/L, and date the invoice before the B/L date."
    },
    {
     "cat": "import",
     "title": "SIRA・SEDI は廃止済み",
     "body": "輸入の事前申告制度 SIRA（2022〜2023）とその後の SEDI は廃止され、SEDI は 2025 年 2 月 26 日に効力を失った（RG 5651/2025）。ただし輸入者は ARCA（旧 AFIP）の輸出入者登録が必要。制度は変わりやすいので最新を確認する。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Marval: Se deroga el SEDI",
       "u": "https://www.marval.com/publicacion/se-deroga-el-sedi-17116"
      },
      {
       "t": "argentina.gob.ar: 輸入制度の変更",
       "u": "https://www.argentina.gob.ar/noticias/cambios-en-el-sistema-de-importaciones"
      }
     ],
     "who": "輸入者"
    },
    {
     "cat": "other",
     "title": "送金・為替の規制に注意",
     "body": "アルゼンチンは長く外貨送金の規制があり、2025 年に緩和が進んだが、企業の支払いには条件が残る場合がある。運賃・輸入代金の支払い条件は最新の規則をお客様に確認してもらう。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "trade.gov: Argentina Import Requirements",
       "u": "https://www.trade.gov/country-commercial-guides/argentina-import-requirements-and-documentation"
      }
     ],
     "who": "輸入者",
     "remark": "アルゼンチン向けは外貨送金規制により支払条件が変わる場合があります。事前にご確認ください。",
     "remark_en": "Payment terms for Argentina may be affected by foreign exchange regulations; please confirm in advance."
    },
    {
     "cat": "packing",
     "title": "木材梱包は ISPM15",
     "body": "木製の梱包材は ISPM15 の処理とスタンプが必要。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "IPPC: ISPM 15",
       "u": "https://www.ippc.int/en/core-activities/standards-setting/ispms/"
      }
     ],
     "remark": "木材梱包材は ISPM15 規格（熱処理・刻印）に適合したものをご使用ください。",
     "remark_en": "Wood packaging must comply with ISPM15 (treated and stamped)."
    }
   ]
  },
  {
   "cc": "AU",
   "summary": "BMSB 季節措置（9/1〜4/30 船積み）と石綿ゼロ・厳しい検疫",
   "items": [
    {
     "cat": "import",
     "title": "BMSB（カメムシ）季節措置",
     "body": "9 月 1 日〜翌 4 月 30 日に船積みする特定の貨物（対象国製・対象国発の機械・車両・部品など）は、カメムシ対策の処理（燻蒸・熱処理）が必要（2026-27 年は 2026/9/1〜2027/4/30）。日本は「対象国」ではないが「新たなリスク国（emerging risk）」で、日本発の貨物は抜き打ち検査の対象になり得る。他国経由・他国製の貨物は対象国の扱いになることがある。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "DAFF: Brown marmorated stink bugs",
       "u": "https://www.agriculture.gov.au/biosecurity-trade/import/before/brown-marmorated-stink-bugs"
      },
      {
       "t": "DAFF: 2026-27 BMSB 説明資料",
       "u": "https://www.agriculture.gov.au/sites/default/files/documents/2026-27-bmsb-industry-presentation.pdf"
      }
     ],
     "deadline": "船積み 2026/9/1〜2027/4/30",
     "who": "輸入者／処理業者",
     "remark": "9 月〜4 月の豪州向け海上貨物は BMSB（カメムシ）対策により検査・処理が発生する場合があり、費用は別途となります。",
     "remark_en": "Australia-bound sea cargo shipped Sep–Apr may be subject to BMSB inspection/treatment; any costs will be charged separately."
    },
    {
     "cat": "import",
     "title": "RoRo 船の BMSB 監視",
     "body": "RoRo 船（自動車船）が対象国や日本・中国・韓国に寄港・積み込みした場合、BMSB の季節中は船への監視が強まる。中古車・建機を RoRo で送るときは検査・遅れを見込む。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "DAFF: BMSB と船舶",
       "u": "https://www.agriculture.gov.au/biosecurity-trade/import/before/brown-marmorated-stink-bugs/vessels"
      },
      {
       "t": "DAFF: 2026-27 BMSB 説明資料",
       "u": "https://www.agriculture.gov.au/sites/default/files/documents/2026-27-bmsb-industry-presentation.pdf"
      }
     ],
     "remark": "9 月〜4 月の RoRo 船による豪州向け車両・建機は、BMSB 対策の検査で遅延が生じる場合があります。",
     "remark_en": "Vehicles/machinery shipped to Australia by RoRo during the BMSB season may be delayed by inspections."
    },
    {
     "cat": "import",
     "title": "石綿（アスベスト）は含有ゼロ",
     "body": "豪州は石綿を含む物の輸入を禁止しており、許容量はゼロ。仕入先の「含まない」宣言だけでは不十分とされ、試験成績書（認定試験所）などの裏付けが要る。日本の基準での「含有しない」証明はそのまま豪州の基準の証明にはならない。見つかると没収・処分。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "ABF: 石綿を含まないことの確認",
       "u": "https://www.abf.gov.au/importing-exporting-and-manufacturing/prohibited-goods/asbestos/ensuring-the-goods-do-not-contain-asbestos"
      },
      {
       "t": "ABF: Asbestos at the border",
       "u": "https://www.abf.gov.au/prohibited-goods-subsite/files/fs-asbestos-at-the-border.pdf"
      }
     ],
     "who": "輸入者／荷主",
     "remark": "豪州向けは石綿（アスベスト）を一切含まないことの証明（試験成績書等）が必要となる場合があります。",
     "remark_en": "Australia requires evidence (e.g. test certificates) that goods contain no asbestos."
    },
    {
     "cat": "filing",
     "title": "ICS の貨物報告（海上 48 時間前）",
     "body": "船社・フォワーダーは豪州の ICS（統合貨物システム）に貨物報告を出す。海上は原則として最初の豪州の港の到着予定の 48 時間前まで（航海が短いときは短縮）、航空は到着予定の 2 時間前まで。報告前の貨物は通関できない。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "ABF: 貨物報告者の義務",
       "u": "https://www.abf.gov.au/importing-exporting-and-manufacturing/cargo-reporting-and-transhipped-goods/cargo-reports/cargo-reporter-obligations"
      },
      {
       "t": "ABF: 輸入貨物報告の期限",
       "u": "https://www.abf.gov.au/help-and-support/ics/integrated-cargo-system-(ics)/software-developers/messaging/ics-message-implementation-guidelines/ics-import-overview-process/import-cargo-reporting-timeframes"
      }
     ],
     "deadline": "海上：到着の 48 時間前／航空：到着の 2 時間前",
     "who": "船社／NVOCC／航空会社"
    },
    {
     "cat": "packing",
     "title": "木材梱包と包装申告",
     "body": "木材梱包は ISPM15 の処理・スタンプ（樹皮なし）が必要。FCL では梱包の内容を示す包装申告（Packing declaration）と、コンテナの清掃の申告を求められることがある。不適合は燻蒸・積み戻しの対象。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "DAFF: BICON（輸入条件）",
       "u": "https://bicon.agriculture.gov.au/BiconWeb4.0"
      },
      {
       "t": "IPPC: ISPM 15",
       "u": "https://www.ippc.int/en/core-activities/standards-setting/ispms/"
      }
     ],
     "remark": "豪州向けは ISPM15 適合の木材梱包をご使用のうえ、包装申告書（Packing declaration）をご提出ください。",
     "remark_en": "For Australia, use ISPM15-compliant wood packaging and provide a packing declaration."
    },
    {
     "cat": "import",
     "title": "中古車・中古機械は土・汚れに注意",
     "body": "中古の車両・機械は土や植物の付着が検疫で問題になり、洗浄・処理の費用がかかる。中古車の輸入には別途の輸入承認も要る。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "DAFF: Brown marmorated stink bugs",
       "u": "https://www.agriculture.gov.au/biosecurity-trade/import/before/brown-marmorated-stink-bugs"
      }
     ],
     "who": "輸入者",
     "remark": "中古車両・中古機械は豪州検疫での洗浄・処理費用が別途発生する場合があります。",
     "remark_en": "Used vehicles/machinery may incur cleaning/treatment costs at Australian biosecurity."
    },
    {
     "cat": "export",
     "title": "日豪 EPA・CPTPP の原産地申告",
     "body": "豪州から日本へは日豪 EPA・CPTPP・RCEP が使える。日豪 EPA は自己申告の原産地申告で関税を下げられる。",
     "level": "info",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "税関: EPA 原産地証明",
       "u": "https://www.customs.go.jp/roo/procedure/index.htm"
      }
     ],
     "who": "輸出者",
     "remark": "日本側で EPA 税率を適用する場合、原産地証明書（または原産性申告）をご用意ください。",
     "remark_en": "To apply preferential EPA tariffs in Japan, please prepare a certificate/declaration of origin."
    }
   ]
  },
  {
   "cc": "BD",
   "summary": "B/L・マニフェストに荷受人のBIN必須",
   "items": [
    {
     "cat": "docs",
     "title": "B/LにBIN（事業者番号）必須",
     "body": "荷受人（輸入者）のBIN（VAT登録番号）をB/Lとマニフェストに記載する必要がある。フォワーダーはBINではなくAIN（代理店番号）を使う。桁数（11桁／13桁）の扱いは情報が分かれるので現地代理店に確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Maersk Bangladesh IGM submission guideline",
       "u": "https://eascpcd.maersk.com/~/media_sc9/maersk/local-information/files/west-central-asia/bangladesh/import/import-general-manifest-igm-submission-guideline.pdf"
      },
      {
       "t": "Bangladesh Customs: general documents",
       "u": "https://hub.bangladeshcustoms.gov.bd/hs-code/details/description/general-documents"
      }
     ],
     "who": "荷主・フォワーダー",
     "remark": "バングラデシュ向けはB/Lに荷受人様の有効なBIN（VAT登録番号）の記載が必要です。",
     "remark_en": "For Bangladesh, a valid consignee BIN (VAT registration number) must be shown on the B/L."
    },
    {
     "cat": "docs",
     "title": "L/C取引とTo Order B/L",
     "body": "輸入は銀行のL/C（信用状）決済が多く、B/Lは「To order of 銀行名」になることが多い。B/L・インボイスの記載をL/Cの条件と一字一句合わせないと買取不可（ディスクレ）になる。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Bangladesh Customs: general documents",
       "u": "https://hub.bangladeshcustoms.gov.bd/hs-code/details/description/general-documents"
      }
     ],
     "remark": "L/C決済の場合、B/L等の記載内容はL/C条件に合わせて作成いたしますので、事前にL/Cの写しをご提供ください。",
     "remark_en": "For L/C transactions, please provide a copy of the L/C in advance so documents can match its terms."
    },
    {
     "cat": "port",
     "title": "チッタゴン港の混雑",
     "body": "チッタゴン（チャットグラム）港は祝日（イード）明けや天候で滞船・ヤード混雑が起きやすく、到着遅れや混雑割増が出ることがある。日程に余裕を持たせる。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Kuehne+Nagel: disruptions at Chittagong",
       "u": "https://mykn.kuehne-nagel.com/news/article/disruptions-chittagong-shipping-news"
      }
     ],
     "remark": "チッタゴン港の混雑状況により、到着遅延や船社の混雑割増が発生する場合があります。",
     "remark_en": "Congestion at Chittagong may cause arrival delays or carrier congestion surcharges."
    },
    {
     "cat": "import",
     "title": "中古車の年式制限",
     "body": "再生（中古）車は年式の上限（現在5年とされる）がある。2026–2029年の輸入政策令では中古EVの輸入が禁止されたと報じられている。最新の輸入政策令を確認すること。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Dhaka Tribune: used EV import ban",
       "u": "https://www.dhakatribune.com/amp/business/419530/barvida-demands-lifting-import-ban-on"
      }
     ]
    },
    {
     "cat": "other",
     "title": "イード（ラマダン明け）休暇",
     "body": "イードの連休中は税関・港の処理が止まり、明けに混雑する。ラマダン月・イードの時期は手配日程に余裕を見る。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Kuehne+Nagel: disruptions at Chittagong",
       "u": "https://mykn.kuehne-nagel.com/news/article/disruptions-chittagong-shipping-news"
      }
     ]
    }
   ]
  },
  {
   "cc": "BR",
   "summary": "CNPJ・NCM・運賃の正確な B/L 記載と 48 時間前の電子申告",
   "items": [
    {
     "cat": "filing",
     "title": "Siscomex Carga（Mercante）の事前申告",
     "body": "ブラジル向け海上貨物は、船社がマニフェストと CE（電子 B/L）を、NVOCC が House の CE（agregado）を Siscomex Carga に登録する。長距離航路は船の到着の 48 時間前までが原則（IN RFB 800/2007 第 22 条）で、2021 年からはシステムが期限を自動で確かめる。遅れると 1 件ごとに罰金がある。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Receita Federal: Siscomex Carga/Mercante マニュアル",
       "u": "https://www.gov.br/receitafederal/pt-br/assuntos/aduana-e-comercio-exterior/manuais/mercante/topicos"
      },
      {
       "t": "IN RFB 800/2007（legisweb）",
       "u": "https://www.legisweb.com.br/legislacao/?id=77180"
      },
      {
       "t": "DHL: Siscomex Carga / Mantra",
       "u": "https://www.dhl.com/discover/en-br/logistics-advice/siscomex-cargo-mantra-brazil"
      }
     ],
     "deadline": "船の到着の 48 時間前まで（長距離航路）",
     "who": "船社（Master）／NVOCC（House）",
     "remark": "ブラジル向けは到着前に電子申告（Siscomex Carga）が必要なため、B/L 情報は早めに確定させてください。",
     "remark_en": "Advance electronic filing (Siscomex Carga) is required for Brazil; please finalize B/L details early."
    },
    {
     "cat": "docs",
     "title": "B/L に CNPJ と NCM を記載",
     "body": "輸入 B/L には荷受人（またはノーティファイ）のブラジル法人の納税者番号 CNPJ と、品目の NCM コード（メルコスール共通の関税分類）を記載する。NCM は貨物の記載欄に入れるよう船社が求めている。桁数は船社・荷主の指示（6 桁以上とする例が多い）を確かめること。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Maersk: Shipping to and from Brazil",
       "u": "https://www.maersk.com/local-information/latin-america/brazil/import"
      },
      {
       "t": "DHL: Bill of lading / AWB Brazil",
       "u": "https://www.dhl.com/discover/en-br/logistics-advice/bill-of-lading-air-waybill-brazil"
      }
     ],
     "remark": "ブラジル向けは B/L に荷受人の CNPJ と NCM コードの記載が必須です。事前にご提供ください。",
     "remark_en": "For Brazil, the consignee's CNPJ and NCM code must be shown on the B/L. Please provide them in advance."
    },
    {
     "cat": "docs",
     "title": "B/L の訂正は罰金・遅延の元",
     "body": "CNPJ・荷受人・重量・個数・運賃の払い方などの訂正は、Mercante 上の訂正申請になり、税関の承認が要る。到着の直前の訂正は罰金や貨物の留め置きにつながりやすい。B/L とインボイス・パッキングリストの内容（荷受人・重量・個数）を出港前に必ず突き合わせる。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Maersk: Shipping to and from Brazil",
       "u": "https://www.maersk.com/local-information/latin-america/brazil/import"
      },
      {
       "t": "Receita Federal: 電子 B/L・マニフェストの訂正",
       "u": "https://www.gov.br/pt-br/servicos/retificar-conhecimento-eletronico-manifesto-ou-escala"
      }
     ],
     "remark": "ブラジル向けは B/L 訂正に罰金・遅延が生じやすいため、出港前に記載内容をご確認ください。",
     "remark_en": "B/L amendments for Brazil may incur fines and delays; please confirm all details before departure."
    },
    {
     "cat": "docs",
     "title": "運賃額の正確な記載（AFRMM）",
     "body": "ブラジルでは海上運賃に AFRMM（商船隊更新追加税。長距離航路は運賃の 8%）がかかり、B/L・CE の運賃額が課税の元になる。運賃の桁違い・内訳の誤りは運賃の不一致として留め置きの原因になる。運賃とその他チャージの内訳は正確に申告する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "Lei 10.893/2004（Planalto）",
       "u": "https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2004/lei/l10.893.htm"
      },
      {
       "t": "Lei 14.301/2022（BR do Mar）",
       "u": "https://www.planalto.gov.br/ccivil_03/_Ato2019-2022/2022/Lei/L14301.htm"
      }
     ],
     "who": "輸入者",
     "remark": "ブラジル向けは運賃に対し AFRMM（運賃の 8%）が輸入者様に課されます。",
     "remark_en": "For Brazil, AFRMM (8% of ocean freight) is levied on the importer."
    },
    {
     "cat": "import",
     "title": "中古品・許可が要る品目",
     "body": "ブラジルは中古品の輸入を原則として制限し、輸入許可（LI）が要る品目もある（SECEX の規則）。許可が要る品目は船積み前に許可を取るのが基本。お客様（輸入者）に事前に確認してもらう。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Portaria SECEX 249/2023（統合版）",
       "u": "https://www.gov.br/siscomex/pt-br/legislacao/PortariaSecex249de2023TextoConsolidado.pdf"
      }
     ],
     "who": "輸入者",
     "remark": "中古品・許可対象品目は輸入者様にて事前に輸入許可の要否をご確認ください。",
     "remark_en": "For used goods or licensed items, the importer must confirm import licensing requirements in advance."
    },
    {
     "cat": "packing",
     "title": "木材梱包は ISPM15",
     "body": "木製パレット・木箱は ISPM15（国際基準の熱処理・燻蒸とスタンプ）が必要。スタンプの無い木材梱包は積み戻し・処分の対象になる。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "IPPC: ISPM 15",
       "u": "https://www.ippc.int/en/core-activities/standards-setting/ispms/"
      }
     ],
     "remark": "木材梱包材は ISPM15 規格（熱処理・刻印）に適合したものをご使用ください。",
     "remark_en": "Wood packaging must comply with ISPM15 (treated and stamped)."
    },
    {
     "cat": "export",
     "title": "ブラジルから日本へ：DU-E",
     "body": "ブラジルからの輸出は Portal Único の DU-E（電子輸出申告）で行う。日本とブラジルの間に EPA は無いため、特恵の原産地証明は通常使わない。",
     "level": "info",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "gov.br: 輸出貨物のマニフェスト",
       "u": "https://www.gov.br/pt-br/servicos/manifestar-carga-de-exportacao"
      }
     ],
     "who": "輸出者（通関業者）"
    },
    {
     "cat": "other",
     "title": "カーニバル期間の通関の遅れ",
     "body": "2〜3 月のカーニバル期間は港・税関が休み・縮小となり、通関や引き取りが遅れやすい。年末年始も同様。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Maersk: Shipping to and from Brazil",
       "u": "https://www.maersk.com/local-information/latin-america/brazil/import"
      }
     ]
    }
   ]
  },
  {
   "cc": "CA",
   "summary": "ACI eManifest（海上は積込24時間前）とCARM登録が必須",
   "items": [
    {
     "cat": "filing",
     "title": "ACI eManifest（事前申告）",
     "body": "カナダ向けは積荷情報をCBSA（カナダ国境サービス庁）へ事前に電子送信する。海上コンテナは積み港での積込24時間前、航空は到着4時間前（短距離便は離陸時）まで。船会社・航空会社が積荷、フォワーダー（ハウスB/L）は自分で二次（House bill）データを送る。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "CBSA: eManifest",
       "u": "https://www.cbsa-asfc.gc.ca/prog/manif/menu-eng.html"
      }
     ],
     "deadline": "海上：積込24時間前／航空：到着4時間前",
     "who": "運送人／フォワーダー（ハウス）",
     "remark": "カナダ向けは積込24時間前までのACI（事前積荷申告）が必要なため、B/L情報は早めにご提供ください。",
     "remark_en": "Canada-bound cargo requires ACI advance filing 24 hours before loading (ocean); please provide B/L details early."
    },
    {
     "cat": "import",
     "title": "CARM登録と担保",
     "body": "2024年10月からカナダの関税・税の支払いはCARM（評価・歳入管理システム）で行う。輸入者はCARMポータルに登録し、通関業者に権限を委任し、到着前に貨物を引き取る（RPP）には自分の担保（保証金）が要る。未登録だと通関が止まる。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "CBSA: CARM",
       "u": "https://www.cbsa-asfc.gc.ca/services/carm-gcra/menu-eng.html"
      }
     ],
     "who": "カナダの輸入者",
     "remark": "カナダの輸入者様はCARMへの登録と担保の差し入れが必要です。未登録の場合は通関できません。",
     "remark_en": "Canadian importers must be registered in CARM with security posted; otherwise customs release may be delayed."
    },
    {
     "cat": "docs",
     "title": "CPTPPの原産地申告",
     "body": "日本産品はCPTPP（環太平洋パートナーシップ協定）で関税が下がる。輸出者・生産者・輸入者による原産地の自己申告が要るので、インボイス等に原産地の情報を準備する。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "CBSA: CPTPP",
       "u": "https://www.cbsa-asfc.gc.ca/services/fta-ale/cptpp-ptpgp/menu-eng.html"
      }
     ],
     "deadline": "輸入申告時",
     "who": "輸出者・輸入者",
     "remark": "CPTPP税率の適用には原産地申告が必要です。必要書類はお客様にてご準備ください。",
     "remark_en": "CPTPP preferential tariff requires a certification of origin, to be prepared by the exporter/importer."
    },
    {
     "cat": "import",
     "title": "表示は英語・仏語の2か国語",
     "body": "消費者向け商品・食品のラベルは英語とフランス語の両方が原則。食品はCFIA（食品検査庁）の規則、電気製品は認証機関のマークが要る。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "CFIA: Food labelling",
       "u": "https://inspection.canada.ca/en/food-labels/labelling"
      }
     ],
     "who": "輸入者・荷主"
    },
    {
     "cat": "packing",
     "title": "ISPM15と船のガ（AGM）",
     "body": "木材梱包材はISPM15が必須。日本の港に寄った船は、時期によりアジア型マイマイガ（AGM）が付いていない証明が必要（船会社の対応）。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "CFIA: Wood packaging",
       "u": "https://inspection.canada.ca/en/plant-health/forestry/wood-packaging"
      },
      {
       "t": "CFIA: Asian gypsy moth",
       "u": "https://inspection.canada.ca/en/plant-health/invasive-species/insects/spongy-moth/asian-spongy-moth"
      }
     ],
     "who": "荷主／船会社",
     "remark": "木材梱包材はISPM15適合品をご使用ください。",
     "remark_en": "Wood packaging must comply with ISPM 15."
    },
    {
     "cat": "port",
     "title": "内陸（鉄道）とストの遅れ",
     "body": "バンクーバー・プリンスルパートで揚げ、鉄道でトロント・モントリオールの内陸デポへ運ぶ経路が多い。港湾・鉄道の労使紛争（スト）で大きく遅れることがあるので最新の状況を確認する。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Port of Vancouver",
       "u": "https://www.portvancouver.com/"
      }
     ],
     "remark": "港湾・鉄道の労使紛争等による遅延・追加費用は弊社の責に帰さないものとします。",
     "remark_en": "Delays or extra costs due to port or rail labour disruptions are beyond our control."
    }
   ]
  },
  {
   "cc": "CL",
   "summary": "到着前の電子マニフェストと SAG の検疫（木材・中古品）",
   "items": [
    {
     "cat": "filing",
     "title": "海上の電子マニフェスト",
     "body": "チリ着の海上貨物は、船社・フォワーダーが B/L 単位の電子マニフェストを到着前にチリ税関に送る。期限は到着予定の 24 時間前とする規則がある（改正が続いており最新の規則を確認すること）。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Aduana de Chile: 海上電子マニフェスト",
       "u": "https://www.aduana.cl/resolucion-exenta-n-0059-03-01-2013/aduana/2014-01-06/092209.html"
      },
      {
       "t": "Aduana de Chile: 第 3 章 貨物の輸入",
       "u": "https://www.aduana.cl/capitulo-3-ingreso-de-mercancias/aduana/2007-02-16/135454.html"
      }
     ],
     "deadline": "到着予定の 24 時間前まで（最新を確認）",
     "who": "船社／NVOCC",
     "remark": "チリ向けは到着前の電子マニフェスト提出が必要なため、B/L 情報は早めに確定させてください。",
     "remark_en": "Advance electronic manifest is required for Chile; please finalize B/L details early."
    },
    {
     "cat": "docs",
     "title": "荷受人の RUT を記載",
     "body": "チリの輸入では荷受人の納税者番号 RUT が通関に必要で、B/L にも記載を求める船社が多い。事前にお客様から入手する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Aduana de Chile: 第 3 章 貨物の輸入",
       "u": "https://www.aduana.cl/capitulo-3-ingreso-de-mercancias/aduana/2007-02-16/135454.html"
      }
     ],
     "who": "荷主／輸入者",
     "remark": "チリ向けは荷受人様の RUT（納税者番号）を B/L に記載しますので、事前にご提供ください。",
     "remark_en": "For Chile, please provide the consignee's RUT (tax ID) for the B/L."
    },
    {
     "cat": "packing",
     "title": "木材梱包と SAG の検査",
     "body": "チリは農畜産庁 SAG の検疫が厳しく、木材梱包は ISPM15 が必要。スタンプの無い・虫のいる木材は処理・積み戻しになる。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "IPPC: ISPM 15",
       "u": "https://www.ippc.int/en/core-activities/standards-setting/ispms/"
      }
     ],
     "remark": "木材梱包材は ISPM15 規格（熱処理・刻印）に適合したものをご使用ください。",
     "remark_en": "Wood packaging must comply with ISPM15 (treated and stamped)."
    },
    {
     "cat": "import",
     "title": "中古車の輸入は原則禁止",
     "body": "チリは中古車の輸入を原則として禁じている（例外あり）。中古の機械・部品も確認が要る。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "trade.gov: Chile Prohibited and Restricted Imports",
       "u": "https://www.trade.gov/country-commercial-guides/chile-prohibited-and-restricted-imports"
      }
     ],
     "who": "輸入者",
     "remark": "中古車両は原則チリへ輸入できません。中古品は事前にご相談ください。",
     "remark_en": "Used vehicles generally cannot be imported into Chile; please consult us in advance for used goods."
    },
    {
     "cat": "export",
     "title": "日チリ EPA・CPTPP の原産地証明",
     "body": "チリから日本へは日チリ EPA と CPTPP が使える。関税を下げるには原産地証明（EPA は第三者証明、CPTPP は自己申告）を用意する。",
     "level": "info",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "税関: EPA 原産地証明",
       "u": "https://www.customs.go.jp/roo/procedure/index.htm"
      }
     ],
     "who": "輸出者",
     "remark": "日本側で EPA 税率を適用する場合、原産地証明書（または原産性申告）をご用意ください。",
     "remark_en": "To apply preferential EPA tariffs in Japan, please prepare a certificate/declaration of origin."
    }
   ]
  },
  {
   "cc": "CN",
   "summary": "積込24時間前のマニフェストと荷主・荷受人の企業コード（USCI）",
   "items": [
    {
     "cat": "filing",
     "title": "積込24時間前の電子マニフェスト",
     "body": "中国税関（GACC）向けのマニフェスト（積荷目録）は、輸出・輸入とも積込港で本船に積む24時間前までに電子送信するのが原則。データが不足・不正確だと積込拒否や遅延の原因になる。2018年6月施行の公告56号（2017年）で記載項目が増えた。最新の運用は船社の案内で確認すること。",
     "level": "must",
     "dir": "both",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Expeditors: China advance cargo manifest amendment (June 1)",
       "u": "https://info.expeditors.com/newsflash/china-to-amend-advance-cargo-manifest-information-requirements-effective-june-1"
      },
      {
       "t": "Shapiro: CCAM launched June 1st",
       "u": "https://www.shapiro.com/alerts/china-customs-advanced-manifest-ccam-launches-june-1st/"
      }
     ],
     "deadline": "積込港での積込24時間前",
     "who": "船社（House分はNVOCC経由でデータ提供）",
     "remark": "中国税関の事前マニフェスト規則により、船積情報（荷主・荷受人の企業コードを含む）は船積の24時間前までにご提供ください。",
     "remark_en": "Under China's advance manifest rules, shipping details including shipper/consignee enterprise codes must be provided at least 24 hours before loading."
    },
    {
     "cat": "docs",
     "title": "B/L・SIに企業コード必須",
     "body": "中国側の荷主・荷受人は統一社会信用コード（USCI：中国の法人番号）を「USCI+コード」の形で記載する。日本側の会社も国ごとの企業コード（日本は法人番号など）を求められる。To Order B/L（指図式）の場合は通知先（Notify Party）のコードが必要。",
     "level": "must",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Flexport: Advisory on China Customs advanced manifest requirements",
       "u": "https://www.flexport.com/blog/advisory-on-china-customs-advanced-manifest-requirements/"
      },
      {
       "t": "IAG Cargo: New China customs requirements (air FWB/FHL)",
       "u": "https://www.iagcargo.com/en/press/china-customs"
      }
     ],
     "deadline": "SI提出時",
     "who": "荷主（データ）／NVOCC・船社（送信）",
     "remark": "中国向け・中国発の貨物は、荷主・荷受人（To Order の場合は通知先）の企業コードをB/Lに記載する必要がございます。",
     "remark_en": "For shipments to/from China, enterprise codes of the shipper and consignee (or notify party for To Order B/Ls) must be shown on the B/L."
    },
    {
     "cat": "import",
     "title": "CCC認証（強制製品認証）",
     "body": "電気製品・自動車部品など対象品目は、CCC（中国強制認証）を取らないと輸入・販売できない。対象外でも税関に証明を求められることがあるため、対象外証明を用意すると安全。対象品目は改定されるので最新の目録を確認すること。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "JETRO: 中国の強制製品認証制度について",
       "u": "https://www.jetro.go.jp/world/qa/C-160101.html"
      },
      {
       "t": "US Trade.gov: China Standards for Trade",
       "u": "https://www.trade.gov/country-commercial-guides/china-standards-trade"
      }
     ],
     "who": "輸入者・メーカー",
     "remark": "中国向けの電気製品等はCCC認証が必要な場合がございます。認証の有無はお客様にてご確認ください。",
     "remark_en": "Electrical and other regulated products to China may require CCC certification; please confirm certification status on your side."
    },
    {
     "cat": "import",
     "title": "輸出食品メーカーの登録（第280号）",
     "body": "中国へ食品を輸出する海外の製造者は、GACC（中国税関総署）への登録が必要。2026年6月1日から新しい規則（税関総署令第280号）が旧248号に代わって施行された。登録の無い製造者の食品は輸入できない。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "中国政府網: China updates regulations on registration of overseas food manufacturers",
       "u": "https://english.www.gov.cn/news/202603/19/content_WS69bbfeeac6d00ca5f9a0a038.html"
      },
      {
       "t": "上海市政府: New registration rules for overseas food manufacturers",
       "u": "https://english.shanghai.gov.cn/en-PolicyInsights/20260520/107a02b4edc2431687cfe796d1d0c223.html"
      }
     ],
     "deadline": "輸出前に登録",
     "who": "日本の製造者（輸出者）",
     "remark": "中国向け食品は、製造者の中国税関（GACC）登録が必要です。登録状況をご確認ください。",
     "remark_en": "Food exported to China requires the manufacturer to be registered with GACC; please confirm the registration status."
    },
    {
     "cat": "import",
     "title": "日本産水産物は輸入停止中",
     "body": "中国は2025年6月に10都県以外の日本産水産物の輸入を条件付きで再開したが、2025年11月に再び事実上停止した。2026年の解除は確認できていないため、出荷前に最新の状況を確認すること。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "JETRO: 中国、日本産水産物の輸入を一部再開（2025年6月）",
       "u": "https://www.jetro.go.jp/biznews/2025/06/641d5594626feebb.html"
      },
      {
       "t": "中央社: 暫停進口日本水產品（2025年11月）",
       "u": "https://www.cna.com.tw/news/aopl/202511190235.aspx"
      }
     ],
     "who": "輸出者",
     "remark": "日本産水産物の中国向け輸出は現在停止されている可能性がございます。最新の規制状況をご確認ください。",
     "remark_en": "Exports of Japanese seafood to China may currently be suspended; please check the latest regulatory status."
    },
    {
     "cat": "packing",
     "title": "木材梱包はISPM15表示",
     "body": "パレット・木箱などの木材梱包材は、ISPM15（国際基準）の消毒と判読できるIPPCマークが必要。マークが無い・読めないと貨物が留め置かれ、処分・返送の費用がかかることがある。合板などの加工材は対象外。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "IPPC: China implementation of ISPM (AQSIQ Announcement No.11, 2005)",
       "u": "https://ippc.int/en/countries/china/implementationispm/2013/02/aqsiq-announcement-no11-2005-promulgating-the-quarantine-requirements-for-wood-packaging-materials-used-to-transport-import-goods/"
      },
      {
       "t": "NZ MPI: China forestry ICPR",
       "u": "https://www.mpi.govt.nz/export/export-requirements/icpr-importing-countries-phytosanitary-requirements/forestry-products-importing-countries-phytosanitary-requirements/china"
      }
     ],
     "who": "荷主・梱包業者",
     "remark": "木材梱包材をご使用の場合は、ISPM15に基づく消毒処理と表示が必要です。",
     "remark_en": "Wooden packaging must be treated and marked in accordance with ISPM 15."
    },
    {
     "cat": "sanction",
     "title": "日本向けデュアルユース規制",
     "body": "中国は輸出管理法と2024年の両用品目（デュアルユース）輸出管理条例に基づき、2026年1月に日本の軍事用途・軍事ユーザー向けのデュアルユース品目の輸出を禁止した。レアアース（中・重希土類7種）は2025年4月から輸出許可制。中国発の素材・部品の手配では許可の有無と最終用途を確認すること。",
     "level": "caution",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Greenberg Traurig: China imposes escalated export controls on dual-use items to Japan",
       "u": "https://www.gtlaw.com/en/insights/2026/2/china-imposes-escalated-export-controls-on-dual-use-items-to-japan"
      },
      {
       "t": "China Daily（2026年1月）",
       "u": "https://www.chinadaily.com.cn/a/202601/08/WS695f0814a310d6866eb329ac.html"
      }
     ],
     "who": "中国側輸出者",
     "remark": "中国の輸出管理規制の対象品目は、輸出許可の取得により出荷が遅れる、または出荷できない場合がございます。",
     "remark_en": "Items subject to China's export controls may be delayed or unavailable for shipment pending export licences."
    },
    {
     "cat": "export",
     "title": "RCEPの原産地証明で減税",
     "body": "中国→日本はRCEP（地域的な包括的経済連携）の特恵税率を使える。日本への輸入では、第三者証明の原産地証明書のほか、輸出者・輸入者の自己申告も使える。証明が無いと通常の税率になる。",
     "level": "info",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "税関: RCEP協定 原産地手続",
       "u": "https://www.customs.go.jp/english/epa/rcep/rcep3.html"
      }
     ],
     "deadline": "輸入申告時",
     "who": "輸出者（証明書）／輸入者（申告）",
     "remark": "RCEP等の特恵税率の適用には原産地証明書等が必要です。ご手配をお願いいたします。",
     "remark_en": "A certificate of origin or origin declaration is required to apply RCEP preferential tariffs."
    },
    {
     "cat": "other",
     "title": "春節は9連休（2027年）",
     "body": "2027年の春節休みは2月5日〜13日の9日間（1月31日・2月14日は振替出勤）。前後は工場停止・船腹ひっ迫・通関の遅れが起きやすいので、早めにブッキングする。",
     "level": "caution",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "国务院办公厅关于2027年部分节假日安排的通知",
       "u": "https://www.gov.cn/zhengce/content/202611/content_7085101.htm"
      }
     ],
     "remark": "中国の春節休暇（2027年2月5日〜13日）前後は、船腹のひっ迫や通関の遅れが見込まれます。",
     "remark_en": "Space shortages and customs delays are expected around China's Spring Festival holiday (Feb 5-13, 2027)."
    }
   ]
  },
  {
   "cc": "CO",
   "summary": "到着前の電子マニフェストと荷受人の NIT",
   "items": [
    {
     "cat": "filing",
     "title": "マニフェストと運送書類の事前提出",
     "body": "コロンビア着の貨物は、船社が積荷目録を、フォワーダー（agente de carga）が混載の運送書類（House）を DIAN の電子システムで到着前に出す（Decreto 1165/2019・Resolución 46/2019）。期限の時間は改正が続いているため最新の規則を確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "DIAN: Oficio 21348/2023（マニフェスト）",
       "u": "https://normograma.dian.gov.co/dian/compilacion/docs/oficio_dian_21348_2023.htm"
      },
      {
       "t": "DIAN: 事前輸入申告",
       "u": "https://www.dian.gov.co/aduanas/Paginas/Declaracion-Anticipada-de-Importacion.aspx"
      }
     ],
     "deadline": "到着前（時間は最新を確認）",
     "who": "船社／NVOCC",
     "remark": "コロンビア向けは到着前に電子マニフェスト提出が必要なため、B/L 情報は早めに確定させてください。",
     "remark_en": "Advance electronic manifest is required for Colombia; please finalize B/L details early."
    },
    {
     "cat": "import",
     "title": "事前輸入申告の義務がある場合",
     "body": "コロンビアでは一部の輸入で到着前の事前申告（declaración anticipada）が必要。対象かどうかは輸入者・通関業者に確認する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "DIAN: 事前輸入申告",
       "u": "https://www.dian.gov.co/aduanas/Paginas/Declaracion-Anticipada-de-Importacion.aspx"
      }
     ],
     "deadline": "到着前",
     "who": "輸入者",
     "remark": "コロンビア向けは事前輸入申告が必要な場合があります。輸入者様にてご確認ください。",
     "remark_en": "Advance import declaration may be required for Colombia; please check with the importer."
    },
    {
     "cat": "docs",
     "title": "荷受人の NIT を記載",
     "body": "コロンビアの輸入では荷受人の納税者番号 NIT が必要で、B/L への記載を求められることが多い。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "trade.gov: Colombia Import Requirements",
       "u": "https://www.trade.gov/country-commercial-guides/colombia-import-requirements-and-documentation"
      }
     ],
     "who": "荷主／輸入者",
     "remark": "コロンビア向けは荷受人様の NIT（納税者番号）を B/L に記載しますので、事前にご提供ください。",
     "remark_en": "For Colombia, please provide the consignee's NIT (tax ID) for the B/L."
    },
    {
     "cat": "packing",
     "title": "木材梱包は ISPM15",
     "body": "木製の梱包材は ISPM15 の処理とスタンプが必要（植物検疫は ICA）。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "IPPC: ISPM 15",
       "u": "https://www.ippc.int/en/core-activities/standards-setting/ispms/"
      }
     ],
     "remark": "木材梱包材は ISPM15 規格（熱処理・刻印）に適合したものをご使用ください。",
     "remark_en": "Wood packaging must comply with ISPM15 (treated and stamped)."
    },
    {
     "cat": "export",
     "title": "日本へ：EPA なし",
     "body": "日本とコロンビアの間に発効した EPA は無い（交渉は過去にあった）。一般の税率で輸入される。",
     "level": "info",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "税関: EPA 原産地証明",
       "u": "https://www.customs.go.jp/roo/procedure/index.htm"
      }
     ]
    }
   ]
  },
  {
   "cc": "DE",
   "summary": "輸出許可はBAFA、包装材は登録義務（VerpackG）",
   "items": [
    {
     "cat": "export",
     "title": "輸出申告ATLASとBAFA",
     "body": "ドイツからの輸出申告は税関システム ATLAS（輸出は AES）で行う。デュアルユースや武器関連の輸出許可は BAFA（連邦経済輸出管理庁）が出す。許可が要る品目は許可番号がないと出荷できない。",
     "level": "must",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "BAFA: Export control",
       "u": "https://www.bafa.de/EN/Foreign_Trade/Export_Control/export_control_node.html"
      },
      {
       "t": "Zoll: ATLAS",
       "u": "https://www.zoll.de/EN/Businesses/Electronic-communication/ATLAS/atlas_node.html"
      }
     ],
     "who": "ドイツの輸出者・通関業者"
    },
    {
     "cat": "import",
     "title": "包装法（VerpackG）",
     "body": "ドイツの消費者へ届く包装材（箱・緩衝材）を市場に出す事業者は、包装登録 LUCID への登録と回収システムへの参加が必要。輸入者が該当することが多い。未登録だと販売禁止になる。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Zentrale Stelle Verpackungsregister (LUCID)",
       "u": "https://www.verpackungsregister.org/en/"
      }
     ],
     "who": "ドイツの輸入者（販売者）"
    },
    {
     "cat": "port",
     "title": "ハンブルク・ブレーマーハーフェン",
     "body": "主な港はハンブルクとブレーマーハーフェン。混雑時は鉄道・内陸への接続で遅れが出やすい。EORI はドイツ税関（Zoll）で取る。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Zoll: EORI number",
       "u": "https://www.zoll.de/EN/Businesses/Movement-of-goods/Import/Obligations/EORI-number/eori-number_node.html"
      }
     ]
    }
   ]
  },
  {
   "cc": "EC",
   "summary": "ECUAPASS の到着前マニフェスト（MIM）と OCE 登録",
   "items": [
    {
     "cat": "filing",
     "title": "海上マニフェスト（MIM）を ECUAPASS で",
     "body": "エクアドル着の海上貨物は、船社・フォワーダーが ECUAPASS で海上マニフェスト（MIM）を到着前に送る。送るには事前に外国貿易事業者（OCE）の登録が必要。期限の時間は SENAE の決議（SENAE-DGN-2014-0422-RE ほか）で決まっているので最新を確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "gob.ec: 輸入マニフェストの登録",
       "u": "https://www.gob.ec/senae/tramites/registro-manifiesto-importacion"
      },
      {
       "t": "SENAE-DGN-2014-0422-RE",
       "u": "https://www.gob.ec/regulaciones/resolucion-nro-senae-dgn-2014-0422-re-consideraciones-transmision-manifiesto-importacion-maritimo"
      }
     ],
     "deadline": "到着前（時間は最新を確認）",
     "who": "船社／NVOCC",
     "remark": "エクアドル向けは到着前のマニフェスト送信が必要なため、B/L 情報は早めに確定させてください。",
     "remark_en": "Advance manifest transmission is required for Ecuador; please finalize B/L details early."
    },
    {
     "cat": "docs",
     "title": "マニフェストの訂正は申請が必要",
     "body": "マニフェストの誤りは CDT（訂正申請）で直すが、到着の登録以降は手続が増える。荷受人の RUC など記載内容を出港前に確かめる。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "gob.ec: 輸入マニフェストの訂正",
       "u": "https://www.gob.ec/senae/tramites/aprobacion-solicitud-correccion-manifiestos-importacion"
      }
     ],
     "remark": "エクアドル向けは B/L 訂正に手続・費用が生じるため、出港前に記載内容をご確認ください。",
     "remark_en": "B/L amendments for Ecuador involve procedures and costs; please confirm details before departure."
    },
    {
     "cat": "import",
     "title": "中古品・中古車の制限",
     "body": "エクアドルは中古車・中古品の輸入を強く制限している。事前に輸入可否を確かめる。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "trade.gov: Ecuador Prohibited and Restricted Imports",
       "u": "https://www.trade.gov/country-commercial-guides/ecuador-prohibited-and-restricted-imports"
      }
     ],
     "who": "輸入者",
     "remark": "中古車両・中古品はエクアドルへの輸入制限があります。事前にご相談ください。",
     "remark_en": "Ecuador restricts imports of used vehicles and goods; please consult us in advance."
    },
    {
     "cat": "packing",
     "title": "木材梱包は ISPM15",
     "body": "木製の梱包材は ISPM15 の処理とスタンプが必要（植物検疫は Agrocalidad）。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "IPPC: ISPM 15",
       "u": "https://www.ippc.int/en/core-activities/standards-setting/ispms/"
      }
     ],
     "remark": "木材梱包材は ISPM15 規格（熱処理・刻印）に適合したものをご使用ください。",
     "remark_en": "Wood packaging must comply with ISPM15 (treated and stamped)."
    }
   ]
  },
  {
   "cc": "EG",
   "summary": "ACID取得と積込48時間前の事前申告（NAFEZA）",
   "items": [
    {
     "cat": "filing",
     "title": "ACI／ACID（事前貨物情報）",
     "body": "輸入者がNAFEZA（単一窓口）で貨物ごとのACID（番号）を取り、船積み前（少なくとも48時間前）に事前情報を出す。ACIDが無い貨物はエジプトに入れない。海上は2021年10月から義務。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "NAFEZA",
       "u": "https://nafeza.gov.eg/en/pages/39"
      },
      {
       "t": "DHL: Shipping to Egypt – new ACI rules",
       "u": "https://www.dhl.com/ae-en/home/global-forwarding/latest-news-and-webinars/shipping-to-egypt-new-aci-rules-apply.html"
      }
     ],
     "deadline": "船積みの48時間前",
     "who": "輸入者（NAFEZA）・輸出者（CargoX）",
     "remark": "エジプト向けは輸入者様が取得したACID番号が必要です。船積みの48時間前までにご提供ください。",
     "remark_en": "For Egypt, the ACID number obtained by the importer is required at least 48 hours before shipment."
    },
    {
     "cat": "docs",
     "title": "B/L・インボイスにACID記載",
     "body": "ACID番号はB/L・インボイスなどに記載する。輸出者はCargoX（電子書類の仕組み）に登録し、書類一式を電子で送る。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "AEB: Egypt ACI/CargoX",
       "u": "https://www.aeb.com/en/magazine/articles/egypt-cargox-aci-seafreight-airfreight.php"
      }
     ],
     "who": "輸出者",
     "remark": "エジプト向けはB/L・インボイスへのACID番号の記載と、輸出者様のCargoX登録が必要です。",
     "remark_en": "For Egypt, the ACID must appear on the B/L and invoice, and the exporter must be registered on CargoX."
    },
    {
     "cat": "filing",
     "title": "航空もACI義務化",
     "body": "航空貨物も2026年1月1日から全空港でACIを実施すると財務相が発表。AWBにACIDを記載する。過去に延期された経緯があるので最新の状況を確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "AHK Egypt: mandatory ACI for air freight from 1 Jan 2026",
       "u": "https://aegypten.ahk.de/en/news2/egypt-to-enforce-mandatory-aci-for-air-freight-starting-january-1-2026"
      }
     ],
     "deadline": "2026-01-01から",
     "who": "輸入者・航空会社",
     "remark": "エジプト向け航空貨物はAWBにACID番号の記載が必要です。",
     "remark_en": "For air cargo to Egypt, the ACID number must be shown on the AWB."
    },
    {
     "cat": "import",
     "title": "輸出者・工場の登録",
     "body": "一部の消費財は、海外の製造者・ブランドがエジプト輸出入管理機関（GOEIC）に登録されていないと輸入できない。最新の対象品目を確認すること。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "GOEIC",
       "u": "https://www.goeic.gov.eg/"
      }
     ]
    }
   ]
  },
  {
   "cc": "ES",
   "summary": "カナリア諸島・セウタ・メリリャはEUの関税・VATの扱いが別",
   "items": [
    {
     "cat": "import",
     "title": "カナリア諸島は別扱い",
     "body": "カナリア諸島は EU の関税領域だが VAT の対象外で、代わりに地方税 IGIC がかかる。セウタ・メリリャは EU の関税同盟の外。仕向地がこれらの場合は通関・税の扱いが本土と違うので、輸入者と事前に確認する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Agencia Tributaria: Canarias, Ceuta y Melilla",
       "u": "https://sede.agenciatributaria.gob.es/Sede/aduanas.html"
      }
     ],
     "who": "輸入者・通関業者",
     "remark": "カナリア諸島・セウタ・メリリャ向けは、スペイン本土と税・通関の扱いが異なります。",
     "remark_en": "Shipments to the Canary Islands, Ceuta and Melilla are subject to different tax and customs treatment from mainland Spain."
    },
    {
     "cat": "port",
     "title": "SOIVRE検査",
     "body": "スペインでは一部の品目（主に農産物・工業製品の安全）の輸出入で SOIVRE（貿易検査機関）の検査が要ることがある。該当品目か輸入者に確認する。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Ministerio de Economía: SOIVRE",
       "u": "https://comercio.gob.es/ImportacionExportacion/Paginas/SOIVRE.aspx"
      }
     ],
     "who": "輸入者"
    }
   ]
  },
  {
   "cc": "EU",
   "summary": "ICS2（事前申告）は海上・航空とも必須。House B/L分はNVOCCも責任",
   "items": [
    {
     "cat": "filing",
     "title": "ICS2 ENS（海上）",
     "body": "EU向けの海上貨物は ICS2（EUの輸入管理システム）で ENS（Entry Summary Declaration＝積荷の事前申告）が必要。コンテナ貨物は外国の積み港で積む 24 時間前まで。マスター（船社）と House B/L（NVOCC）の両方のデータが要り、NVOCC は自分で出すか船社へハウスのデータを渡す。2025 年 4 月 1 日で海上の移行期間は終わり、ICS1 は 2025 年 9 月に全面終了。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "Revenue Ireland: ICS2 release schedule",
       "u": "https://www.revenue.ie/en/customs/businesses/electronic-systems/import-control-system/ics-2/ics2-release-schedule.aspx"
      },
      {
       "t": "European Commission: ICS2 is live for maritime (2024-06-03)",
       "u": "https://taxation-customs.ec.europa.eu/news/import-control-system-2-ics2-live-maritime-and-inland-waterway-transport-2024-06-03_en"
      }
     ],
     "deadline": "積み港で積む24時間前（コンテナ）",
     "who": "船社＋NVOCC（House B/L 発行者）",
     "remark": "EU向け海上貨物はICS2（事前申告）の対象となるため、出港前に荷主・荷受人の正確な名称・住所、品名、HSコードのご提供をお願いいたします。",
     "remark_en": "Shipments to the EU are subject to ICS2 advance filing; please provide accurate shipper/consignee names, addresses, goods descriptions and HS codes before departure."
    },
    {
     "cat": "filing",
     "title": "ICS2 ENS（航空）",
     "body": "航空貨物は積み込み前に PLACI（積載前の最小限のデータ）を出し、到着前に完全な ENS を出す二段構え（2023 年 3 月から）。混載ではフォワーダーが House のデータを出すか、航空会社へ渡す。到着前の締め切り時間は路線の長さで変わるため、航空会社の最新案内を確認すること。",
     "level": "must",
     "dir": "to",
     "mode": [
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "European Commission: New requirements for inbound air shipments",
       "u": "https://taxation-customs.ec.europa.eu/news/new-requirements-inbound-air-shipments-eu-2022-06-30_en"
      },
      {
       "t": "Tulli (Finnish Customs): Entry declarations ICS2",
       "u": "https://tulli.fi/en/businesses/transport/declarations-for-arriving-goods/entry-declarations-ics2-air-and-sea-transport"
      }
     ],
     "deadline": "PLACI＝積載前／ENS＝到着前（時間は航空会社の案内で確認）",
     "who": "航空会社＋混載フォワーダー",
     "remark": "EU向け航空貨物はICS2の事前申告が必要なため、品名は具体的に（\"Parts\"等の総称は不可）ご記載ください。",
     "remark_en": "EU-bound air cargo requires ICS2 advance filing; please state specific goods descriptions (generic terms such as \"Parts\" are not accepted)."
    },
    {
     "cat": "docs",
     "title": "EORI番号と品名の書き方",
     "body": "EU で通関する荷受人（輸入者）は EORI 番号（EU の事業者識別番号）が必要。ICS2 では品名の総称（General cargo・FAK など）は受け付けられず、HS コード（6 桁）の提供も求められる。B/L・インボイスの品名と HS をそろえること。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Revenue Ireland: CCC 89 ICS2 operational guidance",
       "u": "https://www.revenue.ie/en/customs/documents/ccc/ccc-89-ics2-operational-guidance.pdf"
      }
     ],
     "who": "荷受人（EORI）・荷主（品名・HS）",
     "remark": "EUでの輸入通関には荷受人様のEORI番号が必要です。インボイス・B/Lには具体的な品名とHSコードをご記載ください。",
     "remark_en": "Import clearance in the EU requires the consignee's EORI number. Please state specific goods descriptions and HS codes on the invoice and B/L."
    },
    {
     "cat": "export",
     "title": "日EU・EPAの原産地申告",
     "body": "日EU・EPA の特恵税率は、輸出者の「原産地に関する申告文（Statement on origin）」か輸入者の知識で受ける。EU の輸出者は REX 番号（登録輸出者番号）、日本の輸出者は法人番号を申告文に書く。原産地証明書（第三者発給）は不要。",
     "level": "caution",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "税関：日EU・EPA 原産地規則",
       "u": "https://www.customs.go.jp/roo/text/eu.htm"
      }
     ],
     "who": "輸出者（申告文の作成）",
     "remark": "日EU・EPAの特恵税率適用には、輸出者による原産地申告文（Statement on origin）が必要です。",
     "remark_en": "Preferential tariff under the Japan-EU EPA requires a Statement on origin issued by the exporter."
    },
    {
     "cat": "import",
     "title": "CBAM（炭素国境調整）",
     "body": "鉄鋼・アルミ・セメント・肥料・水素・電力を EU へ入れる輸入者は、2026 年 1 月から本格運用の CBAM の対象。年 50 トン（正味重量・品目合算）を超えて輸入する人は「認定 CBAM 申告者」の資格が要る。証書の購入は 2027 年 2 月から。日本の輸出者には排出量データを求められることが多い。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "European Commission: CBAM definitive regime",
       "u": "https://taxation-customs.ec.europa.eu/carbon-border-adjustment-mechanism/cbam-definitive-regime_en"
      },
      {
       "t": "EU Access2Markets: Start of the definitive period of CBAM",
       "u": "https://trade.ec.europa.eu/access-to-markets/en/news/start-definitive-period-cbam-eu"
      }
     ],
     "deadline": "2026年1月から本格運用",
     "who": "EUの輸入者（または間接代理人）",
     "remark": "鉄鋼・アルミ等のCBAM対象品は、EU輸入者様に認定CBAM申告者の資格および排出量データが必要となる場合があります。",
     "remark_en": "For CBAM goods such as steel and aluminium, the EU importer may need authorised CBAM declarant status and embedded emissions data."
    },
    {
     "cat": "import",
     "title": "EUDR（森林破壊防止規則）",
     "body": "牛・カカオ・コーヒー・パーム油・ゴム・大豆・木材とその製品（紙・家具など）は、EU で売る前にデューデリジェンス声明（森林破壊とは無関係である証明）が必要。2 度延期され、大企業・中企業は 2026 年 12 月 30 日、零細・小企業は 2027 年 6 月 30 日から。2026 年 5 月の見直しで本文の再改正はされなかった。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "EU Access2Markets: Delay until December 2026 of the EUDR",
       "u": "https://trade.ec.europa.eu/access-to-markets/en/news/delay-until-december-2026-and-other-developments-implementation-eudr-regulation"
      },
      {
       "t": "European Commission newsroom: EUDR simplification review",
       "u": "https://ec.europa.eu/newsroom/env/items/935544/"
      }
     ],
     "deadline": "2026年12月30日（大・中企業）",
     "who": "EUの輸入者・事業者",
     "remark": "木材・ゴム・紙製品等はEUDRの対象となり、EU輸入者様によるデューデリジェンス声明が必要となる場合があります。",
     "remark_en": "Wood, rubber, paper products, etc. may fall under the EUDR, requiring a due diligence statement by the EU importer."
    },
    {
     "cat": "import",
     "title": "CE・REACH・製品安全",
     "body": "機械・電気製品・玩具などは CE マーク（EU の安全基準に適合した印）が必要で、化学物質は REACH（化学品の登録・制限）の確認が要る。消費者向け製品は 2024 年 12 月からの一般製品安全規則（GPSR）で EU 内の責任者の表示が求められる。輸入者側で書類（適合宣言書など）を用意しているか事前に確認する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "European Commission: CE marking",
       "u": "https://single-market-economy.ec.europa.eu/single-market/ce-marking_en"
      },
      {
       "t": "ECHA: Understanding REACH",
       "u": "https://echa.europa.eu/regulations/reach/understanding-reach"
      }
     ],
     "who": "EUの輸入者・製造者",
     "remark": "CEマーク・REACH等のEU規制への適合確認はお客様（輸入者様）にてお願いいたします。不適合の場合、通関保留となることがあります。",
     "remark_en": "Compliance with EU requirements such as CE marking and REACH is the responsibility of the customer/importer; non-compliant goods may be held at customs."
    },
    {
     "cat": "import",
     "title": "少額貨物の€3関税",
     "body": "150 ユーロ以下の少額貨物（主に越境 EC の B2C）は、2026 年 7 月 1 日から 1 品目ごとに 3 ユーロの関税がかかる（2028 年 7 月 1 日までの暫定措置）。それまでの関税免除は廃止。B2B の少額貨物は通常の関税率になる。数え方（品目・HS ごと）は最新の案内で確認すること。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "European Commission: €3 customs duty on low-value parcels",
       "u": "https://commission.europa.eu/news-and-media/news/ensuring-fairness-and-safety-eur3-customs-duty-low-value-parcels-2026-06-29_en"
      },
      {
       "t": "EU Access2Markets: €3 per item duty",
       "u": "https://trade.ec.europa.eu/access-to-markets/en/news/eu-applies-eu3-customs-duty-item-low-value-e-commerce-consignments"
      }
     ],
     "deadline": "2026年7月1日から",
     "who": "輸入者・通関業者",
     "remark": "EU向け150ユーロ以下の少額貨物は、2026年7月より関税（1品目3ユーロ等）の対象となります。",
     "remark_en": "From July 2026, low-value consignments (EUR 150 or less) to the EU are subject to customs duty (e.g. EUR 3 per item)."
    },
    {
     "cat": "sanction",
     "title": "デュアルユースと対ロ制裁",
     "body": "EU から出す軍民両用品（デュアルユース）は EU 規則 2021/821 の輸出許可が要る。EU の輸出者は、共通高優先品目（CHP）などを第三国へ売るとき「No Russia clause（ロシアへ再輸出しない契約条項）」を入れる義務があるが、日本はパートナー国（附属書 VIII）のため日本の相手との契約は対象外。EU 経由でロシア・ベラルーシへ回す貨物は扱わない。",
     "level": "must",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "European Commission: FAQ No re-export to Russia",
       "u": "https://finance.ec.europa.eu/system/files/2024-02/faqs-sanctions-russia-no-re-export_en.pdf"
      },
      {
       "t": "European Commission: Dual-use trade controls",
       "u": "https://policy.trade.ec.europa.eu/help-exporters-and-importers/exporting-dual-use-items_en"
      }
     ],
     "who": "EUの輸出者"
    },
    {
     "cat": "other",
     "title": "EU ETS 等の追加料金",
     "body": "2024 年から海運が EU ETS（排出量取引）の対象になり、船社は EU 寄港の運賃に ETS サーチャージを上乗せしている。2025 年からは FuelEU Maritime 関連の料金を出す船社もある。金額は船社・時期で変わるため見積時に確認する。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "European Commission: Reducing emissions from the shipping sector",
       "u": "https://climate.ec.europa.eu/eu-action/transport/reducing-emissions-shipping-sector_en"
      }
     ],
     "who": "船社（請求）",
     "remark": "EU発着の海上運賃には、船社のETS（排出量取引）サーチャージ等が別途加算される場合があります。",
     "remark_en": "Ocean freight to/from the EU may be subject to additional carrier surcharges such as ETS (Emissions Trading System) surcharges."
    }
   ]
  },
  {
   "cc": "FR",
   "summary": "消費者向け製品はフランス語表示が必須",
   "items": [
    {
     "cat": "import",
     "title": "フランス語の表示義務",
     "body": "消費者向けの製品の表示・取扱説明書・保証書はフランス語が必要（トゥーボン法）。日本語・英語だけのラベルの商品は、輸入者が貼り替えを用意する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "DGCCRF: Emploi de la langue française",
       "u": "https://www.economie.gouv.fr/dgccrf/Publications/Vie-pratique/Fiches-pratiques/Emploi-de-la-langue-francaise"
      }
     ],
     "who": "フランスの輸入者",
     "remark": "フランス向け消費者向け製品は、フランス語でのラベル・取扱説明が必要です。",
     "remark_en": "Consumer products for France require labelling and instructions in French."
    },
    {
     "cat": "import",
     "title": "Triman・リサイクル表示",
     "body": "フランスで売る消費者向けの製品・包装には、分別を示す Triman マークと分別の説明（Info-tri）の表示が求められる（AGEC 法）。拡大生産者責任（EPR）の登録も輸入者が確認する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "ADEME: Triman et Info-tri",
       "u": "https://www.ecologie.gouv.fr/politiques-publiques/signaletique-triman-info-tri"
      }
     ],
     "who": "フランスの輸入者"
    }
   ]
  },
  {
   "cc": "GB",
   "summary": "EUとは別の事前申告（S&S GB ENS）とGBのEORIが必要",
   "items": [
    {
     "cat": "filing",
     "title": "S&S GB の ENS",
     "body": "英国（GB）は EU の ICS2 ではなく、英国独自の安全保障申告（S&S GB）で ENS を出す。外航コンテナ貨物は積み港で積む 24 時間前まで、ばら積み・在来は到着の 4 時間前まで。法的責任は B/L を発行した者（House B/L なら NVOCC）にある。EU の ENS を出しても英国分にはならない。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "GOV.UK: Safety and security import requirements – entry summary declarations",
       "u": "https://www.gov.uk/guidance/safety-and-security-declarations/safety-and-security-import-requirements-entry-summary-declarations"
      }
     ],
     "deadline": "積み港で積む24時間前（コンテナ）",
     "who": "B/L 発行者（船社・NVOCC）",
     "remark": "英国向け貨物はEUとは別に英国の事前申告（S&S GB ENS）が必要なため、出港前に正確な貨物情報のご提供をお願いいたします。",
     "remark_en": "Shipments to the UK require a separate UK safety and security ENS (S&S GB); please provide accurate cargo details before departure."
    },
    {
     "cat": "docs",
     "title": "GBで始まるEORI",
     "body": "英国で通関する輸入者は GB で始まる EORI 番号が必要（EU の EORI では英国の通関はできない）。北アイルランドは XI で始まる番号の扱いがある。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "GOV.UK: Get an EORI number",
       "u": "https://www.gov.uk/eori"
      }
     ],
     "who": "英国の輸入者",
     "remark": "英国での輸入通関には、荷受人様のGBで始まるEORI番号が必要です。",
     "remark_en": "UK import clearance requires the consignee's EORI number starting with GB."
    },
    {
     "cat": "import",
     "title": "BTOM（動植物検疫）",
     "body": "食品・動植物由来品・植物は BTOM（英国の国境管理の運用モデル）でリスク別の検査があり、IPAFFS（輸入通知システム）での事前通知が要る。英EU の SPS（衛生植物検疫）協定の交渉で運用が変わる途中のため、最新の案内を確認すること。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "GOV.UK: Changes to importing and exporting food, animals and plants",
       "u": "https://www.gov.uk/guidance/changes-to-importing-and-exporting-food-animals-and-plants"
      },
      {
       "t": "Final Border Target Operating Model",
       "u": "https://assets.publishing.service.gov.uk/media/67079d6492bb81fcdbe7b619/Final_Border_Target_Operating_Model.pdf"
      }
     ],
     "who": "英国の輸入者",
     "remark": "英国向けの食品・動植物由来品は、輸入者様による事前通知（IPAFFS）および国境検査が必要となる場合があります。",
     "remark_en": "Food and animal/plant products to the UK may require pre-notification by the importer (IPAFFS) and border checks."
    },
    {
     "cat": "export",
     "title": "日英EPAの原産地申告",
     "body": "日英 EPA（CEPA）の特恵税率は、輸出者の原産地申告文か輸入者の知識で受ける（日EU・EPA と同じ仕組みだが別の協定）。英国の輸出者は申告文に EORI 番号を書く。",
     "level": "caution",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "税関：日英EPA",
       "u": "https://www.customs.go.jp/roo/text/uk.htm"
      }
     ],
     "who": "輸出者",
     "remark": "日英EPAの特恵税率適用には、輸出者による原産地申告文が必要です。",
     "remark_en": "Preferential tariff under the Japan-UK EPA requires a statement on origin by the exporter."
    },
    {
     "cat": "import",
     "title": "UKCAマーク",
     "body": "英国（GB）では UKCA マーク（英国版の適合マーク）があるが、多くの製品で CE マークも引き続き認められている。品目ごとの扱いは輸入者が確認する。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "GOV.UK: Using the UKCA marking",
       "u": "https://www.gov.uk/guidance/using-the-ukca-marking"
      }
     ],
     "who": "英国の輸入者"
    }
   ]
  },
  {
   "cc": "HK",
   "summary": "自由港だが14日以内の輸出入申告と戦略物資の許可",
   "items": [
    {
     "cat": "docs",
     "title": "14日以内に輸出入申告",
     "body": "香港は原則関税なしの自由港だが、輸入・輸出の申告（統計用のトレード申告）を輸出入後14日以内に出す必要がある。遅れると申告料に加えて追加料金がかかる。",
     "level": "must",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "香港税関: Import and Export Declaration",
       "u": "https://www.customs.gov.hk/en/cargo_clearance/declaration/index.html"
      }
     ],
     "deadline": "輸出入後14日以内",
     "who": "輸入者・輸出者",
     "remark": "香港では輸出入後14日以内の輸出入申告が必要です（お客様または代理人にてご対応ください）。",
     "remark_en": "Hong Kong requires import/export declarations within 14 days of import/export."
    },
    {
     "cat": "import",
     "title": "酒・たばこ等は課税品",
     "body": "課税品（アルコール度30％超の酒、たばこ、一部の燃料油など）は許可・移動許可と税金が必要。メチルアルコールは2025年改正で外れたとの情報があり、最新の一覧を確認すること。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "香港税関: Import and Export Declaration / Dutiable Commodities",
       "u": "https://customs.gov.hk/en/cargo_clearance/declaration/lodgement/types"
      }
     ],
     "who": "輸入者",
     "remark": "香港向けの酒類・たばこ等の課税品は、輸入許可と税金のお支払いが必要です。",
     "remark_en": "Dutiable commodities such as liquor and tobacco require an import licence and duty payment in Hong Kong."
    },
    {
     "cat": "sanction",
     "title": "戦略物資は積替えも許可",
     "body": "戦略物資（武器・化学兵器の前駆物質・核関連・デュアルユース品）は輸入・輸出の許可が必要で、積替え（トランシップ）・再輸出も対象。運送人は許可書を確認してから引き渡す・受け取る義務がある。",
     "level": "must",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "香港工業貿易署: Strategic Trade Controls",
       "u": "https://www.stc.tid.gov.hk/english/hksarsys/licensing.html"
      },
      {
       "t": "香港税関: Trade controls",
       "u": "https://www.customs.gov.hk/en/service-enforcement-information/trade-controls/controls/"
      }
     ],
     "deadline": "出荷前",
     "who": "輸入者・輸出者（運送人は確認）",
     "remark": "戦略物資に該当する貨物は、香港経由の積替えでも許可が必要となる場合がございます。",
     "remark_en": "Strategic commodities may require a licence even when transhipped through Hong Kong."
    },
    {
     "cat": "import",
     "title": "日本産水産物は10都県禁輸",
     "body": "香港は東京・福島・茨城・宮城・千葉・群馬・栃木・新潟・長野・埼玉の水産物（海塩・海藻を含む、2023年8月24日以降のもの）の輸入を禁止。福島の野菜・果物・乳製品も禁止、近隣4県の一部食品は放射能証明と輸出者証明が必要。2026年の変更は確認できていない。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "香港食物安全中心: Nuclear Event and Food Safety",
       "u": "https://www.cfs.gov.hk/english/programme/programme_rafs/programme_rafs_fc_01_30_Nuclear_Event_and_Food_Safety_03.html"
      }
     ],
     "who": "輸出者・輸入者",
     "remark": "香港向けの日本産食品は、産地により輸入禁止または証明書が必要な場合がございます。",
     "remark_en": "Japanese food to Hong Kong may be prohibited or require certificates depending on the prefecture of origin."
    },
    {
     "cat": "filing",
     "title": "陸路の事前情報はTSWへ",
     "body": "中国本土との陸路貨物の事前情報（旧ROCARS）は、2026年5月1日からTrade Single Window（TSW）へ移った。海上・航空の事前情報は任意の制度（e-SCC・ACCS）で、義務の締切は確認できていない。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "香港税関: TSW replaces ROCARS on May 1",
       "u": "https://www.customs.gov.hk/en/customs-announcement/whats-new/index_id_179.html"
      },
      {
       "t": "香港税関: e-SCC Scheme",
       "u": "https://customs.gov.hk/en/service-enforcement-information/trade-facilitation/escc/index.html"
      }
     ],
     "deadline": "陸路：越境前",
     "who": "運送業者・荷主"
    }
   ]
  },
  {
   "cc": "ID",
   "summary": "輸入者は NIB（API）が必須。規制品は輸入承認・LS（事前検査）を確認",
   "items": [
    {
     "cat": "import",
     "title": "輸入者は NIB（API）が必須",
     "body": "インドネシアで輸入できるのは、事業者番号 NIB を持ち、それが輸入者識別番号（API-U／API-P）として有効な会社だけ。荷受人が NIB を持っていない・品目が事業の範囲外だと通関できない。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "Baker McKenzie: Indonesia import framework",
       "u": "https://www.bakermckenzie.com/en/insight/publications/alerts/2025/11/indonesia-new-import-framework-brings-greater-clarity-for-importers"
      },
      {
       "t": "Permendag 16/2025（BPK）",
       "u": "https://peraturan.bpk.go.id/Details/323106/permendag-no-16-tahun-2025"
      }
     ],
     "deadline": "輸入前",
     "who": "輸入者（荷受人）",
     "remark": "インドネシア向けは荷受人様が輸入者番号（NIB/API）をお持ちであることが必要です。事前にご確認ください。",
     "remark_en": "Shipments to Indonesia require the consignee to hold a valid importer ID (NIB/API); please confirm in advance."
    },
    {
     "cat": "import",
     "title": "規制品（LARTAS）と輸入承認",
     "body": "輸入の規則は 2025 年 8 月から Permendag 16/2025 に変わり（Permendag 8/2024 は廃止）、その後 37/2025・18/2026 で改正された。規制品（LARTAS）は輸入承認（PI）や技術的な検証の報告書（LS＝サーベイヤー報告）が要ることがあり、通関後に確認される品目（ポストボーダー）もある。品目ごとに最新の規則を確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "DFDL: Permendag 16/2025 & 22/2025",
       "u": "https://www.dfdl.com/insights/legal-and-tax-updates/indonesia-new-import-regulations-permendag-16-2025-22-2025/"
      },
      {
       "t": "Permendag 37/2025（peraturan.go.id）",
       "u": "https://www.peraturan.go.id/filespengundangan/permendag-no-37-tahun-2025.pdf"
      },
      {
       "t": "Hukumonline: Permendag 18/2026",
       "u": "https://www.hukumonline.com/berita/a/4-pokok-perubahan-permendag-18-2026-soal-kebijakan-dan-pengaturan-impor-lt6a2fbfb9cf695/"
      }
     ],
     "deadline": "船積み前（LS は原則として船積み前の検査）",
     "who": "輸入者・サーベイヤー（検査会社）",
     "remark": "インドネシアの輸入規制品は輸入承認や船積前検査（LS）が必要な場合があります。HSコードでの事前確認をお願いします。",
     "remark_en": "Restricted goods in Indonesia may require import approval and a surveyor report (pre-shipment verification); please check by HS code in advance."
    },
    {
     "cat": "import",
     "title": "中古品の輸入は別の規則",
     "body": "中古品（新品でない機械・部品など）の輸入は Permendag 24/2025 で決められ、原則として制限が強い。許可・検査の要否は品目で違うので、中古品は必ず事前に荷受人と確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "TÜV: Ministerial Regulation No. 24/2025",
       "u": "https://www.tuv.com/regulations-and-standards/en/indonesia-ministerial-regulation-no-24-year-2025-on-the-import-of-non-new-goods-and-non-hazardous-and-toxic-waste.html"
      }
     ],
     "deadline": "輸入前",
     "who": "輸入者",
     "remark": "中古品はインドネシアで輸入が制限されています。輸入可否と必要な許可を荷受人様にて事前にご確認ください。",
     "remark_en": "Imports of used goods are restricted in Indonesia; please have the consignee confirm eligibility and required permits in advance."
    },
    {
     "cat": "import",
     "title": "ハラール表示の義務化",
     "body": "輸入される食品・飲料・化粧品などは、2026 年 10 月 17 日からハラール認証か、非ハラールの表示が必要になったと報じられている。一方で一部の品目は期限が延びたとの情報もあり、最新の BPJPH（ハラール製品保証実施機関）の発表を確認すること。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Antara: halal mandate from Oct 2026",
       "u": "https://en.antaranews.com/news/431793/indonesia-assures-imports-continuity-ahead-of-octobers-halal-mandate"
      },
      {
       "t": "DFAT: Complying with Indonesian halal requirements",
       "u": "https://www.dfat.gov.au/geo/indonesia/complying-indonesian-halal-requirements"
      }
     ],
     "deadline": "2026年10月17日〜（品目により異なる可能性）",
     "who": "輸入者・製造者",
     "remark": "食品・化粧品等はハラール認証または非ハラール表示が必要です。表示内容は荷受人様にてご確認ください。",
     "remark_en": "Food, cosmetics and similar goods require halal certification or non-halal labelling in Indonesia; please have the consignee confirm labelling."
    },
    {
     "cat": "import",
     "title": "SNI 強制規格品",
     "body": "鉄鋼・タイヤ・電気製品・玩具など SNI（インドネシア国家規格）の強制対象品は、製品の SNI 認証と表示がないと輸入できない。認証の取得には時間がかかるので、初めての品目は早めに確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "US Commercial Service: Indonesia prohibited and restricted imports",
       "u": "https://trade.gov/country-commercial-guides/indonesia-prohibited-and-restricted-imports"
      }
     ],
     "deadline": "輸入前",
     "who": "輸入者・製造者",
     "remark": "SNI強制規格の対象品はSNI認証・表示が必要です。対象かどうか事前にご確認ください。",
     "remark_en": "Products subject to mandatory SNI standards require SNI certification and marking; please confirm in advance."
    },
    {
     "cat": "filing",
     "title": "入港前のマニフェスト（BC 1.1）",
     "body": "運送人はインドネシア税関へ入港前にマニフェスト（BC 1.1）を出す（PMK 158/2017、PMK 97/2020 で改正）。船社は「24 時間前」として運用している例があるが、正確な締め切りは最新の規則で確認すること。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "PMK 158/PMK.04/2017",
       "u": "https://jdih.kemenkeu.go.id/download/3eb70ab4-84b5-40d8-8554-7db2a50bdcf8/158~PMK.04~2017Per.pdf"
      },
      {
       "t": "PMK 97/PMK.04/2020",
       "u": "https://jdih.kemenkeu.go.id/download/6612be38-3f4b-49a1-9a0d-a21238dbfc63/97~PMK.04~2020Per.pdf"
      }
     ],
     "deadline": "入港前（時間は要確認）",
     "who": "船社・NVOCC"
    },
    {
     "cat": "other",
     "title": "レバラン（断食明け）の長期休み",
     "body": "断食月（ラマダン）明けのレバラン前後は、政府の共同休暇で通関・陸送・港が長く止まり、前後は混む。日付は毎年変わるので政府の告示を確認する。",
     "level": "caution",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Indonesia Cabinet Secretariat",
       "u": "https://setkab.go.id/"
      }
     ],
     "remark": "レバラン（断食明け大祭）期間の前後は通関・配送が停止または遅延するため、日程に余裕をもってご手配ください。",
     "remark_en": "Customs clearance and delivery may be suspended or delayed around Lebaran (Eid al-Fitr); please allow extra time."
    }
   ]
  },
  {
   "cc": "IL",
   "summary": "規格の輸入改革（EU基準の受け入れ）に注意",
   "items": [
    {
     "cat": "import",
     "title": "規格の輸入改革",
     "body": "「欧州で良いものはイスラエルでも良い」改革で、EU規格に適合した製品は申告で輸入できる道ができた（従来の経路も残る）。段階的に対象が広がっているので、製品が義務規格の対象か輸入者に確認する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "trade.gov: Israel harmonizes import standards with Europe",
       "u": "https://www.trade.gov/market-intelligence/israel-harmonizes-import-standards-europe"
      }
     ]
    },
    {
     "cat": "import",
     "title": "ラベル・食品の要件",
     "body": "食品などはヘブライ語表示などの要件がある。具体的な要件は輸入者に確認すること。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Israel Ministry of Health",
       "u": "https://www.gov.il/en/departments/ministry_of_health"
      }
     ]
    },
    {
     "cat": "other",
     "title": "安息日・祝日",
     "body": "土曜（安息日）と祝日は港・税関の業務が止まる。秋の祝日が続く時期は遅れやすい。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Israel Tax Authority (Customs)",
       "u": "https://www.gov.il/en/departments/israel_tax_authority"
      }
     ]
    },
    {
     "cat": "port",
     "title": "航路の乱れ",
     "body": "紅海の情勢により航路変更・日数増・追加料金が出ることがある。最新の船社案内を確認する。",
     "level": "caution",
     "dir": "both",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Israel Ports",
       "u": "https://www.israports.co.il/"
      }
     ],
     "remark": "紅海周辺の情勢により、航路変更・遅延・追加料金が発生する場合があります。",
     "remark_en": "Due to the Red Sea situation, rerouting, delays or additional surcharges may apply."
    }
   ]
  },
  {
   "cc": "IN",
   "summary": "B/LにIEC・GSTIN、BIS認証対象品と中古品の規制に注意",
   "items": [
    {
     "cat": "filing",
     "title": "海上の到着マニフェスト（SCMTR・SAM）",
     "body": "インドは海上マニフェスト規則（SCMTR 2018）で、従来の IGM（輸入積荷目録）に代わり Sea Arrival Manifest（SAM）を ICEGATE へ電子申告する（2025 年 1 月 16 日からインド全土・CBIC 通達 25/2025）。コンテナ貨物は、インドの前の最後の寄港地を本船が出る前まで（コンテナ以外は入港前）。船社（または登録された代理店）だけでなく NVOCC（HBL）分のデータも必要。遅れ・違反は最高 5 万ルピーの罰金（関税法第 30 条・SCMTR 第 13 条）。段階導入の名残で港ごとの運用が違うことがあるため、船社の締め切りも確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "CBIC Circular No. 25/2025-Customs（SCMTR の全国実施）",
       "u": "https://www.caalley.com/cus25/Circular-No-25-2025.pdf"
      },
      {
       "t": "ICEGATE: FAQ Sea Cargo Manifest and Transhipment Regulations",
       "u": "https://www.old.icegate.gov.in/Download/FAQ_Sea_Cargo_Manifest_and_Transhipment_Regulations_2.0.pdf"
      },
      {
       "t": "Maersk: SCMTR guidelines for import cargo into India",
       "u": "https://www.maersk.com/news/articles/2025/05/07/sea-cargo-manifest-and-transshipment-regulations-guidelines-for-import-cargo-into-india"
      }
     ],
     "deadline": "最後の寄港地の出港前（コンテナ）／入港前（コンテナ以外）",
     "who": "船社（登録代理店）・NVOCC（HBL）",
     "remark": "インド向け海上貨物は事前マニフェスト申告が必要なため、船社指定の締め切りまでにB/L情報をご提出ください。",
     "remark_en": "For sea cargo to India, advance manifest filing is required; please submit B/L details by the carrier's cut-off."
    },
    {
     "cat": "docs",
     "title": "B/LにIEC・GSTINを記載",
     "body": "荷受人（輸入者）のIEC（輸出入者コード・10桁）・GST番号（GSTIN）・メールアドレスをB/Lとマニフェストに記載するよう船社が求めている。不足するとマニフェスト訂正や通関遅れの原因になる。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Emirates Line India import guideline",
       "u": "https://www.emiratesline.com/wp-content/uploads/2025/02/INDIA-IMPORT-GUIDELINE-11-Jul-2024.pdf"
      },
      {
       "t": "DGFT",
       "u": "https://www.dgft.gov.in/"
      }
     ],
     "who": "荷主・フォワーダー",
     "remark": "インド向けはB/Lの荷受人欄に輸入者のIEC・GSTIN・連絡先の記載が必要です。",
     "remark_en": "For India, the consignee's IEC, GSTIN and contact details must be shown on the B/L."
    },
    {
     "cat": "import",
     "title": "BIS認証（品質管理令）",
     "body": "電気製品・鉄鋼・化学品など品質管理令（QCO）の対象品は、BIS（インド規格局）の認証・登録がないと輸入・通関できない。対象は頻繁に追加・撤回されるので、品目ごとに最新の状況を確認すること。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "BIS: QCOs notified",
       "u": "https://www.bis.gov.in/upcoming-qcos-notified-and-due-for-implementation/?lang=en"
      }
     ],
     "who": "輸入者・メーカー",
     "remark": "BIS認証（品質管理令）対象品は、認証取得済みであることを事前にご確認ください。",
     "remark_en": "Products under India's BIS Quality Control Orders require valid BIS certification prior to shipment."
    },
    {
     "cat": "import",
     "title": "中古品の輸入",
     "body": "中古品は外国貿易政策（FTP）第2章の中古品規定（Para 2.31）で扱われ、品目により制限・条件がある（中古電子機器などは別規定）。中古機械を送る前に輸入者に可否と必要書類を確認すること。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "DGFT FTP Chapter 2",
       "u": "https://content.dgft.gov.in/Website/Chapter_2_Revised_FTP_v1.2.2.pdf"
      }
     ],
     "remark": "中古品のインド向け輸出は輸入条件が品目ごとに異なるため、事前に輸入者様にてご確認ください。",
     "remark_en": "Import conditions for second-hand goods into India vary by item; please confirm with the importer in advance."
    },
    {
     "cat": "port",
     "title": "ICD（内陸デポ）向けの通し輸送",
     "body": "デリー周辺など内陸の顧客向けは、港から鉄道・トラックでICD（内陸デポ）まで保税輸送し、そこで通関することが多い。港渡しかICD渡しかで費用・日数が大きく変わるので、見積時に仕向地を確認する。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "CBIC (Indian Customs)",
       "u": "https://www.cbic.gov.in/"
      }
     ],
     "remark": "ICD（内陸デポ）渡しの場合、港からの鉄道・陸送費用および日数が別途かかります。",
     "remark_en": "For delivery to an ICD, inland rail/truck charges and transit time from the port apply separately."
    },
    {
     "cat": "port",
     "title": "デマレージ・保管料",
     "body": "通関遅れ（書類不備・検査）でデマレージ（コンテナ超過使用料）やCFSの保管料が膨らみやすい。フリータイムは船社・港で異なるため、見積では船社の条件を確認して明記する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "CBIC (Indian Customs)",
       "u": "https://www.cbic.gov.in/"
      }
     ],
     "remark": "現地での通関遅延等により発生するデマレージ・保管料は、荷受人様のご負担となります。",
     "remark_en": "Demurrage and storage charges arising from customs delays at destination are for the consignee's account."
    }
   ]
  },
  {
   "cc": "IR",
   "summary": "制裁対象国：取り扱わない",
   "items": [
    {
     "cat": "sanction",
     "title": "イラン向けは取り扱わない",
     "body": "2025年9月28日、日本は国連制裁の復活によりイランへの制裁を再開（核・ミサイル関連品の輸出承認、資金移動の制限など）。米国の二次制裁もあり、船社・銀行・保険も引き受けないことが多い。社の方針としてイラン向け・イラン発の貨物は取り扱わない。",
     "level": "must",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "METI: 対イラン措置",
       "u": "https://www.meti.go.jp/policy/external_economy/trade_control/01_seido/04_seisai/iran.html"
      },
      {
       "t": "MOFA Japan press release",
       "u": "https://www.mofa.go.jp/press/statement/pressite_000001_00004.html"
      }
     ]
    },
    {
     "cat": "sanction",
     "title": "経由・積み替えも確認",
     "body": "第三国（UAEなど）経由でイランへ回る貨物も制裁違反になりうる。最終仕向地・需要者が不明な中東向けは確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "METI: 安全保障貿易管理",
       "u": "https://www.meti.go.jp/policy/anpo/"
      }
     ]
    }
   ]
  },
  {
   "cc": "IT",
   "summary": "原産地の誤表示（Made in Italy風）は差し押さえの対象",
   "items": [
    {
     "cat": "import",
     "title": "原産地表示の取り締まり",
     "body": "イタリアでは、イタリア製と誤解させる表示（イタリア国旗・イタリア語の名称など）がある外国製品は、原産地の誤表示として税関で差し押さえられることがある。日本製なら原産国を正しく明記する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Agenzia delle Dogane: Made in / origine",
       "u": "https://www.adm.gov.it/portale/dogane/operatore/origine-delle-merci"
      }
     ],
     "who": "輸入者・荷主",
     "remark": "イタリア向け製品は原産国表示を正確にお願いいたします。誤解を招く表示は税関で差し押さえとなる場合があります。",
     "remark_en": "Please ensure accurate country-of-origin marking for Italy; misleading indications may lead to seizure by customs."
    },
    {
     "cat": "port",
     "title": "通関の検査と遅れ",
     "body": "イタリアの通関は電子システム AIDA で行う。書類の不備や検査（書類・現物）で数日遅れることがあるため、インボイス・パッキングリストの数量・重量の一致を確認する。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Agenzia delle Dogane e dei Monopoli",
       "u": "https://www.adm.gov.it/portale/"
      }
     ],
     "who": "通関業者"
    }
   ]
  },
  {
   "cc": "JP",
   "summary": "出港24時間前のAFR（House B/LはNVOCCが報告）",
   "items": [
    {
     "cat": "filing",
     "title": "AFR：出港24時間前に報告",
     "body": "日本へ入る海上コンテナ貨物は、積地港を本船が出港する24時間前までにNACCSで税関へ積荷情報を報告する（出港前報告制度・AFR）。Master B/Lは船社、House B/LはNVOCCが出す。未報告・虚偽は関税法の罰則の対象で、積込禁止（DNL）などの通知が出ることがある。",
     "level": "must",
     "dir": "from",
     "mode": [
      "sea"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "税関: 出港前報告制度について",
       "u": "https://www.customs.go.jp/news/news/advance5_j/index.htm"
      },
      {
       "t": "Japan Customs: AFR leaflet",
       "u": "https://www.customs.go.jp/english/summary/advance5/leaflet_e.pdf"
      }
     ],
     "deadline": "積地港の出港24時間前",
     "who": "船社（Master）／NVOCC（House）",
     "remark": "日本向け海上貨物は出港前報告制度（AFR）により、出港24時間前までの積荷情報の報告が必要なため、船積情報はお早めにご提供ください。",
     "remark_en": "Under Japan's Advance Filing Rules, cargo data must be filed 24 hours before vessel departure; please provide shipping details early."
    },
    {
     "cat": "docs",
     "title": "AFRの記載項目（HS6桁等）",
     "body": "AFRでは荷送人・荷受人などのほか、HSコード（6桁以上）、危険品なら国連番号などを報告する。荷主から正確な情報をもらえないと報告できない。",
     "level": "must",
     "dir": "from",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Descartes: Japan AFR resource center",
       "u": "https://www.descartes.com/japan-advanced-filing-rules-resource-center"
      },
      {
       "t": "Japan Customs: AFR summary",
       "u": "https://www.customs.go.jp/english/summary/advance5/summary.pdf"
      }
     ],
     "deadline": "SI提出時",
     "who": "荷主（情報）／NVOCC（報告）",
     "remark": "日本向け貨物は、荷送人・荷受人の正確な情報とHSコード（6桁）をご提供ください。",
     "remark_en": "For cargo to Japan, please provide accurate shipper/consignee details and the 6-digit HS code."
    },
    {
     "cat": "filing",
     "title": "航空：入港3時間前に報告",
     "body": "航空貨物はMaster AWBに加えてHouse AWBの情報も、原則として入港3時間前までにNACCSで税関へ報告する（2019年3月から）。混載業者（フォワーダー）がHouse分を報告する。",
     "level": "must",
     "dir": "from",
     "mode": [
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "税関: 航空貨物に係る事前報告制度について",
       "u": "https://www.customs.go.jp/news/news/advance_j/aci.htm"
      }
     ],
     "deadline": "入港（到着）3時間前",
     "who": "航空会社（Master）／混載業者（House）"
    },
    {
     "cat": "import",
     "title": "食品は検疫所へ輸入届出",
     "body": "販売・営業用の食品・添加物・器具・容器包装・乳幼児用おもちゃは、輸入のたびに検疫所へ食品等輸入届出（食品衛生法）を出す。加工食品は原材料・製造方法の資料が要るので、海外の荷主から早めに集める。",
     "level": "must",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "厚生労働省: 輸入手続",
       "u": "https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/0000144562.html"
      },
      {
       "t": "JETRO: 食品等輸入届出書の概要",
       "u": "https://www.jetro.go.jp/world/qa/04A-010154.html"
      }
     ],
     "deadline": "輸入申告の前",
     "who": "輸入者",
     "remark": "食品等の輸入には検疫所への輸入届出が必要です。原材料・製造工程の資料のご提供をお願いいたします。",
     "remark_en": "Food imports into Japan require a notification to the Quarantine Station; please provide ingredient and process information."
    },
    {
     "cat": "packing",
     "title": "木材梱包はISPM15",
     "body": "日本へ入る木材梱包材は、輸出国でISPM15の消毒と表示がされていれば植物検疫の対象外。表示が無いものは検査・消毒・廃棄が必要になり、遅延と費用の元になる。",
     "level": "caution",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "植物防疫所: 木材こん包材の輸出入",
       "u": "https://www.maff.go.jp/pps/j/konpozai/"
      }
     ],
     "who": "海外の荷主",
     "remark": "木材梱包材をご使用の場合は、ISPM15に基づく消毒処理と表示が必要です。",
     "remark_en": "Wooden packaging must be treated and marked in accordance with ISPM 15."
    },
    {
     "cat": "import",
     "title": "電気製品はPSE（輸入事業者）",
     "body": "電気用品を輸入する事業者は、電気用品安全法により事業開始から30日以内の届出、技術基準の確認、PSEマークの表示をする義務がある。海外メーカーが届出済みでも、日本の輸入事業者の義務は残る。",
     "level": "must",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "経済産業省: 電気用品安全法の概要",
       "u": "https://www.meti.go.jp/policy/consumer/seian/denan/act_outline.html"
      },
      {
       "t": "経済産業省: PSE 概要資料",
       "u": "https://www.meti.go.jp/policy/consumer/seian/denan/file/PSE_gaiyo.pdf"
      }
     ],
     "deadline": "事業開始から30日以内（届出）",
     "who": "輸入事業者",
     "remark": "電気用品の輸入には、輸入事業者様による電気用品安全法（PSE）の手続きが必要です。",
     "remark_en": "Importing electrical appliances into Japan requires the importer to comply with the Electrical Appliances and Materials Safety Act (PSE)."
    }
   ]
  },
  {
   "cc": "KE",
   "summary": "KEBSのPVoC（適合証明）なしは罰金・入国拒否",
   "items": [
    {
     "cat": "import",
     "title": "PVoC（船積み前の適合証明）",
     "body": "規制対象品はKEBS（ケニア規格局）指定の検査機関でCoC（適合証明）を取ってから船積みする。CoCなしで到着すると到着地検査・罰金（CIF価格の一定割合）や入国拒否になる。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "KEBS: PVoC Manual Version 15",
       "u": "https://kebs.org/wp-content/uploads/2026/03/PVoC-Manual-Version-15.pdf"
      },
      {
       "t": "KEBS: without CoC procedure",
       "u": "https://kebs.org/wp-content/uploads/2023/09/without_coc_procedure.pdf"
      }
     ],
     "deadline": "船積み前",
     "who": "売主（輸出者）",
     "remark": "ケニア向けの規制対象品はKEBSのPVoC適合証明（CoC）の取得が必要です。取得費用は本見積に含まれておりません。",
     "remark_en": "Regulated goods to Kenya require a KEBS PVoC Certificate of Conformity; certification costs are not included."
    },
    {
     "cat": "import",
     "title": "中古車の8年ルール",
     "body": "中古車は初度登録から8年以内のものだけ輸入できる。日本からはQISJ（KEBS指定の検査会社）の船積み前検査が必要。対象の年は毎年ずれるので最新の告示を確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "KEBS: notice to importers of used vehicles",
       "u": "https://www.kebs.org/wp-content/uploads/2023/12/NOTICE-TO-IMPORTERS-OF-USED-SECONDHAND-MOTOR-VEHICLES.pdf"
      },
      {
       "t": "KEBS: validation of used motor vehicles",
       "u": "https://www.kebs.org/wp-content/uploads/2025/07/PUBLIC-NOTICE-VALIDATION-OF-USED-MOTOR-VEHICLES.pdf"
      }
     ],
     "who": "輸入者",
     "remark": "ケニア向け中古車は年式制限およびKEBS指定機関の船積み前検査が必要です。",
     "remark_en": "Used vehicles to Kenya are subject to an age limit and pre-shipment inspection by a KEBS-appointed agent."
    },
    {
     "cat": "docs",
     "title": "UCR番号（KenTrade）",
     "body": "輸入者は貨物ごとにKenTrade（単一窓口）でUCR（固有の貨物番号）を取る。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "KenTrade",
       "u": "https://kentrade.go.ke/faqs"
      }
     ],
     "who": "輸入者"
    },
    {
     "cat": "port",
     "title": "内陸国向けの電子シール",
     "body": "ケニア経由でウガンダ・ルワンダ等へ運ぶ保税貨物は、税関（KRA）の電子追跡シールで監視される。2026年10月26日からKRAのシールは使えず、認定業者の機器に切り替わった。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "KRA: multi-vendor e-seal framework",
       "u": "https://www.kra.go.ke/news-center/public-notices/2401-notification-of-the-full-roll-out-of-the-electronic-monitoring-and-tracking-of-goods-under-customs-control-and-transition-to-the-multi-vendor-user-owned-e-seal-framework"
      }
     ],
     "deadline": "2026-10-26から"
    }
   ]
  },
  {
   "cc": "KH",
   "summary": "輸入者は税番号（TIN）が必須。ASYCUDA で電子申告",
   "items": [
    {
     "cat": "import",
     "title": "輸入者の登録と税番号",
     "body": "商業用に輸入する会社は、商務省での会社登録と税務総局での VAT 登録が必要で、税番号（TIN）がないと ASYCUDA World（電子通関）で申告できない。規制品はさらに所管省庁の許可が要る。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Cambodia Customs: Manual on Customs Procedures",
       "u": "https://tools.customs.gov.kh/documents/reader/17709/17373560374410226/Manual%20on%20Customs%20Procedures%20in%20Cambodia%20%28English%29"
      },
      {
       "t": "US Commercial Service: Cambodia import requirements",
       "u": "https://www.trade.gov/country-commercial-guides/cambodia-import-requirements-documentation"
      }
     ],
     "deadline": "輸入前",
     "who": "輸入者（荷受人）",
     "remark": "カンボジア向けは荷受人様の税番号（TIN）が必要です。B/L・インボイスへの記載をお願いします。",
     "remark_en": "Shipments to Cambodia require the consignee's tax identification number (TIN); please show it on the B/L and invoice."
    },
    {
     "cat": "import",
     "title": "車両は左ハンドルが原則",
     "body": "カンボジアに輸入する自動車は左ハンドルが原則とされる（日本の右ハンドル車はそのままでは輸入できない可能性がある）。中古車の条件は資料で食い違いがあるため、現地で最新の規則を確認する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "DHL: car logistics in Cambodia",
       "u": "https://www.dhl.com/discover/en-kh/e-commerce-advice/e-commerce-sector-guides/car-logistics-in-cambodia"
      }
     ],
     "who": "輸入者",
     "remark": "車両の輸入は左ハンドル等の条件があるため、輸入可否を荷受人様にて事前にご確認ください。",
     "remark_en": "Vehicle imports into Cambodia are subject to conditions such as left-hand drive; please have the consignee confirm eligibility."
    },
    {
     "cat": "export",
     "title": "日本向けの特恵原産地証明",
     "body": "カンボジアから日本へは、日 ASEAN EPA（Form AJ）・RCEP・一般特恵（GSP・後発開発途上国向け）が使える。原産地証明の種類が違うので、日本の輸入者とどれを使うか先に決める。",
     "level": "caution",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "税関 原産地規則ポータル",
       "u": "https://www.customs.go.jp/roo/"
      }
     ],
     "deadline": "輸入申告まで（原則）",
     "who": "輸出者・日本の輸入者",
     "remark": "特恵税率の適用には原産地証明書（Form AJ・GSP等）が必要です。輸出者様に事前のご手配をお願いします。",
     "remark_en": "To apply preferential rates, a certificate of origin (e.g. Form AJ or GSP) is required; please arrange it with the exporter in advance."
    }
   ]
  },
  {
   "cc": "KR",
   "summary": "積込24時間前のマニフェストとKC認証",
   "items": [
    {
     "cat": "filing",
     "title": "積込24時間前のマニフェスト",
     "body": "韓国税関（関税庁）の告示では、積荷目録（マニフェスト）は積込港で本船に積む24時間前までにUNI-PASS（電子通関システム）へ出すのが原則。日本・中国など近距離航路の例外の有無は確認できていないので、船社の締切で確認すること。House分はフォワーダーが出す。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "韓国 法令情報（保税貨物 告示）",
       "u": "https://www.law.go.kr/LSW/flDownload.do?flSeq=168612207"
      },
      {
       "t": "関税庁 UNI-PASS FAQ",
       "u": "https://www.customs.go.kr/download/UNIPASS_FAQ_240604.pdf"
      }
     ],
     "deadline": "原則 積込24時間前（近距離航路は要確認）",
     "who": "船社（Master）／フォワーダー（House）",
     "remark": "韓国向け貨物は事前マニフェストの提出が必要なため、船積情報はお早めにご提供ください。",
     "remark_en": "Korea requires advance manifest filing; please provide shipping details early."
    },
    {
     "cat": "import",
     "title": "電気製品はKC認証",
     "body": "電気・電子・無線機器の多くは、KCマーク（韓国の安全認証）が必要。中古の家電も別途安全試験が要る場合がある。HSコードでUNI-PASSを引くと要件を確かめられる。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "US Trade.gov: South Korea Standards for Trade",
       "u": "https://trade.gov/country-commercial-guides/south-korea-standards-trade"
      },
      {
       "t": "KTC: Key services",
       "u": "https://ktc.re.kr/web_eunited/task/task.asp?pagen=2321"
      }
     ],
     "who": "輸入者",
     "remark": "韓国向けの電気製品はKC認証が必要な場合がございます。認証の有無はお客様にてご確認ください。",
     "remark_en": "Electrical products to Korea may require KC certification; please confirm certification status on your side."
    },
    {
     "cat": "import",
     "title": "日本産水産物の8県禁輸",
     "body": "韓国は福島など8県（青森・岩手・宮城・福島・茨城・栃木・群馬・千葉）の水産物の輸入を禁止している。2026年時点でも続いていると報じられている。ほかの地域の食品も証明書を求められることがある。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Korea Times（2026年6月）",
       "u": "https://www.koreatimes.co.kr/foreignaffairs/20260610/seoul-denies-report-of-japans-request-for-talks-on-fukushima-seafood-import-ban"
      },
      {
       "t": "Asia Economy: MFDS maintains ban on 8 prefectures",
       "u": "https://www.asiae.co.kr/en/article/2023033118354854570"
      }
     ],
     "who": "輸出者・輸入者",
     "remark": "韓国向けの日本産水産物は、産地により輸入できない場合がございます。産地をご確認ください。",
     "remark_en": "Japanese seafood from certain prefectures cannot be imported into Korea; please confirm the origin."
    },
    {
     "cat": "packing",
     "title": "木材梱包はISPM15",
     "body": "韓国も木材梱包材にISPM15の消毒と表示を求めている。国ごとの要件は植物防疫所のページで確認できる。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "植物防疫所: 木材こん包材（韓国）",
       "u": "https://www.maff.go.jp/pps/j/konpozai/kuni/korea/korea.html"
      }
     ],
     "who": "荷主・梱包業者",
     "remark": "木材梱包材をご使用の場合は、ISPM15に基づく消毒処理と表示が必要です。",
     "remark_en": "Wooden packaging must be treated and marked in accordance with ISPM 15."
    },
    {
     "cat": "import",
     "title": "個人宛は個人通関固有符号",
     "body": "個人宛の貨物は、個人通関固有符号（PCCC：個人用の通関番号）が必要。事業として輸入する電気製品は安全証明と輸入承認が求められる。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "FedEx: Import clearance guideline Korea",
       "u": "https://www.fedex.com/content/dam/fedex/apac-asia-pacific/downloads/fedex-import-clearance-guideline-en-kr.pdf"
      }
     ],
     "who": "荷受人",
     "remark": "韓国の個人宛貨物は、荷受人様の個人通関固有符号（PCCC）が必要です。",
     "remark_en": "Shipments to individuals in Korea require the consignee's Personal Customs Clearance Code (PCCC)."
    },
    {
     "cat": "export",
     "title": "RCEPの原産地証明",
     "body": "韓国→日本はRCEPの特恵税率を使える。日本の輸入では第三者証明・輸出者の自己申告・輸入者の自己申告のどれかで原産性を示す。",
     "level": "info",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "税関: RCEP協定 原産地手続",
       "u": "https://www.customs.go.jp/english/epa/rcep/rcep3.html"
      }
     ],
     "deadline": "輸入申告時",
     "who": "輸出者／輸入者",
     "remark": "RCEP等の特恵税率の適用には原産地証明書等が必要です。ご手配をお願いいたします。",
     "remark_en": "A certificate of origin or origin declaration is required to apply RCEP preferential tariffs."
    },
    {
     "cat": "other",
     "title": "旧正月・秋夕の連休",
     "body": "旧正月（ソルラル）と秋夕（チュソク）は数日の連休になり、通関・陸送が止まる。日付は毎年変わるので最新の暦を確認すること。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "関税庁 UNI-PASS",
       "u": "https://www.customs.go.kr/download/UNIPASS_FAQ_240604.pdf"
      }
     ]
    }
   ]
  },
  {
   "cc": "LK",
   "summary": "車両輸入は2025年再開だが規則変更に注意",
   "items": [
    {
     "cat": "import",
     "title": "車両輸入の再開と制限",
     "body": "2020年から停止していた車両輸入は2025年1月末に解禁されたが、段階的で、中古車の年式などの条件がある。最新の告示（ガゼット）を確認すること。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "FT.lk: Sri Lanka ends five-year vehicle import ban",
       "u": "https://www.ft.lk/top-story/Sri-Lanka-ends-five-year-vehicle-import-ban-sparking-mixed-concerns/26-772594"
      },
      {
       "t": "Sri Lanka Customs",
       "u": "https://www.customs.gov.lk/"
      }
     ],
     "remark": "スリランカ向け車両は輸入条件が変更されることがあるため、輸入者様にて最新の条件をご確認ください。",
     "remark_en": "Vehicle import conditions for Sri Lanka may change; please confirm current requirements with the importer."
    },
    {
     "cat": "import",
     "title": "輸入管理品目・ライセンス",
     "body": "一部の品目は輸出入管理局の輸入ライセンスが必要。対象品目は変わるので輸入者に確認する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Sri Lanka Customs",
       "u": "https://www.customs.gov.lk/"
      }
     ]
    },
    {
     "cat": "port",
     "title": "コロンボ港の積み替え",
     "body": "コロンボは南アジアの積み替えハブで、混雑時は積み替え待ちで日数が延びることがある。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "The Loadstar: Colombo port congestion",
       "u": "https://theloadstar.com/colombo-port-congestion-brings-extra-expense-for-bangladeshi-shippers"
      }
     ]
    },
    {
     "cat": "other",
     "title": "外貨・送金",
     "body": "過去の外貨危機で送金・L/Cが遅れた経緯がある。支払条件を確認しておく。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Central Bank of Sri Lanka",
       "u": "https://www.cbsl.gov.lk/"
      }
     ]
    }
   ]
  },
  {
   "cc": "MM",
   "summary": "輸入ライセンス取得前の到着は不可。軍事政権への制裁にも注意",
   "items": [
    {
     "cat": "import",
     "title": "輸入ライセンスを先に取る",
     "body": "ミャンマーでは多くの品目で輸入ライセンス（許可）が必要で、申請は Myanmar TradeNet 2.0 で行う。ライセンスが出る前に貨物が着いたり、期限切れ後に着いたりすると輸入できず、課税価格の 1〜3 倍の罰金になることがある。2026 年 1 月からは申請の有効期間が 180 日、同じ品目は月 1 回までの申請に制限された。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "The Star: Myanmar 180-day validity for import licences",
       "u": "https://www.thestar.com.my/aseanplus/aseanplus-news/2026/01/10/myanmar-sets-180-day-validity-for-import-licences-limits-firms-to-one-application-per-month-per-product-from-jan-1-2026"
      },
      {
       "t": "Allen & Gledhill: new import and export compliance procedures",
       "u": "https://www.allenandgledhill.com/mm/perspectives/articles/33343/mmkh-myanmar-introduces-new-import-and-export-compliance-procedures"
      }
     ],
     "deadline": "貨物の到着前（ライセンスの発給後に船積み）",
     "who": "輸入者（ミャンマー側）",
     "remark": "ミャンマー向けは輸入ライセンスの発給を確認してから船積みいたします。ライセンス番号・有効期限を事前にお知らせください。",
     "remark_en": "For Myanmar, we will ship only after the import licence is issued; please provide the licence number and validity in advance."
    },
    {
     "cat": "import",
     "title": "車両・機械の年式",
     "body": "車両・機械は、商業省が認めた年式と合っている必要がある。中古車・中古機械は事前に条件を確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Allen & Gledhill: new import and export compliance procedures",
       "u": "https://www.allenandgledhill.com/mm/perspectives/articles/33343/mmkh-myanmar-introduces-new-import-and-export-compliance-procedures"
      }
     ],
     "deadline": "輸入前",
     "who": "輸入者",
     "remark": "車両・機械は年式などの輸入条件があるため、輸入可否を荷受人様にて事前にご確認ください。",
     "remark_en": "Vehicles and machinery are subject to model-year and other import conditions in Myanmar; please have the consignee confirm eligibility."
    },
    {
     "cat": "sanction",
     "title": "制裁対象者に注意",
     "body": "2021 年のクーデター以降、米国・EU・英国などが軍や関係企業に制裁をかけている。荷受人・銀行・関係者が制裁リストに載っていないか、送金できるかを事前に確認する。",
     "level": "caution",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "US Treasury OFAC: Burma-related sanctions",
       "u": "https://ofac.treasury.gov/sanctions-programs-and-country-information/burma-related-sanctions"
      }
     ],
     "who": "荷主・フォワーダー"
    },
    {
     "cat": "other",
     "title": "送金・外貨の制限",
     "body": "外貨の使用・送金に制限があり、支払いが遅れることがある。前払いなど支払い条件を事前に決めておく。",
     "level": "caution",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Central Bank of Myanmar",
       "u": "https://www.cbm.gov.mm/"
      }
     ]
    }
   ]
  },
  {
   "cc": "MX",
   "summary": "輸入者のRFC・登録が必須、2026年は税関法改正と関税引上げで書類審査が厳しい",
   "items": [
    {
     "cat": "docs",
     "title": "輸入者のRFCと登録",
     "body": "輸入者はRFC（納税者番号）を持ち、輸入者登録（Padrón de Importadores）に載っていることが必要。B/L・インボイスに荷受人のRFCを書くことが求められる。不備は通関不可。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "SAT: Padrón de Importadores",
       "u": "https://www.sat.gob.mx/"
      }
     ],
     "who": "メキシコの輸入者",
     "remark": "メキシコ向けは荷受人のRFC（納税者番号）の記載と輸入者登録が必要です。",
     "remark_en": "For Mexico, the consignee's RFC (tax ID) must be shown and the importer must be registered in the Padrón de Importadores."
    },
    {
     "cat": "import",
     "title": "2026年の税関法改正",
     "body": "2025年11月公布の税関法（Ley Aduanera）改正が2026年1月から施行され、通関士（agente aduanal）の責任が重くなった。申告内容の正確さが厳しく見られるため、インボイス・パッキングリストの品名・数量・価格は正確に揃える。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "DOF（官報）",
       "u": "https://www.dof.gob.mx/"
      }
     ],
     "who": "輸入者・通関士",
     "remark": "メキシコでは書類審査が厳格化されています。インボイス等の品名・数量・金額は正確にご記載ください。",
     "remark_en": "Mexican customs scrutiny has tightened; invoices and packing lists must accurately state descriptions, quantities and values."
    },
    {
     "cat": "import",
     "title": "非FTA国の関税引上げ",
     "body": "2026年1月からFTAの無い国の品目約1,460品目の関税が5〜50%に上がった。日本はメキシコとEPA（経済連携協定）・CPTPPがあるので、原産地証明があれば対象外。日本経由でも原産地が中国等なら対象になる。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Secretaría de Economía",
       "u": "https://www.gob.mx/se"
      }
     ],
     "who": "輸入者",
     "remark": "日本原産品の特恵税率の適用には原産地証明書が必要です。第三国原産品には高い関税がかかる場合があります。",
     "remark_en": "Preferential duty for Japanese-origin goods requires a certificate of origin; non-originating goods may face high tariffs."
    },
    {
     "cat": "import",
     "title": "NOMラベル（スペイン語表示）",
     "body": "消費者向け商品・食品・電気製品などはNOM（メキシコ公式規格）に沿ったスペイン語ラベルが要り、通関前に貼るか認定倉庫で貼る。ラベル不備は通関不可。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Secretaría de Economía: NOM",
       "u": "https://www.gob.mx/se"
      }
     ],
     "deadline": "通関前",
     "who": "輸入者・荷主",
     "remark": "NOM規格に基づくスペイン語ラベルの貼付が必要な商品があります。ラベル作成・貼付はお客様にてご手配ください。",
     "remark_en": "Some products require Spanish-language NOM labels prior to clearance, to be arranged by the customer."
    },
    {
     "cat": "port",
     "title": "国内輸送はCarta Porte",
     "body": "港から納品先までの国内トラック輸送には、電子請求書（CFDI）にCarta Porte（運送明細）を付けることが必要。版や細則は改定が多いので最新を確認。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "SAT: Complemento Carta Porte",
       "u": "http://omawww.sat.gob.mx/tramitesyservicios/Paginas/complemento_carta_porte.htm"
      }
     ],
     "who": "国内運送会社"
    },
    {
     "cat": "import",
     "title": "IMMEX（保税加工）",
     "body": "IMMEXは輸出用の部材を関税なしで一時輸入できる制度。在庫管理・期限の管理が厳しく、USMCA（米墨加協定）で米国へ出す品は非原産部材の関税がかかることがある。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Secretaría de Economía: IMMEX",
       "u": "https://www.gob.mx/se/acciones-y-programas/industria-y-comercio-immex"
      }
     ],
     "who": "輸入者（IMMEX企業）"
    },
    {
     "cat": "filing",
     "title": "事前マニフェスト",
     "body": "メキシコ向けの海上貨物も、運送人が到着前に積荷情報を税関へ電子送信する決まりがある。締め切りの時間は最新の規則で確認すること。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "ANAM（税関庁）",
       "u": "https://www.anam.gob.mx/"
      }
     ],
     "deadline": "最新の規則を確認",
     "who": "船会社／フォワーダー"
    },
    {
     "cat": "packing",
     "title": "木材梱包はISPM15",
     "body": "木材梱包材はISPM15マークが必須。不適合はSENASICA（農業衛生当局）の判断で処理・積み戻し。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "SENASICA",
       "u": "https://www.gob.mx/senasica"
      }
     ],
     "who": "荷主",
     "remark": "木材梱包材はISPM15適合品をご使用ください。",
     "remark_en": "Wood packaging must comply with ISPM 15."
    },
    {
     "cat": "port",
     "title": "マンサニージョの混雑・検査",
     "body": "主要港マンサニージョは混雑しやすく、通関時の検査（赤信号＝抽選の検査）で数日延びることがある。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Puerto de Manzanillo",
       "u": "https://www.puertomanzanillo.com.mx/"
      }
     ],
     "remark": "港の混雑・税関検査による遅延・保管料等は実費にて別途ご請求となります。",
     "remark_en": "Delays and storage costs due to port congestion or customs inspection will be charged at cost."
    }
   ]
  },
  {
   "cc": "MY",
   "summary": "電気製品・通信機器は輸入前に認証（CoA）が必要",
   "items": [
    {
     "cat": "import",
     "title": "電気製品の CoA",
     "body": "規制対象の電気製品は、エネルギー委員会（ST）の承認証明（CoA）を輸入者が取ってから輸入する。CoA の申請は ePermit（DagangNet）で行い、輸入時に SIRIM の検査（貨物ごとの試験）がある。登録（CoR）がないと CoA は申請できない。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "Energy Commission: Application Procedure for COA",
       "u": "https://st.gov.my/node/53"
      },
      {
       "t": "Guidelines for the Approval of Electrical Equipment (2024)",
       "u": "https://www.st.gov.my/contents/files/download/158/Guidelines for the Approval of Electrical Equipment (2024 Edition).pdf"
      }
     ],
     "deadline": "輸入前",
     "who": "輸入者（マレーシア法人）",
     "remark": "規制対象の電気製品は、荷受人様によるエネルギー委員会の承認（CoA）取得が必要です。事前にご確認ください。",
     "remark_en": "Regulated electrical equipment requires a Certificate of Approval (CoA) from the Energy Commission held by the consignee; please confirm in advance."
    },
    {
     "cat": "import",
     "title": "通信機器は SIRIM の承認",
     "body": "無線・通信機器は、先に特別承認（製品の認証）を取り、そのうえで SIRIM の輸入許可（CoA）を取る 2 段階。Wi-Fi・Bluetooth を内蔵した機械も対象になりうる。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "WTO Import Licensing: telecommunication apparatus",
       "u": "https://importlicensing.wto.org/content/telecommunication-apparatus"
      }
     ],
     "deadline": "輸入前",
     "who": "輸入者",
     "remark": "無線・通信機能を持つ機器はSIRIMの承認が必要な場合があります。事前にご確認ください。",
     "remark_en": "Equipment with wireless or communication functions may require SIRIM approval; please confirm in advance."
    },
    {
     "cat": "port",
     "title": "通関システムの移行",
     "body": "マレーシア税関は通関システムの移行（uCustoms から新システム）を進めている。手続きの変更で一時的に遅れることがあるので、現地代理店に最新の運用を確認する。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Royal Malaysian Customs Department",
       "u": "https://www.customs.gov.my/"
      }
     ]
    },
    {
     "cat": "other",
     "title": "ハリラヤ・旧正月の休み",
     "body": "ハリラヤ（断食明け）と旧正月の前後は、通関・陸送が止まりやすい。日付は毎年変わる。",
     "level": "caution",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Malaysia public holidays (Prime Minister's Department)",
       "u": "https://www.kabinet.gov.my/"
      }
     ],
     "remark": "ハリラヤ・旧正月期間の前後は通関・配送が遅延するため、日程に余裕をもってご手配ください。",
     "remark_en": "Customs clearance and delivery may be delayed around Hari Raya and Chinese New Year; please allow extra time."
    },
    {
     "cat": "export",
     "title": "日本向けの特恵原産地証明",
     "body": "マレーシアから日本へは、日マレーシア EPA・日 ASEAN EPA（Form AJ）・CPTPP・RCEP が使える。どの協定を使うか日本の輸入者と先に決める。",
     "level": "caution",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "税関 原産地規則ポータル",
       "u": "https://www.customs.go.jp/roo/"
      }
     ],
     "deadline": "輸入申告まで（原則）",
     "who": "輸出者・日本の輸入者",
     "remark": "EPA税率の適用には原産地証明書または原産品申告書が必要です。輸出者様に事前のご手配をお願いします。",
     "remark_en": "To apply EPA preferential rates, a certificate of origin or origin declaration is required; please arrange it with the exporter in advance."
    }
   ]
  },
  {
   "cc": "NG",
   "summary": "Form M番号をB/Lに記載、PAARで通関",
   "items": [
    {
     "cat": "docs",
     "title": "B/LにForm M番号",
     "body": "輸入者は船積み前に銀行経由でForm M（輸入申請）を登録する。Form M番号をB/Lに記載することが求められている。車両は車台番号（VIN）全桁も記載。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "ZIM: new import regulations to Nigeria",
       "u": "https://www.zim.com/news/shipping-news-regulations/new-import-regulations-to-nigeria"
      },
      {
       "t": "ONE: notice from Nigerian Shippers' Council",
       "u": "https://jp.one-line.com/ja/node/5466"
      }
     ],
     "deadline": "船積み前",
     "who": "輸入者",
     "remark": "ナイジェリア向けは輸入者様のForm M番号をB/Lに記載する必要があるため、船積み前にご提供ください。",
     "remark_en": "For Nigeria, the importer's Form M number must be shown on the B/L; please provide it before shipment."
    },
    {
     "cat": "filing",
     "title": "PAARとB'Odogwu",
     "body": "通関はPAAR（到着前評価書）が前提で、税関の新システムB'Odogwuで処理する（旧NICIS IIから移行）。PAAR申請に電子B/Lの番号を使う仕組みが2026年12月から始まり、2027年1月から義務化と報じられている。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Nigeria Customs Service: One Service Delivery Model",
       "u": "https://cms.customs.gov.ng/wp-content/uploads/2026/05/NCS-One-Service-Deliver-Model_vf.pdf"
      },
      {
       "t": "Legit.ng: eBL for PAAR",
       "u": "https://www.legit.ng/business-economy/industry/1744718-nigeria-customs-introduces-rule-importers-sets-january-2027-deadline/"
      }
     ],
     "who": "輸入者・通関業者"
    },
    {
     "cat": "import",
     "title": "NAFDAC・SONCAP",
     "body": "食品・医薬品・化粧品はNAFDAC登録、工業製品はSON（規格庁）のSONCAP証明が必要。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Nigeria Customs Service",
       "u": "https://customs.gov.ng/"
      }
     ]
    },
    {
     "cat": "port",
     "title": "ラゴス港の混雑と費用",
     "body": "ラゴス（アパパ・ティンキャン）は混雑・通関遅れが多く、デマレージ・保管料が高額になりやすい。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Nigeria Ports Authority",
       "u": "https://nigerianports.gov.ng/"
      }
     ],
     "remark": "現地での通関遅延等により発生するデマレージ・保管料は、荷受人様のご負担となります。",
     "remark_en": "Demurrage and storage charges arising from customs delays at destination are for the consignee's account."
    }
   ]
  },
  {
   "cc": "NL",
   "summary": "ロッテルダムは欧州の玄関。輸入VATの繰延べ（第23条）が便利",
   "items": [
    {
     "cat": "other",
     "title": "輸入VATの繰延べ（第23条）",
     "body": "オランダには、輸入時の VAT（付加価値税）を通関で払わず VAT 申告で計上できる「第 23 条許可」がある。EU 外の会社はオランダの税務代理人（フィスカル・レプレゼンタティブ）を通じて使える。欧州全体への配送拠点としてロッテルダム・スキポールで通関する例が多い。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Belastingdienst: Article 23 licence",
       "u": "https://www.belastingdienst.nl/wps/wcm/connect/en/customs/content/article-23-licence"
      }
     ],
     "who": "輸入者・税務代理人"
    },
    {
     "cat": "port",
     "title": "ロッテルダムで最初の入域",
     "body": "アジアからの欧州航路はロッテルダムが最初の EU 寄港地になることが多く、ICS2 のリスク分析・検査指示もここで出やすい。最終仕向地が他国でも、ENS のデータ不備で止まるのはここ。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Port of Rotterdam: ICS2",
       "u": "https://www.portofrotterdam.com/en/logistics/connections/customs/ics2"
      }
     ],
     "who": "船社・NVOCC"
    }
   ]
  },
  {
   "cc": "NZ",
   "summary": "MPI の BMSB 季節措置と到着 48 時間前の ICR",
   "items": [
    {
     "cat": "filing",
     "title": "Inward Cargo Report（48 時間前）",
     "body": "NZ 着の海上貨物は、船社が到着予定の 48 時間前までに Trade Single Window で Inward Cargo Report（ICR）を出す。混載では、NVOCC・デコンソリデーターも House B/L の単位の ICR を 48 時間前までに出す。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "NZ Customs: ICR（海上）ファクトシート",
       "u": "https://prod2.customs.govt.nz/globalassets/documents/tsw/inward-cargo-report-sea-fact-sheet.pdf"
      },
      {
       "t": "NZ Customs: Inward Cargo Report Rules 2024",
       "u": "https://www.customs.govt.nz/media/cifnikg3/customs-inward-cargo-report-rules-2024.pdf"
      }
     ],
     "deadline": "到着予定の 48 時間前まで",
     "who": "船社／NVOCC",
     "remark": "NZ 向けは到着 48 時間前までに貨物報告が必要なため、B/L 情報は早めに確定させてください。",
     "remark_en": "Cargo must be reported 48 hours before arrival in New Zealand; please finalize B/L details early."
    },
    {
     "cat": "import",
     "title": "BMSB（カメムシ）季節措置",
     "body": "9 月 1 日以降に輸出し 4 月 30 日までに着く対象の車両・機械・部品は、BMSB の対象国（輸入衛生基準の Schedule 3）からなら承認業者での処理が必要。日本が対象国かは最新の基準で確かめる（2026-27 年の規則は MPI が見直し中との情報あり）。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "MPI: 車両・機械・部品の BMSB 要件",
       "u": "https://www.mpi.govt.nz/import/vehicles-machinery-parts/brown-marmorated-stink-bug-requirements-for-importers/brown-marmorated-stink-bug-requirements-for-importing-vehicles-machinery-and-parts"
      },
      {
       "t": "Toll: BMSB seasonal measures",
       "u": "https://www.tollgroup.com/solutions/transportation/customer-advisories/brown-marmorated-stink-bug-bmsb-seasonal-measures"
      }
     ],
     "deadline": "輸出 9/1 以降・到着 4/30 まで",
     "who": "輸入者／処理業者",
     "remark": "9 月〜4 月の NZ 向け車両・機械・部品は BMSB 対策により検査・処理が発生する場合があり、費用は別途となります。",
     "remark_en": "NZ-bound vehicles/machinery/parts shipped Sep–Apr may be subject to BMSB inspection/treatment; costs are extra."
    },
    {
     "cat": "import",
     "title": "中古車・機械の検疫（MPI）",
     "body": "中古車・中古機械は土・植物・虫が付いていないことが条件で、MPI の検査・清掃が入ることがある。日本からの中古車は輸出前の検査（承認制度）を使うことが多い。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "MPI: 車両・機械・部品の輸入",
       "u": "https://www.mpi.govt.nz/import/vehicles-machinery-parts"
      }
     ],
     "who": "輸入者",
     "remark": "中古車両・機械は NZ 検疫での検査・清掃費用が別途発生する場合があります。",
     "remark_en": "Used vehicles/machinery may incur inspection/cleaning costs at NZ biosecurity (MPI)."
    },
    {
     "cat": "packing",
     "title": "木材梱包とコンテナの清潔",
     "body": "木材梱包は ISPM15 の処理・スタンプが必要。コンテナの外も中も土・植物が無いことが求められ、汚れていると清掃・処理の費用がかかる。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "MPI: 輸入の手続",
       "u": "https://www.mpi.govt.nz/import/importing-into-nz-how-it-works/importing-process"
      },
      {
       "t": "IPPC: ISPM 15",
       "u": "https://www.ippc.int/en/core-activities/standards-setting/ispms/"
      }
     ],
     "remark": "NZ 向けは ISPM15 適合の木材梱包をご使用ください。コンテナ清掃費用が別途発生する場合があります。",
     "remark_en": "Use ISPM15-compliant wood packaging for NZ; container cleaning costs may apply."
    },
    {
     "cat": "export",
     "title": "CPTPP・RCEP の原産地",
     "body": "NZ から日本へは CPTPP・RCEP の特恵税率が使える（日 NZ の 2 国間 EPA は無い）。",
     "level": "info",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "税関: EPA 原産地証明",
       "u": "https://www.customs.go.jp/roo/procedure/index.htm"
      }
     ],
     "who": "輸出者",
     "remark": "日本側で EPA 税率を適用する場合、原産地証明書（または原産性申告）をご用意ください。",
     "remark_en": "To apply preferential EPA tariffs in Japan, please prepare a certificate/declaration of origin."
    }
   ]
  },
  {
   "cc": "PA",
   "summary": "到着 24 時間前の海上マニフェスト（2026 年 3 月から義務）",
   "items": [
    {
     "cat": "filing",
     "title": "海上マニフェストを到着 24 時間前に",
     "body": "パナマ税関（ANA）は、海上の積荷目録を船の到着の 24 時間前までに電子で送ることを、2026 年 3 月 23 日から義務にした（報道）。守らないと罰則がある。以前は 48 時間前とする資料もあるので、最新を確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "La Estrella de Panamá（2026 年 3 月）",
       "u": "https://www.laestrella.com.pa/economia/aduanas-panama-nueva-regla-de-trazabilidad-maritima-sera-obligatoria-desde-marzo-PD20891079"
      },
      {
       "t": "ANA: PORTCEL よくある質問",
       "u": "https://www.ana.gob.pa/w_ana/images/ANA_pdf/siga_portel/preguntas_frecuentes_PORTCEL.pdf"
      }
     ],
     "deadline": "到着の 24 時間前まで",
     "who": "船社／NVOCC",
     "remark": "パナマ向けは到着 24 時間前までの電子マニフェスト送信が必要なため、B/L 情報は早めに確定させてください。",
     "remark_en": "Electronic manifest must be submitted at least 24 hours before arrival in Panama; please finalize B/L details early."
    },
    {
     "cat": "port",
     "title": "積み替えとコロン・フリーゾーン",
     "body": "パナマはバルボア・クリストバル（コロン）など積み替えの拠点で、コロン・フリーゾーン（保税の自由地域）向けの貨物も多い。最終仕向地がパナマ国内か、フリーゾーンか、他国への積み替えかで書類・手続が変わる。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "ANA: PORTCEL よくある質問",
       "u": "https://www.ana.gob.pa/w_ana/images/ANA_pdf/siga_portel/preguntas_frecuentes_PORTCEL.pdf"
      }
     ]
    },
    {
     "cat": "packing",
     "title": "木材梱包は ISPM15",
     "body": "木製の梱包材は ISPM15 の処理とスタンプが必要。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "IPPC: ISPM 15",
       "u": "https://www.ippc.int/en/core-activities/standards-setting/ispms/"
      }
     ],
     "remark": "木材梱包材は ISPM15 規格（熱処理・刻印）に適合したものをご使用ください。",
     "remark_en": "Wood packaging must comply with ISPM15 (treated and stamped)."
    }
   ]
  },
  {
   "cc": "PE",
   "summary": "到着前のマニフェスト送信と荷受人の RUC",
   "items": [
    {
     "cat": "filing",
     "title": "積荷目録（マニフェスト）の事前送信",
     "body": "ペルー着の海上貨物は、船社がマニフェストを、フォワーダーが混載のマニフェスト（manifiesto desconsolidado）を到着前に SUNAT へ送る。期限は以前の規則で到着の 48 時間前、コンテナ貨物は 72 時間前とする資料もあり、改正が続いているので最新の手続（DESPA-PG.09）を確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "SUNAT: 手続 DESPA-PG.09 積荷目録（2025 年の改正）",
       "u": "https://www.sunat.gob.pe/legislacion/procedim/despacho/manifiestos/procGeneral/ctrlCambios/cambios/cc-pg.09-238-13.07.2025.htm"
      },
      {
       "t": "SUNAT: 解説資料（貨物）",
       "u": "https://www.sunat.gob.pe/institucional/iata/capacitacion/materialCharlasAd/presentaciones/nsigad/02_CARGA.pdf"
      }
     ],
     "deadline": "到着前（時間は最新の DESPA-PG.09 を確認）",
     "who": "船社／NVOCC",
     "remark": "ペルー向けは到着前のマニフェスト送信が必要なため、B/L 情報は早めに確定させてください。",
     "remark_en": "Advance manifest transmission is required for Peru; please finalize B/L details early."
    },
    {
     "cat": "docs",
     "title": "荷受人の RUC を記載",
     "body": "ペルーの輸入では荷受人の納税者番号 RUC が必要で、B/L への記載を求められることが多い。事前にお客様から入手する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "SUNAT: 手続 DESPA-PG.09 積荷目録（2025 年の改正）",
       "u": "https://www.sunat.gob.pe/legislacion/procedim/despacho/manifiestos/procGeneral/ctrlCambios/cambios/cc-pg.09-238-13.07.2025.htm"
      }
     ],
     "who": "荷主／輸入者",
     "remark": "ペルー向けは荷受人様の RUC（納税者番号）を B/L に記載しますので、事前にご提供ください。",
     "remark_en": "For Peru, please provide the consignee's RUC (tax ID) for the B/L."
    },
    {
     "cat": "packing",
     "title": "木材梱包は ISPM15",
     "body": "木製の梱包材は ISPM15 の処理とスタンプが必要（植物検疫は SENASA）。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "IPPC: ISPM 15",
       "u": "https://www.ippc.int/en/core-activities/standards-setting/ispms/"
      }
     ],
     "remark": "木材梱包材は ISPM15 規格（熱処理・刻印）に適合したものをご使用ください。",
     "remark_en": "Wood packaging must comply with ISPM15 (treated and stamped)."
    },
    {
     "cat": "import",
     "title": "中古車・中古品の制限",
     "body": "ペルーは中古車の輸入に年式・走行距離などの条件がある。中古品は事前に輸入可否を確かめる。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "trade.gov: Peru Prohibited and Restricted Imports",
       "u": "https://www.trade.gov/country-commercial-guides/peru-prohibited-and-restricted-imports"
      }
     ],
     "who": "輸入者",
     "remark": "中古車両・中古品はペルーの輸入条件を事前にご確認ください。",
     "remark_en": "Please confirm Peru's import conditions for used vehicles and goods in advance."
    },
    {
     "cat": "export",
     "title": "日ペルー EPA・CPTPP の原産地証明",
     "body": "ペルーから日本へは日ペルー EPA と CPTPP が使える。関税を下げるには原産地証明を用意する。",
     "level": "info",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "税関: EPA 原産地証明",
       "u": "https://www.customs.go.jp/roo/procedure/index.htm"
      }
     ],
     "who": "輸出者",
     "remark": "日本側で EPA 税率を適用する場合、原産地証明書（または原産性申告）をご用意ください。",
     "remark_en": "To apply preferential EPA tariffs in Japan, please prepare a certificate/declaration of origin."
    }
   ]
  },
  {
   "cc": "PH",
   "summary": "入港前の電子マニフェストとB/Lの提出、輸入者のBOC登録が必須",
   "items": [
    {
     "cat": "filing",
     "title": "入港前の電子マニフェスト",
     "body": "フィリピン向けは、船社がマニフェスト・混載マニフェスト（NVOCC 分）などを入港前に税関（BOC）へ電子で出す（CMO 6-2018、CMO 48-2019 で見直し）。海上は航海 72 時間以上なら入港の 24 時間前、短い航海は 12 時間前とする解説がある。マスター・ハウス B/L の PDF も入港 24 時間前までに出すとされる。航空はアジア発で到着の 1 時間前。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "BOC: CAO 01-2016 Advance Cargo Declaration",
       "u": "https://customs.gov.ph/wp-content/uploads/2023/01/cao-01-2016-Advance-Cargo-Declaration-Inward-Foreign-Manifest-Consolidated-Cargo-Manifest-Rule.pdf"
      },
      {
       "t": "CMO 6-2018 summary",
       "u": "https://jur.ph/law/summary/submission-advance-cargo-manifest-bureau-system"
      },
      {
       "t": "PortCalls: BOC earlier sea manifest",
       "u": "https://portcalls.com/boc-requires-earlier-submission-sea-manifest/"
      }
     ],
     "deadline": "入港24時間前（短距離航海は12時間前）／航空はアジア発で到着1時間前",
     "who": "船社・NVOCC・航空会社",
     "remark": "フィリピン税関への入港前マニフェスト・B/L提出のため、船積書類は船社指定の締切までにご提出ください。",
     "remark_en": "Due to advance manifest and B/L submission to Philippine Customs before arrival, please submit shipping documents by the carrier's cut-off."
    },
    {
     "cat": "filing",
     "title": "ACOS（認定検査会社）の報告",
     "body": "バルク・ブレークバルク貨物などは、BOC が認定した貨物検査会社（ACOS）の検査報告書を入港 24 時間前までに出すとされる。対象貨物かどうかは船社・現地代理店に確認する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "CMO 6-2018 summary",
       "u": "https://jur.ph/law/facts/submission-advance-cargo-manifest-bureau-system"
      }
     ],
     "deadline": "入港24時間前",
     "who": "ACOS（認定貨物検査会社）"
    },
    {
     "cat": "import",
     "title": "輸入者は BOC 登録が必要",
     "body": "フィリピンで輸入申告するには、輸入者が税関の顧客登録（CPRS）を受けている必要がある。年 1 回だけの輸入なら非定期輸入者として登録できる。登録がないと通関できない。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "BOC FAQ",
       "u": "https://client.customs.gov.ph/kb/faq.php?id=26"
      },
      {
       "t": "CMO 46-2019 summary",
       "u": "https://jur.ph/law/summary/cprs-registration-once-a-year-importer"
      }
     ],
     "deadline": "輸入前",
     "who": "輸入者（荷受人）",
     "remark": "フィリピン向けは荷受人様の税関登録（輸入者登録）が必要です。事前にご確認ください。",
     "remark_en": "Shipments to the Philippines require the consignee to be registered as an importer with the Bureau of Customs; please confirm in advance."
    },
    {
     "cat": "import",
     "title": "ICC（輸入品の認証ステッカー）",
     "body": "電気製品・建材・タイヤなど DTI-BPS（貿易産業省 製品規格局）の強制認証の対象品は、輸入ごとに ICC（輸入商品クリアランス）を取り、ステッカーを貼る必要がある。ICC がないと通関・販売できない。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "DTI-BPS: Product Certification Scheme (ICC)",
       "u": "https://bps.dti.gov.ph/media/attachments/2019/03/19/cc-bps-product-certification-scheme-icc.pdf"
      }
     ],
     "deadline": "通関前",
     "who": "輸入者",
     "remark": "DTI-BPSの強制認証対象品は、荷受人様によるICC取得が必要です。対象かどうか事前にご確認ください。",
     "remark_en": "Products under DTI-BPS mandatory certification require an Import Commodity Clearance (ICC) obtained by the consignee; please confirm in advance."
    },
    {
     "cat": "other",
     "title": "規則が改正されやすい",
     "body": "マニフェスト・輸入者登録の規則（CMO）は改正が多い。参照した規則（CMO 6-2018・48-2019・46-2019 など）が今も有効かを BOC のサイトで確認すること。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Bureau of Customs",
       "u": "https://customs.gov.ph/"
      }
     ]
    },
    {
     "cat": "export",
     "title": "日本向けの特恵原産地証明",
     "body": "フィリピンから日本へは、日フィリピン EPA・日 ASEAN EPA（Form AJ）・RCEP が使える。証明の方法は協定で違うので、日本の輸入者とどの協定を使うか先に決める。",
     "level": "caution",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "税関 原産地規則ポータル",
       "u": "https://www.customs.go.jp/roo/"
      }
     ],
     "deadline": "輸入申告まで（原則）",
     "who": "輸出者・日本の輸入者",
     "remark": "EPA税率の適用には原産地証明書または原産品申告書が必要です。輸出者様に事前のご手配をお願いします。",
     "remark_en": "To apply EPA preferential rates, a certificate of origin or origin declaration is required; please arrange it with the exporter in advance."
    }
   ]
  },
  {
   "cc": "PK",
   "summary": "IGMに荷受人NTN等が必須（2026年8月〜）",
   "items": [
    {
     "cat": "filing",
     "title": "IGMに荷受人の識別番号",
     "body": "2026年8月15日から、パキスタン向け全輸入貨物でIGM（輸入積荷目録）に荷受人の識別番号が必須（一般貨物はNTN（納税者番号）またはFTN、手荷物車両などはCNIC・パスポート番号）。B/Lの荷受人欄にも記載する。不備はIGM拒否・揚げ荷トラブルの原因。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Maersk: Pakistan mandatory consignee identification",
       "u": "https://www.maersk.com/news/articles/2026/07/29/pakistan-mandatory-consignee-identification-imports"
      }
     ],
     "deadline": "2026-08-15から",
     "who": "荷主・フォワーダー",
     "remark": "パキスタン向けはB/L荷受人欄に輸入者様のNTN（納税者番号）等の記載が必要です。",
     "remark_en": "For Pakistan, the consignee's NTN (or other required ID) must be shown in the consignee field of the B/L."
    },
    {
     "cat": "filing",
     "title": "WeBOC（電子通関）",
     "body": "通関は税関の電子システムWeBOCで行い、IGMは到着前に船社・代理店が電子提出する。輸入者のNTNが通関の前提。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "FBR (Pakistan Customs)",
       "u": "https://www.fbr.gov.pk/"
      }
     ],
     "who": "船社・代理店・輸入者"
    },
    {
     "cat": "import",
     "title": "中古車の輸入規制",
     "body": "中古車は商業輸入が2025年に解禁された一方、個人手荷物スキームでの輸入は禁止され、日本からの車両は船積み前検査証明が求められるなど、規則が頻繁に変わっている。手配前に最新の輸入政策令を確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Dawn: no more imports of personal used cars",
       "u": "https://www.dawn.com/news/1967208"
      },
      {
       "t": "Global Trade Alert",
       "u": "https://globaltradealert.org/intervention/149624-pakistan-allows-commercial-import-of-used-vehicles-with-age-limit-until-june-2026"
      }
     ],
     "remark": "パキスタン向け中古車は輸入規則が頻繁に変更されるため、輸入者様にて最新の条件をご確認ください。",
     "remark_en": "Rules for used vehicle imports into Pakistan change frequently; please confirm current conditions with the importer."
    },
    {
     "cat": "other",
     "title": "外貨送金・L/C",
     "body": "外貨不足時期には送金・L/C開設が遅れることがある。前払い条件か確認し、引取りの遅れによる保管料に注意。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "FBR (Pakistan Customs)",
       "u": "https://www.fbr.gov.pk/"
      }
     ]
    }
   ]
  },
  {
   "cc": "RU",
   "summary": "日本の対ロ輸出入禁止が広範。扱う前に必ず該非・制裁を確認",
   "items": [
    {
     "cat": "sanction",
     "title": "日本の対ロ輸出禁止",
     "body": "日本はロシア向けに、デュアルユース品・先端技術品・ぜいたく品、排気量 1900cc 超の自動車・ハイブリッド車・EV、貨物自動車・建機、2025 年 1 月追加の 335 品目などの輸出を禁止している。品目は追加が続くため、出荷前に経済産業省の最新の告示で HS ごとに確認すること。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "経済産業省：ロシア向け輸出禁止措置（2024-04-05）",
       "u": "https://www.meti.go.jp/press/2024/04/20240405001/20240405001-1-3.pdf"
      },
      {
       "t": "経済産業省：追加措置（2025-01-10）",
       "u": "https://www.meti.go.jp/press/2024/01/20250110001/20250110001-1.pdf"
      }
     ],
     "who": "荷主（該非判定）・フォワーダー（確認）",
     "remark": "ロシア向け貨物は日本の輸出禁止措置の対象外であることを荷主様にてご確認いただいたうえでのお引き受けとなります。",
     "remark_en": "Shipments to Russia are accepted only after the shipper confirms the goods are not subject to Japan's export bans."
    },
    {
     "cat": "sanction",
     "title": "第三国経由（迂回）は禁止",
     "body": "禁止品を中央アジア・コーカサス・トルコなど第三国経由でロシアへ送るのは制裁の迂回にあたる。仕向地が第三国でも、荷受人・最終需要者がロシアにつながる場合は引き受けない。米国・EU の制裁（二次制裁）も日本企業に及ぶことがある。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "European Commission: FAQ No re-export to Russia",
       "u": "https://finance.ec.europa.eu/system/files/2024-02/faqs-sanctions-russia-no-re-export_en.pdf"
      }
     ],
     "who": "フォワーダー・荷主"
    },
    {
     "cat": "sanction",
     "title": "ロシアからの輸入禁止",
     "body": "日本はロシアからの一部の物品（アルコール飲料・木材・機械類など）の輸入を禁止し、原油には上限価格を設けている。ロシア発の貨物は品目が対象外か事前に確認する。",
     "level": "must",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "経済産業省：対ロシア等制裁関連",
       "u": "https://www.meti.go.jp/policy/external_economy/trade_control/01_seido/04_seisai/crimea.html"
      },
      {
       "t": "経済産業省：追加制裁（2025-09-12）",
       "u": "https://www.meti.go.jp/press/2025/09/20250912003/20250912003-1.pdf"
      }
     ],
     "who": "輸入者"
    },
    {
     "cat": "other",
     "title": "送金・船社の制約",
     "body": "主要なロシアの銀行は SWIFT から外されており、運賃・立替金の送金・回収ができないことがある。大手船社の多くはロシア直行の引き受けを止めている。支払い条件と輸送手段を先に確かめる。",
     "level": "caution",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Council of the EU: Sanctions against Russia explained",
       "u": "https://www.consilium.europa.eu/en/policies/sanctions-against-russia-explained/"
      }
     ],
     "who": "フォワーダー",
     "remark": "ロシア関連貨物は、送金・輸送手段の制約により運賃・諸費用の前払いをお願いする場合があります。",
     "remark_en": "For Russia-related shipments, prepayment of freight and charges may be required due to payment and transport restrictions."
    }
   ]
  },
  {
   "cc": "SA",
   "summary": "SABER証明（製品・出荷）と到着前マニフェスト",
   "items": [
    {
     "cat": "filing",
     "title": "到着前マニフェスト（FASAH）",
     "body": "2025年10月29日から、海上貨物のマニフェストと通関申告をFASAH（税関システム）で到着前に出すことが義務化。遠い港からは本船到着72時間前、近い港からは24時間前（船社案内）。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "ZATCA: mandatory customs declaration 2025",
       "u": "https://www.zatca.gov.sa/en/MediaCenter/News/Pages/mandatory-customs-declaration-2025.aspx"
      },
      {
       "t": "ONE: Saudi Arabia AMS notice",
       "u": "https://www.one-line.com/sites/oneglobal/files/2025-10/Saudi%20Arabia%20-%20AMS%20Notice%20-%2022%20Sept%202025.pdf"
      }
     ],
     "deadline": "本船到着の72時間前（遠方の港）／24時間前（近い港）",
     "who": "船社・輸入者・通関業者",
     "remark": "サウジアラビア向け海上貨物は到着前の申告が必要なため、船社指定の締め切りまでに書類をご提出ください。",
     "remark_en": "Pre-arrival manifest/declaration is mandatory for sea cargo to Saudi Arabia; please submit documents by the carrier's cut-off."
    },
    {
     "cat": "import",
     "title": "SABER（製品証明・出荷証明）",
     "body": "SABER（規格適合の電子システム）で、製品ごとの適合証明（PCoC・有効1年）と、出荷ごとの出荷証明（SC）を取る。SCが無いと通関できない。規制対象外の品目も自己宣言が必要。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "trade.gov: Saudi Arabia standards",
       "u": "https://www.trade.gov/country-commercial-guides/saudi-arabia-standards-trade"
      },
      {
       "t": "SASO",
       "u": "https://www.saso.gov.sa/"
      }
     ],
     "deadline": "出荷前",
     "who": "輸入者・メーカー",
     "remark": "サウジアラビア向けはSABERの製品証明・出荷証明の取得が必要です。取得費用は本見積に含まれておりません。",
     "remark_en": "Shipments to Saudi Arabia require SABER product and shipment certificates; certification costs are not included."
    },
    {
     "cat": "import",
     "title": "食品・化粧品はSFDA",
     "body": "食品は輸入者・品目のSFDA（食品医薬品庁）登録、輸出国当局の衛生証明などが必要。品目により輸入許可・ハラール証明が要る。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "SFDA: Conditions & requirements for importing food",
       "u": "https://www.sfda.gov.sa/en/regulations/conditions-requirements-importing-food-saudi-arabia"
      }
     ],
     "remark": "サウジアラビア向け食品は、SFDAへの事前登録等が完了していることをご確認ください。",
     "remark_en": "For food to Saudi Arabia, please ensure SFDA registration is completed in advance."
    },
    {
     "cat": "other",
     "title": "ラマダン・ハッジ期間",
     "body": "ラマダンやハッジの時期は官庁・港の業務が遅れやすい。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "ZATCA",
       "u": "https://zatca.gov.sa/"
      }
     ]
    }
   ]
  },
  {
   "cc": "SG",
   "summary": "輸入・積み替えも TradeNet の許可が必要。戦略物資は XP 許可",
   "items": [
    {
     "cat": "filing",
     "title": "TradeNet の許可",
     "body": "シンガポールへの輸入・輸出・積み替えは、原則として TradeNet（電子申請）で税関の許可（パーミット）を取る。輸入は貨物の荷受人側が、積み替えは積み替え代理人が取る。関税・GST の対象品は許可がないと引き取れない。",
     "level": "must",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "Singapore Customs: National Single Window",
       "u": "https://www.customs.gov.sg/businesses/national-single-window/overview"
      },
      {
       "t": "Singapore Customs: Transhipment Procedures",
       "u": "https://www.customs.gov.sg/businesses/transhipping-goods/transhipment-procedures"
      }
     ],
     "deadline": "輸入・積み替え前",
     "who": "輸入者・申告代理人・積み替え代理人",
     "remark": "シンガポール向けは荷受人様側でTradeNetによる輸入許可の取得が必要です。",
     "remark_en": "Shipments to Singapore require an import permit via TradeNet arranged by the consignee side."
    },
    {
     "cat": "sanction",
     "title": "戦略物資の積み替え",
     "body": "戦略物資（デュアルユース品・暗号機器など）をシンガポールで積み替えるときは、貨物を船会社などに預ける前・持ち込む前に戦略物資の積み替え許可（XP）を TradeNet で取る。普通の積み替え許可（OT）で流すと違反になる。輸入は戦略物資法の対象外で、通常の輸入許可を取る。",
     "level": "must",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "Singapore Customs: Strategic goods permit requirements",
       "u": "https://www.customs.gov.sg/permits-and-licences/trade-controls-and-prohibitions/strategic-goods-control/permit-and-registration-requirements/permit-and-registration-requirements-overview/"
      },
      {
       "t": "Individual Permit: Export, Transhipment and Transit",
       "u": "https://www.customs.gov.sg/permits-and-licences/trade-controls-and-prohibitions/strategic-goods-control/permit-and-registration-requirements/individual-permit-export-transhipment-and-transit/"
      }
     ],
     "deadline": "貨物を預ける前・持ち込む前",
     "who": "積み替え代理人・荷主",
     "remark": "シンガポール経由の戦略物資（デュアルユース品）は積替許可が必要です。該当する場合は事前にお知らせください。",
     "remark_en": "Strategic (dual-use) goods transhipped via Singapore require a strategic goods permit; please inform us in advance if applicable."
    },
    {
     "cat": "import",
     "title": "規制品は所管機関の許可",
     "body": "食品・医薬品・化学品・電気製品などは、税関とは別に所管機関（SFA・HSA・NEA など）の許可や登録が必要なことがある。HS コードと品目コードの検索（HS/CA Product Code Checker）で確認する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Singapore Customs: Permit and Registration Requirements",
       "u": "https://www.customs.gov.sg/businesses/strategic-goods-control/permit-and-registration-requirements/"
      }
     ],
     "deadline": "輸入前",
     "who": "輸入者"
    }
   ]
  },
  {
   "cc": "TH",
   "summary": "電気製品等はTISI、食品・化粧品はタイFDAの許可が輸入者に必要",
   "items": [
    {
     "cat": "filing",
     "title": "輸入マニフェストの事前申告",
     "body": "タイ向けの海上貨物は、船社・代理店が e-Manifest を本船入港の 24 時間前までにタイ税関へ送る手順とされる。輸出（タイ発）の出港前マニフェストにも締め切りがあり、船社の SI カットが早まることがある。",
     "level": "must",
     "dir": "both",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "BOI OSOS: Customs Clearance for Import/Export",
       "u": "https://osos.boi.go.th/EN/how-to/146/พิธีการศุลกากรขาเข้า--ขาออก"
      },
      {
       "t": "Maersk: New Thailand customs manifest deadline",
       "u": "https://eascpcd.maersk.com/~/media_sc9/maersk/local-information/files/asia-pacific/thailand/overview/new-thailand-customs-manifest-deadline.pdf"
      }
     ],
     "deadline": "本船入港の24時間前（輸入）",
     "who": "船社・船舶代理店・NVOCC",
     "remark": "タイ税関への事前マニフェスト申告のため、船積書類（SI）は船社指定の締切までにご提出ください。",
     "remark_en": "Due to advance manifest filing with Thai Customs, please submit shipping instructions by the carrier's cut-off."
    },
    {
     "cat": "import",
     "title": "TISI の強制規格品",
     "body": "電気製品・ケーブル・プラグ・照明・玩具・食器・ヘルメットなど、TISI（タイ工業規格局）の強制規格の対象品は、輸入者が TISI の許可を取らないと輸入・販売できない。対象品目は増えているので、HS コードで最新の対象を確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "US Commercial Service: Thailand import requirements",
       "u": "https://www.trade.gov/country-commercial-guides/thailand-import-requirements-and-documentation"
      }
     ],
     "deadline": "輸入前",
     "who": "輸入者（タイ法人）",
     "remark": "TISI強制規格の対象品は、荷受人様によるTISI許可の取得が必要です。許可がない場合は通関できません。",
     "remark_en": "Products under TISI mandatory standards require a TISI licence held by the consignee; clearance is not possible without it."
    },
    {
     "cat": "import",
     "title": "食品・化粧品はタイFDA",
     "body": "販売用の食品は、タイの事業者がタイ FDA の輸入許可と製品の登録を持っている必要がある。化粧品も輸入者の登録と製品の届出が必要。日本の会社は直接持てないので、現地の輸入者（荷受人）が持っているか確認する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "Thai FDA: Food Importation",
       "u": "https://en.fda.moph.go.th/our-services-new/food-importation"
      },
      {
       "t": "Thai FDA: Importation for Sale",
       "u": "https://en.fda.moph.go.th/import-inspection-service"
      }
     ],
     "deadline": "輸入前",
     "who": "輸入者（タイ法人）",
     "remark": "食品・化粧品は荷受人様のタイFDA輸入許可・製品登録が必要です。事前にご確認ください。",
     "remark_en": "Food and cosmetics require the consignee's Thai FDA import licence and product registration; please confirm in advance."
    },
    {
     "cat": "other",
     "title": "ソンクラーン（タイ正月）",
     "body": "毎年 4 月 13〜15 日はソンクラーン（タイの正月）で、前後を含めて工場・陸送・通関が止まりやすい。年末年始も同様。",
     "level": "caution",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Thailand Government Public Relations Department",
       "u": "https://thailand.go.th/"
      }
     ],
     "remark": "ソンクラーン（4月中旬）期間の前後は通関・配送が遅延するため、日程に余裕をもってご手配ください。",
     "remark_en": "Customs clearance and delivery may be delayed around Songkran (mid-April); please allow extra time."
    },
    {
     "cat": "export",
     "title": "日本向けの特恵原産地証明",
     "body": "タイから日本へ出す貨物は、日タイ EPA・日 ASEAN EPA（Form AJ）・RCEP で関税が下がることがある。タイ側の発給（商務省外国貿易局）か自己申告かは協定で違う。どの協定を使うかを日本の輸入者と先に決める。",
     "level": "caution",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "税関 原産地規則ポータル",
       "u": "https://www.customs.go.jp/roo/"
      }
     ],
     "deadline": "輸入申告まで（原則）",
     "who": "輸出者・日本の輸入者",
     "remark": "EPA税率の適用には原産地証明書または原産品申告書が必要です。輸出者様に事前のご手配をお願いします。",
     "remark_en": "To apply EPA preferential rates, a certificate of origin or origin declaration is required; please arrange it with the exporter in advance."
    }
   ]
  },
  {
   "cc": "TR",
   "summary": "EUとは別のENS（積込24時間前）とTAREKS検査に注意",
   "items": [
    {
     "cat": "filing",
     "title": "トルコのENS（Özet Beyan）",
     "body": "トルコ向けはトルコ税関への事前の積荷申告（ENS・トルコ語で Özet Beyan）が必要。外航のコンテナ貨物は外国の積み港で積む 24 時間前まで。通常は船社が出し、荷主・NVOCC は船社の SI 締め切りまでにデータを渡す。EU の ICS2 とは別。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "T.C. Ticaret Bakanlığı: Summary Declaration FAQ",
       "u": "https://www.trade.gov.tr/customs-formalities/frequently-asked-questions/summary-declaration"
      }
     ],
     "deadline": "積み港で積む24時間前（コンテナ・外航）",
     "who": "運送人（船社）・NVOCC",
     "remark": "トルコ向け貨物は事前申告（ENS）のため、船社の締め切りまでに正確な貨物情報のご提供をお願いいたします。",
     "remark_en": "Shipments to Turkey require an advance ENS; please provide accurate cargo details by the carrier's cut-off."
    },
    {
     "cat": "import",
     "title": "TAREKSと製品検査",
     "body": "多くの工業製品はトルコの輸入時に TAREKS（リスクに基づく貿易管理システム）で安全基準の確認を受ける。TSE（トルコ規格協会）の認証が求められる品目もある。輸入者の手続きが終わるまで通関できない。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "T.C. Ticaret Bakanlığı: TAREKS",
       "u": "https://tareks.ticaret.gov.tr/"
      }
     ],
     "who": "トルコの輸入者",
     "remark": "トルコ向け工業製品は、輸入者様によるTAREKS等の製品検査手続きが必要となる場合があります。",
     "remark_en": "Industrial products to Turkey may require product conformity checks (TAREKS) by the importer."
    },
    {
     "cat": "import",
     "title": "追加関税と中古品",
     "body": "トルコは EU と関税同盟だが、日本とは EPA が発効していないため、日本原産品には品目により追加関税（Ek Gümrük Vergisi）がかかることがある。中古品・中古機械の輸入は許可が必要な場合が多い。最新の税率・規制を輸入者に確認する。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "MFA Türkiye: Information on Turkish Customs",
       "u": "https://www.mfa.gov.tr/turkiye_ye-ait-gumruk-bilgileri.en.mfa"
      }
     ],
     "who": "トルコの輸入者",
     "remark": "トルコ向けは品目により追加関税が課される場合があります。関税・税金は輸入者様のご負担となります。",
     "remark_en": "Additional customs duties may apply to certain goods imported into Turkey; duties and taxes are for the importer's account."
    }
   ]
  },
  {
   "cc": "TW",
   "summary": "電気製品のBSMI検査と、日本食品の規制解除",
   "items": [
    {
     "cat": "filing",
     "title": "航空は到着2時間前に艙単",
     "body": "台湾の法令では、最終積込空港から4時間を超える航空便は、到着2時間前までに輸入艙単（マニフェスト）を申告する。海上の艙単の締切は確かめきれていないので、船社の最新案内を確認すること。",
     "level": "must",
     "dir": "to",
     "mode": [
      "air",
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "植根法律網（関務署 法令）",
       "u": "https://www.rootlaw.com.tw/LetterContent.aspx?LCode=12&SOID=155199"
      },
      {
       "t": "財政部 法規資料庫",
       "u": "https://law-out.mof.gov.tw/LawContent.aspx?id=FL044498"
      }
     ],
     "deadline": "航空：到着2時間前（4時間超の便）",
     "who": "航空会社・運送業者"
    },
    {
     "cat": "import",
     "title": "電気製品はBSMI検査",
     "body": "電気・電子製品の多くは、BSMI（経済部標準検験局）の商品検験（RPC登録など）の対象。登録済みで表示（R＋番号）がある製品はそのまま通関できるが、未登録だと通関できない。対象は改定されるので最新の一覧を確認すること。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "BSMI 資料",
       "u": "https://www.bsmi.gov.tw/wSite/public/Data/f1744249855063.pdf"
      },
      {
       "t": "US Trade.gov: Taiwan Standards for Trade",
       "u": "https://www.trade.gov/knowledge-product/taiwan-standards-trade"
      }
     ],
     "deadline": "輸入前",
     "who": "輸入者・メーカー",
     "remark": "台湾向けの電気製品はBSMIの検験登録が必要な場合がございます。登録の有無はお客様にてご確認ください。",
     "remark_en": "Electrical products to Taiwan may require BSMI inspection/registration; please confirm on your side."
    },
    {
     "cat": "import",
     "title": "日本食品の規制は解除済み",
     "body": "台湾は2025年11月21日、福島など5県の食品に求めていた放射性物質検査報告・産地証明の規制を撤廃した。以後はほかの国の食品と同じ管理になる。",
     "level": "info",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "外務省 プレスリリース",
       "u": "https://www.mofa.go.jp/press/release/pressite_000001_01849.html"
      },
      {
       "t": "Focus Taiwan（2025年11月）",
       "u": "https://focustaiwan.tw/society/202511210024"
      }
     ]
    },
    {
     "cat": "port",
     "title": "到着15日以内に輸入申告",
     "body": "輸入申告は運送手段の到着日から15日以内に出す。運送業者が艙単を送ったあとなら、書類をそろえて事前申告もできる。期限を過ぎると滞納金がかかる。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "台湾関務署: 事前申告の案内",
       "u": "https://web.customs.gov.tw/ekeelung/singlehtml/1451"
      }
     ],
     "deadline": "到着から15日以内",
     "who": "輸入者（通関業者）",
     "remark": "台湾での輸入申告は到着後15日以内に行う必要がございます。書類のご準備をお願いいたします。",
     "remark_en": "Import declarations in Taiwan must be filed within 15 days of arrival; please prepare documents in advance."
    },
    {
     "cat": "export",
     "title": "日本と特恵協定なし",
     "body": "台湾はRCEPなど日本との経済連携協定に入っていないため、台湾→日本の輸入は特恵税率を使えない（WTO協定税率が基本）。原産地証明は他法令や証明用として求められる場合のみ。",
     "level": "info",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "税関: RCEP協定",
       "u": "https://www.customs.go.jp/english/epa/rcep/rcep.html"
      }
     ]
    },
    {
     "cat": "other",
     "title": "旧正月は通関・物流が止まる",
     "body": "台湾も旧正月（春節）は連休になり、通関・倉庫・陸送が止まる。日付は毎年の行政院の発表で確認すること。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "台湾関務署",
       "u": "https://web.customs.gov.tw/en/multiplehtml/3338"
      }
     ]
    }
   ]
  },
  {
   "cc": "US",
   "summary": "AMS・ISF（積込24時間前）を守らないと積めず罰金。関税は頻繁に変わる",
   "items": [
    {
     "cat": "filing",
     "title": "AMS（積込24時間前）",
     "body": "米国向け海上貨物は、外国の積み港で船に積む24時間前までに積荷情報（マニフェスト）を米国税関（CBP）へ電子申告する（24時間ルール）。NVOCC（自社B/Lを出すフォワーダー）はハウスB/L分を自分で出す。遅れると積めない・罰金の対象。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "CBP: Cargo Security and Examinations / 24-Hour Rule (19 CFR 4.7)",
       "u": "https://www.cbp.gov/border-security/ports-entry/cargo-security"
      }
     ],
     "deadline": "積み港での船積みの24時間前",
     "who": "船会社（マスター）／NVOCC（ハウス）",
     "remark": "米国向けは積込24時間前までのAMS申告が必要なため、B/L情報は早めにご提供ください。",
     "remark_en": "For U.S.-bound cargo, AMS must be filed 24 hours before loading; please provide B/L details in advance."
    },
    {
     "cat": "filing",
     "title": "ISF 10+2（輸入者の事前申告）",
     "body": "海上貨物は、輸入者（または代理の通関業者）が積込の24時間前までに売主・買主・製造者・HSコード（6桁）・原産国・バンニング場所など10項目をCBPへ申告する（船会社は2項目）。未提出・遅延・誤りは1件あたり最大5,000ドルの罰金、貨物の留め置きの対象。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "CBP: Importer Security Filing 10+2",
       "u": "https://www.cbp.gov/border-security/ports-entry/cargo-security/importer-security-filing-102"
      }
     ],
     "deadline": "積み港での船積みの24時間前",
     "who": "米国の輸入者（ISF Importer）",
     "remark": "米国向け海上貨物はISF（10+2）の申告が必要です。未申告・遅延の罰金はお客様（輸入者）のご負担となります。",
     "remark_en": "ISF (10+2) filing is required for U.S. ocean imports; penalties for late or missing filing are borne by the importer."
    },
    {
     "cat": "filing",
     "title": "航空のACAS・事前マニフェスト",
     "body": "航空貨物も到着前（日本発のように4時間以上の便は到着4時間前まで）に積荷情報をCBPへ送る。保安のためのACAS（搭載前の事前データ）は搭載前に送る。航空会社と混載業者（ハウスAWB）が提出する。",
     "level": "must",
     "dir": "to",
     "mode": [
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "CBP: Air Cargo Advance Screening (ACAS)",
       "u": "https://www.cbp.gov/border-security/ports-entry/cargo-security/acas"
      }
     ],
     "deadline": "到着4時間前（長距離便）／ACASは搭載前",
     "who": "航空会社／混載業者"
    },
    {
     "cat": "import",
     "title": "追加関税（301条・232条）",
     "body": "2026年2月に最高裁がIEEPA（国際緊急経済権限法）による関税を違法と判断し、代わりの122条課徴金（2026年2〜7月）を経て、7月24日から301条の新関税が発動。日本産品は通常関税と合わせて12.5%が上限の扱い。鉄鋼・アルミ・銅・自動車などは232条の関税が別にかかる。改定が非常に多いので、見積の時点で最新の税率を確認すること。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Federal Register（関税関係の告示）",
       "u": "https://www.federalregister.gov/"
      },
      {
       "t": "CBP: Trade Remedies / Section 232・301",
       "u": "https://www.cbp.gov/trade/programs-administration/trade-remedies"
      }
     ],
     "who": "米国の輸入者",
     "remark": "米国の追加関税は頻繁に改定されます。関税額は通関時点の税率により変わり、本見積には含みません。",
     "remark_en": "U.S. additional tariffs change frequently; duties are assessed at the rate in effect at entry and are not included in this quotation."
    },
    {
     "cat": "import",
     "title": "少額免税（デミニミス）停止",
     "body": "800ドル以下の貨物を関税なしで通す制度（デミニミス）は2025年8月29日から全ての国について停止され、2026年6月の規則で無期限の停止となった。サンプル・少額の貨物でも正式な輸入申告と関税の支払いが要る。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "Federal Register: Indefinite Suspension of the De Minimis Exemption (2026-06-24)",
       "u": "https://www.federalregister.gov/documents/2026/06/24/2026-12670/indefinite-suspension-of-the-de-minimis-exemption-for-merchandise-arriving-through-all-modes-other"
      },
      {
       "t": "Federal Register 2025-16802",
       "u": "https://www.govinfo.gov/content/pkg/FR-2025-09-02/html/2025-16802.htm"
      }
     ],
     "who": "米国の輸入者／通関業者",
     "remark": "米国では少額貨物の免税制度が停止されており、サンプル等の少額貨物にも関税・通関費用がかかります。",
     "remark_en": "The U.S. de minimis exemption is suspended; low-value shipments, including samples, are subject to duties and entry fees."
    },
    {
     "cat": "import",
     "title": "FDA事前通知（食品）",
     "body": "食品（飲料・サプリ・動物用含む）は到着前にFDAへ事前通知（Prior Notice）が必要。海上は到着8時間前、航空は4時間前まで。製造施設のFDA登録番号も要る。なければ港で留め置き。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "FDA: Prior Notice of Imported Foods",
       "u": "https://www.fda.gov/food/importing-food-products-united-states/prior-notice-imported-foods"
      }
     ],
     "deadline": "海上：到着8時間前／航空：到着4時間前",
     "who": "輸入者・荷主（代理人可）",
     "remark": "食品を含む場合はFDAへの事前通知と施設登録番号が必要です。手配はお客様にてお願いします。",
     "remark_en": "Food shipments require FDA Prior Notice and facility registration numbers, to be arranged by the shipper/importer."
    },
    {
     "cat": "import",
     "title": "レイシー法・TSCA",
     "body": "木材・紙・植物を使った製品の一部は、レイシー法（違法伐採木材の規制）の申告（樹種・伐採国）が要る。化学品・化学品を含む製品はTSCA（有害物質規制法）の適合証明（Positive/Negative certification）を輸入者が出す。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "USDA APHIS: Lacey Act",
       "u": "https://www.aphis.usda.gov/plant-imports/lacey-act"
      },
      {
       "t": "EPA: Importing Chemicals under TSCA",
       "u": "https://www.epa.gov/tsca-import-export-requirements"
      }
     ],
     "deadline": "輸入申告時",
     "who": "米国の輸入者",
     "remark": "木製品・化学品はレイシー法申告・TSCA証明が必要となる場合があります。樹種・成分の情報をご提供ください。",
     "remark_en": "Wood products or chemicals may require a Lacey Act declaration or TSCA certification; please provide species/composition details."
    },
    {
     "cat": "packing",
     "title": "木材梱包はISPM15",
     "body": "パレット・木枠などの木材梱包材は熱処理・燻蒸済みのISPM15マーク（国際基準の消毒の印）が必須。マーク無しや虫の発見は、梱包ごと積み戻しの対象。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "CBP: Wood Packaging Materials",
       "u": "https://www.cbp.gov/border-security/protecting-agriculture/wpm"
      }
     ],
     "who": "荷主",
     "remark": "木材梱包材はISPM15（消毒処理のマーク）適合品をご使用ください。不適合の場合は積み戻し費用が発生します。",
     "remark_en": "Wood packaging must comply with ISPM 15; non-compliant packaging may be re-exported at the shipper's cost."
    },
    {
     "cat": "import",
     "title": "輸入ボンドとUFLPA",
     "body": "商業輸入には税関ボンド（関税の支払い保証）が要る。新疆ウイグル関連の原材料を含む疑いがある品はUFLPA（強制労働防止法）で差し止められ、供給網の証明を求められることがある。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "CBP: Uyghur Forced Labor Prevention Act",
       "u": "https://www.cbp.gov/trade/forced-labor/UFLPA"
      }
     ],
     "who": "米国の輸入者"
    },
    {
     "cat": "port",
     "title": "検査・D&Dの費用",
     "body": "CBPの検査（X線・開梱）に回ると数日〜数週間かかり、検査費・デマレージ（港の保管延長料）・ディテンション（コンテナ返却遅れ料）が発生する。米国内鉄道（内陸）向けは更に日数がかかる。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "FMC: Demurrage and Detention",
       "u": "https://www.fmc.gov/"
      }
     ],
     "remark": "税関検査に伴う検査費用・保管料・デマレージ等は実費にて別途ご請求となります。",
     "remark_en": "Customs examination fees, storage and demurrage, if incurred, will be charged at cost."
    }
   ]
  },
  {
   "cc": "VN",
   "summary": "中古機械は製造年数の上限あり。マニフェストは入港前に電子申告",
   "items": [
    {
     "cat": "filing",
     "title": "マニフェストの事前電子申告",
     "body": "ベトナム向けの海上貨物は、船社・NVOCC がマニフェストとハウス B/L 情報を入港前に税関の電子システム（e-manifest）へ送る。航海日数 5 日未満は入港予定の 12 時間前、それ以外は 24 時間前までとされる。荷受人名・住所・品名の記載不足は修正手数料や遅延の元になる。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Decision 34/2016/QD-TTg（船舶の電子手続き）",
       "u": "https://english.luatvietnam.vn/decision-no-34-2016-qd-ttg-dated-august-23-2016-of-the-prime-minister-on-regulations-on-e-procedures-for-boats-ships-entry-exit-from-seaports-in-107899-doc1.html"
      },
      {
       "t": "Vietnam Customs news（e-manifest）",
       "u": "https://english.haiquanonline.com.vn/automated-system-for-customs-management-and-supervision-shipping-lines-need-to-fully-and-accurately-declare-information-6557.html"
      }
     ],
     "deadline": "入港予定の12時間前（航海5日未満）／24時間前（それ以外）",
     "who": "船社・NVOCC（ハウスB/L発行者）",
     "remark": "ベトナム向け貨物は入港前の電子マニフェスト申告が必要なため、荷受人情報と品名をブッキング時に正確にご提示ください。",
     "remark_en": "Vietnam requires electronic manifest filing before arrival; please provide accurate consignee details and cargo description at booking."
    },
    {
     "cat": "import",
     "title": "中古機械の輸入制限",
     "body": "中古の機械・設備は、原則として製造から 10 年以内のものしか輸入できない（Decision 18/2019、2022 年に Decision 28/2022 で改正。分野により上限が長い例外あり）。生産に直接使うことが条件で、製造年を示す書類や検査が必要になる。2026 年 1 月からはハイテク分野向けの基準（Circular 30/2025）も加わった。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "Decision 18/2019/QD-TTg",
       "u": "https://english.luatvietnam.vn/decision-no-18-2019-qd-ttg-import-of-used-machinery-equipment-and-technological-lines-172212-doc1.html"
      },
      {
       "t": "Government portal（中古機械の要件）",
       "u": "https://news.chinhphu.vn/requirements-for-imports-of-second-hand-machines-11138142.htm"
      },
      {
       "t": "PwC: Circular 30/2025/TT-BKHCN",
       "u": "https://www.pwc.com/vn/en/publications/2025/251208-circular-30-2025-bkhcn.pdf"
      }
     ],
     "who": "輸入者（荷受人）",
     "remark": "中古機械は製造年数などの輸入条件があるため、製造年・型式をご確認のうえ、輸入可否は荷受人様にてご確認ください。",
     "remark_en": "Used machinery is subject to age limits and other import conditions in Vietnam; please have the consignee confirm eligibility in advance."
    },
    {
     "cat": "import",
     "title": "スクラップは事前登録が必要",
     "body": "金属・プラスチックなどのスクラップ（再生資源）は、荷受人が輸入許可を持ち、本船到着の 2 営業日前までにスクラップ用の電子システムで申告する必要がある（2018 年 12 月から）。B/L・マニフェストにも詳しい品名が求められる。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "Maersk: Vietnam scrap B/L and manifest",
       "u": "https://www.maersk.com/news/articles/2020/03/13/revised-bill-of-lading-and-manifest-of-import-shipments-of-scrap-waste-commodities-vietnam"
      }
     ],
     "deadline": "本船到着の2営業日前まで",
     "who": "輸入者（荷受人）",
     "remark": "スクラップ類は荷受人様の輸入許可と事前申告が必要です。許可のない貨物は引取り・返送の費用が発生する場合があります。",
     "remark_en": "Scrap imports require the consignee's import licence and advance declaration; shipments without permission may incur return or disposal costs."
    },
    {
     "cat": "packing",
     "title": "木材梱包は ISPM15",
     "body": "輸入される木製パレット・木箱などは ISPM15（国際基準の熱処理・燻蒸と表示）を満たす必要がある。表示のない木材梱包は植物検疫で処理・積み戻しになることがある。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "IPPC: Viet Nam phytosanitary requirements",
       "u": "https://ippc.int/en/countries/viet-nam/reportingobligation/2012/12/principal-phytosanitary-requirements-and-prohibitions/"
      },
      {
       "t": "Circular 33/2014/TT-BNNPTNT",
       "u": "https://english.luatvietnam.vn/circular-no-33-2014-tt-bnnptnt-dated-october-20-2014-of-the-ministry-of-agriculture-and-rural-development-providing-the-order-and-procedures-for-pla-90624-doc1.html"
      }
     ],
     "who": "荷送人（梱包の手配者）",
     "remark": "木製梱包材はISPM15（熱処理等と表示）に適合したものをご使用ください。不適合の場合、現地で処理費用が発生することがあります。",
     "remark_en": "Please use ISPM 15-compliant wood packaging; non-compliant materials may incur treatment costs at destination."
    },
    {
     "cat": "other",
     "title": "税関の罰則規定が2026年に改正",
     "body": "税関の行政罰の政令が 2026 年 7 月 1 日から Decree 169/2026 に変わり、旧 Decree 128/2020 は使われなくなった。書類の提出遅れや誤りの罰金の額は新しい政令で確認すること。",
     "level": "info",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "EY: Decree 169/2026/ND-CP",
       "u": "https://www.ey.com/en_vn/technical/tax/tax-and-law-updates/key-updates-on-customs-administrative-penalties-under-decree-169-2026-nd-cp"
      }
     ],
     "deadline": "2026年7月1日施行",
     "who": "輸入者・通関業者・運送人"
    },
    {
     "cat": "other",
     "title": "テト（旧正月）の長期休み",
     "body": "旧正月（テト）の前後は工場・税関・トラックが長く止まり、直前は船腹と通関が混む。2027 年の旧正月は 2 月 6 日。公的な休みの日程は毎年政府が決めるので確認すること。",
     "level": "caution",
     "dir": "both",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Vietnam Government portal",
       "u": "https://en.baochinhphu.vn/"
      }
     ],
     "remark": "テト（旧正月）期間の前後は通関・配送が停止または遅延するため、日程に余裕をもってご手配ください。",
     "remark_en": "Customs clearance and delivery may be suspended or delayed around Tet (Lunar New Year); please allow extra time."
    },
    {
     "cat": "export",
     "title": "日本向けの特恵原産地証明",
     "body": "ベトナムから日本へ出す貨物は、日越 EPA（Form VJ）・日 ASEAN EPA（Form AJ）・CPTPP・RCEP などで関税が下がることがある。第三者証明（ベトナム商工省の発給）か自己申告かは協定ごとに違うので、輸入者（日本側）がどの協定を使うか先に決めておく。",
     "level": "caution",
     "dir": "from",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "税関 原産地規則ポータル",
       "u": "https://www.customs.go.jp/roo/"
      },
      {
       "t": "税関 RCEP 利用の手引き",
       "u": "https://www.customs.go.jp/roo/procedure/riyou_rcep.pdf"
      }
     ],
     "deadline": "輸入申告まで（原則）",
     "who": "輸出者（原産地証明の取得）・日本の輸入者",
     "remark": "EPA税率の適用には原産地証明書（Form VJ/AJ等）または原産品申告書が必要です。輸出者様に事前のご手配をお願いします。",
     "remark_en": "To apply EPA preferential rates, a certificate of origin (e.g. Form VJ/AJ) or origin declaration is required; please arrange it with the exporter in advance."
    }
   ]
  },
  {
   "cc": "ZA",
   "summary": "積込24時間前の事前通知（RCG）、中古品は許可制",
   "items": [
    {
     "cat": "filing",
     "title": "積込24時間前の事前通知",
     "body": "税関（SARS）の報告制度（RCG）で、船社は南アフリカ向けコンテナ貨物を積込の24時間前までに届け出る。混載（LCL）のハウス分は船社に渡すか、フォワーダー等が自分で届け出る。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "medium",
     "src": [
      {
       "t": "SARS: reporting of conveyances and goods",
       "u": "https://www.sars.gov.za/customs-and-excise/about-customs/reporting-of-conveyances-and-goods/"
      },
      {
       "t": "ONE: South Africa 24-hour advance manifest rule",
       "u": "https://us.one-line.com/news/south-africa-24-hour-advance-manifest-rule"
      }
     ],
     "deadline": "積込の24時間前",
     "who": "船社・NVOCC",
     "remark": "南アフリカ向け海上貨物は積込24時間前までの事前申告が必要なため、船社指定の締め切りまでに書類をご提出ください。",
     "remark_en": "Advance loading reports are required 24 hours before loading for sea cargo to South Africa; please submit documents by the carrier's cut-off."
    },
    {
     "cat": "import",
     "title": "中古品はITACの許可",
     "body": "中古品・廃棄物・スクラップはITAC（国際貿易管理委員会）の輸入許可が必要。中古車などはNRCS（強制規格規制機関）の許可書（LOA）も先に要る。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "ITAC: import control",
       "u": "https://itac.org.za/pages/services/import-control"
      },
      {
       "t": "gov.za: importing a used vehicle",
       "u": "https://www.gov.za/services/import/importing-second-hand-or-used-vehicle"
      }
     ],
     "who": "輸入者",
     "remark": "南アフリカ向け中古品はITACの輸入許可が必要です。許可取得は輸入者様にてお願いいたします。",
     "remark_en": "Used goods to South Africa require an ITAC import permit, to be obtained by the importer."
    },
    {
     "cat": "import",
     "title": "NRCS認証（電気製品等）",
     "body": "電気製品・自動車部品など強制規格の対象品はNRCSのLOA（承認書）が必要。対象は税番ごとにSARSの一覧で変わる。",
     "level": "must",
     "dir": "to",
     "mode": [
      "sea",
      "air"
     ],
     "confidence": "high",
     "src": [
      {
       "t": "SARS: prohibited and restricted imports list",
       "u": "https://www.sars.gov.za/customs-and-excise/prohibited-restricted-and-counterfeit-goods/whats-new-prohibited-and-restricted-imports-and-exports-list/"
      }
     ],
     "who": "輸入者"
    },
    {
     "cat": "port",
     "title": "ダーバン港の遅れ",
     "body": "ダーバン港は荷役の遅れ・滞船が起きやすく、到着が延びることがある。",
     "level": "caution",
     "dir": "to",
     "mode": [
      "sea"
     ],
     "confidence": "low",
     "src": [
      {
       "t": "Transnet National Ports Authority",
       "u": "https://www.transnetnationalportsauthority.net/"
      }
     ]
    }
   ]
  }
 ]
};
