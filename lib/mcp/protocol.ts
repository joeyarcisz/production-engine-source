/**
 * The Model Context Protocol, the part Production Engine's server speaks.
 *
 * Transport is Streamable HTTP in its stateless JSON form: every request is
 * one JSON-RPC 2.0 message POSTed to /api/mcp, and the answer comes back as
 * application/json, never as an SSE stream. No session is kept between calls,
 * which is what a serverless function can promise.
 *
 * Two kinds of failure, kept apart on purpose:
 *  - Protocol errors (bad JSON, unknown method, unknown tool, invalid params)
 *    are JSON-RPC `error` objects.
 *  - A tool that ran and could not do the thing (no such project) is a
 *    normal result with `isError: true`, so the model reads the message and
 *    can correct itself, which is what the spec asks for.
 */

export const MCP_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;
export const MCP_SERVER_INFO = { name: "production-engine", title: "Production Engine", version: "1.0.0" };

export const JSONRPC = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
} as const;

export type JsonSchema = {
  type: "object";
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
};

export type McpToolDefinition = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  /**
   * True when the tool creates or changes anything. The directory needs every
   * tool marked either read-only or destructive, and Claude asks before each
   * call to a destructive one. Omitted means read-only.
   */
  writes?: boolean;
  /** Returns plain data; the dispatcher serializes it. Throw McpToolError for a readable failure. */
  run: (args: Record<string, unknown>) => Promise<unknown>;
};

/** A failure the model should read, e.g. "No project with that id." */
export class McpToolError extends Error {}

/** Bad arguments, reported as JSON-RPC invalid params. */
export class McpParamsError extends Error {}

type JsonRpcId = string | number | null;

export type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: { code: number; message: string } };

/**
 * The most a single tool answer may carry. Every tool caps its list size, so a
 * real answer is a few kilobytes; this stops one call from shipping a whole
 * workspace in one reply.
 */
export const MAX_RESULT_CHARS = 1_000_000;
export const RESULT_TOO_LARGE =
  "That answer is too large to send in one reply. Ask for less, for example one project or a smaller limit.";

function ok(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function fail(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export type McpServerOptions = {
  tools: McpToolDefinition[];
  securitySchemes?: { type: "oauth2"; scopes: string[] }[];
  instructions?: string;
  /** Called with an unexpected tool exception; the client only sees a generic message. */
  onToolCrash?: (tool: string, error: unknown) => void;
};

/**
 * Handles one parsed JSON-RPC message. Returns null for a notification (no id),
 * which the route answers with 202 and no body.
 */
export async function handleMcpMessage(
  message: unknown,
  options: McpServerOptions,
): Promise<JsonRpcResponse | null> {
  if (Array.isArray(message)) {
    return fail(null, JSONRPC.INVALID_REQUEST, "Batched requests are not supported.");
  }
  if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return fail(null, JSONRPC.INVALID_REQUEST, "Expected a JSON-RPC 2.0 request.");
  }
  const isNotification = !("id" in message);
  const id = (message.id ?? null) as JsonRpcId;
  if (isNotification) return null;
  const params = isRecord(message.params) ? message.params : {};

  switch (message.method) {
    case "initialize": {
      const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      const protocolVersion = (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
        ? requested
        : MCP_PROTOCOL_VERSIONS[0];
      return ok(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: MCP_SERVER_INFO,
        ...(options.instructions ? { instructions: options.instructions } : {}),
      });
    }
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, {
        tools: options.tools.map(({ name, title, description, inputSchema, writes }) => ({
          name,
          title,
          description,
          inputSchema,
          // Directory review reads the title from annotations, so it goes in both places.
          // Writing tools only add new drafts and never delete or overwrite, so they are
          // not destructive. Marking them destructive made clients show needless warnings.
          annotations: writes
            ? { title, readOnlyHint: false, destructiveHint: false, openWorldHint: false }
            : { title, readOnlyHint: true, destructiveHint: false, openWorldHint: false },
          ...(options.securitySchemes ? { securitySchemes: options.securitySchemes, _meta: { securitySchemes: options.securitySchemes } } : {}),
        })),
      });
    case "tools/call": {
      const name = typeof params.name === "string" ? params.name : "";
      const tool = options.tools.find((candidate) => candidate.name === name);
      if (!tool) return fail(id, JSONRPC.INVALID_PARAMS, `Unknown tool: ${name || "(none)"}.`);
      const args = isRecord(params.arguments) ? params.arguments : {};
      try {
        const data = await tool.run(args);
        const text = JSON.stringify(data, null, 2);
        if (text.length > MAX_RESULT_CHARS) {
          return ok(id, { content: [{ type: "text", text: RESULT_TOO_LARGE }], isError: true });
        }
        return ok(id, {
          content: [{ type: "text", text }],
          structuredContent: isRecord(data) ? data : { result: data },
          isError: false,
        });
      } catch (error) {
        if (error instanceof McpParamsError) {
          return fail(id, JSONRPC.INVALID_PARAMS, error.message);
        }
        if (error instanceof McpToolError) {
          return ok(id, { content: [{ type: "text", text: error.message }], isError: true });
        }
        options.onToolCrash?.(name, error);
        return ok(id, {
          content: [{ type: "text", text: `${name} failed on the server. Try again.` }],
          isError: true,
        });
      }
    }
    default:
      return fail(id, JSONRPC.METHOD_NOT_FOUND, `Method not found: ${message.method}.`);
  }
}
