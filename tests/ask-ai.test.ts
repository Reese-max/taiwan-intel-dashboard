import { describe, expect, it } from "vitest";
import { renderAskAnswer } from "../src/components/AskAi";

describe("renderAskAnswer", () => {
  const events = [
    { id: 'one" onfocus="alert(1)', title: "事件 <一>" },
    { id: "two", title: "事件二" },
  ];

  it("跳脫模型文字與引用標籤屬性", () => {
    const rendered = renderAskAnswer("<img onerror=alert(1)> [1]", events);
    expect(rendered.answerHtml).toContain("&lt;img onerror=alert(1)&gt;");
    expect(rendered.answerHtml).toContain('data-rel="one&quot; onfocus=&quot;alert(1)"');
    expect(rendered.answerHtml).not.toContain("<img");
    expect(rendered.citations).toEqual([1]);
  });

  it("將有效 [n] 換成按鈕，超出範圍保留純文字並列出引用事件", () => {
    const rendered = renderAskAnswer("依據 [2]、[1]、[3]。", events);
    expect(rendered.answerHtml.match(/class="rel-link"/g)).toHaveLength(2);
    expect(rendered.answerHtml).toContain("[3]");
    expect(rendered.answerHtml).not.toContain("data-rel=\"undefined\"");
    expect(rendered.citations).toEqual([1, 2]);
    expect(rendered.citationHtml).toContain("事件 &lt;一&gt;");
    expect(rendered.citationHtml).toContain("事件二");
  });
});
