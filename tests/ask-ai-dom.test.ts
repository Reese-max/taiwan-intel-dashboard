// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAskAi } from "../src/components/AskAi";
import type { IntelEvent } from "../src/types/event";

const event: IntelEvent = {
  id: "e1", title: "臺南治安事件", summary: "摘要", timestamp: "2026-12-01T00:00:00Z", category: "治安", region: "臺南市",
  scope: "domestic", riskLevel: "low", source: { name: "測試來源", type: "manual", fetchedAt: "2026-12-01T00:00:00Z" },
};
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
function mount(retrieve = vi.fn(() => ({ events: [event], fallback: false }))) {
  const trigger = document.createElement("button"); trigger.textContent = "開啟"; document.body.append(trigger);
  const container = document.createElement("section"); document.body.append(container);
  const focus = vi.fn();
  const panel = createAskAi(container, focus, retrieve, () => false);
  return { trigger, container, focus, panel, retrieve };
}
function ok(answer = "回答 [1]") { return new Response(JSON.stringify({ answer })); }
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ""; });

describe("問 AI 面板", () => {
  it("開啟聚焦輸入框；Esc 關閉並還原焦點", async () => {
    const { trigger, container, panel } = mount();
    panel.open(trigger);
    await tick();
    expect(document.activeElement).toBe(container.querySelector("textarea"));
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(container.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it("建議題直接送出；問答按序累積並最多保留 10 題，可清除", async () => {
    const fetcher = vi.fn(async () => ok()); vi.stubGlobal("fetch", fetcher);
    const { trigger, container, panel } = mount(); panel.open(trigger);
    container.querySelector<HTMLButtonElement>("[data-suggestion]")!.click(); await vi.waitFor(() => { expect(fetcher).toHaveBeenCalledTimes(1); expect(container.querySelector<HTMLButtonElement>('.ask-composer button[type="submit"]')?.disabled).toBe(false); });
    for (let i = 0; i < 10; i++) { const input = container.querySelector<HTMLTextAreaElement>("textarea")!; input.value = `題目${i}`; input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await vi.waitFor(() => { expect(fetcher).toHaveBeenCalledTimes(i + 2); expect(container.querySelector<HTMLButtonElement>('.ask-composer button[type="submit"]')?.disabled).toBe(false); }); }
    expect(container.querySelectorAll(".ask-turn")).toHaveLength(10);
    expect(container.textContent).not.toContain("今天有哪些高風險事件？");
    container.querySelector<HTMLButtonElement>("[data-clear]")!.click();
    expect(container.querySelectorAll(".ask-turn")).toHaveLength(0);
  });

  it("Enter 送出、Shift+Enter 與輸入法組字 Enter 不送出，空白不送出", async () => {
    const fetcher = vi.fn(async () => ok()); vi.stubGlobal("fetch", fetcher);
    const { trigger, container, panel } = mount(); panel.open(trigger);
    const input = container.querySelector<HTMLTextAreaElement>("textarea")!;
    input.value = "   "; input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    input.value = "shift"; input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }));
    const composing = new KeyboardEvent("keydown", { key: "Enter", bubbles: true }); Object.defineProperty(composing, "keyCode", { value: 229 }); input.dispatchEvent(composing);
    expect(fetcher).not.toHaveBeenCalled();
    input.value = "送出"; input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  });

  it("請求中停用建議與重複送出，fallback 會顯示實際列表筆數", async () => {
    let resolve!: (response: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>(done => { resolve = done; })); vi.stubGlobal("fetch", fetcher);
    const { trigger, container, panel } = mount(vi.fn(() => ({ events: [event], fallback: true }))); panel.open(trigger);
    const suggestion = container.querySelector<HTMLButtonElement>("[data-suggestion]")!; suggestion.click();
    // 已有問答時建議題收起；送出中只剩送出鈕可按，必須停用。
    expect(container.querySelector("[data-suggestion]")).toBeNull();
    expect(container.querySelector<HTMLButtonElement>('.ask-composer button[type="submit"]')?.disabled).toBe(true);
    expect(container.textContent).toContain("找不到直接相符的事件，改依目前列表前 1 則回答");
    container.querySelector<HTMLTextAreaElement>("textarea")!.value = "第二題";
    container.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(fetcher).toHaveBeenCalledTimes(1);
    resolve(ok()); await tick(); await tick();
  });

  it("來源先顯示三張，展開更多；worker error（含 429）可重試相同 body", async () => {
    const events = Array.from({ length: 5 }, (_, i) => ({ ...event, id: `e${i + 1}`, title: `事件${i + 1}` }));
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: "太頻繁，429" }), { status: 429 })).mockResolvedValueOnce(ok("[1] [2] [3] [4] [5]"));
    vi.stubGlobal("fetch", fetcher);
    const { trigger, container, panel } = mount(vi.fn(() => ({ events, fallback: false }))); panel.open(trigger);
    container.querySelector<HTMLTextAreaElement>("textarea")!.value = "問題";
    container.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(container.textContent).toContain("太頻繁，429"));
    expect(container.querySelector("[data-retry]")).not.toBeNull();
    container.querySelector<HTMLButtonElement>("[data-retry]")!.click();
    await vi.waitFor(() => expect(container.querySelectorAll(".ask-source-card")).toHaveLength(3));
    expect(container.textContent).toContain("顯示其他 2 則來源");
    container.querySelector<HTMLButtonElement>("[data-expand]")!.click();
    expect(container.querySelectorAll(".ask-source-card")).toHaveLength(5);
    expect(fetcher.mock.calls[0]?.[0]).toBe(fetcher.mock.calls[1]?.[0]);
    expect(fetcher.mock.calls[0]?.[1]?.body).toBe(fetcher.mock.calls[1]?.[1]?.body);
  });

  it("無事件不呼叫 fetch，引用呼叫 focus callback", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const { trigger, container, focus, panel } = mount(vi.fn(() => ({ events: [], fallback: false }))); panel.open(trigger);
    container.querySelector<HTMLTextAreaElement>("textarea")!.value = "空集合";
    container.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(container.textContent).toContain("站內沒有可供回答的事件"); expect(fetcher).not.toHaveBeenCalled();

    const next = mount(); vi.stubGlobal("fetch", vi.fn(async () => ok())); next.panel.open(next.trigger);
    next.container.querySelector<HTMLTextAreaElement>("textarea")!.value = "有事件";
    next.container.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(next.container.querySelector("button[data-rel]")).not.toBeNull());
    next.container.querySelector<HTMLButtonElement>('button[data-rel="e1"]')!.click(); expect(next.focus).toHaveBeenCalledWith("e1");
  });
});
