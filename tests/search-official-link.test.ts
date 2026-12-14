import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { officialDataSearchUrl, searchOfficialLinkHtml } from "../src/utils/policeKnowledgeLinks";

describe("搜尋結果的查官方資料連結", () => {
  it("產生指向知識查詢站的連結，屬性齊全且不帶 data-ask-search", () => {
    const html = searchOfficialLinkHtml("台中 酒駕");
    assert.ok(html.includes(`href="${officialDataSearchUrl("台中 酒駕")}"`));
    assert.ok(html.includes('class="official-data-link search-official-link"'));
    assert.ok(html.includes('target="_blank"'));
    assert.ok(html.includes('rel="noopener noreferrer"'));
    assert.ok(html.includes("同時查官方資料「台中 酒駕」 ↗"));
    assert.ok(!html.includes("data-ask-search"));
  });
  it("顯示文字折疊連續空白（含全形空格）", () => {
    assert.ok(searchOfficialLinkHtml("  台北 　 搶劫 ").includes("同時查官方資料「台北 搶劫」"));
  });
  it("統一入口下 href 為相對路徑且顯示「同時查官方資料」", () => {
    const html = searchOfficialLinkHtml("台中 酒駕", "police-knowledge.pages.dev");
    assert.ok(
      html.includes(
        `href="${officialDataSearchUrl("台中 酒駕", "police-knowledge.pages.dev")}"`,
      ),
    );
    assert.ok(
      html.includes(
        'href="/taichung-police-intel/national/?q=%E5%8F%B0%E4%B8%AD%20%E9%85%92%E9%A7%95"',
      ),
    );
    assert.ok(html.includes("同時查官方資料「台中 酒駕」"));
  });
  it("空字串、純空白、非字串一律回空字串", () => {
    for (const input of ["", "   ", null, undefined, 123]) {
      assert.equal(searchOfficialLinkHtml(input), "");
    }
  });
  it("惡意輸入被 esc 與百分號編碼擋下", () => {
    const html = searchOfficialLinkHtml(`<script>"x"&`);
    assert.ok(!html.includes("<script>"));
    assert.ok(html.includes("&lt;script&gt;"));
    const href = html.match(/href="([^"]+)"/)?.[1] ?? "";
    assert.ok(href.includes("%3Cscript%3E"));
  });
  it("main.ts 搜尋結果接上連結，且既有 #hash 寫法未被更動", () => {
    const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
    assert.ok(main.includes("searchOfficialLinkHtml(askQuery)"));
    assert.ok(main.includes("#${params.toString()}"));
  });
});
