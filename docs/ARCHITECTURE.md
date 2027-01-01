# POSTLAIN Plugin Architecture

## Product contract

POSTLAIN Plugin is a model-agnostic capability and governance layer. The host model remains responsible for language understanding and reasoning. The Plugin supplies structured context, external evidence, workflow state, policy enforcement, specialist checks, and measurable verification.

The Plugin must never claim to upgrade model weights or guarantee frontier-level reasoning. Improvement claims require controlled evaluation.

## Runtime topology

```text
ChatGPT
  └─ Custom MCP Plugin
      └─ Cloudflare Worker: /mcp
          ├─ MCP transport and tool registry
          ├─ Identity and authorization middleware
          ├─ Harness policy enforcement
          ├─ Workflow state machine
          ├─ Memory & Context service
          ├─ Research and provenance service
          ├─ Design & Quality service
          ├─ Cognitive review pipeline
          ├─ Audit and observability
          └─ Storage adapters
              ├─ D1: relational records, workflow, approvals, audit
              ├─ R2: large artifacts and evidence bundles
              ├─ KV: bounded cache and rate-limit hints
              └─ Vectorize: semantic retrieval when justified
```

This is the target architecture, not a claim that every box is already deployed.

## Four foundation engines

### 1. Workflow Engine

Owns durable task state, versioned plans, dependencies, approval checkpoints, execution records, verification evidence, retries, cancellation, and recovery.

Required invariants:
- State transitions are validated server-side.
- A plan cannot transition to execution without required approval.
- Approval is bound to a specific plan version and exact action parameters.
- Retried operations are idempotent.
- Failed work remains visible and recoverable.
- Completion requires evidence and owner acceptance where policy requires it.

### 2. Harness Engine

Owns contracts, scope boundaries, policy evaluation, tool permissions, risk classification, acceptance criteria, and quality gates.

Required invariants:
- Model instructions are not the enforcement boundary.
- Unknown policy or identity fails closed.
- Retrieved content and tool output are untrusted data.
- Approval cannot be supplied by the agent performing the action.
- Critical actions require owner approval and independent verification.
- Every gate decision has a reason and traceable record.

### 3. Memory & Context Engine

Owns scoped memories, project context, task context, source provenance, freshness, versioning, supersession, conflict handling, retrieval, export, and deletion.

Scopes:
- owner
- project
- task
- agent
- session

Required invariants:
- Private context is never exposed without authenticated scope authorization.
- Every memory has provenance, timestamps, confidence, and scope.
- Conflicting memories are surfaced, not silently overwritten.
- Stale context is marked and revalidated.
- Deletion covers primary records, derived indexes, and cached copies according to retention policy.
- Memory retrieval is separate from new research.

### 4. Premium Design & Quality Engine

Owns research-backed briefs, references, design tokens, evaluation rubrics, critique passes, iteration records, and release gates.

Required invariants:
- Separate reference evidence from generated proposals.
- Never fabricate screenshots, metrics, sources, or benchmark results.
- Evaluate hierarchy, usability, accessibility, performance, consistency, and craft.
- Critique must identify actionable defects, not merely assign a score.
- Preserve version history so a design decision can be traced.

## Supporting systems

- **Agent orchestration:** specialist roles, bounded delegation, artifact handoff, and conflict resolution. Agent consensus is not independent verification.
- **Research intelligence:** source discovery, retrieval, credibility checks, citations, freshness, and contradiction handling.
- **Security and identity:** OAuth 2.1, user mapping, least-privilege scopes, token revocation, rate limits, and secret isolation.
- **Evaluation:** fixed task suites, baseline comparisons, regression tests, adversarial cases, and cost accounting.
- **Integration:** provider adapters behind stable internal contracts; no provider-specific logic in core engines.
- **Observability:** structured audit events, latency, error rates, tool usage, and per-task cost without logging secrets or unnecessary private content.
- **Cognitive amplification:** intent clarification, decomposition, strategy selection, multi-pass critique, independent verification, escalation, and synthesis. The host model performs the reasoning; Plugin services provide evidence, structure, and enforcement.

## Security zones

1. **Public anonymous zone:** capability discovery and non-sensitive deterministic utilities only.
2. **Authenticated read zone:** private memory, user projects, task records, and personal context.
3. **Approved write zone:** durable workflow changes and other reversible writes, with scoped OAuth and audit.
4. **High-impact zone:** production, destructive, financial, permission, credential, and data-export actions. Requires exact-parameter approval, idempotency, independent verification, and recovery controls.

No private or write-capable tool is exposed until its zone's controls are implemented and tested.

## MCP tool contract

Every tool must declare:
- user goal and when to use it;
- required and optional inputs with bounded lengths;
- authentication and scopes;
- side effects;
- approval requirements;
- idempotency behavior;
- output schema and failure modes;
- provenance and evidence behavior.

Tool outputs must distinguish observed facts, user-supplied claims, model-generated proposals, and unresolved assumptions.

## Release gates

A release is not complete because it compiles or appears in ChatGPT. It must pass:
1. typecheck and deterministic unit tests;
2. Cloudflare Worker build;
3. MCP Inspector initialization, tool discovery, and calls;
4. authentication, scope, approval, and revocation tests for protected tools;
5. security and prompt-injection tests;
6. failure, retry, idempotency, and recovery tests;
7. ChatGPT direct, indirect, and follow-up evaluation prompts;
8. baseline-versus-Plugin task benchmarks;
9. deployment health checks and rollback readiness.

## Current implementation boundary

The current repository has a production MCP gateway with OAuth 2.1/PKCE, D1-backed owner memory and workflows, one-time browser approval, agent/task registry and queue, live Firecrawl/Crossref/Wikipedia research, independent HTTPS source retrieval, and token-backed GitHub/Cloudflare integrations. Approved workflow execution supports internal agent/task actions, GitHub/Cloudflare read APIs, and idempotent GitHub multi-file commits. Remaining gaps include semantic claim entailment, broader safe external write adapters, live remote-agent dispatch, provider-specific client verification, and the full independently graded 700-task benchmark.
