/**
 * The JSON-RPC side of Production Engine's MCP server, with no database: what
 * a client sees for initialize, tools/list, tools/call, notifications and
 * every failure shape. Protocol errors are JSON-RPC errors; a tool that ran
 * and could not do the thing is a result with isError, so the model reads it.
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleMcpMessage,
  JSONRPC,
  McpParamsError,
  McpToolError,
  MCP_PROTOCOL_VERSIONS,
  MAX_RESULT_CHARS,
  RESULT_TOO_LARGE,
  type McpToolDefinition,
} from "../../lib/mcp/protocol";

const crashes: string[] = [];
const tools: McpToolDefinition[] = [
  {
    name: "echo",
    title: "Echo",
    description: "Returns its input.",
    inputSchema: { type: "object", properties: { word: { type: "string" } } },
    run: async (args) => ({ said: args.word }),
  },
  {
    name: "missing",
    title: "Missing",
    description: "Always not found.",
    inputSchema: { type: "object", properties: {} },
    run: async () => {
      throw new McpToolError("No project with id p1 in this workspace.");
    },
  },
  {
    name: "picky",
    title: "Picky",
    description: "Rejects its arguments.",
    inputSchema: { type: "object", properties: {} },
    run: async () => {
      throw new McpParamsError("limit must be a whole number from 1 to 100.");
    },
  },
  {
    name: "huge",
    title: "Huge",
    description: "Returns more than one reply may carry.",
    inputSchema: { type: "object", properties: {} },
    run: async () => ({ blob: "x".repeat(MAX_RESULT_CHARS + 1) }),
  },
  {
    name: "boom",
    title: "Boom",
    description: "Crashes.",
    inputSchema: { type: "object", properties: {} },
    run: async () => {
      throw new Error("database password is hunter2");
    },
  },
];
const options = { tools, instructions: "Read-only.", onToolCrash: (tool: string) => crashes.push(tool) };
const call = (message: unknown) => handleMcpMessage(message, options);

test("initialize echoes a supported protocol version and falls back to the newest", async () => {
  const known = await call({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } });
  assert.deepEqual((known as { result: { protocolVersion: string } }).result.protocolVersion, "2025-03-26");
  const unknown = (await call({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } })) as {
    result: Record<string, unknown>;
  };
  assert.equal(unknown.result.protocolVersion, MCP_PROTOCOL_VERSIONS[0]);
  assert.deepEqual(unknown.result.capabilities, { tools: { listChanged: false } });
  assert.equal(unknown.result.instructions, "Read-only.");
});

test("a notification gets no response", async () => {
  assert.equal(await call({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
});

test("tools/list names every tool as read-only and never exposes run()", async () => {
  const res = (await call({ jsonrpc: "2.0", id: 3, method: "tools/list" })) as {
    result: { tools: Record<string, unknown>[] };
  };
  assert.deepEqual(res.result.tools.map((tool) => tool.name), ["echo", "missing", "picky", "huge", "boom"]);
  for (const tool of res.result.tools) {
    assert.equal("run" in tool, false);
    assert.deepEqual(tool.annotations, { title: tool.title, readOnlyHint: true, destructiveHint: false, openWorldHint: false });
  }
});

test("tools/call returns text and structured content", async () => {
  const res = (await call({
    jsonrpc: "2.0",
    id: "a",
    method: "tools/call",
    params: { name: "echo", arguments: { word: "slate" } },
  })) as { id: string; result: { content: { text: string }[]; structuredContent: unknown; isError: boolean } };
  assert.equal(res.id, "a");
  assert.equal(res.result.isError, false);
  assert.deepEqual(res.result.structuredContent, { said: "slate" });
  assert.deepEqual(JSON.parse(res.result.content[0]!.text), { said: "slate" });
});

test("an oversized answer is refused with a readable message, not shipped", async () => {
  const res = (await call({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "huge" } })) as {
    result: { content: { text: string }[]; isError: boolean; structuredContent?: unknown };
  };
  assert.equal(res.result.isError, true);
  assert.equal(res.result.content[0]!.text, RESULT_TOO_LARGE);
  assert.equal(res.result.structuredContent, undefined);
});

test("a tool's own failure is a readable result, not a protocol error", async () => {
  const res = (await call({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "missing" } })) as {
    result: { content: { text: string }[]; isError: boolean };
  };
  assert.equal(res.result.isError, true);
  assert.equal(res.result.content[0]!.text, "No project with id p1 in this workspace.");
});

test("bad arguments and unknown tools are invalid params", async () => {
  const picky = (await call({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "picky" } })) as {
    error: { code: number; message: string };
  };
  assert.equal(picky.error.code, JSONRPC.INVALID_PARAMS);
  const nope = (await call({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "nope" } })) as {
    error: { code: number };
  };
  assert.equal(nope.error.code, JSONRPC.INVALID_PARAMS);
});

test("a crash never leaks its message to the client", async () => {
  const res = (await call({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "boom" } })) as {
    result: { content: { text: string }[]; isError: boolean };
  };
  assert.equal(res.result.isError, true);
  assert.ok(!res.result.content[0]!.text.includes("hunter2"));
  assert.deepEqual(crashes, ["boom"]);
});

test("malformed and batched messages are invalid requests; unknown methods are not found", async () => {
  for (const bad of [{ id: 1, method: "ping" }, "ping", null, { jsonrpc: "2.0", id: 1 }]) {
    const res = (await call(bad)) as { error: { code: number } };
    assert.equal(res.error.code, JSONRPC.INVALID_REQUEST, JSON.stringify(bad));
  }
  const batch = (await call([{ jsonrpc: "2.0", id: 1, method: "ping" }])) as { error: { code: number } };
  assert.equal(batch.error.code, JSONRPC.INVALID_REQUEST);
  const missing = (await call({ jsonrpc: "2.0", id: 8, method: "resources/list" })) as { error: { code: number } };
  assert.equal(missing.error.code, JSONRPC.METHOD_NOT_FOUND);
  assert.deepEqual(await call({ jsonrpc: "2.0", id: 9, method: "ping" }), { jsonrpc: "2.0", id: 9, result: {} });
});
