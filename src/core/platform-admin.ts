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
  let decodedSegments: string[];
  try {
    decodedSegments = path.startsWith("/") ? path.slice(1).split("/").map((segment) => decodeURIComponent(segment)) : [];
  } catch {
    throw new Error("API path must be an absolute, normalized path without traversal.");
  }
  const invalidSegment = decodedSegments.some((segment) =>
    !segment || segment === "." || segment === ".." || segment.includes("/") || segment.includes("\\") ||
    segment.includes("#") || segment.includes("?") || /[\x00-\x1f\x7f]/.test(segment)
  );
  if (!path.startsWith("/") || path.startsWith("//") || path.length > 2048 || path.includes("\\") ||
      path.includes("#") || path.includes("?") || /[\x00-\x1f\x7f]/.test(path) || invalidSegment) {
    throw new Error("API path must be an absolute, normalized path without traversal.");
  }
  return path;
}

function buildUrl(origin: string, path: string, query?: unknown): string {
  const base = origin.endsWith("/") ? origin : origin + "/";
  const url = new URL(path.replace(/^\/+/, ""), base);
  if (query && typeof query === "object" && !Array.isArray(query)) {
    const entries = Object.entries(query as Record<string, unknown>).filter(([, value]) => value !== undefined && value !== null);
    if (entries.length > 100) throw new Error("Platform API query has too many parameters.");
    for (const [key, value] of entries) {
      const serialized = String(value);
      if (!key || key.length > 128 || serialized.length > 2048) throw new Error("Platform API query parameter exceeded the size limit.");
      url.searchParams.set(key, serialized);
    }
  }
  const result = url.toString();
  if (result.length > 8192) throw new Error("Platform API query string exceeded the size limit.");
  return result;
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

async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export type PlatformCommitFile = { path: string; content: string; mode?: "100644" | "100755" };

export async function platformCommitRequestHash(input: {
  owner: string; repo: string; branch: string; message: string; expectedHead: string; files: PlatformCommitFile[];
}): Promise<string> {
  return sha256(JSON.stringify(input));
}

function validateGitHubOwnerRepo(owner: string, repo: string): void {
  if (!/^[A-Za-z0-9-]{1,39}$/.test(owner)) throw new Error("Invalid GitHub owner name.");
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(repo) || repo === "." || repo === "..") {
    throw new Error("Invalid GitHub repository name.");
  }
}

function validateCloudflareAccountId(accountId: string): void {
  if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new Error("Invalid Cloudflare account ID.");
}

function validateCommitCoordinates(owner: string, repo: string, branch: string): void {
  validateGitHubOwnerRepo(owner, repo);
  const invalidBranch = !branch || branch.length > 240 || branch.startsWith("/") || branch.endsWith("/") ||
    branch.endsWith(".") || branch.includes("..") || branch.includes("//") || branch.includes("@{") ||
    branch === "@" || branch.split("/").some((part) => part.startsWith(".") || part.endsWith(".lock")) ||
    [...branch].some((character) => character.charCodeAt(0) < 33 || character.charCodeAt(0) === 127 || " ~^:?*[".includes(character) || character === "\\");
  if (invalidBranch) throw new Error("Invalid Git branch name.");
}

async function findCommittedBatch(
  env: PlatformEnv,
  input: { owner: string; repo: string; branch: string; expectedHead: string; idempotencyKey: string; requestHash: string; filesCount: number }
): Promise<{ ok: true; repository: string; branch: string; previous_sha: string; commit_sha: string; files_count: number } | null> {
  const response = await github(env, "GET", `/repos/${input.owner}/${input.repo}/commits`, { sha: input.branch, per_page: 100 });
  if (!response.ok || !Array.isArray(response.data)) return null;
  const marker = `POSTLAIN-Idempotency-Key: ${input.idempotencyKey}; Request-SHA256: ${input.requestHash}`;
  const committed = (response.data as Array<Record<string, any>>).find((item) => {
    const message = String(item.commit?.message || "");
    const hasMarker = message.split(/\r?\n/).some((line) => line.trim() === marker);
    const hasExpectedParent = Array.isArray(item.parents) && item.parents.some((parent: Record<string, unknown>) => parent.sha === input.expectedHead);
    return hasMarker && hasExpectedParent && typeof item.sha === "string";
  });
  if (!committed) return null;
  return {
    ok: true,
    repository: `${input.owner}/${input.repo}`,
    branch: input.branch,
    previous_sha: input.expectedHead,
    commit_sha: String(committed.sha),
    files_count: input.filesCount
  };
}

export type RepoCommitBatchResult = { ok: true; repository: string; branch: string; previous_sha: string; commit_sha: string; files_count: number };

export async function repoCommitBatch(env: PlatformEnv, args: Record<string, unknown> = {}): Promise<RepoCommitBatchResult> {
  const repo = String(args.repo || "");
  const owner = String(args.owner || env.GITHUB_OWNER || "postlainmusic");
  const branch = String(args.branch || "main");
  const message = String(args.message || "").trim();
  const expectedHead = String(args.expected_head_sha || "").toLowerCase();
  const rawFiles = Array.isArray(args.files) ? args.files as Array<Record<string, unknown>> : [];
  const idempotencyKey = String(args.idempotency_key || "");
  validateCommitCoordinates(owner, repo, branch);
  if (!message || message.length > 5000 || rawFiles.length < 1 || rawFiles.length > 30) {
    throw new Error("repo_commit_batch requires a message of at most 5000 characters and 1-30 files.");
  }
  if (!/^[a-f0-9]{40}$/.test(expectedHead)) throw new Error("expected_head_sha must be a 40-character Git commit SHA.");
  if (!/^[A-Za-z0-9_.:-]{8,160}$/.test(idempotencyKey)) throw new Error("A valid idempotency_key is required.");
  let totalFileBytes = 0;
  const files: PlatformCommitFile[] = rawFiles.map((file) => {
    const path = String(file.path || "");
    const content = String(file.content ?? "");
    const parts = path.split("/");
    if (!path || path.length > 500 || path.startsWith("/") || path.includes("\\") ||
        /[\x00-\x1f\x7f]/.test(path) || parts.some((part) => !part || part === "." || part === "..")) {
      throw new Error("Invalid repository file path.");
    }
    if (file.mode !== undefined && file.mode !== "100644" && file.mode !== "100755") {
      throw new Error("Unsupported Git file mode.");
    }
    totalFileBytes += new TextEncoder().encode(content).byteLength;
    if (totalFileBytes > PLATFORM_API_MAX_REQUEST_BYTES) throw new Error("Repository commit content exceeded the request size limit.");
    return { path, content, mode: file.mode === "100755" ? "100755" : "100644" };
  });
  if (!env.OAUTH_KV) throw new Error("Idempotency storage is unavailable.");

  const requestHash = await platformCommitRequestHash({ owner, repo, branch, message, expectedHead, files });
  const cacheKey = `platform:commit:v2:${await sha256(JSON.stringify([owner, repo, branch, idempotencyKey]))}`;
  const cached = await env.OAUTH_KV.get(cacheKey);
  if (cached) {
    const record = JSON.parse(cached) as { requestHash?: string; result?: RepoCommitBatchResult };
    if (record.requestHash !== requestHash || record.result === undefined) {
      throw new Error("Idempotency key was already used for a different repository commit request.");
    }
    return record.result;
  }

  const persist = async (result: RepoCommitBatchResult): Promise<RepoCommitBatchResult> => {
    await env.OAUTH_KV!.put(cacheKey, JSON.stringify({ requestHash, result }), { expirationTtl: 86400 });
    return result;
  };
  const recover = async () => {
    const result = await findCommittedBatch(env, { owner, repo, branch, expectedHead, idempotencyKey, requestHash, filesCount: files.length });
    return result ? persist(result) : null;
  };

  const ref = await github(env, "GET", `/repos/${owner}/${repo}/git/ref/heads/${branch}`);
  if (!ref.ok) throw new Error(`Unable to read branch ref: HTTP ${ref.status}`);
  const head = (ref.data as any)?.object?.sha;
  if (head !== expectedHead) {
    const recovered = await recover();
    if (recovered) return recovered;
    throw new Error(`Stale HEAD: expected ${expectedHead}, current ${String(head)}`);
  }
  const commit = await github(env, "GET", `/repos/${owner}/${repo}/git/commits/${head}`);
  if (!commit.ok) throw new Error(`Unable to read base commit: HTTP ${commit.status}`);
  const baseTree = (commit.data as any)?.tree?.sha;
  const tree = await github(env, "POST", `/repos/${owner}/${repo}/git/trees`, undefined, {
    base_tree: baseTree,
    tree: files.map((file) => ({ path: file.path, mode: file.mode, type: "blob", content: file.content }))
  });
  if (!tree.ok) throw new Error(`Unable to create Git tree: HTTP ${tree.status}`);
  const nextCommit = await github(env, "POST", `/repos/${owner}/${repo}/git/commits`, undefined, {
    message: `${message}\n\nPOSTLAIN-Idempotency-Key: ${idempotencyKey}; Request-SHA256: ${requestHash}`,
    tree: (tree.data as any)?.sha,
    parents: [head]
  });
  if (!nextCommit.ok) throw new Error(`Unable to create Git commit: HTTP ${nextCommit.status}`);
  const nextSha = (nextCommit.data as any)?.sha;
  const advanced = await github(env, "PATCH", `/repos/${owner}/${repo}/git/refs/heads/${branch}`, undefined, { sha: nextSha, force: false });
  if (!advanced.ok) {
    const recovered = await recover();
    if (recovered) return recovered;
    throw new Error(`Unable to advance branch: HTTP ${advanced.status}`);
  }
  return persist({ ok: true, repository: `${owner}/${repo}`, branch, previous_sha: head, commit_sha: nextSha, files_count: files.length });
}

export async function ciRunsSummary(env: PlatformEnv, args: Record<string, unknown> = {}) {
  const owner = String(args.owner || env.GITHUB_OWNER || "postlainmusic");
  const repo = String(args.repo || "postlain_official_website");
  validateGitHubOwnerRepo(owner, repo);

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
  validateCloudflareAccountId(accountId);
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
  validateCloudflareAccountId(accountId);
  const bucket = String(args.bucket || "postlain-official-downloads");
  const key = String(args.key || "releases/latest.json");
  const response = await cloudflare(env, "GET", `/accounts/${accountId}/r2/buckets/${encodeURIComponent(bucket)}`);
  return { ok: response.ok, bucket, manifest_key: key, bucket_info: (response.data as any)?.result || response.data,
    note: "Bucket metadata verified via Cloudflare API; object payload requires an R2 binding." };
}
