import {
  type AuthRequest,
  type OAuthHelpers
} from "@cloudflare/workers-oauth-provider";

type AuthEnv = { OAUTH_PROVIDER?: OAuthHelpers };

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char] ?? char);
}

function page(title: string, body: string, status = 200, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("referrer-policy", "no-referrer");
  headers.set("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://chatgpt.com https://*.openai.com; base-uri 'none'; frame-ancestors 'none'");
  headers.set("x-content-type-options", "nosniff");
  return new Response(
    "<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>" +
    escapeHtml(title) + "</title><style>:root{color-scheme:dark;font-family:Inter,system-ui;background:#08090d;color:#f5f5f7}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}main{width:min(100%,440px);padding:32px;border:1px solid #292b35;border-radius:20px;background:#11131a}h1{font-size:22px;margin:0 0 12px}p,small{color:#b8bac5;line-height:1.6}button{width:100%;padding:13px;border:0;border-radius:10px;background:#f3f4f7;color:#101116;font-weight:650;font-size:15px;cursor:pointer}.secondary{margin-top:10px;background:#242733;color:#f3f4f7}small{display:block;margin-top:18px}ul{padding-left:22px;color:#d5d6de;line-height:1.8}strong{color:#fff}</style></head><body><main><h1>" +
    escapeHtml(title) + "</h1>" + body + "</main></body></html>", { status, headers }
  );
}

const encoder = new TextEncoder();
const SCOPE_COOKIE_PREFIX = "__Host-POSTLAIN_SCOPE_";
const SCOPE_COOKIE_TTL_SECONDS = 600;

function base64urlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replaceAll("+", "-").replaceAll("/", "_");
}

function base64urlDecode(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length > 8192) {
    throw new Error("Invalid consent scope payload encoding");
  }
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function constantTimeEqual(left: string, right: string): boolean {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let diff = a.length ^ b.length;
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

function readCookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const idx = part.indexOf("=");
    if (idx >= 0 && part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return undefined;
}

async function signPayload(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return base64urlEncode(new Uint8Array(sig));
}

function scopeCookie(name: string, value: string, maxAge: number): string {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`;
}

function partitionConsentCookies(source: Headers): Headers {
  const headers = new Headers(source);
  const cookies = source.getSetCookie();
  if (cookies.length === 0) return headers;

  headers.delete("set-cookie");
  for (let cookie of cookies) {
    cookie = cookie.replace(/;\s*SameSite=Lax\b/i, "; SameSite=None");
    if (!/;\s*SameSite=/i.test(cookie)) cookie += "; SameSite=None";
    if (!/;\s*Partitioned\b/i.test(cookie)) cookie += "; Partitioned";
    headers.append("set-cookie", cookie);
  }
  return headers;
}

function parseScopePayload(payload: string): { cookieName: string; scopes: string[] } {
  const parsed = JSON.parse(new TextDecoder().decode(base64urlDecode(payload))) as {
    cookieName?: unknown;
    scopes?: unknown;
  };
  if (
    typeof parsed.cookieName !== "string" ||
    !new RegExp("^" + SCOPE_COOKIE_PREFIX + "[A-Za-z0-9_-]{20,40}$").test(parsed.cookieName) ||
    !Array.isArray(parsed.scopes) ||
    parsed.scopes.length > 100 ||
    !parsed.scopes.every((scope) => typeof scope === "string" && scope.length > 0 && scope.length <= 200)
  ) {
    throw new Error("Invalid consent scope payload");
  }
  return { cookieName: parsed.cookieName, scopes: [...new Set(parsed.scopes)] };
}

async function begin(request: Request, env: AuthEnv): Promise<Response> {
  try {
    const oauth = env.OAUTH_PROVIDER;
    if (!oauth) return page("Authorization unavailable", "<p>The OAuth provider is not ready.</p>", 503);

    const oauthRequest = await oauth.parseAuthRequest(request);
    const details = await oauth.describeConsent(oauthRequest);
    const consent = await oauth.beginConsent(oauthRequest);

    const cookieName = SCOPE_COOKIE_PREFIX + base64urlEncode(crypto.getRandomValues(new Uint8Array(18)));
    const secret = base64urlEncode(crypto.getRandomValues(new Uint8Array(32)));
    const scopePayload = base64urlEncode(encoder.encode(JSON.stringify({
      cookieName,
      scopes: details.scope
    })));
    const scopeSignature = await signPayload(scopePayload, secret);

    const scopeInputs = details.scope
      .map((scope) => "<input type='hidden' name='scope' value='" + escapeHtml(scope) + "'>")
      .join("");
    const scopeList = details.scope.length
      ? "<ul>" + details.scope.map((scope) => "<li>" + escapeHtml(scope) + "</li>").join("") + "</ul>"
      : "<p>Basic access to POSTLAIN Plugin.</p>";
    const publisher = details.clientDomain
      ? "Published by <strong>" + escapeHtml(details.clientDomain) + "</strong>."
      : "This application registered its own name.";
    const body = "<p>Connect this ChatGPT client to your personal POSTLAIN Plugin.</p>" +
      "<p>" + publisher + " Access will be sent to <strong>" + escapeHtml(details.redirectHost) + "</strong>.</p>" +
      (details.redirectIsLoopback ? "<p><strong>This sends access to an app on your device. Continue only if you started this connection.</strong></p>" : "") +
      "<p>Requested access:</p>" + scopeList +
      "<form method='post' action='/authorize'>" +
      scopeInputs +
      "<input type='hidden' name='handle' value='" + escapeHtml(consent.handle) + "'>" +
      "<input type='hidden' name='scope_payload' value='" + escapeHtml(scopePayload) + "'>" +
      "<input type='hidden' name='scope_sig' value='" + escapeHtml(scopeSignature) + "'>" +
      "<button type='submit' name='decision' value='approve'>Connect POSTLAIN</button>" +
      "<button class='secondary' type='submit' name='decision' value='deny'>Cancel</button></form>" +
      "<small>This approval is tied to this browser and can only be used once.</small>";

    const headers = partitionConsentCookies(consent.headers);
    headers.append("set-cookie", scopeCookie(cookieName, secret, SCOPE_COOKIE_TTL_SECONDS));
    return page("Connect POSTLAIN Plugin", body, 200, headers);
  } catch (error) {
    const redirectTo = (error as { redirectTo?: string }).redirectTo;
    if (redirectTo) return Response.redirect(redirectTo, 302);
    console.error("POSTLAIN OAuth authorization request failed", error);
    return page("Authorization unavailable", "<p>The authorization request could not be validated. Return to ChatGPT and start a new connection.</p>", 400);
  }
}

async function decide(request: Request, env: AuthEnv): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  if (!oauth) return page("Authorization unavailable", "<p>The OAuth provider is not ready.</p>", 503);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return page("Invalid authorization", "<p>The consent form could not be read. Return to ChatGPT and start again.</p>", 400);
  }

  const handle = String(form.get("handle") ?? "");
  const payload = String(form.get("scope_payload") ?? "");
  const signature = String(form.get("scope_sig") ?? "");
  const decision = String(form.get("decision") ?? "");
  if (!handle || handle.length > 512 || !payload || !signature || !["approve", "deny"].includes(decision)) {
    return page("Invalid authorization", "<p>The consent form is incomplete. Return to ChatGPT and start again.</p>", 400);
  }

  let scopeData: { cookieName: string; scopes: string[] };
  try {
    scopeData = parseScopePayload(payload);
  } catch {
    return page("Invalid authorization", "<p>The consent scope record is invalid. Return to ChatGPT and start again.</p>", 400);
  }

  const secret = readCookie(request, scopeData.cookieName) ?? "";
  if (!secret) {
    return page("Invalid authorization", "<p>This consent session could not be verified in this browser. Return to ChatGPT and start again.</p>", 400);
  }
  const expectedSignature = await signPayload(payload, secret);
  if (!constantTimeEqual(expectedSignature, signature)) {
    return page("Invalid authorization", "<p>The consent signature could not be verified. Return to ChatGPT and start again.</p>", 400);
  }

  const clearScopeCookie = scopeCookie(scopeData.cookieName, "", 0);
  try {
    if (decision === "deny") {
      const denied = await oauth.denyConsent(request, handle);
      const headers = new Headers(denied.headers);
      headers.append("set-cookie", clearScopeCookie);
      headers.set("cache-control", "no-store");
      return new Response(null, { status: 302, headers });
    }

    const requestedScopes = new Set(scopeData.scopes);
    const approvedScopes = [...new Set(form.getAll("scope").map(String))]
      .filter((scope) => requestedScopes.has(scope));
    if (approvedScopes.length === 0) {
      return page("Invalid authorization", "<p>No requested access was approved. Return to ChatGPT and start again.</p>", 400, {
        "set-cookie": clearScopeCookie
      });
    }

    const approved = await oauth.approveConsent(request, handle, { scope: approvedScopes });
    const completed = await oauth.completeAuthorization({
      metadata: { label: "POSTLAIN Owner" },
      props: { userId: "postlain-owner", role: "owner" },
      request: approved.request,
      scope: approved.request.scope,
      userId: "postlain-owner"
    });
    const headers = new Headers(approved.headers);
    headers.set("Location", completed.redirectTo);
    headers.set("Cache-Control", "no-store");
    headers.append("set-cookie", clearScopeCookie);
    return new Response(null, { status: 302, headers });
  } catch (error) {
    console.error("POSTLAIN OAuth consent completion failed", error);
    return page(
      "Authorization could not be completed",
      "<p>The authorization request could not be completed safely. Return to ChatGPT and start a new connection.</p>",
      400,
      { "set-cookie": clearScopeCookie }
    );
  }
}

export const OwnerAuthorizationHandler = {
  async fetch(request: Request, env: AuthEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/authorize" && request.method === "GET") return begin(request, env);
    if (url.pathname === "/authorize" && request.method === "POST") return decide(request, env);
    if (url.pathname === "/health") return Response.json({ service: "postlain-plugin", status: "ok" });
    return new Response("Not Found", { status: 404 });
  }
};
