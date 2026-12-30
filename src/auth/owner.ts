import {
  authorizationErrorRedirect,
  type AuthRequest,
  type OAuthHelpers
} from "@cloudflare/workers-oauth-provider";

type AuthEnv = {
  PLUGIN_DB: D1Database;
  OWNER_ACCESS_CODE: string;
  OAUTH_PROVIDER?: OAuthHelpers;
};

type PendingAuthorization = { oauthRequest: AuthRequest };
const CSRF_COOKIE = "__Host-POSTLAIN_OWNER_CSRF";
const TTL_SECONDS = 600;
const encoder = new TextEncoder();

function randomToken(bytes = 32): string {
  const value = crypto.getRandomValues(new Uint8Array(bytes));
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replaceAll("+", "-").replaceAll("/", "_");
}

async function hash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: string): boolean {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

async function attemptKey(ip: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(ip || "unknown"));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function cookieValue(request: Request, name: string): string | undefined {
  for (const item of (request.headers.get("cookie") ?? "").split(";")) {
    const index = item.indexOf("=");
    if (index >= 0 && item.slice(0, index).trim() === name) return item.slice(index + 1).trim();
  }
  return undefined;
}

function cookie(name: string, value: string, maxAge: number): string {
  return name + "=" + value + "; Path=/; Max-Age=" + maxAge + "; HttpOnly; Secure; SameSite=Lax";
}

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
  headers.set("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  return new Response(
    "<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>" +
    escapeHtml(title) + "</title><style>:root{color-scheme:dark;font-family:Inter,system-ui;background:#08090d;color:#f5f5f7}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}main{width:min(100%,440px);padding:32px;border:1px solid #292b35;border-radius:20px;background:#11131a}h1{font-size:22px;margin:0 0 12px}p,small{color:#b8bac5;line-height:1.6}input{width:100%;padding:14px;border:1px solid #343744;border-radius:10px;background:#090b11;color:white;font:inherit;margin:12px 0}button{width:100%;padding:13px;border:0;border-radius:10px;background:#f3f4f7;color:#101116;font-weight:650;font-size:15px;cursor:pointer}.secondary{margin-top:10px;background:#242733;color:#f3f4f7}small{display:block;margin-top:18px}</style></head><body><main><h1>" +
    escapeHtml(title) + "</h1>" + body + "</main></body></html>",
    { status, headers }
  );
}

function scopes(request: AuthRequest): string[] {
  return Array.isArray(request.scope) ? request.scope : [];
}

async function begin(request: Request, env: AuthEnv): Promise<Response> {
  try {
    const oauth = env.OAUTH_PROVIDER;
    if (!oauth) return page("Authorization unavailable", "<p>The OAuth provider is not ready.</p>", 503);
    const oauthRequest = await oauth.parseAuthRequest(request);
    if (!oauthRequest.clientId) return page("Invalid request", "<p>The authorization request is incomplete.</p>", 400);
    const state = randomToken();
    const csrf = randomToken();
    const now = Math.floor(Date.now() / 1000);
    await env.PLUGIN_DB.prepare("DELETE FROM owner_auth_requests WHERE expires_at < ?").bind(now).run();
    await env.PLUGIN_DB.prepare(
      "INSERT INTO owner_auth_requests(state_hash,request_json,csrf_hash,created_at,expires_at) VALUES(?,?,?,?,?)"
    ).bind(await hash(state), JSON.stringify({ oauthRequest } satisfies PendingAuthorization), await hash(csrf), now, now + TTL_SECONDS).run();

    const requested = scopes(oauthRequest);
    const scopeList = requested.length
      ? "<ul>" + requested.map((scope) => "<li>" + escapeHtml(scope) + "</li>").join("") + "</ul>"
      : "<p>Basic access to POSTLAIN Plugin.</p>";
    const body = "<p>Enter the private owner access code to connect this ChatGPT client.</p>" + scopeList +
      "<form method='post' action='/authorize'>" +
      "<input type='hidden' name='state' value='" + state + "'>" +
      "<input type='hidden' name='csrf' value='" + csrf + "'>" +
      "<input type='password' name='access_code' autocomplete='current-password' required maxlength='256' placeholder='Owner access code'>" +
      "<button type='submit' name='decision' value='allow'>Authorize ChatGPT</button>" +
      "<button class='secondary' type='submit' name='decision' value='deny'>Cancel</button></form>" +
      "<small>Personal owner-only access. POSTLAIN does not request or use a Google account.</small>";
    return page("Connect POSTLAIN Plugin", body, 200, { "set-cookie": cookie(CSRF_COOKIE, csrf, TTL_SECONDS) });
  } catch (error) {
    const redirectTo = (error as { redirectTo?: string }).redirectTo;
    if (redirectTo) return Response.redirect(redirectTo, 302);
    return page("Authorization unavailable", "<p>Return to ChatGPT and try again.</p>", 400);
  }
}

async function decide(request: Request, env: AuthEnv): Promise<Response> {
  const form = await request.formData();
  const state = String(form.get("state") ?? "");
  const csrf = String(form.get("csrf") ?? "");
  const decision = String(form.get("decision") ?? "");
  const accessCode = String(form.get("access_code") ?? "");
  const clearCsrf = cookie(CSRF_COOKIE, "", 0);
  if (!state || !csrf || !constantTimeEqual(csrf, cookieValue(request, CSRF_COOKIE) ?? "") || !["allow", "deny"].includes(decision)) {
    return page("Invalid authorization", "<p>The request expired or could not be verified.</p>", 400, { "set-cookie": clearCsrf });
  }

  const now = Math.floor(Date.now() / 1000);
  const pending = await env.PLUGIN_DB.prepare(
    "UPDATE owner_auth_requests SET csrf_hash='consumed' WHERE state_hash=? AND csrf_hash=? AND expires_at>? RETURNING request_json"
  ).bind(await hash(state), await hash(csrf), now).first<{ request_json: string }>();
  if (!pending) return page("Authorization expired", "<p>Return to ChatGPT and start again.</p>", 400, { "set-cookie": clearCsrf });

  const { oauthRequest } = JSON.parse(pending.request_json) as PendingAuthorization;
  if (decision === "deny") {
    await env.PLUGIN_DB.prepare("DELETE FROM owner_auth_requests WHERE state_hash=?").bind(await hash(state)).run();
    return Response.redirect(authorizationErrorRedirect(oauthRequest, "access_denied", "The owner denied access."), 302);
  }

  if (!env.OWNER_ACCESS_CODE || env.OWNER_ACCESS_CODE.length < 24 || accessCode.length > 256) {
    return page("Owner authentication unavailable", "<p>The owner access code is not configured securely.</p>", 503, { "set-cookie": clearCsrf });
  }

  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const subjectHash = await attemptKey(ip, env.OWNER_ACCESS_CODE);
  const attempt = await env.PLUGIN_DB.prepare(
    "SELECT blocked_until FROM owner_auth_attempts WHERE subject_hash=?"
  ).bind(subjectHash).first<{ blocked_until: number }>();
  if (attempt && attempt.blocked_until > now) {
    return page("Temporarily locked", "<p>Too many failed attempts. Wait 15 minutes, then start a new authorization request.</p>", 429, { "retry-after": String(attempt.blocked_until - now), "set-cookie": clearCsrf });
  }

  const [expectedHash, suppliedHash] = await Promise.all([hash(env.OWNER_ACCESS_CODE), hash(accessCode)]);
  if (!constantTimeEqual(expectedHash, suppliedHash)) {
    await env.PLUGIN_DB.prepare(
      "INSERT INTO owner_auth_attempts(subject_hash,window_started_at,attempts,blocked_until) VALUES(?,?,1,0) " +
      "ON CONFLICT(subject_hash) DO UPDATE SET " +
      "attempts=CASE WHEN window_started_at<=? THEN 1 ELSE attempts+1 END, " +
      "window_started_at=CASE WHEN window_started_at<=? THEN excluded.window_started_at ELSE window_started_at END, " +
      "blocked_until=CASE WHEN (CASE WHEN window_started_at<=? THEN 1 ELSE attempts+1 END)>=5 THEN ? ELSE blocked_until END"
    ).bind(subjectHash, now, now - 600, now - 600, now - 600, now + 900).run();
    return page("Access code not accepted", "<p>The code was incorrect. Return to ChatGPT and start a fresh authorization request.</p>", 403, { "set-cookie": clearCsrf });
  }

  await env.PLUGIN_DB.prepare("DELETE FROM owner_auth_attempts WHERE subject_hash=?").bind(subjectHash).run();

  try {
    const oauth = env.OAUTH_PROVIDER;
    if (!oauth) return page("Authorization unavailable", "<p>The OAuth provider is not ready.</p>", 503, { "set-cookie": clearCsrf });
    const completed = await oauth.completeAuthorization({
      metadata: { label: "POSTLAIN Owner" },
      props: { userId: "postlain-owner", role: "owner" },
      request: oauthRequest,
      scope: scopes(oauthRequest),
      userId: "postlain-owner"
    });
    const headers = new Headers({ location: completed.redirectTo, "cache-control": "no-store" });
    headers.append("set-cookie", clearCsrf);
    return new Response(null, { status: 302, headers });
  } catch {
    return page("Authorization failed", "<p>No connection was created. Return to ChatGPT and try again.</p>", 400, { "set-cookie": clearCsrf });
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
