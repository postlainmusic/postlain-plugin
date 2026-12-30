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
      GOOGLE_CLIENT_ID: bindings.text("269738854318-k494cvb9is13k0a6rnn0lg3r63usrcc6.apps.googleusercontent.com"),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      OAUTH_KV: bindings.kv(),
      PLUGIN_DB: bindings.d1({ name: "postlain-plugin" }),
      POSTLAIN_ID_DB: bindings.d1({ id: "2adcb94f-3fa7-4ffd-a641-4f30b808a192", name: "postlain-identity-production" })
    }
  }
});
