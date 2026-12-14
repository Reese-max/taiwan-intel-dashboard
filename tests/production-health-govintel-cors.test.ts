import { describe, expect, it, vi } from "vitest";

// @ts-expect-error — JS ESM module without types
import { GOVINTEL_CORS_ORIGIN, GOVINTEL_FEED_PATH, SITE, evaluateGovintelCors, fetchGovintelCorsOrigin } from "../scripts/production-health.mjs";

describe("警政新聞 feed CORS 巡檢", () => {
  it("只放行 reese-max.github.io", () => {
    expect(GOVINTEL_CORS_ORIGIN).toBe("https://reese-max.github.io");
    expect(evaluateGovintelCors("https://reese-max.github.io")).toEqual([]);
  });

  it("沒帶 Access-Control-Allow-Origin 算失敗", () => {
    for (const allowOrigin of [null, undefined, ""]) {
      const failures = evaluateGovintelCors(allowOrigin);
      expect(failures).toHaveLength(1);
      expect(failures[0]).toContain("未帶 Access-Control-Allow-Origin");
    }
  });

  it("萬用字元 * 不算放行，必須回指定 origin", () => {
    const failures = evaluateGovintelCors("*");
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("*");
    expect(failures[0]).toContain("https://reese-max.github.io");
  });

  it("其他 origin 算失敗並帶出實際值", () => {
    const failures = evaluateGovintelCors("https://evil.example");
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("https://evil.example");
  });

  it("帶 Origin 探測 feed，讀出 Access-Control-Allow-Origin", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response("{}", { status: 200, headers: { "Access-Control-Allow-Origin": "https://reese-max.github.io" } }));
    await expect(fetchGovintelCorsOrigin(fetchImpl)).resolves.toBe("https://reese-max.github.io");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, options] = fetchImpl.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url).toBe(`${SITE}${GOVINTEL_FEED_PATH}`);
    expect(options.headers.Origin).toBe("https://reese-max.github.io");
  });

  it("回 200 但沒有 CORS 標頭回 null", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    await expect(fetchGovintelCorsOrigin(fetchImpl)).resolves.toBeNull();
  });

  it("非 ok 回應即使帶標頭也回 null", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response("x", { status: 500, headers: { "Access-Control-Allow-Origin": "https://reese-max.github.io" } }));
    await expect(fetchGovintelCorsOrigin(fetchImpl)).resolves.toBeNull();
  });

  it("fetch 拋錯回 null，不往外丟", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("net");
    });
    await expect(fetchGovintelCorsOrigin(fetchImpl)).resolves.toBeNull();
  });
});
