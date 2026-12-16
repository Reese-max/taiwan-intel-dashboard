import { describe, expect, it } from "vitest";

// @ts-expect-error — JS ESM module without types
import { collectUnifiedSiteStatus, evaluateProductionHealth, evaluateUnifiedSite, SITE, UNIFIED_SITE } from "../scripts/production-health.mjs";

const site = { rootStatus: 302, rootLocation: "/taichung-police-intel/", newsStatus: 200, nationalStatus: 200 };
const provenance = {
  generatedAt: "2026-11-26T02:40:00.000Z",
  pipeline: { twnews: { llmGate: { failedBatches: 0, skippedBatches: 0 } } },
  sources: [{ datasetId: "tfda-noncompliant-food", lastAttemptAt: "2026-11-25T18:40:00.000Z" }],
};
const healthy = { provenance, searchUpstreams: ["ok", "ok"], relayStatus: 401, now: Date.parse("2026-11-26T03:00:00.000Z") };

describe("unified site health", () => {
  it("keeps the dashboard and unified site hosts distinct", () => {
    expect(SITE).toBe("https://taiwan-intel-dashboard.pages.dev");
    expect(UNIFIED_SITE).toBe("https://police-knowledge.pages.dev");
  });

  it("accepts relative and absolute redirects", () => {
    expect(evaluateUnifiedSite(site).failures).toEqual([]);
    expect(evaluateUnifiedSite({ ...site, rootStatus: 308, rootLocation: "https://police-knowledge.pages.dev/taichung-police-intel/" }).failures).toEqual([]);
  });

  it("rejects missing, wrong, external and malformed redirects", () => {
    for (const change of [
      { rootStatus: 200, rootLocation: null },
      { rootLocation: "/news" },
      { rootLocation: "https://evil.example/taichung-police-intel/" },
      { rootLocation: "http://[" },
    ]) {
      const failures = evaluateUnifiedSite({ ...site, ...change }).failures;
      expect(failures).toHaveLength(1);
      expect(failures[0]).toContain("未導向");
    }
  });

  it("reports endpoint failures and missing status", () => {
    const news = evaluateUnifiedSite({ ...site, newsStatus: 404 }).failures;
    expect(news).toHaveLength(1);
    expect(news[0]).toContain("/news");
    expect(news[0]).toContain("404");
    const national = evaluateUnifiedSite({ ...site, nationalStatus: 0 }).failures;
    expect(national).toHaveLength(1);
    expect(national[0]).toContain("/taichung-police-intel/national/");
    expect(national[0]).toContain("連線失敗");
    expect(evaluateUnifiedSite(undefined).failures).toHaveLength(3);
  });

  it("collects three independent requests with a manual root redirect", async () => {
    const calls: Array<[string, RequestInit]> = [];
    const fetchImpl = async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return url.endsWith("/") && !url.endsWith("/national/")
        ? { status: 302, headers: new Headers({ location: site.rootLocation }) }
        : { status: 200, headers: new Headers() };
    };
    expect(await collectUnifiedSiteStatus({ fetchImpl })).toEqual(site);
    expect(calls.map(([url]) => url)).toEqual([
      "https://police-knowledge.pages.dev/",
      "https://police-knowledge.pages.dev/news",
      "https://police-knowledge.pages.dev/taichung-police-intel/national/",
    ]);
    expect(calls[0][1].redirect).toBe("manual");
    expect(calls.every(([, init]) => init.signal instanceof AbortSignal)).toBe(true);
  });

  it("continues when a request rejects", async () => {
    const fetchImpl = async (url: string) => {
      if (url.endsWith("/news")) throw new Error("offline");
      return url.endsWith("/national/")
        ? { status: 200, headers: new Headers() }
        : { status: 302, headers: new Headers({ location: site.rootLocation }) };
    };
    expect(await collectUnifiedSiteStatus({ fetchImpl })).toEqual({ ...site, newsStatus: 0 });
  });

  it("integrates optional site failures into production health", () => {
    const result = evaluateProductionHealth({ ...healthy, unifiedSite: { ...site, newsStatus: 500 } });
    expect(result.ok).toBe(false);
    expect(result.failures.some((failure: string) => failure.includes("/news"))).toBe(true);
    expect(evaluateProductionHealth(healthy).failures.some((failure: string) => failure.includes("統一網址"))).toBe(false);
  });
});
