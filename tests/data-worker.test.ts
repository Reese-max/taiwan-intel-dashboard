import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import worker from "../static/_worker.js";

const compressed = new Uint8Array([1, 2, 3, 4]);
function setup(brStatus = 200) {
  const fetch = vi.fn(async (request: Request) => request.url.includes(".json.br")
    ? (brStatus === 200
      ? new Response(compressed, { status: 200, headers: { "Content-Type": "application/octet-stream", ETag: '"br-etag"', "X-Content-Type-Options": "nosniff" } })
      : new Response(brStatus === 304 ? null : "missing", { status: brStatus, headers: { ETag: '"br-etag"' } }))
    : new Response("plain", { status: 200, headers: { "Content-Type": "application/json" } }));
  return { env: { ASSETS: { fetch } }, fetch };
}
const get = (headers: Record<string, string> = { "Accept-Encoding": "gzip, deflate, br" }, path = "/data/domestic.json?v=abc") =>
  new Request(`https://site.test${path}`, { headers });

describe("/data/*.json 預先壓縮版本", () => {
  it("瀏覽器支援 br 時回傳 .br 原始位元組，並標明編碼、型別與快取", async () => {
    const { env, fetch } = setup();
    const response = await worker.fetch(get(), env);
    expect(new URL(fetch.mock.calls[0]![0].url).pathname).toBe("/data/domestic.json.br");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-encoding")).toBe("br");
    expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(response.headers.get("vary")).toContain("Accept-Encoding");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(compressed);
  });

  it("快取標頭和 _headers 的 /data/*.json 規則一致", async () => {
    const { env } = setup();
    const cache = (await worker.fetch(get(), env)).headers.get("cache-control")!;
    expect(readFileSync("scripts/build-static.mjs", "utf8")).toContain(`/data/*.json
  Cache-Control: ${cache}
`);
  });

  it.each([
    ["不支援 br", get({ "Accept-Encoding": "gzip" })],
    ["明確拒絕 br（q=0）", get({ "Accept-Encoding": "gzip, br;q=0" })],
    ["明確拒絕 br（q=0.000）", get({ "Accept-Encoding": "BR; Q=0.000, gzip" })],
    ["Range 請求", get({ "Accept-Encoding": "br", Range: "bytes=0-10" })],
    ["非 GET", new Request("https://site.test/data/domestic.json", { method: "POST", headers: { "Accept-Encoding": "br" }, body: "x" })],
    ["不是 .json", get(undefined, "/data/domestic.json.br")],
  ])("%s 時直接交給靜態檔處理", async (_label, request) => {
    const { env, fetch } = setup();
    const response = await worker.fetch(request, env);
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]![0]).toBe(request);
    expect(response.headers.get("content-encoding")).toBeNull();
  });

  it("br 的 q 值大於 0 時照常回傳 .br", async () => {
    const { env } = setup();
    expect((await worker.fetch(get({ "Accept-Encoding": "gzip;q=1.0, br;q=0.5" }), env)).headers.get("content-encoding")).toBe("br");
  });

  it("沒有 .br 版本時改回原檔", async () => {
    const { env, fetch } = setup(404);
    const response = await worker.fetch(get(), env);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await response.text()).toBe("plain");
  });

  it("條件請求命中時回 304，不帶內容", async () => {
    const { env } = setup(304);
    const response = await worker.fetch(get({ "Accept-Encoding": "br", "If-None-Match": '"br-etag"' }), env);
    expect(response.status).toBe(304);
    expect(response.body).toBeNull();
    expect(response.headers.get("etag")).toBe('"br-etag"');
  });
});
