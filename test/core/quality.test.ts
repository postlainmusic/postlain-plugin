import test from "node:test";
import assert from "node:assert/strict";
import { DESIGN_DIMENSIONS, reviewQuality, type QualityFinding } from "../../src/core/quality";

const completeFindings: QualityFinding[] = DESIGN_DIMENSIONS.map((dimension) => ({
  dimension,
  status: "pass",
  finding: `${dimension} meets the agreed brief`,
  evidenceReference: `review://${dimension}`,
  severity: "low"
}));

test("accepts a complete review record with traceable evidence", () => {
  const result = reviewQuality({ deliverable: "Product interface", findings: completeFindings });
  assert.equal(result.decision, "release_candidate");
  assert.equal(result.missingDimensions.length, 0);
  assert.equal(result.blockers.length, 0);
});

test("blocks a failed critical design dimension", () => {
  const findings = completeFindings.map((item) =>
    item.dimension === "accessibility"
      ? { ...item, status: "fail" as const, severity: "critical" as const, finding: "Keyboard navigation is broken" }
      : item
  );
  const result = reviewQuality({ deliverable: "Product interface", findings });
  assert.equal(result.decision, "revision_required");
  assert.equal(result.blockers.length, 1);
});

test("does not accept a pass without evidence", () => {
  const findings = completeFindings.map((item) =>
    item.dimension === "visual_system" ? { ...item, evidenceReference: undefined } : item
  );
  const result = reviewQuality({ deliverable: "Product interface", findings });
  assert.equal(result.decision, "insufficient_evidence");
  assert.ok(result.warnings.some((item) => item.dimension === "visual_system"));
});
