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

test("GET /assets/postlain-icon.png serves the POSTLAIN brand icon", async () => {
  const res = await OwnerAuthorizationHandler.fetch(
    new Request(BASE_URL + "/assets/postlain-icon.png"),
    {}
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  assert.match(res.headers.get("cache-control") ?? "", /immutable/);
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.ok(bytes.length > 1000);
  assert.deepEqual(Array.from(bytes.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
});

test("GET /.well-known/postlain-app.json returns canonical public app metadata", async () => {
  const res = await OwnerAuthorizationHandler.fetch(
    new Request(BASE_URL + "/.well-known/postlain-app.json"),
    {}
  );
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /application\/json/i);
  assert.match(res.headers.get("cache-control") ?? "", /max-age=60/);
  const body = await res.json() as {
    id: string;
    name: string;
    title: string;
    description: string;
    developer: string;
    websiteUrl: string;
    mcpEndpoint: string;
    iconUrl: string;
    serverVersion: string;
    releaseChannel: string;
  };
  assert.equal(body.id, "postlain-plugin");
  assert.equal(body.name, "POSTLAIN");
  assert.equal(body.title, "POSTLAIN");
  assert.match(body.description, /POSTLAIN/);
  assert.equal(body.developer, "POSTLAIN");
  assert.equal(body.websiteUrl, "https://postlain.com");
  assert.equal(body.mcpEndpoint, "https://mcp.postlain.com/mcp");
  assert.equal(body.iconUrl, "https://mcp.postlain.com/assets/postlain-icon.png?v=0.1.0");
  assert.equal(body.serverVersion, "0.1.0");
  assert.equal(body.releaseChannel, "production");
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

test("GET /.well-known/oauth-protected-resource returns RFC 9728 metadata", async () => {
  const mcpResource = BASE_URL + "/mcp";
  const res = await OwnerAuthorizationHandler.fetch(
    new Request(BASE_URL + "/.well-known/oauth-protected-resource"),
    { MCP_RESOURCE: mcpResource }
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=300");
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  assert.deepEqual(await res.json(), {
    resource: mcpResource,
    authorization_servers: [BASE_URL],
    bearer_methods_supported: ["header"],
    scopes_supported: ["mcp:read", "mcp:write"]
  });
});

test("OPTIONS /.well-known/oauth-protected-resource returns CORS preflight", async () => {
  const res = await OwnerAuthorizationHandler.fetch(
    new Request(BASE_URL + "/.well-known/oauth-protected-resource", { method: "OPTIONS" }),
    {}
  );
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
});

test("GET /.well-known/oauth-protected-resource fails closed when MCP_RESOURCE is missing or invalid", async () => {
  for (const env of [{}, { MCP_RESOURCE: "" }, { MCP_RESOURCE: "not-a-url" }, { MCP_RESOURCE: "ftp://example.com/mcp" }]) {
    const res = await OwnerAuthorizationHandler.fetch(
      new Request(BASE_URL + "/.well-known/oauth-protected-resource"),
      env
    );
    assert.equal(res.status, 500);
    const body = await res.json() as { error: string };
    assert.equal(body.error, "server_error");
  }
});

test("consent page CSP form-action allows ChatGPT, Gemini, Antigravity, Claude, and loopback origins", async () => {
  const oauth = createOAuth();
  const res = await OwnerAuthorizationHandler.fetch(
    new Request(BASE_URL + "/authorize"),
    { OAUTH_PROVIDER: oauth }
  );
  assert.equal(res.status, 200);
  const csp = res.headers.get("content-security-policy") ?? "";
  for (const expected of [
    "form-action 'self'",
    "https://chatgpt.com",
    "https://*.openai.com",
    "https://oauth-redirect.googleusercontent.com",
    "https://oauth-redirect-sandbox.googleusercontent.com",
    "https://oauth-redirect-test.googleusercontent.com",
    "https://antigravity.google",
    "https://claude.ai",
    "http://127.0.0.1:*",
    "http://localhost:*"
  ]) {
    assert.ok(csp.includes(expected), "Expected CSP to include " + expected + ", got: " + csp);
  }
});

test("consent page CSP dynamically adds safe https redirectUri origin and rejects unsafe schemes", async () => {
  const baseOAuth = createOAuth();
  const customOAuth = {
    ...baseOAuth,
    async parseAuthRequest() {
      return {
        responseType: "code",
        clientId: "client-custom",
        redirectUri: "https://custom-client.example/oauth/cb",
        scope: ["mcp:read"],
        state: "s"
      } as AuthRequest;
    }
  } as unknown as OAuthHelpers;
  const okRes = await OwnerAuthorizationHandler.fetch(
    new Request(BASE_URL + "/authorize"),
    { OAUTH_PROVIDER: customOAuth }
  );
  assert.ok((okRes.headers.get("content-security-policy") ?? "").includes("https://custom-client.example"));

  const unsafeOAuth = {
    ...baseOAuth,
    async parseAuthRequest() {
      return {
        responseType: "code",
        clientId: "client-bad",
        redirectUri: "javascript:alert(1)",
        scope: ["mcp:read"],
        state: "s"
      } as AuthRequest;
    }
  } as unknown as OAuthHelpers;
  const badRes = await OwnerAuthorizationHandler.fetch(
    new Request(BASE_URL + "/authorize"),
    { OAUTH_PROVIDER: unsafeOAuth }
  );
  assert.ok(!(badRes.headers.get("content-security-policy") ?? "").includes("javascript:"));
});

