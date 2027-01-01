import test from "node:test";
import assert from "node:assert/strict";
import {
  callGitHub,
  callCloudflare,
  repoCommitBatch,
  pagesDeployAudit,
  r2ManifestCheck,
  ciRunsSummary,
  PLATFORM_API_MAX_REQUEST_BYTES,
  PLATFORM_API_MAX_RESPONSE_BYTES,
  platformCommitRequestHash,
  type PlatformEnv
} from "../../src/core/platform-admin";

const HEAD = "a".repeat(40);
const BASE_TREE = "b".repeat(40);
const NEXT_TREE = "c".repeat(40);
const NEXT_COMMIT = "d".repeat(40);

function env(overrides: Partial<PlatformEnv> = {}): PlatformEnv {
  return { GITHUB_TOKEN: "test-github-token", CF_API_TOKEN: "test-cloudflare-token", CF_ACCOUNT_ID: "default-account", ...overrides };
}
function response(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "x-test": "present" } });
}
function mockKv(initial: string | null = null) {
  let value = initial;
  const writes: Array<{ key: string; value: string; options?: unknown }> = [];
  const kv = {
    get: async (key: string) => value,
    put: async (key: string, next: string, options?: unknown) => { value = next; writes.push({ key, value: next, options }); }
  } as unknown as KVNamespace;
  return { kv, writes, read: () => value };
}

test("callGitHub sends token-authenticated requests to the canonical GitHub API origin", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(String(input), "https://api.github.com/repos/postlainmusic/postlain-plugin?per_page=2");
    assert.equal(init?.method, "GET");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-github-token");
    return response({ full_name: "postlainmusic/postlain-plugin" });
  }) as typeof fetch;
  try {
    const result = await callGitHub(env(), { path: "/repos/postlainmusic/postlain-plugin", query: { per_page: 2 } });
    assert.equal(result.ok, true);
    assert.equal(result.status, 200);
    assert.equal((result.data as any).full_name, "postlainmusic/postlain-plugin");
  } finally { globalThis.fetch = originalFetch; }
});

test("callCloudflare supports arbitrary token-authorized account paths without rewriting them", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(String(input), "https://api.cloudflare.com/client/v4/accounts/another-account/workers/scripts");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-cloudflare-token");
    assert.ok(init?.signal instanceof AbortSignal);
    return response({ success: true, result: [{ id: "worker-a" }] });
  }) as typeof fetch;
  try {
    const result = await callCloudflare(env(), { path: "/accounts/another-account/workers/scripts" });
    assert.equal(result.ok, true);
    assert.equal((result.data as any).success, true);
  } finally { globalThis.fetch = originalFetch; }
});

test("platform API path normalization rejects traversal, scheme-relative and fragment paths", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls += 1; return response({}); }) as typeof fetch;
  try {
    for (const path of ["//evil.example/path", "/accounts/../users", "/accounts\\\\evil", "/workers#fragment", "https://evil.example"]) {
      await assert.rejects(() => callCloudflare(env(), { path }), /absolute, normalized path/);
    }
    assert.equal(calls, 0);
  } finally { globalThis.fetch = originalFetch; }
});

test("platform API calls enforce bounded request and response sizes", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    assert.ok(init?.signal instanceof AbortSignal);
    return new Response("x".repeat(PLATFORM_API_MAX_RESPONSE_BYTES + 1), { status: 200 });
  }) as typeof fetch;
  try {
    await assert.rejects(() => callGitHub(env(), {
      method: "POST",
      path: "/repos/postlainmusic/postlain-plugin/issues",
      body: { body: "x".repeat(PLATFORM_API_MAX_REQUEST_BYTES + 1) }
    }), /request body exceeded the size limit/);
    await assert.rejects(() => callGitHub(env(), { path: "/user", query: { q: "x".repeat(9000) } }), /query parameter exceeded the size limit/);
    await assert.rejects(() => callGitHub(env(), {
      path: "/user",
      query: Object.fromEntries(Array.from({ length: 5 }, (_, index) => ["q" + index, "x".repeat(1800)]))
    }), /query string exceeded the size limit/);
    await assert.rejects(() => callGitHub(env(), { path: "/" + "x".repeat(2050) }), /absolute, normalized path/);
    assert.equal(calls, 0);
    await assert.rejects(() => callGitHub(env(), { path: "/user" }), /response exceeded the size limit/);
    assert.equal(calls, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test("repoCommitBatch performs a guarded Git tree commit and stores its idempotent receipt", async () => {
  const originalFetch = globalThis.fetch;
  const kv = mockKv();
  const calls: Array<{ url: string; method: string; body?: any }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = String(init?.method || "GET");
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ url: String(input), method, body });
    if (calls.length === 1) return response({ object: { sha: HEAD } });
    if (calls.length === 2) return response({ tree: { sha: BASE_TREE } });
    if (calls.length === 3) return response({ sha: NEXT_TREE });
    if (calls.length === 4) return response({ sha: NEXT_COMMIT });
    if (calls.length === 5) return response({ ref: "refs/heads/main" });
    throw new Error("Unexpected GitHub API request");
  }) as typeof fetch;
  try {
    const result = await repoCommitBatch(env({ OAUTH_KV: kv.kv }), {
      owner: "postlainmusic", repo: "postlain-plugin", branch: "main",
      message: "Test guarded commit", expected_head_sha: HEAD,
      idempotency_key: "platform-test-commit-001",
      files: [{ path: "docs/test.txt", content: "verified" }]
    });
    assert.equal(result.ok, true);
    assert.equal(result.commit_sha, NEXT_COMMIT);
    assert.equal(calls.length, 5);
    assert.equal(calls[2].method, "POST");
    assert.equal(calls[3].body.parents[0], HEAD);
    assert.match(calls[3].body.message, /POSTLAIN-Idempotency-Key: platform-test-commit-001/);
    assert.equal(calls[4].method, "PATCH");
    assert.equal(kv.writes.length, 1);
    assert.equal(JSON.parse(kv.read() || "{}").result.commit_sha, NEXT_COMMIT);
  } finally { globalThis.fetch = originalFetch; }
});

test("repoCommitBatch rejects stale HEAD before creating any Git objects", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls += 1; return response({ object: { sha: "f".repeat(40) } }); }) as typeof fetch;
  try {
    await assert.rejects(() => repoCommitBatch(env({ OAUTH_KV: mockKv().kv }), {
      repo: "postlain-plugin", branch: "main", message: "Stale commit",
      expected_head_sha: HEAD, idempotency_key: "platform-test-stale-001",
      files: [{ path: "README.md", content: "must not write" }]
    }), /Stale HEAD/);
    assert.equal(calls, 2);
  } finally { globalThis.fetch = originalFetch; }
});

test("repoCommitBatch returns a matching cached idempotency receipt without calling GitHub again", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  const request = {
    owner: "postlainmusic", repo: "postlain-plugin", branch: "main", message: "Replay",
    expectedHead: HEAD, files: [{ path: "README.md", content: "same", mode: "100644" as const }]
  };
  const cached = JSON.stringify({
    requestHash: await platformCommitRequestHash(request),
    result: { ok: true, repository: "postlainmusic/postlain-plugin", branch: "main", commit_sha: NEXT_COMMIT }
  });
  globalThis.fetch = (async () => { calls += 1; return response({}); }) as typeof fetch;
  try {
    const result = await repoCommitBatch(env({ OAUTH_KV: mockKv(cached).kv }), {
      repo: "postlain-plugin", branch: "main", message: "Replay",
      expected_head_sha: HEAD, idempotency_key: "platform-test-cache-001",
      files: [{ path: "README.md", content: "same" }]
    });
    assert.equal(result.commit_sha, NEXT_COMMIT);
    assert.equal(calls, 0);
  } finally { globalThis.fetch = originalFetch; }
});

test("repoCommitBatch rejects idempotency-key reuse with different parameters", async () => {
  const originalFetch = globalThis.fetch;
  const request = {
    owner: "postlainmusic", repo: "postlain-plugin", branch: "main", message: "Original",
    expectedHead: HEAD, files: [{ path: "README.md", content: "original", mode: "100644" as const }]
  };
  const cached = JSON.stringify({
    requestHash: await platformCommitRequestHash(request),
    result: { ok: true, commit_sha: NEXT_COMMIT }
  });
  let calls = 0;
  globalThis.fetch = (async () => { calls += 1; return response({}); }) as typeof fetch;
  try {
    await assert.rejects(() => repoCommitBatch(env({ OAUTH_KV: mockKv(cached).kv }), {
      repo: "postlain-plugin", branch: "main", message: "Changed",
      expected_head_sha: HEAD, idempotency_key: "platform-test-cache-001",
      files: [{ path: "README.md", content: "different" }]
    }), /different repository commit request/);
    assert.equal(calls, 0);
  } finally { globalThis.fetch = originalFetch; }
});

test("repoCommitBatch recovers a completed GitHub commit when its KV receipt was not persisted", async () => {
  const originalFetch = globalThis.fetch;
  const kv = mockKv();
  const requestHash = await platformCommitRequestHash({ owner: "postlainmusic", repo: "postlain-plugin", branch: "main", message: "Recovered commit", expectedHead: HEAD, files: [{ path: "README.md", content: "already committed", mode: "100644" }] });
  const marker = "POSTLAIN-Idempotency-Key: platform-test-recover-001; Request-SHA256: " + requestHash;
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    if (calls.length === 1) return response({ object: { sha: NEXT_COMMIT } });
    if (calls.length === 2) return response([{
      sha: NEXT_COMMIT,
      commit: { message: "Recovered commit\n\n" + marker },
      parents: [{ sha: HEAD }]
    }]);
    throw new Error("Unexpected GitHub API request");
  }) as typeof fetch;
  try {
    const result = await repoCommitBatch(env({ OAUTH_KV: kv.kv }), {
      repo: "postlain-plugin", branch: "main", message: "Recovered commit",
      expected_head_sha: HEAD, idempotency_key: "platform-test-recover-001",
      files: [{ path: "README.md", content: "already committed" }]
    });
    assert.equal(result.ok, true);
    assert.equal(result.commit_sha, NEXT_COMMIT);
    assert.equal(calls.length, 2);
    assert.equal(kv.writes.length, 1);
    assert.equal(JSON.parse(kv.read() || "{}").result.commit_sha, NEXT_COMMIT);
  } finally { globalThis.fetch = originalFetch; }
});

test("repoCommitBatch rejects unsafe owner, branch, and file coordinates before network access", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls += 1; return response({}); }) as typeof fetch;
  try {
    const base = {
      repo: "postlain-plugin", branch: "main", message: "Test",
      expected_head_sha: HEAD, idempotency_key: "platform-test-invalid-001",
      files: [{ path: "README.md", content: "test" }]
    };
    await assert.rejects(() => repoCommitBatch(env({ OAUTH_KV: mockKv().kv }), { ...base, owner: "../attacker" }), /Invalid GitHub owner/);
    await assert.rejects(() => repoCommitBatch(env({ OAUTH_KV: mockKv().kv }), { ...base, branch: "main/../evil" }), /Invalid Git branch/);
    await assert.rejects(() => repoCommitBatch(env({ OAUTH_KV: mockKv().kv }), { ...base, files: [{ path: "../README.md", content: "test" }] }), /Invalid repository file path/);
    assert.equal(calls, 0);
  } finally { globalThis.fetch = originalFetch; }
});

test("platform API paths reject encoded traversal but allow harmless double dots in filenames", async () => {
  const originalFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return response({ ok: true });
  }) as typeof fetch;
  try {
    await callGitHub(env(), { path: "/repos/postlainmusic/postlain-plugin/contents/release..json" });
    assert.match(urls[0], /release\.\.json/);
    await assert.rejects(() => callGitHub(env(), { path: "/repos/%2e%2e/user" }), /absolute, normalized path/);
    await assert.rejects(() => callGitHub(env(), { path: "/repos/%2Fetc/passwd" }), /absolute, normalized path/);
    assert.equal(urls.length, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test("platform helper tools reject unsafe GitHub coordinates and malformed Cloudflare account IDs", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls += 1; return response({}); }) as typeof fetch;
  try {
    await assert.rejects(() => ciRunsSummary(env(), { owner: "../attacker", repo: "repo" }), /Invalid GitHub owner/);
    await assert.rejects(() => ciRunsSummary(env(), { owner: "postlainmusic", repo: "../repo" }), /Invalid GitHub repository/);
    await assert.rejects(() => pagesDeployAudit(env(), { account_id: "../attacker" }), /Invalid Cloudflare account ID/);
    await assert.rejects(() => r2ManifestCheck(env(), { account_id: "not-an-account-id" }), /Invalid Cloudflare account ID/);
    assert.equal(calls, 0);
  } finally { globalThis.fetch = originalFetch; }
});

test("Cloudflare Pages and R2 helper tools accept explicit token-authorized account IDs", async () => {
  const originalFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return response({ success: true, result: { name: "project", latest_deployment: {} } });
  }) as typeof fetch;
  try {
    await pagesDeployAudit(env(), { account_id: "a".repeat(32), project: "site" });
    await r2ManifestCheck(env(), { account_id: "b".repeat(32), bucket: "assets", key: "latest.json" });
    assert.equal(urls[0], "https://api.cloudflare.com/client/v4/accounts/" + "a".repeat(32) + "/pages/projects/site");
    assert.equal(urls[1], "https://api.cloudflare.com/client/v4/accounts/" + "b".repeat(32) + "/r2/buckets/assets");
  } finally { globalThis.fetch = originalFetch; }
});
