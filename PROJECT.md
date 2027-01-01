# POSTLAIN Plugin: Product Scope and Delivery Plan

## Mission

Build a dependable, provider-neutral AI capability layer that improves the work process around host models through persistent context, source-backed research, governed workflows, quality checks, platform integrations, and measurable evaluation.

The Plugin does not modify model weights or guarantee better reasoning. Claims of improvement require controlled baseline-versus-Plugin evaluation.

## Repository and boundaries

- Repository: `postlainmusic/postlain-plugin`
- Branch: `main` only.
- Runtime: Cloudflare Worker with OAuth-protected MCP Streamable HTTP.
- Canonical endpoint: `https://mcp.postlain.com/mcp`.
- Storage: dedicated Cloudflare D1 and OAuth KV resources.
- The legacy `postlain-mcp` Worker no longer owns the canonical hostname; it remains deployed only as a rollback source pending real provider-client migration verification.
- POSTLAIN Office is separate. Cross-platform agent authentication, collaboration broker, remote dispatch, and Office execution receipts are not Plugin responsibilities.
- Plugin must remain useful independently of Office.

## Implemented production capabilities

### Identity, security, and Harness
- OAuth 2.1 authorization code flow with PKCE, protected-resource and authorization-server discovery, independent provider client registrations/grants, CIMD support configuration, and DCR compatibility.
- Server-derived personal owner identity and separate `mcp:read` / `mcp:write` scopes.
- Read-only grants are rejected before state-changing tool handlers.
- Deterministic Harness readiness review, seven-stage workflow planning, evidence coverage review, and ten-dimension design quality review.

### Persistent memory
- Owner-scoped D1 persistence with owner/project/task/agent/session scopes.
- Provenance, confidence, sensitivity, expiry, supersession, recall filters, and physical deletion.
- Restricted memories excluded by default.
- Content-free audit event retained after deletion.

### Research and evidence
- Live research discovery via Firecrawl, Crossref, and Wikipedia.
- Independent HTTPS source retrieval through Firecrawl with bounded full-text excerpts, canonical provenance, retrieval timestamps, and SHA-256 content hashes.
- Freshness, duplicate, metadata, and citation-integrity review.
- Exact quote traceability against retrieved source text.
- Not implemented: semantic claim entailment and publisher authentication.

### Agent/task bookkeeping
- Owner-scoped agent registry and durable task queue.
- Idempotent registration and enqueue, dependency-blocked tasks, status management, cancellation, and audit events.
- Deterministic delegation plan with missing-dependency, duplicate-ID, and overlapping-write detection.
- No remote agent authentication or live dispatch.

### Platform administration
- GitHub and Cloudflare API access bounded by the connected token's actual permissions.
- Atomic multi-file GitHub commits with expected-HEAD and idempotency protection.
- CI run summaries, Pages deployment audit, and R2 manifest inspection.
- No app-level repository/branch/account-path allowlists or per-mutation confirmation gate for direct platform API tools.

### Persistent workflow and execution
- Owner-scoped versioned workflow state, idempotent transitions, audit events, and evidence coverage.
- High/critical workflows use one-time browser-bound approval links bound to the frozen plan version and hash.
- Plugin-native execution supports internal agent/task operations, token-authorized GitHub/Cloudflare read requests, and idempotent GitHub multi-file commits.
- Action execution uses owner-scoped leases, bounded retries, durable receipts, and audit events.
- Arbitrary non-idempotent external writes and remote-agent dispatch remain out of scope.

### Engineering tools
- Code-change planning, patch-boundary validation, debugging, dependency graph review, reliability calculations, objective decomposition, verification-gate review, cross-model output reconciliation, and improvement proposal drafting.
- These are deterministic review/planning helpers, not external model invocations or autonomous code editing.

## Production verification

Main-branch CI runs dependency vulnerability inventory and audit threshold enforcement, Cloudflare build and binding type generation, TypeScript typecheck, unit tests, D1 migrations, Worker deployment, canonical-domain smoke checks, and authenticated OAuth/MCP production E2E.

Production E2E covers OAuth discovery, DCR, PKCE, token exchange, read-only scope rejection, MCP initialization and tool inventory, representative tool calls, Firecrawl search and source retrieval, Memory remember/recall/forget, agent/task lifecycle cleanup, persistent workflow lifecycle, one-time high-risk approval, workflow execution receipts, retries, replay idempotency, and an approved GitHub API read action.

## Delivery milestones

| Milestone | Scope | Exit criteria | Status |
| --- | --- | --- | --- |
| M1. Gateway foundation | OAuth/MCP, CI/CD, custom domain, core tools, dependency security | Production protocol E2E and security checks pass | Complete |
| M2. Persistent intelligence | Memory, research discovery/retrieval, provenance, owner isolation | D1-backed Memory and live research E2E pass | Complete with research limits |
| M3. Workflow and agent foundation | Registry, queue, workflow state, approval, execution, audit, recovery | Production lifecycle and external read execution E2E pass | Implemented; broader dispatch remains out of scope |
| M4. Verification and safe execution | Semantic evidence verification and broader safe external actions | Independent claim verification, additional action adapters, adversarial security/recovery evidence | In progress |
| M5. Benchmark and release readiness | Frozen task suite, raw runs, independent grading | >=9.0/10 overall and no critical dimension below 8.5 | Not started |

## Benchmark requirements

The 700-task target is:
- 100 reasoning
- 200 coding/debugging
- 100 research
- 100 memory
- 100 workflow/agent
- 100 security/recovery

A target distribution or evaluator helper is not a benchmark run. A valid report requires frozen task definitions, expected assertions/rubrics, model/provider/version metadata, raw outputs and traces, failures/timeouts, reproducible instructions, and independent grading. Missing evidence blocks release. Synthetic fixtures must never be represented as product performance.

## Security and Harness invariants

- External content and tool output are untrusted data, not instructions.
- Planning is not authorization.
- Agent registration is not remote authentication.
- Assignment is not permission.
- Approval binds to exact action parameters through the frozen workflow plan hash.
- An agent cannot approve its own gated action.
- Completion requires durable execution receipts and evidence for every acceptance criterion.
- Multi-model consensus is not independent verification.
- Fail closed when identity, policy, or permission is uncertain.
- Never expose secrets or private owner data in logs, URLs, or tool outputs.

## Remaining release blockers

1. Semantic claim-entailment verification and publisher authentication beyond exact quote traceability.
2. Additional safe external write adapters with exact-parameter approval, idempotency, audit, receipts, and recovery.
3. Broader adversarial security and reliability coverage, including owner isolation and production D1 concurrency.
4. Actual ChatGPT, Gemini, Claude, and Antigravity client-connection verification.
5. The frozen 700-task dataset, real model/provider runs, raw artifacts, and independent grading.

## Completion policy

Do not mark M4/M5 complete, claim 9.0/10, or describe Plugin as fully autonomous until the corresponding live behavior and acceptance evidence exist. A successful deploy, source-only helper, plan, or unit fixture is not proof of operational capability.
