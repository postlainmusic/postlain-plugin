import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "postlain-plugin",
    entrypoint,
    compatibilityDate: "2026-12-30",
    compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
    observability: {
      enabled: true,
      logs: { enabled: true, invocationLogs: true },
      traces: { enabled: true }
    },
    env: {
      MCP_RESOURCE: bindings.text("https://postlain-plugin.postlain-music.workers.dev/mcp"),
      CF_ACCOUNT_ID: bindings.text("5da953b3d1c0e1c733cf2285f8e7ab39"),
      GITHUB_OWNER: bindings.text("postlainmusic"),
      ALLOWED_REPOS: bindings.text("postlain-plugin,postlain_official_website,postlain-finance,postlain-office,postlain-mcp"),
      ALLOW_DESTRUCTIVE: bindings.text("false"),
      OAUTH_KV: bindings.kv({ id: "3304c2597c0040c2964e49cd0ae79e17" }),
      MEMORY_DB: bindings.d1({ id: "8f9ed415-ed60-402e-9331-53d241577c7e", name: "postlain-plugin" }),
    }
  }
});
