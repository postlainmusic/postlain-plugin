import {
  authorizationErrorRedirect,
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
  headers.set("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  return new Response(
    "<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>" +
    escapeHtml(title) + "</title><style>:root{color-scheme:dark;font-family:Inter,system-ui;background:#08090d;color:#f5f5f7}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}main{width:min(100%,440px);padding:32px;border:1px solid #292b35;border-radius:20px;background:#11131a}h1{font-size:22px;margin:0 0 12px}p,small{color:#b8bac5;line-height:1.6}button{width:100%;padding:13px;border:0;border-radius:10px;background:#f3f4f7;color:#101116;font-weight:650;font-size:15px;cursor:pointer}.secondary{margin-top:10px;background:#242733;color:#f3f4f7}small{display:block;margin-top:18px}ul{padding-left:22px;color:#d5d6de;line-height:1.8}strong{color:#fff}</style></head><body><main><h1>" +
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
    const details = await oauth.describeConsent(oauthRequest);
    const consent = await oauth.beginConsent(oauthRequest);
    // ChatGPT may render the consent page in a cross-site embedded browser context.
    // The provider's default SameSite=Lax cookie is then omitted on the POST back
    // to this Worker, so the one-time consent transaction cannot be reopened.
    // Preserve every provider cookie attribute while allowing the browser to send
    // this Secure, HttpOnly, host-only cookie in that cross-site flow.
    const consentCookieHeaders = consent.headers.getSetCookie();
    if (consentCookieHeaders.length) {
      const refreshedHeaders = new Headers(consent.headers);
      refreshedHeaders.delete("set-cookie");
      for (const cookie of consentCookieHeaders) {
        const updated = cookie.replace(/;\s*SameSite=Lax/i, "; SameSite=None");
        const finalCookie = /;\s*Partitioned\b/i.test(updated) ? updated : `${updated}; Partitioned`;
        refreshedHeaders.append("set-cookie", finalCookie);
      }
      consent.headers = refreshedHeaders;
    }
    const requested = details.scope;
    const scopeList = requested.length
      ? "<ul>" + requested.map((scope) => "<li>" + escapeHtml(scope) + "</li>").join("") + "</ul>" +
        requested.map((scope) => "<input type='hidden' name='scope' value='" + escapeHtml(scope) + "'>").join("")
      : "<p>Basic access to POSTLAIN Plugin.</p>";
    const publisher = details.clientDomain
      ? "Published by <strong>" + escapeHtml(details.clientDomain) + "</strong>."
      : "This application registered its own name.";
    const body = "<p>Connect this ChatGPT client to your personal POSTLAIN Plugin.</p>" +
      "<p>" + publisher + " Access will be sent to <strong>" + escapeHtml(details.redirectHost) + "</strong>.</p>" +
      (details.redirectIsLoopback ? "<p><strong>This sends access to an app on your device. Continue only if you started this connection.</strong></p>" : "") +
      "<p>Requested access:</p>" + scopeList +
      "<form method='post' action='/authorize'>" +
      "<input type='hidden' name='handle' value='" + escapeHtml(consent.handle) + "'>" +
      "<button type='submit' name='decision' value='approve'>Connect POSTLAIN</button>" +
      "<button class='secondary' type='submit' name='decision' value='deny'>Cancel</button></form>" +
      "<small>This approval is tied to this browser and can only be used once.</small>";
    return page("Connect POSTLAIN Plugin", body, 200, consent.headers);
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
  const form = await request.formData();
  const handle = String(form.get("handle") ?? "");
  const decision = String(form.get("decision") ?? "");
  if (!handle || !["approve", "deny"].includes(decision)) {
    return page("Invalid authorization", "<p>The consent form is incomplete. Return to ChatGPT and start again.</p>", 400);
  }
  let stage = decision === "deny" ? "deny_consent" : "approve_consent";
  try {
    if (decision === "deny") {
      const denied = await oauth.denyConsent(request, handle);
      return new Response(null, { status: 302, headers: denied.headers });
    }
    const approved = await oauth.approveConsent(request, handle, {
      scope: form.getAll("scope").map(String)
    });
    stage = "complete_authorization";
    const completed = await oauth.completeAuthorization({
      metadata: { label: "POSTLAIN Owner" },
      props: { userId: "postlain-owner", role: "owner" },
      request: approved.request,
      scope: approved.request.scope,
      userId: "postlain-owner"
    });
    approved.headers.set("Location", completed.redirectTo);
    approved.headers.set("Cache-Control", "no-store");
    return new Response(null, { status: 302, headers: approved.headers });
  } catch (error) {
    const diagnostic = error instanceof Error
      ? { name: error.name, message: error.message, stack: error.stack }
      : { name: "UnknownError", message: String(error) };
    const cookieHeader = request.headers.get("cookie") ?? "";
    const handleDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(handle));
    const handleHash = [...new Uint8Array(handleDigest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const expectedCookieSuffix = handleHash.slice(0, 16);
    const receivedCookieSuffixes = cookieHeader.split(";").map((part) => part.trim().split("=", 1)[0])
      .filter((name) => name.startsWith("__Host-oauth-consent-"))
      .map((name) => name.slice("__Host-oauth-consent-".length));
    console.error("POSTLAIN OAuth consent failure", JSON.stringify({
      stage,
      hasConsentCookie: receivedCookieSuffixes.length > 0,
      hasExpectedConsentCookie: receivedCookieSuffixes.includes(expectedCookieSuffix),
      expectedCookieSuffix,
      receivedCookieSuffixes,
      handlePresent: Boolean(handle),
      handleLength: handle.length,
      ...diagnostic
    }));
    const safeDetail =
      "stage=" + escapeHtml(stage) +
      " | error=" + escapeHtml(diagnostic.name + ": " + diagnostic.message) +
      " | hasCookie=" + String(receivedCookieSuffixes.length > 0) +
      " | match=" + String(receivedCookieSuffixes.includes(expectedCookieSuffix));
    return page(
      "Authorization could not be completed",
      "<p>The authorization request could not be completed safely. Return to ChatGPT and start a new connection.</p>" +
        "<small><code>" + safeDetail + "</code></small>",
      400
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
