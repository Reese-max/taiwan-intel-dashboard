import catalog from "../data/feed-catalog.json";

const FEED_REGIONS = catalog.regions as [string, string][];
const FEED_CATEGORIES = catalog.categories as [string, string][];

/** 依目前的地區與分類組出訂閱網址；沒有預先產生的組合（例如鄉鎮區）改用「全部」並告知。 */
export function feedFor(region: string | undefined, category: string | undefined, origin: string) {
  const r = FEED_REGIONS.find(([, name]) => name === (region ?? "").trim().replace(/^台(?=[北中南東])/, "臺")) ?? FEED_REGIONS[0];
  const c = FEED_CATEGORIES.find(([, name]) => name === (category ?? "")) ?? FEED_CATEGORIES[0];
  const url = `${origin}/feeds/${r[0]}-${c[0]}.xml`;
  return {
    url,
    label: `${r[1] || "全台"}・${c[1] || "全部類別"}`,
    fellBack: Boolean((region && !r[1]) || (category && !c[1])),
    email: `https://feedrabbit.com/subscriptions/new?url=${encodeURIComponent(url)}`,
  };
}
