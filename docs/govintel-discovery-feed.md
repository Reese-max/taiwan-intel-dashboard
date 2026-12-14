# GovIntel Discovery Feed（issue #25）

Taiwan Intel Dashboard 是 **Radar / Discovery** 層；GovIntel 是 **Verification / Workflow** 層。
兩者不互相爬 UI——Dashboard 產出一個穩定、可版本化、唯讀、有界的 discovery feed，
GovIntel 只消費這個 feed，不下載完整 `domestic.json`。

## 產出

```
npm run feed:govintel        # → public/data/govintel-discovery.json
```

輸入：`public/data/domestic.json`＋ `ops/operating-state.json`（#17 契約）。
Schema：`schemas/govintel-discovery.v1.schema.json`（`schema_version: 1`）。

## Envelope

```json
{
  "schema_version": 1,
  "generated_at": "ISO8601",
  "operating_state": "ACTIVE|DEGRADED|RESTORING|PAUSED",
  "stale": true,
  "status": "ok|stale",
  "stale_reasons": [],
  "newest_observed_at": "ISO8601|null",
  "operating_state_source": "contract|contract-missing-or-invalid",
  "source_snapshot_hash": "sha256:...",
  "window": {"since_hours": 72},
  "truncated": false,
  "item_count": 200,
  "excluded_counts": {"out_of_window":0,"category_filtered":0,"no_source_identity":0,"duplicate_source":0},
  "items": []
}
```

## 狀態欄位（status）

- `status` 只有在 `stale_reasons` 為空陣列時才是 `"ok"`；否則為 `"stale"`，且此時 `stale` 同時為 `true`。
- `stale_reasons` 是依固定順序列出的字串陣列，只包含實際成立的原因：
  1. `operating_state`：operating-state 契約不是 `ACTIVE`，或契約缺失、無效。
  2. `no_items`：過濾後沒有任何項目留下。
  3. `data_too_old`：最新一筆項目的 `observed_at`（缺 `observed_at` 時用 `event_time`）比 `DISCOVERY_MAX_DATA_AGE_HOURS`（預設 3 小時）還舊；所有項目都沒有可解析的時間時也會標記此原因。
  4. `news_fetch_failed`：`public/data/provenance.json` 記錄本輪 `pipeline.twnews.ok === false`（本輪新聞抓取失敗）時成立。
  5. `generator_failed`：網站建置過程中 feed 產生器失敗時，`scripts/build-site.mjs` 沿用上一版 feed，將其 `status` 設為 `"stale"`、`stale` 設為 `true`，並把 `generator_failed` 附加到 `stale_reasons` 末端；`generated_at` 與 `items` 維持上一版 feed 的內容，若沒有上一版 feed 則不發布 feed 檔。
- `newest_observed_at` 是該最新時間的 ISO8601 字串；沒有任何項目有可解析的時間時為 `null`。
- Consumer（警察工作知識查詢）必須在 `status !== "ok"` 時自動隱藏此 feed；抓取失敗或回應不是 JSON 時，也必須視為隱藏。

## 讀取端相容性（discovery_adapter.py）

本 feed 只會**新增**欄位，不會移除或改名既有欄位。

- v1 原始 envelope 欄位（11 個）：`schema_version`、`generated_at`、`operating_state`、`stale`、`operating_state_source`、`source_snapshot_hash`、`window`、`truncated`、`item_count`、`excluded_counts`、`items`。
- 後續新增的 envelope 欄位：`status`、`stale_reasons`、`newest_observed_at`。
- item 欄位固定落在讀取端的 item 白名單內，且永不包含 `summary`。`projectItem` 實際產出的 21 個欄位：`discovery_id`、`title`、`event_time`、`observed_at`、`region`、`lat`、`lng`、`location_precision`、`category`、`risk_level`、`entities`、`topic`、`source_url`、`publisher_name`、`authority`、`source_confidence`、`ingest_method`、`original_dataset_id`、`record_ref`、`original_source_identity`、`rights_status`。

讀取端規則：

1. 必須忽略不認識的 envelope 欄位（forward-compatible），不能因多出欄位而拒收整份 feed。
2. 顯示／隱藏必須以 `status` 為準（`status !== "ok"` 即隱藏），不能只看 `stale` 或 `operating_state`——`operating_state` 為 `ACTIVE` 時 `stale` 仍可能是 `true`（例如 `no_items`、`data_too_old`、`news_fetch_failed`、`generator_failed`）。

已知缺口：taichung-police-intel repo 的 `intel_v2/discovery_adapter.py` 目前會以字面錯誤 `feed has unsupported fields` 與 `stale does not match operating_state` 拒收整份 feed；該 repo 須放寬 `validate_feed`（接受上述 3 個新增欄位、不再要求 `stale === (operating_state !== "ACTIVE")`）。本 repo 不修改對方 repo。

## Consumer 規則（GovIntel 必讀）

1. **fail closed on state**：`operating_state !== "ACTIVE"` 或 `stale === true` 時，
   不得把 feed 當 current/live；契約缺失時 producer 也會輸出 `PAUSED`。
2. **authority 邊界**：`authority=media` 永遠只是 `DISCOVERY_UNVERIFIED`，須另找官方來源才能升 confirmed；
   `authority=official` 也只是「取得路徑」，Dashboard 不算第二個獨立官方佐證。
   判定沿用 repo 既有定義（`audit-coverage.mjs`）：`source.authority==="official"` 或
   `source.type ∈ {gov-open-data, cwa}` → official；其餘一律 media。
   聚合新聞（google-news-rss）的 `source_url` 是聚合頁，非原始報導連結。
3. **同源去重**：以 `original_source_identity` 去重——direct 官方取得與 Dashboard 取得的
   同一筆 CWA/NCDR/警政紀錄會有相同 identity，只計一個來源。
   聚合新聞（如 Google News RSS）的 identity 是 `media:<publisher>:<title-hash>`。
4. **LLM 欄位**：`risk_level / entities / topic` 是 discovery metadata，
   不可直接變成 verified fact 或公務優先級。
5. **truncated=true**：表示達到 item/byte 上限，consumer 不得假設已見全部事件。
6. **rights_status**：`OPEN_DATA` 可引用；`REVIEW_REQUIRED`（媒體與無授權標示的來源）
   不得全文轉散布，走 link-only。
7. **不含摘要**：items 不提供 summary、摘錄、全文或圖片；媒體來源只顯示標題（title）、媒體名稱（publisher_name）、時間（event_time）、原文連結（source_url）與分類（category）。

## 選擇政策

- 只輸出最近 `DISCOVERY_WINDOW_HOURS`（預設 72h）內、`scope=domestic` 的項目。
  窗口判定以 `timestamp`（event_time）為主；事件時間缺失時退回 `source.fetchedAt`（observed_at），
  兩者皆無法解析的項目排除（`excluded_counts.out_of_window`）——無法界定窗口的資料不出現在 bounded feed。
- 事件時間未知但觀察時間在窗內的項目仍收錄，`event_time=null`（依 issue 規格「未知保持 null」）。
- `operating_state` 依 #17 `ops/operating-state.json`；契約缺失/無效/自稱 ACTIVE 但缺
  `evidence.restoreReceipt` → fail closed 為 `PAUSED` + `stale:true`。
- 注意：`協尋`（失蹤人口）不在預設白名單——其 `source.url` 是當事人照片連結，
  要用 `DISCOVERY_CATEGORIES` 打開前需先過隱私評估。
- 預設類別白名單：`治安, 警政政策, 反詐, 災防, 交通, 資安, 資安政策`（可用 `DISCOVERY_CATEGORIES` 覆寫）。警政政策／資安政策是從治安／資安拆出的政策類新聞，一併收錄以免漏掉警政制度與人事消息。
- 缺 source URL 且缺 record identity 的項目 fail closed：不進 feed，計入 `excluded_counts.no_source_identity`。
- 排序 deterministic：`event_time` 新→舊（null 排最後），同刻以 `discovery_id` 字典序；
  同一輸入快照重跑得到相同 item IDs/order（`generated_at` 除外）。
- 上限：`DISCOVERY_MAX_ITEMS`（預設 200）＋ `DISCOVERY_MAX_BYTES`（預設 256KB）；
  超過一律截斷並標 `truncated`，不默默養大檔。

## discovery_id

`gd-<sha256(datasetId|recordRef|title) 前 16 hex>`——穩定、可重播、不用陣列 index。

## 不變更既有 pipeline

此 feed 是獨立產出物；`fetch-live.mjs`、UI、`domestic.json` 行為不變。
網站建置（`scripts/build-site.mjs`）會在 `build-network` 後、`build-static` 前產生 feed，讓每次資料更新發布至 https://taiwan-intel-dashboard.pages.dev/data/govintel-discovery.json。產生失敗時不會阻擋網站部署，但會沿用上一版 feed 並將其標記為 `status: "stale"`、在 `stale_reasons` 末端附加 `generator_failed`，使讀取端依 `status` 隱藏該 feed。此變更須依 `docs/operations/release-gate.md` 經 owner 核准程式碼版本後才會正式上線。

## 跨站讀取（CORS）

- 公開 URL：`https://taiwan-intel-dashboard.pages.dev/data/govintel-discovery.json`。
- `static/_worker.js` 只對這一個路徑設定 `Access-Control-Allow-Origin`：當請求的 Origin 恰為 `https://reese-max.github.io` 或 `https://police-knowledge.pages.dev`（警察工作知識查詢的統一入口）時回傳該 Origin，其餘一律回傳 `https://reese-max.github.io`，並附加 `Vary: Origin`。涵蓋所有情況：brotli `.br` 回應、回退到原檔的回應，以及 304 條件式回應。這讓 `https://reese-max.github.io/taichung-police-intel/` 與 `https://police-knowledge.pages.dev/taichung-police-intel/` 底下的頁面都可以直接在瀏覽器用 `fetch()` 讀取此 feed。
- 其他 `/data/*.json` 檔案不會帶 CORS 標頭，且此標頭的值永遠不是 `*`。
- 若警察工作知識查詢改在建置時（server side）抓取此 feed，就不需要 CORS。
- 相關測試在 `tests/feed-cors.test.ts`。
