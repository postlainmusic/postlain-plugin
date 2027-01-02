import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";

const BASE = "https://mcp.postlain.com";
const RESOURCE = BASE + "/mcp";
const CIMD_CLIENT_ID = "https://raw.githubusercontent.com/postlainmusic/postlain-plugin/main/test/fixtures/cimd-client.json";

const b64url = (value) => Buffer.from(value).toString("base64url");
const REDIRECT_URI = "https://example.com/postlain-oauth-callback";

const cookieJar = new Map();
async function request(url, init = {}) {
  const headers = new Headers(init.headers || {});
  if (cookieJar.size) headers.set("cookie", [...cookieJar].map(([name, value]) => name + "=" + value).join("; "));
  const response = await fetch(url, { redirect: "manual", ...init, headers });
  for (const cookie of response.headers.getSetCookie?.() || []) {
    const pair = cookie.split(";", 1)[0];
    const separator = pair.indexOf("=");
    if (separator < 1) continue;
    const name = pair.slice(0, separator);
    const value = pair.slice(separator + 1);
    if (/max-age=0/i.test(cookie) || /expires=Thu, 01 Jan 1970/i.test(cookie)) cookieJar.delete(name);
    else cookieJar.set(name, value);
  }
  return response;
}
function expectStatus(response, expected, label) {
  assert.equal(response.status, expected, label + ": expected HTTP " + expected + ", got " + response.status);
}
// Assert OAuth discovery advertises only the canonical MCP resource.
const discoveryResponse = await request(BASE + "/.well-known/oauth-authorization-server");
expectStatus(discoveryResponse, 200, "OAuth authorization-server discovery");
const discovery = await discoveryResponse.json();
assert.equal(discovery.issuer, BASE, "OAuth issuer does not match the canonical domain");
assert.ok(Array.isArray(discovery.protected_resources), "OAuth discovery is missing protected_resources");
assert.ok(discovery.protected_resources.includes(RESOURCE), "OAuth discovery advertises a stale or incorrect MCP resource");
for (const endpoint of ["authorization_endpoint", "token_endpoint", "registration_endpoint"]) {
  assert.equal(new URL(discovery[endpoint]).origin, BASE, endpoint + " is not hosted on the canonical domain");
}

function extractInput(html, name) {
  const match = html.match(new RegExp("<input[^>]*name=['\"]" + name + "['\"][^>]*value=['\"]([^'\"]*)['\"]", "i"));
  assert.ok(match, "Authorization form missing " + name + "; HTML received: " + html.slice(0, 3000));
  return match[1];
}
let accessToken;
let protocolVersion;
async function rpc(method, params, id) {
  const response = await request(BASE + "/mcp", {
    method: "POST",
    headers: {
      authorization: "Bearer " + accessToken,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": protocolVersion
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params })
  });
  assert.equal(response.status, 200, method + ": HTTP " + response.status);
  const body = await response.text();
  let payload;
  if (response.headers.get("content-type")?.includes("text/event-stream")) {
    const data = body.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n");
    payload = JSON.parse(data);
  } else payload = JSON.parse(body);
  assert.equal(payload.jsonrpc, "2.0", method + ": invalid JSON-RPC response");
  assert.ok(!payload.error, method + ": " + JSON.stringify(payload.error));
  return payload.result;
}

async function modernRpc(method, params, id, toolName) {
  const headers = {
    authorization: "Bearer " + accessToken,
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": "2026-07-28",
    "mcp-method": method
  };
  if (toolName) headers["mcp-name"] = toolName;
  const response = await request(BASE + "/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientInfo": { name: "postlain-stateless-e2e", version: "1.0.0" },
          "io.modelcontextprotocol/clientCapabilities": {}
        }
      }
    })
  });
  expectStatus(response, 200, "MCP 2026-07-28 " + method);
  const body = await response.text();
  let payload;
  if (response.headers.get("content-type")?.includes("text/event-stream")) {
    const data = body.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n");
    payload = JSON.parse(data);
  } else payload = JSON.parse(body);
  assert.equal(payload.jsonrpc, "2.0", method + ": invalid stateless JSON-RPC response");
  assert.ok(!payload.error, method + ": " + JSON.stringify(payload.error));
  assert.equal(payload.result?.resultType, "complete", method + ": missing stateless resultType");
  return payload.result;
}

async function authorizeClient(clientId, requestedScopes) {
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const state = b64url(randomBytes(24));
  const authorizeUrl = new URL(BASE + "/authorize");
  for (const [key, value] of Object.entries({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: requestedScopes.join(" "),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: RESOURCE
  })) authorizeUrl.searchParams.set(key, value);

  const authorize = await request(authorizeUrl);
  expectStatus(authorize, 200, "owner authorization page");
  assert.match(authorize.headers.get("content-type") || "", /text\/html/i);
  const html = await authorize.text();
  const handle = extractInput(html, "handle");
  const displayedScopes = [...html.matchAll(/<li>([^<]+)<\/li>/gi)].map((match) => match[1].trim());
  assert.ok(displayedScopes.length > 0, "Owner consent page did not display any requested scopes");
  for (const scope of requestedScopes) {
    assert.ok(displayedScopes.includes(scope), "Owner consent page did not display " + scope);
  }

  const form = new URLSearchParams({ handle, decision: "approve" });
  const consent = await request(BASE + "/authorize", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form
  });
  expectStatus(consent, 302, "owner authorization decision");
  const callback = new URL(consent.headers.get("location"));
  assert.equal(callback.origin, "https://example.com");
  assert.equal(callback.pathname, "/postlain-oauth-callback");
  assert.equal(callback.searchParams.get("state"), state);
  if (discovery.authorization_response_iss_parameter_supported === true) {
    assert.equal(callback.searchParams.get("iss"), BASE, "RFC 9207 issuer parameter mismatch");
  }
  const code = callback.searchParams.get("code");
  assert.ok(code, "Authorization callback missing code");

  const tokenResponse = await request(BASE + "/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
      resource: RESOURCE
    })
  });
  expectStatus(tokenResponse, 200, "authorization code exchange");
  const tokens = await tokenResponse.json();
  assert.ok(tokens.access_token, "Token response missing access_token");
  assert.ok(tokens.refresh_token, "Token response missing refresh_token");
  assert.equal(tokens.token_type?.toLowerCase(), "bearer");
  return tokens;
}

// Dynamic Client Registration
const registration = await request(BASE + "/oauth/register", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    client_name: "POSTLAIN production protocol verification",
    redirect_uris: ["https://example.com/postlain-oauth-callback"],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none"
  })
});
expectStatus(registration, 201, "dynamic client registration");
const client = await registration.json();
assert.ok(client.client_id, "DCR response missing client_id");
assert.equal(discovery.client_id_metadata_document_supported, true, "OAuth server did not advertise CIMD support");

// Obtain least-privilege read-only and full owner tokens. Write tools require an explicit mcp:write grant.
const writeTokens = await authorizeClient(client.client_id, ["mcp:read", "mcp:write"]);
const readTokens = await authorizeClient(client.client_id, ["mcp:read"]);
const cimdTokens = await authorizeClient(CIMD_CLIENT_ID, ["mcp:read", "mcp:write"]);
accessToken = cimdTokens.access_token;

// Verify refresh_token rotation/exchange yields a working access token for MCP calls.
const refreshResponse = await request(BASE + "/oauth/token", {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    grant_type: "refresh_token",
    client_id: client.client_id,
    refresh_token: readTokens.refresh_token,
    resource: RESOURCE
  })
});
expectStatus(refreshResponse, 200, "refresh token exchange");
const refreshedTokens = await refreshResponse.json();
assert.ok(refreshedTokens.access_token, "Refresh response missing access_token");
assert.equal(refreshedTokens.token_type?.toLowerCase(), "bearer");
const previousAccessToken = accessToken;
accessToken = refreshedTokens.access_token;
const refreshedToolList = await modernRpc("tools/list", {}, 2000);
assert.ok(refreshedToolList.tools?.some((tool) => tool.name === "postlain_capabilities"), "refreshed token tools/list omitted POSTLAIN capabilities");
accessToken = previousAccessToken;

// MCP 2026-07-28 stateless discovery and tool round-trip through a CIMD-authenticated client.
const modernDiscovery = await modernRpc("server/discover", {}, 2001);
assert.ok(modernDiscovery.supportedVersions?.includes("2026-07-28"), "server/discover omitted MCP 2026-07-28");
assert.ok(modernDiscovery.capabilities?.tools, "server/discover omitted tool capability");
assert.equal(modernDiscovery.cacheScope, "private", "authenticated discovery must not be publicly cacheable");
const modernToolList = await modernRpc("tools/list", {}, 2002);
assert.ok(modernToolList.tools?.some((tool) => tool.name === "postlain_capabilities"), "stateless tools/list omitted POSTLAIN capabilities");
assert.ok(Number.isFinite(modernToolList.ttlMs), "stateless tools/list omitted ttlMs");
assert.equal(modernToolList.cacheScope, "private", "authenticated tool list must not be publicly cacheable");
const modernCapabilityCall = await modernRpc("tools/call", {
  name: "postlain_capabilities",
  arguments: {}
}, 2003, "postlain_capabilities");
assert.ok(modernCapabilityCall.content?.some((item) => item.type === "text"), "stateless tools/call returned no text content");
const modernCapabilityPayload = JSON.parse(modernCapabilityCall.content.find((item) => item.type === "text")?.text || "{}");
assert.equal(modernCapabilityPayload.connector?.endpoint, RESOURCE, "stateless capability endpoint mismatch");
accessToken = writeTokens.access_token;

// MCP initialize
const initResponse = await request(BASE + "/mcp", {
  method: "POST",
  headers: {
    authorization: "Bearer " + accessToken,
    "content-type": "application/json",
    accept: "application/json, text/event-stream"
  },
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "postlain-production-e2e", version: "1.0.0" }
    }
  })
});
expectStatus(initResponse, 200, "MCP initialize");
const initBody = await initResponse.text();
let initPayload;
if (initResponse.headers.get("content-type")?.includes("text/event-stream")) {
  const dataLine = initBody.split(/\r?\n/).find((line) => line.startsWith("data:"));
  assert.ok(dataLine, "MCP initialize returned no SSE data");
  initPayload = JSON.parse(dataLine.slice(5).trim());
} else initPayload = JSON.parse(initBody);
assert.ok(initPayload.result?.protocolVersion, "MCP initialize response missing protocolVersion");
protocolVersion = initPayload.result.protocolVersion;

// A read-only token must not be able to invoke a state-changing tool.
accessToken = readTokens.access_token;
const readOnlyWriteAttempt = await request(BASE + "/mcp", {
  method: "POST",
  headers: {
    authorization: "Bearer " + accessToken,
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": protocolVersion
  },
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: 90,
    method: "tools/call",
    params: {
      name: "postlain_memory_remember",
      arguments: {
        key: "scope-e2e-must-not-write",
        value: "This request must be rejected before persistence.",
        scope: "owner"
      }
    }
  })
});
const readOnlyBody = await readOnlyWriteAttempt.text();
assert.equal(readOnlyWriteAttempt.status, 403, "mcp:read-only token unexpectedly invoked a write tool");
assert.match(
  (readOnlyWriteAttempt.headers.get("www-authenticate") || "") + readOnlyBody,
  /insufficient_scope|mcp:write/i,
  "Read-only scope challenge did not identify the missing write scope"
);
accessToken = writeTokens.access_token;

// List and invoke all authenticated production tools
const list = await rpc("tools/list", {}, 2);
const names = (list.tools || []).map((tool) => tool.name).sort();
const expected = [
  "cf_api",
  "ci_runs_summary",
  "gh_api",
  "pages_deploy_audit",
  "r2_manifest_check",
  "repo_commit_batch",
  "postlain_agent_list",
  "postlain_agent_orchestration_plan",
  "postlain_agent_register",
  "postlain_agent_set_status",
  "postlain_capabilities",
  "postlain_code_change_plan",
  "postlain_cross_model_review",
  "postlain_debug_plan",
  "postlain_design_quality_review",
  "postlain_evidence_review",
  "postlain_harness_review",
  "postlain_improvement_propose",
  "postlain_patch_validate",
  "postlain_problem_solve",
  "postlain_reliability_review",
  "postlain_repo_dependency_review",
  "postlain_research_fetch",
  "postlain_research_quote_trace",
  "postlain_research_review",
  "postlain_research_search",
  "postlain_task_cancel",
  "postlain_task_enqueue",
  "postlain_task_list",
  "postlain_verification_gate",
  "postlain_workflow_create",
  "postlain_workflow_evidence_add",
  "postlain_workflow_get",
  "postlain_workflow_list",
  "postlain_workflow_plan",
  "postlain_workflow_transition",
  "postlain_workflow_execute",
  "postlain_memory_remember",
  "postlain_memory_recall",
  "postlain_memory_forget"
].sort();
assert.deepEqual(names, expected, "MCP tool inventory mismatch");

const calls = [
  ["postlain_capabilities", {}],
  ["postlain_agent_list", {}],
  ["postlain_task_list", { limit: 10 }],
  ["postlain_agent_orchestration_plan", { tasks: [
    { id: "research", role: "researcher", ownedPaths: ["docs/research"], dependencies: [] },
    { id: "review", role: "reviewer", ownedPaths: ["docs/review"], dependencies: ["research"] }
  ] }],
  ["postlain_harness_review", {
    objective: "Verify production MCP tool execution.",
    scope: ["Run an authenticated deterministic review."],
    exclusions: [],
    acceptanceCriteria: ["Tool returns a structured review."],
    riskLevel: "low"
  }],
  ["postlain_workflow_plan", {
    objective: "Verify production workflow planning.",
    deliverable: "A test workflow plan.",
    constraints: [],
    acceptanceCriteria: ["Seven workflow stages are returned."],
    riskLevel: "low"
  }],
  ["postlain_evidence_review", {
    acceptanceCriteria: ["MCP tool returns a structured evidence review."],
    evidence: [{
      criterion: "MCP tool returns a structured evidence review.",
      summary: "Production OAuth-authenticated call succeeded.",
      source: "GitHub Actions production E2E test",
      method: "automated_test",
      independent: false
    }],
    riskLevel: "low"
  }],
  ["postlain_design_quality_review", {
    deliverable: "Production E2E test record.",
    findings: [{
      dimension: "evidence",
      status: "pass",
      finding: "The authenticated production tool call returned a structured result.",
      evidenceReference: "CI production E2E run",
      severity: "low"
    }]
  }],
  ["postlain_code_change_plan", {
    objective: "Implement a scoped and testable change.",
    targetFiles: ["src/core/example.ts"],
    exclusions: ["secrets/"],
    acceptanceCriteria: ["The plan identifies target files and verification."],
    riskLevel: "low"
  }],
  ["postlain_patch_validate", {
    files: [{ path: "src/core/example.ts", diff: "+export const safe = true;" }],
    allowedPaths: ["src/core/"],
    excludedPaths: []
  }],
  ["postlain_debug_plan", {
    errorMessage: "TS2322: Type string is not assignable to type number.",
    hypotheses: [{
      id: "type-contract",
      statement: "A caller passes a string into a numeric contract.",
      evidence: ["TS2322"],
      specificity: "high",
      reproducible: true
    }],
    maxSteps: 5
  }],
  ["postlain_repo_dependency_review", {
    modules: [
      { path: "src/app.ts", imports: ["src/core.ts"], layer: "application" },
      { path: "src/core.ts", imports: [], layer: "core" }
    ],
    changedPaths: ["src/core.ts"],
    boundaryRules: [{ fromLayer: "core", forbiddenTargets: ["application"] }]
  }],
  ["postlain_reliability_review", {
    failureClass: "transient",
    attempt: 2,
    baseDelayMs: 250,
    maxDelayMs: 10000,
    circuitBreaker: {
      consecutiveFailures: 3,
      failureThreshold: 3,
      lastFailureAtMs: 1000,
      nowMs: 5000,
      cooldownMs: 3000
    }
  }],
  ["postlain_problem_solve", {
    objective: "Choose a maintainable implementation approach.",
    options: [
      { id: "a", label: "Option A", scores: [{ criterion: "quality", score: 9 }, { criterion: "cost", score: 7 }] },
      { id: "b", label: "Option B", scores: [{ criterion: "quality", score: 8 }, { criterion: "cost", score: 9 }] }
    ],
    weights: [{ criterion: "quality", weight: 2 }, { criterion: "cost", weight: 1 }],
    constraints: [{ id: "scope", description: "Stay within Plugin repository.", required: true, satisfied: true }]
  }],
  ["postlain_verification_gate", {
    riskLevel: "low",
    buildExitCode: 0,
    testExitCode: 0,
    baselinePassedTests: ["baseline"],
    currentPassedTests: ["baseline", "new-test"],
    evidence: [{ kind: "test", summary: "CI test artifact.", reference: "https://github.com/postlainmusic/postlain-plugin/actions" }],
    independentVerificationPresent: false
  }],
  ["postlain_cross_model_review", {
    selection: { complexity: "medium", riskLevel: "medium" },
    outputs: [
      { modelId: "model-a", answer: "The task is ready for verification.", confidence: 0.8 },
      { modelId: "model-b", answer: "The task is ready for verification.", confidence: 0.9 }
    ]
  }],
  ["postlain_improvement_propose", {
    id: "e2e-proposal",
    title: "Improve deterministic verification",
    hypothesis: "Additional edge-case tests will reduce false acceptance.",
    evidenceRefs: ["ci://production-e2e"],
    proposedBy: "postlain-e2e"
  }],
  ["postlain_research_quote_trace", {
    sources: [
      { id: "e2e-source", content: "The test system returned a successful response for the verified request." }
    ],
    claims: [{
      id: "e2e-claim",
      statement: "The test system returned a successful response.",
      kind: "observed_fact",
      citationIds: ["e2e-source"],
      evidenceQuotes: [{
        sourceId: "e2e-source",
        quote: "returned a successful response for the verified request"
      }]
    }]
  }],
  ["postlain_research_review", {
    topic: "Production OAuth and MCP verification",
    sources: [{
      id: "ci-run",
      url: "https://github.com/postlainmusic/postlain-plugin/actions",
      title: "POSTLAIN Plugin GitHub Actions",
      publisher: "GitHub",
      sourceType: "official",
      retrievedAt: Date.now(),
      contentHash: "e".repeat(64)
    }],
    claims: [{
      id: "claim-1",
      statement: "The research review tool returns structured citation validation.",
      kind: "observed_fact",
      citationIds: ["ci-run"]
    }]
  }]
];

for (let index = 0; index < calls.length; index += 1) {
  const [name, args] = calls[index];
  const result = await rpc("tools/call", { name, arguments: args }, index + 3);
  assert.ok(result && Array.isArray(result.content), name + ": missing MCP content");
  assert.notEqual(result.isError, true, name + ": tool returned isError");
  if (name === "postlain_research_review") {
    const review = JSON.parse(result.content.find((item) => item.type === "text")?.text || "{}");
    assert.equal(review.groundingStatus, "grounded", "research review did not accept the cited test claim");
    assert.equal(review.verification?.sourceRetrieval, "not_performed", "research review overstated source verification");
  }
}

const capabilityCall = await rpc("tools/call", {
  name: "postlain_capabilities",
  arguments: {}
}, 101);
assert.notEqual(capabilityCall.isError, true, "postlain_capabilities returned isError");
const capabilityPayload = JSON.parse(capabilityCall.content.find((item) => item.type === "text")?.text || "{}");
assert.equal(capabilityPayload.connector?.endpoint, RESOURCE, "capability endpoint does not match the deployed MCP resource");
assert.equal(capabilityPayload.connector?.authentication, "OAuth 2.1 authorization code with PKCE");
assert.equal(capabilityPayload.connector?.clientRegistration?.preferred, "OAuth Client ID Metadata Documents (CIMD)");
assert.equal(capabilityPayload.compatibility?.toolRegistry, "static");
assert.equal(capabilityPayload.compatibility?.listChangedNotifications, false);
assert.deepEqual(capabilityPayload.compatibility?.testedProtocolVersions, ["2026-07-28", "2025-06-18"]);

// Persistent agent registry and task queue lifecycle round-trip.
const e2eSuffix = randomBytes(8).toString("hex");
const agentName = "Production E2E Agent " + e2eSuffix;
let agentId;
let taskId;
try {
  const registered = await rpc("tools/call", {
    name: "postlain_agent_register",
    arguments: { name: agentName, role: "e2e-verifier", capabilities: ["production-round-trip"] }
  }, 30);
  assert.notEqual(registered.isError, true, "agent_register returned isError");
  const registeredPayload = JSON.parse(registered.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(registeredPayload.created, true, "agent_register did not create a fresh agent");
  agentId = registeredPayload.agent?.id;
  assert.ok(agentId, "agent_register did not return an agent id");
  assert.equal(registeredPayload.executionAuthorized, false, "registry must not imply execution authorization");

  const taskInput = {
    title: "Production queue round-trip " + e2eSuffix,
    description: "Temporary task created by authenticated production E2E; it must remain queued and must not execute.",
    role: "e2e-verifier",
    assignedAgentId: agentId,
    dependencies: [],
    idempotencyKey: "production-e2e-" + e2eSuffix
  };
  const enqueued = await rpc("tools/call", {
    name: "postlain_task_enqueue",
    arguments: taskInput
  }, 31);
  assert.notEqual(enqueued.isError, true, "task_enqueue returned isError");
  const enqueuedPayload = JSON.parse(enqueued.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(enqueuedPayload.created, true, "task_enqueue did not create a fresh task");
  assert.equal(enqueuedPayload.task?.status, "queued", "task was not queued");
  assert.equal(enqueuedPayload.dispatched, false, "enqueue must not claim dispatch");
  taskId = enqueuedPayload.task?.id;
  assert.ok(taskId, "task_enqueue did not return a task id");

  const retried = await rpc("tools/call", {
    name: "postlain_task_enqueue",
    arguments: taskInput
  }, 32);
  const retriedPayload = JSON.parse(retried.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(retriedPayload.created, false, "idempotent retry created a duplicate task");
  assert.equal(retriedPayload.task?.id, taskId, "idempotent retry returned a different task");

  const agentListAfter = await rpc("tools/call", { name: "postlain_agent_list", arguments: {} }, 33);
  const agentListPayload = JSON.parse(agentListAfter.content.find((item) => item.type === "text")?.text || "{}");
  assert.ok(agentListPayload.agents?.some((agent) => agent.id === agentId), "agent list did not return the registered agent");

  const taskListAfter = await rpc("tools/call", { name: "postlain_task_list", arguments: { limit: 200 } }, 34);
  const taskListPayload = JSON.parse(taskListAfter.content.find((item) => item.type === "text")?.text || "{}");
  assert.ok(taskListPayload.tasks?.some((task) => task.id === taskId), "task list did not return the enqueued task");
  assert.equal(taskListPayload.execution, "not_performed", "task queue inspection overstated execution");
} finally {
  if (taskId) {
    const cancelled = await rpc("tools/call", { name: "postlain_task_cancel", arguments: { taskId } }, 35);
    assert.notEqual(cancelled.isError, true, "task_cancel returned isError");
    const payload = JSON.parse(cancelled.content.find((item) => item.type === "text")?.text || "{}");
    assert.equal(payload.task?.status, "cancelled", "E2E task was not cancelled");
    assert.equal(payload.remoteExecutionStopped, false, "task cancellation overstated remote execution control");
  }
  if (agentId) {
    const disabled = await rpc("tools/call", {
      name: "postlain_agent_set_status",
      arguments: { agentId, status: "disabled" }
    }, 36);
    assert.notEqual(disabled.isError, true, "agent_set_status returned isError");
    const payload = JSON.parse(disabled.content.find((item) => item.type === "text")?.text || "{}");
    assert.equal(payload.agent?.status, "disabled", "E2E agent was not disabled");
    assert.equal(payload.remoteAgentContacted, false, "agent status update overstated remote contact");
  }
}


  // Persistent workflow lifecycle with stable idempotency keys, evidence coverage, and high-risk hold.
  const workflowInput = {
    objective: "Verify persistent workflow lifecycle.",
    deliverable: "A completed workflow with evidence for every acceptance criterion.",
    constraints: ["Remain within POSTLAIN Plugin scope."],
    acceptanceCriteria: ["Build succeeds", "Production E2E succeeds"],
    riskLevel: "low",
    idempotencyKey: "production-e2e-workflow-v2"
  };
  const workflowCreated = await rpc("tools/call", {
    name: "postlain_workflow_create",
    arguments: workflowInput
  }, 60);
  assert.notEqual(workflowCreated.isError, true, "workflow_create returned isError");
  const workflowCreatedPayload = JSON.parse(workflowCreated.content.find((item) => item.type === "text")?.text || "{}");
  const workflowId = workflowCreatedPayload.workflow?.workflow?.id;
  assert.ok(workflowId, "workflow_create did not return a workflow id");
  assert.equal(workflowCreatedPayload.workflow.workflow.riskLevel, "low");
  assert.ok(["draft", "approved", "executing", "verifying", "completed"].includes(workflowCreatedPayload.workflow.workflow.status));

  const workflowRetry = await rpc("tools/call", {
    name: "postlain_workflow_create",
    arguments: workflowInput
  }, 61);
  const workflowRetryPayload = JSON.parse(workflowRetry.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(workflowRetryPayload.workflow.workflow.id, workflowId, "workflow create retry returned a different workflow");
  assert.equal(workflowRetryPayload.created, false, "workflow create retry was not idempotent");

  const invalidCompletion = await rpc("tools/call", {
    name: "postlain_workflow_transition",
    arguments: {
      workflowId,
      expectedVersion: 1,
      targetStatus: "completed",
      reason: "This must fail before evidence is attached.",
      idempotencyKey: "production-e2e-invalid-complete-v1"
    }
  }, 62);
  assert.equal(invalidCompletion.isError, true, "workflow completed without required evidence");

  for (const [targetStatus, reason, evidenceReference, idempotencyKey, requestId] of [
    ["approved", "Low-risk workflow plan accepted.", undefined, "approve-v1", 63],
    ["executing", "Workflow execution stage entered.", undefined, "execute-v1", 64],
    ["verifying", "Execution receipt reference recorded.", "ci://postlain-plugin/workflow-e2e", "verify-v1", 65]
  ]) {
    const transitioned = await rpc("tools/call", {
      name: "postlain_workflow_transition",
      arguments: {
        workflowId,
        expectedVersion: 1,
        targetStatus,
        reason,
        ...(evidenceReference ? { evidenceReference } : {}),
        idempotencyKey
      }
    }, requestId);
    assert.notEqual(transitioned.isError, true, "workflow transition to " + targetStatus + " failed");
  }

  for (const [criterion, idempotencyKey, requestId] of [
    ["Build succeeds", "build-evidence-v1", 66],
    ["Production E2E succeeds", "e2e-evidence-v1", 67]
  ]) {
    const evidence = await rpc("tools/call", {
      name: "postlain_workflow_evidence_add",
      arguments: {
        workflowId,
        criterion,
        summary: "Verified by the production E2E workflow harness.",
        sourceReference: "https://github.com/postlainmusic/postlain-plugin/actions",
        method: "automated_test",
        independent: false,
        idempotencyKey
      }
    }, requestId);
    assert.notEqual(evidence.isError, true, "workflow evidence add failed for " + criterion);
  }

  const completed = await rpc("tools/call", {
    name: "postlain_workflow_transition",
    arguments: {
      workflowId,
      expectedVersion: 1,
      targetStatus: "completed",
      reason: "All acceptance criteria have attached evidence records.",
      idempotencyKey: "complete-v1"
    }
  }, 68);
  assert.notEqual(completed.isError, true, "workflow completion failed");
  const completedPayload = JSON.parse(completed.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(completedPayload.workflow.workflow.status, "completed");
  assert.equal(completedPayload.externalActionExecuted, false);

  const workflowDetail = await rpc("tools/call", {
    name: "postlain_workflow_get",
    arguments: { workflowId }
  }, 69);
  const workflowDetailPayload = JSON.parse(workflowDetail.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(workflowDetailPayload.workflow.status, "completed");
  assert.equal(workflowDetailPayload.evidence.length, 2);

  const workflowList = await rpc("tools/call", {
    name: "postlain_workflow_list",
    arguments: { limit: 100 }
  }, 70);
  const workflowListPayload = JSON.parse(workflowList.content.find((item) => item.type === "text")?.text || "{}");
  assert.ok(workflowListPayload.workflows.some((item) => item.id === workflowId));

  const executionAgent = await rpc("tools/call", {
    name: "postlain_agent_register",
    arguments: {
      name: "POSTLAIN Workflow Execution E2E Agent",
      role: "workflow-execution",
      capabilities: ["status-change"]
    }
  }, 71);
  assert.notEqual(executionAgent.isError, true);
  const executionAgentPayload = JSON.parse(executionAgent.content.find((item) => item.type === "text")?.text || "{}");
  const executionAgentId = executionAgentPayload.agent?.id;
  assert.ok(executionAgentId, "workflow execution test agent was not registered");

  const highRiskSuffix = randomBytes(8).toString("hex");
  const highRiskWorkflow = await rpc("tools/call", {
    name: "postlain_workflow_create",
    arguments: {
      objective: "Verify approved Plugin-native action execution.",
      deliverable: "Disable and restore a registered agent with durable receipts.",
      constraints: ["Only the registered agent status may change."],
      acceptanceCriteria: ["Agent disabled"],
      actions: [{
        type: "agent.set_status",
        criterion: "Agent disabled",
        agentId: executionAgentId,
        status: "disabled"
      }],
      riskLevel: "critical",
      idempotencyKey: "production-e2e-workflow-execution-" + highRiskSuffix
    }
  }, 72);
  assert.notEqual(highRiskWorkflow.isError, true);
  const highRiskPayload = JSON.parse(highRiskWorkflow.content.find((item) => item.type === "text")?.text || "{}");
  const highRiskId = highRiskPayload.workflow?.workflow?.id;
  const approvalUrl = highRiskPayload.approvalUrl;
  assert.ok(highRiskId);
  assert.equal(highRiskPayload.workflow.workflow.status, "awaiting_approval");
  assert.equal(highRiskPayload.workflow.requiresHumanApproval, true);
  assert.equal(highRiskPayload.workflow.approvals?.[0]?.decision, "pending");
  assert.equal(highRiskPayload.workflow.actions?.length, 1);
  assert.ok(approvalUrl, "High-risk workflow did not return a one-time approval URL");

  const approvalPageResponse = await request(approvalUrl);
  expectStatus(approvalPageResponse, 200, "one-time workflow approval page");
  const approvalHtml = await approvalPageResponse.text();
  assert.match(approvalHtml, /POSTLAIN workflow approval/i);
  assert.match(approvalHtml, /Anyone who possesses this private link/i);
  assert.match(approvalHtml, new RegExp(executionAgentId));
  assert.match(approvalHtml, /disabled/);
  const approvalCsrf = extractInput(approvalHtml, "csrf");
  const approvalDecision = await request(approvalUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      decision: "approved",
      reason: "Production E2E browser-bound approval protocol test.",
      csrf: approvalCsrf
    })
  });
  expectStatus(approvalDecision, 200, "one-time workflow approval decision");
  assert.match(await approvalDecision.text(), /Workflow approved/);
  expectStatus(await request(approvalUrl), 410, "one-time approval link replay protection");

  const approvedWorkflow = await rpc("tools/call", {
    name: "postlain_workflow_get",
    arguments: { workflowId: highRiskId }
  }, 73);
  const approvedWorkflowPayload = JSON.parse(approvedWorkflow.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(approvedWorkflowPayload.workflow.status, "approved");
  assert.equal(approvedWorkflowPayload.approvals?.[0]?.decision, "approved");

  const executedWorkflow = await rpc("tools/call", {
    name: "postlain_workflow_execute",
    arguments: { workflowId: highRiskId }
  }, 74);
  assert.notEqual(
    executedWorkflow.isError,
    true,
    `approved Plugin-native workflow execution failed: ${executedWorkflow.content?.map((item) => item.text ?? "").join("\\n")}`
  );
  const executedPayload = JSON.parse(executedWorkflow.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(executedPayload.workflow.workflow.status, "verifying");
  assert.equal(executedPayload.pluginActionsExecuted, true);
  assert.equal(executedPayload.externalActionExecuted, false);
  assert.equal(executedPayload.receipts.length, 1);
  assert.equal(executedPayload.receipts[0].result.agent.status, "disabled");

  const retriedExecution = await rpc("tools/call", {
    name: "postlain_workflow_execute",
    arguments: { workflowId: highRiskId }
  }, 78);
  assert.notEqual(retriedExecution.isError, true, "idempotent workflow execution retry failed");
  const retriedExecutionPayload = JSON.parse(retriedExecution.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(retriedExecutionPayload.workflow.workflow.status, "verifying");
  assert.equal(retriedExecutionPayload.receipts.length, 1);
  assert.equal(retriedExecutionPayload.receipts[0].actionId, executedPayload.receipts[0].actionId);
  assert.equal(retriedExecutionPayload.receipts[0].result.agent.status, "disabled");

  const completedActionWorkflow = await rpc("tools/call", {
    name: "postlain_workflow_transition",
    arguments: {
      workflowId: highRiskId,
      expectedVersion: 1,
      targetStatus: "completed",
      reason: "Plugin action receipt covers the acceptance criterion.",
      idempotencyKey: "complete-plugin-action-" + highRiskSuffix
    }
  }, 75);
  assert.notEqual(completedActionWorkflow.isError, true);
  const completedActionPayload = JSON.parse(completedActionWorkflow.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(completedActionPayload.workflow.workflow.status, "completed");

  const restoredAgent = await rpc("tools/call", {
    name: "postlain_agent_set_status",
    arguments: { agentId: executionAgentId, status: "registered" }
  }, 76);
  assert.notEqual(restoredAgent.isError, true);
  const restoredAgentPayload = JSON.parse(restoredAgent.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(restoredAgentPayload.agent.status, "registered");

  const finalActionWorkflow = await rpc("tools/call", {
    name: "postlain_workflow_get",
    arguments: { workflowId: highRiskId }
  }, 77);
  const finalActionPayload = JSON.parse(finalActionWorkflow.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(finalActionPayload.workflow.status, "completed");
  assert.equal(finalActionPayload.actions[0].status, "succeeded");
  assert.equal(finalActionPayload.evidence[0].method, "plugin_action_receipt");

  const completedExecutionRetry = await rpc("tools/call", {
    name: "postlain_workflow_execute",
    arguments: { workflowId: highRiskId }
  }, 79);
  assert.notEqual(completedExecutionRetry.isError, true, "completed workflow execution replay failed");
  const completedExecutionRetryPayload = JSON.parse(completedExecutionRetry.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(completedExecutionRetryPayload.workflow.workflow.status, "completed");
  assert.equal(completedExecutionRetryPayload.receipts.length, 1);

const research = await rpc("tools/call", {
  name: "postlain_research_search",
  arguments: { query: "POSTLAIN Plugin Cloudflare Worker", providers: ["firecrawl"], limitPerProvider: 2 }
}, 40);
assert.ok(research && Array.isArray(research.content), "research_search: missing MCP content");
assert.notEqual(research.isError, true, "research_search returned isError: " + JSON.stringify(research.content));
const researchPayload = JSON.parse(research.content.find((item) => item.type === "text")?.text || "{}");
assert.equal(researchPayload.query, "POSTLAIN Plugin Cloudflare Worker");
const firecrawl = researchPayload.providers?.find((provider) => provider.provider === "firecrawl");
assert.ok(firecrawl, "research_search omitted the Firecrawl provider result");
assert.ok(firecrawl.results?.length > 0, "Firecrawl returned no source records for the E2E query");
assert.ok(firecrawl.results.every((item) =>
  item.source?.url?.startsWith("https://") &&
  item.source?.id?.startsWith("firecrawl:") &&
  Number.isFinite(item.source?.retrievedAt) &&
  /^[a-f0-9]{64}$/.test(item.source?.contentHash || "")
), "research_search returned a Firecrawl source record without canonical provenance metadata");

const fetchedSources = await rpc("tools/call", {
  name: "postlain_research_fetch",
  arguments: { urls: ["https://www.iana.org/domains/reserved"] }
}, 41);
assert.notEqual(fetchedSources.isError, true, "research_fetch returned isError");
const fetchedPayload = JSON.parse(fetchedSources.content.find((item) => item.type === "text")?.text || "{}");
assert.equal(fetchedPayload.failures, 0, "research_fetch did not retrieve the stable IANA source");
assert.equal(fetchedPayload.fetched?.[0]?.status, "fetched");
assert.ok(fetchedPayload.fetched[0].content?.length > 100, "research_fetch returned no useful source text");
assert.ok(/^[a-f0-9]{64}$/.test(fetchedPayload.fetched[0].source?.contentHash || ""), "research_fetch omitted the source content hash");
const fetchedSource = fetchedPayload.fetched[0];
const traceQuote = fetchedSource.content.slice(0, Math.min(100, fetchedSource.content.length)).trim();
const fetchedQuoteTrace = await rpc("tools/call", {
  name: "postlain_research_quote_trace",
  arguments: {
    sources: [{ id: fetchedSource.source.id, content: fetchedSource.content }],
    claims: [{
      id: "fetched-source-trace-e2e",
      statement: "A quotation can be traced to independently retrieved source text.",
      kind: "observed_fact",
      citationIds: [fetchedSource.source.id],
      evidenceQuotes: [{ sourceId: fetchedSource.source.id, quote: traceQuote }]
    }]
  }
}, 42);
assert.notEqual(fetchedQuoteTrace.isError, true, "quote trace against fetched source returned isError");
const fetchedQuoteTracePayload = JSON.parse(fetchedQuoteTrace.content.find((item) => item.type === "text")?.text || "{}");
assert.equal(fetchedQuoteTracePayload.results?.[0]?.status, "quote_found", "retrieved source text was not traceable");

const externalRunKey = randomBytes(8).toString("hex");
const externalWorkflowCreated = await rpc("tools/call", {
  name: "postlain_workflow_create",
  arguments: {
    objective: "Verify approved external platform read execution.",
    deliverable: "Durable workflow receipts for token-authorized GitHub and Cloudflare API reads.",
    constraints: ["Read-only platform API operations.", "Do not expose credential material."],
    acceptanceCriteria: ["GitHub repository metadata retrieved", "Cloudflare account metadata retrieved"],
    actions: [
      {
        type: "github.api",
        criterion: "GitHub repository metadata retrieved",
        method: "GET",
        path: "/repos/postlainmusic/postlain-plugin"
      },
      {
        type: "cloudflare.api",
        criterion: "Cloudflare account metadata retrieved",
        method: "GET",
        path: "/accounts/5da953b3d1c0e1c733cf2285f8e7ab39"
      }
    ],
    riskLevel: "low",
    idempotencyKey: "production-e2e-external-platform-reads-" + externalRunKey
  }
}, 90);
assert.notEqual(externalWorkflowCreated.isError, true, "external platform workflow creation failed: " + JSON.stringify(externalWorkflowCreated.content));
const externalWorkflowPayload = JSON.parse(externalWorkflowCreated.content.find((item) => item.type === "text")?.text || "{}");
const externalWorkflowId = externalWorkflowPayload.workflow?.workflow?.id;
assert.ok(externalWorkflowId, "external workflow id missing");
const externalApproved = await rpc("tools/call", {
  name: "postlain_workflow_transition",
  arguments: {
    workflowId: externalWorkflowId,
    expectedVersion: externalWorkflowPayload.workflow.workflow.version,
    targetStatus: "approved",
    reason: "Approve the bounded read-only platform metadata requests.",
    idempotencyKey: "production-e2e-external-platform-approve-" + externalRunKey
  }
}, 91);
assert.notEqual(externalApproved.isError, true, "external platform workflow approval transition failed");
const externalExecuted = await rpc("tools/call", {
  name: "postlain_workflow_execute",
  arguments: { workflowId: externalWorkflowId }
}, 92);
assert.notEqual(externalExecuted.isError, true, "external platform workflow execution failed");
const externalExecutedPayload = JSON.parse(externalExecuted.content.find((item) => item.type === "text")?.text || "{}");
assert.equal(externalExecutedPayload.externalActionExecuted, true, "external action execution was not reported");
assert.equal(externalExecutedPayload.receipts?.length, 2, "both platform actions must produce durable receipts");
const githubReadReceipt = externalExecutedPayload.receipts.find((receipt) => receipt.type === "github.api");
const cloudflareReadReceipt = externalExecutedPayload.receipts.find((receipt) => receipt.type === "cloudflare.api");
assert.equal(githubReadReceipt?.result?.ok, true, "GitHub API read did not succeed");
assert.equal(githubReadReceipt?.result?.status, 200, "GitHub API read did not return HTTP 200");
assert.equal(githubReadReceipt?.result?.data?.full_name, "postlainmusic/postlain-plugin", "GitHub token did not return the expected repository");
assert.equal(cloudflareReadReceipt?.result?.ok, true, "Cloudflare API read did not succeed");
assert.equal(cloudflareReadReceipt?.result?.status, 200, "Cloudflare API read did not return HTTP 200");
assert.equal(cloudflareReadReceipt?.result?.data?.success, true, "Cloudflare API reported an unsuccessful request");
assert.equal(cloudflareReadReceipt?.result?.data?.result?.id, "5da953b3d1c0e1c733cf2285f8e7ab39", "Cloudflare token did not return the expected account");


const memoryKey = "production-e2e-" + randomBytes(8).toString("hex");
let memoryId;
try {
  const saved = await rpc("tools/call", {
    name: "postlain_memory_remember",
    arguments: {
      key: memoryKey,
      value: "Temporary production OAuth and D1 memory round-trip verification.",
      scope: "owner",
      sourceType: "user_instruction",
      confidence: 1,
      sensitivity: "ordinary"
    }
  }, 50);
  assert.ok(saved && Array.isArray(saved.content), "memory_remember: missing MCP content");
  const savedPayload = JSON.parse(saved.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(savedPayload.saved, true, "memory_remember did not confirm save");
  memoryId = savedPayload.memory?.id;
  assert.ok(memoryId, "memory_remember did not return a memory id");

  const recalled = await rpc("tools/call", {
    name: "postlain_memory_recall",
    arguments: { query: memoryKey, scope: "owner", maxItems: 10, maxChars: 1000 }
  }, 51);
  const recalledPayload = JSON.parse(recalled.content.find((item) => item.type === "text")?.text || "{}");
  assert.ok(recalledPayload.entries?.some((entry) => entry.id === memoryId), "memory_recall did not return the saved record");

  const forgotten = await rpc("tools/call", {
    name: "postlain_memory_forget",
    arguments: { id: memoryId }
  }, 52);
  const forgottenPayload = JSON.parse(forgotten.content.find((item) => item.type === "text")?.text || "{}");
  assert.equal(forgottenPayload.deleted, true, "memory_forget did not confirm physical deletion");
  memoryId = undefined;

  const afterForget = await rpc("tools/call", {
    name: "postlain_memory_recall",
    arguments: { query: memoryKey, scope: "owner", maxItems: 10, maxChars: 1000 }
  }, 53);
  const afterForgetPayload = JSON.parse(afterForget.content.find((item) => item.type === "text")?.text || "{}");
  assert.ok(!afterForgetPayload.entries?.some((entry) => entry.id === savedPayload.memory.id), "memory_recall returned a physically deleted record");
} finally {
  if (memoryId) {
    await rpc("tools/call", { name: "postlain_memory_forget", arguments: { id: memoryId } }, 54);
  }
}

console.log(JSON.stringify({
  status: "passed",
  checks: [
    "dynamic_client_registration_compatibility",
    "cimd_client_metadata_document_authorization",
    "rfc9207_authorization_response_issuer_validation",
    "mcp_2026_07_28_stateless_discovery_and_tool_round_trip",
    "server_side_one_time_owner_consent_with_pkce",
    "authorization_code_exchange",
    "access_and_refresh_token_issued",
    "mcp_initialize",
    "tools_list",
    "read_only_token_denied_from_write_tools",
    "all_foundation_and_engineering_tools_called",
    "research_review_citation_round_trip",
    "live_firecrawl_web_source_discovery",
    "firecrawl_source_fetch_with_sha256_provenance",
    "quote_trace_against_retrieved_source_text",
    "approved_github_and_cloudflare_api_read_execution_with_durable_receipts",
    "memory_remember_recall_forget_round_trip",
    "agent_registry_task_queue_lifecycle_and_cleanup",
    "persistent_workflow_lifecycle_and_evidence_round_trip",
    "high_risk_workflow_one_time_browser_bound_approval_round_trip",
    "approved_plugin_native_action_execution_with_durable_receipt",
    "workflow_execution_retry_and_completed_replay_idempotency"
  ],
  protocolVersion,
  tools: names
}, null, 2));
