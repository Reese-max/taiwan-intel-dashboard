import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { isSamePageMapNavHref } from "../src/utils/policeKnowledgeLinks";

describe("isSamePageMapNavHref", () => {
  it("同頁的地圖連結回 true", () => {
    expect(
      isSamePageMapNavHref("/news#view=map", "https://police-knowledge.pages.dev/news#scope=domestic&region=%E8%87%BA%E4%B8%AD%E5%B8%82"),
    ).toBe(true);
    expect(
      isSamePageMapNavHref(
        "https://taiwan-intel-dashboard.pages.dev/#view=map",
        "https://taiwan-intel-dashboard.pages.dev/#scope=domestic&category=%E6%B2%BB%E5%AE%89",
      ),
    ).toBe(true);
  });
  it("路徑尾端斜線正規化後視為同頁", () => {
    expect(isSamePageMapNavHref("/news/#view=map", "https://police-knowledge.pages.dev/news")).toBe(true);
  });
  it("不同 origin 或不同路徑回 false", () => {
    expect(isSamePageMapNavHref("https://taiwan-intel-dashboard.pages.dev/#view=map", "http://localhost:5173/")).toBe(false);
    expect(isSamePageMapNavHref("/news#view=map", "https://police-knowledge.pages.dev/taichung-police-intel/")).toBe(false);
  });
  it("hash 沒有 view=map 回 false", () => {
    expect(isSamePageMapNavHref("/news", "https://police-knowledge.pages.dev/news")).toBe(false);
    expect(isSamePageMapNavHref("/news#view=list", "https://police-knowledge.pages.dev/news")).toBe(false);
  });
  it("非字串、空字串或無法解析的輸入回 false", () => {
    expect(isSamePageMapNavHref(null, "https://police-knowledge.pages.dev/news")).toBe(false);
    expect(isSamePageMapNavHref(42, "https://police-knowledge.pages.dev/news")).toBe(false);
    expect(isSamePageMapNavHref("", "https://police-knowledge.pages.dev/news")).toBe(false);
    expect(isSamePageMapNavHref("/news#view=map", "not a url")).toBe(false);
    expect(isSamePageMapNavHref("/news#view=map", undefined)).toBe(false);
  });
});

describe("main.ts 攔截同頁地圖連結", () => {
  it("shared-nav 的 click 以 isSamePageMapNavHref 判斷並 preventDefault", () => {
    const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
    expect(main).toContain("isSamePageMapNavHref(");
    expect(main).toContain(".shared-nav");
    expect(main).toContain("preventDefault()");
  });
});
