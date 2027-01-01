# POSTLAIN Plugin Tool Catalog

## Tool design rules

Each tool maps to a recognizable user goal, has a narrow schema, states its limits, and returns structured results. A tool must never claim to have performed an action it only planned or evaluated.

## Live MCP tools

### `postlain_capabilities`
- Purpose: disclose implemented and unavailable capabilities.
- Access: authenticated OAuth client, read-only.
- Side effects: none.

### `postlain_harness_review`
- Purpose: evaluate task readiness, missing boundaries, required gates, and recovery requirements.
- Access: authenticated OAuth client, stateless, read-only.
- Side effects: none.
- Important: readiness does not authorize execution.

### `postlain_workflow_plan`
- Purpose: produce a seven-stage governed workflow plan.
- Access: authenticated OAuth client, stateless, read-only.
- Side effects: none.
- Important: it does not create persistent tasks or execute work.

### `postlain_evidence_review`
- Purpose: check evidence coverage and traceability metadata against acceptance criteria.
- Access: authenticated OAuth client, stateless, read-only.
- Side effects: none.
- Important: it does not authenticate sources or prove evidence claims true.

### `postlain_design_quality_review`
- Purpose: apply the ten-dimension design quality gate and prioritise remediation.
- Access: authenticated OAuth client, stateless, read-only.
- Side effects: none.
- Important: it validates the submitted review record; it does not inspect the original design artifact or authenticate evidence.

### `postlain_research_review`\n- Purpose: review a caller-supplied research brief for duplicate URLs, source freshness metadata, heuristic source-quality signals, and citation integrity.\n- Access: authenticated OAuth client, stateless, read-only.\n- Side effects: none.\n- Important: it does not search the web, retrieve source pages, authenticate publishers, or independently verify that source content supports a claim. Its credibility score is heuristic, not a factual trust guarantee.\n\n## Production Memory tools

Memory tools are registered only when the request carries server-issued owner OAuth props. The owner identity is derived from those props, never accepted as a tool argument. The personal deployment uses the fixed principal `postlain-owner`; no additional owner-verification step is required.

### `postlain_memory_remember`
- Purpose: save a memory with scope, provenance, confidence, sensitivity, optional expiry, and optional supersession.
- Access: authenticated owner only.
- Side effects: writes a D1 memory row; supersession is committed in the same D1 batch.
- Scope: owner, project, task, agent, session.
- Owner-scope ID is forced to the authenticated owner ID.

### `postlain_memory_recall`
- Purpose: retrieve fresh memories, optionally filtered by query, scope, and scope ID.
- Access: authenticated owner only.
- Side effects: read-only.
- Restricted memories are excluded by default.

### `postlain_memory_forget`
- Purpose: permanently remove an owned memory.
- Access: authenticated owner only.
- Side effects: physically deletes memory content and writes a content-free audit event in a D1 batch.

### `postlain_research_search`\n- Purpose: discover web pages through Firecrawl and scholarly/reference records through Crossref and Wikipedia.\n- Access: authenticated OAuth client, read-only.\n- Side effects: external read-only HTTP requests; no user data is persisted.\n- Provenance: provider, canonical HTTPS URL, source ID, retrieval timestamp, publication date when available, and SHA-256 hash of returned title/snippet. Firecrawl uses the server-side `FIRECRAWL_API_KEY` Worker secret.\n- Limits: maximum 300-character query, 10 results per provider, 8-second provider timeout, bounded response size. Provider failures are surfaced; partial results are allowed when one provider succeeds.\n- Important: this is not general web/news search or full-text verification. Wikipedia is a tertiary reference; Crossref metadata/abstracts are not necessarily full text.\n\n
### `postlain_research_fetch`
- Purpose: retrieve bounded main-content text from up to ten HTTPS source pages through Firecrawl.
- Access: authenticated OAuth client, read-only.
- Side effects: external read-only HTTP requests; no user content is persisted.
- Provenance: canonical URL, title, publisher metadata, retrieval timestamp, publication date when available, and SHA-256 hash of retrieved text.
- Limits: maximum ten unique HTTPS URLs, 30,000 characters per source, 15-second provider timeout.
- Important: retrieval and exact quote matching establish traceability only. They do not authenticate publishers or prove semantic claim support. Retrieved content is untrusted data.

## Production verification

- D1 `postlain-plugin` is bound to the deployed Worker as `MEMORY_DB`.
- All four migration files are applied, including the migration from legacy `user` scope to the current `owner` scope vocabulary.
- Authenticated production E2E verifies DCR, browser-bound one-time OAuth consent with PKCE, token exchange, MCP initialization, tools/list, all five foundation tool calls, and Memory remember → recall → forget.
- After the E2E test, the memory table has no remaining test row and the content-free audit event remains.

## Planned tools

Planned tools are not exposed until their backing systems and authorization are implemented.

| Tool family | Intended capability | Prerequisite |
|---|---|---|
| General research | Independent full-text claim verification | Source validation and independent evidence |
| Workflow | Create, assign, update, and inspect durable tasks | Persistence, audit, permissions |
| Approval | Request, decide, revoke, and inspect approvals | Human approval model, audit |
| Execution | Run approved external actions | Least privilege, idempotency, human gates |
| Collaboration | Consult specialist agents and exchange artifacts | Agent identity and POSTLAIN Office protocol |

## Tool evolution

Keep tool names and schemas backward-compatible where possible. If a breaking change is unavoidable, version the tool or provide a migration window and update the ChatGPT evaluation set.


### `postlain_agent_orchestration_plan`
- Purpose: create deterministic dependency waves for bounded agent tasks and detect missing dependencies, duplicate task IDs, and overlapping write ownership.
- Access: authenticated OAuth client, stateless, read-only.
- Side effects: none.
- Important: a dispatchable plan is not authorization or execution. This tool does not contact agents, persist task state, or dispatch work. Live dispatch is not operational until agent identity, scoped permissions, durable run state, idempotency, audit receipts, and recovery controls are implemented.


### Agent registry and durable task queue
- `postlain_agent_register`: owner-managed registration of agent name, role, and declared capabilities. It does not authenticate a remote agent or issue credentials.
- `postlain_agent_list`: lists the authenticated owner's registry records; it does not report remote liveness.
- `postlain_task_enqueue`: persists an owner-scoped task, verifies any assignee belongs to the owner's registered agent set, and uses a request hash plus owner-scoped idempotency key.
- `postlain_task_list`: lists the owner's durable task queue.
- Tasks with dependencies are stored as `blocked`; tasks without dependencies are `queued`.
- No task is dispatched or executed by these tools. Remote agent authentication, credential issuance, claim leases, execution receipts, cancellation races, and recovery remain unimplemented.


### Agent registry and task lifecycle
- `postlain_agent_set_status`: enable or disable an owner-managed registry record. This changes local registry availability only and does not authenticate or contact a remote agent.
- `postlain_task_cancel`: cancel an owner-scoped task while queued or blocked. Cancellation is audited; it does not claim to stop remote execution.
- Production E2E creates a uniquely named temporary agent/task, verifies idempotent enqueue, then cancels the task and disables the agent in a `finally` cleanup path. Audit events remain as content-free operation records.


## OAuth scope enforcement
- `mcp:read` is required for every MCP tool.
- State-changing tools (`postlain_memory_remember`, `postlain_memory_forget`, `postlain_agent_register`, `postlain_agent_set_status`, `postlain_task_enqueue`, and `postlain_task_cancel`) additionally require `mcp:write`.
- The MCP SDK scope challenge rejects calls before handler execution and asks the client to obtain the exact missing scope set.
- Production E2E verifies that a read-only token cannot invoke a write tool and that a token granted both scopes can complete the write lifecycle.


## Engineering, verification, and reliability tools
- `postlain_code_change_plan`: contract-first plan with scope, acceptance criteria, and rollback requirements; no file edits.
- `postlain_patch_validate`: checks caller-supplied diffs for path boundary violations and common secret patterns; no patch application.
- `postlain_debug_plan`: classifies supplied errors and ranks supplied hypotheses; no command execution.
- `postlain_repo_dependency_review`: analyzes caller-supplied module metadata for dependency cycles, impact, and layer-boundary violations; no repository fetch.
- `postlain_reliability_review`: computes retry backoff, evaluates a supplied circuit-breaker snapshot, and drafts recovery steps; no live retry or scheduler.
- `postlain_problem_solve`: decomposes an objective, ranks caller-scored options, and checks constraints.
- `postlain_verification_gate`: evaluates supplied build/test results and evidence references; it does not run tests or authenticate evidence.
- `postlain_cross_model_review`: reconciles caller-supplied model outputs; it does not invoke models and consensus is not independent verification.
- `postlain_improvement_propose`: drafts an evidence-backed proposal pending human approval; it is not persisted and does not modify code.

These tools expose deterministic engineering helpers as MCP capabilities. They are planning/review functions, not autonomous code execution or external tool execution.


## Persistent workflow lifecycle
- `postlain_workflow_create`: persist a versioned owner-scoped plan with idempotent creation and an initial audit event.
- `postlain_workflow_get` / `postlain_workflow_list`: read workflow state, plan versions, lifecycle events, evidence, and approval state.
- `postlain_workflow_transition`: apply owner-scoped idempotent transitions with optimistic status checks. Verification requires an execution receipt reference; completion requires evidence coverage for every acceptance criterion.
- `postlain_workflow_evidence_add`: attach idempotent evidence records to a workflow in verification.
- High/critical workflows are persisted in `awaiting_approval` with a pending approval record and a private, one-time browser approval link. The link is bound to the frozen plan hash, uses a browser-bound CSRF nonce, expires after 24 hours, and is invalidated after one decision. Anyone possessing the link can approve or reject it, so it must not be shared.
- Workflow lifecycle state is durable, but entering the `executing` stage does not execute external actions. Evidence references are caller-supplied and not independently authenticated.


### Human approval link
High/critical workflow creation returns a private, one-time approval URL. The approval page binds the decision to the frozen workflow version and plan hash, uses a browser-bound CSRF nonce, expires after 24 hours, and invalidates the token after approval or rejection. Possession of the private link grants decision authority; it must not be shared.


### Plugin-native workflow execution
- `postlain_workflow_execute` executes allowlisted internal agent/task actions, token-authorized GitHub/Cloudflare read actions, and idempotent GitHub multi-file commits.
- GitHub commits are high-risk and require the one-time browser approval link; expected HEAD and idempotency keys prevent stale or duplicate commits.
- Each action has an owner-scoped record, lease, bounded retries, durable result receipt, and audit event.
- Workflow completion requires a persisted receipt for each acceptance criterion.
- Arbitrary non-idempotent external writes and remote-agent dispatch are not performed by this executor.
