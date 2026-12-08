import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("QuickBooks callback rejects a demoted member before exchanging the provider code", async () => {
  const source = await read("app/api/admin/quickbooks/callback/route.ts");
  const roleRead = source.indexOf("role: true");
  const roleGate = source.indexOf('["OWNER", "ADMIN"].includes(membership.role)');
  const exchange = source.indexOf("exchangeCodeForTokens(code)");
  assert.ok(roleRead >= 0, "callback must re-read the current membership role");
  assert.ok(roleGate > roleRead, "a MEMBER demotion must fail the current-role gate");
  assert.ok(exchange > roleGate, "token exchange must happen only after current-role authorization");
});

test("Module 4 document controls link only into the built Module 6 workflow", async () => {
  const [wrap, crew] = await Promise.all([
    read("components/admin/wrap/CrewPaymentPanel.tsx"),
    read("app/app/production/projects/[id]/tabs/CrewTab.tsx"),
  ]);
  for (const source of [wrap, crew]) {
    assert.match(source, /\/app\/documents\/new\?template=crew-deal-memo/);
    assert.match(source, /\/app\/documents\/new\?template=crew-invoice/);
    assert.doesNotMatch(source, /Module 6: Documents|coming soon/i);
  }
});

test("ledger lifecycle reconciliation preserves voided audit rows", async () => {
  const [revenue, commitment] = await Promise.all([
    read("lib/revenue-ledger.ts"),
    read("lib/commitment-ledger.ts"),
  ]);
  assert.match(commitment, /lifecycleStage: \{ not: lifecycleStage \}/);
  assert.match(
    revenue,
    /input\.sourceType === "client_invoice" && lifecycleStage !== "paid"/,
  );
  assert.match(
    revenue,
    /supersededStages[\s\S]*?\? \{ in: supersededStages \}[\s\S]*?: \{ not: lifecycleStage \}/,
  );
  for (const source of [revenue, commitment]) {
    assert.match(source, /data: \{ voidedAt: new Date\(\), voidReason: reason \}/);
    assert.doesNotMatch(source, /data: \{ lifecycleStage: "voided"/);
  }
});
