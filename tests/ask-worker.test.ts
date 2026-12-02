import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../static/_worker.js";

const events = [{ id: "event-1", title: "台南治安事件", time: "2026-12-01", place: "臺南市", category: "治安", summary: "事件摘要" }];
const request = (body: unknown, method = "POST") => new Request("https://site.test/api/ask", {
  method,
  ...(method === "POST" ? { headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
});
const env = { ASSETS: { fetch: vi.fn(async () => new Response("asset", { status: 404 })) }, LLM_API_KEY: "test-key" };
let upstream: ReturnType<typeof vi.fn>;

beforeEach(() => {
  upstream = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "<think>隱藏內容</think>台南有一則治安事件。[1] [1] [2]" } }] })));
  vi.stubGlobal("fetch", upstream);
  env.ASSETS.fetch.mockClear();
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("/api/ask", () => {
  it("只接受 POST，其他方法回 405 與 Allow: POST", async () => {
    const response = await worker.fetch(request(undefined, "GET"), env);
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it.each([
    [{ question: "x".repeat(201), events }, "問題長度"],
    [{ question: "問題\u0000", events }, "控制字元"],
    [{ question: "問題", events: [] }, "沒有事件"],
    [{ question: "問題", events: Array.from({ length: 21 }, (_, id) => ({ id: String(id), title: "事件" })) }, "事件過多"],
    [{ question: "問題", events: [{ id: "x", title: "x".repeat(201) }] }, "標題過長"],
    [{ question: "問題", events: [{ id: "x".repeat(121), title: "事件" }] }, "識別碼過長"],
    [{ question: "問題", events: [{ id: "x", title: "事件", summary: "x".repeat(301) }] }, "摘要過長"],
    ["not-json", "非 JSON"],
  ])("拒絕不合格輸入：%s", async (body) => {
    const response = await worker.fetch(request(body), env);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toEqual(expect.any(String));
    expect(upstream).not.toHaveBeenCalled();
  });

  it("拒絕超過 32 KiB 的原始 body", async () => {
    const response = await worker.fetch(new Request("https://site.test/api/ask", { method: "POST", body: `{"padding":"${"x".repeat(33 * 1024)}"}` }), env);
    expect(response.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("未設定 key 回 503，且不呼叫上游", async () => {
    const response = await worker.fetch(request({ question: "問題", events }), { ...env, LLM_API_KEY: undefined });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "問答功能尚未設定" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(upstream).not.toHaveBeenCalled();
  });

  it("送出相容請求、剝除 think、限制並排序引用編號", async () => {
    const response = await worker.fetch(request({ question: "  台南近期治安？  ", events }), { ...env, LLM_BASE_URL: "https://api.minimax.io/v1/", LLM_MODEL: "MiniMax-M3" });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ answer: "台南有一則治安事件。[1] [1] ", citations: [1] });
    const [url, options] = upstream.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.minimax.io/v1/chat/completions");
    expect(new Headers(options.headers).get("authorization")).toBe("Bearer test-key");
    expect(options.redirect).toBe("manual");
    expect(JSON.parse(String(options.body))).toMatchObject({ model: "MiniMax-M3", max_tokens: 800, temperature: 0.2, stream: false, thinking: { type: "disabled" } });
  });

  it.each([
    [() => new Response("provider secret body", { status: 500 }), "500"],
    [() => new Response(null, { status: 302, headers: { location: "https://elsewhere.test/secret" } }), "302"],
    [() => new Response(JSON.stringify({ choices: [{ message: { content: "<think>unfinished" } }] })), undefined],
  ])("上游錯誤不洩漏內容", async (failure, detail) => {
    upstream.mockImplementationOnce(failure as never);
    const response = await worker.fetch(request({ question: "問題", events }), env);
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(body).toMatchObject({ error: "AI 暫時無法回答", ...(detail ? { detail } : {}) });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("逾時只回傳 timeout，不洩漏上游內容", async () => {
    vi.useFakeTimers();
    upstream.mockImplementationOnce((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(new DOMException("provider secret", "AbortError")));
    }));
    const pending = worker.fetch(request({ question: "問題", events }), env);
    await vi.advanceTimersByTimeAsync(25_000);
    const response = await pending;
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "AI 暫時無法回答", detail: "timeout" });
  });

  it("不影響既有 GET /api/search", async () => {
    upstream.mockResolvedValueOnce(new Response("<rss><channel></channel></rss>"));
    const response = await worker.fetch(new Request("https://site.test/api/search?q=%E9%9B%BB%E4%BF%A1&days=7"), env);
    expect(response.status).toBe(200);
    expect((await response.json()).upstream).toBe("ok");
  });
});
