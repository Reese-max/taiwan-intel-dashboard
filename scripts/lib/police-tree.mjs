const TAIWAN_OFFSET_MS = 8 * 60 * 60 * 1000;

export function taiwanLocalDate(isoLike) {
  const time = Date.parse(isoLike);
  if (!Number.isFinite(time)) return "";
  return new Date(time + TAIWAN_OFFSET_MS).toISOString().slice(0, 10);
}
