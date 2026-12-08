import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  formatAggregatesForPrompt,
  formatProposalFeedbackForPrompt,
  type ProposalDecision,
  type ProposalToolStats,
} from "@/lib/assistant-chat-feedback";

/**
 * Approving or denying a proposal writes __decision and decidedAt into the
 * same AssistantMessage.toolResults entry the card was rendered from, and
 * nothing read them back. Every turn started with no idea what the last one
 * was told, so a producer could deny the same removal three times and be
 * offered it a fourth.
 *
 * The formatters are pure, so what the model is actually handed is testable
 * without a database or a live model. The loaders are covered by pinning
 * where they are called, since running them needs real rows.
 */

const CHAT = "lib/project-assistant-chat.ts";
/** Source with comments removed, for assertions about what the code does. */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

const decision = (over: Partial<ProposalDecision> = {}): ProposalDecision => ({
  toolName: "remove_crew_member",
  decision: "denied",
  summary: "Remove crew row pc_1 from this project.",
  decidedAt: "2026-08-13T10:00:00.000Z",
  ...over,
});

test("no decisions yet produces nothing at all", () => {
  // Not a heading over an empty list. The caller appends unconditionally.
  assert.equal(formatProposalFeedbackForPrompt([]), "");
  assert.equal(formatAggregatesForPrompt([]), "");
});

test("the project block names the tool, the verdict, and what was proposed", () => {
  const block = formatProposalFeedbackForPrompt([
    decision(),
    decision({ toolName: "send_email", decision: "approved", summary: "Email crew@x.com." }),
  ]);
  assert.match(block, /\[denied\] remove_crew_member: Remove crew row pc_1/);
  assert.match(block, /\[approved\] send_email: Email crew@x\.com\./);
  // The instruction is the point. A list of past verdicts with no direction
  // is just more history for the model to average away.
  assert.match(block, /Do not re-propose a denied action unchanged\./);
});

test("the project block preserves order, because recency is the signal", () => {
  const block = formatProposalFeedbackForPrompt([
    decision({ summary: "first" }),
    decision({ summary: "second" }),
  ]);
  assert.ok(block.indexOf("first") < block.indexOf("second"));
  assert.match(block, /most recent first/i);
});

const stats = (over: Partial<ProposalToolStats> = {}): ProposalToolStats => ({
  toolName: "send_email",
  total: 8,
  approved: 2,
  denied: 6,
  approvalRate: 0.25,
  ...over,
});

test("the workspace block reports counts, not just a rate", () => {
  const block = formatAggregatesForPrompt([stats()]);
  assert.match(block, /send_email: approved 2 of 8 \(25%\)/);
  assert.match(block, /wants that action handled another way/);
});

test("a rate is rounded for reading, not for arithmetic", () => {
  const block = formatAggregatesForPrompt([
    stats({ toolName: "call_internal_api", total: 3, approved: 1, denied: 2, approvalRate: 1 / 3 }),
  ]);
  assert.match(block, /approved 1 of 3 \(33%\)/);
});

test("the chat runner reads both views and appends them to the prompt", () => {
  const source = code(CHAT);
  assert.match(source, /loadChatProposalFeedback\(projectId, 10\)/);
  assert.match(source, /loadChatProposalAggregates\(\)/);
  assert.match(source, /formatProposalFeedbackForPrompt\(decisions\)/);
  assert.match(source, /formatAggregatesForPrompt\(aggregates\)/);
  assert.match(source, /\$\{feedbackBlock\}`/, "the block must reach the system prompt");
});

test("a failed feedback read costs the producer nothing", () => {
  const source = code(CHAT);
  // The turn is the thing that matters. Losing the memory is a degradation,
  // not a reason to answer 500.
  assert.match(source, /loadChatProposalFeedback\(projectId, 10\)\.catch\(/);
  assert.match(source, /loadChatProposalAggregates\(\)\.catch\(/);
  // Logged, not swallowed: a persistent failure must be findable.
  assert.match(source, /assistant chat \(decisions\)/);
  assert.match(source, /assistant chat \(aggregates\)/);
});

test("only a decided proposal counts", () => {
  const source = code("lib/assistant-chat-feedback.ts");
  // Both loaders gate on the proposal shape first, then on a real verdict.
  // Counting an undecided card would report the assistant's own suggestions
  // back to it as if the producer had ruled on them.
  const gates = source.match(/result\.__requiresApproval !== true\) continue;/g) ?? [];
  assert.equal(gates.length, 2);
  const verdicts = source.match(/decision !== "approved" && decision !== "denied"\) continue;/g) ?? [];
  assert.equal(verdicts.length, 2);
});

test("a single denial is not reported as a pattern", () => {
  const source = code("lib/assistant-chat-feedback.ts");
  assert.match(source, /stats\.total >= 3/);
});
