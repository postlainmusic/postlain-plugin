export type PlatformEnv = {
  TOKEN_GITHUB?: string;
  GITHUB_TOKEN?: string;
  CF_API_TOKEN?: string;
  CLOUDFLARE_API_TOKEN?: string;
  GITHUB_OWNER?: string;
  CF_ACCOUNT_ID?: string;
  OAUTH_KV?: KVNamespace;
};

type ApiResult = { ok: boolean; status: number; jsonParsed: boolean; headers: Record<string, string>; data: unknown };

export const PLATFORM_API_TIMEOUT_MS = 15_000;
export const PLATFORM_API_MAX_REQUEST_BYTES = 1_000_000;
export const PLATFORM_API_MAX_RESPONSE_BYTES = 2_000_000;

function jsonBody(method: string, body: unknown, headers: Record<string, string>): BodyInit | undefined {
  if (method === "GET" || method === "HEAD" || body === undefined || body === null) return undefined;
  if (typeof body === "string") {
    if (new TextEncoder().encode(body).byteLength > PLATFORM_API_MAX_REQUEST_BYTES) {
      throw new Error("Platform API request body exceeded the size limit.");
    }
    return body;
  }
  const serialized = JSON.stringify(body);
  if (new TextEncoder().encode(serialized).byteLength > PLATFORM_API_MAX_REQUEST_BYTES) {
    throw new Error("Platform API request body exceeded the size limit.");
  }
  if (!Object.keys(headers).some((key) => key.toLowerCase() === "content-type")) headers["Content-Type"] = "application/json";
  return serialized;
}

async function readBoundedBody(response: Response): Promise<string> {
  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > PLATFORM_API_MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error("Platform API response exceeded the size limit.");
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > PLATFORM_API_MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new Error("Platform API response exceeded the size limit.");
    }
    chunks.push(value);
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

async function parseResponse(response: Response): Promise<ApiResult> {
  const raw = await readBoundedBody(response);
  let data: unknown = raw;
  let jsonParsed = false;
  try { data = JSON.parse(raw); jsonParsed = true; } catch { /* preserve bounded text response */ }
  const headers: Record<string, string> = {};
  for (const [key, value] of response.headers) {
    if (!["set-cookie", "authorization", "www-authenticate"].includes(key.toLowerCase())) headers[key] = value;
  }
  return { ok: response.ok, status: response.status, jsonParsed, headers, data: typeof data === "string" ? data.slice(0, 20000) : data };
}

function validateMethod(method: string, args: Record<string, unknown>, env: PlatformEnv): string {
  const normalized = String(method || "GET").toUpperCase();
  if (!["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].includes(normalized)) throw new Error("Unsupported HTTP method.");
  return normalized;
}

function safePath(value: unknown): string {
  const path = String(value || "");
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\") || path.includes("..") || path.includes("#")) {
    throw new Error("API path must be an absolute, normalized path without traversal.");
  }
  return path;
}

function buildUrl(origin: string, path: string, query?: unknown): string {
  const base = origin.endsWith("/") ? origin : origin + "/";
  const url = new URL(path.replace(/^\/+/, ""), base);
  if (query && typeof query === "object" && !Array.isArray(query)) {
    for (const [key, value] of Object.entries(query as Record<string, unknown>)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

async function github(env: PlatformEnv, method: string, path: string, query?: unknown, body?: unknown): Promise<ApiResult> {
  const token = env.TOKEN_GITHUB || env.GITHUB_TOKEN;
  if (!token) throw new Error("GitHub integration is not configured on this Worker.");
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "postlain-plugin-platform-tools/1.0",
    "X-GitHub-Api-Version": "2022-11-28"
  };
  return parseResponse(await fetch(buildUrl("https://api.github.com", path, query), {
    method, headers, body: jsonBody(method, body, headers), signal: AbortSignal.timeout(PLATFORM_API_TIMEOUT_MS)
  }));
}

async function cloudflare(env: PlatformEnv, method: string, path: string, query?: unknown, body?: unknown): Promise<ApiResult> {
  const token = env.CF_API_TOKEN || env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error("Cloudflare integration is not configured on this Worker.");
  const normalized = safePath(path);
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  return parseResponse(await fetch(buildUrl("https://api.cloudflare.com/client/v4", normalized, query), {
    method, headers, body: jsonBody(method, body, headers), signal: AbortSignal.timeout(PLATFORM_API_TIMEOUT_MS)
  }));
}

export async function callGitHub(env: PlatformEnv, args: Record<string, unknown> = {}) {
  const path = safePath(args.path);
  const method = validateMethod(String(args.method || "GET"), args, env);
  return github(env, method, path, args.query, args.body);
}

export async function callCloudflare(env: PlatformEnv, args: Record<string, unknown> = {}) {
  const path = safePath(args.path);
  const method = validateMethod(String(args.method || "GET"), args, env);
  return cloudflare(env, method, path, args.query, args.body);
}

export async function repoCommitBatch(env: PlatformEnv, args: Record<string, unknown> = {}) {
  const repo = String(args.repo || "");
  const owner = String(args.owner || env.GITHUB_OWNER || "postlainmusic");
  const branch = String(args.branch || "main");
  const message = String(args.message || "").trim();
  const expectedHead = String(args.expected_head_sha || "");
  const files = Array.isArray(args.files) ? args.files as Array<Record<string, unknown>> : [];
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(repo) || !message || files.length < 1 || files.length > 30) {
    throw new Error("repo_commit_batch requires a valid repo, message, and 1-30 files.");
  }
  if (!expectedHead) throw new Error("expected_head_sha is required to prevent stale writes.");
  const idempotencyKey = String(args.idempotency_key || "");
  if (!/^[A-Za-z0-9_.:-]{8,160}$/.test(idempotencyKey)) throw new Error("A valid idempotency_key is required.");
  if (!env.OAUTH_KV) throw new Error("Idempotency storage is unavailable.");
  const cacheKey = `platform:commit:${owner}:${repo}:${idempotencyKey}`;
  const cached = await env.OAUTH_KV.get(cacheKey);
  if (cached) return JSON.parse(cached);

  const ref = await github(env, "GET", `/repos/${owner}/${repo}/git/ref/heads/${branch}`);
  if (!ref.ok) throw new Error(`Unable to read branch ref: HTTP ${ref.status}`);
  const head = (ref.data as any)?.object?.sha;
  if (head !== expectedHead) throw new Error(`Stale HEAD: expected ${expectedHead}, current ${String(head)}`);
  const commit = await github(env, "GET", `/repos/${owner}/${repo}/git/commits/${head}`);
  if (!commit.ok) throw new Error(`Unable to read base commit: HTTP ${commit.status}`);
  const baseTree = (commit.data as any)?.tree?.sha;
  const tree = await github(env, "POST", `/repos/${owner}/${repo}/git/trees`, undefined, {
    base_tree: baseTree,
    tree: files.map((file) => {
      const path = String(file.path || "");
      if (!path || path.startsWith("/") || path.split("/").includes("..")) throw new Error("Invalid repository file path.");
      return { path, mode: file.mode === "100755" ? "100755" : "100644", type: "blob", content: String(file.content ?? "") };
    })
  });
  if (!tree.ok) throw new Error(`Unable to create Git tree: HTTP ${tree.status}`);
  const nextCommit = await github(env, "POST", `/repos/${owner}/${repo}/git/commits`, undefined, {
    message, tree: (tree.data as any)?.sha, parents: [head]
  });
  if (!nextCommit.ok) throw new Error(`Unable to create Git commit: HTTP ${nextCommit.status}`);
  const nextSha = (nextCommit.data as any)?.sha;
  const advanced = await github(env, "PATCH", `/repos/${owner}/${repo}/git/refs/heads/${branch}`, undefined, { sha: nextSha, force: false });
  if (!advanced.ok) throw new Error(`Unable to advance branch: HTTP ${advanced.status}`);
  const result = { ok: true, repository: `${owner}/${repo}`, branch, previous_sha: head, commit_sha: nextSha, files_count: files.length };
  await env.OAUTH_KV.put(cacheKey, JSON.stringify(result), { expirationTtl: 86400 });
  return result;
}

export async function ciRunsSummary(env: PlatformEnv, args: Record<string, unknown> = {}) {
  const owner = String(args.owner || env.GITHUB_OWNER || "postlainmusic");
  const repo = String(args.repo || "postlain_official_website");

  const perPage = Math.max(1, Math.min(20, Number(args.per_page || 5)));
  const response = await github(env, "GET", `/repos/${owner}/${repo}/actions/runs`, { per_page: perPage });
  if (!response.ok) return { ok: false, status: response.status, error: response.data };
  const runs = ((response.data as any)?.workflow_runs || []).map((run: any) => ({
    id: run.id, name: run.name, head_sha: run.head_sha, status: run.status,
    conclusion: run.conclusion, html_url: run.html_url, created_at: run.created_at
  }));
  return { ok: true, repository: `${owner}/${repo}`, total_count: (response.data as any)?.total_count ?? runs.length, runs };
}

export async function pagesDeployAudit(env: PlatformEnv, args: Record<string, unknown> = {}) {
  const accountId = String(args.account_id || env.CF_ACCOUNT_ID || "");
  if (!accountId) throw new Error("Cloudflare account_id is required when no default account is configured.");
  const project = String(args.project || "postlain-official-website");
  const response = await cloudflare(env, "GET", `/accounts/${accountId}/pages/projects/${encodeURIComponent(project)}`);
  if (!response.ok) return { ok: false, status: response.status, error: response.data };
  const result = (response.data as any)?.result || {};
  const latest = result.latest_deployment || {};
  return {
    ok: true, project: result.name, subdomain: result.subdomain, domains: result.domains || [],
    production_branch: result.production_branch, build_config: result.build_config,
    latest_deployment: {
      id: latest.id, short_id: latest.short_id, url: latest.url,
      status: latest.latest_stage?.status, commit_hash: latest.deployment_trigger?.metadata?.commit_hash,
      commit_message: latest.deployment_trigger?.metadata?.commit_message, created_on: latest.created_on
    }
  };
}

export async function r2ManifestCheck(env: PlatformEnv, args: Record<string, unknown> = {}) {
  const accountId = String(args.account_id || env.CF_ACCOUNT_ID || "");
  if (!accountId) throw new Error("Cloudflare account_id is required when no default account is configured.");
  const bucket = String(args.bucket || "postlain-official-downloads");
  const key = String(args.key || "releases/latest.json");
  const response = await cloudflare(env, "GET", `/accounts/${accountId}/r2/buckets/${encodeURIComponent(bucket)}`);
  return { ok: response.ok, bucket, manifest_key: key, bucket_info: (response.data as any)?.result || response.data,
    note: "Bucket metadata verified via Cloudflare API; object payload requires an R2 binding." };
}
