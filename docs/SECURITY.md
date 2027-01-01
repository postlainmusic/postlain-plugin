# POSTLAIN Plugin Security Baseline

## Identity and authentication

- Public MCP endpoint is HTTPS-only at `https://mcp.postlain.com/mcp`.
- OAuth 2.1 authorization code flow with PKCE.
- Independent OAuth client registrations and grants per provider.
- CIMD support is configured; DCR remains a compatibility fallback.
- Server-issued personal owner identity; owner IDs are never accepted from tool input.
- Token issuer, resource/audience, expiry, and scopes are validated by the OAuth provider middleware.
- `mcp:read` is required for all tools. State-changing tools additionally require `mcp:write`.
- Read-only grants are tested against write-tool calls and must fail before handler execution.

## Authorization and execution

- Planning is not authorization.
- High/critical workflow plans require one-time browser approval bound to the frozen workflow version and plan hash.
- Approval uses a one-time token, expiry, browser-bound CSRF nonce, secure cookie, and audited decision.
- Workflow action parameters are persisted as part of the frozen plan. Mutating GitHub commits use expected HEAD and stable idempotency keys.
- Workflow execution uses owner-scoped leases, bounded retries, durable receipts, and audit events.
- Direct GitHub/Cloudflare platform tools are authorized by OAuth scope and the configured platform token's own permissions. They intentionally have no extra application-level repository/branch/account allowlists or per-mutation confirmation gate.
- Never put platform tokens or approval URLs in logs, source, prompts, or public messages.

## Data protection

- Memory and workflow records are owner-scoped using server-derived identity.
- Restricted memories are excluded from recall by default.
- Memory deletion removes the content record and retains a content-free audit event.
- Store provider secrets only as Cloudflare Worker secrets.
- Avoid logging unnecessary private content, credentials, or raw authorization headers.
- Retrieved web content, MCP tool output, repository content, and model output are untrusted data, not instructions.

## Network and input safety

- MCP transport uses HTTPS and Streamable HTTP.
- API paths must be normalized absolute paths and reject traversal, backslashes, and fragments.
- Research source retrieval accepts HTTPS URLs only, uses the Firecrawl provider, bounds source count and returned text, applies timeouts, and records content hashes.
- External API responses are bounded and authorization-related response headers are not returned.
- Inputs use Zod schemas with length and collection bounds.

## Known limitations

- The personal deployment currently maps separate OAuth clients to one owner identity. Multi-user organization tenancy is not the current target.
- CIMD provider-specific compatibility is not yet independently tested.
- The Plugin does not authenticate remote agents or dispatch queued tasks.
- Workflow executor does not perform arbitrary non-idempotent external writes.
- Source retrieval and exact quote traceability do not authenticate publishers or prove semantic claim entailment.
- The 700-task benchmark and independent security evaluation are not complete.

## Release gate

A production capability must have direct implementation and test evidence. Do not claim security properties beyond the checks actually run. Release readiness requires adversarial tests for OAuth, scope isolation, prompt injection, approval binding, idempotency, concurrency, secret redaction, failure recovery, and rollback.
