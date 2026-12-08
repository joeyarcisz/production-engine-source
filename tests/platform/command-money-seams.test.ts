import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) =>
  readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("phase guidance runs the landed command evaluators without blocking movement", async () => {
  const source = await read("lib/project-phase-gate.ts");
  assert.match(source, /loadProjectCommandState\(projectId\)/);
  assert.match(source, /evaluateProjectBlockers\(state\)/);
  assert.match(source, /evaluatePhaseGate\(state, target, commandBlockers\)/);
  assert.match(source, /advisoryOnly: true/);
  assert.doesNotMatch(source, /CLONE-NOTE/);
});

test("command state resolves task assignee display names", async () => {
  const source = await read(
    "lib/production-intelligence/load-project-command-state.ts",
  );
  assert.match(source, /attachTaskAssignees/);
  assert.match(source, /assigneeName: task\.assignee\?\.name \|\| null/);
  assert.doesNotMatch(source, /assigneeName: null/);
});

test("accepted estimates seed both project budget spines", async () => {
  const source = await read("lib/estimate-budget.ts");
  assert.match(source, /tx\.projectBudget\.findFirst/);
  assert.match(source, /tx\.projectBudget\.create/);
  assert.match(source, /contractedBaseCents/);
  assert.match(source, /tx\.budget\.findFirst/);
  assert.match(source, /tx\.budget\.create/);
  assert.doesNotMatch(source, /ProjectBudget engine; PE's Budget carries/);
});
