import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readHashQuery } from "../src/utils/policeKnowledgeLinks";

describe("#q= 深連結相容", () => {
  it("讀取百分號編碼的 q 參數", () => {
    assert.equal(readHashQuery("#q=%E8%A9%90%E9%A8%99"), "詐騙");
  });
  it("q 可與其他 hash 參數並存", () => {
    assert.equal(readHashQuery("#scope=domestic&q=%E5%8F%B0%E4%B8%AD&since=7"), "台中");
  });
  it("encodeURIComponent 產生的查詢可完整還原", () => {
    const input = "台中 詐騙&車手#1?";
    assert.equal(readHashQuery("#q=" + encodeURIComponent(input)), input);
  });
  it("+ 依 URLSearchParams 規則解成空格", () => {
    assert.equal(readHashQuery("#q=a+b"), "a b");
  });
  it("沒有 # 前綴也能解析", () => {
    assert.equal(readHashQuery("q=%E8%A9%90%E9%A8%99"), "詐騙");
  });
  it("空值、缺 q、非字串一律回 undefined", () => {
    for (const input of ["", "#", "#q=", "#q=%20%20", "#scope=domestic", undefined, null, 42]) {
      assert.equal(readHashQuery(input), undefined, JSON.stringify(input));
    }
  });
  it("畸形百分號序列不拋例外", () => {
    const result = readHashQuery("#q=%E8");
    assert.equal(typeof result, "string");
  });
  it("main.ts 以 readHashQuery 解析 q，且 writeHash 仍寫回 q", () => {
    const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
    assert.ok(main.includes("readHashQuery(location.hash)"));
    assert.ok(main.includes('params.set("q", s.query)'));
  });
});
