import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const panel = readFileSync(
  new URL(
    "../../components/cinematography/AskTheMachinePanel.tsx",
    import.meta.url,
  ),
  "utf8",
);
const route = readFileSync(
  new URL("../../app/api/admin/cinematography-ask/route.ts", import.meta.url),
  "utf8",
);

test("Ask the Machine preserves the donor cinematography quick prompts", () => {
  for (const label of [
    "Lens package",
    "Light an interview",
    "Camera rates",
    "AICP question",
  ]) {
    assert.match(panel, new RegExp(label));
  }
  assert.match(panel, /Cinematography Consultant/);
  assert.match(panel, /condenseLongAssistantOutput/);
});

test("cinematography consultant is authenticated and tenant-retrieval scoped", () => {
  // Was adminOnly. Asking the consultant a question from inside a project is
  // the `production` section's work. What the route still must do is prove a
  // session and stay inside the tenant scope, because the retrieval below it
  // reads that tenant's own rates and owned inventory.
  assert.match(route, /requireAdminUser\(/);
  assert.doesNotMatch(route, /adminOnly/);
  assert.match(route, /withTenantRoute/);
  assert.match(route, /estimatorPrivateRetrievalForTenant\(auth\.tenantId\)/);
  assert.match(route, /Never invent a rate, vendor, or owned item/);
});

test("cinematography consultant returns the UI message stream expected by ProjectBotPanel", () => {
  assert.match(route, /convertToModelMessages/);
  assert.match(route, /streamText/);
  assert.match(route, /toUIMessageStreamResponse/);
});
