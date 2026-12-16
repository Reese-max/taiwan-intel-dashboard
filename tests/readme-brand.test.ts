import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const readme = readFileSync(resolve(process.cwd(), "README.md"), "utf8");
const serverSource = readFileSync(resolve(process.cwd(), "server/index.mjs"), "utf8");

describe("README 品牌名稱", () => {
  it("第一行標題是「警察工作知識查詢｜新聞」", () => {
    const firstLine = readme.split("\n")[0].replace(/\r$/, "");
    expect(firstLine).toBe("# 警察工作知識查詢｜新聞");
  });

  it("不再出現舊名稱", () => {
    expect(readme).not.toContain("台灣情報儀表板");
  });

  it("保留運作狀態行", () => {
    expect(readme).toContain("- 狀態：**運作中**");
  });
});

describe("README 與警察工作知識查詢的整合章節", () => {
  it("有「## 與警察工作知識查詢的整合」標題且位於「## 資料管線」之前", () => {
    expect(readme).toContain("## 與警察工作知識查詢的整合");
    expect(readme).toContain("## 資料管線");
    expect(readme.indexOf("## 與警察工作知識查詢的整合")).toBeLessThan(readme.indexOf("## 資料管線"));
  });

  it("寫明統一入口、知識站網址、feed 位址、格式文件與 #q= 深連結", () => {
    expect(readme).toContain("https://police-knowledge.pages.dev/news");
    expect(readme).toContain("https://reese-max.github.io/taichung-police-intel/");
    expect(readme).toContain("https://taiwan-intel-dashboard.pages.dev/data/govintel-discovery.json");
    expect(readme).toContain("docs/govintel-discovery-feed.md");
    expect(readme).toContain("#q=");
  });
});

describe("本地伺服器啟動日誌品牌名稱", () => {
  it("使用「警察工作知識查詢｜新聞」", () => {
    expect(serverSource).toContain("警察工作知識查詢｜新聞：http://127.0.0.1:");
  });

  it("不再出現舊名稱", () => {
    expect(serverSource).not.toContain("台灣情報儀表板");
  });
});
