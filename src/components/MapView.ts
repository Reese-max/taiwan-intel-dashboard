import "leaflet/dist/leaflet.css";
import type * as L from "leaflet";
import type { IntelEvent, RiskLevel, Scope } from "../types/event";
import { esc } from "../utils/escape";
import { getActionDecision } from "../utils/actionDecision";
import { locationPrecisionLabel, locationRoleLabel } from "../utils/geoPolicy";
import { setState } from "../store";
import { VAGUE_REGIONS } from "../utils/locationLink";
import { hasEventRisk } from "../utils/eventRisk";
import { officialDataSearchUrl } from "../utils/policeKnowledgeLinks";

const RISK_COLOR: Record<RiskLevel, string> = {
  low: "#3b82f6",
  medium: "#eab308",
  high: "#f97316",
  critical: "#ef4444",
};
const RISK_LABEL: Record<RiskLevel, string> = {
  low: "低",
  medium: "中",
  high: "高",
  critical: "危急",
};
const RISK_RANK: Record<RiskLevel, number> = { low: 0, medium: 1, high: 2, critical: 3 };
// 取自 tokens.css、關聯網與熱圖既有色票，同色系延伸不同明度以區分類別。
const CATEGORY_COLOR = new Map(Object.entries({
  警政政策: "#93b4ff", 資安政策: "#b39ddb",
  治安: "#3b82f6", 社會: "#b388ff", 反詐: "#f5b820", 災防: "#fb7a3c",
  國防: "#4cc38a", 海事: "#38cdf5", 司法判決: "#7a8296", 消防: "#ef4444",
  採購: "#a3a9b8", 協尋: "#ff8f8f", 交通: "#e6a23c", 食安: "#67c23a",
  衛生: "#7bd88f", 環境: "#46a78b", 資安: "#d0b6ff", 能源: "#f5c242",
  水情: "#6fdcf8", 經濟: "#fc9363", 農業: "#abdf80", 國會: "#c4cad8",
  教育: "#7cb2fb", 社福: "#f4abc9", 觀光: "#a0e5f7", 金融: "#ffdf87", 勞動: "#ffba92",
}));
const OTHER_CATEGORY_COLOR = "#eef0f5";
const MIXED_CATEGORY_COLOR = "#4a5265";

export function mapMarkerColor(e: IntelEvent): string {
  return e.scope === "domestic" ? CATEGORY_COLOR.get(e.category) ?? OTHER_CATEGORY_COLOR : RISK_COLOR[e.riskLevel];
}

export function mapLegendHtml(events: IntelEvent[]): string {
  const categories = new Map<string, string>();
  for (const e of events) {
    if (e.scope === "domestic") categories.set(e.category, mapMarkerColor(e));
  }
  const items = [...categories].sort(([a], [b]) => a.localeCompare(b, "zh-TW"));
  if (categories.size > 1) items.push(["多種類別群集", MIXED_CATEGORY_COLOR]);
  return items.map(([label, color]) => `<li><i style="background:${color}"></i>${esc(label)}</li>`).join("");
}
// 聚合網格邊長（像素）：同網格內多個事件聚成一顆計數泡泡，避免市區大量標點重疊。
export const CLUSTER_CELL_SIZE = 64;
export const CLUSTER_HIT_SIZE = 48;

export function clusterGridPoint(x: number, y: number): [number, number] {
  return [Math.floor(x / CLUSTER_CELL_SIZE) * CLUSTER_CELL_SIZE + CLUSTER_CELL_SIZE / 2,
    Math.floor(y / CLUSTER_CELL_SIZE) * CLUSTER_CELL_SIZE + CLUSTER_CELL_SIZE / 2];
}
const CLUSTER_POPUP_ITEMS = 2;
const CLUSTER_TITLE_LIMIT = 34;
const CLUSTER_TAP_MOVE_PX = 12;
const CLUSTER_TAP_MAX_MS = 700;
const TAIWAN_BBOX = { minLat: 21.9, maxLat: 26.3, minLng: 118.1, maxLng: 122.1 };

interface MapViewOptions {
  onFocus?: (eventId: string) => void;
  onShowList?: () => void;
}

interface RenderOptions {
  fit?: boolean;
  /** 使用者改變篩選或視圖：先關 popup 再重繪；只有背景同視圖更新才延後。 */
  closePopup?: boolean;
}

export type MapDisplayable = IntelEvent & { lat: number; lng: number };

export interface ClusterTapPoint {
  x: number;
  y: number;
  at: number;
}

function throttle<T extends (...args: unknown[]) => void>(fn: T, ms: number): T {
  let last = 0;
  let timer: number | undefined;
  return ((...args: Parameters<T>) => {
    const now = Date.now();
    const remaining = ms - (now - last);
    if (remaining <= 0) {
      window.clearTimeout(timer);
      timer = undefined;
      last = now;
      fn(...args);
      return;
    }
    if (timer === undefined) {
      timer = window.setTimeout(() => {
        last = Date.now();
        timer = undefined;
        fn(...args);
      }, remaining);
    }
  }) as T;
}

export function isClusterTapGesture(
  start: ClusterTapPoint,
  end: ClusterTapPoint,
  maxMovePx = CLUSTER_TAP_MOVE_PX,
  maxMs = CLUSTER_TAP_MAX_MS,
): boolean {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  return Math.hypot(dx, dy) <= maxMovePx && end.at - start.at <= maxMs;
}

function touchPoint(ev: TouchEvent): ClusterTapPoint | null {
  const touch = ev.changedTouches[0] ?? ev.touches[0];
  if (!touch) return null;
  return { x: touch.clientX, y: touch.clientY, at: Date.now() };
}

// 危急／高風險標點加 class（mk-critical／mk-high），供樣式與測試辨識風險層級。
export function markerClass(level: RiskLevel, event?: IntelEvent): string {
  const base = event?.scope === "domestic" ? "mk" : level === "critical" ? "mk mk-critical" : level === "high" ? "mk mk-high" : "mk";
  const confidence = event?.source.sourceConfidence ? ` source-${event.source.sourceConfidence}` : "";
  const precision = event?.locationPrecision ? ` loc-${event.locationPrecision}` : "";
  const role = event?.locationRole ? ` role-${event.locationRole}` : "";
  return `${base}${confidence}${precision}${role}`;
}

function sourceDisplayName(e: IntelEvent): string {
  if (e.source.publisherName) return e.source.publisherName;
  if (e.source.aggregatorName) return `${e.source.aggregatorName} 聚合`;
  return e.source.name;
}

function compactClusterTitle(title: string): string {
  const chars = Array.from(title.trim());
  if (chars.length <= CLUSTER_TITLE_LIMIT) return title;
  return `${chars.slice(0, CLUSTER_TITLE_LIMIT).join("")}…`;
}

export function eventFocusHash(e: IntelEvent): string {
  const params = new URLSearchParams();
  params.set("scope", e.scope);
  params.set("focus", e.id);
  return `#${params.toString()}`;
}

export function mapPopupHtml(e: IntelEvent): string {
  const decision = hasEventRisk(e) ? getActionDecision(e) : null;
  const decisionHtml = decision
    ? `<br><span class="map-popup-decision">建議：${esc(decision.recommendation)}｜${esc(decision.status)}</span>`
    : "";
  const via = e.source.aggregatorName
    ? `<br><span class="map-popup-warn">經由：${esc(e.source.aggregatorName)}，請點開原文確認</span>`
    : "";
  const roleText = e.locationRole ? `（${locationRoleLabel(e.locationRole)}）` : "";
  const loc = e.locationPrecision
    ? `<br><span class="map-popup-muted">定位：${esc(locationPrecisionLabel(e.locationPrecision))}${esc(roleText)}</span>`
    : e.locationRole
      ? `<br><span class="map-popup-muted">地點角色：${esc(locationRoleLabel(e.locationRole))}</span>`
      : "";
  const officialUrl = e.scope === "domestic" ? officialDataSearchUrl(e.title) : null;
  const officialLink = officialUrl
    ? ` <a class="official-data-link map-popup-action" href="${esc(officialUrl)}" target="_blank" rel="noopener noreferrer" title="到警察工作知識查詢查議會質詢、答復、立法院議案與採購">查官方資料 ↗</a>`
    : "";
  return `<b>${esc(e.title)}</b><br>${esc(e.region)}｜${esc(e.category)}<br>來源：${esc(sourceDisplayName(e))}
    ${decisionHtml}
    ${via}${loc}<br><a class="map-popup-action map-focus-btn" data-map-focus="${esc(e.id)}" href="${esc(eventFocusHash(e))}">查看關聯網 →</a>${officialLink}`;
}

export function clusterPopupHtml(events: IntelEvent[]): string {
  const domestic = events[0]?.scope === "domestic";
  const sorted = events
    .slice()
    .sort((a, b) => {
      const risk = domestic ? 0 : RISK_RANK[b.riskLevel] - RISK_RANK[a.riskLevel];
      if (risk) return risk;
      return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    });
  const shown = sorted.slice(0, CLUSTER_POPUP_ITEMS);
  const remaining = sorted.slice(CLUSTER_POPUP_ITEMS);
  const hidden = remaining.length;
  const primary = sorted[0];
  const categories = new Map<string, number>();
  if (domestic) for (const { category } of events) categories.set(category, (categories.get(category) ?? 0) + 1);
  const summary = domestic
    ? [...categories].map(([category, count]) => `<span class="map-cluster-stat">${esc(category)} ${count}</span>`).join("")
    : (["critical", "high", "medium", "low"] as RiskLevel[])
    .map((risk) => {
      const count = events.filter((e) => e.riskLevel === risk).length;
      return count ? `<span class="map-cluster-stat risk-${esc(risk)}">${esc(RISK_LABEL[risk])} ${count}</span>` : "";
    })
    .join("");

  const renderItem = (e: IntelEvent, isRemaining = false) => {
    const officialUrl = e.scope === "domestic" ? officialDataSearchUrl(e.title) : null;
    const officialLink = officialUrl
      ? `<a class="map-cluster-action official-data-link" href="${esc(officialUrl)}" target="_blank" rel="noopener noreferrer" title="到警察工作知識查詢查議會質詢、答復、立法院議案與採購">查官方資料 ↗</a>`
      : "";
    return `<li>
    ${domestic ? "" : `<span class="map-cluster-risk risk-${esc(e.riskLevel)}">${esc(RISK_LABEL[e.riskLevel])}</span>`}
    <span class="${isRemaining ? "map-cluster-remaining-title" : "map-cluster-title"}" title="${esc(e.title)}">${esc(compactClusterTitle(e.title))}</span>
    <span class="map-cluster-meta">${esc(e.region)}｜${esc(e.category)}</span>
    <a class="map-cluster-action map-focus-btn" data-map-focus="${esc(e.id)}" href="${esc(eventFocusHash(e))}">查看</a>
    ${officialLink}
  </li>`;
  };

  const items = shown.map((e) => renderItem(e, false)).join("");
  const primaryAction = primary
    ? `<a class="map-cluster-action map-focus-btn" data-map-focus="${esc(primary.id)}" href="${esc(eventFocusHash(primary))}">${domestic ? "查看最新事件" : "查看最高風險"}</a>`
    : "";
  const region = sorted.map((event) => (event.region ?? "").trim()).find((value) => !VAGUE_REGIONS.has(value.toLowerCase()));
  const regionAction = region
    ? `<button type="button" class="map-cluster-action filter-region-btn" data-filter-region="${esc(region)}">此區新聞</button>`
    : "";

  const more = hidden
    ? `<details class="map-cluster-details">
        <summary class="map-cluster-more">另有 ${hidden} 則，可展開完整列表（共 ${events.length} 則，同座標免放大）</summary>
        <ul class="map-cluster-remaining-list">${remaining.map((e) => renderItem(e, true)).join("")}</ul>
      </details>`
    : "";

  return `<div class="map-cluster-popup">
    <b>此區有 ${events.length} 則情報</b>
    <div class="map-cluster-hint">（聚合標點非同一事件；同座標或同區域情報彙整）</div>
    <div class="map-cluster-summary" aria-label="${domestic ? "此區類別構成" : "此區風險構成"}">${summary}</div>
    <div class="map-cluster-actions">
      <button class="map-cluster-action map-cluster-zoom" type="button">放大拆分</button>
      ${primaryAction}
      ${regionAction}
    </div>
    <ul class="map-cluster-primary-list">${items}</ul>
    ${more}
  </div>`;
}

export function isMapDisplayable(e: IntelEvent): e is MapDisplayable {
  return e.lat != null && e.lng != null && !(e.lat === 0 && e.lng === 0) && e.locationPrecision !== "global";
}

export function mapEmptyLabel(totalEvents: number, locatedEvents: number): string {
  if (locatedEvents > 0) return "";
  if (totalEvents > 0) return "這批事件缺少可標示座標，請改看列表或放寬地理條件。";
  return "目前條件沒有可標示的地圖點，請改看列表或放寬篩選。";
}

function isInsideTaiwanBBox(e: MapDisplayable): boolean {
  return (
    e.lat >= TAIWAN_BBOX.minLat &&
    e.lat <= TAIWAN_BBOX.maxLat &&
    e.lng >= TAIWAN_BBOX.minLng &&
    e.lng <= TAIWAN_BBOX.maxLng
  );
}

export class MapView {
  private lib!: typeof L;
  private map!: L.Map;
  private layer!: L.LayerGroup;
  private located: MapDisplayable[] = [];
  private _cachedEvents: IntelEvent[] | null = null;
  private _cachedLocated: MapDisplayable[] = [];
  private ready: Promise<void>;
  private onFocus?: (eventId: string) => void;
  private onShowList?: () => void;
  private popupOpen = false;
  // popup 開啟中被延後的 fitToLocated；關閉 popup 時補做，避免 scope 切換後視口與 maxBounds 停在舊範圍。
  private pendingFit = false;
  private clusterTouchActive = false;
  private emptyEl?: HTMLElement;
  private legend?: HTMLDetailsElement;
  private lastScope: Scope = "domestic";
  private scopeMaxBounds?: L.LatLngBounds;

  constructor(el: HTMLElement, options: MapViewOptions = {}) {
    this.ready = this.init(el);
    this.onFocus = options.onFocus;
    this.onShowList = options.onShowList;
  }

  // Leaflet 動態載入：把 ~44KB JS 移出初始 bundle，地圖區塊就緒後才下載並建圖。
  private async init(el: HTMLElement): Promise<void> {
    const lib = ((await import("leaflet")) as unknown as { default: typeof L }).default;
    this.lib = lib;
    this.layer = lib.layerGroup();
    // fadeAnimation 會讓關閉的 popup 淡出 200ms 才移除 DOM，期間開啟相鄰聚合標記會有兩個彈窗並存（隱形的舊彈窗仍攔截點擊）。
    this.map = lib.map(el, { preferCanvas: true, fadeAnimation: false }).setView([23.7, 121], 7);
    // OpenStreetMap 官方標準圖磚不需 API key；瀏覽器快取與 Referer 行為符合其 tile policy。
    lib
      .tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19,
      })
      .addTo(this.map);
    this.layer.addTo(this.map);
    // 平移/縮放改變可見範圍與重疊程度 → 結束後依視口重新聚合（moveend 涵蓋 pan + zoom）。
    this.map.on(
      "moveend",
      throttle(() => {
        if (!this.popupOpen && !this.clusterTouchActive) this.redraw();
      }, 150),
    );
    this.map.on("popupopen", (ev) => {
      this.popupOpen = true;
      // 自動平移已開始；平移結束時 maxBounds 會把地圖拉回，彈窗就超出地圖。開啟期間暫時解除，關閉時恢復。
      if (this.scopeMaxBounds) this.map.setMaxBounds(undefined as unknown as L.LatLngBounds);
      window.setTimeout(() => {
        this.attachPopupFocusHandlers((ev as L.PopupEvent).popup.getElement());
      }, 0);
    });
    this.map.on("popupclose", () => {
      this.popupOpen = false;
      if (this.scopeMaxBounds) this.map.setMaxBounds(this.scopeMaxBounds);
      // Leaflet 尚在移除 popup／來源標記；等移除完成，避免 clearLayers 重入後留下重複標記。
      queueMicrotask(() => {
        if (this.popupOpen) return;
        if (this.pendingFit) {
          this.pendingFit = false;
          this.fitToLocated(this.lastScope);
        }
        this.redraw();
      });
    });
    const empty = document.createElement("div");
    empty.className = "map-empty-hint";
    empty.setAttribute("role", "status");
    empty.hidden = true;
    el.appendChild(empty);
    this.emptyEl = empty;
    this.legend = document.createElement("details");
    this.legend.className = "map-legend";
    this.legend.hidden = true;
    this.legend.innerHTML = "<summary>類別圖例</summary><ul></ul>";
    el.after(this.legend);

    el.addEventListener("click", (ev) => {
      const target = (ev.target as HTMLElement).closest<HTMLElement>(".map-focus-btn[data-map-focus]");
      if (target) {
        ev.preventDefault();
        const id = target.dataset.mapFocus;
        if (id && this.onFocus) this.onFocus(id);
        return;
      }
      const regionBtn = (ev.target as HTMLElement).closest<HTMLElement>(".filter-region-btn[data-filter-region]");
      if (regionBtn) {
        ev.preventDefault();
        const reg = regionBtn.dataset.filterRegion;
        // 先關 popup：開啟中的 popup 會讓 render() 延後重繪，地圖不會反映新的地區篩選。
        this.popupOpen = false;
        this.map.closePopup();
        if (reg) setState({ region: reg });
        return;
      }
    });
  }

  async locateEvent(id: string): Promise<boolean> {
    await this.ready;
    this.map.invalidateSize(false);
    const target = this._cachedLocated.find((e) => e.id === id);
    if (!target || target.lat == null || target.lng == null) return false;

    this.map.setView([target.lat, target.lng], Math.max(this.map.getZoom(), 14), { animate: false });
    this.redraw();

    window.setTimeout(() => {
      let opened = false;
      this.layer.eachLayer((layer: any) => {
        if (layer.getLatLng && !opened) {
          const ll = layer.getLatLng();
          if (Math.abs(ll.lat - target.lat) < 0.005 && Math.abs(ll.lng - target.lng) < 0.005) {
            layer.openPopup?.();
            opened = true;
          }
        }
      });
      if (!opened) {
        this.lib.popup()
          .setLatLng([target.lat, target.lng])
          .setContent(mapPopupHtml(target))
          .openOn(this.map);
      }
    }, 50);

    return true;
  }

  async resize(): Promise<void> {
    await this.ready;
    this.map.invalidateSize(true);
    if (!this.popupOpen) this.redraw();
  }

  async reveal(): Promise<void> {
    await this.ready;
    this.map.invalidateSize(true);
    if (!this.popupOpen) {
      this.fitToLocated(this.lastScope);
      this.redraw();
    }
  }

  async closePopup(): Promise<void> {
    await this.ready;
    this.popupOpen = false;
    this.map.closePopup();
  }

  async render(events: IntelEvent[], scope: Scope = events[0]?.scope ?? "domestic", options: RenderOptions = {}): Promise<void> {
    if (events === this._cachedEvents) {
      this.located = this._cachedLocated;
    } else {
      this._cachedEvents = events;
      this._cachedLocated = events.filter(isMapDisplayable);
      this.located = this._cachedLocated;
    }
    await this.ready;
    this.lastScope = scope;
    this.updateEmptyHint(events.length);
    if (this.legend) {
      this.legend.hidden = scope !== "domestic" || this.located.length === 0;
      this.legend.querySelector("ul")!.innerHTML = this.legend.hidden ? "" : mapLegendHtml(this.located);
    }
    if (options.closePopup && this.popupOpen) {
      this.popupOpen = false;
      this.map.closePopup();
    }
    // popup 開啟中只更新資料不補繪：redraw 的 clearLayers 會移除 popup 來源標記而強制關閉它；
    // 延後到使用者關閉時由 popupclose handler 以新資料 redraw。
    if (this.popupOpen) {
      if (options.fit !== false) this.pendingFit = true;
      return;
    }
    this.pendingFit = false;
    const shouldFit = options.fit !== false;
    if (shouldFit) this.fitToLocated(scope);
    this.redraw();
  }

  private fitToLocated(scope: Scope): void {
    const taiwanBounds = this.lib.latLngBounds([
      [TAIWAN_BBOX.minLat, TAIWAN_BBOX.minLng],
      [TAIWAN_BBOX.maxLat, TAIWAN_BBOX.maxLng],
    ]);
    this.scopeMaxBounds = scope === "domestic" ? taiwanBounds.pad(0.5) : undefined;
    this.map.setMaxBounds(this.scopeMaxBounds as L.LatLngBounds);
    const fitLocated = scope === "domestic" ? this.located.filter(isInsideTaiwanBBox) : this.located;
    if (fitLocated.length) {
      const bounds = this.lib.latLngBounds(
        fitLocated.map((e) => [e.lat!, e.lng!] as [number, number]),
      );
      // 先（無動畫）對齊視口、再 redraw：視口裁切只渲染可見範圍，若先 redraw 再 fitBounds，
      // 切換 scope 或在手機隱藏地圖分頁套篩選時，標點會被舊視口剪掉而看不到。
      this.map.fitBounds(bounds, { padding: [30, 30], maxZoom: 8, animate: false });
    } else if (scope === "domestic") {
      this.map.setView([23.7, 121], 7, { animate: false });
    }
  }

  private updateEmptyHint(totalEvents: number): void {
    if (!this.emptyEl) return;
    const label = mapEmptyLabel(totalEvents, this.located.length);
    this.emptyEl.hidden = !label;
    this.emptyEl.replaceChildren();
    if (!label) return;
    const text = document.createElement("span");
    text.textContent = label;
    this.emptyEl.appendChild(text);
    if (this.onShowList) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "看列表";
      button.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.onShowList?.();
      });
      this.emptyEl.appendChild(button);
    }
  }

  private singleMarker(e: IntelEvent): L.CircleMarker {
    const fill = mapMarkerColor(e);
    const marker = this.lib.circleMarker([e.lat!, e.lng!], {
      radius: 7,
      color: e.scope === "domestic" ? "#0b1220" : fill,
      fillColor: fill,
      fillOpacity: e.scope === "domestic" ? 1 : 0.7,
      weight: 2,
      className: markerClass(e.riskLevel, e),
    }).bindPopup(mapPopupHtml(e));
    marker.on("click", () => {
      this.popupOpen = true;
    });
    marker.on("popupopen", () => {
      window.setTimeout(() => {
        this.attachPopupFocusHandlers(marker.getPopup()?.getElement());
      }, 0);
    });
    return marker;
  }

  private attachPopupFocusHandlers(popupEl?: HTMLElement): void {
    popupEl?.querySelectorAll<HTMLAnchorElement>(".map-focus-btn[data-map-focus]").forEach((btn) => {
      btn.onclick = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const id = btn.dataset.mapFocus;
        this.popupOpen = false;
        this.map.closePopup();
        if (id && this.onFocus) this.onFocus(id);
      };
    });
  }

  private attachClusterPopupHandlers(marker: L.Marker, centroid: L.LatLng): void {
    let touchStart: ClusterTapPoint | null = null;
    let lastTouchOpen = 0;
    const openPopup = (ev?: Event): void => {
      ev?.preventDefault();
      ev?.stopPropagation();
      this.popupOpen = true;
      this.map.panTo(marker.getLatLng(), { animate: false });
      marker.openPopup();
    };
    marker.on("click", (ev) => {
      if (Date.now() - lastTouchOpen < 450) {
        ev.originalEvent?.preventDefault();
        ev.originalEvent?.stopPropagation();
        return;
      }
      openPopup(ev.originalEvent);
    });
    marker.on("popupopen", () => {
      const popupEl = marker.getPopup()?.getElement();
      this.attachPopupFocusHandlers(popupEl);
      const zoomBtn = popupEl?.querySelector<HTMLButtonElement>(".map-cluster-zoom");
      if (!zoomBtn) return;
      zoomBtn.onclick = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.popupOpen = false;
        marker.closePopup();
        this.map.flyTo(centroid, Math.min(this.map.getZoom() + 2, this.map.getMaxZoom()));
      };
    });
    const el = marker.getElement();
    const hit = el?.querySelector<HTMLElement>(".map-cluster-hit");
    const handleClick = (ev: MouseEvent): void => {
      if (Date.now() - lastTouchOpen < 450) {
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }
      openPopup(ev);
    };
    const handleTouchStart = (ev: TouchEvent): void => {
      touchStart = touchPoint(ev);
      this.clusterTouchActive = touchStart !== null;
    };
    const handleTouchEnd = (ev: TouchEvent): void => {
      const end = touchPoint(ev);
      const start = touchStart;
      touchStart = null;
      this.clusterTouchActive = false;
      if (!start || !end || !isClusterTapGesture(start, end)) {
        if (!this.popupOpen) this.redraw();
        return;
      }
      lastTouchOpen = Date.now();
      openPopup(ev);
    };
    const handleTouchCancel = (): void => {
      touchStart = null;
      this.clusterTouchActive = false;
      if (!this.popupOpen) this.redraw();
    };
    hit?.addEventListener("click", handleClick);
    hit?.addEventListener("touchstart", handleTouchStart, { passive: true });
    hit?.addEventListener("touchend", handleTouchEnd);
    hit?.addEventListener("touchcancel", handleTouchCancel);
  }

  // 依目前 zoom 將鄰近事件聚成網格群：單一標點，多個用可點擊的計數泡泡。
  private redraw(): void {
    const active = document.activeElement as HTMLElement | null;
    const focusedCluster = active && this.map.getContainer().contains(active) ? active.dataset.mapClusterPosition : undefined;
    this.layer.clearLayers();
    const z = this.map.getZoom();
    // 視口裁切：只聚合/渲染目前可見範圍（含 20% 邊距，讓小幅平移前邊緣標點已在）內的事件；
    // 縮放越深、跳過的離畫面事件越多。moveend 已掛重繪 → 平移後補上新視口標點。
    const bounds = this.map.getBounds().pad(0.2);
    const grid = new Map<string, { events: IntelEvent[]; sx: number; sy: number; point: [number, number] }>();
    for (const e of this.located) {
      if (!bounds.contains([e.lat, e.lng])) continue;
      const p = this.map.project([e.lat!, e.lng!], z);
      const point = clusterGridPoint(p.x, p.y);
      const key = point.join(":");
      let c = grid.get(key);
      if (!c) {
        c = { events: [], sx: 0, sy: 0, point };
        grid.set(key, c);
      }
      c.events.push(e);
      c.sx += p.x;
      c.sy += p.y;
    }
    for (const c of grid.values()) {
      if (c.events.length === 1) {
        this.singleMarker(c.events[0]).addTo(this.layer);
        continue;
      }
      const n = c.events.length;
      const centroid = this.map.unproject([c.sx / n, c.sy / n], z);
      // 固定網格中心避免相鄰群的平均座標靠在邊界，讓命中區互相攔截。
      const markerPoint = this.map.unproject(c.point, z);
      const domestic = this.lastScope === "domestic";
      const first = c.events[0];
      const mixed = domestic && c.events.some((e) => e.category !== first.category);
      const color = domestic ? (mixed ? MIXED_CATEGORY_COLOR : mapMarkerColor(first)) : "";
      const clusterClass = domestic ? (mixed ? "by-category is-mixed" : "by-category")
        : `risk-${c.events.reduce((a, b) => RISK_RANK[b.riskLevel] > RISK_RANK[a.riskLevel] ? b : a).riskLevel}`;
      const size = Math.min(40, 26 + Math.round(Math.log2(n) * 6));
      const hitSize = CLUSTER_HIT_SIZE;
      const icon = this.lib.divIcon({
        html: `<div class="map-cluster-hit" style="width:${hitSize}px;height:${hitSize}px"><div class="map-cluster ${clusterClass}" style="width:${size}px;height:${size}px${color ? `;background:${color}` : ""}">${n}</div></div>`,
        className: "",
        iconSize: [hitSize, hitSize],
        iconAnchor: [hitSize / 2, hitSize / 2],
      });
      const marker = this.lib.marker(markerPoint, { icon, keyboard: true, title: `${n} 筆事件群集` }).bindPopup(clusterPopupHtml(c.events), { maxWidth: 360 });
      marker.on("dblclick", () => {
        this.map.flyTo(centroid, Math.min(this.map.getZoom() + 2, this.map.getMaxZoom()));
      });
      marker.addTo(this.layer);
      const el = marker.getElement();
      if (el) {
        el.setAttribute("aria-label", `${n} 筆事件群集`);
        el.dataset.mapClusterPosition = `${z}:${c.point.join(":")}`;
        if (el.dataset.mapClusterPosition === focusedCluster) el.focus({ preventScroll: true });
      }
      this.attachClusterPopupHandlers(marker, centroid);
    }
  }
}
