import {
  type AuthRequest,
  type OAuthHelpers
} from "@cloudflare/workers-oauth-provider";

type AuthEnv = { OAUTH_PROVIDER?: OAuthHelpers; OAUTH_KV?: KVNamespace };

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
  headers.set("x-content-type-options", "nosniff");
  return new Response(
    "<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>" +
    escapeHtml(title) + "</title><style>:root{color-scheme:dark;font-family:Inter,system-ui;background:#08090d;color:#f5f5f7}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}main{width:min(100%,440px);padding:32px;border:1px solid #292b35;border-radius:20px;background:#11131a}h1{font-size:22px;margin:0 0 12px}p,small{color:#b8bac5;line-height:1.6}button{width:100%;padding:13px;border:0;border-radius:10px;background:#f3f4f7;color:#101116;font-weight:650;font-size:15px;cursor:pointer}.secondary{margin-top:10px;background:#242733;color:#f3f4f7}small{display:block;margin-top:18px}ul{padding-left:22px;color:#d5d6de;line-height:1.8}strong{color:#fff}</style></head><body><main><h1>" +
    escapeHtml(title) + "</h1>" + body + "</main></body></html>", { status, headers }
  );
}

const CONSENT_SCOPE_PREFIX = "consent-scope:";
const CONSENT_SCOPE_TTL_SECONDS = 600;

async function begin(request: Request, env: AuthEnv): Promise<Response> {
  try {
    const oauth = env.OAUTH_PROVIDER;
    if (!oauth) return page("Authorization unavailable", "<p>The OAuth provider is not ready.</p>", 503);

    const oauthRequest = await oauth.parseAuthRequest(request);
    const details = await oauth.describeConsent(oauthRequest);
    const consent = await oauth.beginConsent(oauthRequest);

    const scopePayload = JSON.stringify({ scopes: [...new Set(details.scope)] });
    if (!env.OAUTH_KV) return page("Authorization unavailable", "<p>Consent storage is not ready.</p>", 503);
    await env.OAUTH_KV.put(CONSENT_SCOPE_PREFIX + consent.handle, scopePayload, {
      expirationTtl: CONSENT_SCOPE_TTL_SECONDS
    });

    const scopeInputs = details.scope
      .map((scope) => "<input type='hidden' name='scope' value='" + escapeHtml(scope) + "'>")
      .join("");
    const scopeList = details.scope.length
      ? "<ul>" + details.scope.map((scope) => "<li>" + escapeHtml(scope) + "</li>").join("") + "</ul>"
      : "<p>Basic access to POSTLAIN Plugin.</p>";
    const publisher = details.clientDomain
      ? "Published by <strong>" + escapeHtml(details.clientDomain) + "</strong>."
      : "This application registered its own name.";
    const body = "<p>Connect this AI app to your personal POSTLAIN Plugin.</p>" +
      "<p>" + publisher + " Access will be sent to <strong>" + escapeHtml(details.redirectHost) + "</strong>.</p>" +
      (details.redirectIsLoopback ? "<p><strong>This sends access to an app on your device. Continue only if you started this connection.</strong></p>" : "") +
      "<p>Requested access:</p>" + scopeList +
      "<form method='post' action='/authorize'>" +
      scopeInputs +
      "<input type='hidden' name='handle' value='" + escapeHtml(consent.handle) + "'>" +
      "<button type='submit' name='decision' value='approve'>Connect POSTLAIN</button>" +
      "<button class='secondary' type='submit' name='decision' value='deny'>Cancel</button></form>" +
      "<small>This approval is tied to this browser and can only be used once.</small>";

    const headers = new Headers(consent.headers);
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
  const decision = String(form.get("decision") ?? "");
  if (!handle || handle.length > 512 || !["approve", "deny"].includes(decision)) {
    return page("Invalid authorization", "<p>The consent form is incomplete. Return to ChatGPT and start again.</p>", 400);
  }

  if (!env.OAUTH_KV) {
    return page("Authorization unavailable", "<p>Consent storage is not ready.</p>", 503);
  }
  const scopeKey = CONSENT_SCOPE_PREFIX + handle;
  const storedScopePayload = await env.OAUTH_KV.get(scopeKey);
  if (!storedScopePayload) {
    // This branch runs before Cloudflare's browser-bound consent-cookie validation.
    // Expose only non-secret request metadata so the owner can identify the failing layer.
    const diagnosticId = crypto.randomUUID();
    const cookiePresent = request.headers.has("cookie");
    const origin = request.headers.get("origin");
    const fetchSite = request.headers.get("sec-fetch-site");
    const userAgent = request.headers.get("user-agent") ?? "";
    const diagnostic = {
      code: "CONSENT_SCOPE_KV_MISS",
      id: diagnosticId,
      method: request.method,
      path: new URL(request.url).pathname,
      cookie_present: cookiePresent,
      origin_host: origin ? (() => { try { return new URL(origin).host; } catch { return "invalid"; } })() : "absent",
      sec_fetch_site: fetchSite ?? "absent",
      user_agent_family: /ChatGPT/i.test(userAgent) ? "ChatGPT" : /Chrome/i.test(userAgent) ? "Chrome" : /Safari/i.test(userAgent) ? "Safari" : "other"
    };
    console.warn("POSTLAIN OAuth consent diagnostic", diagnostic);
    const details = Object.entries(diagnostic)
      .map(([key, value]) => "<li><strong>" + escapeHtml(key) + ":</strong> <code>" + escapeHtml(String(value)) + "</code></li>")
      .join("");
    return page(
      "Invalid authorization",
      "<p><strong>Debug code: CONSENT_SCOPE_KV_MISS</strong></p>" +
      "<p>The POST reached POSTLAIN, but the server could not find the one-time consent scope record in Cloudflare KV. The Cloudflare browser-cookie check has not run yet. This is not a cookie rejection.</p>" +
      "<p>Likely causes: the record expired/was consumed, the form handle differs from the stored handle, or the KV write has not propagated to the location handling this POST.</p>" +
      "<p>Diagnostic details:</p><ul>" + details + "</ul>" +
      "<p>Share this screen with POSTLAIN support. Do not share browser cookies or authorization URLs.</p>",
      400
    );
  }
  let requestedScopes: Set<string>;
  try {
    const parsed = JSON.parse(storedScopePayload) as { scopes?: unknown };
    if (!Array.isArray(parsed.scopes) || parsed.scopes.length > 100 ||
        !parsed.scopes.every((scope) => typeof scope === "string" && scope.length > 0 && scope.length <= 200)) {
      throw new Error("Invalid stored scopes");
    }
    requestedScopes = new Set(parsed.scopes);
  } catch {
    await env.OAUTH_KV.delete(scopeKey);
    return page("Invalid authorization", "<p>The consent scope record is invalid. Return to ChatGPT and start again.</p>", 400);
  }
  await env.OAUTH_KV.delete(scopeKey);

  try {
    if (decision === "deny") {
      const denied = await oauth.denyConsent(request, handle);
      const headers = new Headers(denied.headers);
      headers.set("cache-control", "no-store");
      return new Response(null, { status: 302, headers });
    }

    const approvedScopes = [...new Set(form.getAll("scope").map(String))]
      .filter((scope) => requestedScopes.has(scope));
    if (approvedScopes.length === 0) {
      return page("Invalid authorization", "<p>No requested access was approved. Return to ChatGPT and start again.</p>", 400);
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
    return new Response(null, { status: 302, headers });
  } catch (error) {
    console.error("POSTLAIN OAuth consent completion failed", error);
    return page(
      "Authorization could not be completed",
      "<p>The authorization request could not be completed safely. Return to ChatGPT and start a new connection.</p>",
      400,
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
