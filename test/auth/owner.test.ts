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
interface StoredAuthRequest { state_hash: string; request_json: string; csrf_hash: string; created_at: number; expires_at: number; }
function createInMemoryD1(): D1Database {
  const rows = new Map<string, StoredAuthRequest>();
  const statement = (sql: string, params: unknown[] = []) => ({
    bind(...values: unknown[]) { return statement(sql, values); },
    async run() {
      if (sql.startsWith("INSERT INTO owner_auth_requests(")) {
        const [state_hash, request_json, csrf_hash, created_at, expires_at] = params as [string,string,string,number,number];
        rows.set(state_hash, { state_hash, request_json, csrf_hash, created_at, expires_at });
        return { success: true };
      }
      if (sql.startsWith("DELETE FROM owner_auth_requests WHERE state_hash=?")) { rows.delete(String(params[0])); return { success: true }; }
      throw new Error("Unhandled run SQL: " + sql);
    },
    async first<T = Record<string, unknown>>(): Promise<T | null> {
      if (sql.startsWith("UPDATE owner_auth_requests SET csrf_hash='consumed'")) {
        const [state, csrf] = params as [string,string];
        const row = rows.get(state);
        if (!row || row.csrf_hash !== csrf || row.expires_at <= Number(params[2])) return null;
        row.csrf_hash = "consumed";
        return { request_json: row.request_json } as T;
      }
      throw new Error("Unhandled first SQL: " + sql);
    }
  });
  return { prepare(sql: string) { return statement(sql); } } as unknown as D1Database;
}
function mockOAuth(auth: Partial<AuthRequest> = {}): OAuthHelpers {
  return {
    async parseAuthRequest() {
      return { responseType:"code", clientId:auth.clientId ?? "", redirectUri:auth.redirectUri ?? "https://chatgpt.com/callback", scope:auth.scope ?? ["mcp:read"], state:auth.state ?? "client-state" } as AuthRequest;
    },
    async completeAuthorization() { return { redirectTo:"https://chatgpt.com/callback?code=ok&state=client-state" }; }
  } as unknown as OAuthHelpers;
}
function hidden(html: string, name: string): string {
  const match = html.match(new RegExp("name='" + name + "' value='([^']+)'"));
  assert.ok(match, "Expected hidden input " + name);
  return match[1];
}
test("GET /health returns ok JSON", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/health"), { PLUGIN_DB:createInMemoryD1() });
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{service:"postlain-plugin",status:"ok"});
});
test("unknown route returns 404", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/missing"), { PLUGIN_DB:createInMemoryD1() });
  assert.equal(res.status,404);
});
test("authorization page is passwordless", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"), { PLUGIN_DB:createInMemoryD1(), OAUTH_PROVIDER:mockOAuth({clientId:"client-1"}) });
  assert.equal(res.status,200);
  const html = await res.text();
  assert.match(html,/Connect POSTLAIN/);
  assert.doesNotMatch(html,/type='password'|access_code|Password/);
});
test("OAuth consent completes without a password", async () => {
  const db=createInMemoryD1(), oauth=mockOAuth({clientId:"client-1"});
  const start=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize"),{PLUGIN_DB:db,OAUTH_PROVIDER:oauth});
  const html=await start.text(), form=new FormData();
  form.set("state",hidden(html,"state")); form.set("csrf",hidden(html,"csrf")); form.set("decision","allow");
  const result=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize",{method:"POST",body:form}),{PLUGIN_DB:db,OAUTH_PROVIDER:oauth});
  assert.equal(result.status,302);
  assert.equal(result.headers.get("location"),"https://chatgpt.com/callback?code=ok&state=client-state");
});
test("invalid CSRF is rejected", async () => {
  const form=new FormData(); form.set("state","bad"); form.set("csrf","bad"); form.set("decision","allow");
  const res=await OwnerAuthorizationHandler.fetch(new Request(BASE_URL + "/authorize",{method:"POST",body:form}),{PLUGIN_DB:createInMemoryD1(),OAUTH_PROVIDER:mockOAuth({clientId:"client-1"})});
  assert.equal(res.status,400);
});
