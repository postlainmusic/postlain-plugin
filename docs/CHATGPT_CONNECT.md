# Connect POSTLAIN Plugin to ChatGPT

## Prerequisites

- Configure the Worker secret `OWNER_ACCESS_CODE` with at least 32 random bytes encoded as base64url. Do not commit it or send it in chat.
- No Google OAuth client, Google callback URL, or POSTLAIN ID database is needed.

- A deployed public HTTPS MCP endpoint.
- The endpoint responds to health checks.
- The MCP endpoint supports Streamable HTTP at `/mcp`.
- MCP Inspector can initialize the server, list tools, and call each tool.
- Authentication mode matches the server's actual security model.

## Add a custom MCP server

1. Open ChatGPT on the web.
2. Open Plugins and choose the option to add a custom MCP server.
3. Enter the name **POSTLAIN Plugin** and a short description.
4. Enter the public HTTPS endpoint, including `/mcp`.
5. Select the server's OAuth 2.1 flow. During authorization, enter the private owner access code in the POSTLAIN page.
6. Review the risk warning and create it as a plugin.
7. Inspect the discovered tools and install the plugin.
8. Start a new conversation, select POSTLAIN Plugin with `@`, and test direct and indirect requests.

## Initial test prompts

- "Use POSTLAIN Plugin to show its implemented capabilities and limitations."
- "Review this task with POSTLAIN Harness: objective ..., scope ..., exclusions ..., acceptance criteria ..., risk level ..."
- "Create a seven-stage workflow plan for ..."\n- "Review this evidence against these acceptance criteria and flag missing or weak evidence."\n- "Apply the POSTLAIN design quality gate to this review record and identify release blockers."

## Verification

Record:
- whether the plugin is discovered;
- tool names and schemas returned by the server;
- tool selection for direct and indirect prompts;
- arguments passed by ChatGPT;
- result correctness and readability;
- errors and retry behavior.

A successful tool scan does not prove that every tool works. Test every tool and important edge case.

## Current limitation

The repository is not deployed. Do not attempt to connect it until a real HTTPS endpoint is available, the owner secret is configured, and MCP Inspector checks pass.
