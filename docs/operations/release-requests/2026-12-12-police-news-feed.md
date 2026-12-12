# 正式版核准請求：警政新聞 feed 與單一入口整合（2026-12-12）

本文件請求負責人 XISX 核准新的正式站程式碼版本，讓警政新聞 feed（`govintel-discovery.json`）與「警察工作知識查詢」單一入口整合上線。核准流程依 `docs/operations/release-gate.md` 執行。

## 目前核准版本

- `ops/approved-code.json` 目前固定於 `6d037509bbeb193484091d0650a33182a8b13e66`（2026-12-07 核准）。
- 此版本早於警政新聞 feed 與兩站整合的所有合併工作，因此 https://taiwan-intel-dashboard.pages.dev 尚未包含下列任何內容。
- `正式站巡檢` workflow 自 2026-12-11 22:26Z 起每次執行皆失敗；核准新版本上線後必須重新檢查巡檢結果。本文件不斷言失敗原因。

## 待核准內容

以下為本次請求涵蓋的 main 主要 commit：

- `0b30a84` fix(feeds): drop the summary field from govintel discovery feed items
- `a73a3fe` feat(feeds): mark govintel discovery feed stale on old or missing data
- `fdcfc97` feat(feeds): allow reese-max.github.io to read govintel-discovery.json cross-origin
- `fa19726` feat(feeds): reflect allowlisted Origin for govintel-discovery.json CORS
- `bcbd52c` feat(feeds): forbid summary/excerpt/full-text/image keys in govintel discovery schema
- `9c4ad5c` fix(feeds): include 警政政策/資安政策 in govintel discovery whitelist
- `aab76db` feat(ui): rename page title and header brand to 警察工作知識查詢
- `89be36a` feat(ui): add shared 查詢｜問一句｜議會備詢｜新聞｜地圖 header nav
- `b04b4bf` feat(ui): use relative 查官方資料 links on the unified police-knowledge.pages.dev host
- `ddca03d` feat(ui): use relative 警察工作知識查詢 header link on unified host
- `97d3f76` feat(ui): open map view from shared-nav 地圖 link via #view=map
- `e54373f` fix(ui): replace lone surrogates before building 查官方資料 links

若核准時候選版本為 main HEAD，則上述之後進入 main 的 commit 亦一併包含。

## 核准方式

1. XISX 選定一個 40 字元的 main commit SHA，且該 commit 的 `test` 與 `build-preview` checks 皆已通過。
2. XISX 另開一個獨立 PR，只變更 `ops/approved-code.json`。
3. PM 與各 agent 不得變更核准版本；僅負責人可依 `docs/operations/release-gate.md` 核准。
4. 該 PR 合併後，下一次 `更新資料並部署` 執行時即以此版本建置並部署正式站。

## 上線後驗收

- [ ] `https://taiwan-intel-dashboard.pages.dev/data/govintel-discovery.json` 回應 200。
- [ ] `generated_at` 距現在 120 分鐘以內。
- [ ] `status` 只有在 `stale` 為 false 時才為 `ok`，且此時 `stale_reasons` 為空。
- [ ] 所有 item 皆不含 `summary`、`excerpt`、`content`、`full_text`、`image`、`image_url` 任一鍵。
- [ ] 帶 `Origin: https://reese-max.github.io` 與 `Origin: https://police-knowledge.pages.dev` 請求時，`Access-Control-Allow-Origin` 回應標頭回顯該 origin。
- [ ] 連續 24 小時內，每次 refresh 後 `generated_at` 皆有更新。
- [ ] `正式站巡檢` 通過。
- [ ] https://police-knowledge.pages.dev/news 回應 200。

## 回退

回退方式為另開一個由負責人核准的 PR，將 `ops/approved-code.json` 改回 `6d037509bbeb193484091d0650a33182a8b13e66`；合併後由下一輪 `更新資料並部署` 部署回原版本。
