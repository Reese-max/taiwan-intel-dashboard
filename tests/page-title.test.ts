import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { t } from "../src/i18n/zh-TW";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("page title rebrand", () => {
  it("index.html uses the new merged-site title", () => {
    const html = read("index.html");
    expect(html).toContain("<title>警察工作知識查詢｜新聞</title>");
    expect(html).not.toContain("<title>台灣情報儀表板</title>");
  });

  it("build-static.mjs emits the new merged-site title", () => {
    const src = read("scripts/build-static.mjs");
    expect(src).toContain("<title>警察工作知識查詢｜新聞</title>");
    expect(src).not.toContain("<title>台灣情報儀表板</title>");
  });

  it("header brand uses the product name", () => {
    expect(t.appTitle).toBe("警察工作知識查詢");
  });

  it("meta description uses the merged-site name", () => {
    for (const path of ["index.html", "scripts/build-static.mjs"]) {
      const text = read(path);
      expect(text).toContain(
        'content="警察工作知識查詢｜新聞：彙整警政、治安與公共安全新聞及官方公告，提供地圖、時間軸與資料源健康檢查。"',
      );
      expect(text).not.toContain("台灣公開資料情報儀表板");
    }
  });

  it("Open Graph tags use the merged-site name", () => {
    const tags = [
      '<meta property="og:type" content="website" />',
      '<meta property="og:site_name" content="警察工作知識查詢" />',
      '<meta property="og:title" content="警察工作知識查詢｜新聞" />',
      '<meta property="og:description" content="警察工作知識查詢｜新聞：彙整警政、治安與公共安全新聞及官方公告，提供地圖、時間軸與資料源健康檢查。" />',
      '<meta property="og:locale" content="zh_TW" />',
    ];
    for (const path of ["index.html", "scripts/build-static.mjs"]) {
      const text = read(path);
      for (const tag of tags) {
        expect(text).toContain(tag);
      }
      expect(text.split('property="og:title"').length - 1).toBe(1);
      expect(text).not.toContain("og:image");
      expect(text).not.toContain("og:url");
    }
  });
});
