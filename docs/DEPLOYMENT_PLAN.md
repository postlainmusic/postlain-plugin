# POSTLAIN Plugin Production Deployment

Status: The consolidated gateway is deployed on the canonical custom domain. The current main-branch pipeline applies the complete D1 migration set, deploys the Worker, and runs authenticated OAuth/MCP E2E including research retrieval and approved workflow execution.

## Production target

- Worker: `postlain-plugin`
- MCP endpoint: `https://mcp.postlain.com/mcp`
- Health endpoint: `https://mcp.postlain.com/health`
- Transport: MCP Streamable HTTP.
- Repository: `postlainmusic/postlain-plugin`, branch `main` only.

## Production resources

| Resource | Binding | Purpose |
| --- | --- | --- |
| Worker `postlain-plugin` | Cloudflare Worker | Canonical MCP gateway |
| D1 `postlain-plugin` | `MEMORY_DB` | Owner memory, agent/task, workflow, approval, execution and audit records |
| KV `POSTLAIN_PLUGIN_OAUTH_KV` | `OAUTH_KV` | OAuth state and idempotency records |
| Firecrawl API key | `FIRECRAWL_API_KEY` secret | Research discovery and source retrieval |
| GitHub API token | `GITHUB_TOKEN` secret | Token-authorized GitHub operations |
| Cloudflare API token | `CF_API_TOKEN` secret | Token-authorized Cloudflare operations |

Secret values are never read from the Worker or exposed in source, logs, or tool results. Actual platform access is bounded by the permissions of the configured tokens.

## Personal OAuth authentication

- OAuth 2.1 authorization code flow with PKCE.
- Separate provider client registrations and grants.
- CIMD support configured with DCR compatibility fallback.
- Server-defined personal owner principal `postlain-owner`.
- Memory and workflow ownership derived from verified OAuth props.
- `mcp:read` required for all tools; state-changing tools require `mcp:write`.

## Applied schema

The deployment workflow applies all migrations in `migrations/` in order, including owner-scoped memory, agent/task registry, workflow event idempotency, one-time approval links, action execution, and external workflow action types. New schema changes must be forward migrations. Worker rollback does not roll back D1 schema changes.

## Production verification

Main-branch GitHub Actions performs:
1. Dependency vulnerability inventory and high-severity audit threshold.
2. Cloudflare build and binding type generation.
3. TypeScript typecheck and unit tests.
4. D1 migration application.
5. Production Worker deployment.
6. Canonical-domain authorization and unauthenticated MCP smoke checks.
7. OAuth discovery, DCR, PKCE, token exchange, and read-only/write-scope enforcement.
8. MCP initialization, exact tool inventory, and authenticated tool calls.
9. Firecrawl search and independent source fetch.
10. Memory remember/recall/forget and agent/task lifecycle cleanup.
11. Persistent workflow lifecycle, high-risk one-time approval, action execution receipts, retry/replay idempotency, and a token-authorized GitHub API read action.

## Rollback and recovery

- The old `postlain-mcp` Worker remains deployed as a rollback source and does not own `mcp.postlain.com`.
- Worker code rollback does not roll back D1 schema changes.
- Preserve migration history; use forward migrations for schema changes.
- If a deployment or protocol check fails, inspect the exact GitHub Actions job and deployed Worker version before changing domain routing.
- Do not remove the old Worker until actual provider-client migration has been verified.

## Remaining deployment work

- Verify OAuth and MCP behavior in actual ChatGPT, Gemini, Claude, and Antigravity clients.
- Verify CIMD behavior in each provider that supports it.
- Retire the old Worker only after the relevant provider migration and rollback window are complete.
- Complete semantic evidence verification, additional safe action adapters, and the independently graded benchmark before declaring the product release-ready.
