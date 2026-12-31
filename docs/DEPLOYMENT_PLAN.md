# POSTLAIN Plugin Production Deployment Plan

Status: OAuth consent hardening, source-level D1 memory repository, and owner-scoped memory MCP tool registration are committed. The D1 schema tables are present. Production memory is not enabled because the currently deployed Worker has no D1 binding.

## Target

- Worker: `postlain-plugin`
- MCP endpoint: `https://postlain-plugin.postlain-music.workers.dev/mcp`
- Health endpoint: `https://postlain-plugin.postlain-music.workers.dev/health`
- Transport: MCP Streamable HTTP at `/mcp`.
- Repository: `postlainmusic/postlain-plugin`, `main` only.

## Isolated resources

| Resource | Status | Purpose |
| --- | --- | --- |
| Worker `postlain-plugin` | Existing deployment target; current deployed version predates the memory tool integration | MCP endpoint |
| D1 `postlain-plugin` | Exists; 12 application tables are present; memory and audit tables currently contain zero rows | Private owner-scoped memory store |
| KV `POSTLAIN_PLUGIN_OAUTH_KV` | Exists and is bound to the deployed Worker | OAuth Provider token, client and authorization state |
| Existing POSTLAIN ID, Finance, MCP, Launcher and website resources | No change | Explicitly outside this deployment |

## Personal plugin OAuth authentication

- No Google OAuth and no POSTLAIN ID database dependency.
- ChatGPT connects through the server's OAuth 2.1 authorization flow, including PKCE and token lifecycle handled by Cloudflare Workers OAuth Provider.
- The authorization page uses a one-click consent action protected by one-time state and browser-bound CSRF protections. No password or separate owner access code is required.
- This is a single-owner personal deployment. Successful consent issues server-defined OAuth props `{ userId: "postlain-owner", role: "owner" }`.
- Memory tools derive the owner identity from those verified OAuth props. The caller cannot choose an owner ID or read another principal's records.
- No additional owner-verification ceremony is required for this personal deployment.
- The OAuth consent flow still requires the user to approve each client connection. The fixed owner principal is a deployment-level assumption for personal use.

## Data handling

- Memory rows are partitioned by the server-derived principal.
- Owner-scope memory IDs are forced to that principal.
- Memory deletion physically removes content and retains only a content-free audit event.
- Restricted memories are excluded from recall by default.
- Current D1 inspection shows zero memory rows and zero audit rows.
- No connection to the Finance database or existing MCP Worker.

## Source integration

Completed:
- Added the D1 binding to source configuration.
- Implemented the D1 memory repository with owner-scoped reads/writes, supersession, expiry, sensitivity, provenance, and physical deletion.
- Registered `postlain_memory_remember`, `postlain_memory_recall`, and `postlain_memory_forget` using OAuth auth props.
- Added tests for owner identity resolution and memory repository ownership boundaries.
- Updated capability disclosure and documentation to distinguish source integration from production availability.
- Cloudflare read-only inspection confirmed the D1 schema tables exist.

Not completed:
- The deployed Worker currently has no D1 binding (Cloudflare deployed architecture inspection).
- The latest source bundle has not been deployed.
- Live ChatGPT MCP calls for remember/recall/forget have not been verified.

## Deployment and verification

Before production activation:
1. Review the memory tool and binding diff.
2. Obtain explicit approval for production Worker deployment with the D1 binding.
3. Deploy the CI-verified `main` bundle and verify the D1 binding is present.
4. Connect through ChatGPT and test remember → recall → supersede → forget, including owner isolation and restricted-memory defaults.
5. Confirm OAuth discovery, PKCE, client registration, consent, token audience, scopes, expiry, revocation and invalid-token rejection.
6. Confirm health and rollback readiness before calling the integration complete.

## Explicit non-actions

- Do not alter existing identity, Finance, MCP, Launcher or website resources.
- Do not deploy production without separate explicit approval.
- Do not use a fixed bearer token as the ChatGPT connection credential.
- Do not claim live memory or connection is complete until a real OAuth connection and MCP tool call succeed.
