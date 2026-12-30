# Project: postlain-plugin — 3-Phase Upgrade Plan with Harness Integration

## Architecture
`postlain-plugin` is a Cloudflare Workers remote MCP server (`@postlain/plugin` v0.1.0) exposing deterministic, read-only MCP tools behind `@cloudflare/workers-oauth-provider` 1.5.0 with owner-only access-code authentication, backed by D1 (`PLUGIN_DB`, 12 tables across `migrations/0001_plugin_core.sql` and `migrations/0002_owner_auth_attempts.sql`) and KV (`OAUTH_KV`).

All deterministic core engines live outside `src/index.ts` under `src/core/`, with zero dependency on MCP transport or Cloudflare runtime bindings.

## Code Layout
- `src/index.ts` — MCP server registration (`McpServer.registerTool`), `createMcpHandler`, and `OAuthProvider` export
- `src/auth/owner.ts` — `OwnerAuthorizationHandler` (`/authorize`, `/health`)
- `src/core/` — Pure, deterministic foundation & upgrade engines (independent of MCP transport)
  - Existing: `evidence.ts`, `harness.ts`, `quality.ts`, `workflow.ts`
  - Phase 1 (planned): `memory.ts`, `research.ts`, `evaluation.ts`, harness/workflow upgrades
  - Phase 2 (planned): `repo-intel.ts`, `coding.ts`, `debugging.ts`, `verification.ts`, `tool-execution.ts`
  - Phase 3 (planned): `orchestration.ts`, `problem-solving.ts`, `self-improvement.ts`, `reliability.ts`, `cross-model.ts`
- `src/storage/` (planned) — Thin D1 repository adapters wrapping `migrations/0001_plugin_core.sql` tables
- `migrations/` — `0001_plugin_core.sql` (11 tables), `0002_owner_auth_attempts.sql` (1 table)
- `test/` — `node:test` + `node:assert/strict` run via `tsx --test test/**/*.test.ts`
- `docs/` — Architecture, product scope, security, deployment plan, tool catalog, ChatGPT connect, Phase 0 baseline audit, benchmark/rubric spec
- `.github/workflows/ci.yml` — CI check, deploy, and smoke test

## Feature Inventory
| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | Phase 0 CI & MCP 404 recovery | Fix `POST /mcp` 404 root cause in `OAuthProvider` 1.5.0 / `createMcpHandler` and add propagation retry on `/authorize` in `ci.yml` | M1 | survey_3 |
| 2 | Phase 0 auth/routing tests & baseline docs | Add unit tests for `src/auth/owner.ts` & routing; update `docs/PHASE0_BASELINE_AUDIT.md`, fix literal `\n` in docs, add benchmark/rubric spec doc | M1 | survey_1, survey_2 |
| 3 | Phase 1 Memory & Context Engine | Scoped memory (`owner`/`project`/`task`/`agent`/`session`), provenance, freshness, conflict handling, deletion, context assembly (`src/core/memory.ts`) | M2 | ORIGINAL_REQUEST, survey_1 |
| 4 | Phase 1 Research Intelligence Engine | Source discovery contract, credibility scoring, citation tracking, freshness validation (`src/core/research.ts`) | M2 | ORIGINAL_REQUEST, survey_1 |
| 5 | Phase 1 Workflow & Harness Engine Upgrade | Support `Understand → Plan → Delegate → Execute → Verify → Recover → Complete` with harness invariants & recovery gates (`src/core/workflow.ts`, `src/core/harness.ts`) | M2 | ORIGINAL_REQUEST, survey_2 |
| 6 | Phase 1 Intelligence Evaluation Engine | Structured rubric evaluation & scoring for reasoning, memory, research, workflow, safety (`src/core/evaluation.ts`) | M2 | ORIGINAL_REQUEST |
| 7 | Phase 2 Autonomous Engineering Engines | Modular pure engines: `repo-intel.ts`, `coding.ts`, `debugging.ts`, `verification.ts`, `tool-execution.ts` (read-only/dry-run safe, approval-gated writes) | M3 | ORIGINAL_REQUEST |
| 8 | Phase 3 Cognitive & Engineering Excellence Engines | Modular pure engines: `orchestration.ts`, `problem-solving.ts`, `self-improvement.ts`, `reliability.ts`, `cross-model.ts` | M4 | ORIGINAL_REQUEST |
| 9 | 700-Task Benchmark Suite & Rubric Harness | Structured benchmark runner and task definitions across 6 categories (100 reasoning, 200 coding/debugging, 100 research, 100 memory, 100 workflow/agent, 100 security/recovery) | M4 | ORIGINAL_REQUEST |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | Phase 0: Baseline Audit & Recovery | Fix `POST /mcp` 404 root cause & `ci.yml` propagation retry; install deps; add auth/routing tests; update `PHASE0_BASELINE_AUDIT.md`, doc `\n` fixes, rubric doc | none | DONE (local; live CI/OAuth open) |
| M2 | Phase 1: Intelligence Foundation | `src/core/{memory,research,evaluation}.ts` + harness/workflow upgrade + unit tests + MCP tool registration if safe/read-only | M1 | DONE (30/30 tests) |
| M3 | Phase 2: Autonomous Engineering | `src/core/{repo-intel,coding,debugging,verification,tool-execution}.ts` + unit tests | M2 | DONE (45/45 tests) |
| M4 | Phase 3: Cognitive Excellence & Benchmark | `src/core/{orchestration,problem-solving,self-improvement,reliability,cross-model}.ts` + benchmark runner + unit tests | M3 | DONE (60/60 tests; pending audit) |

## Interface Contracts
### `src/core/*` ↔ `src/index.ts`
- Pure deterministic TypeScript functions with explicit Zod-validated input schemas at the MCP boundary.
- No imports from `@modelcontextprotocol/server`, `agents`, or Cloudflare runtime globals inside `src/core/*`.
- All new tools exposed in `src/index.ts` MUST be read-only or dry-run/plan-only unless server-side auth, approval, idempotency, and audit exist.
- Every tool response returns `{ content: [{ type: "text", text: JSON.stringify(result, null, 2) }], structuredContent: result }`.
