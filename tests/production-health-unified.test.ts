import { describe, expect, it } from "vitest";

// @ts-expect-error — JS ESM module without types
import { evaluateProductionHealth, evaluateUnifiedEntry, UNIFIED_PROBE_PATHS, UNIFIED_SITE } from "../scripts/production-health.mjs";

const NOW = Date.parse("2026-11-26T03:00:00.000Z");
const provenance = (over: Record<string, unknown> = {}) => ({
  generatedAt: "2026-11-26T02:40:00.000Z",
  pipeline: { twnews: { llmGate: { failedBatches: 0, skippedBatches: 0 } } },
  sources: [{ datasetId: "tfda-noncompliant-food", lastAttemptAt: "2026-11-25T18:40:00.000Z" }],
  ...over,
});
const healthy = { provenance: provenance(), searchUpstreams: ["ok", "ok"], relayStatus: 401, now: NOW };

describe("unified entry", () => {
  it("常數指向統一入口與探測路徑", () => {
    expect(UNIFIED_SITE).toBe("https://police-knowledge.pages.dev");
    expect(UNIFIED_PROBE_PATHS).toEqual(["/news", "/data/govintel-discovery.json"]);
  });

  it("兩條路徑都 200 沒有失敗與警告", () => {
    expect(evaluateUnifiedEntry({ "/news": 200, "/data/govintel-discovery.json": 200 })).toEqual({ failures: [], warnings: [] });
  });

  it("/news 回 HTTP 錯誤算一筆失敗並帶出網址與狀態碼", () => {
    const r = evaluateUnifiedEntry({ "/news": 502, "/data/govintel-discovery.json": 200 });
    expect(r.failures).toHaveLength(1);
    expect(r.failures[0]).toContain("https://police-knowledge.pages.dev/news");
    expect(r.failures[0]).toContain("HTTP 502");
  });

  it("回 0 或缺漏都算連線失敗", () => {
    const r = evaluateUnifiedEntry({ "/news": 0 });
    expect(r.failures).toHaveLength(2);
    for (const failure of r.failures) expect(failure).toContain("連線失敗");
  });

  it("巡檢結果讀不到（null、陣列、非物件）算一筆失敗", () => {
    for (const bad of [null, [], "x"]) {
      const r = evaluateUnifiedEntry(bad);
      expect(r.failures).toHaveLength(1);
      expect(r.failures[0]).toMatch(/讀不到/);
    }
  });

  it("狀態碼是字串 '200' 也算失敗", () => {
    const r = evaluateUnifiedEntry({ "/news": "200", "/data/govintel-discovery.json": 200 });
    expect(r.failures).toHaveLength(1);
  });

  it("evaluateProductionHealth 接到 unifiedStatuses 才檢查：失敗會併入、省略則維持 ok", () => {
    const bad = evaluateProductionHealth({ ...healthy, unifiedStatuses: { "/news": 404, "/data/govintel-discovery.json": 200 } });
    expect(bad.ok).toBe(false);
    expect(bad.failures.join()).toContain("統一入口");
    expect(evaluateProductionHealth({ ...healthy, unifiedStatuses: { "/news": 200, "/data/govintel-discovery.json": 200 } }).ok).toBe(true);
    expect(evaluateProductionHealth(healthy).ok).toBe(true);
  });
});
