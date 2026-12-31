# POSTLAIN Plugin Production Deployment Plan

Status: OAuth consent hardening and source-level D1 memory repository are committed. Production deployment is not verified. The dedicated D1 database currently has zero tables; no migrations have been applied.

## Target

- Worker: `postlain-plugin`
- MCP endpoint: `https://postlain-plugin.postlain-music.workers.dev/mcp`
- Health endpoint: `https://postlain-plugin.postlain-music.workers.dev/health`
- Transport: MCP Streamable HTTP at `/mcp`.
- Repository: `postlainmusic/postlain-plugin`, `main` only.

## Isolated resources

| Resource | Action | Purpose |
| --- | --- | --- |
| Worker `postlain-plugin` | Created with temporary 503 placeholder | Will be replaced by the CI-verified application bundle. |
| D1 `postlain-plugin` | Created; currently zero tables; no migrations applied | Reserved isolated store. No private records are stored yet. |
| KV `POSTLAIN_PLUGIN_OAUTH_KV` | Created | OAuth Provider token, client and authorization state. |
| Existing POSTLAIN ID, Finance, MCP, Launcher and website resources | No change | Explicitly outside this deployment. |

## Personal plugin OAuth authentication

- No Google OAuth and no POSTLAIN ID database dependency.
- ChatGPT connects through the server's OAuth 2.1 authorization flow, including PKCE and token lifecycle handled by Cloudflare Workers OAuth Provider.
- The authorization page uses a one-click consent action protected by one-time state and CSRF validation. No password or owner access code is required.
- Anyone who can initiate a valid OAuth client authorization can request access. OAuth 2.1, PKCE and bearer tokens protect the resulting MCP session, but consent alone does not independently prove the human owner's identity.
- All authorized sessions map to the single server-defined principal `postlain-owner`; clients cannot supply or override the owner ID.
- Only `mcp:read` is enabled until actual write tools, approval binding, audit and recovery are implemented and tested.
- This is a convenience-first personal deployment. Do not expose sensitive write tools until an additional owner-verification gate is introduced.

## Data handling

- Private records are partitioned by the server-derived principal.
- Audit records must not contain secrets or raw private prompts.
- The source-level D1 memory repository has not been connected to MCP tools. Memory deletion and retention behavior must be tested before private memory is enabled.
- No connection to the Finance database or existing MCP Worker.

## Deployment and verification

Completed:
- Created isolated Worker, D1 and KV resources in the authorized Cloudflare account.
- Applied migrations `0001_plugin_core.sql` and `0002_owner_auth_attempts.sql` to the new D1 database.
- Bound the new D1 and KV to the Worker.
- Created the Worker with a temporary 503 placeholder to reserve the isolated deployment target. The `workers.dev` subdomain was briefly enabled for validation, then disabled again so the placeholder is not exposed as a misleading production endpoint.
- Added an automatic production deploy job to GitHub Actions. It runs only after verification succeeds on pushes to `main`.
- The deploy job intentionally skips until the deployment credential is available:
  - `CLOUDFLARE_API_TOKEN`: account-scoped Cloudflare API token with **Workers Editor** access.

Remaining:
1. Confirm the existing `CLOUDFLARE_API_TOKEN` repository secret is available to the deployment job.
2. Push a reviewed commit to `main` to trigger the green-CI-gated deployment automatically.
3. Confirm the deployment job actually ran (not skipped), then verify OAuth discovery, PKCE, client registration, passwordless consent, token audience, scopes, expiry, revocation and invalid-token rejection.
4. Run MCP Inspector against the deployed `/mcp` endpoint.
5. Test CSRF, replay, prompt injection, approval binding, deletion and recovery.
6. Add the MCP URL to ChatGPT web, install it and execute end-to-end acceptance tests.
7. Confirm health and rollback readiness before calling the integration complete.

## Explicit non-actions

- Do not alter or migrate existing identity, Finance, MCP, Launcher or website resources.
- Do not deploy private-memory or write tools before their authorization and recovery gates pass.
- Do not use a fixed bearer token as the ChatGPT connection credential.
- Do not claim connection is complete until a real OAuth connection and MCP tool call succeed.
