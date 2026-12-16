import type { NetCluster, NetworkState } from "../data/network";
import { esc } from "../utils/escape";
import { officialDataSearchUrl } from "../utils/policeKnowledgeLinks";
import { icon } from "./icons";

function fmtDate(ts?: string): string {
  if (!ts) return "—";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts.slice(0, 16).replace("T", " ");
  return d.toLocaleString("zh-TW", { hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function clusterScore(c: NetCluster): number {
  const share = typeof c.dominantCategoryShare === "number" ? c.dominantCategoryShare : 1;
  return c.size * share;
}

function clusterLatestMs(c: NetCluster): number {
  const t = Date.parse(c.latestTs ?? "");
  return Number.isFinite(t) ? t : 0;
}

function compareTopCluster(a: NetCluster, b: NetCluster): number {
  const incoherentDelta = Number(Boolean(a.incoherent)) - Number(Boolean(b.incoherent));
  if (incoherentDelta !== 0) return incoherentDelta;
  return clusterScore(b) - clusterScore(a) || b.size - a.size || clusterLatestMs(b) - clusterLatestMs(a);
}

function compactText(text: string, limit: number): string {
  const chars = Array.from(text.trim());
  if (chars.length <= limit) return text;
  return `${chars.slice(0, limit).join("")}…`;
}

export interface RenderTopClustersOptions {
  netState?: NetworkState;
  netError?: string;
  officialLinks?: boolean;
}

export function renderTopClusters(
  container: HTMLElement,
  clusters: NetCluster[],
  summaries: Record<string, string> = {},
  limit = 3,
  options: RenderTopClustersOptions = {},
): void {
  const top = clusters
    .slice()
    .sort(compareTopCluster)
    .slice(0, limit);

  const staleTag = options.netState === "stale" ? `<span class="cluster-stale-tag" role="status">（快照備援中）</span>` : "";
  const emptyHtml = options.netState === "error"
    ? `<p class="empty compact top-clusters-error" role="status">${icon("alert")}情報群資料載入失敗，已暫停展開</p>`
    : `<p class="empty compact">尚無可展開的情報群</p>`;

  container.innerHTML = `
    <section class="top-clusters-card">
      <h4>今日最大情報群${staleTag}</h4>
      <p class="cluster-hint">點一群展開全部成員。</p>
      ${
        top.length
          ? `<ol class="cluster-list">${top
              .map((c, index) => {
                const ai = summaries[c.id];
                const aiSummary = ai && index < 1 ? compactText(ai, 48) : "";
                const officialUrl =
                  options.officialLinks === true && typeof c.representativeTitle === "string"
                    ? officialDataSearchUrl(c.representativeTitle)
                    : null;
                const officialLink = officialUrl
                  ? `<a class="official-data-link cluster-official-link" href="${esc(officialUrl)}" target="_blank" rel="noopener noreferrer" title="到警察工作知識查詢查議會質詢、答復、立法院議案與採購">查官方資料 ↗</a>`
                  : "";
                return `<li>
                  <button type="button" class="cluster-link" data-cluster="${esc(c.id)}">
                    <span class="cluster-title">${esc(c.representativeTitle || c.id)}</span>
                    ${aiSummary ? `<span class="cluster-summary" title="${esc(ai)}"><span class="ai-tag">AI</span>${esc(aiSummary)}</span>` : ""}
                    <span class="cluster-meta">${esc(c.topCategory || "情報")}｜${esc((c.regions ?? []).join("、") || "未標地區")}｜${c.sourceCount ?? 0} 源 · ${c.size} 則</span>
                    <span class="cluster-time">${esc(fmtDate(c.latestTs))}</span>
                  </button>${officialLink}
                </li>`;
              })
              .join("")}</ol>`
          : emptyHtml
      }
    </section>`;
}
