import assert from "node:assert/strict";
import { it } from "vitest";
import { Window } from "happy-dom";
import { actionDecisionBrief } from "../src/components/AiBrief";
import { eventCard } from "../src/components/EventCard";
import { renderEventList } from "../src/components/EventList";
import { CATS, renderFilterBar } from "../src/components/FilterBar";
import { renderKpiStrip, setProvCacheForTest } from "../src/components/KpiStrip";
import * as map from "../src/components/MapView";
import { renderTriageInbox } from "../src/components/TriageInbox";
import { explainOutOfFilter, filterEvents } from "../src/data/loader";
import { NetworkIndex } from "../src/data/network";
import type { IntelEvent } from "../src/types/event";
import { collapseSameIncident } from "../src/utils/collapse";
import { filterTriageEvents } from "../src/utils/triage";

const now = Date.parse("2026-12-04T00:00:00Z");
const timestamp = (hours: number) => new Date(now - hours * 3600000).toISOString();
const news: IntelEvent = {
  id: "media", title: "媒體報導", summary: "測試摘要", scope: "domestic", category: "治安",
  region: "臺北市", timestamp: timestamp(1), riskLevel: "critical", riskBasis: "標題詞彙",
  source: { name: "媒體甲", type: "news-rss", fetchedAt: timestamp(0) },
};
const alert: IntelEvent = {
  ...news, id: "alert", title: "氣象署警示", category: "災防", riskLevel: "high",
  source: { ...news.source, name: "氣象署", type: "cwa" },
};
const region = () => new Window().document.createElement("div") as unknown as HTMLElement;
const net = new NetworkIndex(null);

it("國內媒體卡隱藏分級和行動判斷，官方及國際卡保留", () => {
  assert.doesNotMatch(eventCard(news, 0, undefined, { sources: 1, channels: 1, confirmed: false }),
    /risk-badge|event-decision|ctx-risk-basis|single-source-note/);
  for (const event of [alert, { ...news, scope: "international" as const }]) {
    assert.match(eventCard(event), /risk-badge/);
    assert.match(eventCard(event), /event-decision/);
  }
});

it("收合卡顯示不同媒體的數量，重複稿件、未知發布者與官方來源不增加媒體數", () => {
  const url = "https://example.com/report";
  const first = { ...news, source: { ...news.source, url } };
  const copy = { ...first, id: "copy", source: { ...first.source, name: "媒體甲重複管道", publisherName: "媒體甲" } };
  const second = { ...news, id: "second", source: { ...news.source, name: "媒體乙", url: "https://second.example/report" } };
  const unknown = { ...news, id: "via", source: { ...news.source, name: "Google News 聚合",
    aggregatorName: "Google News", url: "https://news.google.com/rss/articles/third" } };
  const joint = new NetworkIndex({
    nodes: [], stats: {}, clusters: [],
    edges: [copy, second, alert, unknown].flatMap((a, i, members) =>
      [first, ...members.slice(0, i)].map((b) => ({ a: a.id, b: b.id, type: "same-incident", weight: 1, why: "同一事件" }))),
  });
  const el = region();
  renderEventList(el, collapseSameIncident([first, copy, alert, unknown], joint));
  assert.doesNotMatch(el.textContent ?? "", /家報導/);
  renderEventList(el, collapseSameIncident([first, copy, second, alert, unknown], joint));
  assert.match(el.querySelector(".collapse-toggle")?.textContent ?? "", /2 家報導/);
  assert.equal(el.querySelectorAll(".collapse-members li").length, 4);
});

it("國內待閱只收官方 high／critical，國際高風險待閱保留", () => {
  const press = { ...alert, id: "press", riskLevel: "critical" as const,
    source: { ...news.source, authority: "official" as const } };
  const medium = { ...alert, id: "medium", riskLevel: "medium" as const };
  const options = { acked: [], onFocus() {}, onAck() {}, onAckAll() {} };
  const el = region();
  const eligible = filterTriageEvents([news, alert, press, medium], { scope: "domestic" }, net);
  assert.deepEqual(eligible.map((e) => e.id), ["alert", "press"]);
  renderTriageInbox(el, [news, alert, press, medium], options);
  assert.match(el.textContent ?? "", /官方警示 · 2 未讀 \/ 2 則/);
  assert.equal(el.querySelector('[data-id="media"]'), null);
  renderTriageInbox(el, [{ ...news, scope: "international" }], options);
  assert.match(el.textContent ?? "", /高風險待閱 · 1 未讀 \/ 1 則/);
});

it("國內 KPI 只算有效近 24 小時官方警示，國際仍顯示風險數與占比", () => {
  const el = region();
  setProvCacheForTest(null);
  try {
    renderKpiStrip(el, [
      news, alert,
      { ...alert, id: "old", timestamp: timestamp(24) },
      { ...alert, id: "future", timestamp: timestamp(-1) },
      { ...alert, id: "reference", source: { ...alert.source, datasetId: "12197" } },
      { ...alert, id: "intl", scope: "international" },
    ], "domestic", () => {}, now);
    const domestic = el.querySelector(".is-risk");
    assert.equal(domestic?.querySelector(".kpi-label")?.textContent, "官方警示");
    assert.equal(domestic?.querySelector(".kpi-num")?.textContent, "1");
    assert.doesNotMatch(domestic?.textContent ?? "", /占比/);
    renderKpiStrip(el, [alert], "domestic", () => {}, now, true);
    assert.equal(el.querySelector(".is-risk .kpi-num")?.textContent, "—");
    assert.equal(el.querySelector(".is-risk")?.hasAttribute("data-kpi-action"), false);
    renderKpiStrip(el, [{ ...news, scope: "international", timestamp: timestamp(30) }], "international", () => {}, now);
    assert.match(el.querySelector(".is-risk")?.textContent ?? "", /危急 \/ 高風險\s*1\s*100% 占比/);
  } finally {
    setProvCacheForTest(undefined);
  }
});

it("國內地圖單點與群集依類別辨識，最近事件優先，國際仍依風險", () => {
  const intl = { ...news, scope: "international" as const };
  const popup = map.clusterPopupHtml([alert, { ...news, timestamp: timestamp(0) }]);
  assert.match(popup, /此區類別構成/);
  assert.match(popup, /查看最新事件/);
  assert.doesNotMatch(popup, /map-cluster-risk|風險構成/);
  assert.doesNotMatch(map.mapPopupHtml(news), /map-popup-decision/);
  assert.match(map.mapPopupHtml(alert), /map-popup-decision/);
  assert.match(map.clusterPopupHtml([intl]), /此區風險構成/);
  const markerColor = map.mapMarkerColor;
  assert.equal(markerColor(news), markerColor({ ...news, riskLevel: "low" }));
  assert.notEqual(markerColor(news), markerColor(alert));
  assert.equal(markerColor(intl), "#ef4444");
  assert.equal(new Set(CATS.domestic.map((category) => markerColor({ ...news, category }))).size, CATS.domestic.length);
  assert.doesNotMatch(map.markerClass(news.riskLevel, news), /mk-critical/);
  assert.match(map.markerClass(intl.riskLevel, intl), /mk-critical/);
  const legend = map.mapLegendHtml([news, alert]);
  assert.match(legend, /治安/);
  assert.match(legend, /災防/);
  assert.match(legend, /多種類別群集/);
  assert.ok(legend.includes(markerColor(news)) && legend.includes(markerColor(alert)));
});

it("國內風險篩選只作用於官方來源，國際篩選及國內全量列表照常", () => {
  const el = region();
  renderFilterBar(el, "domestic", [news, alert]);
  assert.equal(el.querySelector("#f-risk")?.getAttribute("aria-label"), "官方風險篩選");
  assert.deepEqual(filterEvents([news, alert], { scope: "domestic" }).map((e) => e.id), ["media", "alert"]);
  const options = { scope: "domestic", minRisk: "high" } as const;
  assert.deepEqual(filterEvents([news, alert], options).map((e) => e.id), ["alert"]);
  assert.ok(explainOutOfFilter(news, options).length);
  const intl = { ...news, scope: "international" as const };
  assert.deepEqual(filterEvents([intl], { scope: "international", minRisk: "high" }), [intl]);
  renderFilterBar(el, "international", [intl]);
  assert.equal(el.querySelector("#f-risk")?.getAttribute("aria-label"), "風險篩選");
});

it("國內收合代表按時間，行動快報只使用官方來源，國際仍用風險", () => {
  const newer = { ...news, id: "new", title: news.title, riskLevel: "low" as const, timestamp: timestamp(0) };
  assert.equal(collapseSameIncident([newer, news], net)[0].representative.id, "new");
  assert.equal(actionDecisionBrief([news]), "");
  assert.match(actionDecisionBrief([news, alert]), /行動判斷：1 則/);
  assert.match(actionDecisionBrief([{ ...news, scope: "international" }]), /行動判斷：1 則/);
  const international = [newer, news].map((e) => ({ ...e, scope: "international" as const }));
  assert.equal(collapseSameIncident(international, net)[0].representative.id, "media");
});
