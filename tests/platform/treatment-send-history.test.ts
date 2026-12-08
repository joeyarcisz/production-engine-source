import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

type Handler = (request: Request, context: { params: Promise<{ id: string; treatmentId: string }> }) => Promise<Response>;
const runtimeRequire = createRequire(import.meta.url);

// Load the actual route with explicit database/mail boundaries. Any attempted
// token, write, configuration, mail or activity work is recorded locally.
function loadSend(status: string, liveToken = false) {
  const effects: string[] = [];
  const row = {
    id: "historical-treatment", status, version: 1,
    viewToken: liveToken ? "synthetic-existing-token" : null,
    viewTokenExpiresAt: liveToken ? new Date(Date.now() + 60_000) : null,
    project: { id: "synthetic-project", name: "Workshop film", contact: { id: "synthetic-contact", name: "Synthetic Client", email: "client@example.invalid" } },
  };
  const treatment = {
    findFirst: async () => row,
    update: async ({ data }: { data: Record<string, unknown> }) => { effects.push("treatment.update"); Object.assign(row, data); return row; },
    updateMany: async () => { effects.push("treatment.updateMany"); return { count: 1 }; },
  };
  const prisma = {
    treatment,
    tenantConfig: { findFirst: async () => { effects.push("tenantConfig.findFirst"); return null; } },
    $transaction: async (fn: (tx: { treatment: typeof treatment }) => unknown) => { effects.push("transaction"); return fn({ treatment }); },
  };
  const file = path.resolve("app/api/production/projects/[id]/treatment/[treatmentId]/send/route.ts");
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } });
  const exports: { POST?: Handler } = {};
  new Function("require", "exports", outputText)((id: string): unknown => {
    if (id === "@/lib/route-tenant") return { withTenantRoute: (handler: Handler) => handler };
    if (id === "@/lib/admin-auth") return { authorizeRequest: async () => null };
    if (id === "@/lib/prisma") return { prisma };
    if (id === "@/lib/logger") return { logError: () => {} };
    // The real module reaches the tenant-scoped Prisma client this harness
    // does not set up; the project stays open for these tests either way.
    if (id === "@/lib/wrap-access") return { refuseIfProjectClosed: async () => null };
    if (id === "@/lib/activity") return { logActivity: async () => { effects.push("activity"); } };
    if (id === "@/lib/treatment-portal") return {
      generateTreatmentViewToken: () => { effects.push("generateToken"); return "synthetic-new-token"; },
      treatmentViewTokenDefaultExpiry: () => { effects.push("tokenExpiry"); return new Date(Date.now() + 90 * 86_400_000); },
    };
    if (id === "@/lib/share-tokens") return { buildShareUrl: () => "https://example.invalid/treatment/synthetic-token" };
    if (id === "@/lib/tenant-branding") return {
      getWorkspaceBrand: async () => { effects.push("getWorkspaceBrand"); return { companyName: "Production Engine", logoUrl: null, accentColor: null }; },
    };
    if (id === "@/lib/email-brand-header") return { renderEmailBrandHeader: () => "" };
    if (id === "@/lib/resend-client") return {
      sendEmail: async () => { effects.push("sendEmail"); return { ok: true, id: "synthetic-acceptance" }; },
      isEmailAccepted: () => true, emailDeliveryFailureStatus: () => 502,
    };
    return runtimeRequire(id);
  }, exports);
  return { effects, row, call: () => exports.POST!(new Request("https://example.invalid/api/production/projects/synthetic-project/treatment/historical-treatment/send", { method: "POST" }), { params: Promise.resolve({ id: row.project.id, treatmentId: row.id }) }) };
}

for (const liveToken of [false, true]) test(`superseded send refuses before every write or mail side effect (${liveToken ? "live" : "absent"} token)`, async () => {
  const route = loadSend("SUPERSEDED", liveToken);
  const before = structuredClone(route.row);
  const response = await route.call();
  assert.deepEqual(route.effects, [], "historical send must not reach token, write, sibling or mail work");
  assert.deepEqual(route.row, before);
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /new draft/i);
});

test("current versions keep the existing accepted-email and submitted-status path", async () => {
  for (const status of ["DRAFT", "SUBMITTED", "REVISION_REQUESTED", "APPROVED"]) {
    const route = loadSend(status, status === "SUBMITTED");
    const response = await route.call();
    assert.equal(response.status, 200, status);
    assert.equal((await response.json()).treatment.status, "SUBMITTED");
    assert.equal(route.effects.filter((effect) => effect === "sendEmail").length, 1);
    assert.ok(route.effects.indexOf("sendEmail") < route.effects.indexOf("treatment.updateMany"));
    if (status === "SUBMITTED") assert.equal(route.row.viewToken, "synthetic-existing-token");
  }
});
