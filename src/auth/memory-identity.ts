export type MemoryAuthProps = {
  userId?: unknown;
  role?: unknown;
};

/**
 * The personal deployment has one fixed owner identity issued by the OAuth
 * authorization flow. Never accept an owner id from MCP tool input.
 */
export function resolveMemoryOwnerId(props: MemoryAuthProps | undefined): string | undefined {
  if (!props || props.role !== "owner" || typeof props.userId !== "string") return undefined;
  const userId = props.userId.trim();
  return userId.length > 0 ? userId : undefined;
}
