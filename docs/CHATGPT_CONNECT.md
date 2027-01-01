# Connect POSTLAIN Plugin to ChatGPT

POSTLAIN Plugin is a shared remote MCP gateway. For the full provider matrix and migration policy, see [Universal AI Connector](UNIVERSAL_AI_CONNECTOR.md).

1. Open ChatGPT on the web and open the custom MCP app/plugin setup.
2. Add `https://postlain-plugin.postlain-music.workers.dev/mcp` as the remote MCP endpoint.
3. Select OAuth and complete the POSTLAIN consent screen.
4. Review the requested scopes, discover the tools, and test `postlain_capabilities`.

ChatGPT custom MCP setup is initiated on the web. Existing connections use the stable endpoint and do not need to be deleted for backward-compatible server updates. A client that caches changed tool schemas may still require its own refresh action.

## Verification

Record tool discovery, schemas, representative tool calls, scope enforcement, errors, and client refresh behavior. A successful tool scan does not prove every tool or edge case works.