抽樣：`node scripts/ground-truth-sample.mjs --per-cell=5 --seed=42 --date=YYYYMMDD` 會讀 `public/data/domestic.json` 並輸出 `docs/ground-truth/sample-YYYYMMDD.jsonl`。
填標註：逐行填 `human_category`（前端 11 類：治安 社會 反詐 災防 採購 協尋 交通 食安 衛生 環境 資安）與 `human_risk`（low/medium/high/critical），`notes` 可留備註。
計分：`node scripts/ground-truth-score.mjs --file=docs/ground-truth/sample-YYYYMMDD.jsonl` 會輸出 category/risk 一致率、嚴重低估率與混淆對 top 10。

關聯／地點 benchmark（#43）見 [標註與重播說明](relations/README.md)及 [v1 AI baseline](relations/baseline-v1.json)。定稿有 159 組 pair、40 筆地點標註與個別來源 evidence。
