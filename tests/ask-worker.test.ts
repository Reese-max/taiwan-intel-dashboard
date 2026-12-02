import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../static/_worker.js";

const events = [{ id: "event-1", title: "台南治安事件", time: "2026-12-01", place: "臺南市", category: "治安", summary: "事件摘要" }];
const request = (body: unknown, method = "POST", ip?: string) => new Request("https://site.test/api/ask", {
  method,
  ...(method === "POST" ? {
    headers: { "Content-Type": "application/json", ...(ip ? { "CF-Connecting-IP": ip } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  } : {}),
});

class MemoryD1 {
  rows = new Map<string, { count: number; expires: number }>();
  calls: { sql: string; args: unknown[]; method: "first" | "run" }[] = [];
  fail = false;

  prepare(sql: string) {
    const upperSql = sql.trim().toUpperCase();
    let args: unknown[] = [];
    return {
      bind: (...bound: unknown[]) => {
        args = bound;
        return {
          first: async () => {
            this.record(sql, args, "first");
            this.throwIfRequested();
            if (!upperSql.startsWith("INSERT INTO ASK_USAGE")) throw new Error("Unexpected first() query");
            const [bucket, expires] = args as [string, number];
            const count = (this.rows.get(bucket)?.count ?? 0) + 1;
            this.rows.set(bucket, { count, expires });
            return { count };
          },
          run: async () => {
            this.record(sql, args, "run");
            this.throwIfRequested();
            if (upperSql.startsWith("CREATE TABLE IF NOT EXISTS ASK_USAGE")) return { success: true };
            if (upperSql.startsWith("DELETE FROM ASK_USAGE")) {
              const [cutoff] = args as [number];
              for (const [bucket, row] of this.rows) {
                if (row.expires < cutoff) this.rows.delete(bucket);
              }
              return { success: true };
            }
            throw new Error("Unexpected run() query");
          },
        };
      },
    };
  }

  private record(sql: string, args: unknown[], method: "first" | "run") {
    this.calls.push({ sql, args: [...args], method });
  }

  private throwIfRequested() {
    if (this.fail) throw new Error("private D1 failure details");
  }
}

let db: MemoryD1;
let env: {
  ASSETS: { fetch: ReturnType<typeof vi.fn> };
  LLM_API_KEY?: string;
  LLM_BASE_URL?: string;
  LLM_MODEL?: string;
  ASK_DB?: MemoryD1;
  ASK_IP_LIMIT?: string;
  ASK_DAILY_LIMIT?: string;
};
let upstream: ReturnType<typeof vi.fn>;

beforeEach(() => {
  db = new MemoryD1();
  env = {
    ASSETS: { fetch: vi.fn(async () => new Response("asset", { status: 404 })) },
    LLM_API_KEY: "test-key",
    ASK_DB: db,
  };
  upstream = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "<think>隱藏內容</think>台南有一則治安事件。[1] [1] [2]" } }] })));
  vi.stubGlobal("fetch", upstream);
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("/api/ask", () => {
  it("只接受 POST，其他方法回 405 與 Allow: POST", async () => {
    const response = await worker.fetch(request(undefined, "GET"), env);
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(db.calls).toHaveLength(0);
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
    expect(db.calls).toHaveLength(0);
  });

  it("拒絕超過 32 KiB 的原始 body", async () => {
    const response = await worker.fetch(new Request("https://site.test/api/ask", { method: "POST", body: `{"padding":"${"x".repeat(33 * 1024)}"}` }), env);
    expect(response.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
    expect(db.calls).toHaveLength(0);
  });

  it("未設定 key 回 503，且不呼叫上游", async () => {
    const response = await worker.fetch(request({ question: "問題", events }), { ...env, LLM_API_KEY: undefined });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "問答功能尚未設定" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(upstream).not.toHaveBeenCalled();
    expect(db.calls).toHaveLength(0);
  });

  it("有 key 但沒有 ASK_DB 時 fail closed", async () => {
    const response = await worker.fetch(request({ question: "問題", events }), { ...env, ASK_DB: undefined });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "問答功能尚未設定" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(upstream).not.toHaveBeenCalled();
  });

  it("同一來源第六次被限流，並提供視窗重試時間", async () => {
    let response: Response | undefined;
    for (let index = 0; index < 6; index++) {
      response = await worker.fetch(request({ question: "問題", events }, "POST", "203.0.113.10"), env);
    }
    expect(response?.status).toBe(429);
    expect(await response?.json()).toEqual({ error: "提問太頻繁，請稍後再試" });
    expect(Number(response?.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(response?.headers.get("cache-control")).toBe("no-store");
    expect(upstream).toHaveBeenCalledTimes(5);
  });

  it("不同來源分開計數，且兩種上限都可覆蓋", async () => {
    env.ASK_IP_LIMIT = "1";
    env.ASK_DAILY_LIMIT = "2";
    const askFrom = (ip: string) => worker.fetch(request({ question: "問題", events }, "POST", ip), env);

    expect((await askFrom("203.0.113.11")).status).toBe(200);
    expect((await askFrom("203.0.113.11")).status).toBe(429);
    expect((await askFrom("203.0.113.12")).status).toBe(200);
    const dailyLimit = await askFrom("203.0.113.13");
    expect(dailyLimit.status).toBe(429);
    expect(await dailyLimit.json()).toEqual({ error: "今日 AI 問答次數已達上限，請明天再試" });
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it("全站每日上限會拒絕第三個不同來源", async () => {
    env.ASK_DAILY_LIMIT = "2";
    let response: Response | undefined;
    for (const ip of ["203.0.113.21", "203.0.113.22", "203.0.113.23"]) {
      response = await worker.fetch(request({ question: "問題", events }, "POST", ip), env);
    }
    expect(response?.status).toBe(429);
    expect(await response?.json()).toEqual({ error: "今日 AI 問答次數已達上限，請明天再試" });
    expect(Number(response?.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(response?.headers.get("cache-control")).toBe("no-store");
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it("單一來源超限時不再增加全站每日計數", async () => {
    env.ASK_IP_LIMIT = "1";
    await worker.fetch(request({ question: "問題", events }, "POST", "203.0.113.31"), env);
    const blocked = await worker.fetch(request({ question: "問題", events }, "POST", "203.0.113.31"), env);
    const dayUsage = [...db.rows.entries()].find(([bucket]) => bucket.startsWith("day:"));
    expect(blocked.status).toBe(429);
    expect(dayUsage?.[1].count).toBe(1);
  });

  it("只把 IP 雜湊寫入 D1 bucket 與 bind 參數", async () => {
    const ip = "198.51.100.174";
    await worker.fetch(request({ question: "問題", events }, "POST", ip), env);
    const persistedValues = [
      ...db.calls.flatMap(call => call.args.map(String)),
      ...db.rows.keys(),
    ];
    expect(persistedValues.some(value => value.includes(ip))).toBe(false);
    expect([...db.rows.keys()].some(bucket => bucket.startsWith("ip:"))).toBe(true);
  });

  it("D1 失敗時回通用 503，不洩漏錯誤且不呼叫上游", async () => {
    db.fail = true;
    const response = await worker.fetch(request({ question: "問題", events }), env);
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(body).toContain("問答功能暫時無法使用");
    expect(body).not.toContain("private D1 failure details");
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
    const body = JSON.parse(String(options.body));
    expect(body).toMatchObject({ model: "MiniMax-M3", max_tokens: 600, temperature: 0.2, stream: false, thinking: { type: "disabled" } });
    const systemPrompt = body.messages.find((message: { role: string }) => message.role === "system").content;
    expect(systemPrompt).toContain("合併");
    expect(systemPrompt).toContain("不得改變事件性質");
    expect(systemPrompt).toContain("最多 6 點");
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
    const realSetTimeout = globalThis.setTimeout;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    upstream.mockImplementationOnce((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(new DOMException("provider secret", "AbortError")));
    }));
    const pending = worker.fetch(request({ question: "問題", events }), env);
    while (!upstream.mock.calls.length) await new Promise(resolve => realSetTimeout(resolve, 0));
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
