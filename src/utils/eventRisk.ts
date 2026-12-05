import type { IntelEvent } from "../types/event";

export function isOfficialSource(type?: string, authority?: string): boolean {
  return type === "gov-open-data" || type === "cwa" || authority === "official";
}

export function hasEventRisk(e: IntelEvent): boolean {
  return e.scope !== "domestic" || isOfficialSource(e.source?.type, e.source?.authority);
}

export function isElevatedRisk(e: IntelEvent): boolean {
  return e.riskLevel === "critical" || e.riskLevel === "high";
}

export function isOfficialAlert(e: IntelEvent): boolean {
  return e.scope === "domestic" && hasEventRisk(e) && isElevatedRisk(e);
}
