import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const docPath =
  "docs/operations/release-requests/2026-12-16-police-news-feed-reminder.md";

const readDoc = () => readFileSync(docPath, "utf8");

describe("docs/operations/release-requests/2026-12-16-police-news-feed-reminder.md", () => {
  it("提醒文件存在", () => {
    expect(existsSync(docPath)).toBe(true);
  });

  it.each([
    "XISX",
    "ops/approved-code.json",
    "6d037509bbeb193484091d0650a33182a8b13e66",
    "docs/operations/release-requests/2026-12-12-police-news-feed.md",
    "docs/operations/release-gate.md",
    "正式站巡檢",
    "2026-12-15",
    "推測",
    "generator_failed",
    "Access-Control-Allow-Origin",
    "https://reese-max.github.io",
    "https://police-knowledge.pages.dev",
    "TAI-85",
    "TAI-92",
    "TAI-87",
    "TAI-98",
    "TAI-103",
    "TAI-104",
    "build-preview",
  ])("文件包含 %s", (needle) => {
    expect(readDoc()).toContain(needle);
  });

  const headings = [
    "## 現況",
    "## 12-12 之後新增進 main 的內容",
    "## 請 XISX 核准",
    "## 核准後驗收",
  ];

  it("四個章節標題皆存在", () => {
    const doc = readDoc();
    for (const heading of headings) {
      expect(doc.indexOf(heading)).toBeGreaterThanOrEqual(0);
    }
  });

  it("章節標題依規定順序出現", () => {
    const doc = readDoc();
    const indices = headings.map((heading) => doc.indexOf(heading));
    for (const index of indices) {
      expect(index).toBeGreaterThanOrEqual(0);
    }
    for (let i = 1; i < indices.length; i += 1) {
      expect(indices[i]).toBeGreaterThan(indices[i - 1]);
    }
  });
});
