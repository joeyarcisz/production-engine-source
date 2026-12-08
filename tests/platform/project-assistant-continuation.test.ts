import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import * as ai from "ai";
import type { ToolSet } from "ai";
import type { LanguageModelV3CallOptions, LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import ts from "typescript";
import { z } from "zod";

import {
  convertStoredToUIMessage,
  hasPendingProposal,
} from "../../components/admin/assistant-chat/message-history";
import { extractAssistantSummary } from "../../components/admin/assistant-chat/proposal";

const root = process.cwd();
const runtimeRequire = createRequire(import.meta.url);
const usage = {
  inputTokens: { total: 7, noCache: 7, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

type ToolMap = ToolSet;
type Saved = { data: Record<string, unknown> };
type Runner = (request: Request, projectId: string, specialty?: "producer") => Promise<Response>;
type Execute = (context: unknown, toolName: string, payload: unknown) => Promise<unknown>;

function loadRunner(model: MockLanguageModelV3, tools: ToolMap) {
  const saved: Saved[] = [];
  const database = {
    project: { findFirst: async () => ({ id: "project-1", name: "Fictional project" }) },
    tenantConfig: { findFirst: async () => ({ companyName: "Fictional Production" }) },
    assistantMessage: { create: async (input: Saved) => {
      saved.push(input);
      return input.data;
    } },
  };
  const file = path.join(root, "lib/project-assistant-chat.ts");
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports: Record<string, unknown> = {};
  new Function("require", "exports", outputText)((id: string): unknown => {
    if (id === "ai") return { ...ai, streamText: (options: Parameters<typeof ai.streamText>[0]) => ai.streamText({ ...options, model }) };
    if (id === "@/lib/ai-stream-error") return { operatorStreamErrorMessage: () => "error" };
    if (id === "@/lib/admin-auth") return { requireAdminUser: async () => ({ tenantId: "tenant-1" }) };
    if (id === "@/lib/logger") return { logError: () => {} };
    if (id === "@/lib/prisma") return { prisma: database };
    if (id === "@/lib/project-assistant-tools") return { buildProjectAssistantTools: () => tools };
    if (id === "@/lib/integrations/assistant-tools") return { buildIntegrationAssistantTools: async () => ({}) };
    if (id === "@/lib/assistant-specialty") return { selectSpecialtyTools: (selected: ToolMap) => selected };
    if (id === "@/lib/assistant-chat-feedback") return {
      formatAggregatesForPrompt: () => "", formatProposalFeedbackForPrompt: () => "",
      loadChatProposalAggregates: async () => [], loadChatProposalFeedback: async () => [],
    };
    return runtimeRequire(id.startsWith("@/") ? path.join(root, id.slice(2)) : id);
  }, exports);
  return { run: exports.runProjectAssistantChat as Runner, saved };
}

function request(text: string) {
  return new Request("http://localhost/api/production/projects/project-1/chat", {
    method: "POST",
    body: JSON.stringify({ messages: [{ id: "user-1", role: "user", parts: [{ type: "text", text }] }] }),
  });
}

function openItemsTool() {
  return ai.tool({ description: "Read open project items.", inputSchema: z.object({}), execute: async () => ({ items: ["Crew call", "Camera package"] }) });
}

type ProposalHandler = (request: Request, context: { params: Promise<{ id: string; toolCallId: string }> }) => Promise<Response>;

function loadProposalHandler(
  file: string,
  database: Record<string, unknown>,
  execute: Execute = async () => ({ ok: true }),
) {
  const absolute = path.join(root, file);
  const { outputText } = ts.transpileModule(readFileSync(absolute, "utf8"), {
    fileName: absolute,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports: Record<string, unknown> = {};
  new Function("require", "exports", outputText)((id: string): unknown => {
    if (id === "@/lib/route-tenant") return { withTenantRoute: (handler: ProposalHandler) => handler };
    if (id === "@/lib/admin-auth") return { authorizeRequest: async () => null };
    if (id === "@/lib/prisma") return { prisma: database };
    if (id === "@/lib/logger") return { logError: () => {} };
    if (id === "@/lib/assistant-approval-executors") return {
      executeApprovedAssistantAction: execute,
      isGatedToolName: (toolName: string) => toolName === "send_email",
    };
    return runtimeRequire(id.startsWith("@/") ? path.join(root, id.slice(2)) : id);
  }, exports);
  return exports.POST as ProposalHandler;
}

test("project assistant continues after a tool and persists its usable answer and tool history", async () => {
  const providerCalls: LanguageModelV3CallOptions[] = [];
  const model = new MockLanguageModelV3({
    doStream: async (options) => {
      providerCalls.push(options);
      const chunks: LanguageModelV3StreamPart[] = providerCalls.length === 1 ? [
        { type: "stream-start", warnings: [] }, { type: "response-metadata", id: "response-1", modelId: "mock", timestamp: new Date(0) },
        { type: "text-start", id: "text-1" }, { type: "text-delta", id: "text-1", delta: "Let me pull the open items now." }, { type: "text-end", id: "text-1" },
        { type: "tool-input-start", id: "open-items", toolName: "find_open_items" }, { type: "tool-input-delta", id: "open-items", delta: "{}" }, { type: "tool-input-end", id: "open-items" },
        { type: "tool-call", toolCallId: "open-items", toolName: "find_open_items", input: "{}" }, { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_use" }, usage },
      ] : [
        { type: "stream-start", warnings: [] }, { type: "response-metadata", id: "response-2", modelId: "mock", timestamp: new Date(0) },
        { type: "text-start", id: "text-2" }, { type: "text-delta", id: "text-2", delta: "Two open items: confirm the crew call and approve the camera package." }, { type: "text-end", id: "text-2" },
        { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
      ];
      return { stream: simulateReadableStream({ chunks, chunkDelayInMs: null }) };
    },
  });
  const { run, saved } = loadRunner(model, { find_open_items: openItemsTool() });
  assert.match(await (await run(request("What is open?"), "project-1")).text(), /Two open items/);
  assert.equal(providerCalls.length, 2);
  assert.ok(providerCalls[1].prompt.some((message) => Array.isArray(message.content) && message.content.some((part) => part.type === "tool-result")));
  const persisted = saved.at(-1)?.data;
  assert.ok(persisted);
  assert.deepEqual(persisted.toolCalls, [{ id: "open-items", toolName: "find_open_items", args: {} }]);
  assert.deepEqual(persisted.toolResults, [{ toolCallId: "open-items", toolName: "find_open_items", result: { items: ["Crew call", "Camera package"] } }]);
  assert.equal(persisted.tokensIn, 14);
  assert.equal(persisted.tokensOut, 10);
});

test("a gated tool result persists and hydrates as a pending approval without executing it", async () => {
  let modelCalls = 0;
  const model = new MockLanguageModelV3({
    doStream: async () => {
      modelCalls++;
      const chunks: LanguageModelV3StreamPart[] = modelCalls === 1 ? [
        { type: "stream-start", warnings: [] }, { type: "response-metadata", id: "response-1", modelId: "mock", timestamp: new Date(0) },
        { type: "tool-input-start", id: "remove-crew", toolName: "remove_crew_member" }, { type: "tool-input-delta", id: "remove-crew", delta: "{}" }, { type: "tool-input-end", id: "remove-crew" },
        { type: "tool-call", toolCallId: "remove-crew", toolName: "remove_crew_member", input: "{}" }, { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_use" }, usage },
      ] : [
        { type: "stream-start", warnings: [] }, { type: "response-metadata", id: "response-2", modelId: "mock", timestamp: new Date(0) },
        { type: "text-start", id: "text-2" }, { type: "text-delta", id: "text-2", delta: "Approval is required." }, { type: "text-end", id: "text-2" },
        { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
      ];
      return { stream: simulateReadableStream({ chunks, chunkDelayInMs: null }) };
    },
  });
  let executed = 0;
  const gatedTool = ai.tool({
    description: "Propose a crew removal.", inputSchema: z.object({}), execute: async () => {
      executed++;
      return { __requiresApproval: true, actionClass: "destructive", summary: "Remove the crew row.", proposedPayload: { id: "crew-1" } };
    },
  });
  const { run, saved } = loadRunner(model, { remove_crew_member: gatedTool });
  await (await run(request("Remove the crew row."), "project-1")).text();
  assert.equal(executed, 1, "the tool only creates an approval proposal");
  const persisted = saved.at(-1)?.data;
  assert.ok(persisted);
  const summary = extractAssistantSummary(convertStoredToUIMessage({ id: "assistant-proposal", role: "assistant", content: String(persisted.content), toolCalls: persisted.toolCalls, toolResults: persisted.toolResults, createdAt: new Date(0).toISOString(), model: "mock" }));
  assert.equal(summary.pendingApprovals.length, 1);
  assert.equal(summary.pendingApprovals[0].toolCallId, "remove-crew");
});

test("project assistant reserves the fifth step for a final answer", async () => {
  const providerCalls: LanguageModelV3CallOptions[] = [];
  const model = new MockLanguageModelV3({
    doStream: async (options) => {
      providerCalls.push(options);
      const step = providerCalls.length;
      const chunks: LanguageModelV3StreamPart[] = step < 5 ? [
        { type: "stream-start", warnings: [] }, { type: "response-metadata", id: `response-${step}`, modelId: "mock", timestamp: new Date(0) },
        { type: "tool-input-start", id: `call-${step}`, toolName: "find_open_items" }, { type: "tool-input-delta", id: `call-${step}`, delta: "{}" }, { type: "tool-input-end", id: `call-${step}` },
        { type: "tool-call", toolCallId: `call-${step}`, toolName: "find_open_items", input: "{}" }, { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_use" }, usage },
      ] : [
        { type: "stream-start", warnings: [] }, { type: "response-metadata", id: "response-5", modelId: "mock", timestamp: new Date(0) },
        { type: "text-start", id: "text-5" }, { type: "text-delta", id: "text-5", delta: "I completed the available checks." }, { type: "text-end", id: "text-5" },
        { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
      ];
      return { stream: simulateReadableStream({ chunks, chunkDelayInMs: null }) };
    },
  });
  const { run } = loadRunner(model, { find_open_items: openItemsTool() });
  assert.match(await (await run(request("Check every open item."), "project-1")).text(), /I completed the available checks\./);
  assert.equal(providerCalls.length, 5);
  assert.deepEqual(providerCalls[4].toolChoice, { type: "none" });
});

test("legacy raw SDK tool records still restore a pending approval", () => {
  const legacy = {
    id: "legacy-assistant", role: "assistant", content: "Approval is required.",
    toolCalls: [{ toolCallId: "legacy-remove", toolName: "remove_crew_member", input: { projectCrewId: "crew-1" } }],
    toolResults: [{
      toolCallId: "legacy-remove", toolName: "remove_crew_member", output: {
        __requiresApproval: true, actionClass: "destructive", summary: "Remove the crew row.", proposedPayload: { id: "crew-1" },
      },
    }],
    createdAt: new Date(0).toISOString(), model: "mock",
  };
  const summary = extractAssistantSummary(convertStoredToUIMessage(legacy));
  assert.equal(summary.pendingApprovals.length, 1);
  assert.equal(summary.pendingApprovals[0].toolCallId, "legacy-remove");
  assert.equal(hasPendingProposal([legacy]), true);
});

test("legacy raw proposal records remain approvable and deniable", async () => {
  const rawMessage = {
    id: "message-1",
    toolCalls: [{ toolCallId: "legacy-send", toolName: "send_email", input: { to: ["crew@example.com"] } }],
    toolResults: [{
      toolCallId: "legacy-send", toolName: "send_email", output: {
        __requiresApproval: true, actionClass: "external", summary: "Email the crew.",
      },
    }],
  };
  const updates: Array<Record<string, unknown>> = [];
  const database = {
    project: { findFirst: async () => ({ id: "project-1" }) },
    assistantMessage: {
      findMany: async () => [rawMessage],
      update: async (input: Record<string, unknown>) => { updates.push(input); return input; },
    },
  };
  const executed: unknown[] = [];
  const approve = loadProposalHandler(
    "app/api/production/projects/[id]/chat/proposals/[toolCallId]/approve/route.ts",
    database,
    async (_context: unknown, _toolName: string, payload: unknown) => {
      executed.push(payload);
      return { sent: false };
    },
  );
  const context = { params: Promise.resolve({ id: "project-1", toolCallId: "legacy-send" }) };
  assert.equal((await approve(new Request("http://localhost"), context)).status, 200);
  assert.deepEqual(executed, [{ to: ["crew@example.com"] }]);

  const deny = loadProposalHandler(
    "app/api/production/projects/[id]/chat/proposals/[toolCallId]/deny/route.ts",
    database,
  );
  assert.equal((await deny(new Request("http://localhost"), context)).status, 200);
  assert.equal(updates.length, 2);
  assert.equal(
    (updates[1].data as { toolResults: Array<{ result?: { __decision?: string } }> }).toolResults[0].result?.__decision,
    "denied",
  );
});
