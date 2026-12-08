/**
 * Live 2026-09-23 on Accept · Create Project: it accepted without saving, hid
 * the plan-limit reason behind "Try again", left the project off the calendar
 * (no dates), emitted no estimate_accepted webhook, and linked to the project
 * list instead of the project it made.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const route = readFileSync("app/api/estimates/[id]/convert/route.ts", "utf8");
const portal = readFileSync("lib/estimate-response.ts", "utf8");
const builder = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");
const handler = builder.slice(builder.indexOf("async function handleConvertToProject()")).slice(0, 2200);

test("accepting saves first and posts the saved estimate", () => {
  assert.ok(handler.indexOf("await handleSave()") < handler.indexOf("/convert"));
  assert.match(handler, /if \(!savedId\) return;/);
});

test("a refused accept shows the server's reason", () => {
  assert.match(handler, /toast\.error\(body\?\.error \|\| /);
});

test("both award paths give the project the estimate's shoot dates", () => {
  assert.match(route, /startDate: estimate\.shootStartDate,\s*endDate: estimate\.shootEndDate,/);
  assert.match(portal, /startDate: selected\.shootStartDate,\s*endDate: selected\.shootEndDate,/);
});

test("the producer-side award emits estimate_accepted like the portal does", () => {
  assert.match(route, /enqueueWebhookEvent\(\s*"estimate_accepted"/);
});

test("the success banner opens the new project", () => {
  assert.match(builder, /href=\{`\/app\/production\/projects\/\$\{convertSuccess\.projectId\}`\}/);
  assert.doesNotMatch(builder, /View Projects/);
});
