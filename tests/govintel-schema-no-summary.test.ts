import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// @ts-expect-error — JS ESM module without types
import { buildDiscoveryFeed } from "../scripts/govintel-discovery.mjs";

const schema = JSON.parse(readFileSync(join("schemas", "govintel-discovery.v1.schema.json"), "utf8"));
const FORBIDDEN_KEYS = ["summary", "excerpt", "content", "full_text", "image", "image_url"];

describe("govintel discovery schema：明文禁止摘要/全文/圖片欄位", () => {
  it("discoveryItem.properties 不再有 summary", () => {
    expect(Object.prototype.hasOwnProperty.call(schema.$defs.discoveryItem.properties, "summary")).toBe(false);
  });

  it("discoveryItem.not.anyOf 逐一禁止六個欄位", () => {
    for (const k of FORBIDDEN_KEYS) {
      expect(schema.$defs.discoveryItem.not.anyOf).toContainEqual({ required: [k] });
    }
  });

  it("頂層 description 不再承諾 summary 欄位，並載明不含摘要", () => {
    expect(schema.description).not.toContain("summary");
    expect(schema.description).toContain("不含摘要");
  });

  it("rights_status description 不再寫媒體摘要", () => {
    expect(schema.$defs.discoveryItem.properties.rights_status.description).not.toContain("媒體摘要");
  });

  it("required 清單維持不變", () => {
    expect(schema.required).toEqual([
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
    ]);
    expect(schema.$defs.discoveryItem.required).toEqual([
      "discovery_id",
      "title",
      "event_time",
      "observed_at",
      "category",
      "authority",
      "source_url",
      "original_source_identity",
      "rights_status",
    ]);
  });

  it("producer 輸出的 item keys 全部在 schema properties 內，且六個禁用欄位皆缺席", () => {
    const feed = buildDiscoveryFeed({
      now: new Date("2026-12-10T00:00:00Z"),
      operatingState: { state: "ACTIVE", stale: false, origin: "contract" },
      domestic: [
        {
          id: "t1",
          scope: "domestic",
          category: "治安",
          title: "測試標題",
          summary: "不應出現",
          timestamp: "2026-12-09T23:00:00Z",
          source: {
            type: "news",
            name: "中央社",
            url: "https://example.com/a",
            fetchedAt: "2026-12-09T23:00:00Z",
          },
        },
      ],
    });
    expect(feed.items.length).toBe(1);
    const allowed = Object.keys(schema.$defs.discoveryItem.properties);
    for (const key of Object.keys(feed.items[0])) {
      expect(allowed).toContain(key);
    }
    for (const k of FORBIDDEN_KEYS) {
      expect(feed.items[0]).not.toHaveProperty(k);
    }
  });
});
