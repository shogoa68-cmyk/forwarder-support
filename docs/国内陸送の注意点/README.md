# 🚚 国内陸送の注意点（原稿）

見積入力の ③ 貨物・物量「物量情報」の先頭に出る「🚚 国内陸送の注意点」の原稿です。
**画面用のデータ `フォワーダー支援/data/road-rules.js` は手で直しません。** この `rules.json` を直して作り直します。

```bash
node scripts/build-road-rules.js            # 作り直す
node scripts/build-road-rules.js --check    # 原稿の形を確かめる
node scripts/build-road-rules.js --stale    # 最後に確かめてから 180 日を過ぎた項目
node scripts/build-road-rules.js --amend    # e-Gov 法令 API で、見直しの日より後の改正を探す（通信あり）
```

## 形

- `laws`：出典の法律。キー（英小文字）→ `{ name, lawId（e-Gov の法令 ID）, reviewed（最後に改正を確かめた日） }`。
  リンクは `https://laws.e-gov.go.jp/law/<lawId>` を自動で作ります。
- `items`：1 項目＝`{ id, law（画面の法律名）, level（must／caution／info）, trig（当てはまる条件＝js/quote/road-hints.js の TRIG のキー）, confidence（high／medium／low＝low は「要確認」）, checked（最後に確かめた日）, title, body, remark?, remark_en?, src（laws のキーの配列）, links?（{name, url} の追加の出典） }`。

## 定期的な見直し

1. **毎月 1 日**に GitHub Actions（`.github/workflows/road-rules-check.yml`）が、古い項目（180 日）と e-Gov 法令 API の改正を調べ、見直しが要れば Issue「🚚 国内陸送の注意点の見直し」を作ります（失敗にはしません）。
2. 見直しは `/update-road-rules`（`.claude/commands/update-road-rules.md`）の手順で行います。
3. 確かめた項目は `checked` を、改正まで確かめた法律は `reviewed` を、その日の日付にします（中身が変わらなくても日付は更新する）。
4. `node scripts/build-road-rules.js` で作り直し、`node scripts/road-rules-tests/road-rules-test.js` と `node scripts/design-tests/road-hints-test.js` を通します。

画面では、最後に確かめてから 1 年を過ぎた項目に「⏳ 1年以上前の確認」の札が出ます。

**制度・数値は改正で変わります。出典（e-Gov 法令検索・国土交通省・警察庁・総務省消防庁など）で確かめてから直してください。**
