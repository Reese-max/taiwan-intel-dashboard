import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const docPath =
  "docs/operations/release-requests/2026-12-12-police-news-feed.md";

const readDoc = () => readFileSync(docPath, "utf8");

describe("docs/operations/release-requests/2026-12-12-police-news-feed.md", () => {
  it("核准請求文件存在", () => {
    expect(existsSync(docPath)).toBe(true);
  });

  it.each([
    "XISX",
    "ops/approved-code.json",
    "6d037509bbeb193484091d0650a33182a8b13e66",
    "govintel-discovery.json",
    "https://reese-max.github.io",
    "https://police-knowledge.pages.dev",
    "summary",
    "excerpt",
    "content",
    "full_text",
    "image_url",
  ])("文件包含 %s", (needle) => {
    expect(readDoc()).toContain(needle);
  });

  const headings = [
    "## 目前核准版本",
    "## 待核准內容",
    "## 核准方式",
    "## 上線後驗收",
    "## 回退",
  ];

  it("五個章節標題皆存在", () => {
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

  it.each([
    "0b30a84",
    "a73a3fe",
    "fdcfc97",
    "fa19726",
    "bcbd52c",
    "9c4ad5c",
    "aab76db",
    "89be36a",
    "b04b4bf",
    "ddca03d",
    "97d3f76",
    "e54373f",
  ])("文件列出 commit %s", (sha) => {
    expect(readDoc()).toContain(sha);
  });
});
