function compactText(value: unknown) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function removeLeadingDuplicate(value: string, duplicate: string) {
  if (!duplicate) return value;
  const normalizedValue = value.toLocaleLowerCase("vi-VN");
  const normalizedDuplicate = duplicate.toLocaleLowerCase("vi-VN");
  if (!normalizedValue.startsWith(normalizedDuplicate)) return value;
  return value.slice(duplicate.length).replace(/^[\s\-–—:|.,;]+/, "").trim();
}

function truncateAtBoundary(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  const slice = value.slice(0, maxLength + 1);
  const sentenceBoundary = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("? "), slice.lastIndexOf("! "));
  if (sentenceBoundary >= Math.floor(maxLength * 0.72)) return slice.slice(0, sentenceBoundary + 1).trim();
  const wordBoundary = slice.lastIndexOf(" ");
  return slice.slice(0, wordBoundary >= Math.floor(maxLength * 0.8) ? wordBoundary : maxLength).trim();
}

export function normalizeBodyExcerpt(value: unknown, input: { headline?: unknown; lead?: unknown; maxLength?: number } = {}) {
  let excerpt = compactText(value);
  excerpt = removeLeadingDuplicate(excerpt, compactText(input.headline));
  excerpt = removeLeadingDuplicate(excerpt, compactText(input.lead));
  return truncateAtBoundary(excerpt, input.maxLength ?? 1000);
}

export function estimatedArticleWordCount(explicitValue: unknown, articleText: unknown) {
  const explicitCount = Number.parseInt(String(explicitValue ?? ""), 10);
  if (Number.isInteger(explicitCount) && explicitCount > 0) return explicitCount;
  const text = compactText(articleText);
  return text ? text.split(/\s+/).filter(Boolean).length : 0;
}

export function readableTextFromHtml(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}
