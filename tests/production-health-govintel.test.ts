import { describe, expect, it } from "vitest";

// @ts-expect-error — JS ESM module without types
import { evaluateGovintelFeed, evaluateProductionHealth } from "../scripts/production-health.mjs";

const NOW = Date.parse("2026-11-26T03:00:00.000Z");
const feed = (over: Record<string, unknown> = {}) => ({
  schema_version: 1,
  generated_at: "2026-11-26T02:40:00.000Z",
  operating_state: "ACTIVE",
  stale: false,
  items: [
    {
      discovery_id: "gd-0000000000000001",
      title: "測試",
      publisher_name: "某新聞",
      event_time: "2026-11-26T01:00:00.000Z",
      source_url: "https://example.com/a",
      category: "治安",
    },
  ],
  ...over,
});
const provenance = (over: Record<string, unknown> = {}) => ({
  generatedAt: "2026-11-26T02:40:00.000Z",
  pipeline: { twnews: { llmGate: { failedBatches: 0, skippedBatches: 0 } } },
  sources: [{ datasetId: "tfda-noncompliant-food", lastAttemptAt: "2026-11-25T18:40:00.000Z" }],
  ...over,
});
const healthy = { provenance: provenance(), searchUpstreams: ["ok", "ok"], relayStatus: 401, now: NOW };

describe("govintel feed", () => {
  it("正常 feed 沒有失敗與警告", () => {
    expect(evaluateGovintelFeed(feed(), NOW)).toEqual({ failures: [], warnings: [] });
  });

  it("讀不到 feed（null 或陣列）算失敗", () => {
    for (const bad of [null, []]) {
      const r = evaluateGovintelFeed(bad, NOW);
      expect(r.failures).toHaveLength(1);
      expect(r.failures[0]).toMatch(/讀不到/);
    }
  });

  it("generated_at 過舊、無效或在未來都算失敗，時鐘誤差內放行", () => {
    expect(evaluateGovintelFeed(feed({ generated_at: "2026-11-26T00:50:00.000Z" }), NOW).failures.join()).toMatch(/130 分鐘/);
    expect(evaluateGovintelFeed(feed({ generated_at: "garbage" }), NOW).failures.join()).toMatch(/generated_at 無效/);
    expect(evaluateGovintelFeed(feed({ generated_at: "2026-11-26T03:10:00.000Z" }), NOW).failures.join()).toMatch(/未來/);
    expect(evaluateGovintelFeed(feed({ generated_at: "2026-11-26T03:04:00.000Z" }), NOW).failures).toHaveLength(0);
  });

  it("items 含不得公開的欄位算失敗，欄位存在但值為 null 也算", () => {
    const withSummary = evaluateGovintelFeed(feed({ items: [{ ...feed().items[0], summary: null }] }), NOW);
    expect(withSummary.failures.join()).toMatch(/summary/);
    expect(withSummary.failures.join()).toMatch(/（1 則）/);
    const withTwo = evaluateGovintelFeed(feed({ items: [{ ...feed().items[0], excerpt: "x", image: "y" }] }), NOW);
    expect(withTwo.failures.join()).toContain("excerpt");
    expect(withTwo.failures.join()).toContain("image");
  });

  it("items 不是陣列算失敗", () => {
    expect(evaluateGovintelFeed(feed({ items: "x" }), NOW).failures.join()).toMatch(/items 不是陣列/);
  });

  it("stale 只列警告並帶出 operating_state", () => {
    const r = evaluateGovintelFeed(feed({ stale: true, operating_state: "PAUSED" }), NOW);
    expect(r.failures).toHaveLength(0);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/stale/);
    expect(r.warnings[0]).toMatch(/PAUSED/);
  });

  it("evaluateProductionHealth 接到 feed 才檢查：讀不到算失敗、正常或省略則維持 ok", () => {
    const missing = evaluateProductionHealth({ ...healthy, govintelFeed: null });
    expect(missing.ok).toBe(false);
    expect(missing.failures.join()).toMatch(/警政新聞 feed/);
    expect(evaluateProductionHealth({ ...healthy, govintelFeed: feed() }).ok).toBe(true);
    expect(evaluateProductionHealth(healthy).ok).toBe(true);
  });
});
