# Deployment Rules

1. 不得直接修改 production 分支。所有變更必須透過 Pull Request。
2. 修改前先執行現有測試（若有）。
3. 修改後必須執行 `npm run check`（若專案有此指令）。
4. 不得讀取、輸出或寫入正式 Secrets 值。
5. 不得刪除 D1 database、KV namespace、R2 bucket、DNS record 或 Worker/Pages project。
6. 資料庫結構變更必須使用 migrations（不得直接 ALTER TABLE）。
7. 不得在同一版本中移除舊欄位並切換新程式。
8. Preview 部署通過驗證後，才可建議合併。
9. 正式站的程式碼版本變更必須由使用者核准；例行資料更新可在稽核通過後自動部署已核准的程式碼版本。
10. Commit message 使用 Conventional Commits 格式。

## 上線規則

1. 本專案狀態：使用中。GitHub Actions、巡檢與資料管線腳本併入 `main` 即生效；網站程式碼（`src/`、`static/`、建置腳本）要等 `ops/approved-code.json` 改到新 commit 並經使用者核准才上線（見 `docs/operations/release-gate.md`）。PR 要寫明屬於哪一種。
2. Issue 在正式站實際驗收通過後才關閉；合併或 CI 綠燈不算。
3. 新排程先手動執行成功一次，才加上 `schedule`。
4. 只檢查「新功能」的巡檢項目，和核准該功能的 `ops/approved-code.json` 更新放在同一個 PR，避免檢查比功能先上線而連續誤報。

## Branch Strategy

- `feature/*` — 功能開發分支
- `main` — 整合/測試與資料管線程式碼；正式網站程式碼由 `ops/approved-code.json` 固定版本
- `production` — 保留的歷史保護分支，不以 push 直接觸發正式部署
- `pipeline-state` — 自動更新的資料快照，不是程式碼發布來源

## Testing

- PR 前必須確保 lint + typecheck + test + build 全部通過。
- 不得跳過或刪除現有測試。新增功能應附帶對應測試。

## Security

- Secrets 只能透過 `wrangler secret put` 或 Cloudflare Dashboard 設定。
- 不得在程式碼、commit、PR description 或 log 中暴露 secret 值。
- 第三方 API Key 只記錄名稱，不記錄值。
