import { describe, it, expect, afterEach, vi } from "vitest";
import {
  isUnifiedHost,
  policeKnowledgeHomeUrl,
  officialDataSearchUrl,
  searchOfficialLinkHtml,
} from "../src/utils/policeKnowledgeLinks";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isUnifiedHost", () => {
  it("統一入口主機與其 preview 子網域回 true", () => {
    expect(isUnifiedHost("police-knowledge.pages.dev")).toBe(true);
    expect(isUnifiedHost("POLICE-KNOWLEDGE.pages.dev")).toBe(true);
    expect(isUnifiedHost("abc123.police-knowledge.pages.dev")).toBe(true);
  });
  it("其他主機、空值與非字串回 false", () => {
    expect(isUnifiedHost("taiwan-intel-dashboard.pages.dev")).toBe(false);
    expect(isUnifiedHost("localhost")).toBe(false);
    expect(isUnifiedHost("police-knowledge.pages.dev.evil.com")).toBe(false);
    expect(isUnifiedHost("xpolice-knowledge.pages.dev")).toBe(false);
    expect(isUnifiedHost("")).toBe(false);
    expect(isUnifiedHost(null)).toBe(false);
    expect(isUnifiedHost(123)).toBe(false);
  });
});

describe("officialDataSearchUrl", () => {
  it("統一入口下回站內相對路徑，不使用 + 編碼", () => {
    const url = officialDataSearchUrl("台中 酒駕", "police-knowledge.pages.dev");
    expect(url).toBe("/taichung-police-intel/national/?q=" + encodeURIComponent("台中 酒駕"));
    expect(url).not.toContain("+");
  });
  it("其他主機維持 GitHub Pages 絕對網址", () => {
    expect(officialDataSearchUrl("台中 酒駕", "taiwan-intel-dashboard.pages.dev")).toBe(
      "https://reese-max.github.io/taichung-police-intel/national/?q=" + encodeURIComponent("台中 酒駕"),
    );
  });
  it("空白查詢回 null", () => {
    expect(officialDataSearchUrl("   ", "police-knowledge.pages.dev")).toBeNull();
  });
});

describe("policeKnowledgeHomeUrl", () => {
  it("統一入口回相對路徑，其餘回絕對網址", () => {
    expect(policeKnowledgeHomeUrl("police-knowledge.pages.dev")).toBe("/taichung-police-intel/");
    expect(policeKnowledgeHomeUrl("localhost")).toBe("https://reese-max.github.io/taichung-police-intel/");
  });
});

describe("searchOfficialLinkHtml", () => {
  it("統一入口下產生相對 href 且顯示文字為原始查詢", () => {
    const html = searchOfficialLinkHtml("台中 酒駕", "police-knowledge.pages.dev");
    expect(html).toContain('href="/taichung-police-intel/national/?q=');
    expect(html).toContain("查官方資料「台中 酒駕」");
  });
});

describe("預設 hostname 讀取 location", () => {
  it("location 為統一入口時回相對路徑", () => {
    vi.stubGlobal("location", { hostname: "police-knowledge.pages.dev" });
    expect(officialDataSearchUrl("詐騙")).toMatch(/^\/taichung-police-intel\/national\/\?q=/);
  });
  it("Node 無 location 時回絕對網址", () => {
    expect(officialDataSearchUrl("詐騙")).toMatch(/^https:\/\/reese-max\.github\.io\//);
  });
});
