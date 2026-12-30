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
  const res = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/health"), { PLUGIN_DB:{} as D1Database });
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{service:"postlain-plugin",status:"ok"});
});
test("unknown route returns 404", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/missing"), { PLUGIN_DB:{} as D1Database });
  assert.equal(res.status,404);
});
test("authorization page uses Cloudflare browser-bound consent handle", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), { PLUGIN_DB:{} as D1Database, OAUTH_PROVIDER:createOAuth() });
  assert.equal(res.status,200);
  const html=await res.text();
  assert.match(html,/Connect POSTLAIN/);
  assert.match(html,/chatgpt\.com/);
  assert.match(res.headers.get("set-cookie") ?? "",/__Host-oauth-consent-test/);
  assert.doesNotMatch(html,/type='password'|access_code|Password|name='state'|name='csrf'/);
});
test("OAuth consent completes using browser cookie and one-time handle", async () => {
  const oauth=createOAuth();
  const start=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"),{PLUGIN_DB:{} as D1Database,OAUTH_PROVIDER:oauth});
  const html=await start.text(), form=new FormData();
  form.set("handle",hidden(html,"handle")); form.set("decision","approve"); form.append("scope","mcp:read");
  const result=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize",{method:"POST",headers:{cookie:"__Host-oauth-consent-test=browser-bound"},body:form}),{PLUGIN_DB:{} as D1Database,OAUTH_PROVIDER:oauth});
  assert.equal(result.status,302);
  assert.equal(result.headers.get("location"),"https://chatgpt.com/callback?code=ok&state=client-state");
});
test("consent handle cannot be replayed", async () => {
  const oauth=createOAuth();
  const start=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"),{PLUGIN_DB:{} as D1Database,OAUTH_PROVIDER:oauth});
  const html=await start.text(), handle=hidden(html,"handle");
  const makeRequest=()=>new Request(BASE_URL + "/authorize",{method:"POST",headers:{cookie:"__Host-oauth-consent-test=browser-bound"},body:new URLSearchParams({handle,decision:"approve",scope:"mcp:read"})});
  const first=await OwnerAuthorizationHandler.fetch(makeRequest(),{PLUGIN_DB:{} as D1Database,OAUTH_PROVIDER:oauth});
  const second=await OwnerAuthorizationHandler.fetch(makeRequest(),{PLUGIN_DB:{} as D1Database,OAUTH_PROVIDER:oauth});
  assert.equal(first.status,302);
  assert.equal(second.status,400);
});
test("consent cannot be completed from a different browser", async () => {
  const oauth=createOAuth();
  const start=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"),{PLUGIN_DB:{} as D1Database,OAUTH_PROVIDER:oauth});
  const html=await start.text(), form=new URLSearchParams({handle:hidden(html,"handle"),decision:"approve",scope:"mcp:read"});
  const result=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize",{method:"POST",body:form}),{PLUGIN_DB:{} as D1Database,OAUTH_PROVIDER:oauth});
  assert.equal(result.status,400);
});
