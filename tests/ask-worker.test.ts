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

function sseResponse(wire: string) {
  const bytes = new TextEncoder().encode(wire);
  return new Response(new ReadableStream({ start(controller) { for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7)); controller.close(); } }));
}
function sseData(choice: unknown) { return "data: " + JSON.stringify({ choices: [choice] }) + "\n\n"; }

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

  it("拒絕超過 48 KiB 的原始 body", async () => {
    const response = await worker.fetch(new Request("https://site.test/api/ask", { method: "POST", body: `{"padding":"${"x".repeat(49 * 1024)}"}` }), env);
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
    expect(systemPrompt).toContain("英文標題或摘要也用繁體中文轉述");
  });

  it("事件附來源名稱，並要求優先引用官方資料", async () => {
    const official = [{ ...events[0], source: "中央氣象署（官方）" }];
    expect((await worker.fetch(request({ question: "最近有地震嗎？", events: official }), env)).status).toBe(200);
    const body = JSON.parse(String((upstream.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.messages.at(-1).content).toContain("｜來源：中央氣象署（官方）");
    expect(body.messages[0].content).toContain("只有單一媒體且無官方來源時要提醒尚待證實");
    expect(body.messages[0].content).toContain("有的話優先引用，並寫出機關名稱");
    expect((await worker.fetch(request({ question: "q", events: [{ ...events[0], source: "x".repeat(81) }] }), env)).status).toBe(400);
  });

  it("事件附報導概況，供回答後續發展與可信度", async () => {
    const withReports = [{ ...events[0], reports: "3 則報導、2 家媒體，含官方；12/2～12/4；最新：男子遭羈押（12/4）" }];
    expect((await worker.fetch(request({ question: "後來怎麼了？", events: withReports }), env)).status).toBe(200);
    const body = JSON.parse(String((upstream.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.messages.at(-1).content).toContain("｜報導概況：3 則報導、2 家媒體，含官方；12/2～12/4；最新：男子遭羈押（12/4）");
    // 實測模型會把多則事件的媒體數相加（說 10 家，實際最相關的事件是 3 家）
    expect(body.messages[0].content).toContain("不要把多則事件的媒體數相加");
    expect((await worker.fetch(request({ question: "q", events: [{ ...events[0], reports: "x".repeat(161) }] }), env)).status).toBe(400);
  });

  it("把站內統計放進問題，並要求數量只能用統計數字", async () => {
    const stats = { incidents: 12, reports: 30, days: 7, region: "臺中市", terms: ["詐騙"], byRegion: [{ name: "臺中市", count: 12 }, { name: "全國", count: 3 }], byDay: [{ day: "2026-12-02", count: 5, total: 1961 }] };
    expect((await worker.fetch(request({ question: "台中這週詐騙幾件？", events, stats }), env)).status).toBe(200);
    const body = JSON.parse(String((upstream.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    const user = body.messages.at(-1).content;
    expect(user).toContain("符合事件 12 起（報導 30 則）");
    expect(user).toContain("每日統計期間：12/2～12/2");
    expect(body.messages[0].content).toContain("推算日期");
    expect(user).toContain("關鍵詞：詐騙；地區：臺中市；近 7 天");
    expect(user).toContain("地區分布（起）：臺中市 12、全國（未標縣市，不是縣市） 3");
    expect(user).toContain("12/2 5 則（0.3%）");
    expect(body.messages[0].content).toContain("只能用「站內統計」的數字");
    expect(body.messages[0].content).toContain("不是官方案件統計");
    expect(user).toContain("注意：站內新聞只保留 12/2 起的 1 天，不足所問的 7 天；更早的只有零星官方公告");
    upstream.mockClear();
    const week = { ...stats, byDay: ["01", "02", "03", "04", "05", "06"].map(d => ({ day: `2026-12-${d}`, count: 1, total: 100 })) };
    await worker.fetch(request({ question: "這週呢？", events, stats: week }), env);
    expect(JSON.parse(String((upstream.mock.calls[0] as unknown as [string, RequestInit])[1].body)).messages.at(-1).content).not.toContain("注意：");
  });

  it.each([
    [{ incidents: -1, reports: 0, days: null, region: null, terms: [], byRegion: [], byDay: [] }],
    [{ incidents: 1, reports: 1, days: 7, region: null, terms: [], byRegion: [], byDay: [{ day: "12/02", count: 1, total: 1 }] }],
    ["12 起"],
  ])("統計格式不符時照常回答，只是不給 AI 統計", async (stats) => {
    expect((await worker.fetch(request({ question: "幾件？", events, stats }), env)).status).toBe(200);
    const body = JSON.parse(String((upstream.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.messages.at(-1).content).not.toContain("站內統計");
    expect(body.messages[0].content).not.toContain("站內統計");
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
  it("validates bounded conversation history and accepts answer newlines", async () => {
    for (const history of [[{ question: "q", answer: "a" }, { question: "q", answer: "a" }, { question: "q", answer: "a" }, { question: "q", answer: "a" }], [{ question: "q", answer: "x".repeat(801) }], [{ question: "q\u0001", answer: "a" }]]) {
      const response = await worker.fetch(request({ question: "q", events, history }), env);
      expect(response.status).toBe(400);
    }
    const response = await worker.fetch(request({ question: "q", events, history: [{ question: "q", answer: "line 1\nline 2" }] }), env);
    expect(response.status).toBe(200);
  });

  it("places sanitized history before the current question", async () => {
    await worker.fetch(request({ question: "follow up", events, history: [{ question: "first", answer: "old [3] citation" }] }), env);
    const [, options] = upstream.mock.calls[0] as unknown as [string, RequestInit];
    const messages = JSON.parse(String(options.body)).messages;
    expect(messages.slice(1)).toEqual([{ role: "user", content: "first" }, { role: "assistant", content: "old  citation" }, expect.objectContaining({ role: "user" })]);
    expect(messages[0].content).toContain("\u5148\u524d\u7684\u5c0d\u8a71\u53ea\u7528\u4f86\u7406\u89e3\u8ffd\u554f");
  });

  it("streams visible deltas, filters split think tags, and reports valid citations", async () => {
    const wire = sseData({ delta: { content: "Visible <th" } }) + sseData({ delta: { content: "ink>secret</thi" } }) + sseData({ delta: { content: "nk> answer [1] [9]" } }) + "data: [DONE]\n\n";
    upstream.mockResolvedValueOnce(sseResponse(wire));
    const response = await worker.fetch(request({ question: "q", events, stream: true }), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/x-ndjson");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const lines = (await response.text()).trim().split("\n").map(line => JSON.parse(line));
    expect(lines.filter(line => line.type === "delta").map(line => line.text).join("")).toBe("Visible  answer [1] [9]");
    expect(lines.at(-1)).toEqual({ type: "done", citations: [1] });
    const [, options] = upstream.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(options.body)).stream).toBe(true);
  });

  it("uses message content if the stream sends no deltas", async () => {
    upstream.mockResolvedValueOnce(sseResponse(sseData({ message: { content: "whole [1]" } }) + "data: [DONE]\n\n"));
    const response = await worker.fetch(request({ question: "q", events, stream: true }), env);
    const lines = (await response.text()).trim().split("\n").map(line => JSON.parse(line));
    expect(lines).toEqual([{ type: "delta", text: "whole [1]" }, { type: "done", citations: [1] }]);
  });

  it.each(["length", "unfinished", "empty"])("returns a safe stream error for %s content", async kind => {
    const wire = kind === "length" ? sseData({ delta: { content: "partial" }, finish_reason: "length" }) : kind === "unfinished" ? sseData({ delta: { content: "<think>secret" } }) : sseData({ delta: { content: "<think>secret</think>" } });
    upstream.mockResolvedValueOnce(sseResponse(wire));
    const response = await worker.fetch(request({ question: "q", events, stream: true }), env);
    const output = await response.text();
    expect(output).toContain('"type":"error"');
    expect(output).not.toContain("secret");
  });


  it("keeps upstream failures and rate limits as JSON for stream requests", async () => {
    upstream.mockResolvedValueOnce(new Response("provider private body", { status: 500 }));
    const failed = await worker.fetch(request({ question: "q", events, stream: true }), env);
    expect(failed.status).toBe(502);
    expect(failed.headers.get("content-type")).toContain("application/json");
    expect(await failed.text()).not.toContain("provider private body");
    let limited!: Response;
    for (let i = 0; i < 6; i++) limited = await worker.fetch(request({ question: "q", events, stream: true }, "POST", "203.0.113.61"), env);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("content-type")).toContain("application/json");
  });

  it("returns a JSON timeout before stream headers", async () => {
    const realSetTimeout = globalThis.setTimeout;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    upstream.mockImplementationOnce((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(new DOMException("provider private", "AbortError")));
    }));
    const pending = worker.fetch(request({ question: "q", events, stream: true }), env);
    while (!upstream.mock.calls.length) await new Promise(resolve => realSetTimeout(resolve, 0));
    await vi.advanceTimersByTimeAsync(25_000);
    const response = await pending;
    expect(response.status).toBe(502);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toMatchObject({ detail: "timeout" });
  });


  it("ends an upstream read after the 60 second stream limit", async () => {
    const realSetTimeout = globalThis.setTimeout;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    upstream.mockImplementationOnce((_url, options) => Promise.resolve(new Response(new ReadableStream({ start(controller) { options.signal.addEventListener("abort", () => controller.error(new DOMException("timeout", "AbortError"))); } }))));
    const pending = worker.fetch(request({ question: "q", events, stream: true }), env);
    while (!upstream.mock.calls.length) await new Promise(resolve => realSetTimeout(resolve, 0));
    const response = await pending, text = response.text();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await text).toContain('"type":"error"');
  });


});

describe("/api/ask-plan", () => {
  const planRequest = (body: unknown, ip?: string) => new Request("https://site.test/api/ask-plan", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(ip ? { "CF-Connecting-IP": ip } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const planReply = (content: string) => upstream.mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content } }] })));

  it("把問題轉成檢索條件，並清掉不合格欄位", async () => {
    planReply('<think>x</think>```json\n{"keywords":["詐騙","詐團","詐騙","","x".repeat(30)],"region":"新北市","place":"板橋","days":7,"highRisk":false}\n```'.replace('"x".repeat(30)', `"${"x".repeat(30)}"`));
    const response = await worker.fetch(planRequest({ question: "台北最近有沒有詐騙案件", history: [{ question: "前一題", answer: "前一題的回答" }] }), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ keywords: ["詐騙", "詐團"], region: "新北市", place: "板橋", days: 7, highRisk: false });
    const body = JSON.parse(upstream.mock.calls[0]![1].body);
    expect(body.messages.at(-1).content).toContain("前一題");
    expect(body.messages.at(-1).content).toContain("台北最近有沒有詐騙案件");
    expect(body.stream).toBe(false);
  });

  it("天數超出範圍、地區過長或型別不對時改成 null", async () => {
    planReply('{"keywords":"詐騙","region":"' + "很長的地區名稱".repeat(3) + '","place":"很長很長的地標名稱啊","days":365,"highRisk":"yes"}');
    const response = await worker.fetch(planRequest({ question: "問題" }), env);
    expect(await response.json()).toEqual({ keywords: [], region: null, place: null, days: null, highRisk: false });
  });

  it.each(["台灣", "臺灣", "新北市", "全國"])("place 是「%s」這種非鄉鎮區名稱時改成 null", async (place) => {
    planReply(`{"keywords":["共機"],"region":null,"place":"${place}","days":7,"highRisk":false}`);
    const response = await worker.fetch(planRequest({ question: `問題${place}` }), env);
    expect((await response.json()).place).toBeNull();
  });

  it.each(["竹北市", "斗六市", "頭份"])("縣轄市與鄉鎮（%s）保留", async (place) => {
    planReply(`{"keywords":[],"region":"新竹縣","place":"${place}","days":null,"highRisk":false}`);
    const response = await worker.fetch(planRequest({ question: `問題${place}` }), env);
    expect((await response.json()).place).toBe(place);
  });

  it("上游回非 JSON 時回 502", async () => {
    planReply("我不知道");
    const response = await worker.fetch(planRequest({ question: "問題" }), env);
    expect(response.status).toBe(502);
  });

  it("拒絕不合格的問題，且不呼叫上游、不計次", async () => {
    const response = await worker.fetch(planRequest({ question: "x".repeat(201) }), env);
    expect(response.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
    expect(db.calls).toHaveLength(0);
  });

  it("另用一組計次，不佔用回答的次數", async () => {
    planReply('{"keywords":["詐騙"],"region":null,"days":null,"highRisk":false}');
    await worker.fetch(planRequest({ question: "問題" }, "203.0.113.9"), env);
    const buckets = [...db.rows.keys()];
    expect(buckets.length).toBeGreaterThan(0);
    expect(buckets.every((bucket) => bucket.startsWith("plan:"))).toBe(true);
  });

  it("同一題重問用同一組條件，不再呼叫模型也不計次；追問不快取", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("caches", { default: {
      match: async (key: string) => (store.has(key) ? new Response(store.get(key)) : undefined),
      put: async (key: string, response: Response) => { store.set(key, await response.text()); },
    } });
    planReply('{"keywords":["火災","火警"],"region":"新北市","days":7,"highRisk":false}');
    const first = await (await worker.fetch(planRequest({ question: "新北最近有幾起火災？" }), env)).json();
    const again = await worker.fetch(planRequest({ question: " 新北最近有幾起火災 " }), env);
    expect(await again.json()).toEqual(first);
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(db.calls.filter(call => call.method === "first")).toHaveLength(2); // 只有第一次計 ip 與 day 兩個 bucket
    planReply('{"keywords":["火警"],"region":"新北市","days":7,"highRisk":false}');
    await worker.fetch(planRequest({ question: "新北最近有幾起火災？", history: [{ question: "前一題", answer: "回答" }] }), env);
    expect(upstream).toHaveBeenCalledTimes(2);
    expect(store.size).toBe(1);
  });
});
