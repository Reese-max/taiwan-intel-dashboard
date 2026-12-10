import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { readHashView, sharedNavItems, sharedNavHtml } from "../src/utils/policeKnowledgeLinks";

afterEach(() => {
  vi.unstubAllGlobals();
});

const unifiedItems = [
  { label: "查詢", href: "/taichung-police-intel/national/", current: false },
  { label: "問一句", href: "/taichung-police-intel/national/#national-question", current: false },
  { label: "議會備詢", href: "/taichung-police-intel/national/?kind=council_qa", current: false },
  { label: "新聞", href: "/news", current: true },
  { label: "地圖", href: "/news#view=map", current: false },
];

const absoluteItems = [
  { label: "查詢", href: "https://reese-max.github.io/taichung-police-intel/national/", current: false },
  { label: "問一句", href: "https://reese-max.github.io/taichung-police-intel/national/#national-question", current: false },
  { label: "議會備詢", href: "https://reese-max.github.io/taichung-police-intel/national/?kind=council_qa", current: false },
  { label: "新聞", href: "https://taiwan-intel-dashboard.pages.dev/", current: true },
  { label: "地圖", href: "https://taiwan-intel-dashboard.pages.dev/#view=map", current: false },
];

describe("sharedNavItems", () => {
  it("統一入口主機與 preview 子網域回相對路徑五項", () => {
    expect(sharedNavItems("police-knowledge.pages.dev")).toEqual(unifiedItems);
    expect(sharedNavItems("abc123.police-knowledge.pages.dev")).toEqual(unifiedItems);
  });
  it("其他主機回絕對網址五項", () => {
    expect(sharedNavItems("taiwan-intel-dashboard.pages.dev")).toEqual(absoluteItems);
  });
});

describe("sharedNavHtml", () => {
  it("結構：nav 包裹、五個連結、四個全形分隔符、aria-current 僅一次、無 target", () => {
    const html = sharedNavHtml("taiwan-intel-dashboard.pages.dev");
    expect(html.startsWith('<nav class="shared-nav" aria-label="警察工作知識查詢導覽">')).toBe(true);
    expect(html.endsWith("</nav>")).toBe(true);
    expect(html.split('class="shared-nav-link"').length - 1).toBe(5);
    expect(html.split('aria-current="page"').length - 1).toBe(1);
    expect(html).toContain('href="https://taiwan-intel-dashboard.pages.dev/" aria-current="page">新聞</a>');
    expect(html.split("｜").length - 1).toBe(4);
    expect(html).not.toContain("target=");
    const labels = [">查詢<", ">問一句<", ">議會備詢<", ">新聞<", ">地圖<"];
    const indexes = labels.map((label) => html.indexOf(label));
    for (let i = 1; i < indexes.length; i += 1) {
      expect(indexes[i]).toBeGreaterThan(indexes[i - 1]);
    }
  });
  it("統一入口下產生相對路徑", () => {
    const html = sharedNavHtml("police-knowledge.pages.dev");
    expect(html).toContain('href="/taichung-police-intel/national/?kind=council_qa"');
    expect(html).toContain('href="/news" aria-current="page">新聞</a>');
    expect(html).toContain('href="/news#view=map">地圖</a>');
  });
  it("其他主機的地圖連結帶 #view=map", () => {
    const html = sharedNavHtml("taiwan-intel-dashboard.pages.dev");
    expect(html).toContain('href="https://taiwan-intel-dashboard.pages.dev/#view=map">地圖</a>');
  });
  it("省略 hostname 時讀取 location；Node 無 location 回絕對網址", () => {
    vi.stubGlobal("location", { hostname: "police-knowledge.pages.dev" });
    expect(sharedNavHtml()).toContain('href="/news" aria-current="page"');
    vi.unstubAllGlobals();
    expect(sharedNavHtml()).toContain('href="https://reese-max.github.io/taichung-police-intel/national/"');
  });
});

describe("readHashView", () => {
  it('view=map 才回 "map"', () => {
    expect(readHashView("#view=map")).toBe("map");
    expect(readHashView("view=map")).toBe("map");
    expect(readHashView("#scope=domestic&view=map")).toBe("map");
  });
  it("其他輸入一律回 undefined", () => {
    expect(readHashView("#view=list")).toBeUndefined();
    expect(readHashView("#view=MAP")).toBeUndefined();
    expect(readHashView("")).toBeUndefined();
    expect(readHashView("#")).toBeUndefined();
    expect(readHashView("#q=x")).toBeUndefined();
    expect(readHashView(null)).toBeUndefined();
    expect(readHashView(42)).toBeUndefined();
  });
});

describe("頁首已掛上共用導覽", () => {
  it("main.ts 在 brand 與 tabs 之間插入 sharedNavHtml()", () => {
    const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
    expect(main).toContain("${sharedNavHtml()}");
    const navIndex = main.indexOf("${sharedNavHtml()}");
    expect(navIndex).toBeGreaterThan(main.indexOf('class="brand"'));
    expect(navIndex).toBeLessThan(main.indexOf('<nav class="tabs"'));
    expect(main).toContain("${policeKnowledgeHomeLinkHtml()}");
  });
  it("main.ts 以 readHashView 讀 #view=map 並經 showMapFromNav 切地圖視圖", () => {
    const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
    expect(main).toContain("readHashView(location.hash)");
    expect(main).toContain("function showMapFromNav");
    expect(main).toContain('setMobileView("map", { scroll: true })');
  });
  it("global.css 含共用導覽樣式", () => {
    const css = readFileSync(new URL("../src/styles/global.css", import.meta.url), "utf8");
    expect(css).toContain(".shared-nav {");
    expect(css).toContain('.shared-nav-link[aria-current="page"]');
  });
});
