import { describe, expect, it } from "vitest";
import {
  INTERNATIONAL_FEEDS,
  INTERNATIONAL_TOPICS,
  getInternationalRuntimeConfig,
  selectInternationalFeeds,
} from "../scripts/lib/international-feeds.mjs";

const labels = (feeds: Array<{ label: string }>) => feeds.map((f) => f.label);

describe("international feed registry", () => {
  it("keeps current core feeds and expands to at least 21 total feeds", () => {
    expect(labels(INTERNATIONAL_FEEDS)).toContain("BBC World");
    expect(labels(INTERNATIONAL_FEEDS)).toContain("NPR World");
    expect(labels(INTERNATIONAL_FEEDS)).toContain("Al Jazeera");
    expect(labels(INTERNATIONAL_FEEDS)).toContain("The Hacker News");
    expect(labels(INTERNATIONAL_FEEDS)).toContain("CNBC Finance");
    expect(INTERNATIONAL_FEEDS.length).toBeGreaterThanOrEqual(21);
  });

  it("has unique labels and urls", () => {
    const feedLabels = labels(INTERNATIONAL_FEEDS);
    const urls = INTERNATIONAL_FEEDS.map((f) => f.url);
    expect(new Set(feedLabels).size).toBe(feedLabels.length);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("uses the current Washington Post World RSS endpoint", () => {
    expect(INTERNATIONAL_FEEDS.find((feed) => feed.label === "WaPo World")?.url)
      .toBe("https://www.washingtonpost.com/arcio/rss/category/world/");
  });

  it.each(["Yahoo Finance", "PERE", "RailTech.com", "The Third Pole", "CNX Software", "Sciences et Avenir", "Oceanographic Magazine", "LifeGate"])("removes unavailable or duplicate public feed %s", (label) => {
    expect(labels(INTERNATIONAL_FEEDS)).not.toContain(label);
    expect(labels(INTERNATIONAL_FEEDS)).toContain("Railway Gazette International");
  });

  it.each([
    "Berkeley Lab News Center", "CERN", "eLife", "Bay Nature",
    "Investment & Pensions Europe", "Climate Home News", "Dredging Today", "Offshore Energy", "Offshore Wind",
  ])(
    "keeps a site-scoped backup for %s when the direct feed is blocked",
    (label) => {
      const feed = INTERNATIONAL_FEEDS.find((feed) => feed.label === label)!;
      expect(feed.fallbackUrl).toBeTruthy();
      expect(new URL(feed.fallbackUrl).searchParams.get("q"))
        .toBe(`site:${new URL(feed.url).hostname.replace(/^www\./, "")} when:7d`);
    },
  );

  it("keeps blocked direct feeds first and declares site-scoped fallback URLs", () => {
    const blocked = INTERNATIONAL_FEEDS.filter((feed) => feed.fallbackUrl);
    expect(blocked.length).toBeGreaterThanOrEqual(50);
    for (const feed of blocked) {
      const fallback = new URL(feed.fallbackUrl);
      const sourceHost = new URL(feed.url).hostname.replace(/^www\./, "");
      expect(fallback.hostname).toBe("news.google.com");
      expect(fallback.searchParams.get("q")).toBe(`site:${sourceHost} when:7d`);
      expect(feed.url).not.toContain("news.google.com");
    }
    expect(INTERNATIONAL_FEEDS.find((feed) => feed.label === "Health Policy Watch")?.fallbackUrl).toBeTruthy();
    expect(INTERNATIONAL_FEEDS.find((feed) => feed.label === "Space.com")?.fallbackUrl).toBeTruthy();
    expect(INTERNATIONAL_FEEDS.find((feed) => feed.label === "Towards AI")?.fallbackUrl).toBeTruthy();
    expect(INTERNATIONAL_FEEDS.find((feed) => feed.label === "Robohub")?.fallbackUrl).toBeTruthy();
    const spanish = new URL(INTERNATIONAL_FEEDS.find((feed) => feed.label === "Redacción Médica")!.fallbackUrl);
    expect(spanish.searchParams.get("hl")).toBe("es-ES");
    expect(spanish.searchParams.get("ceid")).toBe("ES:es");
    expect(INTERNATIONAL_FEEDS.find((feed) => feed.label === "US DOJ Press Releases")?.fallbackUrl).toBeUndefined();
    // 全站查詢會混入其他版面的來源不加備援
    expect(INTERNATIONAL_FEEDS.find((feed) => feed.label === "Guardian World")?.fallbackUrl).toBeUndefined();
    expect(INTERNATIONAL_FEEDS.find((feed) => feed.label === "Guardian Health")?.fallbackUrl).toBeUndefined();
  });

  it("exposes stable topic choices for manual international runs", () => {
    expect(INTERNATIONAL_TOPICS).toEqual([
      "general",
      "police",
      "cyber",
      "disaster",
      "health",
      "humanitarian",
      "finance",
    ]);
  });

  it("selects only core feeds when tier is core", () => {
    const feeds = selectInternationalFeeds({ tier: "core" });
    expect(labels(feeds)).toEqual(["BBC World", "NPR World", "Al Jazeera", "The Hacker News", "CNBC Finance"]);
  });

  it("retires the bulk tier: unknown or bulk input falls back to expanded", () => {
    expect(INTERNATIONAL_FEEDS.every((feed) => feed.tier !== "bulk")).toBe(true);
    expect(labels(selectInternationalFeeds({ tier: "bulk" }))).toEqual(
      labels(selectInternationalFeeds({ tier: "expanded" })),
    );
    expect(getInternationalRuntimeConfig({ INTERNATIONAL_FEED_TIER: "bulk" }).tier).toBe("expanded");
  });

  it("selects expanded feeds by default", () => {
    const feeds = selectInternationalFeeds({});
    expect(feeds.length).toBeGreaterThan(5);
    expect(labels(feeds)).toContain("Guardian World");
    expect(labels(feeds)).toContain("CISA Cyber Advisories");
    expect(labels(feeds)).toContain("GDACS Alerts");
  });

  it("keeps a wider general-news pool for international volume", () => {
    const feeds = selectInternationalFeeds({ tier: "expanded", topic: "general" });
    expect(labels(feeds)).toEqual(expect.arrayContaining([
      "NHK World News",
      "RFI English",
      "Anadolu World",
      "The Conversation World",
      "CBS World",
    ]));
    expect(feeds.length).toBeGreaterThanOrEqual(25);
  });

  it("filters expanded feeds by cyber topic", () => {
    const feeds = selectInternationalFeeds({ tier: "expanded", topic: "cyber" });
    expect(labels(feeds)).toContain("The Hacker News");
    expect(labels(feeds)).toContain("CISA Cyber Advisories");
    expect(labels(feeds)).toContain("SecurityWeek");
    expect(labels(feeds)).not.toContain("BBC World");
    expect(feeds.length).toBeGreaterThanOrEqual(6);
  });

  it("provides a dedicated international police pool", () => {
    const feeds = selectInternationalFeeds({ tier: "expanded", topic: "police" });
    expect(labels(feeds)).toEqual(expect.arrayContaining([
      "US DOJ Press Releases",
      "Europol News",
      "UK National Crime Agency",
      "UK Serious Fraud Office",
      "UK Crown Prosecution Service",
      "UK Border Force",
      "New Zealand Police News",
      "New Zealand Police Alerts",
      "Swedish Police National News",
      "Swedish Police National Press",
      "Netherlands Police News",
      "Netherlands Police Investigations",
      "RCMP All News",
      "Queensland Police News",
      "Tasmania Police News",
      "UK National Police Chiefs' Council",
    ]));
    expect(feeds.length).toBeGreaterThanOrEqual(16);
    expect(feeds.every((feed) => feed.topic === "police")).toBe(true);
    expect(feeds.every((feed) => feed.official === true)).toBe(true);
  });

  it("combines core tier and topic filtering", () => {
    const feeds = selectInternationalFeeds({ tier: "core", topic: "cyber" });
    expect(labels(feeds)).toEqual(["The Hacker News"]);
  });

  it("filters health and disaster topic pools with enough manual-run diversity", () => {
    expect(labels(selectInternationalFeeds({ topic: "health" }))).toEqual(
      expect.arrayContaining(["WHO News", "Le Monde Health EN"]),
    );
    expect(labels(selectInternationalFeeds({ topic: "disaster" }))).toEqual(
      expect.arrayContaining(["NPR World", "GDACS Alerts", "WHO News"]),
    );
  });

  it("reads runtime config with safe numeric defaults", () => {
    const cfg = getInternationalRuntimeConfig({});
    expect(cfg.tier).toBe("expanded");
    expect(cfg.topic).toBe("all");
    expect(cfg.perFeed).toBe(10);
    expect(cfg.concurrency).toBe(5);
    expect(cfg.maxEvents).toBe(250);
  });

  it("clamps runtime config to safe ranges", () => {
    const cfg = getInternationalRuntimeConfig({
      INTERNATIONAL_FEED_TIER: "core",
      INTERNATIONAL_FEED_TOPIC: "CYBER",
      INTERNATIONAL_RSS_PER_FEED: "999",
      INTERNATIONAL_RSS_CONCURRENCY: "0",
      INTERNATIONAL_NORMALIZE_MAX: "999",
    });
    expect(cfg.tier).toBe("core");
    expect(cfg.topic).toBe("cyber");
    expect(cfg.perFeed).toBe(25);
    expect(cfg.concurrency).toBe(1);
    expect(cfg.maxEvents).toBe(250);
  });

  it("falls back to all topics when runtime topic is unknown", () => {
    const cfg = getInternationalRuntimeConfig({ INTERNATIONAL_FEED_TOPIC: "unknown-topic" });
    expect(cfg.topic).toBe("all");
  });

  it("uses expanded feed count for CI-scale international pool", () => {
    const cfg = getInternationalRuntimeConfig({ INTERNATIONAL_FEED_TIER: "expanded" });
    const feeds = selectInternationalFeeds({ tier: cfg.tier });
    expect(feeds.length).toBeGreaterThanOrEqual(21);
  });
});
