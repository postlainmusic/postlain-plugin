import test from "node:test";
import assert from "node:assert/strict";
import { resolveMemoryOwnerId } from "../../src/auth/memory-identity";

test("memory identity uses the verified OAuth owner props", () => {
  assert.equal(resolveMemoryOwnerId({ userId: "postlain-owner", role: "owner" }), "postlain-owner");
});

test("memory identity rejects missing or non-owner auth props", () => {
  assert.equal(resolveMemoryOwnerId(undefined), undefined);
  assert.equal(resolveMemoryOwnerId({ userId: "postlain-owner", role: "member" }), undefined);
  assert.equal(resolveMemoryOwnerId({ userId: 42, role: "owner" }), undefined);
  assert.equal(resolveMemoryOwnerId({ userId: " ", role: "owner" }), undefined);
});
