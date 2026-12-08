import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { destinationHref, filterDestinations, resolveDestinationFromUrl, visibleProjectDestinations } from "../../lib/project-nav";
import { resolveProjectGuidance } from "../../lib/project-guidance";
import { EXAMPLE_GUIDE_DESTINATIONS } from "../../lib/example-project-guide";

const ROOT = path.resolve(import.meta.dirname, "../..");
const projectId = "navigation-project";
const base = `/app/production/projects/${projectId}`;

test("Task Board means the assigned-work board everywhere, not the visual canvas", () => {
  const taskBoard = visibleProjectDestinations().find((entry) => entry.name === "Task Board");
  assert.ok(taskBoard);
  assert.equal(destinationHref(taskBoard, projectId), `${base}/tasks`);
  assert.equal(resolveDestinationFromUrl(`${base}/tasks`)?.key, taskBoard.key);
  const tab = readFileSync(path.join(ROOT, "app/app/production/projects/[id]/tabs/TasksTab.tsx"), "utf8");
  assert.match(tab, /href=\{`\/app\/production\/projects\/\$\{projectId\}\/tasks`\}/);
  assert.match(tab, /Open Task Board/);
  const guide = EXAMPLE_GUIDE_DESTINATIONS.find((entry) => entry.key === taskBoard.key);
  assert.ok(guide);
  assert.match(guide.learn, /To Do.*In Progress.*Review.*Done/);
  assert.equal(destinationHref(guide, projectId), `${base}/tasks`);
});

test("Project Board preserves the visual canvas and has a distinct search result", () => {
  const canvas = visibleProjectDestinations().find((entry) => entry.name === "Project Board");
  assert.ok(canvas);
  assert.equal(destinationHref(canvas, projectId), `${base}/board`);
  assert.equal(resolveDestinationFromUrl(`${base}/board`)?.key, canvas.key);
  assert.equal(filterDestinations("Task Board", visibleProjectDestinations()).length, 1);
  assert.equal(filterDestinations("Project Board", visibleProjectDestinations()).length, 1);
  const guide = EXAMPLE_GUIDE_DESTINATIONS.find((entry) => entry.key === canvas.key);
  assert.ok(guide);
  assert.match(guide.learn, /visual|canvas/i);
});

test("Tasks summary, Task Board, and Project Board explain their different controls", () => {
  const summary = resolveProjectGuidance(base, "tab=tasks")!;
  const tasks = resolveProjectGuidance(`${base}/tasks`)!;
  const canvas = resolveProjectGuidance(`${base}/board`)!;
  assert.equal(new Set([summary.key, tasks.key, canvas.key]).size, 3);
  assert.match(summary.purpose, /outstanding|critical|summary/i);
  assert.match(summary.workflow.join(" "), /Open Task Board/);
  assert.ok(summary.exits.some((exit) => exit.href === `${base}/tasks`));
  assert.match(tasks.purpose, /assign|owner|checklist/i);
  assert.match(tasks.workflow.join(" "), /task|checklist/i);
  assert.match(canvas.purpose, /visual canvas/);
  assert.ok(canvas.exits.some((exit) => exit.href === `${base}/tasks`));
});
