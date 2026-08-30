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
};

const LAO_DONG_HOST = "laodong.vn";

export async function fetchArticlePage(url: string, options: FetchArticlePageOptions): Promise<ArticlePageFetchResult> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs);
  const headers = {
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "vi,en-US;q=0.8,en;q=0.6",
    "User-Agent": options.userAgent
  };

  try {
    let response = await fetch(url, { headers, redirect: "follow", signal: controller.signal });
    let html = await response.text();
    let retryCount = 0;
    let cookieChallengeHandled = false;

    const challengeCookie = laoDongChallengeCookie(response.url || url, html);
    if (challengeCookie) {
      retryCount = 1;
      cookieChallengeHandled = true;
      response = await fetch(response.url || url, {
        headers: { ...headers, Cookie: challengeCookie },
        redirect: "follow",
        signal: controller.signal
      });
      html = await response.text();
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
      retryCount,
      cookieChallengeHandled
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error(`Tải bài báo quá thời gian ${Math.ceil(options.timeoutMs / 1000)} giây.`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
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
