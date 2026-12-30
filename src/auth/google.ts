import {
  authorizationErrorRedirect,
  type AuthRequest,
  type OAuthHelpers
} from "@cloudflare/workers-oauth-provider";

type AuthEnv = {
  OAUTH_KV: KVNamespace;
  PLUGIN_DB: D1Database;
  POSTLAIN_ID_DB: D1Database;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  MCP_RESOURCE: string;
  OAUTH_PROVIDER: OAuthHelpers;
};

type StoredAuthorization = {
  oauthRequest: AuthRequest;
  nonce: string;
  codeVerifier: string;
};

type GoogleClaims = {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
  iss: string;
  aud: string | string[];
  exp: number;
  iat: number;
  nonce: string;
};

const STATE_COOKIE = "__Host-POSTLAIN_OAUTH_STATE";
const CSRF_COOKIE = "__Host-POSTLAIN_OAUTH_CSRF";
const STATE_TTL_SECONDS = 600;
const encoder = new TextEncoder();

function randomToken(bytes = 32): string {
  const value = crypto.getRandomValues(new Uint8Array(bytes));
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  let binary = "";
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function cookieValue(request: Request, name: string): string | undefined {
  const cookieHeader = request.headers.get("cookie") ?? "";
  for (const item of cookieHeader.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    if (item.slice(0, separator).trim() === name) return item.slice(separator + 1).trim();
  }
  return undefined;
}

function setCookie(name: string, value: string, maxAge: number): string {
  return name + "=" + value + "; Path=/; Max-Age=" + maxAge + "; HttpOnly; Secure; SameSite=Lax";
}

function clearCookie(name: string): string {
  return name + "=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax";
}

function htmlEscape(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char] ?? char);
}

function page(title: string, body: string, status = 200, headers?: HeadersInit): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("content-type", "text/html; charset=utf-8");
  responseHeaders.set("cache-control", "no-store");
  responseHeaders.set("referrer-policy", "no-referrer");
  responseHeaders.set("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  const html = "<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><meta name='referrer' content='no-referrer'><title>" +
    htmlEscape(title) + "</title><style>" +
    ":root{color-scheme:dark;font-family:Inter,ui-sans-serif,system-ui,sans-serif;background:#08090d;color:#f5f5f7}" +
    "*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}" +
    "main{width:min(100%,460px);padding:32px;border:1px solid #292b35;border-radius:20px;background:#11131a}" +
    "h1{font-size:22px;letter-spacing:-.03em;margin:0 0 12px}p{color:#b8bac5;line-height:1.6}" +
    "ul{padding-left:20px;color:#d9dbe4;line-height:1.8}button{width:100%;padding:13px 16px;border:0;border-radius:12px;background:#f3f4f7;color:#101116;font-weight:650;font-size:15px;cursor:pointer}" +
    ".secondary{margin-top:10px;background:#242733;color:#f3f4f7}small{display:block;color:#858895;margin-top:18px;line-height:1.5}" +
    "</style></head><body><main><h1>" + htmlEscape(title) + "</h1>" + body + "</main></body></html>";
  return new Response(html, { status, headers: responseHeaders });
}

function requestedScopes(request: AuthRequest): string[] {
  return Array.isArray(request.scope) ? request.scope : [];
}

function base64UrlDecode(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function decodeJwtPart<T>(value: string): T {
  return JSON.parse(new TextDecoder().decode(base64UrlDecode(value))) as T;
}

async function verifyGoogleIdToken(token: string, expectedNonce: string, clientId: string): Promise<GoogleClaims> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Malformed identity token");

  const header = decodeJwtPart<{ alg?: string; kid?: string }>(parts[0]);
  const claims = decodeJwtPart<GoogleClaims>(parts[1]);
  if (header.alg !== "RS256" || !header.kid) throw new Error("Unsupported identity token");

  const jwksResponse = await fetch("https://www.googleapis.com/oauth2/v3/certs", {
    headers: { accept: "application/json" }
  });
  if (!jwksResponse.ok) throw new Error("Google signing keys unavailable");
  const jwks = await jwksResponse.json() as { keys?: Array<JsonWebKey & { kid?: string }> };
  const jwk = jwks.keys?.find((key) => key.kid === header.kid);
  if (!jwk) throw new Error("Unknown Google signing key");

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const validSignature = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    base64UrlDecode(parts[2]),
    encoder.encode(parts[0] + "." + parts[1])
  );
  if (!validSignature) throw new Error("Invalid Google identity signature");

  const now = Math.floor(Date.now() / 1000);
  const audienceMatches = Array.isArray(claims.aud) ? claims.aud.includes(clientId) : claims.aud === clientId;
  if (
    !["https://accounts.google.com", "accounts.google.com"].includes(claims.iss) ||
    !audienceMatches ||
    !claims.sub ||
    !claims.email ||
    claims.email_verified !== true ||
    claims.nonce !== expectedNonce ||
    !Number.isFinite(claims.exp) ||
    claims.exp <= now ||
    !Number.isFinite(claims.iat) ||
    claims.iat > now + 60 ||
    claims.iat < now - 600
  ) {
    throw new Error("Google identity claims failed validation");
  }

  return claims;
}

async function authorize(request: Request, env: AuthEnv): Promise<Response> {
  try {
    const oauthRequest = await env.OAUTH_PROVIDER.parseAuthRequest(request);
    if (!oauthRequest.clientId) return page("Invalid request", "<p>This authorization request is incomplete.</p>", 400);

    const state = randomToken();
    const csrf = randomToken();
    const nonce = randomToken();
    const codeVerifier = randomToken(32);
    const record: StoredAuthorization = { oauthRequest, nonce, codeVerifier };
    const now = Math.floor(Date.now() / 1000);

    await env.PLUGIN_DB.prepare("DELETE FROM upstream_oauth_requests WHERE expires_at < ?").bind(now).run();
    await env.PLUGIN_DB.prepare(
      "INSERT INTO upstream_oauth_requests(state_hash,request_json,csrf_hash,created_at,expires_at) VALUES(?,?,?,?,?)"
    ).bind(await sha256(state), JSON.stringify(record), await sha256(csrf), now, now + STATE_TTL_SECONDS).run();

    const scopes = requestedScopes(oauthRequest);
    const scopeList = scopes.length > 0
      ? "<ul>" + scopes.map((scope) => "<li>" + htmlEscape(scope) + "</li>").join("") + "</ul>"
      : "<p>Basic access to POSTLAIN Plugin.</p>";

    const body = "<p>ChatGPT is requesting access to POSTLAIN Plugin through your Google account.</p>" + scopeList +
      "<form method='post' action='/authorize'>" +
      "<input type='hidden' name='state' value='" + state + "'>" +
      "<input type='hidden' name='csrf' value='" + csrf + "'>" +
      "<button type='submit' name='decision' value='allow'>Continue with Google</button>" +
      "<button class='secondary' type='submit' name='decision' value='deny'>Cancel</button></form>" +
      "<small>Only the permissions listed above will be granted. You can revoke this connection later through ChatGPT or the authorization server.</small>";

    return page("Connect POSTLAIN Plugin", body, 200, {
      "set-cookie": setCookie(CSRF_COOKIE, csrf, STATE_TTL_SECONDS)
    });
  } catch (error) {
    const redirectTo = (error as { redirectTo?: string }).redirectTo;
    if (redirectTo) return Response.redirect(redirectTo, 302);
    return page("Authorization unavailable", "<p>The request could not be validated. Return to ChatGPT and try again.</p>", 400);
  }
}

async function approve(request: Request, env: AuthEnv): Promise<Response> {
  const form = await request.formData();
  const state = String(form.get("state") ?? "");
  const csrf = String(form.get("csrf") ?? "");
  const decision = String(form.get("decision") ?? "");
  const csrfCookie = cookieValue(request, CSRF_COOKIE);

  if (!state || !csrf || csrf !== csrfCookie || !["allow", "deny"].includes(decision)) {
    return page("Invalid authorization", "<p>The authorization form expired or could not be verified. Return to ChatGPT and try again.</p>", 400, {
      "set-cookie": clearCookie(CSRF_COOKIE)
    });
  }

  const now = Math.floor(Date.now() / 1000);
  const record = await env.PLUGIN_DB.prepare(
    "UPDATE upstream_oauth_requests SET csrf_hash='consumed' WHERE state_hash=? AND csrf_hash=? AND expires_at>? RETURNING request_json"
  ).bind(await sha256(state), await sha256(csrf), now).first<{ request_json: string }>();

  if (!record) {
    return page("Authorization expired", "<p>This request has already been used or expired. Return to ChatGPT and try again.</p>", 400, {
      "set-cookie": clearCookie(CSRF_COOKIE)
    });
  }

  const stored = JSON.parse(record.request_json) as StoredAuthorization;
  if (decision === "deny") {
    await env.PLUGIN_DB.prepare("DELETE FROM upstream_oauth_requests WHERE state_hash=?").bind(await sha256(state)).run();
    const redirectTo = authorizationErrorRedirect(stored.oauthRequest, "access_denied", "The user denied access.");
    return Response.redirect(redirectTo, 302);
  }

  const googleUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  const codeChallenge = await sha256Base64Url(stored.codeVerifier);
  googleUrl.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  googleUrl.searchParams.set("redirect_uri", new URL("/callback", request.url).href);
  googleUrl.searchParams.set("response_type", "code");
  googleUrl.searchParams.set("scope", "openid email profile");
  googleUrl.searchParams.set("state", state);
  googleUrl.searchParams.set("nonce", stored.nonce);
  googleUrl.searchParams.set("code_challenge", codeChallenge);
  googleUrl.searchParams.set("code_challenge_method", "S256");
  googleUrl.searchParams.set("prompt", "select_account");

  const headers = new Headers({ location: googleUrl.href, "cache-control": "no-store" });
  headers.append("set-cookie", clearCookie(CSRF_COOKIE));
  headers.append("set-cookie", setCookie(STATE_COOKIE, state, STATE_TTL_SECONDS));
  return new Response(null, { status: 302, headers });
}

async function callback(request: Request, env: AuthEnv): Promise<Response> {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const stateCookie = cookieValue(request, STATE_COOKIE);

  if (!state || state !== stateCookie || !code || code.length > 4096 || url.searchParams.has("error")) {
    return page("Google sign-in failed", "<p>The sign-in response was invalid or expired. Return to ChatGPT and try again.</p>", 400, {
      "set-cookie": clearCookie(STATE_COOKIE)
    });
  }

  const now = Math.floor(Date.now() / 1000);
  const record = await env.PLUGIN_DB.prepare(
    "DELETE FROM upstream_oauth_requests WHERE state_hash=? AND csrf_hash='consumed' AND expires_at>? RETURNING request_json"
  ).bind(await sha256(state), now).first<{ request_json: string }>();

  if (!record) {
    return page("Google sign-in expired", "<p>This sign-in request has already been used or expired. Return to ChatGPT and try again.</p>", 400, {
      "set-cookie": clearCookie(STATE_COOKIE)
    });
  }

  try {
    const stored = JSON.parse(record.request_json) as StoredAuthorization;
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: new URL("/callback", request.url).href,
        grant_type: "authorization_code",
        code_verifier: stored.codeVerifier
      })
    });

    if (!tokenResponse.ok) throw new Error("Google token exchange failed");
    const tokenPayload = await tokenResponse.json() as { id_token?: string };
    if (!tokenPayload.id_token) throw new Error("Google did not return an identity token");

    const claims = await verifyGoogleIdToken(tokenPayload.id_token, stored.nonce, env.GOOGLE_CLIENT_ID);
    // Resolve the stable Google subject to the canonical POSTLAIN ID. This binding is used only for SELECT.
    const account = await env.POSTLAIN_ID_DB.prepare(
      "SELECT id FROM users WHERE google_sub = ? AND email_verified = 1 LIMIT 1"
    ).bind(claims.sub).first<{ id: string }>();
    if (!account?.id) {
      return page("POSTLAIN ID required", "<p>This Google account does not have a POSTLAIN ID yet. Sign in to your POSTLAIN account first, then reconnect the Plugin.</p>", 403, {
        "set-cookie": clearCookie(STATE_COOKIE)
      });
    }
    const completed = await env.OAUTH_PROVIDER.completeAuthorization({
      metadata: { label: claims.name ?? claims.email },
      props: {
        userId: account.id,
        googleSub: claims.sub,
        email: claims.email,
        name: claims.name ?? claims.email
      },
      request: stored.oauthRequest,
      scope: requestedScopes(stored.oauthRequest),
      userId: account.id
    });

    return new Response(null, {
      status: 302,
      headers: {
        location: completed.redirectTo,
        "cache-control": "no-store",
        "set-cookie": clearCookie(STATE_COOKIE)
      }
    });
  } catch {
    return page("Google sign-in failed", "<p>We could not verify this Google account. No connection was created. Return to ChatGPT and try again.</p>", 403, {
      "set-cookie": clearCookie(STATE_COOKIE)
    });
  }
}

export const GoogleAuthorizationHandler = {
  async fetch(request: Request, env: AuthEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/authorize" && request.method === "GET") return authorize(request, env);
    if (url.pathname === "/authorize" && request.method === "POST") return approve(request, env);
    if (url.pathname === "/callback" && request.method === "GET") return callback(request, env);
    if (url.pathname === "/health") return Response.json({ service: "postlain-plugin-auth", status: "ok" });
    return new Response("Not Found", { status: 404 });
  }
};
