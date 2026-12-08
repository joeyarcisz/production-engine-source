import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) =>
  readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("GLM approval and project-control models are tenant scoped", async () => {
  const [schema, registry, migration] = await Promise.all([
    read("prisma/schema.prisma"),
    read("lib/model-registry.ts"),
    read(
      "prisma/migrations/20260814000000_approval_control_schema/migration.sql",
    ),
  ]);

  for (const model of [
    "ApprovalChain",
    "ApprovalStep",
    "ApprovalDecision",
    "ApprovalMemo",
    "ExtraApproval",
    "PayrollPacket",
    "Packet",
    "PreferredRateHistory",
  ]) {
    const block = schema.match(new RegExp(`model ${model} \\{[\\s\\S]*?\\n\\}`));
    assert.ok(block, `${model} must exist`);
    assert.match(block[0], /tenantId\s+String\b/, `${model} must be scoped`);
    assert.match(registry, new RegExp(`"${model}"`), `${model} must be registered`);
    assert.match(migration, new RegExp(`CREATE TABLE "${model}"`));
  }

  assert.match(schema, /approvalStepsAssigned\s+ApprovalStep\[\]/);
  assert.match(schema, /approvalDecisions\s+ApprovalDecision\[\][^\n]+ApprovalDecisionDeliverable/);
  assert.match(schema, /budgetLineItem\s+BudgetLineItem\?[^\n]+ApprovalDecisionBudgetLineItem/);
  assert.match(schema, /rateCents\s+Int\b/);
  assert.doesNotMatch(schema, /amount\s+Float\?/);
  assert.match(migration, /ApprovalDecision_budgetLineItemId_fkey/);
  assert.match(migration, /Packet_tenantId_projectId_type_version_key/);
});
