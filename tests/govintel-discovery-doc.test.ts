import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const doc = readFileSync(
  new URL("../docs/govintel-discovery-feed.md", import.meta.url),
  "utf8",
);

describe("docs/govintel-discovery-feed.md 狀態欄位與 CORS 文件", () => {
  it.each([
    "## 狀態欄位（status）",
    "## 跨站讀取（CORS）",
    '"status": "ok|stale"',
    "stale_reasons",
    "newest_observed_at",
    "no_items",
    "data_too_old",
    "DISCOVERY_MAX_DATA_AGE_HOURS",
    "Access-Control-Allow-Origin",
    "https://reese-max.github.io",
    "static/_worker.js",
    "https://taiwan-intel-dashboard.pages.dev/data/govintel-discovery.json",
  ])("文件包含 %s", (needle) => {
    expect(doc).toContain(needle);
  });

  it("章節順序：跨站讀取（CORS）在最後、狀態欄位在 Consumer 規則之前", () => {
    const corsIndex = doc.indexOf("## 跨站讀取（CORS）");
    const pipelineIndex = doc.indexOf("## 不變更既有 pipeline");
    const statusIndex = doc.indexOf("## 狀態欄位（status）");
    const consumerIndex = doc.indexOf("## Consumer 規則");
    expect(pipelineIndex).toBeGreaterThanOrEqual(0);
    expect(consumerIndex).toBeGreaterThanOrEqual(0);
    expect(corsIndex).toBeGreaterThanOrEqual(0);
    expect(statusIndex).toBeGreaterThanOrEqual(0);
    expect(corsIndex).toBeGreaterThan(pipelineIndex);
    expect(statusIndex).toBeLessThan(consumerIndex);
  });

  it("文件不寫 Access-Control-Allow-Origin: *", () => {
    expect(doc).not.toContain("Access-Control-Allow-Origin: *");
  });
});
