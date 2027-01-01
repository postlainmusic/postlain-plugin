type ApprovalDecision = "approved" | "rejected";
type ApprovalContextRow = {
  id: string;
  workflow_id: string;
  workflow_version: number;
  action_hash: string;
  requested_by: string;
  decision: "pending";
  expires_at: number;
  approval_token_hash: string;
  browser_nonce_hash: string | null;
  browser_nonce_expires_at: number | null;
  owner_id: string;
  workflow_status: string;
  current_version: number;
  objective: string;
  deliverable: string;
  risk_level: string;
  plan_json: string;
};

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character] ?? character);
}
function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((part) => part.toString(16).padStart(2, "0")).join("");
}
function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const item of header.split(";")) {
    const [key, ...rest] = item.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}
function htmlResponse(status: number, body: string, setCookie?: string): Response {
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store, max-age=0",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
  });
  if (setCookie) headers.set("set-cookie", setCookie);
  return new Response(body, { status, headers });
}
function approvalPage(record: ApprovalContextRow, nonce: string): string {
  const plan = JSON.parse(record.plan_json) as {
    input?: {
      objective?: string; deliverable?: string; constraints?: string[]; acceptanceCriteria?: string[];
      actions?: Array<Record<string, unknown>>;
    };
  };
  const input = plan.input ?? {};
  const list = (items: string[] | undefined) => (items ?? []).map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  const actionSummary = (action: Record<string, unknown>): string => {
    const type = String(action.type ?? "unknown");
    if (type === "agent.register") return `Register agent ${String(action.name ?? "")} (role: ${String(action.role ?? "")}; capabilities: ${Array.isArray(action.capabilities) ? action.capabilities.join(", ") : ""})`;
    if (type === "agent.set_status") return `Set agent ${String(action.agentId ?? "")} status to ${String(action.status ?? "")}`;
    if (type === "task.enqueue") return `Enqueue task ${String(action.title ?? "")} (role: ${String(action.role ?? "")}; assigned agent: ${String(action.assignedAgentId ?? "unassigned")})`;
    if (type === "task.cancel") return `Cancel task ${String(action.taskId ?? "")}`;
    return `Unknown action type: ${type}`;
  };
  const actions = (input.actions ?? []).map((action) => `<li>${escapeHtml(actionSummary(action))}</li>`).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>POSTLAIN workflow approval</title>
<style>
body{font:16px/1.55 system-ui,sans-serif;max-width:760px;margin:48px auto;padding:0 20px;color:#171717}
main{border:1px solid #ddd;border-radius:16px;padding:28px}
h1{font-size:25px;margin:0 0 8px}h2{font-size:17px;margin:24px 0 8px}
.meta{color:#555;font-size:14px}.warning{background:#fff7e6;border:1px solid #e8c980;border-radius:10px;padding:12px}
button{padding:12px 18px;border-radius:9px;border:1px solid #222;background:#171717;color:white;font:inherit;cursor:pointer}
button.reject{background:white;color:#171717;margin-left:8px}textarea{box-sizing:border-box;width:100%;min-height:76px;padding:10px;border:1px solid #bbb;border-radius:8px;font:inherit}
</style></head><body><main>
<h1>POSTLAIN workflow approval</h1>
<p class="meta">One-time owner approval link · Expires ${new Date(record.expires_at).toISOString()}</p>
<div class="warning"><strong>Review before approving.</strong> Anyone who possesses this private link can approve or reject this workflow. Do not share it.</div>
<h2>Objective</h2><p>${escapeHtml(input.objective ?? record.objective)}</p>
<h2>Deliverable</h2><p>${escapeHtml(input.deliverable ?? record.deliverable)}</p>
<h2>Requested actions</h2><ol>${actions || "<li>No executable actions specified.</li>"}</ol>
<p><strong>Risk:</strong> ${escapeHtml(record.risk_level)} · <strong>Workflow:</strong> ${escapeHtml(record.workflow_id)}</p>
<h2>Constraints</h2><ul>${list(input.constraints)}</ul>
<h2>Acceptance criteria</h2><ul>${list(input.acceptanceCriteria)}</ul>
<form method="post"><input type="hidden" name="csrf" value="${escapeHtml(nonce)}">
<label for="reason">Reason (optional)</label><p><textarea id="reason" name="reason" maxlength="2000" placeholder="Add a reason for this decision"></textarea></p>
<button type="submit" name="decision" value="approved">Approve workflow</button>
<button type="submit" name="decision" value="rejected" class="reject">Reject workflow</button>
</form></main></body></html>`;
}
function resultPage(title: string, message: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head><body style="font:16px/1.5 system-ui,sans-serif;max-width:680px;margin:48px auto;padding:0 20px"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></body></html>`;
}

export async function handleWorkflowApprovalRequest(request: Request, db: D1Database): Promise<Response> {
  const url = new URL(request.url);
  const token = url.pathname.split("/").filter(Boolean).at(-1) ?? "";
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) {
    return htmlResponse(404, resultPage("Approval link not found", "This approval link is invalid or unavailable."));
  }
  if (request.method !== "GET" && request.method !== "POST") {
    return htmlResponse(405, resultPage("Method not allowed", "Use the approval page in a browser."));
  }
  const now = Date.now();
  const tokenHash = await sha256(token);
  const record = await db.prepare(
    "SELECT a.id, a.workflow_id, a.workflow_version, a.action_hash, a.requested_by, a.decision, a.expires_at, a.approval_token_hash, a.browser_nonce_hash, a.browser_nonce_expires_at, w.owner_id, w.status AS workflow_status, w.version AS current_version, w.objective, w.deliverable, w.risk_level, v.plan_json FROM approvals a JOIN workflows w ON w.id = a.workflow_id JOIN workflow_versions v ON v.workflow_id = w.id AND v.version = a.workflow_version WHERE a.approval_token_hash = ? AND a.decision = 'pending' AND a.expires_at > ? AND w.status = 'awaiting_approval' AND w.version = a.workflow_version LIMIT 1"
  ).bind(tokenHash, now).first<ApprovalContextRow>();
  if (!record) {
    return htmlResponse(410, resultPage("Approval link expired or used", "This one-time approval link is no longer valid. Return to POSTLAIN to request a new link."));
  }
  if (await sha256(record.plan_json) !== record.action_hash) {
    return htmlResponse(409, resultPage("Workflow changed", "The workflow no longer matches the action submitted for approval."));
  }
  const cookieName = "postlain_approval_" + record.id.replace(/-/g, "");
  if (request.method === "GET") {
    const nonce = randomToken();
    const nonceHash = await sha256(nonce);
    const update = await db.prepare(
      "UPDATE approvals SET browser_nonce_hash = ?, browser_nonce_expires_at = ? WHERE id = ? AND approval_token_hash = ? AND decision = 'pending' AND expires_at > ?"
    ).bind(nonceHash, now + 600_000, record.id, tokenHash, now).run();
    if (Number(update.meta.changes ?? 0) === 0) {
      return htmlResponse(410, resultPage("Approval link expired or used", "This one-time approval link is no longer valid."));
    }
    return htmlResponse(
      200,
      approvalPage(record, nonce),
      `${cookieName}=${nonce}; HttpOnly; Secure; SameSite=Strict; Path=/workflow-approval; Max-Age=600`
    );
  }

  const form = await request.formData();
  const decision = String(form.get("decision") ?? "") as ApprovalDecision;
  const reason = String(form.get("reason") ?? "").trim().slice(0, 2000) ||
    (decision === "approved" ? "Approved via one-time owner link." : "Rejected via one-time owner link.");
  const nonce = String(form.get("csrf") ?? "");
  const cookieNonce = readCookie(request.headers.get("cookie"), cookieName);
  if ((decision !== "approved" && decision !== "rejected") || !nonce || nonce !== cookieNonce) {
    return htmlResponse(403, resultPage("Approval could not be verified", "The browser confirmation is missing or invalid."));
  }
  const nonceHash = await sha256(nonce);
  if (record.browser_nonce_hash !== nonceHash || (record.browser_nonce_expires_at ?? 0) <= now) {
    return htmlResponse(403, resultPage("Approval session expired", "Reload the private approval link and try again."));
  }
  const targetStatus = decision === "approved" ? "approved" : "blocked";
  const currentStage = decision === "approved" ? "execution" : "recover";
  const requestHash = await sha256(JSON.stringify({
    workflowId: record.workflow_id, version: record.workflow_version,
    decision, reason, actionHash: record.action_hash
  }));
  const eventKey = `workflow:approval:${record.workflow_id}:${record.workflow_version}:${decision}`;
  const results = await db.batch([
    db.prepare(
      "UPDATE workflows SET status = ?, current_stage = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND status = 'awaiting_approval' AND version = ? AND EXISTS (SELECT 1 FROM approvals WHERE id = ? AND decision = 'pending' AND approval_token_hash = ? AND browser_nonce_hash = ? AND browser_nonce_expires_at > ?)"
    ).bind(targetStatus, currentStage, now, record.workflow_id, record.owner_id, record.workflow_version, record.id, tokenHash, nonceHash, now),
    db.prepare(
      "UPDATE approvals SET decision = ?, approver_id = 'owner-link-holder', reason = ?, decided_at = ?, approval_token_hash = NULL, browser_nonce_hash = NULL, browser_nonce_expires_at = NULL WHERE id = ? AND decision = 'pending' AND approval_token_hash = ? AND browser_nonce_hash = ? AND browser_nonce_expires_at > ? AND EXISTS (SELECT 1 FROM workflows WHERE id = ? AND owner_id = ? AND status = ? AND version = ?)"
    ).bind(decision, reason, now, record.id, tokenHash, nonceHash, now, record.workflow_id, record.owner_id, targetStatus, record.workflow_version),
    db.prepare(
      "INSERT INTO workflow_events (id, workflow_id, version, from_status, to_status, actor_id, reason, evidence_reference, idempotency_key, request_hash, created_at) SELECT ?, ?, ?, 'awaiting_approval', ?, ?, ?, NULL, ?, ?, ? WHERE changes() > 0"
    ).bind(crypto.randomUUID(), record.workflow_id, record.workflow_version, targetStatus, record.owner_id, reason, eventKey, requestHash, now),
    db.prepare(
      "INSERT INTO audit_events (id, actor_id, action, resource_type, resource_id, input_hash, outcome, created_at) SELECT ?, ?, ?, 'workflow', ?, ?, 'success', ? WHERE changes() > 0"
    ).bind(crypto.randomUUID(), record.owner_id, decision === "approved" ? "workflow.approve" : "workflow.reject", record.workflow_id, requestHash, now)
  ]);
  const workflowChanged = Number(results[0]?.meta?.changes ?? 0) > 0;
  const approvalChanged = Number(results[1]?.meta?.changes ?? 0) > 0;
  const clearCookie = `${cookieName}=; HttpOnly; Secure; SameSite=Strict; Path=/workflow-approval; Max-Age=0`;
  if (!workflowChanged || !approvalChanged) {
    return htmlResponse(410, resultPage("Approval link expired or used", "The workflow state changed before this approval could be recorded."), clearCookie);
  }
  return htmlResponse(
    200,
    resultPage(decision === "approved" ? "Workflow approved" : "Workflow rejected", "Your decision has been recorded. You can close this page."),
    clearCookie
  );
}
