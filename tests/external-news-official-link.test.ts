// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createExternalNews } from "../src/components/ExternalNews";

const item = (title: string) => ({ title, pubDate: new Date().toISOString(), source: "測試來源", link: "https://example.com/n1" });
const setup = () => {
  const container = document.createElement("section");
  document.body.append(container);
  return { container, update: createExternalNews(container, vi.fn()) };
};
const stubFetch = (items: Array<ReturnType<typeof item>>) =>
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ upstream: "ok", items })));

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ""; });

describe("站外即時新聞的查官方資料連結", () => {
  it("非統一入口時連到 GitHub Pages 的 national 搜尋，href 保留完整標題查詢", async () => {
    const title = "台中酒駕 & 肇逃#2?";
    stubFetch([item(title)]);
    const { container, update } = setup();
    await update("酒駕", []);
    const links = container.querySelectorAll<HTMLAnchorElement>("a.official-data-link");
    expect(links).toHaveLength(1);
    const href = links[0].getAttribute("href")!;
    expect(href).toBe("https://reese-max.github.io/taichung-police-intel/national/?q=" + encodeURIComponent(title));
    expect(links[0].target).toBe("_blank");
    expect(links[0].rel).toBe("noopener noreferrer");
    expect(links[0].textContent).toContain("查官方資料");
    expect(new URL(href).searchParams.get("q")).toBe(title);
  });

  it("連結放在卡片 footer 內，且卡片第一個連結仍是開啟原文", async () => {
    stubFetch([item("台中酒駕")]);
    const { container, update } = setup();
    await update("酒駕", []);
    expect(container.querySelector("footer a.official-data-link")).not.toBeNull();
    expect(container.querySelector("a")!.getAttribute("href")).toBe("https://example.com/n1");
  });

  it("統一入口主機下使用站內相對路徑", async () => {
    vi.stubGlobal("location", { hostname: "police-knowledge.pages.dev" });
    const title = "台中酒駕";
    stubFetch([item(title)]);
    const { container, update } = setup();
    await update("酒駕", []);
    const link = container.querySelector<HTMLAnchorElement>("a.official-data-link")!;
    expect(link.getAttribute("href")).toBe("/taichung-police-intel/national/?q=" + encodeURIComponent(title));
  });

  it("標題只有空白時不產生查官方資料連結", async () => {
    stubFetch([item("   ")]);
    const { container, update } = setup();
    await update("酒駕", []);
    expect(container.querySelector("article")).not.toBeNull();
    expect(container.querySelector("a.official-data-link")).toBeNull();
  });
});
