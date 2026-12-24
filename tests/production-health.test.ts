import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
// @ts-expect-error — JS ESM module without types
import { KNOWN_OUTAGES_FILE, dispatchHealthCheck, evaluateProductionHealth, isHealthTurn, parseKnownOutages } from "../scripts/production-health.mjs";
import YAML from "yaml";
// @ts-expect-error — JS ESM module without types
import { OFFICIAL_SOURCE_META } from "../scripts/lib/fetch-official.mjs";

const NOW = Date.parse("2026-11-26T03:00:00.000Z");
const provenance = (over: Record<string, unknown> = {}) => ({
  generatedAt: "2026-11-26T02:40:00.000Z",
  pipeline: { twnews: { llmGate: { failedBatches: 0, skippedBatches: 0 } } },
  sources: [{ datasetId: "tfda-noncompliant-food", lastAttemptAt: "2026-11-25T18:40:00.000Z" }],
  ...over,
});
const healthy = { provenance: provenance(), searchUpstreams: ["ok", "ok"], relayStatus: 401, now: NOW };

describe("production health", () => {
  it("正常狀態沒有失敗與警告", () => {
    expect(evaluateProductionHealth(healthy)).toEqual({ ok: true, failures: [], warnings: [] });
  });

  it("資料超過 120 分鐘沒更新算失敗", () => {
    const r = evaluateProductionHealth({ ...healthy, provenance: provenance({ generatedAt: "2026-11-26T00:50:00.000Z" }) });
    expect(r.ok).toBe(false);
    expect(r.failures.join()).toMatch(/130 分鐘/);
  });

  it("門檻邊界用原始值比較，未來超過 5 分鐘的時間戳算異常（跨家族審查重現）", () => {
    // 120 分 29 秒：四捨五入後會被當成 120 分而放行
    expect(evaluateProductionHealth({ ...healthy, provenance: provenance({ generatedAt: "2026-11-26T00:59:31.000Z" }) }).ok).toBe(false);
    const future = provenance({
      generatedAt: "2026-11-26T03:06:00.000Z",
      sources: [{ datasetId: "tfda-noncompliant-food", lastAttemptAt: "2026-11-27T00:00:00.000Z" }],
    });
    const r = evaluateProductionHealth({ ...healthy, provenance: future });
    expect(r.ok).toBe(false);
    expect(r.failures.join()).toMatch(/未來/);
    // 時鐘誤差 5 分鐘內照常
    expect(evaluateProductionHealth({ ...healthy, provenance: provenance({ generatedAt: "2026-11-26T03:04:00.000Z" }) }).ok).toBe(true);
  });

  it("讀不到 provenance（網路錯誤）算失敗", () => {
    const r = evaluateProductionHealth({ ...healthy, provenance: null });
    expect(r.ok).toBe(false);
    expect(r.failures.join()).toMatch(/時間不明/);
  });

  it("補跑在時窗尾端才跑完（約 32 小時）不誤報", () => {
    // 前一天 12:32Z 手動 daily、當晚 cron 被丟，次晚補跑 20:30Z 派出、21:00Z 前跑完 → 檢查時約 32 小時
    const late = provenance({ sources: [{ datasetId: "tfda-noncompliant-food", lastAttemptAt: "2026-11-24T19:00:00.000Z" }] });
    expect(evaluateProductionHealth({ ...healthy, provenance: late }).ok).toBe(true);
  });

  it("每日來源超過 34 小時沒嘗試算失敗（cron 與補跑都沒發生）", () => {
    const stale = provenance({ sources: [{ datasetId: "tfda-noncompliant-food", lastAttemptAt: "2026-11-24T16:00:00.000Z" }] });
    const r = evaluateProductionHealth({ ...healthy, provenance: stale });
    expect(r.ok).toBe(false);
    expect(r.failures.join()).toMatch(/每日重建/);
    expect(evaluateProductionHealth({ ...healthy, provenance: provenance({ sources: [] }) }).failures.join()).toMatch(/每日重建/);
  });

  it("站外搜尋兩次都不是 ok 才算失敗，一次失敗只是警告", () => {
    expect(evaluateProductionHealth({ ...healthy, searchUpstreams: ["error", "error"] }).ok).toBe(false);
    const once = evaluateProductionHealth({ ...healthy, searchUpstreams: ["error", "ok"] });
    expect(once.ok).toBe(true);
    expect(once.warnings.join()).toMatch(/站外搜尋/);
  });

  it("轉發服務不帶密鑰卻沒回 401 算失敗", () => {
    expect(evaluateProductionHealth({ ...healthy, relayStatus: 200 }).failures.join()).toMatch(/401/);
    expect(evaluateProductionHealth({ ...healthy, relayStatus: undefined }).ok).toBe(false);
  });

  it("轉發連線失敗但同輪有搜尋成功只列警告，並寫明無法確認密鑰檢查", () => {
    const r = evaluateProductionHealth({ ...healthy, searchUpstreams: ["error:timeout", "ok"], relayStatus: 0, relayError: "UND_ERR_CONNECT_TIMEOUT" });
    expect(r).toMatchObject({ ok: true, failures: [] });
    expect(r.warnings.join()).toMatch(/UND_ERR_CONNECT_TIMEOUT.*本輪無法確認密鑰檢查是否有效/);
    expect(r.warnings.join()).toMatch(/站外搜尋部分失敗.*timeout/);
  });

  it("搜尋成功也不放寬真的回了 401 以外的狀態", () => {
    for (const relayStatus of [200, 403, 502]) {
      const r = evaluateProductionHealth({ ...healthy, relayStatus });
      expect(r.failures).toEqual([`轉發服務不帶密鑰應回 401，實際 ${relayStatus}`]);
    }
  });

  it("搜尋全部失敗時轉發連線失敗仍算失敗，兩者都帶出原因", () => {
    const r = evaluateProductionHealth({ ...healthy, searchUpstreams: ["error:timeout", "error:HTTP 502"], relayStatus: 0, relayError: "ENOTFOUND" });
    expect(r.failures).toHaveLength(2);
    expect(r.failures.join()).toMatch(/站外搜尋全部失敗.*timeout.*HTTP 502.*連線失敗（ENOTFOUND）/);
  });

  it("LLM 複核失敗或跳過批次只列警告", () => {
    const r = evaluateProductionHealth({
      ...healthy,
      provenance: provenance({ pipeline: { twnews: { llmGate: { failedBatches: 1, skippedBatches: 2 } } } }),
    });
    expect(r.ok).toBe(true);
    expect(r.warnings.join()).toMatch(/LLM 複核/);
  });

  describe("官方來源停更", () => {
    const tfda = { datasetId: "tfda-noncompliant-food", lastAttemptAt: "2026-11-25T18:40:00.000Z" };
    const taipower = (lastSuccessAt?: string) => ({
      name: "台電", type: "gov-open-data", datasetId: "taipower-supply-demand", maxAgeHours: 6, configured: true,
      lastSuccessAt, stale: true, error: "service.taipower.com.tw fetch failed",
    });
    const check = (sources: unknown[], knownOutages: unknown[] = []) =>
      evaluateProductionHealth({ ...healthy, provenance: provenance({ sources: [tfda, ...sources] }), knownOutages });
    const known = (reviewBy: string) =>
      parseKnownOutages({ schemaVersion: 1, outages: [{ datasetId: "taipower-supply-demand", since: "2026-11-24", reviewBy, reason: "擋境外 IP" }] });

    it("超過來源上限仍未成功更新算失敗，並帶出錯誤訊息", () => {
      const r = check([taipower("2026-11-25T18:40:00.000Z")]);
      expect(r.ok).toBe(false);
      expect(r.failures.join()).toMatch(/來源停更：台電 已 8\.0 小時未成功更新（上限 6 小時）：service\.taipower/);
      expect(check([taipower(undefined)]).failures.join()).toMatch(/沒有成功更新紀錄/);
    });

    it("短暫失敗、上限較短的來源未滿 6 小時、每日來源的正常間隔都不報", () => {
      expect(check([taipower("2026-11-25T21:00:00.000Z")]).ok).toBe(true);
      const river = { ...taipower("2026-11-25T21:40:00.000Z"), datasetId: "wra-river-levels", maxAgeHours: 2 };
      expect(check([river])).toEqual({ ok: true, failures: [], warnings: [] });
      const daily = { type: "gov-open-data", datasetId: "13166", lastSuccessAt: "2026-11-24T18:40:00.000Z", skippedThisRun: true };
      expect(check([daily]).ok).toBe(true);
      expect(check([{ ...daily, lastSuccessAt: "2026-11-24T02:00:00.000Z" }]).ok).toBe(false);
    });

    it("未設定的來源與新聞 feed 不檢查；管線整體停擺不逐一重報來源", () => {
      expect(check([{ ...taipower(undefined), configured: false }, { type: "news-rss", lastSuccessAt: "2026-11-01T00:00:00.000Z" }]).ok).toBe(true);
      const stalled = evaluateProductionHealth({
        ...healthy,
        provenance: provenance({ generatedAt: "2026-11-25T20:00:00.000Z", sources: [tfda, taipower("2026-11-25T18:40:00.000Z")] }),
      });
      expect(stalled.failures).toHaveLength(1);
      expect(stalled.failures[0]).toMatch(/420 分鐘未更新/);
    });

    it("已登記的停更在複查日（台北時間）結束前只列警告，過期重新報警", () => {
      const sources = [taipower("2026-11-25T18:40:00.000Z")];
      const acked = check(sources, known("2026-11-26"));
      expect(acked.ok).toBe(true);
      expect(acked.warnings.join()).toMatch(/已登記停更（2026-11-26 前複查）：台電.*擋境外 IP/);
      const expired = check(sources, known("2026-11-25"));
      expect(expired.ok).toBe(false);
      expect(expired.failures.join()).toMatch(/登記已於 2026-11-25 到期/);
    });

    it("來源恢復後提醒移除登記", () => {
      const r = check([{ ...taipower("2026-11-26T02:39:00.000Z"), stale: undefined }], known("2026-11-30"));
      expect(r.ok).toBe(true);
      expect(r.warnings.join()).toMatch(/taipower-supply-demand 已恢復.*移除登記/);
    });

    it("登記檔格式錯誤直接報錯，不靜音", () => {
      const entry = { datasetId: "x", since: "2026-11-24", reviewBy: "2026-11-30", reason: "r" };
      expect(() => parseKnownOutages({ outages: [entry] })).toThrow(/schemaVersion/);
      expect(() => parseKnownOutages({ schemaVersion: 1, outages: [entry, entry] })).toThrow(/重複/);
      expect(() => parseKnownOutages({ schemaVersion: 1, outages: [{ ...entry, reviewBy: "下週" }] })).toThrow(/YYYY-MM-DD/);
      expect(() => parseKnownOutages({ schemaVersion: 1, outages: [{ ...entry, reason: " " }] })).toThrow(/reason/);
    });

    it("repo 內的登記檔格式正確，且只登記管線認得的官方來源", () => {
      const entries = parseKnownOutages(JSON.parse(readFileSync(KNOWN_OUTAGES_FILE, "utf8")));
      const datasetIds = new Set(Object.values(OFFICIAL_SOURCE_META).map((meta) => (meta as { datasetId: string }).datasetId));
      for (const entry of entries) expect(datasetIds).toContain(entry.datasetId);
    });
  });
});

describe("production health 觸發", () => {
  const RUN_ID = 4697;
  const env = { token: "t", repository: "Reese-max/taiwan-intel-dashboard", runId: RUN_ID, sleepImpl: async () => {} };
  const api = (createdAt: string | undefined, dispatchStatus = 204) => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const fetchImpl = async (url: string, init: { method?: string; body?: string } = {}) => {
      calls.push({ url, method: init.method ?? "GET", body: init.body });
      return init.method === "POST"
        ? new Response(null, { status: dispatchStatus })
        : new Response(JSON.stringify({ id: RUN_ID, created_at: createdAt }), { status: 200 });
    };
    return { calls, fetchImpl };
  };

  it("每 2 小時輪到一次", () => {
    // 接力每 30 分鐘建立一輪，逐輪慢 1 秒；連續 8 輪（4 小時）只輪到 2 次
    const created = ["14:38:47", "15:08:47", "15:38:48", "16:08:49", "16:38:50", "17:08:51", "17:38:52", "18:08:53"];
    expect(created.filter((t) => isHealthTurn(`2026-11-29T${t}Z`))).toEqual(["16:08:49", "18:08:53"]);
    // 建立時間跨過半點邊界仍是每 2 小時一次
    expect(["13:59:59", "14:29:59", "14:59:59", "15:29:59", "15:59:59", "16:29:59"]
      .filter((t) => isHealthTurn(`2026-11-29T${t}Z`))).toEqual(["14:29:59", "16:29:59"]);
    // 讀不到時間照常巡檢，不靜默略過
    expect(isHealthTurn("")).toBe(true);
    expect(isHealthTurn(undefined)).toBe(true);
  });

  it("輪到時對巡檢 workflow 送出 main 的 workflow_dispatch", async () => {
    const { calls, fetchImpl } = api("2026-11-29T16:08:49Z");
    await expect(dispatchHealthCheck({ ...env, fetchImpl })).resolves.toEqual({ action: "dispatch" });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET https://api.github.com/repos/Reese-max/taiwan-intel-dashboard/actions/runs/${RUN_ID}`,
      "POST https://api.github.com/repos/Reese-max/taiwan-intel-dashboard/actions/workflows/production-health.yml/dispatches",
    ]);
    expect(JSON.parse(calls[1].body!)).toEqual({ ref: "main" });
  });

  it("沒輪到時不送出任何 dispatch", async () => {
    const { calls, fetchImpl } = api("2026-11-29T16:38:50Z");
    await expect(dispatchHealthCheck({ ...env, fetchImpl })).resolves.toEqual({ action: "skip", reason: "not-this-turn" });
    expect(calls).toHaveLength(1);
  });

  it("非預期 repo、缺 token 或 dispatch 被拒都直接報錯", async () => {
    const { fetchImpl } = api("2026-11-29T16:08:49Z");
    await expect(dispatchHealthCheck({ ...env, fetchImpl, repository: "someone/fork" })).rejects.toThrow(/expected repository/);
    await expect(dispatchHealthCheck({ ...env, fetchImpl, token: "" })).rejects.toThrow(/GITHUB_TOKEN/);
    await expect(dispatchHealthCheck({ ...env, fetchImpl: api("2026-11-29T16:08:49Z", 403).fetchImpl })).rejects.toThrow(/403/);
  });

  it("巡檢 workflow 只在 main 執行，secrets 只給通知 job", () => {
    const workflow = YAML.parse(readFileSync(".github/workflows/production-health.yml", "utf8"));
    expect(Object.keys(workflow.on).sort()).toEqual(["schedule", "workflow_dispatch"]);
    expect(workflow.permissions).toEqual({ contents: "read" });
    for (const job of Object.values(workflow.jobs) as Array<{ if: string }>) expect(job.if).toContain("github.ref == 'refs/heads/main'");
    const { check, notify } = workflow.jobs;
    expect(JSON.stringify(check)).not.toContain("secrets.");
    expect(check.steps.at(-1)).toEqual({ name: "巡檢正式站", run: "node scripts/production-health.mjs" });
    expect(notify.permissions).toEqual({});
    expect(notify.needs).toBe("check");
    expect(notify.if).toContain("needs.check.result == 'failure'");
  });

  it("資料更新每輪結束時呼叫 --dispatch，條件與接力相同，且不擋接力與通知", () => {
    const { jobs } = YAML.parse(readFileSync(".github/workflows/update-and-deploy.yml", "utf8"));
    const job = jobs["health-dispatch"];
    expect(job.if).toBe(jobs["next-refresh"].if);
    expect(job.needs).toEqual(expect.arrayContaining(["operating-state", "deploy"]));
    expect(job.permissions).toEqual({ actions: "write", contents: "read" });
    expect(JSON.stringify(job)).not.toContain("secrets.");
    expect(job.steps.at(-1)).toMatchObject({ env: { GITHUB_TOKEN: "${{ github.token }}" }, run: "node scripts/production-health.mjs --dispatch" });
    for (const name of ["next-refresh", "notify"]) expect(jobs[name].needs).not.toContain("health-dispatch");
    expect(YAML.parse(readFileSync(".github/workflows/production-health.yml", "utf8")).on).toHaveProperty("workflow_dispatch");
  });
});
