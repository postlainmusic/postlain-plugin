import { env } from "cloudflare:workers";
import OAuthProvider, { type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { reviewHarness } from "./core/harness";
import { buildWorkflow } from "./core/workflow";
import { reviewEvidence } from "./core/evidence";
import { DESIGN_DIMENSIONS, reviewQuality } from "./core/quality";
import { OwnerAuthorizationHandler } from "./auth/owner";
import { D1MemoryStore } from "./core/memory-store";

type Env = {
  OAUTH_KV: KVNamespace;
  MEMORY_DB: D1Database;
  MCP_RESOURCE: string;
  OAUTH_PROVIDER?: OAuthHelpers;
};

const RiskLevel = z.enum(["low", "medium", "high", "critical"]);

function createServer() {
  const server = new McpServer({
    name: "postlain-plugin",
    version: "0.1.0"
  });

  server.registerTool(
    "postlain_capabilities",
    {
      title: "POSTLAIN Plugin Capabilities",
      description:
        "List the capabilities that are genuinely implemented in this POSTLAIN Plugin version, plus explicit limitations and planned systems. Use this before relying on a Plugin feature.",
      inputSchema: z.object({})
    },
    async (_input) => {
      const result = {
        product: "POSTLAIN Plugin",
        version: "0.1.0",
        status: "foundation",
        implemented: [
          "Deterministic Harness review for task readiness and required gates",
          "Structured workflow planning",
          "Evidence coverage and traceability review",
          "Design quality review gate against a fixed rubric",
          "Capability and limitation disclosure"
        ],
        not_implemented: [
          "Persistent memory and cross-session retrieval",
          "External research provider integration",
          "External tool execution",
          "Google account linking (intentionally not used in personal owner-only mode)",
          "Agent-to-agent orchestration",
          "Production operational automation beyond deployment"
        ],
        security_posture:
          "The current tools are stateless and read-only. They do not access private user data or execute external actions.",
        principle:
          "A plan or Harness review is not authorization to execute."
      };
      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
        structuredContent: result
      };
    }
  );

  server.registerTool(
    "postlain_harness_review",
    {
      title: "Review Work with POSTLAIN Harness",
      description:
        "Evaluate whether a proposed task has enough objective, scope, exclusions, acceptance criteria, risk handling, and approval gates to proceed. This is a deterministic readiness check, not permission to execute.",
      inputSchema: {
        objective: z.string().trim().min(1).max(4000),
        scope: z.array(z.string().trim().min(1).max(1000)).min(1).max(50),
        exclusions: z.array(z.string().trim().min(1).max(1000)).max(50).default([]),
        acceptanceCriteria: z.array(z.string().trim().min(1).max(1000)).max(50).default([]),
        riskLevel: RiskLevel.default("medium"),
        requestedActions: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
        rollbackPlan: z.string().max(4000).optional()
      }
    },
    async (input) => {
      const review = reviewHarness(input);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(review, null, 2) }],
        structuredContent: review
      };
    }
  );

  server.registerTool(
    "postlain_workflow_plan",
    {
      title: "Create a Governed Workflow Plan",
      description:
        "Create a structured seven-stage workflow from Input through Completion. Use it to organize work and identify approval and verification gates. It does not execute actions or create persistent tasks.",
      inputSchema: {
        objective: z.string().trim().min(1).max(4000),
        deliverable: z.string().trim().min(1).max(2000),
        constraints: z.array(z.string().trim().min(1).max(1000)).max(50).default([]),
        acceptanceCriteria: z.array(z.string().trim().min(1).max(1000)).max(50).default([]),
        riskLevel: RiskLevel.default("medium")
      }
    },
    async (input) => {
      const steps = buildWorkflow(input);
      const result = {
        objective: input.objective,
        deliverable: input.deliverable,
        constraints: input.constraints,
        acceptanceCriteria: input.acceptanceCriteria,
        riskLevel: input.riskLevel,
        steps,
        limitation:
          "This is a generated plan only. It does not create a task record, grant permissions, request approval, or execute external actions."
      };
      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
        structuredContent: result
      };
    }
  );

  server.registerTool(
    "postlain_evidence_review",
    {
      title: "Review Evidence Against Acceptance Criteria",
      description:
        "Check whether each acceptance criterion has traceable evidence metadata and whether high-risk criteria have independent evidence. This checks coverage only; it does not authenticate sources or prove claims true.",
      inputSchema: {
        acceptanceCriteria: z.array(z.string().trim().min(1).max(1000)).min(1).max(50),
        evidence: z.array(z.object({
          criterion: z.string().trim().min(1).max(1000),
          summary: z.string().trim().min(1).max(2000),
          source: z.string().trim().min(1).max(2000),
          method: z.enum(["automated_test", "manual_inspection", "external_confirmation", "other"]),
          independent: z.boolean().default(false)
        })).max(250).default([]),
        riskLevel: RiskLevel.default("medium")
      }
    },
    async (input) => {
      const review = reviewEvidence(input);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(review, null, 2) }],
        structuredContent: review
      };
    }
  );

  server.registerTool(
    "postlain_design_quality_review",
    {
      title: "Review Design Quality",
      description:
        "Apply the POSTLAIN design quality gate across objective fit, audience fit, hierarchy, visual system, interaction, accessibility, performance, originality, implementation readiness, and evidence. The tool validates the submitted review record; it does not inspect the original design artifact.",
      inputSchema: {
        deliverable: z.string().trim().min(1).max(2000),
        findings: z.array(z.object({
          dimension: z.enum(DESIGN_DIMENSIONS),
          status: z.enum(["pass", "partial", "fail", "unverified"]),
          finding: z.string().trim().min(1).max(2000),
          evidenceReference: z.string().trim().max(2000).optional(),
          severity: z.enum(["low", "medium", "high", "critical"]).default("medium")
        })).max(10)
      }
    },
    async (input) => {
      const review = reviewQuality({
        deliverable: input.deliverable,
        findings: input.findings.map((item) => ({
          dimension: item.dimension,
          status: item.status,
          finding: item.finding,
          evidenceReference: item.evidenceReference,
          severity: item.severity
        }))
      });
      return {
        content: [{ type: "text" as const, text: JSON.stringify(review, null, 2) }],
        structuredContent: review
      };
    }
  );

  return server;
}

const mcpHandler = createMcpHandler(createServer, {
  route: "/mcp",
  responseMode: "auto",
  legacy: "stateless"
});

export default new OAuthProvider<Env>({
  // OAuth Provider 1.x accepts protected routes as a route list.
  apiRoute: ["/mcp"],
  apiHandler: {
    fetch(request: Request, workerEnv: Env, ctx: ExecutionContext): Promise<Response> {
      return mcpHandler(request, workerEnv, ctx);
    }
  },
  defaultHandler: OwnerAuthorizationHandler,
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/oauth/token",
  clientRegistrationEndpoint: "/oauth/register",
  scopesSupported: ["mcp:read"],
  requiredScopes: ["mcp:read"],
  clientIdMetadataDocumentEnabled: true,
  resourceMetadata: {
    resource: (env as unknown as Env).MCP_RESOURCE,
    authorization_servers: [new URL((env as unknown as Env).MCP_RESOURCE).origin]
  }
});
