import {
  type AuthRequest,
  type OAuthHelpers
} from "@cloudflare/workers-oauth-provider";
import { getPostlainIconBytes, getPublicAppMetadata } from "../app-metadata";

type AuthEnv = { OAUTH_PROVIDER?: OAuthHelpers; OAUTH_KV?: KVNamespace; MEMORY_DB?: D1Database; MCP_RESOURCE?: string };

async function consentDiagnostics(request: Request, handle: string, env: AuthEnv) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(handle));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const cookieName = "__Host-oauth-consent-" + hash.slice(0, 16);
  const cookieHeader = request.headers.get("cookie") ?? "";
  const cookiePresent = cookieHeader.split(";").some((part) => part.trim().startsWith(cookieName + "="));
  const transactionPresent = env.OAUTH_KV
    ? (await env.OAUTH_KV.get("transaction:" + hash)) !== null
    : null;
  return {
    handle_fingerprint: hash.slice(0, 16),
    expected_cookie_present: cookiePresent,
    transaction_present: transactionPresent,
    request_id: request.headers.get("cf-ray") ?? "unavailable",
    origin_state: request.headers.get("origin") === null ? "absent" : request.headers.get("origin") === "null" ? "opaque" : "present",
    sec_fetch_site: request.headers.get("sec-fetch-site") ?? "absent"
  };
}

const ALLOWED_FORM_ACTION_ORIGINS = [
  "'self'",
  "https://chatgpt.com",
  "https://*.openai.com",
  "https://oauth-redirect.googleusercontent.com",
  "https://oauth-redirect-sandbox.googleusercontent.com",
  "https://oauth-redirect-test.googleusercontent.com",
  "https://*.googleusercontent.com",
  "https://gemini.google.com",
  "https://accounts.google.com",
  "https://antigravity.google",
  "https://claude.ai",
  "http://127.0.0.1:*",
  "http://localhost:*"
];

function safeRedirectOrigin(redirectUri?: string): string | undefined {
  if (!redirectUri) return undefined;
  try {
    const parsed = new URL(redirectUri);
    if (parsed.protocol === "https:") return parsed.origin;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "[::1]")
    ) {
      return parsed.origin;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function buildContentSecurityPolicy(redirectUri?: string, nonce?: string): string {
  const formActions = [...ALLOWED_FORM_ACTION_ORIGINS];
  const dynamicOrigin = safeRedirectOrigin(redirectUri);
  if (dynamicOrigin && !formActions.includes(dynamicOrigin)) {
    formActions.push(dynamicOrigin);
  }
  const scriptSrc = nonce ? ` script-src 'nonce-${nonce}';` : "";
  return `default-src 'none'; style-src 'unsafe-inline';${scriptSrc} form-action ${formActions.join(" ")}; base-uri 'none'; frame-ancestors 'none'`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char] ?? char);
}
function page(title: string, body: string, status = 200, extra?: HeadersInit, redirectUri?: string): Response {
  const headers = new Headers(extra);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("referrer-policy", "no-referrer");
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
  headers.set("content-security-policy", buildContentSecurityPolicy(redirectUri, nonce));
  headers.set("x-content-type-options", "nosniff");
  return new Response(
    "<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>" +
    escapeHtml(title) + "</title><style>:root{color-scheme:dark;font-family:Inter,system-ui;background:#08090d;color:#f5f5f7}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}main{width:min(100%,440px);padding:32px;border:1px solid #292b35;border-radius:20px;background:#11131a}h1{font-size:22px;margin:0 0 12px}p,small{color:#b8bac5;line-height:1.6}button{width:100%;padding:13px;border:0;border-radius:10px;background:#f3f4f7;color:#101116;font-weight:650;font-size:15px;cursor:pointer}.primary{display:block;margin-top:16px;padding:13px;border-radius:10px;background:#f3f4f7;color:#101116;text-align:center;text-decoration:none;font-weight:650}.secondary{margin-top:10px;background:#242733;color:#f3f4f7}small{display:block;margin-top:18px}ul{padding-left:22px;color:#d5d6de;line-height:1.8}strong{color:#fff}</style></head><body><main><h1>" +
    escapeHtml(title) + "</h1>" + body.replaceAll("__POSTLAIN_NONCE__", nonce) + "</main></body></html>", { status, headers }
  );
}


async function begin(request: Request, env: AuthEnv): Promise<Response> {
  try {
    const oauth = env.OAUTH_PROVIDER;
    if (!oauth) return page("Authorization unavailable", "<p>The OAuth provider is not ready.</p>", 503);

    const oauthRequest = await oauth.parseAuthRequest(request);
    const details = await oauth.describeConsent(oauthRequest);
    const consent = await oauth.beginConsent(oauthRequest);
    const issuedCookie = consent.headers.get("set-cookie") ?? "";
    console.info("POSTLAIN OAuth consent page issued", {
      code: "OAUTH_CONSENT_STARTED",
      cookie_name: issuedCookie.split("=", 1)[0] || "unavailable",
      request_id: request.headers.get("cf-ray") ?? "unavailable"
    });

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
      "<input type='hidden' name='handle' value='" + escapeHtml(consent.handle) + "'>" +
      "<input type='hidden' name='restart_url' value='" + escapeHtml(request.url) + "'>" +
      "<input type='hidden' name='decision' value=''>" +
      "<button type='submit' name='decision' value='approve'>Connect POSTLAIN</button>" +
      "<button class='secondary' type='submit' name='decision' value='deny'>Cancel</button></form>" +
      "<script nonce='__POSTLAIN_NONCE__'>document.querySelector('form')?.addEventListener('submit',function(event){if(this.dataset.submitting==='true'){event.preventDefault();return;}this.dataset.submitting='true';var decision=this.querySelector('input[name=decision]');if(decision&&event.submitter){decision.value=event.submitter.value;}this.querySelectorAll('button[type=submit]').forEach(function(button){button.disabled=true;});});</script>" +
      "<small>This approval is tied to this browser and can only be used once.</small>";
    // Preserve the OAuth provider's browser-binding cookie unchanged. Its consent
    // page is explicitly non-frameable, so the authorization form POST is same-site;
    // changing it to a partitioned third-party cookie can break browser continuity.
    return page("Connect POSTLAIN Plugin", body, 200, consent.headers, oauthRequest.redirectUri);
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
  const restartUrl = String(form.get("restart_url") ?? "");
  if (!handle || handle.length > 512 || !["approve", "deny"].includes(decision)) {
    return page("Invalid authorization", "<p>The consent form is incomplete. Return to ChatGPT and start again.</p>", 400);
  }


  const diagnostics = await consentDiagnostics(request, handle, env);
  const db = env.MEMORY_DB;
  const cookieName = "__Host-oauth-consent-" + diagnostics.handle_fingerprint;
  const cookieValue = (request.headers.get("cookie") ?? "").split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(cookieName + "="))
    ?.slice(cookieName.length + 1);
  let handleHash = "";
  let cookieHash = "";
  if (decision === "approve" && db && cookieValue) {
    const handleDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(handle));
    handleHash = Array.from(new Uint8Array(handleDigest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const cookieDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cookieValue));
    cookieHash = Array.from(new Uint8Array(cookieDigest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const now = Date.now();
    await db.prepare("DELETE FROM oauth_consent_completions WHERE expires_at < ?").bind(now).run();
    const claim = await db.prepare(
      "INSERT OR IGNORE INTO oauth_consent_completions (handle_hash, cookie_hash, status, created_at, expires_at) VALUES (?, ?, 'processing', ?, ?)"
    ).bind(handleHash, cookieHash, now, now + 120000).run();
    if (claim.meta.changes === 0) {
      for (let attempt = 0; attempt < 20; attempt++) {
        const existing = await db.prepare(
          "SELECT cookie_hash, status, redirect_to, expires_at FROM oauth_consent_completions WHERE handle_hash = ?"
        ).bind(handleHash).first<{cookie_hash:string;status:string;redirect_to:string|null;expires_at:number}>();
        if (!existing || existing.cookie_hash !== cookieHash || existing.expires_at < Date.now()) break;
        if (existing.status === "completed" && existing.redirect_to) {
          console.info("POSTLAIN OAuth duplicate consent replayed", { code: "OAUTH_CONSENT_DUPLICATE_REPLAYED", handle_fingerprint: diagnostics.handle_fingerprint, request_id: diagnostics.request_id });
          return new Response(null, { status: 302, headers: { location: existing.redirect_to, "cache-control": "no-store" } });
        }
        if (existing.status === "rejected") break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const final = await db.prepare(
        "SELECT cookie_hash, status, redirect_to, expires_at FROM oauth_consent_completions WHERE handle_hash = ?"
      ).bind(handleHash).first<{cookie_hash:string;status:string;redirect_to:string|null;expires_at:number}>();
      if (final?.cookie_hash === cookieHash && final.status === "completed" && final.redirect_to && final.expires_at >= Date.now()) {
        return new Response(null, { status: 302, headers: { location: final.redirect_to, "cache-control": "no-store" } });
      }
      return page("Authorization is being completed", "<p>This connection is already being processed. Return to the AI app and wait for it to finish.</p>", 409);
    }
  }
  console.info("POSTLAIN OAuth consent submitted", {
    code: "OAUTH_CONSENT_SUBMITTED",
    ...diagnostics
  });

  try {
    if (decision === "deny") {
      const denied = await oauth.denyConsent(request, handle);
      const headers = new Headers(denied.headers);
      headers.set("cache-control", "no-store");
      return new Response(null, { status: 302, headers });
    }

    const approved = await oauth.approveConsent(request, handle);
    const completed = await oauth.completeAuthorization({
      metadata: { label: "POSTLAIN Owner" },
      props: { userId: "postlain-owner", role: "owner" },
      request: approved.request,
      scope: approved.request.scope,
      userId: "postlain-owner"
    });
    console.info("POSTLAIN OAuth consent approved", {
      code: "OAUTH_CONSENT_APPROVED",
      handle_fingerprint: diagnostics.handle_fingerprint,
      request_id: diagnostics.request_id
    });
    if (db && handleHash && cookieHash) {
      await db.prepare("UPDATE oauth_consent_completions SET status = 'completed', redirect_to = ? WHERE handle_hash = ? AND status = 'processing'")
        .bind(completed.redirectTo, handleHash).run();
    }
    const headers = new Headers(approved.headers);
    headers.set("Location", completed.redirectTo);
    headers.set("Cache-Control", "no-store");
    return new Response(null, { status: 302, headers });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Unknown consent validation error";
    if (db && handleHash && cookieHash) {
      await db.prepare("UPDATE oauth_consent_completions SET status = 'rejected' WHERE handle_hash = ? AND status = 'processing'")
        .bind(handleHash).run();
    }
    console.warn("POSTLAIN OAuth consent rejected", {
      code: "OAUTH_CONSENT_REJECTED",
      reason,
      cookie_present: request.headers.has("cookie"),
      origin_state: request.headers.get("origin") === null ? "absent" : request.headers.get("origin") === "null" ? "opaque" : "present",
      sec_fetch_site: request.headers.get("sec-fetch-site") ?? "absent",
      handle_fingerprint: diagnostics.handle_fingerprint,
      expected_cookie_present: diagnostics.expected_cookie_present,
      transaction_present: diagnostics.transaction_present,
      request_id: diagnostics.request_id
    });
    let recoveryLink = "";
    try {
      const candidate = new URL(restartUrl);
      const current = new URL(request.url);
      if (candidate.protocol === "https:" && candidate.origin === current.origin && candidate.pathname === "/authorize") {
        recoveryLink = "<p>Your AI app may have opened this request in a temporary or separate browser session. Open the same connection in your device browser, then approve it there.</p>" +
          "<a class='primary' href='" + escapeHtml(candidate.toString()) + "' target='_blank' rel='noopener noreferrer'>Open connection in browser</a>";
      }
    } catch {
      // Never render an invalid or cross-origin recovery URL.
    }
    return page(
      "Authorization could not be completed",
      "<p>The browser-bound consent check rejected this request.</p><p><strong>Reason:</strong> " + escapeHtml(reason) + "</p>" + recoveryLink + "<p>You can safely close this page after reopening the connection.</p>",
      400,
    );
  }
}
function protectedResourceMetadata(request: Request, env: AuthEnv): Response {
  const corsHeaders: Record<string, string> = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "*",
    "access-control-max-age": "86400"
  };
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  const rawResource = env.MCP_RESOURCE?.trim();
  if (!rawResource) {
    return Response.json(
      { error: "server_error", error_description: "MCP_RESOURCE is not configured." },
      { status: 500, headers: { ...corsHeaders, "cache-control": "no-store" } }
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(rawResource);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error("Unsupported protocol");
    }
  } catch {
    return Response.json(
      { error: "server_error", error_description: "MCP_RESOURCE is not a valid URL." },
      { status: 500, headers: { ...corsHeaders, "cache-control": "no-store" } }
    );
  }
  return Response.json(
    {
      resource: rawResource,
      authorization_servers: [parsed.origin],
      bearer_methods_supported: ["header"],
      scopes_supported: ["mcp:read", "mcp:write"]
    },
    { status: 200, headers: { ...corsHeaders, "cache-control": "public, max-age=300" } }
  );
}

export const OwnerAuthorizationHandler = {
  async fetch(request: Request, env: AuthEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/.well-known/oauth-protected-resource" && (request.method === "GET" || request.method === "OPTIONS")) {
      return protectedResourceMetadata(request, env);
    }
    if (url.pathname === "/assets/postlain-icon.png" && request.method === "GET") {
      return new Response(getPostlainIconBytes(), {
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=31536000, immutable",
          "x-content-type-options": "nosniff"
        }
      });
    }
    if (url.pathname === "/.well-known/postlain-app.json" && request.method === "GET") {
      return Response.json(getPublicAppMetadata(), {
        headers: { "cache-control": "public, max-age=60, stale-while-revalidate=300" }
      });
    }
    if (url.pathname === "/authorize" && request.method === "GET") return begin(request, env);
    if (url.pathname === "/authorize" && request.method === "POST") return decide(request, env);
    if (url.pathname === "/health") return Response.json({ service: "postlain-plugin", status: "ok" });
    return new Response("Not Found", { status: 404 });
  }
};
