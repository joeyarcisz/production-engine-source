/**
 * The estimate the AI builds has to survive the tool boundary.
 *
 * Two defects, both proven here against the real AI SDK with an injected mock
 * model (no paid API call):
 *
 *  1. Neither generate tool had an `execute`. A tool without one emits no
 *     tool_result, so convertToModelMessages replayed the assistant's tool_use
 *     with nothing answering it. The Anthropic API rejects that history, which
 *     is why the first follow-up after a generated estimate failed the whole
 *     request in guided mode. askQuestionTool already carried an execute for
 *     exactly this reason.
 *
 *  2. Both panels gated on `state === "input-available"` alone. That is the
 *     terminal success state ONLY while the tool has no execute; adding one
 *     moves it to "output-available". The same check also matched neither
 *     failure state, so a rejected estimate rendered as "No estimate was
 *     generated. Try again or provide more detail."
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { streamText, convertToModelMessages, type UIMessage } from "ai";
import type { LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";

import {
  askQuestionTool,
  generateEstimateTool,
  generateSingleEstimateTool,
} from "../../lib/estimator-tools";
import {
  hasFailedToolPart,
  isToolPartError,
  isToolPartSuccess,
} from "../../lib/ai-tool-part-state";

const line = {
  name: "Color grade",
  category: "COLOR",
  department: "Post",
  rateType: "DAY",
  unitRate: 1000,
  quantity: 1,
  days: 0.5,
  lineTotal: 500,
  notes: null,
};

const path = {
  summary: "Controlled scope",
  shootDays: 1,
  crewShape: "3-person",
  lineItems: [line],
  notIncluded: [],
  whyTheseNumbers: "The scope protects the production day.",
  confidence: "medium",
};

const validPayload = {
  title: "Regional campaign",
  projectType: "Commercial",
  market: "Dallas, TX",
  paths: { minimum: path, right: path, premium: path },
  recommendedPath: "right",
  recommendationReason: "The right path protects the production.",
  priceMovers: [],
  warnings: [],
  assumptions: [],
  terms: [],
};

const NO_USAGE = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
};

function modelEmitting(input: string) {
  const chunks: LanguageModelV3StreamPart[] = [
    { type: "stream-start", warnings: [] },
    { type: "response-metadata", id: "id-1", modelId: "mock", timestamp: new Date(0) },
    { type: "tool-input-start", id: "call-1", toolName: "generate_estimate" },
    { type: "tool-input-delta", id: "call-1", delta: input },
    { type: "tool-input-end", id: "call-1" },
    { type: "tool-call", toolCallId: "call-1", toolName: "generate_estimate", input },
    {
      type: "finish",
      finishReason: { unified: "tool-calls", raw: "tool_use" },
      usage: NO_USAGE,
    },
  ];

  return new MockLanguageModelV3({
    doStream: async () => ({ stream: simulateReadableStream({ chunks, chunkDelayInMs: 0 }) }),
  });
}

async function streamToolParts(input: string) {
  const result = streamText({
    model: modelEmitting(input),
    tools: { generate_estimate: generateEstimateTool, ask_question: askQuestionTool },
    messages: await convertToModelMessages([
      { id: "u1", role: "user", parts: [{ type: "text", text: "brief" }] },
    ] as UIMessage[]),
  });

  const parts: Record<string, unknown>[] = [];
  for await (const chunk of result.toUIMessageStream({ onError: (e) => String(e) })) {
    const part = chunk as Record<string, unknown>;
    if (typeof part.type === "string" && part.type.startsWith("tool-")) parts.push(part);
  }
  return parts;
}

describe("generate tools produce a terminal result", () => {
  test("both generate tools carry an execute", () => {
    assert.equal(
      typeof generateEstimateTool.execute,
      "function",
      "without an execute the tool_use has no tool_result and the next turn 400s",
    );
    assert.equal(typeof generateSingleEstimateTool.execute, "function");
  });

  test("a valid call reaches output-available, not just input-available", async () => {
    const parts = await streamToolParts(JSON.stringify(validPayload));
    const types = parts.map((p) => p.type);

    assert.ok(
      types.includes("tool-output-available"),
      `expected a terminal success part, saw ${JSON.stringify(types)}`,
    );
    assert.ok(!types.some((t) => String(t).endsWith("-error")));
  });

  test("a completed tool call converts to a tool-result the API will accept", async () => {
    const converted = await convertToModelMessages([
      { id: "u1", role: "user", parts: [{ type: "text", text: "brief" }] },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-generate_estimate",
            toolCallId: "call-1",
            state: "output-available",
            input: validPayload,
            output: "Estimate captured.",
          } as never,
        ],
      },
      { id: "u2", role: "user", parts: [{ type: "text", text: "make it cheaper" }] },
    ] as UIMessage[]);

    const blocks = converted.flatMap((m) =>
      Array.isArray(m.content) ? (m.content as { type: string; toolCallId?: string }[]) : [],
    );
    const toolCalls = blocks.filter((b) => b.type === "tool-call");
    const toolResults = blocks.filter((b) => b.type === "tool-result");

    assert.equal(toolCalls.length, 1);
    assert.equal(
      toolResults.length,
      1,
      "every tool_use must be answered by a tool_result or the Anthropic API rejects the turn",
    );
    assert.equal(toolResults[0].toolCallId, toolCalls[0].toolCallId);
  });
});

describe("a failed tool call is visible", () => {
  test("malformed input produces error parts the panel can detect", async () => {
    const parts = await streamToolParts(JSON.stringify({ title: "only a title" }));
    const types = parts.map((p) => p.type);

    assert.ok(types.includes("tool-input-error"), JSON.stringify(types));
    assert.ok(types.includes("tool-output-error"), JSON.stringify(types));

    // The shape the panel actually sees: a part carrying an error state.
    const failed = parts
      .filter((p) => String(p.type).endsWith("-error"))
      .map((p) => ({
        type: "tool-generate_estimate",
        state: String(p.type).replace(/^tool-/, ""),
      }));

    assert.ok(failed.every(isToolPartError));
    assert.ok(!failed.some(isToolPartSuccess));
    assert.equal(
      hasFailedToolPart(
        [{ role: "assistant", parts: failed }],
        ["tool-generate_estimate"],
      ),
      true,
      "the panel must learn the estimate did not survive",
    );
  });

  test("isToolPartSuccess accepts both terminal success states", () => {
    assert.ok(isToolPartSuccess({ state: "input-available" }));
    assert.ok(isToolPartSuccess({ state: "output-available" }));
    assert.ok(!isToolPartSuccess({ state: "input-error" }));
    assert.ok(!isToolPartSuccess({ state: "output-error" }));
  });

  test("neither panel gates the estimate on input-available alone", async () => {
    const { readFile } = await import("node:fs/promises");
    for (const file of [
      "components/admin/AIEstimatePanel.tsx",
      "components/AIEstimatePanel.tsx",
    ]) {
      const source = await readFile(new URL(`../../${file}`, import.meta.url), "utf8");
      assert.ok(
        !/part\.state === "input-available"/.test(source),
        `${file} still gates on input-available alone, which drops an executed tool call`,
      );
      assert.match(
        source,
        /hasFailedToolPart/,
        `${file} must surface a failed tool call instead of showing "no estimate"`,
      );
    }
  });
});
