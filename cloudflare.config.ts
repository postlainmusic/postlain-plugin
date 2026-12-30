import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "postlain-plugin",
    entrypoint,
    compatibilityDate: "2026-12-31",
    compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
    observability: {
      enabled: true,
      logs: { enabled: true, invocationLogs: true },
      traces: { enabled: true }
    },
    env: {
      MCP_RESOURCE: bindings.text("https://postlain-plugin.postlain-music.workers.dev/mcp"),
      OWNER_ACCESS_CODE: bindings.secret(),
      OAUTH_KV: bindings.kv({ id: "3304c2597c0040c2964e49cd0ae79e17" }),
      PLUGIN_DB: bindings.d1({ name: "postlain-plugin" }),
    }
  }
});
