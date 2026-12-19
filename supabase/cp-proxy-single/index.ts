// ※ このファイルは scripts/cp-tests/build-cp-proxy-single.mjs が自動で作った「貼り付け用の 1 枚版」です。
//    元は supabase/functions/cp-proxy/{index.ts, logic.ts, watch.ts, cp-fields.ts}。手で直さず、元を直してから作り直してください。
// ============================================================
// 🧪 サイバーポート（Cyber Port Ver.2）用 Edge Function（Supabase / Deno）— 読み取り＋取引の作成（管理者だけ）
//
// 役目：メンバーのブラウザとサイバーポートの API の間に立つ窓口。
//   ・接続情報（client_id / client_secret）とトークンはここだけが持つ（ブラウザには渡さない）
//   ・通すのは「読み取りの GET」（logic.ts の ALLOWED_GET）と、決まった書き込み 1 つ（取引の作成＝writeOpPath）だけ。
//     送信・返信・編集・削除・帳票などは呼べない
//   ・ログイン済みのチームメンバーだけが使える（workfolder と同じ確認）
//
// 呼び方（POST・JSON・Authorization: Bearer <ログイン中のアクセストークン>）
//   {action:'ping'}                              → 接続情報でトークンが取れるかだけ確かめる（API は呼ばない）
//   {action:'get', path:'/API/v2/…', query:{…}}  → 許可された読み取り API を 1 回呼ぶ
//   {action:'write', op:'trade_create', tradeName, tradeType}
//       → 取引を 1 件作る（書き込みの第 1 段。管理者だけ・同じ取引名があれば作らない・記録は cp_write_log）
//         組織 ID は CP_ORGANIZATION_ID（画面からは指定できない）。利用者トークンは書き込み用（read＋write）を別に取る。
//
// 予約実行（毎朝・毎夕の動静確認）専用の入口：ヘッダー x-cp-watch-secret に合言葉（CP_WATCH_SECRET）を付けて呼ぶ。
//   {action:'watch_run', n:5}  → 追跡中の案件を古い順・急ぐ順に n 件（最大 10）確認し、結果を表に保存する（Supabase の pg_cron から）
//   ログイン中の人向けの入口とは完全に分けてある（合言葉が無い・違うと 401。ログインでは watch_run は使えない）。
//   読み取りの GET しか呼ばない（許可リストは同じ）。保存先は docs/sql/cp-watch.sql。
//
// 認証は「2 つのトークン」（Ver.2 API利用ガイダンス Ver.1.0 P.14・16〜24）
//   ① システム用：POST <base>/Token（client_credentials）→ X-Authorization ヘッダー
//   ② 利用者用：B2C の token（grant_type=password・橋渡しユーザーのメール/パスワード）→ Authorization: Bearer ヘッダー
//
// 必要な「秘密の設定」（supabase secrets set …・リポジトリには絶対に書かない）
//   CP_CLIENT_ID / CP_CLIENT_SECRET … システム用の接続情報（管理者の「会社を管理する」＞「API接続」タブ）
//   CP_APP_ID                       … アプリケーションID（同じタブ。OpenID 認証の client_id）
//   CP_USER_EMAIL / CP_USER_PASSWORD … 橋渡し用「API接続用ユーザー」のメールアドレスとパスワード
//   CP_ALLOWED_ORIGINS … 画面を公開している URL（カンマ区切り。例：https://example.github.io。余計な引用符・空白・末尾の / は無視する）
//   CP_WATCH_SECRET … 予約実行の合言葉（24 文字以上のランダムな文字列。pg_cron 側の Vault にも同じ値を入れる）。未設定なら予約実行は無効
//   CP_ORGANIZATION_ID … 取引を作る組織の ID（書き込みを使うときだけ。未設定なら取引の作成は断る）
//   CP_OPENID_SCOPE_WRITE … 書き込み用のスコープ（通常は設定しない＝read と write）
//   CP_ENV        … sandbox にすると検証環境（省略時は本番）。接続情報は同じ環境どうしの組を使う
//   CP_BASE_URL / CP_TOKEN_URL / CP_OPENID_URL / CP_OPENID_SCOPE … 通常は設定しない（環境ごとの公式の既定値を使う）
//   ※ SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY は Supabase が自動で渡す
// 手順は docs/サイバーポート連携-セットアップ.md
// ============================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

// ======== logic.ts（判断の部分）ここから ========
// ※ 自動で作ったファイル（scripts/build-cp-fields.js）。手で直さないこと。
// サイバーポートの帳票（船積依頼書 UL040・輸入指図書 UL270）に、画面から書いてよい項目と形（説明書 v2 / 2026-12-19）。
// [形, 最大の長さ, 選択肢, 小数の桁, 項目名]
type CpFieldDef = [string, number, string[] | 0, number, string];
const CP_FIELDS: Record<string, Record<string, CpFieldDef>> = {
  si: {
    "publisher.companyName": ["string",130,0,-1,"書類発行者 › 会社名"],
    "publisher.companyNameEn": ["string",130,0,-1,"書類発行者 › 会社名を英語で表記"],
    "publisher.address.zipCode": ["string",9,0,-1,"書類発行者 › 住所 › 郵便番号"],
    "publisher.address.prefectureName": ["string",100,0,-1,"書類発行者 › 住所 › 都道府県"],
    "publisher.address.prefectureNameEn": ["string",100,0,-1,"書類発行者 › 住所 › 都道府県の名称を英語で表記"],
    "publisher.address.cityName": ["string",100,0,-1,"書類発行者 › 住所 › 市区"],
    "publisher.address.cityNameEn": ["string",100,0,-1,"書類発行者 › 住所 › 市区の名称を英語で表記"],
    "publisher.address.suburbName": ["string",100,0,-1,"書類発行者 › 住所 › 町域"],
    "publisher.address.suburbNameEn": ["string",100,0,-1,"書類発行者 › 住所 › 町域の名称を英語で表記"],
    "publisher.address.addressLine": ["string",400,0,-1,"書類発行者 › 住所 › 番地、建物など"],
    "publisher.address.addressLineEn": ["string",400,0,-1,"書類発行者 › 住所 › 番地、建物の名称を英語で表記"],
    "publisher.contactTo.phoneNumber": ["string",35,0,-1,"書類発行者 › 連絡先 › 電話番号"],
    "publisher.contactTo.faxNumber": ["string",35,0,-1,"書類発行者 › 連絡先 › FAX番号"],
    "publisher.contactTo.emailAddress": ["string",319,0,-1,"書類発行者 › 連絡先 › 代表メールアドレス"],
    "publisher.personInChargeName.name": ["string",100,0,-1,"書類発行者 › 担当者 › 氏名"],
    "publisher.personInChargeName.nameEn": ["string",100,0,-1,"書類発行者 › 担当者 › 氏名を英語で表記"],
    "publisher.publishDate": ["datetime",0,0,-1,"書類発行者 › 発行日時"],
    "shipper.code": ["string",0,0,-1,"荷送人 › 会社コード"],
    "shipper.companyName": ["string",130,0,-1,"荷送人 › 会社名"],
    "shipper.companyNameEn": ["string",175,0,-1,"荷送人 › 会社名を英語で表記"],
    "shipper.address.zipCode": ["string",9,0,-1,"荷送人 › 住所 › 郵便番号"],
    "shipper.address.prefectureName": ["string",100,0,-1,"荷送人 › 住所 › 都道府県"],
    "shipper.address.prefectureNameEn": ["string",100,0,-1,"荷送人 › 住所 › 都道府県の名称を英語で表記"],
    "shipper.address.cityName": ["string",100,0,-1,"荷送人 › 住所 › 市区"],
    "shipper.address.cityNameEn": ["string",100,0,-1,"荷送人 › 住所 › 市区の名称を英語で表記"],
    "shipper.address.suburbName": ["string",100,0,-1,"荷送人 › 住所 › 町域"],
    "shipper.address.suburbNameEn": ["string",100,0,-1,"荷送人 › 住所 › 町域の名称を英語で表記"],
    "shipper.address.addressLine": ["string",400,0,-1,"荷送人 › 住所 › 番地、建物など"],
    "shipper.address.addressLineEn": ["string",400,0,-1,"荷送人 › 住所 › 番地、建物の名称を英語で表記"],
    "shipper.contactTo.phoneNumber": ["string",35,0,-1,"荷送人 › 連絡先 › 電話番号"],
    "shipper.contactTo.faxNumber": ["string",35,0,-1,"荷送人 › 連絡先 › FAX番号"],
    "shipper.contactTo.emailAddress": ["string",319,0,-1,"荷送人 › 連絡先 › 代表メールアドレス"],
    "shipper.personInCharge.name": ["string",100,0,-1,"荷送人 › 担当者 › 氏名"],
    "shipper.personInCharge.nameEn": ["string",100,0,-1,"荷送人 › 担当者 › 氏名を英語で表記"],
    "shipper.sectionCode": ["string",0,0,-1,"荷送人 › 部門コード"],
    "shipper.sectionName": ["string",0,0,-1,"荷送人 › 部門名"],
    "shipper.corporateNo": ["string",0,0,-1,"荷送人 › 法人番号"],
    "shipper.fmcNo": ["string",0,0,-1,"荷送人 › FMC番号"],
    "shipper.referenceNo": ["string",35,0,-1,"荷送人 › 参照番号"],
    "shipper.remark": ["string",0,0,-1,"荷送人 › 荷送人についての摘要"],
    "dangerousGoodsShipper.code": ["string",0,0,-1,"危険物荷送人 › 会社コード"],
    "dangerousGoodsShipper.companyName": ["string",130,0,-1,"危険物荷送人 › 会社名"],
    "dangerousGoodsShipper.companyNameEn": ["string",130,0,-1,"危険物荷送人 › 会社名を英語で表記"],
    "dangerousGoodsShipper.address.zipCode": ["string",9,0,-1,"危険物荷送人 › 住所 › 郵便番号"],
    "dangerousGoodsShipper.address.prefectureName": ["string",100,0,-1,"危険物荷送人 › 住所 › 都道府県"],
    "dangerousGoodsShipper.address.prefectureNameEn": ["string",100,0,-1,"危険物荷送人 › 住所 › 都道府県の名称を英語で表記"],
    "dangerousGoodsShipper.address.cityName": ["string",100,0,-1,"危険物荷送人 › 住所 › 市区"],
    "dangerousGoodsShipper.address.cityNameEn": ["string",100,0,-1,"危険物荷送人 › 住所 › 市区の名称を英語で表記"],
    "dangerousGoodsShipper.address.suburbName": ["string",100,0,-1,"危険物荷送人 › 住所 › 町域"],
    "dangerousGoodsShipper.address.suburbNameEn": ["string",100,0,-1,"危険物荷送人 › 住所 › 町域の名称を英語で表記"],
    "dangerousGoodsShipper.address.addressLine": ["string",400,0,-1,"危険物荷送人 › 住所 › 番地、建物など"],
    "dangerousGoodsShipper.address.addressLineEn": ["string",400,0,-1,"危険物荷送人 › 住所 › 番地、建物の名称を英語で表記"],
    "dangerousGoodsShipper.contactTo.phoneNumber": ["string",35,0,-1,"危険物荷送人 › 連絡先 › 電話番号"],
    "dangerousGoodsShipper.contactTo.faxNumber": ["string",35,0,-1,"危険物荷送人 › 連絡先 › FAX番号"],
    "dangerousGoodsShipper.contactTo.emailAddress": ["string",319,0,-1,"危険物荷送人 › 連絡先 › 代表メールアドレス"],
    "dangerousGoodsShipper.personInCharge.name": ["string",100,0,-1,"危険物荷送人 › 担当者 › 氏名"],
    "dangerousGoodsShipper.personInCharge.nameEn": ["string",100,0,-1,"危険物荷送人 › 担当者 › 氏名を英語で表記"],
    "dangerousGoodsShipper.shipperReferenceNo": ["string",20,0,-1,"危険物荷送人 › 荷送人照合番号"],
    "dangerousGoodsShipper.freightForwarderReferenceNo": ["string",20,0,-1,"危険物荷送人 › 貨物運送業者照会番号"],
    "dangerousGoodsShipper.remark": ["string",0,0,-1,"危険物荷送人 › 危険物荷送人についての摘要"],
    "emergencyContact.companyName": ["string",130,0,-1,"緊急連絡先 › 緊急連絡先となる会社の会社名"],
    "emergencyContact.companyNameEn": ["string",130,0,-1,"緊急連絡先 › 緊急連絡先となる会社の会社名を英語で表記"],
    "emergencyContact.address.zipCode": ["string",9,0,-1,"緊急連絡先 › 住所 › 郵便番号"],
    "emergencyContact.address.prefectureName": ["string",100,0,-1,"緊急連絡先 › 住所 › 都道府県"],
    "emergencyContact.address.prefectureNameEn": ["string",100,0,-1,"緊急連絡先 › 住所 › 都道府県の名称を英語で表記"],
    "emergencyContact.address.cityName": ["string",100,0,-1,"緊急連絡先 › 住所 › 市区"],
    "emergencyContact.address.cityNameEn": ["string",100,0,-1,"緊急連絡先 › 住所 › 市区の名称を英語で表記"],
    "emergencyContact.address.suburbName": ["string",100,0,-1,"緊急連絡先 › 住所 › 町域"],
    "emergencyContact.address.suburbNameEn": ["string",100,0,-1,"緊急連絡先 › 住所 › 町域の名称を英語で表記"],
    "emergencyContact.address.addressLine": ["string",400,0,-1,"緊急連絡先 › 住所 › 番地、建物など"],
    "emergencyContact.address.addressLineEn": ["string",400,0,-1,"緊急連絡先 › 住所 › 番地、建物の名称を英語で表記"],
    "emergencyContact.personInCharge.name": ["string",100,0,-1,"緊急連絡先 › 担当者 › 氏名"],
    "emergencyContact.personInCharge.nameEn": ["string",100,0,-1,"緊急連絡先 › 担当者 › 氏名を英語で表記"],
    "emergencyContact.phoneNumber": ["string",35,0,-1,"緊急連絡先 › 電話番号"],
    "consignee.code": ["string",0,0,-1,"荷受人 › 会社コード"],
    "consignee.companyName": ["string",130,0,-1,"荷受人 › 会社名"],
    "consignee.companyNameEn": ["string",175,0,-1,"荷受人 › 会社名を英語で表記"],
    "consignee.address.zipCode": ["string",9,0,-1,"荷受人 › 住所 › 郵便番号"],
    "consignee.address.prefectureName": ["string",100,0,-1,"荷受人 › 住所 › 都道府県"],
    "consignee.address.prefectureNameEn": ["string",100,0,-1,"荷受人 › 住所 › 都道府県の名称を英語で表記"],
    "consignee.address.cityName": ["string",100,0,-1,"荷受人 › 住所 › 市区"],
    "consignee.address.cityNameEn": ["string",100,0,-1,"荷受人 › 住所 › 市区の名称を英語で表記"],
    "consignee.address.suburbName": ["string",100,0,-1,"荷受人 › 住所 › 町域"],
    "consignee.address.suburbNameEn": ["string",100,0,-1,"荷受人 › 住所 › 町域の名称を英語で表記"],
    "consignee.address.addressLine": ["string",400,0,-1,"荷受人 › 住所 › 番地、建物など"],
    "consignee.address.addressLineEn": ["string",400,0,-1,"荷受人 › 住所 › 番地、建物の名称を英語で表記"],
    "consignee.contactTo.phoneNumber": ["string",35,0,-1,"荷受人 › 連絡先 › 電話番号"],
    "consignee.contactTo.faxNumber": ["string",35,0,-1,"荷受人 › 連絡先 › FAX番号"],
    "consignee.contactTo.emailAddress": ["string",319,0,-1,"荷受人 › 連絡先 › 代表メールアドレス"],
    "consignee.personInCharge.name": ["string",100,0,-1,"荷受人 › 担当者 › 氏名"],
    "consignee.personInCharge.nameEn": ["string",100,0,-1,"荷受人 › 担当者 › 氏名を英語で表記"],
    "consignee.sectionCode": ["string",0,0,-1,"荷受人 › 部門コード"],
    "consignee.sectionName": ["string",0,0,-1,"荷受人 › 部門名"],
    "consignee.referenceNo": ["string",35,0,-1,"荷受人 › 参照番号"],
    "consignee.remark": ["string",0,0,-1,"荷受人 › 荷受人についての摘要"],
    "dangerousGoodsConsignee.companyNameEn": ["string",130,0,-1,"危険物荷受人 › 会社名を英語で表記"],
    "dangerousGoodsConsignee.address.zipCode": ["string",9,0,-1,"危険物荷受人 › 住所 › 郵便番号"],
    "dangerousGoodsConsignee.address.prefectureName": ["string",100,0,-1,"危険物荷受人 › 住所 › 都道府県"],
    "dangerousGoodsConsignee.address.prefectureNameEn": ["string",100,0,-1,"危険物荷受人 › 住所 › 都道府県の名称を英語で表記"],
    "dangerousGoodsConsignee.address.cityName": ["string",100,0,-1,"危険物荷受人 › 住所 › 市区"],
    "dangerousGoodsConsignee.address.cityNameEn": ["string",100,0,-1,"危険物荷受人 › 住所 › 市区の名称を英語で表記"],
    "dangerousGoodsConsignee.address.suburbName": ["string",100,0,-1,"危険物荷受人 › 住所 › 町域"],
    "dangerousGoodsConsignee.address.suburbNameEn": ["string",100,0,-1,"危険物荷受人 › 住所 › 町域の名称を英語で表記"],
    "dangerousGoodsConsignee.address.addressLine": ["string",400,0,-1,"危険物荷受人 › 住所 › 番地、建物など"],
    "dangerousGoodsConsignee.address.addressLineEn": ["string",400,0,-1,"危険物荷受人 › 住所 › 番地、建物の名称を英語で表記"],
    "dangerousGoodsConsignee.personInCharge.name": ["string",100,0,-1,"危険物荷受人 › 担当者 › 氏名"],
    "dangerousGoodsConsignee.personInCharge.nameEn": ["string",100,0,-1,"危険物荷受人 › 担当者 › 氏名を英語で表記"],
    "oceanCarrier.code": ["string",0,0,-1,"船社 › 会社コード"],
    "oceanCarrier.companyName": ["string",130,0,-1,"船社 › 会社名"],
    "oceanCarrier.companyNameEn": ["string",130,0,-1,"船社 › 会社名を英語で表記"],
    "oceanCarrier.address.zipCode": ["string",9,0,-1,"船社 › 住所 › 郵便番号"],
    "oceanCarrier.address.prefectureName": ["string",100,0,-1,"船社 › 住所 › 都道府県"],
    "oceanCarrier.address.prefectureNameEn": ["string",100,0,-1,"船社 › 住所 › 都道府県の名称を英語で表記"],
    "oceanCarrier.address.cityName": ["string",100,0,-1,"船社 › 住所 › 市区"],
    "oceanCarrier.address.cityNameEn": ["string",100,0,-1,"船社 › 住所 › 市区の名称を英語で表記"],
    "oceanCarrier.address.suburbName": ["string",100,0,-1,"船社 › 住所 › 町域"],
    "oceanCarrier.address.suburbNameEn": ["string",100,0,-1,"船社 › 住所 › 町域の名称を英語で表記"],
    "oceanCarrier.address.addressLine": ["string",400,0,-1,"船社 › 住所 › 番地、建物など"],
    "oceanCarrier.address.addressLineEn": ["string",400,0,-1,"船社 › 住所 › 番地、建物の名称を英語で表記"],
    "oceanCarrier.contactTo.phoneNumber": ["string",35,0,-1,"船社 › 連絡先 › 電話番号"],
    "oceanCarrier.contactTo.faxNumber": ["string",35,0,-1,"船社 › 連絡先 › FAX番号"],
    "oceanCarrier.contactTo.emailAddress": ["string",319,0,-1,"船社 › 連絡先 › 代表メールアドレス"],
    "oceanCarrier.personInCharge.name": ["string",100,0,-1,"船社 › 担当者 › 氏名"],
    "oceanCarrier.personInCharge.nameEn": ["string",100,0,-1,"船社 › 担当者 › 氏名を英語で表記"],
    "oceanCarrier.fmcNo": ["string",0,0,-1,"船社 › FMC番号"],
    "oceanCarrier.remark": ["string",0,0,-1,"船社 › 船社についての摘要"],
    "forwarder.code": ["string",0,0,-1,"海貨業者 › 会社コード"],
    "forwarder.companyName": ["string",130,0,-1,"海貨業者 › 会社名"],
    "forwarder.companyNameEn": ["string",130,0,-1,"海貨業者 › 会社名を英語で表記"],
    "forwarder.address.zipCode": ["string",9,0,-1,"海貨業者 › 住所 › 郵便番号"],
    "forwarder.address.prefectureName": ["string",100,0,-1,"海貨業者 › 住所 › 都道府県"],
    "forwarder.address.prefectureNameEn": ["string",100,0,-1,"海貨業者 › 住所 › 都道府県の名称を英語で表記"],
    "forwarder.address.cityName": ["string",100,0,-1,"海貨業者 › 住所 › 市区"],
    "forwarder.address.cityNameEn": ["string",100,0,-1,"海貨業者 › 住所 › 市区の名称を英語で表記"],
    "forwarder.address.suburbName": ["string",100,0,-1,"海貨業者 › 住所 › 町域"],
    "forwarder.address.suburbNameEn": ["string",100,0,-1,"海貨業者 › 住所 › 町域の名称を英語で表記"],
    "forwarder.address.addressLine": ["string",400,0,-1,"海貨業者 › 住所 › 番地、建物など"],
    "forwarder.address.addressLineEn": ["string",400,0,-1,"海貨業者 › 住所 › 番地、建物の名称を英語で表記"],
    "forwarder.contactTo.phoneNumber": ["string",35,0,-1,"海貨業者 › 連絡先 › 電話番号"],
    "forwarder.contactTo.faxNumber": ["string",35,0,-1,"海貨業者 › 連絡先 › FAX番号"],
    "forwarder.contactTo.emailAddress": ["string",319,0,-1,"海貨業者 › 連絡先 › 代表メールアドレス"],
    "forwarder.personInCharge.name": ["string",100,0,-1,"海貨業者 › 担当者 › 氏名"],
    "forwarder.personInCharge.nameEn": ["string",100,0,-1,"海貨業者 › 担当者 › 氏名を英語で表記"],
    "forwarder.fmcNo": ["string",0,0,-1,"海貨業者 › FMC番号"],
    "forwarder.remark": ["string",0,0,-1,"海貨業者 › 海貨業者についての摘要"],
    "nvocc.code": ["string",0,0,-1,"NVOCC › 会社コード"],
    "nvocc.companyName": ["string",130,0,-1,"NVOCC › 会社名"],
    "nvocc.companyNameEn": ["string",130,0,-1,"NVOCC › 会社名を英語で表記"],
    "nvocc.address.zipCode": ["string",9,0,-1,"NVOCC › 住所 › 郵便番号"],
    "nvocc.address.prefectureName": ["string",100,0,-1,"NVOCC › 住所 › 都道府県"],
    "nvocc.address.prefectureNameEn": ["string",100,0,-1,"NVOCC › 住所 › 都道府県の名称を英語で表記"],
    "nvocc.address.cityName": ["string",100,0,-1,"NVOCC › 住所 › 市区"],
    "nvocc.address.cityNameEn": ["string",100,0,-1,"NVOCC › 住所 › 市区の名称を英語で表記"],
    "nvocc.address.suburbName": ["string",100,0,-1,"NVOCC › 住所 › 町域"],
    "nvocc.address.suburbNameEn": ["string",100,0,-1,"NVOCC › 住所 › 町域の名称を英語で表記"],
    "nvocc.address.addressLine": ["string",400,0,-1,"NVOCC › 住所 › 番地、建物など"],
    "nvocc.address.addressLineEn": ["string",400,0,-1,"NVOCC › 住所 › 番地、建物の名称を英語で表記"],
    "nvocc.contactTo.phoneNumber": ["string",35,0,-1,"NVOCC › 連絡先 › 電話番号"],
    "nvocc.contactTo.faxNumber": ["string",35,0,-1,"NVOCC › 連絡先 › FAX番号"],
    "nvocc.contactTo.emailAddress": ["string",319,0,-1,"NVOCC › 連絡先 › 代表メールアドレス"],
    "nvocc.personInCharge.name": ["string",100,0,-1,"NVOCC › 担当者 › 氏名"],
    "nvocc.personInCharge.nameEn": ["string",100,0,-1,"NVOCC › 担当者 › 氏名を英語で表記"],
    "nvocc.fmcNo": ["string",0,0,-1,"NVOCC › FMC番号"],
    "nvocc.remark": ["string",0,0,-1,"NVOCC › NVOCCについての摘要"],
    "customsBroker.code": ["string",0,0,-1,"通関業者 › 会社コード"],
    "customsBroker.companyName": ["string",130,0,-1,"通関業者 › 会社名"],
    "customsBroker.companyNameEn": ["string",130,0,-1,"通関業者 › 会社名を英語で表記"],
    "customsBroker.address.zipCode": ["string",9,0,-1,"通関業者 › 住所 › 郵便番号"],
    "customsBroker.address.prefectureName": ["string",100,0,-1,"通関業者 › 住所 › 都道府県"],
    "customsBroker.address.prefectureNameEn": ["string",100,0,-1,"通関業者 › 住所 › 都道府県の名称を英語で表記"],
    "customsBroker.address.cityName": ["string",100,0,-1,"通関業者 › 住所 › 市区"],
    "customsBroker.address.cityNameEn": ["string",100,0,-1,"通関業者 › 住所 › 市区の名称を英語で表記"],
    "customsBroker.address.suburbName": ["string",100,0,-1,"通関業者 › 住所 › 町域"],
    "customsBroker.address.suburbNameEn": ["string",100,0,-1,"通関業者 › 住所 › 町域の名称を英語で表記"],
    "customsBroker.address.addressLine": ["string",400,0,-1,"通関業者 › 住所 › 番地、建物など"],
    "customsBroker.address.addressLineEn": ["string",400,0,-1,"通関業者 › 住所 › 番地、建物の名称を英語で表記"],
    "customsBroker.contactTo.phoneNumber": ["string",35,0,-1,"通関業者 › 連絡先 › 電話番号"],
    "customsBroker.contactTo.faxNumber": ["string",35,0,-1,"通関業者 › 連絡先 › FAX番号"],
    "customsBroker.contactTo.emailAddress": ["string",319,0,-1,"通関業者 › 連絡先 › 代表メールアドレス"],
    "customsBroker.personInCharge.name": ["string",100,0,-1,"通関業者 › 担当者 › 氏名"],
    "customsBroker.personInCharge.nameEn": ["string",100,0,-1,"通関業者 › 担当者 › 氏名を英語で表記"],
    "customsBroker.fmcNo": ["string",0,0,-1,"通関業者 › FMC番号"],
    "customsBroker.remark": ["string",0,0,-1,"通関業者 › 通関業者についての摘要"],
    "notifyParties[].code": ["string",0,0,-1,"着荷通知先 › 会社コード"],
    "notifyParties[].companyName": ["string",130,0,-1,"着荷通知先 › 会社名"],
    "notifyParties[].companyNameEn": ["string",130,0,-1,"着荷通知先 › 会社名を英語で表記"],
    "notifyParties[].address.zipCode": ["string",9,0,-1,"着荷通知先 › 住所 › 郵便番号"],
    "notifyParties[].address.prefectureName": ["string",100,0,-1,"着荷通知先 › 住所 › 都道府県"],
    "notifyParties[].address.prefectureNameEn": ["string",100,0,-1,"着荷通知先 › 住所 › 都道府県の名称を英語で表記"],
    "notifyParties[].address.cityName": ["string",100,0,-1,"着荷通知先 › 住所 › 市区"],
    "notifyParties[].address.cityNameEn": ["string",100,0,-1,"着荷通知先 › 住所 › 市区の名称を英語で表記"],
    "notifyParties[].address.suburbName": ["string",100,0,-1,"着荷通知先 › 住所 › 町域"],
    "notifyParties[].address.suburbNameEn": ["string",100,0,-1,"着荷通知先 › 住所 › 町域の名称を英語で表記"],
    "notifyParties[].address.addressLine": ["string",400,0,-1,"着荷通知先 › 住所 › 番地、建物など"],
    "notifyParties[].address.addressLineEn": ["string",400,0,-1,"着荷通知先 › 住所 › 番地、建物の名称を英語で表記"],
    "notifyParties[].contactTo.phoneNumber": ["string",35,0,-1,"着荷通知先 › 連絡先 › 電話番号"],
    "notifyParties[].contactTo.faxNumber": ["string",35,0,-1,"着荷通知先 › 連絡先 › FAX番号"],
    "notifyParties[].contactTo.emailAddress": ["string",319,0,-1,"着荷通知先 › 連絡先 › 代表メールアドレス"],
    "notifyParties[].personInCharge.name": ["string",100,0,-1,"着荷通知先 › 担当者 › 氏名"],
    "notifyParties[].personInCharge.nameEn": ["string",100,0,-1,"着荷通知先 › 担当者 › 氏名を英語で表記"],
    "notifyParties[].remark": ["string",0,0,-1,"着荷通知先 › 着荷通知先についての摘要"],
    "vessel.bookingNo": ["string",18,0,-1,"本船 › ブッキング番号"],
    "vessel.scacCode": ["string",4,0,-1,"本船 › SCAC コード"],
    "vessel.callsign": ["string",9,0,-1,"本船 › コールサイン"],
    "vessel.vesselName": ["string",0,0,-1,"本船 › 本船名"],
    "vessel.imoNo": ["string",0,0,-1,"本船 › IMO船舶識別番号"],
    "vessel.voyageNo": ["string",0,0,-1,"本船 › 航海番号"],
    "vessel.portOfLoading.countryCode": ["string",2,0,-1,"本船 › 積港 › 国コード"],
    "vessel.portOfLoading.countryName": ["string",0,0,-1,"本船 › 積港 › 国の名称"],
    "vessel.portOfLoading.portCode": ["string",5,0,-1,"本船 › 積港 › 港コード（UN/LOCODE）"],
    "vessel.portOfLoading.portName": ["string",0,0,-1,"本船 › 積港 › 港の名称"],
    "vessel.portOfLoading.berthCode": ["string",0,0,-1,"本船 › 積港 › 岸壁コード"],
    "vessel.portOfLoading.berthName": ["string",0,0,-1,"本船 › 積港 › 岸壁名"],
    "vessel.portOfLoading.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › 積港 › 入港予定日時（ETA）"],
    "vessel.portOfLoading.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › 積港 › 入港実績日時（ATA）"],
    "vessel.portOfLoading.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積港 › 出港予定日時（ETD）"],
    "vessel.portOfLoading.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積港 › 出港実績日時"],
    "vessel.portOfTranshipment.countryCode": ["string",2,0,-1,"本船 › 積替港 › 国コード"],
    "vessel.portOfTranshipment.countryName": ["string",0,0,-1,"本船 › 積替港 › 国の名称"],
    "vessel.portOfTranshipment.portCode": ["string",5,0,-1,"本船 › 積替港 › 港コード（UN/LOCODE）"],
    "vessel.portOfTranshipment.portName": ["string",0,0,-1,"本船 › 積替港 › 港の名称"],
    "vessel.portOfTranshipment.berthCode": ["string",0,0,-1,"本船 › 積替港 › 岸壁コード"],
    "vessel.portOfTranshipment.berthName": ["string",0,0,-1,"本船 › 積替港 › 岸壁名"],
    "vessel.portOfTranshipment.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替港 › 入港予定日時（ETA）"],
    "vessel.portOfTranshipment.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替港 › 入港実績日時（ATA）"],
    "vessel.portOfTranshipment.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替港 › 出港予定日時（ETD）"],
    "vessel.portOfTranshipment.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替港 › 出港実績日時"],
    "vessel.portOfDischarge.countryCode": ["string",2,0,-1,"本船 › 揚港 › 国コード"],
    "vessel.portOfDischarge.countryName": ["string",0,0,-1,"本船 › 揚港 › 国の名称"],
    "vessel.portOfDischarge.portCode": ["string",5,0,-1,"本船 › 揚港 › 港コード（UN/LOCODE）"],
    "vessel.portOfDischarge.portName": ["string",0,0,-1,"本船 › 揚港 › 港の名称"],
    "vessel.portOfDischarge.berthCode": ["string",0,0,-1,"本船 › 揚港 › 岸壁コード"],
    "vessel.portOfDischarge.berthName": ["string",0,0,-1,"本船 › 揚港 › 岸壁名"],
    "vessel.portOfDischarge.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › 揚港 › 入港予定日時（ETA）"],
    "vessel.portOfDischarge.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › 揚港 › 入港実績日時（ATA）"],
    "vessel.portOfDischarge.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › 揚港 › 出港予定日時（ETD）"],
    "vessel.portOfDischarge.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › 揚港 › 出港実績日時"],
    "vessel.preCarriageVessels[].bookingNo": ["string",18,0,-1,"本船 › プレキャリッジ本船 › ブッキング番号"],
    "vessel.preCarriageVessels[].scacCode": ["string",4,0,-1,"本船 › プレキャリッジ本船 › SCAC コード"],
    "vessel.preCarriageVessels[].callsign": ["string",9,0,-1,"本船 › プレキャリッジ本船 › コールサイン"],
    "vessel.preCarriageVessels[].vesselName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 本船名"],
    "vessel.preCarriageVessels[].imoNo": ["string",0,0,-1,"本船 › プレキャリッジ本船 › IMO船舶識別番号"],
    "vessel.preCarriageVessels[].voyageNo": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 航海番号"],
    "vessel.preCarriageVessels[].portOfLoading.countryCode": ["string",2,0,-1,"本船 › プレキャリッジ本船 › 積港 › 国コード"],
    "vessel.preCarriageVessels[].portOfLoading.countryName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 国の名称"],
    "vessel.preCarriageVessels[].portOfLoading.portCode": ["string",5,0,-1,"本船 › プレキャリッジ本船 › 積港 › 港コード（UN/LOCODE）"],
    "vessel.preCarriageVessels[].portOfLoading.portName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 港の名称"],
    "vessel.preCarriageVessels[].portOfLoading.berthCode": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 岸壁コード"],
    "vessel.preCarriageVessels[].portOfLoading.berthName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 岸壁名"],
    "vessel.preCarriageVessels[].portOfLoading.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 入港予定日時（ETA）"],
    "vessel.preCarriageVessels[].portOfLoading.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 入港実績日時（ATA）"],
    "vessel.preCarriageVessels[].portOfLoading.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 出港予定日時（ETD）"],
    "vessel.preCarriageVessels[].portOfLoading.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 出港実績日時"],
    "vessel.preCarriageVessels[].portOfTranshipment.countryCode": ["string",2,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 国コード"],
    "vessel.preCarriageVessels[].portOfTranshipment.countryName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 国の名称"],
    "vessel.preCarriageVessels[].portOfTranshipment.portCode": ["string",5,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 港コード（UN/LOCODE）"],
    "vessel.preCarriageVessels[].portOfTranshipment.portName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 港の名称"],
    "vessel.preCarriageVessels[].portOfTranshipment.berthCode": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 岸壁コード"],
    "vessel.preCarriageVessels[].portOfTranshipment.berthName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 岸壁名"],
    "vessel.preCarriageVessels[].portOfTranshipment.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 入港予定日時（ETA）"],
    "vessel.preCarriageVessels[].portOfTranshipment.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 入港実績日時（ATA）"],
    "vessel.preCarriageVessels[].portOfTranshipment.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 出港予定日時（ETD）"],
    "vessel.preCarriageVessels[].portOfTranshipment.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 出港実績日時"],
    "vessel.preCarriageVessels[].portOfDischarge.countryCode": ["string",2,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 国コード"],
    "vessel.preCarriageVessels[].portOfDischarge.countryName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 国の名称"],
    "vessel.preCarriageVessels[].portOfDischarge.portCode": ["string",5,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 港コード（UN/LOCODE）"],
    "vessel.preCarriageVessels[].portOfDischarge.portName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 港の名称"],
    "vessel.preCarriageVessels[].portOfDischarge.berthCode": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 岸壁コード"],
    "vessel.preCarriageVessels[].portOfDischarge.berthName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 岸壁名"],
    "vessel.preCarriageVessels[].portOfDischarge.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 入港予定日時（ETA）"],
    "vessel.preCarriageVessels[].portOfDischarge.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 入港実績日時（ATA）"],
    "vessel.preCarriageVessels[].portOfDischarge.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 出港予定日時（ETD）"],
    "vessel.preCarriageVessels[].portOfDischarge.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 出港実績日時"],
    "vessel.transhipVessels[].callsign": ["string",9,0,-1,"本船 › 積替の本船 › コールサイン"],
    "vessel.transhipVessels[].vesselName": ["string",0,0,-1,"本船 › 積替の本船 › 本船名"],
    "vessel.transhipVessels[].imoNo": ["string",0,0,-1,"本船 › 積替の本船 › IMO船舶識別番号"],
    "vessel.transhipVessels[].voyageNo": ["string",0,0,-1,"本船 › 積替の本船 › 航海番号"],
    "vessel.transhipVessels[].portOfLoading.countryCode": ["string",2,0,-1,"本船 › 積替の本船 › 積港 › 国コード"],
    "vessel.transhipVessels[].portOfLoading.countryName": ["string",0,0,-1,"本船 › 積替の本船 › 積港 › 国の名称"],
    "vessel.transhipVessels[].portOfLoading.portCode": ["string",5,0,-1,"本船 › 積替の本船 › 積港 › 港コード（UN/LOCODE）"],
    "vessel.transhipVessels[].portOfLoading.portName": ["string",0,0,-1,"本船 › 積替の本船 › 積港 › 港の名称"],
    "vessel.transhipVessels[].portOfLoading.berthCode": ["string",0,0,-1,"本船 › 積替の本船 › 積港 › 岸壁コード"],
    "vessel.transhipVessels[].portOfLoading.berthName": ["string",0,0,-1,"本船 › 積替の本船 › 積港 › 岸壁名"],
    "vessel.transhipVessels[].portOfLoading.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替の本船 › 積港 › 入港予定日時（ETA）"],
    "vessel.transhipVessels[].portOfLoading.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替の本船 › 積港 › 入港実績日時（ATA）"],
    "vessel.transhipVessels[].portOfLoading.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替の本船 › 積港 › 出港予定日時（ETD）"],
    "vessel.transhipVessels[].portOfLoading.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替の本船 › 積港 › 出港実績日時"],
    "vessel.transhipVessels[].portOfTranshipment.countryCode": ["string",2,0,-1,"本船 › 積替の本船 › 積替港 › 国コード"],
    "vessel.transhipVessels[].portOfTranshipment.countryName": ["string",0,0,-1,"本船 › 積替の本船 › 積替港 › 国の名称"],
    "vessel.transhipVessels[].portOfTranshipment.portCode": ["string",5,0,-1,"本船 › 積替の本船 › 積替港 › 港コード（UN/LOCODE）"],
    "vessel.transhipVessels[].portOfTranshipment.portName": ["string",0,0,-1,"本船 › 積替の本船 › 積替港 › 港の名称"],
    "vessel.transhipVessels[].portOfTranshipment.berthCode": ["string",0,0,-1,"本船 › 積替の本船 › 積替港 › 岸壁コード"],
    "vessel.transhipVessels[].portOfTranshipment.berthName": ["string",0,0,-1,"本船 › 積替の本船 › 積替港 › 岸壁名"],
    "vessel.transhipVessels[].portOfTranshipment.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替の本船 › 積替港 › 入港予定日時（ETA）"],
    "vessel.transhipVessels[].portOfTranshipment.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替の本船 › 積替港 › 入港実績日時（ATA）"],
    "vessel.transhipVessels[].portOfTranshipment.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替の本船 › 積替港 › 出港予定日時（ETD）"],
    "vessel.transhipVessels[].portOfTranshipment.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替の本船 › 積替港 › 出港実績日時"],
    "vessel.transhipVessels[].portOfDischarge.countryCode": ["string",2,0,-1,"本船 › 積替の本船 › 揚港 › 国コード"],
    "vessel.transhipVessels[].portOfDischarge.countryName": ["string",0,0,-1,"本船 › 積替の本船 › 揚港 › 国の名称"],
    "vessel.transhipVessels[].portOfDischarge.portCode": ["string",5,0,-1,"本船 › 積替の本船 › 揚港 › 港コード（UN/LOCODE）"],
    "vessel.transhipVessels[].portOfDischarge.portName": ["string",0,0,-1,"本船 › 積替の本船 › 揚港 › 港の名称"],
    "vessel.transhipVessels[].portOfDischarge.berthCode": ["string",0,0,-1,"本船 › 積替の本船 › 揚港 › 岸壁コード"],
    "vessel.transhipVessels[].portOfDischarge.berthName": ["string",0,0,-1,"本船 › 積替の本船 › 揚港 › 岸壁名"],
    "vessel.transhipVessels[].portOfDischarge.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替の本船 › 揚港 › 入港予定日時（ETA）"],
    "vessel.transhipVessels[].portOfDischarge.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替の本船 › 揚港 › 入港実績日時（ATA）"],
    "vessel.transhipVessels[].portOfDischarge.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替の本船 › 揚港 › 出港予定日時（ETD）"],
    "vessel.transhipVessels[].portOfDischarge.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替の本船 › 揚港 › 出港実績日時"],
    "cargoTransfer.cyOpenAt": ["datetime",0,0,-1,"貨物受渡 › CYオープン日時"],
    "cargoTransfer.cyCutAt": ["datetime",0,0,-1,"貨物受渡 › CYカット日"],
    "cargoTransfer.cfsCutAt": ["datetime",0,0,-1,"貨物受渡 › CFSカット日"],
    "cargoTransfer.receiptAt": ["datetime",0,0,-1,"貨物受渡 › 荷受日時"],
    "cargoTransfer.placeOfReceipt.portCode": ["string",5,0,-1,"貨物受渡 › 荷受地 › 港コード（UN/LOCODE）"],
    "cargoTransfer.placeOfReceipt.portName": ["string",0,0,-1,"貨物受渡 › 荷受地 › 港の名称"],
    "cargoTransfer.placeOfReceipt.receivingTermCode": ["string",0,0,-1,"貨物受渡 › 荷受地 › 荷受形態のコード"],
    "cargoTransfer.placeOfReceipt.receivingTermName": ["string",0,0,-1,"貨物受渡 › 荷受地 › 荷受形態の名称"],
    "cargoTransfer.placeOfDelivery.portCode": ["string",5,0,-1,"貨物受渡 › 荷渡地 › 港コード（UN/LOCODE）"],
    "cargoTransfer.placeOfDelivery.portName": ["string",0,0,-1,"貨物受渡 › 荷渡地 › 港の名称"],
    "cargoTransfer.placeOfDelivery.deliveryTermCode": ["string",0,0,-1,"貨物受渡 › 荷渡地 › 荷受形態のコード"],
    "cargoTransfer.placeOfDelivery.deliveryTermName": ["string",0,0,-1,"貨物受渡 › 荷渡地 › 荷受形態の名称"],
    "cargoTransfer.finalDestination.portCode": ["string",5,0,-1,"貨物受渡 › 最終仕向地 › 港コード（UN/LOCODE）"],
    "cargoTransfer.finalDestination.portName": ["string",0,0,-1,"貨物受渡 › 最終仕向地 › 港の名称"],
    "dangerousGoodsDelivery.contactDate": ["date",0,0,-1,"危険物搬入 › 連絡年月日"],
    "dangerousGoodsDelivery.mainContractorCompanyName": ["string",40,0,-1,"危険物搬入 › 元請店社名"],
    "dangerousGoodsDelivery.cargoHandling": ["string",9,["Loading","Unloading"],-1,"危険物搬入 › 荷役"],
    "dangerousGoodsDelivery.storageLocation.location": ["string",7,["Storage","Direct"],-1,"危険物搬入 › 蔵置 › 蔵置場所"],
    "dangerousGoodsDelivery.storageLocation.locationName": ["string",20,0,-1,"危険物搬入 › 蔵置 › 蔵置場所名"],
    "dangerousGoodsDelivery.estimatedDeliveryDate": ["date",0,0,-1,"危険物搬入 › 搬入予定日"],
    "dangerousGoodsDelivery.identificationOfTheGoods": ["string",7,["Export","Import","Coastal"],-1,"危険物搬入 › 当該貨物の識別情報"],
    "dangerousGoodsDelivery.remark": ["string",400,0,-1,"危険物搬入 › 危険物仕向地についての摘要"],
    "destinationOfDangerousGoods.locationCode": ["string",5,0,-1,"危険物仕向地 › 仕向地コード（国連LOCODE）"],
    "destinationOfDangerousGoods.locationName": ["string",30,0,-1,"危険物仕向地 › 仕向地の名称"],
    "destinationOfDangerousGoods.countryCode": ["string",2,0,-1,"危険物仕向地 › 国コード"],
    "destinationOfDangerousGoods.countryNameEn": ["string",40,0,-1,"危険物仕向地 › 仕向地国名_英語表記"],
    "destinationOfDangerousGoods.remark": ["string",0,0,-1,"危険物仕向地 › 危険物仕向地についての摘要"],
    "summaryOfGoods.hsCodeRepresentative": ["string",0,0,-1,"商品サマリ › HSコード代表"],
    "summaryOfGoods.name": ["string",350,0,-1,"商品サマリ › 商品名"],
    "summaryOfGoods.packagingCode": ["string",0,0,-1,"商品サマリ › 商品荷姿コード"],
    "summaryOfGoods.packagingName": ["string",0,0,-1,"商品サマリ › 商品荷姿名"],
    "summaryOfGoods.totalQuantity.quantity": ["number",0,0,2,"商品サマリ › 合計の数量 › ユニット数"],
    "summaryOfGoods.totalQuantity.unit": ["string",0,0,-1,"商品サマリ › 合計の数量 › 商品数単位"],
    "summaryOfGoods.totalAmount.price": ["number",0,0,2,"商品サマリ › 合計の金額 › 金額"],
    "summaryOfGoods.totalAmount.currency": ["string",3,0,-1,"商品サマリ › 合計の金額 › 通貨"],
    "summaryOfGoods.totalNetWeight.weight": ["number",0,0,3,"商品サマリ › 合計の正味重量 › 重量"],
    "summaryOfGoods.totalNetWeight.unit": ["string",0,["KGM","TNE","LBR"],-1,"商品サマリ › 合計の正味重量 › 重量の単位"],
    "summaryOfGoods.totalGrossWeight.weight": ["number",0,0,3,"商品サマリ › 合計の総重量 › 重量"],
    "summaryOfGoods.totalGrossWeight.unit": ["string",0,["KGM","TNE","LBR"],-1,"商品サマリ › 合計の総重量 › 重量の単位"],
    "summaryOfGoods.totalVolume.volume": ["number",0,0,3,"商品サマリ › 合計の容積 › 容積"],
    "summaryOfGoods.totalVolume.unit": ["string",0,["MTQ","FTQ","BFT"],-1,"商品サマリ › 合計の容積 › 体積の単位"],
    "summaryOfGoods.totalPackage.type": ["string",0,0,-1,"商品サマリ › 合計の梱包 › パッケージタイプ"],
    "summaryOfGoods.totalPackage.quantity": ["integer",0,0,-1,"商品サマリ › 合計の梱包 › パッケージ数"],
    "summaryOfGoods.individualQuickFrozen": ["boolean",0,0,-1,"商品サマリ › IQF貨物"],
    "summaryOfGoods.locationCodeForDeclaration": ["list",0,0,-1,"商品サマリ › 通関予定蔵置場コード"],
    "descriptionOfGoods[].goodsProfile.descriptionOfGoodsNo": ["string",64,0,-1,"商品明細 › 商品明細番号"],
    "descriptionOfGoods[].goodsProfile.markAndNumber": ["string",700,0,-1,"商品明細 › 荷印と荷番号"],
    "descriptionOfGoods[].goodsProfile.number": ["string",0,0,-1,"商品明細 › 商品番号"],
    "descriptionOfGoods[].goodsProfile.name": ["string",875,0,-1,"商品明細 › 商品名"],
    "descriptionOfGoods[].goodsProfile.quantity.quantity": ["number",0,0,2,"商品明細 › 数量 › ユニット数"],
    "descriptionOfGoods[].goodsProfile.quantity.unit": ["string",0,0,-1,"商品明細 › 数量 › 商品数単位"],
    "descriptionOfGoods[].goodsProfile.netWeight.weight": ["number",0,0,3,"商品明細 › 正味重量 › 重量"],
    "descriptionOfGoods[].goodsProfile.netWeight.unit": ["string",0,["KGM","TNE","LBR"],-1,"商品明細 › 正味重量 › 重量の単位"],
    "descriptionOfGoods[].goodsProfile.grossWeight.weight": ["number",0,0,3,"商品明細 › 総重量 › 重量"],
    "descriptionOfGoods[].goodsProfile.grossWeight.unit": ["string",0,["KGM","TNE","LBR"],-1,"商品明細 › 総重量 › 重量の単位"],
    "descriptionOfGoods[].goodsProfile.volume.volume": ["number",0,0,3,"商品明細 › 容積 › 容積"],
    "descriptionOfGoods[].goodsProfile.volume.unit": ["string",0,["MTQ","FTQ","BFT"],-1,"商品明細 › 容積 › 体積の単位"],
    "descriptionOfGoods[].hsCode": ["string",0,0,-1,"商品明細 › HSコード"],
    "descriptionOfGoods[].code": ["string",0,0,-1,"商品明細 › 商品コード"],
    "descriptionOfGoods[].type": ["string",0,0,-1,"商品明細 › 商品種別"],
    "descriptionOfGoods[].caseNumber": ["string",0,0,-1,"商品明細 › ケース番号"],
    "descriptionOfGoods[].serialNumber": ["string",0,0,-1,"商品明細 › 製造番号"],
    "descriptionOfGoods[].hasSeparateList": ["string",0,0,-1,"商品明細 › 別LIST有識別"],
    "descriptionOfGoods[].packagingCode": ["string",0,0,-1,"商品明細 › 商品荷姿コード"],
    "descriptionOfGoods[].packagingName": ["string",0,0,-1,"商品明細 › 商品荷姿名"],
    "descriptionOfGoods[].unitQuantity.quantity": ["number",0,0,2,"商品明細 › 数量 › ユニット数"],
    "descriptionOfGoods[].unitQuantity.unit": ["string",0,0,-1,"商品明細 › 数量 › ユニット数単位"],
    "descriptionOfGoods[].unitPrice.price": ["number",0,0,2,"商品明細 › 単価 › 金額"],
    "descriptionOfGoods[].unitPrice.currency": ["string",3,0,-1,"商品明細 › 単価 › 通貨"],
    "descriptionOfGoods[].totalPrice.price": ["number",0,0,2,"商品明細 › 金額 › 金額"],
    "descriptionOfGoods[].totalPrice.currency": ["string",3,0,-1,"商品明細 › 金額 › 通貨"],
    "descriptionOfGoods[].dimensions": ["string",0,0,-1,"商品明細 › 寸法"],
    "descriptionOfGoods[].countryOfOrigin.countryCode": ["string",2,0,-1,"商品明細 › 原産国 › 原産国コード"],
    "descriptionOfGoods[].countryOfOrigin.countryName": ["string",0,0,-1,"商品明細 › 原産国 › 原産国の名称"],
    "descriptionOfGoods[].countryOfOrigin.placeCode": ["string",3,0,-1,"商品明細 › 原産国 › 原産地コード"],
    "descriptionOfGoods[].countryOfOrigin.placeName": ["string",0,0,-1,"商品明細 › 原産国 › 原産地の名称"],
    "descriptionOfGoods[].package.type": ["string",0,0,-1,"商品明細 › 梱包 › パッケージタイプ"],
    "descriptionOfGoods[].package.quantity": ["integer",0,0,-1,"商品明細 › 梱包 › パッケージ数"],
    "descriptionOfGoods[].outerPackage.type": ["string",0,0,-1,"商品明細 › 外装 › パッケージタイプ"],
    "descriptionOfGoods[].outerPackage.quantity": ["integer",0,0,-1,"商品明細 › 外装 › パッケージ数"],
    "descriptionOfGoods[].innerPackage.type": ["string",0,0,-1,"商品明細 › 内装 › パッケージタイプ"],
    "descriptionOfGoods[].innerPackage.quantity": ["integer",0,0,-1,"商品明細 › 内装 › パッケージ数"],
    "descriptionOfGoods[].transactionConditions": ["string",0,0,-1,"商品明細 › 商品の取引条件(個別貨物毎に記載)"],
    "descriptionOfGoods[].dispatchDocuments": ["string",0,0,-1,"商品明細 › 差出書類"],
    "descriptionOfGoods[].warehouseNo": ["string",0,0,-1,"商品明細 › 倉庫番号"],
    "descriptionOfGoods[].mark": ["string",0,0,-1,"商品明細 › 記号"],
    "descriptionOfGoods[].remark": ["string",0,0,-1,"商品明細 › 商品明細についての摘要"],
    "descriptionOfDangerousGoods[].dangerousGoodsProfile.descriptionOfDangerousGoodsNo": ["string",64,0,-1,"危険物商品明細 › 危険物商品明細番号"],
    "descriptionOfDangerousGoods[].dangerousGoodsProfile.unNo": ["string",10,0,-1,"危険物商品明細 › 国連番号"],
    "descriptionOfDangerousGoods[].dangerousGoodsProfile.officialProductName": ["string",250,0,-1,"危険物商品明細 › 品名"],
    "descriptionOfDangerousGoods[].dangerousGoodsProfile.officialProductNameEn": ["string",250,0,-1,"危険物商品明細 › 品名_英語表記"],
    "descriptionOfDangerousGoods[].dangerousGoodsProfile.imoClass": ["string",3,0,-1,"危険物商品明細 › 等級（CLASS）"],
    "descriptionOfDangerousGoods[].subsidiaryHazardClass.option": ["boolean",0,0,-1,"危険物商品明細 › 副次危険性 › 対象"],
    "descriptionOfDangerousGoods[].subsidiaryHazardClass.class": ["string",15,0,-1,"危険物商品明細 › 副次危険性 › 等級"],
    "descriptionOfDangerousGoods[].packingGroup": ["string",3,["PG1","PG2","PG3","PG_"],-1,"危険物商品明細 › 容器等級（PACKING GROUP）"],
    "descriptionOfDangerousGoods[].isolationClassification.explosive": ["boolean",0,0,-1,"危険物商品明細 › 隔離 › 隔離区分"],
    "descriptionOfDangerousGoods[].isolationClassification.classification": ["string",15,0,-1,"危険物商品明細 › 隔離 › 区分"],
    "descriptionOfDangerousGoods[].flashPoint.temperature": ["number",0,0,1,"危険物商品明細 › 引火点 › 温度"],
    "descriptionOfDangerousGoods[].flashPoint.unit": ["string",0,["CEL","FAH"],-1,"危険物商品明細 › 引火点 › 温度の単位"],
    "descriptionOfDangerousGoods[].smallQuantityDangerousGoods": ["boolean",0,0,-1,"危険物商品明細 › 少量危険物"],
    "descriptionOfDangerousGoods[].marinePollutantsDisplay": ["boolean",0,0,-1,"危険物商品明細 › 海洋汚染性物質"],
    "descriptionOfDangerousGoods[].additionalDescription": ["string",200,0,-1,"危険物商品明細 › その他必要記載事項_英語表記"],
    "descriptionOfDangerousGoods[].physicalProperties": ["string",7,["Solid","Liquid","Gas","Article","Other"],-1,"危険物商品明細 › 物理的性状"],
    "descriptionOfDangerousGoods[].transportationUnit": ["string",9,["Package","OverPack","Container","Other"],-1,"危険物商品明細 › 運送単位"],
    "descriptionOfDangerousGoods[].outerPackage.quantity": ["integer",0,0,-1,"危険物商品明細 › 外装 › 容器・包装の個数"],
    "descriptionOfDangerousGoods[].outerPackage.typeName": ["string",55,0,-1,"危険物商品明細 › 外装 › 容器・包装の種類"],
    "descriptionOfDangerousGoods[].outerPackage.typeMaterial": ["string",35,0,-1,"危険物商品明細 › 外装 › 材質・特徴等"],
    "descriptionOfDangerousGoods[].outerPackage.packages": ["string",1,0,-1,"危険物商品明細 › 外装 › 容器・外装等"],
    "descriptionOfDangerousGoods[].innerPackage.quantity": ["integer",0,0,-1,"危険物商品明細 › 内装 › 容器・包装の個数"],
    "descriptionOfDangerousGoods[].innerPackage.typeName": ["string",55,0,-1,"危険物商品明細 › 内装 › 容器・包装の種類"],
    "descriptionOfDangerousGoods[].innerPackage.typeMaterial": ["string",35,0,-1,"危険物商品明細 › 内装 › 材質・特徴等"],
    "descriptionOfDangerousGoods[].innerPackage.packages": ["string",1,0,-1,"危険物商品明細 › 内装 › 容器・外装等"],
    "descriptionOfDangerousGoods[].totalGrossMass.mass": ["number",0,0,3,"危険物商品明細 › 総質量 › 自重"],
    "descriptionOfDangerousGoods[].totalGrossMass.unit": ["string",0,["KGM","LBR"],-1,"危険物商品明細 › 総質量 › 自重の単位"],
    "descriptionOfDangerousGoods[].totalNetMass.mass": ["number",0,0,3,"危険物商品明細 › 正味質量 › 自重"],
    "descriptionOfDangerousGoods[].totalNetMass.unit": ["string",0,["KGM","LBR"],-1,"危険物商品明細 › 正味質量 › 自重の単位"],
    "descriptionOfDangerousGoods[].totalMassVolume.volume": ["number",0,0,3,"危険物商品明細 › 容積 › 容積"],
    "descriptionOfDangerousGoods[].totalMassVolume.unit": ["string",0,["MTQ","FTQ","BFT"],-1,"危険物商品明細 › 容積 › 体積の単位"],
    "descriptionOfDangerousGoods[].symbolNo": ["string",700,0,-1,"危険物商品明細 › 荷印及び番号_英語表記"],
    "descriptionOfDangerousGoods[].additionalHandlingInformation": ["string",120,0,-1,"危険物商品明細 › 特記事項_英語表記"],
    "descriptionOfDangerousGoods[].remark": ["string",0,0,-1,"危険物商品明細 › 危険物明細についての摘要"],
    "containerRequestsAll.totalNumberOfContainers": ["integer",0,0,-1,"コンテナの要求（本数） › コンテナ総本数"],
    "containerRequestsAll.containerRequests[].containerRequestNo": ["string",64,0,-1,"コンテナの要求（本数） › 要求 › コンテナ要求番号"],
    "containerRequestsAll.containerRequests[].lengthCode": ["string",1,0,-1,"コンテナの要求（本数） › 要求 › コンテナサイズ（長さ）コード"],
    "containerRequestsAll.containerRequests[].lengthName": ["string",10,0,-1,"コンテナの要求（本数） › 要求 › コンテナサイズ（長さ）の名称"],
    "containerRequestsAll.containerRequests[].heightCode": ["string",1,0,-1,"コンテナの要求（本数） › 要求 › コンテナサイズ（高さ）コード"],
    "containerRequestsAll.containerRequests[].heightName": ["string",10,0,-1,"コンテナの要求（本数） › 要求 › コンテナサイズ（高さ）の名称"],
    "containerRequestsAll.containerRequests[].containerTypeCode": ["string",2,0,-1,"コンテナの要求（本数） › 要求 › コンテナタイプコード"],
    "containerRequestsAll.containerRequests[].containerTypeName": ["string",30,0,-1,"コンテナの要求（本数） › 要求 › コンテナタイプの名称"],
    "containerRequestsAll.containerRequests[].isOverSize": ["boolean",0,0,-1,"コンテナの要求（本数） › 要求 › オーバーサイズである場合はtrue"],
    "containerRequestsAll.containerRequests[].overSize.height": ["number",0,0,3,"コンテナの要求（本数） › 要求 › はみ出し（OOG） › オーバーサイズ（高さ）"],
    "containerRequestsAll.containerRequests[].overSize.left": ["number",0,0,3,"コンテナの要求（本数） › 要求 › はみ出し（OOG） › オーバーサイズ（左）"],
    "containerRequestsAll.containerRequests[].overSize.right": ["number",0,0,3,"コンテナの要求（本数） › 要求 › はみ出し（OOG） › オーバーサイズ（右）"],
    "containerRequestsAll.containerRequests[].overSize.front": ["number",0,0,3,"コンテナの要求（本数） › 要求 › はみ出し（OOG） › オーバーサイズ（前）"],
    "containerRequestsAll.containerRequests[].overSize.rear": ["number",0,0,3,"コンテナの要求（本数） › 要求 › はみ出し（OOG） › オーバーサイズ（後）"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.ventilation.ventilationDivision": ["string",5,["Close","Open"],-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 換気 › ベンチレーション区分"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.ventilation.ventilationOpeningRate": ["integer",0,0,-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 換気 › ベンチレーション開放率"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.ventilation.ventilationCMH": ["integer",0,0,-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 換気 › ベンチレーションCMH"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.numberOfProbes": ["integer",0,0,-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 温度センサー数"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.temperature.temperature": ["number",0,0,1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 設定温度 › 温度"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.temperature.unit": ["string",0,["CEL","FAH"],-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 設定温度 › 温度の単位"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.minimumAcceptableTemperature.temperature": ["number",0,0,1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 許容温度（下限） › 温度"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.minimumAcceptableTemperature.unit": ["string",0,["CEL","FAH"],-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 許容温度（下限） › 温度の単位"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.maximumAcceptableTemperature.temperature": ["number",0,0,1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 許容温度（上限） › 温度"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.maximumAcceptableTemperature.unit": ["string",0,["CEL","FAH"],-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 許容温度（上限） › 温度の単位"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.asDry": ["boolean",0,0,-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › AS DRY"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.controlledAtmosphereO2": ["integer",0,0,-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 酸素濃度"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.controlledAtmosphereCo2": ["integer",0,0,-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 二酸化炭素濃度"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.humidity": ["integer",0,0,-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 湿度"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.ethyleneFilter": ["integer",0,0,-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › エチレン フィルター 個数"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.highValueCargo": ["boolean",0,0,-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 高付加価値貨物有無"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.fishloaderService": ["boolean",0,0,-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 水産物の積載サービス利用有無"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.drainHoles": ["boolean",0,0,-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 排水口有無（Drain Holes）"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.gensetRequired": ["boolean",0,0,-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 発電機要否"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.preCooling": ["boolean",0,0,-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 予冷(Pre-Cool)"],
    "containerRequestsAll.containerRequests[].reeferContainerRequest.coldTreatment": ["boolean",0,0,-1,"コンテナの要求（本数） › 要求 › リーファーコンテナ要求 › 冷凍処理"],
    "containerRequestsAll.containerRequests[].numberOfContainers": ["integer",0,0,-1,"コンテナの要求（本数） › 要求 › コンテナ本数"],
    "containerRequestsAll.containerRequests[].pickupDate": ["datetime",0,0,-1,"コンテナの要求（本数） › 要求 › 引渡日"],
    "containerRequestsAll.containerRequests[].remark": ["string",0,0,-1,"コンテナの要求（本数） › 要求 › コンテナ要求についての摘要"],
    "containerWithSpecificationStatusReeferAndVgmsAll.totalNumberOfContainers": ["integer",0,0,-1,"コンテナ（詳細・VGM） › コンテナ総本数"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].container.containerNo": ["string",12,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ › コンテナ番号"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].container.isoContainerNo": ["string",15,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ › ISOコンテナ番号"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].container.lengthCode": ["string",1,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ › コンテナサイズ（長さ）コード"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].container.lengthName": ["string",10,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ › コンテナサイズ（長さ）の名称"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].container.heightCode": ["string",1,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ › コンテナサイズ（高さ）コード"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].container.heightName": ["string",10,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ › コンテナサイズ（高さ）の名称"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].container.containerTypeCode": ["string",2,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ › コンテナタイプコード"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].container.containerTypeName": ["string",30,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ › コンテナタイプの名称"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.owner": ["string",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › コンテナのオーナー"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.maxLoadCapacity.weight": ["number",0,0,3,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › 最大積載量 › 重量"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.maxLoadCapacity.unit": ["string",0,["KGM","TNE","LBR"],-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › 最大積載量 › 重量の単位"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.cubicCapacity.volume": ["number",0,0,3,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › 内容積 › 容積"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.cubicCapacity.unit": ["string",0,["MTQ","FTQ","BFT"],-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › 内容積 › 体積の単位"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.tareWeight.weight": ["number",0,0,3,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › 自重 › 自重"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.tareWeight.unit": ["string",0,["KGM","LBR"],-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › 自重 › 自重の単位"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.overSize.height": ["number",0,0,3,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › はみ出し（OOG） › オーバーサイズ（高さ）"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.overSize.left": ["number",0,0,3,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › はみ出し（OOG） › オーバーサイズ（左）"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.overSize.right": ["number",0,0,3,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › はみ出し（OOG） › オーバーサイズ（右）"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.overSize.front": ["number",0,0,3,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › はみ出し（OOG） › オーバーサイズ（前）"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.overSize.rear": ["number",0,0,3,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › はみ出し（OOG） › オーバーサイズ（後）"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.material": ["string",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › コンテナ材質"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.poNo": ["string",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › P/O No"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.workNo": ["string",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › Work No"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerSpecification.remark": ["string",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ仕様 › 摘要"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerStatus.containerization": ["string",3,["FCL","LCL"],-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ状態 › コンテナ輸送形態"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerStatus.fullOrEmpty": ["string",5,["FULL","EMPTY"],-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ状態 › FULL/EMPTY"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerStatus.sealNo": ["list",15,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ状態 › シール番号"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerStatus.customClearanceStatus": ["string",11,["PERMITTED","DECLARATION"],-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ状態 › 通関状況"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.ventilation.ventilationDivision": ["string",5,["Close","Open"],-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 換気 › ベンチレーション区分"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.ventilation.ventilationOpeningRate": ["integer",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 換気 › ベンチレーション開放率"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.ventilation.ventilationCMH": ["integer",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 換気 › ベンチレーションCMH"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.numberOfProbes": ["integer",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 温度センサー数"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.temperature.temperature": ["number",0,0,1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 設定温度 › 温度"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.temperature.unit": ["string",0,["CEL","FAH"],-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 設定温度 › 温度の単位"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.minimumAcceptableTemperature.temperature": ["number",0,0,1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 許容温度（下限） › 温度"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.minimumAcceptableTemperature.unit": ["string",0,["CEL","FAH"],-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 許容温度（下限） › 温度の単位"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.maximumAcceptableTemperature.temperature": ["number",0,0,1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 許容温度（上限） › 温度"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.maximumAcceptableTemperature.unit": ["string",0,["CEL","FAH"],-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 許容温度（上限） › 温度の単位"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.mgRequired": ["boolean",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 電源可否"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.mgSet": ["string",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › MGセット"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.mgSetNo": ["string",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › MGセット番号"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.ptiMode": ["string",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › PTI モード"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.ptiDate": ["date",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › プレトリップ検査日"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.asDry": ["boolean",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › AS DRY"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.controlledAtmosphereO2": ["integer",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 酸素濃度"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.controlledAtmosphereCo2": ["integer",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 二酸化炭素濃度"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.humidity": ["integer",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 湿度"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.ethyleneFilter": ["integer",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › エチレン フィルター 個数"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.highValueCargo": ["boolean",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 高付加価値貨物有無"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.fishloaderService": ["boolean",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 水産物の積載サービス利用有無"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.drainHoles": ["boolean",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 排水口有無（Drain Holes）"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.gensetRequired": ["boolean",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 発電機要否"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.preCooling": ["boolean",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 予冷(Pre-Cool)"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].reeferContainer.coldTreatment": ["boolean",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › リーファーコンテナ › 冷凍処理"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerVerifiedGrossMass.verifiedGrossMass.weight": ["number",0,0,3,"コンテナ（詳細・VGM） › コンテナ › コンテナ総重量（VGM） › VGM 重量 › 重量"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerVerifiedGrossMass.verifiedGrossMass.unit": ["string",0,["KGM","TNE","LBR"],-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ総重量（VGM） › VGM 重量 › 重量の単位"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerVerifiedGrossMass.weightConfirmationMethod": ["string",7,["Method1","Method2"],-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ総重量（VGM） › 重量確定方法"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerVerifiedGrossMass.confirmedAt": ["datetime",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ総重量（VGM） › 確定日時"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerVerifiedGrossMass.weightConfirmedLocation": ["string",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ総重量（VGM） › 重量を確定した場所"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerVerifiedGrossMass.vgmCertifiedOperator.notificationNo": ["string",20,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 届出・登録番号"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerVerifiedGrossMass.vgmCertifiedOperator.companyName": ["string",130,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 総重量（VGM）確定者の会社名"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerVerifiedGrossMass.vgmCertifiedOperator.address": ["string",0,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 総重量（VGM）確定者の住所"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerVerifiedGrossMass.vgmCertifiedOperator.contactTo.phoneNumber": ["string",35,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 連絡先 › 電話番号"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerVerifiedGrossMass.vgmCertifiedOperator.contactTo.faxNumber": ["string",35,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 連絡先 › FAX番号"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerVerifiedGrossMass.vgmCertifiedOperator.contactTo.emailAddress": ["string",319,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 連絡先 › 代表メールアドレス"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerVerifiedGrossMass.vgmCertifiedOperator.responsiblePerson.name": ["string",100,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 責任者 › 氏名"],
    "containerWithSpecificationStatusReeferAndVgmsAll.containerWithSpecificationStatusReeferAndVgms[].containerVerifiedGrossMass.vgmCertifiedOperator.responsiblePerson.nameEn": ["string",100,0,-1,"コンテナ（詳細・VGM） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 責任者 › 氏名を英語で表記"],
    "dangerousGoodsTransportUnits[].descriptionOfDangerousGoodsNo": ["string",64,0,-1,"危険物輸送ユニット › 危険物商品明細番号"],
    "dangerousGoodsTransportUnits[].container.containerNo": ["string",12,0,-1,"危険物輸送ユニット › コンテナ › コンテナ番号"],
    "dangerousGoodsTransportUnits[].container.lengthCode": ["string",1,0,-1,"危険物輸送ユニット › コンテナ › コンテナサイズ（長さ）コード"],
    "dangerousGoodsTransportUnits[].container.lengthName": ["string",10,0,-1,"危険物輸送ユニット › コンテナ › コンテナサイズ（長さ）の名称"],
    "dangerousGoodsTransportUnits[].container.heightCode": ["string",1,0,-1,"危険物輸送ユニット › コンテナ › コンテナサイズ（高さ）コード"],
    "dangerousGoodsTransportUnits[].container.heightName": ["string",10,0,-1,"危険物輸送ユニット › コンテナ › コンテナサイズ（高さ）の名称"],
    "dangerousGoodsTransportUnits[].container.containerTypeCode": ["string",2,0,-1,"危険物輸送ユニット › コンテナ › コンテナタイプコード"],
    "dangerousGoodsTransportUnits[].container.containerTypeName": ["string",30,0,-1,"危険物輸送ユニット › コンテナ › コンテナタイプの名称"],
    "dangerousGoodsTransportUnits[].container.sealNo": ["list",15,0,-1,"危険物輸送ユニット › コンテナ › シール番号"],
    "dangerousGoodsTransportUnits[].transportUnitType": ["string",12,0,-1,"危険物輸送ユニット › 輸送ユニットの種類（コンテナ以外）"],
    "dangerousGoodsTransportUnits[].transportUnitMass.mass": ["number",0,0,3,"危険物輸送ユニット › 輸送ユニットの質量 › 自重"],
    "dangerousGoodsTransportUnits[].transportUnitMass.unit": ["string",0,["KGM","LBR"],-1,"危険物輸送ユニット › 輸送ユニットの質量 › 自重の単位"],
    "dangerousGoodsTransportUnits[].totalGrossMass.mass": ["number",0,0,3,"危険物輸送ユニット › 総質量 › 自重"],
    "dangerousGoodsTransportUnits[].totalGrossMass.unit": ["string",0,["KGM","LBR"],-1,"危険物輸送ユニット › 総質量 › 自重の単位"],
    "emptyContainerPickups[].containerNo": ["string",12,0,-1,"空コンテナ搬出 › コンテナ番号"],
    "emptyContainerPickups[].pickupPlace.placeCode": ["string",0,0,-1,"空コンテナ搬出 › 搬出場所 › コンテナ搬入場所の場所コード"],
    "emptyContainerPickups[].pickupPlace.placeName": ["string",0,0,-1,"空コンテナ搬出 › 搬出場所 › コンテナ搬出入場所の名称"],
    "emptyContainerPickups[].pickupPlace.address.zipCode": ["string",9,0,-1,"空コンテナ搬出 › 搬出場所 › 住所 › 郵便番号"],
    "emptyContainerPickups[].pickupPlace.address.prefectureName": ["string",100,0,-1,"空コンテナ搬出 › 搬出場所 › 住所 › 都道府県"],
    "emptyContainerPickups[].pickupPlace.address.prefectureNameEn": ["string",100,0,-1,"空コンテナ搬出 › 搬出場所 › 住所 › 都道府県の名称を英語で表記"],
    "emptyContainerPickups[].pickupPlace.address.cityName": ["string",100,0,-1,"空コンテナ搬出 › 搬出場所 › 住所 › 市区"],
    "emptyContainerPickups[].pickupPlace.address.cityNameEn": ["string",100,0,-1,"空コンテナ搬出 › 搬出場所 › 住所 › 市区の名称を英語で表記"],
    "emptyContainerPickups[].pickupPlace.address.suburbName": ["string",100,0,-1,"空コンテナ搬出 › 搬出場所 › 住所 › 町域"],
    "emptyContainerPickups[].pickupPlace.address.suburbNameEn": ["string",100,0,-1,"空コンテナ搬出 › 搬出場所 › 住所 › 町域の名称を英語で表記"],
    "emptyContainerPickups[].pickupPlace.address.addressLine": ["string",400,0,-1,"空コンテナ搬出 › 搬出場所 › 住所 › 番地、建物など"],
    "emptyContainerPickups[].pickupPlace.address.addressLineEn": ["string",400,0,-1,"空コンテナ搬出 › 搬出場所 › 住所 › 番地、建物の名称を英語で表記"],
    "emptyContainerPickups[].phoneContactTo.phoneNumber": ["string",35,0,-1,"空コンテナ搬出 › 電話の連絡先 › 電話番号"],
    "emptyContainerPickups[].phoneContactTo.faxNumber": ["string",35,0,-1,"空コンテナ搬出 › 電話の連絡先 › FAX番号"],
    "emptyContainerPickups[].phoneContactTo.mobileNumber": ["string",35,0,-1,"空コンテナ搬出 › 電話の連絡先 › 携帯番号"],
    "emptyContainerPickups[].personInCharge.name": ["string",100,0,-1,"空コンテナ搬出 › 担当者 › 氏名"],
    "emptyContainerPickups[].personInCharge.nameEn": ["string",100,0,-1,"空コンテナ搬出 › 担当者 › 氏名を英語で表記"],
    "emptyContainerPickups[].containerPickUpNo": ["string",0,0,-1,"空コンテナ搬出 › コンテナ搬出番号"],
    "emptyContainerPickups[].pickupDate": ["datetime",0,0,-1,"空コンテナ搬出 › 引渡日"],
    "emptyContainerPickups[].pickupTerms": ["string",0,0,-1,"空コンテナ搬出 › 引渡条件"],
    "emptyContainerPickups[].scheduledAt": ["datetime",0,0,-1,"空コンテナ搬出 › コンテナ搬出予定日時"],
    "emptyContainerPickups[].actualAt": ["datetime",0,0,-1,"空コンテナ搬出 › コンテナ搬出実績日時"],
    "emptyContainerPickups[].remark": ["string",0,0,-1,"空コンテナ搬出 › コンテナ搬出についての摘要"],
    "vannings[].containerNo": ["string",12,0,-1,"バンニング › コンテナ番号"],
    "vannings[].vanningPlace.placeCode": ["string",0,0,-1,"バンニング › バンニング場所 › コンテナ搬入場所の場所コード"],
    "vannings[].vanningPlace.placeName": ["string",0,0,-1,"バンニング › バンニング場所 › コンテナ搬出入場所の名称"],
    "vannings[].vanningPlace.address.zipCode": ["string",9,0,-1,"バンニング › バンニング場所 › 住所 › 郵便番号"],
    "vannings[].vanningPlace.address.prefectureName": ["string",100,0,-1,"バンニング › バンニング場所 › 住所 › 都道府県"],
    "vannings[].vanningPlace.address.prefectureNameEn": ["string",100,0,-1,"バンニング › バンニング場所 › 住所 › 都道府県の名称を英語で表記"],
    "vannings[].vanningPlace.address.cityName": ["string",100,0,-1,"バンニング › バンニング場所 › 住所 › 市区"],
    "vannings[].vanningPlace.address.cityNameEn": ["string",100,0,-1,"バンニング › バンニング場所 › 住所 › 市区の名称を英語で表記"],
    "vannings[].vanningPlace.address.suburbName": ["string",100,0,-1,"バンニング › バンニング場所 › 住所 › 町域"],
    "vannings[].vanningPlace.address.suburbNameEn": ["string",100,0,-1,"バンニング › バンニング場所 › 住所 › 町域の名称を英語で表記"],
    "vannings[].vanningPlace.address.addressLine": ["string",400,0,-1,"バンニング › バンニング場所 › 住所 › 番地、建物など"],
    "vannings[].vanningPlace.address.addressLineEn": ["string",400,0,-1,"バンニング › バンニング場所 › 住所 › 番地、建物の名称を英語で表記"],
    "vannings[].phoneContactTo.phoneNumber": ["string",35,0,-1,"バンニング › 電話の連絡先 › 電話番号"],
    "vannings[].phoneContactTo.faxNumber": ["string",35,0,-1,"バンニング › 電話の連絡先 › FAX番号"],
    "vannings[].phoneContactTo.mobileNumber": ["string",35,0,-1,"バンニング › 電話の連絡先 › 携帯番号"],
    "vannings[].personInCharge.name": ["string",100,0,-1,"バンニング › 担当者 › 氏名"],
    "vannings[].personInCharge.nameEn": ["string",100,0,-1,"バンニング › 担当者 › 氏名を英語で表記"],
    "vannings[].containerDeliveryNo": ["string",0,0,-1,"バンニング › コンテナ搬入番号"],
    "vannings[].containerPickUpNo": ["string",0,0,-1,"バンニング › コンテナ搬出番号"],
    "vannings[].scheduledAt": ["datetime",0,0,-1,"バンニング › バンニング予定日時"],
    "vannings[].actualAt": ["datetime",0,0,-1,"バンニング › バンニング実績日時"],
    "vannings[].viaPlaces[].placeCode": ["string",0,0,-1,"バンニング › 経由場所 › 経由場所の場所コード"],
    "vannings[].viaPlaces[].placeName": ["string",0,0,-1,"バンニング › 経由場所 › 経由場所の名称"],
    "vannings[].viaPlaces[].address.zipCode": ["string",9,0,-1,"バンニング › 経由場所 › 住所 › 郵便番号"],
    "vannings[].viaPlaces[].address.prefectureName": ["string",100,0,-1,"バンニング › 経由場所 › 住所 › 都道府県"],
    "vannings[].viaPlaces[].address.prefectureNameEn": ["string",100,0,-1,"バンニング › 経由場所 › 住所 › 都道府県の名称を英語で表記"],
    "vannings[].viaPlaces[].address.cityName": ["string",100,0,-1,"バンニング › 経由場所 › 住所 › 市区"],
    "vannings[].viaPlaces[].address.cityNameEn": ["string",100,0,-1,"バンニング › 経由場所 › 住所 › 市区の名称を英語で表記"],
    "vannings[].viaPlaces[].address.suburbName": ["string",100,0,-1,"バンニング › 経由場所 › 住所 › 町域"],
    "vannings[].viaPlaces[].address.suburbNameEn": ["string",100,0,-1,"バンニング › 経由場所 › 住所 › 町域の名称を英語で表記"],
    "vannings[].viaPlaces[].address.addressLine": ["string",400,0,-1,"バンニング › 経由場所 › 住所 › 番地、建物など"],
    "vannings[].viaPlaces[].address.addressLineEn": ["string",400,0,-1,"バンニング › 経由場所 › 住所 › 番地、建物の名称を英語で表記"],
    "vannings[].viaPlaces[].viaBeforeAfter": ["string",6,["Before","After"],-1,"バンニング › 経由場所 › 経由_前後"],
    "vannings[].remark": ["string",0,0,-1,"バンニング › バンニング作業についての摘要"],
    "loadedContainerDeliveries[].containerNo": ["string",12,0,-1,"実入りコンテナ搬入 › コンテナ番号"],
    "loadedContainerDeliveries[].deliveryPlace.placeCode": ["string",0,0,-1,"実入りコンテナ搬入 › 搬入場所 › コンテナ搬入場所の場所コード"],
    "loadedContainerDeliveries[].deliveryPlace.placeName": ["string",0,0,-1,"実入りコンテナ搬入 › 搬入場所 › コンテナ搬出入場所の名称"],
    "loadedContainerDeliveries[].deliveryPlace.address.zipCode": ["string",9,0,-1,"実入りコンテナ搬入 › 搬入場所 › 住所 › 郵便番号"],
    "loadedContainerDeliveries[].deliveryPlace.address.prefectureName": ["string",100,0,-1,"実入りコンテナ搬入 › 搬入場所 › 住所 › 都道府県"],
    "loadedContainerDeliveries[].deliveryPlace.address.prefectureNameEn": ["string",100,0,-1,"実入りコンテナ搬入 › 搬入場所 › 住所 › 都道府県の名称を英語で表記"],
    "loadedContainerDeliveries[].deliveryPlace.address.cityName": ["string",100,0,-1,"実入りコンテナ搬入 › 搬入場所 › 住所 › 市区"],
    "loadedContainerDeliveries[].deliveryPlace.address.cityNameEn": ["string",100,0,-1,"実入りコンテナ搬入 › 搬入場所 › 住所 › 市区の名称を英語で表記"],
    "loadedContainerDeliveries[].deliveryPlace.address.suburbName": ["string",100,0,-1,"実入りコンテナ搬入 › 搬入場所 › 住所 › 町域"],
    "loadedContainerDeliveries[].deliveryPlace.address.suburbNameEn": ["string",100,0,-1,"実入りコンテナ搬入 › 搬入場所 › 住所 › 町域の名称を英語で表記"],
    "loadedContainerDeliveries[].deliveryPlace.address.addressLine": ["string",400,0,-1,"実入りコンテナ搬入 › 搬入場所 › 住所 › 番地、建物など"],
    "loadedContainerDeliveries[].deliveryPlace.address.addressLineEn": ["string",400,0,-1,"実入りコンテナ搬入 › 搬入場所 › 住所 › 番地、建物の名称を英語で表記"],
    "loadedContainerDeliveries[].phoneContactTo.phoneNumber": ["string",35,0,-1,"実入りコンテナ搬入 › 電話の連絡先 › 電話番号"],
    "loadedContainerDeliveries[].phoneContactTo.faxNumber": ["string",35,0,-1,"実入りコンテナ搬入 › 電話の連絡先 › FAX番号"],
    "loadedContainerDeliveries[].phoneContactTo.mobileNumber": ["string",35,0,-1,"実入りコンテナ搬入 › 電話の連絡先 › 携帯番号"],
    "loadedContainerDeliveries[].personInCharge.name": ["string",100,0,-1,"実入りコンテナ搬入 › 担当者 › 氏名"],
    "loadedContainerDeliveries[].personInCharge.nameEn": ["string",100,0,-1,"実入りコンテナ搬入 › 担当者 › 氏名を英語で表記"],
    "loadedContainerDeliveries[].containerDeliveryNo": ["string",0,0,-1,"実入りコンテナ搬入 › コンテナ搬入番号"],
    "loadedContainerDeliveries[].deliveryDate": ["datetime",0,0,-1,"実入りコンテナ搬入 › 引渡日"],
    "loadedContainerDeliveries[].deliveryTerms": ["string",0,0,-1,"実入りコンテナ搬入 › 引渡条件"],
    "loadedContainerDeliveries[].scheduledAt": ["datetime",0,0,-1,"実入りコンテナ搬入 › コンテナ搬入予定日時"],
    "loadedContainerDeliveries[].actualAt": ["datetime",0,0,-1,"実入りコンテナ搬入 › コンテナ搬入実績日時"],
    "loadedContainerDeliveries[].terminalCodeForConpas": ["string",0,0,-1,"実入りコンテナ搬入 › CONPAS用ターミナルコード"],
    "loadedContainerDeliveries[].remark": ["string",0,0,-1,"実入りコンテナ搬入 › コンテナ搬入についての摘要"],
    "invoice.invoiceNo": ["string",35,0,-1,"インボイス › インボイス番号"],
    "invoice.typeOfInvoice": ["string",0,0,-1,"インボイス › インボイス種別"],
    "invoice.dateOfIssue": ["date",0,0,-1,"インボイス › インボイス発行日"],
    "invoice.dateOfPurchaseOrder": ["date",0,0,-1,"インボイス › 注文日"],
    "invoice.orderNo": ["string",0,0,-1,"インボイス › 注文番号"],
    "billOfLadingDetail.blNo": ["string",35,0,-1,"船荷証券 › B/L番号"],
    "billOfLadingDetail.typeOfBl": ["string",0,0,-1,"船荷証券 › B/L種別"],
    "billOfLadingDetail.placeOfIssue": ["string",0,0,-1,"船荷証券 › B/L発行地"],
    "billOfLadingDetail.dateOfIssue": ["date",0,0,-1,"船荷証券 › B/L発行日"],
    "billOfLadingDetail.numberOfBl": ["integer",0,0,-1,"船荷証券 › B/L枚数"],
    "billOfLadingDetail.dateOfInsertion": ["date",0,0,-1,"船荷証券 › B/L差入日"],
    "billOfLadingDetail.payableAt": ["string",0,0,-1,"船荷証券 › B/L支払地"],
    "billOfLadingDetail.pickupBl": ["string",0,0,-1,"船荷証券 › B/L揚げ情報"],
    "billOfLadingDetail.remark": ["string",0,0,-1,"船荷証券 › B/Lについての摘要"],
    "contract.contractType": ["string",0,0,-1,"契約 › 契約形態"],
    "contract.seaFreightPaymentTerms": ["string",19,["PREPAID","COLLECT","PREPAID_AS_ARRANGED","COLLECT_AS_ARRANGED"],-1,"契約 › 海上運賃の支払条件"],
    "contract.marineInsurance": ["string",0,0,-1,"契約 › 海上保険"],
    "contract.incoterms": ["string",0,0,-1,"契約 › 貿易取引条件（インコータームズ）"],
    "contract.paymentDate": ["date",0,0,-1,"契約 › 支払日"],
    "contract.paymentMethod": ["string",0,0,-1,"契約 › 支払方法"],
    "contract.remark": ["string",0,0,-1,"契約 › 契約についての摘要"],
    "customsClearance.declarationNo": ["string",0,0,-1,"通関 › 申告等番号"],
    "customsClearance.declarationDate": ["date",0,0,-1,"通関 › 申告年月日"],
    "customsClearance.reviewCategory": ["string",0,0,-1,"通関 › 審査区分識別"],
    "customsClearance.approvalNo": ["string",0,0,-1,"通関 › 申告許可番号"],
    "customsClearance.approvalDate": ["date",0,0,-1,"通関 › 申告許可年月日"],
    "customsClearance.customsInspection": ["boolean",0,0,-1,"通関 › 税関検査有無"],
    "customsClearance.animalInspection": ["boolean",0,0,-1,"通関 › 動物検査有無"],
    "customsClearance.plantInspection": ["boolean",0,0,-1,"通関 › 植物検査有無"],
    "customsClearance.certificateOfOrigin": ["string",0,0,-1,"通関 › 原産地証明"],
    "customsClearance.metiLicenseNo": ["string",0,0,-1,"通関 › METIライセンス番号"],
    "customsClearance.declarationMethod": ["string",0,0,-1,"通関 › 申告方法"],
    "customsClearance.customsOffice": ["string",0,0,-1,"通関 › 税関"],
    "customsClearance.customsReturn": ["string",0,0,-1,"通関 › 税関後返却"],
    "customsClearance.customsReview": ["string",0,0,-1,"通関 › 税関審査"],
    "customsClearance.otherLaws": ["string",0,0,-1,"通関 › 他法令"],
    "customsClearance.guaranteeNo": ["string",0,0,-1,"通関 › 担保番号"],
    "customsClearance.destinationCode": ["string",0,0,-1,"通関 › 着地コード"],
    "customsClearance.gsp": ["boolean",0,0,-1,"通関 › 特恵"],
    "customsClearance.warehouseReceiptNo": ["string",0,0,-1,"通関 › 入庫番号"],
    "customsClearance.paymentDeadlineExtension": ["string",0,0,-1,"通関 › 納期限延長"],
    "customsClearance.shippingAndDeliveryMethod": ["string",0,0,-1,"通関 › 発送・引渡方法"],
    "customsClearance.dispatchType": ["string",0,0,-1,"通関 › 搬出形態"],
    "customsClearance.evaluation": ["string",0,0,-1,"通関 › 評価"],
    "customsClearance.storageFee": ["boolean",0,0,-1,"通関 › 保管料有無"],
    "customsClearance.dutyFree": ["boolean",0,0,-1,"通関 › 免税有無"],
    "notes[].title": ["string",128,0,-1,"備考 › 備考のタイトル"],
    "notes[].note": ["string",512,0,-1,"備考 › 帳票についての備考"],
  },
  ii: {
    "publisher.companyName": ["string",130,0,-1,"書類発行者 › 会社名"],
    "publisher.companyNameEn": ["string",130,0,-1,"書類発行者 › 会社名を英語で表記"],
    "publisher.address.zipCode": ["string",9,0,-1,"書類発行者 › 住所 › 郵便番号"],
    "publisher.address.prefectureName": ["string",100,0,-1,"書類発行者 › 住所 › 都道府県"],
    "publisher.address.prefectureNameEn": ["string",100,0,-1,"書類発行者 › 住所 › 都道府県の名称を英語で表記"],
    "publisher.address.cityName": ["string",100,0,-1,"書類発行者 › 住所 › 市区"],
    "publisher.address.cityNameEn": ["string",100,0,-1,"書類発行者 › 住所 › 市区の名称を英語で表記"],
    "publisher.address.suburbName": ["string",100,0,-1,"書類発行者 › 住所 › 町域"],
    "publisher.address.suburbNameEn": ["string",100,0,-1,"書類発行者 › 住所 › 町域の名称を英語で表記"],
    "publisher.address.addressLine": ["string",400,0,-1,"書類発行者 › 住所 › 番地、建物など"],
    "publisher.address.addressLineEn": ["string",400,0,-1,"書類発行者 › 住所 › 番地、建物の名称を英語で表記"],
    "publisher.contactTo.phoneNumber": ["string",35,0,-1,"書類発行者 › 連絡先 › 電話番号"],
    "publisher.contactTo.faxNumber": ["string",35,0,-1,"書類発行者 › 連絡先 › FAX番号"],
    "publisher.contactTo.emailAddress": ["string",319,0,-1,"書類発行者 › 連絡先 › 代表メールアドレス"],
    "publisher.personInChargeName.name": ["string",100,0,-1,"書類発行者 › 担当者 › 氏名"],
    "publisher.personInChargeName.nameEn": ["string",100,0,-1,"書類発行者 › 担当者 › 氏名を英語で表記"],
    "publisher.publishDate": ["datetime",0,0,-1,"書類発行者 › 発行日時"],
    "shipper.code": ["string",0,0,-1,"荷送人 › 会社コード"],
    "shipper.companyName": ["string",130,0,-1,"荷送人 › 会社名"],
    "shipper.companyNameEn": ["string",175,0,-1,"荷送人 › 会社名を英語で表記"],
    "shipper.address.zipCode": ["string",9,0,-1,"荷送人 › 住所 › 郵便番号"],
    "shipper.address.prefectureName": ["string",100,0,-1,"荷送人 › 住所 › 都道府県"],
    "shipper.address.prefectureNameEn": ["string",100,0,-1,"荷送人 › 住所 › 都道府県の名称を英語で表記"],
    "shipper.address.cityName": ["string",100,0,-1,"荷送人 › 住所 › 市区"],
    "shipper.address.cityNameEn": ["string",100,0,-1,"荷送人 › 住所 › 市区の名称を英語で表記"],
    "shipper.address.suburbName": ["string",100,0,-1,"荷送人 › 住所 › 町域"],
    "shipper.address.suburbNameEn": ["string",100,0,-1,"荷送人 › 住所 › 町域の名称を英語で表記"],
    "shipper.address.addressLine": ["string",400,0,-1,"荷送人 › 住所 › 番地、建物など"],
    "shipper.address.addressLineEn": ["string",400,0,-1,"荷送人 › 住所 › 番地、建物の名称を英語で表記"],
    "shipper.contactTo.phoneNumber": ["string",35,0,-1,"荷送人 › 連絡先 › 電話番号"],
    "shipper.contactTo.faxNumber": ["string",35,0,-1,"荷送人 › 連絡先 › FAX番号"],
    "shipper.contactTo.emailAddress": ["string",319,0,-1,"荷送人 › 連絡先 › 代表メールアドレス"],
    "shipper.personInCharge.name": ["string",100,0,-1,"荷送人 › 担当者 › 氏名"],
    "shipper.personInCharge.nameEn": ["string",100,0,-1,"荷送人 › 担当者 › 氏名を英語で表記"],
    "shipper.sectionCode": ["string",0,0,-1,"荷送人 › 部門コード"],
    "shipper.sectionName": ["string",0,0,-1,"荷送人 › 部門名"],
    "shipper.corporateNo": ["string",0,0,-1,"荷送人 › 法人番号"],
    "shipper.fmcNo": ["string",0,0,-1,"荷送人 › FMC番号"],
    "shipper.referenceNo": ["string",35,0,-1,"荷送人 › 参照番号"],
    "shipper.remark": ["string",0,0,-1,"荷送人 › 荷送人についての摘要"],
    "consignee.code": ["string",0,0,-1,"荷受人 › 会社コード"],
    "consignee.companyName": ["string",130,0,-1,"荷受人 › 会社名"],
    "consignee.companyNameEn": ["string",175,0,-1,"荷受人 › 会社名を英語で表記"],
    "consignee.address.zipCode": ["string",9,0,-1,"荷受人 › 住所 › 郵便番号"],
    "consignee.address.prefectureName": ["string",100,0,-1,"荷受人 › 住所 › 都道府県"],
    "consignee.address.prefectureNameEn": ["string",100,0,-1,"荷受人 › 住所 › 都道府県の名称を英語で表記"],
    "consignee.address.cityName": ["string",100,0,-1,"荷受人 › 住所 › 市区"],
    "consignee.address.cityNameEn": ["string",100,0,-1,"荷受人 › 住所 › 市区の名称を英語で表記"],
    "consignee.address.suburbName": ["string",100,0,-1,"荷受人 › 住所 › 町域"],
    "consignee.address.suburbNameEn": ["string",100,0,-1,"荷受人 › 住所 › 町域の名称を英語で表記"],
    "consignee.address.addressLine": ["string",400,0,-1,"荷受人 › 住所 › 番地、建物など"],
    "consignee.address.addressLineEn": ["string",400,0,-1,"荷受人 › 住所 › 番地、建物の名称を英語で表記"],
    "consignee.contactTo.phoneNumber": ["string",35,0,-1,"荷受人 › 連絡先 › 電話番号"],
    "consignee.contactTo.faxNumber": ["string",35,0,-1,"荷受人 › 連絡先 › FAX番号"],
    "consignee.contactTo.emailAddress": ["string",319,0,-1,"荷受人 › 連絡先 › 代表メールアドレス"],
    "consignee.personInCharge.name": ["string",100,0,-1,"荷受人 › 担当者 › 氏名"],
    "consignee.personInCharge.nameEn": ["string",100,0,-1,"荷受人 › 担当者 › 氏名を英語で表記"],
    "consignee.sectionCode": ["string",0,0,-1,"荷受人 › 部門コード"],
    "consignee.sectionName": ["string",0,0,-1,"荷受人 › 部門名"],
    "consignee.referenceNo": ["string",35,0,-1,"荷受人 › 参照番号"],
    "consignee.remark": ["string",0,0,-1,"荷受人 › 荷受人についての摘要"],
    "oceanCarrier.code": ["string",0,0,-1,"船社 › 会社コード"],
    "oceanCarrier.companyName": ["string",130,0,-1,"船社 › 会社名"],
    "oceanCarrier.companyNameEn": ["string",130,0,-1,"船社 › 会社名を英語で表記"],
    "oceanCarrier.address.zipCode": ["string",9,0,-1,"船社 › 住所 › 郵便番号"],
    "oceanCarrier.address.prefectureName": ["string",100,0,-1,"船社 › 住所 › 都道府県"],
    "oceanCarrier.address.prefectureNameEn": ["string",100,0,-1,"船社 › 住所 › 都道府県の名称を英語で表記"],
    "oceanCarrier.address.cityName": ["string",100,0,-1,"船社 › 住所 › 市区"],
    "oceanCarrier.address.cityNameEn": ["string",100,0,-1,"船社 › 住所 › 市区の名称を英語で表記"],
    "oceanCarrier.address.suburbName": ["string",100,0,-1,"船社 › 住所 › 町域"],
    "oceanCarrier.address.suburbNameEn": ["string",100,0,-1,"船社 › 住所 › 町域の名称を英語で表記"],
    "oceanCarrier.address.addressLine": ["string",400,0,-1,"船社 › 住所 › 番地、建物など"],
    "oceanCarrier.address.addressLineEn": ["string",400,0,-1,"船社 › 住所 › 番地、建物の名称を英語で表記"],
    "oceanCarrier.contactTo.phoneNumber": ["string",35,0,-1,"船社 › 連絡先 › 電話番号"],
    "oceanCarrier.contactTo.faxNumber": ["string",35,0,-1,"船社 › 連絡先 › FAX番号"],
    "oceanCarrier.contactTo.emailAddress": ["string",319,0,-1,"船社 › 連絡先 › 代表メールアドレス"],
    "oceanCarrier.personInCharge.name": ["string",100,0,-1,"船社 › 担当者 › 氏名"],
    "oceanCarrier.personInCharge.nameEn": ["string",100,0,-1,"船社 › 担当者 › 氏名を英語で表記"],
    "oceanCarrier.fmcNo": ["string",0,0,-1,"船社 › FMC番号"],
    "oceanCarrier.remark": ["string",0,0,-1,"船社 › 船社についての摘要"],
    "forwarder.code": ["string",0,0,-1,"海貨業者 › 会社コード"],
    "forwarder.companyName": ["string",130,0,-1,"海貨業者 › 会社名"],
    "forwarder.companyNameEn": ["string",130,0,-1,"海貨業者 › 会社名を英語で表記"],
    "forwarder.address.zipCode": ["string",9,0,-1,"海貨業者 › 住所 › 郵便番号"],
    "forwarder.address.prefectureName": ["string",100,0,-1,"海貨業者 › 住所 › 都道府県"],
    "forwarder.address.prefectureNameEn": ["string",100,0,-1,"海貨業者 › 住所 › 都道府県の名称を英語で表記"],
    "forwarder.address.cityName": ["string",100,0,-1,"海貨業者 › 住所 › 市区"],
    "forwarder.address.cityNameEn": ["string",100,0,-1,"海貨業者 › 住所 › 市区の名称を英語で表記"],
    "forwarder.address.suburbName": ["string",100,0,-1,"海貨業者 › 住所 › 町域"],
    "forwarder.address.suburbNameEn": ["string",100,0,-1,"海貨業者 › 住所 › 町域の名称を英語で表記"],
    "forwarder.address.addressLine": ["string",400,0,-1,"海貨業者 › 住所 › 番地、建物など"],
    "forwarder.address.addressLineEn": ["string",400,0,-1,"海貨業者 › 住所 › 番地、建物の名称を英語で表記"],
    "forwarder.contactTo.phoneNumber": ["string",35,0,-1,"海貨業者 › 連絡先 › 電話番号"],
    "forwarder.contactTo.faxNumber": ["string",35,0,-1,"海貨業者 › 連絡先 › FAX番号"],
    "forwarder.contactTo.emailAddress": ["string",319,0,-1,"海貨業者 › 連絡先 › 代表メールアドレス"],
    "forwarder.personInCharge.name": ["string",100,0,-1,"海貨業者 › 担当者 › 氏名"],
    "forwarder.personInCharge.nameEn": ["string",100,0,-1,"海貨業者 › 担当者 › 氏名を英語で表記"],
    "forwarder.fmcNo": ["string",0,0,-1,"海貨業者 › FMC番号"],
    "forwarder.remark": ["string",0,0,-1,"海貨業者 › 海貨業者についての摘要"],
    "nvocc.code": ["string",0,0,-1,"NVOCC › 会社コード"],
    "nvocc.companyName": ["string",130,0,-1,"NVOCC › 会社名"],
    "nvocc.companyNameEn": ["string",130,0,-1,"NVOCC › 会社名を英語で表記"],
    "nvocc.address.zipCode": ["string",9,0,-1,"NVOCC › 住所 › 郵便番号"],
    "nvocc.address.prefectureName": ["string",100,0,-1,"NVOCC › 住所 › 都道府県"],
    "nvocc.address.prefectureNameEn": ["string",100,0,-1,"NVOCC › 住所 › 都道府県の名称を英語で表記"],
    "nvocc.address.cityName": ["string",100,0,-1,"NVOCC › 住所 › 市区"],
    "nvocc.address.cityNameEn": ["string",100,0,-1,"NVOCC › 住所 › 市区の名称を英語で表記"],
    "nvocc.address.suburbName": ["string",100,0,-1,"NVOCC › 住所 › 町域"],
    "nvocc.address.suburbNameEn": ["string",100,0,-1,"NVOCC › 住所 › 町域の名称を英語で表記"],
    "nvocc.address.addressLine": ["string",400,0,-1,"NVOCC › 住所 › 番地、建物など"],
    "nvocc.address.addressLineEn": ["string",400,0,-1,"NVOCC › 住所 › 番地、建物の名称を英語で表記"],
    "nvocc.contactTo.phoneNumber": ["string",35,0,-1,"NVOCC › 連絡先 › 電話番号"],
    "nvocc.contactTo.faxNumber": ["string",35,0,-1,"NVOCC › 連絡先 › FAX番号"],
    "nvocc.contactTo.emailAddress": ["string",319,0,-1,"NVOCC › 連絡先 › 代表メールアドレス"],
    "nvocc.personInCharge.name": ["string",100,0,-1,"NVOCC › 担当者 › 氏名"],
    "nvocc.personInCharge.nameEn": ["string",100,0,-1,"NVOCC › 担当者 › 氏名を英語で表記"],
    "nvocc.fmcNo": ["string",0,0,-1,"NVOCC › FMC番号"],
    "nvocc.remark": ["string",0,0,-1,"NVOCC › NVOCCについての摘要"],
    "customsBroker.code": ["string",0,0,-1,"通関業者 › 会社コード"],
    "customsBroker.companyName": ["string",130,0,-1,"通関業者 › 会社名"],
    "customsBroker.companyNameEn": ["string",130,0,-1,"通関業者 › 会社名を英語で表記"],
    "customsBroker.address.zipCode": ["string",9,0,-1,"通関業者 › 住所 › 郵便番号"],
    "customsBroker.address.prefectureName": ["string",100,0,-1,"通関業者 › 住所 › 都道府県"],
    "customsBroker.address.prefectureNameEn": ["string",100,0,-1,"通関業者 › 住所 › 都道府県の名称を英語で表記"],
    "customsBroker.address.cityName": ["string",100,0,-1,"通関業者 › 住所 › 市区"],
    "customsBroker.address.cityNameEn": ["string",100,0,-1,"通関業者 › 住所 › 市区の名称を英語で表記"],
    "customsBroker.address.suburbName": ["string",100,0,-1,"通関業者 › 住所 › 町域"],
    "customsBroker.address.suburbNameEn": ["string",100,0,-1,"通関業者 › 住所 › 町域の名称を英語で表記"],
    "customsBroker.address.addressLine": ["string",400,0,-1,"通関業者 › 住所 › 番地、建物など"],
    "customsBroker.address.addressLineEn": ["string",400,0,-1,"通関業者 › 住所 › 番地、建物の名称を英語で表記"],
    "customsBroker.contactTo.phoneNumber": ["string",35,0,-1,"通関業者 › 連絡先 › 電話番号"],
    "customsBroker.contactTo.faxNumber": ["string",35,0,-1,"通関業者 › 連絡先 › FAX番号"],
    "customsBroker.contactTo.emailAddress": ["string",319,0,-1,"通関業者 › 連絡先 › 代表メールアドレス"],
    "customsBroker.personInCharge.name": ["string",100,0,-1,"通関業者 › 担当者 › 氏名"],
    "customsBroker.personInCharge.nameEn": ["string",100,0,-1,"通関業者 › 担当者 › 氏名を英語で表記"],
    "customsBroker.fmcNo": ["string",0,0,-1,"通関業者 › FMC番号"],
    "customsBroker.remark": ["string",0,0,-1,"通関業者 › 通関業者についての摘要"],
    "terminalOperator.code": ["string",0,0,-1,"ターミナルオペレーター › 会社コード"],
    "terminalOperator.companyName": ["string",130,0,-1,"ターミナルオペレーター › 会社名"],
    "terminalOperator.companyNameEn": ["string",130,0,-1,"ターミナルオペレーター › 会社名を英語で表記"],
    "terminalOperator.address.zipCode": ["string",9,0,-1,"ターミナルオペレーター › 住所 › 郵便番号"],
    "terminalOperator.address.prefectureName": ["string",100,0,-1,"ターミナルオペレーター › 住所 › 都道府県"],
    "terminalOperator.address.prefectureNameEn": ["string",100,0,-1,"ターミナルオペレーター › 住所 › 都道府県の名称を英語で表記"],
    "terminalOperator.address.cityName": ["string",100,0,-1,"ターミナルオペレーター › 住所 › 市区"],
    "terminalOperator.address.cityNameEn": ["string",100,0,-1,"ターミナルオペレーター › 住所 › 市区の名称を英語で表記"],
    "terminalOperator.address.suburbName": ["string",100,0,-1,"ターミナルオペレーター › 住所 › 町域"],
    "terminalOperator.address.suburbNameEn": ["string",100,0,-1,"ターミナルオペレーター › 住所 › 町域の名称を英語で表記"],
    "terminalOperator.address.addressLine": ["string",400,0,-1,"ターミナルオペレーター › 住所 › 番地、建物など"],
    "terminalOperator.address.addressLineEn": ["string",400,0,-1,"ターミナルオペレーター › 住所 › 番地、建物の名称を英語で表記"],
    "terminalOperator.contactTo.phoneNumber": ["string",35,0,-1,"ターミナルオペレーター › 連絡先 › 電話番号"],
    "terminalOperator.contactTo.faxNumber": ["string",35,0,-1,"ターミナルオペレーター › 連絡先 › FAX番号"],
    "terminalOperator.contactTo.emailAddress": ["string",319,0,-1,"ターミナルオペレーター › 連絡先 › 代表メールアドレス"],
    "terminalOperator.personInCharge.name": ["string",100,0,-1,"ターミナルオペレーター › 担当者 › 氏名"],
    "terminalOperator.personInCharge.nameEn": ["string",100,0,-1,"ターミナルオペレーター › 担当者 › 氏名を英語で表記"],
    "terminalOperator.remark": ["string",0,0,-1,"ターミナルオペレーター › ターミナルオペレーターについての摘要"],
    "importAgent.code": ["string",0,0,-1,"輸入代理店 › 会社コード"],
    "importAgent.companyName": ["string",130,0,-1,"輸入代理店 › 会社名"],
    "importAgent.companyNameEn": ["string",130,0,-1,"輸入代理店 › 会社名を英語で表記"],
    "importAgent.address.zipCode": ["string",9,0,-1,"輸入代理店 › 住所 › 郵便番号"],
    "importAgent.address.prefectureName": ["string",100,0,-1,"輸入代理店 › 住所 › 都道府県"],
    "importAgent.address.prefectureNameEn": ["string",100,0,-1,"輸入代理店 › 住所 › 都道府県の名称を英語で表記"],
    "importAgent.address.cityName": ["string",100,0,-1,"輸入代理店 › 住所 › 市区"],
    "importAgent.address.cityNameEn": ["string",100,0,-1,"輸入代理店 › 住所 › 市区の名称を英語で表記"],
    "importAgent.address.suburbName": ["string",100,0,-1,"輸入代理店 › 住所 › 町域"],
    "importAgent.address.suburbNameEn": ["string",100,0,-1,"輸入代理店 › 住所 › 町域の名称を英語で表記"],
    "importAgent.address.addressLine": ["string",400,0,-1,"輸入代理店 › 住所 › 番地、建物など"],
    "importAgent.address.addressLineEn": ["string",400,0,-1,"輸入代理店 › 住所 › 番地、建物の名称を英語で表記"],
    "importAgent.contactTo.phoneNumber": ["string",35,0,-1,"輸入代理店 › 連絡先 › 電話番号"],
    "importAgent.contactTo.faxNumber": ["string",35,0,-1,"輸入代理店 › 連絡先 › FAX番号"],
    "importAgent.contactTo.emailAddress": ["string",319,0,-1,"輸入代理店 › 連絡先 › 代表メールアドレス"],
    "importAgent.personInCharge.name": ["string",100,0,-1,"輸入代理店 › 担当者 › 氏名"],
    "importAgent.personInCharge.nameEn": ["string",100,0,-1,"輸入代理店 › 担当者 › 氏名を英語で表記"],
    "importAgent.remark": ["string",0,0,-1,"輸入代理店 › 輸入代理店についての摘要"],
    "notifyParties[].code": ["string",0,0,-1,"着荷通知先 › 会社コード"],
    "notifyParties[].companyName": ["string",130,0,-1,"着荷通知先 › 会社名"],
    "notifyParties[].companyNameEn": ["string",130,0,-1,"着荷通知先 › 会社名を英語で表記"],
    "notifyParties[].address.zipCode": ["string",9,0,-1,"着荷通知先 › 住所 › 郵便番号"],
    "notifyParties[].address.prefectureName": ["string",100,0,-1,"着荷通知先 › 住所 › 都道府県"],
    "notifyParties[].address.prefectureNameEn": ["string",100,0,-1,"着荷通知先 › 住所 › 都道府県の名称を英語で表記"],
    "notifyParties[].address.cityName": ["string",100,0,-1,"着荷通知先 › 住所 › 市区"],
    "notifyParties[].address.cityNameEn": ["string",100,0,-1,"着荷通知先 › 住所 › 市区の名称を英語で表記"],
    "notifyParties[].address.suburbName": ["string",100,0,-1,"着荷通知先 › 住所 › 町域"],
    "notifyParties[].address.suburbNameEn": ["string",100,0,-1,"着荷通知先 › 住所 › 町域の名称を英語で表記"],
    "notifyParties[].address.addressLine": ["string",400,0,-1,"着荷通知先 › 住所 › 番地、建物など"],
    "notifyParties[].address.addressLineEn": ["string",400,0,-1,"着荷通知先 › 住所 › 番地、建物の名称を英語で表記"],
    "notifyParties[].contactTo.phoneNumber": ["string",35,0,-1,"着荷通知先 › 連絡先 › 電話番号"],
    "notifyParties[].contactTo.faxNumber": ["string",35,0,-1,"着荷通知先 › 連絡先 › FAX番号"],
    "notifyParties[].contactTo.emailAddress": ["string",319,0,-1,"着荷通知先 › 連絡先 › 代表メールアドレス"],
    "notifyParties[].personInCharge.name": ["string",100,0,-1,"着荷通知先 › 担当者 › 氏名"],
    "notifyParties[].personInCharge.nameEn": ["string",100,0,-1,"着荷通知先 › 担当者 › 氏名を英語で表記"],
    "notifyParties[].remark": ["string",0,0,-1,"着荷通知先 › 着荷通知先についての摘要"],
    "vessel.bookingNo": ["string",18,0,-1,"本船 › ブッキング番号"],
    "vessel.scacCode": ["string",4,0,-1,"本船 › SCAC コード"],
    "vessel.callsign": ["string",9,0,-1,"本船 › コールサイン"],
    "vessel.vesselName": ["string",0,0,-1,"本船 › 本船名"],
    "vessel.imoNo": ["string",0,0,-1,"本船 › IMO船舶識別番号"],
    "vessel.voyageNo": ["string",0,0,-1,"本船 › 航海番号"],
    "vessel.portOfLoading.countryCode": ["string",2,0,-1,"本船 › 積港 › 国コード"],
    "vessel.portOfLoading.countryName": ["string",0,0,-1,"本船 › 積港 › 国の名称"],
    "vessel.portOfLoading.portCode": ["string",5,0,-1,"本船 › 積港 › 港コード（UN/LOCODE）"],
    "vessel.portOfLoading.portName": ["string",0,0,-1,"本船 › 積港 › 港の名称"],
    "vessel.portOfLoading.berthCode": ["string",0,0,-1,"本船 › 積港 › 岸壁コード"],
    "vessel.portOfLoading.berthName": ["string",0,0,-1,"本船 › 積港 › 岸壁名"],
    "vessel.portOfLoading.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › 積港 › 入港予定日時（ETA）"],
    "vessel.portOfLoading.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › 積港 › 入港実績日時（ATA）"],
    "vessel.portOfLoading.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積港 › 出港予定日時（ETD）"],
    "vessel.portOfLoading.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積港 › 出港実績日時"],
    "vessel.portOfTranshipment.countryCode": ["string",2,0,-1,"本船 › 積替港 › 国コード"],
    "vessel.portOfTranshipment.countryName": ["string",0,0,-1,"本船 › 積替港 › 国の名称"],
    "vessel.portOfTranshipment.portCode": ["string",5,0,-1,"本船 › 積替港 › 港コード（UN/LOCODE）"],
    "vessel.portOfTranshipment.portName": ["string",0,0,-1,"本船 › 積替港 › 港の名称"],
    "vessel.portOfTranshipment.berthCode": ["string",0,0,-1,"本船 › 積替港 › 岸壁コード"],
    "vessel.portOfTranshipment.berthName": ["string",0,0,-1,"本船 › 積替港 › 岸壁名"],
    "vessel.portOfTranshipment.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替港 › 入港予定日時（ETA）"],
    "vessel.portOfTranshipment.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替港 › 入港実績日時（ATA）"],
    "vessel.portOfTranshipment.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替港 › 出港予定日時（ETD）"],
    "vessel.portOfTranshipment.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替港 › 出港実績日時"],
    "vessel.portOfDischarge.countryCode": ["string",2,0,-1,"本船 › 揚港 › 国コード"],
    "vessel.portOfDischarge.countryName": ["string",0,0,-1,"本船 › 揚港 › 国の名称"],
    "vessel.portOfDischarge.portCode": ["string",5,0,-1,"本船 › 揚港 › 港コード（UN/LOCODE）"],
    "vessel.portOfDischarge.portName": ["string",0,0,-1,"本船 › 揚港 › 港の名称"],
    "vessel.portOfDischarge.berthCode": ["string",0,0,-1,"本船 › 揚港 › 岸壁コード"],
    "vessel.portOfDischarge.berthName": ["string",0,0,-1,"本船 › 揚港 › 岸壁名"],
    "vessel.portOfDischarge.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › 揚港 › 入港予定日時（ETA）"],
    "vessel.portOfDischarge.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › 揚港 › 入港実績日時（ATA）"],
    "vessel.portOfDischarge.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › 揚港 › 出港予定日時（ETD）"],
    "vessel.portOfDischarge.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › 揚港 › 出港実績日時"],
    "vessel.preCarriageVessels[].bookingNo": ["string",18,0,-1,"本船 › プレキャリッジ本船 › ブッキング番号"],
    "vessel.preCarriageVessels[].scacCode": ["string",4,0,-1,"本船 › プレキャリッジ本船 › SCAC コード"],
    "vessel.preCarriageVessels[].callsign": ["string",9,0,-1,"本船 › プレキャリッジ本船 › コールサイン"],
    "vessel.preCarriageVessels[].vesselName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 本船名"],
    "vessel.preCarriageVessels[].imoNo": ["string",0,0,-1,"本船 › プレキャリッジ本船 › IMO船舶識別番号"],
    "vessel.preCarriageVessels[].voyageNo": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 航海番号"],
    "vessel.preCarriageVessels[].portOfLoading.countryCode": ["string",2,0,-1,"本船 › プレキャリッジ本船 › 積港 › 国コード"],
    "vessel.preCarriageVessels[].portOfLoading.countryName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 国の名称"],
    "vessel.preCarriageVessels[].portOfLoading.portCode": ["string",5,0,-1,"本船 › プレキャリッジ本船 › 積港 › 港コード（UN/LOCODE）"],
    "vessel.preCarriageVessels[].portOfLoading.portName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 港の名称"],
    "vessel.preCarriageVessels[].portOfLoading.berthCode": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 岸壁コード"],
    "vessel.preCarriageVessels[].portOfLoading.berthName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 岸壁名"],
    "vessel.preCarriageVessels[].portOfLoading.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 入港予定日時（ETA）"],
    "vessel.preCarriageVessels[].portOfLoading.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 入港実績日時（ATA）"],
    "vessel.preCarriageVessels[].portOfLoading.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 出港予定日時（ETD）"],
    "vessel.preCarriageVessels[].portOfLoading.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積港 › 出港実績日時"],
    "vessel.preCarriageVessels[].portOfTranshipment.countryCode": ["string",2,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 国コード"],
    "vessel.preCarriageVessels[].portOfTranshipment.countryName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 国の名称"],
    "vessel.preCarriageVessels[].portOfTranshipment.portCode": ["string",5,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 港コード（UN/LOCODE）"],
    "vessel.preCarriageVessels[].portOfTranshipment.portName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 港の名称"],
    "vessel.preCarriageVessels[].portOfTranshipment.berthCode": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 岸壁コード"],
    "vessel.preCarriageVessels[].portOfTranshipment.berthName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 岸壁名"],
    "vessel.preCarriageVessels[].portOfTranshipment.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 入港予定日時（ETA）"],
    "vessel.preCarriageVessels[].portOfTranshipment.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 入港実績日時（ATA）"],
    "vessel.preCarriageVessels[].portOfTranshipment.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 出港予定日時（ETD）"],
    "vessel.preCarriageVessels[].portOfTranshipment.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 積替港 › 出港実績日時"],
    "vessel.preCarriageVessels[].portOfDischarge.countryCode": ["string",2,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 国コード"],
    "vessel.preCarriageVessels[].portOfDischarge.countryName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 国の名称"],
    "vessel.preCarriageVessels[].portOfDischarge.portCode": ["string",5,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 港コード（UN/LOCODE）"],
    "vessel.preCarriageVessels[].portOfDischarge.portName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 港の名称"],
    "vessel.preCarriageVessels[].portOfDischarge.berthCode": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 岸壁コード"],
    "vessel.preCarriageVessels[].portOfDischarge.berthName": ["string",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 岸壁名"],
    "vessel.preCarriageVessels[].portOfDischarge.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 入港予定日時（ETA）"],
    "vessel.preCarriageVessels[].portOfDischarge.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 入港実績日時（ATA）"],
    "vessel.preCarriageVessels[].portOfDischarge.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 出港予定日時（ETD）"],
    "vessel.preCarriageVessels[].portOfDischarge.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › プレキャリッジ本船 › 揚港 › 出港実績日時"],
    "vessel.transhipVessels[].callsign": ["string",9,0,-1,"本船 › 積替の本船 › コールサイン"],
    "vessel.transhipVessels[].vesselName": ["string",0,0,-1,"本船 › 積替の本船 › 本船名"],
    "vessel.transhipVessels[].imoNo": ["string",0,0,-1,"本船 › 積替の本船 › IMO船舶識別番号"],
    "vessel.transhipVessels[].voyageNo": ["string",0,0,-1,"本船 › 積替の本船 › 航海番号"],
    "vessel.transhipVessels[].portOfLoading.countryCode": ["string",2,0,-1,"本船 › 積替の本船 › 積港 › 国コード"],
    "vessel.transhipVessels[].portOfLoading.countryName": ["string",0,0,-1,"本船 › 積替の本船 › 積港 › 国の名称"],
    "vessel.transhipVessels[].portOfLoading.portCode": ["string",5,0,-1,"本船 › 積替の本船 › 積港 › 港コード（UN/LOCODE）"],
    "vessel.transhipVessels[].portOfLoading.portName": ["string",0,0,-1,"本船 › 積替の本船 › 積港 › 港の名称"],
    "vessel.transhipVessels[].portOfLoading.berthCode": ["string",0,0,-1,"本船 › 積替の本船 › 積港 › 岸壁コード"],
    "vessel.transhipVessels[].portOfLoading.berthName": ["string",0,0,-1,"本船 › 積替の本船 › 積港 › 岸壁名"],
    "vessel.transhipVessels[].portOfLoading.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替の本船 › 積港 › 入港予定日時（ETA）"],
    "vessel.transhipVessels[].portOfLoading.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替の本船 › 積港 › 入港実績日時（ATA）"],
    "vessel.transhipVessels[].portOfLoading.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替の本船 › 積港 › 出港予定日時（ETD）"],
    "vessel.transhipVessels[].portOfLoading.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替の本船 › 積港 › 出港実績日時"],
    "vessel.transhipVessels[].portOfTranshipment.countryCode": ["string",2,0,-1,"本船 › 積替の本船 › 積替港 › 国コード"],
    "vessel.transhipVessels[].portOfTranshipment.countryName": ["string",0,0,-1,"本船 › 積替の本船 › 積替港 › 国の名称"],
    "vessel.transhipVessels[].portOfTranshipment.portCode": ["string",5,0,-1,"本船 › 積替の本船 › 積替港 › 港コード（UN/LOCODE）"],
    "vessel.transhipVessels[].portOfTranshipment.portName": ["string",0,0,-1,"本船 › 積替の本船 › 積替港 › 港の名称"],
    "vessel.transhipVessels[].portOfTranshipment.berthCode": ["string",0,0,-1,"本船 › 積替の本船 › 積替港 › 岸壁コード"],
    "vessel.transhipVessels[].portOfTranshipment.berthName": ["string",0,0,-1,"本船 › 積替の本船 › 積替港 › 岸壁名"],
    "vessel.transhipVessels[].portOfTranshipment.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替の本船 › 積替港 › 入港予定日時（ETA）"],
    "vessel.transhipVessels[].portOfTranshipment.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替の本船 › 積替港 › 入港実績日時（ATA）"],
    "vessel.transhipVessels[].portOfTranshipment.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替の本船 › 積替港 › 出港予定日時（ETD）"],
    "vessel.transhipVessels[].portOfTranshipment.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替の本船 › 積替港 › 出港実績日時"],
    "vessel.transhipVessels[].portOfDischarge.countryCode": ["string",2,0,-1,"本船 › 積替の本船 › 揚港 › 国コード"],
    "vessel.transhipVessels[].portOfDischarge.countryName": ["string",0,0,-1,"本船 › 積替の本船 › 揚港 › 国の名称"],
    "vessel.transhipVessels[].portOfDischarge.portCode": ["string",5,0,-1,"本船 › 積替の本船 › 揚港 › 港コード（UN/LOCODE）"],
    "vessel.transhipVessels[].portOfDischarge.portName": ["string",0,0,-1,"本船 › 積替の本船 › 揚港 › 港の名称"],
    "vessel.transhipVessels[].portOfDischarge.berthCode": ["string",0,0,-1,"本船 › 積替の本船 › 揚港 › 岸壁コード"],
    "vessel.transhipVessels[].portOfDischarge.berthName": ["string",0,0,-1,"本船 › 積替の本船 › 揚港 › 岸壁名"],
    "vessel.transhipVessels[].portOfDischarge.estimatedTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替の本船 › 揚港 › 入港予定日時（ETA）"],
    "vessel.transhipVessels[].portOfDischarge.actualTimeOfArrival": ["datetime",0,0,-1,"本船 › 積替の本船 › 揚港 › 入港実績日時（ATA）"],
    "vessel.transhipVessels[].portOfDischarge.estimatedTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替の本船 › 揚港 › 出港予定日時（ETD）"],
    "vessel.transhipVessels[].portOfDischarge.actualTimeOfDeparture": ["datetime",0,0,-1,"本船 › 積替の本船 › 揚港 › 出港実績日時"],
    "cargoTransfer.cyOpenAt": ["datetime",0,0,-1,"貨物受渡 › CYオープン日時"],
    "cargoTransfer.cyCutAt": ["datetime",0,0,-1,"貨物受渡 › CYカット日"],
    "cargoTransfer.cfsCutAt": ["datetime",0,0,-1,"貨物受渡 › CFSカット日"],
    "cargoTransfer.receiptAt": ["datetime",0,0,-1,"貨物受渡 › 荷受日時"],
    "cargoTransfer.placeOfReceipt.portCode": ["string",5,0,-1,"貨物受渡 › 荷受地 › 港コード（UN/LOCODE）"],
    "cargoTransfer.placeOfReceipt.portName": ["string",0,0,-1,"貨物受渡 › 荷受地 › 港の名称"],
    "cargoTransfer.placeOfReceipt.receivingTermCode": ["string",0,0,-1,"貨物受渡 › 荷受地 › 荷受形態のコード"],
    "cargoTransfer.placeOfReceipt.receivingTermName": ["string",0,0,-1,"貨物受渡 › 荷受地 › 荷受形態の名称"],
    "cargoTransfer.placeOfDelivery.portCode": ["string",5,0,-1,"貨物受渡 › 荷渡地 › 港コード（UN/LOCODE）"],
    "cargoTransfer.placeOfDelivery.portName": ["string",0,0,-1,"貨物受渡 › 荷渡地 › 港の名称"],
    "cargoTransfer.placeOfDelivery.deliveryTermCode": ["string",0,0,-1,"貨物受渡 › 荷渡地 › 荷受形態のコード"],
    "cargoTransfer.placeOfDelivery.deliveryTermName": ["string",0,0,-1,"貨物受渡 › 荷渡地 › 荷受形態の名称"],
    "cargoTransfer.finalDestination.portCode": ["string",5,0,-1,"貨物受渡 › 最終仕向地 › 港コード（UN/LOCODE）"],
    "cargoTransfer.finalDestination.portName": ["string",0,0,-1,"貨物受渡 › 最終仕向地 › 港の名称"],
    "summaryOfGoods.hsCodeRepresentative": ["string",0,0,-1,"商品サマリ › HSコード代表"],
    "summaryOfGoods.name": ["string",350,0,-1,"商品サマリ › 商品名"],
    "summaryOfGoods.packagingCode": ["string",0,0,-1,"商品サマリ › 商品荷姿コード"],
    "summaryOfGoods.packagingName": ["string",0,0,-1,"商品サマリ › 商品荷姿名"],
    "summaryOfGoods.totalQuantity.quantity": ["number",0,0,2,"商品サマリ › 合計の数量 › ユニット数"],
    "summaryOfGoods.totalQuantity.unit": ["string",0,0,-1,"商品サマリ › 合計の数量 › 商品数単位"],
    "summaryOfGoods.totalAmount.price": ["number",0,0,2,"商品サマリ › 合計の金額 › 金額"],
    "summaryOfGoods.totalAmount.currency": ["string",3,0,-1,"商品サマリ › 合計の金額 › 通貨"],
    "summaryOfGoods.totalNetWeight.weight": ["number",0,0,3,"商品サマリ › 合計の正味重量 › 重量"],
    "summaryOfGoods.totalNetWeight.unit": ["string",0,["KGM","TNE","LBR"],-1,"商品サマリ › 合計の正味重量 › 重量の単位"],
    "summaryOfGoods.totalGrossWeight.weight": ["number",0,0,3,"商品サマリ › 合計の総重量 › 重量"],
    "summaryOfGoods.totalGrossWeight.unit": ["string",0,["KGM","TNE","LBR"],-1,"商品サマリ › 合計の総重量 › 重量の単位"],
    "summaryOfGoods.totalVolume.volume": ["number",0,0,3,"商品サマリ › 合計の容積 › 容積"],
    "summaryOfGoods.totalVolume.unit": ["string",0,["MTQ","FTQ","BFT"],-1,"商品サマリ › 合計の容積 › 体積の単位"],
    "summaryOfGoods.totalPackage.type": ["string",0,0,-1,"商品サマリ › 合計の梱包 › パッケージタイプ"],
    "summaryOfGoods.totalPackage.quantity": ["integer",0,0,-1,"商品サマリ › 合計の梱包 › パッケージ数"],
    "summaryOfGoods.individualQuickFrozen": ["boolean",0,0,-1,"商品サマリ › IQF貨物"],
    "summaryOfGoods.locationCodeForDeclaration": ["list",0,0,-1,"商品サマリ › 通関予定蔵置場コード"],
    "descriptionOfGoods[].goodsProfile.descriptionOfGoodsNo": ["string",64,0,-1,"商品明細 › 商品明細番号"],
    "descriptionOfGoods[].goodsProfile.markAndNumber": ["string",700,0,-1,"商品明細 › 荷印と荷番号"],
    "descriptionOfGoods[].goodsProfile.number": ["string",0,0,-1,"商品明細 › 商品番号"],
    "descriptionOfGoods[].goodsProfile.name": ["string",875,0,-1,"商品明細 › 商品名"],
    "descriptionOfGoods[].goodsProfile.quantity.quantity": ["number",0,0,2,"商品明細 › 数量 › ユニット数"],
    "descriptionOfGoods[].goodsProfile.quantity.unit": ["string",0,0,-1,"商品明細 › 数量 › 商品数単位"],
    "descriptionOfGoods[].goodsProfile.netWeight.weight": ["number",0,0,3,"商品明細 › 正味重量 › 重量"],
    "descriptionOfGoods[].goodsProfile.netWeight.unit": ["string",0,["KGM","TNE","LBR"],-1,"商品明細 › 正味重量 › 重量の単位"],
    "descriptionOfGoods[].goodsProfile.grossWeight.weight": ["number",0,0,3,"商品明細 › 総重量 › 重量"],
    "descriptionOfGoods[].goodsProfile.grossWeight.unit": ["string",0,["KGM","TNE","LBR"],-1,"商品明細 › 総重量 › 重量の単位"],
    "descriptionOfGoods[].goodsProfile.volume.volume": ["number",0,0,3,"商品明細 › 容積 › 容積"],
    "descriptionOfGoods[].goodsProfile.volume.unit": ["string",0,["MTQ","FTQ","BFT"],-1,"商品明細 › 容積 › 体積の単位"],
    "descriptionOfGoods[].hsCode": ["string",0,0,-1,"商品明細 › HSコード"],
    "descriptionOfGoods[].code": ["string",0,0,-1,"商品明細 › 商品コード"],
    "descriptionOfGoods[].type": ["string",0,0,-1,"商品明細 › 商品種別"],
    "descriptionOfGoods[].caseNumber": ["string",0,0,-1,"商品明細 › ケース番号"],
    "descriptionOfGoods[].serialNumber": ["string",0,0,-1,"商品明細 › 製造番号"],
    "descriptionOfGoods[].hasSeparateList": ["string",0,0,-1,"商品明細 › 別LIST有識別"],
    "descriptionOfGoods[].packagingCode": ["string",0,0,-1,"商品明細 › 商品荷姿コード"],
    "descriptionOfGoods[].packagingName": ["string",0,0,-1,"商品明細 › 商品荷姿名"],
    "descriptionOfGoods[].unitQuantity.quantity": ["number",0,0,2,"商品明細 › 数量 › ユニット数"],
    "descriptionOfGoods[].unitQuantity.unit": ["string",0,0,-1,"商品明細 › 数量 › ユニット数単位"],
    "descriptionOfGoods[].unitPrice.price": ["number",0,0,2,"商品明細 › 単価 › 金額"],
    "descriptionOfGoods[].unitPrice.currency": ["string",3,0,-1,"商品明細 › 単価 › 通貨"],
    "descriptionOfGoods[].totalPrice.price": ["number",0,0,2,"商品明細 › 金額 › 金額"],
    "descriptionOfGoods[].totalPrice.currency": ["string",3,0,-1,"商品明細 › 金額 › 通貨"],
    "descriptionOfGoods[].dimensions": ["string",0,0,-1,"商品明細 › 寸法"],
    "descriptionOfGoods[].countryOfOrigin.countryCode": ["string",2,0,-1,"商品明細 › 原産国 › 原産国コード"],
    "descriptionOfGoods[].countryOfOrigin.countryName": ["string",0,0,-1,"商品明細 › 原産国 › 原産国の名称"],
    "descriptionOfGoods[].countryOfOrigin.placeCode": ["string",3,0,-1,"商品明細 › 原産国 › 原産地コード"],
    "descriptionOfGoods[].countryOfOrigin.placeName": ["string",0,0,-1,"商品明細 › 原産国 › 原産地の名称"],
    "descriptionOfGoods[].package.type": ["string",0,0,-1,"商品明細 › 梱包 › パッケージタイプ"],
    "descriptionOfGoods[].package.quantity": ["integer",0,0,-1,"商品明細 › 梱包 › パッケージ数"],
    "descriptionOfGoods[].outerPackage.type": ["string",0,0,-1,"商品明細 › 外装 › パッケージタイプ"],
    "descriptionOfGoods[].outerPackage.quantity": ["integer",0,0,-1,"商品明細 › 外装 › パッケージ数"],
    "descriptionOfGoods[].innerPackage.type": ["string",0,0,-1,"商品明細 › 内装 › パッケージタイプ"],
    "descriptionOfGoods[].innerPackage.quantity": ["integer",0,0,-1,"商品明細 › 内装 › パッケージ数"],
    "descriptionOfGoods[].transactionConditions": ["string",0,0,-1,"商品明細 › 商品の取引条件(個別貨物毎に記載)"],
    "descriptionOfGoods[].dispatchDocuments": ["string",0,0,-1,"商品明細 › 差出書類"],
    "descriptionOfGoods[].warehouseNo": ["string",0,0,-1,"商品明細 › 倉庫番号"],
    "descriptionOfGoods[].mark": ["string",0,0,-1,"商品明細 › 記号"],
    "descriptionOfGoods[].remark": ["string",0,0,-1,"商品明細 › 商品明細についての摘要"],
    "invoice.invoiceNo": ["string",35,0,-1,"インボイス › インボイス番号"],
    "invoice.typeOfInvoice": ["string",0,0,-1,"インボイス › インボイス種別"],
    "invoice.dateOfIssue": ["date",0,0,-1,"インボイス › インボイス発行日"],
    "invoice.dateOfPurchaseOrder": ["date",0,0,-1,"インボイス › 注文日"],
    "invoice.orderNo": ["string",0,0,-1,"インボイス › 注文番号"],
    "containerWithAllDetailsAll.totalNumberOfContainers": ["integer",0,0,-1,"コンテナ（詳細・貨物） › コンテナ総本数"],
    "containerWithAllDetailsAll.containerWithAllDetails[].container.containerNo": ["string",12,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ › コンテナ番号"],
    "containerWithAllDetailsAll.containerWithAllDetails[].container.isoContainerNo": ["string",15,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ › ISOコンテナ番号"],
    "containerWithAllDetailsAll.containerWithAllDetails[].container.lengthCode": ["string",1,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ › コンテナサイズ（長さ）コード"],
    "containerWithAllDetailsAll.containerWithAllDetails[].container.lengthName": ["string",10,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ › コンテナサイズ（長さ）の名称"],
    "containerWithAllDetailsAll.containerWithAllDetails[].container.heightCode": ["string",1,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ › コンテナサイズ（高さ）コード"],
    "containerWithAllDetailsAll.containerWithAllDetails[].container.heightName": ["string",10,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ › コンテナサイズ（高さ）の名称"],
    "containerWithAllDetailsAll.containerWithAllDetails[].container.containerTypeCode": ["string",2,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ › コンテナタイプコード"],
    "containerWithAllDetailsAll.containerWithAllDetails[].container.containerTypeName": ["string",30,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ › コンテナタイプの名称"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.owner": ["string",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › コンテナのオーナー"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.maxLoadCapacity.weight": ["number",0,0,3,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › 最大積載量 › 重量"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.maxLoadCapacity.unit": ["string",0,["KGM","TNE","LBR"],-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › 最大積載量 › 重量の単位"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.cubicCapacity.volume": ["number",0,0,3,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › 内容積 › 容積"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.cubicCapacity.unit": ["string",0,["MTQ","FTQ","BFT"],-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › 内容積 › 体積の単位"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.tareWeight.weight": ["number",0,0,3,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › 自重 › 自重"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.tareWeight.unit": ["string",0,["KGM","LBR"],-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › 自重 › 自重の単位"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.overSize.height": ["number",0,0,3,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › はみ出し（OOG） › オーバーサイズ（高さ）"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.overSize.left": ["number",0,0,3,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › はみ出し（OOG） › オーバーサイズ（左）"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.overSize.right": ["number",0,0,3,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › はみ出し（OOG） › オーバーサイズ（右）"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.overSize.front": ["number",0,0,3,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › はみ出し（OOG） › オーバーサイズ（前）"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.overSize.rear": ["number",0,0,3,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › はみ出し（OOG） › オーバーサイズ（後）"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.material": ["string",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › コンテナ材質"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.poNo": ["string",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › P/O No"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.workNo": ["string",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › Work No"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerSpecification.remark": ["string",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ仕様 › 摘要"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerStatus.containerization": ["string",3,["FCL","LCL"],-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ状態 › コンテナ輸送形態"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerStatus.fullOrEmpty": ["string",5,["FULL","EMPTY"],-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ状態 › FULL/EMPTY"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerStatus.sealNo": ["list",15,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ状態 › シール番号"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerStatus.customClearanceStatus": ["string",11,["PERMITTED","DECLARATION"],-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ状態 › 通関状況"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.ventilation.ventilationDivision": ["string",5,["Close","Open"],-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 換気 › ベンチレーション区分"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.ventilation.ventilationOpeningRate": ["integer",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 換気 › ベンチレーション開放率"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.ventilation.ventilationCMH": ["integer",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 換気 › ベンチレーションCMH"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.numberOfProbes": ["integer",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 温度センサー数"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.temperature.temperature": ["number",0,0,1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 設定温度 › 温度"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.temperature.unit": ["string",0,["CEL","FAH"],-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 設定温度 › 温度の単位"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.minimumAcceptableTemperature.temperature": ["number",0,0,1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 許容温度（下限） › 温度"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.minimumAcceptableTemperature.unit": ["string",0,["CEL","FAH"],-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 許容温度（下限） › 温度の単位"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.maximumAcceptableTemperature.temperature": ["number",0,0,1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 許容温度（上限） › 温度"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.maximumAcceptableTemperature.unit": ["string",0,["CEL","FAH"],-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 許容温度（上限） › 温度の単位"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.mgRequired": ["boolean",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 電源可否"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.mgSet": ["string",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › MGセット"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.mgSetNo": ["string",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › MGセット番号"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.ptiMode": ["string",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › PTI モード"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.ptiDate": ["date",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › プレトリップ検査日"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.asDry": ["boolean",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › AS DRY"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.controlledAtmosphereO2": ["integer",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 酸素濃度"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.controlledAtmosphereCo2": ["integer",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 二酸化炭素濃度"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.humidity": ["integer",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 湿度"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.ethyleneFilter": ["integer",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › エチレン フィルター 個数"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.highValueCargo": ["boolean",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 高付加価値貨物有無"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.fishloaderService": ["boolean",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 水産物の積載サービス利用有無"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.drainHoles": ["boolean",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 排水口有無（Drain Holes）"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.gensetRequired": ["boolean",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 発電機要否"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.preCooling": ["boolean",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 予冷(Pre-Cool)"],
    "containerWithAllDetailsAll.containerWithAllDetails[].reeferContainer.coldTreatment": ["boolean",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › リーファーコンテナ › 冷凍処理"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerVerifiedGrossMass.verifiedGrossMass.weight": ["number",0,0,3,"コンテナ（詳細・貨物） › コンテナ › コンテナ総重量（VGM） › VGM 重量 › 重量"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerVerifiedGrossMass.verifiedGrossMass.unit": ["string",0,["KGM","TNE","LBR"],-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ総重量（VGM） › VGM 重量 › 重量の単位"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerVerifiedGrossMass.weightConfirmationMethod": ["string",7,["Method1","Method2"],-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ総重量（VGM） › 重量確定方法"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerVerifiedGrossMass.confirmedAt": ["datetime",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ総重量（VGM） › 確定日時"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerVerifiedGrossMass.weightConfirmedLocation": ["string",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ総重量（VGM） › 重量を確定した場所"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerVerifiedGrossMass.vgmCertifiedOperator.notificationNo": ["string",20,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 届出・登録番号"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerVerifiedGrossMass.vgmCertifiedOperator.companyName": ["string",130,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 総重量（VGM）確定者の会社名"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerVerifiedGrossMass.vgmCertifiedOperator.address": ["string",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 総重量（VGM）確定者の住所"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerVerifiedGrossMass.vgmCertifiedOperator.contactTo.phoneNumber": ["string",35,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 連絡先 › 電話番号"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerVerifiedGrossMass.vgmCertifiedOperator.contactTo.faxNumber": ["string",35,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 連絡先 › FAX番号"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerVerifiedGrossMass.vgmCertifiedOperator.contactTo.emailAddress": ["string",319,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 連絡先 › 代表メールアドレス"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerVerifiedGrossMass.vgmCertifiedOperator.responsiblePerson.name": ["string",100,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 責任者 › 氏名"],
    "containerWithAllDetailsAll.containerWithAllDetails[].containerVerifiedGrossMass.vgmCertifiedOperator.responsiblePerson.nameEn": ["string",100,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナ総重量（VGM） › 総重量（VGM）確定者 › 責任者 › 氏名を英語で表記"],
    "containerWithAllDetailsAll.containerWithAllDetails[].cargoType": ["string",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › 貨物タイプ"],
    "containerWithAllDetailsAll.containerWithAllDetails[].cargoWeight.weight": ["number",0,0,3,"コンテナ（詳細・貨物） › コンテナ › 貨物の重量 › 重量"],
    "containerWithAllDetailsAll.containerWithAllDetails[].cargoWeight.unit": ["string",0,["KGM","TNE","LBR"],-1,"コンテナ（詳細・貨物） › コンテナ › 貨物の重量 › 重量の単位"],
    "containerWithAllDetailsAll.containerWithAllDetails[].goodsProfiles[].descriptionOfGoodsNo": ["string",64,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナの中の商品 › 商品明細番号"],
    "containerWithAllDetailsAll.containerWithAllDetails[].goodsProfiles[].markAndNumber": ["string",700,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナの中の商品 › 荷印と荷番号"],
    "containerWithAllDetailsAll.containerWithAllDetails[].goodsProfiles[].number": ["string",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナの中の商品 › 商品番号"],
    "containerWithAllDetailsAll.containerWithAllDetails[].goodsProfiles[].name": ["string",875,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナの中の商品 › 商品名"],
    "containerWithAllDetailsAll.containerWithAllDetails[].goodsProfiles[].quantity.quantity": ["number",0,0,2,"コンテナ（詳細・貨物） › コンテナ › コンテナの中の商品 › 数量 › ユニット数"],
    "containerWithAllDetailsAll.containerWithAllDetails[].goodsProfiles[].quantity.unit": ["string",0,0,-1,"コンテナ（詳細・貨物） › コンテナ › コンテナの中の商品 › 数量 › 商品数単位"],
    "containerWithAllDetailsAll.containerWithAllDetails[].goodsProfiles[].netWeight.weight": ["number",0,0,3,"コンテナ（詳細・貨物） › コンテナ › コンテナの中の商品 › 正味重量 › 重量"],
    "containerWithAllDetailsAll.containerWithAllDetails[].goodsProfiles[].netWeight.unit": ["string",0,["KGM","TNE","LBR"],-1,"コンテナ（詳細・貨物） › コンテナ › コンテナの中の商品 › 正味重量 › 重量の単位"],
    "containerWithAllDetailsAll.containerWithAllDetails[].goodsProfiles[].grossWeight.weight": ["number",0,0,3,"コンテナ（詳細・貨物） › コンテナ › コンテナの中の商品 › 総重量 › 重量"],
    "containerWithAllDetailsAll.containerWithAllDetails[].goodsProfiles[].grossWeight.unit": ["string",0,["KGM","TNE","LBR"],-1,"コンテナ（詳細・貨物） › コンテナ › コンテナの中の商品 › 総重量 › 重量の単位"],
    "containerWithAllDetailsAll.containerWithAllDetails[].goodsProfiles[].volume.volume": ["number",0,0,3,"コンテナ（詳細・貨物） › コンテナ › コンテナの中の商品 › 容積 › 容積"],
    "containerWithAllDetailsAll.containerWithAllDetails[].goodsProfiles[].volume.unit": ["string",0,["MTQ","FTQ","BFT"],-1,"コンテナ（詳細・貨物） › コンテナ › コンテナの中の商品 › 容積 › 体積の単位"],
    "loadedContainerPickups[].containerNo": ["string",12,0,-1,"実入りコンテナ搬出 › コンテナ番号"],
    "loadedContainerPickups[].pickupPlace.placeCode": ["string",0,0,-1,"実入りコンテナ搬出 › 搬出場所 › コンテナ搬入場所の場所コード"],
    "loadedContainerPickups[].pickupPlace.placeName": ["string",0,0,-1,"実入りコンテナ搬出 › 搬出場所 › コンテナ搬出入場所の名称"],
    "loadedContainerPickups[].pickupPlace.address.zipCode": ["string",9,0,-1,"実入りコンテナ搬出 › 搬出場所 › 住所 › 郵便番号"],
    "loadedContainerPickups[].pickupPlace.address.prefectureName": ["string",100,0,-1,"実入りコンテナ搬出 › 搬出場所 › 住所 › 都道府県"],
    "loadedContainerPickups[].pickupPlace.address.prefectureNameEn": ["string",100,0,-1,"実入りコンテナ搬出 › 搬出場所 › 住所 › 都道府県の名称を英語で表記"],
    "loadedContainerPickups[].pickupPlace.address.cityName": ["string",100,0,-1,"実入りコンテナ搬出 › 搬出場所 › 住所 › 市区"],
    "loadedContainerPickups[].pickupPlace.address.cityNameEn": ["string",100,0,-1,"実入りコンテナ搬出 › 搬出場所 › 住所 › 市区の名称を英語で表記"],
    "loadedContainerPickups[].pickupPlace.address.suburbName": ["string",100,0,-1,"実入りコンテナ搬出 › 搬出場所 › 住所 › 町域"],
    "loadedContainerPickups[].pickupPlace.address.suburbNameEn": ["string",100,0,-1,"実入りコンテナ搬出 › 搬出場所 › 住所 › 町域の名称を英語で表記"],
    "loadedContainerPickups[].pickupPlace.address.addressLine": ["string",400,0,-1,"実入りコンテナ搬出 › 搬出場所 › 住所 › 番地、建物など"],
    "loadedContainerPickups[].pickupPlace.address.addressLineEn": ["string",400,0,-1,"実入りコンテナ搬出 › 搬出場所 › 住所 › 番地、建物の名称を英語で表記"],
    "loadedContainerPickups[].phoneContactTo.phoneNumber": ["string",35,0,-1,"実入りコンテナ搬出 › 電話の連絡先 › 電話番号"],
    "loadedContainerPickups[].phoneContactTo.faxNumber": ["string",35,0,-1,"実入りコンテナ搬出 › 電話の連絡先 › FAX番号"],
    "loadedContainerPickups[].phoneContactTo.mobileNumber": ["string",35,0,-1,"実入りコンテナ搬出 › 電話の連絡先 › 携帯番号"],
    "loadedContainerPickups[].personInCharge.name": ["string",100,0,-1,"実入りコンテナ搬出 › 担当者 › 氏名"],
    "loadedContainerPickups[].personInCharge.nameEn": ["string",100,0,-1,"実入りコンテナ搬出 › 担当者 › 氏名を英語で表記"],
    "loadedContainerPickups[].containerPickUpNo": ["string",0,0,-1,"実入りコンテナ搬出 › コンテナ搬出番号"],
    "loadedContainerPickups[].pickupDate": ["datetime",0,0,-1,"実入りコンテナ搬出 › 引渡日"],
    "loadedContainerPickups[].pickupTerms": ["string",0,0,-1,"実入りコンテナ搬出 › 引渡条件"],
    "loadedContainerPickups[].availableAt": ["datetime",0,0,-1,"実入りコンテナ搬出 › コンテナ搬出可能日時"],
    "loadedContainerPickups[].demurrageFreeTime": ["integer",0,0,-1,"実入りコンテナ搬出 › デマレージ フリータイム"],
    "loadedContainerPickups[].dueAt": ["datetime",0,0,-1,"実入りコンテナ搬出 › コンテナ搬出期限日時"],
    "loadedContainerPickups[].scheduledAt": ["datetime",0,0,-1,"実入りコンテナ搬出 › コンテナ搬出予定日時"],
    "loadedContainerPickups[].actualAt": ["datetime",0,0,-1,"実入りコンテナ搬出 › コンテナ搬出実績日時"],
    "loadedContainerPickups[].remark": ["string",0,0,-1,"実入りコンテナ搬出 › コンテナ搬出についての摘要"],
    "emptyContainerReturns[].containerNo": ["string",12,0,-1,"空コンテナ返却 › コンテナ番号"],
    "emptyContainerReturns[].deliveryPlace.placeCode": ["string",0,0,-1,"空コンテナ返却 › 搬入場所 › コンテナ搬入場所の場所コード"],
    "emptyContainerReturns[].deliveryPlace.placeName": ["string",0,0,-1,"空コンテナ返却 › 搬入場所 › コンテナ搬出入場所の名称"],
    "emptyContainerReturns[].deliveryPlace.address.zipCode": ["string",9,0,-1,"空コンテナ返却 › 搬入場所 › 住所 › 郵便番号"],
    "emptyContainerReturns[].deliveryPlace.address.prefectureName": ["string",100,0,-1,"空コンテナ返却 › 搬入場所 › 住所 › 都道府県"],
    "emptyContainerReturns[].deliveryPlace.address.prefectureNameEn": ["string",100,0,-1,"空コンテナ返却 › 搬入場所 › 住所 › 都道府県の名称を英語で表記"],
    "emptyContainerReturns[].deliveryPlace.address.cityName": ["string",100,0,-1,"空コンテナ返却 › 搬入場所 › 住所 › 市区"],
    "emptyContainerReturns[].deliveryPlace.address.cityNameEn": ["string",100,0,-1,"空コンテナ返却 › 搬入場所 › 住所 › 市区の名称を英語で表記"],
    "emptyContainerReturns[].deliveryPlace.address.suburbName": ["string",100,0,-1,"空コンテナ返却 › 搬入場所 › 住所 › 町域"],
    "emptyContainerReturns[].deliveryPlace.address.suburbNameEn": ["string",100,0,-1,"空コンテナ返却 › 搬入場所 › 住所 › 町域の名称を英語で表記"],
    "emptyContainerReturns[].deliveryPlace.address.addressLine": ["string",400,0,-1,"空コンテナ返却 › 搬入場所 › 住所 › 番地、建物など"],
    "emptyContainerReturns[].deliveryPlace.address.addressLineEn": ["string",400,0,-1,"空コンテナ返却 › 搬入場所 › 住所 › 番地、建物の名称を英語で表記"],
    "emptyContainerReturns[].phoneContactTo.phoneNumber": ["string",35,0,-1,"空コンテナ返却 › 電話の連絡先 › 電話番号"],
    "emptyContainerReturns[].phoneContactTo.faxNumber": ["string",35,0,-1,"空コンテナ返却 › 電話の連絡先 › FAX番号"],
    "emptyContainerReturns[].phoneContactTo.mobileNumber": ["string",35,0,-1,"空コンテナ返却 › 電話の連絡先 › 携帯番号"],
    "emptyContainerReturns[].personInCharge.name": ["string",100,0,-1,"空コンテナ返却 › 担当者 › 氏名"],
    "emptyContainerReturns[].personInCharge.nameEn": ["string",100,0,-1,"空コンテナ返却 › 担当者 › 氏名を英語で表記"],
    "emptyContainerReturns[].containerDeliveryNo": ["string",0,0,-1,"空コンテナ返却 › コンテナ搬入番号"],
    "emptyContainerReturns[].deliveryDate": ["datetime",0,0,-1,"空コンテナ返却 › 引渡日"],
    "emptyContainerReturns[].deliveryTerms": ["string",0,0,-1,"空コンテナ返却 › 引渡条件"],
    "emptyContainerReturns[].detentionFreeTime": ["integer",0,0,-1,"空コンテナ返却 › ディテンション フリータイム"],
    "emptyContainerReturns[].dueAt": ["datetime",0,0,-1,"空コンテナ返却 › コンテナ返却期限日時"],
    "emptyContainerReturns[].scheduledAt": ["datetime",0,0,-1,"空コンテナ返却 › コンテナ返却予定日時"],
    "emptyContainerReturns[].actualAt": ["datetime",0,0,-1,"空コンテナ返却 › コンテナ返却実績日時"],
    "emptyContainerReturns[].remark": ["string",0,0,-1,"空コンテナ返却 › コンテナ返却についての摘要"],
    "billOfLadingDetail.blNo": ["string",35,0,-1,"船荷証券 › B/L番号"],
    "billOfLadingDetail.typeOfBl": ["string",0,0,-1,"船荷証券 › B/L種別"],
    "billOfLadingDetail.placeOfIssue": ["string",0,0,-1,"船荷証券 › B/L発行地"],
    "billOfLadingDetail.dateOfIssue": ["date",0,0,-1,"船荷証券 › B/L発行日"],
    "billOfLadingDetail.numberOfBl": ["integer",0,0,-1,"船荷証券 › B/L枚数"],
    "billOfLadingDetail.dateOfInsertion": ["date",0,0,-1,"船荷証券 › B/L差入日"],
    "billOfLadingDetail.payableAt": ["string",0,0,-1,"船荷証券 › B/L支払地"],
    "billOfLadingDetail.pickupBl": ["string",0,0,-1,"船荷証券 › B/L揚げ情報"],
    "billOfLadingDetail.remark": ["string",0,0,-1,"船荷証券 › B/Lについての摘要"],
    "deliveryOrderDetail.doNo": ["string",0,0,-1,"D/O › D/O番号"],
    "deliveryOrderDetail.dateOfIssue": ["date",0,0,-1,"D/O › D/O発行日"],
    "deliveryOrderDetail.doLessNo": ["string",0,0,-1,"D/O › D/Oレス番号"],
    "deliveryOrderDetail.doLess": ["string",0,0,-1,"D/O › D/Oレス"],
    "deliveryOrderDetail.remark": ["string",0,0,-1,"D/O › 摘要"],
    "contract.contractType": ["string",0,0,-1,"契約 › 契約形態"],
    "contract.seaFreightPaymentTerms": ["string",19,["PREPAID","COLLECT","PREPAID_AS_ARRANGED","COLLECT_AS_ARRANGED"],-1,"契約 › 海上運賃の支払条件"],
    "contract.marineInsurance": ["string",0,0,-1,"契約 › 海上保険"],
    "contract.incoterms": ["string",0,0,-1,"契約 › 貿易取引条件（インコータームズ）"],
    "contract.paymentDate": ["date",0,0,-1,"契約 › 支払日"],
    "contract.paymentMethod": ["string",0,0,-1,"契約 › 支払方法"],
    "contract.remark": ["string",0,0,-1,"契約 › 契約についての摘要"],
    "freightAndCharge.prepaidTotalFee.price": ["number",0,0,2,"フレイト＆チャージ › 前払いの合計 › 金額"],
    "freightAndCharge.prepaidTotalFee.currency": ["string",3,0,-1,"フレイト＆チャージ › 前払いの合計 › 通貨"],
    "freightAndCharge.collectTotalFee.price": ["number",0,0,2,"フレイト＆チャージ › 着払いの合計 › 金額"],
    "freightAndCharge.collectTotalFee.currency": ["string",3,0,-1,"フレイト＆チャージ › 着払いの合計 › 通貨"],
    "freightAndCharge.totalFeeByCurrencies[].price": ["number",0,0,2,"フレイト＆チャージ › 外貨別合計金額 › 金額"],
    "freightAndCharge.totalFeeByCurrencies[].currency": ["string",3,0,-1,"フレイト＆チャージ › 外貨別合計金額 › 通貨"],
    "freightAndCharge.totalFeeJpyExempt": ["number",0,0,3,"フレイト＆チャージ › 合計金額（日本円、免税）"],
    "freightAndCharge.totalFeeJpyTaxed": ["number",0,0,3,"フレイト＆チャージ › 合計金額（日本円、課税）"],
    "freightAndCharge.totalFeeJpy": ["number",0,0,3,"フレイト＆チャージ › 総額（日本円）"],
    "freightAndCharge.freightAndChargeDetails[].chargeName": ["string",0,0,-1,"フレイト＆チャージ › フレイト＆チャージ詳細 › 料金名"],
    "freightAndCharge.freightAndChargeDetails[].paymentTerm": ["string",7,["PREPAID","COLLECT"],-1,"フレイト＆チャージ › フレイト＆チャージ詳細 › 支払条件"],
    "freightAndCharge.freightAndChargeDetails[].paymentPlace": ["string",0,0,-1,"フレイト＆チャージ › フレイト＆チャージ詳細 › 支払地"],
    "freightAndCharge.freightAndChargeDetails[].quantity": ["number",0,0,2,"フレイト＆チャージ › フレイト＆チャージ詳細 › 数量"],
    "freightAndCharge.freightAndChargeDetails[].unit": ["string",0,0,-1,"フレイト＆チャージ › フレイト＆チャージ詳細 › 単位"],
    "freightAndCharge.freightAndChargeDetails[].unitPrice.price": ["number",0,0,2,"フレイト＆チャージ › フレイト＆チャージ詳細 › 単価 › 金額"],
    "freightAndCharge.freightAndChargeDetails[].unitPrice.currency": ["string",3,0,-1,"フレイト＆チャージ › フレイト＆チャージ詳細 › 単価 › 通貨"],
    "freightAndCharge.freightAndChargeDetails[].rate": ["number",0,0,3,"フレイト＆チャージ › フレイト＆チャージ詳細 › レート"],
    "freightAndCharge.freightAndChargeDetails[].fee": ["number",0,0,3,"フレイト＆チャージ › フレイト＆チャージ詳細 › 料金"],
    "freightAndCharge.freightAndChargeDetails[].exchangeRate": ["number",0,0,3,"フレイト＆チャージ › フレイト＆チャージ詳細 › レート"],
    "freightAndCharge.freightAndChargeDetails[].feeConverted": ["number",0,0,3,"フレイト＆チャージ › フレイト＆チャージ詳細 › 料金（為替レート換算）"],
    "freightAndCharge.freightAndChargeDetails[].taxRate": ["number",0,0,2,"フレイト＆チャージ › フレイト＆チャージ詳細 › 税率"],
    "freightAndCharge.freightAndChargeDetails[].taxAmount": ["number",0,0,3,"フレイト＆チャージ › フレイト＆チャージ詳細 › 税額"],
    "customsClearance.declarationNo": ["string",0,0,-1,"通関 › 申告等番号"],
    "customsClearance.declarationDate": ["date",0,0,-1,"通関 › 申告年月日"],
    "customsClearance.reviewCategory": ["string",0,0,-1,"通関 › 審査区分識別"],
    "customsClearance.approvalNo": ["string",0,0,-1,"通関 › 申告許可番号"],
    "customsClearance.approvalDate": ["date",0,0,-1,"通関 › 申告許可年月日"],
    "customsClearance.customsInspection": ["boolean",0,0,-1,"通関 › 税関検査有無"],
    "customsClearance.animalInspection": ["boolean",0,0,-1,"通関 › 動物検査有無"],
    "customsClearance.plantInspection": ["boolean",0,0,-1,"通関 › 植物検査有無"],
    "customsClearance.certificateOfOrigin": ["string",0,0,-1,"通関 › 原産地証明"],
    "customsClearance.metiLicenseNo": ["string",0,0,-1,"通関 › METIライセンス番号"],
    "customsClearance.declarationMethod": ["string",0,0,-1,"通関 › 申告方法"],
    "customsClearance.customsOffice": ["string",0,0,-1,"通関 › 税関"],
    "customsClearance.customsReturn": ["string",0,0,-1,"通関 › 税関後返却"],
    "customsClearance.customsReview": ["string",0,0,-1,"通関 › 税関審査"],
    "customsClearance.otherLaws": ["string",0,0,-1,"通関 › 他法令"],
    "customsClearance.guaranteeNo": ["string",0,0,-1,"通関 › 担保番号"],
    "customsClearance.destinationCode": ["string",0,0,-1,"通関 › 着地コード"],
    "customsClearance.gsp": ["boolean",0,0,-1,"通関 › 特恵"],
    "customsClearance.warehouseReceiptNo": ["string",0,0,-1,"通関 › 入庫番号"],
    "customsClearance.paymentDeadlineExtension": ["string",0,0,-1,"通関 › 納期限延長"],
    "customsClearance.shippingAndDeliveryMethod": ["string",0,0,-1,"通関 › 発送・引渡方法"],
    "customsClearance.dispatchType": ["string",0,0,-1,"通関 › 搬出形態"],
    "customsClearance.evaluation": ["string",0,0,-1,"通関 › 評価"],
    "customsClearance.storageFee": ["boolean",0,0,-1,"通関 › 保管料有無"],
    "customsClearance.dutyFree": ["boolean",0,0,-1,"通関 › 免税有無"],
    "customsValueDeclaration.dutyFree": ["boolean",0,0,-1,"税関申告価額 › 免税有無"],
    "customsValueDeclaration.priceDeclarationField": ["number",0,0,3,"税関申告価額 › 価格申告欄"],
    "customsValueDeclaration.declaredPrice": ["number",0,0,2,"税関申告価額 › 申告価格"],
    "customsValueDeclaration.paymentMethod": ["string",35,0,-1,"税関申告価額 › 入金方法"],
    "customsValueDeclaration.paymentProcedure": ["string",0,0,-1,"税関申告価額 › 納付方法"],
    "notes[].title": ["string",128,0,-1,"備考 › 備考のタイトル"],
    "notes[].note": ["string",512,0,-1,"備考 › 帳票についての備考"],
  },
};

// ============================================================
// cp-proxy の「判断」部分（外に出ない純粋な関数だけ）。
// Deno（Edge Function）と Node（scripts/cp-tests/cp-proxy-logic-test.mjs）の両方で動かして試験する。
// ※ 型の注釈だけを使い、enum など Node で動かせない書き方はしない。
// ============================================================

// ---------- 通してよい API（読み取りの GET だけ） ----------
// 書き込み系（Send／Reply／Edit／MarkAsDelete／Create／Register／Update／Delete／Set…）は
// ここに入れない＝cp-proxy 経由では呼べない。増やすときは必ず GET の読み取りだけを足す。
const SEG = '[A-Za-z0-9._-]{1,80}'; // パスの可変部分に許す文字（%・/・.. は通さない）
const ALLOWED_GET: { name: string; re: RegExp }[] = [
  { name: 'Trades/Search', re: /^\/API\/v2\/Trades\/Search$/ },
  { name: 'Trades/Get', re: new RegExp('^/API/v2/Trades/Get/' + SEG + '$') },
  { name: 'Trades/GetContainers', re: new RegExp('^/API/v2/Trades/GetContainers/' + SEG + '$') },
  { name: 'Trades/Histories/GetList', re: /^\/API\/v2\/Trades\/Histories\/GetList$/ },
  { name: 'Trades/Histories/Get', re: new RegExp('^/API/v2/Trades/Histories/Get/' + SEG + '$') },
  { name: 'Trades/Messages/GetDetails', re: new RegExp('^/API/v2/Trades/Messages/GetDetails/' + SEG + '$') },
  { name: 'Trades/Messages/GetHistories', re: new RegExp('^/API/v2/Trades/Messages/GetHistories/' + SEG + '$') },
  { name: 'ColinsViewers/Containers', re: /^\/API\/v2\/ColinsViewers\/Get(Import|Export)Containers$/ },
  { name: 'ColinsViewers/Vessels', re: new RegExp('^/API/v2/ColinsViewers/Get(Import|Export)Vessels/' + SEG + '$') },
  // ターミナルの一覧（コードから名前を引くため・読み取りだけ。VesselSchedules 等の別系統は含めない）
  { name: 'Terminals/GetList', re: /^\/API\/v2\/Terminals\/GetList$/ },
  { name: 'Terminals/Get', re: new RegExp('^/API/v2/Terminals/Get/' + SEG + '$') },
  // 通知できる操作の一覧（マスター・読み取りだけ）。Webhook の設定（Webhooks/*・Organizations/UsedWebhooks/*）は
  // シークレットトークンを含むため、意図して許可しない。
  { name: 'Master/NotifiableOperations/GetList', re: /^\/API\/v2\/Master\/NotifiableOperations\/GetList$/ },
  { name: 'Master/NotifiableOperations/Get', re: new RegExp('^/API/v2/Master/NotifiableOperations/Get/' + SEG + '$') },
  // 取引の中の帳票（読み取りだけ）。帳票の作成・保存・提出（Reports/*/Create|Update|Submit）は含めない。
  { name: 'Trades/Reports/GetList', re: new RegExp('^/API/v2/Trades/Reports/GetList/' + SEG + '$') },
  { name: 'Trades/Reports/Get', re: new RegExp('^/API/v2/Trades/Reports/Get/' + SEG + '$') },
  // 作れる帳票の種類。組織 ID は画面からは渡さず、サーバーが CP_ORGANIZATION_ID を後ろに付ける（withOrgPath）
  { name: 'Trades/Reports/Creatable', re: new RegExp('^/API/v2/Trades/Reports/GetCreatable/' + SEG + '$') },
];

// 組織 ID が要る読み取り API のパスに、サーバーの組織 ID を付ける（画面は組織 ID を知らない）。
// 付ける必要が無い API はそのまま返す。組織 ID が無い・形が違うときは null（呼ばない）。
function withOrgPath(name: string, path: string, organizationId: string): string | null {
  if (name !== 'Trades/Reports/Creatable') return path;
  if (!/^[A-Za-z0-9_-]{1,20}$/.test(organizationId || '')) return null;
  return path + '/' + organizationId;
}

function matchAllowed(path: unknown): string | null {
  if (typeof path !== 'string' || path.length > 300) return null;
  if (path.includes('..') || path.includes('%') || path.includes('?') || path.includes('#')) return null;
  for (const a of ALLOWED_GET) if (a.re.test(path)) return a.name;
  return null;
}

// ---------- クエリ（?以降）の整え ----------
// キーは英数字と _ だけ。値は文字・数値・真偽だけ（200 文字まで）。配列は同じ名前を繰り返す。
function buildQuery(q: unknown): { ok: true; qs: string } | { ok: false; reason: string } {
  if (q == null) return { ok: true, qs: '' };
  if (typeof q !== 'object' || Array.isArray(q)) return { ok: false, reason: 'query は {名前: 値} の形で渡してください' };
  const sp = new URLSearchParams();
  const entries = Object.entries(q as Record<string, unknown>);
  if (entries.length > 40) return { ok: false, reason: '条件が多すぎます' };
  for (const [k, v] of entries) {
    if (!/^[A-Za-z0-9_]{1,60}$/.test(k)) return { ok: false, reason: '使えない条件名です: ' + k.slice(0, 30) };
    const vals = Array.isArray(v) ? v : [v];
    if (vals.length > 50) return { ok: false, reason: '値が多すぎます: ' + k };
    for (const x of vals) {
      if (x == null || x === '') continue; // 空は付けない
      if (!['string', 'number', 'boolean'].includes(typeof x)) return { ok: false, reason: '値は文字・数値・真偽だけです: ' + k };
      const s = String(x);
      if (s.length > 200) return { ok: false, reason: '値が長すぎます: ' + k };
      sp.append(k, s);
    }
  }
  const qs = sp.toString();
  return { ok: true, qs: qs ? '?' + qs : '' };
}

// ---------- 番号の正規化（検証シートの課題：'ONEY TYOGF8748400' → 'ONEYTYOGF8748400'） ----------
function normalizeNo(raw: unknown): string {
  return String(raw == null ? '' : raw).replace(/[\s　]+/g, '').toUpperCase();
}

// ---------- トークンの有効期限 ----------
// 期限の決まりが資料に無いため、JWT（x.y.z）なら中の exp を使い、そうでなければ控えめに 5 分だけ使い回す。
function tokenExpiryMs(token: string, nowMs: number): number {
  const fallback = nowMs + 5 * 60_000;
  try {
    const parts = token.split('.');
    if (parts.length === 3) {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const json = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
      if (typeof json.exp === 'number') {
        const exp = json.exp * 1000 - 60_000; // 1 分早めに切れたことにする
        return exp > nowMs ? exp : fallback;
      }
    }
  } catch (_e) { /* JWT でなければ既定の時間 */ }
  return fallback;
}

// ---------- 相手先の応答の分類 ----------
type Kind = 'upstream_auth' | 'not_found' | 'bad_request' | 'rate_limited' | 'upstream_error' | 'upstream_other';
function classifyStatus(status: number): { kind: Kind; message: string; retry: boolean } {
  if (status === 401 || status === 403) {
    return { kind: 'upstream_auth', retry: false, message: 'サイバーポートに認証を拒否されました（接続情報・権限・利用者ログインの要否を確認してください）' };
  }
  if (status === 404) return { kind: 'not_found', retry: false, message: '該当するデータが見つかりませんでした（NACCS未登録／ETA前の可能性もあります）' };
  if (status === 400 || status === 422) return { kind: 'bad_request', retry: false, message: '条件の指定が正しくありません' };
  if (status === 429) return { kind: 'rate_limited', retry: true, message: '呼び出しが多すぎます。少し待って再試行してください' };
  if (status >= 500) return { kind: 'upstream_error', retry: true, message: 'サイバーポート側のエラーです。時間をおいて再試行してください' };
  return { kind: 'upstream_other', retry: false, message: 'サイバーポートから想定外の応答がありました（' + status + '）' };
}

// 再試行の待ち時間（指数バックオフ：0.5 秒 → 1 秒 → 2 秒）。attempt は 0 始まり。
function backoffMs(attempt: number): number {
  return 500 * 2 ** Math.max(0, attempt);
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + '…' : s;
}

// ---------- 1 人あたりの呼び出し回数の制限（相手先を叩きすぎない） ----------
function allowRate(hits: Map<string, number[]>, who: string, nowMs: number, max = 30, windowMs = 60_000): boolean {
  const arr = (hits.get(who) ?? []).filter((t) => nowMs - t < windowMs);
  if (arr.length >= max) { hits.set(who, arr); return false; }
  arr.push(nowMs);
  hits.set(who, arr);
  return true;
}

// ---------- ブラウザからの呼び出しを許す「アクセス元」 ----------
// CP_ALLOWED_ORIGINS（カンマ・空白・改行区切り）を整える。貼り付けで混ざりがちな
// 引用符（" ' “ ” ‘ ’）・前後の空白・末尾の / を取り除き、小文字にそろえる（アクセス元は大文字小文字を区別しない）。
function parseOrigins(raw: unknown): string[] {
  return String(raw == null ? '' : raw)
    .split(/[\s,]+/)
    .map((x) => x.replace(/^["'\u2018\u2019\u201c\u201d]+|["'\u2018\u2019\u201c\u201d]+$/g, '').replace(/\/+$/, '').trim().toLowerCase())
    .filter(Boolean);
}

// 許可リストが空のときは localhost だけ通す（うっかり全世界に開けない）。
function isOriginAllowed(origin: string, list: string[]): boolean {
  const o = String(origin || '').trim().replace(/\/+$/, '').toLowerCase();
  if (!o) return false;
  return list.length ? list.includes(o) : /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
}

// ---------- 接続設定（本番／検証環境）と、2 種類のトークン ----------
// 根拠：「Ver.2 API利用ガイダンス Ver.1.0」P.14・P.16〜24（引き継ぎ書 第6章）。
//   ① システム用（X-Authorization）：POST <base>/Token（x-www-form-urlencoded・grant_type=client_credentials）→ access_token
//   ② 利用者用（Authorization: Bearer）：POST <B2C の token>（grant_type=password・橋渡しユーザーのメール/パスワード）→ access_token
type CpEnvName = 'production' | 'sandbox';
const ENV_PRESETS: Record<CpEnvName, { base: string; openidUrl: string; scopeBase: string }> = {
  production: {
    base: 'https://api.cyber-port.net',
    openidUrl: 'https://mlitcyberport.b2clogin.com/mlitcyberport.onmicrosoft.com/oauth2/v2.0/token?p=b2c_1_cyberport_ropc_auth',
    scopeBase: 'https://mlitcyberport.onmicrosoft.com/cyberport.api',
  },
  sandbox: {
    base: 'https://api-sandbox.cyber-port.net',
    openidUrl: 'https://mlitcyberport.b2clogin.com/mlitcyberport.onmicrosoft.com/oauth2/v2.0/token?p=b2c_1_sandboxcp_ropc_auth',
    scopeBase: 'https://mlitcyberport.onmicrosoft.com/sandboxcp.api',
  },
};

type CpConfig = {
  env: CpEnvName; base: string; clientTokenUrl: string; openidUrl: string; openidScope: string; writeScope: string; organizationId: string;
  clientId: string; clientSecret: string; appId: string; userEmail: string; userPassword: string;
};

// 貼り付けで混ざりがちな前後の空白・引用符を取り除く（ID・URL 用）。
function cleanVal(v: unknown): string {
  return String(v == null ? '' : v).trim().replace(/^["'‘’“”]+|["'‘’“”]+$/g, '').trim();
}

// secrets（環境変数）から設定を作る。省略したものは、環境（CP_ENV）に応じた公式の既定値になる。
//   CP_ENV=sandbox で検証環境。CP_BASE_URL / CP_TOKEN_URL / CP_OPENID_URL / CP_OPENID_SCOPE で個別に上書きできる。
//   スコープの既定は「読み取り（read）」だけ（write は要求しない＝万一トークンが漏れても読み取りまで）。
function resolveConfig(get: (k: string) => string | undefined): CpConfig {
  const env: CpEnvName = cleanVal(get('CP_ENV')).toLowerCase() === 'sandbox' ? 'sandbox' : 'production';
  const pre = ENV_PRESETS[env];
  const base = (cleanVal(get('CP_BASE_URL')) || pre.base).replace(/\/+$/, '');
  return {
    env,
    base,
    clientTokenUrl: cleanVal(get('CP_TOKEN_URL')) || base + '/Token',
    openidUrl: cleanVal(get('CP_OPENID_URL')) || pre.openidUrl,
    openidScope: cleanVal(get('CP_OPENID_SCOPE')) || 'openid ' + pre.scopeBase + '/read',
    // 書き込み（取引の作成）のときだけ使うスコープ。読み取り用のトークンとは別に取る（読み取りは read のまま）。
    writeScope: cleanVal(get('CP_OPENID_SCOPE_WRITE')) || 'openid ' + pre.scopeBase + '/read ' + pre.scopeBase + '/write',
    // 取引を作る組織の ID（サイバーポートの「会社を管理する」＞組織）。秘密ではないが、画面からは変えられないようサーバー側で持つ。
    organizationId: cleanVal(get('CP_ORGANIZATION_ID')),
    clientId: cleanVal(get('CP_CLIENT_ID')),
    clientSecret: cleanVal(get('CP_CLIENT_SECRET')),
    appId: cleanVal(get('CP_APP_ID')),
    userEmail: cleanVal(get('CP_USER_EMAIL')),
    userPassword: String(get('CP_USER_PASSWORD') ?? '').replace(/^\s+|\s+$/g, ''), // パスワードは前後の空白だけ除く（引用符は中身かもしれない）
  };
}

// x-www-form-urlencoded の本文（空白は + に・記号は %XX に）
function formBody(o: Record<string, string>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) sp.append(k, v);
  return sp.toString();
}

// トークン応答から、使うトークンと有効期限を取り出す（access_token、または旧来の token）。
// 期限は expires_in（秒）→ JWT の exp → 既定 5 分 の順。1 分早めに切れたことにする。
function tokenFromResponse(j: Record<string, unknown>, nowMs: number): { token: string; exp: number } | null {
  const token = typeof j.access_token === 'string' && j.access_token ? j.access_token : typeof j.token === 'string' ? j.token : '';
  if (!token) return null;
  const ei = Number(j.expires_in);
  const exp = Number.isFinite(ei) && ei > 0 ? nowMs + Math.max(ei * 1000 - 60_000, ei * 500) : tokenExpiryMs(token, nowMs);
  return { token, exp };
}

// 合言葉の比較（長さが違ってもかかる時間が変わらないようにする）。空どうしは一致にしない。
function safeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i % a.length) ^ b.charCodeAt(i % b.length));
  return diff === 0;
}

// ============================================================
// 書き込み（第 1 段：取引の作成だけ）。通すのは決まった 1 つの操作だけで、任意のパスは呼べない。
//   POST /API/v2/Trades/Create（organizationId・tradeType・tradeName）
//   画面から来た値はここで形を確かめ、必要な項目だけで送る本文を作り直す（余計な項目は捨てる）。
// ============================================================
function writeOpPath(op: unknown): string | null {
  return op === 'trade_create' ? '/API/v2/Trades/Create' : null;
}
const ORG_ID_RE = /^[A-Za-z0-9_-]{1,20}$/;

function cleanTradeName(raw: unknown): string {
  return String(raw == null ? '' : raw).normalize('NFKC').replace(/[\s\u3000]+/g, ' ').trim();
}

function validateTradeCreate(input: unknown, organizationId: string):
  { ok: true; body: { organizationId: string; tradeType: 'Export' | 'Import'; tradeName: string } } | { ok: false; reason: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, reason: '送る内容が正しくありません' };
  const o = input as Record<string, unknown>;
  if (!ORG_ID_RE.test(organizationId)) return { ok: false, reason: '取引を作る組織 ID（CP_ORGANIZATION_ID）が未設定か、形が正しくありません' };
  const tradeType = o.tradeType === 'Export' || o.tradeType === 'Import' ? o.tradeType : null;
  if (!tradeType) return { ok: false, reason: '取引の種別は Export（輸出）か Import（輸入）です' };
  const tradeName = cleanTradeName(o.tradeName);
  if (!tradeName) return { ok: false, reason: '取引名（基幹 REF#）が空です' };
  if (tradeName.length > 100) return { ok: false, reason: '取引名は 100 文字までです' };
  if (/[\u0000-\u001f\u007f<>]/.test(tradeName)) return { ok: false, reason: '取引名に使えない文字が入っています' };
  // 番号の頭（EXP／IMP）と種別が食い違うものは作らない（取り違えの防止）
  const head = tradeName.slice(0, 3).toUpperCase();
  if ((head === 'EXP' && tradeType !== 'Export') || (head === 'IMP' && tradeType !== 'Import')) {
    return { ok: false, reason: '取引名の頭（' + head + '）と種別（' + tradeType + '）が合いません' };
  }
  return { ok: true, body: { organizationId, tradeType, tradeName } };
}

// 取引の一覧（Trades/Search の応答）から、同じ取引名・取引番号のものを探す（大文字小文字・空白は無視）。
function findSameTrade(data: unknown, name: string): { tradeNo: string; tradeName: string } | null {
  const list = Array.isArray(data) ? data : (data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items) ? (data as { items: unknown[] }).items : []);
  const key = (v: unknown) => cleanTradeName(v).replace(/ /g, '').toUpperCase();
  const k = key(name);
  for (const x of list) {
    if (!x || typeof x !== 'object') continue;
    const t = x as Record<string, unknown>;
    if (key(t.tradeName) === k || key(t.tradeNo) === k) return { tradeNo: String(t.tradeNo ?? ''), tradeName: String(t.tradeName ?? '') };
  }
  return null;
}

// ============================================================
// 書き込み（第 2 段：帳票の提出で、取引の記録へ本船・ブッキング・B/L・コンテナ番号を入れる・管理者だけ）
//   通すのは 2 種類の帳票（船積依頼書／ブッキング依頼書）の Create／Lock／Update／Submit／Unlock だけ。
//   パスはここで決める（画面からは種類のキーと番号だけを受け取る）。
// ============================================================
//   ctnAll/ctnList＝コンテナの並びの置き場（帳票ごとに名前がちがう）。輸入指図書（UL270）は 2026-12 に追加。
const REPORT_TYPES: Record<string, { seg: string; key: string; name: string; ctn: boolean; ctnAll?: string; ctnList?: string }> = {
  si: { seg: 'ShippingInstructions', key: 'shippingInstruction', name: '船積依頼書（SI）', ctn: true, ctnAll: 'containerWithSpecificationStatusReeferAndVgmsAll', ctnList: 'containerWithSpecificationStatusReeferAndVgms' },
  bkr: { seg: 'BookingRequests', key: 'bookingRequest', name: 'ブッキング依頼書', ctn: false },
  ii: { seg: 'ImportInstructions', key: 'importInstruction', name: '輸入指図書', ctn: true, ctnAll: 'containerWithAllDetailsAll', ctnList: 'containerWithAllDetails' },
};
type ReportStep = 'create' | 'get' | 'lock' | 'update' | 'submit' | 'unlock';
function reportOpPath(type: string, step: ReportStep, reportId = ''): string | null {
  const t = REPORT_TYPES[type];
  if (!t) return null;
  const base = '/API/v2/Reports/' + t.seg + '/';
  if (step === 'create') return base + 'Create';
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(reportId)) return null;
  const word = { get: 'Get', lock: 'Lock', update: 'Update', submit: 'Submit', unlock: 'Unlock' }[step];
  return base + word + '/' + reportId;
}

const REP_NO_RE = /^[A-Z0-9][A-Z0-9 ./_-]{0,39}$/;
const REP_CTN_RE = /^[A-Z]{4}\d{7}$/;
type ReportKeys = { vesselName: string; voyageNo: string; bookingNo: string; blNo: string; containers: string[] };
function cleanNo(raw: unknown): string {
  return String(raw == null ? '' : raw).normalize('NFKC').toUpperCase().replace(/[\s　]+/g, ' ').trim();
}

function validateReportKeys(input: unknown, allowEmpty = false):
  { ok: true; type: string; tradeNo: string; keys: ReportKeys } | { ok: false; reason: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, reason: '送る内容が正しくありません' };
  const o = input as Record<string, unknown>;
  const type = typeof o.reportType === 'string' && REPORT_TYPES[o.reportType] ? o.reportType : '';
  if (!type) return { ok: false, reason: '帳票の種類は 船積依頼書（si）・ブッキング依頼書（bkr）・輸入指図書（ii）のどれかです' };
  const tradeNo = cleanNo(o.tradeNo).replace(/ /g, '');
  if (!/^[A-Z0-9_-]{4,40}$/.test(tradeNo)) return { ok: false, reason: '取引番号の形が正しくありません' };
  const vesselName = cleanNo(o.vesselName), voyageNo = cleanNo(o.voyageNo).replace(/ /g, '');
  const bookingNo = cleanNo(o.bookingNo).replace(/ /g, ''), blNo = cleanNo(o.blNo).replace(/ /g, '');
  if (vesselName && (vesselName.length > 40 || !/^[A-Z0-9][A-Z0-9 .'&()/-]*$/.test(vesselName))) return { ok: false, reason: '本船名は英数字で 40 文字までです' };
  for (const [v, label] of [[voyageNo, '航海番号'], [bookingNo, 'ブッキング番号'], [blNo, 'B/L 番号']] as const) {
    if (v && !REP_NO_RE.test(v)) return { ok: false, reason: label + 'は英数字で 40 文字までです' };
  }
  const raw = Array.isArray(o.containers) ? o.containers : String(o.containers ?? '').split(/[\s,、;]+/);
  const containers = [...new Set(raw.map((x) => cleanNo(x).replace(/ /g, '')).filter(Boolean))];
  const bad = containers.filter((c) => !REP_CTN_RE.test(c));
  if (bad.length) return { ok: false, reason: 'コンテナ番号の形が違います（英字4文字＋数字7桁）：' + bad.slice(0, 3).join('、') };
  if (containers.length > 30) return { ok: false, reason: 'コンテナ番号は 30 本までです' };
  if (!REPORT_TYPES[type].ctn && containers.length) return { ok: false, reason: 'ブッキング依頼書にはコンテナ番号を入れられません（船積依頼書を使ってください）' };
  if (!REPORT_TYPES[type].ctn && blNo) return { ok: false, reason: 'ブッキング依頼書には B/L 番号を入れられません' };
  if (!allowEmpty && !vesselName && !voyageNo && !bookingNo && !blNo && !containers.length) return { ok: false, reason: '書き込む番号が 1 つもありません' };
  return { ok: true, type, tradeNo, keys: { vesselName, voyageNo, bookingNo, blNo, containers } };
}

const repArr = (x: unknown): unknown[] => Array.isArray(x) ? x : (x && typeof x === 'object' && Array.isArray((x as { items?: unknown }).items) ? (x as { items: unknown[] }).items : []);
const repGv = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((a, k) => (a && typeof a === 'object' ? (a as Record<string, unknown>)[k] : undefined), o);

// 取引のパートナーのうち、自社以外の組織（いれば提出は止める＝相手に届くため）
function otherPartners(data: unknown, organizationId: string): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  for (const p of repArr(data)) {
    const id = String(repGv(p, 'organization.organizationId') ?? '');
    if (!id || id === organizationId) continue;
    out.push({ id, name: String(repGv(p, 'organization.organizationName') ?? repGv(p, 'organization.organizationNameEn') ?? id) });
  }
  return out;
}

// 取引の帳票の一覧から、その種類の帳票を探す（いちばん新しい 1 件）。他社が編集中なら editingByOther
function findReport(data: unknown, type: string, organizationId: string):
  { reportId: string; editingByOther: boolean; editingBySelf: boolean; applyType: string } | null {
  const seg = REPORT_TYPES[type]?.seg;
  if (!seg) return null;
  let best: { reportId: string; editingByOther: boolean; editingBySelf: boolean; applyType: string; at: string } | null = null;
  for (const r of repArr(data)) {
    const path = String(repGv(r, 'inReport.reportType.apiPath') ?? '');
    if (path.split('/').filter(Boolean).pop() !== seg) continue;
    const reportId = String(repGv(r, 'inReport.reportId') ?? '');
    if (!reportId) continue;
    const editOrg = String(repGv(r, 'editing.byPartner.organization.organizationId') ?? '');
    const at = String(repGv(r, 'updated.at') ?? repGv(r, 'created.at') ?? '');
    const ed = !!repGv(r, 'isEditing');
    const cand = { reportId, editingByOther: ed && !!editOrg && editOrg !== organizationId, editingBySelf: ed && editOrg === organizationId, applyType: String(repGv(r, 'applyType') ?? ''), at };
    if (!best || cand.at > best.at) best = cand;
  }
  return best ? { reportId: best.reportId, editingByOther: best.editingByOther, editingBySelf: best.editingBySelf, applyType: best.applyType } : null;
}

// 帳票の中身へ番号を入れる（入れる値があるところだけ・ほかの項目はそのまま）。変えた項目の一覧も返す
function applyKeysToReport(obj: unknown, type: string, k: ReportKeys): { body: Record<string, unknown>; changed: string[] } {
  const body = (obj && typeof obj === 'object' && !Array.isArray(obj)) ? JSON.parse(JSON.stringify(obj)) as Record<string, unknown> : {};
  const changed: string[] = [];
  const setIn = (o: Record<string, unknown>, field: string, v: string, label: string) => {
    if (!v) return;
    if (String(o[field] ?? '') !== v) { o[field] = v; changed.push(label + '：' + v); }
  };
  const vessel = (body.vessel && typeof body.vessel === 'object') ? body.vessel as Record<string, unknown> : (body.vessel = {}) as Record<string, unknown>;
  setIn(vessel, 'vesselName', k.vesselName, '本船名');
  setIn(vessel, 'voyageNo', k.voyageNo, '航海番号');
  setIn(vessel, 'bookingNo', k.bookingNo, 'ブッキング番号');
  if (REPORT_TYPES[type]?.ctn) {
    if (k.blNo) {
      const bl = (body.billOfLadingDetail && typeof body.billOfLadingDetail === 'object') ? body.billOfLadingDetail as Record<string, unknown> : (body.billOfLadingDetail = {}) as Record<string, unknown>;
      setIn(bl, 'blNo', k.blNo, 'B/L 番号');
    }
    if (k.containers.length) {
      const allKey = REPORT_TYPES[type].ctnAll as string, listKey = REPORT_TYPES[type].ctnList as string;
      const all = (body[allKey] && typeof body[allKey] === 'object') ? body[allKey] as Record<string, unknown> : (body[allKey] = {}) as Record<string, unknown>;
      const list = Array.isArray(all[listKey]) ? all[listKey] as Record<string, unknown>[] : [];
      const have = new Set(list.map((x) => cleanNo(repGv(x, 'container.containerNo')).replace(/ /g, '')));
      for (const c of k.containers) {
        if (have.has(c)) continue;
        list.push({ container: { containerNo: c } }); have.add(c); changed.push('コンテナ番号：' + c);
      }
      all[listKey] = list;
      all.totalNumberOfContainers = list.length;
    }
  }
  return { body, changed };
}

// ============================================================
// 船積依頼書（SI）の中身を書く（2026-12・第 2 段の続き）
//   画面（js/ship-doc-ai.js）で AI が読み、人が確かめて保存した SI の内容を、サイバーポートの船積依頼書へ入れる。
//   入れる値があるところだけ書き換える（空の項目はいまの値をそのまま残す）。貨物の行は丸ごと置き換え、
//   コンテナはコンテナ番号ごとに合わせる（いまの帳票にしか無いコンテナは残す）。変わる所は「前 → 後」で返す。
// ============================================================
type SiParty = { name: string; address: string };
type SiDoc = {
  shipper: SiParty; consignee: SiParty; notify: SiParty;
  carrier: string; vessel: string; voyage: string; bookingNo: string; blNo: string;
  placeOfReceipt: string; pol: string; pod: string; placeOfDelivery: string; finalDestination: string; freightTerm: string;
  goods: { marks: string; description: string; packages: string; packageType: string; grossKg: string; cbm: string; hs: string }[];
  containers: { no: string; seal: string; size: string }[];
  total: { packages: string; packageType: string; grossKg: string; cbm: string };
};
const siStr = (v: unknown, n: number) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/\t/g, ' ').trim().slice(0, n);
const siOne = (v: unknown, n: number) => siStr(v, n).replace(/\s*\n\s*/g, ' ');
const siNum = (v: unknown) => { const t = siOne(v, 30).replace(/[,\s]/g, ''); return /^\d+(\.\d+)?$/.test(t) ? t : ''; };
// 画面から来た SI（形を確かめる。足りない所は空にする）
function cleanSiDoc(raw: unknown): SiDoc | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const party = (v: unknown): SiParty => { const p = (v && typeof v === 'object') ? v as Record<string, unknown> : {}; return { name: siOne(p.name, 160), address: siStr(p.address, 400) }; };
  const arr = (v: unknown) => Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Record<string, unknown>[] : [];
  const t = (o.total && typeof o.total === 'object') ? o.total as Record<string, unknown> : {};
  const ft = siOne(o.freightTerm, 20).toLowerCase();
  return {
    shipper: party(o.shipper), consignee: party(o.consignee), notify: party(o.notify),
    carrier: siOne(o.carrier, 120), vessel: cleanNo(o.vessel).slice(0, 40), voyage: cleanNo(o.voyage).replace(/ /g, '').slice(0, 20),
    bookingNo: cleanNo(o.bookingNo).replace(/ /g, '').slice(0, 40), blNo: cleanNo(o.blNo).replace(/ /g, '').slice(0, 40),
    placeOfReceipt: siOne(o.placeOfReceipt, 80), pol: siOne(o.pol, 80), pod: siOne(o.pod, 80), placeOfDelivery: siOne(o.placeOfDelivery, 80), finalDestination: siOne(o.finalDestination, 80),
    freightTerm: ft === 'prepaid' || ft === 'collect' ? ft : '',
    goods: arr(o.goods).slice(0, 60).map((g) => ({ marks: siStr(g.marks, 600), description: siStr(g.description, 600), packages: siNum(g.packages), packageType: siOne(g.packageType, 20).toUpperCase(), grossKg: siNum(g.grossKg), cbm: siNum(g.cbm), hs: siOne(g.hs, 20).replace(/[^\d.]/g, '') }))
      .filter((g) => g.marks || g.description || g.packages || g.grossKg || g.cbm),
    containers: arr(o.containers).slice(0, 60).map((c) => ({ no: cleanNo(c.no).replace(/ /g, ''), seal: cleanNo(c.seal).replace(/ /g, '').slice(0, 30), size: cleanNo(c.size).replace(/ /g, '').slice(0, 8) }))
      .filter((c) => REP_CTN_RE.test(c.no)),
    total: { packages: siNum(t.packages), packageType: siOne(t.packageType, 20).toUpperCase(), grossKg: siNum(t.grossKg), cbm: siNum(t.cbm) },
  };
}
// 送られた SI の検査（書くものが 1 つも無い・形の違うコンテナ番号は断る）
function validateSiDoc(raw: unknown): { ok: true; doc: SiDoc } | { ok: false; reason: string } {
  const d = cleanSiDoc(raw);
  if (!d) return { ok: false, reason: 'SI の内容がありません' };
  const bad = (Array.isArray((raw as Record<string, unknown>).containers) ? (raw as Record<string, unknown>).containers as Record<string, unknown>[] : [])
    .map((c) => cleanNo(c && c.no).replace(/ /g, '')).filter((n) => n && !REP_CTN_RE.test(n));
  if (bad.length) return { ok: false, reason: 'コンテナ番号の形が違います（英字4文字＋数字7桁）：' + bad.slice(0, 3).join('、') };
  const any = d.shipper.name || d.consignee.name || d.notify.name || d.vessel || d.pol || d.pod || d.goods.length || d.containers.length;
  if (!any) return { ok: false, reason: 'SI に書き込める項目がありません' };
  return { ok: true, doc: d };
}
// 英字だけの文字は英語の欄（…En）へ、日本語を含む文字は日本語の欄へ
const siIsAscii = (v: string) => /^[\x20-\x7E\n]*$/.test(v);
const siShort = (v: unknown) => { const t = String(v ?? '').replace(/\s*\n\s*/g, ' / '); return t.length > 60 ? t.slice(0, 59) + '…' : t; };
function applySiDocToReport(obj: unknown, d: SiDoc): { body: Record<string, unknown>; changed: string[] } {
  const body = (obj && typeof obj === 'object' && !Array.isArray(obj)) ? JSON.parse(JSON.stringify(obj)) as Record<string, unknown> : {};
  const changed: string[] = [];
  const sub = (o: Record<string, unknown>, k: string) => (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) ? o[k] as Record<string, unknown> : (o[k] = {}) as Record<string, unknown>;
  const setIn = (o: Record<string, unknown>, field: string, v: unknown, label: string) => {
    if (v === '' || v == null) return;
    const before = o[field];
    if (JSON.stringify(before ?? '') === JSON.stringify(v)) return;
    o[field] = v;
    changed.push(label + '：' + (before === undefined || before === null || before === '' ? '（空）' : siShort(before)) + ' → ' + siShort(v));
  };
  // 会社（名前と住所）。住所は 1 つの文のまま「番地、建物など」の欄へ（都道府県などに分けない）
  const party = (o: Record<string, unknown>, p: SiParty, label: string) => {
    if (p.name) setIn(o, siIsAscii(p.name) ? 'companyNameEn' : 'companyName', p.name, label + '・会社名');
    if (p.address) setIn(sub(o, 'address'), siIsAscii(p.address) ? 'addressLineEn' : 'addressLine', p.address, label + '・住所');
  };
  if (d.shipper.name || d.shipper.address) party(sub(body, 'shipper'), d.shipper, '荷送人');
  if (d.consignee.name || d.consignee.address) party(sub(body, 'consignee'), d.consignee, '荷受人');
  if (d.notify.name || d.notify.address) {
    const list = Array.isArray(body.notifyParties) ? body.notifyParties as Record<string, unknown>[] : (body.notifyParties = []) as Record<string, unknown>[];
    if (!list[0] || typeof list[0] !== 'object') list[0] = {};
    party(list[0], d.notify, '着荷通知先');
  }
  if (d.carrier) setIn(sub(body, 'oceanCarrier'), siIsAscii(d.carrier) ? 'companyNameEn' : 'companyName', d.carrier, '船社');
  const vs = sub(body, 'vessel');
  setIn(vs, 'vesselName', d.vessel, '本船名');
  setIn(vs, 'voyageNo', d.voyage, '航海番号');
  setIn(vs, 'bookingNo', d.bookingNo, 'ブッキング番号');
  if (d.pol) setIn(sub(vs, 'portOfLoading'), 'portName', d.pol, '積港');
  if (d.pod) setIn(sub(vs, 'portOfDischarge'), 'portName', d.pod, '揚港');
  if (d.placeOfReceipt || d.placeOfDelivery || d.finalDestination) {
    const ct = sub(body, 'cargoTransfer');
    if (d.placeOfReceipt) setIn(sub(ct, 'placeOfReceipt'), 'portName', d.placeOfReceipt, '荷受地');
    if (d.placeOfDelivery) setIn(sub(ct, 'placeOfDelivery'), 'portName', d.placeOfDelivery, '荷渡地');
    if (d.finalDestination) setIn(sub(ct, 'finalDestination'), 'portName', d.finalDestination, '最終仕向地');
  }
  if (d.freightTerm) setIn(sub(body, 'contract'), 'seaFreightPaymentTerms', d.freightTerm.toUpperCase(), '海上運賃の支払い');
  if (d.blNo) setIn(sub(body, 'billOfLadingDetail'), 'blNo', d.blNo, 'B/L 番号');
  // 貨物の合計
  const t = d.total;
  if (t.packages || t.grossKg || t.cbm || d.goods.length) {
    const sg = sub(body, 'summaryOfGoods');
    if (d.goods[0] && d.goods[0].description) setIn(sg, 'name', d.goods[0].description.split('\n')[0].slice(0, 120), '商品サマリ・品名');
    const hs0 = d.goods.map((g) => g.hs).find(Boolean); if (hs0) setIn(sg, 'hsCodeRepresentative', hs0, '商品サマリ・HS コード');
    if (t.packages) setIn(sg, 'totalPackage', { type: t.packageType || (sg.totalPackage as Record<string, unknown> | undefined)?.type || '', quantity: Math.round(Number(t.packages)) }, '合計の個数');
    if (t.grossKg) setIn(sg, 'totalGrossWeight', { weight: Number(t.grossKg), unit: 'KGM' }, '合計の総重量（kg）');
    if (t.cbm) setIn(sg, 'totalVolume', { volume: Number(t.cbm), unit: 'MTQ' }, '合計の容積（m3）');
  }
  // 貨物の行は丸ごと置き換える（行の数がちがうと合わせ方が決められないため）
  if (d.goods.length) {
    const next = d.goods.map((g, i) => {
      const gp: Record<string, unknown> = { descriptionOfGoodsNo: String(i + 1) };
      if (g.marks) gp.markAndNumber = g.marks;
      if (g.description) gp.name = g.description;
      if (g.grossKg) gp.grossWeight = { weight: Number(g.grossKg), unit: 'KGM' };
      if (g.cbm) gp.volume = { volume: Number(g.cbm), unit: 'MTQ' };
      const row: Record<string, unknown> = { goodsProfile: gp };
      if (g.hs) row.hsCode = g.hs;
      if (g.packages) row.package = { type: g.packageType, quantity: Math.round(Number(g.packages)) };
      return row;
    });
    const before = Array.isArray(body.descriptionOfGoods) ? body.descriptionOfGoods as unknown[] : [];
    if (JSON.stringify(before) !== JSON.stringify(next)) {
      body.descriptionOfGoods = next;
      changed.push('貨物の行：' + (before.length ? before.length + ' 行' : '（空）') + ' → ' + next.length + ' 行（' + next.map((r) => String(((r.goodsProfile as Record<string, unknown>).name ?? '')).split('\n')[0]).filter(Boolean).slice(0, 3).join('、') + '）');
    }
  }
  // コンテナはコンテナ番号ごと（シール番号を入れる。サイズの書き方はサイバーポートのコードが分からないため入れない）
  if (d.containers.length) {
    const allKey = 'containerWithSpecificationStatusReeferAndVgmsAll', listKey = 'containerWithSpecificationStatusReeferAndVgms';
    const all = sub(body, allKey);
    const list = Array.isArray(all[listKey]) ? all[listKey] as Record<string, unknown>[] : [];
    for (const c of d.containers) {
      let row = list.find((x) => cleanNo(repGv(x, 'container.containerNo')).replace(/ /g, '') === c.no);
      if (!row) { row = { container: { containerNo: c.no } }; list.push(row); changed.push('コンテナ番号：（なし） → ' + c.no); }
      if (c.seal) {
        const st = sub(row, 'containerStatus');
        const cur = Array.isArray(st.sealNo) ? (st.sealNo as unknown[]).map(String) : [];
        if (!cur.includes(c.seal)) { const before = cur.join(' '); st.sealNo = cur.concat([c.seal]); changed.push('シール番号（' + c.no + '）：' + (before || '（空）') + ' → ' + (st.sealNo as string[]).join(' ')); }
      }
    }
    all[listKey] = list;
    all.totalNumberOfContainers = list.length;
  }
  return { body, changed };
}

// ============================================================
// 帳票の「すべての項目」を書く（2026-12・船積依頼書 UL040／輸入指図書 UL270）
//   画面（js/ship-doc-ai.js）の「📚 すべての項目」で入れた値は、{ 'contract.incoterms': 'FOB', 'notifyParties[1].companyName': '…' } の形で届く。
//   書いてよい項目・形・長さ・選択肢は cp-fields.ts（公式の API の説明書から scripts/build-cp-fields.js で作る）。
//   ・説明書に無い項目・形の違う値は断る（何も書かない）。空の値は書かない（いまの値を残す）。
//   ・日時は画面の日本時間（YYYY-MM-DDTHH:mm）を UTC（…Z）にする。日付は YYYY-MM-DD。
//   ・重さ・容積・温度を入れて単位が空なら、単位を KGM・MTQ・CEL にする。
//   ・船積依頼書のコンテナの並びの番号 i は、画面の「コンテナ」の表の i 行目のコンテナ番号の行（無ければ末尾に足す）。
// ============================================================
type CpItem = { path: string; segs: (string | number)[]; value: unknown; label: string; pattern: string };
const CP_MAX_ITEMS = 800, CP_MAX_INDEX = 60;
const cpPattern = (p: string) => p.replace(/\[\d+\]/g, '[]');
function cpSegs(p: string): (string | number)[] | null {
  const out: (string | number)[] = [];
  for (const part of p.split('.')) {
    const m = /^([A-Za-z][A-Za-z0-9]*)((?:\[\d{1,2}\])*)$/.exec(part);
    if (!m) return null;
    out.push(m[1]);
    for (const x of m[2].match(/\d+/g) || []) { const n = Number(x); if (n >= CP_MAX_INDEX) return null; out.push(n); }
  }
  return out;
}
// 日本時間の「2026-12-24T12:00」→ UTC の「2026-12-24T03:00:00Z」
function cpJstToUtc(v: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(v);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5], +(m[6] || 0));
  const d = new Date(t);
  if (isNaN(t) || d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2100) return null;
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}
function cpValue(def: [string, number, string[] | 0, number, string], raw: unknown): { ok: true; v: unknown } | { ok: false; why: string } {
  const [t, max, enm, dp] = def;
  const s = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n').trim();
  if (t === 'number' || t === 'integer') {
    const x = s.replace(/[,\s]/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(x)) return { ok: false, why: '数字ではありません' };
    const n = Number(x);
    if (t === 'integer' && !Number.isInteger(n)) return { ok: false, why: '整数ではありません' };
    if (dp >= 0 && (x.split('.')[1] || '').length > dp) return { ok: false, why: '小数は ' + dp + ' 桁までです' };
    return { ok: true, v: n };
  }
  if (t === 'boolean') {
    if (s === 'true' || s === 'false') return { ok: true, v: s === 'true' };
    return { ok: false, why: 'はい／いいえで選んでください' };
  }
  if (t === 'datetime') { const u = cpJstToUtc(s); return u ? { ok: true, v: u } : { ok: false, why: '日時の形が違います' }; }
  if (t === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(s) ? { ok: true, v: s } : { ok: false, why: '日付の形が違います' };
  if (t === 'list') {
    const a = s.split(/[\s,、]+/).filter(Boolean);
    if (a.length > 6) return { ok: false, why: '6 つまでです' };
    if (max && a.some((x) => x.length > max)) return { ok: false, why: max + ' 文字までです' };
    return { ok: true, v: a };
  }
  if (enm && !enm.includes(s)) return { ok: false, why: '選べる値ではありません' };
  if (max && s.length > max) return { ok: false, why: max + ' 文字までです' };
  if (s.length > 2000) return { ok: false, why: '長すぎます' };
  return { ok: true, v: s };
}
function validateCpMap(type: string, raw: unknown): { ok: true; items: CpItem[] } | { ok: false; reason: string } {
  if (raw == null) return { ok: true, items: [] };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: '項目の値の形が正しくありません' };
  const defs = CP_FIELDS[type];
  if (!defs) return { ok: false, reason: 'この帳票には項目の値を書けません' };
  const items: CpItem[] = [];
  for (const [path, val] of Object.entries(raw as Record<string, unknown>)) {
    if (val === '' || val == null) continue;
    const pattern = cpPattern(path), def = defs[pattern], segs = cpSegs(path);
    if (!def || !segs) return { ok: false, reason: '帳票に無い項目です：' + path.slice(0, 120) };
    const r = cpValue(def, val);
    if (!r.ok) return { ok: false, reason: def[4] + '：' + r.why };
    if (r.v === '' || (Array.isArray(r.v) && !r.v.length)) continue;
    items.push({ path, segs, value: r.v, label: def[4], pattern });
    if (items.length > CP_MAX_ITEMS) return { ok: false, reason: '項目が多すぎます' };
  }
  return { ok: true, items };
}
const CP_UNIT: Record<string, string> = { weight: 'KGM', mass: 'KGM', volume: 'MTQ', temperature: 'CEL' };
function applyCpToReport(obj: unknown, type: string, items: CpItem[], ctnNos: string[] = []): { body: Record<string, unknown>; changed: string[] } {
  const body = (obj && typeof obj === 'object' && !Array.isArray(obj)) ? JSON.parse(JSON.stringify(obj)) as Record<string, unknown> : {};
  const changed: string[] = [];
  const t = REPORT_TYPES[type], defs = CP_FIELDS[type] || {};
  const ctnList = t && t.ctnAll && t.ctnList ? t.ctnAll + '.' + t.ctnList : '';
  const extra = new Map<number, number>();   // 船積依頼書：画面の行 i（コンテナ番号なし）→ 帳票の並びの位置
  const fmtIdx = (segs: (string | number)[]) => segs.map((x) => typeof x === 'number' ? '[' + (x + 1) + ']' : x).join('.');
  for (const it of items) {
    let cur: Record<string, unknown> | unknown[] = body;
    let segs = it.segs.slice(), tail = '';
    // コンテナの並び：番号 i → コンテナ番号で合わせる（船積依頼書のとき）
    if (type === 'si' && ctnList && it.pattern.startsWith(ctnList + '[]') && typeof segs[2] === 'number') {
      const all = (body[t.ctnAll as string] && typeof body[t.ctnAll as string] === 'object') ? body[t.ctnAll as string] as Record<string, unknown> : (body[t.ctnAll as string] = {}) as Record<string, unknown>;
      const list = Array.isArray(all[t.ctnList as string]) ? all[t.ctnList as string] as Record<string, unknown>[] : (all[t.ctnList as string] = []) as Record<string, unknown>[];
      const i = segs[2] as number, no = ctnNos[i];
      let k = no ? list.findIndex((x) => cleanNo(repGv(x, 'container.containerNo')).replace(/ /g, '') === no) : -1;
      if (k < 0 && no) { list.push({ container: { containerNo: no } }); k = list.length - 1; }
      if (k < 0) { if (!extra.has(i)) { list.push({}); extra.set(i, list.length - 1); } k = extra.get(i) as number; }
      segs = [segs[0], segs[1], k].concat(segs.slice(3));
      tail = no ? '（' + no + '）' : '';
    }
    for (let j = 0; j < segs.length - 1; j++) {
      const s = segs[j], nextIsIdx = typeof segs[j + 1] === 'number';
      const holder = cur as Record<string, unknown> & unknown[];
      let nx = (holder as Record<string | number, unknown>)[s as string];
      if (nextIsIdx) { if (!Array.isArray(nx)) { nx = []; (holder as Record<string | number, unknown>)[s as string] = nx; } }
      else if (!nx || typeof nx !== 'object' || Array.isArray(nx)) { nx = {}; (holder as Record<string | number, unknown>)[s as string] = nx; }
      if (Array.isArray(nx) && typeof segs[j + 1] === 'number') { while (nx.length <= (segs[j + 1] as number)) nx.push(typeof segs[j + 2] === 'number' ? [] : {}); }
      cur = nx as Record<string, unknown>;
    }
    const last = segs[segs.length - 1] as string, holder = cur as Record<string, unknown>;
    const before = holder[last];
    if (JSON.stringify(before ?? '') !== JSON.stringify(it.value)) {
      holder[last] = it.value;
      const b = before === undefined || before === null || before === '' ? '（空）' : siShort(Array.isArray(before) ? before.join(' ') : before);
      const a = siShort(Array.isArray(it.value) ? (it.value as unknown[]).join(' ') : it.value);
      const idx = it.segs.some((x) => typeof x === 'number') ? '［' + it.segs.filter((x) => typeof x === 'number').map((x) => (x as number) + 1).join('-') + '］' : '';
      changed.push(it.label + idx + tail + '：' + b + ' → ' + a);
    }
    // 単位が空なら決まった単位を入れる
    const unitKey = CP_UNIT[last];
    if (unitKey && typeof it.value === 'number' && (holder.unit == null || holder.unit === '')) {
      const up = it.pattern.replace(/[^.]+$/, 'unit'), ud = defs[up];
      if (ud && (!ud[2] || (ud[2] as string[]).includes(unitKey)) && !items.some((x) => x.pattern === up && fmtIdx(x.segs).replace(/[^.]+$/, '') === fmtIdx(it.segs).replace(/[^.]+$/, ''))) {
        holder.unit = unitKey;
      }
    }
  }
  if (ctnList && t.ctnAll && t.ctnList) {
    const all = body[t.ctnAll] as Record<string, unknown> | undefined;
    if (all && Array.isArray(all[t.ctnList]) && !items.some((x) => x.pattern === t.ctnAll + '.totalNumberOfContainers')) all.totalNumberOfContainers = (all[t.ctnList] as unknown[]).length;
  }
  return { body, changed };
}
// ======== logic.ts ここまで ========

// ======== watch.ts（動静の自動確認の判断・実行器）ここから ========
// ============================================================
// 動静の自動確認（cp-watch）の「判断」部分。
//   ・外には出ない純粋な関数（COLINS の応答 → 注目項目の写し → 前回との差 → 終わりの判定）
//   ・1 回分の確認を進める実行器 runWatchBatch（通信と保存は外から渡す＝試験では偽物に差し替える）
// Deno（Edge Function）と Node（scripts/cp-tests/cp-watch-test.mjs）の両方で動かして試験する。
// ※ 型の注釈だけを使い、enum など Node で動かせない書き方はしない。
// ※ 読み取りだけ。サイバーポートへ書き込む処理は一切ない。
// 設計：docs/サイバーポート動静自動確認_ロードマップ.md
// ============================================================

type Dir = 'import' | 'export';
type Level = 'over' | 'warn' | 'ok' | 'none';
type Sev = 'alert' | 'warn' | 'info';

// 「写し」の 1 項目（スナップショット）。val は元の文字のまま（日時は ISO か 日付だけ）
interface Item {
  k: string;            // 同じ項目を前回と照らすための印（例：c:ABCD1234567:pickupDueAt）
  scope: string;        // 何についての項目か（例：コンテナ ABCD1234567／本船 EVER GIVEN 123W）
  label: string;        // 項目名（例：搬出期限）
  val: string | null;   // 値（無ければ null）
  cat: 'date' | 'flag' | 'text';
  dl?: boolean;         // 期限の項目（過ぎる・近いを警告する）
  plan?: boolean;       // 予定の項目（ずれたら知らせる）
}

interface Change {
  k: string; scope: string; label: string;
  from: string | null; to: string | null;
  kind: 'new' | 'changed' | 'cleared';
  sev: Sev; note?: string;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const JST = 9 * HOUR;

// ---------- 小さな道具 ----------
function g(o: unknown, path: string): unknown {
  let v: unknown = o;
  for (const k of String(path).split('.')) {
    v = v == null || typeof v !== 'object' ? undefined : (v as Record<string, unknown>)[k];
  }
  return v;
}
function str(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  const s = String(v).trim();
  return s === '' ? null : s;
}

// 日時の読み取り。届く形は 2 通り：UTC の ISO（2026-11-12T00:00:00Z）と、日付だけ（20261109 / 2026-11-09）。
// 日付だけのものは日本の日付（その日の 0 時）として扱う。読めない値は null。
function parseMs(v: unknown): number | null {
  const s = str(v);
  if (!s) return null;
  let m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(s);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]) - JST;
  m = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.exec(s);
  if (m) {
    const t = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : s.replace(' ', 'T') + 'Z');
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

// 期限の色分け（画面と同じ考え方）：過ぎた＝over・48時間以内＝warn
function levelOf(dueMs: number | null, nowMs: number): Level {
  if (dueMs == null) return 'none';
  if (nowMs > dueMs) return 'over';
  if (dueMs - nowMs <= 48 * HOUR) return 'warn';
  return 'ok';
}

// ---------- ① COLINS の応答 → 注目項目の写し ----------
function item(k: string, scope: string, label: string, v: unknown, cat: Item['cat'], extra: Partial<Item> = {}): Item {
  return Object.assign({ k, scope, label, val: str(v), cat }, extra) as Item;
}

// コンテナ 1 件ぶん
function containerItems(rec: unknown, dir: Dir): Item[] {
  const no = str(g(rec, 'container.containerNo')) || '(番号なし)';
  const scope = 'コンテナ ' + no;
  const I = (f: string, label: string, path: string, cat: Item['cat'], extra: Partial<Item> = {}) =>
    item('c:' + no + ':' + f, scope, label, g(rec, path), cat, extra);
  if (dir === 'export') {
    return [
      I('customs', '通関', 'containerStatus.customClearanceStatus', 'text'),
      I('shipOk', '船積可否', 'shipmentAvailability', 'flag'),
      I('emptyOut', '空コン搬出（実績）', 'emptyContainerPickup.actualAt', 'date'),
      I('delivSched', '実入り搬入（予定）', 'loadedContainerDelivery.scheduledAt', 'date', { plan: true }),
      I('delivAct', '実入り搬入（実績）', 'loadedContainerDelivery.actualAt', 'date'),
      I('gateIn', 'ゲートイン', 'gateInDate', 'date'),
      I('handling', '荷役日', 'loadingUnloadingDate', 'date', { plan: true }),
      I('shipDate', '船積日', 'shipmentDate', 'date'),
    ];
  }
  return [
    I('customs', '通関', 'containerStatus.customClearanceStatus', 'text'),
    I('inspect', '検査状況', 'inspectionStatus', 'flag'),
    I('doAcq', 'DO入手', 'doAcquisition', 'flag'),
    I('outOk', '搬出可否', 'outboundAvailability', 'flag'),
    I('pickAvail', '搬出可能', 'loadedContainerPickup.availableAt', 'date', { plan: true }),
    I('pickDue', '搬出期限', 'loadedContainerPickup.dueAt', 'date', { dl: true }),
    I('pickAct', '搬出（実績）', 'loadedContainerPickup.actualAt', 'date'),
    I('cyIn', 'CY搬入', 'cyCarryInDate', 'date'),
    I('gateOut', 'ゲートアウト', 'gateOutDate', 'date'),
    I('retDue', '返却期限', 'emptyContainerReturn.dueAt', 'date', { dl: true }),
    I('retAct', '返却（実績）', 'emptyContainerReturn.actualAt', 'date'),
  ];
}

// 港のオブジェクト（vessel.portOfLoading など）1 つぶん
function portItems(vk: string, scope: string, tag: string, p: unknown, want: ('eta' | 'ata' | 'etd' | 'atd')[]): Item[] {
  if (!p || typeof p !== 'object') return [];
  const name = str(g(p, 'portName')) || str(g(p, 'portCode')) || '';
  const out: Item[] = [];
  const map: Record<string, [string, string, boolean]> = {
    eta: ['estimatedTimeOfArrival', '入港 予定(ETA)', true], ata: ['actualTimeOfArrival', '入港 実績(ATA)', false],
    etd: ['estimatedTimeOfDeparture', '出港 予定(ETD)', true], atd: ['actualTimeOfDeparture', '出港 実績(ATD)', false],
  };
  for (const w of want) {
    const [path, label, plan] = map[w];
    out.push(item(vk + ':' + tag + ':' + w, scope, (name ? name + ' ' : '') + label, g(p, path), 'date', plan ? { plan: true } : {}));
  }
  return out;
}

// 本船の写し。rec は「コンテナの応答の vessel を含む記録」か「本船の動静の記録」のどちらでもよい。
// 本船の動静の記録（cargoTransfer などを持つもの）のときは、CY オープン／カットなどもあわせて拾う。
function vesselItems(rec: unknown): Item[] {
  const v = g(rec, 'vessel');
  if (!v || typeof v !== 'object') return [];
  const name = str(g(v, 'vesselName')) || '(本船名なし)';
  const voy = str(g(v, 'voyageNo')) || '';
  const vk = 'v:' + name + '|' + voy;
  const scope = '本船 ' + name + (voy ? ' ' + voy : '');
  const out: Item[] = [];
  out.push(...portItems(vk, scope, 'pol', g(v, 'portOfLoading'), ['etd', 'atd']));
  out.push(...portItems(vk, scope, 'pod', g(v, 'portOfDischarge'), ['eta', 'ata']));
  const tr = g(v, 'transhipVessels');
  if (Array.isArray(tr)) {
    tr.forEach((t, i) => {
      const tn = (str(g(t, 'vesselName')) || '積替本船' + (i + 1)) + ' ' + (str(g(t, 'voyageNo')) || '');
      out.push(...portItems(vk, scope + '／積替 ' + tn.trim(), 'tr' + i + 'pod', g(t, 'portOfDischarge'), ['eta', 'ata']));
    });
  }
  const I = (f: string, label: string, path: string, extra: Partial<Item> = {}) => {
    const val = g(rec, path);
    if (val === undefined) return;       // この記録に無い項目は拾わない（コンテナ側の vessel には無い）
    out.push(item(vk + ':' + f, scope, label, val, 'date', extra));
  };
  I('cyOpen', 'CYオープン', 'cargoTransfer.cyOpenAt');
  I('cyCut', 'CYカット', 'cargoTransfer.cyCutAt', { dl: true, plan: true });
  I('cfsCut', 'CFSカット', 'cargoTransfer.cfsCutAt', { dl: true, plan: true });
  I('hdlSched', '荷役開始（予定）', 'cargoHandling.scheduleAt', { plan: true });
  I('hdlAct', '荷役開始（実績）', 'cargoHandling.actualAt');
  return out;
}

// 同じ k の項目は 1 つにまとめる（コンテナ間で同じ本船が重なるため）。先に入れたものを優先するが、
// 先のものが空で後のものに値があるときは、値のある方を使う。
function uniqItems(list: Item[]): Item[] {
  const at = new Map<string, number>(); const out: Item[] = [];
  for (const it of list) {
    const i = at.get(it.k);
    if (i == null) { at.set(it.k, out.length); out.push(it); }
    else if (out[i].val == null && it.val != null) out[i] = it;
  }
  return out;
}

// ---------- ② 前回との差 ----------
const isDueLabel = (it: Item) => it.dl === true;
function diffItems(prev: Item[] | null, next: Item[], nowMs: number): Change[] {
  if (!prev) return [];                  // 初回は「基準」を作るだけ（変化とは数えない）
  const before = new Map(prev.map((x) => [x.k, x]));
  const out: Change[] = [];
  for (const n of next) {
    const p = before.get(n.k);
    const from = p ? p.val : null;
    if (from === n.val) continue;
    const kind: Change['kind'] = from == null ? 'new' : n.val == null ? 'cleared' : 'changed';
    let sev: Sev = 'info'; let note: string | undefined;
    if (n.cat === 'date') {
      const a = parseMs(from), b = parseMs(n.val);
      if (kind === 'changed' && a != null && b != null) {
        const d = b - a;
        const h = Math.round(Math.abs(d) / HOUR);
        if (n.plan || n.dl) {
          // 予定・期限が動いた：1 日以上のずれは警告
          if (Math.abs(d) >= DAY) sev = 'warn';
          note = (d > 0 ? '＋' : '－') + (h >= 48 ? Math.round(h / 24) + '日' : h + '時間');
        }
      }
      if (n.dl && b != null) {
        const lv = levelOf(b, nowMs);
        if (lv === 'over') { sev = 'alert'; note = '期限超過'; }
        else if (lv === 'warn') { sev = 'warn'; note = note ? note + '・48時間以内' : '48時間以内'; }
      }
      if (kind === 'cleared') sev = 'warn';
    } else if (n.cat === 'flag') {
      sev = 'warn';                       // 可否・入手などの状態が変わった
    } else {
      sev = kind === 'cleared' ? 'warn' : 'info';
    }
    out.push({ k: n.k, scope: n.scope, label: n.label, from, to: n.val, kind, sev, note });
  }
  return out;
}

// いちばん近い（または過ぎた）期限。確認の優先順位に使う（無ければ null）
function urgentAt(items: Item[], nowMs: number): string | null {
  let best: number | null = null;
  for (const it of items) {
    if (!isDueLabel(it)) continue;
    const ms = parseMs(it.val);
    if (ms == null) continue;
    if (levelOf(ms, nowMs) === 'ok' && ms - nowMs > 7 * DAY) continue; // 1 週間より先は急がない
    if (best == null || ms < best) best = ms;
  }
  return best == null ? null : new Date(best).toISOString();
}

// ---------- ③ 追跡の終わりの判定 ----------
interface EndResult { state: 'active' | 'done' | 'ask'; note: string | null; }

// 最終の荷揚港（積み替えがあれば最後の積替本船の荷揚港）
function finalArrival(vessel: unknown): { name: string; eta: string | null; ata: string | null } | null {
  if (!vessel || typeof vessel !== 'object') return null;
  let p: unknown = g(vessel, 'portOfDischarge');
  const tr = g(vessel, 'transhipVessels');
  if (Array.isArray(tr) && tr.length) {
    const last = g(tr[tr.length - 1], 'portOfDischarge');
    if (last && typeof last === 'object') p = last;
  }
  if (!p || typeof p !== 'object') return null;
  return {
    name: str(g(p, 'portName')) || str(g(p, 'portCode')) || '',
    eta: str(g(p, 'estimatedTimeOfArrival')), ata: str(g(p, 'actualTimeOfArrival')),
  };
}

// 輸入：すべてのコンテナの返却実績がそろったら終了。
// 輸出：荷揚港（最終）の入港実績が確認できたら終了。実績が無いまま ETA を askAfterDays 日過ぎたら「確認の知らせ」。
function evaluateEnd(dir: Dir, containers: unknown[], nowMs: number, askAfterDays = 3): EndResult {
  if (!containers.length) return { state: 'active', note: null };
  if (dir === 'import') {
    const all = containers.every((c) => str(g(c, 'emptyContainerReturn.actualAt')) != null);
    return all ? { state: 'done', note: 'コンテナの返却を確認しました' } : { state: 'active', note: null };
  }
  const arr = containers.map((c) => finalArrival(g(c, 'vessel'))).filter((a): a is NonNullable<typeof a> => a != null);
  if (!arr.length) return { state: 'active', note: null };
  if (arr.every((a) => a.ata != null)) {
    return { state: 'done', note: (arr[0].name ? arr[0].name + ' ' : '') + 'への入港（実績）を確認しました' };
  }
  const pending = arr.filter((a) => a.ata == null);
  const late = pending.every((a) => { const e = parseMs(a.eta); return e != null && nowMs > e + askAfterDays * DAY; });
  if (late) return { state: 'ask', note: '入港予定を過ぎて' + askAfterDays + '日たちましたが、入港の実績を確認できません。終了しますか？' };
  return { state: 'active', note: null };
}

// ---------- ④ 1 回分の確認（実行器） ----------
interface WatchTarget {
  preset_id: string;
  direction: Dir;
  bl_no: string | null;
  booking_no: string | null;
  container_nos: string[] | null;
  snapshot: Item[] | null;
  consecutive_errors: number;
  state?: 'active' | 'done' | 'ask';
  state_note?: string | null;
  ask_snooze_until?: string | null;   // 「もう少し追う」を選んだとき、この時刻まで確認の知らせを止める
  source?: string | null;             // case（見積の案件）／trade（サイバーポートの取引）／container
  trade_no?: string | null;           // 取引番号（source='trade'）
}
// 取引から取り直した手がかり（変わったものだけ保存する）
interface TargetKeys { bl_no: string | null; booking_no: string | null; container_nos: string[]; }
interface TargetResult {
  preset_id: string;
  ok: boolean;
  status: 'ok' | 'nodata' | 'error';
  items: Item[] | null;          // 新しい写し（失敗・該当なしのときは null＝前回のまま）
  changes: Change[];
  state: 'active' | 'done' | 'ask';
  state_note: string | null;
  urgent_at: string | null;
  error: string | null;
  checked_at: string;
  calls: number;
  keys?: TargetKeys | null;      // 取引から手がかりを取り直したとき（保存先の列を書き換える）
}
interface WatchDeps {
  pick(n: number): Promise<WatchTarget[]>;
  // 許可リストを通ったパスだけを呼ぶ（cp-proxy の callGet）。失敗は例外（code・message を持つ）
  get(path: string, query: Record<string, unknown>): Promise<unknown>;
  save(r: TargetResult): Promise<void>;
  now(): number;
  stopAt?: number;     // この時刻（ms）を過ぎたら、残りの案件は確認せず次の回に回す（実行時間の上限対策）
}
interface BatchSummary { picked: number; ok: number; nodata: number; failed: number; changed: number; calls: number; skipped: number; saveErrors: number; }

function errText(e: unknown): string {
  const o = e as { code?: string; message?: string; extra?: { upstreamStatus?: number } };
  const parts = [o?.code, o?.extra?.upstreamStatus ? String(o.extra.upstreamStatus) : '', o?.message].filter(Boolean);
  return truncate(parts.join(' / ') || '不明なエラー', 200);
}
const asArray = (d: unknown): unknown[] => (Array.isArray(d) ? d : d && typeof d === 'object' && Array.isArray((d as { items?: unknown[] }).items) ? (d as { items: unknown[] }).items : []);

// 取引の探し方：輸入＝B/L番号（まとめて 1 回）／輸出＝ブッキング番号（まとめて 1 回）。無ければコンテナ番号ごと（最大 10 本）。
// 「(DIRECT)」「-」「TBA」のように数字を 1 つも含まない値は、番号ではなく空欄の代わりの文字なので手がかりにしない
function keyNo(raw: unknown): string {
  const v = normalizeNo(raw);
  return /\d/.test(v) ? v : '';
}
function ctnQueries(t: WatchTarget): Record<string, unknown>[] {
  return (t.container_nos || []).map((c) => normalizeNo(c)).filter((c) => /^[A-Z]{4}\d{7}$/.test(c)).slice(0, 10).map((c) => ({ containerNo: c }));
}
function containerQueries(t: WatchTarget): Record<string, unknown>[] {
  const bl = keyNo(t.bl_no), bk = keyNo(t.booking_no);
  if (t.direction === 'import' && bl) return [{ blNoList: [bl] }];
  if (t.direction === 'export' && bk) return [{ bookingNoList: [bk] }];
  return ctnQueries(t);
}
// B/L・ブッキング番号で 0 件だったとき、コンテナ番号で探し直す（COLINS に B/L・ブッキングが載っていないことがあるため）
function fallbackQueries(t: WatchTarget, used: Record<string, unknown>[]): Record<string, unknown>[] {
  if (!used.length || 'containerNo' in used[0]) return [];
  return ctnQueries(t);
}

// ---------- 手がかりの自動補完（取引番号 → B/L・ブッキング・コンテナ番号） ----------
// 取引の追跡（source='trade'）で、主な手がかり（輸入＝B/L 番号・輸出＝ブッキング番号）が空のとき、
// サイバーポートの取引（Trades/Search・Trades/GetContainers）から取り直す。読み取りだけ・許可リストの範囲。
const CTN_RE = /^[A-Z]{4}\d{7}$/;
function scanContainers(o: unknown, out: Set<string> = new Set(), depth = 0): Set<string> {
  if (o == null || depth > 8) return out;
  if (typeof o === 'string') { const v = normalizeNo(o); if (CTN_RE.test(v)) out.add(v); }
  else if (Array.isArray(o)) o.forEach((x) => scanContainers(x, out, depth + 1));
  else if (typeof o === 'object') Object.values(o as Record<string, unknown>).forEach((x) => scanContainers(x, out, depth + 1));
  return out;
}
const firstStr = (o: unknown, paths: string[]): string | null => { for (const p of paths) { const v = keyNo(str(g(o, p))); if (v) return v; } return null; };
function needsKeys(t: WatchTarget): boolean {
  if (t.source !== 'trade' || !normalizeNo(t.trade_no)) return false;
  return t.direction === 'export' ? !keyNo(t.booking_no) : !keyNo(t.bl_no);
}
// 取引を探して手がかりを返す（見つからなければ null）。いまの手がかりは消さず、足りない分だけ足す
async function keysFromTrade(deps: Pick<WatchDeps, 'get'>, t: WatchTarget, count: () => void): Promise<TargetKeys | null> {
  const no = normalizeNo(t.trade_no);
  count();
  const list = asArray(await deps.get('/API/v2/Trades/Search', { keyword: no }));
  const tr = list.find((x) => normalizeNo(str(g(x, 'tradeNo'))) === no);
  if (!tr) return null;
  const ctns = scanContainers(tr);
  try { count(); scanContainers(await deps.get('/API/v2/Trades/GetContainers/' + encodeURIComponent(str(g(tr, 'tradeNo')) || no), {}), ctns); } catch (_e) { /* 一覧が取れなくても続ける */ }
  const old = (t.container_nos || []).map((c) => normalizeNo(c)).filter((c) => CTN_RE.test(c));
  const merged = [...new Set([...old, ...ctns])].slice(0, 10);
  return {
    bl_no: keyNo(t.bl_no) || firstStr(tr, ['blNo', 'billOfLadingNo', 'billOfLadingDetail.blNo']),
    booking_no: keyNo(t.booking_no) || firstStr(tr, ['bookingNo', 'bookingNumber', 'booking.bookingNo']),
    container_nos: merged,
  };
}
const sameKeys = (t: WatchTarget, k: TargetKeys) => (normalizeNo(t.bl_no) || null) === k.bl_no && (normalizeNo(t.booking_no) || null) === k.booking_no
  && JSON.stringify((t.container_nos || []).map((c) => normalizeNo(c))) === JSON.stringify(k.container_nos);

async function runWatchBatch(deps: WatchDeps, n: number): Promise<BatchSummary> {
  const sum: BatchSummary = { picked: 0, ok: 0, nodata: 0, failed: 0, changed: 0, calls: 0, skipped: 0, saveErrors: 0 };
  const targets = await deps.pick(n);
  sum.picked = targets.length;
  const vesselCache = new Map<string, Promise<unknown | null>>();   // 同じ港・同じ本船は 1 回だけ呼ぶ
  for (const t of targets) {
    const nowMs = deps.now();
    if (deps.stopAt != null && nowMs > deps.stopAt) { sum.skipped++; continue; }   // 時間切れ：次の回に回す（保存もしない）
    const r: TargetResult = {
      preset_id: t.preset_id, ok: false, status: 'error', items: null, changes: [], state: 'active', state_note: null,
      urgent_at: null, error: null, checked_at: new Date(nowMs).toISOString(), calls: 0,
    };
    try {
      if (needsKeys(t)) {
        try {
          const k = await keysFromTrade(deps, t, () => { r.calls++; sum.calls++; });
          if (k && !sameKeys(t, k)) { r.keys = k; Object.assign(t, { bl_no: k.bl_no, booking_no: k.booking_no, container_nos: k.container_nos }); }
        } catch (_e) { /* 取引が取れなくても、いまの手がかりで確認を続ける */ }
      }
      const qs = containerQueries(t);
      if (!qs.length && t.source === 'trade') {   // 取引にまだ B/L・コンテナが載っていない＝失敗ではなく「待ち」
        r.ok = true; r.status = 'nodata'; r.state_note = '取引に B/L・ブッキング・コンテナ番号がまだ登録されていません（次の確認で取り直します）';
        sum.nodata++;
        try { await deps.save(r); } catch (_e) { sum.saveErrors++; }
        continue;
      }
      if (!qs.length) throw Object.assign(new Error('照合キー（B/L番号・ブッキング番号・コンテナ番号）が入っていません'), { code: 'no_keys' });
      const prefix = '/API/v2/ColinsViewers/Get' + (t.direction === 'export' ? 'Export' : 'Import');
      const recs: unknown[] = [];
      for (const q of qs) { r.calls++; sum.calls++; recs.push(...asArray(await deps.get(prefix + 'Containers', q))); }
      if (!recs.length) {
        for (const q of fallbackQueries(t, qs)) { r.calls++; sum.calls++; recs.push(...asArray(await deps.get(prefix + 'Containers', q))); }
      }
      if (!recs.length) {
        r.ok = true; r.status = 'nodata'; r.state_note = 'COLINS に該当するコンテナがまだありません';
        sum.nodata++;
      } else {
        let items: Item[] = [];
        for (const rec of recs) items.push(...containerItems(rec, t.direction), ...vesselItems(rec));
        // 本船の動静（CY オープン／カットなど）：コンテナ側の本船の港と本船名・航海番号で探す（同じ本船は 1 回だけ）
        const seen = new Set<string>();
        for (const rec of recs) {
          const v = g(rec, 'vessel');
          const port = str(g(v, t.direction === 'export' ? 'portOfLoading.portCode' : 'portOfDischarge.portCode'));
          const name = str(g(v, 'vesselName')), voy = str(g(v, 'voyageNo'));
          if (!port || !name) continue;
          const key = port + '|' + name + '|' + (voy || '');
          if (seen.has(key)) continue; seen.add(key);
          let p = vesselCache.get(key);
          if (!p) {
            const q: Record<string, unknown> = { vesselName: name }; if (voy) q.voyageNo = voy;
            r.calls++; sum.calls++;
            p = deps.get(prefix + 'Vessels/' + encodeURIComponent(port), q).then((d) => {
              const list = asArray(d);
              return list.find((x) => str(g(x, 'vessel.vesselName')) === name && (!voy || str(g(x, 'vessel.voyageNo')) === voy)) ?? null;
            }).catch(() => null);   // 本船の動静が取れなくても、コンテナの確認は続ける
            vesselCache.set(key, p);
          }
          const vrec = await p;
          if (vrec) items.push(...vesselItems(vrec));
        }
        items = uniqItems(items);
        r.items = items;
        r.changes = diffItems(t.snapshot, items, nowMs);
        r.urgent_at = urgentAt(items, nowMs);
        const end = evaluateEnd(t.direction, recs, nowMs);
        r.state = end.state; r.state_note = end.note;
        // 「もう少し追う」を選んだ案件は、その時刻まで終了の確認を出さない
        const snooze = parseMs(t.ask_snooze_until);
        if (end.state === 'ask' && snooze != null && nowMs < snooze) { r.state = 'active'; r.state_note = null; }
        r.ok = true; r.status = 'ok';
        sum.ok++;
        if (r.changes.length) sum.changed++;
      }
    } catch (e) {
      r.ok = false; r.status = 'error'; r.error = errText(e);
      sum.failed++;
    }
    try { await deps.save(r); } catch (_e) { sum.saveErrors++; }   // 1 件の保存失敗で、残りの案件の確認を止めない
  }
  return sum;
}
// ======== watch.ts ここまで ========

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const MAX_BODY = 1_000_000; // 相手の応答は 1MB まで（大きすぎる応答は返さない）
const MAX_ATTEMPTS = 3;     // 通信エラー／相手先のエラーは最大 3 回まで（指数バックオフ）

// ---------- 共通：CORS ----------
// 許可するアクセス元は、呼び出しのたびに読む（起動時の 1 回だけだと、あとから secrets を直しても反映されないため）。
// 余計な引用符・空白・末尾の / は parseOrigins が取り除く。許可されないときは、記録（ログ）に理由を残す。
function corsFor(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const list = parseOrigins(Deno.env.get('CP_ALLOWED_ORIGINS'));
  const ok = isOriginAllowed(origin, list);
  if (origin && !ok) {
    console.warn(JSON.stringify({ event: 'cors_blocked', origin, allowed: list.length ? list : '(未設定: localhostだけ許可)' }));
  }
  return {
    'Access-Control-Allow-Origin': ok ? origin : 'null',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsFor(req), 'Content-Type': 'application/json' } });
const fail = (req: Request, status: number, code: string, message: string, extra: Record<string, unknown> = {}) =>
  json(req, { ok: false, error: code, message, ...extra }, status);

// ---------- 本人確認：ログイン中のチームメンバーか ----------
async function authUser(req: Request): Promise<{ email: string; admin: () => Promise<boolean> } | null> {
  const auth = req.headers.get('authorization') ?? '';
  if (!auth.toLowerCase().startsWith('bearer ')) return null;
  const userClient = createClient(SB_URL, SB_ANON, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  });
  const { data, error } = await userClient.auth.getUser(auth.slice(7));
  if (error || !data?.user?.email) return null;
  const { data: isMember, error: e2 } = await userClient.rpc('is_team_member');
  if (e2 || isMember !== true) return null;
  return {
    email: data.user.email.toLowerCase(),
    // 管理者か（書き込みのときだけ確かめる）。画面の出し分けとは別に、ここでも必ず確かめる。
    admin: async () => { const r = await userClient.rpc('get_my_role'); return !r.error && r.data === 'admin'; },
  };
}

// ---------- 設定（鍵は呼び出しのたびに読む＝secrets を更新しても再デプロイ不要） ----------
const cfg = () => resolveConfig((k) => Deno.env.get(k));

class CpError extends Error {
  code: string; status: number; extra: Record<string, unknown>;
  constructor(code: string, status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message); this.code = code; this.status = status; this.extra = extra;
  }
}

// 相手先の応答を読む共通処理（JSON でなくても落ちない）
async function readJson(r: Response): Promise<{ j: Record<string, unknown>; text: string; ctype: string }> {
  const text = await r.text().catch(() => '');
  const ctype = r.headers.get('content-type') ?? '';
  let j: Record<string, unknown> = {};
  try { const x = JSON.parse(text); if (x && typeof x === 'object') j = x as Record<string, unknown>; } catch (_e) { /* JSON でないとき */ }
  return { j, text, ctype };
}
const looksLikeHtml = (ctype: string, text: string) => /html/i.test(ctype) || /^\s*</.test(text);

// ---------- ① システム用トークン（X-Authorization）：client_id / client_secret ----------
//   公式：POST <base>/Token（x-www-form-urlencoded・grant_type=client_credentials）→ access_token（Bearer は付けずにそのまま使う）。
//   CP_TOKEN_URL が旧来の Swagger 用の取得口（…/vendor-auth/token）のときだけ、JSON（clientId/clientSecret）で送り token を受け取る。
let _clientTok: { v: string; exp: number } | null = null;
async function getClientToken(force = false): Promise<string> {
  if (!force && _clientTok && _clientTok.exp > Date.now()) return _clientTok.v;
  const c = cfg();
  if (!c.clientId || !c.clientSecret) throw new CpError('cp_not_configured', 503, 'サイバーポートの接続情報が未設定です（CP_CLIENT_ID / CP_CLIENT_SECRET）');
  const legacy = /\/vendor-auth\/token\/?$/.test(c.clientTokenUrl);
  let r: Response;
  try {
    r = await fetch(c.clientTokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': legacy ? 'application/json' : 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: legacy ? JSON.stringify({ clientId: c.clientId, clientSecret: c.clientSecret })
        : formBody({ grant_type: 'client_credentials', client_id: c.clientId, client_secret: c.clientSecret }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (_e) {
    throw new CpError('token_network', 502, 'システム用トークンの取得先に接続できませんでした（CP_TOKEN_URL・接続先を確認してください）');
  }
  const { j, text, ctype } = await readJson(r);
  const got = r.ok ? tokenFromResponse(j, Date.now()) : null;
  if (!got && looksLikeHtml(ctype, text)) {
    // 取得先が API ではなくウェブページだった（接続情報の間違いではない）
    throw new CpError('token_wrong_endpoint', 502, 'システム用トークンの取得先がAPIではありません（ウェブページが返りました）。取得先（CP_TOKEN_URL）を確認してください', { upstreamStatus: r.status });
  }
  if (!got) {
    // 秘密（client_secret）は送り返さない。相手先の説明（detail / error）だけを短く添える。
    const raw = typeof j.detail === 'string' ? j.detail : typeof j.error === 'string' ? j.error : '';
    const detail = raw ? truncate(raw, 200) : truncate(text, 120);
    const bad = raw === 'invalid_client' || raw === 'invalid_client_credentials';
    const msg = bad
      ? 'client_id / client_secret が正しくありません（invalid_client）。ID とシークレットが同じ組（本番どうし・検証環境どうし）か確認してください'
      : 'システム用トークンを取得できませんでした（' + r.status + '）。client_id / client_secret を確認してください';
    throw new CpError('token_failed', 502, msg, { upstreamStatus: r.status, detail });
  }
  _clientTok = { v: got.token, exp: got.exp };
  return got.token;
}

// ---------- ② 利用者用トークン（Authorization: Bearer）：橋渡しユーザーのメール・パスワード ----------
//   公式：POST <B2C の token>（grant_type=password・client_id＝アプリケーションID・scope）→ access_token。
//   スコープは既定で読み取り（read）だけ（logic.ts resolveConfig）。
let _userTok: { v: string; exp: number } | null = null;
let _writeTok: { v: string; exp: number } | null = null;
async function getUserToken(force = false, write = false): Promise<string> {
  const cache = write ? _writeTok : _userTok;
  if (!force && cache && cache.exp > Date.now()) return cache.v;
  const c = cfg();
  if (!c.appId || !c.userEmail || !c.userPassword) {
    throw new CpError('cp_user_not_configured', 503, 'API接続用ユーザーの情報が未設定です（CP_APP_ID / CP_USER_EMAIL / CP_USER_PASSWORD）');
  }
  let r: Response;
  try {
    r = await fetch(c.openidUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: formBody({ grant_type: 'password', client_id: c.appId, username: c.userEmail, password: c.userPassword, response_type: 'token id_token', scope: write ? c.writeScope : c.openidScope }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (_e) {
    throw new CpError('user_token_network', 502, '利用者用トークンの取得先に接続できませんでした（CP_OPENID_URL を確認してください）');
  }
  const { j, text, ctype } = await readJson(r);
  const got = r.ok ? tokenFromResponse(j, Date.now()) : null;
  if (!got && looksLikeHtml(ctype, text)) {
    throw new CpError('user_token_wrong_endpoint', 502, '利用者用トークンの取得先がAPIではありません（ウェブページが返りました）。CP_OPENID_URL を確認してください', { upstreamStatus: r.status });
  }
  if (!got) {
    // B2C のエラー（error と、AADB2C で始まる説明）。パスワードは相手先も返さないが、念のため短く切る。
    const err = typeof j.error === 'string' ? j.error : '';
    const desc = typeof j.error_description === 'string' ? truncate(j.error_description.split(/\r?\n/)[0], 200) : '';
    const detail = [err, desc].filter(Boolean).join(': ') || truncate(text, 120);
    if (write) {
      throw new CpError('write_token_failed', 502,
        '書き込み用のトークンを取得できませんでした（' + r.status + '）。API接続用ユーザーに書き込み（write）の権限があるか、CP_OPENID_SCOPE_WRITE を確認してください',
        { upstreamStatus: r.status, detail });
    }
    throw new CpError('user_token_failed', 502,
      'API接続用ユーザーのトークンを取得できませんでした（' + r.status + '）。アプリケーションID・メールアドレス・パスワードと、そのユーザーがAPI用に登録されているかを確認してください',
      { upstreamStatus: r.status, detail });
  }
  if (write) _writeTok = { v: got.token, exp: got.exp }; else _userTok = { v: got.token, exp: got.exp };
  return got.token;
}

// ---------- 書き込み API を 1 回だけ呼ぶ ----------
// 取引の作成は「やり直すと 2 件できる」おそれがあるため、通信エラー・5xx でも自動ではやり直さない。
// 認証切れ（401＝相手は処理していない）のときだけ、トークンを取り直して 1 回やり直す。
async function callWrite(path: string, payload: unknown, method: 'POST' | 'PATCH' = 'POST', what = '取引'): Promise<{ status: number; data: unknown }> {
  const c = cfg();
  for (let pass = 0; pass < 2; pass++) {
    const clientToken = await getClientToken(pass > 0);
    const userToken = await getUserToken(pass > 0, true);
    let r: Response;
    try {
      r = await fetch(c.base + path, {
        method,
        headers: { 'X-Authorization': clientToken, Authorization: 'Bearer ' + userToken, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (_e) {
      throw new CpError('write_unknown', 502, 'サイバーポートからの返事が届きませんでした。' + what + 'が書き込まれているかもしれないので、もう一度「サイバーポートで確認」してから、やり直してください');
    }
    const text = await r.text().catch(() => '');
    if (r.ok) {
      let data: unknown = null;
      if (text) { try { data = JSON.parse(text); } catch (_e) { data = text; } }
      return { status: r.status, data };
    }
    if (r.status === 401 && pass === 0) { _clientTok = null; _writeTok = null; continue; }
    const cls = classifyStatus(r.status);
    const msg = r.status === 403 ? 'サイバーポートに書き込みを拒否されました（API接続用ユーザー・組織に' + what + 'を書き込む権限があるか確認してください）'
      : r.status >= 500 ? 'サイバーポート側のエラーです。' + what + 'が書き込まれているかもしれないので、もう一度「サイバーポートで確認」してから、やり直してください'
      : r.status === 400 ? 'サイバーポートが内容を受け付けませんでした（' + what + '）'
      : cls.message;
    throw new CpError(r.status >= 500 ? 'write_unknown' : cls.kind, 502, msg, { upstreamStatus: r.status, detail: truncate(text, 300) });
  }
  throw new CpError('upstream_auth', 502, 'サイバーポートに認証を拒否されました');
}

// ---------- 書き込みの記録（だれが・いつ・何を）。表が無くても書き込みそのものは止めない ----------
// 戻り値：記録できたか（できなかったときは理由）。画面にも返して、記録の失敗に気づけるようにする
async function writeLog(row: Record<string, unknown>): Promise<{ logged: boolean; logError?: string }> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!key) {
    console.warn(JSON.stringify({ event: 'write_log_failed', error: 'no_service_key' }));
    return { logged: false, logError: 'サーバーの鍵（SUPABASE_SERVICE_ROLE_KEY）が読めません' };
  }
  try {
    const sb = createClient(SB_URL, key, { auth: { persistSession: false } });
    const r = await sb.from('cp_write_log').insert(row);
    if (r.error) {
      const msg = truncate(String(r.error.message || r.error.code || 'insert_failed'), 200);
      console.warn(JSON.stringify({ event: 'write_log_failed', error: msg, code: r.error.code ?? null }));
      return { logged: false, logError: msg };
    }
    return { logged: true };
  } catch (e) {
    const msg = truncate(String((e as Error)?.message || e), 200);
    console.warn(JSON.stringify({ event: 'write_log_failed', error: msg }));
    return { logged: false, logError: msg };
  }
}

const writeHits = new Map<string, number[]>();
async function handleWrite(req: Request, user: { email: string; admin: () => Promise<boolean> }, body: Record<string, unknown>): Promise<Response> {
  if (body.op === 'report_keys') return await handleReportKeys(req, user, body);
  if (body.op !== 'trade_create' || !writeOpPath(body.op)) return fail(req, 400, 'bad_op', '不明な書き込みです');
  if (!(await user.admin())) return fail(req, 403, 'not_admin', 'サイバーポートへの書き込みは管理者だけができます');
  if (!allowRate(writeHits, user.email, Date.now(), 5, 10 * 60_000)) return fail(req, 429, 'rate_limited', '書き込みが続いています。10 分ほど待ってください');
  const c = cfg();
  const v = validateTradeCreate(body, c.organizationId);
  if (!v.ok) return fail(req, 400, 'bad_input', v.reason);
  const log = { who: user.email, op: 'trade_create', trade_name: v.body.tradeName, trade_type: v.body.tradeType, organization_id: v.body.organizationId };
  // 先に同じ取引名・取引番号の取引が無いかを確かめる（二重に作らない）
  const s = await callGet('/API/v2/Trades/Search' + (buildQuery({ keyword: v.body.tradeName }) as { qs: string }).qs);
  const same = findSameTrade(s.data, v.body.tradeName);
  if (same) {
    const lg = await writeLog({ ...log, ok: false, trade_no: same.tradeNo, error: 'exists' });
    return fail(req, 409, 'exists', 'サイバーポートに同じ取引がすでにあります（取引番号 ' + same.tradeNo + '）', { tradeNo: same.tradeNo, tradeName: same.tradeName, ...lg });
  }
  try {
    const res = await callWrite(writeOpPath('trade_create') as string, v.body);
    const d = (res.data && typeof res.data === 'object' ? res.data : {}) as Record<string, unknown>;
    const tradeNo = String(d.tradeNo ?? '');
    const lg = await writeLog({ ...log, ok: true, trade_no: tradeNo || null, status: res.status });
    console.log(JSON.stringify({ at: new Date().toISOString(), who: user.email, action: 'write', op: 'trade_create', status: res.status, logged: lg.logged }));
    return json(req, { ok: true, op: 'trade_create', status: res.status, data: res.data, tradeNo, ...lg });
  } catch (e) {
    if (e instanceof CpError) await writeLog({ ...log, ok: false, status: (e.extra.upstreamStatus as number) ?? null, error: e.code });
    throw e;
  }
}

// ---------- 帳票の提出で、取引の記録へ番号を入れる（管理者だけ）----------
//   ①取引のパートナーに自社以外がいたら止める（提出すると相手に届くため）
//   ②同じ種類の帳票があればそれをロックして使う／無ければ作る
//   ③中身を取り、番号だけ差し替えて保存（Update）→ 提出（Submit）
//   途中で止まったら、ロックを外す（Unlock）。dry:true は①②と変更の見込みだけ返す（書き込まない）
async function handleReportKeys(req: Request, user: { email: string; admin: () => Promise<boolean> }, body: Record<string, unknown>): Promise<Response> {
  if (!(await user.admin())) return fail(req, 403, 'not_admin', 'サイバーポートへの書き込みは管理者だけができます');
  const dry = body.dry === true;
  if (!dry && !allowRate(writeHits, user.email, Date.now(), 5, 10 * 60_000)) return fail(req, 429, 'rate_limited', '書き込みが続いています。10 分ほど待ってください');
  const c = cfg();
  if (!ORG_ID_RE.test(c.organizationId)) return fail(req, 503, 'cp_not_configured', '組織 ID（CP_ORGANIZATION_ID）が未設定か、形が正しくありません');
  // SI の中身（js/ship-doc-ai.js で読んで確かめたもの）も書くとき：body.si（船積依頼書だけ）
  const hasSi = body.si != null;
  if (hasSi && body.reportType !== 'si') return fail(req, 400, 'bad_input', 'SI の内容は船積依頼書にだけ書けます');
  const sv = hasSi ? validateSiDoc(body.si) : null;
  if (sv && !sv.ok) return fail(req, 400, 'bad_input', sv.reason);
  const siDoc = sv && sv.ok ? sv.doc : null;
  // 「📚 すべての項目」で入れた値：body.cp（船積依頼書・輸入指図書だけ・書いてよい項目は cp-fields.ts）
  if (body.cp != null && body.reportType !== 'si' && body.reportType !== 'ii') return fail(req, 400, 'bad_input', '項目の値は船積依頼書・輸入指図書にだけ書けます');
  const cv = validateCpMap(String(body.reportType || ''), body.cp);
  if (!cv.ok) return fail(req, 400, 'bad_input', cv.reason);
  const cpItems = cv.items;
  const v = validateReportKeys(body, !!siDoc || cpItems.length > 0);
  if (!v.ok) return fail(req, 400, 'bad_input', v.reason);
  const planOf = (obj: unknown) => {
    const a = applyKeysToReport(obj, v.type, v.keys);
    let out = a;
    if (siDoc) { const b = applySiDocToReport(out.body, siDoc); out = { body: b.body, changed: out.changed.concat(b.changed) }; }
    if (cpItems.length) { const c = applyCpToReport(out.body, v.type, cpItems, siDoc ? siDoc.containers.map((x) => x.no) : []); out = { body: c.body, changed: out.changed.concat(c.changed) }; }
    return out;
  };
  const t = REPORT_TYPES[v.type], org = c.organizationId, tn = encodeURIComponent(v.tradeNo);
  const pr = await callGet('/API/v2/Trades/Partners/GetList/' + tn);
  const others = otherPartners(pr.data, org);
  if (others.length) {
    return fail(req, 409, 'has_partners', 'この取引には自社以外の組織（' + others.map((o) => o.name).slice(0, 3).join('、') + '）が加わっています。提出すると相手に届くため、いまは書き込めません', { partners: others });
  }
  const list = await callGet('/API/v2/Trades/Reports/GetList/' + tn);
  const found = findReport(list.data, v.type, org);
  if (found?.editingByOther) return fail(req, 409, 'editing_by_other', 'この帳票はほかの組織が編集中です');
  if (found?.editingBySelf) return fail(req, 409, 'editing_by_self', 'この帳票は自社のだれかが編集中（ロック中）です。サイバーポートの画面で編集を終えてから、やり直してください');
  let current: unknown = {};
  if (found) {
    const g = await callGet(reportOpPath(v.type, 'get', found.reportId) as string);
    current = (g.data && typeof g.data === 'object') ? (g.data as Record<string, unknown>)[t.key] : {};
  }
  const plan = planOf(current);
  if (dry) {
    return json(req, { ok: true, dry: true, reportType: v.type, reportName: t.name, tradeNo: v.tradeNo, existing: found ? { reportId: found.reportId, applyType: found.applyType } : null, changed: plan.changed });
  }
  if (found && !plan.changed.length) return json(req, { ok: true, op: 'report_keys', noChange: true, reportId: found.reportId, changed: [] });
  const log = { who: user.email, op: 'report_keys', trade_name: t.name, trade_type: v.type, organization_id: org, trade_no: v.tradeNo };
  let reportId = found?.reportId || '', stage = 'create', locked = false;
  try {
    let obj: unknown = current;
    if (found) {
      stage = 'lock';
      await callWrite(reportOpPath(v.type, 'lock', reportId) as string, { organizationId: org }, 'PATCH', '帳票');
      locked = true;
      // ロックしたあとに中身を取り直す（調べたあとに変わっていても上書きしないように）
      stage = 'get';
      const g2 = await callGet(reportOpPath(v.type, 'get', reportId) as string);
      obj = (g2.data && typeof g2.data === 'object') ? (g2.data as Record<string, unknown>)[t.key] : {};
    } else {
      const cr = await callWrite(reportOpPath(v.type, 'create') as string, { organizationId: org, tradeNo: v.tradeNo, bookingNo: v.keys.bookingNo || undefined, blNo: t.ctn ? (v.keys.blNo || undefined) : undefined, message: 'フォワーダー支援から作成' }, 'POST', '帳票');
      const d = (cr.data && typeof cr.data === 'object') ? cr.data as Record<string, unknown> : {};
      reportId = String(d.reportId ?? '');
      if (!reportId) throw new CpError('write_unknown', 502, '帳票は作られたかもしれませんが、帳票の番号が返ってきませんでした。サイバーポートの画面で確認してください');
      locked = true;
      obj = d[t.key] ?? {};
    }
    const next = planOf(obj);
    stage = 'update';
    await callWrite(reportOpPath(v.type, 'update', reportId) as string, { organizationId: org, [t.key]: next.body, message: siDoc ? 'フォワーダー支援から SI の内容を更新' : cpItems.length ? 'フォワーダー支援から帳票の項目を更新' : 'フォワーダー支援から番号を更新' }, 'PATCH', '帳票');
    stage = 'submit';
    await callWrite(reportOpPath(v.type, 'submit', reportId) as string, { organizationId: org, message: 'フォワーダー支援から提出' }, 'PATCH', '帳票');
    locked = false;
    const lg = await writeLog({ ...log, ok: true, status: 204, error: null });
    console.log(JSON.stringify({ at: new Date().toISOString(), who: user.email, action: 'write', op: 'report_keys', type: v.type, created: !found, logged: lg.logged }));
    return json(req, { ok: true, op: 'report_keys', reportId, created: !found, reportName: t.name, changed: next.changed, ...lg });
  } catch (e) {
    let unlocked = false;
    if (locked && reportId) {
      try { await callWrite(reportOpPath(v.type, 'unlock', reportId) as string, { organizationId: org }, 'PATCH', '帳票'); unlocked = true; } catch (_e) { /* ロックの解除に失敗しても元のエラーを返す */ }
    }
    const lg = await writeLog({ ...log, ok: false, status: e instanceof CpError ? ((e.extra.upstreamStatus as number) ?? null) : null, error: (e instanceof CpError ? e.code : 'internal') + ':' + stage });
    if (e instanceof CpError) return fail(req, e.status, e.code, e.message + '（段階：' + stage + (reportId ? '・帳票 ' + reportId : '') + (locked ? (unlocked ? '・ロックは外しました' : '・ロックが残っている可能性があります') : '') + '）', { ...e.extra, stage, reportId, ...lg });
    throw e;
  }
}

// ---------- 読み取り API を 1 回呼ぶ（認証切れ 1 回・通信/5xx は最大 3 回まで再試行） ----------
async function callGet(pathAndQuery: string): Promise<{ status: number; data: unknown }> {
  const c = cfg();
  let refreshed = false;
  let lastErr: CpError | null = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const clientToken = await getClientToken();
    const userToken = await getUserToken();
    let r: Response;
    try {
      r = await fetch(c.base + pathAndQuery, {
        method: 'GET',
        // 2 つのヘッダーが両方必要：X-Authorization（システム用・Bearer なし）と Authorization（利用者用・Bearer ＋ 空白 1 つ）
        headers: { 'X-Authorization': clientToken, Authorization: 'Bearer ' + userToken, Accept: 'application/json' },
        signal: AbortSignal.timeout(20_000),
      });
    } catch (_e) {
      lastErr = new CpError('upstream_network', 502, 'サイバーポートに接続できませんでした（通信エラー）');
      if (attempt < MAX_ATTEMPTS - 1) { await new Promise((ok) => setTimeout(ok, backoffMs(attempt))); continue; }
      throw lastErr;
    }
    const text = await r.text().catch(() => '');
    if (r.ok) {
      if (text.length > MAX_BODY) throw new CpError('too_large', 502, '応答が大きすぎます。条件を絞ってください');
      let data: unknown = null;
      if (text) { try { data = JSON.parse(text); } catch (_e) { data = text; } }
      return { status: r.status, data };
    }
    // 認証が切れたかもしれない：トークンを取り直して 1 回だけやり直す（回数は消費しない）
    if ((r.status === 401) && !refreshed) { refreshed = true; _clientTok = null; _userTok = null; attempt--; continue; }
    const cls = classifyStatus(r.status);
    // 相手先のエラーは常に 502 で返す（404 を返すと、ブラウザ側が「この関数が無い」と取り違えるため）。
    // 本当の状態は error（種類）と upstreamStatus で伝える。
    lastErr = new CpError(cls.kind, 502, cls.message, { upstreamStatus: r.status, detail: truncate(text, 300) });
    if (cls.retry && attempt < MAX_ATTEMPTS - 1) { await new Promise((ok) => setTimeout(ok, backoffMs(attempt))); continue; }
    throw lastErr;
  }
  throw lastErr ?? new CpError('upstream_error', 502, 'サイバーポート側のエラーです');
}

// ---------- 予約実行（動静の自動確認）：合言葉を持つ予約からだけ呼ばれる ----------
const WATCH_BUDGET_MS = 100_000; // 1 回の実行は 100 秒まで（残りの案件は次の回に回す）

async function handleWatchRun(req: Request): Promise<Response> {
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_e) { return fail(req, 400, 'bad_json', '送る内容（JSON）が読めません'); }
  if (body.action !== 'watch_run') return fail(req, 400, 'bad_action', '予約実行で使えるのは watch_run だけです');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey) return fail(req, 503, 'watch_not_configured', '予約実行に必要な設定（SUPABASE_SERVICE_ROLE_KEY）がありません');
  const n = Math.max(1, Math.min(10, Math.floor(Number(body.n)) || 5));
  const sb = createClient(SB_URL, serviceKey, { auth: { persistSession: false } });
  const started = Date.now();
  const ins = await sb.from('cp_watch_runs').insert({ started_at: new Date(started).toISOString() }).select('id').single();
  if (ins.error) return fail(req, 503, 'watch_tables_missing', '自動確認の表がありません（docs/sql/cp-watch.sql を実行してください）');
  const runId = (ins.data as { id: number } | null)?.id ?? null;

  const byId = new Map<string, WatchTarget>();
  const deps = {
    pick: async (k: number): Promise<WatchTarget[]> => {
      const r = await sb.rpc('cp_watch_pick', { p_n: k });
      if (r.error) throw new CpError('watch_pick_failed', 500, '確認する案件を選べませんでした（docs/sql/cp-watch.sql を実行してください）');
      const list = (r.data ?? []) as WatchTarget[];
      for (const t of list) byId.set(t.preset_id, t);
      return list;
    },
    get: async (path: string, query: Record<string, unknown>): Promise<unknown> => {
      if (!matchAllowed(path)) throw new CpError('path_not_allowed', 403, 'この API は許可されていません');
      const q = buildQuery(query);
      if (!q.ok) throw new CpError('bad_query', 400, q.reason);
      return (await callGet(path + q.qs)).data;
    },
    save: async (r: TargetResult): Promise<void> => {
      const tg = byId.get(r.preset_id);
      const upd: Record<string, unknown> = {
        last_checked_at: r.checked_at, last_status: r.status, last_error: r.error, updated_at: r.checked_at,
        consecutive_errors: r.status === 'error' ? (tg?.consecutive_errors ?? 0) + 1 : 0,
      };
      if (r.keys) { upd.bl_no = r.keys.bl_no; upd.booking_no = r.keys.booking_no; upd.container_nos = r.keys.container_nos; }   // 取引から取り直した手がかり
      if (r.status === 'ok') {   // 該当なし・失敗のときは前回の写しを残す
        upd.snapshot = r.items; upd.urgent_at = r.urgent_at; upd.state = r.state; upd.state_note = r.state_note;
        if (r.state !== (tg?.state ?? 'active')) upd.state_at = r.checked_at;
      } else if (r.status === 'nodata' && (tg?.state ?? 'active') === 'active') {
        upd.state_note = r.state_note;   // 該当なしの理由（番号がまだ無い／COLINS にまだ無い）を残す
      }
      const u = await sb.from('cp_watch_targets').update(upd).eq('preset_id', r.preset_id);
      if (u.error) throw new Error(truncate(u.error.message, 200));
      const rows: Record<string, unknown>[] = r.changes.slice(0, 200).map((c) => ({
        preset_id: r.preset_id, run_id: runId, detected_at: r.checked_at, k: c.k, scope: c.scope, label: c.label,
        old_val: c.from, new_val: c.to, kind: c.kind, sev: c.sev, note: c.note ?? null,
      }));
      if (r.status === 'ok' && r.state !== 'active') {
        rows.push({ preset_id: r.preset_id, run_id: runId, detected_at: r.checked_at, k: 'state', scope: '追跡',
          label: r.state === 'done' ? '追跡完了' : '終了の確認', old_val: null, new_val: r.state_note, kind: 'state',
          sev: r.state === 'done' ? 'info' : 'warn', note: null });
      }
      if (rows.length) {
        const c = await sb.from('cp_changes').insert(rows);
        if (c.error) throw new Error(truncate(c.error.message, 200));
      }
    },
    now: () => Date.now(),
    stopAt: started + WATCH_BUDGET_MS,
  };

  try {
    const sum = await runWatchBatch(deps, n);
    const note = sum.skipped ? '時間切れで ' + sum.skipped + ' 件を次回に回しました' : sum.saveErrors ? '保存に失敗した案件が ' + sum.saveErrors + ' 件あります' : null;
    await sb.from('cp_watch_runs').update({
      finished_at: new Date().toISOString(), picked: sum.picked, ok: sum.ok, nodata: sum.nodata, failed: sum.failed, changed: sum.changed, calls: sum.calls, note,
    }).eq('id', runId);
    console.log(JSON.stringify({ at: new Date().toISOString(), action: 'watch_run', run: runId, summary: sum }));
    return json(req, { ok: true, run_id: runId, summary: sum });   // 集計は summary にまとめる（sum.ok は「成功した件数」で、応答の ok と名前がぶつかるため）
  } catch (e) {
    const code = e instanceof CpError ? e.code : 'internal';
    const msg = e instanceof CpError ? e.message : '予期しないエラーです';
    await sb.from('cp_watch_runs').update({ finished_at: new Date().toISOString(), note: code + ': ' + truncate(msg, 150) }).eq('id', runId);
    console.log(JSON.stringify({ at: new Date().toISOString(), action: 'watch_run', run: runId, error: code }));
    return fail(req, e instanceof CpError ? e.status : 500, code, msg);
  }
}

// ---------- 入口 ----------
const hits = new Map<string, number[]>();

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsFor(req) });
  if (req.method !== 'POST') return fail(req, 405, 'method', 'POST だけ使えます');

  // 予約実行（動静の自動確認）：合言葉のヘッダーが付いているときだけ。ログイン中の人向けの処理とは完全に分ける。
  const watchSecret = req.headers.get('x-cp-watch-secret');
  if (watchSecret !== null) {
    const expected = Deno.env.get('CP_WATCH_SECRET') ?? '';
    if (expected.length < 24 || !safeEqual(watchSecret, expected)) return fail(req, 401, 'unauthorized', '予約実行の合言葉が正しくありません');
    try { return await handleWatchRun(req); } catch (e) {
      console.error('cp-proxy watch unexpected', e instanceof Error ? e.message : e);
      return fail(req, 500, 'internal', '予期しないエラーです');
    }
  }

  const user = await authUser(req);
  if (!user) return fail(req, 401, 'unauthorized', 'ログインが必要です（チームメンバーのみ使えます）');
  if (!allowRate(hits, user.email, Date.now())) return fail(req, 429, 'rate_limited', '呼び出しが多すぎます。少し待ってください');

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_e) { return fail(req, 400, 'bad_json', '送る内容（JSON）が読めません'); }

  try {
    if (body.action === 'ping') {
      const c = cfg();
      await getClientToken(true); // 取り直して、いまの接続情報で本当に通るか確かめる
      await getUserToken(true);
      console.log(JSON.stringify({ at: new Date().toISOString(), who: user.email, action: 'ping', ok: true }));
      return json(req, {
        ok: true,
        message: 'システム用と利用者用の両方のトークンを取得できました（接続情報・API接続用ユーザーは有効です）',
        env: c.env, apiHost: new URL(c.base).host, tokenHost: new URL(c.clientTokenUrl).host, openidHost: new URL(c.openidUrl).host,
      });
    }
    if (body.action === 'write') return await handleWrite(req, user, body);
    if (body.action === 'get') {
      const name = matchAllowed(body.path);
      if (!name) return fail(req, 403, 'path_not_allowed', 'この API は許可されていません（読み取り用の一部だけ使えます）');
      const q = buildQuery(body.query);
      if (!q.ok) return fail(req, 400, 'bad_query', q.reason);
      const full = withOrgPath(name, body.path as string, cfg().organizationId);
      if (!full) return fail(req, 503, 'cp_not_configured', '組織 ID（CP_ORGANIZATION_ID）が未設定か、形が正しくありません');
      const res = await callGet(full + q.qs);
      console.log(JSON.stringify({ at: new Date().toISOString(), who: user.email, action: 'get', api: name, status: res.status }));
      return json(req, { ok: true, api: name, status: res.status, data: res.data });
    }
    return fail(req, 400, 'bad_action', '不明な操作です');
  } catch (e) {
    if (e instanceof CpError) {
      console.log(JSON.stringify({ at: new Date().toISOString(), who: user.email, action: String(body.action), error: e.code, upstream: e.extra.upstreamStatus ?? null }));
      return fail(req, e.status, e.code, e.message, e.extra);
    }
    console.error('cp-proxy unexpected', e instanceof Error ? e.message : e);
    return fail(req, 500, 'internal', '予期しないエラーです');
  }
});
