import { describe, expect, it } from "vitest";

// @ts-expect-error — JS ESM module without types
import { probeRelayStatus } from "../scripts/production-health.mjs";

const noSleep = async () => {};
const respond = (status: number) => async () => new Response(null, { status });
const fail = async () => {
  throw new TypeError("fetch failed");
};

describe("probeRelayStatus", () => {
  it("returns 401 without retrying when the relay rejects the keyless request", async () => {
    let calls = 0;
    const status = await probeRelayStatus({ fetchImpl: async () => (calls++, new Response(null, { status: 401 })), sleepImpl: noSleep });
    expect(status).toBe(401);
    expect(calls).toBe(1);
  });

  it("retries once after a connection failure and reports the second result", async () => {
    const results = [fail, respond(401)];
    let calls = 0;
    const status = await probeRelayStatus({ fetchImpl: () => results[calls++](), sleepImpl: noSleep });
    expect(status).toBe(401);
    expect(calls).toBe(2);
  });

  it("reports 0 when both attempts fail to connect", async () => {
    let calls = 0;
    const status = await probeRelayStatus({ fetchImpl: () => (calls++, fail()), sleepImpl: noSleep });
    expect(status).toBe(0);
    expect(calls).toBe(2);
  });

  it("does not retry away a real non-401 answer such as 200 (relay open without a key)", async () => {
    let calls = 0;
    const status = await probeRelayStatus({ fetchImpl: async () => (calls++, new Response(null, { status: 200 })), sleepImpl: noSleep });
    expect(status).toBe(200);
    expect(calls).toBe(1);
  });

  it("waits the retry delay between attempts", async () => {
    const waits: number[] = [];
    const results = [fail, respond(401)];
    let calls = 0;
    await probeRelayStatus({ fetchImpl: () => results[calls++](), sleepImpl: async (ms: number) => void waits.push(ms) });
    expect(waits).toEqual([10_000]);
  });

  it("ignores a response body that errors while being discarded", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => void unhandled.push(e);
    process.on("unhandledRejection", onUnhandled);
    try {
      const errored = new ReadableStream({ start: (c) => c.error(new Error("boom")) });
      const status = await probeRelayStatus({ fetchImpl: async () => new Response(errored, { status: 401 }), sleepImpl: noSleep });
      await new Promise((r) => setTimeout(r, 20));
      expect(status).toBe(401);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
