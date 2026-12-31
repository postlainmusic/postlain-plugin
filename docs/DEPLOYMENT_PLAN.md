# POSTLAIN Plugin Production Deployment Plan

Status: OAuth consent hardening, source-level D1 memory repository, and owner-scoped memory MCP tool registration are committed. Production memory is not enabled. The dedicated D1 database currently has zero tables; no migrations have been applied.

## Target

- Worker: `postlain-plugin`
- MCP endpoint: `https://postlain-plugin.postlain-music.workers.dev/mcp`
- Health endpoint: `https://postlain-plugin.postlain-music.workers.dev/health`
- Transport: MCP Streamable HTTP at `/mcp`.
- Repository: `postlainmusic/postlain-plugin`, `main` only.

## Isolated resources

| Resource | Status | Purpose |
| --- | --- | --- |
| Worker `postlain-plugin` | Existing deployment target; current production code not verified to include latest source | MCP endpoint |
| D1 `postlain-plugin` | Exists; currently zero tables; no migrations applied | Private owner-scoped memory store |
| KV `POSTLAIN_PLUGIN_OAUTH_KV` | Exists | OAuth Provider token, client and authorization state |
| Existing POSTLAIN ID, Finance, MCP, Launcher and website resources | No change | Explicitly outside this deployment |

## Personal plugin OAuth authentication

- No Google OAuth and no POSTLAIN ID database dependency.
- ChatGPT connects through the server's OAuth 2.1 authorization flow, including PKCE and token lifecycle handled by Cloudflare Workers OAuth Provider.
- The authorization page uses a one-click consent action protected by one-time state and browser-bound CSRF protections. No password or separate owner access code is required.
- This is a single-owner personal deployment. Successful consent issues server-defined OAuth props `{ userId: "postlain-owner", role: "owner" }`.
- Memory tools derive the owner identity from those verified OAuth props. The caller cannot choose an owner ID or read another principal's records.
- No additional owner-verification ceremony is required for this personal deployment.
- The OAuth consent flow still requires the user to approve each client connection. Consent and owner identity are separate concerns: the fixed owner principal is a deployment-level assumption, not independent proof of the human at the browser.

## Data handling

- Memory rows are partitioned by the server-derived principal.
- Owner-scope memory IDs are forced to that principal.
- Memory deletion physically removes content and retains only a content-free audit event.
- Restricted memories are excluded from recall by default.
- No connection to the Finance database or existing MCP Worker.

## Source integration

Completed:
- Added the D1 binding to source configuration.
- Implemented the D1 memory repository with owner-scoped reads/writes, supersession, expiry, sensitivity, provenance, and physical deletion.
- Registered `postlain_memory_remember`, `postlain_memory_recall`, and `postlain_memory_forget` using OAuth auth props.
- Added tests for owner identity resolution and memory repository ownership boundaries.
- Updated capability disclosure and documentation to distinguish source integration from production availability.

Not completed:
- D1 migration remains unapplied; database has zero tables.
- Latest Worker bundle has not been deployed with the D1 binding.
- Live ChatGPT MCP calls for remember/recall/forget have not been verified.

## Deployment and verification

Before production activation:
1. Review the migration and memory tool diff.
2. Obtain explicit approval to apply `0001_plugin_core.sql` to the dedicated `postlain-plugin` D1 database.
3. Run the D1 migration and verify expected tables/indexes.
4. Obtain explicit approval for production Worker deployment.
5. Deploy the CI-verified `main` bundle and verify the D1 binding is present.
6. Connect through ChatGPT and test remember → recall → supersede → forget, including owner isolation and restricted-memory defaults.
7. Confirm OAuth discovery, PKCE, client registration, consent, token audience, scopes, expiry, revocation and invalid-token rejection.
8. Confirm health and rollback readiness before calling the integration complete.

## Explicit non-actions

- Do not alter or migrate existing identity, Finance, MCP, Launcher or website resources.
- Do not apply D1 migrations or deploy production without separate explicit approval.
- Do not use a fixed bearer token as the ChatGPT connection credential.
- Do not claim live memory or connection is complete until a real OAuth connection and MCP tool call succeed.
