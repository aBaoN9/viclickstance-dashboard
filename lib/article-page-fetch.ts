export type ArticlePageFetchResult = {
  html: string;
  finalUrl: string;
  httpStatus: number;
  contentType: string;
  elapsedMs: number;
  retryCount: number;
  cookieChallengeHandled: boolean;
};

type FetchArticlePageOptions = {
  timeoutMs: number;
  userAgent: string;
  maxHtmlChars?: number;
  maxAttempts?: number;
};

const LAO_DONG_HOST = "laodong.vn";

export async function fetchArticlePage(url: string, options: FetchArticlePageOptions): Promise<ArticlePageFetchResult> {
  const startedAt = Date.now();
  const headers = {
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "vi,en-US;q=0.8,en;q=0.6",
    "User-Agent": options.userAgent
  };

  const maxAttempts = Math.max(1, Math.min(3, options.maxAttempts ?? 1));
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs);
    try {
      let response = await fetch(url, { headers, redirect: "follow", signal: controller.signal });
      let html = await response.text();
      let cookieRetryCount = 0;
      let cookieChallengeHandled = false;

      const challengeCookie = laoDongChallengeCookie(response.url || url, html);
      if (challengeCookie) {
        cookieRetryCount = 1;
        cookieChallengeHandled = true;
        response = await fetch(response.url || url, {
          headers: { ...headers, Cookie: challengeCookie },
          redirect: "follow",
          signal: controller.signal
        });
        html = await response.text();
      }

      if ([408, 425, 429].includes(response.status) || response.status >= 500) {
        throw new Error(`Trang trả về HTTP ${response.status}.`);
      }
      const limitedHtml = html.slice(0, options.maxHtmlChars ?? 250000);
      if (!limitedHtml.trim()) throw new Error("Trang không trả về HTML/text để trích xuất.");
      if (laoDongChallengeCookie(response.url || url, limitedHtml)) {
        throw new Error("Báo Lao Động vẫn yêu cầu xác minh cookie sau lần tải lại.");
      }

      return {
        html: limitedHtml,
        finalUrl: response.url || url,
        httpStatus: response.status,
        contentType: response.headers.get("content-type") ?? "",
        elapsedMs: Date.now() - startedAt,
        retryCount: attempt - 1 + cookieRetryCount,
        cookieChallengeHandled
      };
    } catch (error) {
      lastError = error instanceof DOMException && error.name === "AbortError"
        ? new Error(`Tải bài báo quá thời gian ${Math.ceil(options.timeoutMs / 1000)} giây.`)
        : error;
      if (attempt < maxAttempts) await new Promise((resolve) => setTimeout(resolve, attempt * 700));
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Không tải được trang bài báo.");
}

export function laoDongChallengeCookie(url: string, html: string) {
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
  if (host !== LAO_DONG_HOST && !host.endsWith(`.${LAO_DONG_HOST}`)) return "";
  const value = html.match(/document\.cookie\s*=\s*["']D1N=([A-Za-z0-9_-]+)["']/i)?.[1] ?? "";
  return value ? `D1N=${value}` : "";
}
