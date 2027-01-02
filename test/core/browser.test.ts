import assert from "node:assert/strict";
import test from "node:test";
import {
  auditPageMotion,
  clampHtml,
  clampTimeoutMs,
  extractPageDesign,
  inspectPageRuntime,
  normalizeCheckpoints,
  redactBrowserError,
  truncateText,
  validateBrowserUrl
} from "../../src/core/browser.ts";

test("validateBrowserUrl allows public https URLs", () => {
  const result = validateBrowserUrl("https://postlain.com/music?ref=audit");
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.url, "https://postlain.com/music?ref=audit");
  }
});

test("validateBrowserUrl blocks non-https, credentials, localhost, and private IPs", () => {
  const blocked = [
    "http://postlain.com",
    "file:///etc/passwd",
    "https://user:pass@postlain.com",
    "https://localhost/admin",
    "https://127.0.0.1:8787/",
    "https://169.254.169.254/latest/meta-data/",
    "https://10.0.0.1/",
    "https://172.16.0.5/",
    "https://192.168.1.1/",
    "https://[::1]/",
    "https://service.internal/"
  ];

  for (const url of blocked) {
    const result = validateBrowserUrl(url);
    assert.equal(result.ok, false, `Expected ${url} to be blocked`);
  }
});

test("normalizeCheckpoints clamps values and caps count at 4", () => {
  assert.deepEqual(normalizeCheckpoints("timeline"), [0, 600, 1500, 3000]);
  assert.deepEqual(normalizeCheckpoints("scroll"), [0, 33, 66, 100]);
  assert.deepEqual(normalizeCheckpoints("timeline", [-10, 500, 99999, 1000, 2000]), [0, 500, 1000, 8000]);
  assert.deepEqual(normalizeCheckpoints("scroll", [100, 0, 50]), [0, 50, 100]);
});

test("truncateText, clampHtml, clampTimeoutMs, and redactBrowserError enforce bounds", () => {
  assert.equal(truncateText("  a   b  c  ", 5), "a b c");
  assert.equal(truncateText("abcdefghij", 4), "abcd…");

  const small = clampHtml("<p>ok</p>", 20);
  assert.equal(small.truncated, false);
  const big = clampHtml("x".repeat(30), 10);
  assert.equal(big.truncated, true);
  assert.equal(big.html.length, 10);

  assert.equal(clampTimeoutMs(undefined, 20_000), 15_000);
  assert.equal(clampTimeoutMs(100, 20_000), 1_000);
  assert.equal(clampTimeoutMs(999_999, 20_000), 20_000);

  assert.equal(
    redactBrowserError(new Error("Authorization: Bearer secret_token_123 failed")),
    "Authorization: Bearer [REDACTED] failed"
  );
});

test("browser tools fail closed with unavailable status when MYBROWSER binding is absent", async () => {
  const runtime = await inspectPageRuntime({}, { url: "https://postlain.com" });
  assert.equal(runtime.ok, false);
  assert.equal(runtime.status, "unavailable");

  const motion = await auditPageMotion({}, { url: "https://postlain.com" });
  assert.equal(motion.ok, false);
  assert.equal(motion.status, "unavailable");

  const design = await extractPageDesign({}, { url: "https://postlain.com" });
  assert.equal(design.ok, false);
  assert.equal(design.status, "unavailable");
});

test("browser tools reject blocked URLs before attempting browser launch", async () => {
  const runtime = await inspectPageRuntime({ MYBROWSER: {} }, { url: "http://127.0.0.1:8787" });
  assert.equal(runtime.ok, false);
  assert.equal(runtime.status, "blocked");
});
