export const POSTLAIN_APP_METADATA = Object.freeze({
  id: "postlain-plugin",
  name: "POSTLAIN",
  title: "POSTLAIN",
  description:
    "Kết nối ChatGPT với POSTLAIN để sử dụng bộ công cụ nghiên cứu, bộ nhớ cá nhân, lập kế hoạch, kiểm chứng và điều phối quy trình làm việc.",
  developer: "POSTLAIN",
  websiteUrl: "https://postlain.com",
  mcpEndpoint: "https://mcp.postlain.com/mcp",
  serverVersion: "0.1.0",
  releaseChannel: "production"
});

export function getPublicAppMetadata() {
  return {
    id: POSTLAIN_APP_METADATA.id,
    name: POSTLAIN_APP_METADATA.name,
    title: POSTLAIN_APP_METADATA.title,
    description: POSTLAIN_APP_METADATA.description,
    developer: POSTLAIN_APP_METADATA.developer,
    websiteUrl: POSTLAIN_APP_METADATA.websiteUrl,
    mcpEndpoint: POSTLAIN_APP_METADATA.mcpEndpoint,
    serverVersion: POSTLAIN_APP_METADATA.serverVersion,
    releaseChannel: POSTLAIN_APP_METADATA.releaseChannel,
    branding: {
      icon: null,
      iconStatus: "pending-verified-brand-asset"
    },
    compatibility: {
      metadataSource: "POSTLAIN Plugin deployment",
      toolRefresh: "ChatGPT may require Refresh after tool/schema changes",
      appCardMetadata: "Managed by ChatGPT; not remotely mutable through MCP"
    }
  };
}
