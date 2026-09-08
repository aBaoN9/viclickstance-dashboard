import { requireApiProfile } from "@/lib/api-auth";
import { fetchArticlePage } from "@/lib/article-page-fetch";
import { estimatedArticleWordCount, normalizeBodyExcerpt } from "@/lib/collection-excerpt";
import { OFFICIAL_SOURCES } from "@/lib/viclickstance-schema";

export const runtime = "nodejs";
export const maxDuration = 60;

const DEEPSEEK_TOTAL_BUDGET_MS = 54000;
const DEEPSEEK_PRIMARY_TIMEOUT_MS = 32000;
const DEEPSEEK_RETRY_TIMEOUT_MS = 14000;
const DEEPSEEK_REPAIR_TIMEOUT_MS = 8000;
const EXTRACTION_CACHE_TTL_MS = 10 * 60 * 1000;
const DEEPSEEK_CRAWLER_VERSION = "vcs-deepseek-v1";

const contentFieldKeys = [
  "headlineRaw",
  "leadRaw",
  "bodyExcerptRaw",
  "bodyWordCount",
  "categoryRaw",
  "subcategoryRaw",
  "publishDatetimeRaw",
  "publishDatetimeIso",
  "updatedDatetimeIso",
  "authorRaw",
  "articleType",
  "thumbnailUrl",
  "imageUrl",
  "imageAlt",
  "imageCaption",
  "imageCredit",
  "paywallFlag",
  "sponsoredFlag"
] as const;

type ExtractRequest = {
  url?: string;
  batchSourceId?: string;
  projectCategory?: string;
  collectorId?: string;
  crawlerVersion?: string;
};

type ExtractValues = Record<string, string>;
type AiProvider = "deepseek";
type AiUsage = { promptTokens: number; completionTokens: number; totalTokens: number };
type AiAttempt = { provider: AiProvider; model: string; ok: boolean; elapsedMs: number; error?: string; usage?: AiUsage };
type AiExtractionResult = {
  provider: AiProvider;
  model: string;
  values: ExtractValues;
  attempts: AiAttempt[];
  usage: AiUsage;
  cacheHit?: boolean;
};
type ArticleSnapshot = {
  html: string;
  text: string;
  metadata: ExtractValues;
  finalUrl: string;
  httpStatus: number;
  contentType: string;
  elapsedMs: number;
  retryCount: number;
  cookieChallengeHandled: boolean;
};

const extractionCache = new Map<string, { expiresAt: number; result: AiExtractionResult }>();
const inFlightExtractions = new Map<string, Promise<AiExtractionResult>>();

const extractionSchema = {
  type: "object",
  properties: {
    headline_raw: { type: "string" },
    lead_raw: { type: "string" },
    body_excerpt_raw: { type: "string" },
    category_raw: { type: "string" },
    subcategory_raw: { type: "string" },
    publish_datetime_raw: { type: "string" },
    publish_datetime_iso: { type: "string" },
    updated_datetime_iso: { type: "string" },
    author_raw: { type: "string" },
    article_type: { type: "string" },
    thumbnail_url: { type: "string" },
    image_alt: { type: "string" },
    image_caption: { type: "string" },
    image_credit: { type: "string" },
    sponsored_flag: { type: "string" },
    paywall_flag: { type: "string" }
  }
};

export async function POST(request: Request) {
  const startedAt = Date.now();
  const auth = await requireApiProfile(request, ["PROJECT_MANAGER", "STUDENT_LEADER", "COLLECTION_MEMBER"]);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => ({})) as ExtractRequest;
  const normalizedUrl = normalizeArticleUrl(body.url ?? "");
  const detectedSource = OFFICIAL_SOURCES.find((source) => normalizedUrl.toLowerCase().includes(source.domain.toLowerCase()));
  const requestDatetime = new Date().toISOString();
  const requesterCode = getProfileCode(auth.profile.full_name, auth.profile.email);
  const collectorId = auth.profile.role === "COLLECTION_MEMBER" ? requesterCode || body.collectorId || "C01" : body.collectorId || requesterCode || "C01";

  if (!normalizedUrl) {
    return Response.json({ success: false, mode: "validation", values: {}, filledFields: [], warnings: ["URL bài viết chưa hợp lệ."], elapsedMs: Date.now() - startedAt }, { status: 400 });
  }

  const safeValues: ExtractValues = {
    articleUrl: normalizedUrl,
    requestedUrl: normalizedUrl,
    canonicalUrl: normalizedUrl,
    finalUrl: normalizedUrl,
    requestDatetime,
    crawlDatetimeIso: requestDatetime,
    language: "vi",
    articleType: "article",
    timezone: "Asia/Ho_Chi_Minh",
    pageStatus: "valid",
    articleHttpStatus: "200",
    crawlHttpStatus: "200",
    retryCount: "0",
    contentType: "text/html",
    elapsedMs: String(Date.now() - startedAt),
    crawlerVersion: body.crawlerVersion || DEEPSEEK_CRAWLER_VERSION,
    collectorId,
    projectCategory: body.projectCategory || ""
  };

  const warnings: string[] = [];
  if (detectedSource) {
    safeValues.sourceId = detectedSource.id;
    safeValues.sourceName = detectedSource.name;
    safeValues.sourceDomain = detectedSource.domain;
  } else {
    warnings.push("Domain chưa khớp danh mục nguồn đã duyệt, cần kiểm tra thủ công.");
  }

  if (detectedSource && body.batchSourceId && detectedSource.id !== body.batchSourceId) {
    return Response.json({
      success: false,
      mode: "validation",
      values: safeValues,
      filledFields: [],
      warnings: [`URL thuộc ${detectedSource.id} - ${detectedSource.name}, không thuộc ${body.batchSourceId}. Batch có thể đang dùng danh mục nguồn cũ; chưa tiếp tục trích xuất để tránh lưu sai source_id.`],
      elapsedMs: Date.now() - startedAt
    }, { status: 409 });
  }

  let mode = "safe-url-metadata";
  let model = "";
  let aiResult: AiExtractionResult | null = null;
  let snapshot: ArticleSnapshot | null = null;
  let aiError = "";

  try {
    snapshot = await fetchArticleSnapshot(normalizedUrl);
    safeValues.retryCount = String(snapshot.retryCount);
    if (snapshot.cookieChallengeHandled) warnings.push("Báo Lao Động yêu cầu cookie D1N; hệ thống đã tự tải lại trang thành công.");
    aiResult = await extractWithDeepSeekCached({
      url: normalizedUrl,
      finalUrl: snapshot.finalUrl,
      requestedProjectCategory: body.projectCategory || "",
      detectedSource: detectedSource ? `${detectedSource.id} - ${detectedSource.name} - ${detectedSource.domain}` : "",
      metadata: snapshot.metadata,
      articleText: snapshot.text,
      startedAt
    });
    model = aiResult.model;
    mode = "deepseek-ai";
    safeValues.crawlerVersion = `${DEEPSEEK_CRAWLER_VERSION}:${aiResult.model}`;
    const imageUrl = firstString(aiResult.values.thumbnail_url, aiResult.values.image_url, snapshot.metadata.og_image, snapshot.metadata.twitter_image);
    const publishIso = normalizeDate(firstString(aiResult.values.publish_datetime_iso, aiResult.values.publish_datetime_raw, snapshot.metadata.article_published_time, snapshot.metadata.pubdate, snapshot.metadata.publishdate, snapshot.metadata.date));
    const updatedIso = normalizeDate(firstString(aiResult.values.updated_datetime_iso, snapshot.metadata.article_modified_time, snapshot.metadata.lastmod));

    const headlineRaw = firstString(aiResult.values.headline_raw, snapshot.metadata.og_title, snapshot.metadata.twitter_title, snapshot.metadata.title);
    const leadRaw = firstString(aiResult.values.lead_raw, snapshot.metadata.description, snapshot.metadata.og_description, snapshot.metadata.twitter_description);
    const bodyExcerptRaw = normalizeBodyExcerpt(firstString(aiResult.values.body_excerpt_raw, snapshot.text), { headline: headlineRaw, lead: leadRaw });
    const bodyWordCount = estimatedArticleWordCount(aiResult.values.body_word_count, snapshot.text);
    if (bodyExcerptRaw && bodyExcerptRaw.length < 500) warnings.push(`body_excerpt_raw chỉ có ${bodyExcerptRaw.length} ký tự; cần kiểm tra bài có thực sự ngắn hay bộ trích xuất bỏ sót nội dung.`);

    Object.assign(safeValues, compactValues({
      canonicalUrl: firstString(snapshot.metadata.canonical_url, snapshot.metadata.og_url, aiResult.values.canonical_url, snapshot.finalUrl, normalizedUrl),
      finalUrl: firstString(snapshot.finalUrl, aiResult.values.final_url, normalizedUrl),
      headlineRaw,
      leadRaw,
      bodyExcerptRaw,
      bodyWordCount: String(bodyWordCount),
      categoryRaw: firstString(aiResult.values.category_raw, snapshot.metadata.article_section, snapshot.metadata.section),
      subcategoryRaw: firstString(aiResult.values.subcategory_raw),
      publishDatetimeRaw: firstString(aiResult.values.publish_datetime_raw, snapshot.metadata.article_published_time, snapshot.metadata.pubdate, snapshot.metadata.publishdate, snapshot.metadata.date),
      publishDatetimeIso: publishIso,
      updatedDatetimeIso: updatedIso,
      authorRaw: sanitizeAuthorRaw(firstString(aiResult.values.author_raw, snapshot.metadata.author, snapshot.metadata.article_author), detectedSource),
      articleType: firstString(aiResult.values.article_type, snapshot.metadata.og_type, "article"),
      thumbnailUrl: imageUrl,
      imageUrl,
      imageAlt: firstString(aiResult.values.image_alt, snapshot.metadata.og_image_alt),
      imageCaption: firstString(aiResult.values.image_caption),
      imageCredit: firstString(aiResult.values.image_credit),
      paywallFlag: normalizeFlag(firstString(aiResult.values.paywall_flag), snapshot.html, ["paywall", "đăng nhập", "subscriber"]),
      sponsoredFlag: normalizeFlag(firstString(aiResult.values.sponsored_flag), snapshot.text + " " + snapshot.html, ["tài trợ", "quảng cáo", "advertorial", "doanh nghiệp tự giới thiệu"]),
      contentType: firstString(snapshot.contentType, "text/html"),
      articleHttpStatus: String(snapshot.httpStatus || 200),
      crawlHttpStatus: String(snapshot.httpStatus || 200),
      elapsedMs: String(snapshot.elapsedMs)
    }));
  } catch (error) {
    aiError = error instanceof Error ? error.message : "Lỗi không xác định";
    warnings.push(`AI chưa trích xuất được nội dung: ${aiError}.`);
  }

  if (!aiResult) warnings.push("Có thể thử lại sau hoặc nhập tay các field còn thiếu.");
  const filledFields = Object.entries(safeValues).filter(([, value]) => value !== "" && value !== undefined).map(([field]) => field);
  const contentFilledFields = contentFieldKeys.filter((field) => Boolean(safeValues[field]));
  const technicalFilledFields = filledFields.filter((field) => !contentFieldKeys.includes(field as (typeof contentFieldKeys)[number]));
  const aiSuccess = Boolean(aiResult && contentFilledFields.length > 0);
  const elapsedMs = Date.now() - startedAt;

  console.info("[collection-extract]", JSON.stringify({
    mode,
    aiSuccess,
    requester: collectorId,
    provider: aiResult?.provider,
    model: aiResult?.model,
    attempts: aiResult?.attempts,
    usage: aiResult?.usage,
    cacheHit: aiResult?.cacheHit ?? false,
    sourceId: detectedSource?.id ?? "UNKNOWN",
    contentFilledCount: contentFilledFields.length,
    technicalFilledCount: technicalFilledFields.length,
    elapsedMs,
    error: aiError || undefined
  }));

  return Response.json({
    success: true,
    aiSuccess,
    mode,
    model,
    provider: aiResult?.provider ?? "",
    attempts: aiResult?.attempts ?? [],
    usage: aiResult?.usage ?? emptyUsage(),
    cacheHit: aiResult?.cacheHit ?? false,
    values: safeValues,
    filledFields,
    contentFilledFields,
    technicalFilledFields,
    warnings,
    elapsedMs
  });

}
type DeepSeekExtractionInput = { url: string; finalUrl: string; requestedProjectCategory: string; detectedSource: string; metadata: ExtractValues; articleText: string; startedAt: number };

async function extractWithDeepSeekCached(input: DeepSeekExtractionInput) {
  const cacheKey = [input.url, input.requestedProjectCategory, input.detectedSource].join("|");
  const cached = extractionCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return { ...cached.result, attempts: [], usage: emptyUsage(), cacheHit: true };
  if (cached) extractionCache.delete(cacheKey);

  const activeRequest = inFlightExtractions.get(cacheKey);
  if (activeRequest) return { ...(await activeRequest), attempts: [], usage: emptyUsage(), cacheHit: true };

  const requestPromise = runDeepSeekExtraction(input)
    .then((result) => {
      extractionCache.set(cacheKey, { expiresAt: Date.now() + EXTRACTION_CACHE_TTL_MS, result });
      return result;
    })
    .finally(() => inFlightExtractions.delete(cacheKey));
  inFlightExtractions.set(cacheKey, requestPromise);
  return requestPromise;
}

async function runDeepSeekExtraction(input: DeepSeekExtractionInput): Promise<AiExtractionResult> {
  const attempts: AiAttempt[] = [];
  const deepSeekKey = process.env.DEEPSEEK_API_KEY;
  if (!deepSeekKey) throw new Error("Chưa cấu hình DEEPSEEK_API_KEY.");
  const deepSeekModel = process.env.DEEPSEEK_MODEL || "deepseek-v4-flash";
  const deepSeekBaseUrl = trimTrailingSlash(process.env.DEEPSEEK_API_BASE_URL || "https://api.deepseek.com");
  const configuredTimeoutMs = Number(process.env.DEEPSEEK_TIMEOUT_MS || 0) || DEEPSEEK_PRIMARY_TIMEOUT_MS;
  const primaryTimeoutMs = clamp(configuredTimeoutMs, 12000, DEEPSEEK_PRIMARY_TIMEOUT_MS);
  const contents: string[] = [];

  const primaryResponse = await requestAiChat({
    provider: "deepseek",
    apiKey: deepSeekKey,
    baseUrl: deepSeekBaseUrl,
    model: deepSeekModel,
    messages: buildExtractionMessages(input),
    timeoutMs: remainingAiBudget(input.startedAt, primaryTimeoutMs)
  });
  contents.push(primaryResponse.content);
  const primaryValues = tryParseModelValues(primaryResponse.content);
  attempts.push({
    provider: "deepseek",
    model: deepSeekModel,
    ok: Boolean(primaryValues),
    elapsedMs: primaryResponse.elapsedMs,
    error: primaryValues ? undefined : "Phản hồi chính chưa phải JSON sử dụng được.",
    usage: primaryResponse.usage
  });
  if (primaryValues) return { provider: "deepseek", model: deepSeekModel, values: primaryValues, attempts, usage: sumUsage(attempts) };

  const retryResponse = await requestAiChat({
    provider: "deepseek",
    apiKey: deepSeekKey,
    baseUrl: deepSeekBaseUrl,
    model: deepSeekModel,
    messages: buildDeepSeekRetryMessages(input),
    timeoutMs: remainingAiBudget(input.startedAt, DEEPSEEK_RETRY_TIMEOUT_MS)
  });
  contents.push(retryResponse.content);
  const retryValues = tryParseModelValues(retryResponse.content);
  attempts.push({
    provider: "deepseek",
    model: deepSeekModel,
    ok: Boolean(retryValues),
    elapsedMs: retryResponse.elapsedMs,
    error: retryValues ? undefined : "Phản hồi thử lại chưa phải JSON sử dụng được.",
    usage: retryResponse.usage
  });
  if (retryValues) return { provider: "deepseek", model: deepSeekModel, values: retryValues, attempts, usage: sumUsage(attempts) };

  const repairResponse = await requestAiChat({
    provider: "deepseek",
    apiKey: deepSeekKey,
    baseUrl: deepSeekBaseUrl,
    model: deepSeekModel,
    timeoutMs: remainingAiBudget(input.startedAt, DEEPSEEK_REPAIR_TIMEOUT_MS),
    messages: [
      {
        role: "system",
        content: "Bạn chỉ sửa định dạng. Trả về đúng một JSON object hợp lệ, không markdown, không giải thích. Field không có dữ liệu để chuỗi rỗng."
      },
      {
        role: "user",
        content: `Chuyển nội dung sau thành JSON object hợp lệ cho các field: headline_raw, lead_raw, body_excerpt_raw, body_word_count, category_raw, subcategory_raw, publish_datetime_raw, publish_datetime_iso, updated_datetime_iso, author_raw, article_type, thumbnail_url, image_url, image_alt, image_caption, image_credit, paywall_flag, sponsored_flag.

Nội dung cần sửa:
${contents.join("\n\n---\n\n").slice(0, 9000)}`
      }
    ]
  });
  const repairValues = tryParseModelValues(repairResponse.content);
  attempts.push({
    provider: "deepseek",
    model: deepSeekModel,
    ok: Boolean(repairValues),
    elapsedMs: repairResponse.elapsedMs,
    error: repairValues ? undefined : "Phản hồi sửa JSON vẫn chưa sử dụng được.",
    usage: repairResponse.usage
  });
  if (repairValues) return { provider: "deepseek", model: deepSeekModel, values: repairValues, attempts, usage: sumUsage(attempts) };
  throw new Error("DeepSeek trả dữ liệu chưa đúng định dạng JSON sau 3 lần thử.");
}

function buildExtractionMessages(input: DeepSeekExtractionInput) {
  const messages = [
    {
      role: "system",
      content: "Bạn là bộ trích xuất metadata cho role Thu thập dữ liệu của ViClickStance. Chỉ đọc thông tin hiển thị trong bài báo, không dịch, không viết lại tiêu đề, không suy diễn. Trả về JSON object hợp lệ duy nhất. Không thêm giải thích ngoài JSON."
    },
    { role: "user", content: buildDeepSeekPrompt(input) }
  ];
  return messages;
}

function buildDeepSeekRetryMessages(input: DeepSeekExtractionInput) {
  return [
    {
      role: "system",
      content: "Bạn là bộ trích xuất metadata. Bắt buộc chỉ trả về một JSON object hợp lệ. Không markdown, không chú thích, không văn bản ngoài JSON."
    },
    {
      role: "user",
      content: `Trích xuất lại bài báo này. Field không thấy thì để chuỗi rỗng. author_raw không được là tên nguồn báo.
URL: ${input.url}
Final URL: ${input.finalUrl}
Nguồn: ${input.detectedSource || ""}
Category cố định: ${input.requestedProjectCategory || ""}
Metadata: ${JSON.stringify(input.metadata).slice(0, 1800)}
Nội dung: ${input.articleText.slice(0, 2500)}

JSON keys bắt buộc: headline_raw, lead_raw, body_excerpt_raw, body_word_count, category_raw, subcategory_raw, publish_datetime_raw, publish_datetime_iso, updated_datetime_iso, author_raw, article_type, thumbnail_url, image_url, image_alt, image_caption, image_credit, paywall_flag, sponsored_flag.`
    }
  ];
}

async function requestAiChat(input: { provider: AiProvider; apiKey?: string; baseUrl: string; model: string; messages: Array<{ role: string; content: string }>; timeoutMs: number }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), input.timeoutMs);
  const startedAt = Date.now();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (input.apiKey) headers.Authorization = `Bearer ${input.apiKey}`;
  const response = await fetch(`${input.baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: input.model,
      messages: input.messages,
      response_format: { type: "json_object" },
      temperature: 0,
      max_tokens: Number(process.env.DEEPSEEK_MAX_TOKENS || 1600),
      thinking: { type: "disabled" }
    }),
    signal: controller.signal
  }).catch((error) => {
    if (error instanceof DOMException && error.name === "AbortError") throw new Error(`${providerLabel(input.provider)} phản hồi quá thời gian.`);
    throw error;
  }).finally(() => clearTimeout(timeout));
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof payload?.error?.message === "string" ? payload.error.message : `${providerLabel(input.provider)} HTTP ${response.status}`;
    throw new Error(detail);
  }
  const usage = normalizeUsage(payload?.usage);
  return {
    content: typeof payload?.choices?.[0]?.message?.content === "string" ? payload.choices[0].message.content : "{}",
    usage,
    elapsedMs: Date.now() - startedAt
  };
}
function buildDeepSeekPrompt(input: { url: string; finalUrl: string; requestedProjectCategory: string; detectedSource: string; metadata: ExtractValues; articleText: string }) {
  return `Trích xuất thông tin bài báo tiếng Việt theo Data Collection Guideline.

Yêu cầu bắt buộc:
- Output JSON object duy nhất, không markdown.
- Dùng snake_case đúng tên field.
- Field không tìm thấy để chuỗi rỗng "".
- headline_raw phải là tiêu đề gốc đúng như bài báo, không sửa chữ.
- lead_raw là sapo/đoạn mở đầu nếu có.
- body_excerpt_raw phải chép nguyên văn 500–1.000 ký tự đầu của phần thân bài. Không tóm tắt, không diễn đạt lại, không lấy menu, breadcrumb, caption ảnh, bài liên quan hoặc phần lặp lại lead_raw. Nếu toàn bộ thân bài ngắn hơn 500 ký tự thì lấy toàn bộ phần có thật.
- body_word_count là số từ ước tính của toàn bộ nội dung bài, không phải số từ riêng của body_excerpt_raw.
- publish_datetime_iso và updated_datetime_iso dùng ISO-8601 nếu xác định được.
- paywall_flag và sponsored_flag dùng "0" hoặc "1"; nếu nghi ngờ nhưng chưa chắc ghi "review".
- author_raw chỉ lấy byline/tác giả/đơn vị đăng hiển thị cạnh bài, ví dụ tên người, "Ban Thời sự", "Theo Reuters".
- Không điền author_raw bằng tên website/nguồn báo chính thức như VnExpress, Tuổi Trẻ, Thanh Niên, Dân trí, VietnamNet. Nếu chỉ thấy tên báo thì để author_raw = "".
- Không tự đặt raw_id, collector_id, crawl_batch_id, source_id, source_name, source_domain, image_file_name, html_file_name.

Các field được phép trích xuất:
headline_raw, lead_raw, body_excerpt_raw, body_word_count, category_raw, subcategory_raw, publish_datetime_raw, publish_datetime_iso, updated_datetime_iso, author_raw, article_type, thumbnail_url, image_url, image_alt, image_caption, image_credit, paywall_flag, sponsored_flag.

URL yêu cầu: ${input.url}
Final URL: ${input.finalUrl}
Nguồn chính thức phát hiện: ${input.detectedSource || "chưa khớp"}
Project category cố định của batch: ${input.requestedProjectCategory || ""}

Metadata sơ bộ:
${JSON.stringify(input.metadata, null, 2)}

Nội dung bài đã rút gọn:
${input.articleText.slice(0, Number(process.env.DEEPSEEK_PROMPT_TEXT_CHARS || 3500))}`;
}

async function fetchArticleSnapshot(url: string): Promise<ArticleSnapshot> {
  const articleFetchTimeoutMs = Math.max(Number(process.env.ARTICLE_FETCH_TIMEOUT_MS || 0) || 15000, 15000);
  const page = await fetchArticlePage(url, {
    timeoutMs: articleFetchTimeoutMs,
    maxAttempts: 3,
    userAgent: "Mozilla/5.0 (compatible; ViClickStanceAIExtract/0.1; +data-collection)"
  });
  return { ...page, text: htmlToReadableText(page.html), metadata: extractHtmlMetadata(page.html) };
}

function normalizeArticleUrl(value: string) {
  try {
    const url = new URL(value.trim());
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return "";
  }
}

function firstString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function compactValues(values: ExtractValues) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== "" && value !== undefined));
}

function normalizeDate(value: string) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function excerptFromMarkdown(markdown: string) {
  return markdown.replace(/\s+/g, " ").trim().slice(0, 1000);
}

function wordCount(value: string) {
  return value ? String(value.trim().split(/\s+/).filter(Boolean).length) : "";
}

function normalizeFlag(explicitValue: string, haystack: string, keywords: string[]) {
  const normalized = explicitValue.toLowerCase();
  if (["true", "yes", "1", "có"].includes(normalized)) return "true";
  if (["false", "no", "0", "không"].includes(normalized)) return "false";
  return keywords.some((keyword) => haystack.toLowerCase().includes(keyword)) ? "review" : "false";
}
function normalizeComparableText(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

function sanitizeAuthorRaw(value: string, detectedSource?: { id: string; name: string; domain: string }) {
  const author = value.trim();
  if (!author) return "";
  const normalizedAuthor = normalizeComparableText(author.replace(/^(theo|báo|bao|nguồn|nguon)\s+/i, ""));
  const blockedValues = OFFICIAL_SOURCES.flatMap((source) => [source.id, source.name, source.domain, source.domain.replace(/^www\./, "").replace(/\.(vn|net|com)$/i, "")]);
  if (detectedSource) blockedValues.push(detectedSource.id, detectedSource.name, detectedSource.domain);
  const isSourceName = blockedValues.some((blocked) => {
    const normalizedBlocked = normalizeComparableText(blocked);
    return normalizedBlocked && normalizedAuthor === normalizedBlocked;
  });
  return isSourceName ? "" : author;
}

function tryParseModelValues(content: string) {
  try {
    const parsed = normalizeModelFields(parseJsonObject(content));
    return Object.values(parsed).some((value) => value.trim()) ? parsed : null;
  } catch {
    return null;
  }
}

function normalizeUsage(value: unknown): AiUsage {
  if (!value || typeof value !== "object") return emptyUsage();
  const usage = value as Record<string, unknown>;
  const promptTokens = numberValue(usage.prompt_tokens);
  const completionTokens = numberValue(usage.completion_tokens);
  return {
    promptTokens,
    completionTokens,
    totalTokens: numberValue(usage.total_tokens) || promptTokens + completionTokens
  };
}

function sumUsage(attempts: AiAttempt[]) {
  return attempts.reduce((total, attempt) => ({
    promptTokens: total.promptTokens + (attempt.usage?.promptTokens ?? 0),
    completionTokens: total.completionTokens + (attempt.usage?.completionTokens ?? 0),
    totalTokens: total.totalTokens + (attempt.usage?.totalTokens ?? 0)
  }), emptyUsage());
}

function emptyUsage(): AiUsage {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
}

function numberValue(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function remainingAiBudget(startedAt: number, desiredMs: number) {
  const remainingMs = DEEPSEEK_TOTAL_BUDGET_MS - (Date.now() - startedAt);
  if (remainingMs < 1500) throw new Error("AI chưa hoàn tất trong giới hạn xử lý hiện tại.");
  return Math.max(1000, Math.min(desiredMs, remainingMs));
}

function providerLabel(provider: AiProvider) {
  return provider === "deepseek" ? "DeepSeek" : "AI";
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Lỗi không xác định";
}

function getProfileCode(fullName: string | null, email: string | null) {
  const nameCode = fullName?.match(/^[A-Z]\d{2}/)?.[0];
  const emailCode = email?.match(/^([a-z]\d{2})@/i)?.[1]?.toUpperCase();
  return nameCode ?? emailCode ?? null;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function extractHtmlMetadata(html: string): ExtractValues {
  const metadata: ExtractValues = {};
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
  const attrs: ExtractValues = {};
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

function normalizeModelFields(value: unknown): ExtractValues {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).map(([key, fieldValue]) => [key, stringifyFieldValue(fieldValue)]));
}

function stringifyFieldValue(value: unknown) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function normalizeMetaKey(key: string) {
  return key.replace(/[:.-]/g, "_");
}

function matchFirst(value: string, pattern: RegExp) {
  return value.match(pattern)?.[1]?.trim() ?? "";
}

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, "");
}















