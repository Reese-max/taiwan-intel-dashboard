import { describe, expect, it } from "vitest";

// @ts-expect-error — JS ESM module without types
import { evaluateGovintelFeed, evaluateProductionHealth } from "../scripts/production-health.mjs";

const NOW = Date.parse("2026-11-26T03:00:00.000Z");
const feed = (over: Record<string, unknown> = {}) => ({
  schema_version: 1,
  generated_at: "2026-11-26T02:40:00.000Z",
  newest_observed_at: "2026-11-26T02:30:00.000Z",
  operating_state: "ACTIVE",
  status: "ok",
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
    const r = evaluateGovintelFeed(feed({ stale: true, status: "stale", operating_state: "PAUSED" }), NOW);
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

describe("govintel feed status consistency", () => {
  it("status 缺失或不是 ok/stale 算失敗", () => {
    expect(evaluateGovintelFeed(feed({ status: undefined }), NOW).failures.join()).toMatch(/status 無效/);
    expect(evaluateGovintelFeed(feed({ status: "garbage" }), NOW).failures.join()).toMatch(/status 無效/);
  });

  it("status 與 stale 旗標矛盾算失敗", () => {
    expect(evaluateGovintelFeed(feed({ status: "ok", stale: true }), NOW).failures.join()).toMatch(/不一致/);
    expect(evaluateGovintelFeed(feed({ status: "stale", stale: false }), NOW).failures.join()).toMatch(/不一致/);
  });

  it("標成正常但沒有任何新聞算失敗", () => {
    expect(evaluateGovintelFeed(feed({ items: [] }), NOW).failures.join()).toMatch(/沒有任何新聞卻標成正常/);
  });

  it("標成正常但最新資料超過上限算失敗，時限內放行", () => {
    const tooOld = evaluateGovintelFeed(feed({ newest_observed_at: "2026-11-25T23:00:00.000Z" }), NOW);
    expect(tooOld.failures.join()).toMatch(/最新資料/);
    expect(tooOld.failures.join()).toContain("3.7 小時");
    expect(evaluateGovintelFeed(feed({ newest_observed_at: "2026-11-25T23:41:00.000Z" }), NOW).failures).toHaveLength(0);
    expect(evaluateGovintelFeed(feed({ newest_observed_at: null }), NOW).failures.join()).toMatch(/newest_observed_at 無效/);
  });

  it("stale 且旗標一致時不新增失敗，只有原有警告", () => {
    const r = evaluateGovintelFeed(feed({ status: "stale", stale: true, items: [], newest_observed_at: null }), NOW);
    expect(r.failures).toHaveLength(0);
    expect(r.warnings).toHaveLength(1);
  });

  it("evaluateProductionHealth 把 status 矛盾列為失敗", () => {
    expect(evaluateProductionHealth({ ...healthy, govintelFeed: feed({ status: "ok", stale: true }) }).ok).toBe(false);
  });
});
