import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
// @ts-expect-error — JS ESM module without types
import { KNOWN_OUTAGES_FILE, evaluateProductionHealth, parseKnownOutages } from "../scripts/production-health.mjs";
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
    expect(evaluateProductionHealth({ ...healthy, relayStatus: 0 }).ok).toBe(false);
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
