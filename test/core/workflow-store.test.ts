import test from "node:test";
import assert from "node:assert/strict";
import {
  isAllowedWorkflowTransition,
  workflowStageForStatus,
  workflowActionRiskLevel
} from "../../src/core/workflow-store";

test("low-risk workflow transitions follow the persisted state machine", () => {
  assert.equal(isAllowedWorkflowTransition("draft", "approved", "low"), true);
  assert.equal(isAllowedWorkflowTransition("approved", "executing", "low"), true);
  assert.equal(isAllowedWorkflowTransition("executing", "verifying", "low"), true);
  assert.equal(isAllowedWorkflowTransition("verifying", "completed", "low"), true);
  assert.equal(isAllowedWorkflowTransition("completed", "cancelled", "low"), false);
});

test("high-risk workflows fail closed in awaiting_approval without an approval UI", () => {
  assert.equal(isAllowedWorkflowTransition("awaiting_approval", "approved", "high"), false);
  assert.equal(isAllowedWorkflowTransition("awaiting_approval", "approved", "critical"), false);
  assert.equal(isAllowedWorkflowTransition("awaiting_approval", "cancelled", "critical"), true);
});

test("workflow status maps to an explicit lifecycle stage", () => {
  assert.equal(workflowStageForStatus("draft"), "input");
  assert.equal(workflowStageForStatus("awaiting_approval"), "human_approval");
  assert.equal(workflowStageForStatus("executing"), "execution");
  assert.equal(workflowStageForStatus("verifying"), "verification");
  assert.equal(workflowStageForStatus("completed"), "completion");
  assert.equal(workflowStageForStatus("blocked"), "recover");
  assert.equal(workflowStageForStatus("cancelled"), "cancelled");
});

test("workflow action risk levels require matching workflow risk", async () => {
  const { workflowActionRiskLevel } = await import("../../src/core/workflow-store");
  assert.equal(workflowActionRiskLevel({
    type: "agent.register", criterion: "Agent registered", name: "Agent", role: "test", capabilities: []
  }), "low");
  assert.equal(workflowActionRiskLevel({
    type: "task.enqueue", criterion: "Task queued", title: "Task", description: "Description", role: "test", dependencies: []
  }), "medium");
  assert.equal(workflowActionRiskLevel({
    type: "agent.set_status", criterion: "Agent disabled", agentId: "agent-1", status: "disabled"
  }), "high");
  assert.equal(workflowActionRiskLevel({
    type: "task.cancel", criterion: "Task cancelled", taskId: "task-1"
  }), "high");
});

test("executable workflows cannot complete before every action has a matching durable receipt", async () => {
  const { getWorkflowCompletionBlockers } = await import("../../src/core/workflow-store");
  const action = {
    id: "action-1", ordinal: 0, criterion: "Agent disabled",
    input: { type: "agent.set_status" as const, criterion: "Agent disabled", agentId: "agent-1", status: "disabled" as const },
    status: "queued" as const, attemptCount: 0, result: null, leaseExpiresAt: null,
    createdAt: 1, updatedAt: 1
  };
  const criterionEvidence = {
    id: "evidence-1", workflowId: "workflow-1", criterion: "Agent disabled",
    summary: "Caller supplied a statement, not an execution receipt.",
    sourceReference: "https://example.com", method: "manual_inspection" as const,
    independent: false, submittedBy: "owner", createdAt: 2
  };
  const blocked = getWorkflowCompletionBlockers({
    acceptanceCriteria: ["Agent disabled"], actions: [action], evidence: [criterionEvidence]
  });
  assert.ok(blocked.some((item) => item.includes("has not succeeded")));
  assert.ok(blocked.some((item) => item.includes("matching Plugin execution receipt")));

  const succeeded = { ...action, status: "succeeded" as const, result: { agent: { status: "disabled" } } };
  const receipt = {
    ...criterionEvidence, id: "receipt-1",
    sourceReference: "workflow-action://action-1",
    method: "plugin_action_receipt" as const
  };
  assert.deepEqual(getWorkflowCompletionBlockers({
    acceptanceCriteria: ["Agent disabled"], actions: [succeeded], evidence: [receipt]
  }), []);
});

test("non-executable workflows still require evidence for every acceptance criterion", async () => {
  const { getWorkflowCompletionBlockers } = await import("../../src/core/workflow-store");
  assert.deepEqual(getWorkflowCompletionBlockers({
    acceptanceCriteria: ["Research complete", "Review complete"],
    actions: [],
    evidence: [{
      id: "evidence-1", workflowId: "workflow-1", criterion: "Research complete",
      summary: "Reviewed", sourceReference: "https://example.com",
      method: "manual_inspection", independent: false, submittedBy: "owner", createdAt: 1
    }]
  }), ["Missing evidence for: Review complete"]);
});


test("external workflow actions classify read-only platform calls as low risk and GitHub commits as high risk", () => {
  assert.equal(workflowActionRiskLevel({
    type: "github.api", criterion: "Read repository", method: "GET", path: "/repos/postlainmusic/postlain-plugin"
  }), "low");
  assert.equal(workflowActionRiskLevel({
    type: "cloudflare.api", criterion: "Read worker", method: "GET", path: "/accounts/example/workers/scripts"
  }), "low");
  assert.equal(workflowActionRiskLevel({
    type: "github.repo_commit", criterion: "Commit change", repo: "postlain-plugin", branch: "main",
    message: "Update", expectedHeadSha: "a".repeat(40), idempotencyKey: "commit-key-0001", files: [{ path: "README.md", content: "update" }]
  }), "high");
});
