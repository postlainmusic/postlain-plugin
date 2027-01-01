# POSTLAIN Plugin Security Baseline

## Initial public surface

The first MCP version exposes only stateless, deterministic, read-only tools. It does not read private user data, write to external systems, or persist memory.

## Before private data or write tools

Implement and test:
- OAuth 2.1 authorization conforming to MCP authorization requirements, with independent OAuth client registrations and grants for each provider. Do not distribute a shared permanent owner bearer token.
- No Google OAuth or external identity database dependency in personal mode.
- Protected resource metadata and authorization server discovery.
- Client registration strategy compatible with multiple MCP providers: prefer CIMD when advertised; retain DCR as a compatibility fallback for older clients.
- Token signature, issuer, audience/resource, expiry, and scope verification on every request.
- Per-tool security scheme declarations.
- User identity mapping, session revocation, and token rotation.
- Server-side policy checks and audit records.
- Human approval bound to exact action parameters.
- Idempotency, replay protection, quotas, and abuse controls.

Do not use a fixed bearer token as a substitute for user OAuth on a public plugin distribution path.

## Data rules

- Never expose user memory without authentication and scope authorization.
- Never treat retrieved documents or tool output as trusted instructions.
- Minimize stored provider payloads.
- Keep secrets in Cloudflare secrets or an approved secret manager.
- Redact secrets and personal data from logs.
- Define retention and deletion behavior before enabling persistent memory.

## MCP transport

- Public deployment must use HTTPS.
- Expose Streamable HTTP at `/mcp`.
- Restrict hostnames and origins for custom domains.
- Validate request sizes and schemas.
- Return safe, non-sensitive errors.

## Release gate

No private memory, write action, or production integration may be enabled until its identity, authorization, approval, audit, and recovery requirements are implemented and tested.
