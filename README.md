# POSTLAIN Plugin

**A governed, provider-neutral capability layer for AI clients, delivered through remote MCP.**

POSTLAIN Plugin gives compatible AI clients a shared set of persistent context, research, workflow, quality, and platform capabilities. It is designed to improve the *process around a model*: better context, traceable evidence, structured execution, and measurable verification. It does not change model weights or guarantee better reasoning without controlled evaluation.

## Canonical connection

- MCP endpoint: `https://mcp.postlain.com/mcp`
- Worker: `postlain-plugin`
- Transport: MCP Streamable HTTP
- Authentication: OAuth 2.1 authorization code with PKCE
- Client registration: CIMD preferred, DCR compatibility fallback
- Provider credentials: separate client registrations and grants
- Owner model: personal owner identity derived by the server from the OAuth grant

The former `postlain-mcp` Worker no longer owns the canonical hostname. It remains deployed only as a rollback source until actual provider-client migration has been verified.

## Capabilities

### Persistent memory and context
- Owner-scoped D1 memory with provenance, confidence, sensitivity, expiry, supersession, recall filters, and physical deletion.
- Restricted memories excluded from recall by default.
- Owner identity comes from verified OAuth props, never caller-supplied IDs.
- Content-free audit events remain after deletion.

### Research and evidence
- Live discovery through Firecrawl, Crossref, and Wikipedia.
- Independent HTTPS page retrieval through Firecrawl with bounded content, canonical URLs, retrieval timestamps, and SHA-256 content hashes.
- Research brief review for freshness, duplicates, metadata, and citation integrity.
- Exact quote traceability against retrieved source text.
- Explicit limitation: source retrieval and quote matching do not authenticate publishers or prove semantic claim entailment.

### Workflow and execution
- Seven-stage workflow planning and persistent, versioned workflow state.
- Idempotent transitions, audit events, acceptance criteria, and evidence records.
- One-time browser-bound approval for high/critical workflows, bound to the frozen workflow version and plan hash.
- Approved execution for Plugin-owned agent/task actions, token-authorized GitHub/Cloudflare read requests, and idempotent GitHub multi-file commits.
- Execution records use owner-scoped leases, bounded retries, durable receipts, and audit events.
- GitHub commits require high-risk approval, expected HEAD, and an idempotency key.
- Arbitrary non-idempotent external writes and remote-agent dispatch are not supported by the workflow executor.

### Agent and task bookkeeping
- Owner-scoped agent registry and persistent task queue.
- Idempotent registration and task enqueue.
- Dependency-bearing tasks stored as blocked.
- Status changes and cancellation with audit receipts.
- Deterministic delegation planning detects missing dependencies, duplicate task IDs, and overlapping write ownership.
- Registry entries do not authenticate remote agents; queue records do not dispatch work.

### Platform administration
- `gh_api`: GitHub API operations permitted by the connected token.
- `cf_api`: Cloudflare API operations permitted by the connected token.
- `repo_commit_batch`: atomic multi-file GitHub commits to accessible repositories and branches, protected by expected HEAD and idempotency.
- `ci_runs_summary`: inspect Actions runs for accessible repositories.
- `pages_deploy_audit`: inspect Pages deployment state in the configured account.
- `r2_manifest_check`: inspect R2 bucket metadata and manifest coordinates in the configured account.

There is no application-level repository allowlist, branch allowlist, account-path restriction, or per-mutation confirmation gate for the direct platform API tools. Effective access is determined by the connected GitHub and Cloudflare token permissions. Keep those tokens private and provision only the permissions intended for this personal gateway.

### Deterministic engineering and quality tools
Code-change planning, patch-boundary checks, debugging plans, dependency analysis, reliability calculations, objective decomposition, verification-gate review, cross-model output reconciliation, design-quality review, and human-gated improvement proposals. These tools analyze caller-supplied inputs; they do not invoke external models or autonomously edit repositories.

## Production verification

Main-branch CI performs dependency auditing, Cloudflare build and binding type generation, typecheck, unit tests, D1 migrations, Worker deployment, canonical-domain smoke checks, and authenticated OAuth/MCP E2E.

The production E2E verifies:
- OAuth discovery, DCR, PKCE, token exchange, and separate read-only/read-write grants.
- Read-only token rejection for write tools.
- MCP initialize and exact tool inventory.
- Research search and independent source fetch.
- Memory remember, recall, and forget.
- Agent/task lifecycle and cleanup.
- Persistent workflow lifecycle, high-risk one-time browser approval, execution receipts, retry behavior, and completed replay idempotency.
- An approved token-authorized GitHub API read through workflow execution.

## Release gate and remaining limitations

The following are not yet complete:
- Semantic claim-entailment verification and publisher authentication.
- Broader external write adapters beyond idempotent GitHub multi-file commits.
- Live remote-agent authentication, dispatch, and execution.
- Actual provider-client verification for ChatGPT, Gemini, Claude, and Antigravity.
- The frozen 700-task benchmark, real model/provider runs, raw artifacts, and independent grading.

The benchmark target is 700 tasks: 100 reasoning, 200 coding/debugging, 100 research, 100 memory, 100 workflow/agent, and 100 security/recovery. Release requires at least 9.0/10 overall and no critical dimension below 8.5. No benchmark score is currently certified.

## Development rules

- Work on `main` only. Do not create feature branches.
- Follow [AGENTS.md](AGENTS.md).
- Keep deterministic core logic independent of MCP transport and Cloudflare runtime.
- Never commit secrets.
- Do not claim a capability is live without direct verification evidence.

See [App Metadata](docs/APP_METADATA.md), [Product Scope](docs/PRODUCT_SCOPE.md), [Tool Catalog](docs/TOOL_CATALOG.md), [Security](docs/SECURITY.md), [Universal AI Connector](docs/UNIVERSAL_AI_CONNECTOR.md), and [Benchmark Protocol](docs/BENCHMARK_PROTOCOL.md).
