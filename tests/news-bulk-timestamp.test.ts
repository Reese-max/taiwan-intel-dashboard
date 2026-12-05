import assert from "node:assert/strict";
import { it } from "vitest";
import { mapBulkNews } from "../scripts/lib/news-bulk.mjs";

function timestamp(pubDate: string) {
  const [event] = mapBulkNews([{
    title: "臺北警方破獲詐騙集團", hint: "治安", source: "媒體",
    link: "https://example.com/report", pubDate,
  }]);
  assert.ok(event);
  return event.timestamp;
}

it("過遠的未來 pubDate、空字串及無效時間回到擷取當下", () => {
  const start = Date.now();
  for (const date of [new Date(start + 660000).toISOString(), "", "bad date"]) {
    const parsed = Date.parse(timestamp(date));
    assert.ok(parsed >= start && parsed <= Date.now(), `預期現在時間，實際為 ${new Date(parsed).toISOString()}`);
  }
});

it("保留正常過去時間與容許範圍內的時鐘偏差", () => {
  const past = "2025-01-01T12:00:00.000Z";
  const skew = new Date(Date.now() + 600000).toISOString();
  assert.equal(timestamp(past), past);
  assert.equal(timestamp(skew), skew);
});
