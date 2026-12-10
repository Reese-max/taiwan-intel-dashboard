import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildFeeds } from "../scripts/lib/feeds.mjs";

const feeds = buildFeeds([], { site: "https://example.test", now: Date.parse("2026-12-10T00:00:00Z") });

describe("RSS 頻道品牌名稱", () => {
  it("全台・全部類別的頻道標題是「警察工作知識查詢｜新聞」", () => {
    expect(feeds["feeds/all-all.xml"]).toContain("<title>警察工作知識查詢｜新聞：全台・全部類別</title>");
  });

  it("臺中市・治安的頻道標題是「警察工作知識查詢｜新聞」", () => {
    expect(feeds["feeds/txg-crime.xml"]).toContain("<title>警察工作知識查詢｜新聞：臺中市・治安</title>");
  });

  it("所有產生的 feed 都不再出現舊名稱", () => {
    for (const content of Object.values(feeds)) {
      expect(content).not.toContain("台灣情報儀表板");
    }
  });

  it("feeds.mjs 原始碼不再出現舊名稱", () => {
    const source = readFileSync(new URL("../scripts/lib/feeds.mjs", import.meta.url), "utf8");
    expect(source).not.toContain("台灣情報儀表板");
  });
});
