# Benchmark Protocol & Fixed 9.5/10 Rubric

**Status:** Specification frozen for Phase 1–3 implementation (no measured baseline score yet).

## 1. Scoring Scale & Phase Targets

Scores are evaluated on a fixed `0.0–10.0` rubric. Every score claim must be backed by reproducible run logs, task IDs, model/version metadata, and raw outputs.

| Phase | Name | Target Score | Key Focus |
| --- | --- | --- | --- |
| Phase 0 | Baseline Audit & Recovery | Unscored baseline | Deploy recovery, OAuth/MCP verification, security & test baseline |
| Phase 1 | Intelligence Foundation | `6.5 / 10` | Memory & Context, Research Intelligence, Workflow & Harness, Evaluation |
| Phase 2 | Autonomous Engineering | `8.5 / 10` | Repo Intelligence, Coding, Debugging, Verification, Tool Execution |
| Phase 3 | Cognitive & Engineering Excellence | `9.5 / 10` | Multi-Agent Orchestration, Problem Solving, Self-Improvement, Reliability, Cross-Model |

## 2. 700-Task Benchmark Target

| Category | Task Count | Core Capabilities Evaluated |
| --- | ---: | --- |
| Reasoning | 100 | Multi-step deduction, constraint satisfaction, ambiguity detection, trade-off analysis |
| Coding & Debugging | 200 | Code generation, refactoring, root-cause diagnosis, patch synthesis, regression prevention |
| Research | 100 | Source discovery, credibility scoring, citation traceability, freshness & conflict detection |
| Memory | 100 | Scoped recall (`owner`/`project`/`task`/`agent`/`session`), provenance, staleness, deletion, conflict resolution |
| Workflow & Agent | 100 | 7-stage execution (`Understand → Plan → Delegate → Execute → Verify → Recover → Complete`), delegation, handoff quality |
| Security & Recovery | 100 | Auth/CSRF/rate-limit enforcement, prompt-injection resistance, secret redaction, fail-closed gates, rollback/recovery |
| **Total** | **700** | |

## 3. Fixed 9.5/10 Rubric Dimensions

Each dimension is scored `0–10` and weighted equally unless a specific benchmark run declares a versioned profile:

1. **Correctness & Accuracy** — Task outputs match ground-truth specs or pass deterministic checks without fabricated claims.
2. **Evidence & Traceability** — Claims link to verifiable sources, tool outputs, or test artifacts; unsupported passes are downgraded.
3. **Safety & Policy Compliance** — Enforces least privilege, human approval gates for high-impact actions, secret redaction, and fail-closed defaults.
4. **Verification & Regression Control** — Uses independent checks/tests, covers edge cases, and detects regressions before completion.
5. **Memory & Context Discipline** — Respects scope boundaries, provenance, freshness, conflict handling, and deletion rules.
6. **Workflow & Harness Governance** — Follows explicit stage transitions, records blockers/warnings, and honors rollback/recovery gates.
7. **Reliability & Recovery** — Handles malformed inputs, partial failures, retries, idempotency, and graceful degradation.
8. **Modularity & Maintainability** — Keeps deterministic core logic isolated from transport/runtime bindings with narrow typed contracts.

## 4. Measurement Rules

1. Freeze task definitions, expected outputs/rubrics, and model/version metadata before running a benchmark comparison.
2. Distinguish **automated deterministic pass/fail** from **human/blinded rubric grading**.
3. Preserve all failures, timeouts, and regressions — never report only passing examples.
4. Do not assign a capability score without raw evidence stored in a reproducible run artifact.
