# POSTLAIN Plugin Production Deployment Plan

Status: proposed; no Cloudflare resource is created or changed by this document.

## Target

- Worker: `postlain-plugin`
- MCP endpoint: `https://postlain-plugin.postlain-music.workers.dev/mcp`
- Health endpoint: `https://postlain-plugin.postlain-music.workers.dev/health`
- Transport: MCP Streamable HTTP through Cloudflare Agents SDK v2.
- Repository source: `postlainmusic/postlain-plugin`, `main` only.

## Resource plan

| Resource | Action | Purpose |
| --- | --- | --- |
| Worker `postlain-plugin` | Create new | Public MCP endpoint and OAuth authorization endpoints. |
| D1 `postlain-plugin` | Create new | Private memories, workflow records, approvals, evidence, evaluations, audit metadata, and one-time upstream OAuth state. |
| KV `postlain-plugin-oauth` | Create new | OAuth Provider token, client, and authorization state storage. |
| D1 `postlain-identity-production` | Reuse read-only only if required | Canonical POSTLAIN account lookup. No schema changes and no writes. |
| Existing Worker `postlain-mcp` | No change | Gemini-facing MCP remains independent. |
| Existing website and identity Workers | No change in this plan | No cross-repository modifications. |

The plugin database is isolated from Finance, identity, and other product databases. OAuth state and token storage are separate from task and memory data.

## Authentication

- Use the existing POSTLAIN Google Web OAuth Client ID.
- Add the new callback URI to that Google OAuth client: `https://postlain-plugin.postlain-music.workers.dev/callback`.
- Store the matching Google Client Secret only as a Cloudflare Worker secret named `GOOGLE_CLIENT_SECRET`. Never commit it or paste it into chat.
- Require verified Google identity and use the stable Google subject as the authenticated principal.
- Use Cloudflare Workers OAuth Provider 1.x for ChatGPT-facing OAuth 2.1, PKCE, client registration, token validation, audience binding, and revocation.
- Expose private read and write tools only after OAuth validation. No static bearer token.
- Require explicit user consent for the requested scopes. Do not grant broader scopes than requested.

## Data handling

- Private memory and workflow rows are partitioned by authenticated principal.
- Audit events store actor, action, resource, input hash, and outcome; they do not store raw secrets or full private prompts.
- Memory is append/supersede, not silent overwrite. User deletion must remove primary records and any derived indexes/caches.
- The identity database is not migrated or modified by this project.
- No connection to the Finance database or existing MCP Worker.

## Deployment and verification

1. Review this plan and confirm the Google OAuth callback addition.
2. Create only the two new resources named above and bind them to the new Worker.
3. Apply plugin D1 migrations to the new database only.
4. Add `GOOGLE_CLIENT_SECRET` through Cloudflare secret management.
5. Deploy from `main` only after CI is green.
6. Verify OAuth discovery, PKCE, consent, callback state, verified Google identity, token audience, scopes, expiry, revocation, and invalid-token rejection.
7. Run MCP Inspector against the deployed `/mcp` endpoint and verify all tools and structured outputs.
8. Run security tests for cross-user isolation, prompt injection, replay, CSRF, idempotency, approval binding, deletion, and recovery.
9. Add the MCP URL to ChatGPT web, inspect the tool list, install, and execute the end-to-end acceptance suite.
10. Confirm health and rollback readiness before calling the integration complete.

## Explicit non-actions

- Do not alter, migrate, or write to existing identity, Finance, MCP, Launcher, or website resources.
- Do not deploy an unauthenticated private-memory endpoint.
- Do not add a fixed bearer token as a production authentication substitute.
- Do not claim ChatGPT connection is complete until a real OAuth connection and MCP tool call have succeeded.
