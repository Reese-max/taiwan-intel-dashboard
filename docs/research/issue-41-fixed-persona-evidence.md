# #41 固定 50 情境稽核證據與決策

**建議 `NEEDS_OWNER_DECISION`。保留 #41，符合資格的輪次仍為 `0/2`。** 優先沿用 PR #185 的 AI 關聯基準補齊 #43，並由負責人決定地點方面要驗證的 prediction 路徑及覆蓋要求。現有證據已足以重播關聯錯誤，但地點角色沒有可比較樣本。待所有適用阻擋項處置完成，再依原規範累計兩輪。此報告的實驗只涵蓋文件 ID 與 benchmark。

查閱日期為 **2026-12-02（台灣時間）**。本機與 GitHub `main` 核對到 `4cb7160f81dc6cc74d0cb144e2ad428191cf96fa`。下文原始碼與文件行號以此 SHA 為準，另有標明者以其固定版本為準。

## 已回答與仍缺少的證據

| 問題 | 查核結果 |
| --- | --- |
| #41 是否已被後續 PR 回答？ | #41 仍開啟。PR #48 合併一份 Round 5，該輪自錄 `0/2`（`docs/audits/50-persona-round-5-2026-09-17.md:226–234`）。Round 6 的 PR #71 和機器檢核 tracker 的 PR #73 均關閉且未合併，兩者也沒有聲稱滿足 runtime 條件。10/25 issue 正文評估 50/50 並記錄八類本機瀏覽器路徑，結論仍是 `0/2`。[#41 正文及留言](https://github.com/Reese-max/taiwan-intel-dashboard/issues/41) · [PR #48](https://github.com/Reese-max/taiwan-intel-dashboard/pull/48) · [PR #71](https://github.com/Reese-max/taiwan-intel-dashboard/pull/71) · [PR #73](https://github.com/Reese-max/taiwan-intel-dashboard/pull/73) |
| Round 5 的 blocker 現況？ | #38、#42、#44、#47 已以 `COMPLETED` 關閉。#38 首繪會取得 manifest，map hash 缺失或不符就回傳 `null`（`src/main.ts:1356`、`src/data/loader.ts:218–262`），已有跨版本 S1/S2 的瀏覽器測試定義（`e2e/cohort-first-paint.spec.ts:65`）。#42 的 `main` 生效規則要求 PR、`test` 與 `build-preview`。#44 已有 ledger 與重建時的讀取路徑（見下方）。#47 現有測試支援固定快照（`tests/govintel-discovery.test.ts:286–329`），建置修正亦已合併。這次沿用各 issue 的既有處置，執行證據限於實際覆蓋範圍。[#38](https://github.com/Reese-max/taiwan-intel-dashboard/issues/38) · [PR #45](https://github.com/Reese-max/taiwan-intel-dashboard/pull/45) · [PR #46](https://github.com/Reese-max/taiwan-intel-dashboard/pull/46) · [#42](https://github.com/Reese-max/taiwan-intel-dashboard/issues/42) · [PR #78](https://github.com/Reese-max/taiwan-intel-dashboard/pull/78) · [main 規則](https://api.github.com/repos/Reese-max/taiwan-intel-dashboard/rules/branches/main) · [#44](https://github.com/Reese-max/taiwan-intel-dashboard/issues/44) · [#47](https://github.com/Reese-max/taiwan-intel-dashboard/issues/47) · [PR #69](https://github.com/Reese-max/taiwan-intel-dashboard/pull/69) |
| #43 是否還缺「人工」標註？ | 10/25 的 #41 正文反映當時的規則。11/17 PR #113 及 #43 現行正文都記載負責人允許 `labeledBy=ai` 的逐筆查證定稿代替人工計分。`agent-draft` 仍排除（`scripts/lib/ground-truth-relations.mjs:22,427,447`）。已合併的 PR #79 提供抽樣與 runner，#113 提供 AI 計分資格。兩份 `main` 的 v1 定稿檔仍是空 blob，PR #185 已提出定稿與可重播的基準，查閱時仍開啟。#43 是查到唯一仍開啟的具體 P0/P1/P2 blocker，#41 是總表。[#43](https://github.com/Reese-max/taiwan-intel-dashboard/issues/43) · [PR #79](https://github.com/Reese-max/taiwan-intel-dashboard/pull/79) · [PR #113](https://github.com/Reese-max/taiwan-intel-dashboard/pull/113) · [PR #185](https://github.com/Reese-max/taiwan-intel-dashboard/pull/185) |

#44 的可核對路徑從 `scripts/build-network.mjs:125` 讀取 ledger，在 `scripts/lib/correlate.mjs:275` 套用更正。`docs/ground-truth/relations/README.md:68–72` 另記錄 benchmark 抽樣的 split 限制。#36、#37、#17、#18 亦已 `COMPLETED` 關閉。10/25 所述 `DEGRADED` 已由 11/17 恢復收據更新，`ops/operating-state.json:3,15` 宣告 `ACTIVE` 並指向收據。收據涵蓋排程與發布復原，且記錄當時 AI 摘要仍使用統計備援。 [#36](https://github.com/Reese-max/taiwan-intel-dashboard/issues/36) · [#37](https://github.com/Reese-max/taiwan-intel-dashboard/issues/37) · [#17](https://github.com/Reese-max/taiwan-intel-dashboard/issues/17) · [#18](https://github.com/Reese-max/taiwan-intel-dashboard/issues/18) · [11/17 恢復收據](../operations/receipts/restore-2026-11-17.md)

## CLEAN 條件逐項核對

固定 50 情境與五項停止條件查自 `autodev-ng` protocol。兩份規範的路徑歷史各只有一次提交，採固定版本引用。Issue Quality v2 要求區分源碼與實際執行證據，依可核對路徑及版本計入。#41 另明訂輪次獨立與舊報告保留。 [固定 50 情境規範](https://github.com/Reese-max/autodev-ng/blob/11b8be2b84d20c2234142f0542b5f05d31891abc/docs/portfolio-audit/2026-09-06-50-persona-audit.md#停止條件) · [Issue Quality v2](https://github.com/Reese-max/autodev-ng/blob/4aa5c0469994b6dc008614d967e32f5b1e1c93fd/docs/portfolio-audit/2026-09-14-issue-quality-v2.md)

| 停止條件 | 截至本次查閱 |
| --- | --- |
| 所有適用 P0/P1/P2 已關閉或有明確 `not_planned` 理由 | **未滿足。** #43 仍開啟，亦未見 `not_planned` 處置。 |
| 在最新 default SHA 完整重跑 A01–J05 | **未取得。** Round 5 與 10/25 issue 評估都可核對 50 個 ID，但綁定較早 SHA。GitHub `main` 的 `docs/audits` 與 #41 連結的 PR 未見本次基線的完整新版矩陣。 |
| 靜態路徑沒有新的可重現問題 | **未完成本輪驗收。** 本次做歷史 blocker 差異比對與兩個離線實驗。全路徑來源查閱與查重仍屬新版完整輪次。 |
| 核心 happy path、錯誤路徑、手機／窄螢幕有 runtime 收據 | **部分。** 10/25 評估有較早 SHA 的本機操作、失敗與重試證據，另記錄實機觸控、輔助技術語音與歷史 Preview cohort 未驗。PR #184 的 `test` 和 `verify-preview` 已成功，`scripts/verify-preview-deployment.mjs:83–107` 的瀏覽器項目主要是桌面與窄視窗、國內／國際切換及畫面檢查。測試腳本與現行 `e2e/cohort-retry.spec.ts:38–155` 可重用，需對應實際執行的版本、場景與結果。 [PR #184 的測試](https://github.com/Reese-max/taiwan-intel-dashboard/actions/runs/46286671009/job/141420761941) · [PR #184 的 Preview 驗證](https://github.com/Reese-max/taiwan-intel-dashboard/actions/runs/46286675696/job/141421276901) |
| 連續兩輪獨立合格且無新增 P0/P1/P2 | **`0/2`。** #41 最近一筆完整評估明記不合格。針對 #38 的單項報告、只有 ID 的靜態檢查、PR／發佈健康檢查都未提交可計入的新輪次。 |

現行 `main` 對應的 GitHub 巡檢 run `46761438631` 成功。資料部署 run 的核准程式碼另由 `ops/approved-code.json:2` 釘選 `3becd95`，部署流程在該 checkout 執行 `npm run check`（`.github/workflows/update-and-deploy.yml:102–130`）。收據應分別掛在 workflow head、受測程式版本及資料 cohort 上。 [巡檢 run](https://github.com/Reese-max/taiwan-intel-dashboard/actions/runs/46761438631) · [資料部署 run](https://github.com/Reese-max/taiwan-intel-dashboard/actions/runs/46754461977)

已讀回 PR #184 的 Preview 驗證收據（artifact `15319429633`，JSON SHA-256 `11e4060b4d5185aa1feaa61c1c3245dd7d65a82c7e4eb0db7ebbd35a0eab834a`）。當時 30 個檔案通過位元比對，`1440×900` 與 `390×844` 各測國內、國際，兩者 `pageErrors=0`。收據的 `codeSha=5b885e7a9bc7302a5e0c8b504728e24dc85be0a5` 是 PR 的測試合併提交，與 `main@4cb7160` 的 Git tree 同為 `4272752b87ca3ae8080a88e788722eda5768b5aa`。其資料為 `cohort-20261129-06a719ac`，時間 `2026-11-29T16:57:49.928Z`。這是既有 Preview 的有限 runtime 證據。本次未重新執行該 Preview，也未取得 10/25 評估所缺的另一個 `cbdf5726` Preview 收據。 [驗證工件](https://github.com/Reese-max/taiwan-intel-dashboard/actions/runs/46286675696/artifacts/15319429633) · [測試合併提交](https://github.com/Reese-max/taiwan-intel-dashboard/commit/5b885e7a9bc7302a5e0c8b504728e24dc85be0a5)

## 離線重播

從 repo 根目錄使用 Node v26.7.0 執行 [一次性查核程式](issue-41-replay.mjs)。它讀取已提交的 fixtures，可選讀交付的 #41 Markdown 快照與 PR #185 的唯讀來源副本。原始輸出含輸入、規則與結果雜湊。 [原始輸出](issue-41-replay.txt)

```bash
node docs/research/issue-41-replay.mjs
# 有 #41 交付快照與 PR 來源副本時
node docs/research/issue-41-replay.mjs ../issues/41.md ../issue41-pr185-replay
```

PR 來源副本用 `git archive 1fa6b6d51da0f2475a29da4a1cc817045fe9c1c2 scripts/lib scripts/ground-truth-benchmark.mjs docs/ground-truth/relations` 解開至 `../issue41-pr185-replay`，取自本 clone 已有且與 GitHub PR head 相同的物件。重播結束碼 `0`。兩份歷史矩陣各有順序相同且唯一的 50 個 ID；此實驗只檢查 ID，內容與 runtime 判斷仍依歷史收據。

| 輸入 | 實測 |
| --- | --- |
| `main` 的 v1 定稿檔 | 276 筆事件，`labelSources={}`。關聯與地點可計分筆數均為 0，狀態 `needs_review`。 |
| `main` 的 v1 候選檔 | 150 組 pair 未標註、40 筆地點 `agent-draft` 全部排除。仍為 `needs_review`，各分數無分母。兩組輸入都各重播兩次，比對完整 JSON 相同。 |
| PR #185 `1fa6b6d` 的定稿檔 | 重播的完整 JSON 與當版 `baseline-v1.json` 相同。279 筆事件、159 組 pair、40 筆地點，`labelSources={"ai":199}`。同案 precision `30/59`、recall `30/43`，誤併 `29/116`、漏連 `17/77`。地點角色 `0/0`（`null`）、精度 `1/9`、區域 `8/9`、unknown `40/40`。 |

PR #185 的 README 記載來源例及盲抽覆核，並說明歷史快照缺 `locationRole`、最大切分群組有 77 筆標註。重播只驗證該固定樣本、既有欄位及計算。成對抽樣與故事群組使樣本相依，無法從這些比例推算全站錯誤率。`predictionsHash=null` 表示比較歷史快照的欄位。現行 runner 接受另附同事件、只變更地點欄位的 `--predictions`（`scripts/ground-truth-benchmark.mjs:36–54,81–89`）。`status=baseline` 的條件可因有合格來源標註而成立（同檔 `:133–136`），驗收仍須逐維度看分母與棄答。 [PR #185 固定版本的證據與指標](https://github.com/Reese-max/taiwan-intel-dashboard/blob/1fa6b6d51da0f2475a29da4a1cc817045fe9c1c2/docs/ground-truth/relations/README.md)

## 負責人要決定的取捨

1. **建議先承認 PR #185 作為關聯的第一版參照，並保留 #43 的地點驗證工作。** 這可立即提供可追溯的誤併／漏連樣本。請資料維護者使用相同的 v1 標註集與事件版本，以明確的上游程式／規則版本產出地點 prediction，先確認角色與精度的有效覆蓋，再由負責人按 #43 的使用情境決定是否納入與如何比較。收據應包含來源與標註 hashes、版本、policy、`predictionsHash`、按 tuning／holdout 的分子分母及 unknown，並附可回到來源的分歧與比對結果。先看覆蓋與錯誤成本，再定品質門檻。若維護者選擇縮為關聯限定範圍，請明確記錄地點項目的實質處置與理由後才更新 #43 的阻擋狀態。
2. **補齊 #43 的適用處置後排兩輪稽核。** 兩位獨立驗證者各用當輪最新 default SHA 及不變的 A01–J05 角色／目標，交付各 50 列、十個稽核面向、已知缺陷回歸紀錄及可核對的新增／重複問題判斷。先跑固定 cohort 的開站／切換／看事件、錯誤／重試、窄視窗，再跑 #38 的異版與恢復。保留版本、快照 ID、工件及執行紀錄，標示未執行情境。若有適用的未處置 P0/P1/P2，或任一輪缺必要收據，該輪不能計入。

| 剩餘情境 | 誰做、交付什麼 |
| --- | --- |
| 已有 Preview 或日後已核准的 Preview | 維運提供既有不可變網址、受測 code SHA、snapshot ID、工件與驗證收據。驗證者以同組資料執行核心／錯誤／窄視窗情境，交付每步結果、截圖或 trace，供重新驗證 #38。需要發布新版本時另循授權。 |
| 實機觸控或螢幕閱讀器（例如 F03、G02） | 測試者以實機觸控與可用的 AT 記錄裝置、瀏覽器、AT 版本、焦點時序與實際播報。本機 pointer click 或 DOM role 僅支援其各自覆蓋的路徑。 |
| 長時間觀測、真實 provider 與正式站復原（例如 C05、J03） | 維運先界定支援範圍及所需路徑。若是當輪必要項，交付有時間窗的區段指標、失敗與恢復紀錄及使用的版本；如涉及付費、帳號、排程或正式站狀態變更，另行取得授權。無相關執行時標記未驗，既有復原收據保留原範圍。 |

Refs #41
