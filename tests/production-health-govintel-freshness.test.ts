import { describe, expect, it } from "vitest";

// @ts-expect-error — JS ESM module without types
import { evaluateGovintelFeed, evaluateProductionHealth, GOVINTEL_MAX_CONTENT_AGE_HOURS } from "../scripts/production-health.mjs";

const NOW = Date.parse("2026-11-26T03:00:00.000Z");

const feed = (over: Record<string, unknown> = {}) => ({
  schema_version: 1,
  generated_at: "2026-11-26T02:40:00.000Z",
  operating_state: "ACTIVE",
  stale: false,
  status: "ok",
  stale_reasons: [],
  newest_observed_at: "2026-11-26T02:30:00.000Z",
  item_count: 1,
  items: [
    {
      discovery_id: "gd-0000000000000001",
      title: "測試",
      publisher_name: "某新聞",
      event_time: "2026-11-26T01:00:00.000Z",
      observed_at: "2026-11-26T02:30:00.000Z",
      source_url: "https://example.com/a",
      category: "治安",
    },
  ],
  ...over,
});

// 最新資料停在 7 小時前、旗標一致地標成 stale（data_too_old）
const sevenHourOldFeed = () =>
  feed({
    newest_observed_at: "2026-11-25T20:00:00.000Z",
    stale: true,
    status: "stale",
    stale_reasons: ["data_too_old"],
  });

const hasFailure = (failures: string[], re: RegExp) => failures.some((f) => re.test(f));

describe("govintel feed 內容新鮮度規則", () => {
  it("內容年齡上限是 6 小時", () => {
    expect(GOVINTEL_MAX_CONTENT_AGE_HOURS).toBe(6);
  });

  it("新鮮的 feed 沒有新內容相關失敗", () => {
    const r = evaluateGovintelFeed(feed(), NOW);
    expect(hasFailure(r.failures, /沒有新內容|沒有任何新聞/)).toBe(false);
  });

  it("最新資料超過上限：失敗列出實際時數與 6 小時上限", () => {
    const r = evaluateGovintelFeed(sevenHourOldFeed(), NOW);
    const hit = r.failures.find((f: string) => /7\.0 小時沒有新內容/.test(f));
    expect(hit).toBeDefined();
    expect(hit).toContain("上限 6 小時");
  });

  it("最新資料 5 小時內不算沒有新內容", () => {
    const r = evaluateGovintelFeed(feed({ newest_observed_at: "2026-11-25T22:00:00.000Z" }), NOW);
    expect(hasFailure(r.failures, /沒有新內容/)).toBe(false);
  });

  it("newest_observed_at 無效、null 或缺失：不拋例外、不算沒有新內容", () => {
    for (const value of ["garbage", null]) {
      const r = evaluateGovintelFeed(feed({ newest_observed_at: value }), NOW);
      expect(hasFailure(r.failures, /沒有新內容/)).toBe(false);
    }
    const missing: Record<string, unknown> = { ...feed() };
    delete missing.newest_observed_at;
    const r = evaluateGovintelFeed(missing, NOW);
    expect(hasFailure(r.failures, /沒有新內容/)).toBe(false);
  });

  it("items 為空且標成 stale：失敗指出沒有任何新聞", () => {
    const r = evaluateGovintelFeed(
      feed({ items: [], item_count: 0, stale: true, status: "stale", stale_reasons: ["no_items"], newest_observed_at: null }),
      NOW,
    );
    expect(hasFailure(r.failures, /沒有任何新聞/)).toBe(true);
  });

  it("只有營運面 stale（暫停）但內容新鮮：不報沒有新內容", () => {
    const r = evaluateGovintelFeed(
      feed({ stale: true, status: "stale", stale_reasons: ["operating_state"], operating_state: "PAUSED" }),
      NOW,
    );
    expect(hasFailure(r.failures, /沒有新內容|沒有任何新聞/)).toBe(false);
  });

  it("evaluateProductionHealth 把 7 小時無新內容列為失敗", () => {
    const r = evaluateProductionHealth({
      provenance: {
        generatedAt: "2026-11-26T02:40:00.000Z",
        pipeline: { twnews: { llmGate: { failedBatches: 0, skippedBatches: 0 } } },
        sources: [{ datasetId: "tfda-noncompliant-food", lastAttemptAt: "2026-11-25T18:40:00.000Z" }],
      },
      searchUpstreams: ["ok", "ok"],
      relayStatus: 401,
      now: NOW,
      govintelFeed: sevenHourOldFeed(),
    });
    expect(r.ok).toBe(false);
    expect(hasFailure(r.failures, /沒有新內容/)).toBe(true);
  });
});
