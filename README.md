# POSTLAIN Plugin

**A governed capability layer that helps AI systems do better work.**

POSTLAIN Plugin is the ChatGPT-facing integration for the POSTLAIN AI ecosystem. It exposes practical tools and a consistent operating method so ChatGPT can plan, structure, validate, and execute more reliable work.

It is not a prompt pack or a claim that software can remove the underlying limits of a model. Its value must be demonstrated through better task outcomes, fewer preventable failures, stronger verification, and transparent cost.

## Product identity and boundaries

- **POSTLAIN Plugin** serves ChatGPT through a remote MCP server and plugin package.
- **POSTLAIN MCP** remains the independent Gemini-facing system. This repository does not replace or modify it.
- **POSTLAIN Office** is a shared collaboration platform workstream. Plugin capabilities must remain useful independently.
- Provider-specific behavior belongs in adapters. The Plugin's core contracts should remain reusable.

## Four foundation engines

1. **Workflow Engine**: Input → Plan → Draft → Human Approval → Execution → Verification → Completion.
2. **Harness Engine**: scope, contracts, policies, permissions, evidence, tests, quality gates, and recovery.
3. **Memory & Context Engine**: durable, scoped, sourced, versioned context with freshness and conflict handling.
4. **Premium Design & Quality Engine**: research, art direction, critique, refinement, and measurable quality gates.

Supporting capabilities include agent orchestration, research intelligence, security and identity, evaluation, integrations, observability, cost intelligence, and cognitive amplification.

## Live MCP capabilities

The production MCP server exposes:
- `postlain_capabilities`: discover implemented capabilities and limitations;
- `postlain_harness_review`: evaluate task readiness and required gates;
- `postlain_workflow_plan`: produce a structured workflow plan;
- `postlain_evidence_review`: check evidence coverage and traceability metadata;
- `postlain_design_quality_review`: apply the ten-dimension design-quality gate;
- `postlain_research_review`: review supplied source metadata, freshness, and citation integrity without claiming independent source verification;
- `postlain_memory_remember`: save a durable, sourced, scoped memory;
- `postlain_memory_recall`: retrieve fresh owner-scoped memories with optional filters;
- `postlain_memory_forget`: permanently delete an owned memory while retaining a content-free audit event;
- `postlain_research_search`: discover live scholarly records through Crossref and reference pages through Wikipedia, with canonical URLs and retrieval provenance.\n- `postlain_research_search`: discover live scholarly records through Crossref and reference pages through Wikipedia, with canonical URLs and retrieval provenance.

Research review is deliberately limited to caller-supplied material. Live discovery uses Firecrawl for general web search, Crossref for scholarly metadata, and Wikipedia for tertiary reference discovery. Firecrawl credentials are held only as a Cloudflare Worker secret. Search results and excerpts are not independent claim verification; retrieved content remains untrusted and high-impact claims need primary-source inspection.\n\nMemory tools derive the owner ID from server-issued OAuth props. Callers cannot provide or override it. The personal deployment uses one fixed owner principal (`postlain-owner`) and requires no separate owner-verification ceremony.

## Production Memory status

Persistent Memory is deployed and verified:
- D1 database `postlain-plugin` is bound to the production Worker as `MEMORY_DB`.
- Migrations `0001_plugin_core.sql`, `0002_memory_actor_and_deletion.sql`, `0002_owner_auth_attempts.sql`, and `0003_memory_scope_vocabulary.sql` are applied.
- The production schema supports owner, project, task, agent, and session scopes, actor provenance, expiry, sensitivity, supersession, and deletion timestamps.
- The authenticated production E2E test completed dynamic client registration, browser-bound one-time OAuth consent with PKCE, token exchange, MCP initialization, tool discovery, all five foundation tool calls, and a complete remember → recall → forget round trip.
- The E2E test verified that the deleted memory no longer appears in recall. Only a content-free audit event remains.

The E2E run uses a temporary test memory and deletes it. It does not create a permanent user memory.

## Runtime

- Worker: `postlain-plugin`
- MCP endpoint: `https://postlain-plugin.postlain-music.workers.dev/mcp`
- Transport: MCP Streamable HTTP.
- Authentication: OAuth 2.1 with PKCE and server-issued personal owner props.
- Storage: dedicated D1 database for Memory and private Plugin records; dedicated KV namespace for OAuth state.

## Development rules

- Canonical branch: `main` only. No feature branches.
- Read and follow [AGENTS.md](AGENTS.md).
- Contract-first, least privilege, evidence-backed completion.
- No secrets in Git.
- Do not modify POSTLAIN MCP, POSTLAIN Office, Finance, Launcher, or website from this repository unless the task explicitly includes them.
- Do not claim a capability is live without a successful production test.

## Current status

The production Worker, OAuth connection flow, and owner-scoped Memory tools are deployed. The complete production OAuth/MCP/Memory round-trip test passes. General web search is now available through Firecrawl alongside Crossref and Wikipedia. Independent full-text claim verification, external tool execution, live agent dispatch, and POSTLAIN Office integration remain future work. Deterministic planning and owner-scoped agent/task persistence are available.
