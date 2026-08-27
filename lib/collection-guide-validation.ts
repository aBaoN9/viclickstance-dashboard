export function normalizeGuideUrl(value: unknown) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  try {
    const url = new URL(text);
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    if (url.pathname !== "/") url.pathname = url.pathname.replace(/\/+$/, "");
    return url.toString();
  } catch {
    return text.replace(/\/+$/, "");
  }
}

export function publicationMonthInVietnam(value: unknown) {
  const date = new Date(String(value ?? ""));
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}`;
}

export function rawIdIdentity(rawId: unknown) {
  const match = String(rawId ?? "").match(/^VCS_(SRC\d{2})_(\d{6})_(\d{5})$/);
  return match
    ? { sourceId: match[1], month: `${match[2].slice(0, 4)}-${match[2].slice(4, 6)}`, sequence: match[3] }
    : null;
}

export function isKnownLegacySourceIdentity(rawId: unknown, sourceId: unknown) {
  return /^VCS_SRC07_202508_\d{5}$/.test(String(rawId ?? "")) && String(sourceId ?? "") === "SRC09";
}