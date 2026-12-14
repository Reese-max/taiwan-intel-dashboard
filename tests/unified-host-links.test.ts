import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  isUnifiedHost,
  policeKnowledgeHomeUrl,
  officialDataSearchUrl,
  searchOfficialLinkHtml,
  policeKnowledgeHomeLinkHtml,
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
    expect(html).toContain("同時查官方資料「台中 酒駕」");
  });
});

describe("policeKnowledgeHomeLinkHtml", () => {
  it("統一入口（含 preview 子網域）下產生相對路徑的頁首連結", () => {
    expect(policeKnowledgeHomeLinkHtml("police-knowledge.pages.dev")).toBe(
      '<a class="police-knowledge-home" href="/taichung-police-intel/" rel="noopener">警察工作知識查詢</a>',
    );
    expect(policeKnowledgeHomeLinkHtml("abc123.police-knowledge.pages.dev")).toContain(
      'href="/taichung-police-intel/"',
    );
  });
  it("其他主機維持 GitHub Pages 絕對網址", () => {
    expect(policeKnowledgeHomeLinkHtml("taiwan-intel-dashboard.pages.dev")).toBe(
      '<a class="police-knowledge-home" href="https://reese-max.github.io/taichung-police-intel/" rel="noopener">警察工作知識查詢</a>',
    );
  });
  it("省略 hostname 時讀取 location；Node 無 location 回絕對網址", () => {
    vi.stubGlobal("location", { hostname: "police-knowledge.pages.dev" });
    expect(policeKnowledgeHomeLinkHtml()).toContain('href="/taichung-police-intel/"');
    vi.unstubAllGlobals();
    expect(policeKnowledgeHomeLinkHtml()).toContain(
      'href="https://reese-max.github.io/taichung-police-intel/"',
    );
  });
  it("main.ts 頁首改用 policeKnowledgeHomeLinkHtml()", () => {
    const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
    expect(main).toContain("${policeKnowledgeHomeLinkHtml()}");
    expect(main).not.toContain('href="${POLICE_KNOWLEDGE_HOME_URL}"');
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
