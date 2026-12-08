import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  generateFastScopePacketTool,
  generateScopePacketTool,
} from "../../lib/scope-engine-tools";
import { ScopePacketWithoutScenariosError } from "../../lib/scope-engine-persistence";

/**
 * A scope packet with no bid scenarios saved cleanly, then every estimate
 * run threw "did not create a bid scenario", reset the brief to draft, and
 * the workspace (which only auto-fires with no snapshot) showed a card with
 * nothing to press. Three layers now refuse or recover: the tool schema
 * requires one scenario, the persistence refuses an empty list with a
 * message, and the scenarios tab offers a one-click regenerate.
 */

const packet = {
  title: "Northstar launch film",
  summary: "Two shoot days with a lean crew.",
  market: "Chicago",
  projectType: "Social campaign",
  shootDays: 2,
  confidence: "high",
  assumptions: [{ text: "Non-union talent" }],
  exclusions: [{ text: "Music licensing" }],
  risks: [{ text: "Weather", severity: "medium" }],
  deliverableMatrix: {
    rows: [{ platform: "youtube", aspect: "16:9", runtime: ":60", language: "en", versions: 1, legalCopy: null }],
  },
  bidScenarios: [] as unknown[],
};

function schemaOf(tool: unknown) {
  return (tool as { inputSchema: { safeParse: (v: unknown) => { success: boolean } } }).inputSchema;
}

test("both packet tools refuse a packet with no bid scenarios", () => {
  for (const tool of [generateScopePacketTool, generateFastScopePacketTool]) {
    const schema = schemaOf(tool);
    assert.equal(schema.safeParse(packet).success, false);
    assert.equal(
      schema.safeParse({
        ...packet,
        bidScenarios: [
          { label: "B", title: "Recommended", estimateStub: { shootDays: 2, projectType: "Social campaign" } },
        ],
      }).success,
      true,
    );
  }
});

test("the persistence refuses an empty scenario list with a message a producer can act on", () => {
  const source = readFileSync("lib/scope-engine-persistence.ts", "utf8");
  assert.match(source, /if \(packet\.bidScenarios\.length === 0\) \{\n\s*throw new ScopePacketWithoutScenariosError\(\);/);
  assert.match(new ScopePacketWithoutScenariosError().message, /Regenerate the scope packet/);
  const commit = readFileSync("app/api/scope-engine/briefs/[id]/generate/commit/route.ts", "utf8");
  assert.match(commit, /error instanceof ScopePacketWithoutScenariosError/);
  assert.match(commit, /\{ status: 422 \}/);
});

test("a saved packet with no scenarios gets a one-click regenerate, not a dead end", () => {
  const workspace = readFileSync("components/admin/ProjectEngineWorkspace.tsx", "utf8");
  const card = workspace.slice(workspace.indexOf("initial.bidScenarios.length === 0"));
  assert.match(card.slice(0, 2500), /Regenerate breakdown/);
  assert.match(card.slice(0, 2500), /setRegenerateSignal\(\(value\) => value \+ 1\)/);
  const run = readFileSync("lib/project-engine/estimate-draft-run.ts", "utf8");
  assert.match(run, /Regenerate the scope packet from the brief workspace/);
});
