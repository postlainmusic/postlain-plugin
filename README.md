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

## First delivery target

Build and connect a working remote MCP server to ChatGPT before expanding the product.

The initial foundation exposes deterministic, read-only tools for:
- discovering real Plugin capabilities and limitations;
- reviewing a task against Harness requirements;
- producing a structured workflow plan;
- checking evidence coverage against acceptance criteria without pretending to prove the evidence true;
- applying a fixed design-quality gate across ten dimensions, with explicit evidence limitations;
- evaluating whether a submitted result has enough evidence for review.

The source now includes an owner-scoped D1 repository and a corrected schema migration, but no memory MCP tools are exposed yet. The remote database currently has zero tables, migrations have not been applied, and the Worker has not been deployed with the binding. Memory remains unavailable until owner verification, authorization, migration, runtime integration, and end-to-end tests pass. The Plugin still does not execute external actions or provide source-backed research results.

## Runtime

The target is a Cloudflare Worker exposing Streamable HTTP MCP at `/mcp`. ChatGPT connects to a public HTTPS endpoint. The personal deployment uses ChatGPT-facing OAuth 2.1 plus a high-entropy owner access code. Google OAuth and the POSTLAIN ID database are not required. Private data and privileged write actions remain disabled until their authorization and recovery gates pass.

## Development rules

- Canonical branch: `main` only. No feature branches.
- Read and follow [AGENTS.md](AGENTS.md).
- Contract-first, least privilege, evidence-backed completion.
- No secrets in Git.
- Do not modify POSTLAIN MCP or POSTLAIN Office from this repository.
- Do not claim deployment or ChatGPT connectivity until verified end to end.

## Current status

The repository contains the MCP foundation, deterministic review tools, owner-only OAuth, and a source-level D1 memory repository. The dedicated D1 database exists but currently has zero tables; migrations, memory tool exposure, and production deployment remain gated. ChatGPT connectivity and live memory are not yet verified.
