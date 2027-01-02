# POSTLAIN app metadata

`src/app-metadata.ts` is the single source of truth for the public POSTLAIN app identity exposed by the MCP server.

## Published surfaces

- `/.well-known/postlain-app.json`: public app metadata for release tooling and clients.
- `/assets/postlain-icon.png`: immutable PNG brand asset. Its URL includes the server version so each approved icon release gets a fresh cache key.
- MCP `initialize.serverInfo`: app name, title, description, server version, website, and icon reference.
- `postlain_capabilities`: product name, version, and release channel.

The icon is derived from the owner-provided POSTLAIN app screenshot supplied for this release. It is embedded in the Worker bundle so the asset and metadata deploy atomically. Replace the embedded source only with an owner-approved brand asset.

## Release behavior

A successful push to `main`deploys the metadata, icon, and MCP server identity together. No separate metadata service or manually maintained icon URL is required.

The MCP server cannot remotely rewrite ChatGPT's installed app-card fields. ChatGPT owns those presentation fields. For a custom MCP connection, use its supported **Refresh** action after changing server metadata or tool schemas. The refresh operation updates metadata discovered from the server where supported; it does not guarantee that every ChatGPT app-card field, especially the icon on every account tier, is mutable in place.

Do not recreate OAuth registrations or delete the existing app merely to publish a backend release. Only use ChatGPT's app-management controls when the platform requires a metadata refresh or when a field is not editable in place.
