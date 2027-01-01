# POSTLAIN Plugin Product Scope

## Mission

Amplify the practical performance of AI assistants by supplying reliable memory/context, source-backed research, governed workflows, quality systems, platform integrations, and measurable verification.

The Plugin improves the process around a host model. It cannot change model weights or guarantee reasoning ability the model does not possess. Improvement claims require controlled evaluation.

## Four foundational engines

### Workflow Engine
Turns objectives into bounded work with dependencies, versioned state, approval checkpoints, action execution, receipts, evidence, retries, and recovery.

### Harness Engine
Enforces scope, contracts, policy, permissions, risk classification, quality gates, and acceptance evidence on the server side. Enforcement must not rely only on model instructions.

### Memory and Context Engine
Stores owner-scoped context with provenance, confidence, sensitivity, expiry, supersession, retrieval, and deletion. Memory is distinct from new research.

### Design and Quality Engine
Provides structured design-quality rubrics and critique gates. It validates submitted findings; artifact inspection still requires a model or human to inspect the actual artifact and supply evidence.

## Supporting engines

- Research discovery and independent source retrieval.
- Agent registry and task bookkeeping.
- GitHub and Cloudflare platform integrations.
- Identity, OAuth, security, and permission management.
- Evaluation and continuous improvement.
- Observability and reliability.
- Cognitive amplification through decomposition, strategy selection, multi-pass critique, verification, and synthesis. The host model performs the reasoning; Plugin tools supply structure, evidence, and controls.

## Delivery phases

| Phase | Scope | Current state |
| --- | --- | --- |
| P0 | Remote MCP, discovery, health, deterministic Harness and Workflow tools | Deployed |
| P1 | OAuth 2.1, owner identity, scoped permissions, audit, private memory | Deployed and E2E verified |
| P2 | Persistent workflows, approvals, evidence, action execution | Deployed; external action scope is bounded |
| P3 | Source-backed research, provenance, quality review | Deployed with semantic verification limitations |
| P4 | Cognitive amplification, adversarial verification, provider evaluation, benchmark | In progress |
| P5 | Optional Office interoperability | Separate project; not a Plugin prerequisite |

## Evaluation standard

Compare baseline AI clients against the same clients using POSTLAIN Plugin on identical task sets, prompts, model versions, and constraints. Record correctness, evidence quality, defects, verification success, time, tool calls, and cost. Preserve raw outputs and failures. Do not claim a measured improvement until the complete benchmark is independently graded.
