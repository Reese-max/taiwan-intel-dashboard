import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { POLICE_KNOWLEDGE_HOME_URL, officialDataSearchUrl, policeKnowledgeHomeLinkHtml } from "../src/utils/policeKnowledgeLinks";

describe("警察工作知識查詢連結", () => {
  it("首頁網址固定為知識查詢站", () => {
    assert.equal(POLICE_KNOWLEDGE_HOME_URL, "https://reese-max.github.io/taichung-police-intel/");
  });
  it("查官方資料連結用 encodeURIComponent 編碼關鍵字", () => {
    assert.equal(
      officialDataSearchUrl("詐騙"),
      "https://reese-max.github.io/taichung-police-intel/national/?q=%E8%A9%90%E9%A8%99",
    );
  });
  it("空白與特殊字元只做百分號編碼，不出現 + 號", () => {
    const input = "台中 車禍&酒駕#1?";
    const result = officialDataSearchUrl(input)!;
    for (const frag of ["%20", "%26", "%23", "%3F"]) assert.ok(result.includes(frag), frag);
    assert.ok(!result.includes("+"));
    assert.equal(new URL(result).searchParams.get("q"), input);
  });
  it("連續空白（含全形空格）折疊成單一半形空格", () => {
    const result = officialDataSearchUrl("  台北 　  搶劫 ")!;
    assert.equal(new URL(result).searchParams.get("q"), "台北 搶劫");
  });
  it("空字串、純空白、非字串一律不產生網址", () => {
    for (const input of ["", "   ", null, undefined, 123]) {
      assert.equal(officialDataSearchUrl(input), null);
    }
  });
  it("超過 200 字只保留前 200 個 code point", () => {
    const result = officialDataSearchUrl("警".repeat(250))!;
    assert.equal(new URL(result).searchParams.get("q"), "警".repeat(200));
  });
  it("頁首有回知識查詢的連結，且既有 #hash 寫法未被更動", () => {
    const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
    assert.ok(policeKnowledgeHomeLinkHtml("localhost").includes('class="police-knowledge-home"'));
    assert.ok(main.includes("policeKnowledgeHomeLinkHtml()"));
    assert.ok(main.includes("#${params.toString()}"));
  });
});

describe("officialDataSearchUrl lone surrogate", () => {
  it("does not throw on a lone surrogate and still builds a link", () => {
    const url = officialDataSearchUrl("a\ud83d");
    assert.ok(url !== null && url.endsWith(encodeURIComponent("a�")));
  });
});
