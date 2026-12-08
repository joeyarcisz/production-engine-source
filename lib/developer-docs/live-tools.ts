/**
 * The MCP tool list as the server builds it for a connection holding every
 * scope, reduced to what the reference page shows: name, title, description,
 * input schema and whether the tool writes. Building the list reads nothing:
 * the principal is a placeholder, and no tool runs.
 */
import { buildMcpTools } from "@/lib/mcp/tools";
import type { JsonSchema } from "@/lib/mcp/protocol";

export type LiveToolMetadata = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  writes: boolean;
};

export const LIVE_TOOL_METADATA: ReadonlyMap<string, LiveToolMetadata> = new Map(
  buildMcpTools({
    tokenId: "docs",
    tenantId: "docs",
    tenantName: "Example Studio",
    userId: "docs",
    email: "producer@example.com",
    role: "OWNER",
    access: "read estimate",
  }).map(({ name, title, description, inputSchema, writes }) => [
    name,
    { name, title, description, inputSchema, writes: Boolean(writes) },
  ]),
);
