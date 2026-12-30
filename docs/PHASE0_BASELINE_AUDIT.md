# Phase 0: Baseline Audit & Recovery

**Status: AUDIT RECORDED · EXIT GATE NOT PASSED**  
**Repository:** `postlainmusic/postlain-plugin`  
**Branch:** `main` only  
**Audit snapshot:** 2026-12-30  
**Latest inspected commit:** `b756eee` (`ci: capture MCP 404 response diagnostics`) + local M1 updates (uncommitted)

This document records observed repository and Cloudflare state. It is not a certification of production readiness or a 9.5 score.

## 1. Executive result

The current repository is a small, deterministic, stateless MCP foundation. Its build and existing unit tests pass in GitHub Actions, but the application is **not deployed, not publicly reachable, and not connected to ChatGPT**.

Phase 0 is therefore **in progress**. The audit and risk register are recorded; deployment recovery, protocol verification, security verification, and benchmark baseline remain open.

## 2. Observed baseline

| Area | Observed state | Evidence |
| --- | --- | --- |
| Source of truth | GitHub repository, `main` | Actions run 52808814619 checked out commit above |
| Build | Passed | `verify` job, build step |
| Typecheck and tests | Passed | `verify` job, final check step |
| Test scope | 4 core test files; 12 test cases in reviewed source | `test/core/*` |
| MCP tools | 5 deterministic tools | `src/index.ts` |
| Tool side effects | No external writes or durable workflow/memory operations | Current tool handlers |
| OAuth | Owner-only authorization handler exists; end-to-end flow not verified | `src/auth/owner.ts` |
| OAuth scopes | `mcp:read` only | OAuthProvider configuration |
| Worker source | Temporary placeholder returning HTTP 503 | Cloudflare Worker script inspection |
| Worker public hostname | Disabled; previews disabled | Cloudflare subdomain settings |
| D1 | Correct Plugin database is bound; migrations' tables and indexes are present | D1 sqlite_master query |
| KV | Dedicated Plugin OAuth namespace is bound | Worker settings |
| MCP Inspector | Not run / no evidence | No protocol test artifact |
| ChatGPT connection | Not established | No successful OAuth + MCP call evidence |
| Benchmark | No measured baseline | No benchmark result set |

The Cloudflare D1 list endpoint reported a stale `num_tables: 0` summary, but a direct query against the exact Plugin database returned the expected tables and indexes from migrations 0001 and 0002. The direct database query is the stronger evidence; do not interpret the summary field as proof that migrations are absent.

## 3. Deployment failure diagnosis

GitHub Actions run `52808814619`:
- `verify`: success.
- `Deploy production Worker`: failure.
- Credentials preflight: success.
- Dependency installation and Worker build: success.
- Deployment failed because Cloudflare detected that the Worker was last updated through the Script API and refused to overwrite it without an explicit force operation.
- Public workers.dev endpoint activation was skipped.

Cloudflare source inspection confirmed the existing Worker script is only a temporary placeholder returning status 503. The Worker settings show the intended D1, KV, secret binding, compatibility flags, and observability configuration.

**Recovery decision:** the placeholder contains no application behavior to preserve. However, do not silently force deployment until the exact source/configuration and resource bindings are rechecked immediately before deployment. The next controlled action is to deploy the reviewed repository bundle with the expected bindings, then verify the deployed script and endpoint. Keep the public hostname disabled until health, OAuth discovery, and MCP protocol checks pass.

### Subsequent CI smoke-test findings (`c90bf20`–`b756eee`)

- **Run `52811544577` (`b756eee`):** `GET /authorize` returned `404` immediately after enabling the `workers.dev` subdomain (< 1s later disabled) with no retry/propagation wait. Fixed locally in `.github/workflows/ci.yml` with a bounded retry loop (up to 10 attempts, 2s sleep on `404`) plus header/body diagnostics on `/authorize` failure.
- **Run `52811220485` (`8f2d1fd`):** `GET /authorize` returned `400` HTML, yet `POST /mcp` still returned `404` even after changing `apiRoute` to `["/mcp"]`.
- **Local `@cloudflare/workers-oauth-provider@1.5.0` inspection (`dist/oauth-provider.js`):**
  - Constructor (lines 3064–3071) accepts `apiRoute: string | string[]`, so `["/mcp"]` is valid.
  - `fetch()` (line 3307) calls `fetchForRoles(..., "combined")`, where `servesProtectedResources` is `true` (line 3314).
  - `matchApiRoute(url, "/mcp")` (lines 3684–3695) matches `/mcp` and `/mcp/*`.
  - When `apiRoute` matches, `handleApiRequest()` (lines 4964–4972) immediately returns `401` if `Authorization: Bearer ...` is missing.
  - **Conclusion:** There is no route-matching bug in `apiRoute: ["/mcp"]` inside `OAuthProvider@1.5.0`. The `404` headers/body captured by the hardened `.github/workflows/ci.yml` on the next authorized CI run are required to prove whether the live `404` originates from Cloudflare edge propagation/routing or from `OwnerAuthorizationHandler`.
- **Local verification status (M1):** `test/auth/owner.test.ts` added (6 tests covering `/health`, `404`, missing `OAUTH_PROVIDER` -> `503`, missing `clientId` -> `400`, CSRF mismatch -> `400`, and 5-attempt lockout -> `429`). `npm test` passed **18/18** locally. `npm run typecheck` requires `.cloudflare/types/**/*.d.ts` generated by `npm run build` (`src/index.ts:213-214`). Live production deploy, OAuth 2.1 end-to-end verification, and MCP Inspector checks remain **open** and require CI/human authorization.

## 4. Architecture reality versus target

### Implemented
- Cloudflare Worker entrypoint and MCP Streamable HTTP handler configuration.
- Five stateless tool handlers: capabilities, Harness review, workflow plan, evidence review, and design-quality review.
- Deterministic core functions separated from MCP transport.
- Owner authorization page and OAuth Provider integration scaffold.
- D1 schema for owner authorization requests/attempts, memories, workflows, approvals, evidence, research sources, quality reviews, benchmark runs, and audit events.
- Dedicated OAuth KV namespace binding.
- CI build, typecheck, and unit-test job.

### Designed but not implemented
- Durable memory APIs and permission-checked retrieval.
- Persistent workflow state machine and approval lifecycle.
- Research provider integration and source authenticity checks.
- External action execution and rollback.
- Multi-agent orchestration.
- Benchmark runner, scored dataset, and reporting.
- Independent verification pipeline.
- End-to-end deployed OAuth/MCP compatibility.

The existence of database tables is not evidence that the corresponding services or tools work.

## 5. Findings and risk register

| ID | Severity | Finding | Required action |
| --- | --- | --- | --- |
| P0-01 | Critical | Production Worker is still a 503 placeholder; public hostname disabled. | Controlled deployment and smoke test. |
| P0-02 | Critical | OAuth flow has not been verified end-to-end against the actual ChatGPT MCP client. | Test discovery, dynamic client registration/CIMD compatibility, PKCE, owner authorization, token audience, scopes, expiry, revocation, and invalid-token rejection. |
| P0-03 | High | No MCP Inspector evidence for initialize, tool discovery, schema validation, or tool calls. | Run MCP Inspector against deployed endpoint before enabling public hostname. |
| P0-04 | High | No benchmark suite or baseline; no defensible capability score exists. | Freeze a versioned benchmark protocol and record baseline before Phase 1 feature work. |
| P0-05 | High | Current unit tests cover core happy paths and a few policy cases only. No transport, auth, abuse, injection, persistence, or recovery tests. | Expand test matrix before exposing private data or write actions. |
| P0-06 | High | Workflow tool produces a plan only; it does not persist or enforce transitions. | Keep claims and tool descriptions explicit until state machine exists. |
| P0-07 | High | Evidence and design-quality tools validate submitted metadata/review records, not underlying evidence or artifacts. | Preserve explicit limitation; add independent inspection integrations only with evidence. |
| P0-08 | Medium | CI uses `npm install` without a committed lockfile, making dependency resolution less reproducible. | Decide and adopt a lockfile strategy; pin and audit dependency graph. |
| P0-09 | Medium | No explicit request-size/rate-limit tests at MCP transport boundary. | Add bounded request and abuse tests. |
| P0-10 | Medium | No health check is run in CI after deployment; current `/health` response is a simple static status. | Add post-deploy health and MCP smoke tests; health must not imply MCP readiness. |

## 6. Security and boundary observations

- No Google OAuth or POSTLAIN ID dependency is required for the personal owner-only model.
- The current OAuth provider configuration advertises only `mcp:read`; keep write scopes unavailable until write tools and approval enforcement are actually implemented.
- The owner access code is configured as a Worker secret binding. Secret values were not retrieved or included in this audit.
- The owner authorization handler uses a short-lived state record, CSRF cookie/token, constant-time comparison, and per-IP HMAC-keyed failed-attempt records. These are source-level observations, not proof of security; adversarial and end-to-end tests are still required.
- The D1 schema contains future private-data tables, but current MCP tools do not use them. Do not expose private records merely because storage exists.
- Plugin must not modify or depend on POSTLAIN MCP, POSTLAIN Office, Finance, Launcher, or website resources.

## 7. Baseline scoring

**No numerical capability score is assigned in Phase 0.** Existing CI success measures buildability and a narrow set of deterministic unit tests. It does not measure reasoning gains, coding performance, research accuracy, memory retrieval, workflow completion, orchestration, security, or recovery.

The previously proposed 700-task evaluation suite remains a target design, not an existing benchmark. Before Phase 1:
1. Freeze benchmark task definitions, rubrics, and scoring rules.
2. Define baseline model/configuration and fixed environment.
3. Record model/version, prompts, tool availability, time, cost, and raw outputs.
4. Use blinded independent scoring where practical.
5. Preserve failures and regressions, not only successful examples.

## 8. Phase 0 exit criteria

| Gate | Status |
| --- | --- |
| Repository and current implementation audited | Complete |
| Cloudflare Worker, bindings, D1 and KV inspected | Complete |
| Current CI failure root cause identified | Complete |
| Target architecture and implementation boundaries documented | Complete |
| Production deployment recovered | Open |
| Public endpoint health verified | Open |
| OAuth 2.1 end-to-end verification | Open |
| MCP Inspector protocol and all five tool checks | Open |
| Security/abuse test baseline | Open |
| Benchmark protocol and baseline recorded | Open |

**Phase 0 cannot be marked complete until all open gates are evidenced.**

## 9. Next controlled sequence

1. Re-read current Worker script and settings to detect any changes since this snapshot.
2. Confirm expected Worker bindings and secret presence without reading secret values.
3. Deploy the exact reviewed `main` commit to the existing Plugin Worker; do not touch unrelated Cloudflare resources.
4. Keep public hostname disabled while running deployment-level health and MCP protocol tests through an approved route.
5. Enable the public hostname only after endpoint, OAuth, and MCP checks pass.
6. Run the security test matrix and freeze the benchmark protocol.
7. Publish a Phase 0 exit report with raw run IDs, test output, endpoint evidence, and unresolved risks.

No Phase 1 feature implementation should start until the production foundation and benchmark baseline are reproducible.
