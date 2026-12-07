# 国別の注意点（原稿）

アプリの「📚 知識・参考 › 🌍 国別の注意点」の中身。地域ごとの JSON（`na.json`＝北米 ほか）が原稿で、
`node scripts/build-country-rules.js` で `フォワーダー支援/data/country-rules.js` を作り直す（手で直さない）。

- 形を確かめる：`node scripts/build-country-rules.js --check`
- 1 か国＝`{ cc, summary, items[] }`。EU 全体の決まりは `cc: "EU"`（加盟国の画面に「EU 共通」として一緒に出る）。
- 1 項目＝`cat`（filing／docs／import／packing／port／export／sanction／other）・`title`・`body`・`level`（must／caution／info）・
  `dir`（to＝日本→その国／from＝その国→日本／both）・`mode`（["sea","air"]）・`deadline`・`who`・
  `remark`／`remark_en`（見積書のリマークの例＝見積の画面との連携で使う予定）・`src`（出典・必須）・`confidence`（high／medium／low）。
- ファイルの `checked`（YYYY-MM-DD）＝最後に内容を確かめた日。画面の「最終確認」に出る。
- **規制はよく変わる**：直すときは出典を確かめ、`checked` を更新する。確かめきれない数字は書かず `confidence: "low"`。
