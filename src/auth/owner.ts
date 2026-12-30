import {
  authorizationErrorRedirect,
  type AuthRequest,
  type OAuthHelpers
} from "@cloudflare/workers-oauth-provider";

type AuthEnv = { PLUGIN_DB: D1Database; OAUTH_PROVIDER?: OAuthHelpers };
type PendingAuthorization = { oauthRequest: AuthRequest };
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
    escapeHtml(title) + "</title><style>:root{color-scheme:dark;font-family:Inter,system-ui;background:#08090d;color:#f5f5f7}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}main{width:min(100%,440px);padding:32px;border:1px solid #292b35;border-radius:20px;background:#11131a}h1{font-size:22px;margin:0 0 12px}p,small{color:#b8bac5;line-height:1.6}button{width:100%;padding:13px;border:0;border-radius:10px;background:#f3f4f7;color:#101116;font-weight:650;font-size:15px;cursor:pointer}.secondary{margin-top:10px;background:#242733;color:#f3f4f7}small{display:block;margin-top:18px}</style></head><body><main><h1>" +
    escapeHtml(title) + "</h1>" + body + "</main></body></html>", { status, headers }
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
    await env.PLUGIN_DB.prepare(
      "INSERT INTO owner_auth_requests(state_hash,request_json,csrf_hash,created_at,expires_at) VALUES(?,?,?,?,?)"
    ).bind(await hash(state), JSON.stringify({ oauthRequest } satisfies PendingAuthorization), await hash(csrf), now, now + 300).run();
    const requested = scopes(oauthRequest);
    const scopeList = requested.length
      ? "<ul>" + requested.map((scope) => "<li>" + escapeHtml(scope) + "</li>").join("") + "</ul>"
      : "<p>Basic access to POSTLAIN Plugin.</p>";
    const body = "<p>Connect this ChatGPT client to your personal POSTLAIN Plugin.</p>" + scopeList +
      "<form method='post' action='/authorize'>" +
      "<input type='hidden' name='state' value='" + state + "'>" +
      "<input type='hidden' name='csrf' value='" + csrf + "'>" +
      "<button type='submit' name='decision' value='allow'>Connect POSTLAIN</button>" +
      "<button class='secondary' type='submit' name='decision' value='deny'>Cancel</button></form>" +
      "<small>No password required. OAuth tokens protect access after connection.</small>";
    return page("Connect POSTLAIN Plugin", body);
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
  if (!state || !csrf || !["allow", "deny"].includes(decision)) {
    return page("Invalid authorization", "<p>The request expired or could not be verified.</p>", 400);
  }
  const pending = await env.PLUGIN_DB.prepare(
    "UPDATE owner_auth_requests SET csrf_hash='consumed' WHERE state_hash=? AND csrf_hash=? AND expires_at>? RETURNING request_json"
  ).bind(await hash(state), await hash(csrf), Math.floor(Date.now() / 1000)).first<{ request_json: string }>();
  if (!pending) return page("Authorization expired", "<p>Return to ChatGPT and start again.</p>", 400);
  const { oauthRequest } = JSON.parse(pending.request_json) as PendingAuthorization;
  if (decision === "deny") {
    await env.PLUGIN_DB.prepare("DELETE FROM owner_auth_requests WHERE state_hash=?").bind(await hash(state)).run();
    return Response.redirect(authorizationErrorRedirect(oauthRequest, "access_denied", "The owner denied access."), 302);
  }
  try {
    const oauth = env.OAUTH_PROVIDER;
    if (!oauth) return page("Authorization unavailable", "<p>The OAuth provider is not ready.</p>", 503);
    const completed = await oauth.completeAuthorization({
      metadata: { label: "POSTLAIN Owner" },
      props: { userId: "postlain-owner", role: "owner" },
      request: oauthRequest,
      scope: scopes(oauthRequest),
      userId: "postlain-owner"
    });
    return new Response(null, { status: 302, headers: { location: completed.redirectTo, "cache-control": "no-store" } });
  } catch {
    return page("Authorization failed", "<p>No connection was created. Return to ChatGPT and try again.</p>", 400);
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
