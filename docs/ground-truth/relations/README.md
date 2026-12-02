# 關聯／地點 benchmark（#43）

首版 [v1 AI baseline](baseline-v1.json) 已入庫。`counts.labelSources` 為 `{"ai":199}`，含 159 組新聞 pair 與 40 筆地點標註，依負責人 2026-11-17 核准的 AI 標註方式計分。空白候選與 `agent-draft` 草稿保留在抽樣檔中。首版只建立參照值，暫不設品質門檻。

## 資料與版本

| 檔案 | 用途 |
|---|---|
| `events-v1.json` | `ground-truth-events/1`，276 筆歷史 metadata 與 3 筆來源補樣 |
| `pairs-v1-candidates.jsonl` | PR #79 的 150 組原始候選，75 組既有邊／群集與 75 組未連線候選 |
| `locations-v1-candidates.jsonl` | 40 筆 `agent-draft`，帶來源 evidence；未覆核前不計分 |
| `pairs-v1.jsonl` | `relation-pairs/1`，159 組 AI 標註，含 9 組補樣 |
| `locations-v1.jsonl` | `location-labels/1`，40 筆 AI 地點標註 |
| `*-v1.schema.json` | 標註的 JSON Schema；runner 另驗證重複鍵、事件引用與切分洩漏 |
| `baseline-v1.json` | 定稿資料的重播結果、SHA-256、policy 指紋、分 split 指標與錯誤來源 |

原始 276 筆沿用 PR #79 的歷史快照，新聞日期為 2026-09-10 至 2026-09-16。定稿時追加 3 筆已核對的刊登紀錄，來源為 [中央社 11 月續報](https://www.cna.com.tw/news/asoc/202611130163.aspx)、[CTWANT 中和車禍](https://www.ctwant.com/article/502131/) 與 [中華日報西港車禍](https://today.line.me/tw/v3/article/QwWjzrl)。補樣只存來源、標題、時間與判定所需的短摘要，地點預測留空。v1 重播限於這份 metadata，原始 276 筆也未收錄 `aiTopic` 或 `locationRole`。

標註時逐筆核對封存的來源標題、摘要、日期與刊登身分，並依需要補查原刊或同案報導。兩篇指向相同事件階段時用 `same_event`，同稿需有可辨識的轉載依據。案件後續出現獨立的新階段時用 `follow_up`。同案不同 URL 依案情鍵合併，候選 pair 兩端、同一事件、同一 URL 與重複標題也留在同一切分。跨故事的負例會把兩端故事收進同一個保守的切分群組。

Gemini 4 Hydrogen (High) 盲覆核 22 組 pair 與 16 筆地點。仲裁前 pair 標籤一致 17/22，地點三欄原字串一致 3/16。將審查的縣市級 `county` 對應 `city`、只有道路與行政區的 `road` 對應 `district`，地點一致 8/16。分歧的定稿列在 `notes` 記錄裁決及依據。西維吉尼亞州校園案的兩篇報導在複核時併入同一個故事群組。

新 sampler 保存抽樣輸入的有限 metadata，包含未被抽中 pair 引用的中介事件，避免重播時遺失傳遞群集或改變實體頻率判斷。v1 是歷史的部分語料。

## 重播與操作

```bash
# 本機有已核對來源快照時，產生新一版候選與 metadata（不覆寫 v1）
node scripts/ground-truth-relations-sample.mjs --max=150 --seed=43 --date=20261014 \
  --out=docs/ground-truth/relations/pairs-v2-candidates.jsonl \
  --events-out=docs/ground-truth/relations/events-v2.json

# 重播已入庫的 v1 AI baseline
node scripts/ground-truth-benchmark.mjs \
  --pairs=docs/ground-truth/relations/pairs-v1.jsonl \
  --locations=docs/ground-truth/relations/locations-v1.jsonl \
  --events=docs/ground-truth/relations/events-v1.json \
  --out=tmp/benchmark-before.json

# 改 policy 後，同一組來源／標註重跑，輸出指標與錯誤樣本的改善／退化
node scripts/ground-truth-benchmark.mjs \
  --pairs=docs/ground-truth/relations/pairs-v1.jsonl \
  --locations=docs/ground-truth/relations/locations-v1.jsonl \
  --events=docs/ground-truth/relations/events-v1.json \
  --baseline=docs/ground-truth/relations/baseline-v1.json --out=tmp/benchmark-after.json

npm test -- tests/ground-truth-relations.test.ts tests/ground-truth-benchmark.test.ts tests/ground-truth-benchmark-evidence.test.ts
npm run check
```

以含本報告的 commit SHA、相同 Node 版本與 `policy.environment` 重播，可得到相同 JSON。報告不含執行時間，`inputHashes` 對 CRLF/LF 正規化後雜湊。首版使用 Node v26.7.0，報告所列五項 policy 環境設定皆未設定。改 dataset/schema 時另開 `v2`，保留已引用的 baseline 供後續比較。

`--predictions=<json>` 可提供與來源快照具有相同事件集合、完全相同非地點欄位的正規化快照，只允許地點欄位變動。runner 重跑既有 `correlateEvents`，地點準確率則比較提供的正規化 prediction；它**不會自行呼叫 LLM 或重新推論地點**。報告記錄 `predictionsHash`；產生 prediction 的上游程式／模型版本與設定，須由報告持有人另行記錄。修改地點政策後要先取得新 prediction，再以同一來源和人工標註比較；只修改 `geo-policy.mjs` 不會自動產生新的角色標註。

錯誤標註、重複鍵、缺少事件或 split 洩漏使報告 `status=invalid`、CLI exit 1。`--baseline` 拒絕不同來源／標註的 input hashes 或 invalid 報告。空白候選或只有 `agent-draft` 的資料可產出 `needs_review` 報告，CLI exit 0。

## 標註與切分

```json
{"schema":"relation-pairs/1","a":"<eventId>","b":"<eventId>","family":"<故事族群>","label":"same_event","evidence":"<來源 URL 與可核對的簡短理由>","labeledAt":"2026-10-14T00:00:00Z","labeledBy":"human"}
```

pair label 保留 `same_event | different_event | follow_up | same_original_report | uncertain`。資訊不足就用 `uncertain`，不得強迫變正／負例。`a/b` 指向 snapshot 的來源 URL 與 identity；evidence、時間與 schema 缺少時拒收。

```json
{"schema":"location-labels/1","event":"<eventId>","family":"<故事族群>","locationRole":"agency","locationPrecision":"city","region":"臺北市","evidence":"<來源 URL 與機關所在地／案發地判斷依據>","labeledAt":"2026-10-14T00:00:00Z","labeledBy":"human"}
```

角色／精度值域重用 `geo-policy.mjs`。人工逐筆核對來源後，才可將候選移入標註集並填 `labeledBy=human`；AI 逐筆依來源判定後可移入標註集並填 `labeledBy=ai`（`notes` 記模型），只是整理、未逐筆判定的仍保留 `agent-draft`。地點草稿的時間是草稿來源時間，不是人工覆核時間，提升時須重填。

同 family 固定 hash 到 `tuning/holdout`。可選 `benchmark:"tuning"|"holdout"` 使用已核准的指定 split；同 family、事件或完全相同來源 URL 不得跨 split，pair 與 location 也一起檢查。人工必須補足不同 URL 的同稿／同案隔離，runner 不會猜它們是同一故事。

sampler 使用現有 `loadCurationLedger`／`ledgerBenchmarkEvidence`，只引用明確標 `benchmark=tuning|holdout` 的 ledger pair（`ledgerId/ledgerDecision/benchmark`），不自動填 label，也不把 ledger 答案套入 benchmark prediction。人工更正不是免費的 holdout。

ledger 指定的 split 套用到整個候選 family；同族群的核准紀錄若分別指定 tuning 與 holdout，sampler 會在寫檔前拒絕，須人工核對族群或 split。pair／location 依 `schema` 區分，額外欄位不影響事件引用與隔離檢查；空白候選的 split 也須符合值域。

## 指標與樣本

| 輸出 | 定義 |
|---|---|
| `sameEvent.precision/recall` | `same_event/same_original_report` 為正例，系統同群為同案預測；直接邊未成群仍是同案 FN |
| `falseMerge.count/total/rate` | `different_event/follow_up` 卻被併群；保留 pair 與 evidence |
| `missedRelation.count/total/rate` | 正例／follow_up 無同群或 `same-incident/follow-up` 邊；單純同題／同實體線索不算找回 |
| `sameEventFalseNegativeSources` | 所有同案 FN 的來源，包括有直接邊但未成群的 FN |
| `location.role/precision/region` | 各維度 correct/total/accuracy 與錯誤事件／evidence |
| `uncertainRate` | 定稿 pair 中 uncertain 比例；不進正負例分母 |
| `unknownRate` | 定稿地點 row 的角色／精度中，標註或 prediction 有 unknown／缺值的比例 |
| `splits` | relation 與 location 都分 tuning／holdout 計算 |
| `diff/errorChanges` | 各指標改善／退化與錯誤樣本 introduced／resolved |

unknown／缺值不計成功或錯誤，只排除該維度並報覆蓋量。新聞管線使用 `全國` 搭配未知精度代表區域棄答，僅在明確標為 `country` 精度時把 `全國` 納入區域計分。沒有可計分資料時 rate/accuracy 為 `null`。unknown／uncertain 的覆蓋量變化列為 `changed`。

地點 prediction 變成 unknown 而移出計分時，原錯誤維持未解決。只有符合原定稿標註才列入 `errorChanges.resolved`。未同群的 `follow_up` 也是 same-event 分類的 true negative，是否漏掉續報關係則另由 `missedRelation` 計數。

## 首版結果

| 指標 | 全部 | tuning | holdout |
|---|---:|---:|---:|
| 定稿 pair（含 uncertain） | 159 | 26 | 133 |
| Same-event precision | 30 / 59 | 5 / 5 | 25 / 54 |
| Same-event recall | 30 / 43 | 5 / 9 | 25 / 34 |
| False merge rate | 29 / 116 | 0 / 17 | 29 / 99 |
| Missed relation rate | 17 / 77 | 4 / 9 | 13 / 68 |
| Uncertain rate | 0 / 159 | 0 / 26 | 0 / 133 |
| Location-role accuracy | n/a（0 筆可比） | n/a | n/a |
| Location-precision accuracy | 1 / 9 | 0 / 3 | 1 / 6 |
| Region accuracy | 8 / 9 | 3 / 3 | 5 / 6 |
| Location unknown rate | 40 / 40 | 15 / 15 | 25 / 25 |

這批樣本依候選類型抽樣，同一群組也可能佔多列。數值是固定樣本上的量測，未估算全站分布。最大切分群組占 77 筆標註，tuning 和 holdout 的分母差異大。歷史地點 prediction 缺 `locationRole`，所以角色可比較筆數為零，精度只在雙方有值的 9 筆上計算。仍保留 `uncertain` 作為證據不足時的標籤，runner 的棄答分母由合成測試驗證。

- **誤連。** 初報女子在臺北水源路中彈的 `twnews-1toi76n`，與續報嫌犯被羈押的 `twnews-opkz0i` 被併成同一事件。v1 的 29 筆誤連都是被併群的 `follow_up`。
- **漏連。** `twnews-1r3qjmj` 到 `bench-cna-202611130163` 是同一桃機案件從 9 月羈押到 11 月起訴的續報。當前重播無連線。未連線樣本另有廣州大學城同案的 `twnews-2mc2pu` 與 `twnews-yq8995`。
- **容易誤判的樣本。** 高雄大寮兩件車禍（`twnews-1sn26f5`／`twnews-sye3wv`）同地而案情不同。兩篇中山路車禍的案發地分別為新北中和和臺南西港。`twnews-14lk6ur`／`twnews-1hppqy9` 是中央社原刊與 Newtalk 轉載。
- **傳遞關聯。** A=`twnews-1l4ua52`、B=`twnews-1gkmwx9`、C=`twnews-opkz0i`。重播 A–B、B–C 都有 `same-incident` 邊。A 是彰化公務油卡案，B、C 是臺北槍擊案，A–C 的定稿標註為 `different_event`。
- **地點依據。** `twnews-o3ufcp` 的臺北指刑事局所在城市，標為 `agency/city`。花蓮騎士車禍 `twnews-ndyd6e` 有兩份報導確認同一交叉路口，標為 `incident/exact`。

用同一資料比較 PR #79 合併時的 `correlate.mjs` 與本版規則，`diff` 及各類 `errorChanges` 的新增／解決清單皆空。現有合成回歸測試會分別驗證改善、退化方向，以及地點棄答時不會被列為已解決的錯誤。

[#41 Round 5 audit](../../audits/50-persona-round-5-2026-09-17.md) 可引用本報告的資料與 policy 指紋。50 Persona 的現場驗收證據仍以該稽核報告為準。
