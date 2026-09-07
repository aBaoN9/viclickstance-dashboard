import { DATASET_SCHEMA, OFFICIAL_SOURCES } from "@/lib/viclickstance-schema";

import { after } from "next/server";
import { fetchArticlePage } from "@/lib/article-page-fetch";
import { maintenanceResponseForRole } from "@/lib/maintenance";
import { errorMessage, logOperationalEvent, requestIdFrom, responseWithRequestId } from "@/lib/operations";

export const runtime = "nodejs";
export const maxDuration = 60;

type DeepSeekExtractRequest = {
  url?: string;
  collectorId?: string;
  crawlBatchId?: string;
  projectCategory?: string;
};

type ExtractedFieldMap = Record<string, string>;

type ArticleSnapshot = {
  html: string;
  text: string;
  metadata: ExtractedFieldMap;
  finalUrl: string;
  httpStatus: number;
  contentType: string;
  elapsedMs: number;
  retryCount: number;
  cookieChallengeHandled: boolean;
};

const RAW_FIELDS = DATASET_SCHEMA.articlesRaw;
const CRAWL_LOG_FIELDS = DATASET_SCHEMA.crawlLog;
const IMAGE_MANIFEST_FIELDS = DATASET_SCHEMA.imageManifest;

export async function POST(request: Request) {
  const startedAt = Date.now();
  const requestId = requestIdFrom(request);

  const maintenanceResponse = await maintenanceResponseForRole(request, null);
  if (maintenanceResponse) return maintenanceResponse;

  if (process.env.NODE_ENV === "production" && process.env.DEEPSEEK_LAB_ENABLED !== "true") {
    return responseWithRequestId({
      success: false,
      message: "DeepSeek lab đang tắt trong production.",
      warnings: ["Đặt DEEPSEEK_LAB_ENABLED=true nếu muốn bật endpoint test này khi deploy."]
    }, requestId, { status: 403 });
  }

  const body = await request.json().catch(() => ({})) as DeepSeekExtractRequest;
  const normalizedUrl = normalizeArticleUrl(body.url ?? "");

  if (!normalizedUrl) {
    return responseWithRequestId({
      success: false,
      message: "URL bài báo chưa hợp lệ.",
      warnings: ["Nhập URL đầy đủ, ví dụ: https://vnexpress.net/ten-bai-viet-1234567.html"]
    }, requestId, { status: 400 });
  }

  const articleUrlWarning = validateLikelyArticleUrl(normalizedUrl);
  if (articleUrlWarning) {
    return responseWithRequestId({
      success: false,
      message: articleUrlWarning,
      warnings: ["Bạn đang nhập link chưa đủ slug/id bài báo nên lab chưa gọi DeepSeek để tránh tốn token."],
      elapsedMs: Date.now() - startedAt
    }, requestId, { status: 400 });
  }

  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    after(() => logOperationalEvent({
      requestId,
      severity: "ERROR",
      area: "DEEPSEEK",
      action: "EXTRACT",
      status: "FAILED",
      message: "Chưa cấu hình DEEPSEEK_API_KEY trên server.",
      durationMs: Date.now() - startedAt
    }));
    return responseWithRequestId({
      success: false,
      message: "Chưa cấu hình DEEPSEEK_API_KEY trên server.",
      warnings: ["Lab này không lưu DB và không ảnh hưởng web chính, nhưng cần DeepSeek key để gọi model."]
    }, requestId, { status: 500 });
  }

  const crawlDatetimeIso = new Date().toISOString();
  const warnings: string[] = [];
  const detectedSource = detectOfficialSource(normalizedUrl);

  let snapshot: ArticleSnapshot;
  try {
    snapshot = await fetchArticleSnapshot(normalizedUrl);
  } catch (error) {
    const message = errorMessage(error, "Không tải được nội dung bài báo.");
    after(() => logOperationalEvent({
      requestId,
      severity: "ERROR",
      area: "DEEPSEEK",
      action: "FETCH_ARTICLE",
      status: "FAILED",
      message,
      durationMs: Date.now() - startedAt,
      details: { sourceDomain: hostFromUrl(normalizedUrl) }
    }));
    return responseWithRequestId({
      success: false,
      message,
      warnings: ["Kiểm tra URL, tường lửa, hoặc trang chặn crawler."],
      elapsedMs: Date.now() - startedAt
    }, requestId, { status: 502 });
  }

  if (!detectedSource) {
    warnings.push("Domain chưa khớp danh mục nguồn đã duyệt; cần kiểm tra thủ công nếu đưa vào collection thật.");
  }
  if (snapshot.cookieChallengeHandled) warnings.push("Báo Lao Động yêu cầu cookie D1N; hệ thống đã tự tải lại trang thành công.");

  const systemDefaults = compactValues({
    source_id: detectedSource?.id ?? "",
    source_name: detectedSource?.name ?? "",
    source_domain: detectedSource?.domain ?? hostFromUrl(snapshot.finalUrl || normalizedUrl),
    article_url: normalizedUrl,
    canonical_url: firstString(snapshot.metadata.canonical_url, snapshot.metadata.og_url, snapshot.finalUrl, normalizedUrl),
    timezone: "Asia/Ho_Chi_Minh",
    crawl_datetime_iso: crawlDatetimeIso,
    article_type: "News",
    language: "vi",
    http_status: String(snapshot.httpStatus),
    page_status: snapshot.httpStatus >= 200 && snapshot.httpStatus < 400 ? "valid" : "review",
    paywall_flag: "0",
    sponsored_flag: "0",
    collector_id: body.collectorId ?? "LAB",
    crawl_batch_id: body.crawlBatchId ?? "DEEPSEEK_LAB",
    collection_note: "DeepSeek extraction lab only; chưa lưu vào raw_articles.",
    requested_url: normalizedUrl,
    final_url: snapshot.finalUrl,
    request_datetime: crawlDatetimeIso,
    retry_count: String(snapshot.retryCount),
    content_type: snapshot.contentType,
    elapsed_ms: String(snapshot.elapsedMs),
    crawler_version: "deepseek-extract-lab-v0.1"
  });

  const prompt = buildExtractionPrompt({
    url: normalizedUrl,
    finalUrl: snapshot.finalUrl,
    requestedProjectCategory: body.projectCategory ?? "",
    detectedSource: detectedSource ? `${detectedSource.id} | ${detectedSource.name} | ${detectedSource.domain}` : "",
    metadata: snapshot.metadata,
    articleText: snapshot.text
  });

  const baseUrl = trimTrailingSlash(process.env.DEEPSEEK_API_BASE_URL || "https://api.deepseek.com");
  const model = process.env.DEEPSEEK_MODEL || "deepseek-v4-flash";

  let modelJson: unknown;
  let usage: unknown = null;
  const deepSeekStartedAt = Date.now();
  const deepSeekTimeoutMs = Number(process.env.DEEPSEEK_TIMEOUT_MS || 15000);
  try {
    const response = await withTimeout(fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: "Bạn là nhân sự role Thu thập dữ liệu của ViClickStance. Chỉ trích xuất metadata hiển thị trong bài báo, không dịch, không viết lại tiêu đề, không suy diễn. Trả về JSON hợp lệ duy nhất."
          },
          { role: "user", content: prompt }
        ],
        response_format: { type: "json_object" },
        temperature: 0,
        max_tokens: Number(process.env.DEEPSEEK_MAX_TOKENS || 1200),
        thinking: { type: "disabled" }
      })
    }), deepSeekTimeoutMs, "DeepSeek phản hồi quá 15 giây nên lab đã tự dừng.");

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = typeof payload?.error?.message === "string" ? payload.error.message : `DeepSeek HTTP ${response.status}`;
      throw new Error(detail);
    }

    usage = payload?.usage ?? null;
    const content = payload?.choices?.[0]?.message?.content;
    try {
      modelJson = parseJsonObject(typeof content === "string" ? content : "{}");
    } catch (parseError) {
      modelJson = {};
      warnings.push(parseError instanceof Error ? `DeepSeek trả JSON chưa hợp lệ nên lab dùng metadata HTML fallback: ${parseError.message}` : "DeepSeek trả JSON chưa hợp lệ nên lab dùng metadata HTML fallback.");
    }
  } catch (error) {
    warnings.push(error instanceof Error ? `DeepSeek chưa trích xuất được nên lab dùng metadata HTML fallback: ${error.message}` : "DeepSeek chưa trích xuất được nên lab dùng metadata HTML fallback.");
    modelJson = {};
  }

  const metadataFallbacks = compactValues({
    headline_raw: firstString(snapshot.metadata.og_title, snapshot.metadata.twitter_title, snapshot.metadata.title),
    lead_raw: firstString(snapshot.metadata.description, snapshot.metadata.og_description, snapshot.metadata.twitter_description),
    body_excerpt_raw: snapshot.text.slice(0, 500),
    publish_datetime_raw: firstString(snapshot.metadata.article_published_time, snapshot.metadata.pubdate, snapshot.metadata.publishdate, snapshot.metadata.date),
    publish_datetime_iso: normalizeDate(firstString(snapshot.metadata.article_published_time, snapshot.metadata.pubdate, snapshot.metadata.publishdate, snapshot.metadata.date)),
    updated_datetime_iso: normalizeDate(firstString(snapshot.metadata.article_modified_time, snapshot.metadata.lastmod)),
    author_raw: firstString(snapshot.metadata.author, snapshot.metadata.article_author),
    thumbnail_url: firstString(snapshot.metadata.og_image, snapshot.metadata.twitter_image),
    image_file_name: suggestedImageFileName(normalizedUrl, firstString(snapshot.metadata.og_image, snapshot.metadata.twitter_image)),
    html_file_name: suggestedHtmlFileName(normalizedUrl),
    image_url: firstString(snapshot.metadata.og_image, snapshot.metadata.twitter_image),
    image_alt: firstString(snapshot.metadata.og_image_alt),
    body_word_count: wordCount(snapshot.text)
  });
  const modelFields = normalizeModelFields(modelJson);
  const values = compactValues({ ...systemDefaults, ...metadataFallbacks, ...modelFields });
  if (body.projectCategory && !values.project_category) values.project_category = body.projectCategory;
  const article = pickFields(values, RAW_FIELDS);
  const crawlLog = pickFields(values, CRAWL_LOG_FIELDS);
  const imageManifest = pickFields(values, IMAGE_MANIFEST_FIELDS);
  const filledFields = Object.keys(values).filter((key) => values[key]);
  const missingRawFields = RAW_FIELDS.filter((field) => !article[field]);
  const elapsed = Date.now() - startedAt;

  after(() => logOperationalEvent({
    requestId,
    severity: warnings.length ? "WARNING" : "INFO",
    area: "DEEPSEEK",
    action: "EXTRACT",
    status: warnings.length ? "FALLBACK" : "SUCCESS",
    message: warnings.length ? `Trích xuất hoàn tất với ${warnings.length} cảnh báo.` : "Trích xuất DeepSeek hoàn tất.",
    durationMs: elapsed,
    details: {
      sourceId: detectedSource?.id ?? null,
      sourceDomain: hostFromUrl(snapshot.finalUrl || normalizedUrl),
      model,
      warningCount: warnings.length,
      filledFieldCount: filledFields.length,
      missingRawFieldCount: missingRawFields.length,
      deepSeekMs: Date.now() - deepSeekStartedAt
    }
  }));

  return responseWithRequestId({
    success: true,
    mode: "deepseek-lab",
    model,
    values,
    article,
    crawlLog,
    imageManifest,
    filledFields,
    missingRawFields,
    warnings,
    diagnostics: {
      finalUrl: snapshot.finalUrl,
      httpStatus: snapshot.httpStatus,
      contentType: snapshot.contentType,
      htmlChars: snapshot.html.length,
      textChars: snapshot.text.length,
      usage,
      deepSeekMs: Date.now() - deepSeekStartedAt
    },
    elapsedMs: elapsed
  }, requestId);
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string) {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => windowlessSetTimeout(() => reject(new Error(message)), timeoutMs))
  ]);
}

function windowlessSetTimeout(callback: () => void, timeoutMs: number) {
  return setTimeout(callback, timeoutMs);
}

function buildExtractionPrompt(input: {
  url: string;
  finalUrl: string;
  requestedProjectCategory: string;
  detectedSource: string;
  metadata: ExtractedFieldMap;
  articleText: string;
}) {
  return `Trích xuất thông tin bài báo tiếng Việt theo Data Collection Guideline.

Yêu cầu bắt buộc:
- Output JSON object duy nhất, không markdown.
- Dùng snake_case đúng tên field.
- Field không tìm thấy để chuỗi rỗng "".
- headline_raw phải là tiêu đề gốc đúng như bài báo, không sửa chữ.
- lead_raw là sapo/đoạn mở đầu nếu có.
- body_excerpt_raw là đoạn nội dung đại diện, tối đa khoảng 500 ký tự.
- publish_datetime_iso và updated_datetime_iso dùng ISO-8601 nếu xác định được.
- paywall_flag và sponsored_flag dùng "0" hoặc "1"; nếu nghi ngờ nhưng chưa chắc ghi "review".
- project_category điền theo category bài hoặc giữ input nếu phù hợp.

Nhóm field raw_articles cần điền:
${RAW_FIELDS.join(", ")}

Nhóm field crawl_logs cần điền nếu suy ra được:
${CRAWL_LOG_FIELDS.join(", ")}

Nhóm field image_manifest cần điền nếu suy ra được:
${IMAGE_MANIFEST_FIELDS.join(", ")}

URL yêu cầu: ${input.url}
Final URL: ${input.finalUrl}
Nguồn chính thức phát hiện: ${input.detectedSource || "chưa khớp"}
Project category người test nhập: ${input.requestedProjectCategory || ""}

Metadata crawler sơ bộ:
${JSON.stringify(input.metadata, null, 2)}

Nội dung bài đã rút gọn:
${input.articleText.slice(0, Number(process.env.DEEPSEEK_PROMPT_TEXT_CHARS || 3500))}`;
}

async function fetchArticleSnapshot(url: string): Promise<ArticleSnapshot> {
  const timeoutMs = Math.max(Number(process.env.ARTICLE_FETCH_TIMEOUT_MS || 0) || 15000, 15000);
  const page = await fetchArticlePage(url, {
    timeoutMs,
    userAgent: "Mozilla/5.0 (compatible; ViClickStanceDeepSeekLab/0.1; +data-collection-test)"
  });
  return { ...page, text: htmlToReadableText(page.html), metadata: extractHtmlMetadata(page.html) };
}

function extractHtmlMetadata(html: string): ExtractedFieldMap {
  const metadata: ExtractedFieldMap = {};
  const title = matchFirst(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  if (title) metadata.title = decodeHtml(title);

  const metaPattern = /<meta\s+([^>]+)>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaPattern.exec(html))) {
    const attrs = parseAttributes(match[1]);
    const key = (attrs.property || attrs.name || "").toLowerCase();
    const content = attrs.content;
    if (key && content) metadata[normalizeMetaKey(key)] = decodeHtml(content);
  }

  const canonicalTag = html.match(/<link\s+[^>]*rel=["']canonical["'][^>]*>/i)?.[0]
    ?? html.match(/<link\s+[^>]*href=["'][^"']+["'][^>]*rel=["']canonical["'][^>]*>/i)?.[0]
    ?? "";
  if (canonicalTag) {
    const href = parseAttributes(canonicalTag).href;
    if (href) metadata.canonical_url = decodeHtml(href);
  }

  return metadata;
}

function parseAttributes(value: string) {
  const attrs: ExtractedFieldMap = {};
  const attrPattern = /([\w:-]+)\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+)/g;
  let match: RegExpExecArray | null;
  while ((match = attrPattern.exec(value))) {
    attrs[match[1].toLowerCase()] = match[2].replace(/^[']|[']$/g, "").replace(/^["]|["]$/g, "");
  }
  return attrs;
}

function htmlToReadableText(html: string) {
  return decodeHtml(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 10000);
}

function decodeHtml(value: string) {
  return value
    .replace(/&#(x?[0-9a-f]+);/gi, (_, code: string) => {
      const base = code.toLowerCase().startsWith("x") ? 16 : 10;
      const numeric = Number.parseInt(code.replace(/^x/i, ""), base);
      return Number.isFinite(numeric) ? String.fromCodePoint(numeric) : "";
    })
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeArticleUrl(value: string) {
  try {
    const url = new URL(value.trim());
    if (!/^https?:$/.test(url.protocol)) return "";
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return "";
  }
}

function suggestedHtmlFileName(url: string) {
  const slug = articleSlug(url);
  return slug ? `${slug}.html.gz` : "";
}

function suggestedImageFileName(articleUrl: string, imageUrl: string) {
  const slug = articleSlug(articleUrl);
  if (!slug || !imageUrl) return "";
  let extension = "jpg";
  try {
    const pathname = new URL(imageUrl).pathname;
    const match = pathname.match(/\.([a-z0-9]{3,4})$/i);
    if (match) extension = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
  } catch {}
  return `${slug}.${extension}`;
}

function articleSlug(url: string) {
  try {
    const pathname = new URL(url).pathname;
    const last = pathname.split("/").filter(Boolean).pop() ?? "";
    return last.replace(/\.html?$/i, "").replace(/[^a-z0-9-]/gi, "").slice(0, 96);
  } catch {
    return "";
  }
}
function normalizeDate(value: string) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function wordCount(value: string) {
  return value ? String(value.trim().split(/\s+/).filter(Boolean).length) : "";
}
function validateLikelyArticleUrl(url: string) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    const path = parsed.pathname.toLowerCase();
    const hasNumericArticleId = /\d{5,}/.test(path);
    if (host.endsWith("vnexpress.net") && (!hasNumericArticleId || path.endsWith("-") || path === "/")) {
      return "Link VnExpress này chưa phải URL bài báo đầy đủ. Hãy dán link có slug và mã bài, thường kết thúc bằng số hoặc .html.";
    }
    if (path === "/" || path.endsWith("/-") || path.endsWith("/hai-")) {
      return "URL có vẻ bị cụt, chưa đủ slug/id bài báo.";
    }
    return "";
  } catch {
    return "URL bài báo chưa hợp lệ.";
  }
}
function detectOfficialSource(url: string) {
  const host = hostFromUrl(url).toLowerCase();
  return OFFICIAL_SOURCES.find((source) => host === source.domain.toLowerCase() || host.endsWith(`.${source.domain.toLowerCase()}`));
}

function hostFromUrl(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function normalizeMetaKey(key: string) {
  return key.replace(/[:.-]/g, "_");
}

function matchFirst(value: string, pattern: RegExp) {
  return value.match(pattern)?.[1]?.trim() ?? "";
}

function firstString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function compactValues(values: ExtractedFieldMap) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== "" && value !== undefined));
}

function pickFields(values: ExtractedFieldMap, fields: readonly string[]) {
  return Object.fromEntries(fields.map((field) => [field, values[field] ?? ""]));
}

function parseJsonObject(content: string) {
  const trimmed = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error("DeepSeek response không phải JSON object hợp lệ.");
  }
}

function normalizeModelFields(value: unknown): ExtractedFieldMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).map(([key, fieldValue]) => [key, stringifyFieldValue(fieldValue)]));
}

function stringifyFieldValue(value: unknown) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, "");
}








