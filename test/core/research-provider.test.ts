import test from "node:test";
import assert from "node:assert/strict";
import { searchResearch } from "../../src/core/research-provider";

test("searchResearch rejects blank and oversized queries before network access", async () => {
  await assert.rejects(() => searchResearch("  "), /1 to 300 characters/);
  await assert.rejects(() => searchResearch("x".repeat(301)), /1 to 300 characters/);
});

test("searchResearch rejects duplicate or empty provider selections", async () => {
  await assert.rejects(() => searchResearch("cloudflare", []), /one or two/);
  await assert.rejects(() => searchResearch("cloudflare", ["crossref", "crossref"]), /distinct/);
});
