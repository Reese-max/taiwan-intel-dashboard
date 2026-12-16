import { describe, expect, it } from "vitest";
import { clusterPopupHtml } from "../src/components/MapView";
import type { IntelEvent } from "../src/types/event";

let seq = 0;

function makeEvent(overrides: Partial<IntelEvent> = {}): IntelEvent {
  seq += 1;
  return {
    id: `map-cluster-official-${seq}`,
    title: `測試事件 ${seq}`,
    region: "臺中市",
    lat: 24.15,
    lng: 120.67,
    locationPrecision: "city",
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

const LINK_TAG = /<a class="map-cluster-action official-data-link"[^>]*>/g;

describe("clusterPopupHtml 查官方資料連結", () => {
  it("兩則 domestic 事件各輸出一條官方資料連結，href 為完整 GitHub Pages 搜尋網址", () => {
    const titles = ["台中詐騙車手落網", "彰化酒駕撞車"];
    const html = clusterPopupHtml(titles.map((title) => makeEvent({ title })));

    const links = html.match(LINK_TAG);
    expect(links).toHaveLength(2);
    for (const title of titles) {
      expect(html).toContain(
        `href="https://reese-max.github.io/taichung-police-intel/national/?q=${encodeURIComponent(title)}"`,
      );
    }
    expect(html).toContain(">查看</a>");
  });

  it("三則 domestic 事件輸出三條連結，第三則連結位於 remaining list 內", () => {
    const events = [
      makeEvent({ title: "台中詐騙車手落網", timestamp: "2026-06-27T03:00:00.000Z" }),
      makeEvent({ title: "彰化酒駕撞車", timestamp: "2026-06-27T02:00:00.000Z" }),
      makeEvent({ title: "南投山區竊盜案", timestamp: "2026-06-27T01:00:00.000Z" }),
    ];
    const html = clusterPopupHtml(events);

    const links = html.match(LINK_TAG);
    expect(links).toHaveLength(3);

    const remainingIdx = html.indexOf("map-cluster-remaining-list");
    expect(remainingIdx).toBeGreaterThan(-1);
    const thirdHrefIdx = html.indexOf(`?q=${encodeURIComponent("南投山區竊盜案")}`);
    expect(thirdHrefIdx).toBeGreaterThan(remainingIdx);
  });

  it("international 事件不輸出官方資料連結", () => {
    const html = clusterPopupHtml([
      makeEvent({ scope: "international" }),
      makeEvent({ scope: "international" }),
    ]);

    expect(html).not.toContain("official-data-link");
  });

  it("標題只有空白的事件不輸出連結", () => {
    const html = clusterPopupHtml([makeEvent(), makeEvent({ title: "   " })]);

    const links = html.match(LINK_TAG);
    expect(links).toHaveLength(1);
  });

  it("每條官方資料連結帶 target=_blank 與 noopener，且不帶 map-focus-btn 或 data-map-focus", () => {
    const html = clusterPopupHtml([makeEvent(), makeEvent()]);

    const links = html.match(LINK_TAG);
    expect(links).not.toBeNull();
    for (const tag of links!) {
      expect(tag).toContain('target="_blank"');
      expect(tag).toContain('rel="noopener noreferrer"');
      expect(tag).not.toContain("map-focus-btn");
      expect(tag).not.toContain("data-map-focus");
    }
  });

  it("標題含 & # ? 與空格時正確編碼，還原後等於原標題", () => {
    const title = "酒駕 & 肇逃#2?";
    const html = clusterPopupHtml([makeEvent({ title }), makeEvent()]);

    const m = html.match(/<a class="map-cluster-action official-data-link" href="([^"]+)"/);
    expect(m).not.toBeNull();
    const href = m![1]!.replace(/&amp;/g, "&");

    expect(new URL(href).searchParams.get("q")).toBe(title);
    const afterQ = href.slice(href.indexOf("?q="));
    expect(afterQ).not.toContain("+");
    expect(afterQ).not.toContain("#");
  });
});
