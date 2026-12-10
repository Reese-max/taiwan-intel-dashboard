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
