import { describe, expect, it, vi } from "vitest";
import worker from "../static/_worker.js";

const FEED_PATH = "/data/govintel-discovery.json";
const FEED_ORIGIN = "https://reese-max.github.io";

const compressed = new Uint8Array([1, 2, 3, 4]);
function setup(brStatus = 200) {
  const fetch = vi.fn(async (request: Request) => request.url.includes(".json.br")
    ? (brStatus === 200
      ? new Response(compressed, { status: 200, headers: { "Content-Type": "application/octet-stream", ETag: '"br-etag"' } })
      : new Response(brStatus === 304 ? null : "missing", { status: brStatus, headers: { ETag: '"br-etag"' } }))
    : new Response("plain", { status: 200, headers: { "Content-Type": "application/json" } }));
  return { env: { ASSETS: { fetch } }, fetch };
}
const get = (headers: Record<string, string>, path = FEED_PATH) =>
  new Request(`https://site.test${path}`, { headers });

describe("/data/govintel-discovery.json 跨來源讀取", () => {
  it("回傳 .br 版本時帶 Access-Control-Allow-Origin", async () => {
    const { env } = setup();
    const response = await worker.fetch(get({ "Accept-Encoding": "gzip, br" }), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-encoding")).toBe("br");
    expect(response.headers.get("access-control-allow-origin")).toBe(FEED_ORIGIN);
  });

  it("瀏覽器不接受 br 時原檔回應也帶 CORS 標頭", async () => {
    const { env } = setup();
    const response = await worker.fetch(get({ "Accept-Encoding": "gzip" }), env);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("plain");
    expect(response.headers.get("access-control-allow-origin")).toBe(FEED_ORIGIN);
  });

  it("沒有 .br 版本回退原檔時仍帶 CORS 標頭", async () => {
    const { env } = setup(404);
    const response = await worker.fetch(get({ "Accept-Encoding": "gzip, br" }), env);
    expect(await response.text()).toBe("plain");
    expect(response.headers.get("access-control-allow-origin")).toBe(FEED_ORIGIN);
  });

  it("條件請求命中回 304 時也帶 CORS 標頭", async () => {
    const { env } = setup(304);
    const response = await worker.fetch(get({ "Accept-Encoding": "br", "If-None-Match": '"br-etag"' }), env);
    expect(response.status).toBe(304);
    expect(response.body).toBeNull();
    expect(response.headers.get("access-control-allow-origin")).toBe(FEED_ORIGIN);
  });

  it("其他 /data/*.json 不帶 CORS 標頭", async () => {
    const { env } = setup();
    for (const headers of [{ "Accept-Encoding": "gzip, br" }, { "Accept-Encoding": "gzip" }]) {
      const response = await worker.fetch(get(headers, "/data/domestic.json"), env);
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
    }
  });

  it("feed 的 CORS 標頭不是 *", async () => {
    const { env } = setup();
    const response = await worker.fetch(get({ "Accept-Encoding": "gzip, br" }), env);
    expect(response.headers.get("access-control-allow-origin")).not.toBe("*");
  });
});
