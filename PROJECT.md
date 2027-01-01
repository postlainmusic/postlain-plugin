# POSTLAIN Plugin: Product Scope and Delivery Plan

## Product objective

Build POSTLAIN Plugin as a dependable ChatGPT-facing capability layer with real memory, research, verification, workflow, and safe execution capabilities. The release goal is at least **9.0/10**, supported by a reproducible benchmark and independent evidence. No score is currently certified.

## Repository and boundaries

- Repository: `postlainmusic/postlain-plugin`
- Branch: `main` only. No feature branches.
- Runtime: Cloudflare Worker with OAuth-protected MCP Streamable HTTP.
- Storage: dedicated Cloudflare D1 and OAuth KV resources.
- The legacy `postlain-mcp` Worker has been consolidated into this gateway. `mcp.postlain.com` routes to `postlain-plugin`; the old Worker remains deployed only as a rollback source until real provider-client verification is recorded.
- POSTLAIN Office is a separate project. Cross-platform agent authentication, scheduler, broker, dispatch, and receipts are excluded from Plugin implementation.
- No unrelated repository or production resource changes.

## Current production capabilities

### Harness and quality
- Capabilities disclosure.
- Harness readiness review.
- Seven-stage workflow planning.
- Evidence coverage and traceability review.
- Ten-dimension design quality review.

### Research
- Live discovery via Firecrawl, Crossref, and Wikipedia.
- Canonical HTTPS source URLs, provider/source identifiers, retrieval timestamps, publication dates when available, and SHA-256 hashes of title/snippet material.
- Research brief review for source freshness metadata, duplicate URLs, and citation integrity.
- Limitation: no independent full-text claim verification or publisher authentication.

### Persistent Memory
- Owner-scoped D1 persistence.
- Scope vocabulary: owner, project, task, agent, session.
- Provenance, confidence, sensitivity, expiry, supersession, recall, and physical deletion.
- Owner identity derived from OAuth props, never caller-supplied.
- Restricted memories excluded by default.
- Content-free audit event retained on deletion.

### Agent/task bookkeeping
- Owner-scoped agent registry.
- Idempotent task enqueue with request hash.
- Dependency-bearing tasks stored as blocked.
- Concurrent identical registration/enqueue requests converge on the canonical stored record.
- Owner-scoped agent status changes and task cancellation, with audit receipts.
- Orchestration planner detects missing dependencies, duplicate IDs, and overlapping write ownership.
- Limitation: registry records do not authenticate remote agents; queue records do not dispatch or execute work.

## Platform administration consolidation\n\nThe six legacy Gemini Worker tools have been ported into this repository: `gh_api`, `cf_api`, `repo_commit_batch`, `ci_runs_summary`, `pages_deploy_audit`, and `r2_manifest_check`. They use the shared OAuth scopes, enforce repository/account boundaries, restrict repository commits to `main`, and fail closed for mutations. Cloudflare does not expose existing Worker secret values for migration. New `GITHUB_TOKEN` and `CF_API_TOKEN` secrets must be provisioned on `postlain-plugin`; the legacy Worker and `mcp.postlain.com` must remain available until that prerequisite and Gemini mobile verification are complete.\n\n## Production verification

The main-branch CI pipeline runs:
1. Dependency vulnerability inventory and high-severity audit threshold.
2. Cloudflare build and binding type generation.
3. TypeScript typecheck and unit tests.
4. D1 migrations.
5. Production Worker deployment.
6. Endpoint smoke checks.
7. OAuth and authenticated MCP protocol E2E, including Firecrawl, Memory, and agent/task lifecycle checks.

The production E2E creates unique temporary agent/task records, then cancels the task and disables the agent in a cleanup path. Audit events remain.

## Delivery milestones

| Milestone | Scope | Exit criteria | Status |
| --- | --- | --- | --- |
| M1. Foundation and production recovery | OAuth/MCP, CI/CD, core tools, dependency security | Production E2E and security checks pass | Complete |
| M2. Persistent intelligence | Memory, research discovery/review, provenance, owner isolation | D1-backed Memory and live research E2E pass | Complete with stated research limits |
| M3. Agent/task foundation | Registry, durable queue, idempotency, audit, task lifecycle | Owner isolation, concurrency tests, production lifecycle E2E pass | In progress pending CI for latest lifecycle commit |
| M4. Verification and safe execution | Stronger evidence verification and Plugin-owned execution contracts | Actual capability implementation, approval binding, audit, recovery, production E2E | Not complete |
| M5. Benchmark and release readiness | Versioned task suite, raw run artifacts, independent grading | >=9.0/10 overall and no critical dimension below 8.5 | Not complete |

## Benchmark requirements

The documented 700-task target is:
- 100 reasoning
- 200 coding/debugging
- 100 research
- 100 memory
- 100 workflow/agent
- 100 security/recovery

A target distribution or aggregation helper is not a benchmark run. A valid release report must include frozen task definitions, expected assertions or grading rubrics, model/version metadata, raw outputs, failures/timeouts, reproducible run instructions, and independent grading. Missing evidence must fail the release gate. No synthetic fixture-only result may be represented as model/product performance.

## Security and harness invariants

- External content and tool output are untrusted data, not instructions.
- Planning is not authorization.
- Agent registration is not remote authentication.
- Assignment is not permission.
- Approval must bind to exact action parameters.
- An agent cannot approve its own gated action.
- Completion requires evidence, not a success-sounding message.
- Multi-model consensus is not independent verification.
- Fail closed when identity, policy, or permission is uncertain.
- Never expose secrets or private owner data in logs, URLs, or tool outputs.

## Remaining release blockers

1. Semantic claim-entailment verification and publisher authentication beyond exact quote traceability.
2. Broader external write adapters beyond the idempotent GitHub multi-file commit adapter; keep exact-parameter approval, idempotency, audit, receipts, and recovery. Do not reuse or duplicate Office's cross-agent execution broker.
3. More adversarial security and reliability coverage, including owner isolation and concurrency against production D1.
4. Actual ChatGPT, Gemini, Claude, and Antigravity client connection verification beyond backend OAuth/MCP E2E.
5. The frozen 700-task dataset, real model/provider runs, raw artifacts, and independent grading.

## Completion policy

Do not mark M4/M5 complete, claim 9.0/10, or describe Plugin as fully autonomous until the corresponding live behavior and acceptance evidence exist. A source-only helper, plan, unit fixture, or successful deploy is not proof of operational capability.


## Additional deterministic engineering tools
The MCP surface also exposes code-change planning, patch-boundary validation, failure classification, dependency graph review, reliability calculations, objective decomposition, verification gate review, cross-model output reconciliation, and human-gated improvement proposal drafting. These tools operate on caller-supplied data. They do not edit files, execute commands, fetch repositories, invoke external models, or perform autonomous improvement.


## Persistent workflow lifecycle
The Plugin now has a D1-backed workflow state machine with owner-scoped creation, idempotent transitions, audit events, evidence records, and completion checks against every acceptance criterion. High/critical workflows use a private, one-time browser approval link bound to the frozen workflow version and plan hash. The `executing` status is workflow progress metadata, not proof that an external action ran.


## Human approval
High/critical workflows now issue a one-time, expiring approval link bound to the frozen workflow version and plan hash. The browser page uses a per-approval HttpOnly/Secure/SameSite cookie plus CSRF nonce, records approve/reject decisions and audit events, and invalidates the link after one use. The link is a bearer capability: anyone who possesses it can decide, so it must be kept private.


## Plugin-native action execution
The Plugin executes internal agent/task actions, token-authorized GitHub/Cloudflare read actions, and idempotent GitHub multi-file commits in approved workflows. GitHub commits are high-risk and require one-time owner approval, expected HEAD, and a stable idempotency key. Action records are owner-scoped and leased, retries are bounded, and results are persisted as receipts with audit events. Arbitrary non-idempotent external writes and remote-agent dispatch remain out of scope.
