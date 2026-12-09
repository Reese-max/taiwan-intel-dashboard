import { describe, expect, it } from "vitest";
import { eventCard } from "../src/components/EventCard";
import type { IntelEvent } from "../src/types/event";

function makeEvent(overrides: Partial<IntelEvent> = {}): IntelEvent {
  return {
    id: "official-link-test",
    title: "台中詐騙車手落網",
    region: "臺中市",
    timestamp: "2026-06-27T00:00:00.000Z",
    category: "治安",
    scope: "domestic",
    riskLevel: "medium",
    summary: "摘要",
    source: {
      name: "中央社",
      type: "news-rss",
      url: "https://www.cna.com.tw/news/123",
      fetchedAt: "2026-06-27T00:00:00.000Z",
    },
    ...overrides,
  };
}

describe("eventCard 查官方資料連結", () => {
  it("domestic 事件輸出查官方資料連結與正確 href", () => {
    const html = eventCard(makeEvent());

    expect(html).toContain('class="official-data-link');
    expect(html).toContain(
      `href="https://reese-max.github.io/taichung-police-intel/national/?q=${encodeURIComponent("台中詐騙車手落網")}"`,
    );
    expect(html).toContain("查官方資料");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("標題含 & # ? 與空格時正確編碼，還原後等於原標題", () => {
    const title = "酒駕 & 肇逃#2?";
    const html = eventCard(makeEvent({ title }));

    const m = html.match(/<a class="official-data-link[^"]*" href="([^"]+)"/);
    expect(m).not.toBeNull();
    const href = m![1]!.replace(/&amp;/g, "&");

    expect(new URL(href).searchParams.get("q")).toBe(title);
    const afterQ = href.slice(href.indexOf("?q="));
    expect(afterQ).not.toContain("+");
    expect(afterQ).not.toContain("#");
  });

  it("標題只有空白時不輸出官方資料連結", () => {
    const html = eventCard(makeEvent({ title: "   " }));

    expect(html).not.toContain("official-data-link");
  });

  it("international 事件不輸出官方資料連結", () => {
    const html = eventCard(makeEvent({ scope: "international" }));

    expect(html).not.toContain("official-data-link");
  });

  it("官方資料連結位於 <footer> 內", () => {
    const html = eventCard(makeEvent());

    expect(html.indexOf("official-data-link")).toBeGreaterThan(html.indexOf("<footer>"));
  });
});
