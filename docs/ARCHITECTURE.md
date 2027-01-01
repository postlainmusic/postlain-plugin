# POSTLAIN Plugin Architecture

## Product contract

POSTLAIN Plugin is a provider-neutral capability and governance layer exposed through remote MCP. The host model remains responsible for language understanding and reasoning. Plugin services provide persistent context, source-backed evidence, structured workflows, permission enforcement, platform integrations, and measurable verification.

The Plugin does not upgrade model weights or guarantee frontier-level reasoning. Claims of performance improvement require controlled evaluation.

## Deployed topology

```text
ChatGPT / Gemini / Claude / Antigravity / other MCP clients
  └─ Independent OAuth client registration and grant
      └─ https://mcp.postlain.com/mcp
          └─ Cloudflare Worker: postlain-plugin
              ├─ OAuth 2.1 / PKCE and scope enforcement
              ├─ MCP transport and static tool registry
              ├─ Harness and deterministic quality tools
              ├─ Persistent workflow and approval engine
              ├─ Workflow action executor
              ├─ Memory and context service
              ├─ Research discovery and source retrieval
              ├─ Agent registry and task bookkeeping
              ├─ GitHub and Cloudflare platform adapters
              └─ Storage
                  ├─ D1: memory, workflows, approvals, actions, receipts, audit
                  └─ KV: OAuth state and idempotency records
```

Production E2E verifies MCP `2026-07-28` stateless discovery and tool calls plus the `2025-06-18` legacy initialization flow. CIMD and RFC 9207 issuer identification are verified through production OAuth E2E. Provider-specific client onboarding remains to be tested. Tool-list change notifications are not implemented.

## Core engines

### Workflow Engine
Owns durable plans, action records, dependencies, approvals, state transitions, execution leases, receipts, retries, evidence, and recovery.

Invariants:
- State transitions are validated server-side.
- High/critical actions require approval bound to the frozen plan version and hash.
- Retried operations use stable idempotency contracts.
- Failed actions remain visible and recoverable.
- Completion requires successful receipts and evidence for every acceptance criterion.

### Harness Engine
Owns task contracts, scope boundaries, risk classification, OAuth scopes, approval requirements, acceptance criteria, and quality gates.

Invariants:
- Model instructions are not the enforcement boundary.
- Unknown identity, policy, or permission fails closed.
- Retrieved content and tool output are untrusted.
- An agent cannot approve its own gated action.
- Completion claims require durable evidence.

### Memory and Context Engine
Owns scoped memories, provenance, freshness, supersession, retrieval, and deletion.

Scopes:
- owner
- project
- task
- agent
- session

Invariants:
- Private context is exposed only within the authenticated owner boundary.
- Every memory carries provenance and confidence metadata.
- Restricted memories are excluded by default.
- Deletion removes the stored content and retains a content-free audit event.
- Memory retrieval is distinct from new research.

### Research and Evidence Engine
Owns provider-backed discovery, source retrieval, canonical provenance, freshness metadata, content hashes, citation review, and exact quote traceability.

Known gap: semantic claim entailment and publisher authentication require stronger independent verification and are not implemented.

### Design and Quality Engine
Provides deterministic ten-dimension quality review of submitted findings. It validates the review record, not the underlying visual artifact. Real design inspection still requires the host model or a human reviewer to inspect the artifact and provide evidence.

## Supporting systems

- **Agent/task bookkeeping:** owner-scoped registry and queue; no remote authentication or live dispatch.
- **Platform adapters:** GitHub and Cloudflare APIs using separate Worker secrets and the connected tokens' permissions.
- **Evaluation:** deterministic test suite and benchmark evaluator infrastructure. The real 700-task corpus and independent grading are outstanding.
- **Observability:** Cloudflare Worker logs and traces; secrets and unnecessary private payloads must not be logged.
- **Provider integration:** one stable MCP endpoint with independent OAuth client registrations and grants.

## Security zones

1. **Public discovery:** health and OAuth metadata only.
2. **Authenticated read:** research, private owner memory, task/workflow reads, and deterministic reviews.
3. **Authenticated write:** owner-scoped memory, workflow, agent/task changes, and platform actions requiring `mcp:write`.
4. **High-impact workflow execution:** one-time approval for high/critical plans, exact frozen plan binding, idempotency, audit, receipts, and recovery.

Direct platform API tools deliberately expose the full API surface allowed by the configured token. Their effective authority is determined by OAuth write scope plus the platform token. The owner has explicitly chosen not to add a second application-level allowlist or confirmation gate.

## MCP tool contract

Every tool must declare its goal, bounded input schema, OAuth scope, side effects, approval behavior, idempotency, output shape, and limitations. Tool results must distinguish observed facts, user-supplied claims, generated proposals, and unresolved assumptions.

## Release gates

1. Typecheck and deterministic unit tests.
2. Cloudflare Worker build.
3. MCP initialization, tool discovery, and representative calls.
4. OAuth, scope, approval, and revocation tests.
5. Prompt-injection and security tests.
6. Failure, retry, idempotency, concurrency, and recovery tests.
7. Actual provider-client compatibility tests.
8. Baseline-versus-Plugin benchmark with raw artifacts and independent grading.
9. Deployment health and rollback readiness.

## Current implementation boundary

Production implementation includes OAuth 2.1/PKCE, D1-backed memory and workflows, one-time approval, internal agent/task actions, GitHub/Cloudflare read actions, idempotent GitHub commits, Firecrawl source retrieval, research discovery, and deterministic engineering/quality tools.

Outstanding: semantic claim entailment, publisher authentication, broader safe external write adapters, live remote-agent dispatch, provider-specific client verification, adversarial security expansion, and the independently graded 700-task benchmark.
