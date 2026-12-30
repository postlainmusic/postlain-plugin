import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import type { AuthRequest, OAuthHelpers } from "@cloudflare/workers-oauth-provider";

// @cloudflare/workers-oauth-provider imports WorkerEntrypoint from cloudflare:workers at load time.
// Stub only that runtime-provided base class so the real OwnerAuthorizationHandler executes in Node.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") {
      return { url: "data:text/javascript,export class WorkerEntrypoint {}", shortCircuit: true };
    }
    return nextResolve(specifier, context);
  }
});

const { OwnerAuthorizationHandler } = await import("../../src/auth/owner");

const VALID_ACCESS_CODE = "test-owner-access-code-at-least-24-chars-long";
const BASE_URL = "https://postlain-plugin.example.workers.dev";

interface StoredAuthRequest {
  state_hash: string;
  request_json: string;
  csrf_hash: string;
  created_at: number;
  expires_at: number;
}

interface StoredAttempt {
  subject_hash: string;
  window_started_at: number;
  attempts: number;
  blocked_until: number;
}

function createInMemoryD1(): D1Database {
  const authRequests = new Map<string, StoredAuthRequest>();
  const authAttempts = new Map<string, StoredAttempt>();

  const makeStatement = (sql: string, params: unknown[] = []) => ({
    bind(...bound: unknown[]) {
      return makeStatement(sql, bound);
    },
    async run() {
      if (sql.startsWith("DELETE FROM owner_auth_requests WHERE expires_at < ?")) {
        const now = Number(params[0]);
        for (const [key, row] of authRequests.entries()) {
          if (row.expires_at < now) authRequests.delete(key);
        }
        return { success: true };
      }
      if (sql.startsWith("INSERT INTO owner_auth_requests(")) {
        const [state_hash, request_json, csrf_hash, created_at, expires_at] = params as [
          string, string, string, number, number
        ];
        authRequests.set(state_hash, { state_hash, request_json, csrf_hash, created_at, expires_at });
        return { success: true };
      }
      if (sql.startsWith("DELETE FROM owner_auth_requests WHERE state_hash=?")) {
        authRequests.delete(String(params[0]));
        return { success: true };
      }
      if (sql.startsWith("INSERT INTO owner_auth_attempts(")) {
        const [subject_hash, now, windowCutoff, , , blockUntil] = params as [
          string, number, number, number, number, number
        ];
        const existing = authAttempts.get(subject_hash);
        if (!existing) {
          authAttempts.set(subject_hash, { subject_hash, window_started_at: now, attempts: 1, blocked_until: 0 });
        } else {
          const reset = existing.window_started_at <= windowCutoff;
          const nextAttempts = reset ? 1 : existing.attempts + 1;
          existing.attempts = nextAttempts;
          existing.window_started_at = reset ? now : existing.window_started_at;
          if (nextAttempts >= 5) existing.blocked_until = blockUntil;
        }
        return { success: true };
      }
      if (sql.startsWith("DELETE FROM owner_auth_attempts WHERE subject_hash=?")) {
        authAttempts.delete(String(params[0]));
        return { success: true };
      }
      throw new Error(`Unhandled run SQL in stub: ${sql}`);
    },
    async first<T = Record<string, unknown>>(): Promise<T | null> {
      if (sql.startsWith("UPDATE owner_auth_requests SET csrf_hash='consumed'")) {
        const [state_hash, csrf_hash, now] = params as [string, string, number];
        const row = authRequests.get(state_hash);
        if (!row || row.csrf_hash !== csrf_hash || row.expires_at <= now) return null;
        row.csrf_hash = "consumed";
        return { request_json: row.request_json } as T;
      }
      if (sql.startsWith("SELECT blocked_until FROM owner_auth_attempts WHERE subject_hash=?")) {
        const row = authAttempts.get(String(params[0]));
        return row ? ({ blocked_until: row.blocked_until } as T) : null;
      }
      throw new Error(`Unhandled first SQL in stub: ${sql}`);
    }
  });

  return {
    prepare(sql: string) {
      return makeStatement(sql);
    }
  } as unknown as D1Database;
}

function createMockOAuthHelpers(authRequest: Partial<AuthRequest> = {}): OAuthHelpers {
  return {
    async parseAuthRequest() {
      return {
        responseType: "code",
        clientId: authRequest.clientId ?? "",
        redirectUri: authRequest.redirectUri ?? "https://chatgpt.com/callback",
        scope: authRequest.scope ?? ["mcp:read"],
        state: authRequest.state ?? "client-state"
      } as AuthRequest;
    },
    async completeAuthorization() {
      return { redirectTo: "https://chatgpt.com/callback?code=ok&state=client-state" };
    }
  } as unknown as OAuthHelpers;
}

function extractHidden(html: string, name: string): string {
  const match = html.match(new RegExp(`name='${name}' value='([^']+)'`));
  assert.ok(match, `Expected hidden input ${name}`);
  return match[1];
}

function extractCookie(response: Response, name: string): string {
  const header = response.headers.get("set-cookie") ?? "";
  const match = header.match(new RegExp(`${name}=([^;]+)`));
  assert.ok(match, `Expected cookie ${name}`);
  return match[1];
}

test("GET /health returns ok JSON", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(`${BASE_URL}/health`), {
    PLUGIN_DB: createInMemoryD1(),
    OWNER_ACCESS_CODE: VALID_ACCESS_CODE
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { service: "postlain-plugin", status: "ok" });
});

test("unknown route returns 404", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(`${BASE_URL}/does-not-exist`), {
    PLUGIN_DB: createInMemoryD1(),
    OWNER_ACCESS_CODE: VALID_ACCESS_CODE
  });
  assert.equal(res.status, 404);
});

test("GET /authorize without OAUTH_PROVIDER returns 503", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(`${BASE_URL}/authorize`), {
    PLUGIN_DB: createInMemoryD1(),
    OWNER_ACCESS_CODE: VALID_ACCESS_CODE
  });
  assert.equal(res.status, 503);
  assert.match(res.headers.get("content-type") ?? "", /^text\/html/);
});

test("GET /authorize with missing clientId returns 400 HTML", async () => {
  const res = await OwnerAuthorizationHandler.fetch(new Request(`${BASE_URL}/authorize`), {
    PLUGIN_DB: createInMemoryD1(),
    OWNER_ACCESS_CODE: VALID_ACCESS_CODE,
    OAUTH_PROVIDER: createMockOAuthHelpers({ clientId: "" })
  });
  assert.equal(res.status, 400);
  assert.match(res.headers.get("content-type") ?? "", /^text\/html/);
});

test("POST /authorize rejects CSRF mismatch and clears cookie", async () => {
  const db = createInMemoryD1();
  const form = new FormData();
  form.set("state", "some-state");
  form.set("csrf", "form-csrf");
  form.set("decision", "allow");
  form.set("access_code", VALID_ACCESS_CODE);

  const res = await OwnerAuthorizationHandler.fetch(
    new Request(`${BASE_URL}/authorize`, {
      method: "POST",
      headers: { cookie: "__Host-POSTLAIN_OWNER_CSRF=different-csrf" },
      body: form
    }),
    {
      PLUGIN_DB: db,
      OWNER_ACCESS_CODE: VALID_ACCESS_CODE,
      OAUTH_PROVIDER: createMockOAuthHelpers({ clientId: "client-1" })
    }
  );
  assert.equal(res.status, 400);
  assert.match(res.headers.get("set-cookie") ?? "", /Max-Age=0/);
});

test("POST /authorize rejects wrong access code and locks after 5 attempts", async () => {
  const db = createInMemoryD1();
  const oauth = createMockOAuthHelpers({ clientId: "client-1" });
  const env = { PLUGIN_DB: db, OWNER_ACCESS_CODE: VALID_ACCESS_CODE, OAUTH_PROVIDER: oauth };

  for (let i = 1; i <= 5; i += 1) {
    const startRes = await OwnerAuthorizationHandler.fetch(new Request(`${BASE_URL}/authorize`), env);
    assert.equal(startRes.status, 200);
    const html = await startRes.text();
    const state = extractHidden(html, "state");
    const csrf = extractHidden(html, "csrf");
    const csrfCookie = extractCookie(startRes, "__Host-POSTLAIN_OWNER_CSRF");

    const form = new FormData();
    form.set("state", state);
    form.set("csrf", csrf);
    form.set("decision", "allow");
    form.set("access_code", "wrong-code");

    const postRes = await OwnerAuthorizationHandler.fetch(
      new Request(`${BASE_URL}/authorize`, {
        method: "POST",
        headers: {
          cookie: `__Host-POSTLAIN_OWNER_CSRF=${csrfCookie}`,
          "cf-connecting-ip": "203.0.113.10"
        },
        body: form
      }),
      env
    );
    assert.equal(postRes.status, 403, `Attempt ${i} should return 403`);
  }

  // 6th attempt should be locked with 429
  const startRes = await OwnerAuthorizationHandler.fetch(new Request(`${BASE_URL}/authorize`), env);
  const html = await startRes.text();
  const form = new FormData();
  form.set("state", extractHidden(html, "state"));
  form.set("csrf", extractHidden(html, "csrf"));
  form.set("decision", "allow");
  form.set("access_code", VALID_ACCESS_CODE);

  const lockedRes = await OwnerAuthorizationHandler.fetch(
    new Request(`${BASE_URL}/authorize`, {
      method: "POST",
      headers: {
        cookie: `__Host-POSTLAIN_OWNER_CSRF=${extractCookie(startRes, "__Host-POSTLAIN_OWNER_CSRF")}`,
        "cf-connecting-ip": "203.0.113.10"
      },
      body: form
    }),
    env
  );
  assert.equal(lockedRes.status, 429);
  assert.ok(Number(lockedRes.headers.get("retry-after")) > 0);
});
