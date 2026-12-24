# 警察工作知識查詢｜新聞

本 repo 是「警察工作知識查詢」的「新聞」與「地圖」區（原名「台灣情報」儀表板 Taiwan Intel Dashboard）。議會質詢、答復、立法院議案與採購等官方資料由 [警察工作知識查詢](https://reese-max.github.io/taichung-police-intel/)（repo Reese-max/taichung-police-intel）負責；兩站後端各自保留。

聚合台灣國內外多源公開資料，以規則正規化、風險評級、關聯分析，呈現為互動式情報視覺化網站；搜尋可解析自然語句並即時補上站外 Google News。

- 狀態：**運作中**（依 [ops/operating-state.json](ops/operating-state.json) 標記，復原收據見 [docs/operations/receipts/restore-2026-11-17.md](docs/operations/receipts/restore-2026-11-17.md)；新聞事件以規則正規化，AI 只用於摘要；資料新鮮度與來源健康須以線上 provenance 和最近排程紀錄確認）
- 統一入口：<https://police-knowledge.pages.dev/news>（新聞）｜<https://police-knowledge.pages.dev/taichung-police-intel/>（知識查詢首頁）
- 本站網址：<https://taiwan-intel-dashboard.pages.dev>（舊網址照常可用；統一入口下站內連結用相對路徑）
- 警政新聞 feed：<https://taiwan-intel-dashboard.pages.dev/data/govintel-discovery.json>（只有標題、媒體或機關、日期、原文網址與分類；格式、狀態欄位與 CORS 見 [docs/govintel-discovery-feed.md](docs/govintel-discovery-feed.md)）
- 營運狀態契約：[`ops/operating-state.json`](ops/operating-state.json)｜[`docs/operations/operating-state.md`](docs/operations/operating-state.md)
- 復原程序：[`docs/operations/pause-and-restore.md`](docs/operations/pause-and-restore.md)
- 技術棧：Vite + Vanilla TypeScript + Leaflet｜資料層 Node.js ESM 腳本｜LLM 走 OpenAI 相容端點｜部署 Cloudflare Pages｜CI GitHub Actions

## 與警察工作知識查詢的整合

- 本站是「警察工作知識查詢」的新聞與地圖部分；知識查詢站為 <https://reese-max.github.io/taichung-police-intel/>，由獨立 repo `Reese-max/taichung-police-intel` 維護。
- 統一入口網址為 <https://police-knowledge.pages.dev>：其下 `/news` 是本站；在統一網址下，頁首導覽與「查官方資料」連結使用相對路徑，舊網址下仍用絕對網址，判斷邏輯集中於 `src/utils/policeKnowledgeLinks.ts`。
- 警政新聞 feed 發布於 <https://taiwan-intel-dashboard.pages.dev/data/govintel-discovery.json>：每筆僅含標題、媒體/機關、日期、來源網址與分類，不含摘要與圖片；格式、狀態欄位與 CORS 見 [`docs/govintel-discovery-feed.md`](docs/govintel-discovery-feed.md)。
- `#q=<encodeURIComponent 關鍵字>` 深連結參數供知識查詢站連入使用，不得更名。

## 資料管線（`scripts/fetch-live.mjs` 主控，`--sources=` 選擇）

| 來源 | 內容 | 說明 |
|---|---|---|
| `rss` | 國際新聞 | 每 30 分鐘抓 expanded 層約 456 feeds → 規則映射＋風險評級 → 滾動窗口累積（5 天）|
| `gdelt` | GDELT 全球新聞索引 | GDELT DOC 近 24 小時補充訊號；失敗只告警，不覆蓋 RSS 主線|
| `twnews` | 台灣社會新聞 | 警政關鍵字預篩（食安/衛生/環境/資安來源走各自主題關鍵字）→ 規則收錄，保留窗 5 天 |
| `police` | 警政/治安 | 直連警政署犯罪資料統計週報；含 hourly 歷史 |
| `missing` | 失蹤人口 | 直連警政署公開協尋名單 |
| `cwa` | 氣象（地震/警特報）| 需 `CWA_API_KEY` |
| `mofa` | 外交部旅遊警示 | 官方 RSS；狀態型快照，不受 5 天新聞窗淘汰 |
| `ncdr` | NCDR 災防示警 | 官方 Atom + CAP 1.2 |
| `mnd` | 國防部臺海周邊海空域動態 | 官方每日動態 |
| `cdc` | 疾管署類流感急診趨勢 | 官方週資料；每日完整刷新 |
| `tfda` | 食藥署邊境查驗不符合食品 | 官方開放資料；近 30 天 |
| `cga` | 海巡署海巡新聞 | 海域執法、救援、走私與偷渡事件 |
| `twcert` | TWCERT/CC 漏洞公告 | 官方 TVN RSS |
| `taipower` `wra` `wraRiver` | 台電系統供需、水利署水庫水情、即時河川水位 | 擋境外 IP（GitHub runner 連不上）已停止排程下架；fetcher 保留，可用 `--sources=` 手動抓取 |
| `parkingHsinchu` `parkingTaoyuan` `economy` `agriPrices` `healthFacilities` `fireStats` `socialPopulation` `education` `financeDerivatives` `laborStats` | 停車、經濟指標、農產價格、健保院所、消防、人口、教育、期交所、失業率 | 官方開放資料直連保留、已停止排程（僅產生單張統計卡、不進事件統計）；仍可用 `--sources=` 手動抓取 |

失敗容錯：單源失敗沿用上一版快照（carry-over），不以空資料覆蓋；台電、海巡、外交部遇連線重設／逾時會等 2 秒重試一次。官方來源超過自身更新上限（至少 6 小時）仍未成功時，由正式站巡檢報警；已確認暫時無法修復的停更登記在 [`ops/known-source-outages.json`](ops/known-source-outages.json)，複查日前只列警告、過期重新報警。台電與水利署（水庫水情、河川水位）自 2026-11-27 起對 GitHub runner 與其他境外主機拒絕連線，2026-12-03 起停止排程下架（provenance 標 `configured: false`，巡檢不再報警）；資料已停止更新，下一次 exclusive 重建會移除舊事件。

新聞正規化：預設 `NEWS_NORMALIZE_MODE=rules`（規則映射，不呼叫 LLM；provenance 標 `normalizeMode: "rules"`）。設 `llm` 才啟用舊的批次 LLM 精修。AI 摘要不受影響。

管線分層：`source-plan.mjs` 管理來源選擇與 exclusive 規則；`direct-official-sources.mjs` 集中直連官方來源 registry 與 fail-soft 執行；各 `fetch-*.mjs` 只負責來源 adapter；`fetch-live.mjs` 僅組合事件、快照與 provenance。

官方警察／檢調案件新聞亦由 `twnews` 收錄：新北、嘉義市警局與桃園地檢署採 Google News site 查詢（地檢署子站與桃園警局擋境外 IP，GitHub runner 連不上；其他地檢署 GN 標題多為頁名或清冊，未加入）；高雄警局直接解析官方新聞列表。行政公告、公益勸募、職缺與純宣導由共用相關性閘門排除。2026-11-05 候選清單見 [`docs/reports/2026-11-05-police-source-candidates.json`](docs/reports/2026-11-05-police-source-candidates.json)（可用 `node scripts/_audit-candidates.mjs <該檔>` 重跑稽核）；尚未全面涵蓋全國案件。

完整性界線：主畫面是「可驗證、可排序的新鮮事件層」，不是把所有政府資料集灌成事件。每輪另產生 `public/data/domain-coverage.json`，將領域分成「已整合、參考層、僅查詢、缺口」。停車、經濟、農業、消防等參考層資料集保留官方直連但已停止排程（見上表）；採購、司法、空品仍是缺口，水情與電力因來源擋境外 IP 下架歸入缺口。

情報網人工更正：維護者確認過的錯誤關聯／地點角色／後續關係記於 [`docs/curation/correlation-overrides.jsonl`](docs/curation/correlation-overrides.jsonl)（JSONL、隨程式碼 review）；每次 rebuild 自動重放，來源內容或規則版本變動時記錄自動轉 `needs_review`（fail closed），矛盾記錄全部標 `conflict` 不套用。格式與流程見 [`docs/curation/README.md`](docs/curation/README.md)。

## 搜尋

- 搜尋固定題庫與凍結快照：`tests/fixtures/search-golden/`；回歸測試：`tests/search-golden.test.ts`（固定使用快照的 `generatedAt`）。
- 重產快照：`node scripts/build-search-golden-fixture.mjs <domestic事件檔路徑> <network檔路徑>`，再跑 `npx vitest run tests/search-golden.test.ts`。
- 站內結果依「標題命中所有詞組 → 其他直接命中 → 關聯展開」排序，各層保留原順序；收合後依代表報導的位置排列。相同或近似標題（忽略空白、標點與常見媒體尾綴）會合併，同媒體重複以「收合 N 則」展開原文，不增加來源數。
- 搜尋框可輸入一句話，例如「最近的電信新聞」：自動拆出時間（今天＝1 天、最近／本週＝7 天、本月＝30 天、近 N 天）並去掉填充詞，輸入主題名時依 `src/search-topics.ts` 擴充同義詞（電信→中華電信、5G、基地台…），口語詞依 `SEARCH_ALIASES` 改用對應主題搜（小偷→竊盜、著火→火災、喝酒開車→酒駕），具體詞（如「車禍」）照字面搜；「台」「臺」視為同字。多個詞時每個詞都要命中，命中後只帶出強關聯（同事件強度 1.5 的不同報導與人工標的後續報導），不帶同城同類的弱關聯。
- `/api/ask` 只在使用者送出問題時，依站內檢索到的事件生成回答與事件引用；支援串流（`stream: true` 回 NDJSON）與最多 3 題的對話紀錄（`history`）；入口在桌面右下角「問 AI」、手機底部導覽「問 AI」，有搜尋文字時清單上方也有「用 AI 回答」；需設定 Pages secret `LLM_API_KEY`，`LLM_BASE_URL`、`LLM_MODEL` 可選。
- `/api/ask` 需綁定 D1 `ASK_DB`（未綁定時回 503；表結構見 `migrations/ask-usage/`，以 `npx wrangler d1 execute <資料庫名> --remote --file <檔案>` 依序套用）；預設每來源每 10 分鐘 5 次、全站每日 200 次，可用 `ASK_IP_LIMIT`、`ASK_DAILY_LIMIT` 調整，限流只儲存來源 IP 的雜湊、不儲存原始 IP。
- `/api/search`（`static/_worker.js`，Cloudflare Pages 進階模式）經自有主機的固定轉發（[`ops/gnews-relay/`](ops/gnews-relay/README.md)；Google 會對 Cloudflare 出口 IP 限流）即時查 Google News，列在「站外即時新聞」區，與站內重複的報導會隱藏，相似的站內事件以按鈕連回關聯網。上游失敗或限流時只顯示提示，站內結果照常。

## CI 排程（`.github/workflows/update-and-deploy.yml`）

> 目前 workflow 依 [ops/operating-state.json](ops/operating-state.json) 規範運作；2026-11-17 已補齊受控復原收據並轉為 ACTIVE。

- 每 30 分（:17/:47）：cwa+police+missing+twnews+rss+gdelt+mofa+ncdr+mnd+cga+twcert 增量；另有獨立備援檢查在正式資料逾 75 分鐘且無近期執行時補觸發
- 每日 18:30 UTC（台北 02:30）：上述來源加上 cdc、tfda 的 exclusive 重建
- 手動 `workflow_dispatch`：`mode` 選來源組合；`renorm_intl=true` 忽略國際快取全量重評（緊急用；平時靠 `INTL_RECALIBRATE_DAYS` 3 天生命週期自然換血）
- 每 2 小時（`.github/workflows/production-health.yml`）：唯讀巡檢正式站的資料新鮮度、每日重建、官方來源停更、站外搜尋與轉發密鑰；失敗時通知（見下一項）。GitHub 的排程事件常被延遲或丟棄，所以巡檢由每輪資料更新結束時的 `health-dispatch` job 以 `workflow_dispatch` 觸發、每 2 小時輪到一次，cron 只是備援。
- 失敗通知（`scripts/notify-alert.mjs`，巡檢與資料更新共用）：第一次失敗開一則 `alert:<workflow>` 標籤的 issue 並指派給 repo 擁有者、發一則 Telegram（`TELEGRAM_BOT_TOKEN`／`TELEGRAM_CHAT_ID`）；持續失敗只更新同一則內文，Telegram 每 24 小時最多提醒一次；恢復時留言、關閉並發一則 Telegram。Telegram 沒回 `ok:true` 時 notify job 會失敗並印出原因。要確認收得到，手動執行「告警測試」（`alert-test.yml`）並勾選 `send`。
- Cloudflare 發佈後會再讀取 canonical `provenance.json`／`domain-coverage.json`，並確認已移除的查詢頁與 API 路由回傳 404。
- 資料更新使用 [`ops/approved-code.json`](ops/approved-code.json) 固定的網站程式碼版本；程式碼發布須走 [發布程序](docs/operations/release-gate.md) 並取得負責人核准。
- AI 端點失效時會保留標記的統計備援；需由管理者更新失效的 GitHub Actions 憑證／模型設定，再以實際排程驗證 AI 摘要恢復。

## 本地開發

```bash
npm install
cp .env.example .env   # 填 LLM_API_KEY 等
npm run dev            # 前端 dev server
npm test               # vitest 全套
npm run build          # tsc + build-network + build-static → dist/
npm run refresh        # 完整來源重建；使用 source-plan 預設清單
npm run refresh:news   # 抓台灣新聞（吃 LLM 成本）
node --env-file=.env scripts/fetch-live.mjs --sources=rss,gdelt   # 抓國際 RSS＋GDELT 補充
```

乾淨 checkout 沒有 `public/data/` 時，`npm run build` 會改用 tmpdir 裡的合成輸入（committed fixture）完成建置，結束後自動刪除；`public/data/` 全程不被寫入，合成事件不會留在工作樹被後續 `npm run refresh` 帶回正式快照。build-static 會在另一個暫存工作目錄建立 `dist/`，產物於結束後一併刪除；checkout 的 `dist/` 不會被建立、清空或覆寫。此路徑僅供 gate 驗證，不產出可部署的 `dist/`。正式資料快照成對存在時則原樣使用，不會被 fixture 覆蓋；只缺一份快照、或資料目錄已有其他狀態檔卻缺事件快照時 build 會直接失敗，不拿合成資料補齊真實狀態。

## 稽核（CI 皆有掛）

```bash
npm run audit:intl-risk        # 國際風險分布病態偵測（high 洗版/low 被洗光）
npm run audit:data-size        # 資料檔尺寸（Cloudflare Pages 單檔 25MiB 上限預警）
npm run audit:network-quality  # 情報網品質
npm run audit:source-freshness # 結構化來源成功時間與更新頻率健康閘門
npm run audit:coverage         # scope/category 每日涵蓋矩陣一致性
npm run audit:curation         # 人工更正 ledger：逐筆套用狀態（conflict/invalid → 失敗）
npm run report:news-sources    # 新聞來源漏斗貢獻報表
```

## 重要環境變數（完整見 `.env.example`）

| 變數 | 用途 |
|---|---|
| `LLM_API_KEY/BASE_URL/MODEL` | 主 LLM（摘要；`NEWS_NORMALIZE_MODE=llm` 時也用於正規化）|
| `LLM_FALLBACK_*` | primary 失敗時備援端點（可選）|
| `SUMMARY_*` | 摘要獨立端點（可選）|
| `INTL_RECALIBRATE_DAYS` | 國際快取評級生命週期（預設 3 天，0 停用）|
| `GDELT_QUERY/TIMESPAN/MAX_RECORDS/TIMEOUT_MS` | GDELT DOC 補充查詢、時間窗、筆數上限與逾時（可選）|
| `NEWS_NORMALIZE_MODE` | 新聞正規化模式：`rules`（預設）或 `llm` |
| `NEWS_RETENTION_DAYS` | 台灣新聞保留窗（預設 5 天）|
| `CWA_API_KEY` | 中央氣象署 API key |

## 文件索引

- `docs/curation/` — 人工更正 ledger（關聯覆寫的格式、狀態與流程）
- [`docs/ground-truth/relations/`](docs/ground-truth/relations/README.md) — 關聯／地點 benchmark（固定 SHA 重播、人工標註、before/after；目前待人工 baseline）
- `docs/operations/` — 線上暫停、驗證與復原程序
- `docs/specs/` — 設計/規格（含 2026-07-03 強化與可持續性計畫）
- `docs/plans/` — 實作計畫
- `docs/reports/` — 診斷報告（含新聞來源漏斗診斷）
- `docs/research/` — 研究與決策紀錄（含授權與權利邊界研究）

## 授權與權利邊界（Licensing & Rights）

本專案儲存庫之公開可見性不代表授予第三方任意再利用許可。詳細權利分層、政府資料條款與內容引用邊界請參見 [`docs/research/issue-19-licensing-decision.md`](docs/research/issue-19-licensing-decision.md)（所有授權選項目前待專案擁有者審核決定）：
- 原創原始碼：保留所有權利，待選定正式開源條款。
- 政府開放資料：受原發布機關之「政府資料開放授權條款」或宣告拘束，保留來源標註。
- 新聞與媒體：僅作必要之標題與短摘要引述並附原文連結，不重新散布全文；權利未知不代表允許再利用。
- 下游發現饋送（Discovery Feed）：遵循相同權利規則，未經授權資料標記為 `REVIEW_REQUIRED`。

## 快照建置

來源更新與 `npm run build:network` 寫入 `public/data`。執行 `npm run build`
才會產生完整、可部署的 `dist` 快照；來源更新期間保留上一份建置快照，
不逐檔覆寫其中內容。開發模式先載入本期完整事件，靜態建置重新產生對應
的地圖投影後，建置產物才使用精簡地圖檔。
