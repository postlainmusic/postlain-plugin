import test from "node:test";
import assert from "node:assert/strict";
import {
  isAllowedWorkflowTransition,
  workflowStageForStatus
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
