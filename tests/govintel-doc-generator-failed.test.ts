import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const doc = readFileSync(
  new URL("../docs/govintel-discovery-feed.md", import.meta.url),
  "utf8",
);
const schema = JSON.parse(
  readFileSync(
    new URL("../schemas/govintel-discovery.v1.schema.json", import.meta.url),
    "utf8",
  ),
);

function section(text: string, heading: string): string {
  const start = text.indexOf(heading);
  if (start === -1) {
    throw new Error(`section heading not found: ${heading}`);
  }
  const next = text.indexOf("\n## ", start + heading.length);
  return next === -1 ? text.slice(start) : text.slice(start, next);
}

const staleReasons: string[] = schema.properties.stale_reasons.items.enum;

describe("docs/govintel-discovery-feed.md generator_failed stale reason", () => {
  const statusSection = section(doc, "## 狀態欄位（status）");

  it.each(staleReasons)("狀態欄位章節列出 stale_reason `%s`", (reason) => {
    expect(statusSection).toContain(`\`${reason}\``);
  });

  it("狀態欄位章節說明 build-site.mjs 的失敗處理", () => {
    expect(statusSection).toContain("build-site.mjs");
  });

  it("讀取端相容性章節提及 generator_failed", () => {
    expect(
      section(doc, "## 讀取端相容性（discovery_adapter.py）"),
    ).toContain("generator_failed");
  });

  it("不變更既有 pipeline 章節已更新失敗說明", () => {
    const pipelineSection = section(doc, "## 不變更既有 pipeline");
    expect(pipelineSection).toContain("generator_failed");
    expect(pipelineSection).not.toContain(
      "產生失敗時只記錄警告，不會阻擋網站部署。",
    );
  });
});
