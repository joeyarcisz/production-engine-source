import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("pipeline detail restores the donor opportunity workspace", () => {
  const page = read("app/app/pipeline/[id]/page.tsx");
  const workspace = read("components/admin/OpportunityWorkspace.tsx");
  for (const marker of [
    "OpportunityWorkspace",
    "getOpportunityIntelligence",
    "messages",
  ]) assert.ok(page.includes(marker), `missing ${marker}`);
  for (const marker of [
    "OpportunityIntelligencePanel",
    "OpportunityMessageThread",
    "OpportunityFollowUpModal",
  ]) assert.ok(workspace.includes(marker), `missing ${marker}`);
});

test("opportunity drafting and messaging actions have live routes", () => {
  for (const file of [
    "app/api/people/opportunities/[id]/draft-followup/route.ts",
    "app/api/people/opportunities/[id]/strategy/route.ts",
    "app/api/people/opportunities/[id]/message-template-draft/route.ts",
    "app/api/people/opportunities/[id]/messages/[messageId]/route.ts",
    "app/api/people/opportunities/[id]/messages/[messageId]/send/route.ts",
    "app/api/people/opportunities/[id]/assistant-runs/[runId]/feedback/route.ts",
  ]) {
    const route = read(file);
    assert.match(route, /withTenantRoute/, `${file} is not tenant wrapped`);
    assert.match(route, /requireAdminUser/, `${file} is not authenticated`);
  }
});

test("opportunity messages and assistant runs are tenant-scoped persistence", () => {
  const schema = read("prisma/schema.prisma");
  const registry = read("lib/model-registry.ts");
  assert.match(schema, /model OpportunityMessage[\s\S]*tenantId\s+String/);
  assert.match(schema, /model OpportunityAssistantRun[\s\S]*tenantId\s+String/);
  assert.match(registry, /"OpportunityMessage"/);
  assert.match(registry, /"OpportunityAssistantRun"/);
  assert.match(registry, /"AssetIdentifier"/);
});
