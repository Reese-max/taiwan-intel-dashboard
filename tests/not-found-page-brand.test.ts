import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

const src = readFileSync(new URL("../scripts/build-static.mjs", import.meta.url), "utf8");

describe("404 page brand", () => {
  it("uses the merged-site title", () => {
    expect(src).toContain("<title>找不到頁面｜警察工作知識查詢｜新聞</title>");
  });

  it("links back to the news home page", () => {
    expect(src).toContain('<a href="/">返回首頁</a>');
  });

  it("links to the knowledge site", () => {
    expect(src).toContain(
      '<a href="https://reese-max.github.io/taichung-police-intel/">警察工作知識查詢</a>',
    );
  });

  it("marks the page noindex", () => {
    expect(src).toContain('<meta name="robots" content="noindex">');
  });

  it("drops the old dashboard wording", () => {
    expect(src).not.toContain("返回儀表板");
    expect(src).not.toContain("<title>找不到頁面</title>");
  });
});
