# 提醒：警政新聞 feed 正式版核准仍待處理（2026-12-16）

本文件提醒負責人 XISX：警政新聞 feed 與「警察工作知識查詢」單一入口整合的正式版核准仍未完成，請依下列說明處理。

## 現況

- `ops/approved-code.json` 仍固定於 `6d037509bbeb193484091d0650a33182a8b13e66`（2026-12-07 核准），尚未更新。
- 核准請求 `docs/operations/release-requests/2026-12-12-police-news-feed.md` 至今尚未獲得核准。
- `正式站巡檢` workflow 在 2026-12-15 仍持續失敗，最近觀察到 16:28Z 與 18:27Z 兩次失敗；`更新資料並部署` 則持續以舊核准版本成功執行。
- 推測可能原因：巡檢以 main 的檢查項目對正式站執行，但正式站仍由舊核准版本建置、尚未包含警政新聞 feed，故相關檢查失敗。此為推測，尚未證實。
- 目標的完成標準為「pages.dev 上連續 24 小時 feed 內容新鮮、status 正確且無 summary 欄位」；新版本核准上線前無法開始計時。

## 12-12 之後新增進 main 的內容

- TAI-85：捨棄沒有 title 或沒有 http(s) source_url 的 feed item。
- TAI-92：建置期間 discovery 失敗時，將前一份 feed 標記為 stale，stale reason 為 `generator_failed`。
- TAI-87：feed 沒有 item、或連續 6 小時沒有新內容時，巡檢判定失敗。
- TAI-98：feed 回應缺少針對 https://reese-max.github.io 的 `Access-Control-Allow-Origin` 時，巡檢判定失敗。
- TAI-103：https://police-knowledge.pages.dev 的 `/`、`/news` 或 `/taichung-police-intel/national/` 無法存取時，巡檢判定失敗。
- TAI-104：https://police-knowledge.pages.dev 的 `/news` 頁面資源（assets）無法載入時，巡檢判定失敗。
- TAI-86、TAI-91：404 頁與維護頁在統一 host 上改用相對連結。
- TAI-102：搜尋結果連結更名為「同時查官方資料」。
- TAI-79：feed 文件新增 discovery_adapter.py 相容性說明。
- TAI-99：README 更名為「警察工作知識查詢｜新聞」。

## 請 XISX 核准

1. XISX 選定一個 40 字元的 main commit SHA，且該 commit 的 `test` 與 `build-preview` checks 皆已通過。
2. XISX 另開一個獨立 PR，只變更 `ops/approved-code.json`。
3. 該 PR 合併後，下一次 `更新資料並部署` 執行時即以此版本建置並部署正式站。
4. PM 與各 agent 不得變更核准版本；僅負責人可依 `docs/operations/release-gate.md` 核准。

## 核准後驗收

驗收項目沿用 `docs/operations/release-requests/2026-12-12-police-news-feed.md` 的清單，並新增下列檢查：

- [ ] `正式站巡檢` 通過。
- [ ] `https://taiwan-intel-dashboard.pages.dev/data/govintel-discovery.json` 的 `status` 為 `ok`，且連續 24 小時內每次 refresh 後 `generated_at` 皆有更新。
- [ ] 所有 item 皆不含 `summary`、`excerpt`、`content`、`full_text`、`image`、`image_url` 任一鍵。
- [ ] 帶 `Origin: https://reese-max.github.io` 的請求，`Access-Control-Allow-Origin` 回應標頭回顯該 origin。
- [ ] https://police-knowledge.pages.dev/news 回應 200。

回退方式：另開一個由負責人核准的 PR，將 `ops/approved-code.json` 改回 `6d037509bbeb193484091d0650a33182a8b13e66`。
