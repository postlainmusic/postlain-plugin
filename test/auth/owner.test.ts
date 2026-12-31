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

function createOAuth(): OAuthHelpers {
  const pending = new Map<string, AuthRequest>();
  let sequence = 0;
  const headers = () => new Headers({ "set-cookie": "__Host-oauth-consent-test=browser-bound; Path=/; Secure; HttpOnly; SameSite=Lax" });
  return {
    async parseAuthRequest() {
      return { responseType:"code", clientId:"client-1", redirectUri:"https://chatgpt.com/callback", scope:["mcp:read"], state:"client-state" } as AuthRequest;
    },
    async describeConsent() {
      return { clientName:"ChatGPT", clientDomain:"chatgpt.com", redirectHost:"chatgpt.com", redirectIsLoopback:false, scope:["mcp:read"] };
    },
    async beginConsent(request: AuthRequest) {
      const handle="handle-" + (++sequence);
      pending.set(handle, request);
      return { handle, headers:headers() };
    },
    async approveConsent(request: Request, handle: string, options: {scope:string[]}) {
      assert.match(request.headers.get("cookie") ?? "", /__Host-oauth-consent-test=browser-bound/);
      const stored=pending.get(handle);
      assert.ok(stored,"Consent handle must exist");
      pending.delete(handle);
      return { request: { ...stored, scope:options.scope } as AuthRequest, headers:new Headers() };
    },
    async denyConsent(request: Request, handle: string) {
      assert.match(request.headers.get("cookie") ?? "", /__Host-oauth-consent-test=browser-bound/);
      assert.ok(pending.has(handle),"Consent handle must exist");
      pending.delete(handle);
      return { headers:new Headers({location:"https://chatgpt.com/callback?error=access_denied"}) };
    },
    async completeAuthorization() {
      return { redirectTo:"https://chatgpt.com/callback?code=ok&state=client-state" };
    }
  } as unknown as OAuthHelpers;
}
function hidden(html: string, name: string): string {
  const match = html.match(new RegExp("name='" + name + "' value='([^']+)'"));
  assert.ok(match, "Expected hidden input " + name);
  return match[1];
}
test("GET /health returns ok JSON", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/health"), {});
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{service:"postlain-plugin",status:"ok"});
});
test("unknown route returns 404", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/missing"), {});
  assert.equal(res.status,404);
});
function extractCookie(setCookie: string | null, name: string): string {
  assert.ok(setCookie, "Expected Set-Cookie header");
  const match = setCookie.match(new RegExp(name + "=([^;]+)"));
  assert.ok(match, "Expected cookie " + name);
  return name + "=" + match[1];
}
test("authorization page uses browser-bound HMAC consent cookie and signed payload", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), { OAUTH_PROVIDER:createOAuth() });
  assert.equal(res.status,200);
  const html=await res.text();
  assert.match(html,/Connect POSTLAIN/);
  assert.match(html,/chatgpt\.com/);
  assert.match(res.headers.get("set-cookie") ?? "",/__Host-POSTLAIN_CONSENT=/);
  assert.ok(hidden(html,"payload"));
  assert.ok(hidden(html,"sig"));
  assert.doesNotMatch(html,/type='password'|access_code|Password/);
});
test("OAuth consent completes using browser cookie and valid HMAC signature", async () => {
  const oauth=createOAuth();
  const start=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"),{OAUTH_PROVIDER:oauth});
  const html=await start.text();
  const cookieHeader=extractCookie(start.headers.get("set-cookie"),"__Host-POSTLAIN_CONSENT");
  const form=new FormData();
  form.set("payload",hidden(html,"payload")); form.set("sig",hidden(html,"sig")); form.set("decision","approve"); form.append("scope","mcp:read");
  const result=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize",{method:"POST",headers:{cookie:cookieHeader},body:form}),{OAUTH_PROVIDER:oauth});
  assert.equal(result.status,302);
  assert.equal(result.headers.get("location"),"https://chatgpt.com/callback?code=ok&state=client-state");
});
test("consent fails when signature is tampered", async () => {
  const oauth=createOAuth();
  const start=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"),{OAUTH_PROVIDER:oauth});
  const html=await start.text();
  const cookieHeader=extractCookie(start.headers.get("set-cookie"),"__Host-POSTLAIN_CONSENT");
  const form=new URLSearchParams({payload:hidden(html,"payload"),sig:"tampered-sig",decision:"approve",scope:"mcp:read"});
  const result=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize",{method:"POST",headers:{cookie:cookieHeader},body:form}),{OAUTH_PROVIDER:oauth});
  assert.equal(result.status,400);
});
test("consent fails closed when the browser-bound cookie is missing", async () => {
  const oauth=createOAuth();
  const start=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"),{OAUTH_PROVIDER:oauth});
  const html=await start.text(), form=new URLSearchParams({payload:hidden(html,"payload"),sig:hidden(html,"sig"),decision:"approve",scope:"mcp:read"});
  const result=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize",{method:"POST",body:form}),{OAUTH_PROVIDER:oauth});
  assert.equal(result.status,400);
  assert.match(await result.text(),/could not be verified in this browser/);
});

test("consent rejects approval when no requested scope is approved", async () => {
  const oauth=createOAuth();
  const start=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"),{OAUTH_PROVIDER:oauth});
  const html=await start.text();
  const cookieHeader=extractCookie(start.headers.get("set-cookie"),"__Host-POSTLAIN_CONSENT");
  const form=new URLSearchParams({payload:hidden(html,"payload"),sig:hidden(html,"sig"),decision:"approve"});
  const result=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize",{method:"POST",headers:{cookie:cookieHeader},body:form}),{OAUTH_PROVIDER:oauth});
  assert.equal(result.status,400);
  assert.match(await result.text(),/No requested access was approved/);
});
