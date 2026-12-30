# POSTLAIN Plugin Production Deployment Plan

Status: proposed; no Cloudflare resource is created or changed by this document.

## Target

- Worker: `postlain-plugin`
- MCP endpoint: `https://postlain-plugin.postlain-music.workers.dev/mcp`
- Health endpoint: `https://postlain-plugin.postlain-music.workers.dev/health`
- Transport: MCP Streamable HTTP at `/mcp`.
- Repository: `postlainmusic/postlain-plugin`, `main` only.

## Isolated resources

| Resource | Action | Purpose |
| --- | --- | --- |
| Worker `postlain-plugin` | Create new | Public MCP endpoint and OAuth authorization endpoints. |
| D1 `postlain-plugin` | Create new | Private memory, workflow, approval, evidence, evaluation and audit records. |
| KV `postlain-plugin-oauth` | Create new | OAuth Provider token, client and authorization state. |
| Existing POSTLAIN ID, Finance, MCP, Launcher and website resources | No change | Explicitly outside this deployment. |

## Personal owner-only authentication

- No Google OAuth and no POSTLAIN ID database dependency.
- ChatGPT connects through the server's OAuth 2.1 authorization flow, including PKCE and token lifecycle handled by Cloudflare Workers OAuth Provider.
- The authorization page additionally requires a high-entropy owner access code stored only as the Worker secret `OWNER_ACCESS_CODE`.
- Use at least 32 random bytes encoded as base64url (or an equivalent high-entropy value). Never commit it or paste it into chat.
- All authorized sessions map to the single server-defined principal `postlain-owner`; clients cannot supply or override the owner ID.
- Only `mcp:read` is enabled until actual write tools, approval binding, audit and recovery are implemented and tested.
- This access code is a personal deployment gate, not a replacement for OAuth 2.1 between ChatGPT and the MCP server.

## Data handling

- Private records are partitioned by the server-derived principal.
- Audit records must not contain secrets or raw private prompts.
- Memory deletion and retention behavior must be tested before private memory is enabled.
- No connection to the Finance database or existing MCP Worker.

## Deployment and verification

1. Create only the new Worker, D1 and KV resources listed above after explicit owner approval.
2. Configure `OWNER_ACCESS_CODE` through Cloudflare secret management.
3. Apply the plugin migration to the new D1 database only.
4. Deploy from `main` only after CI is green.
5. Verify OAuth discovery, PKCE, client registration, owner authorization, token audience, scopes, expiry, revocation and invalid-token rejection.
6. Run MCP Inspector against the deployed `/mcp` endpoint.
7. Test owner isolation, CSRF, replay, brute-force controls, prompt injection, approval binding, deletion and recovery.
8. Add the MCP URL to ChatGPT web, install it and execute end-to-end acceptance tests.
9. Confirm health and rollback readiness before calling the integration complete.

## Explicit non-actions

- Do not alter or migrate existing identity, Finance, MCP, Launcher or website resources.
- Do not deploy private-memory or write tools before their authorization and recovery gates pass.
- Do not use a fixed bearer token as the ChatGPT connection credential.
- Do not claim connection is complete until a real OAuth connection and MCP tool call succeed.
