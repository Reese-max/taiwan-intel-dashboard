import { describe, expect, it } from "vitest";
import { renderTopClusters } from "../src/components/TopClusters";
import type { NetCluster } from "../src/data/network";

function container(): HTMLElement {
  return { innerHTML: "" } as HTMLElement;
}

function makeCluster(id: string, representativeTitle?: string): NetCluster {
  return {
    id,
    members: [],
    size: 10,
    representativeTitle,
    topCategory: "治安",
    latestTs: "2026-06-22T00:00:00+08:00",
  };
}

describe("renderTopClusters 查官方資料連結", () => {
  it("officialLinks: true 時在 </button> 後輸出指向警察工作知識查詢的連結", () => {
    const el = container();
    renderTopClusters(el, [makeCluster("c1", "台中 酒駕撞警車")], {}, 3, { officialLinks: true });

    expect(el.innerHTML).toContain('class="official-data-link cluster-official-link"');
    expect(el.innerHTML).toContain(
      'href="https://reese-max.github.io/taichung-police-intel/national/?q=%E5%8F%B0%E4%B8%AD%20%E9%85%92%E9%A7%95%E6%92%9E%E8%AD%A6%E8%BB%8A"',
    );
    expect(el.innerHTML).toContain('target="_blank"');
    expect(el.innerHTML).toContain('rel="noopener noreferrer"');
    expect(el.innerHTML.indexOf("cluster-official-link")).toBeGreaterThan(el.innerHTML.indexOf("</button>"));
  });

  it("未帶 officialLinks 或 officialLinks: false 時不輸出連結", () => {
    const withoutOption = container();
    renderTopClusters(withoutOption, [makeCluster("c1", "台中 酒駕撞警車")], {}, 3);
    expect(withoutOption.innerHTML).not.toContain("cluster-official-link");

    const withFalse = container();
    renderTopClusters(withFalse, [makeCluster("c1", "台中 酒駕撞警車")], {}, 3, { officialLinks: false });
    expect(withFalse.innerHTML).not.toContain("cluster-official-link");
  });

  it("標題空白或缺漏的群不輸出連結，且不以 cluster id 當查詢", () => {
    const el = container();
    const clusters: NetCluster[] = [
      makeCluster("c-normal", "警政署公布打詐成果"),
      makeCluster("c-blank", "   "),
      makeCluster("c-none", undefined),
    ];
    renderTopClusters(el, clusters, {}, 3, { officialLinks: true });

    expect((el.innerHTML.match(/cluster-official-link/g) ?? [])).toHaveLength(1);
    expect(el.innerHTML).not.toContain("?q=c-blank");
    expect(el.innerHTML).not.toContain("?q=c-none");
  });

  it("標題含 <script>&\" 時輸出無未逸出的 <script>", () => {
    const el = container();
    renderTopClusters(el, [makeCluster("c1", '<script>&"')], {}, 3, { officialLinks: true });

    expect(el.innerHTML).not.toContain("<script>");
  });
});
