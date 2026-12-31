# POSTLAIN Plugin Tool Catalog

## Tool design rules

Each tool must map to a recognizable user goal, have a narrow schema, state its limits, and return structured results. A tool must never claim to have performed an action it only planned or evaluated.

## Implemented MCP tools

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

## Memory tools

Memory tools are registered only when the request carries the server-issued owner OAuth props. The owner identity is derived from those props, never accepted as a tool argument. The current personal deployment uses the fixed principal `postlain-owner`; no additional owner-verification step is required.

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

**Runtime status:** these tools are integrated in source and the D1 schema tables are present. A live Cloudflare inspection shows the deployed Worker currently has no D1 binding, while the D1 database has zero memory/audit records. The tools will become operational only after the reviewed Worker bundle is deployed with the D1 binding and the live OAuth/MCP flow is verified.

## Planned tools

Planned tools are not exposed until their backing systems and authorization are implemented.

| Tool family | Intended capability | Prerequisite |
|---|---|---|
| Research | Search and retrieve source-backed evidence | Research provider integration, source validation |
| Workflow | Create, assign, update, and inspect durable tasks | Persistence, audit, permissions |
| Approval | Request, decide, revoke, and inspect approvals | Human approval model, audit |
| Quality | Evaluate deliverables against configurable rubrics | Versioned rubrics and evidence model |
| Design | Research, critique, and validate design work | Research pipeline and quality framework |
| Execution | Run approved external actions | Least privilege, idempotency, human gates |
| Collaboration | Consult specialist agents and exchange artifacts | Agent identity and future Office protocol |

## Tool evolution

Keep tool names and schemas backward-compatible where possible. If a breaking change is unavoidable, version the tool or provide a migration window and update the ChatGPT evaluation set.
