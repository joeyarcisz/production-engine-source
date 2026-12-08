import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// The public treatment page is read-only and the send route only moves DRAFT
// to SUBMITTED, so nothing ever wrote APPROVED or REVISION_REQUESTED. The
// Creative tab's "Client approval" row and the command audit's approval gate
// read that status, so they could never clear. The builder now records the
// client's decision through the PATCH route that always accepted it.
const read = (path: string) => readFileSync(resolve(path), "utf8");

const BUILDER = "app/app/production/projects/[id]/treatment/TreatmentBuilderClient.tsx";
const ROUTE = "app/api/production/projects/[id]/treatment/[treatmentId]/route.ts";
const CREATIVE = "app/app/production/projects/[id]/tabs/CreativeTab.tsx";

test("the treatment builder offers the client's decision and sends it as status", () => {
  const builder = read(BUILDER);
  const actions = builder.slice(
    builder.indexOf("const STATUS_ACTIONS"),
    builder.indexOf("const STATUS_PILL"),
  );
  assert.match(actions, /SUBMITTED: \[\s*\{ next: "APPROVED", label: "Mark approved" \},\s*\{ next: "REVISION_REQUESTED", label: "Request revision" \}/);
  assert.match(actions, /DRAFT: \[\{ next: "APPROVED", label: "Mark approved" \}\]/);
  assert.match(actions, /REVISION_REQUESTED: \[[\s\S]*\{ next: "DRAFT", label: "Back to draft" \}/);
  assert.doesNotMatch(actions, /SUPERSEDED:/);

  const handler = builder.slice(
    builder.indexOf("const handleStatusChange"),
    builder.indexOf("const headerStatus"),
  );
  assert.match(handler, /`\/api\/production\/projects\/\$\{projectId\}\/treatment\/\$\{treatment\.id\}`/);
  assert.match(handler, /method: "PATCH"/);
  assert.match(handler, /body: JSON\.stringify\(\{ status: next, baseFingerprint: treatment\.fingerprint \}\)/);
  assert.match(builder, /statusActions\.map\(\(action\) =>/);
});

test("the route accepts the decision and the Creative tab reads it", () => {
  const route = read(ROUTE);
  assert.match(route, /"REVISION_REQUESTED",\s*"APPROVED",/);
  assert.match(route, /status: z\.enum\(STATUS_VALUES\)\.optional\(\)/);
  const creative = read(CREATIVE);
  assert.match(creative, /currentTreatment\?\.status === "APPROVED"\s*\? "Approved"/);
});
