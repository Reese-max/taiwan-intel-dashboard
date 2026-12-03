import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 地球儀情報頁（static/intel.html → dist/globe.html + dist/intel.html）已退役：
// 原始頁面刪除、build 不再複製、vite dev 不再服務；/globe.html 與 /intel.html 落回 404。
describe("退役的地球儀情報頁", () => {
  it("static/intel.html 已刪除", () => {
    expect(existsSync("static/intel.html")).toBe(false);
  });

  it("build-static 不再輸出 globe.html / intel.html，CSP 不再放行 unpkg", () => {
    const buildScript = readFileSync("scripts/build-static.mjs", "utf8");

    expect(buildScript).not.toContain("globe.html");
    expect(buildScript).not.toContain("intel.html");
    expect(buildScript).not.toContain("unpkg.com");
    // 首頁仍是美化後的儀表板（不是退役頁）
    expect(buildScript).toContain("writeFileSync(`${OUT}/index.html`, dashboardHtml)");
  });

  it("vite dev 不再服務 /intel.html", () => {
    const viteConfig = readFileSync("vite.config.ts", "utf8");

    expect(viteConfig).not.toContain("intel.html");
    expect(viteConfig).not.toContain("serve-globe-intel-html");
    expect(viteConfig).not.toContain("configureServer");
  });
});
