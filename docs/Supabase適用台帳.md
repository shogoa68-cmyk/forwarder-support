# Supabase 適用台帳（SQL を Supabase に渡したか／まだか）

> ⚙️ **この表は `node scripts/sql-ledger.js` が自動で作ります。手で直さないでください**（印は `docs/sql-ledger.json` に入ります）。

全ブランチ（別セッションで作った分も）と作業ツリーの **SQL**（`docs/sql/*.sql`・`docs/supabase-*.sql`）と **Edge Function**（`supabase/functions/<名前>/`＋貼り付け用 `supabase/<名前>-single/`）を自動で集めて、「渡した／まだ」を表にしています。

> Edge Function は **1 関数＝1 件**。関数のファイルのどれかが変わると「変更あり」。「渡した」は Supabase にデプロイ（またはダッシュボードに貼り付け）したこと。**Secrets（鍵）と Verify JWT の設定はコードではないので追えません**（必要なら `--note` にメモ）。

| 状態 | 件数 | 意味 |
|---|---|---|
| 🔴 未渡し | 4 | 新しい SQL／関数。まだ Supabase で実行（デプロイ）していない（main にも入っていない分を含む） |
| 🟠 変更あり | 2 | 渡し済みの SQL／関数を、そのあと書き換えた。再実行（再デプロイ）が必要か確認する |
| 📦 過去分 | 46 | 基準日より前に作った分。**管理対象外**（見つけ次第対応）。基準日のあとに書き換えると「変更あり」になる |
| 🟢 渡し済み | 38 | 実行・デプロイ済み（日付つき） |
| ⛔ 実行しない | 2 | 機能を廃止した・使わないと決めたもの（メモに理由） |

## 使い方

1. SQL を新しく作る → 台帳には何もしなくてよい（`node scripts/sql-ledger.js` で自動的に「未渡し」に出る）。
2. 渡していない SQL をまとめて出す：`node scripts/sql-ledger.js --pending`（Supabase の SQL Editor に貼る）。関数は一覧と貼り付け用ファイルの場所が出る。
3. 実行・デプロイしたら：`node scripts/sql-ledger.js --mark <名前>`（例：`--mark master-news.sql`／`--mark cp-proxy`）。Claude に「○○ を渡した」と伝えても同じ。
4. 実行しないと決めたものは `--skip <名前> --note 理由`（「⛔ 実行しない」。戻すときは `--unmark`）。
5. 過去分は管理しない方針（`--baseline` で基準日を決めて「過去分」にする）。あとで未実行と分かったら `--unmark`。
6. 台帳（このファイル）は `node scripts/sql-ledger.js` で作り直す。**別セッションの分を見るには先に `--fetch`**（全ブランチの最新を取り込む）。

※ まだ push していないブランチの SQL は、その作業ツリーでしか見えません。別セッションの SQL は、そのセッションが push した時点で拾えます。
※ 台帳ファイルを別ブランチと同時に編集して競合したら、どちらかを採用してから `node scripts/sql-ledger.js` を実行すれば作り直せます（印は json 側。json が競合したら両方の行を残す）。

## 🔴 未渡し（4）

| ファイル | 何のための SQL か | どこにある | メモ |
|---|---|---|---|
| `docs/sql/ops-mail.sql` | ✉️ 進行管理：案件ごとのメールアドレスと「💬 案件のチャット」（メール連携・第 1 段） | main, pr998 |  |
| `docs/sql/quote-preset-created-at.sql` | quote_presets：作成日時（created_at）の列を追加 | main |  |
| 🧩 関数 `ops-mail-in` | ✉️ 案件のメールの受け口 Edge Function（Supabase / Deno）＝メール連携・第 1 段 | main, pr998 |  |
| 🧩 関数 `ops-mail-send` | 📤 案件のチャットからメールを送る Edge Function（Supabase / Deno）＝メール連携・送信（2026-12） | main |  |

## 🟠 変更あり（渡したあとに書き換えた）（2）

| ファイル | 何のための SQL か | どこにある | メモ |
|---|---|---|---|
| `docs/sql/feedback-ai-export.sql` | 【任意】AI（Claude）が不具合報告を直接読めるようにする読み取り専用 API | main | （2026-11-12 に渡した版から変更） |
| `docs/sql/ux-events.sql` | 📈 使われ方の記録（操作ログ・名前なし）— 2026-12 | main | （2026-12-12 に渡した版から変更） |

## 🟢 渡し済み（38）

| ファイル | 何のための SQL か | 渡した日 | メモ |
|---|---|---|---|
| `docs/sql/ai-usage.sql` | 🔢 AI の使った量と料金の記録（📷 画像を AI で読む／🤖 文を AI で読む／🎓 AI トレーナーの質問） | 2026-12-12 |  |
| `docs/sql/app-settings.sql` | ⚙️ チームの設定（app_settings）— いまは「📇 名刺を AI で読む」の利用開始の確認（ai_card_gate）だけに使う | 2026-12-03 |  |
| `docs/sql/case-priority.sql` | 案件の優先度（自分だけの優先度・2026-12・js/quote/case-priority.js） | 2026-12-12 |  |
| `docs/sql/cp-watch.sql` | 🚢 サイバーポート：動静の自動確認（cp-watch）の保存先と「次に確認する案件を選ぶ」仕組み | 2026-12-12 |  |
| `docs/sql/cp-write-log.sql` | サイバーポートへの書き込みの記録（だれが・いつ・何を作ったか） | 2026-12-12 |  |
| `docs/sql/email-import-feedback.sql` | 📩 メール取込：行の「評価」の蓄積と、AI が読むための読み取り口（解析パターンを増やすための材料） | 2026-11-29 | ユーザーが Supabase で実行済みと連絡 |
| `docs/sql/email-import-unread.sql` | 📩 メール取込：「読み取れなかった行」の蓄積（解析パターンを増やすための材料） | 2026-11-29 | ユーザーが Supabase で実行済みと連絡 |
| `docs/sql/email-rule-proposals.sql` | 🤖 メール取込：サブコン別の読み取りルールを「AI が提案し、人が採用する」ための仕組み | 2026-11-29 | ユーザーが Supabase で実行済みと連絡 |
| `docs/sql/feedback-ai-status.sql` | 【任意】AI（Claude）が不具合報告の状態を「対応中」「解決済み」に変えられるようにする | 2026-12-02 |  |
| `docs/sql/feedback-reports.sql` | 不具合報告（フィードバック拡張）：添付（スクショ・動画）／対応状況／画面情報 | 2026-12-14 | 予約（pg_cron）を外すだけの変更。本番は storage-purge.sql で反映済み（再実行は不要） |
| `docs/sql/glossary-ai.sql` | 📖 用語集：AI の下書きの印と、ファクトチェック（⭕ 合っている／❌ 間違いがある） | 2026-12-03 |  |
| `docs/sql/glossary.sql` | 📖 用語集（チームで育てる用語の説明） | 2026-12-03 |  |
| `docs/sql/industry-news.sql` | 📰 業界ニュース分析（業界紙の記事の要約・分類・トレンド）の保存先 | 2026-11-30 |  |
| `docs/sql/master-news.sql` | サブコン・お客様の「ニュース」（新着ニュース・事務所移転・担当変更などを時系列で記録／チーム共有） | 2026-12-12 |  |
| `docs/sql/master-request-details.sql` | マスターの申請に「詳細」と「申請メモ」を持たせる（マスター管理の「マスターを申請」から、詳細ごと申請できるように） | 2026-11-29 | ユーザーが Supabase で実行済みと連絡 |
| `docs/sql/name-proposals.sql` | 🤖 名寄せ（表記ゆれ）を「AI が案を出し、人が採用する」ための仕組み | 2026-12-03 | 合言葉も設定済み |
| `docs/sql/news-questions.sql` | 📰 業界ニュース分析：チームの質問と答えを残す（「💬 質問する」の履歴） | 2026-12-02 |  |
| `docs/sql/news-reactions.sql` | 📰 業界ニュース分析：記事へのフィードバック（👍 役に立った／👀 気になる／💼 お客様に話した／👎 関係ない） | 2026-11-30 |  |
| `docs/sql/news-reads.sql` | 📰 業界ニュース分析：記事の既読・未読（ユーザーごと）と閲覧数 | 2026-12-03 |  |
| `docs/sql/news-topic-dx.sql` | 業界ニュース：取り込み済みの記事に、テーマ「DX・サイバーポート」を付け直す（2026-12・1 回だけ流す） | 2026-12-06 |  |
| `docs/sql/ops-cards.sql` | 📦 進行管理：作業カード（手順メモ・やりとり） | 2026-11-29 | ユーザーが Supabase で実行済みと連絡 |
| `docs/sql/ops-files.sql` | 📦 進行管理：作業カードの添付ファイル — js/quote/ops-progress.js | 2026-12-14 | 予約（pg_cron）を外すだけの変更。本番は storage-purge.sql で反映済み（再実行は不要） |
| `docs/sql/ops-jobs-split.sql` | 進行管理：1 つの見積から複数の進行を作れるようにする（分納・2026-12） | 2026-12-02 |  |
| `docs/sql/ops-jobs.sql` | 📦 進行管理：見積とつながらない進行（スポット／レギュラー） | 2026-12-03 | 変更は ops-jobs-split.sql と同じ内容（実行済み） |
| `docs/sql/org-teams.sql` | 🏢 組織とチーム（名簿の整理・ダッシュボードの「全体／組織／チーム／自分」の絞り込み用） | 2026-11-18 | ユーザーが Supabase で実行済みと連絡 |
| `docs/sql/quote-help.sql` | 🆘 見積のヘルプ（進行中の見積を手伝ってほしいときに、ほかのメンバーへ知らせる） | 2026-12-03 |  |
| `docs/sql/quote-temp-files.sql` | 一時ファイル置き場（案件ごと・3 時間で自動削除）— js/quote/temp-files.js | 2026-12-14 | 予約（pg_cron）を外すだけの変更。本番は storage-purge.sql で反映済み（再実行は不要） |
| `docs/sql/remark-presets-conditions.sql` | remark_presets：おすすめ表示の「条件」・英文 ／ 使った記録（remark_preset_uses） | 2026-12-06 |  |
| `docs/sql/storage-purge.sql` | 🧹 古いファイルの自動削除（お掃除係） | 2026-12-14 | Claude が Supabase の接続から適用。関数は Verify JWT オフ・合言葉は Vault の storage_purge_secret（DB 内で生成）と storage_purge_url。予約 storage-purge（毎時23分）・古い 4 つの予約は削除 |
| `docs/sql/trash-quote-presets.sql` | 削除の「ゴミ箱」化・段階 1（案件 quote_presets ＋ 連鎖で消える quote_preset_links） | 2026-12-12 |  |
| `docs/sql/user-home.sql` | ホーム画面の「マイ機能」の並び（アカウントごと・2026-11・js/home.js） | 2026-11-30 |  |
| `docs/sql/write-guards.sql` | 書き込みの守り（2026-11・QA で見つかった 2 件） | 2026-11-29 | ユーザーが Supabase で実行済みと連絡 |
| `docs/supabase-schema.sql` | フォワーダー支援 — Supabase スキーマ定義 | 2026-12-14 | 予約（pg_cron）を外すだけの変更。本番は storage-purge.sql で反映済み（再実行は不要） |
| 🧩 関数 `ai-ocr` | 📷 AI OCR（見積書の画像から料金の明細を読む）用 Edge Function（Supabase / Deno） | 2026-12-12 |  |
| 🧩 関数 `ai-trainer` | 🎓 AI トレーナー（アプリの使い方の質問に答える）用 Edge Function（Supabase / Deno） | 2026-12-02 | 最新版に差し替え（2026-12-02） |
| 🧩 関数 `cp-proxy` | 🧪 サイバーポート（Cyber Port Ver.2）用 Edge Function（Supabase / Deno）— 読み取り＋取引の | 2026-12-12 |  |
| 🧩 関数 `news-ask` | 📰 業界ニュース分析：集めた業界紙の記事に質問する Edge Function（Supabase / Deno） | 2026-12-12 | 用語集の同じ意味の確認（PR #986）を反映 |
| 🧩 関数 `storage-purge` | 🧹 古いファイルのお掃除係 Edge Function（Supabase / Deno） | 2026-12-14 | Claude が Supabase の接続から適用。関数は Verify JWT オフ・合言葉は Vault の storage_purge_secret（DB 内で生成）と storage_purge_url。予約 storage-purge（毎時23分）・古い 4 つの予約は削除 |

## ⛔ 実行しない（不要）（2）

| ファイル | 何のための SQL か | 渡した日 | メモ |
|---|---|---|---|
| `docs/sql/allowed-emails.sql` | 許可リスト（allowed_emails）の鍵（RLS）— 記録用 | 2026-12-12 | 記録用。本番は 2026-11-18 時点で設定済み（ファイルの説明どおり流す必要なし） |
| `docs/sql/quote-preset-links-hierarchy.sql` | quote_preset_links に「メイン／サブ」の向きを足す（関連付けた案件を入れ子・ツリーで見せるため） | 2026-11-29 | メイン／サブの案は廃止の方針（未実行のまま） |

<details><summary>📦 過去分（管理対象外・46 件）・基準日 2026-11-12</summary>

基準日より前に作った SQL／関数です。渡したかどうかは管理していません。あとで「実行していなかった」と分かったら `node scripts/sql-ledger.js --unmark <名前>` で未渡しに戻せます。

| 名前 | 何のためか |
|---|---|
| `docs/sql/admin-edit-creator.sql` | 【一時措置】管理者が見積（案件）の「作成者」を変更する |
| `docs/sql/alias-rules-add-customer.sql` | エイリアス是正の対象に「お客様(customer)」を追加するためのマイグレーション。 |
| `docs/sql/announcements.sql` | 📢 管理者からメンバーへの「お知らせ」 |
| `docs/sql/bookmark-clicks.sql` | bookmark_clicks: ブックマーク（チップ）のクリック数の記録・集計 |
| `docs/sql/bookmarks-files.sql` | bookmarks: ファイル添付（Storage）対応 |
| `docs/sql/bookmarks-migration.sql` | bookmarks 全面クラウド移行 ＋ 編集履歴（トリガー自動記録）  フェーズ1 |
| `docs/sql/bookmarks-update-policy.sql` | bookmarks: UPDATE 用 RLS ポリシーの追加（編集が保存されない不具合の修正） |
| `docs/sql/bookmarks-verifications.sql` | bookmarks: リンク確認（人による「確認済み」記録）テーブル |
| `docs/sql/calendar-migration.sql` | カレンダータブ：祝日・サーチャージ適用日 テーブル ＋ 編集履歴 |
| `docs/sql/carrier-contacts.sql` | carrier_contacts: 船会社／LCLキャリアの連絡先（担当者を複数登録可） |
| `docs/sql/carrier-relations.sql` | carrier_relations: 会社間の関係性登録（代理店関係など・統合ではない） |
| `docs/sql/carrier-sv-migration-count.sql` | キャリア → サブコン 統合（段階 2）の前に、影響範囲を数える（読み取りだけ。何も変更しない） |
| `docs/sql/cp-events.sql` | サイバーポート Webhook：受け取った通知の保存先 cp_events |
| `docs/sql/customer-cases.sql` | お客様の「顧客カルテ」（案件ごとのイレギュラー・解決策・改善案をチームで共有） |
| `docs/sql/customer-rules.sql` | お客様・担当者ごとの「取引ルール」（チーム共有） |
| `docs/sql/drift-log.sql` | 🔍 ゆらぎチェックの記録（チーム共有） |
| `docs/sql/feedback-comments.sql` | 不具合報告：やりとり（管理者→報告者への質問／報告者の返信／コメント）と「確認待ち」状態 |
| `docs/sql/feedback-votes.sql` | 💡 アイデア：「いいね（👍）」投票 |
| `docs/sql/master-approval.sql` | マスターの承認制（申請 → 管理者が承認） |
| `docs/sql/master-request-country.sql` | 港の登録申請に「国」を持たせる（見積の POL／経由地／POD で国を選んで未登録の港を申請したとき、承認と一緒に国を付ける） |
| `docs/sql/quote-preset-editors.sql` | quote_presets：更新者の履歴（editors）をトリガーで自動記録 |
| `docs/sql/quote-preset-links.sql` | quote_preset_links: 見積案件同士の関連付け（分割・代替提案・過去履歴の参照など） |
| `docs/sql/quote-preset-ref.sql` | quote_presets：見積もり番号（管理番号／仮REF#）を検索可能な独立列に昇格 |
| `docs/sql/quote-preset-tags.sql` | quote_presets: 案件タグ（分類・絞り込み・並び替え用） |
| `docs/sql/remark-presets-cargo-verify.sql` | remark_presets: 貨物種別リマーク＋確認（検証）記録 |
| `docs/sql/stats-exclusions.sql` | 統計の「除外リスト」（表記ゆれのまとめから外す名前）をチームで共有する |
| `docs/sql/synonym-groups-approval.sql` | 別名（synonym_groups）を、マスターの承認制に合わせる |
| `docs/sql/translation-dict.sql` | 英訳辞書（御見積書の英語出力で、日本語の品名・リマークを英語にするための対応表／チーム共有） |
| `docs/sql/work-folders-storage.sql` | 📁 作業フォルダ：Supabase の保存領域（Storage）版 |
| `docs/sql/work-folders.sql` | 📁 作業フォルダ（ユーザーごとの個人フォルダ）…共通の土台 |
| `docs/supabase-alias-rules-setup.sql` | エイリアスルールテーブル（ゆらぎ是正） |
| `docs/supabase-attachments-setup.sql` | quote_attachments テーブル + Storage バケット セットアップ |
| `docs/supabase-charge-notices.sql` | 料金改定案内: 案内履歴テーブル（チーム共有・送信状況管理） |
| `docs/supabase-chat-setup.sql` | quote_comments テーブル セットアップ |
| `docs/supabase-local-charges-migration.sql` | ローカルチャージ: 既存テーブルへの列追加マイグレーション |
| `docs/supabase-local-charges-setup.sql` | ローカルチャージタブ: チャージマスターテーブル |
| `docs/supabase-local-charges-storage.sql` | ローカルチャージ: 添付ファイルの Supabase Storage 共有セットアップ |
| `docs/supabase-local-charges-taxable.sql` | ローカルチャージ: 消費税区分（課税/免税）列の追加 |
| `docs/supabase-master-attachments-setup.sql` | マスター管理: 添付ファイル（お客様マスター等・保管期限なし） |
| `docs/supabase-master-details-setup.sql` | マスター管理タブ: マスター詳細情報テーブル（種別ごとの追加情報・チーム共有） |
| `docs/supabase-master-votes-setup.sql` | 統計タブ: マスター候補投票テーブル |
| `docs/supabase-remark-presets-setup.sql` | 全体リマーク・免責事項タブ：チーム共有プリセット（remark_presets） |
| `docs/supabase-row-patterns-direction-tags.sql` | 明細プリセット（row_patterns）: 大分類（輸出/輸入）とタグの追加 |
| `docs/supabase-synonym-groups-setup.sql` | 統計タブ: 同義グループテーブル（⭐代表 → 統合・非破壊・チーム共有） |
| 🧩 関数 `cp-webhook` | 📨 サイバーポート（Cyber Port Ver.2）Webhook の受け口 Edge Function（Supabase / Deno |
| 🧩 関数 `workfolder` | 📁 作業フォルダ用 Edge Function（Supabase / Deno） |

</details>
