import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import type { AuthRequest, OAuthHelpers } from "@cloudflare/workers-oauth-provider";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") return { url: "data:text/javascript,export class WorkerEntrypoint {}", shortCircuit: true };
    return nextResolve(specifier);
  }
});
const { OwnerAuthorizationHandler } = await import("../../src/auth/owner");
const BASE_URL = "https://postlain-plugin.example.workers.dev";

type TestOAuth = OAuthHelpers & { getCompletedScope: () => string[] | undefined };

function createOAuth(): TestOAuth {
  const pending = new Map<string, AuthRequest>();
  let sequence = 0;
  let completedScope: string[] | undefined;
  const headers = () => new Headers({
    "set-cookie": "__Host-oauth-consent-test=browser-bound; Path=/; Secure; HttpOnly; SameSite=Lax"
  });
  const mock = {
    async parseAuthRequest() {
      return {
        responseType: "code",
        clientId: "client-1",
        redirectUri: "https://claude.ai/callback",
        scope: ["mcp:read"],
        state: "client-state"
      } as AuthRequest;
    },
    async describeConsent() {
      return {
        clientName: "ChatGPT",
        clientDomain: "claude.ai",
        redirectHost: "claude.ai",
        redirectIsLoopback: false,
        scope: ["mcp:read"]
      };
    },
    async beginConsent(request: AuthRequest) {
      const handle = "handle-" + (++sequence);
      pending.set(handle, request);
      return { handle, headers: headers() };
    },
    async approveConsent(request: Request, handle: string, options: { scope: string[] }) {
      assert.match(request.headers.get("cookie") ?? "", /__Host-oauth-consent-test=browser-bound/);
      const stored = pending.get(handle);
      assert.ok(stored, "Consent handle must exist and be unused");
      pending.delete(handle);
      return {
        request: { ...stored, scope: options.scope } as AuthRequest,
        headers: new Headers({ "set-cookie": "__Host-oauth-consent-test=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax" })
      };
    },
    async denyConsent(request: Request, handle: string) {
      assert.match(request.headers.get("cookie") ?? "", /__Host-oauth-consent-test=browser-bound/);
      assert.ok(pending.has(handle), "Consent handle must exist and be unused");
      pending.delete(handle);
      return {
        headers: new Headers({
          location: "https://claude.ai/callback?error=access_denied",
          "set-cookie": "__Host-oauth-consent-test=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax"
        })
      };
    },
    async completeAuthorization(options: { scope: string[] }) {
      completedScope = options.scope;
      return { redirectTo: "https://claude.ai/callback?code=ok&state=client-state" };
    },
    getCompletedScope() {
      return completedScope;
    }
  };
  return mock as unknown as TestOAuth;
}

function hidden(html: string, name: string): string {
  const match = html.match(new RegExp("name='" + name + "' value='([^']+)'"));
  assert.ok(match, "Expected hidden input " + name);
  return match[1];
}

function cookieHeader(headers: Headers): string {
  const cookies = headers.getSetCookie().map((cookie) => cookie.split(";", 1)[0]);
  assert.ok(cookies.length > 0, "Expected Set-Cookie headers");
  return cookies.join("; ");
}

function makeConsentForm(html: string, decision = "approve", scopes = ["mcp:read"]): URLSearchParams {
  const form = new URLSearchParams({
    handle: hidden(html, "handle"),
    scope_payload: hidden(html, "scope_payload"),
    scope_sig: hidden(html, "scope_sig"),
    decision
  });
  for (const scope of scopes) form.append("scope", scope);
  return form;
}

test("GET /health returns ok JSON", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/health"), {});
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { service: "postlain-plugin", status: "ok" });
});

test("unknown route returns 404", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/missing"), {});
  assert.equal(res.status, 404);
});

test("authorization page uses Cloudflare one-time consent handle and partitioned browser cookies", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), {
    OAUTH_PROVIDER: createOAuth()
  });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Connect POSTLAIN/);
  assert.match(html, /claude\.ai/);
  assert.match(html, /Connect this AI app/);
  assert.doesNotMatch(html, /ChatGPT client/);
  assert.ok(hidden(html, "handle"));
  assert.ok(hidden(html, "scope_payload"));
  assert.ok(hidden(html, "scope_sig"));
  assert.match(html, /name='scope' value='mcp:read'/);
  const cookies = res.headers.getSetCookie();
  assert.ok(cookies.some((cookie) => /__Host-oauth-consent-test=/.test(cookie)));
  assert.ok(cookies.some((cookie) => /__Host-POSTLAIN_SCOPE_/.test(cookie)));
  for (const cookie of cookies) {
    assert.match(cookie, /Secure/i);
    assert.match(cookie, /SameSite=None/i);
    assert.match(cookie, /Partitioned/i);
  }
  assert.match(res.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
  assert.match(res.headers.get("content-security-policy") ?? "", /form-action 'self'/);
  assert.doesNotMatch(res.headers.get("content-security-policy") ?? "", /chatgpt|openai/i);
  assert.doesNotMatch(html, /type='password'|access_code|Password/);
});

test("OAuth consent completes with browser-bound one-time handle and signed requested scopes", async () => {
  const oauth = createOAuth();
  const start = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), {
    OAUTH_PROVIDER: oauth
  });
  const html = await start.text();
  const result = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST",
    headers: { cookie: cookieHeader(start.headers) },
    body: makeConsentForm(html)
  }), { OAUTH_PROVIDER: oauth });
  assert.equal(result.status, 302);
  assert.equal(result.headers.get("location"), "https://claude.ai/callback?code=ok&state=client-state");
  assert.deepEqual(oauth.getCompletedScope(), ["mcp:read"]);
  assert.ok(result.headers.getSetCookie().some((cookie) => /Max-Age=0/i.test(cookie)));
});

test("consent rejects a POST when the browser omits its binding cookies", async () => {
  const oauth = createOAuth();
  const start = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), {
    OAUTH_PROVIDER: oauth
  });
  const html = await start.text();
  const result = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST",
    body: makeConsentForm(html)
  }), { OAUTH_PROVIDER: oauth });
  assert.equal(result.status, 400);
  assert.match(await result.text(), /could not be verified in this browser/);
});

test("consent rejects a tampered scope payload signature", async () => {
  const oauth = createOAuth();
  const start = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), {
    OAUTH_PROVIDER: oauth
  });
  const html = await start.text();
  const form = makeConsentForm(html);
  form.set("scope_sig", "tampered-signature");
  const result = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST",
    headers: { cookie: cookieHeader(start.headers) },
    body: form
  }), { OAUTH_PROVIDER: oauth });
  assert.equal(result.status, 400);
  assert.match(await result.text(), /signature could not be verified/);
});

test("consent rejects an empty approval instead of restoring all requested scopes", async () => {
  const oauth = createOAuth();
  const start = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), {
    OAUTH_PROVIDER: oauth
  });
  const html = await start.text();
  const result = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST",
    headers: { cookie: cookieHeader(start.headers) },
    body: makeConsentForm(html, "approve", [])
  }), { OAUTH_PROVIDER: oauth });
  assert.equal(result.status, 400);
  assert.match(await result.text(), /No requested access was approved/);
  assert.equal(oauth.getCompletedScope(), undefined);
});

test("consent cannot grant scopes that were not requested on the signed consent page", async () => {
  const oauth = createOAuth();
  const start = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), {
    OAUTH_PROVIDER: oauth
  });
  const html = await start.text();
  const result = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST",
    headers: { cookie: cookieHeader(start.headers) },
    body: makeConsentForm(html, "approve", ["mcp:read", "mcp:write"])
  }), { OAUTH_PROVIDER: oauth });
  assert.equal(result.status, 302);
  assert.deepEqual(oauth.getCompletedScope(), ["mcp:read"]);
});

test("consent handle cannot be replayed after a successful approval", async () => {
  const oauth = createOAuth();
  const start = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), {
    OAUTH_PROVIDER: oauth
  });
  const html = await start.text();
  const cookies = cookieHeader(start.headers);
  const first = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST",
    headers: { cookie: cookies },
    body: makeConsentForm(html)
  }), { OAUTH_PROVIDER: oauth });
  const second = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST",
    headers: { cookie: cookies },
    body: makeConsentForm(html)
  }), { OAUTH_PROVIDER: oauth });
  assert.equal(first.status, 302);
  assert.equal(second.status, 400);
});

test("consent denial consumes the handle and redirects with access_denied", async () => {
  const oauth = createOAuth();
  const start = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), {
    OAUTH_PROVIDER: oauth
  });
  const html = await start.text();
  const result = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST",
    headers: { cookie: cookieHeader(start.headers) },
    body: makeConsentForm(html, "deny", [])
  }), { OAUTH_PROVIDER: oauth });
  assert.equal(result.status, 302);
  assert.equal(result.headers.get("location"), "https://chatgpt.com/callback?error=access_denied");
});
