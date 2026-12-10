import { describe, it, expect } from "vitest";
import { categoryFromItem, policyCategoryFromTitle } from "../scripts/lib/news-bulk.mjs";
import { CATS } from "../src/components/FilterBar";
import { mapMarkerColor } from "../src/components/MapView";

describe("policy news categories", () => {
  it("classifies police and cyber policy titles before hints", () => {
    expect(categoryFromItem("警政署長交接 新任署長布達", "治安")).toEqual({ category: "警政政策", basis: "rule:警政政策" });
    expect(categoryFromItem("員警勤務制度改革 明年起實施新制", undefined).category).toBe("警政政策");
    expect(categoryFromItem("數發部公布資安新制 公務機關禁用大陸廠牌", "資安")).toEqual({ category: "資安政策", basis: "rule:資安政策" });
    expect(categoryFromItem("資通安全管理法修正草案三讀", undefined).category).toBe("資安政策");
  });

  it("leaves incidents and titles without policy context in existing categories", () => {
    expect(categoryFromItem("醫院遭駭客入侵 資安漏洞外洩個資", "資安").category).toBe("資安");
    expect(categoryFromItem("警方破獲詐騙集團 警政署：將修法加重刑責", "治安").category).toBe("反詐");
    expect(policyCategoryFromTitle("員警追捕竊嫌 嫌犯落網")).toBeNull();
    expect(categoryFromItem("交通新制11月上路！機車停車制度改了", "治安").category).toBe("交通");
    expect(policyCategoryFromTitle("")).toBeNull();
    expect(policyCategoryFromTitle(undefined)).toBeNull();
  });

  it("offers filter categories and distinct marker colours", () => {
    expect(CATS.domestic).toContain("警政政策");
    expect(CATS.domestic).toContain("資安政策");
    expect(mapMarkerColor({ scope: "domestic", category: "警政政策", riskLevel: "low" } as any)).toBe("#93b4ff");
    expect(mapMarkerColor({ scope: "domestic", category: "資安政策", riskLevel: "low" } as any)).toBe("#b39ddb");
  });
});
