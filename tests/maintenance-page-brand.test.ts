import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync(new URL("../ops/maintenance/index.html", import.meta.url), "utf8");

describe("維護頁品牌名稱", () => {
  it("標題是「警察工作知識查詢｜新聞｜暫停服務」", () => {
    expect(html).toContain("<title>警察工作知識查詢｜新聞｜暫停服務</title>");
  });

  it("主標是「警察工作知識查詢｜新聞已暫停服務」", () => {
    expect(html).toContain("<h1>警察工作知識查詢｜新聞已暫停服務</h1>");
  });

  it("不再出現舊名稱", () => {
    expect(html).not.toContain("台灣情報儀表板");
  });

  it("提供知識查詢站的連結", () => {
    expect(html).toContain('href="https://reese-max.github.io/taichung-police-intel/"');
  });

  it("保留 robots noindex", () => {
    expect(html).toContain("noindex");
  });
});

describe("維護頁統一入口連結", () => {
  const scriptBody = () => {
    const match = html.match(/<script>([\s\S]*?)<\/script>/);
    return match ? match[1] : "";
  };

  const run = (hostname: string): string => {
    const anchor = {
      href: "https://reese-max.github.io/taichung-police-intel/",
      setAttribute(name: string, value: string) {
        if (name === "href") this.href = value;
      },
    };
    const fakeDocument = {
      getElementById: (id: string) => (id === "knowledge-link" ? anchor : null),
    };
    new Function("document", "location", scriptBody())(fakeDocument, { hostname });
    return anchor.href;
  };

  it("知識站連結帶 id=\"knowledge-link\" 且只有一個內嵌 script", () => {
    expect(html).toContain('id="knowledge-link"');
    expect(html.match(/<script>/g)).toHaveLength(1);
  });

  it("統一入口網域改為站內相對路徑", () => {
    expect(run("police-knowledge.pages.dev")).toBe("/taichung-police-intel/");
    expect(run("abc123.police-knowledge.pages.dev")).toBe("/taichung-police-intel/");
    expect(run("Police-Knowledge.Pages.Dev")).toBe("/taichung-police-intel/");
  });

  it("其他網域保留原本的絕對連結", () => {
    const fallback = "https://reese-max.github.io/taichung-police-intel/";
    expect(run("taiwan-intel-dashboard.pages.dev")).toBe(fallback);
    expect(run("reese-max.github.io")).toBe(fallback);
    expect(run("localhost")).toBe(fallback);
    expect(run("police-knowledge.pages.dev.evil.com")).toBe(fallback);
    expect(run("xpolice-knowledge.pages.dev")).toBe(fallback);
    expect(run("")).toBe(fallback);
  });

  it("找不到連結元素時不拋出錯誤", () => {
    const fakeDocument = { getElementById: () => null };
    expect(() =>
      new Function("document", "location", scriptBody())(fakeDocument, {
        hostname: "police-knowledge.pages.dev",
      }),
    ).not.toThrow();
  });
});
