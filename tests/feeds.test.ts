// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { buildFeeds, FEED_CATEGORIES, FEED_REGIONS } from "../scripts/lib/feeds.mjs";
import { feedFor } from "../src/utils/feeds";
import { renderFilterBar } from "../src/components/FilterBar";
import { setState } from "../src/store";

const now = Date.parse("2026-12-07T12:00:00+08:00");
const event = (id: string, title: string, hoursAgo: number, region = "新北市", category = "反詐") => ({
  id, title, region, category, summary: `${title}摘要`, timestamp: new Date(now - hoursAgo * 3600_000).toISOString(),
  source: { name: "測試媒體" },
});

describe("訂閱網址（RSS）", () => {
  const events = [
    event("a", "新莊警逮車手 <假投資> & 詐團", 2),
    event("b", "新莊警逮車手 <假投資> & 詐團 - UDN", 3),
    event("c", "板橋火警", 1, "新北市", "災防"),
    event("d", "台中詐騙", 1, "臺中市"),
    event("old", "八天前的詐騙", 8 * 24),
    event("future", "明年的活動", -60 * 24),
  ];
  const feeds = buildFeeds(events, { site: "https://site.test", now });

  it("每個縣市 × 分類都有檔案，訂閱過的網址不會因為今天沒事件而 404", () => {
    expect(Object.keys(feeds)).toHaveLength(FEED_REGIONS.length * FEED_CATEGORIES.length);
    expect(feeds["feeds/lie-food.xml"]).toContain("<channel>");
    expect(feeds["feeds/lie-food.xml"]).not.toContain("<item>");
  });

  it("只收近 7 天、符合地區與分類的事件，新到舊，去掉媒體尾綴後同標題只留一則，並跳脫 XML", () => {
    const xml = feeds["feeds/ntpc-fraud.xml"];
    expect(xml.match(/<item>/g)).toHaveLength(1);
    expect(xml).toContain("<title>新莊警逮車手 &lt;假投資&gt; &amp; 詐團</title>");
    expect(xml).toContain("<link>https://site.test/#scope=domestic&amp;focus=a</link>");
    expect(xml).not.toContain("八天前");
    expect(feeds["feeds/all-all.xml"]).not.toContain("明年的活動");
    expect(feeds["feeds/all-all.xml"].match(/<item>/g)).toHaveLength(3);
    expect(feeds["feeds/ntpc-all.xml"].indexOf("板橋火警")).toBeLessThan(feeds["feeds/ntpc-all.xml"].indexOf("新莊警"));
  });

  it("地區比對與網頁篩選一致（台／臺、帶區名），參考資料不佔名額", () => {
    const stations = Array.from({ length: 31 }, (_, i) => ({ ...event(`aq${i}`, `測站${i} 空品`, 0.5, "臺北市", "環境"), source: { name: "環境部", datasetId: "28178" } }));
    const more = buildFeeds([event("t1", "中正區火警", 2, "臺北市中正區", "災防"), event("t2", "台北竊案", 2, "台北市", "治安"), event("t3", "北市詐騙", 2, "臺北市"), ...stations], { site: "https://site.test", now });
    const tpe = more["feeds/tpe-all.xml"];
    expect(tpe.match(/<item>/g)).toHaveLength(3);
    expect(tpe).not.toContain("測站");
  });

  it("依目前篩選組出訂閱與 Email 網址；沒有單獨訂閱的地區改用全部並標出來", () => {
    expect(feedFor("台北市", "交通", "https://site.test")).toEqual({
      url: "https://site.test/feeds/tpe-traffic.xml", label: "臺北市・交通", fellBack: false,
      email: "https://feedrabbit.com/subscriptions/new?url=https%3A%2F%2Fsite.test%2Ffeeds%2Ftpe-traffic.xml",
    });
    expect(feedFor("臺北市中正區", undefined, "https://site.test")).toMatchObject({ url: "https://site.test/feeds/all-all.xml", fellBack: true });
  });

  it("篩選列的「訂閱」跟著目前地區與分類，國際範圍不顯示", () => {
    const bar = document.createElement("div");
    setState({ scope: "domestic", region: "新北市", category: "反詐" });
    renderFilterBar(bar, "domestic");
    expect(bar.querySelector<HTMLInputElement>("#feed-url")!.value).toBe(`${location.origin}/feeds/ntpc-fraud.xml`);
    expect(bar.querySelector<HTMLAnchorElement>(".feed-subscribe-body a")!.href).toContain("feedrabbit.com/subscriptions/new?url=");
    expect(bar.textContent).toContain("新北市・反詐");
    renderFilterBar(bar, "international");
    expect(bar.querySelector(".feed-subscribe")).toBeNull();
  });
});
