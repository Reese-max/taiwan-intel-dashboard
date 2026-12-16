import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// @ts-expect-error — JS ESM module without types
import { buildDiscoveryFeed } from "../scripts/govintel-discovery.mjs";

const doc = readFileSync(
  new URL("../docs/govintel-discovery-feed.md", import.meta.url),
  "utf8",
);

const V1_ENVELOPE_FIELDS = [
  "schema_version",
  "generated_at",
  "operating_state",
  "stale",
  "operating_state_source",
  "source_snapshot_hash",
  "window",
  "truncated",
  "item_count",
  "excluded_counts",
  "items",
];
const ADDED_ENVELOPE_FIELDS = ["status", "stale_reasons", "newest_observed_at"];
const ENVELOPE_WHITELIST = new Set([...V1_ENVELOPE_FIELDS, ...ADDED_ENVELOPE_FIELDS]);

const ITEM_WHITELIST = new Set([
  "discovery_id",
  "title",
  "event_time",
  "observed_at",
  "region",
  "lat",
  "lng",
  "location_precision",
  "category",
  "risk_level",
  "entities",
  "topic",
  "source_url",
  "publisher_name",
  "authority",
  "source_confidence",
  "ingest_method",
  "original_dataset_id",
  "record_ref",
  "original_source_identity",
  "rights_status",
  "summary",
]);

describe("docs/govintel-discovery-feed.md 讀取端相容性段落", () => {
  it.each([
    "## 讀取端相容性（discovery_adapter.py）",
    "intel_v2/discovery_adapter.py",
    "feed has unsupported fields",
    "stale does not match operating_state",
    "news_fetch_failed",
    "newest_observed_at",
  ])("文件包含 %s", (needle) => {
    expect(doc).toContain(needle);
  });

  it("章節順序：狀態欄位 < 讀取端相容性 < Consumer 規則", () => {
    const statusIndex = doc.indexOf("## 狀態欄位（status）");
    const compatIndex = doc.indexOf("## 讀取端相容性（discovery_adapter.py）");
    const consumerIndex = doc.indexOf("## Consumer 規則");
    expect(statusIndex).toBeGreaterThanOrEqual(0);
    expect(compatIndex).toBeGreaterThanOrEqual(0);
    expect(consumerIndex).toBeGreaterThanOrEqual(0);
    expect(statusIndex).toBeLessThan(compatIndex);
    expect(compatIndex).toBeLessThan(consumerIndex);
  });
});

describe("buildDiscoveryFeed 欄位鎖定（discovery_adapter.py 相容）", () => {
  const feed = buildDiscoveryFeed({
    domestic: [
      {
        title: "測試警政新聞",
        timestamp: "2026-12-10T00:00:00Z",
        category: "治安",
        scope: "domestic",
        source: {
          url: "https://example.com/a",
          name: "測試媒體",
          fetchedAt: "2026-12-10T00:00:00Z",
        },
      },
    ],
    operatingState: { state: "ACTIVE", stale: false, origin: "contract" },
    now: new Date("2026-12-10T01:00:00Z"),
  });

  it("envelope 只含 v1 欄位加上已知新增欄位", () => {
    for (const key of Object.keys(feed)) {
      expect(ENVELOPE_WHITELIST.has(key), `unexpected envelope field: ${key}`).toBe(true);
    }
  });

  it("item 欄位落在 adapter 白名單且不含 summary", () => {
    expect(feed.items.length).toBe(1);
    const item = feed.items[0];
    for (const key of Object.keys(item)) {
      expect(ITEM_WHITELIST.has(key), `unexpected item field: ${key}`).toBe(true);
    }
    expect(Object.prototype.hasOwnProperty.call(item, "summary")).toBe(false);
  });
});
