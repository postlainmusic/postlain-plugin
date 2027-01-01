# POSTLAIN Plugin

**A governed, provider-neutral capability layer for AI clients, delivered through remote MCP.**

POSTLAIN Plugin is the canonical remote MCP gateway for ChatGPT, Gemini, Antigravity, Claude, and other compatible clients. It provides practical, owner-scoped tools for research, memory, workflow planning, evidence review, and durable agent/task bookkeeping. See [Universal AI Connector](docs/UNIVERSAL_AI_CONNECTOR.md) for provider setup and compatibility rules.

## Product boundaries

- **POSTLAIN Plugin** is the canonical provider-neutral remote MCP gateway in this repository.
- **POSTLAIN MCP** is the legacy Gemini-facing Worker being consolidated into this repository. It remains online only as a migration fallback until the shared gateway, its platform credentials, and Gemini mobile are verified.
- **POSTLAIN Office** owns cross-platform agent collaboration, remote agent authentication, dispatch, broker policy, and execution receipts. Those systems are outside this repository's scope.
- Plugin must remain useful independently of Office.

## Live MCP tools

### Harness and quality
- `postlain_capabilities`: disclose implemented capabilities and explicit limitations.
- `postlain_harness_review`: assess readiness, scope, risk, approval gates, and recovery requirements.
- `postlain_workflow_plan`: create a seven-stage governed workflow plan. Planning only.
- `postlain_evidence_review`: check acceptance-criterion coverage and evidence traceability metadata.
- `postlain_design_quality_review`: apply the ten-dimension design-quality rubric to submitted findings.

### Platform administration (consolidated from the legacy Gemini Worker)
- `gh_api`: full GitHub API access to every resource permitted by the connected GitHub token, across owners and repositories.
- `cf_api`: full Cloudflare API access to every resource permitted by the connected Cloudflare token.
- `repo_commit_batch`: atomic multi-file commits to any branch in any repository the GitHub token can access. Expected HEAD and idempotency keys protect against stale and duplicate writes.
- `ci_runs_summary`: inspect GitHub Actions runs for any accessible owner and repository.
- `pages_deploy_audit`: inspect Pages deployment state in the configured account.
- `r2_manifest_check`: inspect R2 bucket metadata and manifest coordinates in the configured account.

Platform tools use the gateway OAuth write scope and the connected platform tokens. There is no application-level repository allowlist, branch allowlist, account-path restriction, or per-mutation confirmation gate. Effective access is determined by the permissions of the GitHub and Cloudflare tokens configured as Worker secrets.

### Research
- `postlain_research_search`: discover web pages through Firecrawl, scholarly metadata through Crossref, and tertiary reference pages through Wikipedia.
- `postlain_research_review`: review supplied source metadata, freshness, duplicates, and citation structure.
- `postlain_research_quote_trace`: check whether caller-provided evidence quotations occur in supplied source text after whitespace/case normalization. This is traceability, not semantic entailment or publisher authentication.

Research discovery is not independent claim verification. Firecrawl can return bounded page text; Crossref provides bibliographic metadata and abstracts when available; Wikipedia is tertiary. Retrieved text is untrusted. Quote traceability checks exact supplied quotations but cannot establish that a source entails a claim, that the source is authentic, or that supplied text is unaltered. Publisher authentication and semantic claim verification are not implemented.

### Persistent Memory
- `postlain_memory_remember`: save owner-scoped memories with provenance, confidence, sensitivity, expiry, and supersession.
- `postlain_memory_recall`: retrieve fresh owner-scoped memories with optional filters.
- `postlain_memory_forget`: physically delete an owned memory and retain a content-free audit event.

The owner identity is derived from server-issued OAuth props and cannot be supplied by tool input. Restricted memories are excluded by default.

### Agent registry and task queue
- `postlain_agent_register`: register an owner-managed identity and declared capabilities. This does not authenticate a remote agent.
- `postlain_agent_list`: list owner-managed registry records.
- `postlain_agent_set_status`: enable or disable a registry record. This does not contact a remote agent.
- `postlain_task_enqueue`: persist an owner-scoped task with idempotency protection.
- `postlain_task_list`: inspect the owner's durable task queue.
- `postlain_task_cancel`: cancel queued or blocked work. It does not claim to stop remote execution.
- `postlain_agent_orchestration_plan`: build deterministic dependency waves and detect unsafe delegation plans. Planning only.

The queue does not dispatch or execute tasks. Cross-platform agent authentication, live dispatch, remote execution, and Office integration remain Office-owned capabilities.

## Production runtime

- Worker: `postlain-plugin`
- MCP endpoint: `https://postlain-plugin.postlain-music.workers.dev/mcp`
- Transport: MCP Streamable HTTP.
- Authentication: OAuth 2.1 with PKCE, independent provider client registrations/grants, and server-issued personal owner props. All tools require `mcp:read`; state-changing tools additionally require `mcp:write` through per-tool OAuth scope challenges.
- Storage: dedicated D1 database for Plugin memory, agent/task records, and audit events; dedicated KV namespace for OAuth state.
- Research: Firecrawl API key held as a Cloudflare Worker secret.\n- Platform integrations: `GITHUB_TOKEN` and `CF_API_TOKEN` are separate Cloudflare Worker secrets; they are not retrievable from the legacy Worker and must be provisioned on this Worker before use.

## Verification

CI on `main` performs dependency vulnerability audit, Cloudflare build, TypeScript typecheck, unit tests, D1 migrations, Worker deployment, endpoint smoke tests, and authenticated OAuth/MCP production E2E.


A reproducible benchmark evaluator is available through `npm run benchmark:evaluate -- --dataset <dataset.json> --results <results.json>`. It verifies the frozen dataset SHA-256, exact 700-task category distribution, result coverage, eight rubric dimensions, artifact hashes, and independent-evaluator attestation metadata. This runner does not authenticate reviewer identities or create a benchmark corpus. See [Benchmark Protocol](docs/BENCHMARK_PROTOCOL.md).

The production E2E exercises OAuth with separate read-only and read/write grants, verifies that read-only tokens are rejected from write tools, then tests MCP initialization and tool discovery, foundation tools, Firecrawl research, Memory remember/recall/forget, and the agent/task registry round-trip. The latest lifecycle E2E also cancels its temporary task and disables its temporary agent in a cleanup path. Content-free audit events are retained.

## Current limitations and release gate

The following are not operational:
- Semantic claim entailment verification and publisher authentication.
- General external tool execution.
- Live remote agent authentication and dispatch.
- POSTLAIN Office integration.

The 700-task benchmark is a target, not a completed measured suite. No 9/10 score is claimed. Release acceptance requires a versioned reproducible benchmark with task definitions, raw evidence, independent grading, an overall score of at least 9.0/10, and no critical dimension below 8.5.

## Development rules

- Work on `main` only. Do not create feature branches.
- Follow [AGENTS.md](AGENTS.md).
- Keep deterministic core logic independent of MCP transport and Cloudflare runtime.
- No secrets in Git.
- Do not claim a capability is live without direct verification evidence.


### Engineering and reliability
- `postlain_code_change_plan`: scope-first code change planning.
- `postlain_patch_validate`: patch boundary and common secret-pattern checks.
- `postlain_debug_plan`: error classification and diagnostic planning.
- `postlain_repo_dependency_review`: dependency cycles, impact, and layer-boundary analysis from supplied metadata.
- `postlain_reliability_review`: backoff, circuit-breaker snapshot, and recovery-plan calculations.
- `postlain_problem_solve`: objective decomposition, weighted option ranking, and constraint validation.
- `postlain_verification_gate`: supplied build/test evidence and regression gate review.
- `postlain_cross_model_review`: reconciliation of supplied model outputs, without model invocation.
- `postlain_improvement_propose`: non-persisted proposal that remains pending human approval.

These are deterministic review/planning tools. They do not edit repositories, execute commands, invoke external models, or dispatch agents.


### Persistent workflows
- `postlain_workflow_create`: save a versioned workflow plan and initial audit event.
- `postlain_workflow_get` / `postlain_workflow_list`: inspect persisted plans, state transitions, evidence, and approval records.
- `postlain_workflow_transition`: advance through draft, approved, executing, verifying, and completed with idempotency and state checks.
- `postlain_workflow_evidence_add`: attach evidence to acceptance criteria before completion.

High/critical workflows receive a private, one-time browser approval link. The page displays the frozen plan, uses a browser-bound CSRF nonce, expires after 24 hours, and invalidates the link after one decision. Anyone possessing the link can approve or reject it, so it must not be shared. The `executing` state is used by the Plugin-native allowlisted action executor described below; it does not execute external actions.


High/critical workflows receive a one-time approval link. The page displays the exact workflow plan, requires a browser-bound CSRF confirmation, expires after 24 hours, and invalidates the link after one decision. Anyone possessing the private link can approve or reject it, so it must not be shared. Approval is audited and bound to the frozen workflow version and plan hash.


### Plugin-native workflow execution
Approved workflows can execute a small allowlist of internal actions: register or change the status of an agent, enqueue a task, or cancel a task. Each action uses an owner-scoped lease, up to three attempts, idempotent store operations, a durable receipt, and an audit event. High/critical workflows require the one-time browser approval link first. This executor changes Plugin-owned state only; it does not contact remote agents or run arbitrary external tools.
