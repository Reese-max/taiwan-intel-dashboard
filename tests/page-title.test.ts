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
});
