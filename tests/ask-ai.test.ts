import { describe, expect, it } from "vitest";
import { formatCitationTimeRange, renderAskAnswer } from "../src/components/AskAi";

describe("問 AI 純函式", () => {
  const events = [
    { id: 'one" onfocus="alert(1)', title: "事件 <一>", time: "2026-12-01T00:00:00Z", place: "臺北" },
    { id: "two", title: "事件二", time: "2026-12-02T00:00:00Z" },
  ];

  it("跳脫模型輸出、只將有效引用轉成 rel-link，並把連續項目轉成清單", () => {
    const rendered = renderAskAnswer("<img onerror=alert(1)> [1]\n- 項目 [2]\n• 次項 [9]\n結尾 [0]", events);
    expect(rendered.answerHtml).toContain("&lt;img onerror=alert(1)&gt;");
    expect(rendered.answerHtml).toContain('data-rel="one&quot; onfocus=&quot;alert(1)"');
    expect(rendered.answerHtml).toContain("<ul><li>項目");
    expect(rendered.answerHtml).not.toContain("[9]");
    expect(rendered.answerHtml).not.toContain("[0]");
    // 實測模型會照抄提示詞裡的佔位字「[編號]」
    expect(renderAskAnswer("占比 0.4%。[編號][編號]結尾", events).answerHtml).not.toContain("編號");
    expect(rendered.answerHtml).not.toContain("<img");
    expect(rendered.citations).toEqual([1, 2]);
  });

  it("產生台北時間範圍，忽略無效時間", () => {
    expect(formatCitationTimeRange(events)).toBe("引用事件時間：12/1 08:00–12/2 08:00");
    expect(formatCitationTimeRange([{ id: "x", title: "x", time: "bad" }])).toBe("");
    expect(formatCitationTimeRange([events[0]])).toBe("引用事件時間：12/1 08:00");
  });
});
