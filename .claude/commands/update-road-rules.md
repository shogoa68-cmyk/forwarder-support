---
description: 国内陸送の注意点（docs/国内陸送の注意点/rules.json）を、法改正・古い項目に合わせて見直す
---

国内陸送の注意点の原稿を見直す。対象：$ARGUMENTS（空なら全部）

1. 見直しが要るものを出す：
   - `node scripts/build-road-rules.js --stale 180`（最後に確かめてから 180 日を過ぎた項目）
   - `node scripts/build-road-rules.js --amend`（e-Gov 法令 API。通信できない環境では、GitHub の Issue「🚚 国内陸送の注意点の見直し」の内容を使う）
2. 改正が見つかった法律は、e-Gov 法令検索（各項目の出典のリンク）で改正の中身を読み、`docs/国内陸送の注意点/rules.json` の関係する項目（`--amend` の「関係する項目」）の `body`・`remark`・`remark_en`・数値を直す。数値（高さ 3.8m・幅 2.5m・総重量など）・締め切り・届出先を変える前に、必ず一次の出典で確かめる。確かめきれないときは `confidence` を `low` にして、本文に「要確認」と書く。
3. 確かめた項目の `checked`、確かめた法律の `reviewed` を今日の日付にする（中身が変わらなくても）。
4. `node scripts/build-road-rules.js` で作り直す → `node scripts/road-rules-tests/road-rules-test.js` と `node scripts/design-tests/road-hints-test.js` を通す。
5. 変えた内容（項目・前後・出典）をまとめて、ユーザーに日本語で報告する。commit・push は頼まれたときだけ。
