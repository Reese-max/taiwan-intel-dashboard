// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAskAi } from "../src/components/AskAi";
import type { IntelEvent } from "../src/types/event";

const event: IntelEvent = {
  id: "e1", title: "台南詐騙案", summary: "", timestamp: "2026-12-01T00:00:00Z", category: "治安", region: "台南市",
  scope: "domestic", riskLevel: "low", source: { name: "測試", type: "manual", fetchedAt: "2026-12-01T00:00:00Z" },
};
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ""; });

describe("問 AI 元件", () => {
  it("同一查詢的重新整理不會中斷進行中的回答", async () => {
    let resolve!: (r: Response) => void;
    const fetcher = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((ok, fail) => {
      resolve = ok;
      init.signal?.addEventListener("abort", () => fail(new DOMException("aborted", "AbortError")));
    }));
    vi.stubGlobal("fetch", fetcher);
    const container = document.createElement("section");
    document.body.append(container);
    const update = createAskAi(container, vi.fn());
    update("台南詐騙", [event]);
    container.querySelector<HTMLButtonElement>("button[data-ask]")!.click();
    expect(container.textContent).toContain("AI 回答產生中");
    update("台南詐騙", [event]); // 例如點引用聚焦或定時刷新
    resolve(Response.json({ answer: "台南發生詐騙案 [1]", citations: [1] }));
    await tick(); await tick();
    expect(container.textContent).toContain("台南發生詐騙案");
    expect(container.querySelector('button[data-rel="e1"]')).not.toBeNull();
  });

  it("查詢改變時丟棄舊回答並恢復按鈕", async () => {
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_ok, fail) => {
      init.signal?.addEventListener("abort", () => fail(new DOMException("aborted", "AbortError")));
    })));
    const container = document.createElement("section");
    document.body.append(container);
    const update = createAskAi(container, vi.fn());
    update("台南詐騙", [event]);
    container.querySelector<HTMLButtonElement>("button[data-ask]")!.click();
    update("高雄車禍", [event]);
    await tick();
    expect(container.textContent).not.toContain("產生中");
    expect(container.querySelector<HTMLButtonElement>("button[data-ask]")!.disabled).toBe(false);
  });
});
