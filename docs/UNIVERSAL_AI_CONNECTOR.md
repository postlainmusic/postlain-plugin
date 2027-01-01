# POSTLAIN Universal AI Connector

## One endpoint, separate client credentials

POSTLAIN Plugin is the canonical remote MCP gateway for supported AI clients. Use the same stable endpoint:

`https://postlain-plugin.postlain-music.workers.dev/mcp`

Authentication uses OAuth 2.1 with PKCE. The server enables OAuth Client ID Metadata Documents (CIMD) and retains Dynamic Client Registration (DCR) as a compatibility fallback. MCP's 2026-07-28 specification prefers CIMD and deprecates DCR for new implementations. Each provider registers as its own OAuth client and receives its own authorization grant and tokens. The server maps approved grants to the personal POSTLAIN owner identity. Do not distribute a shared permanent bearer token or put the owner bootstrap secret in provider configuration.

Existing OAuth grants are independent. Revoking one client must not require rotating credentials for other clients. A client that supports OAuth revocation should use its provider's disconnect/revoke control.

## Provider setup

### ChatGPT

1. Open ChatGPT on the web and open the custom MCP app/plugin setup.
2. Add the endpoint above as a remote MCP server using OAuth.
3. Complete the POSTLAIN consent screen and inspect the granted scopes.
4. Discover the tools and test `postlain_capabilities`.

ChatGPT custom MCP setup is initiated on the web. Do not promise that a new connection can be created entirely from the mobile app.

### Gemini

1. Add the endpoint as a custom MCP app from Gemini's web Connected Apps settings where the feature is available.
2. Complete the OAuth authorization and verify tool discovery.
3. Open Gemini mobile and test the same connected app.

Keep the existing `postlain-mcp` connection available as a fallback until the shared gateway has the required platform credentials and is confirmed working in Gemini mobile. Do not delete the old connection as part of setup. Gemini custom-app availability can depend on account, region, language, and rollout eligibility.

### Antigravity

Configure the remote HTTPS MCP endpoint through Antigravity's MCP server settings or its supported MCP configuration file. Example local configuration:

```json
{
  "mcpServers": {
    "postlain": {
      "serverUrl": "https://postlain-plugin.postlain-music.workers.dev/mcp"
    }
  }
}
```

Use the OAuth flow presented by the client. If the installed Antigravity version expects a different remote-server key or transport shape, follow that version's generated configuration schema rather than copying this example blindly. Antigravity mobile Marketplace integrations and direct arbitrary remote MCP URL setup are not assumed to be equivalent.

### Claude

1. Open Claude's Connectors settings on a supported client.
2. Add a custom remote connector using the endpoint above.
3. Complete OAuth authorization and verify the discovered tools.
4. Open Claude mobile and test the connected remote connector.

## Update and compatibility policy

- Keep the endpoint stable. Provider connections point to the same URL across compatible releases.
- Keep existing tool names and input fields backward compatible. Add optional fields before considering a breaking change.
- Version the MCP server independently from the connector URL. A server deployment does not require users to delete and recreate the connection.
- Clients normally discover tools with `tools/list`. Clients that cache tool definitions may need their own refresh/reconnect action after a tool-schema change. Do not claim instant refresh on every client.
- The current gateway exposes a static tool registry and does not advertise `listChanged` or implement the 2026-07-28 `subscriptions/listen` notification stream. Do not claim live tool-list push updates yet. For compatible deployments, keep the endpoint and existing tool contracts stable; clients that cache changed schemas may need their own refresh/reconnect action. Implement notifications only after the server supports the negotiated subscription flow.
- Maintain provider compatibility tests for OAuth discovery, PKCE, callback redirect, token exchange, MCP initialize, tools/list, and a representative tool call.
- The target canonical domain is `https://mcp.postlain.com/mcp`. It currently belongs to the legacy Worker, so do not switch metadata or DNS until the new Worker has the required platform secrets and Gemini mobile has passed verification.\n- Keep `postlain-mcp` online until Gemini mobile verification is recorded against the new gateway. Retiring it is a separate release action, not an automatic side effect of deploying this repository.

## Protocol compatibility

- Current production E2E verifies the 2025-06-18 MCP protocol flow, OAuth PKCE, DCR registration compatibility, tool discovery, and authenticated calls.
- The server has CIMD enabled in its OAuth provider configuration; provider-specific CIMD onboarding still needs end-to-end verification.
- MCP 2026-07-28 prefers CIMD and retains DCR only as a backwards-compatibility fallback.
- MCP 2026-07-28 makes tool-change notifications opt-in through `subscriptions/listen`. A server should only declare `tools.listChanged` and send `notifications/tools/list_changed` when it implements that subscription behavior.
- Existing connector registrations remain pointed at the same stable HTTPS endpoint. A backward-compatible Worker deployment does not require deleting and re-adding a connector.

## Security model

- HTTPS only; OAuth 2.1 authorization code flow with PKCE.
- Separate OAuth client registrations and grants per AI provider.
- Server-issued owner identity; never accept owner identity from tool input.
- Least-privilege `mcp:read` and `mcp:write` scopes.
- Browser-bound, one-time consent handling with signed scope selection.
- No shared long-lived bearer secret in provider configuration.
- No credentials in source, URLs, prompts, tool output, or logs.
- Revocation and provider disconnect remain scoped to the relevant OAuth client/grant.

## Protocol references

- [MCP Authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
- [MCP Client Registration](https://modelcontextprotocol.org/specification/2026-07-28/basic/authorization/client-registration)
- [MCP Tools and list-change notifications](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)

## Acceptance checklist

- [ ] OAuth authorization works with each provider's actual remote MCP client.
- [ ] Callback redirect is accepted only through the OAuth provider's validated registered redirect URI.
- [ ] PKCE and token exchange succeed.
- [ ] Read-only grants cannot invoke write-scoped tools.
- [ ] MCP initialize and tools/list work on each provider.
- [ ] At least one representative read tool succeeds on each provider.
- [ ] Gemini mobile can use the new connection before the legacy Gemini endpoint is retired.
- [ ] Existing clients continue using the stable endpoint after a backward-compatible deployment.
- [ ] Tool-schema cache refresh behavior is documented per provider.

## Known limitations

This repository provides one shared MCP gateway and a single-owner identity model. It does not itself create native Marketplace listings, install clients, or guarantee every provider's mobile UI exposes custom remote MCP setup. Cross-provider collaboration, live remote-agent dispatch, and POSTLAIN Office execution remain separate capabilities.