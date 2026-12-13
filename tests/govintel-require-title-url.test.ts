import { describe, expect, it } from "vitest";

// @ts-expect-error — JS ESM module without types
import { buildDiscoveryFeed } from "../scripts/govintel-discovery.mjs";

const NOW = new Date("2026-09-16T12:00:00Z");
const ACTIVE = { state: "ACTIVE", stale: false, origin: "contract" };

const item = (extra: Record<string, unknown> = {}) => ({
  id: "twnews-x1",
  title: "測試事件",
  region: "台北市",
  lat: 25.0,
  lng: 121.5,
  timestamp: "2026-09-16T09:00:00Z",
  category: "治安",
  scope: "domestic",
  riskLevel: "medium",
  summary: "摘要",
  locationPrecision: "city",
  source: {
    name: "某新聞",
    type: "news-rss",
    datasetId: "tw-news",
    recordRef: "https://example.com/news/1",
    fetchedAt: "2026-09-16T09:30:00Z",
    publisherName: "某新聞",
    ingestMethod: "direct-rss",
    sourceConfidence: "verified",
  },
  ...extra,
});

describe("buildDiscoveryFeed：只發布可顯示的項目（標題 + http(s) 連結）", () => {
  it("有標題但無 http(s) 連結 → 丟棄計 no_source_identity", () => {
    const feed = buildDiscoveryFeed({
      domestic: [
        item(),
        item({
          title: "官方無連結",
          source: { type: "cwa", datasetId: "W-1", recordRef: "66-x", fetchedAt: "2026-09-16T09:30:00Z" },
        }),
      ],
      operatingState: ACTIVE,
      now: NOW,
    });
    expect(feed.items).toHaveLength(1);
    expect(feed.items[0].title).toBe("測試事件");
    expect(feed.excluded_counts.no_source_identity).toBe(1);
  });

  it("title 為空字串、全空白或 null → 丟棄計 malformed", () => {
    const feed = buildDiscoveryFeed({
      domestic: [
        item(),
        item({ title: "", source: { ...item().source, recordRef: "https://example.com/news/2" } }),
        item({ title: "   ", source: { ...item().source, recordRef: "https://example.com/news/3" } }),
        item({ title: null, source: { ...item().source, recordRef: "https://example.com/news/4" } }),
      ],
      operatingState: ACTIVE,
      now: NOW,
    });
    expect(feed.items).toHaveLength(1);
    expect(feed.excluded_counts.malformed).toBe(3);
  });

  it("同源重複：有連結候選優先於無連結官方（與輸入序無關）", () => {
    const a = item({
      title: "官方版",
      source: { type: "cwa", datasetId: "W-1", recordRef: "66-x", fetchedAt: "2026-09-16T09:30:00Z" },
    });
    const b = item({
      title: "轉載版",
      source: { type: "news-rss", datasetId: "W-1", recordRef: "66-x", url: "https://example.com/a", fetchedAt: "2026-09-16T09:30:00Z" },
    });
    for (const order of [[a, b], [b, a]]) {
      const feed = buildDiscoveryFeed({ domestic: order, operatingState: ACTIVE, now: NOW });
      expect(feed.items).toHaveLength(1);
      expect(feed.items[0].source_url).toBe("https://example.com/a");
      expect(feed.excluded_counts.duplicate_source).toBe(1);
      expect(feed.excluded_counts.no_source_identity).toBe(0);
    }
  });

  it("全部項目被丟棄 → status stale + stale_reasons 含 no_items + newest_observed_at null", () => {
    const feed = buildDiscoveryFeed({
      domestic: [
        item({
          title: "官方無連結",
          source: { type: "cwa", datasetId: "W-1", recordRef: "66-x", fetchedAt: "2026-09-16T09:30:00Z" },
        }),
      ],
      operatingState: ACTIVE,
      now: NOW,
    });
    expect(feed.items).toHaveLength(0);
    expect(feed.status).toBe("stale");
    expect(feed.stale_reasons).toContain("no_items");
    expect(feed.newest_observed_at).toBeNull();
  });

  it("feed 每一筆都有非空 title 與 http(s) source_url", () => {
    const feed = buildDiscoveryFeed({
      domestic: [
        item(),
        item({ title: "", source: { ...item().source, recordRef: "https://example.com/news/2" } }),
        item({ title: "   ", source: { ...item().source, recordRef: "https://example.com/news/3" } }),
        item({ title: null, source: { ...item().source, recordRef: "https://example.com/news/4" } }),
      ],
      operatingState: ACTIVE,
      now: NOW,
    });
    for (const it2 of feed.items) {
      expect(typeof it2.title).toBe("string");
      expect(it2.title.trim()).not.toBe("");
      expect(it2.source_url).toMatch(/^https?:\/\//);
    }
  });
});
