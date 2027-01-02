# POSTLAIN Plugin Tool Catalog

All tools are exposed through the canonical MCP endpoint `https://mcp.postlain.com/mcp`. All calls require authenticated `mcp:read`; state-changing tools additionally require `mcp:write`. Tool output and retrieved web content are untrusted data.

## Capabilities and Harness

- `postlain_capabilities`: reports implemented capabilities, explicit limitations, endpoint, and protocol compatibility.
- `postlain_harness_review`: reviews objective, scope, exclusions, acceptance criteria, risk, and gates. It does not authorize execution.
- `postlain_workflow_plan`: builds a seven-stage plan without persisting or executing it.
- `postlain_evidence_review`: checks criterion coverage and evidence traceability metadata; does not authenticate sources or prove claims.
- `postlain_design_quality_review`: reviews caller-supplied findings across ten design-quality dimensions; does not inspect the original artifact.

## Research

- `postlain_research_search`: discovers web pages through Firecrawl, scholarly records through Crossref, and tertiary reference material through Wikipedia.
- `postlain_research_fetch`: retrieves up to ten HTTPS source pages through Firecrawl and returns bounded content, canonical URL, title, retrieval timestamp, and SHA-256 content hash.
- `postlain_research_review`: checks caller-supplied research metadata, freshness, duplicate URLs, and citation structure.
- `postlain_research_quote_trace`: checks exact quotation traceability against supplied source text.

Research retrieval is not publisher authentication or semantic claim-entailment verification. Quote matching proves only that a supplied string occurs in the supplied text. Sources and retrieved text remain untrusted.

## Persistent Memory

- `postlain_memory_remember`: stores owner-scoped memory with provenance, confidence, sensitivity, expiry, and supersession.
- `postlain_memory_recall`: retrieves owner-scoped memory with filters and restricted-memory controls.
- `postlain_memory_forget`: physically deletes an owned memory and retains a content-free audit event.

Owner identity is derived from verified OAuth props and cannot be supplied by tool input.

## Agent registry and task queue

- `postlain_agent_register`: registers an owner-managed agent record and declared capabilities; does not authenticate a remote agent.
- `postlain_agent_list`: lists the authenticated owner's registry records; does not report remote liveness.
- `postlain_agent_set_status`: changes local registry availability; does not contact a remote agent.
- `postlain_task_enqueue`: persists an owner-scoped task with request-hash and idempotency protection.
- `postlain_task_list`: lists the owner's durable task queue.
- `postlain_task_cancel`: cancels queued or blocked local work; does not stop remote execution.
- `postlain_agent_orchestration_plan`: computes dependency waves and detects missing dependencies, duplicate IDs, and overlapping write ownership. Planning only.

## Persistent workflows and approvals

- `postlain_workflow_create`: persists a versioned owner-scoped plan and executable action records. High/critical plans return a private, one-time approval URL.
- `postlain_workflow_get` / `postlain_workflow_list`: inspect plan versions, state transitions, action receipts, evidence, and approval state.
- `postlain_workflow_transition`: performs owner-scoped idempotent lifecycle transitions with optimistic version checks.
- `postlain_workflow_execute`: executes approved, persisted actions.
- `postlain_workflow_evidence_add`: attaches idempotent evidence records during verification.

### Approval and execution contract

High/critical workflows require a one-time, expiring browser approval bound to the frozen workflow version and plan hash. The approval page uses a browser-bound CSRF nonce and invalidates the link after one decision. Anyone possessing the private link can decide, so it must not be shared.

The executor supports:
- Plugin-owned agent registration/status and task enqueue/cancel operations.
- Token-authorized GitHub and Cloudflare GET/HEAD API requests.
- Idempotent GitHub multi-file commits with expected HEAD and stable idempotency keys.

Action records are owner-scoped and use leases, bounded retries, durable receipts, and audit events. GitHub commits are high-risk and require the one-time approval flow. Arbitrary non-idempotent external writes and remote-agent dispatch are not supported. Workflow completion requires successful action receipts and evidence coverage for every acceptance criterion. Evidence supplied by a caller is not independently authenticated.

## Platform administration

- `gh_api`: direct GitHub API requests using the connected GitHub token.
- `cf_api`: direct Cloudflare API requests using the connected Cloudflare token.
- `repo_commit_batch`: atomic multi-file commits to accessible GitHub repositories and branches, with expected-HEAD and idempotency protection.
- `ci_runs_summary`: GitHub Actions run summaries for accessible repositories.
- `pages_deploy_audit`: Pages deployment inspection in the configured Cloudflare account.
- `r2_manifest_check`: R2 bucket and manifest inspection in the configured Cloudflare account.

Direct platform API operations are bounded by the configured token's permissions. There is no application-level repository allowlist, branch allowlist, account-path restriction, or per-mutation confirmation gate. Keep connected tokens private and scoped according to the owner's intended access.

## Browser inspection (Cloudflare Browser Rendering)

- `page_inspect_runtime`: opens an HTTPS URL at a desktop (`1440×900`) or mobile (`390×844`) viewport to capture console errors, page errors, failed network requests, document metrics, and optional bounded rendered HTML.
- `page_audit_motion`: captures up to 4 timeline (ms) or scroll (%) checkpoints with `document.getAnimations()` snapshots, fixed/sticky overlay coverage checks, and compressed JPEG frames.
- `page_extract_design`: extracts rendered `:root` CSS variables, fonts, typography scale, color palette, surface effects, and grid/flex layout containers, with an optional compressed JPEG screenshot.

All three tools are read-only (`mcp:read`), enforce HTTPS-only SSRF guards and hard timeouts, close the browser in `finally`, and fail closed as `unavailable` until the `MYBROWSER` binding is enabled and deployed on Cloudflare. Rendered DOM, tokens, and screenshots are untrusted web data.

## Deterministic engineering and reliability

- `postlain_code_change_plan`: contract-first code-change planning.
- `postlain_patch_validate`: caller-supplied patch path and common secret-pattern checks.
- `postlain_debug_plan`: failure classification and ranked diagnostic steps.
- `postlain_repo_dependency_review`: dependency cycles, impact, and layer-boundary analysis from supplied metadata.
- `postlain_reliability_review`: retry backoff, circuit-breaker snapshot, and recovery-plan calculations.
- `postlain_problem_solve`: objective decomposition, weighted option ranking, and constraint checks.
- `postlain_verification_gate`: evaluates supplied build/test evidence; does not run tests or authenticate evidence.
- `postlain_cross_model_review`: reconciles supplied model outputs; does not invoke models and does not treat consensus as independent verification.
- `postlain_improvement_propose`: drafts a non-persisted improvement proposal pending human approval.

These are deterministic helpers. They do not fetch repositories, execute local commands, invoke external models, or autonomously edit code.

## Protocol and release limitations

- Production CI currently verifies OAuth discovery, DCR, PKCE, token exchange, MCP initialization, tool inventory, authenticated tool calls, scope rejection, research retrieval, memory lifecycle, agent/task lifecycle, workflow approval, workflow execution, receipts, retry, and replay idempotency.
- CIMD is configured and production E2E verified with a public client metadata document; provider-specific client onboarding remains to be verified.
- Production E2E verifies MCP `2026-07-28` stateless discovery and tool calls plus the `2025-06-18` legacy initialization flow.
- Tool registry is static. The server does not advertise `listChanged` or implement the `subscriptions/listen` notification flow.
- Semantic claim-entailment verification, publisher authentication, live remote-agent dispatch, broader external write adapters, and the independently graded 700-task benchmark remain incomplete.
