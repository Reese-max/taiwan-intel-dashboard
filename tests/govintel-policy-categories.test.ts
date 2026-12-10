import { describe, expect, it } from "vitest";

// @ts-expect-error — JS ESM module without types
import { buildDiscoveryFeed, DEFAULT_CATEGORIES } from "../scripts/govintel-discovery.mjs";

const NOW = new Date("2026-09-16T12:00:00Z");
const ACTIVE = { state: "ACTIVE", stale: false, origin: "contract" };

let seq = 0;
const item = (extra: Record<string, unknown> = {}) => {
  seq += 1;
  return {
    id: `twnews-p${seq}`,
    title: `測試事件 ${seq}`,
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
      recordRef: `https://example.com/news/${seq}`,
      fetchedAt: "2026-09-16T09:30:00Z",
      publisherName: "某新聞",
      ingestMethod: "direct-rss",
      sourceConfidence: "verified",
    },
    ...extra,
  };
};

describe("DEFAULT_CATEGORIES", () => {
  it("包含警政政策與資安政策，且保留原有類別", () => {
    for (const c of ["警政政策", "資安政策", "治安", "反詐", "災防", "交通", "資安"]) {
      expect(DEFAULT_CATEGORIES).toContain(c);
    }
  });

  it("協尋 不在預設白名單（隱私排除維持）", () => {
    expect(DEFAULT_CATEGORIES).not.toContain("協尋");
  });
});

describe("buildDiscoveryFeed 政策類別白名單", () => {
  const three = () => [
    item({ title: "警政署長交接", category: "警政政策" }),
    item({ title: "資通安全新制上路", category: "資安政策" }),
    item({ title: "食安稽查結果", category: "食安" }),
  ];

  it("預設白名單收錄 警政政策/資安政策；食安 計入 category_filtered", () => {
    const feed = buildDiscoveryFeed({ domestic: three(), operatingState: ACTIVE, now: NOW });
    expect(feed.items).toHaveLength(2);
    expect(new Set(feed.items.map((i: any) => i.category))).toEqual(new Set(["警政政策", "資安政策"]));
    expect(feed.excluded_counts.category_filtered).toBe(1);
  });

  it("categories 覆寫仍取代預設白名單", () => {
    const feed = buildDiscoveryFeed({
      domestic: three(),
      operatingState: ACTIVE,
      now: NOW,
      categories: ["治安"],
    });
    expect(feed.items).toHaveLength(0);
  });
});
