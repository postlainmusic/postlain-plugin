import { defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "postlain-plugin",
    compatibilityDate: "2026-12-31",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint
  }
});
