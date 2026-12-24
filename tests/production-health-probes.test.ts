import { describe, expect, it } from "vitest";

// @ts-expect-error — JS ESM module without types
import { fetchErrorCode, probeRelay, probeSearch } from "../scripts/production-health.mjs";

const reject = (error: unknown) => async () => {
  throw error;
};
const fetchFailed = (cause: unknown) => new TypeError("fetch failed", { cause });

describe("fetchErrorCode", () => {
  it.each([
    ["連線逾時", fetchFailed({ code: "UND_ERR_CONNECT_TIMEOUT" }), "UND_ERR_CONNECT_TIMEOUT"],
    ["DNS", fetchFailed({ code: "ENOTFOUND" }), "ENOTFOUND"],
    ["TLS", fetchFailed({ code: "CERT_HAS_EXPIRED" }), "CERT_HAS_EXPIRED"],
    ["拒絕連線", fetchFailed({ code: "ECONNREFUSED" }), "ECONNREFUSED"],
    ["多個位址都失敗", fetchFailed(new AggregateError([Object.assign(new Error("x"), { code: "ENETUNREACH" })])), "ENETUNREACH"],
    ["AbortSignal.timeout", new DOMException("timed out", "TimeoutError"), "timeout"],
    ["沒有代碼", new TypeError("fetch failed for https://example.test/?key=secret"), "TypeError"],
  ])("%s", (_label, error, code) => {
    expect(fetchErrorCode(error)).toBe(code);
  });
});

describe("probeRelay", () => {
  it.each([401, 200])("照實回報狀態 %i", async (status) => {
    expect(await probeRelay({ fetchImpl: async () => new Response(null, { status }) })).toEqual({ status });
  });

  it("連線失敗回 0 並帶錯誤代碼，不重試", async () => {
    let calls = 0;
    const result = await probeRelay({ fetchImpl: () => (calls++, reject(fetchFailed({ code: "ECONNRESET" }))()) });
    expect(result).toEqual({ status: 0, error: "ECONNRESET" });
    expect(calls).toBe(1);
  });

  it("ignores a response body that errors while being discarded", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => void unhandled.push(e);
    process.on("unhandledRejection", onUnhandled);
    try {
      const errored = new ReadableStream({ start: (c) => c.error(new Error("boom")) });
      const result = await probeRelay({ fetchImpl: async () => new Response(errored, { status: 401 }) });
      await new Promise((r) => setTimeout(r, 20));
      expect(result).toEqual({ status: 401 });
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});

describe("probeSearch", () => {
  const answer = (body: unknown, status = 200) => async () => Response.json(body, { status });

  it.each([
    ["成功", answer({ upstream: "ok" }), "ok"],
    ["Worker 回報的上游原因", answer({ upstream: "error", upstreamDetail: "HTTP 502" }), "error:HTTP 502"],
    ["沒有原因", answer({ upstream: "error" }), "error:unknown"],
    ["網址不印出", answer({ upstream: "error", upstreamDetail: "bad https://relay.test/gnews?key=secret here" }), "error:bad [url] here"],
    ["Worker 本身出錯", answer({}, 503), "error:site HTTP 503"],
    ["連不到 Worker", reject(fetchFailed({ code: "EAI_AGAIN" })), "error:site EAI_AGAIN"],
  ])("%s", async (_label, fetchImpl, expected) => {
    expect(await probeSearch("詐騙", { fetchImpl })).toBe(expected);
  });
});
