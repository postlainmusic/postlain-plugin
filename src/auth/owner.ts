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
  headers.set("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://chatgpt.com https://*.openai.com; base-uri 'none'; frame-ancestors 'none'");
  return new Response(
    "<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>" +
    escapeHtml(title) + "</title><style>:root{color-scheme:dark;font-family:Inter,system-ui;background:#08090d;color:#f5f5f7}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}main{width:min(100%,440px);padding:32px;border:1px solid #292b35;border-radius:20px;background:#11131a}h1{font-size:22px;margin:0 0 12px}p,small{color:#b8bac5;line-height:1.6}button{width:100%;padding:13px;border:0;border-radius:10px;background:#f3f4f7;color:#101116;font-weight:650;font-size:15px;cursor:pointer}.secondary{margin-top:10px;background:#242733;color:#f3f4f7}small{display:block;margin-top:18px}ul{padding-left:22px;color:#d5d6de;line-height:1.8}strong{color:#fff}</style></head><body><main><h1>" +
    escapeHtml(title) + "</h1>" + body + "</main></body></html>", { status, headers }
  );
}
function scopes(request: AuthRequest): string[] {
  return Array.isArray(request.scope) ? request.scope : [];
}
const CONSENT_COOKIE = "__Host-POSTLAIN_CONSENT";
const encoder = new TextEncoder();

function base64urlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replaceAll("+", "-").replaceAll("/", "_");
}

function base64urlDecode(value: string): Uint8Array {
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

function consentCookie(value: string, maxAge: number): string {
  return `${CONSENT_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

async function begin(request: Request, env: AuthEnv): Promise<Response> {
  try {
    const oauth = env.OAUTH_PROVIDER;
    if (!oauth) return page("Authorization unavailable", "<p>The OAuth provider is not ready.</p>", 503);
    const oauthRequest = await oauth.parseAuthRequest(request);
    const details = await oauth.describeConsent(oauthRequest);
    const requested = details.scope;
    const payload = base64urlEncode(encoder.encode(JSON.stringify({ request: oauthRequest, scope: requested })));
    const secret = base64urlEncode(crypto.getRandomValues(new Uint8Array(32)));
    const signature = await signPayload(payload, secret);

    const scopeInputs = requested.map((scope) => "<input type='hidden' name='scope' value='" + escapeHtml(scope) + "'>").join("");
    const scopeList = requested.length
      ? "<ul>" + requested.map((scope) => "<li>" + escapeHtml(scope) + "</li>").join("") + "</ul>"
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
      "<input type='hidden' name='payload' value='" + escapeHtml(payload) + "'>" +
      "<input type='hidden' name='sig' value='" + escapeHtml(signature) + "'>" +
      "<button type='submit' name='decision' value='approve'>Connect POSTLAIN</button>" +
      "<button class='secondary' type='submit' name='decision' value='deny'>Cancel</button></form>" +
      "<small>This approval is tied to this browser and can only be used once.</small>";
    return page("Connect POSTLAIN Plugin", body, 200, { "set-cookie": consentCookie(secret, 600) });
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
  const clearCookie = consentCookie("", 0);
  const form = await request.formData();
  const payload = String(form.get("payload") ?? "");
  const sig = String(form.get("sig") ?? "");
  const decision = String(form.get("decision") ?? "");
  const secret = readCookie(request, CONSENT_COOKIE) ?? "";

  if (!payload || !sig || !["approve", "deny"].includes(decision)) {
    return page(
      "Invalid authorization",
      "<p>The consent form is incomplete. Return to ChatGPT and start again.</p>",
      400,
      { "set-cookie": clearCookie }
    );
  }

  // The browser-bound secret is mandatory. Skipping HMAC verification when the
  // cookie is absent turns the signed consent payload into an unsigned bearer
  // approval and allows replay or cross-browser submission.
  if (!secret) {
    return page("Invalid authorization", "<p>This consent session could not be verified in this browser. Return to ChatGPT and start again.</p>", 400, { "set-cookie": clearCookie });
  }
  const expectedSig = await signPayload(payload, secret);
  if (!constantTimeEqual(expectedSig, sig)) {
    return page("Invalid authorization", "<p>The consent signature could not be verified. Return to ChatGPT and start again.</p>", 400, { "set-cookie": clearCookie });
  }

  let parsed: { request: AuthRequest; scope: string[] };
  try {
    parsed = JSON.parse(new TextDecoder().decode(base64urlDecode(payload)));
  } catch {
    return page("Invalid authorization", "<p>The consent payload is invalid. Return to ChatGPT and start again.</p>", 400, { "set-cookie": clearCookie });
  }

  try {
    if (decision === "deny") {
      const redirectTo = authorizationErrorRedirect(parsed.request, "access_denied", "The owner denied access.");
      return new Response(null, { status: 302, headers: { Location: redirectTo, "Cache-Control": "no-store", "set-cookie": clearCookie } });
    }
    const approvedScopes = form.getAll("scope").map(String);
    const allowedScopes = new Set(Array.isArray(parsed.scope) ? parsed.scope : []);
    const finalScopes = approvedScopes.filter((s) => allowedScopes.has(s));
    // Never fall back to the full requested scope when the submitted approval
    // is empty or contains only unrequested scopes.
    if (finalScopes.length === 0) {
      return page("Invalid authorization", "<p>No requested access was approved. Return to ChatGPT and start again.</p>", 400, { "set-cookie": clearCookie });
    }
    const completed = await oauth.completeAuthorization({
      metadata: { label: "POSTLAIN Owner" },
      props: { userId: "postlain-owner", role: "owner" },
      request: parsed.request,
      scope: finalScopes,
      userId: "postlain-owner"
    });
    const headers = new Headers({ Location: completed.redirectTo, "Cache-Control": "no-store" });
    headers.append("set-cookie", clearCookie);
    return new Response(null, { status: 302, headers });
  } catch (error) {
    console.error("POSTLAIN OAuth completeAuthorization failed", error);
    return page(
      "Authorization could not be completed",
      "<p>The authorization request could not be completed safely. Return to ChatGPT and start a new connection.</p>",
      400,
      { "set-cookie": clearCookie }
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
