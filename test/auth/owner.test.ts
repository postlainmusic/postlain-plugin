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
        redirectUri: "https://chatgpt.com/callback",
        scope: ["mcp:read"],
        state: "client-state"
      } as AuthRequest;
    },
    async describeConsent() {
      return {
        clientName: "ChatGPT",
        clientDomain: "chatgpt.com",
        redirectHost: "chatgpt.com",
        redirectIsLoopback: false,
        scope: ["mcp:read"]
      };
    },
    async beginConsent(request: AuthRequest) {
      const handle = "handle-" + (++sequence);
      pending.set(handle, request);
      return { handle, headers: headers() };
    },
    async approveConsent(request: Request, handle: string, options?: { scope: string[] }) {
      assert.match(request.headers.get("cookie") ?? "", /__Host-oauth-consent-test=browser-bound/);
      const stored = pending.get(handle);
      assert.ok(stored, "Consent handle must exist and be unused");
      pending.delete(handle);
      return {
        request: { ...stored, scope: options?.scope ?? stored.scope } as AuthRequest,
        headers: new Headers({ "set-cookie": "__Host-oauth-consent-test=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax" })
      };
    },
    async denyConsent(request: Request, handle: string) {
      assert.match(request.headers.get("cookie") ?? "", /__Host-oauth-consent-test=browser-bound/);
      assert.ok(pending.has(handle), "Consent handle must exist and be unused");
      pending.delete(handle);
      return {
        headers: new Headers({
          location: "https://chatgpt.com/callback?error=access_denied",
          "set-cookie": "__Host-oauth-consent-test=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax"
        })
      };
    },
    async completeAuthorization(options: { scope: string[] }) {
      completedScope = options.scope;
      return { redirectTo: "https://chatgpt.com/callback?code=ok&state=client-state" };
    },
    getCompletedScope() { return completedScope; }
  };
  return mock as unknown as TestOAuth;
}

function hidden(html: string, name: string): string {
  const match = html.match(new RegExp("name='" + name + "' value='([^']+)'"));
  assert.ok(match, "Expected hidden input " + name);
  return match[1];
}

function makeConsentForm(html: string, decision = "approve", scopes = ["mcp:read"]): URLSearchParams {
  const form = new URLSearchParams({ handle: hidden(html, "handle"), decision, restart_url: hidden(html, "restart_url") });
  for (const scope of scopes) form.append("scope", scope);
  return form;
}

function env(oauth: TestOAuth) {
  return { OAUTH_PROVIDER: oauth };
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

test("authorization renders requested scopes and preserves the provider browser cookie", async () => {
  const oauth = createOAuth();
  const res = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), env(oauth));
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Connect POSTLAIN/);
  assert.match(html, /chatgpt\.com/);
  assert.ok(hidden(html, "handle"));
  assert.match(html, /mcp:read/);
  assert.doesNotMatch(html, /name='scope'/);
  assert.doesNotMatch(html, /scope_payload|scope_sig/);
  const consentCookie = res.headers.getSetCookie().find((cookie) => /__Host-oauth-consent-test=/.test(cookie));
  assert.ok(consentCookie);
  assert.match(consentCookie, /SameSite=Lax/i);
  assert.doesNotMatch(consentCookie, /Partitioned/i);
  assert.match(consentCookie, /HttpOnly/i);
  assert.match(consentCookie, /Secure/i);
  assert.ok(!res.headers.getSetCookie().some((cookie) => /POSTLAIN_SCOPE/.test(cookie)));
});

test("OAuth consent completes using the provider transaction and browser-bound cookie", async () => {
  const oauth = createOAuth();
  const start = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), env(oauth));
  const html = await start.text();
  const result = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST",
    headers: { cookie: "__Host-oauth-consent-test=browser-bound" },
    body: makeConsentForm(html)
  }), env(oauth));
  assert.equal(result.status, 302);
  assert.equal(result.headers.get("location"), "https://chatgpt.com/callback?code=ok&state=client-state");
  assert.deepEqual(oauth.getCompletedScope(), ["mcp:read"]);
});

test("consent rejects missing or already-consumed provider-bound state", async () => {
  const oauth = createOAuth();
  const start = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), env(oauth));
  const html = await start.text();
  const form = makeConsentForm(html);
  const first = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST", headers: { cookie: "__Host-oauth-consent-test=browser-bound" }, body: form
  }), env(oauth));
  const second = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST", headers: { cookie: "__Host-oauth-consent-test=browser-bound" }, body: form
  }), env(oauth));
  assert.equal(first.status, 302);
  assert.equal(second.status, 400);
  const diagnostic = await second.text();
  assert.match(diagnostic, /browser-bound consent check rejected this request/i);
  assert.doesNotMatch(diagnostic, /__Host-oauth-consent-test=browser-bound/);
});

test("posted scope fields cannot change the provider-stored requested scopes", async () => {
  const oauth = createOAuth();
  const start = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), env(oauth));
  const html = await start.text();
  const result = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST",
    headers: { cookie: "__Host-oauth-consent-test=browser-bound" },
    body: makeConsentForm(html, "approve", ["mcp:read", "mcp:write"])
  }), env(oauth));
  assert.equal(result.status, 302);
  assert.deepEqual(oauth.getCompletedScope(), ["mcp:read"]);
});

test("consent denial consumes the handle and redirects with access_denied", async () => {
  const oauth = createOAuth();
  const start = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), env(oauth));
  const html = await start.text();
  const result = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST",
    headers: { cookie: "__Host-oauth-consent-test=browser-bound" },
    body: makeConsentForm(html, "deny", [])
  }), env(oauth));
  assert.equal(result.status, 302);
  assert.equal(result.headers.get("location"), "https://chatgpt.com/callback?error=access_denied");
});

test("consent rejection offers a safe same-origin browser recovery link", async () => {
  const oauth = createOAuth();
  const start = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize?client_id=client-1"), env(oauth));
  const html = await start.text();
  const result = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST",
    body: makeConsentForm(html)
  }), env(oauth));
  assert.equal(result.status, 400);
  const diagnostic = await result.text();
  assert.match(diagnostic, /Open connection in browser/);
  assert.match(diagnostic, /target='_blank'/);
  assert.match(diagnostic, /postlain-plugin\.example\.workers\.dev\/authorize\?client_id=client-1/);
});

test("consent recovery never renders a cross-origin URL", async () => {
  const oauth = createOAuth();
  const start = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), env(oauth));
  const html = await start.text();
  const form = makeConsentForm(html);
  form.set("restart_url", "https://attacker.example/authorize");
  const result = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize", {
    method: "POST",
    body: form
  }), env(oauth));
  const diagnostic = await result.text();
  assert.doesNotMatch(diagnostic, /attacker\.example/);
  assert.doesNotMatch(diagnostic, /Open connection in browser/);
});
