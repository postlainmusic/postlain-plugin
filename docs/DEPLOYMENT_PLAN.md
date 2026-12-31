# POSTLAIN Plugin Production Deployment Plan

Status: Production Memory is deployed and verified. The production Worker has the D1 binding, the schema migrations are applied, and authenticated OAuth/MCP end-to-end testing has completed the remember → recall → forget round trip.

## Production target

- Worker: `postlain-plugin`
- MCP endpoint: `https://postlain-plugin.postlain-music.workers.dev/mcp`
- Health endpoint: `https://postlain-plugin.postlain-music.workers.dev/health`
- Transport: MCP Streamable HTTP at `/mcp`.
- Repository: `postlainmusic/postlain-plugin`, `main` only.

## Deployed resources

| Resource | Production state | Purpose |
| --- | --- | --- |
| Worker `postlain-plugin` | Deployed; latest verified release includes Memory MCP tools | MCP endpoint |
| D1 `postlain-plugin` | Bound as `MEMORY_DB`; schema migrations applied | Private owner-scoped Memory and Plugin records |
| KV `POSTLAIN_PLUGIN_OAUTH_KV` | Bound as `OAUTH_KV` | OAuth Provider token, client and authorization state |

No existing POSTLAIN ID, Finance, MCP, Launcher, or website resource was changed.

## Personal OAuth authentication

- No Google OAuth or POSTLAIN ID database dependency.
- ChatGPT connects through OAuth 2.1, including PKCE and token lifecycle handled by Cloudflare Workers OAuth Provider.
- The authorization page uses one-click consent protected by one-time state and browser-bound CSRF protections.
- The personal deployment uses the server-defined owner principal `postlain-owner`.
- Memory tools derive owner identity from verified OAuth props. The caller cannot choose an owner ID or read another principal's records.
- No separate owner-verification ceremony is required.

## Data handling

- Memory rows are partitioned by the server-derived principal.
- Owner-scope memory IDs are forced to that principal.
- Supported scopes: owner, project, task, agent, session.
- Memory records retain provenance, confidence, sensitivity, expiry, supersession, and actor metadata.
- Restricted memories are excluded from recall by default.
- Memory deletion physically removes content and retains only a content-free audit event.
- The production E2E test created a temporary memory, recalled it, physically deleted it, and verified it was absent from subsequent recall. The audit event remains without the memory content.

## Applied migrations

- `0001_plugin_core.sql`
- `0002_memory_actor_and_deletion.sql`
- `0002_owner_auth_attempts.sql`
- `0003_memory_scope_vocabulary.sql`

The final migration rebuilds the legacy Memory table with the current scope vocabulary and maps any legacy `user` scope to `owner`, preserving existing rows and recreating the relevant indexes.

## Production verification

The production GitHub Actions run completed successfully:
- Dependency audit: zero vulnerabilities.
- Cloudflare build and binding type generation: pass.
- TypeScript typecheck and unit tests: pass.
- D1 migration application: pass.
- Worker deployment and public endpoint smoke tests: pass.
- OAuth E2E: dynamic client registration, browser-bound one-time owner consent with PKCE, authorization-code exchange, access/refresh tokens.
- MCP E2E: initialize, tools/list, all five foundation tools called.
- Memory E2E: remember → recall → forget, followed by recall confirming the deleted record is absent.

## Rollback and recovery

- Worker code rollback does not roll back D1 schema changes.
- Preserve the D1 migration history and use a forward migration for future schema changes.
- If an OAuth or MCP smoke test fails after a deployment, inspect the CI logs and Cloudflare deployment version before changing endpoint availability.
- Do not remove Memory tools or bindings without checking whether the current ChatGPT connection depends on them.

## Future work

Not part of the completed Memory deployment:
- External research provider integration.
- External tool execution.
- Agent-to-agent orchestration.
- POSTLAIN Office integration.
- Reproducible Plugin benchmark and score gate.
