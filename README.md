# POSTLAIN Plugin

**A governed capability layer that helps AI systems do better work.**

POSTLAIN Plugin is the ChatGPT-facing integration for the POSTLAIN AI ecosystem. It exposes practical tools and a consistent operating method so ChatGPT can plan, structure, validate, and eventually execute more reliable work.

It is not a prompt pack, a chatbot, or a claim that software can remove the underlying limits of a model. Its value must be demonstrated through better task outcomes, fewer preventable failures, stronger verification, and transparent cost.

## Product identity and boundaries

- **POSTLAIN Plugin** serves ChatGPT through a remote MCP server and plugin package.
- **POSTLAIN MCP** remains the independent Gemini-facing system. This repository does not replace or modify it.
- **POSTLAIN Office** is a later shared collaboration platform. Plugin work must not depend on Office existing.
- Provider-specific behavior belongs in adapters. The Plugin's core contracts should remain reusable.

## Four equally important foundation engines

1. **Workflow Engine**: Input → Plan → Draft → Human Approval → Execution → Verification → Completion.
2. **Harness Engine**: scope, contracts, policies, permissions, evidence, tests, quality gates, and recovery.
3. **Memory & Context Engine**: durable, scoped, sourced, versioned context with freshness and conflict handling.
4. **Premium Design & Quality Engine**: research, art direction, critique, refinement, and measurable quality gates.

Supporting capabilities will include agent orchestration, research intelligence, security and identity, evaluation, integrations, observability, cost intelligence, and cognitive amplification.

## Current MCP capabilities

The MCP server exposes:
- `postlain_capabilities`: discover implemented capabilities and limitations;
- `postlain_harness_review`: evaluate task readiness and required gates;
- `postlain_workflow_plan`: produce a structured workflow plan;
- `postlain_evidence_review`: check evidence coverage and traceability metadata;
- `postlain_design_quality_review`: apply the ten-dimension design-quality gate;
- `postlain_memory_remember`: save a durable, sourced, scoped memory;
- `postlain_memory_recall`: retrieve fresh owner-scoped memories with optional filters;
- `postlain_memory_forget`: permanently delete an owned memory while retaining a content-free audit event.

Memory tools are registered only for the OAuth owner principal. They derive the owner ID from verified OAuth props; callers cannot provide or override it. The personal deployment uses one fixed owner principal (`postlain-owner`) and does not require a separate owner-verification ceremony.

**Runtime limitation:** the dedicated D1 database now has the expected schema tables, including `memories` and `audit_events`, and the current record counts are zero. However, the deployed Worker architecture currently shows only the OAuth KV binding and no D1 binding. The latest source bundle has not been deployed with the D1 binding. Therefore memory tools are present in source but are not operational in the deployed Worker yet.

The Plugin still does not execute external actions, provide source-backed research results, orchestrate agents, or integrate with POSTLAIN Office.

## Runtime

The target is a Cloudflare Worker exposing Streamable HTTP MCP at `/mcp`. ChatGPT connects to a public HTTPS endpoint using OAuth 2.1. The personal deployment uses a server-defined owner principal; Google OAuth and the POSTLAIN ID database are not required.

## Development rules

- Canonical branch: `main` only. No feature branches.
- Read and follow [AGENTS.md](AGENTS.md).
- Contract-first, least privilege, evidence-backed completion.
- No secrets in Git.
- Do not modify POSTLAIN MCP or POSTLAIN Office from this repository.
- Do not claim deployment or ChatGPT connectivity until verified end to end.

## Current status

The repository contains the MCP foundation, deterministic review tools, owner-only OAuth, and source-integrated owner-scoped D1 memory tools. The D1 schema is present and currently contains no memory or audit records. The deployed Worker does not yet have the D1 binding, so live memory remains unavailable until the reviewed source bundle is deployed and verified. ChatGPT connectivity and live memory are not yet verified.
