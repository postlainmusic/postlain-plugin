# POSTLAIN Plugin Tool Catalog

## Tool design rules

Each tool must map to a recognizable user goal, have a narrow schema, state its limits, and return structured results. A tool must never claim to have performed an action it only planned or evaluated.

## Implemented in 0.1.0

### `postlain_capabilities`
- Purpose: disclose implemented and unavailable capabilities.
- Access: public, read-only.
- Side effects: none.

### `postlain_harness_review`
- Purpose: evaluate task readiness, missing boundaries, required gates, and recovery requirements.
- Access: public, stateless, read-only.
- Side effects: none.
- Important: readiness does not authorize execution.

### `postlain_workflow_plan`
- Purpose: produce a seven-stage governed workflow plan.
- Access: public, stateless, read-only.
- Side effects: none.
- Important: it does not create persistent tasks or execute work.

### `postlain_evidence_review`
- Purpose: check evidence coverage and traceability metadata against acceptance criteria.
- Access: public, stateless, read-only.
- Side effects: none.
- Important: it does not authenticate sources or prove evidence claims true.

### `postlain_design_quality_review`
- Purpose: apply the ten-dimension design quality gate and prioritise remediation.
- Access: public, stateless, read-only.
- Side effects: none.
- Important: it validates the submitted review record; it does not inspect the original design artifact or authenticate evidence.

## Memory implementation status

A D1 repository exists in source, but no memory MCP tools are exposed. The dedicated database currently has zero tables, migrations have not been applied, and owner-verification requirements remain unresolved. Treat memory as planned until those gates are completed.

## Planned tools

Planned tools are not exposed until their backing systems and authorization are implemented.

| Tool family | Intended capability | Prerequisite |
|---|---|---|
| Memory | Search, add, update, supersede, and forget scoped memories | OAuth, persistent store, provenance, deletion |
| Research | Search and retrieve source-backed evidence | Research provider integration, source validation |
| Workflow | Create, assign, update, and inspect durable tasks | Identity, persistence, audit, permissions |
| Approval | Request, decide, revoke, and inspect approvals | Human identity, policy engine, audit |
| Quality | Evaluate deliverables against configurable rubrics | Versioned rubrics and evidence model |
| Design | Research, critique, and validate design work | Research pipeline and quality framework |
| Execution | Run approved external actions | OAuth, least privilege, idempotency, human gates |
| Collaboration | Consult specialist agents and exchange artifacts | Agent identity and future Office protocol |

## Tool evolution

Keep tool names and schemas backward-compatible where possible. If a breaking change is unavoidable, version the tool or provide a migration window and update the ChatGPT evaluation set.
