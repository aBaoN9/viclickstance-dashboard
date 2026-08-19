import { NextResponse } from "next/server";

function getBaseUrl(request: Request) {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (envUrl) return envUrl.startsWith("http") ? envUrl : `https://${envUrl}`;
  return new URL(request.url).origin;
}

function htmlEscape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  const redirectUri = `${getBaseUrl(request)}/api/google/oauth/callback`;

  if (error) return NextResponse.json({ error }, { status: 400 });
  if (!code) return NextResponse.json({ error: "Missing OAuth code." }, { status: 400 });
  if (!clientId || !clientSecret) {
    return NextResponse.json({ error: "Missing GOOGLE_OAUTH_CLIENT_ID or GOOGLE_OAUTH_CLIENT_SECRET." }, { status: 500 });
  }

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code"
    })
  });
  const payload = await response.json() as { refresh_token?: string; access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!response.ok || !payload.refresh_token) {
    return NextResponse.json({
      error: payload.error ?? "token_exchange_failed",
      error_description: payload.error_description ?? "Google did not return a refresh_token. Open /api/google/oauth/start again and approve consent."
    }, { status: 400 });
  }

  const refreshToken = htmlEscape(payload.refresh_token);
  const body = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>ViClickStance Drive OAuth</title>
  <style>
    body { font-family: Inter, Arial, sans-serif; background: #0f172a; color: #e2e8f0; padding: 32px; }
    main { max-width: 880px; margin: 0 auto; background: rgba(15, 23, 42, .84); border: 1px solid rgba(148, 163, 184, .28); border-radius: 24px; padding: 28px; box-shadow: 0 24px 80px rgba(0,0,0,.35); }
    h1 { margin: 0 0 12px; font-size: 28px; }
    p { color: #cbd5e1; line-height: 1.6; }
    code { display: block; white-space: pre-wrap; word-break: break-all; background: #020617; color: #93c5fd; border: 1px solid rgba(147,197,253,.3); border-radius: 16px; padding: 16px; margin: 16px 0; }
    button { border: 0; border-radius: 999px; padding: 12px 18px; background: #2563eb; color: white; font-weight: 700; cursor: pointer; }
    .ok { color: #86efac; font-weight: 700; }
  </style>
</head>
<body>
  <main>
    <h1 class="ok">Đã cấp quyền Drive thành công</h1>
    <p>Copy refresh token dưới đây rồi dán vào biến môi trường <b>GOOGLE_OAUTH_REFRESH_TOKEN</b>. Không gửi token này cho người khác nha.</p>
    <code id="token">${refreshToken}</code>
    <button onclick="navigator.clipboard.writeText(document.getElementById('token').innerText)">Copy token</button>
  </main>
</body>
</html>`;

  return new NextResponse(body, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
